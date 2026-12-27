/* optics.js - 光学计算：几何光学、波动光学、光度学
 * 依赖父级全局 calc(id, cat, name, params, defaults, fn)。
 * 单位见各参数；角度统一用 rad，长度按公式使用 cm 或 m，不做单位换算。
 */
(function (root) {
  'use strict';

  var calc = root.calc;
  if (typeof calc !== 'function') throw new Error('缺少全局 calc');

  function fail(message) { throw new Error(message); }

  function pos(x, name) {
    if (!Number.isFinite(x) || !(x > 0)) fail(name + ' 必须为正有限数');
    return x;
  }

  function nonneg(x, name) {
    if (!Number.isFinite(x) || x < 0) fail(name + ' 必须为非负有限数');
    return x;
  }

  function nonzero(x, name) {
    if (!Number.isFinite(x) || x === 0) fail(name + ' 必须为非零有限数');
    return x;
  }

  function integer(x, name) {
    if (!Number.isInteger(x)) fail(name + ' 必须为整数');
    return x;
  }

  function asin(x, name) {
    if (!(x >= -1 && x <= 1)) fail(name + ' 超出 [-1, 1]');
    return Math.asin(x);
  }

  function fmt(x, unit) {
    if (!Number.isFinite(x)) fail('计算结果不是有限数');
    if (Object.is(x, -0)) x = 0;
    var s = String(Number(x.toPrecision(12)));
    return unit ? s + ' ' + unit : s;
  }

  /* ---------- 几何光学 ---------- */

  calc('opt-lens-image', 'physics', '薄透镜像距',
    '焦距 f (cm), 物距 u (cm)（f≠0, u>0, u≠f）', '10,30',
    function (f, u) {
      nonzero(f, '焦距');
      pos(u, '物距');
      if (u === f) fail('物距不能等于焦距');
      return fmt(f * u / (u - f), 'cm');
    });

  calc('opt-lens-mag', 'physics', '薄透镜横向放大率',
    '物距 u (cm), 像距 v (cm)（u>0；v 可为负）', '30,15',
    function (u, v) {
      pos(u, '物距');
      if (!Number.isFinite(v)) fail('像距必须为有限数');
      return fmt(-v / u);
    });

  calc('opt-mirror-focal', 'physics', '球面镜焦距',
    '曲率半径 R (cm)（R≠0；凹面取正，凸面取负）', '20',
    function (R) {
      nonzero(R, '曲率半径');
      return fmt(R / 2, 'cm');
    });

  calc('opt-snell', 'physics', '斯涅尔折射角',
    '入射折射率 n1, 入射角 θ1 (rad), 折射率 n2（n1,n2>0, 0≤θ1≤π/2, |n1·sinθ1/n2|≤1）', '1,0.5,1.5',
    function (n1, theta1, n2) {
      pos(n1, 'n1');
      pos(n2, 'n2');
      if (!(theta1 >= 0 && theta1 <= Math.PI / 2)) fail('入射角 θ1 需在 [0, π/2]');
      return fmt(asin(n1 * Math.sin(theta1) / n2, '折射角'), 'rad');
    });

  calc('opt-critical-angle', 'physics', '全反射临界角',
    '光密介质折射率 n1, 光疏介质折射率 n2（n1>n2>0）', '1.5,1',
    function (n1, n2) {
      pos(n1, 'n1');
      pos(n2, 'n2');
      if (!(n1 > n2)) fail('需 n1 > n2');
      return fmt(Math.asin(n2 / n1), 'rad');
    });

  calc('opt-lensmaker', 'physics', '透镜制造者公式',
    '折射率 n, 第一面曲率半径 R1 (cm), 第二面曲率半径 R2 (cm)（n>0, n≠1, R1,R2≠0, 1/R1≠1/R2）', '1.5,20,-20',
    function (n, R1, R2) {
      pos(n, '折射率');
      if (n === 1) fail('折射率不能为 1');
      nonzero(R1, 'R1');
      nonzero(R2, 'R2');
      var k = (n - 1) * (1 / R1 - 1 / R2);
      if (k === 0) fail('焦距趋于无穷');
      return fmt(1 / k, 'cm');
    });

  calc('opt-two-lens', 'physics', '双透镜组合焦距',
    '第一透镜焦距 f1 (cm), 第二透镜焦距 f2 (cm), 间距 d (cm)（f1,f2≠0, d≥0, f1+f2≠d）', '10,15,5',
    function (f1, f2, d) {
      nonzero(f1, 'f1');
      nonzero(f2, 'f2');
      nonneg(d, '间距');
      var den = f1 + f2 - d;
      if (den === 0) fail('组合焦距趋于无穷');
      return fmt(f1 * f2 / den, 'cm');
    });

  calc('opt-prism-min', 'physics', '棱镜最小偏向角',
    '棱镜折射率 n, 顶角 A (rad)（n>0, 0<A<π, |n·sin(A/2)|≤1）', '1.5,1',
    function (n, A) {
      pos(n, '折射率');
      if (!(A > 0 && A < Math.PI)) fail('顶角 A 需在 (0, π)');
      return fmt(2 * asin(n * Math.sin(A / 2), 'n·sin(A/2)') - A, 'rad');
    });

  /* ---------- 波动光学 ---------- */

  calc('opt-double-slit-spacing', 'physics', '双缝干涉条纹间距',
    '波长 λ (m), 屏距 L (m), 缝距 d (m)（λ>0, L≥0, d>0）', '5e-7,1,0.001',
    function (lambda, L, d) {
      pos(lambda, '波长');
      nonneg(L, '屏距');
      pos(d, '缝距');
      return fmt(lambda * L / d, 'm');
    });

  calc('opt-double-slit-angle', 'physics', '双缝干涉角位置',
    '缝距 d (m), 级次 k (整数), 波长 λ (m)（d>0, λ>0, |k·λ/d|≤1）', '0.001,1,5e-7',
    function (d, k, lambda) {
      pos(d, '缝距');
      integer(k, '级次');
      pos(lambda, '波长');
      return fmt(asin(k * lambda / d, 'k·λ/d'), 'rad');
    });

  calc('opt-single-slit-min', 'physics', '单缝衍射暗纹角',
    '缝宽 a (m), 暗纹级次 k (非零整数), 波长 λ (m)（a>0, λ>0, |k·λ/a|≤1）', '0.0001,1,5e-7',
    function (a, k, lambda) {
      pos(a, '缝宽');
      integer(k, '级次');
      if (k === 0) fail('暗纹级次不能为 0');
      pos(lambda, '波长');
      return fmt(asin(k * lambda / a, 'k·λ/a'), 'rad');
    });

  calc('opt-grating-resolve', 'physics', '光栅分辨本领',
    '级次 k (正整数), 总刻线数 N (正整数)（k>0, N>0）', '2,1000',
    function (k, N) {
      integer(k, '级次');
      integer(N, '刻线数');
      pos(k, '级次');
      pos(N, '刻线数');
      return fmt(k * N);
    });

  calc('opt-rayleigh', 'physics', '瑞利判据角分辨',
    '波长 λ (m), 口径 D (m)（λ>0, D>0）', '5e-7,0.002',
    function (lambda, D) {
      pos(lambda, '波长');
      pos(D, '口径');
      return fmt(1.22 * lambda / D, 'rad');
    });

  calc('opt-thin-film', 'physics', '薄膜干涉厚度',
    '薄膜折射率 n, 波长 λ (m), 级次 k (非负整数)（n>0, λ>0, k≥0；反射相长，含半波损失）', '1.5,5e-7,0',
    function (n, lambda, k) {
      pos(n, '折射率');
      pos(lambda, '波长');
      integer(k, '级次');
      if (k < 0) fail('级次不能为负');
      return fmt((k + 0.5) * lambda / (2 * n), 'm');
    });

  /* ---------- 光度学 ---------- */

  calc('opt-illuminance', 'physics', '点光源照度',
    '发光强度 I (cd), 距离 d (m)（I≥0, d>0）', '100,2',
    function (I, d) {
      nonneg(I, '发光强度');
      pos(d, '距离');
      return fmt(I / (d * d), 'lx');
    });

  calc('opt-luminous-flux', 'physics', '光通量',
    '照度 E (lx), 面积 A (m²)（E≥0, A≥0）', '500,2',
    function (E, A) {
      nonneg(E, '照度');
      nonneg(A, '面积');
      return fmt(E * A, 'lm');
    });

  calc('opt-luminance', 'physics', '光源亮度',
    '发光强度 I (cd), 发光面积 A (m²), 法线与视线夹角 θ (rad)（I≥0, A>0, 0≤θ<π/2）', '100,0.5,0',
    function (I, A, theta) {
      nonneg(I, '发光强度');
      pos(A, '发光面积');
      if (!(theta >= 0 && theta < Math.PI / 2)) fail('夹角 θ 需在 [0, π/2)');
      return fmt(I / (A * Math.cos(theta)), 'cd/m²');
    });

  calc('opt-solid-angle', 'physics', '圆锥立体角',
    '圆锥半顶角 θ (rad)（0≤θ≤π）', '1',
    function (theta) {
      if (!(theta >= 0 && theta <= Math.PI)) fail('半顶角 θ 需在 [0, π]');
      return fmt(2 * Math.PI * (1 - Math.cos(theta)), 'sr');
    });

  calc('opt-intensity-flux', 'physics', '发光强度',
    '光通量 Φ (lm), 立体角 Ω (sr)（Φ≥0, Ω>0）', '1000,2',
    function (Phi, Omega) {
      nonneg(Phi, '光通量');
      pos(Omega, '立体角');
      return fmt(Phi / Omega, 'cd');
    });

  calc('opt-efficacy', 'physics', '光视效能',
    '光通量 Φ (lm), 电功率 P (W)（Φ≥0, P>0）', '800,10',
    function (Phi, P) {
      nonneg(Phi, '光通量');
      pos(P, '电功率');
      return fmt(Phi / P, 'lm/W');
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
