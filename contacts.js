/* contacts.js — 35 个离线通讯录 / vCard / 名单处理工具
 * 分类统一为 office，id 统一以 contacts- 开头，沿用全局 add(id, cat, name, desc, sample, actions)。
 * 全部纯本地文本处理，不联网；每个工具只有一个「处理」动作，输入文本返回文本；
 * 格式或取值不符合限制时抛出中文错误，不用换参数凑数。
 * 直接运行 node contacts.js 执行内置自测（示例与边界）。
 */
;(() => {
  'use strict'

  const local = {}
  const add = typeof globalThis.add === 'function' ? globalThis.add
    : (id, cat, name, desc, sample, actions) => { local[id] = { id, cat, name, desc, sample, actions } }

  const MAX_CHARS = 300000
  const fail = m => { throw Error(m) }
  const trunc = t => { t = String(t); return t.length > 40 ? t.slice(0, 40) + '…' : t }
  const norm = s => {
    if (typeof s !== 'string') fail('请输入文本')
    const t = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')
    if (t.length > MAX_CHARS) fail('输入超过 30 万字符，请分批处理')
    return t
  }
  const toHalf = s => s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/　/g, ' ')
  const digitsOnly = s => toHalf(s).replace(/\D/g, '')
  const isHan = s => /^[\p{Script=Han}]+$/u.test(s)
  const coll = new Intl.Collator('zh-CN', { numeric: true })

  /* ---------- UTF-8 字节、折行与哈希（浏览器与 Node 均可） ---------- */
  function utf8Bytes(s) {
    const out = []
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c < 0x80) out.push(c)
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        const d = s.charCodeAt(++i)
        if (d < 0xdc00 || d > 0xdfff) fail('文本含不合法的代理字符')
        const cp = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00)
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
      } else if (c >= 0xdc00 && c <= 0xdfff) fail('文本含不合法的代理字符')
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    }
    return out
  }
  function foldLine(line) {
    if (utf8Bytes(line).length <= 75) return [line]
    const out = []
    let cur = '', size = 0
    for (const ch of line) {
      const b = utf8Bytes(ch).length
      if (size + b > 75) { out.push(cur); cur = ' ' + ch; size = 1 + b }
      else { cur += ch; size += b }
    }
    out.push(cur)
    return out
  }
  const foldLines = ls => ls.flatMap(foldLine)
  function hash32(s) {
    let h = 0x811c9dc5
    for (const b of utf8Bytes(s)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0 }
    return h.toString(16).padStart(8, '0')
  }

  /* ---------- vCard 解析与序列化 ---------- */
  const esc = v => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
  const unesc = v => String(v).replace(/\\([\\,;nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
  function splitEscaped(v, sep) {
    const out = []
    let cur = ''
    for (let i = 0; i < v.length; i++) {
      if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++ }
      else if (v[i] === sep) { out.push(unesc(cur)); cur = '' }
      else cur += v[i]
    }
    out.push(unesc(cur))
    return out
  }
  function unfold(t) {
    const out = []
    t.split('\n').forEach((text, i) => {
      const n = i + 1
      if (/^[ \t]/.test(text)) {
        if (!out.length) fail('第 ' + n + ' 行是折行续行，前面没有可续接的属性行')
        out[out.length - 1].text += text.slice(1)
        out[out.length - 1].end = n
      } else out.push({ text, line: n, end: n })
    })
    return out
  }
  function splitProp(rec) {
    const line = rec.text, i0 = rec.line
    const m = /^[A-Za-z0-9-]+/.exec(line)
    if (!m) fail('第 ' + i0 + ' 行属性名不合法：' + trunc(line))
    const key = m[0].toUpperCase()
    let i = key.length
    let q = false
    while (i < line.length) {
      const c = line[i]
      if (q) { if (c === '"') q = false }
      else if (c === '"') q = true
      else if (c === ':') break
      i++
    }
    if (q) fail('第 ' + i0 + ' 行参数引号未闭合')
    if (i >= line.length) fail('第 ' + i0 + ' 行不是合法的 vCard 属性行（缺少冒号）：' + trunc(line))
    const params = line.slice(key.length, i)
    if (params && !params.startsWith(';')) fail('第 ' + i0 + ' 行属性参数格式错误')
    return { key, params, value: line.slice(i + 1), line: i0 }
  }
  function cardsOf(s) {
    const t = norm(s)
    if (!t.trim()) fail('请输入 vCard 文本')
    const recs = unfold(t).filter(r => r.text.trim() !== '')
    if (!recs.length) fail('请输入 vCard 文本')
    const cards = []
    let cur = null
    for (const r of recs) {
      const p = splitProp(r)
      if (p.key === 'BEGIN' && p.value.trim().toUpperCase() === 'VCARD') {
        if (cur) fail('第 ' + r.line + ' 行：上一张卡片未以 END:VCARD 结束')
        cur = { props: [], start: r.line, end: r.line }
      } else if (p.key === 'END' && p.value.trim().toUpperCase() === 'VCARD') {
        if (!cur) fail('第 ' + r.line + ' 行：END:VCARD 前没有 BEGIN:VCARD')
        cur.end = r.line
        cards.push(cur)
        cur = null
      } else {
        if (!cur) fail('第 ' + r.line + ' 行：卡片外出现属性，vCard 必须以 BEGIN:VCARD 开头')
        cur.props.push(p)
      }
    }
    if (cur) fail('第 ' + cur.start + ' 行开始的卡片缺少 END:VCARD')
    if (!cards.length) fail('请输入至少一张 vCard 卡片')
    return cards
  }
  const propLine = p => p.key + (p.params || '') + ':' + p.value
  const emitCards = cards => cards.map(c => ['BEGIN:VCARD', ...c.props.map(propLine), 'END:VCARD'].join('\n')).join('\n\n')
  const firstOf = (c, key) => {
    const p = c.props.find(x => x.key === key)
    return p ? unesc(p.value).trim() : ''
  }
  const allOf = (c, key) => c.props.filter(x => x.key === key).map(x => unesc(x.value).trim()).filter(Boolean)
  function fnOf(c) {
    const fn = firstOf(c, 'FN')
    if (fn) return fn
    const n = c.props.find(x => x.key === 'N')
    if (!n) return ''
    const parts = splitEscaped(n.value, ';')
    return (parts[1] && parts[0] ? (isHan(parts[0]) && isHan(parts[1]) ? parts[0] + parts[1] : parts[1] + ' ' + parts[0]) : parts[0] || parts[1] || '').trim()
  }

  /* ---------- 姓名、电话、邮箱与身份键 ---------- */
  const COMPOUND = new Set(('欧阳 司马 上官 诸葛 慕容 令狐 皇甫 尉迟 公孙 夏侯 东方 独孤 南宫 西门 东门 轩辕 太史 端木 百里 呼延 宇文 长孙 司徒 司空 鲜于 闾丘 子车 亓官 司寇 巫马 公西 颛孙 壤驷 公良 漆雕 乐正 宰父 谷梁 拓跋 夹谷 梁丘 左丘 南荣 第五 宗政 濮阳 淳于 单于 太叔 申屠 仲孙 钟离 段干 东郭 南门 羊舌 微生 万俟 闻人').split(' '))
  function splitName(fn) {
    const s = toHalf(fn).trim().replace(/[ \t　]+/g, ' ')
    if (!s) fail('姓名不能为空')
    const dot = s.search(/[·・•]/)
    if (dot > 0) return [s.slice(0, dot).trim(), s.slice(dot + 1).trim()]
    if (/[A-Za-z]/.test(s) && s.includes(' ')) {
      const sp = s.lastIndexOf(' ')
      return [s.slice(sp + 1).trim(), s.slice(0, sp).trim()]
    }
    const chars = [...s]
    if (chars.length === 1) return [chars[0], '']
    if (chars.length >= 3 && COMPOUND.has(chars[0] + chars[1])) return [chars[0] + chars[1], chars.slice(2).join('')]
    return [chars[0], chars.slice(1).join('')]
  }
  function cnMobile(v, where) {
    let t = toHalf(String(v)).trim().replace(/[\s\-().[\]]/g, '')
    if (/^0086/.test(t)) t = t.slice(4)
    else if (/^\+?86(?=1[3-9]\d{9}$)/.test(t)) t = t.replace(/^\+?86/, '')
    if (!/^1[3-9]\d{9}$/.test(t)) fail((where || '手机号') + '不是有效的 11 位中国大陆手机号：' + trunc(v))
    return t
  }
  function e164(v, cc, where) {
    let t = toHalf(String(v)).trim().replace(/[\s\-().[\]]/g, '')
    if (!t) fail((where || '电话号码') + '为空')
    let plus = false
    if (t.startsWith('+')) { plus = true; t = t.slice(1) }
    else if (t.startsWith('00')) { plus = true; t = t.slice(2) }
    const d = digitsOnly(t)
    if (!d) fail((where || '电话号码') + '不含数字：' + trunc(v))
    if (plus) {
      if (d.length < 8 || d.length > 15) fail((where || '电话号码') + '不符合 E.164 的 8 至 15 位要求：' + trunc(v))
      return '+' + d
    }
    if (/^1[3-9]\d{9}$/.test(d)) return '+' + cc + d
    const local = d.startsWith('0') ? d.slice(1) : d
    const full = cc + local
    if (full.length < 8 || full.length > 15) fail((where || '电话号码') + '无法按默认国家码 ' + cc + ' 转换：' + trunc(v))
    return '+' + full
  }
  function cleanEmail(v, where) {
    let t = toHalf(String(v)).trim()
    if (/^mailto:/i.test(t)) t = t.slice(7).trim()
    if (t.startsWith('<') && t.endsWith('>')) t = t.slice(1, -1).trim()
    const bad = () => fail((where || '邮箱') + '格式不合法：' + trunc(v))
    if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+$/.test(t)) bad()
    const at = t.lastIndexOf('@')
    const local = t.slice(0, at), domain = t.slice(at + 1).toLowerCase()
    if (!local || local.length > 64 || domain.length > 253) bad()
    if (domain.split('.').length < 2 || domain.split('.').some(x => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(x))) bad()
    return local + '@' + domain
  }
  function contactKey(c) {
    const uid = firstOf(c, 'UID')
    if (uid) return 'uid:' + uid.toLowerCase()
    for (const v of allOf(c, 'TEL')) {
      const d = digitsOnly(v)
      const m = d.match(/^(?:0086|86)?(1[3-9]\d{9})$/)
      if (m) return 'tel:' + m[1]
      if (d.length >= 8) return 'tel:' + d
    }
    const mail = firstOf(c, 'EMAIL')
    if (mail && mail.includes('@')) return 'mail:' + mail.toLowerCase()
    const name = fnOf(c)
    return name ? 'name:' + name.toLowerCase() : ''
  }
  function idsOf(c) {
    const ids = []
    const uid = firstOf(c, 'UID')
    if (uid) ids.push('u:' + uid.toLowerCase())
    for (const v of allOf(c, 'TEL')) {
      const d = digitsOnly(v)
      const m = d.match(/^(?:00|\+?86)?(1[3-9]\d{9})$/)
      const t = m ? m[1] : d.replace(/^\+/, '')
      if (t) ids.push('t:' + t)
    }
    for (const v of allOf(c, 'EMAIL')) if (v.includes('@')) ids.push('m:' + v.toLowerCase())
    const name = fnOf(c)
    if (name) ids.push('n:' + name.toLowerCase())
    return ids
  }
  /* 按任一相同标识连通分组，保留卡片首次出现顺序 */
  function groupCards(cards) {
    const parent = cards.map((_, i) => i)
    const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] } return x }
    const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a }
    const seen = new Map()
    cards.forEach((c, i) => {
      for (const id of idsOf(c)) {
        if (seen.has(id)) union(seen.get(id), i)
        else seen.set(id, i)
      }
    })
    const groups = new Map()
    cards.forEach((_, i) => {
      const r = find(i)
      if (!groups.has(r)) groups.set(r, [])
      groups.get(r).push(cards[i])
    })
    return [...groups.values()]
  }
  const phoneKey = v => {
    const d = digitsOnly(v)
    const m = d.match(/^(?:0086|\+?86)?(1[3-9]\d{9})$/)
    return m ? m[1] : ''
  }

  /* ---------- 名单（CSV / TSV）解析 ---------- */
  const ALIASES = {
    姓名: ['姓名', '名字', '名称', '联系人', 'name', 'fn', 'fullname'],
    手机: ['手机', '手机号', '手机号码', '移动电话', '电话', '联系电话', 'mobile', 'cell', 'tel', 'phone'],
    邮箱: ['邮箱', '电子邮箱', '电子邮件', '邮件', 'email', 'e-mail', 'mail'],
    公司: ['公司', '单位', '机构', '组织', 'company', 'org', 'organization'],
    职位: ['职位', '职务', '岗位', '头衔', 'title', 'position', 'job'],
    备注: ['备注', '说明', 'note', 'remark', 'memo']
  }
  const normKey = h => String(h || '').trim().toLowerCase().replace(/[\s_\-()（）]/g, '')
  const CANON = {}
  for (const [canon, list] of Object.entries(ALIASES)) for (const a of list) CANON[normKey(a)] = canon
  const canon = h => CANON[normKey(h)] || String(h).trim()

  function splitFields(line, delim) {
    if (delim === '\t') return line.split('\t').map(x => x.trim())
    const out = []
    let cur = '', q = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (q) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else q = false }
        else if (c === '\n' || c === '\r') fail('CSV 字段内不允许换行')
        else cur += c
      } else if (c === '"' && cur === '') q = true
      else if (c === ',') { out.push(cur); cur = '' }
      else if (c === '"') fail('CSV 引号位置不合法')
      else cur += c
    }
    if (q) fail('CSV 引号未闭合')
    out.push(cur)
    return out.map(x => x.trim())
  }
  function parseList(text) {
    const t = norm(text)
    if (!t.trim()) fail('请输入名单文本')
    const raw = t.split('\n')
    const first = raw.find(x => x.trim()) || ''
    const delim = first.includes('\t') && !first.includes(',') ? '\t' : ','
    const rows = []
    raw.forEach((ln, i) => {
      if (!ln.trim()) return
      rows.push({ line: i + 1, cells: splitFields(ln, delim) })
    })
    if (!rows.length) fail('请输入名单文本')
    const headers = rows[0].cells
    if (!headers.length || headers.some(h => !h)) fail('表头不能包含空列')
    if (new Set(headers).size !== headers.length) fail('表头列名不能重复')
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].cells.length !== headers.length)
        fail('第 ' + rows[i].line + ' 行列数与表头不符（表头 ' + headers.length + ' 列，本行 ' + rows[i].cells.length + ' 列）')
    }
    return { delim, headers, rows: rows.slice(1) }
  }
  const splitBlocks = s => {
    const t = norm(s)
    if (!t.trim()) fail('请输入文本')
    const blocks = []
    let cur = []
    t.split('\n').forEach(ln => {
      if (!ln.trim()) { if (cur.length) { blocks.push(cur.join('\n')); cur = [] } }
      else cur.push(ln)
    })
    if (cur.length) blocks.push(cur.join('\n'))
    return blocks
  }
  const conf = s => {
    const t = String(s ?? '').replace(/\r\n?/g, '\n')
    const i = t.indexOf('\n')
    if (i < 0) fail('首行填写配置，换行后粘贴数据')
    const head = t.slice(0, i).trim()
    if (!head) fail('首行配置不能为空')
    return [head, t.slice(i + 1)]
  }
  const items = h => h.split(/[,，、]/).map(x => x.trim())
  const csvCell = v => {
    const t = String(v).replace(/[\r\n]+/g, ' ')
    return /[",]/.test(t) ? '"' + t.replaceAll('"', '""') + '"' : t
  }
  const joinList = (headers, rows, delim) => [headers, ...rows].map(r => r.join(delim)).join('\n')
  const mapRow = (headers, cells) => {
    const o = {}
    headers.forEach((h, i) => { o[h] = cells[i] || '' })
    return o
  }
  function makeVCard(f) {
    const lines = ['BEGIN:VCARD', 'VERSION:3.0']
    const name = f['姓名'] || f['手机'] || f['邮箱']
    if (!name) fail('联系人缺少姓名、手机与邮箱')
    lines.push('FN:' + esc(name))
    if (f['姓名']) {
      const [sur, giv] = splitName(f['姓名'])
      lines.push('N:' + [sur, giv, '', '', ''].map(esc).join(';'))
    }
    if (f['手机']) lines.push('TEL;TYPE=CELL:' + esc(cnMobile(f['手机'])))
    if (f['邮箱']) lines.push('EMAIL;TYPE=INTERNET:' + esc(cleanEmail(f['邮箱'])))
    if (f['公司']) lines.push('ORG:' + esc(f['公司']))
    if (f['职位']) lines.push('TITLE:' + esc(f['职位']))
    if (f['备注']) lines.push('NOTE:' + esc(f['备注']))
    lines.push('END:VCARD')
    return foldLines(lines).join('\n')
  }

  const VC_SAMPLE = 'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nORG:星辰科技;研发部\nTITLE:工程师\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:李四\nTEL;TYPE=CELL:13912345678\nEMAIL;TYPE=INTERNET:lisi@example.org\nEND:VCARD'
  const LIST_SAMPLE = '姓名,手机,邮箱,公司,职位\n张三,13800138000,zhangsan@example.com,星辰科技,工程师\n李四,13912345678,lisi@example.org,明月设计,设计师'

  /* 1. vCard 结构校验 */
  add('contacts-vcard-check', 'office', 'vCard 结构校验',
    '输入 3.0/2.1 vCard 文本，允许折行与卡片间空行；检查 BEGIN/END 配对、属性行语法、VERSION 与 FN/N；结构错误报中文错误，语义缺失逐条列明',
    VC_SAMPLE, {
      '处理': s => {
        const cards = cardsOf(s)
        const issues = []
        cards.forEach((c, i) => {
          if (!c.props.some(p => p.key === 'VERSION')) issues.push('第 ' + (i + 1) + ' 张卡片缺少 VERSION')
          const vers = c.props.filter(p => p.key === 'VERSION')
          if (vers.length > 1) issues.push('第 ' + (i + 1) + ' 张卡片 VERSION 重复')
          if (!c.props.some(p => p.key === 'FN' || p.key === 'N')) issues.push('第 ' + (i + 1) + ' 张卡片缺少 FN 与 N')
          if (!fnOf(c) && !firstOf(c, 'N')) issues.push('第 ' + (i + 1) + ' 张卡片姓名为空')
        })
        const n = cards.reduce((a, c) => a + c.props.length, 0)
        return issues.length ? '发现 ' + issues.length + ' 处问题：\n' + issues.join('\n')
          : '校验通过：共 ' + cards.length + ' 张卡片，' + n + ' 条属性'
      }
    })

  /* 2. vCard 折行还原 */
  add('contacts-vcard-unfold', 'office', 'vCard 折行还原',
    '输入带 RFC 6350 折行的 vCard（续行以单个空格或制表符开头），还原为不折行单行属性并统一 LF 换行；首行即为续行时报中文错误',
    'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:张\r\n 三\r\nNOTE:备注第一行\r\n 第二行\r\nEND:VCARD', {
      '处理': s => {
        const t = norm(s)
        if (!t.trim()) fail('请输入 vCard 文本')
        const lines = unfold(t)
        const cards = []
        let cur = null
        for (const r of lines) {
          if (!r.text.trim()) continue
          const p = splitProp(r)
          if (p.key === 'BEGIN' && p.value.trim().toUpperCase() === 'VCARD') {
            if (cur) fail('第 ' + r.line + ' 行：上一张卡片未以 END:VCARD 结束')
            cur = ['BEGIN:VCARD']
          } else if (p.key === 'END' && p.value.trim().toUpperCase() === 'VCARD') {
            if (!cur) fail('第 ' + r.line + ' 行：END:VCARD 前没有 BEGIN:VCARD')
            cur.push('END:VCARD'); cards.push(cur.join('\n')); cur = null
          } else {
            if (!cur) fail('第 ' + r.line + ' 行：卡片外出现属性')
            cur.push(r.text)
          }
        }
        if (cur) fail('卡片缺少 END:VCARD')
        return cards.join('\n\n')
      }
    })

  /* 3. vCard 75 字节安全折行 */
  add('contacts-vcard-fold', 'office', 'vCard 75 字节折行',
    '输入 vCard，先还原已有折行再按 RFC 6350 每行不超过 75 个 UTF-8 字节重新折行，续行前置一个空格且不截断多字节汉字；不合法卡片报中文错误',
    VC_SAMPLE, {
      '处理': s => emitCards(cardsOf(s)).split('\n').flatMap(foldLine).join('\n')
    })

  /* 4. vCard 空属性清理 */
  add('contacts-vcard-clean-empty', 'office', 'vCard 空属性清理',
    '输入 vCard，删除值为空或仅空白的属性行（BEGIN/END 除外）与多余空行，卡片之间保留一个空行；无有效卡片时报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:\nEMAIL:   \nEND:VCARD', {
      '处理': s => emitCards(cardsOf(s).map(c => ({ props: c.props.filter(p => p.value.trim() !== '') })))
    })

  /* 5. vCard 属性值反转义 */
  add('contacts-vcard-unescape', 'office', 'vCard 属性值反转义',
    '输入 vCard，将属性值中的 \\\\、\\,、\\;、\\n、\\N 还原为原始字符，仅处理属性值不处理属性名与参数；结构错误报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张\\,三\nNOTE:第一行\\n第二行\\;备注\nEND:VCARD', {
      '处理': s => emitCards(cardsOf(s).map(c => ({ props: c.props.map(p => ({ ...p, value: unesc(p.value) })) })))
    })

  /* 6. vCard 属性值转义 */
  add('contacts-vcard-escape', 'office', 'vCard 属性值转义',
    '输入每行一条未转义的「属性名[:参数]:原始值」（单行值，字段内不能有换行）；按 RFC 6350 转义值中的反斜杠、逗号、分号；缺冒号或引号未闭合报中文错误',
    'FN:张,三\nNOTE:第一行;第二行\\备注\nEMAIL;TYPE=INTERNET:a@b.com', {
      '处理': s => {
        const t = norm(s)
        if (!t.trim()) fail('请输入待转义的属性行')
        return unfold(t).filter(r => r.text.trim()).map(r => {
          const p = splitProp(r)
          return p.key + p.params + ':' + esc(p.value)
        }).join('\n')
      }
    })

  /* 7. vCard 图片附件剔除 */
  add('contacts-vcard-drop-blobs', 'office', 'vCard 图片附件剔除',
    '输入 vCard（允许折行），剔除 PHOTO、LOGO、SOUND 属性及其续行以减小体积，保留其余属性与 BEGIN/END；结构错误报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nPHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRg\n ABAQAB\nTEL;TYPE=CELL:13800138000\nEND:VCARD', {
      '处理': s => {
        const BLOB = new Set(['PHOTO', 'LOGO', 'SOUND'])
        return emitCards(cardsOf(s).map(c => ({ props: c.props.filter(p => !BLOB.has(p.key)) })))
      }
    })

  /* 8. vCard 元数据剔除 */
  add('contacts-vcard-drop-meta', 'office', 'vCard 元数据剔除',
    '输入 vCard，剔除 VERSION、PRODID、REV、UID、CLASS、KIND 及 X- 开头扩展属性，仅保留联系字段；剔除后无联系字段时报中文错误',
    VC_SAMPLE, {
      '处理': s => {
        const META = new Set(['VERSION', 'PRODID', 'REV', 'UID', 'CLASS', 'KIND'])
        const cards = cardsOf(s).map(c => ({ props: c.props.filter(p => !META.has(p.key) && !/^X-/i.test(p.key)) }))
        if (!cards.some(c => c.props.length)) fail('剔除元数据后没有可保留的联系字段')
        return emitCards(cards)
      }
    })

  /* 9. vCard 卡内重复属性去重 */
  add('contacts-vcard-dedupe-props', 'office', 'vCard 卡内属性去重',
    '输入 vCard，同一张卡片内属性名、参数与值完全相同的重复行仅保留首次出现，不跨卡片合并；结构错误报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nTEL;TYPE=CELL:13800138000\nEND:VCARD', {
      '处理': s => emitCards(cardsOf(s).map(c => {
        const seen = new Set(), props = []
        for (const p of c.props) {
          const k = propLine(p)
          if (!seen.has(k)) { seen.add(k); props.push(p) }
        }
        return { props }
      }))
    })

  /* 10. vCard 按姓名排序 */
  add('contacts-vcard-sort', 'office', 'vCard 按姓名排序',
    '输入多张 vCard，按 FN 的中文拼音与数字自然序升序排列整张卡片，缺少 FN 的卡片按原序排在最后；结构错误报中文错误',
    VC_SAMPLE, {
      '处理': s => {
        const cards = cardsOf(s)
        const withFn = cards.map((c, i) => ({ c, i, name: fnOf(c) })).filter(x => x.name)
        const noFn = cards.map((c, i) => ({ c, i })).filter(x => !fnOf(x.c))
        withFn.sort((a, b) => coll.compare(a.name, b.name) || a.i - b.i)
        return emitCards([...withFn, ...noFn].map(x => x.c))
      }
    })

  /* 11. vCard 按属性裁剪 */
  add('contacts-vcard-field-pick', 'office', 'vCard 属性裁剪',
    '首行填写要保留的属性名（逗号分隔，如 FN,TEL,EMAIL），换行后粘贴 vCard；仅保留指定属性与 BEGIN/END，属性名仅含字母数字连字符；无匹配属性报中文错误',
    'FN,TEL,EMAIL\n' + VC_SAMPLE, {
      '处理': s => {
        const [head, data] = conf(s)
        const keep = new Set(items(head).map(x => {
          if (!/^[A-Za-z0-9-]+$/.test(x)) fail('属性名不合法：' + trunc(x))
          return x.toUpperCase()
        }))
        const cards = cardsOf(data).map(c => ({ props: c.props.filter(p => keep.has(p.key)) }))
        if (!cards.some(c => c.props.length)) fail('没有匹配到任何指定属性')
        return emitCards(cards)
      }
    })

  /* 12. vCard 单属性抽取 */
  add('contacts-vcard-extract', 'office', 'vCard 单属性抽取',
    '首行填写单个属性名（如 TEL、EMAIL），换行后粘贴 vCard；按卡片顺序逐行输出该属性反转义后的非空值，多值分多行；没有值报中文错误',
    'TEL\n' + VC_SAMPLE, {
      '处理': s => {
        const [head, data] = conf(s)
        const key = head.split(/[,，、]/)[0].trim().toUpperCase()
        if (items(head).length !== 1 || !/^[A-Za-z0-9-]+$/.test(key)) fail('首行只能填写一个合法属性名，如 TEL')
        const out = []
        for (const c of cardsOf(data)) out.push(...allOf(c, key))
        if (!out.length) fail('所有卡片中都没有属性 ' + key + ' 的非空值')
        return out.join('\n')
      }
    })

  /* 13. vCard 转联系人 CSV */
  add('contacts-vcard-to-csv', 'office', 'vCard 转联系人 CSV',
    '输入 vCard，输出固定表头「姓名,手机,邮箱,公司,职位,备注」的 CSV；同卡多个电话或邮箱用 " | " 连接，字段内换行替换为空格，标准双引号转义',
    VC_SAMPLE, {
      '处理': s => {
        const cards = cardsOf(s)
        const rows = cards.map(c => {
          const org = firstOf(c, 'ORG')
          return [fnOf(c), allOf(c, 'TEL').join(' | '), allOf(c, 'EMAIL').join(' | '),
            splitEscaped(org, ';')[0] || '', firstOf(c, 'TITLE'), firstOf(c, 'NOTE')].map(csvCell)
        })
        return ['姓名,手机,邮箱,公司,职位,备注', ...rows.map(r => r.join(','))].join('\n')
      }
    })

  /* 14. vCard 转 JSONL */
  add('contacts-vcard-to-jsonl', 'office', 'vCard 转 JSONL',
    '输入 vCard，每行输出一张卡片的 JSON 对象；属性名作键并反转义，同名属性只有一条时为字符串、多条时为数组；结构错误报中文错误',
    VC_SAMPLE, {
      '处理': s => cardsOf(s).map(c => {
        const o = {}
        for (const p of c.props) {
          const v = unesc(p.value)
          if (!Object.hasOwn(o, p.key)) o[p.key] = v
          else if (Array.isArray(o[p.key])) o[p.key].push(v)
          else o[p.key] = [o[p.key], v]
        }
        return JSON.stringify(o)
      }).join('\n')
    })

  /* 15. vCard 由 N 补全 FN */
  add('contacts-vcard-fn-from-n', 'office', 'vCard 由 N 补全 FN',
    '输入含结构化 N:姓;名;中间名;前缀;后缀 的 vCard，为缺少 FN 或 FN 为空的卡片生成 FN（汉字姓+名直接相连，西文名+姓空格相连）；无 N 属性报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nN:欧阳;娜娜;;;\nTEL;TYPE=CELL:13800138000\nEND:VCARD', {
      '处理': s => {
        const cards = cardsOf(s)
        if (!cards.some(c => c.props.some(p => p.key === 'N'))) fail('没有找到 N 属性，无法生成 FN')
        return emitCards(cards.map(c => {
          const props = c.props.slice()
          const np = props.findIndex(p => p.key === 'N')
          if (np < 0) return { props }
          const parts = splitEscaped(props[np].value, ';')
          const fam = (parts[0] || '').trim(), giv = (parts[1] || '').trim()
          const pre = (parts[3] || '').trim(), suf = (parts[4] || '').trim()
          let base = fam && giv ? (isHan(fam) && isHan(giv) ? fam + giv : giv + ' ' + fam) : fam || giv
          if (pre) base = pre + ' ' + base
          if (suf) base = base + ' ' + suf
          if (!base) return { props }
          const fp = props.findIndex(p => p.key === 'FN')
          if (fp >= 0) { if (!props[fp].value.trim()) props[fp] = { ...props[fp], value: esc(base) } }
          else props.splice(np + 1, 0, { key: 'FN', params: '', value: esc(base) })
          return { props }
        }))
      }
    })

  /* 16. vCard 由 FN 补全 N */
  add('contacts-vcard-n-from-fn', 'office', 'vCard 由 FN 补全 N',
    '输入 vCard，为缺少 N 的卡片按 FN 生成 N:姓;名;;;，支持常见中文复姓、间隔号及西文「名 姓」顺序；已有 N 不改动；结构错误报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:司马相如\nTEL;TYPE=CELL:13800138000\nEND:VCARD', {
      '处理': s => emitCards(cardsOf(s).map(c => {
        const props = c.props.slice()
        if (props.some(p => p.key === 'N')) return { props }
        const fi = props.findIndex(p => p.key === 'FN')
        if (fi < 0 || !props[fi].value.trim()) return { props }
        const [sur, giv] = splitName(unesc(props[fi].value))
        props.splice(fi + 1, 0, { key: 'N', params: '', value: [sur, giv, '', '', ''].map(esc).join(';') })
        return { props }
      }))
    })

  /* 17. vCard 电话 E.164 规范化 */
  add('contacts-vcard-tel-e164', 'office', 'vCard 电话 E.164 规范化',
    '首行填写默认国家码（1 至 3 位数字，如 86），换行后粘贴 vCard；将 TEL 值统一为 +国家码+号码（8 至 15 位），支持 00/+ 前缀与全角数字；非法号码报中文错误',
    '86\n' + VC_SAMPLE, {
      '处理': s => {
        const [head, data] = conf(s)
        const cc = items(head).length === 1 && /^\d{1,3}$/.test(head) ? head : null
        if (!cc) fail('首行只能是 1 至 3 位默认国家码数字，如 86')
        return emitCards(cardsOf(data).map(c => ({
          props: c.props.map(p => p.key === 'TEL'
            ? { ...p, value: e164(unesc(p.value), cc, '第 ' + p.line + ' 行电话号码') }
            : p)
        })))
      }
    })

  /* 18. vCard 多号码 TEL 拆分 */
  add('contacts-vcard-tel-split', 'office', 'vCard 多号码拆分',
    '输入 vCard，把单条 TEL 中以逗号、分号、顿号或斜杠分隔的多个号码拆成多条同参数 TEL 属性；号码仅允许数字与 +、空格、连字符、括号，非法报中文错误',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000,13912345678\nEND:VCARD', {
      '处理': s => emitCards(cardsOf(s).map(c => {
        const props = []
        for (const p of c.props) {
          if (p.key !== 'TEL') { props.push(p); continue }
          const parts = unesc(p.value).split(/[,;，、/]+/).map(x => x.trim()).filter(Boolean)
          for (const v of parts) {
            if (!/^[+\d\s\-()]+$/.test(toHalf(v))) fail('第 ' + p.line + ' 行号码含非法字符：' + trunc(v))
            props.push({ ...p, value: esc(v) })
          }
        }
        return { props }
      }))
    })

  /* 19. vCard ADR 结构化地址转一行 */
  add('contacts-vcard-adr-format', 'office', 'vCard 地址拼接',
    '输入 vCard，按 ADR 的七个分号分段顺序「信箱,扩展,街道,市县,省州,邮编,国家」取「省州、市县、街道、邮编、国家、信箱、扩展」非空段以空格拼接；输出「姓名\\t地址」两列',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nADR;TYPE=HOME:;;文三路 100 号;杭州市;浙江省;310012;中国\nEND:VCARD', {
      '处理': s => {
        const cards = cardsOf(s)
        return ['姓名\t地址', ...cards.map(c => {
          const adr = c.props.find(p => p.key === 'ADR')
          let addr = ''
          if (adr) {
            const p = splitEscaped(adr.value, ';')
            addr = [4, 3, 2, 5, 6, 0, 1].map(i => (p[i] || '').trim()).filter(Boolean).join(' ')
          }
          return fnOf(c) + '\t' + addr.replace(/[\r\n\t]+/g, ' ')
        })].join('\n')
      }
    })

  /* 20. vCard 稳定 UID 补全 */
  add('contacts-vcard-uid', 'office', 'vCard 稳定 UID 补全',
    '输入 vCard，为缺少 UID 的卡片依据规范化手机、邮箱或姓名生成确定性 UID（urn:contacts:8 位哈希），相同联系人重复运行结果一致；无任何身份信息报中文错误',
    VC_SAMPLE, {
      '处理': s => emitCards(cardsOf(s).map(c => {
        const props = c.props.slice()
        if (props.some(p => p.key === 'UID')) return { props }
        const key = contactKey({ props })
        if (!key) fail('有卡片既无电话、邮箱也无姓名，无法生成稳定 UID')
        props.unshift({ key: 'UID', params: '', value: 'urn:contacts:' + hash32(key) })
        return { props }
      }))
    })

  /* 21. vCard 2.1 升 3.0 */
  add('contacts-vcard-21-to-30', 'office', 'vCard 2.1 升 3.0',
    '输入 vCard 2.1 或 3.0，将 VERSION 改为 3.0，并把 TEL/EMAIL/ADR 的旧式类型参数（如 TEL;CELL:、EMAIL;INTERNET:）改为 TYPE= 形式；不支持 QUOTED-PRINTABLE 编码，遇到报中文错误',
    'BEGIN:VCARD\nVERSION:2.1\nFN:张三\nTEL;CELL:13800138000\nEMAIL;INTERNET:zhangsan@example.com\nEND:VCARD', {
      '处理': s => {
        const OLD = new Set(['CELL', 'HOME', 'WORK', 'VOICE', 'FAX', 'PAGER', 'MOBILE', 'INTERNET', 'PREF', 'MSG', 'BBS', 'MODEM', 'ISDN', 'VIDEO', 'CAR', 'MAIN'])
        return emitCards(cardsOf(s).map(c => ({
          props: c.props.map(p => {
            if (/QUOTED-PRINTABLE/i.test(p.params)) fail('暂不支持 QUOTED-PRINTABLE 编码，请先解码后再升级')
            if (p.key === 'VERSION') return { ...p, value: '3.0' }
            if (!['TEL', 'EMAIL', 'ADR'].includes(p.key) || !p.params) return p
            if (/TYPE=/i.test(p.params)) return p
            const tokens = p.params.replace(/^;/, '').split(';').filter(Boolean).map(x => x.replace(/^"/, '').replace(/"$/, '').toUpperCase())
            if (tokens.some(t => !/^[A-Z0-9-]+$/.test(t))) return p
            const known = tokens.filter(t => OLD.has(t)), other = tokens.filter(t => !OLD.has(t))
            if (!known.length) return p
            const np = ';TYPE=' + known.join(',') + (other.length ? ';' + other.join(';') : '')
            return { ...p, params: np }
          })
        })))
      }
    })

  /* 22. 联系人名单转 vCard */
  add('contacts-list-to-vcard', 'office', '联系人名单转 vCard',
    '首行表头（逗号或制表符分隔，支持姓名/手机/邮箱/公司/职位/备注常见别名，须含姓名或手机），后续每行一名联系人；输出 3.0 vCard 并按 75 字节折行；字段内不支持换行',
    LIST_SAMPLE, {
      '处理': s => {
        const list = parseList(s)
        const hs = list.headers.map(canon)
        if (new Set(hs).size !== hs.length) fail('表头归一化后存在重复列')
        if (!hs.includes('姓名') && !hs.includes('手机')) fail('表头至少包含「姓名」或「手机」列')
        if (!list.rows.length) fail('名单没有数据行')
        return list.rows.map((r, i) => {
          const f = mapRow(hs, r.cells)
          if (!f['姓名'] && !f['手机']) fail('第 ' + r.line + ' 行姓名与手机不能同时为空')
          return makeVCard(f)
        }).join('\n\n')
      }
    })

  /* 23. 联系人 JSON 数组转 vCard */
  add('contacts-json-to-vcard', 'office', 'JSON 联系人转 vCard',
    '输入 JSON 对象数组，对象键支持姓名/手机/邮箱/公司/职位/备注及英文别名，值只能为字符串或数字；每项须至少含一个可识别联系字段；JSON 非法报中文错误',
    '[{"姓名":"张三","手机":"13800138000","公司":"星辰科技"},{"姓名":"李四","邮箱":"lisi@example.org"}]', {
      '处理': s => {
        const t = norm(s)
        let arr
        try { arr = JSON.parse(t) } catch { fail('输入不是有效的 JSON 数组') }
        if (!Array.isArray(arr)) fail('输入应为 JSON 对象数组')
        if (!arr.length) fail('JSON 数组为空')
        return arr.map((o, i) => {
          if (o === null || typeof o !== 'object' || Array.isArray(o)) fail('第 ' + (i + 1) + ' 项不是 JSON 对象')
          const f = {}
          for (const [k, v] of Object.entries(o)) {
            const c = canon(k)
            if (!Object.hasOwn(ALIASES, c)) continue
            if (v !== null && v !== undefined && typeof v !== 'string' && typeof v !== 'number')
              fail('第 ' + (i + 1) + ' 项字段「' + k + '」只能是字符串或数字')
            const str = v === null || v === undefined ? '' : String(v).trim()
            if (str && !f[c]) f[c] = str
          }
          if (!f['姓名'] && !f['手机'] && !f['邮箱']) fail('第 ' + (i + 1) + ' 项没有可用的联系人字段')
          return makeVCard(f)
        }).join('\n\n')
      }
    })

  /* 24. 姓名拆姓与名 */
  add('contacts-name-split', 'office', '中文姓名拆姓与名',
    '每行一个姓名，输出「姓\\t名」；支持常见复姓、间隔号与西文「名 姓」顺序，单字姓名名留空；空行忽略，空输入报中文错误',
    '张三\n欧阳娜娜\n司马相如\nJohn Smith', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入姓名列表')
        return ls.map((ln, i) => {
          try { return splitName(ln).join('\t') }
          catch (e) { fail('第 ' + (i + 1) + ' 行：' + e.message) }
        }).join('\n')
      }
    })

  /* 25. 手机号清洗去重 */
  add('contacts-phone-clean', 'office', '手机号清洗去重',
    '每行一个中国大陆 11 位手机号，去全角字符、空格、连字符及 +86/0086 前缀后校验并按首次顺序去重；非法号码报中文错误',
    '138 0013 8000\n+86 13800138000\n139-1234-5678\n13800138000', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入手机号列表')
        const seen = new Set(), out = []
        ls.forEach((ln, i) => {
          const p = cnMobile(ln, '第 ' + (i + 1) + ' 行手机号')
          if (!seen.has(p)) { seen.add(p); out.push(p) }
        })
        return out.join('\n')
      }
    })

  /* 26. 手机号脱敏 */
  add('contacts-phone-mask', 'office', '手机号脱敏',
    '每行一个中国大陆 11 位手机号（可含 +86 与分隔符），输出「前 3 位 + **** + 后 4 位」并按首次顺序去重；非法号码报中文错误',
    '13800138000\n13912345678', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入手机号列表')
        const seen = new Set(), out = []
        ls.forEach((ln, i) => {
          const p = cnMobile(ln, '第 ' + (i + 1) + ' 行手机号')
          const m = p.slice(0, 3) + '****' + p.slice(7)
          if (!seen.has(m)) { seen.add(m); out.push(m) }
        })
        return out.join('\n')
      }
    })

  /* 27. 邮箱清洗去重 */
  add('contacts-email-clean', 'office', '邮箱清洗去重',
    '每行一个邮箱，去首尾空白、mailto: 与尖括号，域名转小写、本地部分保留原样并校验域名至少两级；按首次顺序去重，非法邮箱报中文错误',
    'ZhangSan@Example.COM\n<lisi@example.org>\nmailto:ZhangSan@example.com', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入邮箱列表')
        const seen = new Set(), out = []
        ls.forEach((ln, i) => {
          const e = cleanEmail(ln, '第 ' + (i + 1) + ' 行邮箱')
          if (!seen.has(e)) { seen.add(e); out.push(e) }
        })
        return out.join('\n')
      }
    })

  /* 28. 名单表头别名归一 */
  add('contacts-field-alias', 'office', '名单表头别名归一',
    '输入带表头的联系人 CSV/TSV（字段内不支持换行），把姓名/手机/邮箱/公司/职位/备注的常见中英文别名归一为标准列名，未识别列保留原名；归一后列重名报中文错误',
    '名字,Mobile,E-mail,单位,职务\n张三,13800138000,zhangsan@example.com,星辰科技,工程师', {
      '处理': s => {
        const list = parseList(s)
        const hs = list.headers.map(canon)
        if (new Set(hs).size !== hs.length) fail('表头归一化后存在重复列：' + hs.join(','))
        if (!list.rows.length) fail('名单没有数据行')
        return joinList(hs, list.rows.map(r => r.cells), list.delim)
      }
    })

  /* 29. 名单列重排补全 */
  add('contacts-field-reorder', 'office', '名单列重排补全',
    '首行目标列顺序（逗号分隔，支持别名），换行后粘贴带表头的联系人 CSV/TSV；按目标顺序重排，未列目标列删除、表中缺失的目标列补空；目标列重复报中文错误',
    '姓名,手机,公司\n' + LIST_SAMPLE, {
      '处理': s => {
        const [head, data] = conf(s)
        const target = items(head).map(x => {
          const c = canon(x)
          if (!c) fail('目标列不能为空')
          return c
        })
        if (new Set(target).size !== target.length) fail('目标列重复')
        const list = parseList(data)
        const hs = list.headers.map(canon)
        const rows = list.rows.map(r => {
          const o = mapRow(hs, r.cells)
          return target.map(t => o[t] || '')
        })
        return joinList(target, rows, list.delim)
      }
    })

  /* 30. 名单字段校验 */
  add('contacts-list-check', 'office', '名单字段校验',
    '输入带表头的联系人 CSV/TSV，按别名识别姓名/手机/邮箱列；检查姓名为空、11 位中国大陆手机号、邮箱格式与列数一致，输出中文逐行诊断；未识别任何联系列报中文错误',
    '姓名,手机,邮箱\n张三,13800138000,zhangsan@example.com\n,12345,bad-mail\n李四,13912345678,', {
      '处理': s => {
        const list = parseList(s)
        const hs = list.headers.map(canon)
        const ix = c => hs.indexOf(c)
        const iName = ix('姓名'), iPhone = ix('手机'), iMail = ix('邮箱')
        if (iName < 0 && iPhone < 0 && iMail < 0) fail('表头未识别到姓名、手机或邮箱列')
        if (!list.rows.length) fail('名单没有数据行')
        const bad = []
        list.rows.forEach(r => {
          const why = []
          if (iName >= 0 && !r.cells[iName]) why.push('姓名为空')
          if (iPhone >= 0 && r.cells[iPhone]) {
            try { cnMobile(r.cells[iPhone], '手机号') } catch (e) { why.push(e.message) }
          }
          if (iMail >= 0 && r.cells[iMail]) {
            try { cleanEmail(r.cells[iMail], '邮箱') } catch (e) { why.push(e.message) }
          }
          if (why.length) bad.push('第 ' + r.line + ' 行：' + why.join('；'))
        })
        return bad.length ? '共 ' + list.rows.length + ' 行，异常 ' + bad.length + ' 行：\n' + bad.join('\n')
          : '共 ' + list.rows.length + ' 行，未发现字段异常'
      }
    })

  /* 31. 多张 vCard 按身份合并 */
  add('contacts-merge-vcard', 'office', 'vCard 多卡字段合并',
    '输入多张 vCard，按 UID、规范手机号、邮箱或姓名任一相同标识连通判定为同一联系人；属性名、参数与值完全相同的行去重合并，按首次出现顺序输出，无标识的卡片单独保留',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:张三\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD', {
      '处理': s => emitCards(groupCards(cardsOf(s)).map(g => {
        const props = g[0].props.slice(), seen = new Set(props.map(propLine))
        for (const c of g.slice(1)) {
          for (const p of c.props) {
            const l = propLine(p)
            if (!seen.has(l)) { props.push(p); seen.add(l) }
          }
        }
        return { props }
      }))
    })

  /* 32. vCard 按身份去重 */
  add('contacts-dedupe-vcard', 'office', 'vCard 按身份去重',
    '输入多张 vCard，按 UID、规范手机号、邮箱或姓名任一相同标识连通判定为同一联系人，仅保留非空属性条数最多的一张（并列保留首次），不合并字段；无标识卡片原样保留',
    'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD', {
      '处理': s => emitCards(groupCards(cardsOf(s)).map(g =>
        g.reduce((best, c) => c.props.filter(p => p.value.trim()).length > best.props.filter(p => p.value.trim()).length ? c : best, g[0])))
    })

  /* 33. 多份名单按手机合并 */
  add('contacts-merge-list', 'office', '多份名单按手机合并',
    '输入至少两份名单，块间以空行分隔，每块须有表头与「手机」列；按 11 位手机号合并行，空单元格由后续非空值补全，双方均非空且不同时保留先出现值；无手机行追加在后',
    LIST_SAMPLE + '\n\n姓名,手机,邮箱,职位\n张三,13800138000,zhangsan@example.com,架构师\n王五,13700137000,wangwu@example.com,主管', {
      '处理': s => {
        const blocks = splitBlocks(s)
        if (blocks.length < 2) fail('请用空行分隔至少两份名单')
        const headers = [], map = new Map(), order = [], noPhone = []
        let delim = ','
        blocks.forEach((b, bi) => {
          const list = parseList(b)
          if (bi === 0) delim = list.delim
          const hs = list.headers.map(canon)
          const pi = hs.indexOf('手机')
          if (pi < 0) fail('第 ' + (bi + 1) + ' 份名单缺少「手机」列')
          for (const h of hs) if (!headers.includes(h)) headers.push(h)
          for (const r of list.rows) {
            const o = mapRow(hs, r.cells)
            const k = phoneKey(o['手机'])
            if (!k) {
              if (o['手机']) fail('第 ' + (bi + 1) + ' 份名单第 ' + r.line + ' 行手机号不是 11 位大陆手机号：' + trunc(o['手机']))
              noPhone.push(o); continue
            }
            if (!map.has(k)) { map.set(k, o); order.push(k) }
            else {
              const cur = map.get(k)
              for (const h of hs) if (!cur[h] && o[h]) cur[h] = o[h]
            }
          }
        })
        const rows = [...order.map(k => headers.map(h => map.get(k)[h] || '')),
          ...noPhone.map(o => headers.map(h => o[h] || ''))]
        return joinList(headers, rows, delim)
      }
    })

  /* 34. 补充名单按手机填空 */
  add('contacts-complement', 'office', '补充名单按手机填空',
    '输入以空行分隔的两份名单：先主名单、后补充名单，均须有表头与「手机」列；仅按 11 位手机号用补充名单填补主名单中的空白单元格，不覆盖已有值、不新增行',
    '姓名,手机,邮箱\n张三,13800138000,\n李四,13912345678,lisi@example.org\n\n手机,邮箱,职位\n13800138000,zhangsan@example.com,架构师\n13700137000,wangwu@example.com,主管', {
      '处理': s => {
        const blocks = splitBlocks(s)
        if (blocks.length !== 2) fail('请用空行分隔主名单与补充名单（共两份）')
        const main = parseList(blocks[0]), supp = parseList(blocks[1])
        const mh = main.headers.map(canon), sh = supp.headers.map(canon)
        if (!mh.includes('手机')) fail('主名单缺少「手机」列')
        if (!sh.includes('手机')) fail('补充名单缺少「手机」列')
        const idx = new Map()
        for (const r of supp.rows) {
          const o = mapRow(sh, r.cells)
          const k = phoneKey(o['手机'])
          if (!k) {
            if (o['手机']) fail('补充名单第 ' + r.line + ' 行手机号不是 11 位大陆手机号：' + trunc(o['手机']))
            continue
          }
          if (!idx.has(k)) idx.set(k, o)
        }
        const rows = main.rows.map(r => {
          const o = mapRow(mh, r.cells)
          const k = phoneKey(o['手机'])
          if (k && idx.has(k)) {
            const s = idx.get(k)
            for (const h of mh) if (!o[h] && s[h]) o[h] = s[h]
          }
          return mh.map(h => o[h] || '')
        })
        return joinList(mh, rows, main.delim)
      }
    })

  /* 35. 名单按手机去重 */
  add('contacts-dedupe-list', 'office', '名单按手机去重',
    '输入带表头且含「手机」列的联系人 CSV/TSV，按 11 位手机号分组，保留非空单元格最多的一行（并列保留首次）；手机为空的行直接保留，非法手机号报中文错误',
    '姓名,手机,邮箱\n张三,13800138000,\n张三,13800138000,zhangsan@example.com\n李四,13912345678,lisi@example.org', {
      '处理': s => {
        const list = parseList(s)
        const hs = list.headers.map(canon)
        const pi = hs.indexOf('手机')
        if (pi < 0) fail('名单缺少「手机」列')
        const map = new Map(), order = []
        list.rows.forEach((r, i) => {
          const k = phoneKey(r.cells[pi])
          if (!k) {
            if (r.cells[pi]) fail('第 ' + r.line + ' 行手机号不是 11 位大陆手机号：' + trunc(r.cells[pi]))
            const key = '\u0000' + i
            map.set(key, { cells: r.cells, score: 0 }); order.push(key); return
          }
          const score = r.cells.filter(Boolean).length
          if (!map.has(k)) { map.set(k, { cells: r.cells, score }); order.push(k) }
          else if (score > map.get(k).score) map.set(k, { cells: r.cells, score })
        })
        return joinList(hs, order.map(k => map.get(k).cells), list.delim)
      }
    })

  /* ---------- node 自测：示例与边界 ---------- */
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) (() => {
    let passed = 0, failed = 0
    const ok = (name, cond) => { cond ? passed++ : (failed++, console.error('失败：' + name)) }
    const eq = (id, s, want, label) => {
      try {
        const got = local[id].actions['处理'](s)
        ok(label || id, got === want)
        if (got !== want) console.error('  期望：' + JSON.stringify(want) + '\n  实际：' + JSON.stringify(got))
      } catch (e) { ok((label || id) + ' 意外抛错：' + e.message, false) }
    }
    const err = (id, s, re, label) => {
      try { local[id].actions['处理'](s); ok((label || id) + ' 应抛中文错误', false) }
      catch (e) { ok((label || id) + ' 错误不符：' + e.message, e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && re.test(e.message)) }
    }
    const S = id => local[id].sample
    const R = (id, s) => local[id].actions['处理'](s === undefined ? S(id) : s)

    /* 结构与注册检查 */
    const metas = Object.values(local), ids = Object.keys(local)
    ok('注册 35 个工具', ids.length === 35)
    ok('id 唯一', new Set(ids).size === 35)
    ok('名称唯一', new Set(metas.map(t => t.name)).size === 35)
    ok('contacts- 前缀且 office 分类', metas.every(t => /^contacts-[a-z0-9-]+$/.test(t.id) && t.cat === 'office'))
    ok('中文名称与含格式限制的说明', metas.every(t => /[\u4e00-\u9fff]/.test(t.name) && t.desc.includes('；') && /[\u4e00-\u9fff]/.test(t.desc)))
    ok('动作均为「处理」且返回文本', metas.every(t => Object.keys(t.actions).join() === '处理' && typeof t.actions['处理'] === 'function'))
    for (const t of metas) {
      try {
        const r = t.actions['处理'](t.sample)
        ok(t.id + ' 示例可用', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r))
      } catch (e) { ok(t.id + ' 示例抛错：' + e.message, false) }
    }
    err('contacts-vcard-check', '', /请输入 vCard/)
    err('contacts-vcard-check', null, /请输入文本/)

    /* 1 校验 */
    eq('contacts-vcard-check', S('contacts-vcard-check'), '校验通过：共 2 张卡片，10 条属性')
    eq('contacts-vcard-check', 'BEGIN:VCARD\nFN:张三\nEND:VCARD', '发现 1 处问题：\n第 1 张卡片缺少 VERSION')
    err('contacts-vcard-check', 'BEGIN:VCARD\nVERSION:3.0\nFN:张三', /缺少 END:VCARD/)
    err('contacts-vcard-check', 'FN:张三\nEND:VCARD', /卡片外出现属性/)
    err('contacts-vcard-check', 'BEGIN:VCARD\nVERSION:3.0\n无冒号行\nEND:VCARD', /属性名不合法/)
    err('contacts-vcard-check', 'BEGIN:VCARD\nVERSION:3.0\nFN张三\nEND:VCARD', /缺少冒号/)

    /* 2 折行还原 */
    eq('contacts-vcard-unfold', S('contacts-vcard-unfold'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nNOTE:备注第一行第二行\nEND:VCARD')
    err('contacts-vcard-unfold', ' 续行\nBEGIN:VCARD\nEND:VCARD', /折行续行/)

    /* 3 75 字节折行 */
    const longNote = '备'.repeat(60)
    const folded = R('contacts-vcard-fold', 'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nNOTE:' + longNote + '\nEND:VCARD')
    ok('折行后每行不超过 75 字节', folded.split('\n').every(l => Buffer.byteLength(l, 'utf8') <= 75))
    eq('contacts-vcard-unfold', folded,
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nNOTE:' + longNote + '\nEND:VCARD')
    eq('contacts-vcard-fold', S('contacts-vcard-fold'), S('contacts-vcard-fold'))
    err('contacts-vcard-fold', 'NOTE:无 BEGIN', /卡片外出现属性/)

    /* 4 空属性清理 */
    eq('contacts-vcard-clean-empty', S('contacts-vcard-clean-empty'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nEND:VCARD')
    eq('contacts-vcard-clean-empty', 'BEGIN:VCARD\nTEL:\nEND:VCARD', 'BEGIN:VCARD\nEND:VCARD')

    /* 5 反转义 / 6 转义 */
    eq('contacts-vcard-unescape', S('contacts-vcard-unescape'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张,三\nNOTE:第一行\n第二行;备注\nEND:VCARD')
    eq('contacts-vcard-escape', S('contacts-vcard-escape'),
      'FN:张\\,三\nNOTE:第一行\\;第二行\\\\备注\nEMAIL;TYPE=INTERNET:a@b.com')
    err('contacts-vcard-escape', '没有冒号', /属性名不合法/)
    eq('contacts-vcard-unescape', 'BEGIN:VCARD\nFN:' + R('contacts-vcard-escape', 'FN:张,三;四\\五').slice(3) + '\nEND:VCARD',
      'BEGIN:VCARD\nFN:张,三;四\\五\nEND:VCARD')

    /* 7 附件剔除 / 8 元数据剔除 */
    eq('contacts-vcard-drop-blobs', S('contacts-vcard-drop-blobs'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEND:VCARD')
    eq('contacts-vcard-drop-meta', 'BEGIN:VCARD\nVERSION:3.0\nUID:urn:contacts:1234\nX-CUSTOM:1\nFN:张三\nEND:VCARD',
      'BEGIN:VCARD\nFN:张三\nEND:VCARD')
    err('contacts-vcard-drop-meta', 'BEGIN:VCARD\nVERSION:3.0\nUID:1\nEND:VCARD', /没有可保留的联系字段/)

    /* 9 卡内属性去重 */
    eq('contacts-vcard-dedupe-props', S('contacts-vcard-dedupe-props'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEND:VCARD')

    /* 10 按姓名排序 */
    eq('contacts-vcard-sort', 'BEGIN:VCARD\nFN:李四\nEND:VCARD\n\nBEGIN:VCARD\nFN:张三\nEND:VCARD',
      'BEGIN:VCARD\nFN:李四\nEND:VCARD\n\nBEGIN:VCARD\nFN:张三\nEND:VCARD')
    ok('排序按拼音自然序', R('contacts-vcard-sort', 'BEGIN:VCARD\nFN:张三\nEND:VCARD\n\nBEGIN:VCARD\nFN:阿明\nEND:VCARD')
      .startsWith('BEGIN:VCARD\nFN:阿明'))
    eq('contacts-vcard-sort', 'BEGIN:VCARD\nVERSION:3.0\nEND:VCARD\n\nBEGIN:VCARD\nFN:张三\nEND:VCARD',
      'BEGIN:VCARD\nFN:张三\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nEND:VCARD')

    /* 11 属性裁剪 / 12 单属性抽取 */
    eq('contacts-vcard-field-pick', S('contacts-vcard-field-pick'),
      'BEGIN:VCARD\nFN:张三\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD\n\nBEGIN:VCARD\nFN:李四\nTEL;TYPE=CELL:13912345678\nEMAIL;TYPE=INTERNET:lisi@example.org\nEND:VCARD')
    err('contacts-vcard-field-pick', 'FN\n' + S('contacts-vcard-field-pick').split('\n').slice(1).join('\n').replace(/FN:[^\n]+\n/g, ''), /没有匹配/)
    eq('contacts-vcard-extract', S('contacts-vcard-extract'), '13800138000\n13912345678')
    err('contacts-vcard-extract', 'TEL;EMAIL\n' + VC_SAMPLE, /只能填写一个/)

    /* 13 CSV / 14 JSONL */
    eq('contacts-vcard-to-csv', S('contacts-vcard-to-csv'),
      '姓名,手机,邮箱,公司,职位,备注\n张三,13800138000,zhangsan@example.com,星辰科技,工程师,\n李四,13912345678,lisi@example.org,,,')
    eq('contacts-vcard-to-csv', 'BEGIN:VCARD\nFN:张,三\nNOTE:"你好"\nEND:VCARD',
      '姓名,手机,邮箱,公司,职位,备注\n"张,三",,,,,"""你好"""')
    const jl = R('contacts-vcard-to-jsonl', S('contacts-vcard-to-jsonl')).split('\n').map(JSON.parse)
    ok('JSONL 两张卡片', jl.length === 2 && jl[0].FN === '张三' && jl[1].TEL === '13912345678')

    /* 15 FN from N / 16 N from FN */
    eq('contacts-vcard-fn-from-n', S('contacts-vcard-fn-from-n'),
      'BEGIN:VCARD\nVERSION:3.0\nN:欧阳;娜娜;;;\nFN:欧阳娜娜\nTEL;TYPE=CELL:13800138000\nEND:VCARD')
    err('contacts-vcard-fn-from-n', 'BEGIN:VCARD\nFN:张三\nEND:VCARD', /没有找到 N/)
    eq('contacts-vcard-n-from-fn', S('contacts-vcard-n-from-fn'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:司马相如\nN:司马;相如;;;\nTEL;TYPE=CELL:13800138000\nEND:VCARD')
    eq('contacts-vcard-n-from-fn', 'BEGIN:VCARD\nFN:John Smith\nEND:VCARD',
      'BEGIN:VCARD\nFN:John Smith\nN:Smith;John;;;\nEND:VCARD')
    eq('contacts-vcard-n-from-fn', 'BEGIN:VCARD\nFN:张三\nN:张;三;;;\nEND:VCARD', 'BEGIN:VCARD\nFN:张三\nN:张;三;;;\nEND:VCARD')

    /* 17 E.164 / 18 TEL 拆分 / 19 ADR */
    eq('contacts-vcard-tel-e164', S('contacts-vcard-tel-e164'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nORG:星辰科技;研发部\nTITLE:工程师\nTEL;TYPE=CELL:+8613800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:李四\nTEL;TYPE=CELL:+8613912345678\nEMAIL;TYPE=INTERNET:lisi@example.org\nEND:VCARD')
    eq('contacts-vcard-tel-e164', '86\nBEGIN:VCARD\nTEL;TYPE=WORK:010-88886666\nTEL;TYPE=CELL:＋８６ １３８００１３８０００\nEND:VCARD',
      'BEGIN:VCARD\nTEL;TYPE=WORK:+861088886666\nTEL;TYPE=CELL:+8613800138000\nEND:VCARD')
    err('contacts-vcard-tel-e164', '86\nBEGIN:VCARD\nTEL:123\nEND:VCARD', /无法按默认国家码/)
    err('contacts-vcard-tel-e164', '8a\nBEGIN:VCARD\nTEL:13800138000\nEND:VCARD', /默认国家码/)
    eq('contacts-vcard-tel-split', S('contacts-vcard-tel-split'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nTEL;TYPE=CELL:13912345678\nEND:VCARD')
    err('contacts-vcard-tel-split', 'BEGIN:VCARD\nTEL:13800138000;abc\nEND:VCARD', /非法字符/)
    eq('contacts-vcard-adr-format', S('contacts-vcard-adr-format'),
      '姓名\t地址\n张三\t浙江省 杭州市 文三路 100 号 310012 中国')
    eq('contacts-vcard-adr-format', 'BEGIN:VCARD\nFN:李四\nEND:VCARD', '姓名\t地址\n李四\t')

    /* 20 UID / 21 版本升级 */
    const u1 = R('contacts-vcard-uid', S('contacts-vcard-uid'))
    ok('UID 稳定且包含 urn:contacts:', u1 === R('contacts-vcard-uid', u1) && /UID:urn:contacts:[0-9a-f]{8}/.test(u1))
    ok('UID 对 +86 与 0086 一致',
      R('contacts-vcard-uid', 'BEGIN:VCARD\nFN:张三\nTEL;TYPE=CELL:+86 13800138000\nEND:VCARD')
        === R('contacts-vcard-uid', 'BEGIN:VCARD\nFN:张三\nTEL;TYPE=CELL:0086-13800138000\nEND:VCARD')
        .replace('0086-13800138000', '+86 13800138000'))
    err('contacts-vcard-uid', 'BEGIN:VCARD\nVERSION:3.0\nEND:VCARD', /无法生成稳定 UID/)
    eq('contacts-vcard-21-to-30', S('contacts-vcard-21-to-30'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD')
    eq('contacts-vcard-21-to-30', 'BEGIN:VCARD\nVERSION:2.1\nTEL;WORK;VOICE:010-88886666\nEND:VCARD',
      'BEGIN:VCARD\nVERSION:3.0\nTEL;TYPE=WORK,VOICE:010-88886666\nEND:VCARD')
    err('contacts-vcard-21-to-30', 'BEGIN:VCARD\nVERSION:2.1\nNOTE;ENCODING=QUOTED-PRINTABLE:abc=\nEND:VCARD', /QUOTED-PRINTABLE/)

    /* 22 名单转 vCard / 23 JSON 转 vCard */
    eq('contacts-list-to-vcard', S('contacts-list-to-vcard'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nN:张;三;;;\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nORG:星辰科技\nTITLE:工程师\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:李四\nN:李;四;;;\nTEL;TYPE=CELL:13912345678\nEMAIL;TYPE=INTERNET:lisi@example.org\nORG:明月设计\nTITLE:设计师\nEND:VCARD')
    err('contacts-list-to-vcard', '公司,职位\n星辰科技,工程师\n', /至少包含/)
    err('contacts-list-to-vcard', '姓名,手机\n,abc\n', /不是有效的 11 位/)
    eq('contacts-json-to-vcard', S('contacts-json-to-vcard'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nN:张;三;;;\nTEL;TYPE=CELL:13800138000\nORG:星辰科技\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:3.0\nFN:李四\nN:李;四;;;\nEMAIL;TYPE=INTERNET:lisi@example.org\nEND:VCARD')
    err('contacts-json-to-vcard', '{bad}', /JSON 数组/)
    err('contacts-json-to-vcard', '[{"未知":1}]', /没有可用的联系人字段/)

    /* 24 姓名拆分 / 25 手机号 / 26 脱敏 / 27 邮箱 */
    eq('contacts-name-split', S('contacts-name-split'), '张\t三\n欧阳\t娜娜\n司马\t相如\nSmith\tJohn')
    err('contacts-name-split', '', /请输入姓名列表/)
    eq('contacts-phone-clean', S('contacts-phone-clean'), '13800138000\n13912345678')
    err('contacts-phone-clean', '1380013800', /11 位/)
    eq('contacts-phone-mask', S('contacts-phone-mask'), '138****8000\n139****5678')
    eq('contacts-email-clean', S('contacts-email-clean'), 'ZhangSan@example.com\nlisi@example.org')
    err('contacts-email-clean', 'a@b', /格式不合法/)

    /* 28 别名 / 29 重排 / 30 校验 */
    eq('contacts-field-alias', S('contacts-field-alias'),
      '姓名,手机,邮箱,公司,职位\n张三,13800138000,zhangsan@example.com,星辰科技,工程师')
    err('contacts-field-alias', '姓名,名字\n张三,李四\n', /重复列/)
    eq('contacts-field-reorder', S('contacts-field-reorder'),
      '姓名,手机,公司\n张三,13800138000,星辰科技\n李四,13912345678,明月设计')
    eq('contacts-field-reorder', '邮箱,职位,备注\n' + LIST_SAMPLE,
      '邮箱,职位,备注\nzhangsan@example.com,工程师,\nlisi@example.org,设计师,')
    err('contacts-field-reorder', '姓名,姓名\n' + LIST_SAMPLE, /目标列重复/)
    eq('contacts-list-check', S('contacts-list-check'),
      '共 3 行，异常 1 行：\n第 3 行：姓名为空；手机号不是有效的 11 位中国大陆手机号：12345；邮箱格式不合法：bad-mail')
    err('contacts-list-check', '甲,乙\n1,2\n', /未识别到/)

    /* 31 vCard 合并 / 32 vCard 去重 */
    eq('contacts-merge-vcard', S('contacts-merge-vcard'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD')
    eq('contacts-dedupe-vcard', S('contacts-dedupe-vcard'),
      'BEGIN:VCARD\nVERSION:3.0\nFN:张三\nTEL;TYPE=CELL:13800138000\nEMAIL;TYPE=INTERNET:zhangsan@example.com\nEND:VCARD')
    ok('无身份卡片独立保留', R('contacts-merge-vcard', 'BEGIN:VCARD\nVERSION:3.0\nEND:VCARD').includes('BEGIN:VCARD'))

    /* 33 多名单合并 / 34 补充填空 / 35 名单去重 */
    eq('contacts-merge-list', S('contacts-merge-list'),
      '姓名,手机,邮箱,公司,职位\n张三,13800138000,zhangsan@example.com,星辰科技,工程师\n李四,13912345678,lisi@example.org,明月设计,设计师\n王五,13700137000,wangwu@example.com,,主管')
    err('contacts-merge-list', LIST_SAMPLE, /至少两份名单/)
    err('contacts-merge-list', '姓名,手机\n张三,13800138000\n\n姓名,邮箱\n张三,a@b.com\n', /缺少「手机」列/)
    eq('contacts-merge-list', '姓名\t手机\t邮箱\n张三\t13800138000\t\n\n姓名\t手机\t职位\n张三\t13800138000\t主管\n王五\t\t无手机',
      '姓名\t手机\t邮箱\t职位\n张三\t13800138000\t\t主管\n王五\t\t\t无手机')
    eq('contacts-complement', S('contacts-complement'),
      '姓名,手机,邮箱\n张三,13800138000,zhangsan@example.com\n李四,13912345678,lisi@example.org')
    ok('补充名单不新增行', R('contacts-complement', S('contacts-complement')).split('\n').length === 3)
    err('contacts-complement', LIST_SAMPLE, /共两份/)
    eq('contacts-dedupe-list', S('contacts-dedupe-list'),
      '姓名,手机,邮箱\n张三,13800138000,zhangsan@example.com\n李四,13912345678,lisi@example.org')
    err('contacts-dedupe-list', '姓名,手机\n张三,123\n', /不是 11 位/)
    eq('contacts-dedupe-list', '姓名,手机,邮箱\n,13800138000,\n张三,13800138000,x@y.com',
      '姓名,手机,邮箱\n张三,13800138000,x@y.com')

    /* 规模限制与错误处理 */
    err('contacts-vcard-check', 'A'.repeat(300001), /30 万字符/)
    err('contacts-list-to-vcard', '姓名,手机\n"甲,乙', /引号未闭合/)
    eq('contacts-name-split', '张三\n\n', '张\t三')

    if (failed) { console.error('contacts.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项'); process.exitCode = 1 }
    else console.log('contacts.js 自测通过：' + passed + ' 项断言（35 个 contacts- 工具）。')
  })()
})()
