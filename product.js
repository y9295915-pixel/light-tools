/* product.js — 产品运营指标（16 项基础指标及多步漏斗，cat=data，id=ops-*）：转化漏斗、留存、活跃度、用户增长、渠道表现
 * 依赖全局 calc(id, cat, 名称, 参数说明, 示例, fn)（见 calc.js）；输入为逗号分隔的有限数字。
 * 经典脚本 IIFE；直接运行 node product.js 时用内置自测校验 16 项基础指标，不依赖 calc.js。
 * 仅做运营指标测算，不涉及投资或证券分析。
 */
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

  function nonneg(x, label) {
    fin(x, label);
    if (x < 0) fail(label + '不能为负数');
    return x;
  }

  function pos(x, label) {
    fin(x, label);
    if (!(x > 0)) fail(label + '必须大于 0');
    return x;
  }

  function integer(x, label, min) {
    fin(x, label);
    if (!Number.isSafeInteger(x) || x < min) fail(label + '必须是≥' + min + ' 的整数');
    return x;
  }

  function pct(x, label) {
    fin(x, label);
    if (!(x >= 0 && x <= 100)) fail(label + '必须在 0% 至 100% 之间');
    return x;
  }

  function bounded(part, whole, partLabel, wholeLabel) {
    integer(part, partLabel, 0);
    integer(whole, wholeLabel, 1);
    if (part > whole) fail(partLabel + '不能超过' + wholeLabel);
  }

  function fmt(x) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (Object.is(x, -0)) x = 0;
    return String(Number(x.toPrecision(12)));
  }

  if (!isMain) root.add('ops-funnel','data','多步转化漏斗','按流程输入各阶段去重人数，用逗号分隔，人数不能递增','2000,800,240,120',{'分析':s=>{
    const a=s.split(/[,，]/).map(x=>x.trim())
    if(a.length<2||a.length>100||a.some(x=>!/^\d+$/.test(x)||!Number.isSafeInteger(+x))||!+a[0])fail('请输入 2 至 100 个非负整数，起始人数须大于零')
    const out=['整体转化率 '+fmt(a.at(-1)/a[0]*100)+'%']
    for(let i=1;i<a.length;i++){
      const before=+a[i-1],after=+a[i]
      if(after>before)fail('后续阶段人数不能增加')
      out.push('第 '+i+' → '+(i+1)+' 阶段：流失 '+(before-after)+' 人'+(before?'，转化率 '+fmt(after/before*100)+'%，流失率 '+fmt((before-after)/before*100)+'%':''))
    }
    return out.join('\n')
  }})


  calc('ops-cvr', 'data', '单步转化率',
    '单步转化率＝转化用户数÷触达用户数×100%；参数：转化用户数(人), 触达用户数(人)；假设同一统计周期内转化用户均来自该触达人群且按人去重；范围：非负整数，触达用户数≥1，转化用户数≤触达用户数。',
    '240,1000',
    (converted, reached) => {
      bounded(converted, reached, '转化用户数', '触达用户数');
      return '单步转化率 = ' + fmt(converted / reached * 100) + '%';
    });





  calc('ops-funnel-uplift', 'data', '漏斗优化增量',
    '新增转化人数＝进入该环节用户数×(目标转化率−当前转化率)÷100；参数：进入该环节用户数(人), 当前转化率(%), 目标转化率(%)；假设转化率提升仅作用于同一进入人群且每人最多转化一次；范围：进入该环节用户数为≥1 的整数，两转化率在 0%–100% 且目标转化率≥当前转化率。',
    '10000,12,18',
    (users, current, target) => {
      integer(users, '进入该环节用户数', 1);
      pct(current, '当前转化率');
      pct(target, '目标转化率');
      if (target < current) fail('目标转化率不能低于当前转化率');
      return '预计新增转化 = ' + fmt(users * (target - current) / 100) +
        ' 人（目标转化 ' + fmt(users * target / 100) + ' 人）';
    });

  /* ---------- 留存 ---------- */

  calc('ops-retention-rate', 'data', '周期留存率',
    '周期留存率＝留存用户数÷期初用户数×100%；参数：留存用户数(人), 期初用户数(人)；假设同一批用户在固定周期后仍活跃且按人去重；范围：非负整数，期初用户数≥1，留存用户数≤期初用户数。',
    '420,1000',
    (retained, cohort) => {
      bounded(retained, cohort, '留存用户数', '期初用户数');
      return '周期留存率 = ' + fmt(retained / cohort * 100) + '%';
    });



  calc('ops-repurchase-rate', 'data', '复购率',
    '复购率＝复购用户数÷购买用户数×100%；参数：复购用户数(人), 购买用户数(人)；假设复购指同一用户统计周期内购买≥2 次且按人去重；范围：非负整数，购买用户数≥1，复购用户数≤购买用户数。',
    '350,1000',
    (repeat, buyers) => {
      bounded(repeat, buyers, '复购用户数', '购买用户数');
      return '复购率 = ' + fmt(repeat / buyers * 100) + '%';
    });

  calc('ops-winback-rate', 'data', '用户回流率',
    '用户回流率＝回流用户数÷历史流失用户数×100%；参数：回流用户数(人), 历史流失用户数(人)；假设统计周期内流失后再次活跃的用户计为回流且按人去重；范围：非负整数，历史流失用户数≥1，回流用户数≤历史流失用户数。',
    '90,600',
    (back, churned) => {
      bounded(back, churned, '回流用户数', '历史流失用户数');
      return '用户回流率 = ' + fmt(back / churned * 100) + '%';
    });

  /* ---------- 活跃度 ---------- */

  calc('ops-stickiness', 'data', '用户粘性（DAU/MAU）',
    '用户粘性＝日活跃用户数÷月活跃用户数×100%；参数：日活跃用户数(人), 月活跃用户数(人)；假设日活统计窗口包含在月活窗口内，两者均按用户去重；范围：非负整数，月活跃用户数≥1，日活跃用户数≤月活跃用户数。',
    '20000,100000',
    (dau, mau) => {
      bounded(dau, mau, '日活跃用户数', '月活跃用户数');
      return '用户粘性（DAU/MAU） = ' + fmt(dau / mau * 100) + '%';
    });

  calc('ops-active-rate', 'data', '活跃用户率',
    '活跃用户率＝活跃用户数÷总用户数×100%；参数：活跃用户数(人), 总用户数(人)；假设活跃口径与观察周期固定，总用户数包含期内新增且按人去重；范围：非负整数，总用户数≥1，活跃用户数≤总用户数。',
    '3000,12000',
    (active, total) => {
      bounded(active, total, '活跃用户数', '总用户数');
      return '活跃用户率 = ' + fmt(active / total * 100) + '%';
    });

  calc('ops-avg-sessions', 'data', '人均启动次数',
    '人均启动次数＝总启动次数÷活跃用户数；参数：总启动次数(次), 活跃用户数(人)；假设统计周期内每次启动均计数，分母为周期内去重活跃用户；范围：总启动次数为非负整数，活跃用户数为≥1 的整数。',
    '56000,8000',
    (starts, users) => {
      integer(starts, '总启动次数', 0);
      integer(users, '活跃用户数', 1);
      return '人均启动次数 = ' + fmt(starts / users) + ' 次/人';
    });

  calc('ops-avg-duration', 'data', '人均使用时长',
    '人均使用时长＝总使用时长÷活跃用户数；参数：总使用时长(分钟), 活跃用户数(人)；假设使用时长按分钟汇总且不含后台挂起，分母为周期内去重活跃用户；范围：总使用时长≥0，活跃用户数为≥1 的整数。',
    '96000,8000',
    (minutes, users) => {
      nonneg(minutes, '总使用时长');
      integer(users, '活跃用户数', 1);
      return '人均使用时长 = ' + fmt(minutes / users) + ' 分钟/人';
    });

  /* ---------- 用户增长 ---------- */

  calc('ops-growth-rate', 'data', '用户增长率',
    '用户增长率＝(期末用户数−期初用户数)÷期初用户数×100%；参数：期末用户数(人), 期初用户数(人)；假设期初期末按同一统计口径且无口径调整；范围：非负整数，期初用户数≥1，允许负增长。',
    '12500,10000',
    (end, start) => {
      integer(end, '期末用户数', 0);
      integer(start, '期初用户数', 1);
      return '用户增长率 = ' + fmt((end - start) / start * 100) + '%';
    });

  calc('ops-growth-cagr', 'data', '用户复合增长率',
    '用户复合增长率＝[(期末用户数÷期初用户数)^(1÷期数)−1]×100%；参数：期末用户数(人), 期初用户数(人), 期数(期)；假设每期按相同复合速度增长且用户口径一致；范围：期末、期初用户数均为≥1 的整数，期数为≥1 的整数，允许负增长。',
    '14400,10000,4',
    (end, start, periods) => {
      integer(end, '期末用户数', 1);
      integer(start, '期初用户数', 1);
      integer(periods, '期数', 1);
      return '用户复合增长率 = ' + fmt((Math.pow(end / start, 1 / periods) - 1) * 100) + '%';
    });

  calc('ops-new-user-share', 'data', '新增用户占比',
    '新增用户占比＝本期新增用户数÷期末总用户数×100%；参数：本期新增用户数(人), 期末总用户数(人)；假设新增按首次注册或首次访问去重且已计入期末总用户；范围：非负整数，期末总用户数≥1，本期新增用户数≤期末总用户数。',
    '1800,12000',
    (fresh, total) => {
      bounded(fresh, total, '本期新增用户数', '期末总用户数');
      return '新增用户占比 = ' + fmt(fresh / total * 100) + '%';
    });

  calc('ops-ltv-cac', 'data', 'LTV/CAC 比值',
    'LTV/CAC＝用户生命周期价值÷获客成本；参数：用户生命周期价值 LTV(元/人), 获客成本 CAC(元/人)；假设两者按同一渠道、同一用户口径与同一币值计算；范围：LTV≥0，CAC>0。',
    '360,120',
    (ltv, cac) => {
      nonneg(ltv, '用户生命周期价值 LTV');
      pos(cac, '获客成本 CAC');
      return 'LTV/CAC 比值 = ' + fmt(ltv / cac) + ' 倍';
    });

  /* ---------- 渠道表现 ---------- */

  calc('ops-channel-cac', 'data', '渠道获客成本',
    '渠道获客成本＝渠道投放费用÷渠道新增用户数；参数：渠道投放费用(元), 渠道新增用户数(人)；假设费用与新增归属同一渠道和同一统计周期，新增按人去重；范围：渠道投放费用≥0，渠道新增用户数为≥1 的整数。',
    '6000,200',
    (spend, users) => {
      nonneg(spend, '渠道投放费用');
      integer(users, '渠道新增用户数', 1);
      return '渠道获客成本 = ' + fmt(spend / users) + ' 元/人';
    });

  calc('ops-channel-share', 'data', '渠道获客占比',
    '渠道获客占比＝该渠道新增用户数÷全部渠道新增用户数×100%；参数：该渠道新增用户数(人), 全部渠道新增用户数(人)；假设各渠道新增按首次来源归因且互不重复；范围：非负整数，全部渠道新增用户数≥1，该渠道新增用户数≤全部渠道新增用户数。',
    '1500,10000',
    (channel, total) => {
      bounded(channel, total, '该渠道新增用户数', '全部渠道新增用户数');
      return '渠道获客占比 = ' + fmt(channel / total * 100) + '%';
    });



  calc('ops-cac-payback', 'data', '获客成本回收期',
    '获客成本回收期＝获客成本÷月均每用户贡献；参数：获客成本(元/人), 月均每用户贡献(元/人/月)；假设用户月贡献稳定且忽略折现与流失；范围：获客成本≥0，月均每用户贡献>0。',
    '120,20',
    (cac, monthly) => {
      nonneg(cac, '获客成本');
      pos(monthly, '月均每用户贡献');
      return '获客成本回收期 = ' + fmt(cac / monthly) + ' 个月';
    });

  function parseSample(sample, count) {
    const parts = String(sample).split(/[,，]/);
    if (parts.length !== count) throw Error('示例参数个数不符');
    return parts.map((s, i) => {
      const token = s.trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
        throw Error('示例第 ' + (i + 1) + ' 项不是有效数字');
      }
      return +token;
    });
  }

  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, msg) => { if (ok) passed++; else { failed++; console.error('  ✗ ' + msg); } };

    check(entries.length === 16, '工具数应为 16，实际 ' + entries.length);
    const ids = new Set(), names = new Set();
    for (const e of entries) {
      check(/^ops-[a-z0-9-]+$/.test(e.id), e.id + ' 的 id 应以 ops- 开头');
      check(e.cat === 'data', e.id + ' 的 cat 应为 data');
      check(typeof e.name === 'string' && e.name.trim() !== '', e.id + ' 缺少名称');
      check(!ids.has(e.id), 'id 重复：' + e.id);
      check(!names.has(e.name), '名称重复：' + e.name);
      ids.add(e.id); names.add(e.name);
      check(typeof e.desc === 'string' && /参数/.test(e.desc) && /范围/.test(e.desc) && /(?:人|元|%|分钟|次)/.test(e.desc),
        e.id + ' 缺少参数、单位或范围说明');
      check(typeof e.fn === 'function' && e.fn.length >= 1, e.id + ' 计算函数异常');
      let args;
      try {
        args = parseSample(e.sample, e.fn.length);
        check(args.every(Number.isFinite), e.id + ' 示例含非有限数');
      } catch (err) {
        check(false, e.id + ' 示例解析失败：' + err.message);
        continue;
      }
      try {
        const out = e.fn(...args);
        check(typeof out === 'string' && out.trim() !== '' && !/NaN|Infinity|undefined/.test(out),
          e.id + ' 示例输出异常：' + out);
        check(out === e.fn(...args), e.id + ' 相同输入输出不一致');
      } catch (err) {
        check(false, e.id + ' 示例异常：' + err.message);
      }
    }

    const byId = Object.fromEntries(entries.map(e => [e.id, e]));
    const run = (id, args) => {
      const e = byId[id];
      if (!e) fail(id + ' 未注册');
      return e.fn(...args);
    };
    const same = (id, args, expected) => {
      try {
        const actual = run(id, args);
        check(actual === expected, id + ' ' + JSON.stringify(args) + ' 期望 "' + expected + '"，实际 "' + actual + '"');
      } catch (err) {
        check(false, id + ' 等值校验异常：' + err.message);
      }
    };
    const near = (id, args, expected) => {
      try {
        const out = String(run(id, args));
        const m = / = ([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i.exec(out);
        const got = m ? +m[1] : NaN;
        const tol = 1e-10 * Math.max(1, Math.abs(expected));
        check(Number.isFinite(got) && Math.abs(got - expected) <= tol,
          id + ' ' + JSON.stringify(args) + ' 期望 ' + expected + '，得到 ' + out);
      } catch (err) {
        check(false, id + ' 数值校验异常：' + err.message);
      }
    };

    /* 示例与常规值 */
    same('ops-cvr', [240, 1000], '单步转化率 = 24%');
    near('ops-cvr', [1, 3], 100 / 3);
    same('ops-cvr', [0, 100], '单步转化率 = 0%');
    same('ops-cvr', [1000, 1000], '单步转化率 = 100%');
    near('ops-cvr', [1, 100000000], 1e-6);



    same('ops-funnel-uplift', [10000, 12, 18], '预计新增转化 = 600 人（目标转化 1800 人）');
    same('ops-funnel-uplift', [101, 0, 1], '预计新增转化 = 1.01 人（目标转化 1.01 人）');
    same('ops-funnel-uplift', [100, 30, 30], '预计新增转化 = 0 人（目标转化 30 人）');
    same('ops-funnel-uplift', [200, 99, 100], '预计新增转化 = 2 人（目标转化 200 人）');
    same('ops-funnel-uplift', [10000, 12, 12.5], '预计新增转化 = 50 人（目标转化 1250 人）');

    /* 留存 */
    same('ops-retention-rate', [420, 1000], '周期留存率 = 42%');
    same('ops-retention-rate', [0, 1000], '周期留存率 = 0%');
    same('ops-retention-rate', [1000, 1000], '周期留存率 = 100%');
    near('ops-retention-rate', [1, 3], 100 / 3);


    same('ops-repurchase-rate', [350, 1000], '复购率 = 35%');
    same('ops-repurchase-rate', [0, 1], '复购率 = 0%');
    same('ops-repurchase-rate', [1, 1], '复购率 = 100%');
    near('ops-repurchase-rate', [1, 3], 100 / 3);

    same('ops-winback-rate', [90, 600], '用户回流率 = 15%');
    same('ops-winback-rate', [0, 600], '用户回流率 = 0%');
    same('ops-winback-rate', [600, 600], '用户回流率 = 100%');
    near('ops-winback-rate', [1, 3], 100 / 3);

    /* 活跃度 */
    same('ops-stickiness', [20000, 100000], '用户粘性（DAU/MAU） = 20%');
    same('ops-stickiness', [0, 100], '用户粘性（DAU/MAU） = 0%');
    same('ops-stickiness', [100, 100], '用户粘性（DAU/MAU） = 100%');
    near('ops-stickiness', [1, 3], 100 / 3);

    same('ops-active-rate', [3000, 12000], '活跃用户率 = 25%');
    same('ops-active-rate', [0, 100], '活跃用户率 = 0%');
    same('ops-active-rate', [100, 100], '活跃用户率 = 100%');
    near('ops-active-rate', [1, 3], 100 / 3);

    same('ops-avg-sessions', [56000, 8000], '人均启动次数 = 7 次/人');
    same('ops-avg-sessions', [0, 8000], '人均启动次数 = 0 次/人');
    near('ops-avg-sessions', [1, 3], 1 / 3);
    same('ops-avg-sessions', [56001, 8000], '人均启动次数 = 7.000125 次/人');

    same('ops-avg-duration', [96000, 8000], '人均使用时长 = 12 分钟/人');
    same('ops-avg-duration', [0, 8000], '人均使用时长 = 0 分钟/人');
    near('ops-avg-duration', [1, 3], 1 / 3);
    same('ops-avg-duration', [100.5, 3], '人均使用时长 = 33.5 分钟/人');

    /* 用户增长 */
    same('ops-growth-rate', [12500, 10000], '用户增长率 = 25%');
    same('ops-growth-rate', [9000, 10000], '用户增长率 = -10%');
    same('ops-growth-rate', [0, 10000], '用户增长率 = -100%');
    same('ops-growth-rate', [10000, 10000], '用户增长率 = 0%');
    near('ops-growth-rate', [1, 3], -200 / 3);

    near('ops-growth-cagr', [14400, 10000, 4], (Math.pow(1.44, 0.25) - 1) * 100);
    same('ops-growth-cagr', [10000, 10000, 5], '用户复合增长率 = 0%');
    same('ops-growth-cagr', [5000, 10000, 1], '用户复合增长率 = -50%');
    same('ops-growth-cagr', [40000, 10000, 2], '用户复合增长率 = 100%');
    near('ops-growth-cagr', [8000, 10000, 2], (Math.sqrt(0.8) - 1) * 100);

    same('ops-new-user-share', [1800, 12000], '新增用户占比 = 15%');
    same('ops-new-user-share', [0, 12000], '新增用户占比 = 0%');
    same('ops-new-user-share', [12000, 12000], '新增用户占比 = 100%');
    near('ops-new-user-share', [1, 3], 100 / 3);

    same('ops-ltv-cac', [360, 120], 'LTV/CAC 比值 = 3 倍');
    same('ops-ltv-cac', [0, 120], 'LTV/CAC 比值 = 0 倍');
    near('ops-ltv-cac', [100, 300], 1 / 3);
    same('ops-ltv-cac', [50, 200], 'LTV/CAC 比值 = 0.25 倍');

    /* 渠道表现 */
    same('ops-channel-cac', [6000, 200], '渠道获客成本 = 30 元/人');
    same('ops-channel-cac', [0, 200], '渠道获客成本 = 0 元/人');
    same('ops-channel-cac', [100.5, 200], '渠道获客成本 = 0.5025 元/人');
    near('ops-channel-cac', [1, 3], 1 / 3);

    same('ops-channel-share', [1500, 10000], '渠道获客占比 = 15%');
    same('ops-channel-share', [0, 10000], '渠道获客占比 = 0%');
    same('ops-channel-share', [10000, 10000], '渠道获客占比 = 100%');
    near('ops-channel-share', [1, 3], 100 / 3);


    same('ops-cac-payback', [120, 20], '获客成本回收期 = 6 个月');
    same('ops-cac-payback', [0, 20], '获客成本回收期 = 0 个月');
    near('ops-cac-payback', [100, 30], 10 / 3);
    near('ops-cac-payback', [1, 3], 1 / 3);

    /* 非法输入校验 */
    const throws = (id, args, re) => {
      try {
        run(id, args);
        check(false, id + ' ' + JSON.stringify(args) + ' 应报错');
      } catch (err) {
        check(err instanceof Error && re.test(err.message),
          id + ' 错误信息期望 ' + re + '，实际 ' + (err && err.message));
      }
    };

    throws('ops-cvr', [1.5, 10], /转化用户数.*整数/);
    throws('ops-cvr', [-1, 10], /转化用户数.*整数/);
    throws('ops-cvr', [1, 0], /触达用户数.*整数/);
    throws('ops-cvr', [11, 10], /转化用户数不能超过触达用户数/);
    throws('ops-funnel-uplift', [10000, 18, 12], /目标转化率不能低于当前转化率/);
    throws('ops-funnel-uplift', [10000, -1, 12], /当前转化率必须在 0% 至 100% 之间/);
    throws('ops-funnel-uplift', [10000, 12, 101], /目标转化率必须在 0% 至 100% 之间/);
    throws('ops-funnel-uplift', [0, 12, 18], /进入该环节用户数/);
    throws('ops-funnel-uplift', [10.5, 12, 18], /进入该环节用户数.*必须是≥1 的整数/);
    throws('ops-retention-rate', [1001, 1000], /留存用户数不能超过期初用户数/);
    throws('ops-retention-rate', [1, 0], /期初用户数.*整数/);
    throws('ops-retention-rate', [1.2, 10], /留存用户数.*整数/);
    throws('ops-repurchase-rate', [351, 350], /复购用户数不能超过购买用户数/);
    throws('ops-repurchase-rate', [1, 0], /购买用户数.*整数/);
    throws('ops-repurchase-rate', [1.5, 3], /复购用户数.*整数/);
    throws('ops-winback-rate', [601, 600], /回流用户数不能超过历史流失用户数/);
    throws('ops-winback-rate', [1, 0], /历史流失用户数.*整数/);
    throws('ops-winback-rate', [1, 2.5], /历史流失用户数.*整数/);
    throws('ops-stickiness', [100001, 100000], /日活跃用户数不能超过月活跃用户数/);
    throws('ops-stickiness', [1, 0], /月活跃用户数.*整数/);
    throws('ops-stickiness', [-1, 100], /日活跃用户数.*整数/);
    throws('ops-active-rate', [101, 100], /活跃用户数不能超过总用户数/);
    throws('ops-active-rate', [1, 0], /总用户数.*整数/);
    throws('ops-active-rate', [1, 2.5], /总用户数.*整数/);
    throws('ops-avg-sessions', [-1, 5], /总启动次数.*整数/);
    throws('ops-avg-sessions', [10, 0], /活跃用户数.*整数/);
    throws('ops-avg-sessions', [10, 2.5], /活跃用户数.*整数/);
    throws('ops-avg-duration', [-0.1, 5], /总使用时长不能为负数/);
    throws('ops-avg-duration', [10, 0], /活跃用户数.*整数/);
    throws('ops-avg-duration', [10, 2.5], /活跃用户数.*整数/);
    throws('ops-growth-rate', [1.5, 10], /期末用户数.*整数/);
    throws('ops-growth-rate', [-1, 10], /期末用户数.*整数/);
    throws('ops-growth-rate', [10000, 0], /期初用户数.*整数/);
    throws('ops-growth-cagr', [14400, 10000, 0], /期数必须是≥1 的整数/);
    throws('ops-growth-cagr', [14400, 10000, 1.5], /期数必须是≥1 的整数/);
    throws('ops-growth-cagr', [14400, 0, 4], /期初用户数.*整数/);
    throws('ops-growth-cagr', [0, 10000, 4], /期末用户数.*整数/);
    throws('ops-new-user-share', [12001, 12000], /本期新增用户数不能超过期末总用户数/);
    throws('ops-new-user-share', [1, 0], /期末总用户数.*整数/);
    throws('ops-new-user-share', [1, 2.5], /期末总用户数.*整数/);
    throws('ops-ltv-cac', [-1, 120], /用户生命周期价值 LTV不能为负数/);
    throws('ops-ltv-cac', [360, 0], /获客成本 CAC必须大于 0/);
    throws('ops-ltv-cac', [NaN, 120], /用户生命周期价值 LTV必须是有限数字/);
    throws('ops-channel-cac', [-1, 200], /渠道投放费用不能为负数/);
    throws('ops-channel-cac', [6000, 0], /渠道新增用户数.*整数/);
    throws('ops-channel-cac', [6000, 2.5], /渠道新增用户数.*整数/);
    throws('ops-channel-share', [10001, 10000], /该渠道新增用户数不能超过全部渠道新增用户数/);
    throws('ops-channel-share', [1, 0], /全部渠道新增用户数.*整数/);
    throws('ops-channel-share', [1.5, 3], /该渠道新增用户数.*整数/);
    throws('ops-cac-payback', [-1, 20], /获客成本不能为负数/);
    throws('ops-cac-payback', [120, 0], /月均每用户贡献必须大于 0/);
    throws('ops-cac-payback', [120, NaN], /月均每用户贡献必须是有限数字/);

    if (failed) {
      console.error('product.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('product.js 自测通过：' + passed + ' 项断言（16 个基础指标）。');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
