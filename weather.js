/* weather.js — 气象数据与气候统计教学计算（20 项，cat=physics，id=met-*）
   依赖父级全局 calc(id, cat, 名称, 参数说明, 示例, fn)；仅作教学估算，不含安全建议。 */
(function () {
  'use strict';

  const PI = Math.PI;
  const RD = 287.05;          // 干空气比气体常数 J/(kg·K)
  const CP = 1004.5;          // 定压比热 J/(kg·K)
  const G0 = 9.80665;         // 标准重力加速度 m/s²
  const OMEGA = 7.2921159e-5; // 地球自转角速度 rad/s
  const T_LO = -50, T_HI = 60;
  const A = 17.62, B = 243.12; // 马格努斯系数（水面）

  const fmt = (x, digits = 8) => {
    if (!Number.isFinite(x)) throw new Error('计算结果不是有限数值');
    const y = +x.toPrecision(digits);
    return String(Object.is(y, -0) ? 0 : y);
  };
  const out = (x, unit, digits) => fmt(x, digits) + ' ' + unit;
  const snap = (x, eps = 1e-12) => (Math.abs(x) < eps ? 0 : x);
  const within = (name, x, lo, hi) => {
    if (!(x >= lo && x <= hi)) throw new Error(name + '须在 [' + lo + ', ' + hi + '] 内');
    return x;
  };
  const positive = (name, x, hi) => {
    if (!(x > 0 && x <= hi)) throw new Error(name + '须在 (0, ' + hi + '] 内');
    return x;
  };
  const es = t => 6.112 * Math.exp(A * t / (B + t)); // hPa
  const windUV = (speed, dir) => {
    const rad = dir * PI / 180;
    return [-speed * Math.sin(rad), -speed * Math.cos(rad)];
  };

  // 气温与气候统计
  calc('met-diurnal-range', 'physics', '气温日较差',
    '日最高气温 °C,日最低气温 °C（最高≥最低）', '31.5,22.3',
    (tmax, tmin) => {
      within('日最高气温', tmax, -100, 100);
      within('日最低气温', tmin, -100, 100);
      if (tmax < tmin) throw new Error('日最高气温不得低于日最低气温');
      return out(tmax - tmin, '°C');
    });

  calc('met-annual-range', 'physics', '气温年较差',
    '最热月平均气温 °C,最冷月平均气温 °C（最热≥最冷）', '28.4,-4.6',
    (twarm, tcold) => {
      within('最热月平均气温', twarm, -100, 100);
      within('最冷月平均气温', tcold, -100, 100);
      if (twarm < tcold) throw new Error('最热月平均气温不得低于最冷月平均气温');
      return out(twarm - tcold, '°C');
    });

  calc('met-gdd', 'physics', '有效积温',
    '日平均气温 °C,下限温度 °C,天数 d；GDD=max(T−Tb,0)×d', '22.5,10,30',
    (t, base, days) => {
      within('日平均气温', t, -100, 100);
      within('下限温度', base, -100, 100);
      positive('天数', days, 3660);
      return out(Math.max(t - base, 0) * days, '°C·d');
    });

  calc('met-temp-trend', 'physics', '气温倾向率（5 年）',
    '5 个等间隔年平均气温 °C；最小二乘线性趋势', '15.2,15.8,16.1,16.9,17.4',
    (y1, y2, y3, y4, y5) => {
      const ys = [y1, y2, y3, y4, y5];
      ys.forEach((y, i) => within('第 ' + (i + 1) + ' 年气温', y, -100, 100));
      const mean = (y1 + y2 + y3 + y4 + y5) / 5;
      let cov = 0;
      for (let i = 0; i < 5; i++) cov += (i - 2) * (ys[i] - mean);
      const slope = cov / 10;
      return out(slope, '°C/年') + '（' + out(slope * 10, '°C/10年') + '）';
    });

  calc('met-precip-anomaly', 'physics', '降水距平百分率',
    '某期降水量 mm,常年同期降水量 mm（常年>0）', '180,250',
    (p, normal) => {
      within('某期降水量', p, 0, 100000);
      positive('常年同期降水量', normal, 100000);
      return out((p - normal) / normal * 100, '%');
    });

  calc('met-aridity', 'physics', '德马东干燥度',
    '年降水量 mm,年平均气温 °C（气温>−10；I=P/(T+10)）', '600,15',
    (p, t) => {
      within('年降水量', p, 0, 20000);
      within('年平均气温', t, -10, 60);
      if (t <= -10) throw new Error('年平均气温须大于 -10 °C');
      return fmt(p / (t + 10));
    });

  // 湿度与大气热力学
  calc('met-dewpoint', 'physics', '露点温度',
    '气温 °C,相对湿度 %（0<RH≤100；马格努斯公式）', '25,60',
    (t, rh) => {
      within('气温', t, T_LO, T_HI);
      if (!(rh > 0 && rh <= 100)) throw new Error('相对湿度须在 (0, 100] % 内');
      const g = Math.log(rh / 100) + A * t / (B + t);
      return out(B * g / (A - g), '°C');
    });

  calc('met-rh-dewpoint', 'physics', '相对湿度（露点法）',
    '气温 °C,露点温度 °C（露点≤气温；马格努斯公式）', '25,16',
    (t, td) => {
      within('气温', t, T_LO, T_HI);
      within('露点温度', td, T_LO, T_HI);
      if (td > t) throw new Error('露点温度不得高于气温');
      const gd = A * td / (B + td), gt = A * t / (B + t);
      return out(Math.min(100, 100 * Math.exp(gd - gt)), '%');
    });

  calc('met-es', 'physics', '饱和水汽压',
    '气温 °C（−50~60；水面，马格努斯公式）', '20',
    t => {
      within('气温', t, T_LO, T_HI);
      return out(es(t), 'hPa');
    });

  calc('met-vpd', 'physics', '饱和水汽压差（VPD）',
    '气温 °C,相对湿度 %（0≤RH≤100；es×(1−RH/100)）', '30,40',
    (t, rh) => {
      within('气温', t, T_LO, T_HI);
      within('相对湿度', rh, 0, 100);
      return out(es(t) * (1 - rh / 100), 'hPa');
    });

  calc('met-specific-humidity', 'physics', '比湿',
    '气温 °C,相对湿度 %,气压 hPa（500~1100）', '25,60,1000',
    (t, rh, p) => {
      within('气温', t, T_LO, T_HI);
      if (!(rh > 0 && rh <= 100)) throw new Error('相对湿度须在 (0, 100] % 内');
      within('气压', p, 500, 1100);
      const e = es(t) * rh / 100;
      return out(0.622 * e / (p - 0.378 * e) * 1000, 'g/kg');
    });

  calc('met-moist-density', 'physics', '湿空气密度',
    '气压 hPa,气温 °C,相对湿度 %（0≤RH≤100）', '1000,25,60',
    (p, t, rh) => {
      within('气压', p, 500, 1100);
      within('气温', t, T_LO, T_HI);
      within('相对湿度', rh, 0, 100);
      const e = es(t) * rh / 100;
      const rho = (p * 100 - 0.378 * e * 100) / (RD * (t + 273.15));
      return out(rho, 'kg/m³');
    });

  calc('met-theta', 'physics', '位温',
    '气温 °C,气压 hPa（100~1100；参考气压 1000 hPa）', '20,850',
    (t, p) => {
      within('气温', t, -80, 60);
      within('气压', p, 100, 1100);
      const theta = (t + 273.15) * Math.pow(1000 / p, RD / CP);
      return out(theta, 'K');
    });

  calc('met-lcl', 'physics', '抬升凝结高度',
    '气温 °C,露点温度 °C（露点≤气温；经验估算 125 m/°C）', '25,16',
    (t, td) => {
      within('气温', t, T_LO, T_HI);
      within('露点温度', td, T_LO, T_HI);
      if (td > t) throw new Error('露点温度不得高于气温');
      return out(125 * (t - td), 'm');
    });

  calc('met-dry-adiabatic', 'physics', '干绝热气温变化',
    '起始气温 °C,垂直位移 m（上升为正；Γd=9.8 °C/km）', '20,1000',
    (t0, dz) => {
      within('起始气温', t0, -80, 60);
      within('垂直位移', dz, -10000, 10000);
      return out(t0 - 9.8 * dz / 1000, '°C');
    });

  calc('met-pressure-alt', 'physics', '气压高度公式',
    '海平面气压 hPa,海拔高度 m,气温 °C（等温大气，0~11000 m）', '1013.25,1500,15',
    (p0, h, t) => {
      within('海平面气压', p0, 800, 1100);
      within('海拔高度', h, 0, 11000);
      within('气温', t, T_LO, 50);
      const p = p0 * Math.exp(-G0 * h / (RD * (t + 273.15)));
      return out(p, 'hPa');
    });

  calc('met-geostrophic', 'physics', '地转风速度',
    '气压梯度 hPa/100km,空气密度 kg/m³,纬度 °（|纬度|=5~90）', '1,1.2,30',
    (grad, rho, lat) => {
      within('气压梯度', grad, 0, 50);
      within('空气密度', rho, 0.5, 2);
      if (!(Math.abs(lat) >= 5 && Math.abs(lat) <= 90))
        throw new Error('纬度绝对值须在 [5, 90] ° 内（避开赤道）');
      const f = 2 * OMEGA * Math.sin(Math.abs(lat) * PI / 180);
      return out(grad / 1000 / (rho * f), 'm/s');
    });

  // 风矢量与降水观测
  calc('met-wind-uv', 'physics', '风矢量分量',
    '风速 m/s,风向 °（气象风向：0=北，顺时针）', '5,90',
    (speed, dir) => {
      within('风速', speed, 0, 120);
      within('风向', dir, 0, 360);
      const [u, v] = windUV(speed, dir);
      return 'u = ' + fmt(snap(u)) + ' m/s，v = ' + fmt(snap(v)) + ' m/s';
    });

  calc('met-wind-combine', 'physics', '风矢量合成（两风）',
    '风速1 m/s,风向1 °,风速2 m/s,风向2 °（气象风向）', '6,0,8,90',
    (v1, d1, v2, d2) => {
      within('风速1', v1, 0, 120);
      within('风向1', d1, 0, 360);
      within('风速2', v2, 0, 120);
      within('风向2', d2, 0, 360);
      const [u1, w1] = windUV(v1, d1), [u2, w2] = windUV(v2, d2);
      const u = u1 + u2, v = w1 + w2;
      const speed = Math.hypot(u, v);
      if (speed < 1e-9) return '静风（0 m/s）';
      let dir = Math.atan2(-u, -v) * 180 / PI;
      if (dir < 0) dir += 360;
      if (dir >= 360 - 1e-9) dir = 0;
      return '风速 ' + fmt(speed) + ' m/s，风向 ' + fmt(dir) + '°';
    });

  calc('met-rain-gauge', 'physics', '雨量筒降水量',
    '收集水量 mL,雨量筒内径 cm（5~50；P=40V/(πD²)）', '300,20',
    (vol, dia) => {
      within('收集水量', vol, 0, 5000);
      within('雨量筒内径', dia, 5, 50);
      return out(40 * vol / (PI * dia * dia), 'mm');
    });
})();
