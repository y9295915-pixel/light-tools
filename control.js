/* control.js — 自动控制理论教学计算（20 项，cat=eng，id=ctrl-*）
 * 依赖 calc.js 的全局 calc(id, 分类, 名称, 参数说明, 示例, fn)，输入为逗号分隔的有限数字。
 * 覆盖一二阶时域响应、阻尼与极点、稳态误差、闭环反馈、频率响应与稳定裕度、
 * Routh/Jury 稳定判据、ZOH/欧拉/Tustin 离散化及增量式 PID。
 * 单位约定：时间 s，时间常数 s，角频率 rad/s，极点与频率 1/s，幅值裕度 dB，超调/误差带 %。
 * 直接运行 node control.js 执行内置自测，不依赖 calc.js。
 */
(function (root) {
  'use strict';

  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const CAT = 'eng';
  const calc = (id, cat, name, desc, sample, fn) => {
    if (isMain) {
      entries.push({ id, cat, name, desc, sample, fn });
    } else {
      if (typeof root.calc !== 'function') throw Error('缺少全局 calc 注册函数');
      root.calc(id, cat, name, desc, sample, fn);
    }
  };

  const PI = Math.PI;

  function fin(v, label) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error(label + ' 必须是有限数字');
    return v;
  }

  function range(v, label, min, max) {
    fin(v, label);
    if (v < min || v > max) throw Error(label + ' 须在 ' + min + '~' + max + ' 之间');
    return v;
  }

  function integer(v, label, min, max) {
    fin(v, label);
    if (!Number.isSafeInteger(v)) throw Error(label + ' 必须是整数');
    if (v < min || v > max) throw Error(label + ' 须在 ' + min + '~' + max + ' 之间');
    return v;
  }

  // 有效数字格式，默认 6 位；同时兜底非有限结果
  function g(v, digits) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error('计算结果超出可计算范围');
    if (Object.is(v, -0)) v = 0;
    const d = digits === undefined ? 6 : digits;
    const r = Number(v.toPrecision(d));
    return String(Object.is(r, -0) ? 0 : r);
  }

  /* ---------- 1. 一阶系统单位阶跃响应：y(t)=K(1−e^(−t/τ)) ---------- */
  calc('ctrl-first-order-step', CAT, '一阶阶跃响应',
    'K 稳态增益,τ 时间常数 s,t 时间 s；单位阶跃响应 y(t)=K(1−e^(−t/τ))',
    '2,0.5,1', (K, tau, t) => {
      range(K, '增益 K', 0.001, 1e6);
      range(tau, '时间常数 τ', 1e-6, 1e6);
      range(t, '时间 t', 0, 1e8);
      const pct = (1 - Math.exp(-t / tau)) * 100;
      return 'y(' + g(t) + ' s) = ' + g(K * pct / 100) + '，为稳态值 ' + g(K) +
        ' 的 ' + g(pct) + '%（t/τ = ' + g(t / tau) + '）';
    });

  /* ---------- 2. 一阶系统动态指标：tr=τ·ln9，ts=−τ·ln(δ/100) ---------- */
  calc('ctrl-first-order-specs', CAT, '一阶动态指标',
    'τ 时间常数 s,δ 误差带 % (0.1~50)；求 10%–90% 上升时间与进入误差带的调节时间',
    '0.5,2', (tau, delta) => {
      range(tau, '时间常数 τ', 1e-6, 1e6);
      range(delta, '误差带 δ', 0.1, 50);
      const tr = tau * Math.log(9);
      const ts = -tau * Math.log(delta / 100);
      return '上升时间 tr(10%–90%) = ' + g(tr) + ' s；调节时间 ts(±' + g(delta) +
        '%) = ' + g(ts) + ' s（τ = ' + g(tau) + ' s）';
    });

  /* ---------- 3. 欠阻尼二阶单位阶跃响应 ---------- */
  calc('ctrl-second-order-step', CAT, '欠阻尼二阶阶跃响应',
    'K 稳态增益,ζ 阻尼比 (0<ζ<1),ωn 自然频率 rad/s,t 时间 s；单位阶跃响应',
    '1,0.5,2,1', (K, zeta, wn, t) => {
      range(K, '稳态增益 K', 0.001, 1e6);
      fin(zeta, '阻尼比 ζ');
      if (!(zeta > 0 && zeta < 1)) throw Error('阻尼比 ζ 须在 (0,1) 内（欠阻尼）');
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      range(t, '时间 t', 0, 1e8);
      const s = Math.sqrt(1 - zeta * zeta);
      const wd = wn * s;
      const phi = Math.acos(zeta);
      const y = t === 0 ? 0 : K * (1 - Math.exp(-zeta * wn * t) / s * Math.sin(wd * t + phi));
      return 'y(' + g(t) + ' s) = ' + g(y) + '（ωd = ' + g(wd) + ' rad/s，φ = ' + g(phi) +
        ' rad，稳态值 K = ' + g(K) + '）';
    });

  /* ---------- 4. 二阶欠阻尼动态指标 ---------- */
  calc('ctrl-second-order-specs', CAT, '二阶欠阻尼动态指标',
    'ζ 阻尼比 (0<ζ<1),ωn 自然频率 rad/s；求超调量、上升时间、峰值时间与调节时间',
    '0.5,2', (zeta, wn) => {
      fin(zeta, '阻尼比 ζ');
      if (!(zeta > 0 && zeta < 1)) throw Error('阻尼比 ζ 须在 (0,1) 内（欠阻尼）');
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      const s = Math.sqrt(1 - zeta * zeta);
      const wd = wn * s;
      const phi = Math.acos(zeta);
      const Mp = Math.exp(-PI * zeta / s) * 100;
      const tr = (PI - phi) / wd;
      const tp = PI / wd;
      const ts2 = 4 / (zeta * wn);
      const ts5 = 3 / (zeta * wn);
      return '超调量 Mp = ' + g(Mp) + '%；上升时间 tr = ' + g(tr) + ' s；峰值时间 tp = ' + g(tp) +
        ' s；调节时间约 ts(±2%) = ' + g(ts2) + ' s、ts(±5%) = ' + g(ts5) +
        ' s（ωd = ' + g(wd) + ' rad/s）';
    });

  /* ---------- 5. 由超调量反推阻尼比 ---------- */
  calc('ctrl-damping-from-os', CAT, '超调量反推阻尼比',
    'Mp 超调量 % (0<Mp<100)；ζ=−ln(Mp/100)/√(π²+ln²(Mp/100))',
    '16.3', Mp => {
      fin(Mp, '超调量 Mp');
      if (!(Mp > 0 && Mp < 100)) throw Error('超调量 Mp 须在 (0,100)% 内');
      const L = Math.log(Mp / 100);
      const zeta = -L / Math.sqrt(PI * PI + L * L);
      return '阻尼比 ζ ≈ ' + g(zeta) + '（由超调量 Mp = ' + g(Mp) + '% 反推，适用 0<Mp<100%）';
    });

  /* ---------- 6. 二阶系统极点与阻尼状态 ---------- */
  calc('ctrl-second-order-poles', CAT, '二阶极点与阻尼状态',
    'ζ 阻尼比 (0~10),ωn 自然频率 rad/s；特征方程 s²+2ζωn·s+ωn²=0，极点单位 1/s',
    '0.5,2', (zeta, wn) => {
      range(zeta, '阻尼比 ζ', 0, 10);
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      const sigma = -zeta * wn;
      if (zeta === 0) {
        return 's = ±j' + g(wn) + ' 1/s（ζ = 0，无阻尼，等幅振荡；ωd = ' + g(wn) + ' rad/s）';
      }
      if (Math.abs(zeta - 1) < 1e-12) {
        return 's = ' + g(sigma) + ' 1/s（二重实极点，ζ = 1，临界阻尼；σ = ' + g(sigma) + ' 1/s）';
      }
      if (zeta < 1) {
        const wd = wn * Math.sqrt(1 - zeta * zeta);
        return 's = ' + g(sigma) + ' ± j' + g(wd) + ' 1/s（ζ = ' + g(zeta) +
          '，欠阻尼；σ = ' + g(sigma) + ' 1/s，ωd = ' + g(wd) + ' rad/s）';
      }
      const q = wn * Math.sqrt(zeta * zeta - 1);
      return 's1 = ' + g(sigma + q) + ' 1/s，s2 = ' + g(sigma - q) + ' 1/s（ζ = ' + g(zeta) +
        '，过阻尼；σ = ' + g(sigma) + ' 1/s）';
    });

  /* ---------- 7. 主导极点近似（两负实极点） ---------- */
  calc('ctrl-dominant-pole', CAT, '主导极点近似',
    'p1 主导极点 1/s,p2 另一实极点 1/s；要求 p2 ≤ p1 < 0，估算时间常数与调节时间',
    '-2,-10', (p1, p2) => {
      range(p1, '主导极点 p1', -1e6, -1e-6);
      range(p2, '另一极点 p2', -1e6, -1e-6);
      if (p2 > p1) throw Error('p2 应是更远离虚轴的极点（要求 p2 ≤ p1 < 0）');
      const tau = -1 / p1;
      const ratio = p2 / p1;
      const note = ratio >= 5 ? '主导极点近似可用' : '两极点较接近，近似误差较大';
      return '主导极点 s = ' + g(p1) + ' 1/s，时间常数 τ = ' + g(tau) + ' s；ts(±2%) ≈ ' +
        g(4 * tau) + ' s，ts(±5%) ≈ ' + g(3 * tau) + ' s；极点比 |p2/p1| = ' + g(ratio) +
        '，' + note;
    });

  /* ---------- 8. 单位反馈系统稳态误差（单位幅值输入） ---------- */
  calc('ctrl-steady-error', CAT, '稳态误差',
    '型别 v (0/1/2，无量纲),开环增益 K (无量纲),输入类型 (0 阶跃,1 斜坡,2 抛物线，无量纲)；单位反馈、单位幅值输入',
    '1,10,1', (v, K, type) => {
      integer(v, '系统型别 v', 0, 2);
      range(K, '开环增益 K', 0.001, 1e9);
      integer(type, '输入类型', 0, 2);
      const names = ['单位阶跃', '单位斜坡', '单位抛物线'];
      const cs = ['Kp', 'Kv', 'Ka'];
      const head = v + ' 型系统，' + names[type] + '输入；';
      if (v === type) {
        const c = cs[type];
        const ess = type === 0 ? 1 / (1 + K) : 1 / K;
        const formula = type === 0 ? 'ess = 1/(1+Kp)' : 'ess = 1/' + c;
        return 'ess = ' + g(ess) + '（' + head + c + ' = ' + g(K) + '，' + formula + '）';
      }
      if (v > type) {
        return 'ess = 0（' + head + cs[type] + ' = ∞）';
      }
      return 'ess = ∞（' + head + cs[type] + ' = 0，无法跟踪）';
    });

  /* ---------- 9. 一阶对象比例负反馈闭环 ---------- */
  calc('ctrl-feedback-first-order', CAT, '一阶比例反馈闭环',
    'K 被控对象增益,τ 对象时间常数 s,Kc 比例控制器增益；单位负反馈 G(s)=K/(τs+1)',
    '2,0.5,3', (K, tau, Kc) => {
      range(K, '对象增益 K', 0.001, 1e6);
      range(tau, '对象时间常数 τ', 1e-6, 1e6);
      range(Kc, '控制器增益 Kc', 0.001, 1e6);
      const L = K * Kc;
      return '闭环增益 ' + g(L / (1 + L)) + '，闭环极点 ' + g(-(1 + L) / tau) +
        ' 1/s，闭环时间常数 ' + g(tau / (1 + L)) + ' s（环路增益 K·Kc = ' + g(L) + '，单位负反馈）';
    });

  /* ---------- 10. 一阶频率响应 G(jω)=K/(1+jωτ) ---------- */
  calc('ctrl-first-order-freq', CAT, '一阶频率响应',
    'K 增益,τ 时间常数 s,ω 角频率 rad/s；G(jω)=K/(1+jωτ)',
    '2,0.5,2', (K, tau, w) => {
      range(K, '增益 K', 0.001, 1e6);
      range(tau, '时间常数 τ', 1e-6, 1e6);
      range(w, '角频率 ω', 0, 1e8);
      const x = w * tau;
      const mag = K / Math.hypot(1, x);
      const db = 20 * Math.log10(mag);
      const phase = -Math.atan(x) * 180 / PI;
      return '|G| = ' + g(mag) + '，20lg|G| = ' + g(db) + ' dB，∠G = ' + g(phase) +
        '°（转折频率 1/τ = ' + g(1 / tau) + ' rad/s）';
    });

  /* ---------- 11. 标准二阶频率响应 ---------- */
  calc('ctrl-second-order-freq', CAT, '标准二阶频率响应',
    'ζ 阻尼比 (0<ζ≤10),ωn 自然频率 rad/s,ω 角频率 rad/s；G(jω)=ωn²/(ωn²−ω²+j2ζωnω)',
    '0.5,2,1', (zeta, wn, w) => {
      fin(zeta, '阻尼比 ζ');
      if (!(zeta > 0 && zeta <= 10)) throw Error('阻尼比 ζ 须在 (0,10] 内');
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      range(w, '角频率 ω', 0, 1e8);
      const r = w / wn;
      const re = 1 - r * r;
      const im = 2 * zeta * r;
      const mag = 1 / Math.hypot(re, im);
      const db = 20 * Math.log10(mag);
      let phase = Math.atan2(-im, re) * 180 / PI;
      if (Object.is(phase, -0)) phase = 0;
      return '|G| = ' + g(mag) + '，20lg|G| = ' + g(db) + ' dB，∠G = ' + g(phase) +
        '°（r = ω/ωn = ' + g(r) + '）';
    });

  /* ---------- 12. 二阶系统谐振峰值与谐振频率 ---------- */
  calc('ctrl-resonance-peak', CAT, '二阶谐振峰值',
    'ζ 阻尼比 (0<ζ≤2),ωn 自然频率 rad/s；ζ<1/√2 时 Mr=1/(2ζ√(1−ζ²))，ωr=ωn√(1−2ζ²)',
    '0.3,10', (zeta, wn) => {
      fin(zeta, '阻尼比 ζ');
      if (!(zeta > 0 && zeta <= 2)) throw Error('阻尼比 ζ 须在 (0,2] 内');
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      if (zeta >= Math.SQRT1_2) {
        return '无谐振峰（Mr = 1，ωr = 0 rad/s；ζ ≥ 0.7071 时幅频特性单调下降）';
      }
      const mr = 1 / (2 * zeta * Math.sqrt(1 - zeta * zeta));
      const wr = wn * Math.sqrt(1 - 2 * zeta * zeta);
      return 'Mr = ' + g(mr) + '（' + g(20 * Math.log10(mr)) + ' dB），ωr = ' + g(wr) +
        ' rad/s（ζ < 0.7071，存在谐振峰）';
    });

  /* ---------- 13. 标准二阶闭环带宽 ---------- */
  calc('ctrl-bandwidth', CAT, '二阶闭环带宽',
    'ζ 阻尼比 (0<ζ≤2),ωn 自然频率 rad/s；单位负反馈，|T(jωb)|=1/√2',
    '0.5,2', (zeta, wn) => {
      fin(zeta, '阻尼比 ζ');
      if (!(zeta > 0 && zeta <= 2)) throw Error('阻尼比 ζ 须在 (0,2] 内');
      range(wn, '自然频率 ωn', 1e-4, 1e6);
      const z2 = zeta * zeta;
      const wb = wn * Math.sqrt(1 - 2 * z2 + Math.sqrt(4 * z2 * z2 - 4 * z2 + 2));
      return '闭环带宽 ωb = ' + g(wb) + ' rad/s（fb = ' + g(wb / (2 * PI)) +
        ' Hz；ωb/ωn = ' + g(wb / wn) + '）';
    });

  /* ---------- 14. 相位裕度与幅值裕度（最小相位开环判据） ---------- */
  calc('ctrl-stability-margins', CAT, '相位裕度与幅值裕度',
    'φc 剪切频率处相位 ° (-360~0),Lg 相位穿越频率处幅值 dB (-200~200)；PM=180°+φc，GM=-Lg，按最小相位开环判据',
    '-135,-12', (phic, Lg) => {
      range(phic, '剪切频率处相位 φc', -360, 0);
      range(Lg, '相位穿越频率处幅值 Lg', -200, 200);
      const pm = 180 + phic;
      const gm = -Lg;
      const eps = 1e-9;
      let verdict;
      if (pm > eps && gm > eps) {
        const quality = pm >= 60 && gm >= 10 ? '裕度充足' : (pm >= 30 && gm >= 6 ? '裕度尚可' : '裕度偏小');
        verdict = '闭环稳定，' + quality;
      } else if (pm >= -eps && gm >= -eps) {
        verdict = '临界稳定（PM 或 GM 为 0）';
      } else {
        verdict = '闭环不稳定（需 PM>0 且 GM>0）';
      }
      return 'PM = ' + g(pm) + '°（180° + (' + g(phic) + '°)），GM = ' + g(gm) +
        ' dB（-(' + g(Lg) + ' dB)）；' + verdict;
    });

  /* ---------- 15. 三阶系统 Routh 稳定判据 ---------- */
  calc('ctrl-routh-cubic', CAT, '三阶 Routh 稳定判据',
    '首一特征方程 s³+a2·s²+a1·s+a0=0 的系数 a2,a1,a0（按 s 归一化，无量纲）',
    '3,2,1', (a2, a1, a0) => {
      range(a2, '系数 a2', -1e6, 1e6);
      range(a1, '系数 a1', -1e6, 1e6);
      range(a0, '系数 a0', -1e6, 1e6);
      if (!(a2 > 0 && a1 > 0 && a0 > 0)) {
        return '不满足渐近稳定条件：需 a2、a1、a0 均大于 0 且 a2·a1 > a0';
      }
      const diff = a2 * a1 - a0;
      const eps = 1e-10 * Math.max(1, Math.abs(a2 * a1), Math.abs(a0));
      if (Math.abs(diff) <= eps) {
        return '临界稳定：a2·a1 = a0 = ' + g(a0) + '，Routh 首列出现 0（存在纯虚根）';
      }
      if (diff > 0) {
        const r3 = diff / a2;
        return '渐近稳定：Routh 首列 [1, ' + g(a2) + ', ' + g(r3) + ', ' + g(a0) +
          '] 全为正（a2·a1 = ' + g(a2 * a1) + ' > a0 = ' + g(a0) + '）';
      }
      const r3u = diff / a2;
      return '不稳定：Routh 首列 [1, ' + g(a2) + ', ' + g(r3u) + ', ' + g(a0) +
        '] 出现负值（a2·a1 = ' + g(a2 * a1) + ' < a0 = ' + g(a0) + '）';
    });

  /* ---------- 16. 一阶系统零阶保持器（ZOH）离散化 ---------- */
  calc('ctrl-zoh-first-order', CAT, '一阶系统 ZOH 离散化',
    'K 增益,τ 时间常数 s,T 采样周期 s；G(s)=K/(τs+1)，a=e^(−T/τ)，b=K(1−a)',
    '2,0.5,0.1', (K, tau, T) => {
      range(K, '增益 K', 0.001, 1e6);
      range(tau, '时间常数 τ', 1e-4, 1e4);
      range(T, '采样周期 T', 1e-5, 1e3);
      const a = Math.exp(-T / tau);
      const b = K * (1 - a);
      return 'a = ' + g(a) + '，b = ' + g(b) + '；差分方程 y[k+1] = ' + g(a) + '·y[k] + ' +
        g(b) + '·u[k]（G(z) = b·z⁻¹/(1 − a·z⁻¹)）';
    });

  /* ---------- 17. 连续实极点离散映射：前向/后向欧拉与 Tustin ---------- */
  calc('ctrl-pole-map', CAT, '连续极点离散映射',
    '方法 (1 前向欧拉,2 后向欧拉,3 双线性/Tustin),s 连续实极点 1/s,T 采样周期 s',
    '3,-2,0.1', (method, s, T) => {
      integer(method, '映射方法', 1, 3);
      range(s, '连续极点 s', -1e4, 1e4);
      range(T, '采样周期 T', 1e-6, 100);
      const st = s * T;
      let z, name;
      if (method === 1) {
        name = '前向欧拉';
        z = 1 + st;
      } else if (method === 2) {
        name = '后向欧拉';
        if (Math.abs(1 - st) < 1e-12) throw Error('后向欧拉在 s·T = 1 时奇异（z 趋于无穷）');
        z = 1 / (1 - st);
      } else {
        name = '双线性（Tustin）';
        if (Math.abs(2 - st) < 1e-12) throw Error('双线性（Tustin）在 s·T = 2 时奇异（z 趋于无穷）');
        z = (2 + st) / (2 - st);
      }
      fin(z, '离散极点 z');
      const mag = Math.abs(z);
      const verdict = Math.abs(mag - 1) < 1e-12 ? '临界稳定（|z| = 1）'
        : (mag < 1 ? '稳定（|z| < 1）' : '不稳定（|z| > 1）');
      return name + '：z = ' + g(z) + '，|z| = ' + g(mag) + '，' + verdict;
    });

  /* ---------- 18. Tustin 预畸变 ---------- */
  calc('ctrl-tustin-prewarp', CAT, 'Tustin 预畸变频率',
    'ωd 目标数字角频率 rad/s,T 采样周期 s；须 0<ωd·T<π，ωa=(2/T)·tan(ωd·T/2)',
    '2,0.1', (wd, T) => {
      range(wd, '目标数字角频率 ωd', 0.001, 1e6);
      range(T, '采样周期 T', 1e-6, 100);
      const x = wd * T;
      if (!(x > 0 && x < PI)) throw Error('须满足 0 < ωd·T < π（低于奈奎斯特角频率）');
      const wa = (2 / T) * Math.tan(x / 2);
      if (!Number.isFinite(wa)) throw Error('预畸变频率超出可计算范围，请减小 ωd·T 或 T');
      return '预畸变模拟角频率 ωa = ' + g(wa) + ' rad/s；对应数字频率 ωd = ' + g(wd) +
        ' rad/s（' + g(wd / (2 * PI)) + ' Hz，ωd·T = ' + g(x) + ' rad）';
    });

  /* ---------- 19. 二阶离散系统 Jury 稳定判据 ---------- */
  calc('ctrl-jury-second', CAT, '二阶离散 Jury 判据',
    '特征方程 z²+a1·z+a0=0 的实系数 a1,a0（无量纲）；条件 |a0|<1、1+a1+a0>0、1−a1+a0>0',
    '-0.5,0.2', (a1, a0) => {
      range(a1, '系数 a1', -1e6, 1e6);
      range(a0, '系数 a0', -1e6, 1e6);
      const aa = Math.abs(a0);
      const c1 = 1 + a1 + a0;
      const c2 = 1 - a1 + a0;
      const eps = 1e-12;
      const fail = aa > 1 + eps || c1 < -eps || c2 < -eps;
      const boundary = Math.abs(aa - 1) <= eps || Math.abs(c1) <= eps || Math.abs(c2) <= eps;
      const vals = '|a0| = ' + g(aa) + '，1+a1+a0 = ' + g(c1) + '，1-a1+a0 = ' + g(c2);
      if (!fail && !boundary) {
        return 'Jury 条件：|a0| = ' + g(aa) + ' < 1，1+a1+a0 = ' + g(c1) +
          ' > 0，1-a1+a0 = ' + g(c2) + ' > 0；二阶离散系统渐近稳定';
      }
      if (!fail) return 'Jury 边界：' + vals + '；位于稳定边界，不满足渐近稳定条件';
      return 'Jury 条件：' + vals + '；二阶离散系统不稳定（需 |a0|<1、1+a1+a0>0、1-a1+a0>0）';
    });

  /* ---------- 20. 增量式 PID 输出增量 ---------- */
  calc('ctrl-pid-discrete', CAT, '增量式 PID 输出',
    'Kp 比例增益,Ki 积分系数 1/s,Kd 微分系数 s,T 采样周期 s,e0 当前误差,e1 上次误差,e2 上上次误差',
    '2,1,0.1,0.1,1,0.5,0.2', (Kp, Ki, Kd, T, e0, e1, e2) => {
      range(Kp, '比例增益 Kp', 0, 1000);
      range(Ki, '积分系数 Ki', 0, 1000);
      range(Kd, '微分系数 Kd', 0, 1000);
      range(T, '采样周期 T', 0.0001, 100);
      range(e0, '当前误差 e0', -1e6, 1e6);
      range(e1, '上次误差 e1', -1e6, 1e6);
      range(e2, '上上次误差 e2', -1e6, 1e6);
      const P = Kp * (e0 - e1);
      const I = Ki * T * e0;
      const D = Kd / T * (e0 - 2 * e1 + e2);
      return 'Δu = ' + g(P + I + D) + '（P = ' + g(P) + '，I = ' + g(I) + '，D = ' + g(D) +
        '；Kp = ' + g(Kp) + '，Ki = ' + g(Ki) + ' 1/s，Kd = ' + g(Kd) + ' s，T = ' + g(T) + ' s）';
    });

  /* ---------- Node 自测：node control.js ---------- */
  function selfTest() {
    let passed = 0, failed = 0;
    const ck = (ok, msg) => { if (ok) passed++; else { failed++; console.error('失败：' + msg); } };
    const byId = new Map(entries.map(e => [e.id, e]));

    ck(entries.length === 20, '应注册 20 个工具，实际 ' + entries.length + ' 个');
    ck(new Set(entries.map(e => e.id)).size === 20, '工具 id 存在重复');
    ck(new Set(entries.map(e => e.name)).size === 20, '工具名称存在重复');
    for (const e of entries) {
      ck(/^ctrl-[a-z0-9-]+$/.test(e.id), 'id 须以 ctrl- 开头：' + e.id);
      ck(e.cat === CAT, e.id + ' 分类应为 ' + CAT);
      ck(typeof e.fn === 'function' && Number.isInteger(e.fn.length), e.id + ' 缺少计算函数');
      ck([...String(e.sample).split(/[,，]/)].length === e.fn.length, e.id + ' 示例参数个数与 fn.length 不符');
      ck(/[\u4e00-\u9fff]/.test(e.desc) && /(s|rad\/s|1\/s|Hz|dB|%|°|1\/s|无量纲|数值|系数)/.test(e.desc),
        e.id + ' 参数说明缺少中文或单位');
    }

    // 与 calc.js 相同的逗号解析、参数个数校验和结果兜底
    function run(id, input) {
      const e = byId.get(id);
      if (!e) throw Error('未注册工具：' + id);
      const args = String(input).split(/[,，]/);
      if (args.length !== e.fn.length) throw Error('请按顺序输入 ' + e.fn.length + ' 个数值，用逗号分隔');
      const values = args.map((s, i) => {
        const token = s.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
          throw Error('第 ' + (i + 1) + ' 项不是有效数字');
        }
        return +token;
      });
      const result = e.fn(...values);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) throw Error('计算超出范围，请检查输入');
      return typeof result === 'number' ? String(+result.toPrecision(12)) : String(result);
    }
    function eq(id, input, expected) {
      try {
        const actual = run(id, input);
        ck(actual === expected, id + '("' + input + '") 期望「' + expected + '」，实际「' + actual + '」');
      } catch (err) {
        ck(false, id + '("' + input + '") 意外抛错：' + err.message);
      }
    }
    function throws(id, input, re) {
      try {
        const out = run(id, input);
        ck(false, id + '("' + input + '") 应抛错却返回「' + out + '」');
      } catch (err) {
        ck(re.test(err.message), id + '("' + input + '") 错误信息不符合 ' + re + '：' + err.message);
      }
    }

    /* 20 个工具示例的精确输出 + 主要边界分支 */
    eq('ctrl-first-order-step', '2,0.5,1', 'y(1 s) = 1.72933，为稳态值 2 的 86.4665%（t/τ = 2）');
    eq('ctrl-first-order-step', '2,0.5,0', 'y(0 s) = 0，为稳态值 2 的 0%（t/τ = 0）');
    eq('ctrl-first-order-step', '2，0.5，1', 'y(1 s) = 1.72933，为稳态值 2 的 86.4665%（t/τ = 2）');
    throws('ctrl-first-order-step', '0,0.5,1', /增益 K 须在/);
    throws('ctrl-first-order-step', '2,0.5,-1', /时间 t 须在/);

    eq('ctrl-first-order-specs', '0.5,2', '上升时间 tr(10%–90%) = 1.09861 s；调节时间 ts(±2%) = 1.95601 s（τ = 0.5 s）');
    throws('ctrl-first-order-specs', '0.5,0', /误差带 δ 须在/);
    throws('ctrl-first-order-specs', '0.5,51', /误差带 δ 须在/);

    eq('ctrl-second-order-step', '1,0.5,2,1', 'y(1 s) = 0.849426（ωd = 1.73205 rad/s，φ = 1.0472 rad，稳态值 K = 1）');
    eq('ctrl-second-order-step', '1,0.5,2,0', 'y(0 s) = 0（ωd = 1.73205 rad/s，φ = 1.0472 rad，稳态值 K = 1）');
    throws('ctrl-second-order-step', '1,1,2,1', /\(0,1\)/);
    throws('ctrl-second-order-step', '1,0,2,1', /\(0,1\)/);

    eq('ctrl-second-order-specs', '0.5,2', '超调量 Mp = 16.3034%；上升时间 tr = 1.2092 s；峰值时间 tp = 1.8138 s；调节时间约 ts(±2%) = 4 s、ts(±5%) = 3 s（ωd = 1.73205 rad/s）');
    throws('ctrl-second-order-specs', '1,2', /\(0,1\)/);
    throws('ctrl-second-order-specs', '0.5,0', /自然频率 ωn 须在/);

    eq('ctrl-damping-from-os', '16.3', '阻尼比 ζ ≈ 0.500043（由超调量 Mp = 16.3% 反推，适用 0<Mp<100%）');
    throws('ctrl-damping-from-os', '0', /\(0,100\)%/);
    throws('ctrl-damping-from-os', '100', /\(0,100\)%/);

    eq('ctrl-second-order-poles', '0.5,2', 's = -1 ± j1.73205 1/s（ζ = 0.5，欠阻尼；σ = -1 1/s，ωd = 1.73205 rad/s）');
    eq('ctrl-second-order-poles', '0,2', 's = ±j2 1/s（ζ = 0，无阻尼，等幅振荡；ωd = 2 rad/s）');
    eq('ctrl-second-order-poles', '1,2', 's = -2 1/s（二重实极点，ζ = 1，临界阻尼；σ = -2 1/s）');
    eq('ctrl-second-order-poles', '2,2', 's1 = -0.535898 1/s，s2 = -7.4641 1/s（ζ = 2，过阻尼；σ = -4 1/s）');
    throws('ctrl-second-order-poles', '-0.1,2', /阻尼比 ζ 须在/);
    throws('ctrl-second-order-poles', '0.5,0', /自然频率 ωn 须在/);

    eq('ctrl-dominant-pole', '-2,-10', '主导极点 s = -2 1/s，时间常数 τ = 0.5 s；ts(±2%) ≈ 2 s，ts(±5%) ≈ 1.5 s；极点比 |p2/p1| = 5，主导极点近似可用');
    eq('ctrl-dominant-pole', '-2,-3', '主导极点 s = -2 1/s，时间常数 τ = 0.5 s；ts(±2%) ≈ 2 s，ts(±5%) ≈ 1.5 s；极点比 |p2/p1| = 1.5，两极点较接近，近似误差较大');
    throws('ctrl-dominant-pole', '-2,-1', /p2 ≤ p1 < 0/);
    throws('ctrl-dominant-pole', '0,-2', /主导极点 p1 须在/);

    eq('ctrl-steady-error', '1,10,1', 'ess = 0.1（1 型系统，单位斜坡输入；Kv = 10，ess = 1/Kv）');
    eq('ctrl-steady-error', '1,10,0', 'ess = 0（1 型系统，单位阶跃输入；Kp = ∞）');
    eq('ctrl-steady-error', '0,10,1', 'ess = ∞（0 型系统，单位斜坡输入；Kv = 0，无法跟踪）');
    eq('ctrl-steady-error', '0,10,0', 'ess = 0.0909091（0 型系统，单位阶跃输入；Kp = 10，ess = 1/(1+Kp)）');
    eq('ctrl-steady-error', '2,10,2', 'ess = 0.1（2 型系统，单位抛物线输入；Ka = 10，ess = 1/Ka）');
    throws('ctrl-steady-error', '3,10,1', /系统型别 v 须在/);
    throws('ctrl-steady-error', '1.5,10,1', /系统型别 v 必须是整数/);
    throws('ctrl-steady-error', '1,0,1', /开环增益 K 须在/);
    throws('ctrl-steady-error', '1,10,3', /输入类型 须在/);

    eq('ctrl-feedback-first-order', '2,0.5,3', '闭环增益 0.857143，闭环极点 -14 1/s，闭环时间常数 0.0714286 s（环路增益 K·Kc = 6，单位负反馈）');
    throws('ctrl-feedback-first-order', '2,0,3', /对象时间常数 τ 须在/);
    throws('ctrl-feedback-first-order', '2,0.5,0', /控制器增益 Kc 须在/);

    eq('ctrl-first-order-freq', '2,0.5,2', '|G| = 1.41421，20lg|G| = 3.0103 dB，∠G = -45°（转折频率 1/τ = 2 rad/s）');
    eq('ctrl-first-order-freq', '2,0.5,0', '|G| = 2，20lg|G| = 6.0206 dB，∠G = 0°（转折频率 1/τ = 2 rad/s）');
    throws('ctrl-first-order-freq', '2,0.5,-1', /角频率 ω 须在/);
    throws('ctrl-first-order-freq', '0,0.5,2', /增益 K 须在/);

    eq('ctrl-second-order-freq', '0.5,2,1', '|G| = 1.1094，20lg|G| = 0.901766 dB，∠G = -33.6901°（r = ω/ωn = 0.5）');
    eq('ctrl-second-order-freq', '0.5,2,0', '|G| = 1，20lg|G| = 0 dB，∠G = 0°（r = ω/ωn = 0）');
    throws('ctrl-second-order-freq', '0,2,1', /\(0,10\]/);
    throws('ctrl-second-order-freq', '11,2,1', /\(0,10\]/);

    eq('ctrl-resonance-peak', '0.3,10', 'Mr = 1.74714（4.84656 dB），ωr = 9.05539 rad/s（ζ < 0.7071，存在谐振峰）');
    eq('ctrl-resonance-peak', '1,10', '无谐振峰（Mr = 1，ωr = 0 rad/s；ζ ≥ 0.7071 时幅频特性单调下降）');
    throws('ctrl-resonance-peak', '0,10', /\(0,2\]/);
    throws('ctrl-resonance-peak', '2.1,10', /\(0,2\]/);

    eq('ctrl-bandwidth', '0.5,2', '闭环带宽 ωb = 2.54404 rad/s（fb = 0.404896 Hz；ωb/ωn = 1.27202）');
    throws('ctrl-bandwidth', '0,2', /\(0,2\]/);
    throws('ctrl-bandwidth', '0.5,0', /自然频率 ωn 须在/);

    eq('ctrl-stability-margins', '-135,-12', 'PM = 45°（180° + (-135°)），GM = 12 dB（-(-12 dB)）；闭环稳定，裕度尚可');
    eq('ctrl-stability-margins', '-90,-20', 'PM = 90°（180° + (-90°)），GM = 20 dB（-(-20 dB)）；闭环稳定，裕度充足');
    eq('ctrl-stability-margins', '-180,0', 'PM = 0°（180° + (-180°)），GM = 0 dB（-(0 dB)）；临界稳定（PM 或 GM 为 0）');
    eq('ctrl-stability-margins', '-200,5', 'PM = -20°（180° + (-200°)），GM = -5 dB（-(5 dB)）；闭环不稳定（需 PM>0 且 GM>0）');
    throws('ctrl-stability-margins', '10,-12', /剪切频率处相位 φc 须在/);
    throws('ctrl-stability-margins', '-135,201', /相位穿越频率处幅值 Lg 须在/);

    eq('ctrl-routh-cubic', '3,2,1', '渐近稳定：Routh 首列 [1, 3, 1.66667, 1] 全为正（a2·a1 = 6 > a0 = 1）');
    eq('ctrl-routh-cubic', '2,1,2', '临界稳定：a2·a1 = a0 = 2，Routh 首列出现 0（存在纯虚根）');
    eq('ctrl-routh-cubic', '1,2,3', '不稳定：Routh 首列 [1, 1, -1, 3] 出现负值（a2·a1 = 2 < a0 = 3）');
    eq('ctrl-routh-cubic', '0,1,1', '不满足渐近稳定条件：需 a2、a1、a0 均大于 0 且 a2·a1 > a0');
    throws('ctrl-routh-cubic', '1e7,2,1', /系数 a2 须在/);

    eq('ctrl-zoh-first-order', '2,0.5,0.1', 'a = 0.818731，b = 0.362538；差分方程 y[k+1] = 0.818731·y[k] + 0.362538·u[k]（G(z) = b·z⁻¹/(1 − a·z⁻¹)）');
    throws('ctrl-zoh-first-order', '2,0.5,0', /采样周期 T 须在/);
    throws('ctrl-zoh-first-order', '0,0.5,0.1', /增益 K 须在/);

    eq('ctrl-pole-map', '3,-2,0.1', '双线性（Tustin）：z = 0.818182，|z| = 0.818182，稳定（|z| < 1）');
    eq('ctrl-pole-map', '1,-5,1', '前向欧拉：z = -4，|z| = 4，不稳定（|z| > 1）');
    eq('ctrl-pole-map', '2,-2,0.5', '后向欧拉：z = 0.5，|z| = 0.5，稳定（|z| < 1）');
    eq('ctrl-pole-map', '3,0,0.5', '双线性（Tustin）：z = 1，|z| = 1，临界稳定（|z| = 1）');
    throws('ctrl-pole-map', '2,1,1', /奇异/);
    throws('ctrl-pole-map', '3,2,1', /奇异/);
    throws('ctrl-pole-map', '4,-2,0.1', /映射方法 须在/);
    throws('ctrl-pole-map', '1.5,-2,0.1', /映射方法 必须是整数/);

    eq('ctrl-tustin-prewarp', '2,0.1', '预畸变模拟角频率 ωa = 2.00669 rad/s；对应数字频率 ωd = 2 rad/s（0.31831 Hz，ωd·T = 0.2 rad）');
    throws('ctrl-tustin-prewarp', '4,1', /0 < ωd·T < π/);
    throws('ctrl-tustin-prewarp', '0,0.1', /目标数字角频率 ωd 须在/);
    throws('ctrl-tustin-prewarp', '2,0', /采样周期 T 须在/);

    eq('ctrl-jury-second', '-0.5,0.2', 'Jury 条件：|a0| = 0.2 < 1，1+a1+a0 = 0.7 > 0，1-a1+a0 = 1.7 > 0；二阶离散系统渐近稳定');
    eq('ctrl-jury-second', '0,1', 'Jury 边界：|a0| = 1，1+a1+a0 = 2，1-a1+a0 = 2；位于稳定边界，不满足渐近稳定条件');
    eq('ctrl-jury-second', '0,2', 'Jury 条件：|a0| = 2，1+a1+a0 = 3，1-a1+a0 = 3；二阶离散系统不稳定（需 |a0|<1、1+a1+a0>0、1-a1+a0>0）');
    throws('ctrl-jury-second', '1e7,0.2', /系数 a1 须在/);

    eq('ctrl-pid-discrete', '2,1,0.1,0.1,1,0.5,0.2', 'Δu = 1.3（P = 1，I = 0.1，D = 0.2；Kp = 2，Ki = 1 1/s，Kd = 0.1 s，T = 0.1 s）');
    eq('ctrl-pid-discrete', '2,1,0.1,0.1,0,0,0', 'Δu = 0（P = 0，I = 0，D = 0；Kp = 2，Ki = 1 1/s，Kd = 0.1 s，T = 0.1 s）');
    throws('ctrl-pid-discrete', '-1,1,0.1,0.1,1,0.5,0.2', /比例增益 Kp 须在/);
    throws('ctrl-pid-discrete', '2,1,0.1,0,1,0.5,0.2', /采样周期 T 须在/);
    throws('ctrl-pid-discrete', '2,1,0.1,0.1,1,0.5', /请按顺序输入 7 个数值/);

    /* 模拟 calc.js 的数字格式校验 */
    throws('ctrl-first-order-step', '2,abc,1', /第 2 项不是有效数字/);
    throws('ctrl-first-order-step', '2,1e999,1', /第 2 项不是有效数字/);
    throws('ctrl-first-order-step', '2,,1', /第 2 项不是有效数字/);
    throws('ctrl-first-order-step', '2,0.5', /请按顺序输入 3 个数值/);

    /* 绕过 calc.js 直接传入非法参数，函数本身仍须拒绝 */
    try {
      byId.get('ctrl-second-order-specs').fn(0.5, NaN);
      ck(false, '直接传 NaN 应抛错');
    } catch (err) { ck(/有限数字/.test(err.message), '直接传 NaN 错误信息：' + err.message); }
    try {
      byId.get('ctrl-pole-map').fn(2, -2, Infinity);
      ck(false, '直接传 Infinity 应抛错');
    } catch (err) { ck(/有限数字/.test(err.message), '直接传 Infinity 错误信息：' + err.message); }

    if (failed) {
      console.error('control.js 自测失败：' + failed + '/' + (passed + failed) + ' 项失败');
      process.exitCode = 1;
    } else {
      console.log('control.js 自测通过：' + passed + '/' + (passed + failed) + ' 项（20 个 ctrl-* 工具）');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
