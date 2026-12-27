/* solar.js — 日照几何、光伏发电量估算、监测与自用率、家庭用电曲线（40 项，eng 分类，id 前缀 solar-）
 * 浏览器经典脚本 IIFE：通过全局 add(id, cat, name, desc, sample, actions) 注册；离线，无外部依赖。
 * 每项只按用户给定参数作数值估算，不含安装、配电安全、收益或投资建议。
 * 输入用英文或中文逗号分隔（多行工具按行输入），单位与限制见每项说明；非法输入抛出中文错误。
 * 直接运行 node solar.js 时使用内置收集器，并执行全部示例、结构检查与边界自测。
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    local[id] = { id, cat, name, desc, sample, actions };
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, String(sample), actions);
  };

  /* ---------- 通用解析、校验与格式化 ---------- */

  const PI = Math.PI;
  const D2R = PI / 180;
  const R2D = 180 / PI;
  const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => i + '时功率');
  const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function fail(message) { throw new Error(message); }

  function parse(input, labels) {
    if (typeof input !== 'string') fail('请输入用逗号分隔的 ' + labels.length + ' 个数值：' + labels.join('、'));
    const text = input.trim();
    if (!text) fail('输入不能为空，请填写 ' + labels.join('、'));
    const parts = text.split(/[,，]/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数值（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个；请用逗号分隔');
    }
    return parts.map((part, index) => {
      const token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不能为空');
      if (!NUMBER.test(token)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不是有效数字：' + token);
      const value = Number(token);
      if (!Number.isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）超出可计算范围');
      return value;
    });
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function inRange(value, min, max, label) {
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function integerInRange(value, min, max, label) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      fail(label + '必须是 ' + min + ' 到 ' + max + ' 之间的整数');
    }
    return value;
  }

  function fmt(value, unit, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    const rounded = Number(value.toPrecision(digits === undefined ? 12 : digits));
    if (!Number.isFinite(rounded)) fail('计算结果超出可计算范围');
    return String(rounded === 0 ? 0 : rounded) + (unit ? ' ' + unit : '');
  }

  const rad = deg => deg * D2R;
  const sinD = deg => Math.sin(deg * D2R);
  const cosD = deg => Math.cos(deg * D2R);
  const tanD = deg => Math.tan(deg * D2R);
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const mod24 = h => ((h % 24) + 24) % 24;
  const mod360 = a => ((a % 360) + 360) % 360;
  const pad2 = n => String(n).padStart(2, '0');

  function formatHMS(hours) {
    let total = Math.round(mod24(hours) * 3600) % 86400;
    const hh = Math.floor(total / 3600);
    const mm = Math.floor((total % 3600) / 60);
    const ss = total % 60;
    return pad2(hh) + ':' + pad2(mm) + ':' + pad2(ss);
  }

  function hourRange(h) {
    return pad2(h) + ':00–' + pad2(h + 1) + ':00';
  }

  /* 太阳赤纬 Cooper 日近似，度 */
  function declination(n) {
    return 23.44 * Math.sin(rad(360 * (284 + n) / 365));
  }

  /* 均时差 Spencer 傅里叶近似，分钟 */
  function equationOfTime(n) {
    const g = 2 * PI * (n - 1) / 365;
    return 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
      - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  }

  function sinAltitude(lat, decl, omega) {
    return sinD(lat) * sinD(decl) + cosD(lat) * cosD(decl) * cosD(omega);
  }

  /* 逐时负荷曲线的一行：24 个 0~10000 的数值（0~23 时功率 kW） */
  function parseCurveLine(line, name) {
    const parts = line.split(/[,，]/);
    if (parts.length !== 24) fail(name + '需要 24 个数值（0~23 时，逗号分隔），实际输入 ' + parts.length + ' 个');
    return parts.map((part, i) => {
      const token = part.trim();
      if (!token) fail(name + '第 ' + (i + 1) + ' 项（' + i + '时）不能为空');
      if (!NUMBER.test(token)) fail(name + '第 ' + (i + 1) + ' 项（' + i + '时）不是有效数字：' + token);
      const value = Number(token);
      if (!Number.isFinite(value)) fail(name + '第 ' + (i + 1) + ' 项（' + i + '时）超出可计算范围');
      if (value < 0 || value > 10000) fail(name + '第 ' + (i + 1) + ' 项（' + i + '时）必须在 0 到 10000 kW 之间');
      return value;
    });
  }

  /* ---------- 一、日照几何（10 项） ---------- */

  add('solar-declination', 'eng', '太阳赤纬角',
    '年积日 N d（整数 1~366，1 月 1 日为 1）；按 Cooper 近似 δ=23.44°×sin[360°×(284+N)/365] 计算太阳赤纬 δ °；仅代表当日平均赤纬，不含日内变化与闰年逐日修正',
    '172', {
      '计算': s => {
        const [n] = parse(s, ['年积日 N']);
        integerInRange(n, 1, 366, '年积日 N');
        return '太阳赤纬 δ = ' + fmt(declination(n), '°') + '（年积日 N = ' + n + '，Cooper 近似）';
      }
    });

  add('solar-eot', 'eng', '均时差',
    '年积日 N d（整数 1~366）；按 Spencer 傅里叶近似计算均时差 EoT min（真太阳时−平太阳时，可为负）；全年适用，近似误差约 1 min，不含长期气候变化',
    '42', {
      '计算': s => {
        const [n] = parse(s, ['年积日 N']);
        integerInRange(n, 1, 366, '年积日 N');
        return '均时差 EoT = ' + fmt(equationOfTime(n), 'min') + '（真太阳时 − 平太阳时；年积日 N = ' + n + '）';
      }
    });

  add('solar-time', 'eng', '真太阳时换算',
    '平太阳时 h（24 h 制，0≤时刻<24）、经度 °E、时区中央经线 °E（均 −180~180）、均时差 min（−30~30）；TST=平太阳时+[4×(经度−中央经线)+EoT]/60，跨日回绕到 0~24 h；不处理夏令时',
    '10,116.4,120,5', {
      '计算': s => {
        const [clock, lon, lst, eotMin] = parse(s, ['平太阳时', '经度', '时区中央经线', '均时差']);
        if (!(clock >= 0 && clock < 24)) fail('平太阳时必须在 0 到 24 h 之间（不含 24）');
        inRange(lon, -180, 180, '经度');
        inRange(lst, -180, 180, '时区中央经线');
        inRange(eotMin, -30, 30, '均时差');
        const lonCorr = (lon - lst) * 4 / 60;
        const eotCorr = eotMin / 60;
        const correction = lonCorr + eotCorr;
        const tst = mod24(clock + correction);
        return '真太阳时 = ' + fmt(tst, 'h') + '（' + formatHMS(tst) + '）；总修正 = ' + fmt(correction, 'h') +
          '（经度修正 ' + fmt(lonCorr, 'h') + '，均时差 ' + fmt(eotMin, 'min') + '）';
      }
    });

  add('solar-noon', 'eng', '正午时刻换算',
    '经度 °E、时区中央经线 °E（均 −180~180）、均时差 min（−30~30）；当地钟表正午=12:00−[4×(经度−中央经线)+EoT]/60，输出 24 h 制时刻与相对 12:00 的偏移 min；跨日回绕，不含夏令时',
    '116.4,120,5', {
      '计算': s => {
        const [lon, lst, eotMin] = parse(s, ['经度', '时区中央经线', '均时差']);
        inRange(lon, -180, 180, '经度');
        inRange(lst, -180, 180, '时区中央经线');
        inRange(eotMin, -30, 30, '均时差');
        const offsetMin = -((lon - lst) * 4 + eotMin);
        const noon = mod24(12 + offsetMin / 60);
        return '当地钟表正午时刻 = ' + formatHMS(noon) + '（' + fmt(noon, 'h') + '，相对 12:00 偏移 ' +
          fmt(offsetMin, 'min') + '）；按 24 h 制回绕，不含夏令时';
      }
    });

  add('solar-hour-angle', 'eng', '太阳时角',
    '真太阳时 h（24 h 制，0≤时刻<24）；时角 ω=15°×(真太阳时−12)，正午前为负、正午后为正，输出 ω °，范围 [−180°,180°)',
    '9', {
      '计算': s => {
        const [tst] = parse(s, ['真太阳时']);
        if (!(tst >= 0 && tst < 24)) fail('真太阳时必须在 0 到 24 h 之间（不含 24）');
        const omega = 15 * (tst - 12);
        const side = omega < -1e-12 ? '正午前' : (omega > 1e-12 ? '正午后' : '正午');
        return '太阳时角 ω = ' + fmt(omega === 0 ? 0 : omega, '°') + '（' + side + '；真太阳时 ' + formatHMS(tst) + '）';
      }
    });

  add('solar-altitude', 'eng', '太阳高度角',
    '纬度 °（−90~90）、太阳赤纬 °（−23.5~23.5）、时角 °（−180~180）；α=asin(sinφ·sinδ+cosφ·cosδ·cosω)，天顶角 ζ=90°−α，输出 α 与 ζ °；几何太阳中心，不考虑大气折射，α<0 为地平线以下',
    '39.9,20,-30', {
      '计算': s => {
        const [lat, decl, omega] = parse(s, ['纬度', '太阳赤纬', '时角']);
        inRange(lat, -90, 90, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        inRange(omega, -180, 180, '时角');
        const sinAlt = clamp(sinAltitude(lat, decl, omega), -1, 1);
        const alt = Math.asin(sinAlt) * R2D;
        const zenith = 90 - alt;
        const where = alt < -1e-10 ? '地平线以下' : (alt > 1e-10 ? '地平线以上' : '地平线上');
        return '太阳高度角 α = ' + fmt(alt, '°') + '；天顶角 ζ = ' + fmt(zenith, '°') + '（' + where + '）';
      }
    });

  add('solar-azimuth', 'eng', '太阳方位角',
    '纬度 °（−89~89，避开极点）、太阳赤纬 °（−23.5~23.5）、时角 °（−180~180）；太阳须在地平线以上且不在天顶，方位角 A 自正北顺时针 0°~360°（东 90°、南 180°、西 270°）；不考虑大气折射',
    '39.9,20,-30', {
      '计算': s => {
        const [lat, decl, omega] = parse(s, ['纬度', '太阳赤纬', '时角']);
        inRange(lat, -89, 89, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        inRange(omega, -180, 180, '时角');
        const sinAlt = sinAltitude(lat, decl, omega);
        if (!(sinAlt > 1e-12)) fail('太阳位于地平线以下或恰在地平线上（高度角≤0°），方位角不适用');
        const east = -cosD(decl) * sinD(omega);
        const north = sinD(decl) * cosD(lat) - cosD(decl) * cosD(omega) * sinD(lat);
        if (Math.hypot(east, north) < 1e-11) fail('太阳位于天顶附近，方位角无定义');
        let azimuth = mod360(Math.atan2(east, north) * R2D);
        if (azimuth >= 360 - 1e-10) azimuth = 0;
        return '太阳方位角 A = ' + fmt(azimuth, '°') + '（自正北顺时针；太阳高度角 α = ' +
          fmt(Math.asin(clamp(sinAlt, -1, 1)) * R2D, '°') + '）';
      }
    });

  add('solar-day-length', 'eng', '可照时数',
    '纬度 °（−89.9~89.9）、太阳赤纬 °（−23.5~23.5）；cosω₀=−tanφ·tanδ，可照时数=2ω₀/15 h，自动识别极昼（24 h）与极夜（0 h）；几何太阳中心过地平线，不含大气折射、地形与遮挡',
    '39.9,20', {
      '计算': s => {
        const [lat, decl] = parse(s, ['纬度', '太阳赤纬']);
        inRange(lat, -89.9, 89.9, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        const raw = -tanD(lat) * tanD(decl);
        if (raw <= -1) return '极昼：可照时数 = 24 h，日出时角 ω₀ = 180 °（纬度 ' + fmt(lat, '°') + '，赤纬 ' + fmt(decl, '°') + '）';
        if (raw >= 1) return '极夜：可照时数 = 0 h，日出时角 ω₀ = 0 °（纬度 ' + fmt(lat, '°') + '，赤纬 ' + fmt(decl, '°') + '）';
        const omega0 = Math.acos(clamp(raw, -1, 1)) * R2D;
        const hours = 2 * omega0 / 15;
        const totalMin = Math.round(hours * 60);
        const hh = Math.floor(totalMin / 60);
        const mm = totalMin % 60;
        return '日出时角 ω₀ = ' + fmt(omega0, '°') + '；可照时数 = ' + fmt(hours, 'h') + '（约 ' + hh + ' h ' + mm +
          ' min）；几何估算，不含大气折射与地形遮挡';
      }
    });

  add('solar-sunrise-azimuth', 'eng', '日出日落方位角',
    '纬度 °（−89.9~89.9）、太阳赤纬 °（−23.5~23.5）；|sinδ/cosφ|≤1 时，日出方位角 A=acos(sinδ/cosφ)、日落方位角=360°−A（均自正北顺时针）；极昼或极夜无日出日落，报错；几何地平线，不含大气折射',
    '39.9,20', {
      '计算': s => {
        const [lat, decl] = parse(s, ['纬度', '太阳赤纬']);
        inRange(lat, -89.9, 89.9, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        const ratio = sinD(decl) / cosD(lat);
        if (Math.abs(ratio) > 1 + 1e-12) fail('该纬度与赤纬组合出现极昼或极夜，无日出和日落方位角');
        const base = Math.acos(clamp(ratio, -1, 1)) * R2D;
        const sunrise = base;
        let sunset = mod360(360 - base);
        if (sunset >= 360 - 1e-10) sunset = 0;
        return '日出方位角 = ' + fmt(sunrise, '°') + '，日落方位角 = ' + fmt(sunset, '°') +
          '（均自正北顺时针；几何地平线，不含大气折射与地形遮挡）';
      }
    });

  add('solar-incidence', 'eng', '斜面入射角',
    '纬度 °（−89~89）、太阳赤纬 °（−23.5~23.5）、时角 °（−180~180）、倾角 β °（0~90，0 为水平）、面方位 γ °（−180~180，0 正南、偏东为负、偏西为正）；输出 cosθ 与入射角 θ °；cosθ≤0 表示太阳在组件背面，正面直射按 0 计；不含大气折射与遮挡',
    '39.9,20,-30,30,0', {
      '计算': s => {
        const [lat, decl, omega, tilt, gamma] = parse(s, ['纬度', '太阳赤纬', '时角', '倾角 β', '面方位 γ']);
        inRange(lat, -89, 89, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        inRange(omega, -180, 180, '时角');
        inRange(tilt, 0, 90, '倾角 β');
        inRange(gamma, -180, 180, '面方位 γ');
        const cosTheta = sinD(decl) * sinD(lat) * cosD(tilt)
          - sinD(decl) * cosD(lat) * sinD(tilt) * cosD(gamma)
          + cosD(decl) * cosD(lat) * cosD(tilt) * cosD(omega)
          + cosD(decl) * sinD(lat) * sinD(tilt) * cosD(gamma) * cosD(omega)
          + cosD(decl) * sinD(tilt) * sinD(gamma) * sinD(omega);
        const c = clamp(cosTheta, -1, 1);
        if (c > 1e-12) {
          return '太阳位于组件正面：cosθ = ' + fmt(c) + '；入射角 θ = ' + fmt(Math.acos(c) * R2D, '°') +
            '（倾角 ' + fmt(tilt, '°') + '，面方位 ' + fmt(gamma, '°') + '）';
        }
        if (c >= -1e-12) return '太阳位于组件边缘（掠射）：cosθ = 0；正面直射辐照度为 0，等效入射角按 90 ° 计';
        return '太阳位于组件背面：cosθ = ' + fmt(c) + '；正面直射辐照度为 0，等效入射角按 90 ° 计（倾角 ' +
          fmt(tilt, '°') + '，面方位 ' + fmt(gamma, '°') + '）';
      }
    });

  /* ---------- 二、光伏发电量估算（10 项） ---------- */

  add('solar-cell-temp', 'eng', '电池工作温度估算',
    '环境温度 °C（−40~60）、斜面辐照度 W/m²（0~1500）、NOCT 标称工作电池温度 °C（30~60）；Tcell=Ta+(NOCT−20)/800×G，输出电池温度与温升 °C；线性 NOCT 模型，不含风速、支架散热与热惯性',
    '25,900,45', {
      '计算': s => {
        const [ta, g, noct] = parse(s, ['环境温度', '斜面辐照度', 'NOCT']);
        inRange(ta, -40, 60, '环境温度');
        inRange(g, 0, 1500, '斜面辐照度');
        inRange(noct, 30, 60, 'NOCT');
        const rise = (noct - 20) / 800 * g;
        return '电池温度 = ' + fmt(ta + rise, '°C') + '；相对环境温升 = ' + fmt(rise, '°C') +
          '（NOCT = ' + fmt(noct, '°C') + '，斜面辐照度 ' + fmt(g, 'W/m²') + '）';
      }
    });

  add('solar-dc-power', 'eng', '光伏直流功率估算',
    '装机容量 kWp（0.001~1e6）、斜面辐照度 W/m²（0~1500）、电池温度 °C（−40~85）、功率温度系数 %/°C（−1~0）；P_dc=P_stc×(G/1000)×[1+γ/100×(Tcell−25)]，输出直流功率 kW 与修正系数；不含低辐照效率、失配、灰尘与逆变器',
    '5.5,850,48,-0.35', {
      '计算': s => {
        const [cap, g, tc, gamma] = parse(s, ['装机容量', '斜面辐照度', '电池温度', '功率温度系数']);
        inRange(cap, 0.001, 1e6, '装机容量');
        inRange(g, 0, 1500, '斜面辐照度');
        inRange(tc, -40, 85, '电池温度');
        inRange(gamma, -1, 0, '功率温度系数');
        const irrFactor = g / 1000;
        const tempFactor = 1 + gamma / 100 * (tc - 25);
        const pdc = cap * irrFactor * tempFactor;
        return '直流功率 = ' + fmt(pdc, 'kW') + '；辐照修正系数 = ' + fmt(irrFactor) + '；温度修正系数 = ' +
          fmt(tempFactor) + '（电池温度 ' + fmt(tc, '°C') + ' 相对 25 °C）';
      }
    });

  add('solar-daily-yield', 'eng', '光伏日发电量估算',
    '装机容量 kWp（0.001~1e6）、斜面峰值日照时数 h（0~24）、系统效率 PR %（0~100）；E=P×H×PR/100，H 为斜面日辐照量 kWh/m²/d 除以 1 kW/m² 的数值，输出日交流发电量 kWh 与等效满发小时 h；不含逐时温度、限发与可用率',
    '5.5,4.25,85', {
      '计算': s => {
        const [cap, hours, pr] = parse(s, ['装机容量', '峰值日照时数', '系统效率']);
        inRange(cap, 0.001, 1e6, '装机容量');
        inRange(hours, 0, 24, '峰值日照时数');
        inRange(pr, 0, 100, '系统效率');
        const energy = cap * hours * pr / 100;
        return '日交流发电量估算 = ' + fmt(energy, 'kWh') + '；等效满发小时（按交流侧）= ' +
          fmt(energy / cap, 'h') + '（PR ' + fmt(pr, '%') + '）';
      }
    });

  add('solar-tilt-poa', 'eng', '倾斜面日辐照量估算',
    '水平面日总辐照量 kWh/m²/d（0.01~30）、直射比例 %（0~100）、纬度 °（−67~67，斜面朝赤道）、太阳赤纬 °（−23.5~23.5）、倾角 °（0~90）、地面反射率（0~1）；采用 Liu–Jordan 各向同性天空模型与斜面有效日落时角，输出倾斜面日辐照量 kWh/m²/d、增益 % 及直射/天空散射/地面反射分量；不含遮挡、地平线增亮与逐时变化',
    '5.5,60,39.9,0,30,0.2', {
      '计算': s => {
        const [h, beamPct, lat, decl, tilt, albedo] = parse(s, ['水平面日总辐照量', '直射比例', '纬度', '太阳赤纬', '倾角', '地面反射率']);
        inRange(h, 0.01, 30, '水平面日总辐照量');
        inRange(beamPct, 0, 100, '直射比例');
        inRange(lat, -67, 67, '纬度');
        inRange(decl, -23.5, 23.5, '太阳赤纬');
        inRange(tilt, 0, 90, '倾角');
        inRange(albedo, 0, 1, '地面反射率');
        const phi = rad(Math.abs(lat));
        const delta = rad(decl);
        const beta = rad(tilt);
        const wsRaw = -Math.tan(phi) * Math.tan(delta);
        const ws = Math.acos(clamp(wsRaw, -1, 1));
        const den = Math.cos(phi) * Math.cos(delta) * Math.sin(ws) + ws * Math.sin(phi) * Math.sin(delta);
        if (!(den > 1e-9)) fail('该纬度与赤纬组合处于极夜，水平面日辐照模型不适用');
        const tiltRaw = -Math.tan(phi - beta) * Math.tan(delta);
        const wsTilt = Math.min(ws, tiltRaw >= 1 ? 0 : (tiltRaw <= -1 ? PI : Math.acos(tiltRaw)));
        const num = Math.cos(phi - beta) * Math.cos(delta) * Math.sin(wsTilt)
          + wsTilt * Math.sin(phi - beta) * Math.sin(delta);
        const rb = Math.max(0, num / den);
        const beamH = h * beamPct / 100;
        const diffH = h - beamH;
        const beamT = beamH * rb;
        const skyT = diffH * (1 + Math.cos(beta)) / 2;
        const groundT = h * albedo * (1 - Math.cos(beta)) / 2;
        const poa = beamT + skyT + groundT;
        const gain = (poa - h) / h * 100;
        return '倾斜面日辐照量 = ' + fmt(poa, 'kWh/m²/d') + '；相对水平面增益 = ' + fmt(gain, '%') +
          '；直射分量 = ' + fmt(beamT, 'kWh/m²/d') + '，天空散射分量 = ' + fmt(skyT, 'kWh/m²/d') +
          '，地面反射分量 = ' + fmt(groundT, 'kWh/m²/d') + '（直射比 R_b = ' + fmt(rb) + '）';
      }
    });

  add('solar-loss-chain', 'eng', '光伏系统效率链',
    '逆变器效率 %（50~100）、温度损失率 %（0~50）、灰尘损失率 %（0~50）、遮挡损失率 %（0~80）、线损率 %（0~30）、可用率 %（0~100）；PR=η_inv×(1−温度损失)×(1−灰尘损失)×(1−遮挡损失)×(1−线损)×可用率，输出综合效率 PR % 与总损失率 %；各损失独立连乘，低辐照与失配须自行并入',
    '96,5,3,4,2,98', {
      '计算': s => {
        const [inv, temp, dust, shade, wire, avail] = parse(s, ['逆变器效率', '温度损失率', '灰尘损失率', '遮挡损失率', '线损率', '可用率']);
        inRange(inv, 50, 100, '逆变器效率');
        inRange(temp, 0, 50, '温度损失率');
        inRange(dust, 0, 50, '灰尘损失率');
        inRange(shade, 0, 80, '遮挡损失率');
        inRange(wire, 0, 30, '线损率');
        inRange(avail, 0, 100, '可用率');
        const pr = (inv / 100) * (1 - temp / 100) * (1 - dust / 100) * (1 - shade / 100) * (1 - wire / 100) * (avail / 100) * 100;
        return '综合效率 PR = ' + fmt(pr, '%') + '；总损失率 = ' + fmt(100 - pr, '%') +
          '（逆变器 ' + fmt(inv, '%') + '、温度 ' + fmt(temp, '%') + '、灰尘 ' + fmt(dust, '%') + '、遮挡 ' +
          fmt(shade, '%') + '、线损 ' + fmt(wire, '%') + '、可用率 ' + fmt(avail, '%') + ' 连乘）';
      }
    });

  add('solar-inverter-clip', 'eng', '逆变器限发估算',
    '直流侧输入功率 kW（0~1e6）、逆变器效率 %（50~100）、额定交流功率 kW（0.001~1e6）；可用交流功率=P_dc×η，交流输出=min(可用功率,额定功率)，限发功率=max(0,可用功率−额定功率)，输出交流功率 kW、限发功率 kW 与限发比例 %；稳态功率估算，不含 MPPT、热降额与调度',
    '60,96,50', {
      '计算': s => {
        const [pdc, inv, rated] = parse(s, ['直流侧输入功率', '逆变器效率', '额定交流功率']);
        inRange(pdc, 0, 1e6, '直流侧输入功率');
        inRange(inv, 50, 100, '逆变器效率');
        inRange(rated, 0.001, 1e6, '额定交流功率');
        const avail = pdc * inv / 100;
        const ac = Math.min(avail, rated);
        const clipped = Math.max(0, avail - rated);
        if (clipped > 1e-12) {
          return '交流输出功率 = ' + fmt(ac, 'kW') + '；限发功率 = ' + fmt(clipped, 'kW') + '；限发比例 = ' +
            fmt(clipped / avail * 100, '%') + '（可用交流功率 ' + fmt(avail, 'kW') + '，额定 ' + fmt(rated, 'kW') + '）';
        }
        return '交流输出功率 = ' + fmt(ac, 'kW') + '；无限发（限发功率 0 kW，可用交流功率 ' + fmt(avail, 'kW') + '）';
      }
    });

  add('solar-offgrid-size', 'eng', '离网光伏与蓄电估算',
    '日用电量 kWh（0.01~10000）、峰值日照时数 h（0.5~24）、系统效率 %（30~100）、储能放电深度 %（20~100）、连续阴雨备电天数 d（0~10）、储能往返效率 %（50~100）；光伏容量=日用电量/(H×PR)，储能标称容量=日用电量×备电天数/(放电深度×往返效率)，输出光伏容量 kWp 与储能标称容量 kWh；纯能量折算，不含选型余量或工程裕度',
    '8,4,80,90,2,95', {
      '计算': s => {
        const [daily, hours, pr, dod, days, roundtrip] = parse(s, ['日用电量', '峰值日照时数', '系统效率', '放电深度', '备电天数', '储能往返效率']);
        inRange(daily, 0.01, 10000, '日用电量');
        inRange(hours, 0.5, 24, '峰值日照时数');
        inRange(pr, 30, 100, '系统效率');
        inRange(dod, 20, 100, '放电深度');
        inRange(days, 0, 10, '备电天数');
        inRange(roundtrip, 50, 100, '储能往返效率');
        const pv = daily / (hours * pr / 100);
        const battery = daily * days / ((dod / 100) * (roundtrip / 100));
        return '光伏容量估算 = ' + fmt(pv, 'kWp') + '；储能标称容量估算 = ' + fmt(battery, 'kWh') +
          '（阴雨备电 ' + fmt(days, 'd') + '，负载端可用 ' + fmt(daily * days, 'kWh') + '）';
      }
    });

  add('solar-degradation', 'eng', '光伏衰减与累计发电量',
    '首年发电量 kWh（0.01~1e9）、年衰减率 %（0~10）、运行年数 n（整数 1~40，首年为 1）；E_n=E₁×(1−r)^(n−1)，累计发电量为几何级数（r=0 时 E₁×n），输出第 n 年发电量 kWh、前 n 年累计 kWh 与相对首年衰减 %；不含资源年际波动、故障与限发',
    '6000,0.55,10', {
      '计算': s => {
        const [first, rate, n] = parse(s, ['首年发电量', '年衰减率', '运行年数']);
        inRange(first, 0.01, 1e9, '首年发电量');
        inRange(rate, 0, 10, '年衰减率');
        integerInRange(n, 1, 40, '运行年数');
        let nth, cumulative, drop;
        if (rate === 0) {
          nth = first;
          cumulative = first * n;
          drop = 0;
        } else {
          const r = rate / 100;
          const logFactor = Math.log1p(-r);
          nth = first * Math.exp((n - 1) * logFactor);
          cumulative = first * (-Math.expm1(n * logFactor)) / r;
          drop = -Math.expm1((n - 1) * logFactor) * 100;
        }
        return '第 ' + n + ' 年发电量 = ' + fmt(nth, 'kWh') + '；前 ' + n + ' 年累计发电量 = ' + fmt(cumulative, 'kWh') +
          '；相对首年衰减 = ' + fmt(drop, '%') + '（年衰减率 ' + fmt(rate, '%') + '，复合衰减）';
      }
    });

  add('solar-bifacial-gain', 'eng', '双面组件背面增益',
    '正面辐照度 W/m²（1~1500）、背面辐照度 W/m²（0~1500）、双面率（0~1，例 0.70）、正面直流功率 kW（0~1e6）；背面增益=b×G_rear/G_front，合计直流功率=P_front×(1+增益)，输出增益 %、增益功率 kW、合计 kW；线性近似，不含背面遮挡、失配与支架影响',
    '800,120,0.7,4', {
      '计算': s => {
        const [frontG, rearG, bif, frontP] = parse(s, ['正面辐照度', '背面辐照度', '双面率', '正面直流功率']);
        inRange(frontG, 1, 1500, '正面辐照度');
        inRange(rearG, 0, 1500, '背面辐照度');
        inRange(bif, 0, 1, '双面率');
        inRange(frontP, 0, 1e6, '正面直流功率');
        const gain = bif * rearG / frontG;
        const total = frontP * (1 + gain);
        return '背面增益 = ' + fmt(gain * 100, '%') + '；合计直流功率 = ' + fmt(total, 'kW') + '（增益功率 ' +
          fmt(total - frontP, 'kW') + '；等效背面辐照度 = ' + fmt(bif * rearG, 'W/m²') + '）';
      }
    });

  add('solar-monthly-yield', 'eng', '月度光伏发电量估算',
    '按顺序输入：装机容量 kWp（0.001~1e6）、系统效率 %（1~100）、1~12 月日均峰值日照时数 h（各 0~24，共 14 个数值）；E_m=P×η×H_m×当月天数，按平年 365 天（2 月 28 天），输出各月与全年发电量 kWh；不含逐月温度变化与限发',
    '5,82,2.2,2.8,3.5,4.2,4.8,4.6,5.0,4.7,4.0,3.2,2.5,2.0', {
      '计算': s => {
        const labels = ['装机容量', '系统效率'];
        for (let m = 1; m <= 12; m++) labels.push(m + '月日均峰值日照时数');
        const values = parse(s, labels);
        const cap = values[0];
        const pr = values[1];
        inRange(cap, 0.001, 1e6, '装机容量');
        inRange(pr, 1, 100, '系统效率');
        const monthly = [];
        let annual = 0;
        let bestMonth = 0;
        for (let m = 0; m < 12; m++) {
          const hours = values[m + 2];
          inRange(hours, 0, 24, (m + 1) + '月日均峰值日照时数');
          const energy = cap * (pr / 100) * hours * MONTH_DAYS[m];
          monthly.push(energy);
          annual += energy;
          if (m === 0 || energy > monthly[bestMonth]) bestMonth = m;
        }
        const text = monthly.map((x, m) => (m + 1) + '月 ' + fmt(x, '', 6)).join('，');
        return '年发电量估算 = ' + fmt(annual, 'kWh') + '；各月发电量 kWh：' + text + '；最高月 = ' +
          (bestMonth + 1) + '月（' + fmt(monthly[bestMonth], '', 6) + ' kWh）';
      }
    });

  /* ---------- 三、监测、性能与自用率（10 项） ---------- */

  add('solar-pr', 'eng', '性能比 PR',
    '交流发电量 kWh（0~1e10）、装机容量 kWp（0.001~1e6）、统计期斜面峰值日照时数 h（0.1~8784，斜面辐照量 kWh/m² 除以 1 kW/m² 的数值）；PR=E_AC/(P×H)×100 %；输入须同统计期同口径，PR>100 % 时仅提示核对容量、辐照计时与双面/清洗影响',
    '7800,5,1850', {
      '计算': s => {
        const [energy, cap, hours] = parse(s, ['交流发电量', '装机容量', '斜面峰值日照时数']);
        inRange(energy, 0, 1e10, '交流发电量');
        inRange(cap, 0.001, 1e6, '装机容量');
        inRange(hours, 0.1, 8784, '斜面峰值日照时数');
        const pr = energy / (cap * hours) * 100;
        const note = pr > 100 ? '；PR 超过 100 %，请核对装机容量、辐照计时或双面/清洗影响' : '';
        return '性能比 PR = ' + fmt(pr, '%') + '；计算基准 P×H = ' + fmt(cap * hours, 'kWh') + note;
      }
    });

  add('solar-specific-yield', 'eng', '比发电量（等效利用小时）',
    '交流发电量 kWh（0~1e10）、装机容量 kWp（0.001~1e6）；比发电量=E_AC/P，数值上等于等效满发小时数，输出 kWh/kWp 与 h；不包含统计期长度或资源高低判断，比较时须用相同统计期',
    '7800,5', {
      '计算': s => {
        const [energy, cap] = parse(s, ['交流发电量', '装机容量']);
        inRange(energy, 0, 1e10, '交流发电量');
        inRange(cap, 0.001, 1e6, '装机容量');
        const yieldValue = energy / cap;
        return '比发电量 = ' + fmt(yieldValue, 'kWh/kWp') + '；等效满发小时数 = ' + fmt(yieldValue, 'h') +
          '（按装机容量 ' + fmt(cap, 'kWp') + ' 折算）';
      }
    });

  const energyRate = (amount,total) => total ? fmt(amount / total * 100, '%') : '无定义';
  add('solar-self-use', 'eng', '自用率与自给率',
    '光伏发电量 kWh（0~1e10）、上网电量 kWh（0~1e10，≤发电量）、家庭用电量 kWh（0~1e10）；自用电量=发电量−上网电量且≤家庭用电量；自用率=自用/发电量×100 %，自给率=自用/用电量×100 %，并输出网购电量 kWh 与余电上网占比 %；分母为零的比率无定义；同统计期电量口径，不含储能损耗',
    '4000,1500,5000', {
      '计算': s => {
        const [gen, exp, load] = parse(s, ['光伏发电量', '上网电量', '家庭用电量']);
        inRange(gen, 0, 1e10, '光伏发电量');
        inRange(exp, 0, 1e10, '上网电量');
        inRange(load, 0, 1e10, '家庭用电量');
        if (exp > gen) fail('上网电量不能大于光伏发电量');
        const selfUse = Math.max(0, gen - exp);
        if (selfUse > load + 1e-9 * Math.max(1, load, selfUse)) {
          fail('光伏自用电量（发电量−上网电量）不能大于家庭用电量，请检查统计口径');
        }
        const selfUseClamped = Math.min(selfUse, load);
        const gridImport = Math.max(0, load - selfUseClamped);
        return '自用电量 = ' + fmt(selfUseClamped, 'kWh') + '；自用率 = ' + energyRate(selfUseClamped, gen) +
          '；自给率 = ' + energyRate(selfUseClamped, load) + '；网购电量 = ' + fmt(gridImport, 'kWh') +
          '；余电上网占发电量 = ' + energyRate(exp, gen);
      }
    });

  add('solar-availability', 'eng', '光伏可用率',
    '统计时长 h（0.1~1e6）、故障停机 h（0~统计时长）、计划检修 h（0~统计时长，且故障+计划≤统计时长）；故障可用率=(T−故障)/T×100 %，综合可用率=(T−故障−计划)/T×100 %，输出两率与停机 h；按时间统计，不含限发与光照影响',
    '800,12,16', {
      '计算': s => {
        const [total, fault, planned] = parse(s, ['统计时长', '故障停机', '计划检修']);
        inRange(total, 0.1, 1e6, '统计时长');
        inRange(fault, 0, 1e6, '故障停机');
        inRange(planned, 0, 1e6, '计划检修');
        if (fault > total + 1e-9 * total) fail('故障停机时间不能大于统计时长');
        if (planned > total + 1e-9 * total) fail('计划检修时间不能大于统计时长');
        if (fault + planned > total + 1e-9 * total) fail('故障停机与计划检修时间之和不能大于统计时长');
        const faultAvail = Math.max(0, Math.min(100, (total - Math.min(fault, total)) / total * 100));
        const overall = Math.max(0, (total - fault - planned) / total * 100);
        return '故障可用率 = ' + fmt(faultAvail, '%') + '；综合可用率 = ' + fmt(overall, '%') +
          '（故障停机 ' + fmt(fault, 'h') + '，计划检修 ' + fmt(planned, 'h') + '，统计时长 ' + fmt(total, 'h') + '）';
      }
    });

  add('solar-data-completeness', 'eng', '监测数据完整率',
    '应采点数（整数 1~1e9）、有效点数（整数 0~应采点数）；完整率=有效点/应采点×100 %，并输出缺失点数；按采样点计数、非时长加权，有效点指通过范围与质量校验的点，不推断缺失原因',
    '10000,9960', {
      '计算': s => {
        const [expected, valid] = parse(s, ['应采点数', '有效点数']);
        integerInRange(expected, 1, 1e9, '应采点数');
        integerInRange(valid, 0, 1e9, '有效点数');
        if (valid > expected) fail('有效点数不能大于应采点数');
        return '监测数据完整率 = ' + fmt(valid / expected * 100, '%') + '；缺失点数 = ' + (expected - valid) +
          ' 个（应采 ' + expected + ' 个，有效 ' + valid + ' 个）';
      }
    });

  add('solar-soiling-loss', 'eng', '灰尘遮挡损失率',
    '清洁基准功率 kW（0.001~1e6）、当前同辐照功率 kW（0~1e6，且≤清洁基准）；损失率=(清洁−当前)/清洁×100 %，功率保持率=当前/清洁×100 %，输出 kW 功率差；假设两者辐照度与温度相同，不区分灰尘、积雪或遮挡来源',
    '6.2,6.0', {
      '计算': s => {
        const [clean, current] = parse(s, ['清洁基准功率', '当前同辐照功率']);
        inRange(clean, 0.001, 1e6, '清洁基准功率');
        inRange(current, 0, 1e6, '当前同辐照功率');
        if (current > clean + 1e-9 * clean) fail('当前同辐照功率不能高于清洁基准功率，不符合灰尘遮挡损失模型');
        const cur = Math.min(current, clean);
        return '灰尘遮挡损失率 = ' + fmt((clean - cur) / clean * 100, '%') + '；功率保持率 = ' +
          fmt(cur / clean * 100, '%') + '；功率差 = ' + fmt(clean - cur, 'kW');
      }
    });

  add('solar-degradation-rate', 'eng', '年均衰减率反推',
    '首年等效利用小时 h（0.01~10000）、当前年等效利用小时 h（0.01~10000，且≤首年）、运行年数 n（整数 2~40，首年为第 1 年）；年均衰减率=[1−(H_n/H₁)^(1/(n−1))]×100 %/年，累计衰减率=(1−H_n/H₁)×100 %；忽略资源年际波动、限发与清洗差异',
    '1600,1510,10', {
      '计算': s => {
        const [first, current, years] = parse(s, ['首年等效利用小时', '当前年等效利用小时', '运行年数']);
        inRange(first, 0.01, 10000, '首年等效利用小时');
        inRange(current, 0.01, 10000, '当前年等效利用小时');
        integerInRange(years, 2, 40, '运行年数');
        if (current > first + 1e-12) fail('当前年等效利用小时不能高于首年等效利用小时，无法按衰减模型计算');
        const ratio = Math.min(1, current / first);
        const annual = (1 - Math.pow(ratio, 1 / (years - 1))) * 100;
        const cumulative = (1 - ratio) * 100;
        return '年均衰减率 = ' + fmt(annual, '%/年') + '；累计衰减率 = ' + fmt(cumulative, '%') +
          '（第 ' + years + ' 年相对首年，经过 ' + (years - 1) + ' 个衰减间隔，复合衰减）';
      }
    });

  add('solar-energy-balance', 'eng', '光伏电量流向平衡',
    '总发电量 kWh（0.001~1e10）、自用电量 kWh、上网电量 kWh、其它去向电量 kWh（限发/储能/损耗等，均≥0）；四项口径下自用+上网+其它应等于总发电量，允许 0.1 % 容差，超出报错；输出三项占比 % 与平衡差 kWh；仅作电量账目核对，不判断限发原因',
    '8000,5200,2600,200', {
      '计算': s => {
        const [gen, selfUse, exp, other] = parse(s, ['总发电量', '自用电量', '上网电量', '其它去向电量']);
        inRange(gen, 0.001, 1e10, '总发电量');
        inRange(selfUse, 0, 1e10, '自用电量');
        inRange(exp, 0, 1e10, '上网电量');
        inRange(other, 0, 1e10, '其它去向电量');
        const sum = selfUse + exp + other;
        const diff = gen - sum;
        const tol = Math.max(1e-9, gen * 1e-3);
        if (Math.abs(diff) > tol) {
          fail('电量不平衡：自用+上网+其它去向 = ' + fmt(sum, 'kWh') + '，与总发电量相差 ' + fmt(diff, 'kWh') +
            '，超过总发电量的 0.1 % 容差');
        }
        return '自用电量占比 = ' + energyRate(selfUse, gen) + '；上网电量占比 = ' + energyRate(exp, gen) +
          '；其它去向占比 = ' + fmt(other / gen * 100, '%') + '；平衡差（发电−三项合计）= ' + fmt(diff, 'kWh') +
          '（容差为总发电量的 0.1 %）';
      }
    });

  add('solar-inverter-efficiency', 'eng', '逆变器效率与负载率',
    '直流输入功率 kW（0.001~1e6）、交流输出功率 kW（0~直流输入功率）、额定交流功率 kW（0.001~1e6）；效率=交流/直流×100 %，负载率=交流/额定×100 %，损耗=直流−交流 kW；仅稳态功率比，不含 MPPT 寻优、热损与过载能力判断，负载率>100 % 时只提示核对',
    '10,9.55,12', {
      '计算': s => {
        const [dc, ac, rated] = parse(s, ['直流输入功率', '交流输出功率', '额定交流功率']);
        inRange(dc, 0.001, 1e6, '直流输入功率');
        inRange(ac, 0, 1e6, '交流输出功率');
        inRange(rated, 0.001, 1e6, '额定交流功率');
        if (ac > dc + 1e-9 * Math.max(1, dc)) fail('交流输出功率不能大于直流输入功率');
        const actualAc = Math.min(ac, dc);
        const loading = actualAc / rated * 100;
        const note = loading > 100 + 1e-9 ? '；负载率超过 100 %，请核对额定值与限发设置' : '';
        return '逆变器效率 = ' + fmt(actualAc / dc * 100, '%') + '；负载率 = ' + fmt(loading, '%') +
          '；功率损耗 = ' + fmt(dc - actualAc, 'kW') + note;
      }
    });

  add('solar-curtailment-rate', 'eng', '限发率（弃光率）',
    '限发电量 kWh（0~1e10，须≤理论可发电量）、理论可发电量 kWh（0.001~1e10，含限发部分且与限发同口径同期）；限发率=限发/理论×100 %，实际可消纳率=1−限发率，输出比例 % 与限发电量 kWh；仅计算比例，不涉及调度策略或收益分析',
    '350,10000', {
      '计算': s => {
        const [limited, theoretical] = parse(s, ['限发电量', '理论可发电量']);
        inRange(limited, 0, 1e10, '限发电量');
        inRange(theoretical, 0.001, 1e10, '理论可发电量');
        if (limited > theoretical + 1e-9 * theoretical) fail('限发电量不能大于理论可发电量');
        const lim = Math.min(limited, theoretical);
        const rate = lim / theoretical * 100;
        return '限发率（弃光率）= ' + fmt(rate, '%') + '；实际可消纳率 = ' + fmt(100 - rate, '%') +
          '；限发电量 = ' + fmt(lim, 'kWh') + '（理论可发电量 ' + fmt(theoretical, 'kWh') + '）';
      }
    });

  /* ---------- 四、家庭用电曲线与负荷（10 项） ---------- */

  add('solar-load-curve', 'eng', '电器时段叠加负荷曲线',
    '多行输入，每行「功率 W, 起始时刻 h, 时长 h, 数量」，最多 30 行；功率 (0,60000] W、起始时刻 [0,24) h、时长 (0,24] h、数量为 1~100 的整数；跨午夜自动回绕，按小时重叠积分输出 0~23 时逐小时平均功率 kW、日用电量 kWh 与最高小时；不含启动冲击、待机与同时启动差异',
    '2000,18,3,1\n150,0,8,1\n1200,7,1,1\n80,12,10,2', {
      '计算': s => {
        if (typeof s !== 'string') fail('请输入多行电器数据，每行格式：功率 W, 起始时刻 h, 时长 h, 数量');
        const text = s.trim();
        if (!text) fail('请输入至少 1 行电器数据（功率 W, 起始时刻 h, 时长 h, 数量）');
        const rows = text.split(/\r?\n/).map(x => x.trim()).filter(x => x.length > 0);
        if (!rows.length) fail('请输入至少 1 行电器数据（功率 W, 起始时刻 h, 时长 h, 数量）');
        if (rows.length > 30) fail('最多输入 30 行电器数据');
        const curve = new Array(24).fill(0);
        let total = 0;
        const addSegment = (start, end, kw) => {
          if (!(end > start)) return;
          for (let h = 0; h < 24; h++) {
            const overlap = Math.min(end, h + 1) - Math.max(start, h);
            if (overlap > 0) curve[h] += kw * overlap;
          }
        };
        rows.forEach((row, index) => {
          let values;
          try {
            values = parse(row, ['功率', '起始时刻', '时长', '数量']);
          } catch (e) {
            fail('第 ' + (index + 1) + ' 行：' + e.message);
          }
          const [watts, start, duration, qty] = values;
          const tag = '第 ' + (index + 1) + ' 行：';
          if (!(watts > 0 && watts <= 60000)) fail(tag + '功率必须在 0 到 60000 W 之间（不含 0）');
          if (!(start >= 0 && start < 24)) fail(tag + '起始时刻必须在 0 到 24 h 之间（不含 24）');
          if (!(duration > 0 && duration <= 24)) fail(tag + '时长必须在 0 到 24 h 之间（不含 0，可等于 24）');
          if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100) fail(tag + '数量必须是 1 到 100 之间的整数');
          const kw = watts / 1000 * qty;
          total += kw * duration;
          if (duration === 24) {
            for (let h = 0; h < 24; h++) curve[h] += kw;
          } else {
            const end = start + duration;
            if (end <= 24) addSegment(start, end, kw);
            else {
              addSegment(start, 24, kw);
              addSegment(0, end - 24, kw);
            }
          }
        });
        let peak = -1;
        let peakHour = 0;
        for (let h = 0; h < 24; h++) {
          if (curve[h] > peak + 1e-12) { peak = curve[h]; peakHour = h; }
        }
        const curveText = curve.map((v, h) => h + '时 ' + fmt(v, 'kW', 8)).join('，');
        return '日用电量 = ' + fmt(total, 'kWh') + '；最高小时平均功率 = ' + fmt(peak, 'kW') + '（' +
          hourRange(peakHour) + '）；24 h 曲线：' + curveText;
      }
    });

  add('solar-load-blocks', 'eng', '四小时分段日用电量',
    '按 00–04、04–08、08–12、12–16、16–20、20–24 时顺序输入 6 个时段平均功率 kW（各 0~1000）；各段电量=功率×4 h，输出各段电量、日用电量 kWh、全天平均负荷 kW 及最高/最低负荷时段；仅按恒定段功率估算，不反映段内波动',
    '0.3,0.25,0.6,0.5,1.2,1.8', {
      '计算': s => {
        const labels = ['00–04时平均功率', '04–08时平均功率', '08–12时平均功率', '12–16时平均功率', '16–20时平均功率', '20–24时平均功率'];
        const names = ['00–04 时', '04–08 时', '08–12 时', '12–16 时', '16–20 时', '20–24 时'];
        const powers = parse(s, labels);
        let maxI = 0, minI = 0, sum = 0;
        powers.forEach((p, i) => {
          inRange(p, 0, 1000, labels[i]);
          sum += p;
          if (p > powers[maxI]) maxI = i;
          if (p < powers[minI]) minI = i;
        });
        const energies = powers.map(p => p * 4);
        return '日用电量 = ' + fmt(sum * 4, 'kWh') + '；全天平均负荷 = ' + fmt(sum / 6, 'kW') +
          '；最高负荷时段 = ' + names[maxI] + '（' + fmt(powers[maxI], 'kW') + '）；最低负荷时段 = ' + names[minI] +
          '（' + fmt(powers[minI], 'kW') + '）；各段电量 kWh：' + energies.map(x => fmt(x)).join(' / ');
      }
    });

  add('solar-load-stats', 'eng', '日负荷曲线统计',
    '按 0~23 时顺序输入 24 个逐时平均功率 kW（各 0~1000，逗号分隔，不能全为 0）；日用电量=ΣPₜ×1 h，负荷率=平均/最大×100 %，峰谷差率=(最大−最小)/最大×100 %，输出 kWh、kW、%、峰谷发生时段；只描述该日曲线，不外推季节或设备构成',
    '0.3,0.25,0.22,0.2,0.2,0.25,0.4,0.7,0.6,0.5,0.5,0.55,0.7,0.6,0.55,0.6,0.8,1.3,1.9,2.1,1.8,1.3,0.9,0.5', {
      '计算': s => {
        const load = parse(s, HOUR_LABELS);
        let sum = 0, peak = -Infinity, valley = Infinity, peakH = 0, valleyH = 0;
        load.forEach((p, h) => {
          inRange(p, 0, 1000, h + '时功率');
          sum += p;
          if (p > peak) { peak = p; peakH = h; }
          if (p < valley) { valley = p; valleyH = h; }
        });
        if (!(peak > 0)) fail('24 小时负荷不能全为 0，否则峰值与负荷率无定义');
        const mean = sum / 24;
        const diff = peak - valley;
        return '日用电量 = ' + fmt(sum, 'kWh') + '；平均负荷 = ' + fmt(mean, 'kW') + '；最大负荷 = ' + fmt(peak, 'kW') +
          '（' + hourRange(peakH) + '）；最小负荷 = ' + fmt(valley, 'kW') + '（' + hourRange(valleyH) + '）；峰谷差 = ' +
          fmt(diff, 'kW') + '；峰谷差率 = ' + fmt(diff / peak * 100, '%') + '；日负荷率 = ' + fmt(mean / peak * 100, '%');
      }
    });

  add('solar-load-base', 'eng', '基础与可调负荷拆分',
    '日用电量 kWh（0.01~10000）、基础负荷功率 kW（0~500，按 24 h 恒定）；基础电量=基础负荷×24 h且≤日用电量，输出基础/可调电量 kWh、占比 % 与可调电量折合全天平均功率 kW；属于两级简化拆分，不识别具体电器',
    '12,0.3', {
      '计算': s => {
        const [daily, base] = parse(s, ['日用电量', '基础负荷功率']);
        inRange(daily, 0.01, 10000, '日用电量');
        inRange(base, 0, 500, '基础负荷功率');
        let baseEnergy = base * 24;
        if (baseEnergy > daily + 1e-9 * Math.max(1, daily)) fail('基础负荷×24 h 超过日用电量，请检查输入');
        if (baseEnergy > daily) baseEnergy = daily;
        const flex = Math.max(0, daily - baseEnergy);
        return '基础电量 = ' + fmt(baseEnergy, 'kWh') + '（占 ' + fmt(baseEnergy / daily * 100, '%') + '）；可调电量 = ' +
          fmt(flex, 'kWh') + '（占 ' + fmt(flex / daily * 100, '%') + '）；可调电量折合全天平均功率 = ' +
          fmt(flex / 24, 'kW');
      }
    });

  add('solar-load-shift', 'eng', '削峰填谷负荷转移',
    '峰时负荷 kW（0.01~1000）、谷时负荷 kW（0~1000，须<峰时负荷）、转移功率 kW（0~峰谷差的一半）；转移后峰时=峰时−转移、谷时=谷时+转移，输出转移后峰谷 kW、峰谷差 kW、降低幅度 %；仅两点等效计算，不保证转移前后电量守恒或可执行性',
    '1.2,0.4,0.2', {
      '计算': s => {
        const [peak, valley, shift] = parse(s, ['峰时负荷', '谷时负荷', '转移功率']);
        inRange(peak, 0.01, 1000, '峰时负荷');
        inRange(valley, 0, 1000, '谷时负荷');
        inRange(shift, 0, 1000, '转移功率');
        if (!(peak > valley)) fail('峰时负荷必须大于谷时负荷');
        const gap = peak - valley;
        if (shift > gap / 2 + 1e-12) fail('转移功率不能超过峰谷差的一半，否则峰谷位置会倒置');
        const newPeak = peak - shift;
        const newValley = valley + shift;
        const after = Math.max(0, gap - 2 * shift);
        const drop = gap > 0 ? (gap - after) / gap * 100 : 0;
        return '转移后峰时负荷 = ' + fmt(newPeak, 'kW') + '；转移后谷时负荷 = ' + fmt(newValley, 'kW') + '；峰谷差由 ' +
          fmt(gap, 'kW') + ' 降至 ' + fmt(after, 'kW') + '（降低 ' + fmt(drop, '%') + '）';
      }
    });

  add('solar-load-match', 'eng', '光伏与负荷逐时匹配',
    '输入两行，每行 24 个 0~10000 的数值（0~23 时小时平均功率 kW，逗号分隔）：第 1 行光伏发电功率、第 2 行家庭负荷功率；分母为零的比率无定义；各时段长 1 h，直接自用=Σmin(光伏,负荷)，输出发电量/用电量/自用/余电/缺口 kWh、自用率 % 与自给率 %；不含储能、跨时转移与限发',
    '0,0,0,0,0,0.1,0.4,0.9,1.5,2.2,2.8,3.1,3.2,3.0,2.5,1.8,1.0,0.4,0.1,0,0,0,0,0\n0.3,0.25,0.22,0.2,0.2,0.3,0.6,1.0,0.8,0.6,0.55,0.6,0.8,0.6,0.55,0.6,0.9,1.8,2.4,2.1,1.6,1.1,0.8,0.5', {
      '计算': s => {
        if (typeof s !== 'string') fail('请输入两行数据：第 1 行 24 个光伏发电功率 kW，第 2 行 24 个家庭负荷功率 kW');
        const rows = s.trim().split(/\r?\n/).map(x => x.trim()).filter(x => x.length > 0);
        if (!rows.length) fail('输入不能为空，请填写两行各 24 个数值（光伏功率 kW、负荷功率 kW）');
        if (rows.length !== 2) fail('需要 2 行数据：第 1 行 24 个光伏发电功率 kW，第 2 行 24 个家庭负荷功率 kW，实际 ' + rows.length + ' 行');
        const pv = parseCurveLine(rows[0], '第 1 行光伏');
        const load = parseCurveLine(rows[1], '第 2 行负荷');
        let gen = 0, use = 0, selfUse = 0;
        for (let h = 0; h < 24; h++) {
          gen += pv[h];
          use += load[h];
          selfUse += Math.min(pv[h], load[h]);
        }
        return '光伏发电量 = ' + fmt(gen, 'kWh') + '；家庭用电量 = ' + fmt(use, 'kWh') + '；直接自用电量 = ' +
          fmt(selfUse, 'kWh') + '；自用率 = ' + energyRate(selfUse, gen) + '；自给率 = ' +
          energyRate(selfUse, use) + '；余电 = ' + fmt(gen - selfUse, 'kWh') + '；缺口 = ' +
          fmt(use - selfUse, 'kWh');
      }
    });

  add('solar-load-ramp', 'eng', '负荷曲线爬坡波动',
    '按 0~23 时顺序输入 24 个逐时平均功率 kW（各 0~10000，逗号分隔）；对 23 个相邻间隔计算 ΔP=Pₜ₊₁−Pₜ，输出最大上升/下降变化 kW/h 及发生时段、平均绝对小时变化 kW/h；不跨日闭合（不计 23 时到次日 0 时），不解释成因',
    '0.3,0.25,0.22,0.2,0.2,0.25,0.4,0.7,0.6,0.5,0.5,0.55,0.7,0.6,0.55,0.6,0.8,1.3,1.9,2.1,1.8,1.3,0.9,0.5', {
      '计算': s => {
        const load = parse(s, HOUR_LABELS);
        load.forEach((p, h) => inRange(p, 0, 10000, h + '时功率'));
        let maxUp = -Infinity, maxDown = Infinity, upAt = 0, downAt = 0, absSum = 0;
        for (let h = 0; h < 23; h++) {
          const delta = load[h + 1] - load[h];
          absSum += Math.abs(delta);
          if (delta > maxUp) { maxUp = delta; upAt = h; }
          if (delta < maxDown) { maxDown = delta; downAt = h; }
        }
        const up = maxUp === 0 ? '0' : '+' + fmt(maxUp);
        const step = h => pad2(h) + ':00→' + pad2(h + 1) + ':00';
        return '最大上升爬坡 = ' + up + ' kW/h（' + step(upAt) + '）；最大下降变化 = ' + fmt(maxDown, 'kW/h') +
          '（' + step(downAt) + '）；平均绝对小时变化 = ' + fmt(absSum / 23, 'kW/h') + '（23 个相邻间隔）';
      }
    });

  add('solar-load-standby', 'eng', '待机设备年耗电估算',
    '单台待机功率 W（0.01~1000）、台数（整数 1~10000）、每日待机小时 h（0~24）、天数 d（1~3650，可为小数）；日耗电=功率×台数×小时/1000 kWh，统计期耗电=日耗电×天数，输出合计待机功率 kW、日/期耗电 kWh 与折合日均功率 W；假设待机功率恒定，不含开关机与季节变化',
    '3.5,6,20,365', {
      '计算': s => {
        const [watts, qty, hours, days] = parse(s, ['单台待机功率', '台数', '每日待机小时', '天数']);
        inRange(watts, 0.01, 1000, '单台待机功率');
        integerInRange(qty, 1, 10000, '台数');
        inRange(hours, 0, 24, '每日待机小时');
        inRange(days, 1, 3650, '天数');
        const totalKw = watts * qty / 1000;
        const daily = totalKw * hours;
        const total = daily * days;
        return '待机功率合计 = ' + fmt(totalKw, 'kW') + '；日待机耗电 = ' + fmt(daily, 'kWh') + '；' + fmt(days) +
          ' 天耗电 = ' + fmt(total, 'kWh') + '；折合日均功率 = ' + fmt(totalKw * 1000 * hours / 24, 'W');
      }
    });

  add('solar-load-ev', 'eng', '电动汽车日均充电电量',
    '日行驶里程 km（0~2000）、百公里电耗 kWh/100km（1~100）、充电效率 %（50~100）；电池端日耗电=里程/100×百公里电耗，电网侧日充电量=电池端/充电效率，年化=电网侧×365 天，输出三项 kWh；不含充电待机、温度与电池老化损耗',
    '50,15,90', {
      '计算': s => {
        const [km, consumption, eff] = parse(s, ['日行驶里程', '百公里电耗', '充电效率']);
        inRange(km, 0, 2000, '日行驶里程');
        inRange(consumption, 1, 100, '百公里电耗');
        inRange(eff, 50, 100, '充电效率');
        const battery = km / 100 * consumption;
        const grid = battery / (eff / 100);
        return '电池端日耗电 = ' + fmt(battery, 'kWh') + '；电网侧日充电量 = ' + fmt(grid, 'kWh') +
          '；年化电网侧用电 = ' + fmt(grid * 365, 'kWh') + '（365 天，充电效率 ' + fmt(eff, '%') + '）';
      }
    });

  add('solar-load-diversity', 'eng', '家庭用电同时系数',
    '电器额定功率合计 kW（0.01~1000）、最大同时运行功率 kW（0~额定合计）；同时系数=最大同时运行功率/额定合计×100 %，并输出未同时运行容量 kW；两项均为 kW 口径，仅用于解释负荷曲线，不等同需用系数或需量电费',
    '12,4.8', {
      '计算': s => {
        const [total, peak] = parse(s, ['电器额定功率合计', '最大同时运行功率']);
        inRange(total, 0.01, 1000, '电器额定功率合计');
        inRange(peak, 0, 1000, '最大同时运行功率');
        if (peak > total + 1e-9 * total) fail('最大同时运行功率不能大于电器额定功率合计');
        const p = Math.min(peak, total);
        return '同时系数 = ' + fmt(p / total * 100, '%') + '；未同时运行容量 = ' + fmt(total - p, 'kW') +
          '（最大同时运行功率 ' + fmt(p, 'kW') + '，额定合计 ' + fmt(total, 'kW') + '）';
      }
    });

  /* ---------- Node 自测（示例、结构与边界） ---------- */

  function selfTest() {
    let passed = 0;
    let failed = 0;
    const check = (ok, message) => {
      if (ok) passed++;
      else { failed++; console.error('失败：' + message); }
    };
    const run = (id, input) => {
      const tool = local[id];
      if (!tool) fail('未注册工具：' + id);
      return tool.actions['计算'](input);
    };
    const has = (id, input, re, message) => {
      try {
        const got = run(id, input);
        check(typeof got === 'string' && re.test(got), (message || id) + ' 输出不符合预期：' + got);
      } catch (e) {
        check(false, (message || id) + ' 意外报错：' + e.message);
      }
    };
    const throws = (id, input, re, message) => {
      try {
        const got = run(id, input);
        check(false, (message || id) + ' 应报错但返回：' + got);
      } catch (e) {
        check(e instanceof Error && /[\u3400-\u9fff]/.test(e.message) && (!re || re.test(e.message)),
          (message || id) + ' 错误信息不符合预期：' + e.message);
      }
    };

    const ids = Object.keys(local);
    check(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length + ' 个');
    check(new Set(ids.map(id => local[id].name)).size === ids.length, '工具中文名不得重复');
    for (const id of ids) {
      const t = local[id];
      check(/^solar-[a-z0-9-]+$/.test(id), 'id 前缀或格式错误：' + id);
      check(t.cat === 'eng', id + ' 分类应为 eng');
      check(typeof t.name === 'string' && t.name.trim().length > 0 && !/[<>]/.test(t.name), id + ' 名称不得为空或含标签');
      check(typeof t.desc === 'string' && t.desc.trim().length > 0, id + ' 说明不得为空');
      check(typeof t.sample === 'string' && t.sample.length > 0, id + ' 示例必须为非空字符串');
      check(Object.keys(t.actions).length === 1 && Object.keys(t.actions)[0] === '计算' && typeof t.actions['计算'] === 'function',
        id + ' 必须且只能提供「计算」动作');
      try {
        const out = run(id, t.sample);
        check(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out),
          id + ' 示例输出必须为非空字符串且不含 NaN/Infinity/undefined：' + out);
      } catch (e) {
        check(false, id + ' 示例执行报错：' + e.message);
      }
    }

    /* 日照几何 */
    has('solar-declination', '172', /δ = 23\.4397829394 °.*N = 172/);
    has('solar-declination', '1', /δ = -23\.0018236632 °/);
    has('solar-declination', '366', /δ = -23\.0018236632 °/);
    throws('solar-declination', '0', /1 到 366/);
    throws('solar-declination', '367', /1 到 366/);
    throws('solar-declination', '172.5', /整数/);
    throws('solar-declination', 'abc', /不是有效数字/);
    has('solar-eot', '1', /EoT = -2\.90416896 min/);
    has('solar-eot', '42', /EoT = -14\.1997476828 min/);
    has('solar-eot', '355', /EoT = 2\.17052594886 min/);
    throws('solar-eot', '0', /1 到 366/);
    throws('solar-eot', '367', /1 到 366/);
    has('solar-time', '10,116.4,120,5', /真太阳时 = 9\.84333333333 h（09:50:36）/);
    has('solar-time', '0,116.4,120,0', /真太阳时 = 23\.76 h（23:45:36）/);
    has('solar-time', '23.9,120,120,0', /真太阳时 = 23\.9 h（23:54:00）/);
    throws('solar-time', '24,116.4,120,0', /0 到 24/);
    throws('solar-time', '-0.1,116.4,120,0', /0 到 24/);
    throws('solar-time', '10,181,120,0', /经度/);
    throws('solar-time', '10,116.4,120,31', /均时差/);
    has('solar-noon', '116.4,120,5', /当地钟表正午时刻 = 12:09:24（12\.1566666667 h，相对 12:00 偏移 9\.4 min）/);
    has('solar-noon', '180,-180,0', /正午时刻 = 12:00:00（12 h/);
    throws('solar-noon', '181,120,0', /经度/);
    throws('solar-noon', '116.4,-181,0', /时区中央经线/);
    throws('solar-noon', '116.4,120,-31', /均时差/);
    has('solar-hour-angle', '9', /时角 ω = -45 °（正午前；真太阳时 09:00:00）/);
    has('solar-hour-angle', '12', /时角 ω = 0 °（正午；真太阳时 12:00:00）/);
    has('solar-hour-angle', '15', /时角 ω = 45 °（正午后；真太阳时 15:00:00）/);
    has('solar-hour-angle', '0', /时角 ω = -180 °/);
    throws('solar-hour-angle', '24', /0 到 24/);
    throws('solar-hour-angle', '-1', /0 到 24/);
    has('solar-altitude', '39.9,20,-30', /高度角 α = 57\.5335495107 °；天顶角 ζ = 32\.4664504893 °（地平线以上）/);
    has('solar-altitude', '90,20,0', /高度角 α = 20 °；天顶角 ζ = 70 °/);
    has('solar-altitude', '-90,20,0', /高度角 α = -20 °；天顶角 ζ = 110 °（地平线以下）/);
    throws('solar-altitude', '91,20,0', /纬度/);
    throws('solar-altitude', '40,24,0', /太阳赤纬/);
    throws('solar-altitude', '40,20,181', /时角/);
    has('solar-azimuth', '39.9,20,-30', /方位角 A = 118\.923845549 °/);
    has('solar-azimuth', '10,23.44,0', /方位角 A = 0 °/);
    throws('solar-azimuth', '40,0,180', /高度角≤0°/);
    throws('solar-azimuth', '20,20,0', /天顶/);
    throws('solar-azimuth', '89.5,20,0', /纬度/);
    throws('solar-azimuth', '40,24,0', /太阳赤纬/);
    has('solar-day-length', '39.9,20', /日出时角 ω₀ = 107\.717640279 °；可照时数 = 14\.3623520372 h（约 14 h 22 min）/);
    has('solar-day-length', '0,0', /可照时数 = 12 h/);
    has('solar-day-length', '80,20', /极昼：可照时数 = 24 h/);
    has('solar-day-length', '80,-20', /极夜：可照时数 = 0 h/);
    throws('solar-day-length', '89.95,0', /纬度/);
    throws('solar-day-length', '40,24', /太阳赤纬/);
    has('solar-sunrise-azimuth', '39.9,20', /日出方位角 = 63\.5239710543 °，日落方位角 = 296\.476028946 °/);
    has('solar-sunrise-azimuth', '0,0', /日出方位角 = 90 °，日落方位角 = 270 °/);
    throws('solar-sunrise-azimuth', '80,20', /极昼或极夜/);
    throws('solar-sunrise-azimuth', '80,-20', /极昼或极夜/);
    throws('solar-sunrise-azimuth', '40,24', /太阳赤纬/);
    has('solar-incidence', '39.9,20,-30,30,0', /cosθ = 0\.86048290102；入射角 θ = 30\.6291537019 °/);
    has('solar-incidence', '39.9,20,-30,0,0', /cosθ = 0\.843705916685；入射角 θ = 32\.4664504893 °/);
    has('solar-incidence', '40,20,0,90,180', /组件背面：cosθ = -0\.342020143326/);
    has('solar-incidence', '40,20,0,0,0', /cosθ = 0\.939692620786；入射角 θ = 20 °/);
    throws('solar-incidence', '90,20,0,30,0', /纬度/);
    throws('solar-incidence', '40,20,0,91,0', /倾角 β/);
    throws('solar-incidence', '40,20,0,30,181', /面方位 γ/);
    throws('solar-incidence', '40,20,0,30,-181', /面方位 γ/);

    /* 光伏发电量估算 */
    has('solar-cell-temp', '25,900,45', /电池温度 = 53\.125 °C；相对环境温升 = 28\.125 °C/);
    has('solar-cell-temp', '20,0,45', /电池温度 = 20 °C；相对环境温升 = 0 °C/);
    throws('solar-cell-temp', '61,900,45', /环境温度/);
    throws('solar-cell-temp', '25,1501,45', /斜面辐照度/);
    throws('solar-cell-temp', '25,900,29', /NOCT/);
    has('solar-dc-power', '5.5,850,48,-0.35', /直流功率 = 4\.2986625 kW；辐照修正系数 = 0\.85；温度修正系数 = 0\.9195/);
    has('solar-dc-power', '5.5,0,48,-0.35', /直流功率 = 0 kW/);
    has('solar-dc-power', '5.5,1000,25,0', /直流功率 = 5\.5 kW；辐照修正系数 = 1；温度修正系数 = 1/);
    throws('solar-dc-power', '0,850,48,-0.35', /装机容量/);
    throws('solar-dc-power', '5.5,1501,48,-0.35', /斜面辐照度/);
    throws('solar-dc-power', '5.5,850,86,-0.35', /电池温度/);
    throws('solar-dc-power', '5.5,850,48,0.1', /功率温度系数/);
    has('solar-daily-yield', '5.5,4.25,85', /日交流发电量估算 = 19\.86875 kWh；等效满发小时（按交流侧）= 3\.6125 h/);
    has('solar-daily-yield', '5.5,0,85', /日交流发电量估算 = 0 kWh/);
    has('solar-daily-yield', '5.5,4,100', /22 kWh/);
    throws('solar-daily-yield', '0,4.25,85', /装机容量/);
    throws('solar-daily-yield', '5.5,25,85', /峰值日照时数/);
    throws('solar-daily-yield', '5.5,4.25,101', /系统效率/);
    has('solar-tilt-poa', '5.5,60,39.9,0,30,0.2', /倾斜面日辐照量 = 6\.36381194578 kWh\/m²\/d；相对水平面增益 = 15\.7056717415 %/);
    has('solar-tilt-poa', '5.5,60,39.9,20,0,0.2', /倾斜面日辐照量 = 5\.5 kWh\/m²\/d；相对水平面增益 = 0 %/);
    has('solar-tilt-poa', '5.5,0,39.9,20,30,0.2', /直射分量 = 0 kWh\/m²\/d/);
    throws('solar-tilt-poa', '5.5,60,67,-23.5,30,0.2', /极夜/);
    throws('solar-tilt-poa', '5.5,60,39.9,0,91,0.2', /倾角/);
    throws('solar-tilt-poa', '5.5,60,39.9,0,30,1.1', /地面反射率/);
    throws('solar-tilt-poa', '0,60,39.9,0,30,0.2', /水平面日总辐照量/);
    throws('solar-tilt-poa', '5.5,60,68,0,30,0.2', /纬度/);
    has('solar-loss-chain', '96,5,3,4,2,98', /综合效率 PR = 81\.562392576 %；总损失率 = 18\.437607424 %/);
    has('solar-loss-chain', '100,0,0,0,0,100', /综合效率 PR = 100 %；总损失率 = 0 %/);
    has('solar-loss-chain', '96,5,3,4,2,0', /综合效率 PR = 0 %；总损失率 = 100 %/);
    throws('solar-loss-chain', '49,5,3,4,2,98', /逆变器效率/);
    throws('solar-loss-chain', '96,51,3,4,2,98', /温度损失率/);
    throws('solar-loss-chain', '96,5,3,4,2,101', /可用率/);
    has('solar-inverter-clip', '60,96,50', /交流输出功率 = 50 kW；限发功率 = 7\.6 kW；限发比例 = 13\.1944444444 %/);
    has('solar-inverter-clip', '30,96,50', /交流输出功率 = 28\.8 kW；无限发/);
    has('solar-inverter-clip', '0,96,50', /交流输出功率 = 0 kW；无限发/);
    throws('solar-inverter-clip', '60,96,0', /额定交流功率/);
    throws('solar-inverter-clip', '60,49,50', /逆变器效率/);
    throws('solar-inverter-clip', '-1,96,50', /直流侧输入功率/);
    has('solar-offgrid-size', '8,4,80,90,2,95', /光伏容量估算 = 2\.5 kWp；储能标称容量估算 = 18\.7134502924 kWh（阴雨备电 2 d，负载端可用 16 kWh）/);
    has('solar-offgrid-size', '8,4,80,90,0,95', /储能标称容量估算 = 0 kWh/);
    throws('solar-offgrid-size', '8,0.4,80,90,2,95', /峰值日照时数/);
    throws('solar-offgrid-size', '8,4,80,19,2,95', /放电深度/);
    throws('solar-offgrid-size', '8,4,80,90,11,95', /备电天数/);
    throws('solar-offgrid-size', '0,4,80,90,2,95', /日用电量/);
    has('solar-degradation', '6000,0.55,10', /第 10 年发电量 = 5709\.450835 kWh；前 10 年累计发电量 = 58536\.5717448 kWh/);
    has('solar-degradation', '6000,0,10', /第 10 年发电量 = 6000 kWh；前 10 年累计发电量 = 60000 kWh；相对首年衰减 = 0 %/);
    has('solar-degradation', '6000,0.55,1', /第 1 年发电量 = 6000 kWh；前 1 年累计发电量 = 6000 kWh；相对首年衰减 = 0 %/);
    throws('solar-degradation', '6000,0.55,0', /运行年数/);
    throws('solar-degradation', '6000,0.55,41', /运行年数/);
    throws('solar-degradation', '6000,0.55,1.5', /整数/);
    throws('solar-degradation', '6000,10.1,10', /年衰减率/);
    has('solar-bifacial-gain', '800,120,0.7,4', /背面增益 = 10\.5 %；合计直流功率 = 4\.42 kW（增益功率 0\.42 kW；等效背面辐照度 = 84 W\/m²）/);
    has('solar-bifacial-gain', '800,0,0.7,4', /背面增益 = 0 %；合计直流功率 = 4 kW/);
    has('solar-bifacial-gain', '800,120,0,4', /背面增益 = 0 %；合计直流功率 = 4 kW/);
    throws('solar-bifacial-gain', '0,120,0.7,4', /正面辐照度/);
    throws('solar-bifacial-gain', '800,120,1.01,4', /双面率/);
    throws('solar-bifacial-gain', '800,120,0.7,-1', /正面直流功率/);
    has('solar-monthly-yield', '5,82,2.2,2.8,3.5,4.2,4.8,4.6,5.0,4.7,4.0,3.2,2.5,2.0',
      /年发电量估算 = 5431\.68 kWh；各月发电量 kWh：1月 279\.62，2月 321\.44，3月 444\.85，4月 516\.6，5月 610\.08，6月 565\.8，7月 635\.5，8月 597\.37，9月 492，10月 406\.72，11月 307\.5，12月 254\.2；最高月 = 7月（635\.5 kWh）/);
    has('solar-monthly-yield', '5,82,0,0,0,0,0,0,0,0,0,0,0,0', /年发电量估算 = 0 kWh/);
    throws('solar-monthly-yield', '5,82,2.2,2.8,3.5,4.2,4.8,4.6,5.0,4.7,4.0,3.2,2.5', /需要 14 个数值/);
    throws('solar-monthly-yield', '5,0,2.2,2.8,3.5,4.2,4.8,4.6,5.0,4.7,4.0,3.2,2.5,2.0', /系统效率/);
    throws('solar-monthly-yield', '5,82,2.2,2.8,25,4.2,4.8,4.6,5.0,4.7,4.0,3.2,2.5,2.0', /3月日均峰值日照时数/);

    /* 监测、性能与自用率 */
    has('solar-pr', '7800,5,1850', /性能比 PR = 84\.3243243243 %；计算基准 P×H = 9250 kWh$/);
    has('solar-pr', '0,5,1850', /性能比 PR = 0 %/);
    has('solar-pr', '12000,5,1850', /PR 超过 100 %/);
    throws('solar-pr', '7800,5,0.09', /斜面峰值日照时数/);
    throws('solar-pr', '7800,0,1850', /装机容量/);
    throws('solar-pr', '7800,5,8785', /斜面峰值日照时数/);
    has('solar-specific-yield', '7800,5', /比发电量 = 1560 kWh\/kWp；等效满发小时数 = 1560 h/);
    has('solar-specific-yield', '0,5', /比发电量 = 0 kWh\/kWp；等效满发小时数 = 0 h/);
    throws('solar-specific-yield', '7800,0', /装机容量/);
    throws('solar-specific-yield', '7800,5,1', /需要 2 个数值/);
    has('solar-self-use', '4000,1500,5000', /自用电量 = 2500 kWh；自用率 = 62\.5 %；自给率 = 50 %；网购电量 = 2500 kWh；余电上网占发电量 = 37\.5 %/);
    has('solar-self-use', '4000,4000,500', /自用电量 = 0 kWh；自用率 = 0 %；自给率 = 0 %；网购电量 = 500 kWh；余电上网占发电量 = 100 %/);
    throws('solar-self-use', '4000,4001,5000', /上网电量不能大于光伏发电量/);
    throws('solar-self-use', '4000,500,1000', /不能大于家庭用电量/);
    throws('solar-self-use', '4000,1000,0', /家庭用电量/);
    has('solar-availability', '800,12,16', /故障可用率 = 98\.5 %；综合可用率 = 96\.5 %/);
    has('solar-availability', '800,0,0', /故障可用率 = 100 %；综合可用率 = 100 %/);
    throws('solar-availability', '800,12,789', /之和不能大于统计时长/);
    throws('solar-availability', '800,801,0', /故障停机时间不能大于统计时长/);
    throws('solar-availability', '0.05,0,0', /统计时长/);
    has('solar-data-completeness', '10000,9960', /监测数据完整率 = 99\.6 %；缺失点数 = 40 个（应采 10000 个，有效 9960 个）/);
    has('solar-data-completeness', '10000,0', /监测数据完整率 = 0 %；缺失点数 = 10000 个/);
    throws('solar-data-completeness', '10000,10001', /有效点数不能大于应采点数/);
    throws('solar-data-completeness', '0,0', /应采点数/);
    throws('solar-data-completeness', '10,9.5', /整数/);
    has('solar-soiling-loss', '6.2,6.0', /灰尘遮挡损失率 = 3\.22580645161 %；功率保持率 = 96\.7741935484 %；功率差 = 0\.2 kW/);
    has('solar-soiling-loss', '6.2,6.2', /灰尘遮挡损失率 = 0 %；功率保持率 = 100 %/);
    has('solar-soiling-loss', '6.2,0', /灰尘遮挡损失率 = 100 %；功率保持率 = 0 %/);
    throws('solar-soiling-loss', '6.0,6.2', /不能高于清洁基准功率/);
    throws('solar-soiling-loss', '0,0', /清洁基准功率/);
    has('solar-degradation-rate', '1600,1510,10', /年均衰减率 = 0\.641201897577 %\/年；累计衰减率 = 5\.625 %/);
    has('solar-degradation-rate', '1600,1600,10', /年均衰减率 = 0 %\/年；累计衰减率 = 0 %/);
    throws('solar-degradation-rate', '1600,1601,10', /不能高于首年/);
    throws('solar-degradation-rate', '1600,1510,1', /2 到 40/);
    throws('solar-degradation-rate', '1600,1510,41', /2 到 40/);
    throws('solar-degradation-rate', '1600,1510,2.5', /整数/);
    has('solar-energy-balance', '8000,5200,2600,200', /自用电量占比 = 65 %；上网电量占比 = 32\.5 %；其它去向占比 = 2\.5 %；平衡差（发电−三项合计）= 0 kWh/);
    has('solar-energy-balance', '1000,500,499.5,0', /平衡差（发电−三项合计）= 0\.5 kWh/);
    throws('solar-energy-balance', '8000,5000,2000,500', /电量不平衡/);
    throws('solar-energy-balance', '8000,5200,2600,-1', /其它去向电量/);
    throws('solar-energy-balance', '0,0,0,0', /总发电量/);
    has('solar-inverter-efficiency', '10,9.55,12', /逆变器效率 = 95\.5 %；负载率 = 79\.5833333333 %；功率损耗 = 0\.45 kW$/);
    has('solar-inverter-efficiency', '10,0,12', /逆变器效率 = 0 %；负载率 = 0 %；功率损耗 = 10 kW$/);
    has('solar-inverter-efficiency', '10,9.55,8', /负载率超过 100 %/);
    throws('solar-inverter-efficiency', '10,10.1,12', /交流输出功率不能大于直流输入功率/);
    throws('solar-inverter-efficiency', '0,0,12', /直流输入功率/);
    throws('solar-inverter-efficiency', '10,9.55,0', /额定交流功率/);
    has('solar-curtailment-rate', '350,10000', /限发率（弃光率）= 3\.5 %；实际可消纳率 = 96\.5 %；限发电量 = 350 kWh/);
    has('solar-curtailment-rate', '0,10000', /限发率（弃光率）= 0 %；实际可消纳率 = 100 %/);
    has('solar-curtailment-rate', '10000,10000', /限发率（弃光率）= 100 %；实际可消纳率 = 0 %/);
    throws('solar-curtailment-rate', '10001,10000', /限发电量不能大于理论可发电量/);
    throws('solar-curtailment-rate', '0,0', /理论可发电量/);
    throws('solar-curtailment-rate', '-1,100', /限发电量/);

    /* 家庭用电曲线与负荷 */
    has('solar-load-curve', local['solar-load-curve'].sample, /日用电量 = 10 kWh；最高小时平均功率 = 2\.16 kW（18:00–19:00）；24 h 曲线：0时 0\.15 kW，1时 0\.15 kW，2时 0\.15 kW，3时 0\.15 kW，4时 0\.15 kW，5时 0\.15 kW，6时 0\.15 kW，7时 1\.35 kW，8时 0 kW，9时 0 kW，10时 0 kW，11时 0 kW，12时 0\.16 kW.*23时 0 kW$/);
    has('solar-load-curve', '1000,23.5,1,1', /日用电量 = 1 kWh；最高小时平均功率 = 0\.5 kW（00:00–01:00）；24 h 曲线：0时 0\.5 kW，1时 0 kW.*23时 0\.5 kW$/);
    has('solar-load-curve', '240,0,24,1', /日用电量 = 5\.76 kWh；最高小时平均功率 = 0\.24 kW/);
    throws('solar-load-curve', '', /至少 1 行/);
    throws('solar-load-curve', '1000,18,2', /需要 4 个数值/);
    throws('solar-load-curve', '0,18,2,1', /功率必须在 0 到 60000 W/);
    throws('solar-load-curve', '1000,24,2,1', /起始时刻必须在 0 到 24 h/);
    throws('solar-load-curve', '1000,18,0,1', /时长必须在 0 到 24 h/);
    throws('solar-load-curve', '1000,18,25,1', /时长必须在 0 到 24 h/);
    throws('solar-load-curve', '1000,18,2,1.5', /数量必须是 1 到 100 之间的整数/);
    throws('solar-load-curve', Array(31).fill('100,18,1,1').join('\n'), /最多输入 30 行/);
    throws('solar-load-curve', 123, /请输入多行电器数据/);
    has('solar-load-blocks', '0.3,0.25,0.6,0.5,1.2,1.8', /日用电量 = 18\.6 kWh；全天平均负荷 = 0\.775 kW；最高负荷时段 = 20–24 时（1\.8 kW）；最低负荷时段 = 04–08 时（0\.25 kW）；各段电量 kWh：1\.2 \/ 1 \/ 2\.4 \/ 2 \/ 4\.8 \/ 7\.2/);
    has('solar-load-blocks', '0,0,0,0,0,0', /日用电量 = 0 kWh；全天平均负荷 = 0 kW/);
    throws('solar-load-blocks', '0.3,0.25,0.6,0.5,1.2', /需要 6 个数值/);
    throws('solar-load-blocks', '0.3,0.25,0.6,0.5,1.2,-0.1', /20–24时平均功率/);
    throws('solar-load-blocks', '0.3,0.25,0.6,0.5,1.2,1001', /20–24时平均功率/);
    has('solar-load-stats', local['solar-load-stats'].sample, /日用电量 = 17\.72 kWh；平均负荷 = 0\.738333333333 kW；最大负荷 = 2\.1 kW（19:00–20:00）；最小负荷 = 0\.2 kW（03:00–04:00）；峰谷差 = 1\.9 kW；峰谷差率 = 90\.4761904762 %；日负荷率 = 35\.1587301587 %/);
    has('solar-load-stats', '1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1', /日用电量 = 24 kWh；平均负荷 = 1 kW；最大负荷 = 1 kW（00:00–01:00）；最小负荷 = 1 kW（00:00–01:00）；峰谷差 = 0 kW；峰谷差率 = 0 %；日负荷率 = 100 %/);
    throws('solar-load-stats', Array(24).fill('0').join(','), /不能全为 0/);
    throws('solar-load-stats', Array(23).fill('1').join(','), /需要 24 个数值/);
    throws('solar-load-stats', Array(24).fill('1').join(',').replace(/^1/, '-1'), /0时功率/);
    throws('solar-load-stats', Array(23).fill('1').concat('1001').join(','), /23时功率/);
    has('solar-load-base', '12,0.3', /基础电量 = 7\.2 kWh（占 60 %）；可调电量 = 4\.8 kWh（占 40 %）；可调电量折合全天平均功率 = 0\.2 kW/);
    has('solar-load-base', '12,0', /基础电量 = 0 kWh（占 0 %）；可调电量 = 12 kWh（占 100 %）；可调电量折合全天平均功率 = 0\.5 kW/);
    throws('solar-load-base', '12,0.51', /基础负荷×24 h 超过日用电量/);
    throws('solar-load-base', '12,-0.1', /基础负荷功率/);
    throws('solar-load-base', '0.001,1', /日用电量/);
    has('solar-load-shift', '1.2,0.4,0.2', /转移后峰时负荷 = 1 kW；转移后谷时负荷 = 0\.6 kW；峰谷差由 0\.8 kW 降至 0\.4 kW（降低 50 %）/);
    has('solar-load-shift', '1.2,0.4,0', /转移后峰时负荷 = 1\.2 kW；转移后谷时负荷 = 0\.4 kW；峰谷差由 0\.8 kW 降至 0\.8 kW（降低 0 %）/);
    has('solar-load-shift', '1.2,0.4,0.4', /转移后峰时负荷 = 0\.8 kW；转移后谷时负荷 = 0\.8 kW；峰谷差由 0\.8 kW 降至 0 kW（降低 100 %）/);
    throws('solar-load-shift', '0.4,0.4,0', /峰时负荷必须大于谷时负荷/);
    throws('solar-load-shift', '0.4,1.2,0', /峰时负荷必须大于谷时负荷/);
    throws('solar-load-shift', '1.2,0.4,0.41', /不能超过峰谷差的一半/);
    throws('solar-load-shift', '1.2,0.4,-0.1', /转移功率/);
    has('solar-load-match', local['solar-load-match'].sample, /光伏发电量 = 23 kWh；家庭用电量 = 19\.37 kWh；直接自用电量 = 7\.9 kWh；自用率 = 34\.347826087 %；自给率 = 40\.7847186371 %；余电 = 15\.1 kWh；缺口 = 11\.47 kWh/);
    has('solar-load-match', Array(24).fill('2').join(',') + '\n' + Array(24).fill('1').join(','), /直接自用电量 = 24 kWh；自用率 = 50 %；自给率 = 100 %；余电 = 24 kWh；缺口 = 0 kWh/);
    throws('solar-load-match', Array(24).fill('1').join(','), /需要 2 行数据/);
    throws('solar-load-match', Array(24).fill('1').join(',') + '\n' + Array(24).fill('1').join(',') + '\n' + Array(24).fill('1').join(','), /需要 2 行数据/);
    throws('solar-load-match', Array(23).fill('1').join(',') + '\n' + Array(24).fill('1').join(','), /第 1 行光伏需要 24 个数值/);
    throws('solar-load-match', Array(24).fill('1').join(',') + '\n' + Array(24).fill('1').join(',').replace(/^1/, '-1'), /第 2 行负荷第 1 项（0时）/);
    has('solar-load-match', Array(24).fill('0').join(',') + '\n' + Array(24).fill('1').join(','), /自用率 = 无定义；自给率 = 0 %；余电 = 0 kWh；缺口 = 24 kWh/);
    has('solar-load-match', Array(24).fill('1').join(',') + '\n' + Array(24).fill('0').join(','), /自用率 = 0 %；自给率 = 无定义；余电 = 24 kWh；缺口 = 0 kWh/);
    throws('solar-load-match', '', /输入不能为空/);
    has('solar-load-ramp', local['solar-load-ramp'].sample, /最大上升爬坡 = \+0\.6 kW\/h（17:00→18:00）；最大下降变化 = -0\.5 kW\/h（20:00→21:00）；平均绝对小时变化 = 0\.186956521739 kW\/h/);
    has('solar-load-ramp', Array(24).fill('1').join(','), /最大上升爬坡 = 0 kW\/h（00:00→01:00）；最大下降变化 = 0 kW\/h（00:00→01:00）；平均绝对小时变化 = 0 kW\/h/);
    throws('solar-load-ramp', Array(23).fill('1').join(','), /需要 24 个数值/);
    throws('solar-load-ramp', Array(24).fill('1').join(',').replace(/^1/, '-0.1'), /0时功率/);
    throws('solar-load-ramp', Array(24).fill('10001').join(','), /0时功率/);
    has('solar-load-standby', '3.5,6,20,365', /待机功率合计 = 0\.021 kW；日待机耗电 = 0\.42 kWh；365 天耗电 = 153\.3 kWh；折合日均功率 = 17\.5 W/);
    has('solar-load-standby', '3.5,6,0,365', /日待机耗电 = 0 kWh；365 天耗电 = 0 kWh/);
    throws('solar-load-standby', '3.5,0,20,365', /台数必须是 1 到 10000 之间的整数/);
    throws('solar-load-standby', '3.5,6.5,20,365', /台数必须是 1 到 10000 之间的整数/);
    throws('solar-load-standby', '3.5,6,25,365', /每日待机小时/);
    throws('solar-load-standby', '3.5,6,20,0', /天数/);
    throws('solar-load-standby', '0,6,20,365', /单台待机功率/);
    has('solar-load-ev', '50,15,90', /电池端日耗电 = 7\.5 kWh；电网侧日充电量 = 8\.33333333333 kWh；年化电网侧用电 = 3041\.66666667 kWh/);
    has('solar-load-ev', '0,15,90', /电池端日耗电 = 0 kWh；电网侧日充电量 = 0 kWh；年化电网侧用电 = 0 kWh/);
    throws('solar-load-ev', '50,0,90', /百公里电耗/);
    throws('solar-load-ev', '50,15,49', /充电效率/);
    throws('solar-load-ev', '-1,15,90', /日行驶里程/);
    has('solar-load-diversity', '12,4.8', /同时系数 = 40 %；未同时运行容量 = 7\.2 kW/);
    has('solar-load-diversity', '12,0', /同时系数 = 0 %；未同时运行容量 = 12 kW/);
    has('solar-load-diversity', '12,12', /同时系数 = 100 %；未同时运行容量 = 0 kW/);
    throws('solar-load-diversity', '12,12.1', /不能大于电器额定功率合计/);
    throws('solar-load-diversity', '0,0', /电器额定功率合计/);
    throws('solar-load-diversity', '12,-0.1', /最大同时运行功率/);

    /* 通用解析边界 */
    for (const id of ['solar-declination', 'solar-eot', 'solar-hour-angle']) {
      throws(id, '', /输入不能为空/);
      throws(id, '1,,2', /需要 1 个数值/);
      throws(id, 123, /请输入/);
      throws(id, '1e999', /不是有效数字|超出可计算范围/);
    }
    for (const id of ['solar-pr', 'solar-specific-yield']) {
      throws(id, '', /输入不能为空/);
      throws(id, '1,,2', /不能为空|需要/);
      throws(id, 123, /请输入/);
    }
    throws('solar-pr', '1e999,5,1850', /不是有效数字|超出可计算范围/);
    throws('solar-load-match', '1,2,3\n4,5,6', /第 1 行光伏需要 24 个数值/);
    has('solar-load-curve', '1000,18,2,1\n\n2000,19,1,1', /日用电量 = 4 kWh；最高小时平均功率 = 3 kW（19:00–20:00）/, '含空行的多行输入应跳过空行并正常计算');

    if (failed) {
      console.error('solar.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项。');
      process.exitCode = 1;
    } else {
      console.log('solar.js 自测通过：' + passed + ' 项断言，40 个 solar- 工具。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
