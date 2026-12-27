/* beads.js - 串珠、拼豆与马赛克图案排布和用料工具（40 项，life 分类，id 全部使用 beads- 前缀）
 * 浏览器经典脚本 IIFE，无外部依赖，只做排布与用料数值计算并返回文本。
 * 通过全局 add(id, cat, name, desc, sample, actions) 注册；Node 直接运行时自动收集供自测。
 * 输入以英文或中文逗号分隔；每个工具只有“计算”动作，说明中逐项标注单位。
 * 单位约定：珠径/豆径/颗粒尺寸用 mm，手围/链长/成品尺寸用 cm，图案尺寸用“格”（1 格 = 1 颗），重量 g/kg，面积 cm²/m²。
 * 自测：node beads.js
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

  function joinNums(arr) {
    return arr.map(function (x) { return fmt(x, 2); }).join('、');
  }

  /* ================= 一、串珠（15 项） ================= */

  /* ---------- 1. 手链主珠颗数 ---------- */
  add('beads-bracelet-count', 'life', '手链主珠颗数',
    '净手围 cm,设计松量 cm,主珠直径 mm,扣头占用长度 cm；求设计手围 cm、可排珠长度 cm、主珠颗数、占用 cm 与余量 mm',
    '16,1.5,8,1.2', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '净手围', min: 5, max: 50, unit: 'cm' },
          { label: '设计松量', min: 0, max: 20, unit: 'cm' },
          { label: '主珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '扣头占用长度', min: 0, max: 10, unit: 'cm' }
        ]);
        var design = a[0] + a[1];
        var usableMm = (design - a[3]) * 10;
        if (usableMm <= 0) fail('扣头占用长度不能达到或超过设计手围 ' + fmt(design, 2) + ' cm');
        var count = floorTol(usableMm / a[2]);
        if (count < 1) fail('可用珠线长 ' + fmt(usableMm, 2) + ' mm 不足以穿 1 颗直径 ' + fmt(a[2], 2) + ' mm 的主珠');
        var usedMm = count * a[2];
        return '设计手围 ' + fmt(design, 2) + ' cm，扣头后可用 ' + fmt(usableMm / 10, 2) + ' cm；主珠 ' + count +
          ' 颗，占 ' + fmt(usedMm / 10, 2) + ' cm，余 ' + fmt(usableMm - usedMm, 2) + ' mm';
      }
    });

  /* ---------- 2. 手链主配珠循环排布 ---------- */
  add('beads-bracelet-pattern', 'life', '手链主配珠循环排布',
    '可用珠线长 mm,主珠直径 mm,配珠直径 mm,每几颗主珠配 1 颗配珠（整数）；求完整循环数、主珠颗数、配珠颗数、总颗数、用长 mm 与余长 mm',
    '160,8,4,4', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '可用珠线长', min: 5, max: 2000, unit: 'mm' },
          { label: '主珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '配珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '主珠间隔数', min: 1, max: 50, unit: '颗', int: true }
        ]);
        var cycleMm = a[3] * a[1] + a[2];
        var cycles = floorTol(a[0] / cycleMm);
        if (cycles < 1) fail('可用长度不足以排 1 个完整循环（每循环需 ' + fmt(cycleMm, 2) + ' mm）');
        var rest = a[0] - cycles * cycleMm;
        var extraMain = floorTol(rest / a[1]);
        var mainCount = cycles * a[3] + extraMain;
        var spacerCount = cycles;
        var usedMm = cycles * cycleMm + extraMain * a[1];
        var extraText = extraMain > 0 ? '另加主珠 ' + extraMain + ' 颗' : '不再加主珠';
        return '完整循环 ' + cycles + ' 组（每组 ' + a[3] + ' 主珠 + 1 配珠），' + extraText + '；共 ' +
          (mainCount + spacerCount) + ' 颗（主珠 ' + mainCount + '、配珠 ' + spacerCount + '），用长 ' +
          fmt(usedMm, 2) + ' mm，余 ' + fmt(a[0] - usedMm, 2) + ' mm';
      }
    });

  /* ---------- 3. 项链对称配珠 ---------- */
  add('beads-necklace-sym', 'life', '项链对称配珠',
    '目标链长 cm（含扣头与吊坠）,扣头与延长链占用 cm,中心吊坠占用宽度 cm,两侧配珠直径 mm；求每侧可用珠长 cm、每侧颗数、总颗数、用珠 cm 与余量 mm',
    '45,5,2,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '目标链长', min: 10, max: 200, unit: 'cm' },
          { label: '扣头与延长链占用', min: 0, max: 30, unit: 'cm' },
          { label: '中心吊坠占用宽度', min: 0, max: 20, unit: 'cm' },
          { label: '两侧配珠直径', min: 0.5, max: 50, unit: 'mm' }
        ]);
        var usableMm = (a[0] - a[1] - a[2]) * 10;
        if (usableMm <= 0) fail('扣除扣头与吊坠后没有可用珠长（目标 ' + fmt(a[0], 2) + ' cm，占用 ' + fmt(a[1] + a[2], 2) + ' cm）');
        var sideMm = usableMm / 2;
        var perSide = floorTol(sideMm / a[3]);
        if (perSide < 1) fail('每侧可用 ' + fmt(sideMm, 2) + ' mm，不足 1 颗直径 ' + fmt(a[3], 2) + ' mm 的配珠');
        var total = perSide * 2;
        var usedPerSide = perSide * a[3];
        var usedTotal = usedPerSide * 2;
        return '两侧可用珠长共 ' + fmt(usableMm / 10, 2) + ' cm，每侧 ' + fmt(sideMm / 10, 2) + ' cm；每侧 ' +
          perSide + ' 颗，共 ' + total + ' 颗，用珠 ' + fmt(usedTotal / 10, 2) + ' cm，总余 ' +
          fmt(usableMm - usedTotal, 2) + ' mm（每侧余 ' + fmt(sideMm - usedPerSide, 2) + ' mm）';
      }
    });

  /* ---------- 4. 手链改圈增减珠数 ---------- */
  add('beads-bracelet-adjust', 'life', '手链改圈增减珠数',
    '现有珠圈内长 cm,目标净手围 cm,设计松量 cm,单颗珠直径 mm；求需增减颗数、调整后珠圈 cm 与偏差 cm',
    '16,16,1.5,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '现有珠圈内长', min: 5, max: 50, unit: 'cm' },
          { label: '目标净手围', min: 5, max: 50, unit: 'cm' },
          { label: '设计松量', min: 0, max: 20, unit: 'cm' },
          { label: '单颗珠直径', min: 0.5, max: 30, unit: 'mm' }
        ]);
        var target = a[1] + a[2];
        var raw = (target - a[0]) * 10 / a[3];
        var sign = raw < 0 ? -1 : 1;
        var delta = sign * Math.round(Math.abs(raw) + 1e-9);
        if (delta === 0) {
          return '无需增减：目标手围 ' + fmt(target, 2) + ' cm 与现有珠圈 ' + fmt(a[0], 2) + ' cm 相差 ' +
            fmt((target - a[0]) * 10, 2) + ' mm，不足半颗珠（单颗 ' + fmt(a[3], 2) + ' mm）';
        }
        var newInner = a[0] + delta * a[3] / 10;
        var dev = newInner - target;
        var devText = (dev > 0 ? '+' : '') + fmt(dev, 2);
        return '需' + (delta > 0 ? '增加 ' : '减少 ') + Math.abs(delta) + ' 颗，调整后珠圈 ' + fmt(newInner, 2) +
          ' cm（目标 ' + fmt(target, 2) + ' cm，偏差 ' + devText + ' cm；单颗珠 ' + fmt(a[3], 2) + ' mm）';
      }
    });

  /* ---------- 5. 弹力线剪线长度 ---------- */
  add('beads-stretch-cord', 'life', '弹力线剪线长度',
    '净手围 cm,佩戴松量 %,打结余量 cm；求设计手围 cm 与需剪弹力线长度 cm',
    '16,8,2.5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '净手围', min: 5, max: 50, unit: 'cm' },
          { label: '佩戴松量', min: 0, max: 30, unit: '%' },
          { label: '打结余量', min: 0, max: 20, unit: 'cm' }
        ]);
        var design = a[0] * (1 + a[1] / 100);
        var cord = design + a[2];
        return '设计手围 ' + fmt(design, 2) + ' cm，需剪弹力线 ' + fmt(cord, 2) + ' cm（珠圈 ' + fmt(design, 2) +
          ' cm + 打结余量 ' + fmt(a[2], 2) + ' cm；松量 ' + fmt(a[1], 2) + '%）';
      }
    });

  /* ---------- 6. 打结串珠线长 ---------- */
  add('beads-knotted-thread', 'life', '打结串珠线长',
    '主珠颗数 颗,单珠直径 mm,每两道结占长 mm,两端预留线头合计 cm；求成品净长 cm、珠与结各占 cm 及需线 cm',
    '30,8,1,30', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '主珠颗数', min: 1, max: 100000, unit: '颗', int: true },
          { label: '单珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '每两道结占长', min: 0.01, max: 20, unit: 'mm' },
          { label: '两端预留线头合计', min: 0, max: 500, unit: 'cm' }
        ]);
        var beadCm = a[0] * a[1] / 10;
        var knotCount = a[0] - 1;
        var knotCm = knotCount * a[2] / 10;
        var netCm = beadCm + knotCm;
        return '成品净长 ' + fmt(netCm, 2) + ' cm（珠占 ' + fmt(beadCm, 2) + ' cm + ' + knotCount + ' 个结占 ' +
          fmt(knotCm, 2) + ' cm），需线 ' + fmt(netCm + a[3], 2) + ' cm（含两端共预留 ' + fmt(a[3], 2) + ' cm）';
      }
    });

  /* ---------- 7. 散珠串长汇总（列表输入） ---------- */
  add('beads-strand-length', 'life', '散珠串长汇总',
    '输入各颗珠直径列表 mm（英文逗号分隔，2–60 颗）；求颗数、净串长 cm、平均珠径 mm、最小 mm 与最大 mm（不含间隙与线头）',
    '8,8,6,8,4,8,8,8,8,8', {
      '计算': function (s) {
        var text = String(s == null ? '' : s).trim();
        if (!text) fail('输入不能为空，请用英文逗号分隔各颗珠的直径（mm）');
        var parts = text.split(/[,，\s]+/).filter(function (x) { return x.length > 0; });
        if (parts.length < 2) fail('至少输入 2 颗珠的直径（mm）');
        if (parts.length > 60) fail('最多输入 60 颗珠的直径（mm），当前 ' + parts.length + ' 颗');
        var ds = parts.map(function (part, i) {
          return numToken(part, '第 ' + (i + 1) + ' 颗珠径', { min: 0.5, max: 100, unit: 'mm' });
        });
        var sum = 0, min = Infinity, max = -Infinity;
        ds.forEach(function (d) { sum += d; if (d < min) min = d; if (d > max) max = d; });
        return '共 ' + ds.length + ' 颗，净串长 ' + fmt(sum / 10, 2) + ' cm（平均珠径 ' + fmt(sum / ds.length, 2) +
          ' mm，最小 ' + fmt(min, 2) + ' mm，最大 ' + fmt(max, 2) + ' mm；不含间隙与线头）';
      }
    });

  /* ---------- 8. 渐变配珠单侧颗数 ---------- */
  add('beads-graduated-strand', 'life', '渐变配珠单侧颗数',
    '单侧可用长度 mm,中心珠直径 mm,向两侧每颗递减 mm（可为 0）,每侧最多颗数（整数）；从中心向外按等差递减排布，求每侧颗数、末端珠径 mm、总颗数、用长 cm 与每侧余量 mm',
    '85,10,0.5,30', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '单侧可用长度', min: 2, max: 2000, unit: 'mm' },
          { label: '中心珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '每颗递减', min: 0, max: 10, unit: 'mm' },
          { label: '每侧最多颗数', min: 1, max: 100, unit: '颗', int: true }
        ]);
        var used = 0, n = 0, last = a[1];
        for (var i = 0; i < a[3]; i++) {
          var d = a[1] - i * a[2];
          if (d < 0.5 - 1e-12) break;
          if (used + d <= a[0] + 1e-9) {
            used += d;
            n++;
            last = d;
          } else {
            break;
          }
        }
        if (n < 1) fail('单侧可用 ' + fmt(a[0], 2) + ' mm 不足以放下中心珠（直径 ' + fmt(a[1], 2) + ' mm）');
        var trend = a[2] > 0 ? '珠径由 ' + fmt(a[1], 2) + ' mm 递减至 ' + fmt(last, 2) + ' mm'
          : '每颗均为 ' + fmt(a[1], 2) + ' mm';
        return '每侧 ' + n + ' 颗（' + trend + '），两侧共 ' + (2 * n) + ' 颗；用长 ' + fmt(2 * used / 10, 2) +
          ' cm，每侧余 ' + fmt(a[0] - used, 2) + ' mm（单侧可用 ' + fmt(a[0], 2) + ' mm）';
      }
    });

  /* ---------- 9. 球形单珠与批量重量 ---------- */
  add('beads-bead-weight', 'life', '球形单珠与批量重量',
    '单珠直径 mm（实心球）,材料密度 g/cm³,数量 颗；求单颗体积 cm³、单颗重 g、总重 g 与 kg',
    '8,2.7,100', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '单珠直径', min: 0.5, max: 100, unit: 'mm' },
          { label: '材料密度', min: 0.2, max: 20, unit: 'g/cm³' },
          { label: '数量', min: 1, max: 1000000, unit: '颗', int: true }
        ]);
        var r = a[0] / 20;
        var unitVol = 4 / 3 * Math.PI * r * r * r;
        var unitWeight = unitVol * a[1];
        var total = unitWeight * a[2];
        return '单颗体积 ' + fmt(unitVol, 4) + ' cm³，单颗重 ' + fmt(unitWeight, 4) + ' g，' + a[2] +
          ' 颗共 ' + fmt(total, 2) + ' g（' + fmt(total / 1000, 4) + ' kg）';
      }
    });

  /* ---------- 10. 配色比例取整 ---------- */
  add('beads-color-split', 'life', '配色比例取整',
    '总颗数 颗,主色占比 %,辅色占比 %,点缀占比 %（三者之和须为 100%）；用最大余数法取整，求各色颗数与实际占比 %',
    '101,50,30,20', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '总颗数', min: 1, max: 1000000, unit: '颗', int: true },
          { label: '主色占比', min: 0, max: 100, unit: '%' },
          { label: '辅色占比', min: 0, max: 100, unit: '%' },
          { label: '点缀占比', min: 0, max: 100, unit: '%' }
        ]);
        var total = a[0];
        var pcts = [a[1], a[2], a[3]];
        var sum = pcts[0] + pcts[1] + pcts[2];
        if (Math.abs(sum - 100) > 0.01) fail('三种颜色占比之和须为 100%，当前为 ' + fmt(sum, 2) + '%');
        var raw = pcts.map(function (p) { return total * p / 100; });
        var counts = raw.map(function (x) { return Math.floor(x + 1e-9); });
        var used = counts[0] + counts[1] + counts[2];
        var remainder = total - used;
        var order = [0, 1, 2].sort(function (i, j) {
          var fi = raw[i] - Math.floor(raw[i] + 1e-9);
          var fj = raw[j] - Math.floor(raw[j] + 1e-9);
          return Math.abs(fj - fi) > 1e-12 ? fj - fi : i - j;
        });
        for (var k = 0; k < remainder; k++) counts[order[k % 3]]++;
        var names = ['主色', '辅色', '点缀'];
        var pieces = names.map(function (name, i) {
          return name + ' ' + counts[i] + ' 颗（' + fmt(counts[i] / total * 100, 2) + '%）';
        });
        return pieces.join('、') + '，合计 ' + total + ' 颗';
      }
    });

  /* ---------- 11. 织珠经线规划 ---------- */
  add('beads-loom-warp', 'life', '织珠经线规划',
    '每行珠数 颗（整数）,单珠直径 mm,行数 行（整数）,经线两端预留 cm；求经线根数、经线间距 mm、织片宽 cm、单根经线长 cm 与经线总长 cm',
    '10,3,40,25', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '每行珠数', min: 1, max: 200, unit: '颗', int: true },
          { label: '单珠直径', min: 0.5, max: 30, unit: 'mm' },
          { label: '行数', min: 1, max: 5000, unit: '行', int: true },
          { label: '经线两端预留', min: 1, max: 500, unit: 'cm' }
        ]);
        var warpCount = a[0] + 1;
        var widthCm = a[0] * a[1] / 10;
        var perWarp = a[2] * a[1] / 10 + a[3];
        var total = warpCount * perWarp;
        return '经线 ' + warpCount + ' 根，间距 ' + fmt(a[1], 2) + ' mm，织片宽 ' + fmt(widthCm, 2) +
          ' cm；单根长 ' + fmt(perWarp, 2) + ' cm，经线总长 ' + fmt(total, 2) + ' cm（' + fmt(total / 100, 2) + ' m）';
      }
    });

  /* ---------- 12. 圆绳每圈珠数 ---------- */
  add('beads-rope-round', 'life', '圆绳每圈珠数',
    '目标绳径 mm,单珠直径 mm,目标绳长 cm；按圆周长取整求每圈珠数、实际绳径 mm、可排圈数、总珠数与绳长 cm',
    '12,3,40', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '目标绳径', min: 2, max: 300, unit: 'mm' },
          { label: '单珠直径', min: 0.5, max: 50, unit: 'mm' },
          { label: '目标绳长', min: 1, max: 1000, unit: 'cm' }
        ]);
        var perRound = floorTol(Math.PI * a[0] / a[1]);
        if (perRound < 3) fail('目标绳径相对珠径过小，每圈不足 3 颗（当前 ' + perRound + ' 颗）');
        var actualD = perRound * a[1] / Math.PI;
        var rounds = floorTol(a[2] * 10 / a[1]);
        if (rounds < 1) fail('目标绳长不足以排 1 圈');
        var total = perRound * rounds;
        return '每圈 ' + perRound + ' 颗，实际绳径 ' + fmt(actualD, 2) + ' mm；可排 ' + rounds + ' 圈，总珠数 ' +
          total + ' 颗，绳长 ' + fmt(rounds * a[1] / 10, 2) + ' cm（目标 ' + fmt(a[2], 2) + ' cm）';
      }
    });

  /* ---------- 13. 流苏串珠用量 ---------- */
  add('beads-tassel', 'life', '流苏串珠用量',
    '流苏条数 条,每条珠数 颗,单珠直径 mm,每条线头预留 cm；求总珠数、单条珠串长 cm 与总线长 cm',
    '8,12,4,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '流苏条数', min: 1, max: 200, unit: '条', int: true },
          { label: '每条珠数', min: 1, max: 200, unit: '颗', int: true },
          { label: '单珠直径', min: 0.5, max: 30, unit: 'mm' },
          { label: '每条线头预留', min: 0, max: 100, unit: 'cm' }
        ]);
        var totalBeads = a[0] * a[1];
        var singleCm = a[1] * a[2] / 10;
        var totalLine = a[0] * (singleCm + a[3]);
        return '共 ' + a[0] + ' 条流苏、每条 ' + a[1] + ' 颗：总珠数 ' + totalBeads + ' 颗，单条珠串长 ' +
          fmt(singleCm, 2) + ' cm，含每条预留 ' + fmt(a[3], 2) + ' cm 共需线 ' + fmt(totalLine, 2) + ' cm（' +
          fmt(totalLine / 100, 2) + ' m）';
      }
    });

  /* ---------- 14. 耳环可做对数（含备损） ---------- */
  add('beads-earring-pairs', 'life', '耳环可做对数',
    '每只耳环用珠数 颗,现有同款珠数 颗,备用率 %；每对按 2×每只用珠并向上取整备损，求可做对数、实用珠数颗与余珠颗',
    '7,100,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '每只耳环用珠数', min: 1, max: 500, unit: '颗', int: true },
          { label: '现有同款珠数', min: 1, max: 1000000, unit: '颗', int: true },
          { label: '备用率', min: 0, max: 100, unit: '%' }
        ]);
        var basePair = a[0] * 2;
        var needPair = ceilTol(basePair * (1 + a[2] / 100));
        var pairs = Math.floor(a[1] / needPair);
        if (pairs < 1) fail('现有 ' + a[1] + ' 颗不足 1 对（含 ' + fmt(a[2], 2) + '% 备损每对需 ' + needPair + ' 颗）');
        var used = pairs * basePair;
        return '每对实用 ' + basePair + ' 颗，含 ' + fmt(a[2], 2) + '% 备损按 ' + needPair + ' 颗/对计；现有 ' +
          a[1] + ' 颗可做 ' + pairs + ' 对，实用 ' + used + ' 颗，余 ' + (a[1] - used) + ' 颗';
      }
    });

  /* ---------- 15. 珠孔与线径配合 ---------- */
  add('beads-hole-fit', 'life', '珠孔与线径配合',
    '珠孔内径 mm,串线直径 mm（须小于珠孔）,珠子外径 mm；求单边间隙 mm、线径占孔径 % 与孔壁单边厚 mm',
    '2,1.5,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '珠孔内径', min: 0.1, max: 50, unit: 'mm' },
          { label: '串线直径', min: 0.05, max: 50, unit: 'mm' },
          { label: '珠子外径', min: 0.5, max: 100, unit: 'mm' }
        ]);
        if (a[1] >= a[0]) fail('串线直径须小于珠孔内径（线径 ' + fmt(a[1], 2) + ' mm ≥ 孔径 ' + fmt(a[0], 2) + ' mm）');
        if (a[2] <= a[0]) fail('珠子外径须大于珠孔内径（外径 ' + fmt(a[2], 2) + ' mm ≤ 孔径 ' + fmt(a[0], 2) + ' mm）');
        return '可穿：单边间隙 ' + fmt((a[0] - a[1]) / 2, 3) + ' mm，线径占孔径 ' + fmt(a[1] / a[0] * 100, 2) +
          '%，孔壁单边厚 ' + fmt((a[2] - a[0]) / 2, 2) + ' mm（珠孔 ' + fmt(a[0], 2) + ' mm、线径 ' + fmt(a[1], 2) + ' mm）';
      }
    });

  /* ================= 二、拼豆（12 项） ================= */

  /* ---------- 16. 拼豆底板块数 ---------- */
  add('beads-pegboard-count', 'life', '拼豆底板块数',
    '图案宽 格,图案高 格,底板宽 格,底板高 格（均为整数）；比较不旋转与旋转 90° 两种拼法，求最少底板块数、拼接容量 格 与空余 格',
    '40,25,29,19', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '图案宽', min: 1, max: 500, unit: '格', int: true },
          { label: '图案高', min: 1, max: 500, unit: '格', int: true },
          { label: '底板宽', min: 1, max: 200, unit: '格', int: true },
          { label: '底板高', min: 1, max: 200, unit: '格', int: true }
        ]);
        var W = a[0], H = a[1], BW = a[2], BH = a[3];
        var nCols = ceilTol(W / BW), nRows = ceilTol(H / BH);
        var rCols = ceilTol(W / BH), rRows = ceilTol(H / BW);
        var nTotal = nCols * nRows, rTotal = rCols * rRows;
        var best, orientation, capW, capH;
        if (nTotal <= rTotal) {
          best = nTotal; orientation = '不旋转'; capW = nCols * BW; capH = nRows * BH;
        } else {
          best = rTotal; orientation = '旋转 90°'; capW = rCols * BH; capH = rRows * BW;
        }
        return '不旋转需 ' + nCols + '×' + nRows + '=' + nTotal + ' 块；旋转 90° 需 ' + rCols + '×' + rRows + '=' +
          rTotal + ' 块；最少 ' + best + ' 块（' + orientation + '，拼接容量 ' + capW + '×' + capH + ' 格，空余 ' +
          (capW * capH - W * H) + ' 格）';
      }
    });

  /* ---------- 17. 拼豆图案分色统计（字符图案输入） ---------- */
  add('beads-pattern-count', 'life', '拼豆图案分色统计',
    '粘贴字符图案：每行一个图案行，每格 1 颗，字符为色号，"."、"·"、"_" 或空格为空白；各行格数（单位：格）须一致，最多 200×200 格；统计行列数、空白格、总颗数及各色号颗数与占比 %',
    'AABBC\nABBBC\nAA.CC', {
      '计算': function (s) {
        var text = String(s == null ? '' : s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        if (!text.trim()) fail('请输入字符图案（每行一个图案行，色号字符为 1 格 = 1 颗）');
        var rawLines = text.split('\n');
        while (rawLines.length && !rawLines[0].trim()) rawLines.shift();
        while (rawLines.length && !rawLines[rawLines.length - 1].trim()) rawLines.pop();
        var lines = rawLines.map(function (line) { return line.replace(/\s+$/, ''); });
        if (!lines.length) fail('请输入字符图案（每行一个图案行）');
        if (lines.length > 200) fail('图案行数不能超过 200 行（当前 ' + lines.length + ' 行）');
        var rows = lines.map(function (line) { return Array.from(line); });
        var width = rows[0].length;
        if (width < 1) fail('第 1 行不能为空');
        if (width > 200) fail('图案列数不能超过 200 格（当前 ' + width + ' 格）');
        for (var r = 1; r < rows.length; r++) {
          if (rows[r].length !== width) {
            fail('第 ' + (r + 1) + ' 行有 ' + rows[r].length + ' 格，与首行 ' + width + ' 格不一致（单位：格）');
          }
        }
        if (rows.length * width > 40000) fail('图案总格数不能超过 40000 格（当前 ' + rows.length * width + ' 格）');
        var counts = Object.create(null);
        var blanks = 0, totalBeads = 0;
        rows.forEach(function (row) {
          row.forEach(function (ch) {
            if (ch === '.' || ch === '·' || ch === '_' || ch === ' ' || ch === '\t' || ch === '　') {
              blanks++;
            } else {
              counts[ch] = (counts[ch] || 0) + 1;
              totalBeads++;
            }
          });
        });
        if (totalBeads === 0) fail('图案中没有可统计的豆子（全部为空白格）');
        var entries = Object.keys(counts).map(function (ch) { return { ch: ch, n: counts[ch] }; });
        entries.sort(function (a, b) {
          return b.n !== a.n ? b.n - a.n : (a.ch < b.ch ? -1 : a.ch > b.ch ? 1 : 0);
        });
        var out = [
          '尺寸：' + rows.length + ' 行 × ' + width + ' 格（' + (rows.length * width) + ' 格；1 格 = 1 颗）',
          '需豆：' + totalBeads + ' 颗，空白：' + blanks + ' 格'
        ];
        entries.forEach(function (e) {
          out.push(e.ch + '：' + e.n + ' 颗（' + fmt(e.n / totalBeads * 100, 2) + '%）');
        });
        return out.join('\n');
      }
    });

  /* ---------- 18. 拼豆成品尺寸 ---------- */
  add('beads-finished-size', 'life', '拼豆成品尺寸',
    '图案宽 格,图案高 格,单颗豆直径 mm；求成品宽 cm、高 cm、面积 cm² 与对角线 cm',
    '40,30,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '图案宽', min: 1, max: 1000, unit: '格', int: true },
          { label: '图案高', min: 1, max: 1000, unit: '格', int: true },
          { label: '单颗豆直径', min: 0.5, max: 50, unit: 'mm' }
        ]);
        var w = a[0] * a[2] / 10, h = a[1] * a[2] / 10;
        return '成品 ' + fmt(w, 2) + '×' + fmt(h, 2) + ' cm，面积 ' + fmt(w * h, 2) + ' cm²，对角线 ' +
          fmt(Math.hypot(w, h), 2) + ' cm（' + a[0] + '×' + a[1] + ' 格，单颗 ' + fmt(a[2], 2) + ' mm）';
      }
    });

  /* ---------- 19. 圆形拼豆杯垫颗数 ---------- */
  add('beads-circle-coaster', 'life', '圆形拼豆杯垫颗数',
    '成品直径 cm,单颗豆直径 mm；取不超过直径的最大格数 N 按 N×N 方格底板统计完全落在圆内的豆位，求 N×N 格、颗数、实际直径 cm 与圆内填充率 %',
    '10,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '成品直径', min: 2, max: 60, unit: 'cm' },
          { label: '单颗豆直径', min: 1, max: 30, unit: 'mm' }
        ]);
        var N = floorTol(a[0] * 10 / a[1]);
        if (N < 3) fail('成品直径过小，至少需要 3 格豆宽（当前 ' + N + ' 格）');
        var radius = (N - 1) / 2;
        var c = (N - 1) / 2;
        var count = 0;
        for (var i = 0; i < N; i++) {
          for (var j = 0; j < N; j++) {
            var dx = i - c, dy = j - c;
            if (dx * dx + dy * dy <= radius * radius + 1e-9) count++;
          }
        }
        var actualCm = N * a[1] / 10;
        var fill = count / (N * N) * 100;
        return '可用底板 ' + N + '×' + N + ' 格，圆形排布 ' + count + ' 颗；实际直径约 ' + fmt(actualCm, 2) +
          ' cm，圆内填充率 ' + fmt(fill, 2) + '%（成品 ' + fmt(a[0], 2) + ' cm，豆径 ' + fmt(a[1], 2) + ' mm）';
      }
    });

  /* ---------- 20. 拼豆图案等比缩放 ---------- */
  add('beads-pattern-scale', 'life', '拼豆图案等比缩放',
    '原图案宽 格,原图案高 格,新图案宽 格；高度按原比例四舍五入，求缩放倍数、新尺寸 格、新总格数与 颗',
    '30,20,45', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '原图案宽', min: 1, max: 500, unit: '格', int: true },
          { label: '原图案高', min: 1, max: 500, unit: '格', int: true },
          { label: '新图案宽', min: 1, max: 1000, unit: '格', int: true }
        ]);
        var newH = Math.round(a[1] * a[2] / a[0]);
        if (newH < 1) fail('按原比例缩放后的高度不足 1 格');
        if (newH > 1000) fail('按原比例缩放后的高度为 ' + newH + ' 格，超过 1000 格上限');
        var scale = a[2] / a[0];
        return '缩放倍数 ' + fmt(scale, 3) + ' 倍，新尺寸 ' + a[2] + '×' + newH + ' 格，共 ' + (a[2] * newH) +
          ' 格（原 ' + a[0] + '×' + a[1] + ' 格 / ' + (a[0] * a[1]) + ' 格；高度按比例四舍五入）';
      }
    });

  /* ---------- 21. 拼豆重复单元排布 ---------- */
  add('beads-repeat-unit', 'life', '拼豆重复单元排布',
    '单元宽 格,单元高 格,横向重复数 个（整数）,纵向重复数 个（整数）；求单元总数、总尺寸 格与总格数 颗',
    '6,6,4,3', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '单元宽', min: 1, max: 200, unit: '格', int: true },
          { label: '单元高', min: 1, max: 200, unit: '格', int: true },
          { label: '横向重复数', min: 1, max: 50, unit: '个', int: true },
          { label: '纵向重复数', min: 1, max: 50, unit: '个', int: true }
        ]);
        var totalW = a[0] * a[2], totalH = a[1] * a[3];
        if (totalW > 5000 || totalH > 5000) fail('重复后图案尺寸超过 5000 格上限（当前 ' + totalW + '×' + totalH + ' 格）');
        var units = a[2] * a[3];
        return '重复 ' + a[2] + '×' + a[3] + '=' + units + ' 个单元，总尺寸 ' + totalW + '×' + totalH +
          ' 格，共 ' + (totalW * totalH) + ' 格（每格 1 颗；单元 ' + a[0] + '×' + a[1] + ' 格）';
      }
    });

  /* ---------- 22. 单块底板小图案排布 ---------- */
  add('beads-pegboard-minis', 'life', '单块底板小图案排布',
    '底板宽 格,底板高 格,小图案宽 格,小图案高 格,图案间距 格（均为整数）；求每行个数、每列个数、总个数、占用 格、余量 格 与总颗数',
    '29,19,6,5,1', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '底板宽', min: 1, max: 500, unit: '格', int: true },
          { label: '底板高', min: 1, max: 500, unit: '格', int: true },
          { label: '小图案宽', min: 1, max: 500, unit: '格', int: true },
          { label: '小图案高', min: 1, max: 500, unit: '格', int: true },
          { label: '图案间距', min: 0, max: 200, unit: '格', int: true }
        ]);
        var cols = floorTol((a[0] + a[4]) / (a[2] + a[4]));
        var rows = floorTol((a[1] + a[4]) / (a[3] + a[4]));
        if (cols < 1 || rows < 1) fail('底板 ' + a[0] + '×' + a[1] + ' 格不足以放下 1 个 ' + a[2] + '×' + a[3] + ' 格小图案（间距 ' + a[4] + ' 格）');
        var usedW = cols * a[2] + (cols - 1) * a[4];
        var usedH = rows * a[3] + (rows - 1) * a[4];
        var count = cols * rows;
        var solidBeads = count * a[2] * a[3];
        return '每行 ' + cols + ' 个、每列 ' + rows + ' 个，共 ' + count + ' 个小图案；占 ' + usedW + '×' + usedH +
          ' 格，余量 ' + (a[0] - usedW) + '×' + (a[1] - usedH) + ' 格（每个 ' + a[2] + '×' + a[3] + ' 格，按实心计共 ' +
          solidBeads + ' 颗）';
      }
    });

  /* ---------- 23. 拼豆圆柱单颗与总重 ---------- */
  add('beads-fuse-weight', 'life', '拼豆圆柱单颗与总重',
    '单颗豆直径 mm,单颗豆高度 mm,材料密度 g/cm³,数量 颗,备损率 %；按实心圆柱求单颗体积 cm³、单颗重 g、净需总重 g 与含备损采购重 g',
    '5,5,1.05,1000,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '单颗豆直径', min: 0.5, max: 30, unit: 'mm' },
          { label: '单颗豆高度', min: 0.5, max: 30, unit: 'mm' },
          { label: '材料密度', min: 0.2, max: 10, unit: 'g/cm³' },
          { label: '数量', min: 1, max: 1000000, unit: '颗', int: true },
          { label: '备损率', min: 0, max: 100, unit: '%' }
        ]);
        var r = a[0] / 20;
        var unitVol = Math.PI * r * r * (a[1] / 10);
        var unitWeight = unitVol * a[2];
        var purchase = ceilTol(a[3] * (1 + a[4] / 100));
        var netTotal = unitWeight * a[3];
        var buyTotal = unitWeight * purchase;
        return '单颗体积 ' + fmt(unitVol, 4) + ' cm³，单颗重 ' + fmt(unitWeight, 4) + ' g；净需 ' + a[3] +
          ' 颗 / ' + fmt(netTotal, 2) + ' g，含 ' + fmt(a[4], 2) + '% 备损按 ' + purchase + ' 颗计共 ' +
          fmt(buyTotal, 2) + ' g（' + fmt(buyTotal / 1000, 4) + ' kg）';
      }
    });

  /* ---------- 24. 六边形拼豆图案颗数 ---------- */
  add('beads-hex-pattern', 'life', '六边形拼豆图案颗数',
    '六边形每边豆数 格（2–20 的整数）,单颗豆直径 mm；按三角格点六边形求总颗数、行数、中心行颗数、外廓宽 cm 与高 cm',
    '3,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '每边豆数', min: 2, max: 20, unit: '格', int: true },
          { label: '单颗豆直径', min: 1, max: 30, unit: 'mm' }
        ]);
        var n = a[0], d = a[1];
        var total = 3 * n * (n - 1) + 1;
        var rows = 2 * n - 1;
        var widthCm = (2 * n - 1) * d / 10;
        var heightCm = ((n - 1) * Math.sqrt(3) + 1) * d / 10;
        return '六边形共 ' + total + ' 颗（' + rows + ' 行，中心行 ' + (2 * n - 1) + ' 颗）；外廓约 ' + fmt(widthCm, 2) +
          '×' + fmt(heightCm, 2) + ' cm（每边 ' + n + ' 格，豆径 ' + fmt(d, 2) + ' mm）';
      }
    });

  /* ---------- 25. 拼豆批量备豆 ---------- */
  add('beads-fuse-batch', 'life', '拼豆批量备豆',
    '单件图案宽 格,单件图案高 格,填充率 %,制作数量 件,备损率 %；求单件颗数（向上取整）、净需颗数与含备损采购颗数',
    '25,20,80,10,10', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '单件图案宽', min: 1, max: 1000, unit: '格', int: true },
          { label: '单件图案高', min: 1, max: 1000, unit: '格', int: true },
          { label: '填充率', min: 0.1, max: 100, unit: '%' },
          { label: '制作数量', min: 1, max: 100000, unit: '件', int: true },
          { label: '备损率', min: 0, max: 100, unit: '%' }
        ]);
        var cells = a[0] * a[1];
        var single = ceilTol(cells * a[2] / 100);
        var net = single * a[3];
        var purchase = ceilTol(net * (1 + a[4] / 100));
        return '单件 ' + cells + ' 格，按 ' + fmt(a[2], 2) + '% 填充需 ' + single + ' 颗；' + a[3] +
          ' 件净需 ' + net + ' 颗，含 ' + fmt(a[4], 2) + '% 备损共备 ' + purchase + ' 颗';
      }
    });

  /* ---------- 26. 拼豆条纹分色排布 ---------- */
  add('beads-stripe-plan', 'life', '拼豆条纹分色排布',
    '图案宽 格（每行颗数）,总行数 格,颜色数 种（整数，2–20）；前若干色各多分 1 行，求各色行数、每色颗数与总颗数',
    '30,15,6', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '图案宽', min: 1, max: 1000, unit: '格', int: true },
          { label: '总行数', min: 2, max: 1000, unit: '格', int: true },
          { label: '颜色数', min: 2, max: 20, unit: '种', int: true }
        ]);
        if (a[2] > a[1]) fail('颜色数不能多于总行数（当前 ' + a[2] + ' 色 / ' + a[1] + ' 行），否则有颜色分不到行');
        var base = Math.floor(a[1] / a[2]);
        var rem = a[1] % a[2];
        var rowsArr = [], countsArr = [];
        for (var i = 0; i < a[2]; i++) {
          var r = base + (i < rem ? 1 : 0);
          rowsArr.push(r);
          countsArr.push(r * a[0]);
        }
        var total = a[0] * a[1];
        var intro = rem === 0
          ? a[2] + ' 色均分 ' + a[1] + ' 行，每色 ' + base + ' 行'
          : a[2] + ' 色分配 ' + a[1] + ' 行：前 ' + rem + ' 色各 ' + (base + 1) + ' 行、其余 ' + (a[2] - rem) + ' 色各 ' + base + ' 行';
        return intro + '；每色颗数 ' + countsArr.join('、') + ' 颗，共 ' + total + ' 颗（每行 ' + a[0] + ' 颗）';
      }
    });

  /* ---------- 27. 拼豆分色采购包数（列表输入） ---------- */
  add('beads-fuse-pack-plan', 'life', '拼豆分色采购包数',
    '先列各色所需颗数（颗，1–20 色，英文逗号分隔），最后两项依次为每包颗数 颗（整数）、备损率 %；逐色向上取整到整包，求各色含备损颗数、采购包数、合计包数、购入颗数与净需颗数',
    '120,80,45,30,25,20,250,40,100,8', {
      '计算': function (s) {
        var text = String(s == null ? '' : s).trim();
        if (!text) fail('输入不能为空，请先列各色颗数，再填每包颗数与备损率');
        var parts = text.split(/[,，]/);
        if (parts.length < 3) fail('至少需要 3 个参数（1 个颜色颗数 + 每包颗数 + 备损率）');
        if (parts.length > 22) fail('最多支持 20 种颜色（加每包颗数、备损率共 22 项），当前 ' + parts.length + ' 项');
        var colorCounts = [], packSize = 0, loss = 0;
        for (var i = 0; i < parts.length; i++) {
          if (i === parts.length - 2) {
            packSize = numToken(parts[i], '第 ' + (i + 1) + ' 项（每包颗数）', { min: 1, max: 1000000, unit: '颗', int: true });
          } else if (i === parts.length - 1) {
            loss = numToken(parts[i], '第 ' + (i + 1) + ' 项（备损率）', { min: 0, max: 100, unit: '%' });
          } else {
            colorCounts.push(numToken(parts[i], '第 ' + (i + 1) + ' 色颗数', { min: 1, max: 10000000, unit: '颗', int: true }));
          }
        }
        var needs = [], packs = [], totalPacks = 0, net = 0;
        for (var c = 0; c < colorCounts.length; c++) {
          var need = ceilTol(colorCounts[c] * (1 + loss / 100));
          var pk = Math.floor((need + packSize - 1) / packSize);
          needs.push(need);
          packs.push(pk);
          totalPacks += pk;
          net += colorCounts[c];
        }
        var bought = totalPacks * packSize;
        return colorCounts.length + ' 色需豆：' + needs.join('、') + ' 颗；采购包数：' + packs.join('、') +
          ' 包；合计 ' + totalPacks + ' 包 / ' + bought + ' 颗，净需 ' + net + ' 颗，富余 ' + (bought - net) + ' 颗';
      }
    });

  /* ================= 三、马赛克（13 项） ---------- */

  /* ---------- 28. 方粒马赛克行列颗数 ---------- */
  add('beads-mosaic-square-count', 'life', '方粒马赛克行列颗数',
    '铺贴宽 cm,铺贴高 cm,方粒边长 mm,缝宽 mm,损耗率 %；求列数、行数、净颗数、含损耗颗数、覆盖宽高 cm、未铺余量 mm 与颗粒覆盖率 %',
    '30,20,20,2,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '铺贴宽', min: 0.5, max: 1000, unit: 'cm' },
          { label: '铺贴高', min: 0.5, max: 1000, unit: 'cm' },
          { label: '方粒边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var Wmm = a[0] * 10, Hmm = a[1] * 10, pitch = a[2] + a[3];
        var cols = floorTol((Wmm + a[3]) / pitch);
        var rows = floorTol((Hmm + a[3]) / pitch);
        if (cols < 1 || rows < 1) fail('单颗方粒（含排布）大于铺贴区域，无法排布（区域 ' + fmt(Wmm, 1) + '×' + fmt(Hmm, 1) + ' mm）');
        var count = cols * rows;
        var purchase = ceilTol(count * (1 + a[4] / 100));
        var coveredW = cols * a[2] + (cols - 1) * a[3];
        var coveredH = rows * a[2] + (rows - 1) * a[3];
        var coverage = count * a[2] * a[2] / (Wmm * Hmm) * 100;
        return cols + ' 列 × ' + rows + ' 行，共 ' + count + ' 颗；含 ' + fmt(a[4], 2) + '% 损耗需备 ' + purchase +
          ' 颗；覆盖 ' + fmt(coveredW / 10, 2) + '×' + fmt(coveredH / 10, 2) + ' cm，未铺余量 ' +
          fmt(Wmm - coveredW, 2) + '×' + fmt(Hmm - coveredH, 2) + ' mm，颗粒覆盖率 ' + fmt(coverage, 2) + '%';
      }
    });

  /* ---------- 29. 马赛克网片张数 ---------- */
  add('beads-mosaic-sheet-count', 'life', '马赛克网片张数',
    '网片每行颗数 颗,每列颗数 颗,单颗边长 mm,缝宽 mm,需铺宽 cm,需铺高 cm（行列数为整数）；求每张覆盖 cm、横向张数、纵向张数、总张数与满铺面积 m²',
    '10,10,20,2,100,60', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '网片每行颗数', min: 1, max: 200, unit: '颗', int: true },
          { label: '网片每列颗数', min: 1, max: 200, unit: '颗', int: true },
          { label: '单颗边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '需铺宽', min: 1, max: 10000, unit: 'cm' },
          { label: '需铺高', min: 1, max: 10000, unit: 'cm' }
        ]);
        var coverWCm = (a[0] * a[2] + (a[0] - 1) * a[3]) / 10;
        var coverHCm = (a[1] * a[2] + (a[1] - 1) * a[3]) / 10;
        var across = ceilTol(a[4] / coverWCm);
        var down = ceilTol(a[5] / coverHCm);
        var total = across * down;
        var areaM2 = total * coverWCm * coverHCm / 10000;
        return '每张网片覆盖 ' + fmt(coverWCm, 2) + '×' + fmt(coverHCm, 2) + ' cm；横向 ' + across + ' 张 × 纵向 ' +
          down + ' 张 = ' + total + ' 张，满铺面积 ' + fmt(areaM2, 3) + ' m²（网片 ' + a[0] + '×' + a[1] +
          ' 颗，单颗 ' + fmt(a[2], 2) + ' mm，缝 ' + fmt(a[3], 2) + ' mm）';
      }
    });

  /* ---------- 30. 马赛克边框颗数 ---------- */
  add('beads-mosaic-border-count', 'life', '马赛克边框颗数',
    '外框宽 cm,外框高 cm,边框宽 cm,单颗边长 mm,缝宽 mm；按外框满排后扣除中心区域，求外框行列格、每侧边框层数、中心格数、边框颗数、外框颗数与中心颗数',
    '30,20,2,10,2', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '外框宽', min: 1, max: 1000, unit: 'cm' },
          { label: '外框高', min: 1, max: 1000, unit: 'cm' },
          { label: '边框宽', min: 0.1, max: 500, unit: 'cm' },
          { label: '单颗边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' }
        ]);
        var W = a[0] * 10, H = a[1] * 10, pitch = a[3] + a[4];
        var cols = floorTol((W + a[4]) / pitch);
        var rows = floorTol((H + a[4]) / pitch);
        if (cols < 1 || rows < 1) fail('外框区域 ' + fmt(a[0], 2) + '×' + fmt(a[1], 2) + ' cm 放不下一颗马赛克');
        var layers = floorTol((a[2] * 10 + a[4]) / pitch);
        if (layers < 1) fail('边框宽 ' + fmt(a[2], 2) + ' cm 不足以排下 1 层（每层至少需 ' + fmt((a[3] + a[4]) / 10, 2) + ' cm）');
        var innerCols = cols - 2 * layers, innerRows = rows - 2 * layers;
        if (innerCols <= 0 || innerRows <= 0) {
          fail('边框过宽，中心没有剩余区域（外框 ' + cols + '×' + rows + ' 格，每侧边框 ' + layers + ' 格）');
        }
        var outer = cols * rows, inner = innerCols * innerRows;
        return '外框 ' + cols + '×' + rows + ' 格，边框每侧 ' + layers + ' 格，中心 ' + innerCols + '×' + innerRows +
          ' 格；边框共 ' + (outer - inner) + ' 颗（外框 ' + outer + ' 颗 − 中心 ' + inner + ' 颗）';
      }
    });

  /* ---------- 31. 回字形拼花颗数 ---------- */
  add('beads-mosaic-concentric', 'life', '回字形拼花颗数',
    '外框宽 格,外框高 格,回字圈数 圈（均为整数，每格 1 颗）；求由外向内各圈颗数、总颗数与中心剩余 格',
    '15,11,2', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '外框宽', min: 3, max: 200, unit: '格', int: true },
          { label: '外框高', min: 3, max: 200, unit: '格', int: true },
          { label: '回字圈数', min: 1, max: 100, unit: '圈', int: true }
        ]);
        var maxN = Math.floor((Math.min(a[0], a[1]) - 1) / 2);
        if (a[2] > maxN) fail('回字圈数最多 ' + maxN + ' 圈（当前 ' + a[2] + ' 圈），中心须至少保留 1×1 格');
        var rings = [];
        for (var k = 0; k < a[2]; k++) {
          var w = a[0] - 2 * k, h = a[1] - 2 * k;
          rings.push(2 * w + 2 * h - 4);
        }
        var total = a[0] * a[1] - (a[0] - 2 * a[2]) * (a[1] - 2 * a[2]);
        var cw = a[0] - 2 * a[2], ch = a[1] - 2 * a[2];
        return '由外向内各圈颗数：' + rings.join('、') + ' 颗；' + a[2] + ' 圈共 ' + total + ' 颗，中心剩余 ' +
          cw + '×' + ch + ' 格（外框 ' + a[0] + '×' + a[1] + ' 格）';
      }
    });

  /* ---------- 32. 棋盘格双色颗数 ---------- */
  add('beads-mosaic-checker', 'life', '棋盘格双色颗数',
    '图案宽 格,图案高 格,每个色块边长 颗（均为整数）；A 色占棋盘格多数角，求色块数、总颗数、A 色颗数、B 色颗数与差值颗',
    '9,7,1', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '图案宽', min: 1, max: 200, unit: '格', int: true },
          { label: '图案高', min: 1, max: 200, unit: '格', int: true },
          { label: '每个色块边长', min: 1, max: 50, unit: '颗', int: true }
        ]);
        var cells = a[0] * a[1];
        var total = cells * a[2] * a[2];
        var A = Math.ceil(total / 2), B = total - A;
        return a[0] + '×' + a[1] + '=' + cells + ' 个色块，每块 ' + a[2] + '×' + a[2] + ' 颗：共 ' + total +
          ' 颗，A 色 ' + A + ' 颗、B 色 ' + B + ' 颗（相差 ' + (A - B) + ' 颗）';
      }
    });

  /* ---------- 33. 方粒覆盖率与缝面积 ---------- */
  add('beads-mosaic-joint-area', 'life', '方粒覆盖率与缝面积',
    '铺贴面积 m²,方粒边长 mm,缝宽 mm,损耗率 %；按周期网格估算每 m² 颗数、理论总颗数、含损耗采购颗数、颗粒覆盖率 %、缝面积占比 % 与缝面积 m²',
    '2,20,2,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '铺贴面积', min: 0.01, max: 10000, unit: 'm²' },
          { label: '方粒边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var pitch = a[1] + a[2];
        var perM2 = 1e6 / (pitch * pitch);
        var total = a[0] * perM2;
        var purchase = ceilTol(total * (1 + a[3] / 100));
        var coverage = Math.pow(a[1] / pitch, 2) * 100;
        var jointPct = 100 - coverage;
        var jointArea = a[0] * jointPct / 100;
        return '每 m² 约 ' + fmt(perM2, 2) + ' 颗；' + fmt(a[0], 2) + ' m² 理论约 ' + fmt(total, 2) + ' 颗，含 ' +
          fmt(a[3], 2) + '% 损耗需备 ' + purchase + ' 颗；颗粒覆盖率 ' + fmt(coverage, 2) + '%，缝面积 ' +
          fmt(jointPct, 2) + '%（' + fmt(jointArea, 3) + ' m²）';
      }
    });

  /* ---------- 34. 圆粒马赛克颗数与覆盖率 ---------- */
  add('beads-mosaic-round-count', 'life', '圆粒马赛克颗数与覆盖率',
    '铺贴面积 m²,圆粒直径 mm,缝宽 mm,损耗率 %；按正方形周期网格估算每 m² 颗数、理论总颗数、含损耗采购颗数 % 与圆粒覆盖率 %',
    '1,20,2,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '铺贴面积', min: 0.01, max: 10000, unit: 'm²' },
          { label: '圆粒直径', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var pitch = a[1] + a[2];
        var perM2 = 1e6 / (pitch * pitch);
        var total = a[0] * perM2;
        var purchase = ceilTol(total * (1 + a[3] / 100));
        var coverage = Math.PI / 4 * Math.pow(a[1] / pitch, 2) * 100;
        return '每 m² 约 ' + fmt(perM2, 2) + ' 颗；' + fmt(a[0], 2) + ' m² 理论约 ' + fmt(total, 2) + ' 颗，含 ' +
          fmt(a[3], 2) + '% 损耗需备 ' + purchase + ' 颗；圆粒覆盖率 ' + fmt(coverage, 2) + '%（粒径 ' +
          fmt(a[1], 2) + ' mm、缝 ' + fmt(a[2], 2) + ' mm）';
      }
    });

  /* ---------- 35. 六角马赛克颗数与覆盖率 ---------- */
  add('beads-mosaic-hex-count', 'life', '六角马赛克颗数与覆盖率',
    '铺贴面积 m²,六角对边尺寸 mm,缝宽 mm,损耗率 %；按正六边形蜂窝网格估算每 m² 颗数、理论总颗数、含损耗采购颗数与六角颗粒覆盖率 %',
    '1,20,2,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '铺贴面积', min: 0.01, max: 10000, unit: 'm²' },
          { label: '六角对边尺寸', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var pitch = a[1] + a[2];
        var cellArea = Math.sqrt(3) / 2 * pitch * pitch;
        var perM2 = 1e6 / cellArea;
        var total = a[0] * perM2;
        var purchase = ceilTol(total * (1 + a[3] / 100));
        var coverage = Math.pow(a[1] / pitch, 2) * 100;
        return '每 m² 约 ' + fmt(perM2, 2) + ' 颗；' + fmt(a[0], 2) + ' m² 理论约 ' + fmt(total, 2) + ' 颗，含 ' +
          fmt(a[3], 2) + '% 损耗需备 ' + purchase + ' 颗；六角颗粒覆盖率 ' + fmt(coverage, 2) + '%（对边 ' +
          fmt(a[1], 2) + ' mm、缝 ' + fmt(a[2], 2) + ' mm）';
      }
    });

  /* ---------- 36. 马赛克腰线排布 ---------- */
  add('beads-mosaic-strip-count', 'life', '马赛克腰线排布',
    '腰线总长 m,单颗边长 mm,缝宽 mm,损耗率 %；按单行排布求可排颗数、覆盖长度 cm、余量 mm 与含损耗采购颗数',
    '3,20,2,7', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '腰线总长', min: 0.1, max: 1000, unit: 'm' },
          { label: '单颗边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var totalMm = a[0] * 1000;
        var n = floorTol((totalMm + a[2]) / (a[1] + a[2]));
        if (n < 1) fail('腰线总长不足以排 1 颗（至少需 ' + fmt(a[1], 2) + ' mm）');
        var covered = n * a[1] + (n - 1) * a[2];
        var purchase = ceilTol(n * (1 + a[3] / 100));
        return '单行可排 ' + n + ' 颗，覆盖 ' + fmt(covered / 10, 2) + ' cm，余 ' + fmt(totalMm - covered, 2) +
          ' mm；含 ' + fmt(a[3], 2) + '% 损耗需备 ' + purchase + ' 颗（总长 ' + fmt(a[0], 2) + ' m）';
      }
    });

  /* ---------- 37. 圆筒曲面马赛克 ---------- */
  add('beads-mosaic-cylinder-wrap', 'life', '圆筒曲面马赛克',
    '圆筒外径 cm,贴面高 cm,方粒边长 mm,缝宽 mm,损耗率 %；将曲面展开为矩形排布，求展开尺寸 cm、展开面积 cm²、每行颗数、行数、净颗数、含损耗颗数、纵向余量 mm 与覆盖率 %',
    '20,30,20,2,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '圆筒外径', min: 0.5, max: 1000, unit: 'cm' },
          { label: '贴面高', min: 0.5, max: 2000, unit: 'cm' },
          { label: '方粒边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var circCm = Math.PI * a[0];
        var circMm = circCm * 10, heightMm = a[1] * 10, pitch = a[2] + a[3];
        var cols = floorTol((circMm + a[3]) / pitch);
        var rows = floorTol((heightMm + a[3]) / pitch);
        if (cols < 1) fail('圆筒周长 ' + fmt(circCm, 2) + ' cm 不足以排 1 颗（需至少 ' + fmt(a[2], 2) + ' mm）');
        if (rows < 1) fail('贴面高 ' + fmt(a[1], 2) + ' cm 不足以排 1 行（需至少 ' + fmt(a[2], 2) + ' mm）');
        var count = cols * rows;
        var purchase = ceilTol(count * (1 + a[4] / 100));
        var usedH = rows * a[2] + (rows - 1) * a[3];
        var coverage = count * a[2] * a[2] / (circMm * heightMm) * 100;
        return '展开 ' + fmt(circCm, 2) + '×' + fmt(a[1], 2) + ' cm（' + fmt(circCm * a[1], 2) + ' cm²），每行 ' +
          cols + ' 颗 × ' + rows + ' 行 = ' + count + ' 颗；含 ' + fmt(a[4], 2) + '% 损耗需备 ' + purchase +
          ' 颗；纵向余 ' + fmt(heightMm - usedH, 2) + ' mm，颗粒覆盖率 ' + fmt(coverage, 2) + '%';
      }
    });

  /* ---------- 38. 台阶贴面马赛克 ---------- */
  add('beads-mosaic-step-count', 'life', '台阶贴面马赛克',
    '踏步宽 cm,踏步深 cm,踢面高 cm,级数 级（整数）,方粒边长 mm,缝宽 mm,损耗率 %；求每级列数、踏面行数、踢面行数、每级颗数、总颗数、含损耗颗数、展开面积 m² 与覆盖率 %',
    '120,30,15,4,20,2,8', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '踏步宽', min: 10, max: 1000, unit: 'cm' },
          { label: '踏步深', min: 5, max: 300, unit: 'cm' },
          { label: '踢面高', min: 2, max: 300, unit: 'cm' },
          { label: '级数', min: 1, max: 100, unit: '级', int: true },
          { label: '方粒边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var Wmm = a[0] * 10, pitch = a[4] + a[5];
        var across = floorTol((Wmm + a[5]) / pitch);
        var treadRows = floorTol((a[1] * 10 + a[5]) / pitch);
        var riserRows = floorTol((a[2] * 10 + a[5]) / pitch);
        if (across < 1) fail('踏步宽不足以排 1 颗（至少需 ' + fmt(a[4], 2) + ' mm）');
        if (treadRows < 1) fail('踏步深不足以排 1 行（至少需 ' + fmt(a[4], 2) + ' mm）');
        if (riserRows < 1) fail('踢面高不足以排 1 行（至少需 ' + fmt(a[4], 2) + ' mm）');
        var perStep = across * (treadRows + riserRows);
        var total = perStep * a[3];
        var purchase = ceilTol(total * (1 + a[6] / 100));
        var areaM2 = a[3] * a[0] * (a[1] + a[2]) / 10000;
        var coverage = total * a[4] * a[4] / (Wmm * (a[1] + a[2]) * 10 * a[3]) * 100;
        return '每级 ' + across + ' 列 ×（踏面 ' + treadRows + ' 行 + 踢面 ' + riserRows + ' 行）= ' + perStep +
          ' 颗；' + a[3] + ' 级共 ' + total + ' 颗，含 ' + fmt(a[6], 2) + '% 损耗需备 ' + purchase +
          ' 颗；展开面积 ' + fmt(areaM2, 2) + ' m²，颗粒覆盖率 ' + fmt(coverage, 2) + '%';
      }
    });

  /* ---------- 39. 马赛克颗粒重量 ---------- */
  add('beads-mosaic-weight', 'life', '马赛克颗粒重量',
    '颗粒总数 颗,单颗边长 mm,单颗厚度 mm,材料密度 g/cm³,损耗率 %；按方粒求单颗体积 cm³、单颗重 g、净重 kg 与含损耗采购重 kg',
    '500,20,4,2.5,5', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '颗粒总数', min: 1, max: 10000000, unit: '颗', int: true },
          { label: '单颗边长', min: 0.5, max: 300, unit: 'mm' },
          { label: '单颗厚度', min: 0.5, max: 300, unit: 'mm' },
          { label: '材料密度', min: 0.2, max: 20, unit: 'g/cm³' },
          { label: '损耗率', min: 0, max: 100, unit: '%' }
        ]);
        var unitVol = (a[1] / 10) * (a[1] / 10) * (a[2] / 10);
        var unitWeight = unitVol * a[3];
        var purchase = ceilTol(a[0] * (1 + a[4] / 100));
        var netKg = unitWeight * a[0] / 1000;
        var buyKg = unitWeight * purchase / 1000;
        return '单颗体积 ' + fmt(unitVol, 4) + ' cm³，单颗重 ' + fmt(unitWeight, 4) + ' g；' + a[0] +
          ' 颗净重 ' + fmt(netKg, 4) + ' kg，含 ' + fmt(a[4], 2) + '% 损耗按 ' + purchase + ' 颗计共 ' +
          fmt(buyKg, 4) + ' kg';
      }
    });

  /* ---------- 40. 同心圆环拼花 ---------- */
  add('beads-mosaic-ring-layout', 'life', '同心圆环拼花',
    '中心圆直径 cm,单颗边长 mm,缝宽 mm,外圈环数 圈（整数）；中心区按面积估算，外圈各环沿中线周长切向排布取整，求中心颗数、各环颗数、总颗数与拼花外径 cm',
    '4,10,2,3', {
      '计算': function (s) {
        var a = parse(s, [
          { label: '中心圆直径', min: 0.5, max: 500, unit: 'cm' },
          { label: '单颗边长', min: 0.5, max: 200, unit: 'mm' },
          { label: '缝宽', min: 0, max: 100, unit: 'mm' },
          { label: '外圈环数', min: 1, max: 30, unit: '圈', int: true }
        ]);
        var radius = a[0] * 10 / 2;
        var pitch = a[1] + a[2];
        var centerCount = floorTol(Math.PI * radius * radius / (pitch * pitch));
        if (centerCount < 1) fail('中心圆直径不足 1 颗（当前 ' + fmt(a[0], 2) + ' cm，单颗加缝占 ' + fmt(pitch, 2) + ' mm）');
        var ringCounts = [], total = centerCount;
        for (var j = 1; j <= a[3]; j++) {
          var meanR = radius + (j - 0.5) * pitch;
          var n = Math.max(1, floorTol(2 * Math.PI * meanR / pitch));
          ringCounts.push(n);
          total += n;
        }
        var outerD = (2 * radius + 2 * a[3] * pitch) / 10;
        return '中心区约 ' + centerCount + ' 颗；外圈各环：' + ringCounts.join('、') + ' 颗；合计 ' + total +
          ' 颗，拼花外径 ' + fmt(outerD, 2) + ' cm（中心圆 ' + fmt(a[0], 2) + ' cm，环距 ' + fmt(pitch, 2) +
          ' mm × ' + a[3] + ' 圈）';
      }
    });

  /* ---------- Node 自测（node beads.js） ---------- */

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
          id + '("' + input.replace(/\n/g, '\\n') + '") 输出不符：' + out.replace(/\n/g, '\\n'));
      } catch (e) {
        check(false, id + '("' + input.replace(/\n/g, '\\n') + '") 意外抛错：' + (e && e.message));
      }
    }

    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        check(false, id + '("' + input.replace(/\n/g, '\\n') + '") 应当抛错但没有');
      } catch (e) {
        check(e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message)),
          id + '("' + input.replace(/\n/g, '\\n') + '") 错误信息不符：' + (e && e.message));
      }
    }

    check(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length + ' 个');
    check(new Set(ids.map(function (id) { return collected[id].name; })).size === ids.length, '工具名称不能重复');
    ids.forEach(function (id) {
      var item = collected[id];
      check(item.cat === 'life' && /^beads-/.test(id), id + ' 分类或前缀错误');
      check(typeof item.name === 'string' && item.name.length > 0 && typeof item.desc === 'string' && item.desc.length > 0, id + ' 缺少名称或说明');
      check(Object.keys(item.actions).length === 1 && typeof item.actions['计算'] === 'function', id + ' 必须只有“计算”动作');
      expect(id, item.sample, /[^\s]/);
    });

    /* 串珠示例 */
    expect('beads-bracelet-count', '16,1.5,8,1.2', /^设计手围 17\.5 cm，扣头后可用 16\.3 cm；主珠 20 颗，占 16 cm，余 3 mm/);
    expect('beads-bracelet-pattern', '160,8,4,4', /^完整循环 4 组（每组 4 主珠 \+ 1 配珠），另加主珠 2 颗；共 22 颗（主珠 18、配珠 4），用长 160 mm，余 0 mm/);
    expect('beads-necklace-sym', '45,5,2,6', /^两侧可用珠长共 38 cm，每侧 19 cm；每侧 31 颗，共 62 颗，用珠 37\.2 cm，总余 8 mm（每侧余 4 mm）/);
    expect('beads-bracelet-adjust', '16,16,1.5,5', /^需增加 3 颗，调整后珠圈 17\.5 cm（目标 17\.5 cm，偏差 0 cm；单颗珠 5 mm）/);
    expect('beads-bracelet-adjust', '18,16,1.5,6', /^需减少 1 颗，调整后珠圈 17\.4 cm（目标 17\.5 cm，偏差 -0\.1 cm/);
    expect('beads-bracelet-adjust', '17.48,16,1.5,8', /^无需增减：/);
    expect('beads-stretch-cord', '16,8,2.5', /^设计手围 17\.28 cm，需剪弹力线 19\.78 cm/);
    expect('beads-knotted-thread', '30,8,1,30', /^成品净长 26\.9 cm（珠占 24 cm \+ 29 个结占 2\.9 cm），需线 56\.9 cm/);
    expect('beads-strand-length', '8,8,6,8,4,8,8,8,8,8', /^共 10 颗，净串长 7\.4 cm（平均珠径 7\.4 mm，最小 4 mm，最大 8 mm/);
    expect('beads-graduated-strand', '85,10,0.5,30', /^每侧 11 颗（珠径由 10 mm 递减至 5 mm），两侧共 22 颗；用长 16\.5 cm，每侧余 2\.5 mm/);
    expect('beads-bead-weight', '8,2.7,100', /^单颗体积 0\.2681 cm³，单颗重 0\.7238 g，100 颗共 72\.38 g（0\.0724 kg）/);
    expect('beads-color-split', '101,50,30,20', /^主色 51 颗（50\.5%）、辅色 30 颗（29\.7%）、点缀 20 颗（19\.8%），合计 101 颗/);
    expect('beads-loom-warp', '10,3,40,25', /^经线 11 根，间距 3 mm，织片宽 3 cm；单根长 37 cm，经线总长 407 cm（4\.07 m）/);
    expect('beads-rope-round', '12,3,40', /^每圈 12 颗，实际绳径 11\.46 mm；可排 133 圈，总珠数 1596 颗，绳长 39\.9 cm/);
    expect('beads-tassel', '8,12,4,5', /^共 8 条流苏、每条 12 颗：总珠数 96 颗，单条珠串长 4\.8 cm，含每条预留 5 cm 共需线 78\.4 cm/);
    expect('beads-earring-pairs', '7,100,10', /^每对实用 14 颗，含 10% 备损按 16 颗\/对计；现有 100 颗可做 6 对，实用 84 颗，余 16 颗/);
    expect('beads-hole-fit', '2,1.5,6', /^可穿：单边间隙 0\.25 mm，线径占孔径 75%，孔壁单边厚 2 mm/);

    /* 拼豆示例 */
    expect('beads-pegboard-count', '40,25,29,19', /^不旋转需 2×2=4 块；旋转 90° 需 3×1=3 块；最少 3 块（旋转 90°，拼接容量 57×29 格，空余 653 格）/);
    expect('beads-pattern-count', 'AABBC\nABBBC\nAA.CC', /^尺寸：3 行 × 5 格（15 格；1 格 = 1 颗）\n需豆：14 颗，空白：1 格\nA：5 颗（35\.71%）\nB：5 颗（35\.71%）\nC：4 颗（28\.57%）$/);
    expect('beads-finished-size', '40,30,5', /^成品 20×15 cm，面积 300 cm²，对角线 25 cm/);
    expect('beads-pattern-scale', '30,20,45', /^缩放倍数 1\.5 倍，新尺寸 45×30 格，共 1350 格（原 30×20 格 \/ 600 格/);
    expect('beads-repeat-unit', '6,6,4,3', /^重复 4×3=12 个单元，总尺寸 24×18 格，共 432 格/);
    expect('beads-pegboard-minis', '29,19,6,5,1', /^每行 4 个、每列 3 个，共 12 个小图案；占 27×17 格，余量 2×2 格（每个 6×5 格，按实心计共 360 颗）/);
    expect('beads-fuse-weight', '5,5,1.05,1000,10', /^单颗体积 0\.0982 cm³，单颗重 0\.1031 g；净需 1000 颗 \/ 103\.08 g，含 10% 备损按 1100 颗计共 113\.39 g/);
    expect('beads-hex-pattern', '3,5', /^六边形共 19 颗（5 行，中心行 5 颗）；外廓约 2\.5×2\.23 cm/);
    expect('beads-fuse-batch', '25,20,80,10,10', /^单件 500 格，按 80% 填充需 400 颗；10 件净需 4000 颗，含 10% 备损共备 4400 颗/);
    expect('beads-stripe-plan', '30,15,6', /^6 色分配 15 行：前 3 色各 3 行、其余 3 色各 2 行；每色颗数 90、90、90、60、60、60 颗，共 450 颗（每行 30 颗）/);
    expect('beads-fuse-pack-plan', '120,80,45,30,25,20,250,40,100,8', /^8 色需豆：130、87、49、33、27、22、270、44 颗；采购包数：2、1、1、1、1、1、3、1 包；合计 11 包 \/ 1100 颗，净需 610 颗，富余 490 颗/);

    /* 马赛克示例 */
    expect('beads-mosaic-square-count', '30,20,20,2,8', /^13 列 × 9 行，共 117 颗；含 8% 损耗需备 127 颗；覆盖 28\.4×19\.6 cm，未铺余量 16×4 mm，颗粒覆盖率 78%/);
    expect('beads-mosaic-sheet-count', '10,10,20,2,100,60', /^每张网片覆盖 21\.8×21\.8 cm；横向 5 张 × 纵向 3 张 = 15 张，满铺面积 0\.713 m²/);
    expect('beads-mosaic-border-count', '30,20,2,10,2', /^外框 25×16 格，边框每侧 1 格，中心 23×14 格；边框共 78 颗（外框 400 颗 − 中心 322 颗）/);
    expect('beads-mosaic-concentric', '15,11,2', /^由外向内各圈颗数：48、40 颗；2 圈共 88 颗，中心剩余 11×7 格（外框 15×11 格）/);
    expect('beads-mosaic-checker', '9,7,1', /^9×7=63 个色块，每块 1×1 颗：共 63 颗，A 色 32 颗、B 色 31 颗（相差 1 颗）/);
    expect('beads-mosaic-joint-area', '2,20,2,5', /^每 m² 约 2066\.12 颗；2 m² 理论约 4132\.23 颗，含 5% 损耗需备 4339 颗；颗粒覆盖率 82\.64%，缝面积 17\.36%（0\.347 m²）/);
    expect('beads-mosaic-round-count', '1,20,2,5', /^每 m² 约 2066\.12 颗；1 m² 理论约 2066\.12 颗，含 5% 损耗需备 2170 颗；圆粒覆盖率 64\.91%/);
    expect('beads-mosaic-hex-count', '1,20,2,5', /^每 m² 约 2385\.74 颗；1 m² 理论约 2385\.74 颗，含 5% 损耗需备 2506 颗；六角颗粒覆盖率 82\.64%/);
    expect('beads-mosaic-strip-count', '3,20,2,7', /^单行可排 136 颗，覆盖 299 cm，余 10 mm；含 7% 损耗需备 146 颗（总长 3 m）/);
    expect('beads-mosaic-cylinder-wrap', '20,30,20,2,8', /^展开 62\.83×30 cm（1884\.96 cm²），每行 28 颗 × 13 行 = 364 颗；含 8% 损耗需备 394 颗；纵向余 16 mm，颗粒覆盖率 77\.24%/);
    expect('beads-mosaic-step-count', '120,30,15,4,20,2,8', /^每级 54 列 ×（踏面 13 行 \+ 踢面 6 行）= 1026 颗；4 级共 4104 颗，含 8% 损耗需备 4433 颗；展开面积 2\.16 m²，颗粒覆盖率 76%/);
    expect('beads-mosaic-weight', '500,20,4,2.5,5', /^单颗体积 1\.6 cm³，单颗重 4 g；500 颗净重 2 kg，含 5% 损耗按 525 颗计共 2\.1 kg/);
    expect('beads-mosaic-ring-layout', '4,10,2,3', /^中心区约 8 颗；外圈各环：13、19、26 颗；合计 66 颗，拼花外径 11\.2 cm（中心圆 4 cm，环距 12 mm × 3 圈）/);

    /* 边界与中文报错 */
    expectThrow('beads-bracelet-count', '5,0,8,10', /扣头占用长度不能达到或超过设计手围/);
    expectThrow('beads-bracelet-count', '16,1.5,200,0', /主珠直径/);
    expectThrow('beads-bracelet-pattern', '30,8,4,4', /不足以排 1 个完整循环/);
    expectThrow('beads-necklace-sym', '20,20,2,6', /没有可用珠长/);
    expectThrow('beads-necklace-sym', '20,16,2,50', /不足 1 颗/);
    expect('beads-bracelet-adjust', '16,16.2,0,8', /^无需增减：/);
    expectThrow('beads-bracelet-adjust', '16,16,1.5,0', /单颗珠直径/);
    expectThrow('beads-stretch-cord', '16,31,2.5', /佩戴松量/);
    expectThrow('beads-knotted-thread', '30,8,1,30.5,1', /需要 4 个参数/);
    expectThrow('beads-strand-length', '8', /至少输入 2 颗/);
    expectThrow('beads-strand-length', '8,abc,6', /第 2 颗珠径不是有效数字/);
    expectThrow('beads-strand-length', Array(61).fill('8').join(','), /最多输入 60 颗/);
    expectThrow('beads-graduated-strand', '5,10,0.5,30', /不足以放下中心珠/);
    expectThrow('beads-bead-weight', '8,2.7,0', /数量/);
    expectThrow('beads-color-split', '100,50,30,30', /之和须为 100%/);
    expectThrow('beads-color-split', '0,50,30,20', /总颗数/);
    expectThrow('beads-loom-warp', '10,3,40.5,25', /必须是整数/);
    expectThrow('beads-rope-round', '2,3,40', /每圈不足 3 颗/);
    expectThrow('beads-tassel', '8,12,4,-1', /每条线头预留/);
    expectThrow('beads-earring-pairs', '7,10,10', /不足 1 对/);
    expectThrow('beads-hole-fit', '2,2,6', /串线直径须小于珠孔内径/);
    expectThrow('beads-hole-fit', '2,1.5,2', /珠子外径须大于珠孔内径/);
    expectThrow('beads-pegboard-count', '40,25.5,29,19', /图案高）必须是整数/);
    expectThrow('beads-pegboard-count', '0,25,29,19', /图案宽/);
    expectThrow('beads-pattern-count', 'ABC\nAB', /第 2 行有 2 格，与首行 3 格不一致/);
    expectThrow('beads-pattern-count', '...\n___', /没有可统计的豆子/);
    expectThrow('beads-pattern-count', '   ', /请输入字符图案/);
    expectThrow('beads-finished-size', '40,30,0', /单颗豆直径/);
    expectThrow('beads-pattern-scale', '50,20,1', /高度不足 1 格/);
    expectThrow('beads-pattern-scale', '5,500,1000', /超过 1000 格上限/);
    expectThrow('beads-repeat-unit', '200,10,30,1', /超过 5000 格上限/);
    expectThrow('beads-pegboard-minis', '29,19,30,5,1', /不足以放下 1 个/);
    expectThrow('beads-fuse-weight', '5,5,1.05,1000,101', /备损率/);
    expectThrow('beads-hex-pattern', '1,5', /每边豆数/);
    expectThrow('beads-hex-pattern', '3.5,5', /必须是整数/);
    expectThrow('beads-fuse-batch', '25,20,101,10,10', /填充率/);
    expectThrow('beads-stripe-plan', '30,10,11', /颜色数不能多于总行数/);
    expectThrow('beads-stripe-plan', '30,10,1', /颜色数/);
    expectThrow('beads-fuse-pack-plan', '120,80', /至少需要 3 个参数/);
    expectThrow('beads-fuse-pack-plan', Array(22).fill('10').join(',') + ',100,5', /最多支持 20 种颜色/);
    expectThrow('beads-fuse-pack-plan', '120,80,0,5', /每包颗数/);
    expectThrow('beads-mosaic-square-count', '5,5,60,2,5', /无法排布/);
    expectThrow('beads-mosaic-square-count', '30,20,20,2,-1', /损耗率/);
    expectThrow('beads-mosaic-sheet-count', '10,10,20,2,0,60', /需铺宽/);
    expectThrow('beads-mosaic-border-count', '1,1,0.2,300,0', /放不下一颗马赛克/);
    expectThrow('beads-mosaic-border-count', '30,20,0.5,10,2', /不足以排下 1 层/);
    expectThrow('beads-mosaic-border-count', '10,10,8,10,2', /边框过宽/);
    expectThrow('beads-mosaic-concentric', '10,10,5', /回字圈数最多 4 圈/);
    expectThrow('beads-mosaic-concentric', '10,10,0', /回字圈数/);
    expectThrow('beads-mosaic-checker', '10,7,0', /每个色块边长/);
    expectThrow('beads-mosaic-joint-area', '2,20,101,5', /缝宽/);
    expectThrow('beads-mosaic-round-count', '0,20,2,5', /铺贴面积/);
    expectThrow('beads-mosaic-hex-count', '1,20,2,5.5,1', /需要 4 个参数/);
    expectThrow('beads-mosaic-strip-count', '0.1,300,0,0', /不足以排 1 颗/);
    expectThrow('beads-mosaic-cylinder-wrap', '0.5,30,300,0,0', /不足以排 1 颗/);
    expectThrow('beads-mosaic-step-count', '120,5,15,4,300,0,0', /踏步深不足以排 1 行/);
    expectThrow('beads-mosaic-weight', '500,20,4,2.5,-1', /损耗率/);
    expectThrow('beads-mosaic-ring-layout', '0.5,200,100,3', /中心圆直径不足 1 颗/);
    expectThrow('beads-hole-fit', '', /输入不能为空/);

    var total = passed + failed;
    if (failed) {
      console.error('自测失败：' + failed + '/' + total);
      process.exitCode = 1;
    } else {
      console.log('beads.js 自测通过：' + passed + '/' + total);
    }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { tools: collected };
  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
