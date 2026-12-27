/* corpus.js — 50 个中文语料清洗、语句分析、词表与语料对齐工具（text 分类，id 前缀 corpus-）
 * 注册方式：IIFE 内调用全局 add(id, 'text', 中文名, 说明, 示例, { '处理': s => 非空字符串 })。
 * 全部离线运行，不访问网络与 DOM；输入最多 100000 字符，非法输入一律抛出中文错误。
 * 直接运行：node corpus.js  （执行全部示例、边界与异常自测）
 */
;(function () {
  'use strict'

  const local = Object.create(null)
  const add = typeof globalThis.add === 'function'
    ? globalThis.add
    : function (id, cat, name, desc, sample, actions) { local[id] = { id, cat, name, desc, sample, actions } }
  const MAX_INPUT = 100000
  const MAX_LINES = 5000
  const MAX_SENTENCES = 5000

  function reg (id, name, desc, sample, fn) {
    add(id, 'text', name, desc, sample, { '处理': fn })
  }
  function fail (msg) { throw new Error(msg) }

  function raw (s) {
    if (typeof s !== 'string') fail('输入必须是文本字符串')
    if (s.length > MAX_INPUT) fail('输入过长：最多 ' + MAX_INPUT + ' 个字符，当前 ' + s.length + ' 个，请分批处理')
    return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  }
  function req (s) {
    const t = raw(s)
    if (!t.trim()) fail('输入为空：请先粘贴要处理的文本')
    return t
  }
  function header (text, needBody, bodyMsg) {
    const lines = text.split('\n')
    const head = lines[0].trim()
    const rest = lines.slice(1)
    if (needBody && !rest.some(l => l.trim())) fail(bodyMsg || '首行参数后缺少正文内容')
    return { head, rest }
  }
  function checkLines (lines, max, label) {
    if (lines.length > max) fail((label || '内容') + '行数过多：最多 ' + max + ' 行，当前 ' + lines.length + ' 行，请分批处理')
  }
  function checkTokens (tokens, max, label) {
    if (tokens.length > max) fail((label || '词条') + '过多：最多 ' + max + ' 个，当前 ' + tokens.length + ' 个，请分批处理')
  }

  function fmt (x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可表示范围')
    const v = Number(x.toFixed(d === undefined ? 2 : d))
    return Object.is(v, -0) ? '0' : String(v)
  }
  function pct (a, b, d) {
    const k = d === undefined ? 1 : d
    return (b > 0 ? a / b * 100 : 0).toFixed(k)
  }

  function charLen (s) { let n = 0; for (const _ of s) n++; return n }
  function preview (s, n) {
    const a = Array.from(String(s).replace(/\s+/g, ' ').trim())
    const k = n || 24
    return a.length > k ? a.slice(0, k).join('') + '…' : a.join('')
  }
  function cmpStr (a, b) { return a < b ? -1 : a > b ? 1 : 0 }

  // 汉字：CJK 统一表意文字（基本区、扩展 A、兼容区、扩展 B–I）
  function isHan (cp) {
    return (cp >= 0x4E00 && cp <= 0x9FFF) || (cp >= 0x3400 && cp <= 0x4DBF) ||
      (cp >= 0xF900 && cp <= 0xFAFF) || (cp >= 0x20000 && cp <= 0x2EBEF) ||
      (cp >= 0x30000 && cp <= 0x3134F)
  }
  function isHanCh (ch) { return isHan(ch.codePointAt(0)) }
  function isAsciiAlnum (ch) {
    const c = ch.charCodeAt(0)
    return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
  }
  function isDigitCh (ch) { return ch >= '0' && ch <= '9' }
  // 有效字符：汉字、拉丁字母、阿拉伯数字
  function validCount (str) {
    let n = 0
    for (const ch of str) {
      const cp = ch.codePointAt(0)
      if (isHan(cp) || isAsciiAlnum(ch)) n++
    }
    return n
  }
  function hanRuns (text) {
    const runs = []
    let cur = ''
    for (const ch of text) {
      if (isHanCh(ch)) cur += ch
      else if (cur) { runs.push(Array.from(cur)); cur = '' }
    }
    if (cur) runs.push(Array.from(cur))
    return runs
  }
  const FW_PUNCT = new Set(Array.from('，。、；：？！（）【】〔〕［］｛｝《》〈〉「」『』“”‘’…—～·'))

  // ---------- 通用解析 ----------

  // 空行分隔的两组内容（返回去掉首尾空白后的非空行数组）
  function splitTwoBlocks (lines) {
    const blocks = [[]]
    for (const line of lines) {
      const t = line.trim()
      if (!t) {
        if (blocks[blocks.length - 1].length) blocks.push([])
        continue
      }
      if (blocks.length >= 3) fail('最多只能有两组内容，请只用一个空行分隔')
      blocks[blocks.length - 1].push(t)
    }
    if (blocks.length === 1 || !blocks[0].length) fail('请用一个空行分隔两组内容')
    if (!blocks[1].length) fail('空行后缺少第二组内容')
    return [blocks[0], blocks[1]]
  }

  // 分句：。！？!?；;… 及换行切分；连续终止符与右引号/右括号跟随前句；英文句点仅在空白或结尾前切分
  const SENT_TERM = new Set(['。', '！', '？', '!', '?', '；', ';', '…'])
  const SENT_CLOSE = new Set(['”', '’', '」', '』', '）', ')', '】', '》', '〉', '"', "'"])
  const ABBREV = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'no', 'fig', 'vol',
    'inc', 'ltd', 'co', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'e.g', 'i.e'])
  function splitSentences (text) {
    const a = Array.from(text)
    const out = []
    let cur = ''
    function flush () { const t = cur.trim(); if (t) out.push(t); cur = '' }
    function guard () {
      if (out.length > MAX_SENTENCES) fail('句子过多：最多 ' + MAX_SENTENCES + ' 句，当前已超过上限，请缩短输入')
    }
    for (let i = 0; i < a.length; i++) {
      const ch = a[i]
      if (ch === '\n') { flush(); continue }
      if (SENT_TERM.has(ch)) {
        cur += ch
        while (i + 1 < a.length && (SENT_TERM.has(a[i + 1]) || a[i + 1] === '.')) cur += a[++i]
        while (i + 1 < a.length && SENT_CLOSE.has(a[i + 1])) cur += a[++i]
        flush(); guard(); continue
      }
      if (ch === '.') {
        const prev = a[i - 1], next = a[i + 1]
        if (prev !== undefined && next !== undefined && isDigitCh(prev) && isDigitCh(next)) { cur += ch; continue }
        if (next === '.') {
          let run = 0
          while (i < a.length && a[i] === '.') { run++; i++ }
          i--
          cur += '.'.repeat(run)
          const after = a[i + 1]
          if (after === undefined || /\s/.test(after)) {
            while (i + 1 < a.length && SENT_CLOSE.has(a[i + 1])) cur += a[++i]
            flush(); guard()
          }
          continue
        }
        let k = i - 1, word = ''
        while (k >= 0 && /[A-Za-z]/.test(a[k])) { word = a[k] + word; k-- }
        const abbr = ABBREV.has(word.toLowerCase()) || (word.length === 1 && /[A-Z]/.test(word))
        if (abbr) { cur += ch; continue }
        if (next === undefined || /\s/.test(next)) {
          cur += ch
          while (i + 1 < a.length && SENT_CLOSE.has(a[i + 1])) cur += a[++i]
          flush(); guard()
        } else cur += ch
        continue
      }
      cur += ch
    }
    flush(); guard()
    return out
  }

  // 硬换行拼接：英文断词连字符还原，英文单词间补空格，中文直接相接
  function joinSoft (prev, next) {
    if (!prev) return next
    if (/[A-Za-z0-9]-$/.test(prev) && /^[a-z]/.test(next)) return prev.slice(0, -1) + next
    if (/[A-Za-z0-9,;:]$/.test(prev) && /^[A-Za-z0-9]/.test(next)) return prev + ' ' + next
    return prev + next
  }

  function parsePairLine (line, idx) {
    const parts = line.split('|||')
    if (parts.length !== 2) fail('第 ' + idx + ' 行应包含且仅包含一个「|||」分隔符，格式为「源句 ||| 译句」')
    const src = parts[0].trim(), tgt = parts[1].trim()
    if (!src) fail('第 ' + idx + ' 行的源句为空')
    if (!tgt) fail('第 ' + idx + ' 行的译句为空')
    return [src, tgt]
  }
  function parsePairs (text, max, emptyMsg) {
    const lines = text.split('\n')
    const out = []
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim()
      if (!t) continue
      out.push(parsePairLine(t, i + 1))
      if (out.length > max) fail('句对过多：最多 ' + max + ' 对，当前已超过上限，请分批处理')
    }
    if (!out.length) fail(emptyMsg || '请输入至少一行「源句 ||| 译句」格式的句对')
    return out
  }

  function parseDialogueLine (line, idx) {
    const m = /^\s*([^：:]{1,20}?)\s*[：:]\s*(.*)$/.exec(line)
    if (!m) fail('第 ' + idx + ' 行不是「说话人：内容」格式')
    const speaker = m[1].trim(), content = m[2].trim()
    if (!speaker) fail('第 ' + idx + ' 行缺少说话人名称')
    if (!content) fail('第 ' + idx + ' 行冒号后缺少发言内容')
    return [speaker, content]
  }
  function hasTerm (text, term) {
    if (/^[\x20-\x7E]+$/.test(term) && /[A-Za-z]/.test(term)) {
      const body = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp('(^|[^A-Za-z0-9])' + body + '(?=$|[^A-Za-z0-9])', 'i').test(text)
    }
    return text.indexOf(term) !== -1
  }

  // ======================= 一、中文语料清洗（14 个） =======================

  // ---- 1. 乱码修复 ----
  const CP1252_BYTES = [0x80, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8A, 0x8B, 0x8C, 0x8E, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0x9B, 0x9C, 0x9E, 0x9F]
  const CP1252_STR = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
  const MOJI_BYTE = new Map()
  for (let b = 0x80; b <= 0xFF; b++) MOJI_BYTE.set(String.fromCharCode(b), b)
  Array.from(CP1252_STR).forEach((c, i) => MOJI_BYTE.set(c, CP1252_BYTES[i]))
  function mojiByte (ch) {
    const b = MOJI_BYTE.get(ch)
    return b === undefined ? -1 : b
  }
  function decodeUtf8Strict (bytes) {
    const b0 = bytes[0]
    let cp
    if (b0 >= 0xC2 && b0 <= 0xDF) cp = b0 & 0x1F
    else if (b0 >= 0xE0 && b0 <= 0xEF) cp = b0 & 0x0F
    else if (b0 >= 0xF0 && b0 <= 0xF4) cp = b0 & 0x07
    else return null
    for (let k = 1; k < bytes.length; k++) cp = (cp << 6) | (bytes[k] & 0x3F)
    if (bytes.length === 2) return cp >= 0x80 ? String.fromCodePoint(cp) : null
    if (bytes.length === 3) return cp >= 0x800 && !(cp >= 0xD800 && cp <= 0xDFFF) ? String.fromCodePoint(cp) : null
    return cp >= 0x10000 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : null
  }
  function repairMojibake (str) {
    const a = Array.from(str)
    let out = ''
    for (let i = 0; i < a.length;) {
      const b0 = mojiByte(a[i])
      const need = b0 >= 0xC2 && b0 <= 0xDF ? 1 : b0 >= 0xE0 && b0 <= 0xEF ? 2 : b0 >= 0xF0 && b0 <= 0xF4 ? 3 : -1
      if (need > 0 && i + need < a.length) {
        const bytes = [b0]
        let ok = true
        for (let k = 1; k <= need; k++) {
          const b = mojiByte(a[i + k])
          if (b < 0x80 || b > 0xBF) { ok = false; break }
          bytes.push(b)
        }
        if (ok) {
          const dec = decodeUtf8Strict(bytes)
          if (dec !== null) { out += dec; i += need + 1; continue }
        }
      }
      out += a[i]; i++
    }
    return out
  }
  reg('corpus-mojibake', '乱码修复',
    '修复 UTF-8 被误按 Latin-1/Windows-1252 解码产生的乱码（如「ä¸­æ–‡」→「中文」），并删除替换符 � 与「锟斤拷」；无法修复的字符原样保留。',
    'æˆ‘ä»¬å–œæ¬¢ä¸­æ–‡æµ‹è¯•ã€‚\nä½\u00A0å¥½ï¼Œä¸–ç•Œã€‚\n锟斤拷',
    s => {
      const t = req(s)
      let out = repairMojibake(t)
      out = out.replace(/\uFFFD+/g, '').replace(/(?:锟斤拷)+/g, '')
      out = out.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n').replace(/^\n+|\n+$/g, '')
      return out.trim() ? out : '（清理后没有剩余内容）'
    })

  // ---- 2. 网页正文清洗 ----
  const HTML_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™',
    mdash: '—', ndash: '–', hellip: '…', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', middot: '·',
    times: '×', divide: '÷', yen: '¥', euro: '€', pound: '£', cent: '¢', deg: '°', plusmn: '±',
    laquo: '«', raquo: '»', bull: '•', ensp: ' ', emsp: ' ', thinsp: ' ', sect: '§', para: '¶',
    micro: 'µ', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³',
    larr: '←', rarr: '→', uarr: '↑', darr: '↓', harr: '↔'
  }
  function decodeHtmlEntities (str) {
    return str
      .replace(/&#(?:[xX]([0-9a-fA-F]{1,6})|([0-9]{1,7}));?/g, (m, hex, dec) => {
        const cp = hex !== undefined ? parseInt(hex, 16) : parseInt(dec, 10)
        if (!(cp >= 1 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF)) return m
        return String.fromCodePoint(cp)
      })
      .replace(/&([a-zA-Z][a-zA-Z0-9]{1,15});/g, (m, name) => {
        if (name === 'amp') return m
        const v = HTML_ENTITIES[name]
        return v === undefined ? m : v
      })
      .replace(/&amp;/g, '&')
  }
  const HTML_BLOCK = 'p|div|li|tr|h[1-6]|section|article|header|footer|blockquote|pre|table|ul|ol|dl|dt|dd|nav|main|aside|figure|figcaption|hr|title|body|html'
  function htmlToText (text) {
    let s = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    s = s.replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    s = s.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*$/gi, '')
    s = s.replace(/<br\s*\/?>/gi, '\n')
    s = s.replace(new RegExp('<\\/?(' + HTML_BLOCK + ')\\b[^>]*>', 'gi'), '\n')
    s = s.replace(/<\/?(?:td|th)\b[^>]*>/gi, ' ')
    s = s.replace(/<[!/]?[A-Za-z][^>]*>/g, '')
    s = decodeHtmlEntities(s)
    return s.replace(/\u00A0/g, ' ').split('\n')
      .map(l => l.replace(/[ \t\f\v\u3000]+/g, ' ').trim())
      .filter(Boolean).join('\n')
  }
  reg('corpus-html-text', '网页正文清洗',
    '清理从网页复制的语料：删除注释、script/style/noscript 等整块内容与全部 HTML 标签，把 br 与块级标签转为换行，并解码常见命名、十进制和十六进制实体；每行整理为一段。',
    '<html><body><h1>标题</h1><p>第一段&nbsp;内容 &amp; 说明。</p><script>alert("x")<\/script><p>第二段<br>换行&#33;</p></body></html>',
    s => {
      const out = htmlToText(req(s))
      return out || '（未提取到正文）'
    })

  // ---- 3. 语料脱敏 ----
  function stripUrlTail (u) {
    let t = u
    while (/[.,;:!?)\]}]+$/.test(t)) t = t.slice(0, -1)
    return t
  }
  function maskCorpus (s) {
    s = s.replace(/https?:\/\/[^\s<>"'，。；！？、）】》]+/gi, m => {
      const core = stripUrlTail(m)
      return '[链接]' + m.slice(core.length)
    })
    s = s.replace(/(^|[^A-Za-z0-9@.])(www\.[^\s<>"'，。；！？、）】》]+)/gi, (m, pre, url) => {
      const core = stripUrlTail(url)
      return pre + '[链接]' + url.slice(core.length)
    })
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱]')
    s = s.replace(/(^|[^0-9A-Za-z])([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?![0-9A-Za-z])/g, '$1[身份证号]')
    s = s.replace(/(^|[^0-9])((?:\d{16,19})|(?:\d{4}([ -])\d{4}\3\d{4}\3\d{4}(?:\3\d{1,3})?))(?![0-9])/g, '$1[银行卡号]')
    s = s.replace(/(^|[^0-9])((?:\+?86[ -]?)?1[3-9]\d{9})(?![0-9])/g, '$1[手机号]')
    return s
  }
  reg('corpus-mask', '语料脱敏',
    '把语料中的网址、邮箱、18 位身份证号、16–19 位银行卡号（连续数字或以同一空格/连字符分组的四组四位数字）、11 位手机号依次替换为「[链接]」「[邮箱]」「[身份证号]」「[银行卡号]」「[手机号]」，便于分享或建模；按格式匹配，可能误伤形似号码的数字串。',
    '联系人：张老师（13800138000），邮箱 zhang@example.com。\n身份证：110101199003071234，银行卡：6222 0212 3456 7890 123。\n详情见 https://example.com/news?id=42 。',
    s => maskCorpus(req(s)))

  // ---- 4. 近似去重 ----
  reg('corpus-near-dedup', '近似去重',
    '按行对句子或条目近似去重：忽略空白、标点、符号与英文大小写（含全半角兼容）后内容相同者只保留首次出现的一行；空行删除，最多处理 5000 行。',
    '今天天气真好！\n今天天气真好\n今天 天气 真好。\n我们出发吧。\n我们出发吧？\nHello World!\nhello, world',
    s => {
      const lines = req(s).split('\n').map(l => l.trim()).filter(Boolean)
      checkLines(lines, MAX_LINES, '语料')
      const seen = new Set()
      const out = []
      for (const line of lines) {
        let key = line.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
        if (!key) key = '\u0000' + line
        if (seen.has(key)) continue
        seen.add(key); out.push(line)
      }
      return out.join('\n') || '（没有可保留的内容）'
    })

  // ---- 5. 句长筛选 ----
  reg('corpus-length-filter', '句长筛选',
    '首行写「最短,最长」有效字数（整数，0–10000；最长写 0 表示不限），其余每行一句；有效字数指汉字、字母、数字的个数（不含标点空白），保留在该范围内的行，空行忽略，最多 5000 行。',
    '2,6\n春。\n春天来了。\n春天来了，花开了，我们一起去公园散步吧。\n今天 2024 年。',
    s => {
      const { head, rest } = header(req(s), true, '请在首行「最短,最长」参数后输入至少一行句子')
      const m = /^(\d+)\s*[,，]\s*(\d+)$/.exec(head)
      if (!m) fail('首行格式有误：请写「最短,最长」两个整数，如 2,20；最长写 0 表示不限')
      const min = Number(m[1]), max = Number(m[2])
      if (min > 10000) fail('最短字数不能超过 10000')
      if (max > 10000) fail('最长字数不能超过 10000（写 0 表示不限）')
      if (max !== 0 && max < min) fail('最长字数不能小于最短字数；最长写 0 表示不限')
      const out = []
      let total = 0
      for (const line of rest) {
        const t = line.trim()
        if (!t) continue
        total++
        const n = validCount(t)
        if (n >= min && (max === 0 || n <= max)) out.push(t)
      }
      if (!total) fail('请在首行「最短,最长」参数后输入至少一行句子')
      checkLines(rest.filter(l => l.trim()), MAX_LINES, '语料')
      return out.join('\n') || '（没有符合字数范围的句子）'
    })

  // ---- 6. 噪声行过滤 ----
  reg('corpus-noise-filter', '噪声行过滤',
    '首行写有效字符占比下限（0–1 的小数，如 0.5），其余每行一条语料；有效字符指汉字、字母、数字，占比低于下限的行视为噪声删除，空行忽略，最多 5000 行。',
    '0.5\n今日大盘全线飘红，成交额突破万亿。\n@#￥%……&*（）\nOK 好的！！！\n~!@# 2024',
    s => {
      const { head, rest } = header(req(s), true, '请在首行占比下限后输入至少一行语料')
      if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/.test(head)) fail('首行占比下限格式有误：请写 0–1 之间的小数，如 0.5')
      const min = Number(head)
      if (!(min >= 0 && min <= 1)) fail('首行占比下限必须在 0 到 1 之间')
      const lines = rest.map(l => l.trim()).filter(Boolean)
      checkLines(lines, MAX_LINES, '语料')
      if (!lines.length) fail('请在首行占比下限后输入至少一行语料')
      const out = lines.filter(line => validCount(line) / charLen(line) + 1e-12 >= min)
      return out.join('\n') || '（没有通过占比筛选的行）'
    })

  // ---- 7. 中文标点规范 ----
  const HALF_TO_FW = { ',': '，', '?': '？', '!': '！', ':': '：', ';': '；' }
  function normalizePunctLine (line) {
    const a = Array.from(line), n = a.length
    if (!n) return ''
    const isSpace = ch => ch === ' ' || ch === '\t' || ch === '\u3000' || ch === '\u00A0'
    const prevNS = new Array(n), nextNS = new Array(n)
    let last = -1
    for (let i = 0; i < n; i++) { prevNS[i] = last; if (!isSpace(a[i])) last = i }
    last = -1
    for (let i = n - 1; i >= 0; i--) { nextNS[i] = last; if (!isSpace(a[i])) last = i }
    const rep = a.slice()
    // 省略号：三个及以上连续半角点合并为「……」
    for (let i = 0; i < n; i++) {
      if (a[i] === '.' && a[i + 1] === '.' && a[i + 2] === '.') {
        let j = i
        while (j < n && a[j] === '.') j++
        rep[i] = '……'
        for (let k = i + 1; k < j; k++) rep[k] = null
        i = j - 1
      }
    }
    const prevOut = i => { let p = prevNS[i]; while (p >= 0 && rep[p] === null) p = prevNS[p]; return p }
    const nextOut = i => { let q = nextNS[i]; while (q >= 0 && rep[q] === null) q = nextNS[q]; return q }
    // 成对半角圆括号
    let openParen = -1
    for (let i = 0; i < n; i++) {
      if (isSpace(a[i]) || rep[i] === null) continue
      if (a[i] === '(') { openParen = i; continue }
      if (a[i] === ')' && openParen >= 0) {
        let ok = false
        for (let k = openParen + 1; k < i; k++) if (isHanCh(a[k]) || FW_PUNCT.has(a[k])) { ok = true; break }
        if (!ok) {
          const p = prevNS[openParen], q = nextNS[i]
          if ((p >= 0 && isHanCh(a[p])) || (q >= 0 && isHanCh(a[q]))) ok = true
        }
        if (ok) { rep[openParen] = '（'; rep[i] = '）' }
        openParen = -1
      }
    }
    for (let i = 0; i < n; i++) {
      const ch = a[i]
      if (isSpace(ch) || rep[i] === null || rep[i] !== ch) continue
      const p = prevOut(i), q = nextOut(i)
      const nearCjk = k => k >= 0 && (isHanCh(a[k]) || FW_PUNCT.has(rep[k]) || (rep[k] !== null && rep[k].length > 1))
      const pHan = nearCjk(p), qHan = nearCjk(q)
      if (ch === '(') {
        if (pHan || qHan) rep[i] = '（'
      } else if (ch === ')') {
        if (pHan) rep[i] = '）'
      } else if (HALF_TO_FW[ch]) {
        if ((ch === ',' || ch === ':' || ch === ';') && p >= 0 && q >= 0 && isDigitCh(a[p]) && isDigitCh(a[q])) continue
        if (pHan || qHan) rep[i] = HALF_TO_FW[ch]
      } else if (ch === '.') {
        if (p >= 0 && q >= 0 && isDigitCh(a[p]) && isDigitCh(a[q])) continue
        if (pHan || qHan) rep[i] = '。'
      }
    }
    const isFWOut = v => v !== null && v !== undefined && (FW_PUNCT.has(v) || v.length > 1)
    let out = ''
    for (let i = 0; i < n; i++) {
      if (rep[i] === null) continue
      if (isSpace(a[i])) {
        const p = prevOut(i), q = nextOut(i)
        if (p < 0 || q < 0) continue
        if (isFWOut(rep[p]) || isFWOut(rep[q])) continue
        if (!out.endsWith(' ')) out += ' '
        continue
      }
      out += rep[i]
    }
    return out.trim()
  }
  reg('corpus-punct', '中文标点规范',
    '把紧邻汉字的半角标点 , . ? ! : ; ( ) 转为中文全角标点，并把三个以上连续英文句点合并为「……」；数字间的 3.14、1,000、12:30 与纯英文标点不受影响，转换后标点两侧多余空格一并清理。',
    '今天天气不错,我们去公园(北门)集合吧!票价 12.5 元,共 1,000 人.\nHello, world! (test)\n你好 , 世界 !',
    s => {
      const out = req(s).split('\n').map(normalizePunctLine).join('\n').replace(/^\n+|\n+$/g, '')
      return out.trim() ? out : '（规范化后没有剩余内容）'
    })

  // ---- 8. 中英混排空格 ----
  reg('corpus-cjk-space', '中英混排空格',
    '规范中英文混排：在汉字与 ASCII 英文字母、数字之间补一个半角空格，删除汉字之间以及全角标点两侧的空格，连续空白合并为一个；逐行处理，空行删除。',
    '使用Python3处理100条数据，效果很好! 我们 今天 学习 GPT-4o 模型。\n价格 是 １００ 元 ， 请 查收。',
    s => {
      const out = []
      for (const rawLine of req(s).split('\n')) {
        const a = Array.from(rawLine.replace(/[\s\u3000]+/g, ' ').trim())
        let line = '', prev = ''
        for (let i = 0; i < a.length; i++) {
          const ch = a[i]
          if (ch === ' ') {
            let j = i + 1
            while (j < a.length && a[j] === ' ') j++
            const next = j < a.length ? a[j] : ''
            i = j - 1
            if (!prev || !next) continue
            if (isHanCh(prev) && isHanCh(next)) continue
            if (FW_PUNCT.has(prev) || FW_PUNCT.has(next)) continue
            if (prev !== ' ') { line += ' '; prev = ' ' }
            continue
          }
          if (prev && prev !== ' ' && ((isHanCh(prev) && isAsciiAlnum(ch)) || (isAsciiAlnum(prev) && isHanCh(ch)))) {
            line += ' '; prev = ' '
          }
          line += ch; prev = ch
        }
        line = line.trim()
        if (line) out.push(line)
      }
      return out.join('\n') || '（规范化后没有剩余内容）'
    })

  // ---- 9. 繁转简 ----
  const T2S_RAW = `
萬万 與与 醜丑 專专 業业 叢丛 東东 絲丝 丟丢 兩两 嚴严 喪丧 個个 豐丰 臨临 為为 麗丽 舉举 麼么 麽么 義义 烏乌 樂乐 喬乔 習习 鄉乡 書书 買买 亂乱 爭争 於于 虧亏 雲云 亞亚 產产 畝亩 親亲 億亿 僅仅 從从 侖仑 倉仓 儀仪 們们 價价 眾众 優优 夥伙 會会 傘伞 偉伟 傳传 傷伤 倫伦 偽伪 體体 餘余 傭佣 僉佥 俠侠 侶侣 僥侥 偵侦 側侧 僑侨 儈侩 儂侬 儔俦 儼俨 倆俩 儷俪 儉俭 債债 傾倾 僂偻 僨偾 償偿 儻傥 儐傧 儲储 兒儿 兌兑 黨党 蘭兰 關关 興兴 茲兹 養养 獸兽 內内 岡冈 冊册 寫写 軍军 農农 馮冯 衝冲 沖冲 決决 況况 凍冻 淨净 涼凉 減减 湊凑 凜凛 幾几 鳳凤 憑凭 凱凯 擊击 鑿凿 芻刍 劃划 劉刘 則则 剛刚 創创 刪删 別别 劊刽 劌刿 剴剀 劑剂 剮剐 劍剑 剝剥 劇剧 勸劝 辦办 務务 勱劢 動动 勵励 勁劲 勞劳 勢势 勳勋 勻匀 匭匦 匯汇 匱匮 區区 醫医 華华 協协 單单 賣卖 盧卢 鹵卤 臥卧 衛卫 卻却 廠厂 廳厅 歷历 曆历 厲厉 壓压 厭厌 厙厍 廁厕 廂厢 厴厣 廈厦 廚厨 廄厩 廝厮 縣县 參参 雙双 發发 變变 敘叙 疊叠 葉叶 號号 嘆叹 歎叹 嘰叽 籲吁 後后 嚇吓 呂吕 嗎吗 噸吨 聽听 啟启 吳吴 嘸呒 囈呓 嘔呕 嚦呖 唄呗 員员 咼呙 嗆呛 嗚呜 詠咏 嚨咙 嚀咛 響响 啞哑 噠哒 嘮唠 嗩唢 喚唤 嘩哗 喲哟 嘖啧 嗇啬 囀啭 齧啮 囉啰 嘽啴 嘯啸 噴喷 嘍喽 嚳喾 囁嗫 噯嗳 噓嘘 嚶嘤 囑嘱 嚕噜 囂嚣 團团 園园 圍围 圖图 圓圆 國国 聖圣
壙圹 場场 壞坏 塊块 堅坚 壇坛 壩坝 塢坞 墳坟 墜坠 壟垄 壚垆 壘垒 墾垦 堊垩 墊垫 埡垭 壋垱 壎埙 殼壳 壺壶 壼壸 壽寿 夠够 夢梦 夾夹 奐奂 奧奥 奩奁 奪夺 獎奖 奮奋 妝妆 婦妇 媽妈 嫵妩 嫗妪 媯妫 姍姗 薑姜 婁娄 婭娅 嬈娆 嬌娇 孌娈 娛娱 媧娲 嫻娴 嫿婳 嬰婴 嬋婵 嬸婶 媼媪 嬙嫱 嬡嫒 嬪嫔 嬤嬷 孫孙 學学 孿孪 寧宁 寶宝 實实 寵宠 審审 憲宪 宮宫 寬宽 賓宾 寢寝 對对 尋寻 導导 將将 爾尔 塵尘 嘗尝 堯尧 尷尴 屍尸 盡尽 儘尽 層层 屜屉 屆届 屬属 屢屡 嶼屿 歲岁 豈岂 嶇岖 崗岗 峴岘 嵐岚 島岛 嶺岭 嶽岳 巋岿 嶧峄 峽峡 嶢峣 嶠峤 崢峥 巒峦 嶗崂 嶸嵘 巔巅 鞏巩
幣币 帥帅 師师 幃帏 帳帐 幀帧 帶带 幫帮 幗帼 幘帻 幟帜 幹干 廣广 莊庄 慶庆 廬庐 廡庑 庫库 應应 廟庙 龐庞 廢废 廩廪 開开 異异 棄弃 張张 彌弥 彎弯 彈弹 強强 歸归 當当 彥彦 徹彻 徑径 徠徕 禦御 憶忆 懺忏 憂忧 愾忾 懷怀 態态 慫怂 憮怃 慪怄 悵怅 愴怆 憐怜 總总 懟怼 懌怿 戀恋 懇恳 惡恶 慟恸 懨恹 愷恺 惻恻 惱恼 惲恽 悅悦 慳悭 懸悬 憫悯 驚惊 懼惧 慘惨 懲惩 憊惫 愜惬 慚惭 憚惮 慣惯 慍愠 憤愤 憒愦 願愿 懾慑 懣懑 懶懒 懍懔 戇戆 戔戋 戲戏 戧戗 戰战 慮虑
撲扑 執执 擴扩 捫扪 掃扫 揚扬 擾扰 撫抚 拋抛 摶抟 摳抠 掄抡 搶抢 護护 報报 擔担 擬拟 攏拢 揀拣 擁拥 攔拦 擰拧 撥拨 擇择 掛挂 摯挚 攣挛 撾挝 撻挞 挾挟 撓挠 擋挡 撟挢 掙挣 擠挤 揮挥 撈捞 損损 撿捡 換换 搗捣 據据 擄掳 摑掴 擲掷 撣掸 摻掺 摜掼 攬揽 撳揿 攙搀 擱搁 摟搂 攪搅 攜携 攝摄 擺摆 搖摇 擯摈 攤摊 攖撄 撐撑 攆撵 擷撷 擼撸 攛撺 擻擞 攢攒 敵敌 斂敛 數数 齋斋 斕斓 鬥斗 斬斩 斷断 無无 舊旧 時时 曠旷 暘旸 曇昙 晝昼 顯显 晉晋 曬晒 曉晓 曄晔 暈晕 暉晖 暫暂 曖暧
術术 樸朴 機机 殺杀 雜杂 權权 條条 來来 楊杨 傑杰 極极 構构 樅枞 樞枢 棗枣 櫪枥 梘枧 棖枨 槍枪 楓枫 梟枭 櫃柜 檸柠 檉柽 梔栀 柵栅 標标 棧栈 櫛栉 櫳栊 棟栋 櫨栌 櫟栎 欄栏 樹树 棲栖 樣样 欒栾 椏桠 橈桡 楨桢 檔档 榿桤 橋桥 樺桦 檜桧 槳桨 樁桩 檢检 欞棂 槨椁 櫝椟 槧椠 槓杠 樓楼 欖榄 櫬榇 櫚榈 櫸榉 檻槛 檳槟 櫧槠 橫横 檣樯 櫻樱 櫫橥 櫥橱 櫓橹 櫞橼 檁檩 歡欢 歐欧 殲歼 歿殁 殤殇 殘残 殞殒 殮殓 殫殚 殯殡 毆殴 毀毁 畢毕 斃毙 氈毡 氣气 氫氢 氬氩
漢汉 湯汤 溝沟 沒没 瀝沥 淪沦 滄沧 滬沪 濘泞 淚泪 灃沣 瀧泷 瀘泸 濼泺 瀉泻 潑泼 澤泽 涇泾 潔洁 灑洒 窪洼 浹浃 淺浅 漿浆 澆浇 濁浊 測测 澮浍 濟济 瀏浏 渾浑 滸浒 濃浓 潯浔 濤涛 澇涝 淶涞 漣涟 濕湿 溼湿 溈沩 濱滨 漬渍 漲涨 澀涩 瀅滢 灄滠 滿满 濾滤 濫滥 灤滦 灘滩 瀟潇 瀲潋 濰潍 潛潜 瀾澜 瀨濑 灝灏 灣湾
爍烁 爐炉 熾炽 煉炼 熗炝 燭烛 煙烟 煩烦 燒烧 燴烩 燙烫 燼烬 熱热 煥焕 燁烨 燾焘 燈灯 燉炖 燦灿 烴烃 燜焖 煒炜 熒荧 營营 爛烂 愛爱 爺爷 牘牍 牽牵 犧牺 犢犊 狀状 獷犷 獁犸 猶犹 狽狈 獰狞 獨独 狹狭 獅狮 獪狯 猙狰 獄狱 猻狲
瑪玛 瑋玮 環环 現现 璽玺 瓏珑 璫珰 璉琏 瑣琐 瓊琼 瑤瑶 瓔璎 瓚瓒 甕瓮 電电 霧雾 霽霁 靂雳 靄霭 靚靓 靜静 靨靥 靈灵
頁页 頂顶 頃顷 項项 順顺 須须 頑顽 顧顾 頓顿 頎颀 頒颁 頌颂 頡颉 頜颌 潁颍 顆颗 題题 額额 顎颚 顏颜 顓颛 顛颠 類类 顢颟 顥颢 顫颤 顰颦 顱颅 顴颧
風风 颯飒 颱台 颳刮 颶飓 颼飕 飄飘 飆飙 飛飞 饑饥 飢饥 飯饭 飲饮 飭饬 飼饲 飽饱 飾饰 餃饺 餅饼 餌饵 饒饶 餡馅 餓饿 餚肴 餛馄 饋馈 饞馋 饅馒 饃馍 饈馐 饉馑 饊馓 饌馔 饗飨 館馆
馬马 馭驭 馱驮 馳驰 馴驯 駁驳 駐驻 駒驹 駕驾 駙驸 駛驶 駝驼 駟驷 罵骂 駢骈 駭骇 駱骆 駿骏 騁骋 驗验 騎骑 騙骗 騷骚 驅驱 驃骠 驄骢 驕骄 驛驿 驟骤 驢驴 驥骥 驪骊 骯肮 髏髅 髒脏 鬆松 鬍胡 鬚须 鬢鬓
魷鱿 魯鲁 鮑鲍 鮮鲜 鯉鲤 鯊鲨 鯨鲸 鯽鲫 鰓鳃 鰭鳍 鰥鳏 鰱鲢 鰲鳌 鰳鳓 鰷鲦 鰹鲣 鰻鳗 鰾鳔 鱈鳕 鱉鳖 鱒鳟 鱔鳝 鱘鲟 鱗鳞 鱖鳜 鱷鳄 鱸鲈 魚鱼 漁渔
鳥鸟 鳩鸠 雞鸡 鳴鸣 鴨鸭 鵝鹅 鵑鹃 鵠鹄 鵬鹏 鶴鹤 鷹鹰 鸚鹦 鸞鸾 鹹咸 鹼碱 鹽盐 麥麦 麩麸 黃黄 黴霉 點点 黷黩 黽黾 黿鼋 鼴鼹 齊齐 齏齑
齒齿 齔龀 齙龅 齜龇 齟龃 齠龆 齣出 齦龈 齪龊 齬龉 齲龋 齶腭 齷龌 龍龙 龔龚 龕龛 龜龟
訂订 訃讣 計计 訊讯 訌讧 討讨 訐讦 訓训 訕讪 訖讫 託托 記记 訛讹 訝讶 訟讼 訣诀 訥讷 設设 許许 訴诉 訶诃 診诊 註注 証证 詁诂 詆诋 詎讵 詐诈 評评 詛诅 詞词 詡诩 詢询 詣诣 試试 詩诗 詫诧 詬诟 詭诡 詮诠 詰诘 話话 該该 詳详 詼诙 詿诖 誄诔 誅诛 誆诓 誇夸 誌志 認认 誑诳 誒诶 誕诞 誘诱 誚诮 語语 誠诚 誡诫 誣诬 誤误 誥诰 誦诵 誨诲 說说 誰谁 課课 誶谇 誹诽 誼谊 調调 諂谄 諄谆 談谈 諉诿 請请 諍诤 諏诹 諑诼 諒谅 論论 諗谂 諛谀 諜谍 諝谞 諞谝 諢诨 諤谔 諦谛 諧谐 諫谏 諭谕 諮咨 諱讳 諳谙 諷讽 諸诸 諺谚 諼谖 諾诺 謀谋 謁谒 謂谓 謄誊 謅诌 謊谎 謎谜 謐谧 謔谑 謖谡 謗谤 謙谦 謚谥 講讲 謝谢 謠谣 謨谟 謫谪 謬谬 謳讴 謹谨 謾谩 譎谲 譏讥 譖谮 識识 譙谯 譚谭 譜谱 譫谵 譯译 譴谴 譽誉 譾谫 讀读 讎雠 讒谗 讓让 讕谰 讖谶 讚赞 讜谠 讞谳
貝贝 貞贞 負负 財财 貢贡 貧贫 貨货 販贩 貪贪 貫贯 責责 貯贮 貳贰 貴贵 貶贬 貸贷 費费 貼贴 貽贻 貿贸 賀贺 賁贲 賂赂 賃赁 賄贿 資资 賈贾 賊贼 賑赈 賒赊 賦赋 賬账 賭赌 贖赎 賞赏 賜赐 質质 賠赔 賴赖 賺赚 購购 賽赛 贅赘 贈赠 贊赞 贍赡 贏赢 贓赃 贛赣
趙赵 趕赶 趨趋 跡迹 踐践 躍跃 蹤踪 躊踌 躡蹑 躪躏 躋跻 躑踯 躥蹿 躉趸 蹺跷 蹌跄 蹣蹒
車车 軋轧 軌轨 軒轩 軟软 軸轴 較较 載载 輔辅 輕轻 輛辆 輝辉 輩辈 輪轮 輯辑 輸输 輻辐 輿舆 轄辖 轅辕 轉转 轍辙 轎轿 轟轰 轂毂 轆辘 轔辚 轡辔 轢轹 轤轳
辭辞 辯辩 辮辫 邊边 遼辽 達达 遷迁 過过 邁迈 運运 還还 進进 遠远 違违 連连 遲迟 適适 選选 遜逊 遞递 邏逻 遺遗 遙遥 這这 鄧邓 鄒邹 鄭郑 鄰邻 郵邮 鄺邝 鄔邬 鄖郧 鄲郸 鄴邺 酈郦
門门 閂闩 閃闪 閉闭 問问 闖闯 閏闰 閑闲 閒闲 間间 閔闵 閘闸 閡阂 閣阁 閥阀 閨闺 閩闽 閭闾 閱阅 閹阉 閻阎 閼阏 閽阍 閾阈 闊阔 闌阑 闐阗 闋阕 闔阖 闕阙 闞阚 闢辟 闡阐
見见 觀观 規规 視视 覽览 覺觉 覓觅 覘觇 覡觋 覦觎 覬觊 覯觏 覲觐 覷觑 觸触 觴觞
針针 釘钉 釗钊 釣钓 鈣钙 鈍钝 鈔钞 鈉钠 鈞钧 鈕钮 鉗钳 鈷钴 鉢钵 鉑铂 鉤钩 鉛铅 銀银 銑铣 銓铨 銖铢 銘铭 銜衔 銷销 鎖锁 鋁铝 鋤锄 鋪铺 鋰锂 鋸锯 鋼钢 錄录 錐锥 錘锤 錚铮 錠锭 錢钱 錦锦 錫锡 錮锢 錯错 錳锰 錶表 鍋锅 鍍镀 鍥锲 鍬锹 鍛锻 鍵键 鍾钟 鎂镁 鎊镑 鎢钨 鎧铠 鎬镐 鎳镍 鎮镇 鎰镒 鎵镓 鎸镌 鏑镝 鏗铿 鏟铲 鏡镜 鏢镖 鏤镂 鏽锈 鐘钟 鐵铁 鐸铎 鐲镯 鑄铸 鑊镬 鑑鉴 鑒鉴 鑠铄 鑰钥 鑲镶 鑷镊 鑼锣 鑽钻 鑾銮
長长 韋韦 韌韧 韓韩 韻韵 係系 繫系 準准 範范 佔占 併并 並并 佈布 傢家 兇凶 嚮向 牆墙 墻墙 剷铲 佇伫 臺台 檯台 隻只 髮发 裡里 裏里 麵面 徵征 癒愈 祕秘 洩泄 峯峰
經经 給给 級级 綠绿 紅红 網网 絡络 線线 結结 組组 織织 練练 證证 積积 溫温 貓猫 豬猪 種种 鏈链 盤盘 統统 雖虽 終终 蘇苏 蘋苹 藝艺 節节 藥药 蔥葱 蔣蒋 藍蓝 蘿萝 蘆芦 蕭萧 薦荐 薩萨 蕪芜 葦苇 葷荤 蘊蕴 蔭荫 莖茎 蕎荞 螞蚂 螢萤 簡简 腦脑 頭头 鬧闹 鬱郁 慾欲 捲卷 紮扎 闆板 昇升
處处 難难 離离 禮礼 禍祸 禱祷 祿禄 禪禅 勝胜 腳脚 臉脸 脫脱 腸肠 膚肤 腫肿 脹胀 膽胆 臟脏 臘腊 臍脐 膠胶 膩腻 騰腾 脈脉 腎肾 蹟迹 療疗 瘋疯 癱瘫 瘓痪 瘡疮 瘍疡 瘧疟 預预 領领 頸颈 頻频 頰颊 頹颓 頗颇 頤颐 碩硕 隊队 陣阵 陰阴 陳陈 陸陆 陽阳 階阶 隕陨 際际 隨随 險险 隱隐 隸隶 陝陕 獲获 穫获 獵猎 獻献 聲声 聞闻 聯联 聰聪 聾聋 聳耸 職职 聶聂 恥耻 約约 純纯 紙纸 紀纪 納纳 紛纷 細细 紹绍 絕绝 綜综 維维 綱纲 緊紧 緒绪 締缔 編编 緩缓 緯纬 緻致 縫缝 縮缩 縱纵 績绩 繃绷 繕缮 繚缭 繞绕 繩绳 繪绘 繭茧 繳缴 繼继 續续 纏缠 纓缨 纖纤 纜缆 緣缘 緝缉 絹绢 綢绸 緞缎 繹绎 綿绵 紡纺 綁绑 糾纠 緬缅 縛缚 繡绣 榮荣 樑梁 欽钦 捨舍 採采 稱称 穩稳 稅税 穎颖 穀谷 穢秽 禿秃 筆笔 籌筹 簽签 籤签 築筑 篤笃 籃篮 籠笼 籬篱 筍笋 篩筛 簾帘 簫箫 蓋盖 蒼苍 蓮莲 蔔卜 薈荟 薊蓟 蟲虫 蝦虾 蝸蜗 蠟蜡 蠱蛊 蠶蚕 蠻蛮 蟬蝉 蟄蛰 蠍蝎 蠣蛎 蟈蝈 螻蝼 蟶蛏 螄蛳 蟯蛲 蟎螨 蠐蛴 蠑蝾 蠔蚝 補补 襯衬 襪袜 襖袄 襲袭 褲裤 襠裆 襤褴 畫画 暢畅 災灾 復复 複复 製制 確确 碼码 礎础 窮穷 戶户 姪侄 軀躯 遊游 週周 輾辗 鈴铃 銅铜 鋒锋 鋅锌 銳锐 鉀钾 鈾铀 鋇钡 銹锈 銨铵 銬铐 釵钗 釧钏 釷钍 釹钕 鏘锵 鏜镗 鮭鲑 鯛鲷 鯖鲭 鮪鲔 鯰鲶 鴉鸦 鴿鸽 鵲鹊 鷗鸥 鷺鹭 鵡鹉 鴛鸳 鴦鸯 鴕鸵
`.trim().split(/\s+/)
  const T2S = new Map()
  for (const pair of T2S_RAW) {
    const p = Array.from(pair)
    if (p.length !== 2 || p[0] === p[1] || T2S.has(p[0])) fail('内置繁简对照表存在错误条目：' + pair)
    T2S.set(p[0], p[1])
  }
  reg('corpus-t2s', '繁转简',
    '按内置常用字对照表（' + T2S.size + ' 个繁体字）把繁体中文转为简体中文，覆盖绝大多数高频繁体字；一简对多繁的字（如 後/后、髮/发）逐个转回，不做词语辨析，表外字与多音字（如「著」）原样保留，需人工复核。',
    '我們在後臺討論繁體字與簡體字的轉換，發現風、雲、龍、電腦、網絡都可以對應；麵條與頭髮的「髮」也能轉換。',
    s => {
      let out = ''
      for (const ch of req(s)) out += T2S.get(ch) || ch
      return out
    })

  // ---- 10. 断行重排 ----
  const REFLOW_END = /(?:[。！？!?…]|\.)[”’」』）】》"']*$/
  reg('corpus-reflow', '断行重排',
    '把被硬换行拆断的语料重排为每行一句：相邻非空行直接拼接（英文单词间补空格，行尾英文断词连字符自动去掉），遇到句末标点 。！？!?… 或英文句点、空行时换行；最多处理 5000 行。',
    '近年来，人工智能\n技术发展迅速。它已\n经应用于多个领域。\n\n这是第二段，\n仍在继续。\nThe quick compu-\ntation works.\nHello\nworld.',
    s => {
      const lines = req(s).split('\n')
      checkLines(lines, MAX_LINES, '输入')
      const out = []
      let buf = '', nonEmpty = 0
      const flush = () => { const t = buf.trim(); if (t) out.push(t); buf = '' }
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line) { flush(); continue }
        nonEmpty++
        buf = joinSoft(buf, line)
        if (REFLOW_END.test(buf)) flush()
      }
      flush()
      if (!nonEmpty) fail('请输入至少一行正文')
      return out.join('\n') || '（没有可重排的内容）'
    })

  // ---- 11. 页码页眉清理 ----
  const PAGE_NO = [
    /^[\s\-—–－·•\[\]()（）]*\d{1,4}[\s\-—–－·•\[\]()（）]*$/,
    /^第\s*\d{1,4}\s*页(?:\s*[,，/／]?\s*(?:共|总)?\s*\d{1,4}\s*页)?$/,
    /^共\s*\d{1,4}\s*页$/,
    /^\d{1,4}\s*[/／]\s*\d{1,4}$/,
    /^(?:page|p\.?)\s*\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i
  ]
  reg('corpus-page-noise', '页码页眉清理',
    '清理 PDF 复制语料：首行写重复阈值 N（2–20 的整数），其后为正文；删除页码行（如 12、- 3 -、第 2 页、2/10、Page 3 of 8）以及在正文中重复出现至少 N 次的短行（不超过 40 字，如页眉页脚）。',
    '2\n机器学习导论\n第一章 统计学习基础\n机器学习导论\n- 1 -\n模型泛化能力是衡量学习算法性能的重要指标。\n第 2 页\n机器学习导论\n2/2\n正则化通过约束参数降低过拟合风险。',
    s => {
      const { head, rest } = header(req(s), true, '请在首行重复阈值后输入至少一行正文')
      if (!/^\d+$/.test(head)) fail('首行请填写重复阈值 N（2–20 的整数）')
      const N = Number(head)
      if (N < 2 || N > 20) fail('重复阈值 N 须为 2 到 20 之间的整数')
      const lines = rest.map(l => l.trim()).filter(Boolean)
      checkLines(lines, MAX_LINES, '正文')
      if (!lines.length) fail('请在首行重复阈值后输入至少一行正文')
      const isPage = l => PAGE_NO.some(re => re.test(l))
      const before = lines.filter(l => !isPage(l))
      const freq = new Map()
      for (const l of before) if (charLen(l) <= 40) freq.set(l, (freq.get(l) || 0) + 1)
      const kept = before.filter(l => charLen(l) > 40 || freq.get(l) < N)
      return kept.join('\n') || '（清理后没有剩余正文）'
    })

  // ---- 12. 中文数字转阿拉伯数字 ----
  const CN_DIGIT = { '零': 0, '〇': 0, '○': 0, '一': 1, '二': 2, '两': 2, '幺': 1, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 }
  const CN_UNIT = { '十': 10, '百': 100, '千': 1000 }
  function parseCnInt (str, err) {
    if (!/[十百千万亿]/.test(str)) {
      let d = ''
      for (const c of Array.from(str)) {
        if (!(c in CN_DIGIT)) err('整数含无法识别的字符「' + c + '」')
        d += String(CN_DIGIT[c])
      }
      return d.replace(/^0+(?=\d)/, '')
    }
    const chars = Array.from(str)
    let total = 0, section = 0, number = 0, hasNum = false, lastUnit = 0, zeroSinceUnit = false
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      if (c in CN_DIGIT) {
        const v = CN_DIGIT[c]
        if (v === 0) {
          if (hasNum) err('「零」不能紧跟在数字之后')
          zeroSinceUnit = true
          continue
        }
        if (hasNum) err('连续出现两个数字，缺少单位')
        number = v; hasNum = true
        continue
      }
      if (c in CN_UNIT) {
        const u = CN_UNIT[c]
        if (!hasNum) {
          if (c === '十' && (lastUnit === 0 || lastUnit === 100 || lastUnit === 1000)) number = 1
          else if ((c === '百' || c === '千') && lastUnit === 0 && section === 0 && total === 0) number = 1
          else err('单位「' + c + '」前缺少数字')
        }
        section += number * u
        if (section >= 10000) err('百、千单位使用有误')
        number = 0; hasNum = false; lastUnit = u; zeroSinceUnit = false
        continue
      }
      if (c === '万' || c === '亿') {
        section += hasNum ? number : 0
        number = 0; hasNum = false
        if (section === 0 && !(c === '亿' && total > 0)) err('单位「' + c + '」前缺少数字')
        if (c === '万') total += section * 10000
        else total = (total + section) * 100000000
        section = 0; lastUnit = c === '万' ? 10000 : 100000000; zeroSinceUnit = false
        continue
      }
      err('整数含无法识别的字符「' + c + '」')
    }
    if (!hasNum && zeroSinceUnit) err('末尾多了一个「零」')
    if (hasNum) {
      if (!zeroSinceUnit && lastUnit >= 10) section += number * (lastUnit / 10)
      else section += number
    }
    const val = total + section
    if (!Number.isFinite(val) || val > 1e15) err('数值超出支持范围（最大 1000 万亿）')
    return String(val)
  }
  function parseCnNumberLine (rawLine, lineNo) {
    const shown = preview(rawLine, 20)
    const err = m => fail('第 ' + lineNo + ' 行不是合法的中文数字（' + m + '）：' + shown)
    let s = rawLine.trim().replace(/[\s\u3000]+/g, '')
    if (!s) err('内容为空')
    if (/[^零〇○一二三四五六七八九两幺十百千万亿点负百分之]/.test(s)) err('含有不支持的字符')
    let neg = false
    if (s.startsWith('负')) { neg = true; s = s.slice(1) }
    let percent = false
    if (s.startsWith('百分之')) { percent = true; s = s.slice(3) }
    if (!s) err('缺少数字')
    if (s.indexOf('负') !== -1 || s.indexOf('百分之') !== -1) err('「负」与「百分之」只能在开头出现一次')
    const parts = s.split('点')
    if (parts.length > 2) err('小数点「点」只能出现一次')
    const intStr = parts[0], decStr = parts[1]
    if (!intStr) err('「点」前缺少整数部分')
    if (parts.length === 2) {
      if (!decStr) err('「点」后缺少小数部分')
      if (!/^[零〇○一二三四五六七八九]+$/.test(decStr)) err('小数部分只能逐位写零至九')
    }
    const intVal = parseCnInt(intStr, err)
    const decVal = parts.length === 2 ? Array.from(decStr).map(c => String(CN_DIGIT[c])).join('') : ''
    const zero = /^0+$/.test(intVal) && (!decVal || /^0+$/.test(decVal))
    let out = intVal + (decVal ? '.' + decVal : '')
    if (percent) out += '%'
    if (neg && !zero) out = '-' + out
    return out
  }
  reg('corpus-cn-num', '中文数字转数',
    '每行一个中文数字，转为阿拉伯数字：支持整数、小数（三点一四→3.14）、万/亿（一万零五→10005）、百分之（百分之十二点五→12.5%）、负号与逐位读法（二〇二四→2024）；「二百五」「一千二」按口语读法输出 250、1200，最多 1000 行。',
    '三百二十一\n一万零五\n二百五\n三点一四\n百分之十二点五\n负二点五\n二〇二四\n负百分之三',
    s => {
      const lines = req(s).split('\n').map(l => l.trim()).filter(Boolean)
      if (!lines.length) fail('请输入至少一个中文数字（每行一个）')
      checkLines(lines, 1000, '数字')
      return lines.map((l, i) => parseCnNumberLine(l, i + 1)).join('\n')
    })

  // ---- 13. 括号注释去除 ----
  const PAREN_PAIRS = { '(': ')', '（': '）', '[': ']', '［': '］', '【': '】', '〔': '〕' }
  function stripParenLine (line) {
    const a = Array.from(line), n = a.length
    const stack = [], intervals = []
    for (let i = 0; i < n; i++) {
      const ch = a[i]
      if (PAREN_PAIRS[ch]) stack.push({ i, close: PAREN_PAIRS[ch] })
      else {
        const top = stack[stack.length - 1]
        if (top && top.close === ch) { stack.pop(); intervals.push([top.i, i]) }
      }
    }
    if (!intervals.length) return line.replace(/[ \t\u3000]{2,}/g, ' ').trim()
    intervals.sort((x, y) => x[0] - y[0])
    const merged = []
    for (const iv of intervals) {
      const last = merged[merged.length - 1]
      if (last && iv[0] <= last[1]) { if (iv[1] > last[1]) last[1] = iv[1] } else merged.push(iv.slice())
    }
    let out = '', pos = 0
    for (const [s0, e0] of merged) { out += a.slice(pos, s0).join(''); pos = e0 + 1 }
    out += a.slice(pos).join('')
    return out.replace(/[ \t\u3000]{2,}/g, ' ').trim()
  }
  reg('corpus-paren-strip', '括号注释去除',
    '删除成对括号及其中的注释内容，支持全角/半角圆括号、方括号与【】、〔〕；嵌套括号一并处理，未闭合的括号原样保留，空行删除。',
    '李白（701—762），字太白。【唐代】诗人，代表作有《静夜思》。\n深度学习（含 Transformer [2017]）改变了自然语言处理（NLP）。\n未闭合的括号（如本行不会删除，但成对的[示例]会删除',
    s => {
      const out = []
      for (const rawLine of req(s).split('\n')) {
        if (!rawLine.trim()) continue
        const t = stripParenLine(rawLine)
        if (t) out.push(t)
      }
      return out.join('\n') || '（去除括号内容后没有剩余文字）'
    })

  // ---- 14. 对话轮次合并 ----
  function glueTurns (a, b) {
    return (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b)) ? a + ' ' + b : a + b
  }
  reg('corpus-dialogue-merge', '对话轮次合并',
    '每行一条「说话人：内容」（中英文冒号均可），合并相邻同一说话人的轮次，内容直接拼接（英文单词间补空格）；空行视为场景分隔，不跨空行合并，最多 2000 行。',
    '小明：你来了。\n小明：我等你好久了。\n小红：抱歉，路上堵车。\n小红：下次我早点出门。\n小明：没关系。\n\n小明：我们开始吧。\n小明：今天先讨论语料清洗。',
    s => {
      const lines = req(s).split('\n')
      checkLines(lines.filter(l => l.trim()), 2000, '对话')
      const out = []
      let cur = null, any = false
      const flush = () => { if (cur) { out.push(cur.speaker + '：' + cur.content); cur = null } }
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim()
        if (!t) {
          flush()
          if (out.length && out[out.length - 1] !== '') out.push('')
          continue
        }
        any = true
        const [speaker, content] = parseDialogueLine(t, i + 1)
        if (cur && cur.speaker === speaker) cur.content = glueTurns(cur.content, content)
        else { flush(); cur = { speaker, content } }
      }
      flush()
      while (out.length && out[out.length - 1] === '') out.pop()
      if (!any) fail('请输入至少一条「说话人：内容」格式的对话')
      return out.join('\n')
    })

  // ======================= 二、语句分析（13 个） =======================

  // ---- 15. 分句 ----
  reg('corpus-sent-split', '分句',
    '把整段文本切分为句子，每行输出一句：按 。！？!?；;… 及换行切分，连续终止符及其后的右引号、右括号跟随前句；英文句点仅在后面是空白或结尾时切分，保留小数（3.14）与常见缩写（Dr.、etc.）；最多 5000 句。',
    '今天天气真好！我们去公园吧。你觉得怎么样？“非常好！”她说。\nDr. Smith paid 3.14 dollars. It works! 最后一句没有标点',
    s => splitSentences(req(s)).join('\n') || '（没有可切分的句子）')

  function analyzeNums (arr) {
    const n = arr.length
    const sorted = arr.slice().sort((a, b) => a - b)
    const sum = arr.reduce((a, b) => a + b, 0)
    const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
    return { n, sum, mean: sum / n, median, min: sorted[0], max: sorted[n - 1] }
  }

  // ---- 16. 句长分布 ----
  reg('corpus-sent-stats', '句长分布',
    '按分句规则统计句长（汉字、字母、数字的个数）：输出句数、总字数、平均/中位/最短/最长句长、最长句（前 30 字），以及 ≤10、11–20、21–30、31–50、>50 字的句数分布。',
    '春天来了。春风轻轻地吹过田野，带来了泥土和青草的气息！你准备好了吗？走吧！',
    s => {
      const sents = splitSentences(req(s))
      if (!sents.length) fail('未找到可分析的句子，请检查输入')
      const lens = sents.map(validCount)
      const st = analyzeNums(lens)
      const buckets = [[0, 10, '≤10 字'], [11, 20, '11–20 字'], [21, 30, '21–30 字'], [31, 50, '31–50 字'], [51, Infinity, '>50 字']]
      const rows = buckets.map(([lo, hi, label]) => {
        const c = lens.filter(x => x >= lo && x <= hi).length
        return '  ' + label + '：' + c + ' 句（' + pct(c, st.n) + '%）'
      })
      let li = 0
      for (let i = 1; i < lens.length; i++) if (lens[i] > lens[li]) li = i
      return [
        '句数：' + st.n,
        '总字数：' + st.sum,
        '平均句长：' + fmt(st.mean, 2) + ' 字',
        '最短句长：' + st.min + ' 字',
        '最长句长：' + st.max + ' 字',
        '中位句长：' + fmt(st.median, 2) + ' 字',
        '句长分布：',
        ...rows,
        '最长句：' + preview(sents[li], 30)
      ].join('\n')
    })

  // ---- 17. 分句节奏 ----
  reg('corpus-clause', '分句节奏',
    '统计句内停顿节奏：以逗号、顿号、分号、冒号（，,、；;：:，数字之间的冒号除外）切分句内分句，输出句数、分句总数、平均每句分句数、平均分句字数、最长分句及各句分句数分布。',
    '春天来了，万物复苏。风轻轻地吹，雨慢慢地下，花悄悄地开！你准备好了吗？',
    s => {
      const sents = splitSentences(req(s))
      const clauseCounts = [], clauseLens = []
      let longest = '', totalChars = 0
      function splitClauses (sent) {
        const a = Array.from(sent), parts = []
        let cur = ''
        for (let i = 0; i < a.length; i++) {
          const ch = a[i]
          const sep = '，,、；;：:'.indexOf(ch) !== -1 && !(isDigitCh(a[i - 1] || '') && isDigitCh(a[i + 1] || ''))
          if (sep) { parts.push(cur); cur = '' } else cur += ch
        }
        parts.push(cur)
        return parts.map(p => p.trim()).filter(p => validCount(p) > 0)
      }
      for (const sent of sents) {
        const cs = splitClauses(sent)
        if (!cs.length) continue
        const lens = cs.map(validCount)
        clauseCounts.push(cs.length)
        for (let i = 0; i < cs.length; i++) {
          clauseLens.push(lens[i]); totalChars += lens[i]
          if (!longest || lens[i] > validCount(longest)) longest = cs[i]
        }
      }
      if (!clauseCounts.length) return '（没有可统计的分句）'
      const totalSent = clauseCounts.length, totalClauses = clauseLens.length
      const buckets = [[1, 1, '1 个'], [2, 2, '2 个'], [3, 3, '3 个'], [4, 4, '4 个'], [5, Infinity, '5 个及以上']]
      const out = [
        '句数：' + totalSent,
        '分句总数：' + totalClauses,
        '平均每句分句数：' + fmt(totalClauses / totalSent, 2),
        '平均分句字数：' + fmt(totalChars / totalClauses, 2) + ' 字',
        '最长分句：' + preview(longest, 30) + '（' + validCount(longest) + ' 字）',
        '每句分句数分布：'
      ]
      for (const [lo, hi, label] of buckets) {
        const c = clauseCounts.filter(x => x >= lo && x <= hi).length
        out.push('  ' + label + '：' + c + ' 句（' + pct(c, totalSent) + '%）')
      }
      return out.join('\n')
    })

  // ---- 18. 句式分类统计 ----
  reg('corpus-sent-type', '句式分类统计',
    '按句末标点给句子分类：以 ？ 结尾为疑问句，！结尾为感叹句，。或；结尾为陈述句，同时含 ？！ 结尾为感叹疑问句，其余为其他句；输出各类句数、占比与平均字数。',
    '春天来了。你准备好了吗？太美了！真的吗？！最后一句没有标点',
    s => {
      const sents = splitSentences(req(s))
      if (!sents.length) fail('未找到可分析的句子，请检查输入')
      const cats = ['陈述句', '疑问句', '感叹句', '感叹疑问句', '其他句']
      const counts = {}, lens = {}
      for (const c of cats) { counts[c] = 0; lens[c] = 0 }
      for (const sent of sents) {
        const t = sent.replace(/[”’」』）】》"']+$/g, '')
        const m = /[。！？!?；;…]+$/.exec(t)
        const tail = m ? m[0] : ''
        const q = /[？?]/.test(tail), e = /[！!]/.test(tail), d = /[。；;]/.test(tail)
        const name = q && e ? '感叹疑问句' : q ? '疑问句' : e ? '感叹句' : d ? '陈述句' : '其他句'
        counts[name]++; lens[name] += validCount(sent)
      }
      const out = ['句子总数：' + sents.length]
      for (const c of cats) {
        out.push(c + '：' + counts[c] + ' 句（' + pct(counts[c], sents.length) + '%），平均句长：' + (counts[c] ? fmt(lens[c] / counts[c], 2) + ' 字' : '—'))
      }
      return out.join('\n')
    })

  // ---- 19. 逻辑连接词统计 ----
  const CONNECTIVES = [
    ['转折', ['但是', '然而', '不过', '可是', '虽然', '尽管', '虽说', '却', '反而', '偏偏', '只是', '倒是']],
    ['因果', ['因为', '所以', '因此', '因而', '由于', '于是', '以致于', '以致', '以至于', '既然', '之所以']],
    ['条件', ['如果', '假如', '假设', '倘若', '若是', '要是', '只要', '只有', '除非', '无论', '不管', '不论', '即使', '哪怕', '否则', '不然']],
    ['递进', ['而且', '并且', '甚至', '况且', '何况', '不仅', '不但', '不光', '尤其', '进而', '尚且']],
    ['并列', ['与此同时', '同时', '一方面', '另一方面', '以及', '另外', '此外']],
    ['举例', ['例如', '比如', '譬如', '诸如', '举个例子', '举例来说']],
    ['顺序', ['首先', '其次', '再次', '最后', '然后', '接着', '随后', '起初', '后来']],
    ['总结', ['总之', '总而言之', '综上所述', '综上', '总的来说', '总体而言', '简而言之', '换句话说']]
  ]
  function scanConnectives (text, words) {
    const sorted = words.slice().sort((a, b) => b.length - a.length)
    const map = new Map()
    let hits = 0
    for (let i = 0; i < text.length;) {
      let matched = ''
      for (const w of sorted) if (text.startsWith(w, i)) { matched = w; break }
      if (matched) { hits++; map.set(matched, (map.get(matched) || 0) + 1); i += matched.length } else i++
    }
    return { hits, list: [...map.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0])) }
  }
  reg('corpus-connectives', '逻辑连接词统计',
    '用内置连接词表统计语料中的逻辑连接词，按转折、因果、条件、递进、并列、举例、顺序、总结八类汇总总命中次数、每百句密度与各类命中词（同类不重叠计数，长词优先）。',
    '春天来了，万物复苏。虽然清晨还有些凉意，但是阳光很温暖。因为大家都很努力，所以项目提前完成了。例如，小明主动整理了资料；此外，他还帮助了新同事。',
    s => {
      const text = req(s)
      const sents = splitSentences(text)
      if (!sents.length) fail('未找到可分析的句子，请检查输入')
      let grand = 0
      const lines = []
      for (const [cat, words] of CONNECTIVES) {
        const r = scanConnectives(text, words)
        grand += r.hits
        lines.push(cat + '：' + r.hits + ' 次（每百句 ' + (r.hits / sents.length * 100).toFixed(1) + ' 次）' + (r.hits ? '：' + r.list.slice(0, 6).map(([w, c]) => w + ' ' + c).join('、') : ''))
      }
      return ['句子数：' + sents.length, '连接词总命中：' + grand + ' 次（每百句 ' + (grand / sents.length * 100).toFixed(1) + ' 次）', ...lines].join('\n')
    })

  // ---- 20. 对话轮次统计 ----
  reg('corpus-dialogue-stats', '对话轮次统计',
    '每行一条「说话人：内容」（中英文冒号均可，空行忽略），统计总轮次、说话人数、每人发言轮数/字数/轮数占比/平均每轮字数以及最长单轮，按发言轮数降序输出；最多 5000 轮。',
    '小明：你来了。\n小明：我等你好久了。\n小红：抱歉，路上堵车。\n小红：下次我早点出门。\n小明：没关系。',
    s => {
      const lines = req(s).split('\n')
      const stats = new Map(), rows = []
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim()
        if (!t) continue
        const [speaker, content] = parseDialogueLine(t, i + 1)
        rows.push([speaker, content, validCount(content)])
        if (rows.length > 5000) fail('对话轮次过多：最多 5000 轮，请分批处理')
      }
      if (!rows.length) fail('请至少输入一条「说话人：内容」格式的对话')
      let longest = rows[0]
      for (const r of rows) if (r[2] > longest[2]) longest = r
      for (const [speaker, , len] of rows) {
        let st = stats.get(speaker)
        if (!st) { st = { turns: 0, chars: 0 }; stats.set(speaker, st) }
        st.turns++; st.chars += len
      }
      const list = [...stats.entries()].sort((a, b) => b[1].turns - a[1].turns || b[1].chars - a[1].chars || cmpStr(a[0], b[0]))
      const out = ['总轮次：' + rows.length, '说话人数：' + stats.size, '最长单轮：' + longest[0] + '（' + longest[2] + ' 字）' + preview(longest[1], 30), '各人发言：']
      for (const [name, st] of list) out.push(name + '：' + st.turns + ' 轮（' + pct(st.turns, rows.length) + '%），' + st.chars + ' 字，平均 ' + fmt(st.chars / st.turns, 2) + ' 字/轮')
      return out.join('\n')
    })

  // ---- 21. 高频重复片段 ----
  reg('corpus-repeat-ngram', '高频重复片段',
    '在每句内部按连续汉字切分，统计出现至少 3 次的 4 字片段，按出现次数从高到低列出前 15 个（附出现句数），用于发现套话、模板或重复表述。',
    '我们要认真学习，认真学习才能进步。认真学习是一种态度。大家都要认真学习。',
    s => {
      const sents = splitSentences(req(s))
      const total = new Map(), sentHit = new Map()
      for (const sent of sents) {
        const seen = new Set()
        for (const run of hanRuns(sent)) {
          if (run.length < 4) continue
          for (let i = 0; i + 4 <= run.length; i++) {
            const k = run.slice(i, i + 4).join('')
            total.set(k, (total.get(k) || 0) + 1)
            seen.add(k)
          }
        }
        for (const k of seen) sentHit.set(k, (sentHit.get(k) || 0) + 1)
      }
      const hits = [...total.entries()].filter(([, c]) => c >= 3)
        .sort((a, b) => b[1] - a[1] || sentHit.get(b[0]) - sentHit.get(a[0]) || cmpStr(a[0], b[0]))
      if (!hits.length) return '（未发现出现至少 3 次的 4 字重复片段）'
      const out = ['出现至少 3 次的 4 字片段：共 ' + hits.length + ' 个' + (hits.length > 15 ? '（按次数列出前 15 个）' : '')]
      hits.slice(0, 15).forEach(([k, c], i) => out.push((i + 1) + '. ' + k + '\t' + c + ' 次\t' + sentHit.get(k) + ' 句'))
      return out.join('\n')
    })

  // ---- 22. 引语抽取 ----
  reg('corpus-quotes', '引语抽取',
    '抽取文本中成对中文引号里的内容（支持 “…”、「…」、『…』、‘…’），按出现顺序排列并去重，每行一条；未成对的引号忽略，找不到时提示未找到；最多 1000 条。',
    '他笑着说：“今天的天气真好！”我点点头：“是啊，适合出去走走。”\n她引用了一句诗：“春风又绿江南岸。”又说：“今天的天气真好！”\n「这也是引语。」',
    s => {
      const text = req(s)
      const patterns = [/“([^“”]*)”/g, /「([^「」]*)」/g, /『([^『』]*)』/g, /‘([^‘’]*)’/g]
      const found = []
      for (const re of patterns) {
        let m
        while ((m = re.exec(text)) !== null) {
          const content = m[1].replace(/\s+/g, ' ').trim()
          if (content) found.push([m.index, content])
          if (m[0].length === 0) re.lastIndex++
        }
      }
      found.sort((a, b) => a[0] - b[0])
      const seen = new Set(), out = []
      for (const [, q] of found) {
        if (seen.has(q)) continue
        seen.add(q); out.push(q)
        if (out.length > 1000) fail('引语过多：最多 1000 条，请缩短输入')
      }
      return out.join('\n') || '（未找到成对的引语）'
    })

  // ---- 23. 段落结构统计 ----
  reg('corpus-para-stats', '段落结构统计',
    '以空行分段（连续空行视为一个分隔），统计段落数、句子总数、总字数、段均句数/字数、独句段占比、最长段与最短段，并逐段列出句数与字数；最多 1000 段。',
    '春天来了。万物复苏。\n\n风轻轻地吹，雨慢慢地下。花悄悄地开了！小鸟在枝头唱歌。\n\n你准备好了吗？',
    s => {
      const text = req(s)
      const paragraphs = []
      let cur = []
      for (const rawLine of text.split('\n')) {
        if (rawLine.trim()) cur.push(rawLine.trim())
        else if (cur.length) { paragraphs.push(cur); cur = [] }
      }
      if (cur.length) paragraphs.push(cur)
      if (!paragraphs.length) fail('未找到可分析的段落')
      if (paragraphs.length > 1000) fail('段落过多：最多 1000 段，请分批处理')
      const rows = paragraphs.map(lines => {
        const merged = lines.reduce((acc, l) => joinSoft(acc, l), '')
        return { sents: splitSentences(merged).length, chars: validCount(merged) }
      })
      const totalSent = rows.reduce((a, r) => a + r.sents, 0)
      const totalChars = rows.reduce((a, r) => a + r.chars, 0)
      let li = 0, si = 0
      for (let i = 1; i < rows.length; i++) {
        if (rows[i].chars > rows[li].chars) li = i
        if (rows[i].chars < rows[si].chars) si = i
      }
      const single = rows.filter(r => r.sents === 1).length
      const out = [
        '段落数：' + rows.length,
        '句子总数：' + totalSent,
        '总字数：' + totalChars,
        '段均句数：' + fmt(totalSent / rows.length, 2),
        '段均字数：' + fmt(totalChars / rows.length, 2),
        '独句段：' + single + ' 段（' + pct(single, rows.length) + '%）',
        '最长段：第 ' + (li + 1) + ' 段（' + rows[li].sents + ' 句，' + rows[li].chars + ' 字）',
        '最短段：第 ' + (si + 1) + ' 段（' + rows[si].sents + ' 句，' + rows[si].chars + ' 字）',
        '逐段明细：'
      ]
      rows.forEach((r, i) => out.push('  第 ' + (i + 1) + ' 段：' + r.sents + ' 句，' + r.chars + ' 字'))
      return out.join('\n')
    })

  // ---- 24. 词性标注统计 ----
  reg('corpus-pos-stats', '词性标注统计',
    '输入已分词的词性标注语料（词/词性，以空格或换行分隔，如「我们/r 热爱/v 中文/n」），统计总词次、词种数、各词性次数与占比，以及每个词性的高频词前 3 个；最多 20000 个标注词。',
    '我们/r 热爱/v 中文/n 语料/n 清洗/v 与/c 对齐/v 技术/n 。/w\n我们/r 的/u 模型/n 很/d 准确/a 语料/n 语料/n',
    s => {
      const tokens = req(s).split(/\s+/).filter(Boolean)
      if (!tokens.length) fail('请输入已标注词性的语料（词/词性，词之间用空格或换行分隔）')
      checkTokens(tokens, 20000, '标注词')
      const tagCount = new Map(), byTag = new Map(), uniq = new Set()
      tokens.forEach((tok, i) => {
        const m = /^(.*)[\/／]([^\/／]+)$/.exec(tok)
        if (!m) fail('第 ' + (i + 1) + ' 个词「' + preview(tok, 20) + '」缺少词性标注（应为 词/词性，如 我们/r）')
        const word = m[1], tag = m[2]
        if (!word) fail('第 ' + (i + 1) + ' 个标注「' + preview(tok, 20) + '」缺少词本身')
        if (charLen(word) > 50) fail('第 ' + (i + 1) + ' 个词超过 50 字，请检查输入')
        if (!/^[A-Za-z][A-Za-z0-9]{0,7}$/.test(tag)) fail('第 ' + (i + 1) + ' 个标注「' + preview(tok, 20) + '」的词性格式有误（应为 1–8 位字母或数字，且以字母开头）')
        uniq.add(word)
        tagCount.set(tag, (tagCount.get(tag) || 0) + 1)
        let wm = byTag.get(tag)
        if (!wm) { wm = new Map(); byTag.set(tag, wm) }
        wm.set(word, (wm.get(word) || 0) + 1)
      })
      const tags = [...tagCount.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const out = ['总词次：' + tokens.length + '，词种数：' + uniq.size, '词性分布（' + tags.length + ' 种）：']
      for (const [tag, c] of tags) {
        const words = [...byTag.get(tag).entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0])).slice(0, 3)
          .map(([w, n]) => w + (n > 1 ? '(' + n + ')' : ''))
        out.push('  ' + tag + '：' + c + ' 次（' + pct(c, tokens.length) + '%），高频词：' + words.join('、'))
      }
      return out.join('\n')
    })

  // ---- 25. 句末语气词统计 ----
  const PARTICLES = ['罢了', '而已', '吗', '呢', '吧', '啊', '呀', '嘛', '啦', '哦', '哈', '呗', '么']
  reg('corpus-particle', '句末语气词统计',
    '统计落在句末（句末标点或右引号之前）的常见语气词：吗、呢、吧、啊、呀、嘛、啦、哦、哈、呗、么、罢了、而已；输出合计次数、每百句密度及各语气词次数、占句数比例与首个例句（按字面结尾判断，不区分词性）。',
    '你准备好了吗？我早就准备好了。那就出发吧！你呢？这件事真是让人感慨啊！走吧。',
    s => {
      const sents = splitSentences(req(s))
      if (!sents.length) fail('未找到可分析的句子，请检查输入')
      const cnt = new Map(PARTICLES.map(p => [p, 0])), ex = new Map()
      for (const sent of sents) {
        let t = sent, changed = true
        while (changed) {
          const prev = t
          t = t.replace(/[。！？!?；;…]+$/g, '').replace(/[”’」』）】》"']+$/g, '')
          changed = t !== prev
        }
        t = t.trim()
        for (const p of PARTICLES) {
          if (t.endsWith(p)) {
            cnt.set(p, cnt.get(p) + 1)
            if (!ex.has(p)) ex.set(p, sent)
            break
          }
        }
      }
      const hits = PARTICLES.map(p => [p, cnt.get(p)]).filter(x => x[1] > 0)
        .sort((a, b) => b[1] - a[1] || PARTICLES.indexOf(a[0]) - PARTICLES.indexOf(b[0]))
      const total = hits.reduce((a, x) => a + x[1], 0)
      const out = ['句子数：' + sents.length, '句末语气词合计：' + total + ' 次（每百句 ' + (total / sents.length * 100).toFixed(1) + ' 次）']
      if (!hits.length) out.push('（未发现句末语气词）')
      else for (const [p, c] of hits) out.push(p + '：' + c + ' 次（占句子 ' + pct(c, sents.length) + '%），例：' + preview(ex.get(p), 30))
      return out.join('\n')
    })

  // ---- 26. 情感词粗筛 ----
  const POS_WORDS = ['优秀', '满意', '喜欢', '开心', '快乐', '幸福', '美好', '精彩', '成功', '顺利', '方便', '舒适', '温暖', '友好', '热情', '专业', '可靠', '出色', '完美', '惊喜', '推荐', '值得', '高效', '清晰', '贴心', '放心', '进步', '优势', '好评', '感谢', '称赞', '赞扬', '愉快', '轻松', '稳定', '安全', '干净', '整洁', '及时', '准确', '丰富', '有趣', '可爱', '漂亮', '美丽', '健康', '和谐', '支持', '认可', '信任', '鼓舞', '振奋']
  const NEG_WORDS = ['糟糕', '失望', '愤怒', '讨厌', '难过', '悲伤', '痛苦', '失败', '麻烦', '差劲', '垃圾', '欺骗', '虚假', '恶劣', '混乱', '危险', '担心', '焦虑', '遗憾', '抱怨', '投诉', '后悔', '无聊', '冷漠', '敷衍', '错误', '缺点', '不足', '差评', '气愤', '无奈', '沮丧', '绝望', '恐惧', '害怕', '烦躁', '郁闷', '委屈', '粗鲁', '傲慢', '懒惰', '拖延', '浪费', '损坏', '故障', '漏洞', '风险', '损失', '亏损', '污染', '拥堵', '嘈杂', '肮脏', '破旧', '落后', '困难', '严重']
  function wordHits (text, words) {
    const list = []
    let total = 0
    for (const w of words) {
      let c = 0, pos = 0
      while ((pos = text.indexOf(w, pos)) !== -1) { c++; pos += w.length }
      if (c) { list.push([w, c]); total += c }
    }
    list.sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
    return { total, list }
  }
  reg('corpus-sentiment', '情感词粗筛',
    '用内置正面词表（' + POS_WORDS.length + ' 词）与负面词表（' + NEG_WORDS.length + ' 词）做情感倾向粗筛：统计正负面词命中次数，输出倾向（正面/负面/中性）、得分（正−负）与命中词；仅作粗略筛查，不处理否定与反讽。',
    '这家小店的面条很好吃，汤头温暖，老板也很热情，我非常喜欢，推荐大家来尝尝。\n不过排队太久，等得有点失望。',
    s => {
      const text = req(s)
      const sents = splitSentences(text)
      const pos = wordHits(text, POS_WORDS), neg = wordHits(text, NEG_WORDS)
      const score = pos.total - neg.total
      const label = score > 0 ? '正面' : score < 0 ? '负面' : '中性'
      const show = x => x.total ? x.total + ' 次 —— ' + x.list.map(([w, c]) => w + ' ' + c).join('、') : '0 次'
      return [
        '句子数：' + sents.length,
        '情感倾向：' + label + '（得分 ' + (score > 0 ? '+' : '') + score + '）',
        '正面词命中：' + show(pos),
        '负面词命中：' + show(neg)
      ].join('\n')
    })

  // ---- 27. 标点使用统计 ----
  const PUNCT_GROUPS = [
    ['逗号', '，,'], ['句号', '。.'], ['顿号', '、'], ['分号', '；;'], ['冒号', '：:'], ['问号', '？?'],
    ['感叹号', '！!'], ['省略号', '…'], ['破折号', '—'], ['圆括号', '（）()'], ['书名号', '《》'],
    ['引号', '“”‘’「」『』"\'']
  ]
  const PUNCT_INDEX = new Map()
  PUNCT_GROUPS.forEach(([, chars], i) => { for (const ch of Array.from(chars)) if (!PUNCT_INDEX.has(ch)) PUNCT_INDEX.set(ch, i) })
  reg('corpus-punct-stats', '标点使用统计',
    '统计常用标点的出现次数、每百字密度与占全部标点的比例（按字符计数，……计 2 个、——计 2 个、英文半角标点并入同类）；输出有效字数、标点总数与密度，并按次数从高到低列出各类标点。',
    '春天来了，万物复苏。风轻轻地吹，雨慢慢地下；花悄悄地开了！你准备好了吗？——走吧……',
    s => {
      const text = req(s)
      const counts = PUNCT_GROUPS.map(() => 0)
      for (const ch of text) { const idx = PUNCT_INDEX.get(ch); if (idx !== undefined) counts[idx]++ }
      const total = counts.reduce((a, b) => a + b, 0), vc = validCount(text)
      const per100 = c => vc ? (c / vc * 100).toFixed(1) : '0.0'
      const out = ['有效字数：' + vc, '标点总数：' + total + '（每百字 ' + per100(total) + ' 个）']
      if (!total) { out.push('（未发现常用标点）'); return out.join('\n') }
      const rows = PUNCT_GROUPS.map(([name], i) => ({ name, c: counts[i], i })).filter(r => r.c > 0)
        .sort((a, b) => b.c - a.c || a.i - b.i).slice(0, 12)
      for (const r of rows) out.push(r.name + '：' + r.c + ' 次（' + pct(r.c, total) + '%），每百字 ' + per100(r.c) + ' 个')
      return out.join('\n')
    })

  // ======================= 三、词表与词频（13 个） =======================

  function tokenizeWords (text, label, max) {
    const tokens = text.split(/\s+/).filter(Boolean)
    if (!tokens.length) fail('请输入已分词的语料（词之间用空格或换行分隔）')
    checkTokens(tokens, max || 40000, label || '词次')
    return tokens
  }

  // ---- 28. 词频统计 ----
  reg('corpus-freq', '词频统计',
    '输入已分词的语料（词之间用空格或换行分隔，标点可作为独立词条），统计每个词的出现次数与占比（保留两位小数），按次数降序输出前 50 个；总词次超过 40000 或单个词条超过 100 字时报错。',
    '自然 语言 处理 是 人工 智能 的 重要 方向 自然 语言 处理 让 机器 理解 人类 语言 自然 语言 处理 也 促进 了 语言 学 研究',
    s => {
      const tokens = tokenizeWords(req(s), '词次', 40000)
      const freq = new Map()
      for (const t of tokens) {
        if (charLen(t) > 100) fail('存在超过 100 字的超长词条，请确认输入已用空格或换行分词：' + preview(t, 20))
        freq.set(t, (freq.get(t) || 0) + 1)
      }
      const list = [...freq.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const out = ['总词次：' + tokens.length + '，词种数：' + list.length]
      for (const [w, c] of list.slice(0, 50)) out.push(w + '\t' + c + '\t' + pct(c, tokens.length, 2) + '%')
      if (list.length > 50) out.push('（仅显示前 50 个，共 ' + list.length + ' 个不同词）')
      return out.join('\n')
    })

  // ---- 29. 字频统计 ----
  reg('corpus-char-freq', '字频统计',
    '统计语料中的汉字字频：输出总汉字数（限 CJK 统一表意文字，不含标点、空白、字母与数字）、字种数、前 10 字覆盖率和出现次数最多的前 50 个汉字（按次数降序，同次数按码点升序）。',
    '春风吹，春风吹，吹绿了柳树，吹红了桃花。春风吹，吹醒了青蛙，吹来了燕子。',
    s => {
      const text = req(s)
      const freq = new Map()
      let total = 0
      for (const ch of text) if (isHanCh(ch)) { freq.set(ch, (freq.get(ch) || 0) + 1); total++ }
      if (!total) fail('未找到汉字，请检查输入')
      const list = [...freq.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const top10 = list.slice(0, 10).reduce((a, x) => a + x[1], 0)
      const out = ['总汉字数：' + total + '，字种数：' + list.length, '前 10 字覆盖率：' + pct(top10, total) + '%', '汉字\t次数\t占比']
      for (const [ch, c] of list.slice(0, 50)) out.push(ch + '\t' + c + '\t' + pct(c, total, 2) + '%')
      if (list.length > 50) out.push('（仅显示前 50 个，共 ' + list.length + ' 个不同汉字）')
      return out.join('\n')
    })

  // ---- 30. N 元片段统计 ----
  reg('corpus-ngram', 'N元片段统计',
    '首行写片段长度 N（2–6 的整数），其余为语料；在每段连续汉字内提取重叠的 N 字片段并计数（标点、空白、字母和数字会截断片段），按次数降序输出前 30 个。',
    '2\n今天天气真好，今天天气不错，明天天气更好。',
    s => {
      const { head, rest } = header(req(s), true, '请在首行片段长度 N 后输入语料')
      if (!/^\d+$/.test(head)) fail('首行请填写片段长度 N（2–6 的整数，如 2）')
      const N = Number(head)
      if (N < 2 || N > 6) fail('片段长度 N 须为 2 到 6 之间的整数')
      const freq = new Map()
      let total = 0
      for (const run of hanRuns(rest.join('\n'))) {
        for (let i = 0; i + N <= run.length; i++) {
          const k = run.slice(i, i + N).join('')
          freq.set(k, (freq.get(k) || 0) + 1); total++
        }
      }
      if (!freq.size) return '（没有长度达到 ' + N + ' 的连续汉字片段）'
      const list = [...freq.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const out = ['N=' + N + '，片段总数（含重复）：' + total + '，不同片段：' + list.length]
      for (const [k, c] of list.slice(0, 30)) out.push(k + '\t' + c)
      if (list.length > 30) out.push('（仅显示前 30 个，共 ' + list.length + ' 个不同片段）')
      return out.join('\n')
    })

  // ---- 31. 停用词过滤 ----
  const STOPWORDS = new Set(`
的 了 和 是 就 都 而 及 与 着 或 一个 没有 我们 你们 他们 她们 它们 这 那 这个 那个 这些 那些 在 有 也 不 我 你 他 她 它 之 于 以 为 对 到 等 把 被 让 给 从 向 往 跟 比 很 更 最 太 还 又 再 已 已经 曾经 正在 将要 会 能 可以 要 应 应该 能够 但 但是 可是 然而 不过 因为 所以 因此 如果 那么 虽然 即使 而且 并且 或者 还是 以及 并 且 则 便 即 其 此 该 每 各 某 任何 所有 一些 一下 一样 这样 那样 这里 那里 这时 那时 什么 怎么 怎样 为什么 哪个 哪些 谁 多少 几 吗 呢 吧 啊 呀 哦 哈 嘛 啦 罢了 而已 地 得 过 所 者 叫 令 使 由 由于 关于 对于 至于 除了 作为 通过 根据 按照 为了 另外 此外 同时 然后 接着 于是 却 才 只 仅 光 挺 越 十分 非常 比较 稍微 有点 一直 一定 一般 一起 上 下 中 内 外 前 后 左 右 里 间 时 时候 现在 ， 。 ！ ？ ； ： 、 “ ” ‘ ’ （ ） 《 》 … — , . ! ? ; : ( ) " '
`.trim().split(/\s+/))
  reg('corpus-stopwords', '停用词过滤',
    '输入已分词的语料（词之间用空格或换行分隔），删除内置中文停用词表（' + STOPWORDS.size + ' 个高频虚词、代词、连词、助词与标点），保留其余词条，每行输出一个，不改变顺序、保留重复；最多 40000 个词。',
    '我们 今天 在 公园 里 的 小路上 散步 ， 心情 非常 愉快 。',
    s => {
      const tokens = tokenizeWords(req(s), '词次', 40000)
      for (const t of tokens) if (charLen(t) > 100) fail('存在超过 100 字的超长词条，请确认输入已用空格或换行分词')
      return tokens.filter(t => !STOPWORDS.has(t)).join('\n') || '（全部为停用词）'
    })

  // ---- 32. 词表画像 ----
  reg('corpus-vocab-profile', '词表画像',
    '输入词表或已分词语料（每行一个词，也可用空白分隔）：输出去重词条数、总词次、平均词长（按去重词条计）、只出现一次的词占比、最长词和词长分布（1–4 字及 5 字以上）；最多 40000 个词，单词条不超过 50 字。',
    '自然语言处理 语料 语料 清洗 对齐 词表 词 词语 中文 中文 模型 模型 数据 数据 算法 分词 标注 评测 今天 天气',
    s => {
      const tokens = tokenizeWords(req(s), '词条', 40000)
      const freq = new Map()
      for (const t of tokens) {
        if (charLen(t) > 50) fail('存在超过 50 字的词条，请确认输入已用空格或换行分词：' + preview(t, 20))
        freq.set(t, (freq.get(t) || 0) + 1)
      }
      const entries = [...freq.entries()]
      const U = entries.length
      const lens = entries.map(([w]) => charLen(w))
      const avgLen = lens.reduce((a, b) => a + b, 0) / U
      const hapax = entries.filter(([, c]) => c === 1).length
      const b = [0, 0, 0, 0, 0]
      for (const l of lens) b[Math.min(l, 5) - 1]++
      let longest = entries[0][0], ll = charLen(longest)
      for (const [w] of entries) {
        const l = charLen(w)
        if (l > ll || (l === ll && cmpStr(w, longest) < 0)) { longest = w; ll = l }
      }
      return [
        '总词次：' + tokens.length + '，去重词条数：' + U,
        '平均词长：' + fmt(avgLen, 2) + ' 字（按去重词条计）',
        '只出现一次的词：' + hapax + ' 个（' + pct(hapax, U) + '%）',
        '最长词：' + longest + '（' + ll + ' 字）',
        '词长分布：',
        '  1 字：' + b[0] + ' 个（' + pct(b[0], U) + '%）',
        '  2 字：' + b[1] + ' 个（' + pct(b[1], U) + '%）',
        '  3 字：' + b[2] + ' 个（' + pct(b[2], U) + '%）',
        '  4 字：' + b[3] + ' 个（' + pct(b[3], U) + '%）',
        '  5 字及以上：' + b[4] + ' 个（' + pct(b[4], U) + '%）'
      ].join('\n')
    })

  // ---- 33. 用字丰富度 ----
  reg('corpus-char-diversity', '用字丰富度',
    '基于汉字统计用字丰富度：总汉字数 N、字种数 V、用字比 TTR（V/N，四位小数）、Guiraud 指数（V/√N）、孤字（仅出现 1 次）占字种比例，以及前 10 高频字及其累计覆盖率。',
    '春风吹，春风吹，吹绿了柳树，吹红了桃花。春风吹，吹醒了青蛙，吹来了燕子。',
    s => {
      const text = req(s)
      const freq = new Map()
      let N = 0
      for (const ch of text) if (isHanCh(ch)) { freq.set(ch, (freq.get(ch) || 0) + 1); N++ }
      if (!N) fail('未找到汉字，请检查输入')
      const list = [...freq.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const V = list.length
      const hapax = list.filter(([, c]) => c === 1).length
      const top10 = list.slice(0, 10), top10sum = top10.reduce((a, x) => a + x[1], 0)
      return [
        '总汉字数：' + N + '，字种数：' + V,
        '用字比 TTR：' + (V / N).toFixed(4),
        'Guiraud 指数：' + fmt(V / Math.sqrt(N), 2),
        '孤字（仅出现 1 次）：' + hapax + ' 个，占字种 ' + pct(hapax, V) + '%',
        '前 10 高频字：' + top10.map(([ch, c]) => ch + '(' + c + ')').join('、') + '（累计覆盖 ' + pct(top10sum, N) + '%）'
      ].join('\n')
    })

  // ---- 34. 双词搭配统计 ----
  reg('corpus-collocation', '双词搭配统计',
    '输入已分词的语料（词之间用空格或换行分隔，保持原顺序），统计相邻词对的次数与点互信息 PMI＝log₂(词对次数×词对总数÷(前词次数×后词次数))，列出出现至少 2 次的前 30 个词对；总词次不超过 40000。',
    '自然 语言 处理 是 人工 智能 的 重要 方向 自然 语言 处理 让 机器 理解 人类 语言 自然 语言 处理 也 促进 了 语言 学 研究',
    s => {
      const tokens = tokenizeWords(req(s), '词次', 40000)
      if (tokens.length < 2) fail('至少需要两个词才能统计相邻搭配')
      for (const t of tokens) if (charLen(t) > 50) fail('存在超过 50 字的词条，请确认输入已用空格或换行分词')
      const uni = new Map(), bi = new Map()
      for (const t of tokens) uni.set(t, (uni.get(t) || 0) + 1)
      for (let i = 0; i + 1 < tokens.length; i++) {
        const a = tokens[i], b = tokens[i + 1], k = a + '\u0001' + b
        let e = bi.get(k)
        if (!e) { e = { a, b, c: 0 }; bi.set(k, e) }
        e.c++
      }
      const N = tokens.length - 1
      const list = [...bi.values()].filter(e => e.c >= 2)
        .map(e => ({ a: e.a, b: e.b, c: e.c, pmi: Math.log2((e.c * N) / (uni.get(e.a) * uni.get(e.b))) }))
        .sort((x, y) => y.c - x.c || y.pmi - x.pmi || cmpStr(x.a + '\u0001' + x.b, y.a + '\u0001' + y.b))
      const out = ['总词次：' + tokens.length + '，相邻词对：' + N + '，重复词对（≥2 次）：' + list.length]
      if (!list.length) { out.push('（没有出现至少 2 次的相邻词对）'); return out.join('\n') }
      for (const e of list.slice(0, 30)) out.push(e.a + ' ' + e.b + '\t' + e.c + '\t' + fmt(e.pmi, 2))
      if (list.length > 30) out.push('（仅显示前 30 个）')
      return out.join('\n')
    })

  // ---- 35. 术语表整理 ----
  const ZH_COLLATOR = new Intl.Collator('zh-CN')
  reg('corpus-glossary', '术语表整理',
    '整理「术语=释义」格式的术语表（等号可用 = 或 ＝，每行一条，最多 1000 行）：去除首尾空白，合并完全相同的重复条目，同一术语出现不同释义时报错并指出行号；按术语拼音顺序输出「术语：释义」。',
    '语料库=按一定目的收集并整理的文本集合\n分词=把连续文本切分为词序列\n停用词=在检索或统计中被忽略的高频词\n分词=把连续文本切分为词序列',
    s => {
      const lines = req(s).split('\n').map(l => l.trim()).filter(Boolean)
      if (!lines.length) fail('请输入至少一行「术语=释义」')
      checkLines(lines, 1000, '术语表')
      const map = new Map()
      lines.forEach((line, i) => {
        const idx = line.search(/[=＝]/)
        if (idx < 0) fail('术语表第 ' + (i + 1) + ' 行缺少等号，应为「术语=释义」：' + preview(line, 20))
        const term = line.slice(0, idx).trim(), def = line.slice(idx + 1).trim()
        if (!term || !def) fail('术语表第 ' + (i + 1) + ' 行格式有误，应为「术语=释义」且两侧不能为空')
        if (charLen(term) > 50) fail('术语表第 ' + (i + 1) + ' 行的术语超过 50 字')
        if (charLen(def) > 300) fail('术语表第 ' + (i + 1) + ' 行的释义超过 300 字')
        const old = map.get(term)
        if (old && old.def !== def) fail('术语「' + term + '」存在不同释义（第 ' + old.line + ' 行与第 ' + (i + 1) + ' 行）')
        if (!old) map.set(term, { def, line: i + 1 })
      })
      const terms = [...map.keys()].sort((a, b) => ZH_COLLATOR.compare(a, b) || cmpStr(a, b))
      return terms.map(t => t + '：' + map.get(t).def).join('\n')
    })

  // ---- 36. 词表覆盖率 ----
  reg('corpus-oov', '词表覆盖率',
    '检查词表对已分词语料的覆盖：空行前为词表（每行一个词，最多 20000 个），空行后为已分词语料（词之间用空格或换行分隔，最多 40000 词次）；输出词表规模、词次/词种覆盖率与未登录词（OOV）次数排行前 20。',
    '自然\n语言\n处理\n模型\n语料\n\n自然 语言 处理 是 人工 智能 的 重要 方向 自然 语言 模型',
    s => {
      const [vLines, cLines] = splitTwoBlocks(req(s).split('\n'))
      if (vLines.length > 20000) fail('词表过大：最多 20000 个词，当前 ' + vLines.length + ' 个')
      const vocab = new Set()
      vLines.forEach((term, i) => {
        if (/\s/.test(term)) fail('词表第 ' + (i + 1) + ' 行含空白，应为每行一个词：' + preview(term, 20))
        if (charLen(term) > 50) fail('词表第 ' + (i + 1) + ' 行的词超过 50 字')
        vocab.add(term)
      })
      const tokens = cLines.join(' ').split(/\s+/).filter(Boolean)
      if (!tokens.length) fail('请在空行后输入已分词的语料')
      checkTokens(tokens, 40000, '语料词次')
      for (const t of tokens) if (charLen(t) > 50) fail('语料中存在超过 50 字的词条，请确认已分词：' + preview(t, 20))
      const total = tokens.length, typeSet = new Set(tokens)
      const oov = new Map()
      let oovTokens = 0
      for (const t of tokens) {
        if (vocab.has(t)) continue
        oovTokens++; oov.set(t, (oov.get(t) || 0) + 1)
      }
      const oovTypes = oov.size
      const out = [
        '词表规模：' + vocab.size + ' 个词',
        '语料总词次：' + total + '，词种数：' + typeSet.size,
        '词次覆盖率：' + pct(total - oovTokens, total) + '%（OOV 词次 ' + oovTokens + ' 次）',
        '词种覆盖率：' + pct(typeSet.size - oovTypes, typeSet.size) + '%（OOV 词种 ' + oovTypes + ' 个）'
      ]
      if (!oovTypes) out.push('全部覆盖，无未登录词。')
      else {
        out.push('OOV 排行（前 20）：')
        const list = [...oov.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
        for (const [w, c] of list.slice(0, 20)) out.push('  ' + w + '\t' + c + ' 次')
        if (list.length > 20) out.push('  （仅显示前 20 个，共 ' + list.length + ' 个 OOV 词）')
      }
      return out.join('\n')
    })

  // ---- 37. 规则切词 ----
  reg('corpus-tokenize', '规则切词',
    '规则切词（不依赖词典）：每个汉字单独成词；连续 ASCII 字母/数字作为一个词，内部可用 . _ \' - 连接（如 GPT-4o、3.14、v2.0）；其余标点、符号、全角字符与空白全部丢弃；词之间用空格分隔。',
    '2024年，GPT-4o 在 NLP 领域很火！AI 模型处理 3.14 亿条数据，准确率达 98.5%。',
    s => {
      const a = Array.from(req(s)), out = []
      let cur = ''
      const flush = () => { if (cur) { out.push(cur); cur = '' } }
      for (let i = 0; i < a.length; i++) {
        const ch = a[i]
        if (isHanCh(ch)) { flush(); out.push(ch); continue }
        if (/[A-Za-z0-9]/.test(ch)) { cur += ch; continue }
        if (cur && '._\'-'.indexOf(ch) !== -1 && i + 1 < a.length && /[A-Za-z0-9]/.test(a[i + 1])) { cur += ch; continue }
        flush()
      }
      flush()
      if (out.length > 60000) fail('切分出的词过多：超过 60000 个，请缩短输入')
      return out.join(' ') || '（没有可切分的汉字、字母或数字）'
    })

  // ---- 38. 文档频次统计 ----
  reg('corpus-docfreq', '文档频次统计',
    '多文档词频统计：文档之间用空行分隔（最多 500 篇），每篇是已分词文本（词之间用空格或换行分隔）；统计每个词的文档数 DF、文档占比与总次数，按文档数降序输出前 30 个；全部文档合计不超过 40000 词次。',
    '自然 语言 处理 很 重要\n自然 语言 模型 是 核心\n\n语料 是 模型 的 基础\n\n自然 语言 处理 需要 语料',
    s => {
      const docs = req(s).trim().split(/\n[ \t]*\n+/).map(d => d.trim()).filter(Boolean)
      if (docs.length > 500) fail('文档过多：最多 500 篇，当前 ' + docs.length + ' 篇')
      const df = new Map(), total = new Map()
      let tokensN = 0
      for (const doc of docs) {
        const toks = doc.split(/\s+/).filter(Boolean)
        tokensN += toks.length
        if (tokensN > 40000) fail('词次过多：全部文档合计最多 40000 个词，请分批处理')
        const seen = new Set()
        for (const t of toks) {
          if (charLen(t) > 50) fail('存在超过 50 字的词条，请确认输入已用空格或换行分词：' + preview(t, 20))
          total.set(t, (total.get(t) || 0) + 1)
          seen.add(t)
        }
        for (const t of seen) df.set(t, (df.get(t) || 0) + 1)
      }
      if (!tokensN) fail('请在每个文档中填写已分词的文本（词之间用空格或换行分隔）')
      const list = [...df.keys()].sort((a, b) => df.get(b) - df.get(a) || total.get(b) - total.get(a) || cmpStr(a, b))
      const out = ['文档数：' + docs.length + '，总词次：' + tokensN + '，词种数：' + list.length, '词\t文档数\t文档占比\t总次数']
      for (const w of list.slice(0, 30)) out.push(w + '\t' + df.get(w) + '\t' + pct(df.get(w), docs.length) + '%\t' + total.get(w))
      if (list.length > 30) out.push('（仅显示前 30 个，共 ' + list.length + ' 个词）')
      return out.join('\n')
    })

  // ---- 39. 语境共现行 ----
  reg('corpus-kwic', '语境共现行',
    '首行写关键词（1–30 个字符，区分大小写），其余为语料；在每行中查找关键词的全部出现位置（可重叠），输出「行号\t左文【关键词】右文」，左右各取 8 个字符的上下文，截断处加「…」，最多列出 200 条；最多 5000 行语料。',
    '语言\n自然语言处理是人工智能的重要方向。\n语言是文化的载体，自然语言理解离不开语言学。\n没有出现关键词的句子。',
    s => {
      const { head, rest } = header(req(s), true, '请在首行关键词后输入至少一行语料')
      const key = head
      if (!key) fail('首行请填写要检索的关键词')
      if (charLen(key) > 30) fail('关键词过长：最多 30 个字符')
      const lines = rest.map(l => l.trim()).filter(Boolean)
      checkLines(lines, MAX_LINES, '语料')
      if (!lines.length) fail('请在首行关键词后输入至少一行语料')
      const out = []
      let total = 0
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li]
        let pos = line.indexOf(key)
        while (pos !== -1) {
          total++
          if (total > 200) fail('命中过多（超过 200 条），请缩短语料或使用更具体的关键词')
          const pre = Array.from(line.slice(0, pos)), suf = Array.from(line.slice(pos + key.length))
          const left = (pre.length > 8 ? '…' : '') + pre.slice(-8).join('')
          const right = suf.slice(0, 8).join('') + (suf.length > 8 ? '…' : '')
          out.push((li + 1) + '\t' + left + '【' + key + '】' + right)
          pos = line.indexOf(key, pos + 1)
        }
      }
      return total ? out.join('\n') : '（未找到关键词「' + key + '」）'
    })

  // ---- 40. 英文缩略语提取 ----
  reg('corpus-abbr', '英文缩略语提取',
    '从中文语料中提取英文缩略语（长度至少 2、全部字母大写且至少含 1 个大写字母，可含数字与内部连字符/斜杠，如 AI、LLM、GPT-4、5G、TCP/IP；GPT-4o 这类混合大小写产品名不提取），统计次数并按次数降序输出前 50 个。',
    '人工智能（AI）与大语言模型（LLM）正在改变世界。GPT-4 和 GPT-4o 是常见的模型名称，5G 与 TCP/IP 同样重要。AI 芯片、AI 应用层出不穷，LLM 的研究日新月异。',
    s => {
      const text = req(s)
      const cands = []
      text.replace(/(^|[^A-Za-z0-9])([A-Z0-9][A-Z0-9]*(?:[-/][A-Z0-9]+)*)(?=$|[^A-Za-z0-9])(?![-/][A-Za-z0-9])/g, (m, pre, tok) => { cands.push(tok); return m })
      const freq = new Map()
      for (const t of cands) {
        if (charLen(t) < 2 || !/[A-Z]/.test(t)) continue
        freq.set(t, (freq.get(t) || 0) + 1)
      }
      const list = [...freq.entries()].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      const total = list.reduce((a, x) => a + x[1], 0)
      const out = ['缩略语词种：' + list.length + '，总出现次数：' + total]
      if (!list.length) { out.push('（未发现英文缩略语）'); return out.join('\n') }
      for (const [k, c] of list.slice(0, 50)) out.push(k + '\t' + c)
      if (list.length > 50) out.push('（仅显示前 50 个，共 ' + list.length + ' 个）')
      return out.join('\n')
    })

  // ======================= 四、语料对齐（10 个） =======================

  // ---- 41. 长度比例对齐 ----
  reg('corpus-align-len', '长度比例对齐',
    '基于句长的双语句子对齐：空行前为源句、空行后为译句（每行一句）；用动态规划求总偏差最小的单调对齐，支持 1-1、1-2、2-1 以及一侧缺失（1-0、0-1）。单步偏差为 |ln((译句字符数/源句字符数)/整体比例)|，拆分/合并加 0.8，缺失加 6；输出「[类型]\\t源句\\t译句」，多个句子用「‖」连接；每组最多 300 句且两组句数乘积不超过 60000。',
    '今天天气很好。\n我们决定去公园散步。\n公园里开满了花。\n谢谢大家。\n\nThe weather is nice today.\nWe decided to take a walk in the park.\nThe park is full of flowers.\nThank you all.\nThanks a lot.',
    s => {
      const [A, B] = splitTwoBlocks(req(s).split('\n'))
      const n = A.length, m = B.length
      if (n > 300 || m > 300 || n * m > 60000) fail('句子过多：每组最多 300 句，且两组句数乘积不能超过 60000（当前 ' + n + '×' + m + '）')
      const ls = A.map(charLen), lt = B.map(charLen)
      const sumS = ls.reduce((a, b) => a + b, 0), sumT = lt.reduce((a, b) => a + b, 0)
      const ratio = sumT / sumS
      const base = (a, b) => Math.abs(Math.log((b / a) / ratio))
      const SPLIT = 0.8, SKIP = 6
      const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity))
      const ch = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1))
      dp[0][0] = 0
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= m; j++) {
          if (i === 0 && j === 0) continue
          let best = Infinity, code = 0
          const tryOp = (val, c) => { if (val < best - 1e-12) { best = val; code = c } }
          if (i >= 1 && j >= 1) tryOp(dp[i - 1][j - 1] + base(ls[i - 1], lt[j - 1]), 1)
          if (i >= 1 && j >= 2) tryOp(dp[i - 1][j - 2] + base(ls[i - 1], lt[j - 2] + lt[j - 1]) + SPLIT, 2)
          if (i >= 2 && j >= 1) tryOp(dp[i - 2][j - 1] + base(ls[i - 2] + ls[i - 1], lt[j - 1]) + SPLIT, 3)
          if (i >= 1) tryOp(dp[i - 1][j] + SKIP, 4)
          if (j >= 1) tryOp(dp[i][j - 1] + SKIP, 5)
          dp[i][j] = best; ch[i][j] = code
        }
      }
      const ops = []
      let i = n, j = m
      while (i > 0 || j > 0) {
        const c = ch[i][j]
        if (c === 1) { ops.push({ tag: '1-1', src: [A[i - 1]], tgt: [B[j - 1]] }); i--; j-- }
        else if (c === 2) { ops.push({ tag: '1-2', src: [A[i - 1]], tgt: [B[j - 2], B[j - 1]] }); i--; j -= 2 }
        else if (c === 3) { ops.push({ tag: '2-1', src: [A[i - 2], A[i - 1]], tgt: [B[j - 1]] }); i -= 2; j-- }
        else if (c === 4) { ops.push({ tag: '1-0', src: [A[i - 1]], tgt: [] }); i-- }
        else if (c === 5) { ops.push({ tag: '0-1', src: [], tgt: [B[j - 1]] }); j-- }
        else fail('对齐计算出现异常，请检查输入')
      }
      ops.reverse()
      const cnt = { '1-1': 0, '1-2': 0, '2-1': 0, '1-0': 0, '0-1': 0 }
      for (const op of ops) cnt[op.tag]++
      const out = ['# 对齐结果：共 ' + ops.length + ' 组（1-1 ' + cnt['1-1'] + '，1-2 ' + cnt['1-2'] + '，2-1 ' + cnt['2-1'] + '，1-0 ' + cnt['1-0'] + '，0-1 ' + cnt['0-1'] + '）']
      for (const op of ops) out.push('[' + op.tag + ']\t' + (op.src.length ? op.src.join(' ‖ ') : '（空）') + '\t' + (op.tgt.length ? op.tgt.join(' ‖ ') : '（空）'))
      return out.join('\n')
    })

  // ---- 42. 相似度对齐 ----
  function normalizeDice (s) { return Array.from(s.toLowerCase().replace(/\s+/g, '')) }
  function bigramDice (A, B) {
    if (A.length === 1 && B.length === 1) return A[0] === B[0] ? 1 : 0
    if (A.length < 2 || B.length < 2) return 0
    const counts = new Map()
    for (let i = 0; i + 1 < A.length; i++) {
      const k = A[i] + '\u0001' + A[i + 1]
      counts.set(k, (counts.get(k) || 0) + 1)
    }
    let hits = 0
    for (let i = 0; i + 1 < B.length; i++) {
      const k = B[i] + '\u0001' + B[i + 1], n = counts.get(k) || 0
      if (n > 0) { hits++; counts.set(k, n - 1) }
    }
    return 2 * hits / (A.length + B.length - 2)
  }
  reg('corpus-align-sim', '相似度对齐',
    '按内容相似度对齐两组句子：首行写相似度下限（0–1 的小数，如 0.5），空行前为第一组、空行后为第二组（每行一句）；用相邻两字（二元组）的 Dice 系数打分，动态规划求总相似度最大的单调一一对齐，输出达到下限的句对（按相似度三位小数、原顺序）；每组最多 200 句且乘积不超过 30000。',
    '0.4\n今天天气很好。\n我们一起去公园散步吧。\n这家餐厅的菜非常好吃。\n明天见。\n\n今天天气很好！\n我们决定去公园散步。\n这家餐厅的服务非常周到。\n今天的会议到此结束。',
    s => {
      const { head, rest } = header(req(s), true, '请在首行相似度下限后输入空行分隔的两组句子')
      if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)$/.test(head)) fail('首行相似度下限格式有误：请写 0–1 之间的小数，如 0.5')
      const threshold = Number(head)
      if (!(threshold >= 0 && threshold <= 1)) fail('相似度下限必须在 0 到 1 之间')
      const [A, B] = splitTwoBlocks(rest)
      const n = A.length, m = B.length
      if (n > 200 || m > 200 || n * m > 30000) fail('句子过多：每组最多 200 句，且两组句数乘积不能超过 30000（当前 ' + n + '×' + m + '）')
      const NA = A.map(normalizeDice), NB = B.map(normalizeDice)
      const sumA = NA.reduce((a, x) => a + x.length, 0), sumB = NB.reduce((a, x) => a + x.length, 0)
      if (n * m * Math.max(sumA / n, sumB / m) > 5000000) fail('句子总长度过大，请缩短每组句子或减少句数')
      const sims = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
      for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) sims[i][j] = bigramDice(NA[i - 1], NB[j - 1])
      const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
      const ch = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1))
      for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
          const match = dp[i - 1][j - 1] + sims[i][j]
          const up = dp[i - 1][j], left = dp[i][j - 1]
          if (match >= up - 1e-12 && match >= left - 1e-12) { dp[i][j] = match; ch[i][j] = 1 }
          else if (up >= left - 1e-12) { dp[i][j] = up; ch[i][j] = 2 }
          else { dp[i][j] = left; ch[i][j] = 3 }
        }
      }
      const matches = []
      let i = n, j = m
      while (i > 0 && j > 0) {
        if (ch[i][j] === 1) { matches.push([i - 1, j - 1, sims[i][j]]); i--; j-- }
        else if (ch[i][j] === 2) i--
        else j--
      }
      matches.reverse()
      const good = matches.filter(x => x[2] + 1e-9 >= threshold)
      const out = ['# 第一组 ' + n + ' 句，第二组 ' + m + ' 句，相似度下限 ' + fmt(threshold, 3) + '，命中 ' + good.length + ' 对', '# 相似度\t第一组\t第二组']
      if (!good.length) out.push('（没有达到相似度下限的句对）')
      for (const [a, b, sim] of good) out.push(sim.toFixed(3) + '\t' + A[a] + '\t' + B[b])
      return out.join('\n')
    })

  // ---- 43. 平行句对质检 ----
  reg('corpus-pair-qc', '平行句对质检',
    '检查平行语料质量：空行前为源句、空行后为译句（每行一句，两组行数须相同，最多 1000 对）；输出句对数、平均句长、长度比（译/源）范围与中位，并列出长度比异常（<0.25 或 >4 或空句）、源句相同译句不同、译句相同源句不同、源译完全相同的疑似未翻译句对，每类最多列 10 条。',
    '今天天气很好。\n我们一起去公园。\n你好。\n你好。\n机器学习很有趣。\n谢谢。\n好的。\n\nThe weather is nice today.\nWe are going to the park together.\nHello.\nHi.\nMachine learning is very interesting and useful.\n谢谢。\n好的。',
    s => {
      const [A, B] = splitTwoBlocks(req(s).split('\n'))
      if (A.length !== B.length) fail('源句 ' + A.length + ' 句，译句 ' + B.length + ' 句，行数不一致，请先对齐句数')
      const n = A.length
      if (n > 1000) fail('句对过多：最多 1000 对，当前 ' + n + ' 对')
      const sLens = A.map(validCount), tLens = B.map(validCount)
      const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length
      const ratios = [], anomalies = []
      for (let i = 0; i < n; i++) {
        const sl = sLens[i], tl = tLens[i]
        if (sl === 0 || tl === 0) { anomalies.push('  第 ' + (i + 1) + ' 对：源 ' + sl + ' 字 / 译 ' + tl + ' 字（存在空句）'); continue }
        const r = tl / sl
        ratios.push(r)
        if (r < 0.25 || r > 4) anomalies.push('  第 ' + (i + 1) + ' 对：源 ' + sl + ' 字 / 译 ' + tl + ' 字（译/源比值 ' + r.toFixed(2) + '）')
      }
      let ratioLine = '长度比（译/源）：'
      if (ratios.length) {
        const sorted = ratios.slice().sort((a, b) => a - b)
        const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
        ratioLine += '最小 ' + sorted[0].toFixed(2) + '，最大 ' + sorted[sorted.length - 1].toFixed(2) + '，中位 ' + med.toFixed(2)
      } else ratioLine += '—（没有可计算的长度比）'
      const groupDup = (first, second) => {
        const map = new Map()
        for (let i = 0; i < n; i++) {
          let g = map.get(first[i])
          if (!g) { g = { others: new Set(), idx: [] }; map.set(first[i], g) }
          g.others.add(second[i]); g.idx.push(i + 1)
        }
        return [...map.entries()].filter(([, g]) => g.others.size > 1)
      }
      const dupSrc = groupDup(A, B), dupTgt = groupDup(B, A)
      const same = []
      for (let i = 0; i < n; i++) if (A[i] === B[i]) same.push(i + 1)
      const out = [
        '句对数：' + n + '，平均源句长：' + fmt(mean(sLens), 2) + ' 字，平均译句长：' + fmt(mean(tLens), 2) + ' 字',
        ratioLine,
        '长度比异常（<0.25 或 >4）：' + anomalies.length + ' 对'
      ]
      out.push(...anomalies.slice(0, 10))
      if (anomalies.length > 10) out.push('  …其余 ' + (anomalies.length - 10) + ' 对未列出')
      out.push('源句相同且译句不同：' + dupSrc.length + ' 组')
      for (const [k, g] of dupSrc.slice(0, 10)) out.push('  源句「' + preview(k, 24) + '」对应 ' + g.others.size + ' 种译句（第 ' + g.idx.join('、') + ' 对）')
      if (dupSrc.length > 10) out.push('  …其余 ' + (dupSrc.length - 10) + ' 组未列出')
      out.push('译句相同且源句不同：' + dupTgt.length + ' 组')
      for (const [k, g] of dupTgt.slice(0, 10)) out.push('  译句「' + preview(k, 24) + '」对应 ' + g.others.size + ' 种源句（第 ' + g.idx.join('、') + ' 对）')
      if (dupTgt.length > 10) out.push('  …其余 ' + (dupTgt.length - 10) + ' 组未列出')
      out.push('疑似未翻译（源译相同）：' + same.length + ' 对' + (same.length ? '：第 ' + same.slice(0, 10).join('、') + ' 对' + (same.length > 10 ? ' 等' : '') : ''))
      return out.join('\n')
    })

  // ---- 44. 生成 TMX ----
  reg('corpus-tmx', '生成 TMX',
    '把双语平行句对导出为 TMX 1.4 XML：首行写「源语言,目标语言」代码（如 zh-CN,en），空行前为源句、空行后为译句（每行一句，行数须相同且最多 500 对）；自动做 XML 转义（& < > " \'）。',
    'zh-CN,en\n今天天气很好。\n价格 < 100 元 & 包邮\n\nThe weather is nice today.\nPrice < 100 CNY & free shipping.',
    s => {
      const { head, rest } = header(req(s), true, '请在首行语言代码后输入空行分隔的源句与译句')
      const langs = head.split(/[,，]/).map(x => x.trim())
      if (langs.length !== 2 || !langs.every(x => /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/.test(x))) fail('首行语言代码有误：请写成「源语言,目标语言」，如 zh-CN,en')
      if (langs[0].toLowerCase() === langs[1].toLowerCase()) fail('源语言与目标语言代码不能相同')
      const [A, B] = splitTwoBlocks(rest)
      if (A.length !== B.length) fail('源句 ' + A.length + ' 句，译句 ' + B.length + ' 句，行数不一致，无法生成 TMX')
      if (A.length > 500) fail('句对过多：TMX 最多导出 500 对，当前 ' + A.length + ' 对')
      const esc = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
      const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<tmx version="1.4">',
        '  <header creationtool="轻工具" creationtoolversion="1.0" datatype="plaintext" segtype="sentence" adminlang="en" srclang="' + esc(langs[0]) + '" o-tmf="lighttools"/>',
        '  <body>']
      for (let i = 0; i < A.length; i++) {
        out.push('    <tu tuid="' + (i + 1) + '">',
          '      <tuv xml:lang="' + esc(langs[0]) + '"><seg>' + esc(A[i]) + '</seg></tuv>',
          '      <tuv xml:lang="' + esc(langs[1]) + '"><seg>' + esc(B[i]) + '</seg></tuv>',
          '    </tu>')
      }
      out.push('  </body>', '</tmx>')
      return out.join('\n')
    })

  // ---- 45. 句对去重 ----
  reg('corpus-pair-dedup', '句对去重',
    '按行去重平行句对：每行一对「源句 ||| 译句」（分隔符为一个「|||」，空行忽略，最多 2000 对）；源句与译句都相同（忽略多余空白）的重复对只保留首次出现，输出规范化为「源句 ||| 译句」。',
    '今天天气很好。 ||| The weather is nice today.\n我们一起去公园。 |||   We are going to the park together.\n今天天气很好。 ||| The weather is nice today.\n今天天气很好。|||The weather is nice today.\n机器学习很有趣。 ||| Machine learning is interesting.',
    s => {
      const pairs = parsePairs(req(s), 2000)
      const seen = new Set(), out = []
      const norm = x => x.replace(/\s+/g, ' ').trim()
      for (const [src, tgt] of pairs) {
        const k = norm(src) + '\u0001' + norm(tgt)
        if (seen.has(k)) continue
        seen.add(k); out.push(src + ' ||| ' + tgt)
      }
      return out.join('\n')
    })

  // ---- 46. 术语一致性检查 ----
  reg('corpus-gloss-check', '双语语料术语命中率',
    '检查双语平行语料中的术语译法：空行前为术语表（每行「源术语=译术语」，最多 50 条），空行后为句对（每行「源句 ||| 译句」，最多 500 对）；逐条统计源术语出现的句数与译术语在同对译句中命中的句数，给出一致率并列出最多 3 条缺失句对；英文按整词、不区分大小写匹配，中文按子串匹配。',
    '模型=model\n语料库=corpus\n分词=tokenization\n\n我们训练了一个模型。 ||| We trained a model.\n这个模型效果很好。 ||| This model works very well.\n我们构建了语料库。 ||| We built a corpus.\n模型需要大量数据。 ||| The system needs a lot of data.\n分词是预处理步骤。 ||| Tokenization is a preprocessing step.',
    s => {
      const [gLines, pLines] = splitTwoBlocks(req(s).split('\n'))
      if (gLines.length > 50) fail('术语表过大：最多 50 条术语')
      if (pLines.length > 500) fail('句对过多：最多 500 对')
      const terms = []
      gLines.forEach((line, i) => {
        const idx = line.search(/[=＝]/)
        if (idx < 0) fail('术语表第 ' + (i + 1) + ' 行缺少等号，应为「源术语=译术语」：' + preview(line, 20))
        const src = line.slice(0, idx).trim(), tgt = line.slice(idx + 1).trim()
        if (!src || !tgt) fail('术语表第 ' + (i + 1) + ' 行格式有误，应为「源术语=译术语」且两侧不能为空')
        if (charLen(src) > 30 || charLen(tgt) > 50) fail('术语表第 ' + (i + 1) + ' 行的术语过长（源术语不超过 30 字，译术语不超过 50 字）')
        const old = terms.find(t => t.src === src)
        if (old && old.tgt !== tgt) fail('术语「' + src + '」出现不同译法（第 ' + old.line + ' 行与第 ' + (i + 1) + ' 行）')
        if (!old) terms.push({ src, tgt, line: i + 1 })
      })
      const pairs = pLines.map((line, i) => parsePairLine(line, i + 1))
      const out = ['术语数：' + terms.length + '，句对数：' + pairs.length]
      for (const { src, tgt } of terms) {
        const hitIdx = []
        for (let i = 0; i < pairs.length; i++) if (hasTerm(pairs[i][0], src)) hitIdx.push(i)
        if (!hitIdx.length) { out.push(src + ' → ' + tgt + '：源句命中 0 句（语料中未出现）'); continue }
        const missing = hitIdx.filter(i => !hasTerm(pairs[i][1], tgt))
        const ok = hitIdx.length - missing.length
        out.push(src + ' → ' + tgt + '：源句命中 ' + hitIdx.length + ' 句，译法命中 ' + ok + ' 句，一致率 ' + pct(ok, hitIdx.length) + '%')
        if (!missing.length) out.push('  缺失：无')
        else {
          for (const i of missing.slice(0, 3)) out.push('  缺失：第 ' + (i + 1) + ' 对「' + pairs[i][0] + '」 ||| ' + pairs[i][1])
          if (missing.length > 3) out.push('  …其余 ' + (missing.length - 3) + ' 对缺失未列出')
        }
      }
      return out.join('\n')
    })

  // ---- 47. 句对转 CSV ----
  reg('corpus-pairs-csv', '句对转 CSV',
    '把「源句 ||| 译句」格式的平行句对（每行一对，空行忽略，最多 2000 对）转换为带表头的 CSV，表头为「源句,译句」；字段含逗号或双引号时自动加双引号并把双引号转义为两个双引号。',
    '今天天气很好。 ||| The weather is nice today.\n他说：“你好，世界！” ||| He said, "Hello, world!"\n价格是 1,000 元 ||| The price is 1,000 yuan.',
    s => {
      const pairs = parsePairs(req(s), 2000)
      const esc = x => /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x
      const out = ['源句,译句']
      for (const [a, b] of pairs) out.push(esc(a) + ',' + esc(b))
      return out.join('\n')
    })

  // ---- 48. 行级对齐差异 ----
  reg('corpus-line-diff', '行级对齐差异',
    '对齐两份文本的行级差异：空行前为旧版、空行后为新版（每行一条，去掉首尾空白后比较，空行只作分隔）；按最长公共子序列输出「=」相同行、「-」仅旧版有、「+」仅新版有，首行汇总相同/删除/新增行数及修改块、纯新增块、纯删除块数量；每组最多 800 行。',
    '春天来了。\n万物复苏。\n我们一起去公园散步。\n晚上回到家。\n\n春天来了。\n万物复苏，百花齐放。\n我们一起去公园散步。\n晚上回到家，大家都累了。',
    s => {
      const [A, B] = splitTwoBlocks(req(s).split('\n'))
      const n = A.length, m = B.length
      if (n > 800 || m > 800) fail('每组最多 800 行，当前旧版 ' + n + ' 行、新版 ' + m + ' 行，请分批处理')
      const W = m + 1
      const dp = new Int32Array((n + 1) * W)
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          if (A[i] === B[j]) dp[i * W + j] = dp[(i + 1) * W + j + 1] + 1
          else dp[i * W + j] = Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1])
        }
      }
      const ops = []
      let i = 0, j = 0, eq = 0, del = 0, add = 0
      while (i < n && j < m) {
        if (A[i] === B[j]) { ops.push(['=', A[i]]); eq++; i++; j++ }
        else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { ops.push(['-', A[i]]); del++; i++ }
        else { ops.push(['+', B[j]]); add++; j++ }
      }
      while (i < n) { ops.push(['-', A[i++]]); del++ }
      while (j < m) { ops.push(['+', B[j++]]); add++ }
      let modHunks = 0, addHunks = 0, delHunks = 0
      for (let k = 0; k < ops.length;) {
        if (ops[k][0] === '=') { k++; continue }
        let minus = 0, plus = 0
        while (k < ops.length && ops[k][0] !== '=') { if (ops[k][0] === '-') minus++; else plus++; k++ }
        if (minus && plus) modHunks++
        else if (plus) addHunks++
        else delHunks++
      }
      const out = ['# 相同 ' + eq + ' 行，删除 ' + del + ' 行，新增 ' + add + ' 行；修改块 ' + modHunks + ' 处，纯新增块 ' + addHunks + ' 处，纯删除块 ' + delHunks + ' 处']
      for (const [op, line] of ops) out.push(op + ' ' + line)
      return out.join('\n')
    })

  // ---- 49. 乱序句对还原 ----
  function hungarian (cost) {
    const n = cost.length
    const u = new Float64Array(n + 1), v = new Float64Array(n + 1)
    const p = new Int32Array(n + 1), way = new Int32Array(n + 1)
    for (let i = 1; i <= n; i++) {
      p[0] = i
      let j0 = 0
      const minv = new Float64Array(n + 1).fill(Infinity)
      const used = new Uint8Array(n + 1)
      do {
        used[j0] = 1
        const i0 = p[j0]
        let delta = Infinity, j1 = 0
        for (let j = 1; j <= n; j++) {
          if (used[j]) continue
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
          if (cur < minv[j] - 1e-12) { minv[j] = cur; way[j] = j0 }
          if (minv[j] < delta - 1e-12) { delta = minv[j]; j1 = j }
        }
        for (let j = 0; j <= n; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta }
          else minv[j] -= delta
        }
        j0 = j1
      } while (p[j0] !== 0)
      do {
        const j1 = way[j0]
        p[j0] = p[j1]
        j0 = j1
      } while (j0)
    }
    const ans = new Int32Array(n)
    for (let j = 1; j <= n; j++) ans[p[j] - 1] = j - 1
    return ans
  }
  reg('corpus-align-shuffle', '乱序句对还原',
    '按句长比例还原被打乱的平行句对：空行前为按顺序排列的源句，空行后为顺序被打乱的译句（每行一句，两组行数须相同且最多 80 对）；用匈牙利算法求总偏差最小的配对（偏差＝|ln((译句字符数/源句字符数)/整体比例)|），按源句顺序输出「源句 ||| 译句」并标注原译句序号与偏差。',
    '你好。\n今天天气很好，去公园吧。\n感谢大家一直以来对我们工作的支持与帮助。\n会议改到明天下午在二楼会议室举行。\n\nThe weather is nice today. Let\'s go to the park.\nHello.\nThe meeting is moved to the second-floor meeting room tomorrow afternoon.\nThank you all for your continuous support and help in our work.',
    s => {
      const [A, B] = splitTwoBlocks(req(s).split('\n'))
      if (A.length !== B.length) fail('两组句数不一致：第一组 ' + A.length + ' 句，第二组 ' + B.length + ' 句，无法一一还原')
      const n = A.length
      if (n > 80) fail('句对过多：最多 80 对，当前 ' + n + ' 对')
      const ls = A.map(charLen), lt = B.map(charLen)
      const sumS = ls.reduce((a, b) => a + b, 0), sumT = lt.reduce((a, b) => a + b, 0)
      const R = sumT / sumS
      const cost = ls.map(a => lt.map(b => Math.abs(Math.log((b / a) / R))))
      const ans = hungarian(cost)
      let total = 0
      for (let i = 0; i < n; i++) total += cost[i][ans[i]]
      const out = ['# 还原 ' + n + ' 对，总偏差 ' + fmt(total, 3) + '，平均偏差 ' + fmt(total / n, 4)]
      for (let i = 0; i < n; i++) {
        const j = ans[i]
        out.push((i + 1) + '. ' + A[i] + ' ||| ' + B[j] + ' （译句原序号 ' + (j + 1) + '，偏差 ' + cost[i][j].toFixed(3) + '）')
      }
      return out.join('\n')
    })

  // ---- 50. 译文数字核对 ----
  function canonNum (tok) {
    const parts = tok.replace(/,/g, '').split('.')
    const i = parts[0].replace(/^0+(?=\d)/, '')
    const f = (parts[1] || '').replace(/0+$/, '')
    return f ? i + '.' + f : i
  }
  function cmpDecimal (a, b) {
    const [ai, af = ''] = a.split('.'), [bi, bf = ''] = b.split('.')
    if (ai.length !== bi.length) return ai.length - bi.length
    if (ai !== bi) return ai < bi ? -1 : 1
    const n = Math.max(af.length, bf.length)
    const ap = af.padEnd(n, '0'), bp = bf.padEnd(n, '0')
    return ap < bp ? -1 : ap > bp ? 1 : 0
  }
  function extractNums (text) {
    const m = text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g) || []
    return m.map(canonNum)
  }
  reg('corpus-pair-numbers', '译文数字核对',
    '核对平行句对中的数字是否一致：每行一对「源句 ||| 译句」（空行忽略，最多 1000 对）；提取两侧阿拉伯数字（不含正负号，含小数与千分位，3.10 与 3.1、1,000 与 1000 视为相同），比较两侧数字多重集合，列出最多 20 对不一致明细并汇总一致率。',
    '2024 年公司营收增长了 12.5%，达到 1,200 万元。 ||| In 2024, revenue grew by 12.5% to 12 million yuan.\n项目于 3 月 15 日启动，共有 20 人参加。 ||| The project started on March 15 with 25 participants.\n价格是 1,000 元。 ||| The price is 1000 yuan.\n本次会议没有提到数字。 ||| No numbers were mentioned in this meeting.',
    s => {
      const pairs = parsePairs(req(s), 1000)
      let ok = 0, none = 0, bad = 0
      const badRows = []
      for (let i = 0; i < pairs.length; i++) {
        const sn = extractNums(pairs[i][0]), tn = extractNums(pairs[i][1])
        if (!sn.length && !tn.length) { ok++; none++; continue }
        const ss = sn.slice().sort(cmpDecimal).join('|'), ts = tn.slice().sort(cmpDecimal).join('|')
        if (ss === ts) ok++
        else {
          bad++
          if (badRows.length < 20) {
            badRows.push('  第 ' + (i + 1) + ' 对：源 [' + sn.slice().sort(cmpDecimal).join(', ') + '] / 译 [' + tn.slice().sort(cmpDecimal).join(', ') + ']')
            badRows.push('    源：' + pairs[i][0])
            badRows.push('    译：' + pairs[i][1])
          }
        }
      }
      const n = pairs.length
      const out = ['句对数：' + n, '数字一致：' + ok + ' 对（其中两侧均无数字 ' + none + ' 对）', '数字不一致：' + bad + ' 对，一致率 ' + pct(ok, n) + '%（按全部句对计）']
      if (!bad) out.push('全部句对数字一致。')
      else {
        out.push('不一致明细：')
        out.push(...badRows)
        if (bad > 20) out.push('  …其余 ' + (bad - 20) + ' 对未列出')
      }
      return out.join('\n')
    })

  // ======================= 五、Node 自测 =======================
  function selfTest () {
    let passed = 0
    const failures = []
    function ok (cond, name, detail) {
      if (cond) passed++
      else failures.push(name + (detail ? '：\n' + detail : ''))
    }
    const has = (...subs) => out => {
      const miss = subs.filter(s => !out.includes(s))
      return miss.length ? '缺少片段：' + miss.join(' / ') : ''
    }
    const nLines = n => out => out.split('\n').length === n ? '' : '期望 ' + n + ' 行，实际 ' + out.split('\n').length + ' 行'
    const all = (...fns) => out => {
      for (const f of fns) { const m = f(out); if (m) return m }
      return ''
    }
    const sampleChecked = new Set()
    function good (id, input, expected, label) {
      const t = local[id]
      if (!t) { ok(false, '[' + id + '] 未注册'); return }
      if (typeof input === 'string' && input === t.sample) sampleChecked.add(id)
      let out
      try { out = t.actions['处理'](input) } catch (e) { ok(false, '[' + id + '] ' + label + ' 意外报错', e.message); return }
      ok(typeof out === 'string' && out.trim().length > 0, '[' + id + '] ' + label + ' 返回非空字符串')
      if (typeof out !== 'string') return
      ok(!/NaN|Infinity|undefined/.test(out), '[' + id + '] ' + label + ' 输出不含 NaN/Infinity/undefined', out)
      if (expected instanceof RegExp) ok(expected.test(out), '[' + id + '] ' + label + ' 匹配 ' + expected, '实际输出：\n' + out)
      else if (typeof expected === 'function') {
        let msg
        try { msg = expected(out) } catch (e) { msg = e.message }
        ok(!msg, '[' + id + '] ' + label + ' 输出不符合预期', (msg || '') + '\n实际输出：\n' + out)
      } else ok(out === expected, '[' + id + '] ' + label + ' 输出精确匹配', '期望：\n' + expected + '\n实际：\n' + out)
    }
    function bad (id, input, re, label) {
      const t = local[id]
      if (!t) { ok(false, '[' + id + '] 未注册'); return }
      let err = null, out
      try { out = t.actions['处理'](input) } catch (e) { err = e }
      if (!err) { ok(false, '[' + id + '] ' + label + ' 应抛出错误', '却返回：' + String(out).slice(0, 60)); return }
      const msg = String(err.message || '')
      ok(/[\u4e00-\u9fff]/.test(msg), '[' + id + '] ' + label + ' 错误信息含中文', msg)
      if (re) ok(re.test(msg), '[' + id + '] ' + label + ' 错误信息匹配 ' + re, msg)
    }

    // ---------- 5.1 结构检查 ----------
    const EXPECTED_IDS = ['corpus-mojibake', 'corpus-html-text', 'corpus-mask', 'corpus-near-dedup', 'corpus-length-filter',
      'corpus-noise-filter', 'corpus-punct', 'corpus-cjk-space', 'corpus-t2s', 'corpus-reflow', 'corpus-page-noise', 'corpus-cn-num',
      'corpus-paren-strip', 'corpus-dialogue-merge', 'corpus-sent-split', 'corpus-sent-stats', 'corpus-clause', 'corpus-sent-type',
      'corpus-connectives', 'corpus-dialogue-stats', 'corpus-repeat-ngram', 'corpus-quotes', 'corpus-para-stats', 'corpus-pos-stats',
      'corpus-particle', 'corpus-sentiment', 'corpus-punct-stats', 'corpus-freq', 'corpus-char-freq', 'corpus-ngram', 'corpus-stopwords',
      'corpus-vocab-profile', 'corpus-char-diversity', 'corpus-collocation', 'corpus-glossary', 'corpus-oov', 'corpus-tokenize',
      'corpus-docfreq', 'corpus-kwic', 'corpus-abbr', 'corpus-align-len', 'corpus-align-sim', 'corpus-pair-qc', 'corpus-tmx',
      'corpus-pair-dedup', 'corpus-gloss-check', 'corpus-pairs-csv', 'corpus-line-diff', 'corpus-align-shuffle', 'corpus-pair-numbers']
    const ids = Object.keys(local)
    ok(ids.length === 50, '恰好注册 50 个工具', '实际 ' + ids.length + ' 个')
    ok(JSON.stringify(ids) === JSON.stringify(EXPECTED_IDS), '工具清单与设计顺序一致')
    ok(new Set(ids.map(id => local[id].name)).size === 50, '工具中文名不重复')
    ok(ids.every(id => /^corpus-[a-z0-9-]+$/.test(id)), '所有 id 以 corpus- 开头且只含小写字母、数字、连字符')
    ok(ids.every(id => local[id].cat === 'text'), '所有工具注册到 text 分类')
    ok(ids.every(id => {
      const t = local[id], ks = Object.keys(t.actions)
      return ks.length === 1 && ks[0] === '处理' && typeof t.actions['处理'] === 'function'
    }), '每个工具只有「处理」一个动作')
    ok(ids.every(id => typeof local[id].desc === 'string' && local[id].desc.trim().length >= 12), '每个工具都有中文说明')
    ok(ids.every(id => typeof local[id].sample === 'string' && local[id].sample.trim().length > 0), '每个工具都有非空示例')
    ok(T2S.size > 1000, '繁简对照表规模充足', '实际 ' + T2S.size)
    ok(STOPWORDS.size >= 150, '停用词表规模充足', '实际 ' + STOPWORDS.size)
    ok(new Set(POS_WORDS).size === POS_WORDS.length && new Set(NEG_WORDS).size === NEG_WORDS.length, '情感词表无重复词')
    ok(POS_WORDS.every(w => !NEG_WORDS.includes(w)), '正面词表与负面词表不重叠')
    ok(PAGE_NO.every(re => re instanceof RegExp) && PUNCT_GROUPS.length === 12, '内部常量完整')

    // ---------- 5.2 通用边界：空、空白、非字符串、超长 ----------
    const huge = '汉'.repeat(MAX_INPUT + 1)
    for (const id of ids) {
      bad(id, '', /输入为空/, '空字符串')
      bad(id, '   \n\t  ', /输入为空/, '纯空白')
      bad(id, null, /必须是文本字符串/, 'null 输入')
      bad(id, undefined, /必须是文本字符串/, 'undefined 输入')
      bad(id, 12345, /必须是文本字符串/, '数字输入')
      bad(id, { text: 'x' }, /必须是文本字符串/, '对象输入')
      bad(id, huge, /输入过长：最多 100000 个字符/, '超过 100000 字符')
      // 恰好 100000 字符的普通文本不应因长度被拒绝（允许因格式校验报中文错误）
      let err = null
      try { local[id].actions['处理']('汉'.repeat(MAX_INPUT)) } catch (e) { err = e }
      ok(!err || (/[\u4e00-\u9fff]/.test(err.message) && !/输入过长/.test(err.message)), '[' + id + '] 恰好 100000 字符不报输入过长')
    }

    // ---------- 5.3 清洗类 14 个 ----------
    good('corpus-mojibake', local['corpus-mojibake'].sample, '我们喜欢中文测试。\n你好，世界。', '示例')
    good('corpus-mojibake', '\uFFFD\uFFFD', '（清理后没有剩余内容）', '仅替换符')
    good('corpus-mojibake', 'café déjà vu', 'café déjà vu', '正常 Latin-1 不改动')
    good('corpus-mojibake', 'Ã©tude', 'étude', '两字节乱码')
    good('corpus-mojibake', '你好\uFFFD世界', '你好世界', '删除替换符')
    good('corpus-mojibake', '正常文本，没有乱码。', '正常文本，没有乱码。', '干净文本保持不变')
    good('corpus-mojibake', 'æ–‡', '文', '单字乱码')

    good('corpus-html-text', local['corpus-html-text'].sample, '标题\n第一段 内容 & 说明。\n第二段\n换行!', '示例')
    good('corpus-html-text', '<div>只有标签</div>', '只有标签', '单层标签')
    good('corpus-html-text', '<p>a &lt; b &amp;&amp; c &gt; d &#x4E2D;&#25991;</p><!-- hidden -->', 'a < b && c > d 中文', '实体与注释')
    good('corpus-html-text', '<script>var a=1', '（未提取到正文）', '未闭合 script')
    good('corpus-html-text', 'a < b 且 c > d', 'a < b 且 c > d', '数学符号不当标签')
    good('corpus-html-text', '<style>.a{color:red}</style><p>正文</p>', '正文', 'style 整块删除')

    good('corpus-mask', local['corpus-mask'].sample, '联系人：张老师（[手机号]），邮箱 [邮箱]。\n身份证：[身份证号]，银行卡：[银行卡号]。\n详情见 [链接] 。', '示例')
    good('corpus-mask', '身份证 11010119900307123X，手机 +86 13800138000，网址 www.example.com/a?b=1. 结束', '身份证 [身份证号]，手机 [手机号]，网址 [链接]. 结束', 'X 结尾身份证与 +86')
    good('corpus-mask', '没有敏感信息', '没有敏感信息', '无敏感信息')
    good('corpus-mask', '普通数字 1234567890123456。', '普通数字 [银行卡号]。', '纯数字银行卡')
    good('corpus-mask', '电话 13800138000。', '电话 [手机号]。', '手机号')

    good('corpus-near-dedup', local['corpus-near-dedup'].sample, '今天天气真好！\n我们出发吧。\nHello World!', '示例')
    good('corpus-near-dedup', '——\n……\n——', '——\n……', '纯符号行按原文保留')
    good('corpus-near-dedup', 'ＡＢＣ\nabc\nABC！', 'ＡＢＣ', '全半角与大小写')
    good('corpus-near-dedup', 'a\na\na', 'a', '重复三次')

    good('corpus-length-filter', local['corpus-length-filter'].sample, '春天来了。', '示例')
    good('corpus-length-filter', '0,0\n好\n很好\n非常好！', '好\n很好\n非常好！', '最长写 0 不限')
    good('corpus-length-filter', '5,0\n短\n很长很长很长很长很长', '很长很长很长很长很长', '仅最短限制')
    good('corpus-length-filter', '5,8\n短\n短', '（没有符合字数范围的句子）', '全部过滤')
    bad('corpus-length-filter', '5\n句子', /首行格式有误/, '缺少逗号')
    bad('corpus-length-filter', '5,3\n句子', /最长字数不能小于最短字数/, '范围倒置')
    bad('corpus-length-filter', '2,6\n  \n ', /请在首行/, '缺少正文')
    bad('corpus-length-filter', '10001,0\n句子', /最短字数不能超过 10000/, '最短过大')
    bad('corpus-length-filter', '1,10001\n句子', /最长字数不能超过 10000/, '最长过大')
    bad('corpus-length-filter', '2-6\n句子', /首行格式有误/, '分隔符错误')

    good('corpus-noise-filter', local['corpus-noise-filter'].sample, '今日大盘全线飘红，成交额突破万亿。\nOK 好的！！！', '示例')
    good('corpus-noise-filter', '1\n纯汉字\nabc123\n汉字！', '纯汉字\nabc123', '占比 1')
    good('corpus-noise-filter', '0\n!!!\nabc', '!!!\nabc', '占比 0')
    good('corpus-noise-filter', '0.9\n!!!', '（没有通过占比筛选的行）', '全部被过滤')
    bad('corpus-noise-filter', 'abc\n句子', /首行占比下限格式有误/, '非数字阈值')
    bad('corpus-noise-filter', '1.5\n句子', /首行占比下限格式有误/, '阈值越界')
    bad('corpus-noise-filter', '0.5', /请在首行占比下限后输入至少一行语料/, '缺少正文')

    good('corpus-punct', local['corpus-punct'].sample, '今天天气不错，我们去公园（北门）集合吧！票价 12.5 元，共 1,000 人。\nHello, world! (test)\n你好，世界！', '示例')
    good('corpus-punct', '等等...这是真的吗??? 价格3.14元,时间12:30,共1,000个.', '等等……这是真的吗？？？价格3.14元，时间12:30，共1,000个。', '连续问号与省略号')
    good('corpus-punct', '第一句.第二句!第三句?第四句:第五句;第六句', '第一句。第二句！第三句？第四句：第五句；第六句', '无空格句间标点')
    good('corpus-punct', '中文(abc)测试 and (中文)', '中文（abc）测试 and（中文）', '圆括号成对转换')
    good('corpus-punct', '...', '……', '仅省略号')
    good('corpus-punct', 'Hello, world! (test)', 'Hello, world! (test)', '纯英文不改动')
    good('corpus-punct', '中文(abc)测试 and (中文) and （已有）！', '中文（abc）测试 and（中文）and（已有）！', '已有全角括号保持')
    good('corpus-punct', '这是一个句子... 后面还有.', '这是一个句子……后面还有。', '省略号后空格清理')

    good('corpus-cjk-space', local['corpus-cjk-space'].sample, '使用 Python3 处理 100 条数据，效果很好! 我们今天学习 GPT-4o 模型。\n价格是 １００ 元，请查收。', '示例')
    good('corpus-cjk-space', '中文A1测试B2结束', '中文 A1 测试 B2 结束', '中英数字混排')
    good('corpus-cjk-space', '你 好 ， 世 界 ！\n\nHello   world\tfoo', '你好，世界！\nHello world foo', '空格与空行')
    good('corpus-cjk-space', '，。！', '，。！', '仅标点')
    good('corpus-cjk-space', 'A1中文B2', 'A1 中文 B2', '英文开头')

    good('corpus-t2s', local['corpus-t2s'].sample, '我们在后台讨论繁体字与简体字的转换，发现风、云、龙、电脑、网络都可以对应；面条与头发的「发」也能转换。', '示例')
    good('corpus-t2s', '繁體中文轉換測試：資料庫、軟體、硬體、網路、伺服器。', '繁体中文转换测试：资料库、软体、硬体、网路、伺服器。', '常用繁体')
    good('corpus-t2s', '简体保持不变：后发制人、里面、面条。', '简体保持不变：后发制人、里面、面条。', '简体不变')
    good('corpus-t2s', '鬧鐘、憂鬱、慾望、捲髮、紮實、老闆', '闹钟、忧郁、欲望、卷发、扎实、老板', '补充常用字')
    good('corpus-t2s', 'ABC 123 繁體', 'ABC 123 繁体', '非汉字保持')
    good('corpus-t2s', '這是一個測試，我們需要學習如何使用這個工具來處理資料。', '这是一个测试，我们需要学习如何使用这个工具来处理资料。', '處与資料')
    good('corpus-t2s', '醫療院所提供健康檢查與疾病預防服務，會計師負責稅務申報。', '医疗院所提供健康检查与疾病预防服务，会计师负责税务申报。', '醫療與稅務')
    good('corpus-t2s', '他從國外回來，帶了許多禮物送給朋友，大家都很高興。', '他从国外回来，带了许多礼物送给朋友，大家都很高兴。', '禮物與高興')
    good('corpus-t2s', '勝利的消息傳來，隊伍與觀眾都沸騰了，聲勢浩大。', '胜利的消息传来，队伍与观众都沸腾了，声势浩大。', '勝隊聲勢')

    good('corpus-reflow', local['corpus-reflow'].sample, '近年来，人工智能技术发展迅速。它已经应用于多个领域。\n这是第二段，仍在继续。\nThe quick computation works.\nHello world.', '示例')
    good('corpus-reflow', '第一行没有标点\n第二行结束。\n第三行', '第一行没有标点第二行结束。\n第三行', '续行与末行')
    good('corpus-reflow', '最后一行没有标点', '最后一行没有标点', '单行')
    good('corpus-reflow', '这个词是 compu-\ntation 的。', '这个词是 computation 的。', '英文断词连字符')
    good('corpus-reflow', '第一句！\n第二句？\n第三句。', '第一句！\n第二句？\n第三句。', '句末标点换行')

    good('corpus-page-noise', local['corpus-page-noise'].sample, '第一章 统计学习基础\n模型泛化能力是衡量学习算法性能的重要指标。\n正则化通过约束参数降低过拟合风险。', '示例')
    good('corpus-page-noise', '3\n- 12 -\nPage 3 of 8\n第 2 页 共 10 页\n2 / 10\n正文一\n正文一\n正文一\n正文二', '正文二', '多种页码与重复页眉')
    good('corpus-page-noise', '2\n第 1 页\n- 2 -', '（清理后没有剩余正文）', '全部清理')
    bad('corpus-page-noise', '1\n正文', /重复阈值 N 须为 2 到 20 之间的整数/, '阈值过小')
    bad('corpus-page-noise', '21\n正文', /重复阈值 N 须为 2 到 20 之间的整数/, '阈值过大')
    bad('corpus-page-noise', 'abc\n正文', /首行请填写重复阈值 N/, '非整数阈值')
    bad('corpus-page-noise', '2', /请在首行重复阈值后输入至少一行正文/, '缺少正文')

    good('corpus-cn-num', local['corpus-cn-num'].sample, '321\n10005\n250\n3.14\n12.5%\n-2.5\n2024\n-3%', '示例')
    good('corpus-cn-num', '零\n十\n十五\n二十\n一百零五\n一千二\n一百二十三万四千五百六十七\n一万零三\n一亿零五万三千\n十万\n一百万\n一万亿\n三点零五\n百分之百\n百分之零点五\n负零\n一亿二\n三万五\n两万五千\n一百十\n一二三',
      '0\n10\n15\n20\n105\n1200\n1234567\n10003\n100053000\n100000\n1000000\n1000000000000\n3.05\n100%\n0.5%\n0\n120000000\n35000\n25000\n110\n123', '多种读法')
    good('corpus-cn-num', '千\n百二十', '1000\n120', '百千开头')
    bad('corpus-cn-num', '一百百', /不是合法的中文数字/, '重复单位')
    bad('corpus-cn-num', '十十', /不是合法的中文数字/, '连续十')
    bad('corpus-cn-num', '三点', /「点」后缺少小数部分/, '缺少小数')
    bad('corpus-cn-num', '点五', /「点」前缺少整数部分/, '缺少整数')
    bad('corpus-cn-num', 'abc', /含有不支持的字符/, '非法字符')
    bad('corpus-cn-num', '负负一', /只能在开头出现一次/, '重复负号')
    bad('corpus-cn-num', '一亿亿', /数值超出支持范围/, '数值过大')
    bad('corpus-cn-num', '一二三\n好四', /第 2 行不是合法的中文数字/, '第二行错误定位')

    good('corpus-paren-strip', local['corpus-paren-strip'].sample, '李白，字太白。诗人，代表作有《静夜思》。\n深度学习改变了自然语言处理。\n未闭合的括号（如本行不会删除，但成对的会删除', '示例')
    good('corpus-paren-strip', '外层（内层[嵌套]结束）保留', '外层保留', '嵌套括号')
    good('corpus-paren-strip', '（全部内容）', '（去除括号内容后没有剩余文字）', '全部为括号内容')
    good('corpus-paren-strip', '只有右括号)保留', '只有右括号)保留', '孤立右括号')
    good('corpus-paren-strip', '【甲】〔乙〕［丙］(丁)', '（去除括号内容后没有剩余文字）', '全部括号类型')
    good('corpus-paren-strip', '保留（甲）和(乙)和【丙】和〔丁〕和［戊］和(己)', '保留和和和和和', '六种括号')

    good('corpus-dialogue-merge', local['corpus-dialogue-merge'].sample, '小明：你来了。我等你好久了。\n小红：抱歉，路上堵车。下次我早点出门。\n小明：没关系。\n\n小明：我们开始吧。今天先讨论语料清洗。', '示例')
    good('corpus-dialogue-merge', 'A: hello\nA: world\nB: ok', 'A：hello world\nB：ok', '英文冒号与空格')
    good('corpus-dialogue-merge', '  \n甲：一\n\n\n甲：二\n乙：三', '甲：一\n\n甲：二\n乙：三', '多空行折叠为场景分隔')
    good('corpus-dialogue-merge', '甲：你好。\n甲：再见。', '甲：你好。再见。', '中文标点不补空格')
    bad('corpus-dialogue-merge', '小明 你好', /不是「说话人：内容」格式/, '缺少冒号')
    bad('corpus-dialogue-merge', '小明：', /冒号后缺少发言内容/, '缺少内容')
    bad('corpus-dialogue-merge', '：你好', /不是「说话人：内容」格式/, '缺少说话人')

    // ---------- 5.4 语句分析类 13 个 ----------
    good('corpus-sent-split', local['corpus-sent-split'].sample, '今天天气真好！\n我们去公园吧。\n你觉得怎么样？\n“非常好！”\n她说。\nDr. Smith paid 3.14 dollars.\nIt works!\n最后一句没有标点', '示例')
    good('corpus-sent-split', '没有标点', '没有标点', '无标点')
    good('corpus-sent-split', '你好。。世界！？结束', '你好。。\n世界！？\n结束', '连续终止符')
    good('corpus-sent-split', 'Version 2.0 is out. Mr. Li agrees; however, he waits.', 'Version 2.0 is out.\nMr. Li agrees;\nhowever, he waits.', '英文小数与缩写')
    good('corpus-sent-split', '“好。”他说。', '“好。”\n他说。', '右引号跟随前句')

    good('corpus-sent-stats', local['corpus-sent-stats'].sample, `句数：4
总字数：32
平均句长：8 字
最短句长：2 字
最长句长：20 字
中位句长：5 字
句长分布：
  ≤10 字：3 句（75.0%）
  11–20 字：1 句（25.0%）
  21–30 字：0 句（0.0%）
  31–50 字：0 句（0.0%）
  >50 字：0 句（0.0%）
最长句：春风轻轻地吹过田野，带来了泥土和青草的气息！`, '示例')
    good('corpus-sent-stats', '短。长一点。', has('句数：2', '总字数：4', '平均句长：2 字', '中位句长：2 字', '最长句：长一点。'), '偶数句中位')
    good('corpus-sent-stats', '一句。', has('句数：1', '平均句长：2 字', '≤10 字：1 句（100.0%）'), '单句')

    good('corpus-clause', local['corpus-clause'].sample, `句数：3
分句总数：6
平均每句分句数：2
平均分句字数：4.83 字
最长分句：你准备好了吗？（6 字）
每句分句数分布：
  1 个：1 句（33.3%）
  2 个：1 句（33.3%）
  3 个：1 句（33.3%）
  4 个：0 句（0.0%）
  5 个及以上：0 句（0.0%）`, '示例')
    good('corpus-clause', '！！！', '（没有可统计的分句）', '无分句')
    good('corpus-clause', '时间 12:30 开始，地点：三楼，请准时。', has('分句总数：4', '最长分句：时间 12:30 开始（8 字）'), '数字间冒号不切分')

    good('corpus-sent-type', local['corpus-sent-type'].sample, `句子总数：5
陈述句：1 句（20.0%），平均句长：4 字
疑问句：1 句（20.0%），平均句长：6 字
感叹句：1 句（20.0%），平均句长：3 字
感叹疑问句：1 句（20.0%），平均句长：3 字
其他句：1 句（20.0%），平均句长：8 字`, '示例')
    good('corpus-sent-type', '真的吗？！', has('感叹疑问句：1 句（100.0%）'), '感叹疑问')
    good('corpus-sent-type', '你好；', has('陈述句：1 句（100.0%）'), '分号结尾归陈述')

    good('corpus-connectives', local['corpus-connectives'].sample, `句子数：5
连接词总命中：6 次（每百句 120.0 次）
转折：2 次（每百句 40.0 次）：但是 1、虽然 1
因果：2 次（每百句 40.0 次）：因为 1、所以 1
条件：0 次（每百句 0.0 次）
递进：0 次（每百句 0.0 次）
并列：1 次（每百句 20.0 次）：此外 1
举例：1 次（每百句 20.0 次）：例如 1
顺序：0 次（每百句 0.0 次）
总结：0 次（每百句 0.0 次）`, '示例')
    good('corpus-connectives', '综上所述，与此同时，他不但努力而且坚持。', has('连接词总命中：4 次（每百句 400.0 次）', '递进：2 次（每百句 200.0 次）：不但 1、而且 1', '并列：1 次（每百句 100.0 次）：与此同时 1', '总结：1 次（每百句 100.0 次）：综上所述 1'), '长词优先不重复计数')
    good('corpus-connectives', '没有任何连接词。', has('连接词总命中：0 次（每百句 0.0 次）', '转折：0 次（每百句 0.0 次）'), '无连接词')

    good('corpus-dialogue-stats', local['corpus-dialogue-stats'].sample, `总轮次：5
说话人数：2
最长单轮：小红（7 字）下次我早点出门。
各人发言：
小明：3 轮（60.0%），12 字，平均 4 字/轮
小红：2 轮（40.0%），13 字，平均 6.5 字/轮`, '示例')
    good('corpus-dialogue-stats', '甲:你好\n乙:Hello world\n甲:再见', has('总轮次：3', '最长单轮：乙（10 字）Hello world', '甲：2 轮（66.7%），4 字，平均 2 字/轮', '乙：1 轮（33.3%），10 字，平均 10 字/轮'), '中文名与英文内容')
    bad('corpus-dialogue-stats', '甲 你好', /不是「说话人：内容」格式/, '缺少冒号')

    good('corpus-repeat-ngram', local['corpus-repeat-ngram'].sample, '出现至少 3 次的 4 字片段：共 1 个\n1. 认真学习\t4 次\t3 句', '示例')
    good('corpus-repeat-ngram', '没有重复的内容。', '（未发现出现至少 3 次的 4 字重复片段）', '无重复')
    good('corpus-repeat-ngram', 'abc abc abc，abc abc abc，abc abc abc。', '（未发现出现至少 3 次的 4 字重复片段）', '英文不计入')

    good('corpus-quotes', local['corpus-quotes'].sample, '今天的天气真好！\n是啊，适合出去走走。\n春风又绿江南岸。\n这也是引语。', '示例')
    good('corpus-quotes', '没有引号', '（未找到成对的引语）', '无引语')
    good('corpus-quotes', '“外层‘内层’结束”', '外层‘内层’结束\n内层', '嵌套引号')
    good('corpus-quotes', '“跨行\n引语”', '跨行 引语', '跨行引语')

    good('corpus-para-stats', local['corpus-para-stats'].sample, `段落数：3
句子总数：6
总字数：37
段均句数：2
段均字数：12.33
独句段：1 段（33.3%）
最长段：第 2 段（3 句，23 字）
最短段：第 3 段（1 句，6 字）
逐段明细：
  第 1 段：2 句，8 字
  第 2 段：3 句，23 字
  第 3 段：1 句，6 字`, '示例')
    good('corpus-para-stats', '只有一个段落。', has('段落数：1', '独句段：1 段（100.0%）', '  第 1 段：1 句，6 字'), '单段')
    good('corpus-para-stats', '第一段。\n\n\n\n第二段。', has('段落数：2', '段均字数：3', '独句段：2 段（100.0%）'), '多个空行视为一个分隔')

    good('corpus-pos-stats', local['corpus-pos-stats'].sample, `总词次：16，词种数：13
词性分布（8 种）：
  n：6 次（37.5%），高频词：语料(3)、中文、技术
  v：3 次（18.8%），高频词：对齐、清洗、热爱
  r：2 次（12.5%），高频词：我们(2)
  a：1 次（6.3%），高频词：准确
  c：1 次（6.3%），高频词：与
  d：1 次（6.3%），高频词：很
  u：1 次（6.3%），高频词：的
  w：1 次（6.3%），高频词：。`, '示例')
    good('corpus-pos-stats', '说/v 明/v 书/n', has('总词次：3，词种数：3', 'v：2 次（66.7%），高频词：明、说', 'n：1 次（33.3%），高频词：书'), '同词性高频词按码点排序')
    bad('corpus-pos-stats', '我们 热爱', /缺少词性标注/, '缺少斜杠')
    bad('corpus-pos-stats', '我们/r 热爱/', /缺少词性/, '斜杠后为空')
    bad('corpus-pos-stats', '/r', /缺少词本身/, '斜杠前为空')
    bad('corpus-pos-stats', '我们/1n', /词性格式有误/, '词性以数字开头')

    good('corpus-particle', local['corpus-particle'].sample, `句子数：6
句末语气词合计：5 次（每百句 83.3 次）
吧：2 次（占句子 33.3%），例：那就出发吧！
吗：1 次（占句子 16.7%），例：你准备好了吗？
呢：1 次（占句子 16.7%），例：你呢？
啊：1 次（占句子 16.7%），例：这件事真是让人感慨啊！`, '示例')
    good('corpus-particle', '今天天气不错。', has('句子数：1', '句末语气词合计：0 次（每百句 0.0 次）', '（未发现句末语气词）'), '无语气词')
    good('corpus-particle', '“你来了吗？”她问。', has('吗：1 次（占句子 50.0%），例：“你来了吗？”'), '右引号前语气词')
    good('corpus-particle', '这件事罢了。', has('罢了：1 次（占句子 100.0%）'), '双字语气词优先')

    good('corpus-sentiment', local['corpus-sentiment'].sample, `句子数：2
情感倾向：正面（得分 +3）
正面词命中：4 次 —— 喜欢 1、推荐 1、温暖 1、热情 1
负面词命中：1 次 —— 失望 1`, '示例')
    good('corpus-sentiment', '非常糟糕，太失望了！', '句子数：1\n情感倾向：负面（得分 -2）\n正面词命中：0 次\n负面词命中：2 次 —— 失望 1、糟糕 1', '负面')
    good('corpus-sentiment', '今天星期三。', has('情感倾向：中性（得分 0）', '正面词命中：0 次', '负面词命中：0 次'), '中性')

    good('corpus-punct-stats', local['corpus-punct-stats'].sample, `有效字数：32
标点总数：10（每百字 31.3 个）
逗号：2 次（20.0%），每百字 6.3 个
省略号：2 次（20.0%），每百字 6.3 个
破折号：2 次（20.0%），每百字 6.3 个
句号：1 次（10.0%），每百字 3.1 个
分号：1 次（10.0%），每百字 3.1 个
问号：1 次（10.0%），每百字 3.1 个
感叹号：1 次（10.0%），每百字 3.1 个`, '示例')
    good('corpus-punct-stats', '没有标点符号', has('有效字数：6', '标点总数：0（每百字 0.0 个）', '（未发现常用标点）'), '无标点')
    good('corpus-punct-stats', '“你好！”（测试）《书名》……——', has('标点总数：11（每百字 183.3 个）', '省略号：2 次（18.2%）', '破折号：2 次（18.2%）', '圆括号：2 次（18.2%）', '书名号：2 次（18.2%）', '引号：2 次（18.2%）'), '多种标点')

    // ---------- 5.5 词表类 13 个 ----------
    good('corpus-freq', local['corpus-freq'].sample, all(
      has('总词次：26，词种数：18', '语言\t5\t19.23%', '处理\t3\t11.54%', '自然\t3\t11.54%', '也\t1\t3.85%'),
      nLines(19)
    ), '示例')
    good('corpus-freq', 'a b a c b a', '总词次：6，词种数：3\na\t3\t50.00%\nb\t2\t33.33%\nc\t1\t16.67%', '简单词频')
    good('corpus-freq', Array.from({ length: 51 }, (_, i) => 'w' + i).join(' '), all(has('总词次：51，词种数：51', '（仅显示前 50 个，共 51 个不同词）'), nLines(52)), '超过 50 个只显示前 50')
    bad('corpus-freq', '长'.repeat(101), /超长词条/, '单词条过长')
    good('corpus-freq', Array(40000).fill('词').join(' '), has('总词次：40000，词种数：1', '词\t40000\t100.00%'), '40000 词次上限内可处理')
    bad('corpus-freq', Array(40001).fill('词').join(' '), /词次过多：最多 40000 个/, '超过词次上限')

    good('corpus-char-freq', local['corpus-char-freq'].sample, all(
      has('总汉字数：29，字种数：16', '前 10 字覆盖率：79.3%', '汉字\t次数\t占比', '吹\t7\t24.14%', '了\t4\t13.79%', '春\t3\t10.34%', '风\t3\t10.34%', '燕\t1\t3.45%'),
      nLines(19)
    ), '示例')
    good('corpus-char-freq', '天地玄黄，宇宙洪荒。', has('总汉字数：8，字种数：8', '前 10 字覆盖率：100.0%', '天\t1\t12.50%'), '八字各异')
    bad('corpus-char-freq', 'abc 123', /未找到汉字/, '无汉字')

    good('corpus-ngram', local['corpus-ngram'].sample, all(
      has('N=2，片段总数（含重复）：15，不同片段：10', '天天\t3', '天气\t3', '今天\t2', '气真\t1'),
      nLines(11)
    ), '示例')
    good('corpus-ngram', '4\n今天天气真好', has('N=4，片段总数（含重复）：3，不同片段：3', '今天天气\t1', '天气真好\t1'), 'N=4')
    good('corpus-ngram', '6\n一二三四五六七八', has('N=6，片段总数（含重复）：3'), 'N=6')
    good('corpus-ngram', '3\n你好', '（没有长度达到 3 的连续汉字片段）', '片段不足')
    bad('corpus-ngram', '1\n你好', /片段长度 N 须为 2 到 6 之间的整数/, 'N 过小')
    bad('corpus-ngram', '7\n你好', /片段长度 N 须为 2 到 6 之间的整数/, 'N 过大')
    bad('corpus-ngram', 'abc\n你好', /首行请填写片段长度 N/, 'N 非数字')

    good('corpus-stopwords', local['corpus-stopwords'].sample, '今天\n公园\n小路上\n散步\n心情\n愉快', '示例')
    good('corpus-stopwords', '的 了 我们 是 ， 。', '（全部为停用词）', '全部停用词')
    good('corpus-stopwords', '自然语言处理 是 很 好 的 技术', '自然语言处理\n好\n技术', '未分词长词原样保留')
    good('corpus-stopwords', '词 词 的 词', '词\n词\n词', '保留顺序与重复')

    good('corpus-vocab-profile', local['corpus-vocab-profile'].sample, `总词次：20，去重词条数：16
平均词长：2.19 字（按去重词条计）
只出现一次的词：12 个（75.0%）
最长词：自然语言处理（6 字）
词长分布：
  1 字：1 个（6.3%）
  2 字：14 个（87.5%）
  3 字：0 个（0.0%）
  4 字：0 个（0.0%）
  5 字及以上：1 个（6.3%）`, '示例')
    good('corpus-vocab-profile', '一 二 三 四 五 六', has('总词次：6，去重词条数：6', '平均词长：1 字（按去重词条计）', '只出现一次的词：6 个（100.0%）', '最长词：一（1 字）'), '单字词表')
    bad('corpus-vocab-profile', '甲'.repeat(51), /超过 50 字/, '词条过长')

    good('corpus-char-diversity', local['corpus-char-diversity'].sample, `总汉字数：29，字种数：16
用字比 TTR：0.5517
Guiraud 指数：2.97
孤字（仅出现 1 次）：12 个，占字种 75.0%
前 10 高频字：吹(7)、了(4)、春(3)、风(3)、子(1)、来(1)、柳(1)、树(1)、桃(1)、燕(1)（累计覆盖 79.3%）`, '示例')
    good('corpus-char-diversity', '天地玄黄', has('总汉字数：4，字种数：4', '用字比 TTR：1.0000', 'Guiraud 指数：2', '孤字（仅出现 1 次）：4 个，占字种 100.0%'), '四字各异')
    good('corpus-char-diversity', '天天向上', has('总汉字数：4，字种数：3', '用字比 TTR：0.7500', 'Guiraud 指数：1.5', '孤字（仅出现 1 次）：2 个，占字种 66.7%'), '重复字计入字频')
    good('corpus-char-diversity', '天天天天', has('总汉字数：4，字种数：1', '用字比 TTR：0.2500', 'Guiraud 指数：0.5', '孤字（仅出现 1 次）：0 个，占字种 0.0%'), '同字重复')
    bad('corpus-char-diversity', 'abc', /未找到汉字/, '无汉字')

    good('corpus-collocation', local['corpus-collocation'].sample, '总词次：26，相邻词对：25，重复词对（≥2 次）：2\n自然 语言\t3\t2.32\n语言 处理\t3\t2.32', '示例')
    good('corpus-collocation', '甲 乙 丙', has('重复词对（≥2 次）：0', '（没有出现至少 2 次的相邻词对）'), '无重复搭配')
    good('corpus-collocation', '甲 乙 甲 乙', '总词次：4，相邻词对：3，重复词对（≥2 次）：1\n甲 乙\t2\t0.58', '单组搭配 PMI')
    bad('corpus-collocation', '只有一个词', /至少需要两个词/, '只有一个词')

    good('corpus-glossary', local['corpus-glossary'].sample, '分词：把连续文本切分为词序列\n停用词：在检索或统计中被忽略的高频词\n语料库：按一定目的收集并整理的文本集合', '示例')
    good('corpus-glossary', '乙＝第二个\n甲=第一个\n乙=第二个', '甲：第一个\n乙：第二个', '全角等号与重复合并')
    bad('corpus-glossary', '模型=model\n模型=pattern', /术语「模型」存在不同释义（第 1 行与第 2 行）/, '释义冲突')
    bad('corpus-glossary', '没有等号的一行', /缺少等号/, '缺少等号')
    bad('corpus-glossary', '模型=', /两侧不能为空/, '释义为空')
    bad('corpus-glossary', '=模型', /两侧不能为空/, '术语为空')

    good('corpus-oov', local['corpus-oov'].sample, `词表规模：5 个词
语料总词次：12，词种数：10
词次覆盖率：50.0%（OOV 词次 6 次）
词种覆盖率：40.0%（OOV 词种 6 个）
OOV 排行（前 20）：
  人工\t1 次
  方向\t1 次
  是\t1 次
  智能\t1 次
  的\t1 次
  重要\t1 次`, '示例')
    good('corpus-oov', '甲\n乙\n\n甲 甲 乙', has('词次覆盖率：100.0%（OOV 词次 0 次）', '词种覆盖率：100.0%（OOV 词种 0 个）', '全部覆盖，无未登录词。'), '完全覆盖')
    good('corpus-oov', '甲\n\n甲 乙 甲 丙', has('词次覆盖率：50.0%（OOV 词次 2 次）', 'OOV 排行（前 20）：', '  丙\t1 次', '  乙\t1 次'), '未登录词排行')
    bad('corpus-oov', '甲 乙\n\n甲', /词表第 1 行含空白/, '词表行含空白')
    bad('corpus-oov', '甲\n乙', /请用一个空行分隔两组内容/, '缺少分隔空行')
    bad('corpus-oov', '甲\n\n   ', /空行后缺少第二组内容/, '缺少语料')

    good('corpus-tokenize', local['corpus-tokenize'].sample, '2024 年 GPT-4o 在 NLP 领 域 很 火 AI 模 型 处 理 3.14 亿 条 数 据 准 确 率 达 98.5', '示例')
    good('corpus-tokenize', "v2.0_beta GPT-4o 3.14 a-b 'x' 中文！", 'v2.0_beta GPT-4o 3.14 a-b x 中 文', '连接符与引号')
    good('corpus-tokenize', '，。！？😀', '（没有可切分的汉字、字母或数字）', '无词')
    good('corpus-tokenize', "a--b a- a...b 'q'", 'a b a a b q', '非连接位置符号丢弃')

    good('corpus-docfreq', local['corpus-docfreq'].sample, all(
      has('文档数：3，总词次：20，词种数：12', '词\t文档数\t文档占比\t总次数', '自然\t2\t66.7%\t3', '语言\t2\t66.7%\t3', '处理\t2\t66.7%\t2', '是\t2\t66.7%\t2', '模型\t2\t66.7%\t2', '语料\t2\t66.7%\t2', '需要\t1\t33.3%\t1'),
      nLines(14)
    ), '示例')
    good('corpus-docfreq', '甲 乙 甲\n\n乙 丙\n\n甲 丙 丙', '文档数：3，总词次：8，词种数：3\n词\t文档数\t文档占比\t总次数\n丙\t2\t66.7%\t3\n甲\t2\t66.7%\t3\n乙\t2\t66.7%\t2', '三篇文档')
    bad('corpus-docfreq', Array(501).fill('词').join('\n\n'), /文档过多：最多 500 篇/, '文档数超限')
    bad('corpus-docfreq', Array(40001).fill('词').join(' '), /词次过多：全部文档合计最多 40000 个词/, '超过词次上限')

    good('corpus-kwic', local['corpus-kwic'].sample, '1\t自然【语言】处理是人工智能的…\n2\t【语言】是文化的载体，自…\n2\t…文化的载体，自然【语言】理解离不开语言学…\n2\t…然语言理解离不开【语言】学。', '示例')
    good('corpus-kwic', 'aa\naaaa\naaa', '1\t【aa】aa\n1\ta【aa】a\n1\taa【aa】\n2\t【aa】a\n2\ta【aa】', '可重叠命中')
    good('corpus-kwic', '不存在\n一些文本', '（未找到关键词「不存在」）', '无命中')
    bad('corpus-kwic', '关键词'.repeat(11) + '\n正文', /关键词过长/, '关键词过长')
    bad('corpus-kwic', 'aa\n' + 'aaaa\n'.repeat(80), /命中过多/, '命中超过 200 条')

    good('corpus-abbr', local['corpus-abbr'].sample, '缩略语词种：5，总出现次数：8\nAI\t3\nLLM\t2\n5G\t1\nGPT-4\t1\nTCP/IP\t1', '示例')
    good('corpus-abbr', 'GPT-4o 与 ChatGPT 和 iPhone，不是缩略语。OK!', '缩略语词种：1，总出现次数：1\nOK\t1', '排除混合大小写产品名')
    good('corpus-abbr', '没有英文缩写', '缩略语词种：0，总出现次数：0\n（未发现英文缩略语）', '无缩略语')
    good('corpus-abbr', 'AI、AI、ISO-9001、B2B、3D打印', has('缩略语词种：4，总出现次数：5', 'AI\t2', '3D\t1', 'B2B\t1', 'ISO-9001\t1'), '数字开头与连字符')

    // ---------- 5.6 语料对齐类 10 个 ----------
    good('corpus-align-len', local['corpus-align-len'].sample, `# 对齐结果：共 4 组（1-1 3，1-2 1，2-1 0，1-0 0，0-1 0）
[1-1]	今天天气很好。	The weather is nice today.
[1-1]	我们决定去公园散步。	We decided to take a walk in the park.
[1-1]	公园里开满了花。	The park is full of flowers.
[1-2]	谢谢大家。	Thank you all. ‖ Thanks a lot.`, '示例')
    good('corpus-align-len', '甲。\n乙。\n\nA.\nB.', '# 对齐结果：共 2 组（1-1 2，1-2 0，2-1 0，1-0 0，0-1 0）\n[1-1]\t甲。\tA.\n[1-1]\t乙。\tB.', '两句一一对应')
    good('corpus-align-len', '谢谢大家。\n再见。\n\nThank you all. Goodbye.', '# 对齐结果：共 1 组（1-1 0，1-2 0，2-1 1，1-0 0，0-1 0）\n[2-1]\t谢谢大家。 ‖ 再见。\tThank you all. Goodbye.', '2-1 合并')
    good('corpus-align-len', '甲。\n\nA.\nB.', '# 对齐结果：共 1 组（1-1 0，1-2 1，2-1 0，1-0 0，0-1 0）\n[1-2]\t甲。\tA. ‖ B.', '1-2 拆分')
    good('corpus-align-len', '短句。\n\nA\nB\nC', '# 对齐结果：共 2 组（1-1 0，1-2 1，2-1 0，1-0 0，0-1 1）\n[0-1]\t（空）\tA\n[1-2]\t短句。\tB ‖ C', '0-1 缺失')
    good('corpus-align-len', 'A\nB\nC\n\n短句。', '# 对齐结果：共 2 组（1-1 0，1-2 0，2-1 1，1-0 1，0-1 0）\n[1-0]\tA\t（空）\n[2-1]\tB ‖ C\t短句。', '1-0 缺失')
    bad('corpus-align-len', '只有一组', /请用一个空行分隔两组内容/, '缺少分隔空行')
    bad('corpus-align-len', 'A\n\nB\n\nC', /最多只能有两组内容/, '三组内容')
    bad('corpus-align-len', Array(250).fill('句。').join('\n') + '\n\n' + Array(250).fill('S.').join('\n'), /句子过多/, '句数乘积超限')
    bad('corpus-align-len', Array(301).fill('句。').join('\n') + '\n\n译。', /句子过多/, '单组超过 300 句')

    good('corpus-align-sim', local['corpus-align-sim'].sample, `# 第一组 4 句，第二组 4 句，相似度下限 0.4，命中 3 对
# 相似度	第一组	第二组
0.833	今天天气很好。	今天天气很好！
0.526	我们一起去公园散步吧。	我们决定去公园散步。
0.476	这家餐厅的菜非常好吃。	这家餐厅的服务非常周到。`, '示例')
    good('corpus-align-sim', '0.9\n今天天气很好。\n完全不同。\n\n今天天气很好！\n毫无关系。', '# 第一组 2 句，第二组 2 句，相似度下限 0.9，命中 0 对\n# 相似度\t第一组\t第二组\n（没有达到相似度下限的句对）', '低于下限')
    good('corpus-align-sim', '1\n一样。\n\n一样。', '# 第一组 1 句，第二组 1 句，相似度下限 1，命中 1 对\n# 相似度\t第一组\t第二组\n1.000\t一样。\t一样。', '完全相同')
    good('corpus-align-sim', '0\n甲。\n乙。\n\n丙。\n丁。', has('命中 2 对', '0.000\t甲。\t丙。', '0.000\t乙。\t丁。'), '下限为 0')
    bad('corpus-align-sim', '1.5\n甲\n\n乙', /首行相似度下限格式有误/, '下限越界')
    bad('corpus-align-sim', 'abc\n甲\n\n乙', /首行相似度下限格式有误/, '下限非数字')
    bad('corpus-align-sim', '0.5\n甲\n乙', /请用一个空行分隔两组内容/, '缺少分隔空行')
    bad('corpus-align-sim', '0.5\n甲\n\n乙\n\n丙', /最多只能有两组内容/, '三组内容')

    good('corpus-pair-qc', local['corpus-pair-qc'].sample, `句对数：7，平均源句长：4 字，平均译句长：14.29 字
长度比（译/源）：最小 1.00，最大 5.86，中位 2.50
长度比异常（<0.25 或 >4）：1 对
  第 5 对：源 7 字 / 译 41 字（译/源比值 5.86）
源句相同且译句不同：1 组
  源句「你好。」对应 2 种译句（第 3、4 对）
译句相同且源句不同：0 组
疑似未翻译（源译相同）：2 对：第 6、7 对`, '示例')
    good('corpus-pair-qc', '短。\n\nThis is a very long sentence with many words.', has('句对数：1，平均源句长：1 字，平均译句长：36 字', '长度比异常（<0.25 或 >4）：1 对', '  第 1 对：源 1 字 / 译 36 字（译/源比值 36.00）'), '长度比过大')
    good('corpus-pair-qc', '甲。\n乙。\n\nSame.\nSame.', has('译句相同且源句不同：1 组', '  译句「Same.」对应 2 种源句（第 1、2 对）'), '译句重复')
    good('corpus-pair-qc', '……\n\nHello.', has('平均源句长：0 字', '长度比（译/源）：—（没有可计算的长度比）', '  第 1 对：源 0 字 / 译 5 字（存在空句）'), '空句异常')
    bad('corpus-pair-qc', '甲\n乙\n\nA', /源句 2 句，译句 1 句，行数不一致/, '行数不一致')

    good('corpus-tmx', local['corpus-tmx'].sample, `<?xml version="1.0" encoding="UTF-8"?>
<tmx version="1.4">
  <header creationtool="轻工具" creationtoolversion="1.0" datatype="plaintext" segtype="sentence" adminlang="en" srclang="zh-CN" o-tmf="lighttools"/>
  <body>
    <tu tuid="1">
      <tuv xml:lang="zh-CN"><seg>今天天气很好。</seg></tuv>
      <tuv xml:lang="en"><seg>The weather is nice today.</seg></tuv>
    </tu>
    <tu tuid="2">
      <tuv xml:lang="zh-CN"><seg>价格 &lt; 100 元 &amp; 包邮</seg></tuv>
      <tuv xml:lang="en"><seg>Price &lt; 100 CNY &amp; free shipping.</seg></tuv>
    </tu>
  </body>
</tmx>`, '示例')
    good('corpus-tmx', 'en,zh-CN\nA & B < C > D "E" \'F\'\n\n甲 & 乙', has('<tuv xml:lang="en"><seg>A &amp; B &lt; C &gt; D &quot;E&quot; &apos;F&apos;</seg></tuv>', 'srclang="en"', '<seg>甲 &amp; 乙</seg>'), '五种 XML 转义')
    bad('corpus-tmx', 'zh-CN\n甲\n\nA', /首行语言代码有误/, '缺少语言')
    bad('corpus-tmx', 'zh-CN,zh-cn\n甲\n\n甲', /源语言与目标语言代码不能相同/, '语言相同')
    bad('corpus-tmx', '中文,en\n甲\n\nA', /首行语言代码有误/, '非法语言代码')
    bad('corpus-tmx', 'zh-CN,en\n甲\n乙\n\nA', /源句 2 句，译句 1 句，行数不一致/, '行数不一致')
    bad('corpus-tmx', 'zh-CN,en\n甲\n\nA\n\nB', /最多只能有两组内容/, '三组内容')

    good('corpus-pair-dedup', local['corpus-pair-dedup'].sample, '今天天气很好。 ||| The weather is nice today.\n我们一起去公园。 ||| We are going to the park together.\n机器学习很有趣。 ||| Machine learning is interesting.', '示例')
    good('corpus-pair-dedup', 'A ||| X\nA  |||  X\nA ||| Y\nB ||| Y', 'A ||| X\nA ||| Y\nB ||| Y', '源同译不同保留')
    bad('corpus-pair-dedup', 'A -> X', /分隔符/, '缺少分隔符')
    bad('corpus-pair-dedup', 'A ||| X ||| Y', /分隔符/, '多个分隔符')
    bad('corpus-pair-dedup', 'A |||   ', /译句为空/, '译句为空')
    bad('corpus-pair-dedup', '   ||| X', /源句为空/, '源句为空')

    good('corpus-gloss-check', local['corpus-gloss-check'].sample, `术语数：3，句对数：5
模型 → model：源句命中 3 句，译法命中 2 句，一致率 66.7%
  缺失：第 4 对「模型需要大量数据。」 ||| The system needs a lot of data.
语料库 → corpus：源句命中 1 句，译法命中 1 句，一致率 100.0%
  缺失：无
分词 → tokenization：源句命中 1 句，译法命中 1 句，一致率 100.0%
  缺失：无`, '示例')
    good('corpus-gloss-check', '甲=alpha\n乙=beta\n\n这个甲很重要。 ||| This alpha matters.\n乙出现了。 ||| Gamma appears.\n甲又出现。 ||| Alpha again.', has('甲 → alpha：源句命中 2 句，译法命中 2 句，一致率 100.0%', '乙 → beta：源句命中 1 句，译法命中 0 句，一致率 0.0%', '  缺失：第 2 对「乙出现了。」 ||| Gamma appears.'), '零一致与缺失')
    good('corpus-gloss-check', '丙=gamma\n\n甲。 ||| Alpha.', has('丙 → gamma：源句命中 0 句（语料中未出现）'), '术语未出现')
    good('corpus-gloss-check', '模型=model\n\n模型一。 ||| A model.\n模型二。 ||| Models are useful.', has('一致率 50.0%', '缺失：第 2 对'), '英文整词匹配')
    bad('corpus-gloss-check', '模型=model\n模型=pattern\n\n甲 ||| A', /出现不同译法/, '术语译法冲突')
    bad('corpus-gloss-check', '模型model\n\n甲 ||| A', /缺少等号/, '术语表缺少等号')
    bad('corpus-gloss-check', '模型=model\n\n甲 ||| A\nbadline', /分隔符/, '句对格式错误')

    good('corpus-pairs-csv', local['corpus-pairs-csv'].sample, '源句,译句\n今天天气很好。,The weather is nice today.\n他说：“你好，世界！”,"He said, ""Hello, world!"""\n"价格是 1,000 元","The price is 1,000 yuan."', '示例')
    good('corpus-pairs-csv', '甲 ||| A\n"乙" ||| B', '源句,译句\n甲,A\n"""乙""",B', '双引号转义')
    bad('corpus-pairs-csv', '甲 |||', /译句为空/, '译句为空')
    bad('corpus-pairs-csv', '甲|乙', /分隔符/, '分隔符错误')

    good('corpus-line-diff', local['corpus-line-diff'].sample, `# 相同 2 行，删除 2 行，新增 2 行；修改块 2 处，纯新增块 0 处，纯删除块 0 处
= 春天来了。
- 万物复苏。
+ 万物复苏，百花齐放。
= 我们一起去公园散步。
- 晚上回到家。
+ 晚上回到家，大家都累了。`, '示例')
    good('corpus-line-diff', '甲\n乙\n丙\n\n甲\n丙', '# 相同 2 行，删除 1 行，新增 0 行；修改块 0 处，纯新增块 0 处，纯删除块 1 处\n= 甲\n- 乙\n= 丙', '纯删除')
    good('corpus-line-diff', '甲\n乙\n\n甲\n乙\n丙', '# 相同 2 行，删除 0 行，新增 1 行；修改块 0 处，纯新增块 1 处，纯删除块 0 处\n= 甲\n= 乙\n+ 丙', '纯新增')
    good('corpus-line-diff', '甲\n乙\n\n甲\n乙', '# 相同 2 行，删除 0 行，新增 0 行；修改块 0 处，纯新增块 0 处，纯删除块 0 处\n= 甲\n= 乙', '完全相同')
    good('corpus-line-diff', '甲\n\n新', '# 相同 0 行，删除 1 行，新增 1 行；修改块 1 处，纯新增块 0 处，纯删除块 0 处\n- 甲\n+ 新', '整行替换')
    bad('corpus-line-diff', Array(801).fill('行').join('\n') + '\n\n行', /每组最多 800 行/, '单组超过 800 行')

    good('corpus-align-shuffle', local['corpus-align-shuffle'].sample, `# 还原 4 对，总偏差 0.708，平均偏差 0.1771
1. 你好。 ||| Hello. （译句原序号 2，偏差 0.603）
2. 今天天气很好，去公园吧。 ||| The weather is nice today. Let's go to the park. （译句原序号 1，偏差 0.091）
3. 感谢大家一直以来对我们工作的支持与帮助。 ||| The meeting is moved to the second-floor meeting room tomorrow afternoon. （译句原序号 3，偏差 0.001）
4. 会议改到明天下午在二楼会议室举行。 ||| Thank you all for your continuous support and help in our work. （译句原序号 4，偏差 0.014）`, '示例')
    good('corpus-align-shuffle', '短。\n这是一句长度适中的中文句子。\n\nThis is a sentence of moderate length in English.\nHi.', '# 还原 2 对，总偏差 0.847，平均偏差 0.4236\n1. 短。 ||| Hi. （译句原序号 2，偏差 0.773）\n2. 这是一句长度适中的中文句子。 ||| This is a sentence of moderate length in English. （译句原序号 1，偏差 0.074）', '两对乱序')
    good('corpus-align-shuffle', '唯一。\n\nOnly.', has('# 还原 1 对，总偏差 0，平均偏差 0', '1. 唯一。 ||| Only. （译句原序号 1，偏差 0.000）'), '单对')
    bad('corpus-align-shuffle', '甲。\n乙。\n\nA.', /两组句数不一致：第一组 2 句，第二组 1 句/, '行数不一致')
    bad('corpus-align-shuffle', Array(81).fill('句。').join('\n') + '\n\n' + Array(81).fill('S.').join('\n'), /句对过多：最多 80 对/, '超过 80 对')
    // 匈牙利算法与穷举结果对照
    const perms = a => {
      if (a.length <= 1) return [a]
      const r = []
      for (let i = 0; i < a.length; i++) for (const p of perms(a.slice(0, i).concat(a.slice(i + 1)))) r.push([a[i], ...p])
      return r
    }
    function bruteMin (cost) {
      const n = cost.length
      let best = Infinity
      for (const p of perms(Array.from({ length: n }, (_, i) => i))) {
        let s = 0
        for (let i = 0; i < n; i++) s += cost[i][p[i]]
        if (s < best) best = s
      }
      return best
    }
    let seed = 1234567
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
    for (const n of [1, 2, 3, 4, 5]) {
      for (let trial = 0; trial < 4; trial++) {
        const cost = Array.from({ length: n }, () => Array.from({ length: n }, () => rnd() * 10))
        const ans = hungarian(cost)
        const used = new Set(Array.from(ans))
        let total = 0
        for (let i = 0; i < n; i++) total += cost[i][ans[i]]
        ok(used.size === n && Array.from(ans).every(j => j >= 0 && j < n), '匈牙利算法返回合法排列 n=' + n)
        ok(Math.abs(total - bruteMin(cost)) < 1e-9, '匈牙利算法取得最小总偏差 n=' + n, '差值 ' + Math.abs(total - bruteMin(cost)))
      }
    }

    good('corpus-pair-numbers', local['corpus-pair-numbers'].sample, `句对数：4
数字一致：2 对（其中两侧均无数字 1 对）
数字不一致：2 对，一致率 50.0%（按全部句对计）
不一致明细：
  第 1 对：源 [12.5, 1200, 2024] / 译 [12, 12.5, 2024]
    源：2024 年公司营收增长了 12.5%，达到 1,200 万元。
    译：In 2024, revenue grew by 12.5% to 12 million yuan.
  第 2 对：源 [3, 15, 20] / 译 [15, 25]
    源：项目于 3 月 15 日启动，共有 20 人参加。
    译：The project started on March 15 with 25 participants.`, '示例')
    good('corpus-pair-numbers', '价格 3.10 元，数量 007 个。 ||| Price 3.1, quantity 7.\n增长 50%。 ||| Up 50 percent.\n没有数字 ||| none either.', '句对数：3\n数字一致：3 对（其中两侧均无数字 1 对）\n数字不一致：0 对，一致率 100.0%（按全部句对计）\n全部句对数字一致。', '3.10 与 3.1、007 与 7 视为相同')
    good('corpus-pair-numbers', '金额 1,000.50 元 ||| Amount 1000.5 yuan', has('数字一致：1 对', '全部句对数字一致。'), '千分位与小数')
    good('corpus-pair-numbers', '金额 1,000.50 元 ||| Amount 1000.5 yuan and 2', has('数字不一致：1 对', '  第 1 对：源 [1000.5] / 译 [2, 1000.5]'), '译句多出数字')
    good('corpus-pair-numbers', '第一项 10 元，第二项 10 元 ||| Ten and ten', has('  第 1 对：源 [10, 10] / 译 []'), '重复数字按多重集合比较')
    bad('corpus-pair-numbers', '没有分隔符', /分隔符/, '缺少分隔符')

    // ---------- 5.7 汇总 ----------
    ok(sampleChecked.size === 50, '50 个工具的示例全部纳入自测', '未覆盖：' + EXPECTED_IDS.filter(id => !sampleChecked.has(id)).join('、'))
    if (failures.length) {
      console.error('语料工具自测失败：' + failures.length + ' 项未通过，通过 ' + passed + ' 项')
      failures.slice(0, 30).forEach((f, i) => console.error('\n[' + (i + 1) + '] ' + f))
      if (failures.length > 30) console.error('\n……其余 ' + (failures.length - 30) + ' 项未列出')
      if (typeof process !== 'undefined') process.exitCode = 1
    } else {
      console.log('语料工具自测通过：50 个工具，' + passed + ' 项断言全部通过')
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest()
})()
