/* acoustics.js — 声学计算（20 项）：声压级、声源叠加、声波、驻波、房间模态、吸声、混响与隔声
 * 经典脚本 IIFE；与 calc.js 的 calc(id, cat, name, desc, sample, fn) 接口一致。
 * 直接运行 node acoustics.js 时用内置自测校验全部 20 项，不依赖 calc.js。
 * 仅做数值计算，不生成或处理任何音频。
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const calc = (id, cat, name, desc, sample, fn) => {
    entries.push({ id, cat, name, desc, sample, fn });
    if (!nodeMain && typeof root.calc === 'function') root.calc(id, cat, name, desc, sample, fn);
  };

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

  function nonNegative(value, label) {
    finite(value, label);
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function unitInterval(value, label) {
    finite(value, label);
    if (!(value >= 0 && value <= 1)) fail(label + '必须在 [0, 1] 内');
    return value;
  }

  function integerAtLeast(value, label, min) {
    if (!Number.isSafeInteger(value) || value < min) fail(label + '必须是大于等于 ' + min + ' 的整数');
    return value;
  }

  function dbLevel(value, label) {
    finite(value, label);
    if (value < -200 || value > 300) fail(label + '必须在 −200～300 dB 内');
    return value;
  }

  function fmt(value, unit, label) {
    if (!Number.isFinite(value)) fail((label || '计算结果') + '超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    const rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded) + (unit ? ' ' + unit : '');
  }

  /* ---------- 声压级与声源叠加 ---------- */

  calc('ac-spl', 'physics', '声压级',
    'Lp = 20·log10(p/p0)；p 声压 Pa（>0），p0 参考声压 Pa（>0，空气中常取 20 μPa = 2e-5 Pa）',
    '0.2,20e-6',
    (p, p0) => {
      positive(p, '声压');
      positive(p0, '参考声压');
      return fmt(20 * Math.log10(p / p0), 'dB', '声压级');
    });

  calc('ac-pressure', 'physics', '声压换算',
    'p = p0·10^(Lp/20)；Lp 声压级 dB（−200～300），p0 参考声压 Pa（>0，空气中常取 20 μPa）',
    '80,20e-6',
    (lp, p0) => {
      dbLevel(lp, '声压级');
      positive(p0, '参考声压');
      return fmt(p0 * Math.pow(10, lp / 20), 'Pa', '声压');
    });

  calc('ac-incoherent', 'physics', '不相干声源叠加',
    'LΣ = 10·log10(10^(L1/10)+10^(L2/10))；L1、L2 各声源声压级 dB（−200～300），不相干声源按能量相加',
    '80,80',
    (l1, l2) => {
      dbLevel(l1, 'L1');
      dbLevel(l2, 'L2');
      const sum = Math.pow(10, l1 / 10) + Math.pow(10, l2 / 10);
      return fmt(10 * Math.log10(sum), 'dB', '总声压级');
    });

  calc('ac-coherent', 'physics', '相干声压合成',
    'p = √(p1²+p2²+2·p1·p2·cosΔφ)；p1、p2 声压幅值 Pa（≥0），Δφ 相位差 °（同频相干声波）',
    '1,1,120',
    (p1, p2, phi) => {
      nonNegative(p1, 'p1');
      nonNegative(p2, 'p2');
      finite(phi, '相位差');
      const rad = phi * Math.PI / 180;
      const sq = p1 * p1 + p2 * p2 + 2 * p1 * p2 * Math.cos(rad);
      return fmt(Math.sqrt(Math.max(0, sq)), 'Pa', '合成声压幅值');
    });

  calc('ac-sil', 'physics', '声强级',
    'LI = 10·log10(I/I0)；I 声强 W/m²（>0），I0 参考声强 W/m²（>0，常取 1e-12 W/m²）',
    '0.001,1e-12',
    (intensity, i0) => {
      positive(intensity, '声强');
      positive(i0, '参考声强');
      return fmt(10 * Math.log10(intensity / i0), 'dB', '声强级');
    });

  calc('ac-swl', 'physics', '声功率级',
    'LW = 10·log10(W/W0)；W 声功率 W（>0），W0 参考声功率 W（>0，常取 1e-12 W）',
    '0.01,1e-12',
    (power, w0) => {
      positive(power, '声功率');
      positive(w0, '参考声功率');
      return fmt(10 * Math.log10(power / w0), 'dB', '声功率级');
    });

  calc('ac-distance', 'physics', '点声源距离衰减',
    'L2 = L1 − 20·log10(r2/r1)；L1 距声源 r1 处声压级 dB（−200～300），r1、r2 距离 m（>0）；自由场点声源、忽略空气吸收',
    '90,1,4',
    (l1, r1, r2) => {
      dbLevel(l1, 'L1');
      positive(r1, 'r1');
      positive(r2, 'r2');
      return fmt(l1 - 20 * Math.log10(r2 / r1), 'dB', 'L2');
    });

  /* ---------- 声波与驻波 ---------- */

  calc('ac-gas-speed', 'physics', '理想气体声速',
    'c = √(γ·R·T/M)；γ 绝热指数（>1，空气约 1.4），R 摩尔气体常数 J/(mol·K)（>0，约 8.314），T 热力学温度 K（>0），M 摩尔质量 kg/mol（>0，空气约 0.02897）',
    '1.4,8.314462618,293.15,0.02897',
    (gamma, R, T, M) => {
      finite(gamma, '绝热指数');
      if (!(gamma > 1)) fail('绝热指数必须大于 1');
      positive(R, '气体常数');
      positive(T, '热力学温度');
      positive(M, '摩尔质量');
      return fmt(Math.sqrt(gamma * R * T / M), 'm/s', '声速');
    });

  calc('ac-wavelength', 'physics', '声波波长',
    'λ = c/f；c 声速 m/s（>0），f 频率 Hz（>0）',
    '343,440',
    (c, f) => {
      positive(c, '声速');
      positive(f, '频率');
      return fmt(c / f, 'm', '波长');
    });

  calc('ac-period', 'physics', '声波周期',
    'T = 1/f；f 声波频率 Hz（>0）',
    '440',
    (f) => {
      positive(f, '频率');
      return fmt(1 / f, 's', '周期');
    });

  calc('ac-wavenumber', 'physics', '声波角波数',
    'k = 2π·f/c = 2π/λ；f 频率 Hz（>0），c 声速 m/s（>0）',
    '440,343',
    (f, c) => {
      positive(f, '频率');
      positive(c, '声速');
      return fmt(2 * Math.PI * f / c, 'rad/m', '角波数');
    });

  calc('ac-beat', 'physics', '拍频',
    'f拍 = |f1 − f2|；f1、f2 两列声波频率 Hz（≥0）',
    '440,444',
    (f1, f2) => {
      nonNegative(f1, 'f1');
      nonNegative(f2, 'f2');
      return fmt(Math.abs(f1 - f2), 'Hz', '拍频');
    });

  calc('ac-doppler', 'physics', '多普勒频移（运动声源）',
    'f′ = f·c/(c − vs)；f 声源频率 Hz（>0），c 声速 m/s（>0），vs 声源速度 m/s（|vs|<c；正=靠近观察者，负=远离）；观察者与介质静止',
    '440,343,34.3',
    (f, c, vs) => {
      positive(f, '声源频率');
      positive(c, '声速');
      finite(vs, '声源速度');
      if (!(Math.abs(vs) < c)) fail('声源速度必须在 (−c, c) 内，即 |vs| < c');
      return fmt(f * c / (c - vs), 'Hz', '观测频率');
    });

  calc('ac-standing', 'physics', '驻波谐频',
    'fn = n·c/(2L)；c 波速 m/s（>0），L 弦长或管长 m（>0），n 谐波次数（正整数）；两端固定弦或两端开口管',
    '343,0.5,1',
    (c, length, n) => {
      positive(c, '波速');
      positive(length, '长度');
      integerAtLeast(n, '谐波次数', 1);
      return fmt(n * c / (2 * length), 'Hz', '谐频');
    });

  /* ---------- 房间模态 ---------- */

  calc('ac-room-mode', 'physics', '矩形房间模态频率',
    'f = (c/2)·√((nx/Lx)²+(ny/Ly)²+(nz/Lz)²)；c 声速 m/s（>0），Lx、Ly、Lz 房间长宽高 m（>0），nx、ny、nz 模态阶数（非负整数，不能全为 0）',
    '343,5,4,3,1,1,0',
    (c, lx, ly, lz, nx, ny, nz) => {
      positive(c, '声速');
      positive(lx, 'Lx');
      positive(ly, 'Ly');
      positive(lz, 'Lz');
      integerAtLeast(nx, 'nx', 0);
      integerAtLeast(ny, 'ny', 0);
      integerAtLeast(nz, 'nz', 0);
      if (nx === 0 && ny === 0 && nz === 0) fail('模态阶数 nx、ny、nz 不能全部为 0');
      const q = Math.pow(nx / lx, 2) + Math.pow(ny / ly, 2) + Math.pow(nz / lz, 2);
      return fmt((c / 2) * Math.sqrt(q), 'Hz', '模态频率');
    });

  calc('ac-mode-density', 'physics', '房间模态密度',
    'dN/df ≈ 4πV·f²/c³ + πS·f/(2c²) + L/(8c)；V 体积 m³（>0），S 总表面积 m²（>0），L 总棱长 m（>0），f 频率 Hz（>0），c 声速 m/s（>0）；Weyl 公式',
    '60,94,48,500,343',
    (volume, surface, edge, f, c) => {
      positive(volume, '体积');
      positive(surface, '总表面积');
      positive(edge, '总棱长');
      positive(f, '频率');
      positive(c, '声速');
      const value = 4 * Math.PI * volume * f * f / Math.pow(c, 3)
        + Math.PI * surface * f / (2 * c * c)
        + edge / (8 * c);
      return fmt(value, '1/Hz', '模态密度');
    });

  /* ---------- 吸声、混响与隔声 ---------- */

  calc('ac-absorption', 'physics', '吸声量',
    'A = α·S；α 吸声系数（0～1，无量纲），S 材料面积 m²（≥0）；A 为等效吸声面积 m²',
    '0.3,20',
    (alpha, area) => {
      unitInterval(alpha, '吸声系数');
      nonNegative(area, '材料面积');
      return fmt(alpha * area, 'm²', '吸声量');
    });

  calc('ac-rt-sabine', 'physics', '赛宾混响时间',
    'T60 = 0.161·V/A；V 房间体积 m³（>0），A 总吸声量 m²（>0）；赛宾公式（SI 制，常数 0.161 s/m）',
    '100,10',
    (volume, absorption) => {
      positive(volume, '房间体积');
      positive(absorption, '总吸声量');
      return fmt(0.161 * volume / absorption, 's', '混响时间');
    });

  calc('ac-rt-eyring', 'physics', '艾林混响时间',
    'T60 = 0.161·V/[−S·ln(1−α)]；V 房间体积 m³（>0），S 总表面积 m²（>0），α 平均吸声系数（0<α≤1；α=1 时取 0）',
    '100,50,0.2',
    (volume, surface, alpha) => {
      positive(volume, '房间体积');
      positive(surface, '总表面积');
      finite(alpha, '平均吸声系数');
      if (!(alpha > 0 && alpha <= 1)) fail('平均吸声系数必须在 (0, 1] 内');
      if (alpha === 1) return fmt(0, 's', '混响时间');
      return fmt(0.161 * volume / (-surface * Math.log(1 - alpha)), 's', '混响时间');
    });

  calc('ac-tl', 'physics', '隔声量',
    'TL = 10·log10(1/τ) = −10·log10τ；τ 透射系数（0<τ≤1，无量纲）；数值越大隔声越好',
    '0.001',
    (tau) => {
      finite(tau, '透射系数');
      if (!(tau > 0 && tau <= 1)) fail('透射系数必须在 (0, 1] 内');
      return fmt(-10 * Math.log10(tau), 'dB', '隔声量');
    });

  /* ---------- Node 自测：不依赖 calc.js，示例解析规则与 calc.js 一致 ---------- */

  function parseSample(sample, count) {
    const parts = String(sample).split(/[,，]/);
    if (parts.length !== count) fail('请按顺序输入 ' + count + ' 个数值，用逗号分隔');
    return parts.map((part, index) => {
      const token = part.trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
        fail('第 ' + (index + 1) + ' 项不是有效数字');
      }
      return +token;
    });
  }

  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, message) => {
      if (ok) passed++;
      else { failed++; console.error('失败：' + message); }
    };
    const entryOf = id => entries.find(e => e.id === id);
    const near = (id, input, expected, tolerance) => {
      const entry = entryOf(id);
      if (!entry) { check(false, id + ' 未注册'); return; }
      try {
        const args = parseSample(input, entry.fn.length);
        const output = entry.fn(...args);
        const got = Number(String(output).split(' ')[0]);
        const tol = (tolerance === undefined ? 1e-11 : tolerance) * Math.max(1, Math.abs(expected));
        check(Number.isFinite(got) && Math.abs(got - expected) <= tol,
          id + '(' + input + ') 期望 ' + expected + '，得到 ' + output);
      } catch (err) {
        check(false, id + '(' + input + ') 意外异常：' + err.message);
      }
    };
    const throws = (id, args, pattern) => {
      const entry = entryOf(id);
      if (!entry) { check(false, id + ' 未注册'); return; }
      try {
        entry.fn(...args);
        check(false, id + '(' + args.join(',') + ') 应拒绝该输入');
      } catch (err) {
        check(pattern.test(err.message), id + '(' + args.join(',') + ') 错误信息不符：' + err.message);
      }
    };

    check(entries.length === 20, '工具数应为 20，实际 ' + entries.length);

    const ids = new Set(), names = new Set();
    entries.forEach(e => {
      check(/^ac-[a-z0-9-]+$/.test(e.id), e.id + ' 的 id 应以 ac- 开头');
      check(e.cat === 'physics', e.id + ' 的 cat 应为 physics');
      check(typeof e.name === 'string' && e.name.trim() !== '', e.id + ' 缺少名称');
      check(!ids.has(e.id), 'id 重复：' + e.id);
      check(!names.has(e.name), '名称重复：' + e.name);
      ids.add(e.id); names.add(e.name);
      check(typeof e.desc === 'string' && /[A-Za-z\u4e00-\u9fff]/.test(e.desc), e.id + ' 缺少参数说明');
      check(typeof e.fn === 'function' && e.fn.length >= 1, e.id + ' 计算函数异常');
      let args;
      try {
        args = parseSample(e.sample, e.fn.length);
        check(args.every(Number.isFinite), e.id + ' 示例含非有限数');
      } catch (err) {
        check(false, e.id + ' 示例解析失败：' + err.message);
        return;
      }
      try {
        const result = e.fn(...args);
        check(typeof result === 'string' && result.trim() !== '' && !/NaN|Infinity|undefined/.test(result),
          e.id + ' 示例输出异常：' + result);
        check(result === e.fn(...args), e.id + ' 相同输入输出不一致');
      } catch (err) {
        check(false, e.id + ' 示例异常：' + err.message);
      }
    });

    /* 示例数值核对（按公式独立计算） */
    near('ac-spl', '0.2,20e-6', 80);
    near('ac-pressure', '80,20e-6', 0.2);
    near('ac-incoherent', '80,80', 83.0102999566);
    near('ac-coherent', '1,1,120', 1);
    near('ac-sil', '0.001,1e-12', 90);
    near('ac-swl', '0.01,1e-12', 100);
    near('ac-distance', '90,1,4', 77.9588001734);
    near('ac-gas-speed', '1.4,8.314462618,293.15,0.02897', 343.20358209);
    near('ac-wavelength', '343,440', 0.779545454545);
    near('ac-period', '440', 0.00227272727273);
    near('ac-wavenumber', '440,343', 8.06006278472);
    near('ac-beat', '440,444', 4);
    near('ac-doppler', '440,343,34.3', 488.888888889);
    near('ac-standing', '343,0.5,1', 343);
    near('ac-room-mode', '343,5,4,3,1,1,0', 54.906790336);
    near('ac-mode-density', '60,94,48,500,343', 5.31611116696);
    near('ac-absorption', '0.3,20', 6);
    near('ac-rt-sabine', '100,10', 1.61);
    near('ac-rt-eyring', '100,50,0.2', 1.44301727791);
    near('ac-tl', '0.001', 30);

    /* 边界与对称性 */
    near('ac-spl', '1,1', 0);
    near('ac-pressure', '0,20e-6', 20e-6);
    near('ac-pressure', '-200,2e-5', 2e-15);
    near('ac-incoherent', '80,70', 80.4139268516);
    near('ac-incoherent', '-200,300', 300);
    near('ac-coherent', '1,1,0', 2);
    near('ac-coherent', '1,1,180', 0);
    near('ac-coherent', '1,2,90', Math.sqrt(5));
    near('ac-distance', '90,2,1', 96.0205999133);
    near('ac-doppler', '440,343,-34.3', 400);
    near('ac-beat', '444,440', 4);
    near('ac-standing', '343,0.5,3', 1029);
    near('ac-room-mode', '343,5,4,3,0,0,1', 343 / 6);
    near('ac-room-mode', '343,5,4,3,2,0,0', 343 / 5);
    near('ac-absorption', '0,20', 0);
    near('ac-absorption', '1,20', 20);
    near('ac-rt-eyring', '100,50,1', 0);

    /* 非法输入校验 */
    throws('ac-spl', [0, 20e-6], /声压必须大于 0/);
    throws('ac-spl', [-0.2, 20e-6], /声压必须大于 0/);
    throws('ac-spl', [0.2, 0], /参考声压必须大于 0/);
    throws('ac-pressure', [300.1, 20e-6], /声压级必须在/);
    throws('ac-pressure', [-200.1, 20e-6], /声压级必须在/);
    throws('ac-pressure', [80, -1], /参考声压必须大于 0/);
    throws('ac-incoherent', [-200.1, 80], /L1必须在/);
    throws('ac-incoherent', [80, 300.1], /L2必须在/);
    throws('ac-coherent', [-1, 1, 0], /p1不能为负数/);
    throws('ac-coherent', [1, -1, 0], /p2不能为负数/);
    throws('ac-coherent', [1, 1, Infinity], /相位差必须是有限数字/);
    throws('ac-sil', [0, 1e-12], /声强必须大于 0/);
    throws('ac-sil', [0.001, 0], /参考声强必须大于 0/);
    throws('ac-swl', [-1, 1e-12], /声功率必须大于 0/);
    throws('ac-swl', [0.01, 0], /参考声功率必须大于 0/);
    throws('ac-distance', [300.1, 1, 4], /L1必须在/);
    throws('ac-distance', [90, 0, 4], /r1必须大于 0/);
    throws('ac-distance', [90, 1, -4], /r2必须大于 0/);
    throws('ac-gas-speed', [1, 8.314, 293.15, 0.02897], /绝热指数必须大于 1/);
    throws('ac-gas-speed', [1.4, 0, 293.15, 0.02897], /气体常数必须大于 0/);
    throws('ac-gas-speed', [1.4, 8.314, 0, 0.02897], /热力学温度必须大于 0/);
    throws('ac-gas-speed', [1.4, 8.314, 293.15, 0], /摩尔质量必须大于 0/);
    throws('ac-wavelength', [343, 0], /频率必须大于 0/);
    throws('ac-wavelength', [0, 440], /声速必须大于 0/);
    throws('ac-period', [0], /频率必须大于 0/);
    throws('ac-period', [-440], /频率必须大于 0/);
    throws('ac-wavenumber', [440, 0], /声速必须大于 0/);
    throws('ac-wavenumber', [-440, 343], /频率必须大于 0/);
    throws('ac-beat', [-1, 440], /f1不能为负数/);
    throws('ac-beat', [440, -1], /f2不能为负数/);
    throws('ac-doppler', [440, 343, 343], /声源速度必须在/);
    throws('ac-doppler', [440, 343, -343], /声源速度必须在/);
    throws('ac-doppler', [0, 343, 0], /声源频率必须大于 0/);
    throws('ac-standing', [343, 0.5, 0], /谐波次数必须是大于等于 1 的整数/);
    throws('ac-standing', [343, 0.5, 1.5], /谐波次数必须是大于等于 1 的整数/);
    throws('ac-standing', [343, 0, 1], /长度必须大于 0/);
    throws('ac-room-mode', [343, 0, 4, 3, 1, 0, 0], /Lx必须大于 0/);
    throws('ac-room-mode', [343, 5, 4, 3, 0, 0, 0], /不能全部为 0/);
    throws('ac-room-mode', [343, 5, 4, 3, -1, 0, 0], /nx必须是大于等于 0 的整数/);
    throws('ac-room-mode', [343, 5, 4, 3, 1, 0.5, 0], /ny必须是大于等于 0 的整数/);
    throws('ac-mode-density', [60, 94, 48, 500, 0], /声速必须大于 0/);
    throws('ac-mode-density', [0, 94, 48, 500, 343], /体积必须大于 0/);
    throws('ac-mode-density', [60, 0, 48, 500, 343], /总表面积必须大于 0/);
    throws('ac-mode-density', [60, 94, 0, 500, 343], /总棱长必须大于 0/);
    throws('ac-absorption', [1.2, 20], /吸声系数必须在 \[0, 1\] 内/);
    throws('ac-absorption', [-0.1, 20], /吸声系数必须在 \[0, 1\] 内/);
    throws('ac-absorption', [0.3, -1], /材料面积不能为负数/);
    throws('ac-rt-sabine', [100, 0], /总吸声量必须大于 0/);
    throws('ac-rt-sabine', [-100, 10], /房间体积必须大于 0/);
    throws('ac-rt-eyring', [100, 50, 0], /平均吸声系数必须在 \(0, 1\] 内/);
    throws('ac-rt-eyring', [100, 50, 1.01], /平均吸声系数必须在 \(0, 1\] 内/);
    throws('ac-rt-eyring', [100, 0, 0.2], /总表面积必须大于 0/);
    throws('ac-tl', [0], /透射系数必须在 \(0, 1\] 内/);
    throws('ac-tl', [1.0001], /透射系数必须在 \(0, 1\] 内/);
    throws('ac-tl', [-0.1], /透射系数必须在 \(0, 1\] 内/);

    if (failed) {
      console.error('acoustics.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('acoustics.js 自测通过：' + passed + ' 项断言（20 个 ac-* 工具）。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
