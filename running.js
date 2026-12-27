/* running.js — 跑步、田径与游泳分段成绩分析（40 项，cat=life，id=running-*）
 * 依赖全局 add(id, cat, 名称, 说明, 示例, {'计算': s => 结果})；纯离线确定性计算。
 * 输入均以逗号分隔，时间采用 分:秒、时:分:秒 或秒数（按各工具说明）；所有校验错误均为中文。
 * 仅做计时、配速、分段、名次与全能计分等成绩换算。
 * 自测：node running.js
 */
(function () {
  'use strict';

  let tests = null;
  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  if (typeof add !== 'function') {
    if (isMain) {
      tests = [];
      global.add = function (id, cat, title, desc, sample, actions) {
        tests.push({ id, cat, title, desc, sample, action: actions['计算'], keys: Object.keys(actions) });
      };
    } else {
      throw new Error('缺少全局 add 注册函数');
    }
  }

  // ---------- 通用校验、格式化与解析 ----------
  function fail(message) { throw new Error(message); }

  function fixed(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果无效，请检查输入');
    const d = digits == null ? 2 : digits;
    let s = value.toFixed(d);
    if (/^-0(?:\.0+)?$/.test(s)) s = s.slice(1);
    return s;
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果无效，请检查输入');
    const d = digits == null ? 2 : digits;
    let n = Number(value.toFixed(d));
    if (Object.is(n, -0)) n = 0;
    return String(n);
  }

  function signedNum(value, digits) {
    const d = digits == null ? 2 : digits;
    const s = fmt(Math.abs(value), d);
    if (Number(s) === 0) return s;
    return (value > 0 ? '+' : '-') + s;
  }

  function signedFixed(value, digits) {
    const d = digits == null ? 2 : digits;
    const s = fixed(Math.abs(value), d);
    if (Number(s) === 0) return s;
    return (value > 0 ? '+' : '-') + s;
  }

  // 格式化为 分:秒(.小数) 或 时:分:秒(.小数)，小数末尾 0 省略
  function fmtClock(seconds, digits) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) fail('时间计算结果无效');
    if (seconds > 3599999.999) fail('时间超出可计算范围');
    const d = digits == null ? 2 : digits;
    const scale = Math.pow(10, d);
    let units = Math.round(seconds * scale);
    const whole = Math.floor(units / scale);
    const frac = units - whole * scale;
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const s = whole % 60;
    let out = h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' : m + ':';
    out += String(s).padStart(2, '0');
    if (d > 0 && frac > 0) out += '.' + String(frac).padStart(d, '0').replace(/0+$/, '');
    return out;
  }

  function signedClock(seconds, digits, noPlus) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) fail('时间差计算结果无效');
    const a = fmtClock(Math.abs(seconds), digits);
    if (Math.abs(seconds) < 0.5 * Math.pow(10, -(digits == null ? 2 : digits))) return a;
    return (seconds > 0 ? (noPlus ? '' : '+') : '-') + a;
  }

  function checkRange(value, name, min, max, unit) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail(name + '必须是有限数字');
    if (value < min || value > max) fail(name + '必须在 ' + min + ' 至 ' + max + (unit || '') + ' 之间');
    return value;
  }

  function checkInt(value, name, min, max, unit) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      fail(name + '必须是 ' + min + ' 至 ' + max + (unit || '') + ' 的整数');
    }
    return value;
  }

  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  const INT_RE = /^\d+$/;
  const SEC_RE = /^\d+(?:\.\d+)?$/;

  function parseNumberToken(token, name) {
    const t = String(token == null ? '' : token).trim();
    if (!t) fail(name + '不能为空');
    if (!NUM_RE.test(t)) fail(name + '不是有效数字');
    const v = Number(t);
    if (!Number.isFinite(v)) fail(name + '不是有限数字');
    return v;
  }

  // 解析时间：允许 秒数（allowSeconds=true 时）、分:秒、时:分:秒
  function parseClock(token, name, allowSeconds) {
    const t = String(token == null ? '' : token).trim();
    const form = allowSeconds ? '秒数、分:秒或时:分:秒' : '分:秒或时:分:秒';
    if (!t) fail(name + '不能为空');
    const parts = t.split(':');
    if (parts.length > 3) fail(name + '格式应为' + form);
    for (let i = 0; i < parts.length; i++) if (!parts[i].length) fail(name + '格式应为' + form);
    if (parts.length === 1) {
      if (!allowSeconds) fail(name + '格式应为' + form);
      if (!SEC_RE.test(parts[0])) fail(name + '不是有效时间');
      const v = Number(parts[0]);
      if (!Number.isFinite(v)) fail(name + '不是有效时间');
      return v;
    }
    let h = 0, m, sec;
    if (parts.length === 2) {
      if (!INT_RE.test(parts[0]) || !SEC_RE.test(parts[1])) fail(name + '格式应为分:秒（如 5:10 或 1:05.50）');
      m = Number(parts[0]);
      sec = Number(parts[1]);
      if (!Number.isSafeInteger(m)) fail(name + '的分钟数过大');
      if (sec >= 60) fail(name + '的秒数必须小于 60');
    } else {
      if (!INT_RE.test(parts[0]) || !INT_RE.test(parts[1]) || !SEC_RE.test(parts[2])) {
        fail(name + '格式应为时:分:秒（如 1:05:30）');
      }
      h = Number(parts[0]);
      m = Number(parts[1]);
      sec = Number(parts[2]);
      if (!Number.isSafeInteger(h) || !Number.isSafeInteger(m)) fail(name + '的时或分过大');
      if (m >= 60) fail(name + '的分钟数必须小于 60');
      if (sec >= 60) fail(name + '的秒数必须小于 60');
    }
    const total = h * 3600 + m * 60 + sec;
    if (!Number.isFinite(total) || total > 3599999) fail(name + '超出可计算范围');
    return total;
  }

  function rawFields(s, names) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) fail('请输入：' + names.join('、'));
    const parts = raw.split(/[,，]/).map(x => x.trim());
    if (parts.length !== names.length) {
      fail('需要 ' + names.length + ' 项（' + names.join('、') + '），请用逗号分隔');
    }
    for (let i = 0; i < parts.length; i++) if (!parts[i]) fail(names[i] + '不能为空');
    return parts;
  }

  function nums(s, names) {
    return rawFields(s, names).map((p, i) => parseNumberToken(p, names[i]));
  }

  function splitGroups(s, groupNames) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) fail('请输入两组数据，用分号分隔');
    const groups = raw.split(/[;；]/).map(x => x.trim());
    if (groups.length !== 2 || !groups[0] || !groups[1]) fail('需要两组数据，请用分号分隔');
    return groups;
  }

  function parseTimeList(text, label, minCount, maxCount, minSec, maxSec, allowSeconds) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) fail(label + '不能为空');
    const parts = raw.split(/[,，]/).map(x => x.trim());
    if (parts.length < minCount || parts.length > maxCount) {
      fail(label + '需要 ' + minCount + ' 至 ' + maxCount + ' 项，当前为 ' + parts.length + ' 项');
    }
    return parts.map((part, i) => {
      const name = label + '第 ' + (i + 1) + ' 项';
      if (!part) fail(name + '不能为空');
      const t = parseClock(part, name, allowSeconds !== false);
      checkRange(t, name, minSec, maxSec, ' s');
      return t;
    });
  }

  function parseAttemptSequence(s) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) fail('请输入试跳结果序列（O 表示成功，X 表示失败）');
    let tokens;
    if (/[,，]/.test(raw)) tokens = raw.split(/[,，]/).map(x => x.trim());
    else tokens = raw.split(/\s+/);
    if (tokens.length < 1 || tokens.length > 20) fail('试跳次数必须在 1 至 20 次之间');
    for (let i = 0; i < tokens.length; i++) {
      if (!/^[OX]$/i.test(tokens[i])) fail('第 ' + (i + 1) + ' 次试跳只能填 O（成功）或 X（失败）');
    }
    return tokens.map(x => x.toUpperCase());
  }

  function argmax(arr) {
    let idx = 0;
    for (let i = 1; i < arr.length; i++) if (arr[i] > arr[idx]) idx = i;
    return idx;
  }
  function argmin(arr) {
    let idx = 0;
    for (let i = 1; i < arr.length; i++) if (arr[i] < arr[idx]) idx = i;
    return idx;
  }

  // ---------- 一、跑步配速与分段（10 项） ----------

  // 1. 跑步分段汇总：每段按 1 km 计
  add('running-split-summary', 'life', '跑步分段汇总',
    '各段用时（每段按 1 km 计；分:秒、时:分:秒或秒，逗号分隔；1–60 段，每段 10 s–6 h）；输出总用时、平均配速（分:秒/公里）、最快与最慢分段及序号（段）',
    '5:10,5:05,5:02,5:08,4:58', {
      '计算': s => {
        const splits = parseTimeList(s, '分段用时', 1, 60, 10, 21600, true);
        const total = splits.reduce((a, b) => a + b, 0);
        const fi = argmin(splits), si = argmax(splits);
        return '总用时 ' + fmtClock(total) + '，共 ' + splits.length + ' 段，平均配速 ' +
          fmtClock(total / splits.length) + '/km；最快第 ' + (fi + 1) + ' 段 ' + fmtClock(splits[fi]) +
          '，最慢第 ' + (si + 1) + ' 段 ' + fmtClock(splits[si]);
      }
    });

  // 2. 累计打卡拆分：累计用时转分段
  add('running-cumulative-splits', 'life', '累计计时拆分段',
    '各 1 km 打卡点的累计用时（分:秒、时:分:秒或秒，逗号分隔；1–60 个打卡点，须严格递增且总用时不超过 100 h）；输出每公里分段用时（分:秒）、累计用时与平均配速（分:秒/公里）',
    '5:12,10:20,15:25,20:37', {
      '计算': s => {
        const cum = parseTimeList(s, '累计用时', 1, 60, 10, 360000, true);
        for (let i = 1; i < cum.length; i++) {
          if (!(cum[i] > cum[i - 1])) fail('累计用时必须严格递增，第 ' + (i + 1) + ' 项应大于第 ' + i + ' 项');
        }
        const parts = [];
        let total = 0;
        for (let i = 0; i < cum.length; i++) {
          const d = cum[i] - (i ? cum[i - 1] : 0);
          if (d < 10 || d > 21600) fail('第 ' + (i + 1) + ' km 分段用时必须在 10 至 21600 s 之间，请检查累计用时');
          total = cum[i];
          parts.push('第 ' + (i + 1) + ' km ' + fmtClock(d) + '（累计 ' + fmtClock(cum[i]) + '）');
        }
        return '总用时 ' + fmtClock(total) + '，共 ' + cum.length + ' km，平均配速 ' +
          fmtClock(total / cum.length) + '/km；' + parts.join('，');
      }
    });

  // 3. 前后半程差：负分段 / 正分段
  add('running-negative-split', 'life', '前后半程差',
    '前半程用时与后半程用时（分:秒、时:分:秒或秒，逗号分隔；两项均 30 s–12 h）；差值 = 后半程 − 前半程（分钟:秒），并给出相对前半程的百分比（%）与负分段/正分段判断',
    '1:30:00,1:28:30', {
      '计算': s => {
        const p = rawFields(s, ['前半程用时', '后半程用时']);
        const a = checkRange(parseClock(p[0], '前半程用时', true), '前半程用时', 30, 43200, ' s');
        const b = checkRange(parseClock(p[1], '后半程用时', true), '后半程用时', 30, 43200, ' s');
        const diff = b - a;
        const totalText = '总用时 ' + fmtClock(a + b);
        if (Math.abs(diff) < 1e-9) {
          return totalText + '；两段用时相同（0%）；类型：匀速（前后半程持平）';
        }
        const pct = diff / a * 100;
        const trend = diff < 0 ? '后半程比前半程快 ' + fmtClock(-diff) : '后半程比前半程慢 ' + fmtClock(diff);
        const kind = diff < 0 ? '负分段（后程加速）' : '正分段（后程掉速）';
        return totalText + '；' + trend + '（' + signedNum(pct, 2) + '%）；类型：' + kind;
      }
    });

  // 4. 分段配速稳定度：总体标准差与变异系数
  add('running-split-consistency', 'life', '分段配速稳定度',
    '各 1 km 分段用时（分:秒、时:分:秒或秒，逗号分隔；2–60 段，每段 10 s–6 h）；输出平均配速（分:秒/公里）、总体标准差（s）、变异系数（%）与最快最慢差（s）',
    '5:10,5:05,5:02,5:08,4:58', {
      '计算': s => {
        const splits = parseTimeList(s, '分段用时', 2, 60, 10, 21600, true);
        const n = splits.length;
        const mean = splits.reduce((a, b) => a + b, 0) / n;
        let sq = 0;
        for (let i = 0; i < n; i++) sq += (splits[i] - mean) * (splits[i] - mean);
        const sd = Math.sqrt(sq / n);
        const cv = sd / mean * 100;
        const lo = Math.min.apply(null, splits), hi = Math.max.apply(null, splits);
        return '平均 ' + fmtClock(mean) + '/km；总体标准差 ' + fmt(sd, 2) + ' s；变异系数 ' +
          fmt(cv, 2) + '%；最快最慢差 ' + fmt(hi - lo, 2) + ' s（' + fmtClock(lo) + '–' + fmtClock(hi) + '）';
      }
    });

  // 5. 目标配速达标率
  add('running-pace-band', 'life', '目标配速达标率',
    '格式：目标配速（分:秒/公里）、允许偏差（s，0–600），随后为 1–60 个 1 km 分段用时（分:秒或秒）；落在目标配速 ± 允许偏差内的分段计为达标，输出达标段数、达标率（%）、目标区间（分:秒/公里）、最大偏离（s）与平均配速（分:秒/公里）',
    '5:00,8,5:02,4:58,5:10,5:06,5:01', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入目标配速、允许偏差与各公里分段用时');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        if (parts.length < 4 || parts.length > 62) fail('需要目标配速、允许偏差及 1 至 60 个分段用时，请用逗号分隔');
        const target = checkRange(parseClock(parts[0], '目标配速', false), '目标配速', 60, 3600, ' s/km');
        const tol = checkRange(parseNumberToken(parts[1], '允许偏差'), '允许偏差', 0, 600, ' s');
        const splits = parts.slice(2).map((part, i) => {
          const name = '分段用时第 ' + (i + 1) + ' 项';
          if (!part) fail(name + '不能为空');
          return checkRange(parseClock(part, name, true), name, 10, 21600, ' s');
        });
        const low = target - tol, high = target + tol;
        let inside = 0, maxDev = splits[0] - target, maxIdx = 0;
        for (let i = 0; i < splits.length; i++) {
          if (splits[i] >= low - 1e-9 && splits[i] <= high + 1e-9) inside++;
          const dev = splits[i] - target;
          if (Math.abs(dev) > Math.abs(maxDev) + 1e-12) { maxDev = dev; maxIdx = i; }
        }
        const avg = splits.reduce((a, b) => a + b, 0) / splits.length;
        return '达标 ' + inside + '/' + splits.length + ' 段（' + fmt(inside / splits.length * 100, 2) +
          '%）；目标区间 ' + fmtClock(low) + '–' + fmtClock(high) + '/km；最大偏离 ' +
          signedNum(maxDev, 2) + ' s（第 ' + (maxIdx + 1) + ' 段 ' + fmtClock(splits[maxIdx]) +
          '）；平均配速 ' + fmtClock(avg) + '/km';
      }
    });

  // 6. 匀速分段计划
  add('running-even-plan', 'life', '匀速分段计划',
    '总距离（km，0.5–100）与目标总用时（分:秒或时:分:秒）逗号分隔；按全程匀速换算每公里配速（分:秒/公里，须在 2:00–60:00/km）、每 400 m 用时（分:秒）与各整公里累计打卡时间（最多 100 个）',
    '10,50:00', {
      '计算': s => {
        const p = rawFields(s, ['总距离', '目标总用时']);
        const dist = checkRange(parseNumberToken(p[0], '总距离'), '总距离', 0.5, 100, ' km');
        const total = checkRange(parseClock(p[1], '目标总用时', false), '目标总用时', 180, 259200, ' s');
        const pace = total / dist;
        if (pace < 120 || pace > 3600) fail('换算配速必须在 2:00 至 60:00/km 之间，请检查总距离与目标总用时');
        const laps = [];
        const full = Math.floor(dist + 1e-12);
        for (let k = 1; k <= full; k++) laps.push(fmtClock(k * pace));
        let out = '目标配速 ' + fmtClock(pace) + '/km；每 400 m ' + fmtClock(pace * 0.4) + '；';
        out += laps.length ? '各公里累计：' + laps.join('、') : '距离不足 1 km，无整公里打卡点';
        if (Math.abs(dist - full) > 1e-9) out += '；终点 ' + fmt(dist, 3) + ' km ' + fmtClock(total);
        return out;
      }
    });

  // 7. 步频步幅换算
  add('running-cadence-stride', 'life', '步频步幅换算',
    '步频（步/分钟，120–260）与平均步幅（m，0.3–3.0）逗号分隔；速度 = 步频 × 步幅，输出时速（km/h）、配速（分:秒/公里）与 100 m 用时（s）',
    '180,1.2', {
      '计算': s => {
        const p = nums(s, ['步频', '平均步幅']);
        const cad = checkRange(p[0], '步频', 120, 260, ' 步/分钟');
        const stride = checkRange(p[1], '平均步幅', 0.3, 3, ' m');
        const metersPerMin = cad * stride;
        const speedKmh = metersPerMin * 60 / 1000;
        const pace = 1000 / metersPerMin * 60;
        return '速度 ' + fmt(speedKmh, 2) + ' km/h；配速 ' + fmtClock(pace) + '/km；100 m 用时 ' +
          fmt(100 / (metersPerMin / 60), 2) + ' s';
      }
    });

  // 8. 步频步幅反推
  add('running-stride-from-splits', 'life', '步频步幅反推',
    '距离（m，50–100000）、用时（分:秒、时:分:秒或秒）与总步数（步，20–100000 的整数）逗号分隔；输出速度（km/h）、步频（步/分钟）与平均步幅（m）',
    '5000,25:00,4500', {
      '计算': s => {
        const p = rawFields(s, ['距离', '用时', '总步数']);
        const dist = checkRange(parseNumberToken(p[0], '距离'), '距离', 50, 100000, ' m');
        const t = checkRange(parseClock(p[1], '用时', true), '用时', 10, 21600, ' s');
        const steps = checkInt(parseNumberToken(p[2], '总步数'), '总步数', 20, 100000, ' 步');
        const speedKmh = dist / t * 3.6;
        const cadence = steps / (t / 60);
        const stride = dist / steps;
        return '速度 ' + fmt(speedKmh, 2) + ' km/h；步频 ' + fmt(cadence, 2) + ' 步/分钟；平均步幅 ' +
          fmt(stride, 2) + ' m';
      }
    });

  // 9. 打卡关门余量
  add('running-checkpoint-cutoff', 'life', '打卡关门余量',
    '格式：各打卡点实际用时;各打卡点关门时间（两组用分号分隔，组内用逗号分隔；时间用分:秒、时:分:秒或秒）；1–30 个打卡点且两组数量相同，实际用时须严格递增；余量 = 关门时间 − 实际用时（分:秒，负值为超时），输出通过点数、逐点余量与最小余量',
    '1:03:00,2:12:00,3:19:00;1:10:00,2:20:00,3:30:00', {
      '计算': s => {
        const g = splitGroups(s, ['实际用时', '关门时间']);
        const A = parseTimeList(g[0], '实际用时', 1, 30, 10, 360000, true);
        const B = parseTimeList(g[1], '关门时间', 1, 30, 10, 360000, true);
        if (A.length !== B.length) fail('实际用时与关门时间的打卡点数量必须相同');
        for (let i = 1; i < A.length; i++) {
          if (!(A[i] > A[i - 1])) fail('实际用时必须严格递增，第 ' + (i + 1) + ' 个打卡点应大于前一个');
          if (B[i] < B[i - 1]) fail('关门时间必须随打卡点递增，第 ' + (i + 1) + ' 个打卡点小于前一个');
        }
        const margins = A.map((a, i) => B[i] - a);
        let passed = 0, minI = 0;
        for (let i = 0; i < margins.length; i++) {
          if (margins[i] >= -1e-9) passed++;
          if (margins[i] < margins[minI]) minI = i;
        }
        const parts = margins.map((m, i) => {
          const state = m > 1e-9 ? '通过' : m < -1e-9 ? '超时' : '压线通过';
          return '第 ' + (i + 1) + ' 点余量 ' + signedClock(m, 2, true) + '（' + state + '）';
        });
        return '通过 ' + passed + '/' + A.length + ' 个打卡点；' + parts.join('，') +
          '；最小余量 ' + signedClock(margins[minI], 2, true) + '（第 ' + (minI + 1) + ' 点）';
      }
    });

  // 10. 分段配速漂移
  add('running-pace-drift', 'life', '分段配速漂移',
    '两段各自的 距离（km，0.1–200）与用时（分:秒、时:分:秒或秒），共 4 项，如 10,50:00,10,52:30；输出两段配速（分:秒/公里）、配速漂移（s/km，正值为第二段变慢）、漂移百分比（%）与全程平均配速（分:秒/公里）',
    '10,50:00,10,52:30', {
      '计算': s => {
        const p = rawFields(s, ['第一段距离', '第一段用时', '第二段距离', '第二段用时']);
        const d1 = checkRange(parseNumberToken(p[0], '第一段距离'), '第一段距离', 0.1, 200, ' km');
        const t1 = checkRange(parseClock(p[1], '第一段用时', true), '第一段用时', 10, 432000, ' s');
        const d2 = checkRange(parseNumberToken(p[2], '第二段距离'), '第二段距离', 0.1, 200, ' km');
        const t2 = checkRange(parseClock(p[3], '第二段用时', true), '第二段用时', 10, 432000, ' s');
        const p1 = t1 / d1, p2 = t2 / d2;
        if (p1 < 60 || p1 > 3600 || p2 < 60 || p2 > 3600) fail('两段配速都必须在 1:00 至 60:00/km 之间，请检查距离与用时');
        const drift = p2 - p1;
        const pct = drift / p1 * 100;
        const trend = drift > 1e-9 ? '第二段较慢' : drift < -1e-9 ? '第二段较快' : '两段配速相同';
        return '第一段 ' + fmtClock(p1) + '/km，第二段 ' + fmtClock(p2) + '/km；漂移 ' +
          signedNum(drift, 2) + ' s/km（' + signedNum(pct, 2) + '%），' + trend + '；全程平均 ' +
          fmtClock((t1 + t2) / (d1 + d2)) + '/km';
      }
    });

  // ---------- 二、跑步赛事与接力（4 项） ----------

  // 11. 越野赛团体计分
  add('running-cross-country-team', 'life', '越野赛团体计分',
    '格式：A 队各完赛者名次;B 队各完赛者名次（两组用分号分隔，组内用逗号分隔；每队 5–7 个 1–999 的整数名次且升序排列，两队名次不得重复）；每队前 5 名名次相加，低者胜；同分时依次比较第 6、第 7 人名次，仍无法分出则平局',
    '3,5,8,12,15,20;4,6,9,11,18,22', {
      '计算': s => {
        const g = splitGroups(s, ['A 队名次', 'B 队名次']);
        const parseTeam = (text, name) => {
          const parts = text.split(/[,，]/).map(x => x.trim());
          if (parts.length < 5 || parts.length > 7) fail(name + '必须提供 5 至 7 个完赛名次');
          const arr = parts.map((part, i) => {
            const label = name + '第 ' + (i + 1) + ' 个名次';
            if (!part) fail(label + '不能为空');
            return checkInt(parseNumberToken(part, label), label, 1, 999, ' 名');
          });
          for (let i = 1; i < arr.length; i++) {
            if (arr[i] <= arr[i - 1]) fail(name + '名次必须严格递增，第 ' + (i + 1) + ' 项应大于前一项');
          }
          return arr;
        };
        const A = parseTeam(g[0], 'A 队'), B = parseTeam(g[1], 'B 队');
        const seen = {};
        A.concat(B).forEach((place, i) => {
          if (seen[place]) fail('两队完赛名次不得重复：名次 ' + place + ' 重复出现');
          seen[place] = true;
        });
        const scoreA = A.slice(0, 5).reduce((a, b) => a + b, 0);
        const scoreB = B.slice(0, 5).reduce((a, b) => a + b, 0);
        let result;
        if (scoreA < scoreB) result = 'A 队获胜';
        else if (scoreB < scoreA) result = 'B 队获胜';
        else {
          result = '';
          for (let k = 5; k < 7; k++) {
            if (A[k] != null && B[k] != null && A[k] !== B[k]) {
              result = '同分比较第 ' + (k + 1) + ' 人：A 队第 ' + A[k] + ' 名，B 队第 ' + B[k] + ' 名，' +
                (A[k] < B[k] ? 'A 队获胜' : 'B 队获胜');
              break;
            }
          }
          if (!result) result = '同分且无法比较后续名次，判平局';
        }
        return 'A 队 ' + scoreA + ' 分（' + A.slice(0, 5).join('+') + '），B 队 ' + scoreB + ' 分（' +
          B.slice(0, 5).join('+') + '）；' + result;
      }
    });

  // 12. 与冠军分段差
  add('running-winner-gap', 'life', '与冠军分段差',
    '格式：冠军各 1 km 分段用时;本人各 1 km 分段用时（两组用分号分隔，组内用逗号分隔；时间用分:秒、时:分:秒或秒；两组段数相同，1–60 段）；分段差 = 本人 − 冠军（s，正值为落后），输出各段差、累计差、最大落后段与最终差距（s）',
    '5:00,5:00,5:00,5:00;5:05,4:58,5:04,5:08', {
      '计算': s => {
        const g = splitGroups(s, ['冠军分段', '本人分段']);
        const C = parseTimeList(g[0], '冠军分段', 1, 60, 10, 21600, true);
        const M = parseTimeList(g[1], '本人分段', 1, 60, 10, 21600, true);
        if (C.length !== M.length) fail('冠军与本人的分段数量必须相同');
        const deltas = [], cum = [];
        let run = 0, maxD = -Infinity, maxI = 0;
        for (let i = 0; i < C.length; i++) {
          const d = M[i] - C[i];
          deltas.push(d);
          run += d;
          cum.push(run);
          if (d > maxD) { maxD = d; maxI = i; }
        }
        const cTotal = C.reduce((a, b) => a + b, 0), mTotal = M.reduce((a, b) => a + b, 0);
        const finalText = run > 1e-9 ? '落后 ' + fmt(run, 2) + ' s' : run < -1e-9 ? '领先 ' + fmt(-run, 2) + ' s' : '总用时相同';
        const maxText = maxD > 1e-9 ? '最大落后在第 ' + (maxI + 1) + ' 段（' + signedNum(maxD, 2) + ' s）' : '全程未落后';
        return '冠军 ' + fmtClock(cTotal) + '，本人 ' + fmtClock(mTotal) + '，最终' + finalText +
          '；各段差：' + deltas.map(x => signedNum(x, 2)).join('、') + ' s；累计差：' +
          cum.map(x => signedNum(x, 2)).join('、') + ' s；' + maxText;
      }
    });

  // 13. 分段名次变化
  add('running-position-change', 'life', '分段名次变化',
    '按打卡点顺序输入名次（1–999 的整数，逗号分隔，2–30 个）；输出起始与最终名次、提升或下降位次（位）、平均名次、最佳与最差名次所在打卡点、单段最大提升位次',
    '5,4,4,2,1', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入各打卡点名次');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        if (parts.length < 2 || parts.length > 30) fail('名次序列需要 2 至 30 个打卡点');
        const ranks = parts.map((part, i) => {
          const label = '第 ' + (i + 1) + ' 个打卡点名次';
          if (!part) fail(label + '不能为空');
          return checkInt(parseNumberToken(part, label), label, 1, 999, ' 名');
        });
        const start = ranks[0], end = ranks[ranks.length - 1];
        const change = start > end ? '提升 ' + (start - end) + ' 位' : start < end ? '下降 ' + (end - start) + ' 位' : '名次不变';
        const avg = ranks.reduce((a, b) => a + b, 0) / ranks.length;
        let best = ranks[0], worst = ranks[0], bi = 0, wi = 0, gain = 0, gi = -1;
        for (let i = 0; i < ranks.length; i++) {
          if (ranks[i] < best) { best = ranks[i]; bi = i; }
          if (ranks[i] > worst) { worst = ranks[i]; wi = i; }
          if (i > 0) {
            const g = ranks[i - 1] - ranks[i];
            if (g > gain) { gain = g; gi = i; }
          }
        }
        const gainText = gain > 0 ? '单段最大提升 ' + gain + ' 位（第 ' + (gi + 1) + ' 个打卡点）' : '无单段名次提升';
        return '名次 ' + start + ' → ' + end + '，' + change + '；平均名次 ' + fmt(avg, 2) + '，最佳第 ' +
          (bi + 1) + ' 个打卡点第 ' + best + ' 名，最差第 ' + (wi + 1) + ' 个打卡点第 ' + worst + ' 名；' + gainText;
      }
    });

  // 14. 4×100 米交接损耗
  add('running-relay-4x100-loss', 'life', '4×100米交接损耗',
    '四棒各 100 m 个人用时与接力官方总用时（秒、分:秒或时:分:秒，逗号分隔，共 5 项）；各棒用时 5–30 s，总用时 20–150 s；交接差 = 接力总用时 − 四棒个人用时之和（s，正值为交接损耗、负值为交接收益），并给出 3 次交接的平均值（s）',
    '10.90,10.80,10.70,10.60,41.50', {
      '计算': s => {
        const names = ['第一棒用时', '第二棒用时', '第三棒用时', '第四棒用时', '接力总用时'];
        const p = rawFields(s, names);
        const legs = p.slice(0, 4).map((v, i) => checkRange(parseClock(v, names[i], true), names[i], 5, 30, ' s'));
        const total = checkRange(parseClock(p[4], names[4], true), names[4], 20, 150, ' s');
        const sum = legs.reduce((a, b) => a + b, 0);
        const diff = total - sum;
        const kind = diff > 1e-9 ? '交接损耗' : diff < -1e-9 ? '交接收益' : '无损耗';
        return '四棒个人用时合计 ' + fixed(sum, 2) + ' s，接力总用时 ' + fixed(total, 2) + ' s；交接差 ' +
          signedFixed(diff, 2) + ' s（' + kind + '），平均每次交接 ' + signedFixed(diff / 3, 2) + ' s';
      }
    });

  // ---------- 三、田径（11 项） ----------

  // 15. 跑道分道前伸数
  add('running-lane-stagger', 'life', '跑道分道前伸数',
    '道次（1–8 的整数）、分道宽（m，0.90–1.30）、弯道数（1 或 2 的整数，1 对应 200 m 类、2 对应 400 m 类）逗号分隔；按标准测量线（第 1 道距内沿 0.30 m，其余道距内侧分道线 0.20 m），前伸数 = 弯道数 × π × ((道次 − 1) × 道宽 − 0.10)，第 1 道为 0；输出前伸数（m）与测量半径增量（m）',
    '4,1.22,2', {
      '计算': s => {
        const p = nums(s, ['道次', '分道宽', '弯道数']);
        const lane = checkInt(p[0], '道次', 1, 8, ' 道');
        const width = checkRange(p[1], '分道宽', 0.9, 1.3, ' m');
        const bends = checkInt(p[2], '弯道数', 1, 2, ' 个');
        if (lane === 1) return '第 1 道为基准道，前伸数 0 m（道宽 ' + fmt(width, 2) + ' m，弯道数 ' + bends + '）';
        const radial = (lane - 1) * width - 0.1;
        if (radial <= 0) fail('按该道宽计算的测量半径增量必须大于 0，请检查道次与分道宽');
        const stagger = bends * Math.PI * radial;
        return '第 ' + lane + ' 道（道宽 ' + fmt(width, 2) + ' m、' + bends + ' 个弯道）前伸数 ' +
          fmt(stagger, 2) + ' m；测量半径较第 1 道增加 ' + fmt(radial, 2) + ' m';
      }
    });

  // 16. 跑道计圈配速
  add('running-lap-pace', 'life', '跑道计圈配速',
    '总距离（m，100–100000）、跑道周长（m，200–500）与总用时（分:秒、时:分:秒或秒）逗号分隔；输出整圈数、折算圈数（非整圈时显示，圈）与余距（m）、平均每圈用时（分:秒）与平均配速（分:秒/公里）',
    '5000,400,20:00', {
      '计算': s => {
        const p = rawFields(s, ['总距离', '跑道周长', '总用时']);
        const dist = checkRange(parseNumberToken(p[0], '总距离'), '总距离', 100, 100000, ' m');
        const peri = checkRange(parseNumberToken(p[1], '跑道周长'), '跑道周长', 200, 500, ' m');
        const total = checkRange(parseClock(p[2], '总用时', true), '总用时', 10, 86400, ' s');
        let full = Math.floor(dist / peri + 1e-12);
        let rem = dist - full * peri;
        if (Math.abs(rem) < 1e-9 || Math.abs(rem - peri) < 1e-9) { full = Math.round(dist / peri); rem = 0; }
        const laps = dist / peri;
        const avgLap = total / laps;
        const pace = total / dist * 1000;
        const lapText = rem > 1e-9 ? '共 ' + full + ' 圈 + ' + fmt(rem, 2) + ' m（' + fmt(laps, 3) + ' 圈）'
          : '共 ' + full + ' 圈';
        return lapText + '；平均每圈 ' + fmtClock(avgLap) + '；平均配速 ' + fmtClock(pace) + '/km';
      }
    });

  // 17. 百米分段极速
  add('running-100m-splits', 'life', '百米分段极速',
    '依次输入 10 m、20 m、…、100 m 共 10 个累计计时（秒、分:秒或时:分:秒，逗号分隔；累计须严格递增，末项 5–30 s）；输出成绩（s）、平均速度（m/s、km/h）、最高与最低速度（m/s）及其所在 10 m 分段、各段速度（m/s）',
    '1.92,2.96,3.88,4.74,5.55,6.34,7.13,7.94,8.78,9.65', {
      '计算': s => {
        const cum = parseTimeList(s, '累计计时', 10, 10, 0.5, 30, true);
        const total = cum[9];
        if (total < 5 || total > 30) fail('100 m 累计计时末项必须在 5 至 30 s 之间');
        const segs = [], speeds = [];
        for (let i = 0; i < 10; i++) {
          const prev = i ? cum[i - 1] : 0;
          if (!(cum[i] > prev + 1e-6)) fail('累计计时必须严格递增，第 ' + (i + 1) + ' 项应大于前一项');
          const seg = cum[i] - prev;
          if (seg < 0.2) fail('第 ' + (i + 1) + ' 个 10 m 分段用时过短，请检查累计计时');
          segs.push(seg);
          speeds.push(10 / seg);
        }
        const ti = argmax(speeds), li = argmin(speeds);
        const avg = 100 / total;
        return '成绩 ' + fmt(total, 2) + ' s，平均速度 ' + fmt(avg, 2) + ' m/s（' + fmt(avg * 3.6, 2) +
          ' km/h）；最高速度 ' + fmt(speeds[ti], 2) + ' m/s（第 ' + (ti + 1) + ' 段，' + ti * 10 + '–' +
          (ti + 1) * 10 + ' m），最低速度 ' + fmt(speeds[li], 2) + ' m/s（第 ' + (li + 1) + ' 段，' +
          li * 10 + '–' + (li + 1) * 10 + ' m）；各段速度：' + speeds.map(v => fixed(v, 2)).join('、') + ' m/s';
      }
    });

  // 世界田联全能项目计分系数：径赛 得分 = floor(A × (B − T)^C)，T 单位 s
  const TRACK_EVENTS = {
    '100m': { name: '男子十项全能 100 m', A: 25.4347, B: 18, C: 1.81, min: 5, max: 30 },
    '400m': { name: '男子十项全能 400 m', A: 1.53775, B: 82, C: 1.81, min: 30, max: 120 },
    '1500m': { name: '男子十项全能 1500 m', A: 0.03768, B: 480, C: 1.85, min: 180, max: 600 },
    '110h': { name: '男子十项全能 110 m 栏', A: 5.74352, B: 28.5, C: 1.92, min: 8, max: 40 },
    '100h': { name: '女子七项全能 100 m 栏', A: 9.23076, B: 26.7, C: 1.835, min: 8, max: 40 },
    '200m': { name: '女子七项全能 200 m', A: 4.99087, B: 42.5, C: 1.81, min: 15, max: 60 },
    '800m': { name: '女子七项全能 800 m', A: 0.11193, B: 254, C: 1.88, min: 90, max: 400 }
  };

  // 田赛 得分 = floor(A × (D − B)^C)；跳跃项目 D 先由 m 换算为 cm
  const FIELD_EVENTS = {
    lj: { name: '跳远', A: 0.14354, B: 220, C: 1.4, factor: 100, min: 2, max: 9.5, unit: 'm' },
    sp: { name: '铅球', A: 51.39, B: 1.5, C: 1.05, factor: 1, min: 3, max: 25, unit: 'm' },
    hj: { name: '跳高', A: 0.8465, B: 75, C: 1.42, factor: 100, min: 1, max: 2.6, unit: 'm' },
    dt: { name: '铁饼', A: 12.91, B: 4, C: 1.1, factor: 1, min: 15, max: 75, unit: 'm' },
    pv: { name: '撑竿跳高', A: 0.2797, B: 100, C: 1.35, factor: 100, min: 2, max: 6.5, unit: 'm' },
    jt: { name: '标枪', A: 10.14, B: 7, C: 1.08, factor: 1, min: 20, max: 100, unit: 'm' }
  };

  function scoreTrack(ev, t) {
    if (t >= ev.B) return 0;
    return Math.floor(ev.A * Math.pow(ev.B - t, ev.C) + 1e-9);
  }
  function scoreField(ev, mark) {
    const x = mark * ev.factor;
    if (x <= ev.B) return 0;
    return Math.floor(ev.A * Math.pow(x - ev.B, ev.C) + 1e-9);
  }
  function trackTimeText(t) {
    return t >= 60 ? fmtClock(t) : fmt(t, 2) + ' s';
  }

  // 18. 全能径赛得分
  add('running-combined-track-points', 'life', '全能径赛得分',
    '项目代码与成绩（秒、分:秒或时:分:秒）逗号分隔，如 110h,14.50；代码：100m、400m、1500m、110h 为男子十项全能，100h、200m、800m 为女子七项全能；得分 = floor(A × (B − 成绩)^C)（分），成绩达到或慢于 B 时得 0 分',
    '110h,14.50', {
      '计算': s => {
        const p = rawFields(s, ['项目代码', '成绩']);
        const code = p[0].toLowerCase();
        const ev = TRACK_EVENTS[code];
        if (!ev) fail('项目代码仅支持 100m、400m、1500m、110h、100h、200m、800m');
        const t = checkRange(parseClock(p[1], '成绩', true), '成绩', ev.min, ev.max, ' s');
        const pts = scoreTrack(ev, t);
        return ev.name + ' ' + trackTimeText(t) + '：' + pts + ' 分' + (pts === 0 ? '（成绩未达计分下限）' : '');
      }
    });

  // 19. 全能田赛得分
  add('running-combined-field-points', 'life', '全能田赛得分',
    '项目代码与成绩（m，保留小数）逗号分隔，如 lj,7.45；代码：lj 跳远、sp 铅球、hj 跳高、dt 铁饼、pv 撑竿跳高、jt 标枪；得分 = floor(A × (D − B)^C)（分，跳跃项目先将 m 换算为 cm），成绩未超过 B 时得 0 分',
    'lj,7.45', {
      '计算': s => {
        const p = rawFields(s, ['项目代码', '成绩']);
        const code = p[0].toLowerCase();
        const ev = FIELD_EVENTS[code];
        if (!ev) fail('项目代码仅支持 lj、sp、hj、dt、pv、jt');
        const mark = checkRange(parseNumberToken(p[1], '成绩'), '成绩', ev.min, ev.max, ' m');
        const pts = scoreField(ev, mark);
        return '全能田赛 ' + ev.name + ' ' + fmt(mark, 2) + ' m：' + pts + ' 分' +
          (pts === 0 ? '（成绩未达计分下限）' : '');
      }
    });

  // 20. 十项全能总分
  add('running-decathlon-total', 'life', '十项全能总分',
    '按顺序输入男子十项全能 10 项成绩（逗号分隔）：100 m（s）、跳远（m）、铅球（m）、跳高（m）、400 m（s 或分:秒）、110 m 栏（s）、铁饼（m）、撑竿跳高（m）、标枪（m）、1500 m（分:秒或 s）；输出总分（分）与各单项得分（分）',
    '10.65,7.30,13.80,2.05,49.50,15.10,43.20,4.60,58.00,4:45', {
      '计算': s => {
        const names = ['100 m', '跳远', '铅球', '跳高', '400 m', '110 m 栏', '铁饼', '撑竿跳高', '标枪', '1500 m'];
        const codes = ['100m', 'lj', 'sp', 'hj', '400m', '110h', 'dt', 'pv', 'jt', '1500m'];
        const p = rawFields(s, names);
        let total = 0;
        const parts = [];
        for (let i = 0; i < codes.length; i++) {
          const code = codes[i];
          let pts;
          if (TRACK_EVENTS[code]) {
            const ev = TRACK_EVENTS[code];
            const t = checkRange(parseClock(p[i], names[i], true), names[i], ev.min, ev.max, ' s');
            pts = scoreTrack(ev, t);
          } else {
            const ev = FIELD_EVENTS[code];
            const mark = checkRange(parseNumberToken(p[i], names[i]), names[i], ev.min, ev.max, ' m');
            pts = scoreField(ev, mark);
          }
          total += pts;
          parts.push(names[i] + ' ' + pts);
        }
        return '总分 ' + total + ' 分；' + parts.join('、');
      }
    });

  // 21. 七项全能总分
  add('running-heptathlon-total', 'life', '七项全能总分',
    '按顺序输入女子七项全能 7 项成绩（逗号分隔）：100 m 栏（s）、跳高（m）、铅球（m）、200 m（s）、跳远（m）、标枪（m）、800 m（分:秒或 s）；输出总分（分）与各单项得分（分）',
    '13.60,1.78,13.20,24.50,6.10,42.50,2:15.00', {
      '计算': s => {
        const names = ['100 m 栏', '跳高', '铅球', '200 m', '跳远', '标枪', '800 m'];
        const codes = ['100h', 'hj', 'sp', '200m', 'lj', 'jt', '800m'];
        const p = rawFields(s, names);
        let total = 0;
        const parts = [];
        for (let i = 0; i < codes.length; i++) {
          const code = codes[i];
          let pts;
          if (TRACK_EVENTS[code]) {
            const ev = TRACK_EVENTS[code];
            const t = checkRange(parseClock(p[i], names[i], true), names[i], ev.min, ev.max, ' s');
            pts = scoreTrack(ev, t);
          } else {
            const ev = FIELD_EVENTS[code];
            const mark = checkRange(parseNumberToken(p[i], names[i]), names[i], ev.min, ev.max, ' m');
            pts = scoreField(ev, mark);
          }
          total += pts;
          parts.push(names[i] + ' ' + pts);
        }
        return '总分 ' + total + ' 分；' + parts.join('、');
      }
    });

  // 22. 三级跳远三跳比例
  add('running-triple-jump-ratio', 'life', '三级跳远三跳比例',
    '单足跳、跨步跳、跳跃三跳各自的水平距离（m，每项 1–12，总距离 4–25）逗号分隔；输出总距离（m）、各跳占比（%）与最大占比跳次、三跳极差（m）',
    '5.80,5.30,6.10', {
      '计算': s => {
        const p = nums(s, ['单足跳距离', '跨步跳距离', '跳跃距离']);
        const h = checkRange(p[0], '单足跳距离', 1, 12, ' m');
        const st = checkRange(p[1], '跨步跳距离', 1, 12, ' m');
        const j = checkRange(p[2], '跳跃距离', 1, 12, ' m');
        const total = h + st + j;
        if (total < 4 || total > 25) fail('三跳总距离必须在 4 至 25 m 之间');
        const arr = [h, st, j], names = ['单足跳', '跨步跳', '跳跃'];
        const mi = argmax(arr);
        const range = Math.max.apply(null, arr) - Math.min.apply(null, arr);
        const parts = arr.map((v, i) => names[i] + ' ' + fmt(v, 2) + ' m（' + fmt(v / total * 100, 2) + '%）');
        return '总距离 ' + fmt(total, 2) + ' m；' + parts.join('、') + '；占比最大：' + names[mi] +
          '，三跳极差 ' + fmt(range, 2) + ' m';
      }
    });

  // 23. 投掷六次试投统计
  add('running-throw-attempts', 'life', '投掷六次试投统计',
    '按试投顺序输入 6 次成绩（m，0.01–100，或用 X 表示犯规），逗号分隔；输出有效投次、犯规次数（次）、最好成绩（m）及所在试投序号、有效成绩平均（m）与极差（m）；全部犯规时输出无有效成绩',
    '18.20,X,19.05,18.75,X,19.32', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入 6 次试投成绩，犯规用 X 表示');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        if (parts.length !== 6) fail('投掷试投必须正好输入 6 项，犯规用 X 表示');
        const valid = [];
        let fouls = 0;
        for (let i = 0; i < 6; i++) {
          const part = parts[i], label = '第 ' + (i + 1) + ' 次试投';
          if (!part) fail(label + '不能为空');
          if (/^[xX]$/.test(part)) { fouls++; continue; }
          const d = checkRange(parseNumberToken(part, label), label, 0.01, 100, ' m');
          valid.push({ d, i });
        }
        if (!valid.length) return '有效 0 投，犯规 6 次；无有效成绩';
        let bi = 0;
        for (let i = 1; i < valid.length; i++) if (valid[i].d > valid[bi].d) bi = i;
        const vals = valid.map(x => x.d);
        const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
        const range = Math.max.apply(null, vals) - Math.min.apply(null, vals);
        return '有效 ' + valid.length + ' 投，犯规 ' + fouls + ' 次；最好成绩 ' + fmt(vals[bi], 2) +
          ' m（第 ' + (valid[bi].i + 1) + ' 投），平均 ' + fmt(avg, 2) + ' m，有效成绩极差 ' + fmt(range, 2) + ' m';
      }
    });

  // 24. 跳跃试跳成功率
  add('running-jump-attempts', 'life', '跳跃试跳成功率',
    '按顺序输入试跳结果序列（O 表示成功、X 表示失败，逗号或空格分隔，1–20 次）；输出成功与失败次数（次）、成功率（%）、最长连续成功与最长连续失败（次）',
    'O,X,O,O,X,O', {
      '计算': s => {
        const seq = parseAttemptSequence(s);
        let ok = 0, bad = 0, runOk = 0, runBad = 0, maxOk = 0, maxBad = 0;
        for (let i = 0; i < seq.length; i++) {
          if (seq[i] === 'O') { ok++; runOk++; runBad = 0; if (runOk > maxOk) maxOk = runOk; }
          else { bad++; runBad++; runOk = 0; if (runBad > maxBad) maxBad = runBad; }
        }
        return '试跳 ' + seq.length + ' 次：成功 ' + ok + ' 次，失败 ' + bad + ' 次，成功率 ' +
          fmt(ok / seq.length * 100, 2) + '%；最长连续成功 ' + maxOk + ' 次，最长连续失败 ' + maxBad + ' 次';
      }
    });

  // 25. 起跑反应时统计
  add('running-reaction-times', 'life', '起跑反应时统计',
    '输入 2–30 个起跑反应时（s，0.001–2.000，逗号分隔）；输出样本数（个）、平均值（s）、最快与最慢反应时（s）、极差（s）以及低于 0.100 s 的次数（次）',
    '0.142,0.128,0.151,0.097', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入起跑反应时');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        if (parts.length < 2 || parts.length > 30) fail('起跑反应时需要 2 至 30 个样本');
        const arr = parts.map((part, i) => {
          const label = '第 ' + (i + 1) + ' 个反应时';
          if (!part) fail(label + '不能为空');
          return checkRange(parseNumberToken(part, label), label, 0.001, 2, ' s');
        });
        const n = arr.length;
        const mean = arr.reduce((a, b) => a + b, 0) / n;
        const min = Math.min.apply(null, arr), max = Math.max.apply(null, arr);
        const low = arr.filter(v => v < 0.1 - 1e-12).length;
        return '样本 ' + n + ' 个：平均 ' + fmt(mean, 4) + ' s，最快 ' + fmt(min, 3) + ' s，最慢 ' +
          fmt(max, 3) + ' s，极差 ' + fmt(max - min, 3) + ' s；低于 0.100 s 有 ' + low + ' 个';
      }
    });

  // ---------- 四、游泳（15 项） ----------

  // 26. 游泳百米配速
  add('running-swim-pace', 'life', '游泳百米配速',
    '用时（分:秒、时:分:秒或秒）与距离（m，10–100000）逗号分隔；用时 5 s–24 h；输出每 100 m 配速（分:秒）、每 50 m 配速（分:秒）、速度（m/s）与时速（km/h）',
    '20:00,1500', {
      '计算': s => {
        const p = rawFields(s, ['用时', '距离']);
        const t = checkRange(parseClock(p[0], '用时', true), '用时', 5, 86400, ' s');
        const dist = checkRange(parseNumberToken(p[1], '距离'), '距离', 10, 100000, ' m');
        const pace100 = t * 100 / dist;
        const pace50 = t * 50 / dist;
        const speed = dist / t;
        return '100 m 配速 ' + fmtClock(pace100) + '，50 m 配速 ' + fmtClock(pace50) + '；速度 ' +
          fmt(speed, 2) + ' m/s（' + fmt(speed * 3.6, 2) + ' km/h）';
      }
    });

  // 27. 游泳 50 米分段表
  add('running-swim-50-splits', 'life', '游泳50米分段表',
    '按顺序输入各 50 m 分段用时（秒、分:秒或时:分:秒，逗号分隔；2–40 段，每段 10–600 s）；输出总用时（分:秒）、总距离（m）、平均 100 m 配速（分:秒）、最快与最慢 50 m 分段（分:秒）及各段累计用时（分:秒）',
    '36.20,35.20,34.80,38.30', {
      '计算': s => {
        const splits = parseTimeList(s, '50 m 分段用时', 2, 40, 10, 600, true);
        const n = splits.length;
        const total = splits.reduce((a, b) => a + b, 0);
        const fi = argmin(splits), si = argmax(splits);
        const cum = [];
        let run = 0;
        for (let i = 0; i < n; i++) { run += splits[i]; cum.push(run); }
        const pace100 = total / (n * 50) * 100;
        return '总用时 ' + fmtClock(total) + '（' + n + '×50 m，' + fmt(n * 50, 2) + ' m），平均 100 m 配速 ' +
          fmtClock(pace100) + '；最快第 ' + (fi + 1) + ' 段 ' + fmtClock(splits[fi]) + '，最慢第 ' +
          (si + 1) + ' 段 ' + fmtClock(splits[si]) + '；累计：' + cum.map(x => fmtClock(x)).join('、');
      }
    });

  // 28. 游泳累计计时拆分
  add('running-swim-cumulative-splits', 'life', '游泳累计计时拆分',
    '按顺序输入每 50 m 打卡点的累计用时（秒、分:秒或时:分:秒，逗号分隔；2–40 个且严格递增；每个换算分段 5–600 s）；输出总用时（分:秒）、平均 100 m 配速（分:秒）、各 50 m 分段（s）及最快最慢段',
    '0:36.50,1:11.80,1:46.50,2:22.60', {
      '计算': s => {
        const cum = parseTimeList(s, '累计用时', 2, 40, 5, 36000, true);
        const segs = [];
        for (let i = 0; i < cum.length; i++) {
          const d = cum[i] - (i ? cum[i - 1] : 0);
          if (!(d > 0)) fail('累计用时必须严格递增，第 ' + (i + 1) + ' 项应大于前一项');
          if (d < 5 || d > 600) fail('第 ' + (i + 1) + ' 个 50 m 分段用时必须在 5 至 600 s 之间，请检查累计计时');
          segs.push(d);
        }
        const n = segs.length, total = cum[n - 1];
        const fi = argmin(segs), si = argmax(segs);
        const pace100 = total / (n * 50) * 100;
        return '总用时 ' + fmtClock(total) + '（' + n + '×50 m，' + fmt(n * 50, 2) + ' m），平均 100 m 配速 ' +
          fmtClock(pace100) + '；各 50 m 分段：' + segs.map(x => fixed(x, 2)).join('、') + ' s；最快第 ' +
          (fi + 1) + ' 段 ' + fixed(segs[fi], 2) + ' s，最慢第 ' + (si + 1) + ' 段 ' + fixed(segs[si], 2) + ' s';
      }
    });

  // 29. 游泳转身时间占比
  add('running-swim-turn-analysis', 'life', '游泳转身时间占比',
    '总用时（分:秒、时:分:秒或秒）、转身次数（0–60 的整数）与平均每次转身用时（s，0–30）逗号分隔；输出总用时、转身总用时（s）及占比（%）、纯游进用时（分:秒与 s）、趟数及各趟平均游进用时（s）；转身总用时必须小于总用时',
    '2:05.00,3,1.20', {
      '计算': s => {
        const p = rawFields(s, ['总用时', '转身次数', '平均每次转身用时']);
        const total = checkRange(parseClock(p[0], '总用时', true), '总用时', 5, 86400, ' s');
        const turns = checkInt(parseNumberToken(p[1], '转身次数'), '转身次数', 0, 60, ' 次');
        const each = checkRange(parseNumberToken(p[2], '平均每次转身用时'), '平均每次转身用时', 0, 30, ' s');
        const turnTotal = turns * each;
        if (!(turnTotal < total)) fail('转身总用时必须小于总用时，请检查转身次数与每次转身用时');
        const pure = total - turnTotal;
        const lengths = turns + 1;
        return '总用时 ' + fmtClock(total) + '（' + fmt(total, 2) + ' s）；转身 ' + turns + ' 次共 ' +
          fmt(turnTotal, 2) + ' s，占 ' + fmt(turnTotal / total * 100, 2) + '%；纯游进 ' + fmtClock(pure) +
          '（' + fmt(pure, 2) + ' s），共 ' + lengths + ' 趟，平均每趟游进 ' + fmt(pure / lengths, 2) + ' s';
      }
    });

  // 30. 游泳划频划幅
  add('running-swim-stroke-rate', 'life', '游泳划频划幅',
    '距离（m，10–100000）、用时（秒、分:秒或时:分:秒）与划水周期数（次，5–2000 的整数）逗号分隔；输出速度（m/s、km/h）、划频（次/分钟）、划幅（m/次）与每 50 m 用时（分:秒）；换算划频须在 5–200 次/分钟之间',
    '100,1:00,44', {
      '计算': s => {
        const p = rawFields(s, ['距离', '用时', '划水周期数']);
        const dist = checkRange(parseNumberToken(p[0], '距离'), '距离', 10, 100000, ' m');
        const t = checkRange(parseClock(p[1], '用时', true), '用时', 3, 86400, ' s');
        const cycles = checkInt(parseNumberToken(p[2], '划水周期数'), '划水周期数', 5, 2000, ' 次');
        const speed = dist / t;
        const rate = cycles / (t / 60);
        if (rate < 5 || rate > 200) fail('换算划频必须在 5 至 200 次/分钟之间，请检查距离、用时与划次');
        const dps = dist / cycles;
        return '速度 ' + fmt(speed, 2) + ' m/s（' + fmt(speed * 3.6, 2) + ' km/h）；划频 ' + fmt(rate, 2) +
          ' 次/分钟；划幅 ' + fmt(dps, 2) + ' m/次；每 50 m 用时 ' + fmtClock(t * 50 / dist);
      }
    });

  // 31. 游泳接力出发反应时
  add('running-swim-relay-reaction', 'life', '游泳接力出发反应时',
    '输入第 2、3、4 棒共 3 个接力出发反应时（s，-0.50–2.00，可为负，逗号分隔）；输出平均、最快与最慢反应时（s）以及负值个数（个，按规则负值属抢跳判罚情形）',
    '-0.02,0.18,0.21', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入第 2、3、4 棒的接力出发反应时');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        if (parts.length !== 3) fail('接力出发反应时必须正好输入 3 项（第 2、3、4 棒）');
        const arr = parts.map((part, i) => {
          const label = '第 ' + (i + 2) + ' 棒反应时';
          if (!part) fail(label + '不能为空');
          return checkRange(parseNumberToken(part, label), label, -0.5, 2, ' s');
        });
        const avg = arr.reduce((a, b) => a + b, 0) / 3;
        const min = Math.min.apply(null, arr), max = Math.max.apply(null, arr);
        const neg = arr.filter(v => v < -1e-12).length;
        return '3 次接力出发反应时：平均 ' + fmt(avg, 3) + ' s，最快 ' + fmt(min, 2) + ' s，最慢 ' +
          fmt(max, 2) + ' s；负值 ' + neg + ' 个（' + (neg > 0 ? '抢跳判罚情形' : '无抢跳情形') + '）';
      }
    });

  // 32. 混合泳四姿分段
  add('running-swim-medley-splits', 'life', '混合泳四姿分段',
    '按 200 m 个人混合泳顺序输入蝶泳、仰泳、蛙泳、自由泳各 50 m 分段用时（秒、分:秒或时:分:秒，逗号分隔；每段 10–180 s）；输出总用时（分:秒）、各姿用时（分:秒）及换算 100 m 等效配速（分:秒）、最快与最慢泳姿及差值（s）',
    '27.50,31.20,36.80,29.50', {
      '计算': s => {
        const splits = parseTimeList(s, '四姿分段用时', 4, 4, 10, 180, true);
        const names = ['蝶泳', '仰泳', '蛙泳', '自由泳'];
        const total = splits.reduce((a, b) => a + b, 0);
        const fi = argmin(splits), si = argmax(splits);
        const parts = splits.map((v, i) => names[i] + ' ' + fmtClock(v) + '（100 m 等效 ' + fmtClock(v * 2) + '）');
        return '总用时 ' + fmtClock(total) + '（' + fmt(total, 2) + ' s）；' + parts.join('、') +
          '；最快' + names[fi] + '，最慢' + names[si] + '，相差 ' + fmt(splits[si] - splits[fi], 2) + ' s';
      }
    });

  // 33. 游泳分段趋势斜率
  add('running-swim-split-slope', 'life', '游泳分段趋势斜率',
    '按顺序输入 4–40 个每 50 m 分段用时（秒、分:秒或时:分:秒，逗号分隔；每段 10–600 s）；对段序号做最小二乘线性回归，输出总用时（分:秒）、平均每 50 m 用时（s）、斜率（s/50 m，正值为后程变慢）、全程拟合变化（s）与分段下降次数（次）；斜率绝对值不超过 0.05 s/50 m 判为基本平稳',
    '35.00,35.40,35.90,36.20,36.80,37.30', {
      '计算': s => {
        const y = parseTimeList(s, '50 m 分段用时', 4, 40, 10, 600, true);
        const n = y.length;
        const sum = y.reduce((a, b) => a + b, 0), mean = sum / n;
        const xm = (n + 1) / 2;
        let num = 0, den = 0;
        for (let i = 0; i < n; i++) {
          const x = i + 1;
          num += (x - xm) * (y[i] - mean);
          den += (x - xm) * (x - xm);
        }
        const slope = num / den;
        const fit = slope * (n - 1);
        const trend = slope > 0.05 ? '后程掉速' : slope < -0.05 ? '后程加速' : '基本平稳';
        let drops = 0;
        for (let i = 1; i < n; i++) if (y[i] < y[i - 1] - 1e-9) drops++;
        return '共 ' + n + ' 段，总用时 ' + fmtClock(sum) + '，平均 ' + fmt(mean, 2) + ' s/50 m；回归斜率 ' +
          signedNum(slope, 2) + ' s/50 m（全程拟合变化 ' + signedNum(fit, 2) + ' s），' + trend +
          '；分段用时下降 ' + drops + ' 次';
      }
    });

  // 34. 短距离速度储备
  add('running-swim-speed-reserve', 'life', '短距离速度储备',
    '50 m 最好成绩与 200 m 最好成绩（秒、分:秒或时:分:秒，逗号分隔；50 m 为 15–120 s，200 m 为 60–600 s）；以 200 m 平均每 50 m 用时减 50 m 最好成绩为速度储备（s），并给出占 50 m 最好成绩的百分比（%）',
    '27.50,1:57.00', {
      '计算': s => {
        const p = rawFields(s, ['50 m 最好成绩', '200 m 最好成绩']);
        const t50 = checkRange(parseClock(p[0], '50 m 最好成绩', true), '50 m 最好成绩', 15, 120, ' s');
        const t200 = checkRange(parseClock(p[1], '200 m 最好成绩', true), '200 m 最好成绩', 60, 600, ' s');
        const avg50 = t200 / 4;
        if (avg50 < t50 - 1e-9) fail('200 m 平均每 50 m 用时不能快于 50 m 最好成绩，请检查两项输入');
        const reserve = avg50 - t50;
        return '50 m 最好 ' + fmtClock(t50) + '；200 m 平均每 50 m ' + fmtClock(avg50) + '；速度储备 ' +
          fmt(reserve, 2) + ' s（' + fmt(reserve / t50 * 100, 2) + '%）；200 m 最好成绩 ' + fmtClock(t200);
      }
    });

  // 35. 泳池折返与每趟用时
  add('running-swim-pool-lengths', 'life', '泳池折返与每趟用时',
    '距离（m，50–10000，须为泳池长度的整数倍）、泳池长度（25 或 50 m）与总用时（秒、分:秒或时:分:秒）逗号分隔；输出趟数（趟）、转身次数（次）、平均每趟用时（分:秒）与 100 m 配速（分:秒）',
    '200,50,2:20', {
      '计算': s => {
        const p = rawFields(s, ['距离', '泳池长度', '总用时']);
        const dist = checkRange(parseNumberToken(p[0], '距离'), '距离', 50, 10000, ' m');
        const pool = parseNumberToken(p[1], '泳池长度');
        if (Math.abs(pool - 25) > 1e-9 && Math.abs(pool - 50) > 1e-9) fail('泳池长度只能为 25 m 或 50 m');
        const t = checkRange(parseClock(p[2], '总用时', true), '总用时', 5, 86400, ' s');
        const ratio = dist / pool;
        const lengths = Math.round(ratio);
        if (Math.abs(ratio - lengths) > 1e-9) fail('距离必须是泳池长度的整数倍，请检查距离与泳池长度');
        const turns = lengths - 1;
        const avgLen = t / lengths;
        const pace100 = t * 100 / dist;
        return fmt(pool, 2) + ' m 泳池：' + fmt(dist, 2) + ' m 共 ' + lengths + ' 趟，转身 ' + turns +
          ' 次；总用时 ' + fmtClock(t) + '，平均每趟 ' + fmtClock(avgLen) + '，100 m 配速 ' + fmtClock(pace100);
      }
    });

  // 36. 游泳成绩积分换算
  add('running-swim-points', 'life', '游泳成绩积分换算',
    '基准时间与本人成绩（秒、分:秒或时:分:秒，逗号分隔；基准 5–1800 s，成绩 5–3600 s）；积分 = floor(1000 × (基准时间 ÷ 本人成绩)^3)（分）；输出积分、原始比值（分，保留两位）与计时对照',
    '47.00,48.50', {
      '计算': s => {
        const p = rawFields(s, ['基准时间', '本人成绩']);
        const base = checkRange(parseClock(p[0], '基准时间', true), '基准时间', 5, 1800, ' s');
        const perf = checkRange(parseClock(p[1], '本人成绩', true), '本人成绩', 5, 3600, ' s');
        const raw = 1000 * Math.pow(base / perf, 3);
        if (!Number.isFinite(raw) || raw > 100000) fail('换算积分超过 100000 分，请检查基准时间与本人成绩');
        const pts = Math.floor(raw + 1e-9);
        return '基准 ' + fmtClock(base) + '，成绩 ' + fmtClock(perf) + '；积分 ' + pts + ' 分（1000 × (' +
          fmt(base, 2) + ' ÷ ' + fmt(perf, 2) + ')^3 = ' + fixed(raw, 2) + '，向下取整）';
      }
    });

  // 37. 游泳目标配速分段
  add('running-swim-target-pace', 'life', '游泳目标配速分段',
    '目标总用时（分:秒或时:分:秒）与距离（m，50–1500，须为 50 的整数倍）逗号分隔；按全程匀速换算 100 m 与 50 m 配速（分:秒，50 m 配速须在 10–300 s），并列出每 50 m 累计打卡时间（分:秒）',
    '5:20,400', {
      '计算': s => {
        const p = rawFields(s, ['目标总用时', '距离']);
        const total = checkRange(parseClock(p[0], '目标总用时', false), '目标总用时', 15, 7200, ' s');
        const dist = checkRange(parseNumberToken(p[1], '距离'), '距离', 50, 1500, ' m');
        const ratio = dist / 50;
        const lengths = Math.round(ratio);
        if (Math.abs(ratio - lengths) > 1e-9) fail('距离必须是 50 m 的整数倍，请检查距离');
        const pace100 = total * 100 / dist;
        const pace50 = total / lengths;
        if (pace50 < 10 || pace50 > 300) fail('换算后的 50 m 配速必须在 10 至 300 s 之间，请检查用时与距离');
        const cps = [];
        for (let k = 1; k <= lengths; k++) cps.push(fmtClock(k * pace50));
        return fmt(dist, 2) + ' m 目标 ' + fmtClock(total) + '：100 m 配速 ' + fmtClock(pace100) +
          '，50 m 配速 ' + fmtClock(pace50) + '；每 50 m 累计：' + cps.join('、');
      }
    });

  // 38. 游泳前后半程差
  add('running-swim-halves', 'life', '游泳前后半程差',
    '按顺序输入偶数个每 50 m 分段用时（4–20 段，每段 10–600 s，秒、分:秒或时:分:秒，逗号分隔）；比较前半程与后半程平均每 50 m 用时（分:秒），输出差值（s）、百分比（%）与负分段/正分段判断',
    '35.20,35.40,35.60,36.00,36.20,36.40,36.80,37.10', {
      '计算': s => {
        const y = parseTimeList(s, '50 m 分段用时', 4, 20, 10, 600, true);
        if (y.length % 2 !== 0) fail('50 m 分段数量必须为偶数，才能均分前半程与后半程');
        const n = y.length, half = n / 2;
        const total = y.reduce((a, b) => a + b, 0);
        const a1 = y.slice(0, half).reduce((a, b) => a + b, 0) / half;
        const a2 = y.slice(half).reduce((a, b) => a + b, 0) / half;
        const diff = a2 - a1, pct = diff / a1 * 100;
        const trend = diff > 0.005 ? '正分段（后程掉速）' : diff < -0.005 ? '负分段（后程加速）' : '前后半程基本持平';
        const cmpText = Math.abs(diff) <= 0.005
          ? '后半程与前半程基本持平（' + signedNum(pct, 2) + '%）'
          : '后半程' + (diff > 0 ? '慢 ' : '快 ') + fmt(Math.abs(diff), 2) + ' s（' + signedNum(pct, 2) + '%）';
        return '共 ' + n + '×50 m，总用时 ' + fmtClock(total) + '；前半程平均 ' + fmtClock(a1) +
          '/50 m，后半程平均 ' + fmtClock(a2) + '/50 m，' + cmpText + '，' + trend;
      }
    });

  // 39. 游泳接力计时核对
  add('running-swim-relay-check', 'life', '游泳接力计时核对',
    '四棒分段用时与官方总用时（秒、分:秒或时:分:秒，逗号分隔，共 5 项；每棒 5–600 s，总用时 20–2400 s）；比较四棒之和与官方总用时，绝对差不超过 0.01 s 判为计时一致；输出差值与最快、最慢棒次（s）',
    '12.50,13.20,13.80,12.10,51.60', {
      '计算': s => {
        const names = ['第一棒', '第二棒', '第三棒', '第四棒', '官方总用时'];
        const p = rawFields(s, names);
        const legs = p.slice(0, 4).map((v, i) => checkRange(parseClock(v, names[i], true), names[i], 5, 600, ' s'));
        const total = checkRange(parseClock(p[4], names[4], true), names[4], 20, 2400, ' s');
        const sum = legs.reduce((a, b) => a + b, 0);
        const diff = total - sum;
        const ok = Math.abs(diff) <= 0.01 + 1e-9;
        const fi = argmin(legs), si = argmax(legs);
        return '四棒合计 ' + fixed(sum, 2) + ' s，官方总用时 ' + fixed(total, 2) + ' s，差 ' +
          (Math.abs(diff) < 1e-9 ? '0.00' : signedFixed(diff, 2)) + ' s：' +
          (ok ? '计时一致（误差不超过 0.01 s）' : '计时不一致，请核对分段时间或官方总成绩') +
          '；最快第 ' + (fi + 1) + ' 棒 ' + fixed(legs[fi], 2) + ' s，最慢第 ' + (si + 1) + ' 棒 ' + fixed(legs[si], 2) + ' s';
      }
    });

  // 40. 游泳目标成绩差
  add('running-swim-target-gap', 'life', '游泳目标成绩差',
    '当前成绩、目标成绩（秒、分:秒或时:分:秒）与距离（m，50–1500，须为 50 的整数倍）逗号分隔；输出需提升的秒数（s）与百分比（%）、当前与目标 100 m 配速（分:秒）以及每 50 m 需减少的秒数（s）；已达标时显示快于目标的差值',
    '2:05.00,2:00.00,200', {
      '计算': s => {
        const p = rawFields(s, ['当前成绩', '目标成绩', '距离']);
        const cur = checkRange(parseClock(p[0], '当前成绩', true), '当前成绩', 5, 3600, ' s');
        const tar = checkRange(parseClock(p[1], '目标成绩', true), '目标成绩', 5, 3600, ' s');
        const dist = checkRange(parseNumberToken(p[2], '距离'), '距离', 50, 1500, ' m');
        const ratio = dist / 50;
        const lengths = Math.round(ratio);
        if (Math.abs(ratio - lengths) > 1e-9) fail('距离必须是 50 m 的整数倍，请检查距离');
        const gap = cur - tar;
        const curPace = cur * 100 / dist, tarPace = tar * 100 / dist;
        if (curPace < 10 || curPace > 600 || tarPace < 10 || tarPace > 600) {
          fail('换算后的 100 m 配速必须在 10 至 600 s 之间，请检查成绩与距离');
        }
        let gapText, tail;
        if (gap > 1e-9) {
          gapText = '需提升 ' + fmt(gap, 2) + ' s（' + fmt(gap / cur * 100, 2) + '%）';
          tail = '每 50 m 需减少 ' + fmt(gap / lengths, 2) + ' s';
        } else if (gap < -1e-9) {
          gapText = '已快于目标 ' + fmt(-gap, 2) + ' s（' + fmt(-gap / cur * 100, 2) + '%）';
          tail = '无需追赶';
        } else {
          gapText = '当前成绩与目标相同';
          tail = '无需调整配速';
        }
        return '当前 ' + fmtClock(cur) + '，目标 ' + fmtClock(tar) + '，' + gapText + '；当前 100 m 配速 ' +
          fmtClock(curPace) + '，目标 ' + fmtClock(tarPace) + '；' + tail;
      }
    });

  // ---------- Node 自测 ----------
  if (tests) {
    let pass = 0, failCount = 0;
    const ok = msg => { pass++; console.log('OK   ' + msg); };
    const bad = msg => { failCount++; console.log('FAIL ' + msg); };
    const byId = {};
    if (tests.length !== 40) bad('工具数量应为 40，实际 ' + tests.length);
    tests.forEach(t => {
      if (!/^running-[a-z0-9-]+$/.test(t.id) || t.cat !== 'life') bad('命名/分类不符合要求：' + t.id + ' / ' + t.cat);
      if (byId[t.id]) bad('重复 id：' + t.id);
      byId[t.id] = t;
      if (!t.title || !t.desc || !t.sample) bad('说明、示例或名称缺失：' + t.id);
      if (!t.keys || t.keys.length !== 1 || t.keys[0] !== '计算' || typeof t.action !== 'function') bad('动作应为唯一的“计算”：' + t.id);
    });

    function run(id, input) {
      const t = byId[id];
      if (!t) throw new Error('未注册：' + id);
      return t.action(input);
    }
    function expect(id, input, expected, label) {
      try {
        const out = run(id, input);
        if (typeof out !== 'string' || !out.trim()) { bad(id + ' 返回空字符串'); return; }
        if (/NaN|Infinity|undefined/.test(out)) { bad(id + ' 输出含无效标记：' + out); return; }
        if (expected instanceof RegExp ? expected.test(out) : out === expected) ok((label || id) + ' → ' + out);
        else bad(id + '(' + input + ') 期望 ' + expected + '，实际 ' + out);
      } catch (e) { bad(id + '(' + input + ') 意外报错：' + e.message); }
    }
    function expectError(id, input, pattern) {
      try {
        const out = run(id, input);
        bad(id + '(' + input + ') 应报错，却返回：' + out);
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        if (!/[\u4e00-\u9fff]/.test(msg)) bad(id + '(' + input + ') 报错不是中文：' + msg);
        else if (pattern && !pattern.test(msg)) bad(id + '(' + input + ') 报错信息不符：' + msg);
        else ok(id + '(' + input + ') 已拦截：' + msg);
      }
    }

    // 每个工具的示例输入及预期结果
    const cases = [
      ['running-split-summary', '5:10,5:05,5:02,5:08,4:58', '总用时 25:23，共 5 段，平均配速 5:04.6/km；最快第 5 段 4:58，最慢第 1 段 5:10'],
      ['running-cumulative-splits', '5:12,10:20,15:25,20:37', '总用时 20:37，共 4 km，平均配速 5:09.25/km；第 1 km 5:12（累计 5:12），第 2 km 5:08（累计 10:20），第 3 km 5:05（累计 15:25），第 4 km 5:12（累计 20:37）'],
      ['running-negative-split', '1:30:00,1:28:30', '总用时 2:58:30；后半程比前半程快 1:30（-1.67%）；类型：负分段（后程加速）'],
      ['running-split-consistency', '5:10,5:05,5:02,5:08,4:58', '平均 5:04.6/km；总体标准差 4.27 s；变异系数 1.4%；最快最慢差 12 s（4:58–5:10）'],
      ['running-pace-band', '5:00,8,5:02,4:58,5:10,5:06,5:01', '达标 4/5 段（80%）；目标区间 4:52–5:08/km；最大偏离 +10 s（第 3 段 5:10）；平均配速 5:03.4/km'],
      ['running-even-plan', '10,50:00', '目标配速 5:00/km；每 400 m 2:00；各公里累计：5:00、10:00、15:00、20:00、25:00、30:00、35:00、40:00、45:00、50:00'],
      ['running-cadence-stride', '180,1.2', '速度 12.96 km/h；配速 4:37.78/km；100 m 用时 27.78 s'],
      ['running-stride-from-splits', '5000,25:00,4500', '速度 12 km/h；步频 180 步/分钟；平均步幅 1.11 m'],
      ['running-checkpoint-cutoff', '1:03:00,2:12:00,3:19:00;1:10:00,2:20:00,3:30:00', '通过 3/3 个打卡点；第 1 点余量 7:00（通过），第 2 点余量 8:00（通过），第 3 点余量 11:00（通过）；最小余量 7:00（第 1 点）'],
      ['running-pace-drift', '10,50:00,10,52:30', '第一段 5:00/km，第二段 5:15/km；漂移 +15 s/km（+5%），第二段较慢；全程平均 5:07.5/km'],
      ['running-cross-country-team', '3,5,8,12,15,20;4,6,9,11,18,22', 'A 队 43 分（3+5+8+12+15），B 队 48 分（4+6+9+11+18）；A 队获胜'],
      ['running-winner-gap', '5:00,5:00,5:00,5:00;5:05,4:58,5:04,5:08', '冠军 20:00，本人 20:15，最终落后 15 s；各段差：+5、-2、+4、+8 s；累计差：+5、+3、+7、+15 s；最大落后在第 4 段（+8 s）'],
      ['running-position-change', '5,4,4,2,1', '名次 5 → 1，提升 4 位；平均名次 3.2，最佳第 5 个打卡点第 1 名，最差第 1 个打卡点第 5 名；单段最大提升 2 位（第 4 个打卡点）'],
      ['running-relay-4x100-loss', '10.90,10.80,10.70,10.60,41.50', '四棒个人用时合计 43.00 s，接力总用时 41.50 s；交接差 -1.50 s（交接收益），平均每次交接 -0.50 s'],
      ['running-lane-stagger', '4,1.22,2', '第 4 道（道宽 1.22 m、2 个弯道）前伸数 22.37 m；测量半径较第 1 道增加 3.56 m'],
      ['running-lap-pace', '5000,400,20:00', '共 12 圈 + 200 m（12.5 圈）；平均每圈 1:36；平均配速 4:00/km'],
      ['running-100m-splits', '1.92,2.96,3.88,4.74,5.55,6.34,7.13,7.94,8.78,9.65', '成绩 9.65 s，平均速度 10.36 m/s（37.31 km/h）；最高速度 12.66 m/s（第 6 段，50–60 m），最低速度 5.21 m/s（第 1 段，0–10 m）；各段速度：5.21、9.62、10.87、11.63、12.35、12.66、12.66、12.35、11.90、11.49 m/s'],
      ['running-combined-track-points', '110h,14.50', '男子十项全能 110 m 栏 14.5 s：911 分'],
      ['running-combined-field-points', 'lj,7.45', '全能田赛 跳远 7.45 m：922 分'],
      ['running-decathlon-total', '10.65,7.30,13.80,2.05,49.50,15.10,43.20,4.60,58.00,4:45', '总分 7944 分；100 m 940、跳远 886、铅球 716、跳高 850、400 m 838、110 m 栏 837、铁饼 730、撑竿跳高 790、标枪 708、1500 m 649'],
      ['running-heptathlon-total', '13.60,1.78,13.20,24.50,6.10,42.50,2:15.00', '总分 5237 分；100 m 栏 1036、跳高 610、铅球 679、200 m 933、跳远 608、标枪 478、800 m 893'],
      ['running-triple-jump-ratio', '5.80,5.30,6.10', '总距离 17.2 m；单足跳 5.8 m（33.72%）、跨步跳 5.3 m（30.81%）、跳跃 6.1 m（35.47%）；占比最大：跳跃，三跳极差 0.8 m'],
      ['running-throw-attempts', '18.20,X,19.05,18.75,X,19.32', '有效 4 投，犯规 2 次；最好成绩 19.32 m（第 6 投），平均 18.83 m，有效成绩极差 1.12 m'],
      ['running-jump-attempts', 'O,X,O,O,X,O', '试跳 6 次：成功 4 次，失败 2 次，成功率 66.67%；最长连续成功 2 次，最长连续失败 1 次'],
      ['running-reaction-times', '0.142,0.128,0.151,0.097', '样本 4 个：平均 0.1295 s，最快 0.097 s，最慢 0.151 s，极差 0.054 s；低于 0.100 s 有 1 个'],
      ['running-swim-pace', '20:00,1500', '100 m 配速 1:20，50 m 配速 0:40；速度 1.25 m/s（4.5 km/h）'],
      ['running-swim-50-splits', '36.20,35.20,34.80,38.30', '总用时 2:24.5（4×50 m，200 m），平均 100 m 配速 1:12.25；最快第 3 段 0:34.8，最慢第 4 段 0:38.3；累计：0:36.2、1:11.4、1:46.2、2:24.5'],
      ['running-swim-cumulative-splits', '0:36.50,1:11.80,1:46.50,2:22.60', '总用时 2:22.6（4×50 m，200 m），平均 100 m 配速 1:11.3；各 50 m 分段：36.50、35.30、34.70、36.10 s；最快第 3 段 34.70 s，最慢第 1 段 36.50 s'],
      ['running-swim-turn-analysis', '2:05.00,3,1.20', '总用时 2:05（125 s）；转身 3 次共 3.6 s，占 2.88%；纯游进 2:01.4（121.4 s），共 4 趟，平均每趟游进 30.35 s'],
      ['running-swim-stroke-rate', '100,1:00,44', '速度 1.67 m/s（6 km/h）；划频 44 次/分钟；划幅 2.27 m/次；每 50 m 用时 0:30'],
      ['running-swim-relay-reaction', '-0.02,0.18,0.21', '3 次接力出发反应时：平均 0.123 s，最快 -0.02 s，最慢 0.21 s；负值 1 个（抢跳判罚情形）'],
      ['running-swim-medley-splits', '27.50,31.20,36.80,29.50', '总用时 2:05（125 s）；蝶泳 0:27.5（100 m 等效 0:55）、仰泳 0:31.2（100 m 等效 1:02.4）、蛙泳 0:36.8（100 m 等效 1:13.6）、自由泳 0:29.5（100 m 等效 0:59）；最快蝶泳，最慢蛙泳，相差 9.3 s'],
      ['running-swim-split-slope', '35.00,35.40,35.90,36.20,36.80,37.30', '共 6 段，总用时 3:36.6，平均 36.1 s/50 m；回归斜率 +0.46 s/50 m（全程拟合变化 +2.29 s），后程掉速；分段用时下降 0 次'],
      ['running-swim-speed-reserve', '27.50,1:57.00', '50 m 最好 0:27.5；200 m 平均每 50 m 0:29.25；速度储备 1.75 s（6.36%）；200 m 最好成绩 1:57'],
      ['running-swim-pool-lengths', '200,50,2:20', '50 m 泳池：200 m 共 4 趟，转身 3 次；总用时 2:20，平均每趟 0:35，100 m 配速 1:10'],
      ['running-swim-points', '47.00,48.50', '基准 0:47，成绩 0:48.5；积分 910 分（1000 × (47 ÷ 48.5)^3 = 910.06，向下取整）'],
      ['running-swim-target-pace', '5:20,400', '400 m 目标 5:20：100 m 配速 1:20，50 m 配速 0:40；每 50 m 累计：0:40、1:20、2:00、2:40、3:20、4:00、4:40、5:20'],
      ['running-swim-halves', '35.20,35.40,35.60,36.00,36.20,36.40,36.80,37.10', '共 8×50 m，总用时 4:48.7；前半程平均 0:35.55/50 m，后半程平均 0:36.63/50 m，后半程慢 1.08 s（+3.02%），正分段（后程掉速）'],
      ['running-swim-relay-check', '12.50,13.20,13.80,12.10,51.60', '四棒合计 51.60 s，官方总用时 51.60 s，差 0.00 s：计时一致（误差不超过 0.01 s）；最快第 4 棒 12.10 s，最慢第 3 棒 13.80 s'],
      ['running-swim-target-gap', '2:05.00,2:00.00,200', '当前 2:05，目标 2:00，需提升 5 s（4%）；当前 100 m 配速 1:02.5，目标 1:00；每 50 m 需减少 1.25 s']
    ];
    cases.forEach(c => expect(c[0], c[1], c[2], '示例 ' + c[0]));

    // 边界、特殊分支与等值情形
    expect('running-split-summary', '300', '总用时 5:00，共 1 段，平均配速 5:00/km；最快第 1 段 5:00，最慢第 1 段 5:00', '单段边界');
    expect('running-cumulative-splits', '5:00', '总用时 5:00，共 1 km，平均配速 5:00/km；第 1 km 5:00（累计 5:00）', '单打卡点');
    expect('running-negative-split', '45:00,45:00', '总用时 1:30:00；两段用时相同（0%）；类型：匀速（前后半程持平）', '前后半程持平');
    expect('running-negative-split', '40:00,42:00', '总用时 1:22:00；后半程比前半程慢 2:00（+5%）；类型：正分段（后程掉速）', '正分段');
    expect('running-split-consistency', '5:00,5:00,5:00', '平均 5:00/km；总体标准差 0 s；变异系数 0%；最快最慢差 0 s（5:00–5:00）', '完全匀速');
    expect('running-pace-band', '5:00,0,5:00,4:59,5:01', '达标 1/3 段（33.33%）；目标区间 5:00–5:00/km；最大偏离 -1 s（第 2 段 4:59）；平均配速 5:00/km', '零容差');
    expect('running-even-plan', '10.5,52:30', '目标配速 5:00/km；每 400 m 2:00；各公里累计：5:00、10:00、15:00、20:00、25:00、30:00、35:00、40:00、45:00、50:00；终点 10.5 km 52:30', '含半公里终点');
    expect('running-cadence-stride', '200,1.5', '速度 18 km/h；配速 3:20/km；100 m 用时 20 s', '高速步频步幅');
    expect('running-stride-from-splits', '400,1:40,300', '速度 14.4 km/h；步频 180 步/分钟；平均步幅 1.33 m', '400 m 反推');
    expect('running-checkpoint-cutoff', '1:05:00,2:15:00;1:00:00,2:20:00', '通过 1/2 个打卡点；第 1 点余量 -5:00（超时），第 2 点余量 5:00（通过）；最小余量 -5:00（第 1 点）', '含超时打卡点');
    expect('running-pace-drift', '10,50:00,5,24:30', '第一段 5:00/km，第二段 4:54/km；漂移 -6 s/km（-2%），第二段较快；全程平均 4:58/km', '第二段更快');
    expect('running-cross-country-team', '1,4,7,10,13,15;2,5,8,9,11,16', 'A 队 35 分（1+4+7+10+13），B 队 35 分（2+5+8+9+11）；同分比较第 6 人：A 队第 15 名，B 队第 16 名，A 队获胜', '同分比较第六人');
    expect('running-cross-country-team', '1,4,7,10,13;2,5,8,9,11', 'A 队 35 分（1+4+7+10+13），B 队 35 分（2+5+8+9+11）；同分且无法比较后续名次，判平局', '同分且无第六人');
    expect('running-winner-gap', '5:00,5:00;4:58,4:59', '冠军 10:00，本人 9:57，最终领先 3 s；各段差：-2、-1 s；累计差：-2、-3 s；全程未落后', '全程领先');
    expect('running-position-change', '3,3,3', '名次 3 → 3，名次不变；平均名次 3，最佳第 1 个打卡点第 3 名，最差第 1 个打卡点第 3 名；无单段名次提升', '名次不变');
    expect('running-relay-4x100-loss', '10.90,10.80,10.70,10.60,43.60', '四棒个人用时合计 43.00 s，接力总用时 43.60 s；交接差 +0.60 s（交接损耗），平均每次交接 +0.20 s', '交接损耗');
    expect('running-lane-stagger', '1,1.22,2', '第 1 道为基准道，前伸数 0 m（道宽 1.22 m，弯道数 2）', '第 1 道');
    expect('running-lane-stagger', '2,1.22,1', '第 2 道（道宽 1.22 m、1 个弯道）前伸数 3.52 m；测量半径较第 1 道增加 1.12 m', '200 m 单弯道');
    expect('running-lap-pace', '10000,400,40:00', '共 25 圈；平均每圈 1:36；平均配速 4:00/km', '整圈数');
    expect('running-100m-splits', '2.00,3.10,4.10,5.00,5.90,6.80,7.70,8.60,9.50,10.40', '成绩 10.4 s，平均速度 9.62 m/s（34.62 km/h）；最高速度 11.11 m/s（第 6 段，50–60 m），最低速度 5 m/s（第 1 段，0–10 m）；各段速度：5.00、9.09、10.00、11.11、11.11、11.11、11.11、11.11、11.11、11.11 m/s', '均匀后程');
    expect('running-combined-track-points', '100m,18.50', '男子十项全能 100 m 18.5 s：0 分（成绩未达计分下限）', '径赛零分');
    expect('running-combined-track-points', '800m,2:15.00', '女子七项全能 800 m 2:15：893 分', '800 m 分秒计时');
    expect('running-combined-field-points', 'lj,2.10', '全能田赛 跳远 2.1 m：0 分（成绩未达计分下限）', '田赛零分');
    expect('running-combined-field-points', 'jt,58', '全能田赛 标枪 58 m：708 分', '标枪得分');
    expect('running-decathlon-total', '10.65,7.30,13.80,2.05,49.50,15.10,43.20,4.60,58.00,285', '总分 7944 分；100 m 940、跳远 886、铅球 716、跳高 850、400 m 838、110 m 栏 837、铁饼 730、撑竿跳高 790、标枪 708、1500 m 649', '1500 m 用秒数');
    expect('running-heptathlon-total', '13.60,1.78,13.20,24.50,6.10,42.50,135', '总分 5237 分；100 m 栏 1036、跳高 610、铅球 679、200 m 933、跳远 608、标枪 478、800 m 893', '800 m 用秒数');
    expect('running-triple-jump-ratio', '6,6,6', '总距离 18 m；单足跳 6 m（33.33%）、跨步跳 6 m（33.33%）、跳跃 6 m（33.33%）；占比最大：单足跳，三跳极差 0 m', '三跳完全相同');
    expect('running-throw-attempts', 'X,X,X,X,X,X', '有效 0 投，犯规 6 次；无有效成绩', '全部犯规');
    expect('running-throw-attempts', '15.00,16.00,17.00,18.00,19.00,20.00', '有效 6 投，犯规 0 次；最好成绩 20 m（第 6 投），平均 17.5 m，有效成绩极差 5 m', '全部有效');
    expect('running-jump-attempts', 'O O O O', '试跳 4 次：成功 4 次，失败 0 次，成功率 100%；最长连续成功 4 次，最长连续失败 0 次', '全部成功');
    expect('running-jump-attempts', 'X,X,X', '试跳 3 次：成功 0 次，失败 3 次，成功率 0%；最长连续成功 0 次，最长连续失败 3 次', '全部失败');
    expect('running-reaction-times', '0.100,0.120', '样本 2 个：平均 0.11 s，最快 0.1 s，最慢 0.12 s，极差 0.02 s；低于 0.100 s 有 0 个', '恰好 0.100 s 不计入');
    expect('running-swim-pace', '1:40,100', '100 m 配速 1:40，50 m 配速 0:50；速度 1 m/s（3.6 km/h）', '100 m 整');
    expect('running-swim-50-splits', '30,31', '总用时 1:01（2×50 m，100 m），平均 100 m 配速 1:01；最快第 1 段 0:30，最慢第 2 段 0:31；累计：0:30、1:01', '两段 50 m');
    expect('running-swim-cumulative-splits', '0:30,1:00', '总用时 1:00（2×50 m，100 m），平均 100 m 配速 1:00；各 50 m 分段：30.00、30.00 s；最快第 1 段 30.00 s，最慢第 1 段 30.00 s', '完全匀速累计');
    expect('running-swim-turn-analysis', '2:00,0,1.5', '总用时 2:00（120 s）；转身 0 次共 0 s，占 0%；纯游进 2:00（120 s），共 1 趟，平均每趟游进 120 s', '零次转身');
    expect('running-swim-stroke-rate', '50,40,20', '速度 1.25 m/s（4.5 km/h）；划频 30 次/分钟；划幅 2.5 m/次；每 50 m 用时 0:40', '50 m 划频');
    expect('running-swim-relay-reaction', '0.16,0.18,0.21', '3 次接力出发反应时：平均 0.183 s，最快 0.16 s，最慢 0.21 s；负值 0 个（无抢跳情形）', '无负值');
    expect('running-swim-medley-splits', '30,30,30,30', '总用时 2:00（120 s）；蝶泳 0:30（100 m 等效 1:00）、仰泳 0:30（100 m 等效 1:00）、蛙泳 0:30（100 m 等效 1:00）、自由泳 0:30（100 m 等效 1:00）；最快蝶泳，最慢蝶泳，相差 0 s', '四姿完全相同');
    expect('running-swim-split-slope', '36,36,36,36', '共 4 段，总用时 2:24，平均 36 s/50 m；回归斜率 0 s/50 m（全程拟合变化 0 s），基本平稳；分段用时下降 0 次', '零斜率');
    expect('running-swim-split-slope', '38,37,36,35', '共 4 段，总用时 2:26，平均 36.5 s/50 m；回归斜率 -1 s/50 m（全程拟合变化 -3 s），后程加速；分段用时下降 3 次', '负斜率');
    expect('running-swim-speed-reserve', '30,2:00', '50 m 最好 0:30；200 m 平均每 50 m 0:30；速度储备 0 s（0%）；200 m 最好成绩 2:00', '速度储备为零');
    expect('running-swim-pool-lengths', '100,25,1:30', '25 m 泳池：100 m 共 4 趟，转身 3 次；总用时 1:30，平均每趟 0:22.5，100 m 配速 1:30', '25 m 泳池');
    expect('running-swim-points', '50,50', '基准 0:50，成绩 0:50；积分 1000 分（1000 × (50 ÷ 50)^3 = 1000.00，向下取整）', '成绩等于基准');
    expect('running-swim-target-pace', '1:00,50', '50 m 目标 1:00：100 m 配速 2:00，50 m 配速 1:00；每 50 m 累计：1:00', '单个 50 m');
    expect('running-swim-halves', '35,35,35,35', '共 4×50 m，总用时 2:20；前半程平均 0:35/50 m，后半程平均 0:35/50 m，后半程与前半程基本持平（0%），前后半程基本持平', '前后半程持平');
    expect('running-swim-relay-check', '12.50,13.20,13.80,12.10,51.80', '四棒合计 51.60 s，官方总用时 51.80 s，差 +0.20 s：计时不一致，请核对分段时间或官方总成绩；最快第 4 棒 12.10 s，最慢第 3 棒 13.80 s', '总用时不一致');
    expect('running-swim-target-gap', '2:00.00,2:03.00,200', '当前 2:00，目标 2:03，已快于目标 3 s（2.5%）；当前 100 m 配速 1:00，目标 1:01.5；无需追赶', '已快于目标');
    expect('running-swim-target-gap', '2:00.00,2:00.00,200', '当前 2:00，目标 2:00，当前成绩与目标相同；当前 100 m 配速 1:00，目标 1:00；无需调整配速', '恰好达标');

    // 校验：空输入、格式、范围、逻辑关系
    const badCases = [
      ['running-split-summary', '', /不能为空/],
      ['running-split-summary', '5:00,,5:10', /不能为空/],
      ['running-split-summary', '5:60', /小于 60/],
      ['running-split-summary', '1:00:60', /小于 60/],
      ['running-split-summary', 'abc', /不是有效时间/],
      ['running-split-summary', '5', /必须在 10 至 21600 s 之间/],
      ['running-cumulative-splits', '5:10,5:05', /严格递增/],
      ['running-negative-split', '0,10:00', /必须在 30 至 43200 s 之间/],
      ['running-negative-split', '10:00', /需要 2 项/],
      ['running-split-consistency', '5:00', /需要 2 至 60 项/],
      ['running-pace-band', '5:00,8,5:00', /需要目标配速、允许偏差及 1 至 60 个/],
      ['running-pace-band', '300,8,5:02,5:00', /格式应为分:秒/],
      ['running-pace-band', '5:00,-1,5:00,5:00', /必须在 0 至 600 s 之间/],
      ['running-even-plan', '10,0:30', /必须在 180 至 259200 s 之间/],
      ['running-even-plan', '100,0:05:00', /必须在 2:00 至 60:00\/km 之间/],
      ['running-cadence-stride', '180,0', /必须在 0.3 至 3 m 之间/],
      ['running-stride-from-splits', '5000,25:00,4.5', /必须是 20 至 100000 步 的整数/],
      ['running-checkpoint-cutoff', '1:05:00,2:15:00;1:00:00', /数量必须相同/],
      ['running-checkpoint-cutoff', '2:00:00,1:10:00;2:10:00,2:20:00', /严格递增/],
      ['running-checkpoint-cutoff', '1:00:00,2:00:00;2:10:00,2:05:00', /关门时间必须随打卡点递增/],
      ['running-pace-drift', '10,50:00,0,25:00', /必须在 0.1 至 200 km 之间/],
      ['running-cross-country-team', '1,2,3,4;5,6,7,8,9', /5 至 7 个/],
      ['running-cross-country-team', '1,4,7,10,13;2,5,8,9,13', /不得重复/],
      ['running-winner-gap', '5:00,5:00;5:00', /分段数量必须相同/],
      ['running-position-change', '5', /需要 2 至 30 个/],
      ['running-position-change', '5,0', /必须是 1 至 999 名 的整数/],
      ['running-relay-4x100-loss', '10.90,10.80,10.70,10.60', /需要 5 项/],
      ['running-relay-4x100-loss', '2,10.80,10.70,10.60,41.50', /必须在 5 至 30 s 之间/],
      ['running-lane-stagger', '9,1.22,2', /必须是 1 至 8 道 的整数/],
      ['running-lane-stagger', '4,1.22,3', /必须是 1 至 2 个 的整数/],
      ['running-lap-pace', '5000,0,20:00', /必须在 200 至 500 m 之间/],
      ['running-100m-splits', '1.92,2.96,3.88,4.74,5.55,6.34,7.13,7.94,8.78', /需要 10 至 10 项/],
      ['running-100m-splits', '1.00,1.00,2.00,3.00,4.00,5.00,6.00,7.00,8.00,9.00', /严格递增/],
      ['running-combined-track-points', 'hurdles,14.50', /项目代码仅支持/],
      ['running-combined-track-points', '110h,50', /必须在 8 至 40 s 之间/],
      ['running-combined-field-points', 'lj,1.0', /必须在 2 至 9.5 m 之间/],
      ['running-decathlon-total', '10.65,7.30', /需要 10 项/],
      ['running-decathlon-total', '10.65,7.30,13.80,2.05,49.50,15.10,43.20,4.60,58.00,4:90', /秒数必须小于 60/],
      ['running-heptathlon-total', '13.60,1.78,13.20,24.50,6.10,42.50', /需要 7 项/],
      ['running-triple-jump-ratio', '5,5,20', /必须在 1 至 12 m 之间/],
      ['running-throw-attempts', '18.20,X,19.05,18.75,X', /正好输入 6 项/],
      ['running-throw-attempts', '18.20,X,19.05,18.75,X,abc', /不是有效数字/],
      ['running-jump-attempts', 'O,X,O,,O', /只能填 O（成功）或 X（失败）/],
      ['running-jump-attempts', '', /请输入试跳结果序列/],
      ['running-reaction-times', '0.120', /需要 2 至 30 个样本/],
      ['running-reaction-times', '0.100,2.5', /必须在 0.001 至 2 s 之间/],
      ['running-swim-pace', '20:00,0', /必须在 10 至 100000 m 之间/],
      ['running-swim-50-splits', '36.20,35.20,5.00', /必须在 10 至 600 s 之间/],
      ['running-swim-cumulative-splits', '0:36.00,0:30.00', /严格递增/],
      ['running-swim-cumulative-splits', '0:36.00,0:39.00', /分段用时必须在 5 至 600 s 之间/],
      ['running-swim-turn-analysis', '2:00,10,20', /转身总用时必须小于总用时/],
      ['running-swim-turn-analysis', '2:00,1.5,1', /必须是 0 至 60 次 的整数/],
      ['running-swim-stroke-rate', '100,60,2', /必须是 5 至 2000 次 的整数/],
      ['running-swim-stroke-rate', '100,1:00,500', /换算划频必须在 5 至 200 次\/分钟之间/],
      ['running-swim-relay-reaction', '-0.02,0.18', /正好输入 3 项/],
      ['running-swim-relay-reaction', '-0.60,0.18,0.21', /必须在 -0.5 至 2 s 之间/],
      ['running-swim-medley-splits', '27.5,31.2,36.8', /需要 4 至 4 项/],
      ['running-swim-split-slope', '35,35.4,35.9', /需要 4 至 40 项/],
      ['running-swim-speed-reserve', '30,1:50', /不能快于 50 m 最好成绩/],
      ['running-swim-pool-lengths', '200,33,2:20', /泳池长度只能为 25 m 或 50 m/],
      ['running-swim-pool-lengths', '210,50,2:20', /必须是泳池长度的整数倍/],
      ['running-swim-points', '47:00', /需要 2 项/],
      ['running-swim-target-pace', '5:20,420', /必须是 50 m 的整数倍/],
      ['running-swim-target-pace', '5:20,0', /必须在 50 至 1500 m 之间/],
      ['running-swim-halves', '35,36,37', /需要 4 至 20 项/],
      ['running-swim-halves', '35,36,37,38,39', /必须为偶数/],
      ['running-swim-relay-check', '12.50,13.20,13.80,12.10', /需要 5 项/],
      ['running-swim-target-gap', '2:05,2:00,210', /必须是 50 m 的整数倍/],
      ['running-swim-target-gap', '2:05,2:00,0', /必须在 50 至 1500 m 之间/]
    ];
    badCases.forEach(c => expectError(c[0], c[1], c[2]));

    // 覆盖完整性：40 个工具均已至少测试一次
    const touched = {};
    cases.forEach(c => { touched[c[0]] = true; });
    tests.forEach(t => { if (!touched[t.id]) bad('工具未在示例用例中覆盖：' + t.id); });

    if (failCount) {
      console.error('自测失败：' + failCount + ' 项失败，' + pass + ' 项通过');
      if (typeof process !== 'undefined') process.exitCode = 1;
    } else {
      console.log('自测通过：' + pass + ' 项断言，' + tests.length + ' 个工具');
    }
  }
})();
