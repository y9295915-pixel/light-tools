/* solids.js - 立体几何计算（20 项）
   依赖全局 calc(id, cat, name, params, sample, fn)：calc 按 fn.length 解析逗号分隔的有限数字并调用 fn。
   已排除球、长方体、圆锥、圆台、圆柱。
   直接运行 node solids.js 会用内置的模拟 calc 做自测。
*/
(function () {
  'use strict';

  const PI = Math.PI;
  const SQRT3 = Math.sqrt(3);
  const SQRT5 = Math.sqrt(5);

  const fail = message => { throw new Error(message); };

  const positive = (value, label) => {
    if (!(value > 0)) fail(label + ' 必须大于 0');
    return value;
  };

  const integerAtLeast = (value, label, min) => {
    if (!Number.isInteger(value) || value < min) {
      fail(label + ' 必须是大于等于 ' + min + ' 的整数');
    }
    return value;
  };

  const angle = (value, label) => {
    if (!(value > 0 && value < 360)) fail(label + ' 必须在 (0, 360) 度之间');
    return value;
  };

  const fmt = (value, label) => {
    if (!Number.isFinite(value)) fail(label + '不是有限数字，请检查输入范围');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  };

  const report = pairs => pairs.map(pair => pair[0] + '：' + fmt(pair[1], pair[0])).join('，');

  /* Node 自测：模拟全局 calc 的参数解析、示例执行与结果检查 */
  const mockCalc = () => {
    const registry = {};
    const parse = (fn, input) => {
      const parts = String(input).split(/[,，]/);
      if (parts.length !== fn.length) fail('请按顺序输入 ' + fn.length + ' 个数值，用逗号分隔');
      return parts.map((part, index) => {
        const token = part.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
          fail('第 ' + (index + 1) + ' 项不是有效数字');
        }
        return +token;
      });
    };
    const calc = (id, cat, name, params, sample, fn) => {
      registry[id] = fn;
      const result = fn.apply(null, parse(fn, sample));
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) {
        fail(name + '：计算超出范围，请检查输入');
      }
      console.log(id + ' => ' + result);
      return result;
    };
    calc.registry = registry;
    calc.parse = parse;
    return calc;
  };

  const calc = typeof globalThis.calc === 'function' ? globalThis.calc : mockCalc();

  /* ========== 球体相关 ========== */

  // 球冠（球缺）：由球半径 R 与球冠高 h 确定，底面半径 r = √(2Rh - h²)
  calc('solid-spherical-cap', 'geo', '球冠（球缺）',
    '球半径 R,球冠高 h（0<h≤2R）', '5,2',
    (R, h) => {
      positive(R, '球半径 R');
      positive(h, '球冠高 h');
      if (h > 2 * R) fail('球冠高 h 不能超过球直径 2R');
      const base = Math.sqrt(Math.max(0, 2 * R * h - h * h));
      return report([
        ['底面半径', base],
        ['侧面积', 2 * PI * R * h],
        ['体积', PI * h * h * (3 * R - h) / 3]
      ]);
    });

  // 球台（球带）：上下底圆半径 r1、r2，高 h；所在球半径 R 由 z1 = (h²+r2²-r1²)/(2h) 求得
  calc('solid-spherical-zone', 'geo', '球台（球带）',
    '上底半径 r1,下底半径 r2,高 h（r1,r2,h>0）', '3,4,5',
    (r1, r2, h) => {
      positive(r1, '上底半径 r1');
      positive(r2, '下底半径 r2');
      positive(h, '高 h');
      const z1 = (h * h + r2 * r2 - r1 * r1) / (2 * h);
      const R = Math.hypot(r1, z1);
      const lateral = 2 * PI * R * h;
      return report([
        ['球半径', R],
        ['侧面积', lateral],
        ['表面积', PI * r1 * r1 + PI * r2 * r2 + lateral],
        ['体积', PI * h * (3 * r1 * r1 + 3 * r2 * r2 + h * h) / 6]
      ]);
    });

  // 球扇形（球扇）：球冠与圆锥合成的立体，0<h≤R
  calc('solid-spherical-sector', 'geo', '球扇形（球扇）',
    '球半径 R,球冠高 h（0<h≤R）', '5,3',
    (R, h) => {
      positive(R, '球半径 R');
      positive(h, '球冠高 h');
      if (h > R) fail('球冠高 h 不能超过球半径 R');
      const base = Math.sqrt(Math.max(0, 2 * R * h - h * h));
      return report([
        ['底圆半径', base],
        ['表面积', 2 * PI * R * h + PI * R * base],
        ['体积', 2 * PI * R * R * h / 3]
      ]);
    });

  // 球楔：两个半平面夹出的球体部分，θ 为二面角（度）
  calc('solid-spherical-wedge', 'geo', '球楔',
    '球半径 R,二面角 θ（度，0<θ<360）', '5,90',
    (R, theta) => {
      positive(R, '球半径 R');
      angle(theta, '二面角 θ');
      const ratio = theta / 360;
      return report([
        ['表面积', ratio * 4 * PI * R * R + PI * R * R],
        ['体积', ratio * 4 * PI * R * R * R / 3]
      ]);
    });

  /* ========== 环体、椭球与旋转体 ========== */

  // 圆环体：主半径 R，管半径 r（0<r<R）
  calc('solid-torus', 'geo', '圆环体',
    '主半径 R,管半径 r（0<r<R）', '4,1',
    (R, r) => {
      positive(R, '主半径 R');
      positive(r, '管半径 r');
      if (r >= R) fail('管半径 r 必须小于主半径 R（否则不是圆环体）');
      return report([
        ['表面积', 4 * PI * PI * R * r],
        ['体积', 2 * PI * PI * R * r * r]
      ]);
    });

  // 圆环扇形体：圆心角 θ（度）对应的圆环部分，含两个截面圆
  calc('solid-torus-sector', 'geo', '圆环扇形体',
    '主半径 R,管半径 r,圆心角 θ（度；0<r<R，0<θ<360）', '4,1,90',
    (R, r, theta) => {
      positive(R, '主半径 R');
      positive(r, '管半径 r');
      if (r >= R) fail('管半径 r 必须小于主半径 R（否则不是圆环体）');
      angle(theta, '圆心角 θ');
      const ratio = theta / 360;
      return report([
        ['表面积', ratio * 4 * PI * PI * R * r + 2 * PI * r * r],
        ['体积', ratio * 2 * PI * PI * R * r * r]
      ]);
    });

  // 三轴椭球：表面积用 Thomsen 近似公式，p=1.6075
  calc('solid-ellipsoid', 'geo', '三轴椭球',
    '半轴 a,半轴 b,半轴 c（均>0）', '3,4,5',
    (a, b, c) => {
      positive(a, '半轴 a');
      positive(b, '半轴 b');
      positive(c, '半轴 c');
      const p = 1.6075;
      const ap = Math.pow(a, p);
      const bp = Math.pow(b, p);
      const cp = Math.pow(c, p);
      const area = 4 * PI * Math.pow((ap * bp + ap * cp + bp * cp) / 3, 1 / p);
      return report([
        ['表面积（近似）', area],
        ['体积', 4 * PI * a * b * c / 3]
      ]);
    });

  // 扁椭球：赤道半径 a，极半径 c（0<c<a），表面积用精确公式
  calc('solid-oblate-spheroid', 'geo', '扁椭球',
    '赤道半径 a,极半径 c（0<c<a）', '5,3',
    (a, c) => {
      positive(a, '赤道半径 a');
      positive(c, '极半径 c');
      if (c >= a) fail('极半径 c 必须小于赤道半径 a（扁椭球）');
      const e = Math.sqrt(1 - c * c / (a * a));
      const area = e < 1e-7
        ? 4 * PI * a * a
        : 2 * PI * a * a * (1 + (1 - e * e) / e * 0.5 * Math.log((1 + e) / (1 - e)));
      return report([
        ['离心率', e],
        ['表面积', area],
        ['体积', 4 * PI * a * a * c / 3]
      ]);
    });

  // 旋转抛物面体：底面半径 r，高 h
  calc('solid-paraboloid', 'geo', '旋转抛物面体',
    '底面半径 r,高 h（均>0）', '2,3',
    (r, h) => {
      positive(r, '底面半径 r');
      positive(h, '高 h');
      return report([
        ['表面积', PI * r / (6 * h * h) * (Math.pow(r * r + 4 * h * h, 1.5) - r * r * r)],
        ['体积', PI * r * r * h / 2]
      ]);
    });

  // 胶囊体：两端半球 + 中间圆柱，h 为圆柱段长度
  calc('solid-capsule', 'geo', '胶囊体',
    '球端半径 r,圆柱段高 h（均>0）', '2,5',
    (r, h) => {
      positive(r, '球端半径 r');
      positive(h, '圆柱段高 h');
      return report([
        ['表面积', 2 * PI * r * h + 4 * PI * r * r],
        ['体积', PI * r * r * h + 4 * PI * r * r * r / 3]
      ]);
    });

  /* ========== 楔形与拟柱体 ========== */

  // 楔形体：底面 a×b，一端为高 h 的竖直面，另一端为斜棱
  calc('solid-wedge', 'geo', '楔形体',
    '底面长 a,底面宽 b,高 h（均>0）', '4,3,2',
    (a, b, h) => {
      positive(a, '底面长 a');
      positive(b, '底面宽 b');
      positive(h, '高 h');
      const slant = Math.hypot(a, h);
      return report([
        ['斜面长', slant],
        ['表面积', a * b + b * h + a * h + b * slant],
        ['体积', a * b * h / 2]
      ]);
    });

  // 拟柱体（辛普森公式）：V = h(S1 + 4Sm + S2)/6
  calc('solid-prismoid', 'geo', '拟柱体',
    '下底面积 S1,中截面面积 Sm,上底面积 S2,高 h（均>0）', '9,4,1,3',
    (S1, Sm, S2, h) => {
      positive(S1, '下底面积 S1');
      positive(Sm, '中截面面积 Sm');
      positive(S2, '上底面积 S2');
      positive(h, '高 h');
      return report([
        ['体积', h * (S1 + 4 * Sm + S2) / 6]
      ]);
    });

  /* ========== 棱柱、棱锥、棱台与正多面体 ========== */

  // 正棱柱：底面边数 n、边长 a、高 h
  calc('solid-prism', 'geo', '正棱柱',
    '底面边数 n,底面边长 a,高 h（n≥3 的整数，a,h>0）', '6,2,5',
    (n, a, h) => {
      integerAtLeast(n, '底面边数 n', 3);
      positive(a, '底面边长 a');
      positive(h, '高 h');
      const base = n * a * a / (4 * Math.tan(PI / n));
      const lateral = n * a * h;
      return report([
        ['底面积', base],
        ['侧面积', lateral],
        ['表面积', 2 * base + lateral],
        ['体积', base * h]
      ]);
    });

  // 正棱锥：斜高 = √(h² + 内切圆半径²)
  calc('solid-pyramid', 'geo', '正棱锥',
    '底面边数 n,底面边长 a,高 h（n≥3 的整数，a,h>0）', '4,6,4',
    (n, a, h) => {
      integerAtLeast(n, '底面边数 n', 3);
      positive(a, '底面边长 a');
      positive(h, '高 h');
      const t = Math.tan(PI / n);
      const base = n * a * a / (4 * t);
      const slant = Math.hypot(h, a / (2 * t));
      const lateral = n * a * slant / 2;
      return report([
        ['斜高', slant],
        ['侧面积', lateral],
        ['表面积', base + lateral],
        ['体积', base * h / 3]
      ]);
    });

  // 正棱台：上底边长 a1、下底边长 a2、高 h
  calc('solid-pyramid-frustum', 'geo', '正棱台',
    '底面边数 n,上底边长 a1,下底边长 a2,高 h（n≥3 的整数，a1,a2,h>0）', '4,2,4,3',
    (n, a1, a2, h) => {
      integerAtLeast(n, '底面边数 n', 3);
      positive(a1, '上底边长 a1');
      positive(a2, '下底边长 a2');
      positive(h, '高 h');
      const t = Math.tan(PI / n);
      const A1 = n * a1 * a1 / (4 * t);
      const A2 = n * a2 * a2 / (4 * t);
      const slant = Math.hypot(h, a2 / (2 * t) - a1 / (2 * t));
      const lateral = (n * a1 + n * a2) * slant / 2;
      return report([
        ['斜高', slant],
        ['侧面积', lateral],
        ['表面积', A1 + A2 + lateral],
        ['体积', h * (A1 + A2 + Math.sqrt(A1 * A2)) / 3]
      ]);
    });

  // 正反棱柱：两个正 n 边形错开 π/n，侧面为 2n 个全等三角形
  calc('solid-antiprism', 'geo', '正反棱柱',
    '底面边数 n,底面边长 a,高 h（n≥3 的整数，a,h>0）', '4,2,3',
    (n, a, h) => {
      integerAtLeast(n, '底面边数 n', 3);
      positive(a, '底面边长 a');
      positive(h, '高 h');
      const base = n * a * a / (4 * Math.tan(PI / n));
      const lateral = n * a * Math.hypot(h, a * Math.tan(PI / (2 * n)) / 2);
      return report([
        ['底面积', base],
        ['侧面积', lateral],
        ['表面积', 2 * base + lateral],
        ['体积', base * h]
      ]);
    });

  // 正四面体（4 个正三角形面）
  calc('solid-tetrahedron', 'geo', '正四面体',
    '棱长 a（a>0）', '2',
    a => {
      positive(a, '棱长 a');
      return report([
        ['高', Math.sqrt(2 / 3) * a],
        ['表面积', SQRT3 * a * a],
        ['体积', Math.sqrt(2) / 12 * a * a * a]
      ]);
    });

  // 正八面体（8 个正三角形面）
  calc('solid-octahedron', 'geo', '正八面体',
    '棱长 a（a>0）', '2',
    a => {
      positive(a, '棱长 a');
      return report([
        ['表面积', 2 * SQRT3 * a * a],
        ['体积', Math.sqrt(2) / 3 * a * a * a]
      ]);
    });

  // 正十二面体（12 个正五边形面）
  calc('solid-dodecahedron', 'geo', '正十二面体',
    '棱长 a（a>0）', '2',
    a => {
      positive(a, '棱长 a');
      return report([
        ['表面积', 3 * Math.sqrt(25 + 10 * SQRT5) * a * a],
        ['体积', (15 + 7 * SQRT5) / 4 * a * a * a]
      ]);
    });

  // 正二十面体（20 个正三角形面）
  calc('solid-icosahedron', 'geo', '正二十面体',
    '棱长 a（a>0）', '2',
    a => {
      positive(a, '棱长 a');
      return report([
        ['表面积', 5 * SQRT3 * a * a],
        ['体积', 5 * (3 + SQRT5) / 12 * a * a * a]
      ]);
    });

  /* ========== Node 模拟 calc 自测（node solids.js） ========== */
  if (calc.registry) {
    const failures = [];
    let passed = 0;

    const check = (condition, message) => {
      if (condition) passed += 1;
      else failures.push(message);
    };

    const run = (id, input) => {
      const fn = calc.registry[id];
      if (!fn) fail('未注册工具：' + id);
      return fn.apply(null, calc.parse(fn, input));
    };

    const same = (id, input, expected) => {
      let actual;
      try {
        actual = run(id, input);
      } catch (error) {
        check(false, id + '(' + input + ') 意外抛错：' + error.message);
        return;
      }
      check(actual === expected, id + '(' + input + ') 期望 ' + expected + '，实际 ' + actual);
    };

    const reject = (id, input, pattern) => {
      let message = '';
      try {
        run(id, input);
      } catch (error) {
        message = error.message;
      }
      check(/[\u4e00-\u9fff]/.test(message) && (!pattern || pattern.test(message)),
        id + '(' + input + ') 应抛出中文错误' + (pattern ? ' ' + pattern : '') + '，实际：' + message);
    };

    // 20 个示例输出
    same('solid-spherical-cap', '5,2', '底面半径：4，侧面积：62.8318530718，体积：54.4542726622');
    same('solid-spherical-zone', '3,4,5', '球半径：4.38634243989，侧面积：137.801011853，表面积：216.340828193，体积：261.799387799');
    same('solid-spherical-sector', '5,3', '底圆半径：4.58257569496，表面积：166.230710297，体积：157.079632679');
    same('solid-spherical-wedge', '5,90', '表面积：157.079632679，体积：130.8996939');
    same('solid-torus', '4,1', '表面积：157.913670417，体积：78.9568352087');
    same('solid-torus-sector', '4,1,90', '表面积：45.7616029115，体积：19.7392088022');
    same('solid-ellipsoid', '3,4,5', '表面积（近似）：199.501704437，体积：251.327412287');
    same('solid-oblate-spheroid', '5,3', '离心率：0.8，表面积：234.735959322，体积：314.159265359');
    same('solid-paraboloid', '2,3', '表面积：28.5049748161，体积：18.8495559215');
    same('solid-capsule', '2,5', '表面积：113.097335529，体积：96.3421747101');
    same('solid-wedge', '4,3,2', '斜面长：4.472135955，表面积：39.416407865，体积：12');
    same('solid-prismoid', '9,4,1,3', '体积：13');
    same('solid-prism', '6,2,5', '底面积：10.3923048454，侧面积：60，表面积：80.7846096908，体积：51.9615242271');
    same('solid-pyramid', '4,6,4', '斜高：5，侧面积：60，表面积：96，体积：48');
    same('solid-pyramid-frustum', '4,2,4,3', '斜高：3.16227766017，侧面积：37.947331922，表面积：57.947331922，体积：28');
    same('solid-antiprism', '4,2,3', '底面积：4，侧面积：24.2276838352，表面积：32.2276838352，体积：12');
    same('solid-tetrahedron', '2', '高：1.63299316186，表面积：6.92820323028，体积：0.942809041582');
    same('solid-octahedron', '2', '表面积：13.8564064606，体积：3.77123616633');
    same('solid-dodecahedron', '2', '表面积：82.5829152283，体积：61.304951685');
    same('solid-icosahedron', '2', '表面积：34.6410161514，体积：17.453559925');

    // 特殊位置与等价关系
    same('solid-spherical-cap', '3,6', '底面半径：0，侧面积：113.097335529，体积：113.097335529'); // h=2R 即整球
    same('solid-spherical-sector', '3,3', '底圆半径：3，表面积：84.8230016469，体积：56.5486677646'); // h=R 即半球
    same('solid-spherical-wedge', '2,180', '表面积：37.6991118431，体积：16.7551608191'); // 半球楔
    same('solid-torus-sector', '4,1,180', '表面积：85.2400205159，体积：39.4784176044');
    same('solid-prism', '4,2,3', '底面积：4，侧面积：24，表面积：32，体积：12'); // 正四棱柱
    same('solid-torus', '4，1', '表面积：157.913670417，体积：78.9568352087'); // 中文逗号
    same('solid-torus', ' 4 , 1 ', '表面积：157.913670417，体积：78.9568352087'); // 两侧空格

    // 定义域校验
    reject('solid-spherical-cap', '0,2', /球半径 R 必须大于 0/);
    reject('solid-spherical-cap', '5,0', /球冠高 h 必须大于 0/);
    reject('solid-spherical-cap', '5,11', /不能超过球直径 2R/);
    reject('solid-spherical-zone', '3,4,0', /高 h 必须大于 0/);
    reject('solid-spherical-zone', '-3,4,5', /上底半径 r1 必须大于 0/);
    reject('solid-spherical-sector', '5,0', /球冠高 h 必须大于 0/);
    reject('solid-spherical-sector', '5,6', /不能超过球半径 R/);
    reject('solid-spherical-wedge', '5,0', /二面角 θ 必须在 \(0, 360\) 度之间/);
    reject('solid-spherical-wedge', '5,360', /二面角 θ 必须在 \(0, 360\) 度之间/);
    reject('solid-spherical-wedge', '5,-10', /二面角 θ 必须在 \(0, 360\) 度之间/);
    reject('solid-torus', '0,1', /主半径 R 必须大于 0/);
    reject('solid-torus', '4,-1', /管半径 r 必须大于 0/);
    reject('solid-torus', '1,1', /管半径 r 必须小于主半径 R/);
    reject('solid-torus', '1,2', /管半径 r 必须小于主半径 R/);
    reject('solid-torus-sector', '1,2,90', /管半径 r 必须小于主半径 R/);
    reject('solid-torus-sector', '4,1,0', /圆心角 θ 必须在 \(0, 360\) 度之间/);
    reject('solid-torus-sector', '4,1,360', /圆心角 θ 必须在 \(0, 360\) 度之间/);
    reject('solid-ellipsoid', '0,1,2', /半轴 a 必须大于 0/);
    reject('solid-ellipsoid', '1,-1,2', /半轴 b 必须大于 0/);
    reject('solid-oblate-spheroid', '3,3', /极半径 c 必须小于赤道半径 a/);
    reject('solid-oblate-spheroid', '3,4', /极半径 c 必须小于赤道半径 a/);
    reject('solid-oblate-spheroid', '0,1', /赤道半径 a 必须大于 0/);
    reject('solid-paraboloid', '0,1', /底面半径 r 必须大于 0/);
    reject('solid-paraboloid', '1,-1', /高 h 必须大于 0/);
    reject('solid-capsule', '0,1', /球端半径 r 必须大于 0/);
    reject('solid-capsule', '1,0', /圆柱段高 h 必须大于 0/);
    reject('solid-wedge', '4,0,2', /底面宽 b 必须大于 0/);
    reject('solid-wedge', '4,3,0', /高 h 必须大于 0/);
    reject('solid-prismoid', '0,1,1,1', /下底面积 S1 必须大于 0/);
    reject('solid-prismoid', '1,1,1,0', /高 h 必须大于 0/);
    reject('solid-prism', '2,1,1', /底面边数 n 必须是大于等于 3 的整数/);
    reject('solid-prism', '3.5,1,1', /底面边数 n 必须是大于等于 3 的整数/);
    reject('solid-prism', '4,0,1', /底面边长 a 必须大于 0/);
    reject('solid-pyramid', '2,1,1', /底面边数 n 必须是大于等于 3 的整数/);
    reject('solid-pyramid', '4,1,0', /高 h 必须大于 0/);
    reject('solid-pyramid-frustum', '2,1,1,1', /底面边数 n 必须是大于等于 3 的整数/);
    reject('solid-pyramid-frustum', '4,-1,2,1', /上底边长 a1 必须大于 0/);
    reject('solid-antiprism', '2,1,1', /底面边数 n 必须是大于等于 3 的整数/);
    reject('solid-antiprism', '4,1,-1', /高 h 必须大于 0/);
    reject('solid-tetrahedron', '0', /棱长 a 必须大于 0/);
    reject('solid-octahedron', '-2', /棱长 a 必须大于 0/);
    reject('solid-dodecahedron', '0', /棱长 a 必须大于 0/);
    reject('solid-icosahedron', '-1', /棱长 a 必须大于 0/);

    // 模拟 calc 的参数解析与溢出检查
    reject('solid-torus', '4', /请按顺序输入 2 个数值/);
    reject('solid-torus', '4,1,1', /请按顺序输入 2 个数值/);
    reject('solid-torus', '4,abc', /第 2 项不是有效数字/);
    reject('solid-torus', '4,', /第 2 项不是有效数字/);
    reject('solid-torus', '4,1e999', /第 2 项不是有效数字/);
    reject('solid-tetrahedron', '', /第 1 项不是有效数字/);
    reject('solid-tetrahedron', '1e200', /不是有限数字/);
    reject('solid-ellipsoid', '1e200,1,1', /不是有限数字/);

    if (failures.length) {
      failures.forEach(message => console.error('失败：' + message));
      console.error('自测失败：' + failures.length + ' 项，通过 ' + passed + '/' + (passed + failures.length));
      process.exitCode = 1;
    } else {
      console.log('自测通过：' + passed + '/' + passed);
    }
  }
})();
