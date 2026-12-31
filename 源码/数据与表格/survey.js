/* survey.js
 * 测绘 / 平面测量 / 地图比例尺 / 方位角 / 地理坐标 计算器（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：它按 fn.length 从示例中
 * 取前 N 个逗号分隔的有限数字作为参数传给 fn。全部归类为 geo，id 以 map- 开头，
 * 与已有 geo / ag-* 等几何、圆锥曲线工具不重复。
 *
 * 约定：
 *   - 平面坐标 x 向东、y 向北，单位 m；方位角自北向顺时针取值 0–360°。
 *   - 比例尺写 1:N（N ≥ 1，仅缩小比例尺）；图上距离 cm，实地距离 m。
 *   - 视距测量按 K=100、加常数 0 的水平视距公式估算；平均断面法土方为近似。
 *   - 地球按半径 6371.0088 km 的球体近似；大圆距离、初始方位角、终点坐标
 *     均不含椭球改正与投影变形，不能用于高精度 GPS 或界线放样。
 *   - 平面测量默认水平距离，忽略地球曲率、投影变形、对中误差与读数误差。
 *   - 度分秒转换中，秒保留两位小数（四舍五入）；十进制度保留 8 位小数。
 *
 * 自测：node survey.js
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
  var EARTH_R_KM = 6371.0088; // 地球平均半径，球面近似

  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw new Error(name + '必须大于 0');
    return x;
  }
  function nonneg(name, x) {
    finite(name, x);
    if (x < 0) throw new Error(name + '不能为负数');
    return x;
  }
  function lat(name, x) {
    finite(name, x);
    if (x < -90 || x > 90) throw new Error(name + '须在 -90° 到 90° 之间');
    return x;
  }
  function lon(name, x) {
    finite(name, x);
    if (x < -180 || x > 180) throw new Error(name + '须在 -180° 到 180° 之间');
    return x;
  }
  // 方位角/转角：允许 0–360°，360° 与 0° 等价
  function angle360(name, x) {
    finite(name, x);
    if (x < 0 || x > 360) throw new Error(name + '须在 0° 到 360° 之间');
    return x % 360;
  }
  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }
  function norm360(a) {
    var r = a % 360;
    return r < 0 ? r + 360 : r;
  }
  // 方位角显示值：保留 8 位小数，359.999999999° 这类四舍五入到 360° 的归零
  function roundAz(a) {
    var r = +norm360(a).toFixed(8);
    return r >= 360 ? 0 : r;
  }
  function fmt(x, d) {
    finite('计算结果', x);
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }
  function sig(x, n) {
    finite('计算结果', x);
    return String(+(+x).toPrecision(n || 8));
  }

  // ---------- 平面测量 ----------

  calc('map-distance','geo','测点斜距与平距','东坐标1,北坐标1,高程1,东坐标2,北坐标2,高程2（m）','0,0,10,30,40,130',
    function(x,y,z,u,v,w){
      const d=Math.hypot(u-x,v-y);
      return '斜距 '+fmt(Math.hypot(d,w-z),3)+' m，平距 '+fmt(d,3)+' m，高差 '+fmt(w-z,3)+' m';
    });

  // 2. 坐标方位角：自北向顺时针，atan2(Δx, Δy)，范围 [0,360)
  calc('map-azimuth', 'geo', '坐标方位角', 'x1 东向 m,y1 北向 m,x2 东向 m,y2 北向 m', '0,0,1,1',
    function (x1, y1, x2, y2) {
      finite('x1', x1); finite('y1', y1); finite('x2', x2); finite('y2', y2);
      var dx = x2 - x1, dy = y2 - y1;
      if (dx === 0 && dy === 0) throw new Error('两点重合，坐标方位角无定义');
      return roundAz(deg(Math.atan2(dx, dy))) + '°';
    });

  // 3. 极坐标法求点坐标：x = x0 + D·sinα，y = y0 + D·cosα
  calc('map-forward', 'geo', '极坐标法求点坐标', '测站 x 东向 m,测站 y 北向 m,水平距离 m,方位角°', '1000,2000,100,90',
    function (x0, y0, dist, az) {
      finite('测站 x', x0); finite('测站 y', y0); pos('水平距离', dist);
      var a = angle360('方位角', az);
      var nx = x0 + dist * Math.sin(rad(a));
      var ny = y0 + dist * Math.cos(rad(a));
      return 'x=' + fmt(nx, 4) + ' m，y=' + fmt(ny, 4) + ' m';
    });

  // 4. 水准点高程：待定点高程 = 已知点高程 + 后视读数 - 前视读数
  calc('map-leveling', 'geo', '水准点高程', '后视读数 m,前视读数 m,已知点高程 m', '1.532,1.205,50',
    function (back, fore, known) {
      nonneg('后视读数', back); nonneg('前视读数', fore); finite('已知点高程', known);
      var dh = back - fore;
      if (Math.abs(dh) < 1e-12) dh = 0; // 消除浮点舍入噪声
      return fmt(known + dh, 3) + ' m（高差 ' + (dh >= 0 ? '+' : '') + fmt(dh, 3) + ' m）';
    });

  // 5. 坐标三角形面积：鞋带公式，三点共线时报错
  calc('map-triangle-area', 'geo', '坐标三角形面积', 'x1 东向 m,y1 北向 m,x2 东向 m,y2 北向 m,x3 东向 m,y3 北向 m', '0,0,4,0,0,3',
    function (x1, y1, x2, y2, x3, y3) {
      [x1, y1, x2, y2, x3, y3].forEach(function (v) { finite('顶点坐标', v); });
      var area = 0.5 * Math.abs((x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1));
      if (!(area > 1e-12)) throw new Error('三点共线或重合，无法构成三角形');
      return fmt(area, 3) + ' m²';
    });

  // 6. 四边形面积（坐标法）：顶点须按边界顺序（顺时针或逆时针）给出
  function cross(ax, ay, bx, by, cx, cy) {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  }
  function onSegment(ax, ay, bx, by, px, py) {
    return Math.min(ax, bx) <= px && px <= Math.max(ax, bx) &&
           Math.min(ay, by) <= py && py <= Math.max(ay, by);
  }
  function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    var EPS = 1e-12;
    var o1 = cross(ax, ay, bx, by, cx, cy), o2 = cross(ax, ay, bx, by, dx, dy);
    var o3 = cross(cx, cy, dx, dy, ax, ay), o4 = cross(cx, cy, dx, dy, bx, by);
    function sgn(v) { return v > EPS ? 1 : (v < -EPS ? -1 : 0); }
    var s1 = sgn(o1), s2 = sgn(o2), s3 = sgn(o3), s4 = sgn(o4);
    if (s1 * s2 < 0 && s3 * s4 < 0) return true;
    if (s1 === 0 && onSegment(ax, ay, bx, by, cx, cy)) return true;
    if (s2 === 0 && onSegment(ax, ay, bx, by, dx, dy)) return true;
    if (s3 === 0 && onSegment(cx, cy, dx, dy, ax, ay)) return true;
    if (s4 === 0 && onSegment(cx, cy, dx, dy, bx, by)) return true;
    return false;
  }
  calc('map-quad-area', 'geo', '四边形面积（坐标法）',
    'x1 m,y1 m,x2 m,y2 m,x3 m,y3 m,x4 m,y4 m（按边界顺序）', '0,0,40,0,40,30,0,30',
    function (x1, y1, x2, y2, x3, y3, x4, y4) {
      var pts = [[x1, y1], [x2, y2], [x3, y3], [x4, y4]];
      pts.forEach(function (p) { finite('顶点 x 坐标', p[0]); finite('顶点 y 坐标', p[1]); });
      for (var i = 0; i < 4; i++) {
        for (var j = i + 1; j < 4; j++) {
          if (pts[i][0] === pts[j][0] && pts[i][1] === pts[j][1]) {
            throw new Error('四边形存在重复顶点，请检查坐标');
          }
        }
      }
      // 对边 1-2 与 3-4、2-3 与 4-1 不得相交（含端点接触）
      if (segIntersect(x1, y1, x2, y2, x3, y3, x4, y4) ||
          segIntersect(x2, y2, x3, y3, x4, y4, x1, y1)) {
        throw new Error('四边形自相交或退化，请按边界顺序输入四个顶点');
      }
      var sum = x1 * y2 - x2 * y1 + x2 * y3 - x3 * y2 + x3 * y4 - x4 * y3 + x4 * y1 - x1 * y4;
      var area = 0.5 * Math.abs(sum);
      if (!(area > 1e-12)) throw new Error('四边形退化（面积为零），无法计算面积');
      return fmt(area, 3) + ' m²';
    });

  // 7. 水平角：由后视顺时针转到前视的夹角 = (前视方位角 - 后视方位角) mod 360
  calc('map-horizontal-angle', 'geo', '两方位角求水平角', '后视方位角°,前视方位角°', '30,110',
    function (backAz, foreAz) {
      var b = angle360('后视方位角', backAz);
      var f = angle360('前视方位角', foreAz);
      var diff = +norm360(f - b).toFixed(8);
      if (diff === 0 || diff >= 360) throw new Error('两方位角重合（差小于 1e-8°），无法构成水平角');
      return diff + '°';
    });

  // 8. 方位角推算：右转（顺时针）水平角为正，结果归算到 [0,360)
  calc('map-azimuth-transfer', 'geo', '方位角推算', '已知方位角°,右转水平角°', '350,20',
    function (az, turn) {
      var a = angle360('已知方位角', az);
      var t = angle360('右转水平角', turn);
      return roundAz(a + t) + '°';
    });

  // 9. 方位角转象限角（罗盘式表述），边界方位给正方向名称
  calc('map-azimuth-quadrant', 'geo', '方位角转象限角', '坐标方位角°（0–360）', '135',
    function (az) {
      var a = roundAz(angle360('坐标方位角', az));
      if (a === 0) return '正北';
      if (a === 90) return '正东';
      if (a === 180) return '正南';
      if (a === 270) return '正西';
      if (a < 90) return '北偏东 ' + (+a.toFixed(8)) + '°';
      if (a < 180) return '南偏东 ' + (+(180 - a).toFixed(8)) + '°';
      if (a < 270) return '南偏西 ' + (+(a - 180).toFixed(8)) + '°';
      return '北偏西 ' + (+(360 - a).toFixed(8)) + '°';
    });

  // 10. 坡度换算：坡度 % = 高差/水平距离×100；坡角 atan(高差/水平距离)；斜坡 1:m（竖向:水平）
  calc('map-slope', 'geo', '坡度换算', '高差 m（上坡为正）,水平距离 m', '3,4',
    function (dh, hd) {
      finite('高差', dh); pos('水平距离', hd);
      if (dh === 0) return '0%（坡角 0°，水平）';
      var grade = dh / hd * 100;
      var ang = deg(Math.atan2(dh, hd));
      var ratio = hd / Math.abs(dh);
      return fmt(grade, 2) + '%（坡角 ' + fmt(ang, 2) + '°，斜坡 1:' + fmt(ratio, 2) + '）';
    });

  // 11. 视距测量（近似）：D = 100·l·cos²α，h = D·tanα + i - v
  calc('map-stadia', 'geo', '视距测量（平距与高差）',
    '上丝读数 m,下丝读数 m,中丝读数 m,竖直角°,仪器高 m', '1.845,1.455,1.65,2,1.5',
    function (upper, lower, middle, alphaDeg, instH) {
      pos('上丝读数', upper); pos('下丝读数', lower); pos('中丝读数', middle);
      finite('竖直角', alphaDeg);
      nonneg('仪器高', instH);
      if (Math.abs(alphaDeg) >= 90) throw new Error('竖直角须在 -90° 到 90° 之间（不含端点）');
      if (!(upper > lower)) throw new Error('上丝读数必须大于下丝读数');
      if (middle < lower || middle > upper) throw new Error('中丝读数应介于下丝与上丝之间');
      var l = upper - lower;
      var ca = Math.cos(rad(alphaDeg));
      var D = 100 * l * ca * ca;
      var dh = D * Math.tan(rad(alphaDeg)) + instH - middle;
      if (Math.abs(dh) < 1e-12) dh = 0;
      return '水平距离 ' + fmt(D, 3) + ' m，高差 ' + fmt(dh, 3) + ' m（视距近似，K=100）';
    });

  // 12. 平均断面法土方量（近似）：V = (A1 + A2) / 2 × L
  calc('map-earthwork', 'geo', '断面法土方量', '断面1面积 m²,断面2面积 m²,断面间距 m', '12.5,18.3,20',
    function (a1, a2, len) {
      nonneg('断面1面积', a1); nonneg('断面2面积', a2); pos('断面间距', len);
      return fmt((a1 + a2) / 2 * len, 2) + ' m³（平均断面法近似）';
    });

  // ---------- 地图比例尺 ----------

  // 13. 图上距离 → 实地距离：实地 m = 图上 cm / 100 × N
  calc('map-scale-ground', 'geo', '图上距离求实地距离', '图上距离 cm,比例尺分母 N（1:N）', '2.5,50000',
    function (mapCm, denom) {
      pos('图上距离', mapCm); finite('比例尺分母', denom);
      if (denom < 1) throw new Error('比例尺分母须不小于 1（仅支持 1:N 缩小比例尺）');
      var groundM = mapCm / 100 * denom;
      return fmt(groundM, 2) + ' m（' + fmt(groundM / 1000, 3) + ' km）';
    });

  // 14. 实地距离 → 图上距离：图上 cm = 实地 m × 100 / N
  calc('map-ground-map', 'geo', '实地距离求图上距离', '实地距离 m,比例尺分母 N（1:N）', '1250,50000',
    function (groundM, denom) {
      pos('实地距离', groundM); finite('比例尺分母', denom);
      if (denom < 1) throw new Error('比例尺分母须不小于 1（仅支持 1:N 缩小比例尺）');
      return sig(groundM * 100 / denom, 8) + ' cm';
    });

  // 15. 求比例尺分母：N = 实地 cm / 图上 cm
  calc('map-scale-denom', 'geo', '求比例尺分母', '图上距离 cm,实地距离 m', '2.5,1250',
    function (mapCm, groundM) {
      pos('图上距离', mapCm); pos('实地距离', groundM);
      var n = groundM * 100 / mapCm;
      if (!(n >= 1)) throw new Error('算得比例尺分母小于 1，请检查单位（本工具仅支持 1:N，N≥1）');
      return '1:' + fmt(n, 2);
    });

  // ---------- 地理坐标 ----------

  // 16. 度分秒 → 十进制度：分、秒为非负的绝对值，符号由“度”决定
  calc('map-dms-deg', 'geo', '度分秒转十进制度',
    '度°（带符号，-180–180）,分′（0–59）,秒″（0–59）', '116,23,29',
    function (d, m, s) {
      finite('度', d); finite('分', m); finite('秒', s);
      if (d < -180 || d > 180) throw new Error('度须在 -180° 到 180° 之间');
      if (m < 0 || m >= 60) throw new Error('分须在 0 到 60 之间（不含 60）');
      if (s < 0 || s >= 60) throw new Error('秒须在 0 到 60 之间（不含 60）');
      if (Math.abs(d) === 180 && (m !== 0 || s !== 0)) throw new Error('度分秒合计不能超过 ±180°');
      var negZero = (d === 0 && 1 / d < 0);
      var sign = (d < 0 || negZero) ? -1 : 1;
      var val = d + sign * (m / 60 + s / 3600);
      return fmt(val, 8) + '°';
    });

  // 17. 十进制度 → 度分秒（秒保留两位小数，四舍五入，自动处理 60″ 进位）
  calc('map-deg-dms', 'geo', '十进制度转度分秒', '十进制度°（-180–180）', '116.39138889',
    function (x) {
      finite('十进制度', x);
      if (x < -180 || x > 180) throw new Error('十进制度须在 -180° 到 180° 之间');
      var sign = x < 0 ? '-' : '';
      var a = Math.abs(x);
      // 以 0.01″ 为整数单位，避免秒数四舍五入后出现 60″
      var total = Math.round(a * 360000);
      var dd = Math.floor(total / 360000);
      var rem = total - dd * 360000;
      var mm = Math.floor(rem / 6000);
      var ss = (rem - mm * 6000) / 100;
      return sign + dd + '°' + mm + '′' + fmt(ss, 2) + '″';
    });

  // 18. 经纬度球面距离（Haversine，球面近似，R=6371.0088 km）
  calc('map-haversine', 'geo', '经纬度球面距离',
    '纬度1°（-90–90）,经度1°（-180–180）,纬度2°,经度2°', '39.9042,116.4074,31.2304,121.4737',
    function (lat1, lon1, lat2, lon2) {
      lat('纬度1', lat1); lon('经度1', lon1); lat('纬度2', lat2); lon('经度2', lon2);
      var p1 = rad(lat1), p2 = rad(lat2), dp = rad(lat2 - lat1), dl = rad(lon2 - lon1);
      var a = Math.sin(dp / 2) * Math.sin(dp / 2) +
              Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
      a = Math.min(1, Math.max(0, a));
      var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return fmt(EARTH_R_KM * c, 3) + ' km（球面近似）';
    });

  // 19. 大圆初始方位角（球面近似）：自北向顺时针 0–360°，起点在极点或两点重合/对跖时无定义
  calc('map-geo-bearing', 'geo', '经纬度大圆初始方位角',
    '纬度1°（-90–90）,经度1°（-180–180）,纬度2°,经度2°', '39.9042,116.4074,31.2304,121.4737',
    function (lat1, lon1, lat2, lon2) {
      lat('纬度1', lat1); lon('经度1', lon1); lat('纬度2', lat2); lon('经度2', lon2);
      if (Math.abs(lat1) === 90) throw new Error('起点位于极点，大圆初始方位角无定义');
      var dlDeg = lon2 - lon1;
      while (dlDeg > 180) dlDeg -= 360;
      while (dlDeg <= -180) dlDeg += 360;
      if (lat1 === lat2 && dlDeg === 0) throw new Error('两点重合，大圆初始方位角无定义');
      var p1 = rad(lat1), p2 = rad(lat2), dl = rad(dlDeg);
      var y = Math.sin(dl) * Math.cos(p2);
      var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
      if (Math.abs(x) < 1e-15 && Math.abs(y) < 1e-15) {
        throw new Error('两点互为对跖点（或极近重合），大圆初始方位角无定义');
      }
      return roundAz(deg(Math.atan2(y, x))) + '°（大圆初始方位角，球面近似）';
    });

  // 20. 球面大圆终点坐标（球面近似）：距离在半周长（约 20015 km）以内，经度归算到 [-180,180)
  calc('map-geo-destination', 'geo', '大圆终点坐标',
    '起点纬度°（-90–90）,起点经度°（-180–180）,方位角°,距离 km（0–20015）', '39.9042,116.4074,90,100',
    function (lat1, lon1, bearing, distKm) {
      lat('起点纬度', lat1); lon('起点经度', lon1);
      var b = angle360('方位角', bearing);
      finite('距离', distKm);
      if (distKm < 0 || distKm > 20015) throw new Error('距离须在 0 到 20015 km 之间（不超过地球半周长）');
      var p1 = rad(lat1), l1 = rad(lon1), th = rad(b);
      var delta = distKm / EARTH_R_KM;
      var sinP2 = Math.sin(p1) * Math.cos(delta) + Math.cos(p1) * Math.sin(delta) * Math.cos(th);
      sinP2 = Math.max(-1, Math.min(1, sinP2));
      var p2 = Math.asin(sinP2);
      var l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(delta) * Math.cos(p1),
        Math.cos(delta) - Math.sin(p1) * Math.sin(p2));
      var latOut = deg(p2);
      var lonOut = ((deg(l2) + 180) % 360 + 360) % 360 - 180;
      return '纬度 ' + fmt(latOut, 6) + '°，经度 ' + fmt(lonOut, 6) + '°（球面近似）';
    });

  // ---------- Node 自测：模拟 calc 按 fn.length 解析逗号数字 ----------
  if (tests) {
    var pass = 0, fail = 0;

    function ok(cond, msg) {
      if (cond) { pass += 1; console.log('OK   ' + msg); }
      else { fail += 1; console.log('FAIL ' + msg); }
    }
    function callFn(fn, input) {
      var args = input.split(',').slice(0, fn.length).map(Number);
      return fn.apply(null, args);
    }
    function expectValue(id, input, want) {
      var fn = byId[id];
      if (!fn) { fail += 1; console.log('FAIL 未注册 ' + id); return; }
      try {
        var out = callFn(fn, input);
        ok(out === want, id + '(' + input + ') = ' + out + (out === want ? '' : '，期望 ' + want));
      } catch (e) {
        fail += 1; console.log('FAIL ' + id + '(' + input + ') 意外报错：' + e.message);
      }
    }
    function expectError(id, input, note) {
      var fn = byId[id];
      if (!fn) { fail += 1; console.log('FAIL 未注册 ' + id); return; }
      try {
        var out = callFn(fn, input);
        fail += 1; console.log('FAIL ' + id + '(' + input + ') 应报错（' + note + '），却得到 ' + out);
      } catch (e) {
        ok(true, id + '(' + input + ') 已拦截 ' + note + '：' + e.message);
      }
    }

    var byId = {};
    tests.forEach(function (t) {
      if (byId[t.id]) { fail += 1; console.log('FAIL 重复 id：' + t.id); }
      byId[t.id] = t.fn;
    });

    // 元数据：20 项、cat=geo、id 以 map- 开头
    ok(tests.length === 20, '工具数量为 20（实际 ' + tests.length + '）');
    tests.forEach(function (t) {
      ok(t.id.indexOf('map-') === 0 && t.cat === 'geo', '命名/分类：' + t.id + ' → ' + t.cat);
      ok(/[\u4e00-\u9fa5]/.test(t.title) && /[\u4e00-\u9fa5]/.test(t.params), '中文标题与中文参数说明：' + t.id);
    });

    // 示例与精确期望值（示例输入必须能直接算出如下结果）
    expectValue('map-distance', '0,0,10,30,40,130', '斜距 130 m，平距 50 m，高差 120 m');
    expectValue('map-distance', '5,5,5,5,5,5', '斜距 0 m，平距 0 m，高差 0 m');
    expectValue('map-azimuth', '0,0,1,1', '45°');
    expectValue('map-azimuth', '0,0,1,0', '90°');
    expectValue('map-azimuth', '0,0,0,-1', '180°');
    expectValue('map-azimuth', '0,0,-1,0', '270°');
    expectValue('map-forward', '1000,2000,100,90', 'x=1100 m，y=2000 m');
    expectValue('map-forward', '0,0,100,0', 'x=0 m，y=100 m');
    expectValue('map-leveling', '1.532,1.205,50', '50.327 m（高差 +0.327 m）');
    expectValue('map-triangle-area', '0,0,4,0,0,3', '6 m²');
    expectValue('map-quad-area', '0,0,40,0,40,30,0,30', '1200 m²');
    expectValue('map-horizontal-angle', '30,110', '80°');
    expectValue('map-horizontal-angle', '350,10', '20°');
    expectValue('map-azimuth-transfer', '350,20', '10°');
    expectValue('map-azimuth-transfer', '90,180', '270°');
    expectValue('map-azimuth-transfer', '0,360', '0°');
    expectValue('map-azimuth-quadrant', '135', '南偏东 45°');
    expectValue('map-azimuth-quadrant', '0', '正北');
    expectValue('map-azimuth-quadrant', '90', '正东');
    expectValue('map-azimuth-quadrant', '180', '正南');
    expectValue('map-azimuth-quadrant', '270', '正西');
    expectValue('map-azimuth-quadrant', '225', '南偏西 45°');
    expectValue('map-azimuth-quadrant', '315', '北偏西 45°');
    expectValue('map-slope', '3,4', '75%（坡角 36.87°，斜坡 1:1.33）');
    expectValue('map-slope', '0,4', '0%（坡角 0°，水平）');
    expectValue('map-stadia', '1.845,1.455,1.65,2,1.5', '水平距离 38.952 m，高差 1.21 m（视距近似，K=100）');
    expectValue('map-earthwork', '12.5,18.3,20', '308 m³（平均断面法近似）');
    expectValue('map-scale-ground', '2.5,50000', '1250 m（1.25 km）');
    expectValue('map-ground-map', '1250,50000', '2.5 cm');
    expectValue('map-scale-denom', '2.5,1250', '1:50000');
    expectValue('map-dms-deg', '116,23,29', '116.39138889°');
    expectValue('map-dms-deg', '-0,30,0', '-0.5°');
    expectValue('map-dms-deg', '-33,52,7', '-33.86861111°');
    expectValue('map-deg-dms', '116.39138889', '116°23′29″');
    expectValue('map-deg-dms', '-33.86861111', '-33°52′7″');
    expectValue('map-deg-dms', '-0.5', '-0°30′0″');
    expectValue('map-haversine', '30,120,30,120', '0 km（球面近似）');
    expectValue('map-geo-destination', '0,0,90,111.19508', '纬度 0°，经度 1°（球面近似）');
    expectValue('map-geo-bearing', '0,0,1,0', '0°（大圆初始方位角，球面近似）');
    expectValue('map-geo-bearing', '0,0,0,1', '90°（大圆初始方位角，球面近似）');

    // 球面工具的示例（覆盖中国城市与跨日期变更线）
    var exBeijing = callFn(byId['map-haversine'], '39.9042,116.4074,31.2304,121.4737');
    ok(/^1\d{3}\.\d{3} km（球面近似）$/.test(exBeijing), 'map-haversine 示例量级正确：' + exBeijing);
    var brBeijing = callFn(byId['map-geo-bearing'], '39.9042,116.4074,31.2304,121.4737');
    ok(/^\d{1,3}\.\d+°（大圆初始方位角，球面近似）$/.test(brBeijing), 'map-geo-bearing 示例格式正确：' + brBeijing);
    var destBeijing = callFn(byId['map-geo-destination'], '39.9042,116.4074,90,100');
    ok(/^纬度 39\.\d+°，经度 117\.\d+°（球面近似）$/.test(destBeijing), 'map-geo-destination 示例量级正确：' + destBeijing);
    // 跨越 180° 经线后经度应回到西半球（-180–180）
    var dateline = callFn(byId['map-geo-destination'], '0,179.5,90,111.195');
    ok(/经度 -179\.\d+°/.test(dateline), 'map-geo-destination 跨日界线归一化：' + dateline);
    // 正东 100 km 应比起点纬度略低（大圆性质）
    var east = callFn(byId['map-geo-destination'], '39.9042,116.4074,90,100');
    var latNum = Number(east.match(/纬度 (-?\d+\.\d+)°/)[1]);
    ok(latNum < 39.9042 && latNum > 39.8, 'map-geo-destination 大圆东行纬度略降：' + latNum);

    // 定义域与退化情形校验
    expectError('map-distance', '0,0,abc,4', '非数字');
    expectError('map-azimuth', '5,5,5,5', '两点重合');
    expectError('map-forward', '0,0,0,45', '距离为 0');
    expectError('map-forward', '0,0,100,361', '方位角越界');
    expectError('map-forward', '0,0,100,-1', '方位角为负');
    expectError('map-leveling', '1.5,-0.1,50', '读数不能为负');
    expectError('map-triangle-area', '0,0,1,1,2,2', '三点共线');
    expectError('map-quad-area', '0,0,40,0,0,30,40,30', '四边形自相交');
    expectError('map-quad-area', '0,0,40,0,40,30,0,0', '重复顶点');
    expectError('map-horizontal-angle', '30,30', '两方位角相同');
    expectError('map-horizontal-angle', '0,360', '0° 与 360° 等价');
    expectError('map-horizontal-angle', '30,400', '前视方位角越界');
    expectError('map-azimuth-transfer', '-10,20', '已知方位角为负');
    expectError('map-azimuth-quadrant', '361', '方位角越界');
    expectError('map-slope', '3,0', '水平距离为 0');
    expectError('map-stadia', '1.455,1.845,1.65,2,1.5', '上丝小于下丝');
    expectError('map-stadia', '1.845,1.455,1.9,2,1.5', '中丝超出上下丝');
    expectError('map-stadia', '1.845,1.455,1.65,90,1.5', '竖直角端点');
    expectError('map-stadia', '1.845,1.455,1.65,2,-1.5', '仪器高为负');
    expectError('map-earthwork', '12.5,-18.3,20', '面积为负');
    expectError('map-earthwork', '12.5,18.3,0', '间距为 0');
    expectError('map-scale-ground', '2.5,0', '比例尺分母为 0');
    expectError('map-scale-ground', '2.5,0.5', '比例尺分母小于 1');
    expectError('map-ground-map', '0,50000', '实地距离为 0');
    expectError('map-ground-map', '1250,0.5', '比例尺分母小于 1');
    expectError('map-scale-denom', '2.5,0.01', '实算比例尺分母小于 1');
    expectError('map-scale-denom', '0,1250', '图上距离为 0');
    expectError('map-dms-deg', '116,60,0', '分越界');
    expectError('map-dms-deg', '116,23,60', '秒越界');
    expectError('map-dms-deg', '116,-1,0', '分为负');
    expectError('map-dms-deg', '180,0,1', '合计超过 180°');
    expectError('map-dms-deg', '-181,0,0', '度越界');
    expectError('map-deg-dms', '180.1', '十进制度越界');
    expectError('map-haversine', '91,0,0,0', '纬度越界');
    expectError('map-haversine', '0,181,0,0', '经度越界');
    expectError('map-geo-bearing', '30,120,30,120', '两点重合');
    expectError('map-geo-bearing', '90,0,0,0', '起点在极点');
    expectError('map-geo-bearing', '0,0,0,180', '对跖点');
    expectError('map-geo-destination', '91,0,90,10', '起点纬度越界');
    expectError('map-geo-destination', '0,0,361,10', '方位角越界');
    expectError('map-geo-destination', '0,0,90,-1', '距离为负');
    expectError('map-geo-destination', '0,0,90,30000', '距离超过半周长');

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
