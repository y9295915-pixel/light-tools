/* textile.js - 裁缝布料、缝纫与编织用量计算（20 项）
 * 依赖全局 calc(id, cat, name, desc, sample, fn)，按 fn.length 解析英文/中文逗号分隔的有限数字。
 * 全部使用 sew- 前缀并注册到 life 分类；只做用量与排布算术，不含工艺或安全建议。
 *
 * 单位约定：
 *   布料尺寸、缝份、边距用 cm；布料幅宽用 cm；用布长度用 m（1 m = 100 cm）；
 *   面积用 m²（1 m² = 10000 cm²）；线长、橡筋用 cm 或 m；毛线用 g 与 m；
 *   百分数、倍数、密度（每 10 cm 针数/行数）按参数说明填写；件数、片数、针数、行数取整数。
 *   排料与拼布按直角排布、不旋转裁片、不计布边与缩水，除非另有说明。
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

  function range(name, x, min, max, unit) {
    finite(name, x);
    if (x < min || x > max) throw Error(name + '须在 ' + min + ' 到 ' + max + (unit || '') + ' 之间');
    return x;
  }

  function positiveInt(name, x) {
    finite(name, x);
    if (!Number.isSafeInteger(x) || x < 1) throw Error(name + '必须为正整数');
    return x;
  }

  function nonnegInt(name, x) {
    finite(name, x);
    if (!Number.isSafeInteger(x) || x < 0) throw Error(name + '必须为非负整数');
    return x;
  }

  function shrinkRate(name, x) {
    finite(name, x);
    if (x < 0 || x >= 100) throw Error(name + '须在 0% 到 100% 之间（不含 100%）');
    return x;
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }

  // 向上取整的比值，容忍浮点误差（例如 6.000000000000001 视为 6），极小比值仍进 1。
  function ceilRatio(a, b) {
    var q = a / b;
    var f = Math.floor(q);
    var tol = 1e-12 * Math.max(1, Math.abs(q));
    return Math.max(1, q - f <= tol ? f : f + 1);
  }

  function safeInt(name, x) {
    if (!Number.isSafeInteger(x)) throw Error(name + '过大，请检查输入');
    return x;
  }

  // 1. 裁片加缝份：每片裁片尺寸 = (成品长 + 2×缝份) × (成品宽 + 2×缝份)，总面积 = 单片面积 × 数量
  calc('sew-cut-piece', 'life', '裁片加缝份',
    '成品长 cm,成品宽 cm,单边缝份 cm,裁片数量 片',
    '60,40,1,2', function (len, wid, seam, count) {
      pos('成品长', len);
      pos('成品宽', wid);
      range('单边缝份', seam, 0, 10, ' cm');
      positiveInt('裁片数量', count);
      var cutL = len + 2 * seam;
      var cutW = wid + 2 * seam;
      var area = cutL * cutW * count / 10000;
      if (!isFinite(area)) throw Error('面积过大，请检查输入');
      return '每片 ' + fmt(cutL, 2) + ' × ' + fmt(cutW, 2) + ' cm，' + count + ' 片共 ' +
        fmt(area, 4) + ' m²（不含排料损耗）';
    });

  // 2. 排料用布长度：每行可排 floor(幅宽 ÷ 裁片宽) 片，行数 = ceil(数量 ÷ 每行片数)，用布长 = 行数 × 裁片长
  calc('sew-layout-length', 'life', '排料用布长度',
    '裁片长 cm,裁片宽 cm,裁片数量 片,布料幅宽 cm',
    '50,30,7,110', function (len, wid, count, width) {
      pos('裁片长', len);
      pos('裁片宽', wid);
      positiveInt('裁片数量', count);
      pos('布料幅宽', width);
      if (wid > width) throw Error('裁片宽不能大于布料幅宽（本工具不旋转裁片）');
      var perRow = Math.floor(width / wid + 1e-9);
      if (!Number.isSafeInteger(perRow)) throw Error('每行可排片数过大，请检查裁片宽与幅宽');
      var rows = safeInt('排料行数', ceilRatio(count, perRow));
      var need = rows * len / 100;
      if (!isFinite(need)) throw Error('用布长度过大，请检查输入');
      return '需布 ' + fmt(need, 2) + ' m（幅宽 ' + fmt(width, 2) + ' cm 每行 ' + perRow +
        ' 片，共 ' + rows + ' 行，裁片长沿布长方向）';
    });

  // 3. 缩水下料尺寸：下料长 = 成品长 ÷ (1 − 经向缩水率)，下料宽 = 成品宽 ÷ (1 − 纬向缩水率)
  calc('sew-shrinkage', 'life', '缩水下料尺寸',
    '成品长 cm,成品宽 cm,经向缩水率 %,纬向缩水率 %',
    '100,60,8,5', function (len, wid, shrinkL, shrinkW) {
      pos('成品长', len);
      pos('成品宽', wid);
      shrinkRate('经向缩水率', shrinkL);
      shrinkRate('纬向缩水率', shrinkW);
      var cutL = len / (1 - shrinkL / 100);
      var cutW = wid / (1 - shrinkW / 100);
      var area = cutL * cutW / 10000;
      if (!isFinite(cutL) || !isFinite(cutW) || !isFinite(area)) throw Error('下料尺寸过大，请检查缩水率');
      return '下料 ' + fmt(cutL, 2) + ' × ' + fmt(cutW, 2) + ' cm（下料面积 ' + fmt(area, 4) + ' m²）';
    });

  // 4. 斜裁包边条用布：需布长 = 包边总长 × 条宽 ÷ 幅宽 × (1 + 损耗率)
  calc('sew-binding', 'life', '斜裁包边条用布',
    '包边总长 cm,包边条宽 cm,布料幅宽 cm,损耗率 %（含斜裁角度损耗）',
    '800,4,110,15', function (total, strip, width, loss) {
      pos('包边总长', total);
      pos('包边条宽', strip);
      pos('布料幅宽', width);
      range('损耗率', loss, 0, 100, '%');
      if (strip > width) throw Error('包边条宽不能大于布料幅宽');
      var needCm = total * strip / width * (1 + loss / 100);
      if (!isFinite(needCm)) throw Error('用布长度过大，请检查输入');
      return '需布约 ' + fmt(needCm / 100, 3) + ' m（含 ' + fmt(loss, 2) + '% 损耗）';
    });

  // 5. 拼布片数：横向片数 = ceil(成品宽 ÷ 单片成品宽)，纵向片数 = ceil(成品高 ÷ 单片成品高)
  calc('sew-patchwork-count', 'life', '拼布片数',
    '成品宽 cm,成品高 cm,单片成品宽 cm,单片成品高 cm',
    '90,120,15,15', function (width, height, pieceW, pieceH) {
      pos('成品宽', width);
      pos('成品高', height);
      pos('单片成品宽', pieceW);
      pos('单片成品高', pieceH);
      var nx = ceilRatio(width, pieceW);
      var ny = ceilRatio(height, pieceH);
      var total = safeInt('拼布片数', nx * ny);
      return '共 ' + total + ' 片（横向 ' + nx + ' 片 × 纵向 ' + ny + ' 片，按成品尺寸计）';
    });

  // 6. 枕套用布量：前后两片，单片 = (枕芯长 + 2×缝份) × (枕芯宽 + 2×缝份)，总面积 = 单片 × 2 × 数量
  calc('sew-pillowcase', 'life', '枕套用布量',
    '枕芯长 cm,枕芯宽 cm,缝份 cm,数量 件',
    '48,74,1.5,2', function (len, wid, seam, count) {
      pos('枕芯长', len);
      pos('枕芯宽', wid);
      range('缝份', seam, 0, 10, ' cm');
      positiveInt('数量', count);
      var pieceL = len + 2 * seam;
      var pieceW = wid + 2 * seam;
      var area = pieceL * pieceW * 2 * count / 10000;
      if (!isFinite(area)) throw Error('用布面积过大，请检查输入');
      return '每件 2 片，单片 ' + fmt(pieceL, 2) + ' × ' + fmt(pieceW, 2) + ' cm；' +
        count + ' 件共 ' + fmt(area, 4) + ' m²';
    });

  // 7. 床笠用布尺寸：下料长 = 床垫长 + 2×(床垫厚 + 包边折入)，下料宽同理
  calc('sew-fitted-sheet', 'life', '床笠用布尺寸',
    '床垫长 cm,床垫宽 cm,床垫厚 cm,包边折入 cm',
    '200,150,25,15', function (len, wid, thick, tuck) {
      pos('床垫长', len);
      pos('床垫宽', wid);
      pos('床垫厚', thick);
      range('包边折入', tuck, 0, 50, ' cm');
      var cutL = len + 2 * (thick + tuck);
      var cutW = wid + 2 * (thick + tuck);
      if (!isFinite(cutL) || !isFinite(cutW)) throw Error('下料尺寸过大，请检查输入');
      return '下料 ' + fmt(cutL, 2) + ' × ' + fmt(cutW, 2) + ' cm（单层，面积 ' +
        fmt(cutL * cutW / 10000, 3) + ' m²）';
    });

  // 8. 抽褶需布长度：需布 = 成品长 × 抽褶倍数 + 2×两端缝份
  calc('sew-gather', 'life', '抽褶需布长度',
    '抽褶后成品长 cm,抽褶倍数 倍,两端缝份 cm',
    '60,2.5,1', function (len, factor, seam) {
      pos('抽褶后成品长', len);
      range('抽褶倍数', factor, 1, 5, ' 倍');
      nonneg('两端缝份', seam);
      var gathered = len * factor;
      var need = gathered + 2 * seam;
      if (!isFinite(need)) throw Error('用布长度过大，请检查输入');
      return '需布 ' + fmt(need, 2) + ' cm（抽褶部分 ' + fmt(gathered, 2) + ' cm + 两端缝份 ' +
        fmt(2 * seam, 2) + ' cm）';
    });

  // 9. 缝线用量：用线长度 = 缝线总长 × 耗线倍数 × 缝线道数（耗线倍数已含底线与成圈耗线）
  calc('sew-thread', 'life', '缝线用量',
    '缝线总长 cm,耗线倍数 倍（常规平缝约 2–5）,缝线道数 道',
    '120,2.5,4', function (len, factor, lines) {
      pos('缝线总长', len);
      range('耗线倍数', factor, 1, 20, ' 倍');
      positiveInt('缝线道数', lines);
      var need = len * factor * lines / 100;
      if (!isFinite(need)) throw Error('用线长度过大，请检查输入');
      return '需缝纫线 ' + fmt(need, 2) + ' m（已含底线与成圈耗线）';
    });

  // 10. 线轴可缝条数：条数 = floor(线轴净长 × 100 ÷ (单条缝线长 × 耗线倍数))
  calc('sew-spool', 'life', '线轴可缝条数',
    '线轴净长 m,单条缝线长 cm,耗线倍数 倍',
    '100,120,2.5', function (spool, len, factor) {
      pos('线轴净长', spool);
      pos('单条缝线长', len);
      range('耗线倍数', factor, 1, 20, ' 倍');
      var spoolCm = spool * 100;
      var perCm = len * factor;
      if (!isFinite(spoolCm) || !isFinite(perCm)) throw Error('数值过大，请检查输入');
      var count = Math.floor(spoolCm / perCm + 1e-9);
      if (!Number.isSafeInteger(count)) throw Error('可缝条数过大，请检查输入');
      var rest = Math.max(0, spoolCm - count * perCm);
      return count + ' 条（每条耗线 ' + fmt(perCm / 100, 3) + ' m，余线约 ' + fmt(rest, 1) + ' cm）';
    });

  // 11. 缝线针数：针数 ≈ 缝线长度 × 10 ÷ 针距（长度 cm、针距 mm），四舍五入
  calc('sew-stitch-count', 'life', '缝线针数',
    '缝线总长 cm,针距 mm',
    '30,2.5', function (len, stitch) {
      pos('缝线总长', len);
      range('针距', stitch, 0.5, 10, ' mm');
      var raw = len * 10 / stitch;
      if (!isFinite(raw)) throw Error('数值过大，请检查输入');
      var count = Math.round(raw);
      if (count < 1) throw Error('缝线长度相对针距过短，不足 1 针');
      safeInt('针数', count);
      return '约 ' + count + ' 针（每 cm ' + fmt(10 / stitch, 2) + ' 针，针距 ' + fmt(stitch, 2) + ' mm）';
    });

  // 12. 纽扣间距：间距 = (门襟长 − 2×两端边距) ÷ (纽扣数量 − 1)
  calc('sew-button', 'life', '纽扣间距',
    '门襟长 cm,纽扣数量 颗,两端边距 cm',
    '60,7,2.5', function (len, count, edge) {
      pos('门襟长', len);
      positiveInt('纽扣数量', count);
      if (count < 2) throw Error('纽扣数量须为不小于 2 的整数');
      nonneg('两端边距', edge);
      if (2 * edge >= len) throw Error('两端边距之和必须小于门襟长');
      var gap = (len - 2 * edge) / (count - 1);
      return '纽扣间距 ' + fmt(gap, 2) + ' cm（' + count + ' 颗，两端各留 ' + fmt(edge, 2) + ' cm）';
    });

  // 13. 松紧带下料：下料长 = 腰头成品周长 ÷ (1 + 橡筋拉伸率 ÷ 100) + 接头余量
  calc('sew-elastic', 'life', '松紧带下料',
    '腰头成品周长 cm,橡筋拉伸率 %,接头余量 cm',
    '72,15,2', function (circ, stretch, overlap) {
      pos('腰头成品周长', circ);
      range('橡筋拉伸率', stretch, 1, 100, '%');
      nonneg('接头余量', overlap);
      var natural = circ / (1 + stretch / 100);
      var cut = natural + overlap;
      if (!isFinite(cut)) throw Error('下料长度过大，请检查输入');
      return '松紧带下料 ' + fmt(cut, 2) + ' cm（净长 ' + fmt(natural, 2) + ' cm，另加接头余量 ' +
        fmt(overlap, 2) + ' cm）';
    });

  // 14. 编织起针数：起针数 = (围度 + 松量) × 每 10 cm 针数 ÷ 10，再向上取整到花型针数的倍数
  calc('sew-cast-on', 'life', '编织起针数',
    '围度 cm,松量 cm,每 10 cm 针数 针,花型针数倍数 倍',
    '90,6,22,4', function (girth, ease, gauge, multiple) {
      pos('围度', girth);
      nonneg('松量', ease);
      pos('每 10 cm 针数', gauge);
      positiveInt('花型针数倍数', multiple);
      var raw = (girth + ease) * gauge / 10;
      if (!isFinite(raw)) throw Error('数值过大，请检查输入');
      var stitches = ceilRatio(raw, multiple) * multiple;
      safeInt('起针数', stitches);
      return stitches + ' 针（设计围度 ' + fmt(girth + ease, 2) + ' cm，理论 ' + fmt(raw, 2) +
        ' 针，按 ' + multiple + ' 针倍数向上取整）';
    });

  // 15. 编织行数：行数 = 目标长度 × 每 10 cm 行数 ÷ 10，再向上取整到花型行数的倍数
  calc('sew-knit-rows', 'life', '编织行数',
    '目标长度 cm,每 10 cm 行数 行,花型行数倍数 倍',
    '35,28,2', function (len, gauge, multiple) {
      pos('目标长度', len);
      pos('每 10 cm 行数', gauge);
      positiveInt('花型行数倍数', multiple);
      var raw = len * gauge / 10;
      if (!isFinite(raw)) throw Error('数值过大，请检查输入');
      var rows = ceilRatio(raw, multiple) * multiple;
      safeInt('行数', rows);
      return rows + ' 行（理论 ' + fmt(raw, 2) + ' 行，按 ' + multiple + ' 行倍数向上取整）';
    });

  // 16. 织片成品尺寸：宽 = 起针数 × 10 ÷ 每 10 cm 针数，高 = 行数 × 10 ÷ 每 10 cm 行数
  calc('sew-swatch-size', 'life', '织片成品尺寸',
    '起针数 针,编织行数 行,每 10 cm 针数 针,每 10 cm 行数 行',
    '100,120,22,28', function (stitches, rows, stitchGauge, rowGauge) {
      positiveInt('起针数', stitches);
      positiveInt('编织行数', rows);
      pos('每 10 cm 针数', stitchGauge);
      pos('每 10 cm 行数', rowGauge);
      var width = stitches * 10 / stitchGauge;
      var height = rows * 10 / rowGauge;
      if (!isFinite(width) || !isFinite(height)) throw Error('数值过大，请检查输入');
      return '成品约 ' + fmt(width, 2) + ' × ' + fmt(height, 2) + ' cm';
    });

  // 17. 毛线用量估算：总重 = 单片宽 × 单片长 × 片数 ÷ 100 × 每 10 cm 见方用线克数
  calc('sew-yarn-weight', 'life', '毛线用量估算',
    '单片宽 cm,单片长 cm,片数 片,每 10 cm 见方用线 g',
    '50,60,2,18', function (wid, len, count, gram) {
      pos('单片宽', wid);
      pos('单片长', len);
      positiveInt('片数', count);
      pos('每 10 cm 见方用线', gram);
      var weight = wid * len * count * gram / 100;
      if (!isFinite(weight)) throw Error('用线量过大，请检查输入');
      return '约 ' + fmt(weight, 1) + ' g（' + fmt(weight / 1000, 3) + ' kg）';
    });

  // 18. 毛线团数：团数 = ceil(总用线量 ÷ 每团净重)，总长 = 团数 × 每团长度
  calc('sew-yarn-balls', 'life', '毛线团数',
    '总用线量 g,每团净重 g,每团长度 m',
    '1080,50,110', function (total, ballWeight, ballLen) {
      pos('总用线量', total);
      pos('每团净重', ballWeight);
      pos('每团长度', ballLen);
      var balls = safeInt('毛线团数', ceilRatio(total, ballWeight));
      var bought = balls * ballWeight;
      var length = balls * ballLen;
      if (!isFinite(bought) || !isFinite(length)) throw Error('数值过大，请检查输入');
      return balls + ' 团（总长约 ' + fmt(length, 1) + ' m，共 ' + fmt(bought, 1) + ' g，富余 ' +
        fmt(Math.max(0, bought - total), 1) + ' g）';
    });

  // 19. 编织减针分配：把需减针数尽量均匀分布到给定行数中，每行减 1 针
  calc('sew-decrease', 'life', '编织减针分配',
    '需减针数 针,可分布行数 行',
    '12,30', function (decreases, rows) {
      positiveInt('需减针数', decreases);
      positiveInt('可分布行数', rows);
      if (decreases > rows) throw Error('可分布行数不能少于需减针数（每行最多减 1 针）');
      var base = Math.floor(rows / decreases);
      var extra = rows % decreases;
      var rest = decreases - extra;
      if (extra === 0) {
        return '每 ' + base + ' 行减 1 针，共 ' + decreases + ' 次（共 ' + rows + ' 行）';
      }
      return '每 ' + (base + 1) + ' 行减 1 针（' + extra + ' 次），其余每 ' + base + ' 行减 1 针（' +
        rest + ' 次），共 ' + rows + ' 行';
    });

  // 20. 圆形钩织针数：第 n 圈针数 = 起始针数 + (n − 1) × 每圈加针数
  calc('sew-crochet-round', 'life', '圆形钩织针数',
    '起始针数 针,每圈加针数 针,目标圈数 圈',
    '6,6,5', function (start, inc, target) {
      positiveInt('起始针数', start);
      nonnegInt('每圈加针数', inc);
      positiveInt('目标圈数', target);
      var total = start + (target - 1) * inc;
      safeInt('针数', total);
      return '第 ' + target + ' 圈共 ' + total + ' 针（起始 ' + start + ' 针，' +
        (inc > 0 ? '每圈加 ' + inc + ' 针' : '每圈不加针') + '）';
    });
})();
