/* vectorart.js —— SVG 图形路径与矢量设计工具（40 项，cat=design，id=vectorart-*）
 * 经典浏览器脚本：IIFE、纯 JS、无依赖、无网络、不读写 DOM。
 * 依赖全局 add(id, cat, name, desc, sample, actions)；Node 下自动收集供内置自测使用。
 * 所有工具均为单动作「处理」：输入纯文本，返回路径 d 或完整 SVG 文本；非法输入抛中文错误。
 * 路径解析仅支持 M/L/H/V/C/S/Q/T/Z（绝对或相对），圆弧命令 A/a 由专门工具处理，通用解析器会拒绝。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var PATH_NUM_RE = /^[+-]?(?:(?:\d+\.?\d*)|(?:\.\d+))(?:[eE][+-]?\d+)?/;
  var MAX_TEXT = 40000;
  var MAX_FLAT_POINTS = 5000;

  /* ---------- 通用校验与格式化 ---------- */

  function fail(message) {
    throw new Error(message);
  }

  function textOf(input) {
    if (typeof input !== 'string') fail('输入必须是文本字符串');
    var text = input.replace(/^\uFEFF/, '').trim();
    if (!text) fail('输入不能为空');
    if (text.length > MAX_TEXT) fail('输入过长，请控制在 ' + MAX_TEXT + ' 个字符以内');
    return text;
  }

  function nonEmptyLines(input) {
    return textOf(input).split(/\r\n|\r|\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  }

  function parseNumToken(token, label) {
    if (typeof token !== 'string') fail(label + '必须是数字');
    var text = token.trim();
    if (!text) fail(label + '不能为空');
    if (!NUM_RE.test(text)) fail(label + '不是有效数字：' + text);
    var value = Number(text);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function splitArgs(input, names, required) {
    var text = textOf(input);
    if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔参数');
    var parts = text.split(',');
    var min = required === undefined ? names.length : required;
    if (parts.length < min || parts.length > names.length) {
      var expected = min === names.length ? String(names.length) : min + '~' + names.length;
      fail('需要 ' + expected + ' 项（' + names.join('、') + '），实际输入 ' + parts.length + ' 项');
    }
    return parts.map(function (part, index) {
      var token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）不能为空');
      if (!NUM_RE.test(token)) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）不是有效数字：' + token);
      var value = Number(token);
      if (!Number.isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）超出可计算范围');
      return value;
    });
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (!(value >= 0)) fail(label + '不能为负数');
    return value;
  }

  function inRange(value, label, min, max) {
    if (!(value >= min && value <= max)) fail(label + '必须在 ' + min + '~' + max + ' 之间');
    return value;
  }

  function integerIn(value, label, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) {
      fail(label + '必须是 ' + min + '~' + max + ' 的整数');
    }
    return value;
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字');
    var d = digits === undefined ? 3 : digits;
    var s = value.toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0' || s === '') s = '0';
    return s;
  }

  function escapeXml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function deg2rad(deg) {
    return deg * Math.PI / 180;
  }

  function normDeg(deg) {
    var r = deg % 360;
    return r < 0 ? r + 360 : r;
  }

  function mid(a, b) {
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }

  function dist(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  function samePoint(a, b) {
    return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  }

  function signedPow(base, exponent) {
    if (base === 0) return 0;
    return (base < 0 ? -1 : 1) * Math.pow(Math.abs(base), exponent);
  }

  function firstLineNumberAndRest(input, label) {
    var lines = nonEmptyLines(input);
    if (lines.length < 2) fail('第一行请填写' + label + '，其余行填写 SVG 路径 d');
    var value = parseNumToken(lines[0], label);
    return { value: value, pathText: lines.slice(1).join(' ') };
  }

  function parsePointLines(lines, fromIndex, min, max, pointLabel) {
    var pts = [];
    for (var i = fromIndex; i < lines.length; i += 1) {
      var parts = lines[i].split(',');
      if (parts.length !== 2) fail('第 ' + (i + 1) + ' 行需要 2 个数字（x,y），实际输入 ' + parts.length + ' 项');
      var x = parseNumToken(parts[0], '第 ' + (i + 1) + ' 行 x');
      var y = parseNumToken(parts[1], '第 ' + (i + 1) + ' 行 y');
      pts.push([x, y]);
    }
    if (pts.length < min || pts.length > max) {
      fail(pointLabel + '需要 ' + min + '~' + max + ' 个点，实际输入 ' + pts.length + ' 个');
    }
    for (var k = 1; k < pts.length; k += 1) {
      if (samePoint(pts[k - 1], pts[k])) fail('第 ' + k + ' 与第 ' + (k + 1) + ' 个点不能重合（' + pointLabel + '）');
    }
    return pts;
  }

  /* ---------- SVG 路径解析与序列化（M/L/H/V/C/S/Q/T/Z） ---------- */

  var PATH_ARITY = { M: 2, m: 2, L: 2, l: 2, H: 1, h: 1, V: 1, v: 1, C: 6, c: 6, S: 4, s: 4, Q: 4, q: 4, T: 2, t: 2, Z: 0, z: 0 };

  function parsePath(input) {
    var text = textOf(input);
    var i = 0, len = text.length;
    function skipSep() {
      while (i < len && /[\s,]/.test(text.charAt(i))) i += 1;
    }
    skipSep();
    if (i >= len) fail('路径不能为空');
    if (text.charAt(i) !== 'M' && text.charAt(i) !== 'm') fail('路径必须以 M 或 m 命令开头（例如 M 0 0 L 10 10）');
    var segs = [];
    var cur = [0, 0], start = [0, 0], prevC = null, prevQ = null, cmd = null;

    function readNumber() {
      skipSep();
      if (i >= len) return null;
      var m = PATH_NUM_RE.exec(text.slice(i));
      if (!m) return null;
      i += m[0].length;
      var value = Number(m[0]);
      if (!Number.isFinite(value)) fail('路径中的数字超出可计算范围：' + m[0]);
      return value;
    }

    function readArgs(count, command) {
      var vals = [];
      for (var k = 0; k < count; k += 1) {
        var v = readNumber();
        if (v === null) fail('命令 ' + command + ' 需要 ' + count + ' 个数字参数，实际不足');
        vals.push(v);
      }
      return vals;
    }

    while (true) {
      skipSep();
      if (i >= len) break;
      var ch = text.charAt(i);
      if (/[A-Za-z]/.test(ch)) {
        i += 1;
        if (ch === 'A' || ch === 'a') fail('暂不支持 SVG 圆弧命令 A/a，请改用 C/Q 曲线或其他圆弧工具');
        if (!(ch in PATH_ARITY)) fail('不支持的路径命令：' + ch);
        cmd = ch;
      } else if (!cmd) {
        fail('路径第 ' + (i + 1) + ' 个字符附近缺少命令字母（如 M、L、C）');
      }
      var C = cmd.toUpperCase();
      var rel = cmd !== C;
      if (C === 'Z') {
        if (!segs.length || segs[segs.length - 1].type === 'Z') fail('Z 闭合命令不能连续出现或位于路径开头');
        segs.push({ type: 'Z' });
        cur = start.slice();
        prevC = null;
        prevQ = null;
        cmd = null;
        continue;
      }
      var v = readArgs(PATH_ARITY[cmd], cmd);
      var ox = rel ? cur[0] : 0;
      var oy = rel ? cur[1] : 0;
      if (C === 'M') {
        var mp = [v[0] + ox, v[1] + oy];
        segs.push({ type: 'M', p: mp });
        cur = mp.slice();
        start = mp.slice();
        prevC = null;
        prevQ = null;
        cmd = rel ? 'l' : 'L';
      } else if (C === 'L') {
        var lp = [v[0] + ox, v[1] + oy];
        segs.push({ type: 'L', p: lp });
        cur = lp;
        prevC = null;
        prevQ = null;
      } else if (C === 'H') {
        var hx = v[0] + ox;
        segs.push({ type: 'L', p: [hx, cur[1]] });
        cur = [hx, cur[1]];
        prevC = null;
        prevQ = null;
      } else if (C === 'V') {
        var vy = v[0] + oy;
        segs.push({ type: 'L', p: [cur[0], vy] });
        cur = [cur[0], vy];
        prevC = null;
        prevQ = null;
      } else if (C === 'C') {
        var c1 = [v[0] + ox, v[1] + oy];
        var c2 = [v[2] + ox, v[3] + oy];
        var cp = [v[4] + ox, v[5] + oy];
        segs.push({ type: 'C', c1: c1, c2: c2, p: cp });
        cur = cp;
        prevC = c2;
        prevQ = null;
      } else if (C === 'S') {
        var sc2 = [v[0] + ox, v[1] + oy];
        var sp = [v[2] + ox, v[3] + oy];
        var sc1 = prevC ? [2 * cur[0] - prevC[0], 2 * cur[1] - prevC[1]] : cur.slice();
        segs.push({ type: 'C', c1: sc1, c2: sc2, p: sp });
        cur = sp;
        prevC = sc2;
        prevQ = null;
      } else if (C === 'Q') {
        var qc = [v[0] + ox, v[1] + oy];
        var qp = [v[2] + ox, v[3] + oy];
        segs.push({ type: 'Q', c: qc, p: qp });
        cur = qp;
        prevQ = qc;
        prevC = null;
      } else if (C === 'T') {
        var tp = [v[0] + ox, v[1] + oy];
        var tc = prevQ ? [2 * cur[0] - prevQ[0], 2 * cur[1] - prevQ[1]] : cur.slice();
        segs.push({ type: 'Q', c: tc, p: tp });
        cur = tp;
        prevQ = tc;
        prevC = null;
      }
    }
    if (!segs.length) fail('路径中没有有效命令');
    return segs;
  }

  function segEnd(seg) {
    return seg.p;
  }

  function groupSubpaths(segs) {
    var subs = [], cur = null, pos = [0, 0], start = [0, 0];
    segs.forEach(function (seg) {
      if (seg.type === 'M') {
        cur = { start: seg.p.slice(), segs: [], closed: false };
        subs.push(cur);
        pos = seg.p.slice();
        start = pos.slice();
      } else if (seg.type === 'Z') {
        if (!cur) fail('路径缺少起始 M 命令');
        cur.closed = true;
        pos = start.slice();
      } else {
        if (!cur || cur.closed) {
          cur = { start: pos.slice(), segs: [], closed: false };
          subs.push(cur);
        }
        cur.segs.push(seg);
        pos = segEnd(seg).slice();
      }
    });
    return subs;
  }

  function formatPoint(p, digits) {
    return fmt(p[0], digits) + ' ' + fmt(p[1], digits);
  }

  function serializeSegs(segs, digits) {
    var d = digits === undefined ? 3 : digits;
    return segs.map(function (seg) {
      if (seg.type === 'M' || seg.type === 'L') return seg.type + ' ' + formatPoint(seg.p, d);
      if (seg.type === 'C') return 'C ' + formatPoint(seg.c1, d) + ' ' + formatPoint(seg.c2, d) + ' ' + formatPoint(seg.p, d);
      if (seg.type === 'Q') return 'Q ' + formatPoint(seg.c, d) + ' ' + formatPoint(seg.p, d);
      return 'Z';
    }).join(' ');
  }

  function serializeSubpaths(subs, digits) {
    return subs.map(function (sub) {
      var segs = [{ type: 'M', p: sub.start.slice() }].concat(sub.segs);
      if (sub.closed) segs.push({ type: 'Z' });
      return serializeSegs(segs, digits);
    }).join(' ');
  }

  /* ---------- 包围盒、展平与长度 ---------- */

  function cubicAt(p0, p1, p2, p3, t) {
    var u = 1 - t;
    return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  }

  function cubicExtremaT(p0, p1, p2, p3) {
    var A = p1 - p0, B = p2 - p1, C = p3 - p2;
    var qa = A - 2 * B + C, qb = 2 * (B - A), qc = A;
    var roots = [];
    if (Math.abs(qa) < 1e-12) {
      if (Math.abs(qb) > 1e-12) roots.push(-qc / qb);
    } else {
      var disc = qb * qb - 4 * qa * qc;
      if (disc >= 0) {
        var sq = Math.sqrt(disc);
        roots.push((-qb + sq) / (2 * qa));
        roots.push((-qb - sq) / (2 * qa));
      }
    }
    return roots.filter(function (t) { return t > 1e-9 && t < 1 - 1e-9; });
  }

  function quadAt(p0, p1, p2, t) {
    var u = 1 - t;
    return u * u * p0 + 2 * u * t * p1 + t * t * p2;
  }

  function quadExtremaT(p0, p1, p2) {
    var A = p1 - p0, B = p2 - p1;
    var den = A - B;
    if (Math.abs(den) < 1e-12) return [];
    var t = A / den;
    return t > 1e-9 && t < 1 - 1e-9 ? [t] : [];
  }

  function bboxOfSegs(segs) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function add(x, y) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    var cur = [0, 0], start = [0, 0];
    segs.forEach(function (seg) {
      if (seg.type === 'M') {
        add(seg.p[0], seg.p[1]);
        cur = seg.p.slice();
        start = cur.slice();
      } else if (seg.type === 'L') {
        add(seg.p[0], seg.p[1]);
        cur = seg.p;
      } else if (seg.type === 'C') {
        var p0 = cur, p1 = seg.c1, p2 = seg.c2, p3 = seg.p;
        cubicExtremaT(p0[0], p1[0], p2[0], p3[0]).forEach(function (t) { add(cubicAt(p0[0], p1[0], p2[0], p3[0], t), cubicAt(p0[1], p1[1], p2[1], p3[1], t)); });
        cubicExtremaT(p0[1], p1[1], p2[1], p3[1]).forEach(function (t) { add(cubicAt(p0[0], p1[0], p2[0], p3[0], t), cubicAt(p0[1], p1[1], p2[1], p3[1], t)); });
        add(p3[0], p3[1]);
        cur = p3;
      } else if (seg.type === 'Q') {
        var q0 = cur, q1 = seg.c, q2 = seg.p;
        quadExtremaT(q0[0], q1[0], q2[0]).forEach(function (t) { add(quadAt(q0[0], q1[0], q2[0], t), quadAt(q0[1], q1[1], q2[1], t)); });
        quadExtremaT(q0[1], q1[1], q2[1]).forEach(function (t) { add(quadAt(q0[0], q1[0], q2[0], t), quadAt(q0[1], q1[1], q2[1], t)); });
        add(q2[0], q2[1]);
        cur = q2;
      } else if (seg.type === 'Z') {
        cur = start.slice();
      }
    });
    if (!Number.isFinite(minX)) fail('路径中没有可计算包围盒的坐标');
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, width: maxX - minX, height: maxY - minY };
  }

  function flattenSegs(segs, tolerance, limit) {
    var subs = groupSubpaths(segs);
    var out = [], count = 0;
    function push(seg) {
      out.push(seg);
      count += 1;
      if (count > limit) fail('展平后的节点数超过 ' + limit + ' 个，请增大容差');
    }
    subs.forEach(function (sub) {
      push({ type: 'M', p: sub.start.slice() });
      var last = sub.start.slice();
      function line(p) {
        if (dist(last, p) > 1e-10) {
          push({ type: 'L', p: [p[0], p[1]] });
          last = p.slice();
        }
      }
      function cubic(p0, p1, p2, p3, depth) {
        var ax = p0[0] - 2 * p1[0] + p2[0], ay = p0[1] - 2 * p1[1] + p2[1];
        var bx = p1[0] - 2 * p2[0] + p3[0], by = p1[1] - 2 * p2[1] + p3[1];
        var flat = 0.75 * Math.max(Math.hypot(ax, ay), Math.hypot(bx, by));
        if (flat <= tolerance || depth >= 18) { line(p3); return; }
        var p01 = mid(p0, p1), p12 = mid(p1, p2), p23 = mid(p2, p3);
        var p012 = mid(p01, p12), p123 = mid(p12, p23), p0123 = mid(p012, p123);
        cubic(p0, p01, p012, p0123, depth + 1);
        cubic(p0123, p123, p23, p3, depth + 1);
      }
      function quad(p0, p1, p2, depth) {
        var sx = p0[0] - 2 * p1[0] + p2[0], sy = p0[1] - 2 * p1[1] + p2[1];
        if (Math.hypot(sx, sy) <= 4 * tolerance || depth >= 18) { line(p2); return; }
        var p01 = mid(p0, p1), p12 = mid(p1, p2), p012 = mid(p01, p12);
        quad(p0, p01, p012, depth + 1);
        quad(p012, p12, p2, depth + 1);
      }
      sub.segs.forEach(function (seg) {
        if (seg.type === 'L') line(seg.p);
        else if (seg.type === 'C') cubic(last.slice(), seg.c1, seg.c2, seg.p, 0);
        else if (seg.type === 'Q') quad(last.slice(), seg.c, seg.p, 0);
      });
      if (sub.closed) push({ type: 'Z' });
    });
    return out;
  }

  function pathLength(segs, tolerance) {
    var flat = flattenSegs(segs, tolerance, MAX_FLAT_POINTS);
    var total = 0, cur = null, start = null;
    flat.forEach(function (seg) {
      if (seg.type === 'M') { cur = seg.p.slice(); start = cur.slice(); }
      else if (seg.type === 'L') { total += dist(cur, seg.p); cur = seg.p.slice(); }
      else if (seg.type === 'Z') { total += dist(cur, start); cur = start.slice(); }
    });
    return total;
  }

  /* ---------- 路径反向与变换 ---------- */

  function reverseSubpath(sub) {
    var pts = [sub.start.slice()];
    sub.segs.forEach(function (seg) { pts.push(seg.p.slice()); });
    var out = [];
    function reverseSeg(seg, from) {
      if (seg.type === 'L') out.push({ type: 'L', p: from.slice() });
      else if (seg.type === 'C') out.push({ type: 'C', c1: seg.c2.slice(), c2: seg.c1.slice(), p: from.slice() });
      else out.push({ type: 'Q', c: seg.c.slice(), p: from.slice() });
    }
    if (sub.closed) {
      var last = pts[pts.length - 1];
      if (!samePoint(last, sub.start)) out.push({ type: 'L', p: last.slice() });
      for (var i = sub.segs.length - 1; i >= 0; i -= 1) reverseSeg(sub.segs[i], pts[i]);
      if (out.length && out[out.length - 1].type === 'L' && samePoint(out[out.length - 1].p, sub.start)) out.pop();
      if (sub.segs.length) out.push({ type: 'Z' });
      return [{ type: 'M', p: sub.start.slice() }].concat(out);
    }
    if (!sub.segs.length) return [{ type: 'M', p: sub.start.slice() }];
    var lastOpen = pts[pts.length - 1];
    var res = [{ type: 'M', p: lastOpen.slice() }];
    for (var j = sub.segs.length - 1; j >= 0; j -= 1) reverseSeg(sub.segs[j], pts[j]);
    return res.concat(out);
  }

  function transformPoint(p, tx, ty, sx, sy, cosR, sinR) {
    var x = p[0] * sx, y = p[1] * sy;
    return [cosR * x - sinR * y + tx, sinR * x + cosR * y + ty];
  }

  function transformSegs(segs, tx, ty, sx, sy, rot) {
    var cosR = Math.cos(deg2rad(rot)), sinR = Math.sin(deg2rad(rot));
    function tp(p) { return transformPoint(p, tx, ty, sx, sy, cosR, sinR); }
    return segs.map(function (seg) {
      if (seg.type === 'M' || seg.type === 'L') return { type: seg.type, p: tp(seg.p) };
      if (seg.type === 'C') return { type: 'C', c1: tp(seg.c1), c2: tp(seg.c2), p: tp(seg.p) };
      if (seg.type === 'Q') return { type: 'Q', c: tp(seg.c), p: tp(seg.p) };
      return { type: 'Z' };
    });
  }

  /* ---------- 椭圆弧几何 ---------- */

  function arcPoint(rx, ry, rotDeg, angleDeg) {
    var phi = deg2rad(rotDeg), t = deg2rad(angleDeg);
    var x = rx * Math.cos(t), y = ry * Math.sin(t);
    return [x * Math.cos(phi) - y * Math.sin(phi), x * Math.sin(phi) + y * Math.cos(phi)];
  }

  function ellipsePath(rx, ry, cx, cy) {
    return 'M ' + fmt(cx + rx) + ' ' + fmt(cy) +
      ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 1 0 ' + fmt(cx - rx) + ' ' + fmt(cy) +
      ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 1 0 ' + fmt(cx + rx) + ' ' + fmt(cy) + ' Z';
  }

  /* ======================================================================
   * 一、基础图形路径（21 项）
   * ====================================================================== */

  add('vectorart-rounded-rect', 'design', '圆角矩形路径',
    '输入 宽,高[,圆角X[,圆角Y]]（后两项可省略，Y 省略时等于 X），输出 path 的 d 属性；圆角 X/Y 必须同时为 0 或同时大于 0，且不超过对应边的一半',
    '120,80,16', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高', '圆角X', '圆角Y'], 2);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        var rx = v.length >= 3 ? v[2] : 0;
        var ry = v.length >= 4 ? v[3] : rx;
        nonNegative(rx, '圆角X');
        nonNegative(ry, '圆角Y');
        if ((rx === 0) !== (ry === 0)) fail('圆角X 与圆角Y 必须同时为 0 或同时大于 0');
        if (rx > w / 2) fail('圆角X 不能超过宽的一半（' + fmt(w / 2) + '）');
        if (ry > h / 2) fail('圆角Y 不能超过高的一半（' + fmt(h / 2) + '）');
        if (rx === 0) return 'M 0 0 H ' + fmt(w) + ' V ' + fmt(h) + ' H 0 Z';
        return 'M ' + fmt(rx) + ' 0 H ' + fmt(w - rx) +
          ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 0 1 ' + fmt(w) + ' ' + fmt(ry) +
          ' V ' + fmt(h - ry) +
          ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 0 1 ' + fmt(w - rx) + ' ' + fmt(h) +
          ' H ' + fmt(rx) +
          ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 0 1 0 ' + fmt(h - ry) +
          ' V ' + fmt(ry) +
          ' A ' + fmt(rx) + ' ' + fmt(ry) + ' 0 0 1 ' + fmt(rx) + ' 0 Z';
      }
    });

  add('vectorart-ellipse', 'design', '椭圆圆弧路径',
    '输入 半径X,半径Y[,圆心X,圆心Y]，圆心默认为 (0,0)，用两段 A 圆弧输出闭合路径 d；半径必须大于 0，不生成 ellipse 元素或填充属性',
    '60,40,0,0', {
      '处理': function (s) {
        var v = splitArgs(s, ['半径X', '半径Y', '圆心X', '圆心Y'], 2);
        var rx = positive(v[0], '半径X'), ry = positive(v[1], '半径Y');
        var cx = v.length >= 3 ? v[2] : 0, cy = v.length >= 4 ? v[3] : 0;
        return ellipsePath(rx, ry, cx, cy);
      }
    });

  add('vectorart-regular-polygon', 'design', '正多边形路径',
    '输入 边数,外接圆半径[,旋转角]（边数 3~60 的整数，旋转角默认 -90° 使顶点朝上，0° 指向正右方），输出顶点为折线的闭合路径 d',
    '6,50', {
      '处理': function (s) {
        var v = splitArgs(s, ['边数', '外接圆半径', '旋转角'], 2);
        var n = integerIn(v[0], '边数', 3, 60);
        var r = positive(v[1], '外接圆半径');
        var rot = v.length >= 3 ? v[2] : -90;
        var pts = [];
        for (var i = 0; i < n; i += 1) {
          var a = deg2rad(rot + i * 360 / n);
          pts.push([r * Math.cos(a), r * Math.sin(a)]);
        }
        return 'M ' + pts.map(function (p) { return formatPoint(p, 3); }).join(' L ') + ' Z';
      }
    });

  add('vectorart-star', 'design', '多角星路径',
    '输入 角数,外半径,内半径[,旋转角]（角数 3~60 的整数，0<内半径<外半径，旋转角默认 -90°），内外顶点交替连接输出闭合路径 d，自交处按 nonzero 填充',
    '5,50,22', {
      '处理': function (s) {
        var v = splitArgs(s, ['角数', '外半径', '内半径', '旋转角'], 3);
        var n = integerIn(v[0], '角数', 3, 60);
        var outer = positive(v[1], '外半径');
        var inner = positive(v[2], '内半径');
        if (!(inner < outer)) fail('内半径必须小于外半径');
        var rot = v.length >= 4 ? v[3] : -90;
        var pts = [];
        for (var i = 0; i < n; i += 1) {
          var a1 = deg2rad(rot + i * 360 / n);
          var a2 = deg2rad(rot + (i + 0.5) * 360 / n);
          pts.push([outer * Math.cos(a1), outer * Math.sin(a1)]);
          pts.push([inner * Math.cos(a2), inner * Math.sin(a2)]);
        }
        return 'M ' + pts.map(function (p) { return formatPoint(p, 3); }).join(' L ') + ' Z';
      }
    });

  add('vectorart-arc', 'design', '椭圆弧路径',
    '输入 半径X,半径Y,起始角,终止角[,X轴旋转]（角度制，0° 指向正右方、角度增大沿屏幕顺时针方向；跨度绝对值须为 0~360°，默认旋转 0°），输出开放 A 圆弧 d',
    '50,30,0,180,0', {
      '处理': function (s) {
        var v = splitArgs(s, ['半径X', '半径Y', '起始角', '终止角', 'X轴旋转'], 4);
        var rx = positive(v[0], '半径X'), ry = positive(v[1], '半径Y');
        var a0 = v[2], a1 = v[3], rot = v.length >= 5 ? v[4] : 0;
        var span = a1 - a0;
        if (Math.abs(span) > 360 + 1e-9) fail('起始角与终止角的跨度不能超过 360°');
        if (Math.abs(span) < 1e-9) fail('起始角与终止角不能相同');
        var sweep = span > 0 ? 1 : 0;
        var p0 = arcPoint(rx, ry, rot, a0);
        if (Math.abs(Math.abs(span) - 360) < 1e-9) {
          var pm = arcPoint(rx, ry, rot, a0 + (span > 0 ? 180 : -180));
          return 'M ' + formatPoint(p0) + ' A ' + fmt(rx) + ' ' + fmt(ry) + ' ' + fmt(rot) + ' 1 ' + sweep + ' ' + formatPoint(pm) +
            ' A ' + fmt(rx) + ' ' + fmt(ry) + ' ' + fmt(rot) + ' 1 ' + sweep + ' ' + formatPoint(p0);
        }
        var p1 = arcPoint(rx, ry, rot, a1);
        var large = Math.abs(span) > 180 ? 1 : 0;
        return 'M ' + formatPoint(p0) + ' A ' + fmt(rx) + ' ' + fmt(ry) + ' ' + fmt(rot) + ' ' + large + ' ' + sweep + ' ' + formatPoint(p1);
      }
    });

  add('vectorart-sector', 'design', '扇形路径',
    '输入 半径,起始角,终止角（圆心固定在原点，0° 指向正右方，角度增大沿屏幕顺时针方向），跨度须大于 0° 且不超过 360°，输出圆心到弧的闭合扇形 d；跨度恰为 360° 时输出从 0° 起的整圆',
    '40,0,120', {
      '处理': function (s) {
        var v = splitArgs(s, ['半径', '起始角', '终止角'], 3);
        var r = positive(v[0], '半径');
        var span = v[2] - v[1];
        if (Math.abs(span) > 360 + 1e-9) fail('起始角与终止角的跨度不能超过 360°');
        if (Math.abs(span) < 1e-9) fail('起始角与终止角不能相同');
        if (Math.abs(Math.abs(span) - 360) < 1e-9) return ellipsePath(r, r, 0, 0);
        var p0 = [r * Math.cos(deg2rad(v[1])), r * Math.sin(deg2rad(v[1]))];
        var p1 = [r * Math.cos(deg2rad(v[2])), r * Math.sin(deg2rad(v[2]))];
        var large = Math.abs(span) > 180 ? 1 : 0;
        var sweep = span > 0 ? 1 : 0;
        return 'M 0 0 L ' + formatPoint(p0) + ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 ' + large + ' ' + sweep + ' ' + formatPoint(p1) + ' Z';
      }
    });

  add('vectorart-superellipse', 'design', '超椭圆路径',
    '输入 半宽,半高,指数[,采样点数]（指数 2~12，采样点 24~240 的整数，默认 96），用参数方程采样为闭合折线 d；曲线为折线近似，指数 2 即普通椭圆',
    '50,50,4,64', {
      '处理': function (s) {
        var v = splitArgs(s, ['半宽', '半高', '指数', '采样点数'], 3);
        var a = positive(v[0], '半宽'), b = positive(v[1], '半高');
        var n = inRange(v[2], '指数', 2, 12);
        var samples = v.length >= 4 ? integerIn(v[3], '采样点数', 24, 240) : 96;
        var pts = [];
        for (var i = 0; i < samples; i += 1) {
          var t = i * 2 * Math.PI / samples;
          var c = Math.cos(t), s0 = Math.sin(t);
          pts.push([a * signedPow(c, 2 / n), b * signedPow(s0, 2 / n)]);
        }
        return 'M ' + pts.map(function (p) { return formatPoint(p); }).join(' L ') + ' Z';
      }
    });

  add('vectorart-spiral', 'design', '阿基米德螺线路径',
    '输入 圈数,终半径,每圈采样点（圈数 0.25~20，终半径>0，每圈采样点 8~120 的整数，总采样点不超过 2000），输出从原点向外的开放折线 d，非精确平滑曲线',
    '3,60,24', {
      '处理': function (s) {
        var v = splitArgs(s, ['圈数', '终半径', '每圈采样点'], 3);
        var turns = inRange(v[0], '圈数', 0.25, 20);
        var radius = positive(v[1], '终半径');
        var perTurn = integerIn(v[2], '每圈采样点', 8, 120);
        var total = turns * perTurn;
        if (total > 2000 + 1e-9) fail('总采样点不能超过 2000，请减少圈数或每圈采样点');
        var steps = Math.ceil(total - 1e-9);
        var pts = [];
        for (var i = 0; i <= steps; i += 1) {
          var frac = i / steps;
          var angle = frac * turns * 2 * Math.PI;
          var rad = frac * radius;
          pts.push([rad * Math.cos(angle), rad * Math.sin(angle)]);
        }
        return 'M ' + pts.map(function (p) { return formatPoint(p); }).join(' L ');
      }
    });

  add('vectorart-wave', 'design', '正弦波路径',
    '输入 总宽,振幅,周期数[,每周期采样点]（周期数 1~50 的整数，每周期采样点 4~64 的整数、默认 16，总点数不超过 2400），输出从 (0,0) 开始向上起振的开放折线 d，非精确贝塞尔曲线',
    '120,20,3,16', {
      '处理': function (s) {
        var v = splitArgs(s, ['总宽', '振幅', '周期数', '每周期采样点'], 3);
        var width = positive(v[0], '总宽'), amp = positive(v[1], '振幅');
        var cycles = integerIn(v[2], '周期数', 1, 50);
        var perCycle = v.length >= 4 ? integerIn(v[3], '每周期采样点', 4, 64) : 16;
        var total = cycles * perCycle;
        if (total > 2400) fail('总采样点不能超过 2400，请减少周期数或每周期采样点');
        var pts = [];
        for (var i = 0; i <= total; i += 1) {
          var x = width * i / total;
          var y = -amp * Math.sin(2 * Math.PI * cycles * i / total);
          pts.push([x, y]);
        }
        return 'M ' + pts.map(function (p) { return formatPoint(p); }).join(' L ');
      }
    });

  add('vectorart-bezier', 'design', '三次贝塞尔曲线路径',
    '输入 起点X,起点Y,终点X,终点Y,弯曲量（起点与终点不能重合），输出单段 M...C 路径；两个控制点位于弦的 1/3、2/3 处并沿法向偏移弯曲量（SVG 屏幕坐标下正值朝起点→终点的顺时针 90° 方向，负值反向），只生成对称弓形',
    '0,0,100,0,40', {
      '处理': function (s) {
        var v = splitArgs(s, ['起点X', '起点Y', '终点X', '终点Y', '弯曲量'], 5);
        var p0 = [v[0], v[1]], p3 = [v[2], v[3]], bend = v[4];
        var dx = p3[0] - p0[0], dy = p3[1] - p0[1];
        var len = Math.hypot(dx, dy);
        if (len < 1e-9) fail('起点与终点不能重合');
        var nx = -dy / len, ny = dx / len;
        var c1 = [p0[0] + dx / 3 + bend * nx, p0[1] + dy / 3 + bend * ny];
        var c2 = [p0[0] + 2 * dx / 3 + bend * nx, p0[1] + 2 * dy / 3 + bend * ny];
        return 'M ' + formatPoint(p0) + ' C ' + formatPoint(c1) + ' ' + formatPoint(c2) + ' ' + formatPoint(p3);
      }
    });

  add('vectorart-smooth-polyline', 'design', '平滑折线路径',
    '每行一个点 x,y，共 3~50 个点且相邻点不能重合；用 Catmull-Rom 转三次贝塞尔生成平滑经过各点的开放路径 d，不自动闭合，也不处理尖角或自交',
    '0,0\n30,40\n70,10\n100,50', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        var pts = parsePointLines(lines, 0, 3, 50, '平滑折线');
        var d = ['M ' + formatPoint(pts[0])];
        for (var i = 0; i < pts.length - 1; i += 1) {
          var p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
          var c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
          var c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
          d.push('C ' + formatPoint(c1) + ' ' + formatPoint(c2) + ' ' + formatPoint(p2));
        }
        return d.join(' ');
      }
    });

  add('vectorart-rounded-polyline', 'design', '圆角折线路径',
    '第一行写圆角半径（≥0），其余每行一个点 x,y，共 2~50 个点且相邻点不能重合；每个拐角用二次贝塞尔圆角，半径超过相邻边长一半时自动截短，输出开放路径 d',
    '10\n0,0\n60,0\n60,60\n100,60', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        if (lines.length < 3) fail('需要 1 行圆角半径和至少 2 行点坐标（x,y）');
        var radius = nonNegative(parseNumToken(lines[0], '圆角半径'), '圆角半径');
        var pts = parsePointLines(lines, 1, 2, 50, '圆角折线');
        var d = ['M ' + formatPoint(pts[0])];
        if (radius === 0 || pts.length === 2) {
          for (var k = 1; k < pts.length; k += 1) d.push('L ' + formatPoint(pts[k]));
          return d.join(' ');
        }
        for (var i = 1; i < pts.length - 1; i += 1) {
          var prev = pts[i - 1], curr = pts[i], next = pts[i + 1];
          var l1 = dist(prev, curr), l2 = dist(curr, next);
          var cut = Math.min(radius, l1 / 2, l2 / 2);
          var before = [curr[0] + (prev[0] - curr[0]) / l1 * cut, curr[1] + (prev[1] - curr[1]) / l1 * cut];
          var after = [curr[0] + (next[0] - curr[0]) / l2 * cut, curr[1] + (next[1] - curr[1]) / l2 * cut];
          d.push('L ' + formatPoint(before));
          d.push('Q ' + formatPoint(curr) + ' ' + formatPoint(after));
        }
        d.push('L ' + formatPoint(pts[pts.length - 1]));
        return d.join(' ');
      }
    });

  add('vectorart-arrow', 'design', '箭头路径',
    '输入 总长,箭杆宽,箭头宽,箭头长（均为正数，箭杆宽<箭头宽，0<箭头长<总长）；输出朝右、底边在 x=0 的闭合箭头多边形 d',
    '100,20,50,36', {
      '处理': function (s) {
        var v = splitArgs(s, ['总长', '箭杆宽', '箭头宽', '箭头长'], 4);
        var total = positive(v[0], '总长'), shaft = positive(v[1], '箭杆宽');
        var headW = positive(v[2], '箭头宽'), headL = positive(v[3], '箭头长');
        if (!(shaft < headW)) fail('箭杆宽必须小于箭头宽');
        if (!(headL < total)) fail('箭头长必须小于总长');
        var x = total - headL;
        return 'M 0 ' + fmt(-shaft / 2) + ' L ' + fmt(x) + ' ' + fmt(-shaft / 2) +
          ' L ' + fmt(x) + ' ' + fmt(-headW / 2) + ' L ' + fmt(total) + ' 0' +
          ' L ' + fmt(x) + ' ' + fmt(headW / 2) + ' L ' + fmt(x) + ' ' + fmt(shaft / 2) +
          ' L 0 ' + fmt(shaft / 2) + ' Z';
      }
    });

  add('vectorart-chevron', 'design', '折角箭头路径',
    '输入 宽,高,臂厚（均为正数，臂厚<宽）；输出朝右的“>”形六顶点闭合折角多边形 d，臂厚按水平方向计量，不生成描边圆角',
    '24,24,6', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高', '臂厚'], 3);
        var w = positive(v[0], '宽'), h = positive(v[1], '高'), t = positive(v[2], '臂厚');
        if (!(t < w)) fail('臂厚必须小于宽');
        return 'M 0 0 L ' + fmt(t) + ' 0 L ' + fmt(w) + ' ' + fmt(h / 2) +
          ' L ' + fmt(t) + ' ' + fmt(h) + ' L 0 ' + fmt(h) + ' L ' + fmt(w - t) + ' ' + fmt(h / 2) + ' Z';
      }
    });

  add('vectorart-plus', 'design', '加号路径',
    '输入 边长,臂宽（均为正数，臂宽<边长）；输出以原点为中心、包含 12 个顶点的闭合加号多边形 d，不生成圆角或描边',
    '24,8', {
      '处理': function (s) {
        var v = splitArgs(s, ['边长', '臂宽'], 2);
        var size = positive(v[0], '边长'), t = positive(v[1], '臂宽');
        if (!(t < size)) fail('臂宽必须小于边长');
        var h = size / 2, a = t / 2;
        var pts = [[-a, -h], [a, -h], [a, -a], [h, -a], [h, a], [a, a], [a, h], [-a, h], [-a, a], [-h, a], [-h, -a], [-a, -a]];
        return 'M ' + pts.map(function (p) { return formatPoint(p); }).join(' L ') + ' Z';
      }
    });

  add('vectorart-heart', 'design', '心形路径',
    '输入 宽,高（均为正数），输出以 (0,0) 为左上角、宽高为给定值的对称心形三次贝塞尔闭合路径 d；为固定模板的缩放，不含独立曲线调节参数',
    '100,90', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高'], 2);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        var p = function (x, y) { return fmt(x * w) + ' ' + fmt(y * h); };
        return 'M ' + p(0.5, 0.3) +
          ' C ' + p(0.5, 0) + ' ' + p(0, 0) + ' ' + p(0, 0.35) +
          ' C ' + p(0, 0.65) + ' ' + p(0.5, 0.85) + ' ' + p(0.5, 1) +
          ' C ' + p(0.5, 0.85) + ' ' + p(1, 0.65) + ' ' + p(1, 0.35) +
          ' C ' + p(1, 0) + ' ' + p(0.5, 0) + ' ' + p(0.5, 0.3) + ' Z';
      }
    });

  add('vectorart-pin', 'design', '定位图钉路径',
    '输入 宽,高（高≥宽，均>0）；上半部为直径等于宽的圆头，两侧以切线收拢到下方尖端，输出单个尖端朝下的闭合路径 d；宽=高时为圆形',
    '60,100', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高'], 2);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        if (h < w - 1e-9) fail('高度必须不小于宽度（当前宽 ' + fmt(w) + '、高 ' + fmt(h) + '）');
        var r = w / 2;
        if (Math.abs(h - w) < 1e-9) return ellipsePath(r, r, 0, r);
        var d = h - r;
        var sinT = r / d;
        var cosT = Math.sqrt(Math.max(0, 1 - sinT * sinT));
        var tx = r * cosT, ty = r + r * sinT;
        return 'M 0 ' + fmt(h) + ' L ' + fmt(-tx) + ' ' + fmt(ty) +
          ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 1 1 ' + fmt(tx) + ' ' + fmt(ty) + ' Z';
      }
    });

  add('vectorart-bubble', 'design', '对话气泡路径',
    '输入 宽,高,尾巴高,圆角半径[,尾巴根宽]（宽/高/尾巴高>0，圆角≥0；尾巴根宽默认 宽×0.25，且 0<尾巴根宽≤宽−2×圆角半径）；尾巴固定在左下角，输出闭合气泡 d',
    '120,72,18,14', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高', '尾巴高', '圆角半径', '尾巴根宽'], 4);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        var tailH = positive(v[2], '尾巴高');
        var r = nonNegative(v[3], '圆角半径');
        if (r > Math.min(w / 2, h / 2)) fail('圆角半径不能超过宽或高的一半');
        if (r + r >= w - 1e-9) fail('圆角半径过大，宽必须大于 2×圆角半径');
        var straight = w - 2 * r;
        var tailW = v.length >= 5 ? positive(v[4], '尾巴根宽') : Math.min(w * 0.25, straight);
        if (tailW > straight + 1e-9) fail('尾巴根宽不能超过 宽−2×圆角半径（' + fmt(straight) + '）');
        if (r === 0) return 'M 0 0 H ' + fmt(w) + ' V ' + fmt(h) + ' H ' + fmt(tailW) + ' L 0 ' + fmt(h + tailH) + ' Z';
        return 'M ' + fmt(r) + ' 0 H ' + fmt(w - r) +
          ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 0 1 ' + fmt(w) + ' ' + fmt(r) +
          ' V ' + fmt(h - r) +
          ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 0 1 ' + fmt(w - r) + ' ' + fmt(h) +
          ' H ' + fmt(r + tailW) + ' L ' + fmt(r) + ' ' + fmt(h + tailH) +
          ' V ' + fmt(h) +
          ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 0 1 0 ' + fmt(h - r) +
          ' V ' + fmt(r) +
          ' A ' + fmt(r) + ' ' + fmt(r) + ' 0 0 1 ' + fmt(r) + ' 0 Z';
      }
    });

  add('vectorart-cloud', 'design', '云朵路径',
    '输入 宽,高（均为正数），输出以 (0,0) 为左上角、按 100×56 设计坐标缩放的三次贝塞尔云朵闭合路径 d；为固定六段轮廓模板，不提供云瓣数量调节',
    '120,72', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高'], 2);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        function p(x, y) { return fmt(x * w / 100) + ' ' + fmt(y * h / 56); }
        return 'M ' + p(24, 56) +
          ' C ' + p(8, 56) + ' ' + p(0, 47) + ' ' + p(0, 35) +
          ' C ' + p(0, 24) + ' ' + p(8, 15) + ' ' + p(20, 15) +
          ' C ' + p(22, 5) + ' ' + p(33, 0) + ' ' + p(44, 4) +
          ' C ' + p(55, 0) + ' ' + p(66, 2) + ' ' + p(72, 12) +
          ' C ' + p(86, 8) + ' ' + p(100, 18) + ' ' + p(100, 33) +
          ' C ' + p(100, 46) + ' ' + p(91, 56) + ' ' + p(78, 56) + ' Z';
      }
    });

  add('vectorart-gear', 'design', '齿轮轮廓路径',
    '输入 齿数,齿顶半径,齿根半径（齿数 4~80 的整数，0<齿根<齿顶）；输出带梯形直齿和齿根圆弧的闭合路径 d，仅用于图标/装饰，不是渐开线，不能用于加工',
    '12,50,40', {
      '处理': function (s) {
        var v = splitArgs(s, ['齿数', '齿顶半径', '齿根半径'], 3);
        var n = integerIn(v[0], '齿数', 4, 80);
        var outer = positive(v[1], '齿顶半径'), root = positive(v[2], '齿根半径');
        if (!(root < outer)) fail('齿根半径必须小于齿顶半径');
        var pitch = 2 * Math.PI / n;
        var d = [];
        for (var i = 0; i < n; i += 1) {
          var c = i * pitch;
          var a0 = c - pitch * 0.33, a1 = c - pitch * 0.16, a2 = c + pitch * 0.16, a3 = c + pitch * 0.33;
          var next = c + pitch * 0.67;
          var pRootStart = [root * Math.cos(a0), root * Math.sin(a0)];
          if (i === 0) d.push('M ' + formatPoint(pRootStart));
          d.push('L ' + formatPoint([outer * Math.cos(a1), outer * Math.sin(a1)]));
          d.push('L ' + formatPoint([outer * Math.cos(a2), outer * Math.sin(a2)]));
          d.push('L ' + formatPoint([root * Math.cos(a3), root * Math.sin(a3)]));
          var pNext = [root * Math.cos(next), root * Math.sin(next)];
          d.push('A ' + fmt(root) + ' ' + fmt(root) + ' 0 0 1 ' + formatPoint(pNext));
        }
        d.push('Z');
        return d.join(' ');
      }
    });

  add('vectorart-blob', 'design', '有机团块路径',
    '输入 种子,基础半径,控制点数,扰动幅度（种子≤32字符且不含逗号，半径>0，控制点 4~16 的整数，扰动 0~0.6）；按种子生成不规则平滑闭合团块 d，同一输入可复现，不保证左右对称',
    'mint,80,7,0.22', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 4) fail('需要 4 项（种子,基础半径,控制点数,扰动幅度），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var seed = raw[0].trim();
        if (!seed) fail('种子不能为空');
        if (seed.length > 32) fail('种子最多 32 个字符');
        if (/[，、；;\s]/.test(seed)) fail('种子不能包含逗号、分号或空白字符');
        var radius = positive(parseNumToken(raw[1], '基础半径'), '基础半径');
        var count = integerIn(parseNumToken(raw[2], '控制点数'), '控制点数', 4, 16);
        var amp = inRange(parseNumToken(raw[3], '扰动幅度'), '扰动幅度', 0, 0.6);
        var a = 2166136261 >>> 0;
        for (var h = 0; h < seed.length; h += 1) { a ^= seed.charCodeAt(h); a = Math.imul(a, 16777619); }
        function rand() {
          a = (a + 0x6D2B79F5) | 0;
          var t = Math.imul(a ^ (a >>> 15), 1 | a);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }
        var step = 2 * Math.PI / count;
        var start = rand() * 2 * Math.PI;
        var angularJitter = Math.min(1, amp * 5);
        var pts = [];
        for (var i = 0; i < count; i += 1) {
          var angle = start + i * step + (rand() - 0.5) * step * 0.5 * angularJitter;
          var rr = radius * (1 + amp * (rand() * 2 - 1));
          pts.push([rr * Math.cos(angle), rr * Math.sin(angle)]);
        }
        var parts = ['M ' + formatPoint(pts[0])];
        for (var k = 0; k < count; k += 1) {
          var p0 = pts[(k - 1 + count) % count], p1 = pts[k], p2 = pts[(k + 1) % count], p3 = pts[(k + 2) % count];
          var c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
          var c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
          parts.push('C ' + formatPoint(c1) + ' ' + formatPoint(c2) + ' ' + formatPoint(p2));
        }
        parts.push('Z');
        return parts.join(' ');
      }
    });

  /* ======================================================================
   * 二、路径编辑与分析（9 项）
   * ====================================================================== */

  add('vectorart-transform', 'design', '路径仿射变换',
    '第一行写路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧），第二行写 平移X,平移Y,缩放X,缩放Y[,旋转角]（缩放不能为 0，可为负实现翻转，旋转角默认 0°）；按先缩放、再旋转、最后平移的顺序输出绝对坐标 d，不改变描边宽度',
    'M 0 0 L 10 0 C 10 10 0 10 0 0 Z\n5,5,2,1', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        if (lines.length !== 2) fail('需要且仅需要 2 行：第一行路径 d，第二行变换参数');
        var segs = parsePath(lines[0]);
        var v = splitArgs(lines[1], ['平移X', '平移Y', '缩放X', '缩放Y', '旋转角'], 4);
        var tx = v[0], ty = v[1], sx = v[2], sy = v[3];
        if (sx === 0 || sy === 0) fail('缩放X 与 缩放Y 不能为 0（负数可实现翻转）');
        var rot = v.length >= 5 ? v[4] : 0;
        return serializeSegs(transformSegs(segs, tx, ty, sx, sy, rot), 4);
      }
    });

  add('vectorart-reverse', 'design', '路径反向',
    '输入路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧），反转每个子路径的绘制方向；闭合子路径保持闭合，开放子路径从原终点起笔，输出规范化 d',
    'M 0 0 H 10 V 10 Z', {
      '处理': function (s) {
        var subs = groupSubpaths(parsePath(s));
        return subs.map(function (sub) { return serializeSegs(reverseSubpath(sub), 3); }).join(' ');
      }
    });

  add('vectorart-abs', 'design', '路径转绝对命令',
    '输入路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧），把相对命令 m/l/h/v/c/s/q/t 与简写 H/V/S/T 统一展开为绝对 M/L/C/Q/Z 并规范空白；不简化冗余节点',
    'm 10 10 l 20 0 v 15 h -20 z', {
      '处理': function (s) {
        return serializeSegs(parsePath(s), 4);
      }
    });

  add('vectorart-flatten', 'design', '路径展平为折线',
    '第一行写容差（0.001~100），其余行写路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧）；用自适应细分把曲线转为 M/L/Z 折线路径，容差越小点越多，超过 5000 个节点会报错',
    '0.5\nM 0 0 C 0 60 100 60 100 0 Z', {
      '处理': function (s) {
        var parsed = firstLineNumberAndRest(s, '容差');
        inRange(parsed.value, '容差', 0.001, 100);
        var segs = parsePath(parsed.pathText);
        var flat = flattenSegs(segs, parsed.value, MAX_FLAT_POINTS);
        return serializeSegs(flat, 3);
      }
    });

  add('vectorart-round', 'design', '路径坐标取整',
    '第一行写小数位数（0~6 的整数），其余行写路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧）；输出绝对坐标并四舍五入到指定小数位，可能轻微改变曲线形状',
    '2\nM 1.2345 2.3456 L -0.001 -0.004 Z', {
      '处理': function (s) {
        var parsed = firstLineNumberAndRest(s, '小数位数');
        var digits = integerIn(parsed.value, '小数位数', 0, 6);
        return serializeSegs(parsePath(parsed.pathText), digits);
      }
    });

  add('vectorart-bbox', 'design', '路径包围盒',
    '输入路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧）；计算包含三次/二次贝塞尔极值的精确轴对齐包围盒并输出 minX、minY、maxX、maxY、宽、高，不旋转坐标系',
    'M 10 20 C 30 0 70 0 90 20 Z', {
      '处理': function (s) {
        var bb = bboxOfSegs(parsePath(s));
        return ['minX = ' + fmt(bb.minX, 4), 'minY = ' + fmt(bb.minY, 4),
          'maxX = ' + fmt(bb.maxX, 4), 'maxY = ' + fmt(bb.maxY, 4),
          'width = ' + fmt(bb.width, 4), 'height = ' + fmt(bb.height, 4)].join('\n');
      }
    });

  add('vectorart-length', 'design', '路径长度估算',
    '第一行写弦高容差（0.001~100），其余行写路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧）；通过自适应折线细分估算欧氏长度并计入 Z 闭合线段，结果为近似值',
    '0.01\nM 0 0 L 30 40 L 30 0 Z', {
      '处理': function (s) {
        var parsed = firstLineNumberAndRest(s, '弦高容差');
        inRange(parsed.value, '容差', 0.001, 100);
        var segs = parsePath(parsed.pathText);
        var len = pathLength(segs, parsed.value);
        return '估算路径长度：' + fmt(len, 4) + '（容差 ' + fmt(parsed.value, 4) + '，包含 Z 闭合线段）';
      }
    });

  add('vectorart-closed', 'design', '路径闭合检查',
    '输入路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧），逐个检查子路径是否含 Z 闭合命令及首尾坐标是否重合；只检查端点，不判断自交或填充区域',
    'M 0 0 L 10 0 L 10 10 Z M 20 20 L 30 20 L 30 30', {
      '处理': function (s) {
        var subs = groupSubpaths(parsePath(s));
        var closedCount = 0, openCount = 0;
        var lines = [];
        subs.forEach(function (sub, index) {
          var last = sub.segs.length ? segEnd(sub.segs[sub.segs.length - 1]) : sub.start;
          var gap = dist(last, sub.start);
          var n = sub.segs.length;
          if (sub.closed) {
            closedCount += 1;
            lines.push('子路径 ' + (index + 1) + '：闭合（含 Z，绘制段 ' + n + ' 段，闭合线长 ' + fmt(gap, 3) + '）');
          } else if (gap < 1e-9) {
            openCount += 1;
            lines.push('子路径 ' + (index + 1) + '：未写 Z（绘制段 ' + n + ' 段，首尾坐标重合，建议补 Z）');
          } else {
            openCount += 1;
            lines.push('子路径 ' + (index + 1) + '：开放（绘制段 ' + n + ' 段，首尾间距 ' + fmt(gap, 3) + '）');
          }
        });
        lines.push('总结：共 ' + subs.length + ' 个子路径，Z 闭合 ' + closedCount + ' 个，未闭合 ' + openCount + ' 个。');
        return lines.join('\n');
      }
    });

  add('vectorart-arc-center', 'design', '圆弧中心参数反算',
    '输入 起点X,起点Y,终点X,终点Y,半径X,半径Y,旋转角,大弧标志,扫描标志（共 9 个数字；半径>0，起终点不重合，标志只能为 0 或 1）；按 SVG 端点参数化反算圆心、实际半径、起始角与扫描角，半径过小时自动等比放大',
    '0,0,10,0,5,5,0,0,1', {
      '处理': function (s) {
        var v = splitArgs(s, ['起点X', '起点Y', '终点X', '终点Y', '半径X', '半径Y', '旋转角', '大弧标志', '扫描标志'], 9);
        var x1 = v[0], y1 = v[1], x2 = v[2], y2 = v[3];
        var rx = positive(v[4], '半径X'), ry = positive(v[5], '半径Y');
        var rot = v[6];
        var large = v[7], sweep = v[8];
        if (large !== 0 && large !== 1) fail('大弧标志只能为 0 或 1');
        if (sweep !== 0 && sweep !== 1) fail('扫描标志只能为 0 或 1');
        if (samePoint([x1, y1], [x2, y2])) fail('起点与终点不能重合');
        var phi = deg2rad(rot), cosPhi = Math.cos(phi), sinPhi = Math.sin(phi);
        var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
        var x1p = cosPhi * dx + sinPhi * dy;
        var y1p = -sinPhi * dx + cosPhi * dy;
        var lambda = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
        var adjusted = false;
        if (lambda > 1) {
          var scale = Math.sqrt(lambda);
          rx *= scale;
          ry *= scale;
          adjusted = true;
        }
        var rx2 = rx * rx, ry2 = ry * ry;
        var num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
        var den = rx2 * y1p * y1p + ry2 * x1p * x1p;
        var coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
        var cxp = coef * (rx * y1p / ry);
        var cyp = coef * (-ry * x1p / rx);
        var cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
        var cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;
        var ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
        var vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
        var theta1 = Math.atan2(uy, ux) * 180 / Math.PI;
        var delta = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180 / Math.PI;
        if (sweep === 0 && delta > 0) delta -= 360;
        else if (sweep === 1 && delta < 0) delta += 360;
        return ['圆心：cx=' + fmt(cx, 4) + ', cy=' + fmt(cy, 4),
          '实际半径：rx=' + fmt(rx, 4) + ', ry=' + fmt(ry, 4) + (adjusted ? '（原半径不足，已等比放大）' : '（未调整）'),
          '起始角：' + fmt(normDeg(theta1), 4) + '°',
          '扫描角：' + fmt(delta, 4) + '°（' + (sweep === 1 ? '正方向 sweep=1' : '负方向 sweep=0') + '）',
          '终止角：' + fmt(normDeg(theta1 + delta), 4) + '°'].join('\n');
      }
    });

  add('vectorart-split', 'design', '多子路径拆分',
    '输入路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧），按 M 命令拆成多个子路径，每行输出一个规范化子路径 d；Z 后继续绘制的内容会作为新子路径输出，不合并重合子路径',
    'M 0 0 H 10 V 10 Z M 20 20 h 10 v 10 z', {
      '处理': function (s) {
        var subs = groupSubpaths(parsePath(s));
        return subs.map(function (sub) { return serializeSegs([{ type: 'M', p: sub.start }].concat(sub.segs, sub.closed ? [{ type: 'Z' }] : []), 3); }).join('\n');
      }
    });

  add('vectorart-donut-sector', 'design', '环形扇区路径',
    '输入 内半径,外半径,起始角,终止角（0<内<外，0° 指向正右方、角度增大沿屏幕顺时针方向）；起止跨度绝对值必须大于 0° 且小于 360°，完整圆环请改用两个圆，不生成填充规则属性',
    '20,50,0,120', {
      '处理': function (s) {
        var v = splitArgs(s, ['内半径', '外半径', '起始角', '终止角'], 4);
        var inner = positive(v[0], '内半径'), outer = positive(v[1], '外半径');
        if (!(inner < outer)) fail('内半径必须小于外半径');
        var span = v[3] - v[2];
        if (Math.abs(span) < 1e-9) fail('起始角与终止角不能相同');
        if (Math.abs(span) > 360 + 1e-9) fail('起始角与终止角的跨度不能超过 360°');
        if (Math.abs(Math.abs(span) - 360) < 1e-9) fail('环形扇区的跨度必须小于 360°；完整圆环请改用两个圆或 ellipse-path');
        var a0 = deg2rad(v[2]), a1 = deg2rad(v[3]);
        var outer0 = [outer * Math.cos(a0), outer * Math.sin(a0)];
        var outer1 = [outer * Math.cos(a1), outer * Math.sin(a1)];
        var inner0 = [inner * Math.cos(a0), inner * Math.sin(a0)];
        var inner1 = [inner * Math.cos(a1), inner * Math.sin(a1)];
        var large = Math.abs(span) > 180 ? 1 : 0;
        var sweepOuter = span > 0 ? 1 : 0;
        var sweepInner = span > 0 ? 0 : 1;
        return 'M ' + formatPoint(outer0) + ' A ' + fmt(outer) + ' ' + fmt(outer) + ' 0 ' + large + ' ' + sweepOuter + ' ' + formatPoint(outer1) +
          ' L ' + formatPoint(inner1) + ' A ' + fmt(inner) + ' ' + fmt(inner) + ' 0 ' + large + ' ' + sweepInner + ' ' + formatPoint(inner0) + ' Z';
      }
    });

  /* ======================================================================
   * 三、图案、徽章与 SVG 导出（10 项）
   * ====================================================================== */

  add('vectorart-grid-dots', 'design', '点阵图案 SVG',
    '输入 列数,行数,间距,圆点半径（列/行 1~40 的整数且总数≤1600，间距>0，0<半径≤间距/2），输出完整 SVG，圆点居中于等距单元格，颜色为 currentColor，不含背景',
    '4,3,20,4', {
      '处理': function (s) {
        var v = splitArgs(s, ['列数', '行数', '间距', '圆点半径'], 4);
        var cols = integerIn(v[0], '列数', 1, 40), rows = integerIn(v[1], '行数', 1, 40);
        if (cols * rows > 1600) fail('圆点总数不能超过 1600');
        var spacing = positive(v[2], '间距'), radius = positive(v[3], '圆点半径');
        if (radius > spacing / 2 + 1e-9) fail('圆点半径不能超过间距的一半（否则相邻圆点会重叠）');
        var w = cols * spacing, h = rows * spacing;
        var lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(w) + '" height="' + fmt(h) + '" viewBox="0 0 ' + fmt(w) + ' ' + fmt(h) + '">', '<g fill="currentColor">'];
        for (var r = 0; r < rows; r += 1) {
          for (var c = 0; c < cols; c += 1) {
            lines.push('<circle cx="' + fmt((c + 0.5) * spacing) + '" cy="' + fmt((r + 0.5) * spacing) + '" r="' + fmt(radius) + '"/>');
          }
        }
        lines.push('</g>', '</svg>');
        return lines.join('\n');
      }
    });

  add('vectorart-grid-lines', 'design', '网格线 SVG',
    '输入 宽,高,列数,行数[,线宽]（宽/高>0，列/行 1~60 的整数，线宽默认 1 且 ≤ 短边一半）；输出单条 path 的完整 SVG 网格线，线中心自动内缩半个线宽以免边缘被裁剪',
    '120,80,4,3,1', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高', '列数', '行数', '线宽'], 4);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        var cols = integerIn(v[2], '列数', 1, 60), rows = integerIn(v[3], '行数', 1, 60);
        var sw = v.length >= 5 ? positive(v[4], '线宽') : 1;
        if (sw > Math.min(w, h) / 2 + 1e-9) fail('线宽不能超过宽或高的一半');
        var pad = sw / 2;
        var iw = Math.max(0, w - sw), ih = Math.max(0, h - sw);
        var d = [];
        for (var c = 0; c <= cols; c += 1) {
          var x = pad + iw * c / cols;
          d.push('M ' + fmt(x) + ' ' + fmt(pad) + ' V ' + fmt(h - pad));
        }
        for (var r = 0; r <= rows; r += 1) {
          var y = pad + ih * r / rows;
          d.push('M ' + fmt(pad) + ' ' + fmt(y) + ' H ' + fmt(w - pad));
        }
        return ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(w) + '" height="' + fmt(h) + '" viewBox="0 0 ' + fmt(w) + ' ' + fmt(h) + '">',
          '<path d="' + d.join(' ') + '" fill="none" stroke="currentColor" stroke-width="' + fmt(sw) + '"/>', '</svg>'].join('\n');
      }
    });

  add('vectorart-checkerboard', 'design', '棋盘格图案 SVG',
    '输入 列数,行数,格子边长[,圆角半径]（列/行 1~30 的整数且总格数≤900，边长>0，圆角 0~边长一半）；输出完整 SVG，左上角为深色 #222222、浅色 #FFFFFF，颜色固定不可在输入中更换',
    '4,4,20,3', {
      '处理': function (s) {
        var v = splitArgs(s, ['列数', '行数', '格子边长', '圆角半径'], 3);
        var cols = integerIn(v[0], '列数', 1, 30), rows = integerIn(v[1], '行数', 1, 30);
        if (cols * rows > 900) fail('格子总数不能超过 900');
        var cell = positive(v[2], '格子边长');
        var radius = v.length >= 4 ? nonNegative(v[3], '圆角半径') : 0;
        if (radius > cell / 2 + 1e-9) fail('圆角半径不能超过格子边长的一半');
        var w = cols * cell, h = rows * cell;
        var lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(w) + '" height="' + fmt(h) + '" viewBox="0 0 ' + fmt(w) + ' ' + fmt(h) + '">',
          '<rect width="' + fmt(w) + '" height="' + fmt(h) + '" fill="#FFFFFF"/>', '<g fill="#222222">'];
        var rxAttr = radius > 0 ? ' rx="' + fmt(radius) + '"' : '';
        for (var r = 0; r < rows; r += 1) {
          for (var c = 0; c < cols; c += 1) {
            if ((r + c) % 2 === 0) lines.push('<rect x="' + fmt(c * cell) + '" y="' + fmt(r * cell) + '" width="' + fmt(cell) + '" height="' + fmt(cell) + '"' + rxAttr + '/>');
          }
        }
        lines.push('</g>', '</svg>');
        return lines.join('\n');
      }
    });

  add('vectorart-stripes', 'design', '斜条纹图案 SVG',
    '输入 宽,高,条纹宽,间隔宽,角度（宽/高/条纹宽>0，间隔≥0，角度为 -360°~360°）；输出用 pattern 平铺的完整 SVG，条纹为 currentColor、间隔透明，无圆角或渐变',
    '120,80,8,6,30', {
      '处理': function (s) {
        var v = splitArgs(s, ['宽', '高', '条纹宽', '间隔宽', '角度'], 5);
        var w = positive(v[0], '宽'), h = positive(v[1], '高');
        var stripe = positive(v[2], '条纹宽');
        var gap = nonNegative(v[3], '间隔宽');
        var angle = inRange(v[4], '角度', -360, 360);
        var period = stripe + gap;
        return ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(w) + '" height="' + fmt(h) + '" viewBox="0 0 ' + fmt(w) + ' ' + fmt(h) + '">',
          '<defs><pattern id="vectorart-stripes" width="' + fmt(period) + '" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(' + fmt(angle) + ')">',
          '<rect width="' + fmt(stripe) + '" height="10" fill="currentColor"/></pattern></defs>',
          '<rect width="' + fmt(w) + '" height="' + fmt(h) + '" fill="url(#vectorart-stripes)"/>', '</svg>'].join('\n');
      }
    });

  add('vectorart-ring-badge', 'design', '环形徽章 SVG',
    '输入 2~3 行：上方文字、[下方文字]、直径（直径 60~2000，每段文字 1~40 字符；2 行时无下方文字）；输出带双圆环和 textPath 的完整 SVG，文字不会自动缩放换行，依赖可用字体与 SVG textPath 支持',
    'VECTOR DESIGN\nSINCE 2026\n200', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        if (lines.length < 2 || lines.length > 3) fail('需要 2~3 行：上方文字、[下方文字]、直径，实际 ' + lines.length + ' 行');
        var diameter = parseNumToken(lines[lines.length - 1], '直径');
        inRange(diameter, '直径', 60, 2000);
        var top = lines[0];
        var bottom = lines.length === 3 ? lines[1] : '';
        if (!top) fail('上方文字不能为空');
        if (top.length > 40) fail('上方文字最多 40 个字符');
        if (bottom.length > 40) fail('下方文字最多 40 个字符');
        if (/[\u0000-\u001f\u007f]/.test(top + bottom)) fail('徽章文字不能包含控制字符');
        var c = diameter / 2;
        var rText = diameter * 0.36;
        var fsTop = diameter * 0.075, fsBottom = diameter * 0.06;
        var outer = diameter * 0.47, inner = diameter * 0.25;
        var topEsc = escapeXml(top), bottomEsc = escapeXml(bottom);
        var out = ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + fmt(diameter) + '" height="' + fmt(diameter) + '" viewBox="0 0 ' + fmt(diameter) + ' ' + fmt(diameter) + '">',
          '<defs>',
          '<path id="vectorart-badge-top" d="M ' + fmt(c - rText) + ' ' + fmt(c) + ' A ' + fmt(rText) + ' ' + fmt(rText) + ' 0 1 1 ' + fmt(c + rText) + ' ' + fmt(c) + '"/>',
          '<path id="vectorart-badge-bottom" d="M ' + fmt(c - rText) + ' ' + fmt(c) + ' A ' + fmt(rText) + ' ' + fmt(rText) + ' 0 1 0 ' + fmt(c + rText) + ' ' + fmt(c) + '"/>',
          '</defs>',
          '<circle cx="' + fmt(c) + '" cy="' + fmt(c) + '" r="' + fmt(outer) + '" fill="none" stroke="currentColor" stroke-width="' + fmt(diameter * 0.012) + '"/>',
          '<circle cx="' + fmt(c) + '" cy="' + fmt(c) + '" r="' + fmt(inner) + '" fill="none" stroke="currentColor" stroke-width="' + fmt(diameter * 0.006) + '"/>',
          '<text fill="currentColor" font-family="Arial, \'Microsoft YaHei\', sans-serif" font-size="' + fmt(fsTop) + '" font-weight="700" letter-spacing="' + fmt(diameter * 0.005) + '">',
          '<textPath href="#vectorart-badge-top" xlink:href="#vectorart-badge-top" startOffset="50%" text-anchor="middle">' + topEsc + '</textPath>',
          '</text>'];
        if (bottom) {
          out.push('<text fill="currentColor" font-family="Arial, \'Microsoft YaHei\', sans-serif" font-size="' + fmt(fsBottom) + '" font-weight="600" letter-spacing="' + fmt(diameter * 0.004) + '">',
            '<textPath href="#vectorart-badge-bottom" xlink:href="#vectorart-badge-bottom" startOffset="50%" text-anchor="middle">' + bottomEsc + '</textPath>',
            '</text>');
        }
        out.push('</svg>');
        return out.join('\n');
      }
    });

  add('vectorart-icon-grid', 'design', '图标设计网格 SVG',
    '输入 画布边长（8~2048），输出基于 24×24 图标网格的完整辅助 SVG：每 1 单位网格线、中心十字，以及 20×20 外接方形/圆形、16×20 竖矩形、20×8 横矩形和两条对角线；仅作绘制参考，不包含图标本体',
    '240', {
      '处理': function (s) {
        var v = splitArgs(s, ['画布边长'], 1);
        var size = inRange(v[0], '画布边长', 8, 2048);
        var grid = [];
        for (var i = 0; i <= 24; i += 1) {
          grid.push('M ' + i + ' 0 V 24');
          grid.push('M 0 ' + i + ' H 24');
        }
        return ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(size) + '" height="' + fmt(size) + '" viewBox="0 0 24 24">',
          '<g fill="none" stroke="#D5DCE8" stroke-width="0.08"><path d="' + grid.join(' ') + '"/></g>',
          '<g fill="none" stroke="#7A8799" stroke-width="0.14"><path d="M 12 0 V 24 M 0 12 H 24"/></g>',
          '<g fill="none" stroke="#E5588D" stroke-width="0.18">',
          '<rect x="2" y="2" width="20" height="20" rx="2"/>',
          '<circle cx="12" cy="12" r="10"/>',
          '<rect x="4" y="2" width="16" height="20"/>',
          '<rect x="2" y="8" width="20" height="8"/>',
          '<path d="M 2 2 L 22 22 M 22 2 L 2 22"/>',
          '</g>', '</svg>'].join('\n');
      }
    });

  add('vectorart-svg-export', 'design', '路径转 SVG',
    '可选第一行写内边距（≥0；不写则内边距为 0），其余行写路径 d（仅支持 M/L/H/V/C/S/Q/T/Z，不支持 A 圆弧）；按精确包围盒加内边距输出完整 SVG，填充 currentColor；若包围盒宽或高为 0 则必须提供正内边距',
    '4\nM 2 2 H 22 V 22 H 2 Z', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        var pad = 0;
        if (lines.length >= 2 && NUM_RE.test(lines[0])) {
          pad = parseNumToken(lines[0], '内边距');
          lines.shift();
        }
        nonNegative(pad, '内边距');
        var pathText = lines.join(' ');
        var segs = parsePath(pathText);
        var bb = bboxOfSegs(segs);
        var vx = bb.minX - pad, vy = bb.minY - pad;
        var vw = bb.width + pad * 2, vh = bb.height + pad * 2;
        if (!(vw > 0) || !(vh > 0)) fail('路径包围盒的宽或高为 0，无法生成有效 viewBox；请在首行提供大于 0 的内边距');
        var d = serializeSegs(segs, 4);
        return ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + fmt(vx, 4) + ' ' + fmt(vy, 4) + ' ' + fmt(vw, 4) + ' ' + fmt(vh, 4) + '" width="' + fmt(vw, 4) + '" height="' + fmt(vh, 4) + '" fill="currentColor">',
          '<path d="' + d + '"/>', '</svg>'].join('\n');
      }
    });

  add('vectorart-mandala', 'design', '放射花纹 SVG',
    '输入 花瓣数,外半径,层数[,旋转角]（花瓣数 3~24 的整数，外半径>0，层数 1~3 的整数，旋转角默认 0°）；每层等角旋转、奇数层错开半格，输出 currentColor 描边的完整 SVG，最多 72 片花瓣，不填充颜色',
    '8,80,2,0', {
      '处理': function (s) {
        var v = splitArgs(s, ['花瓣数', '外半径', '层数', '旋转角'], 3);
        var petals = integerIn(v[0], '花瓣数', 3, 24);
        var outer = positive(v[1], '外半径');
        var layers = integerIn(v[2], '层数', 1, 3);
        var rot = v.length >= 4 ? v[3] : 0;
        var lines = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(outer * 2) + '" height="' + fmt(outer * 2) + '" viewBox="' + fmt(-outer) + ' ' + fmt(-outer) + ' ' + fmt(outer * 2) + ' ' + fmt(outer * 2) + '" fill="none" stroke="currentColor" stroke-width="' + fmt(outer * 0.012, 3) + '" stroke-linejoin="round">'];
        for (var layer = 0; layer < layers; layer += 1) {
          var innerR = outer * (0.08 + 0.18 * layer);
          var outerR = outer * (1 - 0.16 * layer);
          var width = outer * 0.16 / (layer + 1);
          var ctrlX = outerR - 0.25 * (outerR - innerR);
          var petal = 'M ' + fmt(innerR) + ' 0 C ' + fmt(innerR) + ' ' + fmt(-width) + ' ' + fmt(ctrlX) + ' ' + fmt(-width) + ' ' + fmt(outerR) + ' 0' +
            ' C ' + fmt(ctrlX) + ' ' + fmt(width) + ' ' + fmt(innerR) + ' ' + fmt(width) + ' ' + fmt(innerR) + ' 0 Z';
          var offset = rot + (layer % 2 ? 180 / petals : 0);
          lines.push('<g transform="rotate(' + fmt(offset) + ')">');
          for (var k = 0; k < petals; k += 1) {
            lines.push('<path transform="rotate(' + fmt(k * 360 / petals) + ')" d="' + petal + '"/>');
          }
          lines.push('</g>');
        }
        lines.push('</svg>');
        return lines.join('\n');
      }
    });

  /* ---------- 内置自测 ---------- */

  function selfTest() {
    var ids = Object.keys(collected);
    var passed = 0, failed = 0;
    function ok(cond, message) {
      if (cond) passed += 1;
      else { failed += 1; console.error('失败：' + message); }
    }
    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id].actions['处理'](input);
    }
    function throws(id, input, pattern, label) {
      try {
        run(id, input);
        failed += 1;
        console.error('失败：应报错但通过 → ' + id + ' / ' + label);
      } catch (err) {
        ok(err instanceof Error && pattern.test(err.message) && /[\u4e00-\u9fff]/.test(err.message), id + ' / ' + label + ' → ' + err.message);
      }
    }
    function near(a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 1e-6 : eps); }

    ok(ids.length === 40, '工具数量应为 40，实际 ' + ids.length);
    var names = new Set();
    ids.forEach(function (id) {
      var t = collected[id];
      ok(/^vectorart-[a-z0-9-]+$/.test(id), 'id 前缀/格式：' + id);
      ok(t.cat === 'design', id + ' 分类应为 design');
      ok(t.name && t.desc && t.sample, id + ' 缺少名称/说明/示例');
      ok(t.desc.length >= 12, id + ' 说明过短');
      ok(Object.keys(t.actions).length === 1 && typeof t.actions['处理'] === 'function', id + ' 应只有「处理」动作');
      ok(!names.has(t.name), '工具名称重复：' + t.name);
      names.add(t.name);
      var out;
      try { out = run(id, t.sample); } catch (err) { failed += 1; console.error('失败：示例报错 ' + id + ' → ' + err.message); return; }
      ok(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out), id + ' 示例输出异常：' + out);
      ['', '   ', '@@@', '1,,2'].forEach(function (bad) {
        try { run(id, bad); ok(false, id + ' 应对非法输入报错：' + JSON.stringify(bad)); }
        catch (err) { ok(err instanceof Error && /[\u4e00-\u9fff]/.test(err.message), id + ' 非法输入应报中文错误：' + err.message); }
      });
    });

    /* 路径解析器 */
    var ast = parsePath('m 10 10 l 20 0 v 15 h -20 z');
    ok(serializeSegs(ast, 3) === 'M 10 10 L 30 10 L 30 25 L 10 25 Z', '相对命令解析与绝对化');
    ok(serializeSegs(parsePath('M0 0 10 0 20 0'), 3) === 'M 0 0 L 10 0 L 20 0', 'M 后隐式 L');
    ok(serializeSegs(parsePath('M0 0 C 10 0 10 10 20 10 S 30 20 40 10'), 3) === 'M 0 0 C 10 0 10 10 20 10 C 30 10 30 20 40 10', 'S 反射控制点');
    ok(serializeSegs(parsePath('M0 0 Q 10 20 20 0 T 40 0'), 3) === 'M 0 0 Q 10 20 20 0 Q 30 -20 40 0', 'T 反射控制点');
    throws('vectorart-abs', 'M0 0 A 10 10 0 0 1 20 0', /圆弧命令 A/, '解析器拒绝 A');
    throws('vectorart-abs', 'L 0 0', /M 或 m/, '缺少起始 M');
    throws('vectorart-abs', 'M 0 0 L 10', /实际不足/, '参数不足');
    throws('vectorart-abs', 'M 0 0 X 1 2', /不支持的路径命令/, '未知命令');
    throws('vectorart-abs', 'M 0 0 Z Z', /连续/, '连续 Z');
    throws('vectorart-abs', 'M 0 0 Z 10 10', /缺少命令/, 'Z 后隐式数字');
    var grouped = groupSubpaths(parsePath('M0 0 L10 0 Z L20 20'));
    ok(grouped.length === 2 && grouped[1].start[0] === 0 && grouped[1].segs[0].p[0] === 20, 'Z 后继续绘制归入新子路径');

    /* 基础图形 */
    ok(run('vectorart-rounded-rect', '120,80,16') === 'M 16 0 H 104 A 16 16 0 0 1 120 16 V 64 A 16 16 0 0 1 104 80 H 16 A 16 16 0 0 1 0 64 V 16 A 16 16 0 0 1 16 0 Z', '圆角矩形精确输出');
    ok(run('vectorart-rounded-rect', '100,50') === 'M 0 0 H 100 V 50 H 0 Z', '无圆角矩形');
    throws('vectorart-rounded-rect', '100,50,60', /圆角X/, '圆角超半宽');
    throws('vectorart-rounded-rect', '100,50,0,5', /同时/, '单边圆角为 0');
    ok(run('vectorart-ellipse', '10,20,5,6').indexOf('M 15 6 A 10 20 0 1 0 -5 6 A 10 20 0 1 0 15 6 Z') === 0, '椭圆两段圆弧');
    throws('vectorart-ellipse', '0,20', /半径X/, '零半径');
    ok(run('vectorart-regular-polygon', '4,10') === 'M 0 -10 L 10 0 L 0 10 L -10 0 Z', '正方形顶点朝上');
    throws('vectorart-regular-polygon', '2,10', /边数/, '边数过少');
    ok(run('vectorart-regular-polygon', '3,10,0').indexOf('M 10 0') === 0, '旋转角 0° 指向正右方');
    ok(run('vectorart-star', '5,50,22').split('L').length === 10, '五角星 10 个顶点');
    throws('vectorart-star', '5,20,30', /内半径/, '内半径大于外半径');
    var arc180 = run('vectorart-arc', '50,30,0,180,0');
    ok(arc180.indexOf('M 50 0 A 50 30 0 0 1 -50 0') === 0, '半椭圆弧输出');
    ok(run('vectorart-arc', '10,10,0,360').split('A').length === 3, '整圆拆成两段 A');
    throws('vectorart-arc', '10,10,0,361', /360/, '跨度超过 360');
    throws('vectorart-arc', '10,10,30,30', /不能相同/, '零跨度');
    ok(/^M 0 0 L 40 0 A 40 40 0 0 1 -20/.test(run('vectorart-sector', '40,0,120')), '扇形起点与弧');
    ok(run('vectorart-sector', '10,0,360').indexOf(' A 10 10 ') >= 0, '360° 扇形退化为圆');
    throws('vectorart-sector', '10,0,0', /不能相同/, '零角度扇形');
    ok(run('vectorart-superellipse', '50,50,4,64').split('L').length === 64, '超椭圆 64 个顶点闭合');
    throws('vectorart-superellipse', '50,50,1', /指数/, '指数过小');
    var spiral = run('vectorart-spiral', '3,60,24');
    ok(spiral.indexOf('M 0 0') === 0 && spiral.indexOf('Z') < 0, '螺线从原点开放');
    throws('vectorart-spiral', '20,60,120', /2000|不能超过/, '螺线采样点上限');
    var wave = run('vectorart-wave', '100,10,2,8');
    ok(wave.indexOf('M 0 0') === 0 && wave.indexOf('Z') < 0, '正弦波开放');
    ok(wave.indexOf('L 12.5 -10') >= 0, '正弦波四分之一周期向上');
    throws('vectorart-wave', '100,10,0', /周期数/, '周期数 0');
    throws('vectorart-wave', '100,10,50,64', /2400|不能超过/, '正弦波采样点上限');
    ok(run('vectorart-bezier', '0,0,100,0,40') === 'M 0 0 C 33.333 40 66.667 40 100 0', '贝塞尔弓形');
    throws('vectorart-bezier', '5,5,5,5,10', /不能重合/, '起终点重合');
    var smooth = run('vectorart-smooth-polyline', '0,0\n30,40\n70,10\n100,50');
    ok(smooth.indexOf('M 0 0 C') === 0 && smooth.split('C').length === 4, '平滑折线 3 段 C');
    throws('vectorart-smooth-polyline', '0,0\n0,0\n10,10', /重合/, '相邻点重合');
    throws('vectorart-smooth-polyline', '0,0\n10,10', /需要 3~50/, '点数不足');
    var roundLine = run('vectorart-rounded-polyline', '10\n0,0\n60,0\n60,60\n100,60');
    ok(roundLine.indexOf('M 0 0 L 50 0 Q 60 0 60 10') === 0 && roundLine.indexOf('Z') < 0, '圆角折线二次贝塞尔拐角');
    ok(run('vectorart-rounded-polyline', '0\n0,0\n60,0\n60,60') === 'M 0 0 L 60 0 L 60 60', '半径 0 退化为折线');
    ok(run('vectorart-arrow', '100,20,50,36').indexOf('L 100 0') >= 0, '箭头尖端');
    throws('vectorart-arrow', '100,60,50,36', /箭杆宽/, '箭杆宽超箭头宽');
    throws('vectorart-arrow', '100,20,50,100', /箭头长/, '箭头长超总长');
    ok(run('vectorart-chevron', '24,24,6') === 'M 0 0 L 6 0 L 24 12 L 6 24 L 0 24 L 18 12 Z', '折角箭头精确输出');
    throws('vectorart-chevron', '10,10,10', /臂厚/, '臂厚等于宽');
    ok(run('vectorart-plus', '24,8').split('L').length === 12, '加号 12 个顶点');
    throws('vectorart-plus', '10,10', /臂宽/, '臂宽等于边长');
    ok(run('vectorart-heart', '100,90').indexOf('M 50 27 C 50 0 0 0 0 31.5') === 0, '心形路径起点与控制点');
    throws('vectorart-heart', '-1,10', /宽/, '负宽度');
    var pin = run('vectorart-pin', '60,100');
    ok(pin.indexOf('M 0 100 L -27.105 42.857 A 30 30 0 1 1 27.105 42.857 Z') === 0, '图钉切线点');
    ok(run('vectorart-pin', '60,60').indexOf(' A 30 30 ') >= 0, '宽=高时为圆');
    throws('vectorart-pin', '60,50', /高度/, '高小于宽');
    var bubble = run('vectorart-bubble', '120,72,18,14');
    ok(bubble.indexOf('M 14 0 H 106 A 14 14 0 0 1 120 14') === 0 && bubble.indexOf('L 14 90') >= 0, '气泡主体与尾巴');
    ok(run('vectorart-bubble', '100,60,12,0').indexOf('M 0 0 H 100 V 60 H 25 L 0 72 Z') === 0, '无圆角气泡与默认尾巴根宽');
    ok(run('vectorart-bubble', '120,72,18,14,28').indexOf('H 42 L 14 90') >= 0, '自定义尾巴根宽');
    throws('vectorart-bubble', '100,60,10,50', /圆角半径/, '圆角半径等于半宽');
    throws('vectorart-bubble', '120,72,18,45,31', /尾巴根宽|圆角半径/, '尾巴根宽超出直边');
    throws('vectorart-bubble', '120,72,18,14,0', /尾巴根宽/, '尾巴根宽为 0');
    ok(run('vectorart-cloud', '120,72').indexOf('M 28.8 72 C 9.6 72 0 60.429 0 45') === 0, '云朵缩放轮廓');
    throws('vectorart-cloud', '0,10', /宽/, '云朵宽为 0');
    var gear = run('vectorart-gear', '12,50,40');
    ok(gear.indexOf('M ') === 0 && gear.split('A ').length === 13 && / Z$/.test(gear), '齿轮 12 齿与 12 段齿根弧');
    throws('vectorart-gear', '12,40,40', /齿根/, '齿根等于齿顶');
    var blob1 = run('vectorart-blob', 'mint,80,7,0.22');
    ok(blob1 === run('vectorart-blob', 'mint,80,7,0.22') && blob1 !== run('vectorart-blob', 'lime,80,7,0.22'), '团块同种子可复现且不同种子不同');
    ok(blob1.split('C').length === 8 && / Z$/.test(blob1), '团块 7 段闭合三次曲线');
    throws('vectorart-blob', 'a,80,3,0.2', /控制点数/, '控制点数过少');
    throws('vectorart-blob', 'a,80,5,0.8', /扰动幅度/, '扰动超范围');

    /* 编辑与分析 */
    ok(run('vectorart-transform', 'M 0 0 L 10 0 C 10 10 0 10 0 0 Z\n5,5,2,1') === 'M 5 5 L 25 5 C 25 15 5 15 5 5 Z', '路径缩放平移');
    ok(run('vectorart-transform', 'M 0 0 L 10 0\n0,0,1,1,90') === 'M 0 0 L 0 10', '路径旋转 90°');
    ok(run('vectorart-transform', 'M 0 0 L 10 0\n0,0,-1,1') === 'M 0 0 L -10 0', '负缩放镜像');
    throws('vectorart-transform', 'M 0 0 L 10 0\n0,0,0,1', /不能为 0/, '缩放为 0');
    throws('vectorart-transform', 'M 0 0 A 5 5 0 0 1 10 0\n0,0,1,1', /圆弧命令 A/, '变换拒绝 A');
    throws('vectorart-transform', 'M 0 0 L 1 1', /2 行/, '缺少变换行');
    ok(run('vectorart-reverse', 'M 0 0 H 10 V 10 Z') === 'M 0 0 L 10 10 L 10 0 Z', '闭合路径反向');
    ok(run('vectorart-reverse', 'M 0 0 L 10 0 L 10 10') === 'M 10 10 L 10 0 L 0 0', '开放路径反向');
    ok(run('vectorart-reverse', 'M 0 0 C 0 10 10 10 10 0') === 'M 10 0 C 10 10 0 10 0 0', '三次曲线反向交换控制点');
    ok(run('vectorart-reverse', run('vectorart-reverse', 'M 1 2 Q 3 4 5 6 Z')) === 'M 1 2 Q 3 4 5 6 Z', '路径反向两次还原');
    ok(run('vectorart-reverse', 'M0 0 L10 0 Z L20 20') === 'M 0 0 L 10 0 Z M 20 20 L 0 0', 'Z 后子路径反向');
    ok(run('vectorart-abs', 'm 10 10 l 20 0 v 15 h -20 z') === 'M 10 10 L 30 10 L 30 25 L 10 25 Z', '绝对化输出');
    var flat = run('vectorart-flatten', '0.5\nM 0 0 C 0 60 100 60 100 0 Z');
    ok(flat.indexOf('C') < 0 && flat.indexOf('Q') < 0 && flat.indexOf('M 0 0') === 0 && / Z$/.test(flat), '展平结果仅含 M/L/Z');
    ok(run('vectorart-flatten', '1\nM0 0 L10 0 Z').indexOf('C') < 0, '直线路径展平');
    throws('vectorart-flatten', '0\nM0 0 L1 1', /容差/, '容差过小');
    throws('vectorart-flatten', '0.001\nM0 0 C 0 1000000 1000000 1000000 0 0', /5000|节点/, '展平节点上限');
    ok(run('vectorart-round', '2\nM 1.2345 2.3456 L -0.001 -0.004 Z') === 'M 1.23 2.35 L 0 0 Z', '坐标取整与负零处理');
    ok(run('vectorart-round', '0\nM 1.5 2.5 L 3.4 4.6') === 'M 2 3 L 3 5', '0 位小数四舍五入');
    throws('vectorart-round', '7\nM0 0 L1 1', /小数位数/, '小数位超界');
    var bb = run('vectorart-bbox', 'M 10 20 C 30 0 70 0 90 20 Z');
    ok(bb.indexOf('minX = 10\nminY = 5\nmaxX = 90\nmaxY = 20\nwidth = 80\nheight = 15') === 0, '三次曲线精确包围盒');
    var bbQ = run('vectorart-bbox', 'M 0 10 Q 10 -10 20 10');
    ok(bbQ.indexOf('minY = 0') >= 0 && bbQ.indexOf('maxY = 10') >= 0, '二次曲线包围盒极值');
    throws('vectorart-bbox', 'M 0 0 A 5 5 0 0 1 10 0', /圆弧命令 A/, '包围盒拒绝 A');
    ok(run('vectorart-length', '0.01\nM 0 0 L 30 40 L 30 0 Z') === '估算路径长度：120（容差 0.01，包含 Z 闭合线段）', '折线闭合长度 120');
    ok(run('vectorart-length', '0.001\nM 0 0 L 3 4').indexOf('：5（') >= 0, '开放折线长度 5');
    ok(near(Number(run('vectorart-length', '0.01\nM 0 0 C 0 0 100 0 100 0').match(/：([\d.]+)/)[1]), 100, 1e-6), '直线三次曲线长度 100');
    throws('vectorart-length', '0\nM0 0 L1 1', /容差/, '长度容差过小');
    var closed = run('vectorart-closed', 'M 0 0 L 10 0 L 10 10 Z M 20 20 L 30 20 L 30 30');
    ok(closed.indexOf('子路径 1：闭合') >= 0 && closed.indexOf('子路径 2：开放（绘制段 2 段，首尾间距 14.142）') >= 0 && closed.indexOf('Z 闭合 1 个，未闭合 1 个') >= 0, '闭合检查报告');
    ok(run('vectorart-closed', 'M0 0 L10 0 L0 0').indexOf('未写 Z') >= 0, '首尾重合但未写 Z');
    ok(run('vectorart-closed', 'M0 0 Z').indexOf('Z 闭合 1 个，未闭合 0 个') >= 0, '仅 M Z');
    var center = run('vectorart-arc-center', '0,0,10,0,5,5,0,0,1');
    ok(center.indexOf('圆心：cx=5, cy=0') >= 0 && center.indexOf('扫描角：180°') >= 0 && center.indexOf('正方向') >= 0, '半圆弧中心参数');
    var center2 = run('vectorart-arc-center', '0,0,10,0,2,2,0,0,1');
    ok(center2.indexOf('实际半径：rx=5, ry=5') >= 0 && center2.indexOf('等比放大') >= 0, '半径不足自动放大');
    var center3 = run('vectorart-arc-center', '0,0,10,0,10,10,0,1,1');
    ok(center3.indexOf('圆心：cx=5, cy=-8.6603') >= 0 && center3.indexOf('扫描角：300°') >= 0, '大弧扫描角 300°');
    throws('vectorart-arc-center', '0,0,0,0,5,5,0,0,1', /不能重合/, '圆弧起终点重合');
    throws('vectorart-arc-center', '0,0,10,0,5,5,0,2,1', /大弧标志/, '大弧标志非 0/1');
    throws('vectorart-arc-center', '0,0,10,0,0,5,0,0,1', /半径X/, '圆弧零半径');
    ok(run('vectorart-split', 'M 0 0 H 10 V 10 Z M 20 20 h 10 v 10 z') === 'M 0 0 L 10 0 L 10 10 Z\nM 20 20 L 30 20 L 30 30 Z', '多子路径拆分');
    ok(run('vectorart-split', 'M0 0 L10 0 Z L20 20').split('\n').length === 2, 'Z 后新子路径拆分');
    var donut = run('vectorart-donut-sector', '20,50,0,120');
    ok(donut.indexOf('M 50 0 A 50 50 0 0 1 -25 43.301 L -10 17.321 A 20 20 0 0 0 20 0 Z') === 0, '环形扇区精确输出');
    ok(run('vectorart-donut-sector', '20,50,120,0') === 'M -25 43.301 A 50 50 0 0 0 50 0 L 20 0 A 20 20 0 0 1 -10 17.321 Z', '负向环形扇区');
    throws('vectorart-donut-sector', '20,50,0,360', /小于 360/, '整圆环拒绝');
    throws('vectorart-donut-sector', '50,50,0,90', /内半径/, '内外半径相等');

    /* 图案与导出 */
    var dots = run('vectorart-grid-dots', '4,3,20,4');
    ok(/^<svg /.test(dots) && /<\/svg>$/.test(dots) && dots.split('<circle').length === 13 && dots.indexOf('viewBox="0 0 80 60"') >= 0, '点阵 SVG');
    throws('vectorart-grid-dots', '4,4,10,6', /半径/, '圆点重叠');
    throws('vectorart-grid-dots', '41,1,10,2', /列数/, '列数超界');
    var lines = run('vectorart-grid-lines', '120,80,4,3,1');
    ok(/^<svg /.test(lines) && lines.indexOf('<path d="M 0.5 0.5 V 79.5') >= 0 && lines.indexOf('stroke-width="1"') >= 0, '网格线 SVG');
    throws('vectorart-grid-lines', '120,80,4,3,50', /线宽/, '线宽过大');
    var board = run('vectorart-checkerboard', '4,4,20,3');
    ok(board.indexOf('fill="#FFFFFF"') >= 0 && board.split('<rect x=').length === 9 && board.indexOf('rx="3"') >= 0, '棋盘格 SVG');
    ok(run('vectorart-checkerboard', '3,2,10').indexOf('rx=') < 0, '棋盘格无圆角');
    throws('vectorart-checkerboard', '31,30,10', /列数/, '棋盘格列数超界');
    var stripes = run('vectorart-stripes', '120,80,8,6,30');
    ok(stripes.indexOf('patternTransform="rotate(30)"') >= 0 && stripes.indexOf('width="14"') >= 0 && stripes.indexOf('fill="url(#vectorart-stripes)"') >= 0, '斜条纹 SVG pattern');
    ok(run('vectorart-stripes', '100,100,10,0,-45').indexOf('width="10"') >= 0, '零间隔条纹');
    throws('vectorart-stripes', '100,100,0,5,30', /条纹宽/, '条纹宽为 0');
    var badge = run('vectorart-ring-badge', 'VECTOR & DESIGN\nSINCE <2026>\n200');
    ok(badge.indexOf('VECTOR &amp; DESIGN') >= 0 && badge.indexOf('SINCE &lt;2026&gt;') >= 0 && badge.split('<textPath').length === 3, '环形徽章 SVG 与转义');
    var badge2 = run('vectorart-ring-badge', 'TOP\n120');
    ok(badge2.split('<textPath').length === 2 && badge2.indexOf('badge-bottom') >= 0, '两行徽章仅上方文字');
    throws('vectorart-ring-badge', 'TOP\n50', /直径/, '徽章直径过小');
    throws('vectorart-ring-badge', 'TOP\nBOTTOM\n200\nEXTRA', /2~3 行/, '徽章行数过多');
    var iconGrid = run('vectorart-icon-grid', '240');
    ok(iconGrid.indexOf('viewBox="0 0 24 24"') >= 0 && iconGrid.indexOf('<circle cx="12" cy="12" r="10"/>') >= 0 && iconGrid.indexOf('width="240"') >= 0, '图标网格 SVG');
    throws('vectorart-icon-grid', '4', /画布边长/, '画布过小');
    var exported = run('vectorart-svg-export', '4\nM 2 2 H 22 V 22 H 2 Z');
    ok(exported.indexOf('viewBox="-2 -2 28 28"') >= 0 && exported.indexOf('width="28" height="28"') >= 0 && exported.indexOf('<path d="M 2 2 L 22 2 L 22 22 L 2 22 Z"/>') >= 0, '路径导出 SVG');
    var exported2 = run('vectorart-svg-export', 'M0 0 L10 10');
    ok(exported2.indexOf('viewBox="0 0 10 10"') >= 0, '无内边距导出');
    throws('vectorart-svg-export', 'M0 0 H10', /宽或高为 0/, '零高路径无内边距');
    ok(run('vectorart-svg-export', '2\nM0 0 H10').indexOf('viewBox="-2 -2 14 4"') >= 0, '零高路径加内边距');
    var mandala = run('vectorart-mandala', '8,80,2,0');
    ok(/^<svg /.test(mandala) && mandala.split('<path ').length === 17 && mandala.indexOf('rotate(22.5)') >= 0, '两层放射花纹 16 片花瓣');
    ok(run('vectorart-mandala', '3,20,1').indexOf('rotate(0)') >= 0, '单层放射花纹');
    throws('vectorart-mandala', '3,20,4', /层数/, '层数超界');

    if (failed) {
      console.error('vectorart.js 自测失败：' + failed + ' 项未通过，通过 ' + passed + ' 项');
      process.exitCode = 1;
    } else {
      console.log('vectorart.js 自测通过：' + passed + ' 项断言，' + ids.length + ' 个工具。');
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
