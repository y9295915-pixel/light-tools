// 物流计算：仓储库存、包装装箱、运输用量、订单管理
// 单位假设：数量为件/箱/托/辆/个库位；尺寸为米，体积为立方米；重量为千克；金额为元，比例为百分比。
(function () {
  'use strict';

  // ---- 仓储库存 ----
  calc('stock-pallet', 'office', '所需托盘数', '箱数,每托箱数', '240,40', (boxes, perPallet) => {
    if (!Number.isInteger(boxes) || boxes < 0) throw new Error('箱数必须为非负整数');
    if (!Number.isInteger(perPallet) || perPallet <= 0) throw new Error('每托箱数必须为正整数');
    return Math.ceil(boxes / perPallet) + ' 托';
  });

  calc('stock-reorder', 'office', '补货点', '日均销量(件),交期(天)', '30,7', (daily, leadDays) => {
    if (daily < 0) throw new Error('日均销量不能为负数');
    if (leadDays < 0) throw new Error('交期不能为负数');
    return Math.ceil(daily * leadDays) + ' 件';
  });

  calc('stock-cover', 'office', '库存可用天数', '库存(件),日均销量(件)', '210,30', (stock, daily) => {
    if (stock < 0) throw new Error('库存不能为负数');
    if (daily <= 0) throw new Error('日均销量必须大于 0');
    return +(stock / daily).toFixed(1) + ' 天';
  });

  calc('stock-sell-through', 'office', '售罄率', '已售(件),期末库存(件)', '80,20', (sold, stock) => {
    if (sold < 0 || stock < 0) throw new Error('已售和库存不能为负数');
    if (sold + stock === 0) throw new Error('已售与库存不能同时为 0');
    return (sold / (sold + stock) * 100).toFixed(1) + '%';
  });

  // 差异率 = (实盘 - 账面) / 账面
  calc('stock-shrink', 'office', '库存差异率', '账面数,实盘数', '1000,980', (book, actual) => {
    if (book <= 0) throw new Error('账面数必须大于 0');
    if (actual < 0) throw new Error('实盘数不能为负数');
    return ((actual - book) / book * 100).toFixed(1) + '%';
  });

  calc('stock-slot', 'office', '所需库位数', '箱数,每库位箱数', '500,24', (boxes, perSlot) => {
    if (!Number.isInteger(boxes) || boxes < 0) throw new Error('箱数必须为非负整数');
    if (!Number.isInteger(perSlot) || perSlot <= 0) throw new Error('每库位箱数必须为正整数');
    return Math.ceil(boxes / perSlot) + ' 个库位';
  });

  // ---- 包装装箱 ----
  calc('stock-leftover', 'office', '装箱余数', '件数,每箱容量', '50,12', (items, perBox) => {
    if (!Number.isInteger(items) || items < 0) throw new Error('件数必须为非负整数');
    if (!Number.isInteger(perBox) || perBox <= 0) throw new Error('每箱容量必须为正整数');
    return items % perBox + ' 件';
  });

  calc('stock-cbm', 'office', '单箱体积', '长(米),宽(米),高(米)', '0.6,0.4,0.3', (l, w, h) => {
    if (l <= 0 || w <= 0 || h <= 0) throw new Error('长、宽、高必须大于 0');
    return +(l * w * h).toFixed(4) + ' m³';
  });

  calc('stock-total-cbm', 'office', '总体积', '箱数,单箱体积(m³)', '100,0.072', (boxes, boxCbm) => {
    if (!Number.isInteger(boxes) || boxes < 0) throw new Error('箱数必须为非负整数');
    if (boxCbm <= 0) throw new Error('单箱体积必须大于 0');
    return +(boxes * boxCbm).toFixed(3) + ' m³';
  });

  calc('stock-gross-weight', 'office', '总毛重', '件数,单件毛重(kg)', '50,2.4', (items, unitWeight) => {
    if (!Number.isInteger(items) || items < 0) throw new Error('件数必须为非负整数');
    if (unitWeight < 0) throw new Error('单件毛重不能为负数');
    return +(items * unitWeight).toFixed(3) + ' kg';
  });

  calc('stock-density', 'office', '货物密度', '重量(kg),体积(m³)', '120,0.5', (weight, volume) => {
    if (weight < 0) throw new Error('重量不能为负数');
    if (volume <= 0) throw new Error('体积必须大于 0');
    return +(weight / volume).toFixed(2) + ' kg/m³';
  });

  // ---- 运输用量 ----
  calc('stock-container', 'office', '集装箱可装箱数', '柜内容积(m³),单箱体积(m³)', '28,0.072', (containerCbm, boxCbm) => {
    if (containerCbm <= 0) throw new Error('柜内容积必须大于 0');
    if (boxCbm <= 0) throw new Error('单箱体积必须大于 0');
    return Math.floor(containerCbm / boxCbm) + ' 箱';
  });

  calc('stock-truck', 'office', '所需车辆数', '总箱数,每车箱数', '1000,120', (boxes, perTruck) => {
    if (!Number.isInteger(boxes) || boxes < 0) throw new Error('总箱数必须为非负整数');
    if (!Number.isInteger(perTruck) || perTruck <= 0) throw new Error('每车箱数必须为正整数');
    return Math.ceil(boxes / perTruck) + ' 辆';
  });

  calc('stock-load-rate', 'office', '装载率', '货物体积(m³),车厢容积(m³)', '20,28', (cargo, capacity) => {
    if (cargo < 0) throw new Error('货物体积不能为负数');
    if (capacity <= 0) throw new Error('车厢容积必须大于 0');
    if (cargo > capacity) throw new Error('货物体积不能超过车厢容积');
    return (cargo / capacity * 100).toFixed(1) + '%';
  });

  // ---- 订单管理 ----
  calc('office-line-amount', 'office', '订单行金额', '数量,单价(元)', '12,9.9', (qty, price) => {
    if (qty < 0) throw new Error('数量不能为负数');
    if (price < 0) throw new Error('单价不能为负数');
    return +(qty * price).toFixed(2) + ' 元';
  });

  calc('office-discount', 'office', '折后金额', '原价(元),减免比例(%)，例如 15 表示减价 15%', '200,15', (price, discount) => {
    if (price < 0) throw new Error('原价不能为负数');
    if (discount < 0 || discount > 100) throw new Error('折扣率必须在 0 到 100 之间');
    return +(price * (1 - discount / 100)).toFixed(2) + ' 元';
  });

  calc('office-tax-included', 'office', '含税金额', '不含税金额(元),税率(%)', '100,13', (amount, rate) => {
    if (amount < 0) throw new Error('不含税金额不能为负数');
    if (rate < 0) throw new Error('税率不能为负数');
    return +(amount * (1 + rate / 100)).toFixed(2) + ' 元';
  });

  calc('office-avg-order', 'office', '客单价', '销售额(元),订单数', '10000,80', (sales, orders) => {
    if (sales < 0) throw new Error('销售额不能为负数');
    if (!Number.isInteger(orders) || orders <= 0) throw new Error('订单数必须为正整数');
    return +(sales / orders).toFixed(2) + ' 元';
  });

  calc('office-conversion', 'office', '转化率', '订单数,访问数', '80,2000', (orders, visits) => {
    if (!Number.isInteger(orders) || orders < 0) throw new Error('订单数必须为非负整数');
    if (!Number.isInteger(visits) || visits <= 0) throw new Error('访问数必须为正整数');
    if (orders > visits) throw new Error('订单数不能大于访问数');
    return (orders / visits * 100).toFixed(2) + '%';
  });

  calc('office-return-rate', 'office', '退货率', '退货数,订单数', '8,80', (returns, orders) => {
    if (!Number.isInteger(returns) || returns < 0) throw new Error('退货数必须为非负整数');
    if (!Number.isInteger(orders) || orders <= 0) throw new Error('订单数必须为正整数');
    if (returns > orders) throw new Error('退货数不能大于订单数');
    return (returns / orders * 100).toFixed(2) + '%';
  });
})();
