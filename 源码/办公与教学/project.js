/* project.js — 20 个项目管理、排期、敏捷迭代与工时估算工具
 * 依赖全局 calc 函数（参数：id, cat, name, 参数说明, 示例, fn），由其按 fn.length 解析逗号分隔的有限数字。
 * 输出统一带单位；剩余冲刺数按整次向上取整，故事点等可含小数。
 */
(function () {
  'use strict';

  if (typeof calc !== 'function') throw new Error('缺少全局 calc');

  function fail(message) {
    throw new Error(message);
  }

  function fmt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function finite(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    return x;
  }

  function positive(x, label) {
    finite(x, label);
    if (!(x > 0)) fail(label + '必须大于 0');
    return x;
  }

  function nonnegative(x, label) {
    finite(x, label);
    if (x < 0) fail(label + '不能为负数');
    return x;
  }

  function integer(x, label, min, max) {
    finite(x, label);
    if (!Number.isSafeInteger(x)) fail(label + '必须是整数');
    if (x < min) fail(min === 0 ? label + '不能为负数' : label + '不能小于 ' + fmt(min));
    if (max !== undefined && x > max) fail(label + '不能超过 ' + fmt(max));
    return x;
  }

  function inRange(x, label, min, max) {
    finite(x, label);
    if (x < min || x > max) fail(label + '必须在 ' + fmt(min) + ' 到 ' + fmt(max) + ' 之间');
    return x;
  }

  function dailyHours(x, label) {
    positive(x, label);
    if (x > 24) fail(label + '不能超过 24 小时');
    return x;
  }

  function percent(x, label) {
    finite(x, label);
    if (!(x > 0 && x <= 100)) fail(label + '必须大于 0 且不超过 100');
    return x;
  }

  function percentOrZero(x, label) {
    finite(x, label);
    if (!(x >= 0 && x <= 100)) fail(label + '必须在 0 到 100 之间');
    return x;
  }

  /* 1. 关键路径时差 */
  calc('pm-cpm-float', 'office', '关键路径时差',
    '最早开始（天）,活动工期（天）,最晚开始（天）,紧后最早开始（天）', '2,5,4,8',
    function (earlyStart, duration, lateStart, successorStart) {
      nonnegative(earlyStart, '最早开始');
      positive(duration, '活动工期');
      nonnegative(lateStart, '最晚开始');
      nonnegative(successorStart, '紧后最早开始');
      if (lateStart < earlyStart) fail('最晚开始不能早于最早开始');
      var earlyFinish = earlyStart + duration;
      if (!Number.isFinite(earlyFinish)) fail('最早完成超出可计算范围');
      if (successorStart < earlyFinish) fail('紧后最早开始不能早于本活动最早完成');
      var totalFloat = lateStart - earlyStart;
      var freeFloat = successorStart - earlyFinish;
      return '最早完成：' + fmt(earlyFinish) + ' 天；总时差：' + fmt(totalFloat)
        + ' 天；自由时差：' + fmt(freeFloat) + ' 天；结论：'
        + (totalFloat === 0 ? '关键活动' : '非关键活动');
    });

  /* 2. PERT 三点估算 */
  calc('pm-pert', 'office', 'PERT 三点估算',
    '乐观工期（天）,最可能工期（天）,悲观工期（天）', '4,6,14',
    function (optimistic, likely, pessimistic) {
      positive(optimistic, '乐观工期');
      positive(likely, '最可能工期');
      positive(pessimistic, '悲观工期');
      if (optimistic > likely || likely > pessimistic) fail('工期须满足：乐观 ≤ 最可能 ≤ 悲观');
      var expected = (optimistic + 4 * likely + pessimistic) / 6;
      var sd = (pessimistic - optimistic) / 6;
      return '期望工期：' + fmt(expected) + ' 天；标准差：' + fmt(sd)
        + ' 天；方差：' + fmt(sd * sd) + ' 天²';
    });

  /* 3. 挣值偏差分析 */
  calc('pm-earned-value', 'office', '挣值偏差分析',
    '计划价值 PV（元）,挣值 EV（元）,实际成本 AC（元）', '100000,90000,95000',
    function (pv, ev, ac) {
      positive(pv, '计划价值');
      nonnegative(ev, '挣值');
      positive(ac, '实际成本');
      var sv = ev - pv;
      var cv = ev - ac;
      var spi = ev / pv;
      var cpi = ev / ac;
      var schedule = sv > 0 ? '进度超前' : (sv < 0 ? '进度落后' : '符合计划');
      var cost = cv > 0 ? '成本节约' : (cv < 0 ? '成本超支' : '符合预算');
      return '进度偏差 SV：' + fmt(sv) + ' 元（' + schedule + '）\n'
        + '成本偏差 CV：' + fmt(cv) + ' 元（' + cost + '）\n'
        + '进度绩效 SPI：' + fmt(spi) + '；成本绩效 CPI：' + fmt(cpi);
    });

  /* 4. 完工估算预测 */
  calc('pm-eac', 'office', '完工估算预测',
    '完工预算 BAC（元）,实际成本 AC（元）,挣值 EV（元）', '100000,60000,50000',
    function (bac, ac, ev) {
      positive(bac, '完工预算');
      positive(ac, '实际成本');
      positive(ev, '挣值');
      if (ev > bac) fail('挣值不能大于完工预算');
      var cpi = ev / ac;
      var eac = bac / cpi;
      var etc = eac - ac;
      var vac = bac - eac;
      return '成本绩效 CPI：' + fmt(cpi) + '\n'
        + '完工估算 EAC：' + fmt(eac) + ' 元\n'
        + '完工尚需 ETC：' + fmt(etc) + ' 元\n'
        + '完工偏差 VAC：' + fmt(vac) + ' 元（'
        + (vac > 0 ? '预算节余' : (vac < 0 ? '预算超支' : '符合预算')) + '）';
    });

  /* 5. 赶工成本斜率 */
  calc('pm-crash-cost', 'office', '赶工成本斜率',
    '正常工期（天）,赶工工期（天）,正常成本（元）,赶工成本（元）', '10,7,20000,26000',
    function (normalDays, crashDays, normalCost, crashCost) {
      positive(normalDays, '正常工期');
      positive(crashDays, '赶工工期');
      nonnegative(normalCost, '正常成本');
      nonnegative(crashCost, '赶工成本');
      if (crashDays >= normalDays) fail('赶工工期必须小于正常工期');
      if (crashCost < normalCost) fail('赶工成本不能低于正常成本');
      var saved = normalDays - crashDays;
      var extra = crashCost - normalCost;
      return '可压缩工期：' + fmt(saved) + ' 天；成本增量：' + fmt(extra)
        + ' 元；赶工成本斜率：' + fmt(extra / saved) + ' 元/天';
    });

  /* 6. 管理储备金 */
  calc('pm-reserve', 'office', '管理储备金',
    '项目基础预算（元）,管理储备比例（%）', '500000,10',
    function (base, ratio) {
      positive(base, '项目基础预算');
      percentOrZero(ratio, '管理储备比例');
      var reserve = base * ratio / 100;
      return '管理储备金：' + fmt(reserve) + ' 元；预算总额：' + fmt(base + reserve) + ' 元';
    });

  /* 7. 类比工时估算 */
  calc('pm-analogy-effort', 'office', '类比工时估算',
    '历史项目规模（点）,历史实际工时（人时）,新项目规模（点）,调整系数（%，-100～1000）', '200,1600,300,10',
    function (oldSize, oldHours, newSize, adjust) {
      positive(oldSize, '历史项目规模');
      positive(oldHours, '历史实际工时');
      positive(newSize, '新项目规模');
      inRange(adjust, '调整系数', -100, 1000);
      var productivity = oldHours / oldSize;
      var estimate = productivity * newSize * (100 + adjust) / 100;
      return '历史生产率：' + fmt(productivity) + ' 人时/点；估算工时：' + fmt(estimate) + ' 人时';
    });

  /* 8. 人月折算工时 */
  calc('pm-person-month', 'office', '人月折算工时',
    '人月数（人月）,每月工作日（天/月）,每天工时（小时/天）', '3,21.75,8',
    function (months, workdays, hours) {
      positive(months, '人月数');
      inRange(workdays, '每月工作日', 1, 31);
      dailyHours(hours, '每天工时');
      var personDays = months * workdays;
      return '折合人天：' + fmt(personDays) + ' 人天；折合人时：' + fmt(personDays * hours) + ' 人时';
    });

  /* 9. 冲刺容量估算 */
  calc('pm-sprint-capacity', 'office', '冲刺容量估算',
    '团队人数（人）,每冲刺工作日（天）,每人每日有效工时（小时）,每故事点耗时（人时/点）', '6,10,6,8',
    function (people, days, hours, pointCost) {
      integer(people, '团队人数', 1);
      integer(days, '每冲刺工作日', 1, 366);
      dailyHours(hours, '每人每日有效工时');
      positive(pointCost, '每故事点耗时');
      var available = people * days * hours;
      if (!Number.isFinite(available)) fail('可用工时超出可计算范围');
      return '可用工时：' + fmt(available) + ' 人时；冲刺容量：'
        + fmt(Math.floor(available / pointCost)) + ' 点';
    });

  /* 10. 冲刺速度估算 */
  calc('pm-velocity', 'office', '冲刺速度估算',
    '已完成故事点（点）,已完成冲刺数（个）,剩余故事点（点）', '90,3,75',
    function (donePoints, sprints, remaining) {
      positive(donePoints, '已完成故事点');
      integer(sprints, '已完成冲刺数', 1, 10000);
      nonnegative(remaining, '剩余故事点');
      var velocity = donePoints / sprints;
      return '平均速度：' + fmt(velocity) + ' 点/冲刺；预计还需：'
        + fmt(Math.ceil(remaining / velocity)) + ' 个冲刺';
    });

  /* 11. 燃尽预测 */
  calc('pm-burndown', 'office', '燃尽预测',
    '迭代总故事点（点）,已完成故事点（点）,已用天数（天）,迭代总天数（天）', '120,45,3,10',
    function (total, done, elapsed, totalDays) {
      positive(total, '迭代总故事点');
      nonnegative(done, '已完成故事点');
      positive(elapsed, '已用天数');
      positive(totalDays, '迭代总天数');
      if (done > total) fail('已完成故事点不能大于迭代总故事点');
      if (elapsed > totalDays) fail('已用天数不能大于迭代总天数');
      var remaining = total - done;
      var lines = ['剩余故事点：' + fmt(remaining) + ' 点'];
      if (done === 0) {
        lines.push('日均完成：0 点/天');
        lines.push('结论：暂无完成数据，无法预测');
        return lines.join('\n');
      }
      var rate = done / elapsed;
      lines.push('日均完成：' + fmt(rate) + ' 点/天');
      if (remaining === 0) {
        lines.push('预计还需：0 天');
        lines.push('结论：已全部完成');
        return lines.join('\n');
      }
      var need = remaining / rate;
      var left = totalDays - elapsed;
      lines.push('预计还需：' + fmt(need) + ' 天');
      if (need - left <= 1e-9) {
        lines.push('结论：可按期完成（迭代剩余 ' + fmt(left) + ' 天）');
      } else {
        lines.push('结论：预计延期 ' + fmt(need - left) + ' 天');
      }
      return lines.join('\n');
    });

  /* 12. 迭代范围蔓延 */
  calc('pm-scope-creep', 'office', '迭代范围蔓延',
    '初始计划故事点（点）,迭代中新增故事点（点）,实际完成故事点（点）', '80,20,85',
    function (initial, added, done) {
      positive(initial, '初始计划故事点');
      nonnegative(added, '迭代中新增故事点');
      nonnegative(done, '实际完成故事点');
      var total = initial + added;
      if (!Number.isFinite(total)) fail('迭代总范围超出可计算范围');
      if (done > total) fail('实际完成故事点不能大于迭代总范围');
      return '迭代总范围：' + fmt(total) + ' 点；范围增长率：' + fmt(added / initial * 100)
        + '%；完成率：' + fmt(done / total * 100) + '%';
    });

  /* 13. 冲刺速度波动 */
  calc('pm-velocity-volatility', 'office', '冲刺速度波动',
    '最高冲刺速度（点/冲刺）,最低冲刺速度（点/冲刺）', '42,28',
    function (maxSpeed, minSpeed) {
      positive(maxSpeed, '最高冲刺速度');
      nonnegative(minSpeed, '最低冲刺速度');
      if (minSpeed > maxSpeed) fail('最低冲刺速度不能大于最高冲刺速度');
      var range = maxSpeed - minSpeed;
      var average = (maxSpeed + minSpeed) / 2;
      return '速度极差：' + fmt(range) + ' 点/冲刺；平均速度：' + fmt(average)
        + ' 点/冲刺；波动率：' + fmt(range / average * 100) + '%';
    });

  /* 14. WSJF 优先级 */
  calc('pm-wsjf', 'office', 'WSJF 优先级',
    '用户价值（分）,时间紧迫性（分）,风险降低（分）,任务规模（点）', '8,5,3,4',
    function (value, urgency, riskReduction, size) {
      nonnegative(value, '用户价值');
      nonnegative(urgency, '时间紧迫性');
      nonnegative(riskReduction, '风险降低');
      positive(size, '任务规模');
      var total = value + urgency + riskReduction;
      if (!Number.isFinite(total)) fail('总价值超出可计算范围');
      return '总价值：' + fmt(total) + ' 分；WSJF 得分：' + fmt(total / size);
    });

  /* 15. 在制品数量估算 */
  calc('pm-wip', 'office', '在制品数量估算',
    '日均完成卡片数（张/天）,平均周期时间（天）,当前在制品（张）', '4,2.5,12',
    function (throughput, cycle, current) {
      positive(throughput, '日均完成卡片数');
      positive(cycle, '平均周期时间');
      integer(current, '当前在制品', 0);
      var theory = throughput * cycle;
      if (!Number.isFinite(theory)) fail('理论在制品超出可计算范围');
      var limit = Math.ceil(theory);
      var state = current > limit
        ? '超限 ' + fmt(current - limit) + ' 张'
        : '正常（余量 ' + fmt(limit - current) + ' 张）';
      return '理论在制品：' + fmt(theory) + ' 张；建议上限：' + fmt(limit)
        + ' 张；当前状态：' + state;
    });

  /* 16. 发布就绪检查 */
  calc('pm-release-ready', 'office', '发布就绪检查',
    '已完成需求数（个）,总需求数（个）,未解决缺陷数（个）,允许遗留缺陷数（个）', '20,20,3,5',
    function (doneReqs, totalReqs, openDefects, allowedDefects) {
      integer(doneReqs, '已完成需求数', 0);
      integer(totalReqs, '总需求数', 1);
      integer(openDefects, '未解决缺陷数', 0);
      integer(allowedDefects, '允许遗留缺陷数', 0);
      if (doneReqs > totalReqs) fail('已完成需求数不能大于总需求数');
      var reasons = [];
      if (doneReqs < totalReqs) reasons.push('需求未全部完成');
      if (openDefects > allowedDefects) reasons.push('未解决缺陷超出阈值');
      var verdict = reasons.length ? '暂不可发布（' + reasons.join('；') + '）' : '可以发布';
      return '需求完成率：' + fmt(doneReqs / totalReqs * 100) + '%；未解决缺陷：'
        + fmt(openDefects) + ' 个（允许 ' + fmt(allowedDefects) + ' 个）\n结论：' + verdict;
    });

  /* 17. 缺陷逃逸率 */
  calc('pm-defect-escape', 'office', '缺陷逃逸率',
    '内部发现缺陷数（个）,发布后发现缺陷数（个）', '45,5',
    function (internal, escaped) {
      integer(internal, '内部发现缺陷数', 0);
      integer(escaped, '发布后发现缺陷数', 0);
      var total = internal + escaped;
      if (total === 0) fail('缺陷总数必须大于 0');
      if (!Number.isSafeInteger(total)) fail('缺陷总数超出可计算范围');
      return '缺陷逃逸率：' + fmt(escaped / total * 100) + '%；缺陷总数：' + fmt(total) + ' 个';
    });

  /* 18. 风险暴露值 */
  calc('pm-risk-exposure', 'office', '风险暴露值',
    '风险发生概率（%）,潜在损失（万元）', '20,50',
    function (probability, loss) {
      percent(probability, '风险发生概率');
      positive(loss, '潜在损失');
      var exposure = loss * probability / 100;
      return '风险暴露值：' + fmt(exposure) + ' 万元（发生概率 ' + fmt(probability)
        + '%，潜在损失 ' + fmt(loss) + ' 万元）';
    });

  /* 19. 沟通渠道数 */
  calc('pm-comms', 'office', '沟通渠道数',
    '项目干系人数（人）', '8',
    function (stakeholders) {
      integer(stakeholders, '项目干系人数', 1, 100000);
      var channels = stakeholders * (stakeholders - 1) / 2;
      if (!Number.isSafeInteger(channels)) fail('沟通渠道数超出可计算范围');
      return '沟通渠道：' + fmt(channels) + ' 条（' + fmt(stakeholders) + ' 名干系人）';
    });

  /* 20. 工时估算偏差 */
  calc('pm-estimate-bias', 'office', '工时估算偏差',
    '估算工时（小时）,实际工时（小时）', '100,120',
    function (estimated, actual) {
      positive(estimated, '估算工时');
      positive(actual, '实际工时');
      var diff = actual - estimated;
      var bias = diff / estimated * 100;
      var text;
      if (diff > 0) {
        text = '结论：低估（实际超出估算 ' + fmt(diff) + ' 小时）';
      } else if (diff < 0) {
        text = '结论：高估（实际低于估算 ' + fmt(-diff) + ' 小时）';
      } else {
        text = '结论：估算准确';
      }
      return '估算偏差：' + fmt(bias) + '%；' + text;
    });
})();
