/* electromag.js — 静电、磁场与电磁感应基础物理（40 项）
 * 浏览器经典脚本 IIFE：通过全局 add(id, cat, name, desc, sample, actions) 注册 physics 工具。
 * 直接运行 node electromag.js 时使用内置收集器，并执行全部示例与边界自测。
 * 仅做基础场、力、能量与感应电动势的数值计算，不含电路网络求解与任何安全建议。
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    local[id] = { id, cat, name, desc, sample, actions };
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions);
  };

  /* ---------- 物理常量、通用解析、校验与格式化 ---------- */

  const K_E = 8.9875517923e9;        // 库仑常数 N·m²/C²
  const EPS0 = 8.8541878128e-12;     // 真空介电常数 F/m
  const MU0 = 1.25663706212e-6;      // 真空磁导率 N/A²
  const E_CHARGE = 1.602176634e-19;  // 元电荷 C
  const C_LIGHT = 299792458;         // 真空光速 m/s
  const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw new Error(message); }

  function fmt(value, unit) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    const rounded = Number(value.toPrecision(12));
    if (!Number.isFinite(rounded)) fail('计算结果超出可计算范围');
    return String(rounded === 0 ? 0 : rounded) + (unit ? ' ' + unit : '');
  }

  function parse(input, labels) {
    if (typeof input !== 'string') fail('请输入用英文逗号分隔的 ' + labels.length + ' 个数值：' + labels.join('、'));
    const text = input.trim();
    if (!text) fail('输入不能为空，请填写 ' + labels.join('、'));
    const parts = text.split(/[,，]/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数值（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个；请用英文逗号分隔');
    }
    return parts.map((part, index) => {
      const token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不能为空');
      if (!NUMBER.test(token)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不是有效数字：' + token);
      const value = Number(token);
      if (!Number.isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）超出可计算范围');
      return value;
    });
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function inRange(value, min, max, label) {
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function integerAtLeast(value, min, label) {
    if (!Number.isSafeInteger(value) || value < min) fail(label + '必须是大于等于 ' + min + ' 的整数');
    return value;
  }

  function rad(deg) { return deg * Math.PI / 180; }

  /* 三角函数在 0°、90°、180° 等特殊角给出精确值，避免平行/垂直情形的浮点残差。 */
  function sinDeg(deg) {
    const x = ((deg % 360) + 360) % 360;
    if (x === 0 || x === 180) return 0;
    if (x === 90) return 1;
    if (x === 270) return -1;
    return Math.sin(rad(deg));
  }

  function cosDeg(deg) {
    const x = ((deg % 360) + 360) % 360;
    if (x === 90 || x === 270) return 0;
    if (x === 0) return 1;
    if (x === 180) return -1;
    return Math.cos(rad(deg));
  }

  /* ---------- 静电学：库仑定律、点电荷场与电势 ---------- */

  add('electromag-coulomb', 'physics', '库仑力',
    '按顺序输入两个点电荷 q₁、q₂ C（带正负号，可为 0）、距离 r m（>0），英文逗号分隔；F=k|q₁q₂|/r²，k=8.9875517923×10⁹ N·m²/C²；同号排斥、异号吸引',
    '1e-6,-2e-6,0.1', {
      '计算': s => {
        const [q1, q2, r] = parse(s, ['电荷 q₁', '电荷 q₂', '距离 r']);
        positive(r, '距离 r');
        const prod = q1 * q2;
        const F = K_E * Math.abs(prod) / (r * r);
        const nature = prod > 0 ? '同号电荷，相互排斥' : (prod < 0 ? '异号电荷，相互吸引' : '有电荷为 0，无静电力');
        return '库仑力大小 F = ' + fmt(F, 'N') + '（' + nature + '）';
      }
    });

  add('electromag-point-field', 'physics', '点电荷电场强度',
    '按顺序输入点电荷 q C（带正负号，可为 0）、到点电荷的距离 r m（>0），英文逗号分隔；E=k|q|/r²，k=8.9875517923×10⁹ N·m²/C²；正电荷场强沿径向向外，负电荷沿径向指向电荷',
    '2e-6,0.3', {
      '计算': s => {
        const [q, r] = parse(s, ['电荷 q', '距离 r']);
        positive(r, '距离 r');
        const E = K_E * Math.abs(q) / (r * r);
        const dir = q > 0 ? '方向沿径向向外' : (q < 0 ? '方向沿径向指向电荷' : '电荷为 0，无电场');
        return '电场强度大小 E = ' + fmt(E, 'V/m') + '（' + dir + '）';
      }
    });

  add('electromag-point-potential', 'physics', '点电荷电势',
    '按顺序输入点电荷 q C（带正负号，可为 0）、到点电荷的距离 r m（>0），英文逗号分隔；V=kq/r，以无穷远为零势点，k=8.9875517923×10⁹ N·m²/C²',
    '2e-6,0.3', {
      '计算': s => {
        const [q, r] = parse(s, ['电荷 q', '距离 r']);
        positive(r, '距离 r');
        return '电势 V = ' + fmt(K_E * q / r, 'V') + '（以无穷远为零势点）';
      }
    });

  add('electromag-pair-energy', 'physics', '两点电荷电势能',
    '按顺序输入点电荷 q₁、q₂ C（带正负号，可为 0）、距离 r m（>0），英文逗号分隔；U=kq₁q₂/r，k=8.9875517923×10⁹ N·m²/C²；负值表示吸引，正值表示排斥',
    '1e-6,-2e-6,0.1', {
      '计算': s => {
        const [q1, q2, r] = parse(s, ['电荷 q₁', '电荷 q₂', '距离 r']);
        positive(r, '距离 r');
        const U = K_E * q1 * q2 / r;
        const note = U < 0 ? '（负值：吸引）' : (U > 0 ? '（正值：排斥）' : '（无相互作用）');
        return '电势能 U = ' + fmt(U, 'J') + note;
      }
    });

  add('electromag-uniform-force', 'physics', '匀强电场中电荷受力与加速度',
    '按顺序输入电荷 q C（带正负号）、电场强度大小 E V/m（≥0，方向取 +x）、质量 m kg（>0），英文逗号分隔；F=qE，a=F/m；正电荷受力沿 +x，负电荷受力沿 −x',
    '2e-6,5000,0.001', {
      '计算': s => {
        const [q, E, m] = parse(s, ['电荷 q', '电场强度 E', '质量 m']);
        nonNegative(E, '电场强度 E');
        positive(m, '质量 m');
        const F = q * E;
        const dir = F > 0 ? '沿 +x 电场方向' : (F < 0 ? '沿 −x，逆电场方向' : '无电场力');
        return '电场力 F = ' + fmt(F, 'N') + '（' + dir + '）；加速度 a = ' + fmt(F / m, 'm/s²');
      }
    });

  add('electromag-accel-energy', 'physics', '电场加速动能与速度',
    '按顺序输入电荷量大小 q C（>0）、加速电压 U V（≥0）、粒子质量 m kg（>0），英文逗号分隔；初速度取 0，Ek=qU，v=√(2Ek/m)，采用非相对论公式',
    '1.6e-19,1000,9.1093837e-31', {
      '计算': s => {
        const [q, U, m] = parse(s, ['电荷量 q', '加速电压 U', '质量 m']);
        positive(q, '电荷量 q');
        nonNegative(U, '加速电压 U');
        positive(m, '质量 m');
        const Ek = q * U;
        const v2 = 2 * Ek / m;
        if (!Number.isFinite(v2)) fail('输入数值过大，计算结果超出可计算范围');
        const v = Math.sqrt(v2);
        if (!(v < C_LIGHT)) fail('加速后速度达到或超过光速，非相对论公式不适用');
        return '动能 Ek = ' + fmt(Ek, 'J') + '；速度 v = ' + fmt(v, 'm/s') + '（非相对论）';
      }
    });

  /* ---------- 静电学：电通量、导体与电容器 ---------- */

  add('electromag-flat-flux', 'physics', '匀强电场平面电通量',
    '按顺序输入电场强度大小 E V/m（≥0）、平面面积 A m²（≥0）、电场与平面法线夹角 θ °（0≤θ≤180），英文逗号分隔；ΦE=E·A·cosθ',
    '500,2,60', {
      '计算': s => {
        const [E, A, theta] = parse(s, ['电场强度 E', '面积 A', '夹角 θ']);
        nonNegative(E, '电场强度 E');
        nonNegative(A, '面积 A');
        inRange(theta, 0, 180, '夹角 θ');
        return '电通量 ΦE = ' + fmt(E * A * cosDeg(theta), 'N·m²/C') + '（V·m）';
      }
    });

  add('electromag-gauss-flux', 'physics', '高斯定理电通量',
    '输入闭合高斯面内包围的净电荷 Q C（带正负号，可为 0）；真空中 ΦE=Q/ε₀，ε₀=8.8541878128×10⁻¹² F/m',
    '1e-9', {
      '计算': s => {
        const [Q] = parse(s, ['包围电荷 Q']);
        return '电通量 ΦE = ' + fmt(Q / EPS0, 'N·m²/C') + '（真空，Q>0 时净电通量向外）';
      }
    });

  add('electromag-sheet-field', 'physics', '无限大均匀带电平面的场强',
    '按顺序输入面电荷密度 σ C/m²（带正负号，可为 0）、到平面的垂直距离 d m（≥0），英文逗号分隔；真空中 E=|σ|/(2ε₀)，场强大小 E 与距离无关，电势差大小 ΔV=E·d，ε₀=8.8541878128×10⁻¹² F/m',
    '2e-6,0.01', {
      '计算': s => {
        const [sigma, d] = parse(s, ['面电荷密度 σ', '距离 d']);
        nonNegative(d, '距离 d');
        const E = Math.abs(sigma) / (2 * EPS0);
        const dir = sigma > 0 ? 'σ>0，垂直平面向外' : (sigma < 0 ? 'σ<0，垂直平面指向平面' : '面电荷密度为 0，无电场');
        return '场强大小 E = ' + fmt(E, 'V/m') + '（' + dir + '）；距离 d 处电势差大小 ΔV = ' + fmt(E * d, 'V');
      }
    });

  add('electromag-parallel-plate', 'physics', '平行板电容器电容、电荷与场强',
    '按顺序输入极板正对面积 A m²（>0）、板间距 d m（>0）、相对介电常数 εr（≥1，真空为 1）、极板间电压 U V（≥0），英文逗号分隔；C=ε₀εr A/d，Q=CU，E=U/d，ε₀=8.8541878128×10⁻¹² F/m；忽略边缘效应',
    '0.01,0.001,2,100', {
      '计算': s => {
        const [A, d, epsr, U] = parse(s, ['面积 A', '板间距 d', '相对介电常数 εr', '电压 U']);
        positive(A, '面积 A');
        positive(d, '板间距 d');
        if (epsr < 1) fail('相对介电常数 εr 必须大于等于 1');
        nonNegative(U, '电压 U');
        const C = EPS0 * epsr * A / d;
        return '电容 C = ' + fmt(C, 'F') + '；极板电荷量大小 Q = ' + fmt(C * U, 'C') + '；板间场强 E = ' + fmt(U / d, 'V/m');
      }
    });

  add('electromag-sphere-capacitance', 'physics', '孤立球形导体电容与电荷',
    '按顺序输入球体半径 R m（>0）、相对介电常数 εr（≥1，真空为 1）、导体电势 U V（≥0，以无穷远为零势点），英文逗号分隔；C=4πε₀εrR，Q=CU，表面场强 E=U/R',
    '0.1,1,1000', {
      '计算': s => {
        const [R, epsr, U] = parse(s, ['半径 R', '相对介电常数 εr', '电势 U']);
        positive(R, '半径 R');
        if (epsr < 1) fail('相对介电常数 εr 必须大于等于 1');
        nonNegative(U, '电势 U');
        const C = 4 * Math.PI * EPS0 * epsr * R;
        return '电容 C = ' + fmt(C, 'F') + '；电荷量 Q = ' + fmt(C * U, 'C') + '；表面场强 E = ' + fmt(U / R, 'V/m');
      }
    });

  add('electromag-cylindrical-capacitor', 'physics', '圆柱形电容器电容',
    '按顺序输入内半径 a m（>0）、外半径 b m（b>a）、柱体长度 L m（>0）、相对介电常数 εr（≥1），英文逗号分隔；C=2πε₀εrL/ln(b/a)，忽略边缘效应，ε₀=8.8541878128×10⁻¹² F/m',
    '0.005,0.01,1,2.3', {
      '计算': s => {
        const [a, b, L, epsr] = parse(s, ['内半径 a', '外半径 b', '长度 L', '相对介电常数 εr']);
        positive(a, '内半径 a');
        positive(b, '外半径 b');
        if (!(b > a)) fail('外半径 b 必须大于内半径 a');
        positive(L, '长度 L');
        if (epsr < 1) fail('相对介电常数 εr 必须大于等于 1');
        const C = 2 * Math.PI * EPS0 * epsr * L / Math.log(b / a);
        return '电容 C = ' + fmt(C, 'F');
      }
    });

  add('electromag-efield-energy', 'physics', '电场能量密度与总能量',
    '按顺序输入电场强度大小 E V/m（≥0）、相对介电常数 εr（≥1，真空为 1）、电场占据体积 V m³（≥0），英文逗号分隔；u=½ε₀εrE²，W=uV，ε₀=8.8541878128×10⁻¹² F/m',
    '1e6,2,0.5', {
      '计算': s => {
        const [E, epsr, V] = parse(s, ['电场强度 E', '相对介电常数 εr', '体积 V']);
        nonNegative(E, '电场强度 E');
        if (epsr < 1) fail('相对介电常数 εr 必须大于等于 1');
        nonNegative(V, '体积 V');
        const u = 0.5 * EPS0 * epsr * E * E;
        return '电场能量密度 u = ' + fmt(u, 'J/m³') + '；电场总能量 W = ' + fmt(u * V, 'J');
      }
    });

  add('electromag-dipole', 'physics', '电偶极子的力矩与电势能',
    '按顺序输入电偶极矩大小 p C·m（≥0）、匀强电场强度大小 E V/m（≥0）、电偶极矩与电场夹角 θ °（0≤θ≤180），英文逗号分隔；力矩大小 τ=pE·sinθ，电势能 U=−pE·cosθ（取 θ=90° 为零点）',
    '1e-9,1000,30', {
      '计算': s => {
        const [p, E, theta] = parse(s, ['电偶极矩 p', '电场强度 E', '夹角 θ']);
        nonNegative(p, '电偶极矩 p');
        nonNegative(E, '电场强度 E');
        inRange(theta, 0, 180, '夹角 θ');
        const tau = p * E * sinDeg(theta);
        const U = -p * E * cosDeg(theta);
        return '力矩大小 τ = ' + fmt(tau, 'N·m') + '；电势能 U = ' + fmt(U, 'J');
      }
    });

  add('electromag-ring-axis', 'physics', '均匀带电圆环轴线场强与电势',
    '按顺序输入圆环总电荷 Q C（带正负号，可为 0）、圆环半径 R m（>0）、轴线上距圆心坐标 x m（带正负号，可为 0），英文逗号分隔；Ex=kQx/(x²+R²)^(3/2)，V=kQ/√(x²+R²)，沿 +x 方向场强为正，无穷远为零势点',
    '1e-8,0.05,0.05', {
      '计算': s => {
        const [Q, R, x] = parse(s, ['总电荷 Q', '半径 R', '轴向坐标 x']);
        positive(R, '半径 R');
        const s2 = x * x + R * R;
        if (!Number.isFinite(s2) || !(s2 > 0)) fail('输入数值过大，计算结果超出可计算范围');
        const dist = Math.sqrt(s2);
        const Ex = K_E * Q * x / (s2 * dist);
        return '轴线场强 Ex = ' + fmt(Ex, 'V/m') + '（沿 +x 方向为正）；电势 V = ' + fmt(K_E * Q / dist, 'V');
      }
    });

  add('electromag-disk-axis', 'physics', '均匀带电圆盘轴线场强与电势',
    '按顺序输入面电荷密度 σ C/m²（带正负号，可为 0）、圆盘半径 R m（>0）、轴线上距圆心距离 x m（≥0），英文逗号分隔；Ex=σ/(2ε₀)·[1−x/√(x²+R²)]，V=σ/(2ε₀)·[√(x²+R²)−x]，沿 +x 为正，无穷远为零势点，ε₀=8.8541878128×10⁻¹² F/m',
    '2e-6,0.1,0.1', {
      '计算': s => {
        const [sigma, R, x] = parse(s, ['面电荷密度 σ', '半径 R', '轴向距离 x']);
        positive(R, '半径 R');
        nonNegative(x, '轴向距离 x');
        const s2 = x * x + R * R;
        if (!Number.isFinite(s2) || !(s2 > 0)) fail('输入数值过大，计算结果超出可计算范围');
        const dist = Math.sqrt(s2);
        const Ex = sigma / (2 * EPS0) * (1 - x / dist);
        const V = sigma / (2 * EPS0) * (dist - x);
        return '轴线场强 Ex = ' + fmt(Ex, 'V/m') + '（沿 +x 方向为正）；电势 V = ' + fmt(V, 'V');
      }
    });

  add('electromag-line-charge', 'physics', '无限长均匀带电直线的场强与电势差',
    '按顺序输入线电荷密度 λ C/m（带正负号，可为 0）、到直线的距离 r₁ m（>0）、到直线的距离 r₂ m（>0），英文逗号分隔；E=|λ|/(2πε₀r₁)，ΔV=V(r₁)−V(r₂)=λ/(2πε₀)·ln(r₂/r₁)，ε₀=8.8541878128×10⁻¹² F/m',
    '1e-7,0.1,0.2', {
      '计算': s => {
        const [lambda, r1, r2] = parse(s, ['线电荷密度 λ', '距离 r₁', '距离 r₂']);
        positive(r1, '距离 r₁');
        positive(r2, '距离 r₂');
        const E = Math.abs(lambda) / (2 * Math.PI * EPS0 * r1);
        const dV = lambda / (2 * Math.PI * EPS0) * Math.log(r2 / r1);
        const dir = lambda > 0 ? 'λ>0，沿径向向外' : (lambda < 0 ? 'λ<0，沿径向指向直线' : 'λ=0，无电场');
        return 'r₁ 处场强大小 E = ' + fmt(E, 'V/m') + '（' + dir + '）；电势差 ΔV = V(r₁)−V(r₂) = ' + fmt(dV, 'V');
      }
    });

  add('electromag-shell-field', 'physics', '均匀带电球壳的场强与电势',
    '按顺序输入球壳总电荷 Q C（带正负号，可为 0）、球壳半径 R m（>0）、场点到球心距离 r m（>0），英文逗号分隔；r<R 时 E=0、V=kQ/R；r≥R 时 E=k|Q|/r²、V=kQ/r，以无穷远为零势点',
    '2e-6,0.1,0.2', {
      '计算': s => {
        const [Q, R, r] = parse(s, ['总电荷 Q', '半径 R', '距离 r']);
        positive(R, '半径 R');
        positive(r, '距离 r');
        let E;
        let V;
        let dir;
        if (r < R) {
          E = 0;
          V = K_E * Q / R;
          dir = '球壳内部，场强为 0';
        } else {
          E = K_E * Math.abs(Q) / (r * r);
          V = K_E * Q / r;
          dir = Q > 0 ? '球壳外部，方向沿径向向外' : (Q < 0 ? '球壳外部，方向沿径向指向球心' : '球壳不带电，无电场');
        }
        return '场强大小 E = ' + fmt(E, 'V/m') + '（' + dir + '）；电势 V = ' + fmt(V, 'V');
      }
    });

  /* ---------- 静电学：典型电荷模型 ---------- */

  add('electromag-millikan', 'physics', '密立根油滴法测电荷',
    '按顺序输入油滴质量 m kg（>0）、极板间距 d m（>0）、平衡电压 U V（>0）、重力加速度 g m/s²（>0），英文逗号分隔；电场力与重力平衡 qE=mg、E=U/d，故 q=mgd/U，并给出 q/e（e=1.602176634×10⁻¹⁹ C）',
    '1.63e-14,0.01,1000,9.80665', {
      '计算': s => {
        const [m, d, U, g] = parse(s, ['油滴质量 m', '极板间距 d', '平衡电压 U', '重力加速度 g']);
        positive(m, '油滴质量 m');
        positive(d, '极板间距 d');
        positive(U, '平衡电压 U');
        positive(g, '重力加速度 g');
        const q = m * g * d / U;
        return '油滴电荷量 q = ' + fmt(q, 'C') + '（约为 ' + fmt(q / E_CHARGE) + ' 个元电荷）';
      }
    });

  add('electromag-null-point', 'physics', '同号点电荷连线场强零点',
    '按顺序输入两个同号点电荷的电荷量 q₁、q₂ C（均>0）、两电荷间距 L m（>0），英文逗号分隔；连线上合场强零点到 q₁ 的距离 x=L√q₁/(√q₁+√q₂)，零点位于两电荷之间',
    '4e-6,1e-6,0.5', {
      '计算': s => {
        const [q1, q2, L] = parse(s, ['电荷 q₁', '电荷 q₂', '间距 L']);
        positive(q1, '电荷 q₁');
        positive(q2, '电荷 q₂');
        positive(L, '间距 L');
        const x = L * Math.sqrt(q1) / (Math.sqrt(q1) + Math.sqrt(q2));
        return '场强零点距 q₁ = ' + fmt(x, 'm') + '；距 q₂ = ' + fmt(L - x, 'm') + '（位于两电荷之间）';
      }
    });

  /* ---------- 磁场：洛伦兹力、安培力与电流磁场 ---------- */

  add('electromag-lorentz-force', 'physics', '洛伦兹力（运动电荷）',
    '按顺序输入电荷 q C（带正负号）、速度大小 v m/s（≥0）、磁感应强度大小 B T（≥0）、速度与磁场夹角 θ °（0≤θ≤180），英文逗号分隔；F=|q|vB·sinθ；正电荷方向由右手螺旋定则确定，负电荷反向',
    '1.6e-19,1e6,0.5,90', {
      '计算': s => {
        const [q, v, B, theta] = parse(s, ['电荷 q', '速度 v', '磁感应强度 B', '夹角 θ']);
        nonNegative(v, '速度 v');
        nonNegative(B, '磁感应强度 B');
        inRange(theta, 0, 180, '夹角 θ');
        const F = Math.abs(q) * v * B * sinDeg(theta);
        const note = F === 0 ? '速度与磁场平行，或电荷、速度、磁场为 0，无洛伦兹力' :
          (q > 0 ? '正电荷方向由右手螺旋定则确定' : '负电荷方向与右手螺旋结果相反');
        return '洛伦兹力大小 F = ' + fmt(F, 'N') + '（' + note + '）';
      }
    });

  add('electromag-cyclotron', 'physics', '带电粒子在匀强磁场中的圆周运动',
    '按顺序输入粒子质量 m kg（>0）、速度大小 v m/s（≥0）、电荷量大小 |q| C（>0）、磁感应强度大小 B T（>0），英文逗号分隔；速度垂直于磁场，r=mv/(|q|B)，T=2πm/(|q|B)，f=1/T，采用非相对论公式',
    '9.1093837e-31,1e7,1.602176634e-19,0.01', {
      '计算': s => {
        const [m, v, q, B] = parse(s, ['质量 m', '速度 v', '电荷量 |q|', '磁感应强度 B']);
        positive(m, '质量 m');
        nonNegative(v, '速度 v');
        positive(q, '电荷量 |q|');
        positive(B, '磁感应强度 B');
        const r = m * v / (q * B);
        const T = 2 * Math.PI * m / (q * B);
        return '轨道半径 r = ' + fmt(r, 'm') + '；回旋周期 T = ' + fmt(T, 's') + '；回旋频率 f = ' + fmt(1 / T, 'Hz') + '（非相对论）';
      }
    });

  add('electromag-wire-force', 'physics', '匀强磁场中通电直导线受力',
    '按顺序输入电流 I A（≥0）、导线有效长度 L m（≥0）、磁感应强度大小 B T（≥0）、电流方向与磁场夹角 θ °（0≤θ≤180），英文逗号分隔；F=BIL·sinθ',
    '10,0.5,0.2,30', {
      '计算': s => {
        const [I, L, B, theta] = parse(s, ['电流 I', '导线长度 L', '磁感应强度 B', '夹角 θ']);
        nonNegative(I, '电流 I');
        nonNegative(L, '导线长度 L');
        nonNegative(B, '磁感应强度 B');
        inRange(theta, 0, 180, '夹角 θ');
        const F = B * I * L * sinDeg(theta);
        const note = F === 0 ? '电流与磁场平行，或电流、长度、磁场为 0，无安培力' : '方向由左手定则确定';
        return '安培力大小 F = ' + fmt(F, 'N') + '（' + note + '）';
      }
    });

  add('electromag-straight-wire', 'physics', '无限长直导线磁场',
    '按顺序输入电流 I A（≥0）、到导线的垂直距离 r m（>0），英文逗号分隔；真空中 B=μ₀I/(2πr)，μ₀=1.25663706212×10⁻⁶ N/A²',
    '10,0.05', {
      '计算': s => {
        const [I, r] = parse(s, ['电流 I', '距离 r']);
        nonNegative(I, '电流 I');
        positive(r, '距离 r');
        return '磁感应强度大小 B = ' + fmt(MU0 * I / (2 * Math.PI * r), 'T');
      }
    });

  add('electromag-loop-axis', 'physics', '圆电流环轴线磁场',
    '按顺序输入电流 I A（≥0）、圆环半径 R m（>0）、轴线上距圆心距离 x m（≥0），英文逗号分隔；真空中 B=μ₀IR²/[2(R²+x²)^(3/2)]，μ₀=1.25663706212×10⁻⁶ N/A²',
    '5,0.1,0.1', {
      '计算': s => {
        const [I, R, x] = parse(s, ['电流 I', '半径 R', '轴向距离 x']);
        nonNegative(I, '电流 I');
        positive(R, '半径 R');
        nonNegative(x, '轴向距离 x');
        const s2 = R * R + x * x;
        if (!Number.isFinite(s2) || !(s2 > 0)) fail('输入数值过大，计算结果超出可计算范围');
        const B = MU0 * I * R * R / (2 * Math.pow(s2, 1.5));
        return '轴线上磁感应强度大小 B = ' + fmt(B, 'T');
      }
    });

  add('electromag-solenoid-field', 'physics', '长直螺线管内部磁场',
    '按顺序输入电流 I A（≥0）、总匝数 N（正整数）、螺线管长度 L m（>0），英文逗号分隔；理想长直螺线管内部 B=μ₀NI/L，单位长度匝数 n=N/L，μ₀=1.25663706212×10⁻⁶ N/A²',
    '2,500,0.5', {
      '计算': s => {
        const [I, N, L] = parse(s, ['电流 I', '总匝数 N', '长度 L']);
        nonNegative(I, '电流 I');
        integerAtLeast(N, 1, '总匝数 N');
        positive(L, '长度 L');
        const B = MU0 * N * I / L;
        return '内部磁感应强度 B = ' + fmt(B, 'T') + '；单位长度匝数 n = ' + fmt(N / L, '匝/m');
      }
    });

  add('electromag-toroid-field', 'physics', '螺绕环内部磁场',
    '按顺序输入电流 I A（≥0）、总匝数 N（正整数）、环的平均半径 r m（>0），英文逗号分隔；真空中环内平均磁感应强度 B=μ₀NI/(2πr)，μ₀=1.25663706212×10⁻⁶ N/A²',
    '2,500,0.1', {
      '计算': s => {
        const [I, N, r] = parse(s, ['电流 I', '总匝数 N', '平均半径 r']);
        nonNegative(I, '电流 I');
        integerAtLeast(N, 1, '总匝数 N');
        positive(r, '平均半径 r');
        return '环内平均磁感应强度 B = ' + fmt(MU0 * N * I / (2 * Math.PI * r), 'T');
      }
    });

  add('electromag-loop-moment', 'physics', '载流线圈磁矩与磁力矩',
    '按顺序输入电流 I A（≥0）、单匝面积 A m²（≥0）、匝数 N（正整数）、磁感应强度大小 B T（≥0）、线圈法线与磁场夹角 θ °（0≤θ≤180），英文逗号分隔；磁矩大小 m=NIA，磁力矩大小 τ=mB·sinθ',
    '2,0.01,100,0.5,30', {
      '计算': s => {
        const [I, A, N, B, theta] = parse(s, ['电流 I', '面积 A', '匝数 N', '磁感应强度 B', '夹角 θ']);
        nonNegative(I, '电流 I');
        nonNegative(A, '面积 A');
        integerAtLeast(N, 1, '匝数 N');
        nonNegative(B, '磁感应强度 B');
        inRange(theta, 0, 180, '夹角 θ');
        const m = N * I * A;
        return '磁矩大小 m = ' + fmt(m, 'A·m²') + '；磁力矩大小 τ = ' + fmt(m * B * sinDeg(theta), 'N·m');
      }
    });

  /* ---------- 磁场：磁通、能量、电感与霍尔效应 ---------- */

  add('electromag-magnetic-flux', 'physics', '匀强磁场平面磁通量',
    '按顺序输入磁感应强度大小 B T（≥0）、平面面积 A m²（≥0）、磁场与平面法线夹角 θ °（0≤θ≤180），英文逗号分隔；Φ=B·A·cosθ',
    '0.5,0.2,60', {
      '计算': s => {
        const [B, A, theta] = parse(s, ['磁感应强度 B', '面积 A', '夹角 θ']);
        nonNegative(B, '磁感应强度 B');
        nonNegative(A, '面积 A');
        inRange(theta, 0, 180, '夹角 θ');
        return '磁通量 Φ = ' + fmt(B * A * cosDeg(theta), 'Wb');
      }
    });

  add('electromag-magnetic-energy', 'physics', '磁场能量密度与总能量',
    '按顺序输入磁感应强度大小 B T（≥0）、相对磁导率 μr（>0，真空为 1）、磁场占据体积 V m³（≥0），英文逗号分隔；u=B²/(2μ₀μr)，W=uV，μ₀=1.25663706212×10⁻⁶ N/A²',
    '0.5,1,0.01', {
      '计算': s => {
        const [B, mur, V] = parse(s, ['磁感应强度 B', '相对磁导率 μr', '体积 V']);
        nonNegative(B, '磁感应强度 B');
        positive(mur, '相对磁导率 μr');
        nonNegative(V, '体积 V');
        const u = B * B / (2 * MU0 * mur);
        return '磁场能量密度 u = ' + fmt(u, 'J/m³') + '；磁场总能量 W = ' + fmt(u * V, 'J');
      }
    });

  add('electromag-solenoid-inductance', 'physics', '长直螺线管自感',
    '按顺序输入总匝数 N（正整数）、横截面积 A m²（>0）、螺线管长度 l m（>0）、相对磁导率 μr（>0，真空为 1），英文逗号分隔；理想长直螺线管 L=μ₀μrN²A/l，μ₀=1.25663706212×10⁻⁶ N/A²',
    '500,0.001,0.5,1', {
      '计算': s => {
        const [N, A, l, mur] = parse(s, ['总匝数 N', '横截面积 A', '长度 l', '相对磁导率 μr']);
        integerAtLeast(N, 1, '总匝数 N');
        positive(A, '横截面积 A');
        positive(l, '长度 l');
        positive(mur, '相对磁导率 μr');
        const L = MU0 * mur * N * N * A / l;
        return '自感系数 L = ' + fmt(L, 'H');
      }
    });

  add('electromag-inductor-energy', 'physics', '电感储能',
    '按顺序输入自感系数 L H（≥0）、电流 I A（≥0），英文逗号分隔；磁场能量 W=½LI²',
    '0.5,4', {
      '计算': s => {
        const [L, I] = parse(s, ['自感系数 L', '电流 I']);
        nonNegative(L, '自感系数 L');
        nonNegative(I, '电流 I');
        return '磁场能量 W = ' + fmt(0.5 * L * I * I, 'J');
      }
    });

  add('electromag-parallel-wires', 'physics', '两平行直导线间单位长度作用力',
    '按顺序输入电流 I₁、I₂ A（带正负号，同号表示同向、异号表示反向）、导线间距 d m（>0），英文逗号分隔；真空中 F/L=μ₀|I₁I₂|/(2πd)，同向电流相互吸引、反向电流相互排斥，μ₀=1.25663706212×10⁻⁶ N/A²',
    '10,-5,0.1', {
      '计算': s => {
        const [I1, I2, d] = parse(s, ['电流 I₁', '电流 I₂', '间距 d']);
        positive(d, '间距 d');
        const prod = I1 * I2;
        const f = MU0 * Math.abs(prod) / (2 * Math.PI * d);
        const nature = prod > 0 ? '同向电流，相互吸引' : (prod < 0 ? '反向电流，相互排斥' : '至少一根导线电流为 0，无相互作用力');
        return '单位长度作用力大小 F/L = ' + fmt(f, 'N/m') + '（' + nature + '）';
      }
    });

  add('electromag-hall', 'physics', '霍尔电压与霍尔系数',
    '按顺序输入电流 I A（≥0）、磁感应强度大小 B T（≥0）、载流子浓度 n 1/m³（>0）、沿磁场方向的薄片厚度 d m（>0），英文逗号分隔；载流子电荷量取元电荷 e=1.602176634×10⁻¹⁹ C，霍尔系数 RH=1/(ne)，霍尔电压 VH=IB/(ned)',
    '0.01,0.2,1e22,0.001', {
      '计算': s => {
        const [I, B, n, d] = parse(s, ['电流 I', '磁感应强度 B', '载流子浓度 n', '厚度 d']);
        nonNegative(I, '电流 I');
        nonNegative(B, '磁感应强度 B');
        positive(n, '载流子浓度 n');
        positive(d, '厚度 d');
        const RH = 1 / (n * E_CHARGE);
        const VH = I * B / (n * E_CHARGE * d);
        return '霍尔系数 RH = ' + fmt(RH, 'm³/C') + '；霍尔电压 VH = ' + fmt(VH, 'V') + '（单载流子，电荷量取 e）';
      }
    });

  /* ---------- 电磁感应：动生、感生、自感与涡流 ---------- */

  add('electromag-coil-ac-emf', 'physics', '旋转线圈的感应电动势',
    '按顺序输入匝数 N（正整数）、磁感应强度大小 B T（≥0）、线圈面积 A m²（>0）、转速频率 f Hz（>0），英文逗号分隔；线圈绕垂直于磁场的轴匀速转动，从磁通最大时计时 e=εm·sin(2πft)，峰值 εm=NBA·2πf，有效值 εrms=εm/√2',
    '100,0.5,0.02,50', {
      '计算': s => {
        const [N, B, A, f] = parse(s, ['匝数 N', '磁感应强度 B', '线圈面积 A', '频率 f']);
        integerAtLeast(N, 1, '匝数 N');
        nonNegative(B, '磁感应强度 B');
        positive(A, '线圈面积 A');
        positive(f, '频率 f');
        const w = 2 * Math.PI * f;
        const peak = N * B * A * w;
        return '感应电动势峰值 εm = ' + fmt(peak, 'V') + '；有效值 εrms = ' + fmt(peak / Math.SQRT2, 'V') + '；角频率 ω = ' + fmt(w, 'rad/s');
      }
    });

  add('electromag-motional-emf', 'physics', '导体棒平动动生电动势',
    '按顺序输入磁感应强度大小 B T（≥0）、导体棒有效长度 L m（≥0）、运动速度大小 v m/s（≥0）、速度与磁场夹角 θ °（0≤θ≤180），英文逗号分隔；导体棒同时垂直于速度与磁场所在平面，ε=BLv·sinθ',
    '0.5,0.2,10,30', {
      '计算': s => {
        const [B, L, v, theta] = parse(s, ['磁感应强度 B', '有效长度 L', '速度 v', '夹角 θ']);
        nonNegative(B, '磁感应强度 B');
        nonNegative(L, '有效长度 L');
        nonNegative(v, '速度 v');
        inRange(theta, 0, 180, '夹角 θ');
        const emf = B * L * v * sinDeg(theta);
        return '动生电动势大小 ε = ' + fmt(emf, 'V') + '（速度与磁场平行或 B、L、v 为 0 时为 0）';
      }
    });

  add('electromag-faraday-emf', 'physics', '法拉第电磁感应定律平均电动势',
    '按顺序输入线圈匝数 N（正整数）、初磁通 Φ₁ Wb、末磁通 Φ₂ Wb（均可带正负号）、时间间隔 Δt s（>0），英文逗号分隔；ΔΦ=Φ₂−Φ₁，平均感应电动势大小 |ε|=N|ΔΦ|/Δt，方向由楞次定律判定',
    '100,0.02,0.05,0.1', {
      '计算': s => {
        const [N, phi1, phi2, dt] = parse(s, ['匝数 N', '初磁通 Φ₁', '末磁通 Φ₂', '时间间隔 Δt']);
        integerAtLeast(N, 1, '匝数 N');
        positive(dt, '时间间隔 Δt');
        const dphi = phi2 - phi1;
        return '磁通变化量 ΔΦ = ' + fmt(dphi, 'Wb') + '；平均感应电动势大小 |ε| = ' + fmt(N * Math.abs(dphi) / dt, 'V') + '（方向由楞次定律判定）';
      }
    });

  add('electromag-self-emf', 'physics', '自感电动势',
    '按顺序输入自感系数 L H（≥0）、电流变化量 ΔI A（带正负号，可为 0）、时间间隔 Δt s（>0），英文逗号分隔；自感电动势大小 |ε|=L|ΔI|/Δt，方向阻碍电流变化',
    '0.2,5,0.1', {
      '计算': s => {
        const [L, dI, dt] = parse(s, ['自感系数 L', '电流变化量 ΔI', '时间间隔 Δt']);
        nonNegative(L, '自感系数 L');
        positive(dt, '时间间隔 Δt');
        return '自感电动势大小 |ε| = ' + fmt(L * Math.abs(dI) / dt, 'V') + '（方向阻碍电流变化）';
      }
    });

  add('electromag-rotating-rod', 'physics', '绕端点转动导体棒的动生电动势',
    '按顺序输入磁感应强度大小 B T（≥0）、导体棒长度 L m（>0）、转速 n rpm（≥0），英文逗号分隔；棒绕一端在垂直于匀强磁场的平面内匀速转动，ω=2πn/60，ε=½BωL²',
    '0.5,0.4,600', {
      '计算': s => {
        const [B, L, n] = parse(s, ['磁感应强度 B', '导体棒长度 L', '转速 n']);
        nonNegative(B, '磁感应强度 B');
        positive(L, '导体棒长度 L');
        nonNegative(n, '转速 n');
        const w = 2 * Math.PI * n / 60;
        return '角速度 ω = ' + fmt(w, 'rad/s') + '；动生电动势大小 ε = ' + fmt(0.5 * B * w * L * L, 'V');
      }
    });

  add('electromag-skin-depth', 'physics', '趋肤深度（磁扩散）',
    '按顺序输入频率 f Hz（>0）、电导率 σ S/m（>0）、相对磁导率 μr（>0，真空为 1），英文逗号分隔；良导体准静态近似下 δ=√[2/(2πf·μ₀μr·σ)]=√[1/(πfμ₀μrσ)]，μ₀=1.25663706212×10⁻⁶ N/A²',
    '50,5.96e7,1', {
      '计算': s => {
        const [f, sigma, mur] = parse(s, ['频率 f', '电导率 σ', '相对磁导率 μr']);
        positive(f, '频率 f');
        positive(sigma, '电导率 σ');
        positive(mur, '相对磁导率 μr');
        const w = 2 * Math.PI * f;
        const den = w * MU0 * mur * sigma;
        if (!Number.isFinite(den) || !(den > 0)) fail('输入数值过大或过小，计算结果超出可计算范围');
        const delta = Math.sqrt(2 / den);
        if (!(delta > 0) || !Number.isFinite(delta)) fail('输入数值过大或过小，计算结果超出可计算范围');
        return '趋肤深度 δ = ' + fmt(delta, 'm') + ' = ' + fmt(delta * 1000, 'mm');
      }
    });

  /* ---------- Node 自测：示例输出与边界错误 ---------- */

  function selfTest() {
    let passed = 0;
    let failed = 0;
    const check = (ok, message) => {
      if (ok) passed += 1;
      else { failed += 1; console.error('失败：' + message); }
    };
    const ids = Object.keys(local);
    check(ids.length === 40, '工具数应为 40，实际 ' + ids.length);

    const seenNames = new Set();
    ids.forEach(id => {
      const e = local[id];
      check(/^electromag-[a-z0-9-]+$/.test(id), id + ' 的 id 应以 electromag- 开头');
      check(e.cat === 'physics', id + ' 的 cat 应为 physics');
      check(typeof e.name === 'string' && e.name.trim() !== '', id + ' 缺少名称');
      check(!seenNames.has(e.name), '名称重复：' + e.name);
      seenNames.add(e.name);
      check(typeof e.desc === 'string' && e.desc.trim() !== '', id + ' 缺少说明');
      check(typeof e.sample === 'string' && e.sample.trim() !== '', id + ' 缺少示例');
      check(e.actions && typeof e.actions['计算'] === 'function', id + ' 缺少「计算」动作');
    });

    const run = (id, input) => {
      if (!local[id]) fail('未注册工具：' + id);
      return local[id].actions['计算'](input);
    };

    const expect = (id, input, pattern) => {
      try {
        const out = run(id, input);
        check(typeof out === 'string' && out.trim() !== '' && !/NaN|Infinity|undefined/.test(out),
          id + ' 输出无效：' + out);
        check(pattern.test(out), id + '(' + input + ') 结果不符，实际：' + out);
      } catch (err) {
        check(false, id + '(' + input + ') 示例意外异常：' + err.message);
      }
    };

    const throws = (id, input, pattern) => {
      try {
        const out = run(id, input);
        check(false, id + '(' + JSON.stringify(input) + ') 应报错但返回：' + out);
      } catch (err) {
        check(err instanceof Error && /[\u4e00-\u9fff]/.test(err.message) && pattern.test(err.message),
          id + '(' + JSON.stringify(input) + ') 错误信息不符：' + err.message);
      }
    };

    /* 全部 40 项示例输出 */
    expect('electromag-coulomb', '1e-6,-2e-6,0.1', /^库仑力大小 F = 1\.79751035846 N（异号电荷，相互吸引）$/);
    expect('electromag-point-field', '2e-6,0.3', /^电场强度大小 E = 199723\.373162 V\/m（方向沿径向向外）$/);
    expect('electromag-point-potential', '2e-6,0.3', /^电势 V = 59917\.0119487 V（以无穷远为零势点）$/);
    expect('electromag-pair-energy', '1e-6,-2e-6,0.1', /^电势能 U = -0\.179751035846 J（负值：吸引）$/);
    expect('electromag-uniform-force', '2e-6,5000,0.001', /^电场力 F = 0\.01 N（沿 \+x 电场方向）；加速度 a = 10 m\/s²$/);
    expect('electromag-accel-energy', '1.6e-19,1000,9.1093837e-31', /^动能 Ek = 1\.6e-16 J；速度 v = 18742628\.2549 m\/s（非相对论）$/);
    expect('electromag-flat-flux', '500,2,60', /^电通量 ΦE = 500 N·m²\/C（V·m）$/);
    expect('electromag-gauss-flux', '1e-9', /^电通量 ΦE = 112\.940906737 N·m²\/C（真空，Q>0 时净电通量向外）$/);
    expect('electromag-sheet-field', '2e-6,0.01', /^场强大小 E = 112940\.906737 V\/m（σ>0，垂直平面向外）；距离 d 处电势差大小 ΔV = 1129\.40906737 V$/);
    expect('electromag-parallel-plate', '0.01,0.001,2,100', /^电容 C = 1\.77083756256e-10 F；极板电荷量大小 Q = 1\.77083756256e-8 C；板间场强 E = 100000 V\/m$/);
    expect('electromag-sphere-capacitance', '0.1,1,1000', /^电容 C = 1\.11265005545e-11 F；电荷量 Q = 1\.11265005545e-8 C；表面场强 E = 10000 V\/m$/);
    expect('electromag-cylindrical-capacitor', '0.005,0.01,1,2.3', /^电容 C = 1\.84599692483e-10 F$/);
    expect('electromag-efield-energy', '1e6,2,0.5', /^电场能量密度 u = 8\.8541878128 J\/m³；电场总能量 W = 4\.4270939064 J$/);
    expect('electromag-dipole', '1e-9,1000,30', /^力矩大小 τ = 5e-7 N·m；电势能 U = -8\.66025403784e-7 J$/);
    expect('electromag-ring-axis', '1e-8,0.05,0.05', /^轴线场强 Ex = 12710\.3176372 V\/m（沿 \+x 方向为正）；电势 V = 1271\.03176372 V$/);
    expect('electromag-disk-axis', '2e-6,0.1,0.1', /^轴线场强 Ex = 33079\.62571 V\/m（沿 \+x 方向为正）；电势 V = 4678\.16553173 V$/);
    expect('electromag-line-charge', '1e-7,0.1,0.2', /^r₁ 处场强大小 E = 17975\.1035845 V\/m（λ>0，沿径向向外）；电势差 ΔV = V\(r₁\)−V\(r₂\) = 1245\.93923699 V$/);
    expect('electromag-shell-field', '2e-6,0.1,0.2', /^场强大小 E = 449377\.589615 V\/m（球壳外部，方向沿径向向外）；电势 V = 89875\.517923 V$/);
    expect('electromag-millikan', '1.63e-14,0.01,1000,9.80665', /^油滴电荷量 q = 1\.59848395e-18 C（约为 9\.9769520793 个元电荷）$/);
    expect('electromag-null-point', '4e-6,1e-6,0.5', /^场强零点距 q₁ = 0\.333333333333 m；距 q₂ = 0\.166666666667 m（位于两电荷之间）$/);
    expect('electromag-lorentz-force', '1.6e-19,1e6,0.5,90', /^洛伦兹力大小 F = 8e-14 N（正电荷方向由右手螺旋定则确定）$/);
    expect('electromag-cyclotron', '9.1093837e-31,1e7,1.602176634e-19,0.01', /^轨道半径 r = 0\.00568563010263 m；回旋周期 T = 3\.57238675229e-9 s；回旋频率 f = 279924898\.769 Hz（非相对论）$/);
    expect('electromag-wire-force', '10,0.5,0.2,30', /^安培力大小 F = 0\.5 N（方向由左手定则确定）$/);
    expect('electromag-straight-wire', '10,0.05', /^磁感应强度大小 B = 0\.0000400000000218 T$/);
    expect('electromag-loop-axis', '5,0.1,0.1', /^轴线上磁感应强度大小 B = 0\.0000111072073514 T$/);
    expect('electromag-solenoid-field', '2,500,0.5', /^内部磁感应强度 B = 0\.00251327412424 T；单位长度匝数 n = 1000 匝\/m$/);
    expect('electromag-toroid-field', '2,500,0.1', /^环内平均磁感应强度 B = 0\.00200000000109 T$/);
    expect('electromag-loop-moment', '2,0.01,100,0.5,30', /^磁矩大小 m = 2 A·m²；磁力矩大小 τ = 0\.5 N·m$/);
    expect('electromag-magnetic-flux', '0.5,0.2,60', /^磁通量 Φ = 0\.05 Wb$/);
    expect('electromag-magnetic-energy', '0.5,1,0.01', /^磁场能量密度 u = 99471\.8393783 J\/m³；磁场总能量 W = 994\.718393783 J$/);
    expect('electromag-solenoid-inductance', '500,0.001,0.5,1', /^自感系数 L = 0\.00062831853106 H$/);
    expect('electromag-inductor-energy', '0.5,4', /^磁场能量 W = 4 J$/);
    expect('electromag-parallel-wires', '10,-5,0.1', /^单位长度作用力大小 F\/L = 0\.000100000000054 N\/m（反向电流，相互排斥）$/);
    expect('electromag-hall', '0.01,0.2,1e22,0.001', /^霍尔系数 RH = 0\.000624150907446 m³\/C；霍尔电压 VH = 0\.00124830181489 V（单载流子，电荷量取 e）$/);
    expect('electromag-coil-ac-emf', '100,0.5,0.02,50', /^感应电动势峰值 εm = 314\.159265359 V；有效值 εrms = 222\.144146908 V；角频率 ω = 314\.159265359 rad\/s$/);
    expect('electromag-motional-emf', '0.5,0.2,10,30', /^动生电动势大小 ε = 0\.5 V（速度与磁场平行或 B、L、v 为 0 时为 0）$/);
    expect('electromag-faraday-emf', '100,0.02,0.05,0.1', /^磁通变化量 ΔΦ = 0\.03 Wb；平均感应电动势大小 \|ε\| = 30 V（方向由楞次定律判定）$/);
    expect('electromag-self-emf', '0.2,5,0.1', /^自感电动势大小 \|ε\| = 10 V（方向阻碍电流变化）$/);
    expect('electromag-rotating-rod', '0.5,0.4,600', /^角速度 ω = 62\.8318530718 rad\/s；动生电动势大小 ε = 2\.51327412287 V$/);
    expect('electromag-skin-depth', '50,5.96e7,1', /^趋肤深度 δ = 0\.00921959830699 m = 9\.21959830699 mm$/);

    /* 代表性边界与异常输入 */
    throws('electromag-coulomb', '', /不能为空/);
    throws('electromag-coulomb', '1e-6,-2e-6', /需要 3 个数值/);
    throws('electromag-coulomb', '1e-6,-2e-6,0', /距离 r必须大于 0/);
    throws('electromag-coulomb', '1e-6,abc,0.1', /不是有效数字/);
    expect('electromag-coulomb', '0,2e-6,0.1', /^库仑力大小 F = 0 N（有电荷为 0，无静电力）$/);
    throws('electromag-point-field', '2e-6,-0.3', /距离 r必须大于 0/);
    throws('electromag-point-potential', '2e-6,0', /距离 r必须大于 0/);
    throws('electromag-pair-energy', '1e-6,2e-6,0', /距离 r必须大于 0/);
    expect('electromag-pair-energy', '1e-6,2e-6,0.1', /^电势能 U = 0\.179751035846 J（正值：排斥）$/);
    throws('electromag-uniform-force', '2e-6,5000,0', /质量 m必须大于 0/);
    expect('electromag-uniform-force', '-2e-6,5000,0.001', /^电场力 F = -0\.01 N（沿 −x，逆电场方向）；加速度 a = -10 m\/s²$/);
    throws('electromag-accel-energy', '1.6e-19,-1000,9.1093837e-31', /加速电压 U不能为负数/);
    throws('electromag-accel-energy', '1,1e20,1e-30', /非相对论公式不适用/);
    throws('electromag-flat-flux', '500,2,181', /0 到 180/);
    expect('electromag-flat-flux', '500,2,90', /^电通量 ΦE = 0 N·m²\/C（V·m）$/);
    throws('electromag-gauss-flux', '1e-9,2', /需要 1 个数值/);
    expect('electromag-gauss-flux', '0', /^电通量 ΦE = 0 N·m²\/C/);
    throws('electromag-sheet-field', '2e-6,-0.01', /距离 d不能为负数/);
    expect('electromag-sheet-field', '0,0.01', /^场强大小 E = 0 V\/m（面电荷密度为 0，无电场）；距离 d 处电势差大小 ΔV = 0 V$/);
    throws('electromag-parallel-plate', '0.01,0,2,100', /板间距 d必须大于 0/);
    throws('electromag-parallel-plate', '0.01,0.001,0.5,100', /必须大于等于 1/);
    throws('electromag-sphere-capacitance', '0,1,1000', /半径 R必须大于 0/);
    throws('electromag-cylindrical-capacitor', '0.01,0.01,1,1', /外半径 b 必须大于内半径 a/);
    throws('electromag-cylindrical-capacitor', '0,0.01,1,1', /内半径 a必须大于 0/);
    throws('electromag-efield-energy', '1e6,0.9,0.5', /必须大于等于 1/);
    throws('electromag-dipole', '1e-9,1000,200', /0 到 180/);
    expect('electromag-dipole', '1e-9,1000,90', /^力矩大小 τ = 0\.000001 N·m；电势能 U = 0 J$/);
    throws('electromag-ring-axis', '1e-8,0,0.05', /半径 R必须大于 0/);
    expect('electromag-ring-axis', '1e-8,0.05,0', /^轴线场强 Ex = 0 V\/m（沿 \+x 方向为正）；电势 V = 1797\.51035846 V$/);
    throws('electromag-disk-axis', '2e-6,0.1,-0.1', /轴向距离 x不能为负数/);
    expect('electromag-disk-axis', '2e-6,0.1,0', /^轴线场强 Ex = 112940\.906737 V\/m（沿 \+x 方向为正）；电势 V = 11294\.0906737 V$/);
    throws('electromag-line-charge', '1e-7,0,0.2', /距离 r₁必须大于 0/);
    expect('electromag-line-charge', '1e-7,0.2,0.2', /^r₁ 处场强大小 E = 8987\.55179226 V\/m（λ>0，沿径向向外）；电势差 ΔV = V\(r₁\)−V\(r₂\) = 0 V$/);
    throws('electromag-shell-field', '2e-6,0.1,0', /距离 r必须大于 0/);
    expect('electromag-shell-field', '2e-6,0.1,0.05', /^场强大小 E = 0 V\/m（球壳内部，场强为 0）；电势 V = 179751\.035846 V$/);
    throws('electromag-millikan', '1.63e-14,0.01,0,9.80665', /平衡电压 U必须大于 0/);
    throws('electromag-null-point', '4e-6,0,0.5', /电荷 q₂必须大于 0/);
    throws('electromag-lorentz-force', '1.6e-19,1e6,0.5,180.1', /0 到 180/);
    throws('electromag-lorentz-force', '1.6e-19,-1e6,0.5,90', /速度 v不能为负数/);
    expect('electromag-lorentz-force', '1.6e-19,1e6,0.5,0', /^洛伦兹力大小 F = 0 N（速度与磁场平行/);
    throws('electromag-cyclotron', '9.1093837e-31,1e7,0.01', /需要 4 个数值/);
    throws('electromag-cyclotron', '9.1093837e-31,1e7,0,0.01', /电荷量 \|q\|必须大于 0/);
    expect('electromag-cyclotron', '9.1093837e-31,0,1.602176634e-19,0.01', /^轨道半径 r = 0 m；回旋周期 T = 3\.57238675229e-9 s/);
    throws('electromag-wire-force', '10,0.5,0.2,180.1', /0 到 180/);
    expect('electromag-wire-force', '10,0.5,0.2,0', /^安培力大小 F = 0 N（电流与磁场平行/);
    throws('electromag-straight-wire', '10,-0.05', /距离 r必须大于 0/);
    throws('electromag-loop-axis', '5,0,0.1', /半径 R必须大于 0/);
    expect('electromag-loop-axis', '5,0.1,0', /^轴线上磁感应强度大小 B = 0\.000031415926553 T$/);
    throws('electromag-solenoid-field', '2,500.5,0.5', /总匝数 N必须是大于等于 1 的整数/);
    throws('electromag-solenoid-field', '2,500,0', /长度 L必须大于 0/);
    throws('electromag-toroid-field', '2,0,0.1', /总匝数 N必须是大于等于 1 的整数/);
    throws('electromag-loop-moment', '2,0.01,1.5,0.5,30', /匝数 N必须是大于等于 1 的整数/);
    throws('electromag-magnetic-flux', '0.5,0.2,-1', /0 到 180/);
    expect('electromag-magnetic-flux', '0.5,0.2,90', /^磁通量 Φ = 0 Wb$/);
    throws('electromag-magnetic-energy', '0.5,0,0.01', /相对磁导率 μr必须大于 0/);
    throws('electromag-solenoid-inductance', '500,0,0.5,1', /横截面积 A必须大于 0/);
    throws('electromag-inductor-energy', '0.5,-4', /电流 I不能为负数/);
    expect('electromag-inductor-energy', '0,4', /^磁场能量 W = 0 J$/);
    throws('electromag-parallel-wires', '10,-5,0', /间距 d必须大于 0/);
    expect('electromag-parallel-wires', '10,5,0.1', /^单位长度作用力大小 F\/L = 0\.000100000000054 N\/m（同向电流，相互吸引）$/);
    throws('electromag-hall', '0.01,0.2,0,0.001', /载流子浓度 n必须大于 0/);
    expect('electromag-hall', '0,0.2,1e22,0.001', /^霍尔系数 RH = 0\.000624150907446 m³\/C；霍尔电压 VH = 0 V/);
    throws('electromag-coil-ac-emf', '100,0.5,0.02,0', /频率 f必须大于 0/);
    throws('electromag-coil-ac-emf', '0,0.5,0.02,50', /匝数 N必须是大于等于 1 的整数/);
    throws('electromag-motional-emf', '0.5,0.2,-10,30', /速度 v不能为负数/);
    expect('electromag-motional-emf', '0.5,0.2,10,0', /^动生电动势大小 ε = 0 V/);
    throws('electromag-faraday-emf', '100,0.02,0.05,0', /时间间隔 Δt必须大于 0/);
    expect('electromag-faraday-emf', '100,0.05,0.02,0.1', /^磁通变化量 ΔΦ = -0\.03 Wb；平均感应电动势大小 \|ε\| = 30 V/);
    throws('electromag-self-emf', '0.2,5,-0.1', /时间间隔 Δt必须大于 0/);
    expect('electromag-self-emf', '0.2,-5,0.1', /^自感电动势大小 \|ε\| = 10 V/);
    throws('electromag-rotating-rod', '0.5,0,600', /导体棒长度 L必须大于 0/);
    expect('electromag-rotating-rod', '0.5,0.4,0', /^角速度 ω = 0 rad\/s；动生电动势大小 ε = 0 V$/);
    throws('electromag-skin-depth', '0,5.96e7,1', /频率 f必须大于 0/);
    throws('electromag-skin-depth', '50,0,1', /电导率 σ必须大于 0/);
    throws('electromag-coulomb', 123, /请输入用英文逗号分隔/);

    if (failed) {
      console.error('electromag.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('electromag.js 自测通过：' + passed + ' 项断言，40 个工具。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
