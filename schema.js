/* schema.js —— 40 个 JSON Schema、类型推断与数据结构文档工具（cat=dev，id 前缀 schema-）
 * 自包含 IIFE：沿用 add(id, 分类, 名称, 说明, 示例, {动作: 输入=>输出}) 注册格式；
 * 纯离线文本处理：不联网、不执行 Schema/生成的数据、不读写文件，只生成文本。
 * 默认按 JSON Schema Draft 2020-12 的常用子集工作：支持 type、enum、const、properties、
 *   required、additionalProperties、patternProperties、items、prefixItems、contains、
 *   min/max 系列、pattern、format（内置 email/date/time/date-time/uuid/uri/ipv4）、
 *   multipleOf、uniqueItems、allOf/anyOf/oneOf/not、本地 JSON Pointer $ref 与 $defs/definitions。
 * 不支持远程 $ref、$anchor/$dynamicRef、if/then/else、dependentRequired/dependentSchemas、
 *   unevaluated*、propertyNames 等校验语义（相关工具会在说明中注明）。
 * 直接运行 node schema.js 可执行内置自测。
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
  const trunc = (s, n = 40) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s }
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v))
  function put(o, k, v) {
    Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
    return o
  }

  const DRAFT = 'https://json-schema.org/draft/2020-12/schema'
  const TYPE_ORDER = ['null', 'boolean', 'integer', 'number', 'string', 'array', 'object']
  const TYPE_SET = new Set(TYPE_ORDER)

  const SINGLE_SUB = new Set(['items', 'additionalProperties', 'unevaluatedProperties', 'additionalItems', 'unevaluatedItems', 'contains', 'not', 'if', 'then', 'else', 'propertyNames', 'contentSchema'])
  const ARRAY_SUB = new Set(['prefixItems', 'allOf', 'anyOf', 'oneOf'])
  const MAP_SUB = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'])
  const ANNOTATION_KEYS = new Set(['title', 'description', 'default', 'examples', '$comment', '$schema', '$id', 'deprecated', 'readOnly', 'writeOnly', 'contentMediaType', 'contentEncoding'])
  const STRIP_KEYS = ['title', 'description', 'examples', '$comment', 'readOnly', 'writeOnly', 'deprecated']

  /* ---------- 值工具 ---------- */

  function canonValue(v) {
    if (Array.isArray(v)) return v.map(canonValue)
    if (isObj(v)) {
      const o = {}
      for (const k of Object.keys(v).sort()) put(o, k, canonValue(v[k]))
      return o
    }
    return v
  }
  const stableJson = v => JSON.stringify(canonValue(v))
  const deepEqual = (a, b) => stableJson(a) === stableJson(b)

  function valueType(v) {
    if (v === null) return 'null'
    if (Array.isArray(v)) return 'array'
    const t = typeof v
    if (t === 'boolean') return 'boolean'
    if (t === 'number') return Number.isInteger(v) ? 'integer' : 'number'
    if (t === 'string') return 'string'
    if (t === 'object') return 'object'
    return t
  }
  function typeAllowsValue(spec, v) {
    if (spec === undefined) return true
    const arr = Array.isArray(spec) ? spec : [spec]
    const at = valueType(v)
    return arr.some(t => t === at || (t === 'number' && at === 'integer'))
  }
  function canonTypes(spec) {
    let arr = Array.isArray(spec) ? spec.slice() : [spec]
    arr = [...new Set(arr)]
    if (arr.includes('number')) arr = arr.filter(t => t !== 'integer')
    return TYPE_ORDER.filter(t => arr.includes(t))
  }
  function validYmd(y, m, d) {
    if (m < 1 || m > 12 || d < 1) return false
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return d <= days[m - 1]
  }

  /* ---------- 解析与分隔 ---------- */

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

  function splitDocs(source, what) {
    const t = txt(source).trim()
    if (!t) fail('输入不能为空：请用单独一行 --- 分隔' + what)
    const parts = t.split(/\n[ \t]*---[ \t]*(?=\n|$)/).map(x => x.trim())
    if (parts.length !== 2 || !parts[0] || !parts[1]) fail('请用单独一行 --- 分隔' + what + '（--- 前后各放一份内容）')
    return parts
  }

  function splitConfigSchema(source, hint) {
    const parts = splitDocs(source, hint + '与 Schema')
    return parts
  }

  function splitHeaderData(source, firstHint) {
    const t = txt(source)
    const i = t.indexOf('\n')
    if (i < 0) fail('首行填写' + firstHint + '，换行后粘贴带表头的 CSV 数据')
    const head = t.slice(0, i).trim(), data = t.slice(i + 1).trim()
    if (!head) fail('首行' + firstHint + '不能为空')
    if (!data) fail('缺少 CSV 数据（第一行应为列名，其后至少一行数据）')
    return [head, data]
  }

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

  const csvCell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }

  /* ---------- Schema 结构校验 ---------- */

  function assertSchemaNode(node, label, path, depth) {
    if (depth > 64) fail(label + ' 在 ' + path + ' 的嵌套超过 64 层')
    if (typeof node === 'boolean') return
    if (!isObj(node)) fail(label + ' 在 ' + path + ' 必须是 Schema 对象或布尔值')
    for (const k of ['$schema', '$id', '$ref', '$comment', 'title', 'description', 'format', 'pattern']) {
      if (own(node, k)) {
        if (typeof node[k] !== 'string') fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是字符串')
        if (k === '$ref' && !node[k].trim()) fail(label + ' 在 ' + path + ' 的 $ref 不能为空')
      }
    }
    if (typeof node.pattern === 'string') {
      try { new RegExp(node.pattern) } catch { fail(label + ' 在 ' + path + ' 的 pattern 不是有效正则：' + trunc(node.pattern, 60)) }
    }
    if (own(node, 'type')) {
      const arr = Array.isArray(node.type) ? node.type : [node.type]
      if (Array.isArray(node.type) && !node.type.length) fail(label + ' 在 ' + path + ' 的 type 数组不能为空')
      for (const x of arr) if (typeof x !== 'string' || !TYPE_SET.has(x)) fail(label + ' 在 ' + path + ' 的 type 含不支持的类型：' + trunc(x, 20) + '（支持 ' + TYPE_ORDER.join('/') + '）')
    }
    if (own(node, 'enum') && (!Array.isArray(node.enum) || !node.enum.length)) fail(label + ' 在 ' + path + ' 的 enum 必须是非空数组')
    if (own(node, 'required') && (!Array.isArray(node.required) || node.required.some(x => typeof x !== 'string'))) fail(label + ' 在 ' + path + ' 的 required 必须是字符串数组')
    for (const k of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf']) {
      if (own(node, k)) {
        if (typeof node[k] !== 'number' || !Number.isFinite(node[k])) fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是有限数字（Draft 2020-12 数值形式）')
        if (k === 'multipleOf' && node[k] <= 0) fail(label + ' 在 ' + path + ' 的 multipleOf 必须大于 0')
      }
    }
    for (const k of ['minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties', 'minContains', 'maxContains']) {
      if (own(node, k) && !(Number.isInteger(node[k]) && node[k] >= 0)) fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是非负整数')
    }
    if (own(node, 'uniqueItems') && typeof node.uniqueItems !== 'boolean') fail(label + ' 在 ' + path + ' 的 uniqueItems 必须是布尔值')
    if (own(node, 'examples') && !Array.isArray(node.examples)) fail(label + ' 在 ' + path + ' 的 examples 必须是数组')
    for (const k of ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']) {
      if (own(node, k)) {
        if (!isObj(node[k])) fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是对象')
        for (const [name, sub] of Object.entries(node[k])) {
          if (k === 'patternProperties') {
            try { new RegExp(name) } catch { fail(label + ' 在 ' + path + ' 的 patternProperties 含无效正则：' + trunc(name, 60)) }
          }
          assertSchemaNode(sub, label, path + '.' + k + '.' + name, depth + 1)
        }
      }
    }
    for (const k of ['additionalProperties', 'unevaluatedProperties', 'additionalItems', 'unevaluatedItems', 'items', 'contains', 'not', 'if', 'then', 'else', 'propertyNames', 'contentSchema']) {
      if (own(node, k)) {
        if (k === 'items' && Array.isArray(node[k])) fail(label + ' 在 ' + path + ' 的 items 不支持数组形式，请改用 prefixItems')
        if (typeof node[k] !== 'boolean' && !isObj(node[k])) fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是 Schema 对象或布尔值')
        assertSchemaNode(node[k], label, path + '.' + k, depth + 1)
      }
    }
    for (const k of ['prefixItems', 'allOf', 'anyOf', 'oneOf']) {
      if (own(node, k)) {
        if (!Array.isArray(node[k])) fail(label + ' 在 ' + path + ' 的 ' + k + ' 必须是数组')
        if (k !== 'prefixItems' && !node[k].length) fail(label + ' 在 ' + path + ' 的 ' + k + ' 不能为空数组')
        node[k].forEach((sub, i) => assertSchemaNode(sub, label, path + '.' + k + '[' + i + ']', depth + 1))
      }
    }
  }
  function assertSchema(root, label = 'Schema') { assertSchemaNode(root, label, '$', 0); return root }

  /* ---------- 本地 JSON Pointer 引用 ---------- */

  const escapePtr = seg => String(seg).replace(/~/g, '~0').replace(/\//g, '~1')
  const unescapePtr = seg => seg.replace(/~1/g, '/').replace(/~0/g, '~')

  function resolveRef(root, ref) {
    if (typeof ref !== 'string' || !ref.trim()) fail('$ref 必须是非空字符串')
    if (ref === '#') return root
    if (!ref.startsWith('#/')) fail('仅支持以 #/ 开头的本地 JSON Pointer 引用，无法解析：' + trunc(ref, 60))
    let frag = ref.slice(1)
    try { frag = decodeURIComponent(frag) } catch { fail('引用包含无效的百分号编码：' + trunc(ref, 60)) }
    let cur = root
    for (const seg of frag.split('/').slice(1).map(unescapePtr)) {
      if (Array.isArray(cur)) {
        if (!/^(?:0|[1-9]\d*)$/.test(seg) || Number(seg) >= cur.length) fail('无法解析引用：' + trunc(ref, 60))
        cur = cur[Number(seg)]
      } else if (isObj(cur)) {
        if (!own(cur, seg)) fail('无法解析引用：' + trunc(ref, 60))
        cur = cur[seg]
      } else fail('无法解析引用：' + trunc(ref, 60))
    }
    return cur
  }
  function tryResolveRef(root, ref) {
    try { return { ok: true, target: resolveRef(root, ref) } }
    catch (e) { return { ok: false, reason: e.message } }
  }

  /* ---------- Schema 子结构通用遍历 / 映射 ---------- */

  function mapSchemaChildren(node, fn) {
    if (!isObj(node)) return clone(node)
    const out = {}
    for (const [k, v] of Object.entries(node)) {
      if (SINGLE_SUB.has(k)) {
        put(out, k, (typeof v === 'boolean' || isObj(v)) ? fn(v) : clone(v))
      } else if (ARRAY_SUB.has(k)) {
        put(out, k, Array.isArray(v) ? v.map(x => (typeof x === 'boolean' || isObj(x)) ? fn(x) : clone(x)) : clone(v))
      } else if (MAP_SUB.has(k)) {
        if (isObj(v)) {
          const m = {}
          for (const [name, sv] of Object.entries(v)) put(m, name, (typeof sv === 'boolean' || isObj(sv)) ? fn(sv) : clone(sv))
          put(out, k, m)
        } else put(out, k, clone(v))
      } else put(out, k, clone(v))
    }
    return out
  }

  function mapSchemaChildrenKeyed(node, fn) {
    if (!isObj(node)) return clone(node)
    const out = {}
    for (const [k, v] of Object.entries(node)) {
      if (SINGLE_SUB.has(k)) {
        put(out, k, (typeof v === 'boolean' || isObj(v)) ? fn(k, v) : clone(v))
      } else if (ARRAY_SUB.has(k)) {
        put(out, k, Array.isArray(v) ? v.map((x, i) => (typeof x === 'boolean' || isObj(x)) ? fn(k + '[' + i + ']', x) : clone(x)) : clone(v))
      } else if (MAP_SUB.has(k)) {
        if (isObj(v)) {
          const m = {}
          for (const [name, sv] of Object.entries(v)) put(m, name, (typeof sv === 'boolean' || isObj(sv)) ? fn(k + '.' + name, sv) : clone(sv))
          put(out, k, m)
        } else put(out, k, clone(v))
      } else put(out, k, clone(v))
    }
    return out
  }

  function mapSchemaDeep(node, fn) {
    if (!isObj(node)) return fn(node)
    return fn(mapSchemaChildren(node, child => mapSchemaDeep(child, fn)))
  }

  function visitSchemaTree(node, path, cb) {
    cb(node, path)
    if (!isObj(node)) return
    for (const k of SINGLE_SUB) {
      if (own(node, k) && (typeof node[k] === 'boolean' || isObj(node[k]))) visitSchemaTree(node[k], path + '.' + k, cb)
    }
    for (const k of ARRAY_SUB) {
      if (Array.isArray(node[k])) node[k].forEach((x, i) => { if (typeof x === 'boolean' || isObj(x)) visitSchemaTree(x, path + '.' + k + '[' + i + ']', cb) })
    }
    for (const k of MAP_SUB) {
      if (isObj(node[k])) for (const [name, sv] of Object.entries(node[k])) if (typeof sv === 'boolean' || isObj(sv)) visitSchemaTree(sv, path + '.' + k + '.' + name, cb)
    }
  }

  /* ---------- 格式化 / 校验 ---------- */

  function formatPath(path) {
    let out = '$'
    for (const seg of path) {
      if (typeof seg === 'number') out += '[' + seg + ']'
      else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) out += '.' + seg
      else out += '[' + JSON.stringify(seg) + ']'
    }
    return out
  }

  function formatOk(format, s) {
    switch (format) {
      case 'email': return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
      case 'date': {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
        return !!(m && validYmd(+m[1], +m[2], +m[3]))
      }
      case 'time': {
        const m = /^(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))?$/.exec(s)
        if (!m) return false
        if (+m[1] > 23 || +m[2] > 59 || +m[3] > 59) return false
        return m[4] === undefined || (+m[4] <= 23 && +m[5] <= 59)
      }
      case 'date-time': {
        const m = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/.exec(s)
        if (!m) return false
        if (!validYmd(+m[1], +m[2], +m[3])) return false
        if (+m[4] > 23 || +m[5] > 59 || +m[6] > 59) return false
        return m[7] === undefined || (+m[7] <= 23 && +m[8] <= 59)
      }
      case 'uuid': return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
      case 'uri': return /^[A-Za-z][A-Za-z0-9+.-]*:[^\s]+$/.test(s)
      case 'ipv4': {
        const p = s.split('.')
        return p.length === 4 && p.every(x => /^(?:0|[1-9]\d{0,2})$/.test(x) && +x <= 255)
      }
      default: return null
    }
  }
  function checkFormat(format, s) { return formatOk(format, s) }

  function pushErr(errs, path, msg) { if (errs.length < 50) errs.push({ path: formatPath(path), message: msg }) }

  function validateNode(root, schema, data, path, errs, depth, refStack) {
    if (errs.length >= 50) return
    if (depth > 200) { pushErr(errs, path, 'Schema 嵌套或引用超过 200 层，已停止校验'); return }
    if (schema === true) return
    if (schema === false) { pushErr(errs, path, '不允许任何值（Schema 为 false）'); return }
    if (!isObj(schema)) { pushErr(errs, path, 'Schema 节点不是对象或布尔值'); return }
    if (typeof schema.$ref === 'string') {
      const ref = schema.$ref, pk = formatPath(path)
      if (refStack.some(x => x.ref === ref && x.pk === pk)) { pushErr(errs, path, '检测到未消费数据的循环引用：' + ref); return }
      const target = resolveRef(root, ref)
      validateNode(root, target, data, path, errs, depth + 1, refStack.concat({ ref, pk }))
    }
    if (own(schema, 'type')) {
      const ts = Array.isArray(schema.type) ? schema.type : [schema.type]
      if (!ts.some(t => typeAllowsValue(t, data))) {
        pushErr(errs, path, '类型应为 ' + ts.join(' 或 ') + '，实际为 ' + valueType(data))
        return
      }
    }
    if (own(schema, 'const') && !deepEqual(data, schema.const)) { pushErr(errs, path, '值必须等于 const 指定的 ' + JSON.stringify(schema.const)); return }
    if (Array.isArray(schema.enum) && !schema.enum.some(v => deepEqual(v, data))) { pushErr(errs, path, '值不在 enum 允许的列表中'); return }

    if (Array.isArray(schema.allOf)) for (const sub of schema.allOf) validateNode(root, sub, data, path, errs, depth + 1, refStack)
    if (Array.isArray(schema.anyOf)) {
      let ok = false
      for (const sub of schema.anyOf) { const tmp = []; validateNode(root, sub, data, path, tmp, depth + 1, refStack); if (!tmp.length) { ok = true; break } }
      if (!ok) pushErr(errs, path, '不满足 anyOf 的任何分支')
    }
    if (Array.isArray(schema.oneOf)) {
      let cnt = 0
      for (const sub of schema.oneOf) { const tmp = []; validateNode(root, sub, data, path, tmp, depth + 1, refStack); if (!tmp.length) cnt++ }
      if (cnt !== 1) pushErr(errs, path, 'oneOf 要求恰好满足 1 个分支，实际满足 ' + cnt + ' 个')
    }
    if (own(schema, 'not') && (typeof schema.not === 'boolean' || isObj(schema.not))) {
      const tmp = []; validateNode(root, schema.not, data, path, tmp, depth + 1, refStack)
      if (!tmp.length) pushErr(errs, path, '值不得满足 not 所描述的条件')
    }

    if (typeof data === 'string') {
      const len = Array.from(data).length
      if (schema.minLength !== undefined && len < schema.minLength) pushErr(errs, path, '字符串长度至少为 ' + schema.minLength + '，实际为 ' + len)
      if (schema.maxLength !== undefined && len > schema.maxLength) pushErr(errs, path, '字符串长度最多为 ' + schema.maxLength + '，实际为 ' + len)
      if (typeof schema.pattern === 'string' && !(new RegExp(schema.pattern).test(data))) pushErr(errs, path, '不匹配 pattern：' + schema.pattern)
      if (typeof schema.format === 'string') { const ok = formatOk(schema.format, data); if (ok === false) pushErr(errs, path, '不是有效的 ' + schema.format + ' 格式') }
    } else if (typeof data === 'number') {
      if (schema.minimum !== undefined && data < schema.minimum) pushErr(errs, path, '不能小于 minimum ' + schema.minimum + '（实际 ' + data + '）')
      if (schema.exclusiveMinimum !== undefined && data <= schema.exclusiveMinimum) pushErr(errs, path, '必须大于 exclusiveMinimum ' + schema.exclusiveMinimum + '（实际 ' + data + '）')
      if (schema.maximum !== undefined && data > schema.maximum) pushErr(errs, path, '不能大于 maximum ' + schema.maximum + '（实际 ' + data + '）')
      if (schema.exclusiveMaximum !== undefined && data >= schema.exclusiveMaximum) pushErr(errs, path, '必须小于 exclusiveMaximum ' + schema.exclusiveMaximum + '（实际 ' + data + '）')
      if (schema.multipleOf !== undefined) {
        const q = data / schema.multipleOf
        if (Math.abs(q - Math.round(q)) > 1e-9) pushErr(errs, path, '必须是 multipleOf ' + schema.multipleOf + ' 的倍数（实际 ' + data + '）')
      }
    } else if (Array.isArray(data)) {
      const n = data.length
      if (schema.minItems !== undefined && n < schema.minItems) pushErr(errs, path, '数组元素至少 ' + schema.minItems + ' 个，实际 ' + n + ' 个')
      if (schema.maxItems !== undefined && n > schema.maxItems) pushErr(errs, path, '数组元素最多 ' + schema.maxItems + ' 个，实际 ' + n + ' 个')
      if (schema.uniqueItems === true) {
        const seen = new Set()
        for (let i = 0; i < n; i++) {
          const key = stableJson(data[i])
          if (seen.has(key)) { pushErr(errs, path, '数组元素必须唯一，第 ' + (i + 1) + ' 个元素与前面重复'); break }
          seen.add(key)
        }
      }
      let start = 0
      if (Array.isArray(schema.prefixItems)) {
        schema.prefixItems.forEach((sub, idx) => { if (idx < n) validateNode(root, sub, data[idx], path.concat(idx), errs, depth + 1, refStack) })
        start = schema.prefixItems.length
      }
      if (own(schema, 'items') && (typeof schema.items === 'boolean' || isObj(schema.items))) {
        for (let idx = start; idx < n; idx++) {
          if (schema.items === false) { pushErr(errs, path.concat(idx), '不允许出现额外元素（items 为 false）'); break }
          validateNode(root, schema.items, data[idx], path.concat(idx), errs, depth + 1, refStack)
        }
      }
      if (own(schema, 'contains') && (typeof schema.contains === 'boolean' || isObj(schema.contains))) {
        let cnt = 0
        for (let idx = 0; idx < n; idx++) {
          const tmp = []; validateNode(root, schema.contains, data[idx], path.concat(idx), tmp, depth + 1, refStack)
          if (!tmp.length) cnt++
        }
        const minC = schema.minContains === undefined ? 1 : schema.minContains
        if (cnt < minC) pushErr(errs, path, '至少需要 ' + minC + ' 个元素满足 contains，实际 ' + cnt + ' 个')
        if (schema.maxContains !== undefined && cnt > schema.maxContains) pushErr(errs, path, '最多允许 ' + schema.maxContains + ' 个元素满足 contains，实际 ' + cnt + ' 个')
      }
    } else if (isObj(data)) {
      const keys = Object.keys(data)
      const props = isObj(schema.properties) ? schema.properties : {}
      if (schema.minProperties !== undefined && keys.length < schema.minProperties) pushErr(errs, path, '对象属性至少 ' + schema.minProperties + ' 个，实际 ' + keys.length + ' 个')
      if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) pushErr(errs, path, '对象属性最多 ' + schema.maxProperties + ' 个，实际 ' + keys.length + ' 个')
      if (Array.isArray(schema.required)) for (const reqName of new Set(schema.required)) if (!own(data, reqName)) pushErr(errs, path, '缺少必填字段 "' + reqName + '"')
      const pats = isObj(schema.patternProperties) ? Object.entries(schema.patternProperties) : []
      for (const key of keys) {
        let matched = false
        if (own(props, key)) { matched = true; validateNode(root, props[key], data[key], path.concat(key), errs, depth + 1, refStack) }
        for (const [pat, sub] of pats) {
          if (new RegExp(pat).test(key)) { matched = true; validateNode(root, sub, data[key], path.concat(key), errs, depth + 1, refStack) }
        }
        if (!matched) {
          if (schema.additionalProperties === false) pushErr(errs, path.concat(key), '不允许出现额外字段 "' + key + '"（additionalProperties 为 false）')
          else if (typeof schema.additionalProperties === 'boolean') {
            if (schema.additionalProperties === true) continue
          } else if (isObj(schema.additionalProperties)) validateNode(root, schema.additionalProperties, data[key], path.concat(key), errs, depth + 1, refStack)
        }
      }
    }
  }

  function boundsMessages(s) {
    const out = []
    if (!isObj(s)) return out
    let L, Lx = false, H, Hx = false
    if (s.minimum !== undefined) { L = s.minimum; Lx = false }
    if (s.exclusiveMinimum !== undefined) { const e = s.exclusiveMinimum; if (L === undefined || e > L || (e === L && !Lx)) { L = e; Lx = true } }
    if (s.maximum !== undefined) { H = s.maximum; Hx = false }
    if (s.exclusiveMaximum !== undefined) { const e = s.exclusiveMaximum; if (H === undefined || e < H || (e === H && !Hx)) { H = e; Hx = true } }
    if (L !== undefined && H !== undefined && (L > H || (L === H && (Lx || Hx)))) out.push('数值上下界没有可用值（minimum/exclusiveMinimum 与 maximum/exclusiveMaximum 冲突）')
    if (s.minLength !== undefined && s.maxLength !== undefined && s.minLength > s.maxLength) out.push('minLength 大于 maxLength，字符串长度无解')
    if (s.minItems !== undefined && s.maxItems !== undefined && s.minItems > s.maxItems) out.push('minItems 大于 maxItems，数组长度无解')
    if (s.minProperties !== undefined && s.maxProperties !== undefined && s.minProperties > s.maxProperties) out.push('minProperties 大于 maxProperties，对象属性数无解')
    if (s.minContains !== undefined && s.maxContains !== undefined && s.minContains > s.maxContains) out.push('minContains 大于 maxContains，contains 命中数无解')
    return out
  }

  /* ---------- allOf 无损合并 ---------- */

  const MERGE_ANNOTATIONS = new Set(['title', 'description', 'default', 'examples', '$comment', '$id', '$schema', 'deprecated', 'readOnly', 'writeOnly', 'contentMediaType', 'contentEncoding'])

  function allowedActualTypes(spec) {
    const out = new Set()
    for (const t of (Array.isArray(spec) ? spec : [spec])) {
      if (t === 'number') { out.add('number'); out.add('integer') } else if (TYPE_SET.has(t)) out.add(t)
    }
    return out
  }
  function actualSetToTypeKeyword(set) {
    let arr = TYPE_ORDER.filter(t => set.has(t))
    if (arr.includes('number')) arr = arr.filter(t => t !== 'integer')
    return arr.length === 1 ? arr[0] : arr
  }
  function mergeArrayUnique(a, b) {
    const out = []
    for (const x of [...a, ...b]) if (!out.includes(x)) out.push(x)
    return out
  }

  function checkMergedSchema(s, path) {
    const bm = boundsMessages(s)
    if (bm.length) fail('allOf 合并冲突：' + path + ' 的 ' + bm[0])
    if (own(s, 'const') && own(s, 'enum') && !s.enum.some(v => deepEqual(v, s.const))) fail('allOf 合并冲突：' + path + ' 的 const 与 enum 无交集')
    if (own(s, 'type')) {
      if (own(s, 'const') && !typeAllowsValue(s.type, s.const)) fail('allOf 合并冲突：' + path + ' 的 const 不满足合并后的 type')
      if (Array.isArray(s.enum) && !s.enum.some(v => typeAllowsValue(s.type, v))) fail('allOf 合并冲突：' + path + ' 的 enum 与合并后的 type 无交集')
    }
  }

  function mergeKeyword(k, x, y, path) {
    if (deepEqual(x, y)) return clone(x)
    const cp = path + '.' + k
    if (MERGE_ANNOTATIONS.has(k)) return clone(x)
    if (k === 'required') {
      if (!Array.isArray(x) || !Array.isArray(y)) fail('allOf 合并冲突：' + cp + ' 必须是字符串数组')
      return mergeArrayUnique(x, y)
    }
    if (k === 'type') {
      const ix = allowedActualTypes(x), iy = allowedActualTypes(y)
      const inter = new Set([...ix].filter(t => iy.has(t)))
      if (!inter.size) fail('allOf 合并冲突：' + cp + ' 的类型（' + JSON.stringify(x) + ' 与 ' + JSON.stringify(y) + '）无交集')
      return actualSetToTypeKeyword(inter)
    }
    if (k === 'enum') {
      const out = []
      for (const v of x) if (y.some(w => deepEqual(v, w)) && !out.some(w => deepEqual(v, w))) out.push(clone(v))
      if (!out.length) fail('allOf 合并冲突：' + cp + ' 的 enum 无交集')
      return out
    }
    if (k === 'const') fail('allOf 合并冲突：' + cp + ' 的 const 值不同')
    if (['minimum', 'exclusiveMinimum', 'minLength', 'minItems', 'minProperties', 'minContains'].includes(k)) return Math.max(x, y)
    if (['maximum', 'exclusiveMaximum', 'maxLength', 'maxItems', 'maxProperties', 'maxContains'].includes(k)) return Math.min(x, y)
    if (k === 'uniqueItems') { if (typeof x === 'boolean' && typeof y === 'boolean') return x || y; fail('allOf 合并冲突：' + cp + ' 的 uniqueItems 必须是布尔值') }
    if (k === 'properties' || k === 'patternProperties' || k === '$defs' || k === 'definitions' || k === 'dependentSchemas') {
      if (!isObj(x) || !isObj(y)) fail('allOf 合并冲突：' + cp + ' 必须是对象')
      const out = clone(x)
      for (const [name, sv] of Object.entries(y)) {
        if (own(out, name)) put(out, name, mergeIntersection(out[name], sv, path + '.' + k + '.' + name))
        else put(out, name, clone(sv))
      }
      return out
    }
    if (SINGLE_SUB.has(k)) {
      if (['not', 'contains', 'if', 'then', 'else'].includes(k)) fail('allOf 合并冲突：' + cp + ' 在两个分支中不同，无法无损合并到同一关键字')
      return mergeIntersection(x, y, cp)
    }
    if (ARRAY_SUB.has(k)) {
      if (k === 'prefixItems' && Array.isArray(x) && Array.isArray(y)) {
        const len = Math.max(x.length, y.length), out = []
        for (let i = 0; i < len; i++) out.push(mergeIntersection(i < x.length ? x[i] : true, i < y.length ? y[i] : true, cp + '[' + i + ']'))
        return out
      }
      fail('allOf 合并冲突：' + cp + ' 在两个分支中不同，无法无损合并')
    }
    fail('allOf 合并冲突：' + cp + ' 在两个分支中不同（' + trunc(JSON.stringify(x), 36) + ' 与 ' + trunc(JSON.stringify(y), 36) + '），无法无损合并')
  }

  function mergeIntersection(a, b, path) {
    if (a === true) return clone(b)
    if (b === true) return clone(a)
    if (a === false || b === false) return false
    if (!isObj(a) || !isObj(b)) fail('allOf 合并冲突：' + path + ' 处不是可合并的 Schema 对象')
    const out = clone(a)
    for (const [k, v] of Object.entries(b)) {
      if (!own(out, k)) put(out, k, clone(v))
      else put(out, k, mergeKeyword(k, out[k], v, path))
    }
    checkMergedSchema(out, path)
    return out
  }

  function flattenAllOfNode(node, root, path, depth, stack, resolveTopRef) {
    if (depth > 40) fail('allOf 合并嵌套超过 40 层')
    if (typeof node === 'boolean') return node
    if (!isObj(node)) fail('allOf 合并遇到非法 Schema 节点：' + path)
    if (resolveTopRef && typeof node.$ref === 'string') {
      const ref = node.$ref
      if (stack.includes(ref)) fail('合并 allOf 时遇到循环引用：' + stack.concat(ref).join(' → '))
      const targetFlat = flattenAllOfNode(resolveRef(root, ref), root, path + '（' + ref + '）', depth + 1, stack.concat(ref), true)
      const sib = {}
      for (const [k, v] of Object.entries(node)) if (k !== '$ref') put(sib, k, v)
      if (!Object.keys(sib).length) return targetFlat
      return mergeIntersection(targetFlat, flattenAllOfNode(sib, root, path, depth + 1, stack, true), path)
    }
    const baseSrc = {}
    for (const [k, v] of Object.entries(node)) if (k !== 'allOf') put(baseSrc, k, v)
    const base = mapSchemaChildrenKeyed(baseSrc, (k, child) => flattenAllOfNode(child, root, path + '.' + k, depth + 1, stack, false))
    if (!Array.isArray(node.allOf)) return base
    let acc = base
    for (let i = 0; i < node.allOf.length; i++) {
      const br = flattenAllOfNode(node.allOf[i], root, path + '.allOf[' + i + ']', depth + 1, stack, true)
      acc = mergeIntersection(acc, br, path)
      if (acc === false) return false
    }
    return acc
  }
  function flattenAllOfSchema(node, root) { return flattenAllOfNode(node, root, '$', 0, [], false) }

  /* ---------- 类型推断 ---------- */

  function inferFromValues(values) {
    if (!values.length) return {}
    const types = new Set(values.map(valueType))
    if (types.has('number')) types.delete('integer')
    const tlist = TYPE_ORDER.filter(t => types.has(t))
    const schema = { type: tlist.length === 1 ? tlist[0] : tlist }
    if (types.has('object')) {
      const objs = values.filter(isObj)
      const keys = [], seen = new Set()
      for (const o of objs) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); keys.push(k) }
      if (keys.length) {
        const props = {}, req = []
        for (const k of keys) {
          const vals = objs.filter(o => own(o, k)).map(o => o[k])
          put(props, k, inferFromValues(vals))
          if (vals.length === objs.length) req.push(k)
        }
        schema.properties = props
        if (req.length) schema.required = req
      }
    }
    if (types.has('array')) {
      const items = []
      for (const a of values) if (Array.isArray(a)) for (const x of a) items.push(x)
      if (items.length) schema.items = inferFromValues(items)
    }
    return schema
  }

  function inferRoot(values) {
    const inner = inferFromValues(values)
    const out = { $schema: DRAFT }
    for (const k of Object.keys(inner)) put(out, k, inner[k])
    return out
  }

  function classifyCsvValue(v) {
    if (/^(?:true|false)$/i.test(v)) return 'boolean'
    if (/^-?(?:0|[1-9]\d*)$/.test(v)) {
      const n = Number(v)
      return Number.isSafeInteger(n) ? 'integer' : 'number'
    }
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v)) return 'number'
    return 'string'
  }

  function inferCsvSchema(root) {
    const rows = parseCsv(root, 'CSV')
    if (rows.length < 2) fail('CSV 至少需要一行表头和一行数据')
    const header = rows[0].map(x => x.trim())
    if (header.some(x => !x)) fail('CSV 表头存在空列名')
    if (new Set(header).size !== header.length) fail('CSV 表头列名重复')
    if (header.length > 200) fail('CSV 列数最多 200 列')
    const data = rows.slice(1)
    if (data.length > 5000) fail('CSV 数据最多 5000 行，请分批处理')
    data.forEach((r, i) => { if (r.length !== header.length) fail('CSV 第 ' + (i + 2) + ' 行有 ' + r.length + ' 列，应与表头的 ' + header.length + ' 列一致') })
    const props = {}, required = []
    header.forEach((name, ci) => {
      const cells = data.map(r => r[ci]), nonEmpty = cells.map(x => x.trim()).filter(Boolean)
      let sch
      if (!nonEmpty.length) sch = {}
      else {
        const kinds = new Set(nonEmpty.map(classifyCsvValue))
        if ([...kinds].every(k => k === 'integer')) sch = { type: 'integer' }
        else if ([...kinds].every(k => k === 'integer' || k === 'number')) sch = { type: 'number' }
        else if ([...kinds].every(k => k === 'boolean')) sch = { type: 'boolean' }
        else sch = { type: 'string' }
      }
      put(props, name, sch)
      if (cells.every(x => x.trim() !== '')) required.push(name)
    })
    const out = { $schema: DRAFT, type: 'object', properties: props }
    if (required.length) out.required = required
    return out
  }

  /* ---------- 示例数据生成 ---------- */

  function makeCycleError(ref) {
    const e = new Error('循环引用：' + ref)
    e.schemaCycle = true; e.cycleRef = ref
    return e
  }
  const roundNum = v => Number(v.toPrecision(12))

  function generateNumber(node, isInt) {
    let lo = -Infinity, loEx = false, hi = Infinity, hiEx = false
    if (node.minimum !== undefined) { lo = node.minimum; loEx = false }
    if (node.exclusiveMinimum !== undefined) { const e = node.exclusiveMinimum; if (e > lo || (e === lo && !loEx)) { lo = e; loEx = true } }
    if (node.maximum !== undefined) { hi = node.maximum; hiEx = false }
    if (node.exclusiveMaximum !== undefined) { const e = node.exclusiveMaximum; if (e < hi || (e === hi && !hiEx)) { hi = e; hiEx = true } }
    const ok = v => Number.isFinite(v) &&
      (lo === -Infinity || (loEx ? v > lo : v >= lo)) &&
      (hi === Infinity || (hiEx ? v < hi : v <= hi)) &&
      (!isInt || Number.isInteger(v))
    let c0
    if (lo !== -Infinity) {
      c0 = isInt ? Math.floor(lo) + (loEx || lo !== Math.floor(lo) ? 1 : 0) : (loEx ? lo + 1 : lo)
    } else if (hi !== Infinity && hi < 0) {
      c0 = isInt ? Math.ceil(hi) - (hiEx || hi !== Math.ceil(hi) ? 1 : 0) : (hiEx ? hi - 1 : hi)
    } else c0 = 0
    if (isInt) c0 = Math.ceil(c0)
    if (node.multipleOf !== undefined) {
      const m = node.multipleOf
      const n0 = Math.ceil((Number.isFinite(c0) ? c0 : 0) / m - 1e-12)
      for (let off = 0; off <= 300; off++) {
        const ns = off === 0 ? [n0] : [n0 + off, n0 - off]
        for (const n of ns) {
          let v = Number((n * m).toPrecision(15))
          if (v === -0) v = 0
          if (isInt && !Number.isInteger(v)) continue
          if (ok(v)) return v
        }
      }
      fail('数值约束（上下界与 multipleOf）范围内无法自动生成示例')
    }
    if (ok(c0)) return Object.is(c0, -0) ? 0 : c0
    if (lo !== -Infinity && hi !== Infinity) {
      const mid = lo + (hi - lo) / 2
      const c = isInt ? Math.ceil(mid) : mid
      if (ok(c)) return Object.is(c, -0) ? 0 : c
      if (isInt && ok(Math.floor(mid))) return Math.floor(mid)
    }
    fail('数值约束冲突，无法自动生成示例（请检查上下界是否留有可用值）')
  }

  const FORMAT_EXAMPLES = {
    email: 'user@example.com', date: '2026-01-15', time: '12:30:00', 'date-time': '2026-01-15T12:30:00Z',
    uuid: '123e4567-e89b-12d3-a456-426614174000', uri: 'https://example.com/a', ipv4: '192.0.2.1'
  }

  function generateString(node) {
    const min = node.minLength === undefined ? 0 : node.minLength, max = node.maxLength
    const cands = []
    if (typeof node.format === 'string' && FORMAT_EXAMPLES[node.format] !== undefined) cands.push(FORMAT_EXAMPLES[node.format])
    cands.push('示例', 'example', 'x', 'abc')
    for (const n of [min, Math.max(min, 1), Math.max(min, 2), 1, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32]) {
      if (Number.isInteger(n) && n >= 0 && n <= 200) cands.push('x'.repeat(n))
    }
    cands.push('')
    const re = typeof node.pattern === 'string' ? new RegExp(node.pattern) : null
    for (const s of cands) {
      const len = Array.from(s).length
      if (len < min || (max !== undefined && len > max)) continue
      if (re && !re.test(s)) continue
      if (typeof node.format === 'string') { const fr = formatOk(node.format, s); if (fr === false) continue }
      return s
    }
    fail('字符串约束（pattern、format 或长度）无法自动合成示例，请提供 const、default、enum 或 examples')
  }

  function generateExample(root, node, depth = 0, refStack = []) {
    if (depth > 64) fail('Schema 嵌套或引用超过 64 层，无法生成示例')
    if (node === true) return null
    if (node === false) fail('Schema 为 false，不存在可生成的示例值')
    if (!isObj(node)) fail('Schema 节点必须是对象或布尔值')
    if (own(node, 'const')) return clone(node.const)
    if (own(node, 'default')) return clone(node.default)
    if (Array.isArray(node.enum) && node.enum.length) return clone(node.enum[0])
    if (Array.isArray(node.examples) && node.examples.length) return clone(node.examples[0])
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      if (refStack.includes(ref)) throw makeCycleError(ref)
      return generateExample(root, resolveRef(root, ref), depth + 1, refStack.concat(ref))
    }
    if (Array.isArray(node.allOf)) return generateExample(root, flattenAllOfNode(node, root, '$', 0, [], false), depth + 1, refStack)
    if (Array.isArray(node.anyOf) && node.anyOf.length) {
      const br = node.anyOf.find(x => x !== false)
      if (br === undefined) fail('anyOf 的所有分支均为 false，无法生成示例')
      return generateExample(root, br, depth + 1, refStack)
    }
    if (Array.isArray(node.oneOf) && node.oneOf.length) {
      const br = node.oneOf.find(x => x !== false)
      if (br === undefined) fail('oneOf 的所有分支均为 false，无法生成示例')
      return generateExample(root, br, depth + 1, refStack)
    }
    let t
    if (typeof node.type === 'string') t = node.type
    else if (Array.isArray(node.type)) t = node.type.find(x => x !== 'null') || 'null'
    if (t === undefined) {
      if (node.properties !== undefined || node.patternProperties !== undefined || node.additionalProperties !== undefined || node.required !== undefined || node.minProperties !== undefined || node.maxProperties !== undefined) t = 'object'
      else if (node.items !== undefined || node.prefixItems !== undefined || node.minItems !== undefined || node.maxItems !== undefined) t = 'array'
      else return null
    }
    if (t === 'null') return null
    if (t === 'boolean') return true
    if (t === 'integer' || t === 'number') return generateNumber(node, t === 'integer')
    if (t === 'string') return generateString(node)
    if (t === 'object') {
      const out = {}, props = isObj(node.properties) ? node.properties : {}, req = Array.isArray(node.required) ? node.required : []
      for (const [k, ps] of Object.entries(props)) {
        const required = req.includes(k)
        if (ps === false) { if (required) fail('必填字段 "' + k + '" 的 Schema 为 false，无法生成示例'); continue }
        try { put(out, k, generateExample(root, ps, depth + 1, refStack)) }
        catch (e) { if (e && e.schemaCycle === true && !required) continue; throw e }
      }
      for (const k of req) {
        if (own(out, k) || own(props, k)) continue
        if (node.additionalProperties === false) fail('必填字段 "' + k + '" 未在 properties 中定义且 additionalProperties 为 false，无法生成示例')
        if (isObj(node.additionalProperties)) put(out, k, generateExample(root, node.additionalProperties, depth + 1, refStack))
        else put(out, k, null)
      }
      return out
    }
    if (t === 'array') {
      const prefix = Array.isArray(node.prefixItems) ? node.prefixItems : []
      const minI = node.minItems === undefined ? 0 : node.minItems, maxI = node.maxItems
      if (maxI !== undefined && minI > maxI) fail('数组约束冲突：minItems 大于 maxItems，无法生成示例')
      const out = []
      for (let i = 0; i < prefix.length; i++) {
        if (maxI !== undefined && out.length >= maxI) break
        if (prefix[i] === false) {
          if (i < minI) fail('数组 prefixItems 第 ' + (i + 1) + ' 个位置 Schema 为 false，但 minItems 要求该位置存在，无法生成示例')
          break
        }
        try { out.push(generateExample(root, prefix[i], depth + 1, refStack)) }
        catch (e) { if (e && e.schemaCycle === true && i >= minI) break; throw e }
      }
      const hasItems = own(node, 'items'), itemsSchema = hasItems ? node.items : undefined
      let target = Math.max(out.length, minI)
      if (out.length === 0 && target === 0 && prefix.length === 0 && hasItems && itemsSchema !== true && itemsSchema !== false && maxI !== 0) target = 1
      if (maxI !== undefined) target = Math.min(target, maxI)
      if (target > out.length) {
        if (itemsSchema === false) fail('数组至少需要 ' + minI + ' 个元素，但 items 为 false 且 prefixItems 只定义了 ' + prefix.length + ' 个位置，无法补足示例')
        if (prefix.length > 0 && !hasItems) {
          for (let i = out.length; i < target; i++) out.push(null)
        } else {
          const fill = hasItems ? itemsSchema : true
          for (let i = out.length; i < target; i++) {
            try { out.push(generateExample(root, fill, depth + 1, refStack)) }
            catch (e) { if (e && e.schemaCycle === true) fail('数组元素的 Schema 存在循环引用，无法生成示例'); throw e }
          }
        }
      }
      return out
    }
    fail('不支持的 Schema 类型：' + t)
  }

  /* ---------- 文档遍历 ---------- */

  function resolveDocNode(node, root, stack, depth) {
    if (depth > 40) fail('Schema 嵌套超过 40 层，无法展开文档')
    if (typeof node === 'boolean') return { schema: node, refStack: stack, viaRef: null, cycleRef: null }
    if (!isObj(node)) fail('Schema 节点必须是对象或布尔值')
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      if (stack.includes(ref)) return { schema: node, refStack: stack, viaRef: ref, cycleRef: ref }
      const r = resolveDocNode(resolveRef(root, ref), root, stack.concat(ref), depth + 1)
      return { schema: r.schema, refStack: r.refStack, viaRef: ref, cycleRef: r.cycleRef }
    }
    let cur = node
    if (Array.isArray(cur.allOf)) {
      cur = flattenAllOfNode(cur, root, '$', depth, stack, false)
      if (typeof cur === 'boolean') return { schema: cur, refStack: stack, viaRef: null, cycleRef: null }
    }
    if (isObj(cur) && Array.isArray(cur.anyOf) && cur.anyOf.length && cur.type === undefined && cur.properties === undefined && cur.items === undefined && cur.prefixItems === undefined && cur.const === undefined && cur.enum === undefined) {
      const br = cur.anyOf.find(x => x !== false)
      if (br === undefined) return { schema: false, refStack: stack, viaRef: null, cycleRef: null }
      return resolveDocNode(br, root, stack, depth + 1)
    }
    if (isObj(cur) && Array.isArray(cur.oneOf) && cur.oneOf.length && cur.type === undefined && cur.properties === undefined && cur.items === undefined && cur.prefixItems === undefined && cur.const === undefined && cur.enum === undefined) {
      const br = cur.oneOf.find(x => x !== false)
      if (br === undefined) return { schema: false, refStack: stack, viaRef: null, cycleRef: null }
      return resolveDocNode(br, root, stack, depth + 1)
    }
    return { schema: cur, refStack: stack, viaRef: null, cycleRef: null }
  }

  function resolvedSchemaType(schema) {
    if (typeof schema === 'boolean') return schema ? 'any' : 'never'
    if (!isObj(schema)) return 'any'
    if (schema.type !== undefined) return canonTypes(schema.type).join(' | ')
    if (Array.isArray(schema.enum)) return canonTypes(schema.enum.map(valueType)).join(' | ')
    if (own(schema, 'const')) return valueType(schema.const)
    if (isObj(schema.properties) || isObj(schema.patternProperties) || own(schema, 'additionalProperties') || own(schema, 'required') || own(schema, 'minProperties') || own(schema, 'maxProperties')) return 'object'
    if (own(schema, 'items') || Array.isArray(schema.prefixItems) || own(schema, 'minItems') || own(schema, 'maxItems')) return 'array'
    if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf) || Array.isArray(schema.allOf)) return '组合'
    return 'any'
  }

  function constraintSummary(schema, includeDefault = false) {
    if (!isObj(schema)) return ''
    const parts = []
    if (Array.isArray(schema.enum)) parts.push('enum: ' + schema.enum.map(v => JSON.stringify(v)).join(' / '))
    if (own(schema, 'const')) parts.push('const: ' + JSON.stringify(schema.const))
    if (typeof schema.format === 'string') parts.push('format: ' + schema.format)
    if (typeof schema.pattern === 'string') parts.push('pattern: ' + schema.pattern)
    for (const k of ['minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties']) {
      if (schema[k] !== undefined) parts.push(k + ': ' + schema[k])
    }
    if (schema.uniqueItems === true) parts.push('uniqueItems: true')
    if (schema.minContains !== undefined) parts.push('minContains: ' + schema.minContains)
    if (schema.maxContains !== undefined) parts.push('maxContains: ' + schema.maxContains)
    if (includeDefault && own(schema, 'default')) parts.push('default: ' + JSON.stringify(schema.default))
    return parts.join('；')
  }

  function collectDocEntries(root) {
    const entries = []
    function walk(node, stack, path, name, reqLabel, guaranteed, depth, opts = {}) {
      const r = resolveDocNode(node, root, stack, depth)
      const s = r.schema
      if (r.cycleRef) {
        entries.push({
          path, name, required: reqLabel, type: '循环引用', constraints: '→ ' + r.cycleRef, docConstraints: '→ ' + r.cycleRef,
          description: isObj(s) && typeof s.description === 'string' ? oneLine(s.description) : '', note: opts.note || '', schema: s, depth, cycle: true
        })
        if (entries.length > 500) fail('Schema 展开超过 500 个字段/元素，请缩小范围或拆分 Schema')
        return
      }
      let type, cons, docCons
      if (typeof s === 'boolean') {
        type = s ? 'any' : 'never'
        cons = s ? '' : '不接受任何值'
        docCons = cons
      } else {
        type = resolvedSchemaType(s)
        cons = constraintSummary(s, false)
        docCons = constraintSummary(s, true)
      }
      const desc = isObj(s) && typeof s.description === 'string' ? oneLine(s.description) : ''
      entries.push({ path, name, required: reqLabel, type, constraints: cons, docConstraints: docCons, description: desc, note: opts.note || '', schema: s, depth, cycle: false })
      if (entries.length > 500) fail('Schema 展开超过 500 个字段/元素，请缩小范围或拆分 Schema')
      if (!isObj(s)) return
      const nextStack = r.refStack, reqNames = Array.isArray(s.required) ? s.required : []
      if (isObj(s.properties)) {
        for (const k of Object.keys(s.properties)) {
          const cg = guaranteed && reqNames.includes(k)
          walk(s.properties[k], nextStack, path === '$' ? k : path + '.' + k, k, cg ? '是' : '否', cg, depth + 1, {})
        }
      }
      if (isObj(s.additionalProperties)) {
        walk(s.additionalProperties, nextStack, path === '$' ? '*' : path + '.*', '*', '否', false, depth + 1, { note: '额外字段（additionalProperties）' })
      }
      if (Array.isArray(s.prefixItems)) {
        s.prefixItems.forEach((sub, i) => {
          const gu = guaranteed && typeof s.minItems === 'number' && s.minItems > i
          walk(sub, nextStack, path + '[' + i + ']', '[' + i + ']', gu ? '是' : '否', gu, depth + 1, {})
        })
      }
      if (own(s, 'items') && s.items !== undefined && s.items !== true) {
        if (isObj(s.items) || s.items === false) {
          const prefixLen = Array.isArray(s.prefixItems) ? s.prefixItems.length : 0
          const gu = guaranteed && typeof s.minItems === 'number' && s.minItems > prefixLen
          const note = s.items === false ? (prefixLen ? 'prefixItems 之后的额外元素不允许（items: false）' : '不允许出现数组元素（items: false）') : ''
          walk(s.items, nextStack, path + '[]', '[]', gu ? '是' : '否', gu, depth + 1, { note })
        }
      }
    }
    walk(root, [], '$', '$', '根', true, 0, {})
    const rootResolved = entries[0] && entries[0].schema
    let title = '', description = ''
    if (isObj(root)) {
      if (typeof root.title === 'string' && root.title.trim()) title = oneLine(root.title)
      if (typeof root.description === 'string' && root.description.trim()) description = oneLine(root.description)
    }
    if (!title && isObj(rootResolved) && typeof rootResolved.title === 'string') title = oneLine(rootResolved.title)
    if (!description && isObj(rootResolved) && typeof rootResolved.description === 'string') description = oneLine(rootResolved.description)
    return { root, entries, title, description }
  }

  function buildEntryTree(entries) {
    const roots = [], stack = []
    for (const e of entries) {
      const node = { entry: e, children: [] }
      while (stack.length && stack[stack.length - 1].entry.depth >= e.depth) stack.pop()
      if (stack.length) stack[stack.length - 1].children.push(node)
      else roots.push(node)
      stack.push(node)
    }
    return roots[0]
  }

  function rootWithProperties(root, label = 'Schema') {
    if (!isObj(root)) fail(label + ' 的根必须是对象 Schema（不支持布尔根）')
    if (!isObj(root.properties) || !Object.keys(root.properties).length) fail(label + ' 的根 Schema 未定义非空 properties')
    return root
  }
  function parseRootObject(source, label) {
    const root = parseJsonValue(source, label)
    assertSchema(root, label)
    if (!isObj(root)) fail(label + ' 的根必须是对象 Schema（不支持布尔根）')
    return root
  }
  function parseAnySchema(source, label) {
    const root = parseJsonValue(source, label)
    assertSchema(root, label)
    return root
  }
  function parseNameListConfig(text, label) {
    const rows = String(text ?? '').split(/[\n,，]+/).map(x => x.trim()).filter(Boolean)
    if (!rows.length) fail(label + '不能为空')
    const out = [], seen = new Set()
    for (const x of rows) { if (seen.has(x)) fail(label + '重复：' + x); seen.add(x); out.push(x) }
    return out
  }
  const mdCell = x => { const s = x === undefined || x === null || x === '' ? '—' : String(x); return s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ') }
  const tsvCell = x => String(x ?? '').replace(/[\t\r\n]+/g, ' ')
  const htmlEsc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

  /* ================= 1. JSON 示例推断 Schema ================= */
  add('schema-infer', 'dev', 'JSON 示例推断 Schema',
    '根据一个 JSON 示例递归推断 Draft 2020-12 Schema：null/boolean/integer/number/string/array/object 类型，对象全部键写入 properties 与 required，数组按所有元素合并推断 items，混合类型用 type 数组表示。不推断 enum、format、pattern、日期或业务含义；空数组不生成 items；仅反映所给样本，不代表完整数据约束',
    `{
  "id": 7,
  "name": "小陈",
  "vip": true,
  "balance": 12.5,
  "tags": ["老客", "数码"],
  "address": {"city": "杭州", "zip": null}
}`, {
    '处理': s => {
      const value = parseJsonValue(s, 'JSON 示例')
      return JSON.stringify(inferRoot([value]), null, 2)
    }
  })

  /* ================= 2. 多记录模式推断 ================= */
  add('schema-infer-records', 'dev', '多记录模式推断',
    '输入一个包含 2–5000 个 JSON 对象的数组，合并推断统一的根为 object 的 Schema。properties 取所有记录键的并集；required 只包含每条记录都出现的键；同一字段在不同记录中类型不同则用 type 数组（整数与小数混合归为 number）；嵌套对象与数组元素继续递归合并；空对象、空数组不展开；不推断枚举、格式或唯一性',
    `[
  {"id": 1, "name": "小陈", "score": 88, "tags": ["A"], "profile": {"city": "杭州", "age": 28}},
  {"id": 2, "name": "小林", "score": 92.5, "profile": {"city": "南京"}},
  {"id": 3, "name": "阿周", "score": null, "tags": ["B", "C"], "profile": {"city": "上海", "vip": true}}
]`, {
    '处理': s => {
      const arr = parseJsonValue(s, '记录数组')
      if (!Array.isArray(arr)) fail('输入必须是一个 JSON 对象数组')
      if (arr.length < 2) fail('至少需要 2 条对象记录，单条示例请使用 schema-infer')
      if (arr.length > 5000) fail('记录最多 5000 条，请分批抽样处理')
      arr.forEach((x, i) => { if (!isObj(x)) fail('第 ' + (i + 1) + ' 条记录不是 JSON 对象') })
      return JSON.stringify(inferRoot(arr), null, 2)
    }
  })

  /* ================= 3. CSV 推断 JSON Schema ================= */
  add('schema-from-csv', 'dev', 'CSV 推断 JSON Schema',
    '输入带表头的 CSV（至少一行数据），按列推断 JSON Schema 对象：全是规范整数（无前导零且在安全整数范围）→integer；整数或小数/科学计数法→number；全是 true/false→boolean；其余或混合→string；整列为空时该列 Schema 为 {}（任意类型）。含空单元格的列不进入 required；不推断日期、format、enum、主键或唯一约束；最多 200 列、5000 行，首尾空白不参与类型判断',
    `id,name,score,active,joined,note
1,小陈,88.5,true,2026-01-15,
2,小林,92,FALSE,2026-02-20,补考
3,阿周,,true,2026-03-01,旁听`, {
    '处理': s => {
      if (!txt(s).trim()) fail('请输入带表头的 CSV 数据')
      return JSON.stringify(inferCsvSchema(s), null, 2)
    }
  })

  /* ================= 4. Schema 生成示例数据 ================= */
  add('schema-example', 'dev', 'Schema 生成示例数据',
    '按 Schema 生成确定性的示例 JSON（不是随机数据）。优先级：const → default → enum 首个 → examples 首个 → type；对象生成所有 properties（可选字段也不省略），数组至少生成 minItems 个元素；anyOf/oneOf 取首个非 false 分支（oneOf 不校验与其他分支互斥，可能同时命中多个分支；需要严格合法样例时请用 const/default/enum/examples）；allOf 先尝试无损合并；$ref 递归内联，可选字段的循环引用会跳过，必填处无法生成时报错。不保证满足 pattern 合成、uniqueItems 或跨字段语义；字符串 pattern/长度/format 无法合成时会报中文错误，请用 default/const/enum/examples 指定；$ref 的兄弟校验关键字会被忽略（节点自身 const/default/enum/examples 仍优先）；true Schema 生成 null',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "用户资料",
  "type": "object",
  "required": ["id", "name", "email", "tags"],
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "name": {"type": "string", "minLength": 2, "maxLength": 10},
    "email": {"type": "string", "format": "email"},
    "age": {"type": "integer", "minimum": 18, "maximum": 120},
    "role": {"enum": ["member", "admin"]},
    "tags": {"type": "array", "items": {"type": "string"}, "minItems": 2},
    "vip": {"type": "boolean"},
    "address": {"$ref": "#/$defs/Address"}
  },
  "$defs": {
    "Address": {
      "type": "object",
      "required": ["city"],
      "properties": {"city": {"type": "string"}, "zip": {"type": "string", "default": "310000"}}
    }
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return JSON.stringify(generateExample(root, root, 0, ['#']), null, 2)
    }
  })

  /* ================= 5. JSON Schema 校验 ================= */
  add('schema-validate', 'dev', 'JSON Schema 校验',
    '上半部分粘贴 Schema，单独一行 --- 后粘贴待校验 JSON。校验 Draft 2020-12 常用子集：type、enum、const、properties/required/additionalProperties/patternProperties、items/prefixItems/contains、uniqueItems、min/max 系列、pattern、multipleOf、format（email/date/time/date-time/uuid/uri/ipv4）与 allOf/anyOf/oneOf/not/本地 $ref。数据不符合时返回“校验未通过”及中文错误清单（最多 50 条），Schema 本身不合法或引用无法解析时抛出中文错误；if/then/else、dependent*、unevaluated*、propertyNames 等未实现关键字会被忽略',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["name", "email", "age", "tags"],
  "additionalProperties": false,
  "properties": {
    "name": {"type": "string", "minLength": 2, "maxLength": 20},
    "email": {"type": "string", "format": "email"},
    "age": {"type": "integer", "minimum": 18, "maximum": 120},
    "tags": {"type": "array", "items": {"type": "string"}, "uniqueItems": true, "minItems": 1},
    "role": {"enum": ["member", "admin"]}
  }
}
---
{"name":"小陈","email":"chen@example.com","age":28,"tags":["老客","数码"],"role":"member"}`, {
    '处理': s => {
      const [schemaSrc, dataSrc] = splitDocs(s, 'Schema 与 JSON 数据')
      const root = parseJsonValue(schemaSrc, 'Schema')
      assertSchema(root, 'Schema')
      const data = parseJsonValue(dataSrc, '待校验 JSON 数据')
      const errs = []
      validateNode(root, root, data, [], errs, 0, [])
      if (!errs.length) return '校验通过：数据符合 Schema。'
      const out = ['校验未通过（' + errs.length + ' 项' + (errs.length >= 50 ? '，仅列出前 50 项' : '') + '）：']
      errs.forEach((e, i) => out.push((i + 1) + '. ' + e.path + '：' + e.message))
      return out.join('\n')
    }
  })

  /* ================= 6. Schema 规则检查 ================= */
  add('schema-lint', 'dev', 'Schema 规则检查',
    '对 Schema 做启发式静态检查并输出中文报告：无法解析/非本地的 $ref、required 中未在 properties 定义的字段、上下界冲突、default 值不符合所在 Schema、重复的 required/enum/type、缺省 additionalProperties、未使用的根级 $defs/definitions、未声明 type 的空白 Schema、integer+number 冗余，以及校验子集未实现的关键字提示等。结构不合法（如 type 取值错误）会直接报中文错误；报告只提示明显问题，不等于完整元 Schema 校验',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["name", "nickname", "name"],
  "properties": {
    "name": {"type": "string", "minLength": 2, "default": 7},
    "age": {"type": ["integer", "number"], "minimum": 30, "maximum": 18},
    "tags": {"type": "array"},
    "extra": {"description": "未声明类型的字段"},
    "unused": {},
    "cond": {"if": {"type": "string"}, "then": {"minLength": 2}}
  },
  "$defs": {
    "UnusedDef": {"type": "string"},
    "BrokenDef": {"$ref": "#/$defs/Missing"}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const warns = [], hints = [], refs = [], nodes = []
      visitSchemaTree(root, '$', (node, path) => {
        if (!isObj(node)) return
        nodes.push({ node, path })
        if (typeof node.$ref === 'string') refs.push({ ref: node.$ref, path })
        if (Array.isArray(node.required)) {
          if (new Set(node.required).size !== node.required.length) hints.push(path + ' 的 required 含重复字段名')
          if (isObj(node.properties)) for (const n of new Set(node.required)) if (!own(node.properties, n)) warns.push(path + ' 的 required 字段 "' + n + '" 未在 properties 中定义')
        }
        if (Array.isArray(node.enum) && new Set(node.enum.map(stableJson)).size !== node.enum.length) hints.push(path + ' 的 enum 含重复值')
        if (Array.isArray(node.type) && new Set(node.type).size !== node.type.length) hints.push(path + ' 的 type 数组含重复类型')
        if (Array.isArray(node.type) && node.type.includes('integer') && node.type.includes('number')) hints.push(path + ' 的 type 同时含 integer 与 number，integer 已被 number 包含，可精简')
        if (isObj(node.properties) && !Object.keys(node.properties).length) hints.push(path + ' 的 properties 为空对象')
        for (const msg of boundsMessages(node)) warns.push(path + ' 的约束冲突：' + msg)
        if (own(node, 'default')) {
          const tmp = []
          try { validateNode(root, node, node.default, [], tmp, 0, []) } catch { /* 引用问题另外报告 */ }
          if (tmp.length) warns.push(path + ' 的 default 值不符合所在 Schema：' + tmp[0].message)
        }
        if (isObj(node.properties) && node.additionalProperties === undefined) hints.push(path + ' 未设置 additionalProperties，默认允许额外字段')
        const UNSUPPORTED = ['if', 'then', 'else', 'dependentRequired', 'dependentSchemas', 'dependencies', 'propertyNames', 'unevaluatedProperties', 'unevaluatedItems', '$dynamicRef', '$dynamicAnchor']
        const hit = UNSUPPORTED.filter(k => own(node, k))
        if (hit.length) hints.push(path + ' 含 schema-validate 未实现的关键字：' + hit.join('、') + '（校验时会被忽略）')
        const meaningful = ['$ref', '$schema', '$id', '$defs', 'definitions', 'title', 'description', 'default', 'examples', '$comment', 'deprecated', 'readOnly', 'writeOnly'].concat([...SINGLE_SUB], [...ARRAY_SUB], [...MAP_SUB], ['type', 'enum', 'const', 'format', 'pattern', 'minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'uniqueItems', 'minItems', 'maxItems', 'minContains', 'maxContains', 'minProperties', 'maxProperties'])
        if (!Object.keys(node).some(k => meaningful.includes(k))) hints.push(path + ' 未声明 type 或任何约束，接受任意值')
      })
      if (!isObj(root) || typeof root.$schema !== 'string') hints.push('根 Schema 未声明 $schema，默认按 Draft 2020-12 子集处理')
      for (const { ref, path } of refs) {
        if (!ref.startsWith('#/')) { warns.push(path + ' 的 $ref 不是本地 JSON Pointer（离线不解析远程引用或锚点）：' + trunc(ref, 60)); continue }
        const r = tryResolveRef(root, ref)
        if (!r.ok) warns.push(path + ' 的 $ref 无法解析：' + trunc(ref, 60))
      }
      const defsUsed = key => refs.some(x => x.ref === '#/' + key || x.ref.startsWith('#/' + key + '/'))
      const unusedDefs = []
      for (const key of ['$defs', 'definitions']) {
        if (isObj(root) && isObj(root[key])) for (const name of Object.keys(root[key])) {
          if (!defsUsed(key + '/' + escapePtr(name))) unusedDefs.push(key + '.' + name)
        }
      }
      if (unusedDefs.length) hints.push('未使用的定义：' + unusedDefs.join('、'))
      const total = warns.length + hints.length
      if (!total) return '检查通过：未发现明显问题（共检查 ' + nodes.length + ' 个 Schema 节点）。'
      const out = ['发现 ' + total + ' 条问题（警告 ' + warns.length + ' 条，提示 ' + hints.length + ' 条）：']
      for (const x of warns) out.push('[警告] ' + x)
      for (const x of hints) out.push('[提示] ' + x)
      return out.join('\n')
    }
  })

  /* ================= 7. Schema 差异比较 ================= */
  function simpleSchemaType(s) {
    if (typeof s === 'boolean') return s ? 'any' : 'never'
    if (!isObj(s)) return 'any'
    if (s.type !== undefined) return canonTypes(s.type).join(' | ')
    if (typeof s.$ref === 'string') return '$ref ' + s.$ref
    if (Array.isArray(s.enum)) return 'enum'
    if (own(s, 'const')) return 'const'
    if (Array.isArray(s.anyOf)) return 'anyOf'
    if (Array.isArray(s.oneOf)) return 'oneOf'
    if (Array.isArray(s.allOf)) return 'allOf'
    if (isObj(s.properties)) return 'object'
    if (own(s, 'items') || Array.isArray(s.prefixItems)) return 'array'
    return 'any'
  }
  const shortJson = (v, n = 44) => { const s = v === undefined ? '（缺失）' : trunc(JSON.stringify(v), n); return s }

  function diffSchemaDetails(oldS, newS, label, out, depth) {
    if (depth > 12 || out.length >= 80) return
    if (typeof oldS === 'boolean' || typeof newS === 'boolean' || !isObj(oldS) || !isObj(newS)) {
      if (!deepEqual(oldS, newS)) out.push('  · ' + label + '：' + shortJson(oldS) + ' → ' + shortJson(newS))
      return
    }
    const keys = [...new Set([...Object.keys(oldS), ...Object.keys(newS)])]
    for (const k of keys) {
      if (['title', 'description', '$comment', 'examples', '$schema', '$id'].includes(k)) continue
      const hasX = own(oldS, k), hasY = own(newS, k), x = oldS[k], y = newS[k]
      if (hasX && hasY && deepEqual(x, y)) continue
      if (k === 'properties' && isObj(x) && isObj(y)) {
        const subKeys = [...new Set([...Object.keys(x), ...Object.keys(y)])]
        for (const sk of subKeys) {
          const hx = own(x, sk), hy = own(y, sk)
          if (hx && hy) diffSchemaDetails(x[sk], y[sk], label + '.' + sk, out, depth + 1)
          else if (hy) out.push('  · ' + label + '.' + sk + ' 新增子字段：' + simpleSchemaType(y[sk]) + (Array.isArray(newS.required) && newS.required.includes(sk) ? '（必填）' : '（可选）'))
          else out.push('  · ' + label + '.' + sk + ' 移除子字段（原类型 ' + simpleSchemaType(x[sk]) + '）')
        }
        continue
      }
      if (k === 'required' && Array.isArray(x) && Array.isArray(y)) {
        const add = y.filter(v => !x.includes(v)), del = x.filter(v => !y.includes(v))
        const seg = []
        if (add.length) seg.push('新增必填 ' + add.join('、'))
        if (del.length) seg.push('取消必填 ' + del.join('、'))
        if (!seg.length) seg.push('顺序变化')
        out.push('  · ' + label + '.required：' + seg.join('；'))
        continue
      }
      out.push('  · ' + label + ' ' + k + '：' + shortJson(x) + ' → ' + shortJson(y))
    }
  }

  const DIFF_IGNORED = ['title', 'description', 'examples', '$comment', '$schema', '$id']
  function stripAnnotationsForDiff(node) {
    return mapSchemaDeep(node, n => {
      if (!isObj(n)) return n
      for (const k of DIFF_IGNORED) if (own(n, k)) delete n[k]
      return n
    })
  }

  add('schema-diff', 'dev', 'Schema 差异比较',
    '用单独一行 --- 分隔新旧两份 Schema（根类型须为 object 或未声明类型），比较顶层 properties 的新增/删除字段、字段 Schema 的类型与约束变化、必填状态，以及根级其它关键字（如 additionalProperties、required）的变化；嵌套 properties 与 required 列表会展开说明。递归忽略 title、description、examples、$comment、$schema、$id 等说明性差异（仅说明变化的字段不算变更）；不解析 $ref 目标内部，不比较 allOf 逻辑等价性，差异超过 80 行会截断',
    `{
  "type": "object",
  "required": ["name", "age"],
  "additionalProperties": false,
  "properties": {
    "name": {"type": "string", "minLength": 2},
    "age": {"type": "integer", "minimum": 0, "maximum": 120},
    "phone": {"type": "string"},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}}
  }
}
---
{
  "type": "object",
  "required": ["name", "email", "age"],
  "additionalProperties": true,
  "properties": {
    "name": {"type": "string", "minLength": 2, "maxLength": 50},
    "age": {"type": "number", "minimum": 18, "maximum": 120},
    "email": {"type": "string", "format": "email"},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "district": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const [aSrc, bSrc] = splitDocs(s, '旧 Schema 与新 Schema')
      const A = stripAnnotationsForDiff(parseRootObject(aSrc, '旧 Schema')), B = stripAnnotationsForDiff(parseRootObject(bSrc, '新 Schema'))
      const rootTypeOk = t => t === undefined || t === 'object' || (Array.isArray(t) && t.includes('object') && t.every(x => x === 'object'))
      if (!rootTypeOk(A.type) || !rootTypeOk(B.type)) fail('差异比较仅支持根类型为 object（或未声明 type）的 Schema')
      const out = []
      const ap = isObj(A.properties) ? A.properties : {}, bp = isObj(B.properties) ? B.properties : {}
      const added = Object.keys(bp).filter(k => !own(ap, k)), removed = Object.keys(ap).filter(k => !own(bp, k))
      const common = Object.keys(ap).filter(k => own(bp, k))
      const reqA = new Set(Array.isArray(A.required) ? A.required : []), reqB = new Set(Array.isArray(B.required) ? B.required : [])
      if (added.length) {
        out.push('新增字段（' + added.length + '）：')
        for (const k of added) out.push('+ ' + k + '：' + simpleSchemaType(bp[k]) + '（' + (reqB.has(k) ? '必填' : '可选') + '）')
      }
      if (removed.length) {
        out.push('删除字段（' + removed.length + '）：')
        for (const k of removed) out.push('- ' + k + '：' + simpleSchemaType(ap[k]) + '（' + (reqA.has(k) ? '必填' : '可选') + '）')
      }
      const changedLines = []
      for (const k of common) {
        const schemaChanged = !deepEqual(ap[k], bp[k]), reqChanged = reqA.has(k) !== reqB.has(k)
        if (!schemaChanged && !reqChanged) continue
        changedLines.push('~ ' + k + '：' + simpleSchemaType(ap[k]) + ' → ' + simpleSchemaType(bp[k]))
        if (reqChanged) changedLines.push('  · ' + k + ' 必填：' + (reqA.has(k) ? '是' : '否') + ' → ' + (reqB.has(k) ? '是' : '否'))
        if (schemaChanged) {
          const details = []
          diffSchemaDetails(ap[k], bp[k], k, details, 0)
          for (const d of details) if (!d.includes(' required：')) changedLines.push(d)
        }
      }
      if (changedLines.length) {
        const changedCount = changedLines.filter(x => x.startsWith('~ ')).length
        out.push('变更字段（' + changedCount + '）：', ...changedLines.slice(0, 80))
      }
      const rootLines = []
      const four = [...new Set([...Object.keys(A), ...Object.keys(B)])]
      for (const k of four) {
        if (['properties', 'title', 'description', '$comment', 'examples', '$schema', '$id'].includes(k)) continue
        const hx = own(A, k), hy = own(B, k), x = A[k], y = B[k]
        if (hx && hy && deepEqual(x, y)) continue
        rootLines.push('~ ' + k + '：' + shortJson(x) + ' → ' + shortJson(y))
      }
      if (rootLines.length) out.push('根级关键字变化（' + rootLines.length + '）：', ...rootLines.slice(0, 40))
      if (!out.length) return '两份 Schema 在支持的比较范围内一致（忽略 title/description 等说明性注解）。'
      if (changedLines.length > 80 || rootLines.length > 40) out.push('……其余差异已省略')
      return out.join('\n')
    }
  })

  /* ================= 8/9. Schema 合并与公共字段交集 ================= */
  function rootForSchemaOps(s, label) {
    if (!isObj(s)) fail(label + ' 必须是对象 Schema（不支持布尔根）')
    if (typeof s.$ref === 'string') fail(label + ' 暂不支持根级 $ref，请先展开引用')
    if (s.type !== undefined && s.type !== 'object') fail(label + ' 的根类型须为 object（当前 type 为 ' + JSON.stringify(s.type) + '）')
    return s
  }
  function mergedDefs(A, B, key) {
    const a = A[key], b = B[key]
    if (a === undefined && b === undefined) return undefined
    const out = {}, sources = []
    if (isObj(a)) sources.push(a)
    if (isObj(b)) sources.push(b)
    for (const src of sources) for (const [name, val] of Object.entries(src)) {
      if (own(out, name) && !deepEqual(out[name], val)) fail('两份 Schema 的 ' + key + ' 定义冲突：' + name + '（定义不同，请先统一）')
      if (!own(out, name)) put(out, name, clone(val))
    }
    return out
  }

  add('schema-merge', 'dev', 'Schema 字段合并',
    '用单独一行 --- 分隔两份根为 object 的 Schema，合并为一份：properties 取并集（先第一份字段顺序，再追加第二份新字段），required 取并集；同名但定义不同的字段用 anyOf 保留两种定义（宽松并列）。$defs 与 definitions 会合并，同名定义不同则报错；根级其它关键字（title、description、additionalProperties 等）只保留第一份，根 type 固定为 object；不支持布尔根与根级 $ref',
    `{
  "title": "用户（基础版）",
  "type": "object",
  "required": ["id", "name"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string", "minLength": 1},
    "email": {"type": "string", "format": "email"}
  },
  "$defs": {"Address": {"type": "object", "properties": {"city": {"type": "string"}}}}
}
---
{
  "title": "用户（扩展版）",
  "type": "object",
  "required": ["id", "email"],
  "additionalProperties": false,
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "email": {"type": "string", "format": "email", "maxLength": 120},
    "phone": {"type": "string"},
    "address": {"$ref": "#/$defs/Address"}
  },
  "$defs": {"Address": {"type": "object", "properties": {"city": {"type": "string"}}}}
}`, {
    '处理': s => {
      const [aSrc, bSrc] = splitDocs(s, '第一份 Schema 与第二份 Schema')
      const A = rootForSchemaOps(parseRootObject(aSrc, '第一份 Schema'), '第一份 Schema')
      const B = rootForSchemaOps(parseRootObject(bSrc, '第二份 Schema'), '第二份 Schema')
      const ap = isObj(A.properties) ? A.properties : {}, bp = isObj(B.properties) ? B.properties : {}
      const props = {}, names = [...new Set([...Object.keys(ap), ...Object.keys(bp)])]
      for (const name of names) {
        const x = own(ap, name) ? ap[name] : undefined, y = own(bp, name) ? bp[name] : undefined
        if (x === undefined) put(props, name, clone(y))
        else if (y === undefined || deepEqual(x, y)) put(props, name, clone(x))
        else put(props, name, { anyOf: [clone(x), clone(y)] })
      }
      const out = clone(A)
      out.type = 'object'; out.properties = props
      const req = mergeArrayUnique(Array.isArray(A.required) ? A.required : [], Array.isArray(B.required) ? B.required : [])
      if (req.length) out.required = req; else delete out.required
      for (const key of ['$defs', 'definitions']) {
        const m = mergedDefs(A, B, key)
        if (m !== undefined) put(out, key, m)
      }
      assertSchema(out, '合并结果')
      return JSON.stringify(out, null, 2)
    }
  })

  add('schema-intersect', 'dev', 'Schema 公共字段交集',
    '用单独一行 --- 分隔两份根为 object 的 Schema，只保留两边 properties 都存在的公共字段（顺序按第一份）；同名公共字段定义不同时用 allOf 同时保留两边约束；required 为两边必填字段的并集并限制在公共字段内；根 type 固定为 object，其余根关键字取自第一份；$defs/definitions 合并（冲突报错）。空交集会输出 properties 为 {} 的 Schema；不支持布尔根与根级 $ref',
    `{
  "type": "object",
  "required": ["id", "name"],
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "name": {"type": "string", "minLength": 1},
    "email": {"type": "string", "format": "email"},
    "age": {"type": "integer", "minimum": 0}
  }
}
---
{
  "type": "object",
  "required": ["id", "email"],
  "properties": {
    "id": {"type": "integer", "maximum": 999999},
    "email": {"type": "string", "format": "email"},
    "phone": {"type": "string"}
  }
}`, {
    '处理': s => {
      const [aSrc, bSrc] = splitDocs(s, '第一份 Schema 与第二份 Schema')
      const A = rootForSchemaOps(parseRootObject(aSrc, '第一份 Schema'), '第一份 Schema')
      const B = rootForSchemaOps(parseRootObject(bSrc, '第二份 Schema'), '第二份 Schema')
      const ap = isObj(A.properties) ? A.properties : {}, bp = isObj(B.properties) ? B.properties : {}
      const props = {}, common = Object.keys(ap).filter(k => own(bp, k))
      for (const k of common) put(props, k, deepEqual(ap[k], bp[k]) ? clone(ap[k]) : { allOf: [clone(ap[k]), clone(bp[k])] })
      const out = clone(A)
      out.type = 'object'; out.properties = props
      const commonSet = new Set(common)
      const req = mergeArrayUnique(Array.isArray(A.required) ? A.required : [], Array.isArray(B.required) ? B.required : []).filter(x => commonSet.has(x))
      if (req.length) out.required = req; else delete out.required
      for (const key of ['$defs', 'definitions']) {
        const m = mergedDefs(A, B, key)
        if (m !== undefined) put(out, key, m)
      }
      assertSchema(out, '交集结果')
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 10–14. 字段选择、改名与必填调整 ================= */
  function cfgAndRoot(s, hint) {
    const [cfg, schemaSrc] = splitConfigSchema(s, hint)
    const root = parseRootObject(schemaSrc, 'Schema')
    return [cfg.trim(), root]
  }

  add('schema-pick', 'dev', 'Schema 保留字段',
    '首行填写要保留的顶层字段名（逗号或换行分隔），单独一行 --- 后粘贴根为 object 的 Schema。只保留指定 properties（顺序按配置），required 同步收窄到这些字段并保持配置顺序；未在 properties 中出现的字段名报错；$defs 与其它根关键字原样保留。字段名配置按逗号/换行拆分，因此不支持名称中含逗号或换行的属性；不处理嵌套 properties',
    `name, email, address
---
{
  "type": "object",
  "required": ["id", "name", "email"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string", "minLength": 2},
    "email": {"type": "string", "format": "email"},
    "age": {"type": "integer", "minimum": 0},
    "address": {"$ref": "#/$defs/Address"}
  },
  "$defs": {"Address": {"type": "object", "properties": {"city": {"type": "string"}}}}
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '保留字段')
      rootWithProperties(root)
      const names = parseNameListConfig(cfg, '保留字段')
      for (const n of names) if (!own(root.properties, n)) fail('字段不在根 properties 中：' + n)
      const out = clone(root), props = {}
      for (const n of names) put(props, n, clone(root.properties[n]))
      out.properties = props
      const oldReq = Array.isArray(root.required) ? root.required : []
      const req = names.filter(n => oldReq.includes(n))
      if (req.length) out.required = req; else delete out.required
      return JSON.stringify(out, null, 2)
    }
  })

  add('schema-omit', 'dev', 'Schema 移除字段',
    '首行填写要移除的顶层字段名（逗号或换行分隔），单独一行 --- 后粘贴根为 object 的 Schema。从 properties 中删除指定字段并同步从 required 移除；字段名不存在会报错；至少保留一个字段，不能移除全部；$defs 与其它根关键字原样保留。仅处理顶层字段，字段名含逗号/换行时无法用本工具配置',
    `age, legacy_code
---
{
  "type": "object",
  "required": ["id", "name", "age"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "age": {"type": "integer", "minimum": 0},
    "legacy_code": {"type": "string"},
    "email": {"type": "string", "format": "email"}
  }
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '移除字段')
      rootWithProperties(root)
      const names = parseNameListConfig(cfg, '移除字段')
      for (const n of names) if (!own(root.properties, n)) fail('字段不在根 properties 中：' + n)
      if (names.length >= Object.keys(root.properties).length) fail('不能移除全部字段，至少保留一个属性')
      const out = clone(root), props = {}
      for (const k of Object.keys(root.properties)) if (!names.includes(k)) put(props, k, clone(root.properties[k]))
      out.properties = props
      if (Array.isArray(root.required)) {
        const req = root.required.filter(n => !names.includes(n))
        if (req.length) out.required = req; else delete out.required
      }
      return JSON.stringify(out, null, 2)
    }
  })

  add('schema-rename', 'dev', 'Schema 字段重命名',
    '首行起每行一组 旧名=新名（也可用逗号分隔多组），单独一行 --- 后粘贴根为 object 的 Schema。只重命名顶层 properties 键并同步 required，保持字段原顺序；旧名必须存在，旧名不能重复配置，重命名后所有字段名不得冲突（支持 a=b,b=a 互换）；新名会去除首尾空白，不能为空；不支持名称中包含 =、逗号或换行的属性',
    `name=full_name
mail=email
---
{
  "type": "object",
  "required": ["id", "name", "mail"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string", "minLength": 2},
    "mail": {"type": "string", "format": "email"},
    "age": {"type": "integer"}
  }
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '重命名规则')
      rootWithProperties(root)
      const rows = cfg.split(/[\n,，]+/).map(x => x.trim()).filter(Boolean)
      if (!rows.length) fail('重命名规则不能为空')
      const mapping = new Map()
      for (const row of rows) {
        const i = row.indexOf('=')
        if (i < 1 || i === row.length - 1) fail('重命名规则应写成 旧名=新名：' + trunc(row))
        const oldName = row.slice(0, i).trim(), newName = row.slice(i + 1).trim()
        if (!oldName || !newName) fail('重命名规则应写成 旧名=新名：' + trunc(row))
        if (mapping.has(oldName)) fail('旧字段名重复配置：' + oldName)
        if (!own(root.properties, oldName)) fail('旧字段名不在根 properties 中：' + oldName)
        mapping.set(oldName, newName)
      }
      const props = {}, req = [], reqSet = new Set(Array.isArray(root.required) ? root.required : [])
      for (const k of Object.keys(root.properties)) {
        const nk = mapping.has(k) ? mapping.get(k) : k
        if (own(props, nk)) fail('重命名后字段名冲突：' + nk)
        put(props, nk, clone(root.properties[k]))
        if (reqSet.has(k)) req.push(nk)
      }
      const out = clone(root); out.properties = props
      if (req.length) out.required = req; else delete out.required
      return JSON.stringify(out, null, 2)
    }
  })

  add('schema-require', 'dev', 'Schema 设为必填',
    '首行填写要设为必填的顶层字段名（逗号或换行分隔），单独一行 --- 后粘贴根为 object 的 Schema。把字段加入 required（保持已有顺序，新字段按配置顺序追加）；字段必须在 properties 中存在；已是必填时保持不变（幂等）；不修改 additionalProperties 或属性定义；字段名含逗号/换行时无法配置',
    `email, phone
---
{
  "type": "object",
  "required": ["id", "name"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "email": {"type": "string", "format": "email"},
    "phone": {"type": "string"},
    "age": {"type": "integer"}
  }
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '必填字段')
      rootWithProperties(root)
      const names = parseNameListConfig(cfg, '必填字段')
      for (const n of names) if (!own(root.properties, n)) fail('字段不在根 properties 中：' + n)
      const out = clone(root)
      const req = Array.isArray(root.required) ? root.required.slice() : []
      for (const n of names) if (!req.includes(n)) req.push(n)
      out.required = req
      return JSON.stringify(out, null, 2)
    }
  })

  add('schema-optional', 'dev', 'Schema 取消必填',
    '首行填写要取消必填的顶层字段名（逗号或换行分隔），或只写 * 表示取消全部必填；单独一行 --- 后粘贴根为 object 的 Schema。字段必须在根 properties 中存在；从 required 移除指定字段，全部移除时删除 required 关键字；原本非必填的字段保持不变；不修改字段类型或 nullable；字段名含逗号/换行时无法配置',
    `phone, age
---
{
  "type": "object",
  "required": ["id", "name", "phone"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "phone": {"type": "string", "minLength": 6},
    "age": {"type": "integer", "minimum": 0}
  }
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '取消必填字段')
      rootWithProperties(root)
      const out = clone(root)
      if (cfg === '*') { delete out.required; return JSON.stringify(out, null, 2) }
      const names = parseNameListConfig(cfg, '取消必填字段')
      for (const n of names) if (!own(root.properties, n)) fail('字段不在根 properties 中：' + n)
      if (Array.isArray(root.required)) {
        const req = root.required.filter(n => !names.includes(n))
        if (req.length) out.required = req; else delete out.required
      }
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 15. 必填字段清单 ================= */
  add('schema-required-list', 'dev', '必填字段清单',
    '输入根为 object 且定义了非空 properties 的 Schema，输出顶层必填字段与可选字段清单（以“、”分隔，保持原顺序）。只读取根 required；未在 properties 中定义的 required 字段也会列入必填并标注；不递归统计嵌套对象的必填字段，也不检查类型合法性以外的语义',
    `{
  "type": "object",
  "required": ["id", "name", "email"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "email": {"type": "string", "format": "email"},
    "age": {"type": "integer"},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      rootWithProperties(root)
      const req = Array.isArray(root.required) ? [...new Set(root.required)] : []
      const optional = Object.keys(root.properties).filter(k => !req.includes(k))
      const reqShown = req.map(n => own(root.properties, n) ? n : n + '（未在 properties 中定义）')
      return [
        '必填字段（' + req.length + ' 个）：' + (reqShown.length ? reqShown.join('、') : '无'),
        '可选字段（' + optional.length + ' 个）：' + (optional.length ? optional.join('、') : '无')
      ].join('\n')
    }
  })

  /* ================= 16. Schema 路径索引 ================= */
  add('schema-paths', 'dev', 'Schema 路径索引',
    '输入 Schema，输出制表符分隔的路径索引（路径、类型、必填、约束摘要、说明）。路径用点号表示属性、[] 表示数组元素、[0] 表示前缀元组位置、* 表示 additionalProperties；必填按祖先字段是否必填及数组 minItems 判断；约束摘要含 enum/const、format、pattern、范围与长度，并附 default。仅展开 properties、items、prefixItems 与对象型 additionalProperties；anyOf/oneOf 只取首个非 false 分支，patternProperties 不展开；递归 $ref 只展开一层后标“循环引用”；字段名本身含点号/括号时路径展示可能有歧义；最多 500 条',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "tags", "address", "orders"],
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "nickname": {"type": "string", "maxLength": 20},
    "tags": {"type": "array", "items": {"type": "string", "enum": ["new", "vip"]}, "minItems": 1},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string", "pattern": "^[0-9]{6}$"}}},
    "orders": {"type": "array", "items": {"type": "object", "required": ["id"], "properties": {"id": {"type": "integer"}, "amount": {"type": "number", "minimum": 0}}}},
    "extra": {"type": "object", "additionalProperties": {"type": "string", "minLength": 2}}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      const lines = ['路径\t类型\t必填\t约束摘要\t说明']
      for (const e of doc.entries) {
        lines.push([e.path, e.type, e.required, e.docConstraints || '—', [e.description, e.note].filter(Boolean).join('；') || '—'].map(tsvCell).join('\t'))
      }
      return lines.join('\n')
    }
  })

  /* ================= 17. 字段目录 CSV ================= */
  add('schema-catalog-csv', 'dev', '字段目录 CSV',
    '输入 Schema，输出 CSV 字段目录，表头为 路径,类型,必填,约束摘要,说明。路径规则与 schema-paths 相同（属性用点号、数组元素 []、元组位置 [0]、额外字段 *）；约束摘要包含校验约束与 default；根没有可展开子项时会输出一行根记录（路径 $）。只展开 properties/items/prefixItems 与对象型 additionalProperties；anyOf/oneOf 只取首个分支；最多 500 行，单元格按 CSV 规则转义',
    `{
  "type": "object",
  "required": ["sku", "price"],
  "properties": {
    "sku": {"type": "string", "pattern": "^[A-Z0-9-]+$"},
    "price": {"type": "number", "minimum": 0, "multipleOf": 0.01},
    "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
    "stock": {"type": "object", "properties": {"warehouse": {"type": "string"}, "qty": {"type": "integer", "minimum": 0}}}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      let rows = doc.entries.filter(e => e.path !== '$')
      if (!rows.length) rows = [doc.entries[0]].filter(Boolean)
      const header = ['路径', '类型', '必填', '约束摘要', '说明']
      const lines = [header.map(csvCell).join(',')]
      for (const e of rows) {
        const desc = [e.description, e.note].filter(Boolean).join('；')
        lines.push([e.path, e.type, e.required === '根' ? '—' : e.required, e.docConstraints || '—', desc || '—'].map(csvCell).join(','))
      }
      return lines.join('\n')
    }
  })

  /* ================= 18/21/40. 文档渲染公共逻辑 ================= */
  function docRows(doc) {
    const rows = doc.entries.filter(e => e.path !== '$')
    return rows.length ? rows : [doc.entries[0]]
  }
  function renderMarkdownDoc(doc, overrideTitle, extraNote) {
    const title = overrideTitle || doc.title || '数据 Schema 文档'
    const rows = docRows(doc)
    const rootReq = Array.isArray(doc.root && doc.root.required) ? doc.root.required : []
    const out = ['# ' + title.replace(/\r?\n/g, ' '), '']
    if (doc.description) out.push(doc.description, '')
    if (extraNote) out.push('> ' + extraNote, '')
    out.push('- 根类型：' + (doc.entries[0] ? doc.entries[0].type : 'any'))
    out.push('- 必填字段：' + (rootReq.length ? rootReq.join('、') : '无'))
    out.push('- 条目总数：' + doc.entries.length + '（含根与数组元素，按路径展开）', '')
    out.push('| 路径 | 类型 | 必填 | 约束 | 说明 |', '| --- | --- | --- | --- | --- |')
    for (const e of rows) {
      const desc = [e.description, e.note].filter(Boolean).join('；')
      out.push('| ' + [e.path, e.type, e.required === '根' ? '—' : e.required, e.docConstraints || '—', desc || '—'].map(mdCell).join(' | ') + ' |')
    }
    return out.join('\n')
  }

  add('schema-doc-markdown', 'dev', 'Markdown 数据字典',
    '把 Schema 渲染为 Markdown 数据字典：标题、说明、根类型、顶层必填字段、条目总数与字段表（路径/类型/必填/约束/说明）。路径与展开规则同 schema-paths：只展开 properties/items/prefixItems 与对象型 additionalProperties，anyOf/oneOf 取首个分支，递归 $ref 标“循环引用”；patternProperties 不展开；表格内的竖线与换行会转义；最多 500 条',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "订单 Schema",
  "description": "电商订单的最小数据结构说明",
  "type": "object",
  "required": ["id", "status", "items"],
  "properties": {
    "id": {"type": "string", "pattern": "^ORD-[0-9]+$", "description": "订单号"},
    "status": {"type": "string", "enum": ["pending", "paid", "refunded"], "default": "pending", "description": "状态"},
    "total": {"type": "number", "minimum": 0, "description": "总金额（元）"},
    "items": {
      "type": "array", "minItems": 1, "description": "商品行",
      "items": {"type": "object", "required": ["sku", "qty"], "properties": {
        "sku": {"type": "string", "description": "商品编码"},
        "qty": {"type": "integer", "minimum": 1, "description": "数量"},
        "price": {"type": "number", "minimum": 0}
      }}
    },
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      return renderMarkdownDoc(collectDocEntries(root))
    }
  })

  /* ================= 19. 树形结构文档 ================= */
  add('schema-doc-tree', 'dev', '树形结构文档',
    '把 Schema 渲染成纯文本树：根节点显示标题与根类型，子节点用 ├─/└─ 连接，并标出类型、必填/可选、约束摘要、default 与说明。路径与展开规则同 schema-paths（properties、items、prefixItems、对象型 additionalProperties；anyOf/oneOf 取首个分支；递归 $ref 显示循环引用终点；patternProperties 不展开）；最多 500 个节点，超限报错；不是图形图片，仅为等宽文本',
    `{
  "title": "用户资料",
  "type": "object",
  "required": ["name", "address"],
  "properties": {
    "name": {"type": "string", "minLength": 2, "description": "姓名"},
    "age": {"type": "integer", "minimum": 18, "maximum": 120, "description": "年龄"},
    "tags": {"type": "array", "items": {"type": "string", "enum": ["new", "vip"]}, "maxItems": 5},
    "address": {"type": "object", "required": ["city"], "properties": {
      "city": {"type": "string", "description": "城市"},
      "zip": {"type": "string", "maxLength": 10}
    }}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      const tree = buildEntryTree(doc.entries)
      const lines = []
      const labelOf = (node, isRoot) => {
        const e = node.entry
        if (isRoot) {
          const cons = [e.docConstraints, e.description].filter(Boolean)
          return (doc.title || '根 Schema') + '（' + e.type + '）' + (cons.length ? ' — ' + cons.join('；') : '')
        }
        const seg = []
        if (e.required === '是') seg.push('必填'); else if (e.required === '否') seg.push('可选')
        if (e.docConstraints) seg.push(e.docConstraints)
        const note = [e.description, e.note].filter(Boolean)
        const tail = seg.length + (note.length ? 1 : 0)
        let s = e.name + ': ' + e.type
        if (seg.length) s += '（' + seg.join('；') + '）'
        if (note.length) s += ' — ' + note.join('；')
        return s
      }
      const draw = (node, prefix, isLast, isRoot) => {
        if (isRoot) lines.push(labelOf(node, true))
        else lines.push(prefix + (isLast ? '└─ ' : '├─ ') + labelOf(node, false))
        const childPrefix = isRoot ? '' : prefix + (isLast ? '   ' : '│  ')
        node.children.forEach((c, i) => draw(c, childPrefix, i === node.children.length - 1, false))
      }
      draw(tree, '', true, true)
      return lines.join('\n')
    }
  })

  /* ================= 20. Mermaid 类图 ================= */
  function toPascal(s) {
    const words = String(s ?? '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
    if (!words.length) return ''
    const out = words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('')
    return /^[0-9]/.test(out) ? 'T' + out : out
  }
  function buildEntryTreeNodes(entries) {
    const roots = [], stack = []
    for (const e of entries) {
      const node = { entry: e, children: [] }
      while (stack.length && stack[stack.length - 1].entry.depth >= e.depth) stack.pop()
      if (stack.length) stack[stack.length - 1].children.push(node)
      else roots.push(node)
      stack.push(node)
    }
    return roots[0]
  }

  add('schema-doc-mermaid', 'dev', 'Mermaid 类图',
    '把根为 object 的 Schema 转成 Mermaid classDiagram 文本：根类为 Root，嵌套对象与对象数组元素生成独立类并建立组合关系（*--），基础类型字段写成类成员（可选字段类型后加 ?），数组基础类型写成 type[]；前缀元组中的对象元素按 [i] 关系输出。仅支持对象型根（根为 anyOf/oneOf 且未声明 type 时按文档遍历规则取首个非 false 分支；可经本地 $ref / allOf 解析）；patternProperties 与 additionalProperties 通配字段不生成；嵌套数组的数组类型成员显示为 array[]，不展开为多维基础类型；最多 80 个类/300 个成员；返回文本而非图片',
    `{
  "title": "用户与订单",
  "type": "object",
  "required": ["id", "name", "address", "orders"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "vip": {"type": "boolean"},
    "tags": {"type": "array", "items": {"type": "string"}},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}},
    "orders": {"type": "array", "minItems": 1, "items": {"type": "object", "required": ["orderId", "amount"], "properties": {"orderId": {"type": "integer"}, "amount": {"type": "number"}}}}
  }
}`, {
    '处理': s => {
      const root = parseRootObject(s, 'Schema')
      const resolvedRoot = resolveDocNode(root, root, [], 0)
      if (resolvedRoot.cycleRef || typeof resolvedRoot.schema === 'boolean' || !isObj(resolvedRoot.schema)) fail('Mermaid 类图仅支持根为 object 的 Schema')
      const rs = resolvedRoot.schema
      const rootIsObject = rs.type === 'object' || (Array.isArray(rs.type) && rs.type.includes('object') && !rs.type.includes('array')) || (rs.type === undefined && isObj(rs.properties))
      if (!rootIsObject) fail('Mermaid 类图仅支持根为 object 的 Schema')
      const doc = collectDocEntries(root)
      const tree = buildEntryTreeNodes(doc.entries)
      const used = new Set(['Root'])
      const classDecls = [], relations = []
      const uniqueClass = base => {
        let b = toPascal(base) || 'Type'
        let n = b, k = 2
        while (used.has(n)) n = b + (k++)
        used.add(n); return n
      }
      const typeText = t => String(t || 'any').replace(/\s*\|\s*/g, '/').replace(/\s+/g, '_')
      const isObjNode = node => {
        const sc = node.entry.schema
        if (!isObj(sc)) return false
        const hasProps = isObj(sc.properties) || own(sc, 'additionalProperties') || own(sc, 'required') || own(sc, 'minProperties') || own(sc, 'maxProperties')
        const arr = own(sc, 'items') || Array.isArray(sc.prefixItems) || own(sc, 'minItems') || own(sc, 'maxItems')
        if (arr && !isObj(sc.properties) && !own(sc, 'additionalProperties')) return false
        return hasProps || (Array.isArray(sc.type) ? sc.type.includes('object') && !sc.type.includes('array') : sc.type === 'object')
      }
      const isArrayNode = node => {
        const sc = node.entry.schema
        if (!isObj(sc)) return false
        if (Array.isArray(sc.prefixItems) || own(sc, 'items') || own(sc, 'minItems') || own(sc, 'maxItems')) return true
        return Array.isArray(sc.type) ? sc.type.includes('array') : sc.type === 'array'
      }
      let classCount = 0, memberCount = 0
      const emitClass = (node, className, isRoot) => {
        if (++classCount > 80) fail('结构过大：Mermaid 类图最多 80 个类，请拆分 Schema')
        const members = []
        for (const child of node.children) {
          const e = child.entry
          if (e.name === '*' || e.name === '$') continue
          if (isArrayNode(child)) {
            const elems = child.children.filter(c => c.entry.name === '[]' || /^\[\d+\]$/.test(c.entry.name))
            const objElems = elems.filter(c => isObjNode(c))
            const primElems = elems.filter(c => !isObjNode(c))
            if (objElems.length) {
              for (const el of objElems) {
                const cn = uniqueClass(e.name + (el.entry.name === '[]' ? 'Item' : 'Item' + el.entry.name.replace(/[^0-9]/g, '')))
                emitClass(el, cn, false)
                const card = el.entry.name === '[]' && isObj(child.entry.schema) && child.entry.schema.minItems >= 1 ? '1..*' : '0..*'
                relations.push('  ' + className + ' *-- "' + card + '" ' + cn + ' : ' + e.name + (el.entry.name === '[]' ? '' : el.entry.name))
              }
            }
            if (primElems.length === 1 && primElems[0].entry.name === '[]') {
              if (++memberCount > 300) fail('结构过大：Mermaid 类图成员最多 300 个')
              const opt = e.required === '是' ? '' : '?'
              members.push('    +' + typeText(primElems[0].entry.type) + '[]' + opt + ' ' + e.name)
            } else if (primElems.length) {
              for (const el of primElems) {
                if (++memberCount > 300) fail('结构过大：Mermaid 类图成员最多 300 个')
                members.push('    +' + typeText(el.entry.type) + ' ' + e.name + (el.entry.name === '[]' ? '' : el.entry.name))
              }
            } else if (!objElems.length) {
              if (++memberCount > 300) fail('结构过大：Mermaid 类图成员最多 300 个')
              members.push('    +any[] ' + e.name)
            }
          } else if (isObjNode(child)) {
            const cn = uniqueClass(e.name)
            emitClass(child, cn, false)
            relations.push('  ' + className + ' *-- "' + (e.required === '是' ? '1' : '0..1') + '" ' + cn + ' : ' + e.name)
          } else {
            if (++memberCount > 300) fail('结构过大：Mermaid 类图成员最多 300 个')
            const opt = e.required === '是' ? '' : '?'
            members.push('    +' + typeText(e.type) + opt + ' ' + e.name)
          }
        }
        classDecls.push(members.length ? '  class ' + className + ' {\n' + members.join('\n') + '\n  }' : '  class ' + className)
      }
      emitClass(tree, 'Root', true)
      return ['classDiagram', '  direction LR', ...classDecls, ...relations].join('\n')
    }
  })

  /* ================= 21. JSON 示例转数据文档 ================= */
  add('schema-doc-from-json', 'dev', 'JSON 示例转数据文档',
    '直接粘贴一个 JSON 示例，推断结构后生成 Markdown 数据说明（字段表：路径/类型/必填/约束/说明），无需手写 Schema。若根是“至少 2 个元素且全为对象”的数组，则按多条记录合并（只把每条都有的键标为必填）；其余按单个示例处理。只反映样本中出现的字段与类型，不推断 enum/format/日期/业务含义；空对象/空数组不展开；路径与展开规则同 schema-doc-markdown',
    `{
  "id": 101,
  "name": "小陈",
  "vip": true,
  "scores": [88, 92.5],
  "profile": {"city": "杭州", "zip": null},
  "orders": [{"orderId": "A-1", "amount": 39.9}]
}`, {
    '处理': s => {
      const value = parseJsonValue(s, 'JSON 示例')
      let schema, note, title
      if (Array.isArray(value) && value.length >= 2 && value.every(isObj)) {
        schema = inferRoot(value)
        note = '已将根对象数组按 ' + value.length + ' 条记录合并推断，仅反映样本。'
        title = '数据结构说明（由多记录 JSON 示例推断）'
      } else {
        schema = inferRoot([value])
        note = '根据单个 JSON 示例自动推断，仅反映样本中出现的字段与类型。'
        title = '数据结构说明（由 JSON 示例推断）'
      }
      const doc = collectDocEntries(schema)
      return renderMarkdownDoc(doc, title, note)
    }
  })

  /* ================= 22. 枚举字段文档 ================= */
  add('schema-enum-doc', 'dev', '枚举字段文档',
    '遍历 Schema（含根与嵌套字段），筛出带 enum 或 const 约束的节点，输出 Markdown 表格：路径、类型、可选值（enum 按声明顺序列出，const 只有一个值）、说明。路径展开规则同 schema-paths；只列 enum/const，不列 format、pattern 或 min/max；取值以紧凑 JSON 文本显示，竖线与换行会转义；没有枚举或常量字段时输出提示文字',
    `{
  "type": "object",
  "required": ["status", "priority"],
  "properties": {
    "status": {"type": "string", "enum": ["pending", "paid", "refunded"], "description": "订单状态"},
    "priority": {"type": "integer", "enum": [1, 2, 3], "default": 2},
    "channel": {"const": "app", "description": "固定来源"},
    "tags": {"type": "array", "items": {"type": "string", "enum": ["new", "vip"]}},
    "note": {"type": "string"}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      const rows = []
      for (const e of doc.entries) {
        const sc = e.schema
        if (!isObj(sc)) continue
        if (Array.isArray(sc.enum)) rows.push([e.path, e.type, sc.enum.map(v => JSON.stringify(v)).join('、'), e.description || '—'])
        else if (own(sc, 'const')) rows.push([e.path, e.type, JSON.stringify(sc.const), e.description || '—'])
      }
      if (!rows.length) return 'Schema 中没有 enum 或 const 约束字段。'
      const out = ['| 路径 | 类型 | 可选值 | 说明 |', '| --- | --- | --- | --- |']
      for (const r of rows) out.push('| ' + r.map(mdCell).join(' | ') + ' |')
      return out.join('\n')
    }
  })

  /* ================= 23. 字段约束清单 ================= */
  add('schema-constraints', 'dev', '字段约束清单',
    '遍历 Schema，筛出带校验约束的字段（enum/const、format、pattern、minimum/exclusiveMinimum/maximum/exclusiveMaximum/multipleOf、min/maxLength、min/maxItems、min/maxProperties、uniqueItems=true、minContains/maxContains），输出 CSV：路径,类型,约束摘要,说明。不包含 required（必填是字段存在性而非取值约束）、default、图片或长度以外的业务限制；无约束字段不会出现在结果中；没有任何约束字段时输出提示文字；路径规则同 schema-paths',
    `{
  "type": "object",
  "required": ["email", "age", "status"],
  "properties": {
    "email": {"type": "string", "format": "email", "description": "邮箱"},
    "age": {"type": "integer", "minimum": 18, "maximum": 120},
    "status": {"type": "string", "enum": ["active", "disabled"], "default": "active"},
    "tags": {"type": "array", "uniqueItems": true, "items": {"type": "string", "minLength": 1}, "maxItems": 10},
    "nickname": {"type": "string", "description": "无校验约束"}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      const rows = doc.entries.filter(e => e.constraints)
      if (!rows.length) return '未发现字段级校验约束（enum/const/format/pattern/范围/长度/数量/uniqueItems 等）。'
      const out = ['路径,类型,约束摘要,说明']
      for (const e of rows) out.push([e.path, e.type, e.constraints, e.description || '—'].map(csvCell).join(','))
      return out.join('\n')
    }
  })

  /* ================= 24. 边界测试用例生成 ================= */
  const FORMAT_CASES = {
    email: ['user@example.com', 'not-an-email'], date: ['2026-01-15', '2026-02-30'], time: ['12:30:00', '25:00:00'],
    'date-time': ['2026-01-15T12:30:00Z', '2026-01-15 12:30:00'], uuid: ['123e4567-e89b-12d3-a456-426614174000', 'not-a-uuid'],
    uri: ['https://example.com/a', 'not a uri'], ipv4: ['192.0.2.1', '999.1.1.1']
  }
  function numText(v) { return Number.isFinite(v) ? JSON.stringify(roundNum(v)) : '（超出可计算范围，请自行构造）' }

  function boundaryRowsFor(root, e) {
    const sc = e.schema
    if (!isObj(sc)) return []
    const rows = [], path = e.path
    const isInt = sc.type === 'integer' || (Array.isArray(sc.type) && sc.type.length === 1 && sc.type[0] === 'integer')
    const step = isInt ? 1 : 0.5
    if (sc.minimum !== undefined) rows.push([path, 'minimum = ' + sc.minimum, '应失败：' + numText(sc.minimum - step) + '；应通过：' + numText(sc.minimum) + '、' + numText(sc.minimum + step)])
    if (sc.exclusiveMinimum !== undefined) rows.push([path, 'exclusiveMinimum = ' + sc.exclusiveMinimum, '应失败：' + numText(sc.exclusiveMinimum) + '；应通过：' + numText(sc.exclusiveMinimum + step)])
    if (sc.maximum !== undefined) rows.push([path, 'maximum = ' + sc.maximum, '应通过：' + numText(sc.maximum) + '、' + numText(sc.maximum - step) + '；应失败：' + numText(sc.maximum + step)])
    if (sc.exclusiveMaximum !== undefined) rows.push([path, 'exclusiveMaximum = ' + sc.exclusiveMaximum, '应失败：' + numText(sc.exclusiveMaximum) + '；应通过：' + numText(sc.exclusiveMaximum - step)])
    if (sc.multipleOf !== undefined) rows.push([path, 'multipleOf = ' + sc.multipleOf, '应失败：' + numText(sc.multipleOf * 1.5) + '；应通过：' + numText(sc.multipleOf) + '、' + numText(sc.multipleOf * 2)])
    if (sc.minLength !== undefined) {
      if (sc.minLength <= 200) rows.push([path, 'minLength = ' + sc.minLength, sc.minLength === 0 ? '应通过：""（无更短字符串）' : '应失败：' + JSON.stringify('x'.repeat(sc.minLength - 1)) + '；应通过：' + JSON.stringify('x'.repeat(sc.minLength)) + '、' + JSON.stringify('x'.repeat(sc.minLength + 1))])
      else rows.push([path, 'minLength = ' + sc.minLength, '长度过大不展开字符串，请自行构造长度 ' + (sc.minLength - 1) + '、' + sc.minLength + '、' + (sc.minLength + 1) + ' 的字符串'])
    }
    if (sc.maxLength !== undefined) {
      if (sc.maxLength <= 200) rows.push([path, 'maxLength = ' + sc.maxLength, '应通过：' + JSON.stringify('x'.repeat(sc.maxLength)) + '；应失败：' + JSON.stringify('x'.repeat(sc.maxLength + 1))])
      else rows.push([path, 'maxLength = ' + sc.maxLength, '长度过大不展开字符串，请自行构造长度 ' + sc.maxLength + ' 与 ' + (sc.maxLength + 1) + ' 的字符串'])
    }
    if (typeof sc.pattern === 'string') rows.push([path, 'pattern = ' + sc.pattern, '工具不合成正则样例：请自行构造 1 个匹配串与 1 个不匹配串（正则 /' + sc.pattern + '/）'])
    if (typeof sc.format === 'string') {
      const pair = FORMAT_CASES[sc.format]
      if (pair) rows.push([path, 'format = ' + sc.format, '应通过：' + JSON.stringify(pair[0]) + '；应失败：' + JSON.stringify(pair[1])])
      else rows.push([path, 'format = ' + sc.format, '未知 format（校验器会忽略），无内置边界样例'])
    }
    if (Array.isArray(sc.enum)) {
      const vals = sc.enum
      let bad
      for (const cand of ['__not_in_enum__', null, 0, false, [], {}]) { if (!vals.some(v => deepEqual(v, cand))) { bad = cand; break } }
      if (bad === undefined) bad = { __notInEnum: true }
      rows.push([path, 'enum（' + vals.length + ' 项）', '应通过：' + vals.map(v => JSON.stringify(v)).join('、') + (vals.length > 6 ? '…' : '') + '；应失败：' + JSON.stringify(bad)])
    }
    if (own(sc, 'const')) {
      let bad = sc.const === null ? 'not-null' : sc.const === 0 ? 1 : sc.const === false ? true : sc.const === '' ? 'x' : null
      if (deepEqual(bad, sc.const)) bad = { __not: true }
      rows.push([path, 'const', '应通过：' + JSON.stringify(sc.const) + '；应失败：' + JSON.stringify(bad)])
    }
    if (sc.minItems !== undefined) {
      if (sc.minItems === 0) rows.push([path, 'minItems = 0', '应通过：[]（无更短数组）'])
      else if (sc.minItems <= 50) rows.push([path, 'minItems = ' + sc.minItems, '应失败：' + JSON.stringify(Array(sc.minItems - 1).fill(null)) + '；应通过：' + JSON.stringify(Array(sc.minItems).fill(null)) + '（null 为长度占位，请替换为符合 items 的元素）'])
      else rows.push([path, 'minItems = ' + sc.minItems, '元素过多不展开，请自行构造长度 ' + (sc.minItems - 1) + '、' + sc.minItems + ' 的数组'])
    }
    if (sc.maxItems !== undefined) {
      if (sc.maxItems <= 50) rows.push([path, 'maxItems = ' + sc.maxItems, '应通过：' + JSON.stringify(Array(sc.maxItems).fill(null)) + '；应失败：' + JSON.stringify(Array(sc.maxItems + 1).fill(null)) + '（null 为长度占位）'])
      else rows.push([path, 'maxItems = ' + sc.maxItems, '元素过多不展开，请自行构造长度 ' + sc.maxItems + ' 与 ' + (sc.maxItems + 1) + ' 的数组'])
    }
    if (sc.uniqueItems === true) rows.push([path, 'uniqueItems = true', '应失败：[1, 1]（或用 items 示例重复两次）；应通过：元素两两不相等的数组'])
    if (sc.minProperties !== undefined) {
      const mk = n => { const o = {}; for (let i = 1; i <= n; i++) put(o, 'k' + i, null); return o }
      if (sc.minProperties <= 50) rows.push([path, 'minProperties = ' + sc.minProperties, sc.minProperties === 0 ? '应通过：{}（无更少属性）' : '应失败：' + JSON.stringify(mk(sc.minProperties - 1)) + '；应通过：' + JSON.stringify(mk(sc.minProperties)) + '（k1… 为键名占位）'])
      else rows.push([path, 'minProperties = ' + sc.minProperties, '属性数量过大不展开，请自行构造含 ' + (sc.minProperties - 1) + ' 与 ' + sc.minProperties + ' 个键的对象'])
    }
    if (sc.maxProperties !== undefined) {
      const mk = n => { const o = {}; for (let i = 1; i <= n; i++) put(o, 'k' + i, null); return o }
      if (sc.maxProperties <= 50) rows.push([path, 'maxProperties = ' + sc.maxProperties, '应通过：' + JSON.stringify(mk(sc.maxProperties)) + '；应失败：' + JSON.stringify(mk(sc.maxProperties + 1)) + '（k1… 为键名占位）'])
      else rows.push([path, 'maxProperties = ' + sc.maxProperties, '属性数量过大不展开，请自行构造含 ' + sc.maxProperties + ' 与 ' + (sc.maxProperties + 1) + ' 个键的对象'])
    }
    return rows
  }

  add('schema-boundary-cases', 'dev', '边界测试用例生成',
    '遍历 Schema，为带数值上下界、multipleOf、min/maxLength、pattern、format、enum/const、min/maxItems、uniqueItems、min/maxProperties 的字段生成边界用例表（路径/约束/边界用例）。数值给出下界-步长、等于界、上界+步长等；长度/数量给出刚好满足与越界一档（超过 200 字符或 50 个元素/属性不展开，仅给构造提示）；pattern 只提示正则不给样例；数组占位用 null、对象占位键用 k1…，不保证满足 items/properties 的具体约束；不合成组合约束，uniqueItems 的失败例用 [1,1] 作示意，请按字段语义替换；最多 500 条',
    `{
  "type": "object",
  "required": ["age", "name", "status", "tags"],
  "properties": {
    "age": {"type": "integer", "minimum": 18, "maximum": 120},
    "score": {"type": "number", "exclusiveMinimum": 0, "maximum": 100, "multipleOf": 0.5},
    "name": {"type": "string", "minLength": 2, "maxLength": 4, "pattern": "^[A-Za-z]+$"},
    "email": {"type": "string", "format": "email"},
    "status": {"type": "string", "enum": ["active", "disabled"]},
    "tags": {"type": "array", "minItems": 1, "maxItems": 3, "uniqueItems": true, "items": {"type": "string"}},
    "meta": {"type": "object", "minProperties": 1, "maxProperties": 2}
  }
}`, {
    '处理': s => {
      const root = parseAnySchema(s, 'Schema')
      const doc = collectDocEntries(root)
      const rows = []
      for (const e of doc.entries) {
        if (typeof e.schema === 'object' && e.schema !== null) rows.push(...boundaryRowsFor(root, e))
        if (rows.length > 500) fail('边界用例超过 500 条，请拆分 Schema')
      }
      if (!rows.length) return '未发现可用于生成边界用例的数值、字符串、枚举、数组或对象计数约束。'
      const out = ['| 路径 | 约束 | 边界用例 |', '| --- | --- | --- |', ...rows.map(r => '| ' + r.map(mdCell).join(' | ') + ' |')]
      out.push('', '说明：每条约束单独生成，未覆盖跨约束组合；占位 null、k1… 等需按实际字段语义替换。')
      return out.join('\n')
    }
  })

  /* ================= 25. Schema 严格化 ================= */
  function isTightenableObject(s) {
    if (!isObj(s)) return false
    const t = s.type
    if (t === 'object' || (Array.isArray(t) && t.includes('object'))) return true
    if (t !== undefined) return false
    return s.properties !== undefined || s.patternProperties !== undefined || s.additionalProperties !== undefined || s.required !== undefined || s.minProperties !== undefined || s.maxProperties !== undefined
  }

  add('schema-tighten', 'dev', 'Schema 严格化',
    '递归为所有未声明 additionalProperties 的对象型 Schema 追加 additionalProperties:false，已有 additionalProperties（true/false/Schema）不改动。对象型指 type 含 object，或未声明 type 但含 properties/patternProperties/additionalProperties/required/minProperties/maxProperties 的节点；布尔 Schema、type 为其它类型的节点不变；带 patternProperties 的对象也会被收紧；不解析 $ref 目标，$defs 内的对象定义同样处理；输出仍为完整 JSON Schema',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["name", "address"],
  "properties": {
    "name": {"type": "string"},
    "age": {"type": "integer"},
    "address": {"type": "object", "required": ["city"], "properties": {
      "city": {"type": "string"},
      "zip": {"type": "string"}
    }},
    "tags": {"type": "array", "items": {"type": "object", "properties": {"label": {"type": "string"}}}},
    "open": {"type": "object", "additionalProperties": true, "properties": {"note": {"type": "string"}}}
  },
  "$defs": {
    "Meta": {"type": "object", "properties": {"source": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const out = mapSchemaDeep(root, node => {
        if (!isObj(node)) return node
        if (isTightenableObject(node) && !own(node, 'additionalProperties')) put(node, 'additionalProperties', false)
        return node
      })
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 26. Schema 去注释 ================= */
  add('schema-strip', 'dev', 'Schema 去注释',
    '递归删除 Schema 节点中的说明性注解关键字：title、description、examples、$comment、readOnly、writeOnly、deprecated；保留 type、properties、required、$defs、default、format 及所有校验约束，输出紧凑可读的 JSON Schema。只处理 Schema 节点及其子 Schema，不删除 properties 字段名，也不删除 default/const/enum 示例值内部的 description 等同名字段；布尔 Schema 保持不变',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$comment": "内部注释",
  "title": "用户",
  "description": "用户资料结构",
  "type": "object",
  "required": ["name"],
  "properties": {
    "name": {"type": "string", "title": "姓名", "description": "用户姓名", "examples": ["小陈", "小林"], "minLength": 2},
    "age": {"type": "integer", "deprecated": true, "readOnly": true, "default": 18},
    "profile": {"type": "object", "description": "嵌套对象", "properties": {"city": {"type": "string", "writeOnly": false}}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const out = mapSchemaDeep(root, node => {
        if (!isObj(node)) return node
        for (const k of STRIP_KEYS) if (own(node, k)) delete node[k]
        return node
      })
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 27. Schema 规范化 ================= */
  add('schema-normalize', 'dev', 'Schema 规范化',
    '把 Schema 整理为稳定文本：递归按键名字典序排序每个 Schema 对象；required 去重并按字典序排序（空数组删除）；type 数组去重、按 null/boolean/integer/number/string/array/object 固定顺序排序，并在含 number 时移除冗余 integer，单元素折叠为字符串；enum 按首次出现去重并保持原顺序。不改变 default/const/examples 内部的对象键顺序，不合并 allOf/anyOf，也不补全缺失关键字；properties/patternProperties/$defs/definitions/dependentSchemas 的键也会按字典序排列（字段展示顺序会因此改变）；用于 diff/版本对比前的规范化',
    `{
  "required": ["name", "id", "name"],
  "type": ["null", "integer", "number", "string", "string"],
  "properties": {
    "name": {"minLength": 2, "type": "string"},
    "id": {"type": ["integer", "number"]}
  },
  "enum": ["b", "a", "b", {"y": 1, "x": 2}],
  "title": "示例",
  "type2": "非关键字字段保持原样",
  "default": {"z": 1, "a": 2}
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const norm = mapSchemaDeep(root, node => {
        if (!isObj(node)) return node
        if (Array.isArray(node.required)) {
          const req = [...new Set(node.required)].sort()
          if (req.length) node.required = req; else delete node.required
        }
        if (Array.isArray(node.type)) {
          let arr = [...new Set(node.type)]
          if (arr.includes('number')) arr = arr.filter(t => t !== 'integer')
          arr = TYPE_ORDER.filter(t => arr.includes(t))
          node.type = arr.length === 1 ? arr[0] : arr
        }
        if (Array.isArray(node.enum)) {
          const seen = new Set(), arr = []
          for (const v of node.enum) { const k = stableJson(v); if (!seen.has(k)) { seen.add(k); arr.push(v) } }
          node.enum = arr
        }
        for (const mk of ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']) {
          if (isObj(node[mk])) {
            const sorted = {}
            for (const k of Object.keys(node[mk]).sort()) put(sorted, k, node[mk][k])
            node[mk] = sorted
          }
        }
        const out = {}
        for (const k of Object.keys(node).sort()) put(out, k, node[k])
        return out
      })
      assertSchema(norm, '规范化结果')
      return JSON.stringify(norm, null, 2)
    }
  })

  /* ================= 28. 展开本地引用 ================= */
  function inlineRefsNode(node, root, stack, depth) {
    if (depth > 64) fail('引用展开层级超过 64 层')
    if (typeof node === 'boolean') return node
    if (!isObj(node)) return clone(node)
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      if (stack.includes(ref)) fail('检测到循环引用，无法完全展开：' + stack.concat(ref).join(' → '))
      const inlined = inlineRefsNode(resolveRef(root, ref), root, stack.concat(ref), depth + 1)
      const sib = {}
      for (const [k, v] of Object.entries(node)) if (k !== '$ref' && k !== '$defs' && k !== 'definitions') put(sib, k, v)
      if (!Object.keys(sib).length) return inlined
      const sibInline = inlineRefsNode(sib, root, stack, depth + 1)
      return { allOf: [inlined, sibInline] }
    }
    const out = {}
    for (const [k, v] of Object.entries(node)) {
      if (k === '$defs' || k === 'definitions') continue
      if (SINGLE_SUB.has(k)) put(out, k, (typeof v === 'boolean' || isObj(v)) ? inlineRefsNode(v, root, stack, depth + 1) : clone(v))
      else if (ARRAY_SUB.has(k)) put(out, k, Array.isArray(v) ? v.map(x => (typeof x === 'boolean' || isObj(x)) ? inlineRefsNode(x, root, stack, depth + 1) : clone(x)) : clone(v))
      else if (MAP_SUB.has(k)) {
        if (isObj(v)) {
          const m = {}
          for (const [name, sv] of Object.entries(v)) put(m, name, (typeof sv === 'boolean' || isObj(sv)) ? inlineRefsNode(sv, root, stack, depth + 1) : clone(sv))
          put(out, k, m)
        } else put(out, k, clone(v))
      } else put(out, k, clone(v))
    }
    return out
  }

  add('schema-resolve-refs', 'dev', '展开本地引用',
    '递归展开 Schema 中的本地 JSON Pointer $ref（支持 #、#/$defs/...、#/definitions/... 及任意 #/ 路径），展开后移除 $defs 与 definitions 容器。$ref 带兄弟关键字时以 allOf:[展开目标, 兄弟约束] 保留两者语义；检测到循环引用（如自递归对象、相互引用）会报出引用链并停止；远程引用、$anchor 或无法解析的引用报中文错误；不合并展开产生的 allOf；展开后文本可能显著变大',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "address"],
  "properties": {
    "id": {"type": "integer"},
    "address": {"$ref": "#/$defs/Address"},
    "billing": {"$ref": "#/$defs/Address"},
    "tags": {"type": "array", "items": {"$ref": "#/$defs/Tag"}}
  },
  "$defs": {
    "Address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}},
    "Tag": {"type": "string", "minLength": 1, "maxLength": 12},
    "Unused": {"type": "boolean"}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return JSON.stringify(inlineRefsNode(root, root, [], 0), null, 2)
    }
  })

  /* ================= 29. 引用关系报告 ================= */
  add('schema-ref-report', 'dev', '引用关系报告',
    '扫描 Schema 中所有 $ref，按目标汇总引用次数并列出引用出现的 Schema 路径；状态区分“已解析”“无法解析”“非本地引用，离线不解析”“非 JSON Pointer 锚点”。同时列出根级 $defs 与 definitions 的每个定义被引用次数（未被引用会标注）。路径为 Schema 关键字路径（如 $.properties.address），不是数据实例路径；只统计根级定义容器，不展开远程引用',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["id", "address"],
  "properties": {
    "id": {"type": "integer"},
    "address": {"$ref": "#/$defs/Address"},
    "billing": {"$ref": "#/$defs/Address"},
    "tags": {"type": "array", "items": {"$ref": "#/$defs/Tag"}},
    "external": {"$ref": "https://example.com/schemas/common.json"},
    "broken": {"$ref": "#/$defs/NotExists"}
  },
  "$defs": {
    "Address": {"type": "object", "properties": {"city": {"type": "string"}}},
    "Tag": {"type": "string"},
    "Unused": {"type": "boolean"}
  },
  "definitions": {"Legacy": {"type": "string"}}
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const uses = []
      visitSchemaTree(root, '$', (node, path) => { if (isObj(node) && typeof node.$ref === 'string') uses.push({ ref: node.$ref, path }) })
      const defs = []
      if (isObj(root) && isObj(root.$defs)) for (const name of Object.keys(root.$defs)) defs.push({ key: '$defs', name, ptr: '#/$defs/' + escapePtr(name) })
      if (isObj(root) && isObj(root.definitions)) for (const name of Object.keys(root.definitions)) defs.push({ key: 'definitions', name, ptr: '#/definitions/' + escapePtr(name) })
      const out = []
      if (!uses.length) out.push('Schema 中没有 $ref 引用。')
      else {
        const map = new Map()
        for (const u of uses) { if (!map.has(u.ref)) map.set(u.ref, []); map.get(u.ref).push(u.path) }
        out.push('引用目标（共 ' + uses.length + ' 处，' + map.size + ' 个不同目标）：')
        for (const [ref, paths] of map) {
          let status
          if (ref === '#') status = '✓ 已解析（根 Schema）'
          else if (!ref.startsWith('#/')) status = ref.startsWith('#') ? '✗ 非 JSON Pointer 锚点，不支持' : '✗ 非本地引用，离线不解析'
          else { const r = tryResolveRef(root, ref); status = r.ok ? '✓ 已解析' : '✗ 无法解析' }
          out.push('- ' + ref + '：' + paths.length + ' 处，' + status)
          const shown = paths.slice(0, 20)
          for (const p of shown) out.push('  · ' + p)
          if (paths.length > shown.length) out.push('  · ……其余 ' + (paths.length - shown.length) + ' 处省略')
        }
      }
      out.push('', '定义使用情况：')
      if (!defs.length) out.push('- 根级未定义 $defs / definitions。')
      else for (const d of defs) {
        const cnt = uses.filter(u => u.ref === d.ptr || u.ref.startsWith(d.ptr + '/')).length
        out.push('- ' + d.key + '.' + d.name + '：' + (cnt ? '被引用 ' + cnt + ' 次' : '未被引用'))
      }
      return out.join('\n')
    }
  })

  /* ================= 30. Schema 转 TypeScript ================= */
  function buildTypeScript(root) {
    if (isObj(root) && root.$ref === '#') fail('根 Schema 直接引用自身（$ref 为 #），无法生成有效的 TypeScript 类型')
    const usedNames = new Set(['Root'])
    const nameByRef = new Map()
    const pending = []
    const decls = []
    let currentRoot = root
    const pascal = s => toPascal(s) || 'Def'
    const uniqueName = base => { let n = base || 'Type', k = 2; while (usedNames.has(n)) n = base + (k++); usedNames.add(n); return n }
    const propKey = k => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k)
    const literalTs = v => {
      if (v === null) return 'null'
      if (typeof v === 'string') return JSON.stringify(v)
      if (typeof v === 'number' && Number.isFinite(v)) return String(v)
      if (typeof v === 'boolean') return String(v)
      return null
    }
    const unionOf = arr => [...new Set(arr.filter(Boolean))].join(' | ') || 'unknown'
    const refDefName = ref => {
      const m = /^#\/(?:\$defs|definitions)\/([^/]+)$/.exec(ref)
      if (!m) return null
      try { return pascal(decodeURIComponent(m[1]).replace(/~1/g, '/').replace(/~0/g, '~')) } catch { return null }
    }
    const getDefTypeName = ref => {
      if (nameByRef.has(ref)) return nameByRef.get(ref)
      const base = refDefName(ref) || 'Def'
      const name = uniqueName(base)
      nameByRef.set(ref, name)
      pending.push({ ref, name })
      return name
    }
    const wrapArray = base => /[|&\n]/.test(base) ? 'Array<' + base + '>' : base + '[]'

    function tsType(node, depth = 0, refStack = [], indent = '') {
      if (depth > 64) fail('Schema 嵌套或引用超过 64 层，无法生成 TypeScript')
      if (node === true) return 'unknown'
      if (node === false) return 'never'
      if (!isObj(node)) fail('TypeScript 生成遇到非法 Schema 节点')
      if (typeof node.$ref === 'string') {
        const ref = node.$ref
        if (ref === '#') return 'Root'
        const defName = refDefName(ref)
        if (defName) {
          const t = getDefTypeName(ref)
          const sib = {}
          for (const [k, v] of Object.entries(node)) if (k !== '$ref' && !ANNOTATION_KEYS.has(k)) put(sib, k, v)
          if (!Object.keys(sib).length) return t
          return '(' + t + ') & ' + tsType(sib, depth + 1, refStack, indent)
        }
        if (refStack.includes(ref)) fail('TypeScript 生成暂不支持非定义位置的循环引用：' + ref)
        return tsType(resolveRef(currentRoot, ref), depth + 1, refStack.concat(ref), indent)
      }
      if (own(node, 'const')) { const l = literalTs(node.const); if (l !== null) return l }
      if (Array.isArray(node.enum)) {
        const lits = node.enum.map(literalTs)
        if (lits.every(x => x !== null)) return unionOf(lits)
      }
      if (Array.isArray(node.anyOf) && node.anyOf.length) return unionOf(node.anyOf.map(x => tsType(x, depth + 1, refStack, indent)))
      if (Array.isArray(node.oneOf) && node.oneOf.length) return unionOf(node.oneOf.map(x => tsType(x, depth + 1, refStack, indent)))
      if (Array.isArray(node.allOf)) {
        let flat
        try { flat = flattenAllOfSchema(node, currentRoot) } catch (e) { throw e }
        return tsType(flat, depth + 1, refStack, indent)
      }
      const typeSpec = node.type
      const renderOne = t => {
        if (t === 'null') return 'null'
        if (t === 'boolean') return 'boolean'
        if (t === 'integer' || t === 'number') return 'number'
        if (t === 'string') return 'string'
        if (t === 'array') {
          const prefix = Array.isArray(node.prefixItems) ? node.prefixItems : []
          const hasItems = own(node, 'items'), items = node.items
          if (prefix.length) {
            const elems = prefix.map(x => tsType(x, depth + 1, refStack, indent))
            if (!hasItems || items === true) elems.push('...unknown[]')
            else if (isObj(items)) { const inner = tsType(items, depth + 1, refStack, indent); elems.push('...' + wrapArray(inner)) }
            return '[' + elems.join(', ') + ']'
          }
          if (!hasItems) return 'unknown[]'
          if (items === false) return '[]'
          if (items === true) return 'unknown[]'
          return wrapArray(tsType(items, depth + 1, refStack, indent))
        }
        if (t === 'object') {
          const props = isObj(node.properties) ? node.properties : {}, req = Array.isArray(node.required) ? node.required : []
          const keys = Object.keys(props)
          if (!keys.length) return 'Record<string, unknown>'
          const childIndent = indent + '  '
          const lines = keys.map(k => childIndent + propKey(k) + (req.includes(k) ? '' : '?') + ': ' + tsType(props[k], depth + 1, refStack, childIndent) + ';')
          return '{\n' + lines.join('\n') + '\n' + indent + '}'
        }
        fail('不支持的 type：' + t)
      }
      if (typeSpec !== undefined) {
        const arr = Array.isArray(typeSpec) ? typeSpec : [typeSpec]
        return unionOf(arr.map(renderOne))
      }
      if (node.properties !== undefined || node.additionalProperties !== undefined || node.patternProperties !== undefined || node.required !== undefined || node.minProperties !== undefined || node.maxProperties !== undefined) return renderOne('object')
      if (node.items !== undefined || node.prefixItems !== undefined || node.minItems !== undefined || node.maxItems !== undefined) return renderOne('array')
      return 'unknown'
    }

    const canInterface = node => isObj(node) && !node.$ref && !Array.isArray(node.allOf) && !Array.isArray(node.anyOf) && !Array.isArray(node.oneOf) && !own(node, 'const') && !Array.isArray(node.enum) && isObj(node.properties) && Object.keys(node.properties).length > 0 && (node.type === 'object' || (node.type === undefined && node.properties !== undefined))
    const interfaceLines = (node, indent) => {
      const props = node.properties, req = Array.isArray(node.required) ? node.required : []
      return Object.keys(props).map(k => indent + propKey(k) + (req.includes(k) ? '' : '?') + ': ' + tsType(props[k], 0, [], indent) + ';')
    }

    if (canInterface(root)) decls.push('interface Root {\n' + interfaceLines(root, '  ').join('\n') + '\n}')
    else decls.push('type Root = ' + tsType(root, 0, [], '') + ';')
    // 根级 $defs / definitions 即使未被引用也生成命名声明，便于完整迁移
    if (isObj(root)) {
      for (const key of ['$defs', 'definitions']) if (isObj(root[key])) for (const name of Object.keys(root[key])) getDefTypeName('#/' + key + '/' + escapePtr(name))
    }
    while (pending.length) {
      const item = pending.shift()
      const target = resolveRef(root, item.ref)
      if (item.ref === '#') { decls.push('type ' + item.name + ' = Root;'); continue }
      if (canInterface(target)) decls.push('interface ' + item.name + ' {\n' + interfaceLines(target, '  ').join('\n') + '\n}')
      else decls.push('type ' + item.name + ' = ' + tsType(target, 0, [item.ref], '') + ';')
    }
    return '// 由 JSON Schema 生成，仅包含 TypeScript 类型定义（不含运行时校验）\n\n' + decls.join('\n\n')
  }

  add('schema-to-ts', 'dev', 'Schema 转 TypeScript',
    '把 Schema 转成 TypeScript 类型文本（不执行、不编译）：object 生成 interface（根或命名定义）或内联对象类型，数组生成 T[]/Array<T>，prefixItems 生成固定元组，enum/const 基本字面量生成字面量联合（含对象/数组时退化为普通类型或 unknown），anyOf/oneOf 生成联合类型，allOf 先尝试无损合并；$ref 支持本地 #/$defs、#/definitions 与 # 并生成命名 interface/type，根级定义即使未被引用也会生成声明，其它本地引用内联，非定义位置循环引用报错。不表达数值范围、pattern、format、multipleOf、required 语义之外的数量约束与 not；不生成 additionalProperties 索引签名；anyOf/oneOf 不与同级关键字求交；输出供参考，需自行格式化/类型检查',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "用户资料",
  "type": "object",
  "required": ["name", "age", "tags"],
  "properties": {
    "name": {"type": "string", "minLength": 2},
    "age": {"type": "integer", "minimum": 0},
    "email": {"type": ["string", "null"], "format": "email"},
    "role": {"enum": ["member", "admin"]},
    "tags": {"type": "array", "items": {"type": "string"}},
    "profile": {"$ref": "#/$defs/Profile"},
    "level": {"type": "integer", "const": 3}
  },
  "$defs": {
    "Profile": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}},
    "Scores": {"type": "array", "items": {"type": "number"}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return buildTypeScript(root)
    }
  })

  /* ================= 31. Schema 转 GraphQL ================= */
  function buildGraphQL(root) {
    const ctx = { queue: [], nameByRef: new Map(), used: new Set(['JSON']), usesJson: false, decls: [] }
    const pascal = s => toPascal(s) || 'Type'
    const validField = n => /^[_A-Za-z][_0-9A-Za-z]*$/.test(n) && !n.startsWith('__')
    const validEnumValue = v => typeof v === 'string' && /^[_A-Za-z][_0-9A-Za-z]*$/.test(v) && !['true', 'false', 'null'].includes(v) && !v.startsWith('__')
    const uniqueName = base => { let b = base || 'Type'; let n = b, k = 2; while (ctx.used.has(n)) n = b + (k++); ctx.used.add(n); return n }
    const refBase = ref => {
      if (ref === '#') return 'Root'
      const m = /^#\/(?:\$defs|definitions)\/([^/]+)$/.exec(ref)
      if (!m) return null
      try { return pascal(decodeURIComponent(m[1]).replace(/~1/g, '/').replace(/~0/g, '~')) } catch { return null }
    }
    const typeAllowsNull = node => {
      if (typeof node === 'boolean') return node
      if (!isObj(node)) return true
      if (Array.isArray(node.type)) return node.type.includes('null')
      if (node.type === 'null') return true
      if (Array.isArray(node.enum) && node.enum.includes(null)) return true
      if (own(node, 'const') && node.const === null) return true
      if (node.type !== undefined) return false
      return false
    }
    const useJson = () => { ctx.usesJson = true; return { ts: 'JSON', nullable: false } }
    const registerObject = (base, schema, ref) => {
      if (ref && ctx.nameByRef.has(ref)) return ctx.nameByRef.get(ref)
      const name = uniqueName(base || 'Type')
      if (ref) ctx.nameByRef.set(ref, name)
      ctx.queue.push({ kind: 'object', name, schema })
      return name
    }
    const registerEnum = (base, values, ref) => {
      if (ref && ctx.nameByRef.has(ref)) return ctx.nameByRef.get(ref)
      const name = uniqueName(base || 'Enum')
      if (ref) ctx.nameByRef.set(ref, name)
      ctx.queue.push({ kind: 'enum', name, values })
      return name
    }
    const addUse = () => ctx.used.add('Root')

    function classify(node, fallbackName, refKey, stack, depth) {
      if (depth > 60) fail('Schema 嵌套或引用超过 60 层，无法生成 GraphQL')
      if (node === true) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
      if (node === false) { ctx.usesJson = true; return { ts: 'JSON', nullable: false } }
      if (!isObj(node)) fail('GraphQL 生成遇到非法 Schema 节点')
      if (typeof node.$ref === 'string' && refKey === null) {
        const ref = node.$ref
        if (stack.includes(ref)) fail('GraphQL 类型生成遇到循环引用，无法命名类型：' + stack.concat(ref).join(' → '))
        const target = resolveRef(root, ref)
        return classify(target, refBase(ref) || fallbackName, ref, stack.concat(ref), depth + 1)
      }
      let cur = node
      if (Array.isArray(cur.anyOf) || Array.isArray(cur.oneOf)) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
      if (Array.isArray(cur.allOf)) {
        cur = flattenAllOfSchema(cur, root)
        if (typeof cur === 'boolean') return classify(cur, fallbackName, refKey, stack, depth + 1)
      }
      const nullableFromType = Array.isArray(cur.type) ? cur.type.includes('null') : cur.type === 'null'
      if (Array.isArray(cur.enum)) {
        const nonNull = cur.enum.filter(v => v !== null)
        if (nonNull.length && nonNull.every(validEnumValue)) {
          const nullable = nullableFromType || cur.enum.includes(null)
          const values = [...new Set(nonNull)]
          const ename = registerEnum(refKey ? (refBase(refKey) || fallbackName) : fallbackName + 'Enum', values, refKey)
          return { ts: ename, nullable }
        }
        ctx.usesJson = true; return { ts: 'JSON', nullable: true }
      }
      if (own(cur, 'const')) {
        const v = cur.const
        const nullable = nullableFromType || v === null
        if (v === null) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
        if (typeof v === 'string') return { ts: 'String', nullable }
        if (typeof v === 'boolean') return { ts: 'Boolean', nullable }
        if (typeof v === 'number') return { ts: Number.isInteger(v) ? 'Int' : 'Float', nullable }
        ctx.usesJson = true; return { ts: 'JSON', nullable: true }
      }
      let types
      if (cur.type !== undefined) types = Array.isArray(cur.type) ? cur.type.slice() : [cur.type]
      else if (cur.properties !== undefined || cur.additionalProperties !== undefined || cur.patternProperties !== undefined || cur.required !== undefined || cur.minProperties !== undefined || cur.maxProperties !== undefined) types = ['object']
      else if (cur.items !== undefined || cur.prefixItems !== undefined || cur.minItems !== undefined || cur.maxItems !== undefined) types = ['array']
      else { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
      const hasNull = types.includes('null')
      const nonNull = types.filter(t => t !== 'null')
      if (!nonNull.length) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
      if (nonNull.length > 1) { ctx.usesJson = true; return { ts: 'JSON', nullable: hasNull } }
      const t = nonNull[0]
      const nullable = hasNull
      if (t === 'string') return { ts: 'String', nullable }
      if (t === 'integer') return { ts: 'Int', nullable }
      if (t === 'number') return { ts: 'Float', nullable }
      if (t === 'boolean') return { ts: 'Boolean', nullable }
      if (t === 'object') {
        if (refKey && ctx.nameByRef.has(refKey)) return { ts: ctx.nameByRef.get(refKey), nullable }
        const name = registerObject(refKey ? (refBase(refKey) || fallbackName) : fallbackName, cur, refKey)
        return { ts: name, nullable }
      }
      if (t === 'array') {
        if (Array.isArray(cur.prefixItems)) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
        if (cur.items === false) { ctx.usesJson = true; return { ts: 'JSON', nullable: true } }
        const itemSchema = own(cur, 'items') ? cur.items : true
        const inner = classify(itemSchema, fallbackName, null, stack, depth + 1)
        return { ts: '[' + inner.ts + (inner.nullable ? '' : '!') + ']', nullable }
      }
      ctx.usesJson = true; return { ts: 'JSON', nullable: true }
    }

    // 根预处理：解析顶层 $ref 链与 allOf
    let r = root, seenRoot = []
    for (let guard = 0; guard < 20; guard++) {
      if (typeof r === 'boolean' || !isObj(r)) fail('GraphQL 仅支持根为 object 的 Schema')
      if (typeof r.$ref === 'string') {
        if (seenRoot.includes(r.$ref)) fail('根 $ref 存在循环引用，无法生成 GraphQL')
        seenRoot.push(r.$ref); r = resolveRef(root, r.$ref); continue
      }
      if (Array.isArray(r.allOf)) { r = flattenAllOfSchema(r, root); continue }
      break
    }
    if (typeof r === 'boolean' || !isObj(r)) fail('GraphQL 仅支持根为 object 的 Schema')
    if (Array.isArray(r.anyOf) || Array.isArray(r.oneOf)) fail('GraphQL 根类型不支持 anyOf/oneOf，请先选定一个对象结构')
    const rt = Array.isArray(r.type) ? r.type.filter(t => t !== 'null') : (r.type === undefined ? [] : [r.type])
    const rootIsObj = (rt.length === 1 && rt[0] === 'object') || (r.type === undefined && (r.properties !== undefined || r.additionalProperties !== undefined || r.required !== undefined))
    if (!rootIsObj) fail('GraphQL 仅支持根为 object 的 Schema')
    ctx.used.add('Root'); ctx.nameByRef.set('#', 'Root')
    ctx.queue.push({ kind: 'object', name: 'Root', schema: r })
    while (ctx.queue.length) {
      const item = ctx.queue.shift()
      if (item.kind === 'enum') {
        ctx.decls.push('enum ' + item.name + ' {\n' + item.values.map(v => '  ' + v).join('\n') + '\n}')
        continue
      }
      const props = isObj(item.schema.properties) ? item.schema.properties : {}
      const req = Array.isArray(item.schema.required) ? item.schema.required : []
      const fields = []
      for (const [k, ps] of Object.entries(props)) {
        if (!validField(k)) fail('GraphQL 字段名不合法：' + k + '（须以字母或下划线开头，仅含字母、数字、下划线，且不能以 __ 开头）')
        const c = classify(ps, item.name + pascal(k), null, [], 0)
        fields.push('  ' + k + ': ' + c.ts + (req.includes(k) && !c.nullable ? '!' : ''))
      }
      ctx.decls.push('type ' + item.name + ' {\n' + (fields.length ? fields.join('\n') : '  _empty: Boolean') + '\n}')
    }
    const blocks = []
    if (ctx.usesJson) blocks.push('scalar JSON')
    blocks.push(...ctx.decls)
    return blocks.join('\n\n') + '\n'
  }

  add('schema-to-graphql', 'dev', 'Schema 转 GraphQL',
    '把 Schema 转成 GraphQL SDL 文本（type / enum，必要时声明自定义 scalar JSON）。根须为对象形式的 object Schema（可经本地 $ref、allOf 解析，根级 $ref 的兄弟关键字会被忽略）；对象与对象数组元素生成命名 type，字符串枚举生成 enum，必填且不可空字段加 !，可空（type 数组含 null）与可选字段不加 !；anyOf/oneOf、非字符串枚举、元组 prefixItems 与多非空类型联合映射为 JSON 标量（使用方需自行提供 JSON scalar 实现；字段级 anyOf/oneOf 一律映射为可空 JSON，不展开分支）；根级 anyOf/oneOf 无法映射为根对象类型，会报中文错误；空对象 type 写入占位字段 _empty: Boolean；字段名须为 GraphQL 合法名称（字母/下划线开头，不含中文或连字符，且不能以 __ 开头）；字段与定义级 $ref 的兄弟关键字会被忽略；不表达 format/pattern/数值范围、additionalProperties、接口或联合类型',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "用户",
  "type": "object",
  "required": ["id", "name", "role", "address"],
  "properties": {
    "id": {"type": "integer"},
    "name": {"type": "string"},
    "email": {"type": ["string", "null"]},
    "role": {"type": "string", "enum": ["member", "admin"]},
    "tags": {"type": "array", "items": {"type": "string"}},
    "address": {"$ref": "#/$defs/Address"},
    "orders": {"type": "array", "items": {"type": "object", "required": ["orderId"], "properties": {"orderId": {"type": "integer"}, "amount": {"type": "number"}}}},
    "meta": {"anyOf": [{"type": "string"}, {"type": "integer"}]}
  },
  "$defs": {
    "Address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return buildGraphQL(root)
    }
  })

  /* ================= 32. Schema 转 OpenAPI ================= */
  add('schema-to-openapi', 'dev', 'Schema 转 OpenAPI',
    '把一份对象形式的 Schema（JSON 对象根，不要求 type 为 object）包装为 OpenAPI 3.1.0 文档 JSON：openapi 固定 3.1.0，info.title 取根 title（缺省“示例 API”），info.version 固定 1.0.0，jsonSchemaDialect 指向 Draft 2020-12，paths 为空对象，Schema 放入 components.schemas 的键名（title 仅含字母数字._- 时用 title，否则用 Root）。移除根 $schema 与 $id；其余 Schema 原样放入，不重写内部本地 $ref（含 #/$defs 等引用时请先用 schema-resolve-refs 展开），不生成 paths/路由/服务器地址；要求根为对象形式 Schema，不支持布尔根',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "User",
  "description": "用户资料对象",
  "type": "object",
  "required": ["id", "name"],
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "name": {"type": "string", "minLength": 2},
    "email": {"type": "string", "format": "email"}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      if (!isObj(root)) fail('OpenAPI 3.1 Schema 包装要求根为对象 Schema（不支持布尔根）')
      const title = typeof root.title === 'string' && root.title.trim() ? oneLine(root.title) : '示例 API'
      const compName = /^[A-Za-z0-9._-]+$/.test(title) ? title : 'Root'
      const schemaClone = clone(root)
      delete schemaClone.$schema; delete schemaClone.$id
      const doc = {
        openapi: '3.1.0', info: { title, version: '1.0.0' }, jsonSchemaDialect: DRAFT,
        paths: {}, components: { schemas: { [compName]: schemaClone } }
      }
      return JSON.stringify(doc, null, 2)
    }
  })

  /* ================= 33. Schema 转 Draft-07 ================= */
  const UNSUPPORTED_D7 = new Set(['unevaluatedProperties', 'unevaluatedItems', 'dependentSchemas', 'dependentRequired', 'minContains', 'maxContains', '$dynamicRef', '$dynamicAnchor', 'contentSchema', '$vocabulary'])

  function convertDraft07Node(node, depth) {
    if (depth > 64) fail('Draft-07 转换嵌套超过 64 层')
    if (typeof node === 'boolean' || !isObj(node)) return clone(node)
    for (const k of Object.keys(node)) if (UNSUPPORTED_D7.has(k)) fail('关键字 ' + k + ' 在 Draft-07 中没有等价写法，无法自动转换（位于节点键：' + k + '）')
    const out = {}
    if (depth === 0) out.$schema = 'http://json-schema.org/draft-07/schema#'
    let mergedDefs = null
    for (const key of ['$defs', 'definitions']) {
      if (!own(node, key)) continue
      if (!isObj(node[key])) continue
      if (!mergedDefs) mergedDefs = {}
      for (const [name, sv] of Object.entries(node[key])) {
        const cv = convertDraft07Node(sv, depth + 1)
        if (own(mergedDefs, name) && !deepEqual(mergedDefs[name], cv)) fail('$defs 与 definitions 含同名但定义不同的条目：' + name + '，无法自动合并到 definitions')
        put(mergedDefs, name, cv)
      }
    }
    const hasPrefix = Array.isArray(node.prefixItems)
    if (hasPrefix) {
      out.items = node.prefixItems.map(x => convertDraft07Node(x, depth + 1))
      if (own(node, 'items')) out.additionalItems = typeof node.items === 'boolean' ? node.items : convertDraft07Node(node.items, depth + 1)
    } else if (own(node, 'items')) {
      out.items = typeof node.items === 'boolean' ? node.items : convertDraft07Node(node.items, depth + 1)
    }
    for (const [k, v] of Object.entries(node)) {
      if (['$schema', '$defs', 'definitions', 'prefixItems', 'items'].includes(k)) continue
      if (k === '$ref' && typeof v === 'string') { out.$ref = v.startsWith('#/$defs/') ? '#/definitions/' + v.slice('#/$defs/'.length) : v; continue }
      if (SINGLE_SUB.has(k) && (typeof v === 'boolean' || isObj(v))) put(out, k, convertDraft07Node(v, depth + 1))
      else if (ARRAY_SUB.has(k) && Array.isArray(v)) put(out, k, v.map(x => (typeof x === 'boolean' || isObj(x)) ? convertDraft07Node(x, depth + 1) : clone(x)))
      else if (MAP_SUB.has(k) && isObj(v)) {
        const m = {}
        for (const [name, sv] of Object.entries(v)) put(m, name, (typeof sv === 'boolean' || isObj(sv)) ? convertDraft07Node(sv, depth + 1) : clone(sv))
        put(out, k, m)
      } else put(out, k, clone(v))
    }
    if (mergedDefs) out.definitions = mergedDefs
    return out
  }

  add('schema-to-draft07', 'dev', 'Schema 转 Draft-07',
    '把 Draft 2020-12 风格的 Schema 转为 Draft-07 可用文本：根 $schema 改为 http://json-schema.org/draft-07/schema#；$defs 合并进 definitions 并把以 #/$defs/ 开头的 $ref 改写为 #/definitions/；prefixItems 转为 items 数组，原 items 移到 additionalItems；$defs 与 definitions 同名但定义不同会报错。minContains/maxContains、unevaluated*、dependentSchemas/dependentRequired、$dynamicRef、$dynamicAnchor 等 Draft-07 无等价写法的关键字遇到即报中文错误；不检查 format/pattern 等语义差异，要求根为对象 Schema',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["name", "coords", "tags"],
  "properties": {
    "name": {"type": "string", "minLength": 1},
    "coords": {"type": "array", "prefixItems": [{"type": "number"}, {"type": "number"}], "items": false},
    "tags": {"type": "array", "items": {"type": "string"}},
    "address": {"$ref": "#/$defs/Address"}
  },
  "$defs": {
    "Address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": ["string", "null"]}}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      if (!isObj(root)) fail('Draft-07 转换要求根为对象 Schema（不支持布尔根）')
      const out = convertDraft07Node(root, 0)
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 34. 按 Schema 补默认值 ================= */
  function getDeepDefault(node, root, stack, depth) {
    if (depth > 40 || typeof node === 'boolean' || !isObj(node)) return { found: false }
    if (own(node, 'default')) return { found: true, value: node.default }
    if (typeof node.$ref === 'string') {
      if (stack.includes(node.$ref)) return { found: false }
      const target = resolveRef(root, node.$ref)
      return getDeepDefault(target, root, stack.concat(node.$ref), depth + 1)
    }
    if (Array.isArray(node.allOf)) {
      for (const b of node.allOf) { const r = getDeepDefault(b, root, stack, depth + 1); if (r.found) return r }
    }
    return { found: false }
  }

  function applyDefaultsFor(root, node, data, refStack, depth) {
    if (depth > 64) fail('补默认值时 Schema 嵌套或引用超过 64 层')
    if (node === true) return clone(data)
    if (node === false) fail('Schema 为 false，无法为对应位置补默认值')
    if (!isObj(node)) fail('补默认值时遇到非法 Schema 节点')
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      if (refStack.includes(ref)) fail('补默认值时遇到循环引用：' + refStack.concat(ref).join(' → '))
      const extra = Object.keys(node).filter(k => k !== '$ref' && k !== '$defs' && k !== 'definitions' && !ANNOTATION_KEYS.has(k))
      if (extra.length) fail('暂不支持带同级约束关键字的 $ref 自动补默认值：' + trunc(ref, 60))
      return applyDefaultsFor(root, resolveRef(root, ref), data, refStack.concat(ref), depth + 1)
    }
    let s = node
    if (Array.isArray(s.allOf)) {
      s = flattenAllOfSchema(s, root)
      if (typeof s === 'boolean' || !isObj(s)) return applyDefaultsFor(root, s, data, refStack, depth + 1)
    }
    if (Array.isArray(s.anyOf) || Array.isArray(s.oneOf)) return clone(data)
    if (isObj(s.properties) && isObj(data)) {
      const out = clone(data), req = Array.isArray(s.required) ? s.required : []
      for (const [k, ps] of Object.entries(s.properties)) {
        if (own(data, k)) put(out, k, applyDefaultsFor(root, ps, data[k], [], depth + 1))
        else {
          if (ps === false) { if (req.includes(k)) fail('必填字段 "' + k + '" 的 Schema 为 false，无法补默认值'); continue }
          const d = getDeepDefault(ps, root, [], 0)
          if (d.found) put(out, k, clone(d.value))
          else if (req.includes(k)) fail('必填字段 "' + k + '" 缺失且没有 default，无法自动补全')
        }
      }
      return out
    }
    if (Array.isArray(data)) {
      const prefix = Array.isArray(s.prefixItems) ? s.prefixItems : []
      return data.map((item, idx) => {
        let sub
        if (idx < prefix.length) sub = prefix[idx]
        else if (own(s, 'items')) sub = s.items
        else sub = true
        if (sub === false) fail('数组第 ' + (idx + 1) + ' 个元素是 Schema 不允许的额外项')
        if (sub === true) return clone(item)
        return applyDefaultsFor(root, sub, item, [], depth + 1)
      })
    }
    return clone(data)
  }

  add('schema-apply-defaults', 'dev', '按 Schema 补默认值',
    '上半部分粘贴根为对象的 Schema，单独一行 --- 后粘贴 JSON 数据。递归为缺失的对象属性填入属性 Schema 的 default（沿本地 $ref 与 allOf 分支查找最近一层 default），已有值不覆盖，数组元素按 items/prefixItems 递归处理。必填字段缺失且无 default 时报中文错误；anyOf/oneOf 节点保守跳过补全；带同级校验关键字的 $ref 不支持；补全后会用本工具的校验子集再校验一遍，仍不符合时报第一条中文错误；不改变输入，不执行 Schema',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["name", "role", "address"],
  "properties": {
    "name": {"type": "string"},
    "role": {"type": "string", "default": "member"},
    "age": {"type": "integer", "minimum": 0, "default": 18},
    "address": {"$ref": "#/$defs/Address"},
    "tags": {"type": "array", "items": {"type": "object", "properties": {"label": {"type": "string"}, "color": {"type": "string", "default": "gray"}}}}
  },
  "$defs": {
    "Address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string", "default": "杭州"}, "zip": {"type": "string"}}}
  }
}
---
{"name": "小陈", "address": {}, "tags": [{"label": "常用"}]}`, {
    '处理': s => {
      const [schemaSrc, dataSrc] = splitDocs(s, 'Schema 与 JSON 数据')
      const root = parseRootObject(schemaSrc, 'Schema')
      const data = parseJsonValue(dataSrc, '数据')
      const out = applyDefaultsFor(root, root, data, [], 0)
      const errs = []
      validateNode(root, root, out, [], errs, 0, [])
      if (errs.length) fail('补全后的数据仍不符合 Schema：' + errs[0].path + '：' + errs[0].message)
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 35. Schema 字段可空化 ================= */
  add('schema-nullable', 'dev', 'Schema 字段可空化',
    '首行填写要允许 null 的顶层字段名（逗号或换行分隔），或只写 * 表示全部顶层字段；单独一行 --- 后粘贴根为 object 的 Schema。字段必须在 properties 中。已是可空（type 含 null、enum 含 null 或 const 为 null）的字段不改；只有 type 且无 enum/const/$ref/anyOf/oneOf/allOf 的字段把 null 并入 type（字符串变数组，已有数组则追加）；其余（布尔 Schema、enum/const、$ref、组合子、not、无 type）用 anyOf:[原定义,{type:"null"}] 包裹。只处理顶层字段，不改 required，不处理嵌套字段',
    `name, email, status, address
---
{
  "type": "object",
  "required": ["name", "email"],
  "properties": {
    "name": {"type": "string", "minLength": 2, "description": "姓名"},
    "email": {"type": ["string", "null"], "format": "email"},
    "status": {"type": "string", "enum": ["active", "disabled"], "default": "active"},
    "address": {"$ref": "#/$defs/Address"},
    "age": {"type": "integer", "minimum": 0}
  },
  "$defs": {"Address": {"type": "object", "properties": {"city": {"type": "string"}}}}
}`, {
    '处理': s => {
      const [cfg, root] = cfgAndRoot(s, '可空字段')
      rootWithProperties(root)
      const all = cfg === '*'
      const names = all ? Object.keys(root.properties) : parseNameListConfig(cfg, '可空字段')
      if (!all) for (const n of names) if (!own(root.properties, n)) fail('字段不在根 properties 中：' + n)
      const out = clone(root)
      const allowsNull = ps => {
        if (ps === true) return true
        if (!isObj(ps)) return false
        const typeOk = ps.type === undefined || ps.type === 'null' || (Array.isArray(ps.type) && ps.type.includes('null'))
        if (!typeOk) return false
        if (Array.isArray(ps.enum) && !ps.enum.includes(null)) return false
        if (own(ps, 'const') && ps.const !== null) return false
        if (ps.$ref !== undefined || ps.anyOf || ps.oneOf || ps.allOf || ps.not !== undefined) return false
        return true
      }
      for (const n of names) {
        const ps = out.properties[n]
        if (allowsNull(ps) || ps === false) {
          if (ps === false) out.properties[n] = { anyOf: [false, { type: 'null' }] }
          continue
        }
        if (isObj(ps) && ps.type !== undefined && !own(ps, 'enum') && !own(ps, 'const') && !ps.anyOf && !ps.oneOf && !ps.allOf && !ps.$ref && ps.not === undefined) {
          const arr = Array.isArray(ps.type) ? ps.type.slice() : [ps.type]
          if (!arr.includes('null')) arr.push('null')
          ps.type = arr.length === 1 ? arr[0] : arr
        } else out.properties[n] = { anyOf: [clone(ps), { type: 'null' }] }
      }
      assertSchema(out, '可空化结果')
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 36. anyOf/oneOf 折叠 ================= */
  const COLLAPSE_EXTRA = new Set(['title', 'description', 'default', 'examples', '$comment', '$schema', '$id', 'deprecated', 'readOnly', 'writeOnly'])
  function simpleLiteralBranch(b) {
    if (!isObj(b) || !(own(b, 'const') || Array.isArray(b.enum))) return null
    const allowed = new Set(['const', 'enum', 'type', 'title', 'description', '$comment'])
    if (Object.keys(b).some(k => !allowed.has(k))) return null
    if (own(b, 'const') && Array.isArray(b.enum)) return null
    const vals = Array.isArray(b.enum) ? b.enum.slice() : [b.const]
    if (b.type !== undefined && vals.some(v => !typeAllowsValue(b.type, v))) return null
    return { kind: 'literal', values: vals }
  }
  function simpleTypeBranch(b) {
    if (!isObj(b) || b.type === undefined) return null
    const allowed = new Set(['type', 'title', 'description', '$comment'])
    if (Object.keys(b).some(k => !allowed.has(k))) return null
    const allowedActual = allowedActualTypes(b.type)
    if (!allowedActual.size) return null
    return { kind: 'type', types: allowedActual }
  }

  add('schema-anyof-collapse', 'dev', 'anyOf/oneOf 折叠',
    '递归处理 Schema 中仅由组合子与注释类关键字（title/description/default/examples/$comment/$schema/$id/deprecated/readOnly/writeOnly）构成的 anyOf/oneOf 节点：所有分支都是纯字面量（const/enum，可带匹配的 type 与注释）时折叠为单个 const 或去重后的 enum（anyOf 去重；oneOf 发现跨分支重复字面量则不折叠）；所有分支都是纯 type 分支时折叠为 type 联合（anyOf 合并类型；oneOf 仅当分支类型两两不相交时折叠，integer 与 number 视为重叠）。混合字面量与类型分支、带其它关键字（如 minimum、pattern）的节点保持原样，不做近似转换',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "status": {"anyOf": [{"const": "active"}, {"const": "disabled"}, {"const": "pending"}]},
    "level": {"oneOf": [{"const": 1}, {"const": 2}, {"const": 3}]},
    "code": {"anyOf": [{"type": "string"}, {"type": "integer"}, {"type": "null"}]},
    "mixed": {"anyOf": [{"const": "auto"}, {"type": "integer"}]},
    "overlap": {"oneOf": [{"type": "integer"}, {"type": "number"}]},
    "withTitle": {"title": "保留我", "description": "说明", "oneOf": [{"type": "boolean"}, {"type": "string"}]},
    "nested": {"type": "array", "items": {"anyOf": [{"enum": ["new", "vip"]}, {"enum": ["vip", "blocked"]}]}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return JSON.stringify(mapSchemaDeep(root, node => {
        if (!isObj(node)) return node
        const key = Array.isArray(node.anyOf) ? 'anyOf' : Array.isArray(node.oneOf) ? 'oneOf' : null
        if (!key) return node
        if (Object.keys(node).some(k => k !== key && !COLLAPSE_EXTRA.has(k))) return node
        const branches = node[key]
        const lits = branches.map(simpleLiteralBranch)
        if (lits.every(x => x !== null)) {
          const vals = []
          for (const l of lits) for (const v of l.values) {
            const k = stableJson(v)
            if (key === 'oneOf' && vals.some(x => stableJson(x) === k)) return node
            if (!vals.some(x => stableJson(x) === k)) vals.push(v)
          }
          if (!vals.length) return node
          const out = {}
          if (vals.length === 1) out.const = vals[0]; else out.enum = vals
          for (const [k, v] of Object.entries(node)) if (k !== key) put(out, k, clone(v))
          return out
        }
        const typs = branches.map(simpleTypeBranch)
        if (typs.every(x => x !== null)) {
          if (key === 'oneOf') {
            for (let i = 0; i < typs.length; i++) for (let j = i + 1; j < typs.length; j++) {
              if ([...typs[i].types].some(t => typs[j].types.has(t))) return node
            }
          }
          const union = new Set()
          for (const t of typs) for (const x of t.types) union.add(x)
          if (!union.size) return node
          const out = { type: actualSetToTypeKeyword(union) }
          for (const [k, v] of Object.entries(node)) if (k !== key) put(out, k, clone(v))
          return out
        }
        return node
      }), null, 2)
    }
  })

  /* ================= 37. allOf 合并 ================= */
  add('schema-allof-flatten', 'dev', 'allOf 合并',
    '递归把 Schema 中的 allOf 按“同时满足”的交集语义合并为一个 Schema（嵌套在 properties/items/$defs 等处的 allOf 也会处理）。支持合并：properties/patternProperties/$defs/definitions、required 并集、type 交集、enum 交集、const 相等校验、数值/长度/数量上下界取更严者、uniqueItems 取或、items/additionalProperties/prefixItems 递归合并；allOf 分支顶层的本地 $ref 会解析后参与合并（检测循环）。pattern/format/multipleOf/not/contains/组合子等无法无损合并的冲突会报中文错误；注解（title/description/default/examples 等）只保留第一份；普通字段上的非合并 $ref 保持原样',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "allOf": [
    {
      "type": "object",
      "required": ["id", "name"],
      "properties": {
        "id": {"type": "integer", "minimum": 1},
        "name": {"type": "string", "minLength": 1},
        "meta": {"type": "object", "properties": {"source": {"type": "string"}}}
      }
    },
    {
      "type": "object",
      "required": ["name", "email"],
      "properties": {
        "name": {"type": "string", "maxLength": 50},
        "email": {"type": "string", "format": "email"},
        "meta": {"type": "object", "required": ["source"], "properties": {"source": {"type": "string", "minLength": 2}, "tag": {"type": "string"}}}
      }
    }
  ],
  "$defs": {"Id": {"type": "integer", "minimum": 100}}
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      const out = flattenAllOfSchema(root, root)
      assertSchema(out, '合并结果')
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 38. 紧凑类型签名 ================= */
  function shapeRefShort(ref) {
    if (ref === '#') return 'Root'
    const seg = ref.split('/').pop() || ''
    return unescapePtr(seg) || 'Ref'
  }
  function shapeLiteral(v) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v)
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
    return null
  }
  function shapeType(node, root, stack, depth) {
    if (depth > 64) fail('紧凑类型签名展开超过 64 层（可能存在过深嵌套或循环引用）')
    if (node === true) return 'any'
    if (node === false) return 'never'
    if (!isObj(node)) fail('紧凑类型签名遇到非法 Schema 节点')
    if (own(node, 'const')) { const l = shapeLiteral(node.const); if (l !== null) return l }
    if (Array.isArray(node.enum)) {
      const lits = node.enum.map(shapeLiteral)
      if (lits.every(x => x !== null)) return [...new Set(lits)].join('|')
    }
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      if (stack.includes(ref)) return '↻' + shapeRefShort(ref)
      return shapeType(resolveRef(root, ref), root, stack.concat(ref), depth + 1)
    }
    if (Array.isArray(node.anyOf) && node.anyOf.length) return [...new Set(node.anyOf.map(x => shapeType(x, root, stack, depth + 1)))].join('|')
    if (Array.isArray(node.oneOf) && node.oneOf.length) return [...new Set(node.oneOf.map(x => shapeType(x, root, stack, depth + 1)))].join('|')
    if (Array.isArray(node.allOf)) {
      const flat = flattenAllOfSchema(node, root)
      return shapeType(flat, root, stack, depth + 1)
    }
    const one = t => {
      if (t === 'null') return 'null'
      if (t === 'boolean') return 'boolean'
      if (t === 'integer') return 'integer'
      if (t === 'number') return 'number'
      if (t === 'string') return 'string'
      if (t === 'object') {
        const props = isObj(node.properties) ? node.properties : {}, req = Array.isArray(node.required) ? node.required : []
        const keys = Object.keys(props)
        if (!keys.length) return node.additionalProperties === false ? '{}' : '{...}'
        return '{' + keys.map(k => {
          const pn = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k)
          return pn + (req.includes(k) ? '' : '?') + ': ' + shapeType(props[k], root, stack, depth + 1)
        }).join(', ') + '}'
      }
      if (t === 'array') {
        if (Array.isArray(node.prefixItems)) {
          const elems = node.prefixItems.map(x => shapeType(x, root, stack, depth + 1))
          if (!own(node, 'items') || node.items === true) elems.push('...any[]')
          else if (isObj(node.items)) elems.push('...' + shapeType(node.items, root, stack, depth + 1) + '[]')
          return '[' + elems.join(', ') + ']'
        }
        if (!own(node, 'items') || node.items === true) return 'any[]'
        if (node.items === false) return '[]'
        const inner = shapeType(node.items, root, stack, depth + 1)
        return (inner.includes('|') || inner.includes('&') ? '(' + inner + ')' : inner) + '[]'
      }
      return 'any'
    }
    if (node.type !== undefined) {
      const arr = Array.isArray(node.type) ? node.type : [node.type]
      return [...new Set(arr.map(one))].join('|')
    }
    if (node.properties !== undefined || node.additionalProperties !== undefined || node.patternProperties !== undefined || node.required !== undefined || node.minProperties !== undefined || node.maxProperties !== undefined) return one('object')
    if (node.items !== undefined || node.prefixItems !== undefined || node.minItems !== undefined || node.maxItems !== undefined) return one('array')
    return 'any'
  }

  add('schema-shape', 'dev', '紧凑类型签名',
    '把 Schema 转为单行紧凑类型签名（不是 TypeScript，也不可执行）：对象 {字段: 类型}，可选字段带 ?，联合用 |，数组用 T[] 或固定元组 [A, B]，枚举/常量用双引号字面量；$ref 内联展开，循环引用处显示 ↻定义名；anyOf/oneOf 仅作联合展示（不与同级关键字求交）；allOf 先尝试无损合并；空对象 additionalProperties=false 写 {}，否则写 {...}。不表达数值/长度范围、pattern、format、default 与依赖约束；$ref 的兄弟关键字忽略；additionalProperties 的 Schema 不展开；字段名含逗号/括号时可能有歧义；嵌套展开超过 64 层报错',
    `{
  "title": "用户",
  "type": "object",
  "required": ["id", "name", "tags", "address"],
  "properties": {
    "id": {"type": "integer", "minimum": 1},
    "name": {"type": "string", "minLength": 2},
    "email": {"type": ["string", "null"]},
    "role": {"enum": ["member", "admin"]},
    "tags": {"type": "array", "items": {"type": "string"}},
    "coords": {"type": "array", "prefixItems": [{"type": "number"}, {"type": "number"}], "items": false},
    "address": {"$ref": "#/$defs/Address"},
    "meta": {"type": "object"}
  },
  "$defs": {
    "Address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      return shapeType(root, root, [], 0)
    }
  })

  /* ================= 39. 嵌套定义提取到 $defs ================= */
  function isExtractableSchema(ps) {
    if (!isObj(ps) || own(ps, '$ref')) return false
    if (isObj(ps.properties) && Object.keys(ps.properties).length > 0) return true
    if (isObj(ps.items) && (isObj(ps.items.properties) || ps.items.$ref || Array.isArray(ps.items.allOf) || Array.isArray(ps.items.oneOf) || Array.isArray(ps.items.anyOf))) return true
    if (Array.isArray(ps.prefixItems) && ps.prefixItems.some(x => isObj(x))) return true
    if (Array.isArray(ps.allOf) || Array.isArray(ps.anyOf) || Array.isArray(ps.oneOf)) return true
    return false
  }

  add('schema-extract-defs', 'dev', '嵌套定义提取到 $defs',
    '把根 properties 中直接定义的复杂字段 Schema 提取到根 $defs，并把原属性替换为 {"$ref":"#/$defs/名称"}。复杂定义指：含非空 properties 的对象、元素为对象/引用/组合子的数组、含对象元素的 prefixItems，或带 allOf/anyOf/oneOf 的字段；数组基础类型等简单结构保持内联。定义名优先用字段名，与已有 $defs 冲突时追加 _2、_3…；已是对齐 $ref 的字段不重复提取；不递归拆分提取出的定义内部，不对相同结构去重，也不删除未使用的 $defs；没有可提取字段时原样返回',
    `{
  "title": "订单",
  "type": "object",
  "required": ["id", "address", "items"],
  "properties": {
    "id": {"type": "integer"},
    "address": {"type": "object", "required": ["city"], "properties": {"city": {"type": "string"}, "zip": {"type": "string"}}},
    "items": {"type": "array", "items": {"type": "object", "required": ["sku"], "properties": {"sku": {"type": "string"}, "qty": {"type": "integer", "minimum": 1}}}},
    "tags": {"type": "array", "items": {"type": "string"}},
    "status": {"anyOf": [{"const": "open"}, {"const": "closed"}]},
    "buyer": {"$ref": "#/$defs/Buyer"}
  },
  "$defs": {
    "Buyer": {"type": "object", "properties": {"name": {"type": "string"}}},
    "items": {"type": "string", "description": "已有的同名定义"}
  }
}`, {
    '处理': s => {
      const root = parseJsonValue(s, 'Schema')
      assertSchema(root, 'Schema')
      rootWithProperties(root)
      const defs = isObj(root.$defs) ? clone(root.$defs) : {}
      const usedNames = new Set(Object.keys(defs))
      const out = clone(root), props = {}
      let extracted = 0
      for (const [name, ps] of Object.entries(root.properties)) {
        if (!isExtractableSchema(ps)) { put(props, name, clone(ps)); continue }
        let defName = name || 'Def', k = 2
        while (usedNames.has(defName)) defName = name + '_' + (k++)
        usedNames.add(defName); put(defs, defName, clone(ps))
        put(props, name, { $ref: '#/$defs/' + escapePtr(defName) }); extracted++
      }
      out.properties = props
      if (Object.keys(defs).length) out.$defs = defs
      assertSchema(out, '提取结果')
      return JSON.stringify(out, null, 2)
    }
  })

  /* ================= 40. HTML 数据结构文档 ================= */
  add('schema-html-doc', 'dev', 'HTML 数据结构文档',
    '把 Schema 渲染为一份可直接保存打开的自包含静态 HTML 文档：内联样式、无脚本、无外链、无图片与网络请求；包含标题、说明、根类型/必填字段/条目数概览与字段表（路径/类型/必填/约束/说明）。要求根为对象形式 Schema（不支持布尔根）。只生成 HTML 文本，不执行 Schema；所有来自 Schema 的文本都会做 HTML 转义；展开规则同 schema-paths（anyOf/oneOf 取首个分支，递归 $ref 标循环引用，patternProperties 不展开，最多 500 条）；不含交互搜索或折叠功能',
    `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "商品数据结构",
  "description": "商品档案与库存的最小数据说明",
  "type": "object",
  "required": ["sku", "name", "price"],
  "properties": {
    "sku": {"type": "string", "pattern": "^[A-Z0-9-]+$", "description": "商品编码"},
    "name": {"type": "string", "minLength": 1, "maxLength": 80, "description": "商品名称"},
    "price": {"type": "number", "minimum": 0, "description": "售价（元）"},
    "stock": {"type": "object", "required": ["qty"], "properties": {"qty": {"type": "integer", "minimum": 0}, "warehouse": {"type": "string"}}},
    "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 10}
  }
}`, {
    '处理': s => {
      const root = parseRootObject(s, 'Schema')
      const doc = collectDocEntries(root)
      const title = doc.title || '数据 Schema 文档'
      const rows = docRows(doc)
      const rootReq = Array.isArray(root.required) ? root.required : []
      const out = []
      out.push('<!doctype html>', '<html lang="zh-CN">', '<head>', '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">')
      out.push('<title>' + htmlEsc(title) + '</title>')
      out.push('<style>')
      out.push('body{margin:0;background:#f6f7fb;color:#1f2937;font:15px/1.65 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}')
      out.push('main{max-width:1080px;margin:32px auto;padding:28px 32px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;box-shadow:0 6px 24px rgba(15,23,42,.06)}')
      out.push('h1{margin:0 0 8px;font-size:26px;line-height:1.3}p.desc{margin:0 0 18px;color:#4b5563}.meta{display:flex;flex-wrap:wrap;gap:8px 18px;margin:0 0 20px;padding:12px 16px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;list-style:none}')
      out.push('table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:9px 10px;border:1px solid #e5e7eb;text-align:left;vertical-align:top}th{background:#f1f5f9;white-space:nowrap}td.path{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:#0f766e}td.type{white-space:nowrap;color:#1d4ed8}td.req{white-space:nowrap}.yes{color:#b91c1c;font-weight:600}.foot{margin-top:14px;color:#6b7280;font-size:13px}')
      out.push('</style>', '</head>', '<body>', '<main>')
      out.push('<h1>' + htmlEsc(title) + '</h1>')
      if (doc.description) out.push('<p class="desc">' + htmlEsc(doc.description) + '</p>')
      out.push('<ul class="meta">')
      out.push('<li><strong>根类型：</strong>' + htmlEsc(doc.entries[0] ? doc.entries[0].type : 'any') + '</li>')
      out.push('<li><strong>必填字段：</strong>' + htmlEsc(rootReq.length ? rootReq.join('、') : '无') + '</li>')
      out.push('<li><strong>条目数：</strong>' + doc.entries.length + '</li>', '</ul>')
      out.push('<table>', '<thead><tr><th>路径</th><th>类型</th><th>必填</th><th>约束</th><th>说明</th></tr></thead>', '<tbody>')
      for (const e of rows) {
        const req = e.required === '根' ? '—' : e.required
        const desc = [e.description, e.note].filter(Boolean).join('；') || '—'
        out.push('<tr><td class="path">' + htmlEsc(e.path) + '</td><td class="type">' + htmlEsc(e.type) + '</td><td class="req' + (req === '是' ? ' yes' : '') + '">' + htmlEsc(req) + '</td><td>' + htmlEsc(e.docConstraints || '—') + '</td><td>' + htmlEsc(desc) + '</td></tr>')
      }
      out.push('</tbody>', '</table>')
      out.push('<p class="foot">本文档由 JSON Schema 离线生成，仅描述数据结构，不含可执行脚本与外部资源。</p>')
      out.push('</main>', '</body>', '</html>')
      return out.join('\n')
    }
  })

  /* ---------- Node 自测（node schema.js） ---------- */
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    let passed = 0, failed = 0
    const ok = (name, cond) => { if (cond) passed++; else { failed++; console.error('失败：' + name) } }
    const run = (id, input) => {
      const t = local[id]
      if (!t) throw Error('未注册工具：' + id)
      return t.actions['处理'](input)
    }
    const match = (id, input, re) => {
      try { const got = run(id, input); ok(id + ' 输出未匹配 ' + re + '：' + String(got).slice(0, 140), re.test(got)) }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false) }
    }
    const noMatch = (id, input, re) => {
      try { const got = run(id, input); ok(id + ' 输出不应匹配 ' + re + '：' + String(got).slice(0, 140), !re.test(got)) }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false) }
    }
    const eq = (id, input, want) => {
      try { const got = run(id, input); ok(id + ' 输出不符：' + JSON.stringify(got).slice(0, 160), got === want) }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false) }
    }
    const bad = (id, input, re) => {
      try { run(id, input); ok(id + ' 应抛错但未抛错', false) }
      catch (e) { ok(id + ' 错误信息不符：' + e.message, e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!re || re.test(e.message))) }
    }
    const parseOut = (id, input) => { try { return JSON.parse(run(id, input)) } catch (e) { ok(id + ' 输出不是 JSON：' + e.message, false); return null } }

    const ids = Object.keys(local)
    const wantIds = ['infer', 'infer-records', 'from-csv', 'example', 'validate', 'lint', 'diff', 'merge', 'intersect', 'pick', 'omit', 'rename', 'require', 'optional', 'required-list', 'paths', 'catalog-csv', 'doc-markdown', 'doc-tree', 'doc-mermaid', 'doc-from-json', 'enum-doc', 'constraints', 'boundary-cases', 'tighten', 'strip', 'normalize', 'resolve-refs', 'ref-report', 'to-ts', 'to-graphql', 'to-openapi', 'to-draft07', 'apply-defaults', 'nullable', 'anyof-collapse', 'allof-flatten', 'shape', 'extract-defs', 'html-doc']
    ok('应注册 40 个工具', ids.length === 40)
    ok('工具 id 集合正确且唯一', wantIds.every(x => ids.includes('schema-' + x)) && new Set(ids).size === 40)
    ok('全部为 dev 分类', ids.every(id => local[id].cat === 'dev'))
    ok('名称唯一且非空', new Set(ids.map(id => local[id].name)).size === 40 && ids.every(id => local[id].name.trim()))
    ok('说明含边界/限制表述', ids.every(id => local[id].desc.length > 30 && /不|仅|只|报错|最多|忽略|并非/.test(local[id].desc)))
    for (const id of ids) {
      try {
        const r = run(id, local[id].sample)
        ok(id + ' 示例输出应为非空字符串', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r))
      } catch (e) { ok(id + ' 示例抛错：' + e.message, false) }
    }

    /* 1–3 推断 */
    const inf = parseOut('schema-infer', local['schema-infer'].sample)
    ok('单示例推断根为 object 且必填全部键', inf && inf.type === 'object' && inf.required.join(',') === 'id,name,vip,balance,tags,address' && inf.$schema === DRAFT)
    ok('单示例推断整数/小数/null 字段', inf && inf.properties.id.type === 'integer' && inf.properties.balance.type === 'number' && inf.properties.address.properties.zip.type === 'null')
    match('schema-infer', '[1, 2.5, "x", null, true]', /"type": \[\s*"null",\s*"boolean",\s*"number",\s*"string"\s*\]/)
    match('schema-infer', '[]', /"type": "array"/)
    bad('schema-infer', '{bad', /不是有效 JSON/)

    const rec = parseOut('schema-infer-records', local['schema-infer-records'].sample)
    ok('多记录推断 required 取交集', rec && rec.required.join(',') === 'id,name,score,profile')
    ok('多记录推断混合类型用 type 数组', rec && rec.properties.score.type.join(',') === 'null,number' && rec.properties.profile.properties.city.type === 'string' && rec.properties.profile.required.join(',') === 'city')
    ok('多记录嵌套数组 item 合并', rec && rec.properties.tags.items.type === 'string')
    bad('schema-infer-records', '[{"a":1}]', /至少需要 2 条/)
    bad('schema-infer-records', '[{"a":1},2]', /第 2 条记录不是 JSON 对象/)

    const csv = parseOut('schema-from-csv', local['schema-from-csv'].sample)
    ok('CSV 推断类型与必填', csv && csv.properties.id.type === 'integer' && csv.properties.score.type === 'number' && csv.properties.active.type === 'boolean' && csv.properties.joined.type === 'string' && csv.properties.note.type === 'string' && csv.required.join(',') === 'id,name,active,joined' && !csv.required.includes('score'))
    const csv2 = parseOut('schema-from-csv', 'code,empty,flag,ratio\n001,,Y,1e3\n002,,,\n')
    ok('CSV 前导零→string、全空→{}、混合→string', csv2 && csv2.properties.code.type === 'string' && Object.keys(csv2.properties.empty).length === 0 && csv2.properties.flag.type === 'string' && csv2.properties.ratio.type === 'number' && !csv2.required.includes('empty'))
    match('schema-from-csv', 'id,allEmpty\n1,\n2,', /"allEmpty": \{\}/)
    bad('schema-from-csv', 'a,b\n1', /列/)
    bad('schema-from-csv', 'a,a\n1,2', /重复/)

    /* 4 示例 */
    const ex = parseOut('schema-example', local['schema-example'].sample)
    ok('示例字段完整', ex && ex.id === 1 && ex.name === '示例' && ex.email === 'user@example.com' && ex.age === 18 && ex.role === 'member' && Array.isArray(ex.tags) && ex.tags.length === 2 && ex.vip === true && ex.address.city === '示例' && ex.address.zip === '310000')
    const ex2 = parseOut('schema-example', '{"type":"object","required":["n"],"properties":{"n":{"anyOf":[{"type":"integer","minimum":5},{"type":"string"}]},"x":{"type":"number","exclusiveMinimum":0,"exclusiveMaximum":0.5},"y":{"default":"[自定义]"}}}')
    ok('示例 anyOf 首分支与数值区间内取值', ex2 && ex2.n === 5 && ex2.x > 0 && ex2.x < 0.5 && ex2.y === '[自定义]')
    match('schema-example', '{"type":"object","required":["a"],"properties":{"a":{"type":"array","minItems":3,"items":{"type":"boolean"}}}}', /"a": \[\s*true,\s*true,\s*true\s*\]/)
    bad('schema-example', '{"type":"integer","minimum":5,"maximum":3}', /数值约束冲突/)
    bad('schema-example', '{"type":"string","pattern":"^[A-Z]{3}$"}', /无法自动合成/)
    bad('schema-example', '{"type":"object","required":["a"],"properties":{"a":{"$ref":"#"}}}', /循环引用/)
    match('schema-example', '{"type":"object","properties":{"a":{"type":"string"},"self":{"$ref":"#"}}}', /"a": "示例"/)
    noMatch('schema-example', '{"type":"object","properties":{"self":{"$ref":"#"}}}', /"self"/)
    eq('schema-example', '{"type":"number","multipleOf":0.3}', '0')
    bad('schema-example', '{"type":"number","exclusiveMinimum":0,"maximum":0.0001,"multipleOf":1}', /multipleOf/)

    /* 5 校验 */
    eq('schema-validate', local['schema-validate'].sample, '校验通过：数据符合 Schema。')
    match('schema-validate', '{"type":"object","required":["a","b"],"additionalProperties":false,"properties":{"a":{"type":"integer","minimum":2},"b":{"type":"string","minLength":2}}}\n---\n{"a":1,"b":"x","c":true}', /校验未通过（3 项）[\s\S]*\$\.a：不能小于 minimum 2（实际 1）[\s\S]*\$\.b：字符串长度至少为 2，实际为 1[\s\S]*\$\.c：不允许出现额外字段 "c"（additionalProperties 为 false）/)
    match('schema-validate', '{"type":"array","items":{"type":"integer"},"uniqueItems":true,"minItems":2}\n---\n[1,1]', /数组元素必须唯一/)
    match('schema-validate', '{"oneOf":[{"type":"integer"},{"type":"number"}]}\n---\n3', /恰好满足 1 个分支，实际满足 2 个/)
    match('schema-validate', '{"not":{"const":1}}\n---\n1', /不得满足 not/)
    match('schema-validate', '{"type":"string","format":"email"}\n---\n"not-an-email"', /不是有效的 email 格式/)
    match('schema-validate', '{"$schema":"https://json-schema.org/draft/2020-12/schema","$defs":{"Positive":{"type":"integer","exclusiveMinimum":0}},"type":"object","properties":{"n":{"$ref":"#/$defs/Positive"}}}\n---\n{"n":0}', /必须大于 exclusiveMinimum 0/)
    match('schema-validate', '{"type":"object","patternProperties":{"^x-":{"type":"integer"}},"additionalProperties":false}\n---\n{"x-a":"no","y":1}', /\$\["x-a"\]：类型应为 integer[\s\S]*不允许出现额外字段 "y"/)
    match('schema-validate', '{"type":"array","prefixItems":[{"type":"string"}],"items":{"type":"integer"}}\n---\n["a","b"]', /\$\[1\]：类型应为 integer/)
    bad('schema-validate', '{"type":"strin"}\n---\n1', /不支持的类型/)
    bad('schema-validate', '{"type":"object"}\n---\n{bad', /不是有效 JSON/)
    bad('schema-validate', '{"$ref":"#/$defs/Nope"}\n---\n1', /无法解析引用/)
    bad('schema-validate', '{"type":"string"}\nnot json', /---/)

    /* 6 检查 */
    const lint = run('schema-lint', local['schema-lint'].sample)
    ok('lint 报 default 不符与冲突', /default 值不符合所在 Schema/.test(lint) && /数值上下界没有可用值/.test(lint) && /约束冲突/.test(lint))
    ok('lint 报引用与重复', /无法解析的本地 \$ref|无法解析：/.test(lint) && /required 含重复/.test(lint) && /未使用的定义/.test(lint) && /schema-validate 未实现/.test(lint) && /integer 已被 number 包含/.test(lint))
    eq('schema-lint', '{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","required":["id"],"properties":{"id":{"type":"integer"}},"additionalProperties":false}', '检查通过：未发现明显问题（共检查 2 个 Schema 节点）。')
    bad('schema-lint', '{"type":"nope"}', /不支持的类型/)

    /* 7 差异 */
    const diff = run('schema-diff', local['schema-diff'].sample)
    ok('diff 新增/删除/变更', /新增字段（1）[\s\S]*\+ email：string（必填）/.test(diff) && /删除字段（1）[\s\S]*- phone：string（可选）/.test(diff) && /~ age：integer → number/.test(diff) && /~ additionalProperties：false → true/.test(diff))
    ok('diff 必填与嵌套细节', /address\.zip 移除子字段（原类型 string）/.test(diff) && /address\.district 新增子字段：string（可选）/.test(diff) && /name maxLength：（缺失） → 50/.test(diff))
    eq('schema-diff', '{"type":"object","properties":{"a":{"type":"string"}}}\n---\n{"type":"object","description":"改了说明","properties":{"a":{"type":"string"}}}', '两份 Schema 在支持的比较范围内一致（忽略 title/description 等说明性注解）。')
    bad('schema-diff', '{"type":"string"}\n---\n{"type":"string"}', /仅支持根类型为 object/)

    /* 8/9 合并与交集 */
    const merged = parseOut('schema-merge', local['schema-merge'].sample)
    ok('merge 字段并集与 required 并集', merged && merged.required.join(',') === 'id,name,email' && Object.keys(merged.properties).join(',') === 'id,name,email,phone,address')
    ok('merge 冲突字段 anyOf 保留两定义', merged && merged.properties.id.anyOf && merged.properties.id.anyOf.length === 2 && merged.properties.name.type === 'string' && merged.properties.name.minLength === 1 && merged.properties.email.anyOf && merged.properties.email.anyOf.length === 2)
    ok('merge 保留第一份根关键字与 defs', merged && merged.title === '用户（基础版）' && merged.additionalProperties === undefined && merged.$defs.Address.type === 'object')
    const inter = parseOut('schema-intersect', local['schema-intersect'].sample)
    ok('intersect 仅公共字段', inter && Object.keys(inter.properties).join(',') === 'id,email' && inter.required.join(',') === 'id,email' && inter.properties.email.format === 'email' && inter.properties.id.allOf.length === 2)
    const emptyInter = parseOut('schema-intersect', '{"type":"object","properties":{"a":{"type":"string"}}}\n---\n{"type":"object","properties":{"b":{"type":"string"}}}')
    ok('intersect 空交集', emptyInter && Object.keys(emptyInter.properties).length === 0 && emptyInter.required === undefined)
    bad('schema-merge', '{"properties":{"x":{"type":"string"}},"$defs":{"A":{"type":"string"}}}\n---\n{"properties":{"x":{"type":"number"}},"$defs":{"A":{"type":"integer"}}}', /定义冲突/)
    bad('schema-merge', '{"type":"object"}\n---\n{"type":"string"}', /根类型须为 object/)

    /* 10–14 字段选择/改名/必填 */
    const pick = parseOut('schema-pick', local['schema-pick'].sample)
    ok('pick 只保留指定字段并收窄 required', pick && Object.keys(pick.properties).join(',') === 'name,email,address' && pick.required.join(',') === 'name,email' && pick.$defs.Address)
    const pickNoReq = parseOut('schema-pick', 'id\n---\n{"type":"object","required":["name"],"properties":{"id":{"type":"integer"},"name":{"type":"string"}}}')
    ok('pick 无必填时删除 required', pickNoReq && !('required' in pickNoReq))
    bad('schema-pick', 'nope\n---\n{"type":"object","properties":{"a":{"type":"integer"}}}', /不在根 properties/)
    const omit = parseOut('schema-omit', local['schema-omit'].sample)
    ok('omit 删除字段并同步 required', omit && Object.keys(omit.properties).join(',') === 'id,name,email' && omit.required.join(',') === 'id,name')
    bad('schema-omit', 'a,b\n---\n{"properties":{"a":{},"b":{}}}', /不能移除全部字段/)
    bad('schema-omit', 'z\n---\n{"properties":{"a":{}}}', /不在根 properties/)
    const ren = parseOut('schema-rename', local['schema-rename'].sample)
    ok('rename 顶层改名与 required 同步', ren && Object.keys(ren.properties).join(',') === 'id,full_name,email,age' && ren.required.join(',') === 'id,full_name,email')
    const renSwap = parseOut('schema-rename', 'a=b,b=a\n---\n{"properties":{"a":{"type":"string"},"b":{"type":"integer"}},"required":["a","b"]}')
    ok('rename 支持互换且保留顺序', renSwap && Object.keys(renSwap.properties).join(',') === 'b,a' && renSwap.properties.b.type === 'string' && renSwap.required.join(',') === 'b,a')
    bad('schema-rename', 'a=b\n---\n{"properties":{"a":{},"b":{}}}', /冲突/)
    bad('schema-rename', 'a=\n---\n{"properties":{"a":{}}}', /旧名=新名/)
    bad('schema-rename', 'x=y\n---\n{"properties":{"a":{}}}', /旧字段名不在/)
    bad('schema-rename', 'a\n---\n{"properties":{"a":{}}}', /旧名=新名/)
    const rq = parseOut('schema-require', local['schema-require'].sample)
    ok('require 追加必填不丢原顺序', rq && rq.required.join(',') === 'id,name,email,phone')
    bad('schema-require', 'x\n---\n{"properties":{"a":{}}}', /不在根 properties/)
    const op = parseOut('schema-optional', local['schema-optional'].sample)
    ok('optional 移除指定必填', op && op.required.join(',') === 'id,name')
    const opAll = parseOut('schema-optional', '*\n---\n{"type":"object","required":["a"],"properties":{"a":{}}}')
    ok('optional * 删除 required', opAll && !('required' in opAll))
    bad('schema-optional', 'x\n---\n{"properties":{"a":{}}}', /不在根 properties/)
    eq('schema-required-list', local['schema-required-list'].sample, '必填字段（3 个）：id、name、email\n可选字段（2 个）：age、address')
    match('schema-required-list', '{"required":["ghost"],"properties":{"a":{}}}', /ghost（未在 properties 中定义）/)
    bad('schema-required-list', '{"type":"object"}', /未定义非空 properties/)

    /* 16/17 路径与 CSV */
    const paths = run('schema-paths', local['schema-paths'].sample)
    ok('paths 根与嵌套路径', paths.startsWith('路径\t类型\t必填\t约束摘要\t说明\n$\tobject\t根\t—') && paths.includes('id\tinteger\t是\tminimum: 1'))
    ok('paths 数组 item、必填与约束', /tags\[\]\tstring\t是\tenum: "new" \/ "vip"/.test(paths) && /nickname\tstring\t否\tmaxLength: 20/.test(paths) && /address\.zip\tstring\t否\tpattern: \^\[0-9\]\{6\}\$/.test(paths) && /orders\[\]\.amount\tnumber\t否\tminimum: 0/.test(paths) && /extra\.\*\tstring\t否\tminLength: 2\t额外字段（additionalProperties）/.test(paths))
    ok('paths 数组元素无 minItems 时不标必填', /orders\[\]\tobject\t否\t—/.test(paths) && /orders\[\]\.id\tinteger\t否/.test(paths))
    const cat = run('schema-catalog-csv', local['schema-catalog-csv'].sample)
    ok('catalog CSV 表头与转义', cat.startsWith('路径,类型,必填,约束摘要,说明\nsku,string,是,pattern: ^[A-Z0-9-]+$,—\n') && cat.includes('stock.qty,integer,否,minimum: 0,—') && !cat.split('\n').some(l => l.startsWith('$,')))
    match('schema-catalog-csv', '{"type":"string","description":"根为标量"}', /^\$,string,—,—,根为标量$/m)

    /* 18–21 文档 */
    const md = run('schema-doc-markdown', local['schema-doc-markdown'].sample)
    ok('Markdown 文档标题与表格', md.startsWith('# 订单 Schema\n\n电商订单的最小数据结构说明') && md.includes('| id | string | 是 | pattern: ^ORD-[0-9]+$ | 订单号 |') && md.includes('| total | number | 否 | minimum: 0 | 总金额（元） |'))
    ok('Markdown 文档含枚举、最小长度与数组元素', md.includes('| status | string | 是 | enum: "pending" / "paid" / "refunded"；default: "pending" | 状态 |') && md.includes('| items | array | 是 | minItems: 1 | 商品行 |') && md.includes('| items[].qty | integer | 是 | minimum: 1 | 数量 |') && md.includes('- 必填字段：id、status、items'))
    const tree = run('schema-doc-tree', local['schema-doc-tree'].sample)
    ok('树形文档根与连接符', tree.startsWith('用户资料（object）') && tree.includes('├─ name: string（必填；minLength: 2） — 姓名') && tree.includes('└─ address: object（必填）') && tree.includes('   └─ zip: string（可选；maxLength: 10）'))
    const mer = run('schema-doc-mermaid', local['schema-doc-mermaid'].sample)
    ok('Mermaid 根类与成员', mer.startsWith('classDiagram\n') && mer.includes('class Root {') && mer.includes('+integer id') && mer.includes('+string name') && mer.includes('+boolean? vip') && mer.includes('+string[]? tags'))
    ok('Mermaid 关系与嵌套类', mer.includes('class Address {\n    +string city\n    +string? zip\n  }') && mer.includes('class OrdersItem {\n    +integer orderId\n    +number amount\n  }') && mer.includes('Root *-- "1" Address : address') && mer.includes('Root *-- "1..*" OrdersItem : orders'))
    bad('schema-doc-mermaid', '{"type":"array","items":{"type":"object"}}', /仅支持根为 object/)
    const docJson = run('schema-doc-from-json', local['schema-doc-from-json'].sample)
    ok('示例转文档推断字段', docJson.includes('# 数据结构说明（由 JSON 示例推断）') && docJson.includes('| id | integer | 是 | — | — |') && docJson.includes('| orders[].amount | number | 否 | — | — |') && docJson.includes('| vip | boolean | 是 | — | — |') && docJson.includes('| profile.zip | null | 是 | — | — |'))
    match('schema-doc-from-json', '[{"a":1,"b":"x"},{"a":2}]', /多记录 JSON 示例推断[\s\S]*\| a \| integer \| 是[\s\S]*\| b \| string \| 否/)
    bad('schema-doc-from-json', '[', /不是有效 JSON/)

    /* 22–24 枚举、约束、边界 */
    const en = run('schema-enum-doc', local['schema-enum-doc'].sample)
    ok('枚举文档列出 enum 与 const', en.includes('| status | string | "pending"、"paid"、"refunded" | 订单状态 |') && en.includes('| channel | string | "app" | 固定来源 |') && en.includes('| tags[] | string | "new"、"vip" | — |') && !en.includes('| note |'))
    eq('schema-enum-doc', '{"type":"string"}', 'Schema 中没有 enum 或 const 约束字段。')
    const cons = run('schema-constraints', local['schema-constraints'].sample)
    ok('约束清单 CSV 只列有约束字段', cons.startsWith('路径,类型,约束摘要,说明\nemail,string,format: email,邮箱\n') && cons.includes('age,integer,"minimum: 18；maximum: 120",—') === false && cons.includes('age,integer,minimum: 18；maximum: 120,—') && cons.includes('status,string,"enum: ""active"" / ""disabled""；default: ""active""",—') === false && !cons.includes('nickname'))
    eq('schema-constraints', '{"type":"object","properties":{"a":{"type":"string","description":"无约束"}}}', '未发现字段级校验约束（enum/const/format/pattern/范围/长度/数量/uniqueItems 等）。')
    const bd = run('schema-boundary-cases', local['schema-boundary-cases'].sample)
    ok('边界用例数值与长度', bd.includes('| age | minimum = 18 | 应失败：17；应通过：18、19 |') && bd.includes('| age | maximum = 120 | 应通过：120、119；应失败：121 |') && bd.includes('| name | maxLength = 4 | 应通过："xxxx"；应失败："xxxxx" |') && bd.includes('| score | multipleOf = 0.5'))
    ok('边界用例枚举/数组/对象数量', bd.includes('| status | enum（2 项） | 应通过："active"、"disabled"；应失败："__not_in_enum__" |') && bd.includes('| tags | minItems = 1 | 应失败：[]；应通过：[null]') && bd.includes('| meta | maxProperties = 2 | 应通过：{"k1":null,"k2":null}；应失败：{"k1":null,"k2":null,"k3":null}（k1… 为键名占位） |') && bd.includes('pattern = ^[A-Za-z]+$'))
    eq('schema-boundary-cases', '{"type":"object","properties":{"a":{"type":"string"}}}', '未发现可用于生成边界用例的数值、字符串、枚举、数组或对象计数约束。')
    noMatch('schema-boundary-cases', '{"type":"integer","minimum":1e308,"maximum":-1e308}', /NaN|Infinity|undefined/)

    /* 25–27 严格化、去注释、规范化 */
    const tight = parseOut('schema-tighten', local['schema-tighten'].sample)
    ok('tighten 递归补 additionalProperties:false', tight && tight.additionalProperties === false && tight.properties.address.additionalProperties === false && tight.properties.address.properties.city.additionalProperties === undefined && tight.properties.tags.items.additionalProperties === false && tight.properties.open.additionalProperties === true && tight.$defs.Meta.additionalProperties === false)
    const tight2 = parseOut('schema-tighten', '{"anyOf":[{"type":"object"},{"type":"string"}],"additionalProperties":true}')
    ok('tighten 不改已有值且尊重 type', tight2 && tight2.additionalProperties === true && tight2.anyOf[0].additionalProperties === false && tight2.anyOf[1].additionalProperties === undefined)
    const stripped = parseOut('schema-strip', local['schema-strip'].sample)
    ok('strip 删除说明性关键字并保留约束', stripped && !('title' in stripped) && !('description' in stripped) && !('$comment' in stripped) && stripped.properties.name.minLength === 2 && stripped.properties.name.examples === undefined && stripped.properties.age.default === 18 && !('deprecated' in stripped.properties.age) && !('writeOnly' in stripped.properties.profile.properties.city))
    const norm = parseOut('schema-normalize', local['schema-normalize'].sample)
    ok('normalize 排序键与 required', norm && Object.keys(norm).join(',') === '$defs,default,enum,properties,required,title,type,type2' === false)
    ok('normalize required 去重排序、type 去重并移除 integer、enum 去重保序', norm && norm.required.join(',') === 'id,name' && Array.isArray(norm.type) && norm.type.join(',') === 'null,number,string' && norm.properties.id.type === 'number' && norm.enum.length === 3 && norm.enum[2].x === 2 && Object.keys(norm.default).join(',') === 'z,a')
    ok('normalize 对象键按字典序且不重排 default', JSON.stringify(Object.keys(norm || {})) === JSON.stringify([...Object.keys(norm || {})].sort()) && Object.keys(norm.properties).join(',') === 'id,name' && JSON.stringify(Object.keys(norm.properties.name)) === JSON.stringify(['minLength', 'type']))

    /* 28/29 引用 */
    const resolved = parseOut('schema-resolve-refs', local['schema-resolve-refs'].sample)
    ok('resolve-refs 展开并移除定义容器', resolved && !resolved.$defs && resolved.properties.address.type === 'object' && resolved.properties.billing.properties.city.type === 'string' && resolved.properties.tags.items.maxLength === 12 && resolved.properties.address.properties.city.type === 'string')
    bad('schema-resolve-refs', '{"$defs":{"Node":{"type":"object","properties":{"next":{"$ref":"#/$defs/Node"}}}},"$ref":"#/$defs/Node"}', /循环引用/)
    bad('schema-resolve-refs', '{"$ref":"https://example.com/x.json"}', /仅支持以 #\/ 开头/)
    const res2 = parseOut('schema-resolve-refs', '{"$defs":{"A":{"type":"string"}},"properties":{"x":{"$ref":"#/$defs/A","minLength":2}}}')
    ok('resolve-refs 带兄弟关键字用 allOf 保留', res2 && res2.properties.x.allOf && res2.properties.x.allOf.length === 2 && res2.properties.x.allOf[0].type === 'string' && res2.properties.x.allOf[1].minLength === 2)
    const rep = run('schema-ref-report', local['schema-ref-report'].sample)
    ok('引用报告汇总次数与状态', rep.includes('#/$defs/Address：2 处，✓ 已解析') && rep.includes('#/$defs/Tag：1 处，✓ 已解析') && rep.includes('#/$defs/NotExists：1 处，✗ 无法解析') && rep.includes('https://example.com/schemas/common.json：1 处，✗ 非本地引用，离线不解析'))
    ok('引用报告定义使用情况', rep.includes('$defs.Address：被引用 2 次') && rep.includes('$defs.Tag：被引用 1 次') && rep.includes('$defs.Unused：未被引用') && rep.includes('definitions.Legacy：未被引用'))
    const repNo = run('schema-ref-report', '{"type":"string"}')
    ok('无引用时输出提示', repNo.includes('没有 $ref 引用') && repNo.includes('未定义 $defs / definitions'))

    /* 30–33 类型与格式转换 */
    const ts = run('schema-to-ts', local['schema-to-ts'].sample)
    ok('TS 根接口与成员', ts.includes('interface Root {\n  name: string;\n  age: number;\n  email?: string | null;\n  role?: "member" | "admin";\n  tags: string[];\n  profile?: Profile;\n  level?: 3;\n}'))
    ok('TS 定义接口与未引用定义数组类型', ts.includes('interface Profile {\n  city: string;\n  zip?: string;\n}') && ts.includes('type Scores = number[];'))
    const ts2 = run('schema-to-ts', '{"type":"array","prefixItems":[{"type":"string"},{"type":"integer"}],"items":{"type":"boolean"}}')
    ok('TS 元组与别名', ts2 === '// 由 JSON Schema 生成，仅包含 TypeScript 类型定义（不含运行时校验）\n\ntype Root = [string, number, ...boolean[]];')
    const ts3 = run('schema-to-ts', '{"type":"object","properties":{"a":{"type":"array","items":{"anyOf":[{"type":"string"},{"type":"null"}]}},"b":{"type":"string","const":"x"},"c":{"type":"string","enum":["a","b"]}}}')
    ok('TS 联合数组加 Array<> 与 const/enum 字面量', ts3.includes('  a?: Array<string | null>;') && ts3.includes('  b?: "x";') && ts3.includes('  c?: "a" | "b";'))
    bad('schema-to-ts', '{"type":"object","properties":{"x":{"$ref":"#/properties/x"}}}', /循环引用/)

    const gql = run('schema-to-graphql', local['schema-to-graphql'].sample)
    ok('GraphQL 根 type 与可空/数组/标量 JSON', gql.includes('type Root {\n  id: Int!\n  name: String!\n  email: String\n  role: RootRoleEnum!\n  tags: [String!]\n  address: Address!\n  orders: [RootOrders!]\n  meta: JSON\n}'))
    ok('GraphQL 枚举/对象/JSON 声明', gql.includes('enum RootRoleEnum {\n  member\n  admin\n}') && gql.includes('type Address {\n  city: String!\n  zip: String\n}') && gql.includes('type RootOrders {\n  orderId: Int!\n  amount: Float\n}') && gql.startsWith('scalar JSON\n'))
    const gql2 = run('schema-to-graphql', '{"type":"object","properties":{"x":{"type":"string","enum":["a","b",null]}}}')
    ok('GraphQL 可空枚举字段不加 ! 且 enum 去 null', gql2.includes('type Root {\n  x: RootXEnum\n}') && gql2.includes('enum RootXEnum {\n  a\n  b\n}'))
    eq('schema-to-graphql', '{"type":"object"}', 'type Root {\n  _empty: Boolean\n}\n')
    bad('schema-to-graphql', '{"type":"object","properties":{"bad-name":{"type":"string"}}}', /字段名不合法/)
    bad('schema-to-graphql', '{"type":"array","items":{"type":"object"}}', /仅支持根为 object/)

    const oa = parseOut('schema-to-openapi', local['schema-to-openapi'].sample)
    ok('OpenAPI 包装结构', oa && oa.openapi === '3.1.0' && oa.info.title === 'User' && oa.info.version === '1.0.0' && oa.jsonSchemaDialect === DRAFT && Array.isArray(oa.paths) === false && Object.keys(oa.paths).length === 0 && oa.components.schemas.User.type === 'object' && !('$schema' in oa.components.schemas.User))
    const oa2 = parseOut('schema-to-openapi', '{"title":"中文标题","type":"string"}')
    ok('OpenAPI 非 ASCII 标题使用 Root 键', oa2 && oa2.info.title === '中文标题' && oa2.components.schemas.Root.type === 'string')
    bad('schema-to-openapi', 'true', /不支持布尔根/)

    const d7 = parseOut('schema-to-draft07', local['schema-to-draft07'].sample)
    ok('Draft-07 根 $schema 与 definitions 合并', d7 && d7.$schema === 'http://json-schema.org/draft-07/schema#' && d7.definitions && d7.definitions.Address && !('$defs' in d7))
    ok('Draft-07 prefixItems 转 items 数组/additionalItems 与引用改写', d7 && Array.isArray(d7.properties.coords.items) && d7.properties.coords.additionalItems === false && d7.properties.address.$ref === '#/definitions/Address' && d7.properties.tags.items.type === 'string')
    bad('schema-to-draft07', '{"type":"array","prefixItems":[{"type":"string"}],"items":{"type":"number"},"minContains":1,"contains":{"type":"string"}}', /minContains/)
    bad('schema-to-draft07', '{"type":"object","properties":{"a":{"$ref":"#/$defs/A"}},"$defs":{"A":{"type":"string"}},"definitions":{"A":{"type":"integer"}}}', /同名但定义不同/)

    /* 34/35 补默认值与可空化 */
    const withDef = parseOut('schema-apply-defaults', local['schema-apply-defaults'].sample)
    ok('apply-defaults 递归补全顶层/引用/数组元素默认值', withDef && withDef.name === '小陈' && withDef.role === 'member' && withDef.age === 18 && withDef.address.city === '杭州' && withDef.tags[0].label === '常用' && withDef.tags[0].color === 'gray')
    ok('apply-defaults 不覆盖已有值', parseOut('schema-apply-defaults', '{"type":"object","properties":{"a":{"type":"integer","default":5}}}\n---\n{"a":9}').a === 9)
    bad('schema-apply-defaults', '{"type":"object","required":["a"],"properties":{"a":{"type":"string"}}}\n---\n{}', /必填字段 "a" 缺失且没有 default/)
    bad('schema-apply-defaults', '{"type":"object","properties":{"a":{"type":"integer","default":"x"}}}\n---\n{}', /补全后的数据仍不符合 Schema/)
    bad('schema-apply-defaults', '{"type":"object","required":["b"],"properties":{"a":{"anyOf":[{"type":"string","default":"x"},{"type":"integer"}]},"b":{"type":"string"}}}\n---\n{"a":1}', /必填字段 "b" 缺失且没有 default/)

    const nul = parseOut('schema-nullable', local['schema-nullable'].sample)
    ok('nullable 简单 type 并入 null、已可空与未选字段不改', nul && JSON.stringify(nul.properties.name.type) === '["string","null"]' && JSON.stringify(nul.properties.email.type) === '["string","null"]' && nul.properties.name.minLength === 2 && JSON.stringify(nul.properties.age.type) === '"integer"')
    ok('nullable enum/$ref 用 anyOf 包裹且允许 null', nul && nul.properties.status.anyOf && nul.properties.status.anyOf[1].type === 'null' && nul.properties.address.anyOf && nul.properties.address.anyOf[0].$ref === '#/$defs/Address' && nul.required.join(',') === 'name,email')
    const nulAll = parseOut('schema-nullable', '*\n---\n{"type":"object","properties":{"a":{"type":"string","minLength":1},"b":{"type":"boolean"}}}')
    ok('nullable * 处理全部字段', nulAll && JSON.stringify(nulAll.properties.a.type) === '["string","null"]' && JSON.stringify(nulAll.properties.b.type) === '["boolean","null"]')
    bad('schema-nullable', 'x\n---\n{"type":"object","properties":{"a":{"type":"string"}}}', /不在根 properties/)
    bad('schema-nullable', 'a\n---\n{"type":"object"}', /未定义非空 properties/)

    /* 36/37 折叠与合并 */
    const col = parseOut('schema-anyof-collapse', local['schema-anyof-collapse'].sample)
    ok('anyof/oneOf 折叠字面量与类型', col && JSON.stringify(col.properties.status.enum) === '["active","disabled","pending"]' && JSON.stringify(col.properties.level.enum) === '[1,2,3]' && JSON.stringify(col.properties.code.type) === '["null","integer","string"]')
    ok('折叠保留注释并保留不可折叠结构', col && JSON.stringify(col.properties.withTitle.type) === '["boolean","string"]' && col.properties.withTitle.title === '保留我' && col.properties.withTitle.description === '说明' && col.properties.mixed.anyOf.length === 2 && col.properties.overlap.oneOf.length === 2 && JSON.stringify(col.properties.nested.items.enum) === '["new","vip","blocked"]')
    ok('未折叠节点不产生多余关键字', col && !('oneOf' in col.properties.withTitle) && !('anyOf' in col.properties.status) && !col.properties.modules)
    const col2 = parseOut('schema-anyof-collapse', '{"anyOf":[{"type":"integer"},{"type":"number"}]}')
    ok('anyOf 整数与小数类型合并为 number', col2 && col2.type === 'number' && !col2.anyOf)
    const col3 = parseOut('schema-anyof-collapse', '{"oneOf":[{"enum":["a","b"]},{"enum":["b","c"]}]}')
    ok('oneOf 跨分支重复字面量不折叠', col3 && Array.isArray(col3.oneOf) && col3.oneOf.length === 2)
    const dupOne = parseOut('schema-anyof-collapse', '{"oneOf":[{"const":1},{"const":1},{"enum":[2]}]}')
    ok('oneOf 重复字面量不折叠', dupOne && Array.isArray(dupOne.oneOf))
    const mixKeep = parseOut('schema-anyof-collapse', '{"anyOf":[{"const":"a"},{"type":"integer"}]}')
    ok('混合字面量与类型分支不折叠', mixKeep && Array.isArray(mixKeep.anyOf))

    const flat = parseOut('schema-allof-flatten', local['schema-allof-flatten'].sample)
    ok('allof 合并对象属性与 required 并集', flat && !flat.allOf && flat.type === 'object' && flat.required.join(',') === 'id,name,email' && flat.properties.id.type === 'integer' && flat.properties.email.format === 'email')
    ok('allof 合并同名属性上下界/长度', flat && flat.properties.id.minimum === 1 && flat.properties.name.minLength === 1 && flat.properties.name.maxLength === 50 && flat.properties.meta.required.join(',') === 'source' && flat.properties.meta.properties.source.minLength === 2 && flat.properties.meta.properties.tag.type === 'string')
    const flat2 = parseOut('schema-allof-flatten', '{"allOf":[{"type":["string","null"],"minLength":2},{"type":"string","maxLength":5}],"$defs":{"A":{"type":"integer"}}}')
    ok('allof type 交集与长度上下界合并', flat2 && flat2.type === 'string' && flat2.minLength === 2 && flat2.maxLength === 5)
    const flatRef = parseOut('schema-allof-flatten', '{"$defs":{"Base":{"type":"object","required":["a"],"properties":{"a":{"type":"integer","minimum":5}}}},"allOf":[{"$ref":"#/$defs/Base"},{"required":["b"],"properties":{"b":{"type":"string"}}}]}')
    ok('allof 分支顶层 $ref 解析合并', flatRef && flatRef.required.join(',') === 'a,b' && flatRef.properties.a.minimum === 5 && flatRef.properties.b.type === 'string')
    bad('schema-allof-flatten', '{"allOf":[{"type":"string"},{"type":"integer"}]}', /无交集/)
    bad('schema-allof-flatten', '{"allOf":[{"minimum":5},{"maximum":3}]}', /上下界/)
    bad('schema-allof-flatten', '{"allOf":[{"pattern":"^a"},{"pattern":"^b"}]}', /pattern/)
    bad('schema-allof-flatten', '{"$defs":{"A":{"allOf":[{"$ref":"#/$defs/A"}]}},"allOf":[{"$ref":"#/$defs/A"}]}', /循环引用/)

    /* 38/39/40 签名、拆定义、HTML */
    const sh = run('schema-shape', local['schema-shape'].sample)
    eq('schema-shape', local['schema-shape'].sample, '{id: integer, name: string, email?: string|null, role?: "member"|"admin", tags: string[], coords?: [number, number], address: {city: string, zip?: string}, meta?: {...}}')
    eq('schema-shape', '{"$defs":{"Node":{"type":"object","properties":{"value":{"type":"integer"},"next":{"$ref":"#/$defs/Node"}}}},"$ref":"#/$defs/Node"}', '{value?: integer, next?: ↻Node}')
    eq('schema-shape', '{"type":"array","items":{"type":"array","items":{"type":"string"}}}', 'string[][]')
    eq('schema-shape', '{"anyOf":[{"type":"string"},{"type":"null"}]}', 'string|null')
    eq('schema-shape', '{"type":"object","additionalProperties":false}', '{}')
    eq('schema-shape', '{"type":"object"}', '{...}')
    bad('schema-shape', '{"$defs":{"A":{"allOf":[{"$ref":"#/$defs/A"}]}},"allOf":[{"$ref":"#/$defs/A"}]}', /循环引用/)
    const ext = parseOut('schema-extract-defs', local['schema-extract-defs'].sample)
    ok('extract-defs 提取对象/数组/组合字段并生成 $ref', ext && ext.properties.address.$ref === '#/$defs/address' && ext.properties.items.$ref === '#/$defs/items_2' && ext.properties.status.$ref === '#/$defs/status' && ext.properties.tags.type === 'array' && ext.properties.buyer.$ref === '#/$defs/Buyer' && ext.$defs.Buyer.type === 'object')
    ok('extract-defs 同名定义追加后缀并保留已有定义', ext && ext.$defs.items.description === '已有的同名定义' && ext.$defs.items_2.type === 'array' && ext.$defs.address.properties.city.type === 'string')
    const extNo = parseOut('schema-extract-defs', '{"type":"object","properties":{"a":{"type":"string"},"b":{"type":"array","items":{"type":"integer"}}}}')
    ok('extract-defs 无可提取字段原样返回', extNo && !extNo.$defs && extNo.properties.a.type === 'string')
    bad('schema-extract-defs', '{"type":"string"}', /未定义非空 properties/)
    const html = run('schema-html-doc', local['schema-html-doc'].sample)
    ok('HTML 文档自包含且无脚本/外链', html.startsWith('<!doctype html>') && html.includes('<title>商品数据结构</title>') && html.includes('<table>') && html.includes('stock.qty') && !/<script|https?:\/\/|src=|<link/i.test(html))
    ok('HTML 文档字段内容与必填标记', html.includes('<td class="path">sku</td><td class="type">string</td><td class="req yes">是</td><td>pattern: ^[A-Z0-9-]+$</td><td>商品编码</td>') && html.includes('<td class="path">stock.warehouse</td><td class="type">string</td><td class="req">否</td>'))
    match('schema-html-doc', '{"title":"<img src=x onerror=1> & \\"引号\\"","type":"object","required":["<b>"],"properties":{"<b>":{"type":"string","description":"<script>alert(1)<\/script>"}}}', /&lt;img src=x onerror=1&gt; &amp; &quot;引号&quot;[\s\S]*&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
    noMatch('schema-html-doc', '{"title":"<img src=x onerror=1>","type":"object","properties":{"<b>":{"type":"string","description":"<script>alert(1)<\/script>"}}}', /<script>|<img/)
    bad('schema-html-doc', 'true', /不支持布尔根/)
    bad('schema-html-doc', '{"type":"object","properties":{"a":{"type":"string"},"b":{"type":"integer"}},"required":"a"}', /required 必须是字符串数组/)

    /* 附加：修补回归与边界 */
    match('schema-diff', '{"type":"object","required":["a"],"properties":{"a":{"type":"string"}}}\n---\n{"type":"object","properties":{"a":{"type":"string"}}}', /变更字段（1）[\s\S]*~ a：string → string[\s\S]*a 必填：是 → 否/)
    match('schema-diff', '{"type":"object","properties":{"a":{"type":"string"}}}\n---\n{"type":"object","required":["a"],"properties":{"a":{"type":"string"}}}', /变更字段（1）[\s\S]*a 必填：否 → 是/)
    const recDef = parseOut('schema-apply-defaults', '{"$defs":{"Node":{"type":"object","required":["v"],"properties":{"v":{"type":"integer"},"next":{"$ref":"#/$defs/Node"},"label":{"type":"string","default":"节点"}}}},"$ref":"#/$defs/Node"}\n---\n{"v":1,"next":{"v":2}}')
    ok('apply-defaults 递归 $ref 在有限嵌套数据上可逐层补默认值', recDef && recDef.label === '节点' && recDef.next.v === 2 && recDef.next.label === '节点' && !('next' in recDef.next))
    bad('schema-validate', '{"type":"object","patternProperties":{"[":{}}}\n---\n{}', /patternProperties 含无效正则/)
    bad('schema-infer', '1e400', /不是有效 JSON/)
    bad('schema-example', '{"type":"number","default":1e400}', /不是有效 JSON/)
    bad('schema-to-ts', '{"$ref":"#"}', /根 Schema 直接引用自身/)
    bad('schema-to-ts', '{"type":"object","properties":{"x":{"$ref":"#/properties/x"}}}', /循环引用/)
    const nulEnum = parseOut('schema-nullable', 'x\n---\n{"type":"object","properties":{"x":{"type":"string","enum":["a",null]}}}')
    ok('nullable 对 type 与 enum 冲突的可空声明会包裹 anyOf', nulEnum && nulEnum.properties.x.anyOf && nulEnum.properties.x.anyOf[0].enum.length === 2 && nulEnum.properties.x.anyOf[1].type === 'null')
    match('schema-boundary-cases', '{"type":"object","minProperties":1000000,"maxProperties":2000000}', /属性数量过大不展开/)
    match('schema-validate', '{"$defs":{"Node":{"type":"object","required":["v"],"properties":{"v":{"type":"integer"},"next":{"$ref":"#/$defs/Node"}}}},"$ref":"#/$defs/Node"}\n---\n{"v":1,"next":{"v":2,"next":{"v":"x"}}}', /\$\.next\.next\.v：类型应为 integer/)
    eq('schema-validate', '{"$defs":{"Node":{"type":"object","required":["v"],"properties":{"v":{"type":"integer"},"next":{"$ref":"#/$defs/Node"}}}},"$ref":"#/$defs/Node"}\n---\n{"v":1,"next":{"v":2}}', '校验通过：数据符合 Schema。')
    match('schema-validate', '{"$ref":"#"}\n---\n1', /循环引用/)
    match('schema-validate', '{"type":"object","properties":{"a":{"type":"object","properties":{"x":{"$ref":"#"}}}}}\n---\n{"a":{"x":{"a":{"x":{}}}}}', /校验通过/)
    const normMap = parseOut('schema-normalize', '{"properties":{"b":{"type":"string"},"a":{"type":"integer"}},"$defs":{"Z":{"type":"string"},"A":{"type":"integer"}}}')
    ok('normalize 同步排序 properties 与 $defs 的键', normMap && Object.keys(normMap.properties).join(',') === 'a,b' && Object.keys(normMap.$defs).join(',') === 'A,Z')

    eq('schema-diff', '{"type":"object","properties":{"a":{"type":"string","description":"旧"}}}\n---\n{"type":"object","properties":{"a":{"type":"string","description":"新"}}}', '两份 Schema 在支持的比较范围内一致（忽略 title/description 等说明性注解）。')
    const nulNot = parseOut('schema-nullable', 'x\n---\n{"type":"object","properties":{"x":{"type":"string","not":{"const":"a"}}}}')
    ok('nullable 对含 not 的字段采用 anyOf 包裹', nulNot && nulNot.properties.x.anyOf && nulNot.properties.x.anyOf[1].type === 'null')
    match('schema-ref-report', '{"type":"object","properties":{"self":{"$ref":"#"}}}', /#：1 处，✓ 已解析（根 Schema）/)
    match('schema-paths', 'true', /^\$\tany\t根\t—\t—$/m)
    match('schema-doc-markdown', 'false', /^\| \$ \| never \| — \| 不接受任何值 \| — \|$/m)
    bad('schema-doc-markdown', '{bad', /不是有效 JSON/)

    /* 附加：文档递归/循环与展开边界 */
    const recDoc = run('schema-paths', '{"$defs":{"Node":{"type":"object","required":["v"],"properties":{"v":{"type":"integer"},"next":{"$ref":"#/$defs/Node"}}}},"$ref":"#/$defs/Node"}')
    ok('递归 $ref 文档展开一层并在下一层标循环引用', recDoc.includes('next\t循环引用\t否\t→ #/$defs/Node') && !recDoc.includes('next.next'))
    match('schema-paths', '{"type":"object","properties":{"a":{"anyOf":[{"type":"string"},{"type":"integer"}]}}}', /a\tstring\t否/)
    match('schema-doc-markdown', '{"anyOf":[{"type":"object","properties":{"a":{"type":"string"}}},{"type":"integer"}]}', /^\| a \| string \| 否 \| — \| — \|$/m)

    if (failed) { console.error('schema.js 自测失败：' + failed + '/' + (passed + failed)); process.exitCode = 1 }
    else console.log('schema.js 自测通过：' + passed + ' 项断言（40 个 schema- 工具）。')
  }
})()
