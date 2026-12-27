/* distributions.js — 概率分布、分位点、分布拟合与正态性检验（40 项，cat=math，id=distributions-*）
 * 浏览器经典脚本：通过全局 add(id, cat, name, desc, sample, actions) 注册，无外部依赖、不访问网络。
 * 直接运行 node distributions.js 执行内置自测（示例、参考数值与边界非法输入）。
 * 数值实现：Lanczos logΓ、正则化不完全 Γ/Β 函数、Acklam 正态分位 + Halley 修正、二分法分位求解。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var INT_RE = /^[+-]?\d+$/;
  var SQRT2PI = Math.sqrt(2 * Math.PI);

  function fail(message) { throw new Error(message); }

  function fmt(x, digits) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果不是有限数字，请检查输入范围');
    if (Object.is(x, -0)) x = 0;
    var s = String(Number(x.toPrecision(digits || 12)));
    return s === '-0' ? '0' : s;
  }

  function probFmt(x) {
    if (!isFinite(x)) fail('概率计算结果不是有限数字，请检查输入范围');
    if (x < 0) { if (x > -1e-10) x = 0; else fail('概率计算结果超出 0–1，请检查输入范围'); }
    if (x > 1) { if (x < 1 + 1e-10) x = 1; else fail('概率计算结果超出 0–1，请检查输入范围'); }
    return fmt(x);
  }

  function clamp01(x) {
    if (!isFinite(x)) fail('概率计算结果不是有限数字');
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  /* ---------- 输入解析 ---------- */

  function argTokens(input, label) {
    if (typeof input !== 'string') fail('输入必须是文本');
    var raw = input.replace(/^\uFEFF/, '').trim();
    if (!raw) fail('输入不能为空');
    if (/[;；]/.test(raw)) fail(label + '请使用英文逗号或空格分隔');
    raw = raw.replace(/[，、]/g, ',');
    var ts = raw.split(/[\s,]+/).filter(function (t) { return t !== ''; });
    if (!ts.length) fail('输入不能为空');
    return ts;
  }

  function toNum(token, label) {
    var s = String(token).trim();
    if (!NUM_RE.test(s)) fail(label + '不是有效数字：' + s);
    var v = Number(s);
    if (!isFinite(v)) fail(label + '超出可计算范围');
    return v;
  }

  function toInt(token, label, min, max) {
    var s = String(token).trim();
    if (!INT_RE.test(s)) fail(label + '必须是整数');
    var v = Number(s);
    if (!Number.isSafeInteger(v)) fail(label + '超出安全整数范围');
    if (v < min || v > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return v;
  }

  function args(input, count, label) {
    var ts = argTokens(input, label);
    if (ts.length !== count) fail((label || '参数') + '需要 ' + count + ' 个数字，实际 ' + ts.length + ' 个');
    var out = [];
    for (var i = 0; i < ts.length; i++) out.push(toNum(ts[i], (label || '参数') + '第 ' + (i + 1) + ' 项'));
    return out;
  }

  function dataList(input, opts) {
    var label = opts.label || '数据';
    var ts = argTokens(input, label);
    var min = opts.min == null ? 2 : opts.min, max = opts.max == null ? 5000 : opts.max;
    if (ts.length < min || ts.length > max) fail(label + '个数须在 ' + min + '–' + max + ' 之间（当前 ' + ts.length + ' 个）');
    var out = [];
    for (var i = 0; i < ts.length; i++) {
      var v;
      if (opts.integer) v = toInt(ts[i], label + '第 ' + (i + 1) + ' 项', opts.intMin == null ? -1e12 : opts.intMin, opts.intMax == null ? 1e12 : opts.intMax);
      else v = toNum(ts[i], label + '第 ' + (i + 1) + ' 项');
      if (opts.positive && !(v > 0)) fail(label + '第 ' + (i + 1) + ' 项必须大于 0');
      if (opts.nonnegative && v < 0) fail(label + '第 ' + (i + 1) + ' 项不能为负数');
      if (opts.unitOpen && !(v > 0 && v < 1)) fail(label + '第 ' + (i + 1) + ' 项必须在 (0,1) 内');
      out.push(v);
    }
    return out;
  }

  function linesOf(input) {
    if (typeof input !== 'string') fail('输入必须是文本');
    var raw = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!raw) fail('输入不能为空');
    var ls = raw.split('\n').map(function (x) { return x.trim(); });
    for (var i = 0; i < ls.length; i++) if (!ls[i]) fail('第 ' + (i + 1) + ' 行为空，请删除空行');
    return ls;
  }

  /* ---------- 特殊函数 ---------- */

  function lgamma(x) {
    var c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
      1.5056327351493116e-7];
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    x -= 1;
    var a = c[0], t = x + 7.5;
    for (var i = 1; i < 9; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  function digamma(x) {
    var r = 0;
    while (x < 8) { r -= 1 / x; x += 1; }
    var ix = 1 / x, ix2 = ix * ix;
    return r + Math.log(x) - 0.5 * ix - ix2 * (1 / 12 - ix2 * (1 / 120 - ix2 * (1 / 252 - ix2 * (1 / 240 - ix2 * 5 / 660))));
  }

  function trigamma(x) {
    var r = 0;
    while (x < 8) { r += 1 / (x * x); x += 1; }
    var ix = 1 / x, ix2 = ix * ix;
    return r + ix + 0.5 * ix2 + ix * ix2 * (1 / 6 - ix2 * (1 / 30 - ix2 * (1 / 42 - ix2 * (1 / 30 - ix2 * 5 / 66))));
  }

  function gammaincSeries(a, x) {
    var ap = a, sum = 1 / a, del = sum;
    for (var n = 1; n <= 200000; n++) {
      ap += 1; del *= x / ap; sum += del;
      if (Math.abs(del) <= Math.abs(sum) * 1e-16) break;
    }
    var logPref = -x + a * Math.log(x) - lgamma(a);
    if (logPref < -745) return 0;
    var p = sum * Math.exp(logPref);
    return clamp01(p);
  }

  function gammaincCF(a, x) {
    var FPMIN = 1e-300, b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d;
    for (var i = 1; i <= 200000; i++) {
      var an = -i * (i - a);
      b += 2; d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
      c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      var del = d * c; h *= del;
      if (Math.abs(del - 1) <= 1e-15) break;
    }
    var logPref = -x + a * Math.log(x) - lgamma(a);
    if (logPref < -745) return 0;
    return clamp01(Math.exp(logPref) * h);
  }

  /* 正则化下不完全伽马 P(a,x)=γ(a,x)/Γ(a) 与上不完全伽马 Q(a,x)=1−P(a,x) */
  function gammaP(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) return gammaincSeries(a, x);
    return 1 - gammaincCF(a, x);
  }
  function gammaQ(a, x) {
    if (x <= 0) return 1;
    if (x < a + 1) return 1 - gammaincSeries(a, x);
    return gammaincCF(a, x);
  }

  function betaCf(a, b, x) {
    var MAXIT = 1000, EPS = 3e-14, FPMIN = 1e-300;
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
      if (Math.abs(del - 1) <= EPS) break;
    }
    return h;
  }

  /* 正则化不完全贝塔 I_x(a,b) */
  function betaInc(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var logBt = lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x);
    if (logBt < -745) {
      // 前因子下溢：根据均值方向返回 0 或 1
      return x > a / (a + b) ? 1 : 0;
    }
    var bt = Math.exp(logBt);
    if (x < (a + 1) / (a + b + 2)) return clamp01(bt * betaCf(a, b, x) / a);
    return clamp01(1 - bt * betaCf(b, a, 1 - x) / b);
  }

  function normPdf(z) { return Math.exp(-0.5 * z * z) / SQRT2PI; }

  function normCdf(z) {
    if (z === 0) return 0.5;
    var q = 0.5 * gammaQ(0.5, z * z / 2);
    return z > 0 ? 1 - q : q;
  }

  // Acklam 有理逼近 + Halley 修正
  function normQuantile(p) {
    var a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    var b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    var c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    var d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    var plow = 0.02425, phigh = 1 - plow, x;
    if (p < plow) {
      var q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= phigh) {
      var r = p - 0.5, s = r * r;
      x = (((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r /
        (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
    } else {
      var q2 = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q2 + c[1]) * q2 + c[2]) * q2 + c[3]) * q2 + c[4]) * q2 + c[5]) /
        ((((d[0] * q2 + d[1]) * q2 + d[2]) * q2 + d[3]) * q2 + 1);
    }
    for (var i = 0; i < 2; i++) {
      var pdf = normPdf(x);
      if (!(pdf > 0)) break;
      var e = normCdf(x) - p;
      var u = e / pdf;
      x -= u / (1 + x * u / 2);
    }
    return x;
  }

  /* ---------- 概率分布基础函数 ---------- */

  function binomPmf(n, p, k) {
    if (k < 0 || k > n) return 0;
    if (p === 0) return k === 0 ? 1 : 0;
    if (p === 1) return k === n ? 1 : 0;
    var logp = lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log1p(-p);
    return logp < -745 ? 0 : Math.exp(logp);
  }

  function binomCdf(n, p, k) {
    if (k < 0) return 0;
    if (k >= n) return 1;
    if (p <= 0) return 1;
    if (p >= 1) return 0;
    return clamp01(betaInc(n - k, k + 1, 1 - p));
  }

  function poissonPmf(lambda, k) {
    if (lambda === 0) return k === 0 ? 1 : 0;
    var lp = -lambda + k * Math.log(lambda) - lgamma(k + 1);
    return lp < -745 ? 0 : Math.exp(lp);
  }

  function poissonCdf(lambda, k) {
    if (k < 0) return 0;
    if (lambda === 0) return 1;
    if (k > lambda + 40 * Math.sqrt(lambda) + 100) return 1;
    return clamp01(gammaQ(k + 1, lambda));
  }

  function hyperPmf(N, K, n, k) {
    var lo = Math.max(0, n - (N - K)), hi = Math.min(n, K);
    if (k < lo || k > hi) return 0;
    var lp = lgamma(K + 1) - lgamma(k + 1) - lgamma(K - k + 1) +
      lgamma(N - K + 1) - lgamma(n - k + 1) - lgamma(N - K - n + k + 1) -
      (lgamma(N + 1) - lgamma(n + 1) - lgamma(N - n + 1));
    return lp < -745 ? 0 : Math.exp(lp);
  }

  function tCdf(df, x) {
    var ax = Math.abs(x);
    var tail = 0.5 * betaInc(df / 2, 0.5, df / (df + ax * ax));
    return x < 0 ? tail : 1 - tail;
  }

  function tTwoSided(df, ax) {
    return clamp01(betaInc(df / 2, 0.5, df / (df + ax * ax)));
  }

  function fCdf(df1, df2, x) {
    if (x <= 0) return 0;
    var z = (df1 * x) / (df1 * x + df2);
    return clamp01(betaInc(df1 / 2, df2 / 2, z));
  }

  function fUpper(df1, df2, x) {
    if (x <= 0) return 1;
    var w = df2 / (df1 * x + df2);
    return clamp01(betaInc(df2 / 2, df1 / 2, w));
  }

  function quantilePositive(cdf, target, startHi, maxHi, label) {
    var hi = Math.max(startHi, 1e-12);
    var guard = 0;
    while (cdf(hi) < target) {
      hi *= 2; guard++;
      if (hi > maxHi || guard > 2000 || !isFinite(hi)) fail(label + '分位点超出可搜索范围，请检查 p 是否过于接近 1');
    }
    var lo = 0;
    for (var i = 0; i < 120; i++) {
      var mid = (lo + hi) / 2;
      if (cdf(mid) < target) lo = mid; else hi = mid;
    }
    var ans = (lo + hi) / 2;
    if (!isFinite(ans)) fail(label + '分位点超出可计算范围');
    return ans;
  }

  function quantileUnit(cdf, target) {
    var lo = 0, hi = 1;
    for (var i = 0; i < 110; i++) {
      var mid = (lo + hi) / 2;
      if (cdf(mid) < target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /* ---------- 拟合与统计辅助 ---------- */

  function meanOf(x) {
    var s = 0;
    for (var i = 0; i < x.length; i++) s += x[i];
    return s / x.length;
  }

  function centralMoments(x) {
    var n = x.length, m = meanOf(x), m2 = 0, m3 = 0, m4 = 0;
    for (var i = 0; i < n; i++) {
      var d = x[i] - m, d2 = d * d;
      m2 += d2; m3 += d2 * d; m4 += d2 * d2;
    }
    return { mean: m, m2: m2 / n, m3: m3 / n, m4: m4 / n };
  }

  function fitNorm(x) {
    var c = centralMoments(x);
    if (!(c.m2 > 0)) fail('样本方差为 0，无法拟合正态分布');
    var logL = -0.5 * x.length * (Math.log(2 * Math.PI) + Math.log(c.m2) + 1);
    return { mu: c.mean, sigma: Math.sqrt(c.m2), var: c.m2, logL: logL, k: 2 };
  }

  function fitExp(x) {
    var m = meanOf(x);
    if (!(m > 0)) fail('样本均值必须大于 0，无法拟合指数分布');
    var rate = 1 / m, logL = x.length * (Math.log(rate) - 1);
    return { rate: rate, mean: m, logL: logL, k: 1 };
  }

  function fitLogNorm(x) {
    var y = x.map(function (v) { return Math.log(v); });
    var f = fitNorm(y);
    var sumY = 0;
    for (var i = 0; i < y.length; i++) sumY += y[i];
    return { mu: f.mu, sigma: f.sigma, logL: f.logL - sumY, k: 2 };
  }

  function fitGamma(x) {
    var n = x.length, m = meanOf(x), sumLn = 0;
    for (var i = 0; i < n; i++) sumLn += Math.log(x[i]);
    var meanLn = sumLn / n, s = Math.log(m) - meanLn;
    if (!(s > 1e-12)) fail('样本近似常数，伽马分布形状参数趋于无穷，无法拟合');
    var k = (3 - s + Math.sqrt((s - 3) * (s - 3) + 24 * s)) / (12 * s);
    if (!(k > 0) || !isFinite(k)) k = 1;
    var conv = false;
    for (var it = 0; it < 200; it++) {
      var f = Math.log(k) - digamma(k) - s;
      var fp = 1 / k - trigamma(k);
      if (Math.abs(f) < 1e-12) { conv = true; break; }
      if (!(fp < 0)) break;
      var step = f / fp, kNew = k - step;
      if (!(kNew > 0)) kNew = k / 2;
      if (Math.abs(kNew - k) < 1e-14 * Math.max(1, k)) { k = kNew; conv = true; break; }
      k = kNew;
    }
    var fFinal = Math.log(k) - digamma(k) - s;
    if (!(k > 0) || !isFinite(k) || Math.abs(fFinal) > 1e-7) fail('伽马分布形状参数拟合未收敛，请检查数据');
    var scale = m / k;
    var logL = n * ((k - 1) * meanLn - m / scale - k * Math.log(scale) - lgamma(k));
    return { shape: k, scale: scale, logL: logL, k: 2 };
  }

  function fitWeibull(x) {
    var n = x.length, y = [], sumY = 0, maxY = -Infinity, minY = Infinity;
    for (var i = 0; i < n; i++) {
      var v = Math.log(x[i]); y.push(v); sumY += v;
      if (v > maxY) maxY = v; if (v < minY) minY = v;
    }
    if (maxY - minY < 1e-12) fail('样本近似常数，无法拟合威布尔分布');
    var meanY = sumY / n;
    function g(k) {
      var sw = 0, swy = 0;
      for (var j = 0; j < n; j++) { var w = Math.exp(k * (y[j] - maxY)); sw += w; swy += w * y[j]; }
      return swy / sw - 1 / k - meanY;
    }
    var lo = 1e-6, hi = 100, guard = 0;
    while (g(hi) <= 0 && hi < 1e6 && guard++ < 100) hi *= 2;
    if (g(hi) <= 0) fail('威布尔形状参数拟合失败：找不到上界');
    guard = 0;
    while (g(lo) >= 0 && lo > 1e-12 && guard++ < 100) lo /= 10;
    if (g(lo) >= 0) fail('威布尔形状参数拟合失败：找不到下界');
    for (i = 0; i < 120; i++) {
      var mid = (lo + hi) / 2;
      if (g(mid) < 0) lo = mid; else hi = mid;
    }
    var k = (lo + hi) / 2, swFinal = 0;
    for (i = 0; i < n; i++) swFinal += Math.exp(k * (y[i] - maxY));
    // λ = (mean x^k)^(1/k)，其中 mean x^k = exp(k·maxY)·mean exp(k(y−maxY))
    var logScale = maxY + Math.log(swFinal / n) / k;
    if (Math.abs(logScale) > 700) fail('威布尔尺度参数超出可计算范围');
    var scale = Math.exp(logScale);
    var logL = n * Math.log(k) - n * k * logScale - n + (k - 1) * sumY;
    return { shape: k, scale: scale, logL: logL, k: 2 };
  }

  /* =====================================================================
   * 1. 二项分布累积概率
   * ===================================================================== */
  add('distributions-binomial-cdf', 'math', '二项分布累积概率',
    'X~Bin(n,p)：输入 n,p,k（n 为 1–100000 整数，p∈[0,1]，k 为 0–n 整数），输出 P(X=k)、P(X≤k)、P(X>k)；累积概率用正则化不完全贝塔函数计算',
    '10,0.5,3', {
      '计算': function (s) {
        var v = args(s, 3, '参数 n,p,k');
        var n = toInt(v[0], '试验数 n', 1, 100000), p = v[1], k = toInt(v[2], '成功数 k', 0, 100000);
        if (p < 0 || p > 1) fail('成功概率 p 必须在 0 到 1 之间');
        if (k > n) fail('成功数 k 不能大于试验数 n');
        var pmf = binomPmf(n, p, k), cdf = binomCdf(n, p, k), upper = clamp01(1 - cdf);
        // 右上尾在 k 接近 n 时用对称累计提高精度
        if (p > 0 && p < 1 && k >= n / 2) upper = binomCdf(n, 1 - p, n - k - 1);
        if (k === n) upper = 0;
        return 'P(X = ' + k + ') = ' + probFmt(pmf) + '；P(X ≤ ' + k + ') = ' + probFmt(cdf) + '；P(X > ' + k + ') = ' + probFmt(upper);
      }
    });

  /* =====================================================================
   * 2. 二项分布分位点
   * ===================================================================== */
  add('distributions-binomial-q', 'math', '二项分布分位点',
    'X~Bin(n,p) 的下侧分位点：求最小整数 k 使 P(X≤k)≥q；输入 n,p,q（n 为 1–100000 整数，p∈[0,1]，q∈[0,1]）',
    '10,0.5,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 n,p,q');
        var n = toInt(v[0], '试验数 n', 1, 100000), p = v[1], q = v[2];
        if (p < 0 || p > 1) fail('成功概率 p 必须在 0 到 1 之间');
        if (q < 0 || q > 1) fail('分位水平 q 必须在 0 到 1 之间');
        var lo = 0, hi = n;
        if (q === 0) {
          return '分位点 k = 0；F(0) = ' + probFmt(binomCdf(n, p, 0));
        }
        while (lo < hi) {
          var mid = Math.floor((lo + hi) / 2);
          if (binomCdf(n, p, mid) >= q) hi = mid; else lo = mid + 1;
        }
        return '分位点 k = ' + lo + '；F(' + lo + ') = ' + probFmt(binomCdf(n, p, lo));
      }
    });

  /* =====================================================================
   * 3. 泊松分布累积概率
   * ===================================================================== */
  add('distributions-poisson-cdf', 'math', '泊松分布累积概率',
    'X~Poisson(λ)：输入 λ,k（0<λ≤10000，k 为 0–20000 整数），输出 P(X=k)、P(X≤k)、P(X>k)；λ 较大时用 Γ 函数与尾部截断',
    '3,2', {
      '计算': function (s) {
        var v = args(s, 2, '参数 λ,k');
        var lambda = v[0], k = toInt(v[1], '事件数 k', 0, 20000);
        if (!(lambda > 0 && lambda <= 10000)) fail('平均数 λ 必须在 (0,10000] 内');
        var far = k > lambda + 40 * Math.sqrt(lambda) + 100;
        var cdf = far ? 1 : poissonCdf(lambda, k);
        var upper = far ? 0 : clamp01(gammaP(k + 1, lambda));
        var pmf = far && k > lambda + 800 ? 0 : poissonPmf(lambda, k);
        return 'P(X = ' + k + ') = ' + probFmt(pmf) + '；P(X ≤ ' + k + ') = ' + probFmt(cdf) + '；P(X > ' + k + ') = ' + probFmt(upper);
      }
    });

  /* =====================================================================
   * 4. 泊松分布分位点
   * ===================================================================== */
  add('distributions-poisson-q', 'math', '泊松分布分位点',
    'X~Poisson(λ) 的下侧分位点：求最小非负整数 k 使 P(X≤k)≥q；输入 λ,q（0<λ≤10000，q∈(0,1)）；无上界分布故不接受 q=1',
    '3,0.9', {
      '计算': function (s) {
        var v = args(s, 2, '参数 λ,q');
        var lambda = v[0], q = v[1];
        if (!(lambda > 0 && lambda <= 10000)) fail('平均数 λ 必须在 (0,10000] 内');
        if (!(q > 0 && q < 1)) fail('分位水平 q 必须在 (0,1) 内');
        var hi = Math.max(20, Math.ceil(lambda + 10 * Math.sqrt(lambda) + 50)), guard = 0;
        while (poissonCdf(lambda, hi) < q && hi < 1e7 && guard++ < 100) hi = Math.ceil(hi * 1.5) + 1;
        if (poissonCdf(lambda, hi) < q) fail('分位点超出可搜索范围，请检查 q 是否过于接近 1');
        var lo = 0;
        while (lo < hi) {
          var mid = Math.floor((lo + hi) / 2);
          if (poissonCdf(lambda, mid) >= q) hi = mid; else lo = mid + 1;
        }
        return '分位点 k = ' + lo + '；F(' + lo + ') = ' + probFmt(poissonCdf(lambda, lo));
      }
    });

  /* =====================================================================
   * 5. 超几何分布累积概率
   * ===================================================================== */
  add('distributions-hypergeom-cdf', 'math', '超几何分布累积概率',
    '不放回抽样 X~Hypergeom(N,K,n)：输入 N,K,n,k（N 为 1–100000 整数，0≤K≤N，0≤n≤min(N,5000)，0≤k≤n），输出 P(X=k)、P(X≤k)、期望与方差',
    '20,8,5,2', {
      '计算': function (s) {
        var v = args(s, 4, '参数 N,K,n,k');
        var N = toInt(v[0], '总体数 N', 1, 100000), K = toInt(v[1], '成功品数 K', 0, N);
        var n = toInt(v[2], '抽样数 n', 0, Math.min(N, 5000)), k = toInt(v[3], '成功数 k', 0, n);
        var lo = Math.max(0, n - (N - K)), hi = Math.min(n, K);
        var pmf = hyperPmf(N, K, n, k), cdf = 0;
        if (k >= hi) cdf = 1;
        else if (k >= lo) {
          for (var x = lo; x <= k; x++) cdf += hyperPmf(N, K, n, x);
          cdf = clamp01(cdf);
        }
        var p = K / N, mean = n * p, variance = N > 1 ? n * p * (1 - p) * (N - n) / (N - 1) : 0;
        return 'P(X = ' + k + ') = ' + probFmt(pmf) + '；P(X ≤ ' + k + ') = ' + probFmt(cdf) + '；期望 = ' + fmt(mean) + '；方差 = ' + fmt(variance);
      }
    });

  /* =====================================================================
   * 6. 负二项分布累积概率
   * ===================================================================== */
  add('distributions-negbin-cdf', 'math', '负二项分布累积概率',
    'X 为第 r 次成功前的失败次数：P(X=k)=C(k+r−1,k)p^r(1−p)^k，P(X≤k)=I_p(r,k+1)；输入 r,p,k（r 为 1–10000 整数，p∈(0,1]，k 为 0–10000 整数）',
    '3,0.4,2', {
      '计算': function (s) {
        var v = args(s, 3, '参数 r,p,k');
        var r = toInt(v[0], '成功次数 r', 1, 10000), p = v[1], k = toInt(v[2], '失败次数 k', 0, 10000);
        if (!(p > 0 && p <= 1)) fail('成功概率 p 必须在 (0,1] 内');
        var pmf, cdf;
        if (p === 1) { pmf = k === 0 ? 1 : 0; cdf = 1; }
        else {
          var logP = lgamma(k + r) - lgamma(k + 1) - lgamma(r) + r * Math.log(p) + k * Math.log1p(-p);
          pmf = logP < -745 ? 0 : Math.exp(logP);
          cdf = clamp01(betaInc(r, k + 1, p));
        }
        var mean = r * (1 - p) / p, variance = r * (1 - p) / (p * p);
        return 'P(X = ' + k + ') = ' + probFmt(pmf) + '；P(X ≤ ' + k + ') = ' + probFmt(cdf) + '；期望 = ' + fmt(mean) + '；方差 = ' + fmt(variance);
      }
    });

  /* =====================================================================
   * 7. 几何分布分位点
   * ===================================================================== */
  add('distributions-geometric-q', 'math', '几何分布分位点',
    'X 为首次成功所需试验次数（支持 1,2,…），P(X≤k)=1−(1−p)^k；输入 p,q（p∈(0,1]，q∈(0,1)），求最小 k 使 P(X≤k)≥q',
    '0.3,0.8', {
      '计算': function (s) {
        var v = args(s, 2, '参数 p,q');
        var p = v[0], q = v[1];
        if (!(p > 0 && p <= 1)) fail('成功概率 p 必须在 (0,1] 内');
        if (!(q > 0 && q < 1)) fail('分位水平 q 必须在 (0,1) 内');
        var k, logMiss;
        if (p === 1) k = 1;
        else {
          logMiss = Math.log1p(-p); // ln(1−p)<0
          var raw = Math.log1p(-q) / logMiss;
          if (!isFinite(raw) || raw > 1e15) fail('分位点超出可计算范围（p 过小或 q 过于接近 1）');
          k = Math.ceil(raw - 1e-12);
          if (k < 1) k = 1;
          function geomCdf(kk) { return -Math.expm1(kk * logMiss); }
          // 修正浮点舍入，确保严格满足最小 k 的定义
          while (k > 1 && geomCdf(k - 1) >= q) k--;
          while (geomCdf(k) < q && k < 1e15) k++;
        }
        var F = p === 1 ? 1 : -Math.expm1(k * Math.log1p(-p));
        return '分位点 k = ' + k + '；F(' + k + ') = ' + probFmt(F);
      }
    });

  /* =====================================================================
   * 8. 正态分布区间概率
   * ===================================================================== */
  add('distributions-normal-cdf', 'math', '正态分布区间概率',
    'X~N(μ,σ²)（σ>0）：输入 μ,σ,a,b（a<b），输出 P(a<X≤b)、P(X≤a)、P(X≤b)；Φ 由不完全 Γ 函数计算',
    '0,1,-1,1.96', {
      '计算': function (s) {
        var v = args(s, 4, '参数 μ,σ,a,b');
        var mu = v[0], sigma = v[1], a = v[2], b = v[3];
        if (!(sigma > 0)) fail('标准差 σ 必须大于 0');
        if (!(a < b)) fail('区间下限 a 必须小于上限 b');
        var fa = normCdf((a - mu) / sigma), fb = normCdf((b - mu) / sigma);
        return 'P(' + fmt(a) + ' < X ≤ ' + fmt(b) + ') = ' + probFmt(fb - fa) + '；P(X ≤ ' + fmt(a) + ') = ' + probFmt(fa) + '；P(X ≤ ' + fmt(b) + ') = ' + probFmt(fb);
      }
    });

  /* =====================================================================
   * 9. 正态分布分位点
   * ===================================================================== */
  add('distributions-normal-q', 'math', '正态分布分位点',
    'X~N(μ,σ²)（σ>0）的下侧分位点：输入 μ,σ,p（p∈(0,1)），输出 x 使 P(X≤x)=p，并给出标准正态分位 z；p 过接近 1 时数值可能溢出',
    '0,1,0.975', {
      '计算': function (s) {
        var v = args(s, 3, '参数 μ,σ,p');
        var mu = v[0], sigma = v[1], p = v[2];
        if (!(sigma > 0)) fail('标准差 σ 必须大于 0');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var z = normQuantile(p);
        var x = mu + sigma * z;
        if (!isFinite(x)) fail('分位点超出可计算范围');
        return '分位点 x = ' + fmt(x) + '（标准分位 z = ' + fmt(z) + '）';
      }
    });

  /* =====================================================================
   * 10. 对数正态分布概率
   * ===================================================================== */
  add('distributions-lognormal-cdf', 'math', '对数正态分布概率',
    'X=e^(μ+σZ)，Z~N(0,1)：输入 μ,σ,x（σ>0，x>0），输出 P(X≤x)、P(X>x)、中位数 e^μ 与均值 e^(μ+σ²/2)；指数溢出时报错',
    '0,1,2', {
      '计算': function (s) {
        var v = args(s, 3, '参数 μ,σ,x');
        var mu = v[0], sigma = v[1], x = v[2];
        if (!(sigma > 0)) fail('对数标准差 σ 必须大于 0');
        if (!(x > 0)) fail('取值 x 必须大于 0');
        var z = (Math.log(x) - mu) / sigma, F = normCdf(z);
        var median = Math.exp(mu), mean = Math.exp(mu + sigma * sigma / 2);
        if (!isFinite(median) || !isFinite(mean)) fail('均值或中位数超出可计算范围，请减小 μ 或 σ');
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(1 - F) + '；中位数 = ' + fmt(median) + '；均值 = ' + fmt(mean);
      }
    });

  /* =====================================================================
   * 11. 对数正态分布分位点
   * ===================================================================== */
  add('distributions-lognormal-q', 'math', '对数正态分布分位点',
    'X=e^(μ+σZ) 的下侧分位点：输入 μ,σ,p（σ>0，p∈(0,1)），输出 x=exp(μ+σ·z_p)；p 过接近 1 或参数过大导致溢出时报错',
    '0,1,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 μ,σ,p');
        var mu = v[0], sigma = v[1], p = v[2];
        if (!(sigma > 0)) fail('对数标准差 σ 必须大于 0');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var z = normQuantile(p), e = mu + sigma * z, x = Math.exp(e);
        if (!isFinite(x)) fail('分位点溢出，请减小 μ、σ 或让 p 远离 1');
        return '分位点 x = ' + fmt(x) + '（z = ' + fmt(z) + '，指数项 = ' + fmt(e) + '）';
      }
    });

  /* =====================================================================
   * 12. t 分布累积与尾概率
   * ===================================================================== */
  add('distributions-t-cdf', 'math', 't 分布累积与尾概率',
    'Student t 分布（自由度 df∈(0,10000]）：输入 df,x，输出 P(T≤x)、P(T>x) 与双侧 p 值 2·P(T>|x|)；用正则化不完全贝塔函数计算',
    '10,2', {
      '计算': function (s) {
        var v = args(s, 2, '参数 df,x');
        var df = v[0], x = v[1];
        if (!(df > 0 && df <= 10000)) fail('自由度 df 必须在 (0,10000] 内');
        var ax = Math.abs(x), tail = 0.5 * betaInc(df / 2, 0.5, df / (df + ax * ax));
        var left = x < 0 ? tail : 1 - tail, right = x < 0 ? 1 - tail : tail;
        var two = tTwoSided(df, ax);
        return 'P(T ≤ ' + fmt(x) + ') = ' + probFmt(left) + '；P(T > ' + fmt(x) + ') = ' + probFmt(right) + '；双侧 p = ' + probFmt(two);
      }
    });

  /* =====================================================================
   * 13. t 分布分位点
   * ===================================================================== */
  add('distributions-t-q', 'math', 't 分布分位点',
    'Student t 分布下侧分位点：输入 df,p（df∈(0,10000]，p∈(0,1)），输出 t 使 P(T≤t)=p；利用对称性并在 [0,1e12] 内二分求解',
    '10,0.975', {
      '计算': function (s) {
        var v = args(s, 2, '参数 df,p');
        var df = v[0], p = v[1];
        if (!(df > 0 && df <= 10000)) fail('自由度 df 必须在 (0,10000] 内');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        if (Math.abs(p - 0.5) < 1e-15) return '分位点 t = 0';
        var upperTail = p > 0.5, target = upperTail ? p : 1 - p;
        var q = quantilePositive(function (t) { return 1 - 0.5 * betaInc(df / 2, 0.5, df / (df + t * t)); }, target, Math.max(1, Math.abs(normQuantile(target))), 1e12, 't 分布');
        var ans = upperTail ? q : -q;
        return '分位点 t = ' + fmt(ans);
      }
    });

  /* =====================================================================
   * 14. 卡方分布累积概率
   * ===================================================================== */
  add('distributions-chisq-cdf', 'math', '卡方分布累积概率',
    'χ²(df) 分布（0<df≤10000）：输入 df,x（x≥0），输出 P(X≤x)、P(X>x)、均值 df 与方差 2df；x=0 处概率为 0',
    '5,6', {
      '计算': function (s) {
        var v = args(s, 2, '参数 df,x');
        var df = v[0], x = v[1];
        if (!(df > 0 && df <= 10000)) fail('自由度 df 必须在 (0,10000] 内');
        if (x < 0) fail('取值 x 不能为负数');
        var a = df / 2, z = x / 2;
        var F = gammaP(a, z), S = gammaQ(a, z), mean = df, variance = 2 * df;
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(S) + '；均值 = ' + fmt(mean) + '；方差 = ' + fmt(variance);
      }
    });

  /* =====================================================================
   * 15. 卡方分布分位点
   * ===================================================================== */
  add('distributions-chisq-q', 'math', '卡方分布分位点',
    'χ²(df) 分布下侧分位点：输入 df,p（0<df≤10000，p∈(0,1)），输出 x 使 P(X≤x)=p；在 [0,1e300] 内倍增上界后二分',
    '5,0.95', {
      '计算': function (s) {
        var v = args(s, 2, '参数 df,p');
        var df = v[0], p = v[1];
        if (!(df > 0 && df <= 10000)) fail('自由度 df 必须在 (0,10000] 内');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var a = df / 2;
        var x = quantilePositive(function (t) { return gammaP(a, t / 2); }, p, Math.max(1, df), 1e300, '卡方分布');
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 16. F 分布累积概率
   * ===================================================================== */
  add('distributions-f-cdf', 'math', 'F 分布累积概率',
    'F(df1,df2) 分布（0<df1,df2≤10000）：输入 df1,df2,x（x≥0），输出 P(F≤x)、P(F>x)，并在 df2>2 时给出均值 df2/(df2−2)',
    '3,10,2', {
      '计算': function (s) {
        var v = args(s, 3, '参数 df1,df2,x');
        var d1 = v[0], d2 = v[1], x = v[2];
        if (!(d1 > 0 && d1 <= 10000)) fail('分子自由度 df1 必须在 (0,10000] 内');
        if (!(d2 > 0 && d2 <= 10000)) fail('分母自由度 df2 必须在 (0,10000] 内');
        if (x < 0) fail('取值 x 不能为负数');
        var F = fCdf(d1, d2, x), S = fUpper(d1, d2, x);
        return 'P(F ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(F > ' + fmt(x) + ') = ' + probFmt(S) + '；均值 = ' + (d2 > 2 ? fmt(d2 / (d2 - 2)) : '不存在（df2≤2）');
      }
    });

  /* =====================================================================
   * 17. F 分布分位点
   * ===================================================================== */
  add('distributions-f-q', 'math', 'F 分布分位点',
    'F(df1,df2) 分布下侧分位点：输入 df1,df2,p（0<df1,df2≤10000，p∈(0,1)），输出 x 使 P(F≤x)=p；在 [0,1e300] 内倍增上界后二分',
    '3,10,0.95', {
      '计算': function (s) {
        var v = args(s, 3, '参数 df1,df2,p');
        var d1 = v[0], d2 = v[1], p = v[2];
        if (!(d1 > 0 && d1 <= 10000)) fail('分子自由度 df1 必须在 (0,10000] 内');
        if (!(d2 > 0 && d2 <= 10000)) fail('分母自由度 df2 必须在 (0,10000] 内');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var x = quantilePositive(function (t) { return fCdf(d1, d2, t); }, p, Math.max(1, d2 / d1), 1e300, 'F 分布');
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 18. 伽马分布累积概率
   * ===================================================================== */
  add('distributions-gamma-cdf', 'math', '伽马分布累积概率',
    'Gamma(形状 k, 尺度 θ) 分布（0<k≤10000，θ>0）：输入 k,θ,x（x≥0），输出 P(X≤x)、P(X>x)、均值 kθ 与方差 kθ²',
    '2,3,4', {
      '计算': function (s) {
        var v = args(s, 3, '参数 k,θ,x');
        var k = v[0], theta = v[1], x = v[2];
        if (!(k > 0 && k <= 10000)) fail('形状参数 k 必须在 (0,10000] 内');
        if (!(theta > 0)) fail('尺度参数 θ 必须大于 0');
        if (x < 0) fail('取值 x 不能为负数');
        var F = gammaP(k, x / theta), S = gammaQ(k, x / theta);
        var mean = k * theta, variance = k * theta * theta;
        if (!isFinite(mean) || !isFinite(variance)) fail('均值或方差超出可计算范围，请减小参数');
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(S) + '；均值 = ' + fmt(mean) + '；方差 = ' + fmt(variance);
      }
    });

  /* =====================================================================
   * 19. 伽马分布分位点
   * ===================================================================== */
  add('distributions-gamma-q', 'math', '伽马分布分位点',
    'Gamma(形状 k, 尺度 θ) 下侧分位点：输入 k,θ,p（0<k≤10000，θ>0，p∈(0,1)），输出 x 使 P(X≤x)=p；在 [0,1e300] 内倍增上界后二分',
    '2,3,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 k,θ,p');
        var k = v[0], theta = v[1], p = v[2];
        if (!(k > 0 && k <= 10000)) fail('形状参数 k 必须在 (0,10000] 内');
        if (!(theta > 0)) fail('尺度参数 θ 必须大于 0');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var mean = k * theta;
        if (!isFinite(mean)) fail('均值超出可计算范围，请减小参数');
        var x = quantilePositive(function (t) { return gammaP(k, t / theta); }, p, Math.max(1e-9, mean), 1e300, '伽马分布');
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 20. 贝塔分布累积概率
   * ===================================================================== */
  add('distributions-beta-cdf', 'math', '贝塔分布累积概率',
    'Beta(α,β) 分布（0<α,β≤10000）：输入 α,β,x（x∈[0,1]），输出 P(X≤x)、P(X>x)、均值 α/(α+β) 与方差 αβ/[(α+β)²(α+β+1)]',
    '2,5,0.4', {
      '计算': function (s) {
        var v = args(s, 3, '参数 α,β,x');
        var a = v[0], b = v[1], x = v[2];
        if (!(a > 0 && a <= 10000)) fail('参数 α 必须在 (0,10000] 内');
        if (!(b > 0 && b <= 10000)) fail('参数 β 必须在 (0,10000] 内');
        if (!(x >= 0 && x <= 1)) fail('取值 x 必须在 [0,1] 内');
        var F = betaInc(a, b, x), S = betaInc(b, a, 1 - x);
        var mean = a / (a + b), variance = a * b / ((a + b) * (a + b) * (a + b + 1));
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(S) + '；均值 = ' + fmt(mean) + '；方差 = ' + fmt(variance);
      }
    });

  /* =====================================================================
   * 21. 贝塔分布分位点
   * ===================================================================== */
  add('distributions-beta-q', 'math', '贝塔分布分位点',
    'Beta(α,β) 分布下侧分位点：输入 α,β,p（0<α,β≤10000，p∈(0,1)），输出 x∈(0,1) 使 P(X≤x)=p；在 [0,1] 上二分 110 次',
    '2,5,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 α,β,p');
        var a = v[0], b = v[1], p = v[2];
        if (!(a > 0 && a <= 10000)) fail('参数 α 必须在 (0,10000] 内');
        if (!(b > 0 && b <= 10000)) fail('参数 β 必须在 (0,10000] 内');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var x = quantileUnit(function (t) { return betaInc(a, b, t); }, p);
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 22. 指数分布分位点
   * ===================================================================== */
  add('distributions-exponential-q', 'math', '指数分布分位点',
    '指数分布（速率 λ>0，均值 1/λ）下侧分位点：输入 λ,p（0<λ≤1e6，p∈(0,1)），输出 x=−ln(1−p)/λ',
    '2,0.9', {
      '计算': function (s) {
        var v = args(s, 2, '参数 λ,p');
        var lambda = v[0], p = v[1];
        if (!(lambda > 0 && lambda <= 1e6)) fail('速率 λ 必须在 (0,1e6] 内');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var x = -Math.log1p(-p) / lambda;
        return '分位点 x = ' + fmt(x) + '；均值 = ' + fmt(1 / lambda);
      }
    });

  /* =====================================================================
   * 23. 威布尔分布累积概率
   * ===================================================================== */
  add('distributions-weibull-cdf', 'math', '威布尔分布累积概率',
    'Weibull(形状 k, 尺度 λ) 分布（k>0，λ>0）：输入 k,λ,x（x≥0），输出 P(X≤x)=1−e^(−(x/λ)^k) 与生存概率 P(X>x)',
    '2,3,2', {
      '计算': function (s) {
        var v = args(s, 3, '参数 k,λ,x');
        var k = v[0], lambda = v[1], x = v[2];
        if (!(k > 0)) fail('形状参数 k 必须大于 0');
        if (!(lambda > 0)) fail('尺度参数 λ 必须大于 0');
        if (x < 0) fail('取值 x 不能为负数');
        var F, S;
        if (x === 0) { F = 0; S = 1; }
        else {
          var t = Math.pow(x / lambda, k);
          if (!isFinite(t) || t > 745) { F = 1; S = 0; }
          else { S = Math.exp(-t); F = -Math.expm1(-t); }
        }
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(S);
      }
    });

  /* =====================================================================
   * 24. 威布尔分布分位点
   * ===================================================================== */
  add('distributions-weibull-q', 'math', '威布尔分布分位点',
    'Weibull(形状 k, 尺度 λ) 下侧分位点：输入 k,λ,p（k>0，λ>0，p∈(0,1)），输出 x=λ·[−ln(1−p)]^(1/k)',
    '2,3,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 k,λ,p');
        var k = v[0], lambda = v[1], p = v[2];
        if (!(k > 0)) fail('形状参数 k 必须大于 0');
        if (!(lambda > 0)) fail('尺度参数 λ 必须大于 0');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var x = lambda * Math.pow(-Math.log1p(-p), 1 / k);
        if (!isFinite(x)) fail('分位点超出可计算范围，请检查参数');
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 25. 逻辑斯谛分布累积概率
   * ===================================================================== */
  add('distributions-logistic-cdf', 'math', '逻辑斯谛分布累积概率',
    'Logistic(位置 μ, 尺度 s) 分布（s>0）：输入 μ,s,x，输出 F(x)=1/(1+e^(−(x−μ)/s)) 与生存概率 1−F(x)',
    '0,1,1.5', {
      '计算': function (s) {
        var v = args(s, 3, '参数 μ,s,x');
        var mu = v[0], scale = v[1], x = v[2];
        if (!(scale > 0)) fail('尺度参数 s 必须大于 0');
        var z = (x - mu) / scale, F;
        if (z >= 0) F = 1 / (1 + Math.exp(-z)); else { var e = Math.exp(z); F = e / (1 + e); }
        return 'P(X ≤ ' + fmt(x) + ') = ' + probFmt(F) + '；P(X > ' + fmt(x) + ') = ' + probFmt(1 - F);
      }
    });

  /* =====================================================================
   * 26. 逻辑斯谛分布分位点
   * ===================================================================== */
  add('distributions-logistic-q', 'math', '逻辑斯谛分布分位点',
    'Logistic(位置 μ, 尺度 s) 分布下侧分位点：输入 μ,s,p（s>0，p∈(0,1)），输出 x=μ+s·ln(p/(1−p))',
    '0,1,0.9', {
      '计算': function (s) {
        var v = args(s, 3, '参数 μ,s,p');
        var mu = v[0], scale = v[1], p = v[2];
        if (!(scale > 0)) fail('尺度参数 s 必须大于 0');
        if (!(p > 0 && p < 1)) fail('概率 p 必须在 (0,1) 内');
        var x = mu + scale * (Math.log(p) - Math.log1p(-p));
        if (!isFinite(x)) fail('分位点超出可计算范围');
        return '分位点 x = ' + fmt(x);
      }
    });

  /* =====================================================================
   * 27. 正态分布拟合
   * ===================================================================== */
  add('distributions-normal-fit', 'math', '正态分布参数拟合',
    '正态分布极大似然拟合（2–5000 个样本，逗号/空格/换行分隔）：输出 μ̂=样本均值、σ̂=sqrt(Σ(x−μ̂)²/n)、对数似然与 AIC；样本全相同（方差为 0）时报错',
    '1,2,3,4,5', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000 });
        var f = fitNorm(x), aic = 2 * f.k - 2 * f.logL;
        return 'μ̂ = ' + fmt(f.mu) + '；σ̂ = ' + fmt(f.sigma) + '；对数似然 logL = ' + fmt(f.logL) + '；AIC = ' + fmt(aic);
      }
    });

  /* =====================================================================
   * 28. 指数分布拟合
   * ===================================================================== */
  add('distributions-exp-fit', 'math', '指数分布参数拟合',
    '指数分布极大似然拟合（2–5000 个非负样本，均值>0）：输出速率 λ̂=1/样本均值、对数似然与 AIC；全为 0 时报错',
    '0.5,1,1.5,2,2.5', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000, nonnegative: true });
        var f = fitExp(x), aic = 2 * f.k - 2 * f.logL;
        return 'λ̂ = ' + fmt(f.rate) + '；样本均值 = ' + fmt(f.mean) + '；对数似然 logL = ' + fmt(f.logL) + '；AIC = ' + fmt(aic);
      }
    });

  /* =====================================================================
   * 29. 泊松分布拟合
   * ===================================================================== */
  add('distributions-poisson-fit', 'math', '泊松分布参数拟合',
    '泊松分布极大似然拟合（2–5000 个非负整数样本）：输出 λ̂=样本均值、对数似然、AIC 与方差均值比（>1.2 提示过度离散，<0.8 提示不足离散）；全为 0 时比值不定义',
    '2,3,3,4,5,5,6,6', {
      '计算': function (s) {
        var x = dataList(s, { label: '计数样本', min: 2, max: 5000, integer: true, intMin: 0, intMax: 1e9 });
        var n = x.length, sum = 0;
        for (var i = 0; i < n; i++) sum += x[i];
        var lambda = sum / n, logL = 0, m2 = 0;
        for (i = 0; i < n; i++) {
          m2 += (x[i] - lambda) * (x[i] - lambda);
          logL += -lambda + (x[i] === 0 ? 0 : x[i] * Math.log(lambda)) - lgamma(x[i] + 1);
        }
        if (lambda === 0) logL = 0;
        var dispersion = lambda > 0 ? (m2 / n) / lambda : NaN;
        var aic = 2 - 2 * logL;
        var note = lambda === 0 ? '均值=0，方差均值比不定义' : (dispersion > 1.2 ? '提示过度离散' : dispersion < 0.8 ? '提示不足离散' : '近似等离散');
        return 'λ̂ = ' + fmt(lambda) + '；对数似然 logL = ' + fmt(logL) + '；AIC = ' + fmt(aic) + '；方差均值比 = ' + (lambda === 0 ? '不定义' : fmt(dispersion)) + '（' + note + '）';
      }
    });

  /* =====================================================================
   * 30. 二项分布拟合
   * ===================================================================== */
  add('distributions-binom-fit', 'math', '二项分布参数拟合',
    '各分组试验数均为 n 的二项分布极大似然拟合：首行为每组试验数 n（1–100000 整数），其后为各组成功次数（0–n 的整数，1–5000 组）；输出 p̂=Σk/(n·组数)、对数似然与 AIC',
    '10\n3,4,5,6,7', {
      '计算': function (s) {
        var ls = linesOf(s);
        if (ls.length < 2) fail('输入须为至少两行：首行每组试验数 n，其后为各组成功次数');
        var nts = argTokens(ls[0], '每组试验数 n');
        if (nts.length !== 1) fail('首行只填写每组试验数 n');
        var n = toInt(nts[0], '每组试验数 n', 1, 100000);
        var ts = argTokens(ls.slice(1).join(' '), '各组成功次数');
        if (ts.length < 1 || ts.length > 5000) fail('成功次数组数须为 1–5000');
        var ks = ts.map(function (t, i) { return toInt(t, '第 ' + (i + 1) + ' 组成功次数', 0, n); });
        var sum = 0; for (var i = 0; i < ks.length; i++) sum += ks[i];
        var p = sum / (n * ks.length), m = ks.length, logL = 0;
        for (i = 0; i < m; i++) {
          logL += lgamma(n + 1) - lgamma(ks[i] + 1) - lgamma(n - ks[i] + 1);
          if (ks[i] > 0) logL += ks[i] * Math.log(p);
          if (n - ks[i] > 0) logL += (n - ks[i]) * Math.log1p(-p);
        }
        if (p === 0 || p === 1) logL = 0; // 全部为 0 或全部为 n 时各次概率均为 1
        return 'p̂ = ' + fmt(p) + '；组数 = ' + m + '；对数似然 logL = ' + fmt(logL) + '；AIC = ' + fmt(2 - 2 * logL);
      }
    });

  /* =====================================================================
   * 31. 几何分布拟合
   * ===================================================================== */
  add('distributions-geometric-fit', 'math', '几何分布参数拟合',
    '几何分布（首次成功所需试验次数，支持 1,2,…）极大似然拟合：输入 2–5000 个正整数，输出 p̂=1/样本均值、对数似然与 AIC；全部为 1 时 p̂=1',
    '1,2,3,4,5', {
      '计算': function (s) {
        var x = dataList(s, { label: '试验次数样本', min: 2, max: 5000, integer: true, intMin: 1, intMax: 1e9 });
        var n = x.length, sum = 0;
        for (var i = 0; i < n; i++) sum += x[i];
        var mean = sum / n, p = 1 / mean, logL = 0;
        if (p === 1) logL = 0;
        else logL = n * Math.log(p) + (sum - n) * Math.log1p(-p);
        return 'p̂ = ' + fmt(p) + '；样本均值 = ' + fmt(mean) + '；对数似然 logL = ' + fmt(logL) + '；AIC = ' + fmt(2 - 2 * logL);
      }
    });

  /* =====================================================================
   * 32. 伽马分布拟合
   * ===================================================================== */
  add('distributions-gamma-fit', 'math', '伽马分布参数拟合',
    '伽马分布极大似然拟合（2–5000 个正样本，形状上限 10000）：由 ln k−ψ(k)=ln(样本均值)−均值(ln x) 用 Newton 法求形状 k̂，尺度 θ̂=样本均值/k̂；输出参数、对数似然与 AIC',
    '0.5,1,1.5,2,3,4,6,8', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000, positive: true });
        var f = fitGamma(x);
        return '形状 k̂ = ' + fmt(f.shape) + '；尺度 θ̂ = ' + fmt(f.scale) + '；对数似然 logL = ' + fmt(f.logL) + '；AIC = ' + fmt(4 - 2 * f.logL);
      }
    });

  /* =====================================================================
   * 33. 贝塔分布拟合
   * ===================================================================== */
  add('distributions-beta-fit', 'math', '贝塔分布参数拟合',
    '贝塔分布矩估计拟合（2–5000 个 (0,1) 内样本，非极大似然）：m=样本均值、v=样本方差，c=m(1−m)/v−1，α̂=mc、β̂=(1−m)c；要求 v>0 且 c>0，输出参数与对数似然',
    '0.1,0.2,0.3,0.4,0.5,0.6,0.8', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000, unitOpen: true });
        var m = meanOf(x), v = 0, sl = 0, sl1 = 0;
        for (var i = 0; i < x.length; i++) { v += (x[i] - m) * (x[i] - m); sl += Math.log(x[i]); sl1 += Math.log1p(-x[i]); }
        v /= x.length;
        if (!(v > 0)) fail('样本方差为 0，无法拟合贝塔分布');
        var c = m * (1 - m) / v - 1;
        if (!(c > 0) || !isFinite(c)) fail('样本方差过大或过小，矩估计无法得到正的 α、β');
        var a = m * c, b = (1 - m) * c;
        if (!isFinite(a) || !isFinite(b) || a <= 0 || b <= 0) fail('矩估计参数超出可计算范围');
        var logL = x.length * (lgamma(a + b) - lgamma(a) - lgamma(b)) + (a - 1) * sl + (b - 1) * sl1;
        if (!isFinite(logL)) fail('对数似然超出可计算范围');
        return 'α̂ = ' + fmt(a) + '；β̂ = ' + fmt(b) + '；对数似然 logL = ' + fmt(logL) + '（矩估计，非极大似然）';
      }
    });

  /* =====================================================================
   * 34. 威布尔分布拟合
   * ===================================================================== */
  add('distributions-weibull-fit', 'math', '威布尔分布参数拟合',
    '威布尔分布极大似然拟合（2–5000 个正样本）：解 Σx^k ln x/Σx^k−1/k−均值(ln x)=0 得形状 k̂（二分法），λ̂=(均值 x^k̂)^(1/k̂)；输出参数、对数似然与 AIC；样本近似常数时报错',
    '1,2,3,4,5,6', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000, positive: true });
        var f = fitWeibull(x);
        return '形状 k̂ = ' + fmt(f.shape) + '；尺度 λ̂ = ' + fmt(f.scale) + '；对数似然 logL = ' + fmt(f.logL) + '；AIC = ' + fmt(4 - 2 * f.logL);
      }
    });

  /* =====================================================================
   * 35. 对数正态分布拟合
   * ===================================================================== */
  add('distributions-lognormal-fit', 'math', '对数正态分布参数拟合',
    '对数正态分布极大似然拟合（2–5000 个正样本）：对 y=ln x 求均值 μ̂ 与总体标准差 σ̂，对数似然含 Jacobian −Σln x；输出参数、对数似然与 AIC',
    '1,2,4,8,16', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 2, max: 5000, positive: true });
        var y = x.map(function (v) { return Math.log(v); });
        var f;
        try { f = fitLogNorm(x); } catch (e) { fail('样本全部相同，无法拟合对数正态分布'); }
        return 'μ̂ = ' + fmt(f.mu) + '；σ̂ = ' + fmt(f.sigma) + '；对数似然 logL = ' + fmt(f.logL) + '；AIC = ' + fmt(4 - 2 * f.logL);
      }
    });

  /* =====================================================================
   * 36. 正态 K-S 检验
   * ===================================================================== */
  add('distributions-ks-normal', 'math', '正态 K-S 拟合优度检验',
    '对 5–5000 个样本做正态 Kolmogorov–Smirnov 检验：用样本均值与总体标准差作为参数，计算 D=max|F_n−Φ|，p 值按渐近 Kolmogorov 分布（含 Stephens 小样本修正）近似；参数由样本估计时 p 偏保守，仅作筛查',
    '1,2,3,4,5,6,7,8', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 5, max: 5000 });
        var f = fitNorm(x), sorted = x.slice().sort(function (a, b) { return a - b; }), n = x.length, D = 0;
        for (var i = 0; i < n; i++) {
          var F = normCdf((sorted[i] - f.mu) / f.sigma);
          D = Math.max(D, (i + 1) / n - F, F - i / n);
        }
        D = Math.max(0, Math.min(1, D));
        var lam = (Math.sqrt(n) + 0.12 + 0.11 / Math.sqrt(n)) * D, p = 0;
        if (lam <= 0) p = 1;
        else {
          for (var k = 1; k <= 200; k++) {
            var term = 2 * (k % 2 === 1 ? 1 : -1) * Math.exp(-2 * k * k * lam * lam);
            p += term;
            if (Math.abs(term) < 1e-16) break;
          }
          p = clamp01(p);
          if (p > 1) p = 1;
        }
        var verdict = p < 0.05 ? '在 α=0.05 下拒绝正态性' : '在 α=0.05 下不拒绝正态性';
        return 'μ̂ = ' + fmt(f.mu) + '；σ̂ = ' + fmt(f.sigma) + '；D = ' + fmt(D) + '；p 近似 = ' + fmt(p) + '；' + verdict + '（参数由样本估计，p 为保守近似）';
      }
    });

  /* =====================================================================
   * 37. Jarque–Bera 正态性检验
   * ===================================================================== */
  add('distributions-jarque-bera', 'math', 'Jarque–Bera 正态性检验',
    '对 8–5000 个样本做 Jarque–Bera 检验：JB=n/6·(S²+(K_ex/4)²)，其中 S 为偏度、K_ex 为超额峰度，渐近服从 χ²(2)，p=exp(−JB/2)；大样本下才可靠',
    '1,2,3,4,5,6,7,8', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 8, max: 5000 });
        var c = centralMoments(x);
        if (!(c.m2 > 0)) fail('样本方差为 0，无法计算偏度与峰度');
        var S = c.m3 / Math.pow(c.m2, 1.5), Kex = c.m4 / (c.m2 * c.m2) - 3;
        var JB = x.length / 6 * (S * S + Kex * Kex / 4);
        var p = Math.exp(-JB / 2);
        if (p < 0) p = 0;
        var verdict = p < 0.05 ? '在 α=0.05 下拒绝正态性' : '在 α=0.05 下不拒绝正态性';
        return '偏度 S = ' + fmt(S) + '；超额峰度 K = ' + fmt(Kex) + '；JB = ' + fmt(JB) + '；p = ' + fmt(p) + '；' + verdict;
      }
    });

  /* =====================================================================
   * 38. 分布拟合 AIC 比较
   * ===================================================================== */
  add('distributions-mle-aic', 'math', '分布拟合 AIC 比较',
    '对同一组 3–5000 个正样本分别拟合正态、对数正态、指数、伽马、威布尔分布（极大似然），输出 logL、参数个数、AIC、ΔAIC、AIC 权重及最优模型；仅用于同数据相对比较，不是绝对拟合优度检验',
    '0.8,1.1,0.9,1.3,1,1.2,0.95,1.15,1.05,1.25,0.85,1.4', {
      '计算': function (s) {
        var x = dataList(s, { label: '样本数据', min: 3, max: 5000, positive: true });
        var n = x.length, models = [];
        function attempt(name, fn, k) {
          try { var f = fn(x); models.push({ name: name, logL: f.logL, k: k, aic: 2 * k - 2 * f.logL, bic: k * Math.log(n) - 2 * f.logL }); } catch (e) { models.push({ name: name, failed: e.message }); }
        }
        attempt('正态', fitNorm, 2);
        attempt('对数正态', fitLogNorm, 2);
        attempt('指数', fitExp, 1);
        attempt('伽马', fitGamma, 2);
        attempt('威布尔', fitWeibull, 2);
        var ok = models.filter(function (m) { return !m.failed; });
        if (ok.length < 2) fail('可用模型不足 2 个，无法比较 AIC（样本可能全部相同）');
        var minAic = Math.min.apply(null, ok.map(function (m) { return m.aic; }));
        var sumW = 0;
        ok.forEach(function (m) { m.delta = m.aic - minAic; m.w = Math.exp(-m.delta / 2); sumW += m.w; });
        ok.forEach(function (m) { m.w /= sumW; });
        ok.sort(function (a, b) { return a.aic - b.aic; });
        var lines = ['模型\tlogL\t参数数\tAIC\tΔAIC\tAIC权重\tBIC'];
        ok.forEach(function (m) {
          lines.push(m.name + '\t' + fmt(m.logL, 8) + '\t' + m.k + '\t' + fmt(m.aic, 8) + '\t' + fmt(m.delta, 8) + '\t' + fmt(m.w, 8) + '\t' + fmt(m.bic, 8));
        });
        var fails = models.filter(function (m) { return m.failed; });
        if (fails.length) lines.push('拟合失败：' + fails.map(function (m) { return m.name + '（' + m.failed + '）'; }).join('；'));
        lines.push('最优模型（AIC 最小）：' + ok[0].name + '；提示：AIC 仅作同一数据的相对比较，不是绝对拟合优度检验');
        return lines.join('\n');
      }
    });

  /* =====================================================================
   * 39. 两正态分布 KL / 重叠距离
   * ===================================================================== */
  add('distributions-kl-normal', 'math', '两正态分布 KL 距离',
    '输入 μ1,σ1,μ2,σ2（σ1,σ2>0），输出 KL(N1‖N2)、KL(N2‖N1) 及对称 Bhattacharyya 距离 −ln∫√(p1p2)dx（均以 nat 为单位）',
    '0,1,1,2', {
      '计算': function (s) {
        var v = args(s, 4, '参数 μ1,σ1,μ2,σ2');
        var m1 = v[0], s1 = v[1], m2 = v[2], s2 = v[3];
        if (!(s1 > 0)) fail('标准差 σ1 必须大于 0');
        if (!(s2 > 0)) fail('标准差 σ2 必须大于 0');
        var dm = m1 - m2;
        var kl12 = Math.log(s2 / s1) + (s1 * s1 + dm * dm) / (2 * s2 * s2) - 0.5;
        var kl21 = Math.log(s1 / s2) + (s2 * s2 + dm * dm) / (2 * s1 * s1) - 0.5;
        var bc = 0.25 * Math.log((s1 * s1 + s2 * s2) / (2 * s1 * s2)) + dm * dm / (4 * (s1 * s1 + s2 * s2));
        if (Math.abs(kl12) < 1e-14) kl12 = 0;
        if (Math.abs(kl21) < 1e-14) kl21 = 0;
        if (Math.abs(bc) < 1e-14) bc = 0;
        return 'KL(N1‖N2) = ' + fmt(kl12) + '；KL(N2‖N1) = ' + fmt(kl21) + '；对称 Bhattacharyya 距离 = ' + fmt(bc);
      }
    });

  /* =====================================================================
   * 40. 离散分布偏度与峰度
   * ===================================================================== */
  add('distributions-skew-kurt', 'math', '离散分布偏度与峰度',
    '输入成对 x,p（x,p,x,p,…，2–2000 对，p≥0 且总和为 1），计算均值、方差、偏度 μ3/σ³ 与超额峰度 μ4/σ⁴−3；方差为 0 时无定义报错',
    '0,0.2,1,0.5,2,0.3', {
      '计算': function (s) {
        var ts = argTokens(s, 'x,p 数据');
        if (ts.length % 2 !== 0) fail('数据必须成对输入：x,p,x,p,…');
        var pairs = ts.length / 2;
        if (pairs < 2 || pairs > 2000) fail('x,p 对数须在 2–2000 之间（当前 ' + pairs + ' 对）');
        var xs = [], ps = [], sumP = 0;
        for (var i = 0; i < pairs; i++) {
          xs.push(toNum(ts[2 * i], '第 ' + (i + 1) + ' 对取值 x'));
          var p = toNum(ts[2 * i + 1], '第 ' + (i + 1) + ' 对概率 p');
          if (p < 0) fail('第 ' + (i + 1) + ' 对概率 p 不能为负数');
          ps.push(p); sumP += p;
        }
        if (Math.abs(sumP - 1) > 1e-6) fail('概率之和必须为 1（当前为 ' + fmt(sumP) + '）');
        var mean = 0;
        for (i = 0; i < pairs; i++) mean += xs[i] * ps[i];
        var m2 = 0, m3 = 0, m4 = 0;
        for (i = 0; i < pairs; i++) {
          var d = xs[i] - mean, d2 = d * d;
          m2 += d2 * ps[i]; m3 += d2 * d * ps[i]; m4 += d2 * d2 * ps[i];
        }
        if (!(m2 > 1e-24)) fail('方差为 0，偏度与峰度无定义');
        var skew = m3 / Math.pow(m2, 1.5), kurt = m4 / (m2 * m2) - 3;
        return '均值 = ' + fmt(mean) + '；方差 = ' + fmt(m2) + '；偏度 = ' + fmt(skew) + '；超额峰度 = ' + fmt(kurt);
      }
    });

  /* ---------- Node 自测（node distributions.js） ---------- */

  function selfTest() {
    var passed = 0, failed = 0, ids = Object.keys(collected);
    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id].actions['计算'](input);
    }
    function pass() { passed++; }
    function bad(msg) { failed++; console.error('失败 ' + msg); }
    function expect(id, input, pattern) {
      try {
        var out = run(id, input);
        if (typeof out === 'string' && out.trim() && !/NaN|Infinity|undefined/.test(out) && (!pattern || pattern.test(out))) pass();
        else bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：输出不符合预期 ' + out);
      } catch (e) { bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：意外抛错 ' + e.message); }
    }
    function expectClose(id, input, re, value, tol) {
      try {
        var out = run(id, input), m = out.match(re);
        if (!m) { bad(id + '：未匹配到数值 ' + out); return; }
        var got = Number(m[1]);
        if (Math.abs(got - value) <= tol) pass();
        else bad(id + '("' + String(input).replace(/\n/g, '\\n') + '")：期望约 ' + value + '，实际 ' + got + '（' + out + '）');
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
      var t = collected[id];
      if (t.cat === 'math' && t.name && t.desc && t.sample && Object.keys(t.actions).length === 1) pass(); else bad(id + ' 元信息不完整');
      try {
        var out = run(id, t.sample);
        if (typeof out === 'string' && out.trim() && !/NaN|Infinity|undefined/.test(out)) pass(); else bad(id + ' 示例输出异常：' + out);
      } catch (e) { bad(id + ' 示例抛错：' + e.message); }
    });

    // 离散分布
    expect('distributions-binomial-cdf', '10,0.5,3', /^P\(X = 3\) = 0\.1171875；P\(X ≤ 3\) = 0\.171875；P\(X > 3\) = 0\.828125$/);
    expect('distributions-binomial-cdf', '5,0,0', /^P\(X = 0\) = 1；P\(X ≤ 0\) = 1；P\(X > 0\) = 0$/);
    expect('distributions-binomial-cdf', '5,1,5', /^P\(X = 5\) = 1；P\(X ≤ 5\) = 1；P\(X > 5\) = 0$/);
    expect('distributions-binomial-q', '10,0.5,0.9', /^分位点 k = 7；F\(7\) = 0\.9453125$/);
    expect('distributions-binomial-q', '10,0.5,0', /分位点 k = 0/);
    expect('distributions-binomial-q', '10,0.5,1', /分位点 k = 10；F\(10\) = 1/);
    expectClose('distributions-poisson-cdf', '3,2', /P\(X = 2\) = ([\d.]+)/, 0.224041807655, 1e-9);
    expectClose('distributions-poisson-cdf', '3,2', /P\(X ≤ 2\) = ([\d.]+)/, 0.423190081127, 1e-9);
    expectClose('distributions-poisson-q', '3,0.9', /分位点 k = (\d+)/, 5, 0);
    expectClose('distributions-hypergeom-cdf', '20,8,5,2', /P\(X = 2\) = ([\d.]+)/, 0.397316821465, 1e-9);
    expectClose('distributions-hypergeom-cdf', '20,8,5,2', /P\(X ≤ 2\) = ([\d.]+)/, 0.703818369453, 1e-9);
    expectClose('distributions-negbin-cdf', '3,0.4,2', /P\(X = 2\) = ([\d.]+)/, 0.13824, 1e-10);
    expectClose('distributions-negbin-cdf', '3,0.4,2', /P\(X ≤ 2\) = ([\d.]+)/, 0.31744, 1e-10);
    expectClose('distributions-geometric-q', '0.3,0.8', /分位点 k = (\d+)/, 5, 0);
    expect('distributions-geometric-q', '0.3,0.8', /F\(5\) = 0\.83193/);

    // 连续分布
    expectClose('distributions-normal-cdf', '0,1,-1,1.96', /P\(-1 < X ≤ 1\.96\) = ([\d.]+)/, 0.81634685092, 1e-8);
    expectClose('distributions-normal-q', '0,1,0.975', /分位点 x = ([\d.]+)/, 1.95996398454, 1e-8);
    expectClose('distributions-lognormal-cdf', '0,1,2', /P\(X ≤ 2\) = ([\d.]+)/, 0.755891404214, 1e-8);
    expect('distributions-lognormal-cdf', '0,1,2', /中位数 = 1；均值 = 1\.6487212707/);
    expectClose('distributions-lognormal-q', '0,1,0.9', /分位点 x = ([\d.]+)/, 3.60222447928, 1e-7);
    expectClose('distributions-t-cdf', '10,2', /P\(T ≤ 2\) = ([\d.]+)/, 0.963305982615, 1e-8);
    expectClose('distributions-t-cdf', '10,2', /双侧 p = ([\d.]+)/, 0.0733880347707, 1e-8);
    expectClose('distributions-t-q', '10,0.975', /分位点 t = ([\d.]+)/, 2.22813885199, 1e-7);
    expectClose('distributions-t-q', '10,0.025', /分位点 t = (-[\d.]+)/, -2.22813885199, 1e-7);
    expectClose('distributions-chisq-cdf', '5,6', /P\(X ≤ 6\) = ([\d.]+)/, 0.693781081587, 1e-8);
    expectClose('distributions-chisq-q', '5,0.95', /分位点 x = ([\d.]+)/, 11.0704976935, 1e-7);
    expectClose('distributions-f-cdf', '3,10,2', /P\(F ≤ 2\) = ([\d.]+)/, 0.821992592625, 1e-8);
    expectClose('distributions-f-cdf', '3,10,2', /P\(F > 2\) = ([\d.]+)/, 0.178007407375, 1e-8);
    expectClose('distributions-f-q', '3,10,0.95', /分位点 x = ([\d.]+)/, 3.70826481905, 1e-7);
    expectClose('distributions-gamma-cdf', '2,3,4', /P\(X ≤ 4\) = ([\d.]+)/, 0.384940011063, 1e-8);
    expectClose('distributions-gamma-q', '2,3,0.9', /分位点 x = ([\d.]+)/, 11.6691605096, 1e-7);
    expectClose('distributions-beta-cdf', '2,5,0.4', /P\(X ≤ 0\.4\) = ([\d.]+)/, 0.76672, 1e-9);
    expectClose('distributions-beta-q', '2,5,0.9', /分位点 x = ([\d.]+)/, 0.510316306551, 1e-8);
    expectClose('distributions-exponential-q', '2,0.9', /分位点 x = ([\d.]+)/, 1.1512925465, 1e-9);
    expectClose('distributions-weibull-cdf', '2,3,2', /P\(X ≤ 2\) = ([\d.]+)/, 0.35881961157, 1e-8);
    expectClose('distributions-weibull-q', '2,3,0.9', /分位点 x = ([\d.]+)/, 4.55228138816, 1e-8);
    expectClose('distributions-logistic-cdf', '0,1,1.5', /P\(X ≤ 1\.5\) = ([\d.]+)/, 0.817574476194, 1e-9);
    expect('distributions-logistic-q', '0,1,0.9', /^分位点 x = 2\.19722457734$/);

    // 拟合与检验
    expect('distributions-normal-fit', '1,2,3,4,5', /^μ̂ = 3；σ̂ = 1\.41421356237；对数似然 logL = -8\.82756061742；AIC = 21\.6551212348$/);
    expect('distributions-exp-fit', '0.5,1,1.5,2,2.5', /^λ̂ = 0\.666666666667；样本均值 = 1\.5；对数似然 logL = -7\.02732554054；AIC = 16\.0546510811$/);
    expectClose('distributions-poisson-fit', '2,3,3,4,5,5,6,6', /λ̂ = ([\d.]+)/, 4.25, 1e-9);
    expectClose('distributions-poisson-fit', '2,3,3,4,5,5,6,6', /对数似然 logL = (-?[\d.]+)/, -14.9929604391, 1e-7);
    expectClose('distributions-binom-fit', '10\n3,4,5,6,7', /p̂ = ([\d.]+)/, 0.5, 1e-9);
    expectClose('distributions-binom-fit', '10\n3,4,5,6,7', /对数似然 logL = (-?[\d.]+)/, -8.85873139349, 1e-7);
    expectClose('distributions-geometric-fit', '1,2,3,4,5', /p̂ = ([\d.]+)/, 1 / 3, 1e-9);
    expectClose('distributions-gamma-fit', '0.5,1,1.5,2,3,4,6,8', /形状 k̂ = ([\d.]+)/, 1.64636976072, 1e-5);
    expectClose('distributions-gamma-fit', '0.5,1,1.5,2,3,4,6,8', /尺度 θ̂ = ([\d.]+)/, 1.97404014428, 1e-5);
    expectClose('distributions-beta-fit', '0.1,0.2,0.3,0.4,0.5,0.6,0.8', /α̂ = ([\d.]+)/, 1.60450819672, 1e-7);
    expectClose('distributions-beta-fit', '0.1,0.2,0.3,0.4,0.5,0.6,0.8', /β̂ = ([\d.]+)/, 2.26844262295, 1e-7);
    expectClose('distributions-weibull-fit', '1,2,3,4,5,6', /形状 k̂ = ([\d.]+)/, 2.19025165116, 1e-8);
    expectClose('distributions-weibull-fit', '1,2,3,4,5,6', /尺度 λ̂ = ([\d.]+)/, 3.95722507189, 1e-8);
    expectClose('distributions-lognormal-fit', '1,2,4,8,16', /μ̂ = ([\d.]+)/, 1.38629436112, 1e-9);
    expectClose('distributions-lognormal-fit', '1,2,4,8,16', /σ̂ = ([\d.]+)/, 0.980258143469, 1e-9);
    expectClose('distributions-lognormal-fit', '1,2,4,8,16', /对数似然 logL = (-?[\d.]+)/, -13.9264678201, 1e-8);
    expectClose('distributions-ks-normal', '1,2,3,4,5,6,7,8', /D = ([\d.]+)/, 0.118654619869, 1e-8);
    expect('distributions-ks-normal', '1,2,3,4,5,6,7,8', /p 近似 = 0?\.?9|p 近似 = 1/);
    expectClose('distributions-jarque-bera', '1,2,3,4,5,6,7,8', /JB = ([\d.]+)/, 0.510959939531, 1e-8);
    expectClose('distributions-jarque-bera', '1,2,3,4,5,6,7,8', /p = ([\d.]+)/, 0.774544650716, 1e-8);
    expect('distributions-mle-aic', '0.8,1.1,0.9,1.3,1,1.2,0.95,1.15,1.05,1.25,0.85,1.4', /^模型\tlogL\t参数数\tAIC\tΔAIC\tAIC权重\tBIC\n/);
    expect('distributions-mle-aic', '0.8,1.1,0.9,1.3,1,1.2,0.95,1.15,1.05,1.25,0.85,1.4', /最优模型（AIC 最小）：(正态|对数正态|指数|伽马|威布尔)/);
    expect('distributions-kl-normal', '0,1,1,2', /KL\(N1‖N2\) = 0\.44314718056；KL\(N2‖N1\) = 1\.30685281944；对称 Bhattacharyya 距离 = 0\.105785887829/);
    expect('distributions-kl-normal', '0,1,0,1', /KL\(N1‖N2\) = 0；KL\(N2‖N1\) = 0；对称 Bhattacharyya 距离 = 0/);
    expectClose('distributions-skew-kurt', '0,0.2,1,0.5,2,0.3', /偏度 = (-?[\d.]+)/, -0.139941690962, 1e-9);
    expectClose('distributions-skew-kurt', '0,0.2,1,0.5,2,0.3', /超额峰度 = (-?[\d.]+)/, -0.960433152853, 1e-9);

    // 边界与非法输入
    expectThrow('distributions-binomial-cdf', '0,0.5,0', /试验数 n/);
    expectThrow('distributions-binomial-cdf', '10,1.2,3', /0 到 1/);
    expectThrow('distributions-binomial-cdf', '10,0.5,11', /成功数 k/);
    expectThrow('distributions-binomial-q', '10,0.5,1.2', /0 到 1/);
    expectThrow('distributions-poisson-cdf', '0,1', /λ/);
    expectThrow('distributions-poisson-cdf', '3,-1', /事件数 k/);
    expectThrow('distributions-poisson-q', '3,1', /q 必须在/);
    expectThrow('distributions-hypergeom-cdf', '10,11,2,1', /成功品数 K/);
    expectThrow('distributions-hypergeom-cdf', '10,5,2,3', /成功数 k/);
    expectThrow('distributions-negbin-cdf', '3,0,2', /p 必须在/);
    expectThrow('distributions-geometric-q', '0.3,1', /q 必须在/);
    expectThrow('distributions-normal-cdf', '0,1,2,1', /a 必须小于上限 b/);
    expectThrow('distributions-normal-cdf', '0,0,1,2', /σ 必须大于 0/);
    expectThrow('distributions-normal-q', '0,1,1', /p 必须在/);
    expectThrow('distributions-lognormal-cdf', '0,1,0', /x 必须大于 0/);
    expectThrow('distributions-lognormal-q', '0,1,0', /p 必须在/);
    expectThrow('distributions-t-cdf', '0,1', /自由度 df/);
    expectThrow('distributions-t-q', '10,0', /概率 p/);
    expectThrow('distributions-chisq-cdf', '5,-1', /不能为负数/);
    expectThrow('distributions-chisq-q', '0,0.5', /自由度 df/);
    expectThrow('distributions-f-cdf', '0,10,1', /df1/);
    expectThrow('distributions-f-q', '3,10,1', /概率 p/);
    expectThrow('distributions-gamma-cdf', '2,0,1', /尺度参数 θ/);
    expectThrow('distributions-gamma-q', '2,3,0', /概率 p/);
    expectThrow('distributions-beta-cdf', '2,5,1.2', /\[0,1\]/);
    expectThrow('distributions-beta-q', '2,0,0.5', /参数 β/);
    expectThrow('distributions-exponential-q', '0,0.5', /速率 λ/);
    expectThrow('distributions-weibull-cdf', '0,1,2', /形状参数 k/);
    expectThrow('distributions-weibull-q', '1,2,1', /概率 p/);
    expectThrow('distributions-logistic-cdf', '0,0,1', /尺度参数 s/);
    expectThrow('distributions-logistic-q', '0,1,0', /概率 p/);
    expectThrow('distributions-normal-fit', '1,1,1', /方差为 0/);
    expectThrow('distributions-normal-fit', '1', /2–5000/);
    expectThrow('distributions-exp-fit', '0,0,0', /均值必须大于 0/);
    expectThrow('distributions-exp-fit', '-1,2', /不能为负数/);
    expectThrow('distributions-poisson-fit', '1,2.5,3', /整数/);
    expect('distributions-poisson-fit', '0,0,0', /λ̂ = 0；.*方差均值比 = 不定义/);
    expectThrow('distributions-binom-fit', '10', /至少两行/);
    expectThrow('distributions-binom-fit', '10\n3,11', /0 到 10/);
    expectThrow('distributions-geometric-fit', '1,0,2', /1 到/);
    expectThrow('distributions-gamma-fit', '1,1,1', /近似常数/);
    expectThrow('distributions-gamma-fit', '1,-2,3', /大于 0/);
    expectThrow('distributions-beta-fit', '0.5,0.5,0.5', /方差为 0/);
    expectThrow('distributions-beta-fit', '0,0.5,1', /\(0,1\)/);
    expectThrow('distributions-weibull-fit', '2,2,2', /近似常数/);
    expectThrow('distributions-lognormal-fit', '1,1,1', /全部相同/);
    expectThrow('distributions-ks-normal', '1,2,3,4', /5–5000/);
    expectThrow('distributions-ks-normal', '2,2,2,2,2', /方差为 0/);
    expectThrow('distributions-jarque-bera', '1,2,3', /8–5000/);
    expectThrow('distributions-jarque-bera', '1,1,1,1,1,1,1,1', /方差为 0/);
    expectThrow('distributions-mle-aic', '1,1,1,1', /可用模型不足/);
    expectThrow('distributions-kl-normal', '0,0,1,1', /σ1/);
    expectThrow('distributions-skew-kurt', '0,0.5,1,0.6', /之和必须为 1/);
    expectThrow('distributions-skew-kurt', '0,0.5,0,0.5', /方差为 0/);
    expectThrow('distributions-skew-kurt', '0,0.5,1', /成对/);
    expectThrow('distributions-normal-cdf', '', /不能为空/);
    expectThrow('distributions-binomial-cdf', '10，0.5，3，4', /需要 3 个数字/);

    var total = passed + failed;
    if (failed === 0) console.log('自测通过：' + passed + '/' + total);
    else { console.error('自测失败：' + failed + '/' + total); process.exitCode = 1; }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
