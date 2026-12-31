/* decision.js — 多指标决策、赋权、评价与排序（20 项，cat=data，id=mcd-*）
 * 依赖 data.js 的全局 add(id, 分类, 名称, 参数说明, 示例, 动作表)；经典脚本 IIFE。
 * 输入为逗号、中文逗号或 Tab 分隔的表格文本。
 */
;(()=>{
  const CAT = 'data'
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
  const FRAC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:\/(?:\d+\.?\d*|\.\d+))?$/

  function fail(msg) { throw Error(msg) }

  function num(token, label) {
    const s = String(token ?? '').trim()
    if (!NUM_RE.test(s) || !Number.isFinite(+s)) fail(label + '不是有效数字')
    return +s
  }

  function matNum(token, label) {
    const s = String(token ?? '').trim()
    if (!FRAC_RE.test(s)) fail(label + '不是有效数字（可用分数如 1/3）')
    const [a, b] = s.split('/')
    if (b !== undefined && +b === 0) fail(label + '的分母不能为 0')
    const v = b === undefined ? +a : +a / +b
    if (!Number.isFinite(v)) fail(label + '不是有效数字')
    return v
  }

  function gn(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围')
    return String(Number(x.toPrecision(12)))
  }

  function fx(x, d = 4) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围')
    const s = x.toFixed(d)
    return /^-0(?:\.0+)?$/.test(s) ? s.slice(1) : s
  }

  function cells(line) {
    const s = line.trim()
    return (s.includes('\t') ? s.split('\t') : s.split(/[,，]/)).map(x => x.trim())
  }

  function textLines(text, max) {
    if (typeof text !== 'string') fail('请输入文本')
    const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    if (s.length > max) fail('输入过长，请限制在 ' + max + ' 个字符以内')
    const ls = s.split('\n').map(x => x.trim()).filter(x => x)
    if (!ls.length) fail('输入为空，请粘贴表格数据')
    return ls
  }

  function table(rows) {
    return rows.map(r => r.map(v => String(v ?? '')).join('\t')).join('\n')
  }

  /* ---------- 通用解析与算法辅助 ---------- */

  const DIR = new Map([
    ['效益', 1], ['效益型', 1], ['正向', 1], ['正向型', 1], ['高', 1], ['极大', 1], ['+', 1], ['max', 1], ['benefit', 1],
    ['成本', -1], ['成本型', -1], ['逆向', -1], ['逆向型', -1], ['低', -1], ['极小', -1], ['-', -1], ['min', -1], ['cost', -1],
  ])

  function dirOf(token, label) {
    const v = DIR.get(String(token ?? '').trim().toLowerCase())
    if (v === undefined) fail(label + '的方向须为「效益/成本」（或「高/低」）')
    return v
  }

  function weightList(vals, where) {
    const raw = vals.map((x, j) => {
      const v = num(x, where + '第 ' + (j + 2) + ' 个权重')
      if (v < 0) fail(where + '权重不能为负')
      if (v > 1e6) fail(where + '权重不能超过 1e6')
      return v
    })
    const sum = raw.reduce((a, b) => a + b, 0)
    if (!(sum > 0)) fail(where + '权重之和必须大于 0')
    return raw.map(v => v / sum)
  }

  // 决策矩阵：首行「方案,指标…」，可选「方向,…」「权重,…」行，随后为方案数据行
  function parseDecision(text, weightMode = 'optional') {
    const ls = textLines(text, 300000)
    const head = cells(ls[0])
    if (head.length < 3 || head.length > 31) fail('首行应为「方案,指标1,指标2,…」，指标数须在 2~30 之间')
    if (!head[0]) fail('首行第一格应为「方案」等标识')
    const cols = head.slice(1)
    if (cols.some(c => !c)) fail('指标名称不能为空')
    if (new Set(cols).size !== cols.length) fail('指标名称不能重复')
    const n = cols.length, names = [], X = []
    let dirs = null, W = null
    for (let li = 1; li < ls.length; li++) {
      const cs = cells(ls[li]), key = cs[0], ln = '第 ' + (li + 1) + ' 行'
      if (cs.length !== head.length) fail(ln + '有 ' + cs.length + ' 列，应为 ' + head.length + ' 列')
      if (key === '方向' || key === '类型') {
        if (dirs) fail('方向行只能出现一次')
        dirs = cs.slice(1).map((x, j) => dirOf(x, ln + '第 ' + (j + 2) + ' 列'))
      } else if (key === '权重') {
        if (weightMode === 'forbid') fail('该工具不使用权重行，请删除权重行')
        if (W) fail('权重行只能出现一次')
        W = weightList(cs.slice(1), ln)
      } else {
        if (!key) fail(ln + '缺少方案名称')
        if (names.includes(key)) fail('方案名称重复：' + key)
        if (names.length >= 200) fail('方案数不能超过 200 个')
        names.push(key)
        X.push(cs.slice(1).map((x, j) => {
          const v = num(x, ln + '「' + key + '」的「' + cols[j] + '」')
          if (Math.abs(v) > 1e12) fail(ln + '「' + key + '」的「' + cols[j] + '」超出 ±1e12 范围')
          return v
        }))
      }
    }
    if (names.length < 2) fail('至少需要 2 个方案（数据行）')
    if (weightMode === 'required' && !W) fail('缺少权重行，例如「权重,0.4,0.3,0.3」')
    if (!dirs) dirs = new Array(n).fill(1)
    if (!W) W = new Array(n).fill(1 / n)
    return { label: head[0], cols, dirs, W, names, X }
  }

  // 方阵：纯数字方阵、无角标表头方阵，或「指标,a,b…」表头加行名的方阵
  function parseSquare(text, maxN) {
    const ls = textLines(text, 100000)
    if (ls.length < 2) fail('矩阵至少需要 2 行')
    const first = cells(ls[0])
    let n, labels, data
    if (first.every(x => FRAC_RE.test(x))) {
      n = first.length
      labels = Array.from({ length: n }, (_, i) => '指标' + (i + 1))
      data = ls.map((line, i) => ({ cs: cells(line), li: i + 1 }))
    } else {
      const second = cells(ls[1])
      if (second.length === first.length && !FRAC_RE.test(second[0])) {
        labels = first.slice(1)
        n = labels.length
        data = ls.slice(1).map((line, i) => {
          const cs = cells(line), li = i + 2
          if (cs.length !== n + 1) fail('第 ' + li + ' 行应有名称加 ' + n + ' 个数值，共 ' + (n + 1) + ' 列')
          if (!cs[0]) fail('第 ' + li + ' 行缺少名称')
          return { cs: cs.slice(1), li }
        })
      } else {
        labels = first
        n = labels.length
        data = ls.slice(1).map((line, i) => ({ cs: cells(line), li: i + 2 }))
      }
    }
    if (n < 2) fail('矩阵阶数至少为 2')
    if (n > maxN) fail('矩阵阶数不能超过 ' + maxN)
    if (labels.some(x => !x)) fail('名称不能为空')
    if (new Set(labels).size !== labels.length) fail('名称不能重复')
    if (data.length !== n) fail('应为 ' + n + ' 行 × ' + n + ' 列的方阵，实际数据有 ' + data.length + ' 行')
    const A = data.map(({ cs, li }) => {
      if (cs.length !== n) fail('第 ' + li + ' 行应有 ' + n + ' 个数值，实际 ' + cs.length + ' 列')
      return cs.map((x, j) => matNum(x, '第 ' + li + ' 行第 ' + (j + 1) + ' 列'))
    })
    return { labels, A }
  }

  // 名次矩阵：1 为最优；可按需带「权重,…」行
  function parseRankMatrix(text, opt) {
    const ls = textLines(text, 100000)
    const head = cells(ls[0]), k = head.length - 1
    if (k < opt.minCols || k > opt.maxCols) fail(opt.colName + '数量须在 ' + opt.minCols + '~' + opt.maxCols + ' 之间')
    if (!head[0]) fail('首行第一格应为「方案」等标识')
    const cols = head.slice(1)
    if (cols.some(c => !c)) fail(opt.colName + '名称不能为空')
    if (new Set(cols).size !== cols.length) fail(opt.colName + '名称不能重复')
    const names = [], R = []
    let W = null
    for (let li = 1; li < ls.length; li++) {
      const cs = cells(ls[li]), key = cs[0], ln = '第 ' + (li + 1) + ' 行'
      if (cs.length !== head.length) fail(ln + '有 ' + cs.length + ' 列，应为 ' + head.length + ' 列')
      if (key === '权重' && opt.weights) {
        if (W) fail('权重行只能出现一次')
        W = weightList(cs.slice(1), ln)
      } else {
        if (key === '权重') fail('该工具不使用权重行，请删除权重行')
        if (!key) fail(ln + '缺少方案名称')
        if (names.includes(key)) fail('方案名称重复：' + key)
        if (names.length >= opt.maxAlt) fail('方案数不能超过 ' + opt.maxAlt + ' 个')
        names.push(key)
        R.push(cs.slice(1).map((x, j) => {
          const v = num(x, ln + '「' + key + '」的「' + cols[j] + '」')
          if (!Number.isInteger(v) || v < 1) fail(ln + '「' + key + '」的「' + cols[j] + '」名次须为正整数')
          return v
        }))
      }
    }
    if (names.length < 2) fail('至少需要 2 个方案（数据行）')
    const m = names.length
    for (let i = 0; i < m; i++) for (let j = 0; j < k; j++) {
      if (R[i][j] > m) fail('方案「' + names[i] + '」的「' + cols[j] + '」名次为 ' + R[i][j] + '，须在 1~' + m + ' 之间')
    }
    if (!W) W = new Array(k).fill(1 / k)
    return { label: head[0], cols, names, R, W }
  }

  // 按方向极差标准化到 [0,1]（效益越大越好，成本越小越好；常量列取 0）
  function minmax(d) {
    const m = d.names.length, n = d.cols.length
    const stats = [], R = d.X.map(() => new Array(n).fill(0))
    for (let j = 0; j < n; j++) {
      let lo = Infinity, hi = -Infinity
      for (let i = 0; i < m; i++) { lo = Math.min(lo, d.X[i][j]); hi = Math.max(hi, d.X[i][j]) }
      stats.push({ lo, hi })
      if (hi > lo) for (let i = 0; i < m; i++) {
        R[i][j] = d.dirs[j] > 0 ? (d.X[i][j] - lo) / (hi - lo) : (hi - d.X[i][j]) / (hi - lo)
      }
    }
    return { R, stats }
  }

  function orderOf(values, desc) {
    if (!values.every(Number.isFinite)) fail('计算结果超出可计算范围')
    const idx = values.map((_, i) => i).sort((a, b) => (desc ? values[b] - values[a] : values[a] - values[b]) || a - b)
    const rank = new Array(values.length)
    for (let k = 0; k < idx.length; k++) {
      if (!k) { rank[idx[k]] = 1; continue }
      const a = values[idx[k - 1]], b = values[idx[k]]
      rank[idx[k]] = Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b)) ? rank[idx[k - 1]] : k + 1
    }
    return { idx, rank }
  }

  function rankRows(values, names, desc, tail) {
    const { idx, rank } = orderOf(values, desc)
    return idx.map(i => [String(rank[i]), names[i], ...tail(i)])
  }

  function inverse(M) {
    const n = M.length
    const a = M.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)])
    for (let c = 0; c < n; c++) {
      let p = c
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
      if (Math.abs(a[p][c]) < 1e-13) fail('矩阵奇异（归一化后谱半径达到 1），请调整直接影响矩阵')
      ;[a[c], a[p]] = [a[p], a[c]]
      const pv = a[c][c]
      for (let k = c; k < 2 * n; k++) a[c][k] /= pv
      for (let r = 0; r < n; r++) if (r !== c) {
        const f = a[r][c]
        if (f !== 0) for (let k = c; k < 2 * n; k++) a[r][k] -= f * a[c][k]
      }
    }
    return a.map(row => row.slice(n))
  }

  /* ---------- 示例数据 ---------- */
  const DEMO = '方案,价格,质量,交期\n方向,成本,效益,效益\nA,80,90,70\nB,65,82,85\nC,72,75,95'
  const DEMO_W = '方案,价格,质量,交期\n方向,成本,效益,效益\n权重,0.4,0.3,0.3\nA,80,90,70\nB,65,82,85\nC,72,75,95'

  /* ---------- 1. 熵权法 ---------- */
  add('mcd-entropy', CAT, '熵权法赋权',
    '用信息熵计算客观权重；首行「方案,指标1,指标2,…」，可选「方向,效益/成本,…」行；先按方向极差标准化并平移 0.0001，指标 2~30 个、方案 2~200 个',
    DEMO, {
      '计算': s => {
        const d = parseDecision(s, 'forbid'), { R } = minmax(d)
        const m = d.names.length, n = d.cols.length, SHIFT = 1e-4
        const E = [], D = [], W = new Array(n)
        let sumD = 0
        for (let j = 0; j < n; j++) {
          let sy = 0
          for (let i = 0; i < m; i++) sy += R[i][j] + SHIFT
          let e = 0
          for (let i = 0; i < m; i++) { const p = (R[i][j] + SHIFT) / sy; e -= p * Math.log(p) }
          e /= Math.log(m)
          const dg = Math.max(0, 1 - e)
          E.push(Math.min(1, e)); D.push(dg); sumD += dg
        }
        if (!(sumD > 1e-12)) fail('各指标取值无差异，熵权无法确定')
        for (let j = 0; j < n; j++) W[j] = D[j] / sumD
        return table([['指标', '信息熵', '差异系数', '权重'],
          ...d.cols.map((c, j) => [c, fx(E[j], 4), fx(D[j], 4), fx(W[j], 4)])])
      }
    })

  /* ---------- 2. CRITIC 赋权法 ---------- */
  add('mcd-critic', CAT, 'CRITIC 赋权法',
    '按方向极差标准化后，以对比强度（总体标准差）与冲突性（1−相关系数）之积定权；首行「方案,指标…」，可选「方向,…」行；指标 2~30 个、方案 2~200 个',
    DEMO, {
      '计算': s => {
        const d = parseDecision(s, 'forbid'), { R } = minmax(d)
        const m = d.names.length, n = d.cols.length
        const sd = [], mean = []
        for (let j = 0; j < n; j++) {
          let mu = 0
          for (let i = 0; i < m; i++) mu += R[i][j]
          mu /= m
          let v = 0
          for (let i = 0; i < m; i++) v += (R[i][j] - mu) ** 2
          mean.push(mu); sd.push(Math.sqrt(v / m))
        }
        const active = sd.map(v => v > 1e-15)
        const C = new Array(n).fill(0), conflict = new Array(n).fill(0)
        let sumC = 0
        for (let j = 0; j < n; j++) {
          if (!active[j]) continue
          let cnt = 0
          for (let k = 0; k < n; k++) {
            if (k === j || !active[k]) continue
            let cov = 0, vx = 0, vy = 0
            for (let i = 0; i < m; i++) {
              const dx = R[i][j] - mean[j], dy = R[i][k] - mean[k]
              cov += dx * dy; vx += dx * dx; vy += dy * dy
            }
            const r = Math.max(-1, Math.min(1, cov / Math.sqrt(vx * vy)))
            conflict[j] += 1 - r; cnt++
          }
          if (!cnt) conflict[j] = 1
          C[j] = sd[j] * conflict[j]; sumC += C[j]
        }
        if (!(sumC > 1e-12)) fail('指标无差异或完全正相关，无法确定权重')
        return table([['指标', '标准差', '冲突性', '信息量', '权重'],
          ...d.cols.map((c, j) => [c, fx(sd[j], 4), fx(conflict[j], 4), fx(C[j], 4), fx(C[j] / sumC, 4)])])
      }
    })

  /* ---------- 3. 变异系数法 ---------- */
  add('mcd-cv', CAT, '变异系数法赋权',
    '先按方向极差标准化，再以 标准差/总体均值 定权；首行「方案,指标…」，可选「方向,…」行；指标 2~30 个、方案 2~200 个',
    DEMO, {
      '计算': s => {
        const d = parseDecision(s, 'forbid'), { R } = minmax(d)
        const m = d.names.length, n = d.cols.length, mu = [], sd = [], cv = []
        let sum = 0
        for (let j = 0; j < n; j++) {
          let a = 0
          for (let i = 0; i < m; i++) a += R[i][j]
          a /= m
          let v = 0
          for (let i = 0; i < m; i++) v += (R[i][j] - a) ** 2
          const b = Math.sqrt(v / m), c = a > 1e-15 ? b / a : 0
          mu.push(a); sd.push(b); cv.push(c); sum += c
        }
        if (!(sum > 1e-12)) fail('所有指标均为常量，无法确定权重')
        return table([['指标', '均值', '标准差', '变异系数', '权重'],
          ...d.cols.map((c, j) => [c, fx(mu[j], 4), fx(sd[j], 4), fx(cv[j], 4), fx(cv[j] / sum, 4)])])
      }
    })

  /* ---------- 4. AHP 层次分析法 ---------- */
  add('mcd-ahp', CAT, 'AHP 层次分析法',
    '正互反判断矩阵求权重并做一致性检验；可写分数如 1/3，含表头与行名或纯数字方阵；阶数 2~15、元素 1e-6~1e6，CR ≤ 0.1 视为通过',
    '指标,价格,质量,交期\n价格,1,2,5\n质量,1/2,1,3\n交期,1/5,1/3,1', {
      '计算': s => {
        const { labels, A } = parseSquare(s, 15), n = A.length
        const RI = [0, 0, 0, 0.52, 0.89, 1.12, 1.26, 1.36, 1.41, 1.46, 1.49, 1.52, 1.54, 1.56, 1.58, 1.59]
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          const v = A[i][j], where = '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'
          if (i === j && Math.abs(v - 1) > 1e-6) fail('判断矩阵主对角线元素须为 1（' + where + '为 ' + gn(v) + '）')
          if (!(v > 0)) fail('判断矩阵元素必须大于 0（' + where + '）')
          if (v > 1e6 || v < 1e-6) fail('判断矩阵元素须在 1e-6~1e6 之间（' + where + '）')
        }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          if (Math.abs(A[i][j] * A[j][i] - 1) > 1e-6) fail('判断矩阵须为正互反矩阵：第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列与对称位置元素之积应为 1')
        }
        // 对数几何均值作初值，幂法迭代求主特征向量
        let logs = A.map(row => row.reduce((a, v) => a + Math.log(v), 0) / n)
        const mx = Math.max(...logs)
        let w = logs.map(l => Math.exp(l - mx))
        let sw = w.reduce((a, b) => a + b, 0)
        w = w.map(v => v / sw)
        for (let it = 0; it < 1000; it++) {
          const u = A.map(row => row.reduce((a, v, j) => a + v * w[j], 0)), su = u.reduce((a, b) => a + b, 0)
          const nw = u.map(v => v / su)
          const diff = Math.max(...nw.map((v, i) => Math.abs(v - w[i])))
          w = nw
          if (diff < 1e-15) break
        }
        const Aw = A.map(row => row.reduce((a, v, j) => a + v * w[j], 0))
        const lam = Aw.reduce((a, v, i) => a + v / w[i], 0) / n
        const ci = Math.max(0, (lam - n) / (n - 1)), ri = RI[n], cr = ri > 0 ? ci / ri : 0
        const verdict = cr <= 0.1 ? '一致性检验通过（CR ≤ 0.1）' : '一致性检验未通过（CR > 0.1，请调整判断矩阵）'
        return table([['指标', '权重'], ...labels.map((l, i) => [l, fx(w[i], 4)])]) + '\n' +
          '最大特征根 λmax=' + fx(lam, 4) + '，CI=' + fx(ci, 4) + '，RI=' + fx(ri, 2) + '，CR=' + fx(cr, 4) + '，' + verdict
      }
    })

  /* ---------- 5. 环比评分法（G1） ---------- */
  add('mcd-g1', CAT, '环比评分法（G1）',
    '按重要性从高到低排列，输入相邻权重比 w1/w2,w2/w3,…（逗号或换行分隔）；指标 2~20 个，比值 0.01~100',
    '1.4,1.2,1.1', {
      '计算': s => {
        if (typeof s !== 'string') fail('请输入文本')
        if (s.length > 10000) fail('输入过长，请限制在 10000 个字符以内')
        const raw = s.replace(/^\uFEFF/, '').split(/[\s,，、;；]+/).filter(x => x)
        if (!raw.length) fail('输入为空，请输入相邻权重比，如 1.4,1.2,1.1')
        if (raw.length > 19) fail('相邻比值须为 1~19 个（对应 2~20 个指标）')
        const ratios = raw.map((x, i) => {
          const v = num(x, '第 ' + (i + 1) + ' 个比值')
          if (v < 0.01 || v > 100) fail('相邻比值须在 0.01~100 之间')
          return v
        })
        const n = ratios.length + 1, rel = new Array(n)
        rel[n - 1] = 1
        for (let i = n - 2; i >= 0; i--) rel[i] = ratios[i] * rel[i + 1]
        if (!rel.every(Number.isFinite)) fail('比值过大，计算结果超出范围')
        const sum = rel.reduce((a, b) => a + b, 0)
        return table([['指标', '相对权重', '归一化权重'],
          ...rel.map((v, i) => ['指标' + (i + 1), fx(v, 4), fx(v / sum, 4)])])
      }
    })

  /* ---------- 6. 主客观组合赋权 ---------- */
  add('mcd-combine', CAT, '主客观组合赋权',
    '首行可选「指标,名称…」，再填「主观,…」「客观,…」两行权重及可选「系数,α」行（默认 0.5）；组合权重 = α×主观 + (1−α)×客观，各行先归一化；2~30 个指标',
    '指标,价格,质量,交期,服务\n主观,0.4,0.3,0.2,0.1\n客观,0.2,0.3,0.35,0.15\n系数,0.6', {
      '计算': s => {
        const ls = textLines(s, 100000)
        let names = null, sub = null, obj = null, alpha = null, n = null
        for (let li = 0; li < ls.length; li++) {
          const cs = cells(ls[li]), key = cs[0], ln = '第 ' + (li + 1) + ' 行'
          if (key === '指标' || key === '名称') {
            if (li !== 0) fail('表头「指标,…」应位于首行')
            names = cs.slice(1)
            if (names.length < 2 || names.length > 30) fail('指标数须在 2~30 之间')
            if (names.some(x => !x)) fail('指标名称不能为空')
            if (new Set(names).size !== names.length) fail('指标名称不能重复')
            n = names.length
          } else if (key === '主观' || key === '客观') {
            if (key === '主观' ? sub : obj) fail(ln + '重复：' + key)
            const vals = cs.slice(1)
            if (vals.length < 2 || vals.length > 30) fail(key + '权重个数须在 2~30 之间')
            if (n !== null && vals.length !== n) fail(key + '权重个数（' + vals.length + '）应与指标数（' + n + '）相同')
            if (n === null) n = vals.length
            const w = weightList(vals, key)
            if (key === '主观') sub = w; else obj = w
          } else if (key === '系数' || key === 'α' || key === 'alpha') {
            if (alpha !== null) fail('系数行只能出现一次')
            if (cs.length !== 2) fail('系数行格式为「系数,0.5」')
            alpha = num(cs[1], '系数')
            if (alpha < 0 || alpha > 1) fail('系数须在 0~1 之间')
          } else fail(ln + '无法识别：' + key + '（应为 指标/主观/客观/系数）')
        }
        if (!sub || !obj) fail('缺少「主观,…」或「客观,…」权重行')
        if (obj.length !== sub.length) fail('主观与客观权重个数不同')
        if (n === null) n = sub.length
        if (!names) names = Array.from({ length: n }, (_, i) => '指标' + (i + 1))
        if (alpha === null) alpha = 0.5
        const W = sub.map((v, i) => alpha * v + (1 - alpha) * obj[i])
        return table([['指标', '主观权重', '客观权重', '组合权重'],
          ...names.map((nm, i) => [nm, fx(sub[i], 4), fx(obj[i], 4), fx(W[i], 4)])]) + '\n' +
          '组合系数 α=' + fx(alpha, 4) + '（组合权重 = α×主观归一化权重 + (1-α)×客观归一化权重）'
      }
    })

  /* ---------- 7. 权重归一化校验 ---------- */
  add('mcd-weight-norm', CAT, '权重归一化校验',
    '把非负权重归一化并给出占比；支持「指标,权重」两列表格或单行「0.35,0.25,0.2,0.2」；2~30 个指标，权重 0~1e6',
    '指标,权重\n价格,35\n质量,25\n交期,20\n服务,20', {
      '计算': s => {
        const ls = textLines(s, 50000), names = [], vals = []
        const one = ls.length === 1 ? cells(ls[0]) : null
        if (one && one.length >= 2 && one.every(x => NUM_RE.test(x))) {
          if (one.length > 30) fail('指标数须在 2~30 之间')
          one.forEach((x, i) => { names.push('指标' + (i + 1)); vals.push(x) })
        } else {
          let start = 0
          const first = cells(ls[0])
          if (first.length === 2 && !NUM_RE.test(first[1])) start = 1
          for (let li = start; li < ls.length; li++) {
            const cs = cells(ls[li]), ln = '第 ' + (li + 1) + ' 行'
            if (cs.length !== 2) fail(ln + '应为「指标,权重」两列')
            if (!cs[0]) fail(ln + '缺少指标名称')
            if (names.includes(cs[0])) fail('指标名称重复：' + cs[0])
            if (names.length >= 30) fail('指标数须在 2~30 之间')
            names.push(cs[0]); vals.push(cs[1])
          }
          if (names.length < 2) fail('至少需要 2 个指标，格式为「指标,权重」')
        }
        const raw = vals.map((x, i) => {
          const v = num(x, '「' + names[i] + '」的权重')
          if (v < 0) fail('权重不能为负')
          if (v > 1e6) fail('权重不能超过 1e6')
          return v
        })
        const sum = raw.reduce((a, b) => a + b, 0)
        if (!(sum > 0)) fail('权重之和必须大于 0')
        return table([['指标', '原始权重', '归一化权重', '占比'],
          ...names.map((nm, i) => [nm, fx(raw[i], 4), fx(raw[i] / sum, 4), fx(raw[i] / sum * 100, 2) + '%'])]) + '\n' +
          '原始合计：' + gn(sum) + '；归一化后合计：1'
      }
    })

  /* ---------- 8. 指标标准化 ---------- */
  add('mcd-standardize', CAT, '指标标准化',
    '决策矩阵按方向标准化：极差、Z-score 或向量归一化；首行「方案,指标…」，可选「方向,效益/成本,…」行；常量列输出 0；指标 2~30 个、方案 2~200 个',
    DEMO, {
      '极差标准化': s => standardize(s, 'minmax'),
      'Z-score 标准化': s => standardize(s, 'z'),
      '向量归一化': s => standardize(s, 'vector'),
    })

  function standardize(s, kind) {
    const d = parseDecision(s, 'forbid'), { cols, names, dirs, X } = d
    const m = names.length, n = cols.length
    const Y = Array.from({ length: m }, () => new Array(n).fill(0))
    if (kind === 'minmax') {
      const { R } = minmax(d)
      for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) Y[i][j] = R[i][j]
    } else if (kind === 'z') {
      for (let j = 0; j < n; j++) {
        let mu = 0
        for (let i = 0; i < m; i++) mu += X[i][j]
        mu /= m
        let v = 0
        for (let i = 0; i < m; i++) v += (X[i][j] - mu) ** 2
        const sd = Math.sqrt(v / m)
        for (let i = 0; i < m; i++) Y[i][j] = sd > 1e-15 ? dirs[j] * (X[i][j] - mu) / sd : 0
      }
    } else {
      for (let j = 0; j < n; j++) {
        let v = 0
        for (let i = 0; i < m; i++) v += X[i][j] ** 2
        const dnm = Math.sqrt(v)
        for (let i = 0; i < m; i++) Y[i][j] = dnm > 1e-15 ? dirs[j] * X[i][j] / dnm : 0
      }
    }
    return table([[d.label, ...cols], ...names.map((nm, i) => [nm, ...Y[i].map(v => fx(v, 4))])])
  }

  /* ---------- 9. TOPSIS ---------- */
  add('mcd-topsis', CAT, 'TOPSIS 逼近理想解排序',
    '向量归一化加权后按与正负理想解的欧氏距离算贴近度并排序；首行「方案,指标…」，可选「方向,…」「权重,…」行（默认等权）；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { X, dirs, W, cols, names } = d
        const m = names.length, n = cols.length
        const V = Array.from({ length: m }, () => new Array(n).fill(0))
        for (let j = 0; j < n; j++) {
          let v = 0
          for (let i = 0; i < m; i++) v += X[i][j] ** 2
          const dnm = Math.sqrt(v)
          for (let i = 0; i < m; i++) V[i][j] = dnm > 0 ? W[j] * dirs[j] * X[i][j] / dnm : 0
        }
        const best = cols.map((_, j) => Math.max(...V.map(r => r[j])))
        const worst = cols.map((_, j) => Math.min(...V.map(r => r[j])))
        const dp = [], dn = []
        for (let i = 0; i < m; i++) {
          let a = 0, b = 0
          for (let j = 0; j < n; j++) { a += (V[i][j] - best[j]) ** 2; b += (V[i][j] - worst[j]) ** 2 }
          dp.push(Math.sqrt(a)); dn.push(Math.sqrt(b))
        }
        if (!dp.some((v, i) => v + dn[i] > 1e-15)) fail('各方案指标无差异，无法计算贴近度')
        const C = dp.map((v, i) => dn[i] / (v + dn[i]))
        return table([['排名', '方案', '贴近度', '正理想距离', '负理想距离'],
          ...rankRows(C, names, true, i => [fx(C[i], 4), fx(dp[i], 4), fx(dn[i], 4)])])
      }
    })

  /* ---------- 10. SAW 线性加权综合评价 ---------- */
  add('mcd-saw', CAT, '线性加权综合评价（SAW）',
    '按方向极差标准化后线性加权，综合得分 = 100×Σ权重×标准化值；首行「方案,指标…」，可选「方向,…」「权重,…」行；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { R } = minmax(d), m = d.names.length, n = d.cols.length
        const S = R.map(row => 100 * row.reduce((a, v, j) => a + d.W[j] * v, 0))
        return table([['排名', '方案', '综合得分'], ...rankRows(S, d.names, true, i => [fx(S[i], 2)])])
      }
    })

  /* ---------- 11. WASPAS 组合评价 ---------- */
  add('mcd-waspas', CAT, 'WASPAS 组合评价',
    '加权和（WSM）与加权积（WPM）各占 0.5；极差标准化后平移到 [0.001,1] 再计算；首行「方案,指标…」，可选「方向,…」「权重,…」行；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { R } = minmax(d), m = d.names.length, n = d.cols.length
        const wsm = [], wpm = [], q = []
        for (let i = 0; i < m; i++) {
          let a = 0, b = 1
          for (let j = 0; j < n; j++) {
            const v = 0.001 + 0.999 * R[i][j]
            a += d.W[j] * v; b *= Math.pow(v, d.W[j])
          }
          wsm.push(a); wpm.push(b); q.push(0.5 * (a + b))
        }
        return table([['排名', '方案', '综合得分', 'WSM得分', 'WPM得分'],
          ...rankRows(q, d.names, true, i => [fx(100 * q[i], 2), fx(100 * wsm[i], 2), fx(100 * wpm[i], 2)])])
      }
    })

  /* ---------- 12. VIKOR 折中排序 ---------- */
  add('mcd-vikor', CAT, 'VIKOR 折中排序',
    '按群体效用 S、最大遗憾 R 与折中系数 v 计算 Q 值（越小越优）；首行「方案,指标…」，可选「方向,…」「权重,…」行；v=0.5 折中、0.7 偏重多数、0.3 偏重遗憾；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '折中 v=0.5': s => vikor(s, 0.5),
      '偏重多数 v=0.7': s => vikor(s, 0.7),
      '偏重遗憾 v=0.3': s => vikor(s, 0.3),
    })

  function vikor(s, v) {
    const d = parseDecision(s, 'optional'), { X, dirs, W } = d
    const m = d.names.length, n = d.cols.length
    const lo = d.cols.map((_, j) => Math.min(...X.map(r => r[j])))
    const hi = d.cols.map((_, j) => Math.max(...X.map(r => r[j])))
    const S = [], R = []
    for (let i = 0; i < m; i++) {
      let a = 0, b = 0
      for (let j = 0; j < n; j++) {
        const t = hi[j] > lo[j] ? (dirs[j] > 0 ? (hi[j] - X[i][j]) / (hi[j] - lo[j]) : (X[i][j] - lo[j]) / (hi[j] - lo[j])) : 0
        a += W[j] * t
        if (W[j] * t > b) b = W[j] * t
      }
      S.push(a); R.push(b)
    }
    const sMin = Math.min(...S), sMax = Math.max(...S), rMin = Math.min(...R), rMax = Math.max(...R)
    const Q = S.map((a, i) => {
      const p = sMax - sMin > 1e-15 ? v * (a - sMin) / (sMax - sMin) : 0
      const q = rMax - rMin > 1e-15 ? (1 - v) * (R[i] - rMin) / (rMax - rMin) : 0
      return p + q
    })
    return table([['排名', '方案', 'Q值', 'S值', 'R值'],
      ...rankRows(Q, d.names, false, i => [fx(Q[i], 4), fx(S[i], 4), fx(R[i], 4)])])
  }

  /* ---------- 13. MOORA 比率排序 ---------- */
  add('mcd-moora', CAT, 'MOORA 比率排序',
    '向量归一化后按指标方向加权相加减，比率得分越大越优；首行「方案,指标…」，可选「方向,…」「权重,…」行；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { X, dirs, W } = d
        const m = d.names.length, n = d.cols.length, score = new Array(m).fill(0)
        for (let j = 0; j < n; j++) {
          let v = 0
          for (let i = 0; i < m; i++) v += X[i][j] ** 2
          const dnm = Math.sqrt(v)
          if (dnm > 0) for (let i = 0; i < m; i++) score[i] += W[j] * dirs[j] * X[i][j] / dnm
        }
        return table([['排名', '方案', '比率得分'], ...rankRows(score, d.names, true, i => [fx(score[i], 4)])])
      }
    })

  /* ---------- 14. MABAC 边界近似排序 ---------- */
  add('mcd-mabac', CAT, 'MABAC 边界近似排序',
    '极差标准化加权后与边界近似值 g_j（各方案加权值的几何均值）比较，距离和越大越优；首行「方案,指标…」，可选「方向,…」「权重,…」行；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { R } = minmax(d), { W } = d
        const m = d.names.length, n = d.cols.length
        const V = R.map(row => row.map((r, j) => W[j] * (r + 1)))
        const g = W.map((w, j) => w > 0 ? Math.exp(V.reduce((a, row) => a + Math.log(row[j]), 0) / m) : 0)
        const Q = V.map(row => row.reduce((a, v, j) => a + (W[j] > 0 ? v - g[j] : 0), 0))
        return table([['排名', '方案', '边界距离和'], ...rankRows(Q, d.names, true, i => [fx(Q[i], 4)])])
      }
    })

  /* ---------- 15. 灰色关联分析 ---------- */
  add('mcd-gra', CAT, '灰色关联分析',
    '以各指标最优值 1 为参考序列，分辨系数 ρ=0.5，按加权关联度排序；首行「方案,指标…」，可选「方向,…」「权重,…」行；指标 2~30 个、方案 2~200 个',
    DEMO_W, {
      '计算': s => {
        const d = parseDecision(s, 'optional'), { R } = minmax(d), { W } = d
        const Delta = R.map(row => row.map(r => 1 - r))
        let mn = Infinity, mx = -Infinity
        for (const row of Delta) for (const v of row) { mn = Math.min(mn, v); mx = Math.max(mx, v) }
        const base = 0.5 * mx
        const G = Delta.map(row => row.reduce((a, dv, j) => a + W[j] * (mx <= 1e-15 ? 1 : (mn + base) / (dv + base)), 0))
        return table([['排名', '方案', '关联度'], ...rankRows(G, d.names, true, i => [fx(G[i], 4)])])
      }
    })

  /* ---------- 16. 模糊综合评价 ---------- */
  add('mcd-fce', CAT, '模糊综合评价',
    '首行「指标,等级1,等级2,…」（2~10 个等级）；可加「分值,…」行（0~100，必填）和「权重,…」行（1~20 个指标，默认等权）；其余行为指标隶属度（0~1，按行自动归一化），输出综合隶属度与得分',
    '指标,优,良,中,差\n权重,0.4,0.3,0.3\n分值,96,82,68,55\n教学,0.5,0.3,0.15,0.05\n师资,0.4,0.35,0.2,0.05\n课程,0.35,0.4,0.2,0.05', {
      '计算': s => {
        const ls = textLines(s, 100000), head = cells(ls[0])
        if (head.length < 3 || head.length > 11) fail('首行应为「指标,等级1,等级2,…」，等级数须在 2~10 之间')
        if (!head[0]) fail('首行第一格应为「指标」等标识')
        const grades = head.slice(1), k = grades.length
        if (grades.some(x => !x)) fail('等级名称不能为空')
        if (new Set(grades).size !== k) fail('等级名称不能重复')
        const names = [], R = []
        let W = null, S = null
        for (let li = 1; li < ls.length; li++) {
          const cs = cells(ls[li]), key = cs[0], ln = '第 ' + (li + 1) + ' 行'
          if (key === '权重') {
            if (W) fail('权重行只能出现一次')
            W = weightList(cs.slice(1), ln)
          } else if (key === '分值') {
            if (S) fail('分值行只能出现一次')
            if (cs.length !== k + 1) fail('分值行应有 ' + k + ' 个分数，与等级数相同')
            S = cs.slice(1).map((x, j) => {
              const v = num(x, ln + '「' + grades[j] + '」的分值')
              if (v < 0 || v > 100) fail('分值须在 0~100 之间')
              return v
            })
          } else {
            if (cs.length !== k + 1) fail(ln + '应有名称加 ' + k + ' 个隶属度，共 ' + (k + 1) + ' 列')
            if (!key) fail(ln + '缺少指标名称')
            if (names.includes(key)) fail('指标名称重复：' + key)
            if (names.length >= 20) fail('指标数不能超过 20 个')
            names.push(key)
            R.push(cs.slice(1).map((x, j) => {
              const v = num(x, ln + '「' + key + '」对「' + grades[j] + '」的隶属度')
              if (v < 0 || v > 1) fail('隶属度须在 0~1 之间（' + ln + '「' + key + '」）')
              return v
            }))
          }
        }
        if (!names.length) fail('至少需要 1 个指标的隶属度行')
        if (!S) fail('缺少「分值,…」行（各等级对应分数 0~100）')
        if (W) {
          if (W.length !== names.length) fail('权重个数（' + W.length + '）应与指标数（' + names.length + '）相同')
        } else W = new Array(names.length).fill(1 / names.length)
        const B = new Array(k).fill(0)
        for (let i = 0; i < names.length; i++) {
          const sum = R[i].reduce((a, b) => a + b, 0)
          if (!(sum > 0)) fail('指标「' + names[i] + '」的隶属度之和须大于 0')
          for (let g = 0; g < k; g++) B[g] += W[i] * R[i][g] / sum
        }
        const score = B.reduce((a, b, g) => a + b * S[g], 0)
        return '综合得分：' + fx(score, 2) + '（满分 100）\n' +
          table([['等级', '综合隶属度'], ...grades.map((g, i) => [g, fx(B[i], 4)])])
      }
    })

  /* ---------- 17. 加权秩和比（RSR） ---------- */
  add('mcd-rsr', CAT, '加权秩和比（RSR）',
    '名次 1 为最优，单项得分 =(方案数−名次+1)/方案数，加权平均得 RSR；首行「方案,指标…」，可选「权重,…」行；指标 2~30 个、方案 2~60 个，名次为 1~方案数 的整数',
    '方案,成本,质量,交期\n权重,0.3,0.4,0.3\nA,2,1,3\nB,3,2,1\nC,1,3,2\nD,2,2,2', {
      '计算': s => {
        const d = parseRankMatrix(s, { minCols: 2, maxCols: 30, maxAlt: 60, colName: '指标', weights: true })
        const m = d.names.length, n = d.cols.length
        const V = d.names.map((_, i) => d.R[i].reduce((a, r, j) => a + d.W[j] * (m - r + 1) / m, 0))
        return table([['排名', '方案', 'RSR'], ...rankRows(V, d.names, true, i => [fx(V[i], 4)])])
      }
    })

  /* ---------- 18. Borda 计数法 ---------- */
  add('mcd-borda', CAT, 'Borda 计数法',
    '多评委名次聚合：每票给方案「方案数−名次」分，总分越高越优，允许并列名次；首行「方案,评委1,评委2,…」，名次为 1~方案数 的整数；评委 1~50 人、方案 2~60 个',
    '方案,评委1,评委2,评委3\nA,1,2,2\nB,2,1,3\nC,3,3,1', {
      '计算': s => {
        const d = parseRankMatrix(s, { minCols: 1, maxCols: 50, maxAlt: 60, colName: '评委', weights: false })
        const m = d.names.length
        const P = d.names.map((_, i) => d.R[i].reduce((a, r) => a + (m - r), 0))
        return table([['排名', '方案', 'Borda得分'], ...rankRows(P, d.names, true, i => [String(P[i])])])
      }
    })

  /* ---------- 19. Copeland 两两多数排序 ---------- */
  add('mcd-copeland', CAT, 'Copeland 两两多数排序',
    '多评委两两比较名次，胜者 +1、负者 −1，得分（胜−负）越高越优；首行「方案,评委1,评委2,…」，名次为 1~方案数 的整数；评委 1~50 人、方案 2~60 个',
    '方案,评委1,评委2,评委3\nA,1,2,2\nB,2,1,3\nC,3,3,1', {
      '计算': s => {
        const d = parseRankMatrix(s, { minCols: 1, maxCols: 50, maxAlt: 60, colName: '评委', weights: false })
        const m = d.names.length, k = d.cols.length
        const win = new Array(m).fill(0), lose = new Array(m).fill(0), tie = new Array(m).fill(0)
        for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
          let a = 0, b = 0
          for (let v = 0; v < k; v++) {
            if (d.R[i][v] < d.R[j][v]) a++
            else if (d.R[i][v] > d.R[j][v]) b++
          }
          if (a > b) { win[i]++; lose[j]++ }
          else if (b > a) { win[j]++; lose[i]++ }
          else { tie[i]++; tie[j]++ }
        }
        const S = win.map((w, i) => w - lose[i])
        return table([['排名', '方案', '科普兰得分', '胜', '负', '平'],
          ...rankRows(S, d.names, true, i => [String(S[i]), String(win[i]), String(lose[i]), String(tie[i])])])
      }
    })

  /* ---------- 20. DEMATEL 关键指标分析 ---------- */
  add('mcd-dematel', CAT, 'DEMATEL 关键指标分析',
    '由 0~4 直接影响矩阵求总关系矩阵、中心度（影响度+被影响度）、原因度（影响度−被影响度）及归一化权重，按中心度排序；2~15 阶，可带表头与行名；全零或奇异矩阵会报错',
    '指标,价格,质量,交期,服务\n价格,0,2,3,1\n质量,1,0,2,1\n交期,2,1,0,2\n服务,3,2,2,0', {
      '计算': s => {
        const { labels, A } = parseSquare(s, 15), n = labels.length
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (A[i][j] < 0 || A[i][j] > 4) fail('影响程度须在 0~4 之间（第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列）')
        }
        let scale = 0
        for (let i = 0; i < n; i++) {
          let row = 0, col = 0
          for (let j = 0; j < n; j++) { row += A[i][j]; col += A[j][i] }
          scale = Math.max(scale, row, col)
        }
        if (!(scale > 0)) fail('直接影响矩阵不能全为 0')
        const X = A.map(row => row.map(v => v / scale))
        const M = X.map((row, i) => row.map((v, j) => (i === j ? 1 : 0) - v))
        const Inv = inverse(M)
        const T = X.map(row => Inv[0].map((_, j) => row.reduce((a, v, k) => a + v * Inv[k][j], 0)))
        const infl = T.map(row => row.reduce((a, b) => a + b, 0))
        const recv = labels.map((_, j) => T.reduce((a, row) => a + row[j], 0))
        const center = infl.map((v, i) => v + recv[i]), cause = infl.map((v, i) => v - recv[i])
        const sum = center.reduce((a, b) => a + b, 0)
        if (!(sum > 0)) fail('总关系矩阵全为 0，无法计算权重')
        const { idx, rank } = orderOf(center, true)
        return table([['排名', '指标', '中心度', '原因度', '影响度', '被影响度', '权重'],
          ...idx.map(i => [String(rank[i]), labels[i], fx(center[i], 4), fx(cause[i], 4), fx(infl[i], 4), fx(recv[i], 4), fx(center[i] / sum, 4)])])
      }
    })
})();
