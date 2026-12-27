/* filament.js — FDM 3D 打印实用计算（20 项，cat=eng，id=fdm-*）
 * 依赖 calc.js 的全局 calc(id, 分类, 名称, 参数说明, 示例, fn)，输入为逗号分隔的有限数字。
 * 覆盖耗材用量、线轴与成本，层高、切片、流量与时长，模型缩放、热床适配与装配补偿。
 * 单位约定：长度/线径/层高/线宽 mm，体积 cm³，质量 g，流量 mm³/s，速度 mm/s；
 * 时间按各参数说明（min、s、h），百分比输入按 % 数值填写，温度不涉及。
 * 直接运行 node filament.js 执行内置自测，不依赖 calc.js。
 */
(function (root) {
  'use strict';

  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const CAT = 'eng';
  const calc = (id, cat, name, desc, sample, fn) => {
    if (isMain) {
      entries.push({ id, cat, name, desc, sample, fn });
    } else {
      if (typeof root.calc !== 'function') throw Error('缺少全局 calc 注册函数');
      root.calc(id, cat, name, desc, sample, fn);
    }
  };

  function fin(v, label, min, max) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error(label + '必须是有限数字');
    if (v < min || v > max) throw Error(label + '须在 ' + min + '~' + max + ' 之间');
    return v;
  }

  function integer(v, label, min, max) {
    if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw Error(label + '必须是整数');
    if (v < min || v > max) throw Error(label + '须在 ' + min + '~' + max + ' 之间');
    return v;
  }

  function fmt(v, digits) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error('计算结果超出可计算范围');
    const d = digits === undefined ? 2 : digits;
    const r = Number(v.toFixed(d));
    return String(Object.is(r, -0) ? 0 : r);
  }

  // 吸收浮点误差的向上取整，避免 2.0000000000000004 被计为 3
  const up = v => Math.ceil(v - 1e-9);

  /* ---------- 1. 耗材重量估算：体积(cm³) = π(d/2)²(mm²) × 长度(m) ---------- */
  calc('fdm-filament-mass', CAT, '耗材重量估算',
    '线径 mm,耗材长度 m,材料密度 g/cm³；按圆柱体积估算净重',
    '1.75,10,1.24', (dia, len, density) => {
      fin(dia, '线径', 1, 5);
      fin(len, '耗材长度', 0.1, 100000);
      fin(density, '材料密度', 0.8, 3);
      const vol = Math.PI * dia * dia / 4 * len;
      const mass = vol * density;
      return '耗材体积 ' + fmt(vol, 2) + ' cm³，净重约 ' + fmt(mass, 2) + ' g（' + fmt(mass / 1000, 3) + ' kg）';
    });

  /* ---------- 2. 按重量反算耗材长度 ---------- */
  calc('fdm-filament-length', CAT, '按重量算耗材长度',
    '耗材重量 g,线径 mm,材料密度 g/cm³；按重量反算耗材长度',
    '1000,1.75,1.24', (mass, dia, density) => {
      fin(mass, '耗材重量', 1, 100000);
      fin(dia, '线径', 1, 5);
      fin(density, '材料密度', 0.8, 3);
      const vol = mass / density;
      const len = vol / (Math.PI * dia * dia / 4);
      return '耗材长度约 ' + fmt(len, 1) + ' m（体积 ' + fmt(vol, 1) + ' cm³，重 ' + fmt(mass, 1) + ' g）';
    });

  /* ---------- 3. 线轴余料估算：余重 = 毛重 − 空轴重 ---------- */
  calc('fdm-spool-remaining', CAT, '线轴余料估算',
    '空轴重 g,带料毛重 g,线径 mm,材料密度 g/cm³；称重求余料净重与长度',
    '220,720,1.75,1.24', (empty, gross, dia, density) => {
      fin(empty, '空轴重', 1, 5000);
      fin(gross, '带料毛重', 1, 20000);
      fin(dia, '线径', 1, 5);
      fin(density, '材料密度', 0.8, 3);
      if (gross <= empty) throw Error('带料毛重必须大于空轴重');
      const net = gross - empty;
      if (net > 10000) throw Error('余料净重超过 10000 g，请检查称重');
      const len = net / density / (Math.PI * dia * dia / 4);
      return '余料净重 ' + fmt(net, 1) + ' g，约 ' + fmt(len, 1) + ' m（毛重 ' + fmt(gross, 1) +
        ' − 空轴 ' + fmt(empty, 1) + ' g）';
    });

  /* ---------- 4. 线轴需求：总需求 = 单件净耗 × 件数 × (1 + 损耗率) ---------- */
  calc('fdm-spool-plan', CAT, '打印线轴需求',
    '单件净耗 g,打印件数 件,每轴净重 g,损耗率 %；估算总需求与整轴采购数',
    '85,12,1000,10', (per, count, spoolNet, loss) => {
      fin(per, '单件净耗', 0.1, 100000);
      integer(count, '打印件数', 1, 100000);
      fin(spoolNet, '每轴净重', 50, 100000);
      fin(loss, '损耗率', 0, 100);
      const total = per * count;
      const need = total * (1 + loss / 100);
      const spools = up(need / spoolNet);
      const bought = spools * spoolNet;
      if (bought > 1e7) throw Error('采购量超过 10000 kg，超出可计算上限');
      return '净耗 ' + fmt(total, 1) + ' g，含 ' + fmt(loss, 1) + '% 损耗需 ' + fmt(need, 1) +
        ' g → 至少 ' + spools + ' 轴（' + fmt(bought, 1) + ' g），预计余 ' +
        fmt(Math.max(0, bought - need), 1) + ' g';
    });

  /* ---------- 5. 打印成本：仅耗材费与电费 ---------- */
  calc('fdm-print-cost', CAT, '打印成本估算',
    '耗材用量 g,耗材单价 元/kg,打印时长 h,平均功率 W,电价 元/kWh；仅估算耗材费与电费',
    '85,120,6.5,120,0.6', (mass, price, hours, power, elec) => {
      fin(mass, '耗材用量', 0.1, 100000);
      fin(price, '耗材单价', 1, 10000);
      fin(hours, '打印时长', 0.01, 1000);
      fin(power, '平均功率', 1, 5000);
      fin(elec, '电价', 0.01, 10);
      const material = mass / 1000 * price;
      const energy = hours * power / 1000;
      const powerCost = energy * elec;
      const total = material + powerCost;
      return '耗材费 ' + fmt(material, 2) + ' 元 + 电费 ' + fmt(powerCost, 2) + ' 元（' +
        fmt(energy, 3) + ' kWh）≈ ' + fmt(total, 2) + ' 元（不含设备折旧与人工）';
    });

  /* ---------- 6. 层高与喷嘴匹配：合理范围 25%~75% 喷嘴直径 ---------- */
  calc('fdm-layer-height', CAT, '层高与喷嘴校核',
    '喷嘴直径 mm,层高 mm；校核层高是否在喷嘴直径的 25%~75%',
    '0.4,0.2', (nozzle, layer) => {
      fin(nozzle, '喷嘴直径', 0.1, 2);
      fin(layer, '层高', 0.01, 2);
      const lo = nozzle * 0.25;
      const hi = nozzle * 0.75;
      if (layer < lo - 1e-12 || layer > hi + 1e-12) {
        throw Error('层高 ' + fmt(layer, 3) + ' mm 不在喷嘴 ' + fmt(nozzle, 2) +
          ' mm 的合理范围 ' + fmt(lo, 3) + '~' + fmt(hi, 3) + ' mm（25%~75%）内');
      }
      return '层高为喷嘴直径的 ' + fmt(layer / nozzle * 100, 1) + '%，合理范围 ' +
        fmt(lo, 3) + '~' + fmt(hi, 3) + ' mm（占喷嘴 25%~75%），匹配良好';
    });

  /* ---------- 7. 总层数：ceil(模型高度 ÷ 层高) ---------- */
  calc('fdm-layer-count', CAT, '模型总层数',
    '模型高度 mm,层高 mm；向上取整求总层数，并给出末层厚度',
    '42.1,0.2', (height, layer) => {
      fin(height, '模型高度', 0.1, 10000);
      fin(layer, '层高', 0.01, 2);
      const layers = Math.ceil(height / layer - 1e-9);
      let last = height - (layers - 1) * layer;
      if (Math.abs(last - layer) < 1e-7) last = layer;
      return '共 ' + layers + ' 层，末层厚 ' + fmt(last, 3) + ' mm（' + fmt(height, 3) +
        ' mm ÷ ' + fmt(layer, 3) + ' mm 向上取整）';
    });

  /* ---------- 8. 分层打印时长：首层 + 其余层 × 每层耗时 ---------- */
  calc('fdm-layer-time', CAT, '分层打印时长',
    '总层数 层,首层耗时 min,其余每层平均耗时 min；估算分层纯打印时长',
    '210,3,4.5', (layers, first, each) => {
      integer(layers, '总层数', 1, 1000000);
      fin(first, '首层耗时', 0.1, 1440);
      fin(each, '其余每层平均耗时', 0.1, 1440);
      const mins = first + (layers - 1) * each;
      return '总时长约 ' + fmt(mins / 60, 2) + ' h（' + fmt(mins, 1) + ' min = 首层 ' +
        fmt(first, 1) + ' min + ' + (layers - 1) + ' 层 × ' + fmt(each, 2) + ' min）';
    });

  /* ---------- 9. 挤出流量校准：新流量 = 当前流量 × 设定长度 ÷ 实测长度 ---------- */
  calc('fdm-flow-calibration', CAT, '挤出流量校准',
    '设定挤出长度 mm,实测挤出长度 mm,当前流量 %；按实测比例给出修正流量',
    '100,92,100', (want, got, current) => {
      fin(want, '设定挤出长度', 1, 1000);
      fin(got, '实测挤出长度', 0.1, 2000);
      fin(current, '当前流量', 50, 150);
      const k = want / got;
      const flow = current * k;
      if (flow < 50 - 1e-9 || flow > 200 + 1e-9) {
        throw Error('修正后流量 ' + fmt(flow, 1) + '% 超出 50%~200%，请检查输入');
      }
      const note = Math.abs(got - want) < 1e-9 ? '实测一致' : (got < want ? '实测偏少，需增流' : '实测偏多，需减流');
      return '推荐流量 ' + fmt(flow, 1) + '%（修正系数 ×' + fmt(k, 3) + '；当前 ' +
        fmt(current, 1) + '%，' + note + '）';
    });

  /* ---------- 10. 体积流量校核：层高 × 线宽 × 速度 ---------- */
  calc('fdm-volumetric-flow', CAT, '体积流量校核',
    '层高 mm,线宽 mm,打印速度 mm/s,热端最大体积流量 mm³/s；校核所需体积流量',
    '0.2,0.45,120,15', (layer, width, speed, maxFlow) => {
      fin(layer, '层高', 0.02, 1);
      fin(width, '线宽', 0.1, 2);
      fin(speed, '打印速度', 1, 1000);
      fin(maxFlow, '热端最大体积流量', 0.5, 100);
      const flow = layer * width * speed;
      const pct = flow / maxFlow * 100;
      if (flow > maxFlow + 1e-9) {
        throw Error('所需体积流量 ' + fmt(flow, 2) + ' mm³/s 超过热端上限 ' + fmt(maxFlow, 2) +
          ' mm³/s（' + fmt(pct, 1) + '%），请降速、减层高或换喷嘴');
      }
      return '所需体积流量 ' + fmt(flow, 2) + ' mm³/s，占上限 ' + fmt(maxFlow, 2) +
        ' mm³/s 的 ' + fmt(pct, 1) + '%，余量 ' + fmt(100 - pct, 1) + '%';
    });

  /* ---------- 11. 纯挤出时间：耗材体积 ÷ 平均体积流量 ---------- */
  calc('fdm-extrusion-time', CAT, '纯挤出时间估算',
    '线径 mm,耗材长度 m,平均体积流量 mm³/s；按耗材体积估算纯挤出时间',
    '1.75,50,8', (dia, len, flow) => {
      fin(dia, '线径', 1, 5);
      fin(len, '耗材长度', 0.1, 100000);
      fin(flow, '平均体积流量', 0.1, 100);
      const vol = Math.PI * dia * dia / 4 * len * 1000;
      const mins = vol / flow / 60;
      return '纯挤出时间约 ' + fmt(mins / 60, 2) + ' h（' + fmt(mins, 2) +
        ' min；耗材体积 ' + fmt(vol / 1000, 2) + ' cm³）';
    });

  /* ---------- 12. 外壳圈数：ceil(目标壁厚 ÷ 线宽)，至少 1 圈 ---------- */
  calc('fdm-wall-loops', CAT, '外壳圈数与壁厚',
    '目标壁厚 mm,挤出线宽 mm；向上取整求外壳圈数、实际壁厚与偏差',
    '1.2,0.42', (target, width) => {
      fin(target, '目标壁厚', 0.1, 20);
      fin(width, '挤出线宽', 0.1, 2);
      const loops = Math.max(1, up(target / width));
      const actual = loops * width;
      const diff = actual - target;
      const note = Math.abs(diff) < 1e-9 ? '与目标一致' : (diff > 0 ? '偏厚 ' : '偏薄 ') + fmt(Math.abs(diff), 2) + ' mm';
      return '需 ' + loops + ' 圈，实际壁厚 ' + fmt(actual, 2) + ' mm（' + note + '）';
    });

  /* ---------- 13. 填充线间距：线宽 ÷ 填充率 ---------- */
  calc('fdm-infill-spacing', CAT, '填充线间距',
    '挤出线宽 mm,填充率 %；按 线宽÷填充率 估算填充线间距',
    '0.4,20', (width, infill) => {
      fin(width, '挤出线宽', 0.1, 2);
      fin(infill, '填充率', 1, 100);
      return '填充线间距约 ' + fmt(width * 100 / infill, 2) + ' mm（线宽 ' + fmt(width, 2) +
        ' mm，填充率 ' + fmt(infill, 1) + '%）';
    });

  /* ---------- 14. 最小层时间限速：新速度 = 原速度 × 当前每层耗时 ÷ 目标最短层时间 ---------- */
  calc('fdm-min-layer-time', CAT, '最小层时间限速',
    '当前速度 mm/s,当前每层耗时 s,目标最短层时间 s；按时间反比给出冷却限速',
    '100,4,8', (speed, current, target) => {
      fin(speed, '当前速度', 1, 1000);
      fin(current, '当前每层耗时', 0.1, 3600);
      fin(target, '目标最短层时间', 0.1, 3600);
      if (current >= target - 1e-9) {
        return '当前每层 ' + fmt(current, 2) + ' s 已不短于目标 ' + fmt(target, 2) +
          ' s，无需限速，可保持 ' + fmt(speed, 2) + ' mm/s';
      }
      const cap = speed * current / target;
      return '建议限速至约 ' + fmt(cap, 2) + ' mm/s（原速 ' + fmt(speed, 2) + ' mm/s 的 ' +
        fmt(cap / speed * 100, 1) + '%，当前每层 ' + fmt(current, 2) + ' s → 目标 ' + fmt(target, 2) + ' s）';
    });

  /* ---------- 15. 等比缩放尺寸：各轴 × 比例，体积倍数 = 比例³ ---------- */
  calc('fdm-scale-size', CAT, '模型等比缩放尺寸',
    '原长 mm,原宽 mm,原高 mm,缩放比例 %；求等比缩放后尺寸与体积倍数',
    '100,60,40,150', (L, W, H, pct) => {
      fin(L, '原长', 0.1, 10000);
      fin(W, '原宽', 0.1, 10000);
      fin(H, '原高', 0.1, 10000);
      fin(pct, '缩放比例', 1, 1000);
      const k = pct / 100;
      return '缩放后 ' + fmt(L * k, 2) + '×' + fmt(W * k, 2) + '×' + fmt(H * k, 2) + ' mm（比例 ' +
        fmt(pct, 1) + '%，体积为原来的 ' + fmt(k * k * k, 3) + ' 倍）';
    });

  /* ---------- 16. 缩放后耗材重量：重量随体积按比例³变化 ---------- */
  calc('fdm-scale-weight', CAT, '缩放后耗材重量',
    '原模型耗材重量 g,缩放比例 %；按体积三次方估算缩放后耗材',
    '85,150', (weight, pct) => {
      fin(weight, '原模型耗材重量', 0.1, 100000);
      fin(pct, '缩放比例', 1, 1000);
      const k = pct / 100;
      const factor = k * k * k;
      const scaled = weight * factor;
      if (scaled > 1e8) throw Error('缩放后耗材重量超出可计算上限');
      return '缩放后耗材约 ' + fmt(scaled, 2) + ' g（原 ' + fmt(weight, 2) + ' g × ' + fmt(k, 3) +
        '³，为原来的 ' + fmt(factor, 3) + ' 倍；不含支撑与损耗）';
    });

  /* ---------- 17. 热床空间适配：允许水平旋转 90°，取三轴允许比例的最小值 ---------- */
  calc('fdm-fit-volume', CAT, '热床最大缩放比例',
    '模型长 mm,模型宽 mm,模型高 mm,热床长 mm,热床宽 mm,热床高 mm；求最大等比缩放比例（允许水平旋转 90°）',
    '200,100,80,220,220,250', (L, W, H, bedL, bedW, bedH) => {
      fin(L, '模型长', 0.1, 10000);
      fin(W, '模型宽', 0.1, 10000);
      fin(H, '模型高', 0.1, 10000);
      fin(bedL, '热床长', 1, 10000);
      fin(bedW, '热床宽', 1, 10000);
      fin(bedH, '热床高', 1, 10000);
      const k1 = Math.min(bedL / L, bedW / W);
      const k2 = Math.min(bedL / W, bedW / L);
      const kxy = Math.max(k1, k2);
      const kz = bedH / H;
      const k = Math.min(kxy, kz);
      const limit = kz < kxy - 1e-12 ? '受热床高度限制'
        : '受热床平面限制' + (k2 > k1 + 1e-12 ? '，摆放时水平旋转 90°' : '');
      return '最大等比缩放 ' + fmt(k * 100, 1) + '%（' + limit + '）；缩放后尺寸 ' +
        fmt(L * k, 2) + '×' + fmt(W * k, 2) + '×' + fmt(H * k, 2) + ' mm';
    });

  /* ---------- 18. 收缩补偿：建模尺寸 = 目标尺寸 ÷ (1 − 收缩率) ---------- */
  calc('fdm-shrink-compensation', CAT, '收缩补偿建模尺寸',
    '目标成品尺寸 mm,材料收缩率 %；按 目标÷(1−收缩率) 求建模尺寸',
    '100,2', (target, shrink) => {
      fin(target, '目标成品尺寸', 0.1, 10000);
      fin(shrink, '材料收缩率', 0, 50);
      const model = target / (1 - shrink / 100);
      return '建模尺寸应设为 ' + fmt(model, 2) + ' mm（放大 ' + fmt((model / target - 1) * 100, 2) +
        '%；目标 ' + fmt(target, 2) + ' mm，线收缩率 ' + fmt(shrink, 2) + '%）';
    });

  /* ---------- 19. 装配孔径：孔径 = 轴径 + 2 × 单边间隙 ---------- */
  calc('fdm-clearance-hole', CAT, '配合孔径补偿',
    '轴径 mm,单边配合间隙 mm；求装配孔径（轴径+双边间隙）',
    '8,0.2', (shaft, gap) => {
      fin(shaft, '轴径', 0.1, 1000);
      fin(gap, '单边配合间隙', 0, 5);
      const hole = shaft + 2 * gap;
      return '装配孔径应设为 ' + fmt(hole, 2) + ' mm（轴径 ' + fmt(shaft, 2) + ' mm + 双边间隙 ' +
        fmt(2 * gap, 2) + ' mm，单边 ' + fmt(gap, 2) + ' mm）';
    });

  /* ---------- 20. Brim 后占地：长宽各加 2 × Brim 宽度，单模型估算 ---------- */
  calc('fdm-brim-footprint', CAT, 'Brim 后占地尺寸',
    '模型底面长 mm,模型底面宽 mm,裙边宽度 mm；求单模型加 Brim 后占地尺寸与面积',
    '100,80,8', (L, W, brim) => {
      fin(L, '模型底面长', 1, 10000);
      fin(W, '模型底面宽', 1, 10000);
      fin(brim, '裙边宽度', 0, 50);
      const pl = L + 2 * brim;
      const pw = W + 2 * brim;
      const area = pl * pw / 100;
      return '加 Brim 后占地 ' + fmt(pl, 2) + '×' + fmt(pw, 2) + ' mm，面积 ' + fmt(area, 2) +
        ' cm²（' + fmt(area / 10000, 4) + ' m²，Brim 每边 ' + fmt(brim, 2) + ' mm）';
    });

  /* ---------- Node 自测：node filament.js ---------- */
  function selfTest() {
    const fail = m => { throw Error(m); };
    const ids = entries.map(e => e.id);
    const names = entries.map(e => e.name);
    if (entries.length !== 20) fail('应注册 20 个工具，实际 ' + entries.length + ' 个');
    if (new Set(ids).size !== 20) fail('工具 id 存在重复');
    if (new Set(names).size !== 20) fail('工具名称存在重复');
    for (const e of entries) {
      if (!/^fdm-[a-z0-9-]+$/.test(e.id)) fail('id 须以 fdm- 开头：' + e.id);
      if (e.cat !== CAT) fail(e.id + ' 分类应为 ' + CAT);
      if (typeof e.fn !== 'function') fail(e.id + ' 缺少计算函数');
      if (!e.desc || !/mm|cm|kg|kWh|g|%|s|min|h/.test(e.desc)) fail(e.id + ' 参数说明缺少单位');
      if (String(e.sample).split(/[,，]/).length !== e.fn.length) fail(e.id + ' 示例参数个数与 fn.length 不符');
    }

    const byId = new Map(entries.map(e => [e.id, e]));
    // 与 calc.js 相同的逗号解析与结果兜底，按 fn.length 校验参数个数
    function run(id, input) {
      const e = byId.get(id);
      if (!e) fail('未注册工具：' + id);
      const args = String(input).split(/[,，]/);
      if (args.length !== e.fn.length) fail('请按顺序输入 ' + e.fn.length + ' 个数值，用逗号分隔');
      const values = args.map((s, i) => {
        const token = s.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
          fail('第 ' + (i + 1) + ' 项不是有效数字');
        }
        return +token;
      });
      const result = e.fn(...values);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) fail('计算超出范围，请检查输入');
      return String(result);
    }

    let passed = 0;
    let failed = 0;
    function ok(cond, msg) {
      if (cond) passed += 1;
      else { failed += 1; console.error('失败：' + msg); }
    }
    function eq(id, input, expected) {
      try {
        const actual = run(id, input);
        ok(actual === expected, id + '("' + input + '") 期望「' + expected + '」，实际「' + actual + '」');
      } catch (e) {
        failed += 1;
        console.error('失败：' + id + '("' + input + '") 意外抛错 ' + e.message);
      }
    }
    function throws(id, input, pattern) {
      try {
        const out = run(id, input);
        failed += 1;
        console.error('失败：' + id + '("' + input + '") 应抛错却返回「' + out + '」');
      } catch (e) {
        ok(e instanceof Error && pattern.test(e.message), id + '("' + input + '") 错误信息不符合 ' + pattern + '：' + (e && e.message));
      }
    }
    function badDirect(id, args, pattern) {
      try {
        byId.get(id).fn(...args);
        failed += 1;
        console.error('失败：' + id + ' 直接传入非法参数应抛错：' + args.join(','));
      } catch (e) {
        ok(e instanceof Error && pattern.test(e.message), id + ' 直接传参错误信息不符合 ' + pattern + '：' + (e && e.message));
      }
    }

    /* 20 个工具示例的精确输出 */
    eq('fdm-filament-mass', '1.75,10,1.24', '耗材体积 24.05 cm³，净重约 29.83 g（0.03 kg）');
    eq('fdm-filament-length', '1000,1.75,1.24', '耗材长度约 335.3 m（体积 806.5 cm³，重 1000 g）');
    eq('fdm-spool-remaining', '220,720,1.75,1.24', '余料净重 500 g，约 167.6 m（毛重 720 − 空轴 220 g）');
    eq('fdm-spool-plan', '85,12,1000,10', '净耗 1020 g，含 10% 损耗需 1122 g → 至少 2 轴（2000 g），预计余 878 g');
    eq('fdm-print-cost', '85,120,6.5,120,0.6', '耗材费 10.2 元 + 电费 0.47 元（0.78 kWh）≈ 10.67 元（不含设备折旧与人工）');
    eq('fdm-layer-height', '0.4,0.2', '层高为喷嘴直径的 50%，合理范围 0.1~0.3 mm（占喷嘴 25%~75%），匹配良好');
    eq('fdm-layer-count', '42.1,0.2', '共 211 层，末层厚 0.1 mm（42.1 mm ÷ 0.2 mm 向上取整）');
    eq('fdm-layer-time', '210,3,4.5', '总时长约 15.72 h（943.5 min = 首层 3 min + 209 层 × 4.5 min）');
    eq('fdm-flow-calibration', '100,92,100', '推荐流量 108.7%（修正系数 ×1.087；当前 100%，实测偏少，需增流）');
    eq('fdm-volumetric-flow', '0.2,0.45,120,15', '所需体积流量 10.8 mm³/s，占上限 15 mm³/s 的 72%，余量 28%');
    eq('fdm-extrusion-time', '1.75,50,8', '纯挤出时间约 4.18 h（250.55 min；耗材体积 120.26 cm³）');
    eq('fdm-wall-loops', '1.2,0.42', '需 3 圈，实际壁厚 1.26 mm（偏厚 0.06 mm）');
    eq('fdm-infill-spacing', '0.4,20', '填充线间距约 2 mm（线宽 0.4 mm，填充率 20%）');
    eq('fdm-min-layer-time', '100,4,8', '建议限速至约 50 mm/s（原速 100 mm/s 的 50%，当前每层 4 s → 目标 8 s）');
    eq('fdm-scale-size', '100,60,40,150', '缩放后 150×90×60 mm（比例 150%，体积为原来的 3.375 倍）');
    eq('fdm-scale-weight', '85,150', '缩放后耗材约 286.88 g（原 85 g × 1.5³，为原来的 3.375 倍；不含支撑与损耗）');
    eq('fdm-fit-volume', '200,100,80,220,220,250', '最大等比缩放 110%（受热床平面限制）；缩放后尺寸 220×110×88 mm');
    eq('fdm-shrink-compensation', '100,2', '建模尺寸应设为 102.04 mm（放大 2.04%；目标 100 mm，线收缩率 2%）');
    eq('fdm-clearance-hole', '8,0.2', '装配孔径应设为 8.4 mm（轴径 8 mm + 双边间隙 0.4 mm，单边 0.2 mm）');
    eq('fdm-brim-footprint', '100,80,8', '加 Brim 后占地 116×96 mm，面积 111.36 cm²（0.0111 m²，Brim 每边 8 mm）');

    /* 边界分支与全角逗号 */
    eq('fdm-filament-length', '1000，1.75，1.24', '耗材长度约 335.3 m（体积 806.5 cm³，重 1000 g）');
    eq('fdm-spool-plan', '100,10,1000,0', '净耗 1000 g，含 0% 损耗需 1000 g → 至少 1 轴（1000 g），预计余 0 g');
    eq('fdm-layer-height', '0.4,0.3', '层高为喷嘴直径的 75%，合理范围 0.1~0.3 mm（占喷嘴 25%~75%），匹配良好');
    eq('fdm-layer-count', '42,0.2', '共 210 层，末层厚 0.2 mm（42 mm ÷ 0.2 mm 向上取整）');
    eq('fdm-layer-time', '1,3,4.5', '总时长约 0.05 h（3 min = 首层 3 min + 0 层 × 4.5 min）');
    eq('fdm-flow-calibration', '100,100,100', '推荐流量 100%（修正系数 ×1；当前 100%，实测一致）');
    eq('fdm-volumetric-flow', '0.2,0.5,100,10', '所需体积流量 10 mm³/s，占上限 10 mm³/s 的 100%，余量 0%');
    eq('fdm-wall-loops', '1.2,0.4', '需 3 圈，实际壁厚 1.2 mm（与目标一致）');
    eq('fdm-min-layer-time', '100,4,3', '当前每层 4 s 已不短于目标 3 s，无需限速，可保持 100 mm/s');
    eq('fdm-fit-volume', '100,100,200,220,220,250', '最大等比缩放 125%（受热床高度限制）；缩放后尺寸 125×125×250 mm');
    eq('fdm-fit-volume', '100,200,80,250,110,300', '最大等比缩放 110%（受热床平面限制，摆放时水平旋转 90°）；缩放后尺寸 110×220×88 mm');
    eq('fdm-shrink-compensation', '100,0', '建模尺寸应设为 100 mm（放大 0%；目标 100 mm，线收缩率 0%）');
    eq('fdm-clearance-hole', '8,0', '装配孔径应设为 8 mm（轴径 8 mm + 双边间隙 0 mm，单边 0 mm）');
    eq('fdm-brim-footprint', '100,80,0', '加 Brim 后占地 100×80 mm，面积 80 cm²（0.008 m²，Brim 每边 0 mm）');

    /* 参数个数、数字格式与有限性（与 calc.js 解析一致） */
    throws('fdm-filament-mass', '1.75,10', /请按顺序输入 3 个数值/);
    throws('fdm-filament-mass', '1.75,abc,1.24', /第 2 项不是有效数字/);
    throws('fdm-filament-mass', '1.75,1e999,1.24', /第 2 项不是有效数字/);
    throws('fdm-filament-mass', '1.75,,1.24', /第 2 项不是有效数字/);

    /* 各工具范围与跨参数校验 */
    throws('fdm-filament-mass', '6,10,1.24', /线径须在 1~5 之间/);
    throws('fdm-filament-mass', '1.75,0,1.24', /耗材长度须在 0.1~100000 之间/);
    throws('fdm-filament-mass', '1.75,10,4', /材料密度须在 0.8~3 之间/);
    throws('fdm-filament-length', '0,1.75,1.24', /耗材重量须在 1~100000 之间/);
    throws('fdm-filament-length', '1000,1.75,0.5', /材料密度须在/);
    throws('fdm-spool-remaining', '220,220,1.75,1.24', /带料毛重必须大于空轴重/);
    throws('fdm-spool-remaining', '220,100,1.75,1.24', /带料毛重必须大于空轴重/);
    throws('fdm-spool-remaining', '0,720,1.75,1.24', /空轴重须在 1~5000 之间/);
    throws('fdm-spool-plan', '85,1.5,1000,10', /打印件数必须是整数/);
    throws('fdm-spool-plan', '85,12,1000,101', /损耗率须在 0~100 之间/);
    throws('fdm-spool-plan', '0,12,1000,10', /单件净耗须在 0.1~100000 之间/);
    throws('fdm-print-cost', '85,0,6.5,120,0.6', /耗材单价须在 1~10000 之间/);
    throws('fdm-print-cost', '85,120,0,120,0.6', /打印时长须在 0.01~1000 之间/);
    throws('fdm-print-cost', '85,120,6.5,0,0.6', /平均功率须在 1~5000 之间/);
    throws('fdm-layer-height', '0.4,0.05', /不在喷嘴 0.4 mm 的合理范围 0.1~0.3 mm（25%~75%）内/);
    throws('fdm-layer-height', '0.4,0.4', /不在喷嘴 0.4 mm 的合理范围 0.1~0.3 mm（25%~75%）内/);
    throws('fdm-layer-height', '0,0.2', /喷嘴直径须在 0.1~2 之间/);
    throws('fdm-layer-count', '42.1,0', /层高须在 0.01~2 之间/);
    throws('fdm-layer-count', '0,0.2', /模型高度须在 0.1~10000 之间/);
    throws('fdm-layer-time', '0,3,4.5', /总层数须在 1~1000000 之间/);
    throws('fdm-layer-time', '2.5,3,4.5', /总层数必须是整数/);
    throws('fdm-layer-time', '10,0,4.5', /首层耗时须在 0.1~1440 之间/);
    throws('fdm-flow-calibration', '100,0.05,100', /实测挤出长度须在 0.1~2000 之间/);
    throws('fdm-flow-calibration', '100,92,30', /当前流量须在 50~150 之间/);
    throws('fdm-flow-calibration', '100,40,150', /修正后流量 375% 超出 50%~200%/);
    throws('fdm-flow-calibration', '100,500,50', /修正后流量 10% 超出 50%~200%/);
    throws('fdm-volumetric-flow', '0.4,0.8,300,10', /所需体积流量 96 mm³\/s 超过热端上限 10 mm³\/s（960%）/);
    throws('fdm-volumetric-flow', '0.2,0.45,120,0', /热端最大体积流量须在 0.5~100 之间/);
    throws('fdm-extrusion-time', '1.75,50,0', /平均体积流量须在 0.1~100 之间/);
    throws('fdm-extrusion-time', '0,50,8', /线径须在 1~5 之间/);
    throws('fdm-wall-loops', '0,0.42', /目标壁厚须在 0.1~20 之间/);
    throws('fdm-wall-loops', '1.2,0', /挤出线宽须在 0.1~2 之间/);
    throws('fdm-infill-spacing', '0.4,0', /填充率须在 1~100 之间/);
    throws('fdm-infill-spacing', '0.4,101', /填充率须在 1~100 之间/);
    throws('fdm-min-layer-time', '100,0,8', /当前每层耗时须在 0.1~3600 之间/);
    throws('fdm-min-layer-time', '100,4,0', /目标最短层时间须在 0.1~3600 之间/);
    throws('fdm-scale-size', '100,60,40,0', /缩放比例须在 1~1000 之间/);
    throws('fdm-scale-size', '100,0,40,150', /原宽须在 0.1~10000 之间/);
    throws('fdm-scale-weight', '0,150', /原模型耗材重量须在 0.1~100000 之间/);
    throws('fdm-scale-weight', '85,1001', /缩放比例须在 1~1000 之间/);
    throws('fdm-fit-volume', '200,100,80,0,220,250', /热床长须在 1~10000 之间/);
    throws('fdm-fit-volume', '200,100,0,220,220,250', /模型高须在 0.1~10000 之间/);
    throws('fdm-shrink-compensation', '100,51', /材料收缩率须在 0~50 之间/);
    throws('fdm-shrink-compensation', '0,2', /目标成品尺寸须在 0.1~10000 之间/);
    throws('fdm-clearance-hole', '8,-0.1', /单边配合间隙须在 0~5 之间/);
    throws('fdm-clearance-hole', '0,0.2', /轴径须在 0.1~1000 之间/);
    throws('fdm-brim-footprint', '100,80,-1', /裙边宽度须在 0~50 之间/);
    throws('fdm-brim-footprint', '0,80,8', /模型底面长须在 1~10000 之间/);

    /* 绕过 calc.js 直接传非有限值，函数本身仍须拒绝 */
    badDirect('fdm-filament-mass', [NaN, 10, 1.24], /线径必须是有限数字/);
    badDirect('fdm-layer-count', [42.1, Infinity], /层高必须是有限数字/);
    badDirect('fdm-layer-time', [Infinity, 3, 4.5], /总层数必须是整数/);
    badDirect('fdm-spool-plan', [85, 2.5, 1000, 10], /打印件数必须是整数/);

    const total = passed + failed;
    if (failed) {
      console.error('filament.js 自测失败：' + failed + '/' + total + ' 项失败');
      process.exitCode = 1;
    } else {
      console.log('filament.js 自测通过：' + passed + '/' + total + ' 项（20 个 fdm-* 工具）');
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
