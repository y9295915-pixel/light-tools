/* shifts.js — 25 个排班、班次工时、产能排程、换线节拍与设备效率工具（cat=office，id=shift-*）
 * 依赖全局 calc(id, cat, 名称, 参数说明, 示例, fn)；独立运行 `node shifts.js` 执行内置自测。
 * 与 project.js/off-* 的项目排期、queue.js 的排队论模型相互独立：本模块只做确定性换算。
 * 覆盖：班组轮换与工时、班次产能/节拍/负荷、换线节拍与改善、产线平衡、
 * 设备时间利用率、停机结构、OEE/TEEP、MTBF/MTTR 与固有可用度。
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
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + ' 必须是有限数字');
    return x;
  }
  function pos(x, label) {
    fin(x, label);
    if (!(x > 0)) fail(label + ' 必须大于 0');
    return x;
  }
  function range(x, label, min, max, unit) {
    fin(x, label);
    if (!(x >= min && x <= max)) fail(label + ' 必须在 ' + min + '～' + max + (unit || '') + ' 之间');
    return x;
  }
  function zeroMax(x, label, max, unit) {
    fin(x, label);
    if (!(x >= 0 && x <= max)) fail(label + ' 必须在 0～' + max + (unit || '') + ' 之间');
    return x;
  }
  function posMax(x, label, max, unit) {
    fin(x, label);
    if (!(x > 0 && x <= max)) fail(label + ' 必须大于 0 且不超过 ' + max + (unit || ''));
    return x;
  }
  function int(x, label, min, max) {
    fin(x, label);
    if (!Number.isSafeInteger(x) || x < min || x > max) fail(label + ' 必须是 ' + min + '～' + max + ' 的整数');
    return x;
  }
  function fmt(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) fail('计算结果超出范围，请检查输入');
    if (Object.is(v, -0)) v = 0;
    return String(Number(v.toPrecision(12)));
  }

  /* ── 一、排班轮换与工时（8 项） ── */

  /* 1. 班组轮班均衡 */
  calc('shift-rotation-balance', 'office', '班组轮班均衡',
    '班组数（个，1～1000 的整数）,每日班次数（个，1～24 的整数）,排班周期（天，1～366 的整数）；假设各班次等效，周期内总班次尽量均分到各班组',
    '4,3,30',
    (teams, daily, days) => {
      int(teams, '班组数', 1, 1000);
      int(daily, '每日班次数', 1, 24);
      int(days, '排班周期', 1, 366);
      const total = daily * days;
      const base = Math.floor(total / teams);
      const rem = total % teams;
      const max = base + (rem > 0 ? 1 : 0);
      return '周期总班次：' + fmt(total) + ' 班；每班组平均：' + fmt(total / teams) +
        ' 班；最多：' + fmt(max) + ' 班；最少：' + fmt(base) + ' 班；班次差：' + fmt(max - base) + ' 班';
    });

  /* 2. 轮休最少班组 */
  calc('shift-rotation-teams', 'office', '轮休最少班组',
    '每日班次数（个，1～24 的整数）,每人每周出勤（天，>0 且 ≤7）,每班工时（小时，>0 且 ≤24）；假设每周 7 天连续覆盖、各班组周均班次相同',
    '3,5,8',
    (daily, workDays, hours) => {
      int(daily, '每日班次数', 1, 24);
      posMax(workDays, '每人每周出勤', 7, ' 天');
      posMax(hours, '每班工时', 24, ' 小时');
      const need = daily * 7 / workDays;
      const teams = Math.ceil(need - 1e-12);
      const avgShifts = daily * 7 / teams;
      return '理论班组数：' + fmt(need) + ' 组；建议班组数：' + fmt(teams) +
        ' 组；每班组周均班次：' + fmt(avgShifts) + ' 班；每班组周均工时：' + fmt(avgShifts * hours) + ' 小时';
    });

  /* 3. 月度排班工时 */
  calc('shift-month-hours', 'office', '月度排班工时',
    '每日班次数（个，1～24 的整数）,月天数（天，1～31 的整数）,每班工时（小时，>0 且 ≤24）,每班人数（人，1～100000 的整数）,班组数（个，1～1000 的整数）；不含加班，月总人时 = 班次×工时×每班人数',
    '3,31,8,6,4',
    (daily, days, hours, people, teams) => {
      int(daily, '每日班次数', 1, 24);
      int(days, '月天数', 1, 31);
      posMax(hours, '每班工时', 24, ' 小时');
      int(people, '每班人数', 1, 100000);
      int(teams, '班组数', 1, 1000);
      const shifts = daily * days;
      const personHours = shifts * hours * people;
      return '月总班次：' + fmt(shifts) + ' 班；月总人时：' + fmt(personHours) +
        ' 人时；每班组月均班次：' + fmt(shifts / teams) + ' 班；每班组月均工时：' + fmt(personHours / teams) + ' 人时';
    });

  /* 4. 加班工时折算 */
  calc('shift-overtime', 'office', '加班工时折算',
    '正常工时（小时，0～744）,工作日加班（小时，0～744）,休息日加班（小时，0～744）,法定节假日加班（小时，0～744），四项合计 ≤744；按正常 1 倍、工作日 1.5 倍、休息日 2 倍、法定节假日 3 倍折算',
    '160,12,8,4',
    (normal, weekday, restday, holiday) => {
      zeroMax(normal, '正常工时', 744, ' 小时');
      zeroMax(weekday, '工作日加班', 744, ' 小时');
      zeroMax(restday, '休息日加班', 744, ' 小时');
      zeroMax(holiday, '法定节假日加班', 744, ' 小时');
      const total = normal + weekday + restday + holiday;
      if (!(total > 0)) fail('四项工时合计必须大于 0');
      if (total > 744) fail('四项工时合计不能超过 744 小时');
      const ot = weekday + restday + holiday;
      const weighted = normal + weekday * 1.5 + restday * 2 + holiday * 3;
      return '总工时：' + fmt(total) + ' 小时；折算计薪工时：' + fmt(weighted) +
        ' 小时；加班占比：' + fmt(ot / total * 100) + '%';
    });

  /* 5. 月度出勤工时 */
  calc('shift-attendance', 'office', '月度出勤工时',
    '应出勤天数（天，1～31 的整数）,实际到岗天数（天，0～31 的整数，≤应出勤）,标准班工时（小时，>0 且 ≤24）,迟到早退合计（分钟，0～44640）,加班工时（小时，0～744）；实际计薪工时 = 到岗天数×标准班工时 − 迟到早退÷60 + 加班工时',
    '22,21,8,45,6',
    (expected, actual, hours, lateMin, overtime) => {
      int(expected, '应出勤天数', 1, 31);
      int(actual, '实际到岗天数', 0, 31);
      if (actual > expected) fail('实际到岗天数不能大于应出勤天数');
      posMax(hours, '标准班工时', 24, ' 小时');
      zeroMax(lateMin, '迟到早退合计', 44640, ' 分钟');
      zeroMax(overtime, '加班工时', 744, ' 小时');
      if (lateMin > actual * hours * 60) fail('迟到早退合计不能超过实际到岗的计划工时');
      const due = expected * hours;
      const paid = actual * hours - lateMin / 60 + overtime;
      return '出勤率：' + fmt(actual / expected * 100) + '%；应出勤工时：' + fmt(due) +
        ' 小时；实际计薪工时：' + fmt(paid) + ' 小时';
    });

  /* 6. 跨天班次工时 */
  calc('shift-span-hours', 'office', '跨天班次工时',
    '上班时刻（时，0～24，不含 24）,下班时刻（时，0～24）,休息（分钟，0～1440）；下班时刻不晚于上班时刻按次日计算（相同视为 24 小时）',
    '22,6,30',
    (start, end, breakMin) => {
      fin(start, '上班时刻');
      if (!(start >= 0 && start < 24)) fail('上班时刻必须在 0～24 时之间（不含 24）');
      range(end, '下班时刻', 0, 24, ' 时');
      zeroMax(breakMin, '休息', 1440, ' 分钟');
      let span = end - start;
      const cross = span <= 0;
      if (cross) span += 24;
      const net = span - breakMin / 60;
      if (!(net > 0)) fail('休息时间必须小于在岗跨度');
      return '在岗跨度：' + fmt(span) + ' 小时；净工时：' + fmt(net) +
        ' 小时；跨天：' + (cross ? '是' : '否');
    });

  /* 7. 班次有效工时 */
  calc('shift-net-hours', 'office', '班次有效工时',
    '在岗跨度（小时，>0 且 ≤24）,休息（分钟，0～1440）,班前准备（分钟，0～1440）,班后交接（分钟，0～1440）；三项扣除合计必须小于在岗跨度，工时有效率 = 有效工时÷在岗跨度',
    '8,30,10,10',
    (span, restMin, prepMin, handoverMin) => {
      posMax(span, '在岗跨度', 24, ' 小时');
      zeroMax(restMin, '休息', 1440, ' 分钟');
      zeroMax(prepMin, '班前准备', 1440, ' 分钟');
      zeroMax(handoverMin, '班后交接', 1440, ' 分钟');
      const deduct = restMin + prepMin + handoverMin;
      const effective = span - deduct / 60;
      if (!(effective > 0)) fail('休息、班前准备与班后交接合计必须小于在岗跨度');
      return '有效工时：' + fmt(effective) + ' 小时；工时有效率：' + fmt(effective / span * 100) +
        '%；扣除合计：' + fmt(deduct) + ' 分钟';
    });

  /* 8. 夜班津贴 */
  calc('shift-night-pay', 'office', '夜班津贴',
    '月夜班次数（次，1～31 的整数）,每次夜班工时（小时，>0 且 ≤24）,时薪（元/小时，>0 且 ≤100000）,津贴系数（倍，0～5，每小时额外补贴的时薪倍数）',
    '8,8,25,0.5',
    (count, hours, wage, factor) => {
      int(count, '月夜班次数', 1, 31);
      posMax(hours, '每次夜班工时', 24, ' 小时');
      posMax(wage, '时薪', 100000, ' 元/小时');
      range(factor, '津贴系数', 0, 5, ' 倍');
      const total = count * hours;
      return '夜班总工时：' + fmt(total) + ' 小时；夜班津贴：' + fmt(total * wage * factor) +
        ' 元；小时津贴：' + fmt(wage * factor) + ' 元/小时';
    });

  /* ── 二、产能排程与换线（8 项） ── */

  /* 9. 班次产能测算 */
  calc('shift-capacity', 'office', '班次产能测算',
    '班次数（个，1～1000 的整数）,每班工时（小时，>0 且 ≤24）,产线数（条，1～1000 的整数）,单件节拍（秒/件，>0 且 ≤86400）,每班计划停机（分钟，0～1440，且小于每班工时）；理论产能 = 可用总秒数÷节拍，向下取整',
    '2,8,3,30,20',
    (shifts, hours, lines, takt, downMin) => {
      int(shifts, '班次数', 1, 1000);
      posMax(hours, '每班工时', 24, ' 小时');
      int(lines, '产线数', 1, 1000);
      posMax(takt, '单件节拍', 86400, ' 秒/件');
      zeroMax(downMin, '每班计划停机', 1440, ' 分钟');
      const netMin = hours * 60 - downMin;
      if (!(netMin > 0)) fail('每班计划停机必须小于每班工时');
      const totalHours = shifts * lines * netMin / 60;
      const output = Math.floor(shifts * lines * netMin * 60 / takt + 1e-9);
      return '单班净工时：' + fmt(netMin / 60) + ' 小时；可用总工时：' + fmt(totalHours) +
        ' 小时；理论产能：' + fmt(output) + ' 件';
    });

  /* 10. 需求节拍 */
  calc('shift-takt', 'office', '需求节拍',
    '每班有效工时（分钟，>0 且 ≤1440）,每班需求产量（件，1～1000000000 的整数）；需求节拍 = 有效工时×60÷需求产量，每小时需产出 = 3600÷节拍秒数',
    '450,900',
    (minutes, demand) => {
      posMax(minutes, '每班有效工时', 1440, ' 分钟');
      int(demand, '每班需求产量', 1, 1000000000);
      const takt = minutes * 60 / demand;
      return '需求节拍：' + fmt(takt) + ' 秒/件；每小时需产出：' + fmt(3600 / takt) + ' 件/小时';
    });

  /* 11. 产能负荷率 */
  calc('shift-capacity-load', 'office', '产能负荷率',
    '订单需求（件，1～1000000000 的整数）,单件节拍（秒/件，>0 且 ≤86400）,可用班次数（个，1～1000 的整数）,每班有效工时（小时，>0 且 ≤24）；负荷率可超过 100%，超过部分折算为产能缺口',
    '1200,30,2,7.5',
    (demand, takt, shifts, hours) => {
      int(demand, '订单需求', 1, 1000000000);
      posMax(takt, '单件节拍', 86400, ' 秒/件');
      int(shifts, '可用班次数', 1, 1000);
      posMax(hours, '每班有效工时', 24, ' 小时');
      const demandHours = demand * takt / 3600;
      const availableHours = shifts * hours;
      const capacity = Math.floor(availableHours * 3600 / takt + 1e-9);
      const gap = Math.max(0, demand - capacity);
      const spare = Math.max(0, capacity - demand);
      return '需求工时：' + fmt(demandHours) + ' 小时；可用工时：' + fmt(availableHours) +
        ' 小时；负荷率：' + fmt(demandHours / availableHours * 100) + '%；产能缺口：' + fmt(gap) +
        ' 件；产能富余：' + fmt(spare) + ' 件';
    });

  /* 12. 换线损失占比 */
  calc('shift-changeover', 'office', '换线损失占比',
    '换线次数（次，0～1000 的整数）,每次换线时间（分钟，>0 且 ≤1440）,计划生产时间（分钟，>0 且 ≤525600）；换线总时长不能超过计划生产时间',
    '6,25,450',
    (count, eachMin, plannedMin) => {
      int(count, '换线次数', 0, 1000);
      posMax(eachMin, '每次换线时间', 1440, ' 分钟');
      posMax(plannedMin, '计划生产时间', 525600, ' 分钟');
      const totalMin = count * eachMin;
      if (totalMin > plannedMin) fail('换线总时长不能超过计划生产时间');
      return '换线总时长：' + fmt(totalMin) + ' 分钟；换线损失率：' + fmt(totalMin / plannedMin * 100) +
        '%；剩余生产时间：' + fmt(Math.max(0, plannedMin - totalMin)) + ' 分钟';
    });

  /* 13. 含换线节拍 */
  calc('shift-changeover-takt', 'office', '含换线节拍',
    '生产批量（件，1～1000000000 的整数）,每次换线时间（分钟，0～1440）,单件生产节拍（秒/件，>0 且 ≤86400）,需求节拍（秒/件，>0 且 ≤86400）；含换线单件节拍 =（批量×节拍 + 换线秒数）÷批量，产能余量 =（需求节拍÷含换线节拍 − 1）×100%，负数表示不足',
    '500,30,10,15',
    (batch, changeMin, cycle, demandTakt) => {
      int(batch, '生产批量', 1, 1000000000);
      zeroMax(changeMin, '每次换线时间', 1440, ' 分钟');
      posMax(cycle, '单件生产节拍', 86400, ' 秒/件');
      posMax(demandTakt, '需求节拍', 86400, ' 秒/件');
      const totalSec = batch * cycle + changeMin * 60;
      const avgTakt = totalSec / batch;
      const margin = (demandTakt / avgTakt - 1) * 100;
      return '每批总耗时：' + fmt(totalSec / 60) + ' 分钟；含换线单件节拍：' + fmt(avgTakt) +
        ' 秒/件；产能余量：' + fmt(margin) + '%';
    });

  /* 14. 换线约束日产量 */
  calc('shift-changeover-capacity', 'office', '换线约束日产量',
    '每日可用时间（分钟，>0 且 ≤1440）,每次换线时间（分钟，0～1440）,单批批量（件，1～1000000000 的整数）,单件节拍（秒/件，>0 且 ≤86400）；每批先换线再生产，按整批排产，单批耗时超过每日可用时间则报错',
    '450,30,200,10',
    (dailyMin, changeMin, batch, takt) => {
      posMax(dailyMin, '每日可用时间', 1440, ' 分钟');
      zeroMax(changeMin, '每次换线时间', 1440, ' 分钟');
      int(batch, '单批批量', 1, 1000000000);
      posMax(takt, '单件节拍', 86400, ' 秒/件');
      const batchMin = batch * takt / 60 + changeMin;
      if (batchMin > dailyMin + 1e-9) fail('单批耗时（换线+生产）超过每日可用时间，无法完成一批');
      const batches = Math.floor(dailyMin / batchMin + 1e-9);
      const output = batches * batch;
      if (!Number.isSafeInteger(output)) fail('日产量超出精确计算范围，请增大节拍或减小批量');
      const share = batches * changeMin / dailyMin * 100;
      return '每批耗时：' + fmt(batchMin) + ' 分钟；每日可排批次：' + fmt(batches) +
        ' 批；日产量：' + fmt(output) + ' 件；换线时间占比：' + fmt(share) + '%';
    });

  /* 15. 换线改善收益 */
  calc('shift-smed-gain', 'office', '换线改善收益',
    '改善前换线时间（分钟/次，>0 且 ≤1440）,改善后换线时间（分钟/次，0～1440 且 ≤改善前）,每月换线次数（次，1～1000 的整数）,单件节拍（秒/件，>0 且 ≤86400）；节省时间按单件节拍折算可多产出的整件数',
    '45,15,40,20',
    (before, after, times, takt) => {
      posMax(before, '改善前换线时间', 1440, ' 分钟/次');
      zeroMax(after, '改善后换线时间', 1440, ' 分钟/次');
      if (after > before) fail('改善后换线时间不能大于改善前');
      int(times, '每月换线次数', 1, 1000);
      posMax(takt, '单件节拍', 86400, ' 秒/件');
      const savedEach = before - after;
      const savedHours = savedEach * times / 60;
      const extra = Math.floor(savedEach * times * 60 / takt + 1e-9);
      return '每次节省：' + fmt(savedEach) + ' 分钟；每月节省：' + fmt(savedHours) +
        ' 小时；每月可多产出：' + fmt(extra) + ' 件';
    });

  /* 16. 产线平衡率 */
  calc('shift-line-balance', 'office', '产线平衡率',
    '工位数（个，1～1000 的整数）,瓶颈工位工时（秒，>0 且 ≤86400）,各工位工时合计（秒，>0 且 ≥瓶颈工位工时、≤工位数×瓶颈工位工时）；平衡率 = 合计÷（工位数×瓶颈工时）×100%，理论最少工位 = 向上取整（合计÷瓶颈工时）',
    '6,60,250',
    (stations, bottleneck, total) => {
      int(stations, '工位数', 1, 1000);
      posMax(bottleneck, '瓶颈工位工时', 86400, ' 秒');
      pos(total, '各工位工时合计');
      if (total < bottleneck) fail('各工位工时合计不能小于瓶颈工位工时');
      const capacity = stations * bottleneck;
      if (total > capacity) fail('各工位工时合计不能超过 工位数×瓶颈工时');
      const balance = total / capacity * 100;
      const minStations = Math.ceil(total / bottleneck - 1e-12);
      return '平衡率：' + fmt(balance) + '%；平衡损失率：' + fmt(100 - balance) +
        '%；理论最少工位：' + fmt(minStations) + ' 个';
    });

  /* ── 三、设备利用率、OEE 与可靠性（9 项） ── */

  /* 17. 设备时间利用率 */
  calc('shift-time-util', 'office', '设备时间利用率',
    '计划可用时间（小时，>0 且 ≤8784）,实际运行时间（小时，0～8784 且 ≤计划可用时间）；时间利用率 = 实际运行时间÷计划可用时间×100%',
    '8,6.4',
    (planned, run) => {
      posMax(planned, '计划可用时间', 8784, ' 小时');
      zeroMax(run, '实际运行时间', 8784, ' 小时');
      if (run > planned) fail('实际运行时间不能大于计划可用时间');
      return '时间利用率：' + fmt(run / planned * 100) + '%；运行时间：' + fmt(run) +
        ' 小时；停机时间：' + fmt(planned - run) + ' 小时';
    });

  /* 18. 停机损失分析 */
  calc('shift-downtime', 'office', '停机损失分析',
    '计划运行时间（小时，>0 且 ≤8784）,故障停机（小时，0～8784）,换线停机（小时，0～8784）,待料停机（小时，0～8784）；各项停机合计不能超过计划运行时间，占比以总停机为分母',
    '40,2,4,1.5',
    (planned, fault, change, waiting) => {
      posMax(planned, '计划运行时间', 8784, ' 小时');
      zeroMax(fault, '故障停机', 8784, ' 小时');
      zeroMax(change, '换线停机', 8784, ' 小时');
      zeroMax(waiting, '待料停机', 8784, ' 小时');
      const total = fault + change + waiting;
      if (total > planned + 1e-9) fail('各项停机合计不能超过计划运行时间');
      const share = v => total > 0 ? v / total * 100 : 0;
      return '总停机：' + fmt(total) + ' 小时；停机率：' + fmt(total / planned * 100) +
        '%；故障占比：' + fmt(share(fault)) + '%；换线占比：' + fmt(share(change)) +
        '%；待料占比：' + fmt(share(waiting)) + '%';
    });

  /* 19. OEE 三率乘积 */
  calc('shift-oee', 'office', 'OEE 三率乘积',
    '时间开动率（%，0～100）,性能开动率（%，0～100）,合格品率（%，0～100）；OEE = 时间开动率×性能开动率×合格品率÷10000，距 100% 差距 = 100 − OEE（百分点）',
    '92,95,98',
    (availability, performance, quality) => {
      range(availability, '时间开动率', 0, 100, '%');
      range(performance, '性能开动率', 0, 100, '%');
      range(quality, '合格品率', 0, 100, '%');
      const oee = availability * performance * quality / 10000;
      return 'OEE：' + fmt(oee) + '%；距 100% 差距：' + fmt(100 - oee) + ' 个百分点';
    });

  /* 20. OEE 原始数据 */
  calc('shift-oee-raw', 'office', 'OEE 原始数据',
    '计划生产时间（分钟，>0 且 ≤527040）,停机时间（分钟，0～计划生产时间）,理论节拍（秒/件，>0 且 ≤86400）,总产量（件，0～1000000000 的整数）,合格品数（件，0～总产量的整数）；时间开动率 =（计划−停机）÷计划，性能开动率 = 总产量×理论节拍÷实际运行秒数，合格品率 = 合格品数÷总产量；总产量为 0 时后两率按 0 计，性能开动率超过 100% 视为数据不一致',
    '480,40,30,800,784',
    (plannedMin, downMin, takt, total, good) => {
      posMax(plannedMin, '计划生产时间', 527040, ' 分钟');
      zeroMax(downMin, '停机时间', 527040, ' 分钟');
      if (downMin > plannedMin) fail('停机时间不能大于计划生产时间');
      posMax(takt, '理论节拍', 86400, ' 秒/件');
      int(total, '总产量', 0, 1000000000);
      int(good, '合格品数', 0, 1000000000);
      if (good > total) fail('合格品数不能大于总产量');
      const runMin = plannedMin - downMin;
      if (!(runMin > 0) && total > 0) fail('停机时间等于计划生产时间时，总产量必须为 0');
      const availability = runMin / plannedMin * 100;
      let performance = 0;
      let quality = 0;
      if (runMin > 0 && total > 0) {
        performance = total * takt / (runMin * 60) * 100;
        if (performance > 100 + 1e-9) fail('性能开动率超过 100%，请检查理论节拍、产量或停机时间');
        performance = Math.min(100, performance);
        quality = good / total * 100;
      }
      const oee = availability * performance * quality / 10000;
      return '时间开动率：' + fmt(availability) + '%；性能开动率：' + fmt(performance) +
        '%；合格品率：' + fmt(quality) + '%；OEE：' + fmt(oee) + '%';
    });

  /* 21. TEEP 完全有效生产率 */
  calc('shift-teep', 'office', 'TEEP 完全有效生产率',
    'OEE（%，0～100）,计划生产时间（小时，0～8784）,日历时间（小时，>0 且 ≤8784，且不小于计划生产时间）；计划负荷率 = 计划生产时间÷日历时间×100%，TEEP = OEE×计划负荷率÷100%，未利用时间 = 日历时间−计划生产时间',
    '75,16,24',
    (oee, planned, calendar) => {
      range(oee, 'OEE', 0, 100, '%');
      zeroMax(planned, '计划生产时间', 8784, ' 小时');
      posMax(calendar, '日历时间', 8784, ' 小时');
      if (planned > calendar) fail('计划生产时间不能大于日历时间');
      const loading = planned / calendar * 100;
      return '计划负荷率：' + fmt(loading) + '%；TEEP：' + fmt(oee * planned / calendar) +
        '%；未利用时间：' + fmt(calendar - planned) + ' 小时';
    });

  /* 22. OEE 损失折算 */
  calc('shift-oee-loss', 'office', 'OEE 损失折算',
    '计划生产时间（小时，>0 且 ≤8784）,OEE（%，0～100）,理论节拍（秒/件，>0 且 ≤86400）；按 OEE 把计划时间折算为有效合格产出，损失时间 = 计划时间×（1−OEE÷100），产量均按整件向下取整',
    '8,65,30',
    (planned, oee, takt) => {
      posMax(planned, '计划生产时间', 8784, ' 小时');
      range(oee, 'OEE', 0, 100, '%');
      posMax(takt, '理论节拍', 86400, ' 秒/件');
      const idealPieces = Math.floor(planned * 3600 / takt + 1e-9);
      const goodPieces = Math.min(idealPieces, Math.floor(planned * 3600 * oee / 100 / takt + 1e-9));
      return '有效合格产出：' + fmt(goodPieces) + ' 件；损失时间：' + fmt(planned * (1 - oee / 100)) +
        ' 小时；损失产量：' + fmt(idealPieces - goodPieces) + ' 件';
    });

  /* 23. 平均故障间隔 MTBF */
  calc('shift-mtbf', 'office', '平均故障间隔 MTBF',
    '累计运行时间（小时，>0 且 ≤10000000）,故障次数（次，1～1000000 的整数）；MTBF = 累计运行时间÷故障次数，故障频次 = 故障次数÷累计运行时间×1000',
    '8760,6',
    (runHours, failures) => {
      posMax(runHours, '累计运行时间', 10000000, ' 小时');
      int(failures, '故障次数', 1, 1000000);
      return 'MTBF：' + fmt(runHours / failures) + ' 小时/次；故障频次：' +
        fmt(failures / runHours * 1000) + ' 次/千小时';
    });

  /* 24. 平均修复时间 MTTR */
  calc('shift-mttr', 'office', '平均修复时间 MTTR',
    '累计停机时间（小时，>0 且 ≤10000000）,修复次数（次，1～1000000 的整数）；MTTR = 累计停机时间÷修复次数',
    '18,12',
    (downHours, repairs) => {
      posMax(downHours, '累计停机时间', 10000000, ' 小时');
      int(repairs, '修复次数', 1, 1000000);
      const mttr = downHours / repairs;
      return 'MTTR：' + fmt(mttr) + ' 小时/次；折合分钟：' + fmt(mttr * 60) + ' 分钟/次';
    });

  /* 25. 设备固有可用度 */
  calc('shift-availability', 'office', '设备固有可用度',
    'MTBF 平均故障间隔（小时，>0 且 ≤10000000）,MTTR 平均修复时间（小时，0～10000000）；固有可用度 = MTBF÷（MTBF+MTTR）×100%',
    '1460,1.5',
    (mtbf, mttr) => {
      posMax(mtbf, '平均故障间隔', 10000000, ' 小时');
      zeroMax(mttr, '平均修复时间', 10000000, ' 小时');
      const a = mtbf / (mtbf + mttr) * 100;
      return '固有可用度：' + fmt(a) + '%；不可用度：' + fmt(100 - a) + '%';
    });

  /* ── 自测（node shifts.js） ── */
  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, message) => {
      if (ok) passed++;
      else { failed++; console.error('✗ ' + message); }
    };
    const by = Object.fromEntries(entries.map(e => [e.id, e]));

    check(entries.length === 25, '应注册 25 项，实际 ' + entries.length);
    check(new Set(entries.map(e => e.id)).size === entries.length, 'id 不应重复');
    check(new Set(entries.map(e => e.name)).size === entries.length, '名称不应重复');

    entries.forEach(e => {
      check(/^shift-/.test(e.id) && e.cat === 'office', e.id + ' 前缀/分类');
      check(typeof e.name === 'string' && e.name.trim() !== '' &&
        typeof e.desc === 'string' && e.desc.trim() !== '' && typeof e.fn === 'function', e.id + ' 定义完整');
      check(/（/.test(e.desc) && /[0-9]/.test(e.desc) && /[～≤≥>]/.test(e.desc), e.id + ' 描述应含参数、单位与范围');
      const raw = String(e.sample).split(/[,，]/).map(s => s.trim());
      const validNums = raw.length === e.fn.length && raw.every(t =>
        /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t) && Number.isFinite(Number(t)));
      check(validNums, e.id + ' 示例参数个数或格式不符');
      try {
        const out = e.fn(...raw.map(Number));
        check(typeof out === 'string' && out.trim() !== '' && !/NaN|Infinity|undefined/.test(out),
          e.id + ' 示例输出：' + out);
        check(out.includes('：'), e.id + ' 输出应含中文字段');
      } catch (err) {
        check(false, e.id + ' 示例执行异常：' + err.message);
      }
    });

    const run = (id, args) => by[id].fn(...args);
    const field = (s, label) => {
      const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = s.match(new RegExp(esc + '：([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?)', 'i'));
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

    /* 1. 班组轮班均衡 */
    near('shift-rotation-balance', [4, 3, 30], '周期总班次', 90);
    near('shift-rotation-balance', [4, 3, 30], '每班组平均', 22.5);
    near('shift-rotation-balance', [4, 3, 30], '最多', 23);
    near('shift-rotation-balance', [4, 3, 30], '最少', 22);
    near('shift-rotation-balance', [4, 3, 30], '班次差', 1);
    near('shift-rotation-balance', [5, 3, 30], '每班组平均', 18);
    near('shift-rotation-balance', [5, 3, 30], '班次差', 0);
    near('shift-rotation-balance', [2, 1, 3], '最多', 2);
    near('shift-rotation-balance', [2, 1, 3], '最少', 1);

    /* 2. 轮休最少班组 */
    near('shift-rotation-teams', [3, 5, 8], '理论班组数', 4.2);
    near('shift-rotation-teams', [3, 5, 8], '建议班组数', 5);
    near('shift-rotation-teams', [3, 5, 8], '每班组周均班次', 4.2);
    near('shift-rotation-teams', [3, 5, 8], '每班组周均工时', 33.6);
    near('shift-rotation-teams', [3, 7, 8], '建议班组数', 3);
    near('shift-rotation-teams', [3, 7, 8], '每班组周均工时', 56);
    near('shift-rotation-teams', [3, 6, 12], '理论班组数', 3.5);
    near('shift-rotation-teams', [3, 6, 12], '建议班组数', 4);
    near('shift-rotation-teams', [3, 6, 12], '每班组周均工时', 63);

    /* 3. 月度排班工时 */
    near('shift-month-hours', [3, 31, 8, 6, 4], '月总班次', 93);
    near('shift-month-hours', [3, 31, 8, 6, 4], '月总人时', 4464);
    near('shift-month-hours', [3, 31, 8, 6, 4], '每班组月均班次', 23.25);
    near('shift-month-hours', [3, 31, 8, 6, 4], '每班组月均工时', 1116);
    near('shift-month-hours', [2, 30, 12, 10, 7], '每班组月均工时', 2 * 30 * 12 * 10 / 7);

    /* 4. 加班工时折算 */
    near('shift-overtime', [160, 12, 8, 4], '总工时', 184);
    near('shift-overtime', [160, 12, 8, 4], '折算计薪工时', 206);
    near('shift-overtime', [160, 12, 8, 4], '加班占比', 24 / 184 * 100);
    near('shift-overtime', [100, 0, 0, 0], '折算计薪工时', 100);
    near('shift-overtime', [0, 0, 10, 0], '折算计薪工时', 20);
    near('shift-overtime', [0, 0, 0, 10], '加班占比', 100);

    /* 5. 月度出勤工时 */
    near('shift-attendance', [22, 21, 8, 45, 6], '出勤率', 21 / 22 * 100);
    near('shift-attendance', [22, 21, 8, 45, 6], '应出勤工时', 176);
    near('shift-attendance', [22, 21, 8, 45, 6], '实际计薪工时', 173.25);
    near('shift-attendance', [22, 0, 8, 0, 0], '出勤率', 0);
    near('shift-attendance', [22, 0, 8, 0, 6], '实际计薪工时', 6);
    near('shift-attendance', [22, 21, 8, 10080, 0], '实际计薪工时', 0);

    /* 6. 跨天班次工时 */
    near('shift-span-hours', [22, 6, 30], '在岗跨度', 8);
    near('shift-span-hours', [22, 6, 30], '净工时', 7.5);
    check(/跨天：是/.test(run('shift-span-hours', [22, 6, 30])), '22→6 应标记跨天');
    near('shift-span-hours', [8, 17, 60], '在岗跨度', 9);
    near('shift-span-hours', [8, 17, 60], '净工时', 8);
    check(/跨天：否/.test(run('shift-span-hours', [8, 17, 60])), '8→17 不应标记跨天');
    near('shift-span-hours', [16, 0, 0], '在岗跨度', 8);
    near('shift-span-hours', [0, 24, 60], '在岗跨度', 24);
    near('shift-span-hours', [0, 24, 60], '净工时', 23);
    near('shift-span-hours', [8, 8, 0], '在岗跨度', 24);
    near('shift-span-hours', [8.5, 17.25, 15], '在岗跨度', 8.75);
    near('shift-span-hours', [8.5, 17.25, 15], '净工时', 8.5);

    /* 7. 班次有效工时 */
    near('shift-net-hours', [8, 30, 10, 10], '有效工时', 8 - 50 / 60);
    near('shift-net-hours', [8, 30, 10, 10], '工时有效率', (8 - 50 / 60) / 8 * 100);
    near('shift-net-hours', [8, 30, 10, 10], '扣除合计', 50);
    near('shift-net-hours', [8, 0, 0, 0], '有效工时', 8);
    near('shift-net-hours', [8, 0, 0, 0], '工时有效率', 100);

    /* 8. 夜班津贴 */
    near('shift-night-pay', [8, 8, 25, 0.5], '夜班总工时', 64);
    near('shift-night-pay', [8, 8, 25, 0.5], '夜班津贴', 800);
    near('shift-night-pay', [8, 8, 25, 0.5], '小时津贴', 12.5);
    near('shift-night-pay', [8, 8, 25, 0], '夜班津贴', 0);
    near('shift-night-pay', [8, 8, 25, 0], '小时津贴', 0);

    /* 9. 班次产能测算 */
    near('shift-capacity', [2, 8, 3, 30, 20], '单班净工时', 460 / 60);
    near('shift-capacity', [2, 8, 3, 30, 20], '可用总工时', 46);
    near('shift-capacity', [2, 8, 3, 30, 20], '理论产能', 5520);
    near('shift-capacity', [1, 1, 1, 7, 0], '理论产能', 514);
    near('shift-capacity', [1, 8, 1, 30, 0], '理论产能', 960);

    /* 10. 需求节拍 */
    near('shift-takt', [450, 900], '需求节拍', 30);
    near('shift-takt', [450, 900], '每小时需产出', 120);
    near('shift-takt', [60, 100], '需求节拍', 36);
    near('shift-takt', [60, 100], '每小时需产出', 100);

    /* 11. 产能负荷率 */
    near('shift-capacity-load', [1200, 30, 2, 7.5], '需求工时', 10);
    near('shift-capacity-load', [1200, 30, 2, 7.5], '可用工时', 15);
    near('shift-capacity-load', [1200, 30, 2, 7.5], '负荷率', 10 / 15 * 100);
    near('shift-capacity-load', [1200, 30, 2, 7.5], '产能缺口', 0);
    near('shift-capacity-load', [1200, 30, 2, 7.5], '产能富余', 600);
    near('shift-capacity-load', [2000, 30, 2, 7.5], '负荷率', 2000 * 30 / 3600 / 15 * 100);
    near('shift-capacity-load', [2000, 30, 2, 7.5], '产能缺口', 200);
    near('shift-capacity-load', [2000, 30, 2, 7.5], '产能富余', 0);
    near('shift-capacity-load', [1800, 30, 2, 7.5], '负荷率', 100);
    near('shift-capacity-load', [1800, 30, 2, 7.5], '产能缺口', 0);
    near('shift-capacity-load', [1800, 30, 2, 7.5], '产能富余', 0);

    /* 12. 换线损失占比 */
    near('shift-changeover', [6, 25, 450], '换线总时长', 150);
    near('shift-changeover', [6, 25, 450], '换线损失率', 150 / 450 * 100);
    near('shift-changeover', [6, 25, 450], '剩余生产时间', 300);
    near('shift-changeover', [0, 25, 450], '换线损失率', 0);
    near('shift-changeover', [0, 25, 450], '剩余生产时间', 450);
    near('shift-changeover', [18, 25, 450], '换线损失率', 100);
    near('shift-changeover', [18, 25, 450], '剩余生产时间', 0);

    /* 13. 含换线节拍 */
    near('shift-changeover-takt', [500, 30, 10, 15], '每批总耗时', 6800 / 60);
    near('shift-changeover-takt', [500, 30, 10, 15], '含换线单件节拍', 13.6);
    near('shift-changeover-takt', [500, 30, 10, 15], '产能余量', (15 / 13.6 - 1) * 100);
    near('shift-changeover-takt', [100, 0, 10, 10], '含换线单件节拍', 10);
    near('shift-changeover-takt', [100, 0, 10, 10], '产能余量', 0);
    near('shift-changeover-takt', [100, 60, 10, 10], '含换线单件节拍', 46);
    near('shift-changeover-takt', [100, 60, 10, 10], '产能余量', (10 / 46 - 1) * 100);

    /* 14. 换线约束日产量 */
    near('shift-changeover-capacity', [450, 30, 200, 10], '每批耗时', 30 + 200 * 10 / 60);
    near('shift-changeover-capacity', [450, 30, 200, 10], '每日可排批次', 7);
    near('shift-changeover-capacity', [450, 30, 200, 10], '日产量', 1400);
    near('shift-changeover-capacity', [450, 30, 200, 10], '换线时间占比', 210 / 450 * 100);
    near('shift-changeover-capacity', [100, 0, 50, 12], '每日可排批次', 10);
    near('shift-changeover-capacity', [100, 0, 50, 12], '日产量', 500);
    near('shift-changeover-capacity', [30, 0, 180, 10], '每日可排批次', 1);
    near('shift-changeover-capacity', [30, 0, 180, 10], '日产量', 180);

    /* 15. 换线改善收益 */
    near('shift-smed-gain', [45, 15, 40, 20], '每次节省', 30);
    near('shift-smed-gain', [45, 15, 40, 20], '每月节省', 20);
    near('shift-smed-gain', [45, 15, 40, 20], '每月可多产出', 3600);
    near('shift-smed-gain', [30, 30, 10, 15], '每月节省', 0);
    near('shift-smed-gain', [30, 30, 10, 15], '每月可多产出', 0);
    near('shift-smed-gain', [45, 15, 40, 7], '每月可多产出', 10285);

    /* 16. 产线平衡率 */
    near('shift-line-balance', [6, 60, 250], '平衡率', 250 / 360 * 100);
    near('shift-line-balance', [6, 60, 250], '平衡损失率', 100 - 250 / 360 * 100);
    near('shift-line-balance', [6, 60, 250], '理论最少工位', 5);
    near('shift-line-balance', [5, 60, 300], '平衡率', 100);
    near('shift-line-balance', [5, 60, 300], '平衡损失率', 0);
    near('shift-line-balance', [5, 60, 300], '理论最少工位', 5);
    near('shift-line-balance', [3, 50, 60], '理论最少工位', 2);
    near('shift-line-balance', [3, 50, 100], '理论最少工位', 2);
    near('shift-line-balance', [3, 50, 150], '平衡率', 100);

    /* 17. 设备时间利用率 */
    near('shift-time-util', [8, 6.4], '时间利用率', 80);
    near('shift-time-util', [8, 6.4], '运行时间', 6.4);
    near('shift-time-util', [8, 6.4], '停机时间', 1.6);
    near('shift-time-util', [8, 0], '时间利用率', 0);
    near('shift-time-util', [8, 0], '停机时间', 8);
    near('shift-time-util', [8, 8], '时间利用率', 100);
    near('shift-time-util', [8, 8], '停机时间', 0);

    /* 18. 停机损失分析 */
    near('shift-downtime', [40, 2, 4, 1.5], '总停机', 7.5);
    near('shift-downtime', [40, 2, 4, 1.5], '停机率', 7.5 / 40 * 100);
    near('shift-downtime', [40, 2, 4, 1.5], '故障占比', 2 / 7.5 * 100);
    near('shift-downtime', [40, 2, 4, 1.5], '换线占比', 4 / 7.5 * 100);
    near('shift-downtime', [40, 2, 4, 1.5], '待料占比', 1.5 / 7.5 * 100);
    near('shift-downtime', [40, 0, 0, 0], '总停机', 0);
    near('shift-downtime', [40, 0, 0, 0], '停机率', 0);
    near('shift-downtime', [40, 0, 0, 0], '故障占比', 0);
    near('shift-downtime', [40, 10, 20, 10], '停机率', 100);
    near('shift-downtime', [40, 10, 20, 10], '故障占比', 25);

    /* 19. OEE 三率乘积 */
    near('shift-oee', [92, 95, 98], 'OEE', 85.652);
    near('shift-oee', [92, 95, 98], '距 100% 差距', 14.348);
    near('shift-oee', [100, 100, 100], 'OEE', 100);
    near('shift-oee', [100, 100, 100], '距 100% 差距', 0);
    near('shift-oee', [0, 90, 90], 'OEE', 0);
    near('shift-oee', [0, 90, 90], '距 100% 差距', 100);

    /* 20. OEE 原始数据 */
    near('shift-oee-raw', [480, 40, 30, 800, 784], '时间开动率', 440 / 480 * 100);
    near('shift-oee-raw', [480, 40, 30, 800, 784], '性能开动率', 800 * 30 / (440 * 60) * 100);
    near('shift-oee-raw', [480, 40, 30, 800, 784], '合格品率', 98);
    near('shift-oee-raw', [480, 40, 30, 800, 784], 'OEE', 490 / 600 * 100);
    near('shift-oee-raw', [480, 0, 30, 480, 480], '时间开动率', 100);
    near('shift-oee-raw', [480, 0, 30, 480, 480], '性能开动率', 50);
    near('shift-oee-raw', [480, 0, 30, 480, 480], '合格品率', 100);
    near('shift-oee-raw', [480, 0, 30, 480, 480], 'OEE', 50);
    near('shift-oee-raw', [100, 0, 30, 0, 0], '时间开动率', 100);
    near('shift-oee-raw', [100, 0, 30, 0, 0], '性能开动率', 0);
    near('shift-oee-raw', [100, 0, 30, 0, 0], '合格品率', 0);
    near('shift-oee-raw', [100, 0, 30, 0, 0], 'OEE', 0);
    near('shift-oee-raw', [480, 480, 30, 0, 0], '时间开动率', 0);
    near('shift-oee-raw', [480, 480, 30, 0, 0], 'OEE', 0);
    near('shift-oee-raw', [480, 40, 30, 800, 800], '合格品率', 100);
    near('shift-oee-raw', [100, 0, 30, 200, 200], '性能开动率', 100);
    near('shift-oee-raw', [100, 0, 30, 200, 200], 'OEE', 100);

    /* 21. TEEP 完全有效生产率 */
    near('shift-teep', [75, 16, 24], '计划负荷率', 16 / 24 * 100);
    near('shift-teep', [75, 16, 24], 'TEEP', 50);
    near('shift-teep', [75, 16, 24], '未利用时间', 8);
    near('shift-teep', [0, 16, 24], 'TEEP', 0);
    near('shift-teep', [80, 24, 24], '计划负荷率', 100);
    near('shift-teep', [80, 24, 24], 'TEEP', 80);
    near('shift-teep', [80, 24, 24], '未利用时间', 0);
    near('shift-teep', [80, 0, 24], 'TEEP', 0);
    near('shift-teep', [80, 0, 24], '未利用时间', 24);

    /* 22. OEE 损失折算 */
    near('shift-oee-loss', [8, 65, 30], '有效合格产出', 624);
    near('shift-oee-loss', [8, 65, 30], '损失时间', 2.8);
    near('shift-oee-loss', [8, 65, 30], '损失产量', 336);
    near('shift-oee-loss', [8, 100, 30], '有效合格产出', 960);
    near('shift-oee-loss', [8, 100, 30], '损失时间', 0);
    near('shift-oee-loss', [8, 100, 30], '损失产量', 0);
    near('shift-oee-loss', [8, 0, 30], '有效合格产出', 0);
    near('shift-oee-loss', [8, 0, 30], '损失时间', 8);
    near('shift-oee-loss', [8, 0, 30], '损失产量', 960);
    near('shift-oee-loss', [1, 50, 7], '有效合格产出', 257);
    near('shift-oee-loss', [1, 50, 7], '损失产量', 257);
    near('shift-oee-loss', [1, 50, 7], '损失时间', 0.5);

    /* 23. MTBF */
    near('shift-mtbf', [8760, 6], 'MTBF', 1460);
    near('shift-mtbf', [8760, 6], '故障频次', 6 / 8760 * 1000);
    near('shift-mtbf', [100, 4], 'MTBF', 25);
    near('shift-mtbf', [100, 4], '故障频次', 40);

    /* 24. MTTR */
    near('shift-mttr', [18, 12], 'MTTR', 1.5);
    near('shift-mttr', [18, 12], '折合分钟', 90);
    near('shift-mttr', [0.5, 2], 'MTTR', 0.25);
    near('shift-mttr', [0.5, 2], '折合分钟', 15);
    near('shift-mttr', [100, 3], 'MTTR', 100 / 3);
    near('shift-mttr', [100, 3], '折合分钟', 2000);

    /* 25. 固有可用度 */
    near('shift-availability', [1460, 1.5], '固有可用度', 1460 / 1461.5 * 100);
    near('shift-availability', [1460, 1.5], '不可用度', 1.5 / 1461.5 * 100);
    near('shift-availability', [100, 0], '固有可用度', 100);
    near('shift-availability', [100, 0], '不可用度', 0);
    near('shift-availability', [50, 50], '固有可用度', 50);
    near('shift-availability', [50, 50], '不可用度', 50);

    /* 参数校验与边界 */
    throws('shift-rotation-balance', [0, 3, 30], /班组数 必须是 1～1000 的整数/);
    throws('shift-rotation-balance', [2.5, 3, 30], /班组数 必须是/);
    throws('shift-rotation-balance', [4, 25, 30], /每日班次数 必须是 1～24 的整数/);
    throws('shift-rotation-balance', [4, 3, 0], /排班周期 必须是 1～366 的整数/);
    throws('shift-rotation-teams', [0, 5, 8], /每日班次数 必须是/);
    throws('shift-rotation-teams', [3, 0, 8], /每人每周出勤 必须大于 0 且不超过 7 天/);
    throws('shift-rotation-teams', [3, 8, 8], /每人每周出勤 必须大于 0 且不超过 7 天/);
    throws('shift-rotation-teams', [3, 5, 25], /每班工时 必须大于 0 且不超过 24 小时/);
    throws('shift-month-hours', [3, 32, 8, 6, 4], /月天数 必须是 1～31 的整数/);
    throws('shift-month-hours', [3, 31, 0, 6, 4], /每班工时 必须大于 0 且不超过 24 小时/);
    throws('shift-month-hours', [3, 31, 8, 0, 4], /每班人数 必须是/);
    throws('shift-month-hours', [3, 31, 8, 6, 0], /班组数 必须是/);
    throws('shift-overtime', [-1, 0, 0, 0], /正常工时 必须在 0～744 小时 之间/);
    throws('shift-overtime', [0, 0, 0, 0], /四项工时合计必须大于 0/);
    throws('shift-overtime', [700, 50, 0, 0], /四项工时合计不能超过 744 小时/);
    throws('shift-overtime', [0, 0, 0, 745], /法定节假日加班 必须在 0～744 小时 之间/);
    throws('shift-attendance', [22, 23, 8, 0, 0], /实际到岗天数不能大于应出勤天数/);
    throws('shift-attendance', [22, 21, 8, 10081, 0], /迟到早退合计不能超过实际到岗的计划工时/);
    throws('shift-attendance', [22, 21, 8, 44641, 0], /迟到早退合计 必须在 0～44640 分钟 之间/);
    throws('shift-attendance', [0, 0, 8, 0, 0], /应出勤天数 必须是 1～31 的整数/);
    throws('shift-span-hours', [24, 6, 0], /上班时刻必须在 0～24 时之间（不含 24）/);
    throws('shift-span-hours', [-1, 6, 0], /上班时刻必须在/);
    throws('shift-span-hours', [22, 25, 0], /下班时刻 必须在 0～24 时 之间/);
    throws('shift-span-hours', [22, 6, 481], /休息时间必须小于在岗跨度/);
    throws('shift-span-hours', [22, 6, -1], /休息 必须在 0～1440 分钟 之间/);
    throws('shift-net-hours', [8, 480, 0, 0], /合计必须小于在岗跨度/);
    throws('shift-net-hours', [8, 30, 10, 1441], /班后交接 必须在 0～1440 分钟 之间/);
    throws('shift-net-hours', [25, 0, 0, 0], /在岗跨度 必须大于 0 且不超过 24 小时/);
    throws('shift-night-pay', [0, 8, 25, 0.5], /月夜班次数 必须是 1～31 的整数/);
    throws('shift-night-pay', [8, 25, 25, 0.5], /每次夜班工时 必须大于 0 且不超过 24 小时/);
    throws('shift-night-pay', [8, 8, 0, 0.5], /时薪 必须大于 0 且不超过 100000 元\/小时/);
    throws('shift-night-pay', [8, 8, 25, 5.1], /津贴系数 必须在 0～5 倍 之间/);
    throws('shift-night-pay', [8, 8, 25, -0.1], /津贴系数 必须在 0～5 倍 之间/);
    throws('shift-capacity', [0, 8, 3, 30, 20], /班次数 必须是 1～1000 的整数/);
    throws('shift-capacity', [2, 8, 3, 0, 20], /单件节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-capacity', [2, 8, 3, 30, 480], /每班计划停机必须小于每班工时/);
    throws('shift-capacity', [2, 8, 3, 30, 481], /每班计划停机必须小于每班工时/);
    throws('shift-capacity', [2, 8, 3, 30, 1441], /每班计划停机 必须在 0～1440 分钟 之间/);
    throws('shift-takt', [0, 900], /每班有效工时 必须大于 0 且不超过 1440 分钟/);
    throws('shift-takt', [450, 0], /每班需求产量 必须是 1～1000000000 的整数/);
    throws('shift-takt', [450, 900.5], /每班需求产量 必须是/);
    throws('shift-capacity-load', [0, 30, 2, 7.5], /订单需求 必须是 1～1000000000 的整数/);
    throws('shift-capacity-load', [1200, 0, 2, 7.5], /单件节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-capacity-load', [1200, 30, 0, 7.5], /可用班次数 必须是 1～1000 的整数/);
    throws('shift-capacity-load', [1200, 30, 2, 0], /每班有效工时 必须大于 0 且不超过 24 小时/);
    throws('shift-changeover', [19, 25, 450], /换线总时长不能超过计划生产时间/);
    throws('shift-changeover', [-1, 25, 450], /换线次数 必须是 0～1000 的整数/);
    throws('shift-changeover', [6, 0, 450], /每次换线时间 必须大于 0 且不超过 1440 分钟/);
    throws('shift-changeover', [6, 25, 0], /计划生产时间 必须大于 0 且不超过 525600 分钟/);
    throws('shift-changeover-takt', [500, 30, 0, 15], /单件生产节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-changeover-takt', [500, 30, 10, 0], /需求节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-changeover-takt', [0, 30, 10, 15], /生产批量 必须是 1～1000000000 的整数/);
    throws('shift-changeover-takt', [500, 1441, 10, 15], /每次换线时间 必须在 0～1440 分钟 之间/);
    throws('shift-changeover-capacity', [30, 30, 100, 10], /超过每日可用时间/);
    throws('shift-changeover-capacity', [0, 30, 100, 10], /每日可用时间 必须大于 0 且不超过 1440 分钟/);
    throws('shift-changeover-capacity', [450, 30, 100, 0], /单件节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-smed-gain', [45, 50, 40, 20], /改善后换线时间不能大于改善前/);
    throws('shift-smed-gain', [0, 0, 40, 20], /改善前换线时间 必须大于 0 且不超过 1440 分钟\/次/);
    throws('shift-smed-gain', [45, -1, 40, 20], /改善后换线时间 必须在 0～1440 分钟\/次 之间/);
    throws('shift-smed-gain', [45, 15, 0, 20], /每月换线次数 必须是 1～1000 的整数/);
    throws('shift-line-balance', [6, 60, 361], /各工位工时合计不能超过 工位数×瓶颈工时/);
    throws('shift-line-balance', [6, 60, 50], /各工位工时合计不能小于瓶颈工位工时/);
    throws('shift-line-balance', [0, 60, 100], /工位数 必须是 1～1000 的整数/);
    throws('shift-line-balance', [6, 0, 100], /瓶颈工位工时 必须大于 0 且不超过 86400 秒/);
    throws('shift-time-util', [8, 9], /实际运行时间不能大于计划可用时间/);
    throws('shift-time-util', [0, 0], /计划可用时间 必须大于 0 且不超过 8784 小时/);
    throws('shift-time-util', [8, -1], /实际运行时间 必须在 0～8784 小时 之间/);
    throws('shift-downtime', [40, 10, 20, 11], /各项停机合计不能超过计划运行时间/);
    throws('shift-downtime', [40, -1, 0, 0], /故障停机 必须在 0～8784 小时 之间/);
    throws('shift-downtime', [0, 0, 0, 0], /计划运行时间 必须大于 0 且不超过 8784 小时/);
    throws('shift-oee', [101, 95, 98], /时间开动率 必须在 0～100% 之间/);
    throws('shift-oee', [92, -1, 98], /性能开动率 必须在 0～100% 之间/);
    throws('shift-oee', [92, 95, 100.1], /合格品率 必须在 0～100% 之间/);
    throws('shift-oee-raw', [480, 40, 30, 800, 801], /合格品数不能大于总产量/);
    throws('shift-oee-raw', [480, 481, 30, 0, 0], /停机时间不能大于计划生产时间/);
    throws('shift-oee-raw', [480, 480, 30, 1, 1], /停机时间等于计划生产时间时，总产量必须为 0/);
    throws('shift-oee-raw', [480, 0, 30, 1000, 1000], /性能开动率超过 100%/);
    throws('shift-oee-raw', [0, 0, 30, 1, 1], /计划生产时间 必须大于 0 且不超过 527040 分钟/);
    throws('shift-oee-raw', [480, 40, 0, 800, 784], /理论节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-teep', [101, 16, 24], /OEE 必须在 0～100% 之间/);
    throws('shift-teep', [75, 25, 24], /计划生产时间不能大于日历时间/);
    throws('shift-teep', [75, -1, 24], /计划生产时间 必须在 0～8784 小时 之间/);
    throws('shift-teep', [75, 16, 0], /日历时间 必须大于 0 且不超过 8784 小时/);
    throws('shift-oee-loss', [8, 65, 0], /理论节拍 必须大于 0 且不超过 86400 秒\/件/);
    throws('shift-oee-loss', [8, -0.1, 30], /OEE 必须在 0～100% 之间/);
    throws('shift-oee-loss', [0, 65, 30], /计划生产时间 必须大于 0 且不超过 8784 小时/);
    throws('shift-mtbf', [0, 6], /累计运行时间 必须大于 0 且不超过 10000000 小时/);
    throws('shift-mtbf', [8760, 1.5], /故障次数 必须是 1～1000000 的整数/);
    throws('shift-mtbf', [8760, 0], /故障次数 必须是 1～1000000 的整数/);
    throws('shift-mttr', [0, 12], /累计停机时间 必须大于 0 且不超过 10000000 小时/);
    throws('shift-mttr', [18, 0], /修复次数 必须是 1～1000000 的整数/);
    throws('shift-availability', [0, 1], /平均故障间隔 必须大于 0 且不超过 10000000 小时/);
    throws('shift-availability', [1460, -0.1], /平均修复时间 必须在 0～10000000 小时 之间/);
    throws('shift-availability', [1460, 10000001], /平均修复时间 必须在 0～10000000 小时 之间/);

    if (failed) {
      console.error('shifts.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('shifts.js 自测通过：' + passed + ' 项断言。');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
