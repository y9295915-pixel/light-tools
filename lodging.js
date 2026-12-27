/* lodging.js — 酒店与民宿房态、客房周转及入住统计轻工具（40 项，cat=office，id=lodging-*）
 * 浏览器经典脚本 IIFE，沿用全局 add(id, cat, name, desc, sample, actions)。
 * 每项只有一个「计算」动作：输入文本，返回带单位的非空中文结果；所有校验报错均为中文。
 * 覆盖：房态与预订、客房周转与保洁、入住与经营统计、前厅与运营补充。
 * 说明：结果为按输入口径计算的运营统计，不含定价、投资或其他财务建议。
 */
(function () {
  'use strict';

  if (typeof add !== 'function') throw new Error('缺少全局 add 函数，请先加载工具框架');

  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw new Error(message); }

  function norm(input) {
    return String(input == null ? '' : input).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字，请检查输入数量级');
    var d = digits == null ? 2 : digits;
    var n = Number(value.toFixed(d));
    return String(Object.is(n, -0) ? 0 : n);
  }

  function signed(value, digits) {
    var s = fmt(value, digits);
    return Number(s) > 0 ? '+' + s : s;
  }

  function pct(part, total, digits) {
    if (!(total > 0)) fail('计算百分比时总量必须大于 0');
    return fmt(part / total * 100, digits == null ? 2 : digits) + '%';
  }

  function ceilSafe(value) {
    if (!(value > 0)) return 0;
    var nearest = Math.round(value);
    if (nearest > 0) {
      var tol = Math.max(1e-12, Math.abs(value) * Number.EPSILON * 32);
      if (Math.abs(value - nearest) <= tol) return nearest;
    }
    return Math.ceil(value);
  }

  function finiteNum(token, label) {
    var s = String(token == null ? '' : token).trim();
    if (!s) fail(label + '不能为空');
    if (!NUM_RE.test(s)) fail(label + '不是有效数字：' + s);
    var v = Number(s);
    if (!Number.isFinite(v)) fail(label + '超出可计算范围：' + s);
    return v;
  }

  function nonneg(token, label, max) {
    var v = finiteNum(token, label);
    var hi = max == null ? 1e12 : max;
    if (v < 0) fail(label + '不能为负数');
    if (v > hi) fail(label + '不能超过 ' + hi);
    return v;
  }

  function pos(token, label, max) {
    var v = finiteNum(token, label);
    var hi = max == null ? 1e12 : max;
    if (!(v > 0)) fail(label + '必须大于 0');
    if (v > hi) fail(label + '不能超过 ' + hi);
    return v;
  }

  function between(token, label, lo, hi) {
    var v = finiteNum(token, label);
    if (v < lo || v > hi) fail(label + '须在 ' + lo + '～' + hi + ' 之间');
    return v;
  }

  function uint(token, label, min, max) {
    var s = String(token == null ? '' : token).trim();
    if (!s) fail(label + '不能为空');
    if (!/^\d+$/.test(s)) fail(label + '必须是非负整数');
    var v = Number(s);
    if (!Number.isSafeInteger(v)) fail(label + '超出整数范围');
    if (v < min || v > max) fail(label + '须为 ' + min + '～' + max + ' 的整数');
    return v;
  }

  function tokens(input) {
    var s = norm(input).trim();
    if (!s) fail('输入不能为空');
    return s.split(/[\s,，;；、]+/).filter(Boolean);
  }

  function args(input, labels) {
    var t = tokens(input);
    if (t.length !== labels.length) {
      fail('需要 ' + labels.length + ' 项数值（' + labels.join('、') + '），实际输入 ' + t.length + ' 项');
    }
    return t;
  }

  function lines(input, label, maxLines) {
    var raw = norm(input);
    if (raw.length > 300000) fail('输入过长，请控制在 300000 个字符以内');
    var out = raw.split('\n').map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 0; });
    if (!out.length) fail(label + '不能为空');
    if (out.length > maxLines) fail(label + '最多 ' + maxLines + ' 行，请分批处理');
    return out;
  }

  function cells(line) {
    return line.split(/[,，\t]/).map(function (x) { return x.trim(); });
  }

  function parseClock(token, label) {
    var s = String(token == null ? '' : token).trim();
    var m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
    if (!m) fail(label + '须为 HH:MM 格式（00:00～24:00）');
    var h = Number(m[1]), min = Number(m[2]);
    if (h > 24 || (h === 24 && min !== 0)) fail(label + '须在 00:00～24:00 之间');
    return h * 60 + min;
  }

  function fmtClock(total) {
    var days = Math.floor(total / 1440);
    var rem = total - days * 1440;
    var h = Math.floor(rem / 60), m = rem % 60;
    var hm = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    if (days === 0) return hm;
    if (days === 1) return '次日' + hm;
    return '第' + (days + 1) + '天' + hm;
  }

  /* ================= 一、房态与预订（10 项） ================= */

  add('lodging-room-status', 'office', '房态结构统计',
    '逐行输入「房号,状态」，状态可用：空净、空脏、在住、维修、停用（或 VC、VD、OC、OOO、OS）；输出各状态间数（间）、占比（%）及出租率（%）。',
    `101,空净
102,空净
103,空脏
104,空脏
201,在住
202,在住
203,在住
204,维修
205,停用
206,空净`,
    {'计算': input => {
      var ls = lines(input, '房态数据', 5000);
      var order = ['空净', '空脏', '在住', '维修', '停用'];
      var counts = {'空净': 0, '空脏': 0, '在住': 0, '维修': 0, '停用': 0};
      var alias = {VC: '空净', VD: '空脏', OC: '在住', OOO: '维修', OS: '停用'};
      var seen = new Set();
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「房号,状态」两列');
        var room = c[0], rawState = c[1];
        if (!room) fail('第 ' + (i + 1) + ' 行房号不能为空');
        if (/\s/.test(room)) fail('第 ' + (i + 1) + ' 行房号不能包含空白字符');
        if (seen.has(room)) fail('第 ' + (i + 1) + ' 行房号重复：' + room);
        seen.add(room);
        var raw = rawState.toUpperCase();
        var state = Object.prototype.hasOwnProperty.call(counts, rawState) ? rawState : alias[raw];
        if (!state) fail('第 ' + (i + 1) + ' 行状态「' + rawState + '」不支持，可用：空净、空脏、在住、维修、停用');
        counts[state]++;
      });
      var total = ls.length;
      var blocked = counts['维修'] + counts['停用'];
      var sellable = total - blocked;
      if (sellable <= 0) fail('没有可售房，无法计算出租率（维修与停用房过多）');
      var out = ['房态结构（共 ' + total + ' 间）'];
      order.forEach(function (key) {
        out.push(key + '：' + counts[key] + ' 间（' + pct(counts[key], total) + '）');
      });
      out.push('可售房：' + sellable + ' 间；在住房：' + counts['在住'] + ' 间；出租率：' + pct(counts['在住'], sellable));
      out.push('不可用房：' + blocked + ' 间（' + pct(blocked, total) + '）');
      return out.join('\n');
    }});

  add('lodging-overbooking', 'office', '超预订测算',
    '总房数（间）、已订房数（间）、预计取消间数（间）、预计未到间数（间）、安全余量间数（间）；输出可超售间数（间）、预订上限（间）和尚可接受预订间数（间）。',
    '80,82,6,2,2',
    {'计算': input => {
      var a = args(input, ['总房数', '已订房数', '预计取消间数', '预计未到间数', '安全余量间数']);
      var rooms = uint(a[0], '总房数', 1, 1000000);
      var booked = uint(a[1], '已订房数', 0, 2000000);
      var cancel = uint(a[2], '预计取消间数', 0, 2000000);
      var noshow = uint(a[3], '预计未到间数', 0, 2000000);
      var buffer = uint(a[4], '安全余量间数', 0, 2000000);
      if (cancel > booked) fail('预计取消间数不能超过已订房数');
      if (noshow > booked) fail('预计未到间数不能超过已订房数');
      if (cancel + noshow > booked) fail('预计取消与预计未到间数之和不能超过已订房数');
      var expectedLoss = cancel + noshow;
      var extra = Math.max(0, expectedLoss - buffer);
      var limit = rooms + extra;
      var remaining = limit - booked;
      var out = [
        '预计净流失：' + expectedLoss + ' 间（取消 ' + cancel + ' 间 + 未到 ' + noshow + ' 间）；可超售：' + extra + ' 间',
        '预订上限：' + limit + ' 间；当前已订：' + booked + ' 间'
      ];
      if (remaining >= 0) out.push('尚可接受预订：' + remaining + ' 间');
      else out.push('已超出预订上限：' + (booked - limit) + ' 间');
      return out.join('\n');
    }});

  add('lodging-arrival-peak', 'office', '到店时段峰值',
    '逐行输入「时段,到店间数（间）」，按时间顺序填写；输出总到店间数（间）、峰值时段及占比（%）、累计 50% 与 80% 到店所在时段。',
    `14:00-15:00,12
15:00-16:00,28
16:00-17:00,35
17:00-18:00,18
18:00-19:00,7`,
    {'计算': input => {
      var ls = lines(input, '到店时段数据', 96);
      var seen = new Set(), arr = [], total = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「时段,到店间数」两列');
        var label = c[0];
        if (!label) fail('第 ' + (i + 1) + ' 行时段不能为空');
        if (label.length > 30) fail('第 ' + (i + 1) + ' 行时段不能超过 30 个字符');
        if (seen.has(label)) fail('第 ' + (i + 1) + ' 行时段重复：' + label);
        seen.add(label);
        var n = uint(c[1], '到店间数', 0, 1000000);
        arr.push({label: label, n: n});
        total += n;
      });
      if (total <= 0) fail('到店间数合计必须大于 0');
      var peak = arr[0];
      arr.forEach(function (x) { if (x.n > peak.n) peak = x; });
      var cum = 0, at50 = '', at80 = '';
      arr.forEach(function (x) {
        cum += x.n;
        if (!at50 && cum * 2 >= total) at50 = x.label;
        if (!at80 && cum * 5 >= total * 4) at80 = x.label;
      });
      return [
        '总到店：' + total + ' 间；时段数：' + arr.length + ' 个；场均：' + fmt(total / arr.length, 1) + ' 间/时段',
        '峰值时段：' + peak.label + '（' + peak.n + ' 间，占 ' + pct(peak.n, total) + '）',
        '累计 50% 到店所在时段：' + at50 + '；累计 80% 到店所在时段：' + at80
      ].join('\n');
    }});

  add('lodging-booking-funnel', 'office', '预订履约统计',
    '预订间数（间）、取消间数（间）、未到间数（间）、实际入住间数（间）；三项结果之和须等于预订间数，输出取消率、未到率与履约率（%）。',
    '100,5,2,93',
    {'计算': input => {
      var a = args(input, ['预订间数', '取消间数', '未到间数', '实际入住间数']);
      var booked = uint(a[0], '预订间数', 1, 100000000);
      var cancel = uint(a[1], '取消间数', 0, 100000000);
      var noshow = uint(a[2], '未到间数', 0, 100000000);
      var actual = uint(a[3], '实际入住间数', 0, 100000000);
      if (cancel + noshow + actual !== booked) fail('取消间数、未到间数与实际入住间数之和必须等于预订间数');
      return [
        '预订间数：' + booked + ' 间',
        '取消：' + cancel + ' 间（' + pct(cancel, booked) + '）；未到：' + noshow + ' 间（' + pct(noshow, booked) + '）',
        '实际入住：' + actual + ' 间；履约率：' + pct(actual, booked)
      ].join('\n');
    }});

  add('lodging-alos', 'office', '平均入住晚数',
    '已售房晚数（间夜）、离店订单数（单）；输出平均入住晚数（晚/单，即 ALOS）。',
    '360,120',
    {'计算': input => {
      var a = args(input, ['已售房晚数', '离店订单数']);
      var nights = uint(a[0], '已售房晚数', 1, 1000000000);
      var orders = uint(a[1], '离店订单数', 1, 100000000);
      return '平均入住晚数：' + fmt(nights / orders, 2) + ' 晚/单（已售 ' + nights + ' 间夜 ÷ 离店 ' + orders + ' 单）';
    }});

  add('lodging-stay-extension', 'office', '离店变动分析',
    '应离房间数（间）、续住间数（间）、提前离房间数（间）；续住与提前离店之和不能超过应离房间数，输出续住率、提前离店率、正常离店率及净留存率（%）。',
    '200,24,8',
    {'计算': input => {
      var a = args(input, ['应离房间数', '续住间数', '提前离房间数']);
      var due = uint(a[0], '应离房间数', 1, 100000000);
      var ext = uint(a[1], '续住间数', 0, due);
      var early = uint(a[2], '提前离房间数', 0, due);
      if (ext + early > due) fail('续住间数与提前离房间数之和不能超过应离房间数');
      var normal = due - ext - early;
      return [
        '续住率：' + pct(ext, due) + '（' + ext + ' 间）；提前离店率：' + pct(early, due) + '（' + early + ' 间）',
        '正常离店：' + normal + ' 间（' + pct(normal, due) + '）',
        '净留存率：' + signed((ext - early) / due * 100, 2) + '%（续住间数 − 提前离房间数）'
      ].join('\n');
    }});

  add('lodging-source-mix', 'office', '客源间夜结构',
    '逐行输入「客源,间夜数（间夜）,平均房价（元/间夜）」；输出各客源间夜占比（%）、客房收入（元）、收入占比（%）、收入份额与间夜份额之差（百分点）及综合均价（元/间夜）。',
    `散客,120,520
团队,80,380
协议,60,420
OTA,140,460`,
    {'计算': input => {
      var ls = lines(input, '客源数据', 30);
      var seen = new Set(), rows = [], totalNights = 0, totalRevenue = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「客源,间夜数,平均房价」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行客源名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行客源名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行客源重复：' + name);
        seen.add(name);
        var nights = uint(c[1], '间夜数', 1, 1000000000);
        var adr = pos(c[2], '平均房价', 10000000);
        var revenue = nights * adr;
        rows.push({name: name, nights: nights, adr: adr, revenue: revenue});
        totalNights += nights;
        totalRevenue += revenue;
      });
      var out = ['客源间夜与客房收入结构（合计 ' + totalNights + ' 间夜，客房收入 ' + fmt(totalRevenue, 2) + ' 元，综合均价 ' + fmt(totalRevenue / totalNights, 2) + ' 元/间夜）'];
      var top = rows[0];
      rows.forEach(function (r) {
        var ns = r.nights / totalNights;
        var rs = r.revenue / totalRevenue;
        if (r.revenue > top.revenue) top = r;
        out.push(r.name + '：' + r.nights + ' 间夜（' + fmt(ns * 100, 2) + '%）；客房收入 ' + fmt(r.revenue, 2) + ' 元（' + fmt(rs * 100, 2) + '%）；收入份额−间夜份额 ' + signed((rs - ns) * 100, 2) + ' 百分点');
      });
      out.push('客房收入最高客源：' + top.name + '（' + pct(top.revenue, totalRevenue) + '）');
      return out.join('\n');
    }});

  add('lodging-roomtype-mix', 'office', '房型出租结构',
    '首行填统计天数（天），其后逐行输入「房型,房间数（间）,已售间夜（间夜）」；输出各房型房量占比（%）、出租率（%）与销量占比（%），以及整体出租率（%）。',
    `30
大床房,40,900
双床房,30,600
套房,10,150`,
    {'计算': input => {
      var ls = lines(input, '房型数据', 61);
      var first = cells(ls[0]);
      if (first.length !== 1) fail('首行只填统计天数（天）');
      var days = uint(first[0], '统计天数', 1, 366);
      if (ls.length < 2) fail('至少需要 1 个房型的数据行');
      var seen = new Set(), rows = [], totalRooms = 0, totalAvail = 0, totalSold = 0;
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「房型,房间数,已售间夜」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行房型名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行房型名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行房型重复：' + name);
        seen.add(name);
        var rooms = uint(c[1], '房间数', 1, 100000);
        var avail = rooms * days;
        var sold = uint(c[2], '已售间夜', 0, avail);
        rows.push({name: name, rooms: rooms, avail: avail, sold: sold});
        totalRooms += rooms;
        totalAvail += avail;
        totalSold += sold;
      });
      var out = ['房型出租结构（统计 ' + days + ' 天，合计 ' + totalRooms + ' 间房）'];
      rows.forEach(function (r) {
        out.push(r.name + '：房间 ' + r.rooms + ' 间（房量占比 ' + pct(r.rooms, totalRooms) + '）；已售 ' + r.sold + ' 间夜 / 可售 ' + r.avail + ' 间夜；出租率 ' + pct(r.sold, r.avail) + '；销量占比 ' + (totalSold > 0 ? pct(r.sold, totalSold) : '0%'));
      });
      out.push('合计：已售 ' + totalSold + ' 间夜 / 可售 ' + totalAvail + ' 间夜，整体出租率 ' + pct(totalSold, totalAvail));
      return out.join('\n');
    }});

  add('lodging-ooo-impact', 'office', '维修停用房晚',
    '总房间数（间）、维修停用房间数（间）、停用天数（天）、统计天数（天）；输出维修停用房晚（间夜）、停用率（%）及可售房晚（间夜）。',
    '80,2,30,30',
    {'计算': input => {
      var a = args(input, ['总房间数', '维修停用房间数', '停用天数', '统计天数']);
      var rooms = uint(a[0], '总房间数', 1, 1000000);
      var ooo = uint(a[1], '维修停用房间数', 0, rooms);
      var days = uint(a[3], '统计天数', 1, 366);
      var oooDays = uint(a[2], '停用天数', 0, days);
      var totalNights = rooms * days;
      var blocked = ooo * oooDays;
      var available = totalNights - blocked;
      return [
        '统计期总房晚：' + totalNights + ' 间夜；维修停用房晚：' + blocked + ' 间夜',
        '可售房晚：' + available + ' 间夜；停用率：' + pct(blocked, totalNights) + '（占全部房晚）',
        '平均每日停用：' + fmt(blocked / days, 2) + ' 间/天（按统计天数折算）'
      ].join('\n');
    }});

  add('lodging-inhouse-flow', 'office', '在住间数平衡',
    '总房间数（间）、期初在住间数（间）、预抵间数（间）、预离间数（间）、维修停用房数（间）；输出日末在住（间）、净变化（间）、日末出租率（%）及可接纳散客上限（间）。',
    '80,45,12,10,3',
    {'计算': input => {
      var a = args(input, ['总房间数', '期初在住间数', '预抵间数', '预离间数', '维修停用房数']);
      var total = uint(a[0], '总房间数', 1, 1000000);
      var initial = uint(a[1], '期初在住间数', 0, total);
      var arrivals = uint(a[2], '预抵间数', 0, total);
      var departures = uint(a[3], '预离间数', 0, total);
      var ooo = uint(a[4], '维修停用房数', 0, total);
      if (initial + ooo > total) fail('期初在住间数与维修停用房数之和不能超过总房间数');
      if (departures > initial) fail('预离间数不能超过期初在住间数');
      var end = initial - departures + arrivals;
      if (end + ooo > total) fail('预抵后日末在住与维修停用房数之和超过总房间数，请检查预抵间数');
      var sellable = total - ooo;
      if (sellable <= 0) fail('维修停用房数等于总房间数，没有可售房，无法计算日末出租率');
      return [
        '日末在住：' + end + ' 间（期初 ' + initial + ' + 预抵 ' + arrivals + ' − 预离 ' + departures + '）',
        '净变化：' + signed(end - initial, 0) + ' 间；日末出租率：' + pct(end, sellable) + '（可售房 ' + sellable + ' 间）',
        '可接纳未预订散客上限：' + (sellable - end) + ' 间'
      ].join('\n');
    }});

  /* ================= 二、客房周转与保洁（10 项） ================= */

  add('lodging-turnover-schedule', 'office', '退房清洁排程',
    '首行填「保洁员数（人）,每间清扫分钟（分钟）,查房分钟（分钟）」，其后逐行输入「房号,退房时刻（HH:MM）」；按最早空闲保洁员排程，输出每间开始与可售时刻（HH:MM）及平均周转时长（分钟）。',
    `2,35,5
201,10:00
202,10:10
203,10:20
204,11:00
205,11:10`,
    {'计算': input => {
      var ls = lines(input, '排程数据', 201);
      var h = cells(ls[0]);
      if (h.length !== 3) fail('首行应为「保洁员数,每间清扫分钟,查房分钟」三列');
      var cleaners = uint(h[0], '保洁员数', 1, 100);
      var cleanMin = uint(h[1], '每间清扫分钟', 1, 600);
      var inspectMin = uint(h[2], '查房分钟', 0, 240);
      if (ls.length < 2) fail('至少需要 1 间退房');
      var seen = new Set(), jobs = [];
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「房号,退房时刻」两列');
        var room = c[0];
        if (!room) fail('第 ' + (i + 1) + ' 行房号不能为空');
        if (room.length > 30) fail('第 ' + (i + 1) + ' 行房号不能超过 30 个字符');
        if (seen.has(room)) fail('第 ' + (i + 1) + ' 行房号重复：' + room);
        seen.add(room);
        var checkout = parseClock(c[1], '第 ' + (i + 1) + ' 行退房时刻');
        jobs.push({room: room, checkout: checkout, index: i});
      });
      jobs.sort(function (a, b) { return a.checkout - b.checkout || a.index - b.index; });
      var free = [];
      for (var k = 0; k < cleaners; k++) free.push(0);
      var totalTurn = 0, finishMax = 0, out = [];
      jobs.forEach(function (job) {
        var who = 0;
        for (var c = 1; c < cleaners; c++) if (free[c] < free[who]) who = c;
        var start = Math.max(job.checkout, free[who]);
        var finish = start + cleanMin + inspectMin;
        free[who] = finish;
        var turn = finish - job.checkout;
        totalTurn += turn;
        if (finish > finishMax) finishMax = finish;
        out.push(job.room + '：' + fmtClock(start) + ' 开始 → ' + fmtClock(finish) + ' 可售（周转 ' + turn + ' 分钟）');
      });
      var avg = totalTurn / jobs.length;
      return ['保洁员 ' + cleaners + ' 人；退房 ' + jobs.length + ' 间；平均周转 ' + fmt(avg, 1) + ' 分钟（' + fmt(avg / 60, 2) + ' 小时）；末间可售 ' + fmtClock(finishMax)].concat(out).join('\n');
    }});

  add('lodging-clean-workload', 'office', '清扫工时与人力',
    '退房清扫间数（间）、续住整理间数（间）、大清洁间数（间）、退房单间分钟（分钟/间）、续住单间分钟（分钟/间）、大清洁单间分钟（分钟/间）、每人每天有效工时（小时/天）、周休天数（天/周）；输出日清扫总工时（小时）、折合有效人天（人天）及保洁配置人数（人）。',
    '30,20,2,35,18,90,7,1',
    {'计算': input => {
      var labels = ['退房清扫间数', '续住整理间数', '大清洁间数', '退房单间分钟', '续住单间分钟', '大清洁单间分钟', '每人每天有效工时', '周休天数'];
      var a = args(input, labels);
      var n1 = uint(a[0], labels[0], 0, 100000);
      var n2 = uint(a[1], labels[1], 0, 100000);
      var n3 = uint(a[2], labels[2], 0, 100000);
      if (n1 + n2 + n3 === 0) fail('清扫间数不能全部为 0');
      var m1 = pos(a[3], labels[3], 600), m2 = pos(a[4], labels[4], 600), m3 = pos(a[5], labels[5], 600);
      var eff = pos(a[6], labels[6], 24);
      var rest = uint(a[7], labels[7], 0, 6);
      var minutes = n1 * m1 + n2 * m2 + n3 * m3;
      var totalHours = minutes / 60;
      var personDays = totalHours / eff;
      var workDays = 7 - rest;
      var staff = Math.max(1, ceilSafe(totalHours * 7 / (eff * workDays)));
      return [
        '日清扫总工时：' + fmt(totalHours, 2) + ' 小时（退房 ' + fmt(n1 * m1 / 60, 2) + ' 小时，续住 ' + fmt(n2 * m2 / 60, 2) + ' 小时，大清洁 ' + fmt(n3 * m3 / 60, 2) + ' 小时）',
        '折合有效人天：' + fmt(personDays, 2) + ' 人天（按每人每天 ' + fmt(eff, 2) + ' 小时）',
        '保洁配置：' + staff + ' 人（每周休 ' + rest + ' 天、7 天覆盖折算，向上取整）'
      ].join('\n');
    }});

  add('lodging-linen-stock', 'office', '布草周转配置',
    '房间数（间）、每间每天布草套数（套/间·天）、洗涤周转天数（天）、安全库存天数（天）；输出日均用量（套/天）、周转套数（套）、安全库存（套）及建议总配置（套）。',
    '60,1,3,1',
    {'计算': input => {
      var a = args(input, ['房间数', '每间每天布草套数', '洗涤周转天数', '安全库存天数']);
      var rooms = uint(a[0], '房间数', 1, 100000);
      var sets = pos(a[1], '每间每天布草套数', 20);
      var cycle = pos(a[2], '洗涤周转天数', 30);
      var safety = nonneg(a[3], '安全库存天数', 30);
      var daily = rooms * sets;
      var inCycle = daily * cycle;
      var safe = daily * safety;
      var total = ceilSafe(inCycle + safe);
      return [
        '日均布草用量：' + fmt(daily, 2) + ' 套/天（' + rooms + ' 间 × ' + fmt(sets, 2) + ' 套/间·天）',
        '洗涤周转套数：' + fmt(inCycle, 2) + ' 套；安全库存套数：' + fmt(safe, 2) + ' 套',
        '建议总配置：' + total + ' 套（周转 ' + fmt(cycle, 2) + ' 天 + 安全 ' + fmt(safety, 2) + ' 天，向上取整）'
      ].join('\n');
    }});

  add('lodging-linen-batch', 'office', '布草洗涤批次',
    '首行填「每批容量（kg）,每批洗涤分钟（分钟）」；其后逐行输入「布草,件数（件）,单件重量（kg/件）」；输出总洗涤重量（kg）、批次数（批）、末批装载率（%）及洗涤总时长（分钟）。',
    `80,45
床单,120,0.8
被套,120,1.2
枕套,240,0.15
浴巾,120,0.55
面巾,200,0.12`,
    {'计算': input => {
      var ls = lines(input, '布草数据', 51);
      var h = cells(ls[0]);
      if (h.length !== 2) fail('首行应为「每批容量,每批洗涤分钟」两列');
      var cap = pos(h[0], '每批容量', 5000);
      var washMin = pos(h[1], '每批洗涤分钟', 600);
      if (ls.length < 2) fail('至少需要 1 种布草的数据行');
      var seen = new Set(), rows = [], totalWeight = 0;
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「布草,件数,单件重量」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行布草名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行布草名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行布草重复：' + name);
        seen.add(name);
        var count = uint(c[1], '件数', 1, 100000);
        var weight = pos(c[2], '单件重量', 50);
        var w = count * weight;
        rows.push({name: name, count: count, weight: weight, total: w});
        totalWeight += w;
      });
      var batches = Math.max(1, ceilSafe(totalWeight / cap));
      var lastLoad = totalWeight - (batches - 1) * cap;
      if (lastLoad <= 1e-9) lastLoad = cap;
      var out = ['总洗涤重量：' + fmt(totalWeight, 2) + ' kg；每批容量：' + fmt(cap, 2) + ' kg'];
      rows.forEach(function (r) {
        out.push(r.name + '：' + r.count + ' 件 × ' + fmt(r.weight, 2) + ' kg/件 = ' + fmt(r.total, 2) + ' kg（重量占比 ' + pct(r.total, totalWeight) + '）');
      });
      out.push('批次：' + batches + ' 批；末批装载：' + fmt(lastLoad, 2) + ' kg（装载率 ' + pct(lastLoad, cap) + '）');
      out.push('洗涤总时长：' + fmt(batches * washMin, 2) + ' 分钟（约 ' + fmt(batches * washMin / 60, 2) + ' 小时）');
      return out.join('\n');
    }});

  add('lodging-clean-quality', 'office', '查房一次合格率',
    '检查间数（间）、一次合格间数（间）；输出返工间数（间）、一次合格率（%）与返工率（%）。',
    '120,108',
    {'计算': input => {
      var a = args(input, ['检查间数', '一次合格间数']);
      var checked = uint(a[0], '检查间数', 1, 100000);
      var pass = uint(a[1], '一次合格间数', 0, checked);
      var rework = checked - pass;
      return [
        '查房间数：' + checked + ' 间；一次合格：' + pass + ' 间；返工：' + rework + ' 间',
        '一次合格率：' + pct(pass, checked) + '；返工率：' + pct(rework, checked)
      ].join('\n');
    }});

  add('lodging-turnover-count', 'office', '客房周转次数',
    '统计期退房间数（间）、平均可用房间数（间）、统计天数（天）；输出统计期周转次数（次/期）、日均周转次数（次/天）及平均周转周期（天/次）。',
    '450,150,30',
    {'计算': input => {
      var a = args(input, ['统计期退房间数', '平均可用房间数', '统计天数']);
      var checkouts = uint(a[0], '统计期退房间数', 0, 100000000);
      var avgRooms = pos(a[1], '平均可用房间数', 1000000);
      var days = uint(a[2], '统计天数', 1, 366);
      var turns = checkouts / avgRooms;
      var daily = turns / days;
      var cycleText = turns > 0 ? fmt(days / turns, 2) + ' 天/次' : '—（无退房）';
      return [
        '统计期客房周转次数：' + fmt(turns, 2) + ' 次/期（退房 ' + checkouts + ' 间 ÷ 平均可用 ' + fmt(avgRooms, 2) + ' 间）',
        '日均周转次数：' + fmt(daily, 3) + ' 次/天',
        '平均周转周期：' + cycleText
      ].join('\n');
    }});

  add('lodging-amenity-demand', 'office', '客用品需求测算',
    '已售房晚数（间夜）、每间夜标准用量（件/间夜）、损耗率（%）、现有库存（件）；输出理论用量（件）、含损耗需求（件）、需补充数量（件）及库存可覆盖间夜（间夜）。',
    '420,2,5,300',
    {'计算': input => {
      var a = args(input, ['已售房晚数', '每间夜标准用量', '损耗率', '现有库存']);
      var nights = pos(a[0], '已售房晚数', 1000000000);
      var perNight = pos(a[1], '每间夜标准用量', 1000);
      var lossRate = between(a[2], '损耗率', 0, 100);
      var stock = uint(a[3], '现有库存', 0, 1000000000);
      var base = nights * perNight;
      var demandRaw = base * (1 + lossRate / 100);
      var demand = ceilSafe(demandRaw);
      var extra = Math.max(0, demand - stock);
      return [
        '理论用量：' + fmt(base, 2) + ' 件；含损耗需求：' + demand + ' 件（损耗预留 ' + fmt(demandRaw - base, 2) + ' 件，向上取整）',
        '现有库存：' + stock + ' 件；需补充：' + extra + ' 件',
        '库存可覆盖：' + fmt(stock / perNight, 2) + ' 间夜（按标准用量，不含损耗）'
      ].join('\n');
    }});

  add('lodging-maintenance-close', 'office', '维修工单统计',
    '报修单数（单）、已关闭单数（单）、累计修复工时（小时）；输出关闭率（%）、未关闭单数（单）及已关闭单均修复时长（小时/单）。',
    '86,80,192',
    {'计算': input => {
      var a = args(input, ['报修单数', '已关闭单数', '累计修复工时']);
      var total = uint(a[0], '报修单数', 1, 100000000);
      var closed = uint(a[1], '已关闭单数', 0, total);
      var hours = nonneg(a[2], '累计修复工时', 100000000);
      if (closed === 0 && hours > 0) fail('没有已关闭工单时，累计修复工时须为 0');
      var avg = closed > 0 ? fmt(hours / closed, 2) + ' 小时/单' : '—（无已关闭工单）';
      return [
        '报修单数：' + total + ' 单；已关闭：' + closed + ' 单；未关闭：' + (total - closed) + ' 单',
        '工单关闭率：' + pct(closed, total),
        '已关闭单均修复时长：' + avg
      ].join('\n');
    }});

  add('lodging-guest-request', 'office', '客需响应统计',
    '客需单数（单）、及时响应单数（单）、响应总分钟数（分钟）；输出及时响应率（%）及平均响应时长（分钟/单）。',
    '240,228,900',
    {'计算': input => {
      var a = args(input, ['客需单数', '及时响应单数', '响应总分钟数']);
      var total = uint(a[0], '客需单数', 1, 100000000);
      var timely = uint(a[1], '及时响应单数', 0, total);
      var minutes = nonneg(a[2], '响应总分钟数', 1000000000);
      return [
        '客需单数：' + total + ' 单；及时响应：' + timely + ' 单；未及时：' + (total - timely) + ' 单',
        '及时响应率：' + pct(timely, total) + '；平均响应时长：' + fmt(minutes / total, 2) + ' 分钟/单'
      ].join('\n');
    }});

  add('lodging-lost-found', 'office', '遗留物品归还统计',
    '登记件数（件）、已归还件数（件）、待认领件数（件）；归还与待认领之和不能超过登记件数，其余记为已处置，输出归还率（%）、待认领率（%）及处置率（%）。',
    '60,42,12',
    {'计算': input => {
      var a = args(input, ['登记件数', '已归还件数', '待认领件数']);
      var total = uint(a[0], '登记件数', 1, 100000000);
      var returned = uint(a[1], '已归还件数', 0, total);
      var waiting = uint(a[2], '待认领件数', 0, total);
      if (returned + waiting > total) fail('已归还件数与待认领件数之和不能超过登记件数');
      var disposed = total - returned - waiting;
      return [
        '登记：' + total + ' 件；已归还：' + returned + ' 件（' + pct(returned, total) + '）',
        '待认领：' + waiting + ' 件（' + pct(waiting, total) + '）；已处置：' + disposed + ' 件（' + pct(disposed, total) + '）'
      ].join('\n');
    }});

  /* ================= 三、入住与经营统计（10 项） ================= */

  add('lodging-occupancy', 'office', '客房出租率',
    '已售房晚数（间夜）、可售房晚数（间夜）；输出未售间夜（间夜）及客房出租率（%）。',
    '1650,2400',
    {'计算': input => {
      var a = args(input, ['已售房晚数', '可售房晚数']);
      var avail = uint(a[1], '可售房晚数', 1, 1000000000);
      var sold = uint(a[0], '已售房晚数', 0, avail);
      return [
        '客房出租率：' + pct(sold, avail),
        '已售：' + sold + ' 间夜；未售：' + (avail - sold) + ' 间夜；可售：' + avail + ' 间夜'
      ].join('\n');
    }});

  add('lodging-adr', 'office', '平均已售房价',
    '客房收入（元）、已售房晚数（间夜）；输出平均已售房价 ADR（元/间夜）。',
    '1080000,2400',
    {'计算': input => {
      var a = args(input, ['客房收入', '已售房晚数']);
      var revenue = nonneg(a[0], '客房收入', 1000000000000000);
      var nights = uint(a[1], '已售房晚数', 1, 1000000000);
      return '平均已售房价（ADR）：' + fmt(revenue / nights, 2) + ' 元/间夜（客房收入 ' + fmt(revenue, 2) + ' 元 ÷ 已售 ' + nights + ' 间夜）';
    }});

  add('lodging-revpar', 'office', '每可售房收入',
    '客房收入（元）、可售房晚数（间夜）；输出每可售房收入 RevPAR（元/间夜），不按已售间夜作分母。',
    '1080000,3200',
    {'计算': input => {
      var a = args(input, ['客房收入', '可售房晚数']);
      var revenue = nonneg(a[0], '客房收入', 1000000000000000);
      var avail = uint(a[1], '可售房晚数', 1, 1000000000);
      return '每可售房收入（RevPAR）：' + fmt(revenue / avail, 2) + ' 元/间夜（客房收入 ' + fmt(revenue, 2) + ' 元 ÷ 可售 ' + avail + ' 间夜）';
    }});

  add('lodging-guest-mix', 'office', '客均入住结构',
    '成人人数（人）、儿童人数（人）、已售房晚数（间夜）；输出入住客人总数（人）、间均入住人数（人/间夜）及成人、儿童占比（%）。',
    '310,58,320',
    {'计算': input => {
      var a = args(input, ['成人人数', '儿童人数', '已售房晚数']);
      var adults = uint(a[0], '成人人数', 0, 100000000);
      var children = uint(a[1], '儿童人数', 0, 100000000);
      var nights = uint(a[2], '已售房晚数', 1, 1000000000);
      var total = adults + children;
      if (total <= 0) fail('成人人数与儿童人数之和必须大于 0');
      return [
        '入住客人总数：' + total + ' 人（成人 ' + adults + ' 人，儿童 ' + children + ' 人）',
        '间均入住人数：' + fmt(total / nights, 2) + ' 人/间夜（客人总数 ÷ 已售 ' + nights + ' 间夜）',
        '成人占比：' + pct(adults, total) + '；儿童占比：' + pct(children, total)
      ].join('\n');
    }});

  add('lodging-origin-hhi', 'office', '客源地集中度',
    '逐行输入「客源地,间夜数（间夜）」；输出各客源地间夜占比（%）、前三集中度（%）、HHI 指数（0～1）及等效客源地数（个）。',
    `华东,360
华南,240
华北,180
西南,120
其他,100`,
    {'计算': input => {
      var ls = lines(input, '客源地数据', 200);
      var seen = new Set(), rows = [], total = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「客源地,间夜数」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行客源地名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行客源地名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行客源地重复：' + name);
        seen.add(name);
        var nights = uint(c[1], '间夜数', 1, 1000000000);
        rows.push({name: name, nights: nights, idx: i});
        total += nights;
      });
      rows.sort(function (a, b) { return b.nights - a.nights || a.idx - b.idx; });
      var hhi = 0, top3 = 0;
      var out = ['客源地间夜结构（合计 ' + total + ' 间夜，' + rows.length + ' 个客源地）'];
      rows.forEach(function (r, i) {
        var s = r.nights / total;
        hhi += s * s;
        if (i < 3) top3 += s;
        out.push(r.name + '：' + r.nights + ' 间夜（' + fmt(s * 100, 2) + '%）');
      });
      out.push('前三客源地集中度：' + fmt(top3 * 100, 2) + '%');
      out.push('HHI：' + fmt(hhi, 4) + '（0～1，越大越集中）；等效客源地数：' + fmt(1 / hhi, 2) + ' 个（1 ÷ HHI）');
      return out.join('\n');
    }});

  add('lodging-booking-lead', 'office', '预订提前期',
    '逐行输入「提前天数（天）,预订间数（间）」；输出加权平均提前期（天）、中位提前期（天）、当天预订占比（%）及提前 30 天及以上占比（%）。',
    `0,20
1,30
3,40
7,50
15,30
30,20
60,10`,
    {'计算': input => {
      var ls = lines(input, '预订提前期数据', 1000);
      var map = new Map(), total = 0, weighted = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「提前天数,预订间数」两列');
        var days = uint(c[0], '提前天数', 0, 730);
        var count = uint(c[1], '预订间数', 1, 100000000);
        map.set(days, (map.get(days) || 0) + count);
      });
      var arr = Array.from(map.entries()).sort(function (a, b) { return a[0] - b[0]; });
      arr.forEach(function (e) { total += e[1]; weighted += e[0] * e[1]; });
      var cum = 0, median = arr[0][0], foundMedian = false, sameDay = 0, early30 = 0;
      arr.forEach(function (e) {
        cum += e[1];
        if (!foundMedian && cum * 2 >= total) { median = e[0]; foundMedian = true; }
        if (e[0] === 0) sameDay = e[1];
        if (e[0] >= 30) early30 += e[1];
      });
      return [
        '预订间数合计：' + total + ' 间；平均提前期：' + fmt(weighted / total, 2) + ' 天；中位提前期：' + median + ' 天（加权中位所在天数）',
        '当天预订：' + sameDay + ' 间（' + pct(sameDay, total) + '）',
        '提前 30 天及以上：' + early30 + ' 间（' + pct(early30, total) + '）'
      ].join('\n');
    }});

  add('lodging-occupancy-trend', 'office', '多日出租率汇总',
    '逐行输入「日期,已售间夜（间夜）,可售间夜（间夜）」；输出逐日出租率（%）、加权整体出租率（%）、日均简单平均出租率（%）、最高/最低日及极差（百分点）。',
    `06-01,52,80
06-02,60,80
06-03,70,80
06-04,58,78`,
    {'计算': input => {
      var ls = lines(input, '多日出租率数据', 366);
      var seen = new Set(), rows = [], totalSold = 0, totalAvail = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「日期,已售间夜,可售间夜」三列');
        var day = c[0];
        if (!day) fail('第 ' + (i + 1) + ' 行日期不能为空');
        if (day.length > 30) fail('第 ' + (i + 1) + ' 行日期不能超过 30 个字符');
        if (seen.has(day)) fail('第 ' + (i + 1) + ' 行日期重复：' + day);
        seen.add(day);
        var avail = uint(c[2], '可售间夜', 1, 100000000);
        var sold = uint(c[1], '已售间夜', 0, avail);
        rows.push({day: day, sold: sold, avail: avail, rate: sold / avail * 100});
        totalSold += sold;
        totalAvail += avail;
      });
      var overall = totalSold / totalAvail * 100;
      var maxR = rows[0], minR = rows[0], sumRate = 0, above = 0;
      var out = [];
      rows.forEach(function (r) {
        sumRate += r.rate;
        if (r.rate > maxR.rate) maxR = r;
        if (r.rate < minR.rate) minR = r;
        if (r.rate > overall + 1e-12) above++;
        out.push(r.day + '：已售 ' + r.sold + ' / 可售 ' + r.avail + ' 间夜，出租率 ' + fmt(r.rate, 2) + '%');
      });
      out.push('合计：已售 ' + totalSold + ' / 可售 ' + totalAvail + ' 间夜，加权出租率 ' + fmt(overall, 2) + '%');
      out.push('日均出租率（简单平均）：' + fmt(sumRate / rows.length, 2) + '%；最高：' + maxR.day + '（' + fmt(maxR.rate, 2) + '%）；最低：' + minR.day + '（' + fmt(minR.rate, 2) + '%）；极差：' + fmt(maxR.rate - minR.rate, 2) + ' 个百分点');
      out.push('高于加权整体出租率的天数：' + above + ' 天 / ' + rows.length + ' 天');
      return out.join('\n');
    }});

  add('lodging-complaint-rate', 'office', '客诉千间夜率',
    '投诉件数（件）、已解决件数（件）、已售房晚数（间夜）；输出千间夜客诉率（件/千间夜）、未解决件数（件）及解决率（%）。',
    '9,8,4500',
    {'计算': input => {
      var a = args(input, ['投诉件数', '已解决件数', '已售房晚数']);
      var total = uint(a[0], '投诉件数', 0, 100000000);
      var solved = uint(a[1], '已解决件数', 0, total);
      var nights = uint(a[2], '已售房晚数', 1, 1000000000);
      var rate = total / nights * 1000;
      var resolveText = total > 0 ? pct(solved, total) : '—（无投诉）';
      return [
        '千间夜客诉率：' + fmt(rate, 2) + ' 件/千间夜（投诉 ' + total + ' 件 ÷ 已售 ' + nights + ' 间夜 × 1000）',
        '已解决：' + solved + ' 件；未解决：' + (total - solved) + ' 件；解决率：' + resolveText
      ].join('\n');
    }});

  add('lodging-upgrade-stats', 'office', '房型调整统计',
    '入住间数（间）、升级间数（间）、降级间数（间）、同档换房间数（间）；三类调整之和不能超过入住间数，输出升级率、降级率、同档换房率、总调整率（%）、净升级间数（间）及未调整间数（间）。',
    '500,28,9,18',
    {'计算': input => {
      var a = args(input, ['入住间数', '升级间数', '降级间数', '同档换房间数']);
      var total = uint(a[0], '入住间数', 1, 100000000);
      var up = uint(a[1], '升级间数', 0, total);
      var down = uint(a[2], '降级间数', 0, total);
      var same = uint(a[3], '同档换房间数', 0, total);
      if (up + down + same > total) fail('升级、降级与同档换房间数之和不能超过入住间数');
      var changed = up + down + same;
      return [
        '入住间数：' + total + ' 间；调整合计：' + changed + ' 间（' + pct(changed, total) + '）',
        '升级：' + up + ' 间（' + pct(up, total) + '）；降级：' + down + ' 间（' + pct(down, total) + '）；同档换房：' + same + ' 间（' + pct(same, total) + '）',
        '净升级：' + signed(up - down, 0) + ' 间；未调整：' + (total - changed) + ' 间'
      ].join('\n');
    }});

  add('lodging-staff-room-ratio', 'office', '员工客房比',
    '员工人数（人）、客房数（间）；输出每百间客房员工数（人/百间）及每名员工服务客房数（间/人）。',
    '96,120',
    {'计算': input => {
      var a = args(input, ['员工人数', '客房数']);
      var staff = uint(a[0], '员工人数', 1, 1000000);
      var rooms = uint(a[1], '客房数', 1, 1000000);
      return [
        '每百间客房员工数：' + fmt(staff / rooms * 100, 2) + ' 人/百间',
        '每名员工服务客房数：' + fmt(rooms / staff, 2) + ' 间/人'
      ].join('\n');
    }});

  /* ================= 四、前厅与运营补充（10 项） ================= */

  add('lodging-early-arrival', 'office', '提前到店可安排量',
    '当前空净房数（间）、预计 12 点前可清洁退房间数（间）、提前到店需求间数（间）；输出可安排上限（间）、可满足间数（间）、缺口（间）及需求满足率（%）。',
    '6,4,12',
    {'计算': input => {
      var a = args(input, ['当前空净房数', '预计可清洁退房间数', '提前到店需求间数']);
      var clean = uint(a[0], '当前空净房数', 0, 1000000);
      var earlyClean = uint(a[1], '预计可清洁退房间数', 0, 1000000);
      var demand = uint(a[2], '提前到店需求间数', 0, 1000000);
      var cap = clean + earlyClean;
      var met = Math.min(demand, cap);
      var gap = demand - met;
      var rateText = demand > 0 ? pct(met, demand) : '—（无提前到店需求）';
      return [
        '可安排上限：' + cap + ' 间（当前空净 ' + clean + ' 间 + 预计可清洁 ' + earlyClean + ' 间）',
        '提前到店需求：' + demand + ' 间；可满足：' + met + ' 间；缺口：' + gap + ' 间',
        '需求满足率：' + rateText
      ].join('\n');
    }});

  add('lodging-late-checkout', 'office', '延迟退房容量',
    '总房数（间）、维修停用房数（间）、次日续住房数（间）、次日预抵间数（间）、当日预离申请延迟间数（间）；输出次日可用于延迟退房的房量（间）、可满足间数（间）、缺口（间）及申请满足率（%）。',
    '80,3,42,28,10',
    {'计算': input => {
      var a = args(input, ['总房数', '维修停用房数', '次日续住房数', '次日预抵间数', '当日预离申请延迟间数']);
      var total = uint(a[0], '总房数', 1, 1000000);
      var ooo = uint(a[1], '维修停用房数', 0, total);
      var stay = uint(a[2], '次日续住房数', 0, total);
      var arrive = uint(a[3], '次日预抵间数', 0, total);
      var demand = uint(a[4], '当日预离申请延迟间数', 0, 1000000);
      if (ooo + stay + arrive > total) fail('维修停用、次日续住与次日预抵间数之和不能超过总房数');
      var cap = total - ooo - stay - arrive;
      var met = Math.min(demand, cap);
      var gap = demand - met;
      var rateText = demand > 0 ? pct(met, demand) : '—（无延迟退房申请）';
      return [
        '次日可用于延迟退房的房量：' + cap + ' 间（总房 ' + total + ' − 维修 ' + ooo + ' − 次日续住 ' + stay + ' − 次日预抵 ' + arrive + '）',
        '延迟退房申请：' + demand + ' 间；可满足：' + met + ' 间；缺口：' + gap + ' 间',
        '申请满足率：' + rateText
      ].join('\n');
    }});

  add('lodging-group-pickup', 'office', '团队用房兑现',
    '预订团队数（个）、实际到店团队数（个）、预留间数（间）、实际使用间数（间）；输出团队到店率（%）、用房兑现率（%）及间数差（间，正数为超用、负数为空置）。',
    '12,10,180,168',
    {'计算': input => {
      var a = args(input, ['预订团队数', '实际到店团队数', '预留间数', '实际使用间数']);
      var bookedTeams = uint(a[0], '预订团队数', 1, 1000000);
      var arrivedTeams = uint(a[1], '实际到店团队数', 0, bookedTeams);
      var reserved = uint(a[2], '预留间数', 1, 100000000);
      var used = uint(a[3], '实际使用间数', 0, 100000000);
      if (arrivedTeams === 0 && used > 0) fail('实际到店团队数为 0 时，实际使用间数须为 0');
      var diff = used - reserved;
      var diffText = diff > 0 ? '+' + diff + ' 间（超用 ' + diff + ' 间）' : diff < 0 ? diff + ' 间（空置 ' + (-diff) + ' 间）' : '0 间（刚好用完预留）';
      return [
        '团队到店率：' + pct(arrivedTeams, bookedTeams) + '（到店 ' + arrivedTeams + ' 个 / 预订 ' + bookedTeams + ' 个；未到 ' + (bookedTeams - arrivedTeams) + ' 个）',
        '用房兑现率：' + pct(used, reserved) + '（实际使用 ' + used + ' 间 ÷ 预留 ' + reserved + ' 间）',
        '间数差：' + diffText
      ].join('\n');
    }});

  add('lodging-utility-intensity', 'office', '每间夜水电单耗',
    '用电量（kWh）、用水量（m³）、已售房晚数（间夜）；输出用电单耗（kWh/间夜）与用水单耗（m³/间夜）。',
    '9600,480,320',
    {'计算': input => {
      var a = args(input, ['用电量', '用水量', '已售房晚数']);
      var elec = nonneg(a[0], '用电量', 1000000000000);
      var water = nonneg(a[1], '用水量', 1000000000000);
      var nights = uint(a[2], '已售房晚数', 1, 1000000000);
      return [
        '用电单耗：' + fmt(elec / nights, 2) + ' kWh/间夜',
        '用水单耗：' + fmt(water / nights, 3) + ' m³/间夜',
        '统计口径：已售 ' + nights + ' 间夜（用电 ' + fmt(elec, 2) + ' kWh，用水 ' + fmt(water, 2) + ' m³）'
      ].join('\n');
    }});

  add('lodging-chemical-dilution', 'office', '清洁剂稀释配制',
    '原液浓度（%）、目标使用浓度（%）、配制总量（L）；目标浓度须低于原液浓度，输出稀释倍数（倍）、原液用量（mL）、加水量（L）。',
    '10,0.5,20',
    {'计算': input => {
      var a = args(input, ['原液浓度', '目标使用浓度', '配制总量']);
      var stockPct = pos(a[0], '原液浓度', 100);
      var targetPct = pos(a[1], '目标使用浓度', 100);
      var totalL = pos(a[2], '配制总量', 10000);
      if (targetPct >= stockPct) fail('目标使用浓度必须低于原液浓度');
      var stockML = totalL * 1000 * targetPct / stockPct;
      var waterL = totalL - stockML / 1000;
      return [
        '稀释倍数：' + fmt(stockPct / targetPct, 2) + ' 倍（原液浓度 ÷ 目标浓度）',
        '原液用量：' + fmt(stockML, 2) + ' mL（' + fmt(stockML / 1000, 3) + ' L）；加水量：' + fmt(waterL, 3) + ' L',
        '配制总量：' + fmt(totalL, 2) + ' L'
      ].join('\n');
    }});

  add('lodging-review-response', 'office', '点评回复与好评',
    '点评总数（条）、已回复数（条）、好评数（条）、差评数（条）；好评与差评之和不能超过点评总数，其余为中评，输出回复率、好评率、差评率（%）及中评条数（条）。',
    '320,288,276,14',
    {'计算': input => {
      var a = args(input, ['点评总数', '已回复数', '好评数', '差评数']);
      var total = uint(a[0], '点评总数', 1, 100000000);
      var replied = uint(a[1], '已回复数', 0, total);
      var good = uint(a[2], '好评数', 0, total);
      var bad = uint(a[3], '差评数', 0, total);
      if (good + bad > total) fail('好评数与差评数之和不能超过点评总数');
      var neutral = total - good - bad;
      return [
        '回复率：' + pct(replied, total) + '（已回复 ' + replied + ' 条；未回复 ' + (total - replied) + ' 条）',
        '好评率：' + pct(good, total) + '（' + good + ' 条）；差评率：' + pct(bad, total) + '（' + bad + ' 条）',
        '中评：' + neutral + ' 条（' + pct(neutral, total) + '）；点评总数：' + total + ' 条'
      ].join('\n');
    }});

  add('lodging-turndown', 'office', '夜床服务统计',
    '在住间数（间）、已开夜床间数（间）、夜床员数（人）、人均当班工时（小时/人）；输出夜床服务率（%）、人均开床间数（间/人）与人均每小时开床间数（间/人·小时）。',
    '90,72,3,3',
    {'计算': input => {
      var a = args(input, ['在住间数', '已开夜床间数', '夜床员数', '人均当班工时']);
      var occupied = uint(a[0], '在住间数', 1, 1000000);
      var opened = uint(a[1], '已开夜床间数', 0, occupied);
      var staff = uint(a[2], '夜床员数', 1, 100000);
      var hours = pos(a[3], '人均当班工时', 24);
      var personHours = staff * hours;
      return [
        '夜床服务率：' + pct(opened, occupied) + '（已开 ' + opened + ' 间 / 在住 ' + occupied + ' 间；未开 ' + (occupied - opened) + ' 间）',
        '人均开床：' + fmt(opened / staff, 2) + ' 间/人；人均每小时开床：' + fmt(opened / personHours, 2) + ' 间/人·小时',
        '当班总人时：' + fmt(personHours, 2) + ' 人时（' + staff + ' 人 × ' + fmt(hours, 2) + ' 小时/人）'
      ].join('\n');
    }});

  add('lodging-inspection-coverage', 'office', '楼层查房覆盖率',
    '逐行输入「楼层,已清洁间数（间）,已查间数（间）」；输出各楼层查房覆盖率（%）、合计覆盖率（%）、未查间数（间）及最低覆盖楼层。',
    `3楼,36,30
5楼,40,38
8楼,24,18`,
    {'计算': input => {
      var ls = lines(input, '楼层查房数据', 100);
      var seen = new Set(), rows = [], totalClean = 0, totalChecked = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「楼层,已清洁间数,已查间数」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行楼层不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行楼层名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行楼层重复：' + name);
        seen.add(name);
        var cleaned = uint(c[1], '已清洁间数', 1, 1000000);
        var checked = uint(c[2], '已查间数', 0, cleaned);
        rows.push({name: name, cleaned: cleaned, checked: checked, rate: checked / cleaned * 100});
        totalClean += cleaned;
        totalChecked += checked;
      });
      var lowest = rows[0];
      rows.forEach(function (r) { if (r.rate < lowest.rate) lowest = r; });
      var out = [
        '合计查房覆盖率：' + pct(totalChecked, totalClean) + '（已查 ' + totalChecked + ' 间 / 已清洁 ' + totalClean + ' 间；未查 ' + (totalClean - totalChecked) + ' 间）',
        '最低覆盖楼层：' + lowest.name + '（' + fmt(lowest.rate, 2) + '%）'
      ];
      rows.forEach(function (r) {
        out.push(r.name + '：已查 ' + r.checked + ' / 已清洁 ' + r.cleaned + ' 间，覆盖率 ' + fmt(r.rate, 2) + '%');
      });
      return out.join('\n');
    }});

  add('lodging-keycard-demand', 'office', '房卡备制量',
    '预抵间数（间）、每间房卡数（张/间）、补办率（%）、备用率（%）；按「基础房卡 → 补办预留 → 备用预留」顺序向上取整，输出各环节张数（张）与合计需备制张数（张）。',
    '48,2,5,10',
    {'计算': input => {
      var a = args(input, ['预抵间数', '每间房卡数', '补办率', '备用率']);
      var rooms = uint(a[0], '预抵间数', 1, 1000000);
      var perRoom = uint(a[1], '每间房卡数', 1, 10);
      var replaceRate = between(a[2], '补办率', 0, 100);
      var spareRate = between(a[3], '备用率', 0, 100);
      var base = rooms * perRoom;
      var replaceExtra = ceilSafe(base * replaceRate / 100);
      var afterReplace = base + replaceExtra;
      var spareExtra = ceilSafe(afterReplace * spareRate / 100);
      var total = afterReplace + spareExtra;
      return [
        '基础房卡：' + base + ' 张（预抵 ' + rooms + ' 间 × 每间 ' + perRoom + ' 张）',
        '补办预留：' + replaceExtra + ' 张（按基础房卡 × ' + fmt(replaceRate, 2) + '% 向上取整）',
        '备用预留：' + spareExtra + ' 张（按基础+补办 × ' + fmt(spareRate, 2) + '% 向上取整）',
        '合计需备制：' + total + ' 张'
      ].join('\n');
    }});

  add('lodging-booking-pace', 'office', '预订进度外推',
    '已订间夜数（间夜）、可售间夜总数（间夜）、已过预订天数（天）、距入住剩余天数（天）；按当前日均预订速度线性外推，输出当前预订率（%）、日均进度（间夜/天）、外推已订间夜（间夜）及预计出租率（%）。',
    '1860,3000,20,10',
    {'计算': input => {
      var a = args(input, ['已订间夜数', '可售间夜总数', '已过预订天数', '距入住剩余天数']);
      var total = uint(a[1], '可售间夜总数', 1, 1000000000);
      var booked = uint(a[0], '已订间夜数', 0, total);
      var elapsed = uint(a[2], '已过预订天数', 1, 730);
      var remainDays = uint(a[3], '距入住剩余天数', 0, 730);
      var pace = booked / elapsed;
      var projected = booked + pace * remainDays;
      var projectedRate = projected / total * 100;
      var diff = projected - total;
      var tail = diff > 0
        ? '外推超出可售上限：' + fmt(diff, 2) + ' 间夜'
        : '距满房尚余：' + fmt(-diff, 2) + ' 间夜';
      return [
        '当前预订率：' + pct(booked, total) + '（已订 ' + booked + ' / 可售 ' + total + ' 间夜）',
        '日均预订进度：' + fmt(pace, 2) + ' 间夜/天（已过 ' + elapsed + ' 天）',
        '线性外推已订：' + fmt(projected, 2) + ' 间夜；预计出租率：' + fmt(projectedRate, 2) + '%（剩余 ' + remainDays + ' 天）',
        tail
      ].join('\n');
    }});
})();
