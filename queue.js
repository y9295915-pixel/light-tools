/* queue.js — 排队论与服务能力计算（15 项，cat=math，id=queue-*）
   依赖全局 calc(id, cat, 名称, 参数说明, 默认参数, fn)；独立运行 `node queue.js` 执行内置自测。
   模型：M/M/1、M/M/c、M/M/1/K、M/M/c/K、Erlang B/C、M/G/1（P-K 公式）、
   有限源维修 M/M/1//N、M/G/∞ 与基于利用率/等待概率的容量规划。
   注：computing.js 已有 comp-util / comp-mmq-wait / comp-little 三个单项；本模块 M/M/1 给出综合稳态指标，不重复注册。 */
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
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + ' 必须是有限数字');
    return x;
  }

  function pos(x, label) {
    fin(x, label);
    if (!(x > 0)) fail(label + ' 必须大于 0');
    return x;
  }

  function nonneg(x, label) {
    fin(x, label);
    if (!(x >= 0)) fail(label + ' 不能为负');
    return x;
  }

  function integer(x, label, min, max) {
    fin(x, label);
    if (!Number.isSafeInteger(x) || x < min || x > max) {
      fail(label + ' 必须是 ' + min + '–' + max + ' 的整数');
    }
    return x;
  }

  function pct(x, label) {
    fin(x, label);
    if (!(x >= 0 && x <= 100)) fail(label + ' 必须在 0% 至 100% 之间');
    return x;
  }

  function fmt(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (Object.is(x, -0)) x = 0;
    return String(Number(x.toPrecision(12)));
  }

  /* Erlang C：M/M/c 到达需等待概率（a=λ/μ，c 台，要求 a<c）。
     权重 w_n=a^n/n! 取对数后做 log-sum-exp，避免大 c 时阶乘/幂溢出。 */
  function erlangC(a, c) {
    if (a === 0) return { rho: 0, P0: 1, Pwait: 0 };
    const rho = a / c;
    const oneMinus = 1 - rho;
    if (!(oneMinus > 0)) fail('利用率过于接近 1，无法稳定计算');
    const lna = Math.log(a);
    const logs = new Array(c + 1);
    logs[0] = 0;
    let lw = 0, max = 0;
    for (let n = 1; n <= c; n++) {
      lw += lna - Math.log(n);
      logs[n] = lw;
      if (lw > max) max = lw;
    }
    let S0 = 0;
    for (let n = 0; n < c; n++) S0 += Math.exp(logs[n] - max);
    const Wc = Math.exp(logs[c] - max);
    const tailFactor = Wc / oneMinus;
    const denom = S0 + tailFactor;
    const Pwait = Math.min(1, Math.max(0, tailFactor / denom));
    const P0 = Math.exp(-max) / denom;
    return { rho, P0, Pwait };
  }

  /* M/M/c 稳态指标；c=1 即 M/M/1。 */
  function mmcMetrics(lambda, mu, c) {
    if (lambda === 0) return { rho: 0, P0: 1, Pwait: 0, Lq: 0, L: 0, Wq: 0, W: 1 / mu };
    const a = lambda / mu;
    if (!(a < c)) fail('到达率必须小于总服务能力 c×μ（ρ<1），否则队列不稳定');
    const e = erlangC(a, c);
    const Lq = e.Pwait * e.rho / (1 - e.rho);
    const Wq = Lq / lambda;
    const W = Wq + 1 / mu;
    return { rho: e.rho, P0: e.P0, Pwait: e.Pwait, Lq, L: lambda * W, Wq, W };
  }

  function mmcText(m) {
    return 'ρ = ' + fmt(m.rho) + '，P0 = ' + fmt(m.P0) + '，P(等待) = ' + fmt(m.Pwait) +
      '，L = ' + fmt(m.L) + ' 人，Lq = ' + fmt(m.Lq) + ' 人，W = ' + fmt(m.W) + ' h，Wq = ' + fmt(m.Wq) + ' h';
  }

  /* Erlang B 递推：B_k = 1 / (1 + k / (a·B_{k-1}))，B_0 = 1；对极大 a 也不会出现 Inf/Inf。 */
  function erlangB(a, c) {
    let B = 1;
    for (let k = 1; k <= c; k++) B = 1 / (1 + k / (a * B));
    return B;
  }

  /* M/M/c/K 有限容量（K≥c）：P_n = P0·a^n/n! (n≤c)，P_n = P0·a^n/(c!·c^(n-c)) (c<n≤K)。
     对数权重两遍扫描 + max 归一化，K 可达 100000。 */
  function mmck(a, c, K) {
    if (!(a > 0) || !Number.isFinite(a)) fail('到达率与服务率之比 λ/μ 超出可计算范围');
    const lna = Math.log(a);
    let lw = 0, max = 0;
    for (let n = 1; n <= K; n++) {
      lw += lna - Math.log(n <= c ? n : c);
      if (lw > max) max = lw;
    }
    let S = Math.exp(-max), S1 = 0, Sq = 0, busy = 0;
    lw = 0;
    for (let n = 1; n <= K; n++) {
      lw += lna - Math.log(n <= c ? n : c);
      const w = Math.exp(lw - max);
      S += w;
      S1 += n * w;
      if (n > c) Sq += (n - c) * w;
      busy += Math.min(n,c) * w;
    }
    return {
      P0: Math.exp(-max) / S,
      PK: Math.exp(lw - max) / S,
      busy: busy / S,
      L: S1 / S,
      Lq: Sq / S
    };
  }

  function finiteCapacityText(lambda, mu, c, K) {
    if (lambda === 0) {
      return 'P0 = 1，阻塞率 = 0，L = 0 人，Lq = 0 人，λ_eff = 0 单/h，W = ' + fmt(1/mu) + ' h（零负荷极限），Wq = 0 h';
    }
    const r = mmck(lambda / mu, c, K);
    const lambdaEff = mu * r.busy;
    return 'P0 = ' + fmt(r.P0) + '，阻塞率 = ' + fmt(r.PK) + '，L = ' + fmt(r.L) + ' 人，Lq = ' + fmt(r.Lq) +
      ' 人，λ_eff = ' + fmt(lambdaEff) + ' 单/h，W = ' + fmt(r.L / lambdaEff) + ' h，Wq = ' + fmt(r.Lq / lambdaEff) + ' h';
  }

  /* 泊松分布上尾 P(N>c)，均值 L；c≥L 时直接加右尾，c<L 时用 1−CDF 且用 expm1 保精度。 */
  function poissonTail(L, c) {
    if (!(L > 0)) return 0;
    if (c >= L) {
      const n0 = c + 1;
      let logFact = 0;
      for (let k = 2; k <= n0; k++) logFact += Math.log(k);
      const logFirst = -L + n0 * Math.log(L) - logFact;
      if (logFirst < -745) return 0;
      let term = Math.exp(logFirst), sum = term, n = n0;
      for (let steps = 0; steps < 1000000; steps++) {
        n++;
        term *= L / n;
        sum += term;
        if (term <= sum * 1e-17) break;
      }
      return Math.min(1, Math.max(0, sum));
    }
    const lnL = Math.log(L);
    let lw = 0, max = 0, S = 1;
    for (let n = 1; n <= c; n++) {
      lw += lnL - Math.log(n);
      if (lw > max) { S = S * Math.exp(max - lw) + 1; max = lw; }
      else S += Math.exp(lw - max);
    }
    const lnCdf = max - L + Math.log(S);
    if (lnCdf >= 0) return 0;
    return Math.min(1, Math.max(0, -Math.expm1(lnCdf)));
  }

  /* ---------- M/M/1 与 M/M/c 开排队模型 ---------- */

  calc('queue-mm1-metrics', 'math', 'M/M/1 稳态指标',
    '计算 M/M/1 的 ρ、P0、P(等待)、L、Lq、W、Wq；参数：到达率 λ(人/h), 服务率 μ(人/h)。假设：泊松到达、单服务台指数服务、FIFO、无限等待空间且达到稳态；公式 ρ=λ/μ，L=ρ/(1−ρ)，W=1/(μ−λ)，P(等待)=ρ；范围：λ≥0，μ>0，且 λ<μ（ρ<1）；L、Lq 单位为 人，W、Wq 单位为 h。',
    '8,10', (lambda, mu) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '服务率 μ');
      return mmcText(mmcMetrics(lambda, mu, 1));
    });

  calc('queue-mm1-prob', 'math', 'M/M/1 队长分布概率',
    '计算 M/M/1 稳态队长 N 的分布；参数：到达率 λ(人/h), 服务率 μ(人/h), 队长 k(人)。假设：泊松到达、指数服务、FIFO、无限容量且稳态；公式 ρ=λ/μ，P(N=k)=(1−ρ)ρ^k，P(N≥k)=ρ^k；范围：λ≥0，μ>0，λ<μ，k 为 0–100000 的整数。',
    '8,10,3', (lambda, mu, k) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '服务率 μ');
      if (!(lambda < mu)) fail('到达率必须小于总服务能力 c×μ（ρ<1），否则队列不稳定');
      integer(k, '队长 k', 0, 100000);
      const rho = lambda / mu;
      const tail = Math.pow(rho, k);
      return 'ρ = ' + fmt(rho) + '，P(N=k) = ' + fmt((1 - rho) * tail) + '，P(N≥k) = ' + fmt(tail);
    });

  calc('queue-wait-timeout', 'math', 'M/M/c 等待超时概率',
    '计算 M/M/c 顾客需要排队以及等待超过时限 t 的概率；参数：到达率 λ(人/h), 单台服务率 μ(人/h), 服务台数 c(台), 时限 t(min)。假设：泊松到达、指数服务、FIFO、无限等待空间且稳态；公式 P(等待>t)=P(等待)·e^(−(cμ−λ)t/60)，按时率=1−P(等待>t)；范围：λ≥0，μ>0，c 为 1–2000 的整数，λ<cμ（ρ<1），t≥0；概率输出为 0–1 小数。',
    '6,4,2,30', (lambda, mu, c, t) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '单台服务率 μ');
      integer(c, '服务台数 c', 1, 2000);
      nonneg(t, '时限 t');
      const a = lambda / mu;
      if (!(a < c)) fail('到达率必须小于总服务能力 c×μ（ρ<1），否则队列不稳定');
      const e = erlangC(a, c);
      const net = Math.max(0, c * mu - lambda);
      const over = e.Pwait * (t === 0 ? 1 : Math.exp(-net * t / 60));
      return 'P(等待) = ' + fmt(e.Pwait) + '，P(等待>t) = ' + fmt(over) + '，按时率 = ' + fmt(1 - over);
    });

  calc('queue-erlang-c', 'math', 'M/M/c 等待概率（Erlang C）',
    '计算 M/M/c 的 Erlang C 等待概率；参数：到达率 λ(人/h), 单台服务率 μ(人/h), 服务台数 c(台)。假设：泊松到达、c 台并行同速指数服务、FIFO、无限等待空间且稳态；返回 ρ、空闲概率 P0、到达需等待概率 P(等待) 与 P(立即服务)=1−P(等待)；范围：λ≥0，μ>0，c 为 1–2000 的整数，λ<cμ（ρ<1）；c=1 时 P(等待)=ρ。',
    '8,5,2', (lambda, mu, c) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '单台服务率 μ');
      integer(c, '服务台数 c', 1, 2000);
      const a = lambda / mu;
      if (!(a < c)) fail('到达率必须小于总服务能力 c×μ（ρ<1），否则队列不稳定');
      const e = erlangC(a, c);
      return 'ρ = ' + fmt(e.rho) + '，P0 = ' + fmt(e.P0) + '，P(等待) = ' + fmt(e.Pwait) +
        '，P(立即服务) = ' + fmt(1 - e.Pwait);
    });

  calc('queue-mmc-metrics', 'math', 'M/M/c 稳态指标',
    '计算 M/M/c 稳态指标；参数：到达率 λ(人/h), 单台服务率 μ(人/h), 服务台数 c(台)。假设：泊松到达、c 台并行同速指数服务、FIFO、无限等待空间且稳态；返回 ρ、P0、P(等待)、Lq、L、Wq、W，其中 Lq=P(等待)·ρ/(1−ρ)，Wq=Lq/λ，W=Wq+1/μ，L=λW；范围：λ≥0，μ>0，c 为 1–2000 的整数，λ<cμ（ρ<1）；L、Lq 单位为 人，W、Wq 单位为 h。',
    '8,5,2', (lambda, mu, c) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '单台服务率 μ');
      integer(c, '服务台数 c', 1, 2000);
      const a = lambda / mu;
      if (!(a < c)) fail('到达率必须小于总服务能力 c×μ（ρ<1），否则队列不稳定');
      return mmcText(mmcMetrics(lambda, mu, c));
    });

  /* ---------- 有限容量排队模型 ---------- */

  calc('queue-mm1k', 'math', 'M/M/1/K 有限容量指标',
    '计算 M/M/1/K 有限容量稳态指标；参数：到达率 λ(单/h), 服务率 μ(单/h), 系统容量 K(单，含正在服务)。假设：泊松到达、单服务台指数服务、FIFO、系统满时新到顾客被拒绝（丢失制）、到达率不受状态影响且达到稳态；输出 P0、阻塞率 P_K、L、Lq、有效到达率 λ_eff=λ(1−P_K)、W=L/λ_eff、Wq=Lq/λ_eff；范围：λ≥0，μ>0，K 为 1–100000 的整数；λ≥μ 时仍可计算，但阻塞率显著升高。',
    '4,5,3', (lambda, mu, K) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '服务率 μ');
      integer(K, '系统容量 K', 1, 100000);
      return finiteCapacityText(lambda, mu, 1, K);
    });

  calc('queue-mmck', 'math', 'M/M/c/K 有限容量指标',
    '计算 M/M/c/K 有限容量稳态指标；参数：到达率 λ(单/h), 单台服务率 μ(单/h), 服务台数 c(台), 系统容量 K(单，含正在服务)。假设：泊松到达、c 台并行同速指数服务、FIFO、系统满时新到被拒绝、达到稳态；输出 P0、阻塞率 P_K、L、Lq、有效到达率 λ_eff=λ(1−P_K)、W=L/λ_eff、Wq=Lq/λ_eff；范围：λ≥0，μ>0，c、K 为 1–100000 的整数且 c≤K；c=K 时退化为 Erlang B 损失制。',
    '8,5,2,5', (lambda, mu, c, K) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '单台服务率 μ');
      integer(c, '服务台数 c', 1, 100000);
      integer(K, '系统容量 K', 1, 100000);
      if (c > K) fail('服务台数 c 不能超过系统容量 K');
      return finiteCapacityText(lambda, mu, c, K);
    });

  calc('queue-erlang-b', 'math', 'Erlang B 呼损率',
    '计算 M/M/c/c 损失制系统的 Erlang B 阻塞率；参数：到达率 λ(次/h), 单线服务率 μ(次/h), 线路数 c(条)。假设：泊松到达、指数服务、c 条并行线路且无等待队列，占线时呼叫立即损失；公式 B=(a^c/c!)/Σ(n=0..c)a^n/n!，a=λ/μ；输出负载 a、阻塞率 B 与承载负载 a(1−B)；范围：λ≥0，μ>0，c 为 1–2000 的整数；a、B 单位分别为 Erlang、无量纲。',
    '6,2,4', (lambda, mu, c) => {
      nonneg(lambda, '到达率 λ');
      pos(mu, '单线服务率 μ');
      integer(c, '线路数 c', 1, 2000);
      const a = lambda / mu;
      if (lambda === 0) return '负载 a = 0 Erlang，阻塞率 B = 0，承载负载 = 0 Erlang';
      if (!Number.isFinite(a)) fail('负载 a = λ/μ 超出可计算范围');
      const B = erlangB(a, c);
      return '负载 a = ' + fmt(a) + ' Erlang，阻塞率 B = ' + fmt(B) + '，承载负载 = ' + fmt(a * (1 - B)) + ' Erlang';
    });

  /* ---------- 一般服务时间与有限源模型 ---------- */

  calc('queue-mg1', 'math', 'M/G/1 稳态指标（P-K 公式）',
    '用 Pollaczek–Khinchine 公式计算 M/G/1 稳态指标；参数：到达率 λ(人/h), 平均服务时长 Ts(min/人), 服务时间变异系数 Cv=标准差/均值(无量纲)。假设：泊松到达、单服务台、服务时间独立同分布且一、二阶矩有限、FIFO、无限等待空间且稳态；公式 ρ=λTs/60，Wq=ρ·(Ts/60)·(1+Cv²)/[2(1−ρ)]，W=Wq+Ts/60，Lq=λWq，L=λW；范围：λ≥0，Ts>0，Cv 在 0–1000 之间，ρ<1；Cv=1 为 M/M/1，Cv=0 为 M/D/1。',
    '6,6,1', (lambda, Ts, cv) => {
      nonneg(lambda, '到达率 λ');
      pos(Ts, '平均服务时长 Ts');
      fin(cv, '变异系数 Cv');
      if (!(cv >= 0 && cv <= 1000)) fail('变异系数 Cv 必须在 0–1000 之间');
      const s = Ts / 60, rho = lambda * s;
      if (!(rho < 1)) fail('利用率 ρ = λ×Ts/60 必须小于 1，否则队列不稳定');
      const Wq = rho * s * (1 + cv * cv) / (2 * (1 - rho));
      const W = Wq + s;
      return 'ρ = ' + fmt(rho) + '，Wq = ' + fmt(Wq) + ' h，W = ' + fmt(W) + ' h，Lq = ' + fmt(lambda * Wq) +
        ' 人，L = ' + fmt(lambda * W) + ' 人';
    });

  calc('queue-repairman', 'math', '有限源维修模型指标',
    '计算单修理工有限源维修模型 M/M/1//N；参数：机器总数 N(台), 单台故障率 λ(次/h), 修理工修复率 μ(次/h)。假设：每台运行机器独立以率 λ 故障，故障机排队等待唯一修理工，修复时间服从指数分布（率 μ），修复后恢复如新并立即投运，达到稳态；状态概率 P_n∝N!/(N−n)!·(λ/μ)^n；输出 P0、故障机数 L、待修数 Lq、有效故障率 λ_eff=λ(N−L)、停机时间 W=L/λ_eff、等待时间 Wq=Lq/λ_eff 与运行可用率 (1−L/N)×100%；范围：N 为 1–1000 的整数，λ≥0，μ>0；λ≥μ 时也可计算。',
    '5,0.1,0.5', (N, lambda, mu) => {
      integer(N, '机器总数 N', 1, 1000);
      nonneg(lambda, '单台故障率 λ');
      pos(mu, '修复率 μ');
      if (lambda === 0) return 'P0 = 1，L = 0 台，Lq = 0 台，λ_eff = 0 次/h，Wq = 0 h，W = ' + fmt(1/mu) + ' h（零负荷极限），可用率 = 100%';
      const a = lambda / mu;
      if (!(a > 0) || !Number.isFinite(a)) fail('故障率与修复率之比 λ/μ 超出可计算范围');
      const lna = Math.log(a);
      const logs = new Array(N + 1);
      logs[0] = 0;
      let lw = 0, max = 0;
      for (let n = 1; n <= N; n++) {
        lw += Math.log(N - n + 1) + lna;
        logs[n] = lw;
        if (lw > max) max = lw;
      }
      let S = 0, S1 = 0, busy = 0, waiting = 0;
      for (let n = 0; n <= N; n++) {
        const w = Math.exp(logs[n] - max);
        if (n) { busy += w; waiting += (n-1)*w; }
        S += w;
        S1 += n * w;
      }
      const P0 = Math.exp(-max) / S;
      const L = S1 / S;
      const Lq = waiting / S;
      const lambdaEff = mu * (busy / S);
      return 'P0 = ' + fmt(P0) + '，L = ' + fmt(L) + ' 台，Lq = ' + fmt(Lq) + ' 台，λ_eff = ' + fmt(lambdaEff) +
        ' 次/h，Wq = ' + fmt(Lq / lambdaEff) + ' h，W = ' + fmt(L / lambdaEff) + ' h，可用率 = ' + fmt((1 - L / N) * 100) + '%';
    });

  /* ---------- 服务能力规划 ---------- */

  calc('queue-staff-erlangc', 'math', '按等待概率规划服务台数',
    '在给定 Erlang C 等待概率目标下求最少服务台数；参数：到达率 λ(人/h), 单台服务率 μ(人/h), 目标等待概率上限 p(%)。假设：M/M/c 泊松到达、指数服务、FIFO、无限等待空间且稳态；从满足 ρ<1 的最小整数台数起，搜索首个 P(等待)≤p% 的 c；范围：λ>0，μ>0，0<p≤100，负载 a=λ/μ<2000，c 最多搜索到 2000 台，超限报错；概率输出括号内为百分数。',
    '30,4,20', (lambda, mu, target) => {
      pos(lambda, '到达率 λ');
      pos(mu, '单台服务率 μ');
      pct(target, '目标等待概率 p');
      if (!(target > 0)) fail('目标等待概率 p 必须大于 0% 且不超过 100%');
      const a = lambda / mu;
      if (!Number.isFinite(a)) fail('负载 a = λ/μ 超出可计算范围');
      if (!(a < 2000)) fail('负载 a = λ/μ 必须小于 2000，请增加服务率或拆分为多队列');
      const minC = Math.floor(a) + 1;
      let found = 0, e = null;
      for (let c = minC; c <= 2000; c++) {
        const x = erlangC(a, c);
        if (x.Pwait * 100 <= target * (1 + 1e-12) + 1e-15) { found = c; e = x; break; }
      }
      if (!found) fail('在 2000 台以内无法达到目标等待概率，请放宽目标或增加单台服务率 μ');
      const Wq = e.Pwait * e.rho / ((1 - e.rho) * lambda);
      return '最少服务台数 = ' + found + ' 台，ρ = ' + fmt(e.rho) + '，P(等待) = ' + fmt(e.Pwait) +
        '（' + fmt(e.Pwait * 100) + '%），Wq = ' + fmt(Wq) + ' h';
    });

  calc('queue-staff-erlangb', 'math', '按呼损率规划线路数',
    '在给定呼损率目标下用 Erlang B 求最少线路数；参数：到达率 λ(次/h), 单线服务率 μ(次/h), 目标阻塞率上限 p(%)。假设：M/M/c/c 损失制，泊松到达、指数服务、无等待队列，占线时呼叫立即损失；从 c=1 起搜索首个阻塞率 B(c,a)≤p% 的线路数 c；范围：λ>0，μ>0，0<p≤100，最多搜索 2000 条线路，超限报错；概率输出括号内为百分数。',
    '30,2,5', (lambda, mu, target) => {
      pos(lambda, '到达率 λ');
      pos(mu, '单线服务率 μ');
      pct(target, '目标阻塞率 p');
      if (!(target > 0)) fail('目标阻塞率 p 必须大于 0% 且不超过 100%');
      const a = lambda / mu;
      if (!Number.isFinite(a)) fail('负载 a = λ/μ 超出可计算范围');
      let B = 1, found = 0;
      for (let c = 1; c <= 2000; c++) {
        B = 1 / (1 + c / (a * B));
        if (B * 100 <= target * (1 + 1e-12) + 1e-15) { found = c; break; }
      }
      if (!found) fail('在 2000 条线路内无法达到目标呼损率，请放宽目标或提高单线服务率 μ');
      return '最少线路数 = ' + found + ' 条，阻塞率 B = ' + fmt(B) + '（' + fmt(B * 100) + '%），承载负载 = ' +
        fmt(a * (1 - B)) + ' Erlang';
    });

  calc('queue-capacity', 'math', '服务能力估算（台数×利用率）',
    '按目标利用率估算服务能力；参数：服务台数 c(台), 单客平均服务时长 Ts(min/单), 目标利用率 ρ(%)。假设：稳态下 λ=c×ρ×μ 且单台服务率 μ=60/Ts，按满负荷折算 8 h 班次，不含开闭店瞬时与随机排队余量；范围：c 为 1–10000 的整数，Ts>0，0<ρ≤100；100% 为理论上限，随机到达下应留余量。',
    '5,12,80', (c, Ts, util) => {
      integer(c, '服务台数 c', 1, 10000);
      pos(Ts, '平均服务时长 Ts');
      pct(util, '目标利用率 ρ');
      if (!(util > 0)) fail('目标利用率 ρ 必须大于 0% 且不超过 100%');
      const mu = 60 / Ts;
      const lambdaMax = c * mu * util / 100;
      return '单台服务率 = ' + fmt(mu) + ' 单/h，最大可持续到达率 = ' + fmt(lambdaMax) +
        ' 单/h，每 8 h 班次处理量 = ' + fmt(lambdaMax * 8) + ' 单';
    });

  calc('queue-staff-util', 'math', '按目标利用率规划台数',
    '按目标利用率求最少服务台数；参数：到达率 λ(单/h), 单客平均服务时长 Ts(min/单), 目标利用率 ρ(%)。假设：稳态业务负载 a=λ×Ts/60(Erlang)，取 c=⌈a/(ρ/100)⌉ 使实际利用率不超过目标；范围：λ>0，Ts>0，0<ρ≤100，所需台数不超过 10000 台；仅按平均负载定员，不含随机波动余量。',
    '18,12,80', (lambda, Ts, util) => {
      pos(lambda, '到达率 λ');
      pos(Ts, '平均服务时长 Ts');
      pct(util, '目标利用率 ρ');
      if (!(util > 0)) fail('目标利用率 ρ 必须大于 0% 且不超过 100%');
      const load = lambda * Ts / 60;
      if (!Number.isFinite(load)) fail('业务负载 λ×Ts/60 超出可计算范围');
      const raw = load * 100 / util;
      const c = Math.ceil(raw - 1e-12 * Math.max(1, raw));
      if (!(c >= 1) || c > 10000) fail('所需服务台数超过 10000 台，请提高目标利用率或单台服务率');
      return '所需最少台数 = ' + c + ' 台，实际利用率 = ' + fmt(load / c * 100) + '%，实际服务能力 = ' +
        fmt(c * 60 / Ts) + ' 单/h';
    });

  calc('queue-concurrency', 'math', 'M/G/∞ 并发容量与超限概率',
    '用 M/G/∞ 模型估算平均并发数与并发超限概率；参数：到达率 λ(次/h), 平均服务时长 Ts(min/次), 并发上限 c(个)。假设：泊松到达、服务台无限（无排队）、服务时间独立同分布且均值有限，稳态并发数 N 服从均值 L=λ×Ts/60 的泊松分布（对服务时间分布不敏感）；输出 L 与 P(N>c)；范围：λ≥0，Ts>0，c 为 0–100000 的整数。',
    '120,3,8', (lambda, Ts, c) => {
      nonneg(lambda, '到达率 λ');
      pos(Ts, '平均服务时长 Ts');
      integer(c, '并发上限 c', 0, 100000);
      const L = lambda * Ts / 60;
      if (!Number.isFinite(L)) fail('平均并发 λ×Ts/60 超出可计算范围');
      return '平均并发 L = ' + fmt(L) + ' 个，P(并发>c) = ' + fmt(poissonTail(L, c));
    });

  /* ---------- 内置自测（node queue.js） ---------- */
  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, msg) => { if (ok) passed++; else { failed++; console.error('失败：' + msg); } };
    const by = {};
    entries.forEach(e => { if (!by[e.id]) by[e.id] = e; });

    check(entries.length === 15, '应注册 15 个工具，实际 ' + entries.length);
    check(new Set(entries.map(e => e.id)).size === entries.length, '工具 id 应唯一');
    check(new Set(entries.map(e => e.name)).size === entries.length, '工具名称应唯一');
    const expectedIds = ['queue-mm1-metrics', 'queue-mm1-prob', 'queue-wait-timeout', 'queue-erlang-c',
      'queue-mmc-metrics', 'queue-mm1k', 'queue-mmck', 'queue-erlang-b', 'queue-mg1', 'queue-repairman',
      'queue-staff-erlangc', 'queue-staff-erlangb', 'queue-capacity', 'queue-staff-util', 'queue-concurrency'];
    check(expectedIds.every(id => by[id]), '15 个 queue- 工具集合应完整');

    entries.forEach(e => {
      check(/^queue-/.test(e.id) && e.cat === 'math', e.id + ' 前缀/分类');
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
    const field = (s, label) => {
      const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = s.match(new RegExp(esc + ' = ([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?)', 'i'));
      if (!m) throw Error('未找到字段 ' + label + '：' + s);
      return Number(m[1]);
    };
    const near = (id, args, label, expected, tol) => {
      try {
        const actual = field(run(id, args), label);
        const eps = tol === undefined ? 1e-9 : tol;
        check(Number.isFinite(actual) && Math.abs(actual - expected) <= eps * Math.max(1, Math.abs(expected)),
          id + ' ' + JSON.stringify(args) + ' 的 ' + label + ' 期望 ' + expected + '，实际 ' + actual);
      } catch (err) {
        check(false, id + ' ' + JSON.stringify(args) + ' 校验异常：' + err.message);
      }
    };
    const throws = (id, args, re) => {
      try {
        run(id, args);
        check(false, id + ' ' + JSON.stringify(args) + ' 应报错');
      } catch (err) {
        check(err instanceof Error && re.test(err.message),
          id + ' 错误信息期望 ' + re + '，实际 ' + (err && err.message));
      }
    };

    /* M/M/1 稳态指标 */
    near('queue-mm1-metrics', [8, 10], 'ρ', 0.8);
    near('queue-mm1-metrics', [8, 10], 'P0', 0.2);
    near('queue-mm1-metrics', [8, 10], 'P(等待)', 0.8);
    near('queue-mm1-metrics', [8, 10], 'L', 4);
    near('queue-mm1-metrics', [8, 10], 'Lq', 3.2);
    near('queue-mm1-metrics', [8, 10], 'W', 0.5);
    near('queue-mm1-metrics', [8, 10], 'Wq', 0.4);
    near('queue-mm1-metrics', [0, 10], 'P0', 1);
    near('queue-mm1-metrics', [0, 10], 'W', 0.1);
    near('queue-mm1-metrics', [0, 10], 'Wq', 0);

    /* M/M/1 队长分布 */
    near('queue-mm1-prob', [8, 10, 3], 'P(N=k)', 0.1024);
    near('queue-mm1-prob', [8, 10, 3], 'P(N≥k)', 0.512);
    near('queue-mm1-prob', [8, 10, 0], 'P(N=k)', 0.2);
    near('queue-mm1-prob', [8, 10, 0], 'P(N≥k)', 1);
    near('queue-mm1-prob', [0, 10, 0], 'P(N=k)', 1);
    near('queue-mm1-prob', [0, 10, 5], 'P(N≥k)', 0);

    /* 等待超时概率 */
    const pw62 = 9 / 14;
    near('queue-wait-timeout', [6, 4, 2, 30], 'P(等待)', pw62);
    near('queue-wait-timeout', [6, 4, 2, 30], 'P(等待>t)', pw62 * Math.exp(-1));
    near('queue-wait-timeout', [6, 4, 2, 30], '按时率', 1 - pw62 * Math.exp(-1));
    near('queue-wait-timeout', [6, 4, 2, 0], 'P(等待>t)', pw62);
    near('queue-wait-timeout', [8, 10, 1, 30], 'P(等待>t)', 0.8 * Math.exp(-1));
    near('queue-wait-timeout', [8, 10, 1, 30], '按时率', 1 - 0.8 * Math.exp(-1));
    near('queue-wait-timeout', [0, 4, 2, 30], 'P(等待>t)', 0);
    near('queue-wait-timeout', [0, 4, 2, 30], '按时率', 1);

    /* Erlang C */
    near('queue-erlang-c', [8, 10, 1], 'P(等待)', 0.8);
    near('queue-erlang-c', [8, 10, 1], 'P0', 0.2);
    near('queue-erlang-c', [8, 5, 2], 'ρ', 0.8);
    near('queue-erlang-c', [8, 5, 2], 'P0', 1 / 9);
    near('queue-erlang-c', [8, 5, 2], 'P(等待)', 6.4 / 9);
    near('queue-erlang-c', [8, 5, 2], 'P(立即服务)', 2.6 / 9);
    near('queue-erlang-c', [0, 5, 2], 'P0', 1);
    near('queue-erlang-c', [0, 5, 2], 'P(等待)', 0);

    /* M/M/c 稳态指标 */
    near('queue-mmc-metrics', [8, 5, 2], 'ρ', 0.8);
    near('queue-mmc-metrics', [8, 5, 2], 'P0', 1 / 9);
    near('queue-mmc-metrics', [8, 5, 2], 'P(等待)', 6.4 / 9);
    near('queue-mmc-metrics', [8, 5, 2], 'Lq', 2.8444444444444446);
    near('queue-mmc-metrics', [8, 5, 2], 'L', 4.444444444444445);
    near('queue-mmc-metrics', [8, 5, 2], 'Wq', 0.35555555555555557);
    near('queue-mmc-metrics', [8, 5, 2], 'W', 0.5555555555555556);
    near('queue-mmc-metrics', [8, 10, 1], 'L', 4);
    near('queue-mmc-metrics', [8, 10, 1], 'Wq', 0.4);
    near('queue-mmc-metrics', [0, 5, 2], 'P0', 1);
    near('queue-mmc-metrics', [0, 5, 2], 'W', 0.2);

    /* M/M/1/K */
    near('queue-mm1k', [4, 5, 3], 'P0', 0.3387533875338753);
    near('queue-mm1k', [4, 5, 3], '阻塞率', 0.1734417344173442);
    near('queue-mm1k', [4, 5, 3], 'L', 1.2249322493224932);
    near('queue-mm1k', [4, 5, 3], 'Lq', 0.5636856368563685);
    near('queue-mm1k', [4, 5, 3], 'λ_eff', 3.306233062330623);
    near('queue-mm1k', [4, 5, 3], 'W', 0.3704918032786885);
    near('queue-mm1k', [4, 5, 3], 'Wq', 0.17049180327868851);
    near('queue-mm1k', [10, 5, 2], 'P0', 1 / 7);
    near('queue-mm1k', [10, 5, 2], '阻塞率', 4 / 7);
    near('queue-mm1k', [10, 5, 2], 'L', 10 / 7);
    near('queue-mm1k', [10, 5, 2], 'Lq', 4 / 7);
    near('queue-mm1k', [10, 5, 2], 'λ_eff', 30 / 7);
    near('queue-mm1k', [10, 5, 2], 'W', 1 / 3);
    near('queue-mm1k', [10, 5, 2], 'Wq', 2 / 15);
    near('queue-mm1k', [0, 5, 3], 'P0', 1);
    near('queue-mm1k', [0, 5, 3], '阻塞率', 0);
    near('queue-mm1k', [0, 5, 3], 'L', 0);

    /* M/M/c/K */
    near('queue-mmck', [8, 5, 2, 5], 'P0', 0.15677519690964728);
    near('queue-mmck', [8, 5, 2, 5], '阻塞率', 0.10274419304670647);
    near('queue-mmck', [8, 5, 2, 5], 'L', 2.1612401545176345);
    near('queue-mmck', [8, 5, 2, 5], 'Lq', 0.7256308633923645);
    near('queue-mmck', [8, 5, 2, 5], 'λ_eff', 7.178046455626348);
    near('queue-mmck', [8, 5, 2, 5], 'W', 0.301090299133352);
    near('queue-mmck', [8, 5, 2, 5], 'Wq', 0.10109029913335198);
    near('queue-mmck', [8, 5, 2, 2], 'P0', 1 / 3.88);
    near('queue-mmck', [8, 5, 2, 2], '阻塞率', 1.28 / 3.88);
    near('queue-mmck', [8, 5, 2, 2], 'Lq', 0);
    near('queue-mmck', [8, 5, 2, 2], 'W', 0.2);
    near('queue-mmck', [8, 5, 2, 2], 'λ_eff', 8 * (1 - 1.28 / 3.88));
    near('queue-mmck', [0, 5, 2, 5], 'P0', 1);
    near('queue-mmck', [0, 5, 2, 5], '阻塞率', 0);

    /* Erlang B */
    near('queue-erlang-b', [6, 2, 4], '负载 a', 3);
    near('queue-erlang-b', [6, 2, 4], '阻塞率 B', 0.20610687022900764);
    near('queue-erlang-b', [6, 2, 4], '承载负载', 2.381679389312977);
    near('queue-erlang-b', [6, 2, 1], '阻塞率 B', 0.75);
    near('queue-erlang-b', [6, 2, 1], '承载负载', 0.75);
    near('queue-erlang-b', [0, 2, 4], '阻塞率 B', 0);
    near('queue-erlang-b', [0, 2, 4], '承载负载', 0);

    /* M/G/1（P-K） */
    near('queue-mg1', [6, 6, 1], 'ρ', 0.6);
    near('queue-mg1', [6, 6, 1], 'Wq', 0.15);
    near('queue-mg1', [6, 6, 1], 'W', 0.25);
    near('queue-mg1', [6, 6, 1], 'Lq', 0.9);
    near('queue-mg1', [6, 6, 1], 'L', 1.5);
    near('queue-mg1', [6, 6, 0], 'Wq', 0.075);
    near('queue-mg1', [6, 6, 0], 'W', 0.175);
    near('queue-mg1', [6, 6, 0], 'Lq', 0.45);
    near('queue-mg1', [6, 6, 0], 'L', 1.05);
    near('queue-mg1', [0, 6, 1], 'ρ', 0);
    near('queue-mg1', [0, 6, 1], 'W', 0.1);

    /* 有限源维修模型 */
    near('queue-repairman', [5, 0.1, 0.5], 'P0', 0.28486782133090244);
    near('queue-repairman', [5, 0.1, 0.5], 'L', 1.4243391066545121);
    near('queue-repairman', [5, 0.1, 0.5], 'Lq', 0.7092069279854145);
    near('queue-repairman', [5, 0.1, 0.5], 'λ_eff', 0.3575660893345488);
    near('queue-repairman', [5, 0.1, 0.5], 'Wq', 1.9834289356277874);
    near('queue-repairman', [5, 0.1, 0.5], 'W', 3.9834289356277877);
    near('queue-repairman', [5, 0.1, 0.5], '可用率', 71.51321786690976);
    near('queue-repairman', [1, 1, 2], 'P0', 2 / 3);
    near('queue-repairman', [1, 1, 2], 'L', 1 / 3);
    near('queue-repairman', [1, 1, 2], 'Lq', 0);
    near('queue-repairman', [1, 1, 2], 'W', 0.5);
    near('queue-repairman', [5, 0, 0.5], 'P0', 1);
    near('queue-repairman', [5, 0, 0.5], '可用率', 100);

    /* 按等待概率规划台数 */
    near('queue-staff-erlangc', [30, 4, 20], '最少服务台数', 11);
    near('queue-staff-erlangc', [30, 4, 20], 'ρ', 0.6818181818181818);
    near('queue-staff-erlangc', [30, 4, 20], 'P(等待)', 0.1758069378824142);
    near('queue-staff-erlangc', [30, 4, 20], 'Wq', 0.01255763842017244);
    near('queue-staff-erlangc', [30, 4, 100], '最少服务台数', 8);
    check(field(run('queue-erlang-c', [30, 4, 10]), 'P(等待)') > 0.2, '10 台应不满足 20% 等待概率目标');

    /* 按呼损率规划线路数 */
    near('queue-staff-erlangb', [30, 2, 5], '最少线路数', 20);
    near('queue-staff-erlangb', [30, 2, 5], '阻塞率 B', 0.045593215589811845);
    near('queue-staff-erlangb', [30, 2, 5], '承载负载', 14.316101766152821);
    check(field(run('queue-erlang-b', [30, 2, 19]), '阻塞率 B') > 0.05, '19 条线应不满足 5% 呼损率目标');

    /* 服务能力与定员 */
    near('queue-capacity', [5, 12, 80], '单台服务率', 5);
    near('queue-capacity', [5, 12, 80], '最大可持续到达率', 20);
    near('queue-capacity', [5, 12, 80], '每 8 h 班次处理量', 160);
    near('queue-capacity', [5, 12, 100], '最大可持续到达率', 25);
    near('queue-staff-util', [18, 12, 80], '所需最少台数', 5);
    near('queue-staff-util', [18, 12, 80], '实际利用率', 72);
    near('queue-staff-util', [18, 12, 80], '实际服务能力', 25);
    near('queue-staff-util', [20, 12, 80], '所需最少台数', 5);
    near('queue-staff-util', [20, 12, 80], '实际利用率', 80);
    near('queue-staff-util', [24, 10, 80], '所需最少台数', 5);
    near('queue-staff-util', [24, 10, 80], '实际利用率', 80);
    near('queue-staff-util', [24, 10, 80], '实际服务能力', 30);

    /* M/G/∞ 并发容量 */
    near('queue-concurrency', [120, 3, 8], '平均并发 L', 6);
    near('queue-concurrency', [120, 3, 8], 'P(并发>c)', 0.15276250601543834);
    near('queue-concurrency', [60, 1, 0], '平均并发 L', 1);
    near('queue-concurrency', [60, 1, 0], 'P(并发>c)', 1 - Math.exp(-1));
    near('queue-concurrency', [0, 3, 8], '平均并发 L', 0);
    near('queue-concurrency', [0, 3, 8], 'P(并发>c)', 0);

    /* 参数校验与边界报错 */
    throws('queue-mm1-metrics', [10, 10], /队列不稳定/);
    throws('queue-mm1-metrics', [-1, 10], /到达率 λ 不能为负/);
    throws('queue-mm1-metrics', [8, 0], /服务率 μ 必须大于 0/);
    throws('queue-mm1-metrics', [8, Infinity], /有限数字/);
    throws('queue-mm1-prob', [8, 10, 1.5], /队长 k 必须是/);
    throws('queue-mm1-prob', [8, 10, -1], /队长 k 必须是/);
    throws('queue-mm1-prob', [8, 10, 100001], /队长 k 必须是/);
    throws('queue-mm1-prob', [10, 10, 2], /队列不稳定/);
    throws('queue-wait-timeout', [6, 4, 2.5, 30], /服务台数 c 必须是/);
    throws('queue-wait-timeout', [6, 4, 0, 30], /服务台数 c 必须是/);
    throws('queue-wait-timeout', [6, 4, 2001, 30], /服务台数 c 必须是/);
    throws('queue-wait-timeout', [10, 4, 2, 30], /队列不稳定/);
    throws('queue-wait-timeout', [6, 4, 2, -1], /时限 t 不能为负/);
    throws('queue-erlang-c', [8, 5, 1], /队列不稳定/);
    throws('queue-erlang-c', [8, 5, 0], /服务台数 c 必须是/);
    throws('queue-erlang-c', [8, 5, 2001], /服务台数 c 必须是/);
    throws('queue-erlang-c', [-1, 5, 2], /到达率 λ 不能为负/);
    throws('queue-erlang-c', [8, 0, 2], /单台服务率 μ 必须大于 0/);
    throws('queue-mmc-metrics', [8, 5, 1], /队列不稳定/);
    throws('queue-mmc-metrics', [8, 5, 2.5], /服务台数 c 必须是/);
    throws('queue-mmc-metrics', [8, 5, 2001], /服务台数 c 必须是/);
    throws('queue-mm1k', [4, 5, 0], /系统容量 K 必须是/);
    throws('queue-mm1k', [4, 5, 100001], /系统容量 K 必须是/);
    throws('queue-mm1k', [4, 5, 2.5], /系统容量 K 必须是/);
    throws('queue-mm1k', [4, 0, 3], /服务率 μ 必须大于 0/);
    throws('queue-mm1k', [-1, 5, 3], /到达率 λ 不能为负/);
    throws('queue-mmck', [8, 5, 3, 2], /服务台数 c 不能超过系统容量 K/);
    throws('queue-mmck', [8, 5, 2, 100001], /系统容量 K 必须是/);
    throws('queue-mmck', [8, 5, 0, 5], /服务台数 c 必须是/);
    throws('queue-mmck', [8, 5, 2, 2.5], /系统容量 K 必须是/);
    throws('queue-erlang-b', [6, 2, 0], /线路数 c 必须是/);
    throws('queue-erlang-b', [6, 2, 2001], /线路数 c 必须是/);
    throws('queue-erlang-b', [6, 0, 2], /单线服务率 μ 必须大于 0/);
    throws('queue-erlang-b', [-1, 2, 2], /到达率 λ 不能为负/);
    throws('queue-mg1', [10, 6, 1], /必须小于 1/);
    throws('queue-mg1', [6, 0, 1], /平均服务时长 Ts 必须大于 0/);
    throws('queue-mg1', [6, 6, -0.1], /变异系数 Cv 必须在 0–1000 之间/);
    throws('queue-mg1', [6, 6, 1001], /变异系数 Cv 必须在 0–1000 之间/);
    throws('queue-mg1', [-1, 6, 1], /到达率 λ 不能为负/);
    throws('queue-repairman', [0, 0.1, 0.5], /机器总数 N 必须是/);
    throws('queue-repairman', [1001, 0.1, 0.5], /机器总数 N 必须是/);
    throws('queue-repairman', [5.5, 0.1, 0.5], /机器总数 N 必须是/);
    throws('queue-repairman', [5, 0.1, 0], /修复率 μ 必须大于 0/);
    throws('queue-repairman', [5, -0.1, 0.5], /单台故障率 λ 不能为负/);
    throws('queue-staff-erlangc', [0, 4, 20], /到达率 λ 必须大于 0/);
    throws('queue-staff-erlangc', [30, 0, 20], /单台服务率 μ 必须大于 0/);
    throws('queue-staff-erlangc', [30, 4, 0], /目标等待概率 p 必须大于 0%/);
    throws('queue-staff-erlangc', [30, 4, 101], /目标等待概率 p 必须在 0% 至 100% 之间/);
    throws('queue-staff-erlangc', [5000, 1, 50], /必须小于 2000/);
    throws('queue-staff-erlangc', [1999, 1, 0.0001], /无法达到目标等待概率/);
    throws('queue-staff-erlangb', [0, 2, 5], /到达率 λ 必须大于 0/);
    throws('queue-staff-erlangb', [30, 2, 0], /目标阻塞率 p 必须大于 0%/);
    throws('queue-staff-erlangb', [30, 2, 100.1], /目标阻塞率 p 必须在 0% 至 100% 之间/);
    throws('queue-staff-erlangb', [10000, 1, 0.0001], /无法达到目标呼损率/);
    throws('queue-capacity', [0, 12, 80], /服务台数 c 必须是/);
    throws('queue-capacity', [10001, 12, 80], /服务台数 c 必须是/);
    throws('queue-capacity', [5, 0, 80], /平均服务时长 Ts 必须大于 0/);
    throws('queue-capacity', [5, 12, 0], /目标利用率 ρ 必须大于 0%/);
    throws('queue-capacity', [5, 12, 100.1], /目标利用率 ρ 必须在 0% 至 100% 之间/);
    throws('queue-staff-util', [0, 12, 80], /到达率 λ 必须大于 0/);
    throws('queue-staff-util', [18, 0, 80], /平均服务时长 Ts 必须大于 0/);
    throws('queue-staff-util', [18, 12, 0], /目标利用率 ρ 必须大于 0%/);
    throws('queue-staff-util', [18, 12, 101], /目标利用率 ρ 必须在 0% 至 100% 之间/);
    throws('queue-staff-util', [1e9, 60, 1], /超过 10000 台/);
    throws('queue-concurrency', [-1, 3, 8], /到达率 λ 不能为负/);
    throws('queue-concurrency', [120, 0, 8], /平均服务时长 Ts 必须大于 0/);
    throws('queue-concurrency', [120, 3, -1], /并发上限 c 必须是/);
    throws('queue-concurrency', [120, 3, 100001], /并发上限 c 必须是/);
    throws('queue-concurrency', [120, 3, 1.5], /并发上限 c 必须是/);

    if (failed) {
      console.error('queue.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('queue.js 自测通过：' + passed + ' 项断言。');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
