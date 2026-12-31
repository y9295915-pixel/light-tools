/* cluster.js — 聚类、数据预处理与降维工具（40 项）
 * 浏览器经典脚本 IIFE，无外部依赖、不访问网络、不操作 DOM。
 * 通过全局 add(id, cat, name, desc, sample, actions) 注册，全部归入 ml 分类；
 * id 统一以 cluster- 开头，避开已有 ml.js、training.js、retrieval.js 等工具。
 *
 * 约定：
 *   - 纯文本输入，英文逗号/空格/换行分隔；数值保留 12 位有效数字。
 *   - 二维点集每行写 x,y；带标签的点每行写 x,y,label。
 *   - 算法参数写在首行，采用 key=value 形式，可多项用英文逗号分隔。
 *   - 所有异常均为中文 Error；样本规模、维度与迭代次数均有硬上限。
 *
 * 自测：node cluster.js
 */
(function (root) {
  'use strict';

  var collected = Object.create(null);
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  /* ---------- 校验、解析与格式化 ---------- */

  var NUMBER_SRC = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  var NUMBER_RE = new RegExp('^' + NUMBER_SRC + '$');
  var LIST_RE = new RegExp('^\\s*' + NUMBER_SRC + '(?:(?:\\s*,\\s*|\\s+)' + NUMBER_SRC + ')*\\s*$');
  var NUMBER_G = new RegExp(NUMBER_SRC, 'g');

  function fail(message) { throw new Error(message); }

  function fmt(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      fail((label || '计算结果') + '不是有限数字，可能超出可计算范围');
    }
    if (Object.is(value, -0)) value = 0;
    if (Number.isInteger(value) && Math.abs(value) < 1e21) return String(value);
    var rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function fmtList(values, label) {
    return values.map(function (v) { return fmt(v, label); }).join(', ');
  }

  function checkFinite(value, message) {
    if (!Number.isFinite(value)) fail(message || '数值过大，计算结果溢出');
    return value;
  }

  function text(input, label) {
    if (typeof input !== 'string') fail('请输入' + label);
    var value = input.trim();
    if (!value) fail('输入不能为空：请输入' + label);
    return value;
  }

  function linesOf(input, label) {
    var value = text(input, label).replace(/\r\n?/g, '\n');
    return value.split('\n').map(function (line) { return line.trim(); }).filter(function (line) { return line.length > 0; });
  }

  function tokenNumber(token, label) {
    if (!NUMBER_RE.test(token)) fail(label + '不是有效数字：' + (token || '（空）'));
    var value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function parseNumberList(input, label, minCount, maxCount) {
    var value = text(input, label);
    if (/[，、;；]/.test(value)) fail(label + '请使用英文逗号、空格或换行分隔数字');
    if (!LIST_RE.test(value)) fail(label + '格式有误：只能包含数字，用英文逗号、空格或换行分隔');
    var tokens = value.match(NUMBER_G) || [];
    if (tokens.length < minCount) fail(label + '至少需要 ' + minCount + ' 个数字，当前 ' + tokens.length + ' 个');
    if (tokens.length > maxCount) fail(label + '最多支持 ' + maxCount + ' 个数字，当前 ' + tokens.length + ' 个');
    return tokens.map(function (token, index) { return tokenNumber(token, '第 ' + (index + 1) + ' 个数字'); });
  }

  /* 每行固定个数数字，列间可用英文逗号或空白分隔 */
  function parseFixedRows(input, label, count, minRows, maxRows) {
    var lines = linesOf(input, label);
    if (lines.length < minRows) fail(label + '至少需要 ' + minRows + ' 行，当前 ' + lines.length + ' 行');
    if (lines.length > maxRows) fail(label + '最多支持 ' + maxRows + ' 行，当前 ' + lines.length + ' 行');
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var parts = lines[i].indexOf(',') >= 0 ? lines[i].split(',') : lines[i].split(/\s+/);
      if (parts.length !== count) fail(label + '第 ' + (i + 1) + ' 行应为 ' + count + ' 个数字，当前 ' + parts.length + ' 个');
      var row = [];
      for (var j = 0; j < count; j++) {
        var token = parts[j].trim();
        if (!token) fail(label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为空');
        row.push(tokenNumber(token, label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'));
      }
      rows.push(row);
    }
    return rows;
  }

  /* 严格逗号分隔的数值矩阵（无表头） */
  function parseMatrix(input, label, minRows, maxRows, minCols, maxCols) {
    var lines = linesOf(input, label);
    if (lines.length < minRows) fail(label + '至少需要 ' + minRows + ' 行，当前 ' + lines.length + ' 行');
    if (lines.length > maxRows) fail(label + '最多支持 ' + maxRows + ' 行，当前 ' + lines.length + ' 行');
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var cells = lines[i].split(',');
      if (cells.length < minCols) fail(label + '第 ' + (i + 1) + ' 行至少需要 ' + minCols + ' 列');
      if (cells.length > maxCols) fail(label + '第 ' + (i + 1) + ' 行最多支持 ' + maxCols + ' 列');
      if (rows.length && cells.length !== rows[0].length) {
        fail(label + '第 ' + (i + 1) + ' 行有 ' + cells.length + ' 列，与首行的 ' + rows[0].length + ' 列不一致');
      }
      var row = [];
      for (var j = 0; j < cells.length; j++) {
        var token = cells[j].trim();
        if (!token) fail(label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为空');
        row.push(tokenNumber(token, label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'));
      }
      rows.push(row);
    }
    return { rows: rows, n: rows.length, p: rows[0].length };
  }

  function parsePoints(input, label, minN, maxN) {
    var rows = parseFixedRows(input, label, 2, minN, maxN);
    return { points: rows, n: rows.length };
  }

  /* 每行 x,y,label；label 为不含逗号的非空字符串 */
  function parseLabeledPoints(input, label, minN, maxN) {
    var lines = linesOf(input, label);
    if (lines.length < minN) fail(label + '至少需要 ' + minN + ' 行，当前 ' + lines.length + ' 行');
    if (lines.length > maxN) fail(label + '最多支持 ' + maxN + ' 行，当前 ' + lines.length + ' 行');
    var points = [], labels = [];
    for (var i = 0; i < lines.length; i++) {
      var cells = lines[i].split(',');
      if (cells.length !== 3) fail(label + '第 ' + (i + 1) + ' 行应为 x,y,label 三列，当前 ' + cells.length + ' 列');
      var xs = cells[0].trim(), ys = cells[1].trim(), lb = cells[2].trim();
      if (!xs || !ys) fail(label + '第 ' + (i + 1) + ' 行的坐标为空');
      if (!lb) fail(label + '第 ' + (i + 1) + ' 行的标签为空');
      points.push([tokenNumber(xs, label + '第 ' + (i + 1) + ' 行 x'), tokenNumber(ys, label + '第 ' + (i + 1) + ' 行 y')]);
      labels.push(lb);
    }
    return { points: points, labels: labels, n: points.length };
  }

  /* 首行 key=value,key=value；返回数值参数与其余行 */
  function parseKVHeader(input, label, keys) {
    var lines = linesOf(input, label);
    if (lines.length < 2) fail(label + '首行应为参数（如 ' + keys[0] + '=数值），其后输入数据');
    var parts = lines[0].split(',');
    var params = Object.create(null), seen = Object.create(null);
    for (var i = 0; i < parts.length; i++) {
      var item = parts[i].trim();
      var eq = item.indexOf('=');
      if (eq < 1) fail(label + '首行参数格式应为 key=value，多项用英文逗号分隔');
      var key = item.slice(0, eq).trim(), token = item.slice(eq + 1).trim();
      if (keys.indexOf(key) < 0) fail(label + '未知参数 ' + key + '，可用参数：' + keys.join('、'));
      if (seen[key]) fail(label + '参数 ' + key + ' 重复出现');
      if (!token) fail(label + '参数 ' + key + ' 的值为空');
      params[key] = tokenNumber(token, label + ' 参数 ' + key);
      seen[key] = true;
    }
    for (i = 0; i < keys.length; i++) {
      if (!seen[keys[i]]) fail(label + '缺少参数 ' + keys[i] + '，首行应包含 ' + keys.join('、'));
    }
    return { params: params, rest: lines.slice(1).join('\n') };
  }

  function intParam(value, label, min, max) {
    if (!Number.isInteger(value)) fail(label + '必须是整数');
    if (value < min || value > max) fail(label + ' 必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function positiveParam(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  /* ---------- 统计、线性代数与通用辅助 ---------- */

  function sum(values, label) {
    var total = 0;
    for (var i = 0; i < values.length; i++) {
      total += values[i];
      if (!Number.isFinite(total)) fail((label || '数值') + '累加溢出');
    }
    return total;
  }

  function mean(values, label) { return sum(values, label) / values.length; }

  function median(values) {
    if (!values.length) fail('无法计算空序列的中位数');
    var s = values.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  /* 线性插值分位数（与常见 type-7 定义一致），sorted 须已升序 */
  function quantileSorted(sorted, q) {
    if (!(q >= 0 && q <= 1)) fail('分位点必须在 0 到 1 之间');
    if (sorted.length === 1) return sorted[0];
    var pos = (sorted.length - 1) * q;
    var lo = Math.floor(pos), hi = Math.ceil(pos);
    var frac = pos - lo;
    return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
  }

  function dist2(a, b) {
    var total = 0;
    for (var i = 0; i < a.length; i++) {
      var d = a[i] - b[i];
      total += d * d;
      if (!Number.isFinite(total)) fail('坐标跨度过大，距离平方溢出，请缩小坐标量级');
    }
    return total;
  }

  function dist(a, b) { return Math.sqrt(dist2(a, b)); }

  /* 对称矩阵 Jacobi 特征分解；返回 {values, vectors}，vectors[row][col] 为列特征向量 */
  function jacobiEigen(input) {
    var n = input.length, i, j, p, q, k;
    var a = [], v = [];
    for (i = 0; i < n; i++) {
      a.push(input[i].slice());
      v.push([]);
      for (j = 0; j < n; j++) {
        if (!Number.isFinite(input[i][j])) fail('特征分解矩阵含有非有限数字');
        v[i].push(i === j ? 1 : 0);
      }
    }
    for (var sweep = 0; sweep < 80; sweep++) {
      var maxDiag = 0, maxOff = 0;
      for (i = 0; i < n; i++) {
        if (Math.abs(a[i][i]) > maxDiag) maxDiag = Math.abs(a[i][i]);
        for (j = i + 1; j < n; j++) if (Math.abs(a[i][j]) > maxOff) maxOff = Math.abs(a[i][j]);
      }
      if (maxOff <= 1e-14 * Math.max(maxDiag, 1e-300)) break;
      for (p = 0; p < n - 1; p++) {
        for (q = p + 1; q < n; q++) {
          var apq = a[p][q];
          if (Math.abs(apq) <= 1e-16 * Math.max(maxDiag, 1e-300)) continue;
          var theta = (a[q][q] - a[p][p]) / (2 * apq);
          var t;
          if (Math.abs(theta) > 1e150) t = 1 / (2 * theta);
          else t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          var c = 1 / Math.sqrt(1 + t * t);
          var s = t * c;
          for (k = 0; k < n; k++) {
            if (k === p || k === q) continue;
            var akp = a[k][p], akq = a[k][q];
            a[k][p] = a[p][k] = c * akp - s * akq;
            a[k][q] = a[q][k] = s * akp + c * akq;
          }
          var app = a[p][p], aqq = a[q][q];
          a[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
          a[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
          a[p][q] = a[q][p] = 0;
          for (k = 0; k < n; k++) {
            var vkp = v[k][p], vkq = v[k][q];
            v[k][p] = c * vkp - s * vkq;
            v[k][q] = s * vkp + c * vkq;
          }
        }
      }
    }
    var values = [];
    for (i = 0; i < n; i++) values.push(a[i][i]);
    return { values: values, vectors: v };
  }

  /* 按特征值降序返回 {values, vectors:[列向量...]}，列向量已定向：绝对值最大分量为正 */
  function eigenDesc(matrix) {
    var e = jacobiEigen(matrix);
    var order = [];
    for (var i = 0; i < e.values.length; i++) order.push(i);
    order.sort(function (a, b) { return e.values[b] - e.values[a] || a - b; });
    var values = [], vectors = [];
    for (i = 0; i < order.length; i++) {
      var idx = order[i];
      var vec = [];
      for (var r = 0; r < e.values.length; r++) vec.push(e.vectors[r][idx]);
      var maxAbs = 0, sign = 1;
      for (r = 0; r < vec.length; r++) {
        if (Math.abs(vec[r]) > maxAbs) { maxAbs = Math.abs(vec[r]); sign = vec[r] < 0 ? -1 : 1; }
      }
      if (sign < 0) for (r = 0; r < vec.length; r++) vec[r] = -vec[r];
      values.push(e.values[idx]);
      vectors.push(vec);
    }
    return { values: values, vectors: vectors };
  }

  /* 高斯消元求解 A x = b（部分主元），仅用于小规模满秩方程组 */
  function solveLinear(A, b, label) {
    var n = A.length, i, j, k;
    var m = [], rhs = [];
    var scale = 0;
    for (i = 0; i < n; i++) {
      m.push(A[i].slice());
      rhs.push(b[i]);
      for (j = 0; j < n; j++) {
        if (!Number.isFinite(m[i][j])) fail(label + '矩阵含有非有限数字');
        if (Math.abs(m[i][j]) > scale) scale = Math.abs(m[i][j]);
      }
      if (!Number.isFinite(rhs[i])) fail(label + '右端项不是有限数字');
    }
    if (!(scale > 0)) fail(label + '矩阵全为 0，无法求解');
    var tol = scale * 1e-12;
    for (k = 0; k < n; k++) {
      var pivot = k, best = Math.abs(m[k][k]);
      for (i = k + 1; i < n; i++) if (Math.abs(m[i][k]) > best) { best = Math.abs(m[i][k]); pivot = i; }
      if (!(best > tol)) fail(label + '矩阵奇异或接近奇异，无法求解');
      if (pivot !== k) {
        var tmp = m[k]; m[k] = m[pivot]; m[pivot] = tmp;
        var tr = rhs[k]; rhs[k] = rhs[pivot]; rhs[pivot] = tr;
      }
      var div = m[k][k];
      for (j = k; j < n; j++) m[k][j] /= div;
      rhs[k] /= div;
      for (i = 0; i < n; i++) {
        if (i === k) continue;
        var fac = m[i][k];
        if (fac === 0) continue;
        for (j = k; j < n; j++) m[i][j] -= fac * m[k][j];
        rhs[i] -= fac * rhs[k];
      }
    }
    for (i = 0; i < n; i++) checkFinite(rhs[i], label + '求解结果溢出');
    return rhs;
  }

  function groupLabels(labels) {
    var set = Object.create(null);
    for (var i = 0; i < labels.length; i++) set[labels[i]] = true;
    var uniques = Object.keys(set).sort();
    var lookup = Object.create(null);
    for (i = 0; i < uniques.length; i++) lookup[uniques[i]] = i;
    var ids = labels.map(function (lb) { return lookup[lb]; });
    return { uniques: uniques, ids: ids, lookup: lookup };
  }

  /* 确定性伪随机数（LCG），用于固定初始化的可复现算法 */
  function makeRng(seed) {
    var state = seed >>> 0;
    return function () {
      state = (1664525 * state + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }

  /* 经典 MDS：从已校验的对称距离矩阵得到二维坐标与统计量 */
  function mds2FromDistances(D, label) {
    var n = D.length, i, j;
    var D2 = [];
    var rowMean = [];
    var grand = 0;
    for (i = 0; i < n; i++) {
      D2.push([]);
      var rs = 0;
      for (j = 0; j < n; j++) {
        var sq = D[i][j] * D[i][j];
        if (!Number.isFinite(sq)) fail(label + '距离平方溢出，请缩小区间距离');
        D2[i].push(sq);
        rs += sq;
      }
      if (!Number.isFinite(rs)) fail(label + '距离平方和溢出');
      rowMean.push(rs / n);
      grand += rs;
    }
    grand /= (n * n);
    if (!Number.isFinite(grand)) fail(label + '距离平方总均值溢出');
    var B = [];
    for (i = 0; i < n; i++) {
      B.push([]);
      for (j = 0; j < n; j++) B[i].push(-0.5 * (D2[i][j] - rowMean[i] - rowMean[j] + grand));
    }
    var eig = eigenDesc(B);
    var l0 = eig.values[0], l1 = eig.values[1];
    if (!(l0 > 0)) fail(label + '距离矩阵没有正特征值，无法构造坐标');
    if (!(l1 > l0 * 1e-10)) fail(label + '距离矩阵的有效维数不足 2，无法给出二维坐标');
    var posSum = 0;
    for (i = 0; i < n; i++) if (eig.values[i] > 0) posSum += eig.values[i];
    var coords = [];
    for (i = 0; i < n; i++) coords.push([eig.vectors[0][i] * Math.sqrt(l0), eig.vectors[1][i] * Math.sqrt(l1)]);
    return {
      coords: coords, values: eig.values.slice(0, Math.min(4, n)), top2Ratio: (l0 + l1) / posSum,
      l0: l0, l1: l1
    };
  }

  /* ======================================================================
   * 一、聚类（15 项）
   * ==================================================================== */

  function nearestCenter(point, centers) {
    var best = 0, bestD = dist2(point, centers[0]);
    for (var c = 1; c < centers.length; c++) {
      var d = dist2(point, centers[c]);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  /* 确定性 k-means：最远点初始化 + Lloyd 迭代；支持任意维（谱聚类会在嵌入空间调用） */
  function kmeansCore(points, k, maxIter) {
    var n = points.length, dim = points[0].length, i, j, c;
    if (k > n) fail('簇数 k 不能大于样本数 n');
    var centers = [points[0].slice()];
    for (c = 1; c < k; c++) {
      var pick = -1, pickD = -1;
      for (i = 0; i < n; i++) {
        var md = Infinity;
        for (j = 0; j < centers.length; j++) {
          var d = dist2(points[i], centers[j]);
          if (d < md) md = d;
        }
        if (md > pickD) { pickD = md; pick = i; }
      }
      if (!(pickD > 0)) fail('不同样本点不足 ' + k + ' 个，无法用最远点法初始化 k-means');
      centers.push(points[pick].slice());
    }
    var assign = [];
    for (i = 0; i < n; i++) assign.push(-1);
    var iterations = 0, changed = true;
    while (iterations < maxIter && changed) {
      iterations++;
      changed = false;
      for (i = 0; i < n; i++) {
        var nc = nearestCenter(points[i], centers);
        if (nc !== assign[i]) { assign[i] = nc; changed = true; }
      }
      var counts = [];
      for (c = 0; c < k; c++) counts.push(0);
      for (i = 0; i < n; i++) counts[assign[i]]++;
      for (c = 0; c < k; c++) {
        if (counts[c] === 0) {
          var move = -1, moveD = -1;
          for (i = 0; i < n; i++) {
            if (counts[assign[i]] > 1) {
              var dd = dist2(points[i], centers[assign[i]]);
              if (dd > moveD) { moveD = dd; move = i; }
            }
          }
          if (move < 0 || !(moveD > 0)) fail('k-means 出现空簇且无法重新分配，请减少 k 或检查重复点');
          counts[assign[move]]--;
          assign[move] = c;
          counts[c]++;
          centers[c] = points[move].slice();
          changed = true;
        }
      }
      for (c = 0; c < k; c++) {
        var sums = [];
        for (j = 0; j < dim; j++) sums.push(0);
        for (i = 0; i < n; i++) {
          if (assign[i] === c) for (j = 0; j < dim; j++) sums[j] += points[i][j];
        }
        for (j = 0; j < dim; j++) centers[c][j] = checkFinite(sums[j] / counts[c], '聚类中心计算溢出');
      }
    }
    var sse = 0;
    for (i = 0; i < n; i++) sse += dist2(points[i], centers[assign[i]]);
    checkFinite(sse, '簇内平方和溢出');
    return { labels: assign, centers: centers, sse: sse, iterations: iterations, converged: !changed };
  }

  add('cluster-kmeans', 'ml', 'K-means 聚类（确定性初始化）',
    '首行 k=簇数（2–8）；其后每行一个二维点 x,y；限 3–200 个点；用首点+最远点法确定性初始化，再作 Lloyd 迭代（最多 100 轮）；不同点少于 k 会报错；结果依赖初始中心，不保证全局最优。',
    'k=2\n0,0\n0,1\n5,5\n5,6', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'K-means 聚类', ['k']);
        var k = intParam(kv.params.k, 'K-means 簇数 k', 2, 8);
        var data = parsePoints(kv.rest, 'K-means 二维点', 3, 200);
        if (k > data.n) fail('K-means 簇数 k 不能大于样本数 ' + data.n);
        var fit = kmeansCore(data.points, k, 100);
        return 'K-means（k = ' + k + '）：簇标签 = ' + fit.labels.map(function (v) { return v + 1; }).join(',') +
          '；簇中心 = ' + fit.centers.map(function (pt, idx) { return 'C' + (idx + 1) + '(' + fmt(pt[0]) + ',' + fmt(pt[1]) + ')'; }).join('，') +
          '；SSE = ' + fmt(fit.sse) + '；迭代 ' + fit.iterations + ' 轮' + (fit.converged ? '（已收敛）' : '（达到上限，未完全收敛）') +
          '；n = ' + data.n;
      }
    });

  add('cluster-kmedoids', 'ml', 'K-medoids 聚类（PAM 式交替）',
    '首行 k=簇数（2–6）；其后每行二维点 x,y；限 4–80 个点；以最远点法选初始中心点，交替执行最近中心分配与簇内最小总距离中心更新（最多 50 轮）；使用欧氏距离，对离群点较 K-means 稳健。',
    'k=2\n0,0\n0,1\n5,5\n5,6', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'K-medoids 聚类', ['k']);
        var k = intParam(kv.params.k, 'K-medoids 簇数 k', 2, 6);
        var data = parsePoints(kv.rest, 'K-medoids 二维点', 4, 80);
        var pts = data.points, n = data.n, i, j, c;
        if (k > n) fail('K-medoids 簇数 k 不能大于样本数 ' + n);
        var medoids = [0];
        for (c = 1; c < k; c++) {
          var pick = -1, pickD = -1;
          for (i = 0; i < n; i++) {
            var md = Infinity;
            for (j = 0; j < medoids.length; j++) {
              var d = dist2(pts[i], pts[medoids[j]]);
              if (d < md) md = d;
            }
            if (md > pickD) { pickD = md; pick = i; }
          }
          if (!(pickD > 0)) fail('不同样本点不足 ' + k + ' 个，无法初始化 K-medoids');
          medoids.push(pick);
        }
        var assign = [], iterations = 0, changed = true;
        for (i = 0; i < n; i++) assign.push(0);
        while (iterations < 50 && changed) {
          iterations++;
          changed = false;
          for (i = 0; i < n; i++) {
            var bestC = 0, bestD = dist2(pts[i], pts[medoids[0]]);
            for (c = 1; c < k; c++) {
              var dd = dist2(pts[i], pts[medoids[c]]);
              if (dd < bestD) { bestD = dd; bestC = c; }
            }
            if (assign[i] !== bestC) { assign[i] = bestC; changed = true; }
          }
          var counts = [];
          for (c = 0; c < k; c++) counts.push(0);
          for (i = 0; i < n; i++) counts[assign[i]]++;
          for (c = 0; c < k; c++) {
            if (counts[c] === 0) {
              var move = -1, moveD = -1;
              for (i = 0; i < n; i++) {
                if (counts[assign[i]] > 1) {
                  var ddd = dist2(pts[i], pts[medoids[assign[i]]]);
                  if (ddd > moveD) { moveD = ddd; move = i; }
                }
              }
              if (move < 0 || !(moveD > 0)) fail('K-medoids 出现空簇且无法重新分配，请减少 k 或检查重复点');
              counts[assign[move]]--;
              assign[move] = c;
              counts[c]++;
              medoids[c] = move;
              changed = true;
            }
          }
          for (c = 0; c < k; c++) {
            var members = [];
            for (i = 0; i < n; i++) if (assign[i] === c) members.push(i);
            var bestMedoid = medoids[c], bestCost = Infinity;
            for (var a = 0; a < members.length; a++) {
              var cost = 0;
              for (var b = 0; b < members.length; b++) cost += dist(pts[members[a]], pts[members[b]]);
              if (cost < bestCost - 1e-12) { bestCost = cost; bestMedoid = members[a]; }
            }
            if (bestMedoid !== medoids[c]) { medoids[c] = bestMedoid; changed = true; }
          }
        }
        var totalCost = 0;
        for (i = 0; i < n; i++) totalCost += dist(pts[i], pts[medoids[assign[i]]]);
        checkFinite(totalCost, 'K-medoids 总代价溢出');
        return 'K-medoids（k = ' + k + '）：中心所在行号 = ' + medoids.map(function (v) { return v + 1; }).join('、') +
          '；总代价 = ' + fmt(totalCost) + '；簇标签 = ' + assign.map(function (v) { return v + 1; }).join(',') +
          '；迭代 ' + iterations + ' 轮' + (changed ? '（达到上限，未完全收敛）' : '（已收敛）') + '；n = ' + n;
      }
    });

  add('cluster-dbscan', 'ml', 'DBSCAN 密度聚类',
    '首行 eps=邻域半径（>0）,minPts=核心点最少邻域点数（含自身，2–20）；其后每行二维点 x,y；限 3–200 个点；使用欧氏距离、先到先扩展；不要求簇数，可把低密度点标为 0（噪声）；对 eps 与 minPts 敏感。',
    'eps=1.5,minPts=2\n0,0\n0,1\n0.8,0.2\n5,5\n5.2,5.1\n10,10', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'DBSCAN', ['eps', 'minPts']);
        var eps = positiveParam(kv.params.eps, 'DBSCAN 邻域半径 eps');
        var minPts = intParam(kv.params.minPts, 'DBSCAN 的 minPts', 2, 20);
        var data = parsePoints(kv.rest, 'DBSCAN 二维点', 3, 200);
        var pts = data.points, n = data.n, i, j;
        var neighbors = [];
        var coreCount = 0;
        for (i = 0; i < n; i++) {
          neighbors.push([]);
          for (j = 0; j < n; j++) {
            if (dist2(pts[i], pts[j]) <= eps * eps) neighbors[i].push(j);
          }
          if (neighbors[i].length >= minPts) coreCount++;
        }
        var assigned = [], expanded = [];
        for (i = 0; i < n; i++) { assigned.push(-1); expanded.push(false); }
        var clusterId = 0;
        for (i = 0; i < n; i++) {
          if (assigned[i] !== -1) continue;
          if (neighbors[i].length < minPts) { assigned[i] = 0; continue; }
          clusterId++;
          assigned[i] = clusterId;
          expanded[i] = true;
          var queue = [], inQueue = [];
          for (j = 0; j < n; j++) inQueue.push(false);
          for (j = 0; j < neighbors[i].length; j++) {
            var nb = neighbors[i][j];
            if (nb === i) continue;
            if (assigned[nb] <= 0) assigned[nb] = clusterId;
            if (!inQueue[nb]) { queue.push(nb); inQueue[nb] = true; }
          }
          for (var head = 0; head < queue.length; head++) {
            var q = queue[head];
            if (expanded[q]) continue;
            expanded[q] = true;
            if (assigned[q] === 0) assigned[q] = clusterId;
            if (neighbors[q].length >= minPts) {
              for (j = 0; j < neighbors[q].length; j++) {
                var r = neighbors[q][j];
                if (assigned[r] <= 0) assigned[r] = clusterId;
                if (!inQueue[r]) { queue.push(r); inQueue[r] = true; }
              }
            }
          }
        }
        var noise = 0;
        for (i = 0; i < n; i++) if (assigned[i] === 0) noise++;
        return 'DBSCAN（eps = ' + fmt(eps) + '，minPts = ' + minPts + '）：簇数 = ' + clusterId +
          '；核心点 = ' + coreCount + '；噪声点 = ' + noise + '；簇标签（0 为噪声）= ' + assigned.join(',') +
          '；n = ' + n;
      }
    });

  function linkageDistance(A, B, points, mode) {
    var best = mode === 'single' ? Infinity : -Infinity;
    for (var i = 0; i < A.members.length; i++) {
      for (var j = 0; j < B.members.length; j++) {
        var d = dist(points[A.members[i]], points[B.members[j]]);
        if (mode === 'single') { if (d < best) best = d; }
        else if (d > best) best = d;
      }
    }
    return best;
  }

  function agglomerate(points, k, mode) {
    var n = points.length, i, j;
    var clusters = [];
    for (i = 0; i < n; i++) clusters.push({ members: [i], size: 1, mean: points[i].slice() });
    var lastHeight = 0;
    while (clusters.length > k) {
      var m = clusters.length;
      var bestA = 0, bestB = 1, bestVal = Infinity;
      for (var a = 0; a < m - 1; a++) {
        for (var b = a + 1; b < m; b++) {
          var val;
          if (mode === 'ward') {
            var na = clusters[a].size, nb = clusters[b].size;
            val = (na * nb / (na + nb)) * dist2(clusters[a].mean, clusters[b].mean);
          } else {
            val = linkageDistance(clusters[a], clusters[b], points, mode);
          }
          if (val < bestVal) { bestVal = val; bestA = a; bestB = b; }
        }
      }
      checkFinite(bestVal, '层次聚类合并代价溢出');
      lastHeight = bestVal;
      var A = clusters[bestA], B = clusters[bestB];
      var total = A.size + B.size;
      var merged = A.members.concat(B.members);
      var mean = [];
      for (j = 0; j < points[0].length; j++) mean.push((A.mean[j] * A.size + B.mean[j] * B.size) / total);
      clusters[bestA] = { members: merged, size: total, mean: mean };
      clusters.splice(bestB, 1);
    }
    var finalGap = 0;
    if (clusters.length > 1) {
      finalGap = Infinity;
      for (var fa = 0; fa < clusters.length - 1; fa++) {
        for (var fb = fa + 1; fb < clusters.length; fb++) {
          var fv;
          if (mode === 'ward') {
            var fna = clusters[fa].size, fnb = clusters[fb].size;
            fv = (fna * fnb / (fna + fnb)) * dist2(clusters[fa].mean, clusters[fb].mean);
          } else {
            fv = linkageDistance(clusters[fa], clusters[fb], points, mode);
          }
          if (fv < finalGap) finalGap = fv;
        }
      }
      checkFinite(finalGap, '层次聚类簇间距离溢出');
    }
    clusters.sort(function (x, y) { return Math.min.apply(null, x.members) - Math.min.apply(null, y.members); });
    var labels = [];
    for (i = 0; i < n; i++) labels.push(0);
    var sizes = [];
    for (var c = 0; c < clusters.length; c++) {
      sizes.push(clusters[c].size);
      for (i = 0; i < clusters[c].members.length; i++) labels[clusters[c].members[i]] = c + 1;
    }
    var sse = 0;
    if (mode === 'ward') {
      for (c = 0; c < clusters.length; c++) {
        for (i = 0; i < clusters[c].members.length; i++) {
          sse += dist2(points[clusters[c].members[i]], clusters[c].mean);
        }
      }
      checkFinite(sse, 'Ward 簇内平方和溢出');
    }
    return { labels: labels, sizes: sizes, lastHeight: lastHeight, finalGap: finalGap, sse: sse };
  }

  add('cluster-agglomerative-single', 'ml', '层次聚类（单链接）',
    '首行 k=目标簇数（2–min(8,n)）；其后每行二维点 x,y；限 4–100 个点；自底向上合并最近簇，簇间距离取两簇成员欧氏距离的最小值（易产生链式效应）；输出最终 k 簇之间的最小距离（即下一次合并距离）；合并并列时取编号靠前的一对。',
    'k=2\n0,0\n0,1\n0,2\n10,0\n10,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '单链接层次聚类', ['k']);
        var k = intParam(kv.params.k, '目标簇数 k', 2, 8);
        var data = parsePoints(kv.rest, '单链接二维点', 4, 100);
        if (k > data.n) fail('目标簇数 k 不能大于样本数 ' + data.n);
        var fit = agglomerate(data.points, k, 'single');
        return '单链接层次聚类（k = ' + k + '）：簇标签 = ' + fit.labels.join(',') + '；簇大小 = ' + fit.sizes.join('、') +
          '；最终簇间最小距离 = ' + fmt(fit.finalGap) + '；n = ' + data.n;
      }
    });

  add('cluster-agglomerative-complete', 'ml', '层次聚类（全链接）',
    '首行 k=目标簇数（2–min(8,n)）；其后每行二维点 x,y；限 4–100 个点；自底向上合并，簇间距离取两簇成员欧氏距离的最大值（倾向紧凑球状簇）；输出最终 k 簇之间的最大距离（即下一次合并距离）；并列时取编号靠前的一对。',
    'k=2\n0,0\n0,1\n0,2\n10,0\n10,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '全链接层次聚类', ['k']);
        var k = intParam(kv.params.k, '目标簇数 k', 2, 8);
        var data = parsePoints(kv.rest, '全链接二维点', 4, 100);
        if (k > data.n) fail('目标簇数 k 不能大于样本数 ' + data.n);
        var fit = agglomerate(data.points, k, 'complete');
        return '全链接层次聚类（k = ' + k + '）：簇标签 = ' + fit.labels.join(',') + '；簇大小 = ' + fit.sizes.join('、') +
          '；最终簇间最大距离 = ' + fmt(fit.finalGap) + '；n = ' + data.n;
      }
    });

  add('cluster-ward', 'ml', 'Ward 层次聚类',
    '首行 k=目标簇数（2–min(8,n)）；其后每行二维点 x,y；限 4–100 个点；自底向上每次合并使簇内平方和增量 Δ=(nA·nB/(nA+nB))·||mA−mB||² 最小的两簇（欧氏距离）；输出最终簇标签、簇大小与簇内 SSE；并列取编号靠前的一对。',
    'k=2\n0,0\n0,1\n0,2\n10,0\n10,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'Ward 层次聚类', ['k']);
        var k = intParam(kv.params.k, '目标簇数 k', 2, 8);
        var data = parsePoints(kv.rest, 'Ward 二维点', 4, 100);
        if (k > data.n) fail('目标簇数 k 不能大于样本数 ' + data.n);
        var fit = agglomerate(data.points, k, 'ward');
        return 'Ward 层次聚类（k = ' + k + '）：簇标签 = ' + fit.labels.join(',') + '；簇大小 = ' + fit.sizes.join('、') +
          '；簇内 SSE = ' + fmt(fit.sse) + '；n = ' + data.n;
      }
    });

  add('cluster-mean-shift', 'ml', '均值漂移聚类（高斯核）',
    '首行 bandwidth=带宽 h（>0）；其后每行二维点 x,y；限 3–150 个点；以高斯核加权均值迭代，最多 200 轮、位移阈值 1e-4×max(1,h)；收敛点距离 ≤0.5h 合并为同一模式，再按最近模式分配；h 过小会产生过多模式，过大则全部合并，未在 200 轮内收敛会报错。',
    'bandwidth=1.2\n0,0\n0.2,0.1\n-0.1,0.2\n5,5\n5.2,4.9\n4.8,5.1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '均值漂移聚类', ['bandwidth']);
        var h = positiveParam(kv.params.bandwidth, '均值漂移带宽 bandwidth');
        var data = parsePoints(kv.rest, '均值漂移二维点', 3, 150);
        var pts = data.points, n = data.n, i, j, t;
        var h2 = h * h, shiftTol = 1e-4 * Math.max(1, h);
        var converged = [], allOk = true;
        for (i = 0; i < n; i++) {
          var cur = pts[i].slice(), ok = false;
          for (t = 0; t < 200; t++) {
            var sw = 0, sx = 0, sy = 0;
            for (j = 0; j < n; j++) {
              var d2 = dist2(cur, pts[j]);
              var w = Math.exp(-d2 / (2 * h2));
              if (!Number.isFinite(w)) w = 0;
              sw += w; sx += w * pts[j][0]; sy += w * pts[j][1];
            }
            checkFinite(sw, '均值漂移权重和溢出');
            var nx = sx / sw, ny = sy / sw;
            var shift = Math.sqrt((nx - cur[0]) * (nx - cur[0]) + (ny - cur[1]) * (ny - cur[1]));
            cur = [nx, ny];
            if (shift <= shiftTol) { ok = true; break; }
          }
          if (!ok) allOk = false;
          converged.push(cur);
        }
        if (!allOk) fail('均值漂移在 200 轮内未全部收敛，请调整 bandwidth 或检查坐标量级');
        var mergeRadius = 0.5 * h;
        var modeInfo = [];
        for (i = 0; i < n; i++) {
          var found = -1;
          for (j = 0; j < modeInfo.length; j++) {
            if (dist(converged[i], modeInfo[j].mode) <= mergeRadius) { found = j; break; }
          }
          if (found < 0) modeInfo.push({ mode: converged[i].slice(), sum: converged[i].slice(), count: 1 });
          else {
            modeInfo[found].sum[0] += converged[i][0];
            modeInfo[found].sum[1] += converged[i][1];
            modeInfo[found].count++;
            modeInfo[found].mode = [modeInfo[found].sum[0] / modeInfo[found].count, modeInfo[found].sum[1] / modeInfo[found].count];
          }
        }
        var labels = [], counts = [];
        for (j = 0; j < modeInfo.length; j++) counts.push(0);
        for (i = 0; i < n; i++) {
          var best = 0, bestD = dist2(pts[i], modeInfo[0].mode);
          for (j = 1; j < modeInfo.length; j++) {
            var dj = dist2(pts[i], modeInfo[j].mode);
            if (dj < bestD) { bestD = dj; best = j; }
          }
          labels.push(best + 1);
          counts[best]++;
        }
        return '均值漂移（bandwidth = ' + fmt(h) + '）：模式数 = ' + modeInfo.length + '；模式中心 = ' +
          modeInfo.map(function (m, idx) { return 'M' + (idx + 1) + '(' + fmt(m.mode[0]) + ',' + fmt(m.mode[1]) + ')'; }).join('，') +
          '；簇大小 = ' + counts.join('、') + '；簇标签 = ' + labels.join(',') + '；n = ' + n;
      }
    });

  add('cluster-gmm-1d', 'ml', '一维高斯混合模型（EM）',
    '首行 k=成分数（2–5）；其后输入一列数值（逗号、空格或换行分隔）；限 4–200 个数且 k≤n；分位数初始化均值，EM 最多 2000 轮、对数似然收敛阈值 1e-6，方差下限为全局方差×1e-6；可能收敛到局部最优，分量消失或未收敛时报错。',
    'k=2\n1,1.1,0.9,1.2,1.05,10,10.2,9.8,10.1,9.9', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '一维高斯混合模型', ['k']);
        var k = intParam(kv.params.k, 'GMM 成分数 k', 2, 5);
        var x = parseNumberList(kv.rest, '一维样本', 4, 200);
        var n = x.length, i, c, t;
        if (k > n) fail('GMM 成分数 k 不能大于样本数 ' + n);
        var sorted = x.slice().sort(function (a, b) { return a - b; });
        var globalMean = mean(x, 'GMM');
        var globalVar = 0;
        for (i = 0; i < n; i++) globalVar += (x[i] - globalMean) * (x[i] - globalMean);
        globalVar /= n;
        if (!(globalVar > 0)) fail('所有样本相同，方差为 0，无法拟合高斯混合模型');
        var varFloor = Math.max(globalVar * 1e-6, 1e-12);
        var mus = [], vars = [], weights = [], resp = [];
        for (c = 0; c < k; c++) {
          mus.push(quantileSorted(sorted, (c + 0.5) / k));
          vars.push(globalVar);
          weights.push(1 / k);
        }
        for (i = 0; i < n; i++) {
          resp.push([]);
          for (c = 0; c < k; c++) resp[i].push(1 / k);
        }
        var log2pi = Math.log(2 * Math.PI);
        function logPdf(val, mu, variance) {
          var d = val - mu;
          return -0.5 * (log2pi + Math.log(variance) + d * d / variance);
        }
        var ll = -Infinity, iterations = 0, converged = false;
        for (t = 1; t <= 2000; t++) {
          iterations = t;
          for (i = 0; i < n; i++) {
            var logs = [], maxLog = -Infinity;
            for (c = 0; c < k; c++) {
              var lp = Math.log(weights[c]) + logPdf(x[i], mus[c], vars[c]);
              logs.push(lp);
              if (lp > maxLog) maxLog = lp;
            }
            if (!Number.isFinite(maxLog)) fail('GMM 对数密度下溢，请检查数据量级');
            var sumExp = 0;
            for (c = 0; c < k; c++) { resp[i][c] = Math.exp(logs[c] - maxLog); sumExp += resp[i][c]; }
            for (c = 0; c < k; c++) resp[i][c] /= sumExp;
          }
          var newW = [], newMu = [], newVar = [];
          for (c = 0; c < k; c++) {
            var nk = 0, sx = 0;
            for (i = 0; i < n; i++) { nk += resp[i][c]; sx += resp[i][c] * x[i]; }
            if (!(nk > 1e-8)) fail('GMM 某个成分的权重趋近于 0，请减少 k 或检查数据分布');
            var mu = sx / nk, vv = 0;
            for (i = 0; i < n; i++) { var dd = x[i] - mu; vv += resp[i][c] * dd * dd; }
            newW.push(nk / n);
            newMu.push(mu);
            newVar.push(Math.max(vv / nk, varFloor));
            if (!Number.isFinite(mu) || !Number.isFinite(vv)) fail('GMM 参数计算溢出');
          }
          weights = newW; mus = newMu; vars = newVar;
          var newLL = 0;
          for (i = 0; i < n; i++) {
            var lse = -Infinity;
            for (c = 0; c < k; c++) {
              var term = Math.log(weights[c]) + logPdf(x[i], mus[c], vars[c]);
              if (term > lse) lse = term;
            }
            var se = 0;
            for (c = 0; c < k; c++) se += Math.exp(Math.log(weights[c]) + logPdf(x[i], mus[c], vars[c]) - lse);
            newLL += lse + Math.log(se);
          }
          if (!Number.isFinite(newLL)) fail('GMM 对数似然溢出');
          if (t > 1 && Math.abs(newLL - ll) <= 1e-6 * (1 + Math.abs(newLL))) { converged = true; ll = newLL; break; }
          ll = newLL;
        }
        if (!converged) fail('GMM 的 EM 在 2000 轮内未收敛，请减少 k 或检查数据量级');
        var labels = [], counts = [];
        for (c = 0; c < k; c++) counts.push(0);
        for (i = 0; i < n; i++) {
          var best = 0;
          for (c = 1; c < k; c++) if (resp[i][c] > resp[i][best]) best = c;
          labels.push(best + 1);
          counts[best]++;
        }
        return '一维 GMM（k = ' + k + '）：均值 = ' + mus.map(function (v) { return fmt(v); }).join('、') +
          '；方差 = ' + vars.map(function (v) { return fmt(v); }).join('、') +
          '；权重 = ' + weights.map(function (v) { return fmt(v); }).join('、') +
          '；对数似然 = ' + fmt(ll) + '；簇标签 = ' + labels.join(',') + '；簇大小 = ' + counts.join('、') +
          '；迭代 ' + iterations + ' 轮；n = ' + n;
      }
    });

  add('cluster-spectral', 'ml', '谱聚类（RBF 亲和 + NGW）',
    '首行 k=簇数（2–4）,sigma=高斯核带宽（>0）；其后每行二维点 x,y；限 4–60 个点；构造 Wᵢⱼ=exp(−||xᵢ−xⱼ||²/(2σ²))，对归一化亲和矩阵 D⁻¹ᐟ²WD⁻¹ᐟ² 取前 k 个特征向量、行归一化后作确定性 K-means；sigma 过小会导致亲和矩阵近似断开，过大则簇不可分。',
    'k=2,sigma=1.5\n0,0\n0,1\n1,0\n1,1\n6,0\n6,1\n5,0\n5,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '谱聚类', ['k', 'sigma']);
        var k = intParam(kv.params.k, '谱聚类簇数 k', 2, 4);
        var sigma = positiveParam(kv.params.sigma, '谱聚类 sigma');
        var data = parsePoints(kv.rest, '谱聚类二维点', 4, 60);
        var pts = data.points, n = data.n, i, j;
        if (k > n) fail('谱聚类簇数 k 不能大于样本数 ' + n);
        var W = [], deg = [];
        for (i = 0; i < n; i++) { W.push([]); deg.push(0); }
        for (i = 0; i < n; i++) {
          for (j = i + 1; j < n; j++) {
            var d2 = dist2(pts[i], pts[j]);
            var w = Math.exp(-d2 / (2 * sigma * sigma));
            checkFinite(w, '谱聚类亲和度计算溢出');
            W[i][j] = w; W[j][i] = w;
            deg[i] += w; deg[j] += w;
          }
        }
        var M = [];
        for (i = 0; i < n; i++) {
          M.push([]);
          if (!(deg[i] > 0)) fail('谱聚类出现零度样本点（sigma 过小），请增大 sigma');
          for (j = 0; j < n; j++) {
            if (i === j) M[i].push(0);
            else M[i].push(W[i][j] / Math.sqrt(deg[i] * deg[j]));
          }
        }
        var eig = eigenDesc(M);
        if (!(eig.values[k - 1] > 1e-10)) fail('归一化亲和矩阵的第 ' + k + ' 个特征值过小，请调整 sigma 或 k');
        var U = [];
        for (i = 0; i < n; i++) {
          var row = [], norm2 = 0;
          for (j = 0; j < k; j++) { row.push(eig.vectors[j][i]); norm2 += row[j] * row[j]; }
          if (!(norm2 > 1e-24)) fail('谱嵌入出现零范数行，无法聚类');
          var nrm = Math.sqrt(norm2);
          for (j = 0; j < k; j++) row[j] /= nrm;
          U.push(row);
        }
        var fit = kmeansCore(U, k, 100);
        return '谱聚类（k = ' + k + '，sigma = ' + fmt(sigma) + '）：簇标签 = ' + fit.labels.map(function (v) { return v + 1; }).join(',') +
          '；前 k 个特征值 = ' + eig.values.slice(0, k).map(function (v) { return fmt(v); }).join('、') +
          '；簇大小 = ' + (function () { var cs = []; for (var c = 0; c < k; c++) cs.push(0); fit.labels.forEach(function (v) { cs[v]++; }); return cs.join('、'); })() +
          '；n = ' + n + '（谱嵌入空间 K-means 迭代 ' + fit.iterations + ' 轮）';
      }
    });

  /* ---------- 聚类评价指标 ---------- */

  add('cluster-silhouette', 'ml', '轮廓系数（Silhouette）',
    '每行 x,y,label（英文逗号分隔，标签为不含逗号的字符串）；限 4–120 个点、2 至 n−1 个簇；单点簇轮廓系数按 0 计；a 为同簇平均距离、b 为最近异簇平均距离，s=(b−a)/max(a,b)；标签为任意非空字符串，仅按相等分组。',
    '0,0,A\n0,1,A\n1,0,A\n5,0,B\n5,1,B\n6,0,B', {
      '计算': function (s) {
        var data = parseLabeledPoints(s, '轮廓系数数据', 4, 120);
        var n = data.n, pts = data.points, groups = groupLabels(data.labels), k = groups.uniques.length;
        if (k < 2) fail('轮廓系数至少需要 2 个簇，当前只有 ' + k + ' 个');
        if (k >= n) fail('轮廓系数要求簇数小于样本数 n（当前 ' + k + ' 个簇、' + n + ' 个点），否则 b 无定义');
        var ids = groups.ids, i, j, c;
        var sizes = [];
        for (c = 0; c < k; c++) sizes.push(0);
        for (i = 0; i < n; i++) sizes[ids[i]]++;
        var D = [];
        for (i = 0; i < n; i++) {
          D.push([]);
          for (j = 0; j < n; j++) D[i].push(i === j ? 0 : dist(pts[i], pts[j]));
        }
        var svals = [];
        var neg = 0;
        for (i = 0; i < n; i++) {
          var own = ids[i];
          var si;
          if (sizes[own] === 1) si = 0;
          else {
            var aSum = 0;
            for (j = 0; j < n; j++) if (j !== i && ids[j] === own) aSum += D[i][j];
            var a = aSum / (sizes[own] - 1);
            var b = Infinity;
            for (c = 0; c < k; c++) {
              if (c === own) continue;
              var sumC = 0;
              for (j = 0; j < n; j++) if (ids[j] === c) sumC += D[i][j];
              var avgC = sumC / sizes[c];
              if (avgC < b) b = avgC;
            }
            var denom = Math.max(a, b);
            si = denom > 0 ? (b - a) / denom : 0;
          }
          if (si < 0) neg++;
          svals.push(si);
        }
        var total = 0;
        for (i = 0; i < n; i++) total += svals[i];
        var perCluster = [];
        for (c = 0; c < k; c++) {
          var sc = 0, cc = 0;
          for (i = 0; i < n; i++) if (ids[i] === c) { sc += svals[i]; cc++; }
          perCluster.push(groups.uniques[c] + '=' + fmt(sc / cc));
        }
        return '平均轮廓系数 = ' + fmt(total / n) + '；各簇平均：' + perCluster.join('，') +
          '；s<0 的点数 = ' + neg + '；簇数 = ' + k + '；n = ' + n + '（越接近 1 聚类越紧凑分离）';
      }
    });

  add('cluster-davies-bouldin', 'ml', 'Davies–Bouldin 指数',
    '每行 x,y,label；限 4–200 个点、至少 2 个簇；sᵢ 为簇内点到质心的平均欧氏距离，Rᵢⱼ=(sᵢ+sⱼ)/d(cᵢ,cⱼ)，DB 为各簇最大 Rᵢⱼ 的平均；要求任意两簇质心不重合；DB 越小越好，无绝对阈值。',
    '0,0,A\n0,1,A\n1,0,A\n5,0,B\n5,1,B\n6,0,B', {
      '计算': function (s) {
        var data = parseLabeledPoints(s, 'Davies–Bouldin 数据', 4, 200);
        var pts = data.points, n = data.n, groups = groupLabels(data.labels), k = groups.uniques.length, i, j, c;
        if (k < 2) fail('Davies–Bouldin 指数至少需要 2 个簇');
        var ids = groups.ids, counts = [], sums = [], centroids = [], scatter = [];
        for (c = 0; c < k; c++) { counts.push(0); sums.push([0, 0]); }
        for (i = 0; i < n; i++) {
          var g = ids[i];
          counts[g]++; sums[g][0] += pts[i][0]; sums[g][1] += pts[i][1];
        }
        for (c = 0; c < k; c++) {
          var cen = [sums[c][0] / counts[c], sums[c][1] / counts[c]];
          centroids.push(cen);
          var sc = 0;
          for (i = 0; i < n; i++) if (ids[i] === c) sc += dist(pts[i], cen);
          scatter.push(sc / counts[c]);
        }
        var total = 0, details = [];
        for (i = 0; i < k; i++) {
          var worst = -Infinity, worstJ = -1;
          for (j = 0; j < k; j++) {
            if (i === j) continue;
            var d = dist(centroids[i], centroids[j]);
            if (!(d > 0)) fail('簇 ' + groups.uniques[i] + ' 与簇 ' + groups.uniques[j] + ' 的质心重合，DB 指数无定义');
            var r = (scatter[i] + scatter[j]) / d;
            if (r > worst) { worst = r; worstJ = j; }
          }
          total += worst;
          details.push(groups.uniques[i] + '→' + groups.uniques[worstJ] + ':' + fmt(worst));
        }
        return 'Davies–Bouldin 指数 DB = ' + fmt(total / k) + '；簇内平均散度 = ' +
          groups.uniques.map(function (u, idx) { return u + '=' + fmt(scatter[idx]); }).join('，') +
          '；各簇最大 Rᵢⱼ：' + details.join('，') + '；簇数 = ' + k + '；n = ' + n + '（越小越好）';
      }
    });

  add('cluster-calinski-harabasz', 'ml', 'Calinski–Harabasz 指数',
    '每行 x,y,label；限 4–200 个点、至少 2 个簇且簇数小于 n；CH=[tr(B)/(k−1)]/[tr(W)/(n−k)]，B 为簇间离散矩阵、W 为簇内离散矩阵；要求簇内离散度>0；CH 越大越好，但会受簇形状与规模影响。',
    '0,0,A\n0,1,A\n1,0,A\n5,0,B\n5,1,B\n6,0,B', {
      '计算': function (s) {
        var data = parseLabeledPoints(s, 'Calinski–Harabasz 数据', 4, 200);
        var pts = data.points, n = data.n, groups = groupLabels(data.labels), k = groups.uniques.length, i, j, c;
        if (k < 2) fail('Calinski–Harabasz 指数至少需要 2 个簇');
        if (k >= n) fail('Calinski–Harabasz 指数要求簇数小于样本数 n');
        var ids = groups.ids, counts = [], sums = [], centroids = [];
        for (c = 0; c < k; c++) { counts.push(0); sums.push([0, 0]); }
        var overall = [0, 0];
        for (i = 0; i < n; i++) {
          var g = ids[i];
          counts[g]++; sums[g][0] += pts[i][0]; sums[g][1] += pts[i][1];
          overall[0] += pts[i][0]; overall[1] += pts[i][1];
        }
        overall[0] /= n; overall[1] /= n;
        for (c = 0; c < k; c++) centroids.push([sums[c][0] / counts[c], sums[c][1] / counts[c]]);
        var between = 0, within = 0;
        for (c = 0; c < k; c++) between += counts[c] * dist2(centroids[c], overall);
        for (i = 0; i < n; i++) within += dist2(pts[i], centroids[ids[i]]);
        checkFinite(between, '簇间离散度溢出');
        checkFinite(within, '簇内离散度溢出');
        if (!(within > 0)) fail('簇内离散度为 0（每个簇内点完全重合），Calinski–Harabasz 指数无定义');
        var ch = (between / (k - 1)) / (within / (n - k));
        return 'Calinski–Harabasz 指数 CH = ' + fmt(ch) + '；簇间离散度 = ' + fmt(between) + '；簇内离散度 = ' +
          fmt(within) + '；簇数 = ' + k + '；n = ' + n + '（越大越好）';
      }
    });

  add('cluster-dunn', 'ml', 'Dunn 指数',
    '每行 x,y,label；限 4–200 个点、至少 2 个簇；Dunn = 最小簇间距离 / 最大簇内直径（直径取簇内最远两点欧氏距离）；要求最大直径>0；最小簇间距离可为 0；Dunn 越大越好，计算量随 n² 增长。',
    '0,0,A\n0,1,A\n1,0,A\n5,0,B\n5,1,B\n6,0,B', {
      '计算': function (s) {
        var data = parseLabeledPoints(s, 'Dunn 指数数据', 4, 200);
        var pts = data.points, n = data.n, groups = groupLabels(data.labels), k = groups.uniques.length, i, j, c;
        if (k < 2) fail('Dunn 指数至少需要 2 个簇');
        var ids = groups.ids;
        var minInter = Infinity, diameters = [];
        for (c = 0; c < k; c++) diameters.push(0);
        for (i = 0; i < n; i++) {
          for (j = i + 1; j < n; j++) {
            var d = dist(pts[i], pts[j]);
            if (ids[i] === ids[j]) { if (d > diameters[ids[i]]) diameters[ids[i]] = d; }
            else if (d < minInter) minInter = d;
          }
        }
        var maxDiam = Math.max.apply(null, diameters);
        if (!(maxDiam > 0)) fail('所有簇的直径均为 0（簇内点全部重合），Dunn 指数无定义');
        return 'Dunn 指数 = ' + fmt(minInter / maxDiam) + '；最小簇间距离 = ' + fmt(minInter) + '；最大簇内直径 = ' +
          fmt(maxDiam) + '；簇数 = ' + k + '；n = ' + n + '（越大越好）';
      }
    });

  add('cluster-elbow', 'ml', 'K-means 肘部法（SSE 曲线）',
    '首行 maxK=最大簇数（2–8）；其后每行二维点 x,y；限 4–120 个点且不同点数不少于 maxK；对 k=1…maxK 分别做确定性 K-means 并计算 SSE；把 k 与 SSE 归一化到 [0,1] 后取离首尾连线最远的 k 作为肘部；曲线不单调或肘部不明显时结论仅供参考。',
    'maxK=4\n0,0\n0,1\n1,0\n1,1\n6,0\n6,1\n7,0\n7,1\n3,6\n3,7\n4,6\n4,7', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '肘部法', ['maxK']);
        var maxK = intParam(kv.params.maxK, '肘部法 maxK', 2, 8);
        var data = parsePoints(kv.rest, '肘部法二维点', 4, 120);
        var pts = data.points, n = data.n, i;
        if (maxK > n) fail('肘部法 maxK 不能大于样本数 n');
        var sses = [];
        var c0 = [mean(pts.map(function (p) { return p[0]; }), '肘部法'), mean(pts.map(function (p) { return p[1]; }), '肘部法')];
        var sse1 = 0;
        for (i = 0; i < n; i++) sse1 += dist2(pts[i], c0);
        checkFinite(sse1, '肘部法 SSE 溢出');
        if (!(sse1 > 0)) fail('所有点重合，SSE 恒为 0，无法用肘部法选择 k');
        sses.push(sse1);
        for (var k = 2; k <= maxK; k++) {
          var fit = kmeansCore(pts, k, 100);
          sses.push(fit.sse);
        }
        var minS = Math.min.apply(null, sses), maxS = Math.max.apply(null, sses);
        var bestK = 1, bestDist = -1;
        for (i = 0; i < maxK - 1; i++) {
          var xk = i / (maxK - 1);
          var yk = (sses[i] - minS) / (maxS - minS);
          var dline = Math.abs(xk + yk - 1) / Math.SQRT2;
          if (dline > bestDist) { bestDist = dline; bestK = i + 1; }
        }
        return '肘部法（maxK = ' + maxK + '）：SSE(k=1…) = ' +
          sses.map(function (v, idx) { return 'k' + (idx + 1) + ':' + fmt(v); }).join('，') +
          '；建议肘部 k = ' + bestK + '（离首尾归一化连线最远，距离 = ' + fmt(bestDist) + '）；n = ' + n;
      }
    });

  add('cluster-ari', 'ml', '调整兰德指数 ARI',
    '输入恰好两行，每行是同一批样本的聚类标签（英文逗号分隔，标签为不含逗号的非空字符串）；限每行 2–500 个标签，两行长度必须相同；按列联表计算 ARI，范围约 −0.5 到 1，1 表示划分完全一致；当分母为 0（两边都是平凡单簇或全单点划分）时按惯例取 1。',
    'A,A,B,B,C,C\n1,1,2,2,3,3', {
      '计算': function (s) {
        var lines = linesOf(s, 'ARI 标签');
        if (lines.length !== 2) fail('ARI 需要恰好两行聚类标签，当前有 ' + lines.length + ' 行');
        var a = lines[0].split(',').map(function (v) { return v.trim(); });
        var b = lines[1].split(',').map(function (v) { return v.trim(); });
        for (var t = 0; t < a.length; t++) if (!a[t]) fail('第一行第 ' + (t + 1) + ' 个标签为空');
        for (t = 0; t < b.length; t++) if (!b[t]) fail('第二行第 ' + (t + 1) + ' 个标签为空');
        if (a.length !== b.length) fail('两行标签数量必须相同（当前 ' + a.length + ' 与 ' + b.length + '）');
        var n = a.length;
        if (n < 2) fail('ARI 至少需要 2 个样本');
        if (n > 500) fail('ARI 最多支持 500 个样本');
        var ga = groupLabels(a), gb = groupLabels(b), i, j;
        var table = [];
        for (i = 0; i < ga.uniques.length; i++) { table.push([]); for (j = 0; j < gb.uniques.length; j++) table[i].push(0); }
        for (i = 0; i < n; i++) table[ga.ids[i]][gb.ids[i]]++;
        function comb2(x) { return x * (x - 1) / 2; }
        var sumComb = 0, sumA = 0, sumB = 0;
        for (i = 0; i < ga.uniques.length; i++) {
          var ra = 0;
          for (j = 0; j < gb.uniques.length; j++) { sumComb += comb2(table[i][j]); ra += table[i][j]; }
          sumA += comb2(ra);
        }
        for (j = 0; j < gb.uniques.length; j++) {
          var cb = 0;
          for (i = 0; i < ga.uniques.length; i++) cb += table[i][j];
          sumB += comb2(cb);
        }
        var totalComb = comb2(n);
        var expected = sumA * sumB / totalComb;
        var maxIndex = 0.5 * (sumA + sumB);
        var denom = maxIndex - expected;
        var ari;
        if (Math.abs(denom) <= 1e-15) ari = Math.abs(sumComb - expected) <= 1e-12 ? 1 : 0;
        else ari = (sumComb - expected) / denom;
        if (ari > 1 && ari - 1 < 1e-10) ari = 1;
        return '调整兰德指数 ARI = ' + fmt(ari) + '；列联表规模 = ' + ga.uniques.length + '×' + gb.uniques.length +
          '；n = ' + n + '（1 为完全一致，0 接近随机划分）';
      }
    });

  /* ======================================================================
   * 二、数据预处理（13 项）
   * ==================================================================== */

  function matrixText(rows) {
    return rows.map(function (row) { return row.map(function (v) { return fmt(v); }).join(','); }).join('\n');
  }

  add('cluster-maxabs-scale', 'ml', '绝对值最大缩放（MaxAbs）',
    '每行一个样本、英文逗号分隔的实数矩阵；限 2–200 行、1–20 列；按列除以该列最大绝对值 max|x|，保留符号与 0，把每个非零列映射到 [−1,1]；某列全为 0 会报错；不中心化，适合稀疏或已中心化数据，输出范围与用途不同于 Min–Max 和 Z-score。',
    '-4,2\n2,4\n0,8', {
      '计算': function (s) {
        var data = parseMatrix(s, 'MaxAbs 数据矩阵', 2, 200, 1, 20);
        var n = data.n, p = data.p, i, j;
        var scales = [], out = [];
        for (i = 0; i < n; i++) out.push([]);
        for (j = 0; j < p; j++) {
          var maxAbs = 0;
          for (i = 0; i < n; i++) {
            var av = Math.abs(data.rows[i][j]);
            if (av > maxAbs) maxAbs = av;
          }
          if (!(maxAbs > 0) || !Number.isFinite(maxAbs)) fail('第 ' + (j + 1) + ' 列全为 0（或绝对值溢出），无法用 MaxAbs 缩放');
          scales.push(maxAbs);
          for (i = 0; i < n; i++) out[i].push(data.rows[i][j] / maxAbs);
        }
        return 'MaxAbs 缩放矩阵（按列除以最大绝对值，范围为 [−1,1]）：\n' + matrixText(out) +
          '\n各列 max|x|：' + fmtList(scales) + '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-row-softmax', 'ml', '行 Softmax 归一化',
    '每行一个样本、英文逗号分隔的有限实数得分；限 2–200 行、1–20 列；对每行计算 exp(x−行最大值)/Σexp(x−行最大值)，输出每行和为 1 的非负概率矩阵；先减行最大值以保证数值稳定；单列输入恒输出 1；行内差距会被指数放大，非有限数会报错。',
    '1,2,3\n2,2,2\n-1,0,1', {
      '计算': function (s) {
        var data = parseMatrix(s, '行 Softmax 数据矩阵', 2, 200, 1, 20);
        var n = data.n, p = data.p, i, j;
        var out = [];
        for (i = 0; i < n; i++) {
          var mx = data.rows[i][0];
          for (j = 1; j < p; j++) if (data.rows[i][j] > mx) mx = data.rows[i][j];
          var exps = [], sumExp = 0;
          for (j = 0; j < p; j++) {
            var ev = Math.exp(data.rows[i][j] - mx);
            exps.push(ev);
            sumExp += ev;
          }
          if (!(sumExp > 0) || !Number.isFinite(sumExp)) fail('第 ' + (i + 1) + ' 行 Softmax 分母无效（可能数值溢出）');
          out.push(exps.map(function (v) { return v / sumExp; }));
        }
        return '行 Softmax 归一化概率矩阵（每行和为 1）：\n' + matrixText(out) + '\nn = ' + n + '，p = ' + p +
          '（先减行最大值以保证数值稳定；单列时每行恒为 1）';
      }
    });

  add('cluster-robust-scale', 'ml', '稳健标准化（中位数与 MAD）',
    '每行一个样本、英文逗号分隔；限 3–200 行、1–20 列；按列计算 (x−中位数)/(1.4826×MAD)，MAD=中位数(|x−中位数|)；某列 MAD=0（超过一半数值相同）会报错；比 Z-score 抗离群值，但正态假定下才与标准差同尺度。',
    '1,10\n2,20\n3,30\n4,40\n100,50', {
      '计算': function (s) {
        var data = parseMatrix(s, '稳健标准化数据矩阵', 3, 200, 1, 20);
        var n = data.n, p = data.p, i, j;
        var meds = [], scales = [], out = [];
        for (i = 0; i < n; i++) out.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var med = median(col);
          var dev = col.map(function (v) { return Math.abs(v - med); });
          var mad = median(dev);
          if (!Number.isFinite(mad)) fail('第 ' + (j + 1) + ' 列中位数或离差溢出，请缩小数值量级');
          if (!(mad > 0)) fail('第 ' + (j + 1) + ' 列 MAD 为 0（多数值相同），无法稳健标准化');
          var scale = 1.4826 * mad;
          meds.push(med); scales.push(scale);
          for (i = 0; i < n; i++) out[i].push((col[i] - med) / scale);
        }
        return '稳健标准化矩阵（中位数 / 1.4826×MAD）：\n' + matrixText(out) + '\n列中位数：' + fmtList(meds) +
          '；列稳健尺度：' + fmtList(scales) + '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-row-l2', 'ml', '行 L2 归一化',
    '每行一个样本、英文逗号分隔；限 2–200 行、1–20 列；把每个样本向量除以其欧氏范数，使每行 L2 范数为 1；任一行为零向量会报错；适用于文本向量、嵌入向量等方向性数据，会丢失样本长度信息。',
    '3,4\n0,5\n1,2', {
      '计算': function (s) {
        var data = parseMatrix(s, '行 L2 归一化矩阵', 2, 200, 1, 20);
        var n = data.n, p = data.p, i, j, out = [], norms = [];
        for (i = 0; i < n; i++) {
          var ss = 0;
          for (j = 0; j < p; j++) ss += data.rows[i][j] * data.rows[i][j];
          var nrm = Math.sqrt(checkFinite(ss, '第 ' + (i + 1) + ' 行平方和溢出'));
          if (!(nrm > 0)) fail('第 ' + (i + 1) + ' 行为零向量，L2 范数为 0，无法归一化');
          norms.push(nrm);
          out.push(data.rows[i].map(function (v) { return v / nrm; }));
        }
        return '行 L2 归一化矩阵：\n' + matrixText(out) + '\n各行原 L2 范数：' + fmtList(norms) +
          '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-rank-uniform', 'ml', '列内秩均匀化（Rank→[0,1]）',
    '每行一个样本、英文逗号分隔；限 2–200 行、1–20 列；逐列把数值替换为平均秩（并列取平均秩），再映射为 (秩−0.5)/n；输出矩阵与并列组数；对单调变换不变，会消除具体数值间距信息。',
    '10,100\n20,200\n20,300\n30,400', {
      '计算': function (s) {
        var data = parseMatrix(s, '秩均匀化数据矩阵', 2, 200, 1, 20);
        var n = data.n, p = data.p, i, j;
        var out = [];
        for (i = 0; i < n; i++) { out.push([]); for (j = 0; j < p; j++) out[i].push(0); }
        var tieGroups = [];
        for (j = 0; j < p; j++) {
          var order = [];
          for (i = 0; i < n; i++) order.push(i);
          order.sort(function (a, b) { return data.rows[a][j] - data.rows[b][j] || a - b; });
          var ties = 0;
          var start = 0;
          while (start < n) {
            var end = start;
            while (end + 1 < n && data.rows[order[end + 1]][j] === data.rows[order[start]][j]) end++;
            if (end > start) ties++;
            var avgRank = (start + end) / 2 + 1;
            for (var k = start; k <= end; k++) out[order[k]][j] = (avgRank - 0.5) / n;
            start = end + 1;
          }
          tieGroups.push(ties);
        }
        return '列内秩均匀化矩阵（范围 (0,1)）：\n' + matrixText(out) + '\n各列含并列的秩组数：' + tieGroups.join('、') +
          '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-box-cox', 'ml', 'Box–Cox 变换（估计 λ）',
    '输入一列正数（英文逗号、空格或换行分隔）；限 3–100 个且必须有变化；在 λ∈[−5,5] 上最大化剖面对数似然估计 λ，再用 z=(y^λ−1)/λ（λ≈0 时 z=ln y）变换；仅适用于 y>0，不处理零或负值；极端大值可能导致幂运算溢出。',
    '1,2,4,8,16', {
      '计算': function (s) {
        var y = parseNumberList(s, 'Box–Cox 正数序列', 3, 100);
        var n = y.length, i, logs = [], sumLog = 0;
        for (i = 0; i < n; i++) {
          positiveParam(y[i], '第 ' + (i + 1) + ' 个 y');
          var lv = Math.log(y[i]);
          logs.push(lv);
          sumLog += lv;
        }
        checkFinite(sumLog, 'ln y 累加溢出');
        function profile(lambda) {
          var zs = [];
          for (var t = 0; t < n; t++) {
            var z;
            if (Math.abs(lambda) < 1e-8) z = logs[t];
            else z = Math.expm1(lambda * logs[t]) / lambda;
            if (!Number.isFinite(z)) return -Infinity;
            zs.push(z);
          }
          var m = 0;
          for (t = 0; t < n; t++) m += zs[t];
          m /= n;
          var sse = 0;
          for (t = 0; t < n; t++) { var d = zs[t] - m; sse += d * d; }
          if (!(sse > 0) || !Number.isFinite(sse)) return sse === 0 ? Infinity : -Infinity;
          return -n / 2 * Math.log(sse / n) + (lambda - 1) * sumLog;
        }
        if (!(profile(1) > -Infinity)) fail('Box–Cox 变换在 λ=1 处无法计算，请检查数据量级');
        var bestL = -5, bestV = -Infinity;
        for (var step = 0; step <= 40; step++) {
          var lam = -5 + step * 0.25;
          var val = profile(lam);
          if (val > bestV) { bestV = val; bestL = lam; }
        }
        var lo = Math.max(-5, bestL - 0.5), hi = Math.min(5, bestL + 0.5);
        var phi = (Math.sqrt(5) - 1) / 2;
        var c = hi - phi * (hi - lo), d = lo + phi * (hi - lo);
        var fc = profile(c), fd = profile(d);
        for (i = 0; i < 80; i++) {
          if (fc < fd) { lo = c; c = d; fc = fd; d = lo + phi * (hi - lo); fd = profile(d); }
          else { hi = d; d = c; fd = fc; c = hi - phi * (hi - lo); fc = profile(c); }
        }
        var lambda = (lo + hi) / 2;
        var ll = profile(lambda);
        if (!Number.isFinite(ll)) fail('Box–Cox 似然优化失败，请检查数据量级');
        var transformed = [];
        for (i = 0; i < n; i++) {
          var z;
          if (Math.abs(lambda) < 1e-7) z = logs[i];
          else z = Math.expm1(lambda * logs[i]) / lambda;
          if (!Number.isFinite(z)) fail('Box–Cox 变换结果溢出，请缩小 y 的量级');
          transformed.push(z);
        }
        return 'Box–Cox 估计 λ = ' + fmt(lambda) + '；剖面对数似然（省略常数）= ' + fmt(ll) +
          '；变换后序列 = ' + fmtList(transformed) + '；n = ' + n + '（仅支持 y>0）';
      }
    });

  add('cluster-equal-freq-bins', 'ml', '等频分箱（分位数边界）',
    '首行 bins=箱数（2–10）；其后输入一列数值（限 4–100 个且 bins≤n、不能全部相同）；用线性插值分位数得到边界，按“大于等于内边界”归入更高箱（并列值可能使实际频数不均）；输出边界、各箱计数与每个输入的箱号；全相同值会报错。',
    'bins=4\n1,2,3,4,5,6,7,100', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '等频分箱', ['bins']);
        var bins = intParam(kv.params.bins, '分箱箱数 bins', 2, 10);
        var values = parseNumberList(kv.rest, '待分箱数值', 4, 100);
        var n = values.length;
        if (bins > n) fail('分箱箱数 bins 不能大于样本数 ' + n);
        var sorted = values.slice().sort(function (a, b) { return a - b; });
        if (!(sorted[n - 1] > sorted[0])) fail('所有数值相同，无法按分位数分箱');
        var edges = [];
        for (var b = 0; b <= bins; b++) edges.push(quantileSorted(sorted, b / bins));
        var labels = [], counts = [];
        for (b = 0; b < bins; b++) counts.push(0);
        for (var i = 0; i < n; i++) {
          var id = 0;
          while (id < bins - 1 && values[i] >= edges[id + 1]) id++;
          labels.push(id + 1);
          counts[id]++;
        }
        return '等频分箱（bins = ' + bins + '）：边界 = ' + fmtList(edges) + '；各箱计数 = ' +
          counts.map(function (c, idx) { return '箱' + (idx + 1) + ':' + c; }).join('，') +
          '；输入对应的箱号 = ' + labels.join(',') + '；n = ' + n;
      }
    });

  add('cluster-onehot', 'ml', '独热编码（One-Hot）',
    '首行=要编码的列序号（从 1 开始）；第二行=表头（英文逗号分隔）；其后 2–100 行数据；总列数限 2–20 列；字段内不能含逗号或为空，按简单逗号切分；被编码列的不同类别限 20 个，输出列按类别字典序排列；其余列原样保留。',
    '2\nname,color,qty\nA,red,3\nB,blue,4\nC,red,5', {
      '计算': function (s) {
        var lines = linesOf(s, '独热编码数据');
        if (lines.length < 4) fail('独热编码至少需要：列序号行、表头行和 2 行数据');
        if (!/^[+]?\d+$/.test(lines[0])) fail('首行必须是正整数形式的列序号（从 1 开始）');
        var colIndex = Number(lines[0]);
        var header = lines[1].split(',').map(function (v) { return v.trim(); });
        var p = header.length;
        if (p < 2 || p > 20) fail('独热编码表头需要 2–20 列，当前 ' + p + ' 列');
        if (colIndex < 1 || colIndex > p) fail('列序号必须在 1 到 ' + p + ' 之间');
        for (var h = 0; h < p; h++) if (!header[h]) fail('表头第 ' + (h + 1) + ' 列为空');
        var dataLines = lines.slice(2), n = dataLines.length, rows = [], i, j;
        if (n > 100) fail('独热编码最多支持 100 行数据，当前 ' + n + ' 行');
        var categorySet = Object.create(null);
        for (i = 0; i < n; i++) {
          var cells = dataLines[i].split(',').map(function (v) { return v.trim(); });
          if (cells.length !== p) fail('数据第 ' + (i + 1) + ' 行有 ' + cells.length + ' 列，应为 ' + p + ' 列');
          for (j = 0; j < p; j++) if (!cells[j]) fail('数据第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为空');
          categorySet[cells[colIndex - 1]] = true;
          rows.push(cells);
        }
        var categories = Object.keys(categorySet).sort();
        if (categories.length > 20) fail('被编码列的不同类别超过 20 个，请先合并稀有类别');
        var outHeader = [];
        for (j = 0; j < p; j++) {
          if (j === colIndex - 1) { for (var c = 0; c < categories.length; c++) outHeader.push(header[j] + '=' + categories[c]); }
          else outHeader.push(header[j]);
        }
        var out = [outHeader.join(',')];
        for (i = 0; i < n; i++) {
          var line = [];
          for (j = 0; j < p; j++) {
            if (j === colIndex - 1) {
              for (var cc = 0; cc < categories.length; cc++) line.push(rows[i][j] === categories[cc] ? '1' : '0');
            } else line.push(rows[i][j]);
          }
          out.push(line.join(','));
        }
        return '独热编码结果（编码第 ' + colIndex + ' 列“' + header[colIndex - 1] + '”，类别数 ' + categories.length + '）：\n' +
          out.join('\n') + '\n类别 = ' + categories.join('、') + '；输出列数 = ' + outHeader.length + '；数据行数 = ' + n;
      }
    });

  add('cluster-mean-impute', 'ml', '均值填补缺失值',
    '每行一个样本、英文逗号分隔的数值矩阵；限 2–100 行、1–20 列；缺失单元格写为空（连续两个逗号）或 ?；按列用已观测值的算术均值填补；某列全部缺失或出现非数字会报错；会低估方差，不适用于缺失比例过高的列。',
    '1,,3\n2,4,\n?,6,9', {
      '计算': function (s) {
        var rows = parseFixedRowsMissing(s, '均值填补数据矩阵', 2, 100, 1, 20);
        var n = rows.length, p = rows[0].length, i, j;
        var means = [], missingTotal = 0;
        for (j = 0; j < p; j++) {
          var sumObs = 0, cnt = 0;
          for (i = 0; i < n; i++) if (rows[i][j] !== null) { sumObs += rows[i][j]; cnt++; }
          if (cnt === 0) fail('第 ' + (j + 1) + ' 列全部缺失，无法用均值填补');
          checkFinite(sumObs, '第 ' + (j + 1) + ' 列观测值求和溢出');
          means.push(sumObs / cnt);
          missingTotal += n - cnt;
        }
        var out = [];
        for (i = 0; i < n; i++) {
          out.push(rows[i].map(function (v, col) { return v === null ? means[col] : v; }));
        }
        return '均值填补后矩阵：\n' + matrixText(out) + '\n各列均值：' + fmtList(means) +
          '；填补单元格数 = ' + missingTotal + '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-zca-whiten', 'ml', 'ZCA 白化（零相位成分分析）',
    '每行一个样本、英文逗号分隔；限 4–80 行、2–8 列；按列中心化，用样本协方差 C=XcᵀXc/(n−1) 做特征分解，输出 Xw=Xc·V·Λ^(−1/2)·Vᵀ（与中心化数据同形状，保留全部列）；要求各列非零方差且 C 正定（无完全共线性，最小特征值须大于最大特征值的 1e-10 倍）；白化后样本协方差≈单位矩阵，但会放大弱噪声方向，小样本或近共线数据不稳定。',
    '1,2\n2,1\n3,4\n4,3\n5,6\n6,5', {
      '计算': function (s) {
        var data = parseMatrix(s, 'ZCA 白化数据矩阵', 4, 80, 2, 8);
        var n = data.n, p = data.p, i, j, a, b;
        var means = [], centered = [];
        for (i = 0; i < n; i++) centered.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var m = mean(col, 'ZCA 白化');
          means.push(m);
          for (i = 0; i < n; i++) {
            var d = col[i] - m;
            if (!Number.isFinite(d)) fail('ZCA 白化中心化时数值溢出，请缩小数值量级');
            centered[i].push(d);
          }
        }
        var cov = [];
        for (a = 0; a < p; a++) {
          cov.push([]);
          for (b = 0; b < p; b++) {
            var total = 0;
            for (i = 0; i < n; i++) total += centered[i][a] * centered[i][b];
            cov[a][b] = checkFinite(total / (n - 1), 'ZCA 白化协方差计算溢出');
          }
        }
        var eig = eigenDesc(cov);
        var lmax = eig.values[0], lmin = eig.values[p - 1];
        if (!(lmax > 0)) fail('所有列方差均为 0，无法进行 ZCA 白化');
        if (!(lmin > 0) || !(lmin > lmax * 1e-10)) {
          fail('协方差矩阵奇异或接近奇异（存在完全共线/常数列，或最小特征值相对最大特征值≤1e-10），ZCA 白化需要正定协方差');
        }
        var rootInv = [];
        for (j = 0; j < p; j++) rootInv.push(1 / Math.sqrt(eig.values[j]));
        var out = [];
        for (i = 0; i < n; i++) {
          var coeff = [];
          for (a = 0; a < p; a++) {
            var proj = 0;
            for (j = 0; j < p; j++) proj += centered[i][j] * eig.vectors[a][j];
            coeff.push(checkFinite(proj * rootInv[a], 'ZCA 白化投影溢出'));
          }
          var row = [];
          for (j = 0; j < p; j++) {
            var val = 0;
            for (a = 0; a < p; a++) val += coeff[a] * eig.vectors[a][j];
            row.push(checkFinite(val, 'ZCA 白化结果溢出'));
          }
          out.push(row);
        }
        return 'ZCA 白化矩阵（中心化后变换，保留全部 ' + p + ' 列）：\n' + matrixText(out) + '\n特征值 = ' +
          fmtList(eig.values) + '；列均值 = ' + fmtList(means) + '；n = ' + n + '，p = ' + p +
          '（白化后样本协方差≈单位矩阵，均值≈0）';
      }
    });

  add('cluster-winsorize', 'ml', '缩尾处理（Winsorize）',
    '首行 p=单侧百分位（0<p<50，如 10 表示上下各 10%）；其后每行一个样本、英文逗号分隔；限 4–200 行、1–20 列；逐列用线性插值分位数把低于 p% 分位数的值截到该分位数、高于 (100−p)% 分位数的值截到上界；输出缩尾后矩阵、上下界与截断个数；会改变极端值但不删除样本。',
    'p=20\n1,10\n2,20\n3,30\n4,40\n100,25\n5,15\n6,35', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '缩尾处理', ['p']);
        var pct = kv.params.p;
        if (!(pct > 0 && pct < 50)) fail('缩尾百分位 p 必须在 (0,50) 开区间内');
        var data = parseMatrix(kv.rest, '缩尾处理数据矩阵', 4, 200, 1, 20);
        var n = data.n, p = data.p, i, j, out = [], lows = [], highs = [], clipped = 0;
        for (i = 0; i < n; i++) out.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var sorted = col.slice().sort(function (a, b) { return a - b; });
          var lo = quantileSorted(sorted, pct / 100), hi = quantileSorted(sorted, 1 - pct / 100);
          lows.push(lo); highs.push(hi);
          for (i = 0; i < n; i++) {
            var v = col[i];
            if (v < lo) { v = lo; clipped++; } else if (v > hi) { v = hi; clipped++; }
            out[i].push(v);
          }
        }
        return '缩尾处理后矩阵（单侧 ' + fmt(pct) + '%）：\n' + matrixText(out) + '\n各列下界：' + fmtList(lows) +
          '；各列上界：' + fmtList(highs) + '；被截断的单元格数 = ' + clipped + '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-binarize', 'ml', '阈值二值化',
    '首行 threshold=阈值 t（有限数）；其后每行一个样本、英文逗号分隔；限 1–200 行、1–20 列；按 x>t 记为 1，否则（含 x=t）记为 0；输出 0/1 矩阵与 1 的个数；阈值由使用者给定，本工具不自动选阈值。',
    'threshold=2.5\n1,3\n2.5,4\n0,2.6', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '阈值二值化', ['threshold']);
        var tval = kv.params.threshold;
        var data = parseMatrix(kv.rest, '二值化数据矩阵', 1, 200, 1, 20);
        var out = [], ones = 0;
        for (var i = 0; i < data.n; i++) {
          var row = [];
          for (var j = 0; j < data.p; j++) {
            var b = data.rows[i][j] > tval ? 1 : 0;
            ones += b;
            row.push(b);
          }
          out.push(row);
        }
        return '阈值二值化矩阵（x>' + fmt(tval) + ' → 1，否则 0）：\n' + matrixText(out) + '\n1 的个数 = ' + ones +
          '；0 的个数 = ' + (data.n * data.p - ones) + '；n = ' + data.n + '，p = ' + data.p;
      }
    });

  add('cluster-poly-features', 'ml', '二次多项式特征展开',
    '每行一个样本、英文逗号分隔；限 1–100 行、1–4 列；输出保留原始列，并追加每列平方 xⱼ² 与两两乘积 xᵢ·xⱼ(i<j)，共 2p+p(p−1)/2 列（p=4 时为 14 列）；不包含偏置列；数值过大时乘法溢出会报错；特征数增长会提高过拟合风险。',
    '1,2\n3,4', {
      '计算': function (s) {
        var data = parseMatrix(s, '多项式特征数据矩阵', 1, 100, 1, 4);
        var p = data.p, names = [], i, j;
        for (j = 0; j < p; j++) names.push('x' + (j + 1));
        for (j = 0; j < p; j++) names.push('x' + (j + 1) + '^2');
        for (i = 0; i < p; i++) for (j = i + 1; j < p; j++) names.push('x' + (i + 1) + '*x' + (j + 1));
        var out = [];
        for (i = 0; i < data.n; i++) {
          var row = data.rows[i].slice();
          for (j = 0; j < p; j++) row.push(checkFinite(data.rows[i][j] * data.rows[i][j], '平方特征溢出'));
          for (var a = 0; a < p; a++) {
            for (var b = a + 1; b < p; b++) row.push(checkFinite(data.rows[i][a] * data.rows[i][b], '交互特征溢出'));
          }
          out.push(row);
        }
        return '二次多项式特征（' + names.length + ' 列）：\n' + names.join(',') + '\n' + matrixText(out) +
          '\n原始列数 = ' + p + '；展开后列数 = ' + names.length + '；样本数 = ' + data.n;
      }
    });

  /* ======================================================================
   * 三、降维（12 项）
   * ==================================================================== */

  add('cluster-pca', 'ml', '主成分分析 PCA（投影得分与载荷）',
    '首行 k=保留主成分数（1–p）；其后每行一个样本、英文逗号分隔；限 4–50 行、2–6 列，k≤列数；按列中心化后用样本协方差矩阵（ddof=1）做特征分解，载荷取绝对值最大分量为正；输出特征值、解释方差比、前 k 个载荷与得分；数据全为常量会报错；PCA 仅捕捉线性方差，对尺度敏感。',
    'k=2\n0,0\n0,1\n1,0\n1,1\n2,2\n2,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '主成分分析', ['k']);
        var k = intParam(kv.params.k, 'PCA 主成分数 k', 1, 6);
        var data = parseMatrix(kv.rest, 'PCA 数据矩阵', 4, 50, 2, 6);
        var n = data.n, p = data.p, i, j;
        if (k > p) fail('PCA 主成分数 k 不能大于列数 p（当前 p = ' + p + '）');
        var means = [], centered = [];
        for (i = 0; i < n; i++) centered.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var m = mean(col, 'PCA');
          means.push(m);
          for (i = 0; i < n; i++) centered[i].push(col[i] - m);
        }
        var cov = [];
        for (j = 0; j < p; j++) cov.push([]);
        for (var a = 0; a < p; a++) {
          for (var b = 0; b < p; b++) {
            var total = 0;
            for (i = 0; i < n; i++) total += centered[i][a] * centered[i][b];
            cov[a][b] = checkFinite(total / (n - 1), 'PCA 协方差计算溢出');
          }
        }
        var eig = eigenDesc(cov);
        var totalVar = 0, maxAbs = 0;
        for (j = 0; j < p; j++) { if (Math.abs(eig.values[j]) > maxAbs) maxAbs = Math.abs(eig.values[j]); }
        for (j = 0; j < p; j++) {
          if (eig.values[j] < 0 && eig.values[j] > -1e-10 * maxAbs) eig.values[j] = 0;
          if (eig.values[j] < 0) fail('PCA 协方差矩阵出现显著负特征值，数值不稳定');
          totalVar += eig.values[j];
        }
        if (!(totalVar > 0)) fail('所有变量的方差均为 0，无法进行主成分分析');
        var ratio = eig.values.map(function (v) { return v / totalVar; });
        var cum = 0;
        for (j = 0; j < k; j++) cum += ratio[j];
        var loadText = [], scoreText = [], scores = [];
        for (i = 0; i < n; i++) scores.push([]);
        for (var c = 0; c < k; c++) {
          loadText.push('PC' + (c + 1) + '=(' + fmtList(eig.vectors[c]) + ')');
          for (i = 0; i < n; i++) {
            var sc = 0;
            for (j = 0; j < p; j++) sc += centered[i][j] * eig.vectors[c][j];
            scores[i].push(sc);
          }
        }
        for (i = 0; i < n; i++) scoreText.push(scores[i].map(function (v) { return fmt(v); }).join(','));
        return 'PCA（中心化，样本协方差 ddof=1；列均值 = ' + fmtList(means) + '）：\n特征值 = ' + fmtList(eig.values) +
          '\n解释方差比 = ' + fmtList(ratio) + '；前 ' + k + ' 个累计解释方差比 = ' + fmt(cum) +
          '\n前 ' + k + ' 个载荷：' + loadText.join('；') + '\n得分（前 ' + k + ' 列，每行一个样本）：\n' +
          scoreText.join('\n') + '\nn = ' + n + '，p = ' + p + '，k = ' + k;
      }
    });

  add('cluster-kernel-pca', 'ml', '核主成分分析（RBF 核）',
    '首行 k=主成分数（1–4）,sigma=核带宽（>0）；其后每行二维点 x,y；限 4–50 个点且 k≤n；构造 RBF 核 Kᵢⱼ=exp(−||xᵢ−xⱼ||²/(2σ²)) 并在特征空间中心化，取前 k 个正特征值对应的坐标 vⱼ·√λⱼ；有效秩不足 k 会报错；输出不是原始坐标的线性投影，带宽对结果影响较大。',
    'k=2,sigma=1.5\n0,0\n0,1\n1,0\n1,1\n5,0\n5,1\n6,0\n6,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '核主成分分析', ['k', 'sigma']);
        var k = intParam(kv.params.k, '核 PCA 主成分数 k', 1, 4);
        var sigma = positiveParam(kv.params.sigma, '核 PCA sigma');
        var data = parsePoints(kv.rest, '核 PCA 二维点', 4, 50);
        var pts = data.points, n = data.n, i, j;
        if (k > n) fail('核 PCA 主成分数 k 不能大于样本数 ' + n);
        var K = [], rowMean = [];
        for (i = 0; i < n; i++) {
          K.push([]);
          var rs = 0;
          for (j = 0; j < n; j++) {
            var val = Math.exp(-dist2(pts[i], pts[j]) / (2 * sigma * sigma));
            checkFinite(val, '核矩阵元素溢出');
            K[i].push(val); rs += val;
          }
          rowMean.push(rs / n);
        }
        var grand = mean(rowMean, '核 PCA');
        var Kc = [];
        for (i = 0; i < n; i++) {
          Kc.push([]);
          for (j = 0; j < n; j++) Kc[i].push(K[i][j] - rowMean[i] - rowMean[j] + grand);
        }
        var eig = eigenDesc(Kc);
        if (!(eig.values[0] > 0)) fail('中心化核矩阵没有正特征值，无法计算核主成分');
        if (!(eig.values[k - 1] > eig.values[0] * 1e-10)) {
          fail('核矩阵有效秩不足 ' + k + '（第 ' + k + ' 个特征值过小），请增大 sigma 或减少 k');
        }
        var posSum = 0;
        for (i = 0; i < n; i++) if (eig.values[i] > 0) posSum += eig.values[i];
        var coords = [];
        for (i = 0; i < n; i++) coords.push([]);
        for (var c = 0; c < k; c++) {
          var root = Math.sqrt(eig.values[c]);
          for (i = 0; i < n; i++) coords[i].push(eig.vectors[c][i] * root);
        }
        var cum = 0;
        for (c = 0; c < k; c++) cum += eig.values[c] / posSum;
        return '核 PCA（RBF，sigma = ' + fmt(sigma) + '）：\n前 ' + k + ' 个特征值 = ' +
          fmtList(eig.values.slice(0, k)) + '；对应解释方差比 = ' +
          fmtList(eig.values.slice(0, k).map(function (v) { return v / posSum; })) + '；累计 = ' + fmt(cum) +
          '\n核主成分坐标（每行一个样本，共 ' + k + ' 列）：\n' +
          coords.map(function (row) { return row.map(function (v) { return fmt(v); }).join(','); }).join('\n') +
          '\nn = ' + n + '，k = ' + k;
      }
    });

  add('cluster-mds', 'ml', '经典多维标度 MDS（距离矩阵→二维）',
    '输入 n×n 的欧氏距离矩阵（每行英文逗号分隔，无表头）；限 3–20 个点；要求矩阵对称、对角线为 0、元素非负（容差 1e-9）；对 −0.5·J·D²·J 做特征分解，取前两个正特征值对应坐标 v·√λ（符号取最大分量为正）；有效维数不足 2 或距离矩阵非法会报错；只保留二维信息，可能丢失高维结构。',
    '0,1,2,2.2360679775\n1,0,2.2360679775,2\n2,2.2360679775,0,1\n2.2360679775,2,1,0', {
      '计算': function (s) {
        var data = parseMatrix(s, 'MDS 距离矩阵', 3, 20, 3, 20);
        if (data.n !== data.p) fail('MDS 距离矩阵必须为方阵，当前 ' + data.n + ' 行 ' + data.p + ' 列');
        var n = data.n, D = data.rows, i, j;
        for (i = 0; i < n; i++) {
          if (Math.abs(D[i][i]) > 1e-12) fail('MDS 距离矩阵第 ' + (i + 1) + ' 行对角线必须为 0');
          for (j = 0; j < n; j++) {
            if (D[i][j] < 0) fail('MDS 距离矩阵第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列不能为负数');
            if (Math.abs(D[i][j] - D[j][i]) > 1e-9 * (1 + Math.abs(D[i][j]) + Math.abs(D[j][i]))) {
              fail('MDS 距离矩阵不对称：第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列与对称位置不一致');
            }
          }
        }
        var m = mds2FromDistances(D, 'MDS');
        return '经典 MDS（二维）：前 4 个特征值 = ' + fmtList(m.values) + '；前两维解释比例 = ' + fmt(m.top2Ratio) +
          '；坐标（每行一个点）：\n' + m.coords.map(function (pt, idx) { return (idx + 1) + ': ' + fmt(pt[0]) + ',' + fmt(pt[1]); }).join('\n') +
          '\nn = ' + n + '（坐标仅在旋转/反射意义下唯一）';
      }
    });

  add('cluster-ica-kurtosis', 'ml', '峰度最大化 ICA（二维）',
    '每行一个二维观测 x1,x2（英文逗号分隔）；限 10–200 行；先中心化并用协方差白化，再在 [0,π) 上搜索使投影超额峰度绝对值最大的方向，输出旋转角、两路独立成分的超额峰度与中心化混合矩阵 A=U·A（满足 X−均值≈U·A）；要求协方差正定；若数据接近高斯分布（最大|超额峰度|过小）会报错；成分符号与顺序不可辨识。',
    '1.5,1\n2,1.5\n1.5,2.5\n0.5,2\n0,3\n0.5,4\n1,4.5\n1.5,5\n2,3.5\n1.5,3.5\n0.5,3\n1,3.5\n2.5,5\n0.5,4.5\n1,4.5\n1,4', {
      '计算': function (s) {
        var data = parseMatrix(s, 'ICA 二维数据', 10, 200, 2, 2);
        var n = data.n, i, j;
        var x1 = data.rows.map(function (r) { return r[0]; }), x2 = data.rows.map(function (r) { return r[1]; });
        var m1 = mean(x1, 'ICA'), m2 = mean(x2, 'ICA');
        var s11 = 0, s12 = 0, s22 = 0;
        for (i = 0; i < n; i++) {
          var a = data.rows[i][0] - m1, b = data.rows[i][1] - m2;
          s11 += a * a; s12 += a * b; s22 += b * b;
        }
        s11 /= n; s12 /= n; s22 /= n;
        var det = s11 * s22 - s12 * s12;
        if (!(s11 > 0) || !(s22 > 0) || !(det > 1e-12 * s11 * s22)) {
          fail('二维协方差矩阵奇异或方差为 0，无法白化（两列不能完全共线或为常数）');
        }
        var cov = [[s11, s12], [s12, s22]];
        var eig = eigenDesc(cov);
        if (!(eig.values[1] > 0) || !(eig.values[1] > eig.values[0] * 1e-12)) fail('协方差矩阵第二特征值过小，无法稳定白化');
        var lam1 = eig.values[0], lam2 = eig.values[1];
        var V = [[eig.vectors[0][0], eig.vectors[1][0]], [eig.vectors[0][1], eig.vectors[1][1]]];
        var wDiag = [1 / Math.sqrt(lam1), 1 / Math.sqrt(lam2)];
        var W = [[0, 0], [0, 0]], Winv = [[0, 0], [0, 0]];
        for (i = 0; i < 2; i++) {
          for (j = 0; j < 2; j++) {
            W[i][j] = V[i][0] * wDiag[0] * V[j][0] + V[i][1] * wDiag[1] * V[j][1];
            Winv[i][j] = V[i][0] * Math.sqrt(lam1) * V[j][0] + V[i][1] * Math.sqrt(lam2) * V[j][1];
          }
        }
        var Z = [];
        for (i = 0; i < n; i++) {
          var c1 = data.rows[i][0] - m1, c2 = data.rows[i][1] - m2;
          Z.push([c1 * W[0][0] + c2 * W[1][0], c1 * W[0][1] + c2 * W[1][1]]);
        }
        function kurtAt(theta) {
          var cs = Math.cos(theta), sn = Math.sin(theta);
          var mu = 0, vals = [];
          for (var t = 0; t < n; t++) { var v = Z[t][0] * cs + Z[t][1] * sn; vals.push(v); mu += v; }
          mu /= n;
          var m2 = 0, m4 = 0;
          for (t = 0; t < n; t++) { var d = vals[t] - mu; var d2 = d * d; m2 += d2; m4 += d2 * d2; }
          m2 /= n; m4 /= n;
          if (!(m2 > 0)) return -Infinity;
          return m4 / (m2 * m2) - 3;
        }
        var gridN = 720, bestTheta = 0, bestAbs = -1;
        for (i = 0; i < gridN; i++) {
          var th = i * Math.PI / gridN;
          var kv = Math.abs(kurtAt(th));
          if (kv > bestAbs) { bestAbs = kv; bestTheta = th; }
        }
        var step = Math.PI / gridN;
        var lo = bestTheta - step, hi = bestTheta + step;
        var phi = (Math.sqrt(5) - 1) / 2;
        var c = hi - phi * (hi - lo), d = lo + phi * (hi - lo);
        var fc = Math.abs(kurtAt(c)), fd = Math.abs(kurtAt(d));
        for (i = 0; i < 80; i++) {
          if (fc < fd) { lo = c; c = d; fc = fd; d = lo + phi * (hi - lo); fd = Math.abs(kurtAt(d)); }
          else { hi = d; d = c; fd = fc; c = hi - phi * (hi - lo); fc = Math.abs(kurtAt(c)); }
        }
        var theta = (lo + hi) / 2;
        var cosT = Math.cos(theta), sinT = Math.sin(theta);
        var k1 = kurtAt(theta);
        var k2 = kurtAt(theta + Math.PI / 2);
        if (!(Math.abs(k1) > 1e-8) || !Number.isFinite(k1) || !Number.isFinite(k2)) {
          fail('投影超额峰度接近 0，数据可能接近高斯分布，峰度法 ICA 方向不稳定');
        }
        var deg = theta * 180 / Math.PI;
        var R = [[cosT, -sinT], [sinT, cosT]];
        var A = [[0, 0], [0, 0]];
        for (i = 0; i < 2; i++) {
          for (j = 0; j < 2; j++) A[i][j] = R[0][i] * Winv[0][j] + R[1][i] * Winv[1][j];
        }
        return '二维峰度 ICA：旋转角 = ' + fmt(deg) + '°；成分 1 超额峰度 = ' + fmt(k1) + '；成分 2 超额峰度 = ' + fmt(k2) +
          '；中心化混合矩阵 A = [[' + fmt(A[0][0]) + ', ' + fmt(A[0][1]) + '], [' + fmt(A[1][0]) + ', ' + fmt(A[1][1]) +
          ']]（即 X−均值 ≈ U·A，U 为独立成分）；观测均值 = (' + fmt(m1) + ', ' + fmt(m2) + ')；n = ' + n;
      }
    });

  add('cluster-lda-fisher', 'ml', 'Fisher 线性判别 LDA（二分类）',
    '每行 x,y,label；限 4–200 个点且必须恰好有 2 个不同标签、每类至少 2 个点；计算类内散度矩阵 Sw 与均值差，w=Sw⁻¹(μ₁−μ₂) 并单位化（标签按字典序，标签 1 投影更大），阈值取两类投影均值中点；要求 Sw 可逆且两类均值不同；仅给线性方向，不适用于类内共线或强非线性边界。',
    '0,0,A\n0,1,A\n1,0,A\n1,1,A\n4,4,B\n4,5,B\n5,4,B\n5,5,B', {
      '计算': function (s) {
        var data = parseLabeledPoints(s, 'LDA 数据', 4, 200);
        var groups = groupLabels(data.labels);
        if (groups.uniques.length !== 2) fail('Fisher LDA 要求恰好 2 个类别，当前有 ' + groups.uniques.length + ' 个');
        var ids = groups.ids, n = data.n, pts = data.points, i, c;
        var counts = [0, 0], sums = [[0, 0], [0, 0]];
        for (i = 0; i < n; i++) {
          c = ids[i];
          counts[c]++; sums[c][0] += pts[i][0]; sums[c][1] += pts[i][1];
        }
        if (counts[0] < 2 || counts[1] < 2) fail('Fisher LDA 要求每个类别至少 2 个点');
        var mus = [[sums[0][0] / counts[0], sums[0][1] / counts[0]], [sums[1][0] / counts[1], sums[1][1] / counts[1]]];
        var s00 = 0, s01 = 0, s11 = 0;
        for (i = 0; i < n; i++) {
          var cid = ids[i];
          var dx = pts[i][0] - mus[cid][0], dy = pts[i][1] - mus[cid][1];
          s00 += dx * dx; s01 += dx * dy; s11 += dy * dy;
        }
        var det = s00 * s11 - s01 * s01;
        if (!(det > 1e-12 * s00 * s11)) fail('类内散度矩阵奇异或接近奇异（类内共线/方差为 0），无法求 Fisher 方向');
        var d0 = mus[0][0] - mus[1][0], d1 = mus[0][1] - mus[1][1];
        var w0 = (s11 * d0 - s01 * d1) / det, w1 = (-s01 * d0 + s00 * d1) / det;
        var norm = Math.sqrt(w0 * w0 + w1 * w1);
        if (!(norm > 0)) fail('两类均值重合，Fisher 方向无定义');
        w0 /= norm; w1 /= norm;
        var threshold = 0.5 * (w0 * (mus[0][0] + mus[1][0]) + w1 * (mus[0][1] + mus[1][1]));
        var correct = 0;
        for (i = 0; i < n; i++) {
          var z = w0 * pts[i][0] + w1 * pts[i][1];
          var pred = z >= threshold ? 0 : 1;
          if (pred === ids[i]) correct++;
        }
        return 'Fisher LDA：w = (' + fmt(w0) + ', ' + fmt(w1) + ')；判别阈值 = ' + fmt(threshold) +
          '（投影大于等于阈值判为 ' + groups.uniques[0] + '，否则 ' + groups.uniques[1] + '）；两类均值 = ' +
          groups.uniques[0] + '(' + fmt(mus[0][0]) + ',' + fmt(mus[0][1]) + ')、' + groups.uniques[1] + '(' + fmt(mus[1][0]) + ',' + fmt(mus[1][1]) +
          ')；训练准确率 = ' + fmt(correct / n) + '；n = ' + n;
      }
    });

  add('cluster-isomap', 'ml', 'Isomap 测地降维（二维）',
    '首行 k=近邻数（≥1）；其后每行二维点 x,y；限 4–40 个点，k 须小于 n；以欧氏 k 近邻构造无向加权图，Floyd–Warshall 求测地距离，再用经典 MDS 嵌入二维；近邻图不连通或测地距离矩阵有效维数不足 2 会报错；k 过小易断开，过大则退化为全局线性 MDS。',
    'k=2\n0,0\n1,0\n2,0\n0,1\n1,1\n2,1\n0,2\n1,2\n2,2', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'Isomap', ['k']);
        var k = intParam(kv.params.k, 'Isomap 近邻数 k', 1, 39);
        var data = parsePoints(kv.rest, 'Isomap 二维点', 4, 40);
        var pts = data.points, n = data.n, i, j, t;
        if (k >= n) fail('Isomap 近邻数 k 必须小于样本数 n（当前 k = ' + k + '，n = ' + n + '）');
        var INF = Infinity;
        var D = [], G = [];
        for (i = 0; i < n; i++) {
          D.push([]); G.push([]);
          for (j = 0; j < n; j++) { D[i].push(0); G[i].push(i === j ? 0 : INF); }
        }
        for (i = 0; i < n; i++) {
          for (j = i + 1; j < n; j++) { var d = dist(pts[i], pts[j]); D[i][j] = D[j][i] = d; }
        }
        for (i = 0; i < n; i++) {
          var order = [];
          for (j = 0; j < n; j++) if (j !== i) order.push(j);
          order.sort(function (a, b) { return D[i][a] - D[i][b] || a - b; });
          for (t = 0; t < k; t++) {
            var nb = order[t];
            var w = D[i][nb];
            if (w < G[i][nb]) G[i][nb] = w;
            if (w < G[nb][i]) G[nb][i] = w;
          }
        }
        for (t = 0; t < n; t++) {
          for (i = 0; i < n; i++) {
            if (!Number.isFinite(G[i][t])) continue;
            for (j = 0; j < n; j++) {
              var cand = G[i][t] + G[t][j];
              if (cand < G[i][j]) G[i][j] = cand;
            }
          }
        }
        var diameter = 0;
        for (i = 0; i < n; i++) {
          for (j = 0; j < n; j++) {
            if (!Number.isFinite(G[i][j])) fail('k 近邻图不连通，无法计算测地距离；请增大 k');
            if (G[i][j] > diameter) diameter = G[i][j];
          }
        }
        var m = mds2FromDistances(G, 'Isomap');
        return 'Isomap（k = ' + k + '，二维）：测地直径 = ' + fmt(diameter) + '；前两维解释比例 = ' + fmt(m.top2Ratio) +
          '；坐标（每行一个点）：\n' + m.coords.map(function (pt, idx) { return (idx + 1) + ': ' + fmt(pt[0]) + ',' + fmt(pt[1]); }).join('\n') +
          '\nn = ' + n;
      }
    });

  add('cluster-svd-lowrank', 'ml', '截断 SVD 低秩近似',
    '首行 k=保留秩（1–min(n,p)）；其后每行一个样本、英文逗号分隔；限 2–30 行、2–6 列；对 AᵀA 做特征分解得到右奇异向量 V 与奇异值 σ，构造 Aₖ=A·Vₖ·Vₖᵀ；输出前 k 个奇异值、能量保留比例、相对 Frobenius 误差与近似矩阵；矩阵全为 0 或有效秩不足会给出 0 特征值/误差，不中心化（区别于 PCA）；大矩阵不适用。',
    'k=1\n3,0\n0,2\n0,0', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '截断 SVD', ['k']);
        var k = intParam(kv.params.k, '截断 SVD 秩 k', 1, 6);
        var data = parseMatrix(kv.rest, 'SVD 数据矩阵', 2, 30, 2, 6);
        var n = data.n, p = data.p, i, j, a, b;
        var maxK = Math.min(n, p);
        if (k > maxK) fail('截断 SVD 秩 k 不能大于 min(n,p) = ' + maxK);
        var AtA = [];
        for (a = 0; a < p; a++) {
          AtA.push([]);
          for (b = 0; b < p; b++) {
            var total = 0;
            for (i = 0; i < n; i++) total += data.rows[i][a] * data.rows[i][b];
            AtA[a][b] = checkFinite(total, 'SVD 的 AᵀA 计算溢出');
          }
        }
        var eig = eigenDesc(AtA);
        var maxAbs = 0;
        for (j = 0; j < p; j++) if (Math.abs(eig.values[j]) > maxAbs) maxAbs = Math.abs(eig.values[j]);
        var totalEnergy = 0;
        for (j = 0; j < p; j++) {
          if (eig.values[j] < 0 && eig.values[j] > -1e-10 * maxAbs) eig.values[j] = 0;
          if (eig.values[j] < 0) fail('AᵀA 出现显著负特征值，数值不稳定');
          totalEnergy += eig.values[j];
        }
        if (!(totalEnergy > 0)) fail('输入矩阵全为 0，无法进行低秩近似');
        var keptEnergy = 0;
        for (j = 0; j < k; j++) keptEnergy += eig.values[j];
        var norms = [], recon = [], residual = 0, normA = 0;
        for (i = 0; i < n; i++) { recon.push([]); for (j = 0; j < p; j++) recon[i].push(0); }
        for (var c = 0; c < k; c++) {
          var v = eig.vectors[c];
          var coeff = [];
          for (i = 0; i < n; i++) {
            var dot = 0;
            for (j = 0; j < p; j++) dot += data.rows[i][j] * v[j];
            coeff.push(dot);
            for (j = 0; j < p; j++) recon[i][j] += dot * v[j];
          }
        }
        for (i = 0; i < n; i++) {
          for (j = 0; j < p; j++) {
            var orig = data.rows[i][j];
            normA += orig * orig;
            var diff = orig - recon[i][j];
            residual += diff * diff;
          }
        }
        checkFinite(normA, '矩阵范数计算溢出'); checkFinite(residual, '重构误差计算溢出');
        for (j = 0; j < k; j++) norms.push(Math.sqrt(eig.values[j]));
        return '截断 SVD（k = ' + k + '）：前 ' + k + ' 个奇异值 = ' + fmtList(norms) +
          '；能量保留比例 = ' + fmt(keptEnergy / totalEnergy) + '；相对 Frobenius 误差 = ' + fmt(Math.sqrt(residual / normA)) +
          '；近似矩阵：\n' + matrixText(recon) + '\nn = ' + n + '，p = ' + p;
      }
    });

  add('cluster-nmf', 'ml', '非负矩阵分解 NMF',
    '首行 k=秩（1–min(5,n,p)）；其后每行英文逗号分隔；限 2–30 行、2–6 列；矩阵不得含负数且不能全为 0；用固定种子 LCG 初始化 W、H 为 (0.2,1.2) 内伪随机数，执行 300 轮乘法更新（分母加 1e-12）；输出 W、H、相对 Frobenius 重构误差；只保证局部最优，结果依赖初始化，不保证稀疏或唯一。',
    'k=2\n1.1,2.2,1.1\n2.2,4.4,2.2\n1,2,3.25\n2,4,6.5', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'NMF', ['k']);
        var k = intParam(kv.params.k, 'NMF 秩 k', 1, 5);
        var data = parseMatrix(kv.rest, 'NMF 数据矩阵', 2, 30, 2, 6);
        var n = data.n, p = data.p, i, j, t, c;
        if (k > Math.min(n, p)) fail('NMF 秩 k 不能大于 min(n,p) = ' + Math.min(n, p));
        var positive = false, normA = 0;
        for (i = 0; i < n; i++) {
          for (j = 0; j < p; j++) {
            if (data.rows[i][j] < 0) fail('NMF 要求矩阵非负：第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为负数');
            if (data.rows[i][j] > 0) positive = true;
            normA += data.rows[i][j] * data.rows[i][j];
          }
        }
        if (!positive || !(normA > 0)) fail('输入矩阵全为 0，无法进行非负矩阵分解');
        var rng = makeRng(20240517);
        var W = [], H = [], eps = 1e-12;
        for (i = 0; i < n; i++) { W.push([]); for (c = 0; c < k; c++) W[i].push(0.2 + rng()); }
        for (c = 0; c < k; c++) { H.push([]); for (j = 0; j < p; j++) H[c].push(0.2 + rng()); }
        var WtW = [], WtA = [], AHt = [], HHt = [];
        for (t = 0; t < 300; t++) {
          // 更新 H：H ← H .* (WᵀA) ./ (WᵀWH + eps)
          var numH = [], denH = [];
          for (c = 0; c < k; c++) { numH.push([]); denH.push([]); for (j = 0; j < p; j++) { numH[c].push(0); denH[c].push(0); } }
          for (c = 0; c < k; c++) {
            for (j = 0; j < p; j++) {
              var nh = 0;
              for (i = 0; i < n; i++) nh += W[i][c] * data.rows[i][j];
              var dh = 0;
              for (var cc = 0; cc < k; cc++) {
                var wtw = 0;
                for (i = 0; i < n; i++) wtw += W[i][c] * W[i][cc];
                dh += wtw * H[cc][j];
              }
              numH[c][j] = nh; denH[c][j] = dh + eps;
            }
          }
          for (c = 0; c < k; c++) for (j = 0; j < p; j++) H[c][j] = checkFinite(H[c][j] * numH[c][j] / denH[c][j], 'NMF 更新 H 溢出');
          // 更新 W：W ← W .* (A Hᵀ) ./ (W H Hᵀ + eps)
          var numW = [], denW = [];
          for (i = 0; i < n; i++) { numW.push([]); denW.push([]); for (c = 0; c < k; c++) { numW[i].push(0); denW[i].push(0); } }
          for (i = 0; i < n; i++) {
            for (c = 0; c < k; c++) {
              var nw = 0;
              for (j = 0; j < p; j++) nw += data.rows[i][j] * H[c][j];
              var dw = 0;
              for (var cc2 = 0; cc2 < k; cc2++) {
                var hht = 0;
                for (j = 0; j < p; j++) hht += H[c][j] * H[cc2][j];
                dw += W[i][cc2] * hht;
              }
              numW[i][c] = nw; denW[i][c] = dw + eps;
            }
          }
          for (i = 0; i < n; i++) for (c = 0; c < k; c++) W[i][c] = checkFinite(W[i][c] * numW[i][c] / denW[i][c], 'NMF 更新 W 溢出');
        }
        var res2 = 0;
        for (i = 0; i < n; i++) {
          for (j = 0; j < p; j++) {
            var rec = 0;
            for (c = 0; c < k; c++) rec += W[i][c] * H[c][j];
            var d = data.rows[i][j] - rec;
            res2 += d * d;
          }
        }
        checkFinite(res2, 'NMF 重构误差溢出');
        return 'NMF（k = ' + k + '，固定初始化，300 轮乘法更新）：相对重构误差 = ' + fmt(Math.sqrt(res2 / normA)) +
          '\nW（' + n + '×' + k + '）：\n' + matrixText(W) + '\nH（' + k + '×' + p + '）：\n' + matrixText(H) +
          '\n原始矩阵 Frobenius 范数 = ' + fmt(Math.sqrt(normA));
      }
    });

  add('cluster-pls1', 'ml', '单成分偏最小二乘 PLS1（NIPALS）',
    '每行首列为 y、其余列为 x1…xp（英文逗号分隔，无表头）；限 p=1–8、n=4–100 且 n≥p+2；中心化后提取 1 个 PLS 成分（w∝Xᵀy，t=Xw，q=yᵀt/tᵀt，b=w·q）；要求 y 有变化且 X 与 y 的中心化交叉积不为 0；只提取一个成分，不适用于需要多成分的复杂关系；输出权重 w、载荷 p、q、系数、截距与 R²。',
    '6,1,1\n5,2,0\n7,0,2\n10,3,1\n12,1,3\n4,0,1', {
      '计算': function (s) {
        var data = parseMatrix(s, 'PLS1 数据矩阵', 4, 100, 2, 9);
        var n = data.n, p = data.p - 1, i, j;
        if (n < p + 2) fail('PLS1 至少需要 p+2=' + (p + 2) + ' 行，当前 ' + n + ' 行');
        var y = data.rows.map(function (r) { return r[0]; });
        var X = data.rows.map(function (r) { return r.slice(1); });
        var my = mean(y, 'PLS1'), mx = [];
        for (j = 0; j < p; j++) mx.push(mean(X.map(function (r) { return r[j]; }), 'PLS1'));
        var yc = y.map(function (v) { return v - my; });
        var sst = 0;
        for (i = 0; i < n; i++) sst += yc[i] * yc[i];
        if (!(sst > 0)) fail('y 没有变化，PLS1 的 R² 无定义');
        var Xc = [];
        for (i = 0; i < n; i++) { Xc.push([]); for (j = 0; j < p; j++) Xc[i].push(X[i][j] - mx[j]); }
        var w = [], wnorm = 0;
        for (j = 0; j < p; j++) {
          var cov = 0;
          for (i = 0; i < n; i++) cov += Xc[i][j] * yc[i];
          checkFinite(cov, 'PLS1 交叉积溢出');
          w.push(cov); wnorm += cov * cov;
        }
        wnorm = Math.sqrt(wnorm);
        if (!(wnorm > 1e-15 * Math.sqrt(sst * Math.max(1, (function () { var s = 0; for (i = 0; i < n; i++) for (j = 0; j < p; j++) s += Xc[i][j] * Xc[i][j]; return s; })())))) {
          fail('X 与 y 的中心化交叉积为 0（或过小），无法提取 PLS 成分');
        }
        for (j = 0; j < p; j++) w[j] /= wnorm;
        var t = [];
        for (i = 0; i < n; i++) { var ti = 0; for (j = 0; j < p; j++) ti += Xc[i][j] * w[j]; t.push(ti); }
        var tt = 0; for (i = 0; i < n; i++) tt += t[i] * t[i];
        if (!(tt > 0)) fail('PLS 得分向量全为 0，无法继续');
        var pLoad = [], q = 0;
        for (j = 0; j < p; j++) {
          var pl = 0;
          for (i = 0; i < n; i++) pl += Xc[i][j] * t[i];
          pLoad.push(pl / tt);
        }
        for (i = 0; i < n; i++) q += yc[i] * t[i];
        q /= tt;
        var coef = w.map(function (v) { return v * q; });
        var intercept = my;
        for (j = 0; j < p; j++) intercept -= coef[j] * mx[j];
        var sse = 0;
        for (i = 0; i < n; i++) {
          var pred = intercept;
          for (j = 0; j < p; j++) pred += coef[j] * X[i][j];
          var e = y[i] - pred;
          if (!Number.isFinite(e)) fail('PLS1 预测值溢出');
          sse += e * e;
        }
        checkFinite(sse, 'PLS1 残差平方和溢出');
        var r2 = 1 - sse / sst;
        if (r2 > 1 && r2 - 1 < 1e-10) r2 = 1;
        if (r2 < 0 && r2 > -1e-10) r2 = 0;
        return 'PLS1（1 个成分）：权重 w = (' + fmtList(w) + ')；载荷 p = (' + fmtList(pLoad) + ')；q = ' + fmt(q) +
          '；回归系数 = 截距 ' + fmt(intercept) + '，' + coef.map(function (v, idx) { return 'x' + (idx + 1) + ' = ' + fmt(v); }).join('，') +
          '；R² = ' + fmt(r2) + '；n = ' + n + '，p = ' + p + '（y 为首列）';
      }
    });

  add('cluster-random-projection', 'ml', '随机投影降维（JL 到二维）',
    '首行 seed=随机种子（1–2147483646 的整数）；其后每行英文逗号分隔；限 4–200 行、2–20 列；用种子驱动的 LCG 生成 p×2 的 ±1/√2 Rademacher 矩阵 R，把每行投影为 x·R 的二维坐标；输出坐标及两两欧氏距离的平均/最大相对畸变；到二维的失真可能很大，不同 seed 结果不同，不保证保持所有距离。',
    'seed=7\n1,2,3\n2,0,1\n0,1,2\n5,5,0\n1,1,1', {
      '计算': function (s) {
        var kv = parseKVHeader(s, '随机投影', ['seed']);
        var seed = intParam(kv.params.seed, '随机投影种子 seed', 1, 2147483646);
        var data = parseMatrix(kv.rest, '随机投影数据矩阵', 4, 200, 2, 20);
        var n = data.n, p = data.p, i, j;
        var rng = makeRng(seed);
        var R = [], scale = 1 / Math.SQRT2;
        for (j = 0; j < p; j++) {
          R.push([rng() < 0.5 ? -scale : scale, rng() < 0.5 ? -scale : scale]);
        }
        var proj = [];
        for (i = 0; i < n; i++) {
          var y0 = 0, y1 = 0;
          for (j = 0; j < p; j++) { y0 += data.rows[i][j] * R[j][0]; y1 += data.rows[i][j] * R[j][1]; }
          proj.push([checkFinite(y0, '投影坐标溢出'), checkFinite(y1, '投影坐标溢出')]);
        }
        var sum = 0, maxRel = 0, pairs = 0;
        for (i = 0; i < n; i++) {
          for (j = i + 1; j < n; j++) {
            var do0 = dist(data.rows[i], data.rows[j]);
            if (!(do0 > 0)) continue;
            var dp = dist(proj[i], proj[j]);
            var rel = Math.abs(dp - do0) / do0;
            sum += rel; pairs++;
            if (rel > maxRel) maxRel = rel;
          }
        }
        var meanRel = pairs > 0 ? sum / pairs : 0;
        return '随机投影到二维（seed = ' + seed + '；投影矩阵每元素为 ±1/√2）：\n' +
          proj.map(function (pt, idx) { return (idx + 1) + ': ' + fmt(pt[0]) + ',' + fmt(pt[1]); }).join('\n') +
          '\n距离平均相对畸变 = ' + fmt(meanRel * 100) + ' %；最大相对畸变 = ' + fmt(maxRel * 100) +
          ' %；可比较点对数 = ' + pairs + '；n = ' + n + '，p = ' + p;
      }
    });

  add('cluster-lle', 'ml', '局部线性嵌入 LLE（二维）',
    '首行 k=近邻数（2–8）；其后每行二维点 x,y；限 5–30 个点且 k≤n−2；对每个点用其 k 个欧氏近邻求带和为一约束的重构权重（局部协方差加 1e-3×迹 正则），再取 (I−W)ᵀ(I−W) 的第 2、3 小特征向量作为二维坐标（排除常数向量）；要求近邻图连通且权重矩阵不退化；k 过小会断开，过大则丢失局部结构；坐标仅在缩放/旋转意义下有意义。',
    'k=4\n0,0\n0,1\n0,2\n1,0\n1,1\n1,2\n2,0\n2,1\n2,2', {
      '计算': function (s) {
        var kv = parseKVHeader(s, 'LLE', ['k']);
        var k = intParam(kv.params.k, 'LLE 近邻数 k', 2, 8);
        var data = parsePoints(kv.rest, 'LLE 二维点', 5, 30);
        var pts = data.points, n = data.n, i, j, a, b, c;
        if (k > n - 2) fail('LLE 要求近邻数 k ≤ n−2（当前 k = ' + k + '，n = ' + n + '）');
        var W = [];
        for (i = 0; i < n; i++) { W.push([]); for (j = 0; j < n; j++) W[i].push(0); }
        for (i = 0; i < n; i++) {
          var order = [];
          for (j = 0; j < n; j++) if (j !== i) order.push(j);
          order.sort(function (u, v) { return dist2(pts[i], pts[u]) - dist2(pts[i], pts[v]) || u - v; });
          var nbr = order.slice(0, k);
          var C = [], ones = [];
          for (a = 0; a < k; a++) {
            C.push([]);
            for (b = 0; b < k; b++) {
              var dxa = pts[i][0] - pts[nbr[a]][0], dya = pts[i][1] - pts[nbr[a]][1];
              var dxb = pts[i][0] - pts[nbr[b]][0], dyb = pts[i][1] - pts[nbr[b]][1];
              C[a].push(dxa * dxb + dya * dyb);
            }
            ones.push(1);
          }
          var trace = 0;
          for (a = 0; a < k; a++) trace += C[a][a];
          if (!(trace > 0)) fail('第 ' + (i + 1) + ' 个点的局部协方差迹为 0（近邻与自身重合），LLE 无法求解权重');
          var reg = 1e-3 * trace;
          for (a = 0; a < k; a++) C[a][a] += reg;
          var weights = solveLinear(C, ones, 'LLE 第 ' + (i + 1) + ' 个点的局部重构');
          var sw = 0;
          for (a = 0; a < k; a++) sw += weights[a];
          if (!(Math.abs(sw) > 1e-12)) fail('第 ' + (i + 1) + ' 个点的局部权重和接近 0，无法归一化');
          for (a = 0; a < k; a++) W[i][nbr[a]] = weights[a] / sw;
        }
        var M = [], I = [];
        for (i = 0; i < n; i++) {
          M.push([]); I.push([]);
          for (j = 0; j < n; j++) { M[i].push(0); I[i].push(i === j ? 1 : 0); }
        }
        for (i = 0; i < n; i++) {
          for (j = 0; j < n; j++) {
            var val = I[i][j] - W[i][j] - W[j][i];
            for (c = 0; c < n; c++) val += W[c][i] * W[c][j];
            M[i][j] = checkFinite(val, 'LLE 矩阵计算溢出');
          }
        }
        var e = jacobiEigen(M);
        var ord = [];
        for (i = 0; i < n; i++) ord.push(i);
        ord.sort(function (x, y) { return e.values[x] - e.values[y] || x - y; });
        var maxAbsVal = 0;
        for (i = 0; i < n; i++) if (Math.abs(e.values[i]) > maxAbsVal) maxAbsVal = Math.abs(e.values[i]);
        var tol = 1e-8 * Math.max(1, maxAbsVal);
        var lam1 = e.values[ord[1]], lam2 = e.values[ord[2]];
        if (!(lam1 > tol) || !(lam2 > tol)) fail('近邻图不连通或权重矩阵退化（第 2/3 小特征值过小），无法得到二维 LLE 嵌入；请增大 k 或检查重复点');
        function getVec(idx) {
          var v = [];
          for (i = 0; i < n; i++) v.push(e.vectors[i][idx]);
          var mx = 0, sg = 1;
          for (i = 0; i < n; i++) if (Math.abs(v[i]) > mx) { mx = Math.abs(v[i]); sg = v[i] < 0 ? -1 : 1; }
          if (sg < 0) for (i = 0; i < n; i++) v[i] = -v[i];
          return v;
        }
        var v1 = getVec(ord[1]), v2 = getVec(ord[2]);
        var coords = [];
        for (i = 0; i < n; i++) coords.push([v1[i], v2[i]]);
        return 'LLE（k = ' + k + '，二维）：前 3 小特征值 = ' + fmt(e.values[ord[0]]) + '、' + fmt(lam1) + '、' + fmt(lam2) +
          '；坐标（每行一个点）：\n' + coords.map(function (pt, idx) { return (idx + 1) + ': ' + fmt(pt[0]) + ',' + fmt(pt[1]); }).join('\n') +
          '\nn = ' + n + '（嵌入尺度任意）';
      }
    });

  add('cluster-factor-analysis', 'ml', '探索性因子分析（主轴因子法，单因子）',
    '每行一个样本、英文逗号分隔；限 4–300 行、2–6 列；先计算样本相关矩阵，以各变量与其他变量最大相关系数绝对值为初始共同度，反复用约化相关矩阵的最大特征值更新载荷 l=v·√λ 与共同度 h=l²，最多 500 轮、收敛阈值 1e-10；仅提取 1 个公因子，出现共同度>1（Heywood 情形）、变量方差为 0 或迭代不收敛会报错；样本量小或变量少时结果不稳定。',
    '-1.9,-1.7,-1.5,-1.1\n-1.6,-1.2,-1,-1\n-0.9,-0.7,-0.8,-0.5\n-0.6,-0.5,-0.3,-0.2\n0.1,-0.1,0.1,0\n0.4,0.5,0.3,0.4\n0.9,0.9,0.8,0.5\n1.6,1.1,1.2,0.8\n1.9,1.7,1.3,1.2\n2.4,2.1,1.9,1.4\n-2.4,-2,-1.7,-1.5\n-1.8,-1.5,-1.2,-1.2', {
      '计算': function (s) {
        var data = parseMatrix(s, '因子分析数据矩阵', 4, 300, 2, 6);
        var n = data.n, p = data.p, i, j, k;
        var means = [], sds = [];
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var m = mean(col, '因子分析');
          var ss = 0;
          for (i = 0; i < n; i++) { var d = col[i] - m; ss += d * d; }
          var sd = Math.sqrt(ss / (n - 1));
          if (!(sd > 0)) fail('第 ' + (j + 1) + ' 列方差为 0，无法计算相关矩阵');
          means.push(m); sds.push(sd);
        }
        var R = [];
        for (i = 0; i < p; i++) R.push([]);
        for (i = 0; i < p; i++) {
          for (j = 0; j < p; j++) {
            var total = 0;
            for (k = 0; k < n; k++) total += (data.rows[k][i] - means[i]) * (data.rows[k][j] - means[j]);
            var r = total / ((n - 1) * sds[i] * sds[j]);
            if (Math.abs(r) > 1) r = r > 0 ? 1 : -1;
            R[i][j] = r;
          }
        }
        var h = [];
        for (i = 0; i < p; i++) {
          var mx = 0;
          for (j = 0; j < p; j++) if (j !== i && Math.abs(R[i][j]) > mx) mx = Math.abs(R[i][j]);
          if (!(mx > 0)) fail('变量间相关系数全部为 0，无法提取公因子');
          h.push(mx);
        }
        var loadings = [], iterations = 0, converged = false;
        for (var t = 1; t <= 500; t++) {
          iterations = t;
          var reduced = [];
          for (i = 0; i < p; i++) { reduced.push(R[i].slice()); reduced[i][i] = h[i]; }
          var eig = eigenDesc(reduced);
          if (!(eig.values[0] > 0)) fail('约化相关矩阵最大特征值非正，无法提取公因子');
          var root = Math.sqrt(eig.values[0]);
          var l = eig.vectors[0].map(function (v) { return v * root; });
          var hNew = l.map(function (v) { return v * v; });
          for (i = 0; i < p; i++) {
            if (hNew[i] > 1 + 1e-7) fail('出现 Heywood 情形（第 ' + (i + 1) + ' 个变量共同度 > 1），单因子模型不适用');
            if (hNew[i] > 1) hNew[i] = 1;
          }
          var diff = 0;
          for (i = 0; i < p; i++) if (Math.abs(hNew[i] - h[i]) > diff) diff = Math.abs(hNew[i] - h[i]);
          h = hNew; loadings = l;
          if (diff <= 1e-10) { converged = true; break; }
        }
        if (!converged) fail('主轴因子法 500 轮内未收敛，请检查变量相关结构');
        var uniq = h.map(function (v) { return 1 - v; });
        var varExplained = 0;
        for (i = 0; i < p; i++) varExplained += h[i];
        varExplained /= p;
        return '主轴因子法（1 个因子）：载荷 = ' + loadings.map(function (v, idx) { return 'F×x' + (idx + 1) + '=' + fmt(v); }).join('，') +
          '；共同度 = ' + fmtList(h) + '；特殊方差（唯一性）= ' + fmtList(uniq) + '；标准化方差解释比例 = ' + fmt(varExplained) +
          '；迭代 ' + iterations + ' 轮；n = ' + n + '，p = ' + p;
      }
    });

  /* ---------- 缺失值矩阵解析（供均值填补使用） ---------- */

  function parseFixedRowsMissing(input, label, minRows, maxRows, minCols, maxCols) {
    var lines = linesOf(input, label);
    if (lines.length < minRows) fail(label + '至少需要 ' + minRows + ' 行，当前 ' + lines.length + ' 行');
    if (lines.length > maxRows) fail(label + '最多支持 ' + maxRows + ' 行，当前 ' + lines.length + ' 行');
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var cells = lines[i].split(',');
      if (cells.length < minCols) fail(label + '第 ' + (i + 1) + ' 行至少需要 ' + minCols + ' 列');
      if (cells.length > maxCols) fail(label + '第 ' + (i + 1) + ' 行最多支持 ' + maxCols + ' 列');
      if (rows.length && cells.length !== rows[0].length) {
        fail(label + '第 ' + (i + 1) + ' 行有 ' + cells.length + ' 列，与首行的 ' + rows[0].length + ' 列不一致');
      }
      var row = [];
      for (var j = 0; j < cells.length; j++) {
        var token = cells[j].trim();
        if (!token || token === '?') row.push(null);
        else row.push(tokenNumber(token, label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'));
      }
      rows.push(row);
    }
    return rows;
  }

  /* ---------- Node 直接运行时的示例与边界自测 ---------- */

  if (typeof module !== 'undefined' && module.exports && typeof require === 'function' && require.main === module) {
    var assert = require('node:assert/strict');
    var ids = Object.keys(collected);
    assert.equal(ids.length, 40, 'cluster.js 必须注册 40 项工具');
    ids.forEach(function (id) {
      var t = collected[id];
      assert(id.indexOf('cluster-') === 0, id);
      assert.equal(t.cat, 'ml', id);
      assert(t.name && t.desc && t.sample && Object.keys(t.actions).length === 1, id);
      assert.equal(typeof t.actions['计算'], 'function', id);
      var out = t.actions['计算'](t.sample);
      assert.equal(typeof out, 'string', id);
      assert(out.trim().length > 0, id);
      assert(!/NaN|Infinity|undefined/.test(out), id + ' -> ' + out);
    });
    assert.equal(new Set(ids.map(function (id) { return collected[id].name; })).size, 40, '工具名称须唯一');
    function run(id, s) { return collected[id].actions['计算'](s); }
    function has(id, input, parts) {
      var out = run(id, input);
      [].concat(parts).forEach(function (p) {
        if (typeof p === 'string') assert(out.indexOf(p) >= 0, id + ' 缺少 ' + p + '，实际：' + out);
        else assert.match(out, p, id + '：' + out);
      });
      return out;
    }
    function bad(id, input, re) { assert.throws(function () { run(id, input); }, re, id); }

    has('cluster-kmeans', collected['cluster-kmeans'].sample, ['K-means（k = 2）', '簇标签 = 1,1,2,2', 'SSE = 1']);
    has('cluster-kmeans', 'k=2\n0,0\n0,1\n5,5\n5,6\n9,9', ['K-means（k = 2）', 'n = 5']);
    bad('cluster-kmeans', 'k=1\n0,0\n1,1\n2,2', /K-means 簇数 k 必须在 2 到 8 之间/);
    bad('cluster-kmeans', 'k=3\n0,0\n0,0\n1,1\n1,1', /不同样本点不足|空簇/);
    bad('cluster-kmeans', 'k=2\n0,0\n1,1', /至少需要 3 行/);
    bad('cluster-kmeans', 'k=2\n0,0\nx,1\n2,2', /不是有效数字/);

    has('cluster-kmedoids', collected['cluster-kmedoids'].sample, ['K-medoids（k = 2）', '中心所在行号 = 1、3', '总代价 = 2']);
    bad('cluster-kmedoids', 'k=2\n0,0\n1,1\n2,2', /至少需要 4 行/);
    bad('cluster-kmedoids', 'k=5\n0,0\n1,1\n2,2\n3,3', /不能大于样本数|必须在 2 到 6/);
    bad('cluster-kmedoids', 'k=2\n0,0\n0,0\n0,0\n0,0', /不同样本点不足/);

    has('cluster-dbscan', collected['cluster-dbscan'].sample, ['簇数 = 2', '核心点 = 5', '噪声点 = 1', '簇标签（0 为噪声）= 1,1,1,2,2,0']);
    has('cluster-dbscan', 'eps=0.1,minPts=3\n0,0\n1,1\n2,2', ['簇数 = 0', '噪声点 = 3']);
    bad('cluster-dbscan', 'eps=0,minPts=2\n0,0\n1,1\n2,2', /邻域半径 eps必须大于 0/);
    bad('cluster-dbscan', 'eps=1,minPts=1\n0,0\n1,1\n2,2', /minPts 必须在 2 到 20 之间/);
    bad('cluster-dbscan', 'eps=1,minPts=2\n0,0\n1,1', /至少需要 3 行/);

    has('cluster-agglomerative-single', collected['cluster-agglomerative-single'].sample, ['簇标签 = 1,1,1,2,2', '最终簇间最小距离 = 10；']);
    bad('cluster-agglomerative-single', 'k=2\n0,0\n1,1\n2,2', /至少需要 4 行/);
    bad('cluster-agglomerative-single', 'k=5\n0,0\n1,1\n2,2\n3,3', /不能大于样本数/);
    has('cluster-agglomerative-complete', collected['cluster-agglomerative-complete'].sample, ['全链接层次聚类（k = 2）', '簇标签 = 1,1,1,2,2', '最终簇间最大距离 = 10.1980390272']);
    bad('cluster-agglomerative-complete', 'k=0\n0,0\n1,1\n2,2\n3,3', /整数|必须在/);
    has('cluster-ward', collected['cluster-ward'].sample, ['Ward 层次聚类（k = 2）', '簇标签 = 1,1,1,2,2', '簇内 SSE = 2.5']);
    bad('cluster-ward', 'k=9\n0,0\n1,1\n2,2\n3,3\n4,4\n5,5\n6,6\n7,7\n8,8\n9,9', /目标簇数 k 必须在 2 到 8 之间/);

    has('cluster-mean-shift', collected['cluster-mean-shift'].sample, ['模式数 = 2', '簇大小 = 3、3', '簇标签 = 1,1,1,2,2,2']);
    bad('cluster-mean-shift', 'bandwidth=0\n0,0\n1,1\n2,2', /带宽 bandwidth必须大于 0/);
    bad('cluster-mean-shift', 'bandwidth=1\n0,0\n1,1', /至少需要 3 行/);

    has('cluster-gmm-1d', collected['cluster-gmm-1d'].sample, ['一维 GMM（k = 2）', '均值 = 1.05、10', '权重 = 0.5、0.5', '迭代']);
    has('cluster-gmm-1d', 'k=2\n1,2,3,4,5,6,7,8', ['一维 GMM（k = 2）', '方差 =', '对数似然']);
    bad('cluster-gmm-1d', 'k=2\n1,1,1,1', /方差为 0/);
    bad('cluster-gmm-1d', 'k=1\n1,2,3,4', /成分数 k 必须在 2 到 5 之间/);
    bad('cluster-gmm-1d', 'k=2\n1,2,3', /至少需要 4 个数字/);

    has('cluster-spectral', collected['cluster-spectral'].sample, ['谱聚类（k = 2，sigma = 1.5）', '簇标签 = 1,1,1,1,2,2,2,2', '簇大小 = 4、4']);
    has('cluster-spectral', 'k=3,sigma=1\n0,0\n0,1\n6,0\n6,1\n12,0\n12,1', ['簇标签 = 1,1,2,2,3,3']);
    bad('cluster-spectral', 'k=2,sigma=0\n0,0\n1,1\n2,2\n3,3', /sigma必须大于 0/);
    bad('cluster-spectral', 'k=5,sigma=1\n0,0\n1,1\n2,2\n3,3', /簇数 k 必须在 2 到 4 之间/);
    bad('cluster-spectral', 'k=2,sigma=1\n0,0\n1,1\n2,2', /至少需要 4 行/);

    has('cluster-silhouette', collected['cluster-silhouette'].sample, ['平均轮廓系数 =', 'A=', 'B=', 's<0 的点数 = 0']);
    bad('cluster-silhouette', '0,0,A\n1,1,A\n2,2,A\n3,3,A', /至少需要 2 个簇/);
    bad('cluster-silhouette', '0,0,A\n1,1,B\n2,2,C\n3,3,D', /簇数小于样本数/);
    bad('cluster-silhouette', '0,0,A\n1,1\n2,2,B\n3,3,B', /应为 x,y,label 三列/);
    has('cluster-davies-bouldin', collected['cluster-davies-bouldin'].sample, ['Davies–Bouldin 指数 DB =', '簇数 = 2']);
    bad('cluster-davies-bouldin', '0,0,A\n1,0,A\n0.5,-1,B\n0.5,1,B\n0.5,0,B', /质心重合/);
    has('cluster-calinski-harabasz', collected['cluster-calinski-harabasz'].sample, ['Calinski–Harabasz 指数 CH =', '簇间离散度', '簇内离散度']);
    bad('cluster-calinski-harabasz', '0,0,A\n0,0,A\n1,1,B\n1,1,B', /簇内离散度为 0/);
    has('cluster-dunn', collected['cluster-dunn'].sample, ['Dunn 指数 =', '最小簇间距离', '最大簇内直径']);
    bad('cluster-dunn', '0,0,A\n0,0,A\n1,1,B\n1,1,B', /直径均为 0/);

    has('cluster-elbow', collected['cluster-elbow'].sample, ['建议肘部 k = 3', 'SSE(k=1…)', 'k4:']);
    bad('cluster-elbow', 'maxK=3\n0,0\n0,0\n0,0\n0,0', /所有点重合/);
    bad('cluster-elbow', 'maxK=1\n0,0\n1,1\n2,2\n3,3', /maxK 必须在 2 到 8 之间/);
    bad('cluster-elbow', 'maxK=4\n0,0\n0,0\n0,0\n1,1', /不同样本点不足/);

    has('cluster-ari', collected['cluster-ari'].sample, ['调整兰德指数 ARI = 1', '列联表规模 = 3×3', 'n = 6']);
    has('cluster-ari', 'A,A,A,A\nA,A,A,A', ['ARI = 1']);
    has('cluster-ari', 'A,A,A,A\n1,2,3,4', ['ARI = 0']);
    bad('cluster-ari', 'A,A,B,B', /恰好两行/);
    bad('cluster-ari', 'A,A,B\nA,B', /数量必须相同/);
    bad('cluster-ari', 'A,,B\nA,B,C', /标签为空/);

    has('cluster-maxabs-scale', collected['cluster-maxabs-scale'].sample, ['MaxAbs 缩放矩阵', '-1,0.25', '0.5,0.5', '0,1', '各列 max|x|：4, 8', 'n = 3，p = 2']);
    bad('cluster-maxabs-scale', '0,2\n0,4', /第 1 列全为 0/);
    bad('cluster-maxabs-scale', '1,2', /至少需要 2 行/);
    bad('cluster-maxabs-scale', '1,abc\n2,4', /不是有效数字/);
    has('cluster-row-softmax', collected['cluster-row-softmax'].sample, ['行 Softmax 归一化概率矩阵', '0.0900305731704,0.244728471055,0.665240955775', '0.333333333333,0.333333333333,0.333333333333', 'n = 3，p = 3']);
    has('cluster-row-softmax', '1\n2', ['1\n1', 'p = 1']);
    bad('cluster-row-softmax', '1,2,3', /至少需要 2 行/);
    bad('cluster-row-softmax', '1,abc\n2,3', /不是有效数字/);
    bad('cluster-row-softmax', '1,2\n3', /列不一致|至少需要/);
    has('cluster-robust-scale', collected['cluster-robust-scale'].sample, ['稳健标准化矩阵', '列中位数：3, 30', '列稳健尺度：1.4826, 14.826']);
    bad('cluster-robust-scale', '1,2\n1,4\n1,6', /MAD 为 0/);
    has('cluster-row-l2', collected['cluster-row-l2'].sample, ['0.6,0.8', '0,1', '0.4472135955,0.894427191']);
    bad('cluster-row-l2', '0,0\n3,4', /零向量/);
    has('cluster-rank-uniform', collected['cluster-rank-uniform'].sample, ['0.125,0.125', '0.5,0.375', '0.875,0.875', '并列的秩组数：1、0']);
    bad('cluster-rank-uniform', '1,2\n3', /列不一致/);
    var bcout = has('cluster-box-cox', collected['cluster-box-cox'].sample, ['Box–Cox 估计 λ =', '变换后序列 =', 'n = 5']);
    assert(bcout.indexOf('NaN') < 0);
    bad('cluster-box-cox', '1,0,4,8', /必须大于 0/);
    bad('cluster-box-cox', '1,1', /至少需要 3 个/);
    bad('cluster-box-cox', '2,2,2,2', /无法计算|似然/);
    has('cluster-equal-freq-bins', collected['cluster-equal-freq-bins'].sample, ['边界 = 1, 2.75, 4.5, 6.25, 100', '各箱计数 = 箱1:2，箱2:2，箱3:2，箱4:2', '箱号 = 1,1,2,2,3,3,4,4']);
    bad('cluster-equal-freq-bins', 'bins=2\n5,5,5,5', /所有数值相同/);
    bad('cluster-equal-freq-bins', 'bins=5\n1,2,3,4', /不能大于样本数/);
    has('cluster-onehot', collected['cluster-onehot'].sample, ['name,color=blue,color=red,qty', 'B,1,0,4', 'C,0,1,5', '数据行数 = 3']);
    bad('cluster-onehot', '2\nname,color\nA,red', /至少需要/);
    bad('cluster-onehot', '3\nname,color\nA,red\nB,blue', /列序号必须在 1 到 2 之间/);
    bad('cluster-onehot', '1\nname,color\nA,red\nB', /应有 2 列|应为 2 列/);
    has('cluster-mean-impute', collected['cluster-mean-impute'].sample, ['1,5,3', '2,4,6', '1.5,6,9', '各列均值：1.5, 5, 6', '填补单元格数 = 3']);
    bad('cluster-mean-impute', '1,?\n2,?', /全部缺失/);
    bad('cluster-mean-impute', '1,2\n3,x', /不是有效数字/);
    bad('cluster-mean-impute', '1,2\n3', /列不一致|至少需要/);
    var zcaOut = has('cluster-zca-whiten', collected['cluster-zca-whiten'].sample, ['ZCA 白化矩阵（中心化后变换，保留全部 2 列）', '特征值 = 6.4, 0.6', '列均值 = 3.5, 3.5', 'n = 6，p = 2']);
    assert(zcaOut.indexOf('NaN') < 0);
    bad('cluster-zca-whiten', '1,2\n2,4\n3,6\n4,8', /正定|奇异/);
    bad('cluster-zca-whiten', '1,2\n2,3\n3,4', /至少需要 4 行/);
    bad('cluster-zca-whiten', '1,2\n1,3\n1,4\n1,5', /正定|奇异/);
    bad('cluster-zca-whiten', '1,2\n2,3\n3,4\n4,abc', /不是有效数字/);
    has('cluster-winsorize', collected['cluster-winsorize'].sample, ['2.2,16', '5.8,34', '被截断的单元格数 = 8', '各列下界：2.2, 16', '各列上界：5.8, 34']);
    bad('cluster-winsorize', 'p=50\n' + '1,2\n3,4\n5,6\n7,8', /开区间/);
    bad('cluster-winsorize', 'p=10\n1,2\n3,4', /至少需要 4 行/);
    has('cluster-binarize', collected['cluster-binarize'].sample, ['0,1', '0,1', '0,1', '1 的个数 = 3', '0 的个数 = 3']);
    bad('cluster-binarize', 'threshold=1\n1,abc', /不是有效数字/);
    bad('cluster-binarize', 'threshold=abc\n1,2', /不是有效数字/);
    has('cluster-poly-features', collected['cluster-poly-features'].sample, ['x1,x2,x1^2,x2^2,x1*x2', '1,2,1,4,2', '3,4,9,16,12', '展开后列数 = 5']);
    bad('cluster-poly-features', '1,2,3,4,5', /最多支持 4 列/);
    bad('cluster-poly-features', '1,2\n3', /列不一致/);

    has('cluster-pca', collected['cluster-pca'].sample, ['PCA（中心化', '解释方差比 =', 'PC1=(', '得分（前 2 列', 'n = 6，p = 2，k = 2']);
    bad('cluster-pca', 'k=3\n0,0\n1,1\n2,2\n3,3', /不能大于列数 p/);
    bad('cluster-pca', 'k=1\n1,1\n1,1\n1,1\n1,1', /方差均为 0/);
    bad('cluster-pca', 'k=1\n1,2\n3,4', /至少需要 4 行/);
    has('cluster-kernel-pca', collected['cluster-kernel-pca'].sample, ['核 PCA（RBF，sigma = 1.5）', '前 2 个特征值', '核主成分坐标', 'n = 8，k = 2']);
    bad('cluster-kernel-pca', 'k=1,sigma=0\n0,0\n1,1\n2,2\n3,3', /sigma必须大于 0/);
    bad('cluster-kernel-pca', 'k=2,sigma=1\n0,0\n1,1\n2,2', /至少需要 4 行/);
    has('cluster-mds', collected['cluster-mds'].sample, ['经典 MDS（二维）', '前两维解释比例 = 1', 'n = 4']);
    bad('cluster-mds', '0,1,2\n1,0,3\n2,4,0', /不对称/);
    bad('cluster-mds', '1,1\n1,0', /至少需要 3 行|方阵/);
    bad('cluster-mds', '0,1,2\n1,0,1\n2,1,0', /有效维数不足 2|没有正特征值/);
    has('cluster-ica-kurtosis', collected['cluster-ica-kurtosis'].sample, ['二维峰度 ICA：旋转角 =', '成分 1 超额峰度 =', '中心化混合矩阵 A =', 'n = 16']);
    bad('cluster-ica-kurtosis', '1,1\n2,2\n3,3\n4,4\n5,5\n6,6\n7,7\n8,8\n9,9\n10,10', /协方差矩阵奇异/);
    bad('cluster-ica-kurtosis', '0,0\n1,2\n2,1\n3,3\n4,2\n5,4\n6,3\n7,5\n8,4', /至少需要 10 行/);
    bad('cluster-ica-kurtosis', '0,0\n1,1\n2,2', /至少需要 10 行/);
    has('cluster-lda-fisher', collected['cluster-lda-fisher'].sample, ['Fisher LDA：w = (-0.707106781187, -0.707106781187)', '判别阈值 = -3.53553390593', '训练准确率 = 1', 'n = 8']);
    bad('cluster-lda-fisher', '0,0,A\n1,1,A\n2,2,B\n3,3,B', /奇异/);
    bad('cluster-lda-fisher', '0,0,A\n1,1,A\n2,2,C\n3,3,C\n4,4,B\n5,5,B', /恰好 2 个类别/);
    bad('cluster-lda-fisher', '0,0,A\n1,1,A\n2,2,B\n2,2,B', /均值重合|奇异/);
    has('cluster-isomap', collected['cluster-isomap'].sample, ['Isomap（k = 2，二维）', '测地直径 = 4', 'n = 9']);
    bad('cluster-isomap', 'k=1\n0,0\n1,0\n10,0\n11,0', /近邻图不连通/);
    bad('cluster-isomap', 'k=4\n0,0\n1,1\n2,2\n3,3', /必须小于样本数/);
    has('cluster-svd-lowrank', collected['cluster-svd-lowrank'].sample, ['截断 SVD（k = 1）', '前 1 个奇异值 = 3', '能量保留比例 = 0.692307692308', '相对 Frobenius 误差 = 0.554700196225', '3,0', '0,0']);
    bad('cluster-svd-lowrank', 'k=1\n0,0\n0,0', /全为 0/);
    bad('cluster-svd-lowrank', 'k=3\n1,2\n3,4\n5,6', /不能大于 min\(n,p\) = 2/);
    has('cluster-nmf', collected['cluster-nmf'].sample, ['NMF（k = 2，固定初始化，300 轮乘法更新）', 'W（4×2）', 'H（2×3）', '原始矩阵 Frobenius 范数 = 10.6823452481', /相对重构误差 = 1\.39/]);
    bad('cluster-nmf', 'k=1\n1,-2\n3,4', /非负/);
    bad('cluster-nmf', 'k=1\n0,0\n0,0', /全为 0/);
    has('cluster-pls1', collected['cluster-pls1'].sample, ['PLS1（1 个成分）', '权重 w = (', '载荷 p = (', 'R² =', 'n = 6，p = 2（y 为首列）']);
    bad('cluster-pls1', '1,1\n2,2\n3,3', /至少需要 4 行|p\\+2/);
    bad('cluster-pls1', '5,1\n5,2\n5,3\n5,4', /y 没有变化/);
    bad('cluster-pls1', '1,2\n-1,2\n1,2\n-1,2', /交叉积为 0/);
    has('cluster-random-projection', collected['cluster-random-projection'].sample, ['随机投影到二维（seed = 7', '距离平均相对畸变 =', '最大相对畸变 =', '可比较点对数 = 10', 'n = 5，p = 3']);
    bad('cluster-random-projection', 'seed=0\n1,2\n3,4\n5,6\n7,8', /种子 seed 必须在 1 到 2147483646 之间/);
    bad('cluster-random-projection', 'seed=7\n1\n2\n3\n4', /至少需要 2 列/);
    has('cluster-lle', collected['cluster-lle'].sample, ['LLE（k = 4，二维）', '前 3 小特征值 =', '坐标（每行一个点）', 'n = 9（嵌入尺度任意）']);
    bad('cluster-lle', 'k=8\n0,0\n0,1\n0,2\n1,0\n1,1\n1,2\n2,0\n2,1\n2,2', /k ≤ n−2/);
    bad('cluster-lle', 'k=2\n0,0\n0,1\n1,0\n10,10\n10,11\n11,10', /不连通|退化/);
    has('cluster-factor-analysis', collected['cluster-factor-analysis'].sample, ['主轴因子法（1 个因子）', '载荷 =', '共同度 =', '特殊方差（唯一性）=', '迭代', 'n = 12，p = 4']);
    bad('cluster-factor-analysis', '1,2\n1,2\n1,2\n1,2', /方差为 0/);
    bad('cluster-factor-analysis', '1,1\n2,2\n3,3', /至少需要 4 行/);

    console.log('cluster.js 自测通过：40 项工具注册、示例与边界校验全部通过。');
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
