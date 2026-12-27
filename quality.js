/* quality.js — 制造质量统计、过程能力、良率与缺陷统计（20 项，cat=eng，id=qc-*）
   依赖全局 calc(id, cat, 名称, 参数说明, 默认参数, fn)；独立运行时使用内置自测。 */
(function (root) {
  'use strict';

  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const calc = (id, cat, name, desc, sample, fn) => {
    entries.push({ id, cat, name, desc, sample, fn });
    if (!isMain) {
      if (typeof root.calc !== 'function') throw Error('缺少全局 calc 注册函数');
      root.calc(id, cat, name, desc, sample, fn);
    }
  };

  function fail(message) { throw Error(message); }

  function fin(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    return x;
  }

  function pos(x, label) {
    fin(x, label);
    if (!(x > 0)) fail(label + '必须大于 0');
    return x;
  }

  function integer(x, label, min, max) {
    fin(x, label);
    if (!Number.isSafeInteger(x) || x < min || (max !== undefined && x > max)) {
      const range = max === undefined ? '≥' + min : min + ' 至 ' + max;
      fail(label + '必须是 ' + range + ' 的整数');
    }
    return x;
  }

  function pct(x, label) {
    fin(x, label);
    if (!(x >= 0 && x <= 100)) fail(label + '必须在 0% 至 100% 之间');
    return x;
  }

  function spec(lsl, usl) {
    fin(lsl, '下规格限 LSL');
    fin(usl, '上规格限 USL');
    if (!(usl > lsl) || !Number.isFinite(usl - lsl)) fail('规格限必须满足 LSL<USL 且规格宽度有限');
  }

  function fmt(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (Object.is(x, -0)) x = 0;
    return String(Number(x.toPrecision(12)));
  }

  /* 正态分布：|x|≤2.5 用 erf 级数，尾部用 Mills 比连分式，避免小尾概率相消。 */
  function erfSeries(x) {
    const x2 = x * x;
    let term = x, sum = x;
    for (let n = 1; n <= 200; n++) {
      term *= -x2 / n;
      const part = term / (2 * n + 1);
      sum += part;
      if (Math.abs(part) <= 1e-17 * Math.abs(sum)) break;
    }
    return 2 * sum / Math.sqrt(Math.PI);
  }

  function normalCdf(x) {
    if (x === 0) return 0.5;
    const ax = Math.abs(x);
    if (ax <= 2.5) return 0.5 * (1 + erfSeries(x / Math.SQRT2));
    const phi = Math.exp(-0.5 * ax * ax) / Math.sqrt(2 * Math.PI);
    let r = 0;
    for (let k = 200; k >= 1; k--) r = k / (ax + r);
    const tail = phi / (ax + r);
    return x > 0 ? 1 - tail : tail;
  }

  /* 逆标准正态分位数：Acklam 近似 + Newton 修正。 */
  function probit(p) {
    if (!(p > 0 && p < 1)) fail('概率必须严格在 0 与 1 之间');
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
      3.754408661907416e+00];
    const plow = 0.02425, phigh = 1 - plow;
    let x;
    if (p < plow) {
      const q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= phigh) {
      const q = p - 0.5, r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      const q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    for (let i = 0; i < 2; i++) {
      const pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
      if (!(pdf > 0) || !Number.isFinite(pdf)) break;
      const step = (normalCdf(x) - p) / pdf;
      if (!Number.isFinite(step)) break;
      x -= step;
      if (Math.abs(step) <= 1e-15 * (1 + Math.abs(x))) break;
    }
    return x;
  }

  /* ---------- 制造质量统计与缺陷统计 ---------- */

  calc('qc-dpu', 'eng', '单位缺陷数 DPU',
    'DPU＝缺陷总数÷检验件数；参数：缺陷总数(个), 检验件数(件)。假设：按统一口径全检或代表性抽样，各件检验机会相同；范围：缺陷数为 ≥0 整数，检验件数为 ≥1 整数。',
    '12,200', (defects, units) => {
      integer(defects, '缺陷总数', 0);
      integer(units, '检验件数', 1);
      return 'DPU = ' + fmt(defects / units) + ' 缺陷/件';
    });

  calc('qc-dpmo', 'eng', '百万机会缺陷数 DPMO',
    'DPMO＝缺陷数÷(检验件数×单件机会数)×10⁶；参数：缺陷数(个), 检验件数(件), 单件机会数(个/件)。假设：每件缺陷机会数相同且全部检验，每个机会最多计 1 个缺陷；范围：均为整数，缺陷数≥0、检验件数与机会数≥1，缺陷数不超过总机会数。',
    '15,500,8', (defects, units, opportunities) => {
      integer(defects, '缺陷数', 0);
      integer(units, '检验件数', 1);
      integer(opportunities, '单件机会数', 1);
      const total = units * opportunities;
      if (!Number.isSafeInteger(total)) fail('检验件数与单件机会数的乘积超出安全整数范围');
      if (defects > total) fail('缺陷数不能超过总机会数');
      return 'DPMO = ' + fmt(defects / total * 1e6) + ' 缺陷/百万机会';
    });

  calc('qc-sigma-level', 'eng', '过程 Sigma 水平（含 1.5σ 偏移）',
    'Z＝Φ⁻¹(1−DPMO/10⁶)+1.5；参数：DPMO(缺陷/百万机会)。假设：过程稳定且近似正态，采用长期 1.5σ 漂移的六西格玛惯例；范围：0<DPMO<10⁶（端点处 Sigma 水平无界）。',
    '3750', (dpmo) => {
      fin(dpmo, 'DPMO');
      if (!(dpmo > 0 && dpmo < 1e6)) fail('DPMO 必须大于 0 且小于 10⁶（端点 Sigma 水平无界）');
      const q = dpmo / 1e6;
      if (!(q > 0 && q < 1)) fail('DPMO 超出可计算数值范围');
      return 'Sigma 水平 = ' + fmt(-probit(q) + 1.5) + '（含 1.5σ 偏移）';
    });

  calc('qc-pareto-share', 'eng', '缺陷帕累托占比',
    '占比＝该类缺陷数÷缺陷总数×100%；参数：该类缺陷数(个), 缺陷总数(个)。假设：缺陷按互斥类别归因且每类只计一次，总数包含该类；范围：两者为整数，总数≥1，该类缺陷数在 0 至总数之间。',
    '35,50', (categoryDefects, totalDefects) => {
      integer(categoryDefects, '该类缺陷数', 0);
      integer(totalDefects, '缺陷总数', 1);
      if (categoryDefects > totalDefects) fail('该类缺陷数不能超过缺陷总数');
      return '占比 = ' + fmt(categoryDefects / totalDefects * 100) + '%';
    });

  calc('qc-p-chart', 'eng', 'p 控制图控制限',
    'UCL/LCL＝p̄±3√(p̄(1−p̄)/n)，下限截断为 0；参数：平均不合格率 p̄(%), 子组样本量 n(件)。假设：过程稳定、子组独立且近似二项分布，各组样本量相同，采用 3σ 限；范围：p̄ 在 (0,100)% 内，n 为 ≥1 整数。',
    '2,200', (pbarPercent, n) => {
      fin(pbarPercent, '平均不合格率 p̄');
      if (!(pbarPercent > 0 && pbarPercent < 100)) fail('平均不合格率 p̄ 必须在 (0,100)% 内');
      integer(n, '子组样本量 n', 1);
      const pbar = pbarPercent / 100;
      const delta = 3 * Math.sqrt(pbar * (1 - pbar) / n) * 100;
      const ucl = pbarPercent + delta;
      const lcl = Math.max(0, pbarPercent - delta);
      return 'UCL = ' + fmt(ucl) + '%，LCL = ' + fmt(lcl) + '%';
    });

  calc('qc-c-chart', 'eng', 'c 控制图控制限',
    'UCL/LCL＝c̄±3√c̄，下限截断为 0；参数：平均缺陷数 c̄(个/检验单位)。假设：缺陷数服从泊松分布，各子组检验机会相同且相互独立，采用 3σ 限；范围：c̄>0。',
    '4', (cbar) => {
      pos(cbar, '平均缺陷数 c̄');
      const delta = 3 * Math.sqrt(cbar);
      const ucl = cbar + delta;
      const lcl = Math.max(0, cbar - delta);
      return 'UCL = ' + fmt(ucl) + ' 个/检验单位，LCL = ' + fmt(lcl) + ' 个/检验单位';
    });

  calc('qc-u-chart', 'eng', 'u 控制图控制限',
    'UCL/LCL＝ū±3√(ū/n)，下限截断为 0；参数：平均单位缺陷数 ū(缺陷/件), 子组检验件数 n(件)。假设：缺陷数服从泊松分布，各子组样本量恒为 n 且相互独立，采用 3σ 限；范围：ū>0，n 为 ≥1 整数。',
    '2,5', (ubar, n) => {
      pos(ubar, '平均单位缺陷数 ū');
      integer(n, '子组检验件数 n', 1);
      const delta = 3 * Math.sqrt(ubar / n);
      const ucl = ubar + delta;
      const lcl = Math.max(0, ubar - delta);
      return 'UCL = ' + fmt(ucl) + ' 缺陷/件，LCL = ' + fmt(lcl) + ' 缺陷/件';
    });

  calc('qc-oc-pa', 'eng', '抽样接收概率 Pa',
    'Pa＝Σ(k=0..c) C(n,k)pᵏ(1−p)ⁿ⁻ᵏ；参数：批不合格品率 p(%), 样本量 n(件), 接收数 c(件)。假设：随机抽样，批不合格品数近似二项分布（批量远大于样本或放回抽样），c<n；范围：p 在 0–100%，n 为 1–100000 整数，c 为满足 0≤c<n 的整数。',
    '2,100,2', (pPercent, n, c) => {
      pct(pPercent, '批不合格品率 p');
      integer(n, '样本量 n', 1, 100000);
      if (!Number.isSafeInteger(c) || c < 0 || c >= n) fail('接收数 c 必须是满足 0≤c<n 的整数');
      let pa;
      if (pPercent === 0) {
        pa = 1;
      } else if (pPercent === 100) {
        pa = 0;
      } else {
        const p = pPercent / 100;
        const logRatio = Math.log(p) - Math.log(1 - p);
        let logTerm = n * Math.log(1 - p);
        let maxLog = logTerm, scaled = 1;
        for (let k = 1; k <= c; k++) {
          logTerm += Math.log(n - k + 1) - Math.log(k) + logRatio;
          if (logTerm > maxLog) {
            scaled = scaled * Math.exp(maxLog - logTerm) + 1;
            maxLog = logTerm;
          } else {
            scaled += Math.exp(logTerm - maxLog);
          }
        }
        pa = Math.exp(maxLog) * scaled;
        if (!(pa >= 0)) pa = 0;
        if (pa > 1) pa = 1;
      }
      return '接收概率 Pa = ' + fmt(pa) + '（' + fmt(pa * 100) + '%）';
    });

  /* ---------- 良率 ---------- */

  calc('qc-fpy', 'eng', '首次合格率 FPY',
    'FPY＝首次检验合格数÷检验总数×100%；参数：检验总数(件), 首次合格数(件)。假设：每件只判定一次，返工或返修后合格不计入首次合格，样本具代表性；范围：两者为整数，总数≥1，首次合格数在 0 至总数之间。',
    '1000,950', (inspected, firstPass) => {
      integer(inspected, '检验总数', 1);
      integer(firstPass, '首次合格数', 0);
      if (firstPass > inspected) fail('首次合格数不能超过检验总数');
      return 'FPY = ' + fmt(firstPass / inspected * 100) + '%';
    });

  calc('qc-rtpy', 'eng', '串联直通率 RTY（两工序）',
    'RTY＝工序 1 良率×工序 2 良率÷100%；参数：工序 1 首次合格率(%), 工序 2 首次合格率(%)。假设：两工序串联、相互独立且均只经过一次，无返工回流；范围：两项良率均在 0% 至 100% 之间。',
    '95,98', (yield1, yield2) => {
      pct(yield1, '工序 1 首次合格率');
      pct(yield2, '工序 2 首次合格率');
      return 'RTY = ' + fmt(yield1 * yield2 / 100) + '%';
    });

  calc('qc-rework-yield', 'eng', '返工后最终良率',
    '最终良率＝FPY+(100−FPY)×返工成功率÷100；参数：首次合格率 FPY(%), 返工成功率(%)。假设：仅进行一次返工，返工品独立处理，返工失败即报废且无不良逃逸；范围：两项百分比均在 0% 至 100% 之间。',
    '90,60', (fpy, reworkRate) => {
      pct(fpy, '首次合格率 FPY');
      pct(reworkRate, '返工成功率');
      return '最终良率 = ' + fmt(fpy + (100 - fpy) * reworkRate / 100) + '%';
    });

  calc('qc-multistage-yield', 'eng', '等良率多工序总良率',
    '总良率＝(单工序良率/100)^工序数×100%；参数：单工序良率(%), 工序数(道)。假设：各工序串联、相互独立且良率相同，无返工或返修回流；范围：良率在 0% 至 100% 之间，工序数为 1–1000 的整数。',
    '98,5', (stageYield, stages) => {
      pct(stageYield, '单工序良率');
      integer(stages, '工序数', 1, 1000);
      return '多工序总良率 = ' + fmt(Math.pow(stageYield / 100, stages) * 100) + '%';
    });

  calc('qc-spec-yield', 'eng', '正态规范内良率',
    '良率＝[Φ((USL−μ)/σ)−Φ((LSL−μ)/σ)]×100%；参数：下规格限 LSL(与均值同单位), 上规格限 USL(同单位), 均值 μ(同单位), 过程标准差 σ(同单位)。假设：过程稳定且服从正态分布，σ 为已知过程标准差，无测量误差；范围：LSL<USL，σ>0，均值可落在规格内外。',
    '8,12,10,1', (lsl, usl, mean, sigma) => {
      spec(lsl, usl);
      fin(mean, '过程均值 μ');
      pos(sigma, '过程标准差 σ');
      let y = normalCdf((usl - mean) / sigma) - normalCdf((lsl - mean) / sigma);
      if (y < 0) y = 0;
      if (y > 1) y = 1;
      return '规范内良率 = ' + fmt(y * 100) + '%';
    });

  calc('qc-poisson-yield', 'eng', '泊松零缺陷良率',
    '良率＝e^(−D/U)×100%；参数：缺陷数 D(个), 检验件数 U(件)。假设：单位缺陷数服从泊松分布，缺陷随机独立出现，含至少 1 个缺陷即判为不合格；范围：缺陷数为 ≥0 整数，检验件数为 ≥1 整数。',
    '12,200', (defects, units) => {
      integer(defects, '缺陷数 D', 0);
      integer(units, '检验件数 U', 1);
      return '零缺陷良率 = ' + fmt(Math.exp(-defects / units) * 100) + '%';
    });

  /* ---------- 过程能力 ---------- */

  calc('qc-cp', 'eng', '过程能力指数 Cp',
    'Cp＝(USL−LSL)/(6σ)；参数：下规格限 LSL, 上规格限 USL, 组内标准差 σ（三者同量纲）。假设：过程受控且服从正态分布，双侧规格，σ 为组内短期标准差；范围：LSL<USL，σ>0。',
    '8,12,0.5', (lsl, usl, sigma) => {
      spec(lsl, usl);
      pos(sigma, '组内标准差 σ');
      return 'Cp = ' + fmt((usl - lsl) / (6 * sigma));
    });

  calc('qc-cpk', 'eng', '过程能力指数 Cpk',
    'Cpk＝min[(USL−μ)/(3σ), (μ−LSL)/(3σ)]；参数：下规格限 LSL, 上规格限 USL, 均值 μ, 组内标准差 σ（同量纲）。假设：过程受控且服从正态分布，双侧规格，σ 为组内短期标准差；范围：LSL<USL，σ>0，μ 可超出规格（此时 Cpk<0）。',
    '8,12,10.5,0.5', (lsl, usl, mean, sigma) => {
      spec(lsl, usl);
      fin(mean, '过程均值 μ');
      pos(sigma, '组内标准差 σ');
      const cpk = Math.min((usl - mean) / (3 * sigma), (mean - lsl) / (3 * sigma));
      return 'Cpk = ' + fmt(cpk);
    });

  calc('qc-pp', 'eng', '过程性能指数 Pp',
    'Pp＝(USL−LSL)/(6s)；参数：下规格限 LSL, 上规格限 USL, 样本标准差 s（同量纲，n−1 自由度）。假设：过程稳定且近似正态，双侧规格，s 为长期整体样本标准差；范围：LSL<USL，s>0。',
    '8,12,0.55', (lsl, usl, sampleSd) => {
      spec(lsl, usl);
      pos(sampleSd, '样本标准差 s');
      return 'Pp = ' + fmt((usl - lsl) / (6 * sampleSd));
    });

  calc('qc-ppk', 'eng', '过程性能指数 Ppk',
    'Ppk＝min[(USL−μ)/(3s), (μ−LSL)/(3s)]；参数：下规格限 LSL, 上规格限 USL, 均值 μ, 样本标准差 s（同量纲，n−1 自由度）。假设：过程稳定且近似正态，双侧规格，s 为长期整体样本标准差；范围：LSL<USL，s>0，μ 可超出规格。',
    '8,12,10.2,0.6', (lsl, usl, mean, sampleSd) => {
      spec(lsl, usl);
      fin(mean, '过程均值 μ');
      pos(sampleSd, '样本标准差 s');
      const ppk = Math.min((usl - mean) / (3 * sampleSd), (mean - lsl) / (3 * sampleSd));
      return 'Ppk = ' + fmt(ppk);
    });

  calc('qc-cpm', 'eng', '田口过程能力指数 Cpm',
    'Cpm＝(USL−LSL)/[6√(σ²+(μ−T)²)]；参数：下规格限 LSL, 上规格限 USL, 均值 μ, 过程标准差 σ, 目标值 T（同量纲）。假设：过程稳定且服从正态分布，双侧规格，σ 为总体标准差，以目标值 T 衡量偏离；范围：LSL<USL，LSL≤T≤USL，σ>0。',
    '8,12,10.5,0.5,10', (lsl, usl, mean, sigma, target) => {
      spec(lsl, usl);
      fin(mean, '过程均值 μ');
      pos(sigma, '过程标准差 σ');
      fin(target, '目标值 T');
      if (target < lsl || target > usl) fail('目标值 T 必须在上下规格限之间（含端点）');
      const dev = mean - target;
      const cpm = (usl - lsl) / (6 * Math.sqrt(sigma * sigma + dev * dev));
      return 'Cpm = ' + fmt(cpm);
    });

  calc('qc-k', 'eng', '过程中心偏移系数 k',
    'k＝|μ−M|/[(USL−LSL)/2]，M＝(LSL+USL)/2；参数：下规格限 LSL, 上规格限 USL, 均值 μ（同量纲）。假设：双侧对称规格且以规格中点 M 为目标，仅衡量过程位置偏移；范围：LSL<USL，μ 可超出规格（k 可大于 1）。',
    '8,12,10.5', (lsl, usl, mean) => {
      spec(lsl, usl);
      fin(mean, '过程均值 μ');
      const width = usl - lsl;
      const mid = lsl + width / 2;
      return 'k = ' + fmt(Math.abs(mean - mid) / (width / 2));
    });

  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, msg) => { if (ok) passed++; else { failed++; console.error('失败：' + msg); } };
    const by = {};
    entries.forEach(e => { if (!by[e.id]) by[e.id] = e; });

    check(entries.length === 20, '应注册 20 个工具，实际 ' + entries.length);
    check(new Set(entries.map(e => e.id)).size === entries.length, '工具 id 应唯一');
    check(new Set(entries.map(e => e.name)).size === entries.length, '工具名称应唯一');
    const expectedIds = ['qc-dpu', 'qc-dpmo', 'qc-sigma-level', 'qc-pareto-share', 'qc-p-chart',
      'qc-c-chart', 'qc-u-chart', 'qc-oc-pa', 'qc-fpy', 'qc-rtpy', 'qc-rework-yield',
      'qc-multistage-yield', 'qc-spec-yield', 'qc-poisson-yield', 'qc-cp', 'qc-cpk',
      'qc-pp', 'qc-ppk', 'qc-cpm', 'qc-k'];
    check(expectedIds.every(id => by[id]), '20 个 qc- 工具集合应完整');

    entries.forEach(e => {
      check(/^qc-/.test(e.id) && e.cat === 'eng', e.id + ' 前缀/分类');
      check(typeof e.name === 'string' && e.name.trim() !== '' &&
        typeof e.desc === 'string' && e.desc.trim() !== '' && typeof e.fn === 'function', e.id + ' 定义完整');
      check(/参数/.test(e.desc) && /假设/.test(e.desc) && /范围/.test(e.desc), e.id + ' 描述应包含参数、假设、范围');
      const raw = String(e.sample).split(/[,，]/).map(s => s.trim());
      const validNums = raw.length === e.fn.length && raw.every(t =>
        /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t) && Number.isFinite(Number(t)));
      check(validNums, e.id + ' 示例参数个数或格式不符');
      try {
        const args = raw.map(Number);
        const r = e.fn(...args);
        check(typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r), e.id + ' 示例输出：' + r);
      } catch (err) {
        check(false, e.id + ' 示例执行异常：' + err.message);
      }
    });

    const run = (id, args) => by[id].fn(...args);
    const nums = s => (String(s).match(/[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) || []).map(Number);
    const near = (id, args, index, expected, tol) => {
      try {
        const actual = nums(run(id, args))[index];
        const eps = tol === undefined ? 1e-9 : tol;
        check(Number.isFinite(actual) && Math.abs(actual - expected) <= eps * Math.max(1, Math.abs(expected)),
          id + ' 数值期望 ' + expected + '，实际 ' + actual);
      } catch (err) {
        check(false, id + ' 数值校验异常：' + err.message);
      }
    };
    const same = (id, args, expected) => {
      try {
        const actual = run(id, args);
        check(actual === expected, id + ' 期望 "' + expected + '"，实际 "' + actual + '"');
      } catch (err) {
        check(false, id + ' 等值校验异常：' + err.message);
      }
    };

    same('qc-dpu', [12, 200], 'DPU = 0.06 缺陷/件');
    same('qc-dpmo', [15, 500, 8], 'DPMO = 3750 缺陷/百万机会');
    near('qc-sigma-level', [3750], 0, 4.17378731547291, 1e-9);
    same('qc-pareto-share', [35, 50], '占比 = 70%');
    near('qc-p-chart', [2, 200], 0, 4.969848480983499, 1e-9);
    near('qc-p-chart', [2, 200], 1, 0, 0);
    near('qc-c-chart', [4], 0, 10, 0);
    near('qc-c-chart', [4], 1, 0, 0);
    near('qc-u-chart', [2, 5], 0, 3.8973665961010275, 1e-9);
    near('qc-u-chart', [2, 5], 1, 0.10263340389897246, 1e-9);
    near('qc-oc-pa', [2, 100, 2], 0, 0.6766856223517778, 1e-9);
    same('qc-oc-pa', [0, 50, 2], '接收概率 Pa = 1（100%）');
    same('qc-oc-pa', [100, 50, 2], '接收概率 Pa = 0（0%）');
    same('qc-fpy', [1000, 950], 'FPY = 95%');
    same('qc-rtpy', [95, 98], 'RTY = 93.1%');
    same('qc-rework-yield', [90, 60], '最终良率 = 96%');
    near('qc-multistage-yield', [98, 5], 0, 90.39207968, 1e-9);
    near('qc-spec-yield', [8, 12, 10, 1], 0, 95.44997361036418, 1e-9);
    near('qc-poisson-yield', [12, 200], 0, 94.17645335842487, 1e-9);
    same('qc-cp', [8, 12, 0.5], 'Cp = 1.33333333333');
    same('qc-cpk', [8, 12, 10.5, 0.5], 'Cpk = 1');
    near('qc-cpk', [8, 12, 13, 1], 0, -1 / 3, 1e-9);
    near('qc-pp', [8, 12, 0.55], 0, 1.2121212121212122, 1e-9);
    same('qc-ppk', [8, 12, 10.2, 0.6], 'Ppk = 1');
    near('qc-cpm', [8, 12, 10.5, 0.5, 10], 0, 0.9428090415820632, 1e-9);
    same('qc-k', [8, 12, 10.5], 'k = 0.25');
    near('qc-k', [8, 12, 15], 0, 2.5, 1e-9);

    const throws = (id, args, re) => {
      try {
        run(id, args);
        check(false, id + ' ' + JSON.stringify(args) + ' 应报错');
      } catch (err) {
        check(err instanceof Error && re.test(err.message),
          id + ' 错误信息期望 ' + re + '，实际 ' + (err && err.message));
      }
    };

    throws('qc-dpu', [1.5, 20], /缺陷总数.*整数/);
    throws('qc-dpu', [1, 0], /检验件数/);
    throws('qc-dpmo', [9, 1, 2], /不能超过总机会数/);
    throws('qc-dpmo', [1, 10, 0], /单件机会数/);
    throws('qc-dpmo', [1, 10, 1.5], /单件机会数.*整数/);
    throws('qc-sigma-level', [0], /大于 0 且小于 10⁶/);
    throws('qc-sigma-level', [1000000], /大于 0 且小于 10⁶/);
    throws('qc-pareto-share', [51, 50], /不能超过缺陷总数/);
    throws('qc-pareto-share', [10, 0], /缺陷总数/);
    throws('qc-pareto-share', [1.5, 50], /整数/);
    throws('qc-p-chart', [0, 100], /\(0,100\)%/);
    throws('qc-p-chart', [100, 100], /\(0,100\)%/);
    throws('qc-p-chart', [50, 0], /子组样本量/);
    throws('qc-p-chart', [50, 2.5], /整数/);
    throws('qc-c-chart', [0], /平均缺陷数 c̄必须大于 0/);
    throws('qc-u-chart', [0, 5], /平均单位缺陷数 ū必须大于 0/);
    throws('qc-u-chart', [2, 0], /子组检验件数/);
    throws('qc-oc-pa', [2, 100, 100], /0≤c<n/);
    throws('qc-oc-pa', [2, 0, 1], /样本量 n/);
    throws('qc-oc-pa', [2, 100001, 2], /样本量 n/);
    throws('qc-oc-pa', [101, 100, 2], /0% 至 100%/);
    throws('qc-fpy', [100, 101], /首次合格数不能超过检验总数/);
    throws('qc-fpy', [0, 0], /检验总数/);
    throws('qc-rtpy', [95, 101], /工序 2 首次合格率必须在 0% 至 100% 之间/);
    throws('qc-rework-yield', [90, -1], /返工成功率必须在 0% 至 100% 之间/);
    throws('qc-multistage-yield', [98, 0], /工序数/);
    throws('qc-multistage-yield', [101, 5], /单工序良率必须在 0% 至 100% 之间/);
    throws('qc-spec-yield', [12, 8, 10, 1], /LSL<USL/);
    throws('qc-spec-yield', [8, 12, 10, 0], /过程标准差 σ必须大于 0/);
    throws('qc-poisson-yield', [-1, 10], /缺陷数 D/);
    throws('qc-poisson-yield', [1, 0], /检验件数 U/);
    throws('qc-cp', [12, 8, 1], /LSL<USL/);
    throws('qc-cp', [8, 12, 0], /组内标准差 σ必须大于 0/);
    throws('qc-cpk', [8, 12, 10, 0], /组内标准差 σ必须大于 0/);
    throws('qc-pp', [8, 12, 0], /样本标准差 s必须大于 0/);
    throws('qc-ppk', [8, 12, 10, -1], /样本标准差 s必须大于 0/);
    throws('qc-cpm', [8, 12, 10, 0.5, 13], /目标值 T 必须在上下规格限之间/);
    throws('qc-cpm', [8, 12, 10, 0, 10], /过程标准差 σ必须大于 0/);
    throws('qc-k', [12, 8, 10], /LSL<USL/);
    throws('qc-k', [8, 12, Infinity], /有限数字/);

    if (failed) {
      console.error('quality.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('quality.js 自测通过：' + passed + ' 项断言。');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
