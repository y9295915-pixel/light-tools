/* terrain.js — GIS 栅格、地形分析与地图瓦片计算（40 项，cat=geo，id=terrain-*）
 * 浏览器经典脚本 IIFE，沿用全局 add(id, cat, name, desc, sample, actions)。
 * 所有输入输出均含中文说明与单位；非法输入抛出中文错误。
 * 自测：node terrain.js
 */
(function () {
  'use strict';

  var root = typeof globalThis !== 'undefined' ? globalThis : this;
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    tests = [];
    root.add = function (id, cat, name, desc, sample, actions) {
      tests.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions });
    };
  }
  var add = root.add;
  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数，无法注册地形工具');

  /* ---------- 通用校验、格式化与解析（报错均为中文） ---------- */
  var EARTH_R_KM = 6371.0088;
  var EARTH_R_M = 6371008.8;
  var WEB_R_M = 6378137;
  var MAX_LAT = 85.0511287798066;
  var D2R = Math.PI / 180;
  var R2D = 180 / Math.PI;
  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(msg) { throw new Error(msg); }

  function txt(input, label) {
    if (typeof input !== 'string') fail('请输入文本');
    var s = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!s) fail((label || '输入') + '不能为空');
    if (s.length > 200000) fail('输入内容过长，请控制在 20 万个字符以内');
    return s;
  }

  function num(tok, label) {
    var t = String(tok == null ? '' : tok).trim();
    if (!NUM_RE.test(t)) {
      fail(label + '不是有效数字' + (t ? '：' + (t.length > 20 ? t.slice(0, 20) + '…' : t) : '（空值）'));
    }
    var v = Number(t);
    if (!Number.isFinite(v)) fail(label + '超出可计算范围');
    return v;
  }

  function pos(v, label) {
    if (!(v > 0)) fail(label + '必须大于 0');
    return v;
  }

  function nonneg(v, label) {
    if (!(v >= 0)) fail(label + '不能为负数');
    return v;
  }

  function integer(v, label, lo, hi) {
    if (!Number.isInteger(v) || v < lo || v > hi) fail(label + '必须是 ' + lo + '–' + hi + ' 的整数');
    return v;
  }

  function fx(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (d == null) d = 2;
    var s = x.toFixed(d);
    if (/^-0(?:\.0+)?$/.test(s)) s = s.slice(1);
    return s;
  }

  function gn(x, n) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (Math.abs(x) < 1e-12) x = 0;
    return String(Number(x.toPrecision(n || 12)));
  }

  function signed(x, d) {
    var s = fx(x, d);
    return Number(s) > 0 ? '+' + s : s;
  }

  function fixed(input, labels) {
    var parts = txt(input).split(/[\s,，]+/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数值（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (p, i) { return num(p, labels[i]); });
  }

  function parseGrid(input, label, maxCells) {
    var s = txt(input, label || '栅格');
    var lines = s.split('\n').map(function (x) { return x.trim(); });
    if (lines.some(function (x) { return !x; })) fail('栅格数据中不能有空行');
    if (lines.length < 2) fail('栅格至少需要 2 行');
    var data = [];
    var cols = null;
    for (var r = 0; r < lines.length; r++) {
      var toks = lines[r].split(/[\s,，]+/);
      if (toks.length < 2) fail('栅格第 ' + (r + 1) + ' 行至少需要 2 个数值');
      if (cols === null) cols = toks.length;
      else if (toks.length !== cols) fail('栅格第 ' + (r + 1) + ' 行应有 ' + cols + ' 个数值，实际 ' + toks.length + ' 个');
      var row = [];
      for (var c = 0; c < toks.length; c++) {
        row.push(num(toks[c], '第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 个值'));
      }
      data.push(row);
    }
    if (data.length * cols > (maxCells || 10000)) fail('栅格像元数不能超过 ' + (maxCells || 10000) + ' 个');
    return { rows: data.length, cols: cols, data: data };
  }

  function checkElevation(v, label) {
    if (!(v >= -12000 && v <= 12000)) fail(label + '高程须在 -12000 m 到 12000 m 之间');
    return v;
  }

  function MinHeap() { this.a = []; }
  MinHeap.prototype.push = function (k, v) {
    var a = this.a;
    a.push({ k: k, v: v });
    var i = a.length - 1;
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      var t = a[p]; a[p] = a[i]; a[i] = t;
      i = p;
    }
  };
  MinHeap.prototype.pop = function () {
    var a = this.a;
    var top = a[0];
    var last = a.pop();
    if (a.length) {
      a[0] = last;
      var i = 0;
      for (;;) {
        var l = i * 2 + 1, r = l + 1, m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        var t = a[m]; a[m] = a[i]; a[i] = t;
        i = m;
      }
    }
    return top;
  };
  MinHeap.prototype.empty = function () { return this.a.length === 0; };

  /* ---------- Web Mercator 与瓦片辅助 ---------- */
  function zoomBase(z) {
    if (!Number.isInteger(z) || z < 0 || z > 22) fail('缩放级别须为 0–22 的整数');
    return Math.pow(2, z);
  }

  function checkLon(lon, label) {
    if (!(lon >= -180 && lon <= 180)) fail(label + '须在 -180° 到 180° 之间');
    return lon;
  }

  function checkTileLat(lat, label) {
    if (!(lat >= -MAX_LAT && lat <= MAX_LAT)) fail(label + '须在 -' + fx(MAX_LAT, 6) + '° 到 ' + fx(MAX_LAT, 6) + '° 之间（Web Mercator 范围）');
    return lat;
  }

  function checkTile(x, y, z) {
    var n = zoomBase(z);
    if (!Number.isInteger(x) || x < 0 || x >= n) fail('瓦片列号 x 须为 0–' + (n - 1) + ' 的整数');
    if (!Number.isInteger(y) || y < 0 || y >= n) fail('瓦片行号 y 须为 0–' + (n - 1) + ' 的整数');
    return n;
  }

  function lonToNorm(lon) { return (lon + 180) / 360; }
  function latToNorm(lat) {
    var r = lat * D2R;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
  }
  function normToLat(v) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * R2D; }
  function tileCenter(x, y, z) {
    var n = checkTile(x, y, z);
    return { lon: (x + 0.5) / n * 360 - 180, lat: normToLat((y + 0.5) / n) };
  }
  function tileBounds(x, y, z) {
    var n = checkTile(x, y, z);
    var west = x / n * 360 - 180;
    var east = (x + 1) / n * 360 - 180;
    var north = normToLat(y / n);
    var south = normToLat((y + 1) / n);
    return { west: west, east: east, south: south, north: north };
  }
  function havKm(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * D2R, p2 = lat2 * D2R;
    var dp = (lat2 - lat1) * D2R, dl = (lon2 - lon1) * D2R;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    a = Math.min(1, Math.max(0, a));
    return EARTH_R_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ================= 一、GIS 栅格基础 ================= */

  add('terrain-cell-area', 'geo', '栅格单元面积',
    '单个栅格像元的东西宽度与南北高度（m），输出像元面积（m²、ha、km²）',
    '30,30', {
      '计算': function (s) {
        var a = fixed(s, ['像元宽度', '像元高度']);
        var w = pos(a[0], '像元宽度'), h = pos(a[1], '像元高度');
        var area = w * h;
        if (!(area <= 1e12)) fail('像元面积过大，请检查宽度与高度单位是否为 m');
        return '像元面积：' + gn(area) + ' m²（' + gn(area / 10000) + ' ha，' + gn(area / 1e6) + ' km²）';
      }
    });

  add('terrain-cell-center', 'geo', '像元中心坐标',
    '由栅格左上角西坐标 xmin、北坐标 ymax、像元边长、总行数、总列数及 1 起算的行列号，求像元中心坐标（m）',
    '500000,4000000,30,100,120,2,3', {
      '计算': function (s) {
        var a = fixed(s, ['左上角 xmin', '左上角 ymax', '像元边长', '总行数', '总列数', '行号', '列号']);
        var xmin = a[0], ymax = a[1], cs = pos(a[2], '像元边长');
        var rows = integer(a[3], '总行数', 1, 1000000), cols = integer(a[4], '总列数', 1, 1000000);
        var row = integer(a[5], '行号', 1, rows), col = integer(a[6], '列号', 1, cols);
        var x = xmin + (col - 0.5) * cs, y = ymax - (row - 0.5) * cs;
        return '第 ' + row + ' 行第 ' + col + ' 列像元中心：x=' + gn(x) + ' m，y=' + gn(y) + ' m';
      }
    });

  add('terrain-xy-cell', 'geo', '坐标定位像元',
    '由栅格左上角西坐标 xmin、北坐标 ymax、像元边长、总行数、总列数及点坐标（m），定位 1 起算的行列号与像元中心（m）',
    '500000,4000000,30,100,120,500075,3999955', {
      '计算': function (s) {
        var a = fixed(s, ['左上角 xmin', '左上角 ymax', '像元边长', '总行数', '总列数', '点 x', '点 y']);
        var xmin = a[0], ymax = a[1], cs = pos(a[2], '像元边长');
        var rows = integer(a[3], '总行数', 1, 1000000), cols = integer(a[4], '总列数', 1, 1000000);
        var x = a[5], y = a[6];
        var col = Math.floor((x - xmin) / cs) + 1;
        var row = Math.floor((ymax - y) / cs) + 1;
        if (col < 1 || col > cols || row < 1 || row > rows) {
          fail('点坐标位于栅格范围外（有效范围：x∈[' + gn(xmin) + ', ' + gn(xmin + cols * cs) + ')，y∈(' + gn(ymax - rows * cs) + ', ' + gn(ymax) + ']）');
        }
        var cx = xmin + (col - 0.5) * cs, cy = ymax - (row - 0.5) * cs;
        return '所在像元：第 ' + row + ' 行第 ' + col + ' 列；像元中心 x=' + gn(cx) + ' m，y=' + gn(cy) + ' m';
      }
    });

  add('terrain-geotransform', 'geo', '仿射地理变换',
    'GDAL 六参数仿射地理变换：x0、y0 为左上角像元角点坐标（m），a、b、c、d 为仿射系数（m/像元），输入 0 起算列号与行号，输出 x、y（m）',
    '500000,4000000,30,0,0,-30,10,20', {
      '计算': function (s) {
        var a = fixed(s, ['x0', 'y0', 'a', 'b', 'c', 'd', '列号', '行号']);
        var col = integer(a[6], '列号', 0, 1e9), row = integer(a[7], '行号', 0, 1e9);
        if (!(a[2] * a[5] - a[3] * a[4] !== 0)) fail('仿射系数行列式 a×d−b×c 不能为 0');
        var x = a[0] + a[2] * col + a[3] * row;
        var y = a[1] + a[4] * col + a[5] * row;
        return '像元坐标：x=' + gn(x) + ' m，y=' + gn(y) + ' m';
      }
    });

  add('terrain-raster-size', 'geo', '栅格行列数',
    '由栅格范围 xmin、ymin、xmax、ymax 与像元边长（m），按向上取整求列数、行数与像元总数（个）',
    '0,0,1000,500,30', {
      '计算': function (s) {
        var a = fixed(s, ['xmin', 'ymin', 'xmax', 'ymax', '像元边长']);
        var xmin = a[0], ymin = a[1], xmax = a[2], ymax = a[3], cs = pos(a[4], '像元边长');
        if (!(xmax > xmin)) fail('xmax 必须大于 xmin');
        if (!(ymax > ymin)) fail('ymax 必须大于 ymin');
        var cols = Math.ceil((xmax - xmin) / cs - 1e-12);
        var rows = Math.ceil((ymax - ymin) / cs - 1e-12);
        var total = cols * rows;
        if (!Number.isSafeInteger(total) || total > 1e12) fail('像元总数过大，请缩小范围或增大像元边长');
        return '列数：' + cols + '，行数：' + rows + '，像元总数：' + total + ' 个';
      }
    });

  add('terrain-raster-pyramid', 'geo', '栅格金字塔尺寸',
    '由原始栅格列数、行数与金字塔层级数（1–20 级），逐级按长宽各减半并向上取整，输出各级尺寸与像元总数（个）',
    '1000,700,3', {
      '计算': function (s) {
        var a = fixed(s, ['列数', '行数', '层级数']);
        var cols = integer(a[0], '列数', 1, 1e9), rows = integer(a[1], '行数', 1, 1e9);
        var levels = integer(a[2], '层级数', 1, 20);
        var parts = [], total = 0, c = cols, r = rows;
        for (var lv = 0; lv <= levels; lv++) {
          parts.push(lv + ' 级：' + c + '×' + r);
          var n = c * r;
          if (!Number.isSafeInteger(n) || !Number.isSafeInteger(total + n)) fail('像元总数过大，请减少层级或缩小栅格');
          total += n;
          c = Math.ceil(c / 2);
          r = Math.ceil(r / 2);
        }
        return parts.join('；') + '；像元总数：' + total + ' 个';
      }
    });

  add('terrain-clip-window', 'geo', '栅格裁切窗口',
    '按源栅格左上对齐：输入源 xmin、ymin、xmax、ymax、像元边长（m）及裁切范围 xmin、ymin、xmax、ymax（m），输出覆盖像元窗口的列数、行数、新左上角（m）与像元数（个）',
    '0,0,900,600,30,50,40,400,300', {
      '计算': function (s) {
        var a = fixed(s, ['源 xmin', '源 ymin', '源 xmax', '源 ymax', '像元边长', '裁切 xmin', '裁切 ymin', '裁切 xmax', '裁切 ymax']);
        var xmin = a[0], ymin = a[1], xmax = a[2], ymax = a[3], cs = pos(a[4], '像元边长');
        if (!(xmax > xmin) || !(ymax > ymin)) fail('源栅格范围须满足 xmax>xmin 且 ymax>ymin');
        if (!(a[7] > a[5]) || !(a[8] > a[6])) fail('裁切范围须满足 xmax>xmin 且 ymax>ymin');
        var srcCols = Math.ceil((xmax - xmin) / cs - 1e-12);
        var srcRows = Math.ceil((ymax - ymin) / cs - 1e-12);
        var c0 = Math.max(0, Math.floor((a[5] - xmin) / cs));
        var c1 = Math.min(srcCols, Math.ceil((a[7] - xmin) / cs));
        var r0 = Math.max(0, Math.floor((ymax - a[8]) / cs));
        var r1 = Math.min(srcRows, Math.ceil((ymax - a[6]) / cs));
        if (c1 <= c0 || r1 <= r0) fail('裁切范围与源栅格不相交');
        var cols = c1 - c0, rows = r1 - r0;
        var nx = xmin + c0 * cs, ny = ymax - r0 * cs;
        return '裁切窗口：' + cols + ' 列 × ' + rows + ' 行（' + (cols * rows) + ' 个像元），新左上角 x=' + gn(nx) + ' m，y=' + gn(ny) + ' m';
      }
    });

  add('terrain-focal-mode', 'geo', '邻域众数滤波',
    '3×3 邻域众数滤波：从西北角起按行输入 9 个像元值（与原始栅格同单位），返回出现次数最多的值；并列时取较小值',
    '1,1,2,2,3,2,1,2,3', {
      '计算': function (s) {
        var a = fixed(s, ['像元 1', '像元 2', '像元 3', '像元 4', '像元 5', '像元 6', '像元 7', '像元 8', '像元 9']);
        var map = new Map();
        a.forEach(function (v) { map.set(v, (map.get(v) || 0) + 1); });
        var best = null, bestN = -1;
        Array.from(map.keys()).sort(function (x, y) { return x - y; }).forEach(function (v) {
          if (map.get(v) > bestN) { best = v; bestN = map.get(v); }
        });
        return '众数值：' + gn(best) + '（出现 ' + bestN + '/9 次）';
      }
    });

  add('terrain-reclass', 'geo', '栅格阈值重分类',
    '按左闭右开区间重分类：输入待分类值、区间下限、区间上限（三者同单位）与新类别号（0–255 整数）',
    '12.5,10,20,1', {
      '计算': function (s) {
        var a = fixed(s, ['待分类值', '区间下限', '区间上限', '新类别号']);
        if (!(a[2] > a[1])) fail('区间上限必须大于下限');
        var cls = integer(a[3], '新类别号', 0, 255);
        if (a[0] >= a[1] && a[0] < a[2]) {
          return '重分类结果：' + cls + ' 类（' + gn(a[0]) + ' 属于 [' + gn(a[1]) + ', ' + gn(a[2]) + ')）';
        }
        return '不重分类：' + gn(a[0]) + ' 不在 [' + gn(a[1]) + ', ' + gn(a[2]) + ') 内';
      }
    });

  add('terrain-stretch', 'geo', '栅格线性拉伸',
    '栅格极值线性拉伸：输入像元值、统计最小值、统计最大值（三者同单位，最小值<最大值），输出 0–255 整数拉伸值与归一化比例（无量纲）',
    '25,0,100', {
      '计算': function (s) {
        var a = fixed(s, ['像元值', '统计最小值', '统计最大值']);
        if (!(a[2] > a[1])) fail('统计最大值必须大于最小值');
        var ratio = (a[0] - a[1]) / (a[2] - a[1]);
        var clipped = Math.min(1, Math.max(0, ratio));
        var byte = Math.round(clipped * 255);
        return '拉伸值：' + byte + ' / 255（归一化 ' + gn(clipped, 8) + '）';
      }
    });

  add('terrain-ndvi', 'geo', 'NDVI 植被指数',
    '由近红外与红光波段反射率（0–1，无量纲）计算归一化植被指数 NDVI=(NIR−Red)/(NIR+Red)，并给出 0–255 拉伸值',
    '0.6,0.2', {
      '计算': function (s) {
        var a = fixed(s, ['近红外反射率', '红光反射率']);
        if (!(a[0] >= 0 && a[0] <= 1)) fail('近红外反射率须在 0 到 1 之间');
        if (!(a[1] >= 0 && a[1] <= 1)) fail('红光反射率须在 0 到 1 之间');
        if (!(a[0] + a[1] > 0)) fail('近红外与红光反射率之和必须大于 0');
        var ndvi = (a[0] - a[1]) / (a[0] + a[1]);
        var byte = Math.round((ndvi + 1) / 2 * 255);
        return 'NDVI = ' + fx(ndvi, 4) + '（0–255 拉伸值 ' + byte + '）';
      }
    });

  add('terrain-nodata-fill', 'geo', 'NoData 邻域均值填补',
    '3×3 邻域 NoData 填补：从西北角起按行输入 9 个高程值（m），以 -9999 表示 NoData，中心像元须为 NoData，取有效邻域均值填补（m）',
    '100,-9999,120,110,-9999,130,90,140,-9999', {
      '计算': function (s) {
        var a = fixed(s, ['像元 1', '像元 2', '像元 3', '像元 4', '像元 5（中心）', '像元 6', '像元 7', '像元 8', '像元 9']);
        for (var i = 0; i < 9; i++) {
          if (a[i] !== -9999) checkElevation(a[i], '第 ' + (i + 1) + ' 个像元');
        }
        if (a[4] !== -9999) fail('中心像元（第 5 个值）必须是 NoData（-9999）');
        var sum = 0, count = 0;
        for (var j = 0; j < 9; j++) {
          if (j !== 4 && a[j] !== -9999) { sum += a[j]; count++; }
        }
        if (!count) fail('邻域没有有效高程，无法填补');
        return '填补值：' + gn(sum / count, 10) + ' m（有效邻域 ' + count + ' 个）';
      }
    });

  add('terrain-raster-cost', 'geo', '最小累计通行成本',
    '最小累计通行成本：输入非负成本栅格（成本单位/像元），仅可向上、下、左、右移动，求从左上角到右下角的最小累计成本（含起终点像元）与路径像元数（个）',
    '1,3,1\n2,1,4\n5,1,1', {
      '计算': function (s) {
        var g = parseGrid(s, '成本栅格', 3600);
        if (g.rows > 60 || g.cols > 60) fail('成本栅格行列数均不能超过 60');
        for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) nonneg(g.data[r][c], '第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 列成本');
        var R = g.rows, C = g.cols, N = R * C;
        var dist = new Array(N).fill(Infinity), steps = new Array(N).fill(Infinity);
        dist[0] = g.data[0][0]; steps[0] = 1;
        var done = new Uint8Array(N), heap = new MinHeap();
        heap.push(dist[0], 0);
        var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
        while (!heap.empty()) {
          var cur = heap.pop(), idx = cur.v;
          if (done[idx]) continue;
          done[idx] = 1;
          var cr = Math.floor(idx / C), cc = idx % C;
          if (idx === N - 1) break;
          for (var k = 0; k < 4; k++) {
            var nr = cr + dirs[k][0], nc = cc + dirs[k][1];
            if (nr < 0 || nr >= R || nc < 0 || nc >= C) continue;
            var ni = nr * C + nc, nd = dist[idx] + g.data[nr][nc];
            if (!Number.isFinite(nd)) fail('累计成本超出可计算范围');
            if (nd < dist[ni]) { dist[ni] = nd; steps[ni] = steps[idx] + 1; heap.push(nd, ni); }
          }
        }
        if (!done[N - 1]) fail('无法从左上角到达右下角');
        return '最小累计成本：' + gn(dist[N - 1]) + '；路径经过 ' + steps[N - 1] + ' 个像元';
      }
    });

  add('terrain-fill-sinks', 'geo', '洼地填充与蓄水量',
    'Priority-Flood 洼地填充：首行为像元边长（m），其后为高程栅格（m，边界视为排水出口）；输出填平像元数（个）、最大填深（m）与蓄水量（m³）',
    '10\n5,5,5\n5,1,5\n5,5,5', {
      '计算': function (s) {
        var lines = txt(s).split('\n').map(function (x) { return x.trim(); });
        if (lines.some(function (x) { return !x; })) fail('输入中不能有空行');
        if (lines.length < 3) fail('至少需要 1 行像元边长和 2 行高程栅格');
        var cs = pos(num(lines[0], '像元边长'), '像元边长');
        var g = parseGrid(lines.slice(1).join('\n'), '高程栅格', 10000);
        for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) checkElevation(g.data[r][c], '第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 列');
        var R = g.rows, C = g.cols, N = R * C;
        var seen = new Uint8Array(N), heap = new MinHeap();
        for (var i = 0; i < R; i++) for (var j = 0; j < C; j++) {
          if (i === 0 || j === 0 || i === R - 1 || j === C - 1) {
            var bi = i * C + j; seen[bi] = 1; heap.push(g.data[i][j], bi);
          }
        }
        var filled = 0, maxDepth = 0, volume = 0, cellArea = cs * cs;
        var nb = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
        while (!heap.empty()) {
          var cur = heap.pop(), ci = cur.v, cr = Math.floor(ci / C), cc = ci % C;
          for (var k = 0; k < 8; k++) {
            var nr = cr + nb[k][0], nc = cc + nb[k][1];
            if (nr < 0 || nr >= R || nc < 0 || nc >= C) continue;
            var ni = nr * C + nc;
            if (seen[ni]) continue;
            seen[ni] = 1;
            var z = g.data[nr][nc];
            var level = Math.max(z, cur.k);
            var depth = level - z;
            if (depth > 1e-9) {
              filled++;
              if (depth > maxDepth) maxDepth = depth;
              volume += depth * cellArea;
            }
            heap.push(level, ni);
          }
        }
        return '填平像元：' + filled + ' 个，最大填深：' + gn(maxDepth, 10) + ' m，蓄水量：' + gn(volume, 10) + ' m³';
      }
    });

  var D8 = [
    { dr: 0, dc: 1, code: 1, az: 90, name: '东' },
    { dr: 1, dc: 1, code: 2, az: 135, name: '东南' },
    { dr: 1, dc: 0, code: 4, az: 180, name: '南' },
    { dr: 1, dc: -1, code: 8, az: 225, name: '西南' },
    { dr: 0, dc: -1, code: 16, az: 270, name: '西' },
    { dr: -1, dc: -1, code: 32, az: 315, name: '西北' },
    { dr: -1, dc: 0, code: 64, az: 0, name: '北' },
    { dr: -1, dc: 1, code: 128, az: 45, name: '东北' }
  ];

  function steepest(grid, r, c, cs) {
    var best = null, here = grid[r][c];
    for (var k = 0; k < 8; k++) {
      var nr = r + D8[k].dr, nc = c + D8[k].dc;
      if (nr < 0 || nr >= grid.length || nc < 0 || nc >= grid[0].length) continue;
      var drop = here - grid[nr][nc];
      if (!(drop > 0)) continue;
      var dist = cs * (D8[k].dr !== 0 && D8[k].dc !== 0 ? Math.SQRT2 : 1);
      var slope = drop / dist;
      if (best === null || slope > best.slope + 1e-15) best = { k: k, slope: slope, drop: drop };
    }
    return best;
  }

  add('terrain-d8-flow', 'geo', 'D8 单流向',
    'D8 单流向：从西北角起按行输入 3×3 高程（m）共 9 个值，再输入像元边长（m）；取坡降最大的八邻域方向，返回 D8 编码与坡降（%）',
    '100,100,80,100,100,100,100,100,70,10', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9', '像元边长']);
        a.slice(0, 9).forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var cs = pos(a[9], '像元边长');
        var grid = [a.slice(0, 3), a.slice(3, 6), a.slice(6, 9)];
        var best = steepest(grid, 1, 1, cs);
        if (!best) return '洼地或无出流（D8 流向未定义）';
        return '流向：' + D8[best.k].name + '（D8=' + D8[best.k].code + '），坡降 ' + fx(best.slope * 100, 2) + '%';
      }
    });

  add('terrain-flow-accum', 'geo', 'D8 汇流累积量',
    'D8 汇流累积量：首行为目标像元行号、列号（1 起算）与像元边长（m），其后为高程栅格（m）；每个像元流向八邻域中坡降最大且更低者，返回目标像元汇流累积量（个像元）、汇水面积（m²）与最终出口行列号',
    '2,2,10\n9,9,9\n9,1,9\n9,9,9', {
      '计算': function (s) {
        var lines = txt(s).split('\n').map(function (x) { return x.trim(); });
        if (lines.some(function (x) { return !x; })) fail('输入中不能有空行');
        if (lines.length < 3) fail('至少需要 1 行目标参数和 2 行高程栅格');
        var p = lines[0].split(/[\s,，]+/).map(function (t) { return num(t, '目标参数'); });
        if (p.length !== 3) fail('首行需要 3 个数值：目标行号、目标列号、像元边长');
        var g = parseGrid(lines.slice(1).join('\n'), '高程栅格', 10000);
        for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) checkElevation(g.data[r][c], '第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 列');
        var tr = integer(p[0], '目标行号', 1, g.rows), tc = integer(p[1], '目标列号', 1, g.cols);
        var cs = pos(p[2], '像元边长');
        var R = g.rows, C = g.cols, N = R * C;
        var next = new Array(N).fill(-1), order = [];
        for (var i = 0; i < R; i++) for (var j = 0; j < C; j++) {
          var idx = i * C + j;
          order.push(idx);
          var b = steepest(g.data, i, j, cs);
          if (b) {
            var nr = i + D8[b.k].dr, nc = j + D8[b.k].dc;
            next[idx] = nr * C + nc;
          }
        }
        order.sort(function (a, b) {
          var za = g.data[Math.floor(a / C)][a % C], zb = g.data[Math.floor(b / C)][b % C];
          return zb - za;
        });
        var acc = new Array(N).fill(1);
        for (var q = 0; q < N; q++) {
          var u = order[q];
          if (next[u] >= 0) acc[next[u]] += acc[u];
        }
        var start = (tr - 1) * C + (tc - 1), out = start, guard = 0;
        while (next[out] >= 0 && guard <= N) { out = next[out]; guard++; }
        var orow = Math.floor(out / C) + 1, ocol = out % C + 1;
        return '目标像元汇流累积量：' + acc[start] + ' 个像元，汇水面积：' + gn(acc[start] * cs * cs, 10) + ' m²，最终出口：第 ' + orow + ' 行第 ' + ocol + ' 列';
      }
    });

  /* ================= 二、地形分析 ================= */

  add('terrain-slope', 'geo', 'Horn 坡度',
    'Horn 三阶反距离平方权差分坡度：从西北角起按行输入 3×3 高程（m）共 9 个值，再输入像元边长（m），输出坡度（°）与坡度百分比（%）',
    '100,101,102,100,101,102,100,101,102,10', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9', '像元边长']);
        a.slice(0, 9).forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var cs = pos(a[9], '像元边长');
        var p = ((a[2] + 2 * a[5] + a[8]) - (a[0] + 2 * a[3] + a[6])) / (8 * cs);
        var q = ((a[0] + 2 * a[1] + a[2]) - (a[6] + 2 * a[7] + a[8])) / (8 * cs);
        var g = Math.hypot(p, q);
        var deg = Math.atan(g) * R2D;
        return '坡度：' + fx(deg, 2) + '°（' + gn(g * 100, 10) + '%）';
      }
    });

  add('terrain-aspect', 'geo', 'Horn 坡向',
    'Horn 三阶差分坡向：从西北角起按行输入 3×3 高程（m）共 9 个值，再输入像元边长（m），输出下坡坡向方位角（°，自北顺时针）与八方位名称',
    '100,101,102,100,101,102,100,101,102,10', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9', '像元边长']);
        a.slice(0, 9).forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var cs = pos(a[9], '像元边长');
        var p = ((a[2] + 2 * a[5] + a[8]) - (a[0] + 2 * a[3] + a[6])) / (8 * cs);
        var q = ((a[0] + 2 * a[1] + a[2]) - (a[6] + 2 * a[7] + a[8])) / (8 * cs);
        if (Math.hypot(p, q) < 1e-12) return '坡向：平坦（无下坡方向）';
        var az = Math.atan2(-p, -q) * R2D;
        if (az < 0) az += 360;
        if (az >= 360) az -= 360;
        var names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
        var name = names[Math.floor((az + 22.5) / 45) % 8];
        return '坡向：' + fx(az, 2) + '°（' + name + '）';
      }
    });

  add('terrain-hillshade', 'geo', '山体阴影',
    '山体阴影（ArcGIS 光照模型）：从西北角起按行输入 3×3 高程（m）共 9 个值，再输入像元边长（m）、太阳方位角（°，自北顺时针）、太阳高度角（°，0–90）与高程夸张系数（无量纲），输出光照度（0–1）与 8 位灰度（0–255）',
    '100,100,100,100,100,100,100,100,100,10,315,45,1', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9', '像元边长', '太阳方位角', '太阳高度角', '高程夸张系数']);
        a.slice(0, 9).forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var cs = pos(a[9], '像元边长');
        if (!(a[10] >= 0 && a[10] <= 360)) fail('太阳方位角须在 0° 到 360° 之间');
        if (!(a[11] >= 0 && a[11] <= 90)) fail('太阳高度角须在 0° 到 90° 之间');
        var zf = a[12];
        if (!(zf > 0) || zf > 1000) fail('高程夸张系数须大于 0 且不超过 1000');
        var p = ((a[2] + 2 * a[5] + a[8]) - (a[0] + 2 * a[3] + a[6])) / (8 * cs) * zf;
        var q = ((a[0] + 2 * a[1] + a[2]) - (a[6] + 2 * a[7] + a[8])) / (8 * cs) * zf;
        var az = a[10] * D2R, alt = a[11] * D2R;
        var sunE = Math.sin(az) * Math.cos(alt), sunN = Math.cos(az) * Math.cos(alt), sunU = Math.sin(alt);
        var illum = Math.max(0, (-p * sunE - q * sunN + sunU) / Math.sqrt(p * p + q * q + 1));
        var gray = Math.round(illum * 255);
        return '光照度：' + fx(illum, 4) + '，山体阴影灰度：' + gray + ' / 255';
      }
    });

  add('terrain-tpi', 'geo', '地形位置指数 TPI',
    '地形位置指数 TPI：从西北角起按行输入 3×3 高程（m）共 9 个值，返回中心像元高程减去八邻域平均高程的差值（m），正值为凸起、负值为洼地',
    '110,105,108,107,100,104,106,102,103', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9']);
        a.forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var sum = 0, n = 0;
        for (var i = 0; i < 9; i++) if (i !== 4) { sum += a[i]; n++; }
        var mean = sum / n;
        return 'TPI：' + fx(a[4] - mean, 2) + ' m（中心高程 ' + gn(a[4]) + ' m，邻域均值 ' + fx(mean, 2) + ' m）';
      }
    });

  add('terrain-tri', 'geo', '地形起伏指数 TRI',
    '地形起伏指数 TRI：从西北角起按行输入 3×3 高程（m）共 9 个值，返回中心像元与八邻域绝对高差的平均值（m）',
    '110,105,108,107,100,104,106,102,103', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9']);
        a.forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var sum = 0;
        for (var i = 0; i < 9; i++) if (i !== 4) sum += Math.abs(a[i] - a[4]);
        return 'TRI：' + fx(sum / 8, 2) + ' m（中心与八邻域平均绝对高差）';
      }
    });

  add('terrain-roughness', 'geo', '地表粗糙度',
    '地表粗糙度：从西北角起按行输入 3×3 高程（m）共 9 个值，返回 3×3 窗口内最大高程与最小高程之差（m）',
    '110,105,108,107,100,104,106,102,103', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9']);
        a.forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var mx = Math.max.apply(null, a), mn = Math.min.apply(null, a);
        return '粗糙度：' + gn(mx - mn, 10) + ' m（3×3 窗口最高 ' + gn(mx) + ' m，最低 ' + gn(mn) + ' m）';
      }
    });

  add('terrain-curvature', 'geo', '地表拉普拉斯曲率',
    '地表拉普拉斯曲率：从西北角起按行输入 3×3 高程（m）共 9 个值，再输入像元边长（m），按四邻域中心差分计算 ∇²z（1/m），正值为凹陷、负值为凸起',
    '100,90,100,90,100,90,100,90,100,10', {
      '计算': function (s) {
        var a = fixed(s, ['高程 1', '高程 2', '高程 3', '高程 4', '高程 5（中心）', '高程 6', '高程 7', '高程 8', '高程 9', '像元边长']);
        a.slice(0, 9).forEach(function (v, i) { checkElevation(v, '第 ' + (i + 1) + ' 个'); });
        var cs = pos(a[9], '像元边长');
        var lap = (a[1] + a[3] + a[5] + a[7] - 4 * a[4]) / (cs * cs);
        var shape = Math.abs(lap) < 1e-12 ? '平坦' : (lap > 0 ? '凹陷' : '凸起');
        if (Math.abs(lap) < 1e-12) lap = 0;
        return '曲率：' + gn(lap, 10) + ' 1/m（' + shape + '）';
      }
    });

  add('terrain-twi', 'geo', '地形湿度指数 TWI',
    '地形湿度指数 TWI：输入汇水面积（m²）、网格宽度（m）与坡度（°，0<坡度<90），按 ln((A/w)/tanβ) 计算无量纲指数',
    '10000,10,15', {
      '计算': function (s) {
        var a = fixed(s, ['汇水面积', '网格宽度', '坡度']);
        var area = pos(a[0], '汇水面积'), width = pos(a[1], '网格宽度'), slope = a[2];
        if (!(slope > 0 && slope < 90)) fail('坡度须在 0° 到 90° 之间（不含端点）');
        var as = area / width;
        var twi = Math.log(as / Math.tan(slope * D2R));
        if (!Number.isFinite(twi)) fail('TWI 计算结果无效，请检查汇水面积与坡度');
        return 'TWI = ' + fx(twi, 4) + '（比汇水面积 ' + gn(as, 10) + ' m）';
      }
    });

  add('terrain-contour-count', 'geo', '等高线条数统计',
    '等高线条数统计：输入区域最低高程、最高高程与等高距（三者均为 m），统计落在闭区间内的整倍数等高线数量（条）与首末高程（m）',
    '105,345,50', {
      '计算': function (s) {
        var a = fixed(s, ['最低高程', '最高高程', '等高距']);
        var lo = a[0], hi = a[1], step = pos(a[2], '等高距');
        if (hi < lo) fail('最低高程不能高于最高高程');
        var k0 = Math.ceil(lo / step - 1e-9), k1 = Math.floor(hi / step + 1e-9);
        var n = Math.max(0, k1 - k0 + 1);
        if (!n) return '等高线条数：0 条（' + gn(lo) + ' m 至 ' + gn(hi) + ' m 内无 ' + gn(step) + ' m 整倍数等高线）';
        return '等高线条数：' + n + ' 条（' + gn(k0 * step, 10) + ' m 至 ' + gn(k1 * step, 10) + ' m，等高距 ' + gn(step) + ' m）';
      }
    });

  add('terrain-line-of-sight', 'geo', '两点通视判断',
    '两点通视判断（不计地球曲率与大气折射）：依次输入观察点地面高程（m）、观察点视高（m）、目标点地面高程（m）、目标点视高（m）、目标点水平距离（m），其后成对输入中间点距观察点水平距离与地面高程（m，可为 0 对）',
    '100,1.6,120,2,1000,300,108,600,112', {
      '计算': function (s) {
        var parts = txt(s).split(/[\s,，]+/);
        if (parts.length < 5 || (parts.length - 5) % 2 !== 0) {
          fail('需要至少 5 个基础参数（观察点高程、观察点视高、目标点高程、目标点视高、目标水平距离），其后成对输入中间点距离与高程');
        }
        var a = parts.map(function (t, i) { return num(t, '第 ' + (i + 1) + ' 个数值'); });
        checkElevation(a[0], '观察点地面'); nonneg(a[1], '观察点视高');
        checkElevation(a[2], '目标点地面'); nonneg(a[3], '目标点视高');
        var L = pos(a[4], '目标点水平距离');
        if (a[1] > 10000 || a[3] > 10000) fail('视高不能超过 10000 m');
        var eyeO = a[0] + a[1], eyeT = a[2] + a[3];
        var pairs = [];
        for (var i = 5; i < a.length; i += 2) {
          var d = a[i], z = a[i + 1];
          if (!(d > 0 && d < L)) fail('中间点水平距离须大于 0 且小于目标点水平距离 ' + gn(L) + ' m');
          checkElevation(z, '第 ' + ((i - 5) / 2 + 1) + ' 个中间点');
          pairs.push({ d: d, z: z, los: eyeO + (eyeT - eyeO) * d / L });
        }
        var worst = null, minClear = Infinity;
        for (var j = 0; j < pairs.length; j++) {
          var diff = pairs[j].z - pairs[j].los;
          if (diff > 1e-9 && (worst === null || diff > worst.diff)) worst = { d: pairs[j].d, diff: diff };
          var clear = -diff;
          if (clear < minClear) minClear = clear;
        }
        if (worst) return '不通视：最严重遮挡位于水平距 ' + gn(worst.d, 10) + ' m 处，地面高出视线 ' + fx(worst.diff, 3) + ' m';
        if (!pairs.length) return '通视：无中间障碍点（水平距离 ' + gn(L) + ' m）';
        return '通视：最小净空 ' + fx(minClear, 3) + ' m（水平距离 ' + gn(L) + ' m）';
      }
    });

  add('terrain-cut-fill', 'geo', '栅格填挖方量',
    '栅格填挖方量：首行为像元边长（m），其后每行输入现状高程与设计高程（m）；设计高于现状为填方、低于现状为挖方，输出填方量、挖方量与净方量（m³）',
    '10\n10,12\n8,7\n5,5', {
      '计算': function (s) {
        var lines = txt(s).split('\n').map(function (x) { return x.trim(); });
        if (lines.some(function (x) { return !x; })) fail('输入中不能有空行');
        if (lines.length < 2) fail('至少需要 1 行像元边长和 1 行填挖数据');
        if (lines.length > 2001) fail('填挖数据行数不能超过 2000 行');
        var cs = pos(num(lines[0], '像元边长'), '像元边长');
        var area = cs * cs, fill = 0, cut = 0;
        for (var i = 1; i < lines.length; i++) {
          var p = lines[i].split(/[\s,，]+/);
          if (p.length !== 2) fail('第 ' + (i + 1) + ' 行需要 2 个数值（现状高程、设计高程）');
          var z0 = num(p[0], '第 ' + (i + 1) + ' 行现状高程'), z1 = num(p[1], '第 ' + (i + 1) + ' 行设计高程');
          checkElevation(z0, '第 ' + (i + 1) + ' 行现状'); checkElevation(z1, '第 ' + (i + 1) + ' 行设计');
          var d = (z1 - z0) * area;
          if (d > 0) fill += d; else cut += -d;
        }
        return '填方量：' + gn(fill, 10) + ' m³，挖方量：' + gn(cut, 10) + ' m³，净方量：' + signed(fill - cut, 2).replace(/\.00$/, '') + ' m³（填方正、挖方负）';
      }
    });

  add('terrain-threshold-area', 'geo', '高程阈值面积统计',
    '高程阈值面积统计：首行为阈值高程（m）与像元边长（m），其后为高程栅格（m）；统计高程大于等于阈值的像元数（个）、面积（m²、km²）及占栅格总面积比例（%）',
    '100,10\n90,100,110\n100,80,120\n95,105,99', {
      '计算': function (s) {
        var lines = txt(s).split('\n').map(function (x) { return x.trim(); });
        if (lines.some(function (x) { return !x; })) fail('输入中不能有空行');
        if (lines.length < 3) fail('至少需要 1 行阈值参数和 2 行高程栅格');
        var p = lines[0].split(/[\s,，]+/);
        if (p.length !== 2) fail('首行需要 2 个数值：阈值高程、像元边长');
        var th = num(p[0], '阈值高程'), cs = pos(num(p[1], '像元边长'), '像元边长');
        checkElevation(th, '阈值');
        var g = parseGrid(lines.slice(1).join('\n'), '高程栅格', 100000);
        for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) checkElevation(g.data[r][c], '第 ' + (r + 1) + ' 行第 ' + (c + 1) + ' 列');
        var hit = 0, total = g.rows * g.cols;
        for (var i = 0; i < g.rows; i++) for (var j = 0; j < g.cols; j++) if (g.data[i][j] >= th) hit++;
        var cellArea = cs * cs, area = hit * cellArea;
        return '达标像元：' + hit + ' 个，面积：' + gn(area, 10) + ' m²（' + gn(area / 1e6, 10) + ' km²），占栅格 ' + fx(hit / total * 100, 2) + '%';
      }
    });

  /* ================= 三、地图瓦片 ================= */

  add('terrain-lonlat-tile', 'geo', '经纬度转瓦片号',
    '经纬度转 XYZ 瓦片号：输入经度（°）、纬度（°）与缩放级别 z（0–22 级），按 Web Mercator 返回瓦片列号 x 与行号 y（个）',
    '116.4074,39.9042,10', {
      '计算': function (s) {
        var a = fixed(s, ['经度', '纬度', '缩放级别']);
        var lon = checkLon(a[0], '经度'), lat = checkTileLat(a[1], '纬度'), z = a[2];
        var n = zoomBase(z);
        var xf = lonToNorm(lon) * n;
        var x = Math.floor(xf);
        if (x >= n) x = 0;
        if (x < 0) x = 0;
        var y = Math.floor(latToNorm(lat) * n);
        y = Math.max(0, Math.min(n - 1, y));
        return 'XYZ 瓦片：x=' + x + '，y=' + y + '，z=' + z;
      }
    });

  add('terrain-tile-lonlat', 'geo', '瓦片号转经纬度范围',
    'XYZ 瓦片号转经纬度范围：输入瓦片列号 x、行号 y 与缩放级别 z（0–22 级），输出西、东经度与南、北纬度边界及中心经纬度（°）',
    '843,388,10', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片列号 x', '瓦片行号 y', '缩放级别 z']);
        var x = a[0], y = a[1], z = a[2];
        var b = tileBounds(x, y, z), c = tileCenter(x, y, z);
        return '经纬度范围：西 ' + fx(b.west, 6) + '°，东 ' + fx(b.east, 6) + '°，南 ' + fx(b.south, 6) + '°，北 ' + fx(b.north, 6) + '°；中心：经度 ' + fx(c.lon, 6) + '°，纬度 ' + fx(c.lat, 6) + '°';
      }
    });

  add('terrain-tile-pixel', 'geo', '瓦片像素转经纬度',
    '瓦片像素坐标转经纬度：输入瓦片列号 x、行号 y、缩放级别 z（0–22 级）、瓦片内像素列 px、像素行 py（自左上角起，0 起算）与瓦片边长（px，整数 1–4096），返回经度与纬度（°）',
    '843,388,10,128,128,256', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片列号 x', '瓦片行号 y', '缩放级别 z', '像素列 px', '像素行 py', '瓦片边长']);
        var x = a[0], y = a[1], z = a[2], px = a[3], py = a[4];
        var n = checkTile(x, y, z);
        var ext = integer(a[5], '瓦片边长', 1, 4096);
        if (!(px >= 0 && px <= ext)) fail('像素列 px 须在 0 到 ' + ext + ' 之间');
        if (!(py >= 0 && py <= ext)) fail('像素行 py 须在 0 到 ' + ext + ' 之间');
        var world = n * ext;
        var gx = x * ext + px, gy = y * ext + py;
        var lon = gx / world * 360 - 180;
        var lat = normToLat(gy / world);
        return '经纬度：经度 ' + fx(lon, 6) + '°，纬度 ' + fx(lat, 6) + '°';
      }
    });

  add('terrain-tile-resolution', 'geo', '瓦片地面分辨率',
    'Web Mercator 瓦片地面分辨率：输入纬度（°）与缩放级别 z（0–22 级），按 256 px 瓦片返回地面分辨率（m/px）与瓦片地面宽度（m）',
    '39.9042,10', {
      '计算': function (s) {
        var a = fixed(s, ['纬度', '缩放级别']);
        var lat = checkTileLat(a[0], '纬度'), n = zoomBase(a[1]);
        var res = 2 * Math.PI * WEB_R_M / (256 * n) * Math.cos(lat * D2R);
        return '地面分辨率：' + fx(res, 3) + ' m/px，瓦片地面宽度：' + fx(res * 256, 2) + ' m（256 px 瓦片）';
      }
    });

  add('terrain-tile-scale', 'geo', '瓦片比例尺分母',
    '瓦片地图比例尺分母：输入纬度（°）、缩放级别 z（0–22 级）与屏幕分辨率（dpi，10–1200），按 256 px 瓦片返回地面分辨率（m/px）与比例尺 1:N',
    '39.9042,10,96', {
      '计算': function (s) {
        var a = fixed(s, ['纬度', '缩放级别', '屏幕分辨率 dpi']);
        var lat = checkTileLat(a[0], '纬度'), n = zoomBase(a[1]);
        if (!(a[2] >= 10 && a[2] <= 1200)) fail('屏幕分辨率须在 10 到 1200 dpi 之间');
        var res = 2 * Math.PI * WEB_R_M / (256 * n) * Math.cos(lat * D2R);
        var denom = res * a[2] / 0.0254;
        return '地面分辨率：' + fx(res, 3) + ' m/px，比例尺：1:' + Math.round(denom) + '（' + gn(a[2]) + ' dpi）';
      }
    });

  add('terrain-tile-count', 'geo', '区域瓦片数量',
    '区域瓦片数量：输入缩放级别 z（0–22 级）、最小经度、最小纬度、最大经度、最大纬度（°），统计覆盖该经纬度范围（含边界所在瓦片）的 XYZ 瓦片数（个）',
    '4,116.0,39.5,117.0,40.5', {
      '计算': function (s) {
        var a = fixed(s, ['缩放级别 z', '最小经度', '最小纬度', '最大经度', '最大纬度']);
        var n = zoomBase(a[0]);
        var w = checkLon(a[1], '最小经度'), s0 = checkTileLat(a[2], '最小纬度');
        var e = checkLon(a[3], '最大经度'), n0 = checkTileLat(a[4], '最大纬度');
        if (!(e > w)) fail('最大经度必须大于最小经度');
        if (!(n0 > s0)) fail('最大纬度必须大于最小纬度');
        var x0 = Math.max(0, Math.min(n - 1, Math.floor(lonToNorm(w) * n)));
        var x1 = Math.max(0, Math.min(n - 1, Math.floor(lonToNorm(e) * n - 1e-12)));
        if (e >= 180) x1 = n - 1;
        var y0 = Math.max(0, Math.min(n - 1, Math.floor(latToNorm(n0) * n - 1e-12)));
        var y1 = Math.max(0, Math.min(n - 1, Math.floor(latToNorm(s0) * n + 1e-12)));
        var total = (x1 - x0 + 1) * (y1 - y0 + 1);
        return '瓦片列号范围：x=' + x0 + '–' + x1 + '（' + (x1 - x0 + 1) + ' 列），行号范围：y=' + y0 + '–' + y1 + '（' + (y1 - y0 + 1) + ' 行），瓦片总数：' + total + ' 个（z=' + a[0] + '）';
      }
    });

  add('terrain-tile-fitzoom', 'geo', '范围适配缩放级别',
    '范围适配缩放级别：输入最小经度、最小纬度、最大经度、最大纬度（°）、视口宽与高（px）以及瓦片边长（px，整数 1–4096），求能完整容纳该范围的最高 Web Mercator 缩放级别（0–22 级）',
    '116.0,39.5,117.0,40.5,800,600,256', {
      '计算': function (s) {
        var a = fixed(s, ['最小经度', '最小纬度', '最大经度', '最大纬度', '视口宽', '视口高', '瓦片边长']);
        var w = checkLon(a[0], '最小经度'), s0 = checkTileLat(a[1], '最小纬度');
        var e = checkLon(a[2], '最大经度'), n0 = checkTileLat(a[3], '最大纬度');
        if (!(e > w)) fail('最大经度必须大于最小经度');
        if (!(n0 > s0)) fail('最大纬度必须大于最小纬度');
        var vw = pos(a[4], '视口宽'), vh = pos(a[5], '视口高');
        var ts = integer(a[6], '瓦片边长', 1, 4096);
        var dx = lonToNorm(e) - lonToNorm(w), dy = latToNorm(s0) - latToNorm(n0);
        var best = -1, bw = 0, bh = 0;
        for (var z = 0; z <= 22; z++) {
          var n = Math.pow(2, z);
          var pw = dx * n * ts, ph = dy * n * ts;
          if (pw <= vw + 1e-9 && ph <= vh + 1e-9) { best = z; bw = pw; bh = ph; }
        }
        if (best < 0) {
          var w0 = dx * ts, h0 = dy * ts;
          return '无法完整容纳：z=0 时约需 ' + Math.ceil(w0) + '×' + Math.ceil(h0) + ' px，超过视口 ' + gn(vw) + '×' + gn(vh) + ' px';
        }
        return '适配缩放级别：z=' + best + '（范围约 ' + Math.ceil(bw) + '×' + Math.ceil(bh) + ' px，视口 ' + gn(vw) + '×' + gn(vh) + ' px）';
      }
    });

  add('terrain-tile-area', 'geo', '瓦片地面面积',
    '瓦片地面面积：输入瓦片列号 x、行号 y 与缩放级别 z（0–22 级），按球面近似计算该瓦片覆盖的地表面积（km²）',
    '843,388,10', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片列号 x', '瓦片行号 y', '缩放级别 z']);
        var b = tileBounds(a[0], a[1], a[2]);
        var dLon = (b.east - b.west) * D2R;
        var dSin = Math.sin(b.north * D2R) - Math.sin(b.south * D2R);
        var area = EARTH_R_KM * EARTH_R_KM * Math.abs(dLon * dSin);
        return '瓦片面积：约 ' + fx(area, 2) + ' km²（z=' + a[2] + '，x=' + a[0] + '，y=' + a[1] + '）';
      }
    });

  add('terrain-tile-distance', 'geo', '瓦片中心距',
    '瓦片中心距：输入两幅 XYZ 瓦片的列号 x1、行号 y1、列号 x2、行号 y2 与缩放级别 z（0–22 级），返回两瓦片中心经纬度（°）与球面中心距（km）',
    '843,388,844,388,10', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片 1 列号', '瓦片 1 行号', '瓦片 2 列号', '瓦片 2 行号', '缩放级别 z']);
        var z = a[4], c1 = tileCenter(a[0], a[1], z), c2 = tileCenter(a[2], a[3], z);
        var d = havKm(c1.lat, c1.lon, c2.lat, c2.lon);
        return '中心点1：经度 ' + fx(c1.lon, 6) + '°，纬度 ' + fx(c1.lat, 6) + '°；中心点2：经度 ' + fx(c2.lon, 6) + '°，纬度 ' + fx(c2.lat, 6) + '°；中心距：' + fx(d, 3) + ' km';
      }
    });

  add('terrain-quadkey', 'geo', '四叉树键',
    'Bing Maps 四叉树键：输入瓦片列号 x、行号 y 与缩放级别 z（1–30 级），返回由 0–3 数字组成的四叉树键（长度 z 位）',
    '3,5,3', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片列号 x', '瓦片行号 y', '缩放级别 z']);
        var z = integer(a[2], '缩放级别', 1, 30);
        var n = Math.pow(2, z), x = integer(a[0], '瓦片列号 x', 0, n - 1), y = integer(a[1], '瓦片行号 y', 0, n - 1);
        var key = '';
        for (var i = z; i >= 1; i--) {
          var p = Math.pow(2, i - 1);
          var digit = (Math.floor(x / p) % 2) + 2 * (Math.floor(y / p) % 2);
          key += String(digit);
        }
        return '四叉树键：' + key + '（z=' + z + '，x=' + x + '，y=' + y + '）';
      }
    });

  add('terrain-tile-pyramid', 'geo', '瓦片金字塔总量',
    '全球瓦片金字塔总量：输入起始缩放级别与结束缩放级别（0–22 级，起始≤结束），返回各级瓦片数（个）与累计总数（个）',
    '0,3', {
      '计算': function (s) {
        var a = fixed(s, ['起始缩放级别', '结束缩放级别']);
        var z0 = integer(a[0], '起始缩放级别', 0, 22), z1 = integer(a[1], '结束缩放级别', 0, 22);
        if (z0 > z1) fail('起始缩放级别不能大于结束缩放级别');
        var parts = [], total = 0;
        for (var z = z0; z <= z1; z++) {
          var n = Math.pow(4, z);
          total += n;
          parts.push(z + ' 级 ' + n + ' 个');
        }
        if (!Number.isSafeInteger(total)) fail('瓦片总数超出可精确表示范围');
        return '各级瓦片数：' + parts.join('，') + '；累计总数：' + total + ' 个';
      }
    });

  add('terrain-tile-neighbors', 'geo', '瓦片八邻域',
    '瓦片八邻域：输入 XYZ 瓦片列号 x、行号 y 与缩放级别 z（0–22 级），列出不越出世界范围的相邻瓦片方向与有效邻接数（个）',
    '2,2,3', {
      '计算': function (s) {
        var a = fixed(s, ['瓦片列号 x', '瓦片行号 y', '缩放级别 z']);
        var x = a[0], y = a[1], z = a[2], n = checkTile(x, y, z);
        var defs = [
          ['西北', -1, -1], ['北', 0, -1], ['东北', 1, -1], ['西', -1, 0],
          ['东', 1, 0], ['西南', -1, 1], ['南', 0, 1], ['东南', 1, 1]
        ];
        var valid = [];
        defs.forEach(function (d) {
          var nx = x + d[1], ny = y + d[2];
          if (nx >= 0 && nx < n && ny >= 0 && ny < n) valid.push(d[0]);
        });
        return '有效邻接瓦片：' + valid.length + ' 个' + (valid.length ? '（' + valid.join('、') + '）' : '（无）');
      }
    });

  /* ---------- Node 自测：示例、边界与非法输入 ---------- */
  if (tests) runSelfTests(tests);

  function runSelfTests(list) {
    var pass = 0, failCount = 0;
    var CH = /[\u4e00-\u9fff]/;
    function ok(cond, msg) {
      if (cond) { pass++; console.log('OK   ' + msg); }
      else { failCount++; console.log('FAIL ' + msg); }
    }
    function fnOf(id) {
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].actions['计算'];
      return null;
    }
    function expect(id, input, want) {
      var fn = fnOf(id);
      if (!fn) { ok(false, '未注册 ' + id); return; }
      try {
        var out = fn(input);
        if (typeof out !== 'string' || !out.trim() || /NaN|Infinity|undefined/.test(out)) {
          ok(false, id + ' 输出无效：' + out); return;
        }
        ok(out === want, id + ' 输出正确' + (out === want ? '' : '（实际：' + out + '，期望：' + want + '）'));
      } catch (e) { ok(false, id + ' 意外报错：' + e.message); }
    }
    function match(id, input, re) {
      var fn = fnOf(id);
      if (!fn) { ok(false, '未注册 ' + id); return; }
      try {
        var out = fn(input);
        ok(typeof out === 'string' && out.trim() && !/NaN|Infinity|undefined/.test(out) && re.test(out), id + ' 匹配 ' + re + '（' + out + '）');
      } catch (e) { ok(false, id + ' 意外报错：' + e.message); }
    }
    function bad(id, input, note) {
      var fn = fnOf(id);
      if (!fn) { ok(false, '未注册 ' + id); return; }
      try {
        var out = fn(input);
        ok(false, id + ' 应报错（' + (note || '非法输入') + '）却输出：' + out);
      } catch (e) {
        ok(e instanceof Error && CH.test(e.message), id + ' 已拦截' + (note ? '（' + note + '）' : '') + '：' + e.message);
      }
    }

    ok(list.length === 40, '工具数量为 40（实际 ' + list.length + '）');
    var ids = {}, names = {};
    list.forEach(function (t) {
      ok(/^terrain-[a-z0-9-]+$/.test(t.id) && t.cat === 'geo', '命名/分类：' + t.id + ' / ' + t.cat);
      ok(!ids[t.id] && !names[t.name], 'id 与名称唯一：' + t.id + ' / ' + t.name);
      ids[t.id] = 1; names[t.name] = 1;
      ok(typeof t.desc === 'string' && t.desc.length > 8 && CH.test(t.desc), '中文说明：' + t.id);
      ok(typeof t.sample === 'string' && t.sample.trim().length > 0, '示例非空：' + t.id);
      ok(t.actions && typeof t.actions['计算'] === 'function' && Object.keys(t.actions).length === 1, '仅含计算动作：' + t.id);
    });

    // 示例的精确期望（覆盖 40 项）
    var sampleCases = [
      ['terrain-cell-area', '30,30', '像元面积：900 m²（0.09 ha，0.0009 km²）'],
      ['terrain-cell-center', '500000,4000000,30,100,120,2,3', '第 2 行第 3 列像元中心：x=500075 m，y=3999955 m'],
      ['terrain-xy-cell', '500000,4000000,30,100,120,500075,3999955', '所在像元：第 2 行第 3 列；像元中心 x=500075 m，y=3999955 m'],
      ['terrain-geotransform', '500000,4000000,30,0,0,-30,10,20', '像元坐标：x=500300 m，y=3999400 m'],
      ['terrain-raster-size', '0,0,1000,500,30', '列数：34，行数：17，像元总数：578 个'],
      ['terrain-raster-pyramid', '1000,700,3', '0 级：1000×700；1 级：500×350；2 级：250×175；3 级：125×88；像元总数：929750 个'],
      ['terrain-clip-window', '0,0,900,600,30,50,40,400,300', '裁切窗口：13 列 × 9 行（117 个像元），新左上角 x=30 m，y=300 m'],
      ['terrain-focal-mode', '1,1,2,2,3,2,1,2,3', '众数值：2（出现 4/9 次）'],
      ['terrain-reclass', '12.5,10,20,1', '重分类结果：1 类（12.5 属于 [10, 20)）'],
      ['terrain-stretch', '25,0,100', '拉伸值：64 / 255（归一化 0.25）'],
      ['terrain-ndvi', '0.6,0.2', 'NDVI = 0.5000（0–255 拉伸值 191）'],
      ['terrain-nodata-fill', '100,-9999,120,110,-9999,130,90,140,-9999', '填补值：115 m（有效邻域 6 个）'],
      ['terrain-raster-cost', '1,3,1\n2,1,4\n5,1,1', '最小累计成本：6；路径经过 5 个像元'],
      ['terrain-fill-sinks', '10\n5,5,5\n5,1,5\n5,5,5', '填平像元：1 个，最大填深：4 m，蓄水量：400 m³'],
      ['terrain-d8-flow', '100,100,80,100,100,100,100,100,70,10', '流向：东南（D8=2），坡降 212.13%'],
      ['terrain-flow-accum', '2,2,10\n9,9,9\n9,1,9\n9,9,9', '目标像元汇流累积量：9 个像元，汇水面积：900 m²，最终出口：第 2 行第 2 列'],
      ['terrain-slope', '100,101,102,100,101,102,100,101,102,10', '坡度：5.71°（10%）'],
      ['terrain-aspect', '100,101,102,100,101,102,100,101,102,10', '坡向：270.00°（西）'],
      ['terrain-hillshade', '100,100,100,100,100,100,100,100,100,10,315,45,1', '光照度：0.7071，山体阴影灰度：180 / 255'],
      ['terrain-tpi', '110,105,108,107,100,104,106,102,103', 'TPI：-5.63 m（中心高程 100 m，邻域均值 105.63 m）'],
      ['terrain-tri', '110,105,108,107,100,104,106,102,103', 'TRI：5.63 m（中心与八邻域平均绝对高差）'],
      ['terrain-roughness', '110,105,108,107,100,104,106,102,103', '粗糙度：10 m（3×3 窗口最高 110 m，最低 100 m）'],
      ['terrain-curvature', '100,90,100,90,100,90,100,90,100,10', '曲率：-0.4 1/m（凸起）'],
      ['terrain-twi', '10000,10,15', 'TWI = 8.2247（比汇水面积 1000 m）'],
      ['terrain-contour-count', '105,345,50', '等高线条数：4 条（150 m 至 300 m，等高距 50 m）'],
      ['terrain-line-of-sight', '100,1.6,120,2,1000,300,108,600,112', '不通视：最严重遮挡位于水平距 300 m 处，地面高出视线 0.280 m'],
      ['terrain-cut-fill', '10\n10,12\n8,7\n5,5', '填方量：200 m³，挖方量：100 m³，净方量：+100 m³（填方正、挖方负）'],
      ['terrain-threshold-area', '100,10\n90,100,110\n100,80,120\n95,105,99', '达标像元：5 个，面积：500 m²（0.0005 km²），占栅格 55.56%'],
      ['terrain-lonlat-tile', '116.4074,39.9042,10', 'XYZ 瓦片：x=843，y=388，z=10'],
      ['terrain-tile-lonlat', '843,388,10', '经纬度范围：西 116.367188°，东 116.718750°，南 39.639538°，北 39.909736°；中心：经度 116.542969°，纬度 39.774769°'],
      ['terrain-tile-pixel', '843,388,10,128,128,256', '经纬度：经度 116.542969°，纬度 39.774769°'],
      ['terrain-tile-resolution', '39.9042,10', '地面分辨率：117.272 m/px，瓦片地面宽度：30021.75 m（256 px 瓦片）'],
      ['terrain-tile-scale', '39.9042,10,96', '地面分辨率：117.272 m/px，比例尺：1:443234（96 dpi）'],
      ['terrain-tile-count', '4,116.0,39.5,117.0,40.5', '瓦片列号范围：x=13–13（1 列），行号范围：y=6–6（1 行），瓦片总数：1 个（z=4）'],
      ['terrain-tile-fitzoom', '116.0,39.5,117.0,40.5,800,600,256', '适配缩放级别：z=9（范围约 365×476 px，视口 800×600 px）'],
      ['terrain-tile-area', '843,388,10', '瓦片面积：约 902.69 km²（z=10，x=843，y=388）'],
      ['terrain-tile-distance', '843,388,844,388,10', '中心点1：经度 116.542969°，纬度 39.774769°；中心点2：经度 116.894531°，纬度 39.774769°；中心距：30.045 km'],
      ['terrain-quadkey', '3,5,3', '四叉树键：213（z=3，x=3，y=5）'],
      ['terrain-tile-pyramid', '0,3', '各级瓦片数：0 级 1 个，1 级 4 个，2 级 16 个，3 级 64 个；累计总数：85 个'],
      ['terrain-tile-neighbors', '2,2,3', '有效邻接瓦片：8 个（西北、北、东北、西、东、西南、南、东南）']
    ];
    sampleCases.forEach(function (c) { expect(c[0], c[1], c[2]); });
    // 注册示例必须与测试输入一致
    sampleCases.forEach(function (c) {
      var t = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === c[0]) t = list[i];
      ok(!!t && String(t.sample) === c[1], c[0] + ' 注册示例一致');
    });

    // 边界与正常分支
    expect('terrain-cell-area', '1000,1000', '像元面积：1000000 m²（100 ha，1 km²）');
    expect('terrain-cell-center', '0,0,10,1,1,1,1', '第 1 行第 1 列像元中心：x=5 m，y=-5 m');
    expect('terrain-xy-cell', '0,0,10,2,2,0,0', '所在像元：第 1 行第 1 列；像元中心 x=5 m，y=-5 m');
    expect('terrain-geotransform', '0,0,10,0,0,-10,0,0', '像元坐标：x=0 m，y=0 m');
    expect('terrain-raster-size', '0,0,900,600,30', '列数：30，行数：20，像元总数：600 个');
    expect('terrain-raster-pyramid', '1,1,1', '0 级：1×1；1 级：1×1；像元总数：2 个');
    expect('terrain-clip-window', '0,0,900,600,30,-100,-100,1000,700', '裁切窗口：30 列 × 20 行（600 个像元），新左上角 x=0 m，y=600 m');
    expect('terrain-focal-mode', '3,3,1,2,2,2,1,1,1', '众数值：1（出现 4/9 次）');
    expect('terrain-reclass', '20,10,20,2', '不重分类：20 不在 [10, 20) 内');
    expect('terrain-stretch', '-5,0,100', '拉伸值：0 / 255（归一化 0）');
    expect('terrain-stretch', '150,0,100', '拉伸值：255 / 255（归一化 1）');
    expect('terrain-ndvi', '0.2,0.6', 'NDVI = -0.5000（0–255 拉伸值 64）');

    // 精确边界
    bad('terrain-ndvi', '0,0', '反射率和为 0');
    bad('terrain-cell-area', '0,30', '零宽度');
    bad('terrain-cell-area', '30,-1', '负高度');
    bad('terrain-cell-center', '0,0,10,2,2,0,1', '行号从 1 起');
    bad('terrain-cell-center', '0,0,10,2,2,3,1', '行号越界');
    bad('terrain-cell-center', '0,0,10,2,2,1.5,1', '行号非整数');
    bad('terrain-xy-cell', '0,0,10,2,2,20,0', 'x 等于东边界，位于范围外');
    bad('terrain-xy-cell', '0,0,10,2,2,0,-20', 'y 等于南边界，位于范围外');
    bad('terrain-geotransform', '0,0,1,2,2,4,0,0', '仿射矩阵奇异');
    bad('terrain-geotransform', '0,0,1,0,0,1,-1,0', '列号为负');
    bad('terrain-raster-size', '0,0,0,10,30', 'xmax 不大于 xmin');
    bad('terrain-raster-size', '0,10,10,0,30', 'ymax 不大于 ymin');
    bad('terrain-raster-size', '0,0,10,10,0', '像元边长为 0');
    bad('terrain-raster-pyramid', '10,10,0', '层级数越界');
    bad('terrain-raster-pyramid', '10,10,21', '层级数越界');
    bad('terrain-clip-window', '0,0,100,100,10,200,200,300,300', '裁切范围不相交');
    bad('terrain-clip-window', '0,0,100,100,10,50,50,50,80', '裁切宽度为 0');
    bad('terrain-focal-mode', '1,2,3', '数量不足');
    bad('terrain-focal-mode', '1,2,3,4,5,6,7,8,x', '非数字');
    bad('terrain-reclass', '5,10,10,1', '区间上限等于下限');
    bad('terrain-reclass', '5,0,10,1.5', '类别号非整数');
    bad('terrain-reclass', '5,0,10,256', '类别号越界');
    bad('terrain-stretch', '5,10,10', '最大值等于最小值');
    bad('terrain-nodata-fill', '100,100,120,110,100,130,90,140,-9999', '中心不是 NoData');
    bad('terrain-nodata-fill', '100,-9999,120,110,100,130,90,140,-9999', '中心不是 NoData');
    bad('terrain-nodata-fill', '-9999,-9999,-9999,-9999,-9999,-9999,-9999,-9999,-9999', '无有效邻域');
    bad('terrain-raster-cost', '1,2\n3', '列数不一致');
    bad('terrain-raster-cost', '1,-2\n3,4', '负成本');
    bad('terrain-raster-cost', '1', '栅格不足 2 行');
    bad('terrain-fill-sinks', '10\n5,5', '栅格不足 2 行');
    bad('terrain-fill-sinks', '0\n5,5,5\n5,1,5\n5,5,5', '边长为 0');
    bad('terrain-fill-sinks', '10\n5,5,5\n5,abc,5\n5,5,5', '非数字');
    expect('terrain-d8-flow', '100,100,100,100,100,100,100,100,100,10', '洼地或无出流（D8 流向未定义）');
    bad('terrain-d8-flow', '100,100,80,100,100,100,100,100,70,0', '边长为 0');
    bad('terrain-d8-flow', '1,2,3', '数量不足');
    bad('terrain-flow-accum', '4,2,10\n9,9,9\n9,1,9\n9,9,9', '目标行越界');
    bad('terrain-flow-accum', '2,2,10\n9,9,9\n9,1,9\n9,9', '列数不一致');
    bad('terrain-slope', '100,101,102,100,101,102,100,101,102,0', '边长为 0');
    bad('terrain-slope', '100,101,102,100,101,102,100,101,102', '数量不足');
    expect('terrain-aspect', '100,100,100,100,100,100,100,100,100,10', '坡向：平坦（无下坡方向）');
    bad('terrain-aspect', '100,101,102,100,101,102,100,101,102', '数量不足');
    bad('terrain-hillshade', '100,100,100,100,100,100,100,100,100,10,315,91,1', '太阳高度角越界');
    bad('terrain-hillshade', '100,100,100,100,100,100,100,100,100,10,361,45,1', '太阳方位角越界');
    bad('terrain-hillshade', '100,100,100,100,100,100,100,100,100,10,315,45,0', '夸张系数为 0');
    bad('terrain-tpi', '1,2,3,4,5,6,7,8,99999', '高程越界');
    bad('terrain-tri', '1,2,3,4,5,6,7,8', '数量不足');
    bad('terrain-roughness', '1,2,3,4,5,6,7,8,9,10', '数量过多');
    bad('terrain-curvature', '100,90,100,90,100,90,100,90,100,-10', '负边长');
    expect('terrain-curvature', '100,100,100,100,100,100,100,100,100,10', '曲率：0 1/m（平坦）');
    bad('terrain-twi', '10000,10,0', '坡度端点');
    bad('terrain-twi', '10000,10,90', '坡度端点');
    bad('terrain-twi', '-1,10,15', '汇水面积为负');
    expect('terrain-contour-count', '105,120,50', '等高线条数：0 条（105 m 至 120 m 内无 50 m 整倍数等高线）');
    expect('terrain-contour-count', '100,300,50', '等高线条数：5 条（100 m 至 300 m，等高距 50 m）');
    bad('terrain-contour-count', '300,100,50', '最低高于最高');
    bad('terrain-contour-count', '0,100,0', '等高距为 0');
    expect('terrain-line-of-sight', '100,1.6,120,2,1000,300,105,600,112', '通视：最小净空 1.840 m（水平距离 1000 m）');
    expect('terrain-line-of-sight', '100,1.6,120,2,1000', '通视：无中间障碍点（水平距离 1000 m）');
    bad('terrain-line-of-sight', '100,1.6,120,2,1000,1200,110', '中间点距离超出目标');
    bad('terrain-line-of-sight', '100,1.6,120,2,1000,300', '中间点未成对');
    bad('terrain-line-of-sight', '100,-1,120,2,1000', '视高为负');
    expect('terrain-cut-fill', '10\n10,10', '填方量：0 m³，挖方量：0 m³，净方量：0 m³（填方正、挖方负）');
    expect('terrain-cut-fill', '10\n10,9', '填方量：0 m³，挖方量：100 m³，净方量：-100 m³（填方正、挖方负）');
    bad('terrain-cut-fill', '10\n10', '每行需要两个值');
    bad('terrain-cut-fill', '10\n10,abc', '非数字');
    expect('terrain-threshold-area', '200,10\n90,100,110\n100,80,120', '达标像元：0 个，面积：0 m²（0 km²），占栅格 0.00%');
    bad('terrain-threshold-area', '100,10\n90,100', '栅格不足 2 行');
    bad('terrain-threshold-area', '100,0\n90,100\n100,110', '边长为 0');
    bad('terrain-lonlat-tile', '116.4,86,10', '纬度超出 Web Mercator 范围');
    bad('terrain-lonlat-tile', '181,39,10', '经度越界');
    bad('terrain-lonlat-tile', '116.4,39,23', '缩放级别越界');
    expect('terrain-lonlat-tile', '180,0,0', 'XYZ 瓦片：x=0，y=0，z=0');
    bad('terrain-tile-lonlat', '8,0,3', '瓦片列号越界');
    bad('terrain-tile-lonlat', '0,-1,3', '瓦片行号为负');
    bad('terrain-tile-lonlat', '0,0,2.5', '缩放级别非整数');
    bad('terrain-tile-pixel', '843,388,10,257,0,256', '像素列越界');
    bad('terrain-tile-pixel', '843,388,10,0,0,0', '瓦片边长越界');
    expect('terrain-tile-pixel', '0,0,0,0,0,256', '经纬度：经度 -180.000000°，纬度 85.051129°');
    bad('terrain-tile-resolution', '39.9,10.5', '缩放级别非整数');
    bad('terrain-tile-resolution', '86,10', '纬度越界');
    bad('terrain-tile-scale', '39.9,10,5', 'dpi 越界');
    bad('terrain-tile-scale', '39.9,10,1201', 'dpi 越界');
    expect('terrain-tile-scale', '0,0,96', '地面分辨率：156543.034 m/px，比例尺：1:591658711（96 dpi）');
    expect('terrain-tile-count', '0,-180,-85.0511287798066,180,85.0511287798066', '瓦片列号范围：x=0–0（1 列），行号范围：y=0–0（1 行），瓦片总数：1 个（z=0）');
    bad('terrain-tile-count', '4,117,39,116,40', '经度最小值大于最大值');
    bad('terrain-tile-count', '4,116,40,117,39', '纬度最小值大于最大值');
    bad('terrain-tile-count', '23,116,39,117,40', '缩放级别越界');
    // 极小视口下 z=0 也无法容纳；200×200 视口应返回可行的最高级别
    bad('terrain-tile-fitzoom', '116.0,39.5,117.0,40.5,800,600,0', '瓦片边长为 0');
    bad('terrain-tile-fitzoom', '116.0,39.5,117.0,40.5,0,600,256', '视口宽为 0');
    expect('terrain-tile-fitzoom', '116.0,39.5,117.0,40.5,200,200,256', '适配缩放级别：z=7（范围约 92×119 px，视口 200×200 px）');
    expect('terrain-tile-fitzoom', '116.0,39.5,117.0,40.5,1,1,4096', '无法完整容纳：z=0 时约需 12×15 px，超过视口 1×1 px');

    expect('terrain-tile-area', '0,0,0', '瓦片面积：约 508164394.25 km²（z=0，x=0，y=0）');
    bad('terrain-tile-area', '2,2,1', '瓦片号越界');
    expect('terrain-tile-distance', '0,0,0,0,0', '中心点1：经度 0.000000°，纬度 0.000000°；中心点2：经度 0.000000°，纬度 0.000000°；中心距：0.000 km');
    bad('terrain-tile-distance', '0,0,4,0,2', '瓦片 2 列号越界');
    bad('terrain-quadkey', '0,0,0', '缩放级别低于 1');
    bad('terrain-quadkey', '4,0,2', '列号越界');
    expect('terrain-quadkey', '0,0,1', '四叉树键：0（z=1，x=0，y=0）');
    expect('terrain-tile-pyramid', '2,2', '各级瓦片数：2 级 16 个；累计总数：16 个');
    bad('terrain-tile-pyramid', '3,2', '起始级别大于结束级别');
    bad('terrain-tile-pyramid', '0,23', '结束级别越界');
    expect('terrain-tile-neighbors', '0,0,0', '有效邻接瓦片：0 个（无）');
    expect('terrain-tile-neighbors', '0,0,1', '有效邻接瓦片：3 个（东、南、东南）');
    bad('terrain-tile-neighbors', '2,0,1', '列号越界');
    bad('terrain-tile-neighbors', '0,0,-1', '缩放级别为负');

    // 通用非法输入：空字符串与非数字均须报中文错误
    list.forEach(function (t) {
      bad(t.id, '', '空输入');
      bad(t.id, 'abc', '非数字文本');
    });

    console.log('\n自测完成：' + pass + ' 通过，' + failCount + ' 失败');
    if (failCount) process.exitCode = 1;
  }
})();
