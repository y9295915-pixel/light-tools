/* sections.js - 工程截面几何特性（纯教学几何：形心、惯性矩、截面模量、平行轴移轴）
 * 仅作几何计算练习，不提供承载力、强度、稳定或选型建议。
 * 依赖 calc.js 提供的全局 calc(id, cat, name, desc, sample, fn)。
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

  var MAX_DIM = 1e6, MAX_A = 1e12, MAX_I = 1e24;

  function fail(message) { throw new Error(message); }

  function fmt(value) {
    if (!Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function pos(value, label) {
    if (!(value > 0)) fail(label + ' 必须大于 0');
    return value;
  }

  function cap(value, label, max, text) {
    if (value > max) fail(label + ' 超出范围（须不超过 ' + text + '）');
    return value;
  }

  function dim(value, label) { return cap(pos(value, label), label, MAX_DIM, '1e6 mm'); }
  function area(value, label) { return cap(pos(value, label), label, MAX_A, '1e12 mm²'); }
  function inertia(value, label) { return cap(pos(value, label), label, MAX_I, '1e24 mm⁴'); }

  function nonNeg(value, label, max, text) {
    if (!(value >= 0)) fail(label + ' 不能为负');
    return cap(value, label, max, text);
  }

  /* ---------- 截面几何特性 ---------- */

  calc('section-rect', 'eng', '矩形截面几何特性',
    '宽 b mm,高 h mm（均>0且≤1e6）；形心在几何中心；输出面积 A、形心坐标 xc/yc、惯性矩 Ix/Iy、截面模量 Wx/Wy、惯性半径 ix/iy',
    '100,200', function (b, h) {
      dim(b, '宽 b'); dim(h, '高 h');
      var A = b * h, xc = b / 2, yc = h / 2;
      var Ix = b * h * h * h / 12, Iy = h * b * b * b / 12;
      return 'A = ' + fmt(A) + ' mm²；xc = ' + fmt(xc) + ' mm，yc = ' + fmt(yc) + ' mm；Ix = ' + fmt(Ix) + ' mm⁴，Wx = ' + fmt(Ix / yc) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴，Wy = ' + fmt(Iy / xc) + ' mm³；ix = ' + fmt(Math.sqrt(Ix / A)) + ' mm，iy = ' + fmt(Math.sqrt(Iy / A)) + ' mm';
    });

  calc('section-triangle', 'eng', '三角形截面几何特性',
    '底 b mm,高 h mm（均>0且≤1e6）；形心距底边 h/3；输出 A、yc、形心轴惯性矩 Ix、对底边边缘 W底、对顶点边缘 W顶',
    '60,80', function (b, h) {
      dim(b, '底 b'); dim(h, '高 h');
      var A = b * h / 2, yc = h / 3, Ix = b * h * h * h / 36;
      return 'A = ' + fmt(A) + ' mm²；形心距底边 yc = ' + fmt(yc) + ' mm；Ix = ' + fmt(Ix) + ' mm⁴；W底 = ' + fmt(Ix / yc) + ' mm³，W顶 = ' + fmt(Ix / (h - yc)) + ' mm³';
    });

  calc('section-circle', 'eng', '圆形截面几何特性',
    '直径 d mm（>0且≤1e6）；输出 A、Ix=Iy、极惯性矩 Ip、Wx=Wy、抗扭截面模量 Wp、惯性半径 i',
    '100', function (d) {
      dim(d, '直径 d');
      var A = Math.PI * d * d / 4, I = Math.PI * d * d * d * d / 64, Ip = 2 * I;
      return 'A = ' + fmt(A) + ' mm²；Ix = Iy = ' + fmt(I) + ' mm⁴；Ip = ' + fmt(Ip) + ' mm⁴；Wx = Wy = ' + fmt(I / (d / 2)) + ' mm³；Wp = ' + fmt(Ip / (d / 2)) + ' mm³；i = ' + fmt(Math.sqrt(I / A)) + ' mm';
    });

  calc('section-ring', 'eng', '圆环截面几何特性',
    '外径 D mm,内径 d mm（0<d<D≤1e6）；输出 A、Ix=Iy、Ip、Wx=Wy、Wp、i',
    '100,80', function (D, d) {
      dim(D, '外径 D'); dim(d, '内径 d');
      if (!(d < D)) fail('内径 d 必须小于外径 D');
      var q = D * D * D * D - d * d * d * d;
      var A = Math.PI * (D * D - d * d) / 4, I = Math.PI * q / 64, Ip = 2 * I;
      return 'A = ' + fmt(A) + ' mm²；Ix = Iy = ' + fmt(I) + ' mm⁴；Ip = ' + fmt(Ip) + ' mm⁴；Wx = Wy = ' + fmt(I / (D / 2)) + ' mm³；Wp = ' + fmt(Ip / (D / 2)) + ' mm³；i = ' + fmt(Math.sqrt(I / A)) + ' mm';
    });

  calc('section-hollow-rect', 'eng', '矩形空心截面几何特性',
    '外宽 B mm,外高 H mm,内宽 b mm,内高 h mm（0<b<B≤1e6,0<h<H≤1e6，内外同形心）；输出 A、Ix、Wx、Iy、Wy',
    '120,200,100,160', function (B, H, b, h) {
      dim(B, '外宽 B'); dim(H, '外高 H'); dim(b, '内宽 b'); dim(h, '内高 h');
      if (!(b < B)) fail('内宽 b 必须小于外宽 B');
      if (!(h < H)) fail('内高 h 必须小于外高 H');
      var A = B * H - b * h;
      var Ix = (B * H * H * H - b * h * h * h) / 12, Iy = (H * B * B * B - h * b * b * b) / 12;
      return 'A = ' + fmt(A) + ' mm²；Ix = ' + fmt(Ix) + ' mm⁴，Wx = ' + fmt(Ix / (H / 2)) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴，Wy = ' + fmt(Iy / (B / 2)) + ' mm³';
    });

  calc('section-i', 'eng', '工字形截面几何特性',
    '翼缘宽 B mm,总高 H mm,腹板厚 tw mm,翼缘厚 tf mm（0<tw<B,0<2tf<H,均≤1e6）；对称工字形，形心在 H/2；输出 A、Ix、Wx、Iy、Wy',
    '100,200,8,12', function (B, H, tw, tf) {
      dim(B, '翼缘宽 B'); dim(H, '总高 H'); dim(tw, '腹板厚 tw'); dim(tf, '翼缘厚 tf');
      if (!(tw < B)) fail('腹板厚 tw 必须小于翼缘宽 B');
      if (!(2 * tf < H)) fail('翼缘厚 tf 必须小于 H/2');
      var hw = H - 2 * tf, A = 2 * B * tf + tw * hw;
      var Ix = (B * H * H * H - (B - tw) * hw * hw * hw) / 12;
      var Iy = (2 * tf * B * B * B + hw * tw * tw * tw) / 12;
      return 'A = ' + fmt(A) + ' mm²；Ix = ' + fmt(Ix) + ' mm⁴，Wx = ' + fmt(Ix / (H / 2)) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴，Wy = ' + fmt(Iy / (B / 2)) + ' mm³';
    });

  calc('section-channel', 'eng', '槽形截面几何特性',
    '总高 H mm,翼缘宽 B mm,腹板厚 tw mm,翼缘厚 tf mm（0<tw<B,0<2tf<H,均≤1e6）；腹板在左、开口朝右；输出 A、形心距腹板背面 xc、Ix、Wx、形心竖轴惯性矩 Iy',
    '200,80,8,12', function (H, B, tw, tf) {
      dim(H, '总高 H'); dim(B, '翼缘宽 B'); dim(tw, '腹板厚 tw'); dim(tf, '翼缘厚 tf');
      if (!(tw < B)) fail('腹板厚 tw 必须小于翼缘宽 B');
      if (!(2 * tf < H)) fail('翼缘厚 tf 必须小于 H/2');
      var hw = H - 2 * tf, bw = B - tw;
      var A = B * H - bw * hw;
      var Q = B * H * (B / 2) - bw * hw * (tw + bw / 2);
      var xc = Q / A;
      var Ix = (B * H * H * H - bw * hw * hw * hw) / 12;
      var Iy = (H * B * B * B - hw * bw * bw * bw) / 12 - A * xc * xc;
      return 'A = ' + fmt(A) + ' mm²；形心距腹板背面 xc = ' + fmt(xc) + ' mm；Ix = ' + fmt(Ix) + ' mm⁴，Wx = ' + fmt(Ix / (H / 2)) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴（形心竖轴）';
    });

  calc('section-t', 'eng', 'T 形截面几何特性',
    '翼缘宽 b mm,总高 H mm,腹板厚 tw mm,翼缘厚 tf mm（0<tw<b,0<tf<H,均≤1e6）；翼缘在上、腹板居中；输出 A、形心距底边 yc、Ix、W底、W顶、Iy（形心竖轴）',
    '120,200,10,15', function (b, H, tw, tf) {
      dim(b, '翼缘宽 b'); dim(H, '总高 H'); dim(tw, '腹板厚 tw'); dim(tf, '翼缘厚 tf');
      if (!(tw < b)) fail('腹板厚 tw 必须小于翼缘宽 b');
      if (!(tf < H)) fail('翼缘厚 tf 必须小于总高 H');
      var hw = H - tf, Af = b * tf, Aw = tw * hw, A = Af + Aw;
      var yf = H - tf / 2, yw = hw / 2;
      var yc = (Af * yf + Aw * yw) / A;
      var df = yf - yc, dw = yw - yc;
      var Ix = b * tf * tf * tf / 12 + Af * df * df + tw * hw * hw * hw / 12 + Aw * dw * dw;
      var Iy = tf * b * b * b / 12 + hw * tw * tw * tw / 12;
      return 'A = ' + fmt(A) + ' mm²；形心距底边 yc = ' + fmt(yc) + ' mm；Ix = ' + fmt(Ix) + ' mm⁴，W底 = ' + fmt(Ix / yc) + ' mm³，W顶 = ' + fmt(Ix / (H - yc)) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴（形心竖轴）';
    });

  calc('section-trapezoid', 'eng', '等腰梯形截面几何特性',
    '上底 a mm,下底 b mm,高 h mm（均>0且≤1e6）；形心距底边 yc；输出 A、yc、Ix、W底、W顶',
    '60,100,80', function (a, b, h) {
      dim(a, '上底 a'); dim(b, '下底 b'); dim(h, '高 h');
      var A = (a + b) * h / 2;
      var yc = h * (2 * a + b) / (3 * (a + b));
      var Ix = h * h * h * (a * a + 4 * a * b + b * b) / (36 * (a + b));
      return 'A = ' + fmt(A) + ' mm²；形心距底边 yc = ' + fmt(yc) + ' mm；Ix = ' + fmt(Ix) + ' mm⁴；W底 = ' + fmt(Ix / yc) + ' mm³，W顶 = ' + fmt(Ix / (h - yc)) + ' mm³';
    });

  calc('section-ellipse', 'eng', '椭圆形截面几何特性',
    '总宽 b mm（x 向）,总高 h mm（y 向）（均>0且≤1e6）；输出 A、Ix、Wx、Iy、Wy',
    '80,120', function (b, h) {
      dim(b, '总宽 b'); dim(h, '总高 h');
      var A = Math.PI * b * h / 4;
      var Ix = Math.PI * b * h * h * h / 64, Iy = Math.PI * h * b * b * b / 64;
      return 'A = ' + fmt(A) + ' mm²；Ix = ' + fmt(Ix) + ' mm⁴，Wx = ' + fmt(Ix / (h / 2)) + ' mm³；Iy = ' + fmt(Iy) + ' mm⁴，Wy = ' + fmt(Iy / (b / 2)) + ' mm³';
    });

  calc('section-semicircle', 'eng', '半圆形截面几何特性',
    '直径 d mm（>0且≤1e6），直径边在下；形心距直径边 4r/(3π)；输出 A、yc、对直径轴 I底、形心轴 Ix、W底、W顶',
    '100', function (d) {
      dim(d, '直径 d');
      var r = d / 2, A = Math.PI * r * r / 2, yc = 4 * r / (3 * Math.PI);
      var Id = Math.PI * r * r * r * r / 8, Ic = Id - A * yc * yc;
      return 'A = ' + fmt(A) + ' mm²；形心距直径边 yc = ' + fmt(yc) + ' mm；I底 = ' + fmt(Id) + ' mm⁴，Ix = ' + fmt(Ic) + ' mm⁴；W底 = ' + fmt(Ic / yc) + ' mm³，W顶 = ' + fmt(Ic / (r - yc)) + ' mm³';
    });

  calc('section-polygon', 'eng', '正多边形截面几何特性',
    '边数 n（3–100 的整数）,边长 a mm（>0且≤1e6）；形心在中心；输出 A、形心轴惯性矩 Ix=Iy、到边截面模量 W、极惯性矩 Ip',
    '6,20', function (n, a) {
      if (!Number.isSafeInteger(n) || n < 3 || n > 100) fail('边数 n 必须是 3–100 的整数');
      dim(a, '边长 a');
      var al = Math.PI / n, R = a / (2 * Math.sin(al));
      var A = n * a * a / (4 * Math.tan(al));
      var I = (n / 24) * R * R * R * R * Math.sin(2 * al) * (2 + Math.cos(2 * al));
      return 'A = ' + fmt(A) + ' mm²；Ix = Iy = ' + fmt(I) + ' mm⁴；W = ' + fmt(I / (R * Math.cos(al))) + ' mm³；Ip = ' + fmt(2 * I) + ' mm⁴';
    });

  calc('section-rect-axis', 'eng', '矩形对任意水平轴惯性矩',
    '宽 b mm,高 h mm,水平轴距底边 y mm（0≤y≤h≤1e6）；I = b[y³+(h−y)³]/3，并输出形心轴惯性矩 Ic = bh³/12',
    '100,200,50', function (b, h, y) {
      dim(b, '宽 b'); dim(h, '高 h');
      if (!(y >= 0 && y <= h)) fail('轴距底边 y 必须在 0 到 h 之间');
      var I = b * (y * y * y + (h - y) * (h - y) * (h - y)) / 3;
      var Ic = b * h * h * h / 12;
      return '矩形对距底边 y 轴惯性矩 I = ' + fmt(I) + ' mm⁴；形心轴 Ic = ' + fmt(Ic) + ' mm⁴';
    });

  calc('section-parallel-axis', 'eng', '平行轴移轴定理',
    '形心轴惯性矩 Ic mm⁴（>0且≤1e24）,面积 A mm²（>0且≤1e12）,两平行轴间距 d mm（0≤d≤1e6）；I = Ic + A·d²',
    '1000000,1200,50', function (Ic, A, d) {
      inertia(Ic, '形心轴惯性矩 Ic'); area(A, '面积 A');
      nonNeg(d, '两平行轴间距 d', MAX_DIM, '1e6 mm');
      var add = A * d * d;
      return '移轴后 I = ' + fmt(Ic + add) + ' mm⁴；移轴增量 ΔI = ' + fmt(add) + ' mm⁴';
    });

  calc('section-modulus', 'eng', '截面模量与惯性半径',
    '形心轴惯性矩 I mm⁴（>0且≤1e24）,面积 A mm²（>0且≤1e12）,边缘到形心轴距离 y mm（>0且≤1e6）；W = I/y，i = √(I/A)',
    '4000000,1200,100', function (I, A, y) {
      inertia(I, '形心轴惯性矩 I'); area(A, '面积 A'); dim(y, '边缘距离 y');
      return '截面模量 W = ' + fmt(I / y) + ' mm³；惯性半径 i = ' + fmt(Math.sqrt(I / A)) + ' mm';
    });

  /* ---------- Node 自测：node sections.js ---------- */

  function selfTest() {
    var passed = 0, total = 0, seen = {};

    function run(id, input) {
      var entry = null;
      for (var i = 0; i < entries.length; i++) if (entries[i].id === id) { entry = entries[i]; break; }
      if (!entry) fail('未注册工具：' + id);
      var parts = String(input).split(/[,，]/).map(function (s) { return s.trim(); });
      if (parts.length !== entry.fn.length) fail('参数个数不正确');
      var nums = parts.map(function (token) {
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) fail('不是有效数字：' + token);
        var number = Number(token);
        if (!Number.isFinite(number)) fail('数值超出有限范围');
        return number;
      });
      var result = entry.fn.apply(null, nums);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) fail('计算结果无效');
      return typeof result === 'number' ? String(+result.toPrecision(12)) : String(result);
    }

    function numbers(text) {
      return (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map(Number);
    }

    function ok(id, input, expected) {
      total += 1;
      try {
        var out = run(id, input), got = numbers(out);
        if (got.length !== expected.length) {
          console.error('失败 ' + id + '("' + input + '")：数字个数 ' + got.length + ' ≠ ' + expected.length + '，输出：' + out);
          return;
        }
        for (var i = 0; i < expected.length; i++) {
          var tol = Math.max(1e-12, Math.abs(expected[i]) * 1e-9);
          if (!(Math.abs(got[i] - expected[i]) <= tol)) {
            console.error('失败 ' + id + '("' + input + '")：第 ' + (i + 1) + ' 个值 ' + got[i] + ' ≠ ' + expected[i] + '，输出：' + out);
            return;
          }
        }
        passed += 1;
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
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message))) {
          passed += 1;
        } else {
          console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
        }
      }
    }

    // 注册数量、id 前缀与唯一性、分类、示例参数个数
    total += 1;
    if (entries.length === 15) passed += 1;
    else console.error('失败：应注册 15 个工具，实际 ' + entries.length);

    entries.forEach(function (entry) {
      total += 1;
      var sampleCount = String(entry.sample).split(/[,，]/).length;
      if (/^section-[a-z0-9-]+$/.test(entry.id) && !seen[entry.id] && entry.cat === 'eng' &&
          entry.name && entry.desc && entry.fn.length === sampleCount && entry.fn.length > 0 && entry.fn.length <= 4) {
        seen[entry.id] = true;
        passed += 1;
      } else {
        console.error('失败：工具定义不完整或 id 重复 ' + entry.id);
      }
    });

    // 15 个示例的数值与输出顺序
    ok('section-rect', '100,200', [20000, 50, 100, 66666666.6667, 666666.666667, 16666666.6667, 333333.333333, 57.735026919, 28.8675134595]);
    ok('section-rect', '100，200', [20000, 50, 100, 66666666.6667, 666666.666667, 16666666.6667, 333333.333333, 57.735026919, 28.8675134595]);
    ok('section-triangle', '60,80', [2400, 26.6666666667, 853333.333333, 32000, 16000]);
    ok('section-circle', '100', [7853.98163397, 4908738.52123, 9817477.04247, 98174.7704247, 196349.540849, 25]);
    ok('section-ring', '100,80', [2827.43338823, 2898119.22294, 5796238.44587, 57962.3844587, 115924.768917, 32.0156211872]);
    ok('section-hollow-rect', '120,200,100,160', [8000, 45866666.6667, 458666.666667, 15466666.6667, 257777.777778]);
    ok('section-i', '100,200,8,12', [3808, 24869717.3333, 248697.173333, 2007509.33333, 40150.1866667]);
    ok('section-channel', '200,80,8,12', [3328, 24.7692307692, 20622677.3333, 206226.773333, 1017252.10256]);
    ok('section-t', '120,200,10,15', [3650, 141.815068493, 14433391.8379, 101776.151091, 248060.648421, 2175416.66667]);
    ok('section-trapezoid', '60,100,80', [6400, 36.6666666667, 3342222.22222, 91151.5151515, 77128.2051282]);
    ok('section-ellipse', '80,120', [7539.82236862, 6785840.13175, 113097.335529, 3015928.94745, 75398.2236862]);
    ok('section-semicircle', '100', [3926.99081699, 21.2206590789, 2454369.26062, 685981.00404, 32326.0932419, 23835.8830357]);
    ok('section-polygon', '6,20', [1039.23048454, 86602.5403784, 5000, 173205.080757]);
    ok('section-rect-axis', '100,200,50', [116666666.667, 66666666.6667]);
    ok('section-parallel-axis', '1000000,1200,50', [4000000, 3000000]);
    ok('section-modulus', '4000000,1200,100', [40000, 57.735026919]);

    // 边界与特例
    ok('section-rect-axis', '100,200,0', [266666666.667, 66666666.6667]);
    ok('section-rect-axis', '100,200,200', [266666666.667, 66666666.6667]);
    ok('section-polygon', '4,20', [400, 13333.3333333, 1333.33333333, 26666.6666667]);
    ok('section-trapezoid', '100,100,80', [8000, 40, 4266666.66667, 106666.666667, 106666.666667]);

    // 非法输入与范围校验
    bad('section-rect', '0,200', /宽 b 必须大于 0/);
    bad('section-rect', '100,-1', /高 h 必须大于 0/);
    bad('section-rect', '100,2e6', /1e6 mm/);
    bad('section-rect', '100,200,3', /参数个数不正确/);
    bad('section-triangle', '0,80', /底 b 必须大于 0/);
    bad('section-circle', '-5', /直径 d 必须大于 0/);
    bad('section-ring', '100,100', /内径 d 必须小于外径 D/);
    bad('section-ring', '100,120', /内径 d 必须小于外径 D/);
    bad('section-hollow-rect', '120,200,120,160', /内宽 b 必须小于外宽 B/);
    bad('section-hollow-rect', '120,200,100,200', /内高 h 必须小于外高 H/);
    bad('section-i', '100,200,100,12', /腹板厚 tw 必须小于翼缘宽 B/);
    bad('section-i', '100,200,8,100', /翼缘厚 tf 必须小于 H\/2/);
    bad('section-channel', '200,80,80,12', /腹板厚 tw 必须小于翼缘宽 B/);
    bad('section-t', '120,200,10,200', /翼缘厚 tf 必须小于总高 H/);
    bad('section-t', '120,200,0,15', /腹板厚 tw 必须大于 0/);
    bad('section-trapezoid', '0,100,80', /上底 a 必须大于 0/);
    bad('section-ellipse', '80,abc', /不是有效数字/);
    bad('section-ellipse', '-80,120', /总宽 b 必须大于 0/);
    bad('section-semicircle', '0', /直径 d 必须大于 0/);
    bad('section-polygon', '2,20', /3–100 的整数/);
    bad('section-polygon', '6.5,20', /3–100 的整数/);
    bad('section-polygon', '101,20', /3–100 的整数/);
    bad('section-polygon', '6,0', /边长 a 必须大于 0/);
    bad('section-rect-axis', '100,200,-1', /必须在 0 到 h 之间/);
    bad('section-rect-axis', '100,200,201', /必须在 0 到 h 之间/);
    bad('section-parallel-axis', '0,1200,50', /形心轴惯性矩 Ic 必须大于 0/);
    bad('section-parallel-axis', '1e25,1200,50', /1e24 mm⁴/);
    bad('section-parallel-axis', '1000000,1200,-5', /两平行轴间距 d 不能为负/);
    bad('section-parallel-axis', '1000000,1200,1e7', /1e6 mm/);
    bad('section-modulus', '4000000,0,100', /面积 A 必须大于 0/);
    bad('section-modulus', '4000000,1200,0', /边缘距离 y 必须大于 0/);
    bad('section-modulus', '1e25,1200,100', /1e24 mm⁴/);

    if (passed === total) console.log('自测通过：' + passed + '/' + total);
    else {
      console.error('自测失败：' + (total - passed) + '/' + total);
      process.exitCode = 1;
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
