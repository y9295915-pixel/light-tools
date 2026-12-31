/* retail.js — 零售门店、货架陈列、客流与商品篮分析轻工具（40 项，cat=office，id=retail-*）
 * 浏览器经典脚本 IIFE，沿用全局 add(id, cat, name, desc, sample, actions)。
 * 每项只有一个「计算」动作：输入文本，返回带单位的非空中文结果；所有校验报错均为中文。
 * 覆盖：门店运营、货架陈列、客流分析、商品篮分析。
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

  // 订单数据：每行「订单号,商品1,商品2,…」；同一订单号可跨多行，合并后同一商品/品类只计一次。
  function parseOrders(input, label) {
    var name = label || '订单数据';
    var ls = lines(input, name, 5000);
    var orders = new Map();
    ls.forEach(function (line, i) {
      var c = cells(line);
      if (c.length < 2) fail('第 ' + (i + 1) + ' 行格式应为「订单号,商品1,商品2,…」，至少两列');
      var id = c[0];
      if (!id) fail('第 ' + (i + 1) + ' 行订单号不能为空');
      if (id.length > 40) fail('第 ' + (i + 1) + ' 行订单号不能超过 40 个字符');
      if (!orders.has(id)) {
        if (orders.size >= 3000) fail('订单数不能超过 3000 单，请分批处理');
        orders.set(id, new Set());
      }
      var set = orders.get(id);
      for (var j = 1; j < c.length; j++) {
        var item = c[j];
        if (!item) fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列商品或品类不能为空');
        if (item.length > 40) fail('第 ' + (i + 1) + ' 行商品或品类名称不能超过 40 个字符');
        set.add(item);
        if (set.size > 200) fail('单个订单的商品或品类数不能超过 200 个');
      }
    });
    if (!orders.size) fail(name + '不能为空');
    return orders;
  }

  /* ================= 一、门店运营（10 项） ================= */

  add('retail-sku-sellthrough', 'office', '品类动销率',
    '逐行输入「品类,在售SKU数（个）,动销SKU数（个）」；有销售的 SKU 计为动销，输出各品类动销率（%）、未动销 SKU 数（个）及整体动销率（%）。',
    `饮料,120,96
零食,180,126
日化,90,54
生鲜,60,57`,
    {'计算': input => {
      var ls = lines(input, '品类动销数据', 100);
      var seen = new Set(), rows = [], totalOn = 0, totalActive = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「品类,在售SKU数,动销SKU数」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行品类名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行品类名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行品类重复：' + name);
        seen.add(name);
        var onSale = uint(c[1], '在售SKU数', 1, 1000000);
        var active = uint(c[2], '动销SKU数', 0, onSale);
        rows.push({name: name, onSale: onSale, active: active});
        totalOn += onSale;
        totalActive += active;
      });
      var out = [];
      rows.forEach(function (r) {
        out.push(r.name + '：动销率 ' + pct(r.active, r.onSale) + '（动销 ' + r.active + ' 个 / 在售 ' + r.onSale + ' 个；未动销 ' + (r.onSale - r.active) + ' 个）');
      });
      out.push('合计：在售 SKU ' + totalOn + ' 个，动销 ' + totalActive + ' 个，整体动销率 ' + pct(totalActive, totalOn) + '；未动销 ' + (totalOn - totalActive) + ' 个');
      return out.join('\n');
    }});

  add('retail-abc', 'office', 'ABC 销量分类',
    '逐行输入「商品,销量（件）」；按销量降序累计分类：累计至该商品前不足 80% 为 A 类，不足 95% 为 B 类，其余为 C 类；输出排名、销量占比（%）、累计占比（%）及各类汇总。',
    `牛奶,500
面包,300
鸡蛋,200
纸巾,120
牙膏,80
饼干,60
薯片,30
文具,20
罐头,10`,
    {'计算': input => {
      var ls = lines(input, '商品销量数据', 300);
      var seen = new Set(), rows = [], total = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「商品,销量」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行商品名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行商品名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行商品重复：' + name);
        seen.add(name);
        var qty = uint(c[1], '销量', 1, 1000000000000);
        rows.push({name: name, qty: qty, idx: i});
        total += qty;
      });
      rows.sort(function (a, b) { return b.qty - a.qty || a.idx - b.idx; });
      var cum = 0, summary = {A: {n: 0, qty: 0}, B: {n: 0, qty: 0}, C: {n: 0, qty: 0}};
      var out = ['排名\t商品\t销量(件)\t占比\t累计占比\t类别'];
      rows.forEach(function (r, i) {
        var before = cum / total;
        var cls = before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C';
        cum += r.qty;
        summary[cls].n++;
        summary[cls].qty += r.qty;
        out.push((i + 1) + '\t' + r.name + '\t' + r.qty + '\t' + fmt(r.qty / total * 100, 2) + '%\t' + fmt(cum / total * 100, 2) + '%\t' + cls);
      });
      out.push('汇总：A 类 ' + summary.A.n + ' 种，销量占比 ' + pct(summary.A.qty, total) + '；B 类 ' + summary.B.n + ' 种，销量占比 ' + pct(summary.B.qty, total) + '；C 类 ' + summary.C.n + ' 种，销量占比 ' + pct(summary.C.qty, total));
      return out.join('\n');
    }});

  add('retail-floor-area-split', 'office', '卖场面积分区',
    '门店总面积（㎡）、卖场陈列面积（㎡）、收银区面积（㎡）、后仓面积（㎡）；三项面积之和不能超过门店总面积，其余为顾客通行及其他面积，输出各区面积（㎡）与占比（%）。',
    '600,320,25,120',
    {'计算': input => {
      var a = args(input, ['门店总面积', '卖场陈列面积', '收银区面积', '后仓面积']);
      var total = pos(a[0], '门店总面积', 10000000);
      var display = nonneg(a[1], '卖场陈列面积', total);
      var cashier = nonneg(a[2], '收银区面积', total);
      var back = nonneg(a[3], '后仓面积', total);
      if (display + cashier + back > total) fail('卖场陈列、收银区与后仓面积之和不能超过门店总面积');
      var passage = total - display - cashier - back;
      return [
        '卖场陈列：' + fmt(display, 2) + ' ㎡（' + fmt(display / total * 100, 2) + '%）',
        '收银区：' + fmt(cashier, 2) + ' ㎡（' + fmt(cashier / total * 100, 2) + '%）',
        '后仓：' + fmt(back, 2) + ' ㎡（' + fmt(back / total * 100, 2) + '%）',
        '顾客通行及其他：' + fmt(passage, 2) + ' ㎡（' + fmt(passage / total * 100, 2) + '%）',
        '合计：' + fmt(total, 2) + ' ㎡'
      ].join('\n');
    }});

  add('retail-demo-demand', 'office', '试吃备货量',
    '预计进店人数（人）、试吃参与率（%）、人均试吃份数（份/人）、每份重量（克/份）、备用率（%）；按连续期望值计算后对份数向上取整，输出参与人数（人）、备货份数（份）与备货重量（kg）。',
    '1200,30,2,15,10',
    {'计算': input => {
      var a = args(input, ['预计进店人数', '试吃参与率', '人均试吃份数', '每份重量', '备用率']);
      var people = uint(a[0], '预计进店人数', 1, 1000000);
      var joinRate = between(a[1], '试吃参与率', 0, 100);
      var perPerson = pos(a[2], '人均试吃份数', 20);
      var grams = pos(a[3], '每份重量', 1000);
      var buffer = between(a[4], '备用率', 0, 100);
      var participants = people * joinRate / 100;
      var base = participants * perPerson;
      var withBuffer = base * (1 + buffer / 100);
      var portions = ceilSafe(withBuffer);
      var weightKg = portions * grams / 1000;
      return [
        '预计参与人数：' + fmt(participants, 2) + ' 人（进店 ' + people + ' 人 × ' + fmt(joinRate, 2) + '%）',
        '基础试吃份数：' + fmt(base, 2) + ' 份；含备用需求：' + fmt(withBuffer, 2) + ' 份',
        '备货份数：' + portions + ' 份（向上取整）；备货重量：' + fmt(weightKg, 3) + ' kg（每份 ' + fmt(grams, 2) + ' 克）'
      ].join('\n');
    }});

  add('retail-coupon-redemption', 'office', '优惠券核销',
    '发放张数（张）、核销张数（张）、核销订单数（单）；核销张数不能超过发放张数，核销订单数不能超过核销张数，有核销时订单数须大于 0；输出核销率（%）、未核销张数（张）及笔均核销券数（张/单）。',
    '5000,3200,2880',
    {'计算': input => {
      var a = args(input, ['发放张数', '核销张数', '核销订单数']);
      var issued = uint(a[0], '发放张数', 1, 1000000000);
      var redeemed = uint(a[1], '核销张数', 0, issued);
      var orders = uint(a[2], '核销订单数', 0, 1000000000);
      if (orders > redeemed) fail('核销订单数不能超过核销张数（每个核销订单至少使用 1 张券）');
      if (redeemed > 0 && orders === 0) fail('核销张数大于 0 时，核销订单数必须大于 0');
      var perOrder = redeemed > 0 ? fmt(redeemed / orders, 2) + ' 张/单' : '—（无核销订单）';
      return [
        '优惠券核销率：' + pct(redeemed, issued) + '（核销 ' + redeemed + ' 张 / 发放 ' + issued + ' 张）；未核销：' + (issued - redeemed) + ' 张',
        '核销订单：' + orders + ' 单；笔均核销：' + perOrder
      ].join('\n');
    }});

  add('retail-price-band', 'office', '价格带结构分析',
    '逐行输入「价格带,SKU数（个）,销量（件）」，至少 2 个价格带；输出各价格带 SKU 占比（%）、销量占比（%）、效率指数（销量占比 ÷ SKU 占比，倍）及效率最高/最低价格带。',
    `0-5元,40,1400
5-10元,50,2200
10-20元,30,1500
20元以上,20,300`,
    {'计算': input => {
      var ls = lines(input, '价格带数据', 50);
      if (ls.length < 2) fail('价格带结构分析至少需要 2 个价格带');
      var seen = new Set(), rows = [], totalSku = 0, totalSales = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「价格带,SKU数,销量」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行价格带名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行价格带名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行价格带重复：' + name);
        seen.add(name);
        var sku = uint(c[1], 'SKU数', 1, 1000000);
        var sales = uint(c[2], '销量', 0, 1000000000000);
        rows.push({name: name, sku: sku, sales: sales});
        totalSku += sku;
        totalSales += sales;
      });
      if (totalSales <= 0) fail('各价格带销量合计必须大于 0');
      var best = null, worst = null, out = [];
      rows.forEach(function (r) {
        var skuShare = r.sku / totalSku;
        var salesShare = r.sales / totalSales;
        var eff = salesShare / skuShare;
        if (!best || eff > best.eff) best = {name: r.name, eff: eff};
        if (!worst || eff < worst.eff) worst = {name: r.name, eff: eff};
        out.push(r.name + '：SKU ' + r.sku + ' 个（' + fmt(skuShare * 100, 2) + '%），销量 ' + r.sales + ' 件（' + fmt(salesShare * 100, 2) + '%），效率指数 ' + fmt(eff, 2));
      });
      out.push('合计：SKU ' + totalSku + ' 个，销量 ' + totalSales + ' 件；效率最高：' + best.name + '（' + fmt(best.eff, 2) + ' 倍）；效率最低：' + worst.name + '（' + fmt(worst.eff, 2) + ' 倍）');
      return out.join('\n');
    }});

  add('retail-shelf-load', 'office', '货架层板承重',
    '层板承重（kg/层）、单件商品重量（kg/件）、每层排面数（个）、每排面陈列件数（件）；输出每层陈列件数（件）、层板荷载（kg）、承重利用率（%）及承重判定。',
    '120,0.65,6,8',
    {'计算': input => {
      var a = args(input, ['层板承重', '单件商品重量', '每层排面数', '每排面陈列件数']);
      var rated = pos(a[0], '层板承重', 5000);
      var weight = pos(a[1], '单件商品重量', 500);
      var facings = uint(a[2], '每层排面数', 1, 1000);
      var depth = uint(a[3], '每排面陈列件数', 1, 1000);
      var items = facings * depth;
      var load = items * weight;
      var usage = load / rated * 100;
      var remain = rated - load;
      var over = load > rated + 1e-9;
      return [
        '每层陈列件数：' + items + ' 件（' + facings + ' 个排面 × ' + depth + ' 件/排面）',
        '层板荷载：' + fmt(load, 2) + ' kg；承重利用率：' + fmt(usage, 2) + '%',
        '承重余量：' + fmt(remain, 2) + ' kg（负数表示超出承重）',
        '判定：' + (over ? '超载（超出 ' + fmt(-remain, 2) + ' kg）' : '未超载')
      ].join('\n');
    }});

  add('retail-assortment-density', 'office', '货架SKU密度',
    '货架有效总长度（米）、在售SKU数（个）、总排面数（个）；输出每米 SKU 数（个/米）、每米排面数（个/米）、平均每 SKU 排面数（个/SKU）及平均每 SKU 占用长度（cm/SKU）。',
    '36,720,1440',
    {'计算': input => {
      var a = args(input, ['货架有效总长度', '在售SKU数', '总排面数']);
      var length = pos(a[0], '货架有效总长度', 10000);
      var sku = uint(a[1], '在售SKU数', 1, 1000000);
      var facings = uint(a[2], '总排面数', 1, 10000000);
      return [
        '每米货架 SKU 数：' + fmt(sku / length, 2) + ' 个/米',
        '每米货架排面数：' + fmt(facings / length, 2) + ' 个/米',
        '平均每 SKU 排面数：' + fmt(facings / sku, 2) + ' 个/SKU',
        '平均每 SKU 占用货架长度：' + fmt(length * 100 / sku, 2) + ' cm/SKU'
      ].join('\n');
    }});

  add('retail-void-rate', 'office', '收银异常率',
    '作废笔数（笔）、更正笔数（笔）、总交易笔数（笔）；作废与更正笔数之和不能超过总交易笔数，输出作废率（%）、更正率（%）、异常率（%）及正常交易笔数（笔）。',
    '18,42,6000',
    {'计算': input => {
      var a = args(input, ['作废笔数', '更正笔数', '总交易笔数']);
      var total = uint(a[2], '总交易笔数', 1, 1000000000);
      var voids = uint(a[0], '作废笔数', 0, total);
      var fixes = uint(a[1], '更正笔数', 0, total);
      if (voids + fixes > total) fail('作废笔数与更正笔数之和不能超过总交易笔数');
      var abnormal = voids + fixes;
      return [
        '作废率：' + pct(voids, total) + '（' + voids + ' 笔）；更正率：' + pct(fixes, total) + '（' + fixes + ' 笔）',
        '异常交易率：' + pct(abnormal, total) + '（异常合计 ' + abnormal + ' 笔）；正常交易：' + (total - abnormal) + ' 笔'
      ].join('\n');
    }});

  add('retail-backroom-capacity', 'office', '后仓库容测算',
    '日均到货箱数（箱/天）、补货周期（天）、每平方米可堆箱数（箱/㎡）、可用后仓面积（㎡）；按补货周期估算平均库容，输出所需箱数（箱）、所需面积（㎡）、库容利用率（%）及面积余量或缺口（㎡）。',
    '45,3,6,25',
    {'计算': input => {
      var a = args(input, ['日均到货箱数', '补货周期', '每平方米可堆箱数', '可用后仓面积']);
      var daily = pos(a[0], '日均到货箱数', 1000000);
      var cycle = pos(a[1], '补货周期', 365);
      var perSqm = pos(a[2], '每平方米可堆箱数', 1000);
      var area = pos(a[3], '可用后仓面积', 1000000);
      var boxes = daily * cycle;
      var needArea = boxes / perSqm;
      var usage = needArea / area * 100;
      var gap = Math.max(0, needArea - area);
      var spare = Math.max(0, area - needArea);
      return [
        '按补货周期所需平均库容：' + fmt(boxes, 2) + ' 箱（日到货 ' + fmt(daily, 2) + ' 箱/天 × ' + fmt(cycle, 2) + ' 天）',
        '所需后仓面积：' + fmt(needArea, 2) + ' ㎡；可用面积：' + fmt(area, 2) + ' ㎡；库容利用率：' + fmt(usage, 2) + '%',
        gap > 0 ? '面积缺口：' + fmt(gap, 2) + ' ㎡' : '面积余量：' + fmt(spare, 2) + ' ㎡'
      ].join('\n');
    }});

  /* ================= 二、货架陈列（10 项） ================= */

  add('retail-facings', 'office', '排面数量测算',
    '单品日均销量（件/天）、补货周期（天）、单排面容量（件/个）、最少排面（个）；输出按补货周期所需排面（个）、建议排面数（个）、满陈陈列量（件）及可售天数（天）。',
    '36,3,8,4',
    {'计算': input => {
      var a = args(input, ['单品日均销量', '补货周期', '单排面容量', '最少排面']);
      var sales = pos(a[0], '单品日均销量', 1000000);
      var cycle = pos(a[1], '补货周期', 365);
      var cap = uint(a[2], '单排面容量', 1, 10000);
      var minFacings = uint(a[3], '最少排面', 1, 1000);
      var need = Math.max(1, ceilSafe(sales * cycle / cap));
      var rec = Math.max(need, minFacings);
      var full = rec * cap;
      return [
        '按补货周期需要排面：' + need + ' 个（日均销量 × 补货周期 ÷ 单排面容量，向上取整）',
        '建议排面数：' + rec + ' 个（不少于最少排面 ' + minFacings + ' 个）',
        '满陈陈列量：' + full + ' 件；可售天数：' + fmt(full / sales, 2) + ' 天'
      ].join('\n');
    }});

  add('retail-shelf-fit', 'office', '货架排面排布',
    '首行填「单品面宽（cm）,排面间隙（cm）,单排面容量（件）」；其后逐行输入「层号,层宽（cm）」；输出每层可排排面数（个）、使用宽度（cm）、余量（cm）、容量（件）及合计宽度利用率（%）。',
    `18,2,6
1层,120
2层,120
3层,150
4层,150`,
    {'计算': input => {
      var ls = lines(input, '货架排布数据', 51);
      var h = cells(ls[0]);
      if (h.length !== 3) fail('首行应为「单品面宽,排面间隙,单排面容量」三列');
      var itemW = pos(h[0], '单品面宽', 500);
      var gap = nonneg(h[1], '排面间隙', 100);
      var cap = uint(h[2], '单排面容量', 1, 1000);
      if (ls.length < 2) fail('至少需要 1 层货架的数据行');
      if (ls.length > 51) fail('货架层数不能超过 50 层');
      var seen = new Set(), totalWidth = 0, totalUsed = 0, totalFacings = 0, out = [];
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「层号,层宽」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行层号不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行层号不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行层号重复：' + name);
        seen.add(name);
        var width = pos(c[1], '层宽', 2000);
        if (width + 1e-9 < itemW) fail('第 ' + (i + 1) + ' 行层宽不足一个排面（面宽 ' + fmt(itemW, 2) + ' cm）');
        var n = Math.floor((width + gap + 1e-9) / (itemW + gap));
        if (n < 1) fail('第 ' + (i + 1) + ' 行层宽无法排入一个排面');
        var used = n * itemW + (n - 1) * gap;
        var remain = width - used;
        if (remain < 0 && remain > -1e-7) remain = 0;
        if (remain < 0) fail('第 ' + (i + 1) + ' 行排面排布超出层宽，请检查面宽与间隙');
        totalWidth += width;
        totalUsed += used;
        totalFacings += n;
        out.push(name + '：' + n + ' 个排面，使用 ' + fmt(used, 2) + ' cm / 层宽 ' + fmt(width, 2) + ' cm，余量 ' + fmt(remain, 2) + ' cm，容量 ' + (n * cap) + ' 件');
      });
      var summary = '合计：' + totalFacings + ' 个排面，满陈容量 ' + (totalFacings * cap) + ' 件；平均宽度利用率 ' + pct(totalUsed, totalWidth) + '；总余量 ' + fmt(totalWidth - totalUsed, 2) + ' cm';
      return [summary].concat(out).join('\n');
    }});

  add('retail-shelf-share', 'office', '排面份额偏差',
    '逐行输入「品类,排面数（个）,销量（件）」；输出各品类排面占比（%）、销量占比（%）、份额差（销量占比 − 排面占比，百分点）及效率比（倍，销量占比 ÷ 排面占比），并给出效率最高与偏差最大品类。',
    `饮料,24,6000
零食,30,4200
日化,18,1800
生鲜,12,3600`,
    {'计算': input => {
      var ls = lines(input, '排面份额数据', 50);
      var seen = new Set(), rows = [], totalF = 0, totalS = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「品类,排面数,销量」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行品类名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行品类名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行品类重复：' + name);
        seen.add(name);
        var facings = uint(c[1], '排面数', 1, 1000000);
        var sales = uint(c[2], '销量', 0, 1000000000000);
        rows.push({name: name, facings: facings, sales: sales});
        totalF += facings;
        totalS += sales;
      });
      if (totalS <= 0) fail('各品类销量合计必须大于 0');
      var best = null, maxPos = null, maxNeg = null, out = [];
      rows.forEach(function (r) {
        var fs = r.facings / totalF;
        var ss = r.sales / totalS;
        var diff = (ss - fs) * 100;
        var eff = ss / fs;
        if (!best || eff > best.eff) best = {name: r.name, eff: eff};
        if (!maxPos || diff > maxPos.diff) maxPos = {name: r.name, diff: diff};
        if (!maxNeg || diff < maxNeg.diff) maxNeg = {name: r.name, diff: diff};
        out.push(r.name + '：排面 ' + r.facings + ' 个（' + fmt(fs * 100, 2) + '%）；销量 ' + r.sales + ' 件（' + fmt(ss * 100, 2) + '%）；份额差 ' + signed(diff, 2) + ' 百分点；效率比 ' + fmt(eff, 2));
      });
      out.push('合计：排面 ' + totalF + ' 个，销量 ' + totalS + ' 件；效率最高：' + best.name + '（' + fmt(best.eff, 2) + ' 倍）；份额差最大：' + maxPos.name + '（' + signed(maxPos.diff, 2) + ' 百分点）；份额差最小：' + maxNeg.name + '（' + signed(maxNeg.diff, 2) + ' 百分点）');
      return out.join('\n');
    }});

  add('retail-space-allocation', 'office', '品类排面分配',
    '首行填总排面数（个）；其后逐行输入「品类,销量占比（数值，可为任意正数，自动归一化）」；先每品类保底 1 个排面，其余按销量占比用最大余数法分配，输出各品类分配排面数（个）、排面占比（%）与销量占比（%）。',
    `20
饮料,38
零食,27
日化,12
生鲜,23`,
    {'计算': input => {
      var ls = lines(input, '排面分配数据', 52);
      var first = cells(ls[0]);
      if (first.length !== 1) fail('首行只填总排面数（个）');
      var total = uint(first[0], '总排面数', 1, 5000);
      if (ls.length < 2) fail('至少需要 1 个品类');
      var seen = new Set(), rows = [], sumW = 0;
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「品类,销量占比」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行品类名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行品类名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行品类重复：' + name);
        seen.add(name);
        var w = pos(c[1], '销量占比', 1000000000);
        rows.push({name: name, w: w, alloc: 1, frac: 0});
        sumW += w;
      });
      if (total < rows.length) fail('总排面数不能小于品类数（每个品类至少保底 1 个排面）');
      var remaining = total - rows.length;
      var used = 0;
      rows.forEach(function (r, i) {
        var quota = remaining * r.w / sumW;
        var base = Math.floor(quota + 1e-12);
        r.alloc += base;
        r.frac = quota - base;
        used += base;
        r.idx = i;
      });
      var left = remaining - used;
      if (left < 0 || left > rows.length) fail('排面分配出现边界异常，请检查总排面数与品类数');
      var order = rows.slice().sort(function (a, b) { return b.frac - a.frac || a.idx - b.idx; });
      for (var k = 0; k < left; k++) order[k].alloc++;
      var check = 0;
      rows.forEach(function (r) { check += r.alloc; });
      if (check !== total) fail('排面分配校验失败，请检查输入');
      var out = [];
      rows.forEach(function (r) {
        out.push(r.name + '：分配 ' + r.alloc + ' 个排面（' + pct(r.alloc, total) + '）；销量占比 ' + fmt(r.w / sumW * 100, 2) + '%');
      });
      out.push('排面合计：' + total + ' 个；分配规则：每品类保底 1 个，其余按销量占比用最大余数法分配');
      return out.join('\n');
    }});

  add('retail-oos', 'office', '货架空缺率',
    '检查排面总数（个）、空排面数（个）、缺货SKU数（个）、在售SKU数（个）；输出排面空缺率（%）、SKU 缺货率（%）、有货排面数（个）及有货 SKU 数（个）。',
    '600,24,18,420',
    {'计算': input => {
      var a = args(input, ['检查排面总数', '空排面数', '缺货SKU数', '在售SKU数']);
      var facings = uint(a[0], '检查排面总数', 1, 10000000);
      var empty = uint(a[1], '空排面数', 0, facings);
      var oosSku = uint(a[2], '缺货SKU数', 0, 10000000);
      var activeSku = uint(a[3], '在售SKU数', 1, 10000000);
      if (oosSku > activeSku) fail('缺货SKU数不能超过在售SKU数');
      return [
        '排面空缺率：' + pct(empty, facings) + '（空排面 ' + empty + ' 个 / 检查排面 ' + facings + ' 个；有货排面 ' + (facings - empty) + ' 个）',
        'SKU 缺货率：' + pct(oosSku, activeSku) + '（缺货 SKU ' + oosSku + ' 个 / 在售 SKU ' + activeSku + ' 个；有货 SKU ' + (activeSku - oosSku) + ' 个）'
      ].join('\n');
    }});

  add('retail-display-compliance', 'office', '陈列合规率',
    '逐行输入「门店,检查项数（项）,合格项数（项）」；输出各门店合规率（%）、整体合规率（%）、待整改门店（合规率低于 90%）及最低合规门店。',
    `一店,20,19
二店,20,17
三店,25,25`,
    {'计算': input => {
      var ls = lines(input, '陈列合规数据', 200);
      var seen = new Set(), rows = [], totalChecks = 0, totalPass = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「门店,检查项数,合格项数」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行门店名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行门店名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行门店重复：' + name);
        seen.add(name);
        var checks = uint(c[1], '检查项数', 1, 1000);
        var pass = uint(c[2], '合格项数', 0, checks);
        rows.push({name: name, checks: checks, pass: pass, rate: pass / checks * 100});
        totalChecks += checks;
        totalPass += pass;
      });
      var low = [], lowest = rows[0], out = [];
      rows.forEach(function (r) {
        if (r.rate < 90 - 1e-12) low.push(r.name + '（' + fmt(r.rate, 2) + '%）');
        if (r.rate < lowest.rate) lowest = r;
        out.push(r.name + '：合格 ' + r.pass + ' / 检查 ' + r.checks + ' 项，合规率 ' + fmt(r.rate, 2) + '%');
      });
      out.push('合计：合格 ' + totalPass + ' / 检查 ' + totalChecks + ' 项，整体合规率 ' + pct(totalPass, totalChecks));
      out.push('待整改门店（合规率低于 90%）：' + (low.length ? low.length + ' 家（' + low.join('、') + '）' : '无'));
      out.push('最低合规门店：' + lowest.name + '（' + fmt(lowest.rate, 2) + '%）');
      return out.join('\n');
    }});

  add('retail-shelf-yield', 'office', '货架米效',
    '货架有效陈列长度（米）、统计期销售额（元）、统计天数（天）；输出货架米效（元/米）、日均米效（元/米·天）及统计期日均销售额（元/天）。',
    '24,288000,30',
    {'计算': input => {
      var a = args(input, ['货架有效陈列长度', '统计期销售额', '统计天数']);
      var length = pos(a[0], '货架有效陈列长度', 10000);
      var sales = nonneg(a[1], '统计期销售额', 1000000000000000);
      var days = uint(a[2], '统计天数', 1, 366);
      return [
        '货架米效：' + fmt(sales / length, 2) + ' 元/米',
        '日均米效：' + fmt(sales / length / days, 2) + ' 元/米·天',
        '统计期日均销售额：' + fmt(sales / days, 2) + ' 元/天'
      ].join('\n');
    }});

  add('retail-display-lift', 'office', '端架陈列效果',
    '端架期日均销量（件/天）、常规期日均销量（件/天）、陈列天数（天）；输出端架期总销量（件）、常规期同期销量（件）、日均增量（件/天）、增量销量（件）及提升率（%，可为负）。',
    '42,30,14',
    {'计算': input => {
      var a = args(input, ['端架期日均销量', '常规期日均销量', '陈列天数']);
      var endcap = pos(a[0], '端架期日均销量', 10000000);
      var regular = pos(a[1], '常规期日均销量', 10000000);
      var days = uint(a[2], '陈列天数', 1, 365);
      var diff = endcap - regular;
      var lift = diff / regular * 100;
      return [
        '端架期总销量：' + fmt(endcap * days, 2) + ' 件；常规期同期：' + fmt(regular * days, 2) + ' 件',
        '日均增量：' + signed(diff, 2) + ' 件/天；增量销量：' + signed(diff * days, 2) + ' 件',
        '提升率：' + signed(lift, 2) + '%（端架日均相对常规日均，负值表示下降）'
      ].join('\n');
    }});

  add('retail-space-elasticity', 'office', '排面销售弹性',
    '调整前排面数（个）、调整后排面数（个）、调整前日均销量（件/天）、调整后日均销量（件/天）；调整前后排面数须不同，输出排面变化率（%）、销量变化率（%）及排面销售弹性（倍，销量变化率 ÷ 排面变化率）。',
    '8,12,120,168',
    {'计算': input => {
      var a = args(input, ['调整前排面数', '调整后排面数', '调整前日均销量', '调整后日均销量']);
      var f0 = pos(a[0], '调整前排面数', 100000);
      var f1 = pos(a[1], '调整后排面数', 100000);
      var s0 = pos(a[2], '调整前日均销量', 1000000000);
      var s1 = nonneg(a[3], '调整后日均销量', 1000000000);
      if (Math.abs(f1 - f0) < 1e-12) fail('调整前后排面数相同，无法计算排面销售弹性');
      var fr = (f1 - f0) / f0 * 100;
      var sr = (s1 - s0) / s0 * 100;
      var elasticity = sr / fr;
      return [
        '排面变化率：' + signed(fr, 2) + '%（' + fmt(f0, 2) + ' → ' + fmt(f1, 2) + ' 个）',
        '日均销量变化率：' + signed(sr, 2) + '%（' + fmt(s0, 2) + ' → ' + fmt(s1, 2) + ' 件/天）',
        '排面销售弹性：' + fmt(elasticity, 2) + ' 倍（销量变化率 ÷ 排面变化率）'
      ].join('\n');
    }});

  add('retail-price-tag', 'office', '价签一致率',
    '抽查价签数（个）、价签一致数（个）、缺失价签数（个）、错误价签数（个）；一致、缺失与错误三者之和须等于抽查价签数，输出一致率（%）、缺失率（%）及错误率（%）。',
    '120,111,5,4',
    {'计算': input => {
      var a = args(input, ['抽查价签数', '价签一致数', '缺失价签数', '错误价签数']);
      var total = uint(a[0], '抽查价签数', 1, 10000000);
      var ok = uint(a[1], '价签一致数', 0, total);
      var missing = uint(a[2], '缺失价签数', 0, total);
      var wrong = uint(a[3], '错误价签数', 0, total);
      if (ok + missing + wrong !== total) fail('价签一致、缺失与错误数之和必须等于抽查价签数');
      return [
        '价签一致率：' + pct(ok, total) + '（一致 ' + ok + ' 个 / 抽查 ' + total + ' 个）',
        '缺失率：' + pct(missing, total) + '（' + missing + ' 个）；错误率：' + pct(wrong, total) + '（' + wrong + ' 个）'
      ].join('\n');
    }});

  /* ================= 三、客流分析（10 项） ================= */

  add('retail-capture-rate', 'office', '进店率',
    '门前经过人次（人次）、进店人次（人次）；进店人次不能超过门前经过人次，输出进店率（%）、未进店人次（人次）及每 100 位门前顾客进店人数（人）。',
    '4800,1152',
    {'计算': input => {
      var a = args(input, ['门前经过人次', '进店人次']);
      var passers = uint(a[0], '门前经过人次', 1, 1000000000);
      var entrants = uint(a[1], '进店人次', 0, passers);
      return [
        '进店率：' + pct(entrants, passers) + '（进店 ' + entrants + ' 人次 / 门前经过 ' + passers + ' 人次）',
        '未进店：' + (passers - entrants) + ' 人次；每 100 位门前顾客进店 ' + fmt(entrants / passers * 100, 2) + ' 人'
      ].join('\n');
    }});

  add('retail-dwell-conversion', 'office', '停留时长与成交',
    '首行填停留阈值（分钟）；其后逐行输入「停留分钟（分钟）,是否成交（1 成交 / 0 未成交）」；需同时有达到阈值和未达阈值的记录，输出两组人数（人）、成交率（%）、平均停留（分钟）、成交率差（百分点）及提升倍数（倍）。',
    `10
4,0
6,1
8,0
12,1
15,1
20,1`,
    {'计算': input => {
      var ls = lines(input, '停留成交数据', 5001);
      var first = cells(ls[0]);
      if (first.length !== 1) fail('首行只填停留阈值（分钟）');
      var threshold = pos(first[0], '停留阈值', 600);
      if (ls.length < 2) fail('至少需要填写成交记录');
      var a = {n: 0, deals: 0, sum: 0}, b = {n: 0, deals: 0, sum: 0};
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「停留分钟,是否成交」两列');
        var dwell = between(c[0], '停留分钟', 0, 1440);
        if (c[1] !== '0' && c[1] !== '1') fail('第 ' + (i + 1) + ' 行是否成交只能填 0（未成交）或 1（成交）');
        var g = dwell >= threshold ? a : b;
        g.n++;
        g.deals += Number(c[1]);
        g.sum += dwell;
      });
      if (a.n === 0 || b.n === 0) fail('至少需要 1 条达到停留阈值和 1 条未达停留阈值的记录');
      var ca = a.deals / a.n, cb = b.deals / b.n;
      var diff = (ca - cb) * 100;
      var liftText = cb > 0 ? fmt(ca / cb, 2) + ' 倍' : '未达阈值组成交率为 0，无法计算提升倍数';
      return [
        '达到阈值（≥' + fmt(threshold, 2) + ' 分钟）：' + a.n + ' 人，成交 ' + a.deals + ' 人，成交率 ' + fmt(ca * 100, 2) + '%；平均停留 ' + fmt(a.sum / a.n, 2) + ' 分钟',
        '未达阈值（<' + fmt(threshold, 2) + ' 分钟）：' + b.n + ' 人，成交 ' + b.deals + ' 人，成交率 ' + fmt(cb * 100, 2) + '%；平均停留 ' + fmt(b.sum / b.n, 2) + ' 分钟',
        '成交率差：' + signed(diff, 2) + ' 百分点；提升倍数：' + liftText
      ].join('\n');
    }});

  add('retail-floor-traffic', 'office', '楼层客流衰减',
    '按楼层由低到高逐行输入「楼层,客流量（人次）」；至少 2 层且各层客流须大于 0，输出各层相对首层到达率（%）、较上一层留存率（%）、首层至末层到达率（%）及最大流失区间。',
    `1F,2000
2F,1500
3F,1050
4F,630`,
    {'计算': input => {
      var ls = lines(input, '楼层客流数据', 20);
      if (ls.length < 2) fail('楼层客流衰减至少需要 2 个楼层');
      var seen = new Set(), rows = [];
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「楼层,客流量」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行楼层不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行楼层名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行楼层重复：' + name);
        seen.add(name);
        var count = uint(c[1], '客流量', 1, 1000000000);
        rows.push({name: name, count: count});
      });
      var first = rows[0];
      var out = [], worst = null;
      rows.forEach(function (r, i) {
        var reach = r.count / first.count * 100;
        if (i === 0) {
          out.push(r.name + '：' + r.count + ' 人次，相对首层到达率 ' + fmt(reach, 2) + '%（基准层）');
        } else {
          var prev = rows[i - 1];
          var keep = r.count / prev.count * 100;
          if (!worst || keep < worst.keep) worst = {from: prev.name, to: r.name, keep: keep};
          out.push(r.name + '：' + r.count + ' 人次，相对首层到达率 ' + fmt(reach, 2) + '%，较上一层留存率 ' + fmt(keep, 2) + '%');
        }
      });
      var last = rows[rows.length - 1];
      out.push('首层至末层到达率：' + pct(last.count, first.count) + '（' + last.name + ' ' + last.count + ' 人次 ÷ ' + first.name + ' ' + first.count + ' 人次）');
      out.push('最大流失区间：' + worst.from + ' → ' + worst.to + '，留存率 ' + fmt(worst.keep, 2) + '%');
      return out.join('\n');
    }});

  add('retail-queue-wait', 'office', '收银排队时长',
    '当前排队人数（人）、开放收银台数（台）、单笔平均收银分钟（分钟/笔）；按先到先得、各台效率相同、新到顾客取最短队列估算，输出新到顾客等待（分钟）、队列全部清空时长（分钟）及每台平均排队人数（人/台）。',
    '7,2,3',
    {'计算': input => {
      var a = args(input, ['当前排队人数', '开放收银台数', '单笔平均收银分钟']);
      var queue = uint(a[0], '当前排队人数', 0, 10000);
      var lanes = uint(a[1], '开放收银台数', 1, 100);
      var service = pos(a[2], '单笔平均收银分钟', 60);
      var newWait = Math.floor(queue / lanes) * service;
      var clear = Math.ceil(queue / lanes) * service;
      return [
        '新到顾客预计等待：' + fmt(newWait, 2) + ' 分钟（已有 ' + queue + ' 人排队，取最短队列；假设先到先得且各台效率相同）',
        '现有队列全部清空：' + fmt(clear, 2) + ' 分钟（' + queue + ' 人 ÷ ' + lanes + ' 台，向上取整 × 单笔 ' + fmt(service, 2) + ' 分钟）',
        '每台当前平均排队：' + fmt(queue / lanes, 2) + ' 人/台'
      ].join('\n');
    }});

  add('retail-traffic-peak', 'office', '分时客流不均衡',
    '逐行输入「时段,进店人数（人次）」，至少 2 个时段；输出总客流（人次）、场均客流（人次/时段）、峰值时段及占比（%）、高峰时段系数（倍）、峰谷比（倍）及前 3 时段集中度（%）。',
    `10:00-11:00,120
11:00-12:00,260
12:00-13:00,180
13:00-14:00,90
14:00-15:00,150`,
    {'计算': input => {
      var ls = lines(input, '分时客流数据', 48);
      if (ls.length < 2) fail('分时客流分析至少需要 2 个时段');
      var seen = new Set(), rows = [], total = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「时段,进店人数」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行时段不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行时段不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行时段重复：' + name);
        seen.add(name);
        var n = uint(c[1], '进店人数', 0, 1000000000);
        rows.push({name: name, n: n, idx: i});
        total += n;
      });
      if (total <= 0) fail('进店人数合计必须大于 0');
      var avg = total / rows.length;
      var peak = rows[0], low = null;
      rows.forEach(function (r) {
        if (r.n > peak.n) peak = r;
        if (r.n > 0 && (!low || r.n < low.n)) low = r;
      });
      var sorted = rows.slice().sort(function (a, b) { return b.n - a.n || a.idx - b.idx; });
      var topN = Math.min(3, sorted.length);
      var topSum = 0;
      for (var i = 0; i < topN; i++) topSum += sorted[i].n;
      return [
        '总客流：' + total + ' 人次；时段数：' + rows.length + ' 个；场均：' + fmt(avg, 2) + ' 人次/时段',
        '峰值时段：' + peak.name + '（' + peak.n + ' 人次，占 ' + pct(peak.n, total) + '）',
        '高峰时段系数：' + fmt(peak.n / avg, 2) + ' 倍（峰值 ÷ 场均）；峰谷比：' + fmt(peak.n / low.n, 2) + ' 倍（峰值 ÷ 最低非零时段 ' + low.name + ' ' + low.n + ' 人次）',
        '前 ' + topN + ' 时段集中度：' + fmt(topSum / total * 100, 2) + '%'
      ].join('\n');
    }});

  add('retail-traffic-group', 'office', '结伴客流结构',
    '逐行输入「同行人数（人/组）,组数（组）」；输出总组数（组）、总人数（人）、组均人数（人/组）及单人组、2 人组、3 人及以上组占比（%）。',
    `1,420
2,260
3,90
4,30`,
    {'计算': input => {
      var ls = lines(input, '结伴客流数据', 50);
      var map = new Map(), totalGroups = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「同行人数,组数」两列');
        var size = uint(c[0], '同行人数', 1, 50);
        var groups = uint(c[1], '组数', 1, 100000000);
        map.set(size, (map.get(size) || 0) + groups);
      });
      var totalPeople = 0, single = 0, two = 0, threePlus = 0;
      map.forEach(function (groups, size) {
        totalGroups += groups;
        totalPeople += size * groups;
        if (size === 1) single += groups;
        else if (size === 2) two += groups;
        else threePlus += groups;
      });
      return [
        '总组数：' + totalGroups + ' 组；总人数：' + totalPeople + ' 人；组均人数：' + fmt(totalPeople / totalGroups, 2) + ' 人/组',
        '单人组：' + single + ' 组（' + pct(single, totalGroups) + '）；2 人组：' + two + ' 组（' + pct(two, totalGroups) + '）',
        '3 人及以上组：' + threePlus + ' 组（' + pct(threePlus, totalGroups) + '）'
      ].join('\n');
    }});

  add('retail-traffic-index', 'office', '周末客流指数',
    '工作日总客流（人次）、工作日天数（天）、周末总客流（人次）、周末天数（天）；工作日总客流须大于 0，输出工作日日均（人次/天）、周末日均（人次/天）、周末客流指数（倍）、周末较工作日变化（%）及整体日均（人次/天）。',
    '24000,20,9000,8',
    {'计算': input => {
      var a = args(input, ['工作日总客流', '工作日天数', '周末总客流', '周末天数']);
      var wd = uint(a[0], '工作日总客流', 1, 1000000000000);
      var wdDays = uint(a[1], '工作日天数', 1, 366);
      var we = uint(a[2], '周末总客流', 0, 1000000000000);
      var weDays = uint(a[3], '周末天数', 1, 366);
      var wdAvg = wd / wdDays;
      var weAvg = we / weDays;
      var index = weAvg / wdAvg;
      var premium = (index - 1) * 100;
      var overall = (wd + we) / (wdDays + weDays);
      return [
        '工作日日均客流：' + fmt(wdAvg, 2) + ' 人次/天；周末日均客流：' + fmt(weAvg, 2) + ' 人次/天',
        '周末客流指数：' + fmt(index, 3) + ' 倍（周末日均 ÷ 工作日日均；1 为持平）',
        '周末较工作日：' + signed(premium, 2) + '%；统计期整体日均：' + fmt(overall, 2) + ' 人次/天'
      ].join('\n');
    }});

  add('retail-queue-abandon', 'office', '排队放弃统计',
    '排队总人数（人）、放弃人数（人）、放弃者平均等待（分钟）、未放弃者平均等待（分钟）；无放弃时放弃者平均等待填 0，全部放弃时未放弃者平均等待填 0；输出放弃率（%）、平均等待差（分钟）及放弃者等待时长占比（%）。',
    '180,15,12,6',
    {'计算': input => {
      var a = args(input, ['排队总人数', '放弃人数', '放弃者平均等待', '未放弃者平均等待']);
      var total = uint(a[0], '排队总人数', 1, 100000000);
      var abandon = uint(a[1], '放弃人数', 0, total);
      var abandonWait = between(a[2], '放弃者平均等待', 0, 600);
      var stayWait = between(a[3], '未放弃者平均等待', 0, 600);
      var stay = total - abandon;
      if (abandon === 0 && abandonWait !== 0) fail('放弃人数为 0 时，放弃者平均等待须填 0');
      if (stay === 0 && stayWait !== 0) fail('全部顾客放弃时，未放弃者平均等待须填 0');
      var aw = abandon * abandonWait, sw = stay * stayWait, allWait = aw + sw;
      var gapText = abandon === 0 ? '—（无放弃样本）' : stay === 0 ? '—（无未放弃样本）' : signed(abandonWait - stayWait, 2) + ' 分钟';
      return [
        '放弃率：' + pct(abandon, total) + '（放弃 ' + abandon + ' 人 / 排队 ' + total + ' 人）；未放弃：' + stay + ' 人',
        '平均等待差：' + gapText + '（放弃者 − 未放弃者）',
        '放弃者等待时长占比：' + (allWait > 0 ? pct(aw, allWait) : '0%') + '（放弃者等待总时长 ÷ 全部排队等待总时长）'
      ].join('\n');
    }});

  function frequencyMedian(rows, total) {
    let count = 0;
    for (let i = 0; i < rows.length; i++) {
      count += rows[i][1];
      if (count * 2 === total) return (rows[i][0] + rows[i + 1][0]) / 2;
      if (count * 2 > total) return rows[i][0];
    }
  }

  add('retail-dwell-bands', 'office', '停留时长分档',
    '逐行输入「停留分钟（分钟）,人数（人）」；按 <5、5–<15、15–<30、≥30 分钟四档汇总，输出各档人数（人）与占比（%）、平均停留（分钟）及加权中位停留（分钟）。',
    `3,40
8,60
12,50
20,30
35,20`,
    {'计算': input => {
      var ls = lines(input, '停留时长数据', 5000);
      var bands = [0, 0, 0, 0], total = 0, sum = 0, rows = [];
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「停留分钟,人数」两列');
        var dwell = between(c[0], '停留分钟', 0, 1440);
        var count = uint(c[1], '人数', 1, 10000000);
        var bi = dwell < 5 ? 0 : dwell < 15 ? 1 : dwell < 30 ? 2 : 3;
        bands[bi] += count;
        total += count;
        sum += dwell * count;
        rows.push([dwell, count]);
      });
      rows.sort((a,b) => a[0] - b[0]);
      var median = frequencyMedian(rows, total);
      var names = ['<5 分钟', '5–<15 分钟', '15–<30 分钟', '≥30 分钟'];
      return [
        names[0] + '：' + bands[0] + ' 人（' + pct(bands[0], total) + '）',
        names[1] + '：' + bands[1] + ' 人（' + pct(bands[1], total) + '）',
        names[2] + '：' + bands[2] + ' 人（' + pct(bands[2], total) + '）',
        names[3] + '：' + bands[3] + ' 人（' + pct(bands[3], total) + '）',
        '合计：' + total + ' 人；平均停留：' + fmt(sum / total, 2) + ' 分钟；加权中位停留：' + fmt(median, 2) + ' 分钟'
      ].join('\n');
    }});

  add('retail-traffic-balance', 'office', '在店人数平衡',
    '期初在店人数（人）、期间进店人数（人）、期间离店人数（人）、期末实点在店人数（人）；输出理论期末在店（人）、差异（人）、差异率（%）及平衡判定。',
    '120,860,845,140',
    {'计算': input => {
      var a = args(input, ['期初在店人数', '期间进店人数', '期间离店人数', '期末实点在店人数']);
      var start = uint(a[0], '期初在店人数', 0, 1000000000);
      var enter = uint(a[1], '期间进店人数', 0, 1000000000);
      var leave = uint(a[2], '期间离店人数', 0, 1000000000);
      var actual = uint(a[3], '期末实点在店人数', 0, 1000000000);
      var theory = start + enter - leave;
      if (theory < 0) fail('期间离店人数超过期初在店人数与期间进店人数之和');
      var diff = actual - theory;
      var rateText = theory > 0 ? signed(diff / theory * 100, 2) + '%' : (diff === 0 ? '0%' : '—（理论期末为 0）');
      var verdict = diff === 0 ? '平衡' : '不平衡（实点比理论' + (diff > 0 ? '多 ' : '少 ') + Math.abs(diff) + ' 人）';
      return [
        '理论期末在店：' + theory + ' 人（期初 ' + start + ' + 进店 ' + enter + ' − 离店 ' + leave + '）；实际期末在店：' + actual + ' 人',
        '差异：' + signed(diff, 0) + ' 人；差异率：' + rateText + '（相对理论期末）',
        '判定：' + verdict
      ].join('\n');
    }});

  /* ================= 四、商品篮分析（10 项） ================= */

  add('retail-basket-size', 'office', '购物篮件数分析',
    '逐行输入「件数（件/单）,订单数（单）」；输出订单总数（单）、商品总件数（件）、平均每单件数（件/单）、中位件数（件/单）、单件订单占比（%）及最大单篮件数（件）。',
    `1,60
2,130
3,90
4,40
5,20
8,10`,
    {'计算': input => {
      var ls = lines(input, '购物篮件数数据', 1000);
      var map = new Map(), totalOrders = 0, totalItems = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「件数,订单数」两列');
        var size = uint(c[0], '件数', 1, 10000);
        var orders = uint(c[1], '订单数', 1, 10000000);
        map.set(size, (map.get(size) || 0) + orders);
      });
      var rows = Array.from(map.entries()).sort(function (a, b) { return a[0] - b[0]; });
      rows.forEach(function (e) { totalOrders += e[1]; totalItems += e[0] * e[1]; });
      var median = frequencyMedian(rows, totalOrders);
      var single = map.get(1) || 0;
      return [
        '订单总数：' + totalOrders + ' 单；商品总件数：' + totalItems + ' 件',
        '平均每单件数：' + fmt(totalItems / totalOrders, 2) + ' 件/单；中位件数：' + median + ' 件/单',
        '单件订单：' + single + ' 单（' + pct(single, totalOrders) + '）；最大单篮：' + rows[rows.length - 1][0] + ' 件'
      ].join('\n');
    }});

  add('retail-basket-breadth', 'office', '购物篮品类广度',
    '每行一单，格式「订单号,品类1,品类2,…」；同一订单号可跨多行合并，同一品类在一单内只计一次；输出订单总数（单）、品类出现总次数（次）、平均每单品类数（个/单）、单品类订单占比（%）、3 品类及以上订单占比（%）及最大单篮品类数（个）。',
    `A001,饮料,零食
A002,饮料,日化,生鲜
A003,零食
A004,饮料,零食,生鲜,日化
A005,日化,生鲜`,
    {'计算': input => {
      var orders = parseOrders(input, '订单数据');
      var n = orders.size, sumCats = 0, single = 0, threePlus = 0, maxCats = 0;
      orders.forEach(function (set) {
        var k = set.size;
        sumCats += k;
        if (k === 1) single++;
        if (k >= 3) threePlus++;
        if (k > maxCats) maxCats = k;
      });
      return [
        '订单总数：' + n + ' 单；品类出现总次数：' + sumCats + ' 次',
        '平均每单品类数：' + fmt(sumCats / n, 2) + ' 个/单；单品类订单：' + single + ' 单（' + pct(single, n) + '）；3 品类及以上：' + threePlus + ' 单（' + pct(threePlus, n) + '）',
        '最大单篮品类数：' + maxCats + ' 个'
      ].join('\n');
    }});

  add('retail-pair-lift', 'office', '商品关联规则',
    '首行填「商品A,商品B」（须不同）；其后每行一单，格式「订单号,商品1,商品2,…」；输出 A、B 及同时出现的订单数（单）、支持度（%）、置信度 A→B（%）、反向置信度 B→A（%）及提升度（倍）。',
    `牛奶,面包
1001,牛奶,面包,鸡蛋
1002,牛奶,饼干
1003,面包,牛奶,零食
1004,面包,饮料
1005,牛奶,面包
1006,日化,饮料`,
    {'计算': input => {
      var ls = lines(input, '关联规则数据', 5001);
      var rule = cells(ls[0]);
      if (rule.length !== 2) fail('首行应为「商品A,商品B」两列');
      var A = rule[0], B = rule[1];
      if (!A || !B) fail('首行商品A与商品B不能为空');
      if (A === B) fail('关联规则的两个商品不能相同');
      if (A.length > 40 || B.length > 40) fail('商品名称不能超过 40 个字符');
      if (ls.length < 2) fail('请至少输入 1 单交易数据');
      var orders = parseOrders(ls.slice(1).join('\n'), '订单数据');
      var N = orders.size, nA = 0, nB = 0, nAB = 0;
      orders.forEach(function (set) {
        var a = set.has(A), b = set.has(B);
        if (a) nA++;
        if (b) nB++;
        if (a && b) nAB++;
      });
      if (nA === 0) fail('商品A「' + A + '」未出现在任何订单中');
      if (nB === 0) fail('商品B「' + B + '」未出现在任何订单中');
      var support = nAB / N * 100;
      var confAB = nAB / nA * 100;
      var confBA = nAB / nB * 100;
      var lift = nAB * N / (nA * nB);
      return [
        '规则：' + A + ' → ' + B + '；订单总数：' + N + ' 单',
        A + ' 出现：' + nA + ' 单；' + B + ' 出现：' + nB + ' 单；同时出现：' + nAB + ' 单',
        '支持度：' + fmt(support, 2) + '%；置信度（A→B）：' + fmt(confAB, 2) + '%；反向置信度（B→A）：' + fmt(confBA, 2) + '%',
        '提升度：' + fmt(lift, 3) + ' 倍（置信度 A→B ÷ B 的订单占比）'
      ].join('\n');
    }});

  add('retail-top-pairs', 'office', '高关联商品对',
    '每行一单，格式「订单号,商品1,商品2,…」；自动统计所有商品对，只保留共同出现至少 2 单的商品对，按提升度（倍）从高到低显示前 5 对，同时给出共现单数（单）、支持度（%）与置信度 A→B（%）。',
    `B01,咖啡,面包,牛奶
B02,咖啡,面包
B03,咖啡,牛奶
B04,面包,牛奶,果酱
B05,咖啡,面包,果酱
B06,牛奶,果酱`,
    {'计算': input => {
      var orders = parseOrders(input, '订单数据');
      var N = orders.size;
      var index = new Map(), counts = [], list = [];
      orders.forEach(function (set) {
        set.forEach(function (item) {
          if (!index.has(item)) {
            if (list.length >= 100) fail('商品种类不能超过 100 个，请先归并商品名称');
            index.set(item, list.length);
            list.push(item);
            counts.push(0);
          }
          counts[index.get(item)]++;
        });
      });
      var pair = new Map();
      orders.forEach(function (set) {
        var ids = [];
        set.forEach(function (item) { ids.push(index.get(item)); });
        for (var i = 0; i < ids.length; i++) {
          for (var j = i + 1; j < ids.length; j++) {
            var a = Math.min(ids[i], ids[j]), b = Math.max(ids[i], ids[j]);
            var key = a + '|' + b;
            pair.set(key, (pair.get(key) || 0) + 1);
          }
        }
      });
      var candidates = [];
      pair.forEach(function (nAB, key) {
        if (nAB < 2) return;
        var p = key.split('|'), a = Number(p[0]), b = Number(p[1]);
        var nA = counts[a], nB = counts[b];
        candidates.push({a: a, b: b, nAB: nAB, lift: nAB * N / (nA * nB), support: nAB / N * 100, conf: nAB / nA * 100});
      });
      if (!candidates.length) fail('没有共同出现至少 2 单的商品对，无法筛选高关联商品对');
      candidates.sort(function (x, y) { return y.lift - x.lift || y.nAB - x.nAB || x.a - y.a || x.b - y.b; });
      var out = ['排名\t商品A\t商品B\t共现单数\t支持度\t置信度A→B\t提升度'];
      candidates.slice(0, 5).forEach(function (r, i) {
        out.push((i + 1) + '\t' + list[r.a] + '\t' + list[r.b] + '\t' + r.nAB + '\t' + fmt(r.support, 2) + '%\t' + fmt(r.conf, 2) + '%\t' + fmt(r.lift, 3) + ' 倍');
      });
      out.push('订单总数：' + N + ' 单；进入排序的商品对：' + candidates.length + ' 对；仅显示提升度前 ' + Math.min(5, candidates.length) + ' 对');
      return out.join('\n');
    }});

  add('retail-category-cooccur', 'office', '品类共现矩阵',
    '每行一单，格式「订单号,品类1,品类2,…」；至少 2 个、最多 12 个不同品类，同一订单号可跨多行合并；输出品类×品类共现订单数矩阵（单），对角线为该品类出现订单数（单）。',
    `A001,饮料,零食
A002,饮料,日化,生鲜
A003,零食
A004,饮料,零食,生鲜,日化
A005,日化,生鲜`,
    {'计算': input => {
      var orders = parseOrders(input, '订单数据');
      var index = new Map(), cats = [];
      orders.forEach(function (set) {
        set.forEach(function (item) {
          if (!index.has(item)) {
            if (cats.length >= 12) fail('品类数不能超过 12 个，请先归并品类');
            index.set(item, cats.length);
            cats.push(item);
          }
        });
      });
      if (cats.length < 2) fail('至少需要 2 个不同品类才能生成共现矩阵');
      var m = cats.map(function () { return cats.map(function () { return 0; }); });
      orders.forEach(function (set) {
        var flags = cats.map(function (c) { return set.has(c); });
        for (var i = 0; i < cats.length; i++) {
          if (!flags[i]) continue;
          for (var j = 0; j < cats.length; j++) if (flags[j]) m[i][j]++;
        }
      });
      var out = ['品类共现订单数矩阵（订单 ' + orders.size + ' 单；对角线为品类出现订单数，单位：单）', '\t' + cats.join('\t')];
      m.forEach(function (row, i) { out.push(cats[i] + '\t' + row.join('\t')); });
      return out.join('\n');
    }});

  add('retail-basket-daypart', 'office', '分时篮子结构',
    '逐行输入「时段,件数（件/单）」，每行代表一单；按自定义时段名称汇总，最多 12 个时段；输出各时段订单数（单）与占比（%）、件数（件）与占比（%）、平均每单件数（件/单）及篮均最高时段。',
    `早市,2
早市,3
午市,4
午市,3
晚市,5
晚市,4
夜间,2`,
    {'计算': input => {
      var ls = lines(input, '分时篮子数据', 10000);
      var groups = new Map(), totalOrders = 0, totalItems = 0;
      ls.forEach(function (line, i) {
        var c = cells(line);
        if (c.length !== 2) fail('第 ' + (i + 1) + ' 行应为「时段,件数」两列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行时段不能为空');
        if (name.length > 20) fail('第 ' + (i + 1) + ' 行时段名称不能超过 20 个字符');
        var items = uint(c[1], '件数', 1, 1000);
        if (!groups.has(name)) {
          if (groups.size >= 12) fail('时段数不能超过 12 个，请合并时段名称');
          groups.set(name, {orders: 0, items: 0});
        }
        var g = groups.get(name);
        g.orders++;
        g.items += items;
        totalOrders++;
        totalItems += items;
      });
      var out = [], best = null;
      groups.forEach(function (g, name) {
        var avg = g.items / g.orders;
        if (!best || avg > best.avg) best = {name: name, avg: avg};
        out.push(name + '：订单 ' + g.orders + ' 单（' + pct(g.orders, totalOrders) + '），件数 ' + g.items + ' 件（' + pct(g.items, totalItems) + '），平均 ' + fmt(avg, 2) + ' 件/单');
      });
      out.push('合计：订单 ' + totalOrders + ' 单，件数 ' + totalItems + ' 件，平均 ' + fmt(totalItems / totalOrders, 2) + ' 件/单；篮均最高时段：' + best.name + '（' + fmt(best.avg, 2) + ' 件/单）');
      return out.join('\n');
    }});

  add('retail-basket-decomp', 'office', '篮子件数变化分解',
    '本期订单数（单）、本期平均每单件数（件/单）、对比期订单数（单）、对比期平均每单件数（件/单）；输出总件数变化（件）、变化率（%）、订单量效应（件）、篮子大小效应（件）及交互效应（件）。',
    '5200,3.4,4800,3.0',
    {'计算': input => {
      var a = args(input, ['本期订单数', '本期平均每单件数', '对比期订单数', '对比期平均每单件数']);
      var n1 = uint(a[0], '本期订单数', 1, 1000000000);
      var b1 = pos(a[1], '本期平均每单件数', 10000);
      var n0 = uint(a[2], '对比期订单数', 1, 1000000000);
      var b0 = pos(a[3], '对比期平均每单件数', 10000);
      var t1 = n1 * b1, t0 = n0 * b0;
      var orderEffect = (n1 - n0) * b0;
      var basketEffect = (b1 - b0) * n0;
      var interaction = (n1 - n0) * (b1 - b0);
      var delta = t1 - t0;
      return [
        '本期总件数：' + fmt(t1, 2) + ' 件；对比期总件数：' + fmt(t0, 2) + ' 件',
        '总变化：' + signed(delta, 2) + ' 件（' + signed(delta / t0 * 100, 2) + '%）',
        '订单量效应：' + signed(orderEffect, 2) + ' 件；篮子大小效应：' + signed(basketEffect, 2) + ' 件；交互效应：' + signed(interaction, 2) + ' 件',
        '校验：三项效应之和 ' + signed(orderEffect + basketEffect + interaction, 2) + ' 件（应等于总变化）'
      ].join('\n');
    }});

  add('retail-category-penetration', 'office', '品类渗透率',
    '首行填总订单数（单）；其后逐行输入「品类,购买订单数（单）,销售件数（件）」；输出各品类渗透率（%）、销售件数占比（%）、件/单（件/单）、未购买订单数（单），以及渗透率最高品类。',
    `1000
饮料,620,1450
零食,480,980
日化,260,410
生鲜,340,760`,
    {'计算': input => {
      var ls = lines(input, '品类渗透数据', 52);
      var first = cells(ls[0]);
      if (first.length !== 1) fail('首行只填总订单数（单）');
      var totalOrders = uint(first[0], '总订单数', 1, 1000000000);
      if (ls.length < 2) fail('至少需要 1 个品类的数据行');
      var seen = new Set(), rows = [], totalItems = 0;
      ls.slice(1).forEach(function (line, idx) {
        var i = idx + 1;
        var c = cells(line);
        if (c.length !== 3) fail('第 ' + (i + 1) + ' 行应为「品类,购买订单数,销售件数」三列');
        var name = c[0];
        if (!name) fail('第 ' + (i + 1) + ' 行品类名称不能为空');
        if (name.length > 30) fail('第 ' + (i + 1) + ' 行品类名称不能超过 30 个字符');
        if (seen.has(name)) fail('第 ' + (i + 1) + ' 行品类重复：' + name);
        seen.add(name);
        var buyers = uint(c[1], '购买订单数', 0, totalOrders);
        var items = uint(c[2], '销售件数', 0, 1000000000000);
        if (buyers === 0 && items !== 0) fail('第 ' + (i + 1) + ' 行购买订单数为 0 时，销售件数须为 0');
        if (buyers > 0 && items < buyers) fail('第 ' + (i + 1) + ' 行销售件数不能小于购买订单数（每单至少 1 件）');
        rows.push({name: name, buyers: buyers, items: items});
        totalItems += items;
      });
      if (totalItems <= 0) fail('各品类销售件数合计必须大于 0');
      var top = rows[0], out = [];
      rows.forEach(function (r) {
        if (r.buyers > top.buyers) top = r;
        out.push(r.name + '：购买订单 ' + r.buyers + ' 单，未购买 ' + (totalOrders - r.buyers) + ' 单，渗透率 ' + pct(r.buyers, totalOrders) + '；销售 ' + r.items + ' 件（占比 ' + fmt(r.items / totalItems * 100, 2) + '%），件/单 ' + (r.buyers > 0 ? fmt(r.items / r.buyers, 2) : '0') + ' 件/单');
      });
      out.push('总订单数：' + totalOrders + ' 单；销售件数合计：' + totalItems + ' 件；渗透率最高：' + top.name + '（' + pct(top.buyers, totalOrders) + '）');
      return out.join('\n');
    }});

  add('retail-promo-basket', 'office', '促销篮件数对比',
    '促销订单数（单）、促销订单件数合计（件）、非促销订单数（单）、非促销订单件数合计（件）；两组订单数均须大于 0 且件数不少于订单数，输出各组平均每单件数（件/单）、篮均差（件/单）、提升率（%）、促销订单占比（%）及促销件数占比（%）。',
    '420,1218,2580,6192',
    {'计算': input => {
      var a = args(input, ['促销订单数', '促销订单件数合计', '非促销订单数', '非促销订单件数合计']);
      var po = uint(a[0], '促销订单数', 1, 1000000000);
      var pi = uint(a[1], '促销订单件数合计', 1, 1000000000000);
      var no = uint(a[2], '非促销订单数', 1, 1000000000);
      var ni = uint(a[3], '非促销订单件数合计', 1, 1000000000000);
      if (pi < po) fail('促销订单件数合计不能小于促销订单数（每单至少 1 件）');
      if (ni < no) fail('非促销订单件数合计不能小于非促销订单数（每单至少 1 件）');
      var ap = pi / po, an = ni / no;
      var diff = ap - an;
      var lift = diff / an * 100;
      return [
        '促销篮：' + po + ' 单，' + pi + ' 件，平均 ' + fmt(ap, 2) + ' 件/单',
        '非促销篮：' + no + ' 单，' + ni + ' 件，平均 ' + fmt(an, 2) + ' 件/单',
        '篮均差：' + signed(diff, 2) + ' 件/单；提升率：' + signed(lift, 2) + '%（相对非促销篮）',
        '促销订单占比：' + pct(po, po + no) + '；促销件数占比：' + pct(pi, pi + ni)
      ].join('\n');
    }});

  add('retail-item-penetration', 'office', '单品渗透率排行',
    '每行一单，格式「订单号,商品1,商品2,…」；最多 100 个不同商品，同一订单号可跨多行合并；按出现订单数从高到低输出排名、出现订单数（单）、渗透率（%）及单件订单数（单）。',
    `A001,牛奶,面包
A002,牛奶,鸡蛋
A003,面包
A004,牛奶,面包,鸡蛋
A005,鸡蛋,饼干
A006,牛奶,饼干`,
    {'计算': input => {
      var orders = parseOrders(input, '订单数据');
      var N = orders.size, index = new Map(), list = [], counts = [], singles = [];
      orders.forEach(function (set) {
        set.forEach(function (item) {
          if (!index.has(item)) {
            if (list.length >= 100) fail('商品种类不能超过 100 个，请先归并商品名称');
            index.set(item, list.length);
            list.push(item);
            counts.push(0);
            singles.push(0);
          }
        });
        set.forEach(function (item) { counts[index.get(item)]++; });
        if (set.size === 1) {
          var onlyName = '';
          set.forEach(function (item) { onlyName = item; });
          singles[index.get(onlyName)]++;
        }
      });
      var rows = list.map(function (name, i) { return {name: name, count: counts[i], single: singles[i], idx: i}; });
      rows.sort(function (a, b) { return b.count - a.count || a.idx - b.idx; });
      var out = ['排名\t商品\t出现订单数\t渗透率\t单件订单数'];
      rows.forEach(function (r, i) {
        out.push((i + 1) + '\t' + r.name + '\t' + r.count + ' 单\t' + pct(r.count, N) + '\t' + r.single + ' 单');
      });
      out.push('订单总数：' + N + ' 单；商品种类：' + rows.length + ' 个；渗透率最高：' + rows[0].name + '（' + pct(rows[0].count, N) + '）');
      return out.join('\n');
    }});
})();
