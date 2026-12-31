/* garden.js - 园艺、花盆、种植排布与浇灌用量计算（20 项）
 * 依赖全局 calc(id, cat, name, desc, sample, fn)，按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 garden- 前缀并注册到 life 分类；仅计算用量、排布与灌溉，不含药剂建议。
 *
 * 单位假设：
 *   花盆尺寸、土深、株行距用 cm；地块长宽用 m，面积用 m²；
 *   土量、水量、覆盖物用 L（1 L = 1000 cm³，1 m³ = 1000 L）；
 *   1 mm 降雨或灌水深度 = 1 L/m²；比例、效率、搭接率用 %（0–100）；
 *   滴灌流量用 L/h，时长用 min；袋数、株数、行数、次数按题意取整。
 */
(function () {
  'use strict';

  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error(name + '必须是有限数字');
    return x;
  }

  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw Error(name + '必须大于 0');
    return x;
  }

  function nonneg(name, x) {
    finite(name, x);
    if (x < 0) throw Error(name + '不能小于 0');
    return x;
  }

  function percent(name, x) {
    finite(name, x);
    if (x < 0 || x > 100) throw Error(name + '必须在 0 到 100 之间');
    return x;
  }

  function positiveInt(name, x) {
    finite(name, x);
    if (!Number.isSafeInteger(x) || x <= 0) throw Error(name + '必须为正整数');
    return x;
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }

  function up(x) {
    return Math.ceil(x * (1 - 1e-12));
  }

  calc('garden-pot', 'life', '锥台圆盆土量', '土面直径 cm,盆底内径 cm,土深 cm', '30,20,20', (d, b, h) => {
    pos('土面直径', d); pos('盆底内径', b); pos('土深', h);
    return fmt(Math.PI * h * (d*d + d*b + b*b) / 12000, 3) + ' L';
  });

  calc('garden-planter', 'life', '长方盆换土量', '内长 cm,内宽 cm,土深 cm,保留根团体积 L', '50,20,15,3', (l,w,h,v) => {
    pos('长', l); pos('宽', w); pos('土深', h); nonneg('根团体积', v);
    const capacity = l*w*h / 1000;
    if (v > capacity) throw Error('根团体积超过花盆容量');
    return fmt(capacity - v, 3) + ' L';
  });

  // 3. 营养土袋数 = 向上取整(需土量 ÷ 每袋容量)
  calc('garden-soil-bags', 'life', '营养土袋数', '需土量 L,每袋容量 L', '15,5', function (need, bag) {
    pos('需土量', need);
    pos('每袋容量', bag);
    return Math.max(1, up(need / bag)) + ' 袋';
  });

  // 4. 圆盆土深 = 土量 × 4000 ÷ (π × 内径²)，单位 cm
  calc('garden-soil-depth', 'life', '圆盆土深', '土量 L,内径 cm', '15,30', function (v, d) {
    pos('土量', v);
    pos('内径', d);
    return fmt(v * 4000 / (Math.PI * d * d), 2) + ' cm';
  });

  // 5. 配土成分 = 总土量 × 该成分份数 ÷ 份数合计
  calc('garden-soil-mix', 'life', '配土成分用量', '总土量 L,泥炭份数,椰糠份数,珍珠岩份数', '20,3,2,1', function (total, a, b, c) {
    pos('总土量', total);
    nonneg('泥炭份数', a);
    nonneg('椰糠份数', b);
    nonneg('珍珠岩份数', c);
    var sum = a + b + c;
    if (sum <= 0) throw Error('三种成分份数合计必须大于 0');
    return '泥炭 ' + fmt(total * a / sum, 2) + ' L，椰糠 ' + fmt(total * b / sum, 2) +
      ' L，珍珠岩 ' + fmt(total * c / sum, 2) + ' L';
  });

  // 6. 方格种植株数 = (沿长点数) × (沿宽点数)，从边缘起算
  calc('garden-grid', 'life', '方格种植株数', '地块长 m,地块宽 m,株行距 cm', '2,1,30', function (l, w, s) {
    pos('地块长', l);
    pos('地块宽', w);
    pos('株行距', s);
    var nx = Math.floor(l * 100 / s + 1e-9) + 1;
    var ny = Math.floor(w * 100 / s + 1e-9) + 1;
    return '共 ' + (nx * ny) + ' 株（沿长 ' + nx + ' 株、沿宽 ' + ny + ' 株，从边缘起算）';
  });

  // 7. 单行株数 = floor(行长 cm ÷ 株距 cm) + 1
  calc('garden-row', 'life', '单行株数', '行长 m,株距 cm', '5,25', function (l, s) {
    pos('行长', l);
    pos('株距', s);
    return (Math.floor(l * 100 / s + 1e-9) + 1) + ' 株（从边缘起算）';
  });

  // 8. 花坛行数 = floor(可用宽度 cm ÷ 行距 cm) + 1
  calc('garden-rows', 'life', '花坛行数', '花坛宽 m,行距 cm,两侧各留边 cm', '1.2,25,10', function (w, s, edge) {
    pos('花坛宽', w);
    pos('行距', s);
    nonneg('留边', edge);
    if (edge * 2 > w * 100) throw Error('两侧留边超过花坛宽度');
    return (Math.floor((w * 100 - edge * 2) / s + 1e-9) + 1) + ' 行';
  });

  // 9. 环形花坛株数 = floor(π × 直径 cm ÷ 株距 cm)，闭合环不额外加 1
  calc('garden-ring', 'life', '环形花坛株数', '环形中心线直径 m,株距 cm', '2,30', function (d, s) {
    pos('直径', d);
    pos('株距', s);
    var length = Math.PI * d;
    var n = Math.floor(length * 100 / s + 1e-9);
    return n + ' 株（中心线周长 ' + fmt(length, 2) + ' m）';
  });

  // 10. 高架菜床土量 = 长 × 宽 × 深度，换算为 L
  calc('garden-raised-bed', 'life', '高架菜床土量', '长 m,宽 m,深度 cm', '2.4,1.2,30', function (l, w, h) {
    pos('长', l);
    pos('宽', w);
    pos('深度', h);
    var cubic = l * w * h / 100;
    return fmt(cubic * 1000, 2) + ' L（' + fmt(cubic, 3) + ' m³）';
  });

  // 11. 种植面积 = 长 × 宽，单位 m²
  calc('garden-bed-area', 'life', '种植面积', '长 m,宽 m', '2.4,1.2', function (l, w) {
    pos('长', l);
    pos('宽', w);
    return fmt(l * w, 2) + ' m²';
  });

  // 12. 覆盖物用量 = 面积 × 厚度 cm × 10，单位 L（1 cm 厚、1 m² 为 10 L）
  calc('garden-mulch', 'life', '覆盖物用量', '覆盖面积 m²,覆盖厚度 cm', '10,5', function (a, h) {
    pos('覆盖面积', a);
    pos('覆盖厚度', h);
    var litres = a * h * 10;
    return fmt(litres, 1) + ' L（' + fmt(litres / 1000, 3) + ' m³）';
  });

  // 13. 播种量 = 播种面积 × 每平方米播种量
  calc('garden-seed', 'life', '播种量', '播种面积 m²,每平方米播种量 g', '10,2.5', function (a, rate) {
    pos('播种面积', a);
    pos('每平方米播种量', rate);
    return fmt(a * rate, 2) + ' g';
  });

  // 14. 预计成苗数 = floor(播种粒数 × 发芽率 ÷ 100)
  calc('garden-germination', 'life', '预计成苗数', '播种粒数,发芽率 %', '200,85', function (seeds, rate) {
    positiveInt('播种粒数', seeds);
    percent('发芽率', rate);
    return Math.floor(seeds * rate / 100 + 1e-9) + ' 株';
  });

  // 15. 单次浇水量 = 浇灌面积 × 灌水定额
  calc('garden-water', 'life', '单次浇水量', '浇灌面积 m²,灌水定额 L/m²', '10,5', function (a, q) {
    pos('浇灌面积', a);
    pos('灌水定额', q);
    return fmt(a * q, 2) + ' L';
  });

  // 16. 滴灌时长 = 面积 × 灌水深度 mm ÷ 流量 L/h × 60，单位 min
  calc('garden-drip', 'life', '滴灌时长', '浇灌面积 m²,灌水深度 mm,滴灌流量 L/h', '20,5,100', function (a, h, q) {
    pos('浇灌面积', a);
    pos('灌水深度', h);
    pos('滴灌流量', q);
    var litres = a * h;
    return fmt(litres / q * 60, 1) + ' min（需水 ' + fmt(litres, 1) + ' L）';
  });

  // 17. 水箱可浇面积 = 水箱水量 ÷ 灌水定额
  calc('garden-water-area', 'life', '水箱可浇面积', '水箱水量 L,灌水定额 L/m²', '50,5', function (v, q) {
    pos('水箱水量', v);
    pos('灌水定额', q);
    return fmt(v / q, 2) + ' m²';
  });

  // 18. 雨水收集量 = 集雨面积 × 降雨量 mm × 收集效率 %（mm × m² = L）
  calc('garden-rainwater', 'life', '雨水收集量', '集雨面积 m²,降雨量 mm,收集效率 %', '50,20,85', function (a, r, e) {
    pos('集雨面积', a);
    nonneg('降雨量', r);
    percent('收集效率', e);
    return fmt(a * r * e / 100, 1) + ' L';
  });

  // 19. 可浇次数 = floor(水箱水量 ÷ 单次浇水量)，并给出余量
  calc('garden-water-count', 'life', '水箱可浇次数', '水箱水量 L,单次浇水量 L', '50,12', function (v, use) {
    pos('水箱水量', v);
    pos('单次浇水量', use);
    var n = Math.floor(v / use + 1e-9);
    var rest = Math.max(0, v - n * use);
    return n + ' 次（剩余 ' + fmt(rest, 2) + ' L）';
  });

  // 20. 防草布用量 = 长 × 宽 × (1 + 搭接率 ÷ 100)
  calc('garden-cover', 'life', '防草布用量', '地块长 m,地块宽 m,搭接率 %', '5,3,10', function (l, w, r) {
    pos('地块长', l);
    pos('地块宽', w);
    percent('搭接率', r);
    return fmt(l * w * (1 + r / 100), 2) + ' m²（含 ' + fmt(r, 2) + '% 搭接）';
  });
})();
