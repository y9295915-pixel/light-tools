/* vibration.js — 振动、波动与简谐运动（40 项）
 * 浏览器经典脚本 IIFE：通过全局 add(id, cat, name, desc, sample, actions) 注册 physics 工具。
 * 直接运行 node vibration.js 时使用内置收集器，并执行全部示例与边界自测。
 * 仅做基础物理数值计算，不含任何安全建议；各输入单位与公式见每项说明。
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    local[id] = { id, cat, name, desc, sample, actions };
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions);
  };

  /* ---------- 通用解析、校验与格式化 ---------- */

  const G0 = 9.80665;              // 标准重力加速度 m/s²
  const C_LIGHT = 299792458;       // 真空光速 m/s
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

  /* 第一类完全椭圆积分 K(k)，k=sin(θ/2)，0≤θ<π；用 AGM 计算。 */
  function ellipticK(theta) {
    let a = 1;
    let b = Math.cos(theta / 2);
    for (let i = 0; i < 80; i++) {
      const na = (a + b) / 2;
      const nb = Math.sqrt(a * b);
      if (Math.abs(na - nb) <= 1e-15 * na) { a = na; b = nb; break; }
      a = na;
      b = nb;
    }
    return Math.PI / (2 * a);
  }

  /* ---------- 简谐运动运动学与能量 ---------- */

  add('vibration-shm-state', 'physics', '简谐运动状态量',
    '按顺序输入振幅 A m（≥0）、频率 f Hz（>0）、时刻 t s（≥0）、初相 φ₀ °，英文逗号分隔；x=A·cos(2πft+φ₀)，v=−2πfA·sin(2πft+φ₀)，a=−(2πf)²x',
    '0.1,2,0.05,0', {
      '计算': s => {
        const [A, f, t, phi0] = parse(s, ['振幅 A', '频率 f', '时刻 t', '初相 φ₀']);
        nonNegative(A, '振幅 A');
        positive(f, '频率 f');
        nonNegative(t, '时刻 t');
        const w = 2 * Math.PI * f;
        const theta = w * t + rad(phi0);
        const x = A * Math.cos(theta);
        return 'x = ' + fmt(x, 'm') + '；v = ' + fmt(-A * w * Math.sin(theta), 'm/s') + '；a = ' + fmt(-w * w * x, 'm/s²');
      }
    });

  add('vibration-shm-initial', 'physics', '简谐运动初相与振幅',
    '按顺序输入初始位移 x₀ m、初始速度 v₀ m/s、频率 f Hz（>0），英文逗号分隔；A=√[x₀²+(v₀/ω)²]，φ=atan2(−v₀/ω, x₀)，ω=2πf，要求 x₀、v₀ 不同时为 0',
    '0.03,-0.4,2', {
      '计算': s => {
        const [x0, v0, f] = parse(s, ['初始位移 x₀', '初始速度 v₀', '频率 f']);
        positive(f, '频率 f');
        const w = 2 * Math.PI * f;
        const A = Math.hypot(x0, v0 / w);
        if (A === 0) fail('初始位移和初始速度不能同时为 0，否则振幅为 0、初相无定义');
        const phi = Math.atan2(-v0 / w, x0) * 180 / Math.PI;
        return '振幅 A = ' + fmt(A, 'm') + '；初相 φ = ' + fmt(phi, '°');
      }
    });

  add('vibration-shm-energy', 'physics', '简谐运动能量分配',
    '按顺序输入劲度系数 k N/m（>0）、振幅 A m（>0）、位移 x m（|x|≤A），英文逗号分隔；总能量 E=½kA²，势能 Ep=½kx²，动能 Ek=½k(A²−x²)',
    '200,0.05,0.03', {
      '计算': s => {
        const [k, A, x] = parse(s, ['劲度系数 k', '振幅 A', '位移 x']);
        positive(k, '劲度系数 k');
        positive(A, '振幅 A');
        if (Math.abs(x) > A) fail('位移绝对值不能超过振幅 A');
        const E = 0.5 * k * A * A;
        const Ep = 0.5 * k * x * x;
        const Ek = 0.5 * k * (A * A - x * x);
        return '总能量 E = ' + fmt(E, 'J') + '；势能 Ep = ' + fmt(Ep, 'J') + '；动能 Ek = ' + fmt(Ek, 'J') +
          '（动能占 ' + fmt(100 * Ek / E, '%') + '）';
      }
    });

  add('vibration-shm-peaks', 'physics', '简谐运动峰值速度与加速度',
    '按顺序输入振幅 A m（>0）、振子质量 m kg（>0）、劲度系数 k N/m（>0），英文逗号分隔；ω=√(k/m)，vmax=Aω，amax=Aω²',
    '0.02,0.5,200', {
      '计算': s => {
        const [A, m, k] = parse(s, ['振幅 A', '质量 m', '劲度系数 k']);
        positive(A, '振幅 A');
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        const w = Math.sqrt(k / m);
        return '最大速度 vmax = ' + fmt(A * w, 'm/s') + '；最大加速度 amax = ' + fmt(A * w * w, 'm/s²');
      }
    });

  add('vibration-shm-rms', 'physics', '简谐运动有效值',
    '按顺序输入振幅 A m（≥0）、频率 f Hz（>0），英文逗号分隔；x有效=A/√2，v有效=2πfA/√2，a有效=(2πf)²A/√2',
    '0.01,50', {
      '计算': s => {
        const [A, f] = parse(s, ['振幅 A', '频率 f']);
        nonNegative(A, '振幅 A');
        positive(f, '频率 f');
        const w = 2 * Math.PI * f;
        const r = A / Math.SQRT2;
        return '位移有效值 = ' + fmt(r, 'm') + '；速度有效值 = ' + fmt(w * r, 'm/s') +
          '；加速度有效值 = ' + fmt(w * w * r, 'm/s²');
      }
    });

  /* ---------- 弹簧振子与多体振动 ---------- */

  add('vibration-spring-mass', 'physics', '弹簧振子周期与频率',
    '按顺序输入振子质量 m kg（>0）、弹簧劲度系数 k N/m（>0），英文逗号分隔；ω=√(k/m)，T=2π√(m/k)，f=1/T',
    '0.5,200', {
      '计算': s => {
        const [m, k] = parse(s, ['质量 m', '劲度系数 k']);
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        const w = Math.sqrt(k / m);
        const T = 2 * Math.PI / w;
        return '角频率 ω = ' + fmt(w, 'rad/s') + '；周期 T = ' + fmt(T, 's') + '；频率 f = ' + fmt(1 / T, 'Hz');
      }
    });

  add('vibration-spring-effective', 'physics', '考虑弹簧质量的振子周期',
    '按顺序输入外挂质量 m kg（>0）、弹簧自身质量 ms kg（≥0）、劲度系数 k N/m（>0），英文逗号分隔；均匀弹簧取有效质量 m+ms/3，T=2π√[(m+ms/3)/k]',
    '0.5,0.3,200', {
      '计算': s => {
        const [m, ms, k] = parse(s, ['外挂质量 m', '弹簧质量 ms', '劲度系数 k']);
        positive(m, '外挂质量 m');
        nonNegative(ms, '弹簧质量 ms');
        positive(k, '劲度系数 k');
        const me = m + ms / 3;
        const T = 2 * Math.PI * Math.sqrt(me / k);
        return '有效质量 m有效 = ' + fmt(me, 'kg') + '；周期 T = ' + fmt(T, 's') + '；频率 f = ' + fmt(1 / T, 'Hz');
      }
    });

  add('vibration-spring-combine', 'physics', '弹簧串并联等效劲度',
    '按顺序输入两个弹簧的劲度系数 k₁、k₂ N/m（均>0），英文逗号分隔；串联 k=k₁k₂/(k₁+k₂)，并联 k=k₁+k₂',
    '200,300', {
      '计算': s => {
        const [k1, k2] = parse(s, ['劲度系数 k₁', '劲度系数 k₂']);
        positive(k1, '劲度系数 k₁');
        positive(k2, '劲度系数 k₂');
        return '串联等效劲度 = ' + fmt(k1 * k2 / (k1 + k2), 'N/m') + '；并联等效劲度 = ' + fmt(k1 + k2, 'N/m');
      }
    });

  add('vibration-two-mass', 'physics', '双质量弹簧振子频率',
    '按顺序输入质量 m₁、m₂ kg（均>0）、弹簧劲度系数 k N/m（>0），英文逗号分隔；折合质量 μ=m₁m₂/(m₁+m₂)，ω=√(k/μ)，f=ω/(2π)',
    '1,3,400', {
      '计算': s => {
        const [m1, m2, k] = parse(s, ['质量 m₁', '质量 m₂', '劲度系数 k']);
        positive(m1, '质量 m₁');
        positive(m2, '质量 m₂');
        positive(k, '劲度系数 k');
        const mu = m1 * m2 / (m1 + m2);
        const w = Math.sqrt(k / mu);
        const f = w / (2 * Math.PI);
        return '折合质量 μ = ' + fmt(mu, 'kg') + '；频率 f = ' + fmt(f, 'Hz') + '；周期 T = ' + fmt(1 / f, 's');
      }
    });

  /* ---------- 摆与耦合振动 ---------- */

  add('vibration-pendulum', 'physics', '单摆周期（摆角修正）',
    '按顺序输入摆长 L m（>0）、重力加速度 g m/s²（>0）、最大摆角 θ₀ °（0≤θ₀<180），英文逗号分隔；T=4√(L/g)·K(sin(θ₀/2))，小角度周期 T₀=2π√(L/g)',
    '1,9.80665,30', {
      '计算': s => {
        const [L, g, theta0] = parse(s, ['摆长 L', '重力加速度 g', '最大摆角 θ₀']);
        positive(L, '摆长 L');
        positive(g, '重力加速度 g');
        if (theta0 < 0 || theta0 >= 180) fail('最大摆角 θ₀ 必须在 0° 到小于 180° 的范围内');
        const T0 = 2 * Math.PI * Math.sqrt(L / g);
        const T = 4 * Math.sqrt(L / g) * ellipticK(rad(theta0));
        return '小角度周期 T₀ = ' + fmt(T0, 's') + '；摆角 θ₀ 下周期 T = ' + fmt(T, 's') +
          '（修正系数 ' + fmt(T / T0) + '）';
      }
    });

  add('vibration-physical-pendulum', 'physics', '复摆周期',
    '按顺序输入绕悬轴转动惯量 I kg·m²（>0）、质量 m kg（>0）、质心到悬轴距离 d m（>0）、重力加速度 g m/s²（>0），英文逗号分隔；T=2π√[I/(mgd)]，等效摆长 L等=I/(md)',
    '0.2,2,0.25,9.80665', {
      '计算': s => {
        const [I, m, d, g] = parse(s, ['转动惯量 I', '质量 m', '质心距离 d', '重力加速度 g']);
        positive(I, '转动惯量 I');
        positive(m, '质量 m');
        positive(d, '质心距离 d');
        positive(g, '重力加速度 g');
        const T = 2 * Math.PI * Math.sqrt(I / (m * g * d));
        return '周期 T = ' + fmt(T, 's') + '；等效摆长 L等 = ' + fmt(I / (m * d), 'm');
      }
    });

  add('vibration-torsion-pendulum', 'physics', '扭摆周期',
    '按顺序输入转动惯量 I kg·m²（>0）、扭转刚度 κ N·m/rad（>0），英文逗号分隔；T=2π√(I/κ)，f=1/T',
    '0.05,2', {
      '计算': s => {
        const [I, kappa] = parse(s, ['转动惯量 I', '扭转刚度 κ']);
        positive(I, '转动惯量 I');
        positive(kappa, '扭转刚度 κ');
        const T = 2 * Math.PI * Math.sqrt(I / kappa);
        return '周期 T = ' + fmt(T, 's') + '；频率 f = ' + fmt(1 / T, 'Hz');
      }
    });

  add('vibration-coupled-pendulum', 'physics', '耦合摆简正频率',
    '按顺序输入摆长 L m（>0）、重力加速度 g m/s²（>0）、每个摆球质量 m kg（>0）、弹簧劲度系数 k N/m（≥0，弹簧连接两摆球），英文逗号分隔；ω同=√(g/L)，ω反=√(g/L+2k/m)',
    '1,9.80665,0.5,20', {
      '计算': s => {
        const [L, g, m, k] = parse(s, ['摆长 L', '重力加速度 g', '质量 m', '劲度系数 k']);
        positive(L, '摆长 L');
        positive(g, '重力加速度 g');
        positive(m, '质量 m');
        nonNegative(k, '劲度系数 k');
        const ws = Math.sqrt(g / L);
        const wa = Math.sqrt(g / L + 2 * k / m);
        return '同相角频率 ω同 = ' + fmt(ws, 'rad/s') + '（' + fmt(ws / (2 * Math.PI), 'Hz') + '）；反相角频率 ω反 = ' +
          fmt(wa, 'rad/s') + '（' + fmt(wa / (2 * Math.PI), 'Hz') + '）';
      }
    });

  add('vibration-conical-pendulum', 'physics', '圆锥摆周期与线速度',
    '按顺序输入摆线长 L m（>0）、摆线与竖直方向夹角 θ °（0<θ<90）、重力加速度 g m/s²（>0），英文逗号分隔；半径 r=L·sinθ，T=2π√(L·cosθ/g)，v=r·2π/T',
    '0.5,30,9.80665', {
      '计算': s => {
        const [L, theta, g] = parse(s, ['摆线长 L', '夹角 θ', '重力加速度 g']);
        positive(L, '摆线长 L');
        inRange(theta, 0, 90, '夹角 θ');
        if (!(theta > 0)) fail('夹角 θ 必须大于 0°，否则不能形成圆锥摆');
        if (!(theta < 90)) fail('夹角 θ 必须小于 90°，否则摆线趋于水平、周期无意义');
        positive(g, '重力加速度 g');
        const tr = rad(theta);
        const r = L * Math.sin(tr);
        const T = 2 * Math.PI * Math.sqrt(L * Math.cos(tr) / g);
        const w = 2 * Math.PI / T;
        return '圆周半径 r = ' + fmt(r, 'm') + '；周期 T = ' + fmt(T, 's') + '；角速度 ω = ' + fmt(w, 'rad/s') +
          '；线速度 v = ' + fmt(r * w, 'm/s');
      }
    });

  add('vibration-pendulum-lowest', 'physics', '单摆最低点速度与绳张力',
    '按顺序输入摆长 L m（>0）、摆球质量 m kg（>0）、释放角 θ₀ °（0≤θ₀≤90，从静止释放）、重力加速度 g m/s²（>0），英文逗号分隔；v=√[2gL(1−cosθ₀)]，最低点绳张力 F=m g(3−2cosθ₀)',
    '1,0.5,60,9.80665', {
      '计算': s => {
        const [L, m, theta0, g] = parse(s, ['摆长 L', '质量 m', '释放角 θ₀', '重力加速度 g']);
        positive(L, '摆长 L');
        positive(m, '质量 m');
        inRange(theta0, 0, 90, '释放角 θ₀');
        positive(g, '重力加速度 g');
        const c = Math.cos(rad(theta0));
        const v = Math.sqrt(2 * g * L * (1 - c));
        const F = m * g * (3 - 2 * c);
        return '最低点速度 v = ' + fmt(v, 'm/s') + '；绳张力 F = ' + fmt(F, 'N');
      }
    });

  /* ---------- 阻尼、受迫振动与隔振 ---------- */

  add('vibration-damped', 'physics', '阻尼振动频率与衰减',
    '按顺序输入质量 m kg（>0）、劲度系数 k N/m（>0）、黏性阻尼系数 b N·s/m（≥0），英文逗号分隔；ω₀=√(k/m)，γ=b/(2m)，欠阻尼时 ωd=√(ω₀²−γ²)、f d=ωd/(2π)、振幅衰减时间常数 τ=1/γ；γ≥ω₀ 时为临界/过阻尼，不产生周期振动',
    '1,100,2', {
      '计算': s => {
        const [m, k, b] = parse(s, ['质量 m', '劲度系数 k', '阻尼系数 b']);
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        nonNegative(b, '阻尼系数 b');
        const w0 = Math.sqrt(k / m);
        const gamma = b / (2 * m);
        if (b === 0) {
          return '无阻尼：ω₀ = ' + fmt(w0, 'rad/s') + '；f₀ = ' + fmt(w0 / (2 * Math.PI), 'Hz') + '；振幅不衰减';
        }
        const head = 'ω₀ = ' + fmt(w0, 'rad/s') + '；γ = ' + fmt(gamma, '1/s') + '；';
        const ratio = gamma / w0;
        if (ratio < 1 - 1e-12) {
          const wd = Math.sqrt(w0 * w0 - gamma * gamma);
          return head + '欠阻尼：ωd = ' + fmt(wd, 'rad/s') + '；f d = ' + fmt(wd / (2 * Math.PI), 'Hz') +
            '；振幅衰减时间常数 τ = ' + fmt(1 / gamma, 's');
        }
        if (Math.abs(ratio - 1) <= 1e-12) return head + '临界阻尼（不产生周期振动）';
        return head + '过阻尼（不产生周期振动）';
      }
    });

  add('vibration-log-decrement', 'physics', '对数减缩与阻尼比',
    '按顺序输入初始振幅 A₀（任意相同单位，>0）、经过 n 个周期后的振幅 Aₙ（同单位，0<Aₙ≤A₀）、周期数 n（正整数），英文逗号分隔；δ=(1/n)·ln(A₀/Aₙ)，ζ=δ/√(4π²+δ²)',
    '1,0.5,1', {
      '计算': s => {
        const [A0, An, n] = parse(s, ['初始振幅 A₀', 'n 周期后振幅 Aₙ', '周期数 n']);
        positive(A0, '初始振幅 A₀');
        positive(An, 'n 周期后振幅 Aₙ');
        if (An > A0) fail('n 个周期后的振幅不能大于初始振幅');
        integerAtLeast(n, 1, '周期数 n');
        const delta = Math.log(A0 / An) / n;
        const zeta = delta / Math.sqrt(4 * Math.PI * Math.PI + delta * delta);
        return '对数减缩 δ = ' + fmt(delta) + '；阻尼比 ζ = ' + fmt(zeta) +
          (delta === 0 ? '（振幅无衰减）' : '');
      }
    });

  add('vibration-forced', 'physics', '受迫振动稳态振幅与相位',
    '按顺序输入质量 m kg（>0）、劲度系数 k N/m（>0）、阻尼系数 b N·s/m（≥0）、驱动力幅值 F₀ N（>0）、驱动力频率 f Hz（>0），英文逗号分隔；ω=2πf，振幅 A=F₀/√[(k−mω²)²+(bω)²]，位移滞后相位 φ=atan2(bω, k−mω²)',
    '1,100,2,10,1.5', {
      '计算': s => {
        const [m, k, b, F0, f] = parse(s, ['质量 m', '劲度系数 k', '阻尼系数 b', '驱动力幅值 F₀', '驱动力频率 f']);
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        nonNegative(b, '阻尼系数 b');
        positive(F0, '驱动力幅值 F₀');
        positive(f, '驱动力频率 f');
        const w = 2 * Math.PI * f;
        const X = k - m * w * w;
        const Y = b * w;
        const D = X * X + Y * Y;
        if (!Number.isFinite(X) || !Number.isFinite(Y) || !Number.isFinite(D)) fail('输入数值过大，计算结果超出可计算范围');
        if (!(D > 0)) fail('驱动力频率等于固有频率且阻尼为 0，稳态振幅无界，请增大阻尼或改变频率');
        const A = F0 / Math.sqrt(D);
        const phi = Math.atan2(Y, X) * 180 / Math.PI;
        return '稳态振幅 A = ' + fmt(A, 'm') + '；位移滞后相位 φ = ' + fmt(phi, '°');
      }
    });

  add('vibration-absorbed-power', 'physics', '受迫振动平均吸振功率',
    '按顺序输入质量 m kg（>0）、劲度系数 k N/m（>0）、阻尼系数 b N·s/m（≥0）、驱动力幅值 F₀ N（>0）、驱动力频率 f Hz（>0），英文逗号分隔；P=½F₀²bω²/[(k−mω²)²+(bω)²]，ω=2πf',
    '1,100,2,10,1.5', {
      '计算': s => {
        const [m, k, b, F0, f] = parse(s, ['质量 m', '劲度系数 k', '阻尼系数 b', '驱动力幅值 F₀', '驱动力频率 f']);
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        nonNegative(b, '阻尼系数 b');
        positive(F0, '驱动力幅值 F₀');
        positive(f, '驱动力频率 f');
        const w = 2 * Math.PI * f;
        const X = k - m * w * w;
        const Y = b * w;
        const D = X * X + Y * Y;
        if (!Number.isFinite(X) || !Number.isFinite(Y) || !Number.isFinite(D)) fail('输入数值过大，计算结果超出可计算范围');
        if (!(D > 0)) fail('驱动力频率等于固有频率且阻尼为 0，平均吸振功率无界，请增大阻尼或改变频率');
        const P = 0.5 * F0 * F0 * b * w * w / D;
        return '平均吸振功率 P = ' + fmt(P, 'W');
      }
    });

  add('vibration-quality', 'physics', '机械谐振品质因数',
    '按顺序输入质量 m kg（>0）、劲度系数 k N/m（>0）、阻尼系数 b N·s/m（>0），英文逗号分隔；ω₀=√(k/m)，f₀=ω₀/(2π)，Q=√(mk)/b，半功率带宽 Δf=f₀/Q',
    '1,100,2', {
      '计算': s => {
        const [m, k, b] = parse(s, ['质量 m', '劲度系数 k', '阻尼系数 b']);
        positive(m, '质量 m');
        positive(k, '劲度系数 k');
        positive(b, '阻尼系数 b');
        const f0 = Math.sqrt(k / m) / (2 * Math.PI);
        const Q = Math.sqrt(m * k) / b;
        return '品质因数 Q = ' + fmt(Q) + '；谐振频率 f₀ = ' + fmt(f0, 'Hz') + '；半功率带宽 Δf = ' + fmt(f0 / Q, 'Hz');
      }
    });

  add('vibration-isolation', 'physics', '隔振传递率',
    '按顺序输入阻尼比 ζ（≥0，无量纲）、频率比 r=驱动频率/固有频率（>0），英文逗号分隔；传递率 Tr=√[1+(2ζr)²]/√[(1−r²)²+(2ζr)²]，分贝值=20·log10(Tr)',
    '0.1,3', {
      '计算': s => {
        const [zeta, r] = parse(s, ['阻尼比 ζ', '频率比 r']);
        nonNegative(zeta, '阻尼比 ζ');
        positive(r, '频率比 r');
        const a = 2 * zeta * r;
        const D = (1 - r * r) * (1 - r * r) + a * a;
        if (!Number.isFinite(D) || !Number.isFinite(a * a)) fail('输入数值过大，计算结果超出可计算范围');
        if (!(D > 0)) fail('无阻尼且频率比等于 1 时传递率无界，请增大阻尼比或改变频率比');
        const Tr = Math.sqrt(1 + a * a) / Math.sqrt(D);
        const db = 20 * Math.log10(Tr);
        return '传递率 Tr = ' + fmt(Tr) + '（' + fmt(db, 'dB') + '）';
      }
    });

  /* ---------- 其他典型振动系统 ---------- */

  add('vibration-floating', 'physics', '浮体垂荡周期',
    '按顺序输入浮体质量 m kg（>0）、液体密度 ρ kg/m³（>0）、水线面面积 A m²（>0），英文逗号分隔；取 g=9.80665 m/s²，ω=√(ρgA/m)，T=2π/ω',
    '100,1000,0.5', {
      '计算': s => {
        const [m, rho, A] = parse(s, ['浮体质量 m', '液体密度 ρ', '水线面面积 A']);
        positive(m, '浮体质量 m');
        positive(rho, '液体密度 ρ');
        positive(A, '水线面面积 A');
        const w = Math.sqrt(rho * G0 * A / m);
        const T = 2 * Math.PI / w;
        return '垂荡周期 T = ' + fmt(T, 's') + '；垂荡频率 f = ' + fmt(1 / T, 'Hz');
      }
    });

  add('vibration-utube', 'physics', 'U形管液柱振动周期',
    '输入 U 形管中液体柱的总长度 L m（>0）；取 g=9.80665 m/s²，T=2π√[L/(2g)]，f=1/T',
    '0.5', {
      '计算': s => {
        const [L] = parse(s, ['液柱总长度 L']);
        positive(L, '液柱总长度 L');
        const T = 2 * Math.PI * Math.sqrt(L / (2 * G0));
        return '振动周期 T = ' + fmt(T, 's') + '；频率 f = ' + fmt(1 / T, 'Hz');
      }
    });

  add('vibration-helmholtz', 'physics', '亥姆霍兹共振频率',
    '按顺序输入空腔体积 V m³（>0）、短颈截面积 S m²（>0）、短颈长度 L m（>0）、介质声速 c m/s（>0），英文逗号分隔；理想模型不计端口修正，f=c/(2π)·√[S/(VL)]',
    '0.001,0.0001,0.02,343', {
      '计算': s => {
        const [V, S, L, c] = parse(s, ['空腔体积 V', '短颈截面积 S', '短颈长度 L', '声速 c']);
        positive(V, '空腔体积 V');
        positive(S, '短颈截面积 S');
        positive(L, '短颈长度 L');
        positive(c, '声速 c');
        const f = c / (2 * Math.PI) * Math.sqrt(S / (V * L));
        return '亥姆霍兹共振频率 f = ' + fmt(f, 'Hz');
      }
    });

  add('vibration-cantilever', 'physics', '悬臂梁一阶固有频率',
    '按顺序输入弹性模量 E Pa（>0）、截面惯性矩 I m⁴（>0）、梁单位长度质量 m线 kg/m（>0）、梁长 L m（>0），英文逗号分隔；Euler–Bernoulli 等截面悬臂梁，ω₁=(1.87510407)²√[EI/(m线L⁴)]，f₁=ω₁/(2π)',
    '70e9,4e-8,0.8,0.5', {
      '计算': s => {
        const [E, I, mbar, L] = parse(s, ['弹性模量 E', '截面惯性矩 I', '线质量 m线', '梁长 L']);
        positive(E, '弹性模量 E');
        positive(I, '截面惯性矩 I');
        positive(mbar, '线质量 m线');
        positive(L, '梁长 L');
        const beta = 1.875104068711961;
        const w = beta * beta * Math.sqrt(E * I / (mbar * Math.pow(L, 4)));
        const f = w / (2 * Math.PI);
        return '一阶固有频率 f₁ = ' + fmt(f, 'Hz') + '；一阶固有角频率 ω₁ = ' + fmt(w, 'rad/s');
      }
    });

  add('vibration-membrane', 'physics', '圆形薄膜基频',
    '按顺序输入薄膜半径 a m（>0）、张力（单位长度受力）T N/m（>0）、面密度 σ kg/m²（>0），英文逗号分隔；边缘固定圆形薄膜，f₁=[2.40482556/(2πa)]·√(T/σ)',
    '0.1,100,0.02', {
      '计算': s => {
        const [a, T, sigma] = parse(s, ['半径 a', '张力 T', '面密度 σ']);
        positive(a, '半径 a');
        positive(T, '张力 T');
        positive(sigma, '面密度 σ');
        const f = 2.4048255576957727 / (2 * Math.PI * a) * Math.sqrt(T / sigma);
        return '基频 f₁ = ' + fmt(f, 'Hz') + '；基频角频率 ω₁ = ' + fmt(2 * Math.PI * f, 'rad/s');
      }
    });

  /* ---------- 机械波、界面与多普勒 ---------- */

  add('vibration-wave-particle', 'physics', '平面简谐波质点状态',
    '按顺序输入振幅 A m（≥0）、波长 λ m（>0）、频率 f Hz（>0）、位置 x m、时刻 t s（≥0）、初相 φ₀ °，英文逗号分隔；取 y=A·cos(kx−ωt+φ₀)，k=2π/λ，ω=2πf，vy=∂y/∂t，ay=∂²y/∂t²',
    '0.02,0.5,10,0.1,0.01,0', {
      '计算': s => {
        const [A, lambda, f, x, t, phi0] = parse(s, ['振幅 A', '波长 λ', '频率 f', '位置 x', '时刻 t', '初相 φ₀']);
        nonNegative(A, '振幅 A');
        positive(lambda, '波长 λ');
        positive(f, '频率 f');
        nonNegative(t, '时刻 t');
        const k = 2 * Math.PI / lambda;
        const w = 2 * Math.PI * f;
        const theta = k * x - w * t + rad(phi0);
        const y = A * Math.cos(theta);
        return '位移 y = ' + fmt(y, 'm') + '；质点速度 vy = ' + fmt(A * w * Math.sin(theta), 'm/s') +
          '；质点加速度 ay = ' + fmt(-w * w * y, 'm/s²');
      }
    });

  add('vibration-string-wave', 'physics', '弦波波速与平均功率',
    '按顺序输入弦张力 T N（>0）、线密度 μ kg/m（>0）、波幅 A m（≥0）、频率 f Hz（>0），英文逗号分隔；波速 v=√(T/μ)，平均能量密度（每单位长度）u=½μω²A²，平均功率 P=u·v，ω=2πf',
    '100,0.01,0.005,100', {
      '计算': s => {
        const [T, mu, A, f] = parse(s, ['张力 T', '线密度 μ', '波幅 A', '频率 f']);
        positive(T, '张力 T');
        positive(mu, '线密度 μ');
        nonNegative(A, '波幅 A');
        positive(f, '频率 f');
        const v = Math.sqrt(T / mu);
        const w = 2 * Math.PI * f;
        const u = 0.5 * mu * w * w * A * A;
        return '波速 v = ' + fmt(v, 'm/s') + '；平均能量密度 u = ' + fmt(u, 'J/m') + '；平均功率 P = ' + fmt(u * v, 'W');
      }
    });

  add('vibration-boundary', 'physics', '弦波界面反射与透射',
    '按顺序输入界面左侧弦线密度 μ₁、右侧弦线密度 μ₂ kg/m（均>0），英文逗号分隔；两侧张力相同，振幅反射系数 r=(√μ₁−√μ₂)/(√μ₁+√μ₂)，透射系数 t=2√μ₁/(√μ₁+√μ₂)，能量反射率 R=r²，能量透射率 T=1−R',
    '0.01,0.04', {
      '计算': s => {
        const [mu1, mu2] = parse(s, ['左侧线密度 μ₁', '右侧线密度 μ₂']);
        positive(mu1, '左侧线密度 μ₁');
        positive(mu2, '右侧线密度 μ₂');
        const z1 = Math.sqrt(mu1);
        const z2 = Math.sqrt(mu2);
        const r = (z1 - z2) / (z1 + z2);
        const t = 2 * z1 / (z1 + z2);
        const R = r * r;
        return '振幅反射系数 r = ' + fmt(r) + '；振幅透射系数 t = ' + fmt(t) + '；能量反射率 R = ' + fmt(R) +
          '；能量透射率 T = ' + fmt(1 - R);
      }
    });

  add('vibration-water-wave', 'physics', '水波相速度与群速度',
    '按顺序输入水深 h m（>0）、波长 λ m（>0），英文逗号分隔；取 g=9.80665 m/s²，色散关系 ω²=gk·tanh(kh)，k=2π/λ；相速度 vp=ω/k，群速度 vg=½vp[1+2kh/sinh(2kh)]',
    '2,10', {
      '计算': s => {
        const [h, lambda] = parse(s, ['水深 h', '波长 λ']);
        positive(h, '水深 h');
        positive(lambda, '波长 λ');
        const k = 2 * Math.PI / lambda;
        const kh = k * h;
        if (!Number.isFinite(k) || !Number.isFinite(kh)) fail('输入数值过大或过小，计算结果超出可计算范围');
        const th = Math.tanh(kh);
        const vp = Math.sqrt(G0 * th / k);
        const x = 2 * kh;
        const ratio = x < 1e-6 ? 1 - x * x / 6 + 7 * Math.pow(x, 4) / 360 : (x > 700 ? 0 : x / Math.sinh(x));
        const vg = 0.5 * vp * (1 + ratio);
        if (!Number.isFinite(vp) || !Number.isFinite(vg) || vp === 0) fail('输入数值过大或过小，计算结果超出可计算范围');
        return '相速度 vp = ' + fmt(vp, 'm/s') + '；群速度 vg = ' + fmt(vg, 'm/s') + '；相对水深 λ/h = ' + fmt(lambda / h);
      }
    });

  add('vibration-wave-energy-water', 'physics', '深水波能量与能流密度',
    '按顺序输入海水密度 ρ kg/m³（>0）、规则波波高 H m（波峰到波谷，>0）、周期 T s（>0），英文逗号分隔；取 g=9.80665 m/s²，深水近似：能量密度 E=ρgH²/8，群速度 cg=gT/(4π)，能流密度 P=E·cg',
    '1025,2,8', {
      '计算': s => {
        const [rho, H, T] = parse(s, ['密度 ρ', '波高 H', '周期 T']);
        positive(rho, '密度 ρ');
        positive(H, '波高 H');
        positive(T, '周期 T');
        const E = rho * G0 * H * H / 8;
        const cg = G0 * T / (4 * Math.PI);
        return '平均能量密度 E = ' + fmt(E, 'J/m²') + '；群速度 cg = ' + fmt(cg, 'm/s') + '；能流密度 P = ' + fmt(E * cg, 'W/m');
      }
    });

  add('vibration-mach-angle', 'physics', '马赫锥半顶角',
    '按顺序输入波源速度 vs m/s（>0）、介质波速 c m/s（>0），英文逗号分隔；要求 vs>c，马赫数 Ma=vs/c，马赫锥半顶角 α=arcsin(c/vs)',
    '680,340', {
      '计算': s => {
        const [vs, c] = parse(s, ['波源速度 vs', '波速 c']);
        positive(vs, '波源速度 vs');
        positive(c, '波速 c');
        if (!(vs > c)) fail('波源速度必须大于波速，才能形成马赫锥');
        const Ma = vs / c;
        const alpha = Math.asin(c / vs) * 180 / Math.PI;
        return '马赫数 Ma = ' + fmt(Ma) + '；马赫锥半顶角 α = ' + fmt(alpha, '°');
      }
    });

  add('vibration-doppler-rel', 'physics', '相对论多普勒频移',
    '按顺序输入波源固有频率 f₀ Hz（>0）、波源与观察者的径向速度 v m/s（负值表示相互靠近，正值表示相互远离，|v|<c），英文逗号分隔；f=f₀√[(1−β)/(1+β)]，β=v/c，红移量 z=f₀/f−1，c=299792458 m/s',
    '5e14,3e7', {
      '计算': s => {
        const [f0, v] = parse(s, ['固有频率 f₀', '径向速度 v']);
        positive(f0, '固有频率 f₀');
        const beta = v / C_LIGHT;
        if (!(Math.abs(beta) < 1)) fail('径向速度绝对值必须小于光速 c');
        const factor = Math.sqrt((1 - beta) / (1 + beta));
        const f = f0 * factor;
        const z = 1 / factor - 1;
        return '观察频率 f = ' + fmt(f, 'Hz') + '；红移量 z = ' + fmt(z) + (z < 0 ? '（蓝移）' : '');
      }
    });

  add('vibration-doppler-echo', 'physics', '运动反射面回波频率',
    '按顺序输入入射波频率 f Hz（>0）、波速 c m/s（>0）、反射面朝向波源的速度 v m/s（靠近为正、远离为负，|v|<c），英文逗号分隔；经典回波 f′=f(c+v)/(c−v)，频移 Δf=f′−f',
    '1000,343,10', {
      '计算': s => {
        const [f, c, v] = parse(s, ['入射频率 f', '波速 c', '反射面速度 v']);
        positive(f, '入射频率 f');
        positive(c, '波速 c');
        if (!(Math.abs(v) < c)) fail('反射面速度绝对值必须小于波速 c');
        const fe = f * (c + v) / (c - v);
        return '回波频率 f′ = ' + fmt(fe, 'Hz') + '；频移 Δf = ' + fmt(fe - f, 'Hz');
      }
    });

  /* ---------- 波的相位、偏振、衰减与相干 ---------- */

  add('vibration-malus', 'physics', '马吕斯定律',
    '按顺序输入入射线偏振光强度 I₀ W/m²（≥0）、偏振方向与偏振片透振方向夹角 θ °，英文逗号分隔；I=I₀·cos²θ',
    '100,60', {
      '计算': s => {
        const [I0, theta] = parse(s, ['入射光强 I₀', '夹角 θ']);
        nonNegative(I0, '入射光强 I₀');
        const c = Math.cos(rad(theta));
        return '透射光强 I = ' + fmt(I0 * c * c, 'W/m²');
      }
    });

  add('vibration-wave-phase', 'physics', '波的相位差与波程差',
    '按顺序输入波程差 Δx m（≥0）、波长 λ m（>0），英文逗号分隔；Δφ=2π·Δx/λ rad，角度差=360°·Δx/λ，折合到 0°~360°',
    '0.15,0.6', {
      '计算': s => {
        const [dx, lambda] = parse(s, ['波程差 Δx', '波长 λ']);
        nonNegative(dx, '波程差 Δx');
        positive(lambda, '波长 λ');
        const ratio = dx / lambda;
        if (!Number.isFinite(ratio)) fail('输入数值过大或过小，计算结果超出可计算范围');
        const phaseRad = 2 * Math.PI * ratio;
        const phaseDeg = 360 * ratio;
        let folded = ((phaseDeg % 360) + 360) % 360;
        if (Math.abs(folded - 360) < 1e-10) folded = 0;
        return '相位差 Δφ = ' + fmt(phaseRad, 'rad') + ' = ' + fmt(phaseDeg, '°') + '；折合到 0°~360° 为 ' +
          fmt(folded, '°') + '；波程差 = ' + fmt(ratio) + ' 个波长';
      }
    });

  add('vibration-attenuation', 'physics', '波幅衰减与分贝损失',
    '按顺序输入初始振幅 A₀（任意相同单位，>0）、衰减系数 α Np/m（≥0）、传播距离 x m（≥0），英文逗号分隔；A=A₀e^(−αx)，功率/声强占比=e^(−2αx)，衰减量=20αx/ln10 dB',
    '10,0.2,5', {
      '计算': s => {
        const [A0, alpha, x] = parse(s, ['初始振幅 A₀', '衰减系数 α', '传播距离 x']);
        positive(A0, '初始振幅 A₀');
        nonNegative(alpha, '衰减系数 α');
        nonNegative(x, '传播距离 x');
        const ax = alpha * x;
        if (!Number.isFinite(ax)) fail('输入数值过大，计算结果超出可计算范围');
        return '剩余振幅 = ' + fmt(A0 * Math.exp(-ax)) + '（占初始 ' + fmt(100 * Math.exp(-ax), '%') + '）；功率占比 = ' +
          fmt(100 * Math.exp(-2 * ax), '%') + '；衰减量 = ' + fmt(20 * ax / Math.LN10, 'dB');
      }
    });

  add('vibration-wavepacket', 'physics', '波包群速度（双波法）',
    '按顺序输入两个分波的频率 f₁、f₂ Hz（均≥0）与波数 k₁、k₂ rad/m（均≥0），按 f₁,f₂,k₁,k₂ 顺序英文逗号分隔；群速度 vg=(ω₂−ω₁)/(k₂−k₁)=2π(f₂−f₁)/(k₂−k₁)，要求 k₁≠k₂',
    '100,102,2,2.1', {
      '计算': s => {
        const [f1, f2, k1, k2] = parse(s, ['频率 f₁', '频率 f₂', '波数 k₁', '波数 k₂']);
        nonNegative(f1, '频率 f₁');
        nonNegative(f2, '频率 f₂');
        nonNegative(k1, '波数 k₁');
        nonNegative(k2, '波数 k₂');
        if (k1 === k2) fail('两个波的波数不能相等，否则群速度无定义');
        const dw = 2 * Math.PI * (f2 - f1);
        const dk = k2 - k1;
        const vg = dw / dk;
        return '群速度 vg = Δω/Δk = ' + fmt(vg, 'm/s') + '（Δω = ' + fmt(dw, 'rad/s') + '，Δk = ' + fmt(dk, 'rad/m') + '）';
      }
    });

  add('vibration-acoustic-plane', 'physics', '平面声波质点速度与声强',
    '按顺序输入声压幅值 p Pa（>0）、介质密度 ρ kg/m³（>0）、声速 c m/s（>0）、频率 f Hz（>0），英文逗号分隔；质点速度幅值 v=p/(ρc)，位移幅值 ξ=v/(2πf)，平均声强 I=p²/(2ρc)',
    '2,1.2,343,100', {
      '计算': s => {
        const [p, rho, c, f] = parse(s, ['声压幅值 p', '介质密度 ρ', '声速 c', '频率 f']);
        positive(p, '声压幅值 p');
        positive(rho, '介质密度 ρ');
        positive(c, '声速 c');
        positive(f, '频率 f');
        const z = rho * c;
        if (!Number.isFinite(z)) fail('介质密度与声速的乘积超出可计算范围');
        const w = 2 * Math.PI * f;
        const v = p / z;
        return '质点速度幅值 v = ' + fmt(v, 'm/s') + '；质点位移幅值 ξ = ' + fmt(v / w, 'm') + '；平均声强 I = ' +
          fmt(p * p / (2 * z), 'W/m²');
      }
    });

  add('vibration-coherence', 'physics', '波列相干时间与相干长度',
    '按顺序输入真空中心波长 λ₀ nm（>0）、谱宽 Δλ nm（0<Δλ<λ₀），英文逗号分隔；取 c=299792458 m/s，Δν=cΔλ/λ₀²，相干时间 τ=1/Δν，相干长度 Lc=cτ=λ₀²/Δλ',
    '633,0.001', {
      '计算': s => {
        const [lambda0Nm, dLambdaNm] = parse(s, ['中心波长 λ₀', '谱宽 Δλ']);
        positive(lambda0Nm, '中心波长 λ₀');
        positive(dLambdaNm, '谱宽 Δλ');
        if (!(dLambdaNm < lambda0Nm)) fail('谱宽 Δλ 必须小于中心波长 λ₀');
        const lambda = lambda0Nm * 1e-9;
        const dLambda = dLambdaNm * 1e-9;
        if (!(lambda > 0) || !(dLambda > 0)) fail('波长数值过小，超出可计算范围');
        const dnu = C_LIGHT * dLambda / (lambda * lambda);
        if (!Number.isFinite(dnu) || !(dnu > 0)) fail('输入数值超出可计算范围');
        const tau = 1 / dnu;
        return '频带宽度 Δν = ' + fmt(dnu, 'Hz') + '；相干时间 τ = ' + fmt(tau, 's') + '；相干长度 Lc = ' + fmt(C_LIGHT * tau, 'm');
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
      check(/^vibration-[a-z0-9-]+$/.test(id), id + ' 的 id 应以 vibration- 开头');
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
    expect('vibration-shm-state', '0.1,2,0.05,0', /^x = 0\.0809016994375 m；v = -0\.738632732196 m\/s；a = -12\.7754843012 m\/s²$/);
    expect('vibration-shm-initial', '0.03,-0.4,2', /^振幅 A = 0\.0437402770501 m；初相 φ = 46\.6961926928 °$/);
    expect('vibration-shm-energy', '200,0.05,0.03', /^总能量 E = 0\.25 J；势能 Ep = 0\.09 J；动能 Ek = 0\.16 J（动能占 64 %）$/);
    expect('vibration-shm-peaks', '0.02,0.5,200', /^最大速度 vmax = 0\.4 m\/s；最大加速度 amax = 8 m\/s²$/);
    expect('vibration-shm-rms', '0.01,50', /^位移有效值 = 0\.00707106781187 m；速度有效值 = 2\.22144146908 m\/s；加速度有效值 = 697\.886419964 m\/s²$/);
    expect('vibration-spring-mass', '0.5,200', /^角频率 ω = 20 rad\/s；周期 T = 0\.314159265359 s；频率 f = 3\.18309886184 Hz$/);
    expect('vibration-spring-effective', '0.5,0.3,200', /^有效质量 m有效 = 0\.6 kg；周期 T = 0\.344144232573 s；频率 f = 2\.90575841566 Hz$/);
    expect('vibration-spring-combine', '200,300', /^串联等效劲度 = 120 N\/m；并联等效劲度 = 500 N\/m$/);
    expect('vibration-two-mass', '1,3,400', /^折合质量 μ = 0\.75 kg；频率 f = 3\.67552596948 Hz；周期 T = 0\.272069904635 s$/);
    expect('vibration-pendulum', '1,9.80665,30', /^小角度周期 T₀ = 2\.00640929259 s；摆角 θ₀ 下周期 T = 2\.04133846586 s（修正系数 1\.0174087976）$/);
    expect('vibration-physical-pendulum', '0.2,2,0.25,9.80665', /^周期 T = 1\.26896465662 s；等效摆长 L等 = 0\.4 m$/);
    expect('vibration-torsion-pendulum', '0.05,2', /^周期 T = 0\.99345882658 s；频率 f = 1\.00658424209 Hz$/);
    expect('vibration-coupled-pendulum', '1,9.80665,0.5,20', /^同相角频率 ω同 = 3\.13155712067 rad\/s（0\.498402795329 Hz）；反相角频率 ω反 = 9\.47663706174 rad\/s（1\.50825363226 Hz）$/);
    expect('vibration-conical-pendulum', '0.5,30,9.80665', /^圆周半径 r = 0\.25 m；周期 T = 1\.32029156466 s；角速度 ω = 4\.75893770388 rad\/s；线速度 v = 1\.18973442597 m\/s$/);
    expect('vibration-pendulum-lowest', '1,0.5,60,9.80665', /^最低点速度 v = 3\.13155712067 m\/s；绳张力 F = 9\.80665 N$/);
    expect('vibration-damped', '1,100,2', /^ω₀ = 10 rad\/s；γ = 1 1\/s；欠阻尼：ωd = 9\.94987437107 rad\/s；f d = 1\.5835716893 Hz；振幅衰减时间常数 τ = 1 s$/);
    expect('vibration-log-decrement', '1,0.5,1', /^对数减缩 δ = 0\.69314718056；阻尼比 ζ = 0\.109652580999$/);
    expect('vibration-forced', '1,100,2,10,1.5', /^稳态振幅 A = 0\.456362162438 m；位移滞后相位 φ = 59\.3415642649 °$/);
    expect('vibration-absorbed-power', '1,100,2,10,1.5', /^平均吸振功率 P = 18\.4995648725 W$/);
    expect('vibration-quality', '1,100,2', /^品质因数 Q = 5；谐振频率 f₀ = 1\.59154943092 Hz；半功率带宽 Δf = 0\.318309886184 Hz$/);
    expect('vibration-isolation', '0.1,3', /^传递率 Tr = 0\.145365530138（-16\.7507712706 dB）$/);
    expect('vibration-floating', '100,1000,0.5', /^垂荡周期 T = 0\.897293513783 s；垂荡频率 f = 1\.11446253053 Hz$/);
    expect('vibration-utube', '0.5', /^振动周期 T = 1\.00320464629 s；频率 f = 0\.996805590658 Hz$/);
    expect('vibration-helmholtz', '0.001,0.0001,0.02,343', /^亥姆霍兹共振频率 f = 122\.067276196 Hz$/);
    expect('vibration-cantilever', '70e9,4e-8,0.8,0.5', /^一阶固有频率 f₁ = 132\.423449764 Hz；一阶固有角频率 ω₁ = 832\.041073882 rad\/s$/);
    expect('vibration-membrane', '0.1,100,0.02', /^基频 f₁ = 270\.637960888 Hz；基频角频率 ω₁ = 1700\.46845942 rad\/s$/);
    expect('vibration-wave-particle', '0.02,0.5,10,0.1,0.01,0', /^位移 y = 0\.0161803398875 m；质点速度 vy = 0\.738632732196 m\/s；质点加速度 ay = -63\.8774215059 m\/s²$/);
    expect('vibration-string-wave', '100,0.01,0.005,100', /^波速 v = 100 m\/s；平均能量密度 u = 0\.0493480220054 J\/m；平均功率 P = 4\.93480220054 W$/);
    expect('vibration-boundary', '0.01,0.04', /^振幅反射系数 r = -0\.333333333333；振幅透射系数 t = 0\.666666666667；能量反射率 R = 0\.111111111111；能量透射率 T = 0\.888888888889$/);
    expect('vibration-water-wave', '2,10', /^相速度 vp = 3\.64262261144 m\/s；群速度 vg = 2\.56778057609 m\/s；相对水深 λ\/h = 5$/);
    expect('vibration-wave-energy-water', '1025,2,8', /^平均能量密度 E = 5025\.908125 J\/m²；群速度 cg = 6\.24310729069 m\/s；能流密度 P = 31377\.2836575 W\/m$/);
    expect('vibration-mach-angle', '680,340', /^马赫数 Ma = 2；马赫锥半顶角 α = 30 °$/);
    expect('vibration-doppler-rel', '5e14,3e7', /^观察频率 f = 452235391697000 Hz；红移量 z = 0\.105618908162$/);
    expect('vibration-doppler-echo', '1000,343,10', /^回波频率 f′ = 1060\.06006006 Hz；频移 Δf = 60\.0600600601 Hz$/);
    expect('vibration-malus', '100,60', /^透射光强 I = 25 W\/m²$/);
    expect('vibration-wave-phase', '0.15,0.6', /^相位差 Δφ = 1\.57079632679 rad = 90 °；折合到 0°~360° 为 90 °；波程差 = 0\.25 个波长$/);
    expect('vibration-attenuation', '10,0.2,5', /^剩余振幅 = 3\.67879441171（占初始 36\.7879441171 %）；功率占比 = 13\.5335283237 %；衰减量 = 8\.68588963807 dB$/);
    expect('vibration-wavepacket', '100,102,2,2.1', /^群速度 vg = Δω\/Δk = 125\.663706144 m\/s（Δω = 12\.5663706144 rad\/s，Δk = 0\.1 rad\/m）$/);
    expect('vibration-acoustic-plane', '2,1.2,343,100', /^质点速度幅值 v = 0\.00485908649174 m\/s；质点位移幅值 ξ = 0\.00000773347634071 m；平均声强 I = 0\.00485908649174 W\/m²$/);
    expect('vibration-coherence', '633,0.001', /^频带宽度 Δν = 748192383\.619 Hz；相干时间 τ = 1\.33655463741e-9 s；相干长度 Lc = 0\.400689 m$/);

    /* 代表性边界与异常输入 */
    throws('vibration-shm-state', '', /不能为空/);
    throws('vibration-shm-state', '0.1,2,0.05', /需要 4 个数值/);
    throws('vibration-shm-state', '0.1,0,0.05,0', /频率 f必须大于 0/);
    throws('vibration-shm-state', '0.1,abc,0.05,0', /不是有效数字/);
    throws('vibration-shm-state', '0.1,2,-0.05,0', /时刻 t不能为负数/);
    throws('vibration-shm-initial', '0,0,2', /不能同时为 0/);
    throws('vibration-shm-energy', '200,0.05,0.06', /不能超过振幅/);
    throws('vibration-shm-energy', '0,0.05,0.03', /劲度系数 k必须大于 0/);
    throws('vibration-shm-peaks', '0.02,0,200', /质量 m必须大于 0/);
    throws('vibration-shm-rms', '0.01,-50', /频率 f必须大于 0/);
    throws('vibration-spring-mass', '0.5,0', /劲度系数 k必须大于 0/);
    throws('vibration-spring-effective', '0.5,-0.1,200', /弹簧质量 ms不能为负数/);
    throws('vibration-spring-combine', '200', /需要 2 个数值/);
    throws('vibration-two-mass', '1,3,0', /劲度系数 k必须大于 0/);
    throws('vibration-pendulum', '1,9.80665,180', /小于 180°/);
    throws('vibration-pendulum', '0,9.80665,30', /摆长 L必须大于 0/);
    throws('vibration-physical-pendulum', '0.2,2,0,9.80665', /质心距离 d必须大于 0/);
    throws('vibration-torsion-pendulum', '0.05,0', /扭转刚度 κ必须大于 0/);
    throws('vibration-coupled-pendulum', '1,9.80665,0,20', /质量 m必须大于 0/);
    throws('vibration-conical-pendulum', '0.5,90,9.80665', /必须小于 90°/);
    throws('vibration-conical-pendulum', '0.5,0,9.80665', /必须大于 0°/);
    throws('vibration-pendulum-lowest', '1,0.5,100,9.80665', /0 到 90/);
    throws('vibration-damped', '1,100,-1', /阻尼系数 b不能为负数/);
    check(/无阻尼/.test(run('vibration-damped', '1,100,0')), '阻尼为 0 时应提示无阻尼');
    check(/临界阻尼/.test(run('vibration-damped', '1,100,20')), 'γ=ω₀ 时应判为临界阻尼');
    check(/过阻尼/.test(run('vibration-damped', '1,100,30')), 'γ>ω₀ 时应判为过阻尼');
    throws('vibration-log-decrement', '1,1.2,1', /不能大于初始振幅/);
    throws('vibration-log-decrement', '1,0.5,1.5', /整数/);
    expect('vibration-log-decrement', '1,1,1', /^对数减缩 δ = 0；阻尼比 ζ = 0（振幅无衰减）$/);
    throws('vibration-forced', '1,100,0,10,1.5915494309189535', /无界/);
    expect('vibration-forced', '1,100,0,10,2', /^稳态振幅 A = 0\.17267080342 m；位移滞后相位 φ = 180 °$/);
    throws('vibration-absorbed-power', '1,100,0,10,1.5915494309189535', /无界/);
    expect('vibration-absorbed-power', '1,100,0,10,2', /^平均吸振功率 P = 0 W$/);
    throws('vibration-quality', '1,100,0', /阻尼系数 b必须大于 0/);
    throws('vibration-isolation', '0,1', /无界/);
    expect('vibration-isolation', '0.2,1', /^传递率 Tr = 2\.69258240357（8\.60338006571 dB）$/);
    throws('vibration-floating', '100,1000,0', /水线面面积 A必须大于 0/);
    throws('vibration-utube', '0', /液柱总长度 L必须大于 0/);
    throws('vibration-helmholtz', '0.001,0.0001,0,343', /短颈长度 L必须大于 0/);
    throws('vibration-cantilever', '70e9,0,0.8,0.5', /截面惯性矩 I必须大于 0/);
    throws('vibration-membrane', '0.1,100,0', /面密度 σ必须大于 0/);
    throws('vibration-wave-particle', '0.02,0.5,10,0.1,-0.01,0', /时刻 t不能为负数/);
    throws('vibration-string-wave', '100,0.01,0.005,0', /频率 f必须大于 0/);
    throws('vibration-boundary', '0,0.04', /左侧线密度 μ₁必须大于 0/);
    expect('vibration-boundary', '0.01,0.01', /^振幅反射系数 r = 0；振幅透射系数 t = 1；能量反射率 R = 0；能量透射率 T = 1$/);
    throws('vibration-water-wave', '0,10', /水深 h必须大于 0/);
    expect('vibration-water-wave', '100,10', /^相速度 vp = 3\.95066680786 m\/s；群速度 vg = 1\.97533340393 m\/s；相对水深 λ\/h = 0\.1$/);
    expect('vibration-water-wave', '0.01,1000', /^相速度 vp = 0\.313155711861 m\/s；群速度 vg = 0\.313155711449 m\/s；相对水深 λ\/h = 100000$/);
    throws('vibration-wave-energy-water', '1025,0,8', /波高 H必须大于 0/);
    throws('vibration-mach-angle', '340,340', /必须大于波速/);
    throws('vibration-mach-angle', '300,340', /必须大于波速/);
    throws('vibration-doppler-rel', '5e14,299792458', /绝对值必须小于光速/);
    expect('vibration-doppler-rel', '5e14,0', /^观察频率 f = 500000000000000 Hz；红移量 z = 0$/);
    throws('vibration-doppler-echo', '1000,343,-343', /绝对值必须小于波速/);
    expect('vibration-doppler-echo', '1000,343,0', /^回波频率 f′ = 1000 Hz；频移 Δf = 0 Hz$/);
    throws('vibration-malus', '100,abc', /不是有效数字/);
    expect('vibration-malus', '100,90', /^透射光强 I = 3\.74939945665e-31 W\/m²$/);
    throws('vibration-wave-phase', '-0.1,0.6', /波程差 Δx不能为负数/);
    expect('vibration-wave-phase', '0.6,0.6', /^相位差 Δφ = 6\.28318530718 rad = 360 °；折合到 0°~360° 为 0 °；波程差 = 1 个波长$/);
    throws('vibration-attenuation', '0,0.2,5', /初始振幅 A₀必须大于 0/);
    expect('vibration-attenuation', '10,0,5', /^剩余振幅 = 10（占初始 100 %）；功率占比 = 100 %；衰减量 = 0 dB$/);
    throws('vibration-wavepacket', '100,102,2,2', /波数不能相等/);
    expect('vibration-wavepacket', '100,100,2,2.1', /^群速度 vg = Δω\/Δk = 0 m\/s/);
    throws('vibration-acoustic-plane', '0,1.2,343,100', /声压幅值 p必须大于 0/);
    throws('vibration-coherence', '633,633', /必须小于中心波长/);
    throws('vibration-coherence', '633,0', /谱宽 Δλ必须大于 0/);
    throws('vibration-shm-state', 123, /请输入用英文逗号分隔/);

    if (failed) {
      console.error('vibration.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('vibration.js 自测通过：' + passed + ' 项断言，40 个工具。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
