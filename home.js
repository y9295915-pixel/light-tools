/* home.js - 居家装修用量与预算工具
 * 单位约定：房间尺寸用 m，面积用 m²，瓷砖/地板尺寸用 cm，缝宽/缝深用 mm，价格用人民币元。
 * 仅估算材料用量与费用，不涉及结构、承重、水电等安全建议。
 */
(function () {
  'use strict';

  const fmt = (x, d = 2) => String(Number(x.toFixed(d)));
  const money = x => (Math.round((x + Number.EPSILON) * 100) / 100).toFixed(2);
  const up = x => Math.ceil(x * (1 - 1e-12));
  const positive = (x, name) => {
    if (!(x > 0)) throw Error(name + '必须大于 0');
  };
  const percent = (x, name) => {
    if (!(x >= 0 && x <= 100)) throw Error(name + '必须在 0 到 100 之间');
  };
  const count = (x, name) => {
    if (!(Number.isInteger(x) && x > 0)) throw Error(name + '必须为正整数');
  };

  calc('home-wall-area', 'life', '墙面面积', '房间长 m,房间宽 m,层高 m,门窗总面积 m²', '5,4,2.8,6', (a, b, c, d) => {
    positive(a, '房间长');
    positive(b, '房间宽');
    positive(c, '层高');
    if (d < 0) throw Error('门窗总面积不能小于 0');
    const wall = 2 * (a + b) * c - d;
    if (!(wall > 0)) throw Error('门窗总面积必须小于墙面总面积');
    return '墙面面积：' + fmt(wall) + ' m²（已扣除门窗，不含顶面）';
  });

  calc('home-floor-area', 'life', '地板采购面积', '房间长 m,房间宽 m,损耗率 %', '5,4,8', (a, b, c) => {
    positive(a, '房间长');
    positive(b, '房间宽');
    percent(c, '损耗率');
    const area = a * b;
    return '房间面积：' + fmt(area) + ' m²，采购面积：' + fmt(area * (1 + c / 100)) + ' m²（含 ' + fmt(c) + '% 损耗）';
  });

  calc('home-floor', 'life', '地板箱数', '面积 m²,地板长 cm,地板宽 cm,每箱片数', '20,120,20,10', (a, b, c, d) => {
    positive(a, '面积');
    positive(b, '地板长');
    positive(c, '地板宽');
    count(d, '每箱片数');
    const pieces = Math.ceil(a * 10000 / b / c);
    return '需地板：' + up(pieces / d) + ' 箱（共 ' + pieces + ' 片，未含损耗）';
  });

  calc('home-wall-paint', 'life', '墙漆用量', '墙面面积 m²,涂刷遍数,每升涂布面积 m²', '30,2,10', (a, b, c) => {
    positive(a, '墙面面积');
    count(b, '涂刷遍数');
    positive(c, '每升涂布面积');
    return '需墙漆：' + fmt(a * b / c) + ' L';
  });

  calc('home-paint-cost', 'life', '墙漆预算', '用漆量 L,每桶容量 L,每桶价格 元', '6,5,280', (a, b, c) => {
    positive(a, '用漆量');
    positive(b, '每桶容量');
    positive(c, '每桶价格');
    const buckets = up(a / b);
    return '需购买：' + buckets + ' 桶，预算：' + money(buckets * c) + ' 元';
  });

  calc('home-tile', 'life', '地砖片数', '面积 m²,砖长 cm,砖宽 cm', '10,60,60', (a, b, c) => {
    positive(a, '面积');
    positive(b, '砖长');
    positive(c, '砖宽');
    return Math.ceil(a * 10000 / b / c) + ' 片';
  });

  calc('home-tile-cost', 'life', '地砖预算', '地砖片数,每片价格 元', '28,35', (a, b) => {
    count(a, '地砖片数');
    positive(b, '每片价格');
    return '地砖预算：' + money(a * b) + ' 元';
  });

  calc('home-tile-glue', 'life', '瓷砖胶袋数', '贴砖面积 m²,每平方米用量 kg,每袋重量 kg', '10,5,20', (a, b, c) => {
    positive(a, '贴砖面积');
    positive(b, '每平方米用量');
    positive(c, '每袋重量');
    const kg = a * b;
    return '需瓷砖胶：' + up(kg / c) + ' 袋（共 ' + fmt(kg) + ' kg）';
  });

  calc('home-grout', 'life', '填缝剂用量', '贴砖面积 m²,砖长 cm,砖宽 cm,缝宽 mm,缝深 mm,密度 g/cm³', '10,60,60,2,3,1.6', (a, b, c, d, e, f) => {
    positive(a, '贴砖面积');
    positive(b, '砖长');
    positive(c, '砖宽');
    positive(d, '缝宽');
    positive(e, '缝深');
    positive(f, '密度');
    // 砖缝总长≈砖数×(砖长+砖宽)，再乘缝宽、缝深与密度
    const kg = a * 10000 * (b + c) / (b * c) * (d / 10) * (e / 10) * f / 1000;
    return '填缝剂约需：' + fmt(kg, 3) + ' kg（按砖缝体积估算，未含损耗）';
  });

  calc('home-wallpaper', 'life', '壁纸卷数', '墙面面积 m²,卷宽 m,卷长 m,损耗率 %', '25,0.53,10,10', (a, b, c, d) => {
    positive(a, '墙面面积');
    positive(b, '卷宽');
    positive(c, '卷长');
    percent(d, '损耗率');
    return '需壁纸：' + up(a * (1 + d / 100) / (b * c)) + ' 卷（含 ' + fmt(d) + '% 损耗，按面积估算）';
  });

  calc('home-wallpaper-cost', 'life', '壁纸预算', '壁纸卷数,每卷价格 元', '6,180', (a, b) => {
    count(a, '壁纸卷数');
    positive(b, '每卷价格');
    return '壁纸预算：' + money(a * b) + ' 元';
  });

  calc('home-curtain', 'life', '窗帘布料', '窗宽 m,窗帘高度 m,褶皱倍数,布料幅宽 m', '2,2.5,2,2.8', (a, b, c, d) => {
    positive(a, '窗宽');
    positive(b, '窗帘高度');
    if (!(c >= 1)) throw Error('褶皱倍数不能小于 1');
    positive(d, '布料幅宽');
    const panels = up(a * c / d);
    return '需布料：' + fmt(panels * b) + ' m（' + panels + ' 幅，每幅 ' + fmt(b) + ' m）';
  });

  calc('home-curtain-cost', 'life', '窗帘预算', '布料米数,每米价格 元,辅料费 元', '5,80,120', (a, b, c) => {
    positive(a, '布料米数');
    positive(b, '每米价格');
    if (c < 0) throw Error('辅料费不能小于 0');
    return '窗帘预算：' + money(a * b + c) + ' 元（布料 ' + money(a * b) + ' 元 + 辅料 ' + money(c) + ' 元）';
  });

  calc('home-putty', 'life', '腻子粉袋数', '墙面面积 m²,每平方米用量 kg,每袋重量 kg', '30,2,20', (a, b, c) => {
    positive(a, '墙面面积');
    positive(b, '每平方米用量');
    positive(c, '每袋重量');
    const kg = a * b;
    return '需腻子粉：' + up(kg / c) + ' 袋（共 ' + fmt(kg) + ' kg）';
  });

  calc('home-baseboard', 'life', '踢脚线根数', '房间周长 m,门洞总宽 m,每根长度 m', '28,3,2.4', (a, b, c) => {
    positive(a, '房间周长');
    if (b < 0) throw Error('门洞总宽不能小于 0');
    positive(c, '每根长度');
    if (!(a > b)) throw Error('门洞总宽必须小于房间周长');
    const length = a - b;
    return '需踢脚线：' + up(length / c) + ' 根（净长 ' + fmt(length) + ' m，未含损耗）';
  });

  calc('home-cornice', 'life', '石膏线条数', '房间周长 m,每根长度 m,损耗率 %', '28,2.4,5', (a, b, c) => {
    positive(a, '房间周长');
    positive(b, '每根长度');
    percent(c, '损耗率');
    return '需石膏线：' + up(a * (1 + c / 100) / b) + ' 根（含 ' + fmt(c) + '% 损耗）';
  });

  calc('home-board', 'life', '柜体板材张数', '柜体投影面积 m²,板材长 m,板材宽 m,损耗率 %', '4,2.44,1.22,10', (a, b, c, d) => {
    positive(a, '柜体投影面积');
    positive(b, '板材长');
    positive(c, '板材宽');
    percent(d, '损耗率');
    return '需板材：' + up(a * (1 + d / 100) / (b * c)) + ' 张（含 ' + fmt(d) + '% 损耗，按面积估算）';
  });

  calc('home-carpet', 'life', '地毯预算', '房间长 m,房间宽 m,每平方米价格 元,损耗率 %', '5,4,80,5', (a, b, c, d) => {
    positive(a, '房间长');
    positive(b, '房间宽');
    positive(c, '每平方米价格');
    percent(d, '损耗率');
    const area = a * b * (1 + d / 100);
    return '采购面积：' + fmt(area) + ' m²，地毯预算：' + money(area * c) + ' 元（含 ' + fmt(d) + '% 损耗）';
  });

  calc('home-budget', 'life', '装修总预算', '基础施工费 元,主材费 元,人工费 元,预备金比例 %', '20000,50000,15000,10', (a, b, c, d) => {
    if (a < 0) throw Error('基础施工费不能小于 0');
    if (b < 0) throw Error('主材费不能小于 0');
    if (c < 0) throw Error('人工费不能小于 0');
    if (!(a + b + c > 0)) throw Error('基础施工费、主材费、人工费合计必须大于 0');
    percent(d, '预备金比例');
    const base = a + b + c, reserve = base * d / 100;
    return '装修总预算：' + money(base + reserve) + ' 元（其中预备金 ' + money(reserve) + ' 元）';
  });

  calc('home-cost-area', 'life', '每平米造价', '总预算 元,建筑面积 m²', '93500,100', (a, b) => {
    positive(a, '总预算');
    positive(b, '建筑面积');
    return '每平米造价：' + money(a / b) + ' 元/m²';
  });
})();
