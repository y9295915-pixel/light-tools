/* education.js — 20 个教学成绩统计、错题分析、考试排座与课时安排工具
 * 依赖全局 calc 函数（参数：id, cat, name, 参数说明, 示例, fn），由其按 fn.length 解析逗号分隔的有限数字。
 * 全部工具归类 office，编号统一使用 edu- 前缀；比例按 12 位有效数字输出，计数与课时按整数校验。
 */
(function () {
  'use strict';

  if (typeof calc !== 'function') throw new Error('缺少全局 calc');

  function fail(message) {
    throw new Error(message);
  }

  function finite(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    return x;
  }

  /* 统一范围校验：integerOnly 为 true 时要求安全整数 */
  function check(x, label, min, max, integerOnly) {
    finite(x, label);
    if (integerOnly && !Number.isSafeInteger(x)) fail(label + '必须是整数');
    if (x < min || x > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return x;
  }

  function fmt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出范围，请检查输入');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function gcd(a, b) {
    while (b) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a;
  }

  /* ==================== 一、教学成绩统计（5 个） ==================== */

  /* 1. 班级平均分 = 总分 / 实考人数 */
  calc('edu-grade-average', 'office', '班级平均分',
    '总分（分，0～100000000）,实考人数（人，正整数）', '3560,42',
    function (total, count) {
      check(total, '总分', 0, 100000000, false);
      check(count, '实考人数', 1, 100000, true);
      return '平均分：' + fmt(total / count) + ' 分（' + fmt(count) + ' 人）';
    });

  /* 2. 及格率 = 及格人数 / 实考人数 */
  calc('edu-grade-pass', 'office', '及格率',
    '及格人数（人，非负整数）,实考人数（人，正整数）；不含缺考', '36,42',
    function (passed, total) {
      check(passed, '及格人数', 0, 1000000, true);
      check(total, '实考人数', 1, 1000000, true);
      if (passed > total) fail('及格人数不能超过实考人数');
      return '及格率：' + fmt(passed / total * 100) + '%；及格 ' + fmt(passed)
        + ' 人，不及格 ' + fmt(total - passed) + ' 人';
    });

  add('edu-grade-excellent','office','成绩分段与优秀率','首行填及格线,优秀线，第二行填各人成绩，逗号分隔','60,90\n55,60,82,90,97',{
    '统计':s=>{
      const lines=s.trim().split(/\r?\n/)
      if(lines.length!==2)fail('请输入两行数据')
      const [limits,scores]=lines.map(line=>line.split(/[,，]/).map(x=>{
        if(!x.trim()||!Number.isFinite(+x)||+x<0)fail('分数须为非负数')
        return +x
      }))
      if(limits.length!==2||limits[0]>=limits[1])fail('及格线须低于优秀线')
      const low=scores.filter(x=>x<limits[0]).length, high=scores.filter(x=>x>=limits[1]).length
      return '未及格 '+low+' 人，及格但未达优秀 '+(scores.length-low-high)+' 人，优秀 '+high+' 人，优秀率 '+fmt(high/scores.length*100)+'%'
    }
  });

  /* 4. 加权总评 = 平时×权重 + 期中×权重 + 期末×权重，三项权重合计 100% */
  calc('edu-grade-weighted', 'office', '加权总评',
    '平时成绩（分）,期中成绩（分）,期末成绩（分）,平时权重（%）,期中权重（%）,期末权重（%）；成绩 0～100，权重 0～100 且合计 100',
    '85,78,90,30,20,50',
    function (regular, midterm, finalScore, wRegular, wMidterm, wFinal) {
      check(regular, '平时成绩', 0, 100, false);
      check(midterm, '期中成绩', 0, 100, false);
      check(finalScore, '期末成绩', 0, 100, false);
      check(wRegular, '平时权重', 0, 100, false);
      check(wMidterm, '期中权重', 0, 100, false);
      check(wFinal, '期末权重', 0, 100, false);
      var weightSum = wRegular + wMidterm + wFinal;
      if (Math.abs(weightSum - 100) > 1e-9) fail('三项权重之和必须等于 100%');
      var score = (regular * wRegular + midterm * wMidterm + finalScore * wFinal) / 100;
      return '加权总评：' + fmt(score) + ' 分';
    });

  /* 5. 标准分 Z =（个人成绩 - 班级平均分）/ 班级标准差 */
  calc('edu-grade-zscore', 'office', '标准分',
    '个人成绩（分，0～1000）,班级平均分（分，0～1000）,班级标准差（分，>0 且不超过 1000）', '86,75,8',
    function (score, mean, sd) {
      check(score, '个人成绩', 0, 1000, false);
      check(mean, '班级平均分', 0, 1000, false);
      check(sd, '班级标准差', 0, 1000, false);
      if (!(sd > 0)) fail('班级标准差必须大于 0');
      var z = (score - mean) / sd;
      if (!Number.isFinite(z)) fail('计算结果超出范围，请检查班级标准差是否过小');
      var diff = score - mean;
      var relation = diff > 0
        ? '高于均分 ' + fmt(diff) + ' 分'
        : diff < 0 ? '低于均分 ' + fmt(-diff) + ' 分' : '与均分相同';
      return '标准分（Z 分）：' + fmt(z) + '（' + relation + '）';
    });

  /* ==================== 二、错题分析（5 个） ==================== */

  /* 6. 错题率与正确率 */
  calc('edu-mistake-rate', 'office', '错题率',
    '错题数（题，非负整数）,总题数（题，正整数）', '7,25',
    function (wrong, total) {
      check(wrong, '错题数', 0, 1000000, true);
      check(total, '总题数', 1, 1000000, true);
      if (wrong > total) fail('错题数不能超过总题数');
      var right = total - wrong;
      return '错题率：' + fmt(wrong / total * 100) + '%；正确率：' + fmt(right / total * 100)
        + '%；做对 ' + fmt(right) + ' 题';
    });

  /* 7. 错题订正率 */
  calc('edu-mistake-corrected', 'office', '错题订正率',
    '已订正错题数（题，非负整数）,错题总数（题，正整数）', '18,25',
    function (corrected, total) {
      check(corrected, '已订正错题数', 0, 1000000, true);
      check(total, '错题总数', 1, 1000000, true);
      if (corrected > total) fail('已订正错题数不能超过错题总数');
      return '订正率：' + fmt(corrected / total * 100) + '%；已订正 ' + fmt(corrected)
        + ' 题，待订正 ' + fmt(total - corrected) + ' 题';
    });

  /* 8. 错题重做正确率 */
  calc('edu-mistake-redo', 'office', '错题重做正确率',
    '重做正确题数（题，非负整数）,重做题数（题，正整数）', '15,20',
    function (right, total) {
      check(right, '重做正确题数', 0, 1000000, true);
      check(total, '重做题数', 1, 1000000, true);
      if (right > total) fail('重做正确题数不能超过重做题数');
      return '重做正确率：' + fmt(right / total * 100) + '%；已掌握 ' + fmt(right)
        + ' 题，仍需巩固 ' + fmt(total - right) + ' 题';
    });

  /* 9. 错题平均失分 = 错题失分合计 / 错题数 */
  calc('edu-mistake-loss', 'office', '错题平均失分',
    '错题失分合计（分，0～1000000）,错题数（题，正整数）', '34,8',
    function (loss, wrong) {
      check(loss, '错题失分合计', 0, 1000000, false);
      check(wrong, '错题数', 1, 1000000, true);
      return '平均每题失分：' + fmt(loss / wrong) + ' 分；错题共失 ' + fmt(loss) + ' 分';
    });

  /* 10. 错题追分题数：向上取整，允许小数分值 */
  calc('edu-mistake-target', 'office', '错题追分题数',
    '当前得分（分，0～1000）,目标得分（分，0～1000，需高于当前得分）,每题分值（分，>0 且不超过 1000）', '72,85,3',
    function (current, target, each) {
      check(current, '当前得分', 0, 1000, false);
      check(target, '目标得分', 0, 1000, false);
      check(each, '每题分值', 0, 1000, false);
      if (!(each > 0)) fail('每题分值必须大于 0');
      if (!(target > current)) fail('目标得分必须高于当前得分');
      var raw = (target - current) / each;
      var rounded = Math.round(raw);
      var needed = Math.abs(raw - rounded) < 1e-9 ? rounded : Math.ceil(raw);
      if (needed < 1) needed = 1;
      if (!Number.isSafeInteger(needed) || needed > 1000000) fail('所需题数超过 1000000，请检查分差与每题分值');
      return '至少需再做对：' + fmt(needed) + ' 题；可追 ' + fmt(needed * each)
        + ' 分，达到 ' + fmt(current + needed * each) + ' 分';
    });

  /* ==================== 三、考试排座（5 个） ==================== */

  /* 11. 考场数量：按满场编排，末考场可不足 */
  calc('edu-seat-rooms', 'office', '考场数量',
    '考生人数（人，正整数）,每考场座位数（个，1～10000）', '185,30',
    function (candidates, capacity) {
      check(candidates, '考生人数', 1, 1000000, true);
      check(capacity, '每考场座位数', 1, 10000, true);
      var rooms = Math.ceil(candidates / capacity);
      var last = candidates - (rooms - 1) * capacity;
      var empty = rooms * capacity - candidates;
      return '考场数量：' + fmt(rooms) + ' 个；末考场 ' + fmt(last) + ' 人；余座 ' + fmt(empty) + ' 个';
    });

  /* 12. 排座行列：按每排座位数向上取整排数 */
  calc('edu-seat-rows', 'office', '排座行列',
    '考生人数（人，正整数）,每排座位数（个，1～1000）', '185,12',
    function (candidates, perRow) {
      check(candidates, '考生人数', 1, 1000000, true);
      check(perRow, '每排座位数', 1, 1000, true);
      var rows = Math.ceil(candidates / perRow);
      var fullBeforeLast = Math.floor((candidates - 1) / perRow);
      var last = candidates - fullBeforeLast * perRow;
      return '共 ' + fmt(rows) + ' 排；' + (fullBeforeLast ? '前 ' + fmt(fullBeforeLast) + ' 排满座，' : '')
        + '末排 ' + fmt(last) + ' 人（每排 ' + fmt(perRow) + ' 个座位）';
    });

  /* 13. 考场号范围：从起始考场号连续编排 */
  calc('edu-seat-room-range', 'office', '考场号范围',
    '考生人数（人，正整数）,每考场人数（人，1～10000）,起始考场号（号，1～9999）', '185,30,11',
    function (candidates, perRoom, start) {
      check(candidates, '考生人数', 1, 1000000, true);
      check(perRoom, '每考场人数', 1, 10000, true);
      check(start, '起始考场号', 1, 9999, true);
      var rooms = Math.ceil(candidates / perRoom);
      var end = start + rooms - 1;
      if (end > 9999) fail('末考场号超过 9999，请减少考场数量或提高每考场人数');
      var last = candidates - (rooms - 1) * perRoom;
      var range = rooms > 1 ? fmt(start) + ' 至 ' + fmt(end) + ' 号' : fmt(start) + ' 号';
      return '考场号范围：' + range + '；共 ' + fmt(rooms) + ' 个考场；末考场 ' + fmt(last) + ' 人';
    });

  /* 14. 监考人数：考场监考 + 备用监考 */
  calc('edu-seat-invigilators', 'office', '监考人数',
    '考场数（个，1～10000）,每考场监考人数（人，1～20）,备用监考人数（人，0～1000）', '7,2,2',
    function (rooms, perRoom, reserve) {
      check(rooms, '考场数', 1, 10000, true);
      check(perRoom, '每考场监考人数', 1, 20, true);
      check(reserve, '备用监考人数', 0, 1000, true);
      var onDuty = rooms * perRoom;
      return '监考总人数：' + fmt(onDuty + reserve) + ' 人；其中考场监考 ' + fmt(onDuty)
        + ' 人（' + fmt(rooms) + ' 个考场 × ' + fmt(perRoom) + ' 人），备用 ' + fmt(reserve) + ' 人';
    });

  /* 15. 隔位就座容量：相邻考生之间留 gap 个空座，每排可坐 floor((座位数 + gap) / (gap + 1)) 人 */
  calc('edu-seat-spacing', 'office', '隔位就座容量',
    '每排座位数（个，1～200）,排数（排，1～50）,相邻考生间隔空座数（个，0～20；0 表示不留空）', '30,8,1',
    function (seatsPerRow, rows, gap) {
      check(seatsPerRow, '每排座位数', 1, 200, true);
      check(rows, '排数', 1, 50, true);
      check(gap, '相邻考生间隔空座数', 0, 20, true);
      var perRow = Math.floor((seatsPerRow + gap) / (gap + 1));
      return '可安排考生：' + fmt(perRow * rows) + ' 人；每排 ' + fmt(perRow) + ' 人（'
        + fmt(seatsPerRow) + ' 座，间隔 ' + fmt(gap) + ' 个空座），共 ' + fmt(rows) + ' 排';
    });

  /* ==================== 四、课时安排（5 个） ==================== */

  /* 16. 学期总课时 = 周课时 × 教学周数 - 扣除课时 */
  calc('edu-hours-total', 'office', '学期总课时',
    '周课时（节/周，1～60）,教学周数（周，1～60）,扣除课时（节，非负整数，不超过周课时×教学周数）', '4,20,6',
    function (weekly, weeks, deducted) {
      check(weekly, '周课时', 1, 60, true);
      check(weeks, '教学周数', 1, 60, true);
      check(deducted, '扣除课时', 0, 3600, true);
      var gross = weekly * weeks;
      if (deducted > gross) fail('扣除课时不能超过周课时与教学周数的乘积（' + gross + ' 节）');
      return '学期总课时：' + fmt(gross - deducted) + ' 节（周课时 ' + fmt(weekly) + ' 节 × '
        + fmt(weeks) + ' 周 = ' + fmt(gross) + ' 节，扣除 ' + fmt(deducted) + ' 节）';
    });

  /* 17. 教学周数 = 总课时 / 每周课时，向上取整 */
  calc('edu-hours-weeks', 'office', '教学周数',
    '总课时（节，1～100000）,每周课时（节/周，1～60）', '74,4',
    function (total, weekly) {
      check(total, '总课时', 1, 100000, true);
      check(weekly, '每周课时', 1, 60, true);
      var weeks = Math.ceil(total / weekly);
      var last = total - (weeks - 1) * weekly;
      var spare = weeks * weekly - total;
      return '所需教学周数：' + fmt(weeks) + ' 周；末周 ' + fmt(last) + ' 节（每周 '
        + fmt(weekly) + ' 节），剩余容量 ' + fmt(spare) + ' 节';
    });

  /* 18. 每周所需课时 = 剩余课时 / 剩余周数，向上取整，并给出实际完成周数 */
  calc('edu-hours-weekly', 'office', '每周所需课时',
    '剩余课时（节，1～100000）,剩余教学周数（周，1～60）；所需周课时不超过 60 节', '74,18',
    function (remaining, weeks) {
      check(remaining, '剩余课时', 1, 100000, true);
      check(weeks, '剩余教学周数', 1, 60, true);
      var weekly = Math.ceil(remaining / weeks);
      if (weekly > 60) fail('所需周课时超过 60 节，请增加剩余教学周数或减少剩余课时');
      var usedWeeks = Math.ceil(remaining / weekly);
      var last = remaining - (usedWeeks - 1) * weekly;
      var spareWeeks = weeks - usedWeeks;
      return '每周需排：' + fmt(weekly) + ' 节；按此进度 ' + fmt(usedWeeks) + ' 周可完成（末周 '
        + fmt(last) + ' 节），剩余机动 ' + fmt(spareWeeks) + ' 周';
    });

  /* 19. 课时进度 = 已授课时 / 计划总课时 */
  calc('edu-hours-progress', 'office', '课时进度',
    '已授课时（节，非负整数）,计划总课时（节，正整数，且不小于已授课时）', '56,80',
    function (done, total) {
      check(done, '已授课时', 0, 1000000, true);
      check(total, '计划总课时', 1, 1000000, true);
      if (done > total) fail('已授课时不能超过计划总课时');
      return '课时进度：' + fmt(done / total * 100) + '%；已授 ' + fmt(done) + ' 节，剩余 '
        + fmt(total - done) + ' 节（共 ' + fmt(total) + ' 节）';
    });

  /* 20. 理实课时占比：理论课时与实训课时的占比及化简比 */
  calc('edu-hours-ratio', 'office', '理实课时占比',
    '理论课时（节，非负整数）,实训课时（节，非负整数）；两者不能同时为 0', '32,48',
    function (theory, practice) {
      check(theory, '理论课时', 0, 1000000, true);
      check(practice, '实训课时', 0, 1000000, true);
      var total = theory + practice;
      if (total === 0) fail('理论课时与实训课时不能同时为 0');
      var divisor = gcd(theory, practice);
      return '总课时：' + fmt(total) + ' 节；理论 ' + fmt(theory) + ' 节（' + fmt(theory / total * 100)
        + '%），实训 ' + fmt(practice) + ' 节（' + fmt(practice / total * 100) + '%）；理实比 '
        + fmt(theory / divisor) + ':' + fmt(practice / divisor);
    });
})();
