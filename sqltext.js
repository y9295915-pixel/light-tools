/* sqltext.js —— 40 个 SQL 建表、字段清单与数据转换辅助工具（cat=dev，id 前缀 sqltext-）
 * 自包含 IIFE：沿用 add(id, 分类, 名称, 说明, 示例, {动作: 输入=>输出}) 注册格式；
 * 纯离线文本生成/解析，不连接数据库、不执行 SQL、不发网络请求、不改动任何文件。
 * 能力边界：DDL 解析仅支持单条 CREATE TABLE（可带 IF NOT EXISTS 与末尾分号），
 *   不支持表选项、分区、AS SELECT、ALTER、存储过程等；标识符限 ASCII 字母/数字/下划线；
 *   字符串按标准 SQL 的单引号双写（''）处理，不解析反斜杠转义。
 * 直接运行 node sqltext.js 可执行内置自测。
 */
;(() => {
  'use strict'

  const local = {}
  const register = typeof globalThis.add === 'function' ? globalThis.add : null
  function add(id, cat, name, desc, sample, actions) {
    local[id] = { id, cat, name, desc, sample, actions }
    if (register) register(id, cat, name, desc, sample, actions)
  }

  const fail = m => { throw Error(m) }
  const txt = s => String(s ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
  const trunc = (s, n = 36) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s }
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
  const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)

  function ident(name, label = '标识符') {
    const s = String(name ?? '').trim()
    if (!s) fail(label + '不能为空')
    if (s.length > 60) fail(label + '过长（最多 60 字符）：' + trunc(s))
    if (!IDENT.test(s)) fail(label + '不合法：' + trunc(s) + '（仅支持字母、数字、下划线，且不能以数字开头）')
    return s
  }

  function quoteStr(v) {
    return "'" + String(v).replace(/'/g, "''") + "'"
  }

  function csvCell(v) {
    const s = String(v ?? '')
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }

  /* ---------- SQL 词法辅助：只处理字符串、引号标识符与注释边界 ---------- */

  function skipWs(s, i) {
    while (i < s.length && /\s/.test(s[i])) i++
    return i
  }

  // 从起始引号读到闭合处之后；支持 ''、""、``、]] 双写转义
  function readQuotedEnd(s, i) {
    const open = s[i]
    const close = open === '[' ? ']' : open
    if (!"'\"`[".includes(open)) fail('内部错误：引号起点无效')
    let j = i + 1
    while (j < s.length) {
      if (s[j] === close) {
        if (s[j + 1] === close) { j += 2; continue }
        return j + 1
      }
      j++
    }
    fail(open === "'" ? 'SQL 字符串单引号未闭合' : 'SQL 引号标识符未闭合')
  }

  function findBalancedParen(s, i) {
    if (s[i] !== '(') fail('此处应为左括号 (')
    let depth = 0, j = i
    while (j < s.length) {
      const c = s[j]
      if (c === "'" || c === '"' || c === '`' || c === '[') { j = readQuotedEnd(s, j); continue }
      if (c === '(') depth++
      else if (c === ')') {
        depth--
        if (depth === 0) return j + 1
      }
      j++
    }
    fail('SQL 括号未闭合')
  }

  // 把 SQL 中非代码部分（字符串、引号标识符、注释）原样保留，只对代码片段调用 fn
  function mapSqlCode(source, fn) {
    const s = txt(source)
    let out = '', buf = '', i = 0
    const flush = () => { if (buf) { out += fn(buf); buf = '' } }
    while (i < s.length) {
      const c = s[i], d = s[i + 1]
      if (c === "'" || c === '"' || c === '`' || c === '[') {
        flush()
        const e = readQuotedEnd(s, i)
        out += s.slice(i, e); i = e; continue
      }
      if (c === '-' && d === '-') {
        flush()
        let j = s.indexOf('\n', i + 2)
        if (j < 0) j = s.length
        out += s.slice(i, j); i = j; continue
      }
      if (c === '/' && d === '*') {
        flush()
        const j = s.indexOf('*/', i + 2)
        if (j < 0) fail('SQL 块注释 /* 未闭合')
        out += s.slice(i, j + 2); i = j + 2; continue
      }
      buf += c; i++
    }
    flush()
    return out
  }

  function sqlCodeOnly(source) {
    return mapSqlCode(source, c => c).replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|\/\*[\s\S]*?\*\/|--[^\n]*/g, ' ')
  }

  // 去注释，保留字符串与引号标识符；去掉整行注释留下的末尾空白
  function removeComments(source) {
    const s = txt(source)
    let out = '', i = 0
    while (i < s.length) {
      const c = s[i], d = s[i + 1]
      if (c === "'" || c === '"' || c === '`' || c === '[') {
        const e = readQuotedEnd(s, i)
        out += s.slice(i, e); i = e; continue
      }
      if (c === '-' && d === '-') {
        i += 2
        while (i < s.length && s[i] !== '\n') i++
        out = out.replace(/[ \t]+$/, '')
        continue
      }
      if (c === '/' && d === '*') {
        i += 2
        const close = s.indexOf('*/', i)
        if (close < 0) fail('SQL 块注释 /* 未闭合')
        i = close + 2
        const prev = out[out.length - 1], next = s[i]
        const ws = x => x === undefined || /\s/.test(x)
        if (prev !== undefined && !ws(prev) && next !== undefined && !ws(next)) out += ' '
        while ((out.endsWith(' ') || out.endsWith('\t')) && (s[i] === ' ' || s[i] === '\t')) i++
        continue
      }
      out += c; i++
    }
    return out
  }

  // 去注释后按顶层分号拆分，返回去掉首尾空白与末尾分号的语句
  function sqlStatements(source) {
    const s = removeComments(source)
    const out = []
    let start = 0, i = 0
    while (i < s.length) {
      const c = s[i]
      if (c === "'" || c === '"' || c === '`' || c === '[') { i = readQuotedEnd(s, i); continue }
      if (c === ';') {
        const st = s.slice(start, i).trim()
        if (st) out.push(st)
        start = i + 1
      }
      i++
    }
    const tail = s.slice(start).trim()
    if (tail) out.push(tail)
    return out
  }

  // 顶层分隔：忽略括号与引号内部的分隔符
  function splitTopLevel(text, sep, label = '内容') {
    const s = String(text ?? '')
    const out = []
    let start = 0, i = 0, depth = 0
    while (i < s.length) {
      const c = s[i]
      if (c === "'" || c === '"' || c === '`' || c === '[') { i = readQuotedEnd(s, i); continue }
      if (c === '(') depth++
      else if (c === ')') { depth--; if (depth < 0) fail(label + '的括号不匹配') }
      else if (c === sep && depth === 0) { out.push(s.slice(start, i).trim()); start = i + 1 }
      i++
    }
    if (depth !== 0) fail(label + '的括号不匹配')
    out.push(s.slice(start).trim())
    return out
  }

  /* ---------- 标识符与类型 ---------- */

  function unquoteIdent(raw) {
    if (!raw) return raw
    const a = raw[0]
    if (a === '"') return raw.slice(1, -1).replace(/""/g, '"')
    if (a === '`') return raw.slice(1, -1).replace(/``/g, '`')
    if (a === '[') return raw.slice(1, -1).replace(/\]\]/g, ']')
    return raw
  }

  function readIdent(s, i, label) {
    i = skipWs(s, i)
    if (i >= s.length) fail(label + '缺少标识符')
    const c = s[i]
    if (c === '"' || c === '`' || c === '[') {
      const e = readQuotedEnd(s, i)
      const v = unquoteIdent(s.slice(i, e))
      return { value: ident(v, label), end: e }
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))
    if (!m) fail(label + '不合法：' + trunc(s.slice(i)))
    return { value: ident(m[0], label), end: i + m[0].length }
  }

  const CONSTRAINT_STARTERS = new Set([
    'NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'AUTO_INCREMENT', 'AUTOINCREMENT',
    'REFERENCES', 'CHECK', 'COMMENT', 'CONSTRAINT', 'COLLATE', 'GENERATED', 'ON', 'IDENTITY'
  ])

  function normType(raw, label = '字段类型') {
    let t = String(raw ?? '').trim()
    if (!t) fail(label + '不能为空')
    if (t.length > 80) fail(label + '过长（最多 80 字符）')
    let checked = '', q = false, depth = 0
    for (let i = 0; i < t.length; i++) {
      const c = t[i]
      if (q) {
        checked += c
        if (c === "'") {
          if (t[i + 1] === "'") { checked += "'"; i++ } else q = false
        }
        continue
      }
      if (c === "'") { q = true; checked += c; continue }
      if (c === '(') { depth++; checked += c; continue }
      if (c === ')') { depth--; if (depth < 0) fail(label + '括号不匹配'); checked += c; continue }
      if (/[A-Za-z0-9_\s,.]/.test(c)) { checked += c; continue }
      fail(label + '含非法字符「' + c + '」')
    }
    if (q) fail(label + '引号未闭合')
    if (depth !== 0) fail(label + '括号不匹配')
    // 折叠引号外的多余空白，保留引号内的原始内容
    let out = '', inQ = false, prevSpace = false
    for (let i = 0; i < checked.length; i++) {
      const c = checked[i]
      if (inQ) {
        out += c
        if (c === "'") { if (checked[i + 1] === "'") { out += "'"; i++ } else inQ = false }
        continue
      }
      if (c === "'") { inQ = true; prevSpace = false; out += c; continue }
      if (/\s/.test(c)) { if (!prevSpace && out) out += ' '; prevSpace = true; continue }
      prevSpace = false; out += c
    }
    out = out.trim()
    if (!/^[A-Za-z]/.test(out)) fail(label + '必须以字母开头')
    return out
  }

  function isConstraintStart(word, hasType) {
    const u = word.toUpperCase()
    if (hasType) return CONSTRAINT_STARTERS.has(u)
    return ['NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'REFERENCES', 'CHECK', 'COMMENT', 'CONSTRAINT'].includes(u)
  }

  function readTypePrefix(s, i, label) {
    i = skipWs(s, i)
    const start = i
    let words = 0, sawh = false
    while (i < s.length) {
      const j = skipWs(s, i)
      const c = s[j]
      if (c === '(') { i = findBalancedParen(s, j); sawh = true; continue }
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(j))
      if (!m) break
      if (isConstraintStart(m[0], words > 0 || sawh)) break
      words++; i = j + m[0].length
    }
    if (i === start || words === 0) fail(label + '缺少字段类型')
    return { type: normType(s.slice(start, i), label), end: i }
  }

  function readDefaultExpr(s, i, label) {
    i = skipWs(s, i)
    if (i >= s.length) fail(label + '的 DEFAULT 缺少默认值')
    const start = i
    let depth = 0
    while (i < s.length) {
      const c = s[i]
      if (c === "'" || c === '"' || c === '`' || c === '[') { i = readQuotedEnd(s, i); continue }
      if (c === '(') { depth++; i++; continue }
      if (c === ')') { if (depth === 0) break; depth--; i++; continue }
      if (depth === 0 && (/\s/.test(c) || c === ',')) break
      i++
    }
    const expr = s.slice(start, i).trim()
    if (!expr) fail(label + '的 DEFAULT 缺少默认值')
    if (depth !== 0) fail(label + '的 DEFAULT 表达式括号不匹配')
    if (expr.length > 120) fail(label + '的 DEFAULT 表达式过长（最多 120 字符）')
    if (expr.includes(';') || expr.includes('--') || expr.includes('/*')) fail(label + '的 DEFAULT 表达式含不允许的字符')
    return { expr, end: i }
  }

  function parseColumnConstraints(s, i, col, label) {
    let pk = false, notNullFlag = false, nullFlag = false
    let unique = false, auto = false, defaultSet = false, refSet = false, checkSet = false
    let commentSet = col.comment !== undefined
    while (true) {
      i = skipWs(s, i)
      while (s[i] === ',') { i++; i = skipWs(s, i) }
      if (i >= s.length) break
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))
      if (!m) fail(label + '的约束无法识别：' + trunc(s.slice(i)))
      const up = m[0].toUpperCase()
      i += m[0].length
      const tryWord = w => {
        const j = skipWs(s, i)
        const mm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(j))
        if (mm && mm[0].toUpperCase() === w) { i = j + mm[0].length; return true }
        return false
      }
      const needWord = w => { if (!tryWord(w)) fail(label + '的 ' + w + ' 约束写法不正确') }

      if (up === 'CONSTRAINT') {
        const r = readIdent(s, i, label + '的约束名'); i = r.end; continue
      }
      if (up === 'PRIMARY' || up === 'PK') {
        if (up === 'PRIMARY') needWord('KEY')
        if (pk) fail(label + '重复声明 PRIMARY KEY')
        if (nullFlag) fail(label + '不能同时声明 NULL 与 PRIMARY KEY')
        pk = true; col.primary = true; continue
      }
      if (up === 'NOT') {
        needWord('NULL')
        if (nullFlag) fail(label + '不能同时声明 NULL 与 NOT NULL')
        notNullFlag = true; continue
      }
      if (up === 'NULL') {
        if (pk || notNullFlag) fail(label + '的 NULL 与 NOT NULL/PRIMARY KEY 冲突')
        nullFlag = true; continue
      }
      if (up === 'UNIQUE') {
        tryWord('KEY')
        if (unique) fail(label + '重复声明 UNIQUE')
        unique = true; col.unique = true; continue
      }
      if (up === 'AUTO_INCREMENT' || up === 'AUTOINCREMENT') {
        if (auto) fail(label + '重复声明自增')
        auto = true; continue
      }
      if (up === 'DEFAULT') {
        if (defaultSet) fail(label + '重复声明 DEFAULT')
        const r = readDefaultExpr(s, i, label)
        col.defaultExpr = r.expr; defaultSet = true; i = r.end; continue
      }
      if (up === 'REFERENCES') {
        if (refSet) fail(label + '重复声明 REFERENCES')
        const t = readIdent(s, i, label + '的 REFERENCES 表名'); i = skipWs(s, t.end)
        if (s[i] !== '(') fail(label + '的 REFERENCES 仅支持 表(列) 形式')
        const c = readIdent(s, i + 1, label + '的 REFERENCES 列名'); i = skipWs(s, c.end)
        if (s[i] !== ')') fail(label + '的 REFERENCES 仅支持单列 表(列) 形式')
        i++
        col.references = { table: t.value, column: c.value }; refSet = true; continue
      }
      if (up === 'CHECK') {
        if (checkSet) fail(label + '重复声明 CHECK')
        i = skipWs(s, i)
        if (s[i] !== '(') fail(label + '的 CHECK 必须写成 CHECK (条件)')
        const e = findBalancedParen(s, i)
        const inner = s.slice(i + 1, e - 1).trim()
        if (!inner) fail(label + '的 CHECK 条件不能为空')
        if (inner.includes(';') || inner.includes('--') || inner.includes('/*')) fail(label + '的 CHECK 条件含不允许的字符')
        if (inner.length > 200) fail(label + '的 CHECK 条件过长（最多 200 字符）')
        col.check = inner; checkSet = true; i = e; continue
      }
      if (up === 'COMMENT') {
        i = skipWs(s, i)
        if (s[i] !== "'") fail(label + '的 COMMENT 必须使用单引号字符串')
        const e = readQuotedEnd(s, i)
        if (commentSet !== false) {
          if (col.comment !== undefined) fail(label + '重复声明 COMMENT')
        }
        commentSet = true
        col.comment = s.slice(i + 1, e - 1).replace(/''/g, "'")
        i = e; continue
      }
      fail(label + '的约束「' + m[0] + '」不受支持（支持 PRIMARY KEY、NOT NULL、NULL、UNIQUE、DEFAULT、AUTO_INCREMENT、REFERENCES 表(列)、CHECK、COMMENT）')
    }
    if (pk) { col.primary = true; col.notNull = true } else { col.primary = false; col.notNull = notNullFlag }
    col.autoInc = auto
    if (col.comment === undefined) col.comment = undefined
    return col
  }

  function parseColumnDef(def, label) {
    const r = readIdent(def, 0, label + '的字段名')
    const name = r.value
    const t = readTypePrefix(def, r.end, label + '字段 ' + name)
    const col = {
      name, type: t.type, notNull: false, primary: false, unique: false, autoInc: false,
      defaultExpr: null, references: null, check: null, comment: undefined
    }
    parseColumnConstraints(def.slice(t.end), 0, col, label + '字段 ' + name)
    return col
  }

  function parseFieldLine(line, lineLabel) {
    const cells = String(line).split(/[|｜]/).map(x => x.trim())
    if (cells.length < 2 || cells.length > 4) fail(lineLabel + '格式应为 字段名|类型|约束|注释（后两项可省略，内容中不要出现竖线 |）')
    const name = ident(cells[0], lineLabel + '字段名')
    const type = normType(cells[1], lineLabel + '字段 ' + name + ' 的类型')
    const col = {
      name, type, notNull: false, primary: false, unique: false, autoInc: false,
      defaultExpr: null, references: null, check: null, comment: undefined
    }
    if (cells[2]) parseColumnConstraints(cells[2], 0, col, lineLabel + '字段 ' + name)
    if (cells[3]) {
      const c = oneLine(cells[3])
      if (c) {
        if (col.comment !== undefined) fail(lineLabel + '字段 ' + name + ' 的注释重复：第四列与 COMMENT 只能写一处')
        col.comment = c
      }
    }
    return col
  }

  function checkUniqueNames(cols) {
    const seen = new Set()
    for (const c of cols) {
      if (seen.has(c.name)) fail('字段名重复：' + c.name)
      seen.add(c.name)
    }
  }

  function parseParenIdentList(text, label) {
    const t = String(text).trim()
    if (t[0] !== '(') fail(label + '应写成 (列1, 列2)')
    const e = findBalancedParen(t, 0)
    if (t.slice(e).trim()) fail(label + '括号后存在多余内容')
    return parseIdentCsv(t.slice(1, e - 1), label + '中的列')
  }

  function parseIdentCsv(text, label) {
    const t = String(text ?? '').trim()
    if (!t) fail(label + '不能为空')
    const parts = splitTopLevel(t, ',', label)
    const out = []
    for (const p of parts) {
      if (!p) fail(label + '存在空项，请检查多余逗号')
      const r = readIdent(p, 0, label)
      if (p.slice(r.end).trim()) fail(label + '不合法：' + trunc(p))
      out.push(r.value)
    }
    return out
  }

  // 解析单条 CREATE TABLE，返回 {name, tableComment, columns, primaryKey, tableConstraints}
  function parseDdl(source) {
    const clean = removeComments(source).trim()
    if (!clean) fail('请输入 CREATE TABLE 建表语句')
    const m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*)\)\s*;?\s*$/i.exec(clean)
    if (!m) fail('仅支持单条 CREATE TABLE 表名 (字段定义...) 语句，不支持表选项、AS SELECT、分区或其它语句')
    const name = ident(unquoteIdent(m[1]), '表名')
    const rawItems = splitTopLevel(m[2], ',', 'CREATE TABLE 字段定义')
    if (!rawItems.length || rawItems.some(x => !x.trim())) fail('CREATE TABLE 中存在空的字段定义（请检查多余逗号）')
    if (rawItems.length > 260) fail('字段或约束定义过多（最多约 200 项），请精简')
    const columns = [], extra = [], pendingRefs = [], pendingUnique = []
    let tablePk = null
    for (let idx = 0; idx < rawItems.length; idx++) {
      const raw = rawItems[idx].trim()
      let item = raw
      const label = '第 ' + (idx + 1) + ' 个定义'
      if (/^CONSTRAINT\b/i.test(item)) {
        const rest = item.replace(/^CONSTRAINT\s+/i, '')
        const r = readIdent(rest, 0, label + '的约束名')
        item = rest.slice(r.end).trim()
        if (!item) fail(label + '的 CONSTRAINT 缺少约束内容')
      }
      if (/^PRIMARY\s+KEY\b/i.test(item)) {
        if (tablePk) fail('PRIMARY KEY 重复声明')
        tablePk = parseParenIdentList(item.replace(/^PRIMARY\s+KEY\s*/i, ''), 'PRIMARY KEY')
        continue
      }
      if (/^FOREIGN\s+KEY\b/i.test(item)) {
        const fm = /^FOREIGN\s+KEY\s*\(([^()]*)\)\s*REFERENCES\s+("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/i.exec(item)
        if (!fm) fail(label + '的外键定义无法解析（仅支持 FOREIGN KEY (列) REFERENCES 表(列)）')
        const kids = parseIdentCsv(fm[1], '外键列')
        const parent = ident(unquoteIdent(fm[2]), '外键引用表')
        const pcols = parseIdentCsv(fm[3], '外键引用列')
        if (kids.length !== pcols.length) fail(label + '的外键列数与引用列数不一致')
        if (kids.length === 1) pendingRefs.push({ child: kids[0], table: parent, column: pcols[0], label })
        else extra.push(raw)
        continue
      }
      if (/^UNIQUE\b/i.test(item)) {
        const um = /^UNIQUE(?:\s+(?:KEY|INDEX))?(?:\s+("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*))?\s*\(([^()]*)\)$/i.exec(item)
        if (!um) { extra.push(raw); continue }
        const ucols = parseIdentCsv(um[2], '唯一约束列')
        if (ucols.length === 1) pendingUnique.push({ col: ucols[0], label })
        else extra.push(raw)
        continue
      }
      if (/^(CHECK|KEY|INDEX|FULLTEXT|SPATIAL)\b/i.test(item)) { extra.push(raw); continue }
      columns.push(parseColumnDef(item, label))
    }
    if (!columns.length) fail('CREATE TABLE 中至少需要一个字段')
    if (columns.length > 200) fail('字段数量最多 200 个')
    checkUniqueNames(columns)
    const inlinePk = columns.filter(c => c.primary).map(c => c.name)
    if (tablePk && inlinePk.length) fail('主键重复声明：不能同时使用列级 PRIMARY KEY 与表级 PRIMARY KEY')
    const pk = tablePk || inlinePk
    if (new Set(pk).size !== pk.length) fail('PRIMARY KEY 中列名重复')
    const byName = new Map(columns.map(c => [c.name, c]))
    for (const p of pk) {
      if (!byName.has(p)) fail('PRIMARY KEY 引用了不存在的字段：' + p)
      byName.get(p).primary = true
      byName.get(p).notNull = true
    }
    for (const c of columns) if (!pk.includes(c.name)) c.primary = false
    for (const u of pendingUnique) {
      const c = byName.get(u.col)
      if (!c) fail(u.label + '的唯一约束引用了不存在的字段：' + u.col)
      if (c.unique) fail('字段 ' + u.col + ' 的 UNIQUE 约束重复')
      c.unique = true
    }
    for (const r of pendingRefs) {
      const c = byName.get(r.child)
      if (!c) fail(r.label + '的外键引用了不存在的字段：' + r.child)
      if (c.references) fail('字段 ' + r.child + ' 的外键约束重复')
      c.references = { table: r.table, column: r.column }
    }
    return { name, tableComment: '', columns, primaryKey: pk, tableConstraints: extra }
  }

  function parseSpec(source) {
    const rows = txt(source).split('\n').map(x => x.trim()).filter(Boolean)
    if (!rows.length) fail('请输入表定义：首行 表名|表说明，其后每行 字段名|类型|约束|注释')
    const head = rows[0].split(/[|｜]/).map(x => x.trim())
    if (head.length > 2) fail('首行格式应为 表名|表说明（说明可省略）')
    const table = ident(head[0], '表名')
    const tableComment = head[1] ? oneLine(head[1]) : ''
    const columns = rows.slice(1).map((line, i) => parseFieldLine(line, '第 ' + (i + 2) + ' 行'))
    if (!columns.length) fail('至少填写一个字段（首行表名之后每行一个字段）')
    if (columns.length > 200) fail('字段数量最多 200 个')
    checkUniqueNames(columns)
    return { name: table, tableComment, columns, primaryKey: columns.filter(c => c.primary).map(c => c.name), tableConstraints: [] }
  }

  function renderCol(c, inlinePk) {
    let s = c.name + ' ' + c.type
    if (c.notNull || inlinePk) s += ' NOT NULL'
    if (c.defaultExpr !== null && c.defaultExpr !== undefined) s += ' DEFAULT ' + c.defaultExpr
    if (inlinePk) s += ' PRIMARY KEY'
    if (c.unique) s += ' UNIQUE'
    if (c.autoInc) s += ' AUTO_INCREMENT'
    if (c.references) s += ' REFERENCES ' + c.references.table + '(' + c.references.column + ')'
    if (c.check !== null && c.check !== undefined) s += ' CHECK (' + c.check + ')'
    if (c.comment !== undefined && c.comment !== null && String(c.comment).length) s += ' COMMENT ' + quoteStr(oneLine(c.comment))
    return s
  }

  function renderCreate(t) {
    const pk = Array.isArray(t.primaryKey) && t.primaryKey.length ? t.primaryKey.slice() : t.columns.filter(c => c.primary).map(c => c.name)
    const composite = pk.length > 1
    const lines = []
    if (t.tableComment) lines.push('-- 表说明：' + oneLine(t.tableComment))
    lines.push('CREATE TABLE ' + t.name + ' (')
    const items = t.columns.map(c => '  ' + renderCol(Object.assign({}, c, { primary: false, notNull: c.notNull || pk.includes(c.name) }), !composite && pk[0] === c.name))
    if (composite) items.push('  PRIMARY KEY (' + pk.join(', ') + ')')
    for (const x of t.tableConstraints || []) items.push('  ' + oneLine(x))
    lines.push(items.map((x, i) => x + (i < items.length - 1 ? ',' : '')).join('\n'))
    lines.push(');')
    return lines.join('\n')
  }

  /* ---------- 通用输入辅助 ---------- */

  function twoSections(source, first, second) {
    const t = txt(source).trim()
    if (!t) fail('输入不能为空：请用空行分隔' + first + '与' + second)
    const parts = t.split(/\n[ \t]*\n+/).map(x => x.trim()).filter(Boolean)
    if (parts.length !== 2) fail('请用空行分隔' + first + '与' + second + '（共两部分，内部不要留空行）')
    return parts
  }

  function splitRule(source, hint) {
    const parts = txt(source).trim().split(/\n[ \t]*---[ \t]*(?=\n|$)/).map(x => x.trim())
    if (parts.length < 2 || parts.some(x => !x)) fail('请用单独一行 --- 分隔' + hint + '（每段都不能为空）')
    return parts
  }

  function parsePlainNames(text, label) {
    const rows = String(text ?? '').split(/[\n,，]+/).map(x => x.trim()).filter(Boolean)
    if (!rows.length) fail(label + '不能为空')
    const out = [], seen = new Set()
    for (const x of rows) {
      const n = ident(x, label)
      if (seen.has(n)) fail(label + '重复：' + n)
      seen.add(n); out.push(n)
    }
    return out
  }

  function parseAssignments(text, label) {
    const out = [], seen = new Set()
    const rows = String(text ?? '').split('\n').map(x => x.trim()).filter(Boolean)
    if (!rows.length) fail(label + '不能为空')
    for (let i = 0; i < rows.length; i++) {
      const line = rows[i], p = line.indexOf('=')
      if (p < 1 || p === line.length - 1) fail(label + '第 ' + (i + 1) + ' 行应写成 名称=值：' + trunc(line))
      const key = line.slice(0, p).trim(), val = line.slice(p + 1).trim()
      if (!key || !val) fail(label + '第 ' + (i + 1) + ' 行应写成 名称=值：' + trunc(line))
      if (seen.has(key)) fail(label + '中的名称重复：' + key)
      seen.add(key); out.push([key, val])
    }
    return out
  }

  function parseJsonValue(text, label) {
    const t = String(text ?? '').trim()
    if (!t) fail(label + '不能为空')
    try {
      return JSON.parse(t, (k, v) => {
        if (typeof v === 'number' && !Number.isFinite(v)) throw new SyntaxError('non-finite')
        return v
      })
    } catch { fail(label + '不是有效 JSON，请检查引号、逗号、括号、转义或超大数值') }
  }

  function checkExprText(expr, label, max = 160) {
    const t = String(expr ?? '').trim()
    if (!t) fail(label + '不能为空')
    if (t.length > max) fail(label + '过长（最多 ' + max + ' 字符）')
    if (t.includes(';') || t.includes('--') || t.includes('/*') || t.includes('*/')) fail(label + '不能包含分号或注释符号')
    return t
  }

  // CSV 解析：支持双引号转义、字段内逗号/换行，跳过空白记录
  function parseCsv(source, label = 'CSV') {
    const s = txt(source)
    const rows = []
    let row = [], cell = '', i = 0, quoted = false, afterQuote = false
    const endCell = () => { row.push(cell); cell = ''; afterQuote = false }
    const endRow = () => {
      endCell()
      if (!(row.length === 1 && row[0].trim() === '')) rows.push(row)
      row = []
    }
    while (i < s.length) {
      const c = s[i]
      if (quoted) {
        if (c === '"') {
          if (s[i + 1] === '"') { cell += '"'; i += 2; continue }
          quoted = false; afterQuote = true; i++; continue
        }
        cell += c; i++; continue
      }
      if (afterQuote) {
        if (c === ' ' || c === '\t') { i++; continue }
        if (c === ',') { endCell(); i++; continue }
        if (c === '\n') { endRow(); i++; continue }
        fail(label + '第 ' + (rows.length + 1) + ' 行引号闭合后只能跟逗号或换行')
      }
      if (c === '"' && cell === '') { quoted = true; i++; continue }
      if (c === ',') { endCell(); i++; continue }
      if (c === '\n') { endRow(); i++; continue }
      cell += c; i++
    }
    if (quoted) fail(label + '存在未闭合的双引号')
    if (cell !== '' || row.length || afterQuote) endRow()
    return rows
  }

  /* ---------- SQL 字面量转换 ---------- */

  const CANON_NUM = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

  function cellToSql(cell) {
    const raw = String(cell ?? '')
    const t = raw.trim(), u = t.toUpperCase()
    if (t === '' || u === 'NULL') return 'NULL'
    if (u === 'TRUE') return 'TRUE'
    if (u === 'FALSE') return 'FALSE'
    if (CANON_NUM.test(t)) return t
    return quoteStr(raw)
  }

  function boolYn(v) { return v ? '是' : '否' }

  /* ================= 1. 建表语句生成 ================= */
  add('sqltext-create-table', 'dev', '建表语句生成',
    '把简洁表定义转为 CREATE TABLE。首行填 表名|表说明，其后每行 字段名|类型|约束|注释（后两项可省略）。约束支持 PRIMARY KEY/PK、NOT NULL、NULL、UNIQUE、AUTO_INCREMENT、DEFAULT 值、REFERENCES 表(列)、CHECK (条件)、COMMENT \'注释\'；标识符限字母数字下划线且最长 60 字符；约束与注释中不能出现竖线 |；注释用 MySQL 风格 COMMENT，自动递增等其他方言差异请自行核对；不执行 SQL',
    `users | 用户表
id | BIGINT | PK AUTO_INCREMENT | 用户编号
name | VARCHAR(50) | NOT NULL | 姓名
email | VARCHAR(120) | UNIQUE | 邮箱
status | VARCHAR(16) | NOT NULL DEFAULT 'active' | 状态
age | INT | CHECK (age >= 0) | 年龄
tenant_id | BIGINT | REFERENCES tenants(id) | 所属租户
created_at | TIMESTAMP | NOT NULL DEFAULT CURRENT_TIMESTAMP | 创建时间`, {
    '处理': s => renderCreate(parseSpec(s))
  })

  /* ================= 2. 字段清单提取 ================= */
  function columnFlagText(c) {
    const parts = []
    if (c.primary) parts.push('主键')
    if (c.notNull) parts.push('非空')
    if (c.unique) parts.push('唯一')
    if (c.autoInc) parts.push('自增')
    if (c.defaultExpr !== null && c.defaultExpr !== undefined) parts.push('默认 ' + c.defaultExpr)
    if (c.references) parts.push('外键→' + c.references.table + '(' + c.references.column + ')')
    if (c.check !== null && c.check !== undefined) parts.push('检查 ' + c.check)
    if (c.comment !== undefined) parts.push('注释 ' + c.comment)
    return parts.join('，')
  }

  add('sqltext-columns', 'dev', '字段清单提取',
    '解析单条 CREATE TABLE，逐行列出字段序号、类型、主键/非空/唯一/自增、默认值、单列外键、CHECK 与注释，并在首行汇总主键。仅支持 CREATE TABLE 表名(字段定义...)（可带 IF NOT EXISTS 与结尾分号）；不解析表选项、ALTER、多表脚本，也不求值 CHECK；表级复合外键/复合唯一等只原样列在末尾',
    `CREATE TABLE orders (
  id BIGINT NOT NULL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  amount DECIMAL(10, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT '订单状态',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, created_at)
);`, {
    '处理': s => {
      const t = parseDdl(s)
      const head = '表 ' + t.name + '：共 ' + t.columns.length + ' 个字段' + (t.primaryKey.length ? '，主键：' + t.primaryKey.join('、') : '，无主键')
      const rows = t.columns.map((c, i) => {
        const f = columnFlagText(c)
        return (i + 1) + '. ' + c.name + ' ' + c.type + (f ? '：' + f : '')
      })
      if (t.tableConstraints.length) rows.push('表级约束：' + t.tableConstraints.join('；'))
      return [head, ...rows].join('\n')
    }
  })

  /* ================= 3. 批量新增字段 ================= */
  add('sqltext-add-column', 'dev', '批量新增字段',
    '上半部分粘贴原 CREATE TABLE，空行后每行一个新增字段（字段名|类型|约束|注释，格式同建表工具）。输出逐条 ALTER TABLE ... ADD COLUMN；字段名与表中已有字段重复会报错；只生成语句，不迁移数据、不支持 FIRST/AFTER 指定列位置，给非空列新增字段时请自行准备默认值；若表已声明主键又在新字段上写 PRIMARY KEY，多数数据库执行会报错，请先评估',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL
);

phone | VARCHAR(20) | UNIQUE | 手机号
level | INT | NOT NULL DEFAULT 1 | 等级
note | VARCHAR(200) | | 备注`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '新增字段定义')
      const t = parseDdl(ddl)
      const rows = body.split('\n').map(x => x.trim()).filter(Boolean)
      if (!rows.length) fail('新增字段定义不能为空')
      if (rows.length > 100) fail('一次最多新增 100 个字段')
      const cols = rows.map((line, i) => parseFieldLine(line, '新增字段第 ' + (i + 1) + ' 行'))
      checkUniqueNames(cols)
      const names = new Set(t.columns.map(c => c.name))
      for (const c of cols) {
        if (names.has(c.name)) fail('表中已存在字段：' + c.name)
        names.add(c.name)
      }
      return cols.map(c => 'ALTER TABLE ' + t.name + ' ADD COLUMN ' + renderCol(c, c.primary) + ';').join('\n')
    }
  })

  /* ================= 4. 批量删除字段 ================= */
  add('sqltext-drop-column', 'dev', '批量删除字段',
    '上半部分粘贴原 CREATE TABLE，空行后填写要删除的字段名（逗号或换行分隔）。输出逐条 ALTER TABLE ... DROP COLUMN；要求字段都存在且至少保留一个字段；删除主键字段会在末尾加风险提示；只生成文本，不会备份或迁移数据',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  legacy_code VARCHAR(20),
  obsolete_flag TINYINT
);

legacy_code, obsolete_flag`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '待删除字段名')
      const t = parseDdl(ddl)
      const names = parsePlainNames(body, '待删除字段名')
      const byName = new Map(t.columns.map(c => [c.name, c]))
      for (const n of names) if (!byName.has(n)) fail('表中不存在字段：' + n)
      if (names.length >= t.columns.length) fail('不能删除全部字段，至少保留一个字段')
      const out = names.map(n => 'ALTER TABLE ' + t.name + ' DROP COLUMN ' + n + ';')
      const hit = names.filter(n => t.primaryKey.includes(n))
      if (hit.length) out.push('-- 注意：字段 ' + hit.join('、') + ' 属于主键，删除前请评估约束、索引与数据归档。')
      return out.join('\n')
    }
  })

  /* ================= 5. 字段重命名 ================= */
  add('sqltext-rename-column', 'dev', '字段重命名',
    '上半部分粘贴原 CREATE TABLE，空行后每行一组 旧名=新名。输出 ALTER TABLE ... RENAME COLUMN ...；旧名必须存在，新名不能与其它字段冲突（支持互换但整体结果不得重名），新旧相同会报错；只生成语句，不更新视图、存储过程或应用代码',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  mail VARCHAR(120)
);

name = full_name
mail = email`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '重命名规则（每行 旧名=新名）')
      const t = parseDdl(ddl)
      const pairs = parseAssignments(body, '重命名规则')
      const byName = new Map(t.columns.map(c => [c.name, c]))
      const mapping = new Map()
      for (const [o, v] of pairs) {
        ident(o, '旧字段名'); const n = ident(v, '新字段名')
        if (!byName.has(o)) fail('表中不存在字段：' + o)
        if (o === n) fail('字段新旧名称相同，无需重命名：' + o)
        mapping.set(o, n)
      }
      const result = new Map()
      for (const c of t.columns) {
        const nn = mapping.get(c.name) || c.name
        if (result.has(nn)) fail('重命名后字段名冲突：' + nn)
        result.set(nn, c.name)
      }
      return pairs.map(([o, v]) => 'ALTER TABLE ' + t.name + ' RENAME COLUMN ' + o + ' TO ' + ident(v, '新字段名') + ';').join('\n')
    }
  })

  /* ================= 6. 字段类型修改 ================= */
  add('sqltext-change-type', 'dev', '字段类型修改',
    '上半部分粘贴原 CREATE TABLE，空行后每行一组 字段名=新类型（如 amount=DECIMAL(12, 2)）。输出 PostgreSQL 风格的 ALTER TABLE ... ALTER COLUMN ... TYPE ...；字段须存在且新旧类型不能相同。不包含 USING 转换表达式，不校验默认值/约束/索引兼容性，其它数据库请按方言改写后再执行',
    `CREATE TABLE products (
  id BIGINT NOT NULL PRIMARY KEY,
  price DECIMAL(10, 2) NOT NULL,
  title VARCHAR(80)
);

price = DECIMAL(12, 2)
title = VARCHAR(200)`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '类型修改规则（每行 字段=新类型）')
      const t = parseDdl(ddl)
      const pairs = parseAssignments(body, '类型修改规则')
      const byName = new Map(t.columns.map(c => [c.name, c]))
      const out = []
      for (const [k, v] of pairs) {
        const name = ident(k, '字段名')
        if (!byName.has(name)) fail('表中不存在字段：' + name)
        const nt = normType(v, '字段 ' + name + ' 的新类型')
        const old = normType(byName.get(name).type, '字段 ' + name + ' 的原类型')
        if (old.toLowerCase() === nt.toLowerCase()) fail('字段 ' + name + ' 新旧类型相同，无需修改')
        out.push('ALTER TABLE ' + t.name + ' ALTER COLUMN ' + name + ' TYPE ' + nt + ';')
      }
      return out.join('\n')
    }
  })

  /* ================= 7. 字段注释语句 ================= */
  add('sqltext-column-comment', 'dev', '字段注释语句',
    '上半部分粘贴 CREATE TABLE，空行后每行一组 字段名=注释文字（可含等号，按第一个等号拆分）。逐条输出 COMMENT ON COLUMN 表.字段 IS \'注释\';（PostgreSQL/Oracle 风格）；字段须存在，注释不能为空，单引号会自动双写。MySQL 请改用 COMMENT 子句，不支持表注释或整表注释脚本',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active'
);

name = 用户姓名（必填）
status = 状态：active=启用, disabled=停用
id = 用户编号`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '注释规则（每行 字段=注释）')
      const t = parseDdl(ddl)
      const pairs = parseAssignments(body, '注释规则')
      const names = new Set(t.columns.map(c => c.name))
      return pairs.map(([k, v]) => {
        const name = ident(k, '字段名')
        if (!names.has(name)) fail('表中不存在字段：' + name)
        return 'COMMENT ON COLUMN ' + t.name + '.' + name + ' IS ' + quoteStr(v) + ';'
      }).join('\n')
    }
  })

  /* ================= 8. 主键约束语句 ================= */
  add('sqltext-primary-key', 'dev', '主键约束语句',
    '上半部分粘贴 CREATE TABLE，空行后填写主键字段名（逗号或换行分隔，多个字段为复合主键）。输出 ALTER TABLE 表 ADD CONSTRAINT pk_表 PRIMARY KEY (字段...); 原表已声明主键时拒绝重复添加；只校验字段存在性，不检查字段是否已有重复值或空值；约束名固定为 pk_表名',
    `CREATE TABLE user_roles (
  user_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

user_id, role_id`, {
    '处理': s => {
      const [ddl, body] = twoSections(s, 'CREATE TABLE', '主键字段名')
      const t = parseDdl(ddl)
      const names = parsePlainNames(body, '主键字段名')
      if (t.primaryKey.length) fail('该表已声明主键（' + t.primaryKey.join('、') + '），无需重复添加')
      const exists = new Set(t.columns.map(c => c.name))
      for (const n of names) if (!exists.has(n)) fail('表中不存在字段：' + n)
      const cname = 'pk_' + t.name
      if (cname.length > 60) fail('约束名过长（最多 60 字符），请缩短表名')
      return 'ALTER TABLE ' + t.name + ' ADD CONSTRAINT ' + cname + ' PRIMARY KEY (' + names.join(', ') + ');'
    }
  })

  /* ================= 9. 外键约束语句 ================= */
  add('sqltext-foreign-key', 'dev', '外键约束语句',
    '首行配置：子表|子字段(逗号分隔)|父表|父字段(逗号分隔)|约束名(可省)，空行后粘贴子表 CREATE TABLE。输出 ALTER TABLE 子表 ADD CONSTRAINT ... FOREIGN KEY (...) REFERENCES 父表 (...); 要求子字段与父字段数量一致且子字段确实存在于子表；不检查父表结构与数据类型、不校验存量数据；约束名省略时生成 fk_子表_子字段并限 60 字符',
    `orders | user_id, tenant_id | users | id, tenant_id | fk_orders_user

CREATE TABLE orders (
  id BIGINT NOT NULL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  tenant_id BIGINT NOT NULL,
  amount DECIMAL(10, 2) NOT NULL
);`, {
    '处理': s => {
      const [cfg, ddl] = twoSections(s, '外键配置', '子表 CREATE TABLE')
      const p = cfg.split(/[|｜]/).map(x => x.trim())
      if (p.length < 4 || p.length > 5) fail('首行格式应为 子表|子字段|父表|父字段|约束名（约束名可省略）')
      const child = ident(p[0], '子表名'), parent = ident(p[2], '父表名')
      const parseCols = (text, label) => {
        const a = text.split(/[,，]/).map(x => x.trim())
        if (!a.length || a.some(x => !x)) fail(label + '不能为空，也不能有连续逗号')
        const out = [], seen = new Set()
        for (const x of a) {
          const n = ident(x, label)
          if (seen.has(n)) fail(label + '重复：' + n)
          seen.add(n); out.push(n)
        }
        if (out.length > 8) fail(label + '最多 8 个')
        return out
      }
      const kids = parseCols(p[1], '子字段')
      const pcols = parseCols(p[3], '父字段')
      if (kids.length !== pcols.length) fail('子字段有 ' + kids.length + ' 个，父字段有 ' + pcols.length + ' 个，数量必须一致')
      const cname = p[4] ? ident(p[4], '约束名') : 'fk_' + child + '_' + kids.join('_')
      if (cname.length > 60) fail('约束名过长（最多 60 字符），请在首行第五项指定较短名称')
      const t = parseDdl(ddl)
      if (t.name !== child) fail('配置的子表 ' + child + ' 与 CREATE TABLE 的表名 ' + t.name + ' 不一致')
      const exists = new Set(t.columns.map(c => c.name))
      for (const k of kids) if (!exists.has(k)) fail('子表 ' + child + ' 中不存在字段：' + k)
      return 'ALTER TABLE ' + child + ' ADD CONSTRAINT ' + cname + ' FOREIGN KEY (' + kids.join(', ') + ') REFERENCES ' + parent + ' (' + pcols.join(', ') + ');'
    }
  })

  /* ================= 10/11. 唯一索引与普通索引 ================= */
  function buildIndex(source, unique) {
    const [cfg, ddl] = twoSections(source, '索引配置', 'CREATE TABLE')
    const p = cfg.split(/[|｜]/).map(x => x.trim())
    if (p.length !== 3) fail('首行格式应为 表名|索引名(可省)|字段列表，例如 users|idx_users_email|email, tenant_id')
    const table = ident(p[0], '表名')
    const cols = parsePlainNames(p[2], '索引字段')
    if (cols.length > 10) fail('索引字段最多 10 个')
    const prefix = unique ? 'uk_' : 'idx_'
    const name = p[1] ? ident(p[1], '索引名') : prefix + table + '_' + cols.join('_')
    if (name.length > 60) fail('索引名过长（最多 60 字符），请在首行第二项指定较短索引名')
    const t = parseDdl(ddl)
    if (t.name !== table) fail('配置的表名 ' + table + ' 与 CREATE TABLE 表名 ' + t.name + ' 不一致')
    const exists = new Set(t.columns.map(c => c.name))
    for (const c of cols) if (!exists.has(c)) fail('表中不存在字段：' + c)
    return 'CREATE ' + (unique ? 'UNIQUE ' : '') + 'INDEX ' + name + ' ON ' + table + ' (' + cols.join(', ') + ');'
  }

  add('sqltext-unique-index', 'dev', '唯一索引语句',
    '首行配置 表名|索引名(可省略)|字段列表，空行后粘贴该表 CREATE TABLE。输出 CREATE UNIQUE INDEX ... ON 表 (字段...); 校验表名一致且字段存在；索引名省略时按 uk_表_字段 生成，名称最长 60 字符；只生成语句，不检查存量数据是否有重复值或 NULL 语义',
    `users | idx_users_tenant_email | tenant_id, email

CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  email VARCHAR(120) NOT NULL
);`, {
    '处理': s => buildIndex(s, true)
  })

  add('sqltext-index', 'dev', '普通索引语句',
    '首行配置 表名|索引名(可省略)|字段列表，空行后粘贴该表 CREATE TABLE。输出普通索引 CREATE INDEX ... ON 表 (字段...); 校验表名一致且字段存在；索引名省略时按 idx_表_字段 生成，名称最长 60 字符；不支持表达式索引、部分索引、USING 方法或 INCLUDE 列',
    `orders | idx_orders_status_created | status, created_at

CREATE TABLE orders (
  id BIGINT NOT NULL PRIMARY KEY,
  status VARCHAR(16) NOT NULL,
  created_at TIMESTAMP NOT NULL,
  amount DECIMAL(10, 2) NOT NULL
);`, {
    '处理': s => buildIndex(s, false)
  })

  /* ================= 12. DDL 转 JSON 元数据 ================= */
  add('sqltext-to-json', 'dev', 'DDL 转 JSON 元数据',
    '把单条 CREATE TABLE 转为结构化 JSON：表名、主键数组、字段数组（名称、类型、非空、主键、唯一、自增、默认表达式、单列外键、CHECK、注释）以及未能拆分的表级约束原文。仅解析 CREATE TABLE；不解析表选项/索引/注释掉的表说明，不推断外键父表字段的存在性',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL COMMENT '姓名',
  email VARCHAR(120) UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  tenant_id BIGINT REFERENCES tenants(id)
);`, {
    '处理': s => {
      const t = parseDdl(s)
      return JSON.stringify({
        table: t.name,
        primaryKey: t.primaryKey,
        columns: t.columns.map(c => ({
          name: c.name, type: c.type, notNull: c.notNull, primary: c.primary, unique: c.unique,
          autoIncrement: c.autoInc, default: c.defaultExpr === undefined ? null : c.defaultExpr,
          references: c.references || null, check: c.check === undefined ? null : c.check,
          comment: c.comment === undefined ? null : c.comment
        })),
        tableConstraints: t.tableConstraints
      }, null, 2)
    }
  })

  /* ================= 13. JSON 元数据转建表 ================= */
  add('sqltext-from-json', 'dev', 'JSON 元数据转建表',
    '把 sqltext-to-json 风格的 JSON 对象转为 CREATE TABLE。顶层支持 table、columns（name/type 必填）、primaryKey、tableConstraints、tableComment；字段可选 notNull、primary、unique、autoIncrement、default、references:{table,column}、check、comment。primaryKey 与字段 primary 标记不一致会报错；默认值/检查表达式按文本写入，不验证数据库兼容性',
    `{
  "table": "articles",
  "tableComment": "文章表",
  "primaryKey": ["id"],
  "columns": [
    {"name": "id", "type": "BIGINT", "primary": true},
    {"name": "title", "type": "VARCHAR(120)", "notNull": true, "comment": "标题"},
    {"name": "status", "type": "VARCHAR(16)", "notNull": true, "default": "'draft'", "check": "status IN ('draft', 'published')"},
    {"name": "views", "type": "INT", "notNull": true, "default": "0"},
    {"name": "author_id", "type": "BIGINT", "references": {"table": "users", "column": "id"}}
  ],
  "tableConstraints": ["UNIQUE (title, author_id)"]
}`, {
    '处理': s => {
      const o = parseJsonValue(s, 'JSON 元数据')
      if (!isObj(o)) fail('JSON 元数据根节点必须是对象')
      const table = ident(o.table, '表名 table')
      if (!Array.isArray(o.columns) || !o.columns.length) fail('columns 必须是非空数组')
      if (o.columns.length > 200) fail('columns 最多 200 个字段')
      const bool = (v, label) => { if (v === undefined) return false; if (typeof v !== 'boolean') fail(label + ' 必须是布尔值 true/false'); return v }
      const cols = o.columns.map((c, i) => {
        if (!isObj(c)) fail('columns 第 ' + (i + 1) + ' 项必须是对象')
        const name = ident(c.name, 'columns 第 ' + (i + 1) + ' 项 name')
        const type = normType(c.type, '字段 ' + name + ' 的 type')
        const col = {
          name, type, notNull: bool(c.notNull, '字段 ' + name + ' 的 notNull'),
          primary: bool(c.primary, '字段 ' + name + ' 的 primary'),
          unique: bool(c.unique, '字段 ' + name + ' 的 unique'),
          autoInc: bool(c.autoIncrement, '字段 ' + name + ' 的 autoIncrement'),
          defaultExpr: null, references: null, check: null, comment: undefined
        }
        if (c.default !== undefined && c.default !== null && c.default !== '') {
          if (typeof c.default !== 'string' && typeof c.default !== 'number') fail('字段 ' + name + ' 的 default 必须是字符串、数字或 null')
          const v = String(c.default).trim()
          checkExprText(v, '字段 ' + name + ' 的 default', 120); col.defaultExpr = v
        }
        if (c.references !== undefined && c.references !== null) {
          if (!isObj(c.references)) fail('字段 ' + name + ' 的 references 必须是 {table, column} 对象')
          col.references = { table: ident(c.references.table, '字段 ' + name + ' 的 references.table'), column: ident(c.references.column, '字段 ' + name + ' 的 references.column') }
        }
        if (c.check !== undefined && c.check !== null && c.check !== '') {
          if (typeof c.check !== 'string') fail('字段 ' + name + ' 的 check 必须是字符串')
          col.check = checkExprText(c.check, '字段 ' + name + ' 的 check', 200)
        }
        if (c.comment !== undefined && c.comment !== null && c.comment !== '') {
          if (typeof c.comment !== 'string') fail('字段 ' + name + ' 的 comment 必须是字符串或 null')
          col.comment = oneLine(c.comment)
        }
        return col
      })
      checkUniqueNames(cols)
      const derived = cols.filter(c => c.primary).map(c => c.name)
      if (o.primaryKey !== undefined) {
        if (!Array.isArray(o.primaryKey)) fail('primaryKey 必须是字符串数组')
        const given = o.primaryKey.map((x, i) => ident(x, 'primaryKey 第 ' + (i + 1) + ' 项'))
        if (new Set(given).size !== given.length) fail('primaryKey 中存在重复字段')
        if (given.join(',') !== derived.join(',')) fail('primaryKey 与字段的 primary 标记不一致，请只保留一种声明方式')
      }
      const pkSet = new Set(derived)
      for (const c of cols) if (pkSet.has(c.name)) c.notNull = true
      let tableConstraints = []
      if (o.tableConstraints !== undefined) {
        if (!Array.isArray(o.tableConstraints)) fail('tableConstraints 必须是字符串数组')
        if (o.tableConstraints.length > 10) fail('tableConstraints 最多 10 项')
        tableConstraints = o.tableConstraints.map((x, i) => {
          if (typeof x !== 'string') fail('tableConstraints 第 ' + (i + 1) + ' 项必须是字符串')
          return checkExprText(oneLine(x), 'tableConstraints 第 ' + (i + 1) + ' 项', 200)
        })
      }
      let tableComment = ''
      if (o.tableComment !== undefined && o.tableComment !== null && o.tableComment !== '') {
        if (typeof o.tableComment !== 'string') fail('tableComment 必须是字符串')
        tableComment = oneLine(o.tableComment)
      }
      return renderCreate({ name: table, tableComment, columns: cols, primaryKey: derived, tableConstraints })
    }
  })

  /* ================= 14. 表结构变更迁移 ================= */
  add('sqltext-migration', 'dev', '表结构变更迁移',
    '上半部分粘贴旧 CREATE TABLE，空行后粘贴新 CREATE TABLE，比较后输出迁移语句。支持新增/删除字段、字段类型、NOT NULL、DEFAULT、COMMENT 与主键变更（PostgreSQL 风格）；表名须一致；主键变更假设旧约束名为 pk_表名；UNIQUE/外键/CHECK/自增及表级约束的变化不自动生成语句，只在末尾以注释提示人工核对；不保证在生产库可直接执行，请先备份并在测试库验证',
    `CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  email VARCHAR(120),
  status VARCHAR(16) NOT NULL DEFAULT 'active'
);

CREATE TABLE users (
  id BIGINT NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(120) UNIQUE,
  phone VARCHAR(20),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT '状态',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);`, {
    '处理': s => {
      const [oldS, newS] = twoSections(s, '旧表 DDL', '新表 DDL')
      const A = parseDdl(oldS), B = parseDdl(newS)
      if (A.name !== B.name) fail('旧表 ' + A.name + ' 与新表 ' + B.name + ' 表名不同，无法生成同表迁移')
      const out = [], notes = []
      const ma = new Map(A.columns.map(c => [c.name, c]))
      const mb = new Map(B.columns.map(c => [c.name, c]))
      for (const c of B.columns) if (!ma.has(c.name)) out.push('ALTER TABLE ' + A.name + ' ADD COLUMN ' + renderCol(c, false) + ';')
      for (const c of A.columns) if (!mb.has(c.name)) out.push('ALTER TABLE ' + A.name + ' DROP COLUMN ' + c.name + ';')
      const normTypeKey = t => normType(t, '类型').toLowerCase().replace(/\s+/g, ' ')
      const normExpr = x => x === null || x === undefined ? '' : String(x).trim().replace(/\s+/g, ' ').toLowerCase()
      const normRef = r => r ? r.table + '(' + r.column + ')' : ''
      for (const b of B.columns) {
        const a = ma.get(b.name)
        if (!a) continue
        const name = b.name
        if (normTypeKey(a.type) !== normTypeKey(b.type)) out.push('ALTER TABLE ' + A.name + ' ALTER COLUMN ' + name + ' TYPE ' + b.type + ';')
        if (a.notNull !== b.notNull) out.push('ALTER TABLE ' + A.name + ' ALTER COLUMN ' + name + (b.notNull ? ' SET NOT NULL;' : ' DROP NOT NULL;'))
        if (normExpr(a.defaultExpr) !== normExpr(b.defaultExpr)) {
          out.push('ALTER TABLE ' + A.name + ' ALTER COLUMN ' + name + (b.defaultExpr !== null ? ' SET DEFAULT ' + b.defaultExpr + ';' : ' DROP DEFAULT;'))
        }
        const ca = a.comment === undefined ? '' : a.comment, cb = b.comment === undefined ? '' : b.comment
        if (ca !== cb) out.push('COMMENT ON COLUMN ' + A.name + '.' + name + ' IS ' + (cb ? quoteStr(cb) : 'NULL') + ';')
        if (a.unique !== b.unique || (a.check || '') !== (b.check || '') || normRef(a.references) !== normRef(b.references)) notes.push('字段 ' + name + ' 的唯一/检查/外键约束有变化，未自动生成语句')
        if (a.autoInc !== b.autoInc) notes.push('字段 ' + name + ' 的自增属性有变化，未自动生成语句')
      }
      if (A.primaryKey.join(',') !== B.primaryKey.join(',')) {
        if (A.primaryKey.length) {
          out.push('-- 主键发生变化：假设旧主键约束名为 pk_' + A.name + '，请按实际名称调整')
          out.push('ALTER TABLE ' + A.name + ' DROP CONSTRAINT pk_' + A.name + ';')
        }
        if (B.primaryKey.length) out.push('ALTER TABLE ' + A.name + ' ADD CONSTRAINT pk_' + B.name + ' PRIMARY KEY (' + B.primaryKey.join(', ') + ');')
      }
      if (A.tableConstraints.join('|') !== B.tableConstraints.join('|')) notes.push('表级约束有变化，请人工核对：' + (B.tableConstraints.length ? B.tableConstraints.join('；') : '新表无表级约束'))
      if (!out.length && !notes.length) return '表结构一致，无需迁移。'
      let result = out.length ? out.join('\n') : '没有可自动生成的迁移语句。'
      if (notes.length) result += '\n\n' + notes.map(n => '-- 注意：' + n).join('\n')
      return result
    }
  })

  /* ================= 15. DDL 规则检查 ================= */
  const RESERVED = new Set(('SELECT FROM WHERE GROUP ORDER BY HAVING LIMIT OFFSET UNION ALL INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX TRIGGER PRIMARY FOREIGN KEY REFERENCES CHECK DEFAULT NULL NOT AND OR AS DISTINCT JOIN INNER LEFT RIGHT FULL OUTER CROSS ON CASE WHEN THEN ELSE END EXISTS IN LIKE BETWEEN IS ASC DESC GRANT REVOKE USER ORDER GROUP').split(' '))

  add('sqltext-lint', 'dev', 'DDL 规则检查',
    '对单条 CREATE TABLE 做启发式静态检查并输出中文清单：未声明主键、常见保留字字段/表名、非整数类型使用 AUTO_INCREMENT、VARCHAR/CHAR 未写长度、主键与唯一冗余、字段缺少注释。仅提示明显问题，不等于数据库语法校验；不检查索引、外键父表、字符集或业务命名规范',
    `CREATE TABLE order (
  id BIGINT NOT NULL PRIMARY KEY,
  order VARCHAR(30) NOT NULL,
  amount INT AUTO_INCREMENT,
  note VARCHAR(100) UNIQUE
);`, {
    '处理': s => {
      const t = parseDdl(s)
      const warns = [], hints = []
      if (!t.primaryKey.length) warns.push('未声明主键')
      if (RESERVED.has(t.name.toUpperCase())) warns.push('表名 ' + t.name + ' 是常见 SQL 保留字，建议加引号或改名')
      const noComment = []
      for (const c of t.columns) {
        if (RESERVED.has(c.name.toUpperCase())) warns.push('字段名 ' + c.name + ' 是常见 SQL 保留字，建议加引号或改名')
        if (c.autoInc && !/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|SERIAL|BIGSERIAL|SMALLSERIAL)\b/i.test(c.type)) warns.push('字段 ' + c.name + ' 使用 AUTO_INCREMENT，但类型 ' + c.type + ' 不是常见整数类型')
        if (/^(?:VARCHAR|NVARCHAR|CHAR|NCHAR|VARBINARY)\b/i.test(c.type) && !/\(/.test(c.type)) hints.push('字段 ' + c.name + ' 的 ' + c.type + ' 未指定长度')
        if (c.primary && c.unique) hints.push('字段 ' + c.name + ' 同时声明主键与 UNIQUE，UNIQUE 冗余')
        if (c.comment === undefined) noComment.push(c.name)
      }
      if (noComment.length) hints.push(noComment.length + ' 个字段缺少注释：' + noComment.join('、'))
      const total = warns.length + hints.length
      if (!total) return '检查通过：未发现明显问题（共 ' + t.columns.length + ' 个字段，主键：' + t.primaryKey.join('、') + '）。'
      const out = ['共发现 ' + total + ' 条问题（警告 ' + warns.length + ' 条，提示 ' + hints.length + ' 条）：']
      for (const x of warns) out.push('[警告] ' + x)
      for (const x of hints) out.push('[提示] ' + x)
      return out.join('\n')
    }
  })

  /* ================= 16. 数据字典 Markdown ================= */
  const mdCell = x => String(x ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

  function colConstraintText(c) {
    const a = []
    if (c.primary) a.push('PRIMARY KEY')
    if (c.unique) a.push('UNIQUE')
    if (c.autoInc) a.push('AUTO_INCREMENT')
    if (c.references) a.push('REFERENCES ' + c.references.table + '(' + c.references.column + ')')
    if (c.check !== null && c.check !== undefined) a.push('CHECK (' + c.check + ')')
    return a.join('；')
  }

  add('sqltext-data-dict', 'dev', '数据字典 Markdown',
    '把单条 CREATE TABLE 转成 Markdown 数据字典：表名、字段数、主键、字段表（序号、字段、类型、必填、约束、默认值、说明）以及表级约束。仅解析 CREATE TABLE，不含索引、外键父表说明或示例数据；Markdown 表格中的竖线与换行会转义，适合粘贴到文档或 README',
    `CREATE TABLE products (
  id BIGINT NOT NULL PRIMARY KEY COMMENT '商品编号',
  sku VARCHAR(32) NOT NULL UNIQUE COMMENT '库存编码',
  title VARCHAR(120) NOT NULL COMMENT '名称',
  price DECIMAL(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0) COMMENT '售价',
  category_id BIGINT REFERENCES categories(id) COMMENT '分类',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);`, {
    '处理': s => {
      const t = parseDdl(s)
      const out = [
        '# ' + t.name + ' 数据字典', '',
        '- 字段数：' + t.columns.length,
        '- 主键：' + (t.primaryKey.length ? t.primaryKey.join('、') : '未声明'), '',
        '| 序号 | 字段 | 类型 | 必填 | 约束 | 默认值 | 说明 |',
        '| ---: | --- | --- | --- | --- | --- | --- |'
      ]
      t.columns.forEach((c, i) => {
        out.push('| ' + (i + 1) + ' | ' + mdCell(c.name) + ' | ' + mdCell(c.type) + ' | ' + (c.notNull ? '是' : '否') + ' | ' + mdCell(colConstraintText(c) || '—') + ' | ' + mdCell(c.defaultExpr !== null && c.defaultExpr !== undefined ? c.defaultExpr : '—') + ' | ' + mdCell(c.comment !== undefined ? c.comment : '—') + ' |')
      })
      if (t.tableConstraints.length) out.push('', '表级约束：' + t.tableConstraints.map(mdCell).join('；'))
      return out.join('\n')
    }
  })

  /* ================= 17. 字段清单 CSV 导出 ================= */
  add('sqltext-columns-csv', 'dev', '字段清单 CSV 导出',
    '把单条 CREATE TABLE 的字段清单导出为 CSV（含表头）：序号、字段名、类型、非空、主键、唯一、自增、默认值、外键、检查约束、注释。布尔值写为“是/否”，含逗号、引号或换行的单元格用双引号包裹；只导出字段级信息，表级复合约束不包含在 CSV 中',
    `CREATE TABLE tickets (
  id BIGINT NOT NULL PRIMARY KEY,
  subject VARCHAR(100) NOT NULL COMMENT '标题, 含逗号',
  priority VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  assignee_id BIGINT REFERENCES users(id),
  resolved_at TIMESTAMP
);`, {
    '处理': s => {
      const t = parseDdl(s)
      const header = ['序号', '字段名', '类型', '非空', '主键', '唯一', '自增', '默认值', '外键', '检查约束', '注释']
      const rows = t.columns.map((c, i) => [
        i + 1, c.name, c.type, boolYn(c.notNull), boolYn(c.primary), boolYn(c.unique), boolYn(c.autoInc),
        c.defaultExpr === null || c.defaultExpr === undefined ? '' : c.defaultExpr,
        c.references ? c.references.table + '(' + c.references.column + ')' : '',
        c.check === null || c.check === undefined ? '' : c.check,
        c.comment === undefined ? '' : c.comment
      ])
      return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n')
    }
  })

  /* ================= 18. CSV 转 INSERT ================= */
  function splitHeaderData(source, firstHint) {
    const t = txt(source)
    const i = t.indexOf('\n')
    if (i < 0) fail('首行填写' + firstHint + '，下一行起粘贴带表头的 CSV 数据')
    const head = t.slice(0, i).trim()
    const data = t.slice(i + 1).trim()
    if (!head) fail('首行填写' + firstHint + '不能为空')
    if (!data) fail('缺少 CSV 数据（第一行应为列名，其后至少一行数据）')
    return [head, data]
  }

  function readCsvTable(csv, label, maxRows) {
    const rows = parseCsv(csv, label)
    if (rows.length < 2) fail(label + '至少需要一行表头和一行数据')
    const header = rows[0].map(x => x.trim())
    if (header.some(x => !x)) fail(label + '表头存在空列名')
    for (const h of header) ident(h, label + '列名')
    if (new Set(header).size !== header.length) fail(label + '表头列名重复')
    if (header.length > 100) fail(label + '列数最多 100 列')
    const data = rows.slice(1)
    if (data.length > maxRows) fail(label + '数据行最多 ' + maxRows + ' 行，请分批处理')
    data.forEach((r, i) => {
      if (r.length !== header.length) fail(label + '第 ' + (i + 2) + ' 行有 ' + r.length + ' 列，应与表头的 ' + header.length + ' 列一致')
    })
    return { header, rows: data }
  }

  function insertValuesBlock(table, cols, rows) {
    const lines = rows.map(r => '  (' + r.map(cellToSql).join(', ') + ')')
    return 'INSERT INTO ' + table + ' (' + cols.join(', ') + ') VALUES\n' + lines.join(',\n') + ';'
  }

  add('sqltext-insert', 'dev', 'CSV 转 INSERT',
    '首行填目标表名，下一行起粘贴带表头的 CSV。输出多行 INSERT INTO ... VALUES (...); 每 100 行分一条语句。转换规则：空白与 NULL（不区分大小写）→NULL；true/false→TRUE/FALSE；规范数字（无前导零、非 +5/.5）→数字字面量；其余→单引号文本并双写单引号。仅生成文本，不连接数据库也不校验字段是否存在；CSV 引号不改变字面量判定（"NULL"、"true"、"123" 仍分别转为 NULL、TRUE、123，需要文本时可用前导零等非规范写法）；无法用引号保留的文本请改用字符串工具手工加引号',
    `users
id,name,active,note,code
1,小陈,true,"喜欢""SQL""",007
2,小林,false,,A-12
3,阿周,TRUE,NULL,NULL`, {
    '处理': s => {
      const [head, csv] = splitHeaderData(s, '目标表名')
      const table = ident(head, '目标表名')
      const { header, rows } = readCsvTable(csv, 'CSV', 2000)
      const blocks = []
      for (let a = 0; a < rows.length; a += 100) blocks.push(insertValuesBlock(table, header, rows.slice(a, a + 100)))
      return blocks.join('\n\n')
    }
  })

  /* ================= 19. INSERT 转 CSV ================= */
  add('sqltext-from-insert', 'dev', 'INSERT 转 CSV',
    '把 INSERT INTO 表 (列清单) VALUES (...), (...); 文本转成 CSV。只支持显式列清单与字面量值（单引号字符串、数字、NULL、TRUE/FALSE），不支持函数、表达式、子查询、ON CONFLICT 等；多条 INSERT 的表名和列清单须一致；输出时 SQL NULL 写为 NULL 字样、空字符串写为空单元格、布尔写为 true/false，字符串按 CSV 规则加引号；注释会被忽略',
    `INSERT INTO users (id, name, active, note) VALUES
  (1, '小陈', TRUE, '喜欢''SQL'''),
  (2, '小林', FALSE, NULL),
  (3, '007号', TRUE, '');
INSERT INTO users (id, name, active, note) VALUES (4, 'a,b', TRUE, '多行
文本');`, {
    '处理': s => {
      const statements = sqlStatements(s)
      if (!statements.length) fail('请输入 INSERT INTO ... VALUES ...; 语句')
      if (statements.length > 500) fail('INSERT 语句最多 500 条，请分批处理')
      let table = null, cols = null
      const outRows = []
      const parseTuple = (body, label) => {
        const parts = splitTopLevel(body, ',', label)
        return parts.map(raw => {
          const v = raw.trim()
          if (!v) fail(label + '存在空值表达式')
          if (v[0] === "'") {
            const e = readQuotedEnd(v, 0)
            if (e !== v.length) fail(label + '的字符串后存在多余内容：' + trunc(v))
            return { k: 'str', v: v.slice(1, -1).replace(/''/g, "'") }
          }
          const u = v.toUpperCase()
          if (u === 'NULL') return { k: 'null', v: null }
          if (u === 'TRUE') return { k: 'bool', v: true }
          if (u === 'FALSE') return { k: 'bool', v: false }
          if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)) return { k: 'num', v }
          fail(label + '不支持的值表达式「' + trunc(v) + '」：仅支持字符串、数字、NULL、TRUE/FALSE 字面量')
        })
      }
      const parseValues = (body, label) => {
        const out = []
        let i = skipWs(body, 0)
        if (i >= body.length) fail(label + '缺少 VALUES 元组')
        while (i < body.length) {
          if (body[i] !== '(') fail(label + '的 VALUES 后应为括号包裹的元组')
          const e = findBalancedParen(body, i)
          out.push(parseTuple(body.slice(i + 1, e - 1), label + '第 ' + (out.length + 1) + ' 个元组'))
          i = skipWs(body, e)
          if (i >= body.length) break
          if (body[i] !== ',') fail(label + '的多个值元组之间只能用逗号分隔')
          i = skipWs(body, i + 1)
          if (i >= body.length) fail(label + '的 VALUES 末尾有多余逗号')
        }
        return out
      }
      for (let si = 0; si < statements.length; si++) {
        const st = statements[si], label = '第 ' + (si + 1) + ' 条 INSERT'
        const m = /^INSERT\s+INTO\s+("(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)\s*VALUES\s*([\s\S]+)$/i.exec(st)
        if (!m) {
          if (/^INSERT\s+INTO\b/i.test(st) && /^INSERT\s+INTO\s+[^\s(]+\s+VALUES\b/i.test(st)) fail(label + '必须显式写出列清单，例如 INSERT INTO 表 (列1, 列2) VALUES (...)')
          fail(label + '格式不受支持：仅支持 INSERT INTO 表 (列清单) VALUES (...);')
        }
        const tb = ident(unquoteIdent(m[1]), label + '表名')
        const cs = parseIdentCsv(m[2], label + '列清单')
        if (cs.length > 100) fail(label + '列数最多 100')
        if (table === null) { table = tb; cols = cs }
        else if (table !== tb || cols.join(',') !== cs.join(',')) fail(label + '的表名或列清单与前一条 INSERT 不一致')
        const tuples = parseValues(m[3], label)
        for (const tup of tuples) {
          if (tup.length !== cols.length) fail(label + '某个值元组有 ' + tup.length + ' 个值，应与列清单的 ' + cols.length + ' 列一致')
          if (outRows.length >= 5000) fail('结果超过 5000 行，请分批处理')
          outRows.push(tup)
        }
      }
      if (!outRows.length) fail('没有解析到任何数据行')
      const header = cols.map(csvCell).join(',')
      const lines = outRows.map(r => r.map(x => csvCell(x.k === 'null' ? 'NULL' : x.k === 'bool' ? String(x.v) : x.v)).join(','))
      return [header, ...lines].join('\n')
    }
  })

  /* ================= 20. CSV 转 UPDATE ================= */
  add('sqltext-update', 'dev', 'CSV 转 UPDATE',
    '首行填 表名|键字段，下一行起粘贴带表头的 CSV。CSV 中键字段必须存在且值不能为空、不能重复、不能为 NULL 字样；其余列作为 SET 赋值，逐行输出 UPDATE 表 SET 列 = 值, ... WHERE 键 = 值; 字面量规则同 INSERT（空白→NULL、规范数字不加引号、其余按文本加引号，字符串键保留前导零）。只生成文本，不执行也不开启事务',
    `users | id
id,name,age,phone
1,小陈,28,013800000000
2,小林,,007
3,阿周,31,NULL`, {
    '处理': s => {
      const [head, csv] = splitHeaderData(s, '表名|键字段')
      const hp = head.split(/[|｜]/).map(x => x.trim())
      if (hp.length !== 2) fail('首行格式应为 表名|键字段，例如 users|id')
      const table = ident(hp[0], '表名'), key = ident(hp[1], '键字段')
      const { header, rows } = readCsvTable(csv, 'CSV', 2000)
      const ki = header.indexOf(key)
      if (ki < 0) fail('CSV 表头中缺少键字段：' + key)
      if (header.length < 2) fail('除键字段外至少还需要一个要更新的字段')
      const setIdx = header.map((_, i) => i).filter(i => i !== ki)
      const seen = new Set(), out = []
      rows.forEach((r, ri) => {
        const rawKey = r[ki]
        if (rawKey.trim() === '') fail('CSV 第 ' + (ri + 2) + ' 行的键字段 ' + key + ' 为空')
        if (rawKey.trim().toUpperCase() === 'NULL') fail('CSV 第 ' + (ri + 2) + ' 行的键字段 ' + key + ' 不能为 NULL')
        const kl = cellToSql(rawKey)
        if (seen.has(kl)) fail('CSV 第 ' + (ri + 2) + ' 行的键值重复：' + trunc(rawKey, 24))
        seen.add(kl)
        const sets = setIdx.map(i => header[i] + ' = ' + cellToSql(r[i]))
        out.push('UPDATE ' + table + ' SET ' + sets.join(', ') + ' WHERE ' + key + ' = ' + kl + ';')
      })
      return out.join('\n')
    }
  })

  /* ================= 21. CSV 转 UPSERT ================= */
  add('sqltext-upsert', 'dev', 'CSV 转 UPSERT',
    '首行配置 表名|键字段(逗号分隔)|更新字段(逗号分隔)，下一行起粘贴带表头的 CSV。输出 PostgreSQL / SQLite 风格的 INSERT ... VALUES ... ON CONFLICT (键) DO UPDATE SET 更新字段 = EXCLUDED.更新字段; CSV 表头须恰好覆盖键字段与更新字段（顺序可变），更新字段不能与键字段重复；字面量规则同 INSERT；不支持 MySQL 的 ON DUPLICATE KEY UPDATE，也不合并同一 CSV 内的重复键',
    `users | id | name, email, active
id,name,email,active
1,小陈,chen@example.com,true
2,小林,lin@example.com,FALSE
3,阿周,,true`, {
    '处理': s => {
      const [head, csv] = splitHeaderData(s, 'UPSERT 配置：表名|键字段|更新字段')
      const hp = head.split(/[|｜]/).map(x => x.trim())
      if (hp.length !== 3) fail('首行格式应为 表名|键字段|更新字段，例如 users|id|name, email')
      const table = ident(hp[0], '表名')
      const keys = parsePlainNames(hp[1], '键字段')
      const vals = parsePlainNames(hp[2], '更新字段')
      for (const v of vals) if (keys.includes(v)) fail('更新字段不能与键字段重复：' + v)
      const { header, rows } = readCsvTable(csv, 'CSV', 2000)
      const need = new Set([...keys, ...vals])
      for (const h of header) if (!need.has(h)) fail('CSV 表头包含配置未声明的列：' + h)
      for (const n of need) if (!header.includes(n)) fail('CSV 表头缺少配置声明的列：' + n)
      const body = rows.map(r => '  (' + r.map(cellToSql).join(', ') + ')').join(',\n')
      return 'INSERT INTO ' + table + ' (' + header.join(', ') + ') VALUES\n' + body +
        '\nON CONFLICT (' + keys.join(', ') + ') DO UPDATE SET\n' +
        vals.map(v => '  ' + v + ' = EXCLUDED.' + v).join(',\n') + ';'
    }
  })

  /* ================= 22. 查询语句组装 ================= */
  add('sqltext-select', 'dev', '查询语句组装',
    '单行配置 表名|字段列表|WHERE条件|排序|条数（共 5 段，空段也要保留竖线，如 users|id, name|||10）。生成 SELECT ... FROM ... [WHERE] [ORDER BY] [LIMIT]; 表名须合法，字段与排序支持简单表达式/别名但不得含分号或注释；WHERE/排序中不要重复写 WHERE / ORDER BY；条数为 1–1000000 的整数；LIMIT 为通用/MySQL/PostgreSQL/SQLite 写法，不适用于 SQL Server，也不执行查询',
    `users | id, name, email | status = 'active' AND age >= 18 | created_at DESC, id DESC | 10`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (rows.length !== 1) fail('本工具只读取一行配置：表名|字段列表|WHERE条件|排序|条数')
      const p = rows[0].split(/[|｜]/).map(x => x.trim())
      if (p.length !== 5) fail('配置须为 5 段：表名|字段列表|WHERE条件|排序|条数（空段保留竖线）')
      const table = ident(p[0], '表名')
      const fieldsRaw = checkExprText(p[1], '字段列表', 500)
      const fields = splitTopLevel(fieldsRaw, ',', '字段列表')
      if (!fields.length || fields.some(x => !x)) fail('字段列表存在空项，请检查多余逗号')
      for (const f of fields) if (f.includes('|')) fail('字段表达式中不能包含竖线 |')
      const where = p[2] ? checkExprText(p[2], 'WHERE 条件', 500) : ''
      if (where && /^WHERE\b/i.test(where)) fail('WHERE 条件中不要再写 WHERE 关键字')
      const order = p[3] ? checkExprText(p[3], '排序', 300) : ''
      if (order && /^ORDER\s+BY\b/i.test(order)) fail('排序中不要再写 ORDER BY 关键字')
      let limit = ''
      if (p[4]) {
        if (!/^\d+$/.test(p[4])) fail('条数必须是正整数')
        const n = Number(p[4])
        if (n < 1 || n > 1000000) fail('条数须在 1 至 1000000 之间')
        limit = String(n)
      }
      const out = ['SELECT ' + fields.join(', '), 'FROM ' + table]
      if (where) out.push('WHERE ' + where)
      if (order) out.push('ORDER BY ' + order)
      if (limit) out.push('LIMIT ' + limit)
      return out.join('\n') + ';'
    }
  })

  /* ================= 23. WHERE 条件构造 ================= */
  add('sqltext-where', 'dev', 'WHERE 条件构造',
    '每行一个条件：字段|运算符|值（字段可写 表.字段，最多 50 个条件，全部用 AND 连接）。支持 =、!=、<>、>、>=、<、<=、LIKE、NOT LIKE、IN、NOT IN、BETWEEN、IS NULL、IS NOT NULL；值按规范数字/true/false/文本转 SQL 字面量，IN 与 BETWEEN 的多项用逗号分隔，LIKE 的值一律按文本加引号；不支持 OR、括号分组、子查询；空值请用 IS NULL，不要写 = NULL',
    `status | = | active
age | >= | 18
score | BETWEEN | 60, 100
name | LIKE | 张%
deleted_at | IS NULL |
role | IN | admin
vip | != | true`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (!rows.length) fail('请至少输入一行条件：字段|运算符|值')
      if (rows.length > 50) fail('条件最多 50 个')
      const fieldRe = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$/
      const conds = rows.map((line, idx) => {
        const p = line.split(/[|｜]/).map(x => x.trim())
        if (p.length !== 3) fail('第 ' + (idx + 1) + ' 行格式应为 字段|运算符|值（IS NULL 时第三格留空）')
        const field = p[0], opRaw = p[1].replace(/\s+/g, ' ').toUpperCase(), raw = p[2]
        if (!fieldRe.test(field)) fail('第 ' + (idx + 1) + ' 行的字段名不合法：' + trunc(field))
        const lit = v => {
          if (v === '') fail('第 ' + (idx + 1) + ' 行的值不能为空')
          if (v.trim().toUpperCase() === 'NULL') fail('第 ' + (idx + 1) + ' 行不能把 NULL 当作普通比较值，请使用 IS NULL / IS NOT NULL')
          return cellToSql(v)
        }
        if (opRaw === 'IS NULL' || opRaw === 'IS NOT NULL') {
          if (raw !== '') fail('第 ' + (idx + 1) + ' 行使用 ' + opRaw + ' 时第三格应留空')
          return field + ' ' + opRaw
        }
        if (opRaw === 'IN' || opRaw === 'NOT IN') {
          const arr = raw.split(/[,，]/).map(x => x.trim())
          if (!arr.length || arr.some(x => !x)) fail('第 ' + (idx + 1) + ' 行 IN 的值列表不能为空或含空项')
          return field + ' ' + opRaw + ' (' + arr.map(lit).join(', ') + ')'
        }
        if (opRaw === 'BETWEEN') {
          const arr = raw.split(/[,，]/).map(x => x.trim())
          if (arr.length !== 2 || arr.some(x => !x)) fail('第 ' + (idx + 1) + ' 行 BETWEEN 需要两个由逗号分隔的值，例如 10, 20')
          return field + ' BETWEEN ' + lit(arr[0]) + ' AND ' + lit(arr[1])
        }
        if (opRaw === 'LIKE' || opRaw === 'NOT LIKE') {
          if (raw === '') fail('第 ' + (idx + 1) + ' 行 LIKE 的模式不能为空')
          return field + ' ' + opRaw + ' ' + quoteStr(raw)
        }
        if (!['=', '!=', '<>', '>', '>=', '<', '<='].includes(opRaw)) fail('第 ' + (idx + 1) + ' 行运算符不受支持：' + trunc(p[1]) + '（支持 = != <> > >= < <= LIKE NOT LIKE IN NOT IN BETWEEN IS NULL IS NOT NULL）')
        return field + ' ' + opRaw + ' ' + lit(raw)
      })
      return 'WHERE ' + conds.map((c, i) => i === 0 ? c : '  AND ' + c).join('\n') + ';'
    }
  })

  /* ================= 24. 分页语句改写 ================= */
  add('sqltext-pagination', 'dev', '分页语句改写',
    '首行配置 方言|页码|每页条数，方言支持 mysql、postgres、sqlserver；后续粘贴一条 SELECT 或 WITH 查询（注释会移除，多条语句或只含注释会报错）。mysql/postgres 追加 LIMIT 条数 OFFSET 偏移；sqlserver 追加 OFFSET ... ROWS FETCH NEXT ... ROWS ONLY 且要求原查询含 ORDER BY。原 SQL 已含 LIMIT/OFFSET/FETCH 时拒绝改写；不解析复杂子查询中的分页，也不执行查询',
    `mysql | 3 | 20
SELECT id, name, created_at
FROM users
WHERE status = 'active'
ORDER BY created_at DESC, id DESC;`, {
    '处理': s => {
      const t = txt(s).trim()
      const i = t.indexOf('\n')
      if (i < 0) fail('首行填写 方言|页码|每页条数，换行后填写 SELECT 查询')
      const cfg = t.slice(0, i).trim().split(/[|｜]/).map(x => x.trim())
      const rawSql = t.slice(i + 1).trim()
      if (cfg.length !== 3) fail('首行格式应为 方言|页码|每页条数，例如 mysql|2|20')
      const dialect = cfg[0].toLowerCase()
      if (!['mysql', 'postgres', 'sqlserver'].includes(dialect)) fail('方言只能是 mysql、postgres 或 sqlserver')
      const intIn = (v, label, lo, hi) => {
        if (!/^\d+$/.test(v)) fail(label + '必须是整数')
        const n = Number(v)
        if (n < lo || n > hi) fail(label + '须在 ' + lo + ' 至 ' + hi + ' 之间')
        return n
      }
      const page = intIn(cfg[1], '页码', 1, 1000000), size = intIn(cfg[2], '每页条数', 1, 10000)
      if (!rawSql) fail('缺少要改写的 SELECT 查询')
      const stmts = sqlStatements(rawSql)
      if (stmts.length !== 1) fail('分页改写仅支持恰好一条 SELECT/WITH 查询' + (stmts.length > 1 ? '（检测到多条语句）' : '（查询为空或只有注释）'))
      const base = stmts[0]
      const code = sqlCodeOnly(base).trim()
      if (!/^(?:SELECT|WITH)\b/i.test(code)) fail('仅支持以 SELECT 或 WITH 开头的查询')
      if (/\b(?:LIMIT|OFFSET|FETCH)\b/i.test(code)) fail('原 SQL 已包含 LIMIT/OFFSET/FETCH，请先移除原有分页子句')
      const offset = (page - 1) * size
      let suffix
      if (dialect === 'sqlserver') {
        if (!/\bORDER\s+BY\b/i.test(code)) fail('sqlserver 分页使用 OFFSET/FETCH，原查询必须包含 ORDER BY')
        suffix = 'OFFSET ' + offset + ' ROWS FETCH NEXT ' + size + ' ROWS ONLY'
      } else {
        suffix = 'LIMIT ' + size + ' OFFSET ' + offset
      }
      return base + '\n' + suffix + ';'
    }
  })

  /* ================= 25. 查询合并 ================= */
  add('sqltext-union', 'dev', '查询合并',
    '用单独一行 --- 分隔多条 SELECT/WITH 查询（2–20 条），输出以 UNION ALL 连接的合并查询（保留重复行）。每段必须恰好是一条查询，分号与注释会自动移除；不自动给子查询加括号，含 ORDER BY/LIMIT 的分段请自行先加括号，也不检查各段列数/类型是否一致',
    `SELECT id, name FROM users WHERE status = 'active'
---
SELECT id, name FROM users WHERE level >= 3
---
SELECT id, name FROM admins WHERE enabled = TRUE`, {
    '处理': s => {
      const parts = splitByRuleRaw(s, '多条查询')
      if (parts.length < 2) fail('至少需要两段查询，用单独一行 --- 分隔')
      if (parts.length > 20) fail('最多合并 20 条查询')
      const qs = parts.map((part, i) => {
        const st = sqlStatements(part)
        if (st.length !== 1) fail('第 ' + (i + 1) + ' 段必须恰好包含一条查询' + (st.length > 1 ? '（检测到多条语句）' : '（为空）'))
        if (!/^(?:SELECT|WITH)\b/i.test(sqlCodeOnly(st[0]).trim())) fail('第 ' + (i + 1) + ' 段不是 SELECT 或 WITH 查询')
        return st[0]
      })
      return qs.join('\nUNION ALL\n') + ';'
    }
  })

  function splitByRuleRaw(source, hint) {
    return txt(source).trim().split(/\n[ \t]*---[ \t]*(?=\n|$)/).map(x => x.trim())
  }

  /* ================= 26. CTE 查询组装 ================= */
  add('sqltext-cte', 'dev', 'CTE 查询组装',
    '首行填逗号分隔的 CTE 名称（1–10 个合法标识符），空行后按顺序写各段查询，段与段之间用单独一行 --- 分隔，数量须与名称一致。输出 WITH 名称 AS (...) 链，并以 SELECT * FROM 最后一个 CTE; 收尾；每段须为单条 SELECT/WITH 查询（分号与注释自动去除）；不校验各 CTE 的列名与引用关系',
    `paid_orders, big_orders
SELECT id, user_id, amount FROM orders WHERE status = 'paid'
---
SELECT id, user_id, amount FROM paid_orders WHERE amount >= 100`, {
    '处理': s => {
      const t = txt(s).trim()
      const i = t.indexOf('\n')
      if (i < 0) fail('首行填写 CTE 名称列表，换行后填写各段查询')
      const names = parseCsvNames(t.slice(0, i))
      if (!names.length || names.length > 10) fail('CTE 名称须为 1 至 10 个')
      const body = t.slice(i + 1).trim()
      if (!body) fail('缺少 CTE 查询内容')
      const parts = splitByRuleRaw(body, '各 CTE 查询')
      if (parts.some(x => !x)) fail('CTE 查询段不能为空')
      if (parts.length !== names.length) fail('CTE 名称有 ' + names.length + ' 个，但查询有 ' + parts.length + ' 段')
      const qs = parts.map((part, idx) => {
        const st = sqlStatements(part)
        if (st.length !== 1) fail('第 ' + (idx + 1) + ' 个 CTE 必须恰好包含一条查询')
        if (!/^(?:SELECT|WITH)\b/i.test(sqlCodeOnly(st[0]).trim())) fail('第 ' + (idx + 1) + ' 个 CTE 不是 SELECT 或 WITH 查询')
        return st[0].split('\n').map(l => '  ' + l.trim()).join('\n')
      })
      const withs = names.map((n, idx) => n + ' AS (\n' + qs[idx] + '\n)').join(',\n')
      return 'WITH ' + withs + '\nSELECT * FROM ' + names[names.length - 1] + ';'
    }
  })

  function parseCsvNames(text) {
    const raw = String(text ?? '').trim()
    if (!raw) fail('首行名称列表不能为空')
    const arr = raw.split(/[,，]/).map(x => x.trim())
    if (arr.some(x => !x)) fail('名称列表存在空项，请检查逗号')
    const out = [], seen = new Set()
    for (const x of arr) {
      const n = ident(x, '名称')
      if (seen.has(n)) fail('名称重复：' + n)
      seen.add(n); out.push(n)
    }
    return out
  }

  /* ================= 27. 视图语句生成 ================= */
  add('sqltext-view', 'dev', '视图语句生成',
    '首行配置 视图名|列清单（列清单可省略，如 active_users|id, name, email 或 active_users），后续为一条 SELECT/WITH 查询。输出 CREATE VIEW 视图名 [(列...)] AS 查询; 列名须合法且不重复，查询只能有一条（自动去掉末尾分号与注释）；不检查列数是否与查询结果匹配，也不生成 OR REPLACE/DROP VIEW',
    `active_users | id, name, email
SELECT id, name, email
FROM users
WHERE status = 'active';`, {
    '处理': s => {
      const t = txt(s)
      const i = t.indexOf('\n')
      if (i < 0) fail('首行填写 视图名|列清单，换行后粘贴 SELECT 查询')
      const cfg = t.slice(0, i).trim().split(/[|｜]/).map(x => x.trim())
      if (cfg.length < 1 || cfg.length > 2) fail('首行格式应为 视图名|列清单（列清单可省略）')
      const view = ident(cfg[0], '视图名')
      let cols = []
      if (cfg.length === 2 && cfg[1]) {
        cols = parseCsvNames(cfg[1])
        if (cols.length > 100) fail('视图列名最多 100 个')
      }
      const st = sqlStatements(t.slice(i + 1))
      if (st.length !== 1) fail('视图定义必须恰好包含一条查询' + (st.length > 1 ? '（检测到多条语句）' : ''))
      if (!/^(?:SELECT|WITH)\b/i.test(sqlCodeOnly(st[0]).trim())) fail('视图定义只支持 SELECT 或 WITH 查询')
      return 'CREATE VIEW ' + view + (cols.length ? ' (' + cols.join(', ') + ')' : '') + ' AS\n' + st[0] + ';'
    }
  })

  /* ================= 28. JOIN 查询生成 ================= */
  add('sqltext-join', 'dev', 'JOIN 查询生成',
    '单行配置 连接类型|左表 [别名]|右表 [别名]|ON 条件|SELECT 字段（共 5 段）。生成 SELECT 字段 FROM 左表 连接 右表 [ON 条件]; 连接类型支持 INNER/LEFT/RIGHT/FULL [OUTER] JOIN 与 CROSS JOIN；CROSS JOIN 时 ON 段须留空；ON 与字段可为简单表达式/别名但不得含分号或注释；只生成一条单表连接查询，不自动加 GROUP BY、不解析表达式',
    `LEFT JOIN | users u | orders o | u.id = o.user_id AND o.status = 'paid' | u.id, u.name, o.amount, o.created_at`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (rows.length !== 1) fail('JOIN 查询生成只读取一行配置：连接类型|左表 别名|右表 别名|ON 条件|SELECT 字段')
      const p = rows[0].split(/[|｜]/).map(x => x.trim())
      if (p.length !== 5) fail('配置须为 5 段：连接类型|左表 [别名]|右表 [别名]|ON 条件|SELECT 字段')
      const jt = p[0].toUpperCase().replace(/\s+/g, ' ')
      const allowed = ['INNER JOIN', 'LEFT JOIN', 'LEFT OUTER JOIN', 'RIGHT JOIN', 'RIGHT OUTER JOIN', 'FULL JOIN', 'FULL OUTER JOIN', 'CROSS JOIN']
      if (!allowed.includes(jt)) fail('连接类型不支持：' + trunc(p[0]) + '（支持 INNER/LEFT/RIGHT/FULL [OUTER] JOIN 与 CROSS JOIN）')
      const parseRef = (text, label) => {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*))?$/i.exec(text)
        if (!m) fail(label + '应写成 表名 或 表名 别名，例如 users u')
        return ident(m[1], label + '表名') + (m[2] ? ' ' + ident(m[2], label + '别名') : '')
      }
      const left = parseRef(p[1], '左表'), right = parseRef(p[2], '右表')
      const fields = checkExprText(p[4], 'SELECT 字段', 500)
      const farr = splitTopLevel(fields, ',', 'SELECT 字段')
      if (!farr.length || farr.some(x => !x)) fail('SELECT 字段存在空项')
      let on = p[3].trim()
      if (jt === 'CROSS JOIN') {
        if (on) fail('CROSS JOIN 不需要 ON 条件，第四段请留空')
      } else {
        if (!on) fail(jt + ' 需要填写 ON 条件')
        on = checkExprText(on, 'ON 条件', 500)
        if (/^ON\b/i.test(on)) fail('ON 条件中不要再写 ON 关键字')
      }
      return 'SELECT ' + farr.join(', ') + '\nFROM ' + left + '\n' + jt + ' ' + right + (jt === 'CROSS JOIN' ? '' : ' ON ' + on) + ';'
    }
  })

  /* ================= 29. 分组聚合查询 ================= */
  add('sqltext-aggregate', 'dev', '分组聚合查询',
    '单行配置 表名|分组字段(逗号分隔，可空)|聚合项(逗号分隔)|WHERE条件(可空)，共 4 段（空段保留竖线）。聚合项仅支持 COUNT/SUM/AVG/MIN/MAX(...)，可带 AS 别名；生成 SELECT 分组字段与聚合项 FROM 表 [WHERE] [GROUP BY 分组字段] [ORDER BY 分组字段]; 分组字段为空时不加 GROUP BY；WHERE 只填条件；最多 10 个分组字段、20 个聚合项；不校验字段是否存在及业务语义',
    `orders | status | COUNT(*) AS order_count, SUM(amount) AS revenue, AVG(amount) AS avg_amount | created_at >= '2026-01-01'`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (rows.length !== 1) fail('本工具只读取一行配置：表名|分组字段|聚合项|WHERE条件')
      const p = rows[0].split(/[|｜]/).map(x => x.trim())
      if (p.length !== 4) fail('配置须为 4 段：表名|分组字段|聚合项|WHERE条件（空段保留竖线）')
      const table = ident(p[0], '表名')
      const groups = p[1] ? p[1].split(/[,，]/).map(x => x.trim()) : []
      if (groups.some(x => !x)) fail('分组字段存在空项，请检查多余逗号')
      if (groups.length > 10) fail('分组字段最多 10 个')
      const gre = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$/
      for (const g of groups) if (!gre.test(g)) fail('分组字段不合法：' + trunc(g))
      if (new Set(groups).size !== groups.length) fail('分组字段存在重复')
      const aggs = splitTopLevel(p[2], ',', '聚合项')
      if (!p[2] || !aggs.length || aggs.some(x => !x)) fail('聚合项不能为空，多个用逗号分隔')
      if (aggs.length > 20) fail('聚合项最多 20 个')
      aggs.forEach((a, i) => {
        checkExprText(a, '第 ' + (i + 1) + ' 个聚合项', 160)
        const m = /^(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.exec(a)
        if (!m) fail('聚合项仅支持 COUNT/SUM/AVG/MIN/MAX(...)：「' + trunc(a) + '」不符合')
        const open = a.indexOf('(', m[0].length - 1)
        const e = findBalancedParen(a, open)
        if (!a.slice(open + 1, e - 1).trim()) fail('聚合函数括号内不能为空：' + trunc(a))
        const rest = a.slice(e).trim()
        if (rest && !/^(?:AS\s+)?[A-Za-z_][A-Za-z0-9_]*$/i.test(rest)) fail('聚合项括号后只能跟 AS 别名：「' + trunc(a) + '」')
      })
      let where = p[3].trim()
      if (where) {
        where = checkExprText(where, 'WHERE 条件', 500)
        if (/^WHERE\b/i.test(where)) fail('WHERE 条件中不要再写 WHERE 关键字')
      }
      const sel = [...groups, ...aggs].join(', ')
      const out = ['SELECT ' + sel, 'FROM ' + table]
      if (where) out.push('WHERE ' + where)
      if (groups.length) { out.push('GROUP BY ' + groups.join(', ')); out.push('ORDER BY ' + groups.join(', ')) }
      return out.join('\n') + ';'
    }
  })

  /* ================= 30. CASE 表达式生成 ================= */
  add('sqltext-case-expr', 'dev', 'CASE 表达式生成',
    '首行配置 输入表达式|默认值(可空，写 NULL 表示 ELSE NULL)|列别名(可空)，其后每行一条 匹配值|结果值（最多 20 条，匹配值不得重复）。生成简单 CASE 表达式（用于 SELECT 列）；值按规范数字/true/false/文本转 SQL 字面量，空白或 NULL 视为无 ELSE；不支持带 WHEN 谓词的搜索式 CASE，也不加 SELECT/FROM；表达式与别名须为简单文本且不含分号或注释',
    `status | 未知状态 | status_label
paid | 已支付
refund | 已退款
pending | 待支付
0 | 未启用`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (rows.length < 2) fail('首行填写 输入表达式|默认值|列别名，其后至少一行 匹配值|结果值')
      const head = rows[0].split(/[|｜]/).map(x => x.trim())
      if (head.length < 2 || head.length > 3) fail('首行格式应为 输入表达式|默认值|列别名（别名可省略）')
      const expr = checkExprText(head[0], '输入表达式', 120)
      const defRaw = head[1] || '', alias = head[2] || ''
      if (alias && !IDENT.test(alias)) fail('列别名不合法：' + trunc(alias) + '（仅支持字母、数字、下划线）')
      if (alias && defRaw && head.length === 2) fail('配置段数不足')
      const branches = rows.slice(1)
      if (branches.length > 20) fail('WHEN 分支最多 20 条')
      const seen = new Set(), whens = []
      for (let i = 0; i < branches.length; i++) {
        const p = branches[i].split(/[|｜]/).map(x => x.trim())
        if (p.length !== 2) fail('第 ' + (i + 2) + ' 行格式应为 匹配值|结果值')
        if (!p[0] || !p[1]) fail('第 ' + (i + 2) + ' 行的匹配值和结果值都不能为空')
        const m = cellToSql(p[0]), r = cellToSql(p[1])
        if (seen.has(m)) fail('匹配值重复：' + trunc(p[0], 24))
        seen.add(m); whens.push('  WHEN ' + m + ' THEN ' + r)
      }
      const out = ['CASE ' + expr, ...whens]
      if (defRaw) out.push('  ELSE ' + cellToSql(defRaw))
      let tail = 'END'
      if (alias) tail += ' AS ' + alias
      out.push(tail)
      return out.join('\n')
    }
  })

  /* ================= 31. 命名参数绑定 ================= */
  function scanNamedParams(code, onParam) {
    let out = '', i = 0
    while (i < code.length) {
      const c = code[i]
      if (c === ':' && code[i + 1] && /[A-Za-z_]/.test(code[i + 1]) && code[i - 1] !== ':' && code[i + 1] !== ':') {
        let j = i + 1
        while (j < code.length && /[A-Za-z0-9_]/.test(code[j])) j++
        out += onParam(code.slice(i + 1, j))
        i = j; continue
      }
      out += c; i++
    }
    return out
  }

  add('sqltext-param-bind', 'dev', '命名参数绑定',
    '首行填写单行 JSON 对象作为绑定值，下一行起粘贴含 :name 命名参数的 SQL（: 后为字母或下划线，支持 :: 类型转换不误判；字符串与注释内的 :name 不处理）。把每个 :name 替换为 SQL 字面量：字符串加引号并双写单引号、数字按数值、布尔为 TRUE/FALSE、null 为 NULL；缺少参数、存在未使用参数、数组/对象绑定值、超出安全范围的数字都会报中文错误；不执行 SQL',
    `{"status":"paid","minAmount":100,"active":true,"note":null,"today":"2026-01-01"}
SELECT id, amount
FROM orders
WHERE status = :status
  AND amount >= :minAmount
  AND active = :active
  AND note IS NOT DISTINCT FROM :note
  AND created_at::date = :today`, {
    '处理': s => {
      const t = txt(s)
      const i = t.indexOf('\n')
      if (i < 0) fail('首行填写单行 JSON 对象，换行后粘贴含 :name 参数的 SQL')
      const head = t.slice(0, i).trim(), sql = t.slice(i + 1).trim()
      if (!sql) fail('缺少 SQL 语句')
      const obj = parseJsonValue(head, '绑定值 JSON')
      if (!isObj(obj)) fail('绑定值必须是 JSON 对象，例如 {"id":1}')
      const used = new Set()
      const lit = (v, name) => {
        if (v === null) return 'NULL'
        if (typeof v === 'string') return quoteStr(v)
        if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
        if (typeof v === 'number') {
          if (!Number.isFinite(v)) fail('参数 ' + name + ' 不是有限数字')
          if (Math.abs(v) > Number.MAX_SAFE_INTEGER) fail('参数 ' + name + ' 的数字超出安全整数范围，请改用字符串绑定')
          return Object.is(v, -0) ? '0' : String(v)
        }
        fail('参数 ' + name + ' 的值仅支持字符串、数字、布尔与 null')
      }
      const out = mapSqlCode(sql, code => scanNamedParams(code, name => {
        if (!own(obj, name)) fail('缺少命名参数 :' + name + ' 的绑定值')
        used.add(name)
        return lit(obj[name], name)
      }))
      const unused = Object.keys(obj).filter(k => !used.has(k))
      if (unused.length) fail('存在未使用的绑定参数：' + unused.join('、'))
      return out.trim()
    }
  })

  /* ================= 32. 命名参数提取 ================= */
  add('sqltext-param-extract', 'dev', '命名参数提取',
    '扫描 SQL 中的 :name 命名参数（: 后须为字母或下划线），按首次出现顺序列出参数名、出现次数与总占位数。自动忽略单引号字符串、双引号/反引号/方括号标识符、-- 与 /* */ 注释中的内容，也不把 :: 类型转换当作参数；无参数时输出提示文字；不解析 @name、$1 或 ? 占位符',
    `SELECT id
FROM orders
WHERE status = :status
  AND amount BETWEEN :minAmount AND :maxAmount
  AND note = ':notAParam'
  AND created_at::date >= :since
  AND status <> :status -- :ignored
ORDER BY :status`, {
    '处理': s => {
      if (!txt(s).trim()) fail('请输入 SQL 语句')
      const order = [], counts = new Map()
      let total = 0
      mapSqlCode(s, code => scanNamedParams(code, name => {
        if (!counts.has(name)) { counts.set(name, 0); order.push(name) }
        counts.set(name, counts.get(name) + 1); total++
        return ':' + name
      }))
      if (!order.length) return '未发现 :name 形式的命名参数。'
      return ['命名参数（按首次出现顺序）：', ...order.map((n, i) => (i + 1) + '. ' + n + '：' + counts.get(n) + ' 处'), '共 ' + order.length + ' 个命名参数，' + total + ' 处占位。'].join('\n')
    }
  })

  /* ================= 33. 问号占位转编号 ================= */
  add('sqltext-placeholder-number', 'dev', '问号占位转编号',
    '把 SQL 中代码区域的 ? 按出现顺序替换为 $1、$2…（PostgreSQL 风格位置参数）；单引号字符串、引号标识符与注释中的 ? 不替换。不识别 PostgreSQL 的 ?、?|、?& 等 JSON 运算符，如原 SQL 含这类运算符请勿直接使用；不检查占位符数量与绑定参数是否匹配',
    `SELECT id, name
FROM users
WHERE status = ? AND age >= ?
  AND note <> '?' -- 这里 ? 不替换
ORDER BY id;`, {
    '处理': s => {
      if (!txt(s).trim()) fail('请输入 SQL 语句')
      let n = 0
      return mapSqlCode(s, code => code.replace(/\?/g, () => '$' + (++n))).trim()
    }
  })

  /* ================= 34. 标识符加引号 ================= */
  add('sqltext-quote-ident', 'dev', '标识符加引号',
    '每行一个标识符，整行去除首尾空白后加双引号，内部的双引号写成两个；输出一行一个带引号标识符。适合 PostgreSQL/Oracle/标准 SQL 风格；每个名字整体加引号，不拆分 schema.table 中的点号；不会跳过 SQL 保留字，也不会处理空行之外的内容；最多 1000 行',
    `user
order
first name
say"hi"`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (!rows.length) fail('请至少输入一个标识符（每行一个）')
      if (rows.length > 1000) fail('标识符最多 1000 个')
      return rows.map(x => '"' + x.replace(/"/g, '""') + '"').join('\n')
    }
  })

  /* ================= 35. 字符串字面量转义 ================= */
  add('sqltext-quote-literal', 'dev', '字符串字面量转义',
    '每行一个文本片段，输出为一行一个 SQL 单引号字符串字面量；单引号双写为两个，其余字符原样保留，空白行忽略，保留行内及首尾空格。每行生成独立字面量，不把多行合并；采用标准 SQL 单引号转义，反斜杠不作特殊处理；无输入或全是空白行时报错',
    `O'Reilly
100%
  前后空格\x20\x20
it's a 'test'`, {
    '处理': s => {
      const rows = txt(s).split('\n').filter(x => x.trim() !== '')
      if (!rows.length) fail('请至少输入一行非空文本')
      return rows.map(quoteStr).join('\n')
    }
  })

  /* ================= 36. LIKE 模糊匹配条件 ================= */
  add('sqltext-like-escape', 'dev', 'LIKE 模糊匹配条件',
    '每行一个关键词（忽略首尾空白），输出形如 LIKE \'%关键词%\' ESCAPE \'!\' 的模糊匹配条件片段。以 ! 为转义符转义 !、%、_，并在两端自动补 %，关键词中的单引号按 SQL 规则双写；只生成条件片段，不包含列名与 WHERE；最多 200 个关键词；若数据库禁用了 ESCAPE 子句请自行改写',
    `100%
a_b
hi!
销售_50%`, {
    '处理': s => {
      const rows = txt(s).split('\n').map(x => x.trim()).filter(Boolean)
      if (!rows.length) fail('请至少输入一个关键词')
      if (rows.length > 200) fail('关键词最多 200 个')
      return rows.map(k => 'LIKE ' + quoteStr('%' + k.replace(/!/g, '!!').replace(/%/g, '!%').replace(/_/g, '!_') + '%') + " ESCAPE '!'").join('\n')
    }
  })

  /* ================= 37. 移除 SQL 注释 ================= */
  add('sqltext-comment-strip', 'dev', '移除 SQL 注释',
    '删除 SQL 中的 -- 行注释与 /* ... */ 块注释，原样保留单引号字符串以及双引号/反引号/方括号标识符里的注释符号，并清理块注释两侧多余空白。注释移除后若没有任何剩余内容会报错；整行注释可能留下空行；未闭合块注释会报中文错误；不解析 SQL 语法，也不格式化关键字',
    `-- 查询活跃用户
SELECT id, /* 姓名 */ name
FROM users
WHERE note = '-- 不是注释' AND status = 'active'; -- 行尾注释
/* 多行
   注释 */`, {
    '处理': s => {
      const text = txt(s).trim()
      if (!text) fail('请输入 SQL 内容')
      const r = removeComments(text).trim()
      if (!r) fail('移除注释后没有可保留的 SQL 内容')
      return r
    }
  })

  /* ================= 38. SQL 语句拆分 ================= */
  add('sqltext-split-statements', 'dev', 'SQL 语句拆分',
    '把一段 SQL 脚本按顶层分号拆成编号语句，输出为 1. ...; 2. ...; 并在末尾给出总条数。自动忽略字符串、引号标识符与注释中的分号，注释不保留，末尾无分号的语句也会保留；不识别存储过程/触发器内部的分号，也不支持 DELIMITER 等客户端命令；最多 500 条，纯注释或空输入会报错',
    `-- 建表
CREATE TABLE notes (id BIGINT PRIMARY KEY, body VARCHAR(200));
INSERT INTO notes (id, body) VALUES (1, 'a;b');
UPDATE notes SET body = 'c' WHERE id = 1;`, {
    '处理': s => {
      const list = sqlStatements(s)
      if (!list.length) fail('未找到可拆分的 SQL 语句')
      if (list.length > 500) fail('语句超过 500 条，请分批处理')
      const lines = list.map((q, i) => (i + 1) + '. ' + q.replace(/\n/g, '\n   ') + ';')
      lines.push('共 ' + list.length + ' 条语句。')
      return lines.join('\n')
    }
  })

  /* ================= 39. CSV 推断建表 ================= */
  function validYmd(y, m, d) {
    if (m < 1 || m > 12 || d < 1) return false
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return d <= days[m - 1]
  }

  function classifyCsvValue(v) {
    if (/^(?:true|false)$/i.test(v)) return 'boolean'
    if (/^-?(?:0|[1-9]\d*)$/.test(v)) {
      const n = Number(v)
      return Number.isSafeInteger(n) ? 'integer' : 'bigint'
    }
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v)) return 'decimal'
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
    if (m && validYmd(+m[1], +m[2], +m[3])) return 'date'
    m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?$/.exec(v)
    if (m && validYmd(+m[1], +m[2], +m[3]) && +m[4] <= 23 && +m[5] <= 59 && +m[6] <= 59) return 'timestamp'
    return 'text'
  }

  function inferSqlType(types) {
    const set = new Set(types)
    if (!set.size) return 'TEXT'
    if ([...set].every(t => t === 'boolean')) return 'BOOLEAN'
    if ([...set].every(t => t === 'integer' || t === 'bigint')) return set.has('bigint') ? 'DECIMAL(38, 0)' : 'BIGINT'
    if ([...set].every(t => ['integer', 'bigint', 'decimal'].includes(t))) return set.has('decimal') ? 'DOUBLE PRECISION' : (set.has('bigint') ? 'DECIMAL(38, 0)' : 'BIGINT')
    if ([...set].every(t => t === 'date' || t === 'timestamp')) return set.has('timestamp') ? 'TIMESTAMP' : 'DATE'
    return 'TEXT'
  }

  add('sqltext-infer-ddl', 'dev', 'CSV 推断建表',
    '首行填表名，下一行起粘贴带表头的 CSV 样本，按样本推断字段类型并生成 CREATE TABLE。推断类型：BIGINT（样本均为规范整数且在安全整数范围）、DECIMAL(38, 0)（含超长整数）、DOUBLE PRECISION（含小数或科学计数法）、BOOLEAN（true/false）、DATE（YYYY-MM-DD）、TIMESTAMP（YYYY-MM-DD HH:MM:SS）、其余 TEXT；出现空单元格的列不加 NOT NULL；不生成主键、索引、注释，也不识别 001 这类编号为数字；仅反映样本，务必人工复核',
    `survey
id,name,score,joined,active,code,note
1,小陈,88.5,2026-01-15,true,001,
2,小林,92,2026-02-20,false,002,补考
3,阿周,,2026-03-01,true,003,旁听`, {
    '处理': s => {
      const [tableRaw, csv] = splitHeaderData(s, '表名')
      const table = ident(tableRaw, '表名')
      const { header, rows } = readCsvTable(csv, 'CSV', 5000)
      if (!rows.length) fail('至少需要一行数据')
      const columns = header.map((name, ci) => {
        const cells = rows.map(r => r[ci])
        const nonEmpty = cells.map(x => x.trim()).filter(x => x !== '')
        const type = inferSqlType(nonEmpty.map(classifyCsvValue))
        return { name, type, notNull: nonEmpty.length === cells.length, primary: false, unique: false, autoInc: false, defaultExpr: null, references: null, check: null, comment: undefined }
      })
      return renderCreate({ name: table, tableComment: '', columns, primaryKey: [], tableConstraints: [] })
    }
  })

  /* ================= 40. SQL 关键字大写 ================= */
  const KEYWORDS = new Set(('SELECT FROM WHERE AND OR NOT NULL IS IN LIKE BETWEEN EXISTS ORDER BY GROUP HAVING LIMIT OFFSET ASC DESC JOIN INNER LEFT RIGHT FULL OUTER CROSS ON AS DISTINCT UNION ALL INTERSECT EXCEPT INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE VIEW INDEX UNIQUE PRIMARY FOREIGN KEY REFERENCES CHECK DEFAULT CONSTRAINT ALTER ADD COLUMN DROP RENAME TO TYPE CASE WHEN THEN ELSE END WITH RECURSIVE TRUE FALSE IF REPLACE TRUNCATE GRANT REVOKE BEGIN COMMIT ROLLBACK TRANSACTION USING NATURAL CAST COUNT SUM AVG MIN MAX COALESCE').split(' '))

  add('sqltext-keyword-case', 'dev', 'SQL 关键字大写',
    '把 SQL 中的常见关键字统一转为大写，例如 select→SELECT、left join→LEFT JOIN；只处理代码区域，单引号字符串、双引号/反引号/方括号标识符与注释保持原样。关键字表为内置常见词（不含所有方言关键字）；与关键字同名的未加引号标识符也会被大写；不调整换行、缩进或空格，也不校验语法',
    `select u.id, u.name, count(o.id) as order_count
from users u
left join orders o on o.user_id = u.id
where u.status = 'select' and o.amount >= 100
group by u.id, u.name
order by order_count desc;`, {
    '处理': s => {
      if (!txt(s).trim()) fail('请输入 SQL 语句')
      return mapSqlCode(s, code => code.replace(/[A-Za-z_][A-Za-z0-9_]*/g, w => KEYWORDS.has(w.toUpperCase()) ? w.toUpperCase() : w)).trim()
    }
  })

  /* ---------- Node 自测（node sqltext.js） ---------- */
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    let passed = 0, failed = 0
    const ok = (name, cond) => { if (cond) passed++; else { failed++; console.error('失败：' + name) } }
    const run = (id, input) => {
      const t = local[id]
      if (!t) throw Error('未注册工具：' + id)
      return t.actions['处理'](input)
    }
    const expect = (id, input, want) => {
      try { const got = run(id, input); ok(id + ' 输出不符：' + JSON.stringify(got).slice(0, 160), got === want) }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false) }
    }
    const match = (id, input, re) => {
      try { const got = run(id, input); ok(id + ' 输出未匹配 ' + re + '：' + String(got).slice(0, 120), re.test(got)) }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false) }
    }
    const bad = (id, input, re) => {
      try { run(id, input); ok(id + ' 应抛错但未抛错', false) }
      catch (e) { ok(id + ' 错误信息不符：' + e.message, e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!re || re.test(e.message))) }
    }
    const ids = Object.keys(local)
    const wantIds = ['create-table', 'columns', 'add-column', 'drop-column', 'rename-column', 'change-type', 'column-comment', 'primary-key', 'foreign-key', 'unique-index', 'index', 'to-json', 'from-json', 'migration', 'lint', 'data-dict', 'columns-csv', 'insert', 'from-insert', 'update', 'upsert', 'select', 'where', 'pagination', 'union', 'cte', 'view', 'join', 'aggregate', 'case-expr', 'param-bind', 'param-extract', 'placeholder-number', 'quote-ident', 'quote-literal', 'like-escape', 'comment-strip', 'split-statements', 'infer-ddl', 'keyword-case']
    ok('应注册 40 个工具', ids.length === 40)
    ok('工具 id 集合正确且唯一', wantIds.every(x => ids.includes('sqltext-' + x)) && new Set(ids).size === 40)
    ok('全部为 dev 分类', ids.every(id => local[id].cat === 'dev'))
    ok('名称唯一且非空', new Set(ids.map(id => local[id].name)).size === 40 && ids.every(id => local[id].name.trim()))
    ok('说明均含限制性表述', ids.every(id => local[id].desc.length > 20 && /不|仅|限|须|报错|忽略|自动/.test(local[id].desc)))
    for (const id of ids) {
      try {
        const r = run(id, local[id].sample)
        ok(id + ' 示例输出应为非空字符串', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r))
      } catch (e) { ok(id + ' 示例抛错：' + e.message, false) }
    }

    // 1 建表
    expect('sqltext-create-table', local['sqltext-create-table'].sample,
      "-- 表说明：用户表\nCREATE TABLE users (\n  id BIGINT NOT NULL PRIMARY KEY AUTO_INCREMENT COMMENT '用户编号',\n  name VARCHAR(50) NOT NULL COMMENT '姓名',\n  email VARCHAR(120) UNIQUE COMMENT '邮箱',\n  status VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT '状态',\n  age INT CHECK (age >= 0) COMMENT '年龄',\n  tenant_id BIGINT REFERENCES tenants(id) COMMENT '所属租户',\n  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间'\n);")
    match('sqltext-create-table', 'members | 成员\na | INT | PK | 甲\nb | INT | PK | 乙', /PRIMARY KEY \(a, b\)/)
    bad('sqltext-create-table', 'users\nid | INT | PK PK', /重复/)
    bad('sqltext-create-table', 'users\nid | INT | NOT NULL NULL', /冲突/)
    bad('sqltext-create-table', 'users\nid | INT | DEFAULT', /DEFAULT/)
    bad('sqltext-create-table', 'users\n1bad | INT', /不合法/)
    bad('sqltext-create-table', 'users\nid | VARCHAR(10) | CHECK (id > 0', /括号|无法识别|不受支持/)
    bad('sqltext-create-table', 'users\nid | INT | FOO', /不受支持|无法识别/)
    bad('sqltext-create-table', 'users\nid | INT\nid | BIGINT', /重复/)
    bad('sqltext-create-table', 'users\na | INT | DEFAULT 1 DEFAULT 2', /重复声明 DEFAULT/)
    bad('sqltext-create-table', 'users\na | INT | REFERENCES p', /表\(列\)/)

    // 2 字段清单
    match('sqltext-columns', local['sqltext-columns'].sample, /表 orders：共 5 个字段，主键：id[\s\S]*表级约束：UNIQUE \(user_id, created_at\)/)
    match('sqltext-columns', 'CREATE TABLE t (id INT, pid INT, PRIMARY KEY (id));', /主键：id/)
    match('sqltext-columns', 'CREATE TABLE t (id INT NOT NULL, pid INT, FOREIGN KEY (pid) REFERENCES p(id));', /外键→p\(id\)/)
    bad('sqltext-columns', 'ALTER TABLE t ADD COLUMN a INT;', /仅支持单条 CREATE TABLE/)
    bad('sqltext-columns', 'CREATE TABLE t (id INT PRIMARY KEY, id2 INT, PRIMARY KEY (id2));', /主键重复声明/)

    // 3 新增字段
    expect('sqltext-add-column', local['sqltext-add-column'].sample,
      "ALTER TABLE users ADD COLUMN phone VARCHAR(20) UNIQUE COMMENT '手机号';\nALTER TABLE users ADD COLUMN level INT NOT NULL DEFAULT 1 COMMENT '等级';\nALTER TABLE users ADD COLUMN note VARCHAR(200) COMMENT '备注';")
    bad('sqltext-add-column', 'CREATE TABLE t (a INT);\n\na|INT', /已存在字段/)
    bad('sqltext-add-column', 'CREATE TABLE t (a INT);\n\nb|INT\nb|TEXT', /重复/)
    bad('sqltext-add-column', 'CREATE TABLE t (a INT);\nb|TEXT', /空行/)

    // 4 删除字段
    expect('sqltext-drop-column', local['sqltext-drop-column'].sample, 'ALTER TABLE users DROP COLUMN legacy_code;\nALTER TABLE users DROP COLUMN obsolete_flag;')
    match('sqltext-drop-column', 'CREATE TABLE t (id INT PRIMARY KEY, x INT);\n\nid', /DROP COLUMN id;[\s\S]*注意/)
    bad('sqltext-drop-column', 'CREATE TABLE t (id INT, x INT);\n\nid, x', /至少保留/)
    bad('sqltext-drop-column', 'CREATE TABLE t (id INT);\n\nnope', /不存在字段/)

    // 5 重命名
    expect('sqltext-rename-column', local['sqltext-rename-column'].sample, 'ALTER TABLE users RENAME COLUMN name TO full_name;\nALTER TABLE users RENAME COLUMN mail TO email;')
    expect('sqltext-rename-column', 'CREATE TABLE t (a INT, b INT);\n\na=b\nb=a', 'ALTER TABLE t RENAME COLUMN a TO b;\nALTER TABLE t RENAME COLUMN b TO a;')
    bad('sqltext-rename-column', 'CREATE TABLE t (a INT, b INT);\n\na=b', /冲突/)
    bad('sqltext-rename-column', 'CREATE TABLE t (a INT);\n\na=a', /相同/)
    bad('sqltext-rename-column', 'CREATE TABLE t (a INT);\n\nz=b', /不存在/)

    // 6 改类型
    expect('sqltext-change-type', local['sqltext-change-type'].sample, 'ALTER TABLE products ALTER COLUMN price TYPE DECIMAL(12, 2);\nALTER TABLE products ALTER COLUMN title TYPE VARCHAR(200);')
    bad('sqltext-change-type', 'CREATE TABLE t (a INT);\n\na=int', /相同/)
    bad('sqltext-change-type', 'CREATE TABLE t (a INT);\n\na=VARCHAR(10); DROP TABLE t', /非法字符|类型/)

    // 7 注释
    expect('sqltext-column-comment', local['sqltext-column-comment'].sample, "COMMENT ON COLUMN users.name IS '用户姓名（必填）';\nCOMMENT ON COLUMN users.status IS '状态：active=启用, disabled=停用';\nCOMMENT ON COLUMN users.id IS '用户编号';")
    bad('sqltext-column-comment', 'CREATE TABLE t (a INT);\n\na=', /名称=值/)

    // 8 主键
    expect('sqltext-primary-key', local['sqltext-primary-key'].sample, 'ALTER TABLE user_roles ADD CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id);')
    bad('sqltext-primary-key', 'CREATE TABLE t (a INT PRIMARY KEY);\n\na', /已声明主键/)
    bad('sqltext-primary-key', 'CREATE TABLE t (a INT);\n\na, b', /不存在字段/)

    // 9 外键
    expect('sqltext-foreign-key', local['sqltext-foreign-key'].sample, 'ALTER TABLE orders ADD CONSTRAINT fk_orders_user FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id);')
    bad('sqltext-foreign-key', 'orders|a,b|users|id\n\nCREATE TABLE orders (a INT, b INT);', /数量必须一致/)
    bad('sqltext-foreign-key', 'orders|a|users|id\n\nCREATE TABLE orders (b INT);', /不存在字段/)
    bad('sqltext-foreign-key', 'orders|a|users|id\n\nCREATE TABLE other (a INT);', /不一致/)

    // 10/11 索引
    expect('sqltext-unique-index', local['sqltext-unique-index'].sample, 'CREATE UNIQUE INDEX idx_users_tenant_email ON users (tenant_id, email);')
    expect('sqltext-index', 'orders||status, created_at\n\nCREATE TABLE orders (id INT, status VARCHAR(10), created_at TIMESTAMP);', 'CREATE INDEX idx_orders_status_created_at ON orders (status, created_at);')
    bad('sqltext-index', 'orders|bad-name|status\n\nCREATE TABLE orders (status VARCHAR(10));', /索引名不合法/)
    bad('sqltext-unique-index', 'orders|idx_x|nope\n\nCREATE TABLE orders (status VARCHAR(10));', /不存在字段/)

    // 12/13 JSON 元数据
    const jsonMeta = run('sqltext-to-json', local['sqltext-to-json'].sample)
    match('sqltext-to-json', local['sqltext-to-json'].sample, /"table": "users"[\s\S]*"comment": "姓名"[\s\S]*"default": "'active'"/)
    match('sqltext-from-json', jsonMeta, /CREATE TABLE users \([\s\S]*status VARCHAR\(16\) NOT NULL DEFAULT 'active' CHECK \(status IN \('active', 'disabled'\)\)[\s\S]*tenant_id BIGINT REFERENCES tenants\(id\)/)
    expect('sqltext-from-json', local['sqltext-from-json'].sample, "-- 表说明：文章表\nCREATE TABLE articles (\n  id BIGINT NOT NULL PRIMARY KEY,\n  title VARCHAR(120) NOT NULL COMMENT '标题',\n  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),\n  views INT NOT NULL DEFAULT 0,\n  author_id BIGINT REFERENCES users(id),\n  UNIQUE (title, author_id)\n);")
    bad('sqltext-from-json', '{"table":"t","columns":[{"name":"a","type":"INT","primary":true}],"primaryKey":[]}', /不一致/)
    bad('sqltext-from-json', '{"table":"t","columns":[]}', /非空数组/)
    bad('sqltext-from-json', '{"table":"t","columns":[{"name":"a","type":"INT","notNull":"yes"}]}', /布尔值/)

    // 14 迁移
    const mig = run('sqltext-migration', local['sqltext-migration'].sample)
    ok('迁移新增字段', /ADD COLUMN phone VARCHAR\(20\);/.test(mig))
    ok('迁移改类型', /ALTER COLUMN name TYPE VARCHAR\(100\);/.test(mig))
    ok('迁移增删默认值', /ALTER COLUMN status SET DEFAULT 'pending';/.test(mig))
    ok('迁移注释', /COMMENT ON COLUMN users\.status IS '状态';/.test(mig))
    ok('迁移人工提示', /字段 email 的唯一\/检查\/外键约束有变化/.test(mig))
    expect('sqltext-migration', 'CREATE TABLE t (a INT);\n\nCREATE TABLE t (a INT);', '表结构一致，无需迁移。')
    bad('sqltext-migration', 'CREATE TABLE t (a INT);\n\nCREATE TABLE u (a INT);', /表名不同/)
    match('sqltext-migration', 'CREATE TABLE t (a INT, b INT);\n\nCREATE TABLE t (a INT);', /DROP COLUMN b;/)

    // 15 检查
    const lint = run('sqltext-lint', local['sqltext-lint'].sample)
    ok('lint 报保留字与缺注释', /表名 order 是常见 SQL 保留字/.test(lint) && /字段名 order 是常见 SQL 保留字/.test(lint) && /4 个字段缺少注释/.test(lint))
    const lint2 = run('sqltext-lint', 'CREATE TABLE t (id INT PRIMARY KEY UNIQUE, code VARCHAR(10) AUTO_INCREMENT, name VARCHAR);')
    ok('lint 报冗余与类型提示', /不是常见整数类型/.test(lint2) && /UNIQUE 冗余/.test(lint2) && /未指定长度/.test(lint2))
    expect('sqltext-lint', 'CREATE TABLE t (id BIGINT NOT NULL PRIMARY KEY COMMENT \'编号\');', '检查通过：未发现明显问题（共 1 个字段，主键：id）。')
    bad('sqltext-lint', 'CREATE TABLE t (id INT', /仅支持单条 CREATE TABLE/)

    // 16 数据字典
    match('sqltext-data-dict', local['sqltext-data-dict'].sample, /^# products 数据字典[\s\S]*\| 4 \| price \| DECIMAL\(10, 2\) \| 是 \| CHECK \(price >= 0\) \| 0 \| 售价 \|/)
    match('sqltext-data-dict', 'CREATE TABLE t (a INT CHECK (a > 0) COMMENT \'x|y\');', /x\\\|y/)

    // 17 CSV
    match('sqltext-columns-csv', local['sqltext-columns-csv'].sample, /^序号,字段名,类型,非空,主键,唯一,自增,默认值,外键,检查约束,注释\n1,id,BIGINT,是,是,否,否,,,,/)
    match('sqltext-columns-csv', local['sqltext-columns-csv'].sample, /"标题, 含逗号"/)

    // 18 INSERT
    expect('sqltext-insert', local['sqltext-insert'].sample, "INSERT INTO users (id, name, active, note, code) VALUES\n  (1, '小陈', TRUE, '喜欢\"SQL\"', '007'),\n  (2, '小林', FALSE, NULL, 'A-12'),\n  (3, '阿周', TRUE, NULL, NULL);")
    match('sqltext-insert', 't\nid,v\n1,2\n2,3', /合计|INSERT INTO t \(id, v\) VALUES/)
    match('sqltext-insert', 't\nid,v\n1,2\n2,3', /\(2, 3\);/)
    bad('sqltext-insert', 't\nid,v\n1', /列/)
    bad('sqltext-insert', 't\nid,id\n1,2', /重复/)
    bad('sqltext-insert', 't\nid\n"1', /未闭合/)

    // 19 INSERT 转 CSV
    expect('sqltext-from-insert', local['sqltext-from-insert'].sample, "id,name,active,note\n1,小陈,true,喜欢'SQL'\n2,小林,false,NULL\n3,007号,true,\n4,\"a,b\",true,\"多行\n文本\"")
    bad('sqltext-from-insert', 'INSERT INTO t VALUES (1);', /列清单/)
    bad('sqltext-from-insert', 'INSERT INTO t (a) VALUES (NOW());', /不支持的值表达式/)
    bad('sqltext-from-insert', 'INSERT INTO t (a) VALUES (1); INSERT INTO u (a) VALUES (2);', /不一致/)
    bad('sqltext-from-insert', 'INSERT INTO t (a) VALUES (1, 2);', /值元组/)

    // 20 UPDATE
    expect('sqltext-update', local['sqltext-update'].sample, "UPDATE users SET name = '小陈', age = 28, phone = '013800000000' WHERE id = 1;\nUPDATE users SET name = '小林', age = NULL, phone = '007' WHERE id = 2;\nUPDATE users SET name = '阿周', age = 31, phone = NULL WHERE id = 3;")
    bad('sqltext-update', 'users|id\nid,name\n1,a\n1,b', /键值重复/)
    bad('sqltext-update', 'users|id\nid,name\n,a', /为空/)
    bad('sqltext-update', 'users|uid\nid,name\n1,a', /缺少键字段/)

    // 21 UPSERT
    expect('sqltext-upsert', local['sqltext-upsert'].sample, "INSERT INTO users (id, name, email, active) VALUES\n  (1, '小陈', 'chen@example.com', TRUE),\n  (2, '小林', 'lin@example.com', FALSE),\n  (3, '阿周', NULL, TRUE)\nON CONFLICT (id) DO UPDATE SET\n  name = EXCLUDED.name,\n  email = EXCLUDED.email,\n  active = EXCLUDED.active;")
    bad('sqltext-upsert', 'users|id|name\nid,name,extra\n1,a,b', /未声明的列/)
    bad('sqltext-upsert', 'users|id|id\nid\n1', /不能与键字段重复/)
    bad('sqltext-upsert', 'users|id|name\nid,name\n1', /列/)

    // 22 SELECT
    expect('sqltext-select', local['sqltext-select'].sample, "SELECT id, name, email\nFROM users\nWHERE status = 'active' AND age >= 18\nORDER BY created_at DESC, id DESC\nLIMIT 10;")
    expect('sqltext-select', 'logs|*||id DESC|5', 'SELECT *\nFROM logs\nORDER BY id DESC\nLIMIT 5;')
    bad('sqltext-select', 'logs|||id DESC|5', /字段列表不能为空/)
    bad('sqltext-select', 'users|id|WHERE a=1||', /不要再写 WHERE/)
    bad('sqltext-select', 'users|id||id|0', /1 至 1000000/)
    bad('sqltext-select', 'users|id||id', /5 段/)
    bad('sqltext-select', 'users|id; DROP TABLE x|||', /分号或注释/)

    // 23 WHERE
    expect('sqltext-where', local['sqltext-where'].sample,
      "WHERE status = 'active'\n  AND age >= 18\n  AND score BETWEEN 60 AND 100\n  AND name LIKE '张%'\n  AND deleted_at IS NULL\n  AND role IN ('admin')\n  AND vip != TRUE;")
    match('sqltext-where', 'id|IN|1, 2,3\ncode|NOT IN|001,A-2\nname|NOT LIKE|%@%', /id IN \(1, 2, 3\)[\s\S]*code NOT IN \('001', 'A-2'\)[\s\S]*name NOT LIKE '%@%'/)
    bad('sqltext-where', 'id|=|NULL', /IS NULL/)
    bad('sqltext-where', 'id|IS NULL|x', /留空/)
    bad('sqltext-where', 'id|BETWEEN|1', /两个/)
    bad('sqltext-where', 'id|OR|1', /运算符不受支持/)

    // 24 分页
    expect('sqltext-pagination', local['sqltext-pagination'].sample,
      "SELECT id, name, created_at\nFROM users\nWHERE status = 'active'\nORDER BY created_at DESC, id DESC\nLIMIT 20 OFFSET 40;")
    match('sqltext-pagination', 'postgres|1|10\nSELECT * FROM t', /LIMIT 10 OFFSET 0;/)
    match('sqltext-pagination', 'sqlserver|2|25\nSELECT * FROM t ORDER BY id', /OFFSET 25 ROWS FETCH NEXT 25 ROWS ONLY;/)
    bad('sqltext-pagination', 'sqlserver|1|10\nSELECT * FROM t', /ORDER BY/)
    bad('sqltext-pagination', 'mysql|1|10\nSELECT * FROM t LIMIT 5', /已包含/)
    bad('sqltext-pagination', 'mysql|0|10\nSELECT * FROM t', /页码/)
    bad('sqltext-pagination', 'oracle|1|10\nSELECT * FROM t', /方言/)
    bad('sqltext-pagination', 'mysql|1|10\nDELETE FROM t', /SELECT 或 WITH/)
    match('sqltext-pagination', "postgres|1|10\n-- 注释\nSELECT 'a;b' AS x; -- 尾注释", /^SELECT 'a;b' AS x\nLIMIT 10 OFFSET 0;$/)
    bad('sqltext-pagination', 'mysql|1|10\nSELECT 1; DELETE FROM t', /恰好一条/)
    bad('sqltext-pagination', 'mysql|1|10\n-- 只有注释', /恰好一条/)

    // 25 合并
    match('sqltext-union', local['sqltext-union'].sample, /UNION ALL/); ok('合并计数', (run('sqltext-union', local['sqltext-union'].sample).match(/UNION ALL/g) || []).length === 2)
    bad('sqltext-union', 'SELECT 1', /至少需要两段/)
    bad('sqltext-union', 'SELECT 1\n---\nDELETE FROM t', /不是 SELECT/)
    bad('sqltext-union', 'SELECT 1\n---\nSELECT 2; SELECT 3', /恰好包含一条/)

    // 26 CTE
    expect('sqltext-cte', local['sqltext-cte'].sample,
      "WITH paid_orders AS (\n  SELECT id, user_id, amount FROM orders WHERE status = 'paid'\n),\nbig_orders AS (\n  SELECT id, user_id, amount FROM paid_orders WHERE amount >= 100\n)\nSELECT * FROM big_orders;")
    bad('sqltext-cte', 'a,b\nSELECT 1', /名称有 2 个，但查询有 1 段/)
    bad('sqltext-cte', 'a,b\nSELECT 1\n---\nUPDATE t SET x=1', /不是 SELECT/)

    // 27 视图
    expect('sqltext-view', local['sqltext-view'].sample,
      "CREATE VIEW active_users (id, name, email) AS\nSELECT id, name, email\nFROM users\nWHERE status = 'active';")
    match('sqltext-view', 'v\nSELECT 1;', /^CREATE VIEW v AS\nSELECT 1;$/)
    bad('sqltext-view', 'v|a,a\nSELECT 1', /重复/)
    bad('sqltext-view', 'v\nSELECT 1; SELECT 2', /恰好包含一条/)

    // 28 JOIN
    expect('sqltext-join', local['sqltext-join'].sample,
      "SELECT u.id, u.name, o.amount, o.created_at\nFROM users u\nLEFT JOIN orders o ON u.id = o.user_id AND o.status = 'paid';")
    expect('sqltext-join', 'CROSS JOIN|sizes s|colors c||s.size, c.color', "SELECT s.size, c.color\nFROM sizes s\nCROSS JOIN colors c;")
    bad('sqltext-join', 'CROSS JOIN|a|b|a.id=b.id|c', /不需要 ON/)
    bad('sqltext-join', 'OUTER JOIN|a|b|a.id=b.id|c', /连接类型不支持/)
    bad('sqltext-join', 'LEFT JOIN|a|b||c', /需要填写 ON/)

    // 29 聚合
    expect('sqltext-aggregate', local['sqltext-aggregate'].sample,
      "SELECT status, COUNT(*) AS order_count, SUM(amount) AS revenue, AVG(amount) AS avg_amount\nFROM orders\nWHERE created_at >= '2026-01-01'\nGROUP BY status\nORDER BY status;")
    expect('sqltext-aggregate', 'logs||COUNT(*) AS total, MAX(id) AS max_id|', "SELECT COUNT(*) AS total, MAX(id) AS max_id\nFROM logs;")
    bad('sqltext-aggregate', 'logs|id|COUNT(*) + 1|', /括号后只能跟 AS 别名/)
    bad('sqltext-aggregate', 'logs|id|SUM()|', /不能为空/)
    bad('sqltext-aggregate', 'logs|id|COUNT(*) AS n|WHERE 1=1', /不要再写 WHERE/)

    // 30 CASE
    expect('sqltext-case-expr', local['sqltext-case-expr'].sample,
      "CASE status\n  WHEN 'paid' THEN '已支付'\n  WHEN 'refund' THEN '已退款'\n  WHEN 'pending' THEN '待支付'\n  WHEN 0 THEN '未启用'\n  ELSE '未知状态'\nEND AS status_label")
    expect('sqltext-case-expr', 'level||\n1|低', "CASE level\n  WHEN 1 THEN '低'\nEND")
    bad('sqltext-case-expr', 'status||\na|1\na|2', /匹配值重复/)
    bad('sqltext-case-expr', 'status||label\n1|', /不能为空/)
    bad('sqltext-case-expr', 'status|默认|bad-alias\na|b', /列别名不合法/)

    // 31 绑定
    match('sqltext-param-bind', local['sqltext-param-bind'].sample, /status = 'paid'[\s\S]*amount >= 100[\s\S]*active = TRUE[\s\S]*IS NOT DISTINCT FROM NULL[\s\S]*created_at::date = '2026-01-01'/)
    expect('sqltext-param-bind', '{"n":3,"s":"O\'Reilly"}\nSELECT * FROM t WHERE n = :n AND s = :s AND c = :n -- :x', "SELECT * FROM t WHERE n = 3 AND s = 'O''Reilly' AND c = 3 -- :x")
    bad('sqltext-param-bind', '{"a":1,"b":2}\nSELECT :a', /未使用/)
    bad('sqltext-param-bind', '{"a":[1]}\nSELECT :a', /仅支持/)
    bad('sqltext-param-bind', '{"a":9007199254740993}\nSELECT :a', /安全整数/)

    // 32 提取
    expect('sqltext-param-extract', local['sqltext-param-extract'].sample,
      '命名参数（按首次出现顺序）：\n1. status：3 处\n2. minAmount：1 处\n3. maxAmount：1 处\n4. since：1 处\n共 4 个命名参数，6 处占位。')
    expect('sqltext-param-extract', "SELECT ':x', 1::int -- :y\n/* :z */", '未发现 :name 形式的命名参数。')
    bad('sqltext-param-extract', '   ', /请输入 SQL/)

    // 33 占位编号
    expect('sqltext-placeholder-number', local['sqltext-placeholder-number'].sample,
      "SELECT id, name\nFROM users\nWHERE status = $1 AND age >= $2\n  AND note <> '?' -- 这里 ? 不替换\nORDER BY id;")
    match('sqltext-placeholder-number', 'SELECT ?, "?", \'?\', /* ? */ ?', /\$1, "\?", '\?', \/\* \? \*\/ \$2/)

    // 34/35/36 引号与 LIKE
    expect('sqltext-quote-ident', local['sqltext-quote-ident'].sample, '"user"\n"order"\n"first name"\n"say""hi"""')
    expect('sqltext-quote-literal', local['sqltext-quote-literal'].sample, "'O''Reilly'\n'100%'\n'  前后空格  '\n'it''s a ''test'''")
    match('sqltext-quote-literal', "a\n \n b", /^'a'\n' b'$/)
    bad('sqltext-quote-literal', '  \n\n', /至少输入/)
    expect('sqltext-like-escape', local['sqltext-like-escape'].sample, "LIKE '%100!%%' ESCAPE '!'\nLIKE '%a!_b%' ESCAPE '!'\nLIKE '%hi!!%' ESCAPE '!'\nLIKE '%销售!_50!%%' ESCAPE '!'")
    match('sqltext-like-escape', "O'Reilly", /^LIKE '%O''Reilly%' ESCAPE '!'$/)

    // 37 去注释
    expect('sqltext-comment-strip', local['sqltext-comment-strip'].sample,
      "SELECT id, name\nFROM users\nWHERE note = '-- 不是注释' AND status = 'active';")
    bad('sqltext-comment-strip', '/* 只有注释 */', /没有可保留/)
    bad('sqltext-comment-strip', 'SELECT 1 /* 未闭合', /未闭合/)

    // 38 拆分
    expect('sqltext-split-statements', local['sqltext-split-statements'].sample,
      "1. CREATE TABLE notes (id BIGINT PRIMARY KEY, body VARCHAR(200));\n2. INSERT INTO notes (id, body) VALUES (1, 'a;b');\n3. UPDATE notes SET body = 'c' WHERE id = 1;\n共 3 条语句。")
    match('sqltext-split-statements', "SELECT 'a;b'; SELECT 2", /^1\. SELECT 'a;b';\n2\. SELECT 2;\n共 2 条语句。$/)
    bad('sqltext-split-statements', '-- only comment', /未找到可拆分/)

    // 39 推断建表
    expect('sqltext-infer-ddl', local['sqltext-infer-ddl'].sample,
      "CREATE TABLE survey (\n  id BIGINT NOT NULL,\n  name TEXT NOT NULL,\n  score DOUBLE PRECISION,\n  joined DATE NOT NULL,\n  active BOOLEAN NOT NULL,\n  code TEXT NOT NULL,\n  note TEXT\n);")
    match('sqltext-infer-ddl', 't\na,b,c,d\n123456789012345678901,1e3,2026-01-01 08:00:00,true', /DECIMAL\(38, 0\) NOT NULL[\s\S]*DOUBLE PRECISION NOT NULL[\s\S]*TIMESTAMP NOT NULL[\s\S]*BOOLEAN NOT NULL/)
    match('sqltext-infer-ddl', 't\na\n001', /a TEXT NOT NULL/)
    match('sqltext-infer-ddl', 't\na\n2026-02-30', /a TEXT NOT NULL/)
    bad('sqltext-infer-ddl', 't\nid\n', /至少需要一行表头|缺少 CSV 数据/)

    // 40 关键字大写
    match('sqltext-keyword-case', local['sqltext-keyword-case'].sample, /^SELECT u\.id, u\.name, COUNT\(o\.id\) AS order_count\nFROM users u\nLEFT JOIN orders o ON o\.user_id = u\.id\nWHERE u\.status = 'select' AND o\.amount >= 100\nGROUP BY u\.id, u\.name\nORDER BY order_count DESC;$/)
    bad('sqltext-keyword-case', '   ', /请输入 SQL/)

    // 额外边界：CSV 解析、DDL 引号与注释
    match('sqltext-columns', '-- 说明\nCREATE TABLE IF NOT EXISTS "user" (\n "id" BIGINT PRIMARY KEY COMMENT \'主键\',\n `amount` DECIMAL(10,2) DEFAULT 0\n);', /表 user：共 2 个字段，主键：id/)
    match('sqltext-columns', 'CREATE TABLE t (a VARCHAR(10) DEFAULT \'x,y\', b INT, CONSTRAINT pk_t PRIMARY KEY (a));', /主键：a[\s\S]*默认 'x,y'/)
    bad('sqltext-create-table', 't\na|VARCHAR(10)|UNIQUE UNIQUE', /重复声明 UNIQUE/)
    bad('sqltext-create-table', 't\na|INT|PRIMARY KEY NULL', /冲突/)
    bad('sqltext-columns', 'CREATE TABLE t (a INT, b INT, PRIMARY KEY (a), PRIMARY KEY (b));', /PRIMARY KEY 重复声明/)
    bad('sqltext-from-insert', 'INSERT INTO t (a) VALUES (\'x\' || \'y\');', /不支持|多余内容/)

    if (failed) { console.error('sqltext.js 自测失败：' + failed + '/' + (passed + failed)); process.exitCode = 1 }
    else console.log('sqltext.js 自测通过：' + passed + ' 项断言（40 个 sqltext- 工具）。')
  }
})()
