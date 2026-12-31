/* uncertainty.js — 计量误差、不确定度传递、重复测量与仪器校准数据处理（20 项，cat=eng，id=unc-*）
 * 浏览器经典脚本 IIFE：沿用全局 add(id, cat, name, desc, sample, actions)（见 extras.js / calc.js），
 * 每项只有“计算”动作，输入为逗号、空格或换行分隔的数字；需在 extras.js 之后加载。
 * 覆盖：示值/相对/引用误差、MPE 符合性判定、线性度与迟滞、A/B 类不确定度、分辨力、
 * 合成与扩展不确定度、乘除/幂函数传递、Welch–Satterthwaite 有效自由度、重复测量统计、
 * 合并样本标准差、极差法、Grubbs 可疑值、重复性限/复现性限、线性校准拟合/反向修正/漂移率。
 * 避开已有工具：qc-*（过程能力）、infer-*（置信区间与检验）、ana-*（回归/变异系数）。
 */
;(()=>{
  function reg(id,name,desc,sample,run) {
    add(id,'eng',name,desc,sample,{'计算':run})
  }

  /* ---------- 公共校验与格式化（报错均为中文） ---------- */

  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw new Error(message); }

  function fmt(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      fail((label ? label + ' ' : '') + '超出可计算范围，请检查输入数量级');
    }
    if (Object.is(value, -0)) value = 0;
    const rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function tokens(input, label) {
    const text = String(input == null ? '' : input).trim();
    if (!text) fail((label || '输入') + '不能为空');
    return text.split(/[\s,，;；、]+/).filter(Boolean);
  }

  function toNum(token, label) {
    const gap = /^第 \d+ 项$/.test(label) ? '' : ' ';
    if (!NUM_RE.test(token)) fail(label + gap + '不是有效数字：' + token);
    const value = Number(token);
    if (!Number.isFinite(value)) fail(label + gap + '超出可计算范围：' + token);
    return value;
  }

  /* 固定个数参数：labels 同时用于个数校验与逐项报错 */
  function nums(input, labels) {
    const parts = tokens(input);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数值（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (token, i) { return toNum(token, labels[i]); });
  }

  /* 变长列表参数 */
  function list(input, label, min, max) {
    const parts = tokens(input, label);
    if (parts.length < min || parts.length > max) {
      fail(label + '需要 ' + min + '～' + max + ' 个数值，实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (token, i) { return toNum(token, '第 ' + (i + 1) + ' 项'); });
  }

  function pos(value, label) {
    if (!(value > 0)) fail(label + ' 必须大于 0');
    return value;
  }

  function nonneg(value, label) {
    if (!(value >= 0)) fail(label + ' 不能为负数');
    return value;
  }

  function nonzero(value, label) {
    if (value === 0) fail(label + ' 不能为 0');
    return value;
  }

  function intIn(value, label, lo, hi) {
    if (!Number.isSafeInteger(value) || value < lo || value > hi) {
      fail(label + ' 必须是 ' + lo + '～' + hi + ' 的整数');
    }
    return value;
  }

  /* 单遍 Welford 算法：返回 {mean, m2}，m2 = Σ(xi − 均值)² */
  function welford(xs) {
    let mean = 0, m2 = 0;
    for (let i = 0; i < xs.length; i++) {
      const delta = xs[i] - mean;
      mean += delta / (i + 1);
      m2 += delta * (xs[i] - mean);
    }
    return { mean: mean, m2: m2 };
  }

  /* ================= 一、计量误差（4 项） ================= */

  reg('unc-error-basic', '示值误差、相对误差与引用误差',
    '示值 x、参考值 x0（同单位，x0≠0）、量程上限 FS（>0）；示值误差 e=x−x0，相对误差 e/|x0|，引用误差 e/FS，修正值 −e',
    '10.02,10.00,20',
    function (input) {
      const a = nums(input, ['示值 x', '参考值 x0', '量程上限 FS']);
      const x = a[0], x0 = nonzero(a[1], '参考值 x0'), fs = pos(a[2], '量程上限 FS');
      const e = x - x0;
      return '示值误差 e = x − x0 = ' + fmt(e) + '；相对误差 = e/|x0| = ' + fmt(e / Math.abs(x0) * 100) +
        ' %；引用误差 = e/FS = ' + fmt(e / fs * 100) + ' %FS；修正值 = −e = ' + fmt(-e) + '（同输入单位）';
    });

  reg('unc-mpe', '最大允许误差符合性判定（含保护带）',
    '示值误差 e、最大允许误差绝对值 MPE（>0）、扩展不确定度 U（≥0，均同单位）；|e|+U≤MPE 合格，|e|−U>MPE 不合格，其余待定',
    '0.015,0.02,0.003',
    function (input) {
      const a = nums(input, ['示值误差 e', '最大允许误差绝对值 MPE', '扩展不确定度 U']);
      const e = a[0], mpe = pos(a[1], '最大允许误差绝对值 MPE'), U = nonneg(a[2], '扩展不确定度 U');
      const ae = Math.abs(e), hi = ae + U, lo = Math.max(0, ae - U);
      const eps = 1e-12 * Math.max(1, mpe, ae, U);
      let verdict, why;
      if (hi <= mpe + eps) {
        verdict = '合格';
        why = '上界 |e|+U = ' + fmt(hi) + ' ≤ MPE';
      } else if (lo > mpe + eps) {
        verdict = '不合格';
        why = '下界 |e|−U = ' + fmt(lo) + ' > MPE';
      } else {
        verdict = '待定';
        why = '下界 ' + fmt(lo) + ' ≤ MPE < 上界 ' + fmt(hi) + '，落入保护带';
      }
      return '|e| = ' + fmt(ae) + '；|e| 的可能区间 = [' + fmt(lo) + ', ' + fmt(hi) + ']；判定：' + verdict +
        '（' + why + '）；余量 MPE−|e| = ' + fmt(mpe - ae) + '；U = ' + fmt(U) + '（同单位）';
    });

  reg('unc-linearity', '传感器端基线性度',
    '零点输出 y0、满量程输出 yFS（同单位，yFS>y0）、相对端基直线的最大偏差 |Δy|max（同单位，≥0）；线性度 = |Δy|max/(yFS−y0)×100 %FS',
    '0,100,1.2',
    function (input) {
      const a = nums(input, ['零点输出 y0', '满量程输出 yFS', '最大非线性偏差 |Δy|max']);
      const y0 = a[0], yfs = a[1], dev = nonneg(a[2], '最大非线性偏差 |Δy|max');
      if (!(yfs > y0)) fail('满量程输出 yFS 必须大于零点输出 y0');
      const span = yfs - y0;
      return '满量程输出跨度 YFS = yFS − y0 = ' + fmt(span) + '；端基线性度 = |Δy|max/YFS = ' +
        fmt(dev / span * 100) + ' %FS；最大非线性偏差 = ' + fmt(dev) + '（同输出单位）';
    });

  reg('unc-hysteresis', '传感器回程误差（迟滞）',
    '零点输出 y0、满量程输出 yFS（同单位，yFS>y0）、正反行程最大示值差 ΔH（同单位，≥0）；回程误差 = ΔH/(yFS−y0)×100 %FS',
    '0,100,0.8',
    function (input) {
      const a = nums(input, ['零点输出 y0', '满量程输出 yFS', '正反行程最大示值差 ΔH']);
      const y0 = a[0], yfs = a[1], dh = nonneg(a[2], '正反行程最大示值差 ΔH');
      if (!(yfs > y0)) fail('满量程输出 yFS 必须大于零点输出 y0');
      const span = yfs - y0;
      return '满量程输出跨度 YFS = yFS − y0 = ' + fmt(span) + '；回程误差（迟滞） = ΔH/YFS = ' +
        fmt(dh / span * 100) + ' %FS；正反行程最大差值 ΔH = ' + fmt(dh) + '（同输出单位）';
    });

  /* ================= 二、不确定度评定与传递（8 项） ================= */

  reg('unc-type-a', 'A 类标准不确定度（由标准差）',
    '单组测量的样本标准差 s（与测量值同单位，≥0）、测量次数 n（2～1000000 的整数）；uA = s/√n，自由度 ν = n−1',
    '0.015,6',
    function (input) {
      const a = nums(input, ['样本标准差 s', '测量次数 n']);
      const s = nonneg(a[0], '样本标准差 s'), n = intIn(a[1], '测量次数 n', 2, 1000000);
      const rootN = Math.sqrt(n);
      return 'A 类标准不确定度 uA = s/√n = ' + fmt(s / rootN) + '（与 s 同单位）；自由度 ν = n−1 = ' + (n - 1) +
        '；灵敏系数 1/√n = ' + fmt(1 / rootN);
    });

  reg('unc-type-b', 'B 类标准不确定度（半宽与分布）',
    '区间半宽 a（与测量值同单位，>0）、分布代号：1 矩形(√3)、2 三角(√6)、3 正态 95%(1.96)、4 正态 99%(2.576)、5 反正弦(√2)；uB = a/k',
    '0.05,1',
    function (input) {
      const a = nums(input, ['区间半宽 a', '分布代号']);
      const half = pos(a[0], '区间半宽 a'), code = intIn(a[1], '分布代号', 1, 5);
      const dists = {
        1: ['矩形（均匀）分布', Math.sqrt(3)],
        2: ['三角分布', Math.sqrt(6)],
        3: ['正态分布 95%', 1.96],
        4: ['正态分布 99%', 2.576],
        5: ['反正弦（投影）分布', Math.SQRT2]
      };
      const d = dists[code];
      return 'B 类标准不确定度 uB = a/k = ' + fmt(half / d[1]) + '（与 a 同单位）；分布：' + d[0] +
        '（k = ' + fmt(d[1]) + '）；相对标准不确定度 uB/a = ' + fmt(100 / d[1]) + ' %';
    });

  reg('unc-resolution', '分辨力引入的标准不确定度',
    '仪器分辨力（最小分度值或末位跳动）δ（与测量值同单位，>0）；半宽 a = δ/2，按均匀分布 u = δ/(2√3) = δ/√12',
    '0.01',
    function (input) {
      const delta = pos(nums(input, ['仪器分辨力 δ'])[0], '仪器分辨力 δ');
      return '区间半宽 a = δ/2 = ' + fmt(delta / 2) + '；分辨力标准不确定度 u = δ/√12 = ' + fmt(delta / Math.sqrt(12)) +
        '（与 δ 同单位）；u/δ = ' + fmt(1 / Math.sqrt(12));
    });

  reg('unc-combine', '合成标准不确定度（独立分量）',
    '2～12 个互不相关的标准不确定度分量（同单位，均 ≥0，至少一个 >0，逗号或空格分隔）；uc = √Σui²，并给出最大分量贡献率',
    '0.012,0.006,0.0035',
    function (input) {
      const us = list(input, '标准不确定度分量', 2, 12);
      us.forEach(function (v, i) { if (v < 0) fail('第 ' + (i + 1) + ' 个标准不确定度分量不能为负数'); });
      const max = Math.max.apply(null, us);
      if (!(max > 0)) fail('标准不确定度分量不能全部为 0（至少一个必须大于 0）');
      /* 先按最大分量归一化，避免大数平方溢出、小数下溢 */
      let sum = 0, top = -1, topIdx = 0;
      const ratio2 = us.map(function (v, i) {
        const r = v / max, q = r * r;
        sum += q;
        if (q > top) { top = q; topIdx = i; }
        return q;
      });
      const uc = max * Math.sqrt(sum);
      const share = ratio2[topIdx] / sum * 100;
      return '合成标准不确定度 uc = √Σui² = ' + fmt(uc, '合成标准不确定度 uc') + '（与分量同单位）；分量数 n = ' +
        us.length + '；最大分量贡献率 = ' + fmt(share) + ' %（第 ' + (topIdx + 1) + ' 个分量）';
    });

  reg('unc-product', '乘积与商的不确定度传递',
    '量 x、其标准不确定度 ux、量 y、其标准不确定度 uy（x、y≠0，ux、uy≥0），运算代号：0 乘积 x·y，1 商 x/y；一阶近似 uc/|结果| = √[(ux/x)²+(uy/y)²]',
    '12.5,0.08,4.0,0.05,1',
    function (input) {
      const a = nums(input, ['量 x', 'x 的标准不确定度 ux', '量 y', 'y 的标准不确定度 uy', '运算代号']);
      const x = nonzero(a[0], '量 x'), ux = nonneg(a[1], 'x 的标准不确定度 ux');
      const y = nonzero(a[2], '量 y'), uy = nonneg(a[3], 'y 的标准不确定度 uy'), op = a[4];
      if (op !== 0 && op !== 1) fail('运算代号只能是 0（乘积）或 1（商）');
      const rel2 = Math.pow(ux / x, 2) + Math.pow(uy / y, 2);
      if (!Number.isFinite(rel2)) fail('相对不确定度过大，超出可计算范围，请检查输入数量级');
      const rel = Math.sqrt(rel2);
      const isProduct = op === 0;
      const res = isProduct ? x * y : x / y;
      if (!Number.isFinite(res) || res === 0) fail('运算结果溢出或下溢为 0，请调整输入数量级');
      const uc = Math.abs(res) * rel;
      return (isProduct ? '乘积 x·y' : '商 x/y') + ' = ' + fmt(res) + '；合成标准不确定度 uc = |结果|·√[(ux/x)²+(uy/y)²] = ' +
        fmt(uc, '合成标准不确定度 uc') + '；相对标准不确定度 = ' + fmt(rel * 100) + ' %';
    });

  reg('unc-power', '幂函数的不确定度传递',
    '底数 x（>0）、x 的标准不确定度 ux（≥0）、指数 n（任意实数）；y = xⁿ，u(y) = |n|·xⁿ⁻¹·ux，相对标准不确定度 = |n|·ux/x',
    '2.5,0.02,3',
    function (input) {
      const a = nums(input, ['底数 x', 'x 的标准不确定度 ux', '指数 n']);
      const x = pos(a[0], '底数 x'), ux = nonneg(a[1], 'x 的标准不确定度 ux'), n = a[2];
      const y = Math.pow(x, n);
      if (!Number.isFinite(y) || y === 0) fail('幂函数结果溢出或下溢为 0，请调整底数或指数');
      const rel = Math.abs(n) * ux / x;
      const uy = Math.abs(n) * y * ux / x;
      return '幂函数值 y = xⁿ = ' + fmt(y) + '；合成标准不确定度 u(y) = |n|·xⁿ⁻¹·ux = ' + fmt(uy, '合成标准不确定度 u(y)') +
        '；相对标准不确定度 = |n|·ux/x = ' + fmt(rel * 100) + ' %';
    });

  reg('unc-eff-dof', '有效自由度（Welch–Satterthwaite，两分量）',
    '分量1 的标准不确定度 u1（>0）、自由度 ν1（≥1）；分量2 的标准不确定度 u2（≥0）、自由度 ν2（≥1）；νeff = (u1²+u2²)²/(u1⁴/ν1+u2⁴/ν2)',
    '0.006,5,0.004,8',
    function (input) {
      const a = nums(input, ['分量1标准不确定度 u1', '分量1自由度 ν1', '分量2标准不确定度 u2', '分量2自由度 ν2']);
      const u1 = pos(a[0], '分量1标准不确定度 u1'), v1 = a[1], u2 = nonneg(a[2], '分量2标准不确定度 u2'), v2 = a[3];
      if (!(v1 >= 1)) fail('分量1自由度 ν1 必须大于等于 1');
      if (!(v2 >= 1)) fail('分量2自由度 ν2 必须大于等于 1');
      const max = Math.max(u1, u2);
      const p = Math.pow(u1 / max, 2), q = Math.pow(u2 / max, 2);
      const neff = Math.pow(p + q, 2) / (p * p / v1 + q * q / v2);
      return '有效自由度 νeff = (u1²+u2²)²/(u1⁴/ν1+u2⁴/ν2) = ' + fmt(neff, '有效自由度 νeff') +
        '；报告时向下取整为 νeff ≈ ' + Math.floor(neff + 1e-9) + '；合成标准不确定度 uc = ' + fmt(max * Math.sqrt(p + q)) + '（与分量同单位）';
    });

  reg('unc-expanded', '扩展不确定度与结果报告',
    '测量结果 y（不能为 0）、合成标准不确定度 uc（>0，与 y 同单位）、包含因子 k（>0，常取 2～3）；U = k·uc，报告 y ± U，相对扩展不确定度 U/|y|×100 %',
    '100.05,0.0139,2',
    function (input) {
      const a = nums(input, ['测量结果 y', '合成标准不确定度 uc', '包含因子 k']);
      const y = nonzero(a[0], '测量结果 y'), uc = pos(a[1], '合成标准不确定度 uc'), k = pos(a[2], '包含因子 k');
      const U = k * uc;
      return '扩展不确定度 U = k·uc = ' + fmt(U, '扩展不确定度 U') + '；报告结果：y ± U = ' + fmt(y) + ' ± ' + fmt(U) +
        '（k = ' + fmt(k) + '，与 y 同单位）；相对扩展不确定度 U/|y| = ' + fmt(U / Math.abs(y) * 100) + ' %';
    });

  /* ================= 三、重复测量（5 项） ================= */

  reg('unc-repeat-stats', '重复测量统计与 A 类不确定度',
    '2～50 个重复测量读数（同单位，逗号/空格/换行分隔）；输出均值、实验标准差 s（n−1）、uA = s/√n、极差 R 与自由度 ν = n−1',
    '10.12,10.15,10.09,10.13,10.11,10.14',
    function (input) {
      const xs = list(input, '重复测量读数', 2, 50);
      const n = xs.length;
      const w = welford(xs);
      if (!Number.isFinite(w.mean) || !Number.isFinite(w.m2)) fail('读数过大，均值或方差计算溢出，请检查输入数量级');
      const s = Math.sqrt(Math.max(0, w.m2) / (n - 1));
      let lo = xs[0], hi = xs[0];
      for (let i = 1; i < n; i++) { if (xs[i] < lo) lo = xs[i]; if (xs[i] > hi) hi = xs[i]; }
      const R = hi - lo;
      if (!Number.isFinite(R)) fail('极差溢出，请检查输入数量级');
      return '读数个数 n = ' + n + '；均值 x̄ = ' + fmt(w.mean, '均值') + '；实验标准差 s = ' + fmt(s) +
        '；A 类标准不确定度 uA = s/√n = ' + fmt(s / Math.sqrt(n)) + '；极差 R = ' + fmt(R) +
        '；自由度 ν = n−1 = ' + (n - 1) + '（与读数同单位）';
    });

  reg('unc-repeat-pooled', '合并样本标准差（等重复次数多组）',
    '首个为每组测量次数 n（2～1000000 的整数），其后为 2～20 组各自样本标准差（同单位，≥0）；sp=√(Σsi²/m)，组均值 uA=sp/√n，总均值 u=sp/√(mn)',
    '6,0.014,0.012,0.016',
    function (input) {
      const vals = list(input, '每组测量次数 n 与各组标准差', 3, 21);
      const n = intIn(vals[0], '每组重复测量次数 n', 2, 1000000);
      const ss = vals.slice(1), m = ss.length;
      if (m < 2) fail('各组标准差需要 2～20 个（不含开头的测量次数 n），实际 ' + m + ' 个');
      ss.forEach(function (v, i) { if (v < 0) fail('第 ' + (i + 1) + ' 组标准差不能为负数'); });
      const max = Math.max.apply(null, ss);
      let sp = 0;
      if (max > 0) {
        let sum = 0;
        for (let i = 0; i < m; i++) { const r = ss[i] / max; sum += r * r; }
        sp = max * Math.sqrt(sum / m);
      }
      return '组数 m = ' + m + '；每组测量次数 n = ' + n + '；合并样本标准差 sp = √(Σsi²/m) = ' + fmt(sp, '合并样本标准差 sp') +
        '；组均值的 A 类标准不确定度 uA = sp/√n = ' + fmt(sp / Math.sqrt(n)) + '；全部 m·n 次读数总均值的标准不确定度 = sp/√(mn) = ' +
        fmt(sp / Math.sqrt(m * n)) + '；自由度 ν = m(n−1) = ' + (m * (n - 1)) + '（与标准差同单位）';
    });

  reg('unc-repeat-range', '极差法标准不确定度',
    '样本极差 R（最大值−最小值，同单位，≥0）、测量次数 n（2～10 的整数）；单次测量标准偏差 s ≈ R/dₙ，平均值标准不确定度 u = R/(dₙ·√n)，dₙ 取极差系数 d2 表',
    '0.06,6',
    function (input) {
      const a = nums(input, ['极差 R', '测量次数 n']);
      const R = nonneg(a[0], '极差 R'), n = intIn(a[1], '测量次数 n', 2, 10);
      const D2 = [0, 0, 1.128, 1.693, 2.059, 2.326, 2.534, 2.704, 2.847, 2.970, 3.078];
      const d = D2[n], s = R / d;
      return '极差系数 dₙ = ' + d + '（n = ' + n + '，极差系数 d2 表）；单次测量标准偏差估算 s = R/dₙ = ' + fmt(s) +
        '；平均值标准不确定度 u = s/√n = ' + fmt(s / Math.sqrt(n)) + '（与 R 同单位）';
    });

  reg('unc-outlier-grubbs', '格拉布斯准则判别可疑值',
    '3～20 个读数（同单位）后接显著性水平 α（只能为 0.05 或 0.01），共 4～21 个数；取偏离均值最远的读数算 G=|xi−x̄|/s（n−1 标准差），G>G临界（双侧）判为可疑值',
    '10.12,10.15,10.09,10.13,10.11,10.45,0.05',
    function (input) {
      const vals = list(input, '读数与显著性水平 α', 4, 21);
      const alpha = vals[vals.length - 1];
      if (alpha !== 0.05 && alpha !== 0.01) fail('最后一个数必须是显著性水平 α，只能取 0.05 或 0.01');
      const xs = vals.slice(0, -1), n = xs.length;
      /* 双侧 Grubbs 临界值（α=0.05 与 α=0.01，n=3～20），由
       * Gcrit = ((n−1)/√n)·√(t²/(n−2+t²))，t 为自由度 n−2、分位点 1−α/(2n) 的 t 值算得并保留三位小数 */
      const G05 = [0, 0, 0, 1.154, 1.481, 1.715, 1.887, 2.020, 2.127, 2.215, 2.290, 2.355, 2.412, 2.462, 2.507, 2.548, 2.586, 2.620, 2.652, 2.681, 2.708];
      const G01 = [0, 0, 0, 1.155, 1.496, 1.764, 1.973, 2.139, 2.274, 2.387, 2.482, 2.564, 2.636, 2.699, 2.755, 2.806, 2.852, 2.894, 2.932, 2.968, 3.001];
      const w = welford(xs);
      if (!Number.isFinite(w.mean) || !Number.isFinite(w.m2)) fail('读数过大，均值或方差计算溢出，请检查输入数量级');
      const s = Math.sqrt(Math.max(0, w.m2) / (n - 1));
      if (s === 0) return '读数个数 n = ' + n + '；所有读数相同（s = 0），无可疑值可判别';
      let idx = 0, dev = Math.abs(xs[0] - w.mean);
      for (let i = 1; i < n; i++) {
        const d = Math.abs(xs[i] - w.mean);
        if (d > dev) { dev = d; idx = i; }
      }
      const G = dev / s;
      const gcrit = alpha === 0.05 ? G05[n] : G01[n];
      const reject = G > gcrit;
      return '读数个数 n = ' + n + '；均值 x̄ = ' + fmt(w.mean) + '；样本标准差 s = ' + fmt(s) + '；偏离最大的读数 x = ' +
        fmt(xs[idx]) + '；G = |x−x̄|/s = ' + fmt(G) + '；双侧临界值 G临界(α=' + alpha + ', n=' + n + ') = ' + fmt(gcrit) +
        '；判定：' + (reject ? '可疑值，应剔除' : '保留（未达剔除标准）') + '（G ' + (reject ? '>' : '≤') + ' G临界，同读数单位）';
    });

  reg('unc-repeat-limit', '重复性限与复现性限',
    '重复性标准差 sr（>0）、复现性（再现性）标准差 sR（≥sr，同单位）；按 ISO 5725 的 95 % 概率近似：r = 2.8·sr，R = 2.8·sR',
    '0.02,0.035',
    function (input) {
      const a = nums(input, ['重复性标准差 sr', '复现性标准差 sR']);
      const sr = pos(a[0], '重复性标准差 sr'), sR = a[1];
      if (!(sR >= sr)) fail('复现性标准差 sR 不能小于重复性标准差 sr');
      return '重复性限 r = 2.8·sr = ' + fmt(2.8 * sr) + '；复现性限 R = 2.8·sR = ' + fmt(2.8 * sR) +
        '；R/r = sR/sr = ' + fmt(sR / sr) + '（与标准差同单位）';
    });

  /* ================= 四、仪器校准数据处理（3 项） ================= */

  reg('unc-calib-linear', '线性校准直线（最小二乘）',
    '3～30 个校准点，按“标准值 x1,仪器示值 y1,x2,y2,…”交替输入（6～60 个数）；拟合 y=a+b·x，输出斜率 b、截距 a、R²、残差标准差 s 及 u(b)、u(a)',
    '0,0.02,20,20.05,40,39.98,60,60.04,80,80.01,100,100.03',
    function (input) {
      const vals = list(input, '校准点（标准值 x、仪器示值 y 交替）', 6, 60);
      if (vals.length % 2 !== 0) fail('校准点必须成对输入“标准值 x,仪器示值 y”，当前共 ' + vals.length + ' 个数（应为偶数）');
      const n = vals.length / 2, xs = [], ys = [];
      for (let i = 0; i < n; i++) { xs.push(vals[2 * i]); ys.push(vals[2 * i + 1]); }
      let xb = 0, yb = 0;
      for (let i = 0; i < n; i++) { xb += xs[i]; yb += ys[i]; }
      xb /= n; yb /= n;
      if (!Number.isFinite(xb) || !Number.isFinite(yb)) fail('校准数据过大，均值超出可计算范围');
      let Sxx = 0, Sxy = 0, Syy = 0;
      for (let i = 0; i < n; i++) {
        const dx = xs[i] - xb, dy = ys[i] - yb;
        Sxx += dx * dx; Sxy += dx * dy; Syy += dy * dy;
      }
      if (!(Sxx > 0)) fail('所有标准值 x 相同（或差异过小），无法拟合校准直线');
      if (!(Syy > 0)) fail('所有仪器示值 y 相同，无法拟合校准直线');
      if (!Number.isFinite(Sxx) || !Number.isFinite(Sxy) || !Number.isFinite(Syy)) fail('校准数据差异过大，平方和溢出，请检查输入数量级');
      const b = Sxy / Sxx, a = yb - b * xb;
      if (!Number.isFinite(a) || !Number.isFinite(b)) fail('拟合参数溢出，请检查输入数量级');
      let ssr = 0, top = 0;
      for (let i = 0; i < n; i++) {
        const res = ys[i] - (a + b * xs[i]);
        ssr += res * res;
        if (Math.abs(res) > top) top = Math.abs(res);
      }
      if (!Number.isFinite(ssr)) fail('残差平方和溢出，请检查输入数量级');
      const s = Math.sqrt(Math.max(0, ssr) / (n - 2));
      const r = Sxy / (Math.sqrt(Sxx) * Math.sqrt(Syy));
      const r2 = Math.max(0, Math.min(1, r * r));
      const ub = s / Math.sqrt(Sxx), ua = s * Math.sqrt(1 / n + xb * xb / Sxx);
      return '校准点数 n = ' + n + '；斜率（灵敏度） b = ' + fmt(b) + '；截距 a = ' + fmt(a) + '；决定系数 R² = ' + fmt(r2) +
        '；残差标准差 s = ' + fmt(s) + '；斜率标准不确定度 u(b) = ' + fmt(ub) + '；截距标准不确定度 u(a) = ' + fmt(ua) +
        '；最大绝对残差 = ' + fmt(top);
    });

  reg('unc-calib-inverse', '校准直线反向修正',
    '校准直线斜率 b（>0，示值/标准值）、截距 a（与示值同单位）、仪器示值 y（同单位）；由 y=a+b·x 反算标准值 x=(y−a)/b，修正值 c=x−y',
    '1.0002,0.012,50.05',
    function (input) {
      const a = nums(input, ['校准直线斜率 b', '截距 a', '仪器示值 y']);
      const b = pos(a[0], '校准直线斜率 b'), c0 = a[1], y = a[2];
      const x = (y - c0) / b;
      if (!Number.isFinite(x)) fail('反算结果超出可计算范围，请检查输入数量级');
      const corr = x - y;
      const rel = y !== 0 ? '；相对修正 c/|y| = ' + fmt(corr / Math.abs(y) * 100) + ' %' : '；示值 y = 0，相对修正无定义';
      return '标准值 x = (y−a)/b = ' + fmt(x) + '；修正值 c = x−y = ' + fmt(corr) + rel + '（与示值同单位）';
    });

  reg('unc-calib-drift', '校准漂移量与年化漂移率',
    '上次校准示值误差 e1、本次校准示值误差 e2（同单位，e=示值−标准值）、两次校准间隔 Δt（月，>0）；漂移量 Δ=e2−e1，月漂移率 Δ/Δt，年化漂移 12Δ/Δt',
    '0.012,0.018,12',
    function (input) {
      const a = nums(input, ['上次示值误差 e1', '本次示值误差 e2', '校准间隔 Δt（月）']);
      const e1 = a[0], e2 = a[1], months = pos(a[2], '校准间隔 Δt');
      const d = e2 - e1;
      return '漂移量 Δ = e2 − e1 = ' + fmt(d) + '；月漂移率 = Δ/Δt = ' + fmt(d / months) + ' /月；年化漂移率 = 12Δ/Δt = ' +
        fmt(12 * d / months) + ' /年（与示值误差同单位）';
    });
})();
