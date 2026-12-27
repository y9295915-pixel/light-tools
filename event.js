/* event.js — 20 个会议活动筹备工具（cat: office，id: event-*）
 * 依赖全局 calc(id, cat, name, 参数说明, 示例, fn)；fn 参数个数须与示例一致。
 * 输入逐项校验类型与上下限；输出均为 1～2 行汇总文本，通道、分组、桌数、展位等设有规模上限，超限直接报错。
 */
(function () {
  'use strict';

  if (typeof calc !== 'function') throw new Error('event.js 依赖全局 calc 函数');

  function fail(message) {
    throw new Error(message);
  }

  function num(x, label, min, max) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    if (x < min || x > max) fail(label + '需在 ' + min + '～' + max + ' 之间');
    return x;
  }

  function int(x, label, min, max) {
    num(x, label, min, max);
    if (!Number.isSafeInteger(x)) fail(label + '必须是整数');
    return x;
  }

  function fmt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出范围，请检查输入');
    const rounded = Number(value.toPrecision(12));
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }

  // 规避 0.1 * 30 这类浮点误差，同时保留真实小数部分
  function ceilSafe(x) {
    const result = Math.ceil(x - Math.abs(x) * Number.EPSILON * 8 - 1e-12);
    return result === 0 ? 0 : result;
  }

  function floorSafe(x) {
    const result = Math.floor(x + Math.abs(x) * Number.EPSILON * 8 + 1e-12);
    return result === 0 ? 0 : result;
  }

  function pctCeil(base, rate) {
    return ceilSafe(base * rate / 100);
  }

  /* 1. 签到通道配置 */
  calc('event-checkin-lanes', 'office', '签到通道配置',
    '参会人数（人，1～100000）,人均核验时长（秒/人，1～600）,签到开放时长（分钟，1～720）,备用通道（条，0～20）',
    '600,45,30,1',
    function (people, seconds, minutes, reserve) {
      int(people, '参会人数', 1, 100000);
      num(seconds, '人均核验时长', 1, 600);
      num(minutes, '签到开放时长', 1, 720);
      int(reserve, '备用通道', 0, 20);
      const perLane = floorSafe(minutes * 60 / seconds);
      if (perLane < 1) fail('开放时长不足以完成一次核验');
      const base = Math.ceil(people / perLane);
      const lanes = base + reserve;
      if (lanes > 300) fail('所需通道超过 300 条，请延长签到时长或提高核验效率');
      return '开放通道：' + lanes + ' 条（基础 ' + base + ' 条 + 备用 ' + reserve + ' 条）；每条平均办理：' + fmt(people / base) + ' 人';
    });

  /* 2. 签到积压预测 */
  calc('event-checkin-queue', 'office', '签到积压预测',
    '到达人数（人，1～100000）,到达持续时长（分钟，1～720）,开放通道（条，1～100）,单通道核验（人/分钟，0.1～120）',
    '600,20,4,6',
    function (people, minutes, lanes, rate) {
      int(people, '到达人数', 1, 100000);
      num(minutes, '到达持续时长', 1, 720);
      int(lanes, '开放通道', 1, 100);
      num(rate, '单通道核验', 0.1, 120);
      const arrival = people / minutes;
      const service = lanes * rate;
      const raw = people - service * minutes;
      const backlog = raw > 1e-9 ? ceilSafe(raw) : 0;
      const wait = backlog / service;
      return '到达速率：' + fmt(arrival) + ' 人/分钟；服务能力：' + fmt(service) + ' 人/分钟\n'
        + '峰值积压：' + backlog + ' 人；最长等待：' + fmt(wait) + ' 分钟' + (backlog === 0 ? '（服务能力充足）' : '');
    });

  /* 3. 签到物料包 */
  calc('event-material-pack', 'office', '签到物料包',
    '参会人数（人，0～100000）,嘉宾人数（人，0～5000）,工作人员（人，0～5000）,备用率（%，0～50）',
    '180,20,15,10',
    function (attendees, guests, staff, rate) {
      int(attendees, '参会人数', 0, 100000);
      int(guests, '嘉宾人数', 0, 5000);
      int(staff, '工作人员', 0, 5000);
      num(rate, '备用率', 0, 50);
      const base = attendees + guests + staff;
      if (base < 1) fail('正式人数合计至少为 1 人');
      const spare = pctCeil(base, rate);
      const total = base + spare;
      return '物料袋：' + total + ' 个；胸牌挂绳：' + total + ' 套；会议手册：' + total + ' 本\n'
        + '正式 ' + base + ' 份 + 备用 ' + spare + ' 份（备用率 ' + fmt(rate) + '%）';
    });

  /* 4. 会议手册用纸 */
  calc('event-manual-paper', 'office', '会议手册用纸',
    '单份页数（页，1～500）,印刷份数（份，1～50000）,每张纸印面数（面，1～32）,加放率（%，0～30）',
    '24,300,4,5',
    function (pages, copies, faces, rate) {
      int(pages, '单份页数', 1, 500);
      int(copies, '印刷份数', 1, 50000);
      int(faces, '每张纸印面数', 1, 32);
      num(rate, '加放率', 0, 30);
      const impressions = pages * copies;
      const net = ceilSafe(impressions / faces);
      const extra = pctCeil(net, rate);
      return '净用纸：' + net + ' 张；加放：' + extra + ' 张；合计：' + (net + extra) + ' 张\n'
        + '总印面：' + impressions + ' 面（单份 ' + pages + ' 页 × ' + copies + ' 份）';
    });

  /* 5. 圆桌座位容量 */
  calc('event-table-seats', 'office', '圆桌座位容量',
    '圆桌直径（米，0.8～5）,每座弧长（米，0.3～2）,桌数（张，1～200）,参会人数（人，1～50000）',
    '1.8,0.6,15,120',
    function (diameter, spacing, tables, people) {
      num(diameter, '圆桌直径', 0.8, 5);
      num(spacing, '每座弧长', 0.3, 2);
      int(tables, '桌数', 1, 200);
      int(people, '参会人数', 1, 50000);
      const perTable = floorSafe(Math.PI * diameter / spacing);
      if (perTable < 1) fail('按当前桌径与每座弧长，每桌放不下 1 个座位');
      const total = perTable * tables;
      const diff = total - people;
      return '每桌座位：' + perTable + ' 个；总座位：' + total + ' 个；'
        + (diff >= 0 ? '余座：' + diff + ' 个' : '缺座：' + (-diff) + ' 个');
    });

  /* 6. 圆桌排布数量 */
  calc('event-table-layout', 'office', '圆桌排布数量',
    '场地长（米，5～300）,场地宽（米，5～300）,桌直径（米，0.8～5）,每桌座位（个，1～30）,桌间通道（米，0.5～10）,四周留空（米，0～20）',
    '24,18,1.8,10,1.5,1',
    function (length, width, diameter, seats, gap, margin) {
      num(length, '场地长', 5, 300);
      num(width, '场地宽', 5, 300);
      num(diameter, '桌直径', 0.8, 5);
      int(seats, '每桌座位', 1, 30);
      num(gap, '桌间通道', 0.5, 10);
      num(margin, '四周留空', 0, 20);
      const usableL = length - 2 * margin;
      const usableW = width - 2 * margin;
      if (usableL < diameter || usableW < diameter) fail('扣除四周留空后，场地放不下一张圆桌');
      const perRow = floorSafe((usableL + gap) / (diameter + gap));
      const rows = floorSafe((usableW + gap) / (diameter + gap));
      if (perRow < 1 || rows < 1) fail('按当前尺寸排不下完整圆桌');
      const total = perRow * rows;
      if (total > 500) fail('可排圆桌超过 500 张，超出本工具估算规模');
      return '每排 ' + perRow + ' 张 × ' + rows + ' 排 = ' + total + ' 张圆桌；可设座位：' + (total * seats) + ' 个';
    });

  /* 7. 桌签席卡用量 */
  calc('event-table-cards', 'office', '桌签席卡用量',
    '桌数（桌，1～200）,每桌人数（人，1～30）,备用率（%，0～50）',
    '35,10,10',
    function (tables, perTable, rate) {
      int(tables, '桌数', 1, 200);
      int(perTable, '每桌人数', 1, 30);
      num(rate, '备用率', 0, 50);
      const signSpare = pctCeil(tables, rate);
      const seatBase = tables * perTable;
      const seatSpare = pctCeil(seatBase, rate);
      return '桌签：' + (tables + signSpare) + ' 个（含备用 ' + signSpare + ' 个）；席卡：' + (seatBase + seatSpare)
        + ' 张（含备用 ' + seatSpare + ' 张）';
    });

  /* 8. 分组数量 */
  calc('event-group-count', 'office', '分组数量',
    '参会人数（人，1～100000）,每组人数（人，1～500）',
    '215,8',
    function (people, perGroup) {
      int(people, '参会人数', 1, 100000);
      int(perGroup, '每组人数', 1, 500);
      const groups = ceilSafe(people / perGroup);
      if (groups > 500) fail('分组数超过 500 组，请增大每组人数或分批组织');
      const last = people - perGroup * (groups - 1);
      return '需要 ' + groups + ' 组；平均每组 ' + fmt(people / groups) + ' 人；末组 ' + last + ' 人';
    });

  /* 9. 均衡分组 */
  calc('event-group-balance', 'office', '均衡分组',
    '参会人数（人，1～100000）,组数（组，1～500）',
    '215,27',
    function (people, groups) {
      int(people, '参会人数', 1, 100000);
      int(groups, '组数', 1, 500);
      if (groups > people) fail('组数不能大于参会人数，否则会出现空组');
      const base = Math.floor(people / groups);
      const rem = people % groups;
      if (rem === 0) return '共 ' + groups + ' 组，每组 ' + base + ' 人（完全均分）';
      return '共 ' + groups + ' 组：' + rem + ' 组各 ' + (base + 1) + ' 人，' + (groups - rem) + ' 组各 ' + base + ' 人';
    });

  /* 10. 分组轮次排期 */
  calc('event-group-rounds', 'office', '分组轮次排期',
    '参会人数（人，1～5000）,每组人数（人，1～500）,每组讨论时长（分钟，5～600）,可用场地（个，1～50）,可用总时长（分钟，5～1440）',
    '120,15,40,2,120',
    function (people, perGroup, duration, rooms, available) {
      int(people, '参会人数', 1, 5000);
      int(perGroup, '每组人数', 1, 500);
      int(duration, '每组讨论时长', 5, 600);
      int(rooms, '可用场地', 1, 50);
      int(available, '可用总时长', 5, 1440);
      const groups = ceilSafe(people / perGroup);
      if (groups > 200) fail('分组数超过 200 组，请增大每组人数或分批讨论');
      const rounds = ceilSafe(groups / rooms);
      const parallel = Math.min(groups, rooms);
      const needed = rounds * duration;
      const diff = available - needed;
      return '需分 ' + groups + ' 组，每轮并行 ' + parallel + ' 组，共 ' + rounds + ' 轮；所需 ' + needed + ' 分钟，'
        + (diff >= 0 ? '余量 ' + diff + ' 分钟' : '超出可用 ' + (-diff) + ' 分钟');
    });

  /* 11. 议程结束时刻 */
  calc('event-agenda-end', 'office', '议程结束时刻',
    '开始时刻（时，0～23，可填小数如 9.5）,净议程时长（分钟，1～720）,茶歇次数（次，0～20）,每次茶歇（分钟，0～60）,转场次数（次，0～20）,每次转场（分钟，0～30）',
    '9,150,2,15,3,5',
    function (start, net, breaks, tea, moves, move) {
      num(start, '开始时刻', 0, 23);
      int(net, '净议程时长', 1, 720);
      int(breaks, '茶歇次数', 0, 20);
      int(tea, '每次茶歇', 0, 60);
      int(moves, '转场次数', 0, 20);
      int(move, '每次转场', 0, 30);
      const total = net + breaks * tea + moves * move;
      if (total > 1440) fail('议程总时长超过 1440 分钟，请压缩或拆分');
      const endAbs = Math.round(start * 60) + total;
      const day = Math.floor(endAbs / 1440);
      const minutes = endAbs % 1440;
      const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
      const mm = String(minutes % 60).padStart(2, '0');
      return '结束时刻：' + (day > 0 ? '次日 ' : '') + hh + ':' + mm + '；总用时 ' + total + ' 分钟（议程 '
        + net + ' + 茶歇 ' + (breaks * tea) + ' + 转场 ' + (moves * move) + '）';
    });

  /* 12. 议程超时压缩 */
  calc('event-agenda-overrun', 'office', '议程超时压缩',
    '已超时（分钟，1～180）,剩余环节数（个，1～50）,原定剩余总时长（分钟，1～720）,可用机动时间（分钟，0～180）',
    '20,4,120,10',
    function (overrun, items, remaining, buffer) {
      num(overrun, '已超时', 1, 180);
      int(items, '剩余环节数', 1, 50);
      num(remaining, '原定剩余总时长', 1, 720);
      num(buffer, '可用机动时间', 0, 180);
      const compress = Math.max(0, overrun - buffer);
      if (compress >= remaining) fail('需压缩 ' + fmt(compress) + ' 分钟，剩余议程不足以吸收，请删减环节或另行补时');
      const revised = remaining - compress;
      const left = buffer > overrun ? buffer - overrun : 0;
      return '需压缩：' + fmt(compress) + ' 分钟；剩余议程：' + fmt(revised) + ' 分钟；' + items
        + ' 个环节平均：' + fmt(revised / items) + ' 分钟/个；机动结余：' + fmt(left) + ' 分钟';
    });

  /* 13. 展位可排数量 */
  calc('event-booth-layout', 'office', '展位可排数量',
    '展厅长（米，5～1000）,展厅宽（米，5～1000）,展位面宽（米，1～20）,展位进深（米，1～20）,通道宽（米，0.5～10）；按排内展位相连、展位间与排间留通道估算',
    '60,40,3,3,2',
    function (length, width, boothW, boothD, aisle) {
      num(length, '展厅长', 5, 1000);
      num(width, '展厅宽', 5, 1000);
      num(boothW, '展位面宽', 1, 20);
      num(boothD, '展位进深', 1, 20);
      num(aisle, '通道宽', 0.5, 10);
      const perRow = floorSafe((length + aisle) / (boothW + aisle));
      const rows = floorSafe((width + aisle) / (boothD + aisle));
      if (perRow < 1 || rows < 1) fail('按当前尺寸放不下完整展位');
      const total = perRow * rows;
      if (total > 2000) fail('可排展位超过 2000 个，超出本工具估算规模');
      return '每排 ' + perRow + ' 个 × ' + rows + ' 排 = ' + total + ' 个展位；单展位占地：' + fmt(boothW * boothD)
        + ' ㎡；展位净面积：' + fmt(total * boothW * boothD) + ' ㎡';
    });

  /* 14. 展位面积配比 */
  calc('event-booth-area', 'office', '展位面积配比',
    '展厅总面积（㎡，10～1000000）,展位数（个，1～2000）,单展位面积（㎡，1～500）',
    '2400,96,9',
    function (hall, booths, boothArea) {
      num(hall, '展厅总面积', 10, 1000000);
      int(booths, '展位数', 1, 2000);
      num(boothArea, '单展位面积', 1, 500);
      const net = booths * boothArea;
      if (net > hall) fail('展位净面积合计 ' + fmt(net) + ' ㎡，超过展厅总面积，请核对数据');
      const publicArea = hall - net;
      return '展位净面积：' + fmt(net) + ' ㎡；通道及公共面积：' + fmt(publicArea) + ' ㎡（占 '
        + (publicArea / hall * 100).toFixed(2) + '%）；单个展位：' + fmt(boothArea) + ' ㎡';
    });

  /* 15. 展位接待能力 */
  calc('event-booth-capacity', 'office', '展位接待能力',
    '展位数（个，1～2000）,每展位每小时接待（批/小时，1～120）,开放时长（小时，0.5～24）,预约总批次（批，0～1000000）',
    '96,8,8,5000',
    function (booths, rate, hours, booked) {
      int(booths, '展位数', 1, 2000);
      num(rate, '每展位每小时接待', 1, 120);
      num(hours, '开放时长', 0.5, 24);
      int(booked, '预约总批次', 0, 1000000);
      const capacity = floorSafe(booths * rate * hours);
      if (capacity < 1) fail('可接待批次不足 1 批，请核对参数');
      const diff = capacity - booked;
      return '可接待：' + capacity + ' 批；预约：' + booked + ' 批；占用率：' + (booked / capacity * 100).toFixed(2)
        + '%；' + (diff >= 0 ? '余量：' + diff + ' 批' : '缺口：' + (-diff) + ' 批');
    });

  /* 16. 活动预算拆分 */
  calc('event-budget-split', 'office', '活动预算拆分',
    '总预算（元，100～100000000）,场地占比（%，0～100）,餐饮占比（%，0～100）,物料占比（%，0～100）,其他占比（%，0～100）；四项占比合计不超过 100%',
    '120000,30,35,15,10',
    function (total, venue, food, stuff, other) {
      num(total, '总预算', 100, 100000000);
      num(venue, '场地占比', 0, 100);
      num(food, '餐饮占比', 0, 100);
      num(stuff, '物料占比', 0, 100);
      num(other, '其他占比', 0, 100);
      const sum = venue + food + stuff + other;
      if (sum > 100 + 1e-9) fail('四项占比合计 ' + fmt(sum) + '%，不能超过 100%');
      const rest = Math.max(0, 100 - sum);
      const amount = p => total * p / 100;
      return '场地：' + fmt(amount(venue)) + ' 元；餐饮：' + fmt(amount(food)) + ' 元；物料：' + fmt(amount(stuff))
        + ' 元；其他：' + fmt(amount(other)) + ' 元\n机动余额：' + fmt(amount(rest)) + ' 元（占比 ' + fmt(rest) + '%）';
    });

  /* 17. 工作人员配置 */
  calc('event-staffing', 'office', '工作人员配置',
    '参会人数（人，1～100000）,单人所服务参会者（人/人，1～500）,轮休系数（倍，1～3）',
    '600,50,1.5',
    function (people, serve, rotate) {
      int(people, '参会人数', 1, 100000);
      num(serve, '单人所服务参会者', 1, 500);
      num(rotate, '轮休系数', 1, 3);
      const onDuty = ceilSafe(people / serve);
      const total = ceilSafe(onDuty * rotate);
      if (total > 10000) fail('工作人员配置超过 10000 人，超出本工具估算规模');
      return '在岗工作人员：' + onDuty + ' 人；含轮休配置：' + total + ' 人（轮休系数 ' + fmt(rotate) + ' 倍）';
    });

  /* 18. 茶歇备餐量 */
  calc('event-catering', 'office', '茶歇备餐量',
    '参会人数（人，1～100000）,人均点心（个/人，0.5～20）,人均饮品（杯/人，0.5～20）,备用率（%，0～50）',
    '260,2,3,10',
    function (people, snacks, drinks, rate) {
      int(people, '参会人数', 1, 100000);
      num(snacks, '人均点心', 0.5, 20);
      num(drinks, '人均饮品', 0.5, 20);
      num(rate, '备用率', 0, 50);
      const snackBase = ceilSafe(people * snacks);
      const drinkBase = ceilSafe(people * drinks);
      const snackSpare = pctCeil(snackBase, rate);
      const drinkSpare = pctCeil(drinkBase, rate);
      return '点心：' + (snackBase + snackSpare) + ' 个（含备用 ' + snackSpare + ' 个）；饮品：' + (drinkBase + drinkSpare)
        + ' 杯（含备用 ' + drinkSpare + ' 杯）\n按 ' + people + ' 人、人均 ' + fmt(snacks) + ' 个点心 / ' + fmt(drinks)
        + ' 杯饮品、备用 ' + fmt(rate) + '% 备餐';
    });

  /* 19. 场地容纳人数 */
  calc('event-venue-capacity', 'office', '按面积估算参会人数',
    '场地面积（㎡，10～1000000）,人均使用面积（㎡/人，0.5～20）,报名人数（人，1～100000）',
    '600,1.5,380',
    function (area, perPerson, registered) {
      num(area, '场地面积', 10, 1000000);
      num(perPerson, '人均使用面积', 0.5, 20);
      int(registered, '报名人数', 1, 100000);
      const capacity = floorSafe(area / perPerson);
      if (capacity < 1) fail('按当前人均面积计算，场地容不下 1 人');
      if (capacity > 200000) fail('估算容纳人数超过 200000 人，超出本工具估算规模');
      const diff = capacity - registered;
      return '仅按面积估算（不代表场馆核定容量）：' + capacity + ' 人；报名：' + registered + ' 人；'
        + (diff >= 0 ? '余量：' + diff + ' 人' : '超员：' + (-diff) + ' 人');
    });

  /* 20. 报名候补测算 */
  calc('event-waitlist', 'office', '报名候补测算',
    '报名人数（人，1～100000）,预计到场率（%，1～100）,场地容量（人，1～100000）,候补人数（人，0～50000）',
    '480,85,450,40',
    function (registered, rate, capacity, waitlist) {
      int(registered, '报名人数', 1, 100000);
      num(rate, '预计到场率', 1, 100);
      int(capacity, '场地容量', 1, 100000);
      int(waitlist, '候补人数', 0, 50000);
      const expected = ceilSafe(registered * rate / 100);
      const diff = capacity - expected;
      if (diff < 0) return '预计到场：' + expected + ' 人；超出场地容量：' + (-diff) + ' 人；候补可转正：0 人';
      const admit = Math.min(waitlist, diff);
      return '预计到场：' + expected + ' 人；容量余量：' + diff + ' 人；候补可转正：' + admit + ' 人；转正后余量：' + (diff - admit) + ' 人';
    });
})();
