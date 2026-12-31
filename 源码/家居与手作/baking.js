/* baking.js
 * 烘焙配方缩放 / 面团 / 含水率 / 模具容量 / 材料配比 计算器（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)，按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 bake- 前缀并注册到 life 分类；只做烘焙算术，不含食品安全建议。
 *
 * 单位假设：
 *   面粉、水、面团、材料、蛋液等质量均为 g；
 *   模具尺寸为 cm，容量为 L 或 mL（1 L = 1000 mL = 1000 cm³）；
 *   含水率、烘焙百分比、装填率、去壳率均为百分数（如 65 表示 65%）。
 */
(function () {
  'use strict';

  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw new Error(name + '必须大于 0');
    return x;
  }
  function nonneg(name, x) {
    finite(name, x);
    if (x < 0) throw new Error(name + '不能为负数');
    return x;
  }
  function rate(name, x) {
    finite(name, x);
    if (x <= 0 || x > 100) throw new Error(name + '必须在 0 到 100 之间（不含 0）');
    return x;
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }

  // 1. 含水率 = 水 ÷ 面粉 × 100%
  calc('bake-hydro', 'life', '面团含水率',
    '含水率 = 水 ÷ 面粉 × 100%；面粉、水均为 g',
    '500,320', function (flour, water) {
      pos('面粉', flour); nonneg('水', water);
      return fmt(water / flour * 100, 2) + '%';
    });

  // 2. 目标水量 = 面粉 × 目标含水率 ÷ 100
  calc('bake-water', 'life', '目标水量',
    '目标水量 = 面粉 × 目标含水率 ÷ 100；面粉 g，含水率 %，结果 g',
    '500,65', function (flour, hydro) {
      pos('面粉', flour); nonneg('目标含水率', hydro);
      return fmt(flour * hydro / 100, 1) + ' g';
    });

  // 3. 调水量 = 面粉 × 目标含水率 ÷ 100 − 当前水量
  calc('bake-water-adjust', 'life', '调水至目标含水率',
    '调水量 = 面粉 × 目标含水率 ÷ 100 − 当前水量；正数加水、负数减水；质量 g，含水率 %',
    '500,320,70', function (flour, current, hydro) {
      pos('面粉', flour); nonneg('当前水量', current); nonneg('目标含水率', hydro);
      var need = flour * hydro / 100;
      var diff = need - current;
      var gap = fmt(Math.abs(diff), 1);
      var action = gap === '0' ? '无需调整' : (diff > 0 ? '加 ' : '减 ') + gap + ' g';
      return action + '（目标水量 ' + fmt(need, 1) + ' g）';
    });

  // 4. 缩放倍数 = 目标面粉 ÷ 原面粉
  calc('bake-scale', 'life', '配方缩放倍数',
    '缩放倍数 = 目标面粉 ÷ 原面粉；两种面粉均为 g',
    '500,750', function (base, target) {
      pos('原配方面粉', base); pos('目标面粉', target);
      return fmt(target / base, 4) + ' 倍';
    });

  // 5. 新材料量 = 原材料量 × 缩放倍数
  calc('bake-ingredient-scale', 'life', '材料缩放量',
    '新材料量 = 原材料量 × 缩放倍数；原材料 g，结果 g',
    '250,1.5', function (amount, factor) {
      nonneg('原材料量', amount); pos('缩放倍数', factor);
      return fmt(amount * factor, 2) + ' g';
    });

  // 6. 面团总质量 = 面粉 + 水 + 其他材料
  calc('bake-total', 'life', '面团总质量',
    '总质量 = 面粉 + 水 + 其他材料；各项均为 g',
    '500,320,20', function (flour, water, other) {
      pos('面粉', flour); nonneg('水', water); nonneg('其他材料', other);
      return fmt(flour + water + other, 1) + ' g';
    });

  // 按材料清单一次计算，第一项始终为面粉质量。
  function recipe(input, inverse) {
    const [base, ...items] = input.trim().split(/\r?\n/);
    const flour = pos('面粉质量', Number(base));
    if (!items.length) throw Error('请在面粉质量下方逐行输入材料名和数值');
    return items.map((line, i) => {
      const match = /^(.+?)[,，]\s*(\d+(?:\.\d+)?)$/.exec(line.trim());
      if (!match || !match[1].trim()) throw Error('第 ' + (i+2) + ' 行应为材料名,数值');
      const amount = Number(match[2]);
      return match[1].trim() + ' ' + (inverse ? fmt(flour*amount/100, 2)+' g' : fmt(amount/flour*100, 2)+'%');
    }).join('\n');
  }
  add('bake-baker-pct', 'life', '配方转烘焙百分比', '首行面粉克数，随后每行填材料名,克数。以面粉为 100%', '500\n水,320\n盐,10', {'换算': s => recipe(s, false)});
  add('bake-ingredient-pct', 'life', '烘焙百分比转配方', '首行面粉克数，随后每行填材料名,百分数，不带 %', '500\n水,64\n盐,2', {'换算': s => recipe(s, true)});

  // 9. 面粉 = 总质量 ÷ (1 + 含水率 ÷ 100)，水 = 总质量 − 面粉
  calc('bake-flour-part', 'life', '按总面团重配粉水',
    '面粉 = 总质量 ÷ (1 + 含水率 ÷ 100)，水 = 总质量 − 面粉；质量 g，含水率 %',
    '840,60', function (total, hydro) {
      pos('面团总质量', total); nonneg('含水率', hydro);
      var flour = total / (1 + hydro / 100);
      return '面粉 ' + fmt(flour, 1) + ' g，水 ' + fmt(total - flour, 1) + ' g';
    });

  // 10. 长方体模具容量 = 长 × 宽 × 高 ÷ 1000
  calc('bake-pan-rect', 'life', '长方体模具容量',
    '容量 = 长 × 宽 × 高 ÷ 1000；长、宽、高均为 cm，结果 L',
    '23,13,6', function (len, width, height) {
      pos('长', len); pos('宽', width); pos('高', height);
      return fmt(len * width * height / 1000, 3) + ' L';
    });

  // 11. 圆柱模具容量 = π × (直径 ÷ 2)² × 高 ÷ 1000
  calc('bake-pan-round', 'life', '圆柱模具容量',
    '容量 = π × (直径 ÷ 2)² × 高 ÷ 1000；直径、高均为 cm，结果 L',
    '20,7', function (diameter, height) {
      pos('直径', diameter); pos('高', height);
      return fmt(Math.PI * Math.pow(diameter / 2, 2) * height / 1000, 3) + ' L';
    });

  // 12. 新配方面粉 = 原配方面粉 × 新模具容量 ÷ 原模具容量
  calc('bake-pan-scale', 'life', '按模具容量缩放',
    '新配方面粉 = 原配方面粉 × 新模具容量 ÷ 原模具容量；面粉 g，容量 L',
    '500,2,2.5', function (flour, oldCap, newCap) {
      pos('原配方面粉', flour); pos('原模具容量', oldCap); pos('新模具容量', newCap);
      return fmt(flour * newCap / oldCap, 1) + ' g';
    });

  // 13. 面糊体积 = 模具容量 × 装填率 ÷ 100
  calc('bake-batter-fill', 'life', '模具面糊装填量',
    '面糊体积 = 模具容量 × 装填率 ÷ 100；模具容量 mL，装填率 %，结果 mL',
    '1800,60', function (capacity, fill) {
      pos('模具容量', capacity); rate('装填率', fill);
      return fmt(capacity * fill / 100, 1) + ' mL';
    });

  // 14. 面糊深度 = 面糊体积 ÷ (烤盘长 × 烤盘宽)
  calc('bake-pan-depth', 'life', '烤盘面糊深度',
    '深度 = 面糊体积 ÷ (烤盘长 × 烤盘宽)；体积 mL，长、宽 cm，结果 cm（1 mL = 1 cm³）',
    '1080,28,28', function (volume, len, width) {
      pos('面糊体积', volume); pos('烤盘长', len); pos('烤盘宽', width);
      return fmt(volume / (len * width), 2) + ' cm';
    });

  // 15. 新高度 = 原直径² × 原高度 ÷ 新直径²
  calc('bake-round-height', 'life', '圆模换直径高度',
    '同容量换算：新高度 = 原直径² × 原高度 ÷ 新直径²；直径、高度均为 cm',
    '20,7,18', function (oldD, oldH, newD) {
      pos('原直径', oldD); pos('原高度', oldH); pos('新直径', newD);
      return fmt(oldD * oldD * oldH / (newD * newD), 2) + ' cm';
    });

  // 16. 分割份数 = 向下取整(面团总质量 ÷ 单份质量)
  calc('bake-portion', 'life', '面团分割份数',
    '份数 = 向下取整(面团总质量 ÷ 单份质量)，余量 = 总质量 − 份数 × 单份质量；质量 g',
    '840,80', function (total, piece) {
      pos('面团总质量', total); pos('单份质量', piece);
      if (total < piece) throw new Error('面团总质量不能小于单份质量');
      var count = Math.floor(total / piece + 1e-9);
      var rest = Math.max(0, total - count * piece);
      return count + ' 份，余 ' + fmt(rest, 2) + ' g';
    });

  calc('bake-loss', 'life', '烘烤失重率', '入炉前质量 g,出炉后质量 g', '500,440', (before, after) => {
    pos('入炉前质量', before); pos('出炉后质量', after);
    if (after > before) throw Error('出炉后质量不能大于入炉前质量');
    return fmt(before - after, 2) + ' g（失重 ' + fmt((before - after) / before * 100, 2) + '%）';
  });

  calc('bake-batch', 'life', '按成品倒推面团量', '单个成品 g,数量,预计失重率 %', '88,5,12', (mass, count, loss) => {
    pos('单个成品质量', mass);
    if (!Number.isSafeInteger(count) || count < 1) throw Error('数量须为正整数');
    if (loss < 0 || loss >= 100) throw Error('失重率须在 0% 至 100% 之间，不含 100%');
    const piece = mass / (1 - loss / 100);
    return '每份 ' + fmt(piece, 2) + ' g，共 ' + fmt(piece * count, 2) + ' g';
  });

  // 19. 蛋液质量 = 带壳蛋质量 × 去壳率 ÷ 100
  calc('bake-egg-liquid', 'life', '蛋液质量',
    '蛋液质量 = 带壳蛋质量 × 去壳率 ÷ 100；带壳蛋质量 g，去壳率 %，结果 g',
    '200,88', function (egg, yieldRate) {
      pos('带壳蛋质量', egg); rate('去壳率', yieldRate);
      return fmt(egg * yieldRate / 100, 1) + ' g';
    });

  // 20. 混合含水率 = 混合后的水 ÷ 混合后的面粉 × 100%
  calc('bake-mix-hydration', 'life', '混合面团含水率',
    '按两份面团各自的总质量与含水率折算：面粉 = 质量 ÷ (1 + 含水率 ÷ 100)，水 = 质量 − 面粉；质量 g，含水率 %',
    '500,60,300,80', function (massA, hydroA, massB, hydroB) {
      pos('面团A质量', massA); nonneg('A含水率', hydroA);
      pos('面团B质量', massB); nonneg('B含水率', hydroB);
      var flourA = massA / (1 + hydroA / 100), flourB = massB / (1 + hydroB / 100);
      var waterA = massA - flourA, waterB = massB - flourB;
      return fmt((waterA + waterB) / (flourA + flourB) * 100, 2) + '%';
    });
})();
