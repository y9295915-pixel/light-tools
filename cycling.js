/* cycling.js - 自行车齿比、踏频、轮径、传动与骑行分段计算器（15 项）
 * 依赖全局 calc(id, cat, name, desc, sample, fn)（见 calc.js）：按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 bike- 前缀并注册到 life 分类；经典脚本 IIFE，需在 calc.js 之后加载。
 *
 * 单位约定：
 *   齿数用 齿（整数）；踏频 rpm；时长/用时 min；速度 km/h；距离 km；爬升 m；轮周长 mm 或 m；
 *   扭矩 N·m；功率 W；链条节距 mm（标准 12.7 mm）；坡度、变化率、伸长率用 %。
 * 计算范围：
 *   齿比、齿比范围、单圈推进、链条长度、链条线速度为机械几何估算；轮胎外径按 ETRTO 座圈直径 + 2 × 胎宽估算；
 *   链条节数按 12.7 mm 节距且不含后拨张紧器估算；其余为路程、时间、坡度与功率的算术换算，不含安全或健康建议。
 *
 * 自测：node cycling.js
 */
(function () {
  'use strict';

  // Node 直接运行时注入模拟 calc，供文件末尾自测；浏览器中沿用 calc.js 的全局 calc
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, title: title, params: params, example: example, fn: fn });
    };
  }

  // ---------- 校验与格式化 ----------
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    return String(Number(x.toFixed(d == null ? 2 : d)));
  }
  function signed(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    var v = Number(x.toFixed(d == null ? 2 : d));
    return (v > 0 ? '+' : '') + v;
  }
  function range(x, name, min, max) {
    if (typeof x !== 'number' || !isFinite(x) || x < min || x > max) {
      throw new Error(name + '必须在 ' + min + ' 到 ' + max + ' 之间');
    }
  }
  function integer(x, name, min, max) {
    if (typeof x !== 'number' || !Number.isInteger(x) || x < min || x > max) {
      throw new Error(name + '必须是 ' + min + ' 到 ' + max + ' 之间的整数');
    }
  }

  // ---------- 齿比 ----------

  // 1. 齿比 = 牙盘齿数 ÷ 飞轮齿数
  calc('bike-gear-ratio', 'life', '自行车齿比',
    '牙盘齿数 齿,飞轮齿数 齿（均为整数）', '50,16',
    function (ring, cog) {
      integer(ring, '牙盘齿数', 20, 60);
      integer(cog, '飞轮齿数', 9, 60);
      var ratio = ring / cog;
      return '齿比：' + fmt(ratio, 3) + '（牙盘 ' + ring + ' 齿 ÷ 飞轮 ' + cog +
        ' 齿；牙盘每转 1 圈，后轮转 ' + fmt(ratio, 3) + ' 圈）';
    });

  // 2. 齿比范围：最大齿比 = 大牙盘 ÷ 小飞轮，最小齿比 = 小牙盘 ÷ 大飞轮
  calc('bike-gear-range', 'life', '齿比范围',
    '小牙盘齿数 齿,大牙盘齿数 齿,小飞轮齿数 齿,大飞轮齿数 齿（均为整数）', '34,50,11,32',
    function (smallRing, bigRing, smallCog, bigCog) {
      integer(smallRing, '小牙盘齿数', 20, 60);
      integer(bigRing, '大牙盘齿数', 20, 60);
      integer(smallCog, '小飞轮齿数', 9, 60);
      integer(bigCog, '大飞轮齿数', 9, 60);
      if (smallRing > bigRing) throw new Error('大牙盘齿数不能小于小牙盘齿数');
      if (smallCog >= bigCog) throw new Error('大飞轮齿数必须大于小飞轮齿数');
      var maxRatio = bigRing / smallCog;
      var minRatio = smallRing / bigCog;
      var span = maxRatio / minRatio;
      return '最大齿比：' + fmt(maxRatio, 3) + '（' + bigRing + '/' + smallCog + '），最小齿比：' +
        fmt(minRatio, 3) + '（' + smallRing + '/' + bigCog + '），极差：' + fmt(span, 3) + ' 倍';
    });

  // 3. 换飞轮后的齿比变化：牙盘与轮周长不变，仅飞轮齿数改变
  calc('bike-gear-change', 'life', '换飞轮齿比变化',
    '原飞轮齿数 齿,新飞轮齿数 齿（牙盘与轮周长不变）', '16,18',
    function (oldCog, newCog) {
      integer(oldCog, '原飞轮齿数', 9, 60);
      integer(newCog, '新飞轮齿数', 9, 60);
      var factor = oldCog / newCog;
      var change = (factor - 1) * 100;
      return '齿比变化：' + signed(change, 2) + '%（同踏频下车速为原来的 ' + fmt(factor * 100, 2) +
        '%；' + oldCog + ' 齿 → ' + newCog + ' 齿）';
    });

  // 4. 单圈推进距离 = 齿比 × 轮周长
  calc('bike-development', 'life', '单圈推进距离',
    '牙盘齿数 齿,飞轮齿数 齿,轮周长 m', '50,16,2.1',
    function (ring, cog, circumference) {
      integer(ring, '牙盘齿数', 20, 60);
      integer(cog, '飞轮齿数', 9, 60);
      range(circumference, '轮周长', 0.5, 3.5);
      var ratio = ring / cog;
      var distance = ratio * circumference;
      return '单圈推进距离：' + fmt(distance, 3) + ' m（齿比 ' + fmt(ratio, 3) +
        ' × 轮周长 ' + fmt(circumference, 2) + ' m）';
    });

  // ---------- 踏频 ----------

  // 5. 总踩踏圈数 = 踏频 × 时长
  calc('bike-cadence-revs', 'life', '踏频总圈数',
    '踏频 rpm,时长 min', '85,90',
    function (cadence, minutes) {
      range(cadence, '踏频', 20, 220);
      range(minutes, '时长', 0.1, 600);
      return '总踩踏圈数：' + fmt(cadence * minutes, 2) + ' 圈（踏频 ' + fmt(cadence, 2) +
        ' rpm，时长 ' + fmt(minutes, 2) + ' min）';
    });

  // 6. 两段加权平均踏频 = 总踩踏圈数 ÷ 总时长
  calc('bike-cadence-avg', 'life', '加权平均踏频',
    '第一段时长 min,第一段踏频 rpm,第二段时长 min,第二段踏频 rpm', '60,90,30,75',
    function (t1, c1, t2, c2) {
      range(t1, '第一段时长', 0.1, 600);
      range(c1, '第一段踏频', 20, 220);
      range(t2, '第二段时长', 0.1, 600);
      range(c2, '第二段踏频', 20, 220);
      var totalTime = t1 + t2;
      var totalRevs = t1 * c1 + t2 * c2;
      return '加权平均踏频：' + fmt(totalRevs / totalTime, 2) + ' rpm（总时长 ' + fmt(totalTime, 2) +
        ' min，总踩踏 ' + fmt(totalRevs, 2) + ' 圈；两段踏频 ' + fmt(c1, 2) + ' / ' + fmt(c2, 2) + ' rpm）';
    });

  // ---------- 轮径 ----------

  // 7. 轮胎外径与周长：外径 ≈ ETRTO 座圈直径 + 2 × 胎宽；周长 = π × 外径
  calc('bike-wheel-size', 'life', '轮胎外径与周长',
    '轮圈座圈直径 mm（ETRTO）,胎宽 mm（均为整数）', '622,25',
    function (beadSeat, width) {
      integer(beadSeat, '轮圈座圈直径', 200, 700);
      integer(width, '胎宽', 18, 80);
      var outer = beadSeat + 2 * width;
      var circumference = Math.PI * outer / 1000;
      return '估算外径：' + outer + ' mm；轮周长：' + fmt(circumference, 3) +
        ' m（按 ETRTO ' + beadSeat + ' + 2 × ' + width + ' mm 胎宽估算）';
    });

  // 8. 码表轮周长误差校准：实际速度 = 显示速度 × 实际轮周长 ÷ 设定轮周长
  calc('bike-wheel-speedo', 'life', '轮径速度表校准',
    '码表设定轮周长 mm,实际轮周长 mm,码表显示速度 km/h', '2100,2130,30',
    function (setCircumference, actualCircumference, shownSpeed) {
      range(setCircumference, '码表设定轮周长', 1000, 3000);
      range(actualCircumference, '实际轮周长', 1000, 3000);
      range(shownSpeed, '码表显示速度', 1, 120);
      var actualSpeed = shownSpeed * actualCircumference / setCircumference;
      var diff = actualSpeed - shownSpeed;
      var pct = (actualCircumference / setCircumference - 1) * 100;
      return '实际速度：' + fmt(actualSpeed, 2) + ' km/h（与码表显示相差 ' + signed(diff, 2) +
        ' km/h，' + signed(pct, 2) + '%；设定 ' + fmt(setCircumference, 2) + ' mm，实际 ' +
        fmt(actualCircumference, 2) + ' mm）';
    });

  // ---------- 传动 ----------

  // 9. 链条节数估算（12.7 mm 节距，无后拨张紧器）：L = 2C + (F+R)/2 + (F−R)²/(4π²C)，C 为后下叉节距数
  calc('bike-chain-length', 'life', '链条节数估算',
    '后下叉长度 mm,牙盘齿数 齿,飞轮齿数 齿', '410,50,16',
    function (chainstay, front, rear) {
      range(chainstay, '后下叉长度', 300, 650);
      integer(front, '牙盘齿数', 20, 60);
      integer(rear, '飞轮齿数', 9, 60);
      var pitch = 12.7;
      var c = chainstay / pitch;
      var exact = 2 * c + (front + rear) / 2 +
        Math.pow((front - rear) / (2 * Math.PI), 2) / c;
      var links = Math.ceil(exact / 2 - 1e-9) * 2;
      return '理论节数：' + fmt(exact, 3) + ' 节；取整到偶数节：' + links +
        ' 节；链条长度：' + fmt(links * pitch, 1) +
        ' mm（按 12.7 mm 节距、无后拨张紧器估算）';
    });

  // 10. 链条伸长率 = (实测长度 − 原始长度) ÷ 原始长度
  calc('bike-chain-wear', 'life', '链条伸长率',
    '原始链段长度 mm,实测链段长度 mm', '304.8,306.2',
    function (original, measured) {
      range(original, '原始链段长度', 100, 2000);
      range(measured, '实测链段长度', 100, 2000);
      if (measured < original) throw new Error('实测链段长度不能小于原始链段长度');
      var delta = measured - original;
      return '链条伸长率：' + fmt(delta / original * 100, 2) + '%（原始 ' + fmt(original, 2) +
        ' mm，实测 ' + fmt(measured, 2) + ' mm，伸长 ' + fmt(delta, 2) + ' mm）';
    });

  // 11. 链条线速度 = 踏频 ÷ 60 × 牙盘齿数 × 节距
  calc('bike-chain-speed', 'life', '链条线速度',
    '踏频 rpm,牙盘齿数 齿,链条节距 mm', '90,50,12.7',
    function (cadence, ring, pitch) {
      range(cadence, '踏频', 20, 220);
      integer(ring, '牙盘齿数', 20, 60);
      range(pitch, '链条节距', 6, 15);
      var speed = cadence / 60 * ring * pitch / 1000;
      return '链条线速度：' + fmt(speed, 3) + ' m/s（踏频 ' + fmt(cadence, 2) + ' rpm，牙盘 ' +
        ring + ' 齿，节距 ' + fmt(pitch, 2) + ' mm）';
    });

  // 12. 踩踏功率 = 2π × 踏频 × 扭矩 ÷ 60
  calc('bike-pedal-power', 'life', '踩踏功率',
    '曲柄扭矩 N·m,踏频 rpm', '30,80',
    function (torque, cadence) {
      range(torque, '曲柄扭矩', 0, 300);
      range(cadence, '踏频', 1, 220);
      var power = 2 * Math.PI * cadence * torque / 60;
      return '踩踏功率：' + fmt(power, 2) + ' W（扭矩 ' + fmt(torque, 2) + ' N·m，踏频 ' +
        fmt(cadence, 2) + ' rpm；P = 2π × 踏频 × 扭矩 ÷ 60）';
    });

  // ---------- 骑行分段 ----------

  // 13. 等分骑行段：每段里程 = 总里程 ÷ 段数，每段用时 = 总用时 ÷ 段数
  calc('bike-segment-split', 'life', '骑行分段均摊',
    '总里程 km,总用时 min,分段数 段（整数）', '48,120,4',
    function (distance, minutes, segments) {
      range(distance, '总里程', 1, 1000);
      range(minutes, '总用时', 1, 6000);
      integer(segments, '分段数', 1, 100);
      var perDistance = distance / segments;
      var perTime = minutes / segments;
      var speed = distance / (minutes / 60);
      return '每段：' + fmt(perDistance, 2) + ' km / ' + fmt(perTime, 2) + ' min；分段均速：' +
        fmt(speed, 2) + ' km/h（共 ' + segments + ' 段，总里程 ' + fmt(distance, 2) +
        ' km，总用时 ' + fmt(minutes, 2) + ' min）';
    });

  // 14. 路段平均坡度 = 爬升 ÷ 水平距离；每公里爬升 = 爬升 ÷ 路段距离
  calc('bike-segment-grade', 'life', '路段平均坡度',
    '路段距离 km,爬升 m（上坡为正，下坡为负）', '5,250',
    function (distance, climb) {
      range(distance, '路段距离', 0.1, 200);
      range(climb, '爬升', -3000, 3000);
      var grade = climb / (distance * 1000) * 100;
      var perKm = climb / distance;
      return '平均坡度：' + signed(grade, 2) + '%（每公里爬升 ' + signed(perKm, 2) +
        ' m；路段 ' + fmt(distance, 2) + ' km，爬升 ' + signed(climb, 2) +
        ' m，按距离近似水平距离）';
    });

  // 15. 平均爬升率 = 累计爬升 ÷ 爬升用时（小时）
  calc('bike-climb-rate', 'life', '爬升率',
    '累计爬升 m,爬升用时 min', '800,45',
    function (climb, minutes) {
      range(climb, '累计爬升', 1, 5000);
      range(minutes, '爬升用时', 1, 600);
      var rateHour = climb / (minutes / 60);
      var rateMinute = climb / minutes;
      return '平均爬升率：' + fmt(rateHour, 2) + ' m/h（约 ' + fmt(rateMinute, 2) +
        ' m/min；累计爬升 ' + fmt(climb, 2) + ' m，用时 ' + fmt(minutes, 2) + ' min）';
    });

  // ---------- Node 自测：模拟 calc 注册并按 calc.js 规则解析逗号分隔数字 ----------
  if (tests) {
    var pass = 0, fail = 0;
    var byId = {}, seenId = {}, seenTitle = {};

    function ok(msg) { pass += 1; console.log('OK   ' + msg); }
    function bad(msg) { fail += 1; console.log('FAIL ' + msg); }

    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      if (!/^bike-[a-z0-9-]+$/.test(t.id) || t.cat !== 'life') {
        bad('命名/分类：' + t.id + ' / ' + t.cat);
      }
      if (seenId[t.id]) bad('重复 id：' + t.id);
      if (seenTitle[t.title]) bad('重复名称：' + t.title);
      if (!t.params || !t.example) bad('缺少参数说明或示例：' + t.id);
      seenId[t.id] = true;
      seenTitle[t.title] = true;
    });
    if (tests.length !== 15) bad('工具数量应为 15，实际 ' + tests.length);

    function parse(input, count) {
      var parts = String(input).split(/[,，]/);
      if (parts.length !== count) throw new Error('需要 ' + count + ' 个数值');
      return parts.map(function (part) {
        var token = part.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !isFinite(+token)) {
          throw new Error('不是有效数字：' + token);
        }
        return +token;
      });
    }

    function check(id, input, expected, wantError) {
      var fn = byId[id];
      if (!fn) { bad(id + ' 未注册'); return; }
      try {
        var out = fn.apply(null, parse(input, fn.length));
        if (wantError) bad(id + '(' + input + ') 应报错，却得到 ' + out);
        else if (typeof out !== 'string' || !out.trim() || /NaN|Infinity|undefined/.test(out)) {
          bad(id + '(' + input + ') 输出无效：' + out);
        } else if (String(out) !== expected) {
          bad(id + '(' + input + ') 期望 ' + expected + '，实际 ' + out);
        } else {
          ok(id + '(' + input + ') = ' + out);
        }
      } catch (e) {
        if (wantError) ok(id + '(' + input + ') 已拦截：' + e.message);
        else bad(id + '(' + input + ') 出错：' + e.message);
      }
    }

    // 每个工具一个示例用例，预期结果同时用于核对注册示例
    var cases = [
      ['bike-gear-ratio', '50,16', '齿比：3.125（牙盘 50 齿 ÷ 飞轮 16 齿；牙盘每转 1 圈，后轮转 3.125 圈）'],
      ['bike-gear-range', '34,50,11,32', '最大齿比：4.545（50/11），最小齿比：1.063（34/32），极差：4.278 倍'],
      ['bike-gear-change', '16,18', '齿比变化：-11.11%（同踏频下车速为原来的 88.89%；16 齿 → 18 齿）'],
      ['bike-development', '50,16,2.1', '单圈推进距离：6.563 m（齿比 3.125 × 轮周长 2.1 m）'],
      ['bike-cadence-revs', '85,90', '总踩踏圈数：7650 圈（踏频 85 rpm，时长 90 min）'],
      ['bike-cadence-avg', '60,90,30,75', '加权平均踏频：85 rpm（总时长 90 min，总踩踏 7650 圈；两段踏频 90 / 75 rpm）'],
      ['bike-wheel-size', '622,25', '估算外径：672 mm；轮周长：2.111 m（按 ETRTO 622 + 2 × 25 mm 胎宽估算）'],
      ['bike-wheel-speedo', '2100,2130,30', '实际速度：30.43 km/h（与码表显示相差 +0.43 km/h，+1.43%；设定 2100 mm，实际 2130 mm）'],
      ['bike-chain-length', '410,50,16', '理论节数：98.474 节；取整到偶数节：100 节；链条长度：1270 mm（按 12.7 mm 节距、无后拨张紧器估算）'],
      ['bike-chain-wear', '304.8,306.2', '链条伸长率：0.46%（原始 304.8 mm，实测 306.2 mm，伸长 1.4 mm）'],
      ['bike-chain-speed', '90,50,12.7', '链条线速度：0.953 m/s（踏频 90 rpm，牙盘 50 齿，节距 12.7 mm）'],
      ['bike-pedal-power', '30,80', '踩踏功率：251.33 W（扭矩 30 N·m，踏频 80 rpm；P = 2π × 踏频 × 扭矩 ÷ 60）'],
      ['bike-segment-split', '48,120,4', '每段：12 km / 30 min；分段均速：24 km/h（共 4 段，总里程 48 km，总用时 120 min）'],
      ['bike-segment-grade', '5,250', '平均坡度：+5%（每公里爬升 +50 m；路段 5 km，爬升 +250 m，按距离近似水平距离）'],
      ['bike-climb-rate', '800,45', '平均爬升率：1066.67 m/h（约 17.78 m/min；累计爬升 800 m，用时 45 min）']
    ];
    cases.forEach(function (c) { check(c[0], c[1], c[2], false); });

    // 注册示例必须与示例用例输入一致，且每个注册工具都被覆盖
    cases.forEach(function (c) {
      for (var i = 0; i < tests.length; i++) {
        if (tests[i].id === c[0] && String(tests[i].example) !== c[1]) {
          bad(c[0] + ' 的注册示例应为 ' + c[1] + '，实际 ' + tests[i].example);
        }
      }
    });
    tests.forEach(function (t) {
      if (!cases.some(function (c) { return c[0] === t.id; })) bad(t.id + ' 缺少示例用例');
      var sampleCount = String(t.example).split(/[,，]/).length;
      if (sampleCount !== t.fn.length) {
        bad(t.id + ' 示例参数数 ' + sampleCount + ' 与 fn.length ' + t.fn.length + ' 不一致');
      }
    });

    // 边界、正负号、零值与相等分支
    var edgeCases = [
      ['bike-gear-ratio', '20,60', '齿比：0.333（牙盘 20 齿 ÷ 飞轮 60 齿；牙盘每转 1 圈，后轮转 0.333 圈）'],
      ['bike-gear-ratio', '34,32', '齿比：1.063（牙盘 34 齿 ÷ 飞轮 32 齿；牙盘每转 1 圈，后轮转 1.063 圈）'],
      ['bike-gear-range', '34,34,10,51', '最大齿比：3.4（34/10），最小齿比：0.667（34/51），极差：5.1 倍'],
      ['bike-gear-change', '18,18', '齿比变化：0%（同踏频下车速为原来的 100%；18 齿 → 18 齿）'],
      ['bike-gear-change', '16,32', '齿比变化：-50%（同踏频下车速为原来的 50%；16 齿 → 32 齿）'],
      ['bike-gear-change', '32,16', '齿比变化：+100%（同踏频下车速为原来的 200%；32 齿 → 16 齿）'],
      ['bike-development', '50,16,1', '单圈推进距离：3.125 m（齿比 3.125 × 轮周长 1 m）'],
      ['bike-cadence-revs', '60,0.5', '总踩踏圈数：30 圈（踏频 60 rpm，时长 0.5 min）'],
      ['bike-cadence-avg', '30,80,30,100', '加权平均踏频：90 rpm（总时长 60 min，总踩踏 5400 圈；两段踏频 80 / 100 rpm）'],
      ['bike-wheel-size', '559,40', '估算外径：639 mm；轮周长：2.007 m（按 ETRTO 559 + 2 × 40 mm 胎宽估算）'],
      ['bike-wheel-speedo', '2100,2100,30', '实际速度：30 km/h（与码表显示相差 0 km/h，0%；设定 2100 mm，实际 2100 mm）'],
      ['bike-wheel-speedo', '2100,2050,30', '实际速度：29.29 km/h（与码表显示相差 -0.71 km/h，-2.38%；设定 2100 mm，实际 2050 mm）'],
      ['bike-chain-length', '406.4,44,44', '理论节数：108 节；取整到偶数节：108 节；链条长度：1371.6 mm（按 12.7 mm 节距、无后拨张紧器估算）'],
      ['bike-chain-wear', '304.8,304.8', '链条伸长率：0%（原始 304.8 mm，实测 304.8 mm，伸长 0 mm）'],
      ['bike-chain-wear', '100,101', '链条伸长率：1%（原始 100 mm，实测 101 mm，伸长 1 mm）'],
      ['bike-chain-speed', '60,50,12.7', '链条线速度：0.635 m/s（踏频 60 rpm，牙盘 50 齿，节距 12.7 mm）'],
      ['bike-pedal-power', '0,80', '踩踏功率：0 W（扭矩 0 N·m，踏频 80 rpm；P = 2π × 踏频 × 扭矩 ÷ 60）'],
      ['bike-pedal-power', '32,90', '踩踏功率：301.59 W（扭矩 32 N·m，踏频 90 rpm；P = 2π × 踏频 × 扭矩 ÷ 60）'],
      ['bike-segment-split', '10,60,3', '每段：3.33 km / 20 min；分段均速：10 km/h（共 3 段，总里程 10 km，总用时 60 min）'],
      ['bike-segment-grade', '5,-250', '平均坡度：-5%（每公里爬升 -50 m；路段 5 km，爬升 -250 m，按距离近似水平距离）'],
      ['bike-segment-grade', '5,0', '平均坡度：0%（每公里爬升 0 m；路段 5 km，爬升 0 m，按距离近似水平距离）'],
      ['bike-climb-rate', '600,60', '平均爬升率：600 m/h（约 10 m/min；累计爬升 600 m，用时 60 min）']
    ];
    edgeCases.forEach(function (c) { check(c[0], c[1], c[2], false); });

    // 范围、整数类型与逻辑校验（全部为合法数字 token，确保由工具自身拦截）
    var badCases = [
      ['bike-gear-ratio', '19,16'], ['bike-gear-ratio', '50,61'], ['bike-gear-ratio', '50,0'],
      ['bike-gear-ratio', '50.5,16'], ['bike-gear-ratio', '50,16.5'],
      ['bike-gear-range', '50,34,11,32'], ['bike-gear-range', '34,50,32,11'],
      ['bike-gear-range', '34,50,11,11'], ['bike-gear-range', '34,50,11,32.5'],
      ['bike-gear-range', '19,50,11,32'], ['bike-gear-range', '34,61,11,32'],
      ['bike-gear-range', '34,50,8,32'], ['bike-gear-range', '34,50,11,61'],
      ['bike-gear-change', '8,16'], ['bike-gear-change', '16,61'],
      ['bike-gear-change', '16,8'], ['bike-gear-change', '16.5,18'], ['bike-gear-change', '16,18.5'],
      ['bike-development', '50,16,0.4'], ['bike-development', '50,16,3.6'],
      ['bike-development', '19,16,2.1'], ['bike-development', '50,61,2.1'],
      ['bike-development', '50,8,2.1'], ['bike-development', '50,16.5,2.1'],
      ['bike-cadence-revs', '19,90'], ['bike-cadence-revs', '221,90'],
      ['bike-cadence-revs', '85,0'], ['bike-cadence-revs', '85,601'], ['bike-cadence-revs', '85,0.05'],
      ['bike-cadence-avg', '0,90,30,75'], ['bike-cadence-avg', '60,19,30,75'],
      ['bike-cadence-avg', '60,90,0,75'], ['bike-cadence-avg', '60,90,30,221'],
      ['bike-cadence-avg', '60,90,30,0.05'], ['bike-cadence-avg', '60,90,601,75'],
      ['bike-wheel-size', '199,25'], ['bike-wheel-size', '701,25'],
      ['bike-wheel-size', '622,17'], ['bike-wheel-size', '622,81'],
      ['bike-wheel-size', '622.5,25'], ['bike-wheel-size', '622,25.5'],
      ['bike-wheel-speedo', '999,2100,30'], ['bike-wheel-speedo', '3001,2100,30'],
      ['bike-wheel-speedo', '2100,999,30'], ['bike-wheel-speedo', '2100,3001,30'],
      ['bike-wheel-speedo', '2100,2130,0'], ['bike-wheel-speedo', '2100,2130,121'],
      ['bike-chain-length', '299,50,16'], ['bike-chain-length', '651,50,16'],
      ['bike-chain-length', '410,19,16'], ['bike-chain-length', '410,61,16'],
      ['bike-chain-length', '410,50,8'], ['bike-chain-length', '410,50,61'],
      ['bike-chain-length', '299.9,50,16'], ['bike-chain-length', '410,50.5,16'],
      ['bike-chain-length', '410,50,16.5'],
      ['bike-chain-wear', '99,100'], ['bike-chain-wear', '2001,2001'],
      ['bike-chain-wear', '300,299'], ['bike-chain-wear', '100,2001'],
      ['bike-chain-wear', '304.8,304.79'],
      ['bike-chain-speed', '19,50,12.7'], ['bike-chain-speed', '221,50,12.7'],
      ['bike-chain-speed', '90,19,12.7'], ['bike-chain-speed', '90,61,12.7'],
      ['bike-chain-speed', '90,50,5.9'], ['bike-chain-speed', '90,50,15.1'],
      ['bike-chain-speed', '90,50.5,12.7'],
      ['bike-pedal-power', '-0.1,80'], ['bike-pedal-power', '300.1,80'],
      ['bike-pedal-power', '30,0'], ['bike-pedal-power', '30,220.1'],
      ['bike-segment-split', '0,120,4'], ['bike-segment-split', '1001,120,4'],
      ['bike-segment-split', '48,0,4'], ['bike-segment-split', '48,6001,4'],
      ['bike-segment-split', '48,120,0'], ['bike-segment-split', '48,120,101'],
      ['bike-segment-split', '48,120,2.5'],
      ['bike-segment-grade', '0,250'], ['bike-segment-grade', '201,250'],
      ['bike-segment-grade', '5,3001'], ['bike-segment-grade', '5,-3001'],
      ['bike-climb-rate', '0,45'], ['bike-climb-rate', '5001,45'],
      ['bike-climb-rate', '800,0'], ['bike-climb-rate', '800,601']
    ];
    badCases.forEach(function (c) { check(c[0], c[1], null, true); });

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
