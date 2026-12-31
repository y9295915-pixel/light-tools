/* mailtext.js —— 35 个离线邮件文本处理工具（cat=office，id 前缀 mailtext-）
 * 全部工具只离线处理粘贴的邮件头、正文、MIME 与往来记录；不发信、不联网、不读文件。
 * 统一注册：add('mailtext-xxx', 'office', 中文名, 含格式与限制的说明, 示例字符串, {'处理': s => 非空字符串})
 * 输入格式或取值不符合限制时抛出中文错误；直接运行 node mailtext.js 执行内置示例与边界自测。
 */
;(function (root) {
  'use strict'

  const local = {}
  const add = (id, cat, name, desc, sample, actions) => {
    const entry = { id, cat, name, desc, sample, actions }
    local[id] = entry
    if (typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions)
    else if (Array.isArray(root.tools)) root.tools.push(entry)
  }

  const MAX_CHARS = 300000
  const MAX_LINES = 20000
  const MAX_OUT = 400000
  const fail = m => { throw Error(m) }
  const trunc = (s, n = 40) => { const t = String(s); return t.length > n ? t.slice(0, n) + '…' : t }
  const norm = s => {
    if (typeof s !== 'string') fail('请输入文本')
    const t = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')
    if (!t.length) fail('输入内容为空')
    if (t.length > MAX_CHARS) fail('输入超过 30 万字符，请分批处理')
    return t
  }
  const emit = value => {
    const s = Array.isArray(value) ? value.join('\n') : String(value)
    if (!s.trim()) fail('处理结果为空，请检查输入内容')
    if (s.length > MAX_OUT) fail('结果超过 40 万字符，请减少输入后分批处理')
    if (/NaN|Infinity|undefined/.test(s)) fail('处理结果异常，请检查输入格式')
    return s
  }
  const pad2 = n => String(n).padStart(2, '0')
  const fmt = (x, d = 2) => {
    if (!Number.isFinite(x)) fail('数值超出可表示范围')
    let s = x.toFixed(d)
    if (s.includes('.')) s = s.replace(/\.?0+$/, '')
    return s === '-0' ? '0' : s
  }
  const pct = (a, b) => fmt(b ? a / b * 100 : 0, 2) + '%'
  const coll = new Intl.Collator('zh-CN', { numeric: true })

  /* ---------- UTF-8、Base64、Quoted-Printable 与 RFC 2047 ---------- */
  function utf8Bytes(str) {
    const out = []
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i)
      if (c < 0x80) out.push(c)
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const d = str.charCodeAt(++i)
        if (d < 0xdc00 || d > 0xdfff) fail('文本含不合法的代理字符')
        const cp = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00)
        out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63))
      } else if (c >= 0xdc00 && c <= 0xdfff) fail('文本含不合法的代理字符')
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    }
    return out
  }
  function utf8Decode(bytes, label = 'UTF-8') {
    let out = '', i = 0
    while (i < bytes.length) {
      const b = bytes[i]
      let cp, n
      if (b < 0x80) { cp = b; n = 0 }
      else if (b >= 0xc2 && b <= 0xdf) { cp = b & 31; n = 1 }
      else if (b >= 0xe0 && b <= 0xef) { cp = b & 15; n = 2 }
      else if (b >= 0xf0 && b <= 0xf4) { cp = b & 7; n = 3 }
      else fail(label + ' 字节序列不合法')
      if (i + n >= bytes.length) fail(label + ' 字节序列不完整')
      for (let k = 1; k <= n; k++) {
        const c = bytes[i + k]
        if ((c & 0xc0) !== 0x80) fail(label + ' 字节序列不合法')
        cp = (cp << 6) | (c & 63)
      }
      if ((n === 2 && cp < 0x800) || (n === 3 && cp < 0x10000) ||
          cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) fail(label + ' 字节序列不合法')
      out += String.fromCodePoint(cp)
      i += n + 1
    }
    return out
  }
  function bytesToText(bytes, charset) {
    const cs = String(charset || 'utf-8').trim().toLowerCase().replace(/^["']|["']$/g, '')
    if (cs === 'utf-8' || cs === 'utf8' || cs === 'unicode-1-1-utf-8') return utf8Decode(bytes, 'UTF-8')
    if (['us-ascii', 'ascii', 'iso-8859-1', 'iso8859-1', 'latin1', 'latin-1'].includes(cs))
      return bytes.map(b => String.fromCharCode(b)).join('')
    if (typeof TextDecoder === 'undefined') fail('当前环境不支持邮件字符集：' + cs)
    try {
      return new TextDecoder(cs === 'gbk' || cs === 'gb2312' ? 'gb18030' : cs, { fatal: true })
        .decode(new Uint8Array(bytes))
    } catch { fail('不支持或无法解码的邮件字符集：' + cs) }
  }
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const b64val = c => { const i = B64.indexOf(c); return i < 0 ? -1 : i }
  function base64Bytes(s, label = 'Base64') {
    const t = String(s).replace(/\s+/g, '')
    if (!t) fail(label + ' 内容为空')
    if (t.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) fail(label + ' 编码不合法')
    const out = []
    for (let i = 0; i < t.length; i += 4) {
      const a = b64val(t[i]), b = b64val(t[i + 1])
      const c = t[i + 2] === '=' ? 0 : b64val(t[i + 2])
      const d = t[i + 3] === '=' ? 0 : b64val(t[i + 3])
      if (a < 0 || b < 0 || c < 0 || d < 0) fail(label + ' 编码不合法')
      out.push((a << 2) | (b >> 4))
      if (t[i + 2] !== '=') out.push(((b & 15) << 4) | (c >> 2))
      if (t[i + 3] !== '=') out.push(((c & 3) << 6) | d)
    }
    return out
  }
  function qpBytes(s) {
    const t = String(s).replace(/\r\n?/g, '\n')
    const bytes = []
    for (let i = 0; i < t.length; i++) {
      const ch = t[i]
      if (ch === '=') {
        if (t[i + 1] === '\n') { i++; continue }
        let j = i + 1
        while (j < t.length && (t[j] === ' ' || t[j] === '\t')) j++
        if (t[j] === '\n') { i = j; continue }
        const h = t.slice(i + 1, i + 3)
        if (!/^[0-9A-Fa-f]{2}$/.test(h)) fail('Quoted-Printable 转义序列不合法：' + trunc(t.slice(i, i + 6)))
        bytes.push(parseInt(h, 16)); i += 2
      } else bytes.push(...utf8Bytes(ch))
    }
    return bytes
  }
  const qpDecode = (s, cs = 'utf-8') => bytesToText(qpBytes(s), cs)
  const EWORD = /=\?([A-Za-z0-9!#$%&'*+\-.^_`|~]+)\?([bBqQ])\?([^?\s]*)\?=/g
  function decodeOneWord(charset, enc, text) {
    let bytes
    if (enc.toUpperCase() === 'B') bytes = base64Bytes(text, '编码字 Base64')
    else {
      if (/[^\x21-\x7e]/.test(text)) fail('编码字 Q 部分含非法字符')
      bytes = []
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '_') bytes.push(32)
        else if (text[i] === '=') {
          const h = text.slice(i + 1, i + 3)
          if (!/^[0-9A-Fa-f]{2}$/.test(h)) fail('编码字 Q 部分十六进制转义不合法')
          bytes.push(parseInt(h, 16)); i += 2
        } else bytes.push(text.charCodeAt(i))
      }
    }
    return bytesToText(bytes, charset)
  }
  function decodeWords(s) {
    const str = String(s)
    let out = '', last = 0, m, prevEnd = -1
    EWORD.lastIndex = 0
    while ((m = EWORD.exec(str)) !== null) {
      const gap = str.slice(last, m.index)
      out += (prevEnd === last && /^[ \t]*$/.test(gap)) ? '' : gap
      out += decodeOneWord(m[1], m[2], m[3])
      last = EWORD.lastIndex
      prevEnd = last
    }
    return out + str.slice(last)
  }
  function hash32(s) {
    let h = 0x811c9dc5
    for (const b of utf8Bytes(s)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0 }
    return h.toString(16).padStart(8, '0')
  }

  /* ---------- 邮件头、地址、日期、主题、引用基础解析 ---------- */
  const FIELD_LINE = /^([!-9;-~]+):[ \t]?(.*)$/
  function unfold(lines, offset = 1) {
    const out = []
    lines.forEach((ln, i) => {
      if (/^[ \t]/.test(ln)) {
        if (!out.length) fail('邮件头第 ' + (offset + i) + ' 行是非法折行续行')
        out[out.length - 1] += ' ' + ln.trim()
      } else out.push(ln)
    })
    return out
  }
  function headerFields(lines, offset = 1, label = '邮件头') {
    const out = []
    unfold(lines, offset).forEach((ln, i) => {
      const m = FIELD_LINE.exec(ln)
      if (!m) fail(label + '第 ' + (offset + i) + ' 行不是合法字段：' + trunc(ln))
      out.push({ name: m[1], value: decodeWords(m[2].trim()), raw: m[2].trim(), line: offset + i })
    })
    if (!out.length) fail(label + '没有可用字段')
    return out
  }
  function parseMail(text) {
    const lines = norm(text).split('\n')
    let start = 0
    if (/^From \S+ /.test(lines[0])) start = 1
    let sep = start
    while (sep < lines.length && lines[sep].trim() !== '') sep++
    const fields = headerFields(lines.slice(start, sep), start + 1)
    return { fields, body: lines.slice(sep + 1).join('\n').replace(/^\n+/, ''), mbox: start ? lines[0] : '' }
  }
  const field = (fields, name) => fields.find(f => f.name.toLowerCase() === name.toLowerCase()) || null
  const fieldAll = (fields, name) => fields.filter(f => f.name.toLowerCase() === name.toLowerCase())
  function messageBlocks(s) {
    const lines = norm(s).split('\n')
    const blocks = [], cur = []
    for (const ln of lines) {
      if (/^-{3,}$/.test(ln.trim()) || /^From \S+ /.test(ln)) {
        if (cur.join('\n').trim()) blocks.push(cur.join('\n'))
        cur.length = 0
      } else cur.push(ln)
    }
    if (cur.join('\n').trim()) blocks.push(cur.join('\n'))
    if (!blocks.length) fail('未找到邮件块')
    return blocks
  }
  function rows(s) {
    const ls = norm(s).split('\n')
    if (ls.length > MAX_LINES) fail('输入超过 2 万行，请分批处理')
    return ls.map((ln, i) => ({ line: i + 1, cells: ln.split('\t').map(c => c.trim()) }))
      .filter(r => r.cells.some(Boolean))
  }
  const validAddr = s => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(s)
  function splitAddrList(s) {
    const out = [], cur = []
    let quoted = false, angled = false
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if (c === '\\' && quoted && i + 1 < s.length) { cur.push(c, s[++i]); continue }
      if (c === '"') quoted = !quoted
      else if (c === '<') angled = true
      else if (c === '>') angled = false
      else if (c === ',' && !quoted && !angled) { out.push(cur.join('').trim()); cur.length = 0; continue }
      cur.push(c)
    }
    if (quoted) fail('地址显示名引号未闭合')
    if (angled) fail('邮件地址缺少右尖括号')
    out.push(cur.join('').trim())
    return out.filter(Boolean)
  }
  function parseOneAddr(tok) {
    const t = tok.trim()
    if (!t.includes('<')) {
      const addr = t.replace(/^<|>$/g, '').trim()
      if (!validAddr(addr)) fail('邮件地址格式不合法：' + trunc(t))
      return { display: '', addr }
    }
    const m = /^(.*?)<([^<>]*)>$/.exec(t)
    if (!m) fail('邮件地址格式不合法：' + trunc(t))
    let disp = m[1].trim()
    if (disp.startsWith('"')) {
      if (!disp.endsWith('"')) fail('地址显示名引号未闭合：' + trunc(t))
      disp = disp.slice(1, -1).replace(/\\(["\\])/g, '$1')
    }
    const addr = m[2].trim()
    if (!validAddr(addr)) fail('邮件地址格式不合法：' + trunc(t))
    return { display: disp, addr }
  }
  const parseAddresses = s => splitAddrList(decodeWords(s)).map(parseOneAddr)
  const fmtAddr = a => a.display ? a.display + ' <' + a.addr + '>' : a.addr

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
  const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  function makeDate(y, mo, d, hh, mi, ss, offset, raw) {
    if (!Number.isInteger(y) || y < 1 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31 ||
        hh < 0 || hh > 23 || mi < 0 || mi > 59 || ss < 0 || ss > 59) fail('邮件日期数值不合法：' + trunc(raw))
    if (Math.abs(offset) > 840) fail('邮件时区偏移超出范围：' + trunc(raw))
    const ms = Date.UTC(y, mo - 1, d, hh, mi, ss) - offset * 60000
    const back = new Date(ms + offset * 60000)
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d)
      fail('邮件日期不存在：' + trunc(raw))
    return { ms, offset, raw }
  }
  function parseDateValue(raw) {
    const s = decodeWords(String(raw)).trim()
    let m = /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([+-])(\d{2}):?(\d{2})|(GMT|UT|UTC|Z))?$/i.exec(s)
    if (m) {
      const off = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) : (m[10] ? 0 : 480)
      return makeDate(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]), Number(m[4]),
        Number(m[5]), m[6] ? Number(m[6]) : 0, off, s)
    }
    m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(Z|([+-])(\d{2}):?(\d{2}))?)?$/i.exec(s)
    if (m) {
      let off = 480
      if (m[7]) off = m[7].toUpperCase() === 'Z' ? 0 : (m[8] === '-' ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10]))
      return makeDate(Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : 0,
        m[5] ? Number(m[5]) : 0, m[6] ? Number(m[6]) : 0, off, s)
    }
    fail('邮件日期格式不合法：' + trunc(s))
  }
  const utcText = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const offsetText = off => (off === 0 ? 'UTC' : (off > 0 ? '+' : '-') + pad2(Math.floor(Math.abs(off) / 60)) + ':' + pad2(Math.abs(off) % 60))
  function localParts(ms, zone = 480) {
    const d = new Date(ms + zone * 60000)
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: d.getUTCHours(),
      mi: d.getUTCMinutes(), ss: d.getUTCSeconds(), wd: WD[d.getUTCDay()],
      key: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()),
      clock: pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) }
  }
  const humanMinutes = mins => {
    if (mins < 0) fail('时间倒挂，回复早于原邮件')
    const d = Math.floor(mins / 1440), h = Math.floor((mins - d * 1440) / 60), m = mins - d * 1440 - h * 60
    const parts = []
    if (d) parts.push(d + ' 天')
    if (h) parts.push(h + ' 小时')
    if (m || !parts.length) parts.push(m + ' 分')
    return parts.join(' ')
  }

  const RE_PREFIX = /^((?:fwdn|fwd|fw|re)(?:\s*\[\d+\])?|回复|答复|转发|转寄)\s*[:：]\s*/i
  function prefixInfo(s) {
    let t = String(s).replace(/\s+/g, ' ').trim(), levels = 0, type = '原始'
    for (;;) {
      const m = RE_PREFIX.exec(t)
      if (!m) break
      levels++
      type = /^(?:fwdn|fwd|fw|转发|转寄)/i.test(m[1]) ? '转发' : '回复'
      t = t.slice(m[0].length).trim()
    }
    return { levels, type, core: t }
  }
  const stripPrefixes = s => prefixInfo(s).core
  const subjectKey = s => stripPrefixes(s).replace(/^(?:\[[^\]]+\]\s*)+/, '').replace(/\s+/g, ' ').trim().toLowerCase()

  const Q_MARKERS = [
    /^-{5,}Original Message-{5,}\s*$/i,
    /^On .+ wrote:\s*$/i,
    /^在 .+ 写道[：:]?\s*$/
  ]
  const quoteDepth = ln => { const m = /^((?:>[ \t]*)+)/.exec(ln); return m ? (m[1].match(/>/g) || []).length : 0 }
  const isQuoteLine = ln => quoteDepth(ln) > 0 || Q_MARKERS.some(re => re.test(ln.trim()))
  const quoteBoundary = lines => lines.findIndex(isQuoteLine)
  const signatureIndex = lines => lines.findIndex(ln => ln === '-- ' || ln === '--')

  /* ---------- MIME 解析 ---------- */
  function parseParams(headerValue) {
    const s = String(headerValue || '')
    const semi = s.indexOf(';')
    if (semi < 0) return { type: s.trim(), params: {} }
    const type = s.slice(0, semi).trim()
    const rest = s.slice(semi + 1)
    const params = {}
    let i = 0
    while (i < rest.length) {
      while (i < rest.length && /[;\s]/.test(rest[i])) i++
      if (i >= rest.length) break
      let key = ''
      while (i < rest.length && !/[;\s=]/.test(rest[i])) key += rest[i++]
      while (i < rest.length && /\s/.test(rest[i])) i++
      if (rest[i] !== '=') fail('MIME 参数格式不合法：' + trunc(key))
      i++
      while (i < rest.length && /\s/.test(rest[i])) i++
      let val = ''
      if (rest[i] === '"') {
        i++
        while (i < rest.length && rest[i] !== '"') {
          if (rest[i] === '\\' && i + 1 < rest.length) { val += rest[i + 1]; i += 2 }
          else val += rest[i++]
        }
        if (i >= rest.length) fail('MIME 参数引号未闭合：' + key)
        i++
      } else {
        while (i < rest.length && !/[;\s]/.test(rest[i])) val += rest[i++]
      }
      if (key) params[key.toLowerCase()] = val
    }
    return { type, params }
  }
  const decodePercent = (v, charset) => {
    const bytes = []
    for (let i = 0; i < v.length; i++) {
      if (v[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(v.slice(i + 1, i + 3))) {
        bytes.push(parseInt(v.slice(i + 1, i + 3), 16)); i += 2
      } else bytes.push(...utf8Bytes(v[i]))
    }
    try { return bytesToText(bytes, charset || 'utf-8') } catch { return decodeWords(v) }
  }
  function decodeExtValue(v) {
    const m = /^([^']*)'[^']*'(.*)$/.exec(v)
    return m ? decodePercent(m[2], m[1] || 'utf-8') : decodePercent(v, 'utf-8')
  }
  function filenameOf(params) {
    for (const k of ['filename*', 'name*']) if (params[k]) return decodeExtValue(params[k])
    for (const base of ['filename', 'name']) {
      const keys = Object.keys(params).filter(k => new RegExp('^' + base + '\\*\\d+\\*?$').test(k))
      if (!keys.length) continue
      keys.sort((a, b) => Number(a.match(/\*(\d+)/)[1]) - Number(b.match(/\*(\d+)/)[1]))
      const joined = keys.map(k => params[k]).join('')
      return keys.some(k => k.endsWith('*')) ? decodeExtValue(joined) : decodeWords(joined)
    }
    return params.filename || params.name || ''
  }
  function decodePart(cte, raw, charset) {
    const cs = charset || 'utf-8'
    if (cte === 'base64') { const bytes = base64Bytes(raw, 'Base64 部件'); return { bytes, text: bytesToText(bytes, cs) } }
    if (cte === 'quoted-printable') { const text = qpDecode(raw, cs); return { bytes: utf8Bytes(text), text } }
    if (cte === '' || cte === '7bit' || cte === '8bit' || cte === 'binary')
      return { bytes: utf8Bytes(raw), text: raw }
    fail('不支持的 Content-Transfer-Encoding：' + cte)
  }
  function boundaryParts(body, boundary) {
    if (!boundary) fail('multipart 邮件缺少 boundary 参数')
    const esc = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const open = new RegExp('^--' + esc + '[ \\t]*$')
    const close = new RegExp('^--' + esc + '--[ \\t]*$')
    const segs = [], cur = []
    let closed = false
    for (const ln of body.split('\n')) {
      if (open.test(ln)) { segs.push(cur.join('\n').replace(/^\n/, '')); cur.length = 0; continue }
      if (close.test(ln)) { segs.push(cur.join('\n').replace(/^\n/, '')); cur.length = 0; closed = true; break }
      cur.push(ln)
    }
    if (!segs.length) fail('正文中未找到 MIME 边界：' + boundary)
    if (!closed) fail('MIME 结束边界缺失：' + boundary)
    return segs.filter(s => s.trim() !== '')
  }
  function mimeParts(text) {
    const mail = parseMail(text)
    const out = []
    function walk(fields, body, depth, path, isRoot) {
      const ct = parseParams(field(fields, 'content-type')?.value || (isRoot ? 'text/plain; charset=utf-8' : ''))
      const cd = parseParams(field(fields, 'content-disposition')?.value || '')
      const cte = (field(fields, 'content-transfer-encoding')?.value || '').trim().toLowerCase()
      const filename = filenameOf(cd.params) || filenameOf(ct.params)
      const type = (ct.type || (isRoot ? 'text/plain' : '')).toLowerCase()
      const entry = { path, depth, type, cte, filename, fields, body, multipart: type.startsWith('multipart/') }
      out.push(entry)
      if (entry.multipart) {
        const segs = boundaryParts(body, ct.params.boundary)
        segs.forEach((seg, i) => {
          const lines = seg.split('\n')
          let sep = 0
          while (sep < lines.length && lines[sep].trim() !== '') sep++
          if (sep === 0) fail('MIME 部件 ' + path + '.' + (i + 1) + ' 缺少头部')
          if (sep >= lines.length) fail('MIME 部件 ' + path + '.' + (i + 1) + ' 缺少正文分隔空行')
          const pf = headerFields(lines.slice(0, sep), 1, 'MIME 部件头 ')
          walk(pf, lines.slice(sep + 1).join('\n').replace(/^\n+/, ''), depth + 1, path + '.' + (i + 1), false)
        })
      } else {
        const decoded = decodePart(cte, body, ct.params.charset)
        entry.bytes = decoded.bytes.length
        entry.text = decoded.text
        entry.attachment = /^attachment/i.test(cd.type) || Boolean(filename) || (type !== '' && !type.startsWith('text/'))
      }
    }
    walk(mail.fields, mail.body, 0, '1', true)
    return out
  }
  const leafParts = parts => parts.filter(p => !p.multipart)
  const extOf = name => {
    const base = name.replace(/^.*[\\/]/, '')
    const i = base.lastIndexOf('.')
    return i > 0 ? base.slice(i + 1).toLowerCase() : '无扩展名'
  }

  /* ---------- 示例数据 ---------- */
  const HEAD_SAMPLE = [
    'From: =?UTF-8?B?5byg5LiJ?= <zhangsan@example.com>',
    'To: "李四" <lisi@example.org>, wangwu@example.net',
    'Subject: =?UTF-8?Q?=E9=A1=B9=E7=9B=AE=20=E5=91=A8=E6=8A=A5?=',
    'Date: Mon, 15 Jan 2024 09:30:00 +0800',
    'Message-ID: <a1@example.com>',
    'MIME-Version: 1.0',
    '',
    '你好，附件见下。'
  ].join('\n')
  const MIME_SAMPLE = [
    'From: alice@example.com',
    'To: bob@example.org',
    'Subject: 季度报告',
    'Date: Mon, 15 Jan 2024 09:30:00 +0800',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="BOUND1"',
    '',
    '--BOUND1',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    '正文说明',
    '--BOUND1',
    'Content-Type: application/pdf; name="报告.pdf"',
    'Content-Disposition: attachment; filename="报告.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    '5L2g5aW9',
    '--BOUND1',
    'Content-Type: text/csv; charset=utf-8',
    'Content-Disposition: attachment; filename="data.csv"',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'a,b=0Ac,3',
    '--BOUND1--'
  ].join('\n')
  const MAIL_BLOCKS = [
    'Message-ID: <m1@team.example>\nSubject: [项目] 周报\nDate: Mon, 15 Jan 2024 09:00:00 +0800\nFrom: alice@example.com',
    'Message-ID: <m2@team.example>\nIn-Reply-To: <m1@team.example>\nReferences: <m1@team.example>\nSubject: Re: [项目] 周报\nDate: Mon, 15 Jan 2024 10:30:00 +0800\nFrom: bob@example.org',
    'Message-ID: <m3@team.example>\nIn-Reply-To: <m2@team.example>\nReferences: <m1@team.example> <m2@team.example>\nSubject: Re: 周报\nDate: Tue, 16 Jan 2024 14:00:00 +0800\nFrom: alice@example.com'
  ].join('\n---\n')
  const QUOTE_SAMPLE = [
    '收到，我周三前给出方案。',
    '',
    'On Mon, 15 Jan 2024 09:30:00 +0800, 张三 wrote:',
    '> 请确认下季度预算表。',
    '> 另外附上最新报价。',
    '',
    '-- ',
    '张三',
    '星辰科技'
  ].join('\n')
  const DATE_ROWS = [
    '2024-01-15 08:40\t系统告警',
    '2024-01-15 10:15\t项目周报',
    '2024-01-16 19:20\t紧急修复',
    '2024-01-20 11:00\t月度复盘'
  ].join('\n')

  /* ========== 一、邮件头解析与解码（1—8） ========== */
  add('mailtext-header-unfold', 'office', '邮件头折行还原',
    '粘贴单封 RFC 5322 邮件（可带 mbox From 行），将邮件头中以空格或制表符开头的续行合并回上一行并保留正文；输入须至少含一处折行，续行不得出现在首行',
    'From: 张三\nSubject: 季度预算\n\t与采购计划\nDate: Mon, 15 Jan 2024 09:30:00 +0800\n\n正文', {
      '处理': s => {
        const lines = norm(s).split('\n')
        const start = /^From \S+ /.test(lines[0]) ? 1 : 0
        let sep = start
        while (sep < lines.length && lines[sep].trim() !== '') sep++
        const folded = lines.slice(start, sep).some(ln => /^[ \t]/.test(ln))
        if (!folded) fail('未发现以空白开头的折行续行')
        const fields = headerFields(lines.slice(start, sep), start + 1)
        const body = lines.slice(sep + 1).join('\n').replace(/^\n+/, '')
        return emit(fields.map(f => f.name + ': ' + f.raw).join('\n') + (sep < lines.length ? '\n\n' + body : ''))
      }
    })

  add('mailtext-header-encoded-word', 'office', '邮件头编码字解码',
    '粘贴主题、显示名或完整邮件，解码 RFC 2047 的 =?字符集?B/Q?文本?= 编码字，相邻编码字之间的空白会被忽略；支持 UTF-8/GB18030/Big5/ISO-8859-1，无编码字、非法编码或不支持的字符集报中文错误',
    HEAD_SAMPLE, {
      '处理': s => {
        const t = norm(s)
        EWORD.lastIndex = 0
        if (!EWORD.test(t)) fail('未找到 RFC 2047 编码字')
        EWORD.lastIndex = 0
        return emit(decodeWords(t))
      }
    })

  add('mailtext-header-fields', 'office', '邮件头字段清单',
    '粘贴单封邮件或仅粘贴邮件头，按出现顺序输出「字段名\\t解码后值」，已还原折行并解码编码字；字段行须合法且冒号前只能为可打印 ASCII，不含正文',
    HEAD_SAMPLE, {
      '处理': s => {
        const lines = norm(s).split('\n')
        let sep = lines.findIndex(ln => ln.trim() === '')
        if (sep < 0) sep = lines.length
        const fields = headerFields(lines.slice(0, sep))
        return emit(fields.map(f => f.name + '\t' + f.value))
      }
    })

  add('mailtext-header-summary', 'office', '邮件头关键字段摘要',
    '粘贴单封邮件，输出发件人、收件人、抄送、主题、日期、消息编号六项（已解码编码字与显示名）；缺少发件人、主题或日期报中文错误，抄送与消息编号缺失记「（无）」',
    HEAD_SAMPLE, {
      '处理': s => {
        const f = parseMail(s).fields
        const missing = ['From', 'Subject', 'Date'].filter(n => !field(f, n))
        if (missing.length) fail('邮件头缺少必需字段：' + missing.join('、'))
        const fmtList = v => parseAddresses(v).map(fmtAddr).join(', ') || '（无）'
        return emit([
          '发件人：' + fmtList(field(f, 'From').value),
          '收件人：' + fmtList(field(f, 'To')?.value || ''),
          '抄送：' + fmtList(field(f, 'Cc')?.value || ''),
          '主题：' + field(f, 'Subject').value,
          '日期：' + field(f, 'Date').value,
          '消息编号：' + (field(f, 'Message-ID')?.value || '（无）')
        ])
      }
    })

  add('mailtext-header-check', 'office', '邮件头格式校验',
    '粘贴单封邮件或仅粘贴邮件头，校验字段语法与 From/Date/Subject 完整性及日期合法性，输出「校验通过」或编号问题清单（最多 50 条）；字段行无冒号或首行非法折行报中文错误',
    HEAD_SAMPLE, {
      '处理': s => {
        const lines = norm(s).split('\n')
        let sep = lines.findIndex(ln => ln.trim() === '')
        if (sep < 0) sep = lines.length
        const fields = headerFields(lines.slice(0, sep))
        const issues = []
        for (const n of ['From', 'Date', 'Subject']) if (!field(fields, n)) issues.push('缺少 ' + n + ' 字段')
        const d = field(fields, 'Date')
        if (d) { try { parseDateValue(d.value) } catch { issues.push('Date 字段日期格式不合法：' + trunc(d.value)) } }
        const fr = field(fields, 'From')
        if (fr) { try { parseAddresses(fr.value) } catch (e) { issues.push('From 地址格式不合法：' + e.message) } }
        const mid = field(fields, 'Message-ID')
        if (mid && !/^<[^<>\s]+@[^<>\s]+>$/.test(mid.value)) issues.push('Message-ID 应使用 <id@domain> 形式')
        if (sep >= lines.length) issues.push('邮件头与正文之间缺少分隔空行')
        if (!issues.length) return emit('校验通过：共 ' + fields.length + ' 个字段')
        return emit('发现 ' + issues.length + ' 处问题：\n' +
          issues.slice(0, 50).map((x, i) => (i + 1) + '. ' + x).join('\n'))
      }
    })

  add('mailtext-header-json', 'office', '邮件头转 JSON',
    '粘贴单封邮件或仅粘贴邮件头，输出 UTF-8 JSON 对象：字段名转小写作键，重复字段合并为数组，已折行还原并解码编码字；字段语法非法报中文错误，不解析正文与地址组',
    HEAD_SAMPLE, {
      '处理': s => {
        const lines = norm(s).split('\n')
        let sep = lines.findIndex(ln => ln.trim() === '')
        if (sep < 0) sep = lines.length
        const fields = headerFields(lines.slice(0, sep))
        const obj = {}
        for (const f of fields) {
          const k = f.name.toLowerCase()
          if (!Object.hasOwn(obj, k)) obj[k] = f.value
          else obj[k] = Array.isArray(obj[k]) ? obj[k].concat(f.value) : [obj[k], f.value]
        }
        return emit(JSON.stringify(obj, null, 2))
      }
    })

  add('mailtext-addr-display', 'office', '邮件头显示名解析',
    '每行一条地址头（如 From: "张三" <a@b.com>），解码编码字并输出「字段名\\t序号\\t显示名\\t地址」；支持逗号分隔多地址，引号或尖括号不闭合、地址非法报中文错误；不做联系人去重',
    'From: =?UTF-8?B?5byg5LiJ?= <zhangsan@example.com>, "李四" <lisi@example.org>\nTo: wangwu@example.net', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (ls.length > MAX_LINES) fail('输入超过 2 万行，请分批处理')
        const out = ['字段\t序号\t显示名\t地址']
        ls.forEach((ln, i) => {
          const m = /^([!-9;-~]+):[ \t]?(.*)$/.exec(ln)
          if (!m) fail('第 ' + (i + 1) + ' 行不是合法地址头：' + trunc(ln))
          parseAddresses(m[2]).forEach((a, j) => out.push([m[1], j + 1, a.display, a.addr].join('\t')))
        })
        if (out.length === 1) fail('未解析到邮件头地址')
        return emit(out)
      }
    })

  add('mailtext-date-parse', 'office', '邮件日期规范化',
    '每行一个日期（可带 Date: 前缀）或一封含 Date 头的邮件，输出「原值\\tUTC 时间\\t时区偏移」；支持 RFC 2822、ISO 8601 与「2024-01-15 09:30」中文日期，未带时区按 +08:00，非法日期报中文错误',
    'Date: Mon, 15 Jan 2024 09:30:00 +0800\n2024-01-16T02:15:00Z\n2024年1月17日 14:00', {
      '处理': s => {
        const t = norm(s)
        const lines = t.split('\n')
        const sep = lines.findIndex(ln => ln.trim() === '')
        let targets
        if (sep > 0 && FIELD_LINE.test(lines[0])) {
          const fields = headerFields(lines.slice(0, sep))
          targets = fieldAll(fields, 'Date').map(f => f.raw)
          if (!targets.length) fail('邮件中没有 Date 头')
        } else {
          targets = lines.filter(x => x.trim())
          if (targets.length > MAX_LINES) fail('输入超过 2 万行，请分批处理')
        }
        const out = []
        targets.forEach((v, i) => {
          let raw = v.trim()
          const m = /^Date:\s*(.+)$/i.exec(raw)
          if (m) raw = m[1]
          try {
            const d = parseDateValue(raw)
            out.push(raw + '\t' + utcText(d.ms) + '\t' + offsetText(d.offset))
          } catch (e) { fail('第 ' + (i + 1) + ' 项：' + e.message) }
        })
        return emit(out)
      }
    })

  /* ========== 二、主题与会话归组（9—14） ========== */
  add('mailtext-subject-normalize', 'office', '主题回复前缀清理',
    '每行一个邮件主题，去除多层 Re:/Fwd:/回复:/转发:/答复:/转寄: 前缀（含 Re[2]: 形式）并合并空白，按原顺序输出；不去除方括号标签，空输入报中文错误',
    'Re: [项目] 周报\n回复: Fwd: 季度预算\nRe[2]: 合同确认\n原始主题', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入主题列表')
        if (ls.length > MAX_LINES) fail('输入超过 2 万行，请分批处理')
        return emit(ls.map(x => stripPrefixes(x)).map(x => x || '（空主题）'))
      }
    })

  add('mailtext-subject-tags', 'office', '主题方括号标签提取',
    '每行一个邮件主题，提取开头连续的 [标签]（方括号内不含 [ 或 ]），输出「标签\\t剩余主题」；没有开头标签或标签为空报中文错误',
    '[项目] 周报\n[紧急][财务] 付款审批\n[会议] Re: 议程', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        const out = []
        ls.forEach((ln, i) => {
          const tags = []
          let t = ln.trim()
          for (;;) {
            const m = /^\[([^\[\]]+)\]\s*/.exec(t)
            if (!m) break
            tags.push(m[1].trim()); t = t.slice(m[0].length).trim()
          }
          if (!tags.length) fail('第 ' + (i + 1) + ' 行主题没有开头方括号标签：' + trunc(ln))
          out.push(tags.join('、') + '\t' + (t || '（无标题）'))
        })
        return emit(out)
      }
    })

  add('mailtext-thread-group', 'office', '主题会话归组',
    '输入多行「主题\\t日期\\t发件人」（制表符分隔），去除回复前缀与开头方括号标签后按主题归组，输出「主题\\t封数\\t首封时间\\t末封时间」按首封时间升序；列数不足或日期非法报中文错误',
    '[项目] 周报\t2024-01-15 09:00\talice@example.com\nRe: 周报\t2024-01-16 10:00\tbob@example.org\n预算确认\t2024-01-14 08:30\tcarol@example.net', {
      '处理': s => {
        const rs = rows(s)
        const groups = new Map()
        rs.forEach(r => {
          if (r.cells.length < 3) fail('第 ' + r.line + ' 行需要「主题\\t日期\\t发件人」三列')
          const key = subjectKey(r.cells[0])
          if (!key) fail('第 ' + r.line + ' 行主题为空')
          const d = parseDateValue(r.cells[1])
          const local = localParts(d.ms)
          const stamp = local.key + ' ' + local.clock
          if (!groups.has(key)) groups.set(key, { title: r.cells[0], count: 0, first: stamp, last: stamp, firstMs: d.ms, order: r.line })
          const g = groups.get(key)
          g.count++
          if (d.ms < g.firstMs) { g.first = stamp; g.firstMs = d.ms; g.title = r.cells[0] }
          if (d.ms > (g.lastMs ?? -Infinity)) { g.last = stamp; g.lastMs = d.ms }
        })
        const sorted = [...groups.values()].sort((a, b) => a.firstMs - b.firstMs || a.order - b.order)
        return emit(['主题\t封数\t首封时间\t末封时间',
          ...sorted.map(g => [g.title, g.count, g.first, g.last].join('\t'))])
      }
    })

  function threadRecords(s) {
    const items = messageBlocks(s).map((b, i) => {
      const lines = b.split('\n')
      let sep = lines.findIndex(ln => ln.trim() === '')
      if (sep < 0) sep = lines.length
      const fields = headerFields(lines.slice(0, sep), 1, '邮件块 ' + (i + 1) + ' 头 ')
      const id = field(fields, 'Message-ID')?.value.trim() || ''
      if (!id) fail('第 ' + (i + 1) + ' 封邮件缺少 Message-ID')
      const refs = (field(fields, 'References')?.value || '').trim().split(/\s+/).filter(Boolean)
      const parent = field(fields, 'In-Reply-To')?.value.trim() || ''
      return { id, parent, refs, subject: field(fields, 'Subject')?.value || '（无主题）', order: i }
    })
    const seen = new Set()
    for (const it of items) {
      if (seen.has(it.id)) fail('Message-ID 重复：' + it.id)
      seen.add(it.id)
    }
    return items
  }
  add('mailtext-thread-tree', 'office', '引用链会话树',
    '输入多个以单独一行 --- 或 mbox From 行分隔的邮件块，每块须含 Message-ID，可选 In-Reply-To/References/Subject；按引用关系输出缩进会话树，缺失父节点标「父缺失」，循环引用或重复 ID 报中文错误',
    MAIL_BLOCKS, {
      '处理': s => {
        const items = threadRecords(s)
        const byId = new Map(items.map(x => [x.id, x]))
        const parentOf = new Map()
        for (const it of items) {
          const p = it.parent || it.refs[it.refs.length - 1] || ''
          if (p === it.id) fail('邮件引用自身形成循环：' + it.id)
          parentOf.set(it.id, p)
        }
        for (const it of items) {
          const seen = new Set([it.id])
          let x = parentOf.get(it.id)
          while (x) {
            if (seen.has(x)) fail('邮件引用链存在循环：' + it.id)
            seen.add(x); x = parentOf.get(x)
          }
        }
        const children = new Map()
        for (const it of items) {
          const raw = parentOf.get(it.id) || ''
          const p = byId.has(raw) ? raw : ''
          if (!children.has(p)) children.set(p, [])
          children.get(p).push(it)
        }
        const out = []
        const visit = (p, depth) => {
          for (const it of children.get(p) || []) {
            const raw = parentOf.get(it.id)
            const tag = !raw ? '（根）' : (byId.has(raw) ? '' : '（父缺失）')
            out.push('  '.repeat(depth) + (depth ? '└ ' : '') + it.subject + ' [' + it.id + ']' + tag)
            visit(it.id, depth + 1)
          }
        }
        visit('', 0)
        return emit(out)
      }
    })

  add('mailtext-thread-id', 'office', '稳定线程标识生成',
    '输入多个以 --- 分隔的邮件块（含 Message-ID 或 Subject+Date），用 References 根或归一化主题生成稳定「thread:8位哈希」；输出「序号\\t主题\\t线程ID」，同线程标识一致，无可用标识报中文错误',
    MAIL_BLOCKS, {
      '处理': s => {
        const blocks = messageBlocks(s)
        const info = blocks.map((b, i) => {
          const lines = b.split('\n')
          let sep = lines.findIndex(ln => ln.trim() === '')
          if (sep < 0) sep = lines.length
          const fields = headerFields(lines.slice(0, sep), 1, '邮件块 ' + (i + 1) + ' 头 ')
          const id = field(fields, 'Message-ID')?.value.trim() || ''
          const refs = (field(fields, 'References')?.value || '').trim().split(/\s+/).filter(Boolean)
          const sub = field(fields, 'Subject')?.value || ''
          const date = field(fields, 'Date')?.value || ''
          const basis = refs[0] || id || (sub ? subjectKey(sub) + '|' + date : '')
          if (!basis) fail('第 ' + (i + 1) + ' 封邮件既无 Message-ID 也无主题与日期')
          return { sub: sub || '（无主题）', hash: 'thread:' + hash32(basis.toLowerCase()) }
        })
        return emit(['序号\t主题\t线程ID', ...info.map((x, i) => [i + 1, x.sub, x.hash].join('\t'))])
      }
    })

  add('mailtext-subject-levels', 'office', '主题回复层级统计',
    '每行一个邮件主题，逐层剥离 Re:/Fwd:/回复:/转发: 等前缀，输出「主题\\t层数\\t类型」（类型为回复/转发/原始）；空输入报中文错误',
    'Re: Fwd: 预算表\n答复: 会议纪要\n转发: 通知\n原始主题', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        if (!ls.length) fail('请输入主题列表')
        if (ls.length > MAX_LINES) fail('输入超过 2 万行，请分批处理')
        return emit(['主题\t层数\t类型', ...ls.map(ln => {
          const p = prefixInfo(ln)
          return [ln.trim(), p.levels, p.type].join('\t')
        })])
      }
    })

  /* ========== 三、引用与正文清洗（15—21） ========== */
  add('mailtext-quote-levels', 'office', '引用层级标注',
    '粘贴邮件正文，逐行统计开头连续 > 的嵌套层数，输出「层级\\t内容」（去掉一层 > 与紧随空白），空行忽略；未找到引用行报中文错误',
    '请查收。\n> 原话一\n>> 更早的话', {
      '处理': s => {
        const ls = norm(s).split('\n').filter(x => x.trim())
        const out = []
        ls.forEach(ln => {
          const d = quoteDepth(ln)
          if (d > 0) out.push(d + '\t' + ln.replace(/^>[ \t]?/, ''))
        })
        if (!out.length) fail('未找到以 > 开头的引用行')
        return emit(out)
      }
    })

  add('mailtext-quote-strip', 'office', '引用与签名剔除',
    '粘贴邮件正文，从首个引用标记（> 行、On ... wrote:、在 ... 写道、-----Original Message-----）起截断，并去掉其前的 -- 签名档，只保留新写内容；无剩余正文报中文错误',
    QUOTE_SAMPLE, {
      '处理': s => {
        const ls = norm(s).split('\n')
        const b = quoteBoundary(ls)
        let end = b < 0 ? ls.length : b
        const sig = signatureIndex(ls.slice(0, end))
        if (sig >= 0) end = sig
        const kept = ls.slice(0, end).join('\n').replace(/\s+$/, '')
        if (!kept.trim()) fail('剔除引用与签名后没有剩余新写内容')
        return emit(kept)
      }
    })

  add('mailtext-quote-extract', 'office', '引用正文提取',
    '粘贴邮件正文，从首个引用标记起提取引用内容，逐行剥离一层 > 与紧随空白并去掉英文/中文引用引导行；未找到引用或引用为空报中文错误',
    QUOTE_SAMPLE, {
      '处理': s => {
        const ls = norm(s).split('\n')
        const b = quoteBoundary(ls)
        if (b < 0) fail('未找到引用内容')
        const tail = ls.slice(b)
        const sig = signatureIndex(tail)
        const out = []
        for (const ln of sig < 0 ? tail : tail.slice(0, sig)) {
          if (Q_MARKERS.some(re => re.test(ln.trim()))) continue
          out.push(quoteDepth(ln) > 0 ? ln.replace(/^>[ \t]?/, '') : ln)
        }
        const res = out.join('\n').replace(/^\n+/, '').replace(/\s+$/, '')
        if (!res.trim()) fail('引用内容为空')
        return emit(res)
      }
    })

  add('mailtext-quote-split', 'office', '新写与引用分割',
    '粘贴回复邮件正文，在首个引用标记处切分为「新写内容」与「引用内容」两段并标明所在行号；未找到引用标记报中文错误，空段显示「（无）」',
    QUOTE_SAMPLE, {
      '处理': s => {
        const ls = norm(s).split('\n')
        const b = quoteBoundary(ls)
        if (b < 0) fail('未找到引用标记，无法分割正文')
        const fresh = ls.slice(0, b).join('\n').replace(/\s+$/, '')
        const quoted = ls.slice(b).join('\n').replace(/^\n+/, '').replace(/\s+$/, '')
        return emit('新写内容（第 1—' + b + ' 行）：\n' + (fresh.trim() || '（无）') +
          '\n\n引用内容（第 ' + (b + 1) + '—' + ls.length + ' 行）：\n' + (quoted.trim() || '（无）'))
      }
    })

  add('mailtext-signature-strip', 'office', '签名档剔除',
    '粘贴邮件正文，删除首个单独成行的「-- 」或「--」及其之后全部内容；未找到签名档或签名前为空报中文错误',
    QUOTE_SAMPLE, {
      '处理': s => {
        const ls = norm(s).split('\n')
        const idx = signatureIndex(ls)
        if (idx < 0) fail('未找到以 -- 开头的签名档分隔行')
        const kept = ls.slice(0, idx).join('\n').replace(/\s+$/, '')
        if (!kept.trim()) fail('签名档之前没有正文')
        return emit(kept)
      }
    })

  add('mailtext-qp-decode', 'office', 'Quoted-Printable 正文解码',
    '粘贴 Quoted-Printable 编码的邮件正文，解码 =XX 与以 = 结尾的软换行，按 UTF-8 输出；非法转义、末尾悬空 = 或非 UTF-8 字节报中文错误',
    '=E4=BD=A0=E5=A5=BD=EF=BC=8C=E8=AF=B7=E6=9F=A5=\n=E6=94=B6=E9=99=84=E4=BB=B6=E3=80=82', {
      '处理': s => emit(qpDecode(norm(s)))
    })

  add('mailtext-base64-decode', 'office', 'Base64 正文解码',
    '粘贴 Base64 编码的邮件正文（允许换行与空白），解码为 UTF-8 文本；Base64 填塞或字符非法、UTF-8 字节不合法报中文错误',
    '5L2g5aW9IOS4lueVjA==', {
      '处理': s => emit(bytesToText(base64Bytes(norm(s), 'Base64 正文'), 'utf-8'))
    })

  /* ========== 四、回复时效与时间线（22—26） ========== */
  add('mailtext-reply-latency', 'office', '单封回复时效计算',
    '粘贴原邮件与回复邮件，两封之间用单独一行 --- 分隔，各自须含 Date 头（可带 Message-ID/In-Reply-To）；核对 In-Reply-To 与原件 Message-ID，按绝对时间输出回复耗时；日期缺失、时间倒挂或引用不匹配报中文错误',
    'Message-ID: <orig@example.com>\nDate: Mon, 15 Jan 2024 09:00:00 +0800\nSubject: 预算确认\nFrom: alice@example.com\n---\nMessage-ID: <reply@example.com>\nIn-Reply-To: <orig@example.com>\nDate: Mon, 15 Jan 2024 11:45:00 +0800\nSubject: Re: 预算确认\nFrom: bob@example.org', {
      '处理': s => {
        const bs = messageBlocks(s)
        if (bs.length !== 2) fail('需要用单独一行 --- 分隔两封邮件')
        const f1 = parseMail(bs[0]).fields, f2 = parseMail(bs[1]).fields
        const d1 = field(f1, 'Date'), d2 = field(f2, 'Date')
        if (!d1 || !d2) fail('原邮件与回复邮件都必须含 Date 头')
        const orig = parseDateValue(d1.value), reply = parseDateValue(d2.value)
        const oid = field(f1, 'Message-ID')?.value.trim(), irt = field(f2, 'In-Reply-To')?.value.trim()
        if (oid && irt && irt !== oid) fail('In-Reply-To 与原件 Message-ID 不一致')
        const mins = Math.round((reply.ms - orig.ms) / 60000)
        if (mins < 0) fail('时间倒挂，回复早于原邮件')
        return emit('原邮件：' + utcText(orig.ms) + '\n回复邮件：' + utcText(reply.ms) +
          '\n回复耗时：' + humanMinutes(mins) + '（共 ' + mins + ' 分钟）')
      }
    })

  add('mailtext-reply-latency-batch', 'office', '批量回复时效统计',
    '输入多行「消息ID\\t发送时间\\t父消息ID」（父为空表示根，制表符分隔），配对计算每条回复耗时并输出条数、最小/中位/平均/最大分钟及逐条明细；缺少父消息、时间倒挂或循环引用报中文错误',
    '<r1@example.com>\t2024-01-15 10:30:00\t<o1@example.com>\n<o1@example.com>\t2024-01-15 09:00:00\t\n<r2@example.com>\t2024-01-16 11:00:00\t<r1@example.com>', {
      '处理': s => {
        const rs = rows(s)
        const byId = new Map()
        rs.forEach(r => {
          if (r.cells.length < 3) fail('第 ' + r.line + ' 行需要「消息ID\\t发送时间\\t父消息ID」三列')
          if (!r.cells[0]) fail('第 ' + r.line + ' 行消息ID不能为空')
          if (byId.has(r.cells[0])) fail('第 ' + r.line + ' 行消息ID重复：' + r.cells[0])
          byId.set(r.cells[0], { id: r.cells[0], date: parseDateValue(r.cells[1]), parent: r.cells[2], line: r.line })
        })
        for (const it of byId.values()) {
          if (!it.parent) continue
          const seen = new Set([it.id])
          let x = it.parent
          while (x && byId.has(x)) {
            if (seen.has(x)) fail('消息引用存在循环：' + it.id)
            seen.add(x); x = byId.get(x).parent
          }
        }
        const sorted = [...byId.values()].sort((a, b) => a.date.ms - b.date.ms)
        const stats = []
        for (const it of sorted) {
          if (!it.parent) continue
          const p = byId.get(it.parent)
          if (!p) fail('第 ' + it.line + ' 行找不到父消息：' + it.parent)
          if (p.date.ms > it.date.ms) fail('第 ' + it.line + ' 行时间倒挂，回复早于父消息')
          stats.push({ id: it.id, mins: Math.round((it.date.ms - p.date.ms) / 60000) })
        }
        if (!stats.length) fail('没有可计算时效的回复记录')
        const vals = stats.map(x => x.mins).sort((a, b) => a - b)
        const mid = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length
        return emit([
          '回复条数：' + stats.length,
          '最短：' + fmt(vals[0]) + ' 分钟；中位：' + fmt(mid) + ' 分钟；平均：' + fmt(avg) + ' 分钟；最长：' + fmt(vals[vals.length - 1]) + ' 分钟',
          '消息ID\t回复耗时（分钟）',
          ...stats.map(x => x.id + '\t' + fmt(x.mins))
        ])
      }
    })

  add('mailtext-timeline', 'office', '邮件时间线排序',
    '输入多行「时间\\t主题」（可加第三列发件人，制表符分隔），按时间升序稳定排序，输出「序号\\t时间\\t与上一封间隔\\t主题」；未带时区按 +08:00，非法时间或列数不足报中文错误',
    DATE_ROWS, {
      '处理': s => {
        const rs = rows(s)
        const items = rs.map(r => {
          if (r.cells.length < 2) fail('第 ' + r.line + ' 行需要「时间\\t主题」两列')
          const d = parseDateValue(r.cells[0]), l = localParts(d.ms)
          return { ms: d.ms, stamp: l.key + ' ' + l.clock, title: r.cells[1], order: r.line }
        })
        items.sort((a, b) => a.ms - b.ms || a.order - b.order)
        let prev = null
        return emit(['序号\t时间\t与上一封间隔\t主题', ...items.map((it, i) => {
          const gap = prev === null ? '首封' : humanMinutes(Math.round((it.ms - prev) / 60000))
          prev = it.ms
          return [i + 1, it.stamp, gap, it.title].join('\t')
        })])
      }
    })

  add('mailtext-offhours', 'office', '非工作时间邮件统计',
    '输入多行「时间\\t主题」，按东八区统计周一至周五 09:00—18:00 内外的邮件数与占比，并列出非工作时间明细「时间\\t星期\\t主题」；未带时区按 +08:00，非法时间报中文错误',
    DATE_ROWS, {
      '处理': s => {
        const rs = rows(s)
        const off = []
        let inHours = 0
        for (const r of rs) {
          if (r.cells.length < 2) fail('第 ' + r.line + ' 行需要「时间\\t主题」两列')
          const l = localParts(parseDateValue(r.cells[0]).ms)
          const mins = l.hh * 60 + l.mi
          if (l.wd !== '周六' && l.wd !== '周日' && mins >= 540 && mins <= 1080) inHours++
          else off.push(l.key + ' ' + l.clock + '\t' + l.wd + '\t' + r.cells[1])
        }
        const total = inHours + off.length
        return emit([
          '总封数：' + total + '；工作时间内：' + inHours + '；非工作时间：' + off.length +
            '（占比 ' + pct(off.length, total) + '）',
          '非工作时间明细：',
          ...(off.length ? off : ['（无）'])
        ])
      }
    })

  add('mailtext-date-span', 'office', '邮件时间跨度与日分布',
    '输入多行「时间\\t主题」或仅时间列，按东八区输出最早、最晚、跨度、日均封数与逐日「日期\\t封数」分布；非法时间报中文错误',
    DATE_ROWS, {
      '处理': s => {
        const rs = rows(s)
        const days = new Map()
        let min = Infinity, max = -Infinity
        for (const r of rs) {
          const d = parseDateValue(r.cells[0]), l = localParts(d.ms)
          if (d.ms < min) min = d.ms
          if (d.ms > max) max = d.ms
          days.set(l.key, (days.get(l.key) || 0) + 1)
        }
        const keys = [...days.keys()].sort()
        const spanMin = Math.round((max - min) / 60000)
        return emit([
          '最早：' + localParts(min).key + ' ' + localParts(min).clock,
          '最晚：' + localParts(max).key + ' ' + localParts(max).clock,
          '跨度：' + humanMinutes(spanMin) + '（覆盖 ' + keys.length + ' 天，日均 ' + fmt(rs.length / keys.length) + ' 封）',
          '日期\t封数',
          ...keys.map(k => k + '\t' + days.get(k))
        ])
      }
    })

  /* ========== 五、附件清单与 MIME（27—31） ========== */
  add('mailtext-attachment-list', 'office', '附件清单提取',
    '粘贴完整 MIME 邮件，列出每个附件的「序号\\t文件名\\t类型\\t大小(字节)」，大小为按 Content-Transfer-Encoding 解码后的字节数，支持 RFC 2231 文件名；无附件、缺少 boundary 或编码非法报中文错误',
    MIME_SAMPLE, {
      '处理': s => {
        const atts = leafParts(mimeParts(s)).filter(p => p.attachment)
        if (!atts.length) fail('未找到邮件附件')
        return emit(['序号\t文件名\t类型\t大小(字节)',
          ...atts.map((p, i) => [i + 1, p.filename || '（无文件名）', p.type || '未知', p.bytes].join('\t'))])
      }
    })

  add('mailtext-attachment-types', 'office', '附件类型统计',
    '粘贴一封或多封 MIME 邮件（以单独一行 --- 或 mbox From 行分隔），按附件扩展名统计数量、解码总字节数与占比，按数量降序再按名称升序；无附件或 MIME 边界不完整报中文错误',
    MIME_SAMPLE, {
      '处理': s => {
        const atts = messageBlocks(s).flatMap(b => leafParts(mimeParts(b)).filter(p => p.attachment))
        if (!atts.length) fail('未找到邮件附件')
        const m = new Map()
        for (const p of atts) {
          const ext = extOf(p.filename)
          const cur = m.get(ext) || { count: 0, bytes: 0 }
          cur.count++; cur.bytes += p.bytes
          m.set(ext, cur)
        }
        const total = atts.length
        const list = [...m.entries()].sort((a, b) => b[1].count - a[1].count || coll.compare(a[0], b[0]))
        return emit(['扩展名\t数量\t占比\t总字节',
          ...list.map(([k, v]) => [k, v.count, pct(v.count, total), v.bytes].join('\t'))])
      }
    })

  const DANGEROUS = new Set(['exe', 'scr', 'bat', 'cmd', 'com', 'pif', 'vbs', 'vbe', 'js', 'jse',
    'wsf', 'wsh', 'msi', 'msp', 'hta', 'cpl', 'jar', 'gadget', 'reg', 'lnk'])
  const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv',
    'jpg', 'jpeg', 'png', 'gif', 'zip', 'rtf', 'md'])
  add('mailtext-attachment-risk', 'office', '附件名风险检查',
    '粘贴完整 MIME 邮件，检查附件名是否含高危扩展名、双扩展名（如 发票.pdf.exe）、路径穿越（../、反斜杠或盘符）及控制字符；输出风险条数与逐项说明，无附件报中文错误',
    'From: ops@example.com\nSubject: 发票\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary="RISK1"\n\n--RISK1\nContent-Type: text/plain; charset=utf-8\n\n请查收\n--RISK1\nContent-Type: application/octet-stream\nContent-Disposition: attachment; filename="../../发票.pdf.exe"\nContent-Transfer-Encoding: base64\n\nYWJj\n--RISK1--', {
      '处理': s => {
        const atts = leafParts(mimeParts(s)).filter(p => p.attachment)
        if (!atts.length) fail('未找到邮件附件')
        const issues = []
        atts.forEach((p, i) => {
          const name = p.filename || ''
          if (!name) return
          const ext = extOf(name)
          if (DANGEROUS.has(ext)) issues.push('附件 ' + (i + 1) + '「' + name + '」：高危扩展名 .' + ext)
          const base = name.replace(/^.*[\\/]/, '')
          const dots = base.split('.').filter(Boolean)
          if (dots.length >= 3 && DOC_EXTS.has(dots[dots.length - 2]))
            issues.push('附件 ' + (i + 1) + '「' + name + '」：可疑双扩展名')
          if (/(\.\.[/\\]|^[A-Za-z]:|[\\/])/.test(name)) issues.push('附件 ' + (i + 1) + '「' + name + '」：含路径穿越或目录分隔符')
          if (/[\x00-\x1f\x7f]/.test(name)) issues.push('附件 ' + (i + 1) + '「' + name + '」：含控制字符')
        })
        return emit(issues.length
          ? '共检查 ' + atts.length + ' 个附件，发现 ' + issues.length + ' 处风险：\n' + issues.join('\n')
          : '共检查 ' + atts.length + ' 个附件，未发现常见文件名风险')
      }
    })

  add('mailtext-mime-tree', 'office', 'MIME 部件树',
    '粘贴完整 MIME 邮件，按层级缩进输出每个容器与叶子部件的「类型 | 编码 | 文件名 | 解码字节数」；不支持嵌套引用解析，boundary 缺失或结束边界缺失报中文错误',
    MIME_SAMPLE, {
      '处理': s => {
        const parts = mimeParts(s)
        return emit(parts.map(p =>
          '  '.repeat(p.depth) + '- ' + (p.type || '未知类型') + ' | ' + (p.cte || '7bit') +
          ' | ' + (p.filename || '（无文件名）') + ' | ' + (p.multipart ? '容器' : p.bytes + ' 字节')))
      }
    })

  add('mailtext-mime-part-decode', 'office', 'MIME 指定部件解码',
    '首行填写叶子部件序号（从 1 开始，按邮件中出现顺序），空行后粘贴完整 MIME 邮件，按 Content-Transfer-Encoding（base64/quoted-printable/7bit/8bit/binary）与 charset 解码该部件正文；序号越界或编码不支持报中文错误',
    '2\n\n' + MIME_SAMPLE, {
      '处理': s => {
        const t = norm(s)
        const m = /^(\d+)\n\n([\s\S]+)$/.exec(t)
        if (!m) fail('首行应为部件序号，空行后粘贴完整 MIME 邮件')
        const idx = Number(m[1])
        const leaves = leafParts(mimeParts(m[2]))
        if (!Number.isSafeInteger(idx) || idx < 1 || idx > leaves.length)
          fail('部件序号超出范围：1 至 ' + leaves.length)
        return emit(leaves[idx - 1].text)
      }
    })

  /* ========== 六、通讯统计与正文分析（32—35） ========== */
  add('mailtext-correspondents', 'office', '往来对收发统计',
    '输入多行「时间\\t发件人\\t收件人」（收件人可用逗号分隔多个），按双方地址小写归并为往来对，输出「往来对\\t甲发乙\\t乙发甲\\t双向\\t最近时间」按总次数降序；列数不足或时间非法报中文错误',
    '2024-01-15 09:00\talice@example.com\tbob@example.org,carol@example.net\n2024-01-15 10:00\tbob@example.org\talice@example.com\n2024-01-16 11:00\talice@example.com\tbob@example.org', {
      '处理': s => {
        const rs = rows(s)
        const pairs = new Map()
        for (const r of rs) {
          if (r.cells.length < 3) fail('第 ' + r.line + ' 行需要「时间\\t发件人\\t收件人」三列')
          const d = parseDateValue(r.cells[0]), l = localParts(d.ms)
          const from = parseOneAddr(r.cells[1]).addr.toLowerCase()
          for (const tok of splitAddrList(r.cells[2])) {
            const to = parseOneAddr(tok).addr.toLowerCase()
            if (to === from) continue
            const [a, b] = from < to ? [from, to] : [to, from]
            const key = a + '|' + b
            const cur = pairs.get(key) || { a, b, ab: 0, ba: 0, recent: d.ms }
            if (from === a) cur.ab++; else cur.ba++
            if (d.ms > cur.recent) cur.recent = d.ms
            pairs.set(key, cur)
          }
        }
        if (!pairs.size) fail('没有可统计的往来对')
        const list = [...pairs.values()].sort((x, y) =>
          (y.ab + y.ba) - (x.ab + x.ba) || coll.compare(x.a + x.b, y.a + y.b))
        return emit(['往来对\t甲发乙\t乙发甲\t双向\t最近时间', ...list.map(x => {
          const rl = localParts(x.recent)
          return [x.a + ' ↔ ' + x.b, x.ab, x.ba, x.ab && x.ba ? '是' : '否',
            rl.key + ' ' + rl.clock].join('\t')
        })])
      }
    })

  add('mailtext-volume-by-day', 'office', '按日收发量统计',
    '输入多行「时间\\t方向」（方向只能为「收」或「发」），按东八区日期统计收、发、合计与收件占比，并附总计行；非法日期或方向报中文错误',
    '2024-01-15 09:00\t收\n2024-01-15 11:00\t发\n2024-01-16 15:00\t收', {
      '处理': s => {
        const rs = rows(s)
        const days = new Map()
        for (const r of rs) {
          if (r.cells.length < 2) fail('第 ' + r.line + ' 行需要「时间\\t方向」两列')
          if (r.cells[1] !== '收' && r.cells[1] !== '发') fail('第 ' + r.line + ' 行方向只能是「收」或「发」')
          const k = localParts(parseDateValue(r.cells[0]).ms).key
          const cur = days.get(k) || { in: 0, out: 0 }
          if (r.cells[1] === '收') cur.in++; else cur.out++
          days.set(k, cur)
        }
        let ti = 0, to = 0
        const lines = ['日期\t收\t发\t合计\t收件占比']
        for (const k of [...days.keys()].sort()) {
          const v = days.get(k), sum = v.in + v.out
          ti += v.in; to += v.out
          lines.push([k, v.in, v.out, sum, pct(v.in, sum)].join('\t'))
        }
        lines.push(['合计', ti, to, ti + to, pct(ti, ti + to)].join('\t'))
        return emit(lines)
      }
    })

  add('mailtext-body-metrics', 'office', '正文篇幅统计',
    '粘贴单封邮件正文，输出总字符数、非空白字符数、汉字数、英文词数、行数、非空行数、平均非空行宽与最长行宽；仅做纯文本统计，空正文报中文错误',
    QUOTE_SAMPLE, {
      '处理': s => {
        const t = norm(s)
        if (!t.trim()) fail('正文为空白，没有可统计内容')
        const ls = t.split('\n')
        const chars = [...t].length
        const nonSpace = [...t.replace(/\s/g, '')].length
        const han = (t.match(/[\p{Script=Han}]/gu) || []).length
        const words = (t.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g) || []).length
        const filled = ls.filter(ln => ln.trim())
        const widths = filled.map(ln => [...ln].length)
        const avg = widths.reduce((a, b) => a + b, 0) / widths.length
        return emit([
          '总字符数：' + chars,
          '非空白字符数：' + nonSpace,
          '汉字数：' + han,
          '英文词数：' + words,
          '行数：' + ls.length,
          '非空行数：' + filled.length,
          '平均非空行宽：' + fmt(avg),
          '最长行宽：' + Math.max(...widths)
        ])
      }
    })

  add('mailtext-quote-ratio', 'office', '回复引用占比分析',
    '粘贴回复邮件正文，按字符数统计新写与引用占比（首个 > 行或 On ... wrote:/在 ... 写道 起视为引用），并给出最大引用层级；空正文或全为空白报中文错误',
    QUOTE_SAMPLE, {
      '处理': s => {
        const ls = norm(s).split('\n')
        const b = quoteBoundary(ls)
        const count = arr => [...arr.join('\n').replace(/\s/g, '')].length
        const fresh = count(ls.slice(0, b < 0 ? ls.length : b))
        const quoted = b < 0 ? 0 : count(ls.slice(b))
        const total = fresh + quoted
        if (!total) fail('正文没有可统计的字符')
        const maxDepth = ls.reduce((m, ln) => Math.max(m, quoteDepth(ln)), 0)
        return emit([
          '新写字符数：' + fresh,
          '引用字符数：' + quoted,
          '引用占比：' + pct(quoted, total),
          '最大引用层级：' + maxDepth
        ])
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
      catch (e) { ok((label || id) + ' 错误不符：' + e.message,
        e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && re.test(e.message)) }
    }
    const S = id => local[id].sample
    const R = (id, s) => local[id].actions['处理'](s === undefined ? S(id) : s)

    /* 结构与注册检查 */
    const ids = Object.keys(local), metas = Object.values(local)
    ok('注册 35 个工具', ids.length === 35)
    ok('id 唯一', new Set(ids).size === 35)
    ok('名称唯一', new Set(metas.map(t => t.name)).size === 35)
    ok('mailtext- 前缀且 office 分类', metas.every(t => /^mailtext-[a-z0-9-]+$/.test(t.id) && t.cat === 'office'))
    ok('中文名称与含格式限制的说明', metas.every(t => /[\u4e00-\u9fff]/.test(t.name) && t.desc.includes('；') && /[\u4e00-\u9fff]/.test(t.desc)))
    ok('动作均为「处理」', metas.every(t => Object.keys(t.actions).join() === '处理' && typeof t.actions['处理'] === 'function'))
    for (const t of metas) {
      try {
        const r = t.actions['处理'](t.sample)
        ok(t.id + ' 示例可用', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r))
      } catch (e) { ok(t.id + ' 示例抛错：' + e.message, false) }
    }
    err('mailtext-header-fields', '', /输入内容为空/)
    err('mailtext-header-fields', null, /请输入文本/)
    err('mailtext-header-fields', 'A'.repeat(300001), /30 万字符/)

    /* 1 折行还原 */
    eq('mailtext-header-unfold', S('mailtext-header-unfold'),
      'From: 张三\nSubject: 季度预算 与采购计划\nDate: Mon, 15 Jan 2024 09:30:00 +0800\n\n正文')
    err('mailtext-header-unfold', 'From: a@b.com\nSubject: x', /未发现/)
    err('mailtext-header-unfold', ' 续行\nFrom: a@b.com', /非法折行续行/)

    /* 2 编码字 */
    ok('编码字 B/Q 解码', R('mailtext-header-encoded-word', HEAD_SAMPLE).includes('张三') &&
      R('mailtext-header-encoded-word', HEAD_SAMPLE).includes('项目 周报'))
    eq('mailtext-header-encoded-word', 'Subject: =?UTF-8?Q?=E4=BD=A0=E5=A5=BD?=  =?UTF-8?Q?=E4=B8=96=E7=95=8C?=',
      'Subject: 你好世界')
    eq('mailtext-header-encoded-word', '=?GB18030?B?1tDOxA==?=', '中文')
    err('mailtext-header-encoded-word', 'Subject: 普通主题', /未找到/)
    err('mailtext-header-encoded-word', '=?UTF-8?B?@@@@?=', /Base64/)
    err('mailtext-header-encoded-word', '=?UTF-8?Q?=ZZ?=', /十六进制/)
    err('mailtext-header-encoded-word', '=?UNKNOWN-99?B?YQ==?=', /字符集/)

    /* 3 字段清单 / 4 摘要 / 5 校验 / 6 JSON */
    eq('mailtext-header-fields', S('mailtext-header-fields'),
      'From\t张三 <zhangsan@example.com>\nTo\t"李四" <lisi@example.org>, wangwu@example.net\n' +
      'Subject\t项目 周报\nDate\tMon, 15 Jan 2024 09:30:00 +0800\nMessage-ID\t<a1@example.com>\nMIME-Version\t1.0')
    err('mailtext-header-fields', '无冒号行\nFrom: a@b.com', /不是合法字段/)
    eq('mailtext-header-summary', S('mailtext-header-summary'),
      '发件人：张三 <zhangsan@example.com>\n收件人：李四 <lisi@example.org>, wangwu@example.net\n' +
      '抄送：（无）\n主题：项目 周报\n日期：Mon, 15 Jan 2024 09:30:00 +0800\n消息编号：<a1@example.com>')
    err('mailtext-header-summary', 'From: a@b.com\nSubject: hi', /缺少必需字段：Date/)
    eq('mailtext-header-check', S('mailtext-header-check'), '校验通过：共 6 个字段')
    ok('校验列出问题', /Date 字段日期格式不合法/.test(R('mailtext-header-check',
      'From: a@b.com\nSubject: hi\nDate: 2024-02-30 10:00')))
    err('mailtext-header-check', '坏字段\nFrom: a@b.com', /不是合法字段/)
    const hj = JSON.parse(R('mailtext-header-json', S('mailtext-header-json')))
    ok('JSON 键小写且已解码', hj.subject === '项目 周报' && hj['message-id'] === '<a1@example.com>' && hj.to.includes('李四'))
    eq('mailtext-header-json', 'X-Tag: a\nX-Tag: b', '{\n  "x-tag": [\n    "a",\n    "b"\n  ]\n}')

    /* 7 显示名 / 8 日期 */
    eq('mailtext-addr-display', S('mailtext-addr-display'),
      '字段\t序号\t显示名\t地址\nFrom\t1\t张三\tzhangsan@example.com\nFrom\t2\t李四\tlisi@example.org\nTo\t1\t\twangwu@example.net')
    err('mailtext-addr-display', 'From: "未闭合 <a@b.com>', /引号未闭合/)
    err('mailtext-addr-display', 'From: bad-address', /格式不合法/)
    eq('mailtext-date-parse', S('mailtext-date-parse'),
      'Mon, 15 Jan 2024 09:30:00 +0800\t2024-01-15T01:30:00Z\t+08:00\n' +
      '2024-01-16T02:15:00Z\t2024-01-16T02:15:00Z\tUTC\n' +
      '2024年1月17日 14:00\t2024-01-17T06:00:00Z\t+08:00')
    eq('mailtext-date-parse', HEAD_SAMPLE,
      'Mon, 15 Jan 2024 09:30:00 +0800\t2024-01-15T01:30:00Z\t+08:00')
    err('mailtext-date-parse', '2023-02-29 10:00', /日期不存在/)
    err('mailtext-date-parse', '不是日期', /格式不合法/)

    /* 9—14 主题与会话 */
    eq('mailtext-subject-normalize', S('mailtext-subject-normalize'),
      '[项目] 周报\n季度预算\n合同确认\n原始主题')
    eq('mailtext-subject-tags', S('mailtext-subject-tags'),
      '项目\t周报\n紧急、财务\t付款审批\n会议\tRe: 议程')
    err('mailtext-subject-tags', '没有标签的主题', /没有开头方括号标签/)
    eq('mailtext-thread-group', S('mailtext-thread-group'),
      '主题\t封数\t首封时间\t末封时间\n预算确认\t1\t2024-01-14 08:30\t2024-01-14 08:30\n[项目] 周报\t2\t2024-01-15 09:00\t2024-01-16 10:00')
    err('mailtext-thread-group', '主题\t坏日期\t人', /日期格式不合法/)
    const tree = R('mailtext-thread-tree', S('mailtext-thread-tree'))
    ok('引用链树三层', tree.split('\n').length === 3 && tree.includes('└ Re: 周报') && tree.includes('（根）'))
    ok('缺失父节点标注', R('mailtext-thread-tree',
      'Message-ID: <a@b.com>\nIn-Reply-To: <missing@b.com>\nSubject: 孤立回复').includes('（父缺失）'))
    err('mailtext-thread-tree', 'Message-ID: <a@b.com>\nIn-Reply-To: <a@b.com>', /循环/)
    err('mailtext-thread-tree', 'Subject: 无 ID', /缺少 Message-ID/)
    const tid = R('mailtext-thread-id', S('mailtext-thread-id')).split('\n')
    ok('同线程同 ID', tid.length === 4 && tid[1].split('\t')[2] === tid[2].split('\t')[2] &&
      tid[2].split('\t')[2] === tid[3].split('\t')[2])
    err('mailtext-thread-id', 'Message-ID:', /既无 Message-ID 也无主题与日期/)
    eq('mailtext-subject-levels', S('mailtext-subject-levels'),
      '主题\t层数\t类型\nRe: Fwd: 预算表\t2\t转发\n答复: 会议纪要\t1\t回复\n转发: 通知\t1\t转发\n原始主题\t0\t原始')

    /* 15—21 引用与正文 */
    eq('mailtext-quote-levels', S('mailtext-quote-levels'), '1\t原话一\n2\t> 更早的话')
    err('mailtext-quote-levels', '没有引用', /未找到以 > 开头的引用行/)
    eq('mailtext-quote-strip', S('mailtext-quote-strip'), '收到，我周三前给出方案。')
    eq('mailtext-quote-strip', '正文\n-- \n签名\n> 引用', '正文')
    err('mailtext-quote-strip', '> 全是引用', /没有剩余新写内容/)
    eq('mailtext-quote-extract', S('mailtext-quote-extract'), '请确认下季度预算表。\n另外附上最新报价。')
    err('mailtext-quote-extract', '没有引用', /未找到引用内容/)
    ok('引用分割含行号', R('mailtext-quote-split', S('mailtext-quote-split'))
      .startsWith('新写内容（第 1—2 行）：\n收到，我周三前给出方案。'))
    err('mailtext-quote-split', '无引用正文', /未找到引用标记/)
    eq('mailtext-signature-strip', S('mailtext-signature-strip'),
      '收到，我周三前给出方案。\n\nOn Mon, 15 Jan 2024 09:30:00 +0800, 张三 wrote:\n> 请确认下季度预算表。\n> 另外附上最新报价。')
    err('mailtext-signature-strip', '无签名', /未找到以 -- 开头的签名档/)
    eq('mailtext-qp-decode', S('mailtext-qp-decode'), '你好，请查收附件。')
    err('mailtext-qp-decode', '=ZZ', /转义序列不合法/)
    err('mailtext-qp-decode', '结尾=', /转义序列不合法/)
    eq('mailtext-base64-decode', S('mailtext-base64-decode'), '你好 世界')
    err('mailtext-base64-decode', 'abc', /编码不合法/)
    err('mailtext-base64-decode', '/w==', /UTF-8/)

    /* 22—26 时效与时间线 */
    eq('mailtext-reply-latency', S('mailtext-reply-latency'),
      '原邮件：2024-01-15T01:00:00Z\n回复邮件：2024-01-15T03:45:00Z\n回复耗时：2 小时 45 分（共 165 分钟）')
    err('mailtext-reply-latency', 'Date: Mon, 15 Jan 2024 11:00:00 +0800\n---\nDate: Mon, 15 Jan 2024 09:00:00 +0800', /时间倒挂/)
    err('mailtext-reply-latency', 'Message-ID: <a@b.com>\nDate: Mon, 15 Jan 2024 09:00:00 +0800\n---\nIn-Reply-To: <c@d.com>\nDate: Mon, 15 Jan 2024 10:00:00 +0800', /不一致/)
    const batch = R('mailtext-reply-latency-batch', S('mailtext-reply-latency-batch'))
    ok('批量时效中位与条数', batch.includes('回复条数：2') && batch.includes('中位：780 分钟') && batch.includes('<r2@example.com>\t1470'))
    err('mailtext-reply-latency-batch', 'A\t2024-01-15 10:00\t<missing>', /找不到父消息/)
    err('mailtext-reply-latency-batch', 'A\t2024-01-15 10:00\tB\nB\t2024-01-15 10:00\tA', /消息引用存在循环/)
    const tl = R('mailtext-timeline', S('mailtext-timeline')).split('\n')
    ok('时间线按时间排序', tl[1].startsWith('1\t2024-01-15 08:40\t首封') && tl[2].includes('1 小时 35 分') &&
      tl[4].startsWith('4\t2024-01-20 11:00'))
    err('mailtext-timeline', '2024-01-15 10:00', /需要/)
    const off = R('mailtext-offhours', S('mailtext-offhours'))
    ok('非工作时间统计', off.startsWith('总封数：4；工作时间内：1；非工作时间：3（占比 75%）'))
    err('mailtext-offhours', '坏时间\t主题', /日期格式不合法/)
    const span = R('mailtext-date-span', S('mailtext-date-span'))
    ok('时间跨度与日分布', span.includes('覆盖 3 天') && span.includes('2024-01-16\t1'))

    /* 27—31 附件与 MIME */
    eq('mailtext-attachment-list', S('mailtext-attachment-list'),
      '序号\t文件名\t类型\t大小(字节)\n1\t报告.pdf\tapplication/pdf\t6\n2\tdata.csv\ttext/csv\t7')
    err('mailtext-attachment-list', 'From: a@b.com\nContent-Type: text/plain\n\n正文', /未找到邮件附件/)
    err('mailtext-attachment-list', 'From: a@b.com\nContent-Type: multipart/mixed; boundary="X"\n\n无边界', /未找到 MIME 边界/)
    eq('mailtext-attachment-types', S('mailtext-attachment-types'),
      '扩展名\t数量\t占比\t总字节\ncsv\t1\t50%\t7\npdf\t1\t50%\t6')
    const risk = R('mailtext-attachment-risk', S('mailtext-attachment-risk'))
    ok('风险检出三类', risk.includes('高危扩展名 .exe') && risk.includes('可疑双扩展名') && risk.includes('路径穿越'))
    eq('mailtext-mime-tree', S('mailtext-mime-tree'),
      '- multipart/mixed | 7bit | （无文件名） | 容器\n' +
      '  - text/plain | 8bit | （无文件名） | 12 字节\n' +
      '  - application/pdf | base64 | 报告.pdf | 6 字节\n' +
      '  - text/csv | quoted-printable | data.csv | 7 字节')
    eq('mailtext-mime-part-decode', S('mailtext-mime-part-decode'), '你好')
    err('mailtext-mime-part-decode', '9\n\n' + MIME_SAMPLE, /部件序号超出范围/)
    err('mailtext-mime-part-decode', MIME_SAMPLE, /首行应为部件序号/)
    eq('mailtext-mime-part-decode', '3\n\n' + MIME_SAMPLE, 'a,b\nc,3')
    err('mailtext-mime-part-decode', '1\n\nFrom: a@b.com\nContent-Transfer-Encoding: x-zip\n\n数据', /不支持的 Content-Transfer-Encoding/)

    /* 32—35 通讯统计与正文 */
    const cp = R('mailtext-correspondents', S('mailtext-correspondents')).split('\n')
    ok('往来对双向与计数', cp[1] === 'alice@example.com ↔ bob@example.org\t2\t1\t是\t2024-01-16 11:00' && cp.length === 3)
    err('mailtext-correspondents', '2024-01-15 09:00\ta@b.com', /需要/)
    eq('mailtext-volume-by-day', S('mailtext-volume-by-day'),
      '日期\t收\t发\t合计\t收件占比\n2024-01-15\t1\t1\t2\t50%\n2024-01-16\t1\t0\t1\t100%\n合计\t2\t1\t3\t66.67%')
    err('mailtext-volume-by-day', '2024-01-15 09:00\t未知', /方向只能是/)
    const bm = R('mailtext-body-metrics', S('mailtext-body-metrics'))
    ok('正文篇幅统计', /总字符数：\d+/.test(bm) && /汉字数：\d+/.test(bm) && /最大|最长行宽：\d+/.test(bm))
    const qr = R('mailtext-quote-ratio', S('mailtext-quote-ratio'))
    ok('引用占比与层级', qr.includes('最大引用层级：1') && qr.includes('引用占比：') && !qr.includes('引用占比：0%'))
    err('mailtext-body-metrics', '   \n  ', /正文为空白/)

    /* 其余工具与边界的中文错误覆盖 */
    err('mailtext-header-json', '坏字段\nFrom: a@b.com', /不是合法字段/)
    err('mailtext-subject-normalize', '   \n  ', /请输入主题列表/)
    err('mailtext-subject-levels', '   ', /请输入主题列表/)
    err('mailtext-date-span', '不是日期', /日期格式不合法/)
    err('mailtext-attachment-types', MIME_SAMPLE.replace('--BOUND1--', ''), /MIME 结束边界缺失/)
    err('mailtext-attachment-risk', 'From: a@b.com\nContent-Type: text/plain\n\n正文', /未找到邮件附件/)
    err('mailtext-mime-tree', 'From: a@b.com\nContent-Type: multipart/mixed; boundary="X"\n\n--X\nContent-Type: text/plain\n--X--', /缺少正文分隔空行/)
    err('mailtext-quote-ratio', '   \n  ', /正文没有可统计的字符/)
    err('mailtext-mime-part-decode', '1\n' + MIME_SAMPLE, /首行应为部件序号/)
    err('mailtext-header-fields', 'A'.repeat(300001), /30 万字符/)
    err('mailtext-header-summary', null, /请输入文本/)
    err('mailtext-attachment-list', 'From: a@b.com\nContent-Type: multipart/mixed; boundary="X"\n\n--X\nContent-Type: application/pdf\nContent-Disposition: attachment; filename="a.pdf"\nContent-Transfer-Encoding: base64\n\n@@@@\n--X--', /Base64 部件 编码不合法/)

    if (failed) { console.error('mailtext.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项'); process.exitCode = 1 }
    else console.log('mailtext.js 自测通过：' + passed + ' 项断言（35 个 mailtext- 工具）。')
  })()
})(typeof globalThis !== 'undefined' ? globalThis : this)
