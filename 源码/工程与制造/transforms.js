/* transforms.js - 二维平面几何变换工具集（19 项）
 * 浏览器经典脚本，无外部依赖；不访问网络，不操作 DOM。
 * 沿用全局 calc(id, cat, name, desc, sample, fn) 注册，全部归类为 geo，
 * id 统一以 xf- 开头，与 geometry.js（图形计算）和 survey.js（测绘）不重复。
 *
 * 约定：
 *   - 点为平面直角坐标 (x, y)，单位任意但需保持一致；角度单位为度。
 *   - 旋转以逆时针为正。
 *   - 仿射变换写作 x′ = a·x + b·y + e，y′ = c·x + d·y + f。
 *   - 屏幕坐标 y 轴向下，世界坐标 y 轴向上，缩放单位为 px/m。
 *   - 数值按 12 位有效数字输出，绝对值小于 1e-12 的浮点噪声计为 0。
 *
 * 自测：node transforms.js
 */
(function () {
  'use strict';

  // Node 下没有全局 calc 时，注入模拟实现供文件末尾自测
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, title: title, params: params, example: example, fn: fn });
    };
  }

  var EPS = 1e-12;

  // ---------- 校验（中文报错）与格式化 ----------
  function finite(name, v) {
    if (typeof v !== 'number' || !isFinite(v)) throw new Error(name + '必须是有限数字');
    return v;
  }
  function nonzero(name, v) {
    finite(name, v);
    if (v === 0) throw new Error(name + '不能为 0');
    return v;
  }
  function nonneg(name, v) {
    finite(name, v);
    if (v < 0) throw new Error(name + '不能为负数');
    return v;
  }
  function pos(name, v) {
    finite(name, v);
    if (!(v > 0)) throw new Error(name + '必须大于 0');
    return v;
  }
  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }

  function num(v) {
    if (typeof v !== 'number' || !isFinite(v)) throw new Error('计算结果不是有限数字');
    if (Math.abs(v) < EPS) v = 0;
    return String(+v.toPrecision(12));
  }
  function point(x, y) { return 'x′：' + num(x) + '，y′：' + num(y); }
  function angle(a) {
    if (typeof a !== 'number' || !isFinite(a)) throw new Error('计算结果不是有限角度');
    var r = a % 360;
    if (r < 0) r += 360;
    r = +r.toPrecision(12);
    if (r >= 360) r = 0;
    return r + '°';
  }
  // 逆时针旋转矩阵 [cos, -sin, sin, cos]
  function rotation(a) {
    finite('旋转角', a);
    var t = rad(a);
    var c = Math.cos(t), s = Math.sin(t);
    if (Math.abs(c) < EPS) c = 0;
    if (Math.abs(s) < EPS) s = 0;
    return [c, -s, s, c];
  }
  // 点到直线的垂足与参数 t（t=0 在点1，t=1 在点2）
  function foot(x, y, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    if (dx === 0 && dy === 0) throw new Error('直线上的两点不能重合');
    var t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
    return [x1 + t * dx, y1 + t * dy, t];
  }
  function affineText(a, b, c, d, e, f) {
    return 'a：' + num(a) + '，b：' + num(b) + '，c：' + num(c) +
      '，d：' + num(d) + '，e：' + num(e) + '，f：' + num(f);
  }

  // ---------- 基本变换 ----------

  calc('xf-translate', 'geo', '点平移', '点 x,点 y,平移量 dx,平移量 dy（单位任意）', '1,2,3,4',
    function (x, y, dx, dy) {
      return point(x + dx, y + dy);
    });

  calc('xf-rotate', 'geo', '点绕原点旋转', '点 x,点 y,旋转角 °（逆时针为正）', '1,0,90',
    function (x, y, a) {
      var m = rotation(a);
      return point(m[0] * x + m[1] * y, m[2] * x + m[3] * y);
    });

  calc('xf-rotate-about', 'geo', '点绕任意点旋转', '点 x,点 y,中心 x,中心 y,旋转角 °（逆时针为正）', '2,1,1,1,90',
    function (x, y, cx, cy, a) {
      var m = rotation(a);
      var dx = x - cx, dy = y - cy;
      return point(cx + m[0] * dx + m[1] * dy, cy + m[2] * dx + m[3] * dy);
    });

  calc('xf-scale', 'geo', '点以原点缩放', '点 x,点 y,x 缩放比,y 缩放比（均非 0）', '2,3,2,0.5',
    function (x, y, kx, ky) {
      nonzero('x 缩放比', kx);
      nonzero('y 缩放比', ky);
      return point(x * kx, y * ky);
    });

  calc('xf-scale-about', 'geo', '点以中心缩放', '点 x,点 y,中心 x,中心 y,缩放比 k（非 0）', '2,1,1,1,3',
    function (x, y, cx, cy, k) {
      nonzero('缩放比 k', k);
      return point(cx + k * (x - cx), cy + k * (y - cy));
    });

  calc('xf-reflect-axis', 'geo', '点关于坐标轴反射', '点 x,点 y,轴（0=x 轴，1=y 轴）', '2,3,0',
    function (x, y, axis) {
      if (axis !== 0 && axis !== 1) throw new Error('轴只能取 0（x 轴）或 1（y 轴）');
      return axis === 0 ? point(x, -y) : point(-x, y);
    });

  calc('xf-reflect-origin', 'geo', '点关于原点对称', '点 x,点 y', '2,3',
    function (x, y) {
      return point(-x, -y);
    });

  calc('xf-reflect-line', 'geo', '点关于直线反射', '点 x,点 y,直线点1 x,直线点1 y,直线点2 x,直线点2 y', '2,1,0,0,1,0',
    function (x, y, x1, y1, x2, y2) {
      var f = foot(x, y, x1, y1, x2, y2);
      return point(2 * f[0] - x, 2 * f[1] - y);
    });

  calc('xf-shear', 'geo', '剪切变换点', '点 x,点 y,x 向剪切系数 kx,y 向剪切系数 ky', '1,2,0.5,0',
    function (x, y, kx, ky) {
      return point(x + kx * y, y + ky * x);
    });

  calc('xf-srt', 'geo', '缩放旋转平移组合', '点 x,点 y,平移 dx,平移 dy,旋转角 °,缩放比 k（非 0）', '1,0,0,0,90,2',
    function (x, y, dx, dy, a, k) {
      nonzero('缩放比 k', k);
      var m = rotation(a);
      var sx = k * x, sy = k * y;
      return point(dx + m[0] * sx + m[1] * sy, dy + m[2] * sx + m[3] * sy);
    });

  // ---------- 仿射矩阵 ----------

  calc('xf-affine', 'geo', '仿射变换点', '点 x,点 y,矩阵 a,b,c,d,平移 e,f（x′=ax+by+e，y′=cx+dy+f）', '1,2,1,0,0,1,3,4',
    function (x, y, a, b, c, d, e, f) {
      return point(a * x + b * y + e, c * x + d * y + f);
    });

  calc('xf-affine-compose', 'geo', '仿射矩阵复合', 'M1 a1,b1,c1,d1,e1,f1,M2 a2,b2,c2,d2,e2,f2（先 M1 后 M2）',
    '1,0,0,1,1,2,1,0,0,1,3,4',
    function (a1, b1, c1, d1, e1, f1, a2, b2, c2, d2, e2, f2) {
      return affineText(
        a2 * a1 + b2 * c1, a2 * b1 + b2 * d1,
        c2 * a1 + d2 * c1, c2 * b1 + d2 * d1,
        a2 * e1 + b2 * f1 + e2, c2 * e1 + d2 * f1 + f2);
    });

  calc('xf-affine-invert', 'geo', '仿射矩阵求逆', 'a,b,c,d,e,f（x′=ax+by+e，y′=cx+dy+f，行列式非 0）', '1,0,0,1,3,4',
    function (a, b, c, d, e, f) {
      var det = a * d - b * c;
      if (!isFinite(det)) throw new Error('行列式超出可计算范围');
      if (det === 0) throw new Error('矩阵不可逆（行列式为 0）');
      return affineText(d / det, -b / det, -c / det, a / det,
        (b * f - d * e) / det, (c * e - a * f) / det);
    });

  calc('xf-rotate-matrix', 'geo', '旋转矩阵参数', '旋转角 °（逆时针为正）', '90',
    function (a) {
      var m = rotation(a);
      return 'a：' + num(m[0]) + '，b：' + num(m[1]) + '，c：' + num(m[2]) + '，d：' + num(m[3]);
    });

  // ---------- 坐标与几何 ----------

  calc('xf-xy-to-polar', 'geo', '相对指定中心的极坐标', '点 x,点 y,极点 x,极点 y（逆时针 0 至 360 度）', '1,3,1,1',
    function (x, y, cx, cy) {
      x -= cx; y -= cy;
      var r = Math.hypot(x, y);
      if (r === 0) throw new Error('原点处的极角无定义');
      return 'r：' + num(r) + '，θ：' + angle(deg(Math.atan2(y, x)));
    });

  calc('xf-project', 'geo', '点到直线投影', '点 x,点 y,直线点1 x,直线点1 y,直线点2 x,直线点2 y', '2,1,0,0,1,0',
    function (x, y, x1, y1, x2, y2) {
      var f = foot(x, y, x1, y1, x2, y2);
      return '投影 x：' + num(f[0]) + '，投影 y：' + num(f[1]);
    });

  calc('xf-vector-angle', 'geo', '两向量有向转角', '向量1 x,向量1 y,向量2 x,向量2 y（逆时针为正，均非零向量）', '1,0,0,1',
    function (x1, y1, x2, y2) {
      if ((x1 === 0 && y1 === 0) || (x2 === 0 && y2 === 0)) throw new Error('零向量没有方向，无法求夹角');
      var a = Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2);
      return '夹角：' + num(deg(a)) + '°';
    });

  // ---------- 坐标系 ----------

  calc('xf-world-to-screen', 'geo', '世界坐标转屏幕坐标', '世界 x,世界 y,缩放 px/m,屏幕原点 x px,屏幕原点 y px', '10,20,2,100,300',
    function (x, y, s, ox, oy) {
      pos('缩放', s);
      return '屏幕 x：' + num(ox + x * s) + '，屏幕 y：' + num(oy - y * s);
    });

  calc('xf-screen-to-world', 'geo', '屏幕坐标转世界坐标', '屏幕 x px,屏幕 y px,缩放 px/m,屏幕原点 x px,屏幕原点 y px', '120,260,2,100,300',
    function (sx, sy, s, ox, oy) {
      pos('缩放', s);
      return '世界 x：' + num((sx - ox) / s) + '，世界 y：' + num((oy - sy) / s);
    });

  // ---------- Node 自测 ----------
  if (tests) {
    var pass = 0, fail = 0;
    function ok(cond, msg) {
      if (cond) pass += 1;
      else { fail += 1; console.log('FAIL ' + msg); }
    }
    function byId(id) {
      for (var i = 0; i < tests.length; i++) if (tests[i].id === id) return tests[i];
      return null;
    }
    function call(id, input) {
      var t = byId(id);
      if (!t) throw new Error('未注册工具：' + id);
      var args = String(input).split(',').map(Number);
      if (args.length !== t.fn.length) throw new Error(id + ' 需要 ' + t.fn.length + ' 个参数');
      return t.fn.apply(null, args);
    }
    function expect(id, input, want) {
      try {
        var got = call(id, input);
        ok(got === want, id + '(' + input + ') = ' + got + (got === want ? '' : '，期望 ' + want));
      } catch (e) {
        fail += 1;
        console.log('FAIL ' + id + '(' + input + ') 意外报错：' + e.message);
      }
    }
    function expectError(id, input, note) {
      try {
        var got = call(id, input);
        fail += 1;
        console.log('FAIL ' + id + '(' + input + ') 应报错（' + note + '），却得到 ' + got);
      } catch (e) {
        ok(e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message),
          id + '(' + input + ') 已拦截 ' + note + '：' + e.message);
      }
    }

    ok(tests.length === 19, '工具数量为 19（实际 ' + tests.length + '）');
    var seen = {};
    tests.forEach(function (t) {
      ok(t.id.indexOf('xf-') === 0 && t.cat === 'geo', '命名/分类：' + t.id + ' → ' + t.cat);
      ok(!seen[t.id], 'id 唯一：' + t.id);
      seen[t.id] = true;
      ok(/[\u4e00-\u9fa5]/.test(t.title) && /[\u4e00-\u9fa5]/.test(t.params), '中文标题与参数说明：' + t.id);
      try {
        var out = call(t.id, t.example);
        ok(typeof out === 'string' && out.length > 0 && !/NaN|Infinity|undefined/.test(out),
          '示例可运行：' + t.id + ' → ' + out);
      } catch (e) {
        fail += 1;
        console.log('FAIL ' + t.id + ' 示例报错：' + e.message);
      }
    });

    // 精确结果
    expect('xf-translate', '1,2,3,4', 'x′：4，y′：6');
    expect('xf-rotate', '1,0,90', 'x′：0，y′：1');
    expect('xf-rotate', '1,0,180', 'x′：-1，y′：0');
    expect('xf-rotate-about', '2,1,1,1,90', 'x′：1，y′：2');
    expect('xf-scale', '2,3,2,0.5', 'x′：4，y′：1.5');
    expect('xf-scale-about', '2,1,1,1,3', 'x′：4，y′：1');
    expect('xf-reflect-axis', '2,3,0', 'x′：2，y′：-3');
    expect('xf-reflect-axis', '2,3,1', 'x′：-2，y′：3');
    expect('xf-reflect-origin', '2,3', 'x′：-2，y′：-3');
    expect('xf-reflect-line', '2,1,0,0,1,0', 'x′：2，y′：-1');
    expect('xf-reflect-line', '3,2,1,0,1,1', 'x′：-1，y′：2');
    expect('xf-shear', '1,2,0.5,0', 'x′：2，y′：2');
    expect('xf-srt', '1,0,0,0,90,2', 'x′：0，y′：2');
    expect('xf-affine', '1,2,1,0,0,1,3,4', 'x′：4，y′：6');
    expect('xf-affine-compose', '1,0,0,1,1,2,1,0,0,1,3,4', 'a：1，b：0，c：0，d：1，e：4，f：6');
    // 旋转 90° 与其逆矩阵复合应为单位矩阵
    expect('xf-affine-compose', '0,-1,1,0,0,0,0,1,-1,0,0,0', 'a：1，b：0，c：0，d：1，e：0，f：0');
    expect('xf-affine-invert', '1,0,0,1,3,4', 'a：1，b：0，c：0，d：1，e：-3，f：-4');
    expect('xf-affine-invert', '0,-1,1,0,0,0', 'a：0，b：1，c：-1，d：0，e：0，f：0');
    expect('xf-rotate-matrix', '90', 'a：0，b：-1，c：1，d：0');
    expect('xf-xy-to-polar', '0,2,0,0', 'r：2，θ：90°');
    expect('xf-xy-to-polar', '-1,0,0,0', 'r：1，θ：180°');
    expect('xf-xy-to-polar', '0,-1,0,0', 'r：1，θ：270°');
    expect('xf-xy-to-polar', '1,-1,0,0', 'r：1.41421356237，θ：315°');
    expect('xf-project', '2,1,0,0,1,0', '投影 x：2，投影 y：0');
    expect('xf-vector-angle', '1,0,0,1', '夹角：90°');
    expect('xf-vector-angle', '1,0,-1,0', '夹角：180°');
    expect('xf-world-to-screen', '10,20,2,100,300', '屏幕 x：120，屏幕 y：260');
    expect('xf-screen-to-world', '120,260,2,100,300', '世界 x：10，世界 y：20');

    // 定义域与退化情形
    expectError('xf-translate', 'abc,0,0,0', '非数字');
    expectError('xf-scale', '1,1,0,1', 'x 缩放比为 0');
    expectError('xf-scale-about', '1,1,0,0,0', '缩放比为 0');
    expectError('xf-srt', '1,1,0,0,0,0', '缩放比为 0');
    expectError('xf-reflect-axis', '1,1,2', '轴取值越界');
    expectError('xf-reflect-line', '1,1,0,0,0,0', '直线两点重合');
    expectError('xf-project', '1,1,0,0,0,0', '直线两点重合');
    expectError('xf-affine-invert', '1,2,2,4,0,0', '行列式为 0');
    expectError('xf-xy-to-polar', '0,0,0,0', '原点');
    expectError('xf-vector-angle', '0,0,1,0', '零向量');
    expectError('xf-world-to-screen', '0,0,0,0,0', '缩放为 0');
    expectError('xf-screen-to-world', '0,0,-1,0,0', '缩放为负');

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
