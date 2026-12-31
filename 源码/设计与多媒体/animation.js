/* animation.js
 * 动画制作参数计算器（关键帧插值 / 缓动求值 / 循环帧 / 精灵图布局 等，20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)（见 calc.js）：它按 fn.length 校验逗号分隔
 * 数字的个数与有限性，并把结果转为字符串。本文件只负责定义域校验与公式，全部为纯计算，
 * 不含摄影曝光、景深、色温、码率等摄影视频已有功能（见 photography.js）。
 *
 * 单位约定：
 *   时间 s（毫秒另注 ms）；帧率 fps；进度与百分比 %（0~100）；角度 °；频率 Hz；
 *   尺寸 px；阻尼比无量纲（0~0.99，欠阻尼）；缓动输出为归一化值（通常 0~1，可回弹越界）。
 *   帧序号未注明时均从 0 开始；循环/往返帧输出帧号从 0 计，行列与时间码按惯例显示。
 *
 * 自测：node animation.js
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

  // ---------- 定义域校验（中文报错）与格式化 ----------
  function num(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error(name + '必须是有限数字');
    return x;
  }
  function range(name, x, lo, hi, unit) {
    num(name, x);
    if (x < lo || x > hi) throw Error(name + '需在 ' + lo + '~' + hi + (unit || '') + ' 之间');
    return x;
  }
  function integer(name, x, lo, hi) {
    num(name, x);
    if (Math.floor(x) !== x) throw Error(name + '必须是整数');
    if (x < lo || x > hi) throw Error(name + '需在 ' + lo + '~' + hi + ' 之间');
    return x;
  }
  function pct(name, x) {
    return range(name, x, 0, 100, '%');
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    var v = parseFloat(x.toFixed(d == null ? 2 : d));
    return String(v === 0 ? 0 : v);
  }
  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  // 三次贝塞尔单轴：B(u) = 3(1−u)²u·a + 3(1−u)u²·b + u³
  function bezierAxis(u, a, b) {
    var m = 1 - u;
    return 3 * m * m * u * a + 3 * m * u * u * b + u * u * u;
  }

  // 给定 x ∈ [0,1]，二分求 u 使 Bx(u)=x，再返回 By(u)；x1,x2∈[0,1] 时 Bx 单调
  function cubicBezierEase(x1, y1, x2, y2, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var lo = 0, hi = 1, u = x, i, xu;
    for (i = 0; i < 60; i++) {
      u = (lo + hi) / 2;
      xu = bezierAxis(u, x1, x2);
      if (xu < x) lo = u; else hi = u;
    }
    return bezierAxis((lo + hi) / 2, y1, y2);
  }

  // easeOutElastic：t=0 返回 0，t=1 返回 1，中间按阻尼正弦回弹
  function easeOutElastic(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    var c4 = 2 * Math.PI / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }

  // easeOutBounce：标准四段弹跳
  function easeOutBounce(t) {
    var n1 = 7.5625, d1 = 2.75;
    if (t < 1 / d1) {
      return n1 * t * t;
    } else if (t < 2 / d1) {
      t -= 1.5 / d1;
      return n1 * t * t + 0.75;
    } else if (t < 2.5 / d1) {
      t -= 2.25 / d1;
      return n1 * t * t + 0.9375;
    }
    t -= 2.625 / d1;
    return n1 * t * t + 0.984375;
  }

  // ---------- 关键帧与插值（5 项） ----------

  // 1. 线性插值：v = v0 + (v1 − v0) × 进度
  calc('anim-keyframe-lerp', 'media', '关键帧线性插值', '起始值,结束值,进度 %', '0,100,25',
    function (v0, v1, p) {
      num('起始值', v0); num('结束值', v1); pct('进度', p);
      return fmt(v0 + (v1 - v0) * p / 100, 6);
    });

  // 2. 时间进度：钳制到 0~100%，用于把时间映射为关键帧插值系数
  calc('anim-keyframe-progress', 'media', '关键帧时间进度', '当前时间 s,起始时间 s,结束时间 s', '0.5,0,2',
    function (now, start, end) {
      range('当前时间', now, -1e6, 1e6, ' s');
      range('起始时间', start, -1e6, 1e6, ' s');
      range('结束时间', end, -1e6, 1e6, ' s');
      if (end <= start) throw Error('结束时间必须大于起始时间');
      var p = (now - start) / (end - start) * 100;
      if (p < 0) p = 0;
      if (p > 100) p = 100;
      return fmt(p, 4) + '%';
    });

  // 3. 二次贝塞尔数值插值：B(t) = (1−t)²v0 + 2(1−t)t·vc + t²v1
  calc('anim-quad-bezier-value', 'media', '二次贝塞尔数值插值', '起始值,控制值,结束值,进度 %', '0,100,0,50',
    function (v0, vc, v1, p) {
      num('起始值', v0); num('控制值', vc); num('结束值', v1); pct('进度', p);
      var t = p / 100, m = 1 - t;
      return fmt(m * m * v0 + 2 * m * t * vc + t * t * v1, 6);
    });

  // 4. Catmull-Rom 样条插值（四个关键帧值过中间两点）：
  //    v = 0.5[2p1 + (−p0+p2)t + (2p0−5p1+4p2−p3)t² + (−p0+3p1−3p2+p3)t³]
  calc('anim-keyframe-catmull', 'media', 'Catmull-Rom 关键帧插值', '前值p0,起始值p1,结束值p2,后值p3,进度 %', '0,10,90,100,25',
    function (p0, p1, p2, p3, p) {
      num('前值p0', p0); num('起始值p1', p1); num('结束值p2', p2); num('后值p3', p3); pct('进度', p);
      var t = p / 100, t2 = t * t, t3 = t2 * t;
      var v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      return fmt(v, 6);
    });

  // 5. 角度最短路径插值：先把转角差归一到 (−180°, 180°]，线性推进后归一到 [0°, 360°)
  calc('anim-rotate-shortest', 'media', '角度最短路径插值', '起始角度 °,结束角度 °,进度 %', '350,10,50',
    function (start, end, p) {
      range('起始角度', start, -36000, 36000, '°');
      range('结束角度', end, -36000, 36000, '°');
      pct('进度', p);
      var delta = ((end - start) % 360 + 360) % 360;
      if (delta > 180) delta -= 360;
      var angle = start + delta * p / 100;
      var norm = ((angle % 360) + 360) % 360;
      return fmt(norm, 4) + '°（最短转角 ' + (delta > 0 ? '+' : '') + fmt(delta, 4) + '°）';
    });

  // ---------- 缓动与弹簧（5 项） ----------

  // 6. 三次贝塞尔缓动求值：对应 CSS cubic-bezier(x1,y1,x2,y2)，输入进度为 x，输出为 y
  calc('anim-ease-cubic-bezier', 'media', '三次贝塞尔缓动求值', '控制点1 x,控制点1 y,控制点2 x,控制点2 y,进度 %', '0.25,0.1,0.25,1,50',
    function (x1, y1, x2, y2, p) {
      range('控制点1 x', x1, 0, 1);
      range('控制点2 x', x2, 0, 1);
      range('控制点1 y', y1, -10, 10);
      range('控制点2 y', y2, -10, 10);
      pct('进度', p);
      return fmt(cubicBezierEase(x1, y1, x2, y2, p / 100), 6);
    });

  // 7. 弹性缓动求值（easeOutElastic）：2^(−10t)·sin((10t−0.75)·2π/3)+1
  calc('anim-ease-elastic', 'media', '弹性缓动 easeOutElastic', '进度 %', '50',
    function (p) {
      pct('进度', p);
      return fmt(easeOutElastic(p / 100), 6);
    });

  // 8. 弹跳缓动求值（easeOutBounce）：四段抛物线落地回弹，结果 0~1
  calc('anim-ease-bounce', 'media', '弹跳缓动 easeOutBounce', '进度 %', '50',
    function (p) {
      pct('进度', p);
      return fmt(easeOutBounce(p / 100), 6);
    });

  // 9. 阶梯缓动：floor(进度×步数)/步数（终点 100% 取满步），输出百分比与阶次
  calc('anim-ease-steps', 'media', '阶梯缓动求值', '进度 %,步数', '50,4',
    function (p, n) {
      pct('进度', p);
      integer('步数', n, 1, 1000);
      var k = Math.floor(p / 100 * n);
      if (k > n) k = n;
      return fmt(k / n * 100, 4) + '%（第 ' + k + '/' + n + ' 阶）';
    });

  // 10. 欠阻尼弹簧阶跃过冲 Mp = exp(−πζ/√(1−ζ²))×100%，首峰时间 Tp = 1/(2f√(1−ζ²))
  calc('anim-spring-overshoot', 'media', '弹簧过冲与峰值时间', '阻尼比,固有频率 Hz', '0.3,2',
    function (zeta, f) {
      num('阻尼比', zeta);
      if (zeta < 0 || zeta > 0.99) throw Error('阻尼比需在 0~0.99 之间（欠阻尼才有过冲）');
      range('固有频率', f, 0.01, 1000, ' Hz');
      var root = Math.sqrt(1 - zeta * zeta);
      var overshoot = Math.exp(-Math.PI * zeta / root) * 100;
      var tp = 1 / (2 * f * root);
      return '过冲 ' + fmt(overshoot, 2) + '%，首峰 ' + fmt(tp, 4) + ' s';
    });

  // ---------- 帧与循环（4 项） ----------

  // 11. 补间总帧数 = round(时长 × 帧率)，不含结束帧之外的额外一帧
  calc('anim-frame-count', 'media', '补间总帧数', '时长 s,帧率 fps', '5,24',
    function (dur, fps) {
      range('时长', dur, 0.001, 36000, ' s');
      range('帧率', fps, 1, 1000, ' fps');
      var raw = dur * fps;
      if (raw < 0.5) throw Error('时长 × 帧率不足 0.5 帧，无法取整');
      return Math.round(raw) + ' 帧';
    });

  // 12. 循环帧序号：对总帧数取模，并给出从 1 计的第几轮（当前帧为从 0 计的总帧号）
  calc('anim-loop-frame', 'media', '循环帧序号', '当前帧,循环帧数', '25,24',
    function (frame, total) {
      integer('当前帧', frame, 0, 1e9);
      integer('循环帧数', total, 1, 1e6);
      var round = Math.floor(frame / total);
      var idx = frame % total;
      return '帧号 ' + idx + '（第 ' + (round + 1) + ' 轮，帧号从 0 计）';
    });

  // 13. 往返帧序号（ping-pong）：周期 2(N−1)，前 N 帧去程，后 N−2 帧回程
  calc('anim-pingpong-frame', 'media', '往返帧序号', '当前帧,循环帧数', '25,24',
    function (frame, total) {
      integer('当前帧', frame, 0, 1e9);
      integer('循环帧数', total, 1, 1e6);
      if (total === 1) return '帧号 0（仅 1 帧，从 0 计）';
      var span = total - 1;
      var phase = frame % (2 * span);
      var idx, dir;
      if (phase < span) {
        idx = phase;
        dir = '去程';
      } else if (phase === span) {
        idx = span;
        dir = '折返点';
      } else {
        idx = 2 * span - phase;
        dir = '回程';
      }
      return '帧号 ' + idx + '（' + dir + '，帧号从 0 计）';
    });

  // 14. 帧序号转时间码：HH:MM:SS:FF（整帧率，非丢帧），并附总秒数
  calc('anim-frame-timecode', 'media', '帧序号转时间码', '帧序号,帧率 fps', '90,24',
    function (frame, fps) {
      integer('帧序号', frame, 0, 1e9);
      integer('帧率', fps, 1, 240);
      var totalSec = Math.floor(frame / fps);
      var ff = frame % fps;
      var hh = Math.floor(totalSec / 3600);
      var mm = Math.floor((totalSec % 3600) / 60);
      var ss = totalSec % 60;
      return pad2(hh) + ':' + pad2(mm) + ':' + pad2(ss) + ':' + pad2(ff) +
        '（' + fmt(frame / fps, 3) + ' s）';
    });

  // ---------- 精灵图（3 项） ----------

  // 15. 精灵图布局：行数 = ceil(帧数/每行帧数)，图集尺寸 = 每行帧数×单帧宽 × 行数×单帧高
  calc('anim-sprite-layout', 'media', '精灵图布局尺寸', '帧数,每行帧数,单帧宽 px,单帧高 px', '12,4,64,64',
    function (count, perRow, w, h) {
      integer('帧数', count, 1, 10000);
      integer('每行帧数', perRow, 1, 10000);
      range('单帧宽', w, 1, 16384, ' px');
      range('单帧高', h, 1, 16384, ' px');
      var rows = Math.ceil(count / perRow);
      var slots = rows * perRow;
      return rows + ' 行 × ' + perRow + ' 列，图集 ' + fmt(perRow * w, 2) + ' × ' + fmt(rows * h, 2) +
        ' px，空槽 ' + (slots - count) + ' 个';
    });

  // 16. 精灵图单帧坐标：帧序号从 0 计，先行后列；输出行列从 1 计与左上角裁切坐标
  calc('anim-sprite-cell', 'media', '精灵图单帧坐标', '帧序号,每行帧数,单帧宽 px,单帧高 px', '6,4,64,64',
    function (frame, perRow, w, h) {
      integer('帧序号', frame, 0, 99999999);
      integer('每行帧数', perRow, 1, 10000);
      range('单帧宽', w, 1, 16384, ' px');
      range('单帧高', h, 1, 16384, ' px');
      var row = Math.floor(frame / perRow);
      var col = frame % perRow;
      return '第 ' + (row + 1) + ' 行第 ' + (col + 1) + ' 列（从 1 计），裁切 x=' + fmt(col * w, 2) +
        ' px, y=' + fmt(row * h, 2) + ' px';
    });

  // 17. 精灵动画一轮时长 = 帧数 × 单帧时长；同时给出等效帧率 1000/单帧毫秒
  calc('anim-sprite-duration', 'media', '精灵动画一轮时长', '帧数,单帧时长 ms', '12,80',
    function (count, ms) {
      integer('帧数', count, 1, 100000);
      range('单帧时长', ms, 1, 60000, ' ms');
      var totalMs = count * ms;
      return fmt(totalMs / 1000, 4) + ' s（' + fmt(totalMs, 2) + ' ms，等效 ' +
        fmt(1000 / ms, 3) + ' fps）';
    });

  // ---------- 时间编排（3 项） ----------

  // 18. 错峰动画总时长 = 单个时长 + (元素个数−1) × 错峰间隔
  calc('anim-stagger-total', 'media', '错峰动画总时长', '单个时长 s,元素个数,错峰间隔 s', '0.6,5,0.1',
    function (dur, count, gap) {
      range('单个时长', dur, 0.001, 36000, ' s');
      integer('元素个数', count, 1, 100000);
      range('错峰间隔', gap, 0, 36000, ' s');
      var last = (count - 1) * gap;
      return fmt(dur + last, 4) + ' s（末元素延迟 ' + fmt(last, 4) + ' s 开始）';
    });

  // 19. 循环动画总时长 = 延迟 + 单次时长 × 循环次数
  calc('anim-total-duration', 'media', '循环动画总时长', '单次时长 s,循环次数,延迟 s', '1.2,3,0.5',
    function (dur, count, delay) {
      range('单次时长', dur, 0.001, 36000, ' s');
      integer('循环次数', count, 1, 100000);
      range('延迟', delay, 0, 36000, ' s');
      return fmt(delay + dur * count, 4) + ' s（延迟 ' + fmt(delay, 4) + ' s + ' + count +
        ' 次 × ' + fmt(dur, 4) + ' s）';
    });

  // 20. 关键帧平均间隔 = 总时长 / (关键帧数−1)，并换算为帧数/段
  calc('anim-keyframe-spacing', 'media', '关键帧平均间隔', '总时长 s,关键帧数,帧率 fps', '2,5,24',
    function (dur, keys, fps) {
      range('总时长', dur, 0.001, 36000, ' s');
      integer('关键帧数', keys, 2, 100000);
      range('帧率', fps, 1, 1000, ' fps');
      var segs = keys - 1;
      var step = dur / segs;
      return fmt(step, 4) + ' s/段（' + fmt(step * fps, 2) + ' 帧/段，共 ' + segs + ' 段）';
    });

  // ---------- Node 自测：模拟 calc.js 的逗号数字解析 ----------
  if (tests) {
    var pass = 0, fail = 0;
    var byId = {}, seen = {};

    function ok(cond, label) {
      if (cond) { pass += 1; console.log('OK   ' + label); }
      else { fail += 1; console.log('FAIL ' + label); }
    }

    function run(fn, input) {
      var args = input.split(/[,，]/);
      if (args.length !== fn.length) throw Error('请按顺序输入 ' + fn.length + ' 个数值，用逗号分隔');
      var values = args.map(function (s, i) {
        var token = s.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
          throw Error('第 ' + (i + 1) + ' 项不是有效数字');
        }
        return +token;
      });
      var result = fn.apply(null, values);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) {
        throw Error('计算超出范围，请检查输入');
      }
      return String(result);
    }

    function eq(key, input, want) {
      var got;
      try { got = run(byId[key], input); } catch (e) { got = '错误：' + e.message; }
      ok(got === want, key + '(' + input + ') = ' + got + (got === want ? '' : '，期望 ' + want));
    }

    function bad(key, input) {
      var msg = null;
      try { run(byId[key], input); } catch (e) { msg = e.message; }
      ok(msg !== null, key + '(' + input + ') 应拦截' + (msg === null ? '，却未报错' : '：' + msg));
    }

    // 注册项基础检查 + 示例可算
    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      ok(t.id.indexOf('anim-') === 0 && t.cat === 'media', '编号/分类 ' + t.id + ' / ' + t.cat);
      ok(!seen[t.id], '编号唯一 ' + t.id);
      seen[t.id] = true;
      try {
        var out = run(t.fn, t.example);
        ok(out.length > 0, t.id + '(' + t.example + ') = ' + out);
      } catch (e) {
        ok(false, t.id + '(' + t.example + ') 出错：' + e.message);
      }
    });
    ok(tests.length === 20, '工具数量应为 20，实际 ' + tests.length);

    // 关键帧与插值
    eq('anim-keyframe-lerp', '0,100,25', '25');
    eq('anim-keyframe-lerp', '10,20,0', '10');
    eq('anim-keyframe-lerp', '10,20,100', '20');
    eq('anim-keyframe-progress', '0.5,0,2', '25%');
    eq('anim-keyframe-progress', '-1,0,2', '0%');
    eq('anim-keyframe-progress', '3,0,2', '100%');
    eq('anim-quad-bezier-value', '0,100,0,50', '50');
    eq('anim-quad-bezier-value', '0,100,0,0', '0');
    eq('anim-keyframe-catmull', '0,10,90,100,25', '26.71875');
    eq('anim-keyframe-catmull', '0,10,90,100,100', '90');
    eq('anim-rotate-shortest', '350,10,50', '0°（最短转角 +20°）');
    eq('anim-rotate-shortest', '10,350,50', '0°（最短转角 -20°）');
    eq('anim-rotate-shortest', '0,180,50', '90°（最短转角 +180°）');

    // 缓动与弹簧
    eq('anim-ease-cubic-bezier', '0.25,0.1,0.25,1,50', '0.802403');
    eq('anim-ease-cubic-bezier', '0.25,0.1,0.25,1,0', '0');
    eq('anim-ease-cubic-bezier', '0.25,0.1,0.25,1,100', '1');
    eq('anim-ease-elastic', '50', '1.015625');
    eq('anim-ease-elastic', '0', '0');
    eq('anim-ease-elastic', '100', '1');
    eq('anim-ease-bounce', '50', '0.765625');
    eq('anim-ease-bounce', '0', '0');
    eq('anim-ease-bounce', '100', '1');
    eq('anim-ease-steps', '50,4', '50%（第 2/4 阶）');
    eq('anim-ease-steps', '30,4', '25%（第 1/4 阶）');
    eq('anim-ease-steps', '0,4', '0%（第 0/4 阶）');
    eq('anim-ease-steps', '100,4', '100%（第 4/4 阶）');
    eq('anim-spring-overshoot', '0.3,2', '过冲 37.23%，首峰 0.2621 s');
    eq('anim-spring-overshoot', '0,2', '过冲 100%，首峰 0.25 s');

    // 帧与循环
    eq('anim-frame-count', '5,24', '120 帧');
    eq('anim-frame-count', '2.2,25', '55 帧');
    eq('anim-loop-frame', '25,24', '帧号 1（第 2 轮，帧号从 0 计）');
    eq('anim-loop-frame', '23,24', '帧号 23（第 1 轮，帧号从 0 计）');
    eq('anim-pingpong-frame', '25,24', '帧号 21（回程，帧号从 0 计）');
    eq('anim-pingpong-frame', '23,24', '帧号 23（折返点，帧号从 0 计）');
    eq('anim-pingpong-frame', '46,24', '帧号 0（去程，帧号从 0 计）');
    eq('anim-pingpong-frame', '5,1', '帧号 0（仅 1 帧，从 0 计）');
    eq('anim-frame-timecode', '90,24', '00:00:03:18（3.75 s）');
    eq('anim-frame-timecode', '0,24', '00:00:00:00（0 s）');
    eq('anim-frame-timecode', '2073600,24', '24:00:00:00（86400 s）');

    // 精灵图
    eq('anim-sprite-layout', '12,4,64,64', '3 行 × 4 列，图集 256 × 192 px，空槽 0 个');
    eq('anim-sprite-layout', '10,4,64,64', '3 行 × 4 列，图集 256 × 192 px，空槽 2 个');
    eq('anim-sprite-cell', '6,4,64,64', '第 2 行第 3 列（从 1 计），裁切 x=128 px, y=64 px');
    eq('anim-sprite-cell', '0,4,64,64', '第 1 行第 1 列（从 1 计），裁切 x=0 px, y=0 px');
    eq('anim-sprite-duration', '12,80', '0.96 s（960 ms，等效 12.5 fps）');
    eq('anim-sprite-duration', '1,1000', '1 s（1000 ms，等效 1 fps）');

    // 时间编排
    eq('anim-stagger-total', '0.6,5,0.1', '1 s（末元素延迟 0.4 s 开始）');
    eq('anim-stagger-total', '1,1,0.2', '1 s（末元素延迟 0 s 开始）');
    eq('anim-total-duration', '1.2,3,0.5', '4.1 s（延迟 0.5 s + 3 次 × 1.2 s）');
    eq('anim-total-duration', '1,1,0', '1 s（延迟 0 s + 1 次 × 1 s）');
    eq('anim-keyframe-spacing', '2,5,24', '0.5 s/段（12 帧/段，共 4 段）');
    eq('anim-keyframe-spacing', '1,2,30', '1 s/段（30 帧/段，共 1 段）');

    // 越界 / 类型拦截
    bad('anim-keyframe-lerp', '0,100,101');
    bad('anim-keyframe-lerp', '0,100,-1');
    bad('anim-keyframe-progress', '1,2,2');
    bad('anim-quad-bezier-value', '0,100,0,101');
    bad('anim-keyframe-catmull', '0,10,90,100,120');
    bad('anim-rotate-shortest', '0,90,150');
    bad('anim-ease-cubic-bezier', '1.2,0,0.25,1,50');
    bad('anim-ease-cubic-bezier', '0.25,0,0.25,11,50');
    bad('anim-ease-cubic-bezier', '0.25,0,0.25,1,-10');
    bad('anim-ease-elastic', '101');
    bad('anim-ease-bounce', '-1');
    bad('anim-ease-steps', '50,0');
    bad('anim-ease-steps', '50,4.5');
    bad('anim-spring-overshoot', '1,2');
    bad('anim-spring-overshoot', '0.3,0');
    bad('anim-frame-count', '5,0');
    bad('anim-frame-count', '0.01,1');
    bad('anim-loop-frame', '-1,24');
    bad('anim-loop-frame', '25,0');
    bad('anim-pingpong-frame', '25,0');
    bad('anim-frame-timecode', '-1,24');
    bad('anim-frame-timecode', '90,23.976');
    bad('anim-sprite-layout', '12,0,64,64');
    bad('anim-sprite-layout', '12,4,20000,64');
    bad('anim-sprite-cell', '6,0,64,64');
    bad('anim-sprite-duration', '12,0');
    bad('anim-stagger-total', '0.6,5.5,0.1');
    bad('anim-stagger-total', '0.6,5,-0.1');
    bad('anim-total-duration', '1.2,0,0.5');
    bad('anim-keyframe-spacing', '2,1,24');
    bad('anim-keyframe-spacing', '0,5,24');

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
