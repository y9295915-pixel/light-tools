/* retrieval.js — 20 个信息检索与推荐系统离线评测工具（rank-*，cat=ml）
 * 经典脚本 IIFE；沿用全局 add(id, cat, name, desc, sample, actions)（extras.js）。
 * 输入为多行文本：可选首行填参数（如 K=3 或 p=0.9, K=4），其后每行一个查询/用户；
 * 数值可用逗号、中文逗号、空格或换行分隔，物品/类目 ID 用逗号分隔。
 * 覆盖相关性排序（DCG/NDCG/MRR/Hit/MAP/R-Precision/Bpref/AUC/MPR）、排序一致性
 * （Spearman/Kendall τ-b/Kendall W/Top-K Jaccard/RBO/排名位移）与推荐多样性
 * （目录覆盖率/新颖性/类目多样性/个性化/曝光 Gini）；与 ml.js、training.js 不重复。
 */
;(()=>{
  function fail(m) { throw Error(m) }
  function reg(id,cat,name,desc,sample,fn) {
    add(id,cat,name,desc,sample,{'计算':fn})
  }

  /* ---------- 基础校验、格式化与解析 ---------- */

  function fin(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    return x;
  }

  function fmt(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (Object.is(x, -0)) x = 0;
    return String(+x.toPrecision(12));
  }

  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function mean(a) { return sum(a) / a.length; }

  function lines(s) {
    var out = String(s == null ? '' : s).replace(/\r\n?/g, '\n').split('\n')
      .map(function (x) { return x.trim(); })
      .filter(function (x) { return x.length > 0; });
    if (!out.length) fail('输入不能为空');
    return out;
  }

  // 解析最前面可选的参数行（K=3 或 p=0.9, K=4），返回 { opts, rows }
  function block(s, allowed) {
    var ls = lines(s), opts = {}, i = 0;
    while (i < ls.length && /^[a-z]+\s*=/i.test(ls[i])) {
      ls[i].split(/[,，]/).forEach(function (part) {
        var m = /^\s*([a-z]+)\s*=\s*(.*?)\s*$/i.exec(part);
        if (!m || !m[2]) fail('参数行格式应为 键=值，例如 K=3');
        var key = m[1].toLowerCase();
        if (allowed.indexOf(key) < 0) fail('不支持的参数 ' + m[1] + '，可用参数：' + allowed.join('、'));
        if (Object.prototype.hasOwnProperty.call(opts, key)) fail('参数 ' + key + ' 重复');
        opts[key] = m[2];
      });
      i++;
    }
    var rows = ls.slice(i);
    if (!rows.length) fail('缺少数据行');
    return { opts: opts, rows: rows };
  }

  function optK(opts, fallback) {
    if (opts.k === undefined) return fallback;
    if (!/^\d+$/.test(opts.k)) fail('K 必须是正整数');
    var k = +opts.k;
    if (!Number.isSafeInteger(k) || k < 1) fail('K 必须是正整数');
    return k;
  }

  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  function isNumToken(t) { return NUM_RE.test(t) && Number.isFinite(+t); }

  // 数值列表：逗号（含中文逗号）、分号分隔，项内也可用空格分隔；空项（如 1,,2）报错
  function nums(text, label) {
    var t = String(text).trim();
    if (!t) fail(label + '不能为空');
    var out = [], idx = 0;
    t.split(/[,，;；]/).forEach(function (part) {
      var sub = part.trim();
      if (!sub) fail(label + '存在空项，请检查分隔符');
      sub.split(/\s+/).forEach(function (p) {
        idx++;
        if (!isNumToken(p)) fail(label + '第 ' + idx + ' 项不是有效数字：' + p);
        out.push(+p);
      });
    });
    return out;
  }

  // 按行解析标签序列：grade=0–20，binary=0/1，bpref=-1/0/1
  function labelRows(rows, label, kind) {
    return rows.map(function (row, r) {
      var a = nums(row, label + '第 ' + (r + 1) + ' 行');
      a.forEach(function (v, i) {
        var where = label + '第 ' + (r + 1) + ' 行第 ' + (i + 1) + ' 项';
        if (kind === 'grade' && !(v >= 0 && v <= 20)) fail(where + '相关度须在 0–20 之间');
        if (kind === 'binary' && v !== 0 && v !== 1) fail(where + '只能是 0（不相关）或 1（相关）');
        if (kind === 'bpref' && v !== -1 && v !== 0 && v !== 1) fail(where + '只能是 1（相关）、0（不相关）或 -1（未标注）');
      });
      return a;
    });
  }

  function maxLen(rows) {
    return Math.max.apply(null, rows.map(function (r) { return r.length; }));
  }

  // 物品/类目 token：逗号/中文逗号分隔，不允许空项
  function tokens(line, label) {
    var a = String(line).split(/[,，]/).map(function (x) { return x.trim(); });
    if (a.some(function (x) { return !x; })) fail(label + '存在空项，请检查逗号分隔');
    if (a.length > 500) fail(label + '项数不能超过 500');
    return a;
  }

  // 物品 ID 列表：行内不可重复（用于排序/集合类计算）
  function ids(line, label) {
    var a = tokens(line, label), seen = new Set();
    a.forEach(function (x) { if (seen.has(x)) fail(label + '物品 ID 重复：' + x); seen.add(x); });
    return a;
  }

  // 单查询直接输出；多查询逐行输出并给出等权平均
  function report(perName, avgName, vals, unit) {
    unit = unit || '查询';
    if (vals.length === 1) return perName + ' = ' + fmt(vals[0]);
    return vals.map(function (v, i) {
      return unit + ' ' + (i + 1) + '：' + perName + ' = ' + fmt(v);
    }).join('\n') + '\n平均 ' + avgName + ' = ' + fmt(mean(vals)) + '（' + vals.length + ' 个' + unit + '）';
  }

  /* ---------- 指标纯函数 ---------- */

  function dcgAt(g, k) {
    var s = 0, m = Math.min(k, g.length);
    for (var i = 0; i < m; i++) s += (Math.pow(2, g[i]) - 1) / Math.log2(i + 2);
    return s;
  }

  function ndcgAt(g, k) {
    var ideal = dcgAt(g.slice().sort(function (a, b) { return b - a; }), k);
    return ideal > 0 ? dcgAt(g, k) / ideal : 0;
  }

  function ranks(a) {
    var idx = a.map(function (v, i) { return i; }).sort(function (i, j) { return a[i] - a[j]; });
    var r = new Array(a.length), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
      var avg = (i + j) / 2 + 1;
      for (var t = i; t <= j; t++) r[idx[t]] = avg;
      i = j + 1;
    }
    return r;
  }

  // 两组等长序列的 Pearson 相关；任一序列无变化时返回 null
  function pearson(a, b) {
    var n = a.length, ma = mean(a), mb = mean(b), sab = 0, saa = 0, sbb = 0;
    for (var i = 0; i < n; i++) {
      var da = a[i] - ma, db = b[i] - mb;
      sab += da * db; saa += da * da; sbb += db * db;
    }
    if (!(saa > 0) || !(sbb > 0)) return null;
    var r = Math.max(-1, Math.min(1, sab / Math.sqrt(saa * sbb)));
    return Math.abs(r) < 1e-12 ? 0 : r;
  }

  /* ---------- 1. 相关性排序质量 ---------- */

  reg('rank-dcg', 'ml', 'DCG@K 折损累积增益',
    '输入可选首行 K=截断深度（正整数，如 K=3；默认取最长一行）；其后每行一个查询按排名从前往后的相关度（0–20，逗号或空格分隔）。DCG@K=Σ(2^g−1)/log2(i+1)（i 从 1 起，指数增益）；多行取等权平均，越大越好，建议与同数据集的 NDCG@K 配合判读。',
    'K=3\n3,2,0,1,3\n2,1,0,0,1',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length > 2000) fail('查询行数不能超过 2000');
      var rows = labelRows(b.rows, '相关度', 'grade');
      var k = optK(b.opts, maxLen(rows));
      return report('DCG@' + k, 'DCG@' + k, rows.map(function (r) { return dcgAt(r, k); }));
    });

  reg('rank-ndcg', 'ml', 'NDCG@K 归一化折损累积增益',
    '输入同 DCG@K：可选首行 K=截断深度（如 K=3；默认取最长一行），其后每行一个查询的完整候选集相关度（0–20，按排名从前往后）。IDCG@K 为同一行相关度降序排列后的 DCG@K；NDCG@K=DCG@K/IDCG@K，理想 DCG 为 0 时约定 NDCG=0；多行取等权平均，范围 0–1。',
    'K=3\n3,2,0,1,3\n2,1,0,0,1',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length > 2000) fail('查询行数不能超过 2000');
      var rows = labelRows(b.rows, '相关度', 'grade');
      var k = optK(b.opts, maxLen(rows));
      return report('NDCG@' + k, 'NDCG@' + k, rows.map(function (r) { return ndcgAt(r, k); }));
    });

  reg('rank-mrr', 'ml', 'MRR@K 平均倒数排名',
    '输入可选首行 K=截断深度（如 K=3；默认取整行）；其后每行一个查询的二元相关性序列（1=相关，0=不相关，按排名从前往后）。RR@K=首个相关项名次的倒数（前 K 位无相关项记 0）；多行取等权平均为 MRR@K，范围 0–1，越大越好。',
    'K=3\n0,1,0,1\n0,0,1,0\n0,0,0,1',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length > 2000) fail('查询行数不能超过 2000');
      var rows = labelRows(b.rows, '相关性', 'binary');
      var k = optK(b.opts, maxLen(rows));
      var vals = rows.map(function (r) {
        var m = Math.min(k, r.length);
        for (var i = 0; i < m; i++) if (r[i] === 1) return 1 / (i + 1);
        return 0;
      });
      return report('RR@' + k, 'MRR@' + k, vals);
    });

  reg('rank-hit', 'ml', 'Hit@K 命中率（HR@K）',
    '输入可选首行 K=截断深度（如 K=2；默认取整行）；其后每行一个查询的二元相关性序列（1=相关，0=不相关，按排名从前往后）。前 K 位至少有一个相关项记 1，否则记 0；多行取等权平均为 HR@K（命中率），范围 0–1。',
    'K=2\n0,1,0,1\n1,0,0,0\n0,0,1,1',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length > 2000) fail('查询行数不能超过 2000');
      var rows = labelRows(b.rows, '相关性', 'binary');
      var k = optK(b.opts, maxLen(rows));
      var vals = rows.map(function (r) { return r.slice(0, k).indexOf(1) >= 0 ? 1 : 0; });
      return report('Hit@' + k, 'HR@' + k, vals);
    });

  reg('rank-map', 'ml', 'MAP@K 平均精度均值',
    '输入可选首行 K=截断深度（如 K=3；默认取整行）；其后每行一个查询的完整候选集二元相关性序列（1=相关，0=不相关，按排名从前往后）。R=该行相关项总数；AP@K=Σ(P@i×rel_i)/min(R,K)，P@i 为前 i 位精确率；R=0 时 AP 记 0；多行取等权平均为 MAP@K，范围 0–1。',
    'K=3\n1,0,1,0,1\n0,1,1,0,0',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length > 2000) fail('查询行数不能超过 2000');
      var rows = labelRows(b.rows, '相关性', 'binary');
      var k = optK(b.opts, maxLen(rows));
      var vals = rows.map(function (r) {
        var R = 0;
        r.forEach(function (v) { if (v === 1) R++; });
        if (!R) return 0;
        var hits = 0, acc = 0, m = Math.min(k, r.length);
        for (var i = 0; i < m; i++) if (r[i] === 1) { hits++; acc += hits / (i + 1); }
        return acc / Math.min(R, k);
      });
      return report('AP@' + k, 'MAP@' + k, vals);
    });

  reg('rank-rprecision', 'ml', 'R-Precision（R 精确率）',
    '每行一个查询的完整候选集二元相关性序列（1=相关，0=不相关，按排名从前往后）。R=该行相关项总数；R-Precision=前 R 位中的相关项个数÷R；R=0 时记 0；多行取等权平均，范围 0–1。',
    '1,0,1,1,0\n0,1,0,0',
    function (s) {
      var rows = labelRows(lines(s), '相关性', 'binary');
      if (rows.length > 2000) fail('查询行数不能超过 2000');
      var vals = rows.map(function (r) {
        var R = 0;
        r.forEach(function (v) { if (v === 1) R++; });
        if (!R) return 0;
        var h = 0;
        for (var i = 0; i < R; i++) if (r[i] === 1) h++;
        return h / R;
      });
      return report('R-Precision', 'R-Precision', vals);
    });

  reg('rank-bpref', 'ml', 'Bpref（不完整标注鲁棒指标）',
    '每行一个查询的“标注+排名”序列：1=已判定相关，0=已判定不相关，-1=未标注（按排名从前往后，逗号或空格分隔）。R=相关数，N=不相关数；Bpref=(1/R)Σ_r max(0, 1−n_r/min(R,N))，n_r 为排在相关项 r 之前的不相关数；N=0 时记 1，R=0 报错；多行取平均，范围 0–1。',
    '1,0,-1,1,0\n1,-1,1',
    function (s) {
      var rows = labelRows(lines(s), '标注', 'bpref');
      if (rows.length > 2000) fail('查询行数不能超过 2000');
      var vals = rows.map(function (r, ri) {
        var R = 0, N = 0;
        r.forEach(function (v) { if (v === 1) R++; else if (v === 0) N++; });
        if (!R) fail('第 ' + (ri + 1) + ' 行没有相关文档（1），Bpref 无定义');
        if (!N) return 1;
        var d = Math.min(R, N), nonrel = 0, acc = 0;
        r.forEach(function (v) {
          if (v === 0) nonrel++;
          else if (v === 1) acc += Math.max(0, 1 - nonrel / d);
        });
        return acc / R;
      });
      return report('Bpref', 'Bpref', vals);
    });

  reg('rank-auc', 'ml', 'ROC-AUC（推荐打分排序能力）',
    '输入恰好两行有限数字（逗号或空格分隔）：第一行正样本（相关/喜欢）得分，第二行负样本得分，每行 1–2000 个。AUC=正样本得分高于负样本的对数占比+0.5×持平占比，范围 0–1；0.5 相当于随机排序，1 为完美区分。',
    '0.9,0.7,0.5\n0.8,0.5,0.3',
    function (s) {
      var rows = lines(s);
      if (rows.length !== 2) fail('需要恰好两行：第一行正样本得分，第二行负样本得分');
      var p = nums(rows[0], '正样本得分'), n = nums(rows[1], '负样本得分');
      if (p.length > 2000 || n.length > 2000) fail('每行得分个数不能超过 2000');
      var win = 0;
      for (var i = 0; i < p.length; i++) {
        for (var j = 0; j < n.length; j++) win += p[i] > n[j] ? 1 : p[i] === n[j] ? 0.5 : 0;
      }
      return 'ROC-AUC = ' + fmt(win / (p.length * n.length)) + '（正样本 ' + p.length + ' 个，负样本 ' + n.length + ' 个）';
    });

  reg('rank-mpr', 'ml', 'MPR 平均百分比排名',
    '首行填 N=目录物品总数（≥2 的整数，如 N=10）；其后每行一个用户的相关物品名次（1 到 N 的整数，逗号分隔，名次越小越靠前，同一行不可重复）。单用户得分=各相关物品 (名次−1)/(N−1) 的均值；MPR=各用户得分的平均，范围 0–1，0 表示相关物品总排第一、0.5 相当于随机，越小越好。',
    'N=10\n1,3\n2,5,10',
    function (s) {
      var b = block(s, ['n']);
      if (b.opts.n === undefined || !/^\d+$/.test(b.opts.n)) fail('首行须填 N=目录物品总数（≥2 的整数），例如 N=10');
      var n = +b.opts.n;
      if (!Number.isSafeInteger(n) || n < 2) fail('目录物品总数 N 必须是≥2 的整数');
      if (b.rows.length > 2000) fail('用户行数不能超过 2000');
      var vals = b.rows.map(function (row, ri) {
        var a = nums(row, '名次第 ' + (ri + 1) + ' 行');
        if (a.length > 500) fail('名次第 ' + (ri + 1) + ' 行不能超过 500 个');
        var seen = new Set();
        a.forEach(function (v, i) {
          if (!Number.isSafeInteger(v) || v < 1 || v > n) fail('名次第 ' + (ri + 1) + ' 行第 ' + (i + 1) + ' 项须为 1–' + n + ' 的整数');
          if (seen.has(v)) fail('名次第 ' + (ri + 1) + ' 行名次重复：' + v);
          seen.add(v);
        });
        return mean(a.map(function (v) { return (v - 1) / (n - 1); }));
      });
      return report('MPR', 'MPR', vals, '用户') + '\n（N=' + n + '：0 最好，0.5 相当于随机，越小越好）';
    });

  /* ---------- 2. 排序一致性 ---------- */

  reg('rank-spearman', 'ml', 'Spearman 秩相关系数',
    '输入恰好两行、每行 2–2000 个有限数字：同一组物品在两个系统或两次评分中的得分/名次（两行按相同物品顺序一一对应，如 1,2,3,4,5 与 1,3,2,5,4）。并列值取平均秩后求 Pearson 相关；输出 ρ（−1 到 1），任一行全部相同则无定义报错。',
    '1,2,3,4,5\n1,3,2,5,4',
    function (s) {
      var rows = lines(s);
      if (rows.length !== 2) fail('需要恰好两行：两行按相同物品顺序给出得分或名次');
      var a = nums(rows[0], '第一行'), b = nums(rows[1], '第二行');
      if (a.length !== b.length) fail('两行数字个数必须相同（当前 ' + a.length + ' 与 ' + b.length + '）');
      if (a.length < 2) fail('至少需要 2 对数据');
      if (a.length > 2000) fail('每行不能超过 2000 个数字');
      var r = pearson(ranks(a), ranks(b));
      if (r === null) fail('至少一行所有数值相同，Spearman 无定义');
      return 'Spearman ρ = ' + fmt(r) + '（n=' + a.length + '，并列取平均秩）';
    });

  reg('rank-kendall', 'ml', 'Kendall τ-b 秩相关系数',
    '输入恰好两行、每行 2–1000 个有限数字：同一组物品在两个系统或两次评分中的得分/名次（按相同物品顺序一一对应，允许并列）。τ-b=(C−D)/√((n0−n1)(n0−n2))，C/D 为一致/不一致对数，n1、n2 为两行各自并列对数；范围 −1 到 1，任一行全部相同则无定义报错。',
    '1,2,3,4,5\n1,3,2,5,4',
    function (s) {
      var rows = lines(s);
      if (rows.length !== 2) fail('需要恰好两行：两行按相同物品顺序给出得分或名次');
      var a = nums(rows[0], '第一行'), b = nums(rows[1], '第二行');
      if (a.length !== b.length) fail('两行数字个数必须相同（当前 ' + a.length + ' 与 ' + b.length + '）');
      if (a.length < 2) fail('至少需要 2 对数据');
      if (a.length > 1000) fail('每行不能超过 1000 个数字');
      var n = a.length, con = 0, dis = 0, tx = 0, ty = 0;
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var dx = a[i] - a[j], dy = b[i] - b[j];
          if (dx === 0 && dy === 0) continue;
          if (dx === 0) tx++;
          else if (dy === 0) ty++;
          else if ((dx > 0) === (dy > 0)) con++;
          else dis++;
        }
      }
      var n0 = n * (n - 1) / 2, den = Math.sqrt((n0 - tx) * (n0 - ty));
      if (!(den > 0)) fail('至少一行所有数值相同，Kendall τ-b 无定义');
      var tau = (con - dis) / den;
      if (Math.abs(tau) < 1e-12) tau = 0;
      return 'Kendall τ-b = ' + fmt(tau) + '（n=' + n + '，一致对 ' + con + '，不一致对 ' + dis + '；x 并列对 ' + tx + '，y 并列对 ' + ty + '）';
    });

  reg('rank-kendall-w', 'ml', 'Kendall W 多排序一致性',
    '每行一个评委/系统对同一组 n 个物品的排序（从最认可到最不认可，物品 ID 用逗号分隔，如 A,B,C,D；2–100 行，每行 2–200 个物品）。各行须恰好包含同一组物品且行内不重复。W=12S/(m²(n³−n))，S=Σ(R_j−m(n+1)/2)²，R_j 为物品 j 的名次和；范围 0–1，1 为完全一致；同时给出 χ²=m(n−1)W（df=n−1）。',
    'A,B,C,D\nA,C,B,D\nA,B,D,C',
    function (s) {
      var rows = lines(s);
      if (rows.length < 2) fail('至少需要 2 行排序（2 个评委或系统）');
      if (rows.length > 100) fail('排序行数不能超过 100');
      var first = ids(rows[0], '第 1 行');
      if (first.length < 2) fail('每行至少需要 2 个物品');
      if (first.length > 200) fail('每行物品数不能超过 200');
      var base = first.slice().sort(), rankSum = new Map();
      first.forEach(function (x) { rankSum.set(x, 0); });
      rows.forEach(function (row, ri) {
        var a = ids(row, '第 ' + (ri + 1) + ' 行');
        if (a.length !== first.length) fail('第 ' + (ri + 1) + ' 行物品数为 ' + a.length + '，应与第 1 行的 ' + first.length + ' 个一致');
        var sorted = a.slice().sort();
        for (var i = 0; i < base.length; i++) if (sorted[i] !== base[i]) fail('第 ' + (ri + 1) + ' 行物品集合与第 1 行不一致');
        a.forEach(function (x, pos) { rankSum.set(x, rankSum.get(x) + pos + 1); });
      });
      var m = rows.length, n = first.length, mid = m * (n + 1) / 2, S = 0;
      first.forEach(function (x) { var d = rankSum.get(x) - mid; S += d * d; });
      var W = 12 * S / (m * m * (n * n * n - n));
      return 'Kendall W = ' + fmt(W) + '（m=' + m + ' 个排序，n=' + n + ' 个物品，χ² = ' + fmt(m * (n - 1) * W) + '，df = ' + (n - 1) + '）';
    });

  reg('rank-topk', 'ml', 'Top-K 重合度（Jaccard@K）',
    '输入可选首行 K=截断深度（正整数，如 K=3；默认取两列表较长者）；其后恰好两行排好序的物品 ID 列表（逗号分隔，如 A,B,C,D；行内不可重复）。各取前 K 个（不足 K 取全部），Jaccard@K=|A∩B|/|A∪B|；范围 0–1，1 为前 K 位集合完全相同，0 为毫无重合。',
    'K=3\nA,B,C,D\nA,C,D,B',
    function (s) {
      var b = block(s, ['k']);
      if (b.rows.length !== 2) fail('需要恰好两行物品 ID 排序');
      var a = ids(b.rows[0], '第 1 行'), c = ids(b.rows[1], '第 2 行');
      if (a.length > 2000 || c.length > 2000) fail('每行物品数不能超过 2000');
      var k = optK(b.opts, Math.max(a.length, c.length));
      var A = a.slice(0, k), B = c.slice(0, k), sa = new Set(A);
      var common = B.filter(function (x) { return sa.has(x); });
      var union = new Set(A.concat(B));
      return 'Jaccard@' + k + ' = ' + fmt(common.length / union.size) + '（共同 ' + common.length + ' 个，并集 ' + union.size + ' 个' +
        (common.length ? '；共同物品：' + common.join('、') : '') + '）';
    });

  reg('rank-rbo', 'ml', 'RBO@K 秩偏置重叠',
    '输入可选首行参数 p=延续概率（0<p<1，默认 0.9）与 K=深度（正整数，不超过两列表较长者，默认取较长者），如 p=0.9, K=4；其后恰好两行物品 ID 排序（逗号分隔，如 A,B,C,D；行内不可重复）。X_d=前 d 位交集大小÷d（不足 d 取全部）；归一化 RBO@K=Σ p^(d−1)·X_d / Σ p^(d−1)（d=1..K），范围 0–1，越靠前的重合权重越大，1 为两排序一致。',
    'p=0.9, K=4\nA,B,C,D\nA,C,B,D',
    function (s) {
      var b = block(s, ['p', 'k']);
      if (b.rows.length !== 2) fail('需要恰好两行物品 ID 排序');
      var a = ids(b.rows[0], '第 1 行'), c = ids(b.rows[1], '第 2 行');
      if (a.length > 2000 || c.length > 2000) fail('每行物品数不能超过 2000');
      var p = 0.9;
      if (b.opts.p !== undefined) {
        if (!isNumToken(b.opts.p) || !(+b.opts.p > 0 && +b.opts.p < 1)) fail('p 必须是 0 与 1 之间的小数（不含端点），例如 p=0.9');
        p = +b.opts.p;
      }
      var longest = Math.max(a.length, c.length), k = optK(b.opts, longest);
      if (k > longest) fail('K 不能超过两列表较长者（' + longest + '）');
      var sa = new Set(), sb = new Set(), inter = 0, num = 0, den = 0, w = 1;
      for (var d = 1; d <= k; d++) {
        if (d <= a.length) { sa.add(a[d - 1]); if (sb.has(a[d - 1])) inter++; }
        if (d <= c.length) { sb.add(c[d - 1]); if (sa.has(c[d - 1])) inter++; }
        num += w * (inter / d);
        den += w;
        w *= p;
      }
      return 'RBO@' + k + '（p=' + fmt(p) + '）= ' + fmt(num / den) + '（归一化加权平均，范围 0–1）';
    });

  reg('rank-shift', 'ml', '排名位移统计',
    '输入恰好两行物品 ID 排序（逗号分隔，如 A,B,C,D,E；行内不可重复，2–500 个），第一行为原排序/系统 A，第二行为新排序/系统 B，两行须包含同一组物品。逐物品计算名次变化（新−原），输出平均绝对位移、最大位移物品与名次不变占比；位移越小两排序越接近，完全一致为 0。',
    'A,B,C,D,E\nC,A,B,E,D',
    function (s) {
      var rows = lines(s);
      if (rows.length !== 2) fail('需要恰好两行物品 ID 排序');
      var a = ids(rows[0], '第一行'), b = ids(rows[1], '第二行');
      if (a.length < 2) fail('至少需要 2 个物品');
      if (a.length > 500) fail('每行物品数不能超过 500');
      if (b.length !== a.length) fail('两行物品个数必须相同（当前 ' + a.length + ' 与 ' + b.length + '）');
      var pos = new Map();
      a.forEach(function (x, i) { pos.set(x, i); });
      b.forEach(function (x) { if (!pos.has(x)) fail('第二行包含第一行没有的物品：' + x); });
      var total = 0, max = 0, maxItems = [], same = 0;
      b.forEach(function (x, j) {
        var d = j - pos.get(x), ad = Math.abs(d);
        total += ad;
        if (ad === 0) same++;
        if (ad > max) { max = ad; maxItems = [x + '（' + (d > 0 ? '后移 ' : '前移 ') + ad + ' 名）']; }
        else if (ad === max && ad > 0) maxItems.push(x + '（' + (d > 0 ? '后移 ' : '前移 ') + ad + ' 名）');
      });
      var detail = max === 0 ? '两行排序完全一致' : '最大位移 ' + max + ' 名：' + maxItems.join('、');
      return '平均绝对位移 = ' + fmt(total / a.length) + ' 名（' + detail + '；' + same + '/' + a.length + ' 个物品名次不变）';
    });

  /* ---------- 3. 推荐多样性与覆盖率 ---------- */

  reg('rank-coverage', 'ml', '目录覆盖率（Coverage）',
    '首行填 N=目录物品总数（正整数，如 N=200）；其后每行一个用户的推荐物品 ID 列表（逗号分隔，1–1000 行，每行 1–500 个；ID 可数字或文本，行内重复计入重复曝光）。目录覆盖率=去重后被推荐过的物品数÷N；同时输出去重物品数、重复曝光条数与人均推荐条数；去重物品数不能超过 N。',
    'N=200\n101,102,103\n102,104,105\n103,105,106\n101,107',
    function (s) {
      var b = block(s, ['n']);
      if (b.opts.n === undefined || !/^\d+$/.test(b.opts.n)) fail('首行须填 N=目录物品总数（正整数），例如 N=200');
      var n = +b.opts.n;
      if (!Number.isSafeInteger(n) || n < 1) fail('目录物品总数 N 必须是正整数');
      if (b.rows.length > 1000) fail('用户行数不能超过 1000');
      var seen = new Set(), total = 0;
      b.rows.forEach(function (row, ri) {
        var a = tokens(row, '用户 ' + (ri + 1));
        total += a.length;
        a.forEach(function (x) { seen.add(x); });
      });
      if (seen.size > n) fail('去重推荐物品数（' + seen.size + '）超过目录物品总数 N=' + n + '，请检查输入');
      return '目录覆盖率 = ' + fmt(seen.size / n * 100) + '%（去重物品 ' + seen.size + ' / 目录 ' + n + '）\n' +
        '推荐总条数 ' + total + ' 条，重复曝光 ' + (total - seen.size) + ' 条，人均推荐 ' + fmt(total / b.rows.length) + ' 条 / 用户（' + b.rows.length + ' 个用户）';
    });

  reg('rank-novelty', 'ml', '推荐新颖性（平均自信息）',
    '输入一个或多个被推荐物品的流行度 p（0<p≤1，如交互用户占比，1–10000 个；逗号、空格或换行分隔，如 0.5,0.25,0.1,0.01）。新颖性=平均(−log2 p)，单位 bit/次；p 越小越新颖，p=1（人人都有）记 0。',
    '0.5,0.25,0.1,0.01',
    function (s) {
      var a = nums(String(s), '流行度');
      if (a.length > 10000) fail('流行度个数不能超过 10000');
      a.forEach(function (p, i) { if (!(p > 0 && p <= 1)) fail('第 ' + (i + 1) + ' 个流行度须在 (0, 1] 内（不能为 0 或大于 1）'); });
      return '平均新颖性 = ' + fmt(mean(a.map(function (p) { return -Math.log2(p); }))) + ' bit/次（共 ' + a.length + ' 次推荐；流行度越低越新颖）';
    });

  reg('rank-diversity', 'ml', '列表内类目多样性（Gini-Simpson）',
    '每行一个用户的推荐列表，填各物品的类目名称（逗号分隔、可重复，如 数码,图书,数码,服饰；1–1000 行，每行 1–500 项，类目名不能为空）。单用户多样性=1−Σ(n_c/n)²，n_c 为该类目出现次数、n 为列表长度；多行取等权平均，范围 0 到 1−1/n，越大越多样。',
    '数码,图书,数码,服饰\n图书,图书,服饰,美食',
    function (s) {
      var rows = lines(s);
      if (rows.length > 1000) fail('用户行数不能超过 1000');
      var vals = rows.map(function (row, ri) {
        var a = tokens(row, '用户 ' + (ri + 1)), cnt = new Map();
        a.forEach(function (x) { cnt.set(x, (cnt.get(x) || 0) + 1); });
        var s2 = 0;
        cnt.forEach(function (v) { s2 += (v / a.length) * (v / a.length); });
        return 1 - s2;
      });
      return report('类目多样性', '类目多样性', vals, '用户');
    });

  reg('rank-personalization', 'ml', '个性化程度（Personalization）',
    '每行一个用户的推荐物品 ID 集合（逗号分隔，如 A,B,C；2–200 行，每行 1–500 个，行内重复 ID 按集合去重）。对每对用户计算 Jaccard 相似度 |A∩B|/|A∪B|，取平均后个性化程度=1−平均 Jaccard；范围 0–1，0 表示所有用户推荐完全相同，越大越因人而异。',
    'A,B,C\nB,C,D\nC,D,E',
    function (s) {
      var rows = lines(s);
      if (rows.length < 2) fail('至少需要 2 行用户推荐列表');
      if (rows.length > 200) fail('用户行数不能超过 200');
      var sets = rows.map(function (row, ri) { return new Set(tokens(row, '用户 ' + (ri + 1))); });
      var sumJ = 0, pairs = 0;
      for (var i = 0; i < sets.length; i++) {
        for (var j = i + 1; j < sets.length; j++) {
          var inter = 0;
          sets[i].forEach(function (x) { if (sets[j].has(x)) inter++; });
          sumJ += inter / (sets[i].size + sets[j].size - inter);
          pairs++;
        }
      }
      var avgJ = sumJ / pairs;
      return '个性化程度 = ' + fmt(Math.max(0, 1 - avgJ)) + '（用户对平均 Jaccard 相似度 = ' + fmt(avgJ) + '，' + sets.length + ' 个用户、' + pairs + ' 对）';
    });

  reg('rank-gini', 'ml', '曝光基尼系数（Gini）',
    '输入每个物品的曝光/推荐次数（非负整数，逗号、空格或换行分隔，如 0,0,10,30；2–20000 项，单个不超过 10 亿，未曝光物品填 0），总曝光须大于 0。Gini=Σ_iΣ_j|x_i−x_j|/(2n²μ)，等价于排序后 Σ(2i−n−1)x_(i)/(nΣx)；范围 0 到 1−1/n，0 表示曝光完全均匀，越大越集中于少数物品。',
    '0,0,10,30',
    function (s) {
      var a = nums(String(s), '曝光次数');
      if (a.length < 2) fail('至少需要 2 个物品的曝光次数');
      if (a.length > 20000) fail('物品数不能超过 20000');
      var total = 0;
      a.forEach(function (v, i) {
        if (!Number.isSafeInteger(v) || v < 0) fail('第 ' + (i + 1) + ' 个曝光次数须为非负整数');
        if (v > 1e9) fail('第 ' + (i + 1) + ' 个曝光次数不能超过 10 亿');
        total += v;
      });
      if (!(total > 0)) fail('总曝光次数必须大于 0');
      var x = a.slice().sort(function (p, q) { return p - q; }), n = x.length, w = 0;
      for (var i = 0; i < n; i++) w += (2 * (i + 1) - n - 1) * x[i];
      var g = Math.max(0, w / (n * total));
      return '曝光基尼系数 = ' + fmt(g) + '（n=' + n + '，总曝光 ' + total + ' 次；0 = 完全均匀，越大越集中）';
    });
})();
