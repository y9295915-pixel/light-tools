/* ball.js — 篮球、棒球、网球计分与统计（40 项，cat=life，id=ball-*）
 * 依赖全局 add(id, cat, 名称, 说明, 示例, {'计算': s => 结果})；纯离线确定性计算。
 * 输入均以逗号分隔，所有校验错误均为中文；仅做比分、命中率、攻防效率、棒球与网球技术统计。
 * 自测：node ball.js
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

  // ---------- 通用校验与格式化 ----------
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

  function twoTokens(s, labelA, labelB) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) fail('请输入：' + labelA + '、' + labelB);
    const p = raw.split(/[,，]/).map(x => x.trim());
    if (p.length !== 2) fail('需要 2 项（' + labelA + '、' + labelB + '），请用逗号分隔');
    if (!p[0]) fail(labelA + '不能为空');
    if (!p[1]) fail(labelB + '不能为空');
    return p;
  }

  function parseIntToken(token, name, min, max, unit) {
    const v = parseNumberToken(token, name);
    if (!Number.isSafeInteger(v) || v < min || v > max) fail(name + '必须是 ' + min + ' 至 ' + max + (unit || '') + ' 的整数');
    return v;
  }

  // 解析 分:秒(.小数) 或 时:分:秒(.小数)
  function parseClock(token, name) {
    const t = String(token == null ? '' : token).trim();
    const form = '分:秒（如 5:32）或时:分:秒（如 1:05:30）';
    if (!t) fail(name + '不能为空');
    const parts = t.split(':');
    if (parts.length < 2 || parts.length > 3) fail(name + '格式应为' + form);
    for (let i = 0; i < parts.length; i++) if (!parts[i].length) fail(name + '格式应为' + form);
    let h = 0, m, sec;
    if (parts.length === 2) {
      if (!INT_RE.test(parts[0]) || !SEC_RE.test(parts[1])) fail(name + '格式应为' + form);
      m = Number(parts[0]); sec = Number(parts[1]);
      if (!Number.isSafeInteger(m)) fail(name + '的分钟数过大');
      if (sec >= 60) fail(name + '的秒数必须小于 60');
    } else {
      if (!INT_RE.test(parts[0]) || !INT_RE.test(parts[1]) || !SEC_RE.test(parts[2])) fail(name + '格式应为' + form);
      h = Number(parts[0]); m = Number(parts[1]); sec = Number(parts[2]);
      if (!Number.isSafeInteger(h) || !Number.isSafeInteger(m)) fail(name + '的时或分过大');
      if (m >= 60) fail(name + '的分钟数必须小于 60');
      if (sec >= 60) fail(name + '的秒数必须小于 60');
    }
    const total = h * 3600 + m * 60 + sec;
    if (!Number.isFinite(total) || total > 3599999) fail(name + '超出可计算范围');
    return total;
  }

  function fmtClock(seconds, digits) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) fail('时间计算结果无效');
    const d = digits == null ? 2 : digits;
    const scale = Math.pow(10, d);
    const units = Math.round(seconds * scale);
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

  function limitedRate(num, den, name, max) {
    const nm = checkInt(parseNumberToken(num, name[0]), name[0], 0, max, ' 次');
    const dn = checkInt(parseNumberToken(den, name[1]), name[1], 1, max, ' 次');
    if (nm > dn) fail(name[0] + '不能大于' + name[1]);
    return [nm, dn];
  }

  // ---------- 一、篮球（14 项） ----------

  // 1. 篮球比分与分差
  add('ball-basketball-score', 'life', '篮球比分与分差',
    '主队得分（0–300 的整数）、客队得分（0–300 的整数）、节次（1–10 的整数，5 起为加时赛）、本节剩余时间（分:秒，0:00–12:00）逗号分隔；输出领先方与分差（分）、节次、剩余时间与两队合计得分（分）',
    '78,75,4,5:32', {
      '计算': s => {
        const p = rawFields(s, ['主队得分', '客队得分', '节次', '剩余时间']);
        const home = parseIntToken(p[0], '主队得分', 0, 300, ' 分');
        const away = parseIntToken(p[1], '客队得分', 0, 300, ' 分');
        const period = parseIntToken(p[2], '节次', 1, 10, ' 节');
        const rem = checkRange(parseClock(p[3], '剩余时间'), '剩余时间', 0, 720, ' s');
        const lead = home > away ? '主队领先 ' + (home - away) + ' 分'
          : home < away ? '客队领先 ' + (away - home) + ' 分' : '双方战平';
        const periodText = period <= 4 ? '第 ' + period + ' 节' : '加时赛第 ' + (period - 4) + ' 节';
        return '主队 ' + home + ' - ' + away + ' 客队，' + lead + '；' + periodText + '剩余 ' +
          fmtClock(rem) + '；两队合计 ' + (home + away) + ' 分';
      }
    });

  // 2. 篮球追分需求
  add('ball-basketball-comeback', 'life', '篮球追分需求',
    '己方得分（0–300 的整数）、对方得分（0–300 的整数）、剩余时间（分:秒，0:01–12:00）逗号分隔；落后时输出分差（分）、追平所需每分钟净得分（分/分钟）、追平与反超所需的最少两分球或三分球数（个，假设对方不再得分）；领先或战平显示无需追分',
    '72,81,6:30', {
      '计算': s => {
        const p = rawFields(s, ['己方得分', '对方得分', '剩余时间']);
        const own = parseIntToken(p[0], '己方得分', 0, 300, ' 分');
        const opp = parseIntToken(p[1], '对方得分', 0, 300, ' 分');
        const rem = checkRange(parseClock(p[2], '剩余时间'), '剩余时间', 1, 720, ' s');
        const deficit = opp - own;
        if (deficit <= 0) {
          return (deficit === 0 ? '当前战平' : '当前领先 ' + (-deficit) + ' 分') + '，剩余 ' +
            fmtClock(rem) + '；无需追分';
        }
        const rate = deficit / (rem / 60);
        const twoTie = Math.ceil(deficit / 2), threeTie = Math.ceil(deficit / 3);
        const twoLead = Math.floor(deficit / 2) + 1, threeLead = Math.floor(deficit / 3) + 1;
        return '落后 ' + deficit + ' 分，剩余 ' + fmtClock(rem) + '；追平需每分钟净得 ' + fmt(rate, 2) +
          ' 分；追平至少需 ' + twoTie + ' 个两分球或 ' + threeTie + ' 个三分球，反超至少需 ' + twoLead +
          ' 个两分球或 ' + threeLead + ' 个三分球（假设对方不再得分）';
      }
    });

  // 3. 真实命中率 TS%
  add('ball-basketball-ts', 'life', '真实命中率',
    '得分（0–300 的整数，且不超过 3 × 运动战出手 + 罚球出手）、运动战出手（1–200 的整数）、罚球出手（0–100 的整数）逗号分隔；TS% = 得分 ÷ [2 × (运动战出手 + 0.44 × 罚球出手)] × 100%，输出百分比（%）',
    '47,32,18', {
      '计算': s => {
        const p = nums(s, ['得分', '运动战出手', '罚球出手']);
        const pts = checkInt(p[0], '得分', 0, 300, ' 分');
        const fga = checkInt(p[1], '运动战出手', 1, 200, ' 次');
        const fta = checkInt(p[2], '罚球出手', 0, 100, ' 次');
        if (pts > 3 * fga + fta) fail('得分不能大于 3 × 运动战出手 + 罚球出手（' + (3 * fga + fta) + ' 分）');
        const ts = pts / (2 * (fga + 0.44 * fta)) * 100;
        return '真实命中率 ' + fmt(ts, 2) + '%（得分 ' + pts + '，运动战出手 ' + fga + '，罚球出手 ' + fta + '）';
      }
    });

  // 4. 有效命中率 eFG%
  add('ball-basketball-efg', 'life', '有效命中率',
    '运动战命中（0–150 的整数）、三分命中（0–150 的整数，且不超过运动战命中）、运动战出手（1–200 的整数，且不少于运动战命中）逗号分隔；eFG% = (运动战命中 + 0.5 × 三分命中) ÷ 运动战出手 × 100%，输出百分比（%）',
    '9,4,20', {
      '计算': s => {
        const p = nums(s, ['运动战命中', '三分命中', '运动战出手']);
        const fgm = checkInt(p[0], '运动战命中', 0, 150, ' 次');
        const tpm = checkInt(p[1], '三分命中', 0, 150, ' 次');
        const fga = checkInt(p[2], '运动战出手', 1, 200, ' 次');
        if (tpm > fgm) fail('三分命中不能大于运动战命中');
        if (fgm > fga) fail('运动战命中不能大于运动战出手');
        const efg = (fgm + 0.5 * tpm) / fga * 100;
        return '有效命中率 ' + fmt(efg, 2) + '%（运动战命中 ' + fgm + '/' + fga + '，其中三分命中 ' + tpm + '）';
      }
    });

  // 5. 罚球出手率 FTR
  add('ball-basketball-ft-rate', 'life', '罚球出手率',
    '罚球出手（0–100 的整数）、运动战出手（1–200 的整数）逗号分隔；罚球出手率 = 罚球出手 ÷ 运动战出手（比值），同时输出百分比（%）与每 10 次运动战出手对应的罚球次数（次）',
    '24,80', {
      '计算': s => {
        const p = nums(s, ['罚球出手', '运动战出手']);
        const fta = checkInt(p[0], '罚球出手', 0, 100, ' 次');
        const fga = checkInt(p[1], '运动战出手', 1, 200, ' 次');
        const ratio = fta / fga;
        return '罚球出手率 ' + fmt(ratio, 3) + '（' + fmt(ratio * 100, 2) + '%），即每 10 次运动战出手约对应 ' +
          fmt(ratio * 10, 2) + ' 次罚球';
      }
    });

  // 6. 助攻失误比
  add('ball-basketball-ast-to', 'life', '助攻失误比',
    '助攻（0–100 的整数）、失误（1–100 的整数）逗号分隔；助攻失误比 = 助攻 ÷ 失误（比值）；失误至少为 1，避免除以 0',
    '15,7', {
      '计算': s => {
        const p = nums(s, ['助攻', '失误']);
        const ast = checkInt(p[0], '助攻', 0, 100, ' 次');
        const tov = checkInt(p[1], '失误', 1, 100, ' 次');
        return '助攻失误比 ' + fmt(ast / tov, 2) + '（助攻 ' + ast + ' ÷ 失误 ' + tov + '）';
      }
    });

  // 7. 前场篮板率
  add('ball-basketball-oreb-rate', 'life', '前场篮板率',
    '己方前场篮板（0–100 的整数）、对方后场篮板（0–100 的整数，两项之和须大于 0）逗号分隔；前场篮板率 = 己方前场篮板 ÷ (己方前场篮板 + 对方后场篮板) × 100%，输出百分比（%）',
    '12,30', {
      '计算': s => {
        const p = nums(s, ['己方前场篮板', '对方后场篮板']);
        const orb = checkInt(p[0], '己方前场篮板', 0, 100, ' 个');
        const drb = checkInt(p[1], '对方后场篮板', 0, 100, ' 个');
        if (orb + drb === 0) fail('己方前场篮板与对方后场篮板之和必须大于 0');
        return '前场篮板率 ' + fmt(orb / (orb + drb) * 100, 2) + '%（己方前场篮板 ' + orb + ' ÷ (' + orb +
          ' + 对方后场篮板 ' + drb + ')）';
      }
    });

  // 8. 每百回合得分 ORtg
  add('ball-basketball-ortg', 'life', '每百回合得分',
    '得分（0–300 的整数）、运动战出手（1–200 的整数）、罚球出手（0–100 的整数）、前场篮板（0–100 的整数）、失误（0–100 的整数）逗号分隔；估算回合 = 运动战出手 + 0.44 × 罚球出手 − 前场篮板 + 失误（回合），每百回合得分 = 100 × 得分 ÷ 估算回合（分）',
    '112,88,20,10,14', {
      '计算': s => {
        const p = nums(s, ['得分', '运动战出手', '罚球出手', '前场篮板', '失误']);
        const pts = checkInt(p[0], '得分', 0, 300, ' 分');
        const fga = checkInt(p[1], '运动战出手', 1, 200, ' 次');
        const fta = checkInt(p[2], '罚球出手', 0, 100, ' 次');
        const orb = checkInt(p[3], '前场篮板', 0, 100, ' 个');
        const tov = checkInt(p[4], '失误', 0, 100, ' 次');
        const poss = fga + 0.44 * fta - orb + tov;
        if (!(poss > 0)) fail('估算回合数必须大于 0，请检查出手、罚球、前场篮板与失误');
        const ortg = 100 * pts / poss;
        return '估算回合 ' + fmt(poss, 2) + '，每百回合得分 ' + fmt(ortg, 2) + ' 分（得分 ' + pts +
          '，公式：100 × 得分 ÷ 估算回合）';
      }
    });

  // 9. 每百回合失分 DRtg
  add('ball-basketball-drtg', 'life', '每百回合失分',
    '对方得分（0–300 的整数）、对方运动战出手（1–200 的整数）、对方罚球出手（0–100 的整数）、对方前场篮板（0–100 的整数）、对方失误（0–100 的整数）逗号分隔；对方估算回合 = 对方运动战出手 + 0.44 × 对方罚球出手 − 对方前场篮板 + 对方失误（回合），每百回合失分 = 100 × 对方得分 ÷ 对方估算回合（分）',
    '104,82,18,9,13', {
      '计算': s => {
        const p = nums(s, ['对方得分', '对方运动战出手', '对方罚球出手', '对方前场篮板', '对方失误']);
        const pts = checkInt(p[0], '对方得分', 0, 300, ' 分');
        const fga = checkInt(p[1], '对方运动战出手', 1, 200, ' 次');
        const fta = checkInt(p[2], '对方罚球出手', 0, 100, ' 次');
        const orb = checkInt(p[3], '对方前场篮板', 0, 100, ' 个');
        const tov = checkInt(p[4], '对方失误', 0, 100, ' 次');
        const poss = fga + 0.44 * fta - orb + tov;
        if (!(poss > 0)) fail('对方估算回合数必须大于 0，请检查对方出手、罚球、前场篮板与失误');
        const drtg = 100 * pts / poss;
        return '对方估算回合 ' + fmt(poss, 2) + '，每百回合失分 ' + fmt(drtg, 2) + ' 分（对方得分 ' + pts +
          '，公式：100 × 对方得分 ÷ 对方估算回合）';
      }
    });

  // 10. 比赛回合节奏 Pace
  add('ball-basketball-pace', 'life', '比赛回合节奏',
    '运动战出手（1–200 的整数）、罚球出手（0–100 的整数）、前场篮板（0–100 的整数）、失误（0–100 的整数）、统计时长（分钟，0.5–60）逗号分隔；估算回合 = 运动战出手 + 0.44 × 罚球出手 − 前场篮板 + 失误（回合），节奏 = 估算回合 × 48 ÷ 统计时长（回合/48 分钟）',
    '88,20,10,14,48', {
      '计算': s => {
        const p = nums(s, ['运动战出手', '罚球出手', '前场篮板', '失误', '统计时长']);
        const fga = checkInt(p[0], '运动战出手', 1, 200, ' 次');
        const fta = checkInt(p[1], '罚球出手', 0, 100, ' 次');
        const orb = checkInt(p[2], '前场篮板', 0, 100, ' 个');
        const tov = checkInt(p[3], '失误', 0, 100, ' 次');
        const minutes = checkRange(p[4], '统计时长', 0.5, 60, ' 分钟');
        const poss = fga + 0.44 * fta - orb + tov;
        if (!(poss > 0)) fail('估算回合数必须大于 0，请检查出手、罚球、前场篮板与失误');
        const pace = poss * 48 / minutes;
        return '估算回合 ' + fmt(poss, 2) + '；每 48 分钟节奏 ' + fmt(pace, 2) + ' 回合（实际统计时长 ' +
          fmt(minutes, 2) + ' 分钟）';
      }
    });

  // 11. 三分出手占比
  add('ball-basketball-three-rate', 'life', '三分出手占比',
    '三分出手（0–150 的整数，且不超过运动战出手）、运动战出手（1–200 的整数）逗号分隔；输出三分出手占比（%）及两分出手次数（次）',
    '17,40', {
      '计算': s => {
        const p = nums(s, ['三分出手', '运动战出手']);
        const tpa = checkInt(p[0], '三分出手', 0, 150, ' 次');
        const fga = checkInt(p[1], '运动战出手', 1, 200, ' 次');
        if (tpa > fga) fail('三分出手不能大于运动战出手');
        return '三分出手占比 ' + fmt(tpa / fga * 100, 2) + '%（三分出手 ' + tpa + ' ÷ 运动战出手 ' + fga +
          '）；两分出手 ' + (fga - tpa) + ' 次';
      }
    });

  // 12. 篮球单场表现值 Game Score
  add('ball-basketball-game-score', 'life', '篮球单场表现值',
    '按顺序输入 12 项整数（逗号分隔）：得分、运动战命中、运动战出手、罚球命中、罚球出手、前场篮板、后场篮板、抢断、助攻、盖帽、犯规、失误；得分须在 2 × 运动战命中 + 罚球命中 至 3 × 运动战命中 + 罚球命中 之间；表现值 = 得分 + 0.4 × 运动战命中 − 0.7 × 运动战出手 − 0.4 × (罚球出手 − 罚球命中) + 0.7 × 前场篮板 + 0.3 × 后场篮板 + 抢断 + 0.7 × 助攻 + 0.7 × 盖帽 − 0.4 × 犯规 − 失误（分）',
    '28,9,19,8,9,2,5,2,6,1,3,3', {
      '计算': s => {
        const names = ['得分', '运动战命中', '运动战出手', '罚球命中', '罚球出手', '前场篮板', '后场篮板', '抢断', '助攻', '盖帽', '犯规', '失误'];
        const p = nums(s, names).map((v, i) => checkInt(v, names[i], 0, 200, i === 0 ? ' 分' : ' 次'));
        const pts = p[0], fgm = p[1], fga = p[2], ftm = p[3], fta = p[4], orb = p[5], drb = p[6];
        const stl = p[7], ast = p[8], blk = p[9], pf = p[10], tov = p[11];
        if (fga < 1) fail('运动战出手必须在 1 至 200 次 之间');
        if (fgm > fga) fail('运动战命中不能大于运动战出手');
        if (ftm > fta) fail('罚球命中不能大于罚球出手');
        if (pts < 2 * fgm + ftm || pts > 3 * fgm + ftm) {
          fail('得分与命中数不匹配：得分应在 2 × 运动战命中 + 罚球命中（' + (2 * fgm + ftm) + ' 分）至 3 × 运动战命中 + 罚球命中（' + (3 * fgm + ftm) + ' 分）之间');
        }
        const gs = pts + 0.4 * fgm - 0.7 * fga - 0.4 * (fta - ftm) + 0.7 * orb + 0.3 * drb +
          stl + 0.7 * ast + 0.7 * blk - 0.4 * pf - tov;
        return '单场表现值 ' + fmt(gs, 2) + '（得分 ' + pts + '，命中 ' + fgm + '/' + fga + '，罚球 ' +
          ftm + '/' + fta + '，篮板 ' + orb + '+' + drb + '，助攻 ' + ast + '，抢断 ' + stl + '，盖帽 ' +
          blk + '，失误 ' + tov + '，犯规 ' + pf + '）';
      }
    });

  // 13. 篮球在场净胜分
  add('ball-basketball-plus-minus', 'life', '篮球在场净胜分',
    '在场时己方得分（0–300 的整数）、在场时对方得分（0–300 的整数）、在场时间（分钟，0.1–48）逗号分隔；在场净胜分 = 己方得分 − 对方得分（分），每 36 分钟净胜分 = 在场净胜分 ÷ 在场时间 × 36（分）',
    '58,49,28', {
      '计算': s => {
        const p = nums(s, ['在场时己方得分', '在场时对方得分', '在场时间']);
        const own = checkInt(p[0], '在场时己方得分', 0, 300, ' 分');
        const opp = checkInt(p[1], '在场时对方得分', 0, 300, ' 分');
        const minutes = checkRange(p[2], '在场时间', 0.1, 48, ' 分钟');
        const pm = own - opp;
        const per36 = pm / minutes * 36;
        return '在场净胜分 ' + signedNum(pm, 2) + ' 分；每 36 分钟净胜分 ' + signedNum(per36, 2) +
          ' 分（在场 ' + fmt(minutes, 2) + ' 分钟，己方 ' + own + '–' + opp + ' 对方）';
      }
    });

  // 14. 七场四胜赛点状态
  add('ball-basketball-series', 'life', '七场四胜赛点状态',
    'A 队胜场（0–4 的整数）、B 队胜场（0–4 的整数，不可同时为 4）逗号分隔；按七场四胜制输出大比分、领先方、赛点状态、双方晋级还需胜场（场）与系列赛最多剩余场次（场）',
    '3,2', {
      '计算': s => {
        const p = nums(s, ['A 队胜场', 'B 队胜场']);
        const a = checkInt(p[0], 'A 队胜场', 0, 4, ' 场');
        const b = checkInt(p[1], 'B 队胜场', 0, 4, ' 场');
        if (a === 4 && b === 4) fail('两队不可能同时取得 4 胜，请检查系列赛大比分');
        const games = a + b;
        if (a === 4 || b === 4) {
          return '系列赛结束：' + (a === 4 ? 'A' : 'B') + ' 队 ' + (a === 4 ? '4-' + b : '4-' + a) +
            ' 晋级（共 ' + games + ' 场）';
        }
        if (a === b) {
          return '大比分 ' + a + '-' + b + ' 战平；A、B 均需再胜 ' + (4 - a) + ' 场；最多还剩 ' + (7 - games) + ' 场';
        }
        const lead = a > b ? 'A' : 'B', lw = Math.max(a, b), tw = Math.min(a, b);
        const trail = lead === 'A' ? 'B' : 'A';
        const leadText = lw === 3
          ? ' 队 ' + lw + '-' + tw + ' 领先并握有赛点（再胜 1 场晋级）'
          : ' 队 ' + lw + '-' + tw + ' 领先，再胜 ' + (4 - lw) + ' 场晋级';
        return lead + leadText + '；' + trail + ' 队需再胜 ' + (4 - tw) + ' 场；最多还剩 ' + (7 - games) + ' 场';
      }
    });

  // ---------- 二、棒球（13 项） ----------

  function inningsText(outs) {
    const full = Math.floor(outs / 3), rem = outs % 3;
    if (rem === 0) return full + ' 局';
    return full + ' 又 ' + rem + '/3 局，棒球记法 ' + full + '.' + rem;
  }

  // 15. 棒球打击率 AVG
  add('ball-baseball-avg', 'life', '棒球打击率',
    '安打数（0–300 的整数）、打数（1–700 的整数，且不少于安打数）逗号分隔；打击率 = 安打 ÷ 打数，按三位小数输出',
    '152,487', {
      '计算': s => {
        const p = nums(s, ['安打数', '打数']);
        const h = checkInt(p[0], '安打数', 0, 300, ' 支');
        const ab = checkInt(p[1], '打数', 1, 700, ' 次');
        if (h > ab) fail('安打数不能大于打数');
        return '打击率 ' + fixed(h / ab, 3) + '（' + h + ' 安打 ÷ ' + ab + ' 打数）';
      }
    });

  // 16. 棒球上垒率 OBP
  add('ball-baseball-obp', 'life', '棒球上垒率',
    '安打（0–300）、四坏球（0–200）、触身球（0–50）、打数（1–700）、牺牲高飞球（0–50），均为整数，逗号分隔；安打不得大于打数；上垒率 = (安打 + 四坏球 + 触身球) ÷ (打数 + 四坏球 + 触身球 + 牺牲高飞球)，按三位小数输出',
    '152,65,8,487,5', {
      '计算': s => {
        const names = ['安打', '四坏球', '触身球', '打数', '牺牲高飞球'];
        const p = nums(s, names);
        const h = checkInt(p[0], names[0], 0, 300, ' 支');
        const bb = checkInt(p[1], names[1], 0, 200, ' 次');
        const hbp = checkInt(p[2], names[2], 0, 50, ' 次');
        const ab = checkInt(p[3], names[3], 1, 700, ' 次');
        const sf = checkInt(p[4], names[4], 0, 50, ' 次');
        if (h > ab) fail('安打数不能大于打数');
        const num = h + bb + hbp, den = ab + bb + hbp + sf;
        return '上垒率 ' + fixed(num / den, 3) + '（' + h + ' + ' + bb + ' + ' + hbp + ' = ' + num +
          '；分母 ' + ab + ' + ' + bb + ' + ' + hbp + ' + ' + sf + ' = ' + den + '）';
      }
    });

  // 17. 棒球长打率 SLG
  add('ball-baseball-slg', 'life', '棒球长打率',
    '打数（1–700 的整数）、一垒安打、二垒安打、三垒安打、本垒打（均为 0–300 的整数，合计不得大于打数）逗号分隔；垒打数 = 一垒 + 2 × 二垒 + 3 × 三垒 + 4 × 本垒打，长打率 = 垒打数 ÷ 打数，按三位小数输出',
    '487,98,32,4,18', {
      '计算': s => {
        const names = ['打数', '一垒安打', '二垒安打', '三垒安打', '本垒打'];
        const p = nums(s, names);
        const ab = checkInt(p[0], names[0], 1, 700, ' 次');
        const b1 = checkInt(p[1], names[1], 0, 300, ' 支');
        const b2 = checkInt(p[2], names[2], 0, 300, ' 支');
        const b3 = checkInt(p[3], names[3], 0, 300, ' 支');
        const hr = checkInt(p[4], names[4], 0, 300, ' 支');
        if (b1 + b2 + b3 + hr > ab) fail('一垒、二垒、三垒安打与本垒打之和不能大于打数');
        const tb = b1 + 2 * b2 + 3 * b3 + 4 * hr;
        return '长打率 ' + fixed(tb / ab, 3) + '；垒打数 ' + tb + '（一垒 ' + b1 + '、二垒 ' + b2 +
          '、三垒 ' + b3 + '、本垒打 ' + hr + '）';
      }
    });

  // 18. 棒球 OPS
  add('ball-baseball-ops', 'life', '棒球OPS',
    '安打（0–300）、二垒打（0–300）、三垒打（0–300）、本垒打（0–300）、四坏球（0–200）、触身球（0–50）、打数（1–700）、牺牲高飞球（0–50），均为整数，逗号分隔；长打数合计不得大于安打、安打不得大于打数；OPS = 上垒率 + 长打率，按三位小数输出',
    '152,32,4,18,65,8,487,5', {
      '计算': s => {
        const names = ['安打', '二垒打', '三垒打', '本垒打', '四坏球', '触身球', '打数', '牺牲高飞球'];
        const p = nums(s, names);
        const h = checkInt(p[0], names[0], 0, 300, ' 支');
        const b2 = checkInt(p[1], names[1], 0, 300, ' 支');
        const b3 = checkInt(p[2], names[2], 0, 300, ' 支');
        const hr = checkInt(p[3], names[3], 0, 300, ' 支');
        const bb = checkInt(p[4], names[4], 0, 200, ' 次');
        const hbp = checkInt(p[5], names[5], 0, 50, ' 次');
        const ab = checkInt(p[6], names[6], 1, 700, ' 次');
        const sf = checkInt(p[7], names[7], 0, 50, ' 次');
        if (h > ab) fail('安打数不能大于打数');
        if (b2 + b3 + hr > h) fail('二垒打、三垒打与本垒打之和不能大于安打数');
        const b1 = h - b2 - b3 - hr;
        const obp = (h + bb + hbp) / (ab + bb + hbp + sf);
        const tb = b1 + 2 * b2 + 3 * b3 + 4 * hr;
        const slg = tb / ab;
        return 'OPS ' + fixed(obp + slg, 3) + '（上垒率 ' + fixed(obp, 3) + ' + 长打率 ' + fixed(slg, 3) + '）';
      }
    });

  // 19. 棒球纯长打率 ISO
  add('ball-baseball-iso', 'life', '棒球纯长打率',
    '安打（0–300）、二垒打（0–300）、三垒打（0–300）、本垒打（0–300）、打数（1–700），均为整数，逗号分隔；长打数合计不得大于安打、安打不得大于打数；纯长打率 ISO = 长打率 − 打击率 = (二垒打 + 2 × 三垒打 + 3 × 本垒打) ÷ 打数，按三位小数输出',
    '152,32,4,18,487', {
      '计算': s => {
        const names = ['安打', '二垒打', '三垒打', '本垒打', '打数'];
        const p = nums(s, names);
        const h = checkInt(p[0], names[0], 0, 300, ' 支');
        const b2 = checkInt(p[1], names[1], 0, 300, ' 支');
        const b3 = checkInt(p[2], names[2], 0, 300, ' 支');
        const hr = checkInt(p[3], names[3], 0, 300, ' 支');
        const ab = checkInt(p[4], names[4], 1, 700, ' 次');
        if (h > ab) fail('安打数不能大于打数');
        if (b2 + b3 + hr > h) fail('二垒打、三垒打与本垒打之和不能大于安打数');
        const iso = (b2 + 2 * b3 + 3 * hr) / ab;
        return '纯长打率 ' + fixed(iso, 3) + '（长打率 ' + fixed((h + b2 + 2 * b3 + 3 * hr) / ab, 3) +
          ' − 打击率 ' + fixed(h / ab, 3) + '）';
      }
    });

  // 20. 棒球 BABIP
  add('ball-baseball-babip', 'life', '棒球BABIP',
    '安打（0–300）、本垒打（0–100）、打数（1–700）、三振（0–300）、牺牲高飞球（0–50），均为整数，逗号分隔；本垒打不得大于安打，三振 + 本垒打不得大于打数，分母须大于 0；BABIP = (安打 − 本垒打) ÷ (打数 − 三振 − 本垒打 + 牺牲高飞球)，按三位小数输出',
    '152,18,487,112,5', {
      '计算': s => {
        const names = ['安打', '本垒打', '打数', '三振', '牺牲高飞球'];
        const p = nums(s, names);
        const h = checkInt(p[0], names[0], 0, 300, ' 支');
        const hr = checkInt(p[1], names[1], 0, 100, ' 支');
        const ab = checkInt(p[2], names[2], 1, 700, ' 次');
        const so = checkInt(p[3], names[3], 0, 300, ' 次');
        const sf = checkInt(p[4], names[4], 0, 50, ' 次');
        if (hr > h) fail('本垒打数不能大于安打数');
        if (h > ab) fail('安打数不能大于打数');
        if (so + hr > ab) fail('三振数与本垒打数之和不能大于打数');
        const den = ab - so - hr + sf;
        if (!(den > 0)) fail('BABIP 分母必须大于 0，请检查打数、三振、本垒打与牺牲高飞球');
        const num = h - hr;
        return 'BABIP ' + fixed(num / den, 3) + '（(' + h + ' − ' + hr + ') ÷ (' + ab + ' − ' + so +
          ' − ' + hr + ' + ' + sf + ') = ' + num + ' ÷ ' + den + '）';
      }
    });

  // 21. 打席三振保送率
  add('ball-baseball-kbb-rate', 'life', '打席三振保送率',
    '打数（1–700）、三振（0–300）、四坏球（0–200）、触身球（0–50）、牺牲高飞球（0–50），均为整数，逗号分隔；三振不得大于打数；打席 = 打数 + 四坏球 + 触身球 + 牺牲高飞球，输出三振率（%）与保送率（%，保送只计四坏球）',
    '487,112,65,8,5', {
      '计算': s => {
        const names = ['打数', '三振', '四坏球', '触身球', '牺牲高飞球'];
        const p = nums(s, names);
        const ab = checkInt(p[0], names[0], 1, 700, ' 次');
        const so = checkInt(p[1], names[1], 0, 300, ' 次');
        const bb = checkInt(p[2], names[2], 0, 200, ' 次');
        const hbp = checkInt(p[3], names[3], 0, 50, ' 次');
        const sf = checkInt(p[4], names[4], 0, 50, ' 次');
        if (so > ab) fail('三振数不能大于打数');
        const pa = ab + bb + hbp + sf;
        return '打席 ' + pa + '：三振率 ' + fixed(so / pa * 100, 2) + '%，保送率 ' +
          fixed(bb / pa * 100, 2) + '%';
      }
    });

  // 22. 棒球防御率 ERA
  add('ball-baseball-era', 'life', '棒球防御率',
    '自责分（0–99 的整数）、出局数（1–81 的整数）逗号分隔；投球局数 = 出局数 ÷ 3，防御率 ERA = 27 × 自责分 ÷ 出局数（分/9 局）；输出防御率与棒球记法局数（如 19 个出局为 6.1 局）',
    '2,19', {
      '计算': s => {
        const p = nums(s, ['自责分', '出局数']);
        const er = checkInt(p[0], '自责分', 0, 99, ' 分');
        const outs = checkInt(p[1], '出局数', 1, 81, ' 个');
        const era = 27 * er / outs;
        return '防御率 ' + fmt(era, 2) + '（自责分 ' + er + '，' + outs + ' 个出局 = ' + inningsText(outs) + '）';
      }
    });

  // 23. 棒球 WHIP
  add('ball-baseball-whip', 'life', '棒球WHIP',
    '四坏球（0–200 的整数）、被安打（0–400 的整数）、出局数（1–81 的整数）逗号分隔；WHIP = 3 × (四坏球 + 被安打) ÷ 出局数（次/局）；输出 WHIP 与投球局数',
    '2,6,21', {
      '计算': s => {
        const p = nums(s, ['四坏球', '被安打', '出局数']);
        const bb = checkInt(p[0], '四坏球', 0, 200, ' 次');
        const h = checkInt(p[1], '被安打', 0, 400, ' 支');
        const outs = checkInt(p[2], '出局数', 1, 81, ' 个');
        const whip = 3 * (bb + h) / outs;
        return 'WHIP ' + fmt(whip, 2) + '（四坏球 ' + bb + ' + 被安打 ' + h + ' = ' + (bb + h) + '，' +
          outs + ' 个出局 = ' + inningsText(outs) + '）';
      }
    });

  // 24. 棒球 FIP
  add('ball-baseball-fip', 'life', '棒球FIP',
    '被本垒打（0–100 的整数）、四坏球（0–200 的整数）、触身球（0–50 的整数）、三振（0–300 的整数）、出局数（1–81 的整数）、FIP 常数（0–10，常见约 3.10）逗号分隔；投球局数 = 出局数 ÷ 3，FIP = [13 × 本垒打 + 3 × (四坏球 + 触身球) − 2 × 三振] ÷ 投球局数 + FIP 常数',
    '1,2,1,8,21,3.10', {
      '计算': s => {
        const names = ['被本垒打', '四坏球', '触身球', '三振', '出局数', 'FIP 常数'];
        const p = nums(s, names);
        const hr = checkInt(p[0], names[0], 0, 100, ' 支');
        const bb = checkInt(p[1], names[1], 0, 200, ' 次');
        const hbp = checkInt(p[2], names[2], 0, 50, ' 次');
        const k = checkInt(p[3], names[3], 0, 300, ' 次');
        const outs = checkInt(p[4], names[4], 1, 81, ' 个');
        const c = checkRange(p[5], names[5], 0, 10, ' 分');
        const ip = outs / 3;
        const fip = (13 * hr + 3 * (bb + hbp) - 2 * k) / ip + c;
        return 'FIP ' + fmt(fip, 2) + '（投球 ' + inningsText(outs) + '；本垒打 ' + hr + '、四坏球 ' +
          bb + '、触身球 ' + hbp + '、三振 ' + k + '；FIP 常数 ' + fmt(c, 2) + '）';
      }
    });

  // 25. 棒球守备率
  add('ball-baseball-fielding-pct', 'life', '棒球守备率',
    '刺杀数（0–1000 的整数）、助杀数（0–1000 的整数）、失误数（0–200 的整数，三项之和须大于 0）逗号分隔；守备率 = (刺杀 + 助杀) ÷ (刺杀 + 助杀 + 失误)，按三位小数输出，并给出守备机会数（次）',
    '320,45,6', {
      '计算': s => {
        const p = nums(s, ['刺杀数', '助杀数', '失误数']);
        const po = checkInt(p[0], '刺杀数', 0, 1000, ' 次');
        const a = checkInt(p[1], '助杀数', 0, 1000, ' 次');
        const e = checkInt(p[2], '失误数', 0, 200, ' 次');
        const chances = po + a + e;
        if (chances === 0) fail('刺杀、助杀与失误合计必须大于 0');
        return '守备率 ' + fixed((po + a) / chances, 3) + '（刺杀 ' + po + ' + 助杀 ' + a + ' = ' + (po + a) +
          '；失误 ' + e + '；守备机会 ' + chances + '）';
      }
    });

  // 26. 棒球期望胜率（Pythagorean）
  add('ball-baseball-pythagorean', 'life', '棒球期望胜率',
    '得分（1–2000 的整数）、失分（1–2000 的整数）、比赛场数（1–162 的整数）逗号分隔；期望胜率 = 得分^1.83 ÷ (得分^1.83 + 失分^1.83)，按三位小数输出；期望胜场 = 比赛场数 × 期望胜率（胜，保留一位小数）',
    '780,700,162', {
      '计算': s => {
        const p = nums(s, ['得分', '失分', '比赛场数']);
        const rs = checkInt(p[0], '得分', 1, 2000, ' 分');
        const ra = checkInt(p[1], '失分', 1, 2000, ' 分');
        const g = checkInt(p[2], '比赛场数', 1, 162, ' 场');
        const x = Math.pow(rs, 1.83), y = Math.pow(ra, 1.83);
        const pct = x / (x + y);
        return '期望胜率 ' + fixed(pct, 3) + '，按 ' + g + ' 场计期望胜场 ' + fixed(g * pct, 1) +
          ' 胜（得分 ' + rs + '，失分 ' + ra + '，指数 1.83）';
      }
    });

  // 27. 棒球封王魔术数
  add('ball-baseball-magic', 'life', '棒球封王魔术数',
    '领先队胜场（0–162 的整数，且不超过常规赛场数）、第二名负场（0–162 的整数，且不超过常规赛场数）、常规赛场数（1–162 的整数）逗号分隔；魔术数 M = 常规赛场数 + 1 − 领先队胜场 − 第二名负场（场），M ≤ 0 表示已锁定分区第一',
    '92,68,162', {
      '计算': s => {
        const p = nums(s, ['领先队胜场', '第二名负场', '常规赛场数']);
        const w = checkInt(p[0], '领先队胜场', 0, 162, ' 胜');
        const l = checkInt(p[1], '第二名负场', 0, 162, ' 负');
        const g = checkInt(p[2], '常规赛场数', 1, 162, ' 场');
        if (w > g) fail('领先队胜场不能大于常规赛场数');
        if (l > g) fail('第二名负场不能大于常规赛场数');
        const m = g + 1 - w - l;
        const base = '领先队 ' + w + ' 胜，第二名 ' + l + ' 负，' + g + ' 场制';
        if (m > 0) {
          return '魔术数 M = ' + m + '（' + base + '；领先队每再胜 1 场或第二名每再负 1 场，M 减 1）';
        }
        return '魔术数 M = ' + m + '（领先队已锁定分区第一；' + base + '）';
      }
    });

  // ---------- 三、网球（13 项） ----------

  // 28. 网球单局计分
  add('ball-tennis-game-score', 'life', '网球单局计分',
    '发球方已得分数（0–99 的整数）、接发球方已得分数（0–99 的整数）逗号分隔；按 0、15、30、40、AD 与平分（Deuce）规则输出单局比分状态、局点或破发点；若一方已领先至少 2 分且达到 4 分，视为该局已结束并报错',
    '3,2', {
      '计算': s => {
        const p = nums(s, ['发球方得分', '接发球方得分']);
        const a = checkInt(p[0], '发球方得分', 0, 99, ' 分');
        const b = checkInt(p[1], '接发球方得分', 0, 99, ' 分');
        if ((a >= 4 || b >= 4) && Math.abs(a - b) >= 2) {
          fail('该局已结束（发球方 ' + a + ' - ' + b + ' 接发球方），请检查单局得分');
        }
        const labels = ['0', '15', '30', '40'];
        if (a === b && a >= 3) {
          if (a === 3) return '发球方 40 - 40 接发球方：平分（Deuce）';
          return '发球方 40 - 40 接发球方：平分（Deuce，当前各得 ' + a + ' 分）';
        }
        if (a >= 4 && a - b === 1) {
          return '发球方 AD - 40 接发球方：发球方占先，握有局点（小分 ' + a + '-' + b + '）';
        }
        if (b >= 4 && b - a === 1) {
          return '发球方 40 - AD 接发球方：接发球方占先，发球方面临破发点（小分 ' + a + '-' + b + '）';
        }
        const aText = labels[a], bText = labels[b];
        let state = '继续进行';
        if (a === 3) state = '发球方局点';
        else if (b === 3) state = '接发球方局点（破发点）';
        return '发球方 ' + aText + ' - ' + bText + ' 接发球方：' + state;
      }
    });

  // 29. 网球抢七计分
  add('ball-tennis-tiebreak', 'life', '网球抢七计分',
    'A 方已得分数（0–99 的整数）、B 方已得分数（0–99 的整数）、目标分（7 或 10 的整数，7 为抢七、10 为抢十）逗号分隔；输出当前比分、平分或占先状态及再得一分即可赢下本局的一方；已结束时（一方达到目标分且领先 2 分及以上）报错',
    '6,5,7', {
      '计算': s => {
        const p = nums(s, ['A 方得分', 'B 方得分', '目标分']);
        const a = checkInt(p[0], 'A 方得分', 0, 99, ' 分');
        const b = checkInt(p[1], 'B 方得分', 0, 99, ' 分');
        const target = checkInt(p[2], '目标分', 7, 10, ' 分');
        if (target !== 7 && target !== 10) fail('目标分只能为 7（抢七）或 10（抢十）');
        const gameName = target === 7 ? '抢七' : '抢十';
        if ((a >= target || b >= target) && Math.abs(a - b) >= 2) {
          fail('该' + gameName + '已结束（A ' + a + ' - ' + b + ' B），请检查得分');
        }
        let state;
        if (a === b) {
          state = a >= target - 1 ? '平分（' + a + ' - ' + b + '，需净胜 2 分）'
            : 'A ' + a + ' - ' + b + ' B，继续进行';
        } else if (Math.max(a, b) >= target - 1) {
          const lead = a > b ? 'A' : 'B';
          state = 'A ' + a + ' - ' + b + ' B，' + lead + (Math.min(a,b) >= target - 1 ? ' 占先，' : ' ') +
            '再得 1 分即可赢下' + gameName;
        } else {
          state = 'A ' + a + ' - ' + b + ' B，继续进行';
        }
        return gameName + '（' + target + ' 分制）：' + state;
      }
    });

  // 30. 网球抢七发球轮换
  add('ball-tennis-service-turn', 'life', '网球抢七发球轮换',
    '首发方（A 或 B）、已打总分（0–99 的整数）、目标分（7 或 10 的整数）逗号分隔；抢七/抢十第 1 分由首发方发球，之后每 2 分换发；输出下一分（第几分）的发球方、前 7 或 10 分的发球顺序及换边提示（每 6 分换边）',
    'A,6,7', {
      '计算': s => {
        const p = rawFields(s, ['首发方', '已打总分', '目标分']);
        const first = p[0].toUpperCase();
        if (first !== 'A' && first !== 'B') fail('首发方只能填 A 或 B');
        const played = parseIntToken(p[1], '已打总分', 0, 99, ' 分');
        const target = parseNumberToken(p[2], '目标分');
        if (target !== 7 && target !== 10) fail('目标分只能为 7（抢七）或 10（抢十）');
        const other = first === 'A' ? 'B' : 'A';
        const serverFor = point => {
          if (point === 1) return first;
          return Math.floor((point - 2) / 2) % 2 === 0 ? other : first;
        };
        const nextPoint = played + 1;
        const server = serverFor(nextPoint);
        const seq = [];
        for (let i = 1; i <= target; i++) seq.push(i + '-' + serverFor(i));
        const label = target === 7 ? '抢七' : '抢十';
        let endText;
        if (played > 0 && played % 6 === 0) endText = '已到换边节点（已打 ' + played + ' 分）';
        else {
          const nextEnd = (Math.floor(played / 6) + 1) * 6;
          endText = '距下次换边还有 ' + (nextEnd - played) + ' 分';
        }
        return '第 ' + nextPoint + ' 分由 ' + server + ' 发球（' + (server === first ? '首发方' : '另一方') +
          '）；' + label + '前 ' + target + ' 分发球顺序：' + seq.join('、') + '；' + endText;
      }
    });

  // 31. 网球盘分与局分
  add('ball-tennis-set-score', 'life', '网球盘分与局分',
    'A 已赢盘数（0–3 的整数）、B 已赢盘数（0–3 的整数）、A 当前盘局数（0–7 的整数）、B 当前盘局数（0–7 的整数）、赛制（3 或 5 的整数）逗号分隔；单盘先到 6 局且净胜 2 局，或 6-6 后先到 7 局且净胜 2 局（7-5、7-6）为胜；当前盘若已结束自动计入盘分，比赛已结束时当前盘局分应为 0-0；输出盘分状态、夺冠所需剩余盘数（盘）',
    '1,1,6,4,3', {
      '计算': s => {
        const p = nums(s, ['A 已赢盘数', 'B 已赢盘数', 'A 当前盘局数', 'B 当前盘局数', '赛制']);
        const a = checkInt(p[0], 'A 已赢盘数', 0, 3, ' 盘');
        const b = checkInt(p[1], 'B 已赢盘数', 0, 3, ' 盘');
        const ga = checkInt(p[2], 'A 当前盘局数', 0, 7, ' 局');
        const gb = checkInt(p[3], 'B 当前盘局数', 0, 7, ' 局');
        const bestOf = checkInt(p[4], '赛制', 3, 5, ' 盘');
        if (bestOf !== 3 && bestOf !== 5) fail('赛制只能为 3（三盘两胜）或 5（五盘两胜）');
        if (ga === 7 && gb === 7) fail('当前盘局分不能为 7-7，请检查局数');
        const need = bestOf === 3 ? 2 : 3;
        const name = bestOf === 3 ? '三盘两胜' : '五盘两胜';
        if (a > need || b > need) fail('已赢盘数不能超过' + name + '所需的 ' + need + ' 盘');
        if (a === need && b === need) fail('双方不可能同时达到 ' + need + ' 盘，请检查已赢盘数');
        if (a >= need || b >= need) {
          if (ga !== 0 || gb !== 0) fail('比赛已结束，当前盘局分应为 0,0');
          return '系列赛已结束：' + (a > b ? 'A' : 'B') + ' 获胜（大比分 ' + a + '-' + b + '，' + name + '）';
        }
        let setWinner = null;
        if ((ga >= 6 && ga - gb >= 2) || (ga === 7 && gb === 6)) setWinner = 'A';
        else if ((gb >= 6 && gb - ga >= 2) || (gb === 7 && ga === 6)) setWinner = 'B';
        if (setWinner) {
          const na = a + (setWinner === 'A' ? 1 : 0), nb = b + (setWinner === 'B' ? 1 : 0);
          const setScore = setWinner === 'A' ? ga + '-' + gb : gb + '-' + ga;
          if (na >= need || nb >= need) {
            return setWinner + ' 以局分 ' + setScore + ' 拿下当前盘；大比分 ' + na + '-' + nb + '，' +
              (na > nb ? 'A' : 'B') + ' 获胜（' + name + '）';
          }
          const lead = na > nb ? 'A 领先' : na < nb ? 'B 领先' : '双方战平';
          return setWinner + ' 以局分 ' + setScore + ' 拿下当前盘；大比分 ' + na + '-' + nb + '，' + lead +
            '；A 再赢 ' + (need - na) + ' 盘、B 再赢 ' + (need - nb) + ' 盘可夺冠（' + name + '）';
        }
        let setState;
        if (ga === 6 && gb === 6) setState = '6-6，将进入抢七';
        else if (ga === 6 && gb === 5) setState = 'A 以 6-5 领先并握有盘点';
        else if (gb === 6 && ga === 5) setState = 'B 以 6-5 领先并握有盘点';
        else if (ga === gb) setState = '局分 ' + ga + '-' + gb + ' 战平';
        else setState = (ga > gb ? 'A' : 'B') + ' 以 ' + Math.max(ga, gb) + '-' + Math.min(ga, gb) + ' 领先';
        const leadText = a > b ? 'A 领先' : a < b ? 'B 领先' : '双方战平';
        return '大比分 ' + a + '-' + b + '，当前盘 A ' + ga + ' - ' + gb + ' B（' + setState + '）；' +
          leadText + '；A 再赢 ' + (need - a) + ' 盘、B 再赢 ' + (need - b) + ' 盘可夺冠（' + name + '）';
      }
    });

  // 32. 网球逐盘比分校验
  add('ball-tennis-match-validation', 'life', '网球逐盘比分校验',
    '赛制（3 或 5）与各盘比分（如 6-4、3-6、7-6；用逗号分隔，至少 1 盘，最多 3 或 5 盘）依次输入；有效盘终局限于 6-0 至 6-4、7-5、7-6 及其反向；校验每盘合法性、比赛是否已结束及是否多填盘分，输出胜者与盘分、总游戏局（局）、抢七盘数（盘）及最长盘（局）',
    '3,6-4,3-6,7-6', {
      '计算': s => {
        const raw = String(s == null ? '' : s).trim();
        if (!raw) fail('请输入赛制与各盘比分');
        const parts = raw.split(/[,，]/).map(x => x.trim());
        for (let i = 0; i < parts.length; i++) if (!parts[i]) fail('第 ' + (i + 1) + ' 项不能为空');
        const bestOf = parseIntToken(parts[0], '赛制', 3, 5, ' 盘');
        if (bestOf !== 3 && bestOf !== 5) fail('赛制只能为 3（三盘两胜）或 5（五盘两胜）');
        const maxSets = bestOf, need = bestOf === 3 ? 2 : 3;
        const name = bestOf === 3 ? '三盘两胜' : '五盘两胜';
        const tokens = parts.slice(1);
        if (tokens.length < 1) fail('至少输入 1 盘比分，如 6-4');
        if (tokens.length > maxSets) fail(name + '最多输入 ' + maxSets + ' 盘比分，当前为 ' + tokens.length + ' 盘');
        let winsA = 0, winsB = 0, totalGames = 0, longest = -1, longestI = 0;
        const setList = [], tiebreaks = [];
        for (let i = 0; i < tokens.length; i++) {
          if (winsA >= need || winsB >= need) fail('第 ' + (i + 1) + ' 盘前比赛已结束，不应再有后续盘分');
          const m = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(tokens[i]);
          if (!m) fail('第 ' + (i + 1) + ' 盘格式应为 胜局-负局（如 6-4）');
          const ga = Number(m[1]), gb = Number(m[2]);
          if (!Number.isSafeInteger(ga) || !Number.isSafeInteger(gb) || ga < 0 || gb < 0 || ga > 7 || gb > 7) {
            fail('第 ' + (i + 1) + ' 盘局数必须为 0 至 7 的整数');
          }
          const validA = (ga === 6 && gb <= 4) || (ga === 7 && (gb === 5 || gb === 6));
          const validB = (gb === 6 && ga <= 4) || (gb === 7 && (ga === 5 || ga === 6));
          if (!validA && !validB) {
            fail('第 ' + (i + 1) + ' 盘比分 ' + ga + '-' + gb + ' 不是有效的网球盘终局（有效为 6-0 至 6-4、7-5、7-6 及其反向）');
          }
          if (validA) winsA++; else winsB++;
          if ((ga === 7 && gb === 6) || (gb === 7 && ga === 6)) tiebreaks.push(i + 1);
          const games = ga + gb;
          totalGames += games;
          if (games > longest) { longest = games; longestI = i; }
          setList.push(ga + '-' + gb);
        }
        const tbText = tiebreaks.length ? '抢七盘 ' + tiebreaks.length + ' 盘（第 ' + tiebreaks.join('、') + ' 盘）' : '抢七盘 0 盘';
        const longestText = '最长盘第 ' + (longestI + 1) + ' 盘（' + longest + ' 局）';
        const common = '；逐盘 ' + setList.join('、') + '；总游戏局 ' + totalGames + '，' + tbText + '，' + longestText;
        if (winsA >= need || winsB >= need) {
          return '有效：' + name + '，' + (winsA > winsB ? 'A' : 'B') + ' ' + winsA + '-' + winsB + ' 获胜' + common;
        }
        return '有效：' + name + '，比赛尚未结束，当前 A ' + winsA + ' - ' + winsB + ' B' + common +
          '；A 再赢 ' + (need - winsA) + ' 盘、B 再赢 ' + (need - winsB) + ' 盘可获胜';
      }
    });

  // 33. 网球一发进球率
  add('ball-tennis-first-serve-in', 'life', '网球一发进球率',
    '一发进球数（0–200 的整数，且不超过一发尝试数）、一发尝试数（1–200 的整数）逗号分隔；一发进球率 = 一发进球数 ÷ 一发尝试数 × 100%，并输出一发失误数（次）',
    '75,120', {
      '计算': s => {
        const p = twoTokens(s, '一发进球数', '一发尝试数');
        const r = limitedRate(p[0], p[1], ['一发进球数', '一发尝试数'], 200);
        return '一发进球率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；一发失误 ' +
          (r[1] - r[0]) + ' 次';
      }
    });

  // 34. 网球一发得分率
  add('ball-tennis-first-serve-won', 'life', '网球一发得分率',
    '一发得分数（0–200 的整数，且不超过一发进球数）、一发进球数（1–200 的整数）逗号分隔；一发得分率 = 一发得分 ÷ 一发进球 × 100%，并输出一发进球后的失分数（分）',
    '54,75', {
      '计算': s => {
        const p = twoTokens(s, '一发得分', '一发进球');
        const r = limitedRate(p[0], p[1], ['一发得分', '一发进球'], 200);
        return '一发得分率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；一发进球后失分 ' +
          (r[1] - r[0]) + ' 分';
      }
    });

  // 35. 网球二发得分率
  add('ball-tennis-second-serve-won', 'life', '网球二发得分率',
    '二发得分（0–200 的整数，且不超过二发次数）、二发次数（1–200 的整数）逗号分隔；二发得分率 = 二发得分 ÷ 二发次数 × 100%，并输出二发失分数（分）',
    '20,40', {
      '计算': s => {
        const p = twoTokens(s, '二发得分', '二发次数');
        const r = limitedRate(p[0], p[1], ['二发得分', '二发次数'], 200);
        return '二发得分率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；二发失分 ' +
          (r[1] - r[0]) + ' 分';
      }
    });

  // 36. 网球破发点兑现率
  add('ball-tennis-break-points', 'life', '网球破发点兑现率',
    '破发成功数（0–100 的整数，且不超过破发机会数）、破发机会数（1–100 的整数）逗号分隔；破发点兑现率 = 破发成功数 ÷ 破发机会数 × 100%，并输出未兑现次数（次）',
    '3,6', {
      '计算': s => {
        const p = twoTokens(s, '破发成功数', '破发机会数');
        const r = limitedRate(p[0], p[1], ['破发成功数', '破发机会数'], 100);
        return '破发点兑现率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；未兑现 ' +
          (r[1] - r[0]) + ' 次';
      }
    });

  // 37. 网球接发球得分率
  add('ball-tennis-return-points', 'life', '网球接发球得分率',
    '接发球得分（0–200 的整数，且不超过接发球总数）、接发球总数（1–200 的整数）逗号分隔；接发球得分率 = 接发球得分 ÷ 接发球总数 × 100%，并输出接发球失分数（分）',
    '84,200', {
      '计算': s => {
        const p = twoTokens(s, '接发球得分', '接发球总数');
        const r = limitedRate(p[0], p[1], ['接发球得分', '接发球总数'], 200);
        return '接发球得分率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；接发球失分 ' +
          (r[1] - r[0]) + ' 分';
      }
    });

  // 38. 网球发球局保发率
  add('ball-tennis-hold-rate', 'life', '网球发球局保发率',
    '保发局数（0–50 的整数，且不超过发球局总数）、发球局总数（1–50 的整数）逗号分隔；保发率 = 保发局数 ÷ 发球局总数 × 100%，并输出被破发局数（局）',
    '24,30', {
      '计算': s => {
        const p = twoTokens(s, '保发局数', '发球局总数');
        const r = limitedRate(p[0], p[1], ['保发局数', '发球局总数'], 50);
        return '发球局保发率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；被破发 ' +
          (r[1] - r[0]) + ' 局';
      }
    });

  // 39. 网球破发点挽救率
  add('ball-tennis-break-save-rate', 'life', '网球破发点挽救率',
    '挽救破发点数（0–100 的整数，且不超过面临破发点数）、面临破发点数（1–100 的整数）逗号分隔；破发点挽救率 = 挽救数 ÷ 面临数 × 100%，并输出被破发次数（次）',
    '8,12', {
      '计算': s => {
        const p = twoTokens(s, '挽救破发点数', '面临破发点数');
        const r = limitedRate(p[0], p[1], ['挽救破发点数', '面临破发点数'], 100);
        return '破发点挽救率 ' + fmt(r[0] / r[1] * 100, 2) + '%（' + r[0] + ' ÷ ' + r[1] + '）；被破发 ' +
          (r[1] - r[0]) + ' 次';
      }
    });

  // 40. 网球比赛用时效率
  add('ball-tennis-match-efficiency', 'life', '网球比赛用时效率',
    '比赛总用时（分钟，1–600）、总游戏局数（1–100 的整数）、总得分数（1–1000 的整数，且不少于 4 × 总局数）逗号分隔；输出平均每局用时（min/局）与平均每分用时（s/分）',
    '128,27,178', {
      '计算': s => {
        const p = nums(s, ['比赛总用时', '总游戏局数', '总得分数']);
        const minutes = checkRange(p[0], '比赛总用时', 1, 600, ' 分钟');
        const games = checkInt(p[1], '总游戏局数', 1, 100, ' 局');
        const points = checkInt(p[2], '总得分数', 1, 1000, ' 分');
        if (points < 4 * games) fail('总得分数不能少于 4 × 总局数（' + (4 * games) + ' 分，每局至少 4 分），请检查总得分或总局数');
        return '总用时 ' + fmt(minutes, 2) + ' min，' + games + ' 局、' + points + ' 分：平均每局 ' +
          fmt(minutes / games, 2) + ' min，每分 ' + fmt(minutes * 60 / points, 2) + ' s';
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
      if (!/^ball-[a-z0-9-]+$/.test(t.id) || t.cat !== 'life') bad('命名/分类不符合要求：' + t.id + ' / ' + t.cat);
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
      ['ball-basketball-score', '78,75,4,5:32', '主队 78 - 75 客队，主队领先 3 分；第 4 节剩余 5:32；两队合计 153 分'],
      ['ball-basketball-comeback', '72,81,6:30', '落后 9 分，剩余 6:30；追平需每分钟净得 1.38 分；追平至少需 5 个两分球或 3 个三分球，反超至少需 5 个两分球或 4 个三分球（假设对方不再得分）'],
      ['ball-basketball-ts', '47,32,18', '真实命中率 58.87%（得分 47，运动战出手 32，罚球出手 18）'],
      ['ball-basketball-efg', '9,4,20', '有效命中率 55%（运动战命中 9/20，其中三分命中 4）'],
      ['ball-basketball-ft-rate', '24,80', '罚球出手率 0.3（30%），即每 10 次运动战出手约对应 3 次罚球'],
      ['ball-basketball-ast-to', '15,7', '助攻失误比 2.14（助攻 15 ÷ 失误 7）'],
      ['ball-basketball-oreb-rate', '12,30', '前场篮板率 28.57%（己方前场篮板 12 ÷ (12 + 对方后场篮板 30)）'],
      ['ball-basketball-ortg', '112,88,20,10,14', '估算回合 100.8，每百回合得分 111.11 分（得分 112，公式：100 × 得分 ÷ 估算回合）'],
      ['ball-basketball-drtg', '104,82,18,9,13', '对方估算回合 93.92，每百回合失分 110.73 分（对方得分 104，公式：100 × 对方得分 ÷ 对方估算回合）'],
      ['ball-basketball-pace', '88,20,10,14,48', '估算回合 100.8；每 48 分钟节奏 100.8 回合（实际统计时长 48 分钟）'],
      ['ball-basketball-three-rate', '17,40', '三分出手占比 42.5%（三分出手 17 ÷ 运动战出手 40）；两分出手 23 次'],
      ['ball-basketball-game-score', '28,9,19,8,9,2,5,2,6,1,3,3', '单场表现值 23.5（得分 28，命中 9/19，罚球 8/9，篮板 2+5，助攻 6，抢断 2，盖帽 1，失误 3，犯规 3）'],
      ['ball-basketball-plus-minus', '58,49,28', '在场净胜分 +9 分；每 36 分钟净胜分 +11.57 分（在场 28 分钟，己方 58–49 对方）'],
      ['ball-basketball-series', '3,2', 'A 队 3-2 领先并握有赛点（再胜 1 场晋级）；B 队需再胜 2 场；最多还剩 2 场'],
      ['ball-baseball-avg', '152,487', '打击率 0.312（152 安打 ÷ 487 打数）'],
      ['ball-baseball-obp', '152,65,8,487,5', '上垒率 0.398（152 + 65 + 8 = 225；分母 487 + 65 + 8 + 5 = 565）'],
      ['ball-baseball-slg', '487,98,32,4,18', '长打率 0.505；垒打数 246（一垒 98、二垒 32、三垒 4、本垒打 18）'],
      ['ball-baseball-ops', '152,32,4,18,65,8,487,5', 'OPS 0.903（上垒率 0.398 + 长打率 0.505）'],
      ['ball-baseball-iso', '152,32,4,18,487', '纯长打率 0.193（长打率 0.505 − 打击率 0.312）'],
      ['ball-baseball-babip', '152,18,487,112,5', 'BABIP 0.370（(152 − 18) ÷ (487 − 112 − 18 + 5) = 134 ÷ 362）'],
      ['ball-baseball-kbb-rate', '487,112,65,8,5', '打席 565：三振率 19.82%，保送率 11.50%'],
      ['ball-baseball-era', '2,19', '防御率 2.84（自责分 2，19 个出局 = 6 又 1/3 局，棒球记法 6.1）'],
      ['ball-baseball-whip', '2,6,21', 'WHIP 1.14（四坏球 2 + 被安打 6 = 8，21 个出局 = 7 局）'],
      ['ball-baseball-fip', '1,2,1,8,21,3.10', 'FIP 3.96（投球 7 局；本垒打 1、四坏球 2、触身球 1、三振 8；FIP 常数 3.1）'],
      ['ball-baseball-fielding-pct', '320,45,6', '守备率 0.984（刺杀 320 + 助杀 45 = 365；失误 6；守备机会 371）'],
      ['ball-baseball-pythagorean', '780,700,162', '期望胜率 0.549，按 162 场计期望胜场 89.0 胜（得分 780，失分 700，指数 1.83）'],
      ['ball-baseball-magic', '92,68,162', '魔术数 M = 3（领先队 92 胜，第二名 68 负，162 场制；领先队每再胜 1 场或第二名每再负 1 场，M 减 1）'],
      ['ball-tennis-game-score', '3,2', '发球方 40 - 30 接发球方：发球方局点'],
      ['ball-tennis-tiebreak', '6,5,7', '抢七（7 分制）：A 6 - 5 B，A 再得 1 分即可赢下抢七'],
      ['ball-tennis-service-turn', 'A,6,7', '第 7 分由 B 发球（另一方）；抢七前 7 分发球顺序：1-A、2-B、3-B、4-A、5-A、6-B、7-B；已到换边节点（已打 6 分）'],
      ['ball-tennis-set-score', '1,1,6,4,3', 'A 以局分 6-4 拿下当前盘；大比分 2-1，A 获胜（三盘两胜）'],
      ['ball-tennis-match-validation', '3,6-4,3-6,7-6', '有效：三盘两胜，A 2-1 获胜；逐盘 6-4、3-6、7-6；总游戏局 32，抢七盘 1 盘（第 3 盘），最长盘第 3 盘（13 局）'],
      ['ball-tennis-first-serve-in', '75,120', '一发进球率 62.5%（75 ÷ 120）；一发失误 45 次'],
      ['ball-tennis-first-serve-won', '54,75', '一发得分率 72%（54 ÷ 75）；一发进球后失分 21 分'],
      ['ball-tennis-second-serve-won', '20,40', '二发得分率 50%（20 ÷ 40）；二发失分 20 分'],
      ['ball-tennis-break-points', '3,6', '破发点兑现率 50%（3 ÷ 6）；未兑现 3 次'],
      ['ball-tennis-return-points', '84,200', '接发球得分率 42%（84 ÷ 200）；接发球失分 116 分'],
      ['ball-tennis-hold-rate', '24,30', '发球局保发率 80%（24 ÷ 30）；被破发 6 局'],
      ['ball-tennis-break-save-rate', '8,12', '破发点挽救率 66.67%（8 ÷ 12）；被破发 4 次'],
      ['ball-tennis-match-efficiency', '128,27,178', '总用时 128 min，27 局、178 分：平均每局 4.74 min，每分 43.15 s']
    ];
    cases.forEach(c => expect(c[0], c[1], c[2], '示例 ' + c[0]));

    // 边界、特殊分支与等值情形
    expect('ball-basketball-score', '75,75,4,0:00', '主队 75 - 75 客队，双方战平；第 4 节剩余 0:00；两队合计 150 分', '战平且时间到 0');
    expect('ball-basketball-score', '90,88,5,2:05', '主队 90 - 88 客队，主队领先 2 分；加时赛第 1 节剩余 2:05；两队合计 178 分', '加时赛');
    expect('ball-basketball-score', '70,80,4,1:00', '主队 70 - 80 客队，客队领先 10 分；第 4 节剩余 1:00；两队合计 150 分', '客队领先');
    expect('ball-basketball-comeback', '80,75,6:30', '当前领先 5 分，剩余 6:30；无需追分', '领先无需追分');
    expect('ball-basketball-comeback', '75,75,6:30', '当前战平，剩余 6:30；无需追分', '战平无需追分');
    expect('ball-basketball-comeback', '80,81,0:30', '落后 1 分，剩余 0:30；追平需每分钟净得 2 分；追平至少需 1 个两分球或 1 个三分球，反超至少需 1 个两分球或 1 个三分球（假设对方不再得分）', '落后 1 分');
    expect('ball-basketball-ts', '4,1,2', '真实命中率 106.38%（得分 4，运动战出手 1，罚球出手 2）', 'TS% 可超过 100%');
    expect('ball-basketball-efg', '9,3,20', '有效命中率 52.5%（运动战命中 9/20，其中三分命中 3）', '含半分命中');
    expect('ball-basketball-ft-rate', '0,80', '罚球出手率 0（0%），即每 10 次运动战出手约对应 0 次罚球', '零罚球');
    expect('ball-basketball-ast-to', '0,1', '助攻失误比 0（助攻 0 ÷ 失误 1）', '零助攻');
    expect('ball-basketball-oreb-rate', '12,0', '前场篮板率 100%（己方前场篮板 12 ÷ (12 + 对方后场篮板 0)）', '对方零后场篮板');
    expect('ball-basketball-ortg', '0,1,0,0,0', '估算回合 1，每百回合得分 0 分（得分 0，公式：100 × 得分 ÷ 估算回合）', '零得分');
    expect('ball-basketball-drtg', '0,1,0,0,0', '对方估算回合 1，每百回合失分 0 分（对方得分 0，公式：100 × 对方得分 ÷ 对方估算回合）', '零失分');
    expect('ball-basketball-pace', '88,20,10,14,40', '估算回合 100.8；每 48 分钟节奏 120.96 回合（实际统计时长 40 分钟）', '40 分钟折算');
    expect('ball-basketball-three-rate', '40,40', '三分出手占比 100%（三分出手 40 ÷ 运动战出手 40）；两分出手 0 次', '全部三分出手');
    expect('ball-basketball-game-score', '0,0,1,0,0,0,0,0,0,0,0,0', '单场表现值 -0.7（得分 0，命中 0/1，罚球 0/0，篮板 0+0，助攻 0，抢断 0，盖帽 0，失误 0，犯规 0）', '零命中表现值');
    expect('ball-basketball-plus-minus', '45,58,20', '在场净胜分 -13 分；每 36 分钟净胜分 -23.4 分（在场 20 分钟，己方 45–58 对方）', '负净胜分');
    expect('ball-basketball-series', '4,2', '系列赛结束：A 队 4-2 晋级（共 6 场）', '系列赛已结束');
    expect('ball-basketball-series', '2,2', '大比分 2-2 战平；A、B 均需再胜 2 场；最多还剩 3 场', '系列赛战平');
    expect('ball-basketball-series', '0,3', 'B 队 3-0 领先并握有赛点（再胜 1 场晋级）；A 队需再胜 4 场；最多还剩 4 场', 'B 队赛点');
    expect('ball-baseball-avg', '0,10', '打击率 0.000（0 安打 ÷ 10 打数）', '零安打');
    expect('ball-baseball-obp', '0,0,0,1,0', '上垒率 0.000（0 + 0 + 0 = 0；分母 1 + 0 + 0 + 0 = 1）', '零上垒');
    expect('ball-baseball-slg', '100,0,0,0,50', '长打率 2.000；垒打数 200（一垒 0、二垒 0、三垒 0、本垒打 50）', '全部安打为本垒打');
    expect('ball-baseball-ops', '0,0,0,0,0,0,1,0', 'OPS 0.000（上垒率 0.000 + 长打率 0.000）', 'OPS 为零');
    expect('ball-baseball-iso', '100,0,0,0,400', '纯长打率 0.000（长打率 0.250 − 打击率 0.250）', '纯长打率为零');
    expect('ball-baseball-babip', '120,0,400,100,4', 'BABIP 0.395（(120 − 0) ÷ (400 − 100 − 0 + 4) = 120 ÷ 304）', '无本垒打');
    expect('ball-baseball-kbb-rate', '100,0,0,0,0', '打席 100：三振率 0.00%，保送率 0.00%', '无三振无保送');
    expect('ball-baseball-era', '2,20', '防御率 2.7（自责分 2，20 个出局 = 6 又 2/3 局，棒球记法 6.2）', '两个出局记法');
    expect('ball-baseball-era', '0,21', '防御率 0（自责分 0，21 个出局 = 7 局）', '零自责分整局');
    expect('ball-baseball-whip', '0,0,21', 'WHIP 0（四坏球 0 + 被安打 0 = 0，21 个出局 = 7 局）', '零被上垒');
    expect('ball-baseball-fip', '0,0,0,8,21,3.10', 'FIP 0.81（投球 7 局；本垒打 0、四坏球 0、触身球 0、三振 8；FIP 常数 3.1）', 'FIP 可为负分项');
    expect('ball-baseball-fielding-pct', '320,45,0', '守备率 1.000（刺杀 320 + 助杀 45 = 365；失误 0；守备机会 365）', '零失误');
    expect('ball-baseball-pythagorean', '700,700,162', '期望胜率 0.500，按 162 场计期望胜场 81.0 胜（得分 700，失分 700，指数 1.83）', '得失分相同');
    expect('ball-baseball-magic', '96,67,162', '魔术数 M = 0（领先队已锁定分区第一；领先队 96 胜，第二名 67 负，162 场制）', '魔术数为零');
    expect('ball-baseball-magic', '96,69,162', '魔术数 M = -2（领先队已锁定分区第一；领先队 96 胜，第二名 69 负，162 场制）', '魔术数为负');
    expect('ball-tennis-game-score', '4,4', '发球方 40 - 40 接发球方：平分（Deuce，当前各得 4 分）', '多次平分');
    expect('ball-tennis-game-score', '4,3', '发球方 AD - 40 接发球方：发球方占先，握有局点（小分 4-3）', '发球方占先');
    expect('ball-tennis-game-score', '3,4', '发球方 40 - AD 接发球方：接发球方占先，发球方面临破发点（小分 3-4）', '接发球方占先');
    expect('ball-tennis-game-score', '2,3', '发球方 30 - 40 接发球方：接发球方局点（破发点）', '接发球方局点');
    expect('ball-tennis-game-score', '1,0', '发球方 15 - 0 接发球方：继续进行', '普通进行中');
    expect('ball-tennis-tiebreak', '6,6,7', '抢七（7 分制）：平分（6 - 6，需净胜 2 分）', '抢七平分');
    expect('ball-tennis-tiebreak', '9,8,10', '抢十（10 分制）：A 9 - 8 B，A 再得 1 分即可赢下抢十', '抢十局点');
    expect('ball-tennis-tiebreak', '7,6,7', '抢七（7 分制）：A 7 - 6 B，A 占先，再得 1 分即可赢下抢七', '抢七占先');
    expect('ball-tennis-tiebreak', '6,4,7', '抢七（7 分制）：A 6 - 4 B，A 再得 1 分即可赢下抢七', '抢七局点');
    expect('ball-tennis-service-turn', 'A,0,10', '第 1 分由 A 发球（首发方）；抢十前 10 分发球顺序：1-A、2-B、3-B、4-A、5-A、6-B、7-B、8-A、9-A、10-B；距下次换边还有 6 分', '抢十开局');
    expect('ball-tennis-service-turn', 'B,7,10', '第 8 分由 B 发球（首发方）；抢十前 10 分发球顺序：1-B、2-A、3-A、4-B、5-B、6-A、7-A、8-B、9-B、10-A；距下次换边还有 5 分', '抢十中段');
    expect('ball-tennis-set-score', '1,0,6,6,3', '大比分 1-0，当前盘 A 6 - 6 B（6-6，将进入抢七）；A 领先；A 再赢 1 盘、B 再赢 2 盘可夺冠（三盘两胜）', '6-6 将进抢七');
    expect('ball-tennis-set-score', '1,1,6,4,5', 'A 以局分 6-4 拿下当前盘；大比分 2-1，A 领先；A 再赢 1 盘、B 再赢 2 盘可夺冠（五盘两胜）', '五盘两胜继续');
    expect('ball-tennis-set-score', '2,0,0,0,3', '系列赛已结束：A 获胜（大比分 2-0，三盘两胜）', '已结束赛制');
    expect('ball-tennis-match-validation', '3,6-4,3-6', '有效：三盘两胜，比赛尚未结束，当前 A 1 - 1 B；逐盘 6-4、3-6；总游戏局 19，抢七盘 0 盘，最长盘第 1 盘（10 局）；A 再赢 1 盘、B 再赢 1 盘可获胜', '比赛尚未结束');
    expect('ball-tennis-match-validation', '5,6-4,3-6,7-6,6-7,6-4', '有效：五盘两胜，A 3-2 获胜；逐盘 6-4、3-6、7-6、6-7、6-4；总游戏局 55，抢七盘 2 盘（第 3、4 盘），最长盘第 3 盘（13 局）', '五盘三抢七');
    expect('ball-tennis-first-serve-in', '0,10', '一发进球率 0%（0 ÷ 10）；一发失误 10 次', '零一发进球');
    expect('ball-tennis-first-serve-won', '0,10', '一发得分率 0%（0 ÷ 10）；一发进球后失分 10 分', '零一发得分');
    expect('ball-tennis-second-serve-won', '40,40', '二发得分率 100%（40 ÷ 40）；二发失分 0 分', '二发全得分');
    expect('ball-tennis-break-points', '0,5', '破发点兑现率 0%（0 ÷ 5）；未兑现 5 次', '零兑现');
    expect('ball-tennis-return-points', '200,200', '接发球得分率 100%（200 ÷ 200）；接发球失分 0 分', '接发球全得分');
    expect('ball-tennis-hold-rate', '0,1', '发球局保发率 0%（0 ÷ 1）；被破发 1 局', '零保发');
    expect('ball-tennis-break-save-rate', '12,12', '破发点挽救率 100%（12 ÷ 12）；被破发 0 次', '全部挽救');
    expect('ball-tennis-match-efficiency', '27,27,108', '总用时 27 min，27 局、108 分：平均每局 1 min，每分 15 s', '每局恰好 4 分');

    // 校验：空输入、格式、范围、逻辑关系
    const badCases = [
      ['ball-basketball-score', '', /请输入/],
      ['ball-basketball-score', '78,75,4,5:60', /秒数必须小于 60/],
      ['ball-basketball-score', '78,75,11,5:00', /必须是 1 至 10 节 的整数/],
      ['ball-basketball-score', '78,75,4,13:00', /必须在 0 至 720 s 之间/],
      ['ball-basketball-score', '78,75,4', /需要 4 项/],
      ['ball-basketball-comeback', '72,81,0:00', /必须在 1 至 720 s 之间/],
      ['ball-basketball-comeback', '72,81,6:30,1', /需要 3 项/],
      ['ball-basketball-ts', '50,10,0', /得分不能大于 3 × 运动战出手 \+ 罚球出手/],
      ['ball-basketball-ts', '10,0,0', /必须是 1 至 200 次 的整数/],
      ['ball-basketball-efg', '9,10,20', /三分命中不能大于运动战命中/],
      ['ball-basketball-efg', '21,4,20', /运动战命中不能大于运动战出手/],
      ['ball-basketball-ft-rate', '24,0', /必须是 1 至 200 次 的整数/],
      ['ball-basketball-ft-rate', '-1,80', /必须是 0 至 100 次 的整数/],
      ['ball-basketball-ast-to', '15,0', /必须是 1 至 100 次 的整数/],
      ['ball-basketball-oreb-rate', '0,0', /之和必须大于 0/],
      ['ball-basketball-ortg', '0,0,0,0,0', /必须是 1 至 200 次 的整数/],
      ['ball-basketball-ortg', '0,1,0,1,0', /估算回合数必须大于 0/],
      ['ball-basketball-drtg', '0,1,0,1,0', /对方估算回合数必须大于 0/],
      ['ball-basketball-pace', '88,20,10,14,0', /必须在 0.5 至 60 分钟 之间/],
      ['ball-basketball-three-rate', '41,40', /三分出手不能大于运动战出手/],
      ['ball-basketball-three-rate', '17,0', /必须是 1 至 200 次 的整数/],
      ['ball-basketball-game-score', '20,9,19,8,9,2,5,2,6,1,3,3', /得分与命中数不匹配/],
      ['ball-basketball-game-score', '28,20,19,8,9,2,5,2,6,1,3,3', /运动战命中不能大于运动战出手/],
      ['ball-basketball-game-score', '28,9,19,10,9,2,5,2,6,1,3,3', /罚球命中不能大于罚球出手/],
      ['ball-basketball-plus-minus', '58,49,0', /必须在 0.1 至 48 分钟 之间/],
      ['ball-basketball-series', '4,4', /不可能同时取得 4 胜/],
      ['ball-basketball-series', '5,1', /必须是 0 至 4 场 的整数/],
      ['ball-basketball-series', '2,1.5', /必须是 0 至 4 场 的整数/],
      ['ball-baseball-avg', '200,100', /安打数不能大于打数/],
      ['ball-baseball-avg', '152,0', /必须是 1 至 700 次 的整数/],
      ['ball-baseball-obp', '200,65,8,100,5', /安打数不能大于打数/],
      ['ball-baseball-obp', '152,65,8,0,5', /必须是 1 至 700 次 的整数/],
      ['ball-baseball-slg', '100,50,30,20,10', /之和不能大于打数/],
      ['ball-baseball-slg', '100,-1,30,0,10', /必须是 0 至 300 支 的整数/],
      ['ball-baseball-ops', '152,32,4,18,65,8,0,5', /必须是 1 至 700 次 的整数/],
      ['ball-baseball-ops', '100,80,20,10,65,8,487,5', /二垒打、三垒打与本垒打之和不能大于安打数/],
      ['ball-baseball-iso', '100,80,20,10,487', /二垒打、三垒打与本垒打之和不能大于安打数/],
      ['ball-baseball-babip', '10,20,487,112,5', /本垒打数不能大于安打数/],
      ['ball-baseball-babip', '100,18,100,90,0', /三振数与本垒打数之和不能大于打数/],
      ['ball-baseball-babip', '0,0,100,100,0', /BABIP 分母必须大于 0/],
      ['ball-baseball-kbb-rate', '100,101,0,0,0', /三振数不能大于打数/],
      ['ball-baseball-kbb-rate', '487,112,65,8', /需要 5 项/],
      ['ball-baseball-era', '2,0', /必须是 1 至 81 个 的整数/],
      ['ball-baseball-era', '2,19.5', /必须是 1 至 81 个 的整数/],
      ['ball-baseball-whip', '2,6,0', /必须是 1 至 81 个 的整数/],
      ['ball-baseball-fip', '1,2,1,8,21,-0.1', /必须在 0 至 10 分 之间/],
      ['ball-baseball-fip', '1,2,1,8,0,3.1', /必须是 1 至 81 个 的整数/],
      ['ball-baseball-fielding-pct', '0,0,0', /合计必须大于 0/],
      ['ball-baseball-fielding-pct', '-1,2,3', /必须是 0 至 1000 次 的整数/],
      ['ball-baseball-pythagorean', '780,0,162', /失分必须是 1 至 2000 分 的整数/],
      ['ball-baseball-pythagorean', '780,700,0', /必须是 1 至 162 场 的整数/],
      ['ball-baseball-magic', '92,68,0', /必须是 1 至 162 场 的整数/],
      ['ball-baseball-magic', '150,68,100', /领先队胜场不能大于常规赛场数/],
      ['ball-tennis-game-score', '4,2', /该局已结束/],
      ['ball-tennis-game-score', '4,0', /该局已结束/],
      ['ball-tennis-game-score', '-1,0', /必须是 0 至 99 分 的整数/],
      ['ball-tennis-game-score', '3', /需要 2 项/],
      ['ball-tennis-tiebreak', '7,5,7', /该抢七已结束/],
      ['ball-tennis-tiebreak', '10,8,10', /该抢十已结束/],
      ['ball-tennis-tiebreak', '6,5,8', /只能为 7（抢七）或 10（抢十）/],
      ['ball-tennis-tiebreak', '6,5,1', /必须是 7 至 10 分 的整数/],
      ['ball-tennis-service-turn', 'C,6,7', /首发方只能填 A 或 B/],
      ['ball-tennis-service-turn', 'A,100,7', /必须是 0 至 99 分 的整数/],
      ['ball-tennis-service-turn', 'A,6,8', /只能为 7（抢七）或 10（抢十）/],
      ['ball-tennis-set-score', '2,2,0,0,3', /双方不可能同时达到 2 盘/],
      ['ball-tennis-set-score', '3,0,0,0,3', /已赢盘数不能超过三盘两胜所需的 2 盘/],
      ['ball-tennis-set-score', '2,0,1,0,3', /比赛已结束，当前盘局分应为 0,0/],
      ['ball-tennis-set-score', '1,1,7,7,3', /不能为 7-7/],
      ['ball-tennis-set-score', '1,1,8,4,3', /必须是 0 至 7 局 的整数/],
      ['ball-tennis-set-score', '1,1,0,0,4', /只能为 3（三盘两胜）或 5（五盘两胜）/],
      ['ball-tennis-match-validation', '3,6-5,3-6', /不是有效的网球盘终局/],
      ['ball-tennis-match-validation', '3,6-4,6-4,6-3', /比赛已结束，不应再有后续盘分/],
      ['ball-tennis-match-validation', '3', /至少输入 1 盘比分/],
      ['ball-tennis-match-validation', '4,6-4,6-4', /赛制只能为 3（三盘两胜）或 5（五盘两胜）/],
      ['ball-tennis-match-validation', '3,7-7,6-4', /不是有效的网球盘终局/],
      ['ball-tennis-match-validation', '3,6-4,6-4,6-4,6-3', /最多输入 3 盘比分/],
      ['ball-tennis-match-validation', '3,6-4,3-6,abc', /格式应为 胜局-负局/],
      ['ball-tennis-first-serve-in', '80,75', /一发进球数不能大于一发尝试数/],
      ['ball-tennis-first-serve-in', '75', /需要 2 项/],
      ['ball-tennis-first-serve-won', '60,50', /一发得分不能大于一发进球/],
      ['ball-tennis-first-serve-won', '0,0', /必须是 1 至 200 次 的整数/],
      ['ball-tennis-second-serve-won', '25,20', /二发得分不能大于二发次数/],
      ['ball-tennis-break-points', '4,3', /破发成功数不能大于破发机会数/],
      ['ball-tennis-break-points', '0,0', /必须是 1 至 100 次 的整数/],
      ['ball-tennis-return-points', '90,80', /接发球得分不能大于接发球总数/],
      ['ball-tennis-hold-rate', '31,30', /保发局数不能大于发球局总数/],
      ['ball-tennis-break-save-rate', '9,8', /挽救破发点数不能大于面临破发点数/],
      ['ball-tennis-match-efficiency', '27,27,100', /总得分数不能少于 4 × 总局数/],
      ['ball-tennis-match-efficiency', '128,0,10', /必须是 1 至 100 局 的整数/],
      ['ball-tennis-match-efficiency', '128,27', /需要 3 项/]
    ];
    badCases.forEach(c => expectError(c[0], c[1], c[2]));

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
