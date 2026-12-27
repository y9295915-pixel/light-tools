/* coffee.js - 咖啡冲煮与茶饮调配用量工具（15 项）
 * 依赖全局 calc(id, cat, name, desc, sample, fn)，按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 brew- 前缀并注册到 life 分类；仅估算冲煮、稀释与调配用量，不含饮用或健康建议。
 *
 * 单位与近似：
 *   咖啡粉、干茶、糖浆、冰块用 g；水、咖啡液、茶汤、牛奶用 mL；茶汤总量用 L；
 *   浓度、萃取率、糖度、损耗率、冰块占比用 %；粉水比/茶水比写作 1:N，输入 N；
 *   茶奶比写作 N:1（茶:奶），输入 N；注水时长用 s；吸留液量用 mL/g；
 *   近似按水、咖啡液、茶汤、牛奶、糖浆 1 g≈1 mL、冰块完全融化计，仅作用量估算。
 */
(function () {
  'use strict';

  const fmt = (x, d = 2) => String(Number(x.toFixed(d)));

  function range(x, name, min, max) {
    if (!(x >= min && x <= max)) throw Error(name + '必须在 ' + min + ' 到 ' + max + ' 之间');
  }

  function integer(x, name, min, max) {
    if (!(Number.isInteger(x) && x >= min && x <= max)) throw Error(name + '必须为 ' + min + ' 到 ' + max + ' 之间的整数');
  }

  calc('brew-ratio', 'life', '手冲粉水比', '咖啡粉 g,粉水比后项（1:N 的 N）', '15,15', (coffee, ratio) => {
    range(coffee, '咖啡粉', 1, 500);
    range(ratio, '粉水比后项', 1, 50);
    const water = coffee * ratio;
    return '目标水量：' + fmt(water) + ' mL（咖啡粉 ' + fmt(coffee) + ' g，粉水比 1:' + fmt(ratio) + '；按 1 g 水≈1 mL）';
  });

  calc('brew-extract', 'life', '咖啡萃取率', '咖啡粉 g,咖啡液质量 g,咖啡液浓度 %', '18,36,10', (coffee, liquid, tds) => {
    range(coffee, '咖啡粉', 1, 500);
    range(liquid, '咖啡液质量', 1, 2000);
    range(tds, '咖啡液浓度', 0.1, 30);
    const dissolved = liquid * tds / 100;
    const ey = dissolved / coffee * 100;
    if (!(ey <= 100)) throw Error('萃取率超过 100%，请检查粉量、液量或浓度');
    return '萃取率：' + fmt(ey) + '%（溶解物 ' + fmt(dissolved) + ' g，咖啡液 ' + fmt(liquid) + ' g，浓度 ' + fmt(tds) + '%）';
  });

  calc('brew-dose', 'life', '按萃取率定粉量', '咖啡液质量 g,咖啡液浓度 %,目标萃取率 %', '36,10,20', (liquid, tds, ey) => {
    range(liquid, '咖啡液质量', 5, 2000);
    range(tds, '咖啡液浓度', 0.1, 30);
    range(ey, '目标萃取率', 1, 40);
    const powder = liquid * tds / 100 / (ey / 100);
    if (powder < 1) throw Error('所需咖啡粉不足 1 g，请检查输入');
    if (powder > 500) throw Error('所需咖啡粉超过 500 g，请检查输入');
    return '所需咖啡粉：' + fmt(powder) + ' g（咖啡液 ' + fmt(liquid) + ' g，浓度 ' + fmt(tds) + '%，目标萃取率 ' + fmt(ey) + '%）';
  });

  calc('brew-ice', 'life', '冰咖啡加冰量', '热咖啡液质量 g,热咖啡浓度 %,目标饮用浓度 %', '200,8,4', (hot, hotTds, targetTds) => {
    range(hot, '热咖啡液质量', 10, 3000);
    range(hotTds, '热咖啡浓度', 0.5, 30);
    range(targetTds, '目标饮用浓度', 0.1, 30);
    if (!(targetTds < hotTds)) throw Error('目标饮用浓度必须低于热咖啡浓度');
    const ice = hot * (hotTds / targetTds - 1);
    if (ice > 10000) throw Error('计算加冰量超过 10000 g，请检查浓度');
    return '需加冰：' + fmt(ice) + ' g（约 ' + fmt(ice) + ' mL），总液体：' + fmt(hot + ice) + ' g（按冰块完全融化、1 g 冰≈1 mL 水估算）';
  });

  calc('brew-ice-tea', 'life', '冰饮冰块配比', '饮品总量 mL,冰块体积占比 %', '500,24', (total, pct) => {
    range(total, '饮品总量', 100, 5000);
    range(pct, '冰块体积占比', 5, 60);
    const ice = total * pct / 100;
    const liquid = total - ice;
    return '冰块：' + fmt(ice) + ' g（约 ' + fmt(ice) + ' mL），茶汤或奶液：' + fmt(liquid) + ' mL（冰块占比 ' + fmt(pct) + '%，总量 ' + fmt(total) + ' mL）';
  });

  calc('brew-pour', 'life', '分段注水用量', '总水量 mL,闷蒸水量 mL,闷蒸后注水段数', '225,30,3', (total, bloom, segments) => {
    range(total, '总水量', 50, 5000);
    range(bloom, '闷蒸水量', 5, 5000);
    if (!(bloom < total)) throw Error('闷蒸水量必须小于总水量');
    integer(segments, '闷蒸后注水段数', 1, 8);
    const per = (total - bloom) / segments;
    if (!(per >= 1)) throw Error('每段注水量不足 1 mL，请减少段数或增加总水量');
    const cumulative = [];
    for (let i = 1; i <= segments; i++) cumulative.push(fmt(bloom + per * i));
    return '闷蒸：' + fmt(bloom) + ' mL；之后 ' + segments + ' 段每段 ' + fmt(per) + ' mL；累计水量（含闷蒸）：' + cumulative.join(' / ') + ' mL（总水量 ' + fmt(total) + ' mL）';
  });

  calc('brew-pour-time', 'life', '分段注水节奏', '总注水时长 s,闷蒸时长 s,闷蒸后注水段数', '120,30,3', (total, bloom, segments) => {
    range(total, '总注水时长', 20, 3600);
    range(bloom, '闷蒸时长', 5, 3600);
    if (!(bloom < total)) throw Error('闷蒸时长必须小于总注水时长');
    integer(segments, '闷蒸后注水段数', 1, 8);
    const per = (total - bloom) / segments;
    if (!(per >= 1)) throw Error('每段注水时长不足 1 s，请减少段数或延长总时长');
    const steps = ['闷蒸：0–' + fmt(bloom) + ' s'];
    for (let i = 1; i <= segments; i++) {
      const start = bloom + per * (i - 1);
      const end = bloom + per * i;
      steps.push('第 ' + i + ' 段：' + fmt(start) + '–' + fmt(end) + ' s（' + fmt(per) + ' s）');
    }
    return steps.join('；') + '；总时长 ' + fmt(total) + ' s';
  });

  calc('brew-americano', 'life', '美式兑水量', '浓缩咖啡液 mL,目标杯量 mL', '40,300', (shot, target) => {
    range(shot, '浓缩咖啡液', 10, 500);
    range(target, '目标杯量', 20, 3000);
    if (!(target > shot)) throw Error('目标杯量必须大于浓缩咖啡液量');
    const water = target - shot;
    return '加水量：' + fmt(water) + ' mL，咖啡液占比：' + fmt(shot / target * 100) + '%（浓缩咖啡液 ' + fmt(shot) + ' mL，目标杯量 ' + fmt(target) + ' mL）';
  });

  calc('brew-latte', 'life', '拿铁配比', '浓缩咖啡液 mL,牛奶与咖啡液体积比（1:N 的 N）,奶泡量 mL', '40,4,16', (shot, ratio, foam) => {
    range(shot, '浓缩咖啡液', 10, 300);
    range(ratio, '牛奶与咖啡液体积比', 1, 10);
    range(foam, '奶泡量', 0, 300);
    const milk = shot * ratio;
    if (!(foam <= milk)) throw Error('奶泡量不能超过牛奶量');
    return '牛奶：' + fmt(milk) + ' mL，奶泡：' + fmt(foam) + ' mL，浓缩咖啡液：' + fmt(shot) + ' mL，总量：' + fmt(shot + milk + foam) + ' mL（牛奶:咖啡液 = ' + fmt(ratio) + ':1）';
  });

  calc('brew-coldbrew', 'life', '冷萃得液量', '咖啡粉 g,冷萃用水 mL,每克粉吸留液量 mL/g', '50,500,2', (coffee, water, hold) => {
    range(coffee, '咖啡粉', 5, 500);
    range(water, '冷萃用水', 30, 5000);
    range(hold, '每克粉吸留液量', 0, 10);
    const retained = coffee * hold;
    if (!(water - retained >= 1)) throw Error('冷萃用水不足以覆盖咖啡粉吸留量，请增加水量或减少粉量');
    return '冷萃得液：' + fmt(water - retained) + ' mL（用水 ' + fmt(water) + ' mL，粉层吸留 ' + fmt(retained) + ' mL；按每克粉吸留 ' + fmt(hold) + ' mL 估算）';
  });

  calc('brew-tea-leaf', 'life', '泡茶投叶量', '水量 mL,茶水比后项（1:N 的 N）', '300,50', (water, ratio) => {
    range(water, '水量', 30, 5000);
    range(ratio, '茶水比后项', 10, 200);
    const leaf = water / ratio;
    return '干茶：' + fmt(leaf, 3) + ' g（水量 ' + fmt(water) + ' mL，茶水比 1:' + fmt(ratio) + '）';
  });

  calc('brew-tea-cups', 'life', '茶水桶出杯数', '茶汤总量 L,每杯用量 mL,损耗率 %', '5,240,5', (batch, perCup, loss) => {
    range(batch, '茶汤总量', 0.5, 200);
    range(perCup, '每杯用量', 20, 2000);
    range(loss, '损耗率', 0, 50);
    const usable = batch * 1000 * (1 - loss / 100);
    const cups = Math.floor(usable / perCup + 1e-9);
    if (cups < 1) throw Error('可用茶汤不足一杯，请减少每杯用量或增加茶汤总量');
    return '可出杯：' + cups + ' 杯（可用茶汤 ' + fmt(usable) + ' mL，每杯 ' + fmt(perCup) + ' mL，余 ' + fmt(usable - cups * perCup) + ' mL）';
  });

  calc('brew-syrup', 'life', '糖浆用量', '饮品总量 mL,目标糖度 %,糖浆浓度 %', '500,8,80', (total, targetBx, syrupBx) => {
    range(total, '饮品总量', 50, 5000);
    range(targetBx, '目标糖度', 0.5, 30);
    range(syrupBx, '糖浆浓度', 20, 100);
    if (!(targetBx < syrupBx)) throw Error('目标糖度必须低于糖浆浓度');
    const syrup = total * targetBx / syrupBx;
    const sugar = syrup * syrupBx / 100;
    return '需糖浆：' + fmt(syrup) + ' g（约 ' + fmt(syrup) + ' mL，含糖 ' + fmt(sugar) + ' g；按饮品 1 g≈1 mL、糖度按质量百分比计）';
  });

  calc('brew-milk-tea', 'life', '奶茶调配', '目标杯量 mL,茶奶比（茶:奶 = N:1 的 N）,糖浆添加量 g/100mL', '500,3,8', (total, ratio, syrupPer100) => {
    range(total, '目标杯量', 100, 3000);
    range(ratio, '茶奶比', 0.5, 10);
    range(syrupPer100, '糖浆添加量', 0, 20);
    const syrup = total * syrupPer100 / 100;
    const rest = total - syrup;
    const tea = rest * ratio / (ratio + 1);
    const milk = rest / (ratio + 1);
    return '茶汤：' + fmt(tea) + ' mL，牛奶：' + fmt(milk) + ' mL，糖浆：' + fmt(syrup) + ' g（目标 ' + fmt(total) + ' mL，茶奶比 ' + fmt(ratio) + ':1，糖浆 ' + fmt(syrupPer100) + ' g/100mL；按糖浆 1 g≈1 mL 估算）';
  });

  calc('brew-blend', 'life', '拼配茶用量', '拼配总干茶 g,茶 A 份数,茶 B 份数,茶 C 份数', '60,3,2,1', (total, a, b, c) => {
    range(total, '拼配总干茶', 5, 2000);
    range(a, '茶 A 份数', 0, 20);
    range(b, '茶 B 份数', 0, 20);
    range(c, '茶 C 份数', 0, 20);
    const parts = a + b + c;
    if (!(parts > 0)) throw Error('茶 A、茶 B、茶 C 的份数合计必须大于 0');
    return '茶 A：' + fmt(total * a / parts) + ' g，茶 B：' + fmt(total * b / parts) + ' g，茶 C：' + fmt(total * c / parts) + ' g（总干茶 ' + fmt(total) + ' g，份数 ' + fmt(a) + ':' + fmt(b) + ':' + fmt(c) + '）';
  });
})();
