/* inference.js — 统计推断（20 项）：置信区间、均值/比例检验、效应量、方差分析、列联表与样本量
 * 经典脚本 IIFE；沿用 calc.js 的 calc(id, cat, name, desc, sample, fn) 接口（fn 为逗号分隔的固定个数数值参数）。
 * 全部使用 infer- 前缀并注册到 data 分类，与 analytics.js（ana-*）及 data.js 的工具不重复；需在 calc.js 之后加载。
 * 仅做频率派统计推断；各工具参数说明中注明公式、单位与前提假设，检验结论默认以 α=0.05 为参考。
 * 直接运行 node inference.js 时用内置自测校验全部 20 项，不依赖 calc.js。
 */
(function (root) {
  'use strict';

  var nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  var entries = [];
  var calc = function (id, cat, name, desc, sample, fn) {
    entries.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, fn: fn });
    if (!nodeMain && typeof root.calc === 'function') root.calc(id, cat, name, desc, sample, fn);
  };
  if (!nodeMain && typeof root.calc !== 'function') {
    throw new Error('缺少全局 calc 函数，请先加载 calc.js');
  }

  /* ---------- 参数校验（中文报错）与格式化 ---------- */
  function fail(message) { throw new Error(message); }

  function finite(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(label + '必须是有限数字');
    return value;
  }

  function positive(value, label) {
    finite(value, label);
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function integerAtLeast(value, label, min) {
    if (!Number.isSafeInteger(value) || value < min) fail(label + '必须是大于等于 ' + min + ' 的整数');
    return value;
  }

  function integerRange(value, label, min, max) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      fail(label + '必须是 ' + min + '～' + max + ' 的整数');
    }
    return value;
  }

  function count(value, label) {
    if (!Number.isSafeInteger(value) || value < 0) fail(label + '必须是非负整数');
    return value;
  }

  function proportion(value, label) {
    finite(value, label);
    if (!(value > 0 && value < 1)) fail(label + '必须在 (0, 1) 内');
    return value;
  }

  function confidence(value) {
    finite(value, '置信水平');
    if (!(value > 0 && value < 1)) fail('置信水平必须在 0 与 1 之间（如 0.95）');
    return value;
  }

  function direction(value) {
    if (value !== -1 && value !== 0 && value !== 1) {
      fail('备择方向只能为 -1（左尾 <）、0（双侧 ≠）或 1（右尾 >）');
    }
    return value;
  }

  function fmt(value, unit, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail((label || '计算结果') + '超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    var rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded) + (unit ? ' ' + unit : '');
  }

  function pct(level) { return Number((level * 100).toPrecision(12)); }
  function altName(alt) { return alt === 0 ? '双侧' : (alt === 1 ? '右尾' : '左尾'); }
  function decide(p) { return p < 0.05 ? 'α=0.05 时拒绝 H0' : 'α=0.05 时不拒绝 H0'; }

  /* ---------- 概率分布函数（数值稳定实现，供 Z/t/χ²/F 推断使用） ---------- */
  var SQRT2 = Math.SQRT2;
  var SQRT2PI = Math.sqrt(2 * Math.PI);
  var LN_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
  var LANCZOS = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];

  function lgamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
    var z = x - 1, sum = 0.99999999999980993;
    for (var i = 0; i < 8; i++) sum += LANCZOS[i] / (z + i + 1);
    var t = z + 7.5;
    return LN_SQRT_2PI + (z + 0.5) * Math.log(t) - t + Math.log(sum);
  }

  function gammaSeries(a, x) {
    var ap = a, sum = 1 / a, del = sum;
    for (var n = 1; n <= 2000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-16) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }

  function gammaFraction(a, x) {
    var tiny = 1e-300;
    var b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
    for (var i = 1; i <= 2000; i++) {
      var an = -i * (i - a);
      b += 2;
      d = an * d + b;
      if (Math.abs(d) < tiny) d = tiny;
      c = b + an / c;
      if (Math.abs(c) < tiny) c = tiny;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }

  function gammaP(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) return gammaSeries(a, x);
    return 1 - gammaFraction(a, x);
  }

  function gammaQ(a, x) {
    if (x <= 0) return 1;
    if (x < a + 1) return 1 - gammaSeries(a, x);
    return gammaFraction(a, x);
  }

  function erfc(x) {
    if (x > 40) return 0;
    if (x < -40) return 2;
    if (x >= 0) return x === 0 ? 1 : gammaQ(0.5, x * x);
    return 2 - gammaQ(0.5, x * x);
  }

  function normCdf(x) { return 0.5 * erfc(-x / SQRT2); }
  function normSf(x) { return 0.5 * erfc(x / SQRT2); }

  /* 标准正态分位数：Acklam 有理逼近 + 两步 Halley 修正 */
  function normInv(p) {
    if (!(p > 0 && p < 1)) fail('概率必须在 (0, 1) 内');
    var a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
    var b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
    var c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    var d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
    var plow = 0.02425, phigh = 1 - plow, q, r, x;
    if (p < plow) {
      q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
          ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= phigh) {
      q = p - 0.5;
      r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
          (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
           ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    for (var i = 0; i < 2; i++) {
      var pdf = Math.exp(-0.5 * x * x) / SQRT2PI;
      if (!(pdf > 1e-250)) break;
      var u = (normCdf(x) - p) / pdf;
      x -= u / (1 + x * u / 2);
    }
    return x;
  }

  function zCrit(level) { return -normInv((1 - level) / 2); }

  function zPvalue(z, alt) {
    if (alt === 0) return erfc(Math.abs(z) / SQRT2);
    if (alt === 1) return normSf(z);
    return normCdf(z);
  }

  function betacf(a, b, x) {
    var tiny = 1e-300;
    var qab = a + b, qap = a + 1, qam = a - 1;
    var c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < tiny) d = tiny;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= 2000; m++) {
      var m2 = 2 * m;
      var aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < tiny) d = tiny;
      c = 1 + aa / c;
      if (Math.abs(c) < tiny) c = tiny;
      d = 1 / d;
      h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < tiny) d = tiny;
      c = 1 + aa / c;
      if (Math.abs(c) < tiny) c = tiny;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return h;
  }

  function betainc(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
    return 1 - bt * betacf(b, a, 1 - x) / b;
  }

  /* Student t：双侧尾概率 P(|T| ≥ |t|) 由正则化不完全贝塔给出 */
  function tTwoTail(t, df) { return betainc(df / 2, 0.5, df / (df + t * t)); }

  function tPvalue(t, df, alt) {
    var two = tTwoTail(t, df), half = 0.5 * two;
    if (alt === 0) return two;
    if (alt === 1) return t >= 0 ? half : 1 - half;
    return t <= 0 ? half : 1 - half;
  }

  function tCrit(level, df) {
    var target = (1 - level) / 2, lo = 0, hi = 1;
    while (tTwoTail(hi, df) / 2 > target) {
      hi *= 2;
      if (!(hi < 1e15)) break;
    }
    for (var i = 0; i < 120; i++) {
      var mid = (lo + hi) / 2;
      if (tTwoTail(mid, df) / 2 > target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /* F 分布：CDF 与上尾概率分别用互补自变量，避免 1−CDF 的精度损失 */
  function fCdf(x, d1, d2) {
    if (x <= 0) return 0;
    return betainc(d1 / 2, d2 / 2, d1 * x / (d1 * x + d2));
  }

  function fSf(x, d1, d2) {
    if (x <= 0) return 1;
    return betainc(d2 / 2, d1 / 2, d2 / (d1 * x + d2));
  }

  /* 卡方分位数：上/下尾分别以尾概率为目标做二分，供方差置信区间使用 */
  function chi2UpperCrit(tail, df) {
    var lo = 0, hi = Math.max(1, df);
    while (gammaQ(df / 2, hi / 2) > tail) hi *= 2;
    for (var i = 0; i < 120; i++) {
      var mid = (lo + hi) / 2;
      if (gammaQ(df / 2, mid / 2) > tail) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function chi2LowerCrit(tail, df) {
    var lo = 0, hi = Math.max(1, df);
    while (gammaP(df / 2, hi / 2) < tail) hi *= 2;
    for (var i = 0; i < 120; i++) {
      var mid = (lo + hi) / 2;
      if (gammaP(df / 2, mid / 2) < tail) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function binomPmf(k, n, p) {
    return Math.exp(lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1) +
      k * Math.log(p) + (n - k) * Math.log(1 - p));
  }

  /* ---------- 一、置信区间（8 项） ---------- */

  calc('infer-ci-mean-z', 'data', '均值置信区间（σ 已知，Z 法）',
    'μ 的置信区间 x̄ ± z(1−α/2)·σ/√n；x̄ 样本均值、σ 总体标准差（>0）、n 样本量（1～1000000 的整数）、置信水平（0–1，如 0.95），均值与误差限单位同原始数据。假设：简单随机样本、总体正态或 n 足够大（中心极限定理）、σ 已知。',
    '100,15,36,0.95',
    function (mean, sigma, n, level) {
      finite(mean, '样本均值');
      positive(sigma, '总体标准差');
      integerRange(n, '样本量', 1, 1000000);
      confidence(level);
      var z = zCrit(level);
      var e = z * sigma / Math.sqrt(n);
      return pct(level) + '% 置信区间（Z 法）：[' + fmt(mean - e) + ', ' + fmt(mean + e) + ']，误差限 ±' + fmt(e);
    });

  calc('infer-ci-mean-t', 'data', '均值置信区间（σ 未知，t 法）',
    'μ 的置信区间 x̄ ± t(1−α/2, n−1)·s/√n；x̄ 样本均值、s 样本标准差（>0）、n 样本量（2～1000000 的整数）、置信水平（0–1），均值与误差限单位同原始数据。假设：简单随机样本、总体近似正态（或 n 较大，中心极限定理）、σ 未知。',
    '100,15,16,0.95',
    function (mean, s, n, level) {
      finite(mean, '样本均值');
      positive(s, '样本标准差');
      integerRange(n, '样本量', 2, 1000000);
      confidence(level);
      var df = n - 1;
      var e = tCrit(level, df) * s / Math.sqrt(n);
      return pct(level) + '% 置信区间（t 法，df=' + df + '）：[' + fmt(mean - e) + ', ' + fmt(mean + e) + ']，误差限 ±' + fmt(e);
    });

  calc('infer-ci-proportion', 'data', '比例置信区间（Wilson）',
    '总体比例 p 的 Wilson 得分区间（无量纲，0–1）；x 成功数（0≤x≤n 的整数）、n 试验数（≥1 的整数）、置信水平（0–1，如 0.95）。假设：独立伯努利试验；Wilson 为近似区间，中小样本比 Wald 稳健，但 n 极小时仍应谨慎（可结合二项精确检验）。',
    '55,100,0.95',
    function (x, n, level) {
      integerAtLeast(n, '试验数', 1);
      integerRange(x, '成功数', 0, n);
      confidence(level);
      var z = zCrit(level), z2 = z * z, p = x / n;
      var denom = 1 + z2 / n;
      var center = (p + z2 / (2 * n)) / denom;
      var half = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / denom;
      var low = Math.max(0, center - half), high = Math.min(1, center + half);
      return '样本比例 p̂ = ' + fmt(p) + '；p 的 ' + pct(level) + '% 置信区间（Wilson）：[' + fmt(low) + ', ' + fmt(high) + ']';
    });

  calc('infer-ci-variance', 'data', '方差置信区间（χ² 法）',
    'σ² 的置信区间 [(n−1)s²/χ²(1−α/2), (n−1)s²/χ²(α/2)]，并给出 σ 的区间（单位同原始数据的平方与原始单位）；s² 样本方差（>0）、n 样本量（2～1000000 的整数）、置信水平（0–1）。假设：简单随机样本、总体服从正态分布（对非正态较敏感）。',
    '25,16,0.95',
    function (s2, n, level) {
      positive(s2, '样本方差');
      integerRange(n, '样本量', 2, 1000000);
      confidence(level);
      var df = n - 1, tail = (1 - level) / 2, ss = df * s2;
      var lowVar = ss / chi2UpperCrit(tail, df);
      var highVar = ss / chi2LowerCrit(tail, df);
      return 'σ² 的 ' + pct(level) + '% 置信区间：[' + fmt(lowVar) + ', ' + fmt(highVar) + ']；σ 的 ' +
        pct(level) + '% 置信区间：[' + fmt(Math.sqrt(lowVar)) + ', ' + fmt(Math.sqrt(highVar)) + ']';
    });

  calc('infer-ci-diff-means', 'data', '两均值差置信区间（合并方差 t 法）',
    'μ1−μ2 的置信区间 (x̄1−x̄2) ± t(1−α/2, n1+n2−2)·sp·√(1/n1+1/n2)；均值1、标准差1（>0）、样本量1，均值2、标准差2（>0）、样本量2（三组样本量均为 2～1000000 的整数）、置信水平（0–1），单位同原始数据。假设：两独立随机样本、两总体正态或样本量大、两总体方差相等（合并方差 sp）。',
    '12,3,20,10,2.5,20,0.95',
    function (m1, s1, n1, m2, s2, n2, level) {
      finite(m1, '均值1'); positive(s1, '标准差1'); integerRange(n1, '样本量1', 2, 1000000);
      finite(m2, '均值2'); positive(s2, '标准差2'); integerRange(n2, '样本量2', 2, 1000000);
      confidence(level);
      var df = n1 + n2 - 2;
      var sp2 = ((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df;
      var se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
      var diff = m1 - m2, e = tCrit(level, df) * se;
      return 'μ1−μ2 的 ' + pct(level) + '% 置信区间：[' + fmt(diff - e) + ', ' + fmt(diff + e) +
        ']；均值差 = ' + fmt(diff) + '，标准误 = ' + fmt(se) + '，合并标准差 sp = ' + fmt(Math.sqrt(sp2)) + '，df = ' + df;
    });

  calc('infer-ci-paired', 'data', '配对均值差置信区间',
    '配对差值总体均值 μd 的置信区间 d̄ ± t(1−α/2, n−1)·sd/√n；d̄ 差值均值、sd 差值样本标准差（>0）、n 配对数（2～1000000 的整数）、置信水平（0–1），单位同原始数据。假设：配对差值来自独立随机样本且近似正态（或 n 较大）。',
    '2.5,4,16,0.95',
    function (dbar, sd, n, level) {
      finite(dbar, '差值均值');
      positive(sd, '差值标准差');
      integerRange(n, '配对数', 2, 1000000);
      confidence(level);
      var df = n - 1;
      var e = tCrit(level, df) * sd / Math.sqrt(n);
      return 'μd 的 ' + pct(level) + '% 置信区间（配对 t 法，df=' + df + '）：[' + fmt(dbar - e) + ', ' +
        fmt(dbar + e) + ']，误差限 ±' + fmt(e);
    });

  calc('infer-ci-correlation', 'data', '相关系数置信区间（Fisher z）',
    '总体相关系数 ρ 的 Fisher z 区间：z = atanh(r)，se = 1/√(n−3)，再反变换 tanh；r 样本相关系数（−1<r<1）、n 样本对数（4～1000000 的整数）、置信水平（0–1，如 0.95）；区间无量纲。假设：双变量近似正态、观测独立成对、n≥4。',
    '0.6,30,0.95',
    function (r, n, level) {
      finite(r, '相关系数');
      if (!(r > -1 && r < 1)) fail('相关系数必须在 -1 与 1 之间（不含端点）');
      integerRange(n, '样本对数', 4, 1000000);
      confidence(level);
      var z = Math.atanh(r), half = zCrit(level) / Math.sqrt(n - 3);
      return 'ρ 的 ' + pct(level) + '% 置信区间（Fisher z 变换）：[' + fmt(Math.tanh(z - half)) + ', ' +
        fmt(Math.tanh(z + half)) + ']；样本 r = ' + fmt(r);
    });

  calc('infer-ci-odds-ratio', 'data', '比值比 OR 及置信区间（Woolf）',
    'OR = ad/(bc)，ln(OR) 的 95% 型置信区间 exp(lnOR ± z(1−α/2)·√(1/a+1/b+1/c+1/d))；a,b,c,d 为 2×2 表 [[a,b],[c,d]] 的四格频数（均≥1 的整数；a/b 为病例组暴露/非暴露，c/d 为对照组暴露/非暴露）、置信水平（0–1）。假设：观测独立、各格频数较大（经验上 ≥5）使 ln(OR) 近似正态。',
    '30,20,15,35,0.95',
    function (a, b, c, d, level) {
      integerAtLeast(a, 'a', 1); integerAtLeast(b, 'b', 1); integerAtLeast(c, 'c', 1); integerAtLeast(d, 'd', 1);
      confidence(level);
      var or = a * d / (b * c), ln = Math.log(or);
      var half = zCrit(level) * Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
      return 'OR = ' + fmt(or) + '；ln(OR) = ' + fmt(ln) + '；' + pct(level) + '% 置信区间（Woolf）：[' +
        fmt(Math.exp(ln - half)) + ', ' + fmt(Math.exp(ln + half)) + ']';
    });

  /* ---------- 二、均值与比例检验（8 项） ---------- */

  calc('infer-z-mean', 'data', '单样本均值 Z 检验（σ 已知）',
    'H0: μ=μ0，统计量 z=(x̄−μ0)/(σ/√n)；x̄ 样本均值、σ 总体标准差（>0）、n 样本量（1～1000000 的整数）、μ0 原假设均值（单位同数据）、备择方向（-1 左尾 μ<μ0，0 双侧 μ≠μ0，1 右尾 μ>μ0）。假设：简单随机样本、总体正态或 n 足够大、σ 已知。',
    '102,15,36,100,0',
    function (mean, sigma, n, mu0, alt) {
      finite(mean, '样本均值');
      positive(sigma, '总体标准差');
      integerRange(n, '样本量', 1, 1000000);
      finite(mu0, '原假设均值');
      direction(alt);
      var z = (mean - mu0) / (sigma / Math.sqrt(n));
      var p = zPvalue(z, alt);
      return '单样本 Z 检验：z = ' + fmt(z) + '，p = ' + fmt(p) + '（' + altName(alt) + '）；H0: μ = ' +
        fmt(mu0) + '；' + decide(p);
    });

  calc('infer-t-mean', 'data', '单样本均值 t 检验（σ 未知）',
    'H0: μ=μ0，统计量 t=(x̄−μ0)/(s/√n)，df=n−1；x̄ 样本均值、s 样本标准差（>0）、n 样本量（2～1000000 的整数）、μ0 原假设均值（单位同数据）、备择方向（-1 左尾 μ<μ0，0 双侧，1 右尾 μ>μ0）。假设：简单随机样本、总体近似正态或 n 足够大、σ 未知。',
    '102,15,16,100,0',
    function (mean, s, n, mu0, alt) {
      finite(mean, '样本均值');
      positive(s, '样本标准差');
      integerRange(n, '样本量', 2, 1000000);
      finite(mu0, '原假设均值');
      direction(alt);
      var df = n - 1, t = (mean - mu0) / (s / Math.sqrt(n));
      var p = tPvalue(t, df, alt);
      return '单样本 t 检验（df=' + df + '）：t = ' + fmt(t) + '，p = ' + fmt(p) + '（' + altName(alt) + '）；H0: μ = ' +
        fmt(mu0) + '；' + decide(p);
    });

  calc('infer-t-two', 'data', '两独立样本均值 t 检验（合并方差）',
    'H0: μ1=μ2，统计量 t=(x̄1−x̄2)/(sp·√(1/n1+1/n2))，df=n1+n2−2；均值1、标准差1（>0）、样本量1，均值2、标准差2（>0）、样本量2（样本量均为 2～1000000 的整数）、备择方向（-1 左尾 μ1<μ2，0 双侧，1 右尾 μ1>μ2），单位同数据。假设：两独立随机样本、两总体正态或样本量大、两总体方差相等；方差不齐时不宜用合并方差。',
    '12,3,20,10,2.5,20,0',
    function (m1, s1, n1, m2, s2, n2, alt) {
      finite(m1, '均值1'); positive(s1, '标准差1'); integerRange(n1, '样本量1', 2, 1000000);
      finite(m2, '均值2'); positive(s2, '标准差2'); integerRange(n2, '样本量2', 2, 1000000);
      direction(alt);
      var df = n1 + n2 - 2;
      var sp2 = ((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df;
      var se = Math.sqrt(sp2 * (1 / n1 + 1 / n2));
      var diff = m1 - m2, t = diff / se;
      var p = tPvalue(t, df, alt);
      return '两独立样本 t 检验（合并方差，df=' + df + '）：t = ' + fmt(t) + '，p = ' + fmt(p) + '（' + altName(alt) +
        '）；均值差 = ' + fmt(diff) + '；' + decide(p);
    });

  calc('infer-t-paired', 'data', '配对样本 t 检验',
    'H0: μd=μ0，统计量 t=(d̄−μ0)/(sd/√n)，df=n−1；d̄ 配对差值均值、sd 差值样本标准差（>0）、n 配对数（2～1000000 的整数）、μ0 原假设差值（常取 0，单位同数据）、备择方向（-1 左尾 μd<μ0，0 双侧，1 右尾 μd>μ0）。假设：配对差值独立且近似正态（或 n 较大）。',
    '2.5,4,16,0,0',
    function (dbar, sd, n, mu0, alt) {
      finite(dbar, '差值均值');
      positive(sd, '差值标准差');
      integerRange(n, '配对数', 2, 1000000);
      finite(mu0, '原假设差值');
      direction(alt);
      var df = n - 1, t = (dbar - mu0) / (sd / Math.sqrt(n));
      var p = tPvalue(t, df, alt);
      return '配对 t 检验（df=' + df + '）：t = ' + fmt(t) + '，p = ' + fmt(p) + '（' + altName(alt) + '）；H0: μd = ' +
        fmt(mu0) + '；' + decide(p);
    });

  calc('infer-z-prop-one', 'data', '单样本比例 Z 检验',
    'H0: p=p0，统计量 z=(p̂−p0)/√(p0(1−p0)/n)；x 成功数（0≤x≤n 的整数）、n 试验数（≥1 的整数）、p0 原假设比例（0–1）、备择方向（-1 左尾 p<p0，0 双侧 p≠p0，1 右尾 p>p0）。假设：独立伯努利试验，且 n·p0≥5、n·(1−p0)≥5（正态近似）；条件不满足时请改用二项精确检验。',
    '110,200,0.5,0',
    function (x, n, p0, alt) {
      integerAtLeast(n, '试验数', 1);
      integerRange(x, '成功数', 0, n);
      proportion(p0, 'p0');
      direction(alt);
      if (n * p0 < 5 || n * (1 - p0) < 5) {
        fail('正态近似条件不满足：需 n·p0 ≥ 5 且 n·(1−p0) ≥ 5，请改用二项精确检验');
      }
      var phat = x / n;
      var z = (phat - p0) / Math.sqrt(p0 * (1 - p0) / n);
      var p = zPvalue(z, alt);
      return '单样本比例 Z 检验：p̂ = ' + fmt(phat) + '，z = ' + fmt(z) + '，p = ' + fmt(p) + '（' + altName(alt) +
        '）；H0: p = ' + fmt(p0) + '；' + decide(p);
    });

  calc('infer-z-prop-two', 'data', '两样本比例 Z 检验（合并比例）',
    'H0: p1=p2，统计量 z=(p̂1−p̂2)/√(p̄(1−p̄)(1/n1+1/n2))，p̄=(x1+x2)/(n1+n2)；x1,n1 为第一组成功数与试验数，x2,n2 为第二组成功数与试验数（整数，0≤x≤n，n≥1）、备择方向（-1 左尾 p1<p2，0 双侧，1 右尾 p1>p2）。假设：两独立二项样本且大样本正态近似成立（合并比例下两组的期望成功数与失败数均≥5）。',
    '60,100,45,100,0',
    function (x1, n1, x2, n2, alt) {
      integerAtLeast(n1, '试验数1', 1); integerRange(x1, '成功数1', 0, n1);
      integerAtLeast(n2, '试验数2', 1); integerRange(x2, '成功数2', 0, n2);
      direction(alt);
      var pooled = (x1 + x2) / (n1 + n2);
      if (!(pooled > 0 && pooled < 1)) fail('合并比例不能为 0 或 1（数据无变异，无法进行 Z 检验）');
      var minExp = Math.min(n1 * pooled, n1 * (1 - pooled), n2 * pooled, n2 * (1 - pooled));
      if (minExp < 5) fail('正态近似条件不满足：需两组在合并比例下的期望成功数与失败数均 ≥5');
      var p1 = x1 / n1, p2 = x2 / n2;
      var z = (p1 - p2) / Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
      var p = zPvalue(z, alt);
      return '两样本比例 Z 检验：p̂1 = ' + fmt(p1) + '，p̂2 = ' + fmt(p2) + '，合并比例 = ' + fmt(pooled) +
        '，z = ' + fmt(z) + '，p = ' + fmt(p) + '（' + altName(alt) + '）；' + decide(p);
    });

  calc('infer-binom-exact', 'data', '二项精确检验',
    'H0: p=p0 的精确二项检验；x 成功数（0≤x≤n 的整数）、n 试验数（1～100000 的整数）、p0 原假设比例（0–1）、备择方向（-1 左尾 P(X≤x)，0 双侧，1 右尾 P(X≥x)）。双侧 p 值为所有满足 P(X=k)≤P(X=x)（含容差）的 k 的概率之和（与 scipy binomtest 同定义）；假设独立伯努利试验、n 固定，不依赖正态近似。',
    '7,10,0.5,0',
    function (x, n, p0, alt) {
      integerRange(n, '试验数', 1, 100000);
      integerRange(x, '成功数', 0, n);
      proportion(p0, 'p0');
      direction(alt);
      var phat = x / n, pk = binomPmf(x, n, p0), p = 0, k;
      if (alt === 1) {
        for (k = x; k <= n; k++) p += binomPmf(k, n, p0);
      } else if (alt === -1) {
        for (k = 0; k <= x; k++) p += binomPmf(k, n, p0);
      } else {
        var limit = pk * (1 + 1e-12);
        for (k = 0; k <= n; k++) {
          var pmf = binomPmf(k, n, p0);
          if (pmf <= limit) p += pmf;
        }
      }
      if (p > 1) p = 1;
      if (p < 0) p = 0;
      return '二项精确检验：p̂ = ' + fmt(phat) + '，p = ' + fmt(p) + '（' + altName(alt) + '）；H0: p = ' +
        fmt(p0) + '；' + decide(p);
    });

  /* ---------- 三、方差分析、方差齐性与列联表（3 项） ---------- */

  calc('infer-anova-oneway', 'data', '单因素方差分析（三组汇总）',
    '三组独立样本的单因素 ANOVA：F = MSB/MSW = [SSB/(k−1)]/[SSW/(N−k)]，k=3；依次输入 组1均值、组1标准差（>0）、组1样本量，组2同，组3同（每组样本量 2～1000000 的整数），共 9 个数，均值与标准差单位同数据。H0: μ1=μ2=μ3。假设：三组独立随机样本、各总体正态、方差齐性；拒绝 H0 仅说明至少一组均值不同，不指出具体哪组。',
    '10,2,5,12,2,5,14,2,5',
    function (m1, s1, n1, m2, s2, n2, m3, s3, n3) {
      finite(m1, '组1均值'); positive(s1, '组1标准差'); integerRange(n1, '组1样本量', 2, 1000000);
      finite(m2, '组2均值'); positive(s2, '组2标准差'); integerRange(n2, '组2样本量', 2, 1000000);
      finite(m3, '组3均值'); positive(s3, '组3标准差'); integerRange(n3, '组3样本量', 2, 1000000);
      var bigN = n1 + n2 + n3, dfB = 2, dfW = bigN - 3;
      var grand = (n1 * m1 + n2 * m2 + n3 * m3) / bigN;
      var ssb = n1 * (m1 - grand) * (m1 - grand) + n2 * (m2 - grand) * (m2 - grand) + n3 * (m3 - grand) * (m3 - grand);
      var ssw = (n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2 + (n3 - 1) * s3 * s3;
      var f = (ssb / dfB) / (ssw / dfW);
      var p = fSf(f, dfB, dfW);
      var eta2 = ssb / (ssb + ssw);
      return '单因素方差分析（3 组，df1=2，df2=' + dfW + '）：F = ' + fmt(f) + '，p = ' + fmt(p) +
        '；SSB = ' + fmt(ssb) + '，SSW = ' + fmt(ssw) + '，η² = ' + fmt(eta2) + '；' + decide(p);
    });

  calc('infer-var-f', 'data', '方差齐性 F 检验',
    'H0: σ1²=σ2²，统计量 F = s1²/s2²，df1=n1−1，df2=n2−1；s1,s2 两组样本标准差（>0）、n1,n2 两组样本量（2～1000000 的整数）、备择方向（-1 左尾 σ1²<σ2²，0 双侧 σ1²≠σ2²，1 右尾 σ1²>σ2²）。双侧 p 值取 2·min(P(F≤f), P(F≥f)) 并截断到 1。假设：两独立随机样本、两总体正态；对非正态较敏感。',
    '2.5,11,1.8,11,0',
    function (s1, n1, s2, n2, alt) {
      positive(s1, '标准差1'); integerRange(n1, '样本量1', 2, 1000000);
      positive(s2, '标准差2'); integerRange(n2, '样本量2', 2, 1000000);
      direction(alt);
      var df1 = n1 - 1, df2 = n2 - 1, f = (s1 * s1) / (s2 * s2);
      var right = fSf(f, df1, df2), left = fCdf(f, df1, df2);
      var p = alt === 1 ? right : (alt === -1 ? left : Math.min(1, 2 * Math.min(left, right)));
      return '方差齐性 F 检验（df1=' + df1 + '，df2=' + df2 + '）：F = ' + fmt(f) + '，p = ' + fmt(p) + '（' +
        altName(alt) + '）；H0: σ1² = σ2²；' + decide(p);
    });

  calc('infer-chi2-2x2', 'data', '2×2 列联表卡方检验',
    'H0: 两分类变量独立，Pearson χ² = n(ad−bc)²/[(a+b)(c+d)(a+c)(b+d)]，df=1（不作 Yates 连续性校正）；a,b,c,d 为表格 [[a,b],[c,d]] 的四格频数（非负整数，行、列合计均>0），并输出 Cramér\'s V=√(χ²/n) 与最小期望频数。假设：独立随机观测、各格期望频数均≥5（不满足时本工具拒绝计算，请合并类别或用精确检验）。',
    '25,15,10,30',
    function (a, b, c, d) {
      count(a, 'a'); count(b, 'b'); count(c, 'c'); count(d, 'd');
      var r1 = a + b, r2 = c + d, c1 = a + c, c2 = b + d;
      if (r1 === 0 || r2 === 0 || c1 === 0 || c2 === 0) fail('每行与每列的合计必须大于 0');
      var n = r1 + r2;
      var minExp = Math.min(r1 * c1, r1 * c2, r2 * c1, r2 * c2) / n;
      if (minExp < 5) fail('卡方近似要求所有格期望频数 ≥5（当前最小期望频数 ' + fmt(minExp) + '），请合并类别或改用精确检验');
      var chi2 = n * Math.pow(a * d - b * c, 2) / (r1 * r2 * c1 * c2);
      var p = erfc(Math.sqrt(chi2 / 2));
      var v = Math.sqrt(chi2 / n);
      return "2×2 卡方检验（df=1，未校正）：χ² = " + fmt(chi2) + '，p = ' + fmt(p) + "；Cramér's V = " + fmt(v) +
        '，最小期望频数 = ' + fmt(minExp) + '；' + decide(p);
    });

  /* ---------- 四、效应量与样本量（2 项） ---------- */

  calc('infer-cohen-d', 'data', "Cohen's d / Hedges' g（两独立组）",
    "效应量 Cohen's d = (x̄1−x̄2)/sp，小样本校正 Hedges' g = d·[1−3/(4df−1)]，df=n1+n2−2，sp 为合并标准差；依次输入 均值1、标准差1（>0）、样本量1，均值2、标准差2（>0）、样本量2（样本量 2～1000000 的整数），共 6 个数，均值/标准差同单位，d 与 g 无量纲。假设：两组独立、近似正态且方差齐性；d>0 表示第一组均值更高（0.2/0.5/0.8 常作小/中/大参考，需结合领域判断）。",
    '12,3,20,10,2.5,20',
    function (m1, s1, n1, m2, s2, n2) {
      finite(m1, '均值1'); positive(s1, '标准差1'); integerRange(n1, '样本量1', 2, 1000000);
      finite(m2, '均值2'); positive(s2, '标准差2'); integerRange(n2, '样本量2', 2, 1000000);
      var df = n1 + n2 - 2;
      var sp = Math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df);
      var d = (m1 - m2) / sp;
      var g = d * (1 - 3 / (4 * df - 1));
      return "Cohen's d = " + fmt(d) + "，Hedges' g = " + fmt(g) + '；合并标准差 sp = ' + fmt(sp) + '，df = ' + df;
    });

  calc('infer-sample-size-mean', 'data', '均值估计所需样本量',
    '估计总体均值所需最小样本量 n = ⌈(z(1−α/2)·σ/E)²⌉（向上取整）；σ 总体标准差（>0，可用预调查或文献估计，单位同数据）、E 允许误差限（>0，半宽，单位同数据）、置信水平（0–1，如 0.95）。假设：简单随机抽样、总体正态或大样本正态近似、σ 已知；忽略有限总体校正（不放回抽样时需另乘校正因子）。',
    '10,2,0.95',
    function (sigma, margin, level) {
      positive(sigma, '总体标准差');
      positive(margin, '允许误差');
      confidence(level);
      var z = zCrit(level), raw = Math.pow(z * sigma / margin, 2);
      if (!Number.isFinite(raw) || raw > Number.MAX_SAFE_INTEGER) fail('所需样本量过大，超出可计算范围');
      var n = Math.ceil(raw);
      return '所需最小样本量 n = ' + n + '（向上取整）；z = ' + fmt(z) + '，未取整 n = ' + fmt(raw);
    });

  /* ---------- Node 自测：校验注册信息、示例、数值与非法输入 ---------- */
  function selfTest() {
    var passed = 0, failed = 0;
    function check(ok, message) {
      if (ok) passed++;
      else { failed++; console.error('失败：' + message); }
    }

    var byId = {};
    entries.forEach(function (entry) {
      check(/^infer-[a-z0-9-]+$/.test(entry.id), 'ID 应以 infer- 开头：' + entry.id);
      check(entry.cat === 'data', entry.id + ' 应注册到 data 分类');
      check(!Object.prototype.hasOwnProperty.call(byId, entry.id), 'ID 重复：' + entry.id);
      byId[entry.id] = entry;
      check(typeof entry.fn === 'function', entry.id + ' 缺少计算函数');
      check(typeof entry.name === 'string' && entry.name.length > 0, entry.id + ' 缺少中文名称');
      check(typeof entry.desc === 'string' && entry.desc.length > 0, entry.id + ' 缺少参数/假设说明');
    });
    check(entries.length === 20, '工具数量应为 20，实际 ' + entries.length);

    // 与 calc.js 相同的逗号分隔解析规则
    function parseInput(input) {
      return String(input).split(/[,，]/).map(function (token, index) {
        var s = token.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(Number(s))) {
          fail('第 ' + (index + 1) + ' 个参数不是有效数字：' + token);
        }
        return Number(s);
      });
    }

    function run(id, input) {
      var entry = byId[id];
      if (!entry) fail('未知工具：' + id);
      var args = Array.isArray(input) ? input : parseInput(input);
      if (args.length !== entry.fn.length) fail(id + ' 需要 ' + entry.fn.length + ' 个参数，实际 ' + args.length + ' 个');
      return entry.fn.apply(null, args);
    }

    // 每个工具的示例都必须可按 calc.js 规则解析并正常输出
    entries.forEach(function (entry) {
      try {
        var out = run(entry.id, String(entry.sample));
        check(typeof out === 'string' && out.length > 0 && !/NaN|Infinity|undefined/.test(out),
          entry.id + ' 示例输出异常：' + out);
      } catch (err) {
        check(false, entry.id + ' 示例运行报错：' + err.message);
      }
    });

    function has(id, input, fragments) {
      var out;
      try { out = run(id, input); }
      catch (err) { check(false, id + '(' + input + ') 报错：' + err.message); return; }
      (Array.isArray(fragments) ? fragments : [fragments]).forEach(function (fragment) {
        check(out.indexOf(fragment) >= 0, id + '(' + input + ') 应包含「' + fragment + '」，实际：' + out);
      });
    }

    function throws(id, input, pattern) {
      var raised = null;
      try { run(id, input); }
      catch (err) { raised = err; }
      if (!raised) { check(false, id + '(' + input + ') 应报错却通过'); return; }
      check(pattern.test(raised.message), id + '(' + input + ') 报错信息不匹配：' + raised.message);
    }

    /* 数值核对（参考值由 scipy 1.17 独立计算；下列前缀为截断到 9 位有效数字） */
    has('infer-ci-mean-z', '100,15,36,0.95', ['95.1000900', '104.899909', '4.89990996']);
    has('infer-ci-mean-t', '100,15,16,0.95', ['92.0070642', '107.992935', '7.99293579']);
    has('infer-ci-proportion', '55,100,0.95', ['0.452446029', '0.643854620']);
    has('infer-ci-variance', '25,16,0.95', ['13.6421216', '59.8837030', '3.69352428', '7.73845611']);
    has('infer-ci-diff-means', '12,3,20,10,2.5,20,0.95', ['0.232273792', '3.76772620', '0.873212459', '2.76134025']);
    has('infer-ci-paired', '2.5,4,16,0.95', ['0.368550454', '4.63144954']);
    has('infer-ci-correlation', '0.6,30,0.95', ['0.305842067', '0.789590195']);
    has('infer-ci-odds-ratio', '30,20,15,35,0.95', ['3.5', '1.25276296', '1.52886712', '8.01246872']);
    has('infer-z-mean', '102,15,36,100,0', ['0.8', '0.423710797', '不拒绝 H0']);
    has('infer-z-mean', '104,15,36,100,1', ['0.05479929', '不拒绝 H0']);
    has('infer-z-mean', '104,15,36,100,-1', ['0.945200708']);
    has('infer-t-mean', '102,15,16,100,0', ['0.533333333', '0.601616589']);
    has('infer-t-two', '12,3,20,10,2.5,20,0', ['2.29039333', '0.0276382988', '拒绝 H0']);
    has('infer-t-paired', '2.5,4,16,0,0', ['2.5', '0.0245058032']);
    has('infer-z-prop-one', '110,200,0.5,0', ['0.55', '1.41421356', '0.157299207']);
    has('infer-z-prop-two', '60,100,45,100,0', ['0.6', '0.45', '0.525', '2.12397697', '0.0336720688']);
    has('infer-binom-exact', '7,10,0.5,0', ['0.34375']);
    has('infer-binom-exact', '7,10,0.5,1', ['0.171875']);
    has('infer-binom-exact', '7,10,0.5,-1', ['0.9453125']);
    has('infer-anova-oneway', '10,2,5,12,2,5,14,2,5', ['F = 5，p', '0.0263360956', 'SSB = 40', 'SSW = 48', '0.454545454']);
    has('infer-var-f', '2.5,11,1.8,11,0', ['1.92901234', '0.315113958']);
    has('infer-var-f', '2.5,11,1.8,11,1', ['0.157556979']);
    has('infer-chi2-2x2', '25,15,10,30', ['11.4285714', '0.000723232716', '0.377964473', '17.5']);
    has('infer-cohen-d', '12,3,20,10,2.5,20', ['2.76134025', '0.724285968', '0.709896180']);
    has('infer-sample-size-mean', '10,2,0.95', ['n = 97', '1.95996398', '96.0364705']);

    /* 非法输入 / 边界校验 */
    throws('infer-ci-mean-z', [100, 0, 36, 0.95], /总体标准差必须大于 0/);
    throws('infer-ci-mean-z', [100, 15, 0, 0.95], /样本量必须是 1～1000000 的整数/);
    throws('infer-ci-mean-z', [100, 15, 36, 1], /置信水平必须在 0 与 1 之间/);
    throws('infer-ci-mean-t', [100, 15, 1, 0.95], /样本量必须是 2～1000000 的整数/);
    throws('infer-ci-mean-t', [100, -1, 16, 0.95], /样本标准差必须大于 0/);
    throws('infer-ci-proportion', [101, 100, 0.95], /成功数必须是 0～100 的整数/);
    throws('infer-ci-proportion', [-1, 100, 0.95], /成功数必须是 0～100 的整数/);
    throws('infer-ci-proportion', [5, 0, 0.95], /试验数必须是大于等于 1 的整数/);
    throws('infer-ci-variance', [0, 16, 0.95], /样本方差必须大于 0/);
    throws('infer-ci-variance', [25, 1, 0.95], /样本量必须是 2～1000000 的整数/);
    throws('infer-ci-diff-means', [12, 3, 1, 10, 2.5, 20, 0.95], /样本量1必须是 2～1000000 的整数/);
    throws('infer-ci-diff-means', [12, 3, 20, 10, 0, 20, 0.95], /标准差2必须大于 0/);
    throws('infer-ci-paired', [2.5, 0, 16, 0.95], /差值标准差必须大于 0/);
    throws('infer-ci-paired', [2.5, 4, 1, 0.95], /配对数必须是 2～1000000 的整数/);
    throws('infer-ci-correlation', [1, 30, 0.95], /相关系数必须在 -1 与 1 之间/);
    throws('infer-ci-correlation', [0.6, 3, 0.95], /样本对数必须是 4～1000000 的整数/);
    throws('infer-ci-odds-ratio', [0, 20, 15, 35, 0.95], /a必须是大于等于 1 的整数/);
    throws('infer-ci-odds-ratio', [30, 20, 15, 35, 1], /置信水平必须在 0 与 1 之间/);
    throws('infer-z-mean', [102, 15, 36, 100, 2], /备择方向只能为/);
    throws('infer-z-mean', [102, 0, 36, 100, 0], /总体标准差必须大于 0/);
    throws('infer-t-mean', [102, 15, 1, 100, 0], /样本量必须是 2～1000000 的整数/);
    throws('infer-t-two', [12, 3, 20, 10, 2.5, 1, 0], /样本量2必须是 2～1000000 的整数/);
    throws('infer-t-two', [12, 3, 20, 10, 0, 20, 0], /标准差2必须大于 0/);
    throws('infer-t-paired', [2.5, 4, 16, 0, -2], /备择方向只能为/);
    throws('infer-t-paired', [2.5, -4, 16, 0, 0], /差值标准差必须大于 0/);
    throws('infer-z-prop-one', [110, 200, 0.01, 0], /正态近似条件不满足/);
    throws('infer-z-prop-one', [201, 200, 0.5, 0], /成功数必须是 0～200 的整数/);
    throws('infer-z-prop-one', [110, 200, 1, 0], /p0必须在 \(0, 1\) 内/);
    throws('infer-z-prop-two', [0, 10, 0, 10, 0], /合并比例不能为 0 或 1/);
    throws('infer-z-prop-two', [100, 100, 95, 100, 0], /正态近似条件不满足/);
    throws('infer-z-prop-two', [60, 100, 45, 100, 3], /备择方向只能为/);
    throws('infer-binom-exact', [7, 10, 0, 0], /p0必须在 \(0, 1\) 内/);
    throws('infer-binom-exact', [7, 100001, 0.5, 0], /试验数必须是 1～100000 的整数/);
    throws('infer-binom-exact', [11, 10, 0.5, 0], /成功数必须是 0～10 的整数/);
    throws('infer-anova-oneway', [10, 2, 5, 12, 2, 1, 14, 2, 5], /组2样本量必须是 2～1000000 的整数/);
    throws('infer-anova-oneway', [10, 0, 5, 12, 2, 5, 14, 2, 5], /组1标准差必须大于 0/);
    throws('infer-var-f', [2.5, 11, 1.8, 11, 5], /备择方向只能为/);
    throws('infer-var-f', [2.5, 1, 1.8, 11, 0], /样本量1必须是 2～1000000 的整数/);
    throws('infer-chi2-2x2', [0, 0, 0, 0], /每行与每列的合计必须大于 0/);
    throws('infer-chi2-2x2', [-1, 2, 3, 4], /a必须是非负整数/);
    throws('infer-chi2-2x2', [20, 1, 1, 5], /卡方近似要求所有格期望频数 ≥5/);
    throws('infer-cohen-d', [12, 3, 20, 10, 0, 20], /标准差2必须大于 0/);
    throws('infer-cohen-d', [12, 3, 1, 10, 2.5, 20], /样本量1必须是 2～1000000 的整数/);
    throws('infer-sample-size-mean', [10, 0, 0.95], /允许误差必须大于 0/);
    throws('infer-sample-size-mean', [10, 2, 1.2], /置信水平必须在 0 与 1 之间/);
    throws('infer-sample-size-mean', [0, 2, 0.95], /总体标准差必须大于 0/);

    if (failed) {
      console.error('inference.js 自测失败：' + failed + ' 项断言未通过，' + passed + ' 项通过。');
      process.exitCode = 1;
    } else {
      console.log('inference.js 自测通过：' + passed + ' 项断言（20 个 infer-* 工具）。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
