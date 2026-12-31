/* localization.js — 软件本地化词条、占位符校验与译文对照（40 项，cat=text，id=localization-*）
 * 浏览器经典脚本 IIFE，无外部依赖、不访问网络、不操作 DOM。
 * 注册格式：add(id, 'text', 中文名, 含输入格式的说明, 示例字符串, { '处理': s => 非空字符串 })。
 * 在浏览器中通过全局 add() 注册到 tools；直接运行 `node localization.js` 时执行内置自测。
 * 覆盖本地化资源格式解析/构建、占位符与格式语法校验、翻译记忆与译文 QA、语言区域格式。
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
  function fromCp(cp) {
    if (cp <= 0xFFFF) return String.fromCharCode(cp)
    cp -= 0x10000
    return String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF))
  }
  function codepointLen(s) { return Array.from(s).length }
  function trimNum(x, digits) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围')
    if (Object.is(x, -0)) x = 0
    const d = digits === undefined ? 4 : digits
    let s = x.toFixed(d)
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '')
    if (s === '-0' || s === '') s = '0'
    return s
  }
  function pct(x, digits) {
    const d = digits === undefined ? 1 : digits
    return trimNum(x, d) + '%'
  }

  /* 两行输入：第一行原文/规则，第二行译文；去除末尾空行后必须恰好两行 */
  function twoLines(s, opts) {
    const o = opts || {}
    const text = requireText(s).replace(/\r\n?/g, '\n').replace(/\n+$/, '')
    const lines = text.split('\n')
    if (lines.length !== 2) fail(o.msg || '需要恰好两行输入：第一行原文，第二行译文')
    const a = lines[0].trim(), b = lines[1].trim()
    if (!a) fail(o.firstEmpty || '第一行（原文）不能为空')
    if (!b) fail(o.secondEmpty || '第二行（译文）不能为空')
    return [a, b]
  }
  /* 三行输入 */
  function threeLines(s, labels) {
    const text = requireText(s).replace(/\r\n?/g, '\n').replace(/\n+$/, '')
    const lines = text.split('\n')
    if (lines.length !== 3) fail('需要恰好三行输入：' + labels.join('、') + '（当前 ' + lines.length + ' 行）')
    return lines.map((l, i) => {
      const t = l.trim()
      if (!t) fail('第 ' + (i + 1) + ' 行（' + labels[i] + '）不能为空')
      return t
    })
  }

  /* TSV 值转义：\\、\n、\t、\r */
  function escapeTsv(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t')
  }
  function unescapeTsv(s, ctx) {
    let out = ''
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (ch !== '\\') { out += ch; continue }
      const n = s[++i]
      if (n === undefined) fail((ctx ? ctx + '：' : '') + '值末尾存在未完成的转义反斜杠')
      if (n === 'n') out += '\n'
      else if (n === 't') out += '\t'
      else if (n === 'r') out += '\r'
      else if (n === '\\') out += '\\'
      else fail((ctx ? ctx + '：' : '') + '无效的转义序列“\\' + n + '”（仅支持 \\\\、\\n、\\t、\\r）')
    }
    return out
  }
  /* 三列词条：key<Tab>原文<Tab>译文；允许译文为空（opts.allowEmptyTarget） */
  function parseTriplets(s, opts) {
    const o = opts || {}
    const text = requireText(s).replace(/\r\n?/g, '\n')
    const rows = [], seen = new Map()
    text.split('\n').forEach((raw, idx) => {
      const lineNo = idx + 1
      if (!raw.trim() || /^\s*#/.test(raw)) return
      const parts = raw.split('\t')
      if (parts.length !== 3) fail('第 ' + lineNo + ' 行应为 3 列（key<Tab>原文<Tab>译文），实际 ' + parts.length + ' 列')
      const key = parts[0].trim(), src = parts[1].trim(), tgt = parts[2].trim()
      if (!key) fail('第 ' + lineNo + ' 行 key 不能为空')
      if (!src) fail('第 ' + lineNo + ' 行原文不能为空')
      if (!tgt && !o.allowEmptyTarget) fail('第 ' + lineNo + ' 行（key=' + key + '）译文不能为空')
      if (seen.has(key)) fail('第 ' + lineNo + ' 行词条键“' + key + '”重复（首次出现在第 ' + seen.get(key) + ' 行）')
      seen.set(key, lineNo)
      rows.push({ key, src, tgt, line: lineNo })
      if (rows.length > 5000) fail('词条数超过 5000 条，请分批处理')
    })
    if (!rows.length) fail(o.empty || '未解析到有效词条：每行应为“key<Tab>原文<Tab>译文”')
    return rows
  }
  function normSpace(s) { return String(s).trim().replace(/\s+/g, ' ') }
  const TRANSLATABLE_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/
  /* 去掉占位符后是否仍含可译文字（避免把 %1$s 中的 s、d 当成英文单词） */
  function hasTranslatableText(src) {
    let t = String(src)
    const re = /\{\{[^{}]*\}\}|\$\{[^{}]*\}|\{[^{}]*\}|%\([A-Za-z_][A-Za-z0-9_]*\)[diouxXeEfFgGaAcspn]|%(?:\d+\$)?[-+#0 ']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|j|z|t|L)?[diouxXeEfFgGaAcspn]/g
    for (let k = 0; k < 5; k++) { const n = t.replace(re, ' '); if (n === t) break; t = n }
    return TRANSLATABLE_RE.test(t)
  }

  /* XML 实体解码（严格：非法或未知实体报中文错误） */
  function decodeXmlEntities(str, ctx) {
    let out = '', i = 0
    while (i < str.length) {
      const ch = str[i]
      if (ch !== '&') { out += ch; i++; continue }
      const semi = str.indexOf(';', i + 1)
      if (semi < 0 || semi - i > 12) fail(ctx + '：存在未转义的 & 或未闭合的实体引用（字面 & 应写成 &amp;）')
      const body = str.slice(i + 1, semi)
      let rep
      if (body === 'amp') rep = '&'
      else if (body === 'lt') rep = '<'
      else if (body === 'gt') rep = '>'
      else if (body === 'quot') rep = '"'
      else if (body === 'apos') rep = "'"
      else if (/^#\d+$/.test(body)) {
        const cp = Number(body.slice(1))
        if (!(cp > 0 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF)) fail(ctx + '：数字字符引用“&' + body + ';”超出有效范围')
        rep = fromCp(cp)
      } else if (/^#x[0-9a-fA-F]+$/.test(body)) {
        const cp = parseInt(body.slice(2), 16)
        if (!(cp > 0 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF)) fail(ctx + '：数字字符引用“&' + body + ';”超出有效范围')
        rep = fromCp(cp)
      } else fail(ctx + '：不支持的 XML 实体“&' + body + ';”（仅支持 amp、lt、gt、quot、apos 及数字字符引用）')
      out += rep; i = semi + 1
    }
    return out
  }

  /* ================= 占位符与 printf 共享解析 ================= */

  const PH_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_.]*)\s*\}\}|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|%(?:\(([A-Za-z_][A-Za-z0-9_]*)\))?(\d+\$)?((?:[-+#0 ']*)(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|j|z|t|L)?)([diouxXeEfFgGaAcspn%])|\{([A-Za-z_][A-Za-z0-9_]*|\d+)\}/g
  function extractPlaceholders(str) {
    const out = []
    PH_RE.lastIndex = 0
    let m
    while ((m = PH_RE.exec(str)) !== null) {
      const raw = m[0]
      if (m[1] !== undefined) {
        out.push({ raw, style: 'mustache', key: 'mustache:' + m[1], label: 'Mustache 变量', index: m.index })
      } else if (m[2] !== undefined) {
        out.push({ raw, style: 'template', key: 'tpl:' + m[2], label: '模板变量', index: m.index })
      } else if (m[6] !== undefined) {
        if (m[6] === '%' && !m[3] && !m[4] && !m[5]) continue
        const lenMatch = /(?:hh|h|ll|l|j|z|t|L)$/.exec(m[5] || '')
        const lenMod = lenMatch ? lenMatch[0] : ''
        const key = 'printf:' + (m[4] || '') + ':' + (m[3] || '') + ':' + lenMod + ':' + m[6]
        let label = 'printf 格式符'
        if (m[3]) label = 'printf 命名格式符'
        else if (m[4]) label = 'printf 位置格式符'
        out.push({ raw, style: 'printf', key, label, conv: m[6], argIndex: m[4] ? Number(m[4].slice(0, -1)) : null, pyName: m[3] || null, lenMod, index: m.index })
      } else if (m[7] !== undefined) {
        if (/^\d+$/.test(m[7])) out.push({ raw, style: 'icu-pos', key: 'icu:' + m[7], label: 'ICU 位置参数', index: m.index })
        else out.push({ raw, style: 'icu-name', key: 'icu:' + m[7], label: 'ICU 命名参数', index: m.index })
      }
    }
    return out
  }

  const PRINTF_SPEC_RE = /%(?:\(([A-Za-z_][A-Za-z0-9_]*)\))?(\d+\$)?([-+#0 ']*)(\d+|\*)?(?:\.(\d+|\*))?(hh|h|ll|l|j|z|t|L)?([diouxXeEfFgGaAcspn%])/y
  function parsePrintfStrict(str, label) {
    const specs = []
    let i = 0
    while (i < str.length) {
      if (str[i] !== '%') { i++; continue }
      PRINTF_SPEC_RE.lastIndex = i
      const m = PRINTF_SPEC_RE.exec(str)
      if (!m) fail(label + '第 ' + (i + 1) + ' 个字符处的“%”不是合法格式符（字面百分号请写成 %%）')
      const raw = m[0]
      const conv = m[7]
      const hasExtra = !!(m[1] || m[2] || m[3] || m[4] || m[5] || m[6])
      if (conv === '%') {
        if (hasExtra) fail(label + '第 ' + (i + 1) + ' 个字符处的“' + raw + '”无效：字面百分号只能写成 %%')
        specs.push({ pos: i, raw: '%', conv: '%', literal: true, flags: '', width: '', prec: '', len: '', argIndex: null, pyName: null })
        i += raw.length; continue
      }
      if (m[2]) {
        const idx = Number(m[2].slice(0, -1))
        if (!Number.isSafeInteger(idx) || idx < 1 || idx > 999) fail(label + '第 ' + (i + 1) + ' 个字符处的参数位置编号“' + m[2] + '”无效（须为 1–999 的正整数）')
      }
      specs.push({
        pos: i, raw, conv, literal: false, flags: m[3] || '', width: m[4] || '', prec: m[5] || '', len: m[6] || '',
        argIndex: m[2] ? Number(m[2].slice(0, -1)) : null, pyName: m[1] || null
      })
      i += raw.length
    }
    return specs
  }
  function printfType(spec) { return (spec.len || '') + spec.conv }
  function listTokens(items, limit) {
    const arr = items.map(x => x.raw || x)
    if (arr.length <= (limit || 12)) return arr.join('、')
    return arr.slice(0, limit || 12).join('、') + ' 等 ' + arr.length + ' 个'
  }

  /* ================= 一、本地化资源格式解析与构建 ================= */

  /* 1. .properties 词条解析 */
  function hasOddTrailingBackslash(line) {
    let n = 0
    for (let i = line.length - 1; i >= 0 && line[i] === '\\'; i--) n++
    return n % 2 === 1
  }
  function unescapeProp(str, lineNo) {
    let out = ''
    for (let i = 0; i < str.length; i++) {
      const ch = str[i]
      if (ch !== '\\') { out += ch; continue }
      const n = str[++i]
      if (n === undefined) fail('第 ' + lineNo + ' 行：转义反斜杠后缺少字符')
      if (n === 'u') {
        const hex = str.slice(i + 1, i + 5)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('第 ' + lineNo + ' 行：Unicode 转义 \\u 后必须跟 4 位十六进制数')
        out += String.fromCharCode(parseInt(hex, 16)); i += 4
      } else if (n === 'n') out += '\n'
      else if (n === 't') out += '\t'
      else if (n === 'r') out += '\r'
      else if (n === 'f') out += '\f'
      else if ('\\ =:#!'.indexOf(n) >= 0) out += n
      else fail('第 ' + lineNo + ' 行：无效的转义序列“\\' + n + '”（支持 \\n、\\t、\\r、\\f、\\uXXXX 及 \\\\、\\ 空格、\\=、\\:、\\#、\\!）')
    }
    return out
  }
  function parsePropertiesContent(rawText) {
    const rawLines = rawText.replace(/\r\n?/g, '\n').split('\n')
    const entries = [], seen = new Map()
    let i = 0
    while (i < rawLines.length) {
      let line = rawLines[i]
      const start = i + 1
      if (!line.trim() || /^\s*[#!]/.test(line)) { i++; continue }
      while (hasOddTrailingBackslash(line) && i + 1 < rawLines.length) {
        line = line.slice(0, -1) + rawLines[++i].replace(/^[ \t\f]+/, '')
      }
      if (hasOddTrailingBackslash(line)) line = line.slice(0, -1)
      let j = 0, keyEnd = line.length, sepIdx = -1
      while (j < line.length) {
        const ch = line[j]
        if (ch === '\\') { j += 2; continue }
        if (ch === '=' || ch === ':' || ch === ' ' || ch === '\t' || ch === '\f') { keyEnd = j; sepIdx = j; break }
        j++
      }
      let valStart = keyEnd
      if (sepIdx >= 0) {
        let k = keyEnd
        while (k < line.length && /[ \t\f]/.test(line[k])) k++
        if (line[k] === '=' || line[k] === ':') {
          k++
          while (k < line.length && /[ \t\f]/.test(line[k])) k++
        }
        valStart = k
      }
      const key = unescapeProp(line.slice(0, keyEnd), start)
      const value = unescapeProp(line.slice(valStart), start)
      if (!key) fail('第 ' + start + ' 行：词条键不能为空')
      if (seen.has(key)) fail('第 ' + start + ' 行：词条键“' + key + '”重复（首次出现在第 ' + seen.get(key) + ' 行）')
      seen.set(key, start)
      entries.push({ key, value })
      i++
    }
    return entries
  }
  add('localization-properties-parse', 'text', '.properties 词条解析',
    '粘贴 Java .properties 内容：支持 # / ! 注释、key=value 或 key:value、反斜杠续行、\\n \\t \\r \\f \\uXXXX 与转义分隔符，输出 TSV（key<Tab>value，值中的换行/制表符写成 \\n、\\t）；重复键与非法转义会报中文错误',
    '# 应用词条\napp.title=设备管理\napp.greeting=你好，{name}！\\n欢迎使用\napp.cont=第一行\\\n    第二行\napp.unicode=\\u4e2d\\u6587', {
      '处理': s => {
        const text = requireText(s)
        const entries = parsePropertiesContent(text)
        if (!entries.length) fail('未解析到任何词条：请输入 key=value 格式的 .properties 内容')
        return entries.map(e => escapeTsv(e.key) + '\t' + escapeTsv(e.value)).join('\n')
      }
    })

  /* 2. TSV 转 .properties */
  add('localization-properties-build', 'text', 'TSV 转 .properties',
    '每行一条词条，格式“key<Tab>value”（也支持 key=value），可写 \\n、\\t、\\r、\\\\ 转义；键名仅允许字母、数字、下划线、点和连字符且不能重复，输出按 ISO-8859-1 兼容的 ASCII .properties（非 ASCII 字符写成 \\uXXXX）',
    'app.title\t设备管理\napp.greeting\t你好，{name}！\\n欢迎使用\napp.note\t价格：50% 折扣', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const out = [], seen = new Map()
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim() || /^\s*[#!]/.test(raw)) return
          let key, valRaw
          const tab = raw.indexOf('\t')
          if (tab >= 0) { key = raw.slice(0, tab).trim(); valRaw = raw.slice(tab + 1).trim() }
          else {
            const eq = raw.indexOf('=')
            if (eq < 0) fail('第 ' + lineNo + ' 行格式错误：应为“key<Tab>value”或“key=value”')
            key = raw.slice(0, eq).trim(); valRaw = raw.slice(eq + 1).trim()
          }
          if (!key) fail('第 ' + lineNo + ' 行键名不能为空')
          if (!/^[A-Za-z0-9_.-]+$/.test(key)) fail('第 ' + lineNo + ' 行键名“' + key + '”无效：只能包含字母、数字、下划线、点和连字符')
          if (seen.has(key)) fail('第 ' + lineNo + ' 行键名“' + key + '”重复（首次出现在第 ' + seen.get(key) + ' 行）')
          seen.set(key, lineNo)
          const val = unescapeTsv(valRaw, '第 ' + lineNo + ' 行')
          let enc = ''
          for (let i = 0; i < val.length; i++) {
            const c = val.charCodeAt(i)
            if (c === 0x5C) enc += '\\\\'
            else if (c === 0x0A) enc += '\\n'
            else if (c === 0x0D) enc += '\\r'
            else if (c === 0x09) enc += '\\t'
            else if (c === 0x0C) enc += '\\f'
            else if (c >= 0x20 && c <= 0x7E) enc += val[i]
            else enc += '\\u' + ('0000' + c.toString(16)).slice(-4)
          }
          out.push(key + '=' + enc)
        })
        if (!out.length) fail('未解析到任何词条：每行应为“key<Tab>value”')
        return out.join('\n')
      }
    })

  /* 3. TSV 转 PO */
  function poEscape(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n')
  }
  add('localization-tsv-to-po', 'text', 'TSV 转 PO 词条',
    '每行一条词条，格式“msgid<Tab>msgstr”（值可写 \\n、\\t、\\r、\\\\ 转义），msgid 不能为空且不能重复，msgstr 可为空表示待翻译；输出 gettext PO 文本（msgid/msgstr 双引号字符串，特殊字符自动转义，词条间空行分隔）',
    'app.title\t设备管理\napp.greeting\t你好，"{name}"！\\n欢迎使用\napp.empty\t', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const entries = [], seen = new Map()
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim() || /^\s*#/.test(raw)) return
          const tab = raw.indexOf('\t')
          if (tab < 0) fail('第 ' + lineNo + ' 行格式错误：应为“msgid<Tab>msgstr”')
          const msgid = unescapeTsv(raw.slice(0, tab).trim(), '第 ' + lineNo + ' 行 msgid')
          const msgstr = unescapeTsv(raw.slice(tab + 1), '第 ' + lineNo + ' 行 msgstr')
          if (!msgid.trim()) fail('第 ' + lineNo + ' 行 msgid 不能为空')
          if (seen.has(msgid)) fail('第 ' + lineNo + ' 行 msgid“' + msgid + '”重复（首次出现在第 ' + seen.get(msgid) + ' 行）')
          seen.set(msgid, lineNo)
          entries.push({ msgid, msgstr })
        })
        if (!entries.length) fail('未解析到任何词条：每行应为“msgid<Tab>msgstr”')
        return entries.map(e => 'msgid "' + poEscape(e.msgid) + '"\nmsgstr "' + poEscape(e.msgstr) + '"').join('\n\n')
      }
    })

  /* 4. PO 转 TSV */
  function poUnescape(body, lineNo) {
    let out = ''
    for (let i = 0; i < body.length; i++) {
      const ch = body[i]
      if (ch !== '\\') { out += ch; continue }
      const n = body[++i]
      if (n === undefined) fail('第 ' + lineNo + ' 行：字符串末尾存在未完成的转义反斜杠')
      if (n === 'n') out += '\n'
      else if (n === 't') out += '\t'
      else if (n === 'r') out += '\r'
      else if (n === '"') out += '"'
      else if (n === '\\') out += '\\'
      else if (n === 'a') out += '\x07'
      else if (n === 'b') out += '\b'
      else if (n === 'f') out += '\f'
      else if (n === 'v') out += '\v'
      else fail('第 ' + lineNo + ' 行：无效的 PO 转义序列“\\' + n + '”')
    }
    return out
  }
  function parsePo(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const entries = [], seen = new Map()
    let cur = null, field = null
    const finish = () => {
      if (!cur) return
      if (cur.msgid === null || cur.msgid === '') { cur = null; field = null; return }
      if (cur.msgstr === null) fail('第 ' + cur.startLine + ' 行开始的词条（msgid“' + cur.msgid + '”）缺少 msgstr')
      if (seen.has(cur.msgid)) fail('第 ' + cur.startLine + ' 行：msgid“' + cur.msgid + '”重复（首次出现在第 ' + seen.get(cur.msgid) + ' 行）')
      seen.set(cur.msgid, cur.startLine)
      entries.push({ msgid: cur.msgid, msgstr: cur.msgstr })
      cur = null; field = null
    }
    lines.forEach((raw, idx) => {
      const lineNo = idx + 1
      const t = raw.trim()
      if (!t) { finish(); return }
      if (t[0] === '#') return
      let m
      if ((m = /^msgid\s+("(?:[^"\\]|\\.)*")\s*$/.exec(t))) {
        if (cur && cur.msgid !== null) finish()
        if (!cur) cur = { msgid: '', msgstr: null, startLine: lineNo }
        cur.msgid = poUnescape(m[1].slice(1, -1), lineNo); field = 'msgid'; return
      }
      if ((m = /^msgstr\s+("(?:[^"\\]|\\.)*")\s*$/.exec(t))) {
        if (!cur || cur.msgid === null) fail('第 ' + lineNo + ' 行：msgstr 前缺少对应的 msgid')
        if (cur.msgstr !== null) fail('第 ' + lineNo + ' 行：同一词条出现多个 msgstr')
        cur.msgstr = poUnescape(m[1].slice(1, -1), lineNo); field = 'msgstr'; return
      }
      if ((m = /^("(?:[^"\\]|\\.)*")\s*$/.exec(t))) {
        if (!cur || !field) fail('第 ' + lineNo + ' 行：续行字符串前缺少 msgid 或 msgstr')
        cur[field] += poUnescape(m[1].slice(1, -1), lineNo); return
      }
      if (/^msgctxt\b/.test(t)) fail('第 ' + lineNo + ' 行：暂不支持 msgctxt（上下文）词条')
      fail('第 ' + lineNo + ' 行：无法识别的 PO 语法“' + t.slice(0, 24) + '”')
    })
    finish()
    if (!entries.length) fail('未解析到任何 msgid/msgstr 词条（文件头 msgid "" 会被忽略）')
    return entries
  }
  add('localization-po-to-tsv', 'text', 'PO 词条转 TSV',
    '粘贴 gettext PO 内容：支持 msgid/msgstr、多行续行字符串与注释，忽略 msgid 为空的文件头；遇到 msgctxt、缺 msgstr、重复 msgid 或非法转义报中文错误；输出 TSV（msgid<Tab>msgstr，换行/制表符写成 \\n、\\t）',
    '# 注释\nmsgid ""\nmsgstr "Content-Type: text/plain; charset=UTF-8\\n"\n\nmsgid "app.title"\nmsgstr "设备管理"\n\nmsgid "app.greeting"\nmsgstr "你好，\\"{name}\\"！\\n"\n"欢迎使用"', {
      '处理': s => {
        const text = requireText(s)
        const entries = parsePo(text)
        return entries.map(e => escapeTsv(e.msgid) + '\t' + escapeTsv(e.msgstr)).join('\n')
      }
    })

  /* 5. JSON 词条扁平化 */
  add('localization-json-flatten', 'text', 'JSON 词条扁平化',
    '粘贴嵌套 JSON 对象（值为字符串、数字或布尔值，数组下标写成 [0]、[1]；键名不能含 . [ ] 或为空，不支持 null），输出每行“路径<Tab>值”的 TSV 词条，路径用点号连接（如 app.title、menu[0]）',
    '{"app":{"title":"设备管理","version":2},"menu":["首页","设置"],"enabled":true}', {
      '处理': s => {
        const text = requireText(s)
        let data
        try { data = JSON.parse(text) } catch (e) { fail('JSON 词条解析失败：请检查 JSON 语法（引号、逗号、括号）') }
        if (data === null || typeof data !== 'object' || Array.isArray(data)) fail('JSON 顶层必须是对象（如 {"app":{"title":"首页"}}）')
        const rows = []
        function walk(node, path) {
          if (Array.isArray(node)) {
            if (!node.length) fail('路径“' + (path || '(根)') + '”是空数组，无法生成词条')
            node.forEach((v, i) => walk(v, path + '[' + i + ']'))
          } else if (node && typeof node === 'object') {
            const keys = Object.keys(node)
            if (!keys.length) fail('路径“' + (path || '(根)') + '”是空对象，无法生成词条')
            keys.forEach(k => {
              if (!k) fail('存在空键名，无法扁平化')
              if (/[.[\]]/.test(k)) fail('键名“' + k + '”含有 . [ ]，无法用点号路径扁平化')
              walk(node[k], path ? path + '.' + k : k)
            })
          } else if (node === null) {
            fail('路径“' + path + '”的值为 null，无法作为词条')
          } else if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
            rows.push(path + '\t' + escapeTsv(String(node)))
            if (rows.length > 5000) fail('词条数超过 5000 条，请拆分 JSON 后重试')
          } else fail('路径“' + path + '”的值类型不受支持（仅支持字符串、数字、布尔值）')
        }
        walk(data, '')
        if (!rows.length) fail('JSON 对象中没有任何词条')
        return rows.join('\n')
      }
    })

  /* 6. 扁平词条还原 JSON */
  add('localization-json-unflatten', 'text', '扁平词条还原 JSON',
    '每行一条扁平词条，格式“路径<Tab>值”（也支持 路径=值），路径如 app.title、menu[0]、a.b[1].c；值一律按字符串还原（可写 \\n、\\t、\\r、\\\\ 转义），数组下标须从 0 连续递增，输出 2 空格缩进的嵌套 JSON',
    'app.title\t设备管理\napp.version\t2\nmenu[0]\t首页\nmenu[1]\t设置\nenabled\ttrue', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const root = {}
        function parsePath(path, lineNo) {
          if (!path) fail('第 ' + lineNo + ' 行路径不能为空')
          if (/\.\.|^\.|\.$/.test(path)) fail('第 ' + lineNo + ' 行路径“' + path + '”格式错误')
          const tokens = []
          for (const seg of path.split('.')) {
            const m = /^([^.\[\]]+)((?:\[\d+\])*)$/.exec(seg)
            if (!m) fail('第 ' + lineNo + ' 行路径“' + path + '”格式错误（示例：app.title、menu[0]）')
            if (m[1] === '__proto__' || m[1] === 'constructor' || m[1] === 'prototype') fail('第 ' + lineNo + ' 行路径包含保留键名“' + m[1] + '”，出于安全原因不允许')
            tokens.push(m[1])
            const idxs = m[2].match(/\[\d+\]/g) || []
            idxs.forEach(x => tokens.push(Number(x.slice(1, -1))))
          }
          if (tokens.length > 20) fail('第 ' + lineNo + ' 行路径层级超过 20 级')
          return tokens
        }
        function setPath(tokens, value, path, lineNo) {
          let cur = root
          for (let i = 0; i < tokens.length; i++) {
            const tk = tokens[i], last = i === tokens.length - 1
            const next = tokens[i + 1]
            if (typeof tk === 'number') {
              if (!Array.isArray(cur)) fail('第 ' + lineNo + ' 行路径冲突：“' + tokens.slice(0, i).join('.') + '”不是数组，不能使用下标 [' + tk + ']')
              if (tk > cur.length) fail('第 ' + lineNo + ' 行路径“' + path + '”中的数组下标 [' + tk + '] 不连续（应为 [' + cur.length + ']）')
              if (tk === cur.length) {
                if (last) { cur.push(value); return }
                const child = typeof next === 'number' ? [] : {}
                cur.push(child); cur = child
              } else if (last) {
                fail('第 ' + lineNo + ' 行路径“' + path + '”重复或与已有词条冲突（该数组元素已是词条）')
              } else {
                const existing = cur[tk]
                if (existing === null || typeof existing !== 'object') fail('第 ' + lineNo + ' 行路径冲突：数组元素 [' + tk + '] 已是词条，不能再作为父级路径“' + path + '”')
                cur = existing
              }
            } else {
              if (Array.isArray(cur)) fail('第 ' + lineNo + ' 行路径冲突：数组下标后不能再使用属性名“' + tk + '”')
              if (last) {
                if (Object.prototype.hasOwnProperty.call(cur, tk)) fail('第 ' + lineNo + ' 行路径“' + path + '”重复或与已有词条冲突')
                cur[tk] = value; return
              }
              if (Object.prototype.hasOwnProperty.call(cur, tk)) {
                if (cur[tk] === null || typeof cur[tk] !== 'object') fail('第 ' + lineNo + ' 行路径冲突：“' + tokens.slice(0, i + 1).filter(x => typeof x === 'string').join('.') + '”既是词条又是父级路径')
                cur = cur[tk]
              } else {
                const child = typeof next === 'number' ? [] : {}
                cur[tk] = child; cur = child
              }
            }
          }
        }
        let count = 0
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim()) return
          let path, valRaw
          const tab = raw.indexOf('\t')
          if (tab >= 0) { path = raw.slice(0, tab).trim(); valRaw = raw.slice(tab + 1) }
          else {
            const eq = raw.indexOf('=')
            if (eq < 0) fail('第 ' + lineNo + ' 行格式错误：应为“路径<Tab>值”或“路径=值”')
            path = raw.slice(0, eq).trim(); valRaw = raw.slice(eq + 1).trim()
          }
          const value = unescapeTsv(valRaw, '第 ' + lineNo + ' 行')
          setPath(parsePath(path, lineNo), value, path, lineNo)
          count++
          if (count > 5000) fail('词条数超过 5000 条，请分批处理')
        })
        if (!count) fail('未解析到任何词条：每行应为“路径<Tab>值”')
        return JSON.stringify(root, null, 2)
      }
    })

  /* 7. iOS .strings 词条解析 */
  function parseStringsFile(text) {
    let i = 0, line = 1
    const n = text.length, entries = [], seen = new Map()
    const advance = k => { for (let q = 0; q < (k || 1); q++) { if (text[i] === '\n') line++; i++ } }
    const skipWs = () => { while (i < n && /\s/.test(text[i])) advance() }
    const skipComments = () => {
      while (true) {
        skipWs()
        if (text.startsWith('//', i)) { while (i < n && text[i] !== '\n') advance(); continue }
        if (text.startsWith('/*', i)) {
          const startLine = line
          advance(2)
          while (i < n && !text.startsWith('*/', i)) advance()
          if (i >= n) fail('第 ' + startLine + ' 行：块注释 /* 未闭合')
          advance(2); continue
        }
        break
      }
    }
    function readString() {
      const startLine = line
      if (text[i] !== '"') fail('第 ' + line + ' 行：语法错误，期望双引号字符串')
      advance()
      let out = ''
      while (i < n) {
        const ch = text[i]
        if (ch === '"') { advance(); return out }
        if (ch === '\n') fail('第 ' + startLine + ' 行的字符串缺少右双引号')
        if (ch === '\\') {
          advance()
          if (i >= n) fail('第 ' + startLine + ' 行的字符串转义不完整')
          const e = text[i]
          if (e === 'n') { out += '\n'; advance() }
          else if (e === 't') { out += '\t'; advance() }
          else if (e === 'r') { out += '\r'; advance() }
          else if (e === '"') { out += '"'; advance() }
          else if (e === '\\') { out += '\\'; advance() }
          else if (e === 'U' || e === 'u') {
            advance()
            const hex = text.slice(i, i + 4)
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('第 ' + line + ' 行：无效的 Unicode 转义（\\' + e + ' 后须跟 4 位十六进制数）')
            out += String.fromCharCode(parseInt(hex, 16)); advance(4)
          } else fail('第 ' + line + ' 行：无效的转义序列“\\' + e + '”（支持 \\"、\\\\、\\n、\\t、\\r、\\UXXXX）')
        } else { out += ch; advance() }
      }
      fail('第 ' + startLine + ' 行的字符串缺少右双引号')
    }
    while (true) {
      skipComments()
      if (i >= n) break
      if (text[i] !== '"') fail('第 ' + line + ' 行：语法错误，期望以双引号开头的键名')
      const key = readString()
      skipWs()
      if (text[i] !== '=') fail('第 ' + line + ' 行：键“' + key + '”后缺少“=”')
      advance(); skipWs()
      if (text[i] !== '"') fail('第 ' + line + ' 行：键“' + key + '”的“=”后缺少双引号字符串')
      const val = readString()
      skipWs()
      if (text[i] !== ';') fail('第 ' + line + ' 行：键“' + key + '”的字符串后缺少分号“;”')
      advance()
      if (seen.has(key)) fail('第 ' + line + ' 行：词条键“' + key + '”重复（首次出现在第 ' + seen.get(key) + ' 行）')
      seen.set(key, line)
      entries.push({ key, value: val })
      if (entries.length > 5000) fail('词条数超过 5000 条，请分批处理')
    }
    if (!entries.length) fail('未解析到任何词条：请输入 "key" = "value"; 格式的 .strings 内容')
    return entries
  }
  add('localization-strings-parse', 'text', 'iOS .strings 词条解析',
    '粘贴 iOS Localizable.strings 内容：每条形如 "key" = "value";，支持 // 与 /* */ 注释以及 \\" \\\\ \\n \\t \\r \\UXXXX 转义；缺分号、未闭合字符串、重复键、非法转义会报中文错误；输出 TSV（key<Tab>value，值中的换行/制表符写成 \\n、\\t）',
    '/* 主页词条 */\n"home.title" = "首页";\n"home.greeting" = "你好，\\"{name}\\"！\\n欢迎回来";\n// 英文键\n"home.ok" = "确定";', {
      '处理': s => {
        const text = requireText(s)
        const entries = parseStringsFile(text)
        return entries.map(e => escapeTsv(e.key) + '\t' + escapeTsv(e.value)).join('\n')
      }
    })

  /* 8. Android strings.xml 词条解析 */
  function decodeAndroidValue(raw, lineNo) {
    let s = raw.replace(/<[^>]+>/g, '').trim()
    const quoted = s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"'
    if (quoted) s = s.slice(1, -1)
    s = decodeXmlEntities(s, '第 ' + lineNo + ' 行')
    let out = ''
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]
      if (ch !== '\\') { out += ch; continue }
      const n = s[++i]
      if (n === undefined) fail('第 ' + lineNo + ' 行：值末尾存在未完成的转义反斜杠')
      if (n === "'") out += "'"
      else if (n === '"') out += '"'
      else if (n === 'n') out += '\n'
      else if (n === 't') out += '\t'
      else if (n === '\\') out += '\\'
      else if (n === 'u') {
        const hex = s.slice(i + 1, i + 5)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('第 ' + lineNo + ' 行：无效的 Unicode 转义')
        out += String.fromCharCode(parseInt(hex, 16)); i += 4
      } else fail('第 ' + lineNo + ' 行：无效的 Android 转义序列“\\' + n + '”（支持 \\\'、\\"、\\n、\\t、\\\\、\\uXXXX）')
    }
    return quoted ? out : out.trim()
  }
  add('localization-android-parse', 'text', 'Android strings.xml 解析',
    '粘贴 Android strings.xml（可只粘贴 <string>/<plurals> 片段）：解析 <string name="...">文本</string> 与 <plurals name="..."><item quantity="one|other|...">文本</item></plurals>，去除内联标签并还原 XML 实体与 Android 转义（外层双引号包裹的字符串保留首尾空白）；输出 TSV，复数项键名为 name[quantity]',
    '<resources>\n  <string name="app_name">设备管理</string>\n  <string name="welcome">你好，<xliff:g id="name">%1$s</xliff:g>！\\n共 %2$d 项 &amp; 更多</string>\n  <plurals name="items">\n    <item quantity="one">%d 项</item>\n    <item quantity="other">%d 项</item>\n  </plurals>\n</resources>', {
      '处理': s => {
        const text = requireText(s)
        let t = text.replace(/\r\n?/g, '\n')
        t = t.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '))
        const lineAt = idx => { let ln = 1; for (let i = 0; i < idx; i++) if (t.charCodeAt(i) === 10) ln++; return ln }
        const entries = [], seen = new Map()
        const addEntry = (key, value, lineNo) => {
          if (seen.has(key)) fail('第 ' + lineNo + ' 行：词条“' + key + '”重复（首次出现在第 ' + seen.get(key) + ' 行）')
          seen.set(key, lineNo); entries.push({ key, value })
        }
        const tokenRe = /<(string|plurals)\b([^>]*)>([\s\S]*?)<\/\1\s*>/g
        let m, matchedTags = 0
        while ((m = tokenRe.exec(t)) !== null) {
          matchedTags++
          const tag = m[1], attrs = m[2], inner = m[3], lineNo = lineAt(m.index)
          const nm = /name\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs)
          if (!nm) fail('第 ' + lineNo + ' 行的 <' + tag + '> 缺少 name 属性')
          const name = (nm[1] !== undefined ? nm[1] : nm[2]).trim()
          if (!name) fail('第 ' + lineNo + ' 行的 <' + tag + '> 的 name 属性为空')
          if (tag === 'string') {
            addEntry(name, decodeAndroidValue(inner, lineNo), lineNo)
          } else {
            const itemRe = /<item\b([^>]*)>([\s\S]*?)<\/item\s*>/g
            let im, count = 0
            const qs = new Set()
            while ((im = itemRe.exec(inner)) !== null) {
              const qm = /quantity\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(im[1])
              if (!qm) fail('第 ' + lineNo + ' 行的 <plurals name="' + name + '"> 中有 <item> 缺少 quantity 属性')
              const q = (qm[1] !== undefined ? qm[1] : qm[2]).trim()
              if (!/^(?:zero|one|two|few|many|other)$/.test(q)) fail('第 ' + lineNo + ' 行的 <plurals name="' + name + '"> 中 quantity“' + q + '”无效（仅支持 zero/one/two/few/many/other）')
              if (qs.has(q)) fail('第 ' + lineNo + ' 行的 <plurals name="' + name + '"> 中 quantity“' + q + '”重复')
              qs.add(q); count++
              addEntry(name + '[' + q + ']', decodeAndroidValue(im[2], lineNo), lineNo)
            }
            if (!count) fail('第 ' + lineNo + ' 行的 <plurals name="' + name + '"> 缺少 <item> 词条')
          }
          if (entries.length > 5000) fail('词条数超过 5000 条，请分批处理')
        }
        const openTags = (t.match(/<(?:string|plurals)\b/g) || []).length
        if (openTags !== matchedTags) fail('Android XML 结构错误：存在未闭合或自闭合的 <string>/<plurals> 标签（开始 ' + openTags + ' 个，完整闭合 ' + matchedTags + ' 个）')
        if (!entries.length) fail('未解析到 <string> 或 <plurals> 词条：请输入 Android strings.xml 内容')
        return entries.map(e => escapeTsv(e.key) + '\t' + escapeTsv(e.value)).join('\n')
      }
    })

  /* 9. TMX 翻译记忆提取 */
  add('localization-tmx-parse', 'text', 'TMX 翻译记忆提取',
    '粘贴 TMX 1.4 内容（<tu> 内含至少两个 <tuv>，每个 <tuv> 含一个 <seg>）：取每个 <tu> 的前两个 <tuv> 分别作为源文与译文，去除内联标签并还原 XML 实体；输出 TSV（源文<Tab>译文）；未闭合或缺失标签、未知实体会报中文错误',
    '<tmx version="1.4"><header/><body>\n<tu tuid="1"><tuv xml:lang="en"><seg>Hello &amp; welcome</seg></tuv><tuv xml:lang="zh-CN"><seg>你好，欢迎</seg></tuv></tu>\n<tu tuid="2"><tuv xml:lang="en"><seg>Save</seg></tuv><tuv xml:lang="zh-CN"><seg>保存</seg></tuv></tu>\n</body></tmx>', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const openTu = (text.match(/<tu\b/g) || []).length
        const tuRe = /<tu\b[^>]*>([\s\S]*?)<\/tu\s*>/g
        const blocks = []
        let m
        while ((m = tuRe.exec(text)) !== null) blocks.push(m[1])
        if (openTu !== blocks.length) fail('TMX 结构错误：存在未闭合或自闭合的 <tu> 标签（开始 ' + openTu + ' 个，完整闭合 ' + blocks.length + ' 个）')
        if (!blocks.length) fail('未找到 <tu> 翻译单元：请输入包含 <tu>…</tu> 的 TMX 内容')
        const out = []
        blocks.forEach((inner, bi) => {
          const no = bi + 1
          const openTuv = (inner.match(/<tuv\b/g) || []).length
          const tuvRe = /<tuv\b([^>]*)>([\s\S]*?)<\/tuv\s*>/g
          const tuvs = []
          let tm
          while ((tm = tuvRe.exec(inner)) !== null) tuvs.push(tm[2])
          if (openTuv !== tuvs.length) fail('第 ' + no + ' 个 <tu> 中存在未闭合或自闭合的 <tuv> 标签')
          if (tuvs.length < 2) fail('第 ' + no + ' 个 <tu> 需要至少两个 <tuv> 语言单元（当前 ' + tuvs.length + ' 个）')
          const segs = tuvs.slice(0, 2).map((tuv, k) => {
            const openSeg = (tuv.match(/<seg\b/g) || []).length
            if (openSeg !== 1) fail('第 ' + no + ' 个 <tu> 的第 ' + (k + 1) + ' 个 <tuv> 应恰好包含 1 个完整的 <seg>…</seg>（当前 ' + openSeg + ' 个 <seg> 开始标签）')
            const sm = /<seg\b[^>]*>([\s\S]*?)<\/seg\s*>/.exec(tuv)
            if (!sm) fail('第 ' + no + ' 个 <tu> 的第 ' + (k + 1) + ' 个 <tuv> 缺少 <seg>…</seg>')
            return decodeXmlEntities(sm[1].replace(/<[^>]+>/g, ''), '第 ' + no + ' 个 <tu>').trim()
          })
          if (!segs[0]) fail('第 ' + no + ' 个 <tu> 的源文段（第一个 <seg>）为空')
          if (!segs[1]) fail('第 ' + no + ' 个 <tu> 的译文段（第二个 <seg>）为空')
          out.push(escapeTsv(segs[0]) + '\t' + escapeTsv(segs[1]))
          if (out.length > 5000) fail('翻译单元超过 5000 个，请分批处理')
        })
        return out.join('\n')
      }
    })

  /* 10. XLIFF 译文提取 */
  add('localization-xliff-parse', 'text', 'XLIFF 译文提取',
    '粘贴 XLIFF 1.2 内容：解析 <trans-unit id="..."><source>…</source><target>…</target></trans-unit>，去除内联标签并还原 XML 实体；输出 TSV（id<Tab>源文<Tab>译文）；缺 id/source/target、空译文、重复 id 或未闭合标签会报中文错误',
    '<xliff version="1.2"><file source-language="en" target-language="zh-CN"><body>\n<trans-unit id="home.title"><source>Home</source><target>首页</target></trans-unit>\n<trans-unit id="home.greeting"><source>Hello, <g id="1">{name}</g>!</source><target>你好，<g id="1">{name}</g>！</target></trans-unit>\n</body></file></xliff>', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const open = (text.match(/<trans-unit\b/g) || []).length
        const re = /<trans-unit\b([^>]*)>([\s\S]*?)<\/trans-unit\s*>/g
        const blocks = []
        let m
        while ((m = re.exec(text)) !== null) blocks.push({ attrs: m[1], inner: m[2] })
        if (open !== blocks.length) fail('XLIFF 结构错误：存在未闭合或自闭合的 <trans-unit> 标签（开始 ' + open + ' 个，完整闭合 ' + blocks.length + ' 个）')
        if (!blocks.length) fail('未找到 <trans-unit> 翻译单元：请输入 XLIFF 1.2 内容')
        const out = [], seen = new Map()
        const plain = raw => decodeXmlEntities(raw.replace(/<[^>]+>/g, ''), 'XLIFF 文本').trim()
        blocks.forEach((b, bi) => {
          const no = bi + 1
          const idm = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(b.attrs)
          const id = idm ? (idm[1] !== undefined ? idm[1] : idm[2]).trim() : ''
          if (!id) fail('第 ' + no + ' 个 <trans-unit> 缺少 id 属性或 id 为空')
          if (seen.has(id)) fail('第 ' + no + ' 个 <trans-unit>：id“' + id + '”重复（首次出现在第 ' + seen.get(id) + ' 个）')
          seen.set(id, no)
          const sm = /<source\b[^>]*>([\s\S]*?)<\/source\s*>/.exec(b.inner)
          if (!sm) fail('第 ' + no + ' 个 <trans-unit>（id=' + id + '）缺少 <source>…</source>')
          const tm = /<target\b[^>]*>([\s\S]*?)<\/target\s*>/.exec(b.inner)
          if (!tm) fail('第 ' + no + ' 个 <trans-unit>（id=' + id + '）缺少 <target>（未翻译）')
          const src = plain(sm[1]), tgt = plain(tm[1])
          if (!src) fail('第 ' + no + ' 个 <trans-unit>（id=' + id + '）的 <source> 为空')
          if (!tgt) fail('第 ' + no + ' 个 <trans-unit>（id=' + id + '）的 <target> 为空（未翻译）')
          out.push(escapeTsv(id) + '\t' + escapeTsv(src) + '\t' + escapeTsv(tgt))
          if (out.length > 5000) fail('翻译单元超过 5000 个，请分批处理')
        })
        return out.join('\n')
      }
    })

  /* ================= 二、占位符与格式语法校验 ================= */

  /* 11. 占位符清单提取 */
  add('localization-placeholder-inventory', 'text', '占位符清单提取',
    '扫描一段本地化文本，按出现顺序列出全部占位符及类型：ICU 命名/位置参数（{name}、{0}）、printf 格式符（%s、%d、%1$s、%(user)s、%.2f）、模板变量（${var}）、Mustache 变量（{{var}}）；字面百分号 %% 不计入，按行列位置输出',
    '你好，{name}！你有 %d 条新消息，来自 ${user}，标题为 {{ title }}，进度 %1$s%%，共 {0} 项。', {
      '处理': s => {
        const text = requireText(s)
        const list = extractPlaceholders(text)
        if (!list.length) return '未发现占位符：文本中不包含 {name}、{0}、%s、%1$s、${var}、{{var}} 等占位符。'
        const out = ['占位符清单（共 ' + list.length + ' 个）：']
        list.forEach((p, i) => out.push((i + 1) + '. ' + p.raw + '｜' + p.label + '｜' + posText(text, p.index)))
        return out.join('\n')
      }
    })

  /* 12. 占位符一致性校验 */
  function multiset(list) {
    const map = new Map()
    list.forEach(p => {
      if (!map.has(p.key)) map.set(p.key, { count: 0, raw: p.raw, label: p.label })
      map.get(p.key).count++
    })
    return map
  }
  add('localization-placeholder-parity', 'text', '占位符一致性校验',
    '输入恰好两行：第一行原文，第二行译文；比较两行中 ICU（{name}、{0}）、printf（%s、%1$s、%(name)s）、模板（${var}）与 Mustache（{{var}}）占位符的多重集合，报告译文缺少、多出或次数不一致的占位符',
    '你好，{name}！你有 {count} 条来自 %s 的消息。\n{name}，你好！你有 {total} 条来自 %s 的消息。', {
      '处理': s => {
        const [src, tgt] = twoLines(s)
        const a = extractPlaceholders(src), b = extractPlaceholders(tgt)
        const ma = multiset(a), mb = multiset(b)
        const missing = [], extra = []
        ma.forEach((v, k) => {
          const t = mb.get(k)
          if (!t || t.count < v.count) missing.push(v.raw + '（原文 ' + v.count + ' 次，译文 ' + (t ? t.count : 0) + ' 次）')
        })
        mb.forEach((v, k) => {
          const t = ma.get(k)
          if (!t || t.count < v.count) extra.push(v.raw + '（原文 ' + (t ? t.count : 0) + ' 次，译文 ' + v.count + ' 次）')
        })
        if (!missing.length && !extra.length) {
          if (!a.length) return '占位符一致：原文与译文均未使用占位符。'
          return '占位符一致：共 ' + a.length + ' 个（' + a.map(p => p.raw).join('、') + '），数量与写法均与原文相同。'
        }
        const out = ['占位符不一致：']
        if (missing.length) out.push('译文缺少：' + missing.join('、'))
        if (extra.length) out.push('译文多出：' + extra.join('、'))
        out.push('原文占位符：' + (a.length ? a.map(p => p.raw).join('、') : '无'))
        out.push('译文占位符：' + (b.length ? b.map(p => p.raw).join('、') : '无'))
        return out.join('\n')
      }
    })

  /* 13. printf 类型一致性校验 */
  add('localization-placeholder-types', 'text', 'printf 类型一致性校验',
    '输入恰好两行：第一行原文，第二行译文；解析两行中的 printf 格式符（%d、%s、%.2f、%ld、%1$s、%(name)s 等；字面 %% 忽略），按参数位置/命名/出现顺序校验转换类型是否一致；位置编号或命名参数允许语序调整，但参数个数与类型必须对应',
    '共 %d 个文件，大小 %.2f MB\n共 %s 个文件，大小 %.2f MB', {
      '处理': s => {
        const [src, tgt] = twoLines(s)
        const srcSpecs = parsePrintfStrict(src, '原文').filter(x => !x.literal)
        const tgtSpecs = parsePrintfStrict(tgt, '译文').filter(x => !x.literal)
        const issues = []
        const modeOf = (specs, label) => {
          const modes = new Set(specs.map(x => x.argIndex !== null ? 'indexed' : x.pyName !== null ? 'named' : 'plain'))
          if (modes.size > 1) fail(label + '混用了多种 printf 参数写法（普通、位置编号、命名参数），无法校验类型一致')
          return specs.length ? Array.from(modes)[0] : 'none'
        }
        const srcMode = modeOf(srcSpecs, '原文'), tgtMode = modeOf(tgtSpecs, '译文')
        if (srcMode === 'none') {
          if (!tgtSpecs.length) return 'printf 格式符类型一致：原文与译文均未使用 printf 格式符（字面 %% 不计入）。'
          issues.push('译文多出 printf 格式符：' + listTokens(tgtSpecs) + '（原文未使用 printf 格式符）')
        } else if (tgtMode !== srcMode) {
          const names = { indexed: '位置编号（如 %1$s）', named: '命名参数（如 %(user)s）', plain: '普通顺序格式符（如 %s）' }
          issues.push('printf 参数写法不一致：原文使用' + names[srcMode] + '，译文使用' + (tgtMode === 'none' ? '无格式符' : names[tgtMode]))
        } else if (srcMode === 'indexed' || srcMode === 'named') {
          const srcMap = new Map(), tgtMap = new Map()
          const keyOf = x => srcMode === 'indexed' ? x.argIndex : x.pyName
          const labelOf = k => srcMode === 'indexed' ? '第 ' + k + ' 个参数' : '命名参数“' + k + '”'
          srcSpecs.forEach(x => { const k = keyOf(x); if (srcMap.has(k) && printfType(srcMap.get(k)) !== printfType(x)) issues.push('原文' + labelOf(k) + '重复出现但类型不一致：' + srcMap.get(k).raw + ' 与 ' + x.raw); else srcMap.set(k, x) })
          tgtSpecs.forEach(x => { const k = keyOf(x); if (tgtMap.has(k) && printfType(tgtMap.get(k)) !== printfType(x)) issues.push('译文' + labelOf(k) + '重复出现但类型不一致：' + tgtMap.get(k).raw + ' 与 ' + x.raw); else tgtMap.set(k, x) })
          const keys = Array.from(new Set(Array.from(srcMap.keys()).concat(Array.from(tgtMap.keys())))).sort((a, b) => typeof a === 'number' ? a - b : String(a).localeCompare(String(b)))
          keys.forEach(k => {
            const a = srcMap.get(k), b = tgtMap.get(k)
            if (a && !b) issues.push('译文缺少' + labelOf(k) + '（原文 ' + a.raw + '，转换类型 ' + printfType(a) + '）')
            else if (!a && b) issues.push('译文多出' + labelOf(k) + '（' + b.raw + '）')
            else if (printfType(a) !== printfType(b)) issues.push(labelOf(k) + '类型不一致：原文 ' + a.raw + '，译文 ' + b.raw + '（译文应使用转换类型 ' + printfType(a) + '）')
          })
        } else {
          const n = Math.max(srcSpecs.length, tgtSpecs.length)
          for (let i = 0; i < n; i++) {
            const a = srcSpecs[i], b = tgtSpecs[i]
            if (a && !b) issues.push('译文缺少第 ' + (i + 1) + ' 个格式符（原文 ' + a.raw + '，转换类型 ' + printfType(a) + '）')
            else if (!a && b) issues.push('译文多出第 ' + (i + 1) + ' 个格式符（' + b.raw + '）')
            else if (printfType(a) !== printfType(b)) issues.push('第 ' + (i + 1) + ' 个格式符类型不一致：原文 ' + a.raw + '，译文 ' + b.raw + '（应为转换类型 ' + printfType(a) + '）')
          }
        }
        if (issues.length) return 'printf 格式符类型校验失败（共 ' + issues.length + ' 处）：\n' + issues.map(x => '- ' + x).join('\n')
        const note = srcMode === 'plain' ? '按出现顺序逐一对应' : srcMode === 'indexed' ? '按位置编号逐一对应（允许语序调整）' : '按命名参数逐一对应（允许语序调整）'
        return 'printf 格式符类型一致：共 ' + srcSpecs.length + ' 个，' + note + '。\n原文：' + listTokens(srcSpecs, 20) + '\n译文：' + listTokens(tgtSpecs, 20)
      }
    })

  /* 14. 占位符顺序对比 */
  add('localization-placeholder-order', 'text', '占位符顺序对比',
    '输入恰好两行：第一行原文，第二行译文；按出现顺序提取两行的全部占位符（ICU、printf、模板、Mustache），比较顺序是否与原文一致；集合相同但顺序不同（语序调整）时给出排列对照与位置编号提示',
    '{name} 在 {date} 修改了 {count} 个文件。\n{date}，{name} 修改了 {count} 个文件。', {
      '处理': s => {
        const [src, tgt] = twoLines(s)
        const a = extractPlaceholders(src), b = extractPlaceholders(tgt)
        if (!a.length && !b.length) return '占位符顺序一致：原文与译文均未使用占位符。'
        const ka = a.map(x => x.key), kb = b.map(x => x.key)
        const sa = ka.slice().sort(), sb = kb.slice().sort()
        const sameSet = sa.length === sb.length && sa.every((x, i) => x === sb[i])
        if (sameSet && ka.every((x, i) => x === kb[i])) {
          return '占位符顺序一致：共 ' + a.length + ' 个（' + a.map(x => x.raw).join(' → ') + '），与原文出现顺序相同。'
        }
        if (!sameSet) {
          const ma = multiset(a), mb = multiset(b), miss = [], extra = []
          ma.forEach((v, k) => { const t = mb.get(k); if (!t || t.count < v.count) miss.push(v.raw + '（原文 ' + v.count + ' 次，译文 ' + (t ? t.count : 0) + ' 次）') })
          mb.forEach((v, k) => { const t = ma.get(k); if (!t || t.count < v.count) extra.push(v.raw + '（原文 ' + (t ? t.count : 0) + ' 次，译文 ' + v.count + ' 次）') })
          const out = ['占位符集合不一致，无法只比较顺序：']
          if (miss.length) out.push('译文缺少：' + miss.join('、'))
          if (extra.length) out.push('译文多出：' + extra.join('、'))
          out.push('原文顺序：' + a.map(x => x.raw).join(' → '))
          out.push('译文顺序：' + b.map(x => x.raw).join(' → '))
          return out.join('\n')
        }
        return '占位符顺序与原文不同（集合相同，共 ' + a.length + ' 个）：\n原文顺序：' + a.map(x => x.raw).join(' → ') + '\n译文顺序：' + b.map(x => x.raw).join(' → ') + '\n提示：语序调整后请确认框架支持重排（printf 使用 %1$s 等位置编号，ICU 使用 {0} 等位置编号或命名参数），避免运行时占位符错位。'
      }
    })

  /* 15. 编号占位符连续性检查 */
  add('localization-positional-gap', 'text', '编号占位符连续性检查',
    '检查一段文本中的编号占位符是否从起始编号连续、无跳号：ICU/.NET 风格 {0}、{1}、{2}…须从 0 开始；printf 位置编号 %1$s、%2$d…须从 1 开始；输出缺失编号清单与连续完整提示',
    '第 {0} 项，共 {2} 项；%1$s 已完成 %2$d 项。', {
      '处理': s => {
        const text = requireText(s)
        const list = extractPlaceholders(text)
        const icu = new Set(), pf = new Set()
        list.forEach(p => {
          if (p.style === 'icu-pos') icu.add(Number(p.key.slice(4)))
          else if (p.style === 'printf' && p.argIndex !== null) pf.add(p.argIndex)
        })
        if (!icu.size && !pf.size) fail('未发现位置编号占位符（如 {0}、{1} 或 %1$s、%2$d）')
        const problems = [], oks = []
        const check = (set, start, label, fmt) => {
          if (!set.size) return
          const arr = Array.from(set).sort((a, b) => a - b)
          const max = arr[arr.length - 1]
          const missing = []
          let next = start
          for (const k of arr) {
            if (!Number.isSafeInteger(k) || k < start) fail(label + '编号须为不小于 ' + start + ' 的安全整数')
            if (k > next) missing.push(k === next + 1 ? fmt(next) : fmt(next) + '–' + fmt(k - 1))
            next = k + 1
          }
          const range = fmt(start) + '–' + fmt(max)
          if (missing.length) problems.push(label + '缺少编号：' + missing.join('、') + '（已出现 ' + arr.map(fmt).join('、') + '，最大编号 ' + max + '）')
          else oks.push(label + ' ' + range + ' 连续完整（共 ' + arr.length + ' 个不同编号）')
        }
        check(icu, 0, 'ICU 位置占位符', k => '{' + k + '}')
        check(pf, 1, 'printf 位置占位符', k => '%' + k + '$')
        if (problems.length) return '编号占位符存在跳号：\n- ' + problems.join('\n- ') + (oks.length ? '\n- ' + oks.join('\n- ') : '')
        return '编号占位符连续完整：' + oks.join('；') + '。'
      }
    })

  /* 16. 命名占位符转位置编号 */
  add('localization-icu-to-positional', 'text', '命名占位符转位置编号',
    '把简单 ICU 命名占位符 {name}、{count} 按首次出现顺序改写为位置编号 {0}、{1}…，重复出现的同名占位符复用同一编号，保留 {{ 与 }} 字面量；输出改写后的文本与映射表；已含 {0} 或复杂 ICU 结构（含逗号）时报中文错误',
    '你好，{name}！你有 {count} 条来自 {name} 的消息，请查收。', {
      '处理': s => {
        const text = requireText(s)
        const map = new Map(), order = []
        let out = '', i = 0
        while (i < text.length) {
          if (text.startsWith('{{', i)) { out += '{{'; i += 2; continue }
          if (text.startsWith('}}', i)) { out += '}}'; i += 2; continue }
          const ch = text[i]
          if (ch === '{') {
            if (i > 0 && text[i - 1] === '$') fail('检测到模板占位符“${...}”，本工具仅转换 ICU 命名占位符 {name}，请先改写模板变量')
            const close = text.indexOf('}', i + 1)
            if (close < 0) fail('第 ' + (i + 1) + ' 个字符处的“{”没有匹配的“}”')
            const body = text.slice(i + 1, close).trim()
            if (!body) fail('第 ' + (i + 1) + ' 个字符处出现空的占位符“{}”')
            if (body.indexOf(',') >= 0 || body.indexOf('{') >= 0) fail('第 ' + (i + 1) + ' 个字符处的“{' + body + '}”是复杂 ICU 占位符（含逗号或花括号），本工具仅支持简单命名占位符 {name}')
            if (/^\d+$/.test(body)) fail('文本已包含位置占位符“{' + body + '}”，不能与命名占位符混合转换')
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(body)) fail('第 ' + (i + 1) + ' 个字符处的“{' + body + '}”不是有效的命名占位符（须以字母或下划线开头，仅含字母、数字、下划线）')
            if (!map.has(body)) { map.set(body, order.length); order.push(body) }
            out += '{' + map.get(body) + '}'
            i = close + 1; continue
          }
          if (ch === '}') fail('第 ' + (i + 1) + ' 个字符处出现多余的“}”（字面花括号请写成 }}）')
          out += ch; i++
        }
        if (!order.length) fail('未发现需要转换的命名占位符 {name}')
        return '转换结果：\n' + out + '\n映射：' + order.map((name, idx) => '{' + idx + '}=' + name).join('，')
      }
    })

  /* 17. ICU 消息结构检查（共享解析器） */
  const ICU_TYPES = new Set(['number', 'date', 'time', 'spellout', 'ordinal', 'duration', 'plural', 'select', 'selectordinal'])
  const ICU_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other'])
  function parseIcuMessage(text) {
    let i = 0
    const n = text.length
    const args = [], plurals = [], selectords = []
    const failAt = (idx, msg) => fail('第 ' + (Math.min(idx, Math.max(n - 1, 0)) + 1) + ' 个字符处：' + msg)
    function skipWs() { while (i < n && /[ \t\r\n]/.test(text[i])) i++ }
    function parseMessage(stopAtBrace) {
      while (i < n) {
        const ch = text[i]
        if (ch === "'") {
          if (text[i + 1] === "'") { i += 2; continue }
          const next = text[i + 1]
          if (next === '{' || next === '}' || next === '#' || next === "'") {
            let j = i + 1
            while (j < n && text[j] !== "'") j++
            if (j >= n) failAt(i, '单引号未闭合（引号内的字面量缺少结束单引号）')
            i = j + 1; continue
          }
          i++; continue
        }
        if (ch === '{') { parseArgument(); continue }
        if (ch === '}') {
          if (stopAtBrace) { i++; return }
          failAt(i, '多余的“}”，没有对应的“{”')
        }
        i++
      }
      if (stopAtBrace) failAt(n > 0 ? n - 1 : 0, '“{”没有匹配的“}”')
    }
    function parseArgument() {
      const start = i
      i++
      skipWs()
      const nm = /^(?:[A-Za-z_][A-Za-z0-9_]*|\d+)/.exec(text.slice(i))
      if (!nm) failAt(i, '占位符缺少有效的参数名（须以字母或下划线开头，仅含字母、数字、下划线，或为数字位置编号）')
      if (/^\d+$/.test(nm[0]) && (nm[0].length > 3 || Number(nm[0]) > 999)) failAt(i, '位置编号“' + nm[0] + '”无效（须为 0–999）')
      const name = nm[0]; i += name.length; skipWs()
      if (i >= n) failAt(start, '“{”没有匹配的“}”')
      if (text[i] === '}') { i++; args.push({ name, type: 'simple', pos: start }); return }
      if (text[i] !== ',') failAt(i, '参数名“' + name + '”后应为“}”或“,”')
      i++; skipWs()
      const typePos = i
      const tm = /^[A-Za-z]+/.exec(text.slice(i))
      if (!tm) failAt(i, '参数“' + name + '”缺少类型名（如 plural、select、number、date）')
      const type = tm[0]; i += type.length
      if (!ICU_TYPES.has(type)) failAt(typePos, '不支持的 ICU 参数类型“' + type + '”（支持 number、date、time、spellout、ordinal、duration、plural、select、selectordinal）')
      skipWs()
      if (i >= n) failAt(start, '“{”没有匹配的“}”')
      if (type === 'plural' || type === 'select' || type === 'selectordinal') {
        if (text[i] !== ',') failAt(i, type + ' 参数“' + name + '”后缺少“,”与分支')
        i++
        const selectors = [], seen = new Set()
        let closed = false
        while (i < n) {
          skipWs()
          if (i >= n) failAt(start, '“{”没有匹配的“}”')
          if (text[i] === '}') { i++; closed = true; break }
          if (text[i] === '{') failAt(i, type + ' 分支缺少选择器（如 one、other 或 =0）')
          const selStart = i
          while (i < n && !/[\s{}]/.test(text[i])) i++
          const sel = text.slice(selStart, i)
          if (!sel) failAt(selStart, type + ' 分支缺少选择器')
          if (type === 'select') {
            if (!/^[A-Za-z0-9_-]+$/.test(sel)) failAt(selStart, 'select 分支选择器“' + sel + '”无效（仅允许字母、数字、下划线、连字符）')
          } else if (!/^(?:=\d+|[a-z]+)$/.test(sel)) failAt(selStart, type + ' 分支选择器“' + sel + '”无效（应为 =数字 或 zero/one/two/few/many/other）')
          if (seen.has(sel)) failAt(selStart, type + ' 分支选择器“' + sel + '”重复')
          seen.add(sel)
          skipWs()
          if (text[i] !== '{') failAt(i, '选择器“' + sel + '”后缺少分支消息的“{”')
          i++
          parseMessage(true)
          selectors.push({ sel, pos: selStart })
          if (selectors.length > 100) failAt(selStart, '分支数量超过 100 个')
        }
        if (!closed) failAt(start, '“{”没有匹配的“}”')
        const rec = { name, type, selectors, pos: start }
        args.push(rec)
        if (type === 'plural') plurals.push(rec)
        if (type === 'selectordinal') selectords.push(rec)
        return
      }
      if (text[i] === '}') { i++; args.push({ name, type, pos: start, hasStyle: false }); return }
      if (text[i] !== ',') failAt(i, '参数“' + name + '”（' + type + '）后应为“,”与样式或“}”')
      i++
      const styleStart = i
      while (i < n && text[i] !== '}' && text[i] !== '{') i++
      if (i >= n) failAt(start, '“{”没有匹配的“}”')
      if (text[i] === '{') failAt(i, type + ' 参数的样式部分不能包含“{”')
      const style = text.slice(styleStart, i).trim()
      i++
      args.push({ name, type, pos: start, style, hasStyle: true })
    }
    parseMessage(false)
    return { args, plurals, selectords }
  }
  function describeIcuArg(a) {
    if (a.type === 'simple') return '简单替换'
    if (a.type === 'plural' || a.type === 'select' || a.type === 'selectordinal') return a.type + '（分支：' + a.selectors.map(s => s.sel).join('、') + '）'
    if (a.type === 'number' || a.type === 'date' || a.type === 'time') return a.type + (a.style ? '（样式：' + a.style + '）' : '')
    return a.type
  }
  add('localization-icu-syntax', 'text', 'ICU 消息结构检查',
    '输入一段 ICU MessageFormat 消息文本（如“你好，{name}，共 {count, plural, one {# 项} other {# 项}}”），检查花括号配对、单引号字面量转义、参数名合法性、类型（number/date/time/plural/select/selectordinal 等）、分支选择器与 other 分支；输出每个参数引用的类型与分支，结构或语义问题以中文报告',
    '你好，{name}！你有 {count, plural, one {# 条新消息} other {# 条新消息}}，来源 {city, select, Beijing {北京} other {其他城市}}。', {
      '处理': s => {
        const text = requireText(s)
        const res = parseIcuMessage(text)
        if (!res.args.length) fail('未发现 ICU 参数占位符（如 {name} 或 {count, plural, one {…} other {…}}）')
        const problems = []
        res.args.forEach(a => {
          if (a.type === 'plural' || a.type === 'select' || a.type === 'selectordinal') {
            let hasOther = false
            a.selectors.forEach(sel => {
              if (sel.sel === 'other') hasOther = true
              if (a.type === 'select') return
              if (!/^=\d+$/.test(sel.sel) && !ICU_CATEGORIES.has(sel.sel)) problems.push('参数“' + a.name + '”的 ' + a.type + ' 分支选择器“' + sel.sel + '”无效（应为 =数字 或 zero/one/two/few/many/other）')
            })
            if (!hasOther) problems.push('参数“' + a.name + '”的 ' + a.type + ' 必须包含 other 分支')
          }
        })
        if (problems.length) return 'ICU 消息结构检查未通过（共 ' + problems.length + ' 处问题）：\n' + problems.map(x => '- ' + x).join('\n')
        const out = ['ICU 消息结构正确：共 ' + res.args.length + ' 个参数引用']
        res.args.forEach((a, idx) => out.push((idx + 1) + '. {' + a.name + '}：' + describeIcuArg(a)))
        return out.join('\n')
      }
    })

  /* 18. ICU 复数分类检查与 20. 复数类别判定（共享 CLDR 常用规则） */
  const PLURAL_RULES = {
    zh: { cats: ['other'], fn: () => 'other' },
    ja: { cats: ['other'], fn: () => 'other' },
    ko: { cats: ['other'], fn: () => 'other' },
    vi: { cats: ['other'], fn: () => 'other' },
    th: { cats: ['other'], fn: () => 'other' },
    id: { cats: ['other'], fn: () => 'other' },
    ms: { cats: ['other'], fn: () => 'other' },
    en: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    de: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    nl: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    sv: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    nb: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    fi: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    el: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    hu: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    bg: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    tr: { cats: ['one', 'other'], fn: (i, v) => (i === 1 && v === 0 ? 'one' : 'other') },
    da: { cats: ['one', 'other'], fn: (i, v, n) => (n === 1 ? 'one' : 'other') },
    es: { cats: ['one', 'many', 'other'], fn: (i, v, n) => (n === 1 ? 'one' : (v === 0 && i !== 0 && i % 1000000 === 0 ? 'many' : 'other')) },
    it: { cats: ['one', 'many', 'other'], fn: (i, v, n) => (i === 1 && v === 0 ? 'one' : (v === 0 && i !== 0 && i % 1000000 === 0 ? 'many' : 'other')) },
    pt: { cats: ['one', 'many', 'other'], fn: (i, v, n) => (i === 0 || i === 1 ? 'one' : (v === 0 && i !== 0 && i % 1000000 === 0 ? 'many' : 'other')) },
    fr: { cats: ['one', 'many', 'other'], fn: (i, v, n) => (i === 0 || i === 1 ? 'one' : (v === 0 && i !== 0 && i % 1000000 === 0 ? 'many' : 'other')) },
    ru: {
      cats: ['one', 'few', 'many', 'other'],
      fn: (i, v) => {
        if (v !== 0) return 'other'
        const r10 = i % 10, r100 = i % 100
        if (r10 === 1 && r100 !== 11) return 'one'
        if (r10 >= 2 && r10 <= 4 && !(r100 >= 12 && r100 <= 14)) return 'few'
        return 'many'
      }
    },
    uk: {
      cats: ['one', 'few', 'many', 'other'],
      fn: (i, v) => {
        if (v !== 0) return 'other'
        const r10 = i % 10, r100 = i % 100
        if (r10 === 1 && r100 !== 11) return 'one'
        if (r10 >= 2 && r10 <= 4 && !(r100 >= 12 && r100 <= 14)) return 'few'
        return 'many'
      }
    },
    pl: {
      cats: ['one', 'few', 'many', 'other'],
      fn: (i, v) => {
        if (v !== 0) return 'other'
        if (i === 1) return 'one'
        const r10 = i % 10, r100 = i % 100
        if (r10 >= 2 && r10 <= 4 && !(r100 >= 12 && r100 <= 14)) return 'few'
        return 'many'
      }
    },
    cs: { cats: ['one', 'few', 'many', 'other'], fn: (i, v) => (v !== 0 ? 'many' : i === 1 ? 'one' : (i >= 2 && i <= 4 ? 'few' : 'other')) },
    sk: { cats: ['one', 'few', 'many', 'other'], fn: (i, v) => (v !== 0 ? 'many' : i === 1 ? 'one' : (i >= 2 && i <= 4 ? 'few' : 'other')) },
    ar: {
      cats: ['zero', 'one', 'two', 'few', 'many', 'other'],
      fn: (i, v) => {
        if (v !== 0) return 'other'
        if (i === 0) return 'zero'
        if (i === 1) return 'one'
        if (i === 2) return 'two'
        const r = i % 100
        if (r >= 3 && r <= 10) return 'few'
        if (r >= 11 && r <= 99) return 'many'
        return 'other'
      }
    }
  }
  function pluralLocale(raw, label) {
    const t = raw.trim().toLowerCase()
    if (!t) fail(label + '语言代码不能为空')
    if (/[_-]/.test(t)) fail('请填写基础语言代码（如 en、ru、ar），不要带地区后缀：' + raw.trim())
    if (!Object.prototype.hasOwnProperty.call(PLURAL_RULES, t)) fail('不支持的语言代码“' + raw.trim() + '”（支持：' + Object.keys(PLURAL_RULES).join('、') + '）')
    return t
  }
  add('localization-icu-plural', 'text', 'ICU 复数分类检查',
    '输入恰好两行：第一行基础语言代码（支持 zh、ja、ko、vi、th、id、ms、en、de、nl、sv、da、nb、fi、el、hu、tr、bg、es、it、pt、fr、ru、uk、pl、cs、sk、ar），第二行含 ICU plural 块的消息；检查每个 plural 块是否提供该语言的全部必需类别、是否有多余或未知类别',
    'zh\n{count, plural, one {# 项} other {# 项}}', {
      '处理': s => {
        const [locRaw, msg] = twoLines(s, { msg: '需要恰好两行输入：第一行基础语言代码（如 en、ru），第二行含 plural 块的 ICU 消息' })
        const locale = pluralLocale(locRaw, '第一行')
        const parsed = parseIcuMessage(msg)
        if (parsed.selectords.length) fail('检测到 selectordinal 块，本工具仅检查 plural 块')
        if (!parsed.plurals.length) fail('未找到 ICU plural 块（格式：{count, plural, one {…} other {…}}）')
        const rules = PLURAL_RULES[locale]
        const problems = [], details = []
        parsed.plurals.forEach((b, bi) => {
          const cats = b.selectors.map(x => x.sel).filter(x => !x.startsWith('='))
          const exact = b.selectors.map(x => x.sel).filter(x => x.startsWith('='))
          const missing = rules.cats.filter(c => cats.indexOf(c) < 0)
          const extra = cats.filter(c => rules.cats.indexOf(c) < 0 && ICU_CATEGORIES.has(c))
          const unknown = cats.filter(c => !ICU_CATEGORIES.has(c))
          const parts = []
          if (missing.length) parts.push('缺少必需类别 ' + missing.join('、'))
          if (extra.length) parts.push('多出类别 ' + extra.join('、') + '（' + locale + ' 不使用该类别）')
          if (unknown.length) parts.push('未知类别 ' + unknown.join('、') + '（允许：=数字 或 zero/one/two/few/many/other）')
          if (parts.length) problems.push('第 ' + (bi + 1) + ' 个 plural 块 {' + b.name + '}：' + parts.join('；'))
          else details.push('{' + b.name + '}：' + cats.join('、') + (exact.length ? '（另含精确匹配 ' + exact.join('、') + '）' : ''))
        })
        if (problems.length) return 'ICU 复数分类不符合语言“' + locale + '”的复数规则（必需类别：' + rules.cats.join('、') + '）：\n' + problems.map(x => '- ' + x).join('\n')
        return '复数分类完整（' + locale + '）：共 ' + parsed.plurals.length + ' 个 plural 块，必需类别 ' + rules.cats.join('、') + ' 均已提供。\n' + details.map(x => '- ' + x).join('\n')
      }
    })

  /* 19. printf 格式串语法校验 */
  add('localization-printf-syntax', 'text', 'printf 格式串语法校验',
    '检查一段 printf 格式串的语法：逐字符解析 % 开头的格式符（%(name)s、%1$s、%02d、%.2f、%ld、%% 等），列出每个格式符的原始写法、转换类型与参数写法；字面百分号必须写成 %%，非法格式符或悬空 % 报中文错误',
    '共 %d 项，完成 %.1f%%，来自 %1$s（用户 %(user)s）', {
      '处理': s => {
        const text = requireText(s)
        const specs = parsePrintfStrict(text, '输入')
        const real = specs.filter(x => !x.literal), lits = specs.filter(x => x.literal)
        if (!real.length && !lits.length) return 'printf 格式串语法正确：未包含任何格式符（纯文本）。'
        const out = ['printf 格式串语法正确：共 ' + real.length + ' 个格式符' + (lits.length ? '，另有 ' + lits.length + ' 处字面百分号 %%' : '')]
        real.forEach(x => {
          let kind = '普通格式符'
          if (x.argIndex !== null) kind = '位置编号 ' + x.argIndex
          else if (x.pyName !== null) kind = '命名参数 ' + x.pyName
          out.push('- ' + x.raw + '（转换类型 ' + x.conv + '，' + kind + '）')
        })
        if (!real.length) out.push('- 仅包含字面百分号 %%（' + lits.length + ' 处），没有参数占位符')
        return out.join('\n')
      }
    })

  /* 20. 复数类别判定 */
  add('localization-plural-category', 'text', '复数类别判定',
    '输入恰好两行：第一行基础语言代码（如 en、ru、pl、ar、fr、cs，支持与“ICU 复数分类检查”相同的语言），第二行非负整数或小数（用小数点，如 5、1.5）；按内置 CLDR 常用规则输出该数应使用的复数类别（zero/one/two/few/many/other）及该语言类别集合',
    'ru\n5', {
      '处理': s => {
        const [locRaw, numRaw] = twoLines(s, { msg: '需要恰好两行输入：第一行基础语言代码（如 ru），第二行非负整数或小数（如 5 或 1.5）' })
        const locale = pluralLocale(locRaw, '第一行')
        if (/,\d+$/.test(numRaw) || /^\d+,\d+$/.test(numRaw)) fail('数值格式错误：请使用小数点（如 1.5），不要使用逗号')
        if (numRaw.startsWith('-')) fail('数值必须是非负数（不能为负）')
        const m = /^(\d+)(?:\.(\d+))?$/.exec(numRaw)
        if (!m) fail('数值格式错误：请输入非负整数或小数（如 5 或 1.5），实际为“' + numRaw + '”')
        if (m[1].length > 15) fail('整数部分超过 15 位，超出可精确判定范围')
        const i = Number(m[1]), v = m[2] ? m[2].length : 0, n = Number(numRaw)
        if (!Number.isFinite(n)) fail('数值超出可计算范围')
        const rules = PLURAL_RULES[locale]
        const cat = rules.fn(i, v, n)
        return '语言：' + locale + '\n数值：' + numRaw + '\n复数类别：' + cat + '\n说明：' + locale + ' 的复数类别集合为 ' + rules.cats.join('、') + '；按内置 CLDR 常用规则，数值 ' + numRaw + ' 使用类别“' + cat + '”。'
      }
    })

  /* 21. HTML 标签一致性校验 */
  const HTML_VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
  function parseHtmlTagList(str, label) {
    const tags = [], errors = []
    const re = /<\/?[A-Za-z][^>]*>/g
    let m, last = 0, residual = ''
    while ((m = re.exec(str)) !== null) {
      residual += str.slice(last, m.index); last = m.index + m[0].length
      const raw = m[0]
      const tm = /^<\s*(\/?)\s*([A-Za-z][A-Za-z0-9:-]*)([\s\S]*?)(\/?)\s*>$/.exec(raw)
      if (!tm) { errors.push(label + '含有无法解析的标签“' + raw.slice(0, 30) + '”'); continue }
      const closing = tm[1] === '/'
      const name = tm[2].toLowerCase()
      const attrs = tm[3].replace(/\s+/g, ' ').trim()
      const slash = tm[4] === '/'
      if (closing && (attrs || slash)) errors.push(label + '的闭合标签“' + raw + '”不能带属性或斜杠')
      if (closing && HTML_VOID.has(name)) errors.push(label + '含有无效的闭合标签 </' + name + '>（空元素不需要闭合）')
      const selfClose = !closing && (slash || HTML_VOID.has(name))
      const norm = '<' + (closing ? '/' : '') + name + (attrs ? ' ' + attrs : '') + (slash ? '/' : '') + '>'
      tags.push({ name, closing, selfClose, norm, raw })
    }
    residual += str.slice(last)
    if (/[<>]/.test(residual)) errors.push(label + '含有未闭合或无效的标签尖括号（原始 < 或 > 需写成 &lt; / &gt;）')
    // 嵌套平衡检查（忽略空元素与自闭合标签）
    const stack = []
    tags.forEach(t => {
      if (t.closing) {
        if (HTML_VOID.has(t.name)) return
        if (!stack.length) { errors.push(label + '出现多余的闭合标签 </' + t.name + '>'); return }
        if (stack[stack.length - 1] !== t.name) {
          errors.push(label + '标签嵌套错误：遇到 </' + t.name + '> 时栈顶应为 </' + stack[stack.length - 1] + '>')
          const k = stack.lastIndexOf(t.name)
          if (k >= 0) stack.length = k
          return
        }
        stack.pop()
      } else if (!t.selfClose) stack.push(t.name)
    })
    stack.forEach(n => errors.push(label + '存在未闭合的开始标签 <' + n + '>'))
    return { tags, errors }
  }
  add('localization-html-tags', 'text', 'HTML 标签一致性校验',
    '输入恰好两行：第一行原文，第二行译文；提取两行中的 HTML/XML 标签（<b>…</b>、<a href="…">…</a>、<br/> 等），检查各自嵌套是否平衡，并要求译文的标签名、出现顺序、属性内容与原文完全一致（忽略多余空白与标签名大小写，属性值区分大小写）',
    '<p>请<b>保存</b>文件，<a href="/help">查看帮助</a>。</p>\n<p>请<b>保存</b>文件，<a href="/faq">查看帮助。</p>', {
      '处理': s => {
        const [src, tgt] = twoLines(s)
        const A = parseHtmlTagList(src, '原文'), B = parseHtmlTagList(tgt, '译文')
        const issues = []
        A.errors.forEach(e => issues.push(e))
        B.errors.forEach(e => issues.push(e))
        const an = A.tags.map(x => x.norm), bn = B.tags.map(x => x.norm)
        const min = Math.min(an.length, bn.length)
        let shown = 0
        for (let i = 0; i < min && shown < 6; i++) {
          if (an[i] !== bn[i]) { issues.push('第 ' + (i + 1) + ' 个标签不同：原文 ' + an[i] + '，译文 ' + bn[i]); shown++ }
        }
        // 多重集合差异
        const countList = arr => { const mp = new Map(); arr.forEach(x => mp.set(x, (mp.get(x) || 0) + 1)); return mp }
        const ca = countList(an), cb = countList(bn)
        const missing = [], extra = []
        ca.forEach((v, k) => { const c = cb.get(k) || 0; for (let i = 0; i < v - c; i++) missing.push(k) })
        cb.forEach((v, k) => { const c = ca.get(k) || 0; for (let i = 0; i < v - c; i++) extra.push(k) })
        if (missing.length) issues.push('译文缺少标签（' + missing.length + ' 个）：' + missing.slice(0, 8).join(' ') + (missing.length > 8 ? ' …' : ''))
        if (extra.length) issues.push('译文多出标签（' + extra.length + ' 个）：' + extra.slice(0, 8).join(' ') + (extra.length > 8 ? ' …' : ''))
        if (an.length === bn.length && missing.length === 0 && extra.length === 0 && shown === 0 && an.some((x, i) => x !== bn[i])) issues.push('标签顺序或属性与原文不一致')
        if (!issues.length) return 'HTML 标签一致：共 ' + A.tags.length + ' 个标签，标签名、出现顺序与属性均与原文相同，嵌套平衡。'
        const uniq = Array.from(new Set(issues))
        return 'HTML 标签校验失败（共 ' + uniq.length + ' 项问题）：\n' + uniq.map(x => '- ' + x).join('\n')
      }
    })

  /* 22. XML 特殊字符转义检查 */
  add('localization-xml-escape', 'text', 'XML 特殊字符转义检查',
    '检查一段 XML/Android 资源字符串中的未转义特殊字符：&、<、> 必须分别写成 &amp;、&lt;、&gt;；合法实体仅限 XML 预定义的 amp、lt、gt、quot、apos 及数字字符引用 &#NN;、&#xHH;；直接粘贴文本，按行列报告问题',
    'Tom & Jerry <b> 价格 > 100', {
      '处理': s => {
        const text = requireText(s)
        const issues = []
        let entities = 0, i = 0
        while (i < text.length) {
          const ch = text[i]
          if (ch === '&') {
            const rest = text.slice(i)
            const em = /^&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/.exec(rest)
            if (em) {
              const raw = em[0]
              if (raw.startsWith('&#')) {
                const cp = /^&#x/i.test(raw) ? parseInt(raw.slice(3, -1), 16) : Number(raw.slice(2, -1))
                if (!(cp > 0 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF)) { issues.push({ i, msg: '数字字符引用“' + raw + '”超出有效范围（须为 1 到 U+10FFFF 且非代理项）' }); i += raw.length; continue }
              }
              entities++; i += raw.length; continue
            }
            const bad = /^&[A-Za-z][A-Za-z0-9]*;/.exec(rest)
            if (bad) { issues.push({ i, msg: '“' + bad[0] + '”不是 XML 预定义实体（仅支持 amp、lt、gt、quot、apos 及数字字符引用）' }); i += bad[0].length; continue }
            issues.push({ i, msg: '未转义的“&”，应写为“&amp;”' }); i++; continue
          }
          if (ch === '<') { issues.push({ i, msg: '未转义的“<”，应写为“&lt;”' }); i++; continue }
          if (ch === '>') { issues.push({ i, msg: '未转义的“>”，应写为“&gt;”' }); i++; continue }
          i++
        }
        if (!issues.length) return 'XML 特殊字符转义正确：未发现未转义的 &、<、>（合法实体引用 ' + entities + ' 处）。'
        return '发现 ' + issues.length + ' 处 XML 转义问题：\n' + issues.map(x => posText(text, x.i) + '：' + x.msg).join('\n')
      }
    })

  /* 23. 换行符一致性校验 */
  function newlineProfile(s) {
    const runs = []
    let i = 0
    while (i < s.length) {
      if (s[i] === '\\' && s[i + 1] === 'n') {
        let len = 1, j = i + 2
        while (s[j] === '\\' && s[j + 1] === 'n') { len++; j += 2 }
        runs.push(len); i = j
      } else i++
    }
    return { count: runs.reduce((a, b) => a + b, 0), leading: /^\\n/.test(s), trailing: /\\n$/.test(s), runs }
  }
  add('localization-newline-parity', 'text', '换行符一致性校验',
    '输入恰好两行：第一行原文，第二行译文；文本中的换行以字面量 \\n 表示（如 第一行\\n第二行）。校验原文与译文的 \\n 数量、是否位于开头/结尾，以及连续换行的分布（如 \\n\\n 为一段）是否一致',
    '第一行\\n第二行\\n\\n第三段\n第一行\\n第二行\\n第三段', {
      '处理': s => {
        const [src, tgt] = twoLines(s, { msg: '需要恰好两行输入：第一行原文，第二行译文；文本内换行请写作字面量 \\n' })
        const a = newlineProfile(src), b = newlineProfile(tgt)
        const issues = []
        if (a.count !== b.count) issues.push('换行符数量不一致：原文 ' + a.count + ' 个 \\n，译文 ' + b.count + ' 个 \\n')
        if (a.leading !== b.leading) issues.push('开头换行不一致：原文' + (a.leading ? '以 \\n 开头' : '未以 \\n 开头') + '，译文' + (b.leading ? '以 \\n 开头' : '未以 \\n 开头'))
        if (a.trailing !== b.trailing) issues.push('结尾换行不一致：原文' + (a.trailing ? '以 \\n 结尾' : '未以 \\n 结尾') + '，译文' + (b.trailing ? '以 \\n 结尾' : '未以 \\n 结尾'))
        if (a.runs.join(',') !== b.runs.join(',')) issues.push('连续换行分布不一致：原文为 [' + (a.runs.length ? a.runs.join(', ') : '无') + ']，译文为 [' + (b.runs.length ? b.runs.join(', ') : '无') + ']')
        if (!issues.length) {
          if (!a.count) return '换行符一致：原文与译文均无换行符（\\n）。'
          return '换行符一致：共 ' + a.count + ' 个 \\n，开头' + (a.leading ? '有' : '无') + '换行、结尾' + (a.trailing ? '有' : '无') + '换行，连续换行分布为 ' + a.runs.join('+') + '。'
        }
        return '换行符不一致（\\n 为字面量写法，共 ' + issues.length + ' 项）：\n' + issues.map(x => '- ' + x).join('\n')
      }
    })

  /* 24. 数字一致性校验 */
  function canonNumberToken(tok) {
    const pctFlag = tok.endsWith('%')
    let s = pctFlag ? tok.slice(0, -1) : tok
    let negative = false
    if (s[0] === '-') { negative = true; s = s.slice(1) }
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) s = s.replace(/,/g, '')
    else if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
    else if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.')
    if (s.indexOf('.') >= 0) {
      const parts = s.split('.')
      parts[0] = parts[0].replace(/^0+(?=\d)/, '')
      parts[1] = parts[1].replace(/0+$/, '')
      s = parts[1] ? parts[0] + '.' + parts[1] : parts[0]
    } else s = s.replace(/^0+(?=\d)/, '')
    if (s === '') s = '0'
    return (negative && s !== '0' ? '-' : '') + s + (pctFlag ? '%' : '')
  }
  add('localization-numbers-parity', 'text', '数字一致性校验',
    '输入恰好两行：第一行原文，第二行译文；提取两行中的数字（可带负号、千分位逗号/点号、小数点与百分号，如 -5、1,200、1.200、3.14、50%），按数值归一后比较多重集合，报告译文缺少、多出或次数不一致的数字；1.234 这类歧义写法按千分位处理，连字符范围（如 3-5）不当作负号',
    '共 3 个文件，合计 1,200 字节，已完成 50%。\n合计 1.200 字节，共 3 个文件，已完成 50%。', {
      '处理': s => {
        const [src, tgt] = twoLines(s)
        const numRe = /-?\d+(?:[.,]\d+)*%?/g
        const build = str => {
          const map = new Map()
          let m
          numRe.lastIndex = 0
          while ((m = numRe.exec(str)) !== null) {
            let raw = m[0]
            // 连字符紧跟在数字或字母后（如 3-5、v-2、2026-01）时视为分隔符而非负号
            if (raw[0] === '-' && m.index > 0 && /[0-9A-Za-z]/.test(str[m.index - 1])) raw = raw.slice(1)
            const key = canonNumberToken(raw)
            if (!map.has(key)) map.set(key, { display: raw, count: 0 })
            map.get(key).count++
          }
          return map
        }
        const A = build(src), B = build(tgt)
        const missing = [], extra = []
        let total = 0
        A.forEach((v, k) => { total += v.count; const t = B.get(k); if (!t || t.count < v.count) missing.push(v.display + '（原文 ' + v.count + ' 次，译文 ' + (t ? t.count : 0) + ' 次）') })
        B.forEach((v, k) => {
          const t = A.get(k)
          if (!t || t.count < v.count) extra.push(v.display + '（原文 ' + (t ? t.count : 0) + ' 次，译文 ' + v.count + ' 次）')
        })
        // 翻译中多出的数字不计入原文总数统计
        if (!missing.length && !extra.length) {
          if (!total && !B.size) return '数字一致：原文与译文均未包含数字。'
          const disp = []
          A.forEach(v => disp.push(v.display + (v.count > 1 ? '×' + v.count : '')))
          return '数字一致：共 ' + A.size + ' 种数值、' + Array.from(A.values()).reduce((n, v) => n + v.count, 0) + ' 个数字（' + disp.join('、') + '），与原文一致。'
        }
        const out = ['数字不一致：']
        if (missing.length) out.push('译文缺少：' + missing.join('、'))
        if (extra.length) out.push('译文多出：' + extra.join('、'))
        out.push('原文数字：' + (A.size ? Array.from(A.values()).map(v => v.display).join('、') : '无'))
        out.push('译文数字：' + (B.size ? Array.from(B.values()).map(v => v.display).join('、') : '无'))
        return out.join('\n')
      }
    })

  /* 25. 中文译文残留拉丁字母检查 */
  add('localization-latin-residue', 'text', '译文残留英文检查',
    '输入恰好两行：第一行允许保留的拉丁词（逗号分隔，不区分大小写；无则填 -），第二行待检查译文（通常为中文）；自动忽略占位符、HTML/XML 标签、http(s) 网址与邮箱，列出其余残留的拉丁字母词（如未翻译的 Python、Save）及位置',
    'PDF,Wi-Fi\n请使用 PDF 导出，登录 Wi-Fi 后访问 https://example.com 查看 Python 示例。', {
      '处理': s => {
        const [allowRaw, tgt] = twoLines(s, { msg: '需要恰好两行输入：第一行允许保留的拉丁词（逗号分隔，无则填 -），第二行待检查译文' })
        const allowed = new Set()
        if (allowRaw !== '-' && allowRaw !== '—') {
          allowRaw.split(/[,，]/).forEach(w => { const t = w.trim().toLowerCase(); if (t) allowed.add(t) })
        }
        let cleaned = tgt
        const blank = m => ' '.repeat(m.length)
        cleaned = cleaned.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, blank)
        cleaned = cleaned.replace(/https?:\/\/[^\s，。；、）)】]+/gi, blank)
        cleaned = cleaned.replace(/<[^>]+>/g, blank)
        const phRe = /\{\{[^{}]*\}\}|\$\{[^{}]*\}|\{[^{}]*\}|%\([A-Za-z_][A-Za-z0-9_]*\)[diouxXeEfFgGaAcspn]|%(?:\d+\$)?[-+#0 ']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|j|z|t|L)?[diouxXeEfFgGaAcspn]/g
        for (let k = 0; k < 5; k++) {
          const next = cleaned.replace(phRe, blank)
          if (next === cleaned) break
          cleaned = next
        }
        const hits = []
        const wordRe = /[A-Za-z0-9]*[A-Za-z][A-Za-z0-9]*(?:['’.-][A-Za-z0-9]+)*/g
        let m
        while ((m = wordRe.exec(cleaned)) !== null) {
          const word = m[0]
          if (allowed.has(word.toLowerCase())) continue
          hits.push({ i: m.index, word })
        }
        if (!hits.length) {
          return '未发现残留英文：译文中未出现允许词表之外的拉丁字母词（已忽略占位符、标签、网址与邮箱' + (allowed.size ? '，允许词：' + Array.from(allowed).join('、') : '') + '）。'
        }
        const distinct = Array.from(new Set(hits.map(h => h.word.toLowerCase())))
        const out = ['发现 ' + hits.length + ' 处未翻译或未授权的拉丁字母词（共 ' + distinct.length + ' 个不同词）：']
        hits.forEach(h => out.push(posText(tgt, h.i) + '：“' + h.word + '”'))
        out.push('如为品牌名、产品名或专有名词，请加入首行允许词表。')
        return out.join('\n')
      }
    })

  /* ================= 三、译文对照、本地化 QA 与区域格式 ================= */

  /* 26. 翻译记忆模糊匹配 */
  function editDistance(a, b) {
    const x = Array.from(a), y = Array.from(b)
    let prev = new Array(y.length + 1)
    for (let j = 0; j <= y.length; j++) prev[j] = j
    for (let i = 1; i <= x.length; i++) {
      const cur = new Array(y.length + 1)
      cur[0] = i
      for (let j = 1; j <= y.length; j++) {
        const cost = x[i - 1] === y[j - 1] ? 0 : 1
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      }
      prev = cur
    }
    return prev[y.length]
  }
  add('localization-tm-fuzzy', 'text', '翻译记忆模糊匹配',
    '首行填待译句，其后每行一条翻译记忆“原文=>译文”（也可用 Tab 或竖线分隔）；按编辑距离（按字符计，忽略首尾空白与多余空格）计算相似度百分比并降序返回前 3 条候选；待译句上限 200 字符，每条记忆原文上限 400 字符，最多 100 条',
    '保存文件\n保存文件=>保存文件（确认）\n保存=>保存\n打开文件=>打开文件\n保存文件夹=>保存文件夹', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n').replace(/\n+$/, '')
        const lines = text.split('\n')
        const query = lines[0].trim()
        if (!query) fail('首行待译句不能为空')
        if (codepointLen(query) > 200) fail('待译句过长（上限 200 字符，当前 ' + codepointLen(query) + ' 字符）')
        const entries = []
        for (let i = 1; i < lines.length; i++) {
          const raw = lines[i], lineNo = i + 1
          if (!raw.trim() || /^\s*#/.test(raw)) continue
          let cut = -1, sepLen = 1
          const kTab = raw.indexOf('\t'), kBar = raw.indexOf('|'), kBar2 = raw.indexOf('｜'), kArrow = raw.indexOf('=>')
          ;[[kTab, 1], [kArrow, 2], [kBar, 1], [kBar2, 1]].forEach(([k, l]) => { if (k >= 0 && (cut < 0 || k < cut)) { cut = k; sepLen = l } })
          if (cut < 0) fail('第 ' + lineNo + ' 行格式错误：应为“原文=>译文”（也可用 Tab 或竖线分隔）')
          const src = raw.slice(0, cut).trim(), tgt = raw.slice(cut + sepLen).trim()
          if (!src) fail('第 ' + lineNo + ' 行翻译记忆原文不能为空')
          if (!tgt) fail('第 ' + lineNo + ' 行翻译记忆译文不能为空')
          if (codepointLen(src) > 400) fail('第 ' + lineNo + ' 行原文过长（上限 400 字符）')
          entries.push({ src, tgt, order: entries.length })
        }
        if (!entries.length) fail('至少需要 1 条翻译记忆（首行待译句，其后每行“原文=>译文”）')
        if (entries.length > 100) fail('翻译记忆超过 100 条，请缩小候选范围后重试')
        const q = normSpace(query)
        const ranked = entries.map(e => {
          const cand = normSpace(e.src)
          let score
          if (q === cand) score = 100
          else {
            const d = editDistance(q, cand)
            const maxLen = Math.max(codepointLen(q), codepointLen(cand))
            score = Math.max(0, Math.min(99, Math.floor((1 - d / maxLen) * 100)))
          }
          return { src: e.src, tgt: e.tgt, score, order: e.order }
        }).sort((a, b) => b.score - a.score || a.order - b.order)
        const top = ranked.slice(0, 3)
        const out = ['翻译记忆模糊匹配（共 ' + ranked.length + ' 条候选，显示前 ' + top.length + ' 条）：']
        top.forEach((r, i) => out.push((i + 1) + '. ' + r.score + '%｜原文：' + r.src + '｜译文：' + r.tgt + (r.score === 100 ? '｜精确匹配' : '')))
        return out.join('\n')
      }
    })

  /* 27. 相同原文译文一致性检查 */
  add('localization-tm-consistency', 'text', '相同原文译文一致性检查',
    '每行一条词条，格式“key<Tab>原文<Tab>译文”（可含 # 注释行，译文不能为空，key 不能重复）；把原文相同（忽略首尾空白与多余空格）的词条归为一组，检查同一原文是否出现多种不同译文（译文区分大小写），报告分组、键名与译法',
    'save.btn\tSave\t保存\nsave.menu\tSave\t存储\nsave.dialog\tSave\t保存\nopen.btn\tOpen\t打开\nclose.btn\tClose\t关闭', {
      '处理': s => {
        const rows = parseTriplets(s)
        const groups = new Map()
        rows.forEach(r => {
          const k = normSpace(r.src)
          if (!groups.has(k)) groups.set(k, { src: r.src, items: [] })
          groups.get(k).items.push(r)
        })
        const issues = []
        let repeatedGroups = 0
        groups.forEach(g => {
          if (g.items.length < 2) return
          repeatedGroups++
          const kinds = Array.from(new Set(g.items.map(r => normSpace(r.tgt))))
          if (kinds.length > 1) issues.push({ src: g.src, kinds, items: g.items })
        })
        if (!issues.length) return '相同原文译文一致：共检查 ' + rows.length + ' 条词条，' + repeatedGroups + ' 组重复原文，未发现同一原文多种译法。'
        const out = ['相同原文存在多种译文（共 ' + issues.length + ' 组）：']
        issues.forEach(x => {
          out.push('原文“' + x.src + '”出现 ' + x.kinds.length + ' 种译文（' + x.kinds.join(' / ') + '），涉及 ' + x.items.length + ' 条词条：')
          x.items.forEach(r => out.push('  - 键 ' + r.key + '（第 ' + r.line + ' 行）：' + r.tgt))
        })
        return out.join('\n')
      }
    })

  /* 28. 重复译文检查 */
  add('localization-duplicate-translation', 'text', '重复译文检查',
    '每行一条词条，格式“key<Tab>原文<Tab>译文”（可含 # 注释行，译文不能为空，key 不能重复）；把译文相同（忽略首尾空白与多余空格，区分大小写）的词条归组，若同一译文对应多个不同原文则报告疑似复制粘贴错误；相同原文复用同一译文不报警',
    'save.btn\tSave\t保存\nstore.data\tStore\t保存\nsave.menu\tSave\t保存\nopen.btn\tOpen\t打开', {
      '处理': s => {
        const rows = parseTriplets(s)
        const groups = new Map()
        rows.forEach(r => {
          const k = normSpace(r.tgt)
          if (!groups.has(k)) groups.set(k, { tgt: r.tgt, items: [] })
          groups.get(k).items.push(r)
        })
        const issues = []
        groups.forEach(g => {
          if (g.items.length < 2) return
          const srcs = new Set(g.items.map(r => normSpace(r.src)))
          if (srcs.size > 1) issues.push({ tgt: g.tgt, srcCount: srcs.size, items: g.items })
        })
        if (!issues.length) return '未发现重复译文：共检查 ' + rows.length + ' 条词条，相同译文均来自相同原文（或译文唯一）。'
        const out = ['译文被复用于多个不同原文（共 ' + issues.length + ' 组）：']
        issues.forEach(x => {
          out.push('译文“' + x.tgt + '”对应 ' + x.srcCount + ' 条不同原文（' + x.items.length + ' 条词条）：')
          x.items.forEach(r => out.push('  - 键 ' + r.key + '（第 ' + r.line + ' 行）｜原文：' + r.src))
        })
        return out.join('\n')
      }
    })

  /* 29. 未翻译词条筛查 */
  add('localization-untranslated', 'text', '未翻译词条筛查',
    '每行一条词条，格式“key<Tab>原文<Tab>译文”（可含 # 注释行，key 不能重复；译文为空时行尾保留 Tab）；译文为空一律标记；译文与原文完全相同且原文含可译文字（字母、汉字、假名、韩文等）也标记；原文仅含占位符、数字、符号时原文译文相同不标记',
    'home.title\tHome\t首页\nhome.subtitle\tWelcome to our app\t\nmenu.save\tSave\t保存\nmenu.placeholder\t%1$s / %2$d\t%1$s / %2$d\nmenu.cancel\tCancel\tCancel\nfooter.ok\tOK\t确定', {
      '处理': s => {
        const rows = parseTriplets(s, { allowEmptyTarget: true })
        const issues = []
        let ignoredCopy = 0, emptyCount = 0, sameCount = 0
        rows.forEach(r => {
          if (!r.tgt) { emptyCount++; issues.push('第 ' + r.line + ' 行 key=' + r.key + '：译文为空') }
          else if (r.tgt === r.src) {
            if (hasTranslatableText(r.src)) { sameCount++; issues.push('第 ' + r.line + ' 行 key=' + r.key + '：译文与原文相同（' + r.src + '）') }
            else ignoredCopy++
          }
        })
        if (!issues.length) {
          let tail = '未发现未翻译词条：共检查 ' + rows.length + ' 条，译文均非空；'
          if (ignoredCopy) tail += '另有 ' + ignoredCopy + ' 条仅含占位符/数字/符号的词条原文译文相同，已忽略。'
          else tail += '可译文字词条的译文均与原文不同。'
          return tail
        }
        const out = ['未翻译或疑似未翻译词条（共 ' + issues.length + '/' + rows.length + ' 条；译文为空 ' + emptyCount + ' 条，与原文相同 ' + sameCount + ' 条）：']
        issues.forEach(x => out.push('- ' + x))
        if (ignoredCopy) out.push('另有 ' + ignoredCopy + ' 条仅含占位符/数字/符号的词条原文译文相同，已忽略。')
        return out.join('\n')
      }
    })

  /* 30. 术语一致性检查 */
  function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
  function termInSource(src, term) {
    if (/^[A-Za-z0-9][A-Za-z0-9 _.-]*$/.test(term)) {
      return new RegExp('(^|[^A-Za-z0-9])' + escapeRegExp(term) + '($|[^A-Za-z0-9])', 'i').test(src)
    }
    return src.indexOf(term) >= 0
  }
  add('localization-term-consistency', 'text', '术语一致性检查',
    '输入分两段，中间用空行分隔：前段每行一条术语“原文术语=指定译法”（也可用 Tab 或竖线分隔），后段每行词条“key<Tab>原文<Tab>译文”。若原文含某术语（英文按整词、不区分大小写匹配），检查译文是否包含对应指定译法（原样区分大小写），列出缺失项',
    'repository=仓库\npull request=拉取请求\n\nhome.repo\tFork the repository\t派生仓库\npr.title\tCreate a pull request\t创建合并请求\nhome.star\tStar this repository\t收藏仓库', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const sep = lines.findIndex(l => !l.trim())
        if (sep < 0) fail('需要用空行分隔术语表与词条：前段每行“原文术语=指定译法”，空行后每行“key<Tab>原文<Tab>译文”')
        const glossary = [], glossSeen = new Map()
        lines.slice(0, sep).forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim() || /^\s*#/.test(raw)) return
          let cut = -1
          for (const c of ['\t', '=', '|', '｜']) { const k = raw.indexOf(c); if (k >= 0 && (cut < 0 || k < cut)) cut = k }
          if (cut < 0) fail('术语表第 ' + lineNo + ' 行格式错误：应为“原文术语=指定译法”')
          const term = raw.slice(0, cut).trim(), expected = raw.slice(cut + 1).trim()
          if (!term) fail('术语表第 ' + lineNo + ' 行原文术语不能为空')
          if (!expected) fail('术语表第 ' + lineNo + ' 行指定译法不能为空')
          const norm = normSpace(term).toLowerCase()
          if (glossSeen.has(norm)) fail('术语表第 ' + lineNo + ' 行：术语“' + term + '”重复定义（首次出现在第 ' + glossSeen.get(norm) + ' 行）')
          glossSeen.set(norm, lineNo)
          glossary.push({ term, expected })
        })
        if (!glossary.length) fail('术语表为空：请在空行前填写至少 1 行“原文术语=指定译法”')
        const entryText = lines.slice(sep + 1).join('\n')
        if (!entryText.trim()) fail('词条区为空：请在空行后填写“key<Tab>原文<Tab>译文”至少 1 行')
        const rows = parseTriplets(entryText, { empty: '词条区为空：请在空行后填写“key<Tab>原文<Tab>译文”至少 1 行' })
        const issues = []
        let matched = 0
        rows.forEach(r => {
          glossary.forEach(g => {
            if (!termInSource(r.src, g.term)) return
            matched++
            if (r.tgt.indexOf(g.expected) < 0) issues.push('键 ' + r.key + '｜术语“' + g.term + '”｜缺少指定译法“' + g.expected + '”｜原文：' + r.src + '｜译文：' + r.tgt)
          })
        })
        if (!issues.length) return '术语一致性检查通过：共检查 ' + rows.length + ' 条词条、' + glossary.length + ' 条术语，命中 ' + matched + ' 处术语，均使用了指定译法。'
        return '术语一致性检查：发现 ' + issues.length + ' 处指定译法缺失（共 ' + rows.length + ' 条词条、' + glossary.length + ' 条术语）：\n' + issues.map(x => '- ' + x).join('\n')
      }
    })

  /* 31. 术语表冲突检查 */
  add('localization-glossary-conflict', 'text', '术语表冲突检查',
    '每行一条术语，格式“原文术语|译文”（也可用 Tab、全角竖线或等号分隔，可含 # 注释）；检查同一原文术语是否存在多个不同译法（冲突），并提示多个原文术语共用一个译法的同译多源情况（可能为同义词，需人工确认）；原文忽略大小写与多余空格',
    'repository|仓库\nrepository|代码库\npull request|拉取请求\nPR|拉取请求\nrelease|发布', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const bySrc = new Map(), byTgt = new Map()
        let lineCount = 0
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim() || /^\s*#/.test(raw)) return
          let cut = -1, sepLen = 1
          for (const c of ['|', '｜', '\t', '=']) { const k = raw.indexOf(c); if (k >= 0 && (cut < 0 || k < cut)) { cut = k; sepLen = 1 } }
          if (cut < 0) fail('第 ' + lineNo + ' 行格式错误：应为“原文术语|译文”')
          const term = raw.slice(0, cut).trim(), tgt = raw.slice(cut + sepLen).trim()
          if (!term) fail('第 ' + lineNo + ' 行原文术语不能为空')
          if (!tgt) fail('第 ' + lineNo + ' 行译文不能为空')
          lineCount++
          const sk = normSpace(term).toLowerCase(), tk = normSpace(tgt)
          if (!bySrc.has(sk)) bySrc.set(sk, { display: term.trim().replace(/\s+/g, ' '), targets: new Map() })
          const sg = bySrc.get(sk)
          if (!sg.targets.has(tk)) sg.targets.set(tk, { display: tgt, lines: [] })
          sg.targets.get(tk).lines.push(lineNo)
          if (!byTgt.has(tk)) byTgt.set(tk, { display: tgt, sources: new Map() })
          const tg = byTgt.get(tk)
          if (!tg.sources.has(sk)) tg.sources.set(sk, { display: term.trim().replace(/\s+/g, ' '), lines: [] })
          tg.sources.get(sk).lines.push(lineNo)
        })
        if (!lineCount) fail('未解析到任何术语：每行应为“原文术语|译文”')
        const conflicts = [], multis = []
        bySrc.forEach((v, k) => {
          if (v.targets.size > 1) {
            const parts = []
            v.targets.forEach(t => parts.push(t.display + '（第 ' + t.lines.join('、') + ' 行）'))
            conflicts.push(v.display + '：' + parts.join('；'))
          }
        })
        byTgt.forEach(v => {
          if (v.sources.size > 1) {
            const parts = []
            v.sources.forEach(s => parts.push(s.display + '（第 ' + s.lines.join('、') + ' 行）'))
            multis.push(v.display + '：' + parts.join('；'))
          }
        })
        if (!conflicts.length && !multis.length) return '术语表未发现冲突：共 ' + lineCount + ' 条术语、' + bySrc.size + ' 个原文术语，每个原文术语只有一个译法，且无同译多源。'
        const out = ['术语表发现 ' + conflicts.length + ' 处冲突、' + multis.length + ' 处同译多源：']
        if (conflicts.length) { out.push('冲突（同一原文多个译法）：'); conflicts.forEach(x => out.push('- ' + x)) }
        if (multis.length) { out.push('提示（多个原文共用一个译法，可能为同义词，请确认）：'); multis.forEach(x => out.push('- ' + x)) }
        return out.join('\n')
      }
    })

  /* 32. 译文长度与膨胀率检查 */
  add('localization-length-check', 'text', '译文长度与膨胀率检查',
    '输入恰好三行：第一行字符上限（1–1000 的整数），第二行原文，第三行译文；按 Unicode 字符数（含空格、标点，不含换行）统计原文与译文长度，计算膨胀率=译文长度÷原文长度，并判断译文是否超过字符上限、超出或剩余多少字符',
    '6\nSave\n保存当前更改', {
      '处理': s => {
        const [maxRaw, src, tgt] = threeLines(s, ['字符上限（1–1000 整数）', '原文', '译文'])
        if (!/^\d+$/.test(maxRaw)) fail('首行字符上限必须是 1 到 1000 的整数，实际为“' + maxRaw + '”')
        const max = Number(maxRaw)
        if (max < 1 || max > 1000) fail('首行字符上限必须是 1 到 1000 的整数，实际为 ' + max)
        const srcLen = codepointLen(src), tgtLen = codepointLen(tgt)
        if (srcLen > 5000 || tgtLen > 5000) fail('原文或译文超过 5000 字符，请缩短后重试')
        const ratio = tgtLen / srcLen * 100
        const usage = tgtLen / max * 100
        const within = tgtLen <= max
        return [
          '字符上限：' + max,
          '原文字符数：' + srcLen,
          '译文字符数：' + tgtLen,
          '膨胀率（译文 ÷ 原文）：' + pct(ratio, 1),
          '长度检查：' + (within ? '未超限（余量 ' + (max - tgtLen) + ' 字符，占上限 ' + pct(usage, 1) + '）' : '超限（超出 ' + (tgtLen - max) + ' 字符，占上限 ' + pct(usage, 1) + '）')
        ].join('\n')
      }
    })

  /* 33. 保护词保留检查 */
  add('localization-dnt-check', 'text', '保护词保留检查',
    '输入恰好三行：第一行保护词列表（逗号分隔，如 iPhone,Wi-Fi,App Store），第二行原文，第三行译文；原文中出现的每个保护词都必须在译文中原样（区分大小写）保留；报告缺失或大小写被改动的保护词',
    'iPhone,Wi-Fi,App Store\n在 iPhone 上通过 Wi-Fi 打开 App Store 下载应用。\n在 iPhone 上通过无线网络打开 App Store 下载应用。', {
      '处理': s => {
        const [termRaw, src, tgt] = threeLines(s, ['保护词列表（逗号分隔）', '原文', '译文'])
        const terms = []
        termRaw.split(/[,，]/).forEach(x => { const t = x.trim(); if (t && terms.indexOf(t) < 0) terms.push(t) })
        if (!terms.length) fail('首行至少填写 1 个保护词（逗号分隔，如 iPhone,Wi-Fi）')
        if (terms.length > 50) fail('保护词超过 50 个，请拆分后检查')
        const issues = [], preserved = []
        terms.forEach(term => {
          const c = src.split(term).length - 1
          if (!c) return
          if (tgt.indexOf(term) >= 0) { preserved.push(term); return }
          const ci = tgt.toLowerCase().indexOf(term.toLowerCase())
          if (ci >= 0) issues.push('保护词“' + term + '”在译文中被改写（原文出现 ' + c + ' 次；译文在“' + tgt.slice(ci, ci + term.length) + '”处大小写或写法不一致，应原样保留）')
          else issues.push('保护词“' + term + '”在译文中缺失（原文出现 ' + c + ' 次，译文未找到该词）')
        })
        if (!issues.length) {
          if (!preserved.length) return '保护词保留检查通过：原文未包含首行所列保护词（' + terms.join('、') + '），译文无需保留。'
          return '保护词保留正确：原文中出现的 ' + preserved.length + ' 个保护词（' + preserved.join('、') + '）均在译文中原样保留。'
        }
        return '保护词保留检查未通过（共 ' + issues.length + ' 处）：\n' + issues.map(x => '- ' + x).join('\n')
      }
    })

  /* 34. 本地化完成度统计 */
  add('localization-batch-stats', 'text', '本地化完成度统计',
    '每行一条词条，格式“key<Tab>原文<Tab>译文”（可含 # 注释行，译文为空时行尾保留 Tab，key 不能重复）；统计总词条数、已翻译数、未翻译数、译文与原文相同的待复核数、完成率、字符数、长度比（仅统计已翻译词条）并列出未翻译键',
    'home.title\tHome\t首页\nhome.subtitle\tWelcome\t欢迎使用\nmenu.save\tSave\t保存\nmenu.cancel\tCancel\t\nmenu.help\tHelp\t\nfooter.ok\tOK\t确定\nfooter.close\tClose\t关闭\nfooter.retry\tRetry\tRetry', {
      '处理': s => {
        const rows = parseTriplets(s, { allowEmptyTarget: true })
        let translated = 0, empty = 0, same = 0, srcAll = 0, tgtTranslated = 0, srcTranslated = 0
        const emptyKeys = []
        rows.forEach(r => {
          const sl = codepointLen(r.src)
          srcAll += sl
          if (!r.tgt) { empty++; emptyKeys.push(r.key); return }
          translated++
          tgtTranslated += codepointLen(r.tgt); srcTranslated += sl
          if (r.tgt === r.src && hasTranslatableText(r.src)) same++
        })
        if (srcAll > 1000000 || tgtTranslated > 1000000) fail('字符总数超过 100 万，请分批统计')
        const ratio = srcTranslated > 0 ? pct(tgtTranslated / srcTranslated * 100, 1) : '0%'
        return [
          '本地化词条统计：',
          '总词条数：' + rows.length,
          '已翻译：' + translated + '（' + pct(translated / rows.length * 100, 1) + '）',
          '未翻译：' + empty,
          '译文与原文相同（待复核）：' + same,
          '原文总字符数：' + srcAll,
          '已翻译词条译文总字符数：' + tgtTranslated + '（对应原文 ' + srcTranslated + ' 字符）',
          '译文/原文长度比（仅已翻译词条）：' + ratio,
          '未翻译键：' + (emptyKeys.length ? emptyKeys.join('、') : '无')
        ].join('\n')
      }
    })

  /* 35. 双语词条键对照 */
  add('localization-key-diff', 'text', '双语词条键对照',
    '输入两组词条键列表，中间用空行分隔：第一组为语言 A，第二组为语言 B；每行一个键（可写成“key<Tab>值”，只比较键），可含 # 注释行，组内键不能重复，组内不能为空；输出两组键数量、共有键、并集、一致率（Jaccard）及仅 A 有、仅 B 有的键清单',
    'app.title\nhome.title\nmenu.save\nmenu.help\n\napp.title\nhome.title\nmenu.save\nmenu.cancel', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const lines = text.split('\n')
        const sep = lines.findIndex(l => !l.trim())
        if (sep < 0) fail('需要两组词条键列表，中间用空行分隔（第一组为语言 A，第二组为语言 B）')
        const readBlock = (arr, name) => {
          const keys = [], seen = new Set()
          arr.forEach((raw, i) => {
            if (!raw.trim() || /^\s*#/.test(raw)) return
            const key = raw.split('\t')[0].trim()
            if (!key) fail(name + '第 ' + (i + 1) + ' 行词条键不能为空')
            if (seen.has(key)) fail(name + '词条键“' + key + '”重复')
            seen.add(key); keys.push(key)
          })
          if (!keys.length) fail(name + '词条键列表不能为空（每行一个键，可带 Tab 值）')
          return keys
        }
        const A = readBlock(lines.slice(0, sep), '第一组（A）')
        const B = readBlock(lines.slice(sep + 1), '第二组（B）')
        const setA = new Set(A), setB = new Set(B)
        const onlyA = A.filter(k => !setB.has(k)), onlyB = B.filter(k => !setA.has(k))
        const common = A.filter(k => setB.has(k)).length
        const union = common + onlyA.length + onlyB.length
        const rate = union ? common / union * 100 : 0
        if (!onlyA.length && !onlyB.length) return '键完全一致：共 ' + A.length + ' 个键，一致率 100%；两组均无多余或缺失键。'
        return [
          '双语词条键对照：A 有 ' + A.length + ' 个键，B 有 ' + B.length + ' 个键，共有 ' + common + ' 个，并集 ' + union + ' 个；键一致率（Jaccard）' + pct(rate, 1),
          '仅 A 有（B 缺少，' + onlyA.length + ' 个）：' + (onlyA.length ? onlyA.join('、') : '无'),
          '仅 B 有（A 缺少，' + onlyB.length + ' 个）：' + (onlyB.length ? onlyB.join('、') : '无')
        ].join('\n')
      }
    })

  /* 36. 词条键名规范检查 */
  add('localization-key-naming', 'text', '词条键名规范检查',
    '每行一个词条键（可含 # 注释行）；规范：点号分隔的分段，每段以小写字母开头、仅含小写字母/数字/下划线（如 home.title、menu.save_button），总长≤80，层级≤8；检查大写、空白、非法字符、点号位置、重复键名以及“某键同时是更深层键的前缀”冲突',
    'home.title\nHome.subtitle\nmenu..save\nhome\nhome.title\nmenu.save_button\nuser-profile.name\nerror.404', {
      '处理': s => {
        const text = requireText(s).replace(/\r\n?/g, '\n')
        const keys = []
        text.split('\n').forEach((raw, idx) => {
          const lineNo = idx + 1
          if (!raw.trim() || /^\s*#/.test(raw)) return
          keys.push({ key: raw.trim(), line: lineNo })
          if (keys.length > 5000) fail('键数量超过 5000，请分批检查')
        })
        if (!keys.length) fail('未解析到任何词条键：每行一个键，如 home.title')
        const keySet = new Set(keys.map(k => k.key))
        const firstSeen = new Map()
        const issues = []
        keys.forEach(item => {
          const key = item.key
          const reasons = []
          if (firstSeen.has(key)) reasons.push('重复键名（首次出现在第 ' + firstSeen.get(key) + ' 行）')
          else firstSeen.set(key, item.line)
          if (key.length > 80) reasons.push('键名超过 80 个字符')
          if (/[A-Z]/.test(key)) reasons.push('含大写字母，应改为小写')
          if (/\s/.test(key)) reasons.push('含空白字符，应删除或改为下划线')
          const bad = Array.from(key).find(ch => !/[A-Za-z0-9_.]/.test(ch) && !/\s/.test(ch))
          if (bad !== undefined) reasons.push('含非法字符“' + bad + '”（仅允许小写字母、数字、下划线和点）')
          if (key.startsWith('.') || key.endsWith('.') || key.indexOf('..') >= 0) reasons.push('点号位置错误（不能以点开头/结尾或出现连续点）')
          const segs = key.split('.')
          if (segs.length > 8) reasons.push('层级超过 8 级（当前 ' + segs.length + ' 级）')
          if (!/[A-Z]/.test(key) && bad === undefined && !key.startsWith('.') && !key.endsWith('.') && key.indexOf('..') < 0) {
            segs.forEach(seg => {
              if (seg && !/^[a-z][a-z0-9_]*$/.test(seg)) reasons.push('分段“' + seg + '”须以小写字母开头（仅含小写字母、数字、下划线）')
            })
          }
          // 前缀冲突：该键作为其他更深层键的前缀
          let prefixHit = null
          for (const other of keySet) { if (other !== key && other.startsWith(key + '.')) { prefixHit = other; break } }
          if (prefixHit) reasons.push('前缀冲突：同时作为更深层键“' + prefixHit + '”的前缀，资源展开时可能冲突')
          const uniq = Array.from(new Set(reasons))
          if (uniq.length) issues.push('第 ' + item.line + ' 行“' + key + '”：' + uniq.join('；'))
        })
        if (!issues.length) return '词条键名规范检查通过：共 ' + keys.length + ' 个键，命名合规、无重复、无前缀冲突。'
        return '词条键名检查发现 ' + issues.length + ' 个问题（共 ' + keys.length + ' 个键）：\n' + issues.map(x => '- ' + x).join('\n')
      }
    })

  /* 37. 语言标签解析规范化 */
  add('localization-locale-tag', 'text', '语言标签解析规范化',
    '输入一个 BCP 47 语言标签（language-script-region-variant，如 zh-hans-cn、sr-cyrl-rs、es-419、de-CH-1996）；校验各子标签格式与顺序并输出规范大小写写法（语言小写、文字首字母大写、地区大写、变体小写）及各组成部分；不支持 -u-/-x- 等扩展与私有子标签',
    'zh-hans-cn', {
      '处理': s => {
        const raw = requireText(s, '请输入语言标签').trim()
        if (raw.length > 100) fail('语言标签过长（上限 100 字符）')
        if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(raw)) fail('语言标签只能包含 ASCII 字母、数字和单个连字符（不能以连字符开头/结尾，也不能出现连续连字符）')
        const parts = raw.split('-')
        if (parts.some(p => p.length === 1)) fail('暂不支持扩展或私有子标签（如 -u-、-x-），也请不要使用单字符子标签')
        const langRaw = parts[0]
        if (!/^[A-Za-z]{2,3}$/.test(langRaw)) fail('语言子标签“' + langRaw + '”无效（须为 2–3 个字母，如 zh、en、yue）')
        if (parts.length > 8) fail('语言标签子标签数量过多（上限 8 段）')
        const lang = langRaw.toLowerCase()
        let idx = 1, script = null, region = null
        const variants = []
        if (idx < parts.length && /^[A-Za-z]{4}$/.test(parts[idx])) {
          script = parts[idx][0].toUpperCase() + parts[idx].slice(1).toLowerCase(); idx++
        }
        if (idx < parts.length && (/^[A-Za-z]{2}$/.test(parts[idx]) || /^\d{3}$/.test(parts[idx]))) {
          region = /^\d{3}$/.test(parts[idx]) ? parts[idx] : parts[idx].toUpperCase(); idx++
        }
        for (; idx < parts.length; idx++) {
          const p = parts[idx]
          if (/^[A-Za-z0-9]{5,8}$/.test(p) || /^\d[A-Za-z0-9]{3}$/.test(p)) {
            const v = p.toLowerCase()
            if (variants.indexOf(v) >= 0) fail('变体子标签“' + p + '”重复出现')
            variants.push(v)
            if (variants.length > 5) fail('变体子标签超过 5 个，语言标签可能无效')
          } else if (/^[A-Za-z0-9]{2,4}$/.test(p)) {
            fail('子标签“' + p + '”无效：既不是 4 位文字、2–3 位地区，也不是 5–8 位变体（本工具不支持扩展与私有子标签）')
          } else fail('子标签“' + p + '”无效（子标签只能包含 ASCII 字母和数字，长度为 2–8）')
        }
        const canonical = [lang, script, region].filter(Boolean).concat(variants).join('-')
        return [
          '输入语言标签：' + raw,
          '规范写法：' + canonical,
          '语言（language）：' + lang,
          '文字（script）：' + (script || '无'),
          '地区（region）：' + (region || '无'),
          '变体（variant）：' + (variants.length ? variants.join('-') : '无')
        ].join('\n')
      }
    })

  /* 38. 数字格式本地化 */
  const NUMBER_LOCALES = {
    'en-US': { g: ',', d: '.' }, 'en-GB': { g: ',', d: '.' }, 'zh-CN': { g: ',', d: '.' }, 'ja-JP': { g: ',', d: '.' }, 'ko-KR': { g: ',', d: '.' },
    'de-DE': { g: '.', d: ',' }, 'es-ES': { g: '.', d: ',' }, 'it-IT': { g: '.', d: ',' }, 'pt-BR': { g: '.', d: ',' }, 'nl-NL': { g: '.', d: ',' }, 'tr-TR': { g: '.', d: ',' },
    'fr-FR': { g: ' ', d: ',' }, 'ru-RU': { g: ' ', d: ',' }, 'pl-PL': { g: ' ', d: ',' }, 'sv-SE': { g: ' ', d: ',' }
  }
  function lookupLocale(map, raw, label) {
    const t = raw.trim().toLowerCase()
    if (!t) fail(label + '语言区域代码不能为空')
    for (const k of Object.keys(map)) if (k.toLowerCase() === t) return k
    fail('不支持的语言区域“' + raw.trim() + '”（支持：' + Object.keys(map).join('、') + '）')
  }
  add('localization-number-format', 'text', '数字格式本地化',
    '输入恰好两行：第一行语言区域代码（支持 en-US、en-GB、zh-CN、ja-JP、ko-KR、de-DE、es-ES、it-IT、pt-BR、nl-NL、tr-TR、fr-FR、ru-RU、pl-PL、sv-SE），第二行不带千分位的中性数字（如 -1234567.89，最多 15 位整数、6 位小数）；输出该区域的小数点、千分位与分组后的本地化数字（fr/ru/pl/sv 分组符为普通空格）',
    'de-DE\n1234567.89', {
      '处理': s => {
        const [locRaw, numRaw] = twoLines(s, { msg: '需要恰好两行输入：第一行语言区域代码（如 de-DE），第二行不带千分位的中性数字' })
        const locale = lookupLocale(NUMBER_LOCALES, locRaw, '第一行')
        const cfg = NUMBER_LOCALES[locale]
        if (numRaw.indexOf(',') >= 0) fail('数字格式错误：请使用不带千分位的中性格式（如 1234567.89），不要使用逗号作为千分位或小数点')
        if (!/^-?\d{1,15}(?:\.\d{1,6})?$/.test(numRaw)) fail('数字格式错误：请输入不带千分位的中性数字（如 1234567.89，最多 15 位整数、6 位小数）')
        const neg = numRaw[0] === '-'
        const body = neg ? numRaw.slice(1) : numRaw
        const dot = body.indexOf('.')
        let intPart = dot >= 0 ? body.slice(0, dot) : body
        const frac = dot >= 0 ? body.slice(dot + 1) : null
        intPart = intPart.replace(/^0+(?=\d)/, '')
        const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, cfg.g)
        const formatted = (neg ? '-' : '') + grouped + (frac !== null ? cfg.d + frac : '')
        return '语言区域：' + locale + '\n中性数字：' + numRaw + '\n本地化格式：' + formatted + '\n（千分位分隔符：' + (cfg.g === ' ' ? '空格' : '“' + cfg.g + '”') + '；小数点：' + cfg.d + '）'
      }
    })

  /* 39. 列表连接符本地化 */
  add('localization-list-format', 'text', '列表连接符本地化',
    '输入恰好两行：第一行语言代码（en、zh、ja、ko、de、fr、es、ru），第二行列表项（用逗号 , 或 ， 分隔，1–30 项，不能有空项）；按语言习惯用顿号/逗号与末项连接词拼接，如 en 的 “A, B, and C”、zh 的 “A、B 和 C”、ja 的 “A、B、C”',
    'en\n首页,设置,帮助', {
      '处理': s => {
        const [locRaw, itemRaw] = twoLines(s, { msg: '需要恰好两行输入：第一行语言代码（en、zh、ja、ko、de、fr、es、ru），第二行列表项（逗号分隔）' })
        const locale = locRaw.trim().toLowerCase()
        const supported = ['en', 'zh', 'ja', 'ko', 'de', 'fr', 'es', 'ru']
        if (supported.indexOf(locale) < 0) fail('不支持的语言代码“' + locRaw.trim() + '”（支持：' + supported.join('、') + '）')
        const items = itemRaw.split(/[,，]/).map(x => x.trim())
        if (items.length > 30) fail('列表项数超过 30 项，请缩短列表')
        if (items.some(x => !x)) { const idx = items.findIndex(x => !x); fail('列表第 ' + (idx + 1) + ' 项为空（请检查是否有多余的逗号）') }
        let out
        if (items.length === 1) out = items[0]
        else {
          const last = items[items.length - 1], head = items.slice(0, -1).join(', ')
          if (locale === 'en') out = items.length === 2 ? items[0] + ' and ' + last : head + ', and ' + last
          else if (locale === 'zh') out = items.length === 2 ? items[0] + '和' + last : items.slice(0, -1).join('、') + '和' + last
          else if (locale === 'ja') out = items.join('、')
          else if (locale === 'ko') out = items.join(', ')
          else if (locale === 'de') out = items.length === 2 ? items[0] + ' und ' + last : head + ' und ' + last
          else if (locale === 'fr') out = items.length === 2 ? items[0] + ' et ' + last : head + ' et ' + last
          else if (locale === 'es') out = items.length === 2 ? items[0] + ' y ' + last : head + ' y ' + last
          else out = items.length === 2 ? items[0] + ' и ' + last : head + ' и ' + last
        }
        return '语言：' + locale + '\n列表项数：' + items.length + '\n本地化列表：' + out
      }
    })

  /* 40. 日期格式本地化 */
  function pad2(n) { return (n < 10 ? '0' : '') + n }
  function daysInMonth(y, m) {
    if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
    return [4, 6, 9, 11].indexOf(m) >= 0 ? 30 : 31
  }
  const DATE_LOCALES = {
    'en-US': d => pad2(d.m) + '/' + pad2(d.d) + '/' + d.y,
    'en-GB': d => pad2(d.d) + '/' + pad2(d.m) + '/' + d.y,
    'de-DE': d => pad2(d.d) + '.' + pad2(d.m) + '.' + d.y,
    'fr-FR': d => pad2(d.d) + '/' + pad2(d.m) + '/' + d.y,
    'es-ES': d => pad2(d.d) + '/' + pad2(d.m) + '/' + d.y,
    'it-IT': d => pad2(d.d) + '/' + pad2(d.m) + '/' + d.y,
    'pt-BR': d => pad2(d.d) + '/' + pad2(d.m) + '/' + d.y,
    'ru-RU': d => pad2(d.d) + '.' + pad2(d.m) + '.' + d.y,
    'pl-PL': d => pad2(d.d) + '.' + pad2(d.m) + '.' + d.y,
    'nl-NL': d => pad2(d.d) + '-' + pad2(d.m) + '-' + d.y,
    'sv-SE': d => d.y + '-' + pad2(d.m) + '-' + pad2(d.d),
    'zh-CN': d => d.y + '年' + d.m + '月' + d.d + '日',
    'ja-JP': d => d.y + '年' + d.m + '月' + d.d + '日',
    'ko-KR': d => d.y + '년 ' + d.m + '월 ' + d.d + '일'
  }
  add('localization-date-format', 'text', '日期格式本地化',
    '输入恰好两行：第一行语言区域代码（支持 en-US、en-GB、de-DE、fr-FR、es-ES、it-IT、pt-BR、ru-RU、pl-PL、nl-NL、sv-SE、zh-CN、ja-JP、ko-KR），第二行 ISO 日期 YYYY-MM-DD（如 2026-03-05，须为真实公历日期）；按区域习惯输出本地化日期写法',
    'de-DE\n2026-03-05', {
      '处理': s => {
        const [locRaw, dateRaw] = twoLines(s, { msg: '需要恰好两行输入：第一行语言区域代码（如 de-DE），第二行 ISO 日期 YYYY-MM-DD' })
        const locale = lookupLocale(DATE_LOCALES, locRaw, '第一行')
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateRaw)
        if (!m) fail('日期格式错误：请使用 YYYY-MM-DD（如 2026-03-05），实际为“' + dateRaw + '”')
        const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
        if (y < 1000) fail('日期无效：年份必须在 1000 到 9999 之间')
        if (mo < 1 || mo > 12) fail('日期无效：月份必须在 1 到 12 之间，实际为 ' + mo)
        if (d < 1 || d > daysInMonth(y, mo)) fail('日期无效：' + y + ' 年 ' + mo + ' 月没有 ' + d + ' 日')
        const formatted = DATE_LOCALES[locale]({ y, m: mo, d })
        return '语言区域：' + locale + '\nISO 日期：' + dateRaw + '\n本地化日期：' + formatted
      }
    })

  /* ================= Node 自测 ================= */

  function selfTest() {
    const errors = []
    let passed = 0
    const byId = new Map(), names = new Set()
    if (local.length !== 40) errors.push('应注册 40 个工具，实际 ' + local.length + ' 个')
    local.forEach(t => {
      if (!/^localization-[a-z0-9-]+$/.test(t.id)) errors.push('工具 id 不符合 localization-xxx 规范：' + t.id)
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

    function call(id, input) {
      const t = byId.get(id)
      if (!t) { errors.push('未注册工具：' + id); return null }
      return t.actions['处理'](input)
    }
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
    const exc = (s) => out => Array.isArray(s) ? s.every(x => !out.includes(x)) : !out.includes(s)

    /* 1. .properties 解析 */
    check('localization-properties-parse', byId.get('localization-properties-parse').sample,
      'app.title\t设备管理\napp.greeting\t你好，{name}！\\n欢迎使用\napp.cont\t第一行第二行\napp.unicode\t中文', '.properties 样例')
    check('localization-properties-parse', 'app\\ name = hello\\ world\n# 注释\n! 注释2\nurl: https\\://example.com\nkey value', inc(['app name\thello world', 'url\thttps://example.com', 'key\tvalue']), '转义键、冒号分隔、空格分隔')
    throws('localization-properties-parse', 'a=1\na=2', /词条键“a”重复/, '重复键')
    throws('localization-properties-parse', 'a=\\u12', /4 位十六进制/, '非法 Unicode 转义')
    throws('localization-properties-parse', 'a=\\q', /无效的转义序列/, '未知转义')
    throws('localization-properties-parse', '# 只有注释\n\n', /未解析到任何词条/, '无词条')
    throws('localization-properties-parse', '', /不能为空/)

    /* 2. TSV 转 .properties */
    check('localization-properties-build', byId.get('localization-properties-build').sample, inc([
      'app.title=\\u8bbe\\u5907\\u7ba1\\u7406', 'app.greeting=\\u4f60\\u597d\\uff0c{name}\\uff01\\n\\u6b22\\u8fce\\u4f7f\\u7528', 'app.note=\\u4ef7\\u683c\\uff1a50% \\u6298\\u6263'
    ]), '编码为 ASCII')
    check('localization-properties-build', 'app.name=Device Manager\napp.count\t3', inc(['app.name=Device Manager', 'app.count=3']), 'ASCII 原样与等号写法')
    check('localization-properties-build', 'a\tC:\\\\temp\\n下一行', inc(['a=C:\\\\temp\\n\\u4e0b\\u4e00\\u884c']), '反斜杠与换行转义')
    check('localization-properties-build', 'a\t  hello  ', 'a=hello', '值首尾空白去除')
    throws('localization-properties-build', 'a=1\na=2', /键名“a”重复/, '重复键')
    throws('localization-properties-build', 'app title=1', /键名.*无效/, '非法键名')
    throws('localization-properties-build', '没有分隔符', /格式错误/, '缺分隔符')
    throws('localization-properties-build', 'a\tbad\\q', /无效的转义序列/, '非法转义')
    throws('localization-properties-build', '', /不能为空/)

    /* 3. TSV 转 PO */
    check('localization-tsv-to-po', 'app.title\t设备管理\napp.greeting\t你好，"{name}"！\\n欢迎使用\napp.empty\t', inc([
      'msgid "app.title"\nmsgstr "设备管理"', 'msgid "app.greeting"\nmsgstr "你好，\\"{name}\\"！\\n欢迎使用"', 'msgid "app.empty"\nmsgstr ""'
    ]), '转义与空译文')
    throws('localization-tsv-to-po', 'a\t甲\na\t乙', /msgid“a”重复/, '重复 msgid')
    throws('localization-tsv-to-po', '没有制表符', /格式错误/, '缺 Tab')
    throws('localization-tsv-to-po', '\t只有译文', /msgid 不能为空/, '空 msgid')
    throws('localization-tsv-to-po', 'a\tbad\\q', /无效的转义序列/, '非法转义')
    throws('localization-tsv-to-po', '', /不能为空/)

    /* 4. PO 转 TSV */
    check('localization-po-to-tsv', byId.get('localization-po-to-tsv').sample,
      'app.title\t设备管理\napp.greeting\t你好，"{name}"！\\n欢迎使用', 'PO 样例')
    check('localization-po-to-tsv', 'msgid "a"\nmsgstr "一"\nmsgid "b"\nmsgstr ""', 'a\t一\nb\t', '空 msgstr 保留')
    throws('localization-po-to-tsv', 'msgid "a"\nmsgstr "一"\nmsgid "a"\nmsgstr "二"', /msgid“a”重复/, '重复 msgid')
    throws('localization-po-to-tsv', 'msgid "a"', /缺少 msgstr/, '缺 msgstr')
    throws('localization-po-to-tsv', 'msgctxt "ctx"\nmsgid "a"\nmsgstr "一"', /不支持 msgctxt/, 'msgctxt')
    throws('localization-po-to-tsv', 'hello world', /无法识别的 PO 语法/, '非法语法')
    throws('localization-po-to-tsv', 'msgid "a"\nmsgstr "\\x"', /无效的 PO 转义/, '非法转义')
    throws('localization-po-to-tsv', '', /不能为空/)

    /* 5. JSON 扁平化 */
    check('localization-json-flatten', byId.get('localization-json-flatten').sample,
      'app.title\t设备管理\napp.version\t2\nmenu[0]\t首页\nmenu[1]\t设置\nenabled\ttrue', '嵌套对象与数组')
    check('localization-json-flatten', '{"a":{"b":"x\\ny"}}', 'a.b\tx\\ny', '值内换行转义')
    throws('localization-json-flatten', '[1,2]', /顶层必须是对象/, '数组顶层')
    throws('localization-json-flatten', '{bad}', /JSON 词条解析失败/, '非法 JSON')
    throws('localization-json-flatten', '{"a":null}', /值为 null/, 'null 叶子')
    throws('localization-json-flatten', '{"a":{}}', /空对象/, '空对象')
    throws('localization-json-flatten', '{"a.b":"x"}', /含有 \. \[ \]/, '键含点号')
    throws('localization-json-flatten', '', /不能为空/)

    /* 6. 扁平词条还原 JSON */
    check('localization-json-unflatten', byId.get('localization-json-unflatten').sample, out => {
      const obj = JSON.parse(out)
      const a = obj.app, m = obj.menu
      return a.title === '设备管理' && a.version === '2' && Array.isArray(m) && m[0] === '首页' && m[1] === '设置' && obj.enabled === 'true' && out.includes('  "app": {')
    }, '还原结构')
    check('localization-json-unflatten', 'a.b[0].c=值\\n二\na.b[1].c\t值三', out => {
      const obj = JSON.parse(out)
      return obj.a.b.length === 2 && obj.a.b[0].c === '值\n二' && obj.a.b[1].c === '值三'
    }, '多层数组与转义')
    check('localization-json-unflatten', 'a.b[0]\tx\na.b[1].c\ty\\nz\na.b[1].d\t3\na.flag\tfalse', out => {
      const obj = JSON.parse(out)
      return Array.isArray(obj.a.b) && obj.a.b[0] === 'x' && obj.a.b[1].c === 'y\nz' && obj.a.b[1].d === '3' && obj.a.flag === 'false'
    }, '数组内混合标量与对象')
    check('localization-json-unflatten', call('localization-json-flatten', '{"a":{"b":["x",{"c":"y\\nz","d":3}],"flag":false},"e":1}'), out => {
      const obj = JSON.parse(out)
      return obj.a.b[0] === 'x' && obj.a.b[1].c === 'y\nz' && obj.a.b[1].d === '3' && obj.a.flag === 'false' && obj.e === '1'
    }, '与扁平化往返一致')
    throws('localization-json-unflatten', 'a[0]\t甲\na[0]\t乙', /重复或与已有词条冲突/, '数组元素重复')
    throws('localization-json-unflatten', 'a[0]\t甲\na[0].b\t乙', /数组元素 \[0\] 已是词条/, '标量数组元素不能再展开')
    throws('localization-json-unflatten', 'a[0].b\t甲\na[0].b\t乙', /重复或与已有词条冲突/, '数组内对象路径重复')
    throws('localization-json-unflatten', 'menu[1]\t设置\nmenu[0]\t首页', /不连续/, '数组下标跳号')
    throws('localization-json-unflatten', 'a\t1\na.b\t2', /既是词条又是父级/, '路径冲突')
    throws('localization-json-unflatten', 'a\t1\na\t2', /重复或与已有词条冲突/, '重复路径')
    throws('localization-json-unflatten', 'a..b\t1', /格式错误/, '非法路径')
    throws('localization-json-unflatten', '__proto__.polluted\t1', /保留键名“__proto__”/, '原型污染键名')
    throws('localization-json-unflatten', 'a.constructor.prototype.x\t1', /保留键名“constructor”/, 'constructor 键名')
    throws('localization-json-unflatten', 'a\tbad\\q', /无效的转义序列/, '非法转义')
    throws('localization-json-unflatten', '', /不能为空/)

    /* 7. iOS .strings 解析 */
    check('localization-strings-parse', byId.get('localization-strings-parse').sample,
      'home.title\t首页\nhome.greeting\t你好，"{name}"！\\n欢迎回来\nhome.ok\t确定', '.strings 样例')
    check('localization-strings-parse', '"a" = "\\U4E2D\\U6587";', 'a\t中文', 'Unicode 转义')
    throws('localization-strings-parse', '"a" = "b"', /缺少分号/, '缺分号')
    throws('localization-strings-parse', '"a" = "b;', /缺少右双引号/, '字符串未闭合')
    throws('localization-strings-parse', '"a" = "1";\n"a" = "2";', /词条键“a”重复/, '重复键')
    throws('localization-strings-parse', '"a" = "\\U12";', /Unicode 转义/, '非法 Unicode 转义')
    throws('localization-strings-parse', '/* 未闭合', /块注释 \/\* 未闭合/, '块注释未闭合')
    throws('localization-strings-parse', '/* 只有注释 */', /未解析到任何词条/, '无词条')
    throws('localization-strings-parse', '', /不能为空/)

    /* 8. Android strings.xml 解析 */
    check('localization-android-parse', byId.get('localization-android-parse').sample, inc([
      'app_name\t设备管理', 'welcome\t你好，%1$s！\\n共 %2$d 项 & 更多', 'items[one]\t%d 项', 'items[other]\t%d 项'
    ]), 'string 与 plurals')
    check('localization-android-parse', '<string name="q">It\\\'s \\"OK\\"</string>', 'q\tIt\'s "OK"', 'Android 引号转义')
    check('localization-android-parse', '<string name="q">"  padded  "</string>', 'q\t  padded  ', '外层双引号保留空白')
    throws('localization-android-parse', '<string name="a">1</string><string name="b">2', /未闭合或自闭合的 <string>\/<plurals> 标签/, '未闭合 string')
    throws('localization-android-parse', '<string name="a"/>', /未闭合或自闭合的 <string>\/<plurals> 标签/, '自闭合 string')
    throws('localization-android-parse', '<string>缺少名称</string>', /缺少 name 属性/, '缺 name')
    throws('localization-android-parse', '<string name="a">1</string><string name="a">2</string>', /词条“a”重复/, '重复 name')
    throws('localization-android-parse', '<plurals name="x"><item quantity="lots">1</item></plurals>', /quantity“lots”无效/, '非法 quantity')
    throws('localization-android-parse', '<plurals name="x"><item>1</item></plurals>', /缺少 quantity 属性/, '缺 quantity')
    throws('localization-android-parse', '<string name="a">A&nbsp;B</string>', /不支持的 XML 实体/, '未知实体')
    throws('localization-android-parse', '<string name="a">bad\\q</string>', /无效的 Android 转义/, '非法转义')
    throws('localization-android-parse', '<resources/>', /未解析到/, '无词条')
    throws('localization-android-parse', '', /不能为空/)

    /* 9. TMX 提取 */
    check('localization-tmx-parse', byId.get('localization-tmx-parse').sample, 'Hello & welcome\t你好，欢迎\nSave\t保存', 'TMX 样例')
    check('localization-tmx-parse', '<tu><tuv xml:lang="en"><seg>Use <bpt i="1">&lt;b&gt;</bpt>bold</seg></tuv><tuv xml:lang="zh"><seg>使用粗体</seg></tuv><tuv xml:lang="fr"><seg>Ignoré</seg></tuv></tu>', 'Use <b>bold\t使用粗体', '内联标签去除与取前两个 tuv')
    throws('localization-tmx-parse', '<tu><tuv><seg>A</seg></tuv></tu>', /至少两个 <tuv>/, '缺少语言单元')
    throws('localization-tmx-parse', '<tu><tuv><seg>A</seg></tuv><tuv></tuv></tu>', /<tuv> 应恰好包含 1 个完整的 <seg>/, '缺 seg')
    throws('localization-tmx-parse', '<tu><tuv><seg>A</seg></tuv><tuv><seg>B</seg></tuv>', /未闭合或自闭合的 <tu>/, '未闭合 tu')
    throws('localization-tmx-parse', '<tu><tuv><seg>A&nbsp;B</seg></tuv><tuv><seg>甲</seg></tuv></tu>', /不支持的 XML 实体/, '未知实体')
    throws('localization-tmx-parse', '<tu><tuv><seg> </seg></tuv><tuv><seg>甲</seg></tuv></tu>', /源文段.*为空/, '空源文')
    throws('localization-tmx-parse', '<tmx/>', /未找到 <tu>/, '无 tu')
    throws('localization-tmx-parse', '', /不能为空/)

    /* 10. XLIFF 提取 */
    check('localization-xliff-parse', byId.get('localization-xliff-parse').sample,
      'home.title\tHome\t首页\nhome.greeting\tHello, {name}!\t你好，{name}！', 'XLIFF 样例')
    check('localization-xliff-parse', '<trans-unit id="a"><source>A &amp; B</source><target>甲 &amp; 乙</target></trans-unit>', 'a\tA & B\t甲 & 乙', '实体还原')
    throws('localization-xliff-parse', '<trans-unit id="a"><source>A</source></trans-unit>', /缺少 <target>/, '缺 target')
    throws('localization-xliff-parse', '<trans-unit id="a"><source>A</source><target>  </target></trans-unit>', /<target> 为空/, '空 target')
    throws('localization-xliff-parse', '<trans-unit><source>A</source><target>甲</target></trans-unit>', /缺少 id 属性/, '缺 id')
    throws('localization-xliff-parse', '<trans-unit id="a"><source>A</source><target>甲</target></trans-unit><trans-unit id="a"><source>B</source><target>乙</target></trans-unit>', /id“a”重复/, '重复 id')
    throws('localization-xliff-parse', '<trans-unit id="a"><source>A</source><target>甲</target>', /未闭合或自闭合/, '未闭合')
    throws('localization-xliff-parse', '<xliff/>', /未找到 <trans-unit>/, '无单元')
    throws('localization-xliff-parse', '', /不能为空/)

    /* 11. 占位符清单 */
    check('localization-placeholder-inventory', byId.get('localization-placeholder-inventory').sample, inc([
      '占位符清单（共 6 个）', '{name}｜ICU 命名参数', '%d｜printf 格式符', '${user}｜模板变量', '{{ title }}｜Mustache 变量', '%1$s｜printf 位置格式符', '{0}｜ICU 位置参数'
    ]), '多风格清单')
    check('localization-placeholder-inventory', byId.get('localization-placeholder-inventory').sample, exc(['%%']), '字面 %% 不计入')
    check('localization-placeholder-inventory', '普通文本，没有变量，50% 折扣。', inc(['未发现占位符']), '无占位符')
    throws('localization-placeholder-inventory', '', /不能为空/)

    /* 12. 占位符一致性 */
    check('localization-placeholder-parity', byId.get('localization-placeholder-parity').sample, inc([
      '占位符不一致', '译文缺少：{count}（原文 1 次，译文 0 次）', '译文多出：{total}（原文 0 次，译文 1 次）'
    ]), '缺失与多出')
    check('localization-placeholder-parity', '{name} 有 %d 项\n共 %d 项，来自 {name}', inc(['占位符一致：共 2 个（{name}、%d）']), '顺序不同但一致')
    check('localization-placeholder-parity', '纯文本\n纯文本译文', inc(['均未使用占位符']), '均无占位符')
    check('localization-placeholder-parity', '{a} 与 {a}\n只有 {a}', inc(['译文缺少：{a}（原文 2 次，译文 1 次）']), '次数不一致')
    check('localization-placeholder-parity', '%(user)s 欢迎\n欢迎 %(user)s', inc(['占位符一致：共 1 个（%(user)s）']), '命名格式符')
    check('localization-placeholder-parity', '完成 100%%\n完成 100%%', inc(['占位符一致：原文与译文均未使用占位符。']), '字面 %% 不计入占位符')
    throws('localization-placeholder-parity', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-placeholder-parity', '原文\n   ', /第二行（译文）不能为空/, '译文为空')
    throws('localization-placeholder-parity', '第一行\n第二行\n第三行', /恰好两行/, '三行')
    throws('localization-placeholder-parity', '', /不能为空/)

    /* 13. printf 类型一致性 */
    check('localization-placeholder-types', byId.get('localization-placeholder-types').sample, inc([
      'printf 格式符类型校验失败（共 1 处）', '第 1 个格式符类型不一致：原文 %d，译文 %s（应为转换类型 d）'
    ]), '类型不一致')
    check('localization-placeholder-types', '共 %d 项，大小 %.2f MB\n大小 %.2f MB，共 %d 项', inc(['printf 格式符类型校验失败（共 2 处）', '第 1 个格式符类型不一致：原文 %d，译文 %.2f（应为转换类型 d）', '第 2 个格式符类型不一致：原文 %.2f，译文 %d（应为转换类型 f）']), '普通格式符不允许跨类型换序')
    check('localization-placeholder-types', '%d 项，%.2f MB\n%d 项，%.2f MB', inc(['printf 格式符类型一致：共 2 个', '按出现顺序逐一对应']), '普通格式符顺序一致通过')
    check('localization-placeholder-types', '%02d 项\n%d 项', inc(['printf 格式符类型一致：共 1 个', '按出现顺序逐一对应']), '宽度不同允许')
    check('localization-placeholder-types', '%1$s 有 %2$d 条\n共 %2$d 条，来自 %1$s', inc(['printf 格式符类型一致：共 2 个', '按位置编号逐一对应']), '位置编号重排通过')
    check('localization-placeholder-types', '%(user)s 有 %(count)d 条\n%(count)d 条属于 %(user)s', inc(['printf 格式符类型一致：共 2 个', '按命名参数逐一对应']), '命名参数重排通过')
    check('localization-placeholder-types', '%d 项，共 %.1f 元\n%d 项', inc(['译文缺少第 2 个格式符（原文 %.1f，转换类型 f）']), '缺少格式符')
    check('localization-placeholder-types', '%d 项\n共 项', inc(['printf 参数写法不一致：原文使用普通顺序格式符（如 %s），译文使用无格式符']), '译文完全没有格式符')
    check('localization-placeholder-types', '纯文本\n多出 %s', inc(['译文多出 printf 格式符：%s（原文未使用 printf 格式符）']), '原文无格式符')
    check('localization-placeholder-types', '%1$s 项\n%s 项', inc(['printf 参数写法不一致：原文使用位置编号（如 %1$s），译文使用普通顺序格式符（如 %s）']), '写法不一致')
    check('localization-placeholder-types', '%ld 项\n%d 项', inc(['第 1 个格式符类型不一致：原文 %ld，译文 %d（应为转换类型 ld）']), '长度修饰符不同')
    check('localization-placeholder-types', '%1$s 与 %1$d\n%1$s 与 %1$d', inc(['原文第 1 个参数重复出现但类型不一致']), '原文同位置不同类型')
    check('localization-placeholder-types', '纯文本\n纯文本译文', inc(['原文与译文均未使用 printf 格式符']), '均无格式符')
    throws('localization-placeholder-types', '%d 项\n完成 100%', /译文第 7 个字符处的“%”不是合法格式符/, '译文非法 %')
    throws('localization-placeholder-types', '%1$s 与 %s\n%s', /混用了多种 printf 参数写法/, '原文混用写法')
    throws('localization-placeholder-types', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-placeholder-types', '', /不能为空/)

    /* 14. 占位符顺序 */
    check('localization-placeholder-order', byId.get('localization-placeholder-order').sample, inc([
      '占位符顺序与原文不同（集合相同，共 3 个）', '原文顺序：{name} → {date} → {count}', '译文顺序：{date} → {name} → {count}', '位置编号'
    ]), '语序调整')
    check('localization-placeholder-order', '{name} 于 {date} 修改了 %d 个文件\n%d 个文件由 {name} 于 {date} 修改', inc(['占位符顺序与原文不同（集合相同，共 3 个）', '原文顺序：{name} → {date} → %d', '译文顺序：%d → {name} → {date}']), '三占位符轮换')
    check('localization-placeholder-order', '{name} 在 {date} 修改\n{name} 于 {date} 更新', inc(['占位符顺序一致：共 2 个（{name} → {date}）']), '顺序一致')
    check('localization-placeholder-order', '无占位符\n无占位符译文', inc(['均未使用占位符']), '无占位符')
    check('localization-placeholder-order', '{name} 和 {count}\n{name} 和 {total}', inc(['占位符集合不一致', '译文缺少：{count}', '译文多出：{total}']), '集合不一致')
    check('localization-placeholder-order', '{a}{a}{b}\n{a}{b}{a}', inc(['占位符顺序与原文不同（集合相同，共 3 个）', '原文顺序：{a} → {a} → {b}']), '重复占位符顺序')
    throws('localization-placeholder-order', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-placeholder-order', '原文\n', /恰好两行|不能为空/, '缺译文')
    throws('localization-placeholder-order', '', /不能为空/)

    /* 15. 编号占位符连续性 */
    check('localization-positional-gap', byId.get('localization-positional-gap').sample, inc([
      '编号占位符存在跳号', 'ICU 位置占位符缺少编号：{1}（已出现 {0}、{2}，最大编号 2）', 'printf 位置占位符 %1$–%2$ 连续完整（共 2 个不同编号）'
    ]), 'ICU 跳号')
    check('localization-positional-gap', '{0} 和 {1} 与 %1$s 和 %2$d', inc(['编号占位符连续完整：ICU 位置占位符 {0}–{1} 连续完整（共 2 个不同编号）；printf 位置占位符 %1$–%2$ 连续完整（共 2 个不同编号）。']), '两类均连续')
    check('localization-positional-gap', '%1$s 和 %3$d', inc(['printf 位置占位符缺少编号：%2$（已出现 %1$、%3$，最大编号 3）']), 'printf 跳号')
    check('localization-positional-gap', '{1} 和 {2}', inc(['ICU 位置占位符缺少编号：{0}']), '未从 0 开始')
    check('localization-positional-gap', '{0} {0} {1} 和 %2$d %1$s', inc(['编号占位符连续完整']), '重复使用不报错')
    throws('localization-positional-gap', '你好 {name}，共 %s 项', /未发现位置编号占位符/, '无位置占位符')
    throws('localization-positional-gap', '', /不能为空/)

    /* 16. 命名占位符转位置编号 */
    check('localization-icu-to-positional', byId.get('localization-icu-to-positional').sample, inc([
      '转换结果：\n你好，{0}！你有 {1} 条来自 {0} 的消息，请查收。', '映射：{0}=name，{1}=count'
    ]), '重复名称复用编号')
    check('localization-icu-to-positional', '字面 {{name}} 与 {{x}} 和 {user}', inc(['转换结果：\n字面 {{name}} 与 {{x}} 和 {0}', '映射：{0}=user']), '转义花括号保留')
    throws('localization-icu-to-positional', '{0} 和 {name}', /已包含位置占位符“\{0\}”/, '已有位置占位符')
    throws('localization-icu-to-positional', '{count, plural, one {1} other {2}}', /复杂 ICU 占位符/, '复杂 ICU')
    throws('localization-icu-to-positional', '你好 {name', /没有匹配的“\}”/, '未闭合花括号')
    throws('localization-icu-to-positional', '你好 }', /多余的“\}”/, '多余右花括号')
    throws('localization-icu-to-positional', '{{name}}', /未发现需要转换的命名占位符/, '仅字面量')
    throws('localization-icu-to-positional', '你好 {1abc}', /不是有效的命名占位符/, '非法名称')
    throws('localization-icu-to-positional', '你好 {}', /空的占位符/, '空占位符')
    throws('localization-icu-to-positional', '你好 ${user} 和 {name}', /模板占位符“\$\{\.\.\.\}”/, '含模板占位符')
    throws('localization-icu-to-positional', '', /不能为空/)

    /* 17. ICU 消息结构 */
    check('localization-icu-syntax', byId.get('localization-icu-syntax').sample, inc([
      'ICU 消息结构正确：共 3 个参数引用', '1. {name}：简单替换', '2. {count}：plural（分支：one、other）', '3. {city}：select（分支：Beijing、other）'
    ]), '含 plural 与 select')
    check('localization-icu-syntax', '共 {n, number, ::currency/USD} 元，日期 {d, date, short}', inc(['number（样式：::currency/USD）', 'date（样式：short）', '共 2 个参数引用']), '样式参数')
    check('localization-icu-syntax', "'{' 和 '}' 都是字面量，参数 {x}", inc(['ICU 消息结构正确：共 1 个参数引用', '1. {x}：简单替换']), '单引号字面量')
    check('localization-icu-syntax', '{count, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}', inc(['selectordinal（分支：one、two、few、other）']), 'selectordinal 结构')
    check('localization-icu-syntax', '{count, plural, one {# 项}}', inc(['ICU 消息结构检查未通过（共 1 处问题）', '参数“count”的 plural 必须包含 other 分支']), '缺少 other 报告')
    check('localization-icu-syntax', '{count, plural, foo {# 项} other {# 项}}', inc(['分支选择器“foo”无效']), '未知类别报告')
    check('localization-icu-syntax', '{g, select, male {他}}', inc(['参数“g”的 select 必须包含 other 分支']), 'select 缺 other')
    throws('localization-icu-syntax', '{n, foo}', /不支持的 ICU 参数类型“foo”/, '未知类型')
    throws('localization-icu-syntax', '你好 }', /多余的“\}”/, '多余右花括号')
    throws('localization-icu-syntax', '{name', /“\{”没有匹配的“\}”/, '未闭合')
    throws('localization-icu-syntax', '{1name}', /后应为“\}”或“,”/, '非法参数名')
    throws('localization-icu-syntax', '{n, plural, one {a} one {b} other {c}}', /选择器“one”重复/, '重复选择器')
    throws('localization-icu-syntax', "'{abc}", /单引号未闭合/, '单引号未闭合')
    throws('localization-icu-syntax', '纯文本没有参数', /未发现 ICU 参数占位符/, '无参数')
    throws('localization-icu-syntax', '', /不能为空/)

    /* 18. ICU 复数分类 */
    check('localization-icu-plural', byId.get('localization-icu-plural').sample, inc([
      'ICU 复数分类不符合语言“zh”的复数规则（必需类别：other）', '第 1 个 plural 块 {count}：多出类别 one（zh 不使用该类别）'
    ]), 'zh 多出 one')
    check('localization-icu-plural', 'en\n{count, plural, one {# item} other {# items}}', inc([
      '复数分类完整（en）', '必需类别 one、other 均已提供', '- {count}：one、other'
    ]), 'en 通过')
    check('localization-icu-plural', 'ru\n{count, plural, =0 {нет} one {# файл} few {# файла} many {# файлов} other {# файла}}', inc([
      '复数分类完整（ru）', '必需类别 one、few、many、other 均已提供', '另含精确匹配 =0'
    ]), 'ru 通过（含 =0）')
    check('localization-icu-plural', 'ru\n{count, plural, one {# файл} other {# файла}}', inc(['缺少必需类别 few、many']), 'ru 缺类别')
    check('localization-icu-plural', 'en\n{count, plural, one {a} foo {b} other {c}}', inc(['未知类别 foo（允许：=数字 或 zero/one/two/few/many/other）']), '未知类别')
    check('localization-icu-plural', 'en\n{a, plural, one {x} other {y}} 和 {b, plural, one {m} many {n} other {k}}', inc(['第 2 个 plural 块 {b}：多出类别 many（en 不使用该类别）']), '第二个块出错')
    throws('localization-icu-plural', 'en\nHello {name}', /未找到 ICU plural 块/, '无 plural 块')
    throws('localization-icu-plural', 'en\n{count, selectordinal, one {#st} other {#th}}', /仅检查 plural 块/, 'selectordinal')
    throws('localization-icu-plural', 'xx\n{count, plural, other {#}}', /不支持的语言代码/, '未知语言')
    throws('localization-icu-plural', 'en-US\n{count, plural, other {#}}', /基础语言代码/, '带地区后缀')
    throws('localization-icu-plural', 'en\n{count, plural, one {x} other {y}', /没有匹配/, '语法错误')
    throws('localization-icu-plural', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-icu-plural', '', /不能为空/)

    /* 19. printf 语法 */
    check('localization-printf-syntax', byId.get('localization-printf-syntax').sample, inc([
      'printf 格式串语法正确：共 4 个格式符，另有 1 处字面百分号 %%',
      '- %d（转换类型 d，普通格式符）', '- %.1f（转换类型 f，普通格式符）', '- %1$s（转换类型 s，位置编号 1）', '- %(user)s（转换类型 s，命名参数 user）'
    ]), '混合格式符')
    check('localization-printf-syntax', '纯文本', inc(['未包含任何格式符（纯文本）']), '纯文本')
    check('localization-printf-syntax', '完成 100%%', inc(['共 0 个格式符，另有 1 处字面百分号 %%', '仅包含字面百分号 %%（1 处）']), '仅字面百分号')
    check('localization-printf-syntax', '%02d %ld %-5s %*.*f', inc(['共 4 个格式符', '- %02d（转换类型 d', '- %*.*f（转换类型 f']), '宽度、精度、长度')
    throws('localization-printf-syntax', '完成 100%', /第 7 个字符处的“%”不是合法格式符/, '未转义百分号')
    throws('localization-printf-syntax', '%y', /不是合法格式符/, '未知转换类型')
    throws('localization-printf-syntax', '%5%', /字面百分号只能写成 %%/, '带宽度百分号')
    throws('localization-printf-syntax', '%1$', /不是合法格式符/, '不完整位置格式符')
    throws('localization-printf-syntax', '%0$s', /参数位置编号“0\$”无效/, '位置编号 0')
    throws('localization-printf-syntax', '', /不能为空/)

    /* 20. 复数类别判定 */
    check('localization-plural-category', 'ru\n5', inc(['语言：ru', '数值：5', '复数类别：many', 'one、few、many、other']), 'ru 5')
    check('localization-plural-category', 'ru\n1', inc(['复数类别：one']), 'ru 1')
    check('localization-plural-category', 'ru\n21', inc(['复数类别：one']), 'ru 21')
    check('localization-plural-category', 'ru\n11', inc(['复数类别：many']), 'ru 11')
    check('localization-plural-category', 'ru\n22', inc(['复数类别：few']), 'ru 22')
    check('localization-plural-category', 'ru\n2.5', inc(['复数类别：other']), 'ru 2.5')
    check('localization-plural-category', 'pl\n22', inc(['复数类别：few']), 'pl 22')
    check('localization-plural-category', 'pl\n12', inc(['复数类别：many']), 'pl 12')
    check('localization-plural-category', 'pl\n1', inc(['复数类别：one']), 'pl 1')
    check('localization-plural-category', 'ar\n0', inc(['复数类别：zero']), 'ar 0')
    check('localization-plural-category', 'ar\n2', inc(['复数类别：two']), 'ar 2')
    check('localization-plural-category', 'ar\n3', inc(['复数类别：few']), 'ar 3')
    check('localization-plural-category', 'ar\n11', inc(['复数类别：many']), 'ar 11')
    check('localization-plural-category', 'ar\n103', inc(['复数类别：few']), 'ar 103')
    check('localization-plural-category', 'ar\n100', inc(['复数类别：other']), 'ar 100')
    check('localization-plural-category', 'cs\n2.5', inc(['复数类别：many']), 'cs 2.5')
    check('localization-plural-category', 'cs\n2', inc(['复数类别：few']), 'cs 2')
    check('localization-plural-category', 'cs\n5', inc(['复数类别：other']), 'cs 5')
    check('localization-plural-category', 'en\n1', inc(['复数类别：one']), 'en 1')
    check('localization-plural-category', 'en\n1.0', inc(['复数类别：other']), 'en 1.0')
    check('localization-plural-category', 'fr\n0', inc(['复数类别：one']), 'fr 0')
    check('localization-plural-category', 'fr\n1.5', inc(['复数类别：one']), 'fr 1.5')
    check('localization-plural-category', 'fr\n1000000', inc(['复数类别：many']), 'fr 百万')
    check('localization-plural-category', 'zh\n1', inc(['复数类别：other']), 'zh 1')
    check('localization-plural-category', 'de\n1', inc(['复数类别：one']), 'de 1')
    throws('localization-plural-category', 'xx\n1', /不支持的语言代码/, '未知语言')
    throws('localization-plural-category', 'ru-RU\n1', /基础语言代码/, '地区后缀')
    throws('localization-plural-category', 'ru\n-1', /必须是非负数/, '负数')
    throws('localization-plural-category', 'de\n1,5', /不要使用逗号/, '逗号小数')
    throws('localization-plural-category', 'ru\nabc', /数值格式错误/, '非法数字')
    throws('localization-plural-category', 'ru\n1234567890123456', /超过 15 位/, '超长数字')
    throws('localization-plural-category', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-plural-category', '', /不能为空/)

    /* 21. HTML 标签一致性 */
    check('localization-html-tags', byId.get('localization-html-tags').sample, inc([
      'HTML 标签校验失败', '译文标签嵌套错误：遇到 </p> 时栈顶应为 </a>', '第 4 个标签不同：原文 <a href="/help">，译文 <a href="/faq">',
      '译文缺少标签（2 个）：<a href="/help"> </a>', '译文多出标签（1 个）：<a href="/faq">'
    ]), '属性改动与缺闭合标签')
    check('localization-html-tags', '<p>请<b>保存</b>文件，<a href="/help">查看帮助</a>。</p>\n<p>先<b>保存</b>文件，再<a href="/help">查看帮助</a>。</p>', inc(['HTML 标签一致：共 6 个标签']), '标签一致通过')
    check('localization-html-tags', '<B>Hi</B><br /><img src="a.png">\n<b >你好</b><br/><img src="a.png">', inc(['HTML 标签一致：共 4 个标签']), '大小写、空白与空元素')
    check('localization-html-tags', '<i>斜体</i>\n斜体', inc(['译文缺少标签（2 个）：<i> </i>']), '缺少成对标签')
    check('localization-html-tags', '价格 < 100 元\n价格 < 100 元', inc(['原文含有未闭合或无效的标签尖括号', '译文含有未闭合或无效的标签尖括号']), '原始尖括号')
    check('localization-html-tags', '<b><i>文字</b></i>\n<b><i>文字</b></i>', inc(['原文标签嵌套错误：遇到 </b> 时栈顶应为 </i>', '译文标签嵌套错误']), '原文嵌套错误')
    throws('localization-html-tags', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-html-tags', '原文\n   ', /不能为空/, '译文为空')
    throws('localization-html-tags', '', /不能为空/)

    /* 22. XML 转义 */
    check('localization-xml-escape', 'Tom & Jerry <b> 价格 > 100', inc([
      '发现 4 处 XML 转义问题', '第 1 行第 5 列：未转义的“&”，应写为“&amp;”', '第 1 行第 13 列：未转义的“<”，应写为“&lt;”', '第 1 行第 15 列：未转义的“>”，应写为“&gt;”', '第 1 行第 20 列：未转义的“>”，应写为“&gt;”'
    ]), '四个未转义字符')
    check('localization-xml-escape', 'A & B < C > D', inc(['发现 3 处 XML 转义问题', '第 1 行第 3 列：未转义的“&”', '第 1 行第 7 列：未转义的“<”', '第 1 行第 11 列：未转义的“>”']), '三个特殊字符各一处')
    check('localization-xml-escape', 'Tom &amp; Jerry &lt;b&gt; 价格 &#20013; &#x4E2D; &quot;ok&quot;', inc(['XML 特殊字符转义正确', '合法实体引用 7 处']), '合法实体通过')
    check('localization-xml-escape', 'A &nbsp; B', inc(['“&nbsp;”不是 XML 预定义实体']), 'HTML 实体拒绝')
    check('localization-xml-escape', 'A &#0; B', inc(['数字字符引用“&#0;”超出有效范围']), '零码点拒绝')
    check('localization-xml-escape', 'A &amp B', inc(['未转义的“&”，应写为“&amp;”']), '缺分号实体')
    throws('localization-xml-escape', '', /不能为空/)

    /* 23. 换行符一致性 */
    check('localization-newline-parity', byId.get('localization-newline-parity').sample, inc([
      '换行符不一致（\\n 为字面量写法，共 2 项）', '换行符数量不一致：原文 3 个 \\n，译文 2 个 \\n', '连续换行分布不一致：原文为 [1, 2]，译文为 [1, 1]'
    ]), '数量与分布不一致')
    check('localization-newline-parity', '\\n第一行\\n第二行\\n\n\\n第一行\\n第二行\\n', inc(['换行符一致：共 3 个 \\n', '开头有换行、结尾有换行', '连续换行分布为 1+1+1']), '首尾与内部一致')
    check('localization-newline-parity', '无换行\n无换行译文', inc(['原文与译文均无换行符']), '均无换行')
    check('localization-newline-parity', '\\n原文\n原文', inc(['开头换行不一致：原文以 \\n 开头，译文未以 \\n 开头']), '开头不一致')
    check('localization-newline-parity', '结尾\\n\n结尾', inc(['结尾换行不一致：原文以 \\n 结尾，译文未以 \\n 结尾']), '结尾不一致')
    check('localization-newline-parity', 'a\\n\\nb\nb\\n\\na', inc(['换行符一致：共 2 个 \\n', '连续换行分布为 2']), '段落换行顺序不同但分布一致')
    throws('localization-newline-parity', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-newline-parity', '原文\n', /恰好两行|不能为空/, '缺译文')
    throws('localization-newline-parity', '', /不能为空/)

    /* 24. 数字一致性 */
    check('localization-numbers-parity', byId.get('localization-numbers-parity').sample, inc([
      '数字一致：共 3 种数值、3 个数字', '1,200', '50%'
    ]), '千分位写法不同但数值一致')
    check('localization-numbers-parity', '共 1,200 字节，3 个文件\n共 1,000 字节，3 个文件', inc([
      '数字不一致', '译文缺少：1,200（原文 1 次，译文 0 次）', '译文多出：1,000（原文 0 次，译文 1 次）'
    ]), '数字被改动')
    check('localization-numbers-parity', '直径 3.14，比例 3,14\n比例 3.14，直径 3,14', inc(['数字一致：共 1 种数值、2 个数字']), '小数点与逗号小数互通')
    check('localization-numbers-parity', '共 2 项，共 2 项\n共 2 项', inc(['译文缺少：2（原文 2 次，译文 1 次）']), '次数不一致')
    check('localization-numbers-parity', '没有数字\n没有数字', inc(['原文与译文均未包含数字']), '均无数字')
    check('localization-numbers-parity', '版本 1.2.3\n版本 1.2.3', inc(['数字一致：共 1 种数值、1 个数字']), '多段版本号')
    check('localization-numbers-parity', '温度 -5℃，范围 3-5 项\n温度 5℃，范围 3 至 5 项', inc(['数字不一致', '译文缺少：-5（原文 1 次，译文 0 次）', '译文多出：5（原文 1 次，译文 2 次）']), '负数与连字符范围')
    check('localization-numbers-parity', '温度 -5℃，范围 3-5 项\n温度 -5℃，范围 3 至 5 项', inc(['数字一致：共 3 种数值、3 个数字（-5、3、5）']), '连字符范围不当作负号')
    check('localization-numbers-parity', '净利润 -1,200 元\n净利润 -1.200 元', inc(['数字一致：共 1 种数值、1 个数字']), '负数千分位写法互通')
    check('localization-numbers-parity', '完成 v2 与 H2O 测试\n完成 v2 与 H2O 测试', inc(['数字一致：共 1 种数值、2 个数字（2×2）']), '字母后的数字仍被统计')
    throws('localization-numbers-parity', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-numbers-parity', '原文\n', /恰好两行|不能为空/, '缺译文')
    throws('localization-numbers-parity', '', /不能为空/)

    /* 25. 译文残留英文 */
    check('localization-latin-residue', byId.get('localization-latin-residue').sample, inc([
      '发现 1 处未翻译或未授权的拉丁字母词（共 1 个不同词）', '“Python”', '加入首行允许词表'
    ]), '残留英文')
    check('localization-latin-residue', byId.get('localization-latin-residue').sample, exc(['“PDF”', '“Wi-Fi”']), '允许词与网址不报')
    check('localization-latin-residue', '-\n你好 {name}，共 %d 项，模板 ${user}，标题 {{ title }}，详见 https://example.com 或 support@example.com。', inc(['未发现残留英文']), '占位符、网址、邮箱被忽略')
    check('localization-latin-residue', 'pdf\n请导出 PDF 文件。', inc(['未发现残留英文', '允许词：pdf']), '允许词不区分大小写')
    check('localization-latin-residue', '-\n请点击 Save 后重新 Load，使用 Python 处理。', inc(['发现 3 处', '“Save”', '“Load”', '“Python”']), '多个残留词')
    check('localization-latin-residue', 'Windows,Office\n请在 Windows 中打开 Office 文档。', inc(['未发现残留英文', '允许词：windows、office']), '多个允许词')
    check('localization-latin-residue', '3D,MP3,iPhone15\n支持 3D 打印、MP3 播放和 iPhone15 连接。', inc(['未发现残留英文', '允许词：3d、mp3、iphone15']), '含数字的拉丁词整体匹配')
    check('localization-latin-residue', '-\n支持 3D 打印和 MP3 播放。', inc(['发现 2 处', '“3D”', '“MP3”']), '含数字残留词整体报告')
    throws('localization-latin-residue', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-latin-residue', 'PDF\n', /恰好两行|不能为空/, '缺译文')
    throws('localization-latin-residue', '', /不能为空/)

    /* 26. 翻译记忆模糊匹配 */
    check('localization-tm-fuzzy', byId.get('localization-tm-fuzzy').sample, inc([
      '翻译记忆模糊匹配（共 4 条候选，显示前 3 条）',
      '1. 100%｜原文：保存文件｜译文：保存文件（确认）｜精确匹配',
      '2. 80%｜原文：保存文件夹｜译文：保存文件夹',
      '3. 50%｜原文：保存｜译文：保存'
    ]), '排序与截断')
    check('localization-tm-fuzzy', '保存文档\n保存文档\t保存文档（文档）\n打开文件\t打开文件', inc(['1. 100%｜原文：保存文档｜译文：保存文档（文档）｜精确匹配', '2. 25%｜原文：打开文件｜译文：打开文件']), 'Tab 分隔与次优候选')
    check('localization-tm-fuzzy', 'abc\nxyz=>艾克斯', inc(['1. 0%｜原文：xyz｜译文：艾克斯']), '零相似度边界')
    check('localization-tm-fuzzy', '保存\n 保存 => 保存（忽略空白）', inc(['1. 100%', '精确匹配']), '首尾空白不影响精确匹配')
    throws('localization-tm-fuzzy', '查询\n没有分隔符的记忆', /第 2 行格式错误/, '缺分隔符')
    throws('localization-tm-fuzzy', '查询', /至少需要 1 条翻译记忆/, '无记忆')
    throws('localization-tm-fuzzy', '查询\n=>译文', /原文不能为空/, '空原文')
    throws('localization-tm-fuzzy', '查询\n原文=>', /译文不能为空/, '空译文')
    throws('localization-tm-fuzzy', '字'.repeat(201) + '\n原文=>译文', /待译句过长/, '查询过长')
    throws('localization-tm-fuzzy', '查询\n' + '字'.repeat(401) + '=>译文', /原文过长/, '记忆原文过长')
    throws('localization-tm-fuzzy', '', /不能为空/)

    /* 27. 相同原文译文一致性 */
    check('localization-tm-consistency', byId.get('localization-tm-consistency').sample, inc([
      '相同原文存在多种译文（共 1 组）', '原文“Save”出现 2 种译文（保存 / 存储），涉及 3 条词条',
      '  - 键 save.btn（第 1 行）：保存', '  - 键 save.menu（第 2 行）：存储', '  - 键 save.dialog（第 3 行）：保存'
    ]), '同原文多译法')
    check('localization-tm-consistency', 'a\tSave\t保存\nb\tSave\t保存', inc(['相同原文译文一致：共检查 2 条词条，1 组重复原文，未发现同一原文多种译法。']), '一致通过')
    check('localization-tm-consistency', '# 注释\na\tOpen\t打开\nb\tClose\t关闭', inc(['共检查 2 条词条，0 组重复原文']), '注释与无重复原文')
    check('localization-tm-consistency', 'a\tSave\t保存\nb\tSave\t保存 ', inc(['相同原文译文一致']), '译文首尾空白归一')
    throws('localization-tm-consistency', 'a\tSave\t保存\na\tSave\t存储', /词条键“a”重复/, '重复键')
    throws('localization-tm-consistency', 'a\tSave', /应为 3 列/, '列数不足')
    throws('localization-tm-consistency', 'a\tSave\t', /译文不能为空/, '译文为空')
    throws('localization-tm-consistency', '# 只有注释', /未解析到有效词条/, '无词条')
    throws('localization-tm-consistency', '', /不能为空/)

    /* 28. 重复译文 */
    check('localization-duplicate-translation', byId.get('localization-duplicate-translation').sample, inc([
      '译文被复用于多个不同原文（共 1 组）', '译文“保存”对应 2 条不同原文（3 条词条）', '  - 键 save.btn（第 1 行）｜原文：Save', '  - 键 store.data（第 2 行）｜原文：Store', '  - 键 save.menu（第 3 行）｜原文：Save'
    ]), '复制粘贴复用')
    check('localization-duplicate-translation', 'a\tSave\t保存\nb\tSave\t保存', inc(['未发现重复译文：共检查 2 条词条']), '同原文复用不报警')
    check('localization-duplicate-translation', 'a\tSave\t保存\nb\tStore\t存储', inc(['未发现重复译文']), '无重复译文')
    throws('localization-duplicate-translation', 'a\tSave\t保存\na\tOpen\t打开', /词条键“a”重复/, '重复键')
    throws('localization-duplicate-translation', 'a\tSave', /应为 3 列/, '列数不足')
    throws('localization-duplicate-translation', 'a\tSave\t', /译文不能为空/, '译文为空')
    throws('localization-duplicate-translation', '', /不能为空/)

    /* 29. 未翻译词条筛查 */
    check('localization-untranslated', byId.get('localization-untranslated').sample, inc([
      '未翻译或疑似未翻译词条（共 2/6 条；译文为空 1 条，与原文相同 1 条）',
      '第 2 行 key=home.subtitle：译文为空', '第 5 行 key=menu.cancel：译文与原文相同（Cancel）',
      '另有 1 条仅含占位符/数字/符号的词条原文译文相同，已忽略'
    ]), '空译文与同原文')
    check('localization-untranslated', 'a\tHome\t首页\nb\t%1$s / %2$d\t%1$s / %2$d', inc(['未发现未翻译词条：共检查 2 条，译文均非空；', '另有 1 条仅含占位符/数字/符号的词条原文译文相同，已忽略']), '占位符词条复制不报警')
    check('localization-untranslated', 'a\tHome\t首页', inc(['未发现未翻译词条：共检查 1 条，译文均非空；可译文字词条的译文均与原文不同。']), '全部已翻译')
    check('localization-untranslated', 'a\t%1$s\t', inc(['未翻译或疑似未翻译词条（共 1/1 条；译文为空 1 条，与原文相同 0 条）', '第 1 行 key=a：译文为空']), '占位符词条空译文仍标记')
    throws('localization-untranslated', 'a\tHome', /应为 3 列/, '缺少译文列')
    throws('localization-untranslated', 'a\tHome\t首页\na\tSave\t保存', /词条键“a”重复/, '重复键')
    throws('localization-untranslated', '', /不能为空/)

    /* 30. 术语一致性 */
    check('localization-term-consistency', byId.get('localization-term-consistency').sample, inc([
      '术语一致性检查：发现 1 处指定译法缺失（共 3 条词条、2 条术语）',
      '键 pr.title｜术语“pull request”｜缺少指定译法“拉取请求”｜原文：Create a pull request｜译文：创建合并请求'
    ]), '术语缺失')
    check('localization-term-consistency', 'repository=仓库\npull request=拉取请求\n\nhome.repo\tFork the repository\t派生仓库\npr.title\tCreate a pull request\t创建拉取请求', inc(['术语一致性检查通过：共检查 2 条词条、2 条术语，命中 2 处术语']), '全部符合')
    check('localization-term-consistency', 'PR=公关\n\nx\tSPRING framework\tSpring 框架', inc(['术语一致性检查通过', '命中 0 处术语']), '英文整词匹配不误报')
    check('localization-term-consistency', 'repository=仓库\n\nx\tREPOSITORY\t代码库', inc(['缺少指定译法“仓库”']), '英文原文不区分大小写')
    check('localization-term-consistency', 'Git=Git\n\nx\tGit 工具\tgit 工具', inc(['缺少指定译法“Git”']), '译法区分大小写')
    throws('localization-term-consistency', 'repository=仓库\nno.sep\thome\ttgt', /需要用空行分隔/, '缺少空行')
    throws('localization-term-consistency', '\nkey\tsrc\ttgt', /术语表为空/, '术语表为空')
    throws('localization-term-consistency', 'a=b\n\n', /词条区为空/, '词条区为空')
    throws('localization-term-consistency', 'a=b\na=c\n\nk\ts\tt', /术语“a”重复定义/, '术语重复')
    throws('localization-term-consistency', 'a=b\n\nk\ts', /应为 3 列/, '词条列数不足')
    throws('localization-term-consistency', '', /不能为空/)

    /* 31. 术语表冲突 */
    check('localization-glossary-conflict', byId.get('localization-glossary-conflict').sample, inc([
      '术语表发现 1 处冲突、1 处同译多源', '冲突（同一原文多个译法）：', '- repository：仓库（第 1 行）；代码库（第 2 行）',
      '提示（多个原文共用一个译法，可能为同义词，请确认）：', '- 拉取请求：pull request（第 3 行）；PR（第 4 行）'
    ]), '冲突与同译多源')
    check('localization-glossary-conflict', 'save|保存\nopen|打开\nSave|保存', inc(['术语表未发现冲突：共 3 条术语、2 个原文术语']), '大小写归一后无冲突')
    check('localization-glossary-conflict', 'Save|保存\nsave|存储', inc(['术语表发现 1 处冲突、0 处同译多源', '- Save：保存（第 1 行）；存储（第 2 行）']), '同原文多译')
    check('localization-glossary-conflict', '# 注释\nrepository\t仓库\ncode\t代码', inc(['术语表未发现冲突']), 'Tab 分隔与注释')
    throws('localization-glossary-conflict', '没有分隔符', /格式错误/, '缺分隔符')
    throws('localization-glossary-conflict', '|仓库', /原文术语不能为空/, '空原文术语')
    throws('localization-glossary-conflict', 'repository|', /译文不能为空/, '空译文')
    throws('localization-glossary-conflict', '# 只有注释', /未解析到任何术语/, '无术语')
    throws('localization-glossary-conflict', '', /不能为空/)

    /* 32. 译文长度与膨胀率 */
    check('localization-length-check', byId.get('localization-length-check').sample, inc([
      '字符上限：6', '原文字符数：4', '译文字符数：6', '膨胀率（译文 ÷ 原文）：150%', '长度检查：未超限（余量 0 字符，占上限 100%）'
    ]), '恰好上限')
    check('localization-length-check', '4\nSave\n保存当前更改', inc(['长度检查：超限（超出 2 字符，占上限 150%）']), '超出上限')
    check('localization-length-check', '1\n😀\n😀😀', inc(['原文字符数：1', '译文字符数：2', '长度检查：超限（超出 1 字符，占上限 200%）']), '按 Unicode 码点计数')
    check('localization-length-check', '10\nSave\n保存更改', inc(['原文字符数：4', '译文字符数：4', '膨胀率（译文 ÷ 原文）：100%', '长度检查：未超限（余量 6 字符，占上限 40%）']), '正常未超限')
    throws('localization-length-check', '0\nA\nB', /1 到 1000 的整数/, '上限 0')
    throws('localization-length-check', '1001\nA\nB', /1 到 1000 的整数/, '上限 1001')
    throws('localization-length-check', '1.5\nA\nB', /1 到 1000 的整数/, '小数上限')
    throws('localization-length-check', 'abc\nA\nB', /1 到 1000 的整数/, '非数字上限')
    throws('localization-length-check', '6\nSave', /恰好三行/, '只有两行')
    throws('localization-length-check', '6\nSave\n保存\n多余', /恰好三行/, '四行')
    throws('localization-length-check', '', /不能为空/)

    /* 33. 保护词保留 */
    check('localization-dnt-check', byId.get('localization-dnt-check').sample, inc([
      '保护词保留检查未通过（共 1 处）', '保护词“Wi-Fi”在译文中缺失（原文出现 1 次，译文未找到该词）'
    ]), '保护词被翻译')
    check('localization-dnt-check', 'iPhone,Wi-Fi,App Store\n在 iPhone 上通过 Wi-Fi 打开 App Store 下载应用。\n请在 iPhone 上通过 Wi-Fi 打开 App Store 下载应用。', inc([
      '保护词保留正确：原文中出现的 3 个保护词（iPhone、Wi-Fi、App Store）均在译文中原样保留。'
    ]), '全部保留')
    check('localization-dnt-check', 'iPhone\nOpen iPhone app\n打开 IPHONE 应用', inc(['保护词“iPhone”在译文中被改写', 'IPHONE']), '大小写被改动')
    check('localization-dnt-check', 'Android,iPhone\n使用 iPhone 手机\n使用 iPhone 手机', inc(['原文中出现的 1 个保护词（iPhone）均在译文中原样保留']), '仅检查原文出现的保护词')
    check('localization-dnt-check', 'Android\n使用 iPhone 手机\n使用 iPhone 手机', inc(['原文未包含首行所列保护词（Android）']), '原文无保护词')
    throws('localization-dnt-check', ',,，\n原文\n译文', /至少填写 1 个保护词/, '保护词为空')
    throws('localization-dnt-check', 'iPhone\n只有两行', /恰好三行/, '只有两行')
    throws('localization-dnt-check', 'iPhone\n原文\n多余\n第四行', /恰好三行/, '四行')
    throws('localization-dnt-check', '', /不能为空/)

    /* 34. 本地化完成度统计 */
    check('localization-batch-stats', byId.get('localization-batch-stats').sample, inc([
      '本地化词条统计：', '总词条数：8', '已翻译：6（75%）', '未翻译：2', '译文与原文相同（待复核）：1',
      '原文总字符数：37', '已翻译词条译文总字符数：17（对应原文 27 字符）', '译文/原文长度比（仅已翻译词条）：63%', '未翻译键：menu.cancel、menu.help'
    ]), '样例统计')
    check('localization-batch-stats', 'a\tHome\t首页\nb\tSave\t保存', inc(['总词条数：2', '已翻译：2（100%）', '未翻译：0', '未翻译键：无', '已翻译词条译文总字符数：4（对应原文 8 字符）', '译文/原文长度比（仅已翻译词条）：50%']), '全部已翻译')
    check('localization-batch-stats', 'a\t%1$s\t%1$s', inc(['总词条数：1', '已翻译：1（100%）', '译文与原文相同（待复核）：0', '未翻译：0']), '占位符词条相同不算待复核')
    throws('localization-batch-stats', 'a\tHome\t首页\na\tSave\t保存', /词条键“a”重复/, '重复键')
    throws('localization-batch-stats', 'a\tHome', /应为 3 列/, '列数不足')
    throws('localization-batch-stats', '# 只有注释', /未解析到有效词条/, '无词条')
    throws('localization-batch-stats', '', /不能为空/)

    /* 35. 双语词条键对照 */
    check('localization-key-diff', byId.get('localization-key-diff').sample, inc([
      '双语词条键对照：A 有 4 个键，B 有 4 个键，共有 3 个，并集 5 个；键一致率（Jaccard）60%',
      '仅 A 有（B 缺少，1 个）：menu.help', '仅 B 有（A 缺少，1 个）：menu.cancel'
    ]), '键差异')
    check('localization-key-diff', 'app.title\t首页\nhome.title\t主页\n\napp.title\tHome\nhome.title\tHome Page', inc(['键完全一致：共 2 个键，一致率 100%']), '完全一致')
    check('localization-key-diff', '# 注释\na\nb\n\nb\na', inc(['键完全一致：共 2 个键']), '顺序不同但键集合一致')
    throws('localization-key-diff', 'a\nb', /中间用空行分隔/, '缺少分组空行')
    throws('localization-key-diff', 'a\na\n\nb', /第一组（A）词条键“a”重复/, 'A 组重复键')
    throws('localization-key-diff', 'a\n\nb\nb', /第二组（B）词条键“b”重复/, 'B 组重复键')
    throws('localization-key-diff', 'a\n\n', /第二组（B）词条键列表不能为空/, 'B 组为空')
    throws('localization-key-diff', '\na', /第一组（A）词条键列表不能为空/, 'A 组为空')
    throws('localization-key-diff', '', /不能为空/)

    /* 36. 词条键名规范 */
    check('localization-key-naming', byId.get('localization-key-naming').sample, inc([
      '词条键名检查发现 6 个问题（共 8 个键）',
      '第 2 行“Home.subtitle”：含大写字母，应改为小写',
      '第 3 行“menu..save”：点号位置错误（不能以点开头/结尾或出现连续点）',
      '第 4 行“home”：前缀冲突：同时作为更深层键“home.title”的前缀，资源展开时可能冲突',
      '第 5 行“home.title”：重复键名（首次出现在第 1 行）',
      '第 7 行“user-profile.name”：含非法字符“-”（仅允许小写字母、数字、下划线和点）',
      '第 8 行“error.404”：分段“404”须以小写字母开头（仅含小写字母、数字、下划线）'
    ]), '六类问题')
    check('localization-key-naming', '# 注释\n\nhome.title\nmenu.save_button\nerror_404.page\na.b.c', inc(['词条键名规范检查通过：共 4 个键，命名合规、无重复、无前缀冲突。']), '合规通过')
    check('localization-key-naming', '_private.x', inc(['分段“_private”须以小写字母开头']), '下划线开头')
    check('localization-key-naming', 'home title', inc(['含空白字符']), '含空格')
    check('localization-key-naming', 'home.', inc(['点号位置错误']), '末尾点号')
    check('localization-key-naming', '.home', inc(['点号位置错误']), '开头点号')
    check('localization-key-naming', 'a.b.c.d.e.f.g.h.i', inc(['层级超过 8 级（当前 9 级）']), '层级过多')
    check('localization-key-naming', 'a'.repeat(81), inc(['键名超过 80 个字符']), '超长键名')
    throws('localization-key-naming', '# 只有注释\n  ', /未解析到任何词条键/, '无键')
    throws('localization-key-naming', '', /不能为空/)

    /* 37. 语言标签解析规范化 */
    check('localization-locale-tag', 'zh-hans-cn', inc([
      '输入语言标签：zh-hans-cn', '规范写法：zh-Hans-CN', '语言（language）：zh', '文字（script）：Hans', '地区（region）：CN', '变体（variant）：无'
    ]), '规范大小写')
    check('localization-locale-tag', 'sr-cyrl-rs', inc(['规范写法：sr-Cyrl-RS', '文字（script）：Cyrl', '地区（region）：RS']), '文字与地区')
    check('localization-locale-tag', 'es-419', inc(['规范写法：es-419', '文字（script）：无', '地区（region）：419']), '数字地区码')
    check('localization-locale-tag', 'de-ch-1996', inc(['规范写法：de-CH-1996', '地区（region）：CH', '变体（variant）：1996']), '变体')
    check('localization-locale-tag', 'EN-us', inc(['规范写法：en-US']), '输入大小写归一')
    check('localization-locale-tag', 'zh', inc(['规范写法：zh', '文字（script）：无', '地区（region）：无', '变体（variant）：无']), '仅语言')
    check('localization-locale-tag', 'yue-hant-hk', inc(['规范写法：yue-Hant-HK', '语言（language）：yue']), '三字母语言')
    throws('localization-locale-tag', 'en--US', /单个连字符/, '连续连字符')
    throws('localization-locale-tag', '-en', /单个连字符/, '开头连字符')
    throws('localization-locale-tag', 'en-US-u-ca-gregory', /暂不支持扩展或私有子标签/, '扩展子标签')
    throws('localization-locale-tag', '123', /语言子标签“123”无效/, '纯数字语言')
    throws('localization-locale-tag', 'abcd', /语言子标签“abcd”无效/, '四字母语言')
    throws('localization-locale-tag', 'en-12', /子标签“12”无效/, '非法子标签')
    throws('localization-locale-tag', 'en-USA', /子标签“USA”无效/, '三字母地区')
    throws('localization-locale-tag', 'en-US-1996-1996', /变体子标签“1996”重复/, '重复变体')
    throws('localization-locale-tag', '', /请输入语言标签/)

    /* 38. 数字格式本地化 */
    check('localization-number-format', byId.get('localization-number-format').sample, inc([
      '语言区域：de-DE', '中性数字：1234567.89', '本地化格式：1.234.567,89', '千分位分隔符：“.”', '小数点：,'
    ]), '德式格式')
    check('localization-number-format', 'en-US\n1234567.89', inc(['本地化格式：1,234,567.89']), '美式格式')
    check('localization-number-format', 'fr-FR\n1234567.89', inc(['本地化格式：1 234 567,89', '千分位分隔符：空格']), '法式空格分组')
    check('localization-number-format', 'ru-RU\n1234567.89', inc(['本地化格式：1 234 567,89']), '俄式空格分组')
    check('localization-number-format', 'de-de\n-1234.50', inc(['语言区域：de-DE', '本地化格式：-1.234,50']), '负数、补零与区域大小写')
    check('localization-number-format', 'zh-CN\n1234.5', inc(['本地化格式：1,234.5']), '保留一位小数')
    check('localization-number-format', 'ja-JP\n1234567', inc(['本地化格式：1,234,567']), '无小数')
    check('localization-number-format', 'en-US\n0.5', inc(['本地化格式：0.5']), '小于 1 的小数')
    check('localization-number-format', 'en-US\n123456789012345', inc(['本地化格式：123,456,789,012,345']), '15 位整数上限')
    throws('localization-number-format', 'xx-YY\n1234', /不支持的语言区域/, '不支持的区域')
    throws('localization-number-format', 'en-US\n1,234', /不要使用逗号/, '带千分位逗号')
    throws('localization-number-format', 'en-US\nabc', /数字格式错误/, '非数字')
    throws('localization-number-format', 'en-US\n1.2.3', /数字格式错误/, '多个小数点')
    throws('localization-number-format', 'en-US\n1234567890123456', /数字格式错误/, '16 位整数')
    throws('localization-number-format', 'en-US\n1.1234567', /数字格式错误/, '7 位小数')
    throws('localization-number-format', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-number-format', '', /不能为空/)

    /* 39. 列表连接符本地化 */
    check('localization-list-format', byId.get('localization-list-format').sample, inc([
      '语言：en', '列表项数：3', '本地化列表：首页, 设置, and 帮助'
    ]), '英文牛津逗号')
    check('localization-list-format', 'en\n首页,设置', inc(['本地化列表：首页 and 设置']), '英文两项')
    check('localization-list-format', 'zh\n首页,设置,帮助', inc(['本地化列表：首页、设置和帮助']), '中文三项')
    check('localization-list-format', 'zh\n首页，设置', inc(['本地化列表：首页和设置']), '中文两项与全角逗号')
    check('localization-list-format', 'ja\n首页,设置,帮助', inc(['本地化列表：首页、设置、帮助']), '日文顿号')
    check('localization-list-format', 'ko\n首页,设置,帮助', inc(['本地化列表：首页, 设置, 帮助']), '韩文逗号')
    check('localization-list-format', 'de\n首页,设置,帮助', inc(['本地化列表：首页, 设置 und 帮助']), '德文 und')
    check('localization-list-format', 'fr\n首页,设置', inc(['本地化列表：首页 et 设置']), '法文 et')
    check('localization-list-format', 'es\n首页,设置,帮助', inc(['本地化列表：首页, 设置 y 帮助']), '西文 y')
    check('localization-list-format', 'ru\n首页,设置,帮助', inc(['本地化列表：首页, 设置 и 帮助']), '俄文 и')
    check('localization-list-format', 'en\n首页', inc(['列表项数：1', '本地化列表：首页']), '单项边界')
    check('localization-list-format', 'zh\n' + Array.from({ length: 30 }, (_, i) => '项' + i).join(','), out => out.includes('列表项数：30') && out.includes('项29'), '30 项上限')
    throws('localization-list-format', 'en\n首页,,帮助', /列表第 2 项为空/, '空列表项')
    throws('localization-list-format', 'en\n首页,', /列表第 2 项为空/, '末尾多余逗号')
    throws('localization-list-format', 'nl\n首页,设置', /不支持的语言代码/, '不支持语言')
    throws('localization-list-format', 'en\n' + Array.from({ length: 31 }, (_, i) => 'x' + i).join(','), /超过 30 项/, '31 项超限')
    throws('localization-list-format', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-list-format', '', /不能为空/)

    /* 40. 日期格式本地化 */
    check('localization-date-format', byId.get('localization-date-format').sample, inc([
      '语言区域：de-DE', 'ISO 日期：2026-03-05', '本地化日期：05.03.2026'
    ]), '德式日期')
    check('localization-date-format', 'en-US\n2026-03-05', inc(['本地化日期：03/05/2026']), '美式日期')
    check('localization-date-format', 'zh-CN\n2026-03-05', inc(['本地化日期：2026年3月5日']), '中文日期')
    check('localization-date-format', 'ja-JP\n2026-03-05', inc(['本地化日期：2026年3月5日']), '日文日期')
    check('localization-date-format', 'ko-KR\n2026-03-05', inc(['本地化日期：2026년 3월 5일']), '韩文日期')
    check('localization-date-format', 'fr-FR\n2026-03-05', inc(['本地化日期：05/03/2026']), '法文日期')
    check('localization-date-format', 'nl-NL\n2026-03-05', inc(['本地化日期：05-03-2026']), '荷兰文日期')
    check('localization-date-format', 'sv-SE\n2026-03-05', inc(['本地化日期：2026-03-05']), '瑞典文日期')
    check('localization-date-format', 'ru-RU\n2026-03-05', inc(['本地化日期：05.03.2026']), '俄文日期')
    check('localization-date-format', 'en-US\n2024-02-29', inc(['本地化日期：02/29/2024']), '闰年 2 月 29 日')
    check('localization-date-format', 'en-US\n2000-02-29', inc(['本地化日期：02/29/2000']), '400 年闰年')
    check('localization-date-format', 'de-de\n2026-12-31', inc(['语言区域：de-DE', '本地化日期：31.12.2026']), '区域大小写与年末')
    check('localization-date-format', 'en-GB\n2024-02-29', inc(['本地化日期：29/02/2024']), '英式日期')
    check('localization-date-format', 'pl-PL\n2026-03-05', inc(['本地化日期：05.03.2026']), '波兰日期')
    throws('localization-date-format', 'en-US\n2023-02-29', /2023 年 2 月没有 29 日/, '平年 2 月 29 日')
    throws('localization-date-format', 'en-US\n1900-02-29', /1900 年 2 月没有 29 日/, '百年非闰年')
    throws('localization-date-format', 'en-US\n2026-04-31', /2026 年 4 月没有 31 日/, '小月 31 日')
    throws('localization-date-format', 'en-US\n2026-13-01', /月份必须在 1 到 12 之间/, '月份 13')
    throws('localization-date-format', 'en-US\n2026-00-10', /月份必须在 1 到 12 之间/, '月份 0')
    throws('localization-date-format', 'en-US\n2026-01-00', /月份必须在 1 到 12 之间|没有 0 日/, '日期 0')
    throws('localization-date-format', 'en-US\n2026-3-5', /日期格式错误：请使用 YYYY-MM-DD/, '非两位月日')
    throws('localization-date-format', 'zh-TW\n2026-03-05', /不支持的语言区域/, '不支持的区域')
    throws('localization-date-format', '只有一行', /恰好两行|不能为空/, '只有一行')
    throws('localization-date-format', '', /不能为空/)

    if (errors.length) {
      console.error('localization.js 自测失败（' + errors.length + ' 项）：')
      errors.forEach(e => console.error(' - ' + e))
      if (typeof process !== 'undefined') process.exitCode = 1
      return
    }
    console.log('localization.js 自测通过：' + local.length + ' 个工具，' + passed + ' 条断言（含 ' + local.length + ' 个示例输出校验）')
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest()
})()
