/* hydraulics.js — 水力学教学计算（20 项：明渠断面、堰流、闸孔出流、水跃）
   依赖父级全局 calc(id, cat, 名称, 参数说明, 默认参数示例, fn)，cat 固定为 eng，id 前缀 hydro-。
   与 fluid.js 分工：fluid.js 为流体力学通用公式（含单独曼宁流速 fl-manning、弗劳德数 fl-froude 等），
   本文件只做水力学课程中的明渠/堰流/水跃计算，不重复其独立条目。
   仅用于教学演算，不构成工程设计与安全建议。公式中 g = 9.80665 m/s²。 */
(function () {
  'use strict';

  if (typeof calc !== 'function') throw new Error('缺少全局 calc 函数');

  const G = 9.80665;
  const PI = Math.PI;

  function fmt(x) {
    if (!Number.isFinite(x)) throw new Error('计算结果超出可计算范围');
    if (Object.is(x, -0)) x = 0;
    return String(+x.toPrecision(10));
  }

  function line(label, x, unit) {
    return label + ' = ' + fmt(x) + ' ' + unit;
  }

  function pos(name, x) {
    if (!(x > 0)) throw new Error(name + '必须大于 0');
  }

  function nonneg(name, x) {
    if (!(x >= 0)) throw new Error(name + '不能为负数');
  }

  function unitRange(name, x, lo, hi) {
    if (!(x > lo && x <= hi)) throw new Error(name + '必须在 (' + lo + ', ' + hi + '] 内');
  }

  // ---------- 断面几何与曼宁流量 ----------
  function rectSection(b, h, n, S) {
    pos('渠底宽', b); pos('水深', h); pos('曼宁糙率', n); pos('渠底坡度', S);
    const A = b * h;
    const P = b + 2 * h;
    const R = A / P;
    const T = b;
    const V = Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
    const Q = A * V;
    return [
      line('过水面积 A', A, 'm²'),
      line('湿周 P', P, 'm'),
      line('水力半径 R', R, 'm'),
      line('水面宽 T', T, 'm'),
      line('平均流速 V', V, 'm/s'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  function trapSection(b, m, h, n, S) {
    pos('渠底宽', b); nonneg('边坡系数', m); pos('水深', h); pos('曼宁糙率', n); pos('渠底坡度', S);
    const A = (b + m * h) * h;
    const P = b + 2 * h * Math.sqrt(1 + m * m);
    const R = A / P;
    const T = b + 2 * m * h;
    const V = Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
    const Q = A * V;
    return [
      line('过水面积 A', A, 'm²'),
      line('湿周 P', P, 'm'),
      line('水力半径 R', R, 'm'),
      line('水面宽 T', T, 'm'),
      line('平均流速 V', V, 'm/s'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  function triSection(m, h, n, S) {
    pos('边坡系数', m); pos('水深', h); pos('曼宁糙率', n); pos('渠底坡度', S);
    const A = m * h * h;
    const P = 2 * h * Math.sqrt(1 + m * m);
    const R = A / P;
    const T = 2 * m * h;
    const V = Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
    const Q = A * V;
    return [
      line('过水面积 A', A, 'm²'),
      line('湿周 P', P, 'm'),
      line('水力半径 R', R, 'm'),
      line('水面宽 T', T, 'm'),
      line('平均流速 V', V, 'm/s'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  function circSection(D, h, n, S) {
    pos('直径', D); pos('曼宁糙率', n); pos('渠底坡度', S);
    if (!(h > 0 && h < D)) throw new Error('水深必须大于 0 且小于直径 D（非满流）');
    const theta = 2 * Math.acos(1 - 2 * h / D);
    const A = D * D / 8 * (theta - Math.sin(theta));
    const P = D * theta / 2;
    const T = 2 * Math.sqrt(h * (D - h));
    const R = A / P;
    const V = Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
    const Q = A * V;
    return [
      line('圆心角 θ', theta, 'rad'),
      line('过水面积 A', A, 'm²'),
      line('湿周 P', P, 'm'),
      line('水面宽 T', T, 'm'),
      line('水力半径 R', R, 'm'),
      line('平均流速 V', V, 'm/s'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  // ---------- 谢才公式 ----------
  function chezy(C, A, R, S) {
    pos('谢才系数', C); pos('过水面积', A); pos('水力半径', R); pos('水力坡度', S);
    const V = C * Math.sqrt(R * S);
    const Q = A * V;
    return [
      line('平均流速 V', V, 'm/s'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  // ---------- 临界流与比能 ----------
  function criticalDepth(q) {
    pos('单宽流量', q);
    const yc = Math.cbrt(q * q / G);
    const vc = q / yc;
    const Ec = 1.5 * yc;
    return [
      line('临界水深 yc', yc, 'm'),
      line('临界流速 vc', vc, 'm/s'),
      line('临界比能 Ec', Ec, 'm')
    ].join('\n');
  }

  function specificEnergy(y, q) {
    pos('实际水深', y); pos('单宽流量', q);
    const E = y + q * q / (2 * G * y * y);
    const yc = Math.cbrt(q * q / G);
    const state = Math.abs(y - yc) <= 1e-12 * Math.max(1, yc) ? '临界流'
      : (y > yc ? '缓流（y > yc）' : '急流（y < yc）');
    return [
      line('断面比能 E', E, 'm'),
      line('临界水深 yc', yc, 'm'),
      '流态：' + state
    ].join('\n');
  }

  function rectManningQ(y, b, n, S) {
    const A = b * y;
    const P = b + 2 * y;
    const R = A / P;
    return A * Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
  }

  function normalDepth(Q, b, n, S) {
    pos('流量', Q); pos('渠底宽', b); pos('曼宁糙率', n); pos('渠底坡度', S);
    let lo = 0;
    let hi = 1;
    while (rectManningQ(hi, b, n, S) < Q) {
      hi *= 2;
      if (hi > 1e9) throw new Error('未找到正常水深，请检查输入');
    }
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (rectManningQ(mid, b, n, S) < Q) lo = mid; else hi = mid;
    }
    const y0 = (lo + hi) / 2;
    const V = Q / (b * y0);
    return [
      line('正常水深 y0', y0, 'm'),
      line('平均流速 V', V, 'm/s')
    ].join('\n');
  }

  function criticalSlope(Q, b, n) {
    pos('流量', Q); pos('渠底宽', b); pos('曼宁糙率', n);
    const q = Q / b;
    const yc = Math.cbrt(q * q / G);
    const A = b * yc;
    const P = b + 2 * yc;
    const Rc = A / P;
    const Sc = Math.pow(Q * n / (A * Math.pow(Rc, 2 / 3)), 2);
    return [
      line('临界水深 yc', yc, 'm'),
      line('临界水力半径 Rc', Rc, 'm'),
      line('临界底坡 Sc', Sc, '（无量纲）')
    ].join('\n');
  }

  function bestTrap(m) {
    nonneg('边坡系数', m);
    const beta = 2 * (Math.sqrt(1 + m * m) - m);
    return [
      line('水力最佳宽深比 b/h', beta, '（无量纲）'),
      line('水力半径与水深比 R/h', 0.5, '（无量纲）'),
      line('过水面积系数 A/h²', beta + m, '（无量纲）')
    ].join('\n');
  }

  // ---------- 水跃 ----------
  function conjugateDepth(y1, v1) {
    pos('跃前水深', y1); pos('跃前流速', v1);
    const Fr1 = v1 / Math.sqrt(G * y1);
    if (!(Fr1 > 1)) throw new Error('跃前断面须为急流（要求 Fr₁ > 1）');
    const y2 = y1 / 2 * (Math.sqrt(1 + 8 * Fr1 * Fr1) - 1);
    const v2 = y1 * v1 / y2;
    return [
      line('跃前弗劳德数 Fr₁', Fr1, '（无量纲）'),
      line('跃后水深 y₂', y2, 'm'),
      line('跃后流速 v₂', v2, 'm/s')
    ].join('\n');
  }

  function jumpLoss(y1, y2) {
    pos('跃前水深', y1); pos('跃后水深', y2);
    if (!(y2 > y1)) throw new Error('跃后水深必须大于跃前水深');
    const dE = Math.pow(y2 - y1, 3) / (4 * y1 * y2);
    return line('水跃能量损失 ΔE', dE, 'm');
  }

  function jumpLength(y1, y2) {
    pos('跃前水深', y1); pos('跃后水深', y2);
    if (!(y2 > y1)) throw new Error('跃后水深必须大于跃前水深');
    const Lj = 6.9 * (y2 - y1);
    return line('水跃长度 Lj', Lj, 'm');
  }

  function jumpEfficiency(y1, y2) {
    pos('跃前水深', y1); pos('跃后水深', y2);
    if (!(y2 > y1)) throw new Error('跃后水深必须大于跃前水深');
    const q = Math.sqrt(G * y1 * y2 * (y1 + y2) / 2);
    const v1 = q / y1;
    const v2 = q / y2;
    const E1 = y1 + v1 * v1 / (2 * G);
    const E2 = y2 + v2 * v2 / (2 * G);
    const dE = E1 - E2;
    const eta = dE / E1 * 100;
    return [
      line('跃前比能 E₁', E1, 'm'),
      line('跃后比能 E₂', E2, 'm'),
      line('水跃能量损失 ΔE', dE, 'm'),
      line('消能率 η', eta, '%')
    ].join('\n');
  }

  // ---------- 堰流 ----------
  function rectWeir(Cd, b, H) {
    unitRange('流量系数', Cd, 0, 1); pos('堰顶宽度', b); pos('堰上水头', H);
    const Q = (2 / 3) * Cd * b * Math.sqrt(2 * G) * Math.pow(H, 1.5);
    return line('流量 Q', Q, 'm³/s');
  }

  function triWeir(Cd, thetaDeg, H) {
    unitRange('流量系数', Cd, 0, 1);
    if (!(thetaDeg > 0 && thetaDeg < 180)) throw new Error('缺口顶角必须在 (0, 180)° 内');
    pos('堰上水头', H);
    const Q = (8 / 15) * Cd * Math.tan(thetaDeg * PI / 360) * Math.sqrt(2 * G) * Math.pow(H, 2.5);
    return line('流量 Q', Q, 'm³/s');
  }

  function trapWeir(Cd, b, thetaDeg, H) {
    unitRange('流量系数', Cd, 0, 1);
    nonneg('堰顶宽', b);
    if (!(thetaDeg > 0 && thetaDeg < 180)) throw new Error('侧边夹角必须在 (0, 180)° 内');
    pos('堰上水头', H);
    const rect = (2 / 3) * Cd * b * Math.sqrt(2 * G) * Math.pow(H, 1.5);
    const tri = (8 / 15) * Cd * Math.tan(thetaDeg * PI / 360) * Math.sqrt(2 * G) * Math.pow(H, 2.5);
    return line('流量 Q', rect + tri, 'm³/s');
  }

  function broadWeir(m, b, H) {
    unitRange('流量系数', m, 0, 1); pos('堰顶宽度', b); pos('堰上水头', H);
    const Q = m * b * Math.sqrt(2 * G) * Math.pow(H, 1.5);
    return line('流量 Q', Q, 'm³/s');
  }

  // ---------- 闸孔出流 ----------
  function gateFree(mu, b, e, H) {
    unitRange('流量系数', mu, 0, 1); pos('闸孔宽度', b); pos('闸孔开度', e); pos('上游水深', H);
    if (!(e < H)) throw new Error('闸孔开度必须小于上游水深');
    if (e / H > 0.65) throw new Error('自由出流要求闸孔开度与上游水深之比 e/H ≤ 0.65');
    const Q = mu * b * e * Math.sqrt(2 * G * H);
    const v = Q / (b * e);
    return [
      line('流量 Q', Q, 'm³/s'),
      line('闸孔平均流速 v', v, 'm/s')
    ].join('\n');
  }

  function gateSubmerged(mu, b, e, H, h2) {
    unitRange('流量系数', mu, 0, 1); pos('闸孔宽度', b); pos('闸孔开度', e); pos('上游水深', H);
    if (!(h2 > 0 && h2 < H)) throw new Error('下游水深必须大于 0 且小于上游水深');
    if (!(e < H)) throw new Error('闸孔开度必须小于上游水深');
    const dH = H - h2;
    const Q = mu * b * e * Math.sqrt(2 * G * dH);
    return [
      line('上下游水位差 ΔH', dH, 'm'),
      line('流量 Q', Q, 'm³/s')
    ].join('\n');
  }

  // ---------- 注册 20 项计算 ----------
  calc('hydro-rect-section', 'eng', '矩形渠道断面要素与流量',
    '矩形明渠均匀流：渠底宽 b m,水深 h m,曼宁糙率 n s/m^(1/3),渠底坡度 S（无量纲）',
    '3,1.5,0.013,0.001', rectSection);

  calc('hydro-trap-section', 'eng', '梯形渠道断面要素与流量',
    '梯形明渠均匀流：渠底宽 b m,边坡系数 m（水平/垂直）,水深 h m,曼宁糙率 n s/m^(1/3),渠底坡度 S（无量纲）',
    '3,1.5,1.5,0.013,0.001', trapSection);

  calc('hydro-tri-section', 'eng', '三角形渠道断面要素与流量',
    '三角形明渠均匀流：边坡系数 m（水平/垂直）,水深 h m,曼宁糙率 n s/m^(1/3),渠底坡度 S（无量纲）',
    '1.5,1.5,0.013,0.001', triSection);

  calc('hydro-circ-section', 'eng', '圆形断面非满流水力要素与流量',
    '圆管非满流：直径 D m,水深 h m（0<h<D）,曼宁糙率 n s/m^(1/3),渠底坡度 S（无量纲）',
    '1,0.5,0.013,0.001', circSection);

  calc('hydro-chezy', 'eng', '谢才公式明渠流速与流量',
    '谢才公式：谢才系数 C m^(1/2)/s,过水面积 A m²,水力半径 R m,水力坡度 J（无量纲）',
    '50,4.5,0.75,0.001', chezy);

  calc('hydro-critical-depth', 'eng', '矩形渠道临界水深',
    '临界流 yc=(q²/g)^(1/3)：单宽流量 q m²/s（取 g=9.80665 m/s²）',
    '3', criticalDepth);

  calc('hydro-specific-energy', 'eng', '明渠断面比能与流态',
    '断面比能 E=y+q²/(2gy²)：实际水深 y m,单宽流量 q m²/s（取 g=9.80665 m/s²）',
    '1.5,3', specificEnergy);

  calc('hydro-normal-depth', 'eng', '矩形渠道正常水深',
    '曼宁公式反算：流量 Q m³/s,渠底宽 b m,曼宁糙率 n s/m^(1/3),渠底坡度 S（无量纲）',
    '10,3,0.013,0.001', normalDepth);

  calc('hydro-critical-slope', 'eng', '矩形渠道临界底坡',
    '临界流时曼宁公式反算：流量 Q m³/s,渠底宽 b m,曼宁糙率 n s/m^(1/3)',
    '10,3,0.013', criticalSlope);

  calc('hydro-best-trap', 'eng', '梯形渠道水力最佳断面',
    '水力最佳断面：边坡系数 m（水平/垂直，m≥0）',
    '1.5', bestTrap);

  calc('hydro-conjugate-depth', 'eng', '水跃共轭水深（矩形渠道）',
    '矩形棱柱体渠道水跃：跃前水深 y₁ m,跃前流速 v₁ m/s（要求 Fr₁>1）',
    '0.3,8', conjugateDepth);

  calc('hydro-jump-loss', 'eng', '水跃能量损失（矩形渠道）',
    '跃前水深 y₁ m,跃后水深 y₂ m（要求 y₂>y₁）；公式 ΔE=(y₂−y₁)³/(4y₁y₂)',
    '0.3,1.8347', jumpLoss);

  calc('hydro-jump-length', 'eng', '水跃长度（经验式）',
    '跃前水深 y₁ m,跃后水深 y₂ m（要求 y₂>y₁）；USBR 经验式 Lj=6.9(y₂−y₁)',
    '0.3,1.8347', jumpLength);

  calc('hydro-jump-efficiency', 'eng', '水跃消能率（矩形渠道）',
    '跃前水深 y₁ m,跃后水深 y₂ m（要求 y₂>y₁）；由动量方程反求单宽流量并计算消能率',
    '0.3,1.8347', jumpEfficiency);

  calc('hydro-rect-weir', 'eng', '矩形薄壁堰流量',
    '自由出流：流量系数 Cd（0<Cd≤1）,堰顶宽度 b m,堰上水头 H m；Q=(2/3)Cd·b·√(2g)·H^(3/2)',
    '0.62,2,0.3', rectWeir);

  calc('hydro-tri-weir', 'eng', '三角形薄壁堰流量',
    '自由出流：流量系数 Cd（0<Cd≤1）,缺口顶角 θ °（0<θ<180）,堰上水头 H m；Q=(8/15)Cd·tan(θ/2)·√(2g)·H^(5/2)',
    '0.6,90,0.25', triWeir);

  calc('hydro-trap-weir', 'eng', '梯形薄壁堰流量',
    '自由出流：流量系数 Cd（0<Cd≤1）,堰顶宽 b m（b≥0）,侧边夹角 θ °（0<θ<180）,堰上水头 H m；Q=矩形堰+三角形堰',
    '0.62,1.5,90,0.3', trapWeir);

  calc('hydro-broad-weir', 'eng', '宽顶堰流量',
    '自由出流：流量系数 m（0<m≤1，常用约 0.385）,堰顶宽度 b m,堰上水头 H m；Q=m·b·√(2g)·H^(3/2)',
    '0.385,2,0.3', broadWeir);

  calc('hydro-gate-free', 'eng', '平板闸孔自由出流',
    '流量系数 μ（0<μ≤1）,闸孔宽度 b m,闸孔开度 e m,上游水深 H m（要求 e/H≤0.65）；Q=μ·b·e·√(2gH)',
    '0.6,2,0.3,1.5', gateFree);

  calc('hydro-gate-submerged', 'eng', '平板闸孔淹没出流',
    '流量系数 μ（0<μ≤1）,闸孔宽度 b m,闸孔开度 e m,上游水深 H m,下游水深 h₂ m（0<h₂<H）；Q=μ·b·e·√(2g(H−h₂))',
    '0.6,2,0.3,1.5,0.8', gateSubmerged);
})();
