/* astronomy.js — 天文与轨道力学教学计算（20 项，不含光学）
   依赖父级全局 calc(id, cat, 名称, 参数说明, 默认参数, fn)。
   长度默认 km、时间默认 s；其余单位见各条参数说明。 */
(function () {
  'use strict';

  const PI = Math.PI;
  const G = 6.674e-11; // m³/(kg·s²)

  const fmt = x => {
    if (!Number.isFinite(x)) throw new Error('计算结果不是有限数值');
    return String(+x.toPrecision(8));
  };
  const out = (x, unit) => fmt(x) + ' ' + unit;
  const pos = (name, x) => { if (!(x > 0)) throw new Error(name + '必须大于 0'); };
  const ell = e => { if (!(e >= 0 && e < 1)) throw new Error('偏心率必须在 [0,1) 内'); };

  calc('astro-v', 'astro', '圆轨道速度',
    '引力参数 km³/s²,轨道半径 km', '398600,7000',
    (mu, r) => {
      pos('引力参数', mu); pos('轨道半径', r);
      return out(Math.sqrt(mu / r), 'km/s');
    });

  calc('astro-period', 'astro', '圆轨道周期',
    '引力参数 km³/s²,轨道半径 km', '398600,7000',
    (mu, r) => {
      pos('引力参数', mu); pos('轨道半径', r);
      return out(2 * PI * Math.sqrt(r * r * r / mu), 's');
    });

  calc('astro-escape', 'astro', '逃逸速度',
    '引力参数 km³/s²,轨道半径 km', '398600,7000',
    (mu, r) => {
      pos('引力参数', mu); pos('轨道半径', r);
      return out(Math.sqrt(2 * mu / r), 'km/s');
    });

  calc('astro-surface-g', 'astro', '表面重力加速度',
    '引力参数 km³/s²,天体半径 km', '398600,6371',
    (mu, R) => {
      pos('引力参数', mu); pos('天体半径', R);
      return out(mu / (R * R) * 1000, 'm/s²');
    });

  calc('astro-vis-viva', 'astro', '活力公式速度',
    '引力参数 km³/s²,当前距离 km,半长轴 km（双曲线取负）', '398600,7000,8000',
    (mu, r, a) => {
      pos('引力参数', mu); pos('当前距离', r);
      if (a === 0) throw new Error('半长轴不能为 0');
      const q = 2 / r - 1 / a;
      if (q < 0) throw new Error('该轨道参数下速度无实数解');
      return out(Math.sqrt(mu * q), 'km/s');
    });

  calc('astro-kepler3', 'astro', '开普勒第三定律（求半长轴）',
    '引力参数 km³/s²,轨道周期 s', '398600,86164',
    (mu, T) => {
      pos('引力参数', mu); pos('轨道周期', T);
      return out(Math.cbrt(mu * T * T / (4 * PI * PI)), 'km');
    });

  calc('astro-hohmann-dv', 'astro', '霍曼转移总速度增量',
    '引力参数 km³/s²,起始半径 km,目标半径 km', '398600,7000,42164',
    (mu, r1, r2) => {
      pos('引力参数', mu); pos('起始半径', r1); pos('目标半径', r2);
      const v1 = Math.sqrt(mu / r1);
      const v2 = Math.sqrt(mu / r2);
      const dv1 = Math.abs(v1 * (Math.sqrt(2 * r2 / (r1 + r2)) - 1));
      const dv2 = Math.abs(v2 * (1 - Math.sqrt(2 * r1 / (r1 + r2))));
      return out(dv1 + dv2, 'km/s');
    });

  calc('astro-hohmann-time', 'astro', '霍曼转移时间',
    '引力参数 km³/s²,起始半径 km,目标半径 km', '398600,7000,42164',
    (mu, r1, r2) => {
      pos('引力参数', mu); pos('起始半径', r1); pos('目标半径', r2);
      const a = (r1 + r2) / 2;
      return out(PI * Math.sqrt(a * a * a / mu) / 3600, 'h');
    });

  calc('astro-energy', 'astro', '比轨道能量',
    '引力参数 km³/s²,半长轴 km（双曲线取负）', '398600,8000',
    (mu, a) => {
      pos('引力参数', mu);
      if (a === 0) throw new Error('半长轴不能为 0');
      return out(-mu / (2 * a), 'km²/s²');
    });

  calc('astro-h', 'astro', '比角动量',
    '引力参数 km³/s²,半长轴 km,偏心率（0≤e<1）', '398600,8000,0.1',
    (mu, a, e) => {
      pos('引力参数', mu); pos('半长轴', a); ell(e);
      return out(Math.sqrt(mu * a * (1 - e * e)), 'km²/s');
    });

  calc('astro-periapsis', 'astro', '近拱点距离',
    '半长轴 km,偏心率（0≤e<1）', '8000,0.1',
    (a, e) => {
      pos('半长轴', a); ell(e);
      return out(a * (1 - e), 'km');
    });

  calc('astro-apoapsis', 'astro', '远拱点距离',
    '半长轴 km,偏心率（0≤e<1）', '8000,0.1',
    (a, e) => {
      pos('半长轴', a); ell(e);
      return out(a * (1 + e), 'km');
    });

  calc('astro-ecc', 'astro', '偏心率（由近远拱点）',
    '远拱点距离 km,近拱点距离 km', '9000,7000',
    (ra, rp) => {
      pos('远拱点距离', ra); pos('近拱点距离', rp);
      if (ra < rp) throw new Error('远拱点不得小于近拱点');
      return out((ra - rp) / (ra + rp), '无量纲');
    });

  calc('astro-mean-motion', 'astro', '平均角速度',
    '引力参数 km³/s²,半长轴 km', '398600,8000',
    (mu, a) => {
      pos('引力参数', mu); pos('半长轴', a);
      return out(Math.sqrt(mu / (a * a * a)), 'rad/s');
    });

  calc('astro-hill', 'astro', '希尔球半径',
    '中心天体距离 km,伴天体质量 kg,中心天体质量 kg', '150000000,5.972e24,1.989e30',
    (a, m, M) => {
      pos('中心天体距离', a); pos('伴天体质量', m); pos('中心天体质量', M);
      return out(a * Math.cbrt(m / (3 * M)), 'km');
    });

  calc('astro-roche', 'astro', '洛希极限（刚体近似）',
    '天体半径 km,主星密度,伴星密度（两者同单位即可）', '6371,5.51,3.34',
    (R, rhoM, rhom) => {
      pos('天体半径', R); pos('主星密度', rhoM); pos('伴星密度', rhom);
      return out(2.44 * R * Math.cbrt(rhoM / rhom), 'km');
    });

  calc('astro-tidal', 'astro', '潮汐加速度差',
    '引力参数 km³/s²,天体半径 km,轨道距离 km', '4902.8,6371,384400',
    (mu, R, r) => {
      pos('引力参数', mu); pos('天体半径', R); pos('轨道距离', r);
      return out(2 * mu * R / (r * r * r) * 1000, 'm/s²');
    });

  calc('astro-synodic', 'astro', '会合周期',
    '周期 1 d,周期 2 d', '365.25,27.32',
    (T1, T2) => {
      pos('周期 1', T1); pos('周期 2', T2);
      if (T1 === T2) throw new Error('两个周期不能相等');
      return out(T1 * T2 / Math.abs(T1 - T2), 'd');
    });

  calc('astro-angular-radius', 'astro', '角半径',
    '天体半径,距离（两者同长度单位）', '6371,384400',
    (R, d) => {
      pos('天体半径', R); pos('距离', d);
      if (R > d) throw new Error('天体半径不得大于距离');
      return out(Math.asin(R / d) * 180 / PI, '°');
    });

  calc('astro-freefall', 'astro', '自由落体时标',
    '密度 g/cm³', '1',
    rho => {
      pos('密度', rho);
      return out(Math.sqrt(3 * PI / (32 * G * rho * 1000)), 's');
    });
})();
