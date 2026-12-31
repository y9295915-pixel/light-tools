/* publishing.js — 图书编辑排版、校对与出版统计（40 项，cat=text，id=publishing-*）
 * 浏览器经典脚本 IIFE，无外部依赖、不访问网络、不操作 DOM。
 * 注册格式：add(id, 'text', 中文名, 含输入格式的说明, 示例字符串, { '处理': s => 非空字符串 })。
 * 在浏览器中通过全局 add() 注册到 tools；直接运行 `node publishing.js` 时执行内置自测。
 * 与已有工具（prt-* 印刷工艺、off-* 办公页数/书脊、text/unicode/uc-* 通用文本工具）功能区分。
 */
;(() => {
  'use strict'

  const local = []
  function add(id, cat, name, desc, sample, actions) {
    local.push({ id, cat, name, desc, sample, actions })
    if (typeof globalThis.add === 'function' && globalThis.add !== add) {
      globalThis.add(id, cat, name, desc, sample, actions)
    }
  }

  /* ================= 通用辅助 ================= */

  const fail = msg => { throw new Error(msg) }
  const asText = v => (typeof v === 'string' ? v : (v == null ? '' : String(v)))
  function requireText(v, msg) {
    const t = asText(v)
    if (!t.trim()) fail(msg || '输入不能为空')
    return t
  }
  function toLines(text) {
    return asText(text).replace(/\r\n?/g, '\n').split('\n')
  }
  function lineCol(text, index) {
    let line = 1, last = -1
    for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) { line++; last = i }
    const col = Array.from(text.slice(last + 1, index)).length + 1
    return { line, col }
  }
  function posText(text, index) {
    const p = lineCol(text, index)
    return '第 ' + p.line + ' 行第 ' + p.col + ' 列'
  }
  function isHan(ch) {
    if (!ch) return false
    const c = ch.codePointAt(0)
    return (c >= 0x3400 && c <= 0x4DBF) || (c >= 0x4E00 && c <= 0x9FFF) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0x20000 && c <= 0x323AF)
  }
  const NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/
  function parseNum(token, label) {
    const t = String(token == null ? '' : token).trim()
    if (!t) fail(label + '不能为空')
    if (!NUM_RE.test(t)) fail(label + '不是有效数字：' + t)
    const v = Number(t)
    if (!Number.isFinite(v)) fail(label + '超出可计算范围')
    return v
  }
  function parseNumberList(input, labels) {
    const text = requireText(input)
    const parts = text.replace(/[，、;；]/g, ',').split(',')
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际 ' + parts.length + ' 个')
    }
    return parts.map((p, i) => {
      const t = p.trim()
      if (!t) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）不能为空')
      return parseNum(t, '第 ' + (i + 1) + ' 项（' + labels[i] + '）')
    })
  }
  function toInt(token, label, lo, hi) {
    const t = String(token == null ? '' : token).trim()
    if (!/^[+-]?\d+$/.test(t)) fail(label + '必须是整数：' + (t || '空'))
    const v = Number(t)
    if (!Number.isSafeInteger(v)) fail(label + '超出可计算范围')
    if (lo !== undefined && (v < lo || v > hi)) fail(label + '必须在 ' + lo + ' 到 ' + hi + ' 之间，实际为 ' + v)
    return v
  }
  function parseMoneyInput(token, label, lo, hi) {
    const v = parseNum(token, label)
    if (!(v >= lo && v <= hi)) fail(label + '必须在 ' + lo + ' 到 ' + hi + ' 之间，实际为 ' + trimNum(v, 6))
    return v
  }
  function trimNum(x, digits) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围')
    if (Object.is(x, -0)) x = 0
    const d = digits === undefined ? 4 : digits
    let s = x.toFixed(d)
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '')
    if (s === '-0' || s === '') s = '0'
    return s
  }
  function money(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('金额超出可计算范围')
    const neg = x < 0
    const fixed = Math.abs(x).toFixed(2)
    const parts = fixed.split('.')
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    let out = parts.join('.')
    if (/^0\.00$/.test(out)) return out
    return (neg ? '-' : '') + out
  }
  function pct(x, digits) {
    const d = digits === undefined ? 2 : digits
    return trimNum(x, d) + '%'
  }
  function splitBool(bool, msg) { if (!bool) fail(msg) }

  /* 显示宽度：全角/汉字计 2 列，半角计 1 列，组合符计 0 列 */
  function charWidth(ch) {
    const cp = ch.codePointAt(0)
    if (cp >= 0x300 && cp <= 0x36F) return 0
    if (cp >= 0x1100 && (
      cp <= 0x115F || (cp >= 0x2E80 && cp <= 0xA4CF) || (cp >= 0xAC00 && cp <= 0xD7A3) ||
      (cp >= 0xF900 && cp <= 0xFAFF) || (cp >= 0xFE30 && cp <= 0xFE4F) ||
      (cp >= 0xFF00 && cp <= 0xFF60) || (cp >= 0xFFE0 && cp <= 0xFFE6) ||
      (cp >= 0x20000 && cp <= 0x3FFFD)
    )) return 2
    return 1
  }
  function textWidth(s) {
    let w = 0
    for (const ch of s) w += charWidth(ch)
    return w
  }
  function romanNum(n) {
    const table = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
    let out = ''
    for (const [v, sym] of table) while (n >= v) { out += sym; n -= v }
    return out
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n }

  /* ================= 一、校对与编辑核查 ================= */

  /* 1. 相邻重复词检查 */
  const DUP_STOP = new Set('的地得和与在把被将就都也并且而之其所于从到向跟给让使由很太更最又还已不没是了着或但却及对为'.split(''))
  const DUP_ALLOW = new Set([
    '研究研究', '讨论讨论', '考虑考虑', '休息休息', '打扫打扫', '活动活动', '锻炼锻炼', '学习学习', '商量商量',
    '尝试尝试', '体验体验', '检查检查', '收拾收拾', '整理整理', '准备准备', '熟悉熟悉', '介绍介绍', '认识认识',
    '帮助帮助', '照顾照顾', '了解了解', '思考思考', '沟通沟通', '放松放松', '享受享受', '感受感受', '改进改进',
    '调整调整', '完善完善', '修改修改', '核对核对', '确认确认', '比较比较', '分析分析', '测试测试', '练习练习',
    '复习复习', '预习预习', '庆祝庆祝', '恭喜恭喜', '感谢感谢', '欢迎欢迎', '辛苦辛苦', '保重保重', '恭喜恭喜',
    '多少多少', '来来回回', '进进出出', '上上下下', '前前后后', '左左右右', '里里外外', '风风雨雨', '日日夜夜',
    '年年岁岁', '朝朝暮暮', '家家户户', '老老少少', '男男女女', '方方面面', '时时刻刻', '分分秒秒', '支支吾吾',
    '吞吞吐吐', '犹犹豫豫', '断断续续', '陆陆续续', '密密麻麻', '恍恍惚惚', '迷迷糊糊', '清清楚楚', '明明白白',
    '干干净净', '整整齐齐', '高高兴兴', '快快乐乐', '平平安安', '认认真真', '仔仔细细', '安安静静', '大大小小',
    '多多少少', '花花绿绿', '红红火火', '冷冷清清', '简简单单', '轻轻松松', '实实在在', '踏踏实实', '兢兢业业'
  ])
  add('publishing-repeat-words', 'text', '相邻重复词检查',
    '检查文稿中相邻重复的虚词（如“的的”“了了”）和 2–4 字重复词语（如“我们我们”），排除“研究研究”“高高兴兴”等常见重叠词；直接粘贴正文，按行报告位置',
    '这是一个的的示例，我们需要我们我们认真校对。\n他研究研究后，发现常常出现的问题。', {
      '处理': s => {
        const text = requireText(s)
        const found = []
        let i = 0
        while (i < text.length) {
          const ch = text[i]
          let matched = false
          if (DUP_STOP.has(ch) && text[i + 1] === ch) {
            let idiom = false
            if (ch === '是' && text.slice(i, i + 4) === '是是非非') idiom = true
            if (ch === '了' && (text.slice(i - 2, i + 2) === '不甚了了' || text.slice(i - 2, i + 2) === '小时了了')) idiom = true
            if (!idiom) {
              found.push({ i, len: 2, word: ch + ch, kind: '虚词' })
              i += 2
              matched = true
            }
          }
          if (!matched) {
            for (let len = 4; len >= 2 && !matched; len--) {
              if (i + len * 2 > text.length) continue
              const a = text.slice(i, i + len), b = text.slice(i + len, i + len * 2)
              if (a !== b) continue
              if (!Array.from(a).every(isHan)) continue
              if (DUP_ALLOW.has(a + b)) continue
              // 排除 AABB 式（如“高高兴兴”）被误当相邻重复
              if (len === 2 && a[0] === a[1] && b[0] === b[1]) continue
              // 排除三字以上重叠中的局部误判：只取最长匹配
              found.push({ i, len: len * 2, word: a + b, kind: '词语' })
              i += len * 2
              matched = true
            }
          }
          if (!matched) i++
        }
        if (!found.length) {
          const lineCount = toLines(text).length
          return '未发现相邻重复词语：共检查 ' + lineCount + ' 行，未见虚词或 2–4 字词语紧邻重复。'
        }
        const out = ['发现 ' + found.length + ' 处相邻重复：']
        found.forEach(f => {
          out.push(posText(text, f.i) + '：“' + f.word + '”（' + f.kind + '重复，建议保留一组）')
        })
        return out.join('\n')
      }
    })

  /* 2. 成对符号配对检查 */
  const PAIRS = { '（': '）', '(': ')', '【': '】', '[': ']', '《': '》', '〈': '〉', '「': '」', '『': '』', '“': '”', '‘': '’', '〔': '〕', '〖': '〗' }
  const PAIR_CLOSE = {}
  Object.keys(PAIRS).forEach(k => { PAIR_CLOSE[PAIRS[k]] = k })
  add('publishing-pair-marks', 'text', '成对符号配对检查',
    '检查正文中的括号、引号、书名号等成对符号（如 （）【】《》「」“”‘’〈〉〔〕）是否按正确顺序闭合，直接粘贴正文，报告缺失、多余或交叉嵌套的位置',
    '他说：“这本书（修订版）写得不错。”\n但另一处（示例】却没有配对。', {
      '处理': s => {
        const text = requireText(s)
        const stack = [], issues = []
        let matched = 0
        for (let i = 0; i < text.length; i++) {
          const ch = text[i]
          if (ch === '’' && /[A-Za-z0-9]/.test(text[i - 1] || '') && /[A-Za-z0-9]/.test(text[i + 1] || '')) continue
          if (Object.prototype.hasOwnProperty.call(PAIRS, ch)) {
            stack.push({ open: ch, close: PAIRS[ch], i })
          } else if (Object.prototype.hasOwnProperty.call(PAIR_CLOSE, ch)) {
            if (stack.length && stack[stack.length - 1].close === ch) {
              stack.pop(); matched++
            } else {
              let k = stack.length - 1
              while (k >= 0 && stack[k].close !== ch) k--
              if (k < 0) {
                issues.push({ i, msg: '右符号“' + ch + '”没有对应的左符号（多余或方向反了）' })
              } else {
                for (let j = stack.length - 1; j > k; j--) {
                  issues.push({ i: stack[j].i, msg: '左符号“' + stack[j].open + '”在闭合前遇到“' + ch + '”，未正确闭合' })
                }
                stack.length = k
                matched++
              }
            }
          }
        }
        stack.forEach(p => issues.push({ i: p.i, msg: '左符号“' + p.open + '”直到结尾仍未闭合' }))
        issues.sort((a, b) => a.i - b.i)
        if (!issues.length) return '成对符号配对通过：共 ' + matched + ' 对（含括号、引号、书名号）全部按顺序闭合匹配。'
        const out = ['发现 ' + issues.length + ' 处成对符号配对问题：']
        issues.forEach(x => out.push(posText(text, x.i) + '：' + x.msg))
        return out.join('\n')
      }
    })

  /* 3. 中文语境半角标点检查 */
  const HALF_TO_FULL = { ',': '，', '.': '。', ';': '；', ':': '：', '?': '？', '!': '！', '(': '（', ')': '）' }
  const CN_BEFORE = new Set(Array.from('”’」』》）】…'))
  function modernCjkBefore(text, i) {
    if (i <= 0) return false
    const p = text[i - 1]
    if (isHan(p) || CN_BEFORE.has(p)) return true
    if (p === ')' && /[\u3400-\u9fff]/.test(text.slice(Math.max(0, i - 20), i))) return true
    return false
  }
  add('publishing-mixed-punct', 'text', '中文半角标点检查',
    '检查中文语境中误用的半角标点（, . ; : ? ! ( )），如“你好,世界.”，直接粘贴正文，按行列位置给出全角修改建议；英文句子中的半角标点不会误报',
    '你好,世界.这是中文(示例)句子;请检查:标点!', {
      '处理': s => {
        const text = requireText(s)
        const issues = []
        for (let i = 0; i < text.length; i++) {
          const ch = text[i]
          if (!Object.prototype.hasOwnProperty.call(HALF_TO_FULL, ch)) continue
          const next = text[i + 1] || ''
          let bad = false
          if (ch === '(') {
            bad = isHan(next) || modernCjkBefore(text, i)
          } else if (ch === ')') {
            bad = modernCjkBefore(text, i)
          } else if (ch === '.') {
            bad = modernCjkBefore(text, i) && !/[0-9.]/.test(next) && !/[A-Za-z0-9]/.test(text[i - 1] || '')
            if (!bad && modernCjkBefore(text, i) && /[A-Za-z]/.test(text[i - 1] || '') && isHan(next)) bad = true
          } else {
            bad = modernCjkBefore(text, i) || (isHan(next) && !/[0-9]/.test(text[i - 1] || '') && text[i - 1] !== ' ')
          }
          if (bad) issues.push({ i, ch })
        }
        if (!issues.length) return '未发现中文语境中的半角标点：共检查 ' + toLines(text).length + ' 行，中文标点使用规范。'
        const out = ['发现 ' + issues.length + ' 处中文语境半角标点：']
        issues.forEach(x => out.push(posText(text, x.i) + '：“' + x.ch + '”应改为全角“' + HALF_TO_FULL[x.ch] + '”'))
        return out.join('\n')
      }
    })

  /* 4. 中英文混排空格规范 */
  function normalizeCjkSpace(line) {
    const leadMatch = /^[ \t]*/.exec(line)
    const lead = leadMatch ? leadMatch[0] : ''
    const trailMatch = /[ \t]*$/.exec(line)
    const trail = trailMatch ? trailMatch[0] : ''
    const middle = line.slice(lead.length, line.length - trail.length)
    if (!middle) return lead
    const units = []
    let i = 0
    while (i < middle.length) {
      const ch = middle[i]
      if (ch === ' ' || ch === '\t') {
        let j = i
        while (j < middle.length && (middle[j] === ' ' || middle[j] === '\t')) j++
        units.push({ t: 'ws' }); i = j; continue
      }
      if (isHan(ch)) { units.push({ t: 'han', s: ch }); i++; continue }
      const code = middle.charCodeAt(i)
      if (code >= 0x21 && code <= 0x7E) {
        let j = i
        while (j < middle.length) { const c = middle.charCodeAt(j); if (c >= 0x21 && c <= 0x7E) j++; else break }
        const run = middle.slice(i, j)
        units.push({ t: /[A-Za-z0-9]/.test(run) ? 'ascii' : 'other', s: run })
        i = j; continue
      }
      units.push({ t: 'other', s: ch }); i++
    }
    const need = (a, b) => (a === 'han' && b === 'ascii') || (a === 'ascii' && b === 'han')
    let out = '', prevType = null, pendingSpace = false
    for (const u of units) {
      if (u.t === 'ws') { pendingSpace = true; continue }
      if (out.length > 0) {
        if (pendingSpace) {
          if (!out.endsWith(' ')) out += ' '
        } else if (prevType && need(prevType, u.t)) {
          out += ' '
        }
      }
      out += u.s
      prevType = u.t
      pendingSpace = false
    }
    return lead + out
  }
  add('publishing-cjk-space', 'text', '中英文混排空格规范',
    '在汉字与半角英文单词/数字之间统一补一个半角空格，并合并多余空格（如“使用Python3处理100条数据”→“使用 Python3 处理 100 条数据”）；直接粘贴文本，保留换行与行首缩进',
    '使用Python3处理100条数据，生成PDF报告。\n请用C++编写API接口，调用2次。', {
      '处理': s => {
        const text = requireText(s)
        const out = text.replace(/\r\n?/g, '\n').split('\n').map(normalizeCjkSpace).join('\n')
        const changed = toLines(text).reduce((n, line, i) => n + (line !== out.split('\n')[i] ? 1 : 0), 0)
        return changed ? '已完成中英文混排空格规范（调整 ' + changed + ' 行）：\n' + out : '中英文混排空格已符合规范，无需调整：\n' + out
      }
    })

  /* 5. 行首行尾禁则检查 */
  const NO_START = new Set(Array.from('，。、；：？！）】》」』〉”’…—·％‰℃,;:?!)]}'))
  const NO_END = new Set(Array.from('（【《「『〈“‘([{'))
  add('publishing-kinsoku-check', 'text', '行首行尾禁则检查',
    '每行视为一个已排好的版面行，检查行首是否出现点号、逗号、右括号、后引号等禁则标点，行尾是否出现左括号、前引号等禁则标点；直接粘贴分行文本',
    '这是第一行文字，\n，这一行以逗号开头。\n这一行以左括号结尾（\n）这一行以右括号开头。\n这一行完全正常。', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const issues = []
        lines.forEach((raw, idx) => {
          const line = raw.replace(/^[ \t\u3000]+/, '').replace(/[ \t\u3000]+$/, '')
          if (!line) return
          const first = Array.from(line)[0], last = Array.from(line).pop()
          if (NO_START.has(first)) issues.push({ line: idx + 1, msg: '行首禁则：第 ' + (idx + 1) + ' 行以“' + first + '”开头，该标点不应出现在行首' })
          if (NO_END.has(last)) issues.push({ line: idx + 1, msg: '行尾禁则：第 ' + (idx + 1) + ' 行以“' + last + '”结尾，该标点不应出现在行尾' })
        })
        if (!issues.length) return '行首行尾禁则检查通过：共检查 ' + lines.filter(l => l.trim()).length + ' 行，未发现行首或行尾禁则标点。'
        const out = ['发现 ' + issues.length + ' 处禁则问题：']
        issues.forEach(x => out.push(x.msg))
        return out.join('\n')
      }
    })

  /* 6. 孤字行检测 */
  add('publishing-orphan-line', 'text', '孤字行检测',
    '每行视为排版后的正文行，空行分隔段落；检测段落末行仅剩 1–2 个可见字符的孤字行（如末行只有一个“字”或“完。”），报告段落序号、末行行号与字数',
    '第一段第一行内容较多\n第二行内容也不少\n字\n\n第二段第一行\n结果完整。\n\n单行段落不参与检查。', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const paras = []
        let cur = null
        lines.forEach((line, idx) => {
          if (!line.trim()) { if (cur) { paras.push(cur); cur = null } return }
          if (!cur) cur = { lines: [], startLine: idx + 1 }
          cur.lines.push({ text: line, lineNo: idx + 1 })
        })
        if (cur) paras.push(cur)
        if (!paras.length) fail('未识别到正文段落，请输入非空文本')
        const issues = []
        let minLast = Infinity
        paras.forEach((p, pi) => {
          if (p.lines.length < 2) return
          const lastRaw = p.lines[p.lines.length - 1]
          const visible = Array.from(lastRaw.text.replace(/[\s\u3000]/g, ''))
          minLast = Math.min(minLast, visible.length)
          if (visible.length > 0 && visible.length <= 2) {
            issues.push('第 ' + (pi + 1) + ' 段（末行位于第 ' + lastRaw.lineNo + ' 行）：“' + visible.join('') + '”仅 ' + visible.length + ' 个字，属于孤字行，建议压缩前文或调整断行')
          }
        })
        if (!issues.length) {
          return '未发现孤字行：共检查 ' + paras.length + ' 个段落，多行段落末行最少 ' + (minLast === Infinity ? 0 : minLast) + ' 个字（阈值 ≤2 字）。'
        }
        return '发现 ' + issues.length + ' 处孤字行（共 ' + paras.length + ' 个段落）：\n' + issues.join('\n')
      }
    })

  /* 7. 引号方向配对检查 */
  add('publishing-quote-direction', 'text', '引号方向配对检查',
    '专门检查中文弯引号“”‘’的开合方向与嵌套顺序（双引号在外、单引号在内），识别反向使用、多余右引号与未闭合引号；直接粘贴正文，英文撇号 don’t 不误报',
    '他说：“这本书很好，值得一读。”\n她补充说：‘我同意。’\n但这里用了错误方向：你好”世界“。', {
      '处理': s => {
        const text = requireText(s)
        const issues = []
        let inDouble = false, openDouble = -1, inSingle = false, openSingle = -1
        let pairs = 0
        for (let i = 0; i < text.length; i++) {
          const ch = text[i]
          if (ch === '“') {
            if (inDouble) issues.push({ i, msg: '双引号未闭合又出现左双引号“' })
            else if (inSingle) issues.push({ i, msg: '单引号内不应直接嵌套双引号“，应先闭合单引号' })
            if (!inDouble) { inDouble = true; openDouble = i }
          } else if (ch === '”') {
            if (!inDouble) issues.push({ i, msg: '多余的右双引号”（没有对应的左双引号“）' })
            else {
              if (inSingle) {
                issues.push({ i, msg: '单引号‘尚未闭合就出现右双引号”，请先补右单引号’' })
                inSingle = false
              }
              inDouble = false; pairs++
            }
          } else if (ch === '‘') {
            if (inSingle) issues.push({ i, msg: '单引号未闭合又出现左单引号‘' })
            else { inSingle = true; openSingle = i }
          } else if (ch === '’') {
            if (inSingle) { inSingle = false; pairs++ }
            else if (/[A-Za-z0-9]/.test(text[i - 1] || '') && /[A-Za-z0-9]/.test(text[i + 1] || '')) continue
            else issues.push({ i, msg: '多余的右单引号’（没有对应的左单引号‘）' })
          }
        }
        if (inSingle) issues.push({ i: openSingle, msg: '左单引号‘直到结尾仍未闭合' })
        if (inDouble) issues.push({ i: openDouble, msg: '左双引号“直到结尾仍未闭合' })
        issues.sort((a, b) => a.i - b.i)
        if (!issues.length) return '引号方向与配对正确：共检查 ' + pairs + ' 对中文弯引号，开合方向与嵌套顺序均规范。'
        const out = ['发现 ' + issues.length + ' 处引号问题：']
        issues.forEach(x => out.push(posText(text, x.i) + '：' + x.msg))
        return out.join('\n')
      }
    })

  /* 8. 省略号规范检查 */
  add('publishing-ellipsis', 'text', '省略号规范检查',
    '检查省略号写法：中文省略号应为两个六点省略号字符“……”；把连续 3 个及以上英文句点（...）、3 个及以上全角句号（。。。）或单个/三个以上“…”统一规范为“……”，直接粘贴正文',
    '他停顿了一下...然后说：“这个嘛…再想想……”\n第二段继续写。。。结束了。。', {
      '处理': s => {
        const text = requireText(s)
        const issues = []
        const re = /\.{3,}|。{3,}|…+/g
        let m, last = 0, normalized = ''
        while ((m = re.exec(text)) !== null) {
          normalized += text.slice(last, m.index)
          const raw = m[0]
          if (raw[0] === '…' && raw.length === 2) {
            normalized += raw
          } else {
            let suggestion
            if (raw[0] === '.') suggestion = '“' + raw + '”（' + raw.length + ' 个英文句点）应改为标准省略号“……”'
            else if (raw[0] === '。') suggestion = '“' + raw + '”（' + raw.length + ' 个全角句号）应改为标准省略号“……”'
            else suggestion = '“' + raw + '”（' + raw.length + ' 个省略号字符）应改为两个字符“……”'
            issues.push({ i: m.index, msg: suggestion })
            normalized += '……'
          }
          last = m.index + raw.length
        }
        normalized += text.slice(last)
        if (!issues.length) {
          const count = (text.match(/……/g) || []).length
          return '省略号使用规范：共发现 ' + count + ' 处标准省略号“……”，未发现不规范写法。'
        }
        const out = ['发现 ' + issues.length + ' 处省略号不规范：']
        issues.forEach(x => out.push(posText(text, x.i) + '：' + x.msg))
        out.push('规范化结果：', normalized)
        return out.join('\n')
      }
    })

  /* 9. 全角字母数字检查 */
  add('publishing-fullwidth-alnum', 'text', '全角字母数字检查',
    '检查正文中误入的全角英文字母（Ａ–Ｚ、ａ–ｚ）和全角数字（０–９），直接粘贴正文，按行列报告并给出对应半角字符；全角标点不在检查范围',
    '第１章 ＡＢＣ公司成立于２０２４年，共有员工３５０人。\n这里有一句正常的中文，包含 2025 和 PDF。', {
      '处理': s => {
        const text = requireText(s)
        const issues = []
        const re = /[Ａ-Ｚａ-ｚ０-９]/g
        let m
        while ((m = re.exec(text)) !== null) {
          const ch = m[0]
          const half = String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)
          issues.push({ i: m.index, ch, half })
        }
        if (!issues.length) return '未发现全角字母或数字：共检查 ' + toLines(text).length + ' 行，字母与数字均为规范写法。'
        const out = ['发现 ' + issues.length + ' 处全角字母或数字：']
        issues.forEach(x => out.push(posText(text, x.i) + '：“' + x.ch + '”应改为半角“' + x.half + '”'))
        return out.join('\n')
      }
    })

  /* 10. 繁简混用检查 */
  const VARIANT_PAIRS = ('汉漢 语語 书書 国國 学學 时時 会會 为為 这這 个個 们們 来來 对對 说說 过過 还還 进進 运運 动動 经經 济濟 ' +
    '现現 实實 际際 电電 视視 机機 关關 统統 计計 报報 纸紙 编編 辑輯 战戰 场場 长長 门門 问問 间間 闻聞 题題 页頁 项項 ' +
    '顺順 须須 结結 构構 设設 备備 资資 产產 业業 务務 员員 团團 队隊 乡鄉 县縣 镇鎮 农農 渔漁 猎獵 医醫 药藥 护護 师師 ' +
    '试試 验驗 证證 检檢 测測 评評 审審 阅閱 读讀 写寫 听聽 见見 观觀 觉覺 认認 识識 记記 忆憶 论論 议議 讲講 话話 谈談 ' +
    '请請 谢謝 让讓 给給 钱錢 银銀 铁鐵 钢鋼 铜銅 矿礦 热熱 灯燈 炉爐 烧燒 炼煉 压壓 厂廠 厅廳 厨廚 厕廁 顾顧 买買 ' +
    '卖賣 货貨 购購 贵貴 费費 贺賀 赞贊 赛賽 输輸 赢贏 转轉 载載 车車 轮輪 软軟 轻輕 较較 辆輛 边邊 达達 远遠 连連 ' +
    '选選 遗遺 邮郵 郑鄭 释釋 错錯 键鍵 镜鏡 钟鐘 链鏈 锁鎖 锋鋒 锐銳 销銷 锅鍋 锻鍛 爱愛 碍礙 摆擺 败敗 办辦 帮幫 ' +
    '宝寶 币幣 毕畢 标標 宾賓 补補 财財 参參 仓倉 层層 偿償 彻徹 尘塵 陈陳 衬襯 称稱 惩懲 迟遲 处處 触觸 传傳 创創 ' +
    '纯純 词詞 聪聰 丛叢 担擔 胆膽 导導 岛島 敌敵 递遞 点點 东東 冻凍 栋棟 独獨 断斷 顿頓 夺奪 堕墮 儿兒 尔爾 罚罰 ' +
    '阀閥 讽諷 凤鳳 妇婦 该該 钙鈣 盖蓋 赶趕 巩鞏 沟溝 广廣 归歸 龟龜 规規 韩韓 号號 轰轟 壶壺 沪滬 怀懷 坏壞 欢歡 ' +
    '环環 换換 挥揮 辉輝 击擊 鸡雞 积積 极極 级級 挤擠 继繼 纪紀 夹夾 价價 艰艱 歼殲 拣揀 简簡 荐薦 剑劍 奖獎 酱醬 ' +
    '胶膠 阶階 节節 洁潔 紧緊 谨謹 惊驚 竞競 旧舊 剧劇 据據 惧懼 绝絕 军軍 开開 凯凱 垦墾 恳懇 块塊 亏虧 扩擴 阔闊 ' +
    '蜡蠟 腊臘 莱萊 赖賴 兰蘭 拦攔 栏欄 烂爛 劳勞 涝澇 乐樂 垒壘 类類 泪淚 离離 礼禮 丽麗 厉厲 励勵 联聯 怜憐 练練 ' +
    '粮糧 两兩 疗療 辽遼 临臨 邻鄰 灵靈 岭嶺 领領 刘劉 龙龍 娄婁 楼樓 芦蘆 卢盧 陆陸 虏虜 鲁魯 录錄 虑慮 乱亂 罗羅 ' +
    '萝蘿 络絡 妈媽 马馬 迈邁 麦麥 满滿 猫貓 贸貿 闷悶 梦夢 弥彌 谜謎 绵綿 庙廟 灭滅 悯憫 鸣鳴 亩畝 纳納 难難 恼惱 ' +
    '脑腦 闹鬧 拟擬 酿釀 鸟鳥 聂聶 宁寧 齐齊 岂豈 启啟 气氣 迁遷 签簽 谦謙 浅淺 谴譴 枪槍 墙牆 蔷薔 抢搶 桥橋 窍竅 ' +
    '亲親 氢氫 倾傾 庆慶 琼瓊 穷窮 区區 驱驅 权權 劝勸 扰擾 荣榮 绕繞 洒灑 萨薩 伞傘 丧喪 扫掃 涩澀 杀殺 纱紗 晒曬 ' +
    '伤傷 赏賞 绍紹 谁誰 绅紳 婶嬸 圣聖 胜勝 狮獅 湿濕 诗詩 蚀蝕 势勢 适適 饰飾 寿壽 兽獸 术術 树樹 帅帥 双雙 硕碩 ' +
    '烁爍 丝絲 饲飼 苏蘇 诉訴 肃肅 虽雖 随隨 孙孫 损損 缩縮 琐瑣 态態 摊攤 贪貪 叹嘆 汤湯 烫燙 涛濤 讨討 腾騰 体體 ' +
    '条條 头頭 图圖 颓頹 蜕蛻 脱脫 鸵鴕 驼駝 椭橢 洼窪 袜襪 弯彎 湾灣 顽頑 万萬 网網 韦韋 违違 围圍 维維 伟偉 伪偽 ' +
    '纬緯 谓謂 卫衛 温溫 纹紋 稳穩 瓮甕 挝撾 蜗蝸 涡渦 窝窩 卧臥 呜嗚 钨鎢 乌烏 无無 芜蕪 吴吳 坞塢 雾霧 误誤 牺犧 ' +
    '袭襲 习習 铣銑 戏戲 细細 虾蝦 辖轄 峡峽 侠俠 狭狹 厦廈 吓嚇 鲜鮮 贤賢 衔銜 闲閒 显顯 险險 献獻 馅餡 羡羨 宪憲 ' +
    '线線 厢廂 镶鑲 详詳 响響 萧蕭 晓曉 啸嘯 蝎蠍 协協 挟挾 携攜 胁脅 谐諧 泻瀉 锌鋅 兴興 汹洶 锈鏽 绣繡 虚虛 嘘噓 ' +
    '许許 绪緒 续續 轩軒 悬懸 癣癬 绚絢 询詢 寻尋 驯馴 训訓 讯訊 逊遜 鸦鴉 鸭鴨 哑啞 亚亞 讶訝 盐鹽 严嚴 颜顏 阎閻 ' +
    '艳艷 厌厭 砚硯 谚諺 鸯鴦 杨楊 扬揚 疡瘍 阳陽 痒癢 养養 样樣 瑶瑤 摇搖 尧堯 遥遙 钥鑰 爷爺 颐頤 蚁蟻 义義 ' +
    '诣詣 译譯 异異 绎繹 荫蔭 阴陰 饮飲 隐隱 樱櫻 婴嬰 鹰鷹 应應 缨纓 莹瑩 萤螢 营營 荧熒 蝇蠅 颖穎 哟喲 拥擁 ' +
    '佣傭 踊踴 咏詠 涌湧 优優 忧憂 铀鈾 犹猶 诱誘 舆輿 鱼魚 娱娛 与與 屿嶼 狱獄 誉譽 预預 驭馭 鸳鴛 渊淵 辕轅 ' +
    '园園 圆圓 缘緣 愿願 约約 跃躍 粤粵 悦悅 匀勻 陨隕 蕴蘊 韵韻 杂雜 灾災 攒攢 暂暫 赃贓 凿鑿 枣棗 责責 择擇 ' +
    '则則 泽澤 贼賊 赠贈 轧軋 闸閘 诈詐 斋齋 债債 毡氈 盏盞 斩斬 辗輾 崭嶄 栈棧 绽綻 张張 涨漲 帐帳 账賬 胀脹 ' +
    '赵趙 蛰蟄 辙轍 贞貞 针針 侦偵 诊診 阵陣 挣掙 睁睜 争爭 帧幀 证證 织織 职職 执執 挚摯 掷擲 帜幟 质質 滞滯 ' +
    '终終 种種 众眾 皱皺 昼晝 骤驟 猪豬 诸諸 诛誅 烛燭 嘱囑 贮貯 铸鑄 筑築 驻駐 专專 砖磚 赚賺 桩樁 装裝 妆妝 ' +
    '壮壯 状狀 锥錐 赘贅 坠墜 缀綴 谆諄 浊濁 兹茲 渍漬 踪蹤 综綜 总總 纵縱 邹鄒 组組 钻鑽 诅詛').split(/\s+/)
  const S2T = {}, T2S = {}
  VARIANT_PAIRS.forEach(pair => {
    const a = Array.from(pair)
    if (a.length === 2) { S2T[a[0]] = a[1]; T2S[a[1]] = a[0] }
  })
  add('publishing-variant-chars', 'text', '繁简混用检查',
    '依据常用繁简对照表（如 汉/漢、语/語、书/書、国/國、编/編、辑/輯）检查同一篇文稿中是否同时出现简化字与繁体字；直接粘贴正文，报告两类用字数量及前 20 处位置',
    '这篇文稿讨论汉语出版与编辑规范。\n另一段却写成：這篇文稿討論漢語出版與編輯規範。', {
      '处理': s => {
        const text = requireText(s)
        const simp = [], trad = []
        for (let i = 0; i < text.length; i++) {
          const ch = text[i]
          if (Object.prototype.hasOwnProperty.call(S2T, ch)) simp.push({ i, ch, other: S2T[ch], kind: '简体', otherKind: '繁体' })
          else if (Object.prototype.hasOwnProperty.call(T2S, ch)) trad.push({ i, ch, other: T2S[ch], kind: '繁体', otherKind: '简体' })
        }
        if (!simp.length && !trad.length) return '未发现繁简混用：文本中未检出对照表中的繁简差异字（共检查 ' + toLines(text).length + ' 行）。'
        if (!simp.length || !trad.length) {
          return '未发现繁简混用：' + (simp.length ? '简体对照字 ' + simp.length + ' 个，繁体对照字 0 个' : '简体对照字 0 个，繁体对照字 ' + trad.length + ' 个') + '，用字体系一致。'
        }
        const all = simp.concat(trad).sort((a, b) => a.i - b.i)
        const out = ['发现繁简混用：简体字 ' + simp.length + ' 个（' + Array.from(new Set(simp.map(x => x.ch))).join('') + '），繁体字 ' + trad.length + ' 个（' + Array.from(new Set(trad.map(x => x.ch))).join('') + '）']
        all.slice(0, 20).forEach(x => out.push(posText(text, x.i) + '：“' + x.ch + '”（' + x.kind + '字，对应' + x.otherKind + '“' + x.other + '”）'))
        if (all.length > 20) out.push('……另有 ' + (all.length - 20) + ' 处未列出')
        return out.join('\n')
      }
    })

  /* 11. 常见错别词检查 */
  const TYPO_TABLE = {
    '按耐不住': '按捺不住', '迫不急待': '迫不及待', '一如继往': '一如既往', '再接再励': '再接再厉', '穿流不息': '川流不息',
    '默守成规': '墨守成规', '世外桃园': '世外桃源', '走头无路': '走投无路', '一股作气': '一鼓作气', '不容质疑': '不容置疑',
    '不径而走': '不胫而走', '甘败下风': '甘拜下风', '出奇不意': '出其不意', '美仑美奂': '美轮美奂', '谈笑风声': '谈笑风生',
    '鼎立相助': '鼎力相助', '声名雀起': '声名鹊起', '金榜提名': '金榜题名', '沤心沥血': '呕心沥血', '卑躬曲膝': '卑躬屈膝',
    '直接了当': '直截了当', '披星带月': '披星戴月', '张灯结采': '张灯结彩', '一愁莫展': '一筹莫展', '相形见拙': '相形见绌',
    '蜂涌而至': '蜂拥而至', '滥芋充数': '滥竽充数', '黄梁美梦': '黄粱美梦', '娇揉造作': '矫揉造作', '再所不惜': '在所不惜',
    '仗义直言': '仗义执言', '明火执杖': '明火执仗', '病入膏盲': '病入膏肓', '灸手可热': '炙手可热', '趋之若骛': '趋之若鹜',
    '声名狼籍': '声名狼藉', '不落巢臼': '不落窠臼', '刚腹自用': '刚愎自用', '搬门弄斧': '班门弄斧', '泌人心脾': '沁人心脾',
    '心无旁鹜': '心无旁骛', '好高鹜远': '好高骛远', '迫在眉捷': '迫在眉睫', '关怀倍至': '关怀备至', '布署': '部署',
    '家俱': '家具', '精萃': '精粹', '蜇伏': '蛰伏', '磬竹难书': '罄竹难书', '修茸': '修葺', '肆业': '肄业', '编篡': '编纂',
    '暴戾恣雎': '暴戾恣睢', '叱诧风云': '叱咤风云', '缠绵悱测': '缠绵悱恻', '风声鹤泪': '风声鹤唳', '浮想联篇': '浮想联翩',
    '火中取粟': '火中取栗', '集思广议': '集思广益', '矫往过正': '矫枉过正', '揭杆而起': '揭竿而起', '棉里藏针': '绵里藏针',
    '砰然心动': '怦然心动', '人情事故': '人情世故', '如法泡制': '如法炮制', '食不裹腹': '食不果腹', '首当其充': '首当其冲',
    '束手就禽': '束手就擒', '妄自匪薄': '妄自菲薄', '委屈求全': '委曲求全', '温文而雅': '温文尔雅', '无精打彩': '无精打采',
    '相儒以沫': '相濡以沫', '消声匿迹': '销声匿迹', '兴高彩烈': '兴高采烈', '一诺千斤': '一诺千金', '阴谋鬼计': '阴谋诡计',
    '饮鸠止渴': '饮鸩止渴', '与日具增': '与日俱增', '越俎代疱': '越俎代庖', '振耳欲聋': '震耳欲聋', '支言片语': '只言片语',
    '中流抵柱': '中流砥柱', '众口烁金': '众口铄金', '自出机抒': '自出机杼', '坐阵指挥': '坐镇指挥', '名信片': '明信片',
    '渡假村': '度假村', '渡假': '度假', '侯车室': '候车室', '松驰': '松弛', '寒喧': '寒暄', '脉博': '脉搏', '凋蔽': '凋敝'
  }
  add('publishing-typo-words', 'text', '常见错别词检查',
    '按内置常见错别词/成语表检查文稿（如“迫不急待→迫不及待”“再接再励→再接再厉”“布署→部署”），直接粘贴正文，按行列报告疑似错别词与正确写法',
    '他迫不急待地打开稿件，发现其中布署的工作一如继往地细致。\n这篇文章文从字顺，没有发现问题。', {
      '处理': s => {
        const text = requireText(s)
        const hits = []
        Object.keys(TYPO_TABLE).forEach(wrong => {
          let from = 0
          while (true) {
            const idx = text.indexOf(wrong, from)
            if (idx < 0) break
            hits.push({ i: idx, wrong, right: TYPO_TABLE[wrong] })
            from = idx + wrong.length
          }
        })
        hits.sort((a, b) => a.i - b.i || b.wrong.length - a.wrong.length)
        // 去掉被更长错词完全覆盖的重复项（如“渡假村”与“渡假”）
        const filtered = hits.filter(h => !hits.some(o => o !== h && o.i <= h.i && o.i + o.wrong.length >= h.i + h.wrong.length && o.wrong.length > h.wrong.length))
        if (!filtered.length) return '未发现常见错别词：共检查 ' + toLines(text).length + ' 行，未命中内置错别词表（' + Object.keys(TYPO_TABLE).length + ' 条）。'
        const out = ['发现 ' + filtered.length + ' 处疑似错别词：']
        filtered.forEach(x => out.push(posText(text, x.i) + '：“' + x.wrong + '”应为“' + x.right + '”'))
        return out.join('\n')
      }
    })

  /* 12. 重复段落检查 */
  add('publishing-dup-paragraphs', 'text', '重复段落检查',
    '空行分隔段落，检查稿件中内容重复的段落（忽略段内换行与多余空白，少于 10 个非空白字符的短段落不纳入检查）；直接粘贴正文，报告重复组、出现次数、段落序号与起始行',
    '第一段：出版工作需要严谨细致的态度。\n\n第二段：编辑应当逐字核对引文与数据。\n\n第一段：出版工作需要严谨细致的态度。\n\n（完）\n\n（完）', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const paras = []
        let cur = null
        lines.forEach((line, idx) => {
          if (!line.trim()) { if (cur) { paras.push(cur); cur = null } return }
          if (!cur) cur = { lines: [], start: idx + 1 }
          cur.lines.push(line)
        })
        if (cur) paras.push(cur)
        if (!paras.length) fail('未识别到段落，请输入非空正文')
        let skipped = 0
        const groups = new Map()
        paras.forEach((p, idx) => {
          const raw = p.lines.join(' ').trim()
          const key = raw.replace(/\s+/g, ' ')
          if (Array.from(key.replace(/\s/g, '')).length < 10) { skipped++; return }
          if (!groups.has(key)) groups.set(key, { key, items: [] })
          groups.get(key).items.push({ no: idx + 1, start: p.start })
        })
        const dups = Array.from(groups.values()).filter(g => g.items.length > 1)
        if (!dups.length) return '未发现重复段落：共检查 ' + paras.length + ' 个段落' + (skipped ? '（其中 ' + skipped + ' 个短段落未纳入检查）' : '') + '，内容均不重复。'
        const out = ['发现 ' + dups.length + ' 组重复段落（共 ' + paras.length + ' 个段落，' + skipped + ' 个短段落未纳入检查）：']
        dups.forEach((g, gi) => {
          const excerpt = Array.from(g.key).slice(0, 24).join('') + (Array.from(g.key).length > 24 ? '……' : '')
          out.push('第 ' + (gi + 1) + ' 组：出现 ' + g.items.length + ' 次；段落序号 ' + g.items.map(x => x.no).join('、') + '；起始行 ' + g.items.map(x => '第 ' + x.start + ' 行').join('、'))
          out.push('  内容：“' + excerpt + '”')
        })
        return out.join('\n')
      }
    })

  /* 13. 标题序号连续性检查 */
  add('publishing-heading-number', 'text', '标题序号连续性检查',
    '每行一个标题，行首为多级数字编号（如“1 绪论”“1.1 背景”“2.1.3 方法”，编号后接空格、顿号或全角句点），其余行忽略；检查是否从 1 开始、逐级递增、无跳号重号与层级跳跃',
    '1 绪论\n1.1 研究背景\n1.2 研究意义\n2 研究方法\n2.1 数据来源\n2.3 实验设计\n3 结论', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const heads = []
        text.split('\n').forEach((raw, idx) => {
          const t = raw.trim()
          if (!t) return
          if (/^\d+(?:\.\d+)*$/.test(t)) fail('第 ' + (idx + 1) + ' 行标题只有编号“' + t + '”，缺少标题文字')
          const m = /^(\d+(?:\.\d+)*)(?:[ \t\u3000]+|[、．]|\.(?=[ \t\u3000]|$))[ \t\u3000]*(.*)$/.exec(t)
          if (!m) return
          if (!m[2].trim()) fail('第 ' + (idx + 1) + ' 行标题只有编号“' + m[1] + '”，缺少标题文字')
          heads.push({ no: m[1], parts: m[1].split('.').map(x => Number(x)), line: idx + 1, title: m[2].trim() })
        })
        if (!heads.length) fail('未识别到数字标题行（示例格式：1 绪论 / 1.1 研究背景 / 2 研究方法）')
        const issues = []
        let last = null, maxLevel = 0
        heads.forEach(h => {
          maxLevel = Math.max(maxLevel, h.parts.length)
          const p = h.parts
          if (p.some(x => !Number.isSafeInteger(x))) fail('第 ' + h.line + ' 行标题编号“' + h.no + '”数值过大')
          if (!last) {
            if (!(p.length === 1 && p[0] === 1)) issues.push('第 ' + h.line + ' 行：首个标题编号应为“1”，实际为“' + h.no + '”')
            last = p.slice(); return
          }
          if (p.length > last.length + 1) {
            issues.push('第 ' + h.line + ' 行：标题层级跳跃，从 ' + last.length + ' 级（' + last.join('.') + '）跳到 ' + p.length + ' 级（' + h.no + '）')
            last = p.slice(); return
          }
          let expected
          if (p.length === last.length + 1) expected = last.concat([1])
          else expected = last.slice(0, p.length - 1).concat([last[p.length - 1] + 1])
          if (expected.length !== p.length || expected.some((v, i) => v !== p[i])) {
            issues.push('第 ' + h.line + ' 行：编号“' + h.no + '”不符合顺序，期望“' + expected.join('.') + '”')
          }
          last = p.slice()
        })
        if (!issues.length) return '标题序号连续：共检查 ' + heads.length + ' 个标题，最大层级 ' + maxLevel + ' 级，均从 1 起逐级递增。'
        return '发现 ' + issues.length + ' 处标题序号问题（共 ' + heads.length + ' 个标题）：\n' + issues.join('\n')
      }
    })

  /* 14. 图表题注引用核对 */
  add('publishing-figref-check', 'text', '图表题注引用核对',
    '每行一个题注或正文：题注行以“图1 标题”“表1：标题”（图/表+整数+分隔符/空格）开头，其余行视为正文并按“图1”“表2”识别引用；核对缺号、重号、引用未定义图表及未被引用的题注',
    '图1 系统总体架构\n图2 数据处理流程\n表1 字段说明\n由图1可知系统分为三层，具体字段见表1，流程见图4。\n图2展示了核心处理过程。', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const capRe = /^\s*(图|表)\s*(\d+)(?:\s*[：:、—–]\s*|\s*[.．](?!\d)\s*|\s+)(\S.*)$/
        const caps = { 图: new Map(), 表: new Map() }
        const capLines = new Set()
        const dupErrors = [], seqErrors = [], refErrors = [], warnings = []
        let capCount = 0
        lines.forEach((line, idx) => {
          const m = capRe.exec(line)
          if (!m) return
          capLines.add(idx)
          const type = m[1], num = Number(m[2]), lineNo = idx + 1
          if (!Number.isSafeInteger(num) || num < 1) { seqErrors.push('第 ' + lineNo + ' 行：题注编号“' + m[2] + '”无效，应为从 1 开始的正整数'); return }
          capCount++
          if (caps[type].has(num)) {
            dupErrors.push('第 ' + lineNo + ' 行：' + type + num + ' 重复定义（首次定义在第 ' + caps[type].get(num).line + ' 行）')
          } else {
            caps[type].set(num, { line: lineNo, used: false, title: m[3].trim() })
          }
        })
        if (!capCount) fail('未识别到图表题注（示例格式：图1 系统架构 / 表1：字段说明）')
        ;['图', '表'].forEach(type => {
          const nums = Array.from(caps[type].keys()).sort((a, b) => a - b)
          if (!nums.length) return
          const max = nums[nums.length - 1]
          const missing = []
          for (let n = 1; n <= max; n++) if (!caps[type].has(n)) missing.push(n)
          if (missing.length) seqErrors.push(type + '编号不连续，缺少：' + missing.map(n => type + n).join('、'))
        })
        const refRe = /(图|表)\s*(\d+)/g
        let refCount = 0
        lines.forEach((line, idx) => {
          if (capLines.has(idx)) return
          let m
          refRe.lastIndex = 0
          while ((m = refRe.exec(line)) !== null) {
            const type = m[1], num = Number(m[2])
            const prev = m.index > 0 ? line[m.index - 1] : ''
            if (type === '图' && '企试地蓝宏构版草绘意视截'.indexOf(prev) >= 0) continue
            if (type === '表' && '代发列外仪手电水钟量课图报年填制'.indexOf(prev) >= 0) continue
            // “图1-1”“图1.2”等章节式编号不属于本工具的整数编号体系，跳过以免误判为对图1的引用
            if (/^\s*[-–—.．]\s*\d/.test(line.slice(refRe.lastIndex))) continue
            if (!Number.isSafeInteger(num) || num < 1) continue
            refCount++
            if (!caps[type].has(num)) {
              refErrors.push('第 ' + (idx + 1) + ' 行：正文引用了未定义的“' + type + num + '”')
            } else {
              caps[type].get(num).used = true
            }
          }
        })
        ;['图', '表'].forEach(type => {
          Array.from(caps[type].keys()).sort((a, b) => a - b).forEach(num => {
            const c = caps[type].get(num)
            if (!c.used) warnings.push(type + num + '（第 ' + c.line + ' 行）未被正文引用')
          })
        })
        const counts = '图 ' + caps['图'].size + ' 个、表 ' + caps['表'].size + ' 个'
        const allErrors = dupErrors.concat(seqErrors, refErrors)
        if (!allErrors.length && !warnings.length) {
          return '图表编号与引用核对通过：共 ' + counts + '，正文引用 ' + refCount + ' 处，无缺号、重号、悬空引用或未引用题注。'
        }
        const out = ['图表题注与引用核对：' + counts + '，正文引用 ' + refCount + ' 处。']
        if (allErrors.length) { out.push('问题（' + allErrors.length + ' 处）：'); allErrors.forEach(x => out.push('- ' + x)) }
        if (warnings.length) { out.push('提示（' + warnings.length + ' 处）：'); warnings.forEach(x => out.push('- ' + x)) }
        return out.join('\n')
      }
    })

  /* 15. 目录点线对齐 */
  const TOC_WIDTH = 38
  add('publishing-toc-leader', 'text', '目录点线对齐',
    '每行一条目录项，格式“标题|页码”（也可用 Tab 或全角竖线分隔，或“标题,页码”）；按固定显示宽度 38 列（汉字计 2 列、半角计 1 列）右对齐页码并用点线填充，过长标题截断加“…”',
    '第一章 绪论|1\n1.1 研究背景与意义|3\n1.2 国内外研究现状综述与主要研究方法|12\n第二章 系统设计|45', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const rows = []
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          let title = '', pageStr = ''
          let cut = -1
          for (const sep of ['\t', '|', '｜']) { const k = raw.indexOf(sep); if (k >= 0 && (cut < 0 || k < cut)) cut = k }
          if (cut >= 0) {
            title = raw.slice(0, cut).trim(); pageStr = raw.slice(cut + 1).trim()
          } else {
            const c1 = raw.lastIndexOf(','), c2 = raw.lastIndexOf('，')
            const k = Math.max(c1, c2)
            if (k < 0) fail('第 ' + lineNo + ' 行格式错误：应为“标题|页码”“标题,页码”或 Tab 分隔')
            title = raw.slice(0, k).trim(); pageStr = raw.slice(k + 1).trim()
          }
          if (!title) fail('第 ' + lineNo + ' 行标题不能为空')
          if (!/^\d+$/.test(pageStr)) fail('第 ' + lineNo + ' 行页码必须是正整数：' + (pageStr || '空'))
          const page = Number(pageStr)
          if (!Number.isSafeInteger(page) || page < 1 || page > 99999) fail('第 ' + lineNo + ' 行页码必须在 1 到 99999 之间')
          pageStr = String(page)
          const pageW = textWidth(pageStr)
          let titleDisp = title, titleW = textWidth(title)
          const maxTitleW = TOC_WIDTH - pageW - 4
          if (titleW > maxTitleW) {
            let cutText = '', w = 0
            for (const ch of title) {
              const cw = charWidth(ch)
              if (w + cw > maxTitleW - 2) break
              cutText += ch; w += cw
            }
            titleDisp = cutText + '…'; titleW = textWidth(titleDisp)
          }
          const dotW = TOC_WIDTH - titleW - pageW - 2
          rows.push(titleDisp + ' ' + '.'.repeat(Math.max(2, dotW)) + ' ' + pageStr)
        })
        if (!rows.length) fail('请输入至少一条目录项（格式：标题|页码）')
        return rows.join('\n')
      }
    })

  /* 16. 书后索引合并 */
  function compressPages(pages) {
    const out = []
    let i = 0
    while (i < pages.length) {
      let j = i
      while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++
      const len = j - i + 1
      if (len >= 3) out.push(pages[i] + '-' + pages[j])
      else for (let k = i; k <= j; k++) out.push(String(pages[k]))
      i = j + 1
    }
    return out.join(',')
  }
  add('publishing-index-merge', 'text', '书后索引合并',
    '每行“词条|页码列表”（分隔符也可用 Tab 或全角竖线），页码用逗号/顿号/空格分隔，连续范围可写 a-b；合并同一词条、去重并升序排列，连续 3 页及以上自动压缩为“起-止”，按词条首次出现顺序输出',
    '排版|12,15,16,17\n校对|3,4\n排版|18,20\n校对|5-7,3\n装帧设计|1', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const map = new Map()
        let totalPages = 0
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          let cut = -1
          for (const sep of ['|', '｜', '\t']) { const k = raw.indexOf(sep); if (k >= 0 && (cut < 0 || k < cut)) cut = k }
          if (cut < 0) fail('第 ' + lineNo + ' 行格式错误：应为“词条|页码列表”')
          const term = raw.slice(0, cut).trim()
          const expr = raw.slice(cut + 1).trim()
          if (!term) fail('第 ' + lineNo + ' 行词条不能为空')
          if (term.length > 100) fail('第 ' + lineNo + ' 行词条过长（上限 100 字符）')
          if (!expr) fail('第 ' + lineNo + ' 行页码列表不能为空')
          if (!map.has(term)) map.set(term, new Set())
          const set = map.get(term)
          const tokens = expr.split(/[,，、\s]+/).filter(Boolean)
          if (!tokens.length) fail('第 ' + lineNo + ' 行页码列表不能为空')
          tokens.forEach(tok => {
            let a, b
            const rm = /^(\d+)\s*[-–—~～]\s*(\d+)$/.exec(tok)
            if (rm) {
              a = toInt(rm[1], '第 ' + lineNo + ' 行页码', 1, 99999)
              b = toInt(rm[2], '第 ' + lineNo + ' 行页码', 1, 99999)
              if (a > b) fail('第 ' + lineNo + ' 行页码范围“' + tok + '”起止颠倒')
              if (b - a + 1 > 500) fail('第 ' + lineNo + ' 行页码范围“' + tok + '”超过 500 页，请拆分输入')
              for (let p = a; p <= b; p++) { if (!set.has(p)) { set.add(p); totalPages++ } }
            } else if (/^\d+$/.test(tok)) {
              a = toInt(tok, '第 ' + lineNo + ' 行页码', 1, 99999)
              if (!set.has(a)) { set.add(a); totalPages++ }
            } else if (/^\d+\s*[-–—~～]\s*\d*$/.test(tok) || /^[-–—~～]\s*\d+$/.test(tok)) {
              fail('第 ' + lineNo + ' 行页码范围“' + tok + '”不完整，请写成 a-b')
            } else {
              fail('第 ' + lineNo + ' 行页码“' + tok + '”无效，应为 1–99999 的整数或 a-b 范围')
            }
          })
          if (totalPages > 100000) fail('索引页码总数超过 100000，无法合并')
        })
        if (!map.size) fail('请输入至少一条索引词条（格式：词条|页码列表）')
        const out = ['书后索引（共 ' + map.size + ' 个词条，' + totalPages + ' 条页码）：']
        map.forEach((set, term) => {
          const pages = Array.from(set).sort((a, b) => a - b)
          out.push(term + '：' + compressPages(pages))
        })
        return out.join('\n')
      }
    })

  /* 17. 章节标题重编号（Markdown 标题） */
  add('publishing-md-heading-number', 'text', '章节标题重编号',
    '识别 Markdown 标题行（1–4 个 # 后接空格和标题文字），按出现顺序自动编排多级编号：一级 1、2…，二级 1.1、1.2…，三级 1.1.1…；非标题行原样保留，层级跳跃报错',
    '# 绪论\n## 研究背景\n## 研究意义\n# 研究方法\n## 数据来源\n## 实验设计\n# 结论', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const counters = [0, 0, 0, 0]
        let prevLevel = 0, headingCount = 0
        const out = lines.map((line, idx) => {
          if (!/^[ \t]*#/.test(line)) return line
          const m = /^[ \t]*(#{1,4})[ \t]+(.+?)\s*$/.exec(line)
          if (!m) fail('第 ' + (idx + 1) + ' 行标题格式错误：应为 1–4 个 # 后接空格和标题文字（如 ## 研究背景）')
          const level = m[1].length
          if (headingCount > 0 && level > prevLevel + 1) {
            fail('第 ' + (idx + 1) + ' 行标题层级跳跃：从 ' + prevLevel + ' 级直接跳到 ' + level + ' 级，请补上中间层级标题')
          }
          counters[level - 1]++
          for (let k = level; k < 4; k++) counters[k] = 0
          prevLevel = level; headingCount++
          const number = counters.slice(0, level).join('.')
          return m[1] + ' ' + number + ' ' + m[2].trim()
        })
        if (!headingCount) fail('未识别到 Markdown 标题（请使用 1–4 个 # 加空格开头，如 # 绪论）')
        return '已为 ' + headingCount + ' 个标题重排编号（最大 4 级）：\n' + out.join('\n')
      }
    })

  /* 18. 禁则折行模拟 */
  function lbUnits(ch) {
    const cp = ch.codePointAt(0)
    if (cp >= 0x300 && cp <= 0x36F) return 0
    if (cp < 0x80) return 1
    return 2
  }
  function wrapKinsoku(para, max2) {
    const chars = Array.from(para.trim())
    const lines = []
    let cur = [], curW = 0, i = 0
    const weight = arr => arr.reduce((a, c) => a + lbUnits(c), 0)
    while (i < chars.length) {
      const ch = chars[i], u = lbUnits(ch)
      if (curW + u <= max2) { cur.push(ch); curW += u; i++; continue }
      if (!cur.length) { cur.push(ch); curW += u; i++; continue }
      if (NO_START.has(ch)) {
        cur.push(ch); curW += u; i++
        lines.push(cur); cur = []; curW = 0; continue
      }
      if (/[A-Za-z0-9]/.test(ch) && /[A-Za-z0-9]/.test(cur[cur.length - 1])) {
        let k = cur.length
        while (k > 0 && /[A-Za-z0-9]/.test(cur[k - 1])) k--
        if (k > 0) {
          const run = cur.splice(k)
          const runW = weight(run)
          if (cur.length) lines.push(cur)
          cur = run; curW = runW
          continue
        }
      }
      const carry = []
      while (cur.length > 0 && NO_END.has(cur[cur.length - 1])) carry.unshift(cur.pop())
      curW = weight(cur)
      if (cur.length) lines.push(cur)
      cur = carry; curW = weight(carry)
      if (cur.length && curW + u > max2) { lines.push(cur); cur = []; curW = 0 }
    }
    if (cur.length) lines.push(cur)
    return lines.map(l => l.join('').replace(/[ \t]+$/, '')).filter(l => l.length > 0)
  }
  add('publishing-linebreak', 'text', '禁则折行模拟',
    '首行填每行宽度（4–80 的整数，全角单位；半角字符计 0.5 列，汉字与全角标点计 1 列），其余每行一段；按贪心法折行并处理禁则：行首禁则标点悬挂在前一行末，行尾左括号类标点移至下一行，英文单词/数字尽量不拆开；段与段之间空一行',
    '8\n他说：“这是一段用于测试禁则折行的中文句子，结果应当正确。”\n出版编辑工作要重视标点符号的规范使用，避免出现行首禁则问题。', {
      '处理': s => {
        const rawLines = toLines(requireText(s))
        let first = 0
        while (first < rawLines.length && !rawLines[first].trim()) first++
        if (first >= rawLines.length) fail('首行必须填写每行宽度（4–80 的整数）')
        const head = rawLines[first].trim()
        if (!/^\d+$/.test(head)) fail('首行必须填写每行宽度（4–80 的整数，单位：全角字），实际为“' + head + '”')
        const W = Number(head)
        if (W < 4 || W > 80) fail('每行宽度必须在 4 到 80 之间，实际为 ' + W)
        const paras = rawLines.slice(first + 1).filter(l => l.trim())
        if (!paras.length) fail('请在首行宽度之后输入至少一个段落')
        if (paras.length > 200) fail('段落数超过 200，请分批模拟折行')
        const blocks = paras.map(p => {
          if (Array.from(p.trim()).length > 2000) fail('单个段落超过 2000 字符，请分段后重试')
          return wrapKinsoku(p, W * 2).join('\n')
        })
        return '按每行 ' + W + ' 个全角字折行（半角计 0.5 字，行首禁则悬挂、行尾开括号后移），共 ' + paras.length + ' 段：\n\n' + blocks.join('\n\n')
      }
    })

  /* 19. 段首缩进检查 */
  add('publishing-indent-check', 'text', '段首缩进检查',
    '每行视为一个段落（空行忽略），逐行检查首行缩进：规范为 2 个全角空格（或等宽的 4 个半角空格，显示宽度 4 列）；直接粘贴稿件正文，报告缺少缩进、缩进不足/过多或使用制表符的段落与行号',
    '　　第一段缩进正确，使用两个全角空格。\n这一段没有首行缩进，需要补足。\n  这一段只有两个半角空格，缩进不足。\n\n　　第二段首行正确。\n    这一行有四个半角空格。', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const issues = []
        let count = 0
        lines.forEach((line, idx) => {
          if (!line.trim()) return
          count++
          const lead = (/^[ \t\u3000]*/.exec(line) || [''])[0]
          if (!/\S/.test(line.slice(lead.length))) return
          if (lead.indexOf('\t') >= 0) {
            issues.push('第 ' + count + ' 段（第 ' + (idx + 1) + ' 行）：缩进包含制表符，请改用 2 个全角空格或 4 个半角空格')
            return
          }
          let w = 0
          for (const ch of lead) w += ch === '\u3000' ? 2 : 1
          if (w === 4) return
          if (w === 0) issues.push('第 ' + count + ' 段（第 ' + (idx + 1) + ' 行）：缺少首行缩进（应为 2 个全角空格或 4 个半角空格）')
          else if (w < 4) issues.push('第 ' + count + ' 段（第 ' + (idx + 1) + ' 行）：缩进不足，实际 ' + w + ' 列，应为 4 列（2 个全角空格或 4 个半角空格）')
          else issues.push('第 ' + count + ' 段（第 ' + (idx + 1) + ' 行）：缩进过多，实际 ' + w + ' 列，应为 4 列（2 个全角空格或 4 个半角空格）')
        })
        if (!count) fail('未识别到正文段落，请输入非空文本')
        if (!issues.length) return '段落首行缩进规范：共检查 ' + count + ' 个段落，首行缩进全部为 2 个全角空格（或 4 个半角空格）。'
        return '发现 ' + issues.length + ' 处段首缩进问题（共 ' + count + ' 个段落）：\n' + issues.join('\n')
      }
    })

  /* 20. 超长句检查 */
  add('publishing-long-sentence', 'text', '超长句检查',
    '以句号、问号、感叹号（。！？!?）及换行为句界，句长按非空白字符计（含句末标点），列出超过 60 字的句子；直接粘贴正文，报告所在行列、字数与句首摘录',
    '这是一句正常长度的句子。\n这一句非常长，' + '用来测试超长句检查功能是否能够准确识别并报告超过阈值的长句，' + '并给出便于修改的参考建议，' + '同时保留所在行列与摘录信息。\n最后一句也正常。', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const issues = []
        let total = 0, maxLen = 0
        const LIMIT = 60
        lines.forEach((line, li) => {
          if (!line.trim()) return
          const re = /[^。！？!?]*[。！？!?]+[”’」』）】]*|[^。！？!?]+$/g
          let m
          while ((m = re.exec(line)) !== null) {
            const rawSeg = m[0]
            const seg = rawSeg.trim()
            if (!seg) continue
            total++
            const len = Array.from(seg.replace(/\s/g, '')).length
            maxLen = Math.max(maxLen, len)
            if (len > LIMIT) {
              const start = m.index + (rawSeg.length - rawSeg.trimStart().length)
              const col = Array.from(line.slice(0, start)).length + 1
              const chars = Array.from(seg)
              const excerpt = chars.slice(0, 28).join('') + (chars.length > 28 ? '……' : '')
              issues.push('第 ' + (li + 1) + ' 行第 ' + col + ' 列：' + len + ' 字，“' + excerpt + '”')
            }
          }
        })
        if (!total) fail('未识别到任何句子，请输入正文')
        if (!issues.length) return '未发现超长句：共检查 ' + total + ' 句，最长 ' + maxLen + ' 字（阈值 60 字，不计空白、含句末标点）。'
        const out = ['发现 ' + issues.length + ' 个超长句（阈值 60 字，共 ' + total + ' 句，最长 ' + maxLen + ' 字）：']
        issues.forEach(x => out.push(x))
        return out.join('\n')
      }
    })

  /* 21. 语义赘余检查 */
  const REDUNDANT_PATTERNS = [
    { re: /(?:大约|大概|约莫|约摸|约)[^。！？!?\n，,；;]{0,10}?(?:左右|上下)/g, tip: '“约……左右/上下”语义重复，保留其一' },
    { re: /(?:超过|多于|高于|大于)[^。！？!?\n，,；;]{0,10}?以上/g, tip: '“超过……以上”语义重复，删去“以上”' },
    { re: /(?:至少|最少|不低于|不少于)[^。！？!?\n，,；;]{0,10}?以上/g, tip: '“至少……以上”语义重复，删去“以上”' },
    { re: /(?:原因|缘由)[^。！？!?\n，,；;]{0,8}?(?:是因为|是由于)/g, tip: '“原因是……因为”语义重复，改为“原因是……”' },
    { re: /目的[^。！？!?\n，,；;]{0,8}?是为了/g, tip: '“目的是为了”语义重复，改为“目的是……”' },
    { re: /免费赠送/g, tip: '“免费赠送”语义重复，改为“赠送”' },
    { re: /凯旋(?:归来|而归)/g, tip: '“凯旋归来/而归”语义重复，改为“凯旋”' },
    { re: /悬殊(?:很大|较大|不大|非常|十分)/g, tip: '“悬殊很大”语义重复，改为“悬殊”' },
    { re: /(?:国际|人际|校际|省际|县际|市际|厂际)间/g, tip: '“……际间”语义重复，删去“间”' },
    { re: /(?:心里|心中|内心)由衷/g, tip: '“心里由衷”语义重复，改为“由衷”' },
    { re: /一致公认/g, tip: '“一致公认”语义重复，改为“公认”' },
    { re: /付诸于/g, tip: '“付诸于”语义重复，改为“付诸”' },
    { re: /诉诸于/g, tip: '“诉诸于”语义重复，改为“诉诸”' },
    { re: /来自于/g, tip: '“来自于”语义重复，改为“来自”或“源于”' },
    { re: /重新再次|再次重新/g, tip: '“重新再次/再次重新”语义重复，保留其一' },
    { re: /切忌[^。！？!?\n，,；;]{0,6}?不要/g, tip: '“切忌……不要”语义重复，删去“不要”' },
    { re: /莘莘学子们/g, tip: '“莘莘学子们”语义重复，删去“们”' },
    { re: /多次反复|反复多次/g, tip: '“多次反复/反复多次”语义重复，保留其一' }
  ]
  add('publishing-redundant-phrases', 'text', '语义赘余检查',
    '检查常见语义重复表达（如“大约 30 人左右”“超过 100 人以上”“免费赠送”“凯旋归来”“原因是……因为”“目的是为了”），直接粘贴正文，按行列报告并给出修改建议',
    '会议大约 30 人左右参加，并免费赠送资料。\n他凯旋归来后，目的是为了总结经验。\n这句话表达清楚，没有赘余。', {
      '处理': s => {
        const text = requireText(s)
        const hits = []
        REDUNDANT_PATTERNS.forEach(p => {
          p.re.lastIndex = 0
          let m
          while ((m = p.re.exec(text)) !== null) {
            if (!m[0]) { p.re.lastIndex++; continue }
            hits.push({ i: m.index, len: m[0].length, raw: m[0], tip: p.tip })
          }
        })
        hits.sort((a, b) => a.i - b.i || b.len - a.len)
        const filtered = []
        hits.forEach(h => {
          const last = filtered[filtered.length - 1]
          if (last && h.i < last.i + last.len) {
            if (h.raw.length > last.raw.length) filtered[filtered.length - 1] = h
          } else filtered.push(h)
        })
        if (!filtered.length) return '未发现常见语义赘余表达：共检查 ' + toLines(text).length + ' 行，语句简洁。'
        const out = ['发现 ' + filtered.length + ' 处语义赘余：']
        filtered.forEach(x => out.push(posText(text, x.i) + '：“' + x.raw + '” → ' + x.tip))
        return out.join('\n')
      }
    })

  /* 22. 标点连用检查 */
  add('publishing-repeated-punct', 'text', '标点连用检查',
    '检查中文标点的连续重复或不当连用（如“。。”“，，” “？？”，以及“，。”“。，”等），直接粘贴正文；标准省略号“……”“——”与常见“！？”连用不报错',
    '这是真的吗？？他惊讶地问。。\n我觉得可以，，不过要再核对一下，。\n注意：省略号……和破折号——以及“！？”是允许的。', {
      '处理': s => {
        const text = requireText(s)
        const re = /([，。、；：！？,;:!?])\1+|[，、；：][。！？]|[。！？][，、；：]/g
        const issues = []
        let m
        while ((m = re.exec(text)) !== null) {
          const raw = m[0]
          const same = m[1] !== undefined
          issues.push({ i: m.index, raw, same })
        }
        if (!issues.length) return '未发现标点连用问题：共检查 ' + toLines(text).length + ' 行，中文标点使用规范。'
        const out = ['发现 ' + issues.length + ' 处标点连用问题：']
        issues.forEach(x => out.push(posText(text, x.i) + '：“' + x.raw + '”' + (x.same ? '连续重复，保留一个即可' : '连用不当，请改为合适的单个句末标点')))
        return out.join('\n')
      }
    })

  /* ================= 二、出版业务与统计 ================= */

  /* 23. ISBN 校验与转换 */
  add('publishing-isbn-check', 'text', 'ISBN 校验与转换',
    '输入 10 位或 13 位 ISBN（可含连字符和空格，如 978-7-5327-8215-4 或 7-5327-8215-8）；校验校验位并给出 ISBN-10 与 ISBN-13 互转结果（979 前缀无对应 ISBN-10）',
    '978-7-5327-8215-4', {
      '处理': s => {
        const raw = requireText(s, '请输入 ISBN').trim()
        const cleaned = raw.replace(/[\s\-–—]/g, '').toUpperCase()
        if (!cleaned) fail('请输入 ISBN')
        if (!/^[0-9X]+$/.test(cleaned)) fail('ISBN 只能包含数字、连字符和空格（ISBN-10 末位可为 X）')
        if (cleaned.length === 10) {
          if (!/^\d{9}[\dX]$/.test(cleaned)) fail('ISBN-10 格式错误：前 9 位必须为数字，末位为数字或 X')
          let sum = 0
          for (let i = 0; i < 9; i++) sum += Number(cleaned[i]) * (10 - i)
          const expectVal = (11 - (sum % 11)) % 11
          const actualVal = cleaned[9] === 'X' ? 10 : Number(cleaned[9])
          const expectCh = expectVal === 10 ? 'X' : String(expectVal)
          if (actualVal !== expectVal) fail('ISBN-10 校验位错误：应为“' + expectCh + '”，实际为“' + cleaned[9] + '”')
          const core = '978' + cleaned.slice(0, 9)
          let s13 = 0
          for (let i = 0; i < 12; i++) s13 += Number(core[i]) * (i % 2 === 0 ? 1 : 3)
          const c13 = (10 - (s13 % 10)) % 10
          return 'ISBN-10 有效（校验位 ' + cleaned[9] + '）；对应 ISBN-13：' + core + c13
        }
        if (cleaned.length === 13) {
          if (!/^\d{13}$/.test(cleaned)) fail('ISBN-13 格式错误：13 位必须全部为数字')
          if (!/^(?:978|979)/.test(cleaned)) fail('ISBN-13 必须以 978 或 979 开头，实际为“' + cleaned.slice(0, 3) + '”')
          let sum = 0
          for (let i = 0; i < 12; i++) sum += Number(cleaned[i]) * (i % 2 === 0 ? 1 : 3)
          const expect = (10 - (sum % 10)) % 10
          const actual = Number(cleaned[12])
          if (actual !== expect) fail('ISBN-13 校验位错误：应为 ' + expect + '，实际为 ' + actual)
          if (cleaned.slice(0, 3) === '979') return 'ISBN-13 有效（校验位 ' + actual + '）；979 前缀没有对应的 ISBN-10，不转换'
          const core10 = cleaned.slice(3, 12)
          let s10 = 0
          for (let i = 0; i < 9; i++) s10 += Number(core10[i]) * (10 - i)
          const c10 = (11 - (s10 % 11)) % 11
          return 'ISBN-13 有效（校验位 ' + actual + '）；对应 ISBN-10：' + core10 + (c10 === 10 ? 'X' : c10)
        }
        fail('ISBN 长度应为 10 位或 13 位（可含连字符和空格），实际为 ' + cleaned.length + ' 位')
      }
    })

  /* 24. 版税稿酬计算 */
  add('publishing-royalty', 'text', '版税稿酬计算',
    '按“定价(元),印数(册),版税率(%)”输入，英文或中文逗号分隔，如 50,8000,8；计算单册版税、总版税（按未舍入单册版税×印数）及码洋占比，适用于按定价版税结算的图书',
    '50,8000,8', {
      '处理': s => {
        const v = parseNumberList(s, ['定价', '印数', '版税率'])
        const price = v[0], count = v[1], rate = v[2]
        if (!(price > 0 && price <= 100000)) fail('定价必须在 0 到 100000 元之间（不含 0），实际为 ' + trimNum(price, 6))
        if (!Number.isSafeInteger(count) || count < 1 || count > 100000000) fail('印数必须是 1 到 100000000 之间的整数，实际为 ' + trimNum(count, 6))
        if (!(rate > 0 && rate <= 50)) fail('版税率必须在 0 到 50 之间（不含 0），单位 %，实际为 ' + trimNum(rate, 6))
        const per = price * rate / 100
        const total = per * count
        const code = price * count
        return [
          '单册版税：' + money(per) + ' 元（定价 ' + trimNum(price, 6) + ' 元 × 版税率 ' + trimNum(rate, 4) + '%）',
          '总版税：' + money(total) + ' 元（按未舍入单册版税 × ' + count + ' 册）',
          '码洋：' + money(code) + ' 元；版税占码洋比例：' + trimNum(rate, 4) + '%'
        ].join('\n')
      }
    })

  /* 25. 稿酬个税估算 */
  add('publishing-copyright-tax', 'text', '稿酬个税估算',
    '输入单次稿酬收入（元），如 5000；按稿酬所得预扣规则估算：不超过 4000 元减除 800 元，超过 4000 元减除 20%，收入额减按 70% 计，预扣率 20%（仅预扣预缴估算，不含年度汇算）',
    '5000', {
      '处理': s => {
        const income = moneySingle(s, '稿酬收入')
        if (!(income > 0 && income <= 1e9)) fail('稿酬收入必须在 0 到 10 亿元之间（不含 0）')
        let expense, rule
        if (income <= 4000) { expense = 800; rule = '不超过 4000 元，定额减除 800 元' }
        else { expense = income * 0.2; rule = '超过 4000 元，按 20% 减除费用' }
        const base = Math.max(0, income - expense)
        const incomeAmount = base * 0.7
        const tax = incomeAmount * 0.2
        const net = income - tax
        return [
          '稿酬收入：' + money(income) + ' 元',
          '减除费用：' + money(expense) + ' 元（' + rule + '）',
          '收入额（减按 70% 计）：' + money(incomeAmount) + ' 元',
          '预扣税额（20%）：' + money(tax) + ' 元',
          '税后所得：' + money(net) + ' 元；实际税负率：' + pct(tax / income * 100, 2)
        ].join('\n')
      }
    })

  function moneySingle(s, label) {
    const t = requireText(s, '请输入' + label)
    if (/[,，、;；\s]/.test(t.trim())) fail('请输入一个' + label + '（单个数字，不要用逗号分隔多个数）')
    return parseNum(t, label)
  }

  /* 26. 保本印数测算 */
  add('publishing-breakeven', 'text', '保本印数测算',
    '按“固定成本(元),定价(元),发行折扣(%),单册变动成本(元)”输入，如 50000,60,60,12；按 单册贡献=定价×折扣−单册变动成本 计算保本印数（向上取整）与保本码洋',
    '50000,60,60,12', {
      '处理': s => {
        const v = parseNumberList(s, ['固定成本', '定价', '发行折扣', '单册变动成本'])
        const fixed = v[0], price = v[1], discount = v[2], varCost = v[3]
        if (!(fixed > 0 && fixed <= 1e12)) fail('固定成本必须在 0 到 1 万亿元之间（不含 0），实际为 ' + trimNum(fixed, 6))
        if (!(price > 0 && price <= 1e6)) fail('定价必须在 0 到 1000000 元之间（不含 0），实际为 ' + trimNum(price, 6))
        if (!(discount > 0 && discount <= 100)) fail('发行折扣必须在 0 到 100 之间（不含 0），单位 %，实际为 ' + trimNum(discount, 6))
        if (!(varCost >= 0 && varCost <= 1e6)) fail('单册变动成本必须在 0 到 1000000 元之间，实际为 ' + trimNum(varCost, 6))
        const revenue = price * discount / 100
        const contribution = revenue - varCost
        if (!(contribution > 0)) fail('单册贡献为 ' + money(contribution) + ' 元（≤0），定价实收不足以覆盖变动成本，无法保本')
        const copies = Math.ceil(fixed / contribution - 1e-9)
        if (!Number.isSafeInteger(copies) || copies < 1 || copies > 1e12) fail('保本印数超出可计算范围（超过 1 万亿册）')
        return [
          '单册实收：' + money(revenue) + ' 元（定价 × 发行折扣）',
          '单册贡献：' + money(contribution) + ' 元（单册实收 − 单册变动成本）',
          '保本印数：' + copies + ' 册（固定成本 ÷ 单册贡献，向上取整）',
          '保本码洋：' + money(copies * price) + ' 元'
        ].join('\n')
      }
    })

  /* 27. 印张定价估算 */
  add('publishing-sheet-pricing', 'text', '印张定价估算',
    '按“面数,开数,每印张定价(元),附加定价(元)”输入，如 320,16,2.5,3；按印张定价法估算图书定价：印张数=面数÷开数，正文定价=印张数×每印张定价，建议定价=正文定价+附加定价',
    '320,16,2.5,3', {
      '处理': s => {
        const v = parseNumberList(s, ['面数', '开数', '每印张定价', '附加定价'])
        const pages = v[0], kai = v[1], perSheet = v[2], extra = v[3]
        if (!Number.isSafeInteger(pages) || pages < 1 || pages > 200000) fail('面数必须是 1 到 200000 之间的整数，实际为 ' + trimNum(pages, 6))
        if (!Number.isSafeInteger(kai) || kai < 1 || kai > 256) fail('开数必须是 1 到 256 之间的整数，实际为 ' + trimNum(kai, 6))
        if (!(perSheet > 0 && perSheet <= 10000)) fail('每印张定价必须在 0 到 10000 元之间（不含 0），实际为 ' + trimNum(perSheet, 6))
        if (!(extra >= 0 && extra <= 100000)) fail('附加定价必须在 0 到 100000 元之间，实际为 ' + trimNum(extra, 6))
        const sheets = pages / kai
        const body = sheets * perSheet
        const total = body + extra
        return [
          '印张数：' + trimNum(sheets, 4) + ' 印张（' + pages + ' 面 ÷ ' + kai + ' 开）',
          '正文定价：' + money(body) + ' 元（' + trimNum(sheets, 4) + ' 印张 × ' + trimNum(perSheet, 4) + ' 元/印张）',
          '附加定价：' + money(extra) + ' 元（封面、插页等）',
          '建议定价：' + money(total) + ' 元（印张定价法，未考虑发行折扣与税费）'
        ].join('\n')
      }
    })

  /* 28. 编校差错率计算 */
  add('publishing-error-rate', 'text', '编校差错率计算',
    '按“差错数(处),总字数(字)”输入，如 6,120000；按 差错率=差错数÷总字数×10000 计算万分比（‱），并按图书编校质量常用标准 1‱ 判定是否合格，给出最多允许差错数与余量/超出量',
    '6,120000', {
      '处理': s => {
        const v = parseNumberList(s, ['差错数', '总字数'])
        const errors = v[0], words = v[1]
        if (!Number.isSafeInteger(errors) || errors < 0 || errors > 100000000) fail('差错数必须是 0 到 100000000 之间的整数，实际为 ' + trimNum(errors, 6))
        if (!Number.isSafeInteger(words) || words < 1 || words > 1e11) fail('总字数必须是 1 到 1000 亿之间的整数，实际为 ' + trimNum(words, 6))
        const rate = errors / words * 10000
        const allowed = Math.floor(words / 10000)
        const qualified = errors * 10000 <= words
        const out = [
          '差错率：' + trimNum(rate, 4) + '‱（万分之 ' + trimNum(rate, 4) + '）',
          '判定：' + (qualified ? '合格（不超过 1‱）' : '不合格（超过 1‱）'),
          '按总字数 ' + words + ' 字计，最多允许 ' + allowed + ' 处差错（当前 ' + errors + ' 处）'
        ]
        if (qualified) out.push('余量：' + (allowed - errors) + ' 处')
        else out.push('已超出：' + (errors - allowed) + ' 处')
        return out.join('\n')
      }
    })

  /* 29. 基本稿酬与印数稿酬 */
  add('publishing-basic-royalty', 'text', '基本稿酬与印数稿酬',
    '按“字数(千字),每千字稿酬(元),印数(册)”输入，如 200,80,5000；基本稿酬=千字数×每千字稿酬，印数稿酬=基本稿酬×⌈印数÷1000⌉×1%（不足千册按千册计）',
    '200,80,5000', {
      '处理': s => {
        const v = parseNumberList(s, ['字数(千字)', '每千字稿酬', '印数'])
        const thousands = v[0], perThousand = v[1], count = v[2]
        if (!(thousands > 0 && thousands <= 1e6)) fail('字数（千字）必须在 0 到 1000000 之间（不含 0），实际为 ' + trimNum(thousands, 6))
        if (!(perThousand > 0 && perThousand <= 1e6)) fail('每千字稿酬必须在 0 到 1000000 元之间（不含 0），实际为 ' + trimNum(perThousand, 6))
        if (!Number.isSafeInteger(count) || count < 1 || count > 1e9) fail('印数必须是 1 到 1000000000 之间的整数，实际为 ' + trimNum(count, 6))
        const base = thousands * perThousand
        const units = Math.ceil(count / 1000)
        const printPay = base * units * 0.01
        const total = base + printPay
        if (!Number.isFinite(total) || total > 1e15) fail('稿酬总额超出可计算范围')
        return [
          '基本稿酬：' + money(base) + ' 元（' + trimNum(thousands, 4) + ' 千字 × ' + money(perThousand) + ' 元/千字）',
          '印数稿酬：' + money(printPay) + ' 元（印数 ' + count + ' 册，按 ' + units + ' 个千册 × 基本稿酬 1% 计）',
          '稿酬合计：' + money(total) + ' 元（未含税费）'
        ].join('\n')
      }
    })

  /* 30. 码洋与实洋计算 */
  add('publishing-codeprice', 'text', '码洋与实洋计算',
    '按“定价(元),数量(册),发货折扣(%)”输入，如 50,2000,60；码洋=定价×数量，实洋=码洋×发货折扣，同时给出折扣让利与单册实收',
    '50,2000,60', {
      '处理': s => {
        const v = parseNumberList(s, ['定价', '数量', '发货折扣'])
        const price = v[0], qty = v[1], discount = v[2]
        if (!(price > 0 && price <= 1e6)) fail('定价必须在 0 到 1000000 元之间（不含 0），实际为 ' + trimNum(price, 6))
        if (!Number.isSafeInteger(qty) || qty < 1 || qty > 1e9) fail('数量必须是 1 到 1000000000 之间的整数，实际为 ' + trimNum(qty, 6))
        if (!(discount > 0 && discount <= 100)) fail('发货折扣必须在 0 到 100 之间（不含 0），单位 %，实际为 ' + trimNum(discount, 6))
        const code = price * qty
        const real = code * discount / 100
        const cut = code - real
        if (!Number.isFinite(code) || code > 1e15) fail('码洋超出可计算范围')
        return [
          '码洋（定价 × 数量）：' + money(code) + ' 元',
          '实洋（码洋 × 发货折扣）：' + money(real) + ' 元',
          '折扣让利：' + money(cut) + ' 元',
          '单册实收：' + money(price * discount / 100) + ' 元；发货折扣：' + trimNum(discount, 4) + '%'
        ].join('\n')
      }
    })

  /* 31. 退货率与净发货 */
  add('publishing-return-rate', 'text', '退货率与净发货',
    '按“发货数(册),退货数(册),定价(元)”输入，如 10000,1200,45；计算退货率、净发货册数以及发货码洋、退货码洋与净发货码洋，退货数不能大于发货数',
    '10000,1200,45', {
      '处理': s => {
        const v = parseNumberList(s, ['发货数', '退货数', '定价'])
        const shipped = v[0], returned = v[1], price = v[2]
        if (!Number.isSafeInteger(shipped) || shipped < 1 || shipped > 1e9) fail('发货数必须是 1 到 1000000000 之间的整数，实际为 ' + trimNum(shipped, 6))
        if (!Number.isSafeInteger(returned) || returned < 0 || returned > 1e9) fail('退货数必须是 0 到 1000000000 之间的整数，实际为 ' + trimNum(returned, 6))
        if (returned > shipped) fail('退货数（' + returned + ' 册）不能大于发货数（' + shipped + ' 册）')
        if (!(price > 0 && price <= 1e6)) fail('定价必须在 0 到 1000000 元之间（不含 0），实际为 ' + trimNum(price, 6))
        const net = shipped - returned
        const rate = returned / shipped * 100
        return [
          '退货率：' + trimNum(rate, 2) + '%（退货 ' + returned + ' 册 ÷ 发货 ' + shipped + ' 册）',
          '净发货：' + net + ' 册',
          '发货码洋：' + money(shipped * price) + ' 元',
          '退货码洋：' + money(returned * price) + ' 元',
          '净发货码洋：' + money(net * price) + ' 元'
        ].join('\n')
      }
    })

  /* 32. 出版品种汇总与码洋 */
  add('publishing-catalog-summary', 'text', '出版品种汇总与码洋',
    '每行一种图书，格式“书名|印数(册)|每册印张|定价(元)”（也可用 Tab 或全角竖线分隔），最多 500 行；汇总品种数、总印数、总印张（千印张）、总码洋、平均印数、平均定价与码洋最高品种',
    '出版学基础|5000|10|50\n编辑实务|3000|8|40\n校对手册|5000|6|30', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const rows = []
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          let sep = null, cut = -1
          for (const c of ['|', '｜', '\t']) { const k = raw.indexOf(c); if (k >= 0 && (cut < 0 || k < cut)) { cut = k; sep = c } }
          if (!sep) fail('第 ' + lineNo + ' 行格式错误：应为“书名|印数|每册印张|定价”')
          const parts = raw.split(sep).map(x => x.trim())
          if (parts.length !== 4) fail('第 ' + lineNo + ' 行需要 4 列（书名、印数、每册印张、定价），实际 ' + parts.length + ' 列')
          const title = parts[0]; if (!title) fail('第 ' + lineNo + ' 行书名不能为空')
          if (title.length > 100) fail('第 ' + lineNo + ' 行书名超过 100 字符')
          const copies = toInt(parts[1], '第 ' + lineNo + ' 行印数', 1, 100000000)
          const sheets = parseNum(parts[2], '第 ' + lineNo + ' 行每册印张')
          if (!(sheets > 0 && sheets <= 100)) fail('第 ' + lineNo + ' 行每册印张必须在 0 到 100 之间（不含 0）')
          const price = parseNum(parts[3], '第 ' + lineNo + ' 行定价')
          if (!(price > 0 && price <= 100000)) fail('第 ' + lineNo + ' 行定价必须在 0 到 100000 元之间（不含 0）')
          rows.push({ title, copies, sheets, price, code: copies * price })
          if (rows.length > 500) fail('图书品种超过 500 行，请分批汇总')
        })
        if (!rows.length) fail('请输入至少一行图书数据（格式：书名|印数|每册印张|定价）')
        let totalCopies = 0, totalSheets = 0, totalCode = 0, priceSum = 0, top = rows[0]
        rows.forEach(r => {
          totalCopies += r.copies; totalSheets += r.copies * r.sheets; totalCode += r.code; priceSum += r.price
          if (r.code > top.code) top = r
        })
        if (!Number.isFinite(totalCode) || totalCode > 9e15) fail('汇总码洋超出可精确计算范围，请减少行数或数值')
        const n = rows.length
        return [
          '出版品种汇总（共 ' + n + ' 种）：',
          '总印数：' + totalCopies + ' 册',
          '总印张：' + trimNum(totalSheets, 2) + ' 印张（合 ' + trimNum(totalSheets / 1000, 3) + ' 千印张）',
          '总码洋：' + money(totalCode) + ' 元',
          '平均印数：' + trimNum(totalCopies / n, 2) + ' 册/种',
          '平均定价：' + trimNum(priceSum / n, 2) + ' 元（算术平均）；加权平均定价：' + trimNum(totalCode / totalCopies, 2) + ' 元',
          '平均每册印张：' + trimNum(totalSheets / totalCopies, 2) + ' 印张',
          '码洋最高：《' + top.title + '》（' + money(top.code) + ' 元）'
        ].join('\n')
      }
    })

  /* 33. 重印率与结构统计 */
  add('publishing-reprint-rate', 'text', '重印率与结构统计',
    '按“新版品种数,重印品种数,新版印数(册),重印印数(册)”输入，如 120,80,300000,700000；计算重印品种率=重印品种÷总品种、重印印数占比=重印印数÷总印数，4 项均为非负整数',
    '120,80,300000,700000', {
      '处理': s => {
        const v = parseNumberList(s, ['新版品种数', '重印品种数', '新版印数', '重印印数'])
        const newTitles = v[0], reTitles = v[1], newCopies = v[2], reCopies = v[3]
        ;[['新版品种数', newTitles, 1e9], ['重印品种数', reTitles, 1e9], ['新版印数', newCopies, 1e12], ['重印印数', reCopies, 1e12]].forEach(x => {
          if (!Number.isSafeInteger(x[1]) || x[1] < 0 || x[1] > x[2]) fail(x[0] + '必须是 0 到 ' + x[2] + ' 之间的整数')
        })
        const titles = newTitles + reTitles, copies = newCopies + reCopies
        if (!titles) fail('新版品种数与重印品种数合计为 0，无法计算重印品种率')
        if (!copies) fail('新版印数与重印印数合计为 0，无法计算重印印数占比')
        if (copies > Number.MAX_SAFE_INTEGER || titles > Number.MAX_SAFE_INTEGER) fail('合计数值超出安全整数范围')
        return [
          '出版品种合计：' + titles + ' 种（新版 ' + newTitles + ' 种，重印 ' + reTitles + ' 种）',
          '重印品种率：' + trimNum(reTitles / titles * 100, 2) + '%（' + reTitles + ' ÷ ' + titles + '）',
          '印数合计：' + copies + ' 册（新版 ' + newCopies + ' 册，重印 ' + reCopies + ' 册）',
          '重印印数占比：' + trimNum(reCopies / copies * 100, 2) + '%（' + reCopies + ' ÷ ' + copies + '）'
        ].join('\n')
      }
    })

  /* 34. 前置页与正文分页码 */
  add('publishing-page-parity', 'text', '前置页与正文分页码',
    '按“前置页数,正文页数”输入，如 14,320；前置部分用大写罗马数字页码（I–XIV，最多 3999 页），正文用阿拉伯数字从 1 重新起编，给出各部分页码范围及正文第 1 页在全书中的序号',
    '14,320', {
      '处理': s => {
        const v = parseNumberList(s, ['前置页数', '正文页数'])
        const front = v[0], body = v[1]
        if (!Number.isSafeInteger(front) || front < 0 || front > 3999) fail('前置页数必须是 0 到 3999 之间的整数（罗马数字页码上限 3999），实际为 ' + trimNum(front, 6))
        if (!Number.isSafeInteger(body) || body < 1 || body > 1000000) fail('正文页数必须是 1 到 1000000 之间的整数，实际为 ' + trimNum(body, 6))
        const frontText = front === 0 ? '前置部分：无（0 页）' : '前置部分：I–' + romanNum(front) + '（共 ' + front + ' 页，罗马数字页码）'
        return [
          frontText,
          '正文部分：1–' + body + '（共 ' + body + ' 页，阿拉伯数字页码从 1 起编）',
          '全书合计：' + (front + body) + ' 页；正文第 1 页为全书第 ' + (front + 1) + ' 页'
        ].join('\n')
      }
    })

  /* 35. 印张页码定位 */
  add('publishing-signature-page', 'text', '印张页码定位',
    '按“开数,总面数,页码”输入，如 16,320,33；每印张面数=开数×2（正反各一面），定位指定页码所在的印张号、正反面与面序，并说明总印张数及末印张是否余白',
    '16,320,33', {
      '处理': s => {
        const v = parseNumberList(s, ['开数', '总面数', '页码'])
        const kai = v[0], total = v[1], page = v[2]
        if (!Number.isSafeInteger(kai) || kai < 2 || kai > 256) fail('开数必须是 2 到 256 之间的整数，实际为 ' + trimNum(kai, 6))
        if (!Number.isSafeInteger(total) || total < 1 || total > 1000000) fail('总面数必须是 1 到 1000000 之间的整数，实际为 ' + trimNum(total, 6))
        if (!Number.isSafeInteger(page) || page < 1 || page > total) fail('页码必须是 1 到 ' + total + ' 之间的整数，实际为 ' + trimNum(page, 6))
        const per = kai * 2
        const sigs = Math.ceil(total / per)
        const slots = sigs * per
        const sigNo = Math.ceil(page / per)
        const within = page - (sigNo - 1) * per
        const side = within <= kai ? '正面' : '反面'
        const slot = within <= kai ? within : within - kai
        const rest = total % per
        const tail = rest === 0 ? '整印张' : '最后 1 个印张仅排 ' + rest + ' 面，余 ' + (per - rest) + ' 面白页'
        return [
          '开本：' + kai + ' 开，每印张 ' + per + ' 面（正反各 ' + kai + ' 面）',
          '总面数：' + total + ' 面 → ' + sigs + ' 个印张，合计 ' + slots + ' 个页位（' + tail + '）',
          '第 ' + page + ' 页：位于第 ' + sigNo + ' 印张，' + side + '第 ' + slot + ' 面（该印张内第 ' + within + ' 面，共 ' + per + ' 面）'
        ].join('\n')
      }
    })

  /* 36. 页码连续性检查 */
  add('publishing-page-sequence', 'text', '页码连续性检查',
    '每行一个页码或连续范围（如 1-16，也可用逗号/空格分隔多个），页码为 1–1000000 的整数、连续范围写 a-b；检查是否从 1 开始连续完整、有无重复页码与缺失页码',
    '1-5\n7\n7\n9-10', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const tokens = []
        text.split('\n').forEach((raw, idx) => {
          if (!raw.trim()) return
          raw.trim().split(/[,，、\s]+/).filter(Boolean).forEach(tok => tokens.push({ tok, line: idx + 1 }))
        })
        if (!tokens.length) fail('请输入至少一个页码或页码范围')
        const seen = new Set(), dup = new Map()
        let entries = 0, maxPage = 0
        tokens.forEach(t => {
          let a, b
          const rm = /^(\d+)\s*[-–—~～]\s*(\d+)$/.exec(t.tok)
          if (rm) {
            a = toInt(rm[1], '第 ' + t.line + ' 行页码范围起始页', 1, 1000000)
            b = toInt(rm[2], '第 ' + t.line + ' 行页码范围结束页', 1, 1000000)
            if (a > b) fail('第 ' + t.line + ' 行页码范围“' + t.tok + '”起止颠倒')
            for (let p = a; p <= b; p++) {
              entries++; if (entries > 200000) fail('页码总数超过 200000，无法检查')
              if (seen.has(p)) dup.set(p, (dup.get(p) || 1) + 1); else seen.add(p)
              maxPage = Math.max(maxPage, p)
            }
          } else if (/^\d+$/.test(t.tok)) {
            a = toInt(t.tok, '第 ' + t.line + ' 行页码', 1, 1000000)
            entries++; if (entries > 200000) fail('页码总数超过 200000，无法检查')
            if (seen.has(a)) dup.set(a, (dup.get(a) || 1) + 1); else seen.add(a)
            maxPage = Math.max(maxPage, a)
          } else {
            fail('第 ' + t.line + ' 行页码“' + t.tok + '”无效，应为 1–1000000 的整数或 a-b 连续范围')
          }
        })
        const missing = []
        for (let p = 1; p <= maxPage; p++) if (!seen.has(p)) missing.push(p)
        if (!missing.length && !dup.size) return '页码连续完整：1–' + maxPage + ' 共 ' + maxPage + ' 页（录入 ' + entries + ' 条），无重复、无缺号。'
        const out = ['页码检查：共录入 ' + entries + ' 个页码，去重后 ' + seen.size + ' 个，最大页码 ' + maxPage + '。']
        if (dup.size) {
          const ds = Array.from(dup.keys()).sort((a, b) => a - b)
          out.push('重复页码（' + ds.length + ' 个）：' + ds.slice(0, 30).map(p => p + '（' + dup.get(p) + ' 次）').join('、') + (ds.length > 30 ? '……另有 ' + (ds.length - 30) + ' 个' : ''))
        } else out.push('重复页码：无')
        if (missing.length) out.push('缺失页码（' + missing.length + ' 个）：' + compressPages(missing))
        else out.push('缺失页码：无')
        return out.join('\n')
      }
    })

  /* 37. 预付版税抵扣测算 */
  add('publishing-royalty-advance', 'text', '预付版税抵扣测算',
    '按“预付版税(元),定价(元),版税率(%),已销册数”输入，如 100000,50,8,20000；单册版税=定价×版税率，已实现版税=单册版税×已销册数，测算预付抵扣进度、尚差或应续付金额及抵完所需销售册数',
    '100000,50,8,20000', {
      '处理': s => {
        const v = parseNumberList(s, ['预付版税', '定价', '版税率', '已销册数'])
        const advance = v[0], price = v[1], rate = v[2], sold = v[3]
        if (!(advance > 0 && advance <= 1e12)) fail('预付版税必须在 0 到 1 万亿元之间（不含 0），实际为 ' + trimNum(advance, 6))
        if (!(price > 0 && price <= 1e6)) fail('定价必须在 0 到 1000000 元之间（不含 0），实际为 ' + trimNum(price, 6))
        if (!(rate > 0 && rate <= 50)) fail('版税率必须在 0 到 50 之间（不含 0），单位 %，实际为 ' + trimNum(rate, 6))
        if (!Number.isSafeInteger(sold) || sold < 0 || sold > 1e9) fail('已销册数必须是 0 到 1000000000 之间的整数，实际为 ' + trimNum(sold, 6))
        const per = price * rate / 100
        const earned = per * sold
        const diff = advance - earned
        const progress = earned / advance * 100
        let status
        if (Math.abs(diff) <= 0.005) status = '状态：预付刚好抵完，无需续付'
        else if (diff > 0) {
          const need = Math.ceil(diff / per - 1e-9)
          if (!Number.isFinite(need) || need > 1e12) fail('按当前单册版税计算所需销售册数超出可计算范围（超过 1 万亿册），请检查定价与版税率')
          status = '状态：预付未抵完，尚差 ' + money(diff) + ' 元；按当前单册版税，还需约 ' + need + ' 册才能抵完'
        } else status = '状态：预付已抵完，应续付作者 ' + money(-diff) + ' 元'
        return [
          '单册版税：' + money(per) + ' 元',
          '已实现版税：' + money(earned) + ' 元（已销 ' + sold + ' 册）',
          '预付版税：' + money(advance) + ' 元',
          '抵扣进度：' + trimNum(progress, 2) + '%',
          status
        ].join('\n')
      }
    })

  /* 38. 版权页要素核对 */
  const COPYRIGHT_ITEMS = [
    ['书名', /书\s*名/],
    ['作者', /作\s*者|编\s*著|主\s*编|著\s*者|编\s*者|译\s*者/],
    ['出版社', /出版社|出版发行|出版集团|出版公司/],
    ['ISBN', /ISBN|书\s*号/i],
    ['版次', /版\s*次|第\s*[0-9一二三四五六七八九十]+\s*版/],
    ['印次', /印\s*次|第\s*[0-9一二三四五六七八九十]+\s*次印刷/],
    ['开本', /开\s*本|\d+\s*开/],
    ['印张', /印\s*张/],
    ['字数', /字\s*数|千字/],
    ['定价', /定\s*价/]
  ]
  add('publishing-copyright-page', 'text', '版权页要素核对',
    '粘贴版权页文字，检查是否具备 10 项常见要素：书名、作者、出版社、ISBN、版次、印次、开本、印张、字数、定价；识别“书名：”“作者：”等标注以及“第 1 版”“第 2 次印刷”“16 开”等常见写法，列出缺失项',
    '书名：出版学基础\n作者：李明\n出版社：示例出版社\nISBN 978-7-5327-8215-4\n版次：2026 年 3 月第 1 版\n开本：16 开\n印张：20\n字数：320 千字\n定价：59.00 元', {
      '处理': s => {
        const text = requireText(s)
        const missing = []
        COPYRIGHT_ITEMS.forEach(([name, re]) => { if (!re.test(text)) missing.push(name) })
        const present = COPYRIGHT_ITEMS.length - missing.length
        if (!missing.length) return '版权页要素齐全：已具备 ' + present + '/10 项（' + COPYRIGHT_ITEMS.map(x => x[0]).join('、') + '）。'
        return '版权页要素核对：已具备 ' + present + '/10 项，缺少 ' + missing.length + ' 项：\n' + missing.map(x => '- 缺少“' + x + '”').join('\n') + '\n（识别依据为要素名称或常见写法，如“书名：”“第 1 版”“第 2 次印刷”“16 开”）'
      }
    })

  /* 39. 印次累计印数统计 */
  add('publishing-print-run', 'text', '印次累计印数统计',
    '每行一次印刷记录，格式“印次|印数(册)”（也可用 Tab 或全角竖线；仅写印数时按行序作为印次），印次须从 1 开始连续；按印次排序输出每次累计印数、总印数、重印次数与重印印数占比',
    '1|5000\n2|3000\n3|2000', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const records = [], seen = new Map()
        let autoNo = 0
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          autoNo++
          let sep = null, cut = -1
          for (const c of ['|', '｜', '\t']) { const k = raw.indexOf(c); if (k >= 0 && (cut < 0 || k < cut)) { cut = k; sep = c } }
          let n, count
          if (sep) {
            const parts = raw.split(sep).map(x => x.trim())
            if (parts.length !== 2) fail('第 ' + lineNo + ' 行格式错误：应为“印次|印数”两列')
            n = toInt(parts[0], '第 ' + lineNo + ' 行印次', 1, 10000)
            count = toInt(parts[1], '第 ' + lineNo + ' 行印数', 1, 1000000000000)
            autoNo = n
          } else {
            if (!/^\d+$/.test(raw.trim())) fail('第 ' + lineNo + ' 行格式错误：应为“印次|印数”或单个印数')
            n = autoNo
            if (n < 1 || n > 10000) fail('第 ' + lineNo + ' 行推算印次超出 1–10000 范围，请显式写“印次|印数”')
            count = toInt(raw.trim(), '第 ' + lineNo + ' 行印数', 1, 1000000000000)
          }
          if (seen.has(n)) fail('第 ' + lineNo + ' 行印次 ' + n + ' 重复（首次出现在第 ' + seen.get(n) + ' 行）')
          seen.set(n, lineNo)
          records.push({ n, count })
          if (records.length > 5000) fail('印刷记录超过 5000 条，请分批统计')
        })
        if (!records.length) fail('请输入至少一条印刷记录（格式：印次|印数）')
        records.sort((a, b) => a.n - b.n)
        for (let i = 0; i < records.length; i++) {
          const want = i + 1
          if (records[i].n !== want) {
            if (want === 1) fail('印次必须从第 1 次开始，缺少第 1 次印刷记录（当前最小印次为 ' + records[i].n + '）')
            fail('印次不连续：缺少第 ' + want + ' 次印刷记录')
          }
        }
        let cumulative = 0
        const lines = ['印次累计统计（共 ' + records.length + ' 次印刷）：']
        records.forEach(r => { cumulative += r.count; lines.push('第 ' + r.n + ' 次：印数 ' + r.count + ' 册，累计 ' + cumulative + ' 册') })
        const first = records[0].count
        const reprintTimes = records.length - 1
        const reprintCopies = cumulative - first
        if (!Number.isFinite(cumulative) || cumulative > Number.MAX_SAFE_INTEGER) fail('累计印数超出安全整数范围')
        lines.push('合计：总印数 ' + cumulative + ' 册；重印 ' + reprintTimes + ' 次，重印印数 ' + reprintCopies + ' 册（占 ' + trimNum(reprintCopies / cumulative * 100, 2) + '%）')
        return lines.join('\n')
      }
    })

  /* 40. 勘误表整理 */
  add('publishing-errata-merge', 'text', '勘误表整理',
    '每行一条勘误，格式“页码|行号|原文|更正”（也可用 Tab 或全角竖线分隔），页码 1–100000、行号 1–10000，原文与更正不能相同；自动去重、检测同页同行冲突，按页码和行号排序并输出规范勘误表',
    '12|3|按耐|按捺\n12|7|布署|部署\n15|2|家俱|家具\n12|3|按耐|按捺', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const map = new Map()
        let merged = 0
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          let sep = null, cut = -1
          for (const c of ['|', '｜', '\t']) { const k = raw.indexOf(c); if (k >= 0 && (cut < 0 || k < cut)) { cut = k; sep = c } }
          if (!sep) fail('第 ' + lineNo + ' 行格式错误：应为“页码|行号|原文|更正”')
          const parts = raw.split(sep).map(x => x.trim())
          if (parts.length !== 4) fail('第 ' + lineNo + ' 行需要 4 列（页码、行号、原文、更正），实际 ' + parts.length + ' 列')
          const page = toInt(parts[0], '第 ' + lineNo + ' 行页码', 1, 100000)
          const line = toInt(parts[1], '第 ' + lineNo + ' 行行号', 1, 10000)
          const orig = parts[2], corr = parts[3]
          if (!orig) fail('第 ' + lineNo + ' 行原文不能为空')
          if (!corr) fail('第 ' + lineNo + ' 行更正不能为空')
          if (orig === corr) fail('第 ' + lineNo + ' 行原文与更正相同（“' + orig + '”），无需勘误')
          const key = page + '|' + line
          if (map.has(key)) {
            const old = map.get(key)
            if (old.orig === orig && old.corr === corr) { merged++; return }
            fail('勘误冲突：第 ' + lineNo + ' 行与第 ' + old.lineNo + ' 行都指向第 ' + page + ' 页第 ' + line + ' 行，但修改内容不同（“' + old.orig + '”→“' + old.corr + '” 与 “' + orig + '”→“' + corr + '”）')
          }
          map.set(key, { page, line, orig, corr, lineNo })
        })
        if (!map.size) fail('请输入至少一条勘误记录（格式：页码|行号|原文|更正）')
        const rows = Array.from(map.values()).sort((a, b) => a.page - b.page || a.line - b.line || (a.orig < b.orig ? -1 : a.orig > b.orig ? 1 : 0))
        const pages = Array.from(new Set(rows.map(r => r.page)))
        const out = ['勘误表（共 ' + rows.length + ' 条，涉及 ' + pages.length + ' 页' + (merged ? '；已合并重复记录 ' + merged + ' 条' : '') + '）']
        pages.forEach(p => {
          out.push('第 ' + p + ' 页')
          rows.filter(r => r.page === p).forEach(r => out.push('  第 ' + r.line + ' 行：“' + r.orig + '”改为“' + r.corr + '”'))
        })
        return out.join('\n')
      }
    })

  /* ================= Node 自测 ================= */

  function selfTest() {
    const errors = []
    let passed = 0
    const byId = new Map(), names = new Set()
    if (local.length !== 40) errors.push('应注册 40 个工具，实际 ' + local.length + ' 个')
    local.forEach(t => {
      if (!/^publishing-[a-z0-9-]+$/.test(t.id)) errors.push('工具 id 不符合 publishing-xxx 规范：' + t.id)
      if (byId.has(t.id)) errors.push('工具 id 重复：' + t.id)
      byId.set(t.id, t)
      if (t.cat !== 'text') errors.push(t.id + ' 分类应为 text，实际为 ' + t.cat)
      if (!t.name || !t.name.trim()) errors.push(t.id + ' 缺少中文名')
      if (names.has(t.name)) errors.push('中文名重复：' + t.name)
      names.add(t.name)
      if (!t.desc || t.desc.length < 15) errors.push(t.id + ' 说明过短或缺少输入格式')
      if (typeof t.sample !== 'string' || !t.sample.trim()) errors.push(t.id + ' 示例字符串为空')
      const keys = Object.keys(t.actions || {})
      if (keys.length !== 1 || keys[0] !== '处理' || typeof t.actions['处理'] !== 'function') {
        errors.push(t.id + ' 动作必须且只能有一个“处理”函数')
        return
      }
      let out
      try { out = t.actions['处理'](t.sample) } catch (e) { errors.push('示例执行报错 ' + t.id + '：' + (e && e.message)); return }
      if (typeof out !== 'string' || !out.trim()) errors.push('示例返回空或非字符串：' + t.id)
      else if (/(?:NaN|Infinity|undefined)/.test(out)) errors.push('示例输出含 NaN/Infinity/undefined：' + t.id)
      else passed++
    })

    function check(id, input, expected, label) {
      const t = byId.get(id)
      if (!t) { errors.push('未注册工具：' + id); return }
      let out
      try { out = t.actions['处理'](input) } catch (e) { errors.push('意外抛错 ' + id + (label ? '（' + label + '）' : '') + '：' + (e && e.message)); return }
      let good
      if (typeof expected === 'function') good = !!expected(out)
      else if (expected instanceof RegExp) good = expected.test(out)
      else good = out === expected
      if (!good) { errors.push('输出不符 ' + id + (label ? '（' + label + '）' : '') + '：期望 ' + String(expected) + '，实际 ' + JSON.stringify(out)); return }
      if (typeof out !== 'string' || !out.trim() || /(?:NaN|Infinity|undefined)/.test(out)) { errors.push('输出无效 ' + id + (label ? '（' + label + '）' : '')); return }
      passed++
    }
    function throws(id, input, re, label) {
      const t = byId.get(id)
      if (!t) { errors.push('未注册工具：' + id); return }
      try {
        const out = t.actions['处理'](input)
        errors.push('应当报错但通过 ' + id + (label ? '（' + label + '）' : '') + '：' + JSON.stringify(out))
      } catch (e) {
        if (e instanceof Error && /[\u3400-\u9fff]/.test(e.message) && (!re || re.test(e.message))) passed++
        else errors.push('错误信息不符（须为中文）' + id + (label ? '（' + label + '）' : '') + '：' + (e && e.message))
      }
    }
    const inc = (s) => out => Array.isArray(s) ? s.every(x => x instanceof RegExp ? x.test(out) : out.includes(x)) : out.includes(s)
    const exc = s => out => Array.isArray(s) ? s.every(x => !out.includes(x)) : !out.includes(s)

    /* 1. 相邻重复词 */
    check('publishing-repeat-words', '的的示例\n我们我们认真', inc(['发现 2 处相邻重复', '第 1 行第 1 列：“的的”', '第 2 行第 1 列：“我们我们”']), '虚词与词语')
    check('publishing-repeat-words', '他研究研究后，高高兴兴地回家了。', inc(['未发现相邻重复词语']), '合法重叠词')
    check('publishing-repeat-words', '这件事的是是非非，令人不甚了了。', inc(['未发现相邻重复词语']), '成语中的合法叠字')
    throws('publishing-repeat-words', '   ', /不能为空/)

    /* 2. 成对符号配对 */
    check('publishing-pair-marks', '他说：“这本书（修订版）写得不错。”', inc(['配对通过', '共 2 对']), '正确嵌套')
    check('publishing-pair-marks', '他说：“这本书（修订版）写得不错。”\n但另一处（示例】却没有配对。', inc(['发现 2 处', '“】”没有对应的左符号', '“（”直到结尾仍未闭合']), '交叉与未闭合')
    check('publishing-pair-marks', '（【】）', inc(['配对通过']), '多层括号')
    throws('publishing-pair-marks', '', /不能为空/)

    /* 3. 中文半角标点 */
    check('publishing-mixed-punct', '你好,世界.这是中文(示例)句子;请检查:标点!', inc(['发现 7 处中文语境半角标点', '“,”应改为全角“，”', '“.”应改为全角“。”', '“(”应改为全角“（”', '“)”应改为全角“）”']), '中英混合')
    check('publishing-mixed-punct', 'Hello, world. (test) version 1.5 is OK!', inc(['未发现中文语境中的半角标点']), '纯英文不误报')
    check('publishing-mixed-punct', '版本 2.0 已发布，耗时 3.5 秒。', inc(['未发现中文语境中的半角标点']), '小数点不误报')
    throws('publishing-mixed-punct', '', /不能为空/)

    /* 4. 中英文混排空格 */
    check('publishing-cjk-space', '使用Python3处理100条数据，生成PDF报告。\n请用C++编写API接口，调用2次。', inc(['已完成中英文混排空格规范（调整 2 行）', '使用 Python3 处理 100 条数据，生成 PDF 报告。', '请用 C++ 编写 API 接口，调用 2 次。']), '补空格')
    check('publishing-cjk-space', '使用 Python3 处理 100 条数据，生成 PDF 报告。', inc(['无需调整', '使用 Python3 处理 100 条数据，生成 PDF 报告。']), '幂等')
    check('publishing-cjk-space', '中文(English)测试，50%折扣。', inc(['中文 (English) 测试，50% 折扣。']), '半角括号与百分号')
    throws('publishing-cjk-space', '', /不能为空/)

    /* 5. 行首行尾禁则 */
    check('publishing-kinsoku-check', '这是第一行文字，\n，这一行以逗号开头。\n这一行以左括号结尾（\n）这一行以右括号开头。\n这一行完全正常。', inc(['发现 3 处禁则问题', '第 2 行以“，”开头', '第 3 行以“（”结尾', '第 4 行以“）”开头']), '三类禁则')
    check('publishing-kinsoku-check', '这是正常的一行，\n这里也很正常。', inc(['禁则检查通过：共检查 2 行']), '正常通过')
    throws('publishing-kinsoku-check', '', /不能为空/)

    /* 6. 孤字行 */
    check('publishing-orphan-line', byId.get('publishing-orphan-line').sample, inc(['发现 1 处孤字行', '“字”仅 1 个字']), '单字末行')
    check('publishing-orphan-line', '第一行内容\n三个字', inc(['未发现孤字行']), '末行 3 字通过')
    check('publishing-orphan-line', '第一行内容\n两个', inc(['发现 1 处孤字行', '“两个”仅 2 个字']), '末行 2 字边界')
    check('publishing-orphan-line', '单独一段没有第二行', inc(['未发现孤字行']), '单行段落跳过')
    throws('publishing-orphan-line', '  ', /不能为空/)

    /* 7. 引号方向 */
    check('publishing-quote-direction', byId.get('publishing-quote-direction').sample, inc(['发现 2 处引号问题', '多余的右双引号', '未闭合']), '反向与未闭合')
    check('publishing-quote-direction', '他说：“你好。”她答：‘好。’', inc(['配对正确：共检查 2 对']), '正确嵌套')
    check('publishing-quote-direction', 'It’s a “test” case.', inc(['配对正确：共检查 1 对']), '英文撇号不误报')
    throws('publishing-quote-direction', '', /不能为空/)

    /* 8. 省略号 */
    check('publishing-ellipsis', byId.get('publishing-ellipsis').sample, inc(['发现 3 处省略号不规范', '规范化结果：', '他停顿了一下……然后说：“这个嘛……再想想……”\n第二段继续写……结束了。。']), '规范化')
    check('publishing-ellipsis', '这里只有一个标准省略号……没有问题。', inc(['共发现 1 处标准省略号']), '已规范通过')
    throws('publishing-ellipsis', '', /不能为空/)

    /* 9. 全角字母数字 */
    check('publishing-fullwidth-alnum', '第１章 ＡＢＣ公司成立于２０２４年，共有员工３５０人。', inc(['发现 11 处全角字母或数字', '“１”应改为半角“1”', '“Ａ”应改为半角“A”', '“０”应改为半角“0”']), '全角字母数字')
    check('publishing-fullwidth-alnum', '第 1 章 ABC 公司，全角标点（，。；）不检查。', inc(['未发现全角字母或数字']), '正常通过')
    throws('publishing-fullwidth-alnum', '', /不能为空/)

    /* 10. 繁简混用 */
    check('publishing-variant-chars', byId.get('publishing-variant-chars').sample, inc(['发现繁简混用', '简体字', '繁体字', '“汉”（简体字，对应繁体“漢”）']), '混用')
    check('publishing-variant-chars', '这篇文稿讨论汉语出版与编辑规范。', inc(['未发现繁简混用', '简体对照字']), '纯简体')
    check('publishing-variant-chars', '這篇文稿討論漢語出版與編輯規範。', inc(['未发现繁简混用', '繁体对照字']), '纯繁体')
    check('publishing-variant-chars', '12345，ABC。', inc(['未发现繁简混用', '未检出对照表']), '无对照字')
    throws('publishing-variant-chars', '', /不能为空/)

    /* 11. 错别词 */
    check('publishing-typo-words', byId.get('publishing-typo-words').sample, inc(['发现 3 处疑似错别词', '“迫不急待”应为“迫不及待”', '“布署”应为“部署”', '“一如继往”应为“一如既往”']), '三处错词')
    check('publishing-typo-words', '他迫不及待地打开稿件，部署了相关工作，一切一如既往。', inc(['未发现常见错别词']), '正确写法通过')
    throws('publishing-typo-words', '', /不能为空/)

    /* 12. 重复段落 */
    check('publishing-dup-paragraphs', byId.get('publishing-dup-paragraphs').sample, inc(['发现 1 组重复段落', '出现 2 次；段落序号 1、3', '2 个短段落未纳入检查']), '长段落重复')
    check('publishing-dup-paragraphs', '（完）\n\n（完）', inc(['未发现重复段落', '2 个短段落未纳入检查']), '短段落不纳入')
    check('publishing-dup-paragraphs', '第一段：编辑应当逐字核对引文与数据。\n\n第二段：出版工作需要严谨细致的态度。', inc(['未发现重复段落：共检查 2 个段落']), '无重复')
    throws('publishing-dup-paragraphs', '  \n ', /不能为空/)

    /* 13. 标题序号 */
    check('publishing-heading-number', byId.get('publishing-heading-number').sample, inc(['发现 1 处标题序号问题（共 7 个标题）', '编号“2.3”不符合顺序，期望“2.2”']), '跳号')
    check('publishing-heading-number', '1 绪论\n1.1 背景\n2 方法\n2.1 数据\n2.1.1 样本\n3 结论', inc(['标题序号连续：共检查 6 个标题，最大层级 3 级']), '连续通过')
    check('publishing-heading-number', '前言\n1、绪论\n1.1 背景', inc(['标题序号连续：共检查 2 个标题']), '顿号分隔与忽略非标题行')
    check('publishing-heading-number', '2 绪论\n2.1 背景', inc(['首个标题编号应为“1”，实际为“2”']), '未从 1 开始')
    check('publishing-heading-number', '1 绪论\n1.1.1 细节', inc(['标题层级跳跃']), '层级跳跃')
    throws('publishing-heading-number', '只有正文没有编号标题', /未识别到数字标题/)
    throws('publishing-heading-number', '1 \n', /缺少标题文字/)
    throws('publishing-heading-number', '', /不能为空/)

    /* 14. 图表题注引用 */
    check('publishing-figref-check', byId.get('publishing-figref-check').sample, inc(['图 2 个、表 1 个', '正文引用 3 处', '第 4 行：正文引用了未定义的“图4”']), '悬空引用')
    check('publishing-figref-check', '图1 系统架构\n表1 字段说明\n如图1和表1所示。', inc(['核对通过：共 图 1 个、表 1 个，正文引用 2 处']), '完整通过')
    check('publishing-figref-check', '图1 系统架构\n表1 字段说明\n见图1。', inc(['未被正文引用', '表1（第 2 行）']), '未引用提示')
    check('publishing-figref-check', '图1 架构\n图1 重复\n图3 缺口\n见图1。', inc(['图1 重复定义', '缺少：图2', '图3（第 3 行）未被正文引用']), '重号与缺号')
    check('publishing-figref-check', '代表 3 个方案，试图 2 次，发表 4 篇论文。\n图1 架构', out => out.includes('未被正文引用') && !out.includes('未定义的'), '代表/试图/发表不误报')
    throws('publishing-figref-check', '没有题注的正文，见图1。', /未识别到图表题注/)
    throws('publishing-figref-check', '', /不能为空/)

    /* 15. 目录点线对齐 */
    check('publishing-toc-leader', byId.get('publishing-toc-leader').sample, out => {
      const ls = out.split('\n')
      return ls.length === 4 && ls.every(l => textWidth(l) === 38) && ls[0].startsWith('第一章 绪论 ') && ls[0].endsWith(' 1') && ls[2].includes('…') && ls[2].endsWith(' 12') && ls[3].endsWith(' 45')
    }, '宽度 38 与截断')
    check('publishing-toc-leader', '绪论,1', out => out.split('\n').length === 1 && textWidth(out) === 38 && out.endsWith(' 1'), '逗号分隔')
    check('publishing-toc-leader', '第一节\t7', out => textWidth(out) === 38 && out.endsWith(' 7'), 'Tab 分隔')
    throws('publishing-toc-leader', '没有页码的标题', /格式错误/)
    throws('publishing-toc-leader', '标题|0', /1 到 99999/)
    throws('publishing-toc-leader', '标题|12.5', /正整数/)
    throws('publishing-toc-leader', '', /不能为空/)

    /* 16. 书后索引合并 */
    check('publishing-index-merge', byId.get('publishing-index-merge').sample, inc(['书后索引（共 3 个词条，12 条页码）', '排版：12,15-18,20', '校对：3-7', '装帧设计：1']), '合并与范围压缩')
    check('publishing-index-merge', '甲|5-6\n乙|8-10,8', inc(['甲：5,6', '乙：8-10']), '两页不压缩、三页压缩')
    check('publishing-index-merge', '术语|1,3,5\n术语|2,4', inc(['术语：1-5']), '跨行合并成连续范围')
    throws('publishing-index-merge', '甲|10-5', /起止颠倒/)
    throws('publishing-index-merge', '甲|1-600', /超过 500 页/)
    throws('publishing-index-merge', '甲|1,abc', /页码“abc”无效/)
    throws('publishing-index-merge', '没有分隔符', /格式错误/)
    throws('publishing-index-merge', '', /不能为空/)

    /* 17. 章节标题重编号 */
    check('publishing-md-heading-number', byId.get('publishing-md-heading-number').sample, inc(['已为 7 个标题重排编号（最大 4 级）', '# 1 绪论', '## 1.1 研究背景', '## 1.2 研究意义', '# 2 研究方法', '## 2.1 数据来源', '## 2.2 实验设计', '# 3 结论']), '重排')
    check('publishing-md-heading-number', '正文\n# 标题\n正文二\n## 二级\n### 三级\n#### 四级', inc(['正文\n# 1 标题\n正文二\n## 1.1 二级\n### 1.1.1 三级\n#### 1.1.1.1 四级']), '非标题保留与深层编号')
    throws('publishing-md-heading-number', '# 标题\n### 子标题', /层级跳跃/)
    throws('publishing-md-heading-number', '#没有空格的标题', /标题格式错误/)
    throws('publishing-md-heading-number', '只有正文', /未识别到 Markdown 标题/)
    throws('publishing-md-heading-number', '', /不能为空/)

    /* 18. 禁则折行 */
    check('publishing-linebreak', byId.get('publishing-linebreak').sample, out => {
      if (!out.includes('按每行 8 个全角字折行') || !out.includes('共 2 段')) return false
      const blocks = out.split('\n\n')
      if (blocks.length !== 3) return false
      const lines1 = blocks[1].split('\n')
      const lines2 = blocks[2].split('\n')
      const joined1 = lines1.join('')
      const joined2 = lines2.join('')
      const orig1 = '他说：“这是一段用于测试禁则折行的中文句子，结果应当正确。”'
      const orig2 = '出版编辑工作要重视标点符号的规范使用，避免出现行首禁则问题。'
      return joined1 === orig1 && joined2 === orig2 && lines1.every(l => !NO_START.has(Array.from(l)[0]) && !NO_END.has(Array.from(l).pop())) && lines2.every(l => !NO_START.has(Array.from(l)[0]) && !NO_END.has(Array.from(l).pop()))
    }, '禁则与内容守恒')
    check('publishing-linebreak', '6\n中文English单词混排测试。', out => {
      const block = out.split('\n\n')[1]
      const ls = block.split('\n')
      return ls.join('') === '中文English单词混排测试。' && ls.some(l => l.includes('English')) && ls.every(l => !NO_START.has(Array.from(l)[0]))
    }, '英文单词不拆开')
    check('publishing-linebreak', '5\n甲乙（丙丁）戊己。', out => out.split('\n\n')[1].split('\n').join('') === '甲乙（丙丁）戊己。' && out.includes('行首禁则悬挂'), '开括号后移')
    throws('publishing-linebreak', '3\n中文', /4 到 80/)
    throws('publishing-linebreak', 'abc\n中文', /首行必须填写每行宽度/)
    throws('publishing-linebreak', '8\n', /至少一个段落/)
    throws('publishing-linebreak', '', /不能为空/)

    /* 19. 段首缩进 */
    check('publishing-indent-check', byId.get('publishing-indent-check').sample, inc(['发现 2 处段首缩进问题（共 5 个段落）', '第 2 段（第 2 行）：缺少首行缩进', '第 3 段（第 3 行）：缩进不足，实际 2 列']), '缺少与不足')
    check('publishing-indent-check', '　　第一段。\n\n    第二段。', inc(['共检查 2 个段落', '全部为 2 个全角空格']), '两种规范缩进')
    check('publishing-indent-check', '　　第一段。\n\t第二段。\n　　　第三段。', inc(['制表符', '缩进过多，实际 6 列']), '制表符与过多')
    throws('publishing-indent-check', '', /不能为空/)

    /* 20. 超长句 */
    check('publishing-long-sentence', byId.get('publishing-long-sentence').sample, inc(['发现 1 个超长句', '第 2 行第 1 列：']), '超长句')
    check('publishing-long-sentence', '字'.repeat(59) + '。', inc(['未发现超长句', '最长 60 字']), '恰好 60 字不报')
    check('publishing-long-sentence', '字'.repeat(60) + '。', inc(['发现 1 个超长句', '61 字']), '61 字边界')
    throws('publishing-long-sentence', '', /不能为空/)

    /* 21. 语义赘余 */
    check('publishing-redundant-phrases', byId.get('publishing-redundant-phrases').sample, inc(['发现 4 处语义赘余', '“大约 30 人左右”', '“免费赠送”', '“凯旋归来”', '“目的是为了”']), '四类赘余')
    check('publishing-redundant-phrases', '会议约有 30 人参加，并赠送资料。', inc(['未发现常见语义赘余表达']), '删除赘余后通过')
    throws('publishing-redundant-phrases', '', /不能为空/)

    /* 22. 标点连用 */
    check('publishing-repeated-punct', byId.get('publishing-repeated-punct').sample, inc(['发现 4 处标点连用问题', '“？？”连续重复', '“。。”连续重复', '“，，”连续重复', '“，。”连用不当']), '四类连用')
    check('publishing-repeated-punct', '真的吗？！注意……还有——这些都可以。', inc(['未发现标点连用问题']), '允许的连用不报')
    throws('publishing-repeated-punct', '', /不能为空/)

    /* 23. ISBN */
    check('publishing-isbn-check', '978-7-5327-8215-4', inc(['ISBN-13 有效（校验位 4）', '对应 ISBN-10：7532782158']), 'ISBN-13 转 10')
    check('publishing-isbn-check', '7-5327-8215-8', inc(['ISBN-10 有效（校验位 8）', '对应 ISBN-13：9787532782154']), 'ISBN-10 转 13')
    check('publishing-isbn-check', '0-8044-2957-X', inc(['ISBN-10 有效（校验位 X）', '对应 ISBN-13：9780804429573']), '校验位 X')
    check('publishing-isbn-check', '9791032305690', inc(['ISBN-13 有效（校验位 0）', '979 前缀没有对应的 ISBN-10']), '979 不转换')
    throws('publishing-isbn-check', '978-7-5327-8215-5', /校验位错误：应为 4，实际为 5/)
    throws('publishing-isbn-check', '1234567890', /校验位错误：应为“X”/)
    throws('publishing-isbn-check', '12345', /长度应为 10 位或 13 位/)
    throws('publishing-isbn-check', '12345678901AB', /只能包含数字/)
    throws('publishing-isbn-check', '9771234567897', /必须以 978 或 979 开头/)
    throws('publishing-isbn-check', '', /请输入 ISBN/)

    /* 24. 版税稿酬 */
    check('publishing-royalty', '50,8000,8', inc(['单册版税：4.00 元（定价 50 元 × 版税率 8%）', '总版税：32,000.00 元（按未舍入单册版税 × 8000 册）', '码洋：400,000.00 元；版税占码洋比例：8%']), '整值')
    check('publishing-royalty', '59.8，8000，8', inc(['单册版税：4.78 元', '总版税：38,272.00 元']), '未舍入总额与中文逗号')
    throws('publishing-royalty', '50,8000,0', /版税率必须在 0 到 50/)
    throws('publishing-royalty', '50,8000,51', /版税率必须在 0 到 50/)
    throws('publishing-royalty', '50,1.5,8', /印数必须是 1 到 100000000 之间的整数/)
    throws('publishing-royalty', '0,8000,8', /定价必须在 0 到 100000/)
    throws('publishing-royalty', '50,8000', /需要 3 个数字/)
    throws('publishing-royalty', '', /不能为空/)

    /* 25. 稿酬个税 */
    check('publishing-copyright-tax', '5000', inc(['减除费用：1,000.00 元（超过 4000 元，按 20% 减除费用）', '收入额（减按 70% 计）：2,800.00 元', '预扣税额（20%）：560.00 元', '税后所得：4,440.00 元；实际税负率：11.2%']), '5000 元')
    check('publishing-copyright-tax', '800', inc(['减除费用：800.00 元（不超过 4000 元，定额减除 800 元）', '收入额（减按 70% 计）：0.00 元', '预扣税额（20%）：0.00 元', '税后所得：800.00 元；实际税负率：0%']), '800 元免税边界')
    check('publishing-copyright-tax', '4000', inc(['减除费用：800.00 元（不超过 4000 元，定额减除 800 元）', '预扣税额（20%）：448.00 元']), '4000 元边界')
    check('publishing-copyright-tax', '4000.01', inc(['超过 4000 元，按 20% 减除费用']), '4000.01 元档位')
    throws('publishing-copyright-tax', '0', /必须在 0 到 10 亿元之间/)
    throws('publishing-copyright-tax', '-10', /必须在 0 到 10 亿元之间/)
    throws('publishing-copyright-tax', 'abc', /不是有效数字/)
    throws('publishing-copyright-tax', '5000,6000', /单个数字/)
    throws('publishing-copyright-tax', '', /请输入稿酬收入/)

    /* 26. 保本印数 */
    check('publishing-breakeven', '50000,60,60,12', inc(['单册实收：36.00 元（定价 × 发行折扣）', '单册贡献：24.00 元（单册实收 − 单册变动成本）', '保本印数：2084 册', '保本码洋：125,040.00 元']), '向上取整')
    check('publishing-breakeven', '24000,60,60,12', inc(['保本印数：1000 册']), '整除不多进一')
    check('publishing-breakeven', '1,60,60,12', inc(['保本印数：1 册']), '最小固定成本')
    throws('publishing-breakeven', '50000,60,60,36', /无法保本/)
    throws('publishing-breakeven', '50000,60,60,40', /无法保本/)
    throws('publishing-breakeven', '50000,60,0,12', /发行折扣必须在 0 到 100/)
    throws('publishing-breakeven', '0,60,60,12', /固定成本必须在/)
    throws('publishing-breakeven', '50000,60,60', /需要 4 个数字/)
    throws('publishing-breakeven', '', /不能为空/)

    /* 27. 印张定价 */
    check('publishing-sheet-pricing', '320,16,2.5,3', inc(['印张数：20 印张（320 面 ÷ 16 开）', '正文定价：50.00 元', '建议定价：53.00 元']), '整印张')
    check('publishing-sheet-pricing', '10,16,2,0', inc(['印张数：0.625 印张', '正文定价：1.25 元', '建议定价：1.25 元']), '不足整印张')
    throws('publishing-sheet-pricing', '0,16,2.5,3', /面数必须是 1 到 200000/)
    throws('publishing-sheet-pricing', '320,0,2.5,3', /开数必须是 1 到 256/)
    throws('publishing-sheet-pricing', '320.5,16,2.5,3', /面数必须是 1 到 200000/)
    throws('publishing-sheet-pricing', '320,16,0,3', /每印张定价必须在 0 到 10000/)
    throws('publishing-sheet-pricing', '320,16,2.5,-1', /附加定价必须在 0 到 100000/)
    throws('publishing-sheet-pricing', '', /不能为空/)

    /* 28. 编校差错率 */
    check('publishing-error-rate', '6,120000', inc(['差错率：0.5‱（万分之 0.5）', '判定：合格（不超过 1‱）', '最多允许 12 处差错（当前 6 处）', '余量：6 处']), '合格')
    check('publishing-error-rate', '12,120000', inc(['差错率：1‱', '判定：合格', '余量：0 处']), '1‱ 边界合格')
    check('publishing-error-rate', '13,120000', inc(['差错率：1.0833‱', '判定：不合格（超过 1‱）', '已超出：1 处']), '刚超 1‱')
    check('publishing-error-rate', '0,5000', inc(['差错率：0‱', '判定：合格', '最多允许 0 处差错', '余量：0 处']), '0 差错与不足万字')
    check('publishing-error-rate', '1,5000', inc(['差错率：2‱', '判定：不合格', '已超出：1 处']), '不足万字一处差错')
    throws('publishing-error-rate', '1,0', /总字数必须是 1 到 1000 亿/)
    throws('publishing-error-rate', '-1,10000', /差错数必须是 0 到 100000000/)
    throws('publishing-error-rate', '1.5,10000', /差错数必须是 0 到 100000000/)
    throws('publishing-error-rate', '', /不能为空/)

    /* 29. 基本稿酬与印数稿酬 */
    check('publishing-basic-royalty', '200,80,5000', inc(['基本稿酬：16,000.00 元（200 千字 × 80.00 元/千字）', '印数稿酬：800.00 元（印数 5000 册，按 5 个千册 × 基本稿酬 1% 计）', '稿酬合计：16,800.00 元（未含税费）']), '整千册')
    check('publishing-basic-royalty', '100.5,80,1001', inc(['基本稿酬：8,040.00 元', '按 2 个千册', '印数稿酬：160.80 元', '稿酬合计：8,200.80 元']), '不足千册按千册进一')
    check('publishing-basic-royalty', '200,80,1000', inc(['按 1 个千册', '印数稿酬：160.00 元']), '恰好千册')
    throws('publishing-basic-royalty', '0,80,1000', /字数（千字）必须在/)
    throws('publishing-basic-royalty', '200,0,1000', /每千字稿酬必须在/)
    throws('publishing-basic-royalty', '200,80,1.5', /印数必须是 1 到 1000000000/)
    throws('publishing-basic-royalty', '200,80,0', /印数必须是 1 到 1000000000/)
    throws('publishing-basic-royalty', '', /不能为空/)

    /* 30. 码洋与实洋 */
    check('publishing-codeprice', '50,2000,60', inc(['码洋（定价 × 数量）：100,000.00 元', '实洋（码洋 × 发货折扣）：60,000.00 元', '折扣让利：40,000.00 元', '单册实收：30.00 元；发货折扣：60%']), '六折发货')
    check('publishing-codeprice', '50,2000,100', inc(['折扣让利：0.00 元', '单册实收：50.00 元；发货折扣：100%']), '无折扣边界')
    throws('publishing-codeprice', '50,2000,0', /发货折扣必须在 0 到 100/)
    throws('publishing-codeprice', '50,2000,101', /发货折扣必须在 0 到 100/)
    throws('publishing-codeprice', '50,1.5,60', /数量必须是 1 到 1000000000/)
    throws('publishing-codeprice', '0,2000,60', /定价必须在 0 到 1000000/)
    throws('publishing-codeprice', '', /不能为空/)

    /* 31. 退货率与净发货 */
    check('publishing-return-rate', '10000,1200,45', inc(['退货率：12%（退货 1200 册 ÷ 发货 10000 册）', '净发货：8800 册', '发货码洋：450,000.00 元', '退货码洋：54,000.00 元', '净发货码洋：396,000.00 元']), '正常退货')
    check('publishing-return-rate', '1000,1000,30', inc(['退货率：100%', '净发货：0 册', '净发货码洋：0.00 元']), '全额退货边界')
    check('publishing-return-rate', '1000,0,30', inc(['退货率：0%', '净发货：1000 册']), '零退货边界')
    throws('publishing-return-rate', '1000,1200,30', /退货数（1200 册）不能大于发货数（1000 册）/)
    throws('publishing-return-rate', '1000,100,0', /定价必须在 0 到 1000000/)
    throws('publishing-return-rate', '1000,-1,30', /退货数必须是 0 到 1000000000/)
    throws('publishing-return-rate', '', /不能为空/)

    /* 32. 出版品种汇总 */
    check('publishing-catalog-summary', byId.get('publishing-catalog-summary').sample, inc(['出版品种汇总（共 3 种）', '总印数：13000 册', '总印张：104000 印张（合 104 千印张）', '总码洋：520,000.00 元', '平均印数：4333.33 册/种', '平均定价：40 元（算术平均）；加权平均定价：40 元', '平均每册印张：8 印张', '码洋最高：《出版学基础》（250,000.00 元）']), '三品种汇总')
    check('publishing-catalog-summary', '甲\t100\t2.5\t20\n乙|50|4|30', inc(['共 2 种', '总印数：150 册', '总印张：450 印张', '总码洋：3,500.00 元', '码洋最高：《甲》（2,000.00 元）']), '混合分隔符与最高码洋')
    throws('publishing-catalog-summary', '只有书名|100|10', /需要 4 列/)
    throws('publishing-catalog-summary', '甲|0|10|50', /印数必须在 1 到 100000000/)
    throws('publishing-catalog-summary', '甲|100|abc|50', /每册印张不是有效数字/)
    throws('publishing-catalog-summary', '甲|100|10|0', /定价必须在 0 到 100000/)
    throws('publishing-catalog-summary', '', /不能为空/)

    /* 33. 重印率 */
    check('publishing-reprint-rate', '120,80,300000,700000', inc(['出版品种合计：200 种（新版 120 种，重印 80 种）', '重印品种率：40%（80 ÷ 200）', '印数合计：1000000 册（新版 300000 册，重印 700000 册）', '重印印数占比：70%（700000 ÷ 1000000）']), '正常')
    check('publishing-reprint-rate', '10,0,5000,0', inc(['重印品种率：0%（0 ÷ 10）', '重印印数占比：0%（0 ÷ 5000）']), '零重印边界')
    throws('publishing-reprint-rate', '0,0,10,10', /品种数合计为 0/)
    throws('publishing-reprint-rate', '10,5,0,0', /印数合计为 0/)
    throws('publishing-reprint-rate', '-1,5,10,10', /必须是 0 到/)
    throws('publishing-reprint-rate', '10,1.5,10,10', /必须是 0 到/)
    throws('publishing-reprint-rate', '', /不能为空/)

    /* 34. 前置页与正文分页码 */
    check('publishing-page-parity', '14,320', inc(['前置部分：I–XIV（共 14 页，罗马数字页码）', '正文部分：1–320（共 320 页，阿拉伯数字页码从 1 起编）', '全书合计：334 页；正文第 1 页为全书第 15 页']), '常见前置页')
    check('publishing-page-parity', '0,1', inc(['前置部分：无（0 页）', '全书合计：1 页；正文第 1 页为全书第 1 页']), '无前置页边界')
    check('publishing-page-parity', '3999,10', inc(['前置部分：I–MMMCMXCIX（共 3999 页']), '罗马数字上限')
    throws('publishing-page-parity', '4000,10', /前置页数必须是 0 到 3999/)
    throws('publishing-page-parity', '14,0', /正文页数必须是 1 到 1000000/)
    throws('publishing-page-parity', '1.5,10', /前置页数必须是 0 到 3999/)
    throws('publishing-page-parity', '', /不能为空/)

    /* 35. 印张页码定位 */
    check('publishing-signature-page', '16,320,33', inc(['开本：16 开，每印张 32 面（正反各 16 面）', '总面数：320 面 → 10 个印张，合计 320 个页位（整印张）', '第 33 页：位于第 2 印张，正面第 1 面（该印张内第 1 面，共 32 面）']), '整印张')
    check('publishing-signature-page', '16,330,330', inc(['11 个印张，合计 352 个页位（最后 1 个印张仅排 10 面，余 22 面白页）', '第 330 页：位于第 11 印张，正面第 10 面（该印张内第 10 面，共 32 面）']), '末印张余白')
    check('publishing-signature-page', '16,330,17', inc(['第 17 页：位于第 1 印张，反面第 1 面（该印张内第 17 面，共 32 面）']), '反面起算')
    throws('publishing-signature-page', '16,330,331', /页码必须是 1 到 330/)
    throws('publishing-signature-page', '16,330,0', /页码必须是 1 到 330/)
    throws('publishing-signature-page', '1,330,1', /开数必须是 2 到 256/)
    throws('publishing-signature-page', '16,0,1', /总面数必须是 1 到 1000000/)
    throws('publishing-signature-page', '', /不能为空/)

    /* 36. 页码连续性 */
    check('publishing-page-sequence', '1-5\n7\n7\n9-10', inc(['共录入 9 个页码，去重后 8 个，最大页码 10', '重复页码（1 个）：7（2 次）', '缺失页码（2 个）：6,8']), '缺号与重号')
    check('publishing-page-sequence', '1-3\n4\n5', inc(['页码连续完整：1–5 共 5 页（录入 5 条），无重复、无缺号。']), '连续完整')
    check('publishing-page-sequence', '1-3\n2', inc(['重复页码（1 个）：2（2 次）', '缺失页码：无']), '重复但无缺号')
    check('publishing-page-sequence', '1\n5-8', inc(['缺失页码（3 个）：2-4']), '缺失页码范围压缩')
    check('publishing-page-sequence', '1', inc(['页码连续完整：1–1 共 1 页']), '单页边界')
    throws('publishing-page-sequence', '5-3', /起止颠倒/)
    throws('publishing-page-sequence', '0', /必须在 1 到 1000000/)
    throws('publishing-page-sequence', 'abc', /无效/)
    throws('publishing-page-sequence', '1-200001', /超过 200000/)
    throws('publishing-page-sequence', '', /不能为空/)

    /* 37. 预付版税抵扣 */
    check('publishing-royalty-advance', '100000,50,8,20000', inc(['单册版税：4.00 元', '已实现版税：80,000.00 元（已销 20000 册）', '预付版税：100,000.00 元', '抵扣进度：80%', '尚差 20,000.00 元；按当前单册版税，还需约 5000 册才能抵完']), '未抵完')
    check('publishing-royalty-advance', '100000,50,8,25000', inc(['抵扣进度：100%', '状态：预付刚好抵完，无需续付']), '刚好抵完边界')
    check('publishing-royalty-advance', '100000,50,8,30000', inc(['抵扣进度：120%', '状态：预付已抵完，应续付作者 20,000.00 元']), '超额续付')
    check('publishing-royalty-advance', '100000,50,8,0', inc(['已实现版税：0.00 元（已销 0 册）', '抵扣进度：0%', '还需约 25000 册']), '零销量边界')
    throws('publishing-royalty-advance', '0,50,8,20000', /预付版税必须在/)
    throws('publishing-royalty-advance', '100000,50,0,20000', /版税率必须在 0 到 50/)
    throws('publishing-royalty-advance', '100000,50,8,-1', /已销册数必须是 0 到 1000000000/)
    throws('publishing-royalty-advance', '100000,50,8,1.5', /已销册数必须是 0 到 1000000000/)
    throws('publishing-royalty-advance', '', /不能为空/)

    /* 38. 版权页要素 */
    check('publishing-copyright-page', byId.get('publishing-copyright-page').sample, inc(['已具备 9/10 项，缺少 1 项', '- 缺少“印次”']), '缺少印次')
    check('publishing-copyright-page', byId.get('publishing-copyright-page').sample + '\n印次：第 1 次印刷', inc(['版权页要素齐全：已具备 10/10 项', '书名、作者、出版社、ISBN、版次、印次、开本、印张、字数、定价']), '齐全通过')
    check('publishing-copyright-page', '只有定价：59 元', inc(['已具备 1/10 项，缺少 9 项', '- 缺少“书名”', '- 缺少“印次”']), '多项缺失')
    throws('publishing-copyright-page', '  ', /不能为空/)

    /* 39. 印次累计 */
    check('publishing-print-run', '1|5000\n2|3000\n3|2000', inc(['印次累计统计（共 3 次印刷）', '第 1 次：印数 5000 册，累计 5000 册', '第 2 次：印数 3000 册，累计 8000 册', '第 3 次：印数 2000 册，累计 10000 册', '合计：总印数 10000 册；重印 2 次，重印印数 5000 册（占 50%）']), '三次印刷')
    check('publishing-print-run', '5000\n3000', inc(['第 2 次：印数 3000 册，累计 8000 册', '重印 1 次，重印印数 3000 册（占 37.5%）']), '单列印数按行序')
    check('publishing-print-run', '2|3000\n1|5000', inc(['第 1 次：印数 5000 册，累计 5000 册', '第 2 次：印数 3000 册，累计 8000 册']), '乱序输入排序')
    check('publishing-print-run', '1|5000', inc(['合计：总印数 5000 册；重印 0 次，重印印数 0 册（占 0%）']), '单次边界')
    throws('publishing-print-run', '1|5000\n3|2000', /缺少第 2 次印刷记录/)
    throws('publishing-print-run', '2|100', /缺少第 1 次印刷记录/)
    throws('publishing-print-run', '1|100\n1|200', /印次 1 重复/)
    throws('publishing-print-run', '1|0', /印数必须在 1 到/)
    throws('publishing-print-run', '', /不能为空/)

    /* 40. 勘误表整理 */
    check('publishing-errata-merge', byId.get('publishing-errata-merge').sample, inc(['勘误表（共 3 条，涉及 2 页；已合并重复记录 1 条）', '第 12 页', '  第 3 行：“按耐”改为“按捺”', '  第 7 行：“布署”改为“部署”', '第 15 页', '  第 2 行：“家俱”改为“家具”']), '去重排序')
    check('publishing-errata-merge', '9|2|甲|乙\n3|4|丙|丁\n3|1|戊|己', inc(['勘误表（共 3 条，涉及 2 页）', '第 3 页\n  第 1 行：“戊”改为“己”\n  第 4 行：“丙”改为“丁”\n第 9 页\n  第 2 行：“甲”改为“乙”']), '按页码行号排序')
    throws('publishing-errata-merge', '12|3|甲|乙\n12|3|丙|丁', /勘误冲突/)
    throws('publishing-errata-merge', '12|3|甲|甲', /原文与更正相同/)
    throws('publishing-errata-merge', '12|3|甲', /需要 4 列/)
    throws('publishing-errata-merge', '0|3|甲|乙', /页码必须在 1 到 100000/)
    throws('publishing-errata-merge', '', /不能为空/)

    if (errors.length) {
      console.error('publishing.js 自测失败（' + errors.length + ' 项）：')
      errors.forEach(e => console.error(' - ' + e))
      if (typeof process !== 'undefined') process.exitCode = 1
      return
    }
    console.log('publishing.js 自测通过：' + local.length + ' 个工具，' + passed + ' 条断言（含 ' + local.length + ' 个示例输出校验）')
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest()
})()
