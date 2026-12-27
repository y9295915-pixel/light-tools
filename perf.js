/* perf.js —— 软件性能压测结果、延迟与容量分析工具集（40 项，cat=dev，id 前缀 perf-）
 * 全部工具只离线分析粘贴文本，不联网、不执行被测命令。统一注册：
 *   add('perf-xxx', 'dev', 中文名, 含格式说明, 示例字符串, {'处理': s => 非空字符串})
 * 浏览器依赖 extras.js 的全局 add；直接运行 node perf.js 可执行内置自测。 */
(function (root) {
  'use strict';

  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    const entry = { id, cat, name, desc, sample, actions };
    local[id] = entry;
    if (typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions);
    else if (Array.isArray(root.tools)) root.tools.push(entry);
  };

  const MAX_CHARS = 400000;
  const MAX_LINES = 20000;
  const MAX_OUT = 500000;
  const fail = message => { throw new Error(message); };
  const asText = value => value === null || value === undefined ? '' : String(value);

  /* ---------- 输出格式 ---------- */
  const fmt = (x, digits = 2) => {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可表示范围，请检查输入数值');
    if (Object.is(x, -0)) x = 0;
    let s = x.toFixed(digits);
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s === '-0' ? '0' : s;
  };
  const fmtInt = x => {
    if (!Number.isSafeInteger(x)) fail('整数超出安全计算范围');
    return String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };
  const countFmt = x => Number.isSafeInteger(x) ? fmtInt(x) : fmt(x, 2);
  const pct = (x, digits = 2) => fmt(x * 100, digits) + '%';
  const bytesFmt = n => {
    if (!Number.isFinite(n) || n < 0) fail('字节数不是有效非负数');
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return fmt(v, 2) + ' ' + units[i];
  };
  const emit = value => {
    const s = Array.isArray(value) ? value.join('\n') : String(value);
    if (!s.trim()) fail('处理结果为空，请检查输入内容');
    if (s.length > MAX_OUT) fail('结果超过 50 万字符，请减少输入行数后分批处理');
    return s;
  };
  const humanSeconds = sec => {
    if (!Number.isFinite(sec) || sec < 0) fail('时长不是有效非负数');
    if (sec < 60) return fmt(sec, 2) + ' 秒';
    if (sec < 3600) {
      const m = Math.floor(sec / 60), s = sec - m * 60;
      return m + ' 分 ' + fmt(s, 1) + ' 秒';
    }
    if (sec < 86400) {
      const h = Math.floor(sec / 3600), m = Math.floor((sec - h * 3600) / 60), s = sec - h * 3600 - m * 60;
      return h + ' 小时 ' + m + ' 分 ' + fmt(s, 0) + ' 秒';
    }
    const d = Math.floor(sec / 86400), rem = sec - d * 86400;
    const h = Math.floor(rem / 3600), m = Math.floor((rem - h * 3600) / 60);
    return d + ' 天 ' + h + ' 小时 ' + m + ' 分';
  };

  /* ---------- 输入与校验 ---------- */
  const rawText = value => asText(value).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rowsOf = (value, emptyMessage) => {
    const t = rawText(value);
    if (!t.trim()) fail(emptyMessage || '请输入数据');
    if (t.length > MAX_CHARS) fail('输入内容超过 40 万字符，请分批处理');
    const out = [];
    t.replace(/\n+$/, '').split('\n').forEach((line, i) => {
      const v = line.trim();
      if (v) out.push({ n: i + 1, t: v });
    });
    if (!out.length) fail(emptyMessage || '请输入数据');
    if (out.length > MAX_LINES) fail('数据行数超过 ' + MAX_LINES + ' 行，请分批处理');
    return out;
  };
  const parseNum = (token, label) => {
    const s = String(token).trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) fail(label + '不是有效数字');
    const x = Number(s);
    if (!Number.isFinite(x)) fail(label + '超出可计算范围');
    return x;
  };
  const nonneg = (token, label, positive) => {
    const x = parseNum(token, label);
    if (x < 0) fail(label + '不能为负数');
    if (positive && x === 0) fail(label + '必须大于 0');
    return x;
  };
  const intIn = (token, label, min, max, message) => {
    const s = String(token).trim();
    if (!/^[+-]?\d+$/.test(s)) fail(label + '须为整数');
    const x = Number(s);
    if (!Number.isSafeInteger(x) || x < min || x > max) {
      fail(message || (label + '须为 ' + min + ' 到 ' + max + ' 的整数'));
    }
    return x;
  };
  const fieldsOf = text => text.split(/[\s,，]+/).filter(Boolean);
  const sampleList = value => {
    const t = rawText(value);
    if (!t.trim()) fail('请输入延迟样本');
    if (t.length > MAX_CHARS) fail('输入内容超过 40 万字符，请分批处理');
    const tokens = t.split(/[\s,，;；]+/).filter(Boolean);
    if (!tokens.length) fail('请输入延迟样本');
    if (tokens.length > 50000) fail('样本数超过 5 万个，请分批处理');
    return tokens.map((tok, i) => nonneg(tok, '第 ' + (i + 1) + ' 个样本'));
  };
  const lastNumber = (text, label) => {
    const m = text.match(/^(.*?)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
    if (!m) fail(label + '格式应为“名称 数值”');
    const name = m[1].trim();
    if (!name) fail(label + '名称不能为空');
    return [name, nonneg(m[2], label + '数值')];
  };
  /* 从右向左取出 count 个数值，其余部分作为可含空格的名称 */
  const nameAndValues = (text, count, label) => {
    let rest = text.trim();
    const vals = [];
    for (let i = 0; i < count; i++) {
      const m = rest.match(/^(.*?)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
      if (!m || !m[1].trim()) fail(label + '格式应为“名称 + ' + count + ' 个数值”');
      vals.unshift(m[2]);
      rest = m[1].trim();
    }
    return [rest, vals];
  };

  /* ---------- 统计 ---------- */
  const sum = xs => xs.reduce((a, b) => a + b, 0);
  const mean = xs => sum(xs) / xs.length;
  const sortNum = xs => xs.slice().sort((a, b) => a - b);
  const percentile = (sorted, p) => {
    if (!sorted.length) fail('没有可计算的样本');
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1));
    return sorted[idx];
  };
  const sampleSd = xs => {
    if (xs.length < 2) return null;
    const m = mean(xs);
    return Math.sqrt(sum(xs.map(x => (x - m) ** 2)) / (xs.length - 1));
  };
  const slope = (xs, ys) => {
    const mx = mean(xs), my = mean(ys);
    let num = 0, den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - mx) * (ys[i] - my);
      den += (xs[i] - mx) ** 2;
    }
    if (den === 0) fail('横坐标没有变化，无法计算趋势斜率');
    return num / den;
  };
  const deltaPct = (base, next) => {
    if (base === 0) return next === 0 ? 0 : null;
    return (next - base) / base * 100;
  };
  const utc8 = msValue => {
    const d = new Date(msValue + 8 * 3600000);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' +
      p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
  };

  /* =====================================================================
   * 一、延迟与压测结果分析（1–20）
   * ===================================================================== */

  /* 1. 延迟样本总览 */
  add('perf-latency-summary', 'dev', '延迟样本总览',
    '格式：每行一个非负毫秒延迟（也支持逗号、空格或分号分隔）。输出样本数、最小/平均/中位/最大值、样本标准差，以及最近秩法 P90、P95、P99。',
    '35\n42\n48\n55\n61\n73\n89\n120\n180\n350', {
    '处理': s => {
      const xs = sampleList(s), sorted = sortNum(xs), n = xs.length;
      const sd = sampleSd(xs);
      return emit([
        '样本数：' + n,
        '最小 / 平均 / 中位数 / 最大：' + fmt(sorted[0]) + ' / ' + fmt(mean(xs)) + ' / ' + fmt(percentile(sorted, 50)) + ' / ' + fmt(sorted[n - 1]) + ' ms',
        '样本标准差（n−1）：' + (sd === null ? '不适用（至少需要 2 个样本）' : fmt(sd) + ' ms'),
        'P90 / P95 / P99（最近秩法）：' + fmt(percentile(sorted, 90)) + ' / ' + fmt(percentile(sorted, 95)) + ' / ' + fmt(percentile(sorted, 99)) + ' ms'
      ]);
    }
  });

  /* 2. 延迟直方图 */
  add('perf-latency-histogram', 'dev', '延迟直方图',
    '格式：每行一个非负毫秒延迟（也支持逗号或空格分隔）。按 <10、10–<50、50–<100、100–<200、200–<500、500–<1000、1000–<2000、≥2000 ms 八档统计频数、占比与累计占比。',
    '3, 8, 12, 18, 25, 35, 48, 55, 72, 96, 110, 160, 240, 480, 760, 1500, 2600', {
    '处理': s => {
      const xs = sampleList(s), n = xs.length;
      const buckets = [[0, 10, '<10 ms'], [10, 50, '10–<50 ms'], [50, 100, '50–<100 ms'], [100, 200, '100–<200 ms'],
        [200, 500, '200–<500 ms'], [500, 1000, '500–<1000 ms'], [1000, 2000, '1000–<2000 ms'], [2000, Infinity, '≥2000 ms']];
      const counts = buckets.map(() => 0);
      for (const x of xs) {
        for (let i = 0; i < buckets.length; i++) {
          if (x >= buckets[i][0] && x < buckets[i][1]) { counts[i]++; break; }
        }
      }
      let cumulative = 0, top = 0;
      const lines = ['样本数：' + n + '；分档规则为左闭右开'];
      buckets.forEach((b, i) => {
        cumulative += counts[i];
        if (counts[i] > counts[top]) top = i;
        lines.push(b[2].padEnd(14, ' ') + ' ' + String(counts[i]).padStart(6, ' ') + ' 次  ' +
          pct(counts[i] / n, 1).padStart(7, ' ') + '  累计 ' + pct(cumulative / n, 1));
      });
      lines.push('样本最多档位：' + buckets[top][2] + '（' + counts[top] + ' 次，' + pct(counts[top] / n, 1) + '）');
      return emit(lines);
    }
  });

  /* 3. Apdex 满意度 */
  add('perf-apdex', 'dev', 'Apdex 满意度',
    '格式：首行输入满意阈值 T（秒，>0），其后每行一个响应时间（毫秒，也支持逗号或空格分隔）。满意 ≤T、容忍 T<t≤4T、失望 >4T；Apdex=(满意数+容忍数/2)/总数。',
    '0.5\n120\n300\n480\n800\n1500\n2100', {
    '处理': s => {
      const t = rawText(s);
      if (!t.trim()) fail('请输入 Apdex 阈值和响应时间样本');
      const all = t.split('\n');
      let idx = 0;
      while (idx < all.length && !all[idx].trim()) idx++;
      if (idx >= all.length) fail('请输入 Apdex 阈值和响应时间样本');
      const T = nonneg(all[idx].trim(), '满意阈值 T（秒）', true);
      const rest = all.slice(idx + 1).join('\n');
      if (!rest.trim()) fail('请在首行阈值后粘贴至少一个响应时间样本');
      const xs = sampleList(rest);
      const Tms = T * 1000;
      let sat = 0, tol = 0, fru = 0;
      for (const x of xs) {
        if (x <= Tms) sat++;
        else if (x <= 4 * Tms) tol++;
        else fru++;
      }
      const apdex = (sat + tol / 2) / xs.length;
      const level = apdex >= 0.94 ? '优秀' : apdex >= 0.85 ? '良好' : apdex >= 0.7 ? '一般' : apdex >= 0.5 ? '较差' : '差';
      return emit([
        '阈值 T：' + fmt(Tms) + ' ms（容忍上限 4T=' + fmt(4 * Tms) + ' ms）',
        '样本数：' + xs.length,
        '满意：' + sat + '（' + pct(sat / xs.length, 1) + '）',
        '容忍：' + tol + '（' + pct(tol / xs.length, 1) + '）',
        '失望：' + fru + '（' + pct(fru / xs.length, 1) + '）',
        'Apdex：' + fmt(apdex, 3) + '（' + level + '）'
      ]);
    }
  });

  /* 4. 长尾延迟分析 */
  add('perf-tail-latency', 'dev', '长尾延迟分析',
    '格式：每行一个非负毫秒延迟（也支持逗号或空格分隔），至少需要 100 个样本。按最近秩法输出 P50、P95、P99、P99.9、最大值，并计算 P99/P50、最大值/P95、超过 3×P50 的尾部占比，判定长尾是否明显。',
    '10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109', {
    '处理': s => {
      const xs = sampleList(s), sorted = sortNum(xs), n = xs.length;
      if (n < 100) fail('长尾分析至少需要 100 个样本，当前只有 ' + n + ' 个');
      const p50 = percentile(sorted, 50), p95 = percentile(sorted, 95), p99 = percentile(sorted, 99),
        p999 = percentile(sorted, 99.9), max = sorted[n - 1];
      const tailCount = xs.filter(x => x > 3 * p50).length;
      const ratio99 = p50 === 0 ? null : p99 / p50;
      const ratioMax = p95 === 0 ? null : max / p95;
      const obvious = (ratio99 !== null && ratio99 > 4) || (ratioMax !== null && ratioMax > 5) || tailCount / n > 0.05;
      return emit([
        '样本数：' + n + '（P50/P95/P99/P99.9 采用最近秩法）',
        'P50：' + fmt(p50) + ' ms；P95：' + fmt(p95) + ' ms；P99：' + fmt(p99) + ' ms；P99.9：' + fmt(p999) + ' ms；最大：' + fmt(max) + ' ms',
        'P99 / P50：' + (ratio99 === null ? 'P50 为 0，无法计算' : fmt(ratio99, 2) + ' 倍'),
        '最大值 / P95：' + (ratioMax === null ? 'P95 为 0，无法计算' : fmt(ratioMax, 2) + ' 倍'),
        '超过 3×P50 的样本：' + tailCount + ' 个（' + pct(tailCount / n) + '）',
        '结论：' + (obvious ? '长尾明显，建议排查慢查询、GC 停顿或重试放大' : '尾部相对可控，未见明显长尾')
      ]);
    }
  });

  /* 5. 样本置信度与最小样本量 */
  add('perf-sample-confidence', 'dev', '样本置信度与最小样本量',
    '格式：每行一个非负毫秒延迟（也支持逗号或空格分隔），至少 2 个样本。按正态近似计算 95% 置信区间（均值±1.96×标准误）、相对误差、变异系数 CV，以及相对误差控制在 ±5% 所需的最小样本量。',
    '100\n112\n95\n108\n121\n104\n99\n115\n107\n118', {
    '处理': s => {
      const xs = sampleList(s), n = xs.length;
      if (n < 2) fail('置信度评估至少需要 2 个样本');
      const m = mean(xs), sd = sampleSd(xs), se = sd / Math.sqrt(n), half = 1.96 * se;
      const rel = m === 0 ? null : half / m * 100;
      const cv = m === 0 ? null : sd / m;
      const need = cv === null ? null : Math.max(2, Math.ceil((1.96 * cv / 0.05) ** 2));
      const lines = [
        '样本数：' + n + '；均值：' + fmt(m) + ' ms；样本标准差：' + fmt(sd) + ' ms',
        '标准误：' + fmt(se) + ' ms',
        '均值 95% 置信区间：[' + fmt(Math.max(0, m - half)) + ', ' + fmt(m + half) + '] ms（半宽 ' + fmt(half) + ' ms）',
        '相对误差（95% 置信半宽 / 均值）：' + (rel === null ? '均值为 0，无法计算' : fmt(rel) + '%'),
        '变异系数 CV：' + (cv === null ? '均值为 0，无法计算' : pct(cv))
      ];
      if (need === null) {
        lines.push('±5% 相对误差所需最小样本量：不适用（均值为 0）');
        lines.push('结论：样本均值为 0，无法按相对误差评估置信度');
      } else if (need > 1000000) {
        lines.push('±5% 相对误差所需最小样本量：超过 100 万');
        lines.push('结论：延迟波动过大，按当前 CV 需要极大样本量，建议先排查异常数据');
      } else {
        lines.push('±5% 相对误差（95% 置信）所需最小样本量：' + fmtInt(need));
        lines.push('结论：' + (n >= need ? '样本量满足 ±5% 估计精度' : '样本量不足，建议至少采集 ' + fmtInt(need) + ' 个样本'));
      }
      return emit(lines);
    }
  });

  /* 6. 接口延迟分组统计 */
  add('perf-endpoint-breakdown', 'dev', '接口延迟分组统计',
    '格式：每行“接口名 耗时ms”，接口名可含空格但末尾须为耗时，耗时为非负毫秒，也可用逗号分隔。按接口分组输出样本数、平均、P95（最近秩法）与最大值，按平均耗时降序排列，最多展示前 50 个接口。',
    'GET /api/home 42\nPOST /api/orders 118\nGET /api/home 55\nPOST /api/orders 164\nGET /api/users 31\nGET /api/home 48\nPOST /api/orders 96\nGET /api/users 35', {
    '处理': s => {
      const rows = rowsOf(s, '请输入接口耗时数据');
      const map = new Map();
      for (const r of rows) {
        const [name, val] = lastNumber(r.t, '第 ' + r.n + ' 行');
        if (!map.has(name)) map.set(name, []);
        map.get(name).push(val);
      }
      const groups = [...map.entries()].map(([name, xs]) => {
        const sorted = sortNum(xs);
        return { name, n: xs.length, avg: mean(xs), p95: percentile(sorted, 95), max: sorted[sorted.length - 1] };
      }).sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name));
      const lines = ['接口数：' + groups.length + '；样本总数：' + rows.length + '（按平均耗时降序，P95 为最近秩法）'];
      groups.slice(0, 50).forEach((g, i) => {
        lines.push((i + 1) + '. ' + g.name + '  样本 ' + g.n + '  平均 ' + fmt(g.avg) + ' ms  P95 ' + fmt(g.p95) + ' ms  最大 ' + fmt(g.max) + ' ms');
      });
      if (groups.length > 50) lines.push('……其余 ' + (groups.length - 50) + ' 个接口未展示');
      lines.push('平均耗时最高：' + groups[0].name + '（' + fmt(groups[0].avg) + ' ms）');
      return emit(lines);
    }
  });

  /* 7. 慢请求排行 */
  add('perf-slow-requests', 'dev', '慢请求排行',
    '格式：首行输入慢请求阈值（毫秒，≥0），其后每行“请求名 耗时ms”（请求名可含空格但末尾须为数值）。输出慢请求数量、占比、耗时占比，并按耗时从高到低列出前 20 条。',
    '100\nGET /api/home 45\nPOST /api/orders 320\nGET /api/users 98\nPOST /api/pay 680\nGET /api/report 1250\nGET /api/home 130', {
    '处理': s => {
      const rows = rowsOf(s, '请输入慢请求阈值和请求耗时');
      if (rows.length < 2) fail('首行输入阈值，后面至少粘贴一条“请求名 耗时ms”');
      const threshold = nonneg(rows[0].t, '慢请求阈值');
      const items = [];
      for (const r of rows.slice(1)) {
        const [name, val] = lastNumber(r.t, '第 ' + r.n + ' 行');
        items.push({ line: r.n, name, val });
      }
      const total = items.length, totalDelay = sum(items.map(x => x.val));
      const slow = items.filter(x => x.val > threshold).sort((a, b) => b.val - a.val || a.line - b.line);
      const lines = [
        '阈值：' + fmt(threshold) + ' ms；请求总数：' + total,
        '慢请求数：' + slow.length + '（' + pct(slow.length / total) + '）；慢请求耗时占比：' +
          (totalDelay === 0 ? '总耗时为 0，无法计算' : pct(sum(slow.map(x => x.val)) / totalDelay))
      ];
      if (!slow.length) {
        lines.push('没有超过阈值的慢请求');
      } else {
        lines.push('慢请求排行（超过阈值的按耗时降序，最多 20 条）：');
        slow.slice(0, 20).forEach((x, i) => {
          lines.push((i + 1) + '. 第 ' + x.line + ' 行 ' + x.name + '：' + fmt(x.val) + ' ms' + (threshold === 0 ? '（阈值为 0，无法计算倍数）' : '（阈值的 ' + fmt(x.val / threshold, 2) + ' 倍）'));
        });
        if (slow.length > 20) lines.push('……其余 ' + (slow.length - 20) + ' 条慢请求未展示');
      }
      return emit(lines);
    }
  });

  /* 8. 阶段耗时占比 */
  add('perf-stage-breakdown', 'dev', '阶段耗时占比',
    '格式：每行“阶段=毫秒”，也支持冒号或逗号分隔（如 DNS=12）。阶段名不可重复，耗时须为非负数且合计大于 0；按耗时降序输出各阶段占比与累计占比。',
    'DNS=12\nTCP=28\nTLS=45\nTTFB=180\n下载=60', {
    '处理': s => {
      const rows = rowsOf(s, '请输入阶段耗时数据');
      const map = new Map();
      for (const r of rows) {
        const m = r.t.match(/^(.+?)\s*[=:：,，]\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
        if (!m) fail('第 ' + r.n + ' 行格式应为“阶段=毫秒”');
        const name = m[1].trim();
        if (!name) fail('第 ' + r.n + ' 行阶段名不能为空');
        if (map.has(name)) fail('第 ' + r.n + ' 行阶段名重复：' + name);
        map.set(name, nonneg(m[2], '第 ' + r.n + ' 行耗时'));
      }
      const list = [...map.entries()].map(([name, v]) => ({ name, v }));
      const total = sum(list.map(x => x.v));
      if (!(total > 0)) fail('各阶段耗时合计为 0，无法计算占比');
      list.sort((a, b) => b.v - a.v || a.name.localeCompare(b.name));
      const lines = ['总耗时：' + fmt(total) + ' ms；阶段数：' + list.length];
      let cum = 0;
      list.forEach((x, i) => {
        cum += x.v;
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.v) + ' ms，占比 ' + pct(x.v / total) + '，累计 ' + pct(cum / total));
      });
      const top = list[0];
      lines.push('最大耗时阶段：' + top.name + '（' + pct(top.v / total) + '）');
      const top2 = list.length > 1 ? sum([list[0].v, list[1].v]) : top.v;
      lines.push('前 ' + Math.min(2, list.length) + ' 个阶段合计占比：' + pct(top2 / total));
      return emit(lines);
    }
  });

  /* 9. 请求瀑布分析 */
  add('perf-waterfall', 'dev', '请求瀑布分析',
    '格式：每行一个请求的 5 个非负毫秒耗时，依次为 DNS、TCP、TLS、TTFB、下载，空格或逗号分隔（TTFB 指首字节时间，下载为内容传输耗时）。输出各阶段平均值、平均总耗时、最慢请求及其最大阶段。',
    '20 35 65 210 80\n18 30 58 180 65\n95 40 70 620 240\n22 31 60 195 72', {
    '处理': s => {
      const rows = rowsOf(s, '请输入请求瀑布数据');
      const names = ['DNS', 'TCP', 'TLS', 'TTFB', '下载'];
      const list = rows.map(r => {
        const f = fieldsOf(r.t);
        if (f.length !== 5) fail('第 ' + r.n + ' 行须为 5 个非负毫秒数：DNS TCP TLS TTFB 下载');
        const vals = f.map((x, i) => nonneg(x, '第 ' + r.n + ' 行' + names[i]));
        return { line: r.n, vals, total: sum(vals) };
      });
      const sums = names.map((_, i) => sum(list.map(x => x.vals[i])));
      const avgs = sums.map(v => v / list.length);
      const avgTotal = sum(avgs);
      if (!(avgTotal > 0)) fail('所有请求的各阶段耗时合计均为 0，无法计算瀑布占比');
      let worst = list[0], maxStage = 0;
      for (const x of list) if (x.total > worst.total) worst = x;
      avgs.forEach((v, i) => { if (v > avgs[maxStage]) maxStage = i; });
      let worstStage = 0;
      worst.vals.forEach((v, i) => { if (v > worst.vals[worstStage]) worstStage = i; });
      const lines = ['请求数：' + list.length + '；平均总耗时：' + fmt(avgTotal) + ' ms'];
      names.forEach((name, i) => lines.push(name + '：平均 ' + fmt(avgs[i]) + ' ms，占比 ' + pct(avgs[i] / avgTotal)));
      lines.push('平均耗时最大阶段：' + names[maxStage] + '（' + fmt(avgs[maxStage]) + ' ms）');
      lines.push('最慢请求：第 ' + worst.line + ' 行，总耗时 ' + fmt(worst.total) + ' ms；阶段明细 ' +
        names.map((name, i) => name + '=' + fmt(worst.vals[i])).join('、') + '；该请求最大阶段为 ' + names[worstStage]);
      return emit(lines);
    }
  });

  /* 10. HTTP 状态码分布 */
  add('perf-status-codes', 'dev', 'HTTP 状态码分布',
    '格式：每行一个 HTTP 状态码（100–599 的整数），允许重复。输出去重后的状态码频次与占比、1xx–5xx 分类占比、4xx+5xx 错误率以及非 2xx 占比。',
    '200\n200\n200\n201\n301\n404\n404\n500\n503\n200', {
    '处理': s => {
      const rows = rowsOf(s, '请输入 HTTP 状态码，每行一个');
      const counts = new Map(), classes = [0, 0, 0, 0, 0];
      for (const r of rows) {
        const code = intIn(r.t, '第 ' + r.n + ' 行状态码', 100, 599, '第 ' + r.n + ' 行状态码须为 100–599 的整数');
        counts.set(code, (counts.get(code) || 0) + 1);
        classes[Math.floor(code / 100) - 1]++;
      }
      const total = rows.length;
      const codes = [...counts.entries()].sort((a, b) => a[0] - b[0]);
      const lines = ['请求总数：' + total + '；不同状态码：' + codes.length];
      codes.forEach(([code, c]) => lines.push(String(code) + '：' + c + ' 次（' + pct(c / total) + '）'));
      lines.push('分类占比：' + classes.map((c, i) => (i + 1) + 'xx ' + c + '（' + pct(c / total) + '）').join('；'));
      lines.push('错误率（4xx+5xx）：' + pct((classes[3] + classes[4]) / total) + '；非 2xx 占比：' + pct((total - classes[1]) / total));
      return emit(lines);
    }
  });

  /* 11. 时间戳吞吐分析 */
  add('perf-rps-timeline', 'dev', '时间戳吞吐分析',
    '格式：每行一个 10 位秒级或 13 位毫秒级 Unix 时间戳（代表一次请求到达），允许乱序。按秒聚合输出峰值 QPS、平均 QPS、活跃秒均值、活跃秒请求数 P95（最近秩法）、空档秒数与最长空档，时间展示为 UTC+8。',
    '1714521600100\n1714521600250\n1714521600400\n1714521601100\n1714521601900\n1714521602100\n1714521602800\n1714521603700\n1714521604100\n1714521605900', {
    '处理': s => {
      const rows = rowsOf(s, '请输入请求时间戳');
      const stamps = rows.map(r => {
        const m = r.t.match(/^(\d{10}|\d{13})$/);
        if (!m) fail('第 ' + r.n + ' 行时间戳须为 10 位秒级或 13 位毫秒级数字');
        let v = Number(r.t);
        if (!Number.isSafeInteger(v)) fail('第 ' + r.n + ' 行时间戳超出安全范围');
        if (r.t.length === 10) v *= 1000;
        return v;
      });
      stamps.sort((a, b) => a - b);
      const perSec = new Map();
      stamps.forEach(msValue => {
        const sec = Math.floor(msValue / 1000);
        perSec.set(sec, (perSec.get(sec) || 0) + 1);
      });
      const secs = [...perSec.keys()].sort((a, b) => a - b);
      const values = secs.map(sec => perSec.get(sec));
      const span = secs[secs.length - 1] - secs[0] + 1;
      let peakSec = secs[0], longestGap = 0, gapStart = null, gapEnd = null;
      for (let i = 0; i < secs.length; i++) {
        if (values[i] > perSec.get(peakSec)) peakSec = secs[i];
        if (i > 0) {
          const gap = secs[i] - secs[i - 1] - 1;
          if (gap > longestGap) { longestGap = gap; gapStart = secs[i - 1]; gapEnd = secs[i]; }
        }
      }
      const idle = span - secs.length;
      const sortedVals = sortNum(values);
      const lines = [
        '请求总数：' + stamps.length + '；时间跨度：' + span + ' 秒（' + utc8(secs[0] * 1000) + ' 至 ' + utc8(secs[secs.length - 1] * 1000) + ' UTC+8）',
        '活跃秒数：' + secs.length + '；空档秒数：' + idle + '；最长连续空档：' + longestGap + ' 秒' +
          (gapStart === null ? '' : '（' + utc8(gapStart * 1000) + ' → ' + utc8(gapEnd * 1000) + ' UTC+8）'),
        '峰值 QPS：' + perSec.get(peakSec) + '（' + utc8(peakSec * 1000) + ' UTC+8）',
        '平均 QPS（含空档）：' + fmt(stamps.length / span) + '；活跃秒平均 QPS：' + fmt(mean(values)),
        '每秒请求数 P95（活跃秒，最近秩法）：' + fmt(percentile(sortedVals, 95)) + ' 次/秒'
      ];
      return emit(lines);
    }
  });

  /* 12. 错误预算核算 */
  add('perf-error-budget', 'dev', '错误预算核算',
    '格式：首行“SLO可用性% 周期天数 已过天数”（如 99.9 30 10），其后每行一个统计期“总请求数 失败请求数”（非负整数）。按 (100−SLO)% 计算允许失败量、已消耗比例、剩余预算、时间进度和燃尽率（消耗比例÷时间进度）。',
    '99.9 30 10\n50000 12\n60000 20\n55000 8', {
    '处理': s => {
      const rows = rowsOf(s, '请输入错误预算配置和请求统计');
      if (rows.length < 2) fail('首行输入“SLO可用性% 周期天数 已过天数”，后续至少一行“总请求数 失败请求数”');
      const cfg = fieldsOf(rows[0].t);
      if (cfg.length !== 3) fail('首行须为 3 项：SLO可用性% 周期天数 已过天数');
      const slo = nonneg(cfg[0], 'SLO 可用性（%）', true);
      if (slo > 100) fail('SLO 可用性不能超过 100%');
      const days = intIn(cfg[1], '周期天数', 1, 3660);
      const elapsed = nonneg(cfg[2], '已过天数', true);
      if (elapsed > days) fail('已过天数不能大于周期天数');
      let totalReq = 0, totalFail = 0;
      for (const r of rows.slice(1)) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“总请求数 失败请求数”');
        const req = intIn(f[0], '第 ' + r.n + ' 行总请求数', 0, Number.MAX_SAFE_INTEGER);
        const bad = intIn(f[1], '第 ' + r.n + ' 行失败请求数', 0, Number.MAX_SAFE_INTEGER);
        if (bad > req) fail('第 ' + r.n + ' 行失败请求数不能大于总请求数');
        totalReq += req;
        totalFail += bad;
        if (!Number.isSafeInteger(totalReq) || !Number.isSafeInteger(totalFail)) fail('累计请求数超出安全整数范围');
      }
      if (totalReq === 0) fail('总请求数为 0，无法核算错误预算');
      if (totalFail > totalReq) fail('累计失败请求数不能大于累计总请求数');
      const allowedRate = (100 - slo) / 100;
      const budget = totalReq * allowedRate;
      const observed = totalFail / totalReq;
      const timeProgress = elapsed / days;
      const lines = [
        '累计请求：' + fmtInt(totalReq) + '；累计失败：' + fmtInt(totalFail) + '；实际错误率：' + pct(observed, 4),
        'SLO 目标：' + fmt(slo, 4) + '%（允许失败率 ' + fmt(allowedRate * 100, 4) + '%）；周期：' + days + ' 天，已过 ' + fmt(elapsed, 2) + ' 天（时间进度 ' + pct(timeProgress) + '）',
        '按当前请求量允许失败：' + fmtInt(Math.ceil(budget - 1e-9)) + ' 次（精确值 ' + fmt(budget, 4) + ' 次）'
      ];
      if (allowedRate === 0) {
        if (totalFail === 0) {
          lines.push('预算消耗：0%（零容错 SLO 尚无失败）；剩余预算：0 次');
          lines.push('燃尽率：不适用（零容错 SLO 无预算可消耗）');
          lines.push('结论：当前零失败，符合 100% SLO');
        } else {
          lines.push('预算消耗：已击穿（零容错 SLO 出现 ' + fmtInt(totalFail) + ' 次失败）');
          lines.push('剩余预算：0 次（超支 ' + fmtInt(totalFail) + ' 次）');
          lines.push('燃尽率：不适用（零容错 SLO 已违例）');
          lines.push('结论：SLO 已违例，零容错目标下不允许任何失败');
        }
      } else {
        const consumed = totalFail / budget;
        const remaining = budget - totalFail;
        const exhausted = totalFail >= budget - 1e-9;
        const burn = consumed / timeProgress;
        lines.push('预算已消耗：' + pct(consumed) + '；剩余预算：' + fmt(Math.max(0, remaining), 2) + ' 次' + (remaining < -1e-9 ? '（超支 ' + fmt(-remaining, 2) + ' 次）' : ''));
        lines.push('燃尽率：' + fmt(burn, 2) + ' 倍（>1 表示消耗快于时间进度，>2 属于快速燃尽）');
        lines.push('结论：' + (exhausted ? (totalFail > budget + 1e-9 ? '错误预算已耗尽并超支，SLO 已违例' : '错误预算已耗尽，SLO 已无剩余额度') : burn > 2 ? '预算消耗过快，存在短期内耗尽风险' : burn > 1 ? '预算消耗略快于时间进度，需持续关注' : '预算消耗处于可控范围'));
      }
      return emit(lines);
    }
  });

  /* 13. 基线回归对比 */
  add('perf-regression', 'dev', '基线回归对比',
    '格式：每行“基线 耗时ms”或“候选 耗时ms”，两组各至少 2 个样本。输出两组样本数、平均、P95、P99（最近秩法）及变化百分比；P95 上升超过 20% 或平均耗时上升超过 10% 判为性能回归。',
    '基线 100\n基线 110\n基线 95\n基线 105\n基线 120\n基线 115\n候选 130\n候选 150\n候选 125\n候选 140\n候选 160\n候选 135', {
    '处理': s => {
      const rows = rowsOf(s, '请输入基线组和候选组耗时');
      const groups = { '基线': [], '候选': [] };
      for (const r of rows) {
        const m = r.t.match(/^(基线|候选)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/);
        if (!m) fail('第 ' + r.n + ' 行格式应为“基线 耗时ms”或“候选 耗时ms”');
        groups[m[1]].push(nonneg(m[2], '第 ' + r.n + ' 行耗时'));
      }
      if (groups['基线'].length < 2 || groups['候选'].length < 2) fail('基线组和候选组都至少需要 2 个样本');
      const stat = xs => {
        const sorted = sortNum(xs);
        return { n: xs.length, mean: mean(xs), p95: percentile(sorted, 95), p99: percentile(sorted, 99) };
      };
      const b = stat(groups['基线']), c = stat(groups['候选']);
      const dm = deltaPct(b.mean, c.mean), d95 = deltaPct(b.p95, c.p95), d99 = deltaPct(b.p99, c.p99);
      const deltaText = d => d === null ? '基线为 0，无法计算百分比' : (d >= 0 ? '+' : '') + fmt(d) + '%';
      let verdict;
      if ((d95 !== null && d95 > 20) || (d95 === null && c.p95 > b.p95) || (dm !== null && dm > 10) || (dm === null && c.mean > b.mean)) verdict = '存在性能回归';
      else if ((d95 !== null && d95 <= -10) || (dm !== null && dm <= -10)) verdict = '性能改善';
      else verdict = '无明显回归';
      return emit([
        '基线（n=' + b.n + '）：平均 ' + fmt(b.mean) + ' ms，P95 ' + fmt(b.p95) + ' ms，P99 ' + fmt(b.p99) + ' ms',
        '候选（n=' + c.n + '）：平均 ' + fmt(c.mean) + ' ms，P95 ' + fmt(c.p95) + ' ms，P99 ' + fmt(c.p99) + ' ms',
        '候选相对基线变化：平均 ' + deltaText(dm) + '，P95 ' + deltaText(d95) + '，P99 ' + deltaText(d99),
        '判定：' + verdict + '（规则：P95 上升 >20% 或平均上升 >10% 为回归；P95 或平均下降 ≥10% 且未触发回归为改善）'
      ]);
    }
  });

  /* 14. 浸泡稳定性趋势 */
  add('perf-soak-trend', 'dev', '浸泡稳定性趋势',
    '格式：每行“分钟 延迟ms 内存MB”，分钟严格递增且至少 3 个点。对延迟和内存分别做最小二乘线性回归，输出首末变化、每分钟斜率，并判断延迟劣化（上升 >20%）或内存增长泄漏迹象（上升 >10%）。',
    '0 42 520\n10 44 538\n20 43 560\n30 47 585\n40 49 620\n50 52 655\n60 56 690', {
    '处理': s => {
      const rows = rowsOf(s, '请输入浸泡测试时间序列');
      if (rows.length < 3) fail('浸泡趋势分析至少需要 3 个时间点');
      const xs = [], lat = [], mem = [];
      let prev = null;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“分钟 延迟ms 内存MB”');
        const t = nonneg(f[0], '第 ' + r.n + ' 分钟');
        if (prev !== null && t <= prev) fail('第 ' + r.n + ' 行分钟必须严格递增');
        prev = t;
        xs.push(t);
        lat.push(nonneg(f[1], '第 ' + r.n + ' 行延迟'));
        mem.push(nonneg(f[2], '第 ' + r.n + ' 行内存'));
      }
      const latSlope = slope(xs, lat), memSlope = slope(xs, mem);
      const latChange = deltaPct(lat[0], lat[lat.length - 1]);
      const memChange = deltaPct(mem[0], mem[mem.length - 1]);
      const latMax = Math.max(...lat), latMaxIdx = lat.indexOf(latMax);
      const memMax = Math.max(...mem), memMaxIdx = mem.indexOf(memMax);
      const latBad = (latSlope > 0 && (latChange === null || latChange > 20));
      const memBad = (memSlope > 0 && (memChange === null || memChange > 10));
      return emit([
        '样本点：' + xs.length + '；观察跨度：' + fmt(xs[xs.length - 1] - xs[0]) + ' 分钟',
        '延迟：首值 ' + fmt(lat[0]) + ' → 末值 ' + fmt(lat[lat.length - 1]) + ' ms，变化 ' + (latChange === null ? '首值为 0，无法计算百分比' : (latChange >= 0 ? '+' : '') + fmt(latChange) + '%') + '，斜率 ' + (latSlope >= 0 ? '+' : '') + fmt(latSlope, 3) + ' ms/分钟；峰值 ' + fmt(latMax) + ' ms（第 ' + fmt(xs[latMaxIdx]) + ' 分钟）；判定：' + (latBad ? '延迟劣化' : '未见明显劣化'),
        '内存：首值 ' + fmt(mem[0]) + ' → 末值 ' + fmt(mem[mem.length - 1]) + ' MB，变化 ' + (memChange === null ? '首值为 0，无法计算百分比' : (memChange >= 0 ? '+' : '') + fmt(memChange) + '%') + '，斜率 ' + (memSlope >= 0 ? '+' : '') + fmt(memSlope, 3) + ' MB/分钟；峰值 ' + fmt(memMax) + ' MB（第 ' + fmt(xs[memMaxIdx]) + ' 分钟）；判定：' + (memBad ? '存在内存持续增长/泄漏迹象' : '未见明显内存增长'),
        '综合结论：' + (latBad || memBad ? '浸泡稳定性不足，建议延长观察并排查' + (latBad ? '延迟增长' : '') + (latBad && memBad ? '与' : '') + (memBad ? '内存增长' : '') : '延迟与内存趋势平稳')
      ]);
    }
  });

  /* 15. 多节点扩展效率 */
  add('perf-throughput-scale', 'dev', '多节点扩展效率',
    '格式：每行“节点数 吞吐QPS”，节点数为递增正整数且至少 2 行。以首个档位的单节点吞吐为基准，输出各档单节点吞吐、扩展效率、相对上一档的边际吞吐与边际效率；边际效率首次低于 60% 即视为收益递减点，推荐其前一档。',
    '1 1000\n2 1950\n3 2850\n4 3600\n5 4100', {
    '处理': s => {
      const rows = rowsOf(s, '请输入节点数与吞吐数据');
      if (rows.length < 2) fail('至少需要 2 个节点档位');
      const list = [];
      let prevNode = null;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“节点数 吞吐QPS”');
        const nodes = intIn(f[0], '第 ' + r.n + ' 行节点数', 1, 1000000);
        if (prevNode !== null && nodes <= prevNode) fail('第 ' + r.n + ' 行节点数必须严格递增');
        prevNode = nodes;
        list.push({ nodes, qps: nonneg(f[1], '第 ' + r.n + ' 行吞吐 QPS') });
      }
      const base = list[0].qps / list[0].nodes;
      if (!(base > 0)) fail('首个档位吞吐必须大于 0，才能计算扩展效率');
      let trigger = -1;
      const lines = ['基准：' + list[0].nodes + ' 节点时单节点吞吐 ' + fmt(base) + ' QPS', '节点数 | 吞吐QPS | 单节点QPS | 扩展效率 | 边际吞吐/节点 | 边际效率'];
      list.forEach((x, i) => {
        const per = x.qps / x.nodes, eff = per / base * 100;
        let marginalPer = null, marginalEff = null;
        if (i > 0) {
          marginalPer = (x.qps - list[i - 1].qps) / (x.nodes - list[i - 1].nodes);
          marginalEff = marginalPer / base * 100;
          if (trigger < 0 && marginalEff < 60) trigger = i;
        }
        lines.push(x.nodes + ' | ' + fmt(x.qps) + ' | ' + fmt(per) + ' | ' + fmt(eff) + '% | ' +
          (marginalPer === null ? '—' : fmt(marginalPer)) + ' | ' + (marginalEff === null ? '—' : fmt(marginalEff) + '%'));
      });
      const last = list[list.length - 1];
      const totalEff = (last.qps / last.nodes) / base * 100;
      lines.push('末档整体扩展效率：' + fmt(totalEff) + '%');
      if (trigger >= 0) {
        const rec = list[trigger - 1];
        lines.push('收益递减点：第 ' + list[trigger].nodes + ' 节点（边际效率 ' + fmt((list[trigger].qps - list[trigger - 1].qps) / (list[trigger].nodes - list[trigger - 1].nodes) / base * 100) + '% < 60%）');
        lines.push('推荐节点数：' + rec.nodes + '（继续扩容的单节点边际产出已明显下降）');
      } else if (last.qps < list[0].qps) {
        lines.push('吞吐在扩容后下降，建议回退到吞吐峰值档位：' + list.reduce((a, b) => b.qps > a.qps ? b : a).nodes + ' 节点');
      } else {
        lines.push('测试范围内未触发边际效率低于 60% 的收益递减点，可继续评估更高节点数');
      }
      return emit(lines);
    }
  });

  /* 16. 阶梯压测饱和点 */
  add('perf-ramp-analysis', 'dev', '阶梯压测饱和点',
    '格式：每行“并发数 吞吐QPS 平均延迟ms 错误率%”，并发数严格递增且至少 2 档。首档为基线；错误率首次 >1%，或吞吐增益 <10% 且延迟 >基线 1.5 倍的档位视为饱和触发点，推荐其前一档并发。',
    '10 500 40 0\n20 950 48 0.1\n40 1500 90 0.3\n80 1580 260 2.5', {
    '处理': s => {
      const rows = rowsOf(s, '请输入阶梯压测各档数据');
      if (rows.length < 2) fail('阶梯压测至少需要 2 个并发档位');
      const list = [];
      let prevC = null;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“并发数 吞吐QPS 平均延迟ms 错误率%”');
        const c = intIn(f[0], '第 ' + r.n + ' 行并发数', 1, 10000000);
        if (prevC !== null && c <= prevC) fail('第 ' + r.n + ' 行并发数必须严格递增');
        prevC = c;
        const qps = nonneg(f[1], '第 ' + r.n + ' 行吞吐 QPS');
        const lat = nonneg(f[2], '第 ' + r.n + ' 行平均延迟');
        const err = nonneg(f[3], '第 ' + r.n + ' 行错误率');
        if (err > 100) fail('第 ' + r.n + ' 行错误率不能超过 100%');
        list.push({ line: r.n, c, qps, lat, err });
      }
      const baseLat = list[0].lat;
      if (!(baseLat > 0)) fail('首档平均延迟必须大于 0，才能判断延迟放大倍数');
      let trigger = -1, triggerReason = '', errTrigger = -1, kneeTrigger = -1;
      if (list[0].err > 1) errTrigger = 0;
      const lines = ['档位 | 并发 | 吞吐QPS | 吞吐增益 | 延迟ms | 延迟倍数 | 错误率%'];
      list.forEach((x, i) => {
        let gain = null, ratio = x.lat / baseLat;
        if (i > 0) gain = list[i - 1].qps === 0 ? null : (x.qps - list[i - 1].qps) / list[i - 1].qps * 100;
        if (i > 0 && errTrigger < 0 && x.err > 1) errTrigger = i;
        if (i > 0 && kneeTrigger < 0 && ratio > 1.5 && (gain === null || gain < 10)) kneeTrigger = i;
        lines.push((i + 1) + ' | ' + x.c + ' | ' + fmt(x.qps) + ' | ' + (gain === null ? '—' : (gain >= 0 ? '+' : '') + fmt(gain) + '%') + ' | ' + fmt(x.lat) + ' | ' + fmt(ratio, 2) + ' 倍 | ' + fmt(x.err) + '%');
      });
      if (errTrigger >= 0 && (kneeTrigger < 0 || errTrigger <= kneeTrigger)) { trigger = errTrigger; triggerReason = '错误率 ' + fmt(list[errTrigger].err) + '% > 1%'; }
      else if (kneeTrigger >= 0) { trigger = kneeTrigger; triggerReason = '延迟放大到基线的 ' + fmt(list[kneeTrigger].lat / baseLat, 2) + ' 倍且吞吐增益低于 10%'; }
      const peak = list.reduce((a, b) => b.qps > a.qps ? b : a);
      lines.push('吞吐峰值：' + fmt(peak.qps) + ' QPS（并发 ' + peak.c + '）');
      if (trigger < 0) {
        lines.push('饱和触发点：测试范围内未触发');
        lines.push('推荐最大并发：' + list[list.length - 1].c + '（仅表示测试范围内可用，建议继续加压确认上限）');
        lines.push('结论：未见明显饱和或错误率超限');
      } else {
        lines.push('饱和触发点：并发 ' + list[trigger].c + '（第 ' + list[trigger].line + ' 行，' + triggerReason + '）');
        if (trigger === 0) lines.push('推荐最大并发：无安全档位（首档即触发饱和/错误阈值）');
        else lines.push('推荐最大并发：' + list[trigger - 1].c + '（饱和档位的前一档）');
        lines.push('结论：' + (errTrigger >= 0 ? '存在错误率超限，' : '') + '继续提高并发将进入饱和区');
      }
      return emit(lines);
    }
  });

  /* 17. 并发效率与 Little 校验 */
  add('perf-little-law', 'dev', '并发效率与 Little 校验',
    '格式：每行“并发数 吞吐QPS 平均延迟ms”，并发数为正整数。按 Little 定律推算平均在途并发 = 吞吐QPS × 平均延迟ms ÷ 1000，与声明并发数比较并计算偏差；同时输出单并发吞吐效率（QPS÷并发数）。偏差绝对值 >10% 标记为口径异常。',
    '10 200 45\n20 380 62\n40 600 85\n80 1250 52', {
    '处理': s => {
      const rows = rowsOf(s, '请输入并发、吞吐和平均延迟数据');
      const list = rows.map(r => {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“并发数 吞吐QPS 平均延迟ms”');
        const c = intIn(f[0], '第 ' + r.n + ' 行并发数', 1, 10000000);
        const qps = nonneg(f[1], '第 ' + r.n + ' 行吞吐 QPS');
        const lat = nonneg(f[2], '第 ' + r.n + ' 行平均延迟');
        const implied = qps * lat / 1000;
        const deviation = Math.abs(implied - c) / c * 100;
        return { line: r.n, c, qps, lat, implied, deviation, eff: qps / c };
      });
      const lines = ['并发 | 吞吐QPS | 平均延迟ms | Little 推算在途 | 偏差 | 单并发QPS | 校验'];
      list.forEach(x => {
        lines.push(x.c + ' | ' + fmt(x.qps) + ' | ' + fmt(x.lat) + ' | ' + fmt(x.implied) + ' | ' + fmt(x.deviation) + '% | ' + fmt(x.eff) + ' | ' + (x.deviation > 10 ? '偏差过大（口径或计时异常）' : '一致'));
      });
      const bad = list.filter(x => x.deviation > 10);
      const best = list.reduce((a, b) => b.eff > a.eff ? b : a);
      const peak = list.reduce((a, b) => b.qps > a.qps ? b : a);
      lines.push('Little 校验：' + bad.length + ' / ' + list.length + ' 档偏差超过 10%' + (bad.length ? '（第 ' + bad.map(x => x.line).join('、') + ' 行）' : ''));
      lines.push('峰值吞吐：' + fmt(peak.qps) + ' QPS（并发 ' + peak.c + '）；单并发效率最高：并发 ' + best.c + '（' + fmt(best.eff) + ' QPS/并发）');
      return emit(lines);
    }
  });

  /* 18. 接口流量与耗时贡献 */
  add('perf-request-mix', 'dev', '接口流量与耗时贡献',
    '格式：每行“接口 请求数 平均耗时ms”，接口名可含空格、末尾两项为数值，请求数为非负整数，接口不可重复。输出总请求、加权平均延迟、总耗时贡献（请求·秒），以及各接口请求占比与耗时贡献占比（按耗时贡献降序，最多 50 行）。',
    'GET /home 6000 45\nPOST /login 1500 180\nGET /orders 2000 120\nPOST /pay 500 350', {
    '处理': s => {
      const rows = rowsOf(s, '请输入接口、请求数和平均耗时');
      const map = new Map();
      for (const r of rows) {
        const [name, v] = nameAndValues(r.t, 2, '第 ' + r.n + ' 行');
        if (map.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        const count = intIn(v[0], '第 ' + r.n + ' 行请求数', 0, Number.MAX_SAFE_INTEGER);
        const lat = nonneg(v[1], '第 ' + r.n + ' 行平均耗时');
        map.set(name, { line: r.n, name, count, lat, work: count * lat });
      }
      const list = [...map.values()];
      const totalCount = sum(list.map(x => x.count));
      if (totalCount === 0) fail('请求数合计为 0，无法计算流量与耗时贡献');
      const totalWork = sum(list.map(x => x.work));
      list.sort((a, b) => b.work - a.work || a.name.localeCompare(b.name));
      const lines = [
        '总请求：' + fmtInt(totalCount) + '；加权平均延迟：' + fmt(totalWork / totalCount) + ' ms；总耗时贡献：' + fmt(totalWork / 1000) + ' 请求·秒'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '  请求 ' + fmtInt(x.count) + '（' + pct(x.count / totalCount) + '）  平均 ' + fmt(x.lat) + ' ms  耗时贡献 ' + pct(totalWork === 0 ? 0 : x.work / totalWork) + (totalWork === 0 ? '（总耗时贡献为 0）' : ''));
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      const topCount = list.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0];
      lines.push('请求量最高：' + topCount.name + '（' + pct(topCount.count / totalCount) + '）；耗时贡献最高：' + list[0].name + (totalWork === 0 ? '（总耗时贡献为 0）' : '（' + pct(list[0].work / totalWork) + '）'));
      return emit(lines);
    }
  });

  /* 19. 负载均衡分布 */
  add('perf-load-balance', 'dev', '负载均衡分布',
    '格式：每行“实例 请求数”，实例名不含逗号，请求数为非负整数，至少 2 个实例。输出各实例占比、最大/最小/极差比（最小为 0 时不计算）、总体变异系数 CV（总体标准差÷均值），并按 CV 判定均衡程度。',
    'node-a 2500\nnode-b 2450\nnode-c 2550\nnode-d 2480', {
    '处理': s => {
      const rows = rowsOf(s, '请输入实例请求数');
      if (rows.length < 2) fail('负载均衡分析至少需要 2 个实例');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const [name, v] = lastNumber(r.t, '第 ' + r.n + ' 行');
        if (seen.has(name)) fail('第 ' + r.n + ' 行实例重复：' + name);
        seen.add(name);
        const count = intIn(String(v), '第 ' + r.n + ' 行请求数', 0, Number.MAX_SAFE_INTEGER);
        list.push({ name, count });
      }
      const total = sum(list.map(x => x.count));
      if (total === 0) fail('请求总数合计为 0，无法分析负载分布');
      const n = list.length, avg = total / n;
      const variance = sum(list.map(x => (x.count - avg) ** 2)) / n;
      const sd = Math.sqrt(variance), cv = sd / avg;
      const max = Math.max(...list.map(x => x.count)), min = Math.min(...list.map(x => x.count));
      const level = cv <= 0.05 ? '很均衡' : cv <= 0.10 ? '基本均衡' : cv <= 0.20 ? '偏斜' : '严重失衡';
      const sorted = list.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      const over = list.filter(x => x.count > avg * 1.2).map(x => x.name);
      const under = list.filter(x => x.count < avg * 0.8).map(x => x.name);
      const lines = [
        '实例数：' + n + '；总请求：' + fmtInt(total) + '；均值：' + fmt(avg) + '；总体标准差：' + fmt(sd),
        '最大/最小/极差比：' + fmt(max) + ' / ' + fmt(min) + ' / ' + (min === 0 ? '最小为 0，无法计算' : fmt(max / min, 2)),
        '变异系数 CV：' + pct(cv) + '（判定：' + level + '；≤5% 很均衡，≤10% 基本均衡，≤20% 偏斜，>20% 严重失衡）'
      ];
      sorted.forEach(x => lines.push('  ' + x.name + '：' + fmtInt(x.count) + '（' + pct(x.count / total) + '，相对均值 ' + fmt(x.count / avg, 2) + ' 倍）'));
      lines.push('偏忙实例（>均值 120%）：' + (over.length ? over.join('、') : '无') + '；偏闲实例（<均值 80%）：' + (under.length ? under.join('、') : '无'));
      return emit(lines);
    }
  });

  /* 20. 重试放大分析 */
  add('perf-retry-amplification', 'dev', '重试放大分析',
    '格式：每行“接口 首次请求数 重试请求数 最终成功数”，均为非负整数，首次请求数 >0，最终成功数 ≤ 首次+重试，接口不可重复。输出总请求放大倍数=(首次+重试)÷首次、重试占比和有效成功率=最终成功÷总请求，放大倍数 >1.5 标记重试告警。',
    '查询接口 1000 300 980\n下单接口 500 80 520\n支付接口 400 240 430\n库存接口 800 40 810', {
    '处理': s => {
      const rows = rowsOf(s, '请输入接口重试数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“接口 首次请求数 重试请求数 最终成功数”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        seen.add(name);
        const first = intIn(f[1], '第 ' + r.n + ' 行首次请求数', 1, Number.MAX_SAFE_INTEGER);
        const retry = intIn(f[2], '第 ' + r.n + ' 行重试请求数', 0, Number.MAX_SAFE_INTEGER);
        const ok = intIn(f[3], '第 ' + r.n + ' 行最终成功数', 0, Number.MAX_SAFE_INTEGER);
        if (ok > first + retry) fail('第 ' + r.n + ' 行最终成功数不能大于首次请求数与重试请求数之和');
        const total = first + retry;
        list.push({ name, first, retry, ok, total, retryRate: retry / total * 100, amp: total / first, success: ok / total });
      }
      const tf = sum(list.map(x => x.first)), tr = sum(list.map(x => x.retry)), to = sum(list.map(x => x.ok));
      list.sort((a, b) => b.amp - a.amp || a.name.localeCompare(b.name));
      const lines = [
        '合计：首次请求 ' + fmtInt(tf) + '；重试请求 ' + fmtInt(tr) + '；总请求 ' + fmtInt(tf + tr),
        '整体请求放大倍数：' + fmt((tf + tr) / tf) + ' 倍；重试占比：' + pct(tr / (tf + tr)) + '；有效成功率：' + pct(to / (tf + tr)),
        '重试告警（放大 >1.5 倍）：' + (list.filter(x => x.amp > 1.5).map(x => x.name).join('、') || '无')
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：首次 ' + fmtInt(x.first) + '，重试 ' + fmtInt(x.retry) + '，总请求 ' + fmtInt(x.total) +
          '，放大 ' + fmt(x.amp) + ' 倍，重试占比 ' + pct(x.retryRate / 100) + '，有效率 ' + pct(x.success) + (x.amp > 1.5 ? '  [重试告警]' : ''));
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      lines.push('放大倍数最高：' + list[0].name + '（' + fmt(list[0].amp) + ' 倍）');
      return emit(lines);
    }
  });

  /* =====================================================================
   * 二、容量、资源与成本规划（21–40）
   * ===================================================================== */

  /* 21. 容量水位与余量 */
  add('perf-headroom', 'dev', '容量水位与余量',
    '格式：每行“服务 峰值QPS 容量QPS”，峰值 ≥0、容量 >0，服务名不可重复。输出各服务利用率与剩余 QPS，并按利用率分级：≤70% 充足、≤85% 关注、≤100% 紧张、>100% 过载。',
    '网关 800 2000\n订单 1700 2000\n搜索 930 1000\n支付 1250 1000', {
    '处理': s => {
      const rows = rowsOf(s, '请输入服务容量水位数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“服务 峰值QPS 容量QPS”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行服务重复：' + name);
        seen.add(name);
        const peak = nonneg(f[1], '第 ' + r.n + ' 行峰值 QPS');
        const cap = nonneg(f[2], '第 ' + r.n + ' 行容量 QPS', true);
        const util = peak / cap, remain = cap - peak;
        const level = util <= 0.70 ? '充足' : util <= 0.85 ? '关注' : util <= 1 ? '紧张' : '过载';
        list.push({ name, peak, cap, util, remain, level });
      }
      const totalPeak = sum(list.map(x => x.peak)), totalCap = sum(list.map(x => x.cap));
      const count = { '充足': 0, '关注': 0, '紧张': 0, '过载': 0 };
      list.forEach(x => count[x.level]++);
      list.sort((a, b) => b.util - a.util || a.name.localeCompare(b.name));
      const lines = [
        '服务数：' + list.length + '；总峰值 ' + fmt(totalPeak) + ' QPS / 总容量 ' + fmt(totalCap) + ' QPS，整体利用率 ' + pct(totalPeak / totalCap),
        '水位分布：充足 ' + count['充足'] + '，关注 ' + count['关注'] + '，紧张 ' + count['紧张'] + '，过载 ' + count['过载']
      ];
      list.forEach(x => {
        lines.push(x.name + '：峰值 ' + fmt(x.peak) + ' / 容量 ' + fmt(x.cap) + ' QPS，利用率 ' + pct(x.util) + '，' +
          (x.remain >= 0 ? '剩余 ' + fmt(x.remain) + ' QPS' : '缺口 ' + fmt(-x.remain) + ' QPS') + '，判定：' + x.level);
      });
      lines.push('结论：' + (count['过载'] ? '存在过载服务，需立即扩容或限流' : count['紧张'] ? '存在紧张服务，建议尽快安排扩容' : count['关注'] ? '整体可用，但有关注服务需持续观察' : '容量充足'));
      return emit(lines);
    }
  });

  /* 22. 副本数规划 */
  add('perf-autoscale', 'dev', '副本数规划',
    '格式：每行“服务 峰值QPS 单副本QPS 目标利用率%”，峰值 ≥0、单副本QPS >0、目标利用率在 (0,100]，服务名不可重复。所需副本=向上取整(峰值 ÷ (单副本QPS × 目标利用率))，输出实际利用率与富余 QPS。',
    '网关 1200 500 70\n订单 950 120 60\n搜索 420 300 50', {
    '处理': s => {
      const rows = rowsOf(s, '请输入副本规划数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“服务 峰值QPS 单副本QPS 目标利用率%”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行服务重复：' + name);
        seen.add(name);
        const peak = nonneg(f[1], '第 ' + r.n + ' 行峰值 QPS');
        const per = nonneg(f[2], '第 ' + r.n + ' 行单副本 QPS', true);
        const target = nonneg(f[3], '第 ' + r.n + ' 行目标利用率', true);
        if (target > 100) fail('第 ' + r.n + ' 行目标利用率不能超过 100%');
        const raw = peak / (per * target / 100);
        const replicas = peak === 0 ? 0 : Math.max(1, Math.ceil(raw - 1e-12));
        if (replicas > 1000000) fail('第 ' + r.n + ' 行所需副本数超过 100 万，请检查 QPS 或单副本容量');
        const actualUtil = replicas === 0 ? 0 : peak / (replicas * per) * 100;
        list.push({ name, peak, per, target, replicas, actualUtil, spare: replicas * per - peak });
      }
      list.sort((a, b) => b.replicas - a.replicas || a.name.localeCompare(b.name));
      const totalReplicas = sum(list.map(x => x.replicas));
      const lines = ['服务数：' + list.length + '；规划副本合计：' + fmtInt(totalReplicas) + ' 个'];
      list.forEach(x => {
        lines.push(x.name + '：峰值 ' + fmt(x.peak) + ' QPS，单副本 ' + fmt(x.per) + ' QPS，目标利用率 ' + fmt(x.target) + '% → 需要 ' + fmtInt(x.replicas) + ' 个副本' +
          (x.replicas === 0 ? '（峰值为 0，无需副本）' : '；实际利用率 ' + fmt(x.actualUtil) + '%，富余 ' + fmt(x.spare) + ' QPS'));
      });
      return emit(lines);
    }
  });

  /* 23. 增长预测与扩容 */
  add('perf-growth-plan', 'dev', '增长预测与扩容',
    '格式：首行“月增长率% 预测月数 冗余系数”（增长率 −99–100，月数 1–120 整数，冗余系数 1–10，如 1.2 表示预留 20%），其后每行“服务 当前峰值QPS 单副本QPS”。按当前峰值×(1+月增长率)^月数 预测，再乘冗余系数并向上取整得到规划副本数；输出预测 QPS、规划副本数与预测利用率。',
    '10 6 1.2\n网关 800 1000\n订单 1500 600\n搜索 300 500', {
    '处理': s => {
      const rows = rowsOf(s, '请输入增长配置和服务容量数据');
      if (rows.length < 2) fail('首行输入“月增长率% 预测月数 冗余系数”，后续至少一行服务数据');
      const cfg = fieldsOf(rows[0].t);
      if (cfg.length !== 3) fail('首行须为 3 项：月增长率% 预测月数 冗余系数');
      const rate = parseNum(cfg[0], '月增长率');
      if (rate <= -100 || rate > 100) fail('月增长率须大于 −100% 且不超过 100%');
      const months = intIn(cfg[1], '预测月数', 1, 120);
      const buffer = nonneg(cfg[2], '冗余系数', true);
      if (buffer < 1) fail('冗余系数不能小于 1（例如 1.2 表示预留 20% 余量）');
      if (buffer > 10) fail('冗余系数不能大于 10');
      const seen = new Set(), list = [];
      for (const r of rows.slice(1)) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“服务 当前峰值QPS 单副本QPS”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行服务重复：' + name);
        seen.add(name);
        const peak = nonneg(f[1], '第 ' + r.n + ' 行当前峰值 QPS');
        const per = nonneg(f[2], '第 ' + r.n + ' 行单副本 QPS', true);
        const forecast = peak * ((1 + rate / 100) ** months);
        if (!Number.isFinite(forecast)) fail('第 ' + r.n + ' 行预测 QPS 超出可计算范围');
        const target = forecast * buffer;
        const replicas = forecast === 0 ? 0 : Math.max(1, Math.ceil(target / per - 1e-12));
        if (replicas > 1000000) fail('第 ' + r.n + ' 行所需副本数超过 100 万，请检查预测参数');
        const util = replicas === 0 ? 0 : forecast / (replicas * per) * 100;
        list.push({ name, peak, per, forecast, target, replicas, util });
      }
      list.sort((a, b) => b.replicas - a.replicas || a.name.localeCompare(b.name));
      const factor = (1 + rate / 100) ** months;
      const lines = [
        '预测参数：月增长率 ' + fmt(rate) + '%，' + months + ' 个月后流量系数 ' + fmt(factor, 4) + ' 倍，冗余系数 ' + fmt(buffer),
        '服务数：' + list.length + '；预测总 QPS：' + fmt(sum(list.map(x => x.forecast))) + '；规划副本合计：' + fmtInt(sum(list.map(x => x.replicas)))
      ];
      list.forEach(x => {
        lines.push(x.name + '：当前 ' + fmt(x.peak) + ' → 预测 ' + fmt(x.forecast) + ' QPS，含冗余目标 ' + fmt(x.target) + ' QPS ÷ 单副本 ' + fmt(x.per) + ' → 需 ' + fmtInt(x.replicas) + ' 个副本，预测利用率 ' + fmt(x.util) + '%');
      });
      const zeroNow = list.filter(x => x.peak === 0 && x.forecast === 0).map(x => x.name);
      lines.push('结论：建议按预测月数提前准备上述副本；冗余系数 ' + fmt(buffer) + ' 已计入目标容量' + (zeroNow.length ? '；当前与预测均为 0 的服务：' + zeroNow.join('、') : ''));
      return emit(lines);
    }
  });

  /* 24. 响应带宽估算 */
  add('perf-bandwidth', 'dev', '响应带宽估算',
    '格式：每行“接口 平均响应KB 峰值QPS”，接口名可含空格、末尾两项为非负数值，接口不可重复。KB 按 1024 字节、Mbps 按 10^6 bit/s 换算；输出各接口 MB/s 与 Mbps、总带宽、加 30% 余量后的推荐带宽，以及 1Gbps/10Gbps 网卡所需数量（向上取整）。',
    '静态资源 120 200\nAPI 接口 8 800\n图片服务 300 50', {
    '处理': s => {
      const rows = rowsOf(s, '请输入接口响应大小和峰值 QPS');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const [name, v] = nameAndValues(r.t, 2, '第 ' + r.n + ' 行');
        if (seen.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        seen.add(name);
        const kb = nonneg(v[0], '第 ' + r.n + ' 行平均响应 KB');
        const qps = nonneg(v[1], '第 ' + r.n + ' 行峰值 QPS');
        const kbps = kb * qps;
        list.push({ name, kb, qps, kbps, mbps: kbps / 1024, mbpsNet: kbps * 1024 * 8 / 1e6 });
      }
      const totalKbps = sum(list.map(x => x.kbps));
      if (!(totalKbps > 0)) fail('平均响应大小与峰值 QPS 的乘积均为 0，无需估算带宽');
      list.sort((a, b) => b.mbpsNet - a.mbpsNet || a.name.localeCompare(b.name));
      const totalMB = totalKbps / 1024, totalMbps = totalKbps * 1024 * 8 / 1e6;
      const recMbps = totalMbps * 1.3;
      const nic1 = Math.max(1, Math.ceil(recMbps / 1000 - 1e-12)), nic10 = Math.max(1, Math.ceil(recMbps / 10000 - 1e-12));
      const lines = [
        '总吞吐：' + fmt(totalMB) + ' MB/s；总带宽：' + fmt(totalMbps) + ' Mbps（KB=1024 字节，Mbps=10^6 bit/s）',
        '含 30% 余量的推荐带宽：' + fmt(recMbps) + ' Mbps',
        '网卡数量：1Gbps 网卡 ' + nic1 + ' 张，10Gbps 网卡 ' + nic10 + ' 张（向上取整，不含链路聚合冗余）'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.kb) + ' KB × ' + fmt(x.qps) + ' QPS = ' + fmt(x.mbps) + ' MB/s（' + fmt(x.mbpsNet) + ' Mbps），占总带宽 ' + pct(x.mbpsNet / totalMbps) + '');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      lines.push('带宽占用最高：' + list[0].name + '（' + pct(list[0].mbpsNet / totalMbps) + '）');
      return emit(lines);
    }
  });

  /* 25. 连接池规模规划 */
  add('perf-connection-pool', 'dev', '连接池规模规划',
    '格式：每行“服务 QPS 平均事务耗时ms 目标占用率%”，QPS ≥0、耗时 ≥0、目标占用率在 (0,100]，服务不可重复。并发需求=QPS×耗时ms÷1000；有流量时建议连接数=向上取整(并发需求÷目标占用率)，最小为 1；输出建议连接数、实际占用率与空闲连接。',
    '订单服务 300 45 60\n搜索服务 1200 8 70\n支付服务 80 160 50', {
    '处理': s => {
      const rows = rowsOf(s, '请输入连接池规划数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“服务 QPS 平均事务耗时ms 目标占用率%”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行服务重复：' + name);
        seen.add(name);
        const qps = nonneg(f[1], '第 ' + r.n + ' 行 QPS');
        const msValue = nonneg(f[2], '第 ' + r.n + ' 行平均事务耗时');
        const target = nonneg(f[3], '第 ' + r.n + ' 行目标占用率', true);
        if (target > 100) fail('第 ' + r.n + ' 行目标占用率不能超过 100%');
        const conc = qps * msValue / 1000;
        let pool = 0;
        if (qps > 0) pool = Math.max(1, Math.ceil(conc / (target / 100) - 1e-12));
        if (pool > 1000000) fail('第 ' + r.n + ' 行建议连接数超过 100 万，请检查 QPS 或耗时');
        const util = pool === 0 ? 0 : conc / pool * 100;
        list.push({ name, qps, msValue, target, conc, pool, util, idle: pool - conc });
      }
      list.sort((a, b) => b.pool - a.pool || a.name.localeCompare(b.name));
      const lines = ['服务数：' + list.length + '；建议连接总数：' + fmtInt(sum(list.map(x => x.pool))) + '（有流量时每服务至少 1 个连接）'];
      list.forEach(x => {
        lines.push(x.name + '：QPS ' + fmt(x.qps) + '，平均耗时 ' + fmt(x.msValue) + ' ms → 并发需求 ' + fmt(x.conc) + '，目标占用 ' + fmt(x.target) + '% → 建议连接数 ' + fmtInt(x.pool) +
          (x.pool === 0 ? '（无流量）' : '；实际占用 ' + fmt(x.util) + '%，空闲 ' + fmt(x.idle) + ' 个'));
      });
      return emit(lines);
    }
  });

  /* 26. 内存占用估算 */
  add('perf-memory-footprint', 'dev', '内存占用估算',
    '格式：每行“组件 单元大小字节 数量”，单元大小为正整数、数量为非负整数，组件不可重复。按二进制单位换算（1 KiB=1024 字节），输出各组件的字节数、MiB、占比，以及总内存和前三名组件。',
    '会话缓存 2048 500000\n商品索引 512 800000\n日志缓冲 4096 20000\n连接状态 1024 30000', {
    '处理': s => {
      const rows = rowsOf(s, '请输入组件内存数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“组件 单元大小字节 数量”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行组件重复：' + name);
        seen.add(name);
        const unit = intIn(f[1], '第 ' + r.n + ' 行单元大小字节', 1, Number.MAX_SAFE_INTEGER);
        const count = intIn(f[2], '第 ' + r.n + ' 行数量', 0, Number.MAX_SAFE_INTEGER);
        const bytes = unit * count;
        if (!Number.isSafeInteger(bytes)) fail('第 ' + r.n + ' 行内存字节数超出安全整数范围');
        list.push({ name, unit, count, bytes });
      }
      const total = sum(list.map(x => x.bytes));
      list.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
      const lines = [
        '组件数：' + list.length + '；总内存：' + fmtInt(total) + ' 字节 = ' + fmt(total / 1048576) + ' MiB = ' + fmt(total / 1073741824, 4) + ' GiB（' + bytesFmt(total) + '）'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmtInt(x.unit) + ' 字节 × ' + fmtInt(x.count) + ' = ' + fmtInt(x.bytes) + ' 字节（' + fmt(x.bytes / 1048576) + ' MiB，' + (total === 0 ? '0%' : pct(x.bytes / total)) + '）');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个组件未展示');
      if (total === 0) lines.push('总内存为 0，请检查数量是否全部为 0');
      else lines.push('占用前三：' + list.slice(0, 3).map(x => x.name + '（' + pct(x.bytes / total) + '）').join('、'));
      return emit(lines);
    }
  });

  /* 27. 日志磁盘容量 */
  add('perf-disk-retention', 'dev', '日志磁盘容量',
    '格式：每行“数据集 日增量GB 保留天数 副本数”，日增量 >0，保留天数和副本数为正整数，数据集不可重复。容量=日增量×保留天数×副本数；输出各数据集容量（GB/TB，1 TB=1024 GB）、占比、总容量与最大占用数据集。',
    '访问日志 12.5 30 2\n应用日志 8.2 14 2\n审计日志 2.4 180 3\n指标数据 4.8 7 1', {
    '处理': s => {
      const rows = rowsOf(s, '请输入日志保留容量数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“数据集 日增量GB 保留天数 副本数”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行数据集重复：' + name);
        seen.add(name);
        const daily = nonneg(f[1], '第 ' + r.n + ' 行日增量 GB', true);
        const days = intIn(f[2], '第 ' + r.n + ' 行保留天数', 1, 100000);
        const copies = intIn(f[3], '第 ' + r.n + ' 行副本数', 1, 1000);
        const total = daily * days * copies;
        if (!Number.isFinite(total) || total > 1e12) fail('第 ' + r.n + ' 行容量超出可计算范围');
        list.push({ name, daily, days, copies, total });
      }
      const grand = sum(list.map(x => x.total));
      list.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      const lines = [
        '数据集数：' + list.length + '；总容量：' + fmt(grand) + ' GB = ' + fmt(grand / 1024, 4) + ' TB'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.daily) + ' GB/天 × ' + x.days + ' 天 × ' + x.copies + ' 副本 = ' + fmt(x.total) + ' GB（' + fmt(x.total / 1024, 4) + ' TB，' + pct(x.total / grand) + '）');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个数据集未展示');
      lines.push('占用最高：' + list[0].name + '（' + fmt(list[0].total) + ' GB，' + pct(list[0].total / grand) + '）');
      return emit(lines);
    }
  });

  /* 28. 窗口限流阈值评估 */
  add('perf-rate-limit', 'dev', '窗口限流阈值评估',
    '格式：每行“接口 窗口秒 限额请求数 峰值请求数”，窗口秒 >0，限额与峰值为非负整数，接口不可重复。判断窗口内峰值是否超过限额（峰值=限额视为正常），输出峰值/限额倍率、超出量与建议限额（至少设为峰值请求数），并汇总超限接口。',
    '下单 60 1000 1200\n查询 60 5000 4800\n支付 10 200 200\n登录 300 3000 3550', {
    '处理': s => {
      const rows = rowsOf(s, '请输入限流窗口评估数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“接口 窗口秒 限额请求数 峰值请求数”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        seen.add(name);
        const win = nonneg(f[1], '第 ' + r.n + ' 行窗口秒', true);
        const limit = intIn(f[2], '第 ' + r.n + ' 行限额请求数', 0, Number.MAX_SAFE_INTEGER);
        const peak = intIn(f[3], '第 ' + r.n + ' 行峰值请求数', 0, Number.MAX_SAFE_INTEGER);
        list.push({ name, win, limit, peak, exceeded: peak > limit, over: peak - limit, ratio: limit === 0 ? null : peak / limit });
      }
      list.sort((a, b) => (b.exceeded - a.exceeded) || ((b.ratio === null ? Infinity : b.ratio) - (a.ratio === null ? Infinity : a.ratio)) || a.name.localeCompare(b.name));
      const bad = list.filter(x => x.exceeded);
      const lines = [
        '接口数：' + list.length + '；超限接口：' + bad.length + ' 个（' + pct(bad.length / list.length) + '）'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '（窗口 ' + fmt(x.win) + ' 秒）：限额 ' + fmtInt(x.limit) + '，峰值 ' + fmtInt(x.peak) +
          '，倍率 ' + (x.ratio === null ? '限额为 0，无法计算倍率' : fmt(x.ratio) + ' 倍') + '，' +
          (x.exceeded ? '超限 ' + fmtInt(x.over) + ' 次，建议限额至少 ' + fmtInt(x.peak) + ' 次 [超限]' : '正常，余量 ' + fmtInt(-x.over) + ' 次'));
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      lines.push('结论：' + (bad.length ? '存在超限接口，峰值已超过窗口限额，请提高限额、拆分窗口或限流降级' : '所有接口峰值均在窗口限额内'));
      return emit(lines);
    }
  });

  /* 29. 缓存减负估算 */
  add('perf-cache-offload', 'dev', '缓存减负估算',
    '格式：每行“接口 总QPS 命中率% 回源平均耗时ms”，总QPS ≥0，命中率 0–100，回源耗时 ≥0，接口不可重复。回源QPS=总QPS×(1−命中率)，缓存减负QPS=总QPS×命中率；输出各接口与整体命中率、总回源 QPS、加权回源耗时和回源量最高接口。',
    '商品详情 5000 85 20\n搜索列表 2000 60 45\n用户资料 1000 90 12', {
    '处理': s => {
      const rows = rowsOf(s, '请输入缓存命中数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“接口 总QPS 命中率% 回源平均耗时ms”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        seen.add(name);
        const qps = nonneg(f[1], '第 ' + r.n + ' 行总 QPS');
        const hit = nonneg(f[2], '第 ' + r.n + ' 行命中率');
        if (hit > 100) fail('第 ' + r.n + ' 行命中率不能超过 100%');
        const originMs = nonneg(f[3], '第 ' + r.n + ' 行回源耗时');
        const hitQps = qps * hit / 100, originQps = qps - hitQps;
        list.push({ name, qps, hit, originMs, hitQps, originQps, originWork: originQps * originMs });
      }
      const totalQps = sum(list.map(x => x.qps)), totalHit = sum(list.map(x => x.hitQps)), totalOrigin = sum(list.map(x => x.originQps));
      const originWork = sum(list.map(x => x.originWork));
      list.sort((a, b) => b.originQps - a.originQps || a.name.localeCompare(b.name));
      const lines = [
        '总 QPS：' + fmt(totalQps) + '；被缓存命中（减负）：' + fmt(totalHit) + ' QPS；回源 QPS：' + fmt(totalOrigin),
        '整体缓存命中率：' + (totalQps === 0 ? '总 QPS 为 0，无法计算' : pct(totalHit / totalQps)) + '；加权回源耗时：' + (totalOrigin === 0 ? '无回源请求' : fmt(originWork / totalOrigin) + ' ms')
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：总 ' + fmt(x.qps) + ' QPS，命中 ' + fmt(x.hit) + '% → 命中 ' + fmt(x.hitQps) + ' QPS，回源 ' + fmt(x.originQps) + ' QPS，回源耗时 ' + fmt(x.originMs) + ' ms，回源耗时贡献 ' + (originWork === 0 ? '0%' : pct(x.originWork / originWork)) + '');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      lines.push('回源压力最高：' + (totalOrigin === 0 ? '无回源请求' : list[0].name + '（' + fmt(list[0].originQps) + ' QPS）'));
      return emit(lines);
    }
  });

  /* 30. 消息积压排空 */
  add('perf-queue-drain', 'dev', '消息积压排空',
    '格式：仅一行“当前积压条数 生产速率条每秒 消费速率条每秒”，三项均为非负数。净排空速率=消费−生产；净排空为正时输出排空时间，为零时输出产销平衡，为负时输出积压增长速度和 1 小时后预计积压。',
    '120000 80 150', {
    '处理': s => {
      const rows = rowsOf(s, '请输入积压量、生产速率和消费速率');
      if (rows.length !== 1) fail('只需一行数据：当前积压条数 生产速率 消费速率');
      const f = fieldsOf(rows[0].t);
      if (f.length !== 3) fail('格式应为“当前积压条数 生产速率条每秒 消费速率条每秒”');
      const backlog = nonneg(f[0], '当前积压'), prod = nonneg(f[1], '生产速率'), cons = nonneg(f[2], '消费速率');
      const net = cons - prod;
      const lines = ['当前积压：' + countFmt(backlog) + ' 条；生产：' + fmt(prod) + ' 条/秒；消费：' + fmt(cons) + ' 条/秒；净排空速率：' + fmt(net) + ' 条/秒'];
      if (backlog === 0 && net < 0) {
        lines.push('预计 1 小时后积压：' + countFmt(-net * 3600) + ' 条（积压将开始增长）');
        lines.push('结论：当前无积压，但消费速率低于生产速率，积压会持续增长');
      } else if (backlog === 0) {
        lines.push('排空时间：0 秒（当前无积压）');
        lines.push('结论：' + (net > 0 ? '消费能力大于生产，可及时消化新增消息' : '产销平衡，当前无积压'));
      } else if (net > 0) {
        const sec = backlog / net;
        lines.push('排空时间：' + humanSeconds(sec) + '（' + fmt(sec) + ' 秒）');
        lines.push('结论：消费速率大于生产速率，积压可被排空');
      } else if (net === 0) {
        lines.push('排空时间：无限（净排空速率为 0，永不排空）');
        lines.push('结论：产销完全平衡，积压将保持不变，需提高消费速率或限制生产');
      } else {
        const growth = -net;
        lines.push('排空时间：永不排空（消费速率低于生产速率）');
        lines.push('积压增长速度：' + fmt(growth) + ' 条/秒（' + countFmt(growth * 3600) + ' 条/小时）；预计 1 小时后积压：' + countFmt(backlog + growth * 3600) + ' 条');
        lines.push('结论：积压持续扩大，需立即扩容消费者或限流生产者');
      }
      return emit(lines);
    }
  });

  /* 31. 批处理窗口评估 */
  add('perf-batch-window', 'dev', '批处理窗口评估',
    '格式：首行“可用窗口分钟”（>0），其后每行“任务 记录数 每批条数 单批耗时秒 并行度”（任务名不含空格，记录数/每批条数/并行度为正整数，单批耗时>0）。任务按给定顺序串行执行，每个任务内分批并行：批次数=向上取整(记录数÷每批条数)，波次=向上取整(批次数÷并行度)，耗时=波次×单批耗时；汇总判断是否落在窗口内。',
    '30\n导出报表 20000 500 60 4\n清洗日志 90000 2000 45 3\n更新索引 50000 1000 30 2', {
    '处理': s => {
      const rows = rowsOf(s, '请输入批处理窗口和任务数据');
      if (rows.length < 2) fail('首行输入可用窗口分钟，后续至少一个任务');
      const winMin = nonneg(rows[0].t, '可用窗口分钟', true);
      const winSec = winMin * 60;
      const seen = new Set(), list = [];
      for (const r of rows.slice(1)) {
        const f = fieldsOf(r.t);
        if (f.length !== 5) fail('第 ' + r.n + ' 行格式应为“任务 记录数 每批条数 单批耗时秒 并行度”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行任务重复：' + name);
        seen.add(name);
        const rec = intIn(f[1], '第 ' + r.n + ' 行记录数', 1, Number.MAX_SAFE_INTEGER);
        const size = intIn(f[2], '第 ' + r.n + ' 行每批条数', 1, Number.MAX_SAFE_INTEGER);
        const batchSec = nonneg(f[3], '第 ' + r.n + ' 行单批耗时', true);
        const par = intIn(f[4], '第 ' + r.n + ' 行并行度', 1, 1000000);
        const batches = Math.ceil(rec / size);
        const waves = Math.ceil(batches / par);
        const sec = waves * batchSec;
        if (!Number.isFinite(sec)) fail('第 ' + r.n + ' 行任务耗时超出可计算范围');
        list.push({ name, rec, size, batchSec, par, batches, waves, sec });
      }
      const totalSec = sum(list.map(x => x.sec));
      const diff = winSec - totalSec;
      const lines = ['可用窗口：' + fmt(winMin) + ' 分钟（' + fmt(winSec) + ' 秒）；任务数：' + list.length];
      list.forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmtInt(x.rec) + ' 条 ÷ 每批 ' + fmtInt(x.size) + ' = ' + fmtInt(x.batches) + ' 批，并行度 ' + fmtInt(x.par) +
          ' → ' + fmtInt(x.waves) + ' 波 × ' + fmt(x.batchSec) + ' 秒 = ' + fmt(x.sec) + ' 秒（' + fmt(x.sec / 60) + ' 分钟）');
      });
      lines.push('串行总耗时：' + fmt(totalSec) + ' 秒（' + fmt(totalSec / 60) + ' 分钟）');
      if (diff >= -1e-9) {
        lines.push('结论：可在窗口内完成，剩余 ' + fmt(Math.max(0, diff) / 60) + ' 分钟（' + fmt(Math.max(0, diff)) + ' 秒）');
      } else {
        lines.push('结论：超出窗口 ' + fmt(-diff / 60) + ' 分钟（' + fmt(-diff) + ' 秒），建议增加并行度、调整批大小或拆分任务');
        lines.push('窗口占用率：' + pct(totalSec / winSec) + '（超过 100%）');
      }
      return emit(lines);
    }
  });

  /* 32. 压测机发压能力核对 */
  add('perf-loadgen-capacity', 'dev', '压测机发压能力核对',
    '格式：每行“压测机 实际发出QPS 目标QPS”，实际 ≥0、目标 >0，压测机不可重复。输出各压测机目标达成率（实际÷目标）、整体实际/目标 QPS、缺口与最弱压测机；整体实际 ≥ 目标判定为发压能力足够。',
    '压测机-1 950 1000\n压测机-2 900 1000\n压测机-3 950 1000', {
    '处理': s => {
      const rows = rowsOf(s, '请输入压测机发压数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“压测机 实际发出QPS 目标QPS”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行压测机重复：' + name);
        seen.add(name);
        const actual = nonneg(f[1], '第 ' + r.n + ' 行实际发出 QPS');
        const target = nonneg(f[2], '第 ' + r.n + ' 行目标 QPS', true);
        list.push({ name, actual, target, rate: actual / target, diff: actual - target });
      }
      const ta = sum(list.map(x => x.actual)), tt = sum(list.map(x => x.target));
      const enough = ta >= tt - 1e-9;
      const sorted = list.slice().sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name));
      const lines = [
        '压测机数：' + list.length + '；实际发压合计：' + fmt(ta) + ' QPS；目标合计：' + fmt(tt) + ' QPS；整体达成率：' + pct(ta / tt),
        '缺口/富余：' + (enough ? '富余 ' + fmt(ta - tt) + ' QPS' : '缺口 ' + fmt(tt - ta) + ' QPS'),
        '最弱压测机：' + sorted[0].name + '（达成率 ' + fmt(sorted[0].rate * 100) + '%）',
        '结论：' + (enough ? '整体发压能力足够，可覆盖目标 QPS' : '发压能力不足，建议增加压测机、降低单机连接开销或分压场景')
      ];
      sorted.forEach(x => {
        lines.push('  ' + x.name + '：实际 ' + fmt(x.actual) + ' / 目标 ' + fmt(x.target) + ' QPS，达成率 ' + fmt(x.rate * 100) + '%，' + (x.diff >= 0 ? '超目标 ' + fmt(x.diff) : '差 ' + fmt(-x.diff)) + ' QPS' + (x.diff < 0 ? ' [不足]' : ''));
      });
      return emit(lines);
    }
  });

  /* 33. 压测成本估算 */
  add('perf-cost-estimate', 'dev', '压测成本估算',
    '格式：每行“资源 单价元每小时 数量 使用小时”，单价 ≥0，数量和使用小时 >0，资源不可重复。费用=单价×数量×使用小时；输出各资源费用与占比、总费用、每小时合计费用（SUM(单价×数量)）及费用最高资源。',
    '压测机 1.8 12 6\n被测集群 4.2 6 6\n监控实例 0.6 2 6\n公网流量包 0.5 1 6', {
    '处理': s => {
      const rows = rowsOf(s, '请输入压测资源费用数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 4) fail('第 ' + r.n + ' 行格式应为“资源 单价元每小时 数量 使用小时”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行资源重复：' + name);
        seen.add(name);
        const price = nonneg(f[1], '第 ' + r.n + ' 行单价');
        const qty = nonneg(f[2], '第 ' + r.n + ' 行数量', true);
        const hours = nonneg(f[3], '第 ' + r.n + ' 行使用小时', true);
        const cost = price * qty * hours;
        if (!Number.isFinite(cost) || cost > 1e15) fail('第 ' + r.n + ' 行费用超出可计算范围');
        list.push({ name, price, qty, hours, cost, perHour: price * qty });
      }
      const total = sum(list.map(x => x.cost)), perHour = sum(list.map(x => x.perHour));
      list.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
      const lines = [
        '资源数：' + list.length + '；总费用：' + fmt(total) + ' 元；每小时合计费用：' + fmt(perHour) + ' 元/小时'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.price) + ' 元/小时 × ' + fmt(x.qty) + ' × ' + fmt(x.hours) + ' 小时 = ' + fmt(x.cost) + ' 元（' + (total === 0 ? '0%' : pct(x.cost / total)) + '）');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个资源未展示');
      lines.push('费用最高：' + list[0].name + '（' + fmt(list[0].cost) + ' 元' + (total === 0 ? '，总费用为 0' : '，' + pct(list[0].cost / total)) + '）');
      return emit(lines);
    }
  });

  /* 34. 响应压缩收益 */
  add('perf-compression-savings', 'dev', '响应压缩收益',
    '格式：每行“资源 原始KB 压缩后KB 日请求数”，资源名可含空格、末尾三项为数值；原始KB >0，压缩后KB 在 [0, 原始KB]，日请求数为非负整数，资源不可重复。输出单次节省 KB、压缩后体积占比、每日节省流量（GB/天，1 GB=1048576 KB）、整体节省比例及收益最高资源。',
    'JS 包 1200 360 80000\nAPI JSON 180 45 500000\n图片 WebP 3200 1400 30000\n字体文件 420 380 120000', {
    '处理': s => {
      const rows = rowsOf(s, '请输入资源压缩数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const [name, v] = nameAndValues(r.t, 3, '第 ' + r.n + ' 行');
        if (seen.has(name)) fail('第 ' + r.n + ' 行资源重复：' + name);
        seen.add(name);
        const raw = nonneg(v[0], '第 ' + r.n + ' 行原始 KB', true);
        const comp = nonneg(v[1], '第 ' + r.n + ' 行压缩后 KB');
        if (comp > raw) fail('第 ' + r.n + ' 行压缩后体积不能大于原始体积');
        const reqs = intIn(v[2], '第 ' + r.n + ' 行日请求数', 0, Number.MAX_SAFE_INTEGER);
        const saved = raw - comp, savedKB = saved * reqs, rawKB = raw * reqs;
        if (!Number.isFinite(savedKB)) fail('第 ' + r.n + ' 行日流量超出可计算范围');
        list.push({ name, raw, comp, reqs, saved, savedKB, rawKB, keep: comp / raw });
      }
      const totalSaved = sum(list.map(x => x.savedKB)), totalRaw = sum(list.map(x => x.rawKB));
      list.sort((a, b) => b.savedKB - a.savedKB || a.name.localeCompare(b.name));
      const lines = [
        '资源数：' + list.length + '；原始日流量：' + fmt(totalRaw / 1048576) + ' GB/天；节省流量：' + fmt(totalSaved / 1048576) + ' GB/天（' + fmt(totalSaved / 1024) + ' MB/天）',
        '整体压缩节省比例：' + (totalRaw === 0 ? '原始日流量为 0，无法计算' : pct(totalSaved / totalRaw))
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.raw) + ' → ' + fmt(x.comp) + ' KB（保留 ' + fmt(x.keep * 100) + '%，节省 ' + fmt(x.saved) + ' KB/次）；' +
          fmtInt(x.reqs) + ' 次/天 → 节省 ' + fmt(x.savedKB / 1048576) + ' GB/天，占节省总量 ' + (totalSaved === 0 ? '0%' : pct(x.savedKB / totalSaved)) + '');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个资源未展示');
      lines.push('节省最高：' + list[0].name + '（' + fmt(list[0].savedKB / 1048576) + ' GB/天' + (totalSaved === 0 ? '，总节省为 0' : '，' + pct(list[0].savedKB / totalSaved)) + '）');
      return emit(lines);
    }
  });

  /* 35. 连接复用收益 */
  add('perf-connection-reuse', 'dev', '连接复用收益',
    '格式：每行“接口 总请求数 新建连接数 单次建连耗时ms”，接口名可含空格、末尾三项为数值；总请求数为正整数，新建连接数在 [0, 总请求数]，建连耗时 ≥0，接口不可重复。输出各接口新建连接比例、复用率、建连总耗时（秒）与摊到每次请求的建连耗时（ms）；整体汇总并计算全部复用可节省的建连时间。',
    'API 接口 200000 40000 18\n静态资源 500000 10000 22\n上传接口 20000 15000 35', {
    '处理': s => {
      const rows = rowsOf(s, '请输入连接复用数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const [name, v] = nameAndValues(r.t, 3, '第 ' + r.n + ' 行');
        if (seen.has(name)) fail('第 ' + r.n + ' 行接口重复：' + name);
        seen.add(name);
        const total = intIn(v[0], '第 ' + r.n + ' 行总请求数', 1, Number.MAX_SAFE_INTEGER);
        const created = intIn(v[1], '第 ' + r.n + ' 行新建连接数', 0, total, '第 ' + r.n + ' 行新建连接数须为 0 到总请求数的整数');
        const connMs = nonneg(v[2], '第 ' + r.n + ' 行单次建连耗时');
        const handshakeSec = created * connMs / 1000;
        list.push({ name, total, created, connMs, newRate: created / total, reuseRate: 1 - created / total, handshakeSec, perReqMs: created * connMs / total });
      }
      const tt = sum(list.map(x => x.total)), tc = sum(list.map(x => x.created)), th = sum(list.map(x => x.handshakeSec));
      list.sort((a, b) => b.newRate - a.newRate || a.name.localeCompare(b.name));
      const lines = [
        '总请求：' + fmtInt(tt) + '；新建连接：' + fmtInt(tc) + '（' + pct(tc / tt) + '）；整体连接复用率：' + pct(1 - tc / tt),
        '建连总耗时：' + fmt(th) + ' 秒（' + fmt(th / 60) + ' 分钟）；若全部复用可节省约 ' + fmt(th) + ' 秒建连耗时；当前摊到每次请求：' + fmt(sum(list.map(x => x.created * x.connMs)) / tt) + ' ms'
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：请求 ' + fmtInt(x.total) + '，新建 ' + fmtInt(x.created) + '（' + pct(x.newRate) + '），复用率 ' + pct(x.reuseRate) +
          '，建连耗时 ' + fmt(x.handshakeSec) + ' 秒（摊薄 ' + fmt(x.perReqMs) + ' ms/请求）');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个接口未展示');
      lines.push('新建连接比例最高：' + list[0].name + '（' + pct(list[0].newRate) + '），优先检查该接口的连接池或 Keep-Alive 配置');
      return emit(lines);
    }
  });

  /* 36. 实例规格选型 */
  add('perf-instance-sizing', 'dev', '实例规格选型',
    '格式：首行“目标QPS”（正数），其后每行“规格 单实例QPS 月成本元”，单实例QPS >0、月成本 ≥0，规格不可重复。所需实例数=向上取整(目标QPS÷单实例QPS)，总月成本=实例数×月成本；按总月成本升序输出，并计算每万 QPS 月成本和相对最优方案的成本溢价，给出最省钱规格。',
    '5000\n小规格 200 300\n中规格 800 900\n大规格 2000 1900', {
    '处理': s => {
      const rows = rowsOf(s, '请输入目标 QPS 和实例规格');
      if (rows.length < 2) fail('首行输入目标 QPS，后续至少一行规格数据');
      const target = nonneg(rows[0].t, '目标 QPS', true);
      const seen = new Set(), list = [];
      for (const r of rows.slice(1)) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“规格 单实例QPS 月成本元”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行规格重复：' + name);
        seen.add(name);
        const per = nonneg(f[1], '第 ' + r.n + ' 行单实例 QPS', true);
        const price = nonneg(f[2], '第 ' + r.n + ' 行月成本');
        const count = Math.max(1, Math.ceil(target / per - 1e-12));
        if (count > 1000000) fail('第 ' + r.n + ' 行所需实例数超过 100 万，请检查目标 QPS 或规格容量');
        const total = count * price, capacity = count * per;
        list.push({ name, per, price, count, total, cap: capacity, util: target / capacity * 100, perWan: total * 10000 / target });
      }
      list.sort((a, b) => a.total - b.total || a.name.localeCompare(b.name));
      const best = list[0], worst = list[list.length - 1];
      const lines = ['目标 QPS：' + fmt(target) + '；候选规格：' + list.length + '；最省钱规格：' + best.name + '（' + fmtInt(best.count) + ' 实例，' + fmt(best.total) + ' 元/月）'];
      list.forEach((x, i) => {
        const premium = best.total === 0 ? 0 : (x.total - best.total) / best.total * 100;
        lines.push((i + 1) + '. ' + x.name + '：单实例 ' + fmt(x.per) + ' QPS，月成本 ' + fmt(x.price) + ' 元 → ' + fmtInt(x.count) + ' 实例，总月成本 ' + fmt(x.total) + ' 元，实际利用率 ' + fmt(x.util) + '%，每万 QPS 成本 ' + (target > 0 ? fmt(x.perWan) + ' 元' : '不适用') + (i === 0 ? '  [最优]' : '，比最优高 ' + fmt(premium) + '%'));
      });
      lines.push('最贵方案 vs 最优：' + worst.name + ' 比 ' + best.name + ' 每月多花 ' + fmt(worst.total - best.total) + ' 元' + (best.total === 0 ? '（最优方案成本为 0）' : '（+' + fmt((worst.total - best.total) / best.total * 100) + '%）'));
      return emit(lines);
    }
  });

  /* 37. CPU 热点函数分析 */
  add('perf-cpu-hotspots', 'dev', 'CPU 热点函数分析',
    '格式：每行“函数 自身耗时ms”，函数名可含空格但末尾须为数值，耗时 ≥0，同名函数自动累加。输出总耗时、函数数、按耗时降序的 Top 10（含占比与累计占比），以及累计耗时达到 80% 所需函数数（帕累托热点）。总耗时须大于 0。',
    'OrderService.create 4200\nJsonUtil.serialize 2100\nDb.query 1800\nAuth.verify 900\nLogger.write 600\nCache.get 400', {
    '处理': s => {
      const rows = rowsOf(s, '请输入函数自身耗时数据');
      const map = new Map();
      for (const r of rows) {
        const [name, val] = lastNumber(r.t, '第 ' + r.n + ' 行');
        map.set(name, (map.get(name) || 0) + val);
      }
      const list = [...map.entries()].map(([name, value]) => ({ name, value }));
      const total = sum(list.map(x => x.value));
      if (!(total > 0)) fail('总耗时必须大于 0，无法计算热点占比');
      list.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
      let cum = 0, need80 = 0;
      for (let i = 0; i < list.length; i++) {
        cum += list[i].value;
        if (need80 === 0 && cum / total >= 0.8 - 1e-12) need80 = i + 1;
      }
      const lines = [
        '总耗时：' + fmt(total) + ' ms；函数数：' + list.length + '；Top 1 占比：' + pct(list[0].value / total),
        '累计耗时达到 80% 需要 ' + need80 + ' 个函数（共 ' + list.length + ' 个）',
        '热点排行（自身耗时降序，最多 10 个）：'
      ];
      let running = 0;
      list.slice(0, 10).forEach((x, i) => {
        running += x.value;
        lines.push((i + 1) + '. ' + x.name + '：' + fmt(x.value) + ' ms，占比 ' + pct(x.value / total) + '，累计 ' + pct(running / total));
      });
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个函数未展示，合计 ' + pct((total - running) / total));
      lines.push('结论：优先优化 ' + list.slice(0, need80).map(x => x.name).join('、') + ' 等累计占 80% 耗时的热点函数');
      return emit(lines);
    }
  });

  /* 38. GC 停顿分析 */
  add('perf-gc-pause', 'dev', 'GC 停顿分析',
    '格式：首行“观测时长分钟”（>0），其后每行“GC类型 次数 总停顿ms 最大停顿ms”，次数为正整数，最大停顿 ≤ 总停顿且总停顿不得超过观测时长。输出各类型平均停顿、总停顿、停顿时间占比（总停顿÷观测时长），以及总体 GC 次数、平均停顿、最大单次停顿与占比判定（≥1% 偏高）。',
    '60\nYoung GC 240 4800 45\nFull GC 6 3600 850\nRemark 12 600 80', {
    '处理': s => {
      const rows = rowsOf(s, '请输入观测时长和 GC 数据');
      if (rows.length < 2) fail('首行输入观测时长（分钟），后续至少一行 GC 数据');
      const minutes = nonneg(rows[0].t, '观测时长（分钟）', true);
      const uptimeMs = minutes * 60000;
      const seen = new Set(), list = [];
      for (const r of rows.slice(1)) {
        const m = r.t.match(/^(.+?)[\s,，]+(\d+)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+))[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+))$/);
        if (!m) fail('第 ' + r.n + ' 行格式应为“GC类型 次数 总停顿ms 最大停顿ms”');
        const name = m[1].trim();
        if (!name) fail('第 ' + r.n + ' 行 GC 类型不能为空');
        if (seen.has(name)) fail('第 ' + r.n + ' 行 GC 类型重复：' + name);
        seen.add(name);
        const count = intIn(m[2], '第 ' + r.n + ' 行次数', 1, 100000000);
        const total = nonneg(m[3], '第 ' + r.n + ' 行总停顿');
        const max = nonneg(m[4], '第 ' + r.n + ' 行最大停顿');
        if (max > total + 1e-9) fail('第 ' + r.n + ' 行最大停顿不能大于总停顿');
        if (total > uptimeMs + 1e-9) fail('第 ' + r.n + ' 行总停顿超过观测时长，请检查数据与单位');
        list.push({ name, count, total, max, avg: total / count, share: total / uptimeMs });
      }
      const totalCount = sum(list.map(x => x.count)), totalPause = sum(list.map(x => x.total));
      if (totalPause > uptimeMs + 1e-9) fail('全部 GC 总停顿超过观测时长，请检查数据');
      const overallShare = totalPause / uptimeMs;
      list.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      const maxEntry = list.slice().sort((a, b) => b.max - a.max || a.name.localeCompare(b.name))[0];
      const lines = [
        '观测时长：' + fmt(minutes) + ' 分钟（' + fmtInt(uptimeMs) + ' ms）；GC 总次数：' + fmtInt(totalCount) + '；总停顿：' + fmt(totalPause) + ' ms（' + fmt(totalPause / 1000) + ' 秒）',
        '停顿时间占比：' + pct(overallShare) + '（判定：' + (overallShare >= 0.01 ? '偏高，≥1%' : '可接受，<1%') + '）；总体平均每次停顿：' + fmt(totalPause / totalCount) + ' ms',
        '最长单次停顿：' + fmt(maxEntry.max) + ' ms（' + maxEntry.name + '）'
      ];
      list.forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + fmtInt(x.count) + ' 次，总停顿 ' + fmt(x.total) + ' ms，平均 ' + fmt(x.avg) + ' ms，最大 ' + fmt(x.max) + ' ms，占观测时长 ' + pct(x.share));
      });
      return emit(lines);
    }
  });

  /* 39. 锁竞争热点分析 */
  add('perf-lock-contention', 'dev', '锁竞争热点分析',
    '格式：每行“锁名称 等待次数 总等待ms 持有次数 总持有ms”，锁名称可含空格但后四项须为数字；次数为非负整数，耗时为非负毫秒，锁名称不可重复。输出每把锁的平均等待、竞争比（等待次数÷持有次数，持有次数为 0 时不计算）、总等待占比；总等待占比 ≥50% 的最高锁判定为集中热点。',
    'order:lock 320 19200 5000 4200\ninventory:lock 80 14400 2000 3600\nuser:lock 40 1200 3000 1500', {
    '处理': s => {
      const rows = rowsOf(s, '请输入锁竞争数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const m = r.t.match(/^(.+?)[\s,，]+(\d+)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+))[\s,，]+(\d+)[\s,，]+([+-]?(?:\d+\.?\d*|\.\d+))$/);
        if (!m) fail('第 ' + r.n + ' 行格式应为“锁名称 等待次数 总等待ms 持有次数 总持有ms”');
        const name = m[1].trim();
        if (!name) fail('第 ' + r.n + ' 行锁名称不能为空');
        if (seen.has(name)) fail('第 ' + r.n + ' 行锁名称重复：' + name);
        seen.add(name);
        const waits = intIn(m[2], '第 ' + r.n + ' 行等待次数', 0, 1000000000);
        const waitMs = nonneg(m[3], '第 ' + r.n + ' 行总等待');
        const holds = intIn(m[4], '第 ' + r.n + ' 行持有次数', 0, 1000000000);
        const holdMs = nonneg(m[5], '第 ' + r.n + ' 行总持有');
        list.push({ name, waits, waitMs, holds, holdMs, avgWait: waits === 0 ? 0 : waitMs / waits, avgHold: holds === 0 ? 0 : holdMs / holds, ratio: holds === 0 ? null : waits / holds });
      }
      const totalWaitMs = sum(list.map(x => x.waitMs)), totalWaits = sum(list.map(x => x.waits)), totalHoldMs = sum(list.map(x => x.holdMs));
      list.sort((a, b) => b.waitMs - a.waitMs || a.name.localeCompare(b.name));
      const lines = [
        '锁数量：' + list.length + '；总等待次数：' + fmtInt(totalWaits) + '；总等待时间：' + fmt(totalWaitMs) + ' ms；总持有时间：' + fmt(totalHoldMs) + ' ms',
        '整体平均每次等待：' + (totalWaits === 0 ? '无等待' : fmt(totalWaitMs / totalWaits) + ' ms')
      ];
      list.slice(0, 50).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：等待 ' + fmtInt(x.waits) + ' 次 / ' + fmt(x.waitMs) + ' ms（平均 ' + fmt(x.avgWait) + ' ms），持有 ' + fmtInt(x.holds) + ' 次 / ' + fmt(x.holdMs) + ' ms（平均 ' + fmt(x.avgHold) + ' ms），竞争比 ' +
          (x.ratio === null ? '不适用（持有次数为 0）' : fmt(x.ratio, 3)) + '，等待占比 ' + (totalWaitMs === 0 ? '0%' : pct(x.waitMs / totalWaitMs)) + '');
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 把锁未展示');
      const topShare = totalWaitMs === 0 ? 0 : list[0].waitMs / totalWaitMs;
      lines.push('结论：' + (totalWaitMs === 0 ? '没有锁等待耗时' : topShare >= 0.5 ? '锁等待集中在 ' + list[0].name + '（占 ' + pct(topShare) + '），优先优化该锁粒度或持有时间' : '锁等待分布较分散，最高为 ' + list[0].name + '（占 ' + pct(topShare) + '），建议结合竞争比综合排查'));
      return emit(lines);
    }
  });

  /* 40. 吞吐性价比排行 */
  add('perf-value-ranking', 'dev', '吞吐性价比排行',
    '格式：每行“方案 月成本元 吞吐QPS”，月成本 >0、吞吐 >0，方案名不可重复。计算每千 QPS 月成本=月成本÷(吞吐÷1000) 和每万元月成本可买 QPS=吞吐÷(月成本÷10000)；按每千 QPS 成本升序排列（越低越划算），输出最优方案及相对最优的成本溢价。',
    '方案A 1200 3000\n方案B 1800 5200\n方案C 2600 6000', {
    '处理': s => {
      const rows = rowsOf(s, '请输入方案成本与吞吐数据');
      const seen = new Set(), list = [];
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“方案 月成本元 吞吐QPS”');
        const name = f[0];
        if (seen.has(name)) fail('第 ' + r.n + ' 行方案重复：' + name);
        seen.add(name);
        const cost = nonneg(f[1], '第 ' + r.n + ' 行月成本', true);
        const qps = nonneg(f[2], '第 ' + r.n + ' 行吞吐 QPS', true);
        list.push({ name, cost, qps, perK: cost * 1000 / qps, qpsPerWan: qps * 10000 / cost });
      }
      list.sort((a, b) => a.perK - b.perK || a.name.localeCompare(b.name));
      const best = list[0], worst = list[list.length - 1];
      const lines = ['方案数：' + list.length + '；性价比最优：' + best.name + '（每千 QPS 月成本 ' + fmt(best.perK) + ' 元，每万元月成本可买 ' + fmt(best.qpsPerWan) + ' QPS）'];
      list.slice(0, 50).forEach((x, i) => {
        const premium = best.perK === 0 ? 0 : (x.perK - best.perK) / best.perK * 100;
        lines.push((i + 1) + '. ' + x.name + '：月成本 ' + fmt(x.cost) + ' 元，吞吐 ' + fmt(x.qps) + ' QPS → 每千 QPS 成本 ' + fmt(x.perK) + ' 元，每万元月成本可买 ' + fmt(x.qpsPerWan) + ' QPS' + (i === 0 ? '  [最优]' : '，单位成本比最优高 ' + fmt(premium) + '%'));
      });
      if (list.length > 50) lines.push('……其余 ' + (list.length - 50) + ' 个方案未展示');
      if (list.length > 1) lines.push('最不划算：' + worst.name + '，单位吞吐成本比 ' + best.name + ' 高 ' + fmt(best.perK === 0 ? 0 : (worst.perK - best.perK) / best.perK * 100) + '%');
      return emit(lines);
    }
  });

  /* ---------- Node 自测 ---------- */
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) (() => {
    let passed = 0, failed = 0;
    const ok = (name, cond) => { if (cond) passed++; else { failed++; console.error('失败：' + name); } };
    const run = (id, s) => {
      const t = local[id];
      if (!t) throw Error('未注册工具：' + id);
      return t.actions['处理'](s);
    };
    const expect = (id, s, want) => {
      try {
        const got = run(id, s);
        if (got === want) passed++;
        else { failed++; console.error('失败：' + id + '\n  期望：' + JSON.stringify(want) + '\n  实际：' + JSON.stringify(got)); }
      } catch (e) { failed++; console.error('失败：' + id + ' 抛出异常：' + e.message); }
    };
    const expectMatch = (id, s, re) => {
      try {
        const got = run(id, s);
        if (re.test(got)) passed++;
        else { failed++; console.error('失败：' + id + ' 不匹配 ' + re + '\n  实际：' + JSON.stringify(got)); }
      } catch (e) { failed++; console.error('失败：' + id + ' 抛出异常：' + e.message); }
    };
    const expectThrow = (id, s, re) => {
      try { run(id, s); failed++; console.error('失败：' + id + ' 应报错但返回了结果'); }
      catch (e) { ok(id + ' 报错信息：' + e.message, e instanceof Error && re.test(e.message)); }
    };
    const sample = id => local[id].sample;

    /* 结构与示例 */
    const metas = Object.values(local), ids = Object.keys(local);
    ok('注册 40 项', ids.length === 40);
    ok('id 唯一且带 perf- 前缀', new Set(ids).size === 40 && metas.every(t => /^perf-[a-z0-9-]+$/.test(t.id) && t.cat === 'dev'));
    ok('中文名唯一', new Set(metas.map(t => t.name)).size === 40);
    ok('说明均含格式', metas.every(t => t.name.trim() && /格式：/.test(t.desc)));
    ok('单一处理动作', metas.every(t => Object.keys(t.actions).length === 1 && typeof t.actions['处理'] === 'function'));
    for (const t of metas) {
      try {
        const r = t.actions['处理'](t.sample);
        ok(t.id + ' 示例返回非空字符串', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r));
      } catch (e) { failed++; console.error('失败：' + t.id + ' 示例异常：' + e.message); }
      for (const fn of Object.values(t.actions)) {
        try { fn(''); failed++; console.error('失败：' + t.id + ' 空输入应报错'); } catch (e) { ok(t.id + ' 空输入中文报错', e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)); }
      }
    }

    /* 1–5 延迟统计 */
    expectMatch('perf-latency-summary', '10\n20\n30\n40', /样本数：4/);
    expectMatch('perf-latency-summary', '10\n20\n30\n40', /P90 \/ P95 \/ P99（最近秩法）：40 \/ 40 \/ 40 ms/);
    expectMatch('perf-latency-summary', '10 20 30 40', /样本标准差（n−1）：12\.91 ms/);
    expectMatch('perf-latency-summary', '5', /不适用/);
    expectThrow('perf-latency-summary', '1\nabc', /第 2 个样本不是有效数字/);
    expectThrow('perf-latency-summary', '-1', /不能为负数/);

    expectMatch('perf-latency-histogram', '0, 9.9, 10, 49.9, 50, 100, 200, 500, 1000, 2000', /<10 ms\s+2 次/);
    expectMatch('perf-latency-histogram', '0, 9.9, 10, 49.9, 50, 100, 200, 500, 1000, 2000', /≥2000 ms\s+1 次/);
    expectMatch('perf-latency-histogram', '2000', /100%/);
    expectThrow('perf-latency-histogram', '10,x', /第 2 个样本不是有效数字/);

    expectMatch('perf-apdex', '0.5\n500\n2000\n2000.1', /Apdex：0\.5（较差）/);
    expectMatch('perf-apdex', '0.5\n500\n2000\n2000.1', /满意：1（33\.3%）/);
    expectMatch('perf-apdex', '0.5\n500\n2000\n2000.1', /失望：1（33\.3%）/);
    expectMatch('perf-apdex', '1\n100\n5000', /Apdex：0\.5（较差）/);
    expectThrow('perf-apdex', '0\n100', /满意阈值 T（秒）必须大于 0/);
    expectThrow('perf-apdex', '0.5', /至少一个响应时间样本/);
    expectThrow('perf-apdex', 'abc\n100', /满意阈值 T（秒）不是有效数字/);

    expectThrow('perf-tail-latency', '1,2,3', /至少需要 100 个样本/);
    expectMatch('perf-tail-latency', sample('perf-tail-latency'), /P50：59 ms；P95：104 ms；P99：108 ms；P99\.9：109 ms；最大：109 ms/);
    const tailSample = Array.from({ length: 99 }, (_, i) => 10 + i).join(',') + ',10000';
    expectMatch('perf-tail-latency', tailSample, /长尾明显/);
    expectMatch('perf-tail-latency', tailSample, /超过 3×P50 的样本：1 个（1%）/);

    expectMatch('perf-sample-confidence', '100\n112\n95\n108\n121\n104\n99\n115\n107\n118', /样本数：10/);
    expectMatch('perf-sample-confidence', '10\n10\n10\n10', /所需最小样本量：2/);
    expectMatch('perf-sample-confidence', '10\n10\n10\n10', /样本量满足/);
    expectMatch('perf-sample-confidence', '10\n30', /所需最小样本量：769/);
    expectMatch('perf-sample-confidence', '10\n30', /样本量不足，建议至少采集 769 个样本/);
    expectThrow('perf-sample-confidence', '10', /至少需要 2 个样本/);
    expectMatch('perf-sample-confidence', '0\n0\n0', /均值为 0/);

    /* 6–10 */
    expectMatch('perf-endpoint-breakdown', sample('perf-endpoint-breakdown'), /接口数：3；样本总数：8/);
    expectMatch('perf-endpoint-breakdown', sample('perf-endpoint-breakdown'), /1\. POST \/api\/orders/);
    expectThrow('perf-endpoint-breakdown', 'a x', /格式应为/);
    expectThrow('perf-endpoint-breakdown', 'a -3', /不能为负数/);

    expectMatch('perf-slow-requests', sample('perf-slow-requests'), /慢请求数：4（66\.67%）/);
    expectMatch('perf-slow-requests', sample('perf-slow-requests'), /1\. 第 6 行 GET \/api\/report：1250 ms/);
    expectMatch('perf-slow-requests', '100\nGET /x 50', /没有超过阈值的慢请求/);
    expectMatch('perf-slow-requests', '0\na 0\nb 1', /慢请求数：1（50%）/);
    expectThrow('perf-slow-requests', '100', /至少粘贴一条/);

    expectMatch('perf-stage-breakdown', sample('perf-stage-breakdown'), /总耗时：325 ms/);
    expectMatch('perf-stage-breakdown', sample('perf-stage-breakdown'), /1\. TTFB：180 ms，占比 55\.38%/);
    expectMatch('perf-stage-breakdown', 'A：5\nB,15', /A：5 ms，占比 25%/);
    expectThrow('perf-stage-breakdown', 'A=1\nA=2', /阶段名重复/);
    expectThrow('perf-stage-breakdown', 'A=0', /合计为 0/);
    expectThrow('perf-stage-breakdown', 'A=-1', /不能为负数/);

    expectMatch('perf-waterfall', sample('perf-waterfall'), /请求数：4；平均总耗时：/);
    expectMatch('perf-waterfall', '10,10,10,10,10\n20,20,20,20,20', /平均总耗时：75 ms/);
    expectMatch('perf-waterfall', '10,10,10,10,10\n20,20,20,20,20', /最慢请求：第 2 行/);
    expectThrow('perf-waterfall', '1 2 3 4', /须为 5 个/);
    expectThrow('perf-waterfall', '0 0 0 0 0', /合计均为 0/);

    expectMatch('perf-status-codes', sample('perf-status-codes'), /请求总数：10；不同状态码：6/);
    expectMatch('perf-status-codes', sample('perf-status-codes'), /错误率（4xx\+5xx）：40%/);
    expectMatch('perf-status-codes', '100\n599', /1xx 1（50%）；2xx 0（0%）/);
    expectThrow('perf-status-codes', '99', /100–599/);
    expectThrow('perf-status-codes', '200.5', /须为整数/);

    /* 11–15 */
    expectMatch('perf-rps-timeline', sample('perf-rps-timeline'), /请求总数：10；时间跨度：6 秒/);
    expectMatch('perf-rps-timeline', sample('perf-rps-timeline'), /峰值 QPS：3/);
    expectMatch('perf-rps-timeline', '1714521600\n1714521601', /峰值 QPS：1/);
    expectMatch('perf-rps-timeline', '1000000000000\n1000000001000', /峰值 QPS：1/);
    expectMatch('perf-rps-timeline', '1000000000000\n1000000060000', /最长连续空档：59 秒/);
    expectThrow('perf-rps-timeline', '171452160012', /10 位秒级或 13 位毫秒级/);

    expectMatch('perf-error-budget', sample('perf-error-budget'), /累计请求：165,000；累计失败：40；实际错误率：0\.0242%/);
    expectMatch('perf-error-budget', sample('perf-error-budget'), /预算已消耗：24\.24%/);
    expectMatch('perf-error-budget', sample('perf-error-budget'), /燃尽率：0\.73 倍/);
    expectMatch('perf-error-budget', '99 30 30\n100 1', /错误预算已耗尽，SLO 已无剩余额度/);
    expectMatch('perf-error-budget', '99 30 30\n100 2', /错误预算已耗尽并超支，SLO 已违例/);
    expectMatch('perf-error-budget', '99 30 15\n100 1', /燃尽率：2 倍/);
    expectMatch('perf-error-budget', '100 30 15\n100 0', /当前零失败，符合 100% SLO/);
    expectMatch('perf-error-budget', '100 30 15\n100 1', /零容错 SLO 出现 1 次失败/);
    expectThrow('perf-error-budget', '99.9 30 31\n100 0', /已过天数不能大于周期天数/);
    expectThrow('perf-error-budget', '99.9 30 10\n100 200', /失败请求数不能大于总请求数/);
    expectThrow('perf-error-budget', '101 30 10\n100 0', /不能超过 100%/);
    expectThrow('perf-error-budget', '99.9 30 10\n0 0', /总请求数为 0/);

    expectMatch('perf-regression', sample('perf-regression'), /候选（n=6）：平均 140 ms/);
    expectMatch('perf-regression', sample('perf-regression'), /变化：平均 \+30\.23%，P95 \+33\.33%/);
    expectMatch('perf-regression', sample('perf-regression'), /判定：存在性能回归/);
    expectMatch('perf-regression', '基线 100\n基线 200\n候选 90\n候选 180', /判定：性能改善/);
    expectMatch('perf-regression', '基线 100\n基线 100\n候选 102\n候选 102', /判定：无明显回归/);
    expectThrow('perf-regression', '基线 100\n候选 90', /都至少需要 2 个样本/);
    expectThrow('perf-regression', '旧版 100\n候选 90', /格式应为/);

    expectMatch('perf-soak-trend', sample('perf-soak-trend'), /斜率 \+0\.229 ms\/分钟/);
    expectMatch('perf-soak-trend', sample('perf-soak-trend'), /延迟劣化/);
    expectMatch('perf-soak-trend', sample('perf-soak-trend'), /存在内存持续增长\/泄漏迹象/);
    expectMatch('perf-soak-trend', '0 10 100\n1 10 100\n2 10 100', /未见明显劣化/);
    expectMatch('perf-soak-trend', '0 10 100\n1 10 100\n2 10 100', /延迟与内存趋势平稳/);
    expectThrow('perf-soak-trend', '0 10 100\n0 11 101\n2 12 102', /分钟必须严格递增/);
    expectThrow('perf-soak-trend', '0 10 100\n1 10 100', /至少需要 3 个时间点/);

    expectMatch('perf-throughput-scale', sample('perf-throughput-scale'), /收益递减点：第 5 节点/);
    expectMatch('perf-throughput-scale', sample('perf-throughput-scale'), /推荐节点数：4/);
    expectMatch('perf-throughput-scale', '1 1000\n2 1900\n3 2700', /测试范围内未触发/);
    expectMatch('perf-throughput-scale', '1 1000\n2 500', /收益递减点：第 2 节点/);
    expectMatch('perf-throughput-scale', '1 1000\n2 500', /推荐节点数：1/);
    expectThrow('perf-throughput-scale', '1 0\n2 100', /首个档位吞吐必须大于 0/);
    expectThrow('perf-throughput-scale', '2 100\n2 200', /必须严格递增/);

    /* 16–20 */
    expectMatch('perf-ramp-analysis', sample('perf-ramp-analysis'), /饱和触发点：并发 80/);
    expectMatch('perf-ramp-analysis', sample('perf-ramp-analysis'), /推荐最大并发：40/);
    expectMatch('perf-ramp-analysis', '10 500 40 0\n20 990 42 0.2\n40 1500 45 0.1', /测试范围内未触发/);
    expectMatch('perf-ramp-analysis', '10 500 40 1.1\n20 900 60 2', /推荐最大并发：无安全档位/);
    expectThrow('perf-ramp-analysis', '10 500 0 0.1\n20 900 50 0.1', /首档平均延迟必须大于 0/);
    expectThrow('perf-ramp-analysis', '10 500 40 100.1\n20 900 50 0.1', /不能超过 100%/);

    expectMatch('perf-little-law', sample('perf-little-law'), /10 \| 200 \| 45 \| 9 \| 10% \| 20 \| 一致/);
    expectMatch('perf-little-law', sample('perf-little-law'), /Little 校验：3 \/ 4 档偏差超过 10%（第 2、3、4 行）/);
    expectMatch('perf-little-law', sample('perf-little-law'), /单并发效率最高：并发 10（20 QPS\/并发）/);
    expectThrow('perf-little-law', '0 100 10', /并发数须为 1 到/);
    expectThrow('perf-little-law', '1 100 10 20', /格式应为/);

    expectMatch('perf-request-mix', sample('perf-request-mix'), /总请求：10,000；加权平均延迟：95\.5 ms；总耗时贡献：955 请求·秒/);
    expectMatch('perf-request-mix', sample('perf-request-mix'), /请求量最高：GET \/home（60%）/);
    expectThrow('perf-request-mix', 'a 0 10\nb 0 20', /请求数合计为 0/);
    expectThrow('perf-request-mix', 'a 1 10\na 2 20', /接口重复/);

    expectMatch('perf-load-balance', sample('perf-load-balance'), /变异系数 CV：1\.46%（判定：很均衡/);
    expectMatch('perf-load-balance', 'a 100\nb 0', /最小为 0，无法计算/);
    expectMatch('perf-load-balance', 'a 300\nb 100', /判定：严重失衡/);
    expectThrow('perf-load-balance', 'a 100\nb 100\na 0', /实例重复/);
    expectThrow('perf-load-balance', 'a 0\nb 0', /请求总数合计为 0/);

    expectMatch('perf-retry-amplification', sample('perf-retry-amplification'), /整体请求放大倍数：1\.24 倍/);
    expectMatch('perf-retry-amplification', sample('perf-retry-amplification'), /重试告警（放大 >1\.5 倍）：支付接口/);
    expectMatch('perf-retry-amplification', sample('perf-retry-amplification'), /放大倍数最高：支付接口（1\.6 倍）/);
    expectMatch('perf-retry-amplification', 'a 100 60 100', /重试告警（放大 >1\.5 倍）：a/);
    expectMatch('perf-retry-amplification', 'a 100 100 0', /有效成功率：0%/);
    expectThrow('perf-retry-amplification', 'a 10 0 11', /最终成功数不能大于/);
    expectThrow('perf-retry-amplification', 'a 0 0 0', /首次请求数须为 1 到/);

    /* 21–25 */
    expectMatch('perf-headroom', sample('perf-headroom'), /水位分布：充足 1，关注 1，紧张 1，过载 1/);
    expectMatch('perf-headroom', sample('perf-headroom'), /支付：峰值 1250 \/ 容量 1000 QPS，利用率 125%，缺口 250 QPS，判定：过载/);
    expectMatch('perf-headroom', 'a 70 100\nb 85 100\nc 100 100\nd 100.1 100', /充足 1，关注 1，紧张 1，过载 1/);
    expectThrow('perf-headroom', 'a 1 0', /容量 QPS必须大于 0/);
    expectThrow('perf-headroom', 'a 1 10\na 2 10', /服务重复/);

    expectMatch('perf-autoscale', sample('perf-autoscale'), /规划副本合计：21 个/);
    expectMatch('perf-autoscale', sample('perf-autoscale'), /网关：峰值 1200 QPS，单副本 500 QPS，目标利用率 70% → 需要 4 个副本；实际利用率 60%/);
    expectMatch('perf-autoscale', 'a 700 100 70', /需要 10 个副本；实际利用率 70%/);
    expectMatch('perf-autoscale', 'a 0 100 70', /需要 0 个副本（峰值为 0，无需副本）/);
    expectThrow('perf-autoscale', 'a 1 100 0', /目标利用率必须大于 0/);
    expectThrow('perf-autoscale', 'a 1 100 101', /不能超过 100%/);
    expectMatch('perf-autoscale', 'a 1e-300 1e300 50', /需要 1 个副本/);

    expectMatch('perf-growth-plan', sample('perf-growth-plan'), /6 个月后流量系数 1\.7716 倍/);
    expectMatch('perf-growth-plan', sample('perf-growth-plan'), /网关：当前 800 → 预测 1417\.25 QPS，含冗余目标 1700\.7 QPS ÷ 单副本 1000 → 需 2 个副本/);
    expectMatch('perf-growth-plan', sample('perf-growth-plan'), /规划副本合计：10/);
    expectMatch('perf-growth-plan', '0 12 1\na 100 30', /需 4 个副本，预测利用率 83\.33%/);
    expectThrow('perf-growth-plan', '-100 12 1\na 100 30', /月增长率须大于 −100%/);
    expectThrow('perf-growth-plan', '10 0 1\na 100 30', /预测月数须为 1 到 120/);
    expectThrow('perf-growth-plan', '10 12 0.9\na 100 30', /冗余系数不能小于 1/);

    expectMatch('perf-bandwidth', sample('perf-bandwidth'), /总吞吐：44\.34 MB\/s；总带宽：371\.92 Mbps/);
    expectMatch('perf-bandwidth', sample('perf-bandwidth'), /1Gbps 网卡 1 张，10Gbps 网卡 1 张/);
    expectMatch('perf-bandwidth', 'a 125 1000', /总带宽：1024 Mbps/);
    expectMatch('perf-bandwidth', 'a 125 1000', /1Gbps 网卡 2 张，10Gbps 网卡 1 张/);
    expectThrow('perf-bandwidth', 'a 0 100', /无需估算带宽/);
    expectThrow('perf-bandwidth', 'a -1 10', /不能为负数/);
    expectMatch('perf-bandwidth', 'a 1e-200 1e-100', /1Gbps 网卡 1 张/);

    expectMatch('perf-connection-pool', sample('perf-connection-pool'), /建议连接总数：63/);
    expectMatch('perf-connection-pool', sample('perf-connection-pool'), /订单服务：QPS 300，平均耗时 45 ms → 并发需求 13\.5，目标占用 60% → 建议连接数 23；实际占用 58\.7%，空闲 9\.5 个/);
    expectMatch('perf-connection-pool', 'a 1 0 50', /建议连接数 1；实际占用 0%，空闲 1 个/);
    expectMatch('perf-connection-pool', 'a 0 10 50', /建议连接数 0（无流量）/);
    expectThrow('perf-connection-pool', 'a 1 10 0', /目标占用率必须大于 0/);

    /* 26–30 */
    expectMatch('perf-memory-footprint', sample('perf-memory-footprint'), /总内存：1,546,240,000 字节 = 1474\.61 MiB = 1\.44 GiB/);
    expectMatch('perf-memory-footprint', sample('perf-memory-footprint'), /1\. 会话缓存：2,048 字节 × 500,000 = 1,024,000,000 字节（976\.56 MiB，66\.23%）/);
    expectMatch('perf-memory-footprint', 'a 1 0', /总内存为 0/);
    expectThrow('perf-memory-footprint', 'a 0 10', /单元大小字节须为 1 到/);

    expectMatch('perf-disk-retention', sample('perf-disk-retention'), /总容量：2309\.2 GB = 2\.2551 TB/);
    expectMatch('perf-disk-retention', sample('perf-disk-retention'), /占用最高：审计日志（1296 GB，56\.12%）/);
    expectMatch('perf-disk-retention', 'a 1 1 1', /总容量：1 GB = 0\.001 TB/);
    // 磁盘小容量以 4 位小数展示 TB
    expectThrow('perf-disk-retention', 'a 0 10 1', /日增量 GB必须大于 0/);
    expectThrow('perf-disk-retention', 'a 1 0 1', /保留天数须为 1 到/);

    expectMatch('perf-rate-limit', sample('perf-rate-limit'), /接口数：4；超限接口：2 个（50%）/);
    expectMatch('perf-rate-limit', sample('perf-rate-limit'), /支付（窗口 10 秒）：限额 200，峰值 200，倍率 1 倍，正常，余量 0 次/);
    expectMatch('perf-rate-limit', 'a 1 0 1', /限额为 0，无法计算倍率，超限 1 次/);
    expectThrow('perf-rate-limit', 'a 0 10 5', /窗口秒必须大于 0/);

    expectMatch('perf-cache-offload', sample('perf-cache-offload'), /整体缓存命中率：79\.38%；加权回源耗时：31\.64 ms/);
    expectMatch('perf-cache-offload', sample('perf-cache-offload'), /商品详情：总 5000 QPS，命中 85% → 命中 4250 QPS，回源 750 QPS/);
    expectMatch('perf-cache-offload', 'a 100 100 20', /整体缓存命中率：100%；加权回源耗时：无回源请求/);
    expectMatch('perf-cache-offload', 'a 0 50 20', /总 QPS 为 0，无法计算/);
    expectThrow('perf-cache-offload', 'a 10 101 5', /命中率不能超过 100%/);

    expectMatch('perf-queue-drain', sample('perf-queue-drain'), /排空时间：28 分 34\.3 秒（1714\.29 秒）/);
    expectMatch('perf-queue-drain', '0 100 100', /排空时间：0 秒（当前无积压）/);
    expectMatch('perf-queue-drain', '100 100 100', /永不排空/);
    expectMatch('perf-queue-drain', '0 100 50', /预计 1 小时后积压：180,000 条/);
    expectMatch('perf-queue-drain', '1000 100 50', /积压增长速度：50 条\/秒（180,000 条\/小时）；预计 1 小时后积压：181,000 条/);
    expectThrow('perf-queue-drain', '100 50', /格式应为/);
    expectThrow('perf-queue-drain', '1 2 3\n4 5 6', /只需一行数据/);

    /* 31–35 */
    expectMatch('perf-batch-window', sample('perf-batch-window'), /串行总耗时：2025 秒（33\.75 分钟）/);
    expectMatch('perf-batch-window', sample('perf-batch-window'), /超出窗口 3\.75 分钟（225 秒）/);
    expectMatch('perf-batch-window', '10\na 1000 100 60 5', /串行总耗时：120 秒（2 分钟）/);
    expectMatch('perf-batch-window', '10\na 1000 100 60 5', /可在窗口内完成，剩余 8 分钟/);
    expectMatch('perf-batch-window', '10\na 1000 100 60 2\nb 1000 100 60 2', /可在窗口内完成，剩余 0 分钟/);
    expectThrow('perf-batch-window', '10\na 1000 100 60 0', /并行度须为 1 到/);
    expectThrow('perf-batch-window', '10', /至少一个任务/);

    expectMatch('perf-loadgen-capacity', sample('perf-loadgen-capacity'), /实际发压合计：2800 QPS；目标合计：3000 QPS；整体达成率：93\.33%/);
    expectMatch('perf-loadgen-capacity', sample('perf-loadgen-capacity'), /缺口 200 QPS/);
    expectMatch('perf-loadgen-capacity', sample('perf-loadgen-capacity'), /最弱压测机：压测机-2（达成率 90%）/);
    expectMatch('perf-loadgen-capacity', 'a 100 100', /富余 0 QPS/);
    expectThrow('perf-loadgen-capacity', 'a 100 0', /目标 QPS必须大于 0/);

    expectMatch('perf-cost-estimate', sample('perf-cost-estimate'), /总费用：291 元；每小时合计费用：48\.5 元\/小时/);
    expectMatch('perf-cost-estimate', sample('perf-cost-estimate'), /费用最高：被测集群（151\.2 元，51\.96%）/);
    expectMatch('perf-cost-estimate', 'a 0 2 3', /总费用：0 元/);
    expectThrow('perf-cost-estimate', 'a 1 0 1', /数量必须大于 0/);

    expectMatch('perf-compression-savings', sample('perf-compression-savings'), /原始日流量：317 GB\/天；节省流量：184\.54 GB\/天/);
    expectMatch('perf-compression-savings', sample('perf-compression-savings'), /整体压缩节省比例：58\.21%/);
    expectMatch('perf-compression-savings', sample('perf-compression-savings'), /节省最高：API JSON（64\.37 GB\/天，34\.88%）/);
    expectMatch('perf-compression-savings', 'a 100 100 100', /整体压缩节省比例：0%/);
    expectMatch('perf-compression-savings', 'a 100 50 0', /原始日流量：0 GB\/天/);
    expectThrow('perf-compression-savings', 'a 50 60 10', /压缩后体积不能大于原始体积/);
    expectThrow('perf-compression-savings', 'a 0 0 10', /原始 KB必须大于 0/);

    expectMatch('perf-connection-reuse', sample('perf-connection-reuse'), /总请求：720,000；新建连接：65,000（9\.03%）；整体连接复用率：90\.97%/);
    expectMatch('perf-connection-reuse', sample('perf-connection-reuse'), /建连总耗时：1465 秒（24\.42 分钟）/);
    expectMatch('perf-connection-reuse', sample('perf-connection-reuse'), /上传接口：请求 20,000，新建 15,000（75%），复用率 25%/);
    expectMatch('perf-connection-reuse', 'a 100 0 20', /整体连接复用率：100%/);
    expectThrow('perf-connection-reuse', 'a 10 11 5', /新建连接数须为 0 到总请求数的整数/);
    expectThrow('perf-connection-reuse', 'a 0 0 5', /总请求数须为 1 到/);

    /* 36–40 */
    expectMatch('perf-instance-sizing', sample('perf-instance-sizing'), /最省钱规格：大规格（3 实例，5700 元\/月）/);
    expectMatch('perf-instance-sizing', sample('perf-instance-sizing'), /1\. 大规格：单实例 2000 QPS，月成本 1900 元 → 3 实例，总月成本 5700 元，实际利用率 83\.33%，每万 QPS 成本 11400 元  \[最优\]/);
    expectMatch('perf-instance-sizing', sample('perf-instance-sizing'), /最贵方案 vs 最优：小规格 比 大规格 每月多花 1800 元（\+31\.58%）/);
    expectMatch('perf-instance-sizing', '5000\n廉价 1000 0', /最省钱规格：廉价（5 实例，0 元\/月）/);
    expectMatch('perf-instance-sizing', '5000\nA 5000 1000\nB 2500 900', /B：.*比最优高 80%/);
    expectThrow('perf-instance-sizing', '0\na 100 10', /目标 QPS必须大于 0/);

    expectMatch('perf-cpu-hotspots', sample('perf-cpu-hotspots'), /总耗时：10000 ms；函数数：6；Top 1 占比：42%/);
    expectMatch('perf-cpu-hotspots', sample('perf-cpu-hotspots'), /累计耗时达到 80% 需要 3 个函数/);
    expectMatch('perf-cpu-hotspots', 'f 10\nf 20\ng 5', /f：30 ms，占比 85\.71%/);
    expectThrow('perf-cpu-hotspots', 'f 0\ng 0', /总耗时必须大于 0/);
    expectThrow('perf-cpu-hotspots', 'f 10ms', /格式应为/);

    expectMatch('perf-gc-pause', sample('perf-gc-pause'), /GC 总次数：258；总停顿：9000 ms（9 秒）/);
    expectMatch('perf-gc-pause', sample('perf-gc-pause'), /停顿时间占比：0\.25%（判定：可接受，<1%）/);
    expectMatch('perf-gc-pause', sample('perf-gc-pause'), /最长单次停顿：850 ms（Full GC）/);
    expectMatch('perf-gc-pause', '1\nYoung GC 10 60000 6000', /停顿时间占比：100%（判定：偏高，≥1%）/);
    expectThrow('perf-gc-pause', '1\nYoung GC 1 100 200', /最大停顿不能大于总停顿/);
    expectThrow('perf-gc-pause', '1\nYoung GC 1 70000 7000', /总停顿超过观测时长/);
    expectThrow('perf-gc-pause', '0\nYoung GC 1 1 1', /观测时长（分钟）必须大于 0/);

    expectMatch('perf-lock-contention', sample('perf-lock-contention'), /锁数量：3；总等待次数：440；总等待时间：34800 ms；总持有时间：9300 ms/);
    expectMatch('perf-lock-contention', sample('perf-lock-contention'), /整体平均每次等待：79\.09 ms/);
    expectMatch('perf-lock-contention', sample('perf-lock-contention'), /order:lock：等待 320 次 \/ 19200 ms（平均 60 ms），持有 5,000 次 \/ 4200 ms（平均 0\.84 ms），竞争比 0\.064，等待占比 55\.17%/);
    expectMatch('perf-lock-contention', sample('perf-lock-contention'), /锁等待集中在 order:lock（占 55\.17%）/);
    expectMatch('perf-lock-contention', 'a 1 10 0 0', /竞争比 不适用（持有次数为 0）/);
    expectMatch('perf-lock-contention', 'a 0 0 0 0', /没有锁等待耗时/);
    expectThrow('perf-lock-contention', 'a 1 10 2', /格式应为/);

    expectMatch('perf-value-ranking', sample('perf-value-ranking'), /性价比最优：方案B（每千 QPS 月成本 346\.15 元，每万元月成本可买 28888\.89 QPS）/);
    expectMatch('perf-value-ranking', sample('perf-value-ranking'), /1\. 方案B：月成本 1800 元，吞吐 5200 QPS → 每千 QPS 成本 346\.15 元，每万元月成本可买 28888\.89 QPS  \[最优\]/);
    expectMatch('perf-value-ranking', sample('perf-value-ranking'), /3\. 方案C：.*单位成本比最优高 25\.19%/);
    expectMatch('perf-value-ranking', 'a 100 100', /方案数：1；性价比最优：a/);
    expectMatch('perf-value-ranking', 'a 1000 100\nb 1000 200', /单位成本比最优高 100%/);
    expectThrow('perf-value-ranking', 'a 0 100', /月成本必须大于 0/);

    if (failed) {
      console.error('perf.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项');
      process.exitCode = 1;
    } else {
      console.log('perf.js 自测通过：' + passed + ' 项断言，40 个 perf- 工具');
    }
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);
