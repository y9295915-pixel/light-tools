/* stage.js — 舞台灯光、投影、LED 屏与演出执行（40 项，cat=media，id 前缀 stage-）
 * 经典脚本 IIFE，纯离线：不联网、不读写文件、不操作 DOM，只做数值计算并返回文本。
 * 依赖页面已有的全局 add(id, cat, 名称, 说明, 示例, { '计算': s => 结果字符串 })。
 * 输入一般为英文或中文逗号分隔的数字；stage-curfew 的两个时刻写作 HH:MM。
 * 说明中写明参数顺序与单位；错误信息全部为中文；不含活动议程/展位/签到等 event.js 已有内容。
 * 所有结果均为公式估算，不含安全建议；自测：node stage.js
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const add = (id, cat, name, desc, sample, actions) => {
    entries.push({ id, cat, name, desc, sample: String(sample), actions });
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, String(sample), actions);
  };

  const PI = Math.PI;
  const G = 9.80665;
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

  const MIXER_SIZES = [16, 24, 32, 48, 64, 96, 128];
  const FOOT_LAMBERT = 3.42626; // 1 fL = 3.42626 cd/m²

  function fail(message) { throw new Error(message); }

  function nf(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (d === undefined) d = 2;
    let t = x.toFixed(d);
    if (/^-0(?:\.0+)?$/.test(t)) t = t.slice(1);
    return t;
  }

  function sgn(x, d) {
    if (d === undefined) d = 2;
    const eps = 0.5 * Math.pow(10, -d);
    if (Math.abs(x) < eps) x = 0;
    return (x > 0 ? '+' : '') + nf(x, d);
  }

  function count(x) { return String(Math.round(x)); }

  // 向上取整，带 1e-9 容差，避免 9.76/1.22 这类整除被浮点误差多算 1
  function ceilSafe(x) { return Math.ceil(x - 1e-9); }

  function oneNum(raw, label) {
    const shown = String(raw == null ? '' : raw).trim();
    const token = shown.replace(/[−－]/g, '-').replace(/＋/g, '+');
    if (!token) fail(label + '不能为空');
    if (!NUM_RE.test(token) || !Number.isFinite(Number(token))) fail(label + '不是有效数字：' + shown);
    return Number(token);
  }

  function parseNums(s, labels) {
    const text = String(s == null ? '' : s).trim();
    if (!text) fail('输入不能为空，请按说明用逗号分隔填写 ' + labels.length + ' 个参数');
    const parts = text.split(/[,，]/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个参数（' + labels.join('、') + '），请用逗号分隔，当前为 ' + parts.length + ' 项');
    }
    return parts.map((part, i) => oneNum(part, '第 ' + (i + 1) + ' 项“' + labels[i] + '”'));
  }

  function rng(x, label, min, max) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    if (x < min || x > max) fail(label + '必须在 ' + min + '～' + max + ' 之间');
    return x;
  }

  function pos(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    if (!(x > 0)) fail(label + '必须大于 0');
    return x;
  }

  function intg(x, label, min, max) {
    if (!Number.isInteger(x)) fail(label + '必须是整数');
    if (x < min || x > max) fail(label + '必须在 ' + min + '～' + max + ' 的整数范围内');
    return x;
  }

  // 时刻 HH:MM -> 从 00:00 起的分钟数
  function parseClock(raw, label) {
    const t = String(raw == null ? '' : raw).trim().replace(/：/g, ':');
    const m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (!m) fail(label + '应写作 HH:MM（例如 20:00）');
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) fail(label + '超出有效时间范围（00:00～23:59）');
    return h * 60 + mi;
  }

  function fmtClock(absMin) {
    const m = ((absMin % 1440) + 1440) % 1440;
    const h = Math.floor(m / 60), mi = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /* ================= 舞台灯光、配电与吊挂 ================= */

  // 1. 灯具总功率与配电电流
  add('stage-power-load', 'media', '灯具总功率与配电电流',
    '单灯功率 W（1～20000）,灯具数量（整数 1～2000）,供电电压（三相填线电压）V（100～480）,相数（1 或 3）,功率因数（0.5～1）→ 总功率 kW、计算电流 A（三相假定负载平衡）',
    '575,24,380,3,0.9', {
      '计算': s => {
        const [lampW, n, volt, phase, pf] = parseNums(s, ['单灯功率', '灯具数量', '供电电压', '相数', '功率因数']);
        rng(lampW, '单灯功率', 1, 20000);
        intg(n, '灯具数量', 1, 2000);
        rng(volt, '供电电压', 100, 480);
        if (phase !== 1 && phase !== 3) fail('相数只能填 1（单相）或 3（三相）');
        rng(pf, '功率因数', 0.5, 1);
        const pKw = lampW * n / 1000;
        const cur = phase === 1 ? pKw * 1000 / (volt * pf) : pKw * 1000 / (Math.sqrt(3) * volt * pf);



        return '总功率：' + nf(pKw, 2) + ' kW；' + (phase === 3 ? '三相平衡计算电流' : '单相计算电流') + '：' +
          nf(cur, 2) + ' A（仅估算稳态线电流，不用于保护器件选型）';

      }
    });

  // 2. 调光回路配置与每路负载
  add('stage-dimmer-circuit', 'media', '调光回路配置与每路负载',
    '灯具总数（整数 1～2000）,单灯功率 W（1～20000）,每回路功率上限 W（500～20000）,备用回路比例 %（0～100）→ 每路最多灯数、基本回路数、含备用回路数、实际单路最大负载 W',
    '48,575,3000,20', {
      '计算': s => {
        const [total, lampW, limit, sparePct] = parseNums(s, ['灯具总数', '单灯功率', '每回路功率上限', '备用回路比例']);
        intg(total, '灯具总数', 1, 2000);
        rng(lampW, '单灯功率', 1, 20000);
        rng(limit, '每回路功率上限', 500, 20000);
        rng(sparePct, '备用回路比例', 0, 100);
        if (lampW > limit + 1e-9) fail('单灯功率 ' + nf(lampW, 1) + ' W 超过每回路功率上限 ' + nf(limit, 1) + ' W');
        const per = Math.floor(limit / lampW + 1e-9);
        const base = ceilSafe(total / per);
        const withSpare = ceilSafe(base * (1 + sparePct / 100));
        const maxActual = ceilSafe(total / base);
        return '每路最多：' + per + ' 只；基本回路：' + base + ' 路；含 ' + nf(sparePct, 1) + '% 备用：' + withSpare +
          ' 路；实际单路最大负载：' + nf(maxActual * lampW, 2) + ' W（' + maxActual + ' 只，均分后）';
      }
    });

  // 3. 演出发电机容量估算
  add('stage-generator', 'media', '演出发电机容量估算',
    '总用电功率 kW（0.5～2000）,功率因数（0.5～1）,同时使用系数（0.3～1）,预留余量 %（0～100）→ 计算有功 kW、视在功率 kVA、含余量 kVA',
    '80,0.85,0.8,25', {
      '计算': s => {
        const [kw, pf, demand, reserve] = parseNums(s, ['总用电功率', '功率因数', '同时使用系数', '预留余量']);
        rng(kw, '总用电功率', 0.5, 2000);
        rng(pf, '功率因数', 0.5, 1);
        rng(demand, '同时使用系数', 0.3, 1);
        rng(reserve, '预留余量', 0, 100);
        const pCalc = kw * demand;
        const sCalc = pCalc / pf;
        const sMargin = sCalc * (1 + reserve / 100);

        return '计算有功：' + nf(pCalc, 2) + ' kW；视在功率：' + nf(sCalc, 2) + ' kVA；含 ' + nf(reserve, 1) +
          '% 余量：' + nf(sMargin, 2) + ' kVA（仅为负荷估算）';
      }
    });

  // 4. DMX 地址与 Universe 规划
  add('stage-dmx-address', 'media', 'DMX 地址与 Universe 规划',
    '起始地址（1～512）,单台占用通道数（整数 1～512）,灯具数量（整数 1～1024）→ 总占用通道数、末台起始地址、末台 Universe 与本地地址范围、占用 Universe 数、末 Universe 剩余通道；单台灯具不得跨越 512 边界',
    '1,16,24', {
      '计算': s => {
        const [start, ch, n] = parseNums(s, ['起始地址', '单台通道数', '灯具数量']);
        intg(start, '起始地址', 1, 512);
        intg(ch, '单台通道数', 1, 512);
        intg(n, '灯具数量', 1, 1024);
        for (let i = 0; i < n; i++) {
          const absStart = start + i * ch;
          const localStart = ((absStart - 1) % 512) + 1;
          if (localStart + ch - 1 > 512) {
            fail('第 ' + (i + 1) + ' 台灯具跨越 Universe 边界（绝对地址 ' + absStart + '～' + (absStart + ch - 1) +
              '），请减少灯具数量或调整起始地址');
          }
        }
        const totalCh = n * ch;
        const firstUni = Math.floor((start - 1) / 512) + 1;
        const lastAbsStart = start + (n - 1) * ch;
        const lastAbsEnd = lastAbsStart + ch - 1;
        const lastUni = Math.floor((lastAbsEnd - 1) / 512) + 1;
        const localStart = ((lastAbsStart - 1) % 512) + 1;
        const localEnd = ((lastAbsEnd - 1) % 512) + 1;
        const usedUni = lastUni - firstUni + 1;
        return '总占用通道：' + totalCh + ' 个；末台起始地址：' + lastAbsStart + '（Universe ' + lastUni + ' 的 ' + localStart +
          ' 通道）；末台范围：Universe ' + lastUni + ' 的 ' + localStart + '～' + localEnd + ' 通道；占用 Universe：' +
          usedUni + ' 个；末 Universe 剩余：' + (512 - localEnd) + ' 通道';
      }
    });

  // 5. DMX 数值到光输出
  add('stage-dmx-curve', 'media', 'DMX 数值到光输出百分比',
    'DMX 数值（整数 0～255）,调光曲线（1 线性、2 平方律、3 sRGB、4 伽马 2.2）→ 光输出 %、等效 8 位输出级、线性曲线输出 %、与线性的差值 百分点',
    '128,2', {
      '计算': s => {
        const [dmx, mode] = parseNums(s, ['DMX 数值', '调光曲线']);
        intg(dmx, 'DMX 数值', 0, 255);
        intg(mode, '调光曲线', 1, 4);
        const x = dmx / 255;
        let y, name;
        if (mode === 1) { y = x; name = '线性'; }
        else if (mode === 2) { y = x * x; name = '平方律'; }
        else if (mode === 3) { y = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); name = 'sRGB'; }
        else { y = Math.pow(x, 2.2); name = '伽马 2.2'; }
        const linear = x * 100, out = y * 100, diff = out - linear;
        const level = Math.round(y * 255);
        return '光输出：' + nf(out, 2) + '%；等效 8 位输出级：' + level + '/255；线性曲线下为 ' + nf(linear, 2) +
          '%（差值 ' + sgn(diff, 2) + ' 个百分点）；曲线：' + name;
      }
    });

  // 6. 灯位投射距离与地面光斑
  add('stage-spot-floor', 'media', '灯位投射距离与地面光斑',
    '灯具光强 cd（1～5000000）,安装高度 m（0.5～50）,水平投射距离 m（0～100）,光束角 °（2～120）→ 投射距离 m、入射角 °、光斑直径 m、地面椭圆长轴 m、地面中心照度 lx；自由场、法向光强恒定、余弦入射',
    '20000,8,6,26', {
      '计算': s => {
        const [cd, h, d, beam] = parseNums(s, ['灯具光强', '安装高度', '水平投射距离', '光束角']);
        rng(cd, '灯具光强', 1, 5000000);
        rng(h, '安装高度', 0.5, 50);
        rng(d, '水平投射距离', 0, 100);
        rng(beam, '光束角', 2, 120);
        const range = Math.sqrt(h * h + d * d);
        const theta = Math.atan2(d, h);
        const radius = range * Math.tan(beam / 2 * PI / 180);
        const diam = 2 * radius;
        const longAxis = diam / Math.cos(theta);
        const illum = cd * Math.cos(theta) / (range * range);
        return '投射距离：' + nf(range, 2) + ' m；入射角（与竖直方向）：' + nf(theta * 180 / PI, 2) + '°；光斑直径：' +
          nf(diam, 2) + ' m；地面椭圆长轴：' + nf(longAxis, 2) + ' m；地面中心照度：' + nf(illum, 1) + ' lx';
      }
    });

  // 7. 舞台平均照度与灯具数量
  add('stage-lighting-lux', 'media', '舞台平均照度与灯具数量',
    '目标照度 lx（10～5000）,受照面积 m²（1～5000）,单灯光通量 lm（100～200000）,利用系数（0.1～1）,维护系数（0.3～1）→ 需总光通量 lm、理论灯具数、应配灯具数（向上取整）、实际平均照度 lx；流明法',
    '800,120,15000,0.55,0.8', {
      '计算': s => {
        const [lux, area, flux, cu, mf] = parseNums(s, ['目标照度', '受照面积', '单灯光通量', '利用系数', '维护系数']);
        rng(lux, '目标照度', 10, 5000);
        rng(area, '受照面积', 1, 5000);
        rng(flux, '单灯光通量', 100, 200000);
        rng(cu, '利用系数', 0.1, 1);
        rng(mf, '维护系数', 0.3, 1);
        const totalFlux = lux * area / (cu * mf);
        const raw = totalFlux / flux;
        const n = ceilSafe(raw);
        const actual = n * flux * cu * mf / area;
        return '需总光通量：' + nf(totalFlux, 0) + ' lm；理论灯具数：' + nf(raw, 2) + ' 只；应配灯具：' + n +
          ' 只；实际平均照度：' + nf(actual, 1) + ' lx；有效光通利用率：' + nf(cu * mf, 3);
      }
    });

  // 8. 两点吊挂支座反力
  add('stage-rig-reaction', 'media', '两点吊挂支座反力',
    '吊挂总载荷 kg（1～20000）,重心距左吊点 m（0～吊点间距）,两吊点间距 m（0.5～50）→ 总载荷 kN、左吊点反力 kN、右吊点反力 kN、左右分担比例 %；静力平衡、g=9.80665 m/s²',
    '800,2,6', {
      '计算': s => {
        const [mass, a, span] = parseNums(s, ['吊挂总载荷', '重心距左吊点', '两吊点间距']);
        rng(mass, '吊挂总载荷', 1, 20000);
        rng(span, '两吊点间距', 0.5, 50);
        rng(a, '重心距左吊点', 0, span);
        const weight = mass * G / 1000;
        const left = weight * (span - a) / span;
        const right = weight * a / span;
        return '总载荷：' + nf(weight, 3) + ' kN；左吊点反力：' + nf(left, 3) + ' kN（' + nf(left / weight * 100, 2) +
          '%）；右吊点反力：' + nf(right, 3) + ' kN（' + nf(right / weight * 100, 2) + '%）；重心位置：距左 ' +
          nf(a, 2) + ' m（吊点间距 ' + nf(span, 2) + ' m）';
      }
    });

  // 9. 桁架与灯具吊挂总载荷
  add('stage-truss-load', 'media', '桁架与灯具吊挂总载荷',
    '桁架长度 m（1～50）,桁架线重 kg/m（1～100）,单灯重量 kg（0.5～200）,灯具数量（整数 1～200）,吊点数量（整数 1～12）,动载系数（1～2）→ 静载总重 kg、静载总载荷 kN、每吊点静载 kN、含动载每点 kN、动载总载荷 kN；均分载荷',
    '12,18,32,16,2,1.3', {
      '计算': s => {
        const [len, kgPerM, lampKg, n, points, factor] = parseNums(s, ['桁架长度', '桁架线重', '单灯重量', '灯具数量', '吊点数量', '动载系数']);
        rng(len, '桁架长度', 1, 50);
        rng(kgPerM, '桁架线重', 1, 100);
        rng(lampKg, '单灯重量', 0.5, 200);
        intg(n, '灯具数量', 1, 200);
        intg(points, '吊点数量', 1, 12);
        rng(factor, '动载系数', 1, 2);
        const mass = len * kgPerM + n * lampKg;
        const staticKn = mass * G / 1000;
        const dynamicKn = staticKn * factor;
        return '静载总重：' + nf(mass, 1) + ' kg（' + nf(staticKn, 3) + ' kN）；每吊点静载：' + nf(staticKn / points, 3) +
          ' kN；含 ' + nf(factor, 2) + ' 动载每点：' + nf(dynamicKn / points, 3) + ' kN；动载总载荷：' + nf(dynamicKn, 3) +
          ' kN；吊点：' + points + ' 个';
      }
    });

  // 10. 拼装舞台台板与支撑配置
  add('stage-deck', 'media', '拼装舞台台板与支撑配置',
    '舞台宽 m（1～50）,舞台深 m（0.5～30）,台板宽 m（0.5～5）,台板深 m（0.5～5）,损耗率 %（0～30）→ 横向块数、纵向块数、理论台板数、含损耗采购数、实际台面尺寸 m、实际面积 m²、支撑腿数（每块 4 条）',
    '10,7.5,1.22,2.44,5', {
      '计算': s => {
        const [w, d, pw, pd, loss] = parseNums(s, ['舞台宽', '舞台深', '台板宽', '台板深', '损耗率']);
        rng(w, '舞台宽', 1, 50);
        rng(d, '舞台深', 0.5, 30);
        rng(pw, '台板宽', 0.5, 5);
        rng(pd, '台板深', 0.5, 5);
        rng(loss, '损耗率', 0, 30);
        const cols = ceilSafe(w / pw), rows = ceilSafe(d / pd);
        const theory = cols * rows;
        const purchase = ceilSafe(theory * (1 + loss / 100));
        const actualW = cols * pw, actualD = rows * pd;
        return '横向：' + cols + ' 块，纵向：' + rows + ' 块；理论台板：' + theory + ' 块；含 ' + nf(loss, 1) +
          '% 损耗采购：' + purchase + ' 块；实际台面：' + nf(actualW, 2) + ' × ' + nf(actualD, 2) + ' m（' +
          nf(actualW * actualD, 2) + ' m²）；支撑腿（每块 4 条）：' + (theory * 4) + ' 条';
      }
    });

  // 11. 舞台台阶级数与进深
  add('stage-steps', 'media', '舞台台阶级数与进深',
    '台高 cm（30～200）,单级踏步高上限 cm（12～20）,踏面深 cm（25～40）→ 台阶级数、实际踏步高 cm、踏面数、总水平进深 m、平均坡度 °；按不超过设定踏步高向上取级',
    '100,16,30', {
      '计算': s => {
        const [height, riseMax, tread] = parseNums(s, ['台高', '单级踏步高', '踏面深']);
        rng(height, '台高', 30, 200);
        rng(riseMax, '单级踏步高', 12, 20);
        rng(tread, '踏面深', 25, 40);
        const risers = ceilSafe(height / riseMax);
        const actualRise = height / risers;
        const treads = risers - 1;
        const runM = treads * tread / 100;
        const slope = Math.atan2(height, treads * tread) * 180 / PI;
        let note = '';
        if (actualRise < 12 - 1e-9) note = '；提示：实际踏步高低于 12 cm';
        else if (actualRise > 20 + 1e-9) note = '；提示：实际踏步高高于 20 cm';
        return '台阶级数：' + risers + ' 级；实际踏步高：' + nf(actualRise, 2) + ' cm；踏面数：' + treads +
          ' 个；总水平进深：' + nf(runM, 2) + ' m；平均坡度：' + nf(slope, 2) + '°' + note;
      }
    });

  // 12. 色片透光率与光损
  add('stage-color-loss', 'media', '色片透光与光损',
    '光源光通量 lm（100～200000）,单片色片透光率 %（1～100）,叠加片数（整数 1～5）→ 透过光通量 lm、综合透过率 %、光损 dB、光学密度；各片同透光率、忽略反射与热衰减',
    '12000,45,2', {
      '计算': s => {
        const [flux, trans, n] = parseNums(s, ['光源光通量', '单片透光率', '叠加片数']);
        rng(flux, '光源光通量', 100, 200000);
        rng(trans, '单片透光率', 1, 100);
        intg(n, '叠加片数', 1, 5);
        const t = Math.pow(trans / 100, n);
        const out = flux * t;
        const lossDb = -10 * Math.log10(t);
        const od = -Math.log10(t);
        return '透过光通量：' + nf(out, 1) + ' lm；综合透过率：' + nf(t * 100, 2) + '%；光损：' + nf(lossDb, 3) +
          ' dB；光学密度：' + nf(od, 3) + '；单片平均透过率：' + nf(trans, 2) + '%';
      }
    });

  /* ================= 投影与幕布 ================= */

  // 13. 投射比求画面与距离
  add('stage-throw-screen', 'media', '投射比求画面与距离',
    '投射比（投射距离÷画面宽度，0.2～10）,画面宽度 m（0.5～50）,宽高比（宽÷高，16:9 填 1.7778）→ 投射距离 m、画面高度 m、对角线 m、画面面积 m²',
    '1.5,8,1.7778', {
      '计算': s => {
        const [ratio, width, aspect] = parseNums(s, ['投射比', '画面宽度', '宽高比']);
        rng(ratio, '投射比', 0.2, 10);
        rng(width, '画面宽度', 0.5, 50);
        rng(aspect, '宽高比', 0.5, 4);
        const dist = ratio * width;
        const height = width / aspect;
        const diag = Math.sqrt(width * width + height * height);
        return '投射距离：' + nf(dist, 2) + ' m；画面高度：' + nf(height, 2) + ' m；对角线：' + nf(diag, 2) +
          ' m；画面面积：' + nf(width * height, 2) + ' m²；投射比：' + nf(ratio, 3);
      }
    });

  // 14. 投影镜头焦距选型
  add('stage-lens-focal', 'media', '投影镜头焦距选型',
    '芯片有效宽度 mm（5～80）,目标画面宽度 m（0.5～50）,投射距离 m（1～100）→ 所需镜头焦距 mm、投射比、水平视角 °；薄透镜近似',
    '19.5,8,12', {
      '计算': s => {
        const [chip, width, dist] = parseNums(s, ['芯片宽度', '画面宽度', '投射距离']);
        rng(chip, '芯片宽度', 5, 80);
        rng(width, '画面宽度', 0.5, 50);
        rng(dist, '投射距离', 1, 100);
        const focal = chip * dist / width;
        const ratio = dist / width;
        const fov = 2 * Math.atan(chip / (2 * focal)) * 180 / PI;
        return '所需镜头焦距：' + nf(focal, 2) + ' mm；投射比：' + nf(ratio, 3) + '；水平视角：' + nf(fov, 2) +
          '°；芯片宽度：' + nf(chip, 2) + ' mm';
      }
    });

  // 15. 幕布对角线换算尺寸
  add('stage-screen-size', 'media', '幕布对角线换算尺寸',
    '对角线英寸（10～1000）,宽高比（宽÷高，16:9 填 1.7778）→ 画面宽度 m、画面高度 m、对角线 m、面积 m²',
    '150,1.7778', {
      '计算': s => {
        const [inch, aspect] = parseNums(s, ['对角线英寸', '宽高比']);
        rng(inch, '对角线英寸', 10, 1000);
        rng(aspect, '宽高比', 0.5, 4);
        const diag = inch * 0.0254;
        const h = diag / Math.sqrt(aspect * aspect + 1);
        const w = aspect * h;
        return '宽度：' + nf(w, 2) + ' m；高度：' + nf(h, 2) + ' m；对角线：' + nf(diag, 2) + ' m（' + nf(inch, 1) +
          ' 英寸）；面积：' + nf(w * h, 2) + ' m²；宽高比：' + nf(aspect, 4) + ':1';
      }
    });

  // 16. 投影画面亮度与照度
  add('stage-projector-brightness', 'media', '投影画面亮度与照度',
    '投影机光通量 lm（500～100000）,画面面积 m²（1～500）,幕布增益（0.3～3.0）→ 画面照度 lx、亮度 cd/m²、亮度 fL（英尺朗伯）；漫反射幕布、轴向增益',
    '6000,20,1.2', {
      '计算': s => {
        const [flux, area, gain] = parseNums(s, ['投影机光通量', '画面面积', '幕布增益']);
        rng(flux, '投影机光通量', 500, 100000);
        rng(area, '画面面积', 1, 500);
        rng(gain, '幕布增益', 0.3, 3);
        const lux = flux / area;
        const nit = lux * gain / PI;
        const fl = nit / FOOT_LAMBERT;
        return '画面照度：' + nf(lux, 1) + ' lx；亮度：' + nf(nit, 2) + ' cd/m²；亮度：' + nf(fl, 2) +
          ' fL（英尺朗伯）；幕布增益：' + nf(gain, 2) + '；1 fL = ' + FOOT_LAMBERT + ' cd/m²';
      }
    });

  // 17. 目标亮度所需投影光通量
  add('stage-projector-lumens', 'media', '目标亮度所需投影光通量',
    '目标亮度 fL（5～200）,画面面积 m²（1～500）,幕布增益（0.3～3.0）,光路损失 %（0～50，含灯泡衰减与镜头）→ 幕布前所需光通量 lm、含损失后所需 lm、目标亮度 cd/m²',
    '48,20,1.2,15', {
      '计算': s => {
        const [fl, area, gain, lossPct] = parseNums(s, ['目标亮度', '画面面积', '幕布增益', '光路损失']);
        rng(fl, '目标亮度', 5, 200);
        rng(area, '画面面积', 1, 500);
        rng(gain, '幕布增益', 0.3, 3);
        rng(lossPct, '光路损失', 0, 50);
        const luxNeed = fl * 10.7639 / gain;
        const screenFlux = luxNeed * area;
        const sourceFlux = screenFlux / (1 - lossPct / 100);
        return '幕布前所需光通量：' + nf(screenFlux, 0) + ' lm；含 ' + nf(lossPct, 1) + '% 光路损失后：' +
          nf(sourceFlux, 0) + ' lm；建议投影机标称光通量：≥' + nf(sourceFlux, 0) + ' lm；目标亮度：' +
          nf(fl, 1) + ' fL（约 ' + nf(fl * FOOT_LAMBERT, 1) + ' cd/m²）';
      }
    });

  // 18. 多机堆叠亮度与增益
  add('stage-stack-brightness', 'media', '多机堆叠亮度与增益',
    '单机光通量 lm（500～100000）,堆叠台数（整数 2～8）,叠合效率 %（50～100，未对齐或偏振损失）→ 叠合总光通量 lm、亮度提升 dB、相当于单机倍数、平均每台贡献 lm',
    '8000,2,90', {
      '计算': s => {
        const [flux, n, effPct] = parseNums(s, ['单机光通量', '堆叠台数', '叠合效率']);
        rng(flux, '单机光通量', 500, 100000);
        intg(n, '堆叠台数', 2, 8);
        rng(effPct, '叠合效率', 50, 100);
        const mult = n * effPct / 100;
        const total = flux * mult;
        const gainDb = 10 * Math.log10(mult);
        return '叠合总光通量：' + nf(total, 0) + ' lm；较单机提升：' + sgn(gainDb, 2) + ' dB（' + nf(mult, 3) +
          ' 倍）；平均每台贡献：' + nf(total / n, 0) + ' lm；叠合效率：' + nf(effPct, 1) + '%';
      }
    });

  // 19. 多机拼接画布与重叠像素
  add('stage-edge-blend', 'media', '多机拼接画布与重叠像素',
    '单机分辨率宽 px（整数 640～8192）,高 px（整数 360～4320）,横向台数（整数 1～8）,纵向台数（整数 1～4）,重叠比例 %（0～50，按单机宽高各自计算）→ 拼接画布分辨率 px、画布总像素、单机原始像素合计、重叠像素与占比、单处水平/垂直重叠带 px',
    '1920,1080,3,1,12.5', {
      '计算': s => {
        const [w, h, nx, ny, ovPct] = parseNums(s, ['单机宽', '单机高', '横向台数', '纵向台数', '重叠比例']);
        intg(w, '单机宽', 640, 8192);
        intg(h, '单机高', 360, 4320);
        intg(nx, '横向台数', 1, 8);
        intg(ny, '纵向台数', 1, 4);
        rng(ovPct, '重叠比例', 0, 50);
        const ovX = Math.round(w * ovPct / 100);
        const ovY = Math.round(h * ovPct / 100);
        const totalW = nx * w - (nx - 1) * ovX;
        const totalH = ny * h - (ny - 1) * ovY;
        if (totalW <= 0 || totalH <= 0) fail('重叠比例导致拼接后画布尺寸不大于 0，请减小重叠比例');
        const canvasPx = totalW * totalH;
        const rawPx = nx * ny * w * h;
        const overlapPx = rawPx - canvasPx;
        const share = overlapPx / rawPx * 100;
        return '拼接画布：' + totalW + ' × ' + totalH + ' px；画布总像素：' + canvasPx + '；单机原始像素合计：' + rawPx +
          '；重叠像素：' + overlapPx + '（占原始 ' + nf(share, 2) + '%）；单处重叠带：' + (nx > 1 ? ovX + ' × ' + h + ' px' : '无水平重叠') +
          '、' + (ny > 1 ? ovY + ' × ' + totalW + ' px' : '无垂直重叠');
      }
    });

  // 20. 屏幕最近最远观看距离
  add('stage-view-distance', 'media', '屏幕最近最远观看距离',
    '画面高度 m（0.5～30）,最小视角 °（10～40，画面高度所张视角，常用 30）,最大视角 °（1～20，常用 10；必须小于最小视角）→ 最近观看距离 m、最远观看距离 m、推荐区间 m；距离=屏高÷(2·tan(视角÷2))',
    '4,30,10', {
      '计算': s => {
        const [h, nearAngle, farAngle] = parseNums(s, ['画面高度', '最小视角', '最大视角']);
        rng(h, '画面高度', 0.5, 30);
        rng(nearAngle, '最小视角', 10, 40);
        rng(farAngle, '最大视角', 1, 20);
        if (!(nearAngle > farAngle)) fail('最小视角必须大于最大视角（视角越小，观看距离越远）');
        const near = h / (2 * Math.tan(nearAngle / 2 * PI / 180));
        const far = h / (2 * Math.tan(farAngle / 2 * PI / 180));
        return '最近观看距离：' + nf(near, 2) + ' m（视角 ' + nf(nearAngle, 1) + '°）；最远观看距离：' + nf(far, 2) +
          ' m（视角 ' + nf(farAngle, 1) + '°）；推荐观看区间：' + nf(near, 2) + '～' + nf(far, 2) + ' m';
      }
    });

  // 21. 投影机散热与空调负荷
  add('stage-projector-heat', 'media', '投影机散热与空调负荷',
    '单机功耗 W（100～10000）,台数（整数 1～50）,散热比例 %（50～100，其余随光输出或排风带走）→ 总功耗 kW、发热量 kW 与 W、散热负荷 BTU/h、每台发热 W',
    '650,4,85', {
      '计算': s => {
        const [watts, n, heatPct] = parseNums(s, ['单机功耗', '台数', '散热比例']);
        rng(watts, '单机功耗', 100, 10000);
        intg(n, '台数', 1, 50);
        rng(heatPct, '散热比例', 50, 100);
        const totalW = watts * n;
        const heatW = totalW * heatPct / 100;
        const btu = heatW * 3.412142;
        return '总功耗：' + nf(totalW / 1000, 3) + ' kW；发热量：' + nf(heatW / 1000, 3) + ' kW（' + nf(heatW, 0) +
          ' W）；散热负荷：' + nf(btu, 0) + ' BTU/h；每台发热：' + nf(heatW / n, 1) + ' W；按 ' +
          nf(heatPct, 1) + '% 功耗转化为热量';
      }
    });

  /* ================= LED 显示屏 ================= */

  // 22. LED 屏体分辨率与像素密度
  add('stage-led-resolution', 'media', 'LED 屏体分辨率与像素密度',
    '屏体宽 m（0.5～100）,屏体高 m（0.5～50）,点间距 mm（0.4～20）→ 横向像素、纵向像素、总像素、像素密度 px/m²、屏体面积 m²；像素数按四舍五入取整',
    '8,4.5,3.91', {
      '计算': s => {
        const [w, h, pitch] = parseNums(s, ['屏体宽', '屏体高', '点间距']);
        rng(w, '屏体宽', 0.5, 100);
        rng(h, '屏体高', 0.5, 50);
        rng(pitch, '点间距', 0.4, 20);
        const pxW = Math.round(w * 1000 / pitch);
        const pxH = Math.round(h * 1000 / pitch);
        const density = Math.pow(1000 / pitch, 2);
        return '横向像素：' + pxW + ' px；纵向像素：' + pxH + ' px；总像素：' + (pxW * pxH) + '；像素密度：' +
          nf(density, 0) + ' px/m²；屏体面积：' + nf(w * h, 2) + ' m²；点间距：' + nf(pitch, 2) + ' mm';
      }
    });

  // 23. LED 箱体数量与拼装尺寸
  add('stage-led-cabinet', 'media', 'LED 箱体数量与拼装尺寸',
    '目标屏体宽 m（0.5～100）,目标屏体高 m（0.5～50）,箱体宽 mm（250～1500）,箱体高 mm（250～1500）→ 横向列数、纵向行数、总箱体数、实际尺寸 m、实际面积 m²、比目标多出面积 m²；按整箱向上取整',
    '8,4.5,500,500', {
      '计算': s => {
        const [w, h, cw, ch] = parseNums(s, ['目标宽度', '目标高度', '箱体宽', '箱体高']);
        rng(w, '目标宽度', 0.5, 100);
        rng(h, '目标高度', 0.5, 50);
        rng(cw, '箱体宽', 250, 1500);
        rng(ch, '箱体高', 250, 1500);
        const cols = ceilSafe(w * 1000 / cw);
        const rows = ceilSafe(h * 1000 / ch);
        const total = cols * rows;
        const actualW = cols * cw / 1000, actualH = rows * ch / 1000;
        const actualArea = actualW * actualH;
        return '横向：' + cols + ' 列；纵向：' + rows + ' 行；总箱体：' + total + ' 只；实际尺寸：' + nf(actualW, 2) +
          ' × ' + nf(actualH, 2) + ' m；实际面积：' + nf(actualArea, 2) + ' m²（比目标多 ' +
          nf(actualArea - w * h, 2) + ' m²）';
      }
    });

  // 24. LED 屏功耗与配电电流
  add('stage-led-power', 'media', 'LED 屏功耗与配电电流',
    '屏体面积 m²（0.5～500）,平均功耗 W/m²（50～600）,峰值功耗 W/m²（100～1200 且不小于平均）,供电电压（三相填线电压）V（200～480）,相数（1 或 3）,功率因数（0.5～1）→ 平均功率 kW、峰值功率 kW、峰值视在功率 kVA（峰值÷功率因数）、峰值电流 A',
    '36,220,650,380,3,0.9', {
      '计算': s => {
        const [area, avgW, peakW, volt, phase, pf] = parseNums(s, ['屏体面积', '平均功耗', '峰值功耗', '供电电压', '相数', '功率因数']);
        rng(area, '屏体面积', 0.5, 500);
        rng(avgW, '平均功耗', 50, 600);
        rng(peakW, '峰值功耗', 100, 1200);
        if (peakW < avgW - 1e-9) fail('峰值功耗不能小于平均功耗');
        rng(volt, '供电电压', 200, 480);
        if (phase !== 1 && phase !== 3) fail('相数只能填 1（单相）或 3（三相）');
        rng(pf, '功率因数', 0.5, 1);
        const avgKw = area * avgW / 1000, peakKw = area * peakW / 1000;
        const recKva = peakKw / pf;
        const curPeak = phase === 1 ? peakKw * 1000 / (volt * pf) : peakKw * 1000 / (Math.sqrt(3) * volt * pf);
        return '平均功率：' + nf(avgKw, 2) + ' kW；峰值功率：' + nf(peakKw, 2) + ' kW；峰值视在功率：' + nf(recKva, 2) +
          ' kVA（峰值÷功率因数）；峰值电流：' + nf(curPeak, 2) + ' A（' + (phase === 3 ? '三相' : '单相') +
          '）';
      }
    });

  // 25. LED 最近观看距离
  add('stage-led-viewdist', 'media', 'LED 最近观看距离',
    '点间距 mm（0.4～20）,观看系数（1～4；距离 m = 点间距 mm × 系数，1 为贴近无颗粒，2 为常用，3 为宽松）→ 最近观看距离 m、宽松观看距离 m、每米像素数 px/m',
    '3.91,2', {
      '计算': s => {
        const [pitch, factor] = parseNums(s, ['点间距', '观看系数']);
        rng(pitch, '点间距', 0.4, 20);
        rng(factor, '观看系数', 1, 4);
        return '最近观看距离：' + nf(pitch * factor, 2) + ' m（系数 ' + nf(factor, 1) + '）；宽松观看距离：' +
          nf(pitch * 3, 2) + ' m（系数 3）；每米像素数：' + nf(1000 / pitch, 1) + ' px/m；经验式：距离 m = 点间距 mm × 系数';
      }
    });

  // 26. LED 环境光对比度
  add('stage-led-contrast', 'media', 'LED 环境光对比度',
    '屏体亮度 cd/m²（100～15000）,环境照度 lx（0～20000）,屏面反射率 %（0～20）→ 屏面反射亮度 cd/m²、环境光对比度、保持 1000:1 所允许的最高环境照度 lx；朗伯漫反射',
    '5000,500,2', {
      '计算': s => {
        const [lum, lux, reflPct] = parseNums(s, ['屏体亮度', '环境照度', '屏面反射率']);
        rng(lum, '屏体亮度', 100, 15000);
        rng(lux, '环境照度', 0, 20000);
        rng(reflPct, '屏面反射率', 0, 20);
        const rho = reflPct / 100;
        const reflLum = lux * rho / PI;
        const maxLux = rho > 0 ? lum * PI / (1000 * rho) : Infinity;
        let contrastText, maxText;
        if (reflLum < 1e-12) {
          contrastText = '∞:1（无反射光）';
        } else {
          const ratio = lum / reflLum;
          if (ratio >= 100) contrastText = nf(ratio, 0) + ':1（约 ' + nf(ratio, 1) + ':1）';
          else if (ratio >= 0.01) contrastText = nf(ratio, 2) + ':1';
          else contrastText = nf(ratio, 4) + ':1';
        }
        maxText = Number.isFinite(maxLux) ? nf(maxLux, 0) + ' lx' : '不受限制（反射率为 0）';
        return '反射亮度：' + nf(reflLum, 2) + ' cd/m²；环境光对比度：' + contrastText + '；保持 1000:1 的最高环境照度：' +
          maxText + '；无环境光时对比度：∞:1';
      }
    });

  // 27. LED 刷新率与摄像机快门
  add('stage-led-shutter', 'media', 'LED 刷新率与摄像机快门',
    'LED 刷新率 Hz（600～20000）,摄像机快门速度 1/s（10～1000，即帧率/快门频率）→ 每个快门周期刷新次数、是否有频闪风险（非整数倍）、建议匹配快门 1/s 或匹配刷新率 Hz',
    '3840,50', {
      '计算': s => {
        const [refresh, shutter] = parseNums(s, ['LED 刷新率', '摄像机快门']);
        rng(refresh, 'LED 刷新率', 600, 20000);
        rng(shutter, '摄像机快门', 10, 1000);
        const times = refresh / shutter;
        const isInt = Math.abs(times - Math.round(times)) < 1e-9;
        let advice;
        if (isInt) {
          advice = '当前快门与刷新率整数匹配（每周期整 ' + Math.round(times) + ' 次）；频闪风险：无';
        } else {
          let best = null;
          for (let sh = 10; sh <= 1000; sh++) {
            const r = refresh / sh;
            if (Math.abs(r - Math.round(r)) < 1e-9) {
              if (best === null || Math.abs(sh - shutter) < Math.abs(best - shutter) - 1e-12) best = sh;
            }
          }
          const recommendedRefresh = ceilSafe(times) * shutter;
          advice = '频闪风险：有（非整数倍）；建议匹配快门：' +
            (best !== null ? '1/' + best + ' s（整 ' + Math.round(refresh / best) + ' 次）' : '未找到 10～1000 内的整数快门') +
            '，或把刷新率改为 ' + recommendedRefresh + ' Hz 的整数倍';
        }
        return '每个快门周期刷新次数：' + nf(times, 2) + '；' + advice;
      }
    });

  // 28. LED 网口带载与发送卡估算
  add('stage-led-ports', 'media', 'LED 网口带载与发送卡估算',
    '屏体宽 px（整数 64～16384）,屏体高 px（整数 64～8192）,单网口带载像素 万（1～65，如 65 表示 650000 px）,单卡网口数（整数 1～20）→ 总像素、所需网口数、建议发送卡数（向上取整）、每口平均带载像素 px、剩余端口数',
    '4096,2304,65,4', {
      '计算': s => {
        const [w, h, capWan, portsPerCard] = parseNums(s, ['屏体宽', '屏体高', '单网口带载', '单卡网口数']);
        intg(w, '屏体宽', 64, 16384);
        intg(h, '屏体高', 64, 8192);
        rng(capWan, '单网口带载', 1, 65);
        intg(portsPerCard, '单卡网口数', 1, 20);
        const totalPx = w * h;
        const cap = capWan * 10000;
        const ports = ceilSafe(totalPx / cap);
        const cards = ceilSafe(ports / portsPerCard);
        const avg = totalPx / ports;
        return '总像素：' + totalPx + '；单口容量：' + nf(cap, 0) + ' px；所需网口：' + ports + ' 个；建议发送卡：' +
          cards + ' 张（每卡 ' + portsPerCard + ' 口，共 ' + (cards * portsPerCard) + ' 口）；每口平均带载：' +
          count(avg) + ' px；剩余端口：' + (cards * portsPerCard - ports) + ' 个';
      }
    });

  // 29. LED 屏吊点载荷
  add('stage-led-rig', 'media', 'LED 屏吊点载荷',
    '屏体宽 m（0.5～50）,屏体高 m（0.5～30）,箱体重量 kg/m²（5～60）,吊点数量（整数 2～20）,动载系数（1～2）→ 屏体总重 kg、总静载 kN、每吊点静载 kN、含动载每点 kN；仅限理想均分载荷，不用于吊装设计。g=9.80665 m/s²',
    '8,4.5,32,4,1.3', {
      '计算': s => {
        const [w, h, kgPerM2, points, factor] = parseNums(s, ['屏体宽', '屏体高', '箱体重量', '吊点数量', '动载系数']);
        rng(w, '屏体宽', 0.5, 50);
        rng(h, '屏体高', 0.5, 30);
        rng(kgPerM2, '箱体重量', 5, 60);
        intg(points, '吊点数量', 2, 20);
        rng(factor, '动载系数', 1, 2);
        const mass = w * h * kgPerM2;
        const staticKn = mass * G / 1000;
        return '屏体总重：' + nf(mass, 1) + ' kg；总静载：' + nf(staticKn, 3) + ' kN；每吊点静载：' + nf(staticKn / points, 3) +
          ' kN；含 ' + nf(factor, 2) + ' 动载每点：' + nf(staticKn * factor / points, 3) + ' kN；吊点：' + points + ' 个，均分载荷';
      }
    });

  /* ================= 演出执行 ================= */

  // 30. 彩排试音排期
  add('stage-soundcheck', 'media', '彩排试音排期',
    '可用彩排窗口 min（30～720）,每队试音 min（5～120）,每次换场 min（1～60）,乐队数量（整数 1～50）→ 可排乐队数、实际占用 min、剩余 min、全部排完所需 min；每两队之间一次换场',
    '180,25,10,6', {
      '计算': s => {
        const [windowMin, testMin, changeMin, n] = parseNums(s, ['彩排窗口', '每队试音', '每次换场', '乐队数量']);
        rng(windowMin, '彩排窗口', 30, 720);
        rng(testMin, '每队试音', 5, 120);
        rng(changeMin, '每次换场', 1, 60);
        intg(n, '乐队数量', 1, 50);
        const maxBands = Math.floor((windowMin + changeMin + 1e-9) / (testMin + changeMin));
        const allNeed = n * testMin + (n - 1) * changeMin;
        if (maxBands < 1) {
          return '可排乐队：0 支（窗口不足 1 支乐队试音）；单队需 ' + testMin + ' min；' + n + ' 支全排需 ' + allNeed +
            ' min（差 ' + (allNeed - windowMin) + ' min）';
        }
        const canAll = allNeed <= windowMin;
        const arranged = canAll ? n : maxBands;
        const used = arranged * testMin + (arranged - 1) * changeMin;
        return '可排乐队：' + maxBands + ' 支；实际占用：' + used + ' min（' + nf(used / 60, 2) + ' h，排 ' + arranged +
          ' 支）；剩余：' + (windowMin - used) + ' min；' + n + ' 支全排需 ' + allNeed + ' min' +
          (canAll ? '（全部可排，富余 ' + (windowMin - allNeed) + ' min）' : '（差 ' + (allNeed - windowMin) + ' min）');
      }
    });

  // 31. 歌单时长编排与删减
  add('stage-setlist', 'media', '歌单时长编排与删减',
    '曲目数（整数 1～60）,平均单曲时长 s（60～900）,曲间停顿 s（0～120，每两首之间一次）,串词总时长 min（0～60）,演出时长上限 min（10～360）→ 已排总时长 min、余量或超出 min、需删曲目数或最多可加曲目数、删后时长 min',
    '14,240,30,8,60', {
      '计算': s => {
        const [n, avgSec, pauseSec, talkMin, limitMin] = parseNums(s, ['曲目数', '平均单曲', '曲间停顿', '串词总时长', '演出上限']);
        intg(n, '曲目数', 1, 60);
        rng(avgSec, '平均单曲', 60, 900);
        rng(pauseSec, '曲间停顿', 0, 120);
        rng(talkMin, '串词总时长', 0, 60);
        rng(limitMin, '演出上限', 10, 360);
        const musicMin = (n * avgSec + (n - 1) * pauseSec) / 60;
        const total = musicMin + talkMin;
        const perSong = (avgSec + pauseSec) / 60;
        if (total > limitMin + 1e-9) {
          const over = total - limitMin;
          const cut = ceilSafe(over / perSong);
          const remainN = Math.max(0, n - cut);
          const after = (remainN * avgSec + Math.max(0, remainN - 1) * pauseSec) / 60 + talkMin;
          return '已排总时长：' + nf(total, 2) + ' min（音乐 ' + nf(musicMin, 2) + ' + 串词 ' + nf(talkMin, 2) +
            '）；超出上限：' + nf(over, 2) + ' min；至少删歌：' + cut + ' 首；删后时长：' + nf(after, 2) +
            ' min（余量 ' + nf(limitMin - after, 2) + ' min，串词保留）';
        }
        const free = limitMin - total;
        const canAdd = n >= 60 ? 0 : Math.floor(free / perSong + 1e-9);
        return '已排总时长：' + nf(total, 2) + ' min（音乐 ' + nf(musicMin, 2) + ' + 串词 ' + nf(talkMin, 2) +
          '）；距上限余量：' + nf(free, 2) + ' min；需删歌：0 首；最多可加：' + canAdd + ' 首（每首含停顿 ' +
          nf(perSong, 2) + ' min）';
      }
    });

  // 32. 换场人员与耗时
  add('stage-changeover-crew', 'media', '换场人员与耗时',
    '需搬运件数（整数 1～500）,单件平均搬运 s（5～300）,换场人数（整数 1～100）,协作效率 %（30～100）,可用换场时间 min（1～120）→ 预计耗时 min、是否足够与余量/缺口、最少所需人数（向上取整）；人秒工作量=件数×单件秒÷效率',
    '80,45,12,80,8', {
      '计算': s => {
        const [items, secPer, crew, effPct, availMin] = parseNums(s, ['搬运件数', '单件搬运', '换场人数', '协作效率', '可用时间']);
        intg(items, '搬运件数', 1, 500);
        rng(secPer, '单件搬运', 5, 300);
        intg(crew, '换场人数', 1, 100);
        rng(effPct, '协作效率', 30, 100);
        rng(availMin, '可用时间', 1, 120);
        const work = items * secPer; // 人·秒
        const effPersons = crew * effPct / 100;
        const needMin = work / effPersons / 60;
        const minCrew = ceilSafe(work / ((effPct / 100) * availMin * 60));
        const sec = Math.round(needMin * 60);
        const mm = Math.floor(sec / 60), ss = sec % 60;
        const timeText = nf(needMin, 2) + ' min（' + mm + ' 分 ' + ss + ' 秒）';
        const enough = needMin <= availMin + 1e-9;
        return '预计耗时：' + timeText + '；可用 ' + nf(availMin, 2) + ' min：' + (enough ? '足够（余 ' + nf(availMin - needMin, 2) +
          ' min）' : '不足（差 ' + nf(needMin - availMin, 2) + ' min）') + '；最少需 ' + minCrew + ' 人（当前 ' + crew +
          ' 人，效率 ' + nf(effPct, 1) + '%）';
      }
    });

  // 33. 观众离场流量估算
  add('stage-evacuation', 'media', '观众离场流量估算',
    '观众人数（整数 10～100000）,出口数量（整数 1～50）,单出口每分钟通过人数（10～200）,时间倍率（1～1.5）→ 总通过能力 人/min、理论通行时间 min、含时间倍率时间 min、每出口平均人数；简化流量模型，不作为消防合规依据',
    '3000,6,40,1.3', {
      '计算': s => {
        const [audience, exits, flow, factor] = parseNums(s, ['观众人数', '出口数量', '单出口流量', '时间倍率']);
        intg(audience, '观众人数', 10, 100000);
        intg(exits, '出口数量', 1, 50);
        rng(flow, '单出口流量', 10, 200);
        rng(factor, '时间倍率', 1, 1.5);
        const capacity = exits * flow;
        const theory = audience / capacity;
        return '总通过能力：' + nf(capacity, 0) + ' 人/min；理论通行时间：' + nf(theory, 2) + ' min；含 ' + nf(factor, 2) +
          ' 时间倍率：' + nf(theory * factor, 2) + ' min；每出口平均：' + nf(audience / exits, 1) + ' 人';
      }
    });

  // 34. 演出票务保本测算
  add('stage-breakeven', 'media', '演出票务保本测算',
    '固定成本 元（100～100000000）,总票数（整数 10～1000000）,票价 元（1～100000）,每票变动成本 元（0～小于票价）→ 单票边际贡献 元、保本售票数（向上取整）、保本上座率 %、满座利润 元、满座收入 元',
    '80000,800,280,30', {
      '计算': s => {
        const [fixed, seats, price, varCost] = parseNums(s, ['固定成本', '总票数', '票价', '每票变动成本']);
        rng(fixed, '固定成本', 100, 100000000);
        intg(seats, '总票数', 10, 1000000);
        rng(price, '票价', 1, 100000);
        rng(varCost, '每票变动成本', 0, price);
        if (varCost >= price) fail('每票变动成本必须小于票价，否则无法计算保本点');
        const contrib = price - varCost;
        const beTickets = ceilSafe(fixed / contrib);
        const beRate = beTickets / seats * 100;
        const fullProfit = seats * contrib - fixed;
        return '单票边际贡献：' + nf(contrib, 2) + ' 元；保本售票：' + beTickets + ' 张；保本上座率：' + nf(beRate, 2) +
          '%' + (beTickets > seats ? '（超过总票数，满座仍亏损 ' + nf(-fullProfit, 2) + ' 元）' : '') + '；满座收入：' +
          nf(seats * price, 2) + ' 元；满座利润：' + nf(fullProfit, 2) + ' 元';
      }
    });

  // 35. 票房收入与上座率
  add('stage-ticket-sales', 'media', '票房收入与上座率',
    '座位数（整数 10～100000）,售出票数（整数 0～座位数）,赠票数（整数 0～座位数−售出）,平均票价 元（1～100000）→ 售出上座率 %、含赠票入场率 %、赠票占入场 %、票房收入 元、每入场观众实收 元',
    '1200,860,90,260', {
      '计算': s => {
        const [seats, sold, comp, price] = parseNums(s, ['座位数', '售出票数', '赠票数', '平均票价']);
        intg(seats, '座位数', 10, 100000);
        intg(sold, '售出票数', 0, seats);
        intg(comp, '赠票数', 0, seats - sold);
        rng(price, '平均票价', 1, 100000);
        const entries = sold + comp;
        const revenue = sold * price;
        return '售出上座率：' + nf(sold / seats * 100, 2) + '%；含赠票入场率：' + nf(entries / seats * 100, 2) +
          '%；赠票占入场：' + (entries ? nf(comp / entries * 100, 2) + '%' : '—') + '；票房收入：' + nf(revenue, 2) +
          ' 元；每入场观众实收：' + (entries ? nf(revenue / entries, 2) + ' 元' : '—（无入场观众）');
      }
    });

  // 36. 演出宵禁校验
  add('stage-curfew', 'media', '演出宵禁校验',
    '开场时刻 HH:MM,节目净时长 min（1～600）,换场总时长 min（0～300）,宵禁时刻 HH:MM（早于开场时刻按次日计）→ 预计结束时刻、距宵禁余量 min、是否超时；可跨午夜',
    '20:00,140,20,23:00', {
      '计算': s => {
        const text = String(s == null ? '' : s).trim();
        if (!text) fail('输入不能为空，请按说明填写 4 个参数：开场时刻、节目净时长、换场总时长、宵禁时刻');
        const parts = text.split(/[,，]/).map(x => x.trim());
        if (parts.length !== 4) {
          fail('需要 4 个参数（开场时刻、节目净时长、换场总时长、宵禁时刻），请用逗号分隔，当前为 ' + parts.length + ' 项');
        }
        const start = parseClock(parts[0], '第 1 项“开场时刻”');
        const net = oneNum(parts[1], '第 2 项“节目净时长”');
        rng(net, '节目净时长', 1, 600);
        const change = oneNum(parts[2], '第 3 项“换场总时长”');
        rng(change, '换场总时长', 0, 300);
        const curfew = parseClock(parts[3], '第 4 项“宵禁时刻”');
        let curfewAbs = curfew;
        if (curfewAbs < start) curfewAbs += 1440;
        const endAbs = start + net + change;
        const margin = curfewAbs - endAbs;
        const endText = (endAbs >= 1440 ? '次日 ' : '') + fmtClock(endAbs);
        const curfewText = (curfewAbs >= 1440 ? '次日 ' : '') + fmtClock(curfewAbs);
        let verdict;
        if (margin > 0) verdict = '可在宵禁前结束';
        else if (margin === 0) verdict = '正好在宵禁时刻结束';
        else verdict = '超时 ' + (-margin) + ' min';
        return '预计结束：' + endText + '；宵禁时刻：' + curfewText + '；距宵禁余量：' + margin + ' min；结论：' + verdict;
      }
    });

  // 37. 装台卸车时长估算
  add('stage-loadin', 'media', '装台卸车时长估算',
    '车辆数（整数 1～50）,每车卸车 min（10～240）,同时卸货口数（整数 1～20）,缓冲系数 %（0～100）→ 理论卸车时长 min 与 h、含缓冲时长 min 与 h、每小时可卸车数、卸车批次；各车同时开始、卸货口并行',
    '6,45,2,20', {
      '计算': s => {
        const [trucks, perMin, docks, bufferPct] = parseNums(s, ['车辆数', '每车卸车', '卸货口数', '缓冲系数']);
        intg(trucks, '车辆数', 1, 50);
        rng(perMin, '每车卸车', 10, 240);
        intg(docks, '卸货口数', 1, 20);
        rng(bufferPct, '缓冲系数', 0, 100);
        const batches = ceilSafe(trucks / docks);
        const theory = batches * perMin;
        const actual = theory * (1 + bufferPct / 100);
        return '卸车批次：' + batches + ' 批；理论卸车时长：' + nf(theory, 0) + ' min（' + nf(theory / 60, 2) +
          ' h）；含 ' + nf(bufferPct, 1) + '% 缓冲：' + nf(actual, 0) + ' min（' + nf(actual / 60, 2) +
          ' h）；每小时可卸：' + nf(trucks / (actual / 60), 2) + ' 车';
      }
    });

  // 38. 调音台输入通道规划
  add('stage-console-channels', 'media', '调音台输入通道规划',
    '话筒通道数（整数 0～128）,DI 通道数（整数 0～128）,播放/其他通道数（整数 0～64）,备用比例 %（0～50）→ 基础通道数、备用通道数（向上取整）、建议通道数、推荐调音台规格（16/24/32/48/64/96/128 路）及余量',
    '24,8,4,15', {
      '计算': s => {
        const [mics, di, other, sparePct] = parseNums(s, ['话筒通道数', 'DI 通道数', '播放其他通道数', '备用比例']);
        intg(mics, '话筒通道数', 0, 128);
        intg(di, 'DI 通道数', 0, 128);
        intg(other, '播放其他通道数', 0, 64);
        rng(sparePct, '备用比例', 0, 50);
        const base = mics + di + other;
        if (base < 1) fail('至少需要 1 路输入通道（话筒、DI 或播放通道）');
        const spare = ceilSafe(base * sparePct / 100);
        const need = base + spare;
        if (need > 128) fail('所需通道 ' + need + ' 路超过 128 路，请分组使用调音台或降低备用比例');
        let spec = null;
        for (const sz of MIXER_SIZES) if (sz >= need) { spec = sz; break; }
        return '基础通道：' + base + ' 路（话筒 ' + mics + ' + DI ' + di + ' + 其他 ' + other + '）；备用通道：' + spare +
          ' 路（' + nf(sparePct, 1) + '%）；建议通道：' + need + ' 路；推荐调音台规格：' + spec + ' 路（余量 ' +
          (spec - need) + ' 路）';
      }
    });

  // 39. 巡演货车数量估算
  add('stage-trucks', 'media', '巡演货车数量估算',
    '设备总体积 m³（1～1000）,单车有效容积 m³（5～120）,目标装载率 %（30～100）→ 每车有效装载 m³、所需车辆数（向上取整）、实际装载率 %、剩余容积 m³、总运力 m³',
    '120,45,80', {
      '计算': s => {
        const [volume, cap, targetPct] = parseNums(s, ['设备总体积', '单车容积', '目标装载率']);
        rng(volume, '设备总体积', 1, 1000);
        rng(cap, '单车容积', 5, 120);
        rng(targetPct, '目标装载率', 30, 100);
        const eff = cap * targetPct / 100;
        const n = ceilSafe(volume / eff);
        const totalCap = n * cap;
        const actual = volume / totalCap * 100;
        return '每车有效装载：' + nf(eff, 1) + ' m³；所需车辆：' + n + ' 辆；实际装载率：' + nf(actual, 2) +
          '%；剩余容积：' + nf(totalCap - volume, 1) + ' m³；总运力：' + nf(totalCap, 1) + ' m³';
      }
    });

  // 40. 场地超时费用估算
  add('stage-overtime-fee', 'media', '场地超时费用估算',
    '超出时长 min（1～600）,计费单位 min（整数 15～120）,每计费单位费用 元（50～100000）→ 计费段数（向上取整）、计费时长 min、超时费用 元、折合每分钟 元、向上取整多计 min',
    '47,30,1500', {
      '计算': s => {
        const [over, unit, fee] = parseNums(s, ['超出时长', '计费单位', '每单位费用']);
        rng(over, '超出时长', 1, 600);
        intg(unit, '计费单位', 15, 120);
        rng(fee, '每单位费用', 50, 100000);
        const units = ceilSafe(over / unit);
        const billed = units * unit;
        const total = units * fee;
        return '计费段数：' + units + ' 段（每段 ' + unit + ' min）；计费时长：' + billed + ' min；超时费用：' +
          nf(total, 2) + ' 元；折合每分钟：' + nf(total / over, 2) + ' 元；向上取整多计：' + (billed - over) + ' min';
      }
    });

  /* ================= Node 自测：全部示例 + 边界与中文报错 ================= */
  function selfTest() {
    let passed = 0, failed = 0;
    const ok = (cond, msg) => {
      if (cond) passed++;
      else { failed++; console.error('  ✗ ' + msg); }
    };
    const byId = {};
    for (const e of entries) byId[e.id] = e;
    const run = (id, input) => byId[id].actions['计算'](input);
    const expect = (id, input, re, label) => {
      let out;
      try { out = run(id, input); } catch (err) {
        ok(false, id + ' 意外报错：' + err.message);
        return;
      }
      ok(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out), id + ' 输出应为非空有效文本');
      if (re) ok(re.test(out), id + ' 期望匹配 ' + re + '，实际：' + out + (label ? '（' + label + '）' : ''));
    };
    const bad = (id, input, re) => {
      let threw = false, msg = '';
      try { run(id, input); } catch (err) { threw = true; msg = String(err && err.message || err); }
      ok(threw, id + ' 输入「' + input + '」应报错');
      if (!threw) return;
      ok(/[\u4e00-\u9fff]/.test(msg), id + ' 报错应为中文：「' + msg + '」');
      if (re) ok(re.test(msg), id + ' 报错应匹配 ' + re + '，实际：「' + msg + '」');
    };

    ok(entries.length === 40, '应注册 40 项，实际 ' + entries.length);
    ok(new Set(entries.map(e => e.id)).size === 40, '工具 id 不应重复');
    ok(new Set(entries.map(e => e.name)).size === 40, '工具名称不应重复');
    for (const e of entries) {
      ok(e.id.startsWith('stage-') && e.cat === 'media', e.id + ' 应属于 media 且以 stage- 开头');
      ok(typeof e.desc === 'string' && e.desc.length >= 12, e.id + ' 应有含单位的说明');
      ok(typeof e.sample === 'string' && e.sample.length > 0, e.id + ' 应有示例字符串');
      ok(Object.keys(e.actions).length === 1 && typeof e.actions['计算'] === 'function', e.id + ' 应有「计算」动作');
      expect(e.id, e.sample, null);
      bad(e.id, '', /输入不能为空/);
      bad(e.id, '1,2,3,4,5,6,7', /个参数|HH:MM/);
      bad(e.id, 'abc,def', /[\u4e00-\u9fff]/);
    }

    // 逐项示例关键值
    expect('stage-power-load', '575,24,380,3,0.9', /13\.80 kW.*23\.30 A.*稳态线电流/);
    expect('stage-power-load', '1000,10,220,1,1', /10\.00 kW.*45\.45 A.*稳态线电流/);
    expect('stage-dimmer-circuit', '48,575,3000,20', /每路最多：5 只.*基本回路：10 路.*含 20\.0% 备用：12 路.*2875\.00 W（5 只/);
    expect('stage-generator', '80,0.85,0.8,25', /64\.00 kW.*75\.29 kVA.*94\.12 kVA.*负荷估算/);
    expect('stage-dmx-address', '1,16,24', /总占用通道：384 个.*末台起始地址：369（Universe 1 的 369 通道）.*369～384 通道.*占用 Universe：1 个.*剩余：128 通道/);
    expect('stage-dmx-address', '501,12,2', /总占用通道：24 个.*末台起始地址：513（Universe 2 的 1 通道）.*1～12 通道.*占用 Universe：2 个.*剩余：500 通道/);
    expect('stage-dmx-curve', '128,2', /光输出：25\.20%.*等效 8 位输出级：64\/255.*线性曲线下为 50\.20%.*-25\.00 个百分点.*平方律/);
    expect('stage-dmx-curve', '255,4', /光输出：100\.00%.*255\/255.*差值 0\.00 个百分点/);
    expect('stage-spot-floor', '20000,8,6,26', /投射距离：10\.00 m.*入射角（与竖直方向）：36\.87°.*光斑直径：4\.62 m.*地面椭圆长轴：5\.77 m.*中心照度：160\.0 lx/);
    expect('stage-lighting-lux', '800,120,15000,0.55,0.8', /218182 lm.*理论灯具数：14\.55 只.*应配灯具：15 只.*实际平均照度：825\.0 lx/);
    expect('stage-rig-reaction', '800,2,6', /总载荷：7\.845 kN.*左吊点反力：5\.230 kN（66\.67%）.*右吊点反力：2\.615 kN（33\.33%）/);
    expect('stage-rig-reaction', '100,0,4', /0\.981 kN.*左吊点反力：0\.981 kN（100\.00%）.*右吊点反力：0\.000 kN（0\.00%）/);
    expect('stage-truss-load', '12,18,32,16,2,1.3', /静载总重：728\.0 kg（7\.139 kN）.*每吊点静载：3\.570 kN.*每点：4\.641 kN.*动载总载荷：9\.281 kN/);
    expect('stage-deck', '10,7.5,1.22,2.44,5', /横向：9 块，纵向：4 块.*理论台板：36 块.*采购：38 块.*实际台面：10\.98 × 9\.76 m（107\.16 m²）.*支撑腿（每块 4 条）：144 条/);
    expect('stage-steps', '100,16,30', /台阶级数：7 级.*实际踏步高：14\.29 cm.*踏面数：6 个.*总水平进深：1\.80 m.*平均坡度：29\.05°/);
    expect('stage-steps', '30,12,30', /台阶级数：3 级.*实际踏步高：10\.00 cm.*提示：实际踏步高低于 12 cm/);
    expect('stage-color-loss', '12000,45,2', /透过光通量：2430\.0 lm.*综合透过率：20\.25%.*光损：6\.936 dB.*光学密度：0\.694/);
    expect('stage-throw-screen', '1.5,8,1.7778', /投射距离：12\.00 m.*画面高度：4\.50 m.*对角线：9\.18 m.*画面面积：36\.00 m²/);
    expect('stage-lens-focal', '19.5,8,12', /所需镜头焦距：29\.25 mm.*投射比：1\.500.*水平视角：36\.87°/);
    expect('stage-screen-size', '150,1.7778', /宽度：3\.32 m.*高度：1\.87 m.*对角线：3\.81 m（150\.0 英寸）.*面积：6\.20 m²/);
    expect('stage-projector-brightness', '6000,20,1.2', /画面照度：300\.0 lx.*亮度：114\.59 cd\/m².*亮度：33\.45 fL/);
    expect('stage-projector-lumens', '48,20,1.2,15', /幕布前所需光通量：8611 lm.*损失后：10131 lm.*≥10131 lm.*48\.0 fL（约 164\.5 cd\/m²）/);
    expect('stage-stack-brightness', '8000,2,90', /叠合总光通量：14400 lm.*\+2\.55 dB（1\.800 倍）.*平均每台贡献：7200 lm/);
    expect('stage-edge-blend', '1920,1080,3,1,12.5', /拼接画布：5280 × 1080 px.*画布总像素：5702400.*单机原始像素合计：6220800.*重叠像素：518400（占原始 8\.33%）.*单处重叠带：240 × 1080 px、无垂直重叠/);
    expect('stage-edge-blend', '1920,1080,2,2,10', /拼接画布：3648 × 2052 px.*单处重叠带：192 × 1080 px、108 × 3648 px/);
    expect('stage-view-distance', '4,30,10', /最近观看距离：7\.46 m.*最远观看距离：22\.86 m.*推荐观看区间：7\.46～22\.86 m/);
    expect('stage-projector-heat', '650,4,85', /总功耗：2\.600 kW.*发热量：2\.210 kW（2210 W）.*散热负荷：7541 BTU\/h.*每台发热：552\.5 W/);
    expect('stage-led-resolution', '8,4.5,3.91', /横向像素：2046 px.*纵向像素：1151 px.*总像素：2354946.*像素密度：65410 px\/m².*屏体面积：36\.00 m²/);
    expect('stage-led-cabinet', '8,4.5,500,500', /横向：16 列；纵向：9 行.*总箱体：144 只.*实际尺寸：8\.00 × 4\.50 m.*实际面积：36\.00 m²（比目标多 0\.00 m²）/);
    expect('stage-led-power', '36,220,650,380,3,0.9', /平均功率：7\.92 kW.*峰值功率：23\.40 kW.*峰值视在功率：26\.00 kVA.*峰值电流：39\.50 A（三相）/);
    expect('stage-led-viewdist', '3.91,2', /最近观看距离：7\.82 m（系数 2\.0）.*宽松观看距离：11\.73 m.*每米像素数：255\.8 px\/m/);
    expect('stage-led-contrast', '5000,500,2', /反射亮度：3\.18 cd\/m².*环境光对比度：1571:1（约 1570\.8:1）.*最高环境照度：785 lx.*无环境光时对比度：∞:1/);
    expect('stage-led-contrast', '100,20000,20', /反射亮度：1273\.24 cd\/m².*环境光对比度：0\.08:1.*无环境光时对比度：∞:1/);
    expect('stage-led-contrast', '5000,0,2', /反射亮度：0\.00 cd\/m².*环境光对比度：∞:1（无反射光）.*最高环境照度：785 lx/);
    expect('stage-led-shutter', '3840,50', /每个快门周期刷新次数：76\.80.*频闪风险：有（非整数倍）.*建议匹配快门：1\/48 s（整 80 次）.*3850 Hz 的整数倍/);
    expect('stage-led-shutter', '3000,50', /每个快门周期刷新次数：60\.00.*整数匹配（每周期整 60 次）.*频闪风险：无/);
    expect('stage-led-ports', '4096,2304,65,4', /总像素：9437184.*单口容量：650000 px.*所需网口：15 个.*建议发送卡：4 张（每卡 4 口，共 16 口）.*每口平均带载：629146 px.*剩余端口：1 个/);
    expect('stage-led-rig', '8,4.5,32,4,1.3', /屏体总重：1152\.0 kg.*总静载：11\.297 kN.*每吊点静载：2\.824 kN.*每点：3\.672 kN/);
    expect('stage-soundcheck', '180,25,10,6', /可排乐队：5 支；实际占用：165 min（2\.75 h，排 5 支）；剩余：15 min；6 支全排需 200 min（差 20 min）/);
    expect('stage-soundcheck', '180,25,10,3', /可排乐队：5 支.*剩余：85 min.*3 支全排需 95 min（全部可排，富余 85 min）/);
    expect('stage-soundcheck', '30,120,10,2', /可排乐队：0 支（窗口不足 1 支乐队试音）.*单队需 120 min.*2 支全排需 250 min（差 220 min）/);
    expect('stage-setlist', '14,240,30,8,60', /已排总时长：70\.50 min（音乐 62\.50 \+ 串词 8\.00）；超出上限：10\.50 min；至少删歌：3 首；删后时长：57\.00 min（余量 3\.00 min/);
    expect('stage-setlist', '10,200,20,5,60', /已排总时长：41\.33 min（音乐 36\.33 \+ 串词 5\.00）；距上限余量：18\.67 min；需删歌：0 首；最多可加：5 首（每首含停顿 3\.67 min）/);
    expect('stage-changeover-crew', '80,45,12,80,8', /预计耗时：6\.25 min（6 分 15 秒）；可用 8\.00 min：足够（余 1\.75 min）；最少需 10 人（当前 12 人，效率 80\.0%）/);
    expect('stage-changeover-crew', '80,45,6,80,8', /预计耗时：12\.50 min.*不足（差 4\.50 min）；最少需 10 人（当前 6 人/);
    expect('stage-evacuation', '3000,6,40,1.3', /总通过能力：240 人\/min；理论通行时间：12\.50 min；含 1\.30 时间倍率：16\.25 min；每出口平均：500\.0 人/);
    expect('stage-breakeven', '80000,800,280,30', /单票边际贡献：250\.00 元；保本售票：320 张；保本上座率：40\.00%；满座收入：224000\.00 元；满座利润：120000\.00 元/);
    expect('stage-ticket-sales', '1200,860,90,260', /售出上座率：71\.67%；含赠票入场率：79\.17%；赠票占入场：9\.47%；票房收入：223600\.00 元；每入场观众实收：235\.37 元/);
    expect('stage-curfew', '20:00,140,20,23:00', /预计结束：22:40；宵禁时刻：23:00；距宵禁余量：20 min；结论：可在宵禁前结束/);
    expect('stage-curfew', '23:00,60,0,01:00', /预计结束：次日 00:00；宵禁时刻：次日 01:00；距宵禁余量：60 min；结论：可在宵禁前结束/);
    expect('stage-curfew', '20:00,180,10,23:00', /预计结束：23:10；宵禁时刻：23:00；距宵禁余量：-10 min；结论：超时 10 min/);
    expect('stage-curfew', '20:00,140,20,22:40', /预计结束：22:40；宵禁时刻：22:40；距宵禁余量：0 min；结论：正好在宵禁时刻结束/);
    expect('stage-loadin', '6,45,2,20', /卸车批次：3 批；理论卸车时长：135 min（2\.25 h）；含 20\.0% 缓冲：162 min（2\.70 h）；每小时可卸：2\.22 车/);
    expect('stage-console-channels', '24,8,4,15', /基础通道：36 路（话筒 24 \+ DI 8 \+ 其他 4）；备用通道：6 路（15\.0%）；建议通道：42 路；推荐调音台规格：48 路（余量 6 路）/);
    expect('stage-console-channels', '32,8,4,0', /基础通道：44 路.*备用通道：0 路（0\.0%）；建议通道：44 路；推荐调音台规格：48 路（余量 4 路）/);
    expect('stage-trucks', '120,45,80', /每车有效装载：36\.0 m³；所需车辆：4 辆；实际装载率：66\.67%；剩余容积：60\.0 m³；总运力：180\.0 m³/);
    expect('stage-overtime-fee', '47,30,1500', /计费段数：2 段（每段 30 min）；计费时长：60 min；超时费用：3000\.00 元；折合每分钟：63\.83 元；向上取整多计：13 min/);

    // 边界与非法输入（中文报错）
    bad('stage-power-load', '575,24,380,2,0.9', /相数只能填 1（单相）或 3（三相）/);
    bad('stage-power-load', '575,24,380,3,0.4', /功率因数.*0\.5～1/);
    bad('stage-power-load', '0,24,380,3,0.9', /单灯功率.*1～20000/);
    bad('stage-dimmer-circuit', '48,575,500,20', /超过每回路功率上限/);
    bad('stage-dimmer-circuit', '48.5,575,3000,20', /灯具总数必须是整数/);
    bad('stage-generator', '80,0.85,0.8,101', /预留余量.*0～100/);
    bad('stage-generator', '80,0.4,0.8,25', /功率因数.*0\.5～1/);
    bad('stage-dmx-address', '500,16,2', /第 1 台灯具跨越 Universe 边界/);
    bad('stage-dmx-address', '0,16,24', /起始地址.*1～512/);
    bad('stage-dmx-address', '1,16,1025', /灯具数量.*1～1024/);
    bad('stage-dmx-address', '1,16.5,2', /单台通道数必须是整数/);
    bad('stage-dmx-curve', '256,2', /DMX 数值.*0～255/);
    bad('stage-dmx-curve', '128,5', /调光曲线.*1～4/);
    bad('stage-spot-floor', '20000,0,6,26', /安装高度.*0\.5～50/);
    bad('stage-spot-floor', '20000,8,6,1', /光束角.*2～120/);
    bad('stage-lighting-lux', '800,120,15000,0.05,0.8', /利用系数.*0\.1～1/);
    bad('stage-lighting-lux', '800,120,15000,0.55,0.2', /维护系数.*0\.3～1/);
    bad('stage-rig-reaction', '800,7,6', /重心距左吊点.*0～6/);
    bad('stage-rig-reaction', '0,2,6', /吊挂总载荷.*1～20000/);
    bad('stage-truss-load', '12,18,32,16,2,2.1', /动载系数.*1～2/);
    bad('stage-truss-load', '12,18,32,16,0,1.3', /吊点数量.*1～12/);
    bad('stage-deck', '10,7.5,1.22,2.44,31', /损耗率.*0～30/);
    bad('stage-deck', '0,7.5,1.22,2.44,5', /舞台宽.*1～50/);
    bad('stage-steps', '100,16,10', /踏面深.*25～40/);
    bad('stage-steps', '20,16,30', /台高.*30～200/);
    bad('stage-color-loss', '12000,0,2', /单片透光率.*1～100/);
    bad('stage-color-loss', '12000,45,6', /叠加片数.*1～5/);
    bad('stage-throw-screen', '1.5,8,0.4', /宽高比.*0\.5～4/);
    bad('stage-throw-screen', '0.1,8,1.78', /投射比.*0\.2～10/);
    bad('stage-lens-focal', '4,8,12', /芯片宽度.*5～80/);
    bad('stage-lens-focal', '19.5,8,0', /投射距离.*1～100/);
    bad('stage-screen-size', '150,4.5', /宽高比.*0\.5～4/);
    bad('stage-projector-brightness', '6000,20,0.2', /幕布增益.*0\.3～3/);
    bad('stage-projector-brightness', '400,20,1.2', /投影机光通量.*500～100000/);
    bad('stage-projector-lumens', '48,20,1.2,51', /光路损失.*0～50/);
    bad('stage-stack-brightness', '8000,1,90', /堆叠台数.*2～8/);
    bad('stage-stack-brightness', '8000,2,49', /叠合效率.*50～100/);
    bad('stage-edge-blend', '1920,1080,9,1,10', /横向台数.*1～8/);
    bad('stage-edge-blend', '1920,1080,3,1,51', /重叠比例.*0～50/);
    bad('stage-edge-blend', '1920,1080,3,5,10', /纵向台数.*1～4/);
    bad('stage-view-distance', '4,10,20', /最小视角必须大于最大视角/);
    bad('stage-view-distance', '4,10,10', /最小视角必须大于最大视角/);
    bad('stage-view-distance', '0.4,30,10', /画面高度.*0\.5～30/);
    bad('stage-projector-heat', '650,4,49', /散热比例.*50～100/);
    bad('stage-projector-heat', '650,0,85', /台数.*1～50/);
    bad('stage-led-resolution', '8,4.5,0.3', /点间距.*0\.4～20/);
    bad('stage-led-resolution', '0.4,4.5,3.91', /屏体宽.*0\.5～100/);
    bad('stage-led-cabinet', '8,4.5,200,500', /箱体宽.*250～1500/);
    bad('stage-led-power', '36,220,150,380,3,0.9', /峰值功耗不能小于平均功耗/);
    bad('stage-led-power', '36,220,650,380,2,0.9', /相数只能填 1（单相）或 3（三相）/);
    bad('stage-led-viewdist', '3.91,5', /观看系数.*1～4/);
    bad('stage-led-viewdist', '0,2', /点间距.*0\.4～20/);
    bad('stage-led-contrast', '5000,500,21', /屏面反射率.*0～20/);
    bad('stage-led-contrast', '99,500,2', /屏体亮度.*100～15000/);
    bad('stage-led-shutter', '3840,9', /摄像机快门.*10～1000/);
    bad('stage-led-shutter', '599,50', /LED 刷新率.*600～20000/);
    bad('stage-led-ports', '4096,2304,0,4', /单网口带载.*1～65/);
    bad('stage-led-ports', '4096.5,2304,65,4', /屏体宽必须是整数/);
    bad('stage-led-rig', '8,4.5,32,1,1.3', /吊点数量.*2～20/);
    bad('stage-led-rig', '8,4.5,32,4,2.1', /动载系数.*1～2/);
    bad('stage-soundcheck', '20,25,10,6', /彩排窗口.*30～720/);
    bad('stage-soundcheck', '180,25,0,6', /每次换场.*1～60/);
    bad('stage-setlist', '0,240,30,8,60', /曲目数.*1～60/);
    bad('stage-setlist', '14,240,30,8,9', /演出上限.*10～360/);
    bad('stage-changeover-crew', '80,45,0,80,8', /换场人数.*1～100/);
    bad('stage-changeover-crew', '80,45,12,29,8', /协作效率.*30～100/);
    bad('stage-evacuation', '3000,6,5,1.3', /单出口流量.*10～200/);
    bad('stage-evacuation', '3000,6,40,1.6', /时间倍率.*1～1\.5/);
    bad('stage-breakeven', '80000,800,280,280', /每票变动成本必须小于票价/);
    bad('stage-breakeven', '80000,800,280,300', /每票变动成本.*0～280/);
    bad('stage-ticket-sales', '1200,800,401,260', /赠票数.*0～400/);
    bad('stage-ticket-sales', '1200,1201,0,260', /售出票数.*0～1200/);
    bad('stage-curfew', '25:00,60,10,23:00', /开场时刻.*超出有效时间范围/);
    bad('stage-curfew', '8pm,60,10,23:00', /开场时刻.*HH:MM/);
    bad('stage-curfew', '20:00,0,10,23:00', /节目净时长.*1～600/);
    bad('stage-curfew', '20:00,60,301,23:00', /换场总时长.*0～300/);
    bad('stage-curfew', '20:00,60,10,24:00', /宵禁时刻.*超出有效时间范围/);
    bad('stage-curfew', '20:00,60,10,25:61', /宵禁时刻.*超出有效时间范围/);
    bad('stage-curfew', '20:00,abc,10,23:00', /不是有效数字/);
    bad('stage-loadin', '6,45,2,101', /缓冲系数.*0～100/);
    bad('stage-loadin', '0,45,2,20', /车辆数.*1～50/);
    bad('stage-console-channels', '0,0,0,15', /至少需要 1 路输入通道/);
    bad('stage-console-channels', '100,40,0,0', /超过 128 路/);
    bad('stage-console-channels', '24,8,4,51', /备用比例.*0～50/);
    bad('stage-trucks', '120,45,29', /目标装载率.*30～100/);
    bad('stage-trucks', '0,45,80', /设备总体积.*1～1000/);
    bad('stage-overtime-fee', '47,30.5,1500', /计费单位必须是整数/);
    bad('stage-overtime-fee', '47,10,1500', /计费单位.*15～120/);
    bad('stage-overtime-fee', '47,30,49', /每单位费用.*50～100000/);

    if (failed) {
      console.error('stage.js 自测失败：' + failed + ' 项未通过，' + passed + ' 项通过');
      process.exitCode = 1;
    } else {
      console.log('stage.js 自测通过：' + passed + ' 项断言（40 个工具，全部示例、边界与中文报错）');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
