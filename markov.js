/* markov.js — 马尔可夫链与随机过程工具（40 项，cat=math，id=markov-*）
 * 浏览器经典脚本：通过全局 add(id, cat, name, desc, sample, actions) 注册，无外部依赖、不访问网络。
 * 直接运行 node markov.js 执行内置自测（示例、正常值与边界非法输入）。
 * 约定：状态编号对外均为 1 起始；矩阵每行一个状态，逗号/空格分隔；所有规模均有限制并在说明中标注。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  var MAX_STATES = 10;
  var MAX_STEPS = 1000000;
  var EPS_SUM = 1e-6;
  var NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var INT_RE = /^[+-]?\d+$/;

  function fail(message) { throw new Error(message); }

  function fmt(x, digits) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果不是有限数字，请检查输入范围');
    if (Object.is(x, -0)) x = 0;
    var d = digits || 12;
    var s = String(Number(x.toPrecision(d)));
    return s === '-0' ? '0' : s;
  }

  function probFmt(x) {
    if (!isFinite(x)) fail('概率计算结果不是有限数字');
    if (x < 0) { if (x > -1e-10) x = 0; else fail('概率计算结果超出 0–1，请检查输入'); }
    if (x > 1) { if (x < 1 + 1e-10) x = 1; else fail('概率计算结果超出 0–1，请检查输入'); }
    return fmt(x);
  }

  function clean(x) { return Math.abs(x) < 1e-14 ? 0 : x; }

  function linesOf(input) {
    if (typeof input !== 'string') fail('输入必须是文本');
    var raw = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!raw) fail('输入不能为空');
    var ls = raw.split('\n').map(function (x) { return x.trim(); });
    for (var i = 0; i < ls.length; i++) {
      if (!ls[i]) fail('第 ' + (i + 1) + ' 行为空，请删除空行');
    }
    return ls;
  }

  function tokens(line, label) {
    if (/[;；]/.test(line)) fail(label + '请使用英文逗号或空格分隔');
    if (/[，、]/.test(line)) line = line.replace(/[，、]/g, ',');
    var parts = line.split(/[,\s]+/).filter(function (x) { return x !== ''; });
    if (!parts.length) fail(label + '不能为空');
    return parts;
  }

  function num(token, label) {
    var s = String(token).trim();
    if (!NUM_RE.test(s)) fail(label + '不是有效数字：' + s);
    var v = Number(s);
    if (!isFinite(v)) fail(label + '超出可计算范围');
    return v;
  }

  function integer(token, label, min, max) {
    var s = String(token).trim();
    if (!INT_RE.test(s)) fail(label + '必须是整数');
    var v = Number(s);
    if (!Number.isSafeInteger(v)) fail(label + '超出安全整数范围');
    if (v < min || v > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return v;
  }

  function parseNumbers(line, label) {
    return tokens(line, label).map(function (t, i) { return num(t, label + '第 ' + (i + 1) + ' 项'); });
  }

  function parseDistTokens(ts, label) {
    var arr = ts.map(function (t, i) { return num(t, label + '第 ' + (i + 1) + ' 项'); });
    var sum = 0;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] < 0) fail(label + '第 ' + (i + 1) + ' 项不能为负数');
      sum += arr[i];
    }
    if (Math.abs(sum - 1) > EPS_SUM) fail(label + '之和必须为 1（当前为 ' + fmt(sum) + '）');
    if (!(sum > 0)) fail(label + '之和必须为 1');
    return arr.map(function (v) { return v / sum; });
  }

  function parseDistLine(line, label) {
    return parseDistTokens(tokens(line, label), label);
  }

  function parseMatrix(input, minN, maxN, label) {
    var ls = linesOf(input);
    var n = ls.length;
    if (n < minN || n > maxN) fail(label + '须为 ' + minN + '–' + maxN + ' 阶方阵（当前 ' + n + ' 行）');
    var M = [];
    for (var i = 0; i < n; i++) {
      var ts = tokens(ls[i], label + '第 ' + (i + 1) + ' 行');
      if (ts.length !== n) fail(label + '第 ' + (i + 1) + ' 行应有 ' + n + ' 个元素，实际 ' + ts.length + ' 个');
      M.push(ts.map(function (t, j) { return num(t, label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'); }));
    }
    return M;
  }

  function makeStochastic(M, label) {
    var n = M.length;
    var P = [];
    for (var i = 0; i < n; i++) {
      var sum = 0;
      for (var j = 0; j < n; j++) {
        if (M[i][j] < 0) fail(label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列不能为负数');
        sum += M[i][j];
      }
      if (Math.abs(sum - 1) > EPS_SUM) {
        fail(label + '第 ' + (i + 1) + ' 行概率之和必须为 1（当前为 ' + fmt(sum) + '）');
      }
      P.push(M[i].map(function (v) { return v / sum; }));
    }
    return P;
  }

  function parseMarkov(input, minN, maxN) {
    return makeStochastic(parseMatrix(input, minN || 2, maxN || MAX_STATES, '转移矩阵'), '转移矩阵');
  }

  function identity(n) {
    return Array.from({ length: n }, function (_, i) {
      return Array.from({ length: n }, function (_, j) { return i === j ? 1 : 0; });
    });
  }

  function matMul(A, B) {
    var n = A.length, m = B[0].length, k = B.length;
    var C = Array.from({ length: n }, function () { return new Array(m).fill(0); });
    for (var i = 0; i < n; i++) {
      for (var p = 0; p < k; p++) {
        var a = A[i][p];
        if (a === 0) continue;
        for (var j = 0; j < m; j++) C[i][j] += a * B[p][j];
      }
    }
    return C;
  }

  function vecMul(v, P) {
    var n = v.length, out = new Array(n).fill(0);
    for (var i = 0; i < n; i++) {
      if (v[i] === 0) continue;
      for (var j = 0; j < n; j++) out[j] += v[i] * P[i][j];
    }
    return out;
  }

  function matPow(P, exponent) {
    var n = P.length, res = identity(n), base = P.map(function (r) { return r.slice(); }), e = exponent;
    while (e > 0) {
      if (e % 2 === 1) res = matMul(res, base);
      e = Math.floor(e / 2);
      if (e > 0) base = matMul(base, base);
    }
    return res;
  }

  function solveLinear(A, b, hint) {
    var n = b.length;
    var M = A.map(function (row, i) { return row.slice().concat([b[i]]); });
    for (var col = 0; col < n; col++) {
      var piv = col;
      for (var r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      if (!(Math.abs(M[piv][col]) > 1e-14)) fail(hint || '矩阵奇异，无法求解');
      if (piv !== col) { var tmp = M[piv]; M[piv] = M[col]; M[col] = tmp; }
      var d = M[col][col];
      for (var c = col; c <= n; c++) M[col][c] /= d;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var f = M[r2][col];
        if (f === 0) continue;
        for (var c2 = col; c2 <= n; c2++) M[r2][c2] -= f * M[col][c2];
      }
    }
    var x = [];
    for (var i = 0; i < n; i++) {
      if (!isFinite(M[i][n])) fail('方程求解结果超出可计算范围');
      x.push(M[i][n]);
    }
    return x;
  }

  function inverseMatrix(A, hint) {
    var n = A.length, inv = Array.from({ length: n }, function () { return new Array(n).fill(0); });
    for (var j = 0; j < n; j++) {
      var e = new Array(n).fill(0); e[j] = 1;
      var col = solveLinear(A, e, hint);
      for (var i = 0; i < n; i++) inv[i][j] = col[i];
    }
    return inv;
  }

  function reachability(P) {
    var n = P.length, reach = Array.from({ length: n }, function () { return new Array(n).fill(false); });
    for (var s = 0; s < n; s++) {
      var stack = [s]; reach[s][s] = true;
      while (stack.length) {
        var u = stack.pop();
        for (var v = 0; v < n; v++) {
          if (P[u][v] > 0 && !reach[s][v]) { reach[s][v] = true; stack.push(v); }
        }
      }
    }
    return reach;
  }

  function communicatingClasses(P) {
    var n = P.length, reach = reachability(P), used = new Array(n).fill(false), classes = [];
    for (var i = 0; i < n; i++) {
      if (used[i]) continue;
      var cls = [];
      for (var j = 0; j < n; j++) {
        if (!used[j] && reach[i][j] && reach[j][i]) { cls.push(j); used[j] = true; }
      }
      var inCls = new Array(n).fill(false);
      cls.forEach(function (s) { inCls[s] = true; });
      var closed = true;
      for (var a = 0; a < cls.length && closed; a++) {
        for (var b = 0; b < n; b++) if (!inCls[b] && P[cls[a]][b] > 0) { closed = false; break; }
      }
      classes.push({ states: cls, closed: closed });
    }
    return classes;
  }

  function irreducible(P) { return communicatingClasses(P).length === 1; }

  function requireIrreducible(P, hint) {
    if (!irreducible(P)) fail(hint || '该工具要求不可约转移矩阵，但输入链存在多个通信类');
  }

  function stationaryCore(P) {
    var n = P.length;
    if (n === 1) return [1];
    var A = [], b = [];
    for (var j = 0; j < n - 1; j++) {
      var row = [];
      for (var i = 0; i < n; i++) row.push(P[i][j] - (i === j ? 1 : 0));
      A.push(row); b.push(0);
    }
    A.push(new Array(n).fill(1)); b.push(1);
    var pi = solveLinear(A, b, '平稳分布方程奇异，请检查转移矩阵');
    for (var k = 0; k < n; k++) {
      if (pi[k] < 0) { if (pi[k] > -1e-9) pi[k] = 0; else fail('平稳分布求解出现负值，请检查转移矩阵'); }
    }
    var sum = 0;
    for (k = 0; k < n; k++) sum += pi[k];
    if (!(sum > 0)) fail('平稳分布求解失败，请检查转移矩阵');
    pi = pi.map(function (v) { return v / sum; });
    var check = vecMul(pi, P), maxDiff = 0;
    for (k = 0; k < n; k++) maxDiff = Math.max(maxDiff, Math.abs(check[k] - pi[k]));
    if (maxDiff > 1e-7) fail('平稳分布求解残差过大，请检查转移矩阵');
    return pi;
  }

  function stationaryDistribution(P) {
    requireIrreducible(P, '求平稳分布要求不可约转移矩阵，但输入链存在多个通信类');
    return stationaryCore(P);
  }

  function vecText(v, digits) {
    return v.map(function (x) { return fmt(clean(x), digits); }).join(', ');
  }

  function matrixText(M, digits) {
    return M.map(function (row) { return row.map(function (x) { return fmt(clean(x), digits); }).join('\t'); }).join('\n');
  }

  function gcd(a, b) {
    a = Math.abs(a); b = Math.abs(b);
    while (b) { var t = a % b; a = b; b = t; }
    return a;
  }

  function periodOfClass(P, states) {
    if (states.length === 1) return P[states[0]][states[0]] > 0 ? 1 : 1;
    var inCls = {}, level = {};
    states.forEach(function (s) { inCls[s] = true; });
    var root = states[0]; level[root] = 0;
    var queue = [root], head = 0;
    while (head < queue.length) {
      var u = queue[head++];
      for (var v = 0; v < states.length; v++) {
        var w = states[v];
        if (P[u][w] > 0 && level[w] === undefined) { level[w] = level[u] + 1; queue.push(w); }
      }
    }
    var g = 0;
    for (var a = 0; a < states.length; a++) {
      var i = states[a];
      for (var b = 0; b < states.length; b++) {
        var j = states[b];
        if (P[i][j] > 0) g = gcd(g, level[i] + 1 - level[j]);
      }
    }
    return g > 0 ? g : 1;
  }

  function absorbingData(P) {
    var n = P.length, abs = [], trans = [];
    for (var i = 0; i < n; i++) {
      var self = P[i][i], other = 0;
      for (var j = 0; j < n; j++) if (j !== i) other += P[i][j];
      if (Math.abs(self - 1) < 1e-12 && other < 1e-12) abs.push(i); else trans.push(i);
    }
    if (!abs.length) fail('输入链没有吸收态（吸收态需满足 P(i→i)=1）');
    if (!trans.length) fail('全部状态都是吸收态，没有瞬态可计算');
    var t = trans.length, a = abs.length;
    var Q = [], R = [];
    for (var r = 0; r < t; r++) {
      var qr = [], rr = [];
      for (var c = 0; c < t; c++) qr.push(P[trans[r]][trans[c]]);
      for (var k = 0; k < a; k++) rr.push(P[trans[r]][abs[k]]);
      Q.push(qr); R.push(rr);
    }
    var M = Q.map(function (row, i2) { return row.map(function (v, j2) { return (i2 === j2 ? 1 : 0) - v; }); });
    var N = inverseMatrix(M, '无法求基本矩阵：存在不能到达吸收态的非吸收闭类');
    var NR = matMul(N, R);
    for (var r2 = 0; r2 < t; r2++) {
      var s = 0;
      for (var c2 = 0; c2 < a; c2++) s += NR[r2][c2];
      if (Math.abs(s - 1) > 1e-6) fail('存在不能到达吸收态的闭类，吸收概率之和不为 1');
    }
    return { abs: abs, trans: trans, Q: Q, R: R, N: N, NR: NR };
  }

  function meanFirstPassage(P) {
    var n = P.length, pi = stationaryDistribution(P);
    var A = P.map(function (row, i) {
      return row.map(function (v, j) { return (i === j ? 1 : 0) - v + pi[j]; });
    });
    var Z = inverseMatrix(A, '基本矩阵 Z=(I−P+Π) 奇异，请检查转移矩阵');
    var m = Array.from({ length: n }, function () { return new Array(n).fill(0); });
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        if (i === j) m[i][j] = 1 / pi[i];
        else m[i][j] = (Z[j][j] - Z[i][j]) / pi[j];
        if (m[i][j] < 0 && m[i][j] > -1e-9) m[i][j] = 0;
        if (!(m[i][j] >= 0) || !isFinite(m[i][j])) fail('首达时间计算异常，请检查转移矩阵');
      }
    }
    return { pi: pi, m: m };
  }

  /* ---------- 组合与特殊函数辅助（用于随机游走与泊松过程） ---------- */

  function logGamma(x) {
    var c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
      1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
    x -= 1;
    var a = c[0], t = x + 7.5;
    for (var i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  function betaCf(a, b, x) {
    var MAXIT = 500, EPS = 3e-14, FPMIN = 1e-300;
    var qab = a + b, qap = a + 1, qam = a - 1;
    var c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= MAXIT; m++) {
      var m2 = 2 * m;
      var aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      var del = d * c; h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  function betaInc(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var lbt = logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x);
    var bt = Math.exp(lbt);
    if (x < (a + 1) / (a + b + 2)) return bt * betaCf(a, b, x) / a;
    return 1 - bt * betaCf(b, a, 1 - x) / b;
  }

  function binomTailHalf(n, k) {
    if (k <= 0) return 1;
    if (k > n) return 0;
    var v = betaInc(k, n - k + 1, 0.5);
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function poissonPmf(mu, k) {
    if (mu === 0) return k === 0 ? 1 : 0;
    return Math.exp(-mu + k * Math.log(mu) - logGamma(k + 1));
  }

  /* =====================================================================
   * 1. 转移矩阵校验
   * ===================================================================== */
  add('markov-check', 'math', '马尔可夫转移矩阵校验',
    '校验 n×n（2–10 阶）矩阵是否为行随机矩阵：元素非负且每行和为 1（容差 1e-6）；每行一个状态，逗号或空格分隔',
    '0.8,0.2\n0.3,0.7', {
      '计算': function (s) {
        var M = parseMatrix(s, 2, MAX_STATES, '转移矩阵');
        var n = M.length, rowSums = [], zeros = 0, problems = [];
        for (var i = 0; i < n; i++) {
          var sum = 0;
          for (var j = 0; j < n; j++) {
            if (M[i][j] < 0) problems.push('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为负数');
            if (M[i][j] === 0) zeros++;
            sum += M[i][j];
          }
          rowSums.push(sum);
        }
        for (i = 0; i < n; i++) {
          if (Math.abs(rowSums[i] - 1) > EPS_SUM) problems.push('第 ' + (i + 1) + ' 行之和为 ' + fmt(rowSums[i]) + '，应为 1');
        }
        if (problems.length) fail('不是有效的转移矩阵：' + problems.join('；'));
        return '有效转移矩阵：' + n + ' 个状态；各行之和：' + vecText(rowSums) + '；零元素个数：' + zeros;
      }
    });

  /* =====================================================================
   * 2. n 步转移矩阵
   * ===================================================================== */
  add('markov-nstep', 'math', '马尔可夫 n 步转移矩阵',
    '计算 P^n（n 为 0–1000000 整数，状态 2–10 个）；首行写步数 n，其后每行一个转移概率行，逗号或空格分隔',
    '2\n0.7,0.3\n0.4,0.6', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length < 3) fail('输入至少 3 行：首行步数 n，其后为 2–10 行转移矩阵');
        var n = integer(ls[0], '步数 n', 0, MAX_STEPS);
        var P = parseMarkov(ls.slice(1).join('\n'), 2, MAX_STATES);
        return matrixText(matPow(P, n));
      }
    });

  /* =====================================================================
   * 3. n 步分布演化
   * ===================================================================== */
  add('markov-evolve', 'math', '马尔可夫分布演化',
    '初始分布乘以 P^n：首行步数 n（0–1000000 整数），次行初始分布（非负且和为 1），其后每行转移概率行；状态 2–10 个',
    '2\n1,0\n0.7,0.3\n0.4,0.6', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length < 4) fail('输入至少 4 行：步数、初始分布、转移矩阵');
        var n = integer(ls[0], '步数 n', 0, MAX_STEPS);
        var pi0 = parseDistLine(ls[1], '初始分布');
        var m = pi0.length;
        if (m < 2 || m > MAX_STATES) fail('状态数须为 2–' + MAX_STATES + '（由初始分布长度确定）');
        if (ls.length - 2 !== m) fail('转移矩阵应有 ' + m + ' 行，实际 ' + (ls.length - 2) + ' 行');
        var P = parseMarkov(ls.slice(2).join('\n'), m, m);
        var dist = vecMul(pi0, matPow(P, n));
        return 'n = ' + n + ' 步后分布：' + vecText(dist);
      }
    });

  /* =====================================================================
   * 4. 平稳分布
   * ===================================================================== */
  add('markov-stationary', 'math', '马尔可夫平稳分布',
    '求不可约链的唯一平稳分布 π（πP=π，Σπ=1）；状态 2–10 个；可约链会报错，可改用 Cesàro 极限',
    '0.8,0.2\n0.3,0.7', {
      '计算': function (s) {
        var P = parseMarkov(s);
        var pi = stationaryDistribution(P);
        return '平稳分布 π：' + vecText(pi);
      }
    });

  /* =====================================================================
   * 5. 通信类与瞬态/常返
   * ===================================================================== */
  add('markov-classes', 'math', '马尔可夫通信类划分',
    '按可达性划分通信类并标记常返闭类/瞬态；状态 2–10 个，每行一个转移概率行，支持可约链',
    '1,0,0\n0.5,0,0.5\n0,0,1', {
      '计算': function (s) {
        var P = parseMarkov(s);
        var classes = communicatingClasses(P), trans = [];
        var parts = classes.map(function (c, idx) {
          c.states.forEach(function (st) { if (!c.closed) trans.push(st + 1); });
          return '类' + (idx + 1) + '={' + c.states.map(function (x) { return x + 1; }).join(',') + '}（' + (c.closed ? '常返闭类' : '瞬态') + '）';
        });
        return '共 ' + classes.length + ' 个通信类：' + parts.join('；') + (trans.length ? '；瞬态状态：' + trans.join(',') : '；全部为常返状态');
      }
    });

  /* =====================================================================
   * 6. 状态周期
   * ===================================================================== */
  add('markov-period', 'math', '马尔可夫状态周期',
    '求各常返状态的周期（返回步数的最大公约数，1 表示非周期）；状态 2–10 个；瞬态不定义周期，可约链不给整体周期',
    '0,1\n1,0', {
      '计算': function (s) {
        var P = parseMarkov(s), classes = communicatingClasses(P);
        var periods = new Array(P.length).fill(null), parts = [];
        classes.forEach(function (c) {
          if (!c.closed) return;
          var d = periodOfClass(P, c.states);
          c.states.forEach(function (st) { periods[st] = d; });
        });
        for (var i = 0; i < P.length; i++) {
          parts.push('状态' + (i + 1) + '：' + (periods[i] === null ? '瞬态（不定义）' : '周期 ' + periods[i]));
        }
        var overall = classes.length === 1 && classes[0].closed ? '不可约链周期 = ' + periods[0] : '可约链，不定义整体周期';
        return parts.join('；') + '；' + overall;
      }
    });

  /* =====================================================================
   * 7. 细致平衡/可逆性
   * ===================================================================== */
  add('markov-reversible', 'math', '马尔可夫可逆性检验',
    '对不可约链（2–10 个状态）求平稳分布并检验细致平衡 π_i·P_ij = π_j·P_ji，阈值 1e-8；可约链报错',
    '0,1,0,0\n0,0,1,0\n0,0,0,1\n1,0,0,0', {
      '计算': function (s) {
        var P = parseMarkov(s), pi = stationaryDistribution(P), n = P.length, maxDiff = 0;
        for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
          maxDiff = Math.max(maxDiff, Math.abs(pi[i] * P[i][j] - pi[j] * P[j][i]));
        }
        return '满足细致平衡（可逆）：' + (maxDiff <= 1e-8 ? '是' : '否') + '；最大偏差：' + fmt(maxDiff) + '；平稳分布：' + vecText(pi);
      }
    });

  /* =====================================================================
   * 8. 吸收概率
   * ===================================================================== */
  add('markov-absorb-prob', 'math', '马尔可夫吸收概率',
    '吸收链（2–10 个状态，至少 1 个吸收态 P_ii=1 与 1 个瞬态）中，求各瞬态最终被各吸收态吸收的概率（基本矩阵 N=(I−Q)^⁻¹）',
    '0,0.5,0.5\n0,1,0\n0,0,1', {
      '计算': function (s) {
        var P = parseMarkov(s), d = absorbingData(P), outs = [];
        for (var i = 0; i < d.trans.length; i++) {
          var vals = d.NR[i].map(function (v) { return probFmt(v); }).join(', ');
          outs.push('瞬态 ' + (d.trans[i] + 1) + ' → 吸收态 [' + d.abs.map(function (x) { return x + 1; }).join(',') + ']：' + vals);
        }
        return outs.join('；');
      }
    });

  /* =====================================================================
   * 9. 吸收期望时间
   * ===================================================================== */
  add('markov-absorb-time', 'math', '马尔可夫吸收期望时间',
    '吸收链（2–10 个状态）中各瞬态到被吸收的期望步数，等于 N=(I−Q)^⁻¹ 乘全 1 向量；无吸收态或存在非吸收闭类时报错',
    '0.5,0.5,0\n0,1,0\n0,0,1', {
      '计算': function (s) {
        var P = parseMarkov(s), d = absorbingData(P), parts = [];
        for (var i = 0; i < d.trans.length; i++) {
          var sum = 0;
          for (var j = 0; j < d.trans.length; j++) sum += d.N[i][j];
          parts.push('状态 ' + (d.trans[i] + 1) + '：' + fmt(sum) + ' 步');
        }
        return '期望吸收时间：' + parts.join('；');
      }
    });

  /* =====================================================================
   * 10. 基本矩阵
   * ===================================================================== */
  add('markov-fundamental', 'math', '吸收链基本矩阵',
    '吸收链（2–10 个状态）的基本矩阵 N=(I−Q)^⁻¹，N_ij 为从瞬态 i 出发吸收前访问瞬态 j 的期望次数；按瞬态编号顺序输出矩阵',
    '0.5,0.5,0\n0,1,0\n0,0,1', {
      '计算': function (s) {
        var P = parseMarkov(s), d = absorbingData(P);
        return '瞬态顺序：' + d.trans.map(function (x) { return x + 1; }).join(',') + '\n' + matrixText(d.N);
      }
    });

  /* =====================================================================
   * 11. 有限步首达概率
   * ===================================================================== */
  add('markov-hit-prob', 'math', '马尔可夫有限步首达概率',
    '求从各状态出发在 n 步内至少访问目标状态 j 一次的概率；首行「目标状态j,步数n」（j 为 1 起始，n 为 0–1000000 整数），其后为 2–10 阶转移矩阵',
    '2,2\n0.5,0,0.5\n0,1,0\n0,1,0', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length < 4) fail('输入至少 4 行：首行「目标状态j,步数n」，其后为转移矩阵');
        var head = tokens(ls[0], '首行');
        if (head.length !== 2) fail('首行应为「目标状态j,步数n」两个整数');
        var j = integer(head[0], '目标状态 j', 1, MAX_STATES);
        var n = integer(head[1], '步数 n', 0, MAX_STEPS);
        var P = parseMarkov(ls.slice(1).join('\n'), 2, MAX_STATES);
        if (j > P.length) fail('目标状态 j 超出状态总数 ' + P.length);
        var Q = P.map(function (row, i) { return i === j - 1 ? row.map(function (_, c) { return c === j - 1 ? 1 : 0; }) : row.slice(); });
        var Qn = matPow(Q, n), parts = [];
        for (var i = 0; i < Qn.length; i++) parts.push('从状态 ' + (i + 1) + '：' + probFmt(Qn[i][j - 1]));
        return '目标状态 ' + j + '，' + n + ' 步内命中概率：' + parts.join('；');
      }
    });

  /* =====================================================================
   * 12. 平均首达时间矩阵
   * ===================================================================== */
  add('markov-hit-time', 'math', '马尔可夫平均首达时间',
    '不可约链（2–10 个状态）的平均首达时间矩阵 m_ij（从 i 首次到达 j 的期望步数，i=j 为平均返回时间 1/π_i）；按 Z=(I−P+Π)^⁻¹ 计算',
    '0.8,0.2\n0.3,0.7', {
      '计算': function (s) {
        var P = parseMarkov(s), r = meanFirstPassage(P);
        return '平均首达时间矩阵（行=起点，列=终点）：\n' + matrixText(r.m);
      }
    });

  /* =====================================================================
   * 13. Kemeny 常数
   * ===================================================================== */
  add('markov-kemeny', 'math', '马尔可夫 Kemeny 常数',
    '不可约链（2–10 个状态）的 Kemeny 常数 K=Σ_j π_j·m_ij（从任一状态出发到平稳抽样状态的平均首达步数，与起点无关）',
    '0.8,0.2\n0.3,0.7', {
      '计算': function (s) {
        var P = parseMarkov(s), r = meanFirstPassage(P), K = 0;
        for (var j = 0; j < P.length; j++) K += r.pi[j] * r.m[0][j];
        return 'Kemeny 常数 K = ' + fmt(K) + '；平稳分布：' + vecText(r.pi);
      }
    });

  /* =====================================================================
   * 14. Cesàro 极限分布
   * ===================================================================== */
  add('markov-cesaro', 'math', '马尔可夫 Cesàro 极限',
    '求 lim(N→∞)(I+P+…+P^(N−1))/N 的随机矩阵，第 i 行为从状态 i 出发的长期时间平均分布；2–10 个状态，支持可约与周期链',
    '0.5,0.5,0,0\n0.5,0.5,0,0\n0.2,0.3,0.4,0.1\n0,0,0,1', {
      '计算': function (s) {
        var P = parseMarkov(s), n = P.length, classes = communicatingClasses(P), closed = [], trans = [], clsOf = new Array(n).fill(-1);
        classes.forEach(function (c) {
          if (c.closed) {
            var ci = closed.length;
            c.states.forEach(function (st) { clsOf[st] = ci; });
            closed.push(c);
          } else c.states.forEach(function (st) { trans.push(st); });
        });
        var emb = closed.map(function (c, ci) {
          var sub = c.states.map(function (a) { return c.states.map(function (b) { return P[a][b]; }); });
          var sp = stationaryCore(sub), row = new Array(n).fill(0);
          c.states.forEach(function (st, k) { row[st] = sp[k]; });
          return row;
        });
        var hit = Array.from({ length: trans.length }, function () { return new Array(closed.length).fill(0); });
        if (trans.length) {
          var t = trans.length, Q = [], R = [];
          for (var a = 0; a < t; a++) {
            Q.push(trans.map(function (v) { return P[trans[a]][v]; }));
            var rr = new Array(closed.length).fill(0);
            closed.forEach(function (c, ci) { c.states.forEach(function (v) { rr[ci] += P[trans[a]][v]; }); });
            R.push(rr);
          }
          var M = Q.map(function (row, i) { return row.map(function (v, j) { return (i === j ? 1 : 0) - v; }); });
          var N = inverseMatrix(M, '瞬态部分无法求逆，请检查转移矩阵');
          hit = matMul(N, R);
        }
        var L = [];
        for (var i = 0; i < n; i++) {
          var row = new Array(n).fill(0);
          if (clsOf[i] >= 0) row = emb[clsOf[i]].slice();
          else {
            var ti = trans.indexOf(i);
            for (var ci = 0; ci < closed.length; ci++) {
              var h = hit[ti][ci];
              for (var j = 0; j < n; j++) row[j] += h * emb[ci][j];
            }
          }
          L.push(row);
        }
        return 'Cesàro 极限矩阵（行=起始状态）：\n' + matrixText(L);
      }
    });

  /* =====================================================================
   * 15. 混合时间
   * ===================================================================== */
  add('markov-mixing', 'math', '马尔可夫混合时间',
    '不可约非周期链（2–8 个状态）从初始分布到平稳分布的总变差距离首次 ≤ε 的步数，最多迭代 100000 步；首行初始分布，次行 ε（(0,1]），其后每行转移概率行',
    '1,0\n0.01\n0.9,0.1\n0.3,0.7', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length < 4) fail('输入至少 4 行：初始分布、ε、2 行以上转移矩阵');
        var dist = parseDistLine(ls[0], '初始分布'), n = dist.length;
        if (n < 2 || n > 8) fail('混合时间工具支持 2–8 个状态');
        var eps = num(tokens(ls[1], 'ε')[0], 'ε');
        if (tokens(ls[1], 'ε').length !== 1) fail('第二行只填写一个误差 ε');
        if (!(eps > 0 && eps <= 1)) fail('ε 必须在 (0,1] 之间');
        if (ls.length - 2 !== n) fail('转移矩阵应有 ' + n + ' 行，实际 ' + (ls.length - 2) + ' 行');
        var P = parseMarkov(ls.slice(2).join('\n'), n, n);
        requireIrreducible(P, '混合时间要求不可约转移矩阵');
        var classes = communicatingClasses(P);
        var d = periodOfClass(P, classes[0].states);
        if (d !== 1) fail('链的周期为 ' + d + '，分布不收敛，无法定义混合时间（可改用 Cesàro 极限）');
        var pi = stationaryCore(P);
        function tv(v) { var s2 = 0; for (var i = 0; i < n; i++) s2 += Math.abs(v[i] - pi[i]); return s2 / 2; }
        var cur = tv(dist), steps = 0;
        while (cur > eps) {
          if (steps >= 100000) fail('在 100000 步内未达到 ε，请检查链或增大 ε');
          dist = vecMul(dist, P); steps++;
          if (steps % 10 === 0) dist = dist.map(function (v) { return v / dist.reduce(function (a, b) { return a + b; }, 0); });
          cur = tv(dist);
          if (!isFinite(cur)) fail('迭代计算超出可计算范围');
        }
        return '混合步数 n = ' + steps + '；总变差距离 = ' + fmt(cur) + '；平稳分布：' + vecText(pi);
      }
    });

  /* =====================================================================
   * 16. 熵率
   * ===================================================================== */
  add('markov-entropy-rate', 'math', '马尔可夫链熵率',
    '不可约链（2–10 个状态）的熵率 H=−Σ_i π_i Σ_j P_ij·log2(P_ij)（比特/步），同时给出平稳分布；可约链报错',
    '0.9,0.1\n0.2,0.8', {
      '计算': function (s) {
        var P = parseMarkov(s), pi = stationaryDistribution(P), H = 0;
        for (var i = 0; i < P.length; i++) for (var j = 0; j < P.length; j++) {
          if (P[i][j] > 0) H -= pi[i] * P[i][j] * Math.log(P[i][j]) / Math.LN2;
        }
        if (H < 0 && H > -1e-12) H = 0;
        return '熵率 H = ' + fmt(H) + ' 比特/步；平稳分布：' + vecText(pi);
      }
    });

  /* ---------- 隐马尔可夫模型 ---------- */

  function parseHMM(input, maxObs) {
    var ls = linesOf(input);
    if (ls.length < 6) fail('HMM 输入至少 6 行：初始分布、转移矩阵、发射矩阵、观测序列');
    var pi = parseDistLine(ls[0], '初始分布'), m = pi.length;
    if (m < 2 || m > 6) fail('HMM 状态数须为 2–6（由首行初始分布元素个数确定）');
    if (ls.length < 2 * m + 2) fail('HMM 应有 1 行初始分布、' + m + ' 行转移矩阵、' + m + ' 行发射矩阵和 1 行观测序列');
    if (ls.length > 2 * m + 2) fail('HMM 观测序列应写在最后一行，不要附加多余行');
    var P = [], B = [], k = -1;
    for (var i = 0; i < m; i++) {
      var ts = tokens(ls[1 + i], '转移矩阵第 ' + (i + 1) + ' 行');
      if (ts.length !== m) fail('转移矩阵第 ' + (i + 1) + ' 行应有 ' + m + ' 个概率');
      P.push(parseDistTokens(ts, '转移矩阵第 ' + (i + 1) + ' 行'));
    }
    for (i = 0; i < m; i++) {
      var es = tokens(ls[1 + m + i], '发射矩阵第 ' + (i + 1) + ' 行');
      if (k === -1) {
        k = es.length;
        if (k < 2 || k > 10) fail('发射符号数须为 2–10（由发射矩阵每行元素个数确定）');
      } else if (es.length !== k) fail('发射矩阵第 ' + (i + 1) + ' 行应有 ' + k + ' 个概率');
      B.push(parseDistTokens(es, '发射矩阵第 ' + (i + 1) + ' 行'));
    }
    var obsTokens = tokens(ls[1 + 2 * m], '观测序列');
    if (obsTokens.length > maxObs) fail('观测序列长度不能超过 ' + maxObs);
    var obs = obsTokens.map(function (t, idx) {
      var v = integer(t, '观测序列第 ' + (idx + 1) + ' 项', 0, k - 1);
      return v;
    });
    return { m: m, k: k, pi: pi, P: P, B: B, obs: obs };
  }

  function hmmForward(h) {
    var m = h.m, T = h.obs.length, alpha = [], cs = [], logP = 0;
    var a0 = [];
    for (var j = 0; j < m; j++) a0.push(h.pi[j] * h.B[j][h.obs[0]]);
    var c = a0.reduce(function (x, y) { return x + y; }, 0);
    if (!(c > 0)) fail('观测序列在当前 HMM 下概率为 0（首步发射概率为 0）');
    alpha.push(a0.map(function (v) { return v / c; })); cs.push(c); logP += Math.log(c);
    for (var t = 1; t < T; t++) {
      var at = new Array(m).fill(0);
      for (j = 0; j < m; j++) {
        var sum = 0;
        for (var i = 0; i < m; i++) sum += alpha[t - 1][i] * h.P[i][j];
        at[j] = sum * h.B[j][h.obs[t]];
      }
      c = at.reduce(function (x, y) { return x + y; }, 0);
      if (!(c > 0)) fail('观测序列在当前 HMM 下概率为 0（第 ' + (t + 1) + ' 个观测无法生成）');
      alpha.push(at.map(function (v) { return v / c; })); cs.push(c); logP += Math.log(c);
    }
    return { alpha: alpha, c: cs, logP: logP };
  }

  /* =====================================================================
   * 17. HMM 前向概率
   * ===================================================================== */
  add('markov-hmm-forward', 'math', 'HMM 观测序列概率',
    '隐马尔可夫前向算法：首行初始分布（状态 2–6 个），其后 m 行转移矩阵、m 行发射矩阵（每行 2–10 个符号概率），末行观测符号编号（0 起始，1–200 个）',
    '0.6,0.4\n0.7,0.3\n0.4,0.6\n0.1,0.9\n0.8,0.2\n0,1,1', {
      '计算': function (s) {
        var h = parseHMM(s, 200), f = hmmForward(h);
        return 'P(O) = ' + fmt(Math.exp(f.logP)) + '；ln P(O) = ' + fmt(f.logP);
      }
    });

  /* =====================================================================
   * 18. HMM Viterbi
   * ===================================================================== */
  add('markov-hmm-viterbi', 'math', 'HMM 最可能状态路径',
    'Viterbi 算法解码最可能状态路径（对数域，并列取较小编号）：首行初始分布（状态 2–6 个），其后 m 行转移矩阵、m 行发射矩阵（每行 2–10 个符号概率），末行观测编号（0 起始，1–200 个）',
    '0.6,0.4\n0.7,0.3\n0.4,0.6\n0.1,0.9\n0.8,0.2\n0,1,1', {
      '计算': function (s) {
        var h = parseHMM(s, 200), m = h.m, T = h.obs.length;
        var delta = new Array(m).fill(-Infinity), psi = [];
        for (var j = 0; j < m; j++) {
          if (h.pi[j] > 0 && h.B[j][h.obs[0]] > 0) delta[j] = Math.log(h.pi[j]) + Math.log(h.B[j][h.obs[0]]);
        }
        for (var t = 1; t < T; t++) {
          var nd = new Array(m).fill(-Infinity), ps = new Array(m).fill(-1);
          for (j = 0; j < m; j++) {
            if (!(h.B[j][h.obs[t]] > 0)) continue;
            var best = -Infinity, bi = -1;
            for (var i = 0; i < m; i++) {
              if (delta[i] === -Infinity || !(h.P[i][j] > 0)) continue;
              var val = delta[i] + Math.log(h.P[i][j]);
              if (val > best) { best = val; bi = i; }
            }
            if (bi >= 0) { nd[j] = best + Math.log(h.B[j][h.obs[t]]); ps[j] = bi; }
          }
          delta = nd; psi.push(ps);
        }
        var bestJ = -1, bestVal = -Infinity;
        for (j = 0; j < m; j++) if (delta[j] > bestVal) { bestVal = delta[j]; bestJ = j; }
        if (bestJ < 0) fail('观测序列在当前 HMM 下概率为 0，无法解码路径');
        var path = new Array(T), cur = bestJ;
        path[T - 1] = cur;
        for (t = T - 2; t >= 0; t--) { cur = psi[t][cur]; path[t] = cur; }
        return '最可能状态路径：' + path.map(function (x) { return '状态' + (x + 1); }).join('→') + '；对数概率 ln P = ' + fmt(bestVal);
      }
    });

  /* =====================================================================
   * 19. HMM 后验平滑
   * ===================================================================== */
  add('markov-hmm-smooth', 'math', 'HMM 状态后验平滑',
    '前向-后向算法输出每个时刻处于各状态的后验概率 γ_t(i)=P(S_t=i|O)；首行初始分布（状态 2–6 个），其后 m 行转移矩阵、m 行发射矩阵（每行 2–10 个符号概率），末行观测编号（0 起始，1–60 个）',
    '0.6,0.4\n0.7,0.3\n0.4,0.6\n0.1,0.9\n0.8,0.2\n0,1,1', {
      '计算': function (s) {
        var h = parseHMM(s, 60), m = h.m, T = h.obs.length, f = hmmForward(h);
        var beta = new Array(T); beta[T - 1] = new Array(m).fill(1);
        for (var t = T - 2; t >= 0; t--) {
          var bt = new Array(m).fill(0);
          for (var i = 0; i < m; i++) {
            var sum = 0;
            for (var j = 0; j < m; j++) sum += h.P[i][j] * h.B[j][h.obs[t + 1]] * beta[t + 1][j];
            bt[i] = sum / f.c[t + 1];
          }
          beta[t] = bt;
        }
        var out = [];
        for (t = 0; t < T; t++) {
          var g = [], sumG = 0;
          for (i = 0; i < m; i++) { g.push(f.alpha[t][i] * beta[t][i]); sumG += g[i]; }
          if (!(sumG > 0)) fail('后验概率归一化失败，请检查 HMM 参数');
          out.push('t' + (t + 1) + ': [' + g.map(function (v) { return probFmt(v / sumG); }).join(', ') + ']');
        }
        return '各时刻状态后验概率（状态 1…' + m + '）：' + out.join('；');
      }
    });

  /* =====================================================================
   * 20. 生灭链平稳分布
   * ===================================================================== */
  add('markov-birthdeath', 'math', '生灭链平稳分布',
    '状态 0…N（2–10 个状态，N=1–9）：首行 N 个出生率 b_0…b_{N−1}（均>0），次行 N 个死亡率 d_1…d_N（均>0）；按 π_k=π_0·Π(b_i/d_{i+1}) 归一化输出 π_0…π_N',
    '0.5,0.5\n0.2,0.3', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length !== 2) fail('输入须为两行：出生率列表与死亡率列表');
        var b = parseNumbers(ls[0], '出生率'), d = parseNumbers(ls[1], '死亡率');
        if (b.length !== d.length) fail('出生率与死亡率个数必须相同');
        var N = b.length;
        if (N < 1 || N > 9) fail('出生率个数须为 1–9（对应 2–10 个状态）');
        for (var i = 0; i < N; i++) {
          if (!(b[i] > 0)) fail('出生率第 ' + (i + 1) + ' 项必须大于 0');
          if (!(d[i] > 0)) fail('死亡率第 ' + (i + 1) + ' 项必须大于 0');
        }
        var logw = [0];
        for (i = 0; i < N; i++) logw.push(logw[i] + Math.log(b[i] / d[i]));
        var mx = Math.max.apply(null, logw), w = logw.map(function (x) { return Math.exp(x - mx); });
        var sum = w.reduce(function (a, x) { return a + x; }, 0);
        var pi = w.map(function (x) { return x / sum; });
        return '平稳分布 π(状态0…' + N + ')：' + vecText(pi);
      }
    });

  /* =====================================================================
   * 21. 赌徒破产击中概率
   * ===================================================================== */
  add('markov-gambler-prob', 'math', '赌徒破产击中概率',
    '带漂移随机游走：每步以概率 p 上移 1、否则下移 1，在 0 与 N 两壁间从 i 出发先到 N（而非 0）的概率；输入 p,i,N，p∈[0,1]，N 为 2–100000 整数，0≤i≤N',
    '0.5,3,10', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：p,i,N');
        var p = v[0], i = v[1], N = v[2];
        if (!(p >= 0 && p <= 1)) fail('概率 p 必须在 0 到 1 之间');
        if (!Number.isInteger(i) || i < 0 || i > 100000) fail('起始位置 i 必须是 0–100000 的整数');
        if (!Number.isInteger(N) || N < 2 || N > 100000) fail('上界 N 必须是 2–100000 的整数');
        var pUp;
        if (i === 0) pUp = 0;
        else if (i === N) pUp = 1;
        else if (i > N) fail('起始位置 i 不能大于 N');
        else if (p === 0) pUp = 0;
        else if (p === 1) pUp = 1;
        else if (Math.abs(p - 0.5) < 1e-15) pUp = i / N;
        else if (p > 0.5) {
          // r=(1−p)/p<1，P=(1−r^i)/(1−r^N)=expm1(i·ln r)/expm1(N·ln r)
          var lr = Math.log((1 - p) / p);
          pUp = Math.expm1(i * lr) / Math.expm1(N * lr);
        } else {
          // s=p/(1−p)<1，P=(s^(N−i)−s^N)/(1−s^N)
          var ls = Math.log(p / (1 - p));
          pUp = (Math.expm1((N - i) * ls) - Math.expm1(N * ls)) / (-Math.expm1(N * ls));
        }
        return '先到达上界 ' + N + ' 的概率 = ' + probFmt(pUp);
      }
    });

  /* =====================================================================
   * 22. 赌徒破产期望时长
   * ===================================================================== */
  add('markov-gambler-time', 'math', '赌徒破产期望时长',
    '带漂移随机游走（上移概率 p、下移概率 1−p）从 i 出发首次到达 0 或 N 的期望步数；输入 p,i,N，N 为 2–100000 整数，0≤i≤N',
    '0.5,3,10', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：p,i,N');
        var p = v[0], i = v[1], N = v[2];
        if (!(p >= 0 && p <= 1)) fail('概率 p 必须在 0 到 1 之间');
        if (!Number.isInteger(i) || i < 0 || i > 100000) fail('起始位置 i 必须是 0–100000 的整数');
        if (!Number.isInteger(N) || N < 2 || N > 100000) fail('上界 N 必须是 2–100000 的整数');
        if (i > N) fail('起始位置 i 不能大于 N');
        var E;
        if (i === 0 || i === N) E = 0;
        else if (p === 0) E = i;
        else if (p === 1) E = N - i;
        else if (Math.abs(p - 0.5) < 1e-15) E = i * (N - i);
        else {
          var pUp;
          if (p > 0.5) {
            var lr = Math.log((1 - p) / p);
            pUp = Math.expm1(i * lr) / Math.expm1(N * lr);
          } else {
            var ls = Math.log(p / (1 - p));
            pUp = (Math.expm1((N - i) * ls) - Math.expm1(N * ls)) / (-Math.expm1(N * ls));
          }
          E = (i - N * pUp) / (1 - 2 * p);
        }
        if (!(E >= 0) || !isFinite(E)) fail('期望时长超出可计算范围，请减小 N 或调整 p');
        return '期望吸收步数 = ' + fmt(E);
      }
    });

  /* =====================================================================
   * 23. 随机游走反射原理
   * ===================================================================== */
  add('markov-reflection', 'math', '随机游走反射原理',
    '对称简单随机游走（每步 ±1 等概率）：P(max_{0≤k≤n} S_k ≥ a) = P(S_n≥a)+P(S_n>a)，a≥1 整数，n 为 1–5000 整数',
    '10,3', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 2) fail('需要 2 个数字：步数 n, 上界 a');
        var n = v[0], a = v[1];
        if (!Number.isInteger(n) || n < 1 || n > 5000) fail('步数 n 必须是 1–5000 的整数');
        if (!Number.isInteger(a) || a < 1) fail('上界 a 必须是正整数');
        if (a > n) return 'n = ' + n + '，a = ' + a + ' 时最大值至少为 ' + a + ' 的概率 = 0';
        var k1 = Math.ceil((n + a) / 2), k2 = Math.floor((n + a) / 2) + 1;
        var p = binomTailHalf(n, k1) + binomTailHalf(n, k2);
        return 'n = ' + n + '，a = ' + a + ' 时 P(max S_k ≥ a) = ' + probFmt(p);
      }
    });

  /* =====================================================================
   * 24. 泊松过程第 k 次到达
   * ===================================================================== */
  add('markov-poisson-kth', 'math', '泊松过程第 k 次到达',
    '齐次泊松过程（速率 λ>0）第 k 次到达时刻 T_k：P(T_k≤t)=P(N(t)≥k)；输入 λ,t,k（k 为 1–1000 整数），要求 λ·t≤500，t>0',
    '2,1.5,3', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：λ,t,k');
        var lambda = v[0], t = v[1], k = v[2];
        if (!(lambda > 0)) fail('速率 λ 必须大于 0');
        if (!(t > 0)) fail('时间 t 必须大于 0');
        if (!Number.isInteger(k) || k < 1 || k > 1000) fail('到达次数 k 必须是 1–1000 的整数');
        var mu = lambda * t;
        if (!(mu <= 500)) fail('λ×t 不能超过 500（离线计算限制）');
        var cdf = 0, j;
        for (j = 0; j < k; j++) cdf += poissonPmf(mu, j);
        cdf = Math.min(1, Math.max(0, cdf));
        var pLe = 1 - cdf;
        return 'λt = ' + fmt(mu) + '；P(T_' + k + ' ≤ ' + fmt(t) + ') = ' + probFmt(pLe) + '；P(T_' + k + ' > ' + fmt(t) + ') = ' + probFmt(cdf) + '；E[T_' + k + '] = ' + fmt(k / lambda);
      }
    });

  /* =====================================================================
   * 25. 泊松过程条件分布
   * ===================================================================== */
  add('markov-poisson-cond', 'math', '泊松过程条件分布',
    '条件于 N(T)=n，求 [0,t] 内到达数 N(t) 的分布：N(t)|N(T)=n ~ 二项分布 Bin(n,t/T)；输入 T,t,n,k，T>0，0≤t≤T，n 为 0–5000 整数，0≤k≤n',
    '10,3,5,2', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 4) fail('需要 4 个数字：T,t,n,k');
        var T = v[0], t = v[1], n = v[2], k = v[3];
        if (!(T > 0)) fail('总时长 T 必须大于 0');
        if (!(t >= 0 && t <= T)) fail('时刻 t 必须满足 0 ≤ t ≤ T');
        if (!Number.isInteger(n) || n < 0 || n > 5000) fail('总次数 n 必须是 0–5000 的整数');
        if (!Number.isInteger(k) || k < 0 || k > n) fail('到达数 k 必须是 0–n 的整数');
        var p, prob;
        if (t === 0) prob = k === 0 ? 1 : 0;
        else if (t === T) prob = k === n ? 1 : 0;
        else {
          p = t / T;
          var logp = logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log(1 - p);
          prob = Math.exp(logp);
        }
        return 'P(N(' + fmt(t) + ') = ' + k + ' | N(' + fmt(T) + ') = ' + n + ') = ' + probFmt(prob) + '；条件均值 = ' + fmt(n * t / T);
      }
    });

  /* =====================================================================
   * 26. 非齐次泊松计数概率
   * ===================================================================== */
  add('markov-poisson-nh', 'math', '非齐次泊松计数概率',
    '强度 λ(t)=a+b·t（a,b≥0 且不同时为 0）在 [0,T] 上计数 N(T)：累积强度 m=aT+bT²/2，输出 P(N=k) 与 P(N≤k)；输入 a,b,T,k，要求 0<m≤500，k 为 0–5000 整数',
    '2,1,3,5', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 4) fail('需要 4 个数字：a,b,T,k');
        var a = v[0], b = v[1], T = v[2], k = v[3];
        if (a < 0 || b < 0) fail('强度系数 a、b 不能为负数');
        if (a === 0 && b === 0) fail('强度系数 a、b 不能同时为 0');
        if (!(T > 0)) fail('时长 T 必须大于 0');
        if (!Number.isInteger(k) || k < 0 || k > 5000) fail('计数 k 必须是 0–5000 的整数');
        var m = a * T + b * T * T / 2;
        if (!(m > 0) || m > 500) fail('累积强度 m 必须满足 0 < m ≤ 500（离线计算限制）');
        var pk = poissonPmf(m, k), cdf = 0;
        for (var j = 0; j <= k; j++) cdf += poissonPmf(m, j);
        return '累积强度 m = ' + fmt(m) + '；P(N = ' + k + ') = ' + probFmt(pk) + '；P(N ≤ ' + k + ') = ' + probFmt(Math.min(1, cdf));
      }
    });

  /* =====================================================================
   * 27. 复合泊松均值方差
   * ===================================================================== */
  add('markov-compound-poisson', 'math', '复合泊松均值方差',
    '复合泊松 S=Σ_{i=1}^{N} C_i，N~Poisson(λ)，单次额度 C 均值 m_c、标准差 s_c：E[S]=λm_c，Var(S)=λ(m_c²+s_c²)；输入 λ,m_c,s_c',
    '3,100,20', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：λ,m_c,s_c');
        var lambda = v[0], mc = v[1], sc = v[2];
        if (!(lambda > 0)) fail('强度 λ 必须大于 0');
        if (!(mc >= 0)) fail('单次额度均值 m_c 不能为负数');
        if (!(sc >= 0)) fail('单次额度标准差 s_c 不能为负数');
        if (lambda > 1e9 || mc > 1e9 || sc > 1e9) fail('参数过大，超出离线计算限制（上限 1e9）');
        var mean = lambda * mc, variance = lambda * (mc * mc + sc * sc);
        return 'E[S] = ' + fmt(mean) + '；Var(S) = ' + fmt(variance) + '；标准差 = ' + fmt(Math.sqrt(variance));
      }
    });

  /* =====================================================================
   * 28. 更新报酬长期平均
   * ===================================================================== */
  add('markov-renewal-reward', 'math', '更新报酬长期平均',
    '更新报酬定理：周期长度 L>0 与周期报酬 R 逐项配对，长期平均报酬率 = E[R]/E[L]；首行周期长度（逗号分隔，1–1000 项），次行同长度报酬，可含负数',
    '2,5,3\n10,40,15', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length !== 2) fail('输入须为两行：周期长度列表与周期报酬列表');
        var L = parseNumbers(ls[0], '周期长度'), R = parseNumbers(ls[1], '周期报酬');
        if (L.length !== R.length) fail('周期长度与报酬的项数必须相同');
        if (L.length < 1 || L.length > 1000) fail('配对项数须为 1–1000');
        var sumL = 0, sumR = 0;
        for (var i = 0; i < L.length; i++) {
          if (!(L[i] > 0)) fail('周期长度第 ' + (i + 1) + ' 项必须大于 0');
          sumL += L[i]; sumR += R[i];
        }
        var meanL = sumL / L.length, meanR = sumR / R.length;
        return 'E[L] = ' + fmt(meanL) + '；E[R] = ' + fmt(meanR) + '；长期平均报酬率 = ' + fmt(meanR / meanL);
      }
    });

  /* =====================================================================
   * 29. 更新计数渐近估计
   * ===================================================================== */
  add('markov-renewal-count', 'math', '更新计数渐近估计',
    '连续时间更新过程长期近似：E[N(t)] ≈ t/μ + (CV²−1)/2，更新速率 = 1/μ；输入 t,μ,CV，要求 t≥μ>0、CV≥0；仅适用于 t 远大于 μ 的长期近似',
    '100,10,0.5', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：t,μ,CV');
        var t = v[0], mu = v[1], cv = v[2];
        if (!(mu > 0)) fail('平均间隔 μ 必须大于 0');
        if (!(t > 0)) fail('时间 t 必须大于 0');
        if (!(cv >= 0)) fail('变异系数 CV 不能为负数');
        if (t < mu) fail('t 必须不小于 μ，否则长期近似不适用');
        var en = t / mu + (cv * cv - 1) / 2;
        return '更新速率 = ' + fmt(1 / mu) + '；E[N(t)] 渐近近似 = ' + fmt(en) + '（长期近似，t 越大越准确）';
      }
    });

  /* =====================================================================
   * 30. 分枝过程灭绝概率
   * ===================================================================== */
  add('markov-branching-extinct', 'math', '分枝过程灭绝概率',
    'Galton–Watson 分枝过程：输入后代分布 p_0,p_1,…,p_d（2–51 项，非负和为 1，d≤50）；由灭绝概率方程 q=f(q) 求最小根；没有零后代的可能时 q=0，否则平均后代数≤1 时 q=1',
    '0.1,0.3,0.6', {
      '计算': function (s) {
        var p = parseDistLine(s, '后代分布'), mean = 0, q;
        for (var k = 0; k < p.length; k++) mean += k * p[k];
        if (p[0] === 0) q = 0;
        else if (mean <= 1) q = 1;
        else {
          // 消去已知根 1，避免接近临界时 f(x)-x 丢失精度。
          var lo = 0, hi = 1;
          for (var it = 0; it < 100; it++) {
            var x = (lo + hi) / 2, tail = 0, sum = 0;
            for (var j = p.length - 1; j >= 2; j--) {
              tail += p[j];
              sum = (sum + tail) * x;
            }
            if (sum < p[0]) lo = x; else hi = x;
          }
          q = (lo + hi) / 2;
        }
        return '平均后代数 m = ' + fmt(mean) + '；最终灭绝概率 q = ' + probFmt(q) + '；永不灭绝概率 = ' + probFmt(1 - q);
      }
    });

  /* =====================================================================
   * 31. 分枝过程第 n 代
   * ===================================================================== */
  add('markov-branching-gen', 'math', '分枝过程第 n 代',
    'Galton–Watson 分枝过程：首行后代分布 p_0,…,p_d（2–51 项，和为 1），次行代数 n（1–10000 整数）；输出第 n 代期望规模、方差及 n 代内灭绝概率 P(Z_n=0)',
    '0.1,0.3,0.6\n10', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length !== 2) fail('输入须为两行：后一行代分布，次行代数 n');
        var p = parseDistLine(ls[0], '后代分布');
        var n = integer(ls[1], '代数 n', 1, 10000);
        var mean = 0, m2 = 0;
        for (var k = 0; k < p.length; k++) { mean += k * p[k]; m2 += k * k * p[k]; }
        var sigma2 = Math.max(0, m2 - mean * mean);
        var E = Math.pow(mean, n);
        if (!isFinite(E)) fail('第 n 代期望规模超出可计算范围，请减小 n 或平均后代数');
        var V;
        if (Math.abs(mean - 1) < 1e-12) V = n * sigma2;
        else if (mean === 0) V = 0;
        else if (sigma2 === 0) V = 0;
        else {
          V = sigma2 * Math.pow(mean, n - 1) * (E - 1) / (mean - 1);
        }
        if (!isFinite(V)) fail('第 n 代方差超出可计算范围，请减小 n 或平均后代数');
        if (V < 0 && V > -1e-9) V = 0;
        var q = 0;
        for (var gen = 0; gen < n; gen++) {
          var nxt = 0, pk = 1;
          for (var j = 0; j < p.length; j++) { nxt += p[j] * pk; pk *= q; }
          if (Math.abs(nxt - q) < 1e-15) { q = nxt; if (q > 1 - 1e-15) break; } else q = nxt;
        }
        q = Math.min(1, Math.max(0, q));
        return '第 ' + n + ' 代期望规模 E[Z_n] = ' + fmt(E) + '；方差 = ' + fmt(V) + '；n 代内灭绝概率 P(Z_n=0) = ' + probFmt(q);
      }
    });

  /* =====================================================================
   * 32. Moran 过程固定概率
   * ===================================================================== */
  add('markov-moran', 'math', '莫兰过程固定概率',
    'Moran 生灭过程：种群 N（2–100000 整数）、初始突变体 i（0–N 整数）、相对适应度 r∈[1e-6,1e6]；固定概率 r≠1 时为 (1−r^(−i))/(1−r^(−N))，r=1 时为 i/N',
    '10,3,1.2', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：N,i,r');
        var N = v[0], i = v[1], r = v[2];
        if (!Number.isInteger(N) || N < 2 || N > 100000) fail('种群规模 N 必须是 2–100000 的整数');
        if (!Number.isInteger(i) || i < 0 || i > N) fail('初始突变体数 i 必须是 0–N 的整数');
        if (!(r > 0) || !isFinite(r)) fail('相对适应度 r 必须大于 0');
        if (r > 1e6 || r < 1e-6) fail('相对适应度 r 须在 1e-6 到 1e6 之间');
        var P;
        if (i === 0) P = 0;
        else if (i === N) P = 1;
        else if (Math.abs(r - 1) < 1e-12) P = i / N;
        else if (r > 1) {
          // P=(1−r^(−i))/(1−r^(−N))，r>1 时 r^(−k)=e^(−k·ln r) 不溢出
          var lr = Math.log(r);
          P = -Math.expm1(-i * lr) / -Math.expm1(-N * lr);
        } else {
          // r<1：令 s=−ln r>0，分子分母同乘 r^N=e^(−N·s) 避免 e^(i·s) 溢出
          var ls = -Math.log(r);
          P = (Math.expm1(-(N - i) * ls) - Math.expm1(-N * ls)) / (-Math.expm1(-N * ls));
        }
        return '突变体固定概率 = ' + probFmt(P) + '；丢失概率 = ' + probFmt(1 - P);
      }
    });

  /* =====================================================================
   * 33. 优惠券收集
   * ===================================================================== */
  add('markov-coupon', 'math', '优惠券收集期望',
    '等概率收集 n 种优惠券（1–100000 整数）：集齐期望次数 E=n·H_n，方差 Var=n²·Σ1/k²−n·H_n，输出 E 与标准差',
    '10', {
      '计算': function (s) {
        var ts = tokens(s, '优惠券种类数');
        if (ts.length !== 1) fail('只需输入一个整数 n');
        var n = integer(ts[0], '优惠券种类数 n', 1, 100000);
        var H1 = 0, H2 = 0;
        for (var k = 1; k <= n; k++) { H1 += 1 / k; H2 += 1 / (k * k); }
        var E = n * H1, V = n * n * H2 - n * H1;
        if (V < 0 && V > -1e-9) V = 0;
        return 'n = ' + n + '；集齐期望次数 = ' + fmt(E) + '；方差 = ' + fmt(V) + '；标准差 = ' + fmt(Math.sqrt(V));
      }
    });

  /* =====================================================================
   * 34. 波利亚坛子
   * ===================================================================== */
  add('markov-polya', 'math', '波利亚坛子期望与方差',
    '初始 r 个红球、b 个蓝球，每次摸出后放回并加 1 个同色球：n 次后红球数期望 r+n·r/T，方差 n·r·b·(T+n)/(T²(T+1))；输入整数 r,b,n（r,b≥1，n 为 0–100000，T=r+b≤1e6）',
    '2,3,5', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 3) fail('需要 3 个数字：r,b,n');
        var r = v[0], b = v[1], n = v[2];
        if (!Number.isInteger(r) || r < 1 || r > 1e6) fail('红球数 r 必须是 1–1000000 的整数');
        if (!Number.isInteger(b) || b < 1 || b > 1e6) fail('蓝球数 b 必须是 1–1000000 的整数');
        if (r + b > 1e6) fail('初始总球数 r+b 不能超过 1000000');
        if (!Number.isInteger(n) || n < 0 || n > 100000) fail('抽取次数 n 必须是 0–100000 的整数');
        var T = r + b, E = r + n * r / T, V = n * r * b * (T + n) / (T * T * (T + 1));
        return 'n 次后红球期望 = ' + fmt(E) + '；方差 = ' + fmt(V) + '；期望红球占比 = ' + fmt(r / T);
      }
    });

  /* =====================================================================
   * 35. 漂移布朗运动击中概率
   * ===================================================================== */
  add('markov-brownian-hit', 'math', '漂移布朗运动击中概率',
    'X_t=x0+μt+σW_t（σ>0）从 x0∈(a,b) 出发先击中上界 b 而非下界 a 的概率；输入 μ,σ,a,b,x0（逗号分隔）；μ=0 时退化为 (x0−a)/(b−a)',
    '0.2,1,0,2,1', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 5) fail('需要 5 个数字：μ,σ,a,b,x0');
        var mu = v[0], sigma = v[1], a = v[2], b = v[3], x0 = v[4];
        if (!(sigma > 0)) fail('波动率 σ 必须大于 0');
        if (!(a < x0 && x0 < b)) fail('必须满足 a < x0 < b');
        var d1 = x0 - a, d2 = b - a, p;
        if (Math.abs(mu) < 1e-300) p = d1 / d2;
        else {
          var k = 2 * mu / (sigma * sigma);
          if (Math.abs(k * d2) < 1e-8) p = d1 / d2;
          else if (mu > 0) p = -Math.expm1(-k * d1) / -Math.expm1(-k * d2);
          else {
            var kk = -k;
            if (kk * d2 > 700) p = Math.exp(-kk * (b - x0)) * (-Math.expm1(-kk * d1)) / (1 - Math.exp(-kk * d2));
            else p = (Math.exp(kk * d1) - 1) / (Math.exp(kk * d2) - 1);
          }
        }
        return '先击中上界 b 的概率 = ' + probFmt(p) + '；先击中下界 a 的概率 = ' + probFmt(1 - p);
      }
    });

  /* =====================================================================
   * 36. 布朗运动区间期望退出时间
   * ===================================================================== */
  add('markov-brownian-exit', 'math', '漂移布朗运动退出时间',
    'X_t=x0+μt+σW_t（σ>0）从 x0∈(a,b) 出发首次离开 (a,b) 的期望时间；输入 μ,σ,a,b,x0；μ=0 时恰为 (x0−a)(b−x0)/σ²',
    '0,1,0,2,1', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 5) fail('需要 5 个数字：μ,σ,a,b,x0');
        var mu = v[0], sigma = v[1], a = v[2], b = v[3], x0 = v[4];
        if (!(sigma > 0)) fail('波动率 σ 必须大于 0');
        if (!(a < x0 && x0 < b)) fail('必须满足 a < x0 < b');
        var y = x0 - a, L = b - a, u;
        function f(z) { return Math.abs(z) < 1e-7 ? 1 - z / 2 + z * z / 6 - z * z * z / 24 : -Math.expm1(-z) / z; }
        if (Math.abs(mu) < 1e-300) u = y * (L - y) / (sigma * sigma);
        else {
          var k = 2 * mu / (sigma * sigma), z = k * L;
          if (Math.abs(z) < 1e-4) {
            if (Math.abs(z) < 1e-12) u = y * (L - y) / (sigma * sigma);
            else {
              var aa = k * y, bb = k * L, diff = 0, pa = 1, pb = 1, fact = 1;
              for (var m = 1; m <= 14; m++) {
                pa *= -aa; pb *= -bb; fact *= (m + 1);
                diff += (pa - pb) / fact;
              }
              u = 2 * y / (sigma * sigma) * (diff / (k * f(bb)));
            }
          } else {
            u = (y / mu) * (f(k * y) / f(k * L) - 1);
          }
        }
        if (!(u >= 0) || !isFinite(u)) fail('期望退出时间超出可计算范围或为负，请调整参数');
        return '期望退出时间 = ' + fmt(u);
      }
    });

  /* =====================================================================
   * 37. 几何布朗运动终值
   * ===================================================================== */
  add('markov-gbm', 'math', '几何布朗运动终值',
    'dS/S=μdt+σdW：输入 S0,μ,σ,T,L,U（S0>0，σ>0，T>0，0≤L<U）；输出 E[S_T]、中位数 S0·e^((μ−σ²/2)T) 与 P(L<S_T<U)',
    '100,0.05,0.2,1,90,120', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 6) fail('需要 6 个数字：S0,μ,σ,T,L,U');
        var S0 = v[0], mu = v[1], sigma = v[2], T = v[3], L = v[4], U = v[5];
        if (!(S0 > 0)) fail('初始价格 S0 必须大于 0');
        if (!(sigma > 0)) fail('波动率 σ 必须大于 0');
        if (!(T > 0)) fail('期限 T 必须大于 0');
        if (!(L >= 0 && L < U)) fail('价格区间必须满足 0 ≤ L < U');
        var drift = (mu - sigma * sigma / 2) * T, vol = sigma * Math.sqrt(T);
        var mean = S0 * Math.exp(mu * T), median = S0 * Math.exp(drift);
        if (!isFinite(mean) || !isFinite(median)) fail('指数项溢出，请减小 μ、σ 或 T');
        var b = S0 * Math.exp(drift), p;
        if (!(b > 0)) fail('中位数溢出，请调整参数');
        var zU = (Math.log(b / U)) / vol;
        var zL = (L <= 0) ? Infinity : Math.log(b / L) / vol;
        // P(L<S_T<U)=Φ((ln(U/S0)-drift)/vol)-Φ((ln(L/S0)-drift)/vol)
        p = (1 - normCdf(zU)) - (L <= 0 ? 0 : 1 - normCdf(zL));
        // 等价：Φ(-zU) - Φ(-zL)；用 Φ 计算上尾更稳
        var p2 = normCdf(-zU) - (L <= 0 ? 0 : normCdf(-zL));
        p = Math.min(1, Math.max(0, p2));
        return 'E[S_T] = ' + fmt(mean) + '；中位数 = ' + fmt(median) + '；P(' + fmt(L) + ' < S_T < ' + fmt(U) + ') = ' + probFmt(p);
      }
    });

  /* =====================================================================
   * 38. OU 过程
   * ===================================================================== */
  add('markov-ou', 'math', '奥恩斯坦-乌伦贝克过程',
    'dX=θ(μ−X)dt+σdW：输入 x0,μ,θ,σ,t（θ>0，σ>0，t≥0）；E[X_t]=μ+(x0−μ)e^(−θt)，Var=σ²(1−e^(−2θt))/(2θ)',
    '1,0,2,0.5,1', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 5) fail('需要 5 个数字：x0,μ,θ,σ,t');
        var x0 = v[0], mu = v[1], theta = v[2], sigma = v[3], t = v[4];
        if (!(theta > 0)) fail('回归速度 θ 必须大于 0');
        if (!(sigma > 0)) fail('波动率 σ 必须大于 0');
        if (!(t >= 0)) fail('时间 t 不能为负数');
        var e = Math.exp(-theta * t), E = mu + (x0 - mu) * e, V = sigma * sigma * (1 - Math.exp(-2 * theta * t)) / (2 * theta);
        return 'E[X_t] = ' + fmt(E) + '；Var(X_t) = ' + fmt(V) + '；标准差 = ' + fmt(Math.sqrt(Math.max(0, V)));
      }
    });

  /* =====================================================================
   * 39. M/M/∞ 瞬态
   * ===================================================================== */
  add('markov-mm-inf-transient', 'math', 'M/M/∞ 瞬态分布',
    'M/M/∞ 排队系统 t 时刻队长的瞬态分布（初始为空）：到达率 λ>0、单台服务率 μ>0、时长 t≥0、队长 k（0–10000 整数）；m(t)=λ/μ·(1−e^(−μt))，N(t)~Poisson(m(t))；要求 m(t)≤10000',
    '2,1,1,2', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 4) fail('需要 4 个数字：λ,μ,t,k');
        var lambda = v[0], mu = v[1], t = v[2], k = v[3];
        if (!(lambda > 0)) fail('到达率 λ 必须大于 0');
        if (!(mu > 0)) fail('服务率 μ 必须大于 0');
        if (!(t >= 0)) fail('时长 t 不能为负数');
        if (!Number.isInteger(k) || k < 0 || k > 10000) fail('队长 k 必须是 0–10000 的整数');
        var m = lambda / mu * (-Math.expm1(-mu * t));
        if (!(m <= 10000)) fail('t 时刻平均队长 m(t) 超过 10000，超出离线计算限制');
        var p0 = Math.exp(-m), pk = poissonPmf(m, k);
        return 'm(t) = ' + fmt(m) + '；P(N(t)=0) = ' + probFmt(p0) + '；P(N(t)=' + k + ') = ' + probFmt(pk);
      }
    });

  /* =====================================================================
   * 40. 连续成功等待期望
   * ===================================================================== */
  add('markov-run-wait', 'math', '连续成功等待期望',
    '独立伯努利试验（成功概率 p∈(0,1]，成功次数上限 1000）：首次出现连续 k 次成功的期望试验次数 = (1−p^k)/((1−p)p^k)，p=1 时为 k',
    '0.5,2', {
      '计算': function (s) {
        var v = parseNumbers(s, '参数');
        if (v.length !== 2) fail('需要 2 个数字：p,k');
        var p = v[0], k = v[1];
        if (!(p > 0 && p <= 1)) fail('成功概率 p 必须在 (0,1] 之间');
        if (!Number.isInteger(k) || k < 1 || k > 1000) fail('连续成功次数 k 必须是 1–1000 的整数');
        var E;
        if (p === 1) E = k;
        else {
          var pk = Math.pow(p, k);
          if (!(pk > 0)) fail('p^k 下溢，期望等待次数超出可计算范围');
          E = (1 - pk) / ((1 - p) * pk);
        }
        if (!isFinite(E)) fail('期望等待次数超出可计算范围');
        return '连续 ' + k + ' 次成功的期望试验次数 = ' + fmt(E);
      }
    });

  /* ---------- 正态分布辅助（GBM 用） ---------- */

  function gammaincQ(a, x) {
    if (x <= 0) return 1;
    if (x < a + 1) {
      var ap = a, sum = 1 / a, del = sum;
      for (var n = 1; n <= 10000; n++) {
        ap += 1; del *= x / ap; sum += del;
        if (Math.abs(del) < Math.abs(sum) * 1e-15) break;
      }
      var p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
      return Math.max(0, Math.min(1, 1 - p));
    }
    var FPMIN = 1e-300, b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d;
    for (var i = 1; i <= 10000; i++) {
      var an = -i * (i - a);
      b += 2; d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d; var del2 = d * c; h *= del2;
      if (Math.abs(del2 - 1) < 1e-15) break;
    }
    var q = Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
    return Math.max(0, Math.min(1, q));
  }

  function normCdf(z) {
    if (z === 0) return 0.5;
    var q = 0.5 * gammaincQ(0.5, z * z / 2);
    return z > 0 ? 1 - q : q;
  }

  /* ---------- Node 自测（node markov.js） ---------- */

  function selfTest() {
    var passed = 0, failed = 0, ids = Object.keys(collected);

    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id].actions['计算'](input);
    }
    function pass() { passed++; }
    function bad(msg) { failed++; console.error('失败 ' + msg); }
    function expect(id, input, expected) {
      try {
        var actual = run(id, input);
        if (expected instanceof RegExp ? expected.test(actual) : actual === expected) pass();
        else bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：期望 ' + expected + '，实际 ' + actual);
      } catch (e) { bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：意外抛错 ' + e.message); }
    }
    function expectClose(id, input, re, value, tol) {
      try {
        var actual = run(id, input);
        var m = actual.match(re);
        if (!m) { bad(id + '：输出格式不符 ' + actual); return; }
        var got = Number(m[1]);
        if (Math.abs(got - value) <= tol) pass();
        else bad(id + '：期望约 ' + value + '，实际 ' + got + '（' + actual + '）');
      } catch (e) { bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：意外抛错 ' + e.message); }
    }
    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：应当抛错但没有');
      } catch (e) {
        if (e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message))) pass();
        else bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：错误信息不符合预期 ' + (e && e.message));
      }
    }

    if (ids.length === 40) pass(); else bad('应注册 40 个工具，实际 ' + ids.length);
    ids.forEach(function (id) {
      var tool = collected[id];
      if (tool.cat === 'math' && tool.name && tool.desc && tool.sample && Object.keys(tool.actions).length === 1) pass();
      else bad(id + ' 元信息不完整');
      try {
        var out = run(id, tool.sample);
        if (typeof out === 'string' && out.trim() && !/NaN|Infinity|undefined/.test(out)) pass();
        else bad(id + ' 示例输出异常：' + out);
      } catch (e) { bad(id + ' 示例抛错：' + e.message); }
    });

    // 1 校验
    expect('markov-check', '0.8,0.2\n0.3,0.7', /有效转移矩阵：2 个状态/);
    expectThrow('markov-check', '0.5,0.4\n0.2,0.8', /行之和|应为 1/);
    expectThrow('markov-check', '1.2,-0.2\n0,1', /负数/);
    expectThrow('markov-check', '1,0', /2–10 阶/);
    // 2 n 步
    expect('markov-nstep', '0\n0.7,0.3\n0.4,0.6', '1\t0\n0\t1');
    expectClose('markov-nstep', '2\n0.7,0.3\n0.4,0.6', /^([\d.]+)\t/, 0.61, 1e-12);
    expectThrow('markov-nstep', '-1\n0.5,0.5\n0.5,0.5', /步数 n/);
    expectThrow('markov-nstep', '1000001\n0.5,0.5\n0.5,0.5', /步数 n/);
    // 3 演化
    expect('markov-evolve', '2\n1,0\n0.7,0.3\n0.4,0.6', 'n = 2 步后分布：0.61, 0.39');
    expectThrow('markov-evolve', '2\n0.5,0.2\n0.7,0.3\n0.4,0.6', /初始分布.*之和必须为 1/);
    // 4 平稳
    expect('markov-stationary', '0.8,0.2\n0.3,0.7', '平稳分布 π：0.6, 0.4');
    expectThrow('markov-stationary', '1,0\n0,1', /不可约/);
    // 5 类
    expect('markov-classes', '1,0\n0.5,0.5', /共 2 个通信类.*\{1\}（常返闭类）.*\{2\}（瞬态）|共 2 个通信类/);
    // 6 周期
    expect('markov-period', '0,1\n1,0', /状态1：周期 2；状态2：周期 2；不可约链周期 = 2/);
    expect('markov-period', '0.5,0.5\n0.25,0.75', /不可约链周期 = 1/);
    // 7 可逆
    expect('markov-reversible', '0,1,0,0\n0,0,1,0\n0,0,0,1\n1,0,0,0', /可逆）：否/);
    // 8 吸收概率
    expect('markov-absorb-prob', '0,0.5,0.5\n0,1,0\n0,0,1', '瞬态 1 → 吸收态 [2,3]：0.5, 0.5');
    expectThrow('markov-absorb-prob', '0.5,0.5\n0.5,0.5', /没有吸收态/);
    // 9 吸收时间
    expect('markov-absorb-time', '0.5,0.5,0\n0,1,0\n0,0,1', '期望吸收时间：状态 1：2 步');
    // 10 基本矩阵
    expect('markov-fundamental', '0.5,0.5,0\n0,1,0\n0,0,1', '瞬态顺序：1\n2');
    // 11 有限步首达
    expect('markov-hit-prob', '2,2\n0.5,0,0.5\n0,1,0\n0,1,0', '目标状态 2，2 步内命中概率：从状态 1：0.5；从状态 2：1；从状态 3：1');
    expectThrow('markov-hit-prob', '5,1\n0.5,0.5,0\n0,1,0\n0,0,1', /目标状态 j 超出/);
    // 12 首达时间
    expect('markov-hit-time', '0.8,0.2\n0.3,0.7', '平均首达时间矩阵（行=起点，列=终点）：\n1.66666666667\t5\n3.33333333333\t2.5');
    // 13 Kemeny
    expectClose('markov-kemeny', '0.8,0.2\n0.3,0.7', /K = ([\d.]+)/, 3, 1e-8);
    // 14 Cesaro
    expect('markov-cesaro', '0.5,0.5,0,0\n0.5,0.5,0,0\n0.2,0.3,0.4,0.1\n0,0,0,1', /0\.416666666667\t0\.416666666667\t0\t0\.166666666667/);
    // 15 混合
    expect('markov-mixing', '1,0\n0.01\n0.9,0.1\n0.3,0.7', /混合步数 n = 7/);
    expectThrow('markov-mixing', '1,0\n0.01\n0,1\n1,0', /周期/);
    // 16 熵率
    expectClose('markov-entropy-rate', '0.9,0.1\n0.2,0.8', /H = ([\d.]+)/, 0.553306427355, 1e-8);
    // 17-19 HMM
    var hmm = '0.6,0.4\n0.7,0.3\n0.4,0.6\n0.1,0.9\n0.8,0.2\n0,1,1';
    expectClose('markov-hmm-forward', hmm, /P\(O\) = ([\d.]+)/, 0.12573, 1e-9);
    expectClose('markov-hmm-forward', hmm, /ln P\(O\) = (-?[\d.]+)/, Math.log(0.12573), 1e-8);
    expect('markov-hmm-viterbi', hmm, /最可能状态路径：状态2→状态1→状态1/);
    expect('markov-hmm-smooth', '1,0\n1,0\n0,1\n1,0\n0,1\n0', /t1: \[1, 0\]/);
    expectThrow('markov-hmm-forward', '0.5,0.5\n1,0\n0,1\n1,0\n1,0\n1', /概率为 0/);
    // 20 生灭
    expect('markov-birthdeath', '0.5,0.5\n0.2,0.3', '平稳分布 π(状态0…2)：0.130434782609, 0.326086956522, 0.54347826087');
    // 21-22 赌徒
    expect('markov-gambler-prob', '0.5,3,10', '先到达上界 10 的概率 = 0.3');
    expect('markov-gambler-prob', '0.4,3,10', '先到达上界 10 的概率 = 0.041912968548');
    expect('markov-gambler-prob', '0.6,3,10', '先到达上界 10 的概率 = 0.716122361051');
    expect('markov-gambler-time', '0.5,3,10', '期望吸收步数 = 21');
    expect('markov-gambler-time', '0.6,5,10', '期望吸收步数 = 19.1818181818');
    expectThrow('markov-gambler-prob', '1.2,3,10', /0 到 1/);
    // 23 反射
    expect('markov-reflection', '2,1', 'n = 2，a = 1 时 P(max S_k ≥ a) = 0.5');
    expect('markov-reflection', '10,20', /概率 = 0$/);
    // 24 泊松第 k 次
    expectClose('markov-poisson-kth', '2,1.5,3', /P\(T_3 ≤ 1\.5\) = ([\d.]+)/, 0.5768099189, 1e-7);
    // 25 泊松条件
    expect('markov-poisson-cond', '10,3,5,2', /P\(N\(3\) = 2 \| N\(10\) = 5\) = 0\.3087；条件均值 = 1\.5/);
    // 26 非齐次
    expectClose('markov-poisson-nh', '2,1,3,5', /P\(N = 5\) = ([\d.]+)/, 0.0292868855015, 1e-9);
    // 27 复合泊松
    expect('markov-compound-poisson', '3,100,20', 'E[S] = 300；Var(S) = 31200；标准差 = 176.635217327');
    // 28 更新报酬
    expectClose('markov-renewal-reward', '2,5,3\n10,40,15', /长期平均报酬率 = ([\d.]+)/, 6.5, 1e-12);
    // 29 更新计数
    expect('markov-renewal-count', '100,10,0.5', /E\[N\(t\)\] 渐近近似 = 9\.625/);
    expectThrow('markov-renewal-count', '5,10,1', /t 必须不小于 μ/);
    // 30 灭绝
    expect('markov-branching-extinct', '0.25,0.5,0.25', '平均后代数 m = 1；最终灭绝概率 q = 1；永不灭绝概率 = 0');
    expectClose('markov-branching-extinct', '0.1,0.3,0.6', /最终灭绝概率 q = ([\d.]+)/, 1 / 6, 1e-8);
    // 31 第 n 代
    expectClose('markov-branching-gen', '0.1,0.3,0.6\n3', /E\[Z_n\] = ([\d.]+)/, 3.375, 1e-12);
    // 32 Moran
    expectClose('markov-moran', '10,3,1.2', /突变体固定概率 = ([\d.]+)/, (1 - Math.pow(1.2, -3)) / (1 - Math.pow(1.2, -10)), 1e-9);
    expectClose('markov-moran', '10,3,0.8', /突变体固定概率 = ([\d.]+)/, (1 - Math.pow(0.8, -3)) / (1 - Math.pow(0.8, -10)), 1e-9);
    expectClose('markov-moran', '10,1,1.2', /突变体固定概率 = ([\d.]+)/, (1 - Math.pow(1.2, -1)) / (1 - Math.pow(1.2, -10)), 1e-9);
    expect('markov-moran', '10,3,1', '突变体固定概率 = 0.3；丢失概率 = 0.7');
    // 33 优惠券
    expectClose('markov-coupon', '2', /集齐期望次数 = ([\d.]+)/, 3, 1e-12);
    // 34 Polya
    expect('markov-polya', '2,3,5', 'n 次后红球期望 = 4；方差 = 2；期望红球占比 = 0.4');
    // 35 布朗击中
    expect('markov-brownian-hit', '0,1,0,2,1', '先击中上界 b 的概率 = 0.5；先击中下界 a 的概率 = 0.5');
    expectClose('markov-brownian-hit', '0.2,1,0,2,1', /先击中上界 b 的概率 = ([\d.]+)/, (1 - Math.exp(-0.4)) / (1 - Math.exp(-0.8)), 1e-9);
    // 36 布朗退出
    expect('markov-brownian-exit', '0,1,0,2,1', '期望退出时间 = 1');
    expectClose('markov-brownian-exit', '1,1,0,1,0.5', /期望退出时间 = ([\d.]+)/, (0.5 / 1) * (((1 - Math.exp(-1)) / 1) / ((1 - Math.exp(-2)) / 2) - 1), 1e-9);
    // 37 GBM
    expectClose('markov-gbm', '100,0.05,0.2,1,90,120', /E\[S_T\] = ([\d.]+)/, 100 * Math.exp(0.05), 1e-8);
    // 38 OU
    expect('markov-ou', '1,0,2,0.5,1', 'E[X_t] = 0.135335283237；Var(X_t) = 0.0613552725695；标准差 = 0.247699964815');
    // 39 M/M/∞
    expectClose('markov-mm-inf-transient', '2,1,1,2', /P\(N\(t\)=2\) = ([\d.]+)/, Math.exp(-1.2642411177) * Math.pow(1.2642411177, 2) / 2, 1e-8);
    // 40 连续成功
    expect('markov-run-wait', '0.5,2', '连续 2 次成功的期望试验次数 = 6');
    expect('markov-run-wait', '1,5', '连续 5 次成功的期望试验次数 = 5');
    expectThrow('markov-run-wait', '0,2', /p 必须在/);

    // 通用边界
    expectThrow('markov-check', '', /不能为空/);
    expectThrow('markov-stationary', '0.5,0.5,0.5\n0.5,0.5,0.5', /概率之和|行/);
    expectThrow('markov-coupon', '1.5', /整数/);
    expectThrow('markov-brownian-hit', '0,1,0,2,2', /a < x0 < b/);

    var total = passed + failed;
    if (failed === 0) console.log('自测通过：' + passed + '/' + total);
    else { console.error('自测失败：' + failed + '/' + total); process.exitCode = 1; }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
