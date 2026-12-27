/* tracks.js — GPS 轨迹点、里程与路线统计（40 项，cat=geo，id=tracks-*）
 * 浏览器经典脚本 IIFE，沿用全局 add(id, cat, name, desc, sample, actions)。
 * 纬度、经度为十进制度（°），高程 m，时间 s；非法输入抛出中文错误。
 * 自测：node tracks.js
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
  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数，无法注册轨迹工具');

  /* ---------- 通用校验、格式化与解析（报错均为中文） ---------- */
  var EARTH_R_KM = 6371.0088;
  var EARTH_R_M = 6371008.8;
  var D2R = Math.PI / 180;
  var R2D = 180 / Math.PI;
  var DEG_M = EARTH_R_M * D2R;
  var MAX_POINTS = 2000;
  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  var FIELD_LABEL = { lat: '纬度', lon: '经度', ele: '高程', t: '时间' };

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
    if (!NUM_RE.test(t)) fail(label + '不是有效数字' + (t ? '：' + (t.length > 20 ? t.slice(0, 20) + '…' : t) : '（空值）'));
    var v = Number(t);
    if (!Number.isFinite(v)) fail(label + '超出可计算范围');
    return v;
  }

  function pos(v, label) { if (!(v > 0)) fail(label + '必须大于 0'); return v; }
  function nonneg(v, label) { if (!(v >= 0)) fail(label + '不能为负数'); return v; }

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

  function checkLat(v, label) {
    if (!(v >= -90 && v <= 90)) fail(label + '须在 -90° 到 90° 之间');
    return v;
  }

  function checkLon(v, label) {
    if (!(v >= -180 && v <= 180)) fail(label + '须在 -180° 到 180° 之间');
    return v;
  }

  function checkEle(v, label) {
    if (!(v >= -12000 && v <= 12000)) fail(label + '须在 -12000 m 到 12000 m 之间');
    return v;
  }

  function checkTime(v, label) {
    if (!(v >= 0 && v <= 1e12)) fail(label + '须为 0–1e12 s 之间的非负数');
    return v;
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function clock(sec) {
    var t = Math.round(sec);
    if (!Number.isFinite(t) || t < 0) fail('时长无效');
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return String(h).padStart(2, '0') + ':' + pad2(m) + ':' + pad2(s);
  }

  function pace(secPerKm) {
    if (!(secPerKm >= 0) || !Number.isFinite(secPerKm)) fail('配速无效');
    var t = Math.round(secPerKm);
    var m = Math.floor(t / 60), s = t % 60;
    return pad2(m) + ':' + pad2(s);
  }

  function parseTrack(input, spec, label) {
    var s = txt(input, label || '轨迹');
    var lines = s.split('\n').map(function (x) { return x.trim(); });
    if (lines.some(function (x) { return !x; })) fail('轨迹数据中不能有空行');
    if (lines.length < 2) fail('至少需要 2 个轨迹点');
    if (lines.length > MAX_POINTS) fail('轨迹点数量不能超过 ' + MAX_POINTS + ' 个');
    var pts = [];
    for (var i = 0; i < lines.length; i++) {
      var parts = lines[i].split(/[\s,，]+/);
      if (parts.length !== spec.length) {
        var names = spec.map(function (k) { return FIELD_LABEL[k]; });
        fail('第 ' + (i + 1) + ' 行需要 ' + spec.length + ' 个字段（' + names.join('、') + '），实际 ' + parts.length + ' 个');
      }
      var p = {};
      for (var j = 0; j < spec.length; j++) {
        var key = spec[j], v = num(parts[j], '第 ' + (i + 1) + ' 行' + FIELD_LABEL[key]);
        var who = '第 ' + (i + 1) + ' 个点' + FIELD_LABEL[key];
        if (key === 'lat') checkLat(v, who);
        else if (key === 'lon') checkLon(v, who);
        else if (key === 'ele') checkEle(v, who);
        else if (key === 't') {
          checkTime(v, who);
          if (pts.length && v <= pts[pts.length - 1].t) fail('第 ' + (i + 1) + ' 个点的时间必须大于前一个点（单位 s）');
        }
        p[key] = v;
      }
      pts.push(p);
    }
    return pts;
  }

  function parseElevations(input) {
    var parts = txt(input, '高程序列').split(/[\s,，]+/);
    if (parts.length < 2) fail('至少需要 2 个高程值（m）');
    if (parts.length > MAX_POINTS) fail('高程值数量不能超过 ' + MAX_POINTS + ' 个');
    return parts.map(function (p, i) { return checkEle(num(p, '第 ' + (i + 1) + ' 个高程'), '第 ' + (i + 1) + ' 个高程'); });
  }

  function firstLineRest(input, firstLabels, spec) {
    var s = txt(input);
    var lines = s.split('\n');
    if (lines.length < 3) fail('首行参数之后至少需要 2 个轨迹点');
    var head = lines[0].trim();
    if (!head) fail('首行参数不能为空');
    var hp = head.split(/[\s,，]+/);
    if (hp.length !== firstLabels.length) fail('首行需要 ' + firstLabels.length + ' 个数值（' + firstLabels.join('、') + '）');
    var vals = hp.map(function (p, i) { return num(p, firstLabels[i]); });
    var pts = parseTrack(lines.slice(1).join('\n'), spec, '轨迹');
    return { head: vals, pts: pts };
  }

  function parseTwoRoutes(input) {
    var s = txt(input);
    var groups = s.split(/\n[ \t]*\n+/);
    if (groups.length !== 2) fail('请用空行分隔两条路线（仅支持 2 条路线）');
    if (groups.some(function (g) { return !g.trim(); })) fail('两条路线均不能为空');
    return [parseTrack(groups[0], ['lat', 'lon'], '路线 1'), parseTrack(groups[1], ['lat', 'lon'], '路线 2')];
  }

  /* ---------- 球面与局部投影辅助 ---------- */
  function havKm(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * D2R, p2 = lat2 * D2R;
    var dp = (lat2 - lat1) * D2R, dl = (lon2 - lon1) * D2R;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    a = Math.min(1, Math.max(0, a));
    return EARTH_R_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function bearing(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * D2R, p2 = lat2 * D2R, dl = (lon2 - lon1) * D2R;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    var b = Math.atan2(y, x) * R2D;
    b = (b % 360 + 360) % 360;
    if (Math.abs(b - 360) < 1e-12 || Math.abs(b) < 1e-12) b = 0;
    return b;
  }

  function segKm(pts, i) { return havKm(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon); }

  function cumulative(pts) {
    var out = [0];
    for (var i = 1; i < pts.length; i++) out.push(out[i - 1] + segKm(pts, i - 1));
    return out;
  }

  function totalKm(pts) {
    var sum = 0;
    for (var i = 0; i < pts.length - 1; i++) sum += segKm(pts, i);
    return sum;
  }

  function meanLatLon(pts) {
    var la = 0, lo = 0;
    pts.forEach(function (p) { la += p.lat; lo += p.lon; });
    return { lat: la / pts.length, lon: lo / pts.length };
  }

  function localXY(pts, lat0, lon0) {
    if (lat0 == null || lon0 == null) {
      var c = meanLatLon(pts);
      lat0 = c.lat; lon0 = c.lon;
    }
    if (Math.abs(lat0) > 89.5) fail('轨迹过于靠近极点，局部平面近似不适用（纬度绝对值须小于 89.5°）');
    var kx = DEG_M * Math.cos(lat0 * D2R), ky = DEG_M;
    return pts.map(function (p) { return { x: (p.lon - lon0) * kx, y: (p.lat - lat0) * ky }; });
  }

  function projectSeg(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 === 0) return { t: 0, x: ax, y: ay, d2: (px - ax) * (px - ax) + (py - ay) * (py - ay) };
    var t = ((px - ax) * dx + (py - ay) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    var qx = ax + t * dx, qy = ay + t * dy;
    return { t: t, x: qx, y: qy, d2: (px - qx) * (px - qx) + (py - qy) * (py - qy) };
  }

  function normTurn(diff) {
    var r = ((diff + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(r + 180) < 1e-12) r = 180;
    return r;
  }

  // WGS84 Vincenty 反算，返回 km
  function vincentyKm(lat1, lon1, lat2, lon2) {
    if (lat1 === lat2 && lon1 === lon2) return 0;
    var a = 6378137, f = 1 / 298.257223563, b = (1 - f) * a;
    var U1 = Math.atan((1 - f) * Math.tan(lat1 * D2R));
    var U2 = Math.atan((1 - f) * Math.tan(lat2 * D2R));
    var L = (lon2 - lon1) * D2R;
    var lam = L, lamPrev, sinSigma, cosSigma, sigma, sinAlpha, cosSqAlpha, cos2SigmaM, C, i, converged = false;
    for (i = 0; i < 200; i++) {
      sinSigma = Math.sqrt(Math.pow(Math.cos(U2) * Math.sin(lam), 2) + Math.pow(Math.cos(U1) * Math.sin(U2) - Math.sin(U1) * Math.cos(U2) * Math.cos(lam), 2));
      if (sinSigma === 0) return 0;
      cosSigma = Math.sin(U1) * Math.sin(U2) + Math.cos(U1) * Math.cos(U2) * Math.cos(lam);
      sigma = Math.atan2(sinSigma, cosSigma);
      sinAlpha = Math.cos(U1) * Math.cos(U2) * Math.sin(lam) / sinSigma;
      cosSqAlpha = 1 - sinAlpha * sinAlpha;
      cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - 2 * Math.sin(U1) * Math.sin(U2) / cosSqAlpha : 0;
      C = f / 16 * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
      lamPrev = lam;
      lam = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
      if (Math.abs(lam - lamPrev) < 1e-12) { converged = true; break; }
    }
    if (!converged) fail('两点接近对跖点，Vincenty 椭球距离未收敛');
    var uSq = cosSqAlpha * (a * a - b * b) / (b * b);
    var A = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
    var B = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
    var deltaSigma = B * sinSigma * (cos2SigmaM + B / 4 * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - B / 6 * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
    return b * A * (sigma - deltaSigma) / 1000;
  }

  function geohashEncode(lat, lon, precision) {
    var latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
    var alphabet = '0123456789bcdefghjkmnpqrstuvwxyz';
    var out = '', ch = 0, bit = 0, even = true;
    while (out.length < precision) {
      var mid;
      if (even) {
        mid = (lonMin + lonMax) / 2;
        if (lon >= mid) { ch = (ch << 1) | 1; lonMin = mid; } else { ch = ch << 1; lonMax = mid; }
      } else {
        mid = (latMin + latMax) / 2;
        if (lat >= mid) { ch = (ch << 1) | 1; latMin = mid; } else { ch = ch << 1; latMax = mid; }
      }
      even = !even;
      bit++;
      if (bit === 5) { out += alphabet.charAt(ch); ch = 0; bit = 0; }
    }
    return out;
  }

  function utmInfo(lat, lon) {
    if (!(lat >= -80 && lat <= 84)) fail('纬度须在 -80° 到 84° 之间（UTM 适用范围）');
    var zone = Math.floor((lon + 180) / 6) + 1;
    if (zone > 60) zone = 60;
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
    if (lat >= 72 && lat <= 84) {
      if (lon >= 0 && lon < 9) zone = 31;
      else if (lon >= 9 && lon < 21) zone = 33;
      else if (lon >= 21 && lon < 33) zone = 35;
      else if (lon >= 33 && lon < 42) zone = 37;
    }
    var bands = 'CDEFGHJKLMNPQRSTUVWXX';
    var idx = Math.min(19, Math.floor((lat + 80) / 8));
    return { zone: zone, band: bands.charAt(idx), lon0: zone * 6 - 183, hemi: lat >= 0 ? '北半球' : '南半球' };
  }

  function eastNorth(points) {
    var sum = 0;
    for (var i = 0; i < points.length; i++) {
      var a = points[i], b = points[(i + 1) % points.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return sum;
  }

  /* ================= 一、轨迹里程、时间与速度 ================= */

  add('tracks-haversine-length', 'geo', '轨迹球面里程',
    '输入轨迹点（每行：纬度°、经度°，至少 2 个点），按球面 Haversine 公式累加相邻点距离，返回总里程（km）',
    '30,120\n30,120.01\n30,120.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        return '球面总里程：' + fx(totalKm(pts), 3) + ' km（' + pts.length + ' 个点，' + (pts.length - 1) + ' 段）';
      }
    });

  add('tracks-vincenty-length', 'geo', '轨迹椭球里程',
    '输入轨迹点（每行：纬度°、经度°，至少 2 个点），按 WGS84 椭球 Vincenty 反算逐段累加，返回椭球总里程（km）',
    '0,0\n0,1', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹'), sum = 0;
        for (var i = 0; i < pts.length - 1; i++) {
          var d = vincentyKm(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon);
          sum += d;
        }
        return '椭球总里程：' + fx(sum, 3) + ' km（WGS84，' + pts.length + ' 个点，' + (pts.length - 1) + ' 段）';
      }
    });

  add('tracks-3d-length', 'geo', '三维轨迹里程',
    '输入轨迹点（每行：纬度°、经度°、高程 m，至少 2 个点），逐段计算三维长度 √(水平距离²+高差²)，返回水平里程（km）、三维里程（km）与高差贡献（km）',
    '30,120,100\n30,120.01,160', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 'ele'], '轨迹');
        var h2 = 0, d3 = 0;
        for (var i = 0; i < pts.length - 1; i++) {
          var h = segKm(pts, i) * 1000, dz = pts[i + 1].ele - pts[i].ele;
          h2 += h; d3 += Math.sqrt(h * h + dz * dz);
        }
        var hk = h2 / 1000, dk = d3 / 1000;
        return '水平里程：' + fx(hk, 3) + ' km，三维里程：' + fx(dk, 3) + ' km，垂直高差贡献：' + fx(dk - hk, 3) + ' km（' + (pts.length - 1) + ' 段）';
      }
    });

  add('tracks-duration', 'geo', '轨迹时间跨度',
    '输入带时间的轨迹点（每行：纬度°、经度°、时间 s，时间严格递增且至少 2 个点），返回总时长（s）与时分秒（HH:MM:SS）',
    '30,120,0\n30,120.01,90\n30,120.02,150', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 't'], '轨迹');
        var dur = pts[pts.length - 1].t - pts[0].t;
        return '总时长：' + gn(dur, 12) + ' s（' + clock(dur) + '），起止时刻 ' + gn(pts[0].t, 12) + ' s 至 ' + gn(pts[pts.length - 1].t, 12) + ' s';
      }
    });

  add('tracks-speed-stats', 'geo', '轨迹速度统计',
    '输入带时间的轨迹点（每行：纬度°、经度°、时间 s，至少 2 个点），返回全程平均速度、分段最高/最低速度与分段速度中位数（km/h）',
    '30,120,0\n30,120.01,60\n30,120.02,150\n30,120.03,180', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 't'], '轨迹');
        var dists = [], dts = [], speeds = [];
        for (var i = 0; i < pts.length - 1; i++) {
          var d = segKm(pts, i), dt = pts[i + 1].t - pts[i].t;
          dists.push(d); dts.push(dt); speeds.push(d / (dt / 3600));
        }
        var totalD = dists.reduce(function (a, b) { return a + b; }, 0);
        var totalT = dts.reduce(function (a, b) { return a + b; }, 0);
        var maxI = 0, minI = 0;
        for (var j = 1; j < speeds.length; j++) {
          if (speeds[j] > speeds[maxI]) maxI = j;
          if (speeds[j] < speeds[minI]) minI = j;
        }
        var sorted = speeds.slice().sort(function (a, b) { return a - b; });
        var n = sorted.length;
        var med = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
        return '全程均速：' + fx(totalD / (totalT / 3600), 2) + ' km/h，分段最高：' + fx(speeds[maxI], 2) + ' km/h（第 ' + (maxI + 1) + ' 段），分段最低：' + fx(speeds[minI], 2) + ' km/h，分段速度中位数：' + fx(med, 2) + ' km/h';
      }
    });

  add('tracks-moving-time', 'geo', '运动时间与停留',
    '首行为速度阈值（km/h，0–200，大于 0），其后输入带时间的轨迹点（每行：纬度°、经度°、时间 s）；分段速度不低于阈值为运动段，返回运动时间（s）、停留时间（s）、运动里程（km）与运动均速（km/h）',
    '5\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', {
      '计算': function (s) {
        var r = firstLineRest(s, ['速度阈值 km/h'], ['lat', 'lon', 't']);
        var th = r.head[0];
        if (!(th > 0 && th <= 200)) fail('速度阈值须大于 0 且不超过 200 km/h');
        var pts = r.pts, mvT = 0, stT = 0, mvD = 0;
        for (var i = 0; i < pts.length - 1; i++) {
          var dt = pts[i + 1].t - pts[i].t, d = segKm(pts, i), v = d / (dt / 3600);
          if (v >= th) { mvT += dt; mvD += d; } else stT += dt;
        }
        if (!(mvT > 0)) return '运动时间：0 s（00:00:00），停留时间：' + gn(stT, 12) + ' s（' + clock(stT) + '），运动里程：0 km，运动均速：无（全部为停留段）';
        return '运动时间：' + gn(mvT, 12) + ' s（' + clock(mvT) + '），停留时间：' + gn(stT, 12) + ' s（' + clock(stT) + '），运动里程：' + fx(mvD, 3) + ' km，运动均速：' + fx(mvD / (mvT / 3600), 2) + ' km/h';
      }
    });

  add('tracks-acceleration', 'geo', '轨迹加减速统计',
    '输入带时间的轨迹点（每行：纬度°、经度°、时间 s，至少 3 个点），由相邻分段速度差除以两段时间均值求各段加速度（m/s²），返回最大加速度、最大减速度与平均绝对加速度（m/s²）',
    '30,120,0\n30,120.01,30\n30,120.025,60\n30,120.03,120', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 't'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个带时间的轨迹点');
        var v = [], dt = [];
        for (var i = 0; i < pts.length - 1; i++) {
          var d = segKm(pts, i) * 1000, dti = pts[i + 1].t - pts[i].t;
          v.push(d / dti); dt.push(dti);
        }
        var acc = [];
        for (var j = 1; j < v.length; j++) acc.push((v[j] - v[j - 1]) / ((dt[j] + dt[j - 1]) / 2));
        var maxA = acc[0], minA = acc[0], sumAbs = 0;
        acc.forEach(function (a) { if (a > maxA) maxA = a; if (a < minA) minA = a; sumAbs += Math.abs(a); });
        return '最大加速度：' + fx(maxA, 3) + ' m/s²，最大减速度：' + fx(minA, 3) + ' m/s²，平均绝对加速度：' + fx(sumAbs / acc.length, 3) + ' m/s²（' + acc.length + ' 个加速度区间）';
      }
    });

  add('tracks-time-gap', 'geo', '采样间隔统计',
    '输入带时间的轨迹点（每行：纬度°、经度°、时间 s，至少 2 个点），返回平均、最短、最长采样间隔（s）及等效采样频率（Hz）',
    '30,120,0\n30,120.01,20\n30,120.02,65\n30,120.03,75', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 't'], '轨迹');
        var gaps = [];
        for (var i = 0; i < pts.length - 1; i++) gaps.push(pts[i + 1].t - pts[i].t);
        var sum = gaps.reduce(function (a, b) { return a + b; }, 0), mean = sum / gaps.length;
        var minI = 0, maxI = 0;
        for (var j = 1; j < gaps.length; j++) {
          if (gaps[j] < gaps[minI]) minI = j;
          if (gaps[j] > gaps[maxI]) maxI = j;
        }
        return '平均采样间隔：' + fx(mean, 2) + ' s（约 ' + fx(1 / mean, 3) + ' Hz），最短：' + gn(gaps[minI], 12) + ' s（第 ' + (minI + 1) + ' 段），最长：' + gn(gaps[maxI], 12) + ' s（第 ' + (maxI + 1) + ' 段），共 ' + gaps.length + ' 段间隔';
      }
    });

  /* ================= 二、轨迹空间形态与高程 ================= */

  add('tracks-bbox', 'geo', '轨迹经纬度范围',
    '输入轨迹点（每行：纬度°、经度°），返回纬度与经度最小/最大值（°）、南北与东西跨度（km）及范围对角线（km）',
    '30,120\n30.02,120.03\n29.99,120.01', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var minLat = pts[0].lat, maxLat = pts[0].lat, minLon = pts[0].lon, maxLon = pts[0].lon;
        pts.forEach(function (p) {
          if (p.lat < minLat) minLat = p.lat; if (p.lat > maxLat) maxLat = p.lat;
          if (p.lon < minLon) minLon = p.lon; if (p.lon > maxLon) maxLon = p.lon;
        });
        var midLat = (minLat + maxLat) / 2;
        var ns = EARTH_R_KM * (maxLat - minLat) * D2R;
        var ew = EARTH_R_KM * Math.cos(midLat * D2R) * (maxLon - minLon) * D2R;
        var diag = Math.hypot(ns, ew);
        return '纬度范围：' + fx(minLat, 4) + '° ~ ' + fx(maxLat, 4) + '°（南北跨度 ' + fx(ns, 3) + ' km），经度范围：' + fx(minLon, 4) + '° ~ ' + fx(maxLon, 4) + '°（东西跨度 ' + fx(ew, 3) + ' km），对角线：' + fx(diag, 3) + ' km';
      }
    });

  add('tracks-centroid', 'geo', '轨迹球面质心',
    '输入轨迹点（每行：纬度°、经度°），将各点视为单位球面向量求平均方向，返回球面质心经纬度（°）与距质心最远点的距离（km）',
    '0,0\n0,0.01\n0.01,0\n0.01,0.01', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var x = 0, y = 0, z = 0;
        pts.forEach(function (p) {
          var la = p.lat * D2R, lo = p.lon * D2R;
          x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la);
        });
        var norm = Math.hypot(x, y, z);
        if (norm < 1e-12) fail('轨迹点使球面质心无定义（点分布接近正对跖）');
        var clat = Math.atan2(z, Math.hypot(x, y)) * R2D, clon = Math.atan2(y, x) * R2D;
        var far = 0, farI = 0;
        pts.forEach(function (p, i) {
          var d = havKm(clat, clon, p.lat, p.lon);
          if (d > far) { far = d; farI = i; }
        });
        return '球面质心：纬度 ' + fx(clat, 6) + '°，经度 ' + fx(clon, 6) + '°；距质心最远点：' + fx(far, 3) + ' km（第 ' + (farI + 1) + ' 个点）';
      }
    });

  add('tracks-loop-closure', 'geo', '轨迹闭环误差',
    '输入轨迹点（每行：纬度°、经度°），返回起点与终点间球面距离（km）、轨迹总里程（km）及闭环误差占比（%）',
    '30,120\n30,120.01\n30,120.02\n30,120.01\n30,120', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var total = totalKm(pts);
        if (!(total > 0)) fail('轨迹总里程为 0，无法计算闭环误差');
        var gap = havKm(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon);
        return '闭环误差（起终点距离）：' + fx(gap, 3) + ' km，占轨迹总里程 ' + fx(gap / total * 100, 2) + '%；轨迹总里程：' + fx(total, 3) + ' km';
      }
    });

  add('tracks-sinuosity', 'geo', '路线弯曲系数',
    '输入轨迹点（每行：纬度°、经度°），返回轨迹总里程与起终点直线距离之比（无量纲）、轨迹里程（km）、直线距离（km）与多绕行距离（km）',
    '30,120\n30.01,120.01\n30,120.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var total = totalKm(pts), direct = havKm(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon);
        if (!(direct > 1e-9)) fail('起终点重合或过近，直线距离为 0，无法计算弯曲系数');
        return '弯曲系数：' + fx(total / direct, 3) + '（轨迹里程 ' + fx(total, 3) + ' km ÷ 直线距离 ' + fx(direct, 3) + ' km），多绕行 ' + fx(total - direct, 3) + ' km';
      }
    });

  add('tracks-elevation-stats', 'geo', '高程统计',
    '每行输入一个高程（m，至少 2 个值），返回最低、最高、平均高程（m）与高差（m）及首次出现位置（第几个点）',
    '100\n120\n90\n110', {
      '计算': function (s) {
        var a = parseElevations(s);
        var mn = a[0], mx = a[0], minI = 0, maxI = 0, sum = 0;
        a.forEach(function (v, i) { sum += v; if (v < mn) { mn = v; minI = i; } if (v > mx) { mx = v; maxI = i; } });
        return '最低：' + gn(mn, 10) + ' m（第 ' + (minI + 1) + ' 个点），最高：' + gn(mx, 10) + ' m（第 ' + (maxI + 1) + ' 个点），平均：' + fx(sum / a.length, 2) + ' m，高差：' + gn(mx - mn, 10) + ' m';
      }
    });

  add('tracks-grade-stats', 'geo', '轨迹坡度统计',
    '输入轨迹点（每行：纬度°、经度°、高程 m，至少 2 个点），按水平球面距离计算各段坡度（%），返回最大上坡、最大下坡与全程净坡度（%）',
    '30,120,100\n30,120.01,106\n30,120.02,102', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 'ele'], '轨迹');
        var totalH = 0, maxUp = null, maxDown = null;
        for (var i = 0; i < pts.length - 1; i++) {
          var h = segKm(pts, i), de = pts[i + 1].ele - pts[i].ele;
          if (h * 1000 < 1e-6) fail('第 ' + (i + 1) + ' 段水平距离为 0，坡度无定义');
          var grade = de / (h * 1000) * 100;
          totalH += h;
          if (grade > 0 && (maxUp === null || grade > maxUp.g)) maxUp = { g: grade, i: i + 1 };
          if (grade < 0 && (maxDown === null || grade < maxDown.g)) maxDown = { g: grade, i: i + 1 };
        }
        var net = (pts[pts.length - 1].ele - pts[0].ele) / (totalH * 1000) * 100;
        var upTxt = maxUp ? '+' + fx(maxUp.g, 2) + '%（第 ' + maxUp.i + ' 段）' : '无（0%）';
        var downTxt = maxDown ? fx(maxDown.g, 2) + '%（第 ' + maxDown.i + ' 段）' : '无（0%）';
        return '最大上坡坡度：' + upTxt + '，最大下坡坡度：' + downTxt + '，全程净坡度：' + signed(net, 2) + '%';
      }
    });

  add('tracks-sustained-climb', 'geo', '最长连续升降段',
    '输入轨迹点（每行：纬度°、经度°、高程 m，至少 2 个点），按相邻高差符号划分连续段（单段高差绝对值须大于 0.01 m，平路中断），返回最长连续爬升与下降段的水平里程（km）、高差（m）及起止段号',
    '30,120,100\n30,120.01,103\n30,120.02,105\n30,120.03,104\n30,120.04,108', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 'ele'], '轨迹');
        var bestUp = null, bestDown = null, curUp = null, curDown = null;
        function closeUp() { if (curUp && (!bestUp || curUp.km > bestUp.km)) bestUp = curUp; curUp = null; }
        function closeDown() { if (curDown && (!bestDown || curDown.km > bestDown.km)) bestDown = curDown; curDown = null; }
        for (var i = 0; i < pts.length - 1; i++) {
          var h = segKm(pts, i), de = pts[i + 1].ele - pts[i].ele;
          if (de > 0.01) {
            closeDown();
            if (!curUp) curUp = { km: 0, de: 0, a: i + 1, b: i + 1 };
            curUp.km += h; curUp.de += de; curUp.b = i + 1;
          } else if (de < -0.01) {
            closeUp();
            if (!curDown) curDown = { km: 0, de: 0, a: i + 1, b: i + 1 };
            curDown.km += h; curDown.de += de; curDown.b = i + 1;
          } else { closeUp(); closeDown(); }
        }
        closeUp(); closeDown();
        function range(r) { return r.a === r.b ? '第 ' + r.a + ' 段' : '第 ' + r.a + '–' + r.b + ' 段'; }
        var upTxt = bestUp ? fx(bestUp.km, 3) + ' km（高差 +' + fx(bestUp.de, 2) + ' m，' + range(bestUp) + '）' : '无连续爬升段（0 km）';
        var downTxt = bestDown ? fx(bestDown.km, 3) + ' km（高差 ' + fx(bestDown.de, 2) + ' m，' + range(bestDown) + '）' : '无连续下降段（0 km）';
        return '最长连续爬升：' + upTxt + '；最长连续下降：' + downTxt;
      }
    });

  add('tracks-elevation-deadband', 'geo', '高程去抖累计升降',
    '首行为高程变化阈值（m，0–1000），其后每行一个高程（m，至少 2 个值）；以滞回方式忽略小于阈值的波动，变化超过阈值才更新参考高程，返回累计爬升与累计下降（m）',
    '2\n100\n101\n104\n102\n99\n100', {
      '计算': function (s) {
        var r = firstLineRest(s, ['高程阈值 m'], ['ele']);
        var th = r.head[0];
        if (!(th >= 0 && th <= 1000)) fail('高程阈值须在 0 m 到 1000 m 之间');
        var e = r.pts.map(function (p) { return p.ele; });
        var ref = e[0], up = 0, down = 0;
        for (var i = 1; i < e.length; i++) {
          if (e[i] > ref + th) { up += e[i] - ref; ref = e[i]; }
          else if (e[i] < ref - th) { down += ref - e[i]; ref = e[i]; }
        }
        return '去抖后累计爬升：' + gn(up, 10) + ' m，累计下降：' + gn(down, 10) + ' m（阈值 ' + gn(th, 10) + ' m，' + e.length + ' 个高程点）';
      }
    });

  /* ================= 三、方向、转角与定位编码 ================= */

  add('tracks-direction-share', 'geo', '行进方向分布',
    '输入轨迹点（每行：纬度°、经度°），按相邻点初始方位角把非零长度轨迹段分入北、东北、东、东南、南、西南、西、西北八方向，返回各方向段数与占比（%）及主导方向',
    '0,0\n0,0.01\n0.01,0.01\n0.01,0.02\n0,0.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
        var counts = [0, 0, 0, 0, 0, 0, 0, 0], valid = 0;
        for (var i = 0; i < pts.length - 1; i++) {
          if (segKm(pts, i) < 1e-9) continue;
          var b = bearing(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon);
          counts[Math.floor((b + 22.5) / 45) % 8]++;
          valid++;
        }
        if (!valid) fail('所有轨迹段长度均为 0，无法统计方向');
        var best = 0;
        for (var j = 1; j < 8; j++) if (counts[j] > counts[best]) best = j;
        var detail = names.map(function (n, k) { return n + ' ' + counts[k] + ' 段'; }).join('、');
        return '各方向段数：' + detail + '；主导方向：' + names[best] + '（' + counts[best] + ' 段，' + fx(counts[best] / valid * 100, 2) + '%）';
      }
    });

  add('tracks-turn-stats', 'geo', '轨迹转角统计',
    '输入轨迹点（每行：纬度°、经度°、至少 3 个点且相邻点不重合），逐段求相邻航向的有符号转角（左转为正，右转为负，单位 °），返回累计绝对转角、最大转角（°）及左右转/直行次数',
    '0,0\n0,0.01\n0.01,0.01\n0.01,0.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个轨迹点');
        var bs = [];
        for (var i = 0; i < pts.length - 1; i++) {
          if (segKm(pts, i) < 1e-9) fail('第 ' + (i + 1) + ' 个点与第 ' + (i + 2) + ' 个点重合，无法计算航向');
          bs.push(bearing(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon));
        }
        var sum = 0, maxAbs = -1, maxI = 0, left = 0, right = 0, straight = 0;
        for (var j = 1; j < bs.length; j++) {
          var t = normTurn(bs[j] - bs[j - 1]), a = Math.abs(t);
          sum += a;
          if (a > maxAbs) { maxAbs = a; maxI = j; }
          if (a < 1e-9) straight++; else if (t > 0) left++; else right++;
        }
        return '累计绝对转角：' + fx(sum, 2) + '°；最大转角：' + fx(maxAbs, 2) + '°（第 ' + (maxI + 1) + ' 段后）；左转 ' + left + ' 次，右转 ' + right + ' 次，直行 ' + straight + ' 次';
      }
    });

  add('tracks-geohash', 'geo', 'GeoHash 编码',
    '输入经度°、纬度°（-180–180、-90–90）与精度位数（1–12 位整数），按 GeoHash base32 规则返回定位编码（字符串）',
    '116.4074,39.9042,8', {
      '计算': function (s) {
        var a = fixed(s, ['经度', '纬度', '精度位数']);
        var lon = checkLon(a[0], '经度'), lat = checkLat(a[1], '纬度');
        var prec = integer(a[2], '精度位数', 1, 12);
        return 'GeoHash 编码：' + geohashEncode(lat, lon, prec) + '（经度 ' + gn(lon) + '°，纬度 ' + gn(lat) + '°，' + prec + ' 位）';
      }
    });

  add('tracks-utm-zone', 'geo', 'UTM 带号与经度带',
    '输入纬度°、经度°，按 UTM 规则（含挪威与斯瓦尔巴特例外）返回带号（1–60 带）、纬度带字母、南/北半球与中央经线（°）',
    '39.9042,116.4074', {
      '计算': function (s) {
        var a = fixed(s, ['纬度', '经度']);
        var lat = a[0], lon = checkLon(a[1], '经度');
        if (!(lat >= -80 && lat <= 84)) fail('纬度须在 -80° 到 84° 之间（UTM 适用范围）');
        var u = utmInfo(lat, lon);
        return 'UTM 带号：' + u.zone + ' 带（纬度带 ' + u.band + '，' + u.hemi + '），中央经线：' + u.lon0 + '°';
      }
    });

  add('tracks-maidenhead', 'geo', '梅登黑德定位器',
    '输入纬度°、经度°，按 Maidenhead 网格规则返回 6 位定位器（前 2 位字段、中 2 位方格、后 2 位子方格，共 6 个字母）',
    '39.9042,116.4074', {
      '计算': function (s) {
        var a = fixed(s, ['纬度', '经度']);
        var lat = checkLat(a[0], '纬度'), lon = checkLon(a[1], '经度');
        var eps = 1e-9;
        var lonC = Math.min(180 - eps, Math.max(-180, lon)) + 180;
        var latC = Math.min(90 - eps, Math.max(-90, lat)) + 90;
        var F = 'ABCDEFGHIJKLMNOPQR', S = 'ABCDEFGHIJKLMNOPQRSTUVWX';
        var fLon = Math.floor(lonC / 20); lonC -= fLon * 20;
        var fLat = Math.floor(latC / 10); latC -= fLat * 10;
        var sLon = Math.floor(lonC / 2); lonC -= sLon * 2;
        var sLat = Math.floor(latC); latC -= sLat;
        var ssLon = Math.floor(lonC / (2 / 24));
        var ssLat = Math.floor(latC / (1 / 24));
        ssLon = Math.min(23, ssLon); ssLat = Math.min(23, ssLat);
        var loc = F.charAt(fLon) + F.charAt(fLat) + S.charAt(sLon) + S.charAt(sLat) + S.charAt(ssLon) + S.charAt(ssLat);
        return '梅登黑德定位器：' + loc + '（纬度 ' + gn(lat) + '°，经度 ' + gn(lon) + '°）';
      }
    });

  add('tracks-route-area', 'geo', '轨迹围合面积',
    '输入轨迹点（每行：纬度°、经度°，至少 3 个点，首尾自动闭合），在局部等距圆柱投影后用鞋带公式计算围合面积（km²，适用于小范围轨迹）',
    '0,0\n0,0.01\n0.01,0.01\n0.01,0', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个轨迹点');
        var xy = localXY(pts), twice = eastNorth(xy);
        var area = Math.abs(twice) / 2 / 1e6;
        if (!(area > 1e-9)) fail('轨迹围合面积接近 0，请检查点是否共线或重合');
        return '轨迹围合面积：' + fx(area, 4) + ' km²（局部等距圆柱投影，' + pts.length + ' 个点自动闭合）';
      }
    });

  add('tracks-self-intersection', 'geo', '轨迹自相交检测',
    '输入轨迹点（每行：纬度°、经度°，至少 4 个点），在局部等距圆柱投影中检测非相邻轨迹段是否相交（含端点接触），返回自相交处数与相交段号（第几段）',
    '0,0\n1,1\n0,1\n1,0', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 4) fail('至少需要 4 个轨迹点才能检测非相邻线段相交');
        var xy = localXY(pts), n = xy.length, hits = [];
        function cross(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
        function on(a, b, p) {
          return Math.min(a.x, b.x) - 1e-9 <= p.x && p.x <= Math.max(a.x, b.x) + 1e-9 &&
                 Math.min(a.y, b.y) - 1e-9 <= p.y && p.y <= Math.max(a.y, b.y) + 1e-9;
        }
        function inter(a, b, c, d) {
          var c1 = cross(a, b, c), c2 = cross(a, b, d), c3 = cross(c, d, a), c4 = cross(c, d, b);
          var e = 1e-9;
          if (((c1 > e && c2 < -e) || (c1 < -e && c2 > e)) && ((c3 > e && c4 < -e) || (c3 < -e && c4 > e))) return true;
          if (Math.abs(c1) <= e && on(a, b, c)) return true;
          if (Math.abs(c2) <= e && on(a, b, d)) return true;
          if (Math.abs(c3) <= e && on(c, d, a)) return true;
          if (Math.abs(c4) <= e && on(c, d, b)) return true;
          return false;
        }
        for (var i = 0; i < n - 1; i++) {
          for (var j = i + 2; j < n - 1; j++) {
            if (inter(xy[i], xy[i + 1], xy[j], xy[j + 1])) hits.push([i + 1, j + 1]);
          }
        }
        if (!hits.length) return '未检测到自相交（共 ' + (n - 1) + ' 段）';
        var list = hits.slice(0, 8).map(function (h) { return '第 ' + h[0] + ' 段与第 ' + h[1] + ' 段'; }).join('、');
        return '自相交 ' + hits.length + ' 处：' + list + (hits.length > 8 ? ' 等' : '') + '（共 ' + (n - 1) + ' 段）';
      }
    });

  add('tracks-nearest-route', 'geo', '路线最近点与进度',
    '首行为查询点纬度°与经度°，其后为路线点（每行：纬度°、经度°，至少 2 个点）；在局部等距圆柱投影中求查询点到路线各段的最短投影，返回最近段号、距离（m）、最近点经纬度（°）与沿线进度（km、%）',
    '0.002,0.005\n0,0\n0,0.01\n0,0.02', {
      '计算': function (s) {
        var r = firstLineRest(s, ['查询纬度', '查询经度'], ['lat', 'lon']);
        var qlat = r.head[0], qlon = r.head[1];
        checkLat(qlat, '查询纬度'); checkLon(qlon, '查询经度');
        var pts = r.pts, xyRoute = localXY(pts, qlat, qlon);
        var cum = cumulative(pts), best = null;
        for (var i = 0; i < xyRoute.length - 1; i++) {
          var pr = projectSeg(0, 0, xyRoute[i].x, xyRoute[i].y, xyRoute[i + 1].x, xyRoute[i + 1].y);
          if (best === null || pr.d2 < best.d2) {
            best = { i: i, t: pr.t, x: pr.x, y: pr.y, d2: pr.d2 };
          }
        }
        if (!best || !(cum[cum.length - 1] > 0)) fail('路线总里程为 0，无法计算最近点');
        var kx = DEG_M * Math.cos(qlat * D2R);
        var nlat = qlat + best.y / DEG_M, nlon = qlon + best.x / kx;
        var along = cum[best.i] + best.t * segKm(pts, best.i);
        var total = cum[cum.length - 1];
        return '最近点位于第 ' + (best.i + 1) + ' 段，距路线 ' + fx(Math.sqrt(best.d2), 2) + ' m；最近点坐标：纬度 ' + fx(nlat, 6) + '°，经度 ' + fx(nlon, 6) + '°；沿线进度：' + fx(along, 3) + ' km / 总长 ' + fx(total, 3) + ' km（' + fx(along / total * 100, 2) + '%）';
      }
    });

  add('tracks-line-deviation', 'geo', '路线直线偏差',
    '输入轨迹点（每行：纬度°、经度°，至少 3 个点），在局部等距圆柱投影中计算各中间点到首尾连线的最大垂直偏离（m、第几个点）、首尾直线长度（km）与偏离比（%）',
    '0,0\n0.002,0.005\n0,0.01', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个轨迹点');
        var xy = localXY(pts), n = xy.length, a = xy[0], b = xy[n - 1];
        var chord = Math.hypot(b.x - a.x, b.y - a.y);
        if (!(chord > 1e-6)) fail('轨迹起终点重合，无法计算相对首尾连线的偏差');
        var maxD = -1, maxI = -1, maxT = 0;
        for (var i = 1; i < n - 1; i++) {
          var pr = projectSeg(xy[i].x, xy[i].y, a.x, a.y, b.x, b.y);
          var d = Math.sqrt(pr.d2);
          if (d > maxD) { maxD = d; maxI = i; maxT = pr.t; }
        }
        if (maxI < 0) return '最大偏离直线：0 m（无中间点），路线直线长度：' + fx(chord / 1000, 3) + ' km，偏离比：0%';
        return '最大偏离直线：' + fx(maxD, 2) + ' m（第 ' + (maxI + 1) + ' 个点），路线直线长度：' + fx(chord / 1000, 3) + ' km，偏离比：' + fx(maxD / chord * 100, 2) + '%';
      }
    });

  add('tracks-point-gaps', 'geo', '轨迹点间距统计',
    '输入轨迹点（每行：纬度°、经度°，至少 2 个点），返回相邻点球面间距的平均值、最短值、最长值（km，标注段号）与总里程（km）',
    '0,0\n0,0.01\n0,0.03\n0,0.035', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var g = [], total = 0;
        for (var i = 0; i < pts.length - 1; i++) { var d = segKm(pts, i); g.push(d); total += d; }
        var sum = total, minI = 0, maxI = 0;
        for (var j = 1; j < g.length; j++) { if (g[j] < g[minI]) minI = j; if (g[j] > g[maxI]) maxI = j; }
        return '平均点间距：' + fx(sum / g.length, 3) + ' km，最短：' + fx(g[minI], 3) + ' km（第 ' + (minI + 1) + ' 段），最长：' + fx(g[maxI], 3) + ' km（第 ' + (maxI + 1) + ' 段），总里程：' + fx(total, 3) + ' km';
      }
    });

  add('tracks-jitter', 'geo', '轨迹局部摆动指数',
    '输入轨迹点（每行：纬度°、经度°，至少 3 个点），在局部等距圆柱投影中计算每个中间点到相邻两点连线的垂直距离（m），返回平均与最大局部摆动（m，标注点号）',
    '0,0\n0.001,0.01\n0,0.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个轨迹点');
        var xy = localXY(pts), sum = 0, maxD = -1, maxI = 0, count = 0;
        for (var i = 1; i < xy.length - 1; i++) {
          var a = xy[i - 1], p = xy[i], b = xy[i + 1];
          var pr = projectSeg(p.x, p.y, a.x, a.y, b.x, b.y);
          var d = Math.sqrt(pr.d2);
          sum += d; count++;
          if (d > maxD) { maxD = d; maxI = i; }
        }
        return '平均局部摆动：' + fx(sum / count, 2) + ' m，最大局部摆动：' + fx(maxD, 2) + ' m（第 ' + (maxI + 1) + ' 个点，共 ' + count + ' 个中间点）';
      }
    });

  /* ================= 四、分段、停留与插值 ================= */

  add('tracks-split-table', 'geo', '等距分段配速表',
    '首行为分段数（1–50 整数），其后输入带时间的轨迹点（每行：纬度°、经度°、时间 s）；按总里程等分为若干段并线性插值分段时间，输出每段里程（km）、用时（s）与配速（min/km）',
    '2\n0,0,0\n0,0.01,60\n0,0.02,150', {
      '计算': function (s) {
        var r = firstLineRest(s, ['分段数'], ['lat', 'lon', 't']);
        var N = integer(r.head[0], '分段数', 1, 50), pts = r.pts;
        var dist = [0], time = [0];
        for (var i = 1; i < pts.length; i++) {
          dist.push(dist[i - 1] + segKm(pts, i - 1));
          time.push(pts[i].t - pts[0].t);
        }
        var totalD = dist[dist.length - 1], totalT = time[time.length - 1];
        if (!(totalD > 0)) fail('轨迹总里程为 0，无法分段');
        var rows = ['分段\t里程 km\t用时 s\t配速 min/km'];
        var prevD = 0, prevT = 0, seg = 0;
        for (var k = 1; k <= N; k++) {
          var target = totalD * k / N, cumT;
          if (k === N) cumT = totalT;
          else {
            while (seg < pts.length - 2 && dist[seg + 1] < target - 1e-12) seg++;
            var len = dist[seg + 1] - dist[seg];
            var frac = len > 0 ? (target - dist[seg]) / len : 0;
            cumT = time[seg] + frac * (time[seg + 1] - time[seg]);
          }
          var sd = target - prevD, st = cumT - prevT;
          rows.push(k + '\t' + fx(sd, 3) + '\t' + fx(st, 1) + '\t' + pace(st / sd));
          prevD = target; prevT = cumT;
        }
        return '总里程：' + fx(totalD, 3) + ' km；总用时：' + fx(totalT, 1) + ' s；等分为 ' + N + ' 段：\n' + rows.join('\n');
      }
    });

  add('tracks-stop-segments', 'geo', '停留段统计',
    '首行为速度阈值（km/h，大于 0 且不超过 200），其后输入带时间的轨迹点（每行：纬度°、经度°、时间 s）；分段速度低于阈值记为停留并合并连续停留段，返回停留段数、累计停留时间（s）、累计停留里程（km）与最长停留段（s、起止时刻 s）',
    '5\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', {
      '计算': function (s) {
        var r = firstLineRest(s, ['速度阈值 km/h'], ['lat', 'lon', 't']);
        var th = r.head[0];
        if (!(th > 0 && th <= 200)) fail('速度阈值须大于 0 且不超过 200 km/h');
        var pts = r.pts, runs = [], cur = null;
        for (var i = 0; i < pts.length - 1; i++) {
          var dt = pts[i + 1].t - pts[i].t, d = segKm(pts, i), v = d / (dt / 3600);
          if (v < th) {
            if (!cur) cur = { a: i + 1, b: i + 1, t0: pts[i].t, t1: pts[i + 1].t, dur: dt, km: d };
            else { cur.b = i + 1; cur.t1 = pts[i + 1].t; cur.dur += dt; cur.km += d; }
          } else if (cur) { runs.push(cur); cur = null; }
        }
        if (cur) runs.push(cur);
        if (!runs.length) return '未检测到停留段（阈值 ' + gn(th) + ' km/h，共 ' + (pts.length - 1) + ' 段）';
        var totalT = 0, totalD = 0, best = runs[0];
        runs.forEach(function (x) { totalT += x.dur; totalD += x.km; if (x.dur > best.dur) best = x; });
        return '停留段：' + runs.length + ' 段，累计停留时间：' + gn(totalT, 12) + ' s（' + clock(totalT) + '），累计停留里程：' + fx(totalD, 3) + ' km；最长停留：' + gn(best.dur, 12) + ' s（第 ' + best.a + (best.a === best.b ? '' : '–' + best.b) + ' 段，时刻 ' + gn(best.t0, 12) + '–' + gn(best.t1, 12) + ' s）';
      }
    });

  function interpolateLon(a,b,t) {
    var delta=b-a;
    if (Math.abs(delta)>180) delta-=Math.sign(delta)*360;
    var lon=a+t*delta;
    return lon>180 ? lon-360 : lon< -180 ? lon+360 : lon;
  }

  add('tracks-position-at-time', 'geo', '指定时刻轨迹位置',
    '首行为查询时刻（s），其后输入带时间的轨迹点（每行：纬度°、经度°、时间 s）；在包含查询时刻的相邻两点间线性插值，返回经纬度（°）、距起点里程（km）与所在段号',
    '100\n0,0,0\n0,0.01,60\n0,0.02,180', {
      '计算': function (s) {
        var r = firstLineRest(s, ['查询时刻 s'], ['lat', 'lon', 't']);
        var q = r.head[0], pts = r.pts;
        checkTime(q, '查询时刻');
        var t0 = pts[0].t, t1 = pts[pts.length - 1].t;
        if (q < t0 || q > t1) fail('查询时刻须在轨迹时间范围 [' + gn(t0, 12) + ', ' + gn(t1, 12) + '] s 内');
        var idx = pts.length - 2;
        for (var i = 0; i < pts.length - 1; i++) if (q <= pts[i + 1].t) { idx = i; break; }
        var dt = pts[idx + 1].t - pts[idx].t, f = (q - pts[idx].t) / dt;
        var lat = pts[idx].lat + f * (pts[idx + 1].lat - pts[idx].lat);
        var lon = interpolateLon(pts[idx].lon,pts[idx + 1].lon,f);
        var cum = cumulative(pts), along = cum[idx] + f * segKm(pts, idx);
        return '时刻 ' + gn(q, 12) + ' s 位置：纬度 ' + fx(lat, 6) + '°，经度 ' + fx(lon, 6) + '°；距起点 ' + fx(along, 3) + ' km（位于第 ' + (idx + 1) + ' 段）';
      }
    });

  add('tracks-cross-track', 'geo', '偏航距与沿线进度',
    '输入起点纬度°、起点经度°、终点纬度°、终点经度°、当前点纬度°、当前点经度°（逗号分隔），按球面大圆航线计算当前点偏航距（km，左侧/右侧）、沿线进度（km）与占航线总长比例（%）',
    '0,0,0,0.1,0.01,0.05', {
      '计算': function (s) {
        var a = fixed(s, ['起点纬度', '起点经度', '终点纬度', '终点经度', '当前纬度', '当前经度']);
        checkLat(a[0], '起点纬度'); checkLon(a[1], '起点经度'); checkLat(a[2], '终点纬度'); checkLon(a[3], '终点经度');
        checkLat(a[4], '当前纬度'); checkLon(a[5], '当前经度');
        var total = havKm(a[0], a[1], a[2], a[3]);
        if (!(total > 1e-9)) fail('起点与终点重合，无法计算偏航距');
        var d13 = havKm(a[0], a[1], a[4], a[5]) / EARTH_R_KM;
        var th13 = bearing(a[0], a[1], a[4], a[5]) * D2R, th12 = bearing(a[0], a[1], a[2], a[3]) * D2R;
        var sinXt = Math.sin(d13) * Math.sin(th13 - th12);
        var dxt = Math.asin(Math.max(-1, Math.min(1, sinXt)));
        var cosDxt = Math.cos(dxt);
        var dat = Math.acos(Math.max(-1, Math.min(1, Math.cos(d13) / cosDxt)));
        if (Math.cos(th13 - th12) < 0) dat = -dat;
        var xt = dxt * EARTH_R_KM, at = dat * EARTH_R_KM;
        var side = Math.abs(xt) < 1e-9 ? '航线上' : (xt > 0 ? '航线右侧' : '航线左侧');
        return '偏航距：' + fx(Math.abs(xt), 3) + ' km（' + side + '），沿线进度：' + fx(at, 3) + ' km / 总长 ' + fx(total, 3) + ' km（' + fx(at / total * 100, 2) + '%）';
      }
    });

  add('tracks-route-compare', 'geo', '两路线对应点偏差',
    '用空行分隔两条路线，每条路线每行一个点（纬度°、经度°），点数须相同且均至少 2 个点；在局部等距圆柱投影中计算对应点距离，返回平均、最大、最小偏差（m）及最大偏差点号',
    '0,0\n0,0.01\n0,0.02\n\n0,0.001\n0,0.01\n0,0.02', {
      '计算': function (s) {
        var routes = parseTwoRoutes(s), p = routes[0], q = routes[1];
        if (p.length !== q.length) fail('两条路线的点数必须一致（实际 ' + p.length + ' 与 ' + q.length + ' 个）');
        var c = meanLatLon(p), xy1 = localXY(p, c.lat, c.lon), xy2 = localXY(q, c.lat, c.lon);
        var ds = [], sum = 0, maxI = 0, minI = 0;
        for (var i = 0; i < xy1.length; i++) {
          var d = Math.hypot(xy1[i].x - xy2[i].x, xy1[i].y - xy2[i].y);
          ds.push(d); sum += d;
          if (d > ds[maxI]) maxI = i;
          if (d < ds[minI]) minI = i;
        }
        return '对应点偏差：平均 ' + fx(sum / ds.length, 2) + ' m，最大 ' + fx(ds[maxI], 2) + ' m（第 ' + (maxI + 1) + ' 个点），最小 ' + fx(ds[minI], 2) + ' m（共 ' + ds.length + ' 对点）';
      }
    });

  add('tracks-elevation-at-distance', 'geo', '指定里程高程',
    '首行为查询里程（km，0–轨迹总里程），其后输入轨迹点（每行：纬度°、经度°、高程 m）；按累计球面里程线性插值高程，返回该里程处高程（m）、所在段号与该段坡度（%）',
    '1.0\n0,0,100\n0,0.01,110\n0,0.02,130', {
      '计算': function (s) {
        var r = firstLineRest(s, ['查询里程 km'], ['lat', 'lon', 'ele']);
        var q = r.head[0], pts = r.pts;
        if (!(q >= 0)) fail('查询里程不能为负数');
        var cum = cumulative(pts), total = cum[cum.length - 1];
        if (!(total > 0)) fail('轨迹总里程为 0，无法按里程插值');
        if (q > total + 1e-9) fail('查询里程须在 0 到 ' + fx(total, 3) + ' km 之间');
        if (q > total) q = total;
        var idx = pts.length - 2, frac = 1;
        if (q < total - 1e-12) {
          for (var i = 0; i < pts.length - 1; i++) {
            var len = cum[i + 1] - cum[i];
            if (q <= cum[i + 1] + 1e-12) { idx = i; frac = len > 0 ? (q - cum[i]) / len : 0; break; }
          }
        }
        var e0 = pts[idx].ele, e1 = pts[idx + 1].ele, h = segKm(pts, idx);
        var z = e0 + Math.max(0, Math.min(1, frac)) * (e1 - e0);
        var grade = h > 0 ? (e1 - e0) / (h * 1000) * 100 : 0;
        return '里程 ' + fx(q, 3) + ' km 处高程：' + fx(z, 2) + ' m（第 ' + (idx + 1) + ' 段，点 ' + (idx + 1) + ' 至 ' + (idx + 2) + '；该段坡度 ' + signed(grade, 2) + '%）';
      }
    });

  /* ================= 五、速度分布、路径形态与投影 ================= */

  add('tracks-speed-zones', 'geo', '速度区间分布',
    '输入带时间的轨迹点（每行：纬度°、经度°、时间 s，至少 2 个点），按分段速度（km/h）分为 <5、5–15、15–30、≥30 四个固定区间，输出各区间的段数、里程（km）与用时（s）表',
    '0,0,0\n0,0.001,120\n0,0.005,240\n0,0.015,420\n0,0.025,540', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 't'], '轨迹');
        var z = [
          { name: '<5', n: 0, km: 0, t: 0 },
          { name: '5–15', n: 0, km: 0, t: 0 },
          { name: '15–30', n: 0, km: 0, t: 0 },
          { name: '≥30', n: 0, km: 0, t: 0 }
        ];
        for (var i = 0; i < pts.length - 1; i++) {
          var dt = pts[i + 1].t - pts[i].t, d = segKm(pts, i), v = d / (dt / 3600);
          var k = v < 5 ? 0 : (v < 15 ? 1 : (v < 30 ? 2 : 3));
          z[k].n++; z[k].km += d; z[k].t += dt;
        }
        var rows = ['速度区间 km/h\t段数\t里程 km\t用时 s'];
        z.forEach(function (x) { rows.push(x.name + '\t' + x.n + '\t' + fx(x.km, 3) + '\t' + fx(x.t, 1)); });
        return rows.join('\n');
      }
    });

  add('tracks-slope-distance', 'geo', '上坡下坡里程占比',
    '输入轨迹点（每行：纬度°、经度°、高程 m，至少 2 个点），按单段高差大于 0.01 m 为上坡、小于 -0.01 m 为下坡、其余为平路，返回三类水平里程（km）与占比（%）',
    '0,0,100\n0,0.01,110\n0,0.02,110\n0,0.03,105', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon', 'ele'], '轨迹');
        var up = 0, down = 0, flat = 0;
        for (var i = 0; i < pts.length - 1; i++) {
          var h = segKm(pts, i), de = pts[i + 1].ele - pts[i].ele;
          if (de > 0.01) up += h; else if (de < -0.01) down += h; else flat += h;
        }
        var total = up + down + flat;
        if (!(total > 0)) fail('轨迹水平总里程为 0，无法分类');
        return '上坡里程：' + fx(up, 3) + ' km（' + fx(up / total * 100, 2) + '%），下坡里程：' + fx(down, 3) + ' km（' + fx(down / total * 100, 2) + '%），平路里程：' + fx(flat, 3) + ' km（' + fx(flat / total * 100, 2) + '%）';
      }
    });

  add('tracks-backtrack', 'geo', '折返段检测',
    '输入轨迹点（每行：纬度°、经度°，至少 3 个点且相邻点不重合），相邻分段航向变化绝对值大于 150° 记为一次折返，返回折返次数、折返段里程合计（km）与最大转角（°）',
    '0,0\n0,0.01\n0.0001,0.005\n0.0002,0', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        if (pts.length < 3) fail('至少需要 3 个轨迹点');
        var bs = [], lens = [];
        for (var i = 0; i < pts.length - 1; i++) {
          var d = segKm(pts, i);
          if (d < 1e-9) fail('第 ' + (i + 1) + ' 段长度为 0，无法计算航向');
          lens.push(d);
          bs.push(bearing(pts[i].lat, pts[i].lon, pts[i + 1].lat, pts[i + 1].lon));
        }
        var count = 0, dist = 0, maxAbs = -1, maxI = 0;
        for (var j = 1; j < bs.length; j++) {
          var t = normTurn(bs[j] - bs[j - 1]), a = Math.abs(t);
          if (a > maxAbs) { maxAbs = a; maxI = j; }
          if (a > 150) { count++; dist += lens[j]; }
        }
        return '折返次数：' + count + ' 次，折返段里程合计：' + fx(dist, 3) + ' km，最大转角：' + fx(maxAbs, 2) + '°（第 ' + (maxI + 1) + ' 段后，折返阈值 150°）';
      }
    });

  add('tracks-simplify', 'geo', '轨迹抽稀',
    '首行为抽稀容差（m，0<容差≤1e6），其后输入轨迹点（每行：纬度°、经度°，至少 2 个点）；在局部等距圆柱投影中用 Douglas–Peucker 算法保留首尾点，返回保留点数与保留点的 1 起算序号',
    '50\n0,0\n0.0002,0.005\n0,0.01\n0.002,0.015\n0,0.02', {
      '计算': function (s) {
        var r = firstLineRest(s, ['抽稀容差 m'], ['lat', 'lon']);
        var tol = r.head[0];
        if (!(tol > 0 && tol <= 1e6)) fail('抽稀容差须大于 0 且不超过 1e6 m');
        var pts = r.pts, xy = localXY(pts), n = xy.length;
        var keep = new Array(n).fill(false);
        keep[0] = keep[n - 1] = true;
        var stack = [[0, n - 1]];
        while (stack.length) {
          var seg = stack.pop(), a = seg[0], b = seg[1];
          var maxD = -1, idx = -1;
          for (var i = a + 1; i < b; i++) {
            var pr = projectSeg(xy[i].x, xy[i].y, xy[a].x, xy[a].y, xy[b].x, xy[b].y);
            var d = Math.sqrt(pr.d2);
            if (d > maxD) { maxD = d; idx = i; }
          }
          if (idx >= 0 && maxD > tol) {
            keep[idx] = true;
            stack.push([a, idx]);
            stack.push([idx, b]);
          }
        }
        var list = [];
        for (var k = 0; k < n; k++) if (keep[k]) list.push(k + 1);
        return '保留 ' + list.length + ' / ' + n + ' 个点（容差 ' + gn(tol) + ' m）：' + list.join(', ');
      }
    });

  add('tracks-midpoint', 'geo', '轨迹里程中点',
    '输入轨迹点（每行：纬度°、经度°，至少 2 个点且总里程大于 0），按累计球面里程定位总里程一半处，线性插值经纬度，返回中点纬度°、经度°与所在段号',
    '0,0\n0,0.01\n0,0.03', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹');
        var cum = cumulative(pts), total = cum[cum.length - 1];
        if (!(total > 0)) fail('轨迹总里程为 0，无法计算里程中点');
        var half = total / 2, idx = pts.length - 2, frac = 1;
        for (var i = 0; i < pts.length - 1; i++) {
          if (half <= cum[i + 1] + 1e-12) {
            var len = cum[i + 1] - cum[i];
            idx = i; frac = len > 0 ? (half - cum[i]) / len : 0; break;
          }
        }
        var lat = pts[idx].lat + frac * (pts[idx + 1].lat - pts[idx].lat);
        var lon = interpolateLon(pts[idx].lon,pts[idx + 1].lon,frac);
        return '里程中点（' + fx(half, 3) + ' km / 总长 ' + fx(total, 3) + ' km）：纬度 ' + fx(lat, 6) + '°，经度 ' + fx(lon, 6) + '°（第 ' + (idx + 1) + ' 段内）';
      }
    });

  add('tracks-utm-xy', 'geo', 'UTM 投影坐标',
    '输入纬度°、经度°（UTM 适用范围：纬度 -80°–84°），按 WGS84 椭球与 UTM 横轴墨卡托公式（比例因子 0.9996）返回东距（m）、北距（m）、带号与纬度带',
    '39.9042,116.4074', {
      '计算': function (s) {
        var a = fixed(s, ['纬度', '经度']);
        var lat = a[0], lon = checkLon(a[1], '经度');
        if (!(lat >= -80 && lat <= 84)) fail('纬度须在 -80° 到 84° 之间（UTM 适用范围）');
        var u = utmInfo(lat, lon);
        var A = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep2 = e2 / (1 - e2), k0 = 0.9996;
        var phi = lat * D2R, dlon = (lon - u.lon0) * D2R;
        var N = A / Math.sqrt(1 - e2 * Math.pow(Math.sin(phi), 2));
        var T = Math.pow(Math.tan(phi), 2), C = ep2 * Math.pow(Math.cos(phi), 2), Aa = Math.cos(phi) * dlon;
        var M = A * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * Math.pow(e2, 3) / 256) * phi
          - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * Math.pow(e2, 3) / 1024) * Math.sin(2 * phi)
          + (15 * e2 * e2 / 256 + 45 * Math.pow(e2, 3) / 1024) * Math.sin(4 * phi)
          - (35 * Math.pow(e2, 3) / 3072) * Math.sin(6 * phi));
        var E = k0 * N * (Aa + (1 - T + C) * Math.pow(Aa, 3) / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(Aa, 5) / 120) + 500000;
        var Nn = k0 * (M + N * Math.tan(phi) * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(Aa, 4) / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(Aa, 6) / 720));
        if (lat < 0) Nn += 10000000;
        return 'UTM 坐标：东距 ' + fx(E, 2) + ' m，北距 ' + fx(Nn, 2) + ' m（第 ' + u.zone + ' 带，纬度带 ' + u.band + '，' + u.hemi + '，WGS84）';
      }
    });

  add('tracks-duplicates', 'geo', '连续重复点检测',
    '输入轨迹点（每行：纬度°、经度°，至少 2 个点），检测与前一个点经纬度均相同（差值绝对值小于 1e-9°）的连续重复点，返回重复点数（个）、占比（%）与重复点序号',
    '0,0\n0,0.01\n0,0.01\n0,0.02\n0,0.02\n0,0.02', {
      '计算': function (s) {
        var pts = parseTrack(s, ['lat', 'lon'], '轨迹'), dup = [];
        for (var i = 1; i < pts.length; i++) {
          if (Math.abs(pts[i].lat - pts[i - 1].lat) < 1e-9 && Math.abs(pts[i].lon - pts[i - 1].lon) < 1e-9) dup.push(i + 1);
        }
        if (!dup.length) return '无连续重复点（共 ' + pts.length + ' 个点）';
        return '连续重复点：' + dup.length + ' 个（占 ' + pts.length + ' 个点的 ' + fx(dup.length / pts.length * 100, 2) + '%）；重复点序号：' + dup.join('、');
      }
    });

  /* ---------- Node 自测入口（具体用例在文件末尾） ---------- */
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
        if (typeof out !== 'string' || !out.trim() || /NaN|Infinity|undefined/.test(out)) { ok(false, id + ' 输出无效：' + out); return; }
        ok(out === want, id + ' 输出正确' + (out === want ? '' : '（实际：' + out + '，期望：' + want + '）'));
      } catch (e) { ok(false, id + ' 意外报错：' + e.message); }
    }
    function has(id, input, parts) {
      var fn = fnOf(id);
      if (!fn) { ok(false, '未注册 ' + id); return; }
      try {
        var out = fn(input);
        var good = typeof out === 'string' && out.trim() && !/NaN|Infinity|undefined/.test(out) && parts.every(function (p) { return out.indexOf(p) >= 0; });
        ok(good, id + ' 包含关键结果' + (good ? '' : '（实际：' + out + '）'));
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
      ok(/^tracks-[a-z0-9-]+$/.test(t.id) && t.cat === 'geo', '命名/分类：' + t.id + ' / ' + t.cat);
      ok(!ids[t.id] && !names[t.name], 'id 与名称唯一：' + t.id + ' / ' + t.name);
      ids[t.id] = 1; names[t.name] = 1;
      ok(typeof t.desc === 'string' && t.desc.length > 8 && CH.test(t.desc), '中文说明：' + t.id);
      ok(typeof t.sample === 'string' && t.sample.trim().length > 0, '示例非空：' + t.id);
      ok(t.actions && typeof t.actions['计算'] === 'function' && Object.keys(t.actions).length === 1, '仅含计算动作：' + t.id);
    });

    // 示例用例（覆盖 40 项，输出精确核对）
    var sampleCases = [
      ['tracks-haversine-length', '30,120\n30,120.01\n30,120.02', '球面总里程：1.926 km（3 个点，2 段）'],
      ['tracks-vincenty-length', '0,0\n0,1', '椭球总里程：111.319 km（WGS84，2 个点，1 段）'],
      ['tracks-3d-length', '30,120,100\n30,120.01,160', '水平里程：0.963 km，三维里程：0.965 km，垂直高差贡献：0.002 km（1 段）'],
      ['tracks-duration', '30,120,0\n30,120.01,90\n30,120.02,150', '总时长：150 s（00:02:30），起止时刻 0 s 至 150 s'],
      ['tracks-speed-stats', '30,120,0\n30,120.01,60\n30,120.02,150\n30,120.03,180', '全程均速：57.78 km/h，分段最高：115.56 km/h（第 3 段），分段最低：38.52 km/h，分段速度中位数：57.78 km/h'],
      ['tracks-moving-time', '5\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', '运动时间：150 s（00:02:30），停留时间：100 s（00:01:40），运动里程：2.889 km，运动均速：69.33 km/h'],
      ['tracks-acceleration', '30,120,0\n30,120.01,30\n30,120.025,60\n30,120.03,120', '最大加速度：0.535 m/s²，最大减速度：-0.892 m/s²，平均绝对加速度：0.713 m/s²（2 个加速度区间）'],
      ['tracks-time-gap', '30,120,0\n30,120.01,20\n30,120.02,65\n30,120.03,75', '平均采样间隔：25.00 s（约 0.040 Hz），最短：10 s（第 3 段），最长：45 s（第 2 段），共 3 段间隔'],
      ['tracks-bbox', '30,120\n30.02,120.03\n29.99,120.01', '纬度范围：29.9900° ~ 30.0200°（南北跨度 3.336 km），经度范围：120.0000° ~ 120.0300°（东西跨度 2.889 km），对角线：4.413 km'],
      ['tracks-centroid', '0,0\n0,0.01\n0.01,0\n0.01,0.01', '球面质心：纬度 0.005000°，经度 0.005000°；距质心最远点：0.786 km（第 2 个点）'],
      ['tracks-loop-closure', '30,120\n30,120.01\n30,120.02\n30,120.01\n30,120', '闭环误差（起终点距离）：0.000 km，占轨迹总里程 0.00%；轨迹总里程：3.852 km'],
      ['tracks-sinuosity', '30,120\n30.01,120.01\n30,120.02', '弯曲系数：1.527（轨迹里程 2.942 km ÷ 直线距离 1.926 km），多绕行 1.016 km'],
      ['tracks-elevation-stats', '100\n120\n90\n110', '最低：90 m（第 3 个点），最高：120 m（第 2 个点），平均：105.00 m，高差：30 m'],
      ['tracks-grade-stats', '30,120,100\n30,120.01,106\n30,120.02,102', '最大上坡坡度：+0.62%（第 1 段），最大下坡坡度：-0.42%（第 2 段），全程净坡度：+0.10%'],
      ['tracks-sustained-climb', '30,120,100\n30,120.01,103\n30,120.02,105\n30,120.03,104\n30,120.04,108', '最长连续爬升：1.926 km（高差 +5.00 m，第 1–2 段）；最长连续下降：0.963 km（高差 -1.00 m，第 3 段）'],
      ['tracks-elevation-deadband', '2\n100\n101\n104\n102\n99\n100', '去抖后累计爬升：4 m，累计下降：5 m（阈值 2 m，6 个高程点）'],
      ['tracks-direction-share', '0,0\n0,0.01\n0.01,0.01\n0.01,0.02\n0,0.02', '各方向段数：北 1 段、东北 0 段、东 2 段、东南 0 段、南 1 段、西南 0 段、西 0 段、西北 0 段；主导方向：东（2 段，50.00%）'],
      ['tracks-turn-stats', '0,0\n0,0.01\n0.01,0.01\n0.01,0.02', '累计绝对转角：180.00°；最大转角：90.00°（第 2 段后）；左转 1 次，右转 1 次，直行 0 次'],
      ['tracks-geohash', '116.4074,39.9042,8', 'GeoHash 编码：wx4g0bm6（经度 116.4074°，纬度 39.9042°，8 位）'],
      ['tracks-utm-zone', '39.9042,116.4074', 'UTM 带号：50 带（纬度带 S，北半球），中央经线：117°'],
      ['tracks-maidenhead', '39.9042,116.4074', '梅登黑德定位器：OMIJEV（纬度 39.9042°，经度 116.4074°）'],
      ['tracks-route-area', '0,0\n0,0.01\n0.01,0.01\n0.01,0', '轨迹围合面积：1.2364 km²（局部等距圆柱投影，4 个点自动闭合）'],
      ['tracks-self-intersection', '0,0\n1,1\n0,1\n1,0', '自相交 1 处：第 1 段与第 3 段（共 3 段）'],
      ['tracks-nearest-route', '0.002,0.005\n0,0\n0,0.01\n0,0.02', '最近点位于第 1 段，距路线 222.39 m；最近点坐标：纬度 0.000000°，经度 0.005000°；沿线进度：0.556 km / 总长 2.224 km（25.00%）'],
      ['tracks-line-deviation', '0,0\n0.002,0.005\n0,0.01', '最大偏离直线：222.39 m（第 2 个点），路线直线长度：1.112 km，偏离比：20.00%'],
      ['tracks-point-gaps', '0,0\n0,0.01\n0,0.03\n0,0.035', '平均点间距：1.297 km，最短：0.556 km（第 3 段），最长：2.224 km（第 2 段），总里程：3.892 km'],
      ['tracks-jitter', '0,0\n0.001,0.01\n0,0.02', '平均局部摆动：111.20 m，最大局部摆动：111.20 m（第 2 个点，共 1 个中间点）'],
      ['tracks-split-table', '2\n0,0,0\n0,0.01,60\n0,0.02,150', '总里程：2.224 km；总用时：150.0 s；等分为 2 段：\n分段\t里程 km\t用时 s\t配速 min/km\n1\t1.112\t60.0\t00:54\n2\t1.112\t90.0\t01:21'],
      ['tracks-stop-segments', '5\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', '停留段：1 段，累计停留时间：100 s（00:01:40），累计停留里程：0.000 km；最长停留：100 s（第 2 段，时刻 60–160 s）'],
      ['tracks-position-at-time', '100\n0,0,0\n0,0.01,60\n0,0.02,180', '时刻 100 s 位置：纬度 0.000000°，经度 0.013333°；距起点 1.483 km（位于第 2 段）'],
      ['tracks-cross-track', '0,0,0,0.1,0.01,0.05', '偏航距：1.112 km（航线左侧），沿线进度：5.560 km / 总长 11.120 km（50.00%）'],
      ['tracks-route-compare', '0,0\n0,0.01\n0,0.02\n\n0,0.001\n0,0.01\n0,0.02', '对应点偏差：平均 37.07 m，最大 111.20 m（第 1 个点），最小 0.00 m（共 3 对点）'],
      ['tracks-elevation-at-distance', '1.0\n0,0,100\n0,0.01,110\n0,0.02,130', '里程 1.000 km 处高程：108.99 m（第 1 段，点 1 至 2；该段坡度 +0.90%）'],
      ['tracks-speed-zones', '0,0,0\n0,0.001,120\n0,0.005,240\n0,0.015,420\n0,0.025,540', '速度区间 km/h\t段数\t里程 km\t用时 s\n<5\t1\t0.111\t120.0\n5–15\t1\t0.445\t120.0\n15–30\t1\t1.112\t180.0\n≥30\t1\t1.112\t120.0'],
      ['tracks-slope-distance', '0,0,100\n0,0.01,110\n0,0.02,110\n0,0.03,105', '上坡里程：1.112 km（33.33%），下坡里程：1.112 km（33.33%），平路里程：1.112 km（33.33%）'],
      ['tracks-backtrack', '0,0\n0,0.01\n0.0001,0.005\n0.0002,0', '折返次数：1 次，折返段里程合计：0.556 km，最大转角：178.85°（第 2 段后，折返阈值 150°）'],
      ['tracks-simplify', '50\n0,0\n0.0002,0.005\n0,0.01\n0.002,0.015\n0,0.02', '保留 4 / 5 个点（容差 50 m）：1, 3, 4, 5'],
      ['tracks-midpoint', '0,0\n0,0.01\n0,0.03', '里程中点（1.668 km / 总长 3.336 km）：纬度 0.000000°，经度 0.015000°（第 2 段内）'],
      ['tracks-utm-xy', '39.9042,116.4074', 'UTM 坐标：东距 449345.06 m，北距 4417292.49 m（第 50 带，纬度带 S，北半球，WGS84）'],
      ['tracks-duplicates', '0,0\n0,0.01\n0,0.01\n0,0.02\n0,0.02\n0,0.02', '连续重复点：3 个（占 6 个点的 50.00%）；重复点序号：3、5、6']
    ];
    sampleCases.forEach(function (c) { expect(c[0], c[1], c[2]); });
    sampleCases.forEach(function (c) {
      var t = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === c[0]) t = list[i];
      ok(!!t && String(t.sample) === c[1], c[0] + ' 注册示例一致');
    });

    // 边界与正常分支
    expect('tracks-haversine-length', '0,0\n0,0', '球面总里程：0.000 km（2 个点，1 段）');
    expect('tracks-vincenty-length', '0,0\n0,0', '椭球总里程：0.000 km（WGS84，2 个点，1 段）');
    has('tracks-vincenty-length', '0,0\n1,0', ['椭球总里程：110.574', 'km（WGS84']);
    bad('tracks-vincenty-length', '0,0\n0,180', '对跖点未收敛');
    expect('tracks-3d-length', '0,0,100\n0,0,160', '水平里程：0.000 km，三维里程：0.060 km，垂直高差贡献：0.060 km（1 段）');
    expect('tracks-duration', '0,0,5\n0,0.01,5.5', '总时长：0.5 s（00:00:01），起止时刻 5 s 至 5.5 s');
    expect('tracks-speed-stats', '0,0,0\n0,0,60', '全程均速：0.00 km/h，分段最高：0.00 km/h（第 1 段），分段最低：0.00 km/h，分段速度中位数：0.00 km/h');
    expect('tracks-moving-time', '200\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', '运动时间：0 s（00:00:00），停留时间：250 s（00:04:10），运动里程：0 km，运动均速：无（全部为停留段）');
    expect('tracks-acceleration', '0,0,0\n0,0.01,30\n0,0.02,60', '最大加速度：0.000 m/s²，最大减速度：0.000 m/s²，平均绝对加速度：0.000 m/s²（1 个加速度区间）');
    expect('tracks-time-gap', '0,0,0\n0,0.01,10', '平均采样间隔：10.00 s（约 0.100 Hz），最短：10 s（第 1 段），最长：10 s（第 1 段），共 1 段间隔');
    has('tracks-bbox', '0,0\n0,0.01', ['纬度范围：0.0000° ~ 0.0000°（南北跨度 0.000 km）', '东西跨度 1.112 km', '对角线：1.112 km']);
    expect('tracks-centroid', '0,0\n0,0', '球面质心：纬度 0.000000°，经度 0.000000°；距质心最远点：0.000 km（第 1 个点）');
    bad('tracks-centroid', '0,0\n0,180', '正对跖点使质心无定义');
    expect('tracks-loop-closure', '0,0\n0,0.01\n0,0.02', '闭环误差（起终点距离）：2.224 km，占轨迹总里程 100.00%；轨迹总里程：2.224 km');
    expect('tracks-sinuosity', '0,0\n0,0.01\n0,0.02', '弯曲系数：1.000（轨迹里程 2.224 km ÷ 直线距离 2.224 km），多绕行 0.000 km');
    bad('tracks-sinuosity', '0,0\n0,0.01\n0,0', '起终点重合');
    expect('tracks-elevation-stats', '-10\n-10', '最低：-10 m（第 1 个点），最高：-10 m（第 1 个点），平均：-10.00 m，高差：0 m');
    expect('tracks-grade-stats', '0,0,100\n0,0.01,100', '最大上坡坡度：无（0%），最大下坡坡度：无（0%），全程净坡度：0.00%');
    expect('tracks-sustained-climb', '0,0,100\n0,0.005,100\n0,0.01,100', '最长连续爬升：无连续爬升段（0 km）；最长连续下降：无连续下降段（0 km）');
    expect('tracks-elevation-deadband', '0\n100\n103\n99', '去抖后累计爬升：3 m，累计下降：4 m（阈值 0 m，3 个高程点）');
    expect('tracks-direction-share', '0,0\n1,0', '各方向段数：北 1 段、东北 0 段、东 0 段、东南 0 段、南 0 段、西南 0 段、西 0 段、西北 0 段；主导方向：北（1 段，100.00%）');
    expect('tracks-turn-stats', '0,0\n0,0.01\n0,0.02', '累计绝对转角：0.00°；最大转角：0.00°（第 2 段后）；左转 0 次，右转 0 次，直行 1 次');
    expect('tracks-geohash', '10.40744,57.64911,11', 'GeoHash 编码：u4pruydqqvj（经度 10.40744°，纬度 57.64911°，11 位）');
    expect('tracks-utm-zone', '60,5', 'UTM 带号：32 带（纬度带 V，北半球），中央经线：9°');
    expect('tracks-utm-zone', '78,10', 'UTM 带号：33 带（纬度带 X，北半球），中央经线：15°');
    expect('tracks-maidenhead', '0,0', '梅登黑德定位器：JJAAAA（纬度 0°，经度 0°）');
    expect('tracks-maidenhead', '90,180', '梅登黑德定位器：RRJJXX（纬度 90°，经度 180°）');
    expect('tracks-route-area', '0,0\n0,0.01\n0.01,0', '轨迹围合面积：0.6182 km²（局部等距圆柱投影，3 个点自动闭合）');
    expect('tracks-self-intersection', '0,0\n0,0.01\n0,0.02\n0,0.03', '未检测到自相交（共 3 段）');
    expect('tracks-nearest-route', '0,-0.01\n0,0\n0,0.01\n0,0.02', '最近点位于第 1 段，距路线 1111.95 m；最近点坐标：纬度 0.000000°，经度 0.000000°；沿线进度：0.000 km / 总长 2.224 km（0.00%）');
    expect('tracks-point-gaps', '0,0\n0,0\n0,0.01', '平均点间距：0.556 km，最短：0.000 km（第 1 段），最长：1.112 km（第 2 段），总里程：1.112 km');
    expect('tracks-jitter', '0,0\n0,0.005\n0,0.01', '平均局部摆动：0.00 m，最大局部摆动：0.00 m（第 2 个点，共 1 个中间点）');
    has('tracks-split-table', '1\n0,0,0\n0,0.01,60\n0,0.02,150', ['总里程：2.224 km', '等分为 1 段', '1\t2.224\t150.0\t01:07']);
    has('tracks-stop-segments', '200\n30,120,0\n30,120.01,60\n30,120.01,160\n30,120.02,220\n30,120.03,250', ['停留段：1 段', '累计停留时间：250 s', '00:04:10', '第 1–4 段', '时刻 0–250 s']);
    expect('tracks-stop-segments', '0.0001\n0,0,0\n0,0.01,60', '未检测到停留段（阈值 0.0001 km/h，共 1 段）');
    expect('tracks-position-at-time', '60\n0,0,0\n0,0.01,60\n0,0.02,180', '时刻 60 s 位置：纬度 0.000000°，经度 0.010000°；距起点 1.112 km（位于第 1 段）');
    expect('tracks-position-at-time', '180\n0,0,0\n0,0.01,60\n0,0.02,180', '时刻 180 s 位置：纬度 0.000000°，经度 0.020000°；距起点 2.224 km（位于第 2 段）');
    expect('tracks-cross-track', '0,0,0,0.1,0,0.05', '偏航距：0.000 km（航线上），沿线进度：5.560 km / 总长 11.120 km（50.00%）');
    has('tracks-cross-track', '0,0,0,0.1,-0.01,0.05', ['偏航距：1.112 km（航线右侧）', '（50.00%）']);
    expect('tracks-route-compare', '0,0\n0,0.01\n\n0,0\n0,0.01', '对应点偏差：平均 0.00 m，最大 0.00 m（第 1 个点），最小 0.00 m（共 2 对点）');
    expect('tracks-elevation-at-distance', '0\n0,0,100\n0,0.01,110\n0,0.02,130', '里程 0.000 km 处高程：100.00 m（第 1 段，点 1 至 2；该段坡度 +0.90%）');
    expect('tracks-elevation-at-distance', '2.2239\n0,0,100\n0,0.01,110\n0,0.02,130', '里程 2.224 km 处高程：130.00 m（第 2 段，点 2 至 3；该段坡度 +1.80%）');
    expect('tracks-speed-zones', '0,0,0\n0,0.001,120', '速度区间 km/h\t段数\t里程 km\t用时 s\n<5\t1\t0.111\t120.0\n5–15\t0\t0.000\t0.0\n15–30\t0\t0.000\t0.0\n≥30\t0\t0.000\t0.0');
    expect('tracks-slope-distance', '0,0,100\n0,0.01,100', '上坡里程：0.000 km（0.00%），下坡里程：0.000 km（0.00%），平路里程：1.112 km（100.00%）');
    expect('tracks-backtrack', '0,0\n0,0.01\n0,0.02', '折返次数：0 次，折返段里程合计：0.000 km，最大转角：0.00°（第 2 段后，折返阈值 150°）');
    expect('tracks-simplify', '100000\n0,0\n0.0002,0.005\n0,0.01\n0.002,0.015\n0,0.02', '保留 2 / 5 个点（容差 100000 m）：1, 5');
    expect('tracks-midpoint', '0,0\n0,0.01\n0,0.02', '里程中点（1.112 km / 总长 2.224 km）：纬度 0.000000°，经度 0.010000°（第 1 段内）');
    expect('tracks-utm-xy', '0,0', 'UTM 坐标：东距 166021.44 m，北距 0.00 m（第 31 带，纬度带 N，北半球，WGS84）');
    has('tracks-utm-xy', '-33.8688,151.2093', ['第 56 带', '纬度带 H', '南半球', 'WGS84']);
    expect('tracks-duplicates', '0,0\n0,0.01', '无连续重复点（共 2 个点）');
    expect('tracks-duplicates', '0,0\n0,0\n0,0', '连续重复点：2 个（占 3 个点的 66.67%）；重复点序号：2、3');
    expect('tracks-duplicates', '0,0\n0,0.01\n0,0', '无连续重复点（共 3 个点）');

    // 非法输入与边界校验（全部须抛出中文错误）
    bad('tracks-haversine-length', '0,0', '仅 1 个点');
    bad('tracks-haversine-length', '91,0\n0,0', '纬度越界');
    bad('tracks-haversine-length', '0,181\n0,0', '经度越界');
    bad('tracks-haversine-length', '0,0\n\n0,1', '轨迹中含空行');
    bad('tracks-haversine-length', '0,0,5\n0,1', '字段数不符');
    bad('tracks-haversine-length', '0,0\n0,1,2', '字段数不符');
    bad('tracks-duration', '0,0,10\n0,0.01,10', '时间未严格递增');
    bad('tracks-duration', '0,0,-1\n0,0.01,5', '时间为负');
    bad('tracks-3d-length', '0,0,13000\n0,0.01,0', '高程越界');
    bad('tracks-acceleration', '0,0,0\n0,0.01,10', '加速度工具至少 3 个点');
    bad('tracks-bbox', '0,0\n91,0', '纬度越界');
    bad('tracks-loop-closure', '0,0\n0,0', '总里程为 0');
    bad('tracks-elevation-stats', '100', '仅 1 个高程');
    bad('tracks-elevation-stats', '100\n13000', '高程越界');
    bad('tracks-grade-stats', '0,0,100\n0,0,101', '水平距离为 0');
    bad('tracks-elevation-deadband', '1,2\n100\n101', '首行只能 1 个数');
    bad('tracks-elevation-deadband', '1001\n100\n101', '阈值越界');
    bad('tracks-direction-share', '0,0\n0,0', '所有段长度为 0');
    bad('tracks-turn-stats', '0,0\n0,0.01', '至少需要 3 个点');
    bad('tracks-turn-stats', '0,0\n0,0\n0,0.01', '相邻点重合');
    bad('tracks-geohash', '116.4,39.9,0', '精度位数低于 1');
    bad('tracks-geohash', '116.4,39.9,13', '精度位数高于 12');
    bad('tracks-geohash', '181,39.9,8', '经度越界');
    bad('tracks-utm-zone', '85,116', '纬度超出 UTM 范围');
    bad('tracks-utm-zone', '39,181', '经度越界');
    bad('tracks-maidenhead', '91,116', '纬度越界');
    bad('tracks-route-area', '0,0\n0,0.01', '至少需要 3 个点');
    bad('tracks-route-area', '0,0\n0,0.01\n0,0.02', '共线面积接近 0');
    bad('tracks-self-intersection', '0,0\n1,1\n0,1', '至少需要 4 个点');
    bad('tracks-nearest-route', '0,0\n0,0\n0,0', '路线总里程为 0');
    bad('tracks-nearest-route', '91,0\n0,0\n0,0.01', '查询纬度越界');
    bad('tracks-line-deviation', '0,0\n0,0.01', '至少需要 3 个点');
    bad('tracks-line-deviation', '0,0\n0,0.01\n0,0', '起终点重合');
    bad('tracks-point-gaps', '0,0', '仅 1 个点');
    bad('tracks-jitter', '0,0\n0,0.01', '至少需要 3 个点');
    bad('tracks-split-table', '0\n0,0,0\n0,0.01,60', '分段数低于 1');
    bad('tracks-split-table', '51\n0,0,0\n0,0.01,60', '分段数高于 50');
    bad('tracks-split-table', '2\n0,0,0\n0,0,60', '总里程为 0');
    bad('tracks-stop-segments', '0\n0,0,0\n0,0.01,60', '速度阈值为 0');
    bad('tracks-position-at-time', '181\n0,0,0\n0,0.01,60\n0,0.02,180', '查询时刻超出轨迹范围');
    bad('tracks-position-at-time', '-1\n0,0,0\n0,0.01,60', '查询时刻为负');
    bad('tracks-cross-track', '0,0,0,0,0.01,0.01', '起点与终点重合');
    bad('tracks-cross-track', '91,0,0,0.1,0,0.05', '起点纬度越界');
    bad('tracks-route-compare', '0,0\n0,0.01\n0,0.02\n\n0,0\n0,0.01', '两路线点数不一致');
    bad('tracks-route-compare', '0,0\n0,0.01\n0,0.01\n0,0.02', '缺少分隔空行');
    bad('tracks-elevation-at-distance', '3\n0,0,100\n0,0.01,110\n0,0.02,130', '查询里程超出总里程');
    bad('tracks-elevation-at-distance', '-1\n0,0,100\n0,0.01,110', '查询里程为负');
    bad('tracks-elevation-at-distance', '0.5\n0,0,100\n0,0,100', '总里程为 0');
    bad('tracks-slope-distance', '0,0,100\n0,0,100', '水平总里程为 0');
    bad('tracks-backtrack', '0,0\n0,0.01', '至少需要 3 个点');
    bad('tracks-backtrack', '0,0\n0,0\n0,0.01', '段长度为 0');
    bad('tracks-simplify', '0\n0,0\n0,0.01', '容差为 0');
    bad('tracks-simplify', '1000001\n0,0\n0,0.01', '容差超过上限');
    bad('tracks-midpoint', '0,0\n0,0', '总里程为 0');
    bad('tracks-utm-xy', '85,116', '纬度超出 UTM 范围');
    bad('tracks-utm-xy', '39,181', '经度越界');
    bad('tracks-duplicates', '0,0', '仅 1 个点');

    // 通用非法输入
    list.forEach(function (t) {
      bad(t.id, '', '空输入');
      bad(t.id, 'abc', '非数字文本');
    });

    console.log('\n自测完成：' + pass + ' 通过，' + failCount + ' 失败');
    if (failCount) process.exitCode = 1;
  }
})();
