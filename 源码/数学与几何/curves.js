/* curves.js —— 多边形 / 折线 / 曲线数值工具（20 项）
 * 浏览器经典脚本：IIFE、纯 JS、无依赖、不访问网络与 DOM。
 * 沿用全局 add(id, cat, name, desc, sample, actions) 与 calc.js 的 calc(id, cat, name, desc, sample, fn) 注册；
 * 全部为 geo 分类，id 以 curve- 开头，与 geometry.js（规则图形计算）、transforms.js（点变换与矩阵）不重复。
 *
 * 输入约定：
 *   - 顶点写成 "x,y"，点之间用空格、换行或分号分隔；多边形首尾重复时自动去掉重复末点。
 *   - 附加参数写在 "|" 之后，如 "0,0 4,0 4,3 0,3 | 0.5"。
 *   - 平面直角坐标 y 向上，逆时针为正；输出保留 12 位有效数字，绝对值小于 1e-12 的浮点噪声按 0 处理。
 *   - 点列表最多 5000 点；重采样点数折线为 2–2000，多边形为 3–2000。
 *
 * 自测：node 测试/test.cjs
 */
;(function () {
  'use strict';

  var EPS = 1e-12, MAXP = 5000, MAXN = 2000;
  /* ---------- 解析、校验与格式化 ---------- */
  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function num(v) {
    if (typeof v !== 'number' || !isFinite(v)) throw Error('计算结果不是有限数字，请检查输入范围');
    if (Math.abs(v) < EPS) v = 0;
    return String(+v.toPrecision(12));
  }
  function pt(p) { return num(p[0]) + ',' + num(p[1]); }
  function list(pts) { return pts.map(pt).join(' '); }
  function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }

  function toNum(token, label) {
    var s = String(token == null ? '' : token).trim();
    if (!NUM_RE.test(s) || !isFinite(+s)) throw Error(label + '不是有效数字：' + (s || '空'));
    return +s;
  }

  function parsePoints(input, min, whole) {
    var text = String(input == null ? '' : input).replace(/[，、]/g, ',').replace(/[;；]/g, ' ').trim();
    if (!text) throw Error((whole || '顶点列表') + '不能为空');
    var parts = text.split(/\s+/);
    if (parts.length > MAXP) throw Error('点数过多，最多 ' + MAXP + ' 个点');
    var pts = parts.map(function (part, i) {
      var xy = part.split(',');
      if (xy.length !== 2) throw Error('第 ' + (i + 1) + ' 个点应写成 x,y');
      return [toNum(xy[0], '第 ' + (i + 1) + ' 个点的 x 坐标'),
        toNum(xy[1], '第 ' + (i + 1) + ' 个点的 y 坐标')];
    });
    if (pts.length < min) throw Error((whole || '顶点列表') + '至少需要 ' + min + ' 个点');
    return pts;
  }

  // 多边形环：至少 3 个不重复顶点，去掉首尾重复的闭合点
  function parseRing(input) {
    var pts = parsePoints(input, 3, '多边形顶点列表');
    while (pts.length > 2 && same(pts[0], pts[pts.length - 1])) pts.pop();
    if (pts.length < 3) throw Error('多边形至少需要 3 个不重复的顶点');
    return pts;
  }

  // 拆出 "|" 前的列表与 "|" 后的参数
  function splitArg(input, tailName) {
    var s = String(input == null ? '' : input).replace(/｜/g, '|');
    var k = s.indexOf('|');
    if (k < 0) throw Error('请用 | 分隔列表与' + tailName);
    return [s.slice(0, k), s.slice(k + 1).trim()];
  }

  function checkNonNeg(v, name) {
    if (!(v >= 0)) throw Error(name + '不能为负数');
    return v;
  }
  function check01(t) {
    if (!(t >= 0 && t <= 1)) throw Error('参数 t 必须在 0 到 1 之间');
    return t;
  }
  function checkCount(tail, min, label) {
    var s = String(tail == null ? '' : tail).trim();
    if (!/^\+?\d+$/.test(s)) throw Error(label + '必须是整数');
    var n = +s;
    if (n < min || n > MAXN) throw Error(label + '必须在 ' + min + ' 到 ' + MAXN + ' 之间');
    return n;
  }

  /* ---------- 多边形公共算法 ---------- */
  function signedArea(pts) {
    var s = 0;
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }
  function perimeter(pts, closed) {
    var s = 0, n = pts.length, m = closed ? n : n - 1;
    for (var i = 0; i < m; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      s += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return s;
  }
  function cross(o, a, b) {
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  }

  // 单调链凸包：逆时针，去掉边上的共线中间点；全部共线时退化为两端点
  function convexHull(points) {
    var sorted = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var u = [];
    for (var i = 0; i < sorted.length; i++) {
      if (!u.length || !same(u[u.length - 1], sorted[i])) u.push(sorted[i]);
    }
    if (u.length <= 2) return u;
    var lower = [], upper = [];
    for (i = 0; i < u.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], u[i]) <= EPS) lower.pop();
      lower.push(u[i]);
    }
    for (i = u.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], u[i]) <= EPS) upper.pop();
      upper.push(u[i]);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  // 点是否在线段上（含端点，带浮点容差）
  function onSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    var px = p[0] - a[0], py = p[1] - a[1];
    if (len <= EPS) return Math.hypot(px, py) <= EPS;
    if (Math.abs(px * dy - py * dx) > EPS * len) return false;
    var t = (px * dx + py * dy) / (dx * dx + dy * dy);
    return t >= -EPS && t <= 1 + EPS;
  }

  // 射线法：返回 内部 / 边上 / 外部
  function wherePoint(pts, p) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[j], b = pts[i];
      if (onSegment(p, a, b)) return '边上';
      if ((a[1] > p[1]) !== (b[1] > p[1])) {
        var x = a[0] + (p[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1]);
        if (p[0] < x) inside = !inside;
      }
    }
    return inside ? '内部' : '外部';
  }

  // Douglas–Peucker（迭代栈，避免深递归）；保留首尾点，去掉偏差不超过 eps 的中间点
  function rdp(pts, eps) {
    var n = pts.length, keep = new Array(n).fill(false), stack = [[0, n - 1]];
    keep[0] = keep[n - 1] = true;
    while (stack.length) {
      var seg = stack.pop(), a = seg[0], b = seg[1];
      if (b - a < 2) continue;
      var ax = pts[a][0], ay = pts[a][1];
      var dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = Math.hypot(dx, dy);
      var maxD = -1, idx = -1;
      for (var i = a + 1; i < b; i++) {
        var px = pts[i][0] - ax, py = pts[i][1] - ay;
        // 首尾重合（闭合环）时退化为到起点的距离
        var d = len === 0 ? Math.hypot(px, py) : Math.abs(dx * py - dy * px) / len;
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > eps) {
        keep[idx] = true;
        stack.push([a, idx], [idx, b]);
      }
    }
    return pts.filter(function (_, i) { return keep[i]; });
  }

  /* ---------- 折线 / 弧长/重采样公共算法 ---------- */
  function cumulative(pts) {
    var acc = [0];
    for (var i = 1; i < pts.length; i++) {
      acc[i] = acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    return acc;
  }
  function pointAt(pts, acc, d) {
    var n = pts.length, total = acc[n - 1];
    if (d <= 0) return pts[0].slice();
    if (d >= total) return pts[n - 1].slice();
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (acc[mid] <= d) lo = mid; else hi = mid;
    }
    var t = (d - acc[lo]) / (acc[hi] - acc[lo]);
    return [pts[lo][0] + t * (pts[hi][0] - pts[lo][0]), pts[lo][1] + t * (pts[hi][1] - pts[lo][1])];
  }

  /* ======================= 多边形（9 项） ======================= */

  add('curve-poly-area', 'geo', '多边形面积', '输入顶点列表，求面积与周长', '0,0 4,0 4,3 0,3', {
    '计算': function (s) {
      var pts = parseRing(s);
      return '面积：' + num(Math.abs(signedArea(pts))) + '，周长：' + num(perimeter(pts, true));
    }
  });

  add('curve-poly-orient', 'geo', '多边形绕向', '判断顶点顺序是逆时针、顺时针还是退化', '0,0 4,0 4,3 0,3', {
    '计算': function (s) {
      var a = signedArea(parseRing(s));
      return '绕向：' + (Math.abs(a) < EPS ? '退化' : a > 0 ? '逆时针' : '顺时针') + '，有向面积：' + num(a);
    }
  });

  add('curve-poly-centroid', 'geo', '多边形重心', '按顶点列表求均匀多边形的面积重心', '0,0 4,0 4,3 0,3', {
    '计算': function (s) {
      var pts = parseRing(s), a = signedArea(pts), sx = 0, sy = 0;
      if (Math.abs(a) < EPS) throw Error('多边形面积为零，重心无定义');
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length], c = p[0] * q[1] - q[0] * p[1];
        sx += (p[0] + q[0]) * c;
        sy += (p[1] + q[1]) * c;
      }
      return '重心 x：' + num(sx / (6 * a)) + '，重心 y：' + num(sy / (6 * a)) + '，面积：' + num(Math.abs(a));
    }
  });

  add('curve-poly-bbox', 'geo', '多边形外接矩形', '求顶点列表的轴对齐外接矩形与宽高', '1,-2 5,4 -3,0', {
    '计算': function (s) {
      var pts = parseRing(s), x0 = pts[0][0], x1 = x0, y0 = pts[0][1], y1 = y0;
      for (var i = 1; i < pts.length; i++) {
        x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]);
        y0 = Math.min(y0, pts[i][1]); y1 = Math.max(y1, pts[i][1]);
      }
      return 'x：' + num(x0) + ' ~ ' + num(x1) + '，y：' + num(y0) + ' ~ ' + num(y1) +
        '，宽：' + num(x1 - x0) + '，高：' + num(y1 - y0);
    }
  });

  add('curve-poly-reverse', 'geo', '多边形顶点反向', '反转顶点顺序以切换绕向，首点不变', '0,0 4,0 4,3 0,3', {
    '计算': function (s) {
      var pts = parseRing(s);
      return list([pts[0]].concat(pts.slice(1).reverse()));
    }
  });

  add('curve-poly-hull', 'geo', '多边形凸包', '用单调链求凸包顶点（逆时针）与面积', '0,0 4,0 4,3 0,3 2,1.5', {
    '计算': function (s) {
      var hull = convexHull(parsePoints(s, 3, '顶点列表'));
      var area = hull.length >= 3 ? Math.abs(signedArea(hull)) : 0;
      return '凸包顶点：' + list(hull) + '，顶点数：' + hull.length + '，凸包面积：' + num(area);
    }
  });

  add('curve-poly-contain', 'geo', '点在多边形内', '顶点列表 | 查询点 x,y，判断内外及边界', '0,0 4,0 4,3 0,3 | 2,1', {
    '计算': function (s) {
      var parts = splitArg(s, '查询点 x,y');
      var ring = parseRing(parts[0]);
      var p = parsePoints(parts[1], 1, '查询点')[0];
      return '位置：' + wherePoint(ring, p);
    }
  });

  add('curve-poly-simplify', 'geo', '多边形简化', '顶点列表 | 容差，Douglas–Peucker 简化闭合环', '0,0 2,0 4,0 4,3 0,3 | 0.1', {
    '计算': function (s) {
      var parts = splitArg(s, '简化容差（≥0）');
      var ring = parseRing(parts[0]);
      var eps = checkNonNeg(toNum(parts[1], '简化容差'), '简化容差');
      var out = rdp(ring.concat([ring[0]]), eps);
      out.pop(); // 去掉与起点重复的闭合点
      if (out.length < 3) throw Error('容差过大：简化后不足 3 个顶点，请减小容差');
      return '简化后 ' + out.length + ' 点：' + list(out);
    }
  });

  add('curve-poly-resample', 'geo', '多边形等距重采样', '顶点列表 | 点数 N，沿周长等距取 N 点', '0,0 4,0 4,4 0,4 | 8', {
    '计算': function (s) {
      var parts = splitArg(s, '重采样点数 N');
      var ring = parseRing(parts[0]);
      var n = checkCount(parts[1], 3, '重采样点数 N');
      var closed = ring.concat([ring[0]]), acc = cumulative(closed), total = acc[acc.length - 1];
      if (!(total > EPS)) throw Error('多边形周长为零，无法重采样');
      var out = [];
      for (var i = 0; i < n; i++) out.push(pointAt(closed, acc, total * i / n));
      return '重采样 ' + n + ' 点：' + list(out);
    }
  });

  /* ======================= 折线（5 项） ======================= */

  add('curve-line-length', 'geo', '折线长度', '输入折线点列表，求总长度与段数', '0,0 3,0 3,4', {
    '计算': function (s) {
      var pts = parsePoints(s, 2, '折线点列表');
      return '长度：' + num(perimeter(pts, false)) + '，段数：' + (pts.length - 1);
    }
  });

  add('curve-line-simplify', 'geo', '折线简化', '折线点列表 | 容差，Douglas–Peucker 简化', '0,0 1,0.1 2,-0.05 3,0 | 0.2', {
    '计算': function (s) {
      var parts = splitArg(s, '简化容差（≥0）');
      var pts = parsePoints(parts[0], 2, '折线点列表');
      var eps = checkNonNeg(toNum(parts[1], '简化容差'), '简化容差');
      var out = rdp(pts, eps);
      return '简化后 ' + out.length + ' 点：' + list(out);
    }
  });

  add('curve-line-resample', 'geo', '折线等距重采样', '折线点列表 | 点数 N，按弧长等距取 N 点', '0,0 3,0 3,4 | 5', {
    '计算': function (s) {
      var parts = splitArg(s, '重采样点数 N');
      var pts = parsePoints(parts[0], 2, '折线点列表');
      var n = checkCount(parts[1], 2, '重采样点数 N');
      var acc = cumulative(pts), total = acc[acc.length - 1], out = [];
      for (var i = 0; i < n; i++) out.push(pointAt(pts, acc, total * i / (n - 1)));
      return '重采样 ' + n + ' 点：' + list(out);
    }
  });

  add('curve-line-at', 'geo', '折线按弧长取点', '折线点列表 | 弧长 s，求距起点 s 处的坐标', '0,0 3,0 3,4 | 5.25', {
    '计算': function (s) {
      var parts = splitArg(s, '距起点的弧长 s');
      var pts = parsePoints(parts[0], 2, '折线点列表');
      var d = checkNonNeg(toNum(parts[1], '距起点的弧长 s'), '距起点的弧长 s');
      var acc = cumulative(pts), total = acc[acc.length - 1];
      if (d > total + EPS) throw Error('弧长 ' + num(d) + ' 超出折线总长 ' + num(total));
      var at = Math.min(d, total);
      return '点：' + pt(pointAt(pts, acc, at)) + '，距起点：' + num(at);
    }
  });

  add('curve-line-turn', 'geo', '折线转角', '累计折线各顶点转角，逆时针为正', '0,0 2,0 2,2 0,2', {
    '计算': function (s) {
      var pts = parsePoints(s, 2, '折线点列表'), net = 0, total = 0;
      for (var i = 1; i < pts.length - 1; i++) {
        var ax = pts[i][0] - pts[i - 1][0], ay = pts[i][1] - pts[i - 1][1];
        var bx = pts[i + 1][0] - pts[i][0], by = pts[i + 1][1] - pts[i][1];
        if (Math.hypot(ax, ay) <= EPS || Math.hypot(bx, by) <= EPS) {
          throw Error('第 ' + (i + 1) + ' 个点与相邻点重合，转角无定义');
        }
        var turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180 / Math.PI;
        net += turn;
        total += Math.abs(turn);
      }
      return '净转角：' + num(net) + '°，累计转角：' + num(total) + '°';
    }
  });

  /* ======================= 曲线坐标（6 项） ======================= */

  calc('curve-bezier-quad', 'geo', '二次贝塞尔坐标',
    '起点 x,起点 y,控制点 x,控制点 y,终点 x,终点 y,参数 t（0–1）', '0,0,0,4,4,4,0.5',
    function (x0, y0, x1, y1, x2, y2, t) {
      check01(t);
      var u = 1 - t;
      return 'x：' + num(u * u * x0 + 2 * u * t * x1 + t * t * x2) +
        '，y：' + num(u * u * y0 + 2 * u * t * y1 + t * t * y2);
    });

  function cubicPoint(p0, p1, p2, p3, t) {
    var u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
  }

  calc('curve-bezier-cubic', 'geo', '三次贝塞尔坐标',
    '起点 x,y,控制点1 x,y,控制点2 x,y,终点 x,y,参数 t（0–1）', '0,0,0,4,4,4,4,0,0.5',
    function (x0, y0, x1, y1, x2, y2, x3, y3, t) {
      check01(t);
      var p = cubicPoint([x0, y0], [x1, y1], [x2, y2], [x3, y3], t);
      return 'x：' + num(p[0]) + '，y：' + num(p[1]);
    });

  calc('curve-bezier-split', 'geo', '三次贝塞尔分割',
    '起点 x,y,控制点1 x,y,控制点2 x,y,终点 x,y,分割参数 t（0–1）', '0,0,0,4,4,4,4,0,0.5',
    function (x0, y0, x1, y1, x2, y2, x3, y3, t) {
      check01(t);
      function mix(a, b) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
      var p0 = [x0, y0], p1 = [x1, y1], p2 = [x2, y2], p3 = [x3, y3];
      var a = mix(p0, p1), b = mix(p1, p2), c = mix(p2, p3);
      var d = mix(a, b), e = mix(b, c), mid = mix(d, e);
      return '左段：' + list([p0, a, d, mid]) + '；右段：' + list([mid, e, c, p3]);
    });

  add('curve-catmull-rom', 'geo', 'Catmull-Rom 样条取点', '点列表 | 参数 t（0–1，按段均分），求 Catmull-Rom 样条坐标', '0,0 2,3 4,0 | 0.25', {
    '计算': function (s) {
      var parts = splitArg(s, '参数 t（0–1）');
      var pts = parsePoints(parts[0], 2, '样条点列表');
      var t = check01(toNum(parts[1], '参数 t'));
      var n = pts.length, segs = n - 1, u = t * segs;
      var i = Math.min(Math.floor(u), segs - 1), f = u - i;
      var p0 = i > 0 ? pts[i - 1] : pts[i], p1 = pts[i], p2 = pts[i + 1];
      var p3 = i + 2 < n ? pts[i + 2] : pts[i + 1];
      var f2 = f * f, f3 = f2 * f;
      function q(a, b, c, d) {
        return 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f2 + (-a + 3 * b - 3 * c + d) * f3);
      }
      return 'x：' + num(q(p0[0], p1[0], p2[0], p3[0])) + '，y：' + num(q(p0[1], p1[1], p2[1], p3[1]));
    }
  });

  calc('curve-arc-point', 'geo', '圆弧插值点',
    '圆心 x,圆心 y,半径 r,起始角 °,扫掠角 °（逆时针为正）,比例 t（0–1）', '0,0,2,0,90,0.5',
    function (cx, cy, r, a0, sweep, t) {
      if (!(r > 0)) throw Error('半径 r 必须大于 0');
      check01(t);
      var deg = a0 + sweep * t, rad = deg * Math.PI / 180;
      return 'x：' + num(cx + r * Math.cos(rad)) + '，y：' + num(cy + r * Math.sin(rad)) +
        '，角度：' + num(deg) + '°';
    });

  calc('curve-arc-through3', 'geo', '三点定圆弧',
    '点1 x,点1 y,点2 x,点2 y,点3 x,点3 y（三点不共线）', '0,0,2,0,0,2',
    function (x1, y1, x2, y2, x3, y3) {
      var a = x2 - x1, b = y2 - y1, c = x3 - x1, d = y3 - y1;
      var cr = a * d - b * c; // 2 倍三角形有向面积
      var side = Math.max(Math.hypot(a, b), Math.hypot(c, d), Math.hypot(x3 - x2, y3 - y2));
      if (!(side > 0) || Math.abs(cr) <= EPS * side * side) throw Error('三点共线或重合，无法确定圆弧');
      var ab = a * a + b * b, ac = c * c + d * d, two = 2 * cr;
      var ux = x1 + (d * ab - b * ac) / two, uy = y1 + (a * ac - c * ab) / two;
      return '圆心 x：' + num(ux) + '，圆心 y：' + num(uy) + '，半径：' + num(Math.hypot(ux - x1, uy - y1));
    });
})();
