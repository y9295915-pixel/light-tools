/* gears.js - 机械齿轮、带轮、链轮几何与运动学计算（20 项）
 * 依赖全局 calc(id, cat, name, desc, sample, fn)（见 calc.js）：按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 gear- 前缀并注册到 eng 分类；经典脚本 IIFE，需在 calc.js 之后加载。
 *
 * 单位约定：
 *   长度、直径、中心距、带长用 mm；模数 mm；角度 °；转速 rpm；角速度 rad/s；
 *   线速度、带速 m/s；啮合频率、皮带循环频率 Hz；齿数、跨齿数用 齿（整数）；滑动率 %。
 * 计算范围：
 *   仅计算几何尺寸与运动学量，不含承载能力、强度、寿命、功率校核或选型建议。
 *   machining.js 的 mach-gear-* 与 cycling.js 的 bike-* 已覆盖的指标不在本文件重复注册。
 *
 * 自测：node gears.js
 */
(function (root) {
  'use strict';

  var isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  var entries = [];
  var calc = root.calc;
  if (isMain) {
    calc = function (id, cat, name, desc, sample, fn) {
      entries.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, fn: fn });
    };
  }
  if (typeof calc !== 'function') throw new Error('缺少全局 calc 注册函数');

  function fail(message) { throw new Error(message); }

  function fmt(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function range(value, label, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    }
    return value;
  }

  function integer(value, label, min, max) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      fail(label + '必须是 ' + min + ' 到 ' + max + ' 之间的整数');
    }
    return value;
  }

  function rad(deg) { return deg * Math.PI / 180; }

  function toothCount(value, label) { return integer(value, label, 4, 1000); }

  function moduleSize(value) { return range(value, '模数', 0.1, 100); }

  function pressureAngle(value) { return range(value, '压力角', 10, 35); }

  function rpm(value, label) { return range(value, label, 0.001, 200000); }

  /* ---------- 齿轮 ---------- */

  calc('gear-angular-pitch', 'eng', '齿轮齿距角',
    '输入齿数 z（4~1000 的整数）；θ = 360°/z', '20',
    function (z) {
      toothCount(z, '齿数');
      return '齿距角 θ = ' + fmt(360 / z) + '°（' + z + ' 齿均分一周）';
    });

  calc('gear-tooth-height', 'eng', '齿轮齿高尺寸',
    '输入模数 m mm（0.1~100）；ha = m，hf = 1.25m，h = 2.25m（标准齿制）', '2',
    function (m) {
      moduleSize(m);
      return '齿顶高 ha = ' + fmt(m) + ' mm；齿根高 hf = ' + fmt(1.25 * m) +
        ' mm；全齿高 h = ' + fmt(2.25 * m) + ' mm（标准齿制，c* = 0.25）';
    });

  calc('gear-base-diameter', 'eng', '齿轮基圆直径',
    '输入模数 m mm（0.1~100）、齿数 z（4~1000 的整数）、压力角 α °（10~35）；db = m·z·cosα', '2,20,20',
    function (m, z, alpha) {
      moduleSize(m);
      toothCount(z, '齿数');
      pressureAngle(alpha);
      var d = m * z;
      return '基圆直径 db = ' + fmt(d * Math.cos(rad(alpha))) + ' mm（d = ' + fmt(d) +
        ' mm，α = ' + fmt(alpha) + '°）';
    });

  calc('gear-angular-velocity', 'eng', '齿轮角速度',
    '输入转速 n rpm（0.001~200000）；ω = 2πn/60', '1500',
    function (n) {
      rpm(n, '转速');
      return '角速度 ω = ' + fmt(2 * Math.PI * n / 60) + ' rad/s（转速 ' + fmt(n) + ' rpm）';
    });

  calc('gear-pitch-speed', 'eng', '齿轮分度圆线速度',
    '输入模数 m mm（0.1~100）、齿数 z（4~1000 的整数）、转速 n rpm（0.001~200000）；v = π·m·z·n/60000', '2,20,1500',
    function (m, z, n) {
      moduleSize(m);
      toothCount(z, '齿数');
      rpm(n, '转速');
      return '分度圆线速度 v = ' + fmt(Math.PI * m * z * n / 60000) + ' m/s（d = ' + fmt(m * z) +
        ' mm，n = ' + fmt(n) + ' rpm）';
    });

  calc('gear-mesh-frequency', 'eng', '齿轮啮合频率',
    '输入转速 n rpm（0.001~200000）、齿数 z（4~1000 的整数）；f = n·z/60', '1500,20',
    function (n, z) {
      rpm(n, '转速');
      toothCount(z, '齿数');
      return '啮合频率 f = ' + fmt(n * z / 60) + ' Hz（转速 ' + fmt(n) + ' rpm，' + z + ' 齿）';
    });

  calc('gear-train-ratio', 'eng', '两级齿轮组传动',
    '输入转速 n1 rpm（0.001~200000）、第一级主动轮齿数、从动轮齿数、第二级主动轮齿数、从动轮齿数（齿数均为 4~1000 的整数）；i = (z2/z1)·(z4/z3)，n2 = n1/i',
    '1500,20,40,20,60',
    function (n1, z1, z2, z3, z4) {
      rpm(n1, '输入转速');
      toothCount(z1, '第一级主动轮齿数');
      toothCount(z2, '第一级从动轮齿数');
      toothCount(z3, '第二级主动轮齿数');
      toothCount(z4, '第二级从动轮齿数');
      var i = (z2 / z1) * (z4 / z3);
      return '总传动比 i = ' + fmt(i) + '；输出转速 n2 = ' + fmt(n1 / i) +
        ' rpm（两级均为外啮合，输出与输入同向）';
    });

  calc('gear-helical-diameter', 'eng', '斜齿轮分度圆直径',
    '输入法向模数 mn mm（0.1~100）、齿数 z（4~1000 的整数）、螺旋角 β °（0~45）；d = mn·z/cosβ', '2,20,15',
    function (mn, z, beta) {
      moduleSize(mn);
      toothCount(z, '齿数');
      range(beta, '螺旋角', 0, 45);
      var d = mn * z / Math.cos(rad(beta));
      return '分度圆直径 d = ' + fmt(d) + ' mm（法向模数 mn = ' + fmt(mn) + ' mm，z = ' + z +
        '，β = ' + fmt(beta) + '°）';
    });

  calc('gear-equivalent-teeth', 'eng', '斜齿轮当量齿数',
    '输入齿数 z（4~1000 的整数）、螺旋角 β °（0~45）；zv = z/cos³β', '20,15',
    function (z, beta) {
      toothCount(z, '齿数');
      range(beta, '螺旋角', 0, 45);
      var c = Math.cos(rad(beta));
      return '当量齿数 zv = ' + fmt(z / (c * c * c)) + '（z = ' + z + '，β = ' + fmt(beta) + '°）';
    });

  calc('gear-contact-ratio', 'eng', '直齿轮端面重合度',
    '输入模数 m mm（0.1~100）、主动轮齿数、从动轮齿数（4~1000 的整数）、压力角 α °（10~35）；标准齿顶高，εα = [√(ra1²−rb1²)+√(ra2²−rb2²)−a·sinα]/(π·m·cosα)',
    '2,20,40,20',
    function (m, z1, z2, alpha) {
      moduleSize(m);
      toothCount(z1, '主动轮齿数');
      toothCount(z2, '从动轮齿数');
      pressureAngle(alpha);
      var r = rad(alpha);
      var a = m * (z1 + z2) / 2;
      var da1 = m * (z1 + 2);
      var da2 = m * (z2 + 2);
      var db1 = m * z1 * Math.cos(r);
      var db2 = m * z2 * Math.cos(r);
      var path1 = da1 * da1 - db1 * db1;
      var path2 = da2 * da2 - db2 * db2;
      if (path1 <= 0 || path2 <= 0) fail('齿顶圆必须大于基圆，请检查齿数与压力角');
      var eps = (0.5 * (Math.sqrt(path1) + Math.sqrt(path2)) - a * Math.sin(r)) /
        (Math.PI * m * Math.cos(r));
      return '端面重合度 εα = ' + fmt(eps) + '（m = ' + fmt(m) + ' mm，z1 = ' + z1 +
        '，z2 = ' + z2 + '，α = ' + fmt(alpha) + '°）';
    });

  calc('gear-span-measurement', 'eng', '齿轮公法线长度',
    '输入模数 m mm（0.1~100）、齿数 z（4~1000 的整数）、压力角 α °（10~35）；k = round(z·α/180 + 0.5)，W = m·cosα·[π(k−0.5) + z·invα]，invα = tanα − α(rad)',
    '2,20,20',
    function (m, z, alpha) {
      moduleSize(m);
      toothCount(z, '齿数');
      pressureAngle(alpha);
      var r = rad(alpha);
      var k = Math.round(z * alpha / 180 + 0.5);
      if (k < 1 || k > z) fail('计算得到的跨齿数超出齿数范围');
      var w = m * Math.cos(r) * (Math.PI * (k - 0.5) + z * (Math.tan(r) - r));
      return '跨齿数 k = ' + k + '；公法线长度 W = ' + fmt(w) + ' mm（m = ' + fmt(m) +
        ' mm，z = ' + z + '，α = ' + fmt(alpha) + '°）';
    });

  /* ---------- 带轮 ---------- */

  calc('gear-belt-speed-ratio', 'eng', '带传动从动轮转速',
    '输入主动轮转速 n1 rpm（0.001~200000）、主动轮直径 d1 mm（10~2000）、从动轮直径 d2 mm（10~2000）、滑动率 %（0~20）；i = d2/d1，n2 = n1·d1/d2·(1−滑动率/100)',
    '1500,100,200,2',
    function (n1, d1, d2, slip) {
      rpm(n1, '主动轮转速');
      range(d1, '主动轮直径', 10, 2000);
      range(d2, '从动轮直径', 10, 2000);
      range(slip, '滑动率', 0, 20);
      var n2 = n1 * d1 / d2 * (1 - slip / 100);
      return '传动比 i = ' + fmt(d2 / d1) + '；从动轮转速 n2 = ' + fmt(n2) +
        ' rpm（主动轮 ' + fmt(d1) + ' mm → 从动轮 ' + fmt(d2) + ' mm，滑动率 ' + fmt(slip) + '%）';
    });

  calc('gear-belt-length', 'eng', '开口带长度',
    '输入带轮1直径 D1 mm（10~2000）、带轮2直径 D2 mm（10~2000）、中心距 C mm（10~10000，且 C > |D2−D1|/2）；L = 2C + π(D1+D2)/2 + (D2−D1)²/(4C)',
    '100,200,400',
    function (d1, d2, c) {
      range(d1, '带轮1直径', 10, 2000);
      range(d2, '带轮2直径', 10, 2000);
      range(c, '中心距', 10, 10000);
      if (!(c > Math.abs(d2 - d1) / 2)) fail('中心距必须大于两带轮半径差 |D2−D1|/2');
      var length = 2 * c + Math.PI * (d1 + d2) / 2 + Math.pow(d2 - d1, 2) / (4 * c);
      return '开口带长度 L = ' + fmt(length) + ' mm（D1 = ' + fmt(d1) + ' mm，D2 = ' +
        fmt(d2) + ' mm，C = ' + fmt(c) + ' mm）';
    });

  calc('gear-belt-center', 'eng', '开口带中心距',
    '输入带长 L mm（100~100000）、带轮1直径 D1 mm（10~2000）、带轮2直径 D2 mm（10~2000）；B = 2L − π(D1+D2)，C = [B + √(B² − 8(D2−D1)²)]/8（取物理可行的大根）',
    '1000,100,200',
    function (length, d1, d2) {
      range(length, '带长', 100, 100000);
      range(d1, '带轮1直径', 10, 2000);
      range(d2, '带轮2直径', 10, 2000);
      var b = 2 * length - Math.PI * (d1 + d2);
      var disc = b * b - 8 * Math.pow(d2 - d1, 2);
      if (!(b > 0) || disc < 0) fail('带长过短，无法构成开口带传动');
      var c = (b + Math.sqrt(disc)) / 8;
      if (!(c > Math.abs(d2 - d1) / 2)) fail('带长过短，无法构成开口带传动');
      return '中心距 C = ' + fmt(c) + ' mm（带长 L = ' + fmt(length) + ' mm，D1 = ' +
        fmt(d1) + ' mm，D2 = ' + fmt(d2) + ' mm）';
    });

  calc('gear-belt-wrap-angle', 'eng', '小带轮包角',
    '输入小带轮直径 D1 mm（10~2000）、大带轮直径 D2 mm（10~2000，且 D1 ≤ D2）、中心距 C mm（10~10000，且 C > (D2−D1)/2）；α1 = 180° − 2·arcsin[(D2−D1)/(2C)]，α2 = 360° − α1',
    '100,200,400',
    function (d1, d2, c) {
      range(d1, '小带轮直径', 10, 2000);
      range(d2, '大带轮直径', 10, 2000);
      range(c, '中心距', 10, 10000);
      if (d1 > d2) fail('小带轮直径不能大于大带轮直径');
      if (!(c > (d2 - d1) / 2)) fail('中心距必须大于 (D2−D1)/2');
      var a1 = 180 - 2 * Math.asin((d2 - d1) / (2 * c)) / rad(1);
      return '小带轮包角 α1 = ' + fmt(a1) + '°；大带轮包角 α2 = ' + fmt(360 - a1) +
        '°（D1 = ' + fmt(d1) + ' mm，D2 = ' + fmt(d2) + ' mm，C = ' + fmt(c) + ' mm）';
    });

  calc('gear-belt-speed', 'eng', '带传动带速',
    '输入带轮直径 D mm（10~2000）、主动轮转速 n rpm（0.001~200000）；v = π·D·n/60000', '100,1500',
    function (d, n) {
      range(d, '带轮直径', 10, 2000);
      rpm(n, '转速');
      return '带速 v = ' + fmt(Math.PI * d * n / 60000) + ' m/s（带轮直径 ' + fmt(d) +
        ' mm，转速 ' + fmt(n) + ' rpm）';
    });

  calc('gear-belt-frequency', 'eng', '皮带循环频率',
    '输入带轮1直径 D1 mm（10~2000）、带轮2直径 D2 mm（10~2000）、中心距 C mm（10~10000，且 C > |D2−D1|/2）、主动轮转速 n1 rpm（0.001~200000）；按开口带长 L 与带速 v 计算 f = v/(L/1000)',
    '100,200,400,1500',
    function (d1, d2, c, n1) {
      range(d1, '带轮1直径', 10, 2000);
      range(d2, '带轮2直径', 10, 2000);
      range(c, '中心距', 10, 10000);
      rpm(n1, '主动轮转速');
      if (!(c > Math.abs(d2 - d1) / 2)) fail('中心距必须大于两带轮半径差 |D2−D1|/2');
      var length = 2 * c + Math.PI * (d1 + d2) / 2 + Math.pow(d2 - d1, 2) / (4 * c);
      var speed = Math.PI * d1 * n1 / 60000;
      return '皮带循环频率 f = ' + fmt(speed / (length / 1000)) + ' Hz（带长 ' + fmt(length) +
        ' mm，带速 ' + fmt(speed) + ' m/s）';
    });

  /* ---------- 链轮 ---------- */

  calc('gear-sprocket-pitch-dia', 'eng', '链轮分度圆直径',
    '输入链条节距 p mm（3~200）、齿数 z（6~200 的整数）；d = p/sin(180°/z)', '12.7,20',
    function (p, z) {
      range(p, '节距', 3, 200);
      integer(z, '齿数', 6, 200);
      return '分度圆直径 d = ' + fmt(p / Math.sin(Math.PI / z)) + ' mm（节距 p = ' +
        fmt(p) + ' mm，齿数 z = ' + z + '）';
    });

  calc('gear-sprocket-tip-dia', 'eng', '链轮齿顶圆直径',
    '输入链条节距 p mm（3~200）、齿数 z（6~200 的整数）；da = p·[0.54 + cot(180°/z)]', '12.7,20',
    function (p, z) {
      range(p, '节距', 3, 200);
      integer(z, '齿数', 6, 200);
      var da = p * (0.54 + 1 / Math.tan(Math.PI / z));
      return '齿顶圆直径 da = ' + fmt(da) + ' mm（节距 p = ' + fmt(p) +
        ' mm，齿数 z = ' + z + '）';
    });

  calc('gear-sprocket-root-dia', 'eng', '链轮齿根圆直径',
    '输入链条节距 p mm（3~200）、齿数 z（6~200 的整数）、滚子直径 d1 mm（0.1~100，且 d1 小于分度圆直径）；d = p/sin(180°/z)，df = d − d1',
    '12.7,20,8',
    function (p, z, roller) {
      range(p, '节距', 3, 200);
      integer(z, '齿数', 6, 200);
      range(roller, '滚子直径', 0.1, 100);
      var d = p / Math.sin(Math.PI / z);
      if (!(roller < d)) fail('滚子直径必须小于链轮分度圆直径');
      return '齿根圆直径 df = ' + fmt(d - roller) + ' mm（分度圆直径 ' + fmt(d) +
        ' mm − 滚子直径 ' + fmt(roller) + ' mm）';
    });

  /* ---------- Node 自测：模拟全局 calc 的逗号数字解析 ---------- */

  function selfTest() {
    var passed = 0;
    var total = 0;

    function run(id, input) {
      var entry = null;
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].id === id) { entry = entries[i]; break; }
      }
      if (!entry) fail('未注册工具：' + id);
      var parts = String(input).split(',');
      if (parts.length !== entry.fn.length) fail('参数个数不正确');
      var nums = parts.map(function (token) {
        token = token.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) fail('不是有效数字：' + token);
        var number = Number(token);
        if (!Number.isFinite(number)) fail('数值超出有限范围');
        return number;
      });
      var result = entry.fn.apply(null, nums);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) fail('计算结果无效');
      return String(result);
    }

    function ok(id, input, expected) {
      total += 1;
      try {
        var output = run(id, input);
        if (output === expected) {
          passed += 1;
        } else {
          console.error('失败 ' + id + '("' + input + '")：得到 ' + output + '，期望 ' + expected);
        }
      } catch (error) {
        console.error('失败 ' + id + '("' + input + '")：意外抛错 ' + error.message);
      }
    }

    function bad(id, input, pattern) {
      total += 1;
      try {
        run(id, input);
        console.error('失败 ' + id + '("' + input + '")：应当抛出错误');
      } catch (error) {
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) &&
            (!pattern || pattern.test(error.message))) {
          passed += 1;
        } else {
          console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期 ' +
            (error && error.message));
        }
      }
    }

    total += 1;
    if (entries.length === 20) passed += 1;
    else console.error('失败：应注册 20 个工具，实际 ' + entries.length);

    total += 1;
    var ids = entries.map(function (entry) { return entry.id; });
    if (ids.every(function (id, index) { return ids.indexOf(id) === index; })) passed += 1;
    else console.error('失败：工具 id 存在重复');

    entries.forEach(function (entry) {
      total += 1;
      if (/^gear-/.test(entry.id) && entry.cat === 'eng' && entry.name && entry.desc &&
          entry.sample && entry.fn.length > 0) {
        passed += 1;
      } else {
        console.error('失败：工具定义不完整 ' + entry.id);
      }
    });

    var samples = [
      ['gear-angular-pitch', '20', '齿距角 θ = 18°（20 齿均分一周）'],
      ['gear-tooth-height', '2', '齿顶高 ha = 2 mm；齿根高 hf = 2.5 mm；全齿高 h = 4.5 mm（标准齿制，c* = 0.25）'],
      ['gear-base-diameter', '2,20,20', '基圆直径 db = 37.5877048314 mm（d = 40 mm，α = 20°）'],
      ['gear-angular-velocity', '1500', '角速度 ω = 157.079632679 rad/s（转速 1500 rpm）'],
      ['gear-pitch-speed', '2,20,1500', '分度圆线速度 v = 3.14159265359 m/s（d = 40 mm，n = 1500 rpm）'],
      ['gear-mesh-frequency', '1500,20', '啮合频率 f = 500 Hz（转速 1500 rpm，20 齿）'],
      ['gear-train-ratio', '1500,20,40,20,60', '总传动比 i = 6；输出转速 n2 = 250 rpm（两级均为外啮合，输出与输入同向）'],
      ['gear-helical-diameter', '2,20,15', '分度圆直径 d = 41.4110472164 mm（法向模数 mn = 2 mm，z = 20，β = 15°）'],
      ['gear-equivalent-teeth', '20,15', '当量齿数 zv = 22.1921133187（z = 20，β = 15°）'],
      ['gear-contact-ratio', '2,20,40,20', '端面重合度 εα = 1.63518596357（m = 2 mm，z1 = 20，z2 = 40，α = 20°）'],
      ['gear-span-measurement', '2,20,20', '跨齿数 k = 3；公法线长度 W = 15.320878752 mm（m = 2 mm，z = 20，α = 20°）'],
      ['gear-belt-speed-ratio', '1500,100,200,2', '传动比 i = 2；从动轮转速 n2 = 735 rpm（主动轮 100 mm → 从动轮 200 mm，滑动率 2%）'],
      ['gear-belt-length', '100,200,400', '开口带长度 L = 1277.48889804 mm（D1 = 100 mm，D2 = 200 mm，C = 400 mm）'],
      ['gear-belt-center', '1000,100,200', '中心距 C = 259.564797802 mm（带长 L = 1000 mm，D1 = 100 mm，D2 = 200 mm）'],
      ['gear-belt-wrap-angle', '100,200,400', '小带轮包角 α1 = 165.638488437°；大带轮包角 α2 = 194.361511563°（D1 = 100 mm，D2 = 200 mm，C = 400 mm）'],
      ['gear-belt-speed', '100,1500', '带速 v = 7.85398163397 m/s（带轮直径 100 mm，转速 1500 rpm）'],
      ['gear-belt-frequency', '100,200,400,1500', '皮带循环频率 f = 6.14798425727 Hz（带长 1277.48889804 mm，带速 7.85398163397 m/s）'],
      ['gear-sprocket-pitch-dia', '12.7,20', '分度圆直径 d = 81.184155913 mm（节距 p = 12.7 mm，齿数 z = 20）'],
      ['gear-sprocket-tip-dia', '12.7,20', '齿顶圆直径 da = 87.0426442364 mm（节距 p = 12.7 mm，齿数 z = 20）'],
      ['gear-sprocket-root-dia', '12.7,20,8', '齿根圆直径 df = 73.184155913 mm（分度圆直径 81.184155913 mm − 滚子直径 8 mm）']
    ];
    samples.forEach(function (row) { ok(row[0], row[1], row[2]); });

    // 边界值、非法齿数、角度、几何约束
    bad('gear-angular-pitch', '3', /齿数必须是 4 到 1000 之间的整数/);
    bad('gear-angular-pitch', '20.5', /齿数必须是 4 到 1000 之间的整数/);
    bad('gear-tooth-height', '0', /模数必须在 0\.1 到 100 之间/);
    bad('gear-base-diameter', '2,3,20', /齿数必须是 4 到 1000 之间的整数/);
    bad('gear-base-diameter', '2,20,40', /压力角必须在 10 到 35 之间/);
    bad('gear-angular-velocity', '0', /转速必须在 0\.001 到 200000 之间/);
    bad('gear-pitch-speed', '2,20,200001', /转速必须在 0\.001 到 200000 之间/);
    bad('gear-mesh-frequency', '1500,20.5', /齿数必须是 4 到 1000 之间的整数/);
    bad('gear-train-ratio', '1500,20,40,20,3', /第二级从动轮齿数必须是 4 到 1000 之间的整数/);
    bad('gear-train-ratio', '0,20,40,20,60', /输入转速必须在 0\.001 到 200000 之间/);
    bad('gear-helical-diameter', '2,20,46', /螺旋角必须在 0 到 45 之间/);
    bad('gear-equivalent-teeth', '3,15', /齿数必须是 4 到 1000 之间的整数/);
    bad('gear-equivalent-teeth', '20,-1', /螺旋角必须在 0 到 45 之间/);
    bad('gear-contact-ratio', '2,20,3,20', /从动轮齿数必须是 4 到 1000 之间的整数/);
    bad('gear-contact-ratio', '2,20,40,36', /压力角必须在 10 到 35 之间/);
    bad('gear-span-measurement', '2,20,9', /压力角必须在 10 到 35 之间/);
    bad('gear-belt-speed-ratio', '1500,100,200,21', /滑动率必须在 0 到 20 之间/);
    bad('gear-belt-speed-ratio', '1500,9,200,2', /主动轮直径必须在 10 到 2000 之间/);
    bad('gear-belt-length', '100,200,49', /中心距必须大于两带轮半径差/);
    bad('gear-belt-center', '500,100,200', /带长过短，无法构成开口带传动/);
    bad('gear-belt-wrap-angle', '200,100,400', /小带轮直径不能大于大带轮直径/);
    bad('gear-belt-wrap-angle', '100,300,99', /中心距必须大于 \(D2−D1\)\/2/);
    bad('gear-belt-speed', '9,1500', /带轮直径必须在 10 到 2000 之间/);
    bad('gear-belt-frequency', '100,200,400,0', /主动轮转速必须在 0\.001 到 200000 之间/);
    bad('gear-belt-frequency', '100,200,49,1500', /中心距必须大于两带轮半径差/);
    bad('gear-sprocket-pitch-dia', '12.7,5', /齿数必须是 6 到 200 之间的整数/);
    bad('gear-sprocket-tip-dia', '12.7,201', /齿数必须是 6 到 200 之间的整数/);
    bad('gear-sprocket-root-dia', '12.7,20,0', /滚子直径必须在 0\.1 到 100 之间/);
    bad('gear-sprocket-root-dia', '12.7,20,100', /滚子直径必须小于链轮分度圆直径/);

    if (passed === total) console.log('自测通过：' + passed + '/' + total);
    else {
      console.error('自测失败：' + (total - passed) + '/' + total);
      process.exitCode = 1;
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
