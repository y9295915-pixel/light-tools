/* fixtures.js — 35 个离线软件测试夹具与测试数据生成工具（cat=dev，id 前缀 fixtures-）
 * 注册格式：IIFE 内调用全局 add(id, 'dev', 中文名, 说明, 示例, { '生成': s => 非空字符串 })。
 * 全部离线、可复现：相同输入必得相同输出（仅用输入派生的伪随机数，不读取时钟与网络）。
 * 仅生成合成占位数据：不含真实姓名、证件号、手机号、邮箱、地址、密钥或凭证。
 * 限制输入与输出规模，超限或格式非法时抛出中文错误；直接运行 node fixtures.js 执行自测。
 */
;(function () {
  'use strict'

  var registry = []
  function addRecord (id, cat, name, desc, sample, actions) {
    var item = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions }
    registry.push(item)
    if (typeof globalThis.add === 'function') globalThis.add(id, cat, name, desc, sample, actions)
  }

  var MAX_INPUT = 20000
  var MAX_OUT = 60000
  var MAX_LINES = 1000
  var BASE_TS = Date.UTC(2026, 0, 1, 0, 0, 0)

  function fail (msg) { throw new Error(msg) }
  function cut (s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s }
  function text (s) {
    if (typeof s !== 'string') fail('输入必须是文本字符串')
    var t = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    if (t.length > MAX_INPUT) fail('输入过长：最多 ' + MAX_INPUT + ' 个字符，当前 ' + t.length + ' 个，请分批处理')
    return t
  }
  function guard (out) {
    var s = String(out)
    if (!s.trim()) fail('生成结果为空，请检查参数')
    if (s.length > MAX_OUT) fail('输出超过 ' + MAX_OUT + ' 字符上限，请减小数量或复杂度')
    if (s.split('\n').length > MAX_LINES) fail('输出超过 ' + MAX_LINES + ' 行上限，请减小数量')
    if (/NaN|Infinity/.test(s)) fail('生成结果包含无效数值，请调整参数')
    return s
  }
  function fmt (x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('数值超出可表示范围')
    var v = Number(x.toFixed(d === undefined ? 2 : d))
    return Object.is(v, -0) ? '0' : String(v)
  }
  function pad (n, w) {
    var s = String(Math.abs(n))
    while (s.length < w) s = '0' + s
    return (n < 0 ? '-' : '') + s
  }
  function isoFromMs (ms) {
    var d = new Date(ms)
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2) +
      'T' + pad(d.getUTCHours(), 2) + ':' + pad(d.getUTCMinutes(), 2) + ':' + pad(d.getUTCSeconds(), 2) + 'Z'
  }
  function hashSeed (s) {
    var h = 2166136261 >>> 0
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 }
    h ^= h >>> 16; h = Math.imul(h, 2246822507) >>> 0
    h ^= h >>> 13; h = Math.imul(h, 3266489909) >>> 0
    return (h ^ (h >>> 16)) >>> 0
  }
  function rng (seed) {
    var a = hashSeed(String(seed))
    function next () {
      a = (a + 0x6D2B79F5) >>> 0
      var t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    return {
      next: next,
      int: function (lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)) },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)] },
      chance: function (p) { return next() < p }
    }
  }
  function cfg (s, defaults, aliases) {
    var t = text(s).trim()
    var m = Object.assign({}, defaults), seen = Object.create(null)
    var keys = Object.keys(defaults)
    if (!t) return m
    var parts = t.split(/[\n,，;；]+/).map(function (x) { return x.trim() }).filter(Boolean)
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=')
      if (eq < 1) fail('参数格式不正确：应为「键=值」，多项用逗号或分号分隔，当前项：' + cut(parts[i], 40))
      var k = parts[i].slice(0, eq).trim().toLowerCase(), v = parts[i].slice(eq + 1).trim()
      if (aliases && Object.prototype.hasOwnProperty.call(aliases, k)) k = aliases[k]
      if (keys.indexOf(k) === -1) fail('不支持的参数：' + k + '；可用参数：' + keys.join('、'))
      if (seen[k]) fail('参数重复配置：' + k)
      seen[k] = true
      if (!v) fail('参数 ' + k + ' 的值不能为空')
      m[k] = v
    }
    return m
  }
  function num (m, key, min, max, integer) {
    var raw = m[key]
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(String(raw))) fail('参数 ' + key + ' 必须是有效数字，当前：' + cut(raw, 30))
    var v = Number(raw)
    if (!Number.isFinite(v)) fail('参数 ' + key + ' 超出可计算范围')
    if (integer && !Number.isInteger(v)) fail('参数 ' + key + ' 必须是整数')
    if (v < min || v > max) fail('参数 ' + key + ' 须在 ' + min + '～' + max + ' 之间，当前：' + v)
    return v
  }
  function seedOf (m, fallback) {
    var s = m['种子'] === undefined ? fallback : String(m['种子'])
    if (!/^[\w\u4e00-\u9fa5-]{1,48}$/.test(s)) fail('参数 种子 仅限中英文、数字、下划线或短横线，长度 1～48')
    return s
  }
  function slug (s, fallback) {
    var v = s === undefined ? fallback : String(s)
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(v)) fail('参数 前缀 须以英文字母开头，仅含字母、数字、下划线或短横线，长度不超过 24')
    return v
  }
  function csvCell (v) {
    var s = String(v)
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  function csvRow (arr) { return arr.map(csvCell).join(',') }
  function jsonLines (arr) { return arr.map(function (x) { return JSON.stringify(x) }).join('\n') }
  function intIn (lo, hi, r) { return r.int(lo, hi) }
  function isoDay (offsetDays) { return isoFromMs(BASE_TS + offsetDays * 86400000) }

  var ALIASES = { n: '数量', count: '数量', rows: '行数', seed: '种子', prefix: '前缀', depth: '深度', width: '分支数', size: '上限' }

  function reg (id, name, desc, sample, fn) {
    addRecord(id, 'dev', name, desc, sample, { '生成': function (s) { return guard(fn(s)) } })
  }

  /* ==================== 一、受控边界值（5 项） ==================== */

  /* 1 */
  reg('fixtures-boundary-int', '整数边界值样本',
    '配置「下界=整数;上界=整数」（默认 0 与 100，范围 -1000000000～1000000000，下界≤上界），输出 JSON 数组：含下界-1、下界、下界+1、中值、上界-1、上界、上界+1 及预期合法/越界标记；仅生成 7～8 条定长边界项',
    '下界=1;上界=10', function (s) {
      var m = cfg(s, { '下界': '0', '上界': '100' }, ALIASES)
      var lo = num(m, '下界', -1000000000, 1000000000, true)
      var hi = num(m, '上界', -1000000000, 1000000000, true)
      if (lo > hi) fail('下界不能大于上界')
      var pts = [
        { v: lo - 1, tag: '下界-1', ok: false },
        { v: lo, tag: '下界', ok: true },
        { v: lo + 1, tag: '下界+1', ok: true },
        { v: hi - 1, tag: '上界-1', ok: true },
        { v: hi, tag: '上界', ok: true },
        { v: hi + 1, tag: '上界+1', ok: false }
      ]
      if (hi - lo >= 4) {
        var mid = lo + Math.floor((hi - lo) / 2)
        if (mid !== lo + 1 && mid !== hi - 1) pts.push({ v: mid, tag: '中值', ok: true })
      }
      pts.sort(function (a, b) { return a.v - b.v })
      return JSON.stringify(pts.map(function (p) {
        return { 标签: p.tag, 值: p.v, 预期: p.ok ? '合法' : '越界' }
      }), null, 2)
    })

  /* 2 */
  reg('fixtures-boundary-float', '浮点精度与特殊值样本',
    '配置「位数=0～6;种子=文本」（默认 2、float），输出 JSON Lines：零、最小正/负步进、半步进舍入、大数精度丢失、以及非有限数值的占位标记（NOT_A_NUMBER / +INF），每行含 标签/文本/预期；固定 10 行',
    '位数=2;种子=demo', function (s) {
      var m = cfg(s, { '位数': '2', '种子': 'float' }, ALIASES)
      var d = num(m, '位数', 0, 6, true)
      var r = rng(seedOf(m, 'float') + '|float')
      var step = Math.pow(10, -d)
      var jitter = (r.int(1, 9)) * step / 10
      var rows = [
        { 标签: '零', 文本: '0', 预期: '合法' },
        { 标签: '负零', 文本: '-0', 预期: '合法（等于 0）' },
        { 标签: '最小正步进', 文本: fmt(step, d + 1), 预期: '合法' },
        { 标签: '最小负步进', 文本: fmt(-step, d + 1), 预期: '合法' },
        { 标签: '小于精度半步进', 文本: fmt(jitter, d + 2), 预期: '舍入后可能为 0' },
        { 标签: '上界邻近', 文本: fmt(1 - step, d + 1), 预期: '合法' },
        { 标签: '大数安全值', 文本: '1000000000000', 预期: '合法' },
        { 标签: '大数精度风险', 文本: '9007199254740993', 预期: '超出安全整数精度' },
        { 标签: '非数值占位', 文本: 'NOT_A_NUMBER', 预期: '非法（非有限数值）' },
        { 标签: '正无穷占位', 文本: '+INF', 预期: '非法（非有限数值）' }
      ]
      return jsonLines(rows)
    })

  /* 3 */
  reg('fixtures-boundary-string', '字符串长度边界样本',
    '配置「最小=0～100;最大=0～200;字符集=ascii|cn|mixed;种子=文本」，默认 2/8/ascii/str；按 min-1、min、min+1、max-1、max、max+1 生成长度边界样本 JSON Lines（max+1 不超过 201），字符均为合成占位内容，不含真实身份信息',
    '最小=2;最大=6;字符集=cn', function (s) {
      var m = cfg(s, { '最小': '2', '最大': '8', '字符集': 'ascii', '种子': 'str' }, ALIASES)
      var lo = num(m, '最小', 0, 100, true), hi = num(m, '最大', 0, 200, true)
      var cs = m['字符集']
      if (['ascii', 'cn', 'mixed'].indexOf(cs) === -1) fail('字符集只能是 ascii、cn 或 mixed')
      if (lo > hi) fail('最小长度不能大于最大长度')
      var r = rng(seedOf(m, 'str') + '|str')
      var pool = cs === 'ascii' ? 'abcdefghjkmnpqrstuvwxyz23456789'
        : (cs === 'cn' ? '样例测试甲乙丙丁戊己庚辛壬癸子丑寅卯' : 'ab甲乙12cd丙丁34efgh')
      var lens = [lo - 1, lo, lo + 1, hi - 1, hi, hi + 1].filter(function (n) { return n >= 0 })
      lens = Array.from(new Set(lens)).sort(function (a, b) { return a - b })
      return jsonLines(lens.map(function (n) {
        var out = ''
        for (var i = 0; i < n; i++) out += pool.charAt(r.int(0, pool.length - 1))
        var ok = n >= lo && n <= hi
        return { 长度: n, 预期: ok ? '合法' : '越界', 样本: out }
      }))
    })

  /* 4 */
  reg('fixtures-boundary-date', '日期时间边界样本',
    '配置「年份=1970～2100;数量=1～30」（默认 2024、12），输出 JSON Lines：闰年/平年 2 月、月末、跨年、非法日期与非法时刻等固定场景，每项含 日期/预期/场景；不读取当前时间',
    '年份=2024;数量=8', function (s) {
      var m = cfg(s, { '年份': '2024', '数量': '12' }, ALIASES)
      var y = num(m, '年份', 1970, 2100, true), n = num(m, '数量', 1, 30, true)
      var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
      function isYmd (str) {
        var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str)
        if (!p) return false
        var yy = +p[1], mm = +p[2], dd = +p[3]
        var dt = new Date(Date.UTC(yy, mm - 1, dd))
        return dt.getUTCFullYear() === yy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd
      }
      var pool = [
        [y + '-01-01', '年初'], [y + '-01-01T00:00:00Z', 'UTC 零点'],
        [y + '-02-28', '2 月 28 日'],
        [y + '-02-29', leap ? '闰年 2 月 29 日' : '平年 2 月 29 日（不存在）'],
        [y + '-02-30', '2 月 30 日（不存在）'],
        [y + '-04-30', '小月月末'], [y + '-04-31', '小月 31 日（不存在）'],
        [y + '-12-31', '年末'], [(y + 1) + '-01-01', '跨年次日'],
        [y + '-01-01T24:00:00Z', '时刻 24 点（非法）'],
        [y + '-13-01', '非法月份'], [y + '-01-00', '非法日号'],
        [y + '-06-15T23:59:59Z', '日内末秒'], [y + '-06-15T12:30:00+08:00', '带时区偏移']
      ]
      var rows = pool.slice(0, n).map(function (p) {
        var v = p[0]
        var ok = isYmd(v) || /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v)
        return { 日期: v, 预期: ok ? '合法' : '非法', 场景: p[1] }
      })
      return jsonLines(rows)
    })

  /* 5 */
  reg('fixtures-boundary-array', '数组基数边界样本',
    '配置「上限=1～60;前缀=字母开头标识」（默认 5、item），输出 JSON Lines：空数组、单元素、两元素、上限-1、上限、上限+1 共最多 6 项，每项含 数量/预期/数组，元素为合成占位标识',
    '上限=4;前缀=sample', function (s) {
      var m = cfg(s, { '上限': '5', '前缀': 'item' }, ALIASES)
      var cap = num(m, '上限', 1, 60, true)
      var pre = slug(m['前缀'], 'item')
      var sizes = Array.from(new Set([0, 1, 2, cap - 1, cap, cap + 1])).sort(function (a, b) { return a - b })
      return jsonLines(sizes.map(function (n) {
        var arr = []
        for (var i = 1; i <= n; i++) arr.push(pre + '-' + pad(i, 3))
        return { 数量: n, 预期: n <= cap ? '合法' : '超出上限', 数组: arr }
      }))
    })

  /* ==================== 二、组合覆盖与判定（5 项） ==================== */

  function parseFactors (s) {
    var t = text(s), lines = t.replace(/^\uFEFF/, '').split('\n').map(function (x) { return x.trim() }).filter(Boolean)
    if (!lines.length) fail('请输入因子定义，每行格式「因子名=值1|值2|...」')
    if (lines.length > 6) fail('因子数不能超过 6 个')
    var out = []
    lines.forEach(function (line, i) {
      var eq = line.indexOf('=')
      if (eq < 1) fail('第 ' + (i + 1) + ' 行格式不正确，应为「因子名=值1|值2|...」')
      var name = line.slice(0, eq).trim()
      var vals = line.slice(eq + 1).split('|').map(function (x) { return x.trim() })
      if (!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(name)) fail('第 ' + (i + 1) + ' 行因子名须以字母开头，仅含字母、数字或下划线，不超过 24 字符')
      if (out.some(function (f) { return f.name === name })) fail('因子名重复：' + name)
      if (!vals.length || vals.length > 6) fail('因子 ' + name + ' 的取值个数须在 1～6 之间')
      vals.forEach(function (v, j) {
        if (!/^[\w\u4e00-\u9fa5-]{1,20}$/.test(v)) fail('因子 ' + name + ' 的第 ' + (j + 1) + ' 个取值含非法字符或超过 20 字符')
      })
      if (new Set(vals).size !== vals.length) fail('因子 ' + name + ' 的取值存在重复')
      out.push({ name: name, values: vals })
    })
    return out
  }
  function cartesian (factors, limit, onLimit) {
    var total = 1
    factors.forEach(function (f) { total *= f.values.length })
    if (total > limit) fail(onLimit + '：组合总数 ' + total + ' 超过上限 ' + limit)
    var rows = [[]]
    factors.forEach(function (f) {
      var next = []
      rows.forEach(function (prefix) {
        for (var vi = 0; vi < f.values.length; vi++) next.push(prefix.concat([vi]))
      })
      rows = next
    })
    return rows
  }

  /* 6 */
  reg('fixtures-pairwise', '两两组合覆盖矩阵',
    '每行一个因子「因子名=值1|值2|...」，最多 6 因子、每因子 1～6 个取值，取值仅限中英文/数字/下划线/短横线；以贪心法生成两两组合覆盖矩阵 CSV，最多 100 行，末尾附覆盖统计注释；结果可复现，允许取值数较多时覆盖不全并如实报告',
    'os=linux|win\nbrowser=chrome|firefox|safari\nmode=fast|safe', function (s) {
      var factors = parseFactors(s)
      var pairs = new Set()
      for (var i = 0; i < factors.length; i++) {
        for (var j = i + 1; j < factors.length; j++) {
          for (var a = 0; a < factors[i].values.length; a++) {
            for (var b = 0; b < factors[j].values.length; b++) pairs.add(i + '.' + a + '|' + j + '.' + b)
          }
        }
      }
      var candidates = cartesian(factors, 20000, '因子组合空间过大')
      var chosen = [], remaining = new Set(pairs)
      while (remaining.size && chosen.length < 100) {
        var best = -1, bestScore = 0
        for (var ci = 0; ci < candidates.length; ci++) {
          var row = candidates[ci], score = 0
          for (var x = 0; x < factors.length; x++) {
            for (var y = x + 1; y < factors.length; y++) {
              var key = x + '.' + row[x] + '|' + y + '.' + row[y]
              if (remaining.has(key)) score++
            }
          }
          if (score > bestScore) { bestScore = score; best = ci; if (score === remaining.size) break }
        }
        if (best < 0) break
        var pick = candidates[best]
        chosen.push(pick)
        for (var u = 0; u < factors.length; u++) {
          for (var v = u + 1; v < factors.length; v++) remaining.delete(u + '.' + pick[u] + '|' + v + '.' + pick[v])
        }
      }
      var out = [csvRow(['序号'].concat(factors.map(function (f) { return f.name })))]
      chosen.forEach(function (row, idx) {
        out.push(csvRow([String(idx + 1)].concat(row.map(function (idxVal, fi) { return factors[fi].values[idxVal] }))))
      })
      out.push('# 生成 ' + chosen.length + ' 条组合，两两覆盖 ' + (pairs.size - remaining.size) + '/' + pairs.size +
        '（' + fmt(pairs.size ? 100 * (pairs.size - remaining.size) / pairs.size : 100, 1) + '%）')
      return out.join('\n')
    })

  /* 7 */
  reg('fixtures-cartesian', '全因子组合枚举',
    '每行一个因子「因子名=值1|值2|...」，最多 6 因子、每因子 1～6 个取值；按字典序输出完整笛卡尔积 CSV，第一行附带「# 共 N 行」注释；组合总数超过 500 行即报中文错误',
    'env=dev|test\nos=linux|win\nlevel=1|2', function (s) {
      var factors = parseFactors(s)
      var rows = cartesian(factors, 500, '全组合行数超过上限')
      var out = ['# 共 ' + rows.length + ' 行', csvRow(['序号'].concat(factors.map(function (f) { return f.name })))]
      rows.forEach(function (r, i) {
        out.push(csvRow([String(i + 1)].concat(r.map(function (idxVal, fi) { return factors[fi].values[idxVal] }))))
      })
      return out.join('\n')
    })

  /* 8 */
  reg('fixtures-orthogonal', '正交表映射样本',
    '配置「因子数=2～7;水平数=2|3」（默认 3、2），输出固定正交表 CSV：水平数 2 用 L8 表（最多 7 因子），水平数 3 用 L9 表（最多 4 因子），列名为 F1..Fn，取值为 1/2 或 1/2/3；不依赖随机，首行附表名注释',
    '因子数=4;水平数=2', function (s) {
      var m = cfg(s, { '因子数': '3', '水平数': '2' }, ALIASES)
      var f = num(m, '因子数', 2, 7, true), lv = num(m, '水平数', 2, 3, true)
      var table, label
      if (lv === 2) {
        if (f > 7) fail('水平数为 2 时，L8 正交表最多支持 7 个因子')
        table = [
          [1, 1, 1, 1, 1, 1, 1], [1, 1, 1, 2, 2, 2, 2],
          [1, 2, 2, 1, 1, 2, 2], [1, 2, 2, 2, 2, 1, 1],
          [2, 1, 2, 1, 2, 1, 2], [2, 1, 2, 2, 1, 2, 1],
          [2, 2, 1, 1, 2, 2, 1], [2, 2, 1, 2, 1, 1, 2]
        ]
        label = 'L8(2^7)'
      } else {
        if (f > 4) fail('水平数为 3 时，L9 正交表最多支持 4 个因子')
        table = [
          [1, 1, 1, 1], [1, 2, 2, 2], [1, 3, 3, 3],
          [2, 1, 2, 3], [2, 2, 3, 1], [2, 3, 1, 2],
          [3, 1, 3, 2], [3, 2, 1, 3], [3, 3, 2, 1]
        ]
        label = 'L9(3^4)'
      }
      var heads = []
      for (var i = 1; i <= f; i++) heads.push('F' + i)
      var out = ['# ' + label + '，取前 ' + f + ' 列，共 ' + table.length + ' 行', csvRow(heads)]
      table.forEach(function (r) { out.push(r.slice(0, f).join(',')) })
      return out.join('\n')
    })

  /* 9 */
  reg('fixtures-decision-table', '判定表真值组合',
    '配置「条件数=1～6;阈值=1～条件数」（默认 3、2），输出全部 2^条件数 行真值组合 CSV（最多 64 行）：列 C1..Cn 为 0/1，末两列为 允许/拒绝，规则为「真条件数≥阈值则允许」，首行附规则注释',
    '条件数=3;阈值=2', function (s) {
      var m = cfg(s, { '条件数': '3', '阈值': '2' }, ALIASES)
      var n = num(m, '条件数', 1, 6, true), th = num(m, '阈值', 1, 6, true)
      if (th > n) fail('阈值不能大于条件数')
      var head = []; for (var i = 1; i <= n; i++) head.push('C' + i)
      head.push('允许', '拒绝')
      var out = ['# 共 ' + Math.pow(2, n) + ' 条规则；真条件数 ≥ ' + th + ' 时允许', csvRow(head)]
      var total = Math.pow(2, n)
      for (var mask = 0; mask < total; mask++) {
        var vals = [], ones = 0
        for (var b = 0; b < n; b++) {
          var bit = (mask >> b) & 1
          vals.push(String(bit)); ones += bit
        }
        out.push(csvRow(vals.concat([ones >= th ? 'Y' : 'N', ones >= th ? 'N' : 'Y'])))
      }
      return out.join('\n')
    })

  /* 10 */
  reg('fixtures-state-machine', '状态迁移序列样本',
    '输入逗号或换行分隔的状态名（2～8 个，不重复，每项仅限中英文/数字/下划线/短横线，≤16 字符；留空使用 草稿,待审,已发布,已归档），输出 JSON Lines：自环、正向迁移与非法回退迁移，含 起点/终点/预期/说明，最多 64 项',
    '草稿,待审,已发布,已归档', function (s) {
      var t = text(s).trim()
      var arr = t ? t.split(/[,，\n]+/).map(function (x) { return x.trim() }).filter(Boolean) : ['草稿', '待审', '已发布', '已归档']
      if (arr.length < 2 || arr.length > 8) fail('状态数量须在 2～8 个之间')
      if (new Set(arr).size !== arr.length) fail('状态名存在重复')
      arr.forEach(function (v) {
        if (!/^[\w\u4e00-\u9fa5-]{1,16}$/.test(v)) fail('状态名仅限中英文、数字、下划线或短横线，长度 1～16：' + cut(v, 20))
      })
      var rows = []
      arr.forEach(function (from, i) {
        rows.push({ 起点: from, 终点: from, 预期: '合法', 说明: '自环（状态保持）' })
        for (var j = 0; j < arr.length; j++) {
          if (i === j) continue
          rows.push({ 起点: from, 终点: arr[j], 预期: j > i ? '合法' : '非法', 说明: j > i ? '正向推进' : '不允许回退' })
        }
      })
      return jsonLines(rows)
    })

  /* ==================== 三、表格与关系型夹具（6 项） ==================== */

  /* 11 */
  reg('fixtures-table-csv', '类型化 CSV 数据夹具',
    '配置「列=id:int|name:text|score:float|active:bool|day:date|tag:enum:A|B|C;行数=1～200;种子=文本」，默认 8 行、种子 demo；列名以字母开头≤24 字符，最多 12 列；生成可复现的合成单元格并按 CSV 规则转义',
    '列=id:int|name:text|score:float|active:bool;行数=5;种子=demo', function (s) {
      var m = cfg(s, { '列': 'id:int|name:text|score:float|active:bool|day:date', '行数': '8', '种子': 'demo' }, ALIASES)
      var n = num(m, '行数', 1, 200, true)
      var r = rng(seedOf(m, 'demo') + '|table')
      var defs = m['列'].split('|').map(function (x) { return x.trim() })
      if (!defs.length || defs.length > 12) fail('列数须在 1～12 之间')
      var cols = defs.map(function (d) {
        var p = d.split(':')
        var name = p[0].trim(), type = (p[1] || '').trim()
        if (!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(name)) fail('列名须以字母开头，仅含字母、数字或下划线，不超过 24 字符：' + cut(name, 30))
        var allowed = ['int', 'float', 'text', 'bool', 'date']
        var enumVals = null
        if (type.indexOf('enum:') === 0) {
          enumVals = type.slice(5).split(',').map(function (x) { return x.trim() }).filter(Boolean)
          if (!enumVals.length || enumVals.length > 6) fail('列 ' + name + ' 的枚举取值须在 1～6 个之间')
          enumVals.forEach(function (v, i) { if (!/^[\w\u4e00-\u9fa5-]{1,20}$/.test(v)) fail('列 ' + name + ' 第 ' + (i + 1) + ' 个枚举值含非法字符或过长') })
        } else if (allowed.indexOf(type) === -1) fail('列 ' + name + ' 的类型不支持：' + cut(type, 30) + '（可用 int/float/text/bool/date/enum:值1,值2）')
        return { name: name, type: type, enums: enumVals }
      })
      var names = cols.map(function (c) { return c.name })
      if (new Set(names).size !== names.length) fail('列名存在重复')
      var out = [csvRow(names)]
      for (var i = 1; i <= n; i++) {
        var row = cols.map(function (c) {
          switch (c.type) {
            case 'int': return String(r.int(0, 1000))
            case 'float': return fmt(r.int(0, 10000) / 100, 2)
            case 'bool': return r.chance(0.5) ? 'true' : 'false'
            case 'date': return isoDay(r.int(0, 364))
            case 'text': return '样例-' + pad(i, 3) + '-' + pad(r.int(1, 99), 2)
            default: return r.pick(c.enums)
          }
        })
        out.push(csvRow(row))
      }
      return out.join('\n')
    })

  /* 12 */
  reg('fixtures-table-sparse', '稀疏宽表 CSV 夹具',
    '配置「行数=1～100;列数=2～20;填充率=0～1;种子=文本」（默认 12、8、0.3、sparse），输出带 col_1..col_n 表头的 CSV；空单元格比例约为 1-填充率，用于缺值与稀疏列解析测试，值均为合成占位文本',
    '行数=6;列数=6;填充率=0.4', function (s) {
      var m = cfg(s, { '行数': '12', '列数': '8', '填充率': '0.3', '种子': 'sparse' }, ALIASES)
      var rows = num(m, '行数', 1, 100, true), cols = num(m, '列数', 2, 20, true)
      var rate = num(m, '填充率', 0, 1, false)
      var r = rng(seedOf(m, 'sparse') + '|sparse')
      var head = []; for (var c = 1; c <= cols; c++) head.push('col_' + c)
      var out = [csvRow(head)]
      for (var i = 1; i <= rows; i++) {
        var line = []
        for (var j = 1; j <= cols; j++) line.push(r.chance(rate) ? 'v' + pad(i, 3) + '-' + pad(j, 2) : '')
        out.push(csvRow(line))
      }
      return out.join('\n')
    })

  /* 13 */
  reg('fixtures-table-long', '长表键值 JSONL 夹具',
    '配置「实体数=1～25;属性数=1～8;种子=文本」（默认 5、4、long），输出 JSON Lines：每行 {entity_id,attr,value,value_type}，实体标识为 ent-001 等合成值；按种子产生缺失属性与重复多值属性，用于 EAV/长表解析测试',
    '实体数=3;属性数=4;种子=long', function (s) {
      var m = cfg(s, { '实体数': '5', '属性数': '4', '种子': 'long' }, ALIASES)
      var ents = num(m, '实体数', 1, 25, true), attrs = num(m, '属性数', 1, 8, true)
      var r = rng(seedOf(m, 'long') + '|long')
      var out = []
      for (var i = 1; i <= ents; i++) {
        var id = 'ent-' + pad(i, 3)
        for (var j = 1; j <= attrs; j++) {
          if (r.chance(0.2)) continue
          var kind = r.int(0, 3)
          var val = kind === 0 ? r.int(0, 99) : (kind === 1 ? '样例-' + pad(j, 2) : (kind === 2 ? r.chance(0.5) : fmt(r.int(0, 999) / 10, 1)))
          var vt = kind === 0 ? 'int' : (kind === 1 ? 'text' : (kind === 2 ? 'bool' : 'float'))
          out.push({ entity_id: id, attr: 'attr_' + j, value: val, value_type: vt })
          if (r.chance(0.15)) out.push({ entity_id: id, attr: 'attr_' + j, value: '备选-' + pad(j, 2), value_type: 'text' })
        }
      }
      if (!out.length) fail('当前参数未生成任何记录，请增大实体数或属性数')
      return jsonLines(out)
    })

  /* 14 */
  reg('fixtures-table-relation', '主从关联表夹具',
    '配置「主表行数=1～50;从表每主行数=0～5;种子=文本」（默认 4、2、rel），以单独一行「---」分隔主表 CSV（parent_id,label,flag）与从表 CSV（child_id,parent_id,seq,amount）；外键可复现且主表行数≥2 时插入 1 条孤儿行用于外键校验测试',
    '主表行数=3;从表每主行数=2;种子=rel', function (s) {
      var m = cfg(s, { '主表行数': '4', '从表每主行数': '2', '种子': 'rel' }, ALIASES)
      var pn = num(m, '主表行数', 1, 50, true), cn = num(m, '从表每主行数', 0, 5, true)
      var r = rng(seedOf(m, 'rel') + '|rel')
      var parent = ['parent_id,label,flag']
      for (var i = 1; i <= pn; i++) parent.push(csvRow(['p-' + pad(i, 3), '主记录-' + pad(i, 3), r.chance(0.5) ? 'Y' : 'N']))
      var child = ['child_id,parent_id,seq,amount']
      var k = 0
      for (var p = 1; p <= pn; p++) {
        for (var j = 1; j <= cn; j++) {
          k++
          child.push(csvRow(['c-' + pad(k, 4), 'p-' + pad(p, 3), String(j), fmt(r.int(100, 99900) / 100, 2)]))
        }
      }
      if (pn >= 2) { k++; child.push(csvRow(['c-' + pad(k, 4), 'orphan-999', '1', '9.90'])) }
      return parent.join('\n') + '\n---\n' + child.join('\n')
    })

  /* 15 */
  reg('fixtures-table-pivot', '透视聚合源数据夹具',
    '配置「行数=1～100;指标数=1～4;种子=文本」（默认 12、2、pivot），输出 CSV：region（区域甲/乙/丙）、category（品类A/B/C）与 metric_1..metric_n；维度与数值按种子确定，刻意保留重复维度组合用于分组聚合与透视表测试',
    '行数=6;指标数=2;种子=pivot', function (s) {
      var m = cfg(s, { '行数': '12', '指标数': '2', '种子': 'pivot' }, ALIASES)
      var n = num(m, '行数', 1, 100, true), k = num(m, '指标数', 1, 4, true)
      var r = rng(seedOf(m, 'pivot') + '|pivot')
      var regions = ['区域甲', '区域乙', '区域丙'], cats = ['品类A', '品类B', '品类C']
      var head = ['region', 'category']; for (var j = 1; j <= k; j++) head.push('metric_' + j)
      var out = [csvRow(head)]
      for (var i = 0; i < n; i++) {
        var row = [r.pick(regions), r.pick(cats)]
        for (var h = 0; h < k; h++) row.push(String(r.int(1, 500)))
        out.push(csvRow(row))
      }
      return out.join('\n')
    })

  /* 16 */
  reg('fixtures-table-dirty', '异常结构 CSV 夹具',
    '配置「行数=1～40;种子=文本」（默认 8、dirty），输出故意含脏结构的 CSV 文本：重复表头、字段少列/多列、引号内逗号与双引号、引号内换行、前后空白、非数值 N/A 与空行；用于容错解析器与校验错误提示测试，不是规范 CSV',
    '行数=5;种子=dirty', function (s) {
      var m = cfg(s, { '行数': '8', '种子': 'dirty' }, ALIASES)
      var n = num(m, '行数', 1, 40, true)
      var r = rng(seedOf(m, 'dirty') + '|dirty')
      var out = ['seq,name,amount,seq,remark']
      for (var i = 1; i <= n; i++) {
        var mode = (i - 1) % 6
        if (mode === 0) out.push(csvRow([String(i), '样例-' + pad(i, 2), String(r.int(10, 999)), String(i), '含,逗号']))
        else if (mode === 1) out.push(String(i) + ',  空格名  ,N/A,' + String(i)) // 少一列且带空白与非法数值
        else if (mode === 2) out.push(csvRow([String(i), '带"双引号"和,逗号', '12.50', String(i), '正常']))
        else if (mode === 3) out.push(String(i) + ',多行"备注\n第二行",8.80,' + String(i) + ',extra,多余列')
        else if (mode === 4) out.push('')
        else out.push(csvRow([String(i), '样例-' + pad(i, 2), '999999999999999999999', String(i), '数值溢出']))
      }
      return out.join('\n')
    })

  /* ==================== 四、JSON 与嵌套结构（5 项） ==================== */

  /* 17 */
  reg('fixtures-json-nested', '嵌套 JSON 结构夹具',
    '配置「深度=1～6;分支数=1～3;种子=文本」（默认 3、2、nest），生成深度受控的嵌套对象/数组 JSON；节点数超过 250 即报中文错误，键名为 lvl1_k1 等合成标识，叶子含文本、整数、布尔与 null',
    '深度=3;分支数=2;种子=nest', function (s) {
      var m = cfg(s, { '深度': '3', '分支数': '2', '种子': 'nest' }, ALIASES)
      var depth = num(m, '深度', 1, 6, true), branch = num(m, '分支数', 1, 3, true)
      var r = rng(seedOf(m, 'nest') + '|nest')
      var count = 0
      function build (level, key) {
        if (++count > 250) fail('结构过大：节点数超过 250，请减小深度或分支数')
        if (level >= depth) {
          var t = r.int(0, 3)
          return t === 0 ? key + '-样例' : (t === 1 ? r.int(0, 999) : (t === 2 ? r.chance(0.5) : null))
        }
        if (level > 1 && r.chance(0.25)) {
          var arr = []
          for (var a = 0; a < Math.min(branch, 2); a++) arr.push(build(level + 1, key + '_a' + a))
          return arr
        }
        var obj = {}
        for (var i = 1; i <= branch; i++) obj['lvl' + level + '_k' + i] = build(level + 1, 'n' + level + 'k' + i)
        return obj
      }
      return JSON.stringify(build(1, 'root'), null, 2)
    })

  /* 18 */
  reg('fixtures-json-records', '对象数组记录夹具',
    '配置「记录数=1～100;缺失率=0～100;种子=文本」（默认 6、20、rec），输出 JSON 数组：每条含固定字段 id/sku/qty/price/active/created/note，id 恒为 rec-001 形式，其余字段按缺失率随机缺失、置 null 或发生类型漂移，用于 Schema 与反序列化容错测试',
    '记录数=4;缺失率=30;种子=rec', function (s) {
      var m = cfg(s, { '记录数': '6', '缺失率': '20', '种子': 'rec' }, ALIASES)
      var n = num(m, '记录数', 1, 100, true), miss = num(m, '缺失率', 0, 100, true) / 100
      var r = rng(seedOf(m, 'rec') + '|rec')
      var out = []
      for (var i = 1; i <= n; i++) {
        var rec = { id: 'rec-' + pad(i, 3) }
        if (!r.chance(miss)) rec.sku = 'SKU-' + pad(r.int(1, 500), 4)
        if (!r.chance(miss)) rec.qty = r.chance(miss * 0.4) ? String(r.int(1, 20)) : r.int(0, 50)
        if (!r.chance(miss)) rec.price = r.chance(0.5) ? fmt(r.int(100, 99900) / 100, 2) : null
        if (!r.chance(miss)) rec.active = r.chance(0.5)
        if (!r.chance(miss)) rec.created = isoDay(r.int(0, 365))
        if (r.chance(miss)) rec.note = r.chance(0.5) ? '样例备注' : ['标签甲', '标签乙']
        out.push(rec)
      }
      return JSON.stringify(out, null, 2)
    })

  /* 19 */
  reg('fixtures-json-polymorphic', '多态判别联合 JSONL 夹具',
    '配置「类型数=2～6;行数=1～80;种子=文本」（默认 3、9、poly），输出 JSON Lines：每行以 kind=kind_1..kind_n 作为判别字段，并按类型携带不同专属字段（value_a/value_b/value_c 等），用于 oneOf/判别联合反序列化测试',
    '类型数=3;行数=6;种子=poly', function (s) {
      var m = cfg(s, { '类型数': '3', '行数': '9', '种子': 'poly' }, ALIASES)
      var kinds = num(m, '类型数', 2, 6, true), n = num(m, '行数', 1, 80, true)
      var r = rng(seedOf(m, 'poly') + '|poly')
      var rows = []
      for (var i = 1; i <= n; i++) {
        var k = r.int(1, kinds)
        var rec = { id: 'poly-' + pad(i, 4), kind: 'kind_' + k }
        rec['field_' + k] = '样例-' + pad(k, 2) + '-' + pad(i, 3)
        rec['score_' + k] = fmt(r.int(0, 1000) / 10, 1)
        if (k % 2 === 0) rec.shared_flag = r.chance(0.5)
        else rec.shared_count = r.int(1, 9)
        rows.push(rec)
      }
      return jsonLines(rows)
    })

  /* 20 */
  reg('fixtures-json-special-keys', '特殊键名 JSON 夹具',
    '配置「组数=1～8」（默认 6），从固定 8 组特殊键名样例中按顺序取前 N 组输出 JSON 对象：含空键、点号、斜杠、数组下标、空格、波浪号、中文与表情键，值为 null/布尔/数字/数组/嵌套对象，用于 JSON Pointer 与路径解析测试；纯固定文本，可完全复现',
    '组数=6', function (s) {
      var m = cfg(s, { '组数': '6' }, ALIASES)
      var n = num(m, '组数', 1, 8, true)
      var pool = [
        ['', '空键名'], ['a.b', '含点号'], ['a/b', '含斜号'], ['a[0]', '含数组下标'],
        [' key ', '首尾空格'], ['~0', '波浪号'], ['中文键', '非 ASCII 键'], ['标签😀', '表情键']
      ]
      var values = [null, true, 42, ['样例', 0], { nested: '值' }, 3.14, false, []]
      var obj = {}
      for (var i = 0; i < n; i++) obj[pool[i][0]] = values[i]
      return JSON.stringify(obj, null, 2)
    })

  /* 21 */
  reg('fixtures-jsonl-stream', '混合质量 JSONL 流夹具',
    '配置「行数=1～100;坏行率=0～100;种子=文本」（默认 8、20、stream），输出 JSON Lines 文本流：合法记录 {seq,code,value} 与固定坏行（缺少括号、非法冒号、空行、超长字段）按种子混合，总行数不超过 120，单行不超过 1000 字符；用于流式解析器容错测试',
    '行数=6;坏行率=25;种子=stream', function (s) {
      var m = cfg(s, { '行数': '8', '坏行率': '20', '种子': 'stream' }, ALIASES)
      var n = num(m, '行数', 1, 100, true), bad = num(m, '坏行率', 0, 100, true) / 100
      var r = rng(seedOf(m, 'stream') + '|stream')
      var badLines = ['{seq:1,"code":"BROKEN"', '{"seq": , "value": 1}', '', '[1, 2, ', '{"seq":"' + 'x'.repeat(600) + '"}']
      var out = []
      for (var i = 1; i <= n; i++) {
        if (r.chance(bad)) out.push(r.pick(badLines))
        else out.push(JSON.stringify({ seq: i, code: 'C' + pad(r.int(0, 9), 2), value: r.int(0, 999) }))
      }
      return out.join('\n')
    })

  /* ==================== 五、模拟时序与事件（5 项） ==================== */

  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/
  function parseIso (s, label) {
    var m = ISO_RE.exec(String(s))
    if (!m) fail(label + ' 须为 ISO UTC 格式 YYYY-MM-DDTHH:MM:SSZ')
    var y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +m[6]
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) fail(label + ' 的日期或时刻超出有效范围')
    var ms = Date.UTC(y, mo - 1, d, h, mi, se)
    if (!Number.isFinite(ms)) fail(label + ' 超出可计算范围')
    return ms
  }

  /* 22 */
  reg('fixtures-timeseries-regular', '等间隔时序数值夹具',
    '配置「点数=2～300;步长秒=1～86400;起始时刻=YYYY-MM-DDTHH:MM:SSZ;种子=文本」（默认 12、60、2026-01-01T00:00:00Z、ts），输出 JSON Lines {ts,value}：确定性趋势加噪声，值保留 3 位小数，不读取当前时间',
    '点数=6;步长秒=300;种子=ts', function (s) {
      var m = cfg(s, { '点数': '12', '步长秒': '60', '起始时刻': '2026-01-01T00:00:00Z', '种子': 'ts' }, ALIASES)
      var n = num(m, '点数', 2, 300, true), step = num(m, '步长秒', 1, 86400, true)
      var start = parseIso(m['起始时刻'], '起始时刻')
      var r = rng(seedOf(m, 'ts') + '|regular')
      var base = r.int(20, 80), phase = r.int(0, 628) / 100
      var out = []
      for (var i = 0; i < n; i++) {
        var v = base + 5 * Math.sin(phase + i / 6) + (r.next() - 0.5) * 3
        out.push({ ts: isoFromMs(start + i * step * 1000), value: fmt(v, 3) })
      }
      return jsonLines(out)
    })

  /* 23 */
  reg('fixtures-timeseries-irregular', '乱序时间戳序列夹具',
    '配置「点数=2～200;种子=文本」（默认 10、irreg），输出 JSON Lines {event_id,ts,offset_sec}：以 2026-01-01T00:00:00Z 为基座，按种子生成重复时间戳、不等间隔与时间乱序，用于排序、去重与窗口聚合测试',
    '点数=8;种子=irreg', function (s) {
      var m = cfg(s, { '点数': '10', '种子': 'irreg' }, ALIASES)
      var n = num(m, '点数', 2, 200, true)
      var r = rng(seedOf(m, 'irreg') + '|irreg')
      var offsets = []
      for (var i = 0; i < n; i++) offsets.push(r.int(0, 3600))
      if (n >= 3) offsets[2] = offsets[1] // 刻意重复时间戳
      var out = []
      for (var j = 0; j < n; j++) {
        out.push({ event_id: 'evt-' + pad(j + 1, 4), ts: isoFromMs(BASE_TS + offsets[j] * 1000), offset_sec: offsets[j] })
      }
      return jsonLines(out)
    })

  /* 24 */
  reg('fixtures-events-session', '事件会话流夹具',
    '配置「会话数=1～30;每会话事件数=1～10;种子=文本」（默认 3、4、sess），输出 JSON Lines {session_id,actor,seq,ts,event,page}；actor 为 actor-001 等合成标识，事件类型限于 view/click/scroll/idle/submit，页面为 /p1../p5，不含真实用户信息',
    '会话数=2;每会话事件数=3;种子=sess', function (s) {
      var m = cfg(s, { '会话数': '3', '每会话事件数': '4', '种子': 'sess' }, ALIASES)
      var ns = num(m, '会话数', 1, 30, true), ne = num(m, '每会话事件数', 1, 10, true)
      var r = rng(seedOf(m, 'sess') + '|sess')
      var events = ['view', 'click', 'scroll', 'idle', 'submit']
      var out = []
      for (var i = 1; i <= ns; i++) {
        var t = BASE_TS + (i - 1) * 3600000 + r.int(0, 600) * 1000
        for (var j = 1; j <= ne; j++) {
          t += r.int(1, 90) * 1000
          out.push({
            session_id: 'ses-' + pad(i, 4), actor: 'actor-' + pad(i, 3), seq: j,
            ts: isoFromMs(t), event: r.pick(events), page: '/p' + r.int(1, 5)
          })
        }
      }
      return jsonLines(out)
    })

  /* 25 */
  reg('fixtures-schedule-ticks', '定时触发时刻序列夹具',
    '配置「间隔分钟=1～720;天数=1～30;起始时刻=YYYY-MM-DDTHH:MM:SSZ」（默认 15、2、2026-01-01T00:00:00Z），按固定窗口生成等间隔触发时刻 JSON Lines {序号,时刻UTC}，最多 500 行，超限报中文错误；不读取系统时钟',
    '间隔分钟=120;天数=2', function (s) {
      var m = cfg(s, { '间隔分钟': '15', '天数': '2', '起始时刻': '2026-01-01T00:00:00Z' }, ALIASES)
      var step = num(m, '间隔分钟', 1, 720, true), days = num(m, '天数', 1, 30, true)
      var start = parseIso(m['起始时刻'], '起始时刻')
      var total = Math.floor(days * 1440 / step)
      if (total > 500) fail('触发次数 ' + total + ' 超过 500 行上限，请增大间隔分钟或减小天数')
      var out = []
      for (var i = 0; i < total; i++) out.push({ 序号: i + 1, 时刻UTC: isoFromMs(start + i * step * 60000) })
      return jsonLines(out)
    })

  /* 26 */
  reg('fixtures-queue-metrics', '队列积压与延迟序列夹具',
    '配置「周期数=2～200;种子=文本」（默认 10、queue），输出 CSV：period,arrived,processed,backlog,p95_ms；backlog 按「上期积压+到达-处理」递推且处理量不超过积压+到达与容量 18，数值可复现，用于容量监控与图表测试',
    '周期数=6;种子=queue', function (s) {
      var m = cfg(s, { '周期数': '10', '种子': 'queue' }, ALIASES)
      var n = num(m, '周期数', 2, 200, true)
      var r = rng(seedOf(m, 'queue') + '|queue')
      var backlog = 0, out = ['period,arrived,processed,backlog,p95_ms']
      for (var i = 1; i <= n; i++) {
        var arrived = r.int(0, 22)
        var available = backlog + arrived
        var processed = Math.min(available, r.int(8, 18))
        backlog = available - processed
        out.push(csvRow([String(i), String(arrived), String(processed), String(backlog), String(r.int(15, 900))]))
      }
      return out.join('\n')
    })

  /* ==================== 六、异常数据与协议夹具（5 项） ==================== */

  /* 27 */
  reg('fixtures-anomaly-outliers', '数值离群点样本',
    '配置「点数=5～300;离群率=0～50;种子=文本」（默认 20、15、out），输出 CSV：seq,value,expected；基线为 100±5，按离群率注入尖峰、负值、极端值与重复值，expected 明确标出「正常」或离群类别，供异常检测算法与校验规则测试',
    '点数=10;离群率=20;种子=out', function (s) {
      var m = cfg(s, { '点数': '20', '离群率': '15', '种子': 'out' }, ALIASES)
      var n = num(m, '点数', 5, 300, true), rate = num(m, '离群率', 0, 50, true) / 100
      var r = rng(seedOf(m, 'out') + '|out')
      var kinds = [
        { tag: '离群（尖峰）', make: function () { return 500 + r.int(0, 500) } },
        { tag: '离群（负值）', make: function () { return -(r.int(10, 80)) } },
        { tag: '离群（极端值）', make: function () { return 1000000 + r.int(0, 999) } },
        { tag: '离群（零值）', make: function () { return 0 } }
      ]
      var out = ['seq,value,expected']
      for (var i = 1; i <= n; i++) {
        if (r.chance(rate)) {
          var k = r.pick(kinds)
          out.push(csvRow([String(i), fmt(k.make(), 1), k.tag]))
        } else {
          out.push(csvRow([String(i), fmt(95 + r.next() * 10, 1), '正常']))
        }
      }
      return out.join('\n')
    })

  /* 28 */
  reg('fixtures-anomaly-types', '字段类型漂移 JSONL 夹具',
    '配置「行数=1～100;种子=文本」（默认 8、types），输出 JSON Lines {seq,mixed,期望类型}：mixed 字段从整数、小数、数字字符串、中文文本、布尔、null、数组、对象、空字符串中等概率抽取，用于类型校验与反序列化容错测试',
    '行数=6;种子=types', function (s) {
      var m = cfg(s, { '行数': '8', '种子': 'types' }, ALIASES)
      var n = num(m, '行数', 1, 100, true)
      var r = rng(seedOf(m, 'types') + '|types')
      var pool = [
        { v: 42, t: 'int' }, { v: 3.14, t: 'float' }, { v: '42', t: 'string' },
        { v: '样例文本', t: 'string' }, { v: true, t: 'boolean' }, { v: false, t: 'boolean' },
        { v: null, t: 'null' }, { v: [1, 2], t: 'array' }, { v: { k: 'v' }, t: 'object' }, { v: '', t: 'string' }
      ]
      var out = []
      for (var i = 1; i <= n; i++) {
        var p = r.pick(pool)
        out.push({ seq: i, mixed: p.v, 期望类型: p.t })
      }
      return jsonLines(out)
    })

  /* 29 */
  reg('fixtures-encoding-unicode', 'Unicode 文本边界夹具',
    '配置「组数=1～10」（默认 6），从固定 10 组合成文本中按顺序取前 N 组输出 JSON Lines {场景,文本,说明}：覆盖 ASCII、中文、表情、组合重音、零宽字符、RTL 文字、全角数字、BOM、代理对与制表符；均不含真实身份内容，JSON 转义由 JSON.stringify 保证',
    '组数=6', function (s) {
      var m = cfg(s, { '组数': '6' }, ALIASES)
      var n = num(m, '组数', 1, 10, true)
      var pool = [
        { 场景: 'ASCII 可见', 文本: 'Abc 0123 !@#', 说明: '基本拉丁字符与标点' },
        { 场景: '中文常用', 文本: '样例测试文本', 说明: 'CJK 基本区' },
        { 场景: '表情符号', 文本: 'A😀B🚀', 说明: '非 BMP 码点，UTF-16 代理对' },
        { 场景: '组合重音', 文本: 'e\u0301a\u0300', 说明: '基字符加组合附加符' },
        { 场景: '零宽字符', 文本: 'a\u200Bb\u200Dc', 说明: '不可见格式字符' },
        { 场景: 'RTL 文字', 文本: 'abc \u05D0\u05D1\u05D2 def', 说明: '双向文本混合' },
        { 场景: '全角数字', 文本: '１２３ＡＢＣ', 说明: '全角与半角对照' },
        { 场景: 'BOM 前缀', 文本: '\uFEFF样例', 说明: 'U+FEFF 字节序标记' },
        { 场景: '混排代理对', 文本: '甲👩‍💻乙', 说明: 'ZWJ 连接的表情序列' },
        { 场景: '制表与空白', 文本: 'a\tb  c', 说明: '制表符与连续空格' }
      ]
      return jsonLines(pool.slice(0, n))
    })

  /* 30 */
  reg('fixtures-http-responses', '模拟 HTTP 响应夹具',
    '配置「条数=1～80;种子=文本」（默认 8、http），输出 JSON Lines {method,status,path,host,client_ip,content_type,body_bytes,duration_ms}；状态码覆盖 2xx/3xx/4xx/5xx，主机固定 example.com，客户端 IP 采用 RFC 5737 文档保留网段 192.0.2.x，不含令牌或真实凭证',
    '条数=5;种子=http', function (s) {
      var m = cfg(s, { '条数': '8', '种子': 'http' }, ALIASES)
      var n = num(m, '条数', 1, 80, true)
      var r = rng(seedOf(m, 'http') + '|http')
      var methods = ['GET', 'POST', 'PUT', 'DELETE']
      var statuses = [200, 201, 204, 301, 400, 401, 403, 404, 429, 500, 502, 503]
      var paths = ['/api/v1/items', '/api/v1/items/' + '101', '/health', '/docs/index', '/api/v1/search']
      var out = []
      for (var i = 1; i <= n; i++) {
        out.push({
          method: r.pick(methods), status: r.pick(statuses), path: r.pick(paths),
          host: 'example.com', client_ip: '192.0.2.' + r.int(1, 254),
          content_type: 'application/json', body_bytes: r.int(0, 4096), duration_ms: r.int(1, 2000)
        })
      }
      return jsonLines(out)
    })

  /* 31 */
  reg('fixtures-config-formats', '多格式等价配置夹具',
    '配置「字段数=1～20;格式=json|ini|yaml|all;种子=文本」（默认 5、all、cfg），先生成一组合成配置键 key_1..key_n（值为整数、布尔或「样例-N」文本），再按所选格式输出；选择 all 时用「--- <格式>」分隔三段，便于解析器对照测试',
    '字段数=3;格式=all;种子=cfg', function (s) {
      var m = cfg(s, { '字段数': '5', '格式': 'all', '种子': 'cfg' }, ALIASES)
      var n = num(m, '字段数', 1, 20, true)
      var fmtKey = m['格式']
      if (['json', 'ini', 'yaml', 'all'].indexOf(fmtKey) === -1) fail('格式只能是 json、ini、yaml 或 all')
      var r = rng(seedOf(m, 'cfg') + '|cfg')
      var obj = {}
      for (var i = 1; i <= n; i++) {
        var t = r.int(0, 2)
        obj['key_' + i] = t === 0 ? r.int(1, 999) : (t === 1 ? r.chance(0.5) : '样例-' + pad(i, 2))
      }
      var render = function (kind) {
        if (kind === 'json') return JSON.stringify(obj, null, 2)
        var lines = []
        if (kind === 'ini') lines.push('[app]')
        Object.keys(obj).forEach(function (k) {
          var v = obj[k]
          lines.push(kind === 'ini' ? k + '=' + String(v) : k + ': ' + String(v))
        })
        return lines.join('\n')
      }
      var formats = fmtKey === 'all' ? ['json', 'ini', 'yaml'] : [fmtKey]
      return formats.map(function (f) { return '--- ' + f + '\n' + render(f) }).join('\n\n')
    })

  /* 32 */
  reg('fixtures-api-mock', 'API 模拟响应集合',
    '配置「资源数=1～10;每资源条数=1～20;种子=文本」（默认 3、3、api），输出 JSON 对象 {meta,resources}：每个资源含 list（total/page/items）与 detail 结构，标识为 res-001 等合成值，总条目数超过 100 报中文错误；不含真实用户或业务数据',
    '资源数=2;每资源条数=2;种子=api', function (s) {
      var m = cfg(s, { '资源数': '3', '每资源条数': '3', '种子': 'api' }, ALIASES)
      var nr = num(m, '资源数', 1, 10, true), ni = num(m, '每资源条数', 1, 20, true)
      if (nr * ni > 100) fail('条目总数超过 100 上限，请减小资源数或每资源条数')
      var r = rng(seedOf(m, 'api') + '|api')
      var resources = []
      for (var a = 1; a <= nr; a++) {
        var items = []
        for (var b = 1; b <= ni; b++) {
          items.push({ id: 'res-' + pad((a - 1) * ni + b, 3), name: '样例资源-' + pad(b, 2), score: r.int(0, 100) })
        }
        resources.push({
          resource: 'resource_' + a,
          list: { total: ni, page: 1, items: items },
          detail: items[0]
        })
      }
      return JSON.stringify({ meta: { source: 'fixtures-api-mock', deterministic: true }, resources: resources }, null, 2)
    })

  /* 33 */
  reg('fixtures-webhook-envelopes', 'Webhook 事件信封夹具',
    '配置「事件数=1～60;种子=文本」（默认 5、hook），输出 JSON Lines 事件信封 {event_id,type,created_at,signature_placeholder,data}；签名字段固定为 <SYNTHETIC_SIGNATURE> 占位符而非真实签名，事件类型为 item.created/item.updated/item.deleted，时间从 2026-01-01T00:00:00Z 起算',
    '事件数=4;种子=hook', function (s) {
      var m = cfg(s, { '事件数': '5', '种子': 'hook' }, ALIASES)
      var n = num(m, '事件数', 1, 60, true)
      var r = rng(seedOf(m, 'hook') + '|hook')
      var types = ['item.created', 'item.updated', 'item.deleted']
      var out = []
      for (var i = 1; i <= n; i++) {
        out.push({
          event_id: 'evt-' + pad(i, 5),
          type: r.pick(types),
          created_at: isoFromMs(BASE_TS + (i - 1) * 60000),
          signature_placeholder: '<SYNTHETIC_SIGNATURE>',
          data: { object_id: 'obj-' + pad(r.int(1, 999), 4), status: 'synthetic', amount: fmt(r.int(0, 9999) / 100, 2) }
        })
      }
      return jsonLines(out)
    })

  /* 34 */
  reg('fixtures-regex-cases', '正则匹配语料夹具',
    '输入「模式=正则表达式」或直接粘贴模式（留空默认 [A-Za-z0-9_-]{3,8}，长度不超过 80，禁止嵌套量词与连续量词以防灾难性回溯），对固定 18 条合成语料按完全匹配（自动包裹 ^(?:...)$）判定，输出 TSV「文本\\t期望」；文本不含制表符与真实个人信息',
    '模式=[A-Za-z0-9_-]{3,8}', function (s) {
      var raw = text(s).trim()
      if (!raw) raw = '[A-Za-z0-9_-]{3,8}'
      var pat = /^模式\s*=/i.test(raw) ? raw.replace(/^模式\s*=/i, '').trim() : raw
      if (!pat) fail('模式不能为空')
      if (pat.length > 80) fail('模式长度不能超过 80 个字符')
      if (/[+*?][+*?]/.test(pat) || /\([^()]*[+*][^()]*\)[+*?]/.test(pat)) fail('模式含嵌套或连续量词，可能引发灾难性回溯，已拒绝')
      var re
      try { re = new RegExp('^(?:' + pat + ')$') } catch (e) { fail('正则表达式无效，请检查语法：' + e.message) }
      var corpus = [
        '', 'abc', 'abc123', 'A_b-9', '12', '中文', '样例文本', 'a b', 'a.b', 'a/b',
        'a,b', 'name@example.com', '192.0.2.1', 'item-001', 'UPPER_CASE', '---', '0', '😀'
      ]
      return corpus.map(function (v) { return v + '\t' + (re.test(v) ? '匹配' : '不匹配') }).join('\n')
    })

  /* 35 */
  reg('fixtures-graph-nodes', '图节点与边夹具',
    '配置「节点数=2～40;边数=0～120;种子=文本」（默认 8、12、graph），输出 JSON 对象 {nodes,edges}：节点为 n01..nNN，边含 from/to/weight；最后一个节点保留为孤立节点，边数≥1 时含 1 条自环，边数≥2 时含 1 条重复边，用于图遍历、环检测与去重测试；边数超过上限报中文错误',
    '节点数=6;边数=8;种子=graph', function (s) {
      var m = cfg(s, { '节点数': '8', '边数': '12', '种子': 'graph' }, ALIASES)
      var nn = num(m, '节点数', 2, 40, true), ne = num(m, '边数', 0, 120, true)
      var r = rng(seedOf(m, 'graph') + '|graph')
      var nodes = []
      for (var i = 1; i <= nn; i++) nodes.push({ id: 'n' + pad(i, 2), weight: r.int(1, 9) })
      var edges = []
      for (var j = 0; j < ne; j++) {
        if (j === 0) { edges.push({ from: 'n01', to: 'n01', weight: 1, 标注: '自环' }); continue }
        var a = 'n' + pad(r.int(1, nn - 1), 2), b = 'n' + pad(r.int(1, nn - 1), 2)
        edges.push({ from: a, to: b, weight: r.int(1, 100) })
      }
      if (ne >= 2) {
        var prev = edges[ne - 2]
        edges[ne - 1] = { from: prev.from, to: prev.to, weight: prev.weight, 标注: '重复边' }
      }
      return JSON.stringify({ nodes: nodes, edges: edges }, null, 2)
    })

  /* ==================== Node 自测：示例、可复现性与边界 ==================== */

  if (typeof module !== 'undefined' && module.exports) module.exports = { tools: registry }
  if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) {
    var assert = require('node:assert/strict')
    assert.equal(registry.length, 35, '工具数量应为 35')
    assert.equal(new Set(registry.map(function (t) { return t.id })).size, 35, '工具 id 应唯一')
    assert.equal(new Set(registry.map(function (t) { return t.name })).size, 35, '工具名称应唯一')
    assert(/[\u4e00-\u9fa5]/.test('中文错误校验'))
    var checked = 0
    registry.forEach(function (t) {
      assert.equal(t.cat, 'dev', t.id)
      assert(t.desc && t.sample, t.id)
      assert.deepEqual(Object.keys(t.actions), ['生成'], t.id)
      var fn = t.actions['生成']
      var a = fn(t.sample)
      var b = fn(t.sample)
      assert.equal(typeof a, 'string', t.id)
      assert(a.trim().length > 0, t.id)
      assert.equal(a, b, t.id + ' 应可复现')
      assert(!/NaN|Infinity/.test(a), t.id)
      assert(a.length <= MAX_OUT && a.split('\n').length <= MAX_LINES, t.id)
      assert.throws(function () { fn(123) }, /输入必须是文本/, t.id)
      if (t.id !== 'fixtures-regex-cases') assert.throws(function () { fn('不存在参数=1') }, /[\u4e00-\u9fa5]/, t.id)
      assert.throws(function () { fn('a'.repeat(MAX_INPUT + 1)) }, /输入过长/, t.id)
      checked++
    })

    function run (id, s) {
      var t = registry.find(function (x) { return x.id === id })
      assert(t, '未找到工具 ' + id)
      return t.actions['生成'](s)
    }
    function bad (id, s, re) {
      assert.throws(function () { run(id, s) }, function (err) {
        return err instanceof Error && /[\u4e00-\u9fa5]/.test(err.message) && (!re || re.test(err.message))
      }, id + ' ' + s)
    }

    // 边界与具体输出断言
    var bi = JSON.parse(run('fixtures-boundary-int', '下界=1;上界=10'))
    assert(bi.some(function (x) { return x.值 === 0 && x.预期 === '越界' }))
    assert(bi.some(function (x) { return x.值 === 11 && x.预期 === '越界' }))
    bad('fixtures-boundary-int', '下界=10;上界=1', /下界不能大于上界/)
    bad('fixtures-boundary-int', '下界=abc', /有效数字/)
    assert.equal(run('fixtures-boundary-float', '位数=2').split('\n').length, 10)
    bad('fixtures-boundary-float', '位数=7', /0～6/)
    var bs = run('fixtures-boundary-string', '最小=2;最大=6;字符集=cn').split('\n').map(JSON.parse)
    assert(bs.every(function (x) { return x.样本.length === x.长度 }))
    bad('fixtures-boundary-string', '最小=9;最大=3', /不能大于/)
    bad('fixtures-boundary-string', '字符集=latin', /字符集/)
    var bd = run('fixtures-boundary-date', '年份=2024;数量=6').split('\n').map(JSON.parse)
    assert(bd.some(function (x) { return x.日期 === '2024-02-29' && x.预期 === '合法' }))
    assert(JSON.parse(run('fixtures-boundary-date', '年份=2023;数量=4').split('\n')[3]).预期 === '非法')
    bad('fixtures-boundary-date', '年份=1969', /1970～2100/)
    assert.equal(run('fixtures-boundary-array', '上限=4;前缀=sample').split('\n').length, 6)
    bad('fixtures-boundary-array', '前缀=1bad', /前缀/)

    var pw = run('fixtures-pairwise', 'os=linux|win\nbrowser=chrome|firefox|safari\nmode=fast|safe')
    assert.match(pw, /生成 6 条组合，两两覆盖 16\/16（100%）/)
    bad('fixtures-pairwise', 'a=1|2\n' + 'b=1|2\nc=1|2\nd=1|2\ne=1|2\nf=1|2\ng=1|2', /不能超过 6/)
    bad('fixtures-pairwise', 'badline', /因子名=/)
    assert.equal(run('fixtures-cartesian', 'a=1|2\nb=x|y').split('\n').length, 6)
    bad('fixtures-cartesian', 'a=' + Array.from({ length: 7 }, function (_, i) { return i }).join('|'), /1～6/)
    assert.match(run('fixtures-orthogonal', '因子数=4;水平数=2'), /L8\(2\^7\)/)
    assert.match(run('fixtures-orthogonal', '因子数=3;水平数=3'), /L9\(3\^4\)/)
    bad('fixtures-orthogonal', '因子数=5;水平数=3', /最多支持 4/)
    assert.equal(run('fixtures-decision-table', '条件数=3').split('\n').length, 10)
    bad('fixtures-decision-table', '阈值=4', /不能大于/)
    assert.equal(run('fixtures-state-machine', '草稿,待审').split('\n').length, 4)
    bad('fixtures-state-machine', '甲,甲', /重复/)
    bad('fixtures-state-machine', '甲', /2～8/)

    assert.equal(run('fixtures-table-csv', '列=id:int|name:text;行数=3;种子=x').split('\n').length, 4)
    bad('fixtures-table-csv', '列=id:unknown', /类型不支持/)
    bad('fixtures-table-csv', '行数=201', /1～200/)
    assert.equal(run('fixtures-table-sparse', '行数=4;列数=5;填充率=0.5').split('\n').length, 5)
    bad('fixtures-table-sparse', '填充率=1.5', /0～1/)
    assert(run('fixtures-table-long', '实体数=2;属性数=2').includes('entity_id'))
    bad('fixtures-table-long', '实体数=26', /1～25/)
    assert(run('fixtures-table-relation', '主表行数=2;从表每主行数=1').includes('orphan-999'))
    assert.equal(run('fixtures-table-relation', '主表行数=2;从表每主行数=0').split('---').length, 2)
    bad('fixtures-table-relation', '从表每主行数=6', /0～5/)
    assert(run('fixtures-table-pivot', '行数=3;指标数=2').startsWith('region,category,metric_1,metric_2'))
    bad('fixtures-table-pivot', '指标数=5', /1～4/)
    assert(run('fixtures-table-dirty', '行数=4').includes('N/A'))
    bad('fixtures-table-dirty', '行数=41', /1～40/)

    var nested = JSON.parse(run('fixtures-json-nested', '深度=3;分支数=2'))
    assert(nested && typeof nested === 'object')
    bad('fixtures-json-nested', '深度=6;分支数=3', /节点数超过/)
    bad('fixtures-json-nested', '深度=7', /1～6/)
    var recs = JSON.parse(run('fixtures-json-records', '记录数=3;缺失率=0'))
    assert.equal(recs.length, 3)
    assert(recs[0].sku && recs[0].active !== undefined)
    bad('fixtures-json-records', '缺失率=101', /0～100/)
    assert(run('fixtures-json-polymorphic', '类型数=2;行数=3').split('\n').every(function (l) { return JSON.parse(l).kind.startsWith('kind_') }))
    bad('fixtures-json-polymorphic', '类型数=1', /2～6/)
    var sk = JSON.parse(run('fixtures-json-special-keys', '组数=8'))
    assert(Object.prototype.hasOwnProperty.call(sk, '') && Object.prototype.hasOwnProperty.call(sk, 'a/b'))
    bad('fixtures-json-special-keys', '组数=9', /1～8/)
    assert(run('fixtures-jsonl-stream', '行数=4;坏行率=0').split('\n').every(function (l) { return JSON.parse(l).seq > 0 }))
    assert(run('fixtures-jsonl-stream', '行数=10;坏行率=100').split('\n').length === 10)
    bad('fixtures-jsonl-stream', '行数=101', /1～100/)

    var ts = run('fixtures-timeseries-regular', '点数=4;步长秒=60;起始时刻=2026-01-01T00:00:00Z').split('\n').map(JSON.parse)
    assert.equal(ts[0].ts, '2026-01-01T00:00:00Z')
    assert.equal(ts[1].ts, '2026-01-01T00:01:00Z')
    bad('fixtures-timeseries-regular', '起始时刻=2026-01-01', /ISO UTC/)
    var ir = run('fixtures-timeseries-irregular', '点数=4').split('\n').map(JSON.parse)
    assert.equal(ir[1].offset_sec, ir[2].offset_sec)
    bad('fixtures-timeseries-irregular', '点数=201', /2～200/)
    var sess = run('fixtures-events-session', '会话数=2;每会话事件数=2').split('\n').map(JSON.parse)
    assert.equal(sess.length, 4)
    assert(sess[0].actor.startsWith('actor-'))
    bad('fixtures-events-session', '每会话事件数=11', /1～10/)
    assert.equal(run('fixtures-schedule-ticks', '间隔分钟=720;天数=1').split('\n').length, 2)
    bad('fixtures-schedule-ticks', '间隔分钟=1;天数=30', /超过 500/)
    var q = run('fixtures-queue-metrics', '周期数=5').split('\n').slice(1).map(function (l) { return l.split(',').map(Number) })
    q.forEach(function (row, i) {
      var prev = i ? q[i - 1][3] : 0
      assert.equal(row[3], prev + row[1] - row[2], '队列递推应一致')
    })
    bad('fixtures-queue-metrics', '周期数=201', /2～200/)

    var ao = run('fixtures-anomaly-outliers', '点数=10;离群率=50').split('\n').slice(1)
    assert(ao.some(function (l) { return l.includes('离群') }) && ao.some(function (l) { return l.endsWith(',正常') }))
    bad('fixtures-anomaly-outliers', '离群率=51', /0～50/)
    var at = run('fixtures-anomaly-types', '行数=5').split('\n').map(JSON.parse)
    assert.equal(at.length, 5)
    assert(at.every(function (r) { return r.期望类型 }))
    bad('fixtures-anomaly-types', '行数=101', /1～100/)
    assert.equal(run('fixtures-encoding-unicode', '组数=10').split('\n').length, 10)
    assert(JSON.parse(run('fixtures-encoding-unicode', '组数=1')).文本.includes('Abc'))
    bad('fixtures-encoding-unicode', '组数=11', /1～10/)
    var http = run('fixtures-http-responses', '条数=5').split('\n').map(JSON.parse)
    assert(http.every(function (r) { return r.host === 'example.com' && /^192\.0\.2\./.test(r.client_ip) }))
    bad('fixtures-http-responses', '条数=81', /1～80/)
    var cf = run('fixtures-config-formats', '字段数=3;格式=all')
    assert(cf.includes('--- json') && cf.includes('--- ini') && cf.includes('--- yaml'))
    assert.equal(JSON.parse(cf.split('--- json\n')[1].split('\n--- ini')[0]).key_1 !== undefined, true)
    bad('fixtures-config-formats', '格式=xml', /json/)
    var api = JSON.parse(run('fixtures-api-mock', '资源数=2;每资源条数=3'))
    assert.equal(api.resources.length, 2)
    assert.equal(api.resources[0].list.total, 3)
    bad('fixtures-api-mock', '资源数=10;每资源条数=11', /超过 100/)
    var hooks = run('fixtures-webhook-envelopes', '事件数=3').split('\n').map(JSON.parse)
    assert(hooks.every(function (h) { return h.signature_placeholder === '<SYNTHETIC_SIGNATURE>' }))
    bad('fixtures-webhook-envelopes', '事件数=61', /1～60/)
    var rx = run('fixtures-regex-cases', '模式=[A-Za-z0-9_-]{3,8}').split('\n')
    assert.equal(rx.length, 18)
    assert(rx.includes('abc123\t匹配') && rx.includes('中文\t不匹配'))
    bad('fixtures-regex-cases', '模式=(a+)+', /灾难性回溯/)
    bad('fixtures-regex-cases', '模式=[', /无效/)
    var g = JSON.parse(run('fixtures-graph-nodes', '节点数=6;边数=8'))
    assert.equal(g.nodes.length, 6)
    assert.equal(g.edges.length, 8)
    assert(g.edges.some(function (e) { return e.标注 === '自环' }))
    assert(g.edges.some(function (e) { return e.标注 === '重复边' }))
    assert(g.edges.every(function (e) { return e.from !== 'n06' && e.to !== 'n06' }))
    bad('fixtures-graph-nodes', '边数=121', /0～120/)

    console.log('fixtures.js 自测通过：' + checked + ' 个工具，示例、可复现性、边界与中文错误均校验通过')
  }
})();
