/* pottery.js - 陶艺泥料、石膏模具、几何成型与收缩放尺工具（40 项，life 分类，id 前缀 pottery-）
 * 浏览器经典脚本 IIFE，无外部依赖，只做数值计算并返回文本。
 * 通过全局 add(id, cat, name, desc, sample, actions) 注册；Node 直接运行时自动收集供自测。
 * 输入为英文或中文逗号分隔的数字，每个工具只有“计算”动作；说明中逐项标注单位。
 * 单位约定：坯体尺寸用 cm，壁厚/长度用 mm，体积用 mL/L/cm³，重量用 g/kg，密度 g/cm³，角度 °，比例 %。
 * 自测：node pottery.js
 */
(function (root) {
  'use strict';

  var collected = {};
  var isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;

  function add(id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: String(sample), actions: actions };
    if (!isMain && root && typeof root.add === 'function' && root.add !== add) {
      root.add(id, cat, name, desc, String(sample), actions);
    }
  }

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw new Error(message); }

  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果超出可计算范围');
    var v = Number(x.toFixed(d == null ? 2 : d));
    return String(v === 0 ? 0 : v);
  }

  function checkFinite(x, label) {
    if (typeof x !== 'number' || !isFinite(x)) fail((label || '计算结果') + '超出可计算范围');
    return x;
  }

  function numToken(token, label, spec) {
    var s = String(token == null ? '' : token).trim();
    if (!s) fail(label + '不能为空');
    if (!NUM_RE.test(s)) fail(label + '不是有效数字：' + s);
    var value = Number(s);
    if (!isFinite(value)) fail(label + '超出可计算范围');
    if (spec.int && !Number.isInteger(value)) fail(label + '必须是整数');
    if (value < spec.min || value > spec.max) {
      fail(label + '需在 ' + spec.min + '~' + spec.max + (spec.unit ? ' ' + spec.unit : '') + ' 之间');
    }
    return value;
  }

  function parse(input, specs) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    var parts = text.split(/[,，]/);
    if (parts.length !== specs.length) {
      fail('需要 ' + specs.length + ' 个参数（' + specs.map(function (s) { return s.label; }).join('、') +
        '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (part, i) {
      var spec = specs[i];
      return numToken(part, '第 ' + (i + 1) + ' 项（' + spec.label + '）', spec);
    });
  }

  function ceilTol(x) {
    checkFinite(x);
    var f = Math.floor(x);
    var tol = 1e-10 * Math.max(1, Math.abs(x));
    return x - f <= tol ? f : f + 1;
  }

  function floorTol(x) {
    checkFinite(x);
    var f = Math.floor(x);
    var tol = 1e-10 * Math.max(1, Math.abs(x));
    return (f + 1) - x <= tol ? f + 1 : f;
  }

  /* ---------- 1. 湿泥干重与含水率 ---------- */
  add('pottery-clay-wet-dry', 'life', '湿泥干重与含水率',
    '湿泥重 g,含水率 %（水占湿泥总重）；求干泥重 g、水重 g 与干料占比 %',
    '1000,20', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '湿泥重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '含水率', min: 0, max: 99, unit: '%' }
        ]);
        var dry = checkFinite(a[0] * (1 - a[1] / 100), '干泥重');
        var water = checkFinite(a[0] - dry, '水重');
        return '干泥 ' + fmt(dry, 2) + ' g，水 ' + fmt(water, 2) + ' g，干料占比 ' +
          fmt(100 - a[1], 2) + '%（湿泥 ' + fmt(a[0], 2) + ' g，含水率 ' + fmt(a[1], 2) + '%）';
      }
    });

  /* ---------- 2. 湿泥调水至目标含水率 ---------- */
  add('pottery-clay-add-water', 'life', '湿泥调水至目标含水率',
    '湿泥重 g,当前含水率 %,目标含水率 %（须不低于当前值）；求需加水 g 与调后总重 g',
    '1000,18,22', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '湿泥重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '当前含水率', min: 0, max: 99, unit: '%' },
          { label: '目标含水率', min: 0, max: 99, unit: '%' }
        ]);
        if (a[2] < a[1]) fail('目标含水率不能低于当前含水率（降低含水率需另加干泥粉）');
        var dry = a[0] * (1 - a[1] / 100);
        var targetWater = dry * a[2] / (100 - a[2]);
        var currentWater = a[0] - dry;
        var addWater = checkFinite(targetWater - currentWater, '加水量');
        var total = checkFinite(a[0] + addWater, '调后总重');
        return '干泥 ' + fmt(dry, 2) + ' g，需加水 ' + fmt(addWater, 2) + ' g，调后湿泥 ' +
          fmt(total, 2) + ' g（目标含水率 ' + fmt(a[2], 2) + '%）';
      }
    });

  /* ---------- 3. 干泥粉配湿泥 ---------- */
  add('pottery-clay-dry-mix', 'life', '干泥粉配湿泥',
    '干泥粉 kg,目标含水率 %（水占湿泥总重）；求需水 kg、湿泥总重 kg 与每 kg 干粉配水 kg',
    '10,20', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '干泥粉', min: 0.01, max: 100000, unit: 'kg' },
          { label: '目标含水率', min: 0, max: 90, unit: '%' }
        ]);
        var water = checkFinite(a[0] * a[1] / (100 - a[1]), '需水量');
        var total = checkFinite(a[0] + water, '湿泥总重');
        return '需水 ' + fmt(water, 3) + ' kg（约 ' + fmt(water, 3) + ' L），湿泥总重 ' + fmt(total, 3) +
          ' kg，每 kg 干泥粉配水 ' + fmt(water / a[0], 3) + ' kg';
      }
    });

  /* ---------- 4. 泥料三组分称量 ---------- */
  add('pottery-clay-body-blend', 'life', '泥料三组分称量',
    '总干泥粉 kg,组分A %,组分B %,组分C %,目标含水率 %（三组分之和须为 100%）；求各组分 kg、需水 kg 与湿泥总重 kg',
    '10,40,32,28,20', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '总干泥粉', min: 0.01, max: 100000, unit: 'kg' },
          { label: '组分A', min: 0, max: 100, unit: '%' },
          { label: '组分B', min: 0, max: 100, unit: '%' },
          { label: '组分C', min: 0, max: 100, unit: '%' },
          { label: '目标含水率', min: 0, max: 90, unit: '%' }
        ]);
        var sum = a[1] + a[2] + a[3];
        if (Math.abs(sum - 100) > 0.01) fail('三种组分百分比之和须为 100%，当前为 ' + fmt(sum, 2) + '%');
        var water = a[0] * a[4] / (100 - a[4]);
        var wet = a[0] + water;
        return '组分A ' + fmt(a[0] * a[1] / 100, 3) + ' kg，组分B ' + fmt(a[0] * a[2] / 100, 3) +
          ' kg，组分C ' + fmt(a[0] * a[3] / 100, 3) + ' kg；需水 ' + fmt(water, 3) +
          ' kg，湿泥总重 ' + fmt(wet, 3) + ' kg（目标含水率 ' + fmt(a[4], 2) + '%）';
      }
    });

  /* ---------- 5. 长方泥坯泥料重量 ---------- */
  add('pottery-clay-weight-rect', 'life', '长方泥坯泥料重量',
    '长 cm,宽 cm,高 cm,数量 件,泥料密度 g/cm³,损耗率 %；求单件体积 cm³ 与含损耗湿泥重量 kg',
    '20,10,5,4,1.8,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '长', min: 0.1, max: 500, unit: 'cm' },
          { label: '宽', min: 0.1, max: 500, unit: 'cm' },
          { label: '高', min: 0.1, max: 500, unit: 'cm' },
          { label: '数量', min: 1, max: 1000000, unit: '件', int: true },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var one = a[0] * a[1] * a[2];
        var totalCm3 = checkFinite(one * a[3], '泥坯总体积');
        var weight = checkFinite(totalCm3 * a[4] * (1 + a[5] / 100) / 1000, '湿泥重量');
        return '单件 ' + fmt(one, 2) + ' cm³，' + a[3] + ' 件实体积 ' + fmt(totalCm3 / 1000, 3) +
          ' L，含 ' + fmt(a[5], 2) + '% 损耗需湿泥 ' + fmt(weight, 3) + ' kg（密度 ' + fmt(a[4], 3) + ' g/cm³）';
      }
    });

  /* ---------- 6. 泥团等效球径 ---------- */
  add('pottery-clay-ball-size', 'life', '泥团等效球径',
    '泥团重 g,泥料密度 g/cm³；按实心球求泥团体积 cm³、等效球径 cm 与半径 cm',
    '500,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '泥团重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var vol = a[0] / a[1];
        var r = Math.cbrt(3 * vol / (4 * Math.PI));
        return '泥团体积 ' + fmt(vol, 2) + ' cm³，等效球径 ' + fmt(2 * r, 2) + ' cm，半径 ' + fmt(r, 2) +
          ' cm（实心球近似，密度 ' + fmt(a[1], 3) + ' g/cm³）';
      }
    });

  /* ---------- 7. 泥团可搓泥条长度 ---------- */
  add('pottery-clay-coil-length', 'life', '泥团可搓泥条长度',
    '泥团重 g,泥条直径 mm,泥料密度 g/cm³；按实心圆柱求可搓泥条长度 cm 与米数 m',
    '500,12,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '泥团重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '泥条直径', min: 0.5, max: 200, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var vol = a[0] / a[2];
        var r = a[1] / 20;
        var length = vol / (Math.PI * r * r);
        return '泥团体积 ' + fmt(vol, 2) + ' cm³，直径 ' + fmt(a[1], 2) + ' mm，可搓泥条 ' +
          fmt(length, 2) + ' cm（约 ' + fmt(length / 100, 2) + ' m）';
      }
    });

  /* ---------- 8. 泥条盘筑圈数 ---------- */
  add('pottery-clay-coil-layers', 'life', '泥条盘筑圈数',
    '目标高 cm,泥条直径 mm,每圈压扁率 %,平均圈径 cm；求每圈压实高 mm、圈数、实际高 cm 与泥条总长 cm',
    '20,15,25,16', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '目标高', min: 0.5, max: 200, unit: 'cm' },
          { label: '泥条直径', min: 1, max: 100, unit: 'mm' },
          { label: '每圈压扁率', min: 0, max: 80, unit: '%' },
          { label: '平均圈径', min: 1, max: 200, unit: 'cm' }
        ]);
        var compactMm = a[1] * (1 - a[2] / 100);
        var layers = ceilTol(a[0] * 10 / compactMm);
        var actualCm = layers * compactMm / 10;
        var totalLength = layers * Math.PI * a[3];
        return '每圈压实高 ' + fmt(compactMm, 2) + ' mm，需 ' + layers + ' 圈，实际高 ' + fmt(actualCm, 2) +
          ' cm，泥条总长 ' + fmt(totalLength, 2) + ' cm（约 ' + fmt(totalLength / 100, 2) + ' m）';
      }
    });

  /* ---------- 9. 泥片可擀面积与张数 ---------- */
  add('pottery-slab-area', 'life', '泥片可擀面积与张数',
    '泥料重 kg,泥片厚 mm,泥料密度 g/cm³,单片长 cm,单片宽 cm；求可擀总面积 cm²、完整片数、余泥 g 与面积利用率 %',
    '2,5,1.8,25,20', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '泥料重', min: 0.01, max: 500, unit: 'kg' },
          { label: '泥片厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' },
          { label: '单片长', min: 0.5, max: 500, unit: 'cm' },
          { label: '单片宽', min: 0.5, max: 500, unit: 'cm' }
        ]);
        var vol = a[0] * 1000 / a[2];
        var thick = a[1] / 10;
        var area = vol / thick;
        var pieceArea = a[3] * a[4];
        var count = floorTol(area / pieceArea);
        if (count < 1) fail('泥料不足一片，请减小单片尺寸或增加泥料');
        var used = count * pieceArea;
        var restArea = Math.max(0, area - used);
        var restWeight = restArea * thick * a[2];
        var util = used / area * 100;
        return '可擀泥片 ' + fmt(area, 2) + ' cm²，单片 ' + fmt(a[3], 2) + '×' + fmt(a[4], 2) +
          ' cm，可裁 ' + count + ' 片，余泥 ' + fmt(restWeight, 2) + ' g（面积利用率 ' + fmt(util, 2) + '%）';
      }
    });

  /* ---------- 10. 泥片围圆筒直径 ---------- */
  add('pottery-slab-cylinder', 'life', '泥片围圆筒直径',
    '泥片长 cm（周长方向）,搭接宽 cm,泥片高 cm,泥片厚 mm,泥料密度 g/cm³；求搭接后周长 cm、圆筒直径 cm 与泥片重 g',
    '40,2,15,5,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '泥片长', min: 1, max: 1000, unit: 'cm' },
          { label: '搭接宽', min: 0, max: 500, unit: 'cm' },
          { label: '泥片高', min: 0.5, max: 500, unit: 'cm' },
          { label: '泥片厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        if (a[1] >= a[0]) fail('搭接宽须小于泥片长，搭接后周长才能大于 0');
        var circumference = a[0] - a[1];
        var diameter = circumference / Math.PI;
        var weight = a[0] * a[2] * (a[3] / 10) * a[4];
        return '搭接后周长 ' + fmt(circumference, 2) + ' cm，圆筒直径 ' + fmt(diameter, 2) +
          ' cm，泥片重 ' + fmt(weight, 2) + ' g（高 ' + fmt(a[2], 2) + ' cm，厚 ' + fmt(a[3], 2) + ' mm）';
      }
    });

  /* ---------- 11. 浅盘泥片展开直径 ---------- */
  add('pottery-plate-blank', 'life', '浅盘泥片展开直径',
    '盘底直径 cm,盘口直径 cm,盘深 cm,泥片厚 mm,泥料密度 g/cm³；按等面积法求泥片面积 cm²、等效圆片直径 cm 与泥片重 g',
    '16,24,3,4,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '盘底直径', min: 1, max: 200, unit: 'cm' },
          { label: '盘口直径', min: 1, max: 200, unit: 'cm' },
          { label: '盘深', min: 0.1, max: 100, unit: 'cm' },
          { label: '泥片厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        if (a[1] < a[0]) fail('盘口直径不能小于盘底直径');
        var r = a[0] / 2, R = a[1] / 2;
        var slant = Math.hypot(a[2], R - r);
        var area = Math.PI * r * r + Math.PI * (R + r) * slant;
        var blankDia = 2 * Math.sqrt(area / Math.PI);
        var weight = area * (a[3] / 10) * a[4];
        return '泥片面积 ' + fmt(area, 2) + ' cm²，等效圆片直径 ' + fmt(blankDia, 2) + ' cm，泥片重 ' +
          fmt(weight, 2) + ' g（盘底 ' + fmt(a[0], 2) + ' cm、盘口 ' + fmt(a[1], 2) + ' cm、盘深 ' + fmt(a[2], 2) + ' cm）';
      }
    });

  /* ---------- 12. 锥台泥片展开扇形 ---------- */
  add('pottery-cone-slab', 'life', '锥台泥片展开扇形',
    '上口直径 cm（须大于下口）,下口直径 cm,斜高 cm；求展开扇形内半径 cm、外半径 cm、圆心角 ° 与面积 cm²',
    '20,10,12', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '上口直径', min: 0.5, max: 300, unit: 'cm' },
          { label: '下口直径', min: 0.5, max: 300, unit: 'cm' },
          { label: '斜高', min: 0.5, max: 300, unit: 'cm' }
        ]);
        if (a[0] <= a[1]) fail('上口直径须大于下口直径（直筒请用“泥片围圆筒直径”）');
        var rt = a[0] / 2, rb = a[1] / 2;
        var rIn = a[2] * rb / (rt - rb);
        var rOut = rIn + a[2];
        var angleRad = 2 * Math.PI * rb / rOut;
        var angleDeg = angleRad * 180 / Math.PI;
        var area = 0.5 * angleRad * (rOut * rOut - rIn * rIn);
        return '展开扇形内半径 ' + fmt(rIn, 2) + ' cm，外半径 ' + fmt(rOut, 2) + ' cm，圆心角 ' +
          fmt(angleDeg, 2) + '°，扇形面积 ' + fmt(area, 2) + ' cm²';
      }
    });

  /* ---------- 13. 多边形围板切角与用料 ---------- */
  add('pottery-polygonal-slab', 'life', '多边形围板切角与用料',
    '边数（3–12 的整数）,边长 cm,板高 cm,泥板厚 mm,泥料密度 g/cm³；求内角 °、单侧斜切角 °、侧板总面积 cm² 与泥料重 g',
    '6,10,10,5,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '边数', min: 3, max: 12, unit: '边', int: true },
          { label: '边长', min: 0.5, max: 300, unit: 'cm' },
          { label: '板高', min: 0.5, max: 300, unit: 'cm' },
          { label: '泥板厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var interior = (a[0] - 2) * 180 / a[0];
        var cut = 180 / a[0];
        var area = a[0] * a[1] * a[2];
        var weight = area * (a[3] / 10) * a[4];
        return '正 ' + a[0] + ' 边形内角 ' + fmt(interior, 2) + '°，单侧斜切角 ' + fmt(cut, 2) +
          '°，侧板总面积 ' + fmt(area, 2) + ' cm²，泥料重 ' + fmt(weight, 2) + ' g（每块 ' +
          fmt(a[1], 2) + '×' + fmt(a[2], 2) + ' cm）';
      }
    });

  /* ---------- 14. 方盒泥板下料 ---------- */
  add('pottery-box-slabs', 'life', '方盒泥板下料',
    '盒长 cm,盒宽 cm,盒高 cm,泥板厚 mm,泥料密度 g/cm³；底板托住四壁，求各板尺寸 cm 与泥料重 g',
    '30,20,15,5,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '盒长', min: 1, max: 300, unit: 'cm' },
          { label: '盒宽', min: 1, max: 300, unit: 'cm' },
          { label: '盒高', min: 0.5, max: 300, unit: 'cm' },
          { label: '泥板厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var t = a[3] / 10;
        if (a[1] - 2 * t <= 0) fail('泥板厚过大，盒宽不足以容纳两侧板（盒宽须大于 ' + fmt(2 * t, 2) + ' cm）');
        var baseArea = a[0] * a[1];
        var frontArea = 2 * a[0] * a[2];
        var sideArea = 2 * (a[1] - 2 * t) * a[2];
        var weight = (baseArea + frontArea + sideArea) * t * a[4];
        return '底板 ' + fmt(a[0], 2) + '×' + fmt(a[1], 2) + ' cm；前后板 ' + fmt(a[0], 2) + '×' + fmt(a[2], 2) +
          ' cm 各 1 块；左右侧板 ' + fmt(a[1] - 2 * t, 2) + '×' + fmt(a[2], 2) + ' cm 各 2 块；泥料重 ' +
          fmt(weight, 2) + ' g（板厚 ' + fmt(t, 2) + ' cm）';
      }
    });

  /* ---------- 15. 椭圆碗容量估算 ---------- */
  add('pottery-oval-bowl-capacity', 'life', '椭圆碗容量估算',
    '长轴口径 cm,短轴口径 cm（须不大于长轴）,内深 cm；按椭圆抛物面近似求盆口面积 cm²、容量 mL 与 L',
    '20,14,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '长轴口径', min: 1, max: 300, unit: 'cm' },
          { label: '短轴口径', min: 1, max: 300, unit: 'cm' },
          { label: '内深', min: 0.1, max: 150, unit: 'cm' }
        ]);
        if (a[1] > a[0]) fail('短轴口径不能大于长轴口径');
        var topArea = Math.PI * (a[0] / 2) * (a[1] / 2);
        var volMl = Math.PI * a[0] * a[1] * a[2] / 8;
        return '盆口面积 ' + fmt(topArea, 2) + ' cm²，容量约 ' + fmt(volMl, 2) + ' mL（' +
          fmt(volMl / 1000, 3) + ' L），按水密度计可盛水 ' + fmt(volMl, 2) + ' g（椭圆抛物面近似）';
      }
    });

  /* ---------- 16. 圆器挖空容量与泥量 ---------- */
  add('pottery-hollow-round', 'life', '圆器挖空容量与泥量',
    '外径 cm,外高 cm,壁厚 mm,底厚 mm,泥料密度 g/cm³；求内径 cm、内高 cm、容量 mL、泥坯体积 cm³ 与湿泥重 g',
    '12,10,8,10,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '外径', min: 0.5, max: 300, unit: 'cm' },
          { label: '外高', min: 0.5, max: 300, unit: 'cm' },
          { label: '壁厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '底厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var t = a[2] / 10, b = a[3] / 10;
        var innerD = a[0] - 2 * t, innerH = a[1] - b;
        if (innerD <= 0) fail('壁厚过大，内径须大于 0（外径 ' + fmt(a[0], 2) + ' cm）');
        if (innerH <= 0) fail('底厚过大，内高须大于 0（外高 ' + fmt(a[1], 2) + ' cm）');
        var outerV = Math.PI * Math.pow(a[0] / 2, 2) * a[1];
        var innerV = Math.PI * Math.pow(innerD / 2, 2) * innerH;
        var clayV = outerV - innerV;
        var weight = clayV * a[4];
        return '内径 ' + fmt(innerD, 2) + ' cm，内高 ' + fmt(innerH, 2) + ' cm，容量 ' + fmt(innerV, 2) +
          ' mL；泥坯体积 ' + fmt(clayV, 2) + ' cm³，湿泥重 ' + fmt(weight, 2) + ' g（外体积 ' + fmt(outerV, 2) + ' cm³）';
      }
    });

  /* ---------- 17. 圈足尺寸与接触面积 ---------- */
  add('pottery-foot-ring', 'life', '圈足尺寸与接触面积',
    '坯底外径 cm,圈足外沿内缩 cm,圈足宽 cm,数量 只；求圈足外径 cm、内径 cm、单只接触面积 cm² 与总面积 cm²',
    '10,1,0.8,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '坯底外径', min: 1, max: 300, unit: 'cm' },
          { label: '圈足外沿内缩', min: 0, max: 100, unit: 'cm' },
          { label: '圈足宽', min: 0.1, max: 100, unit: 'cm' },
          { label: '数量', min: 1, max: 1000000, unit: '只', int: true }
        ]);
        var outer = a[0] - 2 * a[1];
        if (outer <= 0) fail('圈足外沿内缩过大，圈足外径须大于 0');
        var inner = outer - 2 * a[2];
        if (inner <= 0) fail('圈足宽过大，圈足内径须大于 0（外径 ' + fmt(outer, 2) + ' cm）');
        var oneArea = Math.PI / 4 * (outer * outer - inner * inner);
        var total = oneArea * a[3];
        return '圈足外径 ' + fmt(outer, 2) + ' cm，内径 ' + fmt(inner, 2) + ' cm，单只接触面积 ' +
          fmt(oneArea, 2) + ' cm²，' + a[3] + ' 只共 ' + fmt(total, 2) + ' cm²';
      }
    });

  /* ---------- 18. 手把泥条展开长度 ---------- */
  add('pottery-handle-arch', 'life', '手把泥条展开长度',
    '跨度 cm,拱高 cm,泥条直径 mm,泥料密度 g/cm³；按抛物线拱求弧长 cm、泥条体积 cm³ 与重量 g',
    '12,4,10,1.8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '跨度', min: 1, max: 100, unit: 'cm' },
          { label: '拱高', min: 0.2, max: 100, unit: 'cm' },
          { label: '泥条直径', min: 0.5, max: 80, unit: 'mm' },
          { label: '泥料密度', min: 0.5, max: 5, unit: 'g/cm³' }
        ]);
        var L = a[0], h = a[1];
        var root = Math.hypot(L, 4 * h);
        var arc = 0.5 * root + (L * L / (8 * h)) * Math.log((4 * h + root) / L);
        var r = a[2] / 20;
        var vol = arc * Math.PI * r * r;
        var weight = vol * a[3];
        return '手把弧长 ' + fmt(arc, 2) + ' cm，泥条体积 ' + fmt(vol, 2) + ' cm³，泥条重 ' +
          fmt(weight, 2) + ' g（抛物线拱，跨度 ' + fmt(L, 2) + ' cm、拱高 ' + fmt(h, 2) + ' cm）';
      }
    });

  /* ---------- 19. 石膏浆配比与损耗 ---------- */
  add('pottery-plaster-mix', 'life', '石膏浆配比与损耗',
    '石膏粉 kg,水粉比 mL/100g,损耗率 %；求含损耗石膏粉 kg、需水 L 与石膏浆总重 kg',
    '5,70,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '石膏粉', min: 0.01, max: 500, unit: 'kg' },
          { label: '水粉比', min: 20, max: 200, unit: 'mL/100g' },
          { label: '损耗率', min: 0, max: 50, unit: '%' }
        ]);
        var powder = a[0] * (1 + a[2] / 100);
        var waterL = powder * a[1] / 100;
        var total = powder + waterL;
        return '含 ' + fmt(a[2], 2) + '% 损耗需石膏粉 ' + fmt(powder, 3) + ' kg，需水 ' + fmt(waterL, 3) +
          ' L（' + fmt(waterL, 3) + ' kg），石膏浆总重 ' + fmt(total, 3) + ' kg（水粉比 ' + fmt(a[1], 2) + ' mL/100g）';
      }
    });

  /* ---------- 20. 圆器石膏模浆料用量 ---------- */
  add('pottery-round-mold-weight', 'life', '圆器石膏模浆料用量',
    '母模直径 cm,母模高 cm,模壁厚 cm,底厚 cm,石膏浆密度 g/cm³,损耗率 %；按圆柱外模求外径 cm、外高 cm、型腔容积 mL、石膏浆体积 L 与重量 kg',
    '12,10,2,2,1.6,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '母模直径', min: 0.5, max: 300, unit: 'cm' },
          { label: '母模高', min: 0.5, max: 300, unit: 'cm' },
          { label: '模壁厚', min: 0.1, max: 100, unit: 'cm' },
          { label: '底厚', min: 0.1, max: 100, unit: 'cm' },
          { label: '石膏浆密度', min: 0.8, max: 3, unit: 'g/cm³' },
          { label: '损耗率', min: 0, max: 50, unit: '%' }
        ]);
        var outerD = a[0] + 2 * a[2];
        var outerH = a[1] + a[3];
        var outerV = Math.PI / 4 * outerD * outerD * outerH;
        var cavityV = Math.PI / 4 * a[0] * a[0] * a[1];
        var slurryCm3 = (outerV - cavityV) * (1 + a[5] / 100);
        var slurryL = slurryCm3 / 1000;
        var weight = slurryCm3 / 1000 * a[4];
        return '石膏模外径 ' + fmt(outerD, 2) + ' cm、外高 ' + fmt(outerH, 2) + ' cm，型腔容积 ' +
          fmt(cavityV, 2) + ' mL，含损耗石膏浆 ' + fmt(slurryL, 3) + ' L，需石膏浆 ' + fmt(weight, 3) +
          ' kg（密度 ' + fmt(a[4], 3) + ' g/cm³，圆柱外模近似）';
      }
    });

  /* ---------- 21. 脱模斜度偏移 ---------- */
  add('pottery-mold-draft', 'life', '脱模斜度偏移',
    '母模高度 cm,脱模斜度 °（0.1–20）；求单边水平偏移 mm 与上下口直径差 mm',
    '10,3', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '母模高度', min: 0.1, max: 200, unit: 'cm' },
          { label: '脱模斜度', min: 0.1, max: 20, unit: '°' }
        ]);
        var offset = a[0] * 10 * Math.tan(a[1] * Math.PI / 180);
        return '单边水平偏移 ' + fmt(offset, 2) + ' mm，上下口直径差 ' + fmt(2 * offset, 2) +
          ' mm（高度 ' + fmt(a[0], 2) + ' cm，脱模斜度 ' + fmt(a[1], 2) + '°）';
      }
    });

  /* ---------- 22. 多块石膏模分块尺寸 ---------- */
  add('pottery-mold-sections', 'life', '多块石膏模分块尺寸',
    '母模直径 cm,模壁厚 cm,分块数（2–6 的整数）；求每块圆心角 °、型腔内弧长 cm、模外弧长 cm 与单块外弦宽 cm',
    '12,2,4', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '母模直径', min: 0.5, max: 300, unit: 'cm' },
          { label: '模壁厚', min: 0.1, max: 100, unit: 'cm' },
          { label: '分块数', min: 2, max: 6, unit: '块', int: true }
        ]);
        var outerD = a[0] + 2 * a[1];
        var angle = 360 / a[2];
        var innerArc = Math.PI * a[0] / a[2];
        var outerArc = Math.PI * outerD / a[2];
        var chord = outerD * Math.sin(Math.PI / a[2]);
        return '分 ' + a[2] + ' 块，每块圆心角 ' + fmt(angle, 2) + '°，型腔内弧长 ' + fmt(innerArc, 2) +
          ' cm，模外弧长 ' + fmt(outerArc, 2) + ' cm，单块外弦宽 ' + fmt(chord, 2) + ' cm（外径 ' + fmt(outerD, 2) + ' cm）';
      }
    });

  /* ---------- 23. 注浆成型泥浆用量 ---------- */
  add('pottery-slip-volume', 'life', '注浆成型泥浆用量',
    '型腔容积 mL,坯体外表面积 cm²,坯体壁厚 mm,件数 件,损耗率 %；按壁厚×外表面积估算单件坯体体积 mL 与总泥浆量 L',
    '500,300,3,20,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '型腔容积', min: 0.1, max: 10000000, unit: 'mL' },
          { label: '坯体外表面积', min: 0.1, max: 10000000, unit: 'cm²' },
          { label: '坯体壁厚', min: 0.1, max: 200, unit: 'mm' },
          { label: '件数', min: 1, max: 1000000, unit: '件', int: true },
          { label: '损耗率', min: 0, max: 50, unit: '%' }
        ]);
        var piece = a[1] * (a[2] / 10);
        if (piece >= a[0]) fail('坯体体积 ' + fmt(piece, 2) + ' mL 不小于型腔容积 ' + fmt(a[0], 2) + ' mL，请检查壁厚或面积');
        var netL = piece * a[3] / 1000;
        var totalL = netL * (1 + a[4] / 100);
        return '单件坯体 ' + fmt(piece, 2) + ' mL，' + a[3] + ' 件净需 ' + fmt(netL, 3) + ' L，含 ' +
          fmt(a[4], 2) + '% 损耗需泥浆 ' + fmt(totalL, 3) + ' L（型腔 ' + fmt(a[0], 2) + ' mL）';
      }
    });

  /* ---------- 24. 泥浆体积与干料换算 ---------- */
  add('pottery-slip-weight', 'life', '泥浆体积与干料换算',
    '泥浆体积 L,泥浆比重 g/cm³,泥料颗粒密度 g/cm³；求泥浆总重 kg、干泥粉 kg、水 kg 与含水率 %',
    '10,1.45,2.6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '泥浆体积', min: 0.1, max: 100000, unit: 'L' },
          { label: '泥浆比重', min: 0.5, max: 10, unit: 'g/cm³' },
          { label: '泥料颗粒密度', min: 1.2, max: 10, unit: 'g/cm³' }
        ]);
        if (a[1] <= 1) fail('泥浆比重须大于 1 g/cm³');
        if (a[1] >= a[2]) fail('泥浆比重须小于泥料颗粒密度（当前 ' + fmt(a[1], 3) + ' ≥ ' + fmt(a[2], 3) + ' g/cm³）');
        var volumeCm3 = a[0] * 1000;
        var totalKg = volumeCm3 * a[1] / 1000;
        var solidVol = volumeCm3 * (a[1] - 1) / (a[2] - 1);
        var dryKg = solidVol * a[2] / 1000;
        var waterKg = totalKg - dryKg;
        var moisture = waterKg / totalKg * 100;
        return '泥浆总重 ' + fmt(totalKg, 3) + ' kg，干泥粉 ' + fmt(dryKg, 3) + ' kg，水 ' + fmt(waterKg, 3) +
          ' kg（约 ' + fmt(waterKg, 3) + ' L），含水率 ' + fmt(moisture, 2) + '%';
      }
    });

  /* ---------- 25. 泥浆比重调整 ---------- */
  add('pottery-slip-adjust', 'life', '泥浆比重调整',
    '现有泥浆体积 L,当前比重 g/cm³,目标比重 g/cm³,泥料颗粒密度 g/cm³；降比重求加水 L，升比重求加干泥粉 kg',
    '10,1.5,1.4,2.6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '现有泥浆体积', min: 0.1, max: 100000, unit: 'L' },
          { label: '当前比重', min: 0.5, max: 10, unit: 'g/cm³' },
          { label: '目标比重', min: 0.5, max: 10, unit: 'g/cm³' },
          { label: '泥料颗粒密度', min: 1.2, max: 10, unit: 'g/cm³' }
        ]);
        if (a[1] <= 1) fail('当前比重须大于 1 g/cm³');
        if (a[2] <= 1) fail('目标比重须大于 1 g/cm³');
        if (a[1] >= a[3]) fail('当前比重须小于泥料颗粒密度 ' + fmt(a[3], 3) + ' g/cm³');
        if (a[2] >= a[3]) fail('目标比重须小于泥料颗粒密度 ' + fmt(a[3], 3) + ' g/cm³');
        var v = a[0] * 1000;
        var solidVol = v * (a[1] - 1) / (a[3] - 1);
        if (Math.abs(a[2] - a[1]) < 1e-12) {
          return '当前比重 ' + fmt(a[1], 4) + ' g/cm³ 已等于目标比重，无需调整（泥浆 ' + fmt(a[0], 3) + ' L）';
        }
        if (a[2] < a[1]) {
          var v2 = solidVol * (a[3] - 1) / (a[2] - 1);
          var addWaterL = (v2 - v) / 1000;
          return '需加水 ' + fmt(addWaterL, 3) + ' L（' + fmt(addWaterL * 1000, 1) + ' mL），调整后泥浆体积 ' +
            fmt(v2 / 1000, 3) + ' L，比重由 ' + fmt(a[1], 4) + ' 降至 ' + fmt(a[2], 4) + ' g/cm³';
        }
        var waterVol = v - solidVol;
        var newSolidG = waterVol * a[3] * (a[2] - 1) / (a[3] - a[2]);
        var oldSolidG = solidVol * a[3];
        var addDryKg = (newSolidG - oldSolidG) / 1000;
        var newVolL = (waterVol + newSolidG / a[3]) / 1000;
        return '需加干泥粉 ' + fmt(addDryKg, 3) + ' kg（' + fmt(addDryKg * 1000, 1) + ' g），调整后泥浆体积 ' +
          fmt(newVolL, 3) + ' L，比重由 ' + fmt(a[1], 4) + ' 升至 ' + fmt(a[2], 4) + ' g/cm³';
      }
    });

  /* ---------- 26. 泥浆波美度换算比重 ---------- */
  add('pottery-slip-baume', 'life', '泥浆波美度换算比重',
    '波美度 °Bé（重表，1–90）；按比重 = 145 ÷ (145 − 波美度) 求比重 g/cm³ 与每 L 泥浆重量 kg',
    '45.5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '波美度', min: 1, max: 90, unit: '°Bé' }
        ]);
        var sg = 145 / (145 - a[0]);
        return '比重约 ' + fmt(sg, 4) + ' g/cm³，每 L 泥浆重 ' + fmt(sg, 4) + ' kg（波美度 ' +
          fmt(a[0], 2) + ' °Bé，重表系数 145）';
      }
    });

  /* ---------- 27. 注浆回浆量估算 ---------- */
  add('pottery-slip-return', 'life', '注浆回浆量估算',
    '型腔容积 mL,单件坯体体积 mL（须小于型腔）,件数 件,损耗率 %；求每件回浆 mL、回浆率 % 与总回浆 L',
    '500,120,20,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '型腔容积', min: 0.1, max: 10000000, unit: 'mL' },
          { label: '单件坯体体积', min: 0.1, max: 10000000, unit: 'mL' },
          { label: '件数', min: 1, max: 1000000, unit: '件', int: true },
          { label: '损耗率', min: 0, max: 50, unit: '%' }
        ]);
        if (a[1] >= a[0]) fail('单件坯体体积须小于型腔容积（当前 ' + fmt(a[1], 2) + ' ≥ ' + fmt(a[0], 2) + ' mL）');
        var per = a[0] - a[1];
        var rate = per / a[0] * 100;
        var totalL = per * a[2] * (1 + a[3] / 100) / 1000;
        return '每件回浆 ' + fmt(per, 2) + ' mL，回浆率 ' + fmt(rate, 2) + '%，' + a[2] + ' 件含 ' +
          fmt(a[3], 2) + '% 损耗共回浆 ' + fmt(totalL, 3) + ' L';
      }
    });

  /* ---------- 28. 两阶段收缩放尺 ---------- */
  add('pottery-shrink-comp', 'life', '两阶段收缩放尺',
    '烧成目标长 mm,干燥收缩率 %,烧成收缩率 %；求干坯目标长 mm、湿坯成形长 mm、总放尺量 mm 与总收缩率 %',
    '100,8,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '烧成目标长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '干燥收缩率', min: 0, max: 70, unit: '%' },
          { label: '烧成收缩率', min: 0, max: 70, unit: '%' }
        ]);
        var dry = a[0] / (1 - a[2] / 100);
        var wet = dry / (1 - a[1] / 100);
        if (!isFinite(wet)) fail('收缩率过大，放尺尺寸超出可计算范围');
        var allowance = wet - a[0];
        var totalShrink = allowance / wet * 100;
        return '干坯目标长 ' + fmt(dry, 2) + ' mm，湿坯成形长 ' + fmt(wet, 2) + ' mm，总放尺量 ' +
          fmt(allowance, 2) + ' mm，总收缩率 ' + fmt(totalShrink, 2) + '%';
      }
    });

  /* ---------- 29. 干燥与烧成阶段收缩 ---------- */
  add('pottery-shrink-stages', 'life', '干燥与烧成阶段收缩',
    '湿坯长 mm,干坯长 mm,烧成长 mm（长度依次不增）；求干燥收缩率 %、烧成收缩率 %、总收缩率 % 与烧后/湿坯比 %',
    '120,110,100', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '湿坯长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '干坯长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '烧成长', min: 0.1, max: 1000000, unit: 'mm' }
        ]);
        if (a[1] > a[0]) fail('干坯长度不能大于湿坯长度（' + fmt(a[1], 2) + ' > ' + fmt(a[0], 2) + ' mm）');
        if (a[2] > a[1]) fail('烧成长度不能大于干坯长度（' + fmt(a[2], 2) + ' > ' + fmt(a[1], 2) + ' mm）');
        var dryShrink = (a[0] - a[1]) / a[0] * 100;
        var fireShrink = (a[1] - a[2]) / a[1] * 100;
        var total = (a[0] - a[2]) / a[0] * 100;
        return '干燥收缩率 ' + fmt(dryShrink, 2) + '%，烧成收缩率 ' + fmt(fireShrink, 2) + '%，总收缩率 ' +
          fmt(total, 2) + '%，烧后为湿坯的 ' + fmt(a[2] / a[0] * 100, 2) + '%';
      }
    });

  /* ---------- 30. 实测收缩率与目标放尺 ---------- */
  add('pottery-shrink-measure', 'life', '实测收缩率与目标放尺',
    '试条烧前长 mm,试条烧后长 mm,目标烧成长 mm；求实测总收缩率 %、烧后/烧前比、目标湿坯长 mm 与放尺量 mm',
    '120,100,100', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '试条烧前长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '试条烧后长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '目标烧成长', min: 0.1, max: 1000000, unit: 'mm' }
        ]);
        if (a[1] >= a[0]) fail('试条烧后长须小于烧前长，才能计算正收缩率（当前 ' + fmt(a[1], 2) + ' ≥ ' + fmt(a[0], 2) + ' mm）');
        var shrink = (a[0] - a[1]) / a[0] * 100;
        var factor = a[1] / a[0];
        var wetTarget = a[2] / factor;
        return '实测总收缩率 ' + fmt(shrink, 2) + '%，烧后/烧前 ' + fmt(factor, 4) + '；目标烧成 ' +
          fmt(a[2], 2) + ' mm 需成形 ' + fmt(wetTarget, 2) + ' mm（放尺 ' + fmt(wetTarget - a[2], 2) + ' mm）';
      }
    });

  /* ---------- 31. 收缩波动与放尺公差 ---------- */
  add('pottery-shrink-tolerance', 'life', '收缩波动与放尺公差',
    '目标烧成长 mm,允许公差 ±mm（须小于目标）,实测最小收缩率 %,实测最大收缩率 %；求可行湿坯长度范围 mm、窗口宽 mm 与是否可行',
    '100,2,10,12', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '目标烧成长', min: 0.1, max: 1000000, unit: 'mm' },
          { label: '允许公差', min: 0.001, max: 1000000, unit: 'mm' },
          { label: '实测最小收缩率', min: 0, max: 70, unit: '%' },
          { label: '实测最大收缩率', min: 0, max: 70, unit: '%' }
        ]);
        if (a[1] >= a[0]) fail('允许公差须小于目标烧成长（当前 ±' + fmt(a[1], 2) + ' mm）');
        if (a[3] < a[2]) fail('实测最大收缩率不能小于最小收缩率');
        var low = (a[0] - a[1]) / (1 - a[3] / 100);
        var high = (a[0] + a[1]) / (1 - a[2] / 100);
        var window = high - low;
        if (Math.abs(window) <= 8 * Number.EPSILON * Math.max(low, high)) {
          return '放尺可行：唯一湿坯长度约 ' + Number(low.toPrecision(14)) + ' mm（无额外尺寸余量）';
        }
        if (window > 0) {
          return '放尺可行：湿坯长度范围约 ' + Number(low.toPrecision(12)) + '~' + Number(high.toPrecision(12)) + ' mm（窗口宽 ' + fmt(window, 2) +
            ' mm，中值 ' + fmt((low + high) / 2, 2) + ' mm；收缩率 ' + fmt(a[2], 2) + '%~' + fmt(a[3], 2) + '%）';
        }
        return '放尺不可行：湿坯下限 ' + fmt(low, 2) + ' mm 高于上限 ' +
          fmt(high, 2) + ' mm（窗口 ' + fmt(window, 2) + ' mm），需收紧收缩率波动或放宽容差';
      }
    });

  /* ---------- 32. 体积收缩与质量损失 ---------- */
  add('pottery-shrink-volume', 'life', '体积收缩与质量损失',
    '湿坯体积 mL,烧成体积 mL,湿坯质量 g,烧成质量 g；求体积收缩率 %、等效线收缩率 %、质量损失率 % 与烧成体积密度 g/cm³',
    '500,350,900,800', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '湿坯体积', min: 0.1, max: 10000000, unit: 'mL' },
          { label: '烧成体积', min: 0.1, max: 10000000, unit: 'mL' },
          { label: '湿坯质量', min: 0.1, max: 10000000, unit: 'g' },
          { label: '烧成质量', min: 0.1, max: 10000000, unit: 'g' }
        ]);
        if (a[1] > a[0]) fail('烧成体积不能大于湿坯体积（' + fmt(a[1], 2) + ' > ' + fmt(a[0], 2) + ' mL）');
        if (a[3] > a[2]) fail('烧成质量不能大于湿坯质量（' + fmt(a[3], 2) + ' > ' + fmt(a[2], 2) + ' g）');
        var volShrink = (a[0] - a[1]) / a[0] * 100;
        var linearEq = (1 - Math.cbrt(a[1] / a[0])) * 100;
        var massLoss = (a[2] - a[3]) / a[2] * 100;
        var firedDensity = a[3] / a[1];
        return '体积收缩率 ' + fmt(volShrink, 2) + '%，等效线收缩率 ' + fmt(linearEq, 2) + '%，质量损失率 ' +
          fmt(massLoss, 2) + '%，烧成体积密度 ' + fmt(firedDensity, 3) + ' g/cm³';
      }
    });

  /* ---------- 33. 烧成吸水率与显气孔率 ---------- */
  add('pottery-fired-absorb', 'life', '烧成吸水率与显气孔率',
    '干重 g,饱和吸水后重 g,水中悬重 g；按阿基米德法求吸水率 %、显气孔率 %、体积密度 g/cm³ 与表观密度 g/cm³',
    '800,880,480', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '干重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '饱和吸水后重', min: 0.1, max: 10000000, unit: 'g' },
          { label: '水中悬重', min: 0.001, max: 10000000, unit: 'g' }
        ]);
        if (a[1] <= a[0]) fail('饱和吸水后重须大于干重（当前 ' + fmt(a[1], 2) + ' ≤ ' + fmt(a[0], 2) + ' g）');
        if (a[2] >= a[0]) fail('水中悬重须小于干重（当前 ' + fmt(a[2], 2) + ' ≥ ' + fmt(a[0], 2) + ' g）');
        var absorbed = a[1] - a[0];
        var buoyancy = a[1] - a[2];
        var absorption = absorbed / a[0] * 100;
        var porosity = absorbed / buoyancy * 100;
        var bulkDensity = a[0] / buoyancy;
        var apparentDensity = a[0] / (a[0] - a[2]);
        return '吸水率 ' + fmt(absorption, 2) + '%，显气孔率 ' + fmt(porosity, 2) + '%，体积密度 ' +
          fmt(bulkDensity, 3) + ' g/cm³，表观密度 ' + fmt(apparentDensity, 3) + ' g/cm³';
      }
    });

  /* ---------- 34. 烧成后重量预测 ---------- */
  add('pottery-fired-weight', 'life', '烧成后重量预测',
    '湿坯重 g,干燥失重率 %（占湿坯重）,烧成失重率 %（占干坯重）；求干坯重 g、烧成重 g、总失重率 % 与成品率 %',
    '1000,8,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '湿坯重', min: 0.01, max: 10000000, unit: 'g' },
          { label: '干燥失重率', min: 0, max: 90, unit: '%' },
          { label: '烧成失重率', min: 0, max: 90, unit: '%' }
        ]);
        var dry = a[0] * (1 - a[1] / 100);
        var fired = dry * (1 - a[2] / 100);
        var totalLoss = (a[0] - fired) / a[0] * 100;
        return '干坯重 ' + fmt(dry, 2) + ' g，烧成重 ' + fmt(fired, 2) + ' g，总失重率 ' + fmt(totalLoss, 2) +
          '%，成品率 ' + fmt(fired / a[0] * 100, 2) + '%';
      }
    });

  /* ---------- 35. 釉料着色剂称量 ---------- */
  add('pottery-glaze-colorant', 'life', '釉料着色剂称量',
    '釉料干粉 g,着色剂比例 %（占干粉重）；求着色剂 g、混合干料总重 g 与着色剂占混合料 %',
    '1000,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '釉料干粉', min: 0.01, max: 1000000, unit: 'g' },
          { label: '着色剂比例', min: 0, max: 50, unit: '%' }
        ]);
        var colorant = a[0] * a[1] / 100;
        var total = a[0] + colorant;
        return '着色剂 ' + fmt(colorant, 3) + ' g，混合干料 ' + fmt(total, 3) + ' g，着色剂占混合料 ' +
          fmt(colorant / total * 100, 2) + '%（釉料干粉 ' + fmt(a[0], 2) + ' g，外添 ' + fmt(a[1], 2) + '%）';
      }
    });

  /* ---------- 36. 蘸釉釉浆用量 ---------- */
  add('pottery-glaze-uptake', 'life', '蘸釉釉浆用量',
    '素坯干重 g,上釉后干重 g（须大于素坯）,釉浆密度 g/cm³,数量 件,损耗率 %；求单件釉重 g、单件釉浆 mL 与总釉浆 L',
    '300,318,1.5,10,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '素坯干重', min: 0.01, max: 1000000, unit: 'g' },
          { label: '上釉后干重', min: 0.01, max: 1000000, unit: 'g' },
          { label: '釉浆密度', min: 0.8, max: 4, unit: 'g/cm³' },
          { label: '数量', min: 1, max: 1000000, unit: '件', int: true },
          { label: '损耗率', min: 0, max: 50, unit: '%' }
        ]);
        if (a[1] <= a[0]) fail('上釉后干重须大于素坯干重（当前 ' + fmt(a[1], 2) + ' ≤ ' + fmt(a[0], 2) + ' g）');
        var glazeG = a[1] - a[0];
        var perMl = glazeG / a[2];
        var netL = perMl * a[3] / 1000;
        var totalL = netL * (1 + a[4] / 100);
        return '单件釉重 ' + fmt(glazeG, 2) + ' g，单件耗釉浆 ' + fmt(perMl, 2) + ' mL；' + a[3] +
          ' 件净需 ' + fmt(netL, 4) + ' L，含 ' + fmt(a[4], 2) + '% 损耗需 ' + fmt(totalL, 4) + ' L';
      }
    });

  /* ---------- 37. 窑板错排圆坯 ---------- */
  add('pottery-shelf-stagger', 'life', '窑板错排圆坯',
    '窑板长 cm,窑板宽 cm,圆坯直径 cm,坯间距 cm,留边 cm；按等边三角错排求行数、每行件数、总件数、纵向占用 cm 与圆面积利用率 %',
    '60,40,8,1,2', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '窑板长', min: 5, max: 1000, unit: 'cm' },
          { label: '窑板宽', min: 5, max: 1000, unit: 'cm' },
          { label: '圆坯直径', min: 0.5, max: 500, unit: 'cm' },
          { label: '坯间距', min: 0, max: 500, unit: 'cm' },
          { label: '留边', min: 0, max: 500, unit: 'cm' }
        ]);
        var L = a[0] - 2 * a[4], W = a[1] - 2 * a[4], d = a[2], gap = a[3];
        if (L < d || W < d) fail('留边后窑板可用尺寸 ' + fmt(Math.max(0, L), 2) + '×' + fmt(Math.max(0, W), 2) + ' cm 放不下一件直径 ' + fmt(d, 2) + ' cm 的圆坯');
        var step = d + gap;
        var rowStep = step * Math.sqrt(3) / 2;
        var rows = floorTol((W - d) / rowStep) + 1;
        var evenRows = Math.ceil(rows / 2), oddRows = Math.floor(rows / 2);
        var evenCount = floorTol((L - d) / step) + 1;
        var oddSpace = L - d - step / 2;
        var oddCount = oddSpace >= 0 ? floorTol(oddSpace / step) + 1 : 0;
        var total = evenRows * evenCount + oddRows * oddCount;
        if (total < 1) fail('当前尺寸下排不下任何圆坯');
        var usedH = d + (rows - 1) * rowStep;
        var util = total * Math.PI * (d / 2) * (d / 2) / (a[0] * a[1]) * 100;
        var detail = oddRows > 0 ? '对齐行每行 ' + evenCount + ' 件、错位行每行 ' + oddCount + ' 件' : '每行 ' + evenCount + ' 件';
        return '共 ' + rows + ' 行（对齐 ' + evenRows + ' 行、错位 ' + oddRows + ' 行，' + detail + '），共 ' +
          total + ' 件；纵向占用 ' + fmt(usedH, 2) + ' cm，圆面积利用率 ' + fmt(util, 2) + '%';
      }
    });

  /* ---------- 38. 窑腔体积装载率 ---------- */
  add('pottery-kiln-loading', 'life', '窑腔体积装载率',
    '窑腔长 cm,窑腔宽 cm,窑腔高 cm,窑板层数 层（整数）,每层坯体数 件（整数）,单件坯体体积 cm³；求窑腔体积 L、坯体总体积 L 与体积装载率 %',
    '40,40,50,5,8,300', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '窑腔长', min: 0.1, max: 1000, unit: 'cm' },
          { label: '窑腔宽', min: 0.1, max: 1000, unit: 'cm' },
          { label: '窑腔高', min: 0.1, max: 1000, unit: 'cm' },
          { label: '窑板层数', min: 1, max: 100, unit: '层', int: true },
          { label: '每层坯体数', min: 1, max: 100000, unit: '件', int: true },
          { label: '单件坯体体积', min: 0.01, max: 10000000, unit: 'cm³' }
        ]);
        var kilnL = a[0] * a[1] * a[2] / 1000;
        var pieces = a[3] * a[4];
        var loadL = pieces * a[5] / 1000;
        if (loadL > kilnL * (1 + 1e-12)) {
          fail('坯体总体积 ' + fmt(loadL, 3) + ' L 超过窑腔体积 ' + fmt(kilnL, 3) + ' L，请减少层数、每层件数或单件体积');
        }
        return '窑腔体积 ' + fmt(kilnL, 3) + ' L，共 ' + pieces + ' 件、坯体体积 ' + fmt(loadL, 3) +
          ' L，体积装载率 ' + fmt(loadL / kilnL * 100, 2) + '%（' + a[3] + ' 层 × 每层 ' + a[4] + ' 件）';
      }
    });

  /* ---------- 39. 窑板可叠层数 ---------- */
  add('pottery-shelf-stack', 'life', '窑板可叠层数',
    '窑腔有效高度 cm,窑板厚 mm,单层坯体占用高度 cm,层间间隔 cm；求最多层数、占用总高 cm 与余高 cm',
    '60,12,7,2', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '窑腔有效高度', min: 0.1, max: 1000, unit: 'cm' },
          { label: '窑板厚', min: 0.1, max: 100, unit: 'mm' },
          { label: '单层坯体占用高度', min: 0.1, max: 500, unit: 'cm' },
          { label: '层间间隔', min: 0, max: 100, unit: 'cm' }
        ]);
        var board = a[1] / 10;
        var unit = board + a[2] + a[3];
        var layers = floorTol((a[0] + a[3]) / unit);
        if (layers < 1) fail('有效高度不足以放置 1 层（1 层需 ' + fmt(board + a[2], 2) + ' cm，当前 ' + fmt(a[0], 2) + ' cm）');
        var used = layers * (board + a[2]) + (layers - 1) * a[3];
        return '最多叠 ' + layers + ' 层，占用高度 ' + fmt(used, 2) + ' cm，余高 ' + fmt(a[0] - used, 2) +
          ' cm（每层窑板 ' + fmt(board, 2) + ' cm + 坯高 ' + fmt(a[2], 2) + ' cm，层间隔 ' + fmt(a[3], 2) + ' cm）';
      }
    });

  /* ---------- 40. 比重瓶法测泥浆比重 ---------- */
  add('pottery-slip-density-bottle', 'life', '比重瓶法测泥浆比重',
    '空比重瓶质量 g,瓶满水总质量 g,瓶满泥浆总质量 g；求泥浆比重 g/cm³、每 L 泥浆重量 kg 与同体积水质量 g',
    '40,240,330', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '空比重瓶质量', min: 0.1, max: 100000, unit: 'g' },
          { label: '瓶满水总质量', min: 0.1, max: 100000, unit: 'g' },
          { label: '瓶满泥浆总质量', min: 0.1, max: 100000, unit: 'g' }
        ]);
        if (a[1] <= a[0]) fail('瓶满水总质量须大于空比重瓶质量');
        if (a[2] <= a[0]) fail('瓶满泥浆总质量须大于空比重瓶质量');
        if (a[2] < a[1]) fail('瓶满泥浆总质量须不小于瓶满水总质量（泥浆比重应大于等于 1）');
        var waterG = a[1] - a[0];
        var sg = (a[2] - a[0]) / waterG;
        return '泥浆比重 ' + fmt(sg, 4) + ' g/cm³，每 L 泥浆重 ' + fmt(sg, 4) + ' kg（同体积水 ' +
          fmt(waterG, 2) + ' g，泥浆净重 ' + fmt(a[2] - a[0], 2) + ' g）';
      }
    });

  /* ---------- Node 自测（node pottery.js） ---------- */

  function selfTest() {
    var ids = Object.keys(collected);
    var passed = 0, failed = 0;

    function check(ok, message) {
      if (ok) { passed++; return; }
      failed++;
      console.error('失败：' + message);
    }

    function run(id, input) {
      var item = collected[id];
      if (!item) throw new Error('未注册工具：' + id);
      return item.actions['计算'](input);
    }

    function expect(id, input, pattern) {
      try {
        var out = run(id, input);
        check(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out) && (!pattern || pattern.test(out)),
          id + '("' + input + '") 输出不符：' + out);
      } catch (e) {
        check(false, id + '("' + input + '") 意外抛错：' + (e && e.message));
      }
    }

    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        check(false, id + '("' + input + '") 应当抛错但没有');
      } catch (e) {
        check(e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message)),
          id + '("' + input + '") 错误信息不符：' + (e && e.message));
      }
    }

    check(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length + ' 个');
    check(new Set(ids.map(function (id) { return collected[id].name; })).size === ids.length, '工具名称不能重复');
    ids.forEach(function (id) {
      var item = collected[id];
      check(item.cat === 'life' && /^pottery-/.test(id), id + ' 分类或前缀错误');
      check(typeof item.name === 'string' && item.name.length > 0 && typeof item.desc === 'string' && item.desc.length > 0, id + ' 缺少名称或说明');
      check(Object.keys(item.actions).length === 1 && typeof item.actions['计算'] === 'function', id + ' 必须只有“计算”动作');
      expect(id, item.sample, /[^\s]/);
    });

    /* 示例结果 */
    expect('pottery-clay-wet-dry', '1000,20', /^干泥 800 g，水 200 g，干料占比 80%/);
    expect('pottery-clay-add-water', '1000,18,22', /需加水 51\.28 g，调后湿泥 1051\.28 g/);
    expect('pottery-clay-dry-mix', '10,20', /需水 2\.5 kg.*湿泥总重 12\.5 kg/);
    expect('pottery-clay-body-blend', '10,40,32,28,20', /组分A 4 kg，组分B 3\.2 kg，组分C 2\.8 kg；需水 2\.5 kg，湿泥总重 12\.5 kg/);
    expect('pottery-clay-weight-rect', '20,10,5,4,1.8,10', /单件 1000 cm³，4 件实体积 4 L，含 10% 损耗需湿泥 7\.92 kg/);
    expect('pottery-clay-ball-size', '500,1.8', /^泥团体积 277\.78 cm³，等效球径 8\.1 cm/);
    expect('pottery-clay-coil-length', '500,12,1.8', /可搓泥条 245\.61 cm/);
    expect('pottery-clay-coil-layers', '20,15,25,16', /^每圈压实高 11\.25 mm，需 18 圈，实际高 20\.25 cm，泥条总长 904\.78 cm/);
    expect('pottery-slab-area', '2,5,1.8,25,20', /^可擀泥片 2222\.22 cm².*可裁 4 片，余泥 200 g（面积利用率 90%）/);
    expect('pottery-slab-cylinder', '40,2,15,5,1.8', /^搭接后周长 38 cm，圆筒直径 12\.1 cm，泥片重 540 g/);
    expect('pottery-plate-blank', '16,24,3,4,1.8', /^泥片面积 515\.22 cm²，等效圆片直径 25\.61 cm，泥片重 370\.96 g/);
    expect('pottery-cone-slab', '20,10,12', /^展开扇形内半径 12 cm，外半径 24 cm，圆心角 75°，扇形面积 282\.74 cm²/);
    expect('pottery-polygonal-slab', '6,10,10,5,1.8', /^正 6 边形内角 120°，单侧斜切角 30°，侧板总面积 600 cm²，泥料重 540 g/);
    expect('pottery-box-slabs', '30,20,15,5,1.8', /^底板 30×20 cm；前后板 30×15 cm 各 1 块；左右侧板 19×15 cm 各 2 块；泥料重 1863 g/);
    expect('pottery-oval-bowl-capacity', '20,14,6', /^盆口面积 219\.91 cm²，容量约 659\.73 mL/);
    expect('pottery-hollow-round', '12,10,8,10,1.8', /^内径 10\.4 cm，内高 9 cm，容量 764\.54 mL；泥坯体积 366\.44 cm³，湿泥重 659\.58 g/);
    expect('pottery-foot-ring', '10,1,0.8,6', /^圈足外径 8 cm，内径 6\.4 cm，单只接触面积 18\.1 cm²，6 只共 108\.57 cm²/);
    expect('pottery-handle-arch', '12,4,10,1.8', /^手把弧长 14\.94 cm，泥条体积 11\.74 cm³，泥条重 21\.13 g/);
    expect('pottery-plaster-mix', '5,70,10', /^含 10% 损耗需石膏粉 5\.5 kg，需水 3\.85 L.*石膏浆总重 9\.35 kg/);
    expect('pottery-round-mold-weight', '12,10,2,2,1.6,8', /^石膏模外径 16 cm、外高 12 cm，型腔容积 1130\.97 mL，含损耗石膏浆 1\.384 L，需石膏浆 2\.215 kg/);
    expect('pottery-mold-draft', '10,3', /^单边水平偏移 5\.24 mm，上下口直径差 10\.48 mm/);
    expect('pottery-mold-sections', '12,2,4', /^分 4 块，每块圆心角 90°，型腔内弧长 9\.42 cm，模外弧长 12\.57 cm，单块外弦宽 11\.31 cm/);
    expect('pottery-slip-volume', '500,300,3,20,8', /^单件坯体 90 mL，20 件净需 1\.8 L，含 8% 损耗需泥浆 1\.944 L/);
    expect('pottery-slip-weight', '10,1.45,2.6', /^泥浆总重 14\.5 kg，干泥粉 7\.313 kg，水 7\.188 kg.*含水率 49\.57%/);
    expect('pottery-slip-adjust', '10,1.5,1.4,2.6', /^需加水 2\.5 L（2500 mL），调整后泥浆体积 12\.5 L/);
    expect('pottery-slip-adjust', '10,1.5,1.55,2.6', /^需加干泥粉 1\.238 kg（1238\.1 g），调整后泥浆体积 10\.476 L/);
    expect('pottery-slip-baume', '45.5', /^比重约 1\.4573 g\/cm³，每 L 泥浆重 1\.4573 kg/);
    expect('pottery-slip-return', '500,120,20,5', /^每件回浆 380 mL，回浆率 76%，20 件含 5% 损耗共回浆 7\.98 L/);
    expect('pottery-shrink-comp', '100,8,10', /^干坯目标长 111\.11 mm，湿坯成形长 120\.77 mm，总放尺量 20\.77 mm，总收缩率 17\.2%/);
    expect('pottery-shrink-stages', '120,110,100', /^干燥收缩率 8\.33%，烧成收缩率 9\.09%，总收缩率 16\.67%，烧后为湿坯的 83\.33%/);
    expect('pottery-shrink-measure', '120,100,100', /^实测总收缩率 16\.67%，烧后\/烧前 0\.8333；目标烧成 100 mm 需成形 120 mm（放尺 20 mm）/);
    expect('pottery-shrink-tolerance', '100,2,10,12', /^放尺可行：湿坯长度范围约 111\.363636364~113\.333333333 mm（窗口宽 1\.97 mm/);
    expect('pottery-shrink-tolerance', '100,1,10,12', /^放尺不可行：湿坯下限 112\.5 mm 高于上限 112\.22 mm/);
    expect('pottery-shrink-volume', '500,350,900,800', /^体积收缩率 30%，等效线收缩率 11\.21%，质量损失率 11\.11%，烧成体积密度 2\.286 g\/cm³/);
    expect('pottery-fired-absorb', '800,880,480', /^吸水率 10%，显气孔率 20%，体积密度 2 g\/cm³，表观密度 2\.5 g\/cm³/);
    expect('pottery-fired-weight', '1000,8,6', /^干坯重 920 g，烧成重 864\.8 g，总失重率 13\.52%，成品率 86\.48%/);
    expect('pottery-glaze-colorant', '1000,5', /^着色剂 50 g，混合干料 1050 g，着色剂占混合料 4\.76%/);
    expect('pottery-glaze-uptake', '300,318,1.5,10,8', /^单件釉重 18 g，单件耗釉浆 12 mL；10 件净需 0\.12 L，含 8% 损耗需 0\.1296 L/);
    expect('pottery-shelf-stagger', '60,40,8,1,2', /^共 4 行（对齐 2 行、错位 2 行，对齐行每行 6 件、错位行每行 5 件），共 22 件；纵向占用 31\.38 cm，圆面积利用率 46\.08%/);
    expect('pottery-kiln-loading', '40,40,50,5,8,300', /^窑腔体积 80 L，共 40 件、坯体体积 12 L，体积装载率 15%/);
    expect('pottery-shelf-stack', '60,12,7,2', /^最多叠 6 层，占用高度 59\.2 cm，余高 0\.8 cm/);
    expect('pottery-slip-density-bottle', '40,240,330', /^泥浆比重 1\.45 g\/cm³，每 L 泥浆重 1\.45 kg/);

    /* 边界与中文报错 */
    expectThrow('pottery-clay-wet-dry', '1000,100', /含水率/);
    expectThrow('pottery-clay-wet-dry', 'abc,20', /不是有效数字/);
    expectThrow('pottery-clay-add-water', '1000,30,22', /不能低于当前含水率/);
    expectThrow('pottery-clay-dry-mix', '10,91', /目标含水率/);
    expectThrow('pottery-clay-body-blend', '10,40,30,20,20', /之和须为 100%/);
    expectThrow('pottery-clay-weight-rect', '20,10,5,4,1.8,-5', /损耗率/);
    expectThrow('pottery-clay-weight-rect', '20,10,5,0,1.8,10', /数量/);
    expectThrow('pottery-clay-ball-size', '500,0', /密度/);
    expectThrow('pottery-clay-coil-length', '500,12', /需要 3 个参数/);
    expectThrow('pottery-clay-coil-layers', '20,15,101,16', /压扁率/);
    expectThrow('pottery-slab-area', '0.01,50,5,100,100', /不足一片/);
    expectThrow('pottery-slab-cylinder', '40,40,15,5,1.8', /搭接宽/);
    expectThrow('pottery-plate-blank', '24,16,3,4,1.8', /盘口直径不能小于盘底直径/);
    expectThrow('pottery-cone-slab', '10,10,12', /上口直径须大于下口直径/);
    expectThrow('pottery-polygonal-slab', '2,10,10,5,1.8', /边数/);
    expectThrow('pottery-polygonal-slab', '6.5,10,10,5,1.8', /必须是整数/);
    expectThrow('pottery-box-slabs', '30,1.1,15,6,1.8', /盒宽不足以容纳两侧板/);
    expectThrow('pottery-oval-bowl-capacity', '10,14,6', /短轴口径不能大于长轴口径/);
    expectThrow('pottery-hollow-round', '12,10,70,10,1.8', /壁厚过大/);
    expectThrow('pottery-hollow-round', '12,8,8,90,1.8', /底厚过大/);
    expectThrow('pottery-foot-ring', '10,5,1,6', /圈足外沿内缩过大/);
    expectThrow('pottery-foot-ring', '10,4,1,6', /圈足宽过大/);
    expectThrow('pottery-foot-ring', '10,1,4.5,6', /圈足宽过大/);
    expectThrow('pottery-handle-arch', '12,0,10,1.8', /拱高/);
    expectThrow('pottery-plaster-mix', '5,70,60', /损耗率/);
    expectThrow('pottery-round-mold-weight', '12,10,2,2,1.6,60', /损耗率/);
    expectThrow('pottery-mold-draft', '10,0', /脱模斜度/);
    expectThrow('pottery-mold-draft', '10,21', /脱模斜度/);
    expectThrow('pottery-mold-sections', '12,2,7', /分块数/);
    expectThrow('pottery-slip-volume', '50,300,3,20,8', /不小于型腔容积/);
    expectThrow('pottery-slip-weight', '10,1,2.6', /泥浆比重须大于 1/);
    expectThrow('pottery-slip-weight', '10,2.6,2.6', /须小于泥料颗粒密度/);
    expectThrow('pottery-slip-adjust', '10,1.5,2.6,2.6', /目标比重须小于/);
    expectThrow('pottery-slip-baume', '91', /波美度/);
    expectThrow('pottery-slip-return', '500,500,20,5', /须小于型腔容积/);
    expectThrow('pottery-shrink-comp', '100,80,80', /收缩率/);
    expectThrow('pottery-shrink-stages', '110,120,100', /干坯长度不能大于湿坯长度/);
    expectThrow('pottery-shrink-stages', '120,100,110', /烧成长度不能大于干坯长度/);
    expectThrow('pottery-shrink-measure', '100,100,100', /烧后长须小于烧前长/);
    expectThrow('pottery-shrink-tolerance', '100,120,10,12', /允许公差须小于目标烧成长/);
    expectThrow('pottery-shrink-tolerance', '100,2,12,10', /最大收缩率不能小于最小收缩率/);
    expectThrow('pottery-shrink-volume', '350,500,900,800', /烧成体积不能大于湿坯体积/);
    expectThrow('pottery-fired-absorb', '800,800,480', /饱和吸水后重须大于干重/);
    expectThrow('pottery-fired-weight', 'abc,8,6', /不是有效数字/);
    expectThrow('pottery-glaze-colorant', '1000,51', /着色剂比例/);
    expectThrow('pottery-glaze-uptake', '318,300,1.5,10,8', /上釉后干重须大于素坯干重/);
    expectThrow('pottery-shelf-stagger', '10,10,8,1,2', /放不下一件/);
    expectThrow('pottery-kiln-loading', '40,40,50,10,30,300', /超过窑腔体积/);
    expectThrow('pottery-shelf-stack', '5,12,7,2', /不足以放置 1 层/);
    expectThrow('pottery-slip-density-bottle', '40,40,330', /瓶满水总质量须大于空比重瓶质量/);
    expectThrow('pottery-slip-density-bottle', '40,240,30', /瓶满泥浆总质量须大于空比重瓶质量/);
    expectThrow('pottery-slip-density-bottle', '40,240,200', /不小于瓶满水总质量/);
    expectThrow('pottery-clay-wet-dry', '1000,20,30', /需要 2 个参数/);
    expectThrow('pottery-clay-wet-dry', '', /输入不能为空/);

    var total = passed + failed;
    if (failed) {
      console.error('自测失败：' + failed + '/' + total);
      process.exitCode = 1;
    } else {
      console.log('pottery.js 自测通过：' + passed + '/' + total);
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { tools: collected };
  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
