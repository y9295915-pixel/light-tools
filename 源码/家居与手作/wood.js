/* wood.js - 木作板材、家具柜体、榫接下料、封边与五金排布计算（20 项）
 * 依赖 calc.js 提供的全局 calc(id, cat, name, desc, sample, fn)，输入为逗号分隔的有限数字。
 * 全部注册到 life 分类并使用 wood- 前缀。仅计算下料尺寸、用量与孔位，不涉及结构承载、
 * 连接强度、抗倾覆、防火或安装安全；实际施工请结合材料、五金说明与工艺复核。
 *
 * 单位约定：
 *   长度、板厚、孔位用 mm（开料利用率、板重按参数标注另用 cm）；面积用 m²；
 *   密度 kg/m³；价格 元；封边条和封边胶按 m、g 计；件数、孔数、卷数等按要求取整。
 */
(function () {
  'use strict';

  const CAT = 'life';

  function finite(name, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(name + '必须是有限数字');
    return value;
  }

  function between(name, value, min, max) {
    finite(name, value);
    if (value < min || value > max) throw Error(name + '须在 ' + min + ' 至 ' + max + ' 之间');
    return value;
  }

  function integer(name, value, min, max) {
    finite(name, value);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw Error(name + '须为 ' + min + ' 至 ' + max + ' 的整数');
    }
    return value;
  }

  function percent(name, value) {
    return between(name, value, 0, 100);
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('计算结果无效');
    const rounded = Number(value.toFixed(digits == null ? 2 : digits));
    return String(rounded === 0 ? 0 : rounded);
  }

  // 向上取整，同时吸收浮点运算产生的极小误差（如 2.0000000000000004 仍记为 2）
  function up(value) {
    return Math.ceil(value - 1e-9);
  }

  function joinPositions(values, digits) {
    return values.map(value => fmt(value, digits)).join('、');
  }

  // 1. 开料利用率 = 零件总面积 ÷ 单张板材面积；仅按面积，不含排版、纹理方向与锯缝
  calc('wood-sheet-util', CAT, '板材开料利用率',
    '板材长 cm,板材宽 cm,零件长 cm,零件宽 cm,零件数 件（按面积估算，不含排版与锯缝）',
    '244,122,60,40,8', (sheetL, sheetW, partL, partW, count) => {
      between('板材长', sheetL, 1, 2000);
      between('板材宽', sheetW, 1, 2000);
      between('零件长', partL, 0.1, 2000);
      between('零件宽', partW, 0.1, 2000);
      integer('零件数', count, 1, 10000);
      const fits = (partL <= sheetL && partW <= sheetW) || (partL <= sheetW && partW <= sheetL);
      if (!fits) throw Error('零件尺寸超出板材（含旋转 90° 摆放）');
      const sheetArea = sheetL * sheetW;
      const partArea = partL * partW * count;
      if (partArea > sheetArea + 1e-9) throw Error('零件总面积超过单张板材面积，无法全部开出');
      return '利用率 ' + fmt(partArea / sheetArea * 100, 1) + '%，余料 ' +
        fmt((sheetArea - partArea) / 10000, 3) + ' m²（零件合计 ' + fmt(partArea / 10000, 3) + ' m²）';
    });

  // 2. 截断件数 = floor((原料长 − 两端修整 + 锯缝) ÷ (单件长 + 锯缝))，末件之后不再计锯缝
  calc('wood-cut-count', CAT, '条料等长截断件数',
    '原料长 mm,单件长 mm,锯缝宽 mm,两端修整合计 mm；求最多可切的整件数与余料',
    '2000,240,3,10', (raw, part, kerf, trim) => {
      between('原料长', raw, 1, 100000);
      between('单件长', part, 1, 100000);
      between('锯缝宽', kerf, 0, 50);
      between('两端修整合计', trim, 0, 500);
      const usable = raw - trim;
      if (usable < part) throw Error('原料扣除修整后不足单件长度，切不出 1 件');
      const count = Math.floor((usable + kerf) / (part + kerf) + 1e-9);
      const used = count * part + (count - 1) * kerf;
      const cuts = usable - used > 1e-8 ? count : count - 1;
      const rest = Math.max(0, usable - count * part - cuts * kerf);
      return '可切 ' + count + ' 件，余料 ' + fmt(rest, 2) + ' mm（已计 ' + cuts + ' 道锯缝）';
    });

  // 3. 单张板重 = 长 × 宽 × 厚 × 密度；长宽 cm，厚 mm，密度 kg/m³
  calc('wood-panel-mass', CAT, '单张板材重量',
    '板长 cm,板宽 cm,板厚 mm,密度 kg/m³；按体积 × 密度计算单张质量',
    '244,122,18,720', (len, width, thick, density) => {
      between('板长', len, 1, 2000);
      between('板宽', width, 1, 2000);
      between('板厚', thick, 0.1, 200);
      between('密度', density, 100, 1500);
      const volume = len * width * (thick / 10) / 1000000;
      return '单张重量 ' + fmt(volume * density, 2) + ' kg（体积 ' + fmt(volume, 5) + ' m³）';
    });

  // 4. 每平方米单价 = 每张价格 ÷ 单张面积；长宽 mm，面积 m²
  calc('wood-panel-price', CAT, '板材平米单价',
    '板材长 mm,板材宽 mm,每张价格 元；由单张面积折算每平方米价格',
    '2440,1220,260', (len, width, price) => {
      between('板材长', len, 10, 10000);
      between('板材宽', width, 10, 10000);
      between('每张价格', price, 0, 1000000);
      const area = len * width / 1000000;
      return '单张面积 ' + fmt(area, 4) + ' m²，折合 ' + fmt(price / area, 2) + ' 元/m²';
    });

  // 5. 柜体内空：侧板夹顶底、背板后置；内宽 = 外宽 − 2×侧板厚，内高 = 外高 − 2×顶底板厚，内深 = 外深 − 背板厚
  calc('wood-cabinet-inner', CAT, '柜体内空尺寸',
    '外宽 mm,外高 mm,外深 mm,侧板厚 mm,顶底板厚 mm,背板厚 mm；侧板夹顶底、背板后置',
    '800,2000,600,18,18,9', (outerW, outerH, outerD, sideT, topBottomT, backT) => {
      between('外宽', outerW, 100, 5000);
      between('外高', outerH, 100, 5000);
      between('外深', outerD, 50, 2000);
      between('侧板厚', sideT, 1, 100);
      between('顶底板厚', topBottomT, 1, 100);
      between('背板厚', backT, 1, 50);
      const innerW = outerW - 2 * sideT;
      const innerH = outerH - 2 * topBottomT;
      const innerD = outerD - backT;
      if (innerW <= 0) throw Error('外宽须大于两侧板厚之和');
      if (innerH <= 0) throw Error('外高须大于顶底板厚之和');
      if (innerD <= 0) throw Error('外深须大于背板厚');
      return '内空 宽×高×深 = ' + fmt(innerW, 2) + ' × ' + fmt(innerH, 2) + ' × ' + fmt(innerD, 2) + ' mm';
    });

  // 6. 柜体板件下料：侧板 2 块（外高 × 外深）、顶底板 2 块（净宽 × 外深）、背板 1 块（外宽 × 外高）
  calc('wood-cabinet-panels', CAT, '柜体板件下料尺寸',
    '外宽 mm,外高 mm,外深 mm,侧板厚 mm,顶底板厚 mm,背板厚 mm；侧板夹顶底、背板后置外钉',
    '800,2000,600,18,18,9', (outerW, outerH, outerD, sideT, topBottomT, backT) => {
      between('外宽', outerW, 100, 5000);
      between('外高', outerH, 100, 5000);
      between('外深', outerD, 50, 2000);
      between('侧板厚', sideT, 1, 100);
      between('顶底板厚', topBottomT, 1, 100);
      between('背板厚', backT, 1, 50);
      const innerW = outerW - 2 * sideT;
      if (innerW <= 0) throw Error('外宽须大于两侧板厚之和');
      return '侧板 2 块（高×深×厚）' + fmt(outerH, 2) + ' × ' + fmt(outerD, 2) + ' × ' + fmt(sideT, 2) +
        ' mm；顶/底板 2 块（宽×深×厚）' + fmt(innerW, 2) + ' × ' + fmt(outerD, 2) + ' × ' + fmt(topBottomT, 2) +
        ' mm；背板 1 块（宽×高×厚）' + fmt(outerW, 2) + ' × ' + fmt(outerH, 2) + ' × ' + fmt(backT, 2) + ' mm';
    });

  // 7. 抽屉内空：前后板与侧板同厚，底板占底部空间；内宽/内深各减 2×侧板厚，内高减底板厚
  calc('wood-drawer-inner', CAT, '抽屉内空尺寸',
    '抽屉外宽 mm,抽屉外深 mm,抽屉外高 mm,侧板厚 mm,底板厚 mm；前后板同厚，底板占底部空间',
    '450,400,150,15,9', (outerW, outerD, outerH, sideT, bottomT) => {
      between('抽屉外宽', outerW, 50, 3000);
      between('抽屉外深', outerD, 50, 2000);
      between('抽屉外高', outerH, 30, 1000);
      between('侧板厚', sideT, 1, 60);
      between('底板厚', bottomT, 1, 60);
      const innerW = outerW - 2 * sideT;
      const innerD = outerD - 2 * sideT;
      const innerH = outerH - bottomT;
      if (innerW <= 0) throw Error('抽屉外宽须大于两侧板厚之和');
      if (innerD <= 0) throw Error('抽屉外深须大于前后两块板厚之和（按与侧板同厚计）');
      if (innerH <= 0) throw Error('抽屉外高须大于底板厚');
      return '内空 宽×深×高 = ' + fmt(innerW, 2) + ' × ' + fmt(innerD, 2) + ' × ' + fmt(innerH, 2) + ' mm';
    });

  // 8. 层板净间距 = (内空高 − 层板数 × 层板厚) ÷ (层板数 + 1)
  calc('wood-shelf-gap', CAT, '层板净间距',
    '柜体内空高 mm,层板厚 mm,层板数 块；层板等距布置，求各格净高',
    '1964,18,3', (innerH, shelfT, count) => {
      between('柜体内空高', innerH, 50, 5000);
      between('层板厚', shelfT, 1, 100);
      integer('层板数', count, 1, 30);
      const free = innerH - count * shelfT;
      if (free <= 0) throw Error('层板占用高度超过柜体内空高，无法布置');
      return '净间距 ' + fmt(free / (count + 1), 2) + ' mm（共 ' + (count + 1) +
        ' 格；层板占用 ' + fmt(count * shelfT, 2) + ' mm）';
    });

  // 9. 对开门等宽门板：门宽 = (柜体外宽 + 2×每侧外扩 − 中间门缝) ÷ 2
  calc('wood-door-width', CAT, '对开门等宽门板',
    '柜体外宽 mm,每侧外扩 mm,中间门缝 mm；两扇等宽，不含门厚与门高',
    '800,0,3', (outerW, extend, gap) => {
      between('柜体外宽', outerW, 100, 5000);
      between('每侧外扩', extend, 0, 100);
      between('中间门缝', gap, 1, 20);
      const doorW = (outerW + 2 * extend - gap) / 2;
      if (doorW <= 0) throw Error('外扩与门缝组合不合理，计算出的门板宽度不大于 0');
      return '每扇门板宽 ' + fmt(doorW, 2) + ' mm（2 扇合计 ' + fmt(doorW * 2, 2) +
        ' mm，中缝 ' + fmt(gap, 2) + ' mm）';
    });

  // 10. 直榫榫头：榫宽 = 榫眼料宽 − 2×边距，榫长 = 榫眼料厚 + 外露，榫厚按输入
  calc('wood-tenon-cut', CAT, '直榫榫头下料',
    '榫眼料厚 mm,榫眼料宽 mm,榫头厚 mm,两侧边距 mm,榫头外露 mm；透榫，榫长 = 料厚 + 外露',
    '30,60,10,10,8', (stockT, stockW, tenonT, edge, expose) => {
      between('榫眼料厚', stockT, 5, 300);
      between('榫眼料宽', stockW, 10, 600);
      between('榫头厚', tenonT, 1, 150);
      between('两侧边距', edge, 1, 300);
      between('榫头外露', expose, 0, 100);
      if (tenonT > stockT - 2) throw Error('榫头厚须比榫眼料厚小至少 2 mm，以留出榫肩');
      if (2 * edge >= stockW) throw Error('两侧边距之和须小于榫眼料宽，否则没有榫头宽度');
      return '榫头 厚×宽×长 = ' + fmt(tenonT, 2) + ' × ' + fmt(stockW - 2 * edge, 2) + ' × ' +
        fmt(stockT + expose, 2) + ' mm（肩宽每侧 ' + fmt(edge, 2) + ' mm）';
    });

  // 11. 直榫榫眼：榫眼厚 = 榫头厚 + 2×单边间隙，榫眼宽 = 榫头宽 + 2×单边间隙，通榫深度 = 料厚
  calc('wood-mortise-cut', CAT, '直榫榫眼尺寸',
    '榫头厚 mm,榫头宽 mm,榫眼料厚 mm,单边配合间隙 mm；通榫，榫眼深 = 料厚',
    '10,40,30,0.1', (tenonT, tenonW, stockT, clearance) => {
      between('榫头厚', tenonT, 1, 150);
      between('榫头宽', tenonW, 1, 600);
      between('榫眼料厚', stockT, 5, 300);
      between('单边配合间隙', clearance, 0, 2);
      const mortiseT = tenonT + 2 * clearance;
      const mortiseW = tenonW + 2 * clearance;
      if (stockT - mortiseT < 4 - 1e-9) throw Error('榫眼厚度过大：单侧至少保留 2 mm 榫眼壁厚');
      return '榫眼 厚×宽×深 = ' + fmt(mortiseT, 2) + ' × ' + fmt(mortiseW, 2) + ' × ' + fmt(stockT, 2) +
        ' mm（通榫，单边间隙 ' + fmt(clearance, 2) + ' mm）';
    });

  // 12. 燕尾榫：单边斜量 = (榫尾宽 − 榫颈宽) ÷ 2，斜角 = atan(单边斜量 ÷ 板厚)
  calc('wood-dovetail-angle', CAT, '燕尾榫斜度',
    '板厚（榫深） mm,榫尾宽 mm,榫颈宽 mm；求单边斜量、斜度比与斜角',
    '20,24,12', (boardT, tailW, neckW) => {
      between('板厚', boardT, 5, 200);
      between('榫尾宽', tailW, 2, 500);
      between('榫颈宽', neckW, 2, 500);
      if (tailW <= neckW) throw Error('榫尾宽必须大于榫颈宽，否则没有燕尾斜度');
      const half = (tailW - neckW) / 2;
      const angle = Math.atan(half / boardT) * 180 / Math.PI;
      if (angle < 1 || angle > 45) throw Error('燕尾斜角须在 1° 至 45° 之间，请调整榫尾宽、榫颈宽或板厚');
      return '单边斜量 ' + fmt(half, 2) + ' mm，斜度 1 : ' + fmt(boardT / half, 2) +
        '，斜角 ' + fmt(angle, 1) + '°';
    });

  // 13. 圆榫等距排布：中心距 = (板宽 − 2×边距) ÷ (圆榫数 − 1)，首末孔中心距板边为边距
  calc('wood-dowel-layout', CAT, '圆榫排布钻孔位',
    '板宽 mm,两端边距 mm,圆榫直径 mm,圆榫数 个；边距为首末孔中心到板边距离，等距排布',
    '400,20,8,5', (boardW, edge, diameter, count) => {
      between('板宽', boardW, 30, 3000);
      between('两端边距', edge, 1, 500);
      between('圆榫直径', diameter, 3, 60);
      integer('圆榫数', count, 2, 30);
      if (edge < diameter) throw Error('两端边距须不小于圆榫直径，避免孔位过于靠近板边');
      const span = boardW - 2 * edge;
      if (span <= 0) throw Error('两端边距之和须小于板宽');
      const spacing = span / (count - 1);
      if (spacing < 2 * diameter - 1e-9) throw Error('圆榫中心间距须不小于圆榫直径的 2 倍，请减少数量或调整板宽/边距');
      const positions = [];
      for (let i = 0; i < count; i += 1) positions.push(edge + i * spacing);
      return '中心间距 ' + fmt(spacing, 2) + ' mm；孔位 ' + joinPositions(positions, 2) + ' mm（距板边）';
    });

  // 14. 四边封边净长 = 2×(板长 + 板宽)×板件数，再乘 (1 + 损耗率 ÷ 100)
  calc('wood-edge-length', CAT, '四边封边条长度',
    '板长 mm,板宽 mm,板件数 块,损耗率 %；每块四边封边，含损耗求封边条总长',
    '800,400,4,10', (panelL, panelW, count, loss) => {
      between('板长', panelL, 1, 5000);
      between('板宽', panelW, 1, 5000);
      integer('板件数', count, 1, 10000);
      percent('损耗率', loss);
      const net = 2 * (panelL + panelW) * count / 1000;
      return '需封边条 ' + fmt(net * (1 + loss / 100), 2) + ' m（净长 ' + fmt(net, 2) +
        ' m，已含 ' + fmt(loss, 2) + '% 损耗）';
    });

  // 15. 封边条卷数 = ceil(封边总长 × (1 + 损耗率 ÷ 100) ÷ 每卷长度)
  calc('wood-edge-rolls', CAT, '封边条卷数',
    '封边总长 m,每卷长度 m,损耗率 %；向上取整到整卷，并给出采购长度与余量',
    '86,50,8', (totalLen, rollLen, loss) => {
      between('封边总长', totalLen, 0.1, 100000);
      between('每卷长度', rollLen, 1, 500);
      percent('损耗率', loss);
      const need = totalLen * (1 + loss / 100);
      const rolls = up(need / rollLen);
      const bought = rolls * rollLen;
      return '需 ' + rolls + ' 卷（含 ' + fmt(loss, 2) + '% 损耗共 ' + fmt(need, 2) +
        ' m，采购 ' + fmt(bought, 2) + ' m，余 ' + fmt(Math.max(0, bought - need), 2) + ' m）';
    });

  // 16. 封边胶量 = 封边长度 × 每米涂胶量 × (1 + 损耗率 ÷ 100)
  calc('wood-edge-glue', CAT, '封边胶用量',
    '封边长度 m,每米涂胶量 g/m,损耗率 %；按封边线长度估算胶量',
    '12.5,30,10', (edgeLen, rate, loss) => {
      between('封边长度', edgeLen, 0.1, 100000);
      between('每米涂胶量', rate, 0.1, 200);
      percent('损耗率', loss);
      const grams = edgeLen * rate * (1 + loss / 100);
      return '需封边胶 ' + fmt(grams, 1) + ' g（' + fmt(grams / 1000, 4) + ' kg，已含 ' +
        fmt(loss, 2) + '% 损耗）';
    });

  // 17. 铰链数量：每扇区间数 = ceil((门高 − 2×端距) ÷ 最大间距)，铰链数 = 区间数 + 1（至少 2 个）
  calc('wood-hinge-layout', CAT, '柜门铰链排布',
    '门高 mm,门扇数 扇,上下端距 mm,最大铰链间距 mm；端距为铰链中心到门边距离，按等距给出每扇孔位',
    '720,2,80,500', (doorH, doors, endGap, maxGap) => {
      between('门高', doorH, 100, 2400);
      integer('门扇数', doors, 1, 20);
      between('上下端距', endGap, 20, 400);
      between('最大铰链间距', maxGap, 100, 1000);
      const run = doorH - 2 * endGap;
      if (run <= 0) throw Error('上下端距之和须小于门高');
      const intervals = Math.ceil(run / maxGap - 1e-9);
      const perDoor = intervals + 1;
      const spacing = run / intervals;
      const positions = [];
      for (let i = 0; i < perDoor; i += 1) positions.push(endGap + i * spacing);
      return '每扇 ' + perDoor + ' 个，共 ' + (perDoor * doors) + ' 个；实际间距 ' + fmt(spacing, 2) +
        ' mm；孔位（距门顶） ' + joinPositions(positions, 2) + ' mm';
    });

  // 18. 铰链杯孔：中心距侧边 = 杯孔边距 + 杯孔直径 ÷ 2，杯底剩余板厚 = 门板厚 − 杯孔深度
  calc('wood-hinge-cup', CAT, '铰链杯孔定位',
    '门板厚 mm,杯孔直径 mm,杯孔边距 mm,杯孔深度 mm；边距为杯孔边缘到门板侧边，求中心与杯底余厚',
    '18,35,5,13', (doorT, cupDia, cupEdge, cupDepth) => {
      between('门板厚', doorT, 10, 60);
      between('杯孔直径', cupDia, 20, 60);
      between('杯孔边距', cupEdge, 0.5, 30);
      between('杯孔深度', cupDepth, 5, 30);
      if (cupDepth > doorT - 1 + 1e-9) throw Error('杯孔过深：杯底须至少保留 1 mm 门板厚度');
      return '杯孔中心距门板侧边 ' + fmt(cupEdge + cupDia / 2, 2) + ' mm；杯底剩余板厚 ' +
        fmt(doorT - cupDepth, 2) + ' mm（杯孔边缘距侧边 ' + fmt(cupEdge, 2) + ' mm）';
    });

  // 19. 滑轨侧隙校核：单侧实际间隙 = (柜体内宽 − 抽屉外宽) ÷ 2，须不小于单侧预留间隙
  calc('wood-slide-fit', CAT, '抽屉滑轨侧隙校核',
    '柜体内宽 mm,抽屉外宽 mm,单侧预留间隙 mm；校核 (内宽 − 抽屉外宽) ÷ 2 是否满足预留',
    '500,486,5', (innerW, drawerW, needGap) => {
      between('柜体内宽', innerW, 50, 3000);
      between('抽屉外宽', drawerW, 30, 3000);
      between('单侧预留间隙', needGap, 0.5, 50);
      if (drawerW > innerW) throw Error('抽屉外宽超过柜体内宽');
      const actual = (innerW - drawerW) / 2;
      if (actual < needGap - 1e-9) {
        throw Error('单侧实际间隙仅 ' + fmt(actual, 2) + ' mm，小于预留的 ' + fmt(needGap, 2) + ' mm');
      }
      const diff = actual - needGap;
      const spare = Math.abs(diff) < 1e-9 ? 0 : diff;
      return '单侧实际间隙 ' + fmt(actual, 2) + ' mm，满足预留 ' + fmt(needGap, 2) +
        ' mm（富余 ' + fmt(spare, 2) + ' mm）；按预留反推抽屉最大外宽 ' +
        fmt(innerW - 2 * needGap, 2) + ' mm';
    });

  // 20. 层板销孔位：从首孔起按中心距递增，共 n 孔；首末孔中心距板边均至少 10 mm
  calc('wood-pin-holes', CAT, '层板销孔位排布',
    '首孔中心高 mm,孔间距 mm,孔数 个,柜体侧板高 mm；从下往上等距，中心距按输入，首末孔距板边至少 10 mm',
    '64,32,10,400', (firstH, pitch, count, boardH) => {
      between('首孔中心高', firstH, 10, 2000);
      between('孔间距', pitch, 8, 200);
      integer('孔数', count, 2, 50);
      between('柜体侧板高', boardH, 50, 3000);
      if (firstH > boardH - 10 + 1e-9) throw Error('首孔中心距侧板顶端不足 10 mm');
      const lastH = firstH + (count - 1) * pitch;
      if (lastH > boardH - 10 + 1e-9) {
        throw Error('末孔中心距侧板顶端不足 10 mm（末孔 ' + fmt(lastH, 2) +
          ' mm，侧板高 ' + fmt(boardH, 2) + ' mm）');
      }
      const positions = [];
      for (let i = 0; i < count; i += 1) positions.push(firstH + i * pitch);
      return '末孔中心高 ' + fmt(lastH, 2) + ' mm，距板顶 ' + fmt(Math.max(0, boardH - lastH), 2) +
        ' mm；孔位（距底端） ' + joinPositions(positions, 2) + ' mm';
    });
})();
