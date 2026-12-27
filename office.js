/* office.js — 20 个办公计算工具
 * 依赖全局 calc 函数（参数：id, cat, name, 参数说明, 示例, fn），由其按 fn.length 解析逗号分隔的有限数字。
 * 输出统一带单位；项目工期、项目排期、剩余任务工期按整天向上取整。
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

  function integer(x, label, min) {
    finite(x, label);
    if (!Number.isSafeInteger(x)) fail(label + '必须是整数');
    if (x < min) fail(min === 0 ? label + '不能为负数' : label + '必须大于 0');
    return x;
  }

  function percent(x, label) {
    finite(x, label);
    if (!(x > 0 && x <= 100)) fail(label + '必须大于 0 且不超过 100');
    return x;
  }

  function dailyHours(x, label) {
    positive(x, label);
    if (x > 24) fail(label + '不能超过 24 小时');
    return x;
  }

  function fmt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  /* 1. 分页数量 */
  calc('off-page', 'office', '分页数量',
    '总记录数（条）,每页条数（条）', '93,10',
    function (total, perPage) {
      integer(total, '总记录数', 0);
      integer(perPage, '每页条数', 1);
      return fmt(Math.ceil(total / perPage)) + ' 页';
    });

  /* 2. 打印页码范围 */
  calc('off-print-range', 'office', '打印页码范围',
    '起始页码（页）,结束页码（页）,打印份数（份）', '3,12,2',
    function (start, end, copies) {
      integer(start, '起始页码', 1);
      integer(end, '结束页码', 1);
      integer(copies, '打印份数', 1);
      if (start > end) fail('起始页码不能大于结束页码');
      var pages = end - start + 1;
      return '每份：' + fmt(pages) + ' 页；共 ' + fmt(copies) + ' 份：' + fmt(pages * copies) + ' 页';
    });

  /* 3. 拼版张数 */
  calc('off-imposition', 'office', '拼版张数',
    '文档页数（页）,每张面数（面）', '30,8',
    function (pages, perSheet) {
      integer(pages, '文档页数', 1);
      integer(perSheet, '每张面数', 1);
      var sheets = Math.ceil(pages / perSheet);
      var padded = sheets * perSheet;
      return '拼版张数：' + fmt(sheets) + ' 张\n'
        + '补白页数：' + fmt(padded - pages) + ' 页\n'
        + '拼版总页数：' + fmt(padded) + ' 页';
    });

  /* 4. 书脊厚度 */
  calc('off-spine', 'office', '书脊厚度',
    '内页总页数（页）,每张纸厚度（mm）,封面厚度（mm）', '200,0.1,0.5',
    function (pages, paper, cover) {
      integer(pages, '内页总页数', 1);
      positive(paper, '每张纸厚度');
      nonnegative(cover, '封面厚度');
      var leaves = Math.ceil(pages / 2);
      var inner = leaves * paper;
      return '书脊厚度：' + fmt(inner + cover) + ' mm（内页 ' + fmt(leaves) + ' 张，'
        + fmt(inner) + ' mm；封面 ' + fmt(cover) + ' mm）';
    });

  /* 5. 文稿页数估算 */
  calc('off-doc-pages', 'office', '文稿页数估算',
    '总字数（字）,每行字数（字/行）,每页行数（行/页）', '12000,40,30',
    function (chars, perLine, lines) {
      integer(chars, '总字数', 0);
      integer(perLine, '每行字数', 1);
      integer(lines, '每页行数', 1);
      var perPage = perLine * lines;
      if (!Number.isSafeInteger(perPage)) fail('每页字数超出可计算范围');
      return '预计页数：' + fmt(Math.ceil(chars / perPage)) + ' 页（每页 ' + fmt(perPage) + ' 字）';
    });

  /* 6. 阅读时长 */
  calc('off-reading', 'office', '文稿阅读时长',
    '总字数（字）,阅读速度（字/分钟）', '18000,300',
    function (chars, speed) {
      integer(chars, '总字数', 0);
      positive(speed, '阅读速度');
      return '阅读时长：' + fmt(chars / speed) + ' 分钟';
    });

  /* 7. 演讲时长 */
  calc('off-speech', 'office', '演讲时长',
    '讲稿字数（字）,语速（字/分钟）,预留缓冲（分钟）', '3000,200,5',
    function (chars, speed, buffer) {
      integer(chars, '讲稿字数', 0);
      positive(speed, '语速');
      nonnegative(buffer, '预留缓冲');
      return '预计演讲时长：' + fmt(chars / speed + buffer) + ' 分钟';
    });

  /* 8. 工时合计 */
  calc('off-work-hours', 'office', '工时合计',
    '工作天数（天）,每天工时（小时）,加班工时（小时）', '21,8,6',
    function (days, hours, overtime) {
      integer(days, '工作天数', 0);
      dailyHours(hours, '每天工时');
      nonnegative(overtime, '加班工时');
      return '总工时：' + fmt(days * hours + overtime) + ' 小时；其中加班：' + fmt(overtime) + ' 小时';
    });

  /* 9. 人工成本 */
  calc('off-labor-cost', 'office', '人工成本',
    '投入人数（人）,每人工时（小时）,平均时薪（元/小时）', '5,8,50',
    function (people, hours, wage) {
      integer(people, '投入人数', 1);
      positive(hours, '每人工时');
      positive(wage, '平均时薪');
      var personHours = people * hours;
      return '人工成本：' + fmt(personHours * wage) + ' 元；合计 ' + fmt(personHours) + ' 人时';
    });

  /* 10. 工时利用率 */
  calc('off-workload', 'office', '工时利用率',
    '总工时（小时）,有效工时（小时）', '160,128',
    function (total, effective) {
      positive(total, '总工时');
      nonnegative(effective, '有效工时');
      if (effective > total) fail('有效工时不能大于总工时');
      return '工时利用率：' + fmt(effective / total * 100) + '%；非有效工时：' + fmt(total - effective) + ' 小时';
    });

  /* 11. 会议时长 */
  calc('off-meeting-length', 'office', '会议时长',
    '议题数（个）,每项平均时长（分钟）,休息次数（次）,每次休息（分钟）', '4,25,2,5',
    function (topics, each, breaks, rest) {
      integer(topics, '议题数', 1);
      positive(each, '每项平均时长');
      integer(breaks, '休息次数', 0);
      nonnegative(rest, '每次休息');
      return '会议总时长：' + fmt(topics * each + breaks * rest) + ' 分钟';
    });

  /* 12. 会议成本 */
  calc('off-meeting-cost', 'office', '会议成本',
    '参会人数（人）,平均时薪（元/小时）,会议时长（分钟）', '8,60,90',
    function (people, wage, minutes) {
      integer(people, '参会人数', 1);
      positive(wage, '平均时薪');
      positive(minutes, '会议时长');
      return '会议成本：' + fmt(people * wage * minutes / 60) + ' 元';
    });

  /* 13. 表决门槛 */
  calc('off-vote', 'office', '表决门槛',
    '会议应到人数（人）,实到人数（人）,通过比例（%）', '20,18,60',
    function (expected, actual, ratio) {
      integer(expected, '应到人数', 1);
      integer(actual, '实到人数', 1);
      if (actual > expected) fail('实到人数不能大于应到人数');
      percent(ratio, '通过比例');
      return '出席率：' + fmt(actual / expected * 100) + '%；赞成票门槛：'
        + fmt(Math.ceil(actual * ratio / 100)) + ' 票';
    });

  /* 14. 议程分配 */
  calc('off-agenda', 'office', '议程分配',
    '会议总时长（分钟）,议题数（个）,预留机动（分钟）', '90,4,10',
    function (total, topics, buffer) {
      positive(total, '会议总时长');
      integer(topics, '议题数', 1);
      nonnegative(buffer, '预留机动');
      if (buffer >= total) fail('预留机动必须小于会议总时长');
      var available = total - buffer;
      return '每个议题平均：' + fmt(available / topics) + ' 分钟；可用时长：' + fmt(available) + ' 分钟';
    });

  /* 15. 项目工期 */
  calc('off-project-days', 'office', '项目工期',
    '总工作量（人时）,投入人数（人）,每人每天工时（小时）', '120,3,8',
    function (work, people, hours) {
      positive(work, '总工作量');
      integer(people, '投入人数', 1);
      dailyHours(hours, '每人每天工时');
      var capacity = people * hours;
      return '预计工期：' + fmt(Math.ceil(work / capacity)) + ' 天；每日产能：' + fmt(capacity) + ' 人时';
    });

  /* 16. 项目缓冲 */
  calc('off-buffer', 'office', '项目缓冲',
    '估算工期（天）,缓冲比例（%，0～100）', '10,20',
    function (base, ratio) {
      positive(base, '估算工期');
      finite(ratio, '缓冲比例');
      if (!(ratio >= 0 && ratio <= 100)) fail('缓冲比例必须在 0% 到 100% 之间');
      var buffer = base * ratio / 100;
      return '缓冲工期：' + fmt(buffer) + ' 天；总工期：' + fmt(base + buffer) + ' 天';
    });

  /* 17. 项目排期（每项任务由 1 人独立完成，同批并行） */
  calc('off-parallel', 'office', '项目排期',
    '每项任务由 1 人独立完成、同批并行；任务数（个）,每项任务工时（人时）,投入人数（人）,每人每天工时（小时）', '5,6,2,8',
    function (tasks, taskHours, people, hours) {
      integer(tasks, '任务数', 1);
      positive(taskHours, '每项任务工时');
      integer(people, '投入人数', 1);
      dailyHours(hours, '每人每天工时');
      var batches = Math.ceil(tasks / people);
      return '并行批次：' + fmt(batches) + ' 批；预计工期：'
        + fmt(Math.ceil(batches * taskHours / hours)) + ' 天';
    });

  /* 18. 任务进度 */
  calc('off-progress', 'office', '任务进度',
    '已完成任务数（个）,总任务数（个）', '36,60',
    function (done, total) {
      integer(done, '已完成任务数', 0);
      integer(total, '总任务数', 1);
      if (done > total) fail('已完成任务数不能大于总任务数');
      return '完成率：' + fmt(done / total * 100) + '%；未完成：' + fmt(total - done) + ' 个';
    });

  /* 19. 进度预测 */
  calc('off-forecast', 'office', '进度预测',
    '已完成任务数（个）,总任务数（个）,已用天数（天）', '20,50,4',
    function (done, total, elapsed) {
      integer(done, '已完成任务数', 1);
      integer(total, '总任务数', 1);
      positive(elapsed, '已用天数');
      if (done > total) fail('已完成任务数不能大于总任务数');
      var remaining = (total - done) * elapsed / done;
      return '当前完成率：' + fmt(done / total * 100) + '%；预计剩余：'
        + fmt(remaining) + ' 天；预计总工期：' + fmt(elapsed + remaining) + ' 天';
    });

  /* 20. 剩余任务工期 */
  calc('off-remaining', 'office', '剩余任务工期',
    '剩余任务数（个）,每项任务工时（人时）,投入人数（人）,每人每天工时（小时）', '12,4,3,8',
    function (tasks, taskHours, people, hours) {
      integer(tasks, '剩余任务数', 1);
      positive(taskHours, '每项任务工时');
      integer(people, '投入人数', 1);
      dailyHours(hours, '每人每天工时');
      var work = tasks * taskHours;
      return '剩余工作量：' + fmt(work) + ' 人时；预计工期：'
        + fmt(Math.ceil(work / (people * hours))) + ' 天';
    });
})();
