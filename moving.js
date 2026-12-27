/* moving.js - 家庭搬家、物品清单核对、分箱标签、拆包清点、家庭资产借还与维护记录工具（40 项）
 * 依赖全局 add(id, 分类, 名称, 参数说明, 示例, 动作表)；经典脚本 IIFE，离线运行，不联网。
 * 分类统一为 life，id 统一为 moving-*。直接运行 node moving.js 时会执行全部示例与边界自测。
 * 范围仅限家庭内部记录、清单核对与算术汇总，不涉及包装结构、仓储装载、家具排布或专业建议。
 */
;(function () {
  'use strict'

  const root = typeof globalThis !== 'undefined' ? globalThis : this
  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module
  const TESTS = isMain ? [] : null
  if (isMain) {
    root.add = function (id, cat, name, desc, sample, actions) {
      TESTS.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions })
    }
  }

  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
  const DAY_MS = 86400000
  const MAX_DAY = toDay(2100, 12, 31)

  function fail(msg) { throw Error(msg) }

  function finite(x, name) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(name + '必须是有限数字')
    return x
  }

  function range(x, name, min, max) {
    finite(x, name)
    if (!(x >= min && x <= max)) fail(name + '必须在 ' + min + ' 到 ' + max + ' 之间')
    return x
  }

  function int(x, name, min, max) {
    finite(x, name)
    if (!Number.isInteger(x) || x < min || x > max) fail(name + '必须为 ' + min + ' 到 ' + max + ' 之间的整数')
    return x
  }

  function numField(token, name) {
    const s = String(token == null ? '' : token).trim()
    if (!NUM_RE.test(s) || !Number.isFinite(+s)) fail(name + '「' + (s || '空') + '」不是有效数字')
    return +s
  }

  function splitTokens(s, n, hint) {
    if (typeof s !== 'string') fail('请输入文本，用逗号分隔各项')
    const parts = s.split(/[,，]/).map(x => x.trim())
    if (parts.length !== n) fail('需要 ' + n + ' 项（用逗号分隔）' + (hint ? '，格式为：' + hint : '') + '，当前为 ' + parts.length + ' 项')
    return parts
  }

  function numArgs(s, n) {
    return splitTokens(s, n).map((t, i) => {
      if (!NUM_RE.test(t) || !Number.isFinite(+t)) fail('第 ' + (i + 1) + ' 项「' + (t || '空') + '」不是有效数字')
      return +t
    })
  }

  function textLines(s, maxChars, maxLines) {
    if (typeof s !== 'string') fail('请输入文本')
    if (s.length > maxChars) fail('输入过长，请控制在 ' + maxChars + ' 个字符以内')
    const raw = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim())
    while (raw.length && raw[0] === '') raw.shift()
    while (raw.length && raw[raw.length - 1] === '') raw.pop()
    if (!raw.length) fail('输入为空，请按示例格式填写')
    if (raw.length > maxLines) fail('行数过多，最多支持 ' + maxLines + ' 行')
    return raw
  }

  function dataLines(s, maxChars, maxLines) {
    return textLines(s, maxChars, maxLines).map((text, i) => {
      if (!text) fail('第 ' + (i + 1) + ' 行是空行，请删除段内空行')
      return { no: i + 1, text: text }
    })
  }

  function sectionTwo(s, maxChars, maxLines) {
    if (typeof s !== 'string') fail('请输入文本')
    if (s.length > maxChars) fail('输入过长，请控制在 ' + maxChars + ' 个字符以内')
    const raw = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim())
    while (raw.length && raw[0] === '') raw.shift()
    while (raw.length && raw[raw.length - 1] === '') raw.pop()
    if (!raw.length) fail('输入为空，请按示例格式填写两段内容')
    if (raw.length > maxLines) fail('行数过多，最多支持 ' + maxLines + ' 行（含分隔空行）')
    const groups = [[]]
    for (const line of raw) {
      if (!line) {
        if (groups[groups.length - 1].length) groups.push([])
      } else groups[groups.length - 1].push(line)
    }
    if (groups.length !== 2) fail('请用且仅用一个空行分隔两段（每段不能为空，段内不要留空行）')
    return groups
  }

  function fieldsOf(text, n, where) {
    const f = text.split(/[,，]/).map(x => x.trim())
    if (f.length !== n) fail(where + '应有 ' + n + ' 项（用逗号分隔），实际为 ' + f.length + ' 项')
    return f
  }

  function nameField(token, label, max) {
    const s = String(token == null ? '' : token).trim()
    const limit = max == null ? 24 : max
    if (!s) fail(label + '不能为空')
    if (s.length > limit) fail(label + '「' + s.slice(0, 12) + '…」过长，请控制在 ' + limit + ' 个字符以内')
    if (/[\u0000-\u001f\u007f]/.test(s)) fail(label + '包含控制字符')
    return s
  }

  function codeField(token, label, max) {
    const s = String(token == null ? '' : token).trim()
    const limit = max == null ? 16 : max
    if (!s) fail(label + '不能为空')
    if (!/^[A-Za-z0-9_-]+$/.test(s)) fail(label + '「' + s + '」只能包含字母、数字、-、_')
    if (s.length > limit) fail(label + '「' + s + '」过长，请控制在 ' + limit + ' 个字符以内')
    return s
  }

  function enumField(token, label, allowed) {
    const s = String(token == null ? '' : token).trim()
    if (allowed.indexOf(s) < 0) fail(label + '「' + (s || '空') + '」无效，只能是：' + allowed.join('、'))
    return s
  }

  function yesNo(token, label) {
    return enumField(token, label, ['是', '否'])
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果无效，请检查输入范围')
    let s = x.toFixed(d == null ? 2 : d)
    if (/^-0(?:\.0+)?$/.test(s)) s = s.slice(1)
    return String(Number(s))
  }

  function fixed(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果无效，请检查输入范围')
    const s = x.toFixed(d)
    return /^-0(?:\.0+)?$/.test(s) ? s.slice(1) : s
  }

  function money(cents) {
    if (typeof cents !== 'number' || !Number.isFinite(cents)) fail('金额计算结果无效')
    const n = Math.round(cents)
    const neg = n < 0
    const a = Math.abs(n)
    return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0')
  }

  function centsOf(x, name, maxYuan) {
    finite(x, name)
    if (x < 0) fail(name + '不能为负数')
    if (x > maxYuan) fail(name + '不能超过 ' + maxYuan + ' 元')
    const c = x * 100
    const r = Math.round(c)
    if (Math.abs(c - r) > 1e-6) fail(name + '最多保留两位小数')
    return r
  }

  function yuanField(token, name, maxYuan) {
    const s = String(token == null ? '' : token).trim()
    if (!NUM_RE.test(s) || !Number.isFinite(+s)) fail(name + '「' + (s || '空') + '」不是有效金额')
    return centsOf(+s, name, maxYuan)
  }

  function weightUnits(token, label) {
    const s = String(token == null ? '' : token).trim()
    if (!/^\d+(?:\.\d{1,3})?$/.test(s)) fail(label + '「' + (s || '空') + '」须为大于 0 且最多三位小数的数字')
    const p = s.split('.')
    const units = BigInt(p[0]) * 1000n + BigInt(((p[1] || '') + '000').slice(0, 3))
    if (units <= 0n) fail(label + '必须大于 0')
    if (units > 1000000000n) fail(label + '不能超过 1000000')
    return units
  }

  function up(x) { return Math.ceil(x - 1e-12 * Math.max(1, Math.abs(x))) }

  function pad(n, w) {
    let s = String(n)
    while (s.length < w) s = '0' + s
    return s
  }

  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 }
  function monthDays(y, m) {
    if (m === 2) return isLeap(y) ? 29 : 28
    return (m === 4 || m === 6 || m === 9 || m === 11) ? 30 : 31
  }
  function toDay(y, m, d) { return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS) }

  function dateFromDay(n) {
    const dt = new Date(n * DAY_MS)
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate()
    return { y: y, m: m, d: d, day: n, text: pad(y, 4) + '-' + pad(m, 2) + '-' + pad(d, 2) }
  }

  function parseDate(token, label) {
    const s = String(token == null ? '' : token).trim()
    const m = DATE_RE.exec(s)
    if (!m) fail(label + '「' + (s || '空') + '」不是有效日期，格式应为 YYYY-MM-DD')
    const y = +m[1], mo = +m[2], d = +m[3]
    if (y < 1900 || y > 2100) fail(label + '须在 1900-01-01 到 2100-12-31 之间')
    if (mo < 1 || mo > 12 || d < 1 || d > monthDays(y, mo)) fail(label + '「' + s + '」不是真实存在的日期')
    return { y: y, m: mo, d: d, day: toDay(y, mo, d), text: pad(y, 4) + '-' + pad(mo, 2) + '-' + pad(d, 2) }
  }

  function addMonths(date, months) {
    const total = date.y * 12 + (date.m - 1) + months
    const y = Math.floor(total / 12), m = total - y * 12 + 1
    const d = Math.min(date.d, monthDays(y, m))
    return { y: y, m: m, d: d, day: toDay(y, m, d), text: pad(y, 4) + '-' + pad(m, 2) + '-' + pad(d, 2) }
  }

  function parseClock(token, label) {
    const s = String(token == null ? '' : token).trim()
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) fail(label + '「' + (s || '空') + '」不是有效时刻，格式应为 HH:MM（00:00–23:59）')
    return +s.slice(0, 2) * 60 + +s.slice(3, 5)
  }

  function fmtClock(mins) {
    if (mins === 1440) return '24:00'
    return pad(Math.floor(mins / 60), 2) + ':' + pad(mins % 60, 2)
  }

  function naturalCompare(a, b) {
    const ax = String(a).match(/\d+|\D+/g) || [], bx = String(b).match(/\d+|\D+/g) || []
    const n = Math.max(ax.length, bx.length)
    for (let i = 0; i < n; i++) {
      if (ax[i] == null) return -1
      if (bx[i] == null) return 1
      const x = ax[i], y = bx[i]
      const dx = /^\d/.test(x), dy = /^\d/.test(y)
      if (dx && dy) {
        const xv = BigInt(x), yv = BigInt(y)
        if (xv < yv) return -1
        if (xv > yv) return 1
        if (x.length !== y.length) return x.length < y.length ? -1 : 1
      } else {
        const xl = x.toLowerCase(), yl = y.toLowerCase()
        if (xl < yl) return -1
        if (xl > yl) return 1
      }
    }
    return 0
  }

  /* ==================== 一、搬家规划与结算（8 项） ==================== */

  // 1. 搬家倒计时清单
  add('moving-day-countdown', 'life', '搬家倒计时清单',
    '首行填 基准日期,搬家日期（YYYY-MM-DD，1900–2100，搬家日期不得早于基准日期）；随后每行填 任务,截止日期,状态（待办/完成），1–50 项，任务不可重名。按截止日期升序输出相对基准日的天数、相对搬家日的 D 值（搬家前为 D-天数、当天为 D日、之后为 D+天数）与状态，并统计已完成、待办及相对基准日已逾期的待办项。仅按日期归类，不估算任务耗时。',
    '2026-05-20,2026-06-01\n预约电梯,2026-05-22,待办\n打包厨房,2026-05-30,完成\n旧居交接,2026-06-02,待办', {
      '处理': s => {
        const rows = dataLines(s, 20000, 51)
        const f = fieldsOf(rows[0].text, 2, '首行')
        const base = parseDate(f[0], '基准日期')
        const move = parseDate(f[1], '搬家日期')
        if (move.day < base.day) fail('搬家日期不能早于基准日期')
        if (rows.length < 2) fail('首行之后至少填写一行 任务,截止日期,状态')
        const seen = new Set(), tasks = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行任务', 24)
          const due = parseDate(r[1], '任务「' + name + '」截止日期')
          const status = enumField(r[2], '任务「' + name + '」状态', ['待办', '完成'])
          if (seen.has(name)) fail('任务「' + name + '」重复，请合并为一项')
          seen.add(name)
          tasks.push({ name: name, due: due, status: status, idx: tasks.length })
        }
        const sorted = tasks.slice().sort((a, b) => a.due.day - b.due.day || a.idx - b.idx)
        let done = 0, pending = 0, overdue = 0
        const parts = sorted.map(t => {
          if (t.status === '完成') done++
          else {
            pending++
            if (t.due.day < base.day) overdue++
          }
          const fromBase = t.due.day - base.day
          const baseTxt = fromBase === 0 ? '基准日当天' : fromBase > 0 ? '基准日后 ' + fromBase + ' 天' : '基准日前 ' + (-fromBase) + ' 天'
          const beforeMove = move.day - t.due.day
          const dTxt = beforeMove > 0 ? '搬家前 ' + beforeMove + ' 天（D-' + beforeMove + '）' : beforeMove === 0 ? '搬家日（D日）' : '搬家后 ' + (-beforeMove) + ' 天（D+' + (-beforeMove) + '）'
          return t.name + '（' + t.due.text + '，' + baseTxt + '，' + dTxt + '，' + t.status + '）'
        })
        return '距搬家日 ' + (move.day - base.day) + ' 天（' + base.text + ' → ' + move.text + '）；共 ' + tasks.length + ' 项：' + parts.join('；') + '；已完成 ' + done + ' 项，待办 ' + pending + ' 项，其中相对基准日已逾期 ' + overdue + ' 项'
      }
    })

  // 2. 搬家任务时序
  add('moving-task-schedule', 'life', '搬家任务时序',
    '首行填 开始时刻（HH:MM，00:00–23:59）；随后每行填 任务,预计分钟（1–600 的整数）,前置任务（无则填 -，多个用 + 连接），1–50 项，任务不可重名。前置全部完成后才可开始，同一任务的前置取最晚完成时刻；输出各项最早开始–结束时刻、总工期（分钟）与关键路径。存在循环依赖、未知前置、自依赖或排程超过当日 24:00 时报错；不分配人员，也不跨日排程。',
    '08:00\n退租验房,60,-\n搬家公司装车,90,退租验房\n旧居清洁,60,退租验房\n新居卸货,60,搬家公司装车\n拆包床品,30,新居卸货+旧居清洁', {
      '处理': s => {
        const rows = dataLines(s, 20000, 51)
        const startTok = fieldsOf(rows[0].text, 1, '首行')[0]
        const startMin = parseClock(startTok, '开始时刻')
        if (rows.length < 2) fail('首行之后至少填写一行 任务,预计分钟,前置任务')
        const tasks = [], byName = new Map()
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行任务', 24)
          if (byName.has(name)) fail('任务「' + name + '」重复，请保持唯一')
          const dur = int(numField(r[1], '任务「' + name + '」预计分钟'), '任务「' + name + '」预计分钟', 1, 600)
          let preds = []
          if (r[2] !== '-') {
            preds = r[2].split('+').map(x => x.trim())
            if (preds.some(x => !x)) fail('任务「' + name + '」的前置任务格式有误，多个用 + 连接，无前置填 -')
            if (new Set(preds).size !== preds.length) fail('任务「' + name + '」的前置任务重复')
          }
          const t = { name: name, dur: dur, predNames: preds, idx: tasks.length }
          tasks.push(t)
          byName.set(name, t)
        }
        for (const t of tasks) {
          t.preds = []
          for (const p of t.predNames) {
            if (p === t.name) fail('任务「' + t.name + '」不能把自己设为前置')
            if (!byName.has(p)) fail('任务「' + t.name + '」的前置任务「' + p + '」不存在')
            t.preds.push(byName.get(p).idx)
          }
        }
        const indeg = tasks.map(t => t.preds.length)
        const succ = tasks.map(() => [])
        tasks.forEach((t, i) => t.preds.forEach(p => succ[p].push(i)))
        const ready = []
        indeg.forEach((d, i) => { if (d === 0) ready.push(i) })
        ready.sort((a, b) => a - b)
        const es = new Array(tasks.length).fill(0), ef = new Array(tasks.length).fill(0), prev = new Array(tasks.length).fill(-1)
        let processed = 0
        while (ready.length) {
          ready.sort((a, b) => a - b)
          const i = ready.shift()
          processed++
          const t = tasks[i]
          let bestStart = 0, bestPrev = -1
          for (const p of t.preds) {
            if (ef[p] > bestStart || (ef[p] === bestStart && (bestPrev < 0 || p < bestPrev))) {
              bestStart = ef[p]
              bestPrev = p
            }
          }
          es[i] = bestStart
          ef[i] = bestStart + t.dur
          prev[i] = bestPrev
          for (const nx of succ[i]) {
            indeg[nx]--
            if (indeg[nx] === 0) ready.push(nx)
          }
        }
        if (processed !== tasks.length) {
          const cyc = tasks.filter((t, i) => indeg[i] > 0).map(t => t.name)
          fail('任务之间存在循环依赖或受其阻塞，无法排程：' + cyc.join('、'))
        }
        let makespan = 0, endIdx = 0
        for (let i = 0; i < tasks.length; i++) {
          if (ef[i] > makespan) { makespan = ef[i]; endIdx = i }
        }
        if (startMin + makespan > 1440) fail('排程最早在 ' + fmtClock(startMin + makespan) + ' 结束，超过当日 24:00，请提前开始时刻或减少任务')
        const path = []
        for (let i = endIdx; i >= 0; i = prev[i]) path.push(tasks[i].name)
        path.reverse()
        const order = tasks.map((t, i) => i).sort((a, b) => es[a] - es[b] || ef[a] - ef[b] || a - b)
        const detail = order.map(i => {
          const t = tasks[i]
          return t.name + '：' + fmtClock(startMin + es[i]) + '–' + fmtClock(startMin + ef[i]) + '（第 ' + es[i] + '–' + ef[i] + ' 分钟，耗时 ' + t.dur + ' 分钟）'
        })
        return fmtClock(startMin) + ' 起排程，总工期 ' + makespan + ' 分钟（' + fmtClock(startMin) + '–' + fmtClock(startMin + makespan) + '）：' + detail.join('；') + '；关键路径：' + path.join(' → ')
      }
    })

  // 3. 搬家费用分摊结算
  add('moving-cost-settle', 'life', '搬家费用分摊结算',
    '首行填 费用总额（元，0–10000000，最多两位小数）；随后每行填 成员（最多 12 字）,分摊权重（0.001–1000000，最多三位小数）,已垫付金额（元，0–10000000，最多两位小数），1–20 人，成员不可重名。按权重占比分摊总额，以分计算并用最大余数法补齐舍入差，保证分摊合计等于总额；输出每人应分摊、已垫付、净额（应收/应付）与精简转账清单（至多人数−1 笔）。垫付合计与总额不一致时仍按总额分摊，并提示未配平的差额；不判断费用是否合理。',
    '300\n爸爸,2,200\n妈妈,1,60\n小姨,1,40', {
      '处理': s => {
        const rows = dataLines(s, 20000, 21)
        const totalCents = yuanField(fieldsOf(rows[0].text, 1, '首行')[0], '费用总额', 10000000)
        if (rows.length < 2) fail('首行之后至少填写一行 成员,分摊权重,已垫付金额')
        const seen = new Set(), members = []
        let weightSum = 0n
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行成员', 12)
          if (seen.has(name)) fail('成员「' + name + '」重复，请加编号区分')
          seen.add(name)
          const weightU = weightUnits(r[1], '「' + name + '」分摊权重')
          const paid = yuanField(r[2], '「' + name + '」已垫付金额', 10000000)
          weightSum += weightU
          members.push({ name: name, weightU: weightU, paid: paid, idx: members.length })
        }
        const shares = [], rems = []
        let baseSum = 0n
        for (const m of members) {
          const num = BigInt(totalCents) * m.weightU
          const base = num / weightSum
          shares.push(base)
          rems.push(num % weightSum)
          baseSum += base
        }
        const leftover = Number(BigInt(totalCents) - baseSum)
        const order = members.map(m => m.idx).sort((a, b) => {
          if (rems[a] !== rems[b]) return rems[a] > rems[b] ? -1 : 1
          return a - b
        })
        for (let j = 0; j < leftover; j++) shares[order[j]] += 1n
        const shareN = shares.map(x => Number(x))
        const nets = members.map((m, i) => m.paid - shareN[i])
        const paidTotal = members.reduce((a, m) => a + m.paid, 0)
        const detail = members.map((m, i) => {
          const net = nets[i]
          const netTxt = net > 0 ? '应收 ' + money(net) + ' 元' : net < 0 ? '应付 ' + money(-net) + ' 元' : '已结清'
          return m.name + '：权重 ' + fmt(Number(m.weightU) / 1000, 3) + '，应分摊 ' + money(shareN[i]) + ' 元，已垫付 ' + money(m.paid) + ' 元，' + netTxt
        })
        const debtors = [], creditors = []
        members.forEach((m, i) => {
          if (nets[i] < 0) debtors.push({ i: i, left: -nets[i] })
          else if (nets[i] > 0) creditors.push({ i: i, left: nets[i] })
        })
        debtors.sort((a, b) => b.left - a.left || a.i - b.i)
        creditors.sort((a, b) => b.left - a.left || a.i - b.i)
        const transfers = []
        let di = 0, ci = 0
        while (di < debtors.length && ci < creditors.length) {
          const pay = Math.min(debtors[di].left, creditors[ci].left)
          transfers.push(members[debtors[di].i].name + ' → ' + members[creditors[ci].i].name + ' ' + money(pay) + ' 元')
          debtors[di].left -= pay
          creditors[ci].left -= pay
          if (debtors[di].left === 0) di++
          if (creditors[ci].left === 0) ci++
        }
        const mismatch = paidTotal - totalCents
        let balTxt
        if (mismatch === 0) balTxt = '垫付合计与费用总额一致，全部结清'
        else if (mismatch > 0) balTxt = '垫付合计比费用总额多 ' + money(mismatch) + ' 元，转账后仍有 ' + money(mismatch) + ' 元应收未配对（由垫付人多承担）'
        else balTxt = '垫付合计比费用总额少 ' + money(-mismatch) + ' 元，转账后仍有 ' + money(-mismatch) + ' 元应付未配对（无对应垫付人）'
        return '费用总额 ' + money(totalCents) + ' 元，垫付合计 ' + money(paidTotal) + ' 元；' + detail.join('；') + '；转账清单' + (transfers.length ? '（' + transfers.length + ' 笔）：' + transfers.join('；') : '：无需转账') + '；' + balTxt
      }
    })

  // 4. 搬家预算差异
  add('moving-budget-compare', 'life', '搬家预算差异',
    '每行填 类别,预算金额（元，0–10000000，最多两位小数）,实际金额（元，0–10000000，最多两位小数），1–50 行，类别不可重名。差额 = 实际−预算，执行率 = 实际÷预算×100%（预算为 0 时记“—”），逐项标记 超支/结余/持平；输出各项明细、按超支金额降序的超支项、结余项及合计执行率。仅作账目对比，不检查票据或费用合理性。',
    '搬家车费,1800,2000\n打包耗材,300,420\n新居保洁,600,550\n旧物处置,100,80', {
      '处理': s => {
        const rows = dataLines(s, 20000, 50)
        const seen = new Set(), items = []
        let sumB = 0, sumA = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 3, '第 ' + row.no + ' 行')
          const name = nameField(r[0], '第 ' + row.no + ' 行类别', 24)
          if (seen.has(name)) fail('类别「' + name + '」重复，请合并为一行')
          seen.add(name)
          const budget = yuanField(r[1], '「' + name + '」预算金额', 10000000)
          const actual = yuanField(r[2], '「' + name + '」实际金额', 10000000)
          sumB += budget
          sumA += actual
          items.push({ name: name, budget: budget, actual: actual, diff: actual - budget, idx: items.length })
        }
        const detail = items.map(it => {
          const diffTxt = it.diff > 0 ? '超支 ' + money(it.diff) + ' 元' : it.diff < 0 ? '结余 ' + money(-it.diff) + ' 元' : '持平'
          const rateTxt = it.budget === 0 ? '—' : fmt(it.actual / it.budget * 100, 2) + '%'
          return it.name + '：预算 ' + money(it.budget) + ' 元，实际 ' + money(it.actual) + ' 元，' + diffTxt + '（执行率 ' + rateTxt + '）'
        })
        const over = items.filter(x => x.diff > 0).sort((a, b) => b.diff - a.diff || a.idx - b.idx)
        const under = items.filter(x => x.diff < 0)
        const diff = sumA - sumB
        const totalDiffTxt = diff > 0 ? '超支 ' + money(diff) + ' 元' : diff < 0 ? '结余 ' + money(-diff) + ' 元' : '持平'
        const totalRate = sumB === 0 ? '—' : fmt(sumA / sumB * 100, 2) + '%'
        return detail.join('；') + '；超支 ' + over.length + ' 项' + (over.length ? '：' + over.map(x => x.name + '（超 ' + money(x.diff) + ' 元）').join('、') : '') + '；结余 ' + under.length + ' 项' + (under.length ? '：' + under.map(x => x.name + '（余 ' + money(-x.diff) + ' 元）').join('、') : '') + '；合计：预算 ' + money(sumB) + ' 元，实际 ' + money(sumA) + ' 元，' + totalDiffTxt + '，总执行率 ' + totalRate
      }
    })

  // 5. 搬家水电读数结算
  add('moving-utility-bill', 'life', '搬家水电读数结算',
    '每行填 项目,上期读数,本期读数,单价（元/单位，0–100000）,分摊人数（1–1000 的整数），1–30 行，项目不可重名。用量 = 本期−上期（不得为负）；费用 = 用量×单价并四舍五入到分；人均 = 费用÷分摊人数并四舍五入到分。输出各项用量、费用、人均与费用合计。假设同一表具、同一单位且无阶梯价、税费或滞纳金，读数可含小数。',
    '电,1200,1350,0.6,2\n水,300,318,3.5,2\n燃气,80,92,2.8,2', {
      '处理': s => {
        const rows = dataLines(s, 20000, 30)
        const seen = new Set(), parts = []
        let totalCents = 0, perSum = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const name = nameField(r[0], '第 ' + row.no + ' 行项目', 12)
          if (seen.has(name)) fail('项目「' + name + '」重复，请合并为一行')
          seen.add(name)
          const prev = range(numField(r[1], '「' + name + '」上期读数'), '「' + name + '」上期读数', 0, 1e8)
          const curr = range(numField(r[2], '「' + name + '」本期读数'), '「' + name + '」本期读数', 0, 1e8)
          if (curr < prev) fail('「' + name + '」本期读数不能小于上期读数')
          const price = range(numField(r[3], '「' + name + '」单价'), '「' + name + '」单价', 0, 100000)
          const people = int(numField(r[4], '「' + name + '」分摊人数'), '「' + name + '」分摊人数', 1, 1000)
          const usage = curr - prev
          const cents = Math.round(usage * price * 100)
          const per = Math.round(cents / people)
          totalCents += cents
          perSum += per
          parts.push(name + '：上期 ' + fmt(prev, 4) + ' → 本期 ' + fmt(curr, 4) + '，用量 ' + fmt(usage, 4) + '，单价 ' + fmt(price, 4) + ' 元/单位，费用 ' + money(cents) + ' 元，' + people + ' 人分摊，人均 ' + money(per) + ' 元/人')
        }
        return parts.join('；') + '；费用合计 ' + money(totalCents) + ' 元；人均显示值合计 ' + money(perSum) + ' 元（各项分别四舍五入到分，仅供核对）'
      }
    })

  // 6. 旧物处置统计
  add('moving-dispose-summary', 'life', '旧物处置统计',
    '每行填 物品,处置方式（带走/送人/转卖/丢弃/待定）,数量（1–100000 的整数）,转卖金额（元，0–1000000，最多两位小数；非转卖须填 0），1–100 行，物品不可重名。按处置方式汇总品类数、件数与转卖金额，计算带走率（带走件数÷总件数×100%）并列出待定物品；转卖金额只累加“转卖”行。仅统计计划，不代表实际成交或收入。',
    '沙发,送人,1,0\n餐桌,转卖,1,450\n旧床垫,丢弃,1,0\n儿童书,带走,30,0\n跑步机,待定,1,0\n落地灯,转卖,1,80', {
      '处理': s => {
        const METHODS = ['带走', '送人', '转卖', '丢弃', '待定']
        const rows = dataLines(s, 20000, 100)
        const seen = new Set(), stat = {}, pending = []
        METHODS.forEach(m => { stat[m] = { kinds: 0, qty: 0, cents: 0 } })
        let totalQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const name = nameField(r[0], '第 ' + row.no + ' 行物品', 24)
          if (seen.has(name)) fail('物品「' + name + '」重复，请合并为一行')
          seen.add(name)
          const method = enumField(r[1], '「' + name + '」处置方式', METHODS)
          const qty = int(numField(r[2], '「' + name + '」数量'), '「' + name + '」数量', 1, 100000)
          const cents = yuanField(r[3], '「' + name + '」转卖金额', 1000000)
          if (method !== '转卖' && cents !== 0) fail('「' + name + '」处置方式为' + method + '，转卖金额应填 0')
          stat[method].kinds++
          stat[method].qty += qty
          if (method === '转卖') stat[method].cents += cents
          else if (method === '待定') pending.push(name)
          totalQty += qty
        }
        const parts = METHODS.filter(m => stat[m].kinds > 0).map(m => m + ' ' + stat[m].kinds + ' 种/' + stat[m].qty + ' 件' + (m === '转卖' ? '，转卖金额 ' + money(stat[m].cents) + ' 元' : ''))
        return '共 ' + rows.length + ' 种物品 ' + totalQty + ' 件：' + parts.join('；') + '；带走率 ' + fmt(stat['带走'].qty / totalQty * 100, 2) + '%（带走 ' + stat['带走'].qty + ' 件÷全部 ' + totalQty + ' 件）；待定物品：' + (pending.length ? pending.join('、') : '无')
      }
    })

  // 7. 搬家任务分工负荷
  add('moving-task-workload', 'life', '搬家任务分工负荷',
    '每行填 任务,负责人,预计分钟（1–1440 的整数）,状态（待办/完成），1–100 行，任务不可重名。按负责人汇总任务数、预计分钟、完成数、完成率与分钟占比，列出每人的待办任务；输出总任务数、总分钟、整体完成率与负荷最高者（并列全列）。仅统计计划工时，不衡量实际效率。',
    '预约搬家公司,爸爸,30,完成\n打包厨房,妈妈,90,待办\n打包衣物,妈妈,60,完成\n监督装车,爸爸,120,待办\n新居清洁,小姨,90,待办', {
      '处理': s => {
        const rows = dataLines(s, 20000, 100)
        const seen = new Set(), owners = new Map()
        let totalMin = 0, totalDone = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const task = nameField(r[0], '第 ' + row.no + ' 行任务', 24)
          if (seen.has(task)) fail('任务「' + task + '」重复，请合并为一项')
          seen.add(task)
          const owner = nameField(r[1], '任务「' + task + '」负责人', 12)
          const mins = int(numField(r[2], '任务「' + task + '」预计分钟'), '任务「' + task + '」预计分钟', 1, 1440)
          const status = enumField(r[3], '任务「' + task + '」状态', ['待办', '完成'])
          if (!owners.has(owner)) owners.set(owner, { name: owner, count: 0, mins: 0, done: 0, pending: [] })
          const o = owners.get(owner)
          o.count++
          o.mins += mins
          if (status === '完成') { o.done++; totalDone++ } else o.pending.push(task)
          totalMin += mins
        }
        const list = Array.from(owners.values())
        let maxMin = 0
        list.forEach(o => { if (o.mins > maxMin) maxMin = o.mins })
        const top = list.filter(o => o.mins === maxMin).map(o => o.name)
        const detail = list.map(o => o.name + '：' + o.count + ' 项，' + o.mins + ' 分钟（' + fmt(o.mins / totalMin * 100, 2) + '%），完成 ' + o.done + ' 项（' + fmt(o.done / o.count * 100, 2) + '%）；待办：' + (o.pending.length ? o.pending.join('、') : '无'))
        return '共 ' + rows.length + ' 项任务、' + totalMin + ' 分钟，整体完成 ' + totalDone + '/' + rows.length + '（' + fmt(totalDone / rows.length * 100, 2) + '%）；按负责人：' + detail.join('；') + '；负荷最高：' + top.join('、') + '（' + maxMin + ' 分钟）'
      }
    })

  // 8. 搬家通知文案
  add('moving-notice-text', 'life', '搬家通知文案',
    '每行填 键=值（等号可用全角＝），仅支持 称呼、新址、搬迁日期、联系人、电话、备注 六个键；前五项必填，备注可省略，每个键只写一次，最多 6 行、总输入不超过 500 字。称呼与联系人各 1–20 字，新址与备注各 1–60 字；搬迁日期为 YYYY-MM-DD（1900–2100）；电话为 5–20 位数字、空格、+ 或 -，且至少含 5 个数字。输出一段可复制的搬家通知文案，不发送消息。',
    '称呼=各位亲友\n新址=滨江区春晓路88号3栋502\n搬迁日期=2026-06-01\n联系人=张三\n电话=138-0000-0000\n备注=当天上午电梯需预约，下午更方便', {
      '处理': s => {
        if (typeof s !== 'string') fail('请输入文本')
        if (s.length > 500) fail('输入过长，请控制在 500 个字符以内')
        const raw = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim())
        while (raw.length && raw[0] === '') raw.shift()
        while (raw.length && raw[raw.length - 1] === '') raw.pop()
        if (!raw.length) fail('输入为空，请按 键=值 格式填写')
        if (raw.length > 6) fail('最多填写 6 行（每个键一行）')
        const allowed = ['称呼', '新址', '搬迁日期', '联系人', '电话', '备注']
        const map = new Map()
        for (let i = 0; i < raw.length; i++) {
          const line = raw[i]
          if (!line) fail('第 ' + (i + 1) + ' 行不能为空')
          const m = /^([^=＝]+)[=＝](.*)$/.exec(line)
          if (!m) fail('第 ' + (i + 1) + ' 行格式应为 键=值')
          const key = m[1].trim(), val = m[2].trim()
          if (allowed.indexOf(key) < 0) fail('第 ' + (i + 1) + ' 行键「' + key + '」不支持，仅支持：' + allowed.join('、'))
          if (map.has(key)) fail('键「' + key + '」重复，请只写一次')
          if (!val) fail('「' + key + '」不能为空')
          if (/[\u0000-\u001f\u007f]/.test(val)) fail('「' + key + '」包含控制字符')
          map.set(key, val)
        }
        for (const k of ['称呼', '新址', '搬迁日期', '联系人', '电话']) {
          if (!map.has(k)) fail('缺少必填项「' + k + '」')
        }
        const limits = { '称呼': 20, '新址': 60, '联系人': 20, '备注': 60 }
        for (const k of Object.keys(limits)) {
          if (map.has(k) && map.get(k).length > limits[k]) fail('「' + k + '」过长，请控制在 ' + limits[k] + ' 个字符以内')
        }
        const phone = map.get('电话')
        if (!/^[0-9+\-\s]{5,20}$/.test(phone) || (phone.match(/\d/g) || []).length < 5) fail('「电话」格式应为 5–20 位数字、空格、+ 或 -，且至少含 5 个数字')
        const date = parseDate(map.get('搬迁日期'), '搬迁日期')
        const note = map.get('备注')
        return '【搬家通知】' + map.get('称呼') + '：我们定于 ' + date.text + ' 搬迁至新址：' + map.get('新址') + '。搬迁期间如有联系不便，敬请谅解。联系人：' + map.get('联系人') + '，电话：' + phone + '。' + (note ? '备注：' + note + '。' : '') + '感谢您的关心与帮助！'
      }
    })

  /* ==================== 二、物品清单核对（8 项） ==================== */

  // 9. 物品清单体检
  add('moving-item-audit', 'life', '物品清单体检',
    '每行填 物品编号（字母、数字、-、_，最多 20 字符）,房间,物品,数量（1–99999 的整数）,箱号（字母、数字、-、_，最多 16 字符；未装箱或不带走填 -）,状态（已装箱/待装箱/不带走），1–200 行；房间最多 12 字、物品最多 24 字。编号不区分大小写且不可重复；已装箱必须有箱号，待装箱与不带走必须填 -，同一箱号不能跨房间。格式错误或编号重复直接报错；其余逻辑问题在结果中列出，并汇总各房间三种状态，不核对实物。',
    'A-001,客厅,电视,1,B-01,已装箱\nA-002,客厅,落地灯,1,B-01,已装箱\nA-003,客厅,旧茶几,1,-,不带走\nA-004,卧室,四件套,2,-,待装箱\nA-005,卧室,窗帘,3,B-01,已装箱\nA-006,厨房,砂锅,1,B-02,待装箱', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map(), boxUse = new Map(), issues = []
        let totalQty = 0, packedQty = 0, waitQty = 0, leaveQty = 0, packedKinds = 0, waitKinds = 0, leaveKinds = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 6, '第 ' + row.no + ' 行')
          const id = codeField(r[0], '第 ' + row.no + ' 行物品编号', 20)
          const idKey = id.toUpperCase()
          if (seen.has(idKey)) fail('物品编号「' + id + '」重复，请保持唯一（不区分大小写）')
          seen.add(idKey)
          const room = nameField(r[1], '编号 ' + id + ' 的房间', 12)
          const item = nameField(r[2], '编号 ' + id + ' 的物品', 24)
          const qty = int(numField(r[3], '编号 ' + id + ' 的数量'), '编号 ' + id + ' 的数量', 1, 99999)
          const boxTok = r[4]
          let box = '-'
          if (boxTok !== '-') box = codeField(boxTok, '编号 ' + id + ' 的箱号', 16)
          const status = enumField(r[5], '编号 ' + id + ' 的状态', ['已装箱', '待装箱', '不带走'])
          if (status === '已装箱' && box === '-') issues.push('第 ' + row.no + ' 行 ' + id + '（' + item + '）：已装箱但未填箱号')
          if (status !== '已装箱' && box !== '-') issues.push('第 ' + row.no + ' 行 ' + id + '（' + item + '）：状态为' + status + '却填了箱号 ' + box + '（应填 -）')
          if (status === '已装箱' && box !== '-') {
            const bk = box.toUpperCase()
            if (!boxUse.has(bk)) boxUse.set(bk, { code: box, rooms: [], seenRoom: new Set() })
            const bu = boxUse.get(bk)
            if (!bu.seenRoom.has(room)) { bu.seenRoom.add(room); bu.rooms.push(room) }
          }
          if (!rooms.has(room)) rooms.set(room, { name: room, kinds: 0, qty: 0, pk: 0, pq: 0, wk: 0, wq: 0, lk: 0, lq: 0 })
          const rm = rooms.get(room)
          rm.kinds++
          rm.qty += qty
          totalQty += qty
          if (status === '已装箱') { rm.pk++; rm.pq += qty; packedQty += qty; packedKinds++ }
          else if (status === '待装箱') { rm.wk++; rm.wq += qty; waitQty += qty; waitKinds++ }
          else { rm.lk++; rm.lq += qty; leaveQty += qty; leaveKinds++ }
        }
        for (const bu of boxUse.values()) {
          if (bu.rooms.length > 1) issues.push('箱号 ' + bu.code + ' 同时用于多个房间：' + bu.rooms.join('、'))
        }
        const roomTxt = Array.from(rooms.values()).map(rm => rm.name + '：' + rm.kinds + ' 项 ' + rm.qty + ' 件（已装箱 ' + rm.pk + ' 项 ' + rm.pq + ' 件、待装箱 ' + rm.wk + ' 项 ' + rm.wq + ' 件、不带走 ' + rm.lk + ' 项 ' + rm.lq + ' 件）').join('；')
        const issueTxt = issues.length ? '发现 ' + issues.length + ' 个问题：' + issues.map((x, i) => (i + 1) + '）' + x).join('；') : '检查结果：全部通过'
        return '共 ' + rows.length + ' 项 ' + totalQty + ' 件：已装箱 ' + packedKinds + ' 项/' + packedQty + ' 件、待装箱 ' + waitKinds + ' 项/' + waitQty + ' 件、不带走 ' + leaveKinds + ' 项/' + leaveQty + ' 件；按房间：' + roomTxt + '；' + issueTxt
      }
    })

  // 10. 房间物品汇总
  add('moving-item-room-summary', 'life', '房间物品汇总',
    '每行填 房间,类别,物品,数量（1–99999 的整数），1–200 行；房间与类别各最多 12 字、物品最多 24 字，同一“房间+物品”不可重复。按房间汇总物品种数、总件数、类别构成与件数占比，全部房间按件数从多到少排列（并列按首次出现顺序），并标出件数最多的房间。全部物品件数须大于 0；不做名称模糊合并。',
    '主卧,衣物,羽绒服,3\n主卧,衣物,四件套,2\n主卧,书籍,小说,20\n客厅,书籍,画册,5\n客厅,电器,音箱,1\n厨房,餐具,锅具,4\n厨房,餐具,碗碟,18', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map()
        let totalQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const room = nameField(r[0], '第 ' + row.no + ' 行房间', 12)
          const cat = nameField(r[1], '第 ' + row.no + ' 行类别', 12)
          const item = nameField(r[2], '第 ' + row.no + ' 行物品', 24)
          const qty = int(numField(r[3], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const key = room + '\u0000' + item
          if (seen.has(key)) fail('房间「' + room + '」中物品「' + item + '」重复，请合并为一行')
          seen.add(key)
          if (!rooms.has(room)) rooms.set(room, { name: room, kinds: 0, qty: 0, cats: new Map(), idx: rooms.size })
          const rm = rooms.get(room)
          rm.kinds++
          rm.qty += qty
          rm.cats.set(cat, (rm.cats.get(cat) || 0) + qty)
          totalQty += qty
        }
        const list = Array.from(rooms.values())
        const maxQty = Math.max.apply(null, list.map(r => r.qty))
        const top = list.filter(r => r.qty === maxQty).sort((a, b) => a.idx - b.idx).map(r => r.name)
        const sorted = list.slice().sort((a, b) => b.qty - a.qty || a.idx - b.idx)
        const detail = sorted.map(r => r.name + '：' + r.kinds + ' 种 ' + r.qty + ' 件（' + fmt(r.qty / totalQty * 100, 2) + '%），类别：' + Array.from(r.cats).map(x => x[0] + ' ' + x[1] + ' 件').join('、'))
        return '共 ' + list.length + ' 个房间、' + rows.length + ' 种物品、' + totalQty + ' 件：' + detail.join('；') + '；件数最多：' + top.join('、') + '（' + maxQty + ' 件）'
      }
    })

  // 11. 序列号清单核对
  add('moving-item-serial-check', 'life', '序列号清单核对',
    '用空行分隔两段：空行前为登记清单，空行后为实查清单；每行填 物品,序列号（字母、数字、-、_，最多 30 字符），每段 1–200 行，物品最多 24 字，同一段内序列号不可重复（不区分大小写），段内不要留空行。按序列号逐项输出 两边都有、仅登记有（缺失）、仅实查有（多出），并统计登记数、实查数、匹配数、缺失与多出数。只按序列号匹配，不检查同一序列号对应的物品名称是否一致。',
    '电视,SN-A100\n洗衣机,SN-B200\n扫地机,SN-C300\n\n电视,SN-A100\n洗衣机,SN-B200\n空气净化器,SN-D400', {
      '处理': s => {
        const sections = sectionTwo(s, 40000, 402)
        const parse = (sec, label) => {
          if (sec.length > 200) fail(label + '最多 200 行')
          const map = new Map()
          sec.forEach((text, i) => {
            const r = fieldsOf(text, 2, label + '第 ' + (i + 1) + ' 行')
            const item = nameField(r[0], label + '第 ' + (i + 1) + ' 行物品', 24)
            const serial = r[1].trim()
            if (!/^[A-Za-z0-9_-]{1,30}$/.test(serial)) fail(label + '第 ' + (i + 1) + ' 行序列号「' + (serial || '空') + '」只能包含字母、数字、-、_，最多 30 字符')
            const key = serial.toUpperCase()
            if (map.has(key)) fail(label + '中序列号「' + serial + '」重复（不区分大小写）')
            map.set(key, { serial: serial, item: item })
          })
          return map
        }
        const reg = parse(sections[0], '登记清单'), act = parse(sections[1], '实查清单')
        const both = [], missing = [], extra = []
        for (const entry of reg) {
          if (act.has(entry[0])) both.push(entry[1].serial)
          else missing.push(entry[1])
        }
        for (const entry of act) {
          if (!reg.has(entry[0])) extra.push(entry[1])
        }
        return '登记 ' + reg.size + ' 项，实查 ' + act.size + ' 项：两边都有 ' + both.length + ' 项' + (both.length ? '（' + both.join('、') + '）' : '') + '；仅登记有（缺失）' + missing.length + ' 项' + (missing.length ? '（' + missing.map(x => x.item + ' ' + x.serial).join('、') + '）' : '') + '；仅实查有（多出）' + extra.length + ' 项' + (extra.length ? '（' + extra.map(x => x.item + ' ' + x.serial).join('、') + '）' : '') + '；按序列号匹配，未比较物品名称'
      }
    })

  // 12. 物品价值汇总
  add('moving-item-value-summary', 'life', '物品价值汇总',
    '每行填 房间,类别,物品,数量（1–99999 的整数）,单价（元，0–1000000，最多两位小数），1–200 行；房间与类别各最多 12 字、物品最多 24 字。每项金额 = 数量×单价（四舍五入到分）；按房间和类别分别汇总金额与占比，列出金额最高的 3 项物品，并输出总行数、总件数与总金额；总金额为 0 时占比均记 0%。仅汇总清单自报价值，不是市场估价。',
    '主卧,衣物,羽绒服,3,800\n主卧,衣物,四件套,2,450\n主卧,书籍,小说,20,35\n客厅,书籍,画册,5,60\n客厅,电器,音箱,1,600\n厨房,餐具,锅具,4,120\n厨房,餐具,碗碟,18,15', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const rooms = new Map(), cats = new Map(), items = []
        let totalQty = 0, totalCents = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const room = nameField(r[0], '第 ' + row.no + ' 行房间', 12)
          const cat = nameField(r[1], '第 ' + row.no + ' 行类别', 12)
          const item = nameField(r[2], '第 ' + row.no + ' 行物品', 24)
          const qty = int(numField(r[3], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const priceCents = yuanField(r[4], '「' + item + '」单价', 1000000)
          const cents = qty * priceCents
          totalQty += qty
          totalCents += cents
          if (!rooms.has(room)) rooms.set(room, { name: room, cents: 0, idx: rooms.size })
          if (!cats.has(cat)) cats.set(cat, { name: cat, cents: 0, idx: cats.size })
          rooms.get(room).cents += cents
          cats.get(cat).cents += cents
          items.push({ room: room, cat: cat, item: item, qty: qty, priceCents: priceCents, cents: cents, idx: items.length })
        }
        const pct = x => totalCents > 0 ? fmt(x / totalCents * 100, 2) + '%' : '0%'
        const roomTxt = Array.from(rooms.values()).sort((a, b) => b.cents - a.cents || a.idx - b.idx).map(x => x.name + ' ' + money(x.cents) + ' 元（' + pct(x.cents) + '）').join('、')
        const catTxt = Array.from(cats.values()).sort((a, b) => b.cents - a.cents || a.idx - b.idx).map(x => x.name + ' ' + money(x.cents) + ' 元（' + pct(x.cents) + '）').join('、')
        const top = items.slice().sort((a, b) => b.cents - a.cents || a.idx - b.idx).slice(0, 3)
        const topTxt = top.map(x => x.item + ' ' + x.qty + '×' + money(x.priceCents) + '=' + money(x.cents) + ' 元（' + pct(x.cents) + '）').join('、')
        return '合计：' + rows.length + ' 行、' + totalQty + ' 件，自报价值 ' + money(totalCents) + ' 元；按房间：' + roomTxt + '；按类别：' + catTxt + '；金额最高 ' + top.length + ' 项：' + topTxt
      }
    })

  // 13. 特殊物品标记核对
  add('moving-item-special-check', 'life', '特殊物品标记核对',
    '每行填 物品,数量（1–99999 的整数）,属性（普通/易碎/液体）,箱号（字母、数字、-、_，最多 16 字符；未装箱填 -）,已贴标（是/否），1–200 行，物品最多 24 字且不可重名。易碎或液体物品必须已贴标且填写箱号，否则列入问题；输出三类物品的种数/件数、贴标率（已贴标项数÷总项数）、各箱特殊物品件数与问题清单。仅核对标记记录，不涉及包装方式或搬运操作。',
    '红酒杯,6,易碎,B-03,是\n花瓶,1,易碎,B-03,否\n洗发水,4,液体,B-05,是\n洗衣液,2,液体,-,否\n毛毯,2,普通,B-04,否\n相框,3,易碎,B-03,是', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const ATTRS = ['普通', '易碎', '液体']
        const seen = new Set(), counts = {}, boxes = new Map(), issues = []
        ATTRS.forEach(a => { counts[a] = { kinds: 0, qty: 0 } })
        let markedCount = 0, totalQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const item = nameField(r[0], '第 ' + row.no + ' 行物品', 24)
          if (seen.has(item)) fail('物品「' + item + '」重复，请合并为一行')
          seen.add(item)
          const qty = int(numField(r[1], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const attr = enumField(r[2], '「' + item + '」属性', ATTRS)
          const box = r[3] === '-' ? '-' : codeField(r[3], '「' + item + '」箱号', 16)
          const marked = yesNo(r[4], '「' + item + '」已贴标')
          if (marked === '是') markedCount++
          counts[attr].kinds++
          counts[attr].qty += qty
          totalQty += qty
          if (attr !== '普通') {
            if (marked === '否') issues.push(item + '（' + attr + '）未贴标')
            if (box === '-') issues.push(item + '（' + attr + '）未填箱号')
            if (box !== '-') {
              const bk = box.toUpperCase()
              if (!boxes.has(bk)) boxes.set(bk, { code: box, qty: 0 })
              boxes.get(bk).qty += qty
            }
          }
        }
        const countTxt = ATTRS.map(a => a + ' ' + counts[a].kinds + ' 种/' + counts[a].qty + ' 件').join('、')
        const boxTxt = boxes.size ? Array.from(boxes.values()).map(b => b.code + ' ' + b.qty + ' 件').join('、') : '无'
        return '共 ' + rows.length + ' 种 ' + totalQty + ' 件：' + countTxt + '；贴标率 ' + fmt(markedCount / rows.length * 100, 2) + '%（' + markedCount + '/' + rows.length + ' 项）；特殊物品所在箱：' + boxTxt + '；' + (issues.length ? '问题 ' + issues.length + ' 个：' + issues.join('；') : '问题：无，全部通过')
      }
    })

  // 14. 首晚用品核对
  add('moving-item-firstnight-check', 'life', '首晚用品核对',
    '每行填 物品,首晚必需（是/否）,所在箱号（字母、数字、-、_，最多 16 字符；未装箱填 -）,已装入（是/否），1–100 行，物品最多 24 字且不可重名。首晚必需物品须“已装入=是”且箱号不为 - 才算就绪；输出首晚必需项数与占比、已就绪的首晚箱及箱内清单、尚未就绪项与原因。清单中没有首晚必需物品时返回提示文字而非报错。',
    '床单,是,S-01,是\n枕头,是,S-01,是\n洗漱包,是,-,否\n拖鞋,是,S-01,是\n冬衣,否,B-02,否\n装饰画,否,B-06,是', {
      '处理': s => {
        const rows = dataLines(s, 30000, 100)
        const seen = new Set(), boxes = new Map(), notReady = []
        let firstKinds = 0, ready = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const item = nameField(r[0], '第 ' + row.no + ' 行物品', 24)
          if (seen.has(item)) fail('物品「' + item + '」重复，请合并为一行')
          seen.add(item)
          const need = yesNo(r[1], '「' + item + '」首晚必需')
          const box = r[2] === '-' ? '-' : codeField(r[2], '「' + item + '」所在箱号', 16)
          const packed = yesNo(r[3], '「' + item + '」已装入')
          if (need === '是') {
            firstKinds++
            if (packed === '是' && box !== '-') {
              ready++
              const bk = box.toUpperCase()
              if (!boxes.has(bk)) boxes.set(bk, { code: box, items: [] })
              boxes.get(bk).items.push(item)
            } else {
              notReady.push(item + '（' + (packed === '否' ? '未装入' : '未填箱号') + '）')
            }
          }
        }
        if (firstKinds === 0) return '清单共 ' + rows.length + ' 项，没有标记为“首晚必需”的物品，未生成首晚箱清单'
        const boxList = Array.from(boxes.values())
        const boxTxt = boxList.length ? boxList.map(b => b.code + '（' + b.items.length + ' 项：' + b.items.join('、') + '）').join('；') : '无'
        return '首晚必需 ' + firstKinds + ' 项（占 ' + rows.length + ' 项的 ' + fmt(firstKinds / rows.length * 100, 2) + '%）：已装入 ' + ready + ' 项，首晚箱 ' + boxList.length + ' 个：' + boxTxt + '；尚未装入 ' + notReady.length + ' 项' + (notReady.length ? '：' + notReady.join('、') : '（无）')
      }
    })

  // 15. 搬前搬后清单核对
  add('moving-item-beforeafter', 'life', '搬前搬后清单核对',
    '用空行分隔两段：空行前为搬出前清单，空行后为搬入后清单；每行填 房间,物品,数量（1–99999 的整数），每段 1–200 行，房间最多 12 字、物品最多 24 字，段内不要留空行。同一段内“房间+物品”重复行先合并求和，再逐项输出 一致/少到/多出/未到/新增 及数量差；统计搬前与搬后项数、总件数、件数差、各状态项数和到位率（各搬前物品到位数量按不超过搬前数量计，合计÷搬前总件数×100%）。只核对数量，不区分具体件次与破损。',
    '主卧,四件套,2\n主卧,枕头,3\n主卧,枕头,1\n客厅,书籍,20\n厨房,碗碟,18\n阳台,绿植,3\n\n主卧,四件套,2\n主卧,枕头,3\n客厅,书籍,22\n厨房,碗碟,18\n书房,台灯,1', {
      '处理': s => {
        const sections = sectionTwo(s, 40000, 402)
        const parse = (sec, label) => {
          if (sec.length > 200) fail(label + '最多 200 行')
          const map = new Map()
          let totalQty = 0
          sec.forEach((text, i) => {
            const r = fieldsOf(text, 3, label + '第 ' + (i + 1) + ' 行')
            const room = nameField(r[0], label + '第 ' + (i + 1) + ' 行房间', 12)
            const item = nameField(r[1], label + '第 ' + (i + 1) + ' 行物品', 24)
            const qty = int(numField(r[2], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
            const key = room + '\u0000' + item
            if (!map.has(key)) map.set(key, { room: room, item: item, qty: 0 })
            map.get(key).qty += qty
            totalQty += qty
          })
          return { map: map, totalQty: totalQty }
        }
        const before = parse(sections[0], '搬出前清单'), after = parse(sections[1], '搬入后清单')
        const stat = { same: 0, less: 0, more: 0, missing: 0, extra: 0 }
        const parts = []
        let arrived = 0
        for (const entry of before.map) {
          const b = entry[1], a = after.map.get(entry[0])
          if (!a) {
            stat.missing++
            parts.push('未到：' + b.room + ' ' + b.item + ' 差 ' + b.qty + ' 件（搬前 ' + b.qty + '，搬后 0）')
            continue
          }
          arrived += Math.min(a.qty, b.qty)
          const diff = a.qty - b.qty
          if (diff === 0) {
            stat.same++
            parts.push('一致：' + b.room + ' ' + b.item + ' ' + b.qty + ' 件')
          } else if (diff < 0) {
            stat.less++
            parts.push('少到：' + b.room + ' ' + b.item + ' 少 ' + (-diff) + ' 件（搬前 ' + b.qty + '，搬后 ' + a.qty + '）')
          } else {
            stat.more++
            parts.push('多出：' + b.room + ' ' + b.item + ' 多 ' + diff + ' 件（搬前 ' + b.qty + '，搬后 ' + a.qty + '）')
          }
        }
        for (const entry of after.map) {
          if (!before.map.has(entry[0])) {
            const a = entry[1]
            stat.extra++
            parts.push('新增：' + a.room + ' ' + a.item + ' ' + a.qty + ' 件')
          }
        }
        const diffQty = after.totalQty - before.totalQty
        return parts.join('；') + '；统计：搬前 ' + before.map.size + ' 项/' + before.totalQty + ' 件，搬后 ' + after.map.size + ' 项/' + after.totalQty + ' 件，件数差 ' + (diffQty > 0 ? '+' : '') + diffQty + ' 件；一致 ' + stat.same + '、少到 ' + stat.less + '、多出 ' + stat.more + '、未到 ' + stat.missing + '、新增 ' + stat.extra + '；到位率 ' + fmt(arrived / before.totalQty * 100, 2) + '%（到位 ' + arrived + '÷搬前 ' + before.totalQty + ' 件）'
      }
    })

  // 16. 房间打包进度
  add('moving-item-pack-progress', 'life', '房间打包进度',
    '每行填 房间,物品,数量（1–99999 的整数）,是否已装箱（是/否），1–200 行，房间最多 12 字、物品最多 24 字，同一“房间+物品”不可重复。按房间汇总总件数、已装箱件数、未装箱件数与打包率（已装箱件数÷总件数×100%），输出整体打包率、各房间进度及按打包率从低到高排列的未完成房间与最低房间；全部完成时提示已全部装箱。仅统计件数，不估算箱数或体积。',
    '客厅,书籍,30,是\n客厅,摆件,6,否\n主卧,衣物,25,是\n主卧,床品,4,是\n厨房,锅具,5,是\n厨房,调料,8,否\n书房,文件,12,否', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map()
        let totalQty = 0, packedQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const room = nameField(r[0], '第 ' + row.no + ' 行房间', 12)
          const item = nameField(r[1], '第 ' + row.no + ' 行物品', 24)
          const qty = int(numField(r[2], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const packed = yesNo(r[3], '「' + item + '」是否已装箱')
          const key = room + '\u0000' + item
          if (seen.has(key)) fail('房间「' + room + '」中物品「' + item + '」重复，请合并为一行')
          seen.add(key)
          if (!rooms.has(room)) rooms.set(room, { name: room, qty: 0, packed: 0, idx: rooms.size })
          const rm = rooms.get(room)
          rm.qty += qty
          totalQty += qty
          if (packed === '是') { rm.packed += qty; packedQty += qty }
        }
        const list = Array.from(rooms.values()).map(r => ({
          name: r.name, qty: r.qty, packed: r.packed, idx: r.idx, rate: r.packed / r.qty * 100
        }))
        const detail = list.map(r => r.name + ' ' + fmt(r.rate, 2) + '%（' + r.packed + '/' + r.qty + ' 件）').join('、')
        if (packedQty === totalQty) {
          return '整体：全部 ' + list.length + ' 个房间、' + totalQty + ' 件均已装箱（打包率 100%）；房间进度：' + detail
        }
        const incomplete = list.filter(r => r.rate < 100).sort((a, b) => a.rate - b.rate || a.idx - b.idx)
        const minRate = incomplete[0].rate
        const lowest = incomplete.filter(r => Math.abs(r.rate - minRate) < 1e-9).map(r => r.name)
        return '整体：打包率 ' + fmt(packedQty / totalQty * 100, 2) + '%（' + packedQty + '/' + totalQty + ' 件）；房间进度：' + detail + '；未完成房间（按打包率从低到高）：' + incomplete.map(r => r.name + ' ' + fmt(r.rate, 2) + '%（' + r.packed + '/' + r.qty + ' 件）').join('、') + '；进度最低：' + lowest.join('、')
      }
    })

  /* ==================== 三、分箱标签（8 项） ==================== */

  // 17. 分箱标签生成
  add('moving-box-label', 'life', '分箱标签生成',
    '每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（最多 12 字）,物品（多项用 + 连接，每项 1–20 字、最多 12 项，项间不可重复）,负责人（最多 12 字）,标记（普通/优先/易碎），1–100 箱。输出每箱纯文本标签：箱号、房间、标记、负责人、物品项数与清单，并在首行汇总各标记箱数；空项、重复箱号/物品或字段不符时报错。不含二维码与打印排版。',
    'B-01,厨房,碗碟+砂锅+调料瓶+保鲜盒,妈妈,易碎\nB-02,主卧,四件套+枕头+睡衣,爸爸,优先\nB-03,书房,小说+画册+台灯,小雅,普通', {
      '处理': s => {
        const rows = dataLines(s, 40000, 100)
        const seen = new Set(), labels = [], markCount = { '普通': 0, '优先': 0, '易碎': 0 }
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          const rawItems = r[2].split('+').map(x => x.trim())
          if (rawItems.length > 12) fail('箱号 ' + box + ' 的物品超过 12 项，请拆分到其他箱')
          if (rawItems.some(x => !x)) fail('箱号 ' + box + ' 的物品清单格式有误，多项用 + 连接且不能有空项')
          const itemSeen = new Set(), items = []
          for (const tok of rawItems) {
            const it = nameField(tok, '箱号 ' + box + ' 的物品', 20)
            if (itemSeen.has(it)) fail('箱号 ' + box + ' 中物品「' + it + '」重复')
            itemSeen.add(it)
            items.push(it)
          }
          const owner = nameField(r[3], '箱号 ' + box + ' 的负责人', 12)
          const mark = enumField(r[4], '箱号 ' + box + ' 的标记', ['普通', '优先', '易碎'])
          markCount[mark]++
          labels.push('【' + box + '｜' + room + '】标记：' + mark + '｜负责人：' + owner + '｜共 ' + items.length + ' 项\n物品：' + items.join('、'))
        }
        return '共 ' + labels.length + ' 箱：普通 ' + markCount['普通'] + ' 箱、优先 ' + markCount['优先'] + ' 箱、易碎 ' + markCount['易碎'] + ' 箱\n' + labels.join('\n\n')
      }
    })

  // 18. 箱号连续性核对
  add('moving-box-number-check', 'life', '箱号连续性核对',
    '首行填 箱号前缀（1–12 位字母或汉字，不含数字、空格或符号）；随后每行填 1 个箱号，格式为“前缀-数字”（数字 1–9999，最多 4 位，可带前导 0），1–500 行。检查格式、重复号（按数值比较，如 A-1 与 A-01 视为同号）、缺号与最大号，输出应有箱数、不同箱号数、重复号、缺号区间（按输入中最大位数补零）与下一个可用号；仅处理单一口径前缀，不生成标签。',
    'A\nA-001\nA-002\nA-004\nA-004\nA-006', {
      '处理': s => {
        const rows = dataLines(s, 20000, 501)
        const prefix = fieldsOf(rows[0].text, 1, '首行')[0]
        if (!/^[\u4e00-\u9fffA-Za-z]{1,12}$/.test(prefix)) fail('箱号前缀「' + (prefix || '空') + '」须为 1–12 位字母或汉字，不含数字、空格或符号')
        if (rows.length < 2) fail('首行之后至少填写 1 个箱号')
        const seen = new Map(), nums = [], widths = []
        for (let i = 1; i < rows.length; i++) {
          const code = fieldsOf(rows[i].text, 1, '第 ' + rows[i].no + ' 行')[0]
          const m = /^([\u4e00-\u9fffA-Za-z]+)-(\d{1,4})$/.exec(code)
          if (!m) fail('第 ' + rows[i].no + ' 行箱号「' + code + '」格式有误，应为「' + prefix + '-数字」（数字最多 4 位）')
          if (m[1] !== prefix) fail('第 ' + rows[i].no + ' 行箱号「' + code + '」的前缀不是「' + prefix + '」')
          const n = Number(m[2])
          if (n < 1 || n > 9999) fail('第 ' + rows[i].no + ' 行箱号「' + code + '」的数字须在 1 到 9999 之间')
          widths.push(m[2].length)
          nums.push(n)
          seen.set(n, (seen.get(n) || 0) + 1)
        }
        const width = Math.max.apply(null, widths)
        let max = 0
        nums.forEach(n => { if (n > max) max = n })
        const dup = Array.from(seen.entries()).filter(x => x[1] > 1).sort((a, b) => a[0] - b[0])
        const missing = []
        for (let n = 1; n <= max; n++) if (!seen.has(n)) missing.push(n)
        const ranges = []
        for (let i = 0; i < missing.length;) {
          let j = i
          while (j + 1 < missing.length && missing[j + 1] === missing[j] + 1) j++
          ranges.push(i === j ? prefix + '-' + pad(missing[i], width) : prefix + '-' + pad(missing[i], width) + '–' + pad(missing[j], width))
          i = j + 1
        }
        const dupTxt = dup.length ? dup.map(x => prefix + '-' + pad(x[0], width) + '（多 ' + (x[1] - 1) + ' 行）').join('、') : '无'
        const missTxt = ranges.length ? ranges.join('、') : '无'
        const nextTxt = max < 9999 ? prefix + '-' + pad(max + 1, width) : '无（已达 9999 上限）'
        return '前缀「' + prefix + '」：按 1–' + max + ' 连续编号应有 ' + max + ' 箱，实有 ' + seen.size + ' 个不同箱号（共 ' + nums.length + ' 行）；重复：' + dupTxt + '；缺号：' + missTxt + '；下一个可用号：' + nextTxt
      }
    })

  // 19. 箱标签打印顺序
  add('moving-box-sort-print', 'life', '箱标签打印顺序',
    '每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（最多 12 字）,优先级（1–9 的整数，1 最优先）,打印份数（1–20 的整数），1–100 箱。按优先级升序、房间首次出现顺序、箱号自然顺序（箱号内连续数字段按数值比较，如 K-2 在 K-10 前）排序，输出打印顺序、每箱份数、累计份数、总份数及按房间分组的份数小计。仅计算顺序与份数，不生成标签内容。',
    'K-2,厨房,1,3\nB-10,主卧,2,1\nK-10,厨房,1,2\nB-2,主卧,2,2\nS-1,书房,3,1', {
      '处理': s => {
        const rows = dataLines(s, 20000, 100)
        const seen = new Set(), rooms = new Map(), boxes = []
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          const prio = int(numField(r[2], '箱号 ' + box + ' 的优先级'), '箱号 ' + box + ' 的优先级', 1, 9)
          const copies = int(numField(r[3], '箱号 ' + box + ' 的打印份数'), '箱号 ' + box + ' 的打印份数', 1, 20)
          if (!rooms.has(room)) rooms.set(room, { name: room, copies: 0, idx: rooms.size })
          rooms.get(room).copies += copies
          boxes.push({ box: box, room: room, prio: prio, copies: copies, idx: boxes.length, roomIdx: rooms.get(room).idx })
        }
        const sorted = boxes.slice().sort((a, b) => a.prio - b.prio || a.roomIdx - b.roomIdx || naturalCompare(a.box, b.box) || a.idx - b.idx)
        let cum = 0
        const lines = sorted.map((b, i) => {
          cum += b.copies
          return (i + 1) + '. ' + b.box + ' ' + b.room + '（优先级 ' + b.prio + '）×' + b.copies + ' 份，累计 ' + cum + ' 份'
        })
        const roomTxt = Array.from(rooms.values()).map(r => r.name + ' ' + r.copies + ' 份').join('、')
        return '打印顺序（共 ' + boxes.length + ' 箱，合计 ' + cum + ' 份）：' + lines.join('；') + '；按房间：' + roomTxt
      }
    })

  // 20. 物品装箱查询
  add('moving-box-content-find', 'life', '物品装箱查询',
    '每行填 箱号（字母、数字、-、_，最多 20 字符，不区分大小写视为同一箱）,物品（最多 20 字），1–300 行；同一箱内可登记多种物品，同一“箱号+物品”重复行只计一次箱号归属。按物品汇总所在箱号（去重、按首次出现顺序），同一物品出现在 2 个及以上箱时标为“分散”，并输出总条目数、箱号数、物品种数与分散清单；不做同义词或模糊匹配。',
    'B-01,四件套\nB-01,枕头\nB-02,枕头\nB-02,睡衣\nK-01,砂锅\nK-01,碗碟\nK-02,调料瓶\nS-01,小说\nS-01,台灯\nS-02,小说', {
      '处理': s => {
        const rows = dataLines(s, 30000, 300)
        const boxSet = new Map(), items = new Map()
        for (const row of rows) {
          const r = fieldsOf(row.text, 2, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 20)
          const item = nameField(r[1], '第 ' + row.no + ' 行物品', 20)
          const bk = box.toUpperCase()
          if (!boxSet.has(bk)) boxSet.set(bk, box)
          if (!items.has(item)) items.set(item, { item: item, boxes: [], boxKeys: new Set() })
          const rec = items.get(item)
          if (!rec.boxKeys.has(bk)) { rec.boxKeys.add(bk); rec.boxes.push(boxSet.get(bk)) }
        }
        const dispersed = []
        const detail = []
        for (const rec of items.values()) {
          if (rec.boxes.length > 1) dispersed.push(rec.item)
          detail.push(rec.item + '：' + rec.boxes.join('、') + (rec.boxes.length > 1 ? '（分散 ' + rec.boxes.length + ' 箱）' : ''))
        }
        return '共 ' + rows.length + ' 行，涉及 ' + boxSet.size + ' 个箱号、' + items.size + ' 种物品；' + detail.join('；') + '；分散物品 ' + dispersed.length + ' 种：' + (dispersed.length ? dispersed.join('、') : '无')
      }
    })

  // 21. 分箱标签字段校验
  add('moving-box-label-audit', 'life', '分箱标签字段校验',
    '每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（未知填 -，否则最多 12 字）,物品数（0–999 的整数）,负责人（未知填 -，否则最多 12 字）,是否封箱（是/否）,标签是否已打印（是/否），1–100 行。已封箱必须房间与负责人已填、物品数≥1 且标签已打印，否则记为问题箱；未封箱且同时满足这四项条件的记为“可封箱”。输出逐箱结论、已封/未封统计与各房间已封箱登记物品数（含问题箱中已登记数量），仅校验字段完整性。',
    'B-01,厨房,8,妈妈,是,是\nB-02,主卧,5,-,是,是\nB-03,书房,0,小雅,是,否\nB-04,客厅,6,爸爸,否,是\nB-05,-,0,小姨,否,否', {
      '处理': s => {
        const rows = dataLines(s, 30000, 100)
        const seen = new Set(), boxes = []
        for (const row of rows) {
          const r = fieldsOf(row.text, 6, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = r[1] === '-' ? '-' : nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          const count = int(numField(r[2], '箱号 ' + box + ' 的物品数'), '箱号 ' + box + ' 的物品数', 0, 999)
          const owner = r[3] === '-' ? '-' : nameField(r[3], '箱号 ' + box + ' 的负责人', 12)
          const sealed = yesNo(r[4], '箱号 ' + box + ' 是否封箱')
          const printed = yesNo(r[5], '箱号 ' + box + ' 标签是否已打印')
          const issues = []
          if (sealed === '是') {
            if (room === '-') issues.push('缺房间')
            if (owner === '-') issues.push('缺负责人')
            if (count === 0) issues.push('物品数为 0')
            if (printed === '否') issues.push('标签未打印')
          }
          const eligible = sealed === '否' && room !== '-' && owner !== '-' && count >= 1 && printed === '是'
          boxes.push({ box: box, room: room, count: count, owner: owner, sealed: sealed, printed: printed, issues: issues, eligible: eligible })
        }
        let passedSealed = 0, problemSealed = 0, eligibleUnsealed = 0, pendingUnsealed = 0, sealedTotal = 0
        const roomMap = new Map()
        const detail = boxes.map(b => {
          let txt
          if (b.sealed === '是') {
            sealedTotal++
            if (b.issues.length) { problemSealed++; txt = '已封箱：问题（' + b.issues.join('、') + '）' }
            else { passedSealed++; txt = '已封箱：通过' }
            const rk = b.room === '-' ? '未登记房间' : b.room
            if (!roomMap.has(rk)) roomMap.set(rk, { name: rk, qty: 0, boxes: 0 })
            roomMap.get(rk).qty += b.count
            roomMap.get(rk).boxes++
          } else {
            if (b.eligible) { eligibleUnsealed++; txt = '未封箱：可封箱' }
            else { pendingUnsealed++; txt = '未封箱：待完善' }
          }
          return b.box + ' ' + txt
        })
        const roomTxt = roomMap.size ? Array.from(roomMap.values()).map(r => r.name + ' ' + r.qty + ' 件（' + r.boxes + ' 箱）').join('、') : '无'
        return '共 ' + boxes.length + ' 箱：已封箱 ' + sealedTotal + ' 箱（通过 ' + passedSealed + '、问题 ' + problemSealed + '），未封箱 ' + (boxes.length - sealedTotal) + ' 箱（可封箱 ' + eligibleUnsealed + '、待完善 ' + pendingUnsealed + '）；逐箱：' + detail.join('；') + '；已封箱登记物品数（按房间，含问题箱）：' + roomTxt
      }
    })

  // 22. 箱内物品改箱
  add('moving-box-relocate-items', 'life', '箱内物品改箱',
    '用空行分隔两段：空行前为原箱单，每行填 箱号（字母、数字、-、_，最多 16 字符）,物品（最多 24 字），1–200 行，物品在原箱单中只能出现一次，段内不要留空行；空行后为调整清单，每行填 物品,新箱号（新箱号规则同前，最多 16 字符），1–50 行。调整按行依次执行：物品若在某箱则移出并放入新箱，若不在任何箱中则作为新增放入，若已在新箱则跳过。输出每次调整、最终箱单（箱号及箱内物品均按首次加入顺序）、最终被清空移除的原箱号与新建箱号，不校验实物。',
    'B-01,四件套\nB-01,枕头\nB-01,被套\nB-02,睡衣\nB-02,拖鞋\n\n枕头,B-02\n砂锅,K-02\n睡衣,B-02\n被套,B-03', {
      '处理': s => {
        const sections = sectionTwo(s, 40000, 252)
        const orig = sections[0], adj = sections[1]
        if (orig.length > 200) fail('原箱单最多 200 行')
        if (adj.length > 50) fail('调整清单最多 50 行')
        const boxes = new Map(), order = [], itemBox = new Map(), originalKeys = new Set()
        orig.forEach((text, i) => {
          const r = fieldsOf(text, 2, '原箱单第 ' + (i + 1) + ' 行')
          const box = codeField(r[0], '原箱单第 ' + (i + 1) + ' 行箱号', 16)
          const item = nameField(r[1], '原箱单第 ' + (i + 1) + ' 行物品', 24)
          const key = box.toUpperCase()
          if (itemBox.has(item)) fail('原箱单中物品「' + item + '」重复出现，请合并为唯一一行')
          itemBox.set(item, key)
          originalKeys.add(key)
          if (!boxes.has(key)) { boxes.set(key, { code: box, items: [] }); order.push(key) }
          boxes.get(key).items.push(item)
        })
        const moves = []
        adj.forEach((text, i) => {
          const r = fieldsOf(text, 2, '调整清单第 ' + (i + 1) + ' 行')
          const item = nameField(r[0], '调整清单第 ' + (i + 1) + ' 行物品', 24)
          const newBox = codeField(r[1], '调整清单第 ' + (i + 1) + ' 行新箱号', 16)
          const nk = newBox.toUpperCase()
          const fromKey = itemBox.get(item)
          if (fromKey === nk) {
            moves.push(item + '：已在 ' + boxes.get(nk).code + '，跳过')
            return
          }
          if (fromKey != null) {
            const from = boxes.get(fromKey)
            const pos = from.items.indexOf(item)
            if (pos >= 0) from.items.splice(pos, 1)
            if (!boxes.has(nk)) { boxes.set(nk, { code: newBox, items: [] }); order.push(nk) }
            boxes.get(nk).items.push(item)
            itemBox.set(item, nk)
            moves.push(item + '：' + from.code + ' → ' + boxes.get(nk).code)
          } else {
            if (!boxes.has(nk)) { boxes.set(nk, { code: newBox, items: [] }); order.push(nk) }
            boxes.get(nk).items.push(item)
            itemBox.set(item, nk)
            moves.push(item + '：新增到 ' + boxes.get(nk).code)
          }
        })
        const finalKeys = order.filter(k => boxes.get(k).items.length > 0)
        const emptied = order.filter(k => originalKeys.has(k) && boxes.get(k).items.length === 0).map(k => boxes.get(k).code)
        const created = finalKeys.filter(k => !originalKeys.has(k)).map(k => boxes.get(k).code)
        const finalTxt = finalKeys.map(k => boxes.get(k).code + '（' + boxes.get(k).items.join('、') + '）').join('；')
        return '调整 ' + adj.length + ' 项：' + moves.map((m, i) => (i + 1) + '）' + m).join('；') + '；最终 ' + finalKeys.length + ' 箱、' + itemBox.size + ' 项物品：' + finalTxt + '；移出后变空并移除：' + (emptied.length ? emptied.join('、') : '无') + '；新建箱号：' + (created.length ? created.join('、') : '无')
      }
    })

  // 23. 房间分箱色标
  add('moving-box-room-color', 'life', '房间分箱色标',
    '每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（最多 12 字），1–100 箱，房间最多 12 种。按房间首次出现顺序从 12 种固定色标（红、橙、黄、绿、青、蓝、紫、粉、棕、灰、黑、橄榄）依次分配，输出每个房间的色标名称、十六进制色值、箱数与箱号列表；超过 12 个房间直接报错，不生成近似色。色值仅作标签标记参考，不涉及打印校色。',
    'B-01,厨房\nB-02,主卧\nB-03,厨房\nB-04,客厅\nB-05,主卧', {
      '处理': s => {
        const COLORS = [
          { name: '红', hex: '#D32F2F' }, { name: '橙', hex: '#EF6C00' }, { name: '黄', hex: '#F9A825' },
          { name: '绿', hex: '#2E7D32' }, { name: '青', hex: '#00838F' }, { name: '蓝', hex: '#1565C0' },
          { name: '紫', hex: '#6A1B9A' }, { name: '粉', hex: '#C2185B' }, { name: '棕', hex: '#6D4C41' },
          { name: '灰', hex: '#546E7A' }, { name: '黑', hex: '#212121' }, { name: '橄榄', hex: '#827717' }
        ]
        const rows = dataLines(s, 20000, 100)
        const seen = new Set(), rooms = new Map()
        for (const row of rows) {
          const r = fieldsOf(row.text, 2, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          if (!rooms.has(room)) {
            if (rooms.size >= COLORS.length) fail('房间超过 12 种，最多支持 12 种固定色标，请合并房间名称')
            rooms.set(room, { name: room, boxes: [] })
          }
          rooms.get(room).boxes.push(box)
        }
        const detail = Array.from(rooms.values()).map((r, i) => r.name + '：色标 ' + COLORS[i].name + '（' + COLORS[i].hex + '），' + r.boxes.length + ' 箱（' + r.boxes.join('、') + '）')
        return '共 ' + rows.length + ' 箱、' + rooms.size + ' 个房间：' + detail.join('；')
      }
    })

  // 24. 装箱封箱进度
  add('moving-box-pack-progress', 'life', '装箱封箱进度',
    '每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（最多 12 字）,状态（未装/已装未封/已封）,物品数（0–999 的整数），1–200 箱。按房间汇总箱数、三种状态箱数、封箱率（已封箱数÷总箱数×100%）与装箱率（已装未封与已封合计÷总箱数×100%），输出整体进度、已封箱内登记物品数、未封箱清单与封箱率最低的房间；全部封箱时明确提示。状态与物品数不强制联动，不校验实际箱内物品。',
    'B-01,厨房,已封,8\nB-02,厨房,已装未封,5\nB-03,主卧,已封,6\nB-04,主卧,未装,0\nB-05,客厅,已装未封,4\nB-06,书房,未装,3', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map(), unsealed = []
        let sealed = 0, packed = 0, totalItems = 0, sealedItems = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          const status = enumField(r[2], '箱号 ' + box + ' 的状态', ['未装', '已装未封', '已封'])
          const items = int(numField(r[3], '箱号 ' + box + ' 的物品数'), '箱号 ' + box + ' 的物品数', 0, 999)
          if (!rooms.has(room)) rooms.set(room, { name: room, count: 0, sealed: 0, packing: 0, progress: 0, todo: 0, idx: rooms.size })
          const rm = rooms.get(room)
          rm.count++
          if (status === '已封') { sealed++; rm.sealed++; rm.packing++; packed++; sealedItems += items }
          else if (status === '已装未封') { rm.progress++; rm.packing++; packed++ }
          else rm.todo++
          if (status !== '已封') unsealed.push(box + '（' + status + '，' + items + ' 件）')
          totalItems += items
        }
        const list = Array.from(rooms.values()).map(r => ({ name: r.name, count: r.count, sealed: r.sealed, progress: r.progress, todo: r.todo, packing: r.packing, idx: r.idx, rate: r.sealed / r.count * 100 }))
        const roomTxt = list.map(r => r.name + '：' + r.count + ' 箱（已封 ' + r.sealed + '、已装未封 ' + r.progress + '、未装 ' + r.todo + '），封箱率 ' + fmt(r.rate, 2) + '%，装箱率 ' + fmt(r.packing / r.count * 100, 2) + '%').join('；')
        let tail
        if (sealed === rows.length) tail = '全部箱子均已封箱'
        else {
          const notSealedRooms = list.filter(r => r.sealed < r.count)
          const minRate = Math.min.apply(null, notSealedRooms.map(r => r.rate))
          const lowest = notSealedRooms.filter(r => Math.abs(r.rate - minRate) < 1e-9).map(r => r.name)
          tail = '未封箱清单：' + unsealed.join('、') + '；封箱率最低：' + lowest.join('、') + '（' + fmt(minRate, 2) + '%）'
        }
        return '整体：' + rows.length + ' 箱，已封 ' + sealed + ' 箱（封箱率 ' + fmt(sealed / rows.length * 100, 2) + '%），已装箱 ' + packed + ' 箱（装箱率 ' + fmt(packed / rows.length * 100, 2) + '%），未封 ' + (rows.length - sealed) + ' 箱；登记物品 ' + totalItems + ' 件，其中已封箱内 ' + sealedItems + ' 件；按房间：' + roomTxt + '；' + tail
      }
    })

  /* ==================== 四、拆包清点（8 项） ==================== */

  // 25. 拆包单箱核对
  add('moving-unpack-box-check', 'life', '拆包单箱核对',
    '用空行分隔两段：空行前为箱单（应有物品），每行填 箱号（字母、数字、-、_，最多 16 字符）,物品（最多 24 字）,应有数量（1–99999 的整数）；空行后为实拆记录，每行填 箱号,物品,实收数量（1–99999 的整数）,状态（完好/破损）。每段 1–200 行，段内“箱号+物品”不可重复，段内不留空行；实拆可含箱单外的物品与箱号。逐项标出 一致/短少/超出/破损（数量一致）/破损且短少/破损且超出/未拆到/箱单外新增（破损），并汇总应有总件数、实收总件数、件数差、涉及箱号数、异常项数与破损项数；不判断破损责任。',
    'B-01,四件套,2\nB-01,枕头,4\nB-02,碗碟,18\nB-02,砂锅,1\nK-01,调料瓶,6\n\nB-01,四件套,2,完好\nB-01,枕头,3,完好\nB-02,碗碟,18,破损\nB-02,砂锅,1,完好\nS-01,台灯,1,完好', {
      '处理': s => {
        const sections = sectionTwo(s, 40000, 402)
        const boxes = new Set()
        const parse = (sec, label, isActual) => {
          if (sec.length > 200) fail(label + '最多 200 行')
          const map = new Map()
          sec.forEach((text, i) => {
            const r = fieldsOf(text, isActual ? 4 : 3, label + '第 ' + (i + 1) + ' 行')
            const box = codeField(r[0], label + '第 ' + (i + 1) + ' 行箱号', 16)
            const item = nameField(r[1], label + '第 ' + (i + 1) + ' 行物品', 24)
            const qty = int(numField(r[2], '「' + item + '」' + (isActual ? '实收数量' : '应有数量')), '「' + item + '」' + (isActual ? '实收数量' : '应有数量'), 1, 99999)
            const status = isActual ? enumField(r[3], '「' + item + '」状态', ['完好', '破损']) : '完好'
            const bk = box.toUpperCase()
            boxes.add(bk)
            const key = bk + '\u0000' + item
            if (map.has(key)) fail(label + '中箱号「' + box + '」的物品「' + item + '」重复，请合并为一行')
            map.set(key, { box: box, item: item, qty: qty, status: status, key: key })
          })
          return map
        }
        const expected = parse(sections[0], '箱单', false), actual = parse(sections[1], '实拆记录', true)
        let expectedTotal = 0, actualTotal = 0, same = 0, missing = 0, damaged = 0
        const parts = []
        for (const entry of expected) {
          const exp = entry[1], act = actual.get(entry[0])
          expectedTotal += exp.qty
          if (!act) {
            missing++
            parts.push('未拆到：' + exp.box + ' ' + exp.item + ' 应有 ' + exp.qty + ' 件，无实拆记录')
            continue
          }
          const diff = act.qty - exp.qty
          const bad = act.status === '破损'
          if (bad) damaged++
          if (diff === 0 && !bad) {
            same++
            parts.push('一致：' + exp.box + ' ' + exp.item + ' ' + exp.qty + ' 件')
            continue
          }
          let label
          if (bad) {
            if (diff === 0) label = '破损（数量一致）'
            else if (diff < 0) label = '破损且短少'
            else label = '破损且超出'
          } else label = diff < 0 ? '短少' : '超出'
          parts.push(label + '：' + exp.box + ' ' + exp.item + '（应有 ' + exp.qty + '，实收 ' + act.qty + '，差 ' + (diff > 0 ? '+' : '') + diff + ' 件' + (bad ? '，状态破损' : '') + '）')
        }
        for (const entry of actual) {
          const act = entry[1]
          actualTotal += act.qty
          if (!expected.has(entry[0])) {
            const bad = act.status === '破损'
            if (bad) damaged++
            parts.push('箱单外新增' + (bad ? '（破损）' : '') + '：' + act.box + ' ' + act.item + ' ' + act.qty + ' 件')
          }
        }
        const abnormal = parts.length - same
        const diffTotal = actualTotal - expectedTotal
        return '应有 ' + expectedTotal + ' 件，实收 ' + actualTotal + ' 件，相差 ' + (diffTotal > 0 ? '+' : '') + diffTotal + ' 件；涉及 ' + boxes.size + ' 个箱号，异常 ' + abnormal + ' 项（其中未拆到 ' + missing + ' 项、破损 ' + damaged + ' 项）；逐项：' + parts.join('；')
      }
    })

  // 26. 拆包进度汇总
  add('moving-unpack-progress', 'life', '拆包进度汇总',
    '每行填 房间（最多 12 字）,箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,状态（未拆/拆包中/已清点）,已清点件数,应有件数（均为 0–9999 的整数，已清点不得大于应有），1–200 行。按房间汇总箱数、各状态箱数、应有件数、已清点件数与件数清点率（应有合计为 0 时记 0%）；输出整体箱完成率（已清点箱数÷总箱数）、件数清点率、未完成箱清单，并把“已清点但件数不等”或“未拆却有已清点件数”的箱列入待复核。仅汇总进度记录。',
    '主卧,B-01,已清点,6,6\n主卧,B-02,拆包中,3,8\n客厅,B-03,已清点,3,4\n厨房,B-04,未拆,0,9\n厨房,B-05,已清点,7,7\n书房,B-06,未拆,2,5', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map(), unfinished = [], review = []
        let totalBoxes = 0, doneBoxes = 0, progBoxes = 0, todoBoxes = 0, expTotal = 0, chkTotal = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const room = nameField(r[0], '第 ' + row.no + ' 行房间', 12)
          const box = codeField(r[1], '第 ' + row.no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const status = enumField(r[2], '箱号 ' + box + ' 的状态', ['未拆', '拆包中', '已清点'])
          const checked = int(numField(r[3], '箱号 ' + box + ' 的已清点件数'), '箱号 ' + box + ' 的已清点件数', 0, 9999)
          const expected = int(numField(r[4], '箱号 ' + box + ' 的应有件数'), '箱号 ' + box + ' 的应有件数', 0, 9999)
          if (checked > expected) fail('箱号 ' + box + ' 的已清点件数不能大于应有件数')
          if (!rooms.has(room)) rooms.set(room, { name: room, boxes: 0, done: 0, prog: 0, todo: 0, exp: 0, chk: 0, idx: rooms.size })
          const rm = rooms.get(room)
          rm.boxes++
          rm.exp += expected
          rm.chk += checked
          if (status === '已清点') {
            rm.done++; doneBoxes++
            if (checked !== expected) review.push(box + '（已清点但 ' + checked + '≠' + expected + '）')
          } else {
            if (status === '拆包中') { rm.prog++; progBoxes++ } else { rm.todo++; todoBoxes++ }
            unfinished.push(box + '（' + status + ' ' + checked + '/' + expected + ' 件）')
            if (status === '未拆' && checked !== 0) review.push(box + '（未拆却有已清点 ' + checked + ' 件）')
          }
          expTotal += expected
          chkTotal += checked
          totalBoxes++
        }
        const roomTxt = Array.from(rooms.values()).map(rm => rm.name + '：' + rm.boxes + ' 箱，已清点 ' + rm.done + '、拆包中 ' + rm.prog + '、未拆 ' + rm.todo + '，清点 ' + rm.chk + '/' + rm.exp + ' 件（' + fmt(rm.exp > 0 ? rm.chk / rm.exp * 100 : 0, 2) + '%）').join('；')
        return '共 ' + totalBoxes + ' 箱：已清点 ' + doneBoxes + ' 箱（' + fmt(doneBoxes / totalBoxes * 100, 2) + '%）、拆包中 ' + progBoxes + ' 箱、未拆 ' + todoBoxes + ' 箱；应有 ' + expTotal + ' 件，已清点 ' + chkTotal + ' 件（件数清点率 ' + fmt(expTotal > 0 ? chkTotal / expTotal * 100 : 0, 2) + '%）；按房间：' + roomTxt + '；未完成箱：' + (unfinished.length ? unfinished.join('、') : '无') + '；待复核：' + (review.length ? review.join('、') : '无')
      }
    })

  // 27. 拆包工时与完成日估算
  add('moving-unpack-pace', 'life', '拆包工时与完成日估算',
    '输入 剩余箱数（1–500 的整数）,平均每箱分钟（1–600）,每天投入人数（1–20 的整数）,每人每天可用分钟（1–1440 的整数）,开始日期（YYYY-MM-DD，1900–2100），共 5 项用逗号分隔。总工时 = 箱数×每箱分钟；每日工时 = 人数×每人每天分钟；所需天数 = 向上取整(总工时÷每日工时)，完成日期 = 开始日期 +（天数−1）天，从开始日当天算第 1 天且不跳过周末。输出总工时、每日工时、天数、起止日期与最后一天工时（折合每人分钟）；完成日期超过 2100-12-31 时报错。仅按平均速度估算。',
    '12,35,2,180,2026-06-02', {
      '处理': s => {
        const t = splitTokens(s, 5, '剩余箱数,平均每箱分钟,每天人数,每人每天可用分钟,开始日期')
        const boxes = int(numField(t[0], '剩余箱数'), '剩余箱数', 1, 500)
        const perBox = range(numField(t[1], '平均每箱分钟'), '平均每箱分钟', 1, 600)
        const people = int(numField(t[2], '每天人数'), '每天人数', 1, 20)
        const perPerson = int(numField(t[3], '每人每天可用分钟'), '每人每天可用分钟', 1, 1440)
        const start = parseDate(t[4], '开始日期')
        const total = boxes * perBox
        const daily = people * perPerson
        const days = up(total / daily)
        const finish = dateFromDay(start.day + days - 1)
        if (finish.day > MAX_DAY) fail('完成日期超过 2100-12-31，请缩短工期或提前开始日期')
        const last = total - (days - 1) * daily
        return '总工时 ' + fmt(total, 2) + ' 分钟（' + boxes + ' 箱×' + fmt(perBox, 2) + ' 分钟）；每日可投入 ' + people + ' 人×' + perPerson + ' 分钟=' + daily + ' 分钟；需 ' + days + ' 天（' + start.text + ' 至 ' + finish.text + '，不跳过周末），最后一天工时 ' + fmt(last, 2) + ' 分钟（折合每人 ' + fmt(last / people, 2) + ' 分钟）'
      }
    })

  // 28. 拆包差异台账
  add('moving-unpack-discrepancy', 'life', '拆包差异台账',
    '每行填 箱号（字母、数字、-、_，最多 16 字符）,房间（最多 12 字）,物品（最多 24 字）,问题类型（缺失/破损/多出）,数量（1–99999 的整数）,处理状态（待处理/跟进中/已解决/无需处理），1–200 行，同一“箱号+物品+问题类型”不可重复。按问题类型和处理状态分别汇总项数与件数；已解决与无需处理记为已关闭，其余为未关闭，输出关闭率（已关闭项数÷总项数×100%）及全部未关闭项明细。仅登记差异，不判断责任或赔偿。',
    'B-01,主卧,四件套,破损,1,待处理\nB-01,主卧,枕头,缺失,1,跟进中\nB-02,厨房,砂锅,破损,1,已解决\nB-03,客厅,书籍,缺失,5,待处理\nB-04,厨房,调料瓶,多出,2,无需处理\nB-05,书房,台灯,多出,1,已解决', {
      '处理': s => {
        const TYPES = ['缺失', '破损', '多出'], STATUSES = ['待处理', '跟进中', '已解决', '无需处理'], CLOSED = ['已解决', '无需处理']
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), byType = {}, byStatus = {}, items = []
        TYPES.forEach(t => { byType[t] = { rows: 0, qty: 0 } })
        STATUSES.forEach(st => { byStatus[st] = { rows: 0, qty: 0 } })
        let totalQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 6, '第 ' + row.no + ' 行')
          const box = codeField(r[0], '第 ' + row.no + ' 行箱号', 16)
          const room = nameField(r[1], '第 ' + row.no + ' 行房间', 12)
          const item = nameField(r[2], '第 ' + row.no + ' 行物品', 24)
          const type = enumField(r[3], '「' + item + '」问题类型', TYPES)
          const qty = int(numField(r[4], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const status = enumField(r[5], '「' + item + '」处理状态', STATUSES)
          const key = box.toUpperCase() + '\u0000' + item + '\u0000' + type
          if (seen.has(key)) fail('箱号「' + box + '」的物品「' + item + '」问题类型「' + type + '」重复，请合并为一行')
          seen.add(key)
          byType[type].rows++
          byType[type].qty += qty
          byStatus[status].rows++
          byStatus[status].qty += qty
          totalQty += qty
          items.push({ box: box, room: room, item: item, type: type, qty: qty, status: status })
        }
        const closed = items.filter(x => CLOSED.indexOf(x.status) >= 0)
        const open = items.filter(x => CLOSED.indexOf(x.status) < 0)
        const typeTxt = TYPES.map(t => t + ' ' + byType[t].rows + ' 项/' + byType[t].qty + ' 件').join('、')
        const statusTxt = STATUSES.map(st => st + ' ' + byStatus[st].rows + ' 项/' + byStatus[st].qty + ' 件').join('、')
        const openTxt = open.length ? open.map(x => x.box + ' ' + x.room + ' ' + x.item + ' ' + x.type + ' ' + x.qty + ' 件（' + x.status + '）').join('；') : '无'
        return '共 ' + items.length + ' 项 ' + totalQty + ' 件：' + typeTxt + '；处理状态：' + statusTxt + '；已关闭 ' + closed.length + ' 项（关闭率 ' + fmt(closed.length / items.length * 100, 2) + '%）；未关闭 ' + open.length + ' 项' + (open.length ? '：' + openTxt : '（无）')
      }
    })

  // 29. 今日拆包排程
  add('moving-unpack-today', 'life', '今日拆包排程',
    '首行填 今日可用分钟（1–1440 的整数）,开始时刻（HH:MM，00:00–23:59，开始+可用分钟不得超过 24:00）；随后每行填 箱号（字母、数字、-、_，最多 16 字符，不区分大小写唯一）,房间（最多 12 字）,优先级（1–9 的整数，1 最高）,预计分钟（1–600 的整数）,状态（未拆/已拆），1–100 行。已拆箱忽略；未拆箱按优先级升序、同级预计分钟升序、再按输入顺序逐个尝试，能放入剩余时间的就安排，放不下则跳过并继续看后面的小箱。输出今日顺序与起止时刻、安排箱数与分钟、结束时刻及未安排箱号；不拆分箱子。',
    '120,19:00\nB-01,厨房,1,45,未拆\nB-02,主卧,1,50,未拆\nB-03,客厅,2,80,未拆\nB-04,书房,2,30,未拆\nB-05,厨房,3,25,未拆\nB-06,主卧,1,40,已拆', {
      '处理': s => {
        const rows = dataLines(s, 30000, 101)
        const f0 = fieldsOf(rows[0].text, 2, '首行')
        const avail = int(numField(f0[0], '今日可用分钟'), '今日可用分钟', 1, 1440)
        const start = parseClock(f0[1], '开始时刻')
        if (start + avail > 1440) fail('开始时刻加今日可用分钟超过当日 24:00，请缩短可用时间或提前开始时刻')
        if (rows.length < 2) fail('首行之后至少填写一行 箱号,房间,优先级,预计分钟,状态')
        const seen = new Set(), unopened = [], done = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 5, '第 ' + rows[i].no + ' 行')
          const box = codeField(r[0], '第 ' + rows[i].no + ' 行箱号', 16)
          const key = box.toUpperCase()
          if (seen.has(key)) fail('箱号「' + box + '」重复（不区分大小写）')
          seen.add(key)
          const room = nameField(r[1], '箱号 ' + box + ' 的房间', 12)
          const prio = int(numField(r[2], '箱号 ' + box + ' 的优先级'), '箱号 ' + box + ' 的优先级', 1, 9)
          const dur = int(numField(r[3], '箱号 ' + box + ' 的预计分钟'), '箱号 ' + box + ' 的预计分钟', 1, 600)
          const status = enumField(r[4], '箱号 ' + box + ' 的状态', ['未拆', '已拆'])
          if (status === '已拆') done.push(box)
          else unopened.push({ box: box, room: room, prio: prio, dur: dur, idx: unopened.length })
        }
        if (!unopened.length) return '全部 ' + seen.size + ' 箱均已拆完，今日无需安排。'
        const candidates = unopened.slice().sort((a, b) => a.prio - b.prio || a.dur - b.dur || a.idx - b.idx)
        let remaining = avail, clock = start
        const scheduled = [], skipped = []
        for (const c of candidates) {
          if (c.dur <= remaining) {
            scheduled.push({ box: c.box, room: c.room, prio: c.prio, dur: c.dur, from: clock, to: clock + c.dur })
            clock += c.dur
            remaining -= c.dur
          } else skipped.push(c.box)
        }
        if (!scheduled.length) {
          const minDur = Math.min.apply(null, unopened.map(x => x.dur))
          return '今日可用 ' + avail + ' 分钟，未能安排任何未拆箱（最短待拆箱需 ' + minDur + ' 分钟）；未安排 ' + skipped.length + ' 箱：' + skipped.join('、')
        }
        const used = avail - remaining
        const lines = scheduled.map((x, i) => (i + 1) + '. ' + x.box + ' ' + x.room + '（优先级 ' + x.prio + '）' + fmtClock(x.from) + '–' + fmtClock(x.to) + '，' + x.dur + ' 分钟')
        return '今日安排 ' + scheduled.length + ' 箱、' + used + ' 分钟（' + fmtClock(start) + '–' + fmtClock(clock) + '，剩余 ' + remaining + ' 分钟）：' + lines.join('；') + '；未安排 ' + skipped.length + ' 箱' + (skipped.length ? '：' + skipped.join('、') : '（无）') + '；已拆完成 ' + done.length + ' 箱' + (done.length ? '（' + done.join('、') + '）' : '')
      }
    })

  // 30. 未找到物品清单
  add('moving-unpack-missing', 'life', '未找到物品清单',
    '用空行分隔两段：空行前为箱单，每行填 箱号（字母、数字、-、_，最多 16 字符）,物品（最多 24 字且不能为 -），1–300 行，同一“箱号+物品”不可重复；空行后为已找到记录，每行填 1 个物品名（每次出现代表找到 1 件，可重复，最多 600 行；完全没找到时写一行 -），段内不留空行。同一物品在箱单出现几次，就需要在已找到记录中出现几次；输出已找到项数、未找到物品及其应查找箱号、未找到项数与箱单外记录条数（含超出箱单需求次数的记录）。仅按物品名称原文匹配，不含模糊查找。',
    'B-01,枕头\nB-01,四件套\nB-02,枕头\nB-02,睡衣\nK-01,砂锅\nK-01,碗碟\n\n枕头\n四件套\n砂锅\n台灯', {
      '处理': s => {
        const sections = sectionTwo(s, 40000, 904)
        const manSec = sections[0], foundSec = sections[1]
        if (manSec.length > 300) fail('箱单最多 300 行')
        if (foundSec.length > 600) fail('已找到记录最多 600 行')
        const seen = new Set(), manifest = []
        manSec.forEach((text, i) => {
          const r = fieldsOf(text, 2, '箱单第 ' + (i + 1) + ' 行')
          const box = codeField(r[0], '箱单第 ' + (i + 1) + ' 行箱号', 16)
          const item = nameField(r[1], '箱单第 ' + (i + 1) + ' 行物品', 24)
          if (item === '-') fail('箱单第 ' + (i + 1) + ' 行物品不能写 -')
          const key = box.toUpperCase() + '\u0000' + item
          if (seen.has(key)) fail('箱单中箱号「' + box + '」的物品「' + item + '」重复，请合并为一行')
          seen.add(key)
          manifest.push({ box: box, item: item })
        })
        const foundCount = new Map()
        const dashIdx = foundSec.indexOf('-')
        if (dashIdx >= 0) {
          if (foundSec.length > 1) fail('已找到记录中的“-”表示完全没找到，只能单独占一行，不能与其他物品同时填写')
        } else {
          foundSec.forEach((text, i) => {
            const f = fieldsOf(text, 1, '已找到记录第 ' + (i + 1) + ' 行')
            const item = nameField(f[0], '已找到记录第 ' + (i + 1) + ' 行物品', 24)
            foundCount.set(item, (foundCount.get(item) || 0) + 1)
          })
        }
        const remain = new Map(foundCount)
        let matched = 0
        const missing = []
        for (const m of manifest) {
          const c = remain.get(m.item) || 0
          if (c > 0) { matched++; remain.set(m.item, c - 1) }
          else missing.push(m)
        }
        let extraCount = 0
        const extraList = []
        for (const entry of remain) {
          if (entry[1] > 0) { extraCount += entry[1]; extraList.push(entry[0] + '×' + entry[1]) }
        }
        return '箱单共 ' + manifest.length + ' 项：已找到 ' + matched + ' 项，未找到 ' + missing.length + ' 项；未找到清单：' + (missing.length ? missing.map(m => m.item + '（应在 ' + m.box + '）').join('、') : '无') + '；箱单外记录 ' + extraCount + ' 条：' + (extraList.length ? extraList.join('、') : '无')
      }
    })

  // 31. 周转箱归还核对
  add('moving-unpack-return', 'life', '周转箱归还核对',
    '每行填 类型（纸箱/周转箱/编织袋/其他）,借出数量,已归还数量,损坏数量（均为 0–9999 的整数，损坏数包含在已归还数中），1–20 行，类型不可重复。未还 = 借出−已归还；完好归还 = 已归还−损坏；归还率 = 已归还÷借出×100%（借出为 0 时记 0%）。已归还超过借出、损坏超过已归还或出现负数时报错；输出各类型未还、完好归还、损坏与归还率，以及合计、总归还率和未清类型清单。仅核对数量，不计算押金或赔偿。',
    '纸箱,20,16,2\n周转箱,6,4,0\n编织袋,5,5,1', {
      '处理': s => {
        const TYPES = ['纸箱', '周转箱', '编织袋', '其他']
        const rows = dataLines(s, 10000, 20)
        const seen = new Set(), list = []
        let totalLent = 0, totalRet = 0, totalDmg = 0, totalGood = 0, totalOut = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const type = enumField(r[0], '第 ' + row.no + ' 行类型', TYPES)
          if (seen.has(type)) fail('类型「' + type + '」重复，请合并为一行')
          seen.add(type)
          const lent = int(numField(r[1], '「' + type + '」借出数量'), '「' + type + '」借出数量', 0, 9999)
          const ret = int(numField(r[2], '「' + type + '」已归还数量'), '「' + type + '」已归还数量', 0, 9999)
          const dmg = int(numField(r[3], '「' + type + '」损坏数量'), '「' + type + '」损坏数量', 0, 9999)
          if (ret > lent) fail('「' + type + '」已归还数量不能大于借出数量')
          if (dmg > ret) fail('「' + type + '」损坏数量不能超过已归还数量（损坏数包含在已归还数中）')
          const out = lent - ret, good = ret - dmg, rate = lent === 0 ? 0 : ret / lent * 100
          totalLent += lent; totalRet += ret; totalDmg += dmg; totalGood += good; totalOut += out
          list.push({ type: type, lent: lent, ret: ret, dmg: dmg, out: out, good: good, rate: rate })
        }
        const detail = list.map(x => x.type + '：借出 ' + x.lent + '，已归还 ' + x.ret + '（完好 ' + x.good + '、损坏 ' + x.dmg + '），未还 ' + x.out + '，归还率 ' + fmt(x.rate, 2) + '%')
        const unsettled = list.filter(x => x.out > 0)
        const totalRate = totalLent === 0 ? 0 : totalRet / totalLent * 100
        return detail.join('；') + '；合计：借出 ' + totalLent + '，已归还 ' + totalRet + '（完好 ' + totalGood + '、损坏 ' + totalDmg + '），未还 ' + totalOut + '，总归还率 ' + fmt(totalRate, 2) + '%；未清类型：' + (unsettled.length ? unsettled.map(x => x.type + '（未还 ' + x.out + '）').join('、') : '无')
      }
    })

  // 32. 物品归位核对
  add('moving-unpack-putaway', 'life', '物品归位核对',
    '每行填 房间（最多 12 字）,收纳位置（最多 16 字）,物品（最多 24 字）,数量（1–99999 的整数）,是否已归位（是/否），1–200 行，同一“房间+物品”不可重复。按房间汇总应归位件数、已归位件数、未归位件数与归位率（已归位件数÷应归位件数×100%），列出每个未归位物品的目标收纳位置与数量，并输出整体归位率与归位率最低的房间（并列全列）；全部归位时提示已完成。仅核对归位状态，不检查收纳容量。',
    '主卧,衣柜上层,四件套,2,是\n主卧,衣柜下层,冬衣,5,是\n主卧,床头柜,睡衣,2,否\n厨房,灶台下柜,砂锅,1,是\n厨房,吊柜,调料瓶,6,否\n书房,书柜二层,小说,20,是\n书房,书桌抽屉,充电线,3,否', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const seen = new Set(), rooms = new Map(), unplaced = []
        let totalQty = 0, doneQty = 0, unplacedQty = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 5, '第 ' + row.no + ' 行')
          const room = nameField(r[0], '第 ' + row.no + ' 行房间', 12)
          const place = nameField(r[1], '第 ' + row.no + ' 行收纳位置', 16)
          const item = nameField(r[2], '第 ' + row.no + ' 行物品', 24)
          const qty = int(numField(r[3], '「' + item + '」数量'), '「' + item + '」数量', 1, 99999)
          const placed = yesNo(r[4], '「' + item + '」是否已归位')
          const key = room + '\u0000' + item
          if (seen.has(key)) fail('房间「' + room + '」中物品「' + item + '」重复，请合并为一行')
          seen.add(key)
          if (!rooms.has(room)) rooms.set(room, { name: room, total: 0, done: 0, idx: rooms.size })
          const rm = rooms.get(room)
          rm.total += qty
          totalQty += qty
          if (placed === '是') { rm.done += qty; doneQty += qty }
          else { unplaced.push({ room: room, place: place, item: item, qty: qty }); unplacedQty += qty }
        }
        const list = Array.from(rooms.values()).map(r => ({ name: r.name, total: r.total, done: r.done, idx: r.idx, rate: r.done / r.total * 100 }))
        const roomTxt = list.map(r => r.name + ' 已归位 ' + r.done + '/' + r.total + ' 件（' + fmt(r.rate, 2) + '%）').join('；')
        if (!unplaced.length) return '全部 ' + rows.length + ' 项 ' + totalQty + ' 件均已归位（100%），无未归位物品；按房间：' + roomTxt
        const minRate = Math.min.apply(null, list.map(r => r.rate))
        const lowest = list.filter(r => Math.abs(r.rate - minRate) < 1e-9).map(r => r.name)
        const unplacedTxt = unplaced.map(x => x.room + ' ' + x.item + ' ' + x.qty + ' 件 → ' + x.place).join('；')
        return '整体：' + totalQty + ' 件中已归位 ' + doneQty + ' 件（' + fmt(doneQty / totalQty * 100, 2) + '%）；按房间：' + roomTxt + '；归位率最低：' + lowest.join('、') + '（' + fmt(minRate, 2) + '%）；未归位 ' + unplaced.length + ' 项 ' + unplacedQty + ' 件：' + unplacedTxt
      }
    })

  /* ==================== 五、家庭资产借还与维护记录（8 项） ==================== */

  // 33. 借出归还台账
  add('moving-loan-ledger', 'life', '借出归还台账',
    '首行填 基准日期（YYYY-MM-DD，1900–2100）；随后每行填 物品（最多 24 字，不可重名）,借用人（最多 12 字）,借出日期,约定归还日期,实际归还日期（未还填 -），1–100 条，日期均为 YYYY-MM-DD，借出不得晚于约定、不得晚于基准日，实际归还须在借出日至基准日之间。状态按基准日判断：未还且基准日不晚于约定日为“借出中”，未还且基准日超过约定日为“未还已逾期”，已还且实际晚于约定为“逾期归还”，否则“按期归还”。输出每条状态与逾期天数（未逾期记 0）、按借用人统计（借入条数、当前持有、逾期记录）、未还物品清单与总统计；不自动催还或计费。',
    '2026-07-01\n投影仪,表弟,2026-06-10,2026-06-25,-\n露营帐篷,小周,2026-06-15,2026-06-30,2026-06-29\n电动螺丝刀,邻居老李,2026-05-20,2026-06-05,2026-06-08\n儿童绘本,表妹,2026-06-28,2026-07-05,-\n蒸锅,小周,2026-06-01,2026-07-10,2026-06-20', {
      '处理': s => {
        const rows = dataLines(s, 30000, 101)
        const base = parseDate(fieldsOf(rows[0].text, 1, '首行')[0], '基准日期')
        if (rows.length < 2) fail('首行之后至少填写一行 物品,借用人,借出日期,约定归还日期,实际归还日期')
        const seen = new Set(), loans = [], borrowers = new Map()
        let heldCount = 0, overdueHeld = 0, returnedOnTime = 0, returnedLate = 0
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 5, '第 ' + rows[i].no + ' 行')
          const item = nameField(r[0], '第 ' + rows[i].no + ' 行物品', 24)
          if (seen.has(item)) fail('物品「' + item + '」重复，请合并为一条记录')
          seen.add(item)
          const borrower = nameField(r[1], '「' + item + '」借用人', 12)
          const lend = parseDate(r[2], '「' + item + '」借出日期')
          const due = parseDate(r[3], '「' + item + '」约定归还日期')
          if (due.day < lend.day) fail('「' + item + '」约定归还日期不能早于借出日期')
          if (lend.day > base.day) fail('「' + item + '」借出日期不能晚于基准日期')
          let actual = null
          if (r[4] !== '-') {
            actual = parseDate(r[4], '「' + item + '」实际归还日期')
            if (actual.day < lend.day) fail('「' + item + '」实际归还日期不能早于借出日期')
            if (actual.day > base.day) fail('「' + item + '」实际归还日期不能晚于基准日期')
          }
          let status, overdue = 0, held = false
          if (!actual) {
            held = true
            if (base.day > due.day) { status = '未还已逾期'; overdue = base.day - due.day; overdueHeld++ }
            else status = '借出中'
          } else {
            if (actual.day > due.day) { status = '逾期归还'; overdue = actual.day - due.day; returnedLate++ }
            else { status = '按期归还'; returnedOnTime++ }
          }
          if (held) heldCount++
          if (!borrowers.has(borrower)) borrowers.set(borrower, { name: borrower, count: 0, held: 0, overdue: 0 })
          const b = borrowers.get(borrower)
          b.count++
          if (held) b.held++
          if (status === '未还已逾期' || status === '逾期归还') b.overdue++
          loans.push({ item: item, borrower: borrower, lend: lend, due: due, actual: actual, status: status, overdue: overdue })
        }
        const detail = loans.map(l => l.item + '（' + l.borrower + '）：' + l.status + '，' + (l.overdue > 0 ? '逾期 ' + l.overdue + ' 天' : '未逾期') + '（借出 ' + l.lend.text + '，约定 ' + l.due.text + '，实际 ' + (l.actual ? l.actual.text : '未还') + '）')
        const borrowerTxt = Array.from(borrowers.values()).map(b => b.name + '：借入 ' + b.count + ' 条，当前持有 ' + b.held + ' 件，逾期记录 ' + b.overdue + ' 条')
        const heldList = loans.filter(l => !l.actual).map(l => l.item + '（' + l.borrower + '，' + (l.overdue > 0 ? '逾期 ' + l.overdue + ' 天' : l.status) + '）')
        return '基准日 ' + base.text + '：共 ' + loans.length + ' 条记录，未还 ' + heldCount + ' 条（其中未还已逾期 ' + overdueHeld + ' 条），已还 ' + (returnedOnTime + returnedLate) + ' 条（逾期归还 ' + returnedLate + ' 条、按期归还 ' + returnedOnTime + ' 条）；明细：' + detail.join('；') + '；按借用人：' + borrowerTxt.join('；') + '；未还物品：' + (heldList.length ? heldList.join('、') : '无')
      }
    })

  // 34. 借用排期冲突
  add('moving-loan-overlap', 'life', '借用排期冲突',
    '每行填 物品（最多 24 字）,借用人（最多 12 字）,开始日期,结束日期（YYYY-MM-DD，1900–2100，结束不得早于开始），1–100 条。同一物品的借用区间按闭区间 [开始, 结束] 比较，只要有共同日期即为一对冲突，同一借用人或仅端点同日也计入；逐对输出两条记录与重叠起止日期、重叠天数，并统计每件物品的借用次数与冲突对数；无冲突时明确提示。仅按日期区间比较，不区分具体时段。',
    '投影仪,表弟,2026-06-10,2026-06-15\n投影仪,小周,2026-06-15,2026-06-18\n投影仪,邻居老李,2026-06-20,2026-06-22\n露营帐篷,小周,2026-06-28,2026-06-30\n露营帐篷,表妹,2026-06-29,2026-07-02', {
      '处理': s => {
        const rows = dataLines(s, 20000, 100)
        const items = new Map(), records = []
        rows.forEach((row, idx) => {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const item = nameField(r[0], '第 ' + row.no + ' 行物品', 24)
          const borrower = nameField(r[1], '第 ' + row.no + ' 行借用人', 12)
          const start = parseDate(r[2], '第 ' + row.no + ' 行开始日期')
          const end = parseDate(r[3], '第 ' + row.no + ' 行结束日期')
          if (end.day < start.day) fail('第 ' + row.no + ' 行「' + item + '」结束日期不能早于开始日期')
          if (!items.has(item)) items.set(item, { name: item, count: 0, conflicts: 0 })
          items.get(item).count++
          records.push({ item: item, borrower: borrower, start: start, end: end, idx: idx })
        })
        const conflicts = []
        for (let i = 0; i < records.length; i++) {
          for (let j = i + 1; j < records.length; j++) {
            const a = records[i], b = records[j]
            if (a.item !== b.item) continue
            if (a.start.day <= b.end.day && b.start.day <= a.end.day) {
              const os = Math.max(a.start.day, b.start.day), oe = Math.min(a.end.day, b.end.day)
              conflicts.push({ a: a, b: b, os: os, oe: oe, days: oe - os + 1 })
              items.get(a.item).conflicts++
            }
          }
        }
        const statTxt = Array.from(items.values()).map(x => x.name + ' ' + x.count + ' 次借用、' + x.conflicts + ' 对冲突').join('；')
        if (!conflicts.length) return '未发现借用日期冲突（共 ' + records.length + ' 条记录、' + items.size + ' 件物品，按闭区间比较）；物品统计：' + statTxt
        const detail = conflicts.map((c, i) => (i + 1) + '）' + c.a.item + '：' + c.a.borrower + ' ' + c.a.start.text + '～' + c.a.end.text + ' 与 ' + c.b.borrower + ' ' + c.b.start.text + '～' + c.b.end.text + '，重叠 ' + dateFromDay(c.os).text + ' 至 ' + dateFromDay(c.oe).text + '（' + c.days + ' 天）' + (c.a.borrower === c.b.borrower ? '，同一借用人' : ''))
        return '发现 ' + conflicts.length + ' 对借用冲突：' + detail.join('；') + '；物品统计：' + statTxt
      }
    })

  // 35. 归还验收核对
  add('moving-loan-return-check', 'life', '归还验收核对',
    '每行填 物品（最多 24 字，不可重名）,借出数量,完好归还数量,损坏归还数量（均为 0–9999 的整数），1–50 行。完好归还+损坏归还不能超过借出数量；未还 = 借出−完好−损坏；归还率 =（完好+损坏）÷借出×100%；完好率 = 完好÷借出×100%；借出为 0 时归还数必须为 0 且两项比率记 0%。逐项输出未还、损坏、归还率、完好率与结论（全部完好/有损坏/未还清/有损坏且未还清/无借出），并给出总计、结论项数、有损坏与未结清物品清单。',
    '投影仪,1,1,0\n露营帐篷,1,1,0\n电动螺丝刀,1,0,1\n儿童绘本,12,9,1\n蒸锅,1,1,0', {
      '处理': s => {
        const STATUSES = ['全部完好', '有损坏', '未还清', '有损坏且未还清', '无借出']
        const rows = dataLines(s, 10000, 50)
        const seen = new Set(), list = [], statusCount = {}
        STATUSES.forEach(st => { statusCount[st] = 0 })
        let tLent = 0, tGood = 0, tDmg = 0, tOut = 0, tRet = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const item = nameField(r[0], '第 ' + row.no + ' 行物品', 24)
          if (seen.has(item)) fail('物品「' + item + '」重复，请合并为一行')
          seen.add(item)
          const lent = int(numField(r[1], '「' + item + '」借出数量'), '「' + item + '」借出数量', 0, 9999)
          const good = int(numField(r[2], '「' + item + '」完好归还数量'), '「' + item + '」完好归还数量', 0, 9999)
          const dmg = int(numField(r[3], '「' + item + '」损坏归还数量'), '「' + item + '」损坏归还数量', 0, 9999)
          if (good + dmg > lent) fail('「' + item + '」完好归还与损坏归还之和不能大于借出数量')
          const out = lent - good - dmg, ret = good + dmg
          const rate = lent === 0 ? 0 : ret / lent * 100
          const goodRate = lent === 0 ? 0 : good / lent * 100
          let status
          if (lent === 0) status = '无借出'
          else if (dmg > 0) status = out > 0 ? '有损坏且未还清' : '有损坏'
          else status = out > 0 ? '未还清' : '全部完好'
          statusCount[status]++
          tLent += lent; tGood += good; tDmg += dmg; tOut += out; tRet += ret
          list.push({ item: item, lent: lent, good: good, dmg: dmg, out: out, rate: rate, goodRate: goodRate, status: status })
        }
        const detail = list.map(x => x.item + '：借出 ' + x.lent + '，完好归还 ' + x.good + '，损坏归还 ' + x.dmg + '，未还 ' + x.out + '，归还率 ' + fmt(x.rate, 2) + '%，完好率 ' + fmt(x.goodRate, 2) + '%，结论 ' + x.status)
        const totalRate = tLent === 0 ? 0 : tRet / tLent * 100
        const totalGoodRate = tLent === 0 ? 0 : tGood / tLent * 100
        const damagedList = list.filter(x => x.dmg > 0).map(x => x.item)
        const openList = list.filter(x => x.out > 0).map(x => x.item + '（未还 ' + x.out + '）')
        return detail.join('；') + '；合计：借出 ' + tLent + ' 件，完好归还 ' + tGood + ' 件，损坏归还 ' + tDmg + ' 件，未还 ' + tOut + ' 件，归还率 ' + fmt(totalRate, 2) + '%，完好率 ' + fmt(totalGoodRate, 2) + '%；结论统计：' + STATUSES.map(st => st + ' ' + statusCount[st] + ' 项').join('、') + '；有损坏物品：' + (damagedList.length ? damagedList.join('、') : '无') + '；未结清物品：' + (openList.length ? openList.join('、') : '无')
      }
    })

  // 36. 保养到期清单
  add('moving-maint-due', 'life', '保养到期清单',
    '首行填 基准日期（YYYY-MM-DD，1900–2100）；随后每行填 资产（最多 24 字，不可重名）,上次保养日期,保养周期天数（1–3650 的整数），1–100 行。到期日 = 上次保养日期 + 周期天数；剩余天数 = 到期日−基准日，负数为已逾期天数。状态：已逾期（<0）、30 天内到期（0–30）、正常（>30）。按剩余天数升序输出每项上次保养、到期日、剩余/逾期天数与状态，并统计三类数量。仅按固定周期计算，不含使用强度或部件状态判断。',
    '2026-07-01\n空调滤网,2026-01-10,180\n净水器滤芯,2025-11-20,180\n洗衣机槽,2026-04-15,90\n冰箱密封条,2026-05-01,365\n新风滤网,2025-12-25,180', {
      '处理': s => {
        const rows = dataLines(s, 30000, 101)
        const base = parseDate(fieldsOf(rows[0].text, 1, '首行')[0], '基准日期')
        if (rows.length < 2) fail('首行之后至少填写一行 资产,上次保养日期,保养周期天数')
        const seen = new Set(), list = []
        let overdue = 0, soon = 0, normal = 0
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const asset = nameField(r[0], '第 ' + rows[i].no + ' 行资产', 24)
          if (seen.has(asset)) fail('资产「' + asset + '」重复，请合并为一行')
          seen.add(asset)
          const last = parseDate(r[1], '「' + asset + '」上次保养日期')
          const cycle = int(numField(r[2], '「' + asset + '」保养周期天数'), '「' + asset + '」保养周期天数', 1, 3650)
          const due = dateFromDay(last.day + cycle)
          const rem = due.day - base.day
          let status
          if (rem < 0) { status = '已逾期'; overdue++ }
          else if (rem <= 30) { status = '30 天内到期'; soon++ }
          else { status = '正常'; normal++ }
          const remTxt = rem < 0 ? '已逾期 ' + (-rem) + ' 天' : rem === 0 ? '今天到期（剩余 0 天）' : '剩余 ' + rem + ' 天'
          list.push({ asset: asset, last: last, cycle: cycle, due: due, rem: rem, remTxt: remTxt, status: status, idx: i })
        }
        list.sort((a, b) => a.rem - b.rem || a.idx - b.idx)
        const detail = list.map(x => x.asset + '：上次 ' + x.last.text + '，周期 ' + x.cycle + ' 天，到期 ' + x.due.text + '，' + x.remTxt + '，状态：' + x.status)
        return '基准日 ' + base.text + '：' + detail.join('；') + '；汇总：已逾期 ' + overdue + ' 项、30 天内到期 ' + soon + ' 项、正常 ' + normal + ' 项，共 ' + list.length + ' 项'
      }
    })

  // 37. 保修到期核对
  add('moving-warranty-expiry', 'life', '保修到期核对',
    '首行填 基准日期（YYYY-MM-DD，1900–2100）；随后每行填 资产（最多 24 字，不可重名）,购买日期（不得晚于基准日）,保修月数（1–600 的整数），1–100 行。到期日按自然月顺延，目标月无对应日取月末（如 2024-01-31 加 1 个月为 2024-02-29）；剩余天数 = 到期日−基准日，到期日当天仍记剩余 0 天，次日起为已过保。状态：保修中（>30 天）、30 天内到期（0–30 天）、已过保（<0 天）。按到期日升序输出并统计；仅按所填购买日期与月数计算，不含延保、发票或条款判断。',
    '2026-07-01\n冰箱,2023-07-15,36\n洗衣机,2024-08-01,24\n电视,2025-01-31,18\n扫地机器人,2025-03-10,12\n空气炸锅,2026-01-31,5', {
      '处理': s => {
        const rows = dataLines(s, 30000, 101)
        const base = parseDate(fieldsOf(rows[0].text, 1, '首行')[0], '基准日期')
        if (rows.length < 2) fail('首行之后至少填写一行 资产,购买日期,保修月数')
        const seen = new Set(), list = []
        let expired = 0, soon = 0, active = 0
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const asset = nameField(r[0], '第 ' + rows[i].no + ' 行资产', 24)
          if (seen.has(asset)) fail('资产「' + asset + '」重复，请合并为一行')
          seen.add(asset)
          const buy = parseDate(r[1], '「' + asset + '」购买日期')
          if (buy.day > base.day) fail('「' + asset + '」购买日期不能晚于基准日期')
          const months = int(numField(r[2], '「' + asset + '」保修月数'), '「' + asset + '」保修月数', 1, 600)
          const expiry = addMonths(buy, months)
          const rem = expiry.day - base.day
          let status
          if (rem < 0) { status = '已过保'; expired++ }
          else if (rem <= 30) { status = '30 天内到期'; soon++ }
          else { status = '保修中'; active++ }
          const remTxt = rem < 0 ? '已过保 ' + (-rem) + ' 天' : rem === 0 ? '今天到期（剩余 0 天）' : '剩余 ' + rem + ' 天'
          list.push({ asset: asset, buy: buy, months: months, expiry: expiry, rem: rem, remTxt: remTxt, status: status, idx: i })
        }
        list.sort((a, b) => a.expiry.day - b.expiry.day || a.idx - b.idx)
        const detail = list.map(x => x.asset + '：购买 ' + x.buy.text + '，保修 ' + x.months + ' 个月，到期 ' + x.expiry.text + '，' + x.remTxt + '，状态：' + x.status)
        return '基准日 ' + base.text + '：' + detail.join('；') + '；汇总：已过保 ' + expired + ' 项、30 天内到期 ' + soon + ' 项、保修中 ' + active + ' 项，共 ' + list.length + ' 项'
      }
    })

  // 38. 维修费用汇总
  add('moving-maint-cost-summary', 'life', '维修费用汇总',
    '每行填 资产（最多 24 字）,维修日期（YYYY-MM-DD，1900–2100）,维修类别（1–8 字）,费用（元，0–1000000，最多两位小数），1–200 行。按资产汇总维修次数、费用合计、平均每次费用（四舍五入到分）与最近一次维修日期；按类别汇总费用与占比（总费用为 0 时占比记 0%）。输出总次数、总费用、费用最高资产（并列全列）与金额最高单次维修（并列取最早出现的一条）；仅汇总台账，不评价维修方案或价格。',
    '冰箱,2026-01-12,家电,280\n冰箱,2026-05-03,家电,150\n洗衣机,2026-02-20,家电,420\n厨房水龙头,2026-03-08,水电,80\n厨房水龙头,2026-06-18,水电,120\n餐椅,2026-04-02,家具,60', {
      '处理': s => {
        const rows = dataLines(s, 40000, 200)
        const assets = new Map(), cats = new Map(), records = []
        let grand = 0
        for (const row of rows) {
          const r = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const asset = nameField(r[0], '第 ' + row.no + ' 行资产', 24)
          const date = parseDate(r[1], '「' + asset + '」维修日期')
          const cat = nameField(r[2], '第 ' + row.no + ' 行维修类别', 8)
          const fee = yuanField(r[3], '「' + asset + '」维修费用', 1000000)
          grand += fee
          if (!assets.has(asset)) assets.set(asset, { name: asset, count: 0, cents: 0, latest: date, idx: assets.size })
          const a = assets.get(asset)
          a.count++
          a.cents += fee
          if (date.day > a.latest.day) a.latest = date
          if (!cats.has(cat)) cats.set(cat, { name: cat, cents: 0, idx: cats.size })
          cats.get(cat).cents += fee
          records.push({ asset: asset, date: date, cat: cat, fee: fee, idx: records.length })
        }
        const aList = Array.from(assets.values())
        let maxAsset = 0
        aList.forEach(a => { if (a.cents > maxAsset) maxAsset = a.cents })
        const topNames = aList.filter(a => a.cents === maxAsset).map(a => a.name)
        const assetTxt = aList.map(a => a.name + ' ' + a.count + ' 次/' + money(a.cents) + ' 元（平均 ' + money(Math.round(a.cents / a.count)) + ' 元/次，最近 ' + a.latest.text + '）').join('；')
        const catTxt = Array.from(cats.values()).map(c => c.name + ' ' + money(c.cents) + ' 元（' + (grand > 0 ? fmt(c.cents / grand * 100, 2) : '0') + '%）').join('、')
        let best = records[0]
        for (const rec of records) if (rec.fee > best.fee) best = rec
        const topTxt = topNames.length > 1 ? topNames.join('、') + '（各 ' + money(maxAsset) + ' 元）' : topNames[0] + '（' + money(maxAsset) + ' 元）'
        return '共 ' + records.length + ' 次维修，总费用 ' + money(grand) + ' 元；按资产：' + assetTxt + '；按类别：' + catTxt + '；费用最高资产：' + topTxt + '；金额最高单次：' + best.asset + ' ' + best.date.text + '（' + best.cat + '）' + money(best.fee) + ' 元'
      }
    })

  // 39. 维修间隔统计
  add('moving-maint-interval', 'life', '维修间隔统计',
    '每行填 资产（最多 24 字）,维修日期（YYYY-MM-DD，1900–2100），1–200 行，同一资产可有多条记录。同一资产按维修日期升序排列（同日多条按输入顺序并形成 0 天间隔），计算相邻间隔、平均间隔（保留 1 位小数）、最长与最短间隔及最早/最近维修日；仅 1 条记录的资产输出“样本不足，无法计算间隔”。输出每个资产的统计及全部资产中平均间隔最长者（并列全列，仅比较有间隔的资产）；不预测下次维修时间。',
    '冰箱,2025-01-10\n冰箱,2025-08-15\n冰箱,2026-02-01\n洗衣机,2025-03-05\n洗衣机,2026-03-05\n空气炸锅,2026-05-01', {
      '处理': s => {
        const rows = dataLines(s, 30000, 200)
        const assets = new Map()
        rows.forEach((row, idx) => {
          const r = fieldsOf(row.text, 2, '第 ' + row.no + ' 行')
          const asset = nameField(r[0], '第 ' + row.no + ' 行资产', 24)
          const date = parseDate(r[1], '「' + asset + '」维修日期')
          if (!assets.has(asset)) assets.set(asset, { name: asset, dates: [], idx: assets.size })
          assets.get(asset).dates.push({ date: date, idx: idx })
        })
        const detail = [], eligible = []
        for (const a of assets.values()) {
          a.dates.sort((x, y) => x.date.day - y.date.day || x.idx - y.idx)
          const n = a.dates.length
          if (n < 2) {
            detail.push(a.name + '：1 次（' + a.dates[0].date.text + '），样本不足，无法计算间隔')
            continue
          }
          const intervals = []
          let sum = 0
          for (let i = 1; i < n; i++) {
            const d = a.dates[i].date.day - a.dates[i - 1].date.day
            intervals.push(d)
            sum += d
          }
          const avg = sum / intervals.length
          const max = Math.max.apply(null, intervals), min = Math.min.apply(null, intervals)
          const rec = { name: a.name, avg: avg, count: intervals.length }
          eligible.push(rec)
          detail.push(a.name + '：' + n + ' 次，间隔 ' + intervals.join('、') + ' 天（平均 ' + fixed(avg, 1) + ' 天，最长 ' + max + ' 天，最短 ' + min + ' 天），' + a.dates[0].date.text + ' 至 ' + a.dates[n - 1].date.text)
        }
        if (!eligible.length) return detail.join('；') + '；所有资产均只有 1 次维修记录，无法比较平均间隔'
        let maxAvg = -1
        eligible.forEach(x => { if (x.avg > maxAvg) maxAvg = x.avg })
        const tops = eligible.filter(x => Math.abs(x.avg - maxAvg) < 1e-9)
        return detail.join('；') + '；平均间隔最长：' + tops.map(x => x.name + '（' + fixed(x.avg, 1) + ' 天，' + x.count + ' 条间隔）').join('、')
      }
    })

  // 40. 年度保养排期
  add('moving-maint-calendar', 'life', '年度保养排期',
    '首行填 基准日期（YYYY-MM-DD，1900–2100）；随后每行填 资产（最多 24 字，不可重名）,首次保养日期（YYYY-MM-DD，1900–2100）,周期月数（1–24 的整数），1–50 行。从首次保养日期起按自然月直接顺延（目标月无对应日取月末，不按顺延后的日期再滚动），列出基准日至基准日后 12 个月当日（含两端）内的全部保养日期、相对基准日天数及每项次数，按日期升序、同日按资产首次出现顺序排列；12 个月内无任何日期时返回提示文字而非报错。仅按固定月周期生成，不跳过节假日。',
    '2026-07-01\n空调滤网,2026-01-10,6\n净水器滤芯,2026-05-20,12\n洗衣机槽,2026-04-15,3\n冰箱密封条,2027-05-01,12', {
      '处理': s => {
        const rows = dataLines(s, 30000, 51)
        const base = parseDate(fieldsOf(rows[0].text, 1, '首行')[0], '基准日期')
        if (rows.length < 2) fail('首行之后至少填写一行 资产,首次保养日期,周期月数')
        const end = addMonths(base, 12)
        const seen = new Set(), assets = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const asset = nameField(r[0], '第 ' + rows[i].no + ' 行资产', 24)
          if (seen.has(asset)) fail('资产「' + asset + '」重复，请合并为一行')
          seen.add(asset)
          const first = parseDate(r[1], '「' + asset + '」首次保养日期')
          const cycle = int(numField(r[2], '「' + asset + '」周期月数'), '「' + asset + '」周期月数', 1, 24)
          assets.push({ name: asset, first: first, cycle: cycle, idx: assets.length })
        }
        const occ = [], counts = {}
        for (const a of assets) {
          counts[a.name] = 0
          const diff = (base.y - a.first.y) * 12 + (base.m - a.first.m)
          let k = Math.max(0, Math.floor(diff / a.cycle) - 2)
          for (;;) {
            const d = addMonths(a.first, k * a.cycle)
            if (d.day > end.day) break
            if (d.day >= base.day) {
              occ.push({ asset: a.name, date: d, days: d.day - base.day, idx: a.idx, k: k })
              counts[a.name]++
            }
            k++
            if (k > 30000) fail('「' + a.name + '」保养排期次数异常，请检查首次保养日期与周期')
          }
        }
        if (!occ.length) return '基准日 ' + base.text + ' 起 12 个月内（至 ' + end.text + '）没有需要保养的资产（共检查 ' + assets.length + ' 项）。'
        occ.sort((x, y) => x.date.day - y.date.day || x.idx - y.idx)
        const detail = occ.map(o => o.date.text + '（' + (o.days === 0 ? '基准日当天' : '基准日后 ' + o.days + ' 天') + '）' + o.asset)
        return '基准日 ' + base.text + ' 至 ' + end.text + '（12 个月）共 ' + occ.length + ' 次保养：' + detail.join('；') + '；按资产：' + assets.map(a => a.name + ' ' + counts[a.name] + ' 次').join('、')
      }
    })

  /* ==================== Node 自测：全部示例、关键结果与边界 ==================== */
  if (isMain) {
    const byId = new Map(TESTS.map(t => [t.id, t]))
    const sample = id => byId.get(id).sample
    const rows = (n, fn) => {
      const a = []
      for (let i = 0; i < n; i++) a.push(fn(i))
      return a.join('\n')
    }
    let passed = 0, failed = 0
    const brief = s => {
      const t = String(s).replace(/\n/g, '\\n')
      return t.length > 180 ? t.slice(0, 180) + '…' : t
    }
    const record = (cond, msg) => {
      if (cond) passed++
      else { failed++; console.log('FAIL ' + msg) }
    }
    const run = (id, input) => {
      const t = byId.get(id)
      if (!t) fail('自测引用了未注册工具 ' + id)
      return t.actions['处理'](input)
    }
    const ok = (id, input, parts, exact) => {
      try {
        const out = run(id, input)
        if (typeof out !== 'string' || !out.trim()) throw Error('返回为空或不是字符串')
        if (/NaN|Infinity|undefined/.test(out)) throw Error('返回含 NaN/Infinity/undefined：' + brief(out))
        if (exact === true) {
          if (out !== parts) throw Error('输出不符，实际：' + brief(out))
        } else if (parts != null) {
          for (const part of [].concat(parts)) if (out.indexOf(part) < 0) throw Error('缺少「' + brief(part) + '」，实际：' + brief(out))
        }
        passed++
        return out
      } catch (e) {
        failed++
        console.log('FAIL ' + id + ' ' + brief(JSON.stringify(input)) + '：' + brief(e.message))
      }
    }
    const bad = (id, input, re) => {
      try {
        const out = run(id, input)
        failed++
        console.log('FAIL ' + id + ' ' + brief(JSON.stringify(input)) + ' 应报错，却返回：' + brief(out))
      } catch (e) {
        const msg = String(e && e.message || '')
        if (!/[\u4e00-\u9fff]/.test(msg)) { failed++; console.log('FAIL ' + id + ' 错误信息不含中文：' + msg) }
        else if (re && !re.test(msg)) { failed++; console.log('FAIL ' + id + ' 错误信息未匹配 ' + re + '：' + msg) }
        else passed++
      }
    }

    // 元数据、唯一性、示例基本合法性（40 项 × cat=life × id=moving-* × 动作“处理”）
    record(TESTS.length === 40, '工具数量应为 40，实际 ' + TESTS.length)
    record(new Set(TESTS.map(t => t.id)).size === TESTS.length, '工具 id 存在重复')
    record(new Set(TESTS.map(t => t.name)).size === TESTS.length, '工具中文名存在重复')
    for (const t of TESTS) {
      try {
        if (!/^moving-[a-z0-9-]+$/.test(t.id)) throw Error('id 格式错误')
        if (t.cat !== 'life') throw Error('分类不是 life')
        if (!t.name || !t.desc || t.desc.length < 60) throw Error('缺少名称或说明过短')
        if (!/最多|至少|1–|0–|1900/.test(t.desc)) throw Error('说明未写明范围或限制')
        if (typeof t.sample !== 'string' || !t.sample.trim()) throw Error('示例不是非空字符串')
        const keys = Object.keys(t.actions || {})
        if (keys.length !== 1 || keys[0] !== '处理' || typeof t.actions['处理'] !== 'function') throw Error('动作表必须且只能有“处理”函数')
        const out = t.actions['处理'](t.sample)
        if (typeof out !== 'string' || !out.trim() || /NaN|Infinity|undefined/.test(out)) throw Error('示例输出为空或含非法标记')
        passed++
      } catch (e) {
        failed++
        console.log('FAIL 元数据/示例 ' + t.id + '：' + e.message)
      }
    }

    /* ==================== 一、搬家规划与结算 ==================== */

    ok('moving-day-countdown', sample('moving-day-countdown'), [
      '距搬家日 12 天（2026-05-20 → 2026-06-01）',
      '预约电梯（2026-05-22，基准日后 2 天，搬家前 10 天（D-10），待办）',
      '打包厨房（2026-05-30，基准日后 10 天，搬家前 2 天（D-2），完成）',
      '旧居交接（2026-06-02，基准日后 13 天，搬家后 1 天（D+1），待办）',
      '已完成 1 项，待办 2 项，其中相对基准日已逾期 0 项'
    ])
    ok('moving-day-countdown', '2026-05-20,2026-06-01\n甲,2026-05-19,待办\n乙,2026-05-20,完成\n丙,2026-06-01,待办', [
      '甲（2026-05-19，基准日前 1 天，搬家前 13 天（D-13），待办）',
      '乙（2026-05-20，基准日当天，搬家前 12 天（D-12），完成）',
      '丙（2026-06-01，基准日后 12 天，搬家日（D日），待办）',
      '已完成 1 项，待办 2 项，其中相对基准日已逾期 1 项'
    ])
    ok('moving-day-countdown', '2026-06-01,2026-06-01\n当天,2026-06-01,完成', ['距搬家日 0 天', '搬家日（D日）', '已逾期 0 项'])
    bad('moving-day-countdown', '2026-06-02,2026-06-01\n甲,2026-06-01,待办', /不能早于基准日期/)
    bad('moving-day-countdown', '2026-05-20,2026-06-01\n甲,2026-02-30,待办', /真实存在/)
    bad('moving-day-countdown', '2026-05-20,2026-06-01\n甲,2026-05-21,待办\n甲,2026-05-22,完成', /重复/)
    bad('moving-day-countdown', '2026-05-20,2026-06-01\n甲,2026-05-21,进行中', /待办、完成/)
    bad('moving-day-countdown', '2026-05-20,2026-06-01', /至少填写一行/)
    bad('moving-day-countdown', '2026-05-20,2026-06-01\n' + rows(51, i => '任务' + i + ',2026-05-25,待办'), /行数过多/)

    ok('moving-task-schedule', sample('moving-task-schedule'), [
      '08:00 起排程，总工期 240 分钟（08:00–12:00）',
      '退租验房：08:00–09:00',
      '旧居清洁：09:00–10:00',
      '搬家公司装车：09:00–10:30',
      '新居卸货：10:30–11:30',
      '拆包床品：11:30–12:00',
      '关键路径：退租验房 → 搬家公司装车 → 新居卸货 → 拆包床品'
    ])
    ok('moving-task-schedule', '09:00\nA,30,-\nB,45,-', ['09:00 起排程，总工期 45 分钟（09:00–09:45）', 'A：09:00–09:30', 'B：09:00–09:45', '关键路径：B'])
    ok('moving-task-schedule', '23:00\nA,60,-', ['总工期 60 分钟（23:00–24:00）', 'A：23:00–24:00'])
    ok('moving-task-schedule', '08:00\nA,60,-\nB,30,A\nC,20,A', ['B：09:00–09:30', 'C：09:00–09:20', '关键路径：A → B'])
    bad('moving-task-schedule', '08:00\nA,30,B\nB,30,A', /循环依赖或受其阻塞.*无法排程：A、B/)
    bad('moving-task-schedule', '08:00\nA,30,X', /前置任务「X」不存在/)
    bad('moving-task-schedule', '08:00\nA,30,A', /不能把自己设为前置/)
    bad('moving-task-schedule', '08:00\nA,30,-\nA,20,-', /重复/)
    bad('moving-task-schedule', '08:00\nA,30,B+', /前置任务格式有误/)
    bad('moving-task-schedule', '23:30\nA,60,-', /超过当日 24:00/)
    bad('moving-task-schedule', '24:00\nA,30,-', /HH:MM/)
    bad('moving-task-schedule', '08:00\nA,0,-', /1 到 600/)
    bad('moving-task-schedule', '08:00\nA,30.5,-', /整数/)

    ok('moving-cost-settle', sample('moving-cost-settle'), [
      '费用总额 300.00 元，垫付合计 300.00 元',
      '爸爸：权重 2，应分摊 150.00 元，已垫付 200.00 元，应收 50.00 元',
      '妈妈：权重 1，应分摊 75.00 元，已垫付 60.00 元，应付 15.00 元',
      '小姨：权重 1，应分摊 75.00 元，已垫付 40.00 元，应付 35.00 元',
      '转账清单（2 笔）：小姨 → 爸爸 35.00 元；妈妈 → 爸爸 15.00 元',
      '垫付合计与费用总额一致，全部结清'
    ])
    ok('moving-cost-settle', '0.05\n甲,1,0.05\n乙,1,0\n丙,1,0', [
      '甲：权重 1，应分摊 0.02 元', '乙：权重 1，应分摊 0.02 元', '丙：权重 1，应分摊 0.01 元',
      '转账清单（2 笔）：乙 → 甲 0.02 元；丙 → 甲 0.01 元'
    ])
    ok('moving-cost-settle', '100\n甲,0.333,50\n乙,0.667,50', ['甲：权重 0.333，应分摊 33.30 元，已垫付 50.00 元，应收 16.70 元', '乙：权重 0.667，应分摊 66.70 元，已垫付 50.00 元，应付 16.70 元', '转账清单（1 笔）：乙 → 甲 16.70 元'])
    ok('moving-cost-settle', '100\n甲,1,120\n乙,1,0', ['转账清单（1 笔）：乙 → 甲 50.00 元', '垫付合计比费用总额多 20.00 元，转账后仍有 20.00 元应收未配对（由垫付人多承担）'])
    ok('moving-cost-settle', '100\n甲,1,80\n乙,1,0', ['转账清单（1 笔）：乙 → 甲 30.00 元', '垫付合计比费用总额少 20.00 元，转账后仍有 20.00 元应付未配对（无对应垫付人）'])
    ok('moving-cost-settle', '0\n甲,1,0\n乙,1,0', ['应分摊 0.00 元', '转账清单：无需转账', '垫付合计与费用总额一致，全部结清'])
    bad('moving-cost-settle', '100\n甲,0,0', /必须大于 0/)
    bad('moving-cost-settle', '100\n甲,1.2345,0', /最多三位小数/)
    bad('moving-cost-settle', '100\n甲,1,-1', /不能为负数/)
    bad('moving-cost-settle', '100.123\n甲,1,100', /最多保留两位小数/)
    bad('moving-cost-settle', '100\n甲,1,100\n甲,2,0', /重复/)
    bad('moving-cost-settle', '100', /至少填写一行/)
    bad('moving-cost-settle', '100\n' + rows(21, i => '成员' + i + ',1,0'), /行数过多/)

    ok('moving-budget-compare', sample('moving-budget-compare'), [
      '搬家车费：预算 1800.00 元，实际 2000.00 元，超支 200.00 元（执行率 111.11%）',
      '超支 2 项：搬家车费（超 200.00 元）、打包耗材（超 120.00 元）',
      '结余 2 项：新居保洁（余 50.00 元）、旧物处置（余 20.00 元）',
      '合计：预算 2800.00 元，实际 3050.00 元，超支 250.00 元，总执行率 108.93%'
    ])
    ok('moving-budget-compare', '零预算,0,50\n零对零,0,0', ['零预算：预算 0.00 元，实际 50.00 元，超支 50.00 元（执行率 —）', '零对零：预算 0.00 元，实际 0.00 元，持平（执行率 —）', '超支 1 项：零预算（超 50.00 元）', '合计：预算 0.00 元，实际 50.00 元，超支 50.00 元，总执行率 —'])
    ok('moving-budget-compare', '车费,100,100', ['车费：预算 100.00 元，实际 100.00 元，持平（执行率 100%）', '超支 0 项；结余 0 项', '合计：预算 100.00 元，实际 100.00 元，持平，总执行率 100%'])
    bad('moving-budget-compare', '车费,100,90\n车费,20,20', /重复/)
    bad('moving-budget-compare', '车费,-1,10', /不能为负数/)
    bad('moving-budget-compare', '车费,10.123,10', /最多保留两位小数/)
    bad('moving-budget-compare', rows(51, i => '类' + i + ',1,1'), /行数过多/)
    bad('moving-budget-compare', '', /输入为空/)

    ok('moving-utility-bill', sample('moving-utility-bill'), [
      '电：上期 1200 → 本期 1350，用量 150，单价 0.6 元/单位，费用 90.00 元，2 人分摊，人均 45.00 元/人',
      '水：上期 300 → 本期 318，用量 18，单价 3.5 元/单位，费用 63.00 元，2 人分摊，人均 31.50 元/人',
      '燃气：上期 80 → 本期 92，用量 12，单价 2.8 元/单位，费用 33.60 元，2 人分摊，人均 16.80 元/人',
      '费用合计 186.60 元；人均显示值合计 93.30 元'
    ])
    ok('moving-utility-bill', '电,0.1,0.3,1,1', ['用量 0.2', '费用 0.20 元，1 人分摊，人均 0.20 元/人', '费用合计 0.20 元'])
    ok('moving-utility-bill', '水,100,100,3,3', ['用量 0', '费用 0.00 元，3 人分摊，人均 0.00 元/人'])
    ok('moving-utility-bill', '气,0,1,0.01,2', ['费用 0.01 元，2 人分摊，人均 0.01 元/人', '人均显示值合计 0.01 元'])
    bad('moving-utility-bill', '电,100,90,1,2', /本期读数不能小于上期读数/)
    bad('moving-utility-bill', '电,100,110,1,0', /1 到 1000/)
    bad('moving-utility-bill', '电,100,110,1,2.5', /整数/)
    bad('moving-utility-bill', '电,100,110,1,2\n电,110,120,1,2', /重复/)
    bad('moving-utility-bill', '电,-1,10,1,2', /0 到 100000000/)
    bad('moving-utility-bill', '电,100,110,-1,2', /0 到 100000/)

    ok('moving-dispose-summary', sample('moving-dispose-summary'), [
      '共 6 种物品 35 件',
      '转卖 2 种/2 件，转卖金额 530.00 元',
      '带走率 85.71%（带走 30 件÷全部 35 件）',
      '待定物品：跑步机'
    ])
    ok('moving-dispose-summary', '旧沙发,待定,2,0', ['共 1 种物品 2 件：待定 1 种/2 件', '带走率 0%（带走 0 件÷全部 2 件）', '待定物品：旧沙发'])
    ok('moving-dispose-summary', '书,带走,3,0', ['带走率 100%（带走 3 件÷全部 3 件）', '待定物品：无'])
    bad('moving-dispose-summary', '沙发,送人,1,10', /转卖金额应填 0/)
    bad('moving-dispose-summary', '沙发,送人,1,0\n沙发,丢弃,1,0', /重复/)
    bad('moving-dispose-summary', '沙发,送人,0,0', /1 到 100000/)
    bad('moving-dispose-summary', '沙发,出售,1,0', /处置方式/)
    bad('moving-dispose-summary', '沙发,转卖,1,-1', /不能为负数/)
    bad('moving-dispose-summary', '沙发,转卖,1,1.234', /最多保留两位小数/)

    ok('moving-task-workload', sample('moving-task-workload'), [
      '共 5 项任务、390 分钟，整体完成 2/5（40%）',
      '爸爸：2 项，150 分钟（38.46%），完成 1 项（50%）；待办：监督装车',
      '妈妈：2 项，150 分钟（38.46%），完成 1 项（50%）；待办：打包厨房',
      '小姨：1 项，90 分钟（23.08%），完成 0 项（0%）；待办：新居清洁',
      '负荷最高：爸爸、妈妈（150 分钟）'
    ])
    ok('moving-task-workload', '打包,甲,60,完成\n清洁,甲,30,完成', ['整体完成 2/2（100%）', '甲：2 项，90 分钟（100%），完成 2 项（100%）；待办：无', '负荷最高：甲（90 分钟）'])
    bad('moving-task-workload', '打包,甲,30,待办\n打包,乙,20,完成', /重复/)
    bad('moving-task-workload', '打包,,30,待办', /负责人不能为空/)
    bad('moving-task-workload', '打包,甲,0,待办', /1 到 1440/)
    bad('moving-task-workload', '打包,甲,30.5,待办', /整数/)
    bad('moving-task-workload', '打包,甲,30,进行中', /待办、完成/)

    ok('moving-notice-text', sample('moving-notice-text'), [
      '【搬家通知】各位亲友：我们定于 2026-06-01 搬迁至新址：滨江区春晓路88号3栋502。',
      '联系人：张三，电话：138-0000-0000。',
      '备注：当天上午电梯需预约，下午更方便。感谢您的关心与帮助！'
    ])
    ok('moving-notice-text', '称呼＝王老师\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=李四\n电话=+86 138 0000 0000', [
      '【搬家通知】王老师：我们定于 2026-06-01 搬迁至新址：A路1号。', '联系人：李四，电话：+86 138 0000 0000。感谢您的关心与帮助！'
    ])
    bad('moving-notice-text', '称呼=各位\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=张三', /缺少必填项「电话」/)
    bad('moving-notice-text', '称呼=各位\n称呼=亲友\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=张三\n电话=13800000000', /重复/)
    bad('moving-notice-text', '称呼=各位\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=张三\n电话=13800000000\n微信=abc', /不支持/)
    bad('moving-notice-text', '称呼=各位\n新址=A路1号\n搬迁日期=2026-02-30\n联系人=张三\n电话=13800000000', /真实存在/)
    bad('moving-notice-text', '称呼=各位\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=张三\n电话=138abc0000', /电话.*格式/)
    bad('moving-notice-text', '称呼=各位\n新址=A路1号\n搬迁日期=2026-06-01\n联系人=张三\n电话=1234', /电话.*格式/)
    bad('moving-notice-text', '称呼=各位\n新址=' + '路'.repeat(61) + '\n搬迁日期=2026-06-01\n联系人=张三\n电话=13800000000', /新址.*60/)
    bad('moving-notice-text', 'a=1\nb=2\nc=3\nd=4\ne=5\nf=6\ng=7', /最多填写 6 行/)
    bad('moving-notice-text', '称呼=各位\n没有等号', /格式应为 键=值/)
    bad('moving-notice-text', '称呼=各位\n新址=\n搬迁日期=2026-06-01\n联系人=张三\n电话=13800000000', /「新址」不能为空/)

    /* ==================== 二、物品清单核对 ==================== */

    ok('moving-item-audit', sample('moving-item-audit'), [
      '共 6 项 9 件：已装箱 3 项/5 件、待装箱 2 项/3 件、不带走 1 项/1 件',
      '客厅：3 项 3 件（已装箱 2 项 2 件、待装箱 0 项 0 件、不带走 1 项 1 件）',
      '发现 2 个问题：1）第 6 行 A-006（砂锅）：状态为待装箱却填了箱号 B-02（应填 -）；2）箱号 B-01 同时用于多个房间：客厅、卧室'
    ])
    ok('moving-item-audit', 'A-1,客厅,电视,1,B-01,已装箱\nA-2,客厅,灯,1,-,待装箱\nA-3,厨房,旧锅,2,-,不带走', [
      '共 3 项 4 件：已装箱 1 项/1 件、待装箱 1 项/1 件、不带走 1 项/2 件', '检查结果：全部通过'
    ])
    ok('moving-item-audit', 'A-1,客厅,电视,1,-,已装箱', ['发现 1 个问题：1）第 1 行 A-1（电视）：已装箱但未填箱号'])
    bad('moving-item-audit', 'A-1,客厅,电视,1,B-01,已装箱\na-1,客厅,灯,1,-,待装箱', /编号「a-1」重复/)
    ok('moving-item-audit', 'A-1,客厅,电视,1,B-01,待装箱', ['发现 1 个问题：1）第 1 行 A-1（电视）：状态为待装箱却填了箱号 B-01（应填 -）'])
    bad('moving-item-audit', 'A-1,客厅,电视,0,-,待装箱', /1 到 99999/)
    bad('moving-item-audit', 'A-1,客厅,电视,1,B 01,已装箱', /只能包含字母、数字/)
    bad('moving-item-audit', 'A-1,客厅,电视,1,-,已处理', /已装箱、待装箱、不带走/)
    bad('moving-item-audit', 'A-1,客厅,电视,1,B-01', /应有 6 项/)
    bad('moving-item-audit', rows(201, i => 'A-' + i + ',客厅,物' + i + ',1,-,待装箱'), /最多支持 200 行/)

    ok('moving-item-room-summary', sample('moving-item-room-summary'), [
      '共 3 个房间、7 种物品、53 件',
      '主卧：3 种 25 件（47.17%），类别：衣物 5 件、书籍 20 件',
      '厨房：2 种 22 件（41.51%），类别：餐具 22 件',
      '客厅：2 种 6 件（11.32%），类别：书籍 5 件、电器 1 件',
      '件数最多：主卧（25 件）'
    ])
    ok('moving-item-room-summary', 'A,x,物1,5\nB,x,物2,5\nC,x,物3,1', ['A：1 种 5 件（45.45%）', 'B：1 种 5 件（45.45%）', 'C：1 种 1 件（9.09%）', '件数最多：A、B（5 件）'])
    ok('moving-item-room-summary', 'A,x,书,1\nB,x,书,2', ['共 2 个房间、2 种物品、3 件', 'B：1 种 2 件（66.67%）', 'A：1 种 1 件（33.33%）', '件数最多：B（2 件）'])
    bad('moving-item-room-summary', 'A,x,书,1\nA,x,书,2', /重复/)
    bad('moving-item-room-summary', 'A,x,书,0', /1 到 99999/)
    bad('moving-item-room-summary', 'A,x,书,1.5', /整数/)
    bad('moving-item-room-summary', rows(201, i => '房' + i + ',类,物' + i + ',1'), /最多支持 200 行/)
    bad('moving-item-room-summary', 'A,x,,1', /物品不能为空/)

    ok('moving-item-serial-check', sample('moving-item-serial-check'), [
      '登记 3 项，实查 3 项：两边都有 2 项（SN-A100、SN-B200）',
      '仅登记有（缺失）1 项（扫地机 SN-C300）',
      '仅实查有（多出）1 项（空气净化器 SN-D400）',
      '按序列号匹配，未比较物品名称'
    ])
    ok('moving-item-serial-check', '电视,AB-1\n\n音响,ab-1', ['两边都有 1 项（AB-1）', '仅登记有（缺失）0 项', '仅实查有（多出）0 项'])
    ok('moving-item-serial-check', 'A,S1\n\nA,s1\nB,S2', ['登记 1 项，实查 2 项', '两边都有 1 项（S1）', '仅实查有（多出）1 项（B S2）'])
    bad('moving-item-serial-check', '电视,SN-1\n灯,SN-1\n\n电视,SN-1', /登记清单中序列号「SN-1」重复/)
    bad('moving-item-serial-check', '电视,SN 1\n\n电视,SN 1', /只能包含字母、数字/)
    bad('moving-item-serial-check', '电视,SN-1', /两段/)
    bad('moving-item-serial-check', '电视,SN-1\n\n电视,SN-1\n\n灯,SN-2', /两段/)
    bad('moving-item-serial-check', '电视,\n\n电视,SN-1', /只能包含字母、数字/)
    bad('moving-item-serial-check', rows(201, i => '物品,SN' + i) + '\n\n电视,SN-X', /登记清单最多 200 行/)

    ok('moving-item-value-summary', sample('moving-item-value-summary'), [
      '合计：7 行、53 件，自报价值 5650.00 元',
      '按房间：主卧 4000.00 元（70.8%）、客厅 900.00 元（15.93%）、厨房 750.00 元（13.27%）',
      '按类别：衣物 3300.00 元（58.41%）、书籍 1000.00 元（17.7%）、餐具 750.00 元（13.27%）、电器 600.00 元（10.62%）',
      '金额最高 3 项：羽绒服 3×800.00=2400.00 元（42.48%）、四件套 2×450.00=900.00 元（15.93%）、小说 20×35.00=700.00 元（12.39%）'
    ])
    ok('moving-item-value-summary', '客厅,杂物,纸盒,2,0\n卧室,杂物,旧衣,1,0', ['自报价值 0.00 元', '客厅 0.00 元（0%）', '纸盒 2×0.00=0.00 元（0%）', '金额最高 2 项'])
    ok('moving-item-value-summary', 'A,x,a,1,10\nA,x,b,1,30\nA,x,c,1,30\nA,x,d,1,5\nA,x,e,1,1', ['按房间：A 76.00 元（100%）', '按类别：x 76.00 元（100%）', '金额最高 3 项：b 1×30.00=30.00 元（39.47%）、c 1×30.00=30.00 元（39.47%）、a 1×10.00=10.00 元（13.16%）'])
    bad('moving-item-value-summary', 'A,x,a,1,-1', /不能为负数/)
    bad('moving-item-value-summary', 'A,x,a,1,1.234', /最多保留两位小数/)
    bad('moving-item-value-summary', 'A,x,a,0,1', /1 到 99999/)
    bad('moving-item-value-summary', 'A,x,a,1', /应有 5 项/)
    bad('moving-item-value-summary', rows(201, i => 'A,x,物' + i + ',1,1'), /最多支持 200 行/)

    ok('moving-item-special-check', sample('moving-item-special-check'), [
      '共 6 种 18 件：普通 1 种/2 件、易碎 3 种/10 件、液体 2 种/6 件',
      '贴标率 50%（3/6 项）',
      '特殊物品所在箱：B-03 10 件、B-05 4 件',
      '问题 3 个：花瓶（易碎）未贴标；洗衣液（液体）未贴标；洗衣液（液体）未填箱号'
    ])
    ok('moving-item-special-check', '红酒杯,6,易碎,B-1,是\n洗衣液,2,液体,B-2,是\n毛毯,2,普通,-,否', ['问题：无，全部通过', '特殊物品所在箱：B-1 6 件、B-2 2 件', '贴标率 66.67%（2/3 项）'])
    ok('moving-item-special-check', '花瓶,1,易碎,-,否', ['问题 2 个：花瓶（易碎）未贴标；花瓶（易碎）未填箱号', '特殊物品所在箱：无'])
    ok('moving-item-special-check', '毛毯,1,普通,-,否', ['普通 1 种/1 件、易碎 0 种/0 件、液体 0 种/0 件', '问题：无，全部通过'])
    bad('moving-item-special-check', '杯子,1,易碎,B-1,是\n杯子,2,液体,B-2,是', /重复/)
    bad('moving-item-special-check', '杯子,1,玻璃,B-1,是', /普通、易碎、液体/)
    bad('moving-item-special-check', '杯子,1,易碎,B-1,有', /只能是：是、否/)
    bad('moving-item-special-check', '杯子,0,易碎,B-1,是', /1 到 99999/)
    bad('moving-item-special-check', '杯子,1,易碎,B 1,是', /只能包含字母、数字/)

    ok('moving-item-firstnight-check', sample('moving-item-firstnight-check'), [
      '首晚必需 4 项（占 6 项的 66.67%）：已装入 3 项',
      '首晚箱 1 个：S-01（3 项：床单、枕头、拖鞋）',
      '尚未装入 1 项：洗漱包（未装入）'
    ])
    ok('moving-item-firstnight-check', '冬衣,否,B-1,否\n装饰画,否,B-2,是', ['没有标记为“首晚必需”的物品，未生成首晚箱清单'])
    ok('moving-item-firstnight-check', '床单,是,-,是\n枕头,是,B-1,否', ['已装入 0 项，首晚箱 0 个：无', '尚未装入 2 项：床单（未填箱号）、枕头（未装入）'])
    ok('moving-item-firstnight-check', '床单,是,B-1,是\n枕头,是,B-1,是', ['首晚必需 2 项（占 2 项的 100%）：已装入 2 项，首晚箱 1 个：B-1（2 项：床单、枕头）；尚未装入 0 项（无）'])
    bad('moving-item-firstnight-check', '床单,是,B-1,是\n床单,是,B-2,是', /重复/)
    bad('moving-item-firstnight-check', '床单,必须,B-1,是', /只能是：是、否/)
    bad('moving-item-firstnight-check', '床单,是,B 1,是', /只能包含字母、数字/)
    bad('moving-item-firstnight-check', '床单,是,B-1', /应有 4 项/)

    ok('moving-item-beforeafter', sample('moving-item-beforeafter'), [
      '一致：主卧 四件套 2 件',
      '少到：主卧 枕头 少 1 件（搬前 4，搬后 3）',
      '多出：客厅 书籍 多 2 件（搬前 20，搬后 22）',
      '未到：阳台 绿植 差 3 件（搬前 3，搬后 0）',
      '新增：书房 台灯 1 件',
      '搬前 5 项/47 件，搬后 5 项/46 件，件数差 -1 件',
      '一致 2、少到 1、多出 1、未到 1、新增 1',
      '到位率 91.49%（到位 43÷搬前 47 件）'
    ])
    ok('moving-item-beforeafter', '客厅,书,2\n客厅,书,3\n\n客厅,书,4\n客厅,书,1', ['一致：客厅 书 5 件', '搬前 1 项/5 件，搬后 1 项/5 件，件数差 0 件', '到位率 100%（到位 5÷搬前 5 件）'])
    ok('moving-item-beforeafter', 'A,x,1\n\nB,y,2', ['未到：A x 差 1 件（搬前 1，搬后 0）', '新增：B y 2 件', '搬前 1 项/1 件，搬后 1 项/2 件，件数差 +1 件', '到位率 0%（到位 0÷搬前 1 件）'])
    bad('moving-item-beforeafter', 'A,x,1', /两段/)
    bad('moving-item-beforeafter', 'A,x,1\n\nA,x,2\n\nB,y,1', /两段/)
    bad('moving-item-beforeafter', 'A,x,0\n\nA,x,1', /1 到 99999/)
    bad('moving-item-beforeafter', rows(201, i => 'A,物' + i + ',1') + '\n\nA,书,1', /搬出前清单最多 200 行/)

    ok('moving-item-pack-progress', sample('moving-item-pack-progress'), [
      '整体：打包率 71.11%（64/90 件）',
      '房间进度：客厅 83.33%（30/36 件）、主卧 100%（29/29 件）、厨房 38.46%（5/13 件）、书房 0%（0/12 件）',
      '未完成房间（按打包率从低到高）：书房 0%（0/12 件）、厨房 38.46%（5/13 件）、客厅 83.33%（30/36 件）',
      '进度最低：书房'
    ])
    ok('moving-item-pack-progress', 'A,x,2,是\nB,y,3,是', ['整体：全部 2 个房间、5 件均已装箱（打包率 100%）', '房间进度：A 100%（2/2 件）、B 100%（3/3 件）'])
    ok('moving-item-pack-progress', 'A,x,2,是\nA,y,2,否\nB,z,2,是\nB,w,2,否', ['整体：打包率 50%（4/8 件）', '未完成房间（按打包率从低到高）：A 50%（2/4 件）、B 50%（2/4 件）', '进度最低：A、B'])
    bad('moving-item-pack-progress', 'A,x,1,是\nA,x,1,否', /重复/)
    bad('moving-item-pack-progress', 'A,x,1,已装', /只能是：是、否/)
    bad('moving-item-pack-progress', 'A,x,0,是', /1 到 99999/)
    bad('moving-item-pack-progress', rows(201, i => 'A,物' + i + ',1,否'), /最多支持 200 行/)

    /* ==================== 三、分箱标签 ==================== */

    ok('moving-box-label', sample('moving-box-label'), [
      '共 3 箱：普通 1 箱、优先 1 箱、易碎 1 箱\n【B-01｜厨房】标记：易碎｜负责人：妈妈｜共 4 项\n物品：碗碟、砂锅、调料瓶、保鲜盒',
      '【B-02｜主卧】标记：优先｜负责人：爸爸｜共 3 项\n物品：四件套、枕头、睡衣',
      '【B-03｜书房】标记：普通｜负责人：小雅｜共 3 项\n物品：小说、画册、台灯'
    ])
    ok('moving-box-label', 'B-1,客厅,书,甲,普通', ['共 1 箱：普通 1 箱、优先 0 箱、易碎 0 箱\n【B-1｜客厅】标记：普通｜负责人：甲｜共 1 项\n物品：书'])
    bad('moving-box-label', 'B-01,厨房,a,甲,普通\nb-01,主卧,b,乙,优先', /箱号「b-01」重复/)
    bad('moving-box-label', 'B-01,厨房,a++b,甲,普通', /不能有空项/)
    bad('moving-box-label', 'B-01,厨房,a+a,甲,普通', /物品「a」重复/)
    bad('moving-box-label', 'B-01,厨房,' + rows(13, i => '物' + i).replace(/\n/g, '+') + ',甲,普通', /超过 12 项/)
    bad('moving-box-label', 'B-01,厨房,a,甲,重要', /普通、优先、易碎/)
    bad('moving-box-label', 'B 01,厨房,a,甲,普通', /只能包含字母、数字/)
    bad('moving-box-label', 'B-01,,a,甲,普通', /房间不能为空/)
    bad('moving-box-label', rows(101, i => 'B-' + i + ',厨房,物' + i + ',甲,普通'), /最多支持 100 行/)

    ok('moving-box-number-check', sample('moving-box-number-check'), [
      '前缀「A」：按 1–6 连续编号应有 6 箱，实有 4 个不同箱号（共 5 行）',
      '重复：A-004（多 1 行）', '缺号：A-003、A-005', '下一个可用号：A-007'
    ])
    ok('moving-box-number-check', 'A\nA-1\nA-01\nA-03', ['按 1–3 连续编号应有 3 箱，实有 2 个不同箱号（共 3 行）', '重复：A-01（多 1 行）', '缺号：A-02', '下一个可用号：A-04'])
    ok('moving-box-number-check', '箱\n箱-1\n箱-2\n箱-3', ['前缀「箱」：按 1–3 连续编号应有 3 箱，实有 3 个不同箱号（共 3 行）', '重复：无', '缺号：无', '下一个可用号：箱-4'])
    ok('moving-box-number-check', 'Z\nZ-9998\nZ-9999', ['应有 9999 箱，实有 2 个不同箱号', '缺号：Z-0001–9997', '下一个可用号：无（已达 9999 上限）'])
    ok('moving-box-number-check', 'A\nA-001\nA-004', ['缺号：A-002–003', '下一个可用号：A-005'])
    bad('moving-box-number-check', 'A1\nA1-1', /前缀/)
    bad('moving-box-number-check', 'A\nB-1', /前缀不是「A」/)
    bad('moving-box-number-check', 'A\nA1', /格式有误/)
    bad('moving-box-number-check', 'A\nA-0', /1 到 9999/)
    bad('moving-box-number-check', 'A\nA-00001', /格式有误/)
    bad('moving-box-number-check', 'A', /至少填写 1 个箱号/)
    bad('moving-box-number-check', 'A\n' + rows(501, i => 'A-' + pad(i + 1, 4)), /行数过多/)

    ok('moving-box-sort-print', sample('moving-box-sort-print'), [
      '打印顺序（共 5 箱，合计 9 份）：1. K-2 厨房（优先级 1）×3 份，累计 3 份；2. K-10 厨房（优先级 1）×2 份，累计 5 份；3. B-2 主卧（优先级 2）×2 份，累计 7 份；4. B-10 主卧（优先级 2）×1 份，累计 8 份；5. S-1 书房（优先级 3）×1 份，累计 9 份',
      '按房间：厨房 5 份、主卧 3 份、书房 1 份'
    ])
    ok('moving-box-sort-print', 'A-1,B房,1,1\nA-2,A房,1,1\nA-3,B房,1,1\nA-4,A房,1,1', ['1. A-1 B房（优先级 1）×1 份，累计 1 份；2. A-3 B房（优先级 1）×1 份，累计 2 份；3. A-2 A房（优先级 1）×1 份，累计 3 份；4. A-4 A房（优先级 1）×1 份，累计 4 份'])
    ok('moving-box-sort-print', 'A-2,X,1,1\nA-10,X,1,1\nA-1,X,1,1', ['1. A-1 X（优先级 1）×1 份，累计 1 份；2. A-2 X（优先级 1）×1 份，累计 2 份；3. A-10 X（优先级 1）×1 份，累计 3 份'])
    bad('moving-box-sort-print', 'B-1,A,1,1\nb-1,B,2,1', /重复/)
    bad('moving-box-sort-print', 'B-1,A,0,1', /1 到 9/)
    bad('moving-box-sort-print', 'B-1,A,10,1', /1 到 9/)
    bad('moving-box-sort-print', 'B-1,A,1.5,1', /整数/)
    bad('moving-box-sort-print', 'B-1,A,1,0', /1 到 20/)
    bad('moving-box-sort-print', 'B-1,A,1,21', /1 到 20/)
    bad('moving-box-sort-print', rows(101, i => 'B-' + i + ',A,1,1'), /最多支持 100 行/)

    ok('moving-box-content-find', sample('moving-box-content-find'), [
      '共 10 行，涉及 6 个箱号、8 种物品',
      '枕头：B-01、B-02（分散 2 箱）',
      '小说：S-01、S-02（分散 2 箱）',
      '分散物品 2 种：枕头、小说'
    ])
    ok('moving-box-content-find', 'B-01,书\nb-01,书\nB-01,书\nB-02,笔', ['共 4 行，涉及 2 个箱号、2 种物品；书：B-01；笔：B-02；分散物品 0 种：无'])
    ok('moving-box-content-find', 'B1,书\nB2,书\nB3,书', ['书：B1、B2、B3（分散 3 箱）', '分散物品 1 种：书'])
    bad('moving-box-content-find', 'B 01,书', /只能包含字母、数字/)
    bad('moving-box-content-find', 'B-01,', /物品不能为空/)
    bad('moving-box-content-find', 'B-01,' + '物'.repeat(21), /20 个字符/)
    bad('moving-box-content-find', rows(301, i => 'B-' + i + ',物' + i), /最多支持 300 行/)
    bad('moving-box-content-find', 'B-01,书,多', /应有 2 项/)

    ok('moving-box-label-audit', sample('moving-box-label-audit'), [
      '共 5 箱：已封箱 3 箱（通过 1、问题 2），未封箱 2 箱（可封箱 1、待完善 1）',
      'B-01 已封箱：通过', 'B-02 已封箱：问题（缺负责人）', 'B-03 已封箱：问题（物品数为 0、标签未打印）',
      'B-04 未封箱：可封箱', 'B-05 未封箱：待完善',
      '已封箱登记物品数（按房间，含问题箱）：厨房 8 件（1 箱）、主卧 5 件（1 箱）、书房 0 件（1 箱）'
    ])
    ok('moving-box-label-audit', 'B-1,厨房,3,甲,是,是\nB-2,厨房,2,乙,否,是', ['已封箱 1 箱（通过 1、问题 0），未封箱 1 箱（可封箱 1、待完善 0）', 'B-2 未封箱：可封箱'])
    ok('moving-box-label-audit', 'B-1,-,5,甲,是,是', ['B-1 已封箱：问题（缺房间）', '已封箱登记物品数（按房间，含问题箱）：未登记房间 5 件（1 箱）'])
    ok('moving-box-label-audit', 'B-1,厨房,3,甲,否,否', ['B-1 未封箱：待完善', '已封箱 0 箱（通过 0、问题 0），未封箱 1 箱（可封箱 0、待完善 1）'])
    bad('moving-box-label-audit', 'B-1,厨房,3,甲,是,是\nb-1,厨房,2,乙,否,是', /重复/)
    ok('moving-box-label-audit', 'B-1,厨房,3,甲,是,是\nB-2,厨房,0,乙,是,是', ['已封箱 2 箱（通过 1、问题 1）', 'B-2 已封箱：问题（物品数为 0）', '已封箱登记物品数（按房间，含问题箱）：厨房 3 件（2 箱）'])
    bad('moving-box-label-audit', 'B-1,厨房,1000,甲,是,是', /0 到 999/)
    bad('moving-box-label-audit', 'B-1,厨房,1.5,甲,是,是', /整数/)
    bad('moving-box-label-audit', 'B-1,厨房,-1,甲,是,是', /0 到 999/)
    bad('moving-box-label-audit', 'B-1,厨房,3,甲,是,未打印', /只能是：是、否/)
    bad('moving-box-label-audit', rows(101, i => 'B-' + i + ',厨房,1,甲,否,否'), /最多支持 100 行/)

    ok('moving-box-relocate-items', sample('moving-box-relocate-items'), [
      '调整 4 项：1）枕头：B-01 → B-02；2）砂锅：新增到 K-02；3）睡衣：已在 B-02，跳过；4）被套：B-01 → B-03',
      '最终 4 箱、6 项物品：B-01（四件套）；B-02（睡衣、拖鞋、枕头）；K-02（砂锅）；B-03（被套）',
      '移出后变空并移除：无', '新建箱号：K-02、B-03'
    ])
    ok('moving-box-relocate-items', 'B-01,枕头\nB-02,睡衣\n\n枕头,B-02', ['最终 1 箱、2 项物品：B-02（睡衣、枕头）', '移出后变空并移除：B-01', '新建箱号：无'])
    ok('moving-box-relocate-items', 'B-01,书\n\n书,B-02', ['1）书：B-01 → B-02', '最终 1 箱、1 项物品：B-02（书）', '移出后变空并移除：B-01', '新建箱号：B-02'])
    ok('moving-box-relocate-items', 'B-01,书\n\n书,B-02\n衣,B-01', ['最终 2 箱、2 项物品：B-01（衣）；B-02（书）', '移出后变空并移除：无', '新建箱号：B-02'])
    bad('moving-box-relocate-items', 'B-01,书\nB-01,书\n\n书,B-02', /重复出现/)
    bad('moving-box-relocate-items', 'B-01,书\nB-02,书\n\n书,B-02', /重复出现/)
    bad('moving-box-relocate-items', 'B-01,书', /两段/)
    bad('moving-box-relocate-items', 'B-01,书\n\n书,B 2', /只能包含字母、数字/)
    bad('moving-box-relocate-items', rows(201, i => 'B-01,物' + i) + '\n\n物0,B-02', /原箱单最多 200 行/)
    bad('moving-box-relocate-items', 'B-01,书\n\n' + rows(51, i => '物' + i + ',B-02'), /调整清单最多 50 行/)

    ok('moving-box-room-color', sample('moving-box-room-color'), [
      '共 5 箱、3 个房间：厨房：色标 红（#D32F2F），2 箱（B-01、B-03）；主卧：色标 橙（#EF6C00），2 箱（B-02、B-05）；客厅：色标 黄（#F9A825），1 箱（B-04）'
    ])
    ok('moving-box-room-color', rows(12, i => 'B-' + i + ',房' + i), ['共 12 箱、12 个房间', '房0：色标 红（#D32F2F）', '房11：色标 橄榄（#827717），1 箱（B-11）'])
    bad('moving-box-room-color', rows(13, i => 'B-' + i + ',房' + i), /房间超过 12 种/)
    bad('moving-box-room-color', 'B-1,厨房\nb-1,主卧', /重复/)
    bad('moving-box-room-color', 'B 1,厨房', /只能包含字母、数字/)
    bad('moving-box-room-color', 'B-1,', /房间不能为空/)
    bad('moving-box-room-color', rows(101, i => 'B-' + i + ',厨房'), /最多支持 100 行/)

    ok('moving-box-pack-progress', sample('moving-box-pack-progress'), [
      '整体：6 箱，已封 2 箱（封箱率 33.33%），已装箱 4 箱（装箱率 66.67%），未封 4 箱',
      '登记物品 26 件，其中已封箱内 14 件',
      '厨房：2 箱（已封 1、已装未封 1、未装 0），封箱率 50%，装箱率 100%',
      '未封箱清单：B-02（已装未封，5 件）、B-04（未装，0 件）、B-05（已装未封，4 件）、B-06（未装，3 件）',
      '封箱率最低：客厅、书房（0%）'
    ])
    ok('moving-box-pack-progress', 'B-1,A,已封,2\nB-2,B,已封,0', ['已封 2 箱（封箱率 100%），已装箱 2 箱（装箱率 100%），未封 0 箱', '登记物品 2 件，其中已封箱内 2 件', 'B：1 箱（已封 1、已装未封 0、未装 0），封箱率 100%，装箱率 100%', '全部箱子均已封箱'])
    ok('moving-box-pack-progress', 'B-1,A,未装,0\nB-2,B,未装,0', ['已封 0 箱（封箱率 0%），已装箱 0 箱（装箱率 0%），未封 2 箱', '未封箱清单：B-1（未装，0 件）、B-2（未装，0 件）', '封箱率最低：A、B（0%）'])
    bad('moving-box-pack-progress', 'B-1,A,已封,1\nb-1,A,已封,1', /重复/)
    bad('moving-box-pack-progress', 'B-1,A,已装,1', /未装、已装未封、已封/)
    bad('moving-box-pack-progress', 'B-1,A,已封,1000', /0 到 999/)
    bad('moving-box-pack-progress', 'B-1,A,已封,-1', /0 到 999/)
    bad('moving-box-pack-progress', 'B-1,A,已封,1.5', /整数/)
    bad('moving-box-pack-progress', rows(201, i => 'B-' + i + ',A,未装,0'), /最多支持 200 行/)

    /* ==================== 四、拆包清点 ==================== */

    ok('moving-unpack-box-check', sample('moving-unpack-box-check'), [
      '应有 31 件，实收 25 件，相差 -6 件；涉及 4 个箱号，异常 4 项（其中未拆到 1 项、破损 1 项）',
      '一致：B-01 四件套 2 件',
      '短少：B-01 枕头（应有 4，实收 3，差 -1 件）',
      '破损（数量一致）：B-02 碗碟（应有 18，实收 18，差 0 件，状态破损）',
      '一致：B-02 砂锅 1 件',
      '未拆到：K-01 调料瓶 应有 6 件，无实拆记录',
      '箱单外新增：S-01 台灯 1 件'
    ])
    ok('moving-unpack-box-check', 'B-1,A,2\nB-1,B,2\nB-1,C,2\nB-1,D,1\n\nB-1,A,1,破损\nB-1,B,3,破损\nB-1,C,2,完好\nB-1,D,1,完好\nX-1,E,2,破损', [
      '应有 7 件，实收 9 件，相差 +2 件；涉及 2 个箱号，异常 3 项（其中未拆到 0 项、破损 3 项）',
      '破损且短少：B-1 A（应有 2，实收 1，差 -1 件，状态破损）',
      '破损且超出：B-1 B（应有 2，实收 3，差 +1 件，状态破损）',
      '一致：B-1 C 2 件', '一致：B-1 D 1 件', '箱单外新增（破损）：X-1 E 2 件'
    ])
    ok('moving-unpack-box-check', 'B-1,A,2\n\nB-1,A,2,完好', ['应有 2 件，实收 2 件，相差 0 件；涉及 1 个箱号，异常 0 项（其中未拆到 0 项、破损 0 项）', '一致：B-1 A 2 件'])
    ok('moving-unpack-box-check', 'B-1,A,2\n\nb-1,A,2,破损', ['涉及 1 个箱号，异常 1 项（其中未拆到 0 项、破损 1 项）', '破损（数量一致）：B-1 A'])
    bad('moving-unpack-box-check', 'B-1,A,2\nB-1,A,3\n\nB-1,A,2,完好', /箱单中箱号「B-1」的物品「A」重复/)
    bad('moving-unpack-box-check', 'B-1,A,2\n\nB-1,A,2,完好\nb-1,A,1,完好', /实拆记录中箱号「b-1」的物品「A」重复/)
    bad('moving-unpack-box-check', 'B-1,A,2\n\nB-1,A,2,损坏', /只能是：完好、破损/)
    bad('moving-unpack-box-check', 'B-1,A,0\n\nB-1,A,2,完好', /1 到 99999/)
    bad('moving-unpack-box-check', 'B-1,A,2', /两段/)
    bad('moving-unpack-box-check', rows(201, i => 'B-1,物' + i + ',1') + '\n\nB-1,物0,1,完好', /箱单最多 200 行/)

    ok('moving-unpack-progress', sample('moving-unpack-progress'), [
      '共 6 箱：已清点 3 箱（50%）、拆包中 1 箱、未拆 2 箱；应有 39 件，已清点 21 件（件数清点率 53.85%）',
      '主卧：2 箱，已清点 1、拆包中 1、未拆 0，清点 9/14 件（64.29%）',
      '客厅：1 箱，已清点 1、拆包中 0、未拆 0，清点 3/4 件（75%）',
      '厨房：2 箱，已清点 1、拆包中 0、未拆 1，清点 7/16 件（43.75%）',
      '书房：1 箱，已清点 0、拆包中 0、未拆 1，清点 2/5 件（40%）',
      '未完成箱：B-02（拆包中 3/8 件）、B-04（未拆 0/9 件）、B-06（未拆 2/5 件）',
      '待复核：B-03（已清点但 3≠4）、B-06（未拆却有已清点 2 件）'
    ])
    ok('moving-unpack-progress', 'A,B-1,已清点,2,2\nB,B-2,已清点,0,0', ['共 2 箱：已清点 2 箱（100%）、拆包中 0 箱、未拆 0 箱；应有 2 件，已清点 2 件（件数清点率 100%）', '未完成箱：无；待复核：无'])
    ok('moving-unpack-progress', 'A,B-1,已清点,0,0', ['应有 0 件，已清点 0 件（件数清点率 0%）', 'A：1 箱，已清点 1、拆包中 0、未拆 0，清点 0/0 件（0%）', '待复核：无'])
    ok('moving-unpack-progress', 'A,B-1,拆包中,2,2', ['未完成箱：B-1（拆包中 2/2 件）', '待复核：无'])
    bad('moving-unpack-progress', 'A,B-1,已清点,5,4', /已清点件数不能大于应有件数/)
    bad('moving-unpack-progress', 'A,B-1,未拆,0,4\nA,b-1,已清点,4,4', /重复/)
    bad('moving-unpack-progress', 'A,B-1,已完成,0,4', /未拆、拆包中、已清点/)
    bad('moving-unpack-progress', 'A,B-1,已清点,10000,10000', /0 到 9999/)
    bad('moving-unpack-progress', 'A,B-1,已清点,1.5,2', /整数/)
    bad('moving-unpack-progress', rows(201, i => 'A,B-' + i + ',未拆,0,1'), /最多支持 200 行/)

    ok('moving-unpack-pace', sample('moving-unpack-pace'), [
      '总工时 420 分钟（12 箱×35 分钟）；每日可投入 2 人×180 分钟=360 分钟',
      '需 2 天（2026-06-02 至 2026-06-03，不跳过周末）',
      '最后一天工时 60 分钟（折合每人 30 分钟）'
    ])
    ok('moving-unpack-pace', '4,30,2,120,2026-06-05', ['总工时 120 分钟', '每日可投入 2 人×120 分钟=240 分钟', '需 1 天（2026-06-05 至 2026-06-05，不跳过周末），最后一天工时 120 分钟（折合每人 60 分钟）'])
    ok('moving-unpack-pace', '6,60,2,180,2026-06-05', ['总工时 360 分钟', '需 1 天（2026-06-05 至 2026-06-05，不跳过周末），最后一天工时 360 分钟（折合每人 180 分钟）'])
    ok('moving-unpack-pace', '12,35,2,180,2026-06-05', ['需 2 天（2026-06-05 至 2026-06-06，不跳过周末）'])
    ok('moving-unpack-pace', '12，35，2，180，2026-06-02', ['需 2 天（2026-06-02 至 2026-06-03，不跳过周末）'])
    ok('moving-unpack-pace', '3,1.5,1,10,2026-06-02', ['总工时 4.5 分钟', '需 1 天（2026-06-02 至 2026-06-02，不跳过周末），最后一天工时 4.5 分钟（折合每人 4.5 分钟）'])
    bad('moving-unpack-pace', '0,35,2,180,2026-06-02', /1 到 500/)
    bad('moving-unpack-pace', '12,0,2,180,2026-06-02', /1 到 600/)
    bad('moving-unpack-pace', '12,601,2,180,2026-06-02', /1 到 600/)
    bad('moving-unpack-pace', '12,35,0,180,2026-06-02', /1 到 20/)
    bad('moving-unpack-pace', '12,35,1.5,180,2026-06-02', /整数/)
    bad('moving-unpack-pace', '12,35,2,0,2026-06-02', /1 到 1440/)
    bad('moving-unpack-pace', '12,35,2,1441,2026-06-02', /1 到 1440/)
    bad('moving-unpack-pace', '12,35,2,180,2026-02-30', /真实存在/)
    bad('moving-unpack-pace', '12,35,2,180', /需要 5 项/)
    bad('moving-unpack-pace', '12,35,2,180,2026-06-02,多', /需要 5 项/)
    bad('moving-unpack-pace', '2,600,1,1,2100-12-31', /超过 2100-12-31/)

    ok('moving-unpack-discrepancy', sample('moving-unpack-discrepancy'), [
      '共 6 项 11 件：缺失 2 项/6 件、破损 2 项/2 件、多出 2 项/3 件',
      '处理状态：待处理 2 项/6 件、跟进中 1 项/1 件、已解决 2 项/2 件、无需处理 1 项/2 件',
      '已关闭 3 项（关闭率 50%）；未关闭 3 项：B-01 主卧 四件套 破损 1 件（待处理）；B-01 主卧 枕头 缺失 1 件（跟进中）；B-03 客厅 书籍 缺失 5 件（待处理）'
    ])
    ok('moving-unpack-discrepancy', 'B-1,A,x,缺失,1,已解决\nB-1,A,y,多出,2,无需处理', ['破损 0 项/0 件', '已关闭 2 项（关闭率 100%）；未关闭 0 项（无）'])
    ok('moving-unpack-discrepancy', 'B-1,A,x,缺失,1,待处理', ['已关闭 0 项（关闭率 0%）；未关闭 1 项：B-1 A x 缺失 1 件（待处理）'])
    bad('moving-unpack-discrepancy', 'B-1,A,x,缺失,1,待处理\nB-1,A,x,缺失,2,已解决', /重复/)
    bad('moving-unpack-discrepancy', 'B-1,A,x,丢失,1,待处理', /缺失、破损、多出/)
    bad('moving-unpack-discrepancy', 'B-1,A,x,缺失,1,已赔', /待处理、跟进中、已解决、无需处理/)
    bad('moving-unpack-discrepancy', 'B-1,A,x,缺失,0,待处理', /1 到 99999/)
    bad('moving-unpack-discrepancy', 'B 1,A,x,缺失,1,待处理', /只能包含字母、数字/)
    bad('moving-unpack-discrepancy', rows(201, i => 'B-1,A,物' + i + ',缺失,1,待处理'), /最多支持 200 行/)

    ok('moving-unpack-today', sample('moving-unpack-today'), [
      '今日安排 3 箱、120 分钟（19:00–21:00，剩余 0 分钟）：1. B-01 厨房（优先级 1）19:00–19:45，45 分钟；2. B-02 主卧（优先级 1）19:45–20:35，50 分钟；3. B-05 厨房（优先级 3）20:35–21:00，25 分钟',
      '未安排 2 箱：B-04、B-03', '已拆完成 1 箱（B-06）'
    ])
    ok('moving-unpack-today', '60,09:00\nB-1,A,1,30,已拆', ['全部 1 箱均已拆完，今日无需安排。'])
    ok('moving-unpack-today', '20,09:00\nB-1,A,1,30,未拆\nB-2,B,2,40,未拆', ['今日可用 20 分钟，未能安排任何未拆箱（最短待拆箱需 30 分钟）；未安排 2 箱：B-1、B-2'])
    ok('moving-unpack-today', '55,09:00\nA,房间,1,40,未拆\nB,房间,2,15,未拆\nC,房间,2,50,未拆', ['今日安排 2 箱、55 分钟（09:00–09:55，剩余 0 分钟）：1. A 房间（优先级 1）09:00–09:40，40 分钟；2. B 房间（优先级 2）09:40–09:55，15 分钟', '未安排 1 箱：C'])
    ok('moving-unpack-today', '30,09:00\nA,房间,1,10,未拆\nB,房间,1,10,未拆\nC,房间,1,10,未拆', ['今日安排 3 箱、30 分钟（09:00–09:30，剩余 0 分钟）', '未安排 0 箱（无）'])
    bad('moving-unpack-today', '120,23:00\nB-1,A,1,30,未拆', /超过当日 24:00/)
    bad('moving-unpack-today', '60,9:00\nB-1,A,1,30,未拆', /HH:MM/)
    bad('moving-unpack-today', '60,09:00\nB-1,A,1,30,未拆\nb-1,A,2,20,未拆', /重复/)
    bad('moving-unpack-today', '60,09:00\nB-1,A,0,30,未拆', /1 到 9/)
    bad('moving-unpack-today', '60,09:00\nB-1,A,1,0,未拆', /1 到 600/)
    bad('moving-unpack-today', '60,09:00\nB-1,A,1,30,待拆', /未拆、已拆/)
    bad('moving-unpack-today', '60,09:00', /至少填写一行/)
    bad('moving-unpack-today', '60,09:00\n' + rows(101, i => 'B-' + i + ',A,1,1,未拆'), /最多支持 101 行/)

    ok('moving-unpack-missing', sample('moving-unpack-missing'), [
      '箱单共 6 项：已找到 3 项，未找到 3 项',
      '未找到清单：枕头（应在 B-02）、睡衣（应在 B-02）、碗碟（应在 K-01）',
      '箱单外记录 1 条：台灯×1'
    ])
    ok('moving-unpack-missing', 'B-1,书\nB-2,笔\n\n-', ['箱单共 2 项：已找到 0 项，未找到 2 项', '未找到清单：书（应在 B-1）、笔（应在 B-2）', '箱单外记录 0 条：无'])
    ok('moving-unpack-missing', 'B-1,枕头\nB-2,枕头\n\n枕头\n枕头\n枕头', ['箱单共 2 项：已找到 2 项，未找到 0 项', '未找到清单：无', '箱单外记录 1 条：枕头×1'])
    ok('moving-unpack-missing', 'B-1,书\n\n书\n笔\n笔', ['已找到 1 项，未找到 0 项', '箱单外记录 2 条：笔×2'])
    ok('moving-unpack-missing', 'B-1,书\n\n书', ['已找到 1 项，未找到 0 项', '箱单外记录 0 条：无'])
    bad('moving-unpack-missing', 'B-1,书\n\n-\n书', /只能单独占一行/)
    bad('moving-unpack-missing', 'B-1,-\n\n-', /物品不能写 -/)
    bad('moving-unpack-missing', 'B-1,书\nB-1,书\n\n书', /重复/)
    bad('moving-unpack-missing', 'B-1,书\n\n书\n\n笔', /两段/)
    bad('moving-unpack-missing', 'B 1,书\n\n书', /只能包含字母、数字/)
    bad('moving-unpack-missing', rows(301, i => 'B-1,物' + i) + '\n\n-', /箱单最多 300 行/)
    bad('moving-unpack-missing', 'B-1,书\n\n' + rows(601, i => '书'), /已找到记录最多 600 行/)

    ok('moving-unpack-return', sample('moving-unpack-return'), [
      '纸箱：借出 20，已归还 16（完好 14、损坏 2），未还 4，归还率 80%',
      '周转箱：借出 6，已归还 4（完好 4、损坏 0），未还 2，归还率 66.67%',
      '编织袋：借出 5，已归还 5（完好 4、损坏 1），未还 0，归还率 100%',
      '合计：借出 31，已归还 25（完好 22、损坏 3），未还 6，总归还率 80.65%；未清类型：纸箱（未还 4）、周转箱（未还 2）'
    ])
    ok('moving-unpack-return', '纸箱,10,10,1\n周转箱,0,0,0', ['周转箱：借出 0，已归还 0（完好 0、损坏 0），未还 0，归还率 0%', '合计：借出 10，已归还 10（完好 9、损坏 1），未还 0，总归还率 100%；未清类型：无'])
    ok('moving-unpack-return', '其他,0,0,0', ['其他：借出 0，已归还 0（完好 0、损坏 0），未还 0，归还率 0%', '总归还率 0%；未清类型：无'])
    ok('moving-unpack-return', '其他,3,3,0', ['其他：借出 3，已归还 3（完好 3、损坏 0），未还 0，归还率 100%', '未清类型：无'])
    bad('moving-unpack-return', '纸箱,5,6,0', /已归还数量不能大于借出数量/)
    bad('moving-unpack-return', '纸箱,5,4,5', /损坏数量不能超过已归还数量/)
    bad('moving-unpack-return', '纸箱,-1,0,0', /0 到 9999/)
    bad('moving-unpack-return', '纸箱,5.5,0,0', /整数/)
    bad('moving-unpack-return', '纸箱,5,0,0\n纸箱,1,0,0', /重复/)
    bad('moving-unpack-return', '木箱,5,0,0', /纸箱、周转箱、编织袋、其他/)
    bad('moving-unpack-return', rows(21, i => ['纸箱', '周转箱', '编织袋', '其他'][i % 4] + (i >= 4 ? '' : '') + ',1,0,0'), /重复|最多支持 20 行/)

    ok('moving-unpack-putaway', sample('moving-unpack-putaway'), [
      '整体：39 件中已归位 28 件（71.79%）',
      '主卧 已归位 7/9 件（77.78%）；厨房 已归位 1/7 件（14.29%）；书房 已归位 20/23 件（86.96%）',
      '归位率最低：厨房（14.29%）',
      '未归位 3 项 11 件：主卧 睡衣 2 件 → 床头柜；厨房 调料瓶 6 件 → 吊柜；书房 充电线 3 件 → 书桌抽屉'
    ])
    ok('moving-unpack-putaway', '主卧,衣柜,衣服,3,是\n厨房,吊柜,碗,2,是', ['全部 2 项 5 件均已归位（100%），无未归位物品；按房间：主卧 已归位 3/3 件（100%）；厨房 已归位 2/2 件（100%）'])
    ok('moving-unpack-putaway', 'A,处,x,1,是\nA,处,y,1,否\nB,处,z,1,是\nB,处,w,1,否', ['整体：4 件中已归位 2 件（50%）', '归位率最低：A、B（50%）', '未归位 2 项 2 件：A y 1 件 → 处；B w 1 件 → 处'])
    ok('moving-unpack-putaway', 'A,书柜,书,1,是\nA,书柜,笔,1,否\nB,书柜,书,1,是\nB,书柜,笔,1,否', ['整体：4 件中已归位 2 件（50%）', '按房间：A 已归位 1/2 件（50%）；B 已归位 1/2 件（50%）', '归位率最低：A、B（50%）', '未归位 2 项 2 件：A 笔 1 件 → 书柜；B 笔 1 件 → 书柜'])
    bad('moving-unpack-putaway', 'A,处,x,1,是\nA,处,x,1,否', /重复/)
    bad('moving-unpack-putaway', 'A,处,x,1,已放', /只能是：是、否/)
    bad('moving-unpack-putaway', 'A,处,x,0,是', /1 到 99999/)
    bad('moving-unpack-putaway', 'A,' + '处'.repeat(17) + ',x,1,是', /16 个字符/)
    bad('moving-unpack-putaway', rows(201, i => 'A,处,物' + i + ',1,否'), /最多支持 200 行/)

    /* ==================== 五、家庭资产借还与维护记录 ==================== */

    ok('moving-loan-ledger', sample('moving-loan-ledger'), [
      '基准日 2026-07-01：共 5 条记录，未还 2 条（其中未还已逾期 1 条），已还 3 条（逾期归还 1 条、按期归还 2 条）',
      '投影仪（表弟）：未还已逾期，逾期 6 天（借出 2026-06-10，约定 2026-06-25，实际 未还）',
      '电动螺丝刀（邻居老李）：逾期归还，逾期 3 天（借出 2026-05-20，约定 2026-06-05，实际 2026-06-08）',
      '儿童绘本（表妹）：借出中，未逾期（借出 2026-06-28，约定 2026-07-05，实际 未还）',
      '表弟：借入 1 条，当前持有 1 件，逾期记录 1 条',
      '未还物品：投影仪（表弟，逾期 6 天）、儿童绘本（表妹，借出中）'
    ])
    ok('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-01,2026-07-01,-', ['书（甲）：借出中，未逾期', '未还 1 条（其中未还已逾期 0 条）', '未还物品：书（甲，借出中）'])
    ok('moving-loan-ledger', '2026-07-02\n书,甲,2026-06-01,2026-07-01,-', ['书（甲）：未还已逾期，逾期 1 天（借出 2026-06-01，约定 2026-07-01，实际 未还）', '其中未还已逾期 1 条'])
    ok('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-01,2026-06-15,2026-06-15', ['书（甲）：按期归还，未逾期', '已还 1 条（逾期归还 0 条、按期归还 1 条）', '未还物品：无'])
    ok('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-01,2026-06-15,2026-06-16', ['书（甲）：逾期归还，逾期 1 天', '已还 1 条（逾期归还 1 条、按期归还 0 条）', '未还物品：无'])
    ok('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-01,2026-06-15,2026-06-01', ['书（甲）：按期归还，未逾期（借出 2026-06-01，约定 2026-06-15，实际 2026-06-01）'])
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-07-02,2026-07-05,-', /借出日期不能晚于基准日期/)
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-10,2026-06-05,-', /约定归还日期不能早于借出日期/)
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-10,2026-06-25,2026-06-09', /实际归还日期不能早于借出日期/)
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-10,2026-06-25,2026-07-02', /实际归还日期不能晚于基准日期/)
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-02-30,2026-06-25,-', /真实存在/)
    bad('moving-loan-ledger', '2026-07-01\n书,甲,2026-06-01,2026-06-10,-\n书,乙,2026-06-01,2026-06-10,-', /重复/)
    bad('moving-loan-ledger', '2026-07-01', /至少填写一行/)
    bad('moving-loan-ledger', '2026-07-01\n' + rows(101, i => '物' + i + ',甲,2026-06-01,2026-06-10,-'), /行数过多/)

    ok('moving-loan-overlap', sample('moving-loan-overlap'), [
      '发现 2 对借用冲突：1）投影仪：表弟 2026-06-10～2026-06-15 与 小周 2026-06-15～2026-06-18，重叠 2026-06-15 至 2026-06-15（1 天）',
      '2）露营帐篷：小周 2026-06-28～2026-06-30 与 表妹 2026-06-29～2026-07-02，重叠 2026-06-29 至 2026-06-30（2 天）',
      '物品统计：投影仪 3 次借用、1 对冲突；露营帐篷 2 次借用、1 对冲突'
    ])
    ok('moving-loan-overlap', '书,甲,2026-06-01,2026-06-02\n书,乙,2026-06-03,2026-06-04', ['未发现借用日期冲突（共 2 条记录、1 件物品，按闭区间比较）；物品统计：书 2 次借用、0 对冲突'])
    ok('moving-loan-overlap', '书,甲,2026-06-01,2026-06-01\n书,甲,2026-06-01,2026-06-03', ['发现 1 对借用冲突', '重叠 2026-06-01 至 2026-06-01（1 天），同一借用人', '书 2 次借用、1 对冲突'])
    ok('moving-loan-overlap', '书,甲,2026-06-01,2026-06-01\n书,乙,2026-06-01,2026-06-01\n书,丙,2026-06-01,2026-06-01', ['发现 3 对借用冲突', '书 3 次借用、3 对冲突'])
    bad('moving-loan-overlap', '书,甲,2026-06-03,2026-06-02', /结束日期不能早于开始日期/)
    bad('moving-loan-overlap', '书,甲,2026-02-30,2026-03-02', /真实存在/)
    bad('moving-loan-overlap', ',甲,2026-06-01,2026-06-02', /物品不能为空/)
    bad('moving-loan-overlap', '书,,2026-06-01,2026-06-02', /借用人不能为空/)
    bad('moving-loan-overlap', '书,甲,2026-06-01', /应有 4 项/)
    bad('moving-loan-overlap', rows(101, i => '书,甲,2026-06-01,2026-06-02'), /最多支持 100 行/)

    ok('moving-loan-return-check', sample('moving-loan-return-check'), [
      '电动螺丝刀：借出 1，完好归还 0，损坏归还 1，未还 0，归还率 100%，完好率 0%，结论 有损坏',
      '儿童绘本：借出 12，完好归还 9，损坏归还 1，未还 2，归还率 83.33%，完好率 75%，结论 有损坏且未还清',
      '合计：借出 16 件，完好归还 12 件，损坏归还 2 件，未还 2 件，归还率 87.5%，完好率 75%',
      '结论统计：全部完好 3 项、有损坏 1 项、未还清 0 项、有损坏且未还清 1 项、无借出 0 项',
      '有损坏物品：电动螺丝刀、儿童绘本；未结清物品：儿童绘本（未还 2）'
    ])
    ok('moving-loan-return-check', 'a,2,2,0\nb,2,0,0\nc,0,0,0\nd,2,0,1\ne,2,1,1', [
      'a：借出 2，完好归还 2，损坏归还 0，未还 0，归还率 100%，完好率 100%，结论 全部完好',
      'b：借出 2，完好归还 0，损坏归还 0，未还 2，归还率 0%，完好率 0%，结论 未还清',
      'c：借出 0，完好归还 0，损坏归还 0，未还 0，归还率 0%，完好率 0%，结论 无借出',
      'd：借出 2，完好归还 0，损坏归还 1，未还 1，归还率 50%，完好率 0%，结论 有损坏且未还清',
      'e：借出 2，完好归还 1，损坏归还 1，未还 0，归还率 100%，完好率 50%，结论 有损坏',
      '合计：借出 8 件，完好归还 3 件，损坏归还 2 件，未还 3 件，归还率 62.5%，完好率 37.5%',
      '结论统计：全部完好 1 项、有损坏 1 项、未还清 1 项、有损坏且未还清 1 项、无借出 1 项',
      '有损坏物品：d、e；未结清物品：b（未还 2）、d（未还 1）'
    ])
    bad('moving-loan-return-check', '书,2,2,1', /之和不能大于借出数量/)
    bad('moving-loan-return-check', '书,0,1,0', /之和不能大于借出数量/)
    bad('moving-loan-return-check', '书,-1,0,0', /0 到 9999/)
    bad('moving-loan-return-check', '书,2,1.5,0', /整数/)
    bad('moving-loan-return-check', '书,2,1,0\n书,1,1,0', /重复/)
    bad('moving-loan-return-check', rows(51, i => '物' + i + ',1,1,0'), /最多支持 50 行/)

    ok('moving-maint-due', sample('moving-maint-due'), [
      '基准日 2026-07-01：净水器滤芯：上次 2025-11-20，周期 180 天，到期 2026-05-19，已逾期 43 天，状态：已逾期',
      '新风滤网：上次 2025-12-25，周期 180 天，到期 2026-06-23，已逾期 8 天，状态：已逾期',
      '空调滤网：上次 2026-01-10，周期 180 天，到期 2026-07-09，剩余 8 天，状态：30 天内到期',
      '洗衣机槽：上次 2026-04-15，周期 90 天，到期 2026-07-14，剩余 13 天，状态：30 天内到期',
      '冰箱密封条：上次 2026-05-01，周期 365 天，到期 2027-05-01，剩余 304 天，状态：正常',
      '汇总：已逾期 2 项、30 天内到期 2 项、正常 1 项，共 5 项'
    ])
    ok('moving-maint-due', '2026-07-01\n剩30,2026-07-01,30\n剩31,2026-07-01,31\n当天,2026-06-01,30\n昨逾,2026-06-01,29', [
      '昨逾：上次 2026-06-01，周期 29 天，到期 2026-06-30，已逾期 1 天，状态：已逾期',
      '当天：上次 2026-06-01，周期 30 天，到期 2026-07-01，今天到期（剩余 0 天），状态：30 天内到期',
      '剩30：上次 2026-07-01，周期 30 天，到期 2026-07-31，剩余 30 天，状态：30 天内到期',
      '剩31：上次 2026-07-01，周期 31 天，到期 2026-08-01，剩余 31 天，状态：正常',
      '汇总：已逾期 1 项、30 天内到期 2 项、正常 1 项，共 4 项'
    ])
    ok('moving-maint-due', '2025-03-01\n跨闰,2024-02-29,365', ['到期 2025-02-28，已逾期 1 天，状态：已逾期'])
    bad('moving-maint-due', '2026-07-01\n空调,2026-01-01,0', /1 到 3650/)
    bad('moving-maint-due', '2026-07-01\n空调,2026-01-01,3651', /1 到 3650/)
    bad('moving-maint-due', '2026-07-01\n空调,2026-01-01,30.5', /整数/)
    bad('moving-maint-due', '2026-07-01\n空调,2026-01-01,30\n空调,2026-01-01,30', /重复/)
    bad('moving-maint-due', '2026-07-01\n空调,2026-02-30,30', /真实存在/)
    bad('moving-maint-due', '2026-07-01', /至少填写一行/)
    bad('moving-maint-due', '2026-07-01\n' + rows(101, i => '资产' + i + ',2026-01-01,30'), /行数过多/)

    ok('moving-warranty-expiry', sample('moving-warranty-expiry'), [
      '基准日 2026-07-01：扫地机器人：购买 2025-03-10，保修 12 个月，到期 2026-03-10，已过保 113 天，状态：已过保',
      '空气炸锅：购买 2026-01-31，保修 5 个月，到期 2026-06-30，已过保 1 天，状态：已过保',
      '冰箱：购买 2023-07-15，保修 36 个月，到期 2026-07-15，剩余 14 天，状态：30 天内到期',
      '电视：购买 2025-01-31，保修 18 个月，到期 2026-07-31，剩余 30 天，状态：30 天内到期',
      '洗衣机：购买 2024-08-01，保修 24 个月，到期 2026-08-01，剩余 31 天，状态：保修中',
      '汇总：已过保 2 项、30 天内到期 2 项、保修中 1 项，共 5 项'
    ])
    ok('moving-warranty-expiry', '2024-03-01\n闰月,2024-01-31,1', ['闰月：购买 2024-01-31，保修 1 个月，到期 2024-02-29，已过保 1 天，状态：已过保'])
    ok('moving-warranty-expiry', '2023-03-01\n平月,2023-01-31,1', ['平月：购买 2023-01-31，保修 1 个月，到期 2023-02-28，已过保 1 天，状态：已过保'])
    ok('moving-warranty-expiry', '2024-02-29\n到期日,2024-01-31,1', ['到期 2024-02-29，今天到期（剩余 0 天），状态：30 天内到期', '汇总：已过保 0 项、30 天内到期 1 项、保修中 0 项，共 1 项'])
    ok('moving-warranty-expiry', '2026-07-01\n隔日,2026-07-01,1', ['到期 2026-08-01，剩余 31 天，状态：保修中'])
    ok('moving-warranty-expiry', '2026-07-31\n今买今保,2026-07-31,1', ['到期 2026-08-31，剩余 31 天，状态：保修中'])
    bad('moving-warranty-expiry', '2026-07-01\n电视,2026-07-02,12', /购买日期不能晚于基准日期/)
    bad('moving-warranty-expiry', '2026-07-01\n电视,2025-07-01,0', /1 到 600/)
    bad('moving-warranty-expiry', '2026-07-01\n电视,2025-07-01,601', /1 到 600/)
    bad('moving-warranty-expiry', '2026-07-01\n电视,2025-07-01,12.5', /整数/)
    bad('moving-warranty-expiry', '2026-07-01\n电视,2025-07-01,12\n电视,2025-07-02,12', /重复/)
    bad('moving-warranty-expiry', '2026-07-01\n电视,2025-02-30,12', /真实存在/)
    bad('moving-warranty-expiry', '2026-07-01', /至少填写一行/)
    bad('moving-warranty-expiry', '2026-07-01\n' + rows(101, i => '资产' + i + ',2025-07-01,12'), /行数过多/)

    ok('moving-maint-cost-summary', sample('moving-maint-cost-summary'), [
      '共 6 次维修，总费用 1110.00 元',
      '冰箱 2 次/430.00 元（平均 215.00 元/次，最近 2026-05-03）',
      '洗衣机 1 次/420.00 元（平均 420.00 元/次，最近 2026-02-20）',
      '按类别：家电 850.00 元（76.58%）、水电 200.00 元（18.02%）、家具 60.00 元（5.41%）',
      '费用最高资产：冰箱（430.00 元）',
      '金额最高单次：洗衣机 2026-02-20（家电）420.00 元'
    ])
    ok('moving-maint-cost-summary', '电视,2026-01-01,家电,0\n冰箱,2026-02-01,家电,0', ['共 2 次维修，总费用 0.00 元', '按类别：家电 0.00 元（0%）', '费用最高资产：电视、冰箱（各 0.00 元）', '金额最高单次：电视 2026-01-01（家电）0.00 元'])
    ok('moving-maint-cost-summary', 'A,2026-01-01,家电,100\nB,2026-02-01,家电,100\nC,2026-03-01,家电,50', ['费用最高资产：A、B（各 100.00 元）', '金额最高单次：A 2026-01-01（家电）100.00 元'])
    ok('moving-maint-cost-summary', '冰箱,2026-01-01,家电,100\n冰箱,2026-03-01,家电,200\n冰箱,2026-02-01,家电,50', ['冰箱 3 次/350.00 元（平均 116.67 元/次，最近 2026-03-01）'])
    bad('moving-maint-cost-summary', '冰箱,2026-01-01,家电,-1', /不能为负数/)
    bad('moving-maint-cost-summary', '冰箱,2026-01-01,家电,1.234', /最多保留两位小数/)
    bad('moving-maint-cost-summary', '冰箱,2026-02-30,家电,10', /真实存在/)
    bad('moving-maint-cost-summary', '冰箱,2026-01-01,,10', /维修类别不能为空/)
    bad('moving-maint-cost-summary', '冰箱,2026-01-01,家用电器维修保养费,10', /8 个字符/)
    bad('moving-maint-cost-summary', rows(201, i => '资产' + i + ',2026-01-01,家电,10'), /最多支持 200 行/)

    ok('moving-maint-interval', sample('moving-maint-interval'), [
      '冰箱：3 次，间隔 217、170 天（平均 193.5 天，最长 217 天，最短 170 天），2025-01-10 至 2026-02-01',
      '洗衣机：2 次，间隔 365 天（平均 365.0 天，最长 365 天，最短 365 天），2025-03-05 至 2026-03-05',
      '空气炸锅：1 次（2026-05-01），样本不足，无法计算间隔',
      '平均间隔最长：洗衣机（365.0 天，1 条间隔）'
    ])
    ok('moving-maint-interval', 'A,2026-01-10\nA,2026-01-01\nA,2026-01-01', ['A：3 次，间隔 0、9 天（平均 4.5 天，最长 9 天，最短 0 天），2026-01-01 至 2026-01-10'])
    ok('moving-maint-interval', 'A,2026-01-01\nA,2026-01-11\nB,2026-02-01\nB,2026-02-11', ['平均间隔最长：A（10.0 天，1 条间隔）、B（10.0 天，1 条间隔）'])
    ok('moving-maint-interval', 'A,2026-01-01\nB,2026-02-01', ['A：1 次（2026-01-01），样本不足，无法计算间隔；B：1 次（2026-02-01），样本不足，无法计算间隔；所有资产均只有 1 次维修记录，无法比较平均间隔'])
    bad('moving-maint-interval', 'A,2026-02-30', /真实存在/)
    bad('moving-maint-interval', ',2026-01-01', /资产不能为空/)
    bad('moving-maint-interval', 'A,2026-01-01,多', /应有 2 项/)
    bad('moving-maint-interval', rows(201, i => 'A,2026-01-01'), /最多支持 200 行/)

    ok('moving-maint-calendar', sample('moving-maint-calendar'), [
      '基准日 2026-07-01 至 2027-07-01（12 个月）共 8 次保养：2026-07-10（基准日后 9 天）空调滤网；2026-07-15（基准日后 14 天）洗衣机槽；2026-10-15（基准日后 106 天）洗衣机槽；2027-01-10（基准日后 193 天）空调滤网；2027-01-15（基准日后 198 天）洗衣机槽；2027-04-15（基准日后 288 天）洗衣机槽；2027-05-01（基准日后 304 天）冰箱密封条；2027-05-20（基准日后 323 天）净水器滤芯',
      '按资产：空调滤网 2 次、净水器滤芯 1 次、洗衣机槽 4 次、冰箱密封条 1 次'
    ])
    ok('moving-maint-calendar', '2024-02-01\n月末,2024-01-31,1', [
      '基准日 2024-02-01 至 2025-02-01（12 个月）共 12 次保养',
      '2024-02-29（基准日后 28 天）月末', '2024-03-31（基准日后 59 天）月末', '2024-04-30（基准日后 89 天）月末', '2024-05-31（基准日后 120 天）月末',
      '2025-01-31（基准日后 365 天）月末', '按资产：月末 12 次'
    ])
    const endCheck = ok('moving-maint-calendar', '2024-02-01\n月末,2024-01-31,1', ['共 12 次保养'])
    record(endCheck != null && endCheck.indexOf('2024-03-29') < 0 && endCheck.indexOf('2024-04-29') < 0, '月末顺延不应从上次顺延日再滚动（2024-03-29/04-29 不应出现）')
    ok('moving-maint-calendar', '2026-07-01\n今天,2026-07-01,12\n窗外,2027-07-02,24', [
      '共 2 次保养：2026-07-01（基准日当天）今天；2027-07-01（基准日后 365 天）今天',
      '按资产：今天 2 次、窗外 0 次'
    ])
    ok('moving-maint-calendar', '2026-07-01\n远期,2020-01-01,24', ['基准日 2026-07-01 起 12 个月内（至 2027-07-01）没有需要保养的资产（共检查 1 项）。'])
    ok('moving-maint-calendar', '2026-07-01\n单次,2027-07-01,24', ['共 1 次保养：2027-07-01（基准日后 365 天）单次', '单次 1 次'])
    bad('moving-maint-calendar', '2026-07-01\n空调,2026-01-10,0', /1 到 24/)
    bad('moving-maint-calendar', '2026-07-01\n空调,2026-01-10,25', /1 到 24/)
    bad('moving-maint-calendar', '2026-07-01\n空调,2026-01-10,6.5', /整数/)
    bad('moving-maint-calendar', '2026-07-01\n空调,2026-01-10,6\n空调,2026-02-10,6', /重复/)
    bad('moving-maint-calendar', '2026-07-01\n空调,2026-02-30,6', /真实存在/)
    bad('moving-maint-calendar', '2026-07-01', /至少填写一行/)
    bad('moving-maint-calendar', '2026-07-01\n' + rows(51, i => '资产' + i + ',2026-01-10,6'), /行数过多/)

    console.log('\n自测完成：' + passed + ' 通过，' + failed + ' 失败（' + TESTS.length + ' 个工具；示例、边界与中文错误校验）')
    if (failed) process.exitCode = 1
  }
})();
