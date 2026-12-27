/* timetable.js —— 40 个铁路 / 航班时刻表文本处理、跨日中转、晚点统计、区间客座率、经停站与里程分析工具（cat=life，id 前缀 timetable-）
 * 自包含 IIFE：沿用 add(id, 分类, 名称, 说明, 示例, {动作: 输入 => 输出}) 注册格式。
 * 全部工具只离线分析用户粘贴的文本，不联网、不查询实时时刻、不读写其它文件，输出仅限文本解析与统计结果。
 * 通用约定：字段用半角竖线 | 分隔；时刻为 24 小时制 HH:MM；空行忽略；非空行最多 2000 行。
 * 跨日规则：到达钟面时刻早于此前出发/到达时刻时自动顺延 1 天；站内停留只支持当日完成。
 * 直接运行 node timetable.js 可执行内置自测。
 */
;(function (root) {
  'use strict';

  const local = {};
  const globalAdd = root && typeof root.add === 'function' ? root.add : null;
  function add(id, cat, name, desc, sample, actions) {
    local[id] = { id, cat, name, desc, sample: String(sample), actions };
    if (globalAdd) globalAdd(id, cat, name, desc, String(sample), actions);
  }

  const MAX_LINES = 2000;
  const MAX_ISSUES = 30;
  const fail = msg => { throw new Error(msg); };
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const trunc = (s, n = 24) => { const t = String(s); return t.length > n ? t.slice(0, n) + '…' : t; };

  /* ================= 通用格式化 ================= */

  function checkFinite(x, label) {
    if (typeof x !== 'number' || !isFinite(x)) fail((label || '计算结果') + '超出可计算范围');
    return x;
  }
  function fmt(x, d = 1) {
    checkFinite(x);
    const v = Number(x.toFixed(d));
    return String(Object.is(v, -0) ? 0 : v);
  }
  function fixed(x, d) {
    checkFinite(x);
    return x.toFixed(d);
  }
  function signed(x, d = 1) {
    checkFinite(x);
    const a = fixed(Math.abs(x), d);
    if (Number(a) === 0) return fixed(0, d);
    return (x > 0 ? '+' : '-') + a;
  }
  function pct(part, total, d = 1) {
    if (!(total > 0)) return fixed(0, d);
    return fixed(part / total * 100, d);
  }
  function fmtClock(m) {
    const r = ((Math.round(m) % 1440) + 1440) % 1440;
    return pad2(Math.floor(r / 60)) + ':' + pad2(r % 60);
  }
  function fmtDur(m) {
    const r = Math.round(m);
    if (r < 60) return r + '分';
    const h = Math.floor(r / 60), mi = r % 60;
    return mi ? h + '小时' + mi + '分' : h + '小时';
  }
  function fmtKm(x) { return fmt(x, 3); }
  function dayTag(d) { return d <= 0 ? '' : d === 1 ? '（次日）' : '（第' + (d + 1) + '日）'; }
  function clockAt(abs) { return fmtClock(abs) + dayTag(Math.floor(abs / 1440)); }
  function seatText(cap, load) {
    return load > cap ? '超员 ' + fmt(load - cap, 1) + ' 人' : '余座 ' + fmt(cap - load, 1) + ' 人';
  }

  /* ================= 通用解析与校验 ================= */

  const NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
  const isDash = t => t === '--' || t === '-' || t === '—';

  function textOf(s, label) {
    if (typeof s !== 'string') fail('请输入' + (label || '') + '文本');
    return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }
  function inputLines(s, label) {
    const raw = textOf(s, label || '内容').split('\n');
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const line = raw[i].trim();
      if (!line) continue;
      if (out.length >= MAX_LINES) fail('非空行数超过上限 ' + MAX_LINES + ' 行，请分批处理');
      out.push({ text: line, no: i + 1 });
    }
    if (!out.length) fail('请输入' + (label || '内容') + '，不能为空');
    return out;
  }
  function pipeFields(line, ctx, n, cols) {
    const f = line.split('|').map(x => x.trim());
    if (f.length !== n) fail(ctx + '应有 ' + n + ' 列（' + cols + '），实际 ' + f.length + ' 列');
    return f;
  }
  function parseClock(raw, label) {
    const s = String(raw == null ? '' : raw).trim();
    const m = s.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) fail(label + '格式无效：' + (s || '（空）') + '（应为 24 小时制 HH:MM）');
    const h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) fail(label + '超出范围：' + s + '（小时 00～23，分钟 00～59）');
    return h * 60 + mi;
  }
  function parseNumber(raw, label, o) {
    o = o || {};
    const s = String(raw == null ? '' : raw).trim();
    if (!s) fail(label + '不能为空');
    if (!NUM_RE.test(s)) fail(label + '不是有效数字：' + trunc(s, 30));
    const v = Number(s);
    if (!isFinite(v)) fail(label + '超出可计算范围：' + trunc(s, 30));
    if (o.int && !Number.isInteger(v)) fail(label + '须为整数：' + s);
    const lo = o.min == null ? -Infinity : o.min, hi = o.max == null ? Infinity : o.max;
    if (v < lo || v > hi) fail(label + '须在 ' + fmt(lo, 6) + '～' + fmt(hi, 6) + ' 之间：' + trunc(s, 30));
    return v;
  }
  function stationName(raw, label, ctx) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) fail(ctx + label + '不能为空');
    if (s.length > 24) fail(ctx + label + '过长（最多 24 个字符）：' + trunc(s));
    if (/[<>]/.test(s)) fail(ctx + label + '不能包含 > 或 <：' + trunc(s));
    return s;
  }
  function entryName(raw, label) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) fail(label + '不能为空');
    if (s.length > 16) fail(label + '过长（最多 16 个字符）：' + trunc(s));
    return s;
  }
  function labelText(raw, label, ctx, max) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) fail(ctx + label + '不能为空');
    if (s.length > max) fail(ctx + label + '过长（最多 ' + max + ' 个字符）：' + trunc(s));
    return s;
  }

  const TRAIN_RE = /^(?:[GDCZTKYLS])?[1-9]\d{0,3}$/;
  const TRAIN_CLASSES = [
    ['G', '高速动车'], ['D', '动车'], ['C', '城际'], ['Z', '直达特快'], ['T', '特快'],
    ['K', '快速'], ['Y', '旅游'], ['L', '临时'], ['S', '市域'], ['', '纯数字普速']
  ];
  function trainNo(raw, ctx) {
    const s = String(raw == null ? '' : raw).trim().toUpperCase();
    if (!TRAIN_RE.test(s)) {
      fail(ctx + '车次号格式无效：' + (String(raw == null ? '' : raw).trim() || '（空）') +
        '（应为 G/D/C/Z/T/K/Y/L/S 前缀或纯数字，后接 1～4 位不以 0 开头的数字）');
    }
    return s;
  }
  const FLIGHT_RE = /^(?=[A-Z0-9]{2}\d{3,4}$)(?=.*[A-Z])[A-Z0-9]{2}\d{3,4}$/;
  function flightNo(raw, ctx) {
    const s = String(raw == null ? '' : raw).trim().toUpperCase();
    if (!FLIGHT_RE.test(s)) {
      fail(ctx + '航班号格式无效：' + (String(raw == null ? '' : raw).trim() || '（空）') +
        '（应为两位含字母的航司代码加 3～4 位数字，如 CA1501、3U8888）');
    }
    return s;
  }
  // 最近分钟差，范围 (-720, 720]：实际 00:08 相对计划 23:50 记为 +18
  function timeDiff(actual, sched) {
    let d = (actual - sched) % 1440;
    if (d <= -720) d += 1440;
    if (d > 720) d -= 1440;
    return d;
  }

  /* ================= 列车时刻表核心 ================= */

  const TRAIN_COLS = '车次|站名|到达|出发|里程km';

  function parseTimeCell(raw, label, ctx) {
    if (isDash(raw)) return null;
    if (!raw) fail(ctx + label + '不能为空（无时刻请填 --）');
    return parseClock(raw, ctx + label);
  }

  function buildTrain(train, rows, label) {
    if (rows.length < 2) fail('第 ' + rows[0].no + ' 行：' + label + ' 仅有 1 条停站记录，至少需要 2 站');
    const n = rows.length;
    const seen = new Map();
    rows.forEach(r => {
      if (seen.has(r.station)) fail('第 ' + r.no + ' 行：' + label + ' 重复停靠 ' + r.station + '（首次出现在第 ' + seen.get(r.station) + ' 行）');
      seen.set(r.station, r.no);
    });
    rows.forEach((r, i) => {
      const ctx = '第 ' + r.no + ' 行：';
      if (i === 0) {
        if (r.arrTok != null && !isDash(r.arrTok)) fail(ctx + label + ' 始发站 ' + r.station + ' 的到达时刻须为 -- 或 -');
        if (r.dep == null) fail(ctx + label + ' 始发站 ' + r.station + ' 缺少出发时刻');
      } else if (i === n - 1) {
        if (r.depTok != null && !isDash(r.depTok)) fail(ctx + label + ' 终到站 ' + r.station + ' 的出发时刻须为 -- 或 -');
        if (r.arr == null) fail(ctx + label + ' 终到站 ' + r.station + ' 缺少到达时刻');
      } else {
        if (r.arr == null) fail(ctx + label + ' 中间站 ' + r.station + ' 缺少到达时刻');
        if (r.dep == null) fail(ctx + label + ' 中间站 ' + r.station + ' 缺少出发时刻');
        if (r.dep < r.arr) fail(ctx + label + ' 在 ' + r.station + ' 的出发 ' + fmtClock(r.dep) + ' 早于到达 ' + fmtClock(r.arr) + '（站内停留不支持跨日）');
        if (r.dep - r.arr > 360) fail(ctx + label + ' 在 ' + r.station + ' 停站 ' + (r.dep - r.arr) + ' 分，超过 360 分上限');
      }
      if (i > 0 && !(r.km > rows[i - 1].km)) {
        fail(ctx + label + ' 在 ' + r.station + ' 的里程 ' + fmtKm(r.km) + ' km 须大于上一站 ' + rows[i - 1].station + ' 的 ' + fmtKm(rows[i - 1].km) + ' km');
      }
    });
    let prevDepAbs = rows[0].dep;
    rows[0].arrAbs = null;
    rows[0].depAbs = prevDepAbs;
    for (let i = 1; i < n; i++) {
      const r = rows[i], ctx = '第 ' + r.no + ' 行：';
      let arrAbs = r.arr;
      while (arrAbs < prevDepAbs) arrAbs += 1440;
      if (arrAbs === prevDepAbs) fail(ctx + label + ' 区间 ' + rows[i - 1].station + '→' + r.station + ' 的运行时分须大于 0');
      if (arrAbs >= 1440 * 8) fail(ctx + label + ' 跨日天数超过 7 天，无法解析');
      r.arrAbs = arrAbs;
      if (i < n - 1) { r.depAbs = arrAbs + (r.dep - r.arr); prevDepAbs = r.depAbs; } else { r.depAbs = null; prevDepAbs = arrAbs; }
    }
    const last = rows[n - 1];
    return {
      train, stops: rows, total: last.arrAbs - rows[0].depAbs,
      km: last.km - rows[0].km, label
    };
  }

  function parseTrainRows(lines) {
    if (!lines.length) fail('请输入列车时刻表，至少 1 行');
    const map = new Map();
    for (const { text, no } of lines) {
      const ctx = '第 ' + no + ' 行：';
      const f = pipeFields(text, ctx, 5, TRAIN_COLS);
      const train = trainNo(f[0], ctx);
      const station = stationName(f[1], '站名', ctx);
      const arr = parseTimeCell(f[2], '到达时刻', ctx);
      const dep = parseTimeCell(f[3], '出发时刻', ctx);
      const km = parseNumber(f[4], ctx + '里程', { min: 0, max: 50000 });
      const row = { train, station, arrTok: f[2], depTok: f[3], arr, dep, km, no };
      if (!map.has(train)) map.set(train, []);
      map.get(train).push(row);
    }
    const out = [];
    for (const [train, rows] of map) out.push(buildTrain(train, rows, '车次 ' + train));
    return out;
  }
  function parseTrainTable(s) { return parseTrainRows(inputLines(s, '列车时刻表')); }

  function parseLegRows(s) {
    const lines = inputLines(s, '单程停站表');
    const rows = lines.map(({ text, no }) => {
      const ctx = '第 ' + no + ' 行：';
      const f = pipeFields(text, ctx, 4, '站名|到达|出发|里程km');
      const station = stationName(f[0], '站名', ctx);
      const arr = parseTimeCell(f[1], '到达时刻', ctx);
      const dep = parseTimeCell(f[2], '出发时刻', ctx);
      const km = parseNumber(f[3], ctx + '里程', { min: 0, max: 50000 });
      return { train: '本车次', station, arrTok: f[1], depTok: f[2], arr, dep, km, no };
    });
    return buildTrain('本车次', rows, '本车次');
  }

  /* ================= 航班时刻表核心 ================= */

  const FLIGHT_COLS = '航班号|出发机场|到达机场|起飞|到达|里程km|座位数';

  function parseFlightRows(lines) {
    if (!lines.length) fail('请输入航班时刻表，至少 1 行');
    const seen = new Map();
    return lines.map(({ text, no }) => {
      const ctx = '第 ' + no + ' 行：';
      const f = pipeFields(text, ctx, 7, FLIGHT_COLS);
      const fn = flightNo(f[0], ctx);
      if (seen.has(fn)) fail(ctx + '航班号 ' + fn + ' 重复（首次出现在第 ' + seen.get(fn) + ' 行）');
      seen.set(fn, no);
      const from = stationName(f[1], '出发机场', ctx);
      const to = stationName(f[2], '到达机场', ctx);
      if (from === to) fail(ctx + '出发机场与到达机场不能相同：' + from);
      const dep = parseClock(f[3], ctx + '起飞时刻');
      const arr = parseClock(f[4], ctx + '到达时刻');
      if (arr === dep) fail(ctx + '到达时刻与起飞时刻相同，无法判断是否跨日：' + fmtClock(dep));
      const overnight = arr < dep;
      const dur = overnight ? arr + 1440 - dep : arr - dep;
      const km = parseNumber(f[5], ctx + '里程', { min: 1, max: 20000 });
      const seats = parseNumber(f[6], ctx + '座位数', { int: true, min: 1, max: 1000 });
      return { no, fn, from, to, dep, arr, overnight, dur, km, seats };
    });
  }
  function parseFlightTable(s) { return parseFlightRows(inputLines(s, '航班时刻表')); }

  /* ================= 一、铁路时刻表文本（10 项） ================= */

  add('timetable-train-parse', 'life', '列车时刻表解析',
    '每行“车次|站名|到达|出发|里程km”组成时刻表：首站到达、末站出发填 --，时刻用 24 小时制 HH:MM，同一车次里程须严格递增；跨日按到发时刻回退自动加 1 天，中间站停留须当日完成且不超过 360 分；仅整理输入文本，不核对真实运行图',
    `G101|北京南|--|08:00|0
G101|济南西|09:22|09:24|406
G101|南京南|11:32|11:36|1023
G101|上海虹桥|12:28|--|1318
D311|上海|--|20:10|0
D311|南京|21:42|21:48|301
D311|北京南|05:30|--|1463`, {
      '计算': s => {
        const trains = parseTrainTable(s);
        const out = [];
        for (const t of trains) {
          const st = t.stops, n = st.length;
          const first = st[0], last = st[n - 1];
          let dwell = 0;
          for (let i = 1; i < n - 1; i++) dwell += st[i].depAbs - st[i].arrAbs;
          out.push(t.train + ' ' + first.station + '→' + last.station + '：' + n + ' 站，' +
            fmtClock(first.depAbs) + ' 开，' + fmtClock(last.arrAbs) + ' 到' + dayTag(Math.floor(last.arrAbs / 1440)) + '，历时 ' + fmtDur(t.total) +
            '（' + t.total + ' 分），里程 ' + fmtKm(t.km) + ' km，平均旅行速度 ' + fmt(t.km / (t.total / 60), 1) +
            ' km/h，停站合计 ' + dwell + ' 分');
          st.forEach((r, i) => {
            let line = '  ' + (i + 1) + '. ' + r.station + '：到达 ' + (r.arrAbs == null ? '--' : clockAt(r.arrAbs)) +
              '，出发 ' + (r.depAbs == null ? '--' : clockAt(r.depAbs)) + '，里程 ' + fmtKm(r.km) + ' km';
            if (i > 0 && i < n - 1) line += '，停 ' + (r.depAbs - r.arrAbs) + ' 分';
            out.push(line);
          });
        }
        return out.join('\n');
      }
    });

  add('timetable-train-od', 'life', '车次区间检索',
    '首行为查询“出发站>到达站”，其后每行“车次|站名|到达|出发|里程km”；按车次分组解析，只列出两站均停靠且出发站在前的车次，按历时升序（并列按车次编码顺序）；跨日自动加天，站内跨日停留、里程不递增会报错；不联网查询实时数据',
    `北京南>上海虹桥
G101|北京南|--|08:00|0
G101|济南西|09:22|09:24|406
G101|南京南|11:32|11:36|1023
G101|上海虹桥|12:28|--|1318
G103|北京南|--|09:00|0
G103|南京南|12:20|12:25|1023
G103|上海虹桥|13:45|--|1318
D311|上海|--|20:10|0
D311|南京|21:42|21:48|301
D311|北京南|05:30|--|1463`, {
      '计算': s => {
        const lines = inputLines(s, '区间查询与列车时刻表');
        const parts = lines[0].text.split('>').map(x => x.trim());
        if (parts.length !== 2 || !parts[0] || !parts[1]) fail('第 ' + lines[0].no + ' 行查询格式无效：' + trunc(lines[0].text, 40) + '（应为“出发站>到达站”）');
        const from = stationName(parts[0], '出发站', '第 ' + lines[0].no + ' 行：');
        const to = stationName(parts[1], '到达站', '第 ' + lines[0].no + ' 行：');
        if (from === to) fail('出发站与到达站不能相同：' + from);
        const trains = parseTrainRows(lines.slice(1));
        const hits = [];
        for (const t of trains) {
          const i = t.stops.findIndex(r => r.station === from);
          const j = t.stops.findIndex(r => r.station === to);
          if (i < 0 || j < 0 || i >= j) continue;
          const o = t.stops[i], d = t.stops[j];
          const elapsed = d.arrAbs - o.depAbs;
          hits.push({ t, o, d, elapsed, day: Math.floor((o.dep + elapsed) / 1440), mid: j - i - 1, km: d.km - o.km });
        }
        if (!hits.length) {
          return '未找到依次停靠 ' + from + '、' + to + ' 的车次（共解析 ' + trains.length + ' 个车次）；反向或只停靠其中一站的车次未计入';
        }
        hits.sort((a, b) => a.elapsed - b.elapsed || cmpStr(a.t.train, b.t.train));
        const out = ['查询 ' + from + '→' + to + '：共 ' + hits.length + ' 个车次依次停靠两站，按历时升序'];
        hits.forEach((h, k) => {
          out.push((k + 1) + '. ' + h.t.train + '：' + from + ' ' + fmtClock(h.o.dep) + ' → ' + to + ' ' +
            fmtClock(h.o.dep + h.elapsed) + dayTag(h.day) + '，历时 ' + fmtDur(h.elapsed) + '（' + h.elapsed +
            ' 分），里程 ' + fmtKm(h.km) + ' km，中途停 ' + h.mid + ' 站');
        });
        return out.join('\n');
      }
    });

  add('timetable-train-legs', 'life', '车次区间运行分析',
    '每行“站名|到达|出发|里程km”，仅输入一个车次的停站表：首行到达填 --，末行出发填 --，中间站到达/出发均须填写且出发不早于到达，里程严格递增；跨日按到达回退自动加天，站内停留不超过 360 分；输出区间均速、停站与全程汇总',
    `北京南|--|08:00|0
济南西|09:22|09:24|406
南京南|11:32|11:36|1023
上海虹桥|12:28|--|1318`, {
      '计算': s => {
        const t = parseLegRows(s);
        const st = t.stops, n = st.length;
        const legs = [], mids = [];
        for (let i = 0; i < n - 1; i++) {
          const a = st[i], b = st[i + 1];
          const dist = b.km - a.km, run = b.arrAbs - a.depAbs, speed = dist / (run / 60);
          legs.push({ from: a.station, to: b.station, dist, run, speed, depAbs: a.depAbs, arrAbs: b.arrAbs });
        }
        for (let i = 1; i < n - 1; i++) {
          mids.push({ station: st[i].station, dwell: st[i].depAbs - st[i].arrAbs });
        }
        const out = legs.map((l, i) => '区间 ' + (i + 1) + '：' + l.from + ' ' + clockAt(l.depAbs) + ' → ' + l.to + ' ' +
          clockAt(l.arrAbs) + '，' + fmtKm(l.dist) + ' km，运行 ' + l.run + ' 分，均速 ' + fmt(l.speed, 1) + ' km/h');
        const runSum = legs.reduce((a, l) => a + l.run, 0);
        const dwellSum = mids.reduce((a, m) => a + m.dwell, 0);
        let fastest = legs[0], slowest = legs[0];
        for (const l of legs) { if (l.speed > fastest.speed) fastest = l; if (l.speed < slowest.speed) slowest = l; }
        const midText = mids.length ? '停站合计 ' + dwellSum + ' 分（' + mids.map(m => m.station + ' ' + m.dwell + ' 分').join('、') + '）' : '停站合计 0 分（无中间停站）';
        out.push('汇总：全程 ' + fmtKm(t.km) + ' km，运行合计 ' + runSum + ' 分，' + midText + '，旅行速度 ' + fmt(t.km / (t.total / 60), 1) + ' km/h');
        out.push('最快区间：' + fastest.from + '→' + fastest.to + '（' + fmt(fastest.speed, 1) + ' km/h）；最慢区间：' + slowest.from + '→' + slowest.to + '（' + fmt(slowest.speed, 1) + ' km/h）');
        if (mids.length) {
          let longest = mids[0];
          for (const m of mids) if (m.dwell > longest.dwell) longest = m;
          out.push('最长停站：' + longest.station + ' ' + longest.dwell + ' 分');
        }
        return out.join('\n');
      }
    });

  add('timetable-station-board', 'life', '车站发车表整理',
    '每行“车次|到达|出发|站台|终到站”：出发须填 HH:MM，始发站到达填 --，车次不可重复；按出发时刻升序整理（并列按车次编码顺序），到达钟面时刻晚于出发时视为前一日到达并标记跨日，停留=出发−到达（跨日加 1 天）；站台按输入文本保留，不校验真实站台',
    `G101|07:50|08:00|3|上海虹桥
G103|08:52|09:00|3A|上海虹桥
K101|--|08:10|1|成都西
D311|23:50|00:10|5|北京南
T109|12:30|12:38|7|西安`, {
      '计算': s => {
        const seen = new Map();
        const rows = inputLines(s, '车站发车表').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 5, '车次|到达|出发|站台|终到站');
          const train = trainNo(f[0], ctx);
          if (seen.has(train)) fail(ctx + '车次 ' + train + ' 重复（首次出现在第 ' + seen.get(train) + ' 行）');
          seen.set(train, no);
          let arr = null;
          if (!isDash(f[1])) { if (!f[1]) fail(ctx + '到达时刻不能为空（始发站请填 --）'); arr = parseClock(f[1], ctx + '到达时刻'); }
          if (!f[2] || isDash(f[2])) fail(ctx + '车次 ' + train + ' 缺少出发时刻');
          const dep = parseClock(f[2], ctx + '出发时刻');
          const platform = labelText(f[3], '站台', ctx, 8);
          const dest = stationName(f[4], '终到站', ctx);
          return { train, arr, dep, platform, dest, no };
        });
        rows.sort((a, b) => a.dep - b.dep || cmpStr(a.train, b.train));
        const out = [];
        let origins = 0, overnight = 0, dwellSum = 0, dwellN = 0;
        rows.forEach((r, i) => {
          let tail;
          if (r.arr == null) { origins++; tail = '始发，无到达时刻'; }
          else {
            const cross = r.dep < r.arr;
            const dwell = cross ? r.dep + 1440 - r.arr : r.dep - r.arr;
            dwellSum += dwell; dwellN++;
            if (cross) overnight++;
            tail = '到达 ' + fmtClock(r.arr) + (cross ? '（前一日）' : '') + '，停 ' + dwell + ' 分' + (cross ? '，跨日' : '');
          }
          out.push((i + 1) + '. ' + fmtClock(r.dep) + ' ' + r.train + ' → ' + r.dest + '，站台 ' + r.platform + '：' + tail);
        });
        const first = rows[0], last = rows[rows.length - 1];
        out.push('汇总：共 ' + rows.length + ' 班，始发 ' + origins + ' 班，跨日到达 ' + overnight + ' 班；' +
          (dwellN ? '非始发班次平均停站 ' + fmt(dwellSum / dwellN, 1) + ' 分（' + dwellN + ' 班）；' : '全部为始发班次；') +
          '最早发车 ' + fmtClock(first.dep) + '（' + first.train + '），最晚发车 ' + fmtClock(last.dep) + '（' + last.train + '）');
        return out.join('\n');
      }
    });

  add('timetable-station-headway', 'life', '车站发车间隔统计',
    '每行“站名|车次|发车时刻”，同一站名可有多班，同一站同一车次不可重复；按站分组并把发车时刻升序排列，统计首末班、平均/最小/最大间隔及间隔不超过 5 分的处数；只有 1 班的站不计算间隔；不推断真实线路方向',
    `南京南|G101|08:00
南京南|G103|08:04
南京南|G105|08:20
南京南|G107|09:10
上海虹桥|G101|12:28`, {
      '计算': s => {
        const seen = new Map(), groups = new Map();
        inputLines(s, '车站发车记录').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 3, '站名|车次|发车时刻');
          const station = stationName(f[0], '站名', ctx);
          const train = trainNo(f[1], ctx);
          const dep = parseClock(f[2], ctx + '发车时刻');
          const key = station + '|' + train;
          if (seen.has(key)) fail(ctx + '同一车站重复记录车次 ' + train + '：' + station + '（首次出现在第 ' + seen.get(key) + ' 行）');
          seen.set(key, no);
          if (!groups.has(station)) groups.set(station, { station, list: [], first: no });
          groups.get(station).list.push({ train, dep, no });
        });
        const stats = [];
        for (const g of groups.values()) {
          g.list.sort((a, b) => a.dep - b.dep || cmpStr(a.train, b.train));
          const n = g.list.length;
          const st = { station: g.station, list: g.list, n, first: g.first };
          if (n >= 2) {
            st.avg = (g.list[n - 1].dep - g.list[0].dep) / (n - 1);
            st.min = null; st.max = null; st.le5 = 0;
            for (let i = 1; i < n; i++) {
              const gap = g.list[i].dep - g.list[i - 1].dep;
              const gpo = { gap, from: g.list[i - 1], to: g.list[i] };
              if (st.min === null || gap < st.min.gap) st.min = gpo;
              if (st.max === null || gap > st.max.gap) st.max = gpo;
              if (gap <= 5) st.le5++;
            }
          }
          stats.push(st);
        }
        const multi = stats.filter(x => x.n >= 2).sort((a, b) => a.min.gap - b.min.gap || cmpStr(a.station, b.station));
        const single = stats.filter(x => x.n === 1).sort((a, b) => cmpStr(a.station, b.station));
        const out = [];
        for (const st of multi) {
          out.push(st.station + '：' + st.n + ' 班，首班 ' + fmtClock(st.list[0].dep) + '（' + st.list[0].train + '），末班 ' +
            fmtClock(st.list[st.n - 1].dep) + '（' + st.list[st.n - 1].train + '），平均间隔 ' + fmt(st.avg, 1) + ' 分，最小间隔 ' +
            st.min.gap + ' 分（' + st.min.from.train + ' ' + fmtClock(st.min.from.dep) + ' → ' + st.min.to.train + ' ' + fmtClock(st.min.to.dep) +
            '），最大间隔 ' + st.max.gap + ' 分（' + st.max.from.train + ' ' + fmtClock(st.max.from.dep) + ' → ' + st.max.to.train + ' ' +
            fmtClock(st.max.to.dep) + '），间隔≤5 分 ' + st.le5 + ' 处');
        }
        for (const st of single) out.push(st.station + '：仅 1 班（' + st.list[0].train + ' ' + fmtClock(st.list[0].dep) + '），无法计算间隔');
        let maxN = 0;
        for (const st of stats) if (st.n > maxN) maxN = st.n;
        const busiest = stats.filter(x => x.n === maxN).map(x => x.station);
        let summary = '汇总：' + stats.length + ' 个车站共 ' + stats.reduce((a, x) => a + x.n, 0) + ' 条发车记录；班次最多 ' +
          (busiest.length === 1 ? busiest[0] + '（' + maxN + ' 班）' : busiest.join('、') + '（各 ' + maxN + ' 班）');
        if (multi.length) {
          const tight = multi[0].min.gap;
          const names = multi.filter(x => x.min.gap === tight).map(x => x.station);
          summary += '；全部车站最小间隔 ' + (names.length === 1 ? names[0] + ' ' + tight + ' 分' : names.join('、') + '（各 ' + tight + ' 分）');
        } else summary += '；各站均只有 1 班，无法比较间隔';
        out.push(summary);
        return out.join('\n');
      }
    });

  add('timetable-train-type', 'life', '车次号分类统计',
    '输入若干车次号，用空格、逗号、顿号或分号分隔；支持 G/D/C/Z/T/K/Y/L/S 前缀或纯数字，数字为 1～4 位且不以 0 开头，大小写不敏感，车次号不可重复；按类型统计数量、占比与编号范围，不推断真实开行状态',
    'G101 G103 D311 K101 K103 T109 Z21 1461 g7', {
      '计算': s => {
        const tokens = textOf(s, '车次号清单').split(/[\s,，、;；]+/).filter(Boolean);
        if (!tokens.length) fail('请输入至少一个车次号');
        if (tokens.length > 5000) fail('车次号数量超过上限 5000 个');
        const seen = new Map();
        const counts = new Map();
        TRAIN_CLASSES.forEach(c => counts.set(c[0], { prefix: c[0], name: c[1], nums: [] }));
        tokens.forEach((tok, idx) => {
          const no = trainNo(tok, '第 ' + (idx + 1) + ' 个车次号：');
          if (seen.has(no)) fail('车次号重复：' + no + '（第 ' + seen.get(no) + ' 个与第 ' + (idx + 1) + ' 个）');
          seen.set(no, idx + 1);
          const m = no.match(/^([A-Z]?)(\d+)$/);
          counts.get(m[1]).nums.push(+m[2]);
        });
        const out = ['共 ' + tokens.length + ' 个车次号'];
        let kinds = 0;
        for (const c of TRAIN_CLASSES) {
          const g = counts.get(c[0]);
          if (!g.nums.length) continue;
          kinds++;
          const mn = Math.min.apply(null, g.nums), mx = Math.max.apply(null, g.nums);
          out[0] += (kinds === 1 ? '，覆盖 ' : '');
          out.push(c[0] === '' ? '纯数字普速：' : c[0] + ' ' + c[1] + '：');
          out[out.length - 1] += g.nums.length + ' 个（' + pct(g.nums.length, tokens.length, 1) + '%），编号 ' + (mn === mx ? String(mn) : mn + '～' + mx);
        }
        out[0] += kinds + ' 类';
        return out.join('\n');
      }
    });

  add('timetable-line-mileage', 'life', '线路里程表校验',
    '每行“站名|里程km”，站名不可重复，里程须为 0～50000 的数字且严格递增；输出各区间里程、距起点累计比例与最长/最短区间；里程视为累计里程表读数，只校验输入表的单调性，不验证线路真实里程',
    `北京南|0
济南西|406
南京南|1023
上海虹桥|1318`, {
      '计算': s => {
        const seen = new Map(), rows = [];
        inputLines(s, '线路里程表').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 2, '站名|里程km');
          const station = stationName(f[0], '站名', ctx);
          if (seen.has(station)) fail(ctx + '站名重复：' + station + '（首次出现在第 ' + seen.get(station) + ' 行）');
          seen.set(station, no);
          const km = parseNumber(f[1], ctx + '里程', { min: 0, max: 50000 });
          if (rows.length && !(km > rows[rows.length - 1].km)) {
            fail(ctx + station + ' 的里程 ' + fmtKm(km) + ' km 须大于上一站 ' + rows[rows.length - 1].station + ' 的 ' + fmtKm(rows[rows.length - 1].km) + ' km');
          }
          rows.push({ station, km, no });
        });
        if (rows.length < 2) fail('里程表至少需要 2 个车站，当前只有 1 站');
        const base = rows[0].km, span = rows[rows.length - 1].km - base;
        const out = [];
        let longest = null, shortest = null;
        rows.forEach((r, i) => {
          if (i === 0) { out.push('1. ' + r.station + '：' + fmtKm(r.km) + ' km（起点）'); return; }
          const prev = rows[i - 1], d = r.km - prev.km;
          out.push((i + 1) + '. ' + r.station + '：' + fmtKm(r.km) + ' km（距起点 ' + fmtKm(r.km - base) + ' km，占全程 ' + pct(r.km - base, span, 1) + '%）');
          const seg = { from: prev.station, to: r.station, km: d };
          if (!longest || d > longest.km) longest = seg;
          if (!shortest || d < shortest.km) shortest = seg;
        });
        out.push('汇总：' + rows.length + ' 站 ' + (rows.length - 1) + ' 个区间，全程 ' + fmtKm(span) + ' km，平均站间距 ' + fmt(span / (rows.length - 1), 1) +
          ' km；最长区间 ' + longest.from + '→' + longest.to + ' ' + fmtKm(longest.km) + ' km，最短区间 ' + shortest.from + '→' + shortest.to + ' ' + fmtKm(shortest.km) + ' km');
        return out.join('\n');
      }
    });

  add('timetable-train-reverse', 'life', '时刻表反向站序重排',
    '每行“车次|站名|到达|出发|里程km”，可含多个车次；按车次解析后把停站顺序倒排、里程从新起点 0 重新累计，时刻以原始发时刻作为新起点出发时刻逐段顺延（反向重排两次可还原原表）；原表须满足首站到达/末站出发为 --、里程严格递增、站内当日短停；输出为可按原格式再次解析的时刻表行加说明行',
    `G101|北京南|--|08:00|0
G101|济南西|09:22|09:24|406
G101|南京南|11:32|11:36|1023
G101|上海虹桥|12:28|--|1318`, {
      '计算': s => {
        const trains = parseTrainTable(s);
        const blocks = [];
        for (const t of trains) {
          const st = t.stops, n = st.length, T = t.total;
          const baseAbs = st[0].depAbs, baseKm = st[0].km, span = st[n - 1].km - baseKm;
          const startClock = st[0].depAbs % 1440;
          const rows = [];
          for (let k = 0; k < n; k++) {
            const o = st[n - 1 - k];
            const km = span - (o.km - baseKm);
            const arr = k === 0 ? null : startClock + (T - (o.depAbs - baseAbs));
            const dep = k === n - 1 ? null : startClock + (T - (o.arrAbs - baseAbs));
            rows.push([t.train, o.station, arr == null ? '--' : fmtClock(arr), dep == null ? '--' : fmtClock(dep), fmtKm(km)].join('|'));
          }
          rows.push('说明：' + t.train + ' 反向重排 ' + n + ' 站，新起点 ' + st[n - 1].station + ' ' + fmtClock(startClock) + ' 开，新终点 ' +
            st[0].station + ' ' + fmtClock(startClock + T) + ' 到，历时 ' + fmtDur(T) + '，里程 ' + fmtKm(span) + ' km');
          blocks.push(rows.join('\n'));
        }
        return blocks.join('\n\n');
      }
    });

  add('timetable-train-lint', 'life', '列车时刻表批量校验',
    '每行“车次|站名|到达|出发|里程km”，批量检查列数、车次号、时刻、里程格式及每车次的始发/终到标记、重复停靠、里程递增、停站时长与区间运行时分；与解析工具不同，发现内容错误时不中断，而是按行号汇总（最多列 30 条），格式有错的车次只做逐行校验',
    `G101|北京南|--|08:00|0
G101|济南西|09:24|09:22|406
G101|上海虹桥|12:28|--|1318
D311|上海|--|20:10|0
D311|南京|21:42|21:48|301
D311|北京南|05:30|05:40|1463
K101|成都|--|10:00|0
K101|西安|08:00|08:10|abc`, {
      '计算': s => {
        const lines = inputLines(s, '待校验的列车时刻表');
        const issues = [], rows = [], tainted = new Set();
        const push = (no, msg) => issues.push({ no, msg });
        for (const { text, no } of lines) {
          const f = text.split('|').map(x => x.trim());
          if (f.length !== 5) { push(no, '应有 5 列（' + TRAIN_COLS + '），实际 ' + f.length + ' 列'); continue; }
          let good = true, train = null, station = null, arr = null, dep = null, km = null;
          const step = fn => { try { return fn(); } catch (e) { push(no, e.message); good = false; return null; } };
          train = step(() => trainNo(f[0], ''));
          station = step(() => stationName(f[1], '站名', ''));
          if (!isDash(f[2])) {
            if (!f[2]) { push(no, '到达时刻为空（无到达时刻请填 --）'); good = false; }
            else arr = step(() => parseClock(f[2], '到达时刻'));
          }
          if (!isDash(f[3])) {
            if (!f[3]) { push(no, '出发时刻为空（无出发时刻请填 --）'); good = false; }
            else dep = step(() => parseClock(f[3], '出发时刻'));
          }
          km = step(() => parseNumber(f[4], '里程', { min: 0, max: 50000 }));
          if (!good) { if (train) tainted.add(train); continue; }
          rows.push({ train, station, arrTok: f[2], depTok: f[3], arr, dep, km, no });
        }
        const map = new Map();
        for (const r of rows) { if (!map.has(r.train)) map.set(r.train, []); map.get(r.train).push(r); }
        const valid = [];
        for (const [train, list] of map) {
          if (tainted.has(train)) continue;
          const label = '车次 ' + train;
          let seqBad = false;
          const issue = (no, msg) => { push(no, msg); seqBad = true; };
          const n = list.length;
          if (n < 2) { issue(list[0].no, label + ' 仅有 ' + n + ' 条停站记录，至少需要 2 站'); continue; }
          const seen = new Map();
          list.forEach(r => {
            if (seen.has(r.station)) issue(r.no, label + ' 重复停靠 ' + r.station + '（首次出现在第 ' + seen.get(r.station) + ' 行）');
            else seen.set(r.station, r.no);
          });
          let prevDepAbs = null;
          list.forEach((r, i) => {
            const arrDash = isDash(r.arrTok), depDash = isDash(r.depTok);
            let okTimes = true;
            if (i === 0) {
              if (!arrDash) issue(r.no, label + ' 始发站 ' + r.station + ' 的到达时刻须为 -- 或 -');
              if (depDash || r.dep == null) { issue(r.no, label + ' 始发站 ' + r.station + ' 缺少出发时刻'); okTimes = false; }
              else prevDepAbs = r.dep;
            } else if (r.arr == null) {
              issue(r.no, label + ' ' + (i === n - 1 ? '终到站 ' : '中间站 ') + r.station + ' 缺少到达时刻');
              if (i === n - 1 && !depDash) issue(r.no, label + ' 终到站 ' + r.station + ' 的出发时刻须为 -- 或 -');
              okTimes = false;
            } else if (i === n - 1) {
              if (!depDash) issue(r.no, label + ' 终到站 ' + r.station + ' 的出发时刻须为 -- 或 -');
            } else {
              if (depDash || r.dep == null) { issue(r.no, label + ' 中间站 ' + r.station + ' 缺少出发时刻'); okTimes = false; }
              else if (r.dep < r.arr) { issue(r.no, label + ' 在 ' + r.station + ' 的出发 ' + fmtClock(r.dep) + ' 早于到达 ' + fmtClock(r.arr) + '（站内停留不支持跨日）'); okTimes = false; }
              else if (r.dep - r.arr > 360) { issue(r.no, label + ' 在 ' + r.station + ' 停站 ' + (r.dep - r.arr) + ' 分，超过 360 分上限'); okTimes = false; }
            }
            if (i > 0 && !(r.km > list[i - 1].km)) {
              issue(r.no, label + ' 在 ' + r.station + ' 的里程 ' + fmtKm(r.km) + ' km 须大于上一站 ' + list[i - 1].station + ' 的 ' + fmtKm(list[i - 1].km) + ' km');
            }
            if (i > 0 && okTimes && r.arr != null && prevDepAbs != null) {
              let arrAbs = r.arr;
              while (arrAbs < prevDepAbs) arrAbs += 1440;
              if (arrAbs === prevDepAbs) { issue(r.no, label + ' 区间 ' + list[i - 1].station + '→' + r.station + ' 的运行时分须大于 0'); prevDepAbs = null; }
              else if (arrAbs >= 1440 * 8) { issue(r.no, label + ' 跨日天数超过 7 天，无法解析'); prevDepAbs = null; }
              else if (i === n - 1) prevDepAbs = arrAbs;
              else {
                if (list[i].dep != null) prevDepAbs = arrAbs + (r.dep - r.arr);
              }
            } else if (i > 0) prevDepAbs = null;
          });
          if (!seqBad) valid.push(train + ' ' + n + ' 站');
        }
        if (!issues.length) {
          return '校验通过：共 ' + lines.length + ' 条记录，' + valid.length + ' 个车次（' + valid.join('、') + '），未发现格式或逻辑错误';
        }
        issues.sort((a, b) => a.no - b.no);
        const out = ['发现 ' + issues.length + ' 处问题（共 ' + lines.length + ' 行' + (tainted.size ? '；' + tainted.size + ' 个车次因存在格式错误行，仅做逐行校验' : '') + '）：'];
        issues.slice(0, MAX_ISSUES).forEach(it => out.push('第 ' + it.no + ' 行：' + it.msg));
        if (issues.length > MAX_ISSUES) out.push('……另有 ' + (issues.length - MAX_ISSUES) + ' 处问题未列出');
        return out.join('\n');
      }
    });

  add('timetable-train-csv', 'life', '列车时刻表转CSV',
    '每行“车次|站名|到达|出发|里程km”，按列车时刻表规则严格校验（首站到达/末站出发为 --、里程严格递增、站内当日短停且不超过 360 分），输出 RFC 4180 CSV：车次,站名,到达,出发,里程km,站序,停站分钟；含逗号或引号的站名自动加引号，首末站停站分钟记为 -；跨日到达/出发只输出钟面时刻，不附日期列',
    `G101|北京南|--|08:00|0
G101|济南西|09:22|09:24|406
G101|上海虹桥|12:28|--|1318
D311|上海|--|20:10|0
D311|南京|21:42|21:48|301
D311|北京南|05:30|--|1463`, {
      '计算': s => {
        const trains = parseTrainTable(s);
        const cell = v => { const t = String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
        const out = ['车次,站名,到达,出发,里程km,站序,停站分钟'];
        for (const t of trains) {
          const st = t.stops, n = st.length;
          st.forEach((r, i) => {
            const arr = r.arrAbs == null ? '--' : fmtClock(r.arrAbs);
            const dep = r.depAbs == null ? '--' : fmtClock(r.depAbs);
            const dwell = i === 0 || i === n - 1 ? '-' : String(r.depAbs - r.arrAbs);
            out.push([t.train, r.station, arr, dep, fmtKm(r.km), String(i + 1), dwell].map(cell).join(','));
          });
        }
        return out.join('\n');
      }
    });

  /* ================= 二、航班时刻表文本（8 项） ================= */

  add('timetable-flight-parse', 'life', '航班时刻表解析',
    '每行“航班号|出发机场|到达机场|起飞|到达|里程km|座位数”：航班号为两位含字母的航司代码加 3～4 位数字（如 CA1501、3U8888），时刻用 HH:MM，到达钟面时刻早于起飞按次日计，二者相同报错；座位数为 1～1000 整数，里程 1～20000 km；不校验机场三字码',
    `CA1501|北京首都|上海虹桥|08:30|10:45|1250|300
MU5101|上海虹桥|北京首都|09:00|11:20|1250|280
HU7603|北京首都|广州白云|22:40|01:55|1888|260
3U8888|成都天府|北京首都|07:15|09:50|1550|240`, {
      '计算': s => {
        const fl = parseFlightTable(s);
        const out = fl.map(f => f.fn + ' ' + f.from + '→' + f.to + '：' + fmtClock(f.dep) + ' 起飞，' + fmtClock(f.arr) +
          ' 到达（' + (f.overnight ? '次日' : '当日') + '），历时 ' + fmtDur(f.dur) + '（' + f.dur + ' 分），' + fmtKm(f.km) +
          ' km，均速 ' + fixed(f.km / (f.dur / 60), 1) + ' km/h，座位 ' + f.seats);
        let km = 0, dur = 0, seats = 0, ov = 0, early = fl[0], late = fl[0];
        for (const f of fl) {
          km += f.km; dur += f.dur; seats += f.seats;
          if (f.overnight) ov++;
          if (f.dep < early.dep) early = f;
          if (f.dep > late.dep) late = f;
        }
        out.push('汇总：' + fl.length + ' 班，跨日 ' + ov + ' 班，日座位合计 ' + seats + '，总里程 ' + fmtKm(km) + ' km，加权均速 ' +
          fixed(km / (dur / 60), 1) + ' km/h，最早起飞 ' + fmtClock(early.dep) + '（' + early.fn + '），最晚起飞 ' + fmtClock(late.dep) + '（' + late.fn + '）');
        return out.join('\n');
      }
    });

  add('timetable-flight-tz', 'life', '跨时区航班飞行时间',
    '每行“航班号|出发机场|到达机场|起飞当地时间|到达当地时间|时区差小时”：时区差=到达地 UTC 偏移−出发地 UTC 偏移，取值 -26～26 且须为 0.25 小时的整数倍（如 -13、5.5、5.75）；按到达当地时刻推算实际飞行时长与到达当地日期偏移，推算为 0 或 24 小时报错；不查询时区数据库',
    `CA981|北京首都|纽约|13:30|14:30|-13
MU587|上海浦东|纽约|11:30|14:25|-13
KE082|纽约|首尔|12:00|16:00|14`, {
      '计算': s => {
        const seen = new Set(), out = [];
        let total = 0, maxF = null, minF = null;
        inputLines(s, '跨时区航班表').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 6, '航班号|出发机场|到达机场|起飞当地时间|到达当地时间|时区差小时');
          const fn = flightNo(f[0], ctx);
          if (seen.has(fn)) fail(ctx + '航班号 ' + fn + ' 重复');
          seen.add(fn);
          const from = stationName(f[1], '出发机场', ctx), to = stationName(f[2], '到达机场', ctx);
          if (from === to) fail(ctx + '出发机场与到达机场不能相同：' + from);
          const dep = parseClock(f[3], ctx + '起飞当地时间');
          const arr = parseClock(f[4], ctx + '到达当地时间');
          const tz = parseNumber(f[5], ctx + '时区差', { min: -26, max: 26 });
          const quarters = tz * 4;
          if (Math.abs(quarters - Math.round(quarters)) > 1e-9) fail(ctx + '时区差须为 0.25 小时的整数倍：' + f[5]);
          const tzMin = Math.round(tz * 60);
          let el = arr - dep - tzMin, k = 0;
          while (el <= 0) { el += 1440; k++; }
          while (el > 1440) { el -= 1440; k--; }
          if (el >= 1440) fail(ctx + '按所填时刻与时区差推算的飞行时长为 0 或 24 小时，请检查时刻与时区差');
          total += el;
          const item = { fn, el };
          if (!maxF || el > maxF.el) maxF = item;
          if (!minF || el < minF.el) minF = item;
          const dayText = k === 0 ? '当地日期不变' : k > 0 ? '当地日期 +' + k + ' 天' : '当地日期 ' + k + ' 天';
          const tzText = tz === 0 ? '两地时区相同' : tz > 0 ? '到达地比出发地快 ' + fmt(tz, 2) + ' 小时' : '到达地比出发地慢 ' + fmt(-tz, 2) + ' 小时';
          out.push(fn + ' ' + from + '→' + to + '：起飞当地 ' + fmtClock(dep) + '，到达当地 ' + fmtClock(arr) + '（' + dayText + '），时区差 ' +
            (tz > 0 ? '+' : '') + fmt(tz, 2) + ' 小时（' + tzText + '），飞行 ' + fmtDur(el) + '（' + el + ' 分）');
        });
        out.push('汇总：' + seen.size + ' 班，飞行合计 ' + total + ' 分，平均 ' + fmtDur(Math.round(total / seen.size)) + '，最长 ' + maxF.fn + ' ' +
          fmtDur(maxF.el) + '，最短 ' + minF.fn + ' ' + fmtDur(minF.el));
        return out.join('\n');
      }
    });

  add('timetable-flight-route', 'life', '航线班次与运力汇总',
    '每行“航班号|出发机场|到达机场|起飞|到达|里程km|座位数”，航班号不可重复，时刻与里程座位规则同航班解析；按“出发机场→到达机场”分组，统计班次数、日座位、首末班、平均历时与航班清单，按班次数降序（并列按航线文字编码顺序）；同一航线里程不一致时在输出中标注',
    `CA1501|北京首都|上海虹桥|08:30|10:45|1250|300
MU5101|上海虹桥|北京首都|09:00|11:20|1250|280
CA1503|北京首都|上海虹桥|14:00|16:15|1250|300
HU7603|北京首都|广州白云|22:40|01:55|1888|260`, {
      '计算': s => {
        const fl = parseFlightTable(s);
        const map = new Map();
        for (const f of fl) {
          const key = f.from + '→' + f.to;
          if (!map.has(key)) map.set(key, { key, list: [], first: map.size });
          map.get(key).list.push(f);
        }
        const groups = Array.from(map.values());
        let totalSeats = 0;
        for (const g of groups) {
          g.list.sort((a, b) => a.dep - b.dep || cmpStr(a.fn, b.fn));
          g.seats = g.list.reduce((a, f) => a + f.seats, 0);
          g.dur = g.list.reduce((a, f) => a + f.dur, 0);
          g.kms = Array.from(new Set(g.list.map(f => f.km))).sort((a, b) => a - b);
          totalSeats += g.seats;
        }
        groups.sort((a, b) => b.list.length - a.list.length || cmpStr(a.key, b.key));
        const out = [];
        for (const g of groups) {
          const n = g.list.length, first = g.list[0], last = g.list[n - 1];
          out.push(g.key + '：' + n + ' 班，日座位 ' + g.seats + '，' +
            (g.kms.length === 1 ? '里程 ' + fmtKm(g.kms[0]) + ' km' : '里程不一致（' + g.kms.map(fmtKm).join('、') + ' km）') +
            '，首班 ' + fmtClock(first.dep) + '（' + first.fn + '），末班 ' + fmtClock(last.dep) + '（' + last.fn + '），平均历时 ' + fmtDur(Math.round(g.dur / n)));
          out.push('  航班：' + g.list.map(f => f.fn + ' ' + fmtClock(f.dep) + '→' + fmtClock(f.arr) + (f.overnight ? '（次日）' : '')).join('，'));
        }
        let maxN = 0;
        for (const g of groups) if (g.list.length > maxN) maxN = g.list.length;
        const top = groups.filter(g => g.list.length === maxN).map(g => g.key);
        out.push('汇总：' + groups.length + ' 条航线，' + fl.length + ' 班，日座位合计 ' + totalSeats + '；班次最多' +
          (top.length === 1 ? '航线 ' + top[0] + '（' + maxN + ' 班）' : '航线 ' + top.length + ' 条并列（各 ' + maxN + ' 班）：' + top.join('、')));
        return out.join('\n');
      }
    });

  add('timetable-flight-window', 'life', '时段航班筛选',
    '首行“开始时刻-结束时刻”（HH:MM，起止不能相同），其后每行“航班号|出发机场|到达机场|起飞|到达|里程km|座位数”；开始≤结束为当日窗口，开始>结束为跨零点窗口，起止时刻均包含；输出命中航班、进入窗口后的分钟数与座位汇总，不推算班期或跨日运营日期',
    `22:00-02:00
CA1501|北京首都|上海虹桥|08:30|10:45|1250|300
HU7603|北京首都|广州白云|22:40|01:55|1888|260
MU5101|上海虹桥|北京首都|23:30|01:40|1250|280
CA1301|北京首都|广州白云|02:00|05:20|1888|300
CA1303|北京首都|广州白云|01:30|04:50|1888|300`, {
      '计算': s => {
        const lines = inputLines(s, '时段与航班时刻表');
        const head = lines[0], hm = head.text.match(/^(\d{1,2}:\d{2})\s*[-–—~至]\s*(\d{1,2}:\d{2})$/);
        if (!hm) fail('第 ' + head.no + ' 行时段格式无效：' + trunc(head.text, 40) + '（应为 HH:MM-HH:MM）');
        const start = parseClock(hm[1], '第 ' + head.no + ' 行时段开始时刻');
        const end = parseClock(hm[2], '第 ' + head.no + ' 行时段结束时刻');
        if (start === end) fail('时段起止时刻不能相同：' + fmtClock(start));
        const flights = parseFlightRows(lines.slice(1));
        const cross = start > end;
        const hits = [];
        flights.forEach((f, idx) => {
          const inside = cross ? (f.dep >= start || f.dep <= end) : (f.dep >= start && f.dep <= end);
          if (!inside) return;
          const offset = cross ? (f.dep - start + 1440) % 1440 : f.dep - start;
          hits.push({ f, offset, idx });
        });
        const label = '时段 ' + fmtClock(start) + '–' + fmtClock(end) + '（' + (cross ? '跨零点，含起止时刻' : '含起止时刻') + '）';
        if (!hits.length) return label + '：没有起飞时刻落在该时段的航班（共检查 ' + flights.length + ' 班）';
        hits.sort((a, b) => a.offset - b.offset || a.idx - b.idx);
        const out = [label + '：命中 ' + hits.length + ' 班'];
        let seats = 0;
        hits.forEach((h, i) => {
          const f = h.f;
          seats += f.seats;
          out.push((i + 1) + '. ' + f.fn + ' ' + f.from + '→' + f.to + '，' + fmtClock(f.dep) + ' 起飞（进入时段后 ' + h.offset + ' 分），' +
            fmtClock(f.arr) + ' 到达（' + (f.overnight ? '次日' : '当日') + '），历时 ' + fmtDur(f.dur) + '，' + f.seats + ' 座');
        });
        out.push('汇总：命中 ' + hits.length + ' 班，座位合计 ' + seats + '，占检查航班 ' + pct(hits.length, flights.length, 1) + '%；时段内首班 ' +
          fmtClock(hits[0].f.dep) + '（' + hits[0].f.fn + '），末班 ' + fmtClock(hits[hits.length - 1].f.dep) + '（' + hits[hits.length - 1].f.fn + '）');
        return out.join('\n');
      }
    });

  add('timetable-flight-next', 'life', '下一班航班查询',
    '首行“当前时刻”（HH:MM），其后每行“航班号|出发机场|到达机场|起飞|到达|里程km|座位数”；把每班起飞时刻视为当前时刻之后最近的一次（钟面早于当前时刻按次日），按等待分钟升序展示前 3 班（含等待 0 分的现在起飞班次，并列按输入顺序），航班号不可重复',
    `10:30
CA1501|北京首都|上海虹桥|08:30|10:45|1250|300
MU5101|上海虹桥|北京首都|10:30|12:50|1250|280
CA1503|北京首都|上海虹桥|14:00|16:15|1250|300
HU7603|北京首都|广州白云|22:40|01:55|1888|260`, {
      '计算': s => {
        const lines = inputLines(s, '当前时刻与航班时刻表');
        const now = parseClock(lines[0].text, '第 ' + lines[0].no + ' 行当前时刻');
        const flights = parseFlightRows(lines.slice(1));
        const items = flights.map((f, idx) => {
          const nextDay = f.dep < now;
          const wait = nextDay ? f.dep + 1440 - now : f.dep - now;
          return { f, wait, nextDay, idx };
        });
        items.sort((a, b) => a.wait - b.wait || a.idx - b.idx);
        const top = items.slice(0, 3);
        const out = ['当前 ' + fmtClock(now) + '，按等待时间升序（' + (items.length > 3 ? '展示前 3 班，共 ' + items.length + ' 班' : '共 ' + items.length + ' 班') + '）：'];
        top.forEach((it, i) => {
          const f = it.f;
          out.push((i + 1) + '. ' + f.fn + ' ' + f.from + '→' + f.to + '：' + fmtClock(f.dep) + ' 起飞（' + (it.nextDay ? '次日' : '当日') +
            (it.wait === 0 ? '，现在起飞' : '') + '），等待 ' + it.wait + ' 分' + (it.wait >= 60 ? '（' + fmtDur(it.wait) + '）' : ''));
        });
        if (items.length > 3) out.push('……其余 ' + (items.length - 3) + ' 班未列出');
        out.push('最近一班：' + items[0].f.fn + '（等待 ' + items[0].wait + ' 分）');
        return out.join('\n');
      }
    });

  add('timetable-flight-legs', 'life', '航班多航段与过站时间',
    '每行“航班号|起点机场|终点机场|起飞|到达”，同一航班号的行须连续且前后航段终点/起点相接；单段到达钟面早于起飞按次日计、二者相同报错，过站时间=下一段起飞−前段到达（下一段起飞钟面早于前段到达时按次日）；输出各段历时、过站时间与全程历时，不推算真实过站保障时长',
    `MU5101|上海虹桥|北京首都|08:00|10:15
MU5101|北京首都|哈尔滨太平|11:00|13:05
CA1301|北京首都|广州白云|09:00|12:20
CZ3101|广州白云|北京首都|14:00|17:10
CZ3101|北京首都|沈阳桃仙|18:00|19:30`, {
      '计算': s => {
        const order = [], map = new Map();
        let lastFn = null;
        inputLines(s, '航班航段表').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 5, '航班号|起点机场|终点机场|起飞|到达');
          const fn = flightNo(f[0], ctx);
          const from = stationName(f[1], '起点机场', ctx), to = stationName(f[2], '终点机场', ctx);
          if (from === to) fail(ctx + '起点机场与终点机场不能相同：' + from);
          const dep = parseClock(f[3], ctx + '起飞时刻');
          const arr = parseClock(f[4], ctx + '到达时刻');
          if (arr === dep) fail(ctx + '航班 ' + fn + ' 的出发与到达时刻相同，无法判断历时');
          if (!map.has(fn)) {
            const g = { fn, legs: [], firstNo: no };
            map.set(fn, g); order.push(g);
          } else if (lastFn !== fn) {
            fail(ctx + '航班号 ' + fn + ' 的航段须连续排列（此前已出现该航班，中间夹有其他航班）');
          }
          lastFn = fn;
          map.get(fn).legs.push({ fn, from, to, dep, arr, dur: arr < dep ? arr + 1440 - dep : arr - dep, no });
        });
        const out = [];
        let totalLegs = 0, totalStops = 0, totalGround = 0, totalDur = 0, longest = null;
        for (const g of order) {
          const legs = g.legs, n = legs.length;
          for (let i = 1; i < n; i++) {
            if (legs[i].from !== legs[i - 1].to) fail('第 ' + legs[i].no + ' 行：航班 ' + g.fn + ' 第 ' + (i + 1) + ' 段起点 ' + legs[i].from + ' 与前段终点 ' + legs[i - 1].to + ' 不衔接');
          }
          const grounds = [];
          let sum = 0;
          for (const l of legs) sum += l.dur;
          for (let i = 1; i < n; i++) {
            const prev = legs[i - 1], cur = legs[i];
            const late = cur.dep < prev.arr;
            const ground = late ? cur.dep + 1440 - prev.arr : cur.dep - prev.arr;
            grounds.push({ at: prev.to, ground, late });
            sum += ground; totalGround += ground; totalStops++;
          }
          totalLegs += n; totalDur += sum;
          const rec = { fn: g.fn, sum };
          if (!longest || sum > longest.sum) longest = rec;
          out.push(g.fn + '：' + (n === 1 ? '1 段直飞，' : n + ' 段，') + legs[0].from + ' ' + fmtClock(legs[0].dep) + ' → ' +
            legs[n - 1].to + ' ' + fmtClock(legs[n - 1].arr) + dayTag(Math.floor((legs[0].dep + sum) / 1440)) + '，总历时 ' + fmtDur(sum) + '（' + sum + ' 分）');
          legs.forEach((l, i) => {
            out.push('  第 ' + (i + 1) + ' 段 ' + l.from + '→' + l.to + '：' + fmtClock(l.dep) + '–' + fmtClock(l.arr) + (l.arr < l.dep ? '（次日）' : '') + '，历时 ' + fmtDur(l.dur));
            if (i < grounds.length) out.push('  过站 ' + grounds[i].at + '：' + grounds[i].ground + ' 分' + (grounds[i].late ? '（至次日）' : ''));
          });
        }
        out.push('汇总：' + order.length + ' 个航班共 ' + totalLegs + ' 段，过站 ' + totalStops + ' 次合计 ' + totalGround + ' 分，平均总历时 ' +
          fmtDur(Math.round(totalDur / order.length)) + '（' + fmt(totalDur / order.length, 1) + ' 分），最长 ' + longest.fn + ' ' + fmtDur(longest.sum));
        return out.join('\n');
      }
    });

  add('timetable-flight-airline', 'life', '航司班次统计',
    '输入若干航班号，用空格、逗号、顿号或分号分隔；航班号为两位含字母的航司代码加 3～4 位数字，大小写不敏感，航班号不可重复；按前两位航司代码统计班次、占比并列出航班号（按数字序号升序），按班次数降序（并列按代码编码顺序）；只识别代码，不翻译航司名称',
    'CA1501 MU5101 CA1503 3U8888 MU587 HU7603 9C8888', {
      '计算': s => {
        const tokens = textOf(s, '航班号清单').split(/[\s,，、;；]+/).filter(Boolean);
        if (!tokens.length) fail('请输入至少一个航班号');
        if (tokens.length > 5000) fail('航班号数量超过上限 5000 个');
        const seen = new Map(), map = new Map();
        tokens.forEach((tok, idx) => {
          const fn = flightNo(tok, '第 ' + (idx + 1) + ' 个航班号：');
          if (seen.has(fn)) fail('航班号重复：' + fn + '（第 ' + seen.get(fn) + ' 个与第 ' + (idx + 1) + ' 个）');
          seen.set(fn, idx + 1);
          const code = fn.slice(0, 2);
          if (!map.has(code)) map.set(code, { code, list: [], first: idx });
          map.get(code).list.push({ fn, num: +fn.slice(2) });
        });
        const groups = Array.from(map.values());
        for (const g of groups) g.list.sort((a, b) => a.num - b.num || cmpStr(a.fn, b.fn));
        groups.sort((a, b) => b.list.length - a.list.length || cmpStr(a.code, b.code));
        const out = ['共 ' + tokens.length + ' 个航班号，涉及 ' + groups.length + ' 家航司代码'];
        for (const g of groups) {
          out.push(g.code + '：' + g.list.length + ' 班（' + pct(g.list.length, tokens.length, 1) + '%）— ' + g.list.map(x => x.fn).join('、'));
        }
        const maxN = groups[0].list.length;
        const top = groups.filter(g => g.list.length === maxN).map(g => g.code);
        out.push('班次最多：' + (top.length === 1 ? top[0] + '（' + maxN + ' 班）' : top.join('、') + '（各 ' + maxN + ' 班）'));
        return out.join('\n');
      }
    });

  add('timetable-flight-stopover', 'life', '航班经停站统计',
    '每行“航班号|出发机场|到达机场|经停机场|起飞|到达”：经停机场填 - 表示直飞，多个经停用逗号或顿号分隔（最多 3 个），经停站不能与起终点相同或在同班重复；航班号不可重复，到达钟面早于起飞按次日计、二者相同报错；统计直飞/经停比例、经停站频次与经停最多航班',
    `CA1501|北京首都|上海虹桥|-|08:30|10:45
MU5101|上海虹桥|成都天府|太原,西安|09:00|14:20
CZ3101|广州白云|北京首都|武汉|14:00|18:30
HU7603|北京首都|广州白云|-|22:40|01:55
CA1503|北京首都|成都天府|太原|08:00|12:40`, {
      '计算': s => {
        const seen = new Map(), flights = [];
        inputLines(s, '航班经停表').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 6, '航班号|出发机场|到达机场|经停机场|起飞|到达');
          const fn = flightNo(f[0], ctx);
          if (seen.has(fn)) fail(ctx + '航班号 ' + fn + ' 重复（首次出现在第 ' + seen.get(fn) + ' 行）');
          seen.set(fn, no);
          const from = stationName(f[1], '出发机场', ctx), to = stationName(f[2], '到达机场', ctx);
          if (from === to) fail(ctx + '出发机场与到达机场不能相同：' + from);
          let stops = [];
          if (!(f[3] === '-' || f[3] === '—' || f[3] === '直飞' || f[3] === '无')) {
            if (!f[3]) fail(ctx + '经停机场不能为空（直飞请填 -）');
            stops = f[3].split(/[,，、]/).map(x => x.trim());
            if (stops.some(x => !x)) fail(ctx + '经停机场存在空项：' + trunc(f[3], 30));
            if (stops.length > 3) fail(ctx + '经停站最多 3 个，当前 ' + stops.length + ' 个');
            const used = new Set();
            stops.forEach(x => stationName(x, '经停机场', ctx));
            for (const x of stops) {
              if (x === from || x === to) fail(ctx + '经停机场 ' + x + ' 不能与出发或到达机场相同');
              if (used.has(x)) fail(ctx + '经停机场重复：' + x);
              used.add(x);
            }
          }
          const dep = parseClock(f[4], ctx + '起飞时刻');
          const arr = parseClock(f[5], ctx + '到达时刻');
          if (arr === dep) fail(ctx + '到达时刻与起飞时刻相同，无法判断是否跨日：' + fmtClock(dep));
          flights.push({ fn, from, to, stops, dep, arr });
        });
        const withStops = flights.filter(f => f.stops.length);
        const nonstop = flights.length - withStops.length;
        const out = ['共 ' + flights.length + ' 班：直飞 ' + nonstop + ' 班（' + pct(nonstop, flights.length, 1) + '%），经停 ' + withStops.length +
          ' 班（' + pct(withStops.length, flights.length, 1) + '%）'];
        if (!withStops.length) { out.push('全部航班均为直飞，无经停站频次可统计'); return out.join('\n'); }
        const dist = new Map();
        for (const f of withStops) dist.set(f.stops.length, (dist.get(f.stops.length) || 0) + 1);
        out.push('经停站数分布：' + Array.from(dist.keys()).sort((a, b) => a - b).map(k => '经停 ' + k + ' 站 ' + dist.get(k) + ' 班').join('；'));
        out.push('经停航班：');
        withStops.forEach((f, i) => out.push('  ' + (i + 1) + '. ' + f.fn + ' ' + f.from + '→' + f.to + '：经停 ' + f.stops.length + ' 站（' + f.stops.join('、') + '）'));
        const freq = new Map();
        for (const f of withStops) {
          for (const st of f.stops) {
            if (!freq.has(st)) freq.set(st, { name: st, fns: [], first: freq.size });
            freq.get(st).fns.push(f.fn);
          }
        }
        const stops = Array.from(freq.values()).sort((a, b) => b.fns.length - a.fns.length || cmpStr(a.name, b.name));
        out.push('经停站频次（按班次降序，并列按站名编码顺序）：');
        for (const st of stops) out.push('  ' + st.name + '：' + st.fns.length + ' 班（' + st.fns.join('、') + '）');
        let most = withStops[0], totalUse = 0;
        for (const f of withStops) { totalUse += f.stops.length; if (f.stops.length > most.stops.length) most = f; }
        out.push('汇总：' + stops.length + ' 个经停站被使用 ' + totalUse + ' 站次；经停最多 ' + most.fn + '（' + most.stops.length + ' 站）');
        return out.join('\n');
      }
    });

  /* ================= 三、跨日中转时间（6 项） ================= */

  add('timetable-transfer-gap', 'life', '跨日换乘间隔',
    '单行“到达时刻|出发时刻|最少换乘分钟”（HH:MM）：出发钟面时刻早于到达按次日计，相等按当日 0 分；最少换乘分钟取 0～720 的整数；输出间隔、余量=间隔−最少换乘及是否满足，只做时刻差值与数值比较，不查询实际运行图',
    '18:40|01:15|45', {
      '计算': s => {
        const lines = inputLines(s, '换乘时刻');
        if (lines.length !== 1) fail('只需一行输入“到达时刻|出发时刻|最少换乘分钟”，实际 ' + lines.length + ' 行');
        const ctx = '第 ' + lines[0].no + ' 行：';
        const f = pipeFields(lines[0].text, ctx, 3, '到达时刻|出发时刻|最少换乘分钟');
        const arr = parseClock(f[0], ctx + '到达时刻');
        const dep = parseClock(f[1], ctx + '出发时刻');
        const min = parseNumber(f[2], ctx + '最少换乘分钟', { int: true, min: 0, max: 720 });
        const cross = dep < arr;
        const gap = cross ? dep + 1440 - arr : dep - arr;
        const margin = gap - min;
        const verdict = margin < 0 ? '不满足（少 ' + (-margin) + ' 分）' : margin === 0 ? '恰好满足' : '满足';
        return '到达 ' + fmtClock(arr) + '，出发 ' + (cross ? '次日 ' : '') + fmtClock(dep) + '（' + (cross ? '跨日' : '当日') + '）；间隔 ' +
          gap + ' 分' + (gap >= 60 ? '（' + fmtDur(gap) + '）' : '') + '，最少换乘 ' + min + ' 分，余量 ' + margin + ' 分：' + verdict;
      }
    });

  add('timetable-transfer-batch', 'life', '批量换乘衔接核对',
    '每行“前序车次|前序到达|后序车次|后序出发|换乘站|最少换乘分钟”：车次为 1～12 位非空文本，时刻用 HH:MM，后序出发钟面早于前序到达按次日计（相等为当日 0 分），最少换乘分钟取 0～720 整数；逐行输出间隔、余量、是否可衔接与跨日标记，并汇总可衔接数量、最小余量与平均间隔；只做时刻数值比较，不推断实际运行情况',
    `G101|11:20|G205|12:05|南京南|40
D311|21:48|K101|22:30|南京|30
T109|12:38|G103|09:00|北京南|60
Z21|08:00|Z22|08:15|西安|20`, {
      '计算': s => {
        const out = [];
        const items = inputLines(s, '换乘方案表').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 6, '前序车次|前序到达|后序车次|后序出发|换乘站|最少换乘分钟');
          const pre = labelText(f[0], '前序车次', ctx, 12), post = labelText(f[2], '后序车次', ctx, 12);
          const arr = parseClock(f[1], ctx + '前序到达时刻');
          const dep = parseClock(f[3], ctx + '后序出发时刻');
          const station = stationName(f[4], '换乘站', ctx);
          const min = parseNumber(f[5], ctx + '最少换乘分钟', { int: true, min: 0, max: 720 });
          const cross = dep < arr;
          const gap = cross ? dep + 1440 - arr : dep - arr;
          const margin = gap - min;
          return { pre, post, station, arr, dep, min, cross, gap, margin, ok: margin >= 0 };
        });
        items.forEach((r, i) => {
          out.push((i + 1) + '. ' + r.pre + '→' + r.post + ' @' + r.station + '：到达 ' + fmtClock(r.arr) + '，出发 ' + (r.cross ? '次日 ' : '') +
            fmtClock(r.dep) + '（' + (r.cross ? '跨日' : '当日') + '），间隔 ' + r.gap + ' 分' + (r.gap >= 60 ? '（' + fmtDur(r.gap) + '）' : '') +
            '，余量 ' + r.margin + ' 分，' + (r.ok ? (r.margin === 0 ? '可衔接（恰好满足）' : '可衔接') : '不可衔接（缺 ' + (-r.margin) + ' 分）'));
        });
        const okN = items.filter(r => r.ok).length, crossN = items.filter(r => r.cross).length;
        let minRec = items[0];
        for (const r of items) if (r.margin < minRec.margin) minRec = r;
        const avgGap = items.reduce((a, r) => a + r.gap, 0) / items.length;
        out.push('汇总：' + items.length + ' 个换乘方案，可衔接 ' + okN + ' 个、不可衔接 ' + (items.length - okN) + ' 个，跨日 ' + crossN +
          ' 个；余量最小 ' + minRec.pre + '→' + minRec.post + ' @' + minRec.station + '（' + minRec.margin + ' 分），平均间隔 ' + fmt(avgGap, 1) + ' 分');
        return out.join('\n');
      }
    });

  add('timetable-transfer-date', 'life', '跨日换乘日期推算',
    '共两行：第一行“YYYY-MM-DD HH:MM”为到达日期时间，第二行“出发时刻|最少换乘分钟”（HH:MM，分钟取 0～720 整数）；取不早于到达时刻的最近一个后程出发日期，输出间隔、跨自然日数与余量；不满足时附次日同时刻的间隔；仅支持 1900～2100 年间的有效日期',
    `2026-12-31 22:40
06:15|90`, {
      '计算': s => {
        const lines = inputLines(s, '到达日期时间与后程时刻');
        if (lines.length !== 2) fail('需要两行输入：第一行“YYYY-MM-DD HH:MM”到达日期时间，第二行“出发时刻|最少换乘分钟”，实际 ' + lines.length + ' 行');
        const ctx1 = '第 ' + lines[0].no + ' 行：';
        const dm = lines[0].text.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})$/);
        if (!dm) fail(ctx1 + '到达日期时间格式无效：' + trunc(lines[0].text, 40) + '（应为 YYYY-MM-DD HH:MM）');
        const y = +dm[1], mo = +dm[2], d = +dm[3];
        if (y < 1900 || y > 2100) fail(ctx1 + '年份须在 1900～2100 之间：' + dm[1]);
        const day0 = Date.UTC(y, mo - 1, d), ck = new Date(day0);
        if (ck.getUTCFullYear() !== y || ck.getUTCMonth() !== mo - 1 || ck.getUTCDate() !== d) fail(ctx1 + '到达日期无效：' + dm[1] + '-' + dm[2] + '-' + dm[3]);
        const arrClock = parseClock(dm[4] + ':' + dm[5], ctx1 + '到达时刻');
        const arrMs = day0 + arrClock * 60000;
        const ctx2 = '第 ' + lines[1].no + ' 行：';
        const f = pipeFields(lines[1].text, ctx2, 2, '出发时刻|最少换乘分钟');
        const depClock = parseClock(f[0], ctx2 + '出发时刻');
        const min = parseNumber(f[1], ctx2 + '最少换乘分钟', { int: true, min: 0, max: 720 });
        const sameDay = day0 + depClock * 60000;
        const k = sameDay < arrMs ? 1 : 0;
        const depMs = sameDay + k * 86400000;
        const gap = Math.round((depMs - arrMs) / 60000);
        const margin = gap - min;
        const dateStr = ms => { const t = new Date(ms); return String(t.getUTCFullYear()).padStart(4, '0') + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()); };
        const prefix = '到达 ' + dateStr(arrMs) + ' ' + fmtClock(arrClock) + '；后程最早出发 ' + dateStr(depMs) + ' ' + fmtClock(depClock) +
          (k > 0 ? '（+' + k + ' 天，跨 ' + k + ' 个自然日）' : '（当日，未跨自然日）') + '，间隔 ' + gap + ' 分' + (gap >= 60 ? '（' + fmtDur(gap) + '）' : '') + '，最少换乘 ' + min + ' 分，余量 ';
        if (margin >= 0) return prefix + margin + ' 分：' + (margin === 0 ? '恰好满足' : '满足');
        const gap2 = gap + 1440, margin2 = margin + 1440;
        return prefix + margin + ' 分：不满足（少 ' + (-margin) + ' 分）；若按次日同一出发时刻，出发 ' + dateStr(depMs + 86400000) + ' ' + fmtClock(depClock) +
          '，间隔 ' + gap2 + ' 分' + (gap2 >= 60 ? '（' + fmtDur(gap2) + '）' : '') + '，余量 ' + margin2 + ' 分：' + (margin2 === 0 ? '恰好满足' : margin2 > 0 ? '满足' : '不满足（少 ' + (-margin2) + ' 分）');
      }
    });

  add('timetable-transfer-multi', 'life', '联程总历时与等待',
    '每行“班次|出发时刻|到达时刻”，按行视为一段联程（至少 2 程）：单程到达钟面早于出发按次日计、二者相同报错；换乘等待=后程出发−前程到达（后程出发钟面早于前程到达时按次日，相等为 0 分）；输出各程历时、各次等待、行程合计与等待占比，不查询实际班次',
    `G101|08:00|10:15
MU5101|11:30|13:45
CA1301|15:00|17:20`, {
      '计算': s => {
        const lines = inputLines(s, '联程时刻表');
        if (lines.length < 2) fail('联程至少需要 2 程，当前只有 ' + lines.length + ' 程');
        const legs = lines.map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 3, '班次|出发时刻|到达时刻');
          const name = labelText(f[0], '班次', ctx, 16);
          const dep = parseClock(f[1], ctx + '出发时刻');
          const arr = parseClock(f[2], ctx + '到达时刻');
          if (arr === dep) fail(ctx + '到达时刻与出发时刻相同，无法判断历时：' + fmtClock(dep));
          const overnight = arr < dep;
          return { name, dep, arr, overnight, dur: overnight ? arr + 1440 - dep : arr - dep };
        });
        const out = [];
        let ride = 0, wait = 0, crossN = 0;
        legs.forEach((l, i) => {
          ride += l.dur;
          out.push('第 ' + (i + 1) + ' 程 ' + l.name + '：' + fmtClock(l.dep) + ' → ' + fmtClock(l.arr) + (l.overnight ? '（次日）' : '') + '，历时 ' + fmtDur(l.dur) + '（' + l.dur + ' 分）');
          if (i > 0) {
            const prev = legs[i - 1];
            const cross = l.dep < prev.arr;
            const gap = cross ? l.dep + 1440 - prev.arr : l.dep - prev.arr;
            wait += gap; if (cross) crossN++;
            out.push('换乘 ' + i + '：到达 ' + fmtClock(prev.arr) + ' → ' + (cross ? '次日 ' : '') + fmtClock(l.dep) + ' 出发，等待 ' + fmtDur(gap) + '（' + gap + ' 分）');
          }
        });
        const total = ride + wait;
        out.push('汇总：' + legs.length + ' 程联程，行程合计 ' + fmtDur(total) + '（' + total + ' 分），其中行程内历时 ' + ride + ' 分、换乘等待 ' + wait +
          ' 分，等待占 ' + pct(wait, total, 1) + '%；跨日换乘 ' + crossN + ' 次');
        return out.join('\n');
      }
    });

  add('timetable-transfer-min', 'life', '最早可衔接班次',
    '首行“到达时刻|最少换乘分钟”（HH:MM，分钟取 0～720 整数），其后每行“班次|出发时刻”；每个班次按到达之后最近的一次出发计算间隔（出发钟面早于到达按次日，相等为 0 分），在间隔≥最少换乘的班次中选间隔最小者，并列取先出现者；没有可选班次时输出说明而不报错',
    `10:15|45
G103|10:40
G105|11:05
G107|11:20
D311|09:50`, {
      '计算': s => {
        const lines = inputLines(s, '到达时刻与候选班次');
        const ctx = '第 ' + lines[0].no + ' 行：';
        const head = pipeFields(lines[0].text, ctx, 2, '到达时刻|最少换乘分钟');
        const arr = parseClock(head[0], ctx + '到达时刻');
        const min = parseNumber(head[1], ctx + '最少换乘分钟', { int: true, min: 0, max: 720 });
        if (lines.length < 2) fail('至少需要 1 行“班次|出发时刻”候选班次');
        const cands = lines.slice(1).map(({ text, no }) => {
          const c = '第 ' + no + ' 行：';
          const f = pipeFields(text, c, 2, '班次|出发时刻');
          const name = labelText(f[0], '班次', c, 16);
          const dep = parseClock(f[1], c + '出发时刻');
          const cross = dep < arr;
          const gap = cross ? dep + 1440 - arr : dep - arr;
          return { name, dep, cross, gap, ok: gap >= min, idx: no };
        });
        const okList = cands.filter(c => c.ok);
        const failList = cands.filter(c => !c.ok);
        let maxC = cands[0];
        for (const c of cands) if (c.gap > maxC.gap) maxC = c;
        if (!okList.length) {
          return '到达 ' + fmtClock(arr) + '，最少换乘 ' + min + ' 分：没有可衔接的班次（共检查 ' + cands.length + ' 班，最大间隔 ' + maxC.gap + ' 分，来自 ' + maxC.name + '）';
        }
        let best = okList[0];
        for (const c of okList) if (c.gap < best.gap) best = c;
        let line = '到达 ' + fmtClock(arr) + '，最少换乘 ' + min + ' 分：最早可衔接 ' + best.name + '（' + (best.cross ? '次日 ' : '') + fmtClock(best.dep) + ' 出发，' +
          (best.cross ? '跨日' : '当日') + '），间隔 ' + best.gap + ' 分' + (best.gap >= 60 ? '（' + fmtDur(best.gap) + '）' : '') + '，余量 ' + (best.gap - min) + ' 分';
        let stats = '检查 ' + cands.length + ' 班：可衔接 ' + okList.length + ' 班，不可衔接 ' + failList.length + ' 班';
        if (failList.length) stats += '（' + failList.map(c => c.name + ' 间隔 ' + c.gap + ' 分').join('、') + '）';
        if (okList.length >= 2) {
          let mx = okList[0];
          for (const c of okList) if (c.gap > mx.gap) mx = c;
          stats += '；可衔接班次中最大间隔 ' + mx.gap + ' 分（' + mx.name + '）';
        }
        return line + '\n' + stats;
      }
    });

  add('timetable-transfer-latest', 'life', '最晚可衔接到达',
    '单行“后程出发时刻|最少换乘分钟”（HH:MM，分钟取 0～720 整数）：用后程出发时刻倒推最晚前序到达时刻，跨零点时标记“前一日”；输出最晚到达时刻、与后程同一或前一自然日及间隔=最少换乘分钟；只做钟面时刻倒推，不推断车次日期',
    '00:30|90', {
      '计算': s => {
        const lines = inputLines(s, '后程出发时刻');
        if (lines.length !== 1) fail('只需一行输入“后程出发时刻|最少换乘分钟”，实际 ' + lines.length + ' 行');
        const ctx = '第 ' + lines[0].no + ' 行：';
        const f = pipeFields(lines[0].text, ctx, 2, '后程出发时刻|最少换乘分钟');
        const dep = parseClock(f[0], ctx + '后程出发时刻');
        const min = parseNumber(f[1], ctx + '最少换乘分钟', { int: true, min: 0, max: 720 });
        const latest = dep - min;
        const prev = latest < 0;
        return '后程 ' + fmtClock(dep) + ' 出发，最少换乘 ' + min + ' 分 → 最晚前序到达 ' + (prev ? '前一日 ' : '') + fmtClock(latest) +
          '（' + (prev ? '前一日到达' : '当日到达') + '，与后程间隔 ' + min + ' 分）';
      }
    });

  /* ================= 四、晚点统计（7 项） ================= */

  function parseDelayArr(s, label) {
    return inputLines(s, label || '到达晚点数据').map(({ text, no }) => {
      const ctx = '第 ' + no + ' 行：';
      const f = pipeFields(text, ctx, 3, '班次|计划到达|实际到达');
      const name = entryName(f[0], ctx + '班次');
      const sched = parseClock(f[1], ctx + '计划到达');
      const actual = parseClock(f[2], ctx + '实际到达');
      return { name, sched, actual, delay: timeDiff(actual, sched), no };
    });
  }

  add('timetable-delay-summary', 'life', '到达晚点汇总',
    '每行“班次|计划到达|实际到达”，时刻用 HH:MM；晚点分钟=实际−计划，按最接近的分钟差折算到 (-720, 720]（如计划 23:50、实际 00:08 记为 +18 分）；早到为负值，统计早到/准点（0～5 分）/晚点（>5 分）班数、正点率（到达晚点≤5 分，含早到）、平均与累计晚点、最大晚点与最大早到；不判断晚点原因或责任',
    `G101|10:45|10:52
G103|11:20|11:18
D311|05:30|05:28
K101|09:00|09:25
T109|12:38|13:10
Z21|23:50|00:08`, {
      '计算': s => {
        const rec = parseDelayArr(s, '到达晚点数据');
        const n = rec.length;
        let early = 0, onTime = 0, late = 0, sum = 0, cumLate = 0, maxD = rec[0], minD = rec[0];
        for (const r of rec) {
          if (r.delay < 0) early++; else if (r.delay <= 5) onTime++; else late++;
          sum += r.delay; if (r.delay > 0) cumLate += r.delay;
          if (r.delay > maxD.delay) maxD = r;
          if (r.delay < minD.delay) minD = r;
        }
        const punctual = n - late;
        const out = [
          '共 ' + n + ' 班：早到 ' + early + ' 班，准点（0～5 分）' + onTime + ' 班，晚点（超过 5 分）' + late + ' 班',
          '正点率 ' + pct(punctual, n, 1) + '%（' + punctual + '/' + n + ' 班到达晚点不超过 5 分，含早到）；平均到达晚点 ' + signed(sum / n, 1) + ' 分；累计晚点 ' + cumLate + ' 分（仅计正值）',
          '最严重晚点：' + (maxD.delay > 0 ? maxD.name + ' ' + signed(maxD.delay, 0) + ' 分' : '无（全部早到或准点）') + '；最大早到：' +
            (minD.delay < 0 ? minD.name + ' ' + signed(minD.delay, 0) + ' 分' : '无')
        ];
        return out.join('\n');
      }
    });

  add('timetable-delay-dist', 'life', '晚点时长分档',
    '每行“班次|计划到达|实际到达”，晚点分钟按最接近分钟差折算到 (-720, 720]（实际 00:08 相对计划 23:50 记为 +18）；固定分为早到(<0)、准点(0～5)、轻度(6～15)、中度(16～30)、较重(31～60)、严重(>60) 六档，输出各档班数、占比、累计占比及晚点率（>5 分）、累计晚点与最大晚点；分档阈值固定，不随输入调整',
    `G101|10:45|10:52
G103|11:20|11:18
D311|05:30|05:28
K101|09:00|09:25
T109|12:38|13:10
Z21|23:50|00:08`, {
      '计算': s => {
        const rec = parseDelayArr(s, '到达晚点分档数据');
        const n = rec.length;
        const buckets = [
          ['早到（<0 分）', d => d < 0],
          ['准点（0～5 分）', d => d >= 0 && d <= 5],
          ['轻度晚点（6～15 分）', d => d > 5 && d <= 15],
          ['中度晚点（16～30 分）', d => d > 15 && d <= 30],
          ['较重晚点（31～60 分）', d => d > 30 && d <= 60],
          ['严重晚点（>60 分）', d => d > 60]
        ];
        const out = ['共 ' + n + ' 班，按到达晚点分档（累计占比按班次）'];
        let cum = 0, late = 0, cumLate = 0, maxD = rec[0];
        for (const r of rec) {
          if (r.delay > 5) late++;
          if (r.delay > 0) cumLate += r.delay;
          if (r.delay > maxD.delay) maxD = r;
        }
        for (const [name, test] of buckets) {
          const c = rec.filter(r => test(r.delay)).length;
          cum += c;
          out.push(name + '：' + c + ' 班，占 ' + pct(c, n, 1) + '%，累计 ' + pct(cum, n, 1) + '%');
        }
        out.push('晚点（>5 分）合计 ' + late + ' 班，晚点率 ' + pct(late, n, 1) + '%；累计晚点 ' + cumLate + ' 分，最大晚点值 ' + signed(maxD.delay === 0 ? 0 : (maxD.delay > 0 ? maxD.delay : 0), 0) +
          ' 分' + (maxD.delay > 0 ? '（' + maxD.name + '）' : maxD.delay < 0 ? '（全部早到）' : ''));
        return out.join('\n');
      }
    });

  add('timetable-delay-cause', 'life', '晚点原因统计',
    '每行“班次|晚点原因|晚点分钟”：班次为 1～16 位非空文本，原因不能为空且不超过 20 字（可含空格，不能含 |），晚点分钟为 0～1440 的整数，同一原因可跨多行累计；按原因分组输出班次数、累计与班均分钟、占比、最长晚点班次，按累计分钟降序（并列按班次降序、原因编码顺序）；不校验原因真实性',
    `G101|信号故障|12
G103|天气|35
D311|天气|8
K101|信号故障|25
T109|天气|42
Z21|车辆故障|18`, {
      '计算': s => {
        const map = new Map();
        let count = 0;
        inputLines(s, '晚点原因记录').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 3, '班次|晚点原因|晚点分钟');
          const name = entryName(f[0], ctx + '班次');
          const cause = labelText(f[1], '晚点原因', ctx, 20);
          const mins = parseNumber(f[2], ctx + '晚点分钟', { int: true, min: 0, max: 1440 });
          count++;
          if (!map.has(cause)) map.set(cause, { cause, count: 0, total: 0, max: { name, mins } });
          const g = map.get(cause);
          g.count++; g.total += mins;
          if (mins > g.max.mins) g.max = { name, mins };
        });
        const groups = Array.from(map.values()).sort((a, b) => b.total - a.total || b.count - a.count || cmpStr(a.cause, b.cause));
        const totalAll = groups.reduce((a, g) => a + g.total, 0);
        const out = groups.map((g, i) => (i + 1) + '. ' + g.cause + '：' + g.count + ' 班，累计 ' + g.total + ' 分（' + pct(g.total, totalAll, 2) + '%），班均 ' +
          fmt(g.total / g.count, 1) + ' 分，最长 ' + g.max.name + ' ' + g.max.mins + ' 分');
        out.push('汇总：' + count + ' 条晚点记录，' + groups.length + ' 类原因，累计 ' + totalAll + ' 分；累计分钟最多 ' + groups[0].cause + '（' + groups[0].total +
          ' 分，' + pct(groups[0].total, totalAll, 2) + '%）');
        return out.join('\n');
      }
    });

  add('timetable-delay-running', 'life', '沿途晚点变化',
    '每行“站名|计划到达|实际到达”，仅输入一个车次沿途各站：站名不可重复，时刻用 HH:MM，晚点分钟=实际−计划并按最接近分钟差折算到 (-720, 720]；逐站输出晚点及较上一站增减，汇总沿途最大晚点、单站最大增加/追回与终到晚点；不推算区间运行图',
    `北京南|08:00|08:00
济南西|09:22|09:29
南京南|11:32|11:45
上海虹桥|12:28|12:36`, {
      '计算': s => {
        const seen = new Map();
        const rec = inputLines(s, '沿途到达数据').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 3, '站名|计划到达|实际到达');
          const station = stationName(f[0], '站名', ctx);
          if (seen.has(station)) fail(ctx + '站名重复：' + station + '（首次出现在第 ' + seen.get(station) + ' 行）');
          seen.set(station, no);
          const sched = parseClock(f[1], ctx + '计划到达');
          const actual = parseClock(f[2], ctx + '实际到达');
          return { station, sched, actual, delay: timeDiff(actual, sched), no };
        });
        const out = [];
        let maxD = rec[0], maxInc = null, maxRec = null;
        rec.forEach((r, i) => {
          if (r.delay > maxD.delay) maxD = r;
          let tail = '';
          if (i > 0) {
            const ch = r.delay - rec[i - 1].delay;
            if (ch > 0) { tail = '（较上站 ' + signed(ch, 0) + ' 分，晚点增加 ' + ch + ' 分）'; if (!maxInc || ch > maxInc.ch) maxInc = { station: r.station, ch }; }
            else if (ch < 0) { tail = '（较上站 ' + signed(ch, 0) + ' 分，追回 ' + (-ch) + ' 分）'; if (!maxRec || -ch > maxRec.ch) maxRec = { station: r.station, ch: -ch }; }
            else tail = '（较上站 0 分，持平）';
          }
          out.push((i + 1) + '. ' + r.station + '：计划 ' + fmtClock(r.sched) + '，实际 ' + fmtClock(r.actual) + '，晚点 ' + signed(r.delay, 0) + ' 分' + tail);
        });
        const last = rec[rec.length - 1];
        out.push('汇总：沿途最大晚点 ' + signed(maxD.delay, 0) + ' 分（' + maxD.station + '）；单站最大增加 ' + (maxInc ? '+' + maxInc.ch + ' 分（' + maxInc.station + '）' : '无') +
          '；单站最大追回 ' + (maxRec ? maxRec.ch + ' 分（' + maxRec.station + '）' : '无') + '；终到晚点 ' + signed(last.delay, 0) + ' 分');
        return out.join('\n');
      }
    });

  add('timetable-delay-recover', 'life', '到发晚点追回统计',
    '每行“班次|计划出发|实际出发|计划到达|实际到达”：出发与到达晚点分别按最接近分钟差折算到 (-720, 720]；追回=出发晚点−到达晚点（正数为追回、负数为扩大、0 为持平），逐班输出并汇总追回/扩大班数、合计与最大值；不计算区间运行时分',
    `G101|08:00|08:06|10:45|10:50
G103|09:00|09:00|11:20|11:14
K101|09:00|09:18|15:30|15:52
T109|12:00|12:05|18:00|18:25
Z21|20:00|20:00|23:50|00:05`, {
      '计算': s => {
        const rec = inputLines(s, '到发晚点数据').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 5, '班次|计划出发|实际出发|计划到达|实际到达');
          const name = entryName(f[0], ctx + '班次');
          const ds = parseClock(f[1], ctx + '计划出发'), da = parseClock(f[2], ctx + '实际出发');
          const as = parseClock(f[3], ctx + '计划到达'), aa = parseClock(f[4], ctx + '实际到达');
          const depDelay = timeDiff(da, ds), arrDelay = timeDiff(aa, as);
          return { name, depDelay, arrDelay, rec: depDelay - arrDelay };
        });
        const out = rec.map((r, i) => (i + 1) + '. ' + r.name + '：出发晚点 ' + signed(r.depDelay, 0) + ' 分，到达晚点 ' + signed(r.arrDelay, 0) + ' 分，' +
          (r.rec > 0 ? '追回 ' + r.rec + ' 分' : r.rec < 0 ? '扩大 ' + (-r.rec) + ' 分' : '持平 0 分'));
        const recN = rec.filter(r => r.rec > 0).length, expN = rec.filter(r => r.rec < 0).length, flatN = rec.length - recN - expN;
        let recSum = 0, expSum = 0, bestRec = null, bestExp = null;
        for (const r of rec) {
          if (r.rec > 0) { recSum += r.rec; if (!bestRec || r.rec > bestRec.rec) bestRec = r; }
          if (r.rec < 0) { expSum += -r.rec; if (!bestExp || -r.rec > -bestExp.rec) bestExp = r; }
        }
        out.push('汇总：' + rec.length + ' 班中追回 ' + recN + ' 班、持平 ' + flatN + ' 班、扩大 ' + expN + ' 班；追回合计 ' + recSum + ' 分，扩大合计 ' + expSum +
          ' 分，净变化 ' + signed(expSum - recSum, 0) + ' 分；追回最多 ' + (bestRec ? bestRec.name + '（' + bestRec.rec + ' 分）' : '无') +
          '，扩大最多 ' + (bestExp ? bestExp.name + '（' + (-bestExp.rec) + ' 分）' : '无'));
        return out.join('\n');
      }
    });

  add('timetable-delay-period', 'life', '晚点时段分布',
    '每行“班次|计划到达|实际到达”，按计划到达小时固定分为凌晨 00–05、早间 06–08、上午 09–11、中午 12–14、下午 15–17、晚间 18–20、夜间 21–23 七档；晚点指晚点分钟超过 5 分（按最接近分钟差折算到 (-720, 720]），输出各档班数、晚点率、平均晚点与单班最大晚点，并汇总晚点班次最多的时段；时段边界固定，不推断晚点原因或责任',
    `G101|06:20|06:32
G103|07:10|07:08
D311|08:00|08:20
K101|10:00|10:05
Z21|10:40|10:46
T109|13:00|13:40
CA1301|19:00|19:10
MU5101|22:10|22:55`, {
      '计算': s => {
        const rec = parseDelayArr(s, '晚点时段数据');
        const defs = [
          ['凌晨 00–05', 0, 5], ['早间 06–08', 6, 8], ['上午 09–11', 9, 11], ['中午 12–14', 12, 14],
          ['下午 15–17', 15, 17], ['晚间 18–20', 18, 20], ['夜间 21–23', 21, 23]
        ];
        const out = ['按计划到达小时分档（晚点指超过 5 分钟）：'];
        let lateAll = 0, maxLateN = -1, maxLabel = '';
        for (const [label, lo, hi] of defs) {
          const list = rec.filter(r => { const h = Math.floor(r.sched / 60); return h >= lo && h <= hi; });
          if (!list.length) { out.push(label + '：0 班'); continue; }
          const lateN = list.filter(r => r.delay > 5).length;
          lateAll += lateN;
          if (lateN > maxLateN) { maxLateN = lateN; maxLabel = label; }
          const avg = list.reduce((a, r) => a + r.delay, 0) / list.length;
          let mx = list[0];
          for (const r of list) if (r.delay > mx.delay) mx = r;
          out.push(label + '：' + list.length + ' 班，晚点 ' + lateN + ' 班，晚点率 ' + pct(lateN, list.length, 1) + '%，平均晚点 ' + signed(avg, 1) + ' 分，单班最大 ' + signed(mx.delay, 0) + ' 分（' + mx.name + '）');
        }
        out.push('汇总：' + rec.length + ' 班，晚点 ' + lateAll + ' 班，晚点率 ' + pct(lateAll, rec.length, 1) + '%；' +
          (maxLateN > 0 ? '晚点班次最多时段 ' + maxLabel + '（' + maxLateN + ' 班）' : '各时段均无晚点班次'));
        return out.join('\n');
      }
    });

  add('timetable-delay-transfer', 'life', '晚点后换乘余量',
    '每行“前序计划到达|前序实际到达|后序出发|最少换乘分钟”（HH:MM，分钟取 0～720 整数）：前序晚点按最接近分钟差折算到 (-720, 720]，实际到达后到后序出发的间隔按最近一次出发计（后序钟面早于实际到达按次日，相等为 0 分）；余量=间隔−最少换乘，输出是否仍可衔接及缺口，只做时刻比较',
    `10:15|10:52|12:00|45
18:40|19:25|20:10|45
23:50|00:08|00:40|30
08:00|08:25|09:00|45`, {
      '计算': s => {
        const items = inputLines(s, '晚点换乘数据').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 4, '前序计划到达|前序实际到达|后序出发|最少换乘分钟');
          const sched = parseClock(f[0], ctx + '前序计划到达');
          const actual = parseClock(f[1], ctx + '前序实际到达');
          const dep = parseClock(f[2], ctx + '后序出发');
          const min = parseNumber(f[3], ctx + '最少换乘分钟', { int: true, min: 0, max: 720 });
          const delay = timeDiff(actual, sched);
          const cross = dep < actual;
          const gap = cross ? dep + 1440 - actual : dep - actual;
          const margin = gap - min;
          return { sched, actual, dep, min, delay, cross, gap, margin };
        });
        const out = items.map((r, i) => (i + 1) + '. 前序计划 ' + fmtClock(r.sched) + '，实际 ' + fmtClock(r.actual) + '，' +
          (r.delay > 0 ? '晚点 ' + signed(r.delay, 0) + ' 分' : r.delay < 0 ? '早点 ' + (-r.delay) + ' 分' : '晚点 0 分') + '；后序 ' +
          (r.cross ? '次日 ' : '') + fmtClock(r.dep) + ' 出发，实际到达后余 ' + r.gap + ' 分，最少换乘 ' + r.min + ' 分，余量 ' + r.margin + ' 分：' +
          (r.margin < 0 ? '已无法衔接（缺口 ' + (-r.margin) + ' 分）' : r.margin === 0 ? '仍可衔接（恰好满足）' : '仍可衔接'));
        const okN = items.filter(r => r.margin >= 0).length;
        let minR = items[0], maxR = items[0], sum = 0;
        items.forEach((r, i) => { r.idx = i + 1; sum += r.margin; if (r.margin < minR.margin) minR = r; if (r.margin > maxR.margin) maxR = r; });
        out.push('汇总：' + items.length + ' 个衔接方案，仍可衔接 ' + okN + ' 个、已无法衔接 ' + (items.length - okN) + ' 个；平均余量 ' + fmt(sum / items.length, 1) +
          ' 分，最小余量 ' + minR.margin + ' 分（第 ' + minR.idx + ' 行），最大余量 ' + maxR.margin + ' 分（第 ' + maxR.idx + ' 行）');
        return out.join('\n');
      }
    });

  /* ================= 五、区间客座率（7 项） ================= */

  function parseCapHead(line, label) {
    const m = line.match(/^定员\s*[=＝:：]\s*(.+)$/);
    if (!m) fail('首行应为“' + label + '”（例如 定员=300），实际：' + trunc(line, 30));
    return m[1].trim();
  }

  add('timetable-load-od', 'life', '区间客座率明细',
    '首行“定员=座位数”，第二行用 > 连接有序站名（至少 2 站、不重复、最多 100 站），其后每行“上车站>下车站|人数”；上车站须位于下车站之前，同一 OD 不可重复，人数为 0～10000 整数；按 OD 客流叠加计算各区间载客、客座率、余座/超员与区间平均客座率；不按里程或时间加权',
    `定员=300
北京南>济南西>南京南>上海虹桥
北京南>上海虹桥|120
北京南>南京南|60
济南西>上海虹桥|90
南京南>上海虹桥|30`, {
      '计算': s => {
        const lines = inputLines(s, '定员、站序与 OD 客流');
        if (lines.length < 3) fail('至少需要 3 行输入：定员、站序、OD 客流各至少 1 行');
        const cap = parseNumber(parseCapHead(lines[0].text, '定员=座位数'), '首行定员', { int: true, min: 1, max: 2000 });
        const ctx = '第 ' + lines[1].no + ' 行：';
        const stations = lines[1].text.split('>').map(x => stationName(x, '站名', ctx));
        if (stations.length < 2) fail(ctx + '站序至少需要 2 个车站，用 > 连接');
        if (stations.length > 100) fail(ctx + '站序最多 100 个车站');
        const idx = new Map();
        stations.forEach((st, i) => { if (idx.has(st)) fail(ctx + '站序中站名重复：' + st); idx.set(st, i); });
        const loads = new Array(stations.length - 1).fill(0);
        const odSeen = new Set();
        let totalPax = 0, flowN = 0;
        for (const { text, no } of lines.slice(2)) {
          const c = '第 ' + no + ' 行：';
          const f = pipeFields(text, c, 2, '上车站>下车站|人数');
          const pair = f[0].split('>').map(x => x.trim());
          if (pair.length !== 2 || !pair[0] || !pair[1]) fail(c + 'OD 格式无效：' + trunc(f[0], 30) + '（应为“上车站>下车站”）');
          const i = idx.has(pair[0]) ? idx.get(pair[0]) : fail(c + '站序中不存在上车站：' + pair[0]);
          const j = idx.has(pair[1]) ? idx.get(pair[1]) : fail(c + '站序中不存在下车站：' + pair[1]);
          if (i === j) fail(c + '上车站与下车站不能相同：' + pair[0]);
          if (i > j) fail(c + '上车站 ' + pair[0] + ' 须位于下车站 ' + pair[1] + ' 之前（按第二行站序）');
          const key = i + '>' + j;
          if (odSeen.has(key)) fail(c + 'OD 记录重复：' + pair[0] + '→' + pair[1]);
          odSeen.add(key);
          const pax = parseNumber(f[1], c + '人数', { int: true, min: 0, max: 10000 });
          totalPax += pax; flowN++;
          for (let k = i; k < j; k++) loads[k] += pax;
        }
        const out = ['定员 ' + cap + ' 人，' + loads.length + ' 个区间，' + flowN + ' 条 OD 客流（合计 ' + totalPax + ' 人）'];
        let maxI = 0, minI = 0, over = 0;
        loads.forEach((load, i) => {
          if (load > loads[maxI]) maxI = i;
          if (load < loads[minI]) minI = i;
          if (load > cap) over++;
          out.push((i + 1) + '. ' + stations[i] + '→' + stations[i + 1] + '：载客 ' + load + ' 人，客座率 ' + pct(load, cap, 1) + '%，' + seatText(cap, load));
        });
        const avg = loads.reduce((a, x) => a + x, 0) / loads.length;
        out.push('汇总：最高区间 ' + stations[maxI] + '→' + stations[maxI + 1] + ' ' + pct(loads[maxI], cap, 1) + '%；最低区间 ' + stations[minI] + '→' + stations[minI + 1] + ' ' +
          pct(loads[minI], cap, 1) + '%；全程平均客座率 ' + pct(avg, cap, 1) + '%（各区间载客均值 ' + fmt(avg, 1) + ' 人 / 定员 ' + cap + '）；超 100% 区间 ' + over + ' 个');
        return out.join('\n');
      }
    });

  add('timetable-load-pkm', 'life', '客座率里程加权',
    '每行“区间|里程km|定员|载客”：里程取 0.1～3000 km 的数字，定员为 1～2000 的整数，载客为 0～100000 的整数（可超过定员）；计算各区间人公里、座公里与客座率，再以 Σ人公里 / Σ座公里 得到里程加权客座率；区间名称可重复，按行统计，不区分席别',
    `北京南→济南西|406|300|180
济南西→南京南|617|300|270
南京南→上海虹桥|295|300|240`, {
      '计算': s => {
        const rows = inputLines(s, '区间里程与载客数据').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 4, '区间|里程km|定员|载客');
          const seg = labelText(f[0], '区间', ctx, 40);
          const km = parseNumber(f[1], ctx + '里程', { min: 0.1, max: 3000 });
          const cap = parseNumber(f[2], ctx + '定员', { int: true, min: 1, max: 2000 });
          const pax = parseNumber(f[3], ctx + '载客', { int: true, min: 0, max: 100000 });
          return { seg, km, cap, pax, rate: pax / cap * 100, pkm: km * pax, skm: km * cap };
        });
        let kmAll = 0, pkmAll = 0, skmAll = 0, hi = rows[0], lo = rows[0];
        const out = rows.map((r, i) => {
          kmAll += r.km; pkmAll += r.pkm; skmAll += r.skm;
          if (r.rate > hi.rate) hi = r;
          if (r.rate < lo.rate) lo = r;
          return (i + 1) + '. ' + r.seg + '：' + fmtKm(r.km) + ' km，载客 ' + r.pax + ' 人，客座率 ' + fixed(r.rate, 2) + '%，人公里 ' + fmt(r.pkm, 2) + '，座公里 ' + fmt(r.skm, 2);
        });
        out.push('汇总：里程 ' + fmtKm(kmAll) + ' km，人公里 ' + fmt(pkmAll, 2) + '，座公里 ' + fmt(skmAll, 2) + '，里程加权客座率 ' + fixed(pkmAll / skmAll * 100, 2) +
          '%；最高区间 ' + hi.seg + ' ' + fixed(hi.rate, 2) + '%，最低区间 ' + lo.seg + ' ' + fixed(lo.rate, 2) + '%');
        return out.join('\n');
      }
    });

  add('timetable-load-train', 'life', '车次客座率对比',
    '每行“车次|区间|定员|载客”：车次为 1～16 位非空文本，区间为 1～40 位非空文本，定员为 1～2000 的整数，载客为 0～100000 的整数；按车次分组计算各区段客座率、车次平均客座率（Σ载客/Σ定员）、最高/最低区段与超 100% 区段数，并按平均客座率降序排名（并列按车次编码顺序）；同车次区间名可重复，不按里程加权',
    `G101|北京南→济南西|300|180
G101|济南西→南京南|300|270
G101|南京南→上海虹桥|300|240
G103|北京南→南京南|280|196
G103|南京南→上海虹桥|280|252
D311|上海→南京|250|150`, {
      '计算': s => {
        const map = new Map();
        inputLines(s, '车次区间载客数据').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 4, '车次|区间|定员|载客');
          const train = entryName(f[0], ctx + '车次');
          const seg = labelText(f[1], '区间', ctx, 40);
          const cap = parseNumber(f[2], ctx + '定员', { int: true, min: 1, max: 2000 });
          const pax = parseNumber(f[3], ctx + '载客', { int: true, min: 0, max: 100000 });
          if (!map.has(train)) map.set(train, { train, segs: [], sumPax: 0, sumCap: 0, over: 0 });
          const g = map.get(train);
          g.segs.push({ seg, cap, pax, rate: pax / cap * 100 });
          g.sumPax += pax; g.sumCap += cap; if (pax > cap) g.over++;
        });
        const groups = Array.from(map.values()).map(g => {
          let hi = g.segs[0], lo = g.segs[0];
          for (const sg of g.segs) { if (sg.rate > hi.rate) hi = sg; if (sg.rate < lo.rate) lo = sg; }
          g.hi = hi; g.lo = lo; g.avg = g.sumPax / g.sumCap * 100;
          return g;
        }).sort((a, b) => b.avg - a.avg || cmpStr(a.train, b.train));
        const out = groups.map((g, i) => (i + 1) + '. ' + g.train + '：' + g.segs.length + ' 个区间，平均客座率 ' + fixed(g.avg, 1) + '%（Σ载客 ' + g.sumPax + ' / Σ定员 ' + g.sumCap +
          '），最高 ' + g.hi.seg + ' ' + fixed(g.hi.rate, 1) + '%，最低 ' + g.lo.seg + ' ' + fixed(g.lo.rate, 1) + '%，超 100% 区间 ' + g.over + ' 个');
        const allPax = groups.reduce((a, g) => a + g.sumPax, 0), allCap = groups.reduce((a, g) => a + g.sumCap, 0);
        out.push('汇总：' + groups.length + ' 个车次，平均客座率最高 ' + groups[0].train + '（' + fixed(groups[0].avg, 1) + '%），最低 ' + groups[groups.length - 1].train + '（' +
          fixed(groups[groups.length - 1].avg, 1) + '%）；全部区间整体加权平均 ' + fixed(allPax / allCap * 100, 1) + '%（Σ载客 ' + allPax + ' / Σ定员 ' + allCap + '）');
        return out.join('\n');
      }
    });

  add('timetable-load-direction', 'life', '上下行客座率对比',
    '每行“区段|上行定员|上行载客|下行定员|下行载客”：区段为 1～40 位非空文本，定员为 1～2000 的整数，载客为 0～100000 的整数；逐段计算上下行客座率、差值（上行−下行，单位百分点）与较高方向，并按 Σ载客/Σ定员 汇总上下行加权客座率与段数；不推断实际上下行方向定义',
    `北京南→济南西|300|180|300|150
济南西→南京南|300|270|300|240
南京南→上海虹桥|300|240|300|210`, {
      '计算': s => {
        const rows = inputLines(s, '上下行客座数据').map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 5, '区段|上行定员|上行载客|下行定员|下行载客');
          const seg = labelText(f[0], '区段', ctx, 40);
          const uc = parseNumber(f[1], ctx + '上行定员', { int: true, min: 1, max: 2000 });
          const up = parseNumber(f[2], ctx + '上行载客', { int: true, min: 0, max: 100000 });
          const dc = parseNumber(f[3], ctx + '下行定员', { int: true, min: 1, max: 2000 });
          const dn = parseNumber(f[4], ctx + '下行载客', { int: true, min: 0, max: 100000 });
          const ur = up / uc * 100, dr = dn / dc * 100;
          return { seg, uc, up, dc, dn, ur, dr, diff: ur - dr };
        });
        const eps = 1e-9;
        let upPax = 0, upCap = 0, dnPax = 0, dnCap = 0, upN = 0, dnN = 0, flatN = 0;
        const out = rows.map((r, i) => {
          upPax += r.up; upCap += r.uc; dnPax += r.dn; dnCap += r.dc;
          if (r.diff > eps) upN++; else if (r.diff < -eps) dnN++; else flatN++;
          return (i + 1) + '. ' + r.seg + '：上行 ' + r.up + '/' + r.uc + ' = ' + fixed(r.ur, 1) + '%，下行 ' + r.dn + '/' + r.dc + ' = ' + fixed(r.dr, 1) + '%，差值 ' +
            signed(r.diff, 1) + ' 个百分点（' + (r.diff > eps ? '上行更高' : r.diff < -eps ? '下行更高' : '上下行持平') + '）';
        });
        const upRate = upPax / upCap * 100, dnRate = dnPax / dnCap * 100, diffAll = upRate - dnRate;
        out.push('汇总：' + rows.length + ' 个区段，上行加权客座率 ' + fixed(upRate, 2) + '%（Σ上行载客 ' + upPax + ' / Σ上行定员 ' + upCap + '），下行加权客座率 ' +
          fixed(dnRate, 2) + '%（Σ下行载客 ' + dnPax + ' / Σ下行定员 ' + dnCap + '），差值 ' + signed(diffAll, 2) + ' 个百分点（' +
          (diffAll > eps ? '上行更高' : diffAll < -eps ? '下行更高' : '上下行持平') + '）；上行更高 ' + upN + ' 段、下行更高 ' + dnN + ' 段、持平 ' + flatN + ' 段');
        return out.join('\n');
      }
    });

  add('timetable-load-resize', 'life', '定员调整前后客座率',
    '首行“原定员|新定员”（1～2000 的整数且二者不同），其后每行“区间|载客”（载客为 0～100000 的整数）；比较每个区间在原定员与新定员下的客座率、变化百分点与余座/超员，并汇总加权客座率与超 100% 区间数；只做定员替换测算，不含票务规则',
    `300|350
北京南→济南西|180
济南西→南京南|270
南京南→上海虹桥|240`, {
      '计算': s => {
        const lines = inputLines(s, '定员调整与区间载客数据');
        if (lines.length < 2) fail('至少需要 2 行输入：首行“原定员|新定员”，其后至少 1 行“区间|载客”');
        const ctx0 = '第 ' + lines[0].no + ' 行：';
        const hf = lines[0].text.split('|').map(x => x.trim());
        if (hf.length !== 2) fail(ctx0 + '首行应有 2 列（原定员|新定员），实际 ' + hf.length + ' 列');
        const oldCap = parseNumber(hf[0], ctx0 + '原定员', { int: true, min: 1, max: 2000 });
        const newCap = parseNumber(hf[1], ctx0 + '新定员', { int: true, min: 1, max: 2000 });
        if (oldCap === newCap) fail('新定员与原定员相同（' + oldCap + ' 人），无法比较');
        const rows = lines.slice(1).map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 2, '区间|载客');
          const seg = labelText(f[0], '区间', ctx, 40);
          const pax = parseNumber(f[1], ctx + '载客', { int: true, min: 0, max: 100000 });
          const o = pax / oldCap * 100, n = pax / newCap * 100;
          return { seg, pax, o, n, ch: n - o };
        });
        const deltaCap = newCap - oldCap;
        const out = ['原定员 ' + oldCap + ' 人 → 新定员 ' + newCap + ' 人（' + signed(deltaCap, 0) + ' 人）'];
        let up = 0, down = 0, flat = 0, overOld = 0, overNew = 0, oldPax = 0, oldSumCap = 0, newSumCap = 0;
        rows.forEach((r, i) => {
          oldPax += r.pax; oldSumCap += oldCap; newSumCap += newCap;
          if (r.pax > oldCap) overOld++;
          if (r.pax > newCap) overNew++;
          if (r.ch > 1e-12) up++; else if (r.ch < -1e-12) down++; else flat++;
          out.push((i + 1) + '. ' + r.seg + '：载客 ' + r.pax + ' 人，客座率 ' + fixed(r.o, 2) + '% → ' + fixed(r.n, 2) + '%，变化 ' + signed(r.ch, 2) +
            ' 个百分点，' + seatText(oldCap, r.pax) + ' → ' + seatText(newCap, r.pax));
        });
        const wo = oldPax / oldSumCap * 100, wn = oldPax / newSumCap * 100, wd = wn - wo;
        out.push('汇总：' + rows.length + ' 个区间，加权客座率 ' + fixed(wo, 2) + '% → ' + fixed(wn, 2) + '%（Σ载客 ' + oldPax + ' 人 / Σ新定员 ' + newSumCap + ' 人），' +
          (wd > 1e-12 ? '上升 ' + fmt(wd, 2) : wd < -1e-12 ? '下降 ' + fmt(-wd, 2) : '持平 0') + ' 个百分点；客座率上升 ' + up + ' 段、下降 ' + down + ' 段、持平 ' + flat +
          ' 段；超 100% 区间 ' + overOld + ' → ' + overNew + ' 段');
        return out.join('\n');
      }
    });

  add('timetable-load-flow', 'life', '上下车人数推算区间载客',
    '首行“定员=座位数”，其后每行“站名|上客|下客”（至少 2 站，站名不重复，人数为 0～5000 的整数）：始发站下客须为 0、终到站上客须为 0，任一站下客不得超过到站前车上人数，终到后车上须为 0；逐站推算发车后车上人数与区间客座率、余座/超员及最高/最低客座率区间；不区分座席',
    `定员=300
北京南|120|0
济南西|60|20
南京南|90|70
上海虹桥|0|180`, {
      '计算': s => {
        const lines = inputLines(s, '定员与上下车人数');
        if (lines.length < 3) fail('至少需要 3 行输入：定员行加至少 2 个车站');
        const cap = parseNumber(parseCapHead(lines[0].text, '定员=座位数'), '首行定员', { int: true, min: 1, max: 2000 });
        const seen = new Map();
        const stops = lines.slice(1).map(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 3, '站名|上客|下客');
          const station = stationName(f[0], '站名', ctx);
          if (seen.has(station)) fail(ctx + '站名重复：' + station + '（首次出现在第 ' + seen.get(station) + ' 行）');
          seen.set(station, no);
          const board = parseNumber(f[1], ctx + '上客人数', { int: true, min: 0, max: 5000 });
          const alight = parseNumber(f[2], ctx + '下客人数', { int: true, min: 0, max: 5000 });
          return { station, board, alight, no };
        });
        if (stops.length < 2) fail('至少需要 2 个车站');
        const out = ['定员 ' + cap + ' 人，' + stops.length + ' 站 ' + (stops.length - 1) + ' 个区间'];
        let onboard = 0;
        const segs = [];
        stops.forEach((st, i) => {
          const ctx = '第 ' + st.no + ' 行：';
          if (i === 0 && st.alight > 0) fail(ctx + '始发站 ' + st.station + ' 的下客人数须为 0，当前 ' + st.alight);
          if (i === stops.length - 1 && st.board > 0) fail(ctx + '终到站 ' + st.station + ' 的上客人数须为 0，当前 ' + st.board);
          if (st.alight > onboard) fail(ctx + st.station + ' 下客 ' + st.alight + ' 人超过到站前车上 ' + onboard + ' 人');
          const afterAlight = onboard - st.alight, afterBoard = afterAlight + st.board;
          if (i === stops.length - 1) {
            if (afterBoard !== 0) fail(ctx + '终到后车上仍有 ' + afterBoard + ' 人，上下车人数不平衡');
            out.push((i + 1) + '. ' + st.station + '：上客 ' + st.board + ' 人，下客 ' + st.alight + ' 人，到站后车上 0 人');
          } else {
            out.push((i + 1) + '. ' + st.station + '：上客 ' + st.board + ' 人，下客 ' + st.alight + ' 人，发车后车上 ' + afterBoard + ' 人');
            const next = stops[i + 1];
            out.push('   区间 ' + st.station + '→' + next.station + '：载客 ' + afterBoard + ' 人，客座率 ' + pct(afterBoard, cap, 1) + '%，' + seatText(cap, afterBoard));
            segs.push({ from: st.station, to: next.station, load: afterBoard, rate: afterBoard / cap * 100 });
          }
          onboard = afterBoard;
        });
        let hi = segs[0], lo = segs[0], over = 0, sum = 0;
        for (const sg of segs) { if (sg.load > hi.load) hi = sg; if (sg.load < lo.load) lo = sg; if (sg.load > cap) over++; sum += sg.load; }
        const avgLoad = sum / segs.length;
        out.push('汇总：最高区间 ' + hi.from + '→' + hi.to + ' ' + pct(hi.load, cap, 1) + '%（' + hi.load + ' 人）；最低区间 ' + lo.from + '→' + lo.to + ' ' +
          pct(lo.load, cap, 1) + '%（' + lo.load + ' 人）；平均区间客座率 ' + pct(avgLoad, cap, 1) + '%（区间均载 ' + fmt(avgLoad, 1) + ' 人 / 定员 ' + cap + ' 人）；超 100% 区间 ' + over + ' 个');
        return out.join('\n');
      }
    });

  add('timetable-load-class', 'life', '席别客座率汇总',
    '每行“车次或记录名|席别|定员|售票”：记录名为 1～16 位非空文本，席别为 1～16 位非空文本，定员为 1～5000 的整数，售票为 0～20000 的整数（可超过定员）；按席别分组汇总定员、售票、客座率、占全部定员/售票的比例及超 100% 记录数，按客座率降序（并列按定员降序、席别编码顺序）；不校验席别名称',
    `G101|商务座|20|16
G101|一等座|60|52
G101|二等座|380|331
G103|商务座|20|20
G103|一等座|60|48
G103|二等座|380|300`, {
      '计算': s => {
        const map = new Map();
        let count = 0, totalCap = 0, totalSold = 0;
        inputLines(s, '席别定员与售票数据').forEach(({ text, no }) => {
          const ctx = '第 ' + no + ' 行：';
          const f = pipeFields(text, ctx, 4, '车次或记录名|席别|定员|售票');
          entryName(f[0], ctx + '记录名');
          const cls = labelText(f[1], '席别', ctx, 16);
          const cap = parseNumber(f[2], ctx + '定员', { int: true, min: 1, max: 5000 });
          const sold = parseNumber(f[3], ctx + '售票', { int: true, min: 0, max: 20000 });
          count++; totalCap += cap; totalSold += sold;
          if (!map.has(cls)) map.set(cls, { name: cls, cap: 0, sold: 0, over: 0 });
          const g = map.get(cls);
          g.cap += cap; g.sold += sold; if (sold > cap) g.over++;
        });
        const groups = Array.from(map.values()).map(g => { g.rate = g.sold / g.cap * 100; return g; })
          .sort((a, b) => b.rate - a.rate || b.cap - a.cap || cmpStr(a.name, b.name));
        const out = ['共 ' + count + ' 条记录，' + groups.length + ' 种席别，定员合计 ' + totalCap + ' 座，售票合计 ' + totalSold + ' 座，总客座率 ' + fixed(totalSold / totalCap * 100, 2) + '%'];
        groups.forEach((g, i) => {
          out.push((i + 1) + '. ' + g.name + '：定员 ' + g.cap + ' 座（占 ' + fixed(g.cap / totalCap * 100, 2) + '%），售票 ' + g.sold + ' 座（占 ' +
            fixed(totalSold ? g.sold / totalSold * 100 : 0, 2) + '%），客座率 ' + fixed(g.rate, 2) + '%，超 100% 记录 ' + g.over + ' 条');
        });
        out.push('汇总：客座率最高席别 ' + groups[0].name + '（' + fixed(groups[0].rate, 2) + '%），最低席别 ' + groups[groups.length - 1].name + '（' + fixed(groups[groups.length - 1].rate, 2) + '%）');
        return out.join('\n');
      }
    });

  /* ================= 六、经停站与里程分析（3 项） ================= */

  add('timetable-stop-rank', 'life', '经停站停靠频次统计',
    '每行“车次|站名|到达|出发|里程km”，须满足列车时刻表规则（首站到达/末站出发为 --、里程严格递增、站内当日短停且不超过 360 分）；按站名汇总停靠班次数、始发/终到/途经班次数，以及途经停靠的平均与最长停站（标注车次），按停靠班次数降序、首次出现顺序排列；始发终到不计停站时长',
    `G101|北京南|--|08:00|0
G101|济南西|09:22|09:24|406
G101|南京南|11:32|11:36|1023
G101|上海虹桥|12:28|--|1318
G103|北京南|--|09:00|0
G103|南京南|12:20|12:25|1023
G103|上海虹桥|13:45|--|1318
D311|上海|--|20:10|0
D311|南京|21:42|21:49|301
D311|北京南|05:30|--|1463`, {
      '计算': s => {
        const trains = parseTrainTable(s);
        const map = new Map();
        let records = 0;
        for (const t of trains) {
          const st = t.stops, n = st.length;
          st.forEach((r, i) => {
            records++;
            if (!map.has(r.station)) map.set(r.station, { station: r.station, count: 0, origin: 0, terminal: 0, through: 0, dwellSum: 0, max: null, first: map.size });
            const g = map.get(r.station);
            g.count++;
            if (i === 0) g.origin++;
            else if (i === n - 1) g.terminal++;
            else {
              const d = r.depAbs - r.arrAbs;
              g.through++; g.dwellSum += d;
              if (!g.max || d > g.max.dwell) g.max = { dwell: d, train: t.train };
            }
          });
        }
        const groups = Array.from(map.values()).sort((a, b) => b.count - a.count || a.first - b.first);
        const out = ['共 ' + groups.length + ' 个车站，' + records + ' 条停靠记录，' + trains.length + ' 个车次'];
        groups.forEach((g, i) => {
          const dwellText = g.through
            ? '途经平均停站 ' + fixed(g.dwellSum / g.through, 1) + ' 分，最长 ' + g.max.dwell + ' 分（' + g.max.train + '）'
            : '无途经停靠，不计停站';
          out.push((i + 1) + '. ' + g.station + '：停靠 ' + g.count + ' 班（始发 ' + g.origin + '、终到 ' + g.terminal + '、途经 ' + g.through + '），' + dwellText);
        });
        const maxN = groups[0].count;
        const top = groups.filter(g => g.count === maxN).map(g => g.station);
        let viaN = 0, viaDwell = 0;
        for (const g of groups) { viaN += g.through; viaDwell += g.dwellSum; }
        out.push('汇总：停靠班次最多 ' + (top.length === 1 ? top[0] + '（' + maxN + ' 班）' : top.join('、') + '（各 ' + maxN + ' 班）') + '；途经停靠共 ' + viaN + ' 站次' +
          (viaN ? '，平均停站 ' + fmt(viaDwell / viaN, 1) + ' 分' : ''));
        return out.join('\n');
      }
    });

  function parseMileageRows(lines) {
    if (!lines.length) fail('请输入里程表，至少 2 行“站名|里程km”');
    const seen = new Map(), rows = [];
    for (const { text, no } of lines) {
      const ctx = '第 ' + no + ' 行：';
      const f = pipeFields(text, ctx, 2, '站名|里程km');
      const station = stationName(f[0], '站名', ctx);
      if (seen.has(station)) fail(ctx + '站名重复：' + station + '（首次出现在第 ' + seen.get(station) + ' 行）');
      seen.set(station, no);
      const km = parseNumber(f[1], ctx + '里程', { min: 0, max: 50000 });
      if (rows.length && !(km > rows[rows.length - 1].km)) {
        fail(ctx + station + ' 的里程 ' + fmtKm(km) + ' km 须大于上一站 ' + rows[rows.length - 1].station + ' 的 ' + fmtKm(rows[rows.length - 1].km) + ' km');
      }
      rows.push({ station, km, no });
    }
    if (rows.length < 2) fail('里程表至少需要 2 个车站，当前只有 1 站');
    return rows;
  }

  add('timetable-mileage-od', 'life', '经由站与区间里程',
    '首行“起点站>终点站”，其后每行“站名|里程km”（至少 2 站，站名不重复，里程 0～50000 且严格递增）；支持正向与逆向查询，输出沿查询方向的各站距起点里程、区间里程、累计比例、中间站名单、平均站间距与最长/最短区间；起终点缺失或相同时报错，不验证真实线路里程',
    `北京南>上海虹桥
北京南|0
济南西|406
南京南|1023
上海虹桥|1318`, {
      '计算': s => {
        const lines = inputLines(s, '区间查询与线路里程表');
        const parts = lines[0].text.split('>').map(x => x.trim());
        if (parts.length !== 2 || !parts[0] || !parts[1]) fail('第 ' + lines[0].no + ' 行查询格式无效：' + trunc(lines[0].text, 40) + '（应为“起点站>终点站”）');
        const from = stationName(parts[0], '起点站', '第 ' + lines[0].no + ' 行：');
        const to = stationName(parts[1], '终点站', '第 ' + lines[0].no + ' 行：');
        if (from === to) fail('起点站与终点站不能相同：' + from);
        const rows = parseMileageRows(lines.slice(1));
        const i = rows.findIndex(r => r.station === from), j = rows.findIndex(r => r.station === to);
        if (i < 0) fail('里程表中没有起点站：' + from);
        if (j < 0) fail('里程表中没有终点站：' + to);
        const seq = [];
        const step = i < j ? 1 : -1;
        for (let k = i; ; k += step) { seq.push(rows[k]); if (k === j) break; }
        const total = Math.abs(rows[j].km - rows[i].km);
        const out = ['里程表 ' + from + '→' + to + (step < 0 ? '（逆向查询）' : '') + '：' + seq.length + ' 站 ' + (seq.length - 1) + ' 个区间，全程 ' + fmtKm(total) + ' km，跨越 ' +
          (seq.length - 2) + ' 个中间站，平均站间距 ' + fmt(total / (seq.length - 1), 1) + ' km'];
        let longest = null, shortest = null, cum = 0;
        seq.forEach((r, k) => {
          if (k === 0) { out.push('1. ' + r.station + '：里程表读数 ' + fmtKm(r.km) + ' km，距起点 0 km'); return; }
          const d = Math.abs(r.km - seq[k - 1].km);
          cum += d;
          out.push((k + 1) + '. ' + r.station + '：里程表读数 ' + fmtKm(r.km) + ' km，距起点 ' + fmtKm(cum) + ' km（本区间 ' + fmtKm(d) + ' km，累计 ' + pct(cum, total, 1) + '%）');
          const seg = { from: seq[k - 1].station, to: r.station, km: d };
          if (!longest || d > longest.km) longest = seg;
          if (!shortest || d < shortest.km) shortest = seg;
        });
        const mids = seq.slice(1, -1).map(r => r.station);
        out.push('中间站（' + mids.length + ' 个）：' + (mids.length ? mids.join('、') : '无'));
        out.push('最长区间：' + longest.from + '→' + longest.to + ' ' + fmtKm(longest.km) + ' km；最短区间：' + shortest.from + '→' + shortest.to + ' ' + fmtKm(shortest.km) + ' km');
        return out.join('\n');
      }
    });

  /* ---------- Node 自测（node timetable.js） ---------- */

  function selfTest() {
    let passed = 0, failed = 0;
    const ok = (name, cond) => { if (cond) passed++; else { failed++; console.error('失败：' + name); } };
    const run = (id, s) => {
      if (!local[id]) throw new Error('未注册工具：' + id);
      return local[id].actions['计算'](s);
    };
    const expect = (id, s, want) => {
      try { const got = run(id, s); ok(id + ' 输出不符：' + JSON.stringify(got).slice(0, 200), got === want); }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false); }
    };
    const match = (id, s, re) => {
      try { const got = run(id, s); ok(id + ' 输出未匹配 ' + re + '：' + String(got).slice(0, 180), re.test(got)); }
      catch (e) { ok(id + ' 意外抛错：' + e.message, false); }
    };
    const bad = (id, s, re) => {
      try { run(id, s); ok(id + ' 应报错但未报错：' + JSON.stringify(s).slice(0, 60), false); }
      catch (e) { ok(id + ' 错误信息不符：' + e.message, e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!re || re.test(e.message))); }
    };

    const ids = Object.keys(local);
    ok('应注册 40 个工具', ids.length === 40);
    ok('工具 id 均以 timetable- 开头且唯一', ids.every(id => /^timetable-[a-z-]+$/.test(id)) && new Set(ids).size === 40);
    ok('全部为 life 分类', ids.every(id => local[id].cat === 'life'));
    ok('名称唯一且非空', new Set(ids.map(id => local[id].name)).size === 40 && ids.every(id => local[id].name.trim().length >= 4));
    ok('每个工具仅有“计算”动作', ids.every(id => Object.keys(local[id].actions).length === 1 && typeof local[id].actions['计算'] === 'function'));
    ok('说明均含格式与限制性表述', ids.every(id => {
      const d = local[id].desc;
      return d.length > 40 && /仅|不|只|须|限|报错/.test(d) && /[|：]|分隔/.test(d);
    }));
    ok('说明不含额外提示类措辞', ids.every(id => !/\u5b89\u5168|\u5efa\u8bae|\u98ce\u9669/.test(local[id].desc)));
    for (const id of ids) {
      try {
        const r = run(id, local[id].sample);
        ok(id + ' 示例输出应为非空字符串', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r) && !/\u5b89\u5168|\u5efa\u8bae|\u98ce\u9669/.test(r));
      } catch (e) { ok(id + ' 示例抛错：' + e.message, false); }
      bad(id, '', /请输入|至少|需要|只需/);
      bad(id, '  \n \n', /请输入|至少|需要|只需/);
      let threw = false;
      try { run(id, null); } catch (e) { threw = e instanceof Error && /请输入/.test(e.message); }
      ok(id + ' 非字符串输入应报中文错误', threw);
    }

    /* ----- 各工具示例精确输出（40 项） ----- */

    expect('timetable-train-parse', local['timetable-train-parse'].sample,
`G101 北京南→上海虹桥：4 站，08:00 开，12:28 到，历时 4小时28分（268 分），里程 1318 km，平均旅行速度 295.1 km/h，停站合计 6 分
  1. 北京南：到达 --，出发 08:00，里程 0 km
  2. 济南西：到达 09:22，出发 09:24，里程 406 km，停 2 分
  3. 南京南：到达 11:32，出发 11:36，里程 1023 km，停 4 分
  4. 上海虹桥：到达 12:28，出发 --，里程 1318 km
D311 上海→北京南：3 站，20:10 开，05:30 到（次日），历时 9小时20分（560 分），里程 1463 km，平均旅行速度 156.8 km/h，停站合计 6 分
  1. 上海：到达 --，出发 20:10，里程 0 km
  2. 南京：到达 21:42，出发 21:48，里程 301 km，停 6 分
  3. 北京南：到达 05:30（次日），出发 --，里程 1463 km`);

    expect('timetable-train-od', local['timetable-train-od'].sample,
`查询 北京南→上海虹桥：共 2 个车次依次停靠两站，按历时升序
1. G101：北京南 08:00 → 上海虹桥 12:28，历时 4小时28分（268 分），里程 1318 km，中途停 2 站
2. G103：北京南 09:00 → 上海虹桥 13:45，历时 4小时45分（285 分），里程 1318 km，中途停 1 站`);

    expect('timetable-train-legs', local['timetable-train-legs'].sample,
`区间 1：北京南 08:00 → 济南西 09:22，406 km，运行 82 分，均速 297.1 km/h
区间 2：济南西 09:24 → 南京南 11:32，617 km，运行 128 分，均速 289.2 km/h
区间 3：南京南 11:36 → 上海虹桥 12:28，295 km，运行 52 分，均速 340.4 km/h
汇总：全程 1318 km，运行合计 262 分，停站合计 6 分（济南西 2 分、南京南 4 分），旅行速度 295.1 km/h
最快区间：南京南→上海虹桥（340.4 km/h）；最慢区间：济南西→南京南（289.2 km/h）
最长停站：南京南 4 分`);

    expect('timetable-station-board', local['timetable-station-board'].sample,
`1. 00:10 D311 → 北京南，站台 5：到达 23:50（前一日），停 20 分，跨日
2. 08:00 G101 → 上海虹桥，站台 3：到达 07:50，停 10 分
3. 08:10 K101 → 成都西，站台 1：始发，无到达时刻
4. 09:00 G103 → 上海虹桥，站台 3A：到达 08:52，停 8 分
5. 12:38 T109 → 西安，站台 7：到达 12:30，停 8 分
汇总：共 5 班，始发 1 班，跨日到达 1 班；非始发班次平均停站 11.5 分（4 班）；最早发车 00:10（D311），最晚发车 12:38（T109）`);

    expect('timetable-station-headway', local['timetable-station-headway'].sample,
`南京南：4 班，首班 08:00（G101），末班 09:10（G107），平均间隔 23.3 分，最小间隔 4 分（G101 08:00 → G103 08:04），最大间隔 50 分（G105 08:20 → G107 09:10），间隔≤5 分 1 处
上海虹桥：仅 1 班（G101 12:28），无法计算间隔
汇总：2 个车站共 5 条发车记录；班次最多 南京南（4 班）；全部车站最小间隔 南京南 4 分`);

    expect('timetable-train-type', local['timetable-train-type'].sample,
`共 9 个车次号，覆盖 6 类
G 高速动车：3 个（33.3%），编号 7～103
D 动车：1 个（11.1%），编号 311
Z 直达特快：1 个（11.1%），编号 21
T 特快：1 个（11.1%），编号 109
K 快速：2 个（22.2%），编号 101～103
纯数字普速：1 个（11.1%），编号 1461`);

    expect('timetable-line-mileage', local['timetable-line-mileage'].sample,
`1. 北京南：0 km（起点）
2. 济南西：406 km（距起点 406 km，占全程 30.8%）
3. 南京南：1023 km（距起点 1023 km，占全程 77.6%）
4. 上海虹桥：1318 km（距起点 1318 km，占全程 100.0%）
汇总：4 站 3 个区间，全程 1318 km，平均站间距 439.3 km；最长区间 济南西→南京南 617 km，最短区间 南京南→上海虹桥 295 km`);

    expect('timetable-train-reverse', local['timetable-train-reverse'].sample,
`G101|上海虹桥|--|08:00|0
G101|南京南|08:52|08:56|295
G101|济南西|11:04|11:06|912
G101|北京南|12:28|--|1318
说明：G101 反向重排 4 站，新起点 上海虹桥 08:00 开，新终点 北京南 12:28 到，历时 4小时28分，里程 1318 km`);

    expect('timetable-train-lint', local['timetable-train-lint'].sample,
`发现 3 处问题（共 8 行；1 个车次因存在格式错误行，仅做逐行校验）：
第 2 行：车次 G101 在 济南西 的出发 09:22 早于到达 09:24（站内停留不支持跨日）
第 6 行：车次 D311 终到站 北京南 的出发时刻须为 -- 或 -
第 8 行：里程不是有效数字：abc`);

    expect('timetable-train-csv', local['timetable-train-csv'].sample,
`车次,站名,到达,出发,里程km,站序,停站分钟
G101,北京南,--,08:00,0,1,-
G101,济南西,09:22,09:24,406,2,2
G101,上海虹桥,12:28,--,1318,3,-
D311,上海,--,20:10,0,1,-
D311,南京,21:42,21:48,301,2,6
D311,北京南,05:30,--,1463,3,-`);

    expect('timetable-flight-parse', local['timetable-flight-parse'].sample,
`CA1501 北京首都→上海虹桥：08:30 起飞，10:45 到达（当日），历时 2小时15分（135 分），1250 km，均速 555.6 km/h，座位 300
MU5101 上海虹桥→北京首都：09:00 起飞，11:20 到达（当日），历时 2小时20分（140 分），1250 km，均速 535.7 km/h，座位 280
HU7603 北京首都→广州白云：22:40 起飞，01:55 到达（次日），历时 3小时15分（195 分），1888 km，均速 580.9 km/h，座位 260
3U8888 成都天府→北京首都：07:15 起飞，09:50 到达（当日），历时 2小时35分（155 分），1550 km，均速 600.0 km/h，座位 240
汇总：4 班，跨日 1 班，日座位合计 1080，总里程 5938 km，加权均速 570.0 km/h，最早起飞 07:15（3U8888），最晚起飞 22:40（HU7603）`);

    expect('timetable-flight-tz', local['timetable-flight-tz'].sample,
`CA981 北京首都→纽约：起飞当地 13:30，到达当地 14:30（当地日期不变），时区差 -13 小时（到达地比出发地慢 13 小时），飞行 14小时（840 分）
MU587 上海浦东→纽约：起飞当地 11:30，到达当地 14:25（当地日期不变），时区差 -13 小时（到达地比出发地慢 13 小时），飞行 15小时55分（955 分）
KE082 纽约→首尔：起飞当地 12:00，到达当地 16:00（当地日期 +1 天），时区差 +14 小时（到达地比出发地快 14 小时），飞行 14小时（840 分）
汇总：3 班，飞行合计 2635 分，平均 14小时38分，最长 MU587 15小时55分，最短 CA981 14小时`);

    expect('timetable-flight-route', local['timetable-flight-route'].sample,
`北京首都→上海虹桥：2 班，日座位 600，里程 1250 km，首班 08:30（CA1501），末班 14:00（CA1503），平均历时 2小时15分
  航班：CA1501 08:30→10:45，CA1503 14:00→16:15
上海虹桥→北京首都：1 班，日座位 280，里程 1250 km，首班 09:00（MU5101），末班 09:00（MU5101），平均历时 2小时20分
  航班：MU5101 09:00→11:20
北京首都→广州白云：1 班，日座位 260，里程 1888 km，首班 22:40（HU7603），末班 22:40（HU7603），平均历时 3小时15分
  航班：HU7603 22:40→01:55（次日）
汇总：3 条航线，4 班，日座位合计 1140；班次最多航线 北京首都→上海虹桥（2 班）`);

    expect('timetable-flight-window', local['timetable-flight-window'].sample,
`时段 22:00–02:00（跨零点，含起止时刻）：命中 4 班
1. HU7603 北京首都→广州白云，22:40 起飞（进入时段后 40 分），01:55 到达（次日），历时 3小时15分，260 座
2. MU5101 上海虹桥→北京首都，23:30 起飞（进入时段后 90 分），01:40 到达（次日），历时 2小时10分，280 座
3. CA1303 北京首都→广州白云，01:30 起飞（进入时段后 210 分），04:50 到达（当日），历时 3小时20分，300 座
4. CA1301 北京首都→广州白云，02:00 起飞（进入时段后 240 分），05:20 到达（当日），历时 3小时20分，300 座
汇总：命中 4 班，座位合计 1140，占检查航班 80.0%；时段内首班 22:40（HU7603），末班 02:00（CA1301）`);

    expect('timetable-flight-next', local['timetable-flight-next'].sample,
`当前 10:30，按等待时间升序（展示前 3 班，共 4 班）：
1. MU5101 上海虹桥→北京首都：10:30 起飞（当日，现在起飞），等待 0 分
2. CA1503 北京首都→上海虹桥：14:00 起飞（当日），等待 210 分（3小时30分）
3. HU7603 北京首都→广州白云：22:40 起飞（当日），等待 730 分（12小时10分）
……其余 1 班未列出
最近一班：MU5101（等待 0 分）`);

    expect('timetable-flight-legs', local['timetable-flight-legs'].sample,
`MU5101：2 段，上海虹桥 08:00 → 哈尔滨太平 13:05，总历时 5小时5分（305 分）
  第 1 段 上海虹桥→北京首都：08:00–10:15，历时 2小时15分
  过站 北京首都：45 分
  第 2 段 北京首都→哈尔滨太平：11:00–13:05，历时 2小时5分
CA1301：1 段直飞，北京首都 09:00 → 广州白云 12:20，总历时 3小时20分（200 分）
  第 1 段 北京首都→广州白云：09:00–12:20，历时 3小时20分
CZ3101：2 段，广州白云 14:00 → 沈阳桃仙 19:30，总历时 5小时30分（330 分）
  第 1 段 广州白云→北京首都：14:00–17:10，历时 3小时10分
  过站 北京首都：50 分
  第 2 段 北京首都→沈阳桃仙：18:00–19:30，历时 1小时30分
汇总：3 个航班共 5 段，过站 2 次合计 95 分，平均总历时 4小时38分（278.3 分），最长 CZ3101 5小时30分`);

    expect('timetable-flight-airline', local['timetable-flight-airline'].sample,
`共 7 个航班号，涉及 5 家航司代码
CA：2 班（28.6%）— CA1501、CA1503
MU：2 班（28.6%）— MU587、MU5101
3U：1 班（14.3%）— 3U8888
9C：1 班（14.3%）— 9C8888
HU：1 班（14.3%）— HU7603
班次最多：CA、MU（各 2 班）`);

    expect('timetable-flight-stopover', local['timetable-flight-stopover'].sample,
`共 5 班：直飞 2 班（40.0%），经停 3 班（60.0%）
经停站数分布：经停 1 站 2 班；经停 2 站 1 班
经停航班：
  1. MU5101 上海虹桥→成都天府：经停 2 站（太原、西安）
  2. CZ3101 广州白云→北京首都：经停 1 站（武汉）
  3. CA1503 北京首都→成都天府：经停 1 站（太原）
经停站频次（按班次降序，并列按站名编码顺序）：
  太原：2 班（MU5101、CA1503）
  武汉：1 班（CZ3101）
  西安：1 班（MU5101）
汇总：3 个经停站被使用 4 站次；经停最多 MU5101（2 站）`);

    expect('timetable-transfer-gap', local['timetable-transfer-gap'].sample,
      '到达 18:40，出发 次日 01:15（跨日）；间隔 395 分（6小时35分），最少换乘 45 分，余量 350 分：满足');

    expect('timetable-transfer-batch', local['timetable-transfer-batch'].sample,
`1. G101→G205 @南京南：到达 11:20，出发 12:05（当日），间隔 45 分，余量 5 分，可衔接
2. D311→K101 @南京：到达 21:48，出发 22:30（当日），间隔 42 分，余量 12 分，可衔接
3. T109→G103 @北京南：到达 12:38，出发 次日 09:00（跨日），间隔 1222 分（20小时22分），余量 1162 分，可衔接
4. Z21→Z22 @西安：到达 08:00，出发 08:15（当日），间隔 15 分，余量 -5 分，不可衔接（缺 5 分）
汇总：4 个换乘方案，可衔接 3 个、不可衔接 1 个，跨日 1 个；余量最小 Z21→Z22 @西安（-5 分），平均间隔 331 分`);

    expect('timetable-transfer-date', local['timetable-transfer-date'].sample,
      '到达 2026-12-31 22:40；后程最早出发 2027-01-01 06:15（+1 天，跨 1 个自然日），间隔 455 分（7小时35分），最少换乘 90 分，余量 365 分：满足');

    expect('timetable-transfer-multi', local['timetable-transfer-multi'].sample,
`第 1 程 G101：08:00 → 10:15，历时 2小时15分（135 分）
第 2 程 MU5101：11:30 → 13:45，历时 2小时15分（135 分）
换乘 1：到达 10:15 → 11:30 出发，等待 1小时15分（75 分）
第 3 程 CA1301：15:00 → 17:20，历时 2小时20分（140 分）
换乘 2：到达 13:45 → 15:00 出发，等待 1小时15分（75 分）
汇总：3 程联程，行程合计 9小时20分（560 分），其中行程内历时 410 分、换乘等待 150 分，等待占 26.8%；跨日换乘 0 次`);

    expect('timetable-transfer-min', local['timetable-transfer-min'].sample,
`到达 10:15，最少换乘 45 分：最早可衔接 G105（11:05 出发，当日），间隔 50 分，余量 5 分
检查 4 班：可衔接 3 班，不可衔接 1 班（G103 间隔 25 分）；可衔接班次中最大间隔 1415 分（D311）`);

    expect('timetable-transfer-latest', local['timetable-transfer-latest'].sample,
      '后程 00:30 出发，最少换乘 90 分 → 最晚前序到达 前一日 23:00（前一日到达，与后程间隔 90 分）');

    expect('timetable-delay-summary', local['timetable-delay-summary'].sample,
`共 6 班：早到 2 班，准点（0～5 分）0 班，晚点（超过 5 分）4 班
正点率 33.3%（2/6 班到达晚点不超过 5 分，含早到）；平均到达晚点 +13.0 分；累计晚点 82 分（仅计正值）
最严重晚点：T109 +32 分；最大早到：G103 -2 分`);

    expect('timetable-delay-dist', local['timetable-delay-dist'].sample,
`共 6 班，按到达晚点分档（累计占比按班次）
早到（<0 分）：2 班，占 33.3%，累计 33.3%
准点（0～5 分）：0 班，占 0.0%，累计 33.3%
轻度晚点（6～15 分）：1 班，占 16.7%，累计 50.0%
中度晚点（16～30 分）：2 班，占 33.3%，累计 83.3%
较重晚点（31～60 分）：1 班，占 16.7%，累计 100.0%
严重晚点（>60 分）：0 班，占 0.0%，累计 100.0%
晚点（>5 分）合计 4 班，晚点率 66.7%；累计晚点 82 分，最大晚点值 +32 分（T109）`);

    expect('timetable-delay-cause', local['timetable-delay-cause'].sample,
`1. 天气：3 班，累计 85 分（60.71%），班均 28.3 分，最长 T109 42 分
2. 信号故障：2 班，累计 37 分（26.43%），班均 18.5 分，最长 K101 25 分
3. 车辆故障：1 班，累计 18 分（12.86%），班均 18 分，最长 Z21 18 分
汇总：6 条晚点记录，3 类原因，累计 140 分；累计分钟最多 天气（85 分，60.71%）`);

    expect('timetable-delay-running', local['timetable-delay-running'].sample,
`1. 北京南：计划 08:00，实际 08:00，晚点 0 分
2. 济南西：计划 09:22，实际 09:29，晚点 +7 分（较上站 +7 分，晚点增加 7 分）
3. 南京南：计划 11:32，实际 11:45，晚点 +13 分（较上站 +6 分，晚点增加 6 分）
4. 上海虹桥：计划 12:28，实际 12:36，晚点 +8 分（较上站 -5 分，追回 5 分）
汇总：沿途最大晚点 +13 分（南京南）；单站最大增加 +7 分（济南西）；单站最大追回 5 分（上海虹桥）；终到晚点 +8 分`);

    expect('timetable-delay-recover', local['timetable-delay-recover'].sample,
`1. G101：出发晚点 +6 分，到达晚点 +5 分，追回 1 分
2. G103：出发晚点 0 分，到达晚点 -6 分，追回 6 分
3. K101：出发晚点 +18 分，到达晚点 +22 分，扩大 4 分
4. T109：出发晚点 +5 分，到达晚点 +25 分，扩大 20 分
5. Z21：出发晚点 0 分，到达晚点 +15 分，扩大 15 分
汇总：5 班中追回 2 班、持平 0 班、扩大 3 班；追回合计 7 分，扩大合计 39 分，净变化 +32 分；追回最多 G103（6 分），扩大最多 T109（20 分）`);

    expect('timetable-delay-period', local['timetable-delay-period'].sample,
`按计划到达小时分档（晚点指超过 5 分钟）：
凌晨 00–05：0 班
早间 06–08：3 班，晚点 2 班，晚点率 66.7%，平均晚点 +10.0 分，单班最大 +20 分（D311）
上午 09–11：2 班，晚点 1 班，晚点率 50.0%，平均晚点 +5.5 分，单班最大 +6 分（Z21）
中午 12–14：1 班，晚点 1 班，晚点率 100.0%，平均晚点 +40.0 分，单班最大 +40 分（T109）
下午 15–17：0 班
晚间 18–20：1 班，晚点 1 班，晚点率 100.0%，平均晚点 +10.0 分，单班最大 +10 分（CA1301）
夜间 21–23：1 班，晚点 1 班，晚点率 100.0%，平均晚点 +45.0 分，单班最大 +45 分（MU5101）
汇总：8 班，晚点 6 班，晚点率 75.0%；晚点班次最多时段 早间 06–08（2 班）`);

    expect('timetable-delay-transfer', local['timetable-delay-transfer'].sample,
`1. 前序计划 10:15，实际 10:52，晚点 +37 分；后序 12:00 出发，实际到达后余 68 分，最少换乘 45 分，余量 23 分：仍可衔接
2. 前序计划 18:40，实际 19:25，晚点 +45 分；后序 20:10 出发，实际到达后余 45 分，最少换乘 45 分，余量 0 分：仍可衔接（恰好满足）
3. 前序计划 23:50，实际 00:08，晚点 +18 分；后序 00:40 出发，实际到达后余 32 分，最少换乘 30 分，余量 2 分：仍可衔接
4. 前序计划 08:00，实际 08:25，晚点 +25 分；后序 09:00 出发，实际到达后余 35 分，最少换乘 45 分，余量 -10 分：已无法衔接（缺口 10 分）
汇总：4 个衔接方案，仍可衔接 3 个、已无法衔接 1 个；平均余量 3.8 分，最小余量 -10 分（第 4 行），最大余量 23 分（第 1 行）`);

    expect('timetable-load-od', local['timetable-load-od'].sample,
`定员 300 人，3 个区间，4 条 OD 客流（合计 300 人）
1. 北京南→济南西：载客 180 人，客座率 60.0%，余座 120 人
2. 济南西→南京南：载客 270 人，客座率 90.0%，余座 30 人
3. 南京南→上海虹桥：载客 240 人，客座率 80.0%，余座 60 人
汇总：最高区间 济南西→南京南 90.0%；最低区间 北京南→济南西 60.0%；全程平均客座率 76.7%（各区间载客均值 230 人 / 定员 300）；超 100% 区间 0 个`);

    expect('timetable-load-pkm', local['timetable-load-pkm'].sample,
`1. 北京南→济南西：406 km，载客 180 人，客座率 60.00%，人公里 73080，座公里 121800
2. 济南西→南京南：617 km，载客 270 人，客座率 90.00%，人公里 166590，座公里 185100
3. 南京南→上海虹桥：295 km，载客 240 人，客座率 80.00%，人公里 70800，座公里 88500
汇总：里程 1318 km，人公里 310470，座公里 395400，里程加权客座率 78.52%；最高区间 济南西→南京南 90.00%，最低区间 北京南→济南西 60.00%`);

    expect('timetable-load-train', local['timetable-load-train'].sample,
`1. G103：2 个区间，平均客座率 80.0%（Σ载客 448 / Σ定员 560），最高 南京南→上海虹桥 90.0%，最低 北京南→南京南 70.0%，超 100% 区间 0 个
2. G101：3 个区间，平均客座率 76.7%（Σ载客 690 / Σ定员 900），最高 济南西→南京南 90.0%，最低 北京南→济南西 60.0%，超 100% 区间 0 个
3. D311：1 个区间，平均客座率 60.0%（Σ载客 150 / Σ定员 250），最高 上海→南京 60.0%，最低 上海→南京 60.0%，超 100% 区间 0 个
汇总：3 个车次，平均客座率最高 G103（80.0%），最低 D311（60.0%）；全部区间整体加权平均 75.3%（Σ载客 1288 / Σ定员 1710）`);

    expect('timetable-load-direction', local['timetable-load-direction'].sample,
`1. 北京南→济南西：上行 180/300 = 60.0%，下行 150/300 = 50.0%，差值 +10.0 个百分点（上行更高）
2. 济南西→南京南：上行 270/300 = 90.0%，下行 240/300 = 80.0%，差值 +10.0 个百分点（上行更高）
3. 南京南→上海虹桥：上行 240/300 = 80.0%，下行 210/300 = 70.0%，差值 +10.0 个百分点（上行更高）
汇总：3 个区段，上行加权客座率 76.67%（Σ上行载客 690 / Σ上行定员 900），下行加权客座率 66.67%（Σ下行载客 600 / Σ下行定员 900），差值 +10.00 个百分点（上行更高）；上行更高 3 段、下行更高 0 段、持平 0 段`);

    expect('timetable-load-resize', local['timetable-load-resize'].sample,
`原定员 300 人 → 新定员 350 人（+50 人）
1. 北京南→济南西：载客 180 人，客座率 60.00% → 51.43%，变化 -8.57 个百分点，余座 120 人 → 余座 170 人
2. 济南西→南京南：载客 270 人，客座率 90.00% → 77.14%，变化 -12.86 个百分点，余座 30 人 → 余座 80 人
3. 南京南→上海虹桥：载客 240 人，客座率 80.00% → 68.57%，变化 -11.43 个百分点，余座 60 人 → 余座 110 人
汇总：3 个区间，加权客座率 76.67% → 65.71%（Σ载客 690 人 / Σ新定员 1050 人），下降 10.95 个百分点；客座率上升 0 段、下降 3 段、持平 0 段；超 100% 区间 0 → 0 段`);

    expect('timetable-load-flow', local['timetable-load-flow'].sample,
`定员 300 人，4 站 3 个区间
1. 北京南：上客 120 人，下客 0 人，发车后车上 120 人
   区间 北京南→济南西：载客 120 人，客座率 40.0%，余座 180 人
2. 济南西：上客 60 人，下客 20 人，发车后车上 160 人
   区间 济南西→南京南：载客 160 人，客座率 53.3%，余座 140 人
3. 南京南：上客 90 人，下客 70 人，发车后车上 180 人
   区间 南京南→上海虹桥：载客 180 人，客座率 60.0%，余座 120 人
4. 上海虹桥：上客 0 人，下客 180 人，到站后车上 0 人
汇总：最高区间 南京南→上海虹桥 60.0%（180 人）；最低区间 北京南→济南西 40.0%（120 人）；平均区间客座率 51.1%（区间均载 153.3 人 / 定员 300 人）；超 100% 区间 0 个`);

    expect('timetable-load-class', local['timetable-load-class'].sample,
`共 6 条记录，3 种席别，定员合计 920 座，售票合计 767 座，总客座率 83.37%
1. 商务座：定员 40 座（占 4.35%），售票 36 座（占 4.69%），客座率 90.00%，超 100% 记录 0 条
2. 一等座：定员 120 座（占 13.04%），售票 100 座（占 13.04%），客座率 83.33%，超 100% 记录 0 条
3. 二等座：定员 760 座（占 82.61%），售票 631 座（占 82.27%），客座率 83.03%，超 100% 记录 0 条
汇总：客座率最高席别 商务座（90.00%），最低席别 二等座（83.03%）`);

    expect('timetable-stop-rank', local['timetable-stop-rank'].sample,
`共 6 个车站，10 条停靠记录，3 个车次
1. 北京南：停靠 3 班（始发 2、终到 1、途经 0），无途经停靠，不计停站
2. 南京南：停靠 2 班（始发 0、终到 0、途经 2），途经平均停站 4.5 分，最长 5 分（G103）
3. 上海虹桥：停靠 2 班（始发 0、终到 2、途经 0），无途经停靠，不计停站
4. 济南西：停靠 1 班（始发 0、终到 0、途经 1），途经平均停站 2.0 分，最长 2 分（G101）
5. 上海：停靠 1 班（始发 1、终到 0、途经 0），无途经停靠，不计停站
6. 南京：停靠 1 班（始发 0、终到 0、途经 1），途经平均停站 7.0 分，最长 7 分（D311）
汇总：停靠班次最多 北京南（3 班）；途经停靠共 4 站次，平均停站 4.5 分`);

    expect('timetable-mileage-od', local['timetable-mileage-od'].sample,
`里程表 北京南→上海虹桥：4 站 3 个区间，全程 1318 km，跨越 2 个中间站，平均站间距 439.3 km
1. 北京南：里程表读数 0 km，距起点 0 km
2. 济南西：里程表读数 406 km，距起点 406 km（本区间 406 km，累计 30.8%）
3. 南京南：里程表读数 1023 km，距起点 1023 km（本区间 617 km，累计 77.6%）
4. 上海虹桥：里程表读数 1318 km，距起点 1318 km（本区间 295 km，累计 100.0%）
中间站（2 个）：济南西、南京南
最长区间：济南西→南京南 617 km；最短区间：南京南→上海虹桥 295 km`);

    /* ----- 边界与错误分支 ----- */

    // 1 列车时刻表解析
    match('timetable-train-parse', 'K1|A|--|23:00|0\nK1|B|00:20|00:25|100\nK1|C|02:00|--|200', /02:00 到（次日），历时 3小时（180 分）[\s\S]*2\. B：到达 00:20（次日），出发 00:25（次日），里程 100 km，停 5 分\n  3\. C：到达 02:00（次日），出发 --/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|08:00|08:05|10\nG101|C|09:00|--|20', /区间 A→B 的运行时分须大于 0/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|09:00|08:50|10\nG101|C|10:00|--|20', /站内停留不支持跨日/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|09:00|15:01|10\nG101|C|16:00|--|20', /超过 360 分上限/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|09:00|09:10|10\nG101|C|10:00|--|10', /里程 10 km 须大于上一站 B 的 10 km/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|A|09:00|09:05|10', /重复停靠 A/);
    bad('timetable-train-parse', 'G101|A|08:00|08:05|0\nG101|B|09:00|--|10', /始发站 A 的到达时刻须为 -- 或 -/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|09:00|09:05|10', /终到站 B 的出发时刻须为 -- 或 -/);
    bad('timetable-train-parse', 'G101|A|--|25:00|0\nG101|B|09:00|--|10', /出发时刻超出范围/);
    bad('timetable-train-parse', 'X12|A|--|08:00|0\nX12|B|09:00|--|10', /车次号格式无效/);
    bad('timetable-train-parse', 'G101|A|--|08:00|0\nG101|B|09:00|--|10|11', /应有 5 列/);
    bad('timetable-train-parse', 'G101|A|--|0800|0\nG101|B|09:00|--|10', /格式无效：0800/);

    // 2 车次区间检索
    match('timetable-train-od', '南京>北京南\nD311|上海|--|20:10|0\nD311|南京|21:42|21:48|301\nD311|北京南|05:30|--|1463', /^查询 南京→北京南：共 1 个车次依次停靠两站，按历时升序\n1\. D311：南京 21:48 → 北京南 05:30（次日），历时 7小时42分（462 分），里程 1162 km，中途停 0 站$/);
    expect('timetable-train-od', '北京南>上海\nD311|上海|--|20:10|0\nD311|南京|21:42|21:48|301\nD311|北京南|05:30|--|1463', '未找到依次停靠 北京南、上海 的车次（共解析 1 个车次）；反向或只停靠其中一站的车次未计入');
    bad('timetable-train-od', '北京南>北京南\nG101|北京南|--|08:00|0\nG101|上海|09:00|--|100', /不能相同/);
    bad('timetable-train-od', '北京南-上海\nG101|北京南|--|08:00|0\nG101|上海|09:00|--|100', /查询格式无效/);
    bad('timetable-train-od', '北京南>上海', /请输入列车时刻表/);

    // 3 区间运行分析
    match('timetable-train-legs', '上海|--|20:10|0\n南京|21:42|21:48|301\n北京南|05:30|--|1463', /南京 21:48 → 北京南 05:30（次日），1162 km，运行 462 分，均速 150\.9 km\/h/);
    match('timetable-train-legs', 'A|--|08:00|100\nB|09:00|--|250', /全程 150 km，运行合计 60 分，停站合计 0 分（无中间停站）[\s\S]*最快区间：A→B（150 km\/h）/);
    bad('timetable-train-legs', 'A|--|08:00|0\nB|09:00|09:10|0\nC|10:00|--|100', /里程 0 km 须大于上一站 A 的 0 km/);

    // 4 车站发车表
    match('timetable-station-board', 'D311|23:50|00:10|5|北京南\nG101|--|08:00|3|上海虹桥', /^1\. 00:10 D311 → 北京南，站台 5：到达 23:50（前一日），停 20 分，跨日\n2\. 08:00 G101 → 上海虹桥，站台 3：始发，无到达时刻\n汇总：共 2 班，始发 1 班，跨日到达 1 班；非始发班次平均停站 20 分（1 班）；/);
    bad('timetable-station-board', 'G1|--|08:00|1|A\nG1|--|09:00|2|B', /重复/);
    bad('timetable-station-board', 'G1|--|08:00||A', /站台不能为空/);
    bad('timetable-station-board', 'G1|--|--|1|A', /缺少出发时刻/);

    // 5 车站发车间隔
    match('timetable-station-headway', 'A|G1|08:00\nA|G2|08:10\nB|D1|09:00\nB|D2|09:10', /^A：2 班[\s\S]*\nB：2 班[\s\S]*全部车站最小间隔 A、B（各 10 分）$/);
    match('timetable-station-headway', 'A|G1|08:00\nA|G2|08:00', /平均间隔 0 分，最小间隔 0 分（G1 08:00 → G2 08:00）[\s\S]*间隔≤5 分 1 处/);
    match('timetable-station-headway', 'A|G1|08:00\nB|G2|09:00', /各站均只有 1 班，无法比较间隔/);
    bad('timetable-station-headway', 'A|G1|08:00\nA|G1|09:00', /重复记录车次 G1/);

    // 6 车次号分类
    bad('timetable-train-type', 'G101 X12', /车次号格式无效：X12/);
    bad('timetable-train-type', 'G0123', /车次号格式无效：G0123/);
    bad('timetable-train-type', 'G12345', /车次号格式无效：G12345/);
    bad('timetable-train-type', 'g101 G101', /车次号重复：G101/);
    match('timetable-train-type', 'G1 D2 C3 Z4 T5 K6 Y7 L8 S9 1234', /^共 10 个车次号，覆盖 10 类\nG 高速动车：1 个（10\.0%），编号 1[\s\S]*纯数字普速：1 个（10\.0%），编号 1234$/);

    // 7 线路里程表
    bad('timetable-line-mileage', 'A|0\nB|100\nC|100', /须大于上一站 B 的 100 km/);
    bad('timetable-line-mileage', 'A|0\nA|100', /站名重复/);
    bad('timetable-line-mileage', 'A|0', /至少需要 2 个车站/);
    match('timetable-line-mileage', 'A|10\nB|10.5\nC|30', /全程 20 km，平均站间距 10 km；最长区间 B→C 19\.5 km，最短区间 A→B 0\.5 km/);

    // 8 反向站序重排（含跨日与两次重排还原）
    const revSrc = 'D311|上海|--|20:10|0\nD311|南京|21:42|21:48|301\nD311|北京南|05:30|--|1463';
    const rev1 = run('timetable-train-reverse', revSrc).split('\n').filter(l => l.indexOf('说明：') !== 0).join('\n');
    expect('timetable-train-reverse', revSrc, 'D311|北京南|--|20:10|0\nD311|南京|03:52|03:58|1162\nD311|上海|05:30|--|1463\n说明：D311 反向重排 3 站，新起点 北京南 20:10 开，新终点 上海 05:30 到，历时 9小时20分，里程 1463 km');
    const rev2 = run('timetable-train-reverse', rev1).split('\n').filter(l => l.indexOf('说明：') !== 0).join('\n');
    ok('timetable-train-reverse 两次反向重排应还原原表', rev2 === revSrc);
    bad('timetable-train-reverse', 'G1|A|--|08:00|0\nG1|B|08:00|08:05|10\nG1|C|09:00|--|20', /区间 A→B 的运行时分须大于 0/);

    // 9 批量校验
    expect('timetable-train-lint', 'G101|北京南|--|08:00|0\nG101|济南西|09:22|09:24|406\nG101|上海虹桥|12:28|--|1318', '校验通过：共 3 条记录，1 个车次（G101 3 站），未发现格式或逻辑错误');
    match('timetable-train-lint', 'G1|A|--|08:00|0\nG1|A|09:00|09:05|10\nG1|B|10:00|--|20', /第 2 行：车次 G1 重复停靠 A（首次出现在第 1 行）/);
    match('timetable-train-lint', 'G1|A|--|08:00|0\nG1|B|08:00|08:05|10\nG1|C|09:00|--|20', /第 2 行：车次 G1 区间 A→B 的运行时分须大于 0/);
    match('timetable-train-lint', 'G1|A|--|08:00|0\nG1|B|09:00|15:05|10\nG1|C|16:00|--|20', /停站 365 分，超过 360 分上限/);
    match('timetable-train-lint', 'G1|A|--|08:00', /发现 1 处问题（共 1 行）：\n第 1 行：应有 5 列/);
    match('timetable-train-lint', Array.from({ length: 32 }, (_, i) => 'G' + (i + 1) + '|A|08:00|08:00|100').join('\n'), /发现 32 处问题（共 32 行）：[\s\S]*第 30 行：[\s\S]*另有 2 处问题未列出$/);

    // 10 转 CSV
    expect('timetable-train-csv', 'G1|A,B|--|08:00|0\nG1|C"D|09:00|--|100', '车次,站名,到达,出发,里程km,站序,停站分钟\nG1,"A,B",--,08:00,0,1,-\nG1,"C""D",09:00,--,100,2,-');

    // 11 航班解析
    match('timetable-flight-parse', 'CA1501|A|B|23:50|00:10|1000|150', /到达（次日），历时 20分（20 分）/);
    bad('timetable-flight-parse', 'CA1501|A|B|08:00|08:00|100|100', /到达时刻与起飞时刻相同/);
    bad('timetable-flight-parse', '123456|A|B|08:00|09:00|100|100', /航班号格式无效/);
    bad('timetable-flight-parse', 'CA1501|A|B|08:00|09:00|100|0', /座位数须在 1～1000 之间/);
    bad('timetable-flight-parse', 'CA1501|A|B|08:00|09:00|0|100', /里程须在 1～20000 之间/);
    bad('timetable-flight-parse', 'CA1501|A|B|08:00|09:00|100|100\nCA1501|A|C|10:00|11:00|100|100', /航班号 CA1501 重复/);
    bad('timetable-flight-parse', 'CA1501|A|A|08:00|09:00|100|100', /不能相同/);

    // 12 跨时区飞行
    expect('timetable-flight-tz', 'CA1001|北京|纽约|00:30|23:50|-13', 'CA1001 北京→纽约：起飞当地 00:30，到达当地 23:50（当地日期 -1 天），时区差 -13 小时（到达地比出发地慢 13 小时），飞行 12小时20分（740 分）\n汇总：1 班，飞行合计 740 分，平均 12小时20分，最长 CA1001 12小时20分，最短 CA1001 12小时20分');
    bad('timetable-flight-tz', 'CA1001|A|B|08:00|08:00|0', /飞行时长为 0 或 24 小时/);
    bad('timetable-flight-tz', 'CA1001|A|B|08:00|19:00|0.1', /0\.25 小时的整数倍/);
    match('timetable-flight-tz', 'CA1001|A|B|08:00|19:00|5.5', /时区差 \+5\.5 小时（到达地比出发地快 5\.5 小时），飞行 5小时30分（330 分）/);
    match('timetable-flight-tz', 'CA1001|A|B|23:59|00:00|14', /当地日期 \+2 天[\s\S]*飞行 10小时1分（601 分）/);
    bad('timetable-flight-tz', 'CA1001|A|A|08:00|09:00|0', /不能相同/);
    bad('timetable-flight-tz', 'CA1001|A|B|08:00|09:00|27', /须在 -26～26 之间/);

    // 13 航线汇总
    match('timetable-flight-route', 'CA1501|A|B|08:30|10:45|1250|300\nCA1503|A|B|14:00|16:15|1260|300', /里程不一致（1250、1260 km）/);
    match('timetable-flight-route', 'CA1501|A|B|08:30|10:45|1250|300\nCA1503|C|D|14:00|16:15|1260|300', /班次最多航线 2 条并列（各 1 班）：A→B、C→D/);

    // 14 时段筛选
    match('timetable-flight-window', '09:00-12:00\nMU5101|C|D|09:00|11:20|1250|280\nCA1503|A|B|12:00|14:15|1250|300\nCA1505|A|B|12:01|14:15|1250|300', /^时段 09:00–12:00（含起止时刻）：命中 2 班\n1\. MU5101 C→D，09:00 起飞（进入时段后 0 分）[\s\S]*2\. CA1503 A→B，12:00 起飞（进入时段后 180 分）[\s\S]*占检查航班 66\.7%/);
    expect('timetable-flight-window', '09:00-12:00\nCA1501|A|B|08:30|10:45|1250|300', '时段 09:00–12:00（含起止时刻）：没有起飞时刻落在该时段的航班（共检查 1 班）');
    bad('timetable-flight-window', '09:00-09:00\nCA1501|A|B|08:30|10:45|1250|300', /起止时刻不能相同/);
    bad('timetable-flight-window', '09:00\nCA1501|A|B|08:30|10:45|1250|300', /时段格式无效/);

    // 15 下一班航班
    match('timetable-flight-next', '23:00\nCA1501|A|B|08:30|10:45|1250|300\nMU5101|C|D|22:59|01:00|1250|280', /^当前 23:00，按等待时间升序（共 2 班）：\n1\. CA1501 A→B：08:30 起飞（次日），等待 570 分（9小时30分）\n2\. MU5101 C→D：22:59 起飞（次日），等待 1439 分（23小时59分）\n最近一班：CA1501（等待 570 分）$/);

    // 16 航班多航段
    bad('timetable-flight-legs', 'MU5101|A|B|08:00|09:00\nMU5101|C|D|10:00|11:00', /不衔接/);
    bad('timetable-flight-legs', 'MU5101|A|B|08:00|09:00\nCA1301|A|B|08:00|09:00\nMU5101|B|C|10:00|11:00', /航段须连续排列/);
    match('timetable-flight-legs', 'MU5101|A|B|23:00|00:30\nMU5101|B|C|01:10|03:00', /总历时 4小时（240 分）[\s\S]*第 1 段 A→B：23:00–00:30（次日），历时 1小时30分[\s\S]*过站 B：40 分[\s\S]*第 2 段 B→C：01:10–03:00/);
    match('timetable-flight-legs', 'MU5101|A|B|08:00|09:00\nMU5101|B|C|08:30|10:00', /过站 B：1410 分（至次日）[\s\S]*总历时 26小时（1560 分）/);
    bad('timetable-flight-legs', 'MU5101|A|B|08:00|08:00', /出发与到达时刻相同/);

    // 17 航司班次
    bad('timetable-flight-airline', 'CA1501 ZZ', /航班号格式无效：ZZ/);
    bad('timetable-flight-airline', 'ca1501 CA1501', /航班号重复：CA1501/);
    expect('timetable-flight-airline', 'ca1501 MU5101 CA1503', '共 3 个航班号，涉及 2 家航司代码\nCA：2 班（66.7%）— CA1501、CA1503\nMU：1 班（33.3%）— MU5101\n班次最多：CA（2 班）');

    // 18 航班经停站
    expect('timetable-flight-stopover', 'CA1501|A|B|-|08:30|10:45', '共 1 班：直飞 1 班（100.0%），经停 0 班（0.0%）\n全部航班均为直飞，无经停站频次可统计');
    bad('timetable-flight-stopover', 'CA1501|A|B|X,Y,Z,W|08:30|10:45', /经停站最多 3 个/);
    bad('timetable-flight-stopover', 'CA1501|A|B|X,X|08:30|10:45', /经停机场重复：X/);
    bad('timetable-flight-stopover', 'CA1501|A|B|A|08:30|10:45', /不能与出发或到达机场相同/);
    bad('timetable-flight-stopover', 'CA1501|A|B|X,|08:30|10:45', /经停机场存在空项/);

    // 19 跨日换乘间隔
    expect('timetable-transfer-gap', '08:00|08:45|45', '到达 08:00，出发 08:45（当日）；间隔 45 分，最少换乘 45 分，余量 0 分：恰好满足');
    expect('timetable-transfer-gap', '09:00|09:30|45', '到达 09:00，出发 09:30（当日）；间隔 30 分，最少换乘 45 分，余量 -15 分：不满足（少 15 分）');
    expect('timetable-transfer-gap', '08:00|08:00|45', '到达 08:00，出发 08:00（当日）；间隔 0 分，最少换乘 45 分，余量 -45 分：不满足（少 45 分）');
    expect('timetable-transfer-gap', '23:50|00:10|20', '到达 23:50，出发 次日 00:10（跨日）；间隔 20 分，最少换乘 20 分，余量 0 分：恰好满足');
    bad('timetable-transfer-gap', '08:00|09:00|721', /须在 0～720 之间/);
    bad('timetable-transfer-gap', '08:00|09:00|30\n08:00|09:00|30', /只需一行/);
    bad('timetable-transfer-gap', '08:00|09:00', /应有 3 列/);

    // 20 批量换乘
    expect('timetable-transfer-batch', 'G1|08:00|G2|08:30|A|30', '1. G1→G2 @A：到达 08:00，出发 08:30（当日），间隔 30 分，余量 0 分，可衔接（恰好满足）\n汇总：1 个换乘方案，可衔接 1 个、不可衔接 0 个，跨日 0 个；余量最小 G1→G2 @A（0 分），平均间隔 30 分');
    bad('timetable-transfer-batch', 'G1|08:00|G2|08:30|A', /应有 6 列/);

    // 21 跨日换乘日期
    match('timetable-transfer-date', '2026-03-01 08:00\n09:00|90', /最早出发 2026-03-01 09:00（当日，未跨自然日），间隔 60 分（1小时），最少换乘 90 分，余量 -30 分：不满足（少 30 分）；若按次日同一出发时刻，出发 2026-03-02 09:00，间隔 1500 分（25小时），余量 1410 分：满足/);
    expect('timetable-transfer-date', '2024-02-29 23:50\n00:10|20', '到达 2024-02-29 23:50；后程最早出发 2024-03-01 00:10（+1 天，跨 1 个自然日），间隔 20 分，最少换乘 20 分，余量 0 分：恰好满足');
    bad('timetable-transfer-date', '2026-02-29 23:50\n00:10|20', /到达日期无效/);
    bad('timetable-transfer-date', '2026-03-01 08:00', /需要两行输入/);

    // 22 联程总历时
    match('timetable-transfer-multi', 'D311|20:10|05:30\nG101|07:00|09:00', /第 1 程 D311：20:10 → 05:30（次日），历时 9小时20分（560 分）[\s\S]*换乘 1：到达 05:30 → 07:00 出发，等待 1小时30分（90 分）[\s\S]*行程合计 12小时50分（770 分）[\s\S]*等待占 11\.7%；跨日换乘 0 次/);
    match('timetable-transfer-multi', 'D311|20:10|23:50\nK101|23:00|01:00', /换乘 1：到达 23:50 → 次日 23:00 出发，等待 23小时10分（1390 分）[\s\S]*跨日换乘 1 次/);
    bad('timetable-transfer-multi', 'D311|20:10|23:50', /至少需要 2 程/);
    bad('timetable-transfer-multi', 'D311|20:10|20:10\nK101|21:00|22:00', /到达时刻与出发时刻相同/);

    // 23 最早可衔接班次
    expect('timetable-transfer-min', '10:15|45\nG103|10:40\nG107|10:50', '到达 10:15，最少换乘 45 分：没有可衔接的班次（共检查 2 班，最大间隔 35 分，来自 G107）');
    expect('timetable-transfer-min', '10:15|0\nG103|10:15\nG105|10:15', '到达 10:15，最少换乘 0 分：最早可衔接 G103（10:15 出发，当日），间隔 0 分，余量 0 分\n检查 2 班：可衔接 2 班，不可衔接 0 班；可衔接班次中最大间隔 0 分（G103）');

    // 24 最晚可衔接到达
    expect('timetable-transfer-latest', '06:15|90', '后程 06:15 出发，最少换乘 90 分 → 最晚前序到达 04:45（当日到达，与后程间隔 90 分）');
    expect('timetable-transfer-latest', '00:00|0', '后程 00:00 出发，最少换乘 0 分 → 最晚前序到达 00:00（当日到达，与后程间隔 0 分）');
    expect('timetable-transfer-latest', '00:00|1', '后程 00:00 出发，最少换乘 1 分 → 最晚前序到达 前一日 23:59（前一日到达，与后程间隔 1 分）');

    // 25 到达晚点汇总
    match('timetable-delay-summary', 'G1|08:00|08:00\nG2|09:00|09:05', /^共 2 班：早到 0 班，准点（0～5 分）2 班，晚点（超过 5 分）0 班\n正点率 100\.0%（2\/2 班到达晚点不超过 5 分，含早到）；平均到达晚点 \+2\.5 分；累计晚点 5 分（仅计正值）\n最严重晚点：G2 \+5 分；最大早到：无$/);
    match('timetable-delay-summary', 'G1|23:50|00:08\nG2|00:05|23:55', /早到 1 班，准点（0～5 分）0 班，晚点（超过 5 分）1 班[\s\S]*平均到达晚点 \+4\.0 分；累计晚点 18 分[\s\S]*最严重晚点：G1 \+18 分；最大早到：G2 -10 分/);
    match('timetable-delay-summary', 'G1|08:00|07:55\nG2|09:00|08:50', /正点率 100\.0%（2\/2 班到达晚点不超过 5 分，含早到）；平均到达晚点 -7\.5 分；累计晚点 0 分[\s\S]*最严重晚点：无（全部早到或准点）；最大早到：G2 -10 分/);

    // 26 晚点分档
    match('timetable-delay-dist', 'G1|08:00|07:55', /早到（<0 分）：1 班，占 100\.0%，累计 100\.0%[\s\S]*晚点（>5 分）合计 0 班，晚点率 0\.0%；累计晚点 0 分，最大晚点值 0 分（全部早到）/);
    match('timetable-delay-dist', 'G1|08:00|09:10\nG2|08:00|08:06', /轻度晚点（6～15 分）：1 班[\s\S]*严重晚点（>60 分）：1 班，占 50\.0%[\s\S]*最大晚点值 \+70 分（G1）/);

    // 27 晚点原因
    match('timetable-delay-cause', 'G1|乙|10\nG2|甲|10\nG3|甲|5\nG4|乙|5', /^1\. 乙：2 班，累计 15 分（50\.00%），班均 7\.5 分，最长 G1 10 分\n2\. 甲：2 班，累计 15 分（50\.00%），班均 7\.5 分，最长 G2 10 分/);
    match('timetable-delay-cause', 'G1|天气|0\nG2|其他|0', /累计 0 分；累计分钟最多 其他（0 分，0\.00%）/);
    bad('timetable-delay-cause', 'G1||10', /晚点原因不能为空/);
    bad('timetable-delay-cause', 'G1|天气|1.5', /须为整数/);

    // 28 沿途晚点
    match('timetable-delay-running', 'A|08:00|08:05\nB|09:00|08:58\nC|10:00|10:00', /2\. B：计划 09:00，实际 08:58，晚点 -2 分（较上站 -7 分，追回 7 分）\n3\. C：计划 10:00，实际 10:00，晚点 0 分（较上站 \+2 分，晚点增加 2 分）\n汇总：沿途最大晚点 \+5 分（A）；单站最大增加 \+2 分（C）；单站最大追回 7 分（B）；终到晚点 0 分/);
    match('timetable-delay-running', 'A|08:00|08:00\nB|09:00|09:00', /单站最大增加 无；单站最大追回 无；终到晚点 0 分/);
    expect('timetable-delay-running', 'A|08:00|08:05', '1. A：计划 08:00，实际 08:05，晚点 +5 分\n汇总：沿途最大晚点 +5 分（A）；单站最大增加 无；单站最大追回 无；终到晚点 +5 分');
    bad('timetable-delay-running', 'A|08:00|08:05\nA|09:00|09:05', /站名重复/);

    // 29 晚点追回
    match('timetable-delay-recover', 'G1|08:00|08:10|10:00|10:10', /持平 0 分\n汇总：1 班中追回 0 班、持平 1 班、扩大 0 班；追回合计 0 分，扩大合计 0 分，净变化 0 分；追回最多 无，扩大最多 无/);
    match('timetable-delay-recover', 'G1|23:50|00:05|01:20|01:40', /出发晚点 \+15 分，到达晚点 \+20 分，扩大 5 分/);

    // 30 晚点时段
    match('timetable-delay-period', 'G1|08:00|08:00\nG2|23:59|00:10', /早间 06–08：1 班，晚点 0 班，晚点率 0\.0%，平均晚点 0\.0 分，单班最大 0 分（G1）[\s\S]*夜间 21–23：1 班，晚点 1 班，晚点率 100\.0%，平均晚点 \+11\.0 分，单班最大 \+11 分（G2）\n汇总：2 班，晚点 1 班，晚点率 50\.0%；晚点班次最多时段 夜间 21–23（1 班）/);
    match('timetable-delay-period', 'G1|08:00|08:02\nG2|09:00|08:59', /早间 06–08：1 班，晚点 0 班，晚点率 0\.0%，平均晚点 \+2\.0 分，单班最大 \+2 分（G1）[\s\S]*汇总：2 班，晚点 0 班，晚点率 0\.0%；各时段均无晚点班次$/);

    // 31 晚点后换乘
    expect('timetable-delay-transfer', '10:15|10:05|10:50|45\n23:50|23:55|00:10|10', '1. 前序计划 10:15，实际 10:05，早点 10 分；后序 10:50 出发，实际到达后余 45 分，最少换乘 45 分，余量 0 分：仍可衔接（恰好满足）\n2. 前序计划 23:50，实际 23:55，晚点 +5 分；后序 次日 00:10 出发，实际到达后余 15 分，最少换乘 10 分，余量 5 分：仍可衔接\n汇总：2 个衔接方案，仍可衔接 2 个、已无法衔接 0 个；平均余量 2.5 分，最小余量 0 分（第 1 行），最大余量 5 分（第 2 行）');

    // 32 OD 区间客座率
    match('timetable-load-od', '定员=100\nA>B>C\nA>C|80\nA>B|30\nB>C|40', /1\. A→B：载客 110 人，客座率 110\.0%，超员 10 人\n2\. B→C：载客 120 人，客座率 120\.0%，超员 20 人[\s\S]*全程平均客座率 115\.0%（各区间载客均值 115 人 \/ 定员 100）；超 100% 区间 2 个/);
    bad('timetable-load-od', '定员=100\nA>B>C\nA>D|10', /站序中不存在下车站：D/);
    bad('timetable-load-od', '定员=100\nA>B>C\nC>A|10', /须位于下车站 A 之前/);
    bad('timetable-load-od', '定员=100\nA>B>C\nA>A|10', /上车站与下车站不能相同/);
    bad('timetable-load-od', '定员=100\nA>B>C\nA>B|10\nA>B|20', /OD 记录重复/);
    bad('timetable-load-od', '定员=100\nA>B>C', /至少需要 3 行输入/);

    // 33 里程加权
    match('timetable-load-pkm', 'A→B|100|100|0\nB→C|50.5|100|120', /汇总：里程 150\.5 km，人公里 6060，座公里 15050，里程加权客座率 40\.27%；最高区间 B→C 120\.00%，最低区间 A→B 0\.00%/);
    bad('timetable-load-pkm', 'A→B|0|100|10', /里程须在 0\.1～3000 之间/);

    // 34 车次客座率
    match('timetable-load-train', 'G1|A→B|100|120\nG1|B→C|100|80', /平均客座率 100\.0%（Σ载客 200 \/ Σ定员 200），最高 A→B 120\.0%，最低 B→C 80\.0%，超 100% 区间 1 个/);

    // 35 上下行
    match('timetable-load-direction', 'A→B|100|60|100|90', /^1\. A→B：上行 60\/100 = 60\.0%，下行 90\/100 = 90\.0%，差值 -30\.0 个百分点（下行更高）\n汇总：1 个区段，上行加权客座率 60\.00%（Σ上行载客 60 \/ Σ上行定员 100），下行加权客座率 90\.00%（Σ下行载客 90 \/ Σ下行定员 100），差值 -30\.00 个百分点（下行更高）；上行更高 0 段、下行更高 1 段、持平 0 段/);
    match('timetable-load-direction', 'A→B|200|100|300|210\nB→C|100|90|100|60', /1\. A→B：上行 100\/200 = 50\.0%，下行 210\/300 = 70\.0%[\s\S]*2\. B→C：上行 90\/100 = 90\.0%，下行 60\/100 = 60\.0%[\s\S]*上行加权客座率 63\.33%（Σ上行载客 190 \/ Σ上行定员 300），下行加权客座率 67\.50%（Σ下行载客 270 \/ Σ下行定员 400），差值 -4\.17 个百分点（下行更高）；上行更高 1 段、下行更高 1 段、持平 0 段/);

    // 36 定员调整
    match('timetable-load-resize', '300|250\nA→B|260\nB→C|0', /1\. A→B：载客 260 人，客座率 86\.67% → 104\.00%，变化 \+17\.33 个百分点，余座 40 人 → 超员 10 人\n2\. B→C：载客 0 人，客座率 0\.00% → 0\.00%，变化 0\.00 个百分点，余座 300 人 → 余座 250 人\n汇总：2 个区间，加权客座率 43\.33% → 52\.00%（Σ载客 260 人 \/ Σ新定员 500 人），上升 8\.67 个百分点；客座率上升 1 段、下降 0 段、持平 1 段；超 100% 区间 0 → 1 段/);
    bad('timetable-load-resize', '300|300\nA→B|260', /新定员与原定员相同/);
    bad('timetable-load-resize', '300|350', /至少需要 2 行输入/);

    // 37 上下车推算
    match('timetable-load-flow', '定员=100\nA|120|0\nB|0|120', /区间 A→B：载客 120 人，客座率 120\.0%，超员 20 人[\s\S]*平均区间客座率 120\.0%（区间均载 120 人 \/ 定员 100 人）；超 100% 区间 1 个/);
    bad('timetable-load-flow', '定员=100\nA|100|10\nB|0|90', /始发站 A 的下客人数须为 0，当前 10/);
    bad('timetable-load-flow', '定员=100\nA|100|0\nB|10|100', /终到站 B 的上客人数须为 0，当前 10/);
    bad('timetable-load-flow', '定员=100\nA|100|0\nB|0|90', /终到后车上仍有 10 人，上下车人数不平衡/);
    bad('timetable-load-flow', '定员=100\nA|100|0\nB|0|120', /B 下客 120 人超过到站前车上 100 人/);
    bad('timetable-load-flow', '定员=100\nA|50|0\nB|0|60\nC|0|0', /B 下客 60 人超过到站前车上 50 人/);

    // 38 席别汇总
    match('timetable-load-class', 'G1|乙|100|50\nG2|甲|100|50\nG3|丙|200|150', /^共 3 条记录，3 种席别，定员合计 400 座，售票合计 250 座，总客座率 62\.50%\n1\. 丙：定员 200 座（占 50\.00%），售票 150 座（占 60\.00%），客座率 75\.00%，超 100% 记录 0 条\n2\. 乙：[\s\S]*3\. 甲：/);
    match('timetable-load-class', 'G1|商务座|10|12', /超 100% 记录 1 条/);

    // 39 经停站频次
    match('timetable-stop-rank', 'G1|A|--|08:00|0\nG1|B|09:00|09:10|10\nG1|C|10:00|--|20', /1\. A：停靠 1 班（始发 1、终到 0、途经 0），无途经停靠，不计停站\n2\. B：停靠 1 班（始发 0、终到 0、途经 1），途经平均停站 10\.0 分，最长 10 分（G1）\n3\. C：停靠 1 班（始发 0、终到 1、途经 0）[\s\S]*途经停靠共 1 站次，平均停站 10 分/);

    // 40 经由站与里程
    match('timetable-mileage-od', '上海虹桥>北京南\n北京南|0\n济南西|406\n南京南|1023\n上海虹桥|1318', /^里程表 上海虹桥→北京南（逆向查询）：4 站 3 个区间，全程 1318 km，跨越 2 个中间站[\s\S]*2\. 南京南：里程表读数 1023 km，距起点 295 km（本区间 295 km，累计 22\.4%）[\s\S]*中间站（2 个）：南京南、济南西\n最长区间：南京南→济南西 617 km；最短区间：上海虹桥→南京南 295 km$/);
    match('timetable-mileage-od', '北京南>济南西\n北京南|0\n济南西|406\n南京南|1023', /中间站（0 个）：无/);
    bad('timetable-mileage-od', '北京南>北京南\n北京南|0\n济南西|406', /起点站与终点站不能相同/);
    bad('timetable-mileage-od', '北京南>天津南\n北京南|0\n济南西|406', /里程表中没有终点站：天津南/);
    bad('timetable-mileage-od', '天津南>北京南\n北京南|0\n济南西|406', /里程表中没有起点站：天津南/);

    if (failed) { console.error('timetable.js 自测失败：' + failed + '/' + (passed + failed)); process.exitCode = 1; }
    else console.log('timetable.js 自测通过：' + passed + ' 项断言（40 个 timetable- 工具）');
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
  if (typeof module !== 'undefined' && module.exports) module.exports = { tools: local, selfTest };
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
