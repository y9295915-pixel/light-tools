/* tabletop.js - 桌面游戏辅助计算工具集（40 项）
 *
 * 只做通用桌游机制算术与概率：骰池分布、重掷/爆骰、抽牌与盲抽、回合资源、
 * 计分排名、方格/六边形版图与赛事编排。不涉及赌博，不使用任何受保护角色、
 * 商标名称或现成游戏素材；所有例子与名称均为通用描述。
 *
 * 注册格式：add(id, 'life', 中文名, 说明（含输入格式与限制）, 示例字符串,
 *                 { '计算': s => 非空字符串 })。
 * 浏览器中由 extras.js 提供全局 add；直接 node tabletop.js 运行内置自测。
 * 所有计算均为纯离线本地运算，并限制骰子、牌数、行列数与行数规模；
 * 校验失败统一抛出中文错误。每个工具只提供一个「计算」动作。
 */
(function () {
  'use strict';

  var local = {};
  var register = typeof globalThis !== 'undefined' && typeof globalThis.add === 'function' ? globalThis.add : null;

  function add(id, cat, name, desc, sample, actions) {
    if (Object.prototype.hasOwnProperty.call(local, id)) throw Error('工具 ID 重复：' + id);
    local[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
    if (register) register(id, cat, name, desc, sample, actions);
  }

  function fail(message) { throw Error(message); }

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var INT_RE = /^[+-]?\d+$/;

  function toText(s) {
    if (typeof s !== 'string') fail('输入必须是文本');
    var t = s.trim();
    if (!t) fail('输入不能为空');
    return t;
  }

  function checkNum(v, label, lo, hi, isInt) {
    if (typeof v !== 'number' || !isFinite(v)) fail(label + '必须是有限数字');
    if (isInt && !Number.isInteger(v)) fail(label + '必须是整数');
    if ((lo != null && v < lo) || (hi != null && v > hi)) {
      if (lo != null && hi != null) fail(label + '须在 ' + lo + '~' + hi + ' 之间' + (isInt ? '的整数' : ''));
      if (lo != null) fail(label + '不能小于 ' + lo);
      fail(label + '不能大于 ' + hi);
    }
    return v;
  }

  function splitNums(s, labels) {
    var t = toText(s);
    var parts = t.replace(/[，、;；]/g, ',').split(',');
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际 ' + parts.length + ' 个');
    }
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var tok = parts[i].trim();
      if (!NUM_RE.test(tok)) fail(labels[i] + '必须是有效数字');
      var v = Number(tok);
      if (!isFinite(v)) fail(labels[i] + '必须是有限数字');
      out.push(v);
    }
    return out;
  }

  function dataLines(s) {
    var t = toText(s);
    var raw = t.replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var line = raw[i].trim();
      if (line !== '') out.push(line);
    }
    if (!out.length) fail('输入不能为空');
    return out;
  }

  function csvSplit(line) {
    return line.split(/[，,]/).map(function (x) { return x.trim(); });
  }

  function intField(tok, label, lo, hi) {
    if (!INT_RE.test(tok)) fail(label + '必须是整数');
    var v = Number(tok);
    if (!isFinite(v)) fail(label + '必须是有限数字');
    if (v < lo || v > hi) fail(label + '须在 ' + lo + '~' + hi + ' 之间');
    return v;
  }

  function checkName(name, label, seen, maxLen) {
    if (!name) fail(label + '不能为空');
    if (name.length > maxLen) fail(label + '不能超过 ' + maxLen + ' 个字符');
    if (seen && seen[name] !== undefined) fail(label + '重复：' + name);
    if (seen) seen[name] = true;
    return name;
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果超出可显示范围，请检查输入');
    var digits = d == null ? 2 : d;
    var factor = Math.pow(10, digits);
    var scaled = x * factor;
    if (!isFinite(scaled)) fail('计算结果超出可显示范围，请检查输入');
    var cleaned = Number(scaled.toPrecision(15));
    var rounded = Math.round(Math.abs(cleaned)) * (cleaned < 0 ? -1 : 1);
    var v = rounded / factor;
    if (v === 0) v = 0;
    return String(v);
  }

  function signed(x, d) {
    var v = Number(fmt(Math.abs(x), d));
    if (v === 0) return '0';
    return (x > 0 ? '+' : '-') + fmt(Math.abs(x), d);
  }

  function pct(p, d) {
    var v = p * 100;
    if (!(v > 0)) return '0%';
    if (v >= 100) return '100%';
    if (v < 0.000001) return v.toExponential(2) + '%';
    if (v < 0.0001) return fmt(v, 6) + '%';
    if (v < 0.01) return fmt(v, 4) + '%';
    return fmt(v, d == null ? 2 : d) + '%';
  }

  function decOk(v, digits) {
    var f = Math.pow(10, digits), x = v * f;
    return Math.abs(x - Math.round(x)) <= 1e-6 * Math.max(1, Math.abs(x));
  }

  var LOG_FACT = [0];
  function logFact(n) {
    for (var i = LOG_FACT.length; i <= n; i++) LOG_FACT[i] = LOG_FACT[i - 1] + Math.log(i);
    return LOG_FACT[n];
  }
  function logC(n, k) {
    if (k < 0 || k > n) return -Infinity;
    return logFact(n) - logFact(k) - logFact(n - k);
  }

  /* 小规模精确组合数：n ≤ 80、k ≤ 8 时结果远小于 2^53 */
  function combSmall(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    var r = 1;
    for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }

  /* 超几何分布：N 张牌含 K 张目标牌，无放回抽 n 张，P(X=k) */
  function hyperPmf(N, K, n) {
    var lo = Math.max(0, n - (N - K)), hi = Math.min(n, K);
    if (lo > hi) return { lo: 0, hi: -1, pmf: [] };
    var arr = [], sum = 0, denom = logC(N, n), k;
    for (k = lo; k <= hi; k++) {
      var v = Math.exp(logC(K, k) + logC(N - K, n - k) - denom);
      arr.push(v);
      sum += v;
    }
    if (sum > 0) for (k = 0; k < arr.length; k++) arr[k] /= sum;
    return { lo: lo, hi: hi, pmf: arr };
  }

  /* 二项分布：n 次独立试验，每次成功率 p */
  function binomPmf(n, p) {
    var arr = [], k, sum = 0;
    if (p <= 0) {
      for (k = 0; k <= n; k++) arr.push(k === 0 ? 1 : 0);
      return arr;
    }
    if (p >= 1) {
      for (k = 0; k <= n; k++) arr.push(k === n ? 1 : 0);
      return arr;
    }
    var lp = Math.log(p), lq = Math.log(1 - p);
    for (k = 0; k <= n; k++) {
      var v = Math.exp(logC(n, k) + k * lp + (n - k) * lq);
      arr.push(v);
      sum += v;
    }
    for (k = 0; k <= n; k++) arr[k] /= sum;
    return arr;
  }

  /* ==================== 骰池与概率（9 项） ==================== */

  add('tabletop-dice-sum-dist', 'life', '骰池点数和分布',
    '格式：骰子数,面数,达标总和。掷 n 颗 s 面骰独立求和，骰子数 1~6，面数 2~12，达标总和为 1~n×s 的整数；输出各点数和的方式数、占比，以及总和≥达标值的概率与期望',
    '3,6,12', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数', '达标总和']);
        var n = checkNum(v[0], '骰子数', 1, 6, true);
        var sides = checkNum(v[1], '面数', 2, 12, true);
        var target = checkNum(v[2], '达标总和', 1, n * sides, true);
        var ways = [1], d, sum, next, f;
        for (d = 0; d < n; d++) {
          next = [];
          for (sum = 0; sum < ways.length; sum++) {
            if (!ways[sum]) continue;
            for (f = 1; f <= sides; f++) next[sum + f] = (next[sum + f] || 0) + ways[sum];
          }
          ways = next;
        }
        var total = Math.pow(sides, n), hit = 0, i;
        for (i = target; i < ways.length; i++) hit += ways[i] || 0;
        var expected = n * (sides + 1) / 2;
        var out = [n + 'd' + sides + ' 共 ' + total + ' 种结果；和≥' + target + ' 共 ' + hit + ' 种（' +
          pct(hit / total) + '）；期望和 ' + fmt(expected, 2)];
        for (i = n; i <= n * sides; i++) {
          out.push('和 ' + i + '：' + ways[i] + ' 种（' + pct(ways[i] / total) + '）');
        }
        return out.join('\n');
      }
    });

  add('tabletop-dice-success-dist', 'life', '骰池成功数分布',
    '格式：骰子数,面数,成功阈值。每颗骰子点数≥阈值记 1 次成功；骰子数 1~12，面数 2~20，成功阈值为 2~面数的整数。输出成功数 0~n 的方式数、占比与期望成功数',
    '4,6,4', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数', '成功阈值']);
        var n = checkNum(v[0], '骰子数', 1, 12, true);
        var sides = checkNum(v[1], '面数', 2, 20, true);
        var t = checkNum(v[2], '成功阈值', 2, sides, true);
        var w = sides - t + 1, f = t - 1;
        var total = Math.pow(sides, n);
        var lines = [n + 'd' + sides + ' 检定（点数≥' + t + ' 成功）：共 ' + total + ' 种，期望成功 ' +
          fmt(n * w / sides, 2) + ' 次'];
        for (var k = 0; k <= n; k++) {
          var cnt = combSmall(n, k) * Math.pow(w, k) * Math.pow(f, n - k);
          lines.push('成功 ' + k + '：' + cnt + ' 种（' + pct(cnt / total) + '）');
        }
        return lines.join('\n');
      }
    });

  add('tabletop-dice-reroll-expect', 'life', '低值重掷期望',
    '格式：骰子数,面数,重掷阈值,最多次数。掷出≤阈值的骰子必须重掷并接受新结果（重掷仍可能掷出低值，若仍≤阈值且次数未用完则继续），最多重掷 R 次；骰子数 1~100，面数 2~100，阈值 0~面数-1（0 表示不重掷），最多次数 1~20 的整数。输出单骰与总期望、相对普通骰的提升',
    '5,6,2,1', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数', '重掷阈值', '最多次数']);
        var n = checkNum(v[0], '骰子数', 1, 100, true);
        var sides = checkNum(v[1], '面数', 2, 100, true);
        var r = checkNum(v[2], '重掷阈值', 0, sides - 1, true);
        var times = checkNum(v[3], '最多次数', 1, 20, true);
        var mean = (sides + 1) / 2;
        var qPow = Math.pow(r / sides, times);
        var hi = (r + 1 + sides) / 2;
        var e = hi - (r / 2) * qPow;
        var total = n * e;
        return '掷出≤' + r + ' 点时重掷，最多 ' + times + ' 次：单骰期望 ' + fmt(e, 4) + '（普通 ' + fmt(mean, 4) +
          '，提升 ' + fmt(e - mean, 4) + '）；' + n + ' 颗骰子总期望 ' + fmt(total, 4);
      }
    });

  add('tabletop-dice-explode', 'life', '爆骰期望总值',
    '格式：骰子数,面数。每颗骰子掷出最大面时保留并追加一颗，直到不再掷出最大面；骰子数 1~100，面数 2~100 的整数。输出单骰期望、总期望、提升值与单骰至少爆 1 次的概率',
    '5,6', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数']);
        var n = checkNum(v[0], '骰子数', 1, 100, true);
        var sides = checkNum(v[1], '面数', 2, 100, true);
        var mean = (sides + 1) / 2;
        var e = sides * (sides + 1) / (2 * (sides - 1));
        var total = n * e;
        return sides + ' 面爆骰（掷出 ' + sides + ' 点追加一骰）：单骰期望 ' + fmt(e, 4) + '（普通 ' + fmt(mean, 4) +
          '，提升 ' + fmt(e - mean, 4) + '），至少爆 1 次概率 ' + pct(1 / sides) + '；' + n +
          ' 颗骰子总期望 ' + fmt(total, 4);
      }
    });

  add('tabletop-dice-adv', 'life', '优势与劣势检定',
    '格式：面数,目标值,模式。模式 1=优势（两骰取高）、-1=劣势（两骰取低）、0=普通单骰；面数 2~100，目标值 1~面数的整数。输出检定达标率与期望点数（不含加值）',
    '20,12,1', {
      '计算': function (s) {
        var v = splitNums(s, ['面数', '目标值', '模式']);
        var sides = checkNum(v[0], '面数', 2, 100, true);
        var t = checkNum(v[1], '目标值', 1, sides, true);
        var mode = checkNum(v[2], '模式', -1, 1, true);
        var normalP = (sides - t + 1) / sides, normalE = (sides + 1) / 2;
        var p, e, label;
        if (mode === 1) {
          p = 1 - Math.pow((t - 1) / sides, 2);
          e = (sides + 1) * (4 * sides - 1) / (6 * sides);
          label = '优势（取高）';
        } else if (mode === -1) {
          p = Math.pow((sides - t + 1) / sides, 2);
          e = (sides + 1) * (2 * sides + 1) / (6 * sides);
          label = '劣势（取低）';
        } else {
          p = normalP;
          e = normalE;
          label = '普通单骰';
        }
        return 'd' + sides + ' 目标≥' + t + '，' + label + '：达标率 ' + pct(p) + '（普通 ' + pct(normalP) +
          '）；期望点数 ' + fmt(e, 3) + '（普通 ' + fmt(normalE, 3) + '）';
      }
    });

  add('tabletop-dice-opposed', 'life', '单骰对抗检定',
    '格式：攻击面数,攻击加值,防御面数,防御加值。攻守各掷一颗骰并加各自加值，比较总点数；面数 2~100，加值 -50~50 的整数。输出攻方严格胜率、平局率、守方严格胜率与守方含平局胜率',
    '20,3,20,1', {
      '计算': function (s) {
        var v = splitNums(s, ['攻击面数', '攻击加值', '防御面数', '防御加值']);
        var sa = checkNum(v[0], '攻击面数', 2, 100, true);
        var ma = checkNum(v[1], '攻击加值', -50, 50, true);
        var sd = checkNum(v[2], '防御面数', 2, 100, true);
        var md = checkNum(v[3], '防御加值', -50, 50, true);
        var win = 0, tie = 0, total = sa * sd, a, d;
        for (a = 1; a <= sa; a++) {
          for (d = 1; d <= sd; d++) {
            if (a + ma > d + md) win++;
            else if (a + ma === d + md) tie++;
          }
        }
        var lose = total - win - tie;
        return '攻方 d' + sa + (ma >= 0 ? '+' : '') + ma + ' 对守方 d' + sd + (md >= 0 ? '+' : '') + md +
          '：攻方胜 ' + pct(win / total) + '，平局 ' + pct(tie / total) + '，守方胜 ' + pct(lose / total) +
          '（守方含平局 ' + pct((total - win) / total) + '）';
      }
    });

  add('tabletop-dice-pool-opposed', 'life', '骰池对抗胜率',
    '格式：攻方骰数,守方骰数,面数,成功阈值。双方各掷若干同面数骰，点数≥阈值记成功，攻方成功数严格多于守方为胜；攻守骰数 1~10，面数 2~20，阈值为 2~面数的整数。输出攻方胜率、平局率、守方胜率与期望成功差',
    '4,3,6,4', {
      '计算': function (s) {
        var v = splitNums(s, ['攻方骰数', '守方骰数', '面数', '成功阈值']);
        var na = checkNum(v[0], '攻方骰数', 1, 10, true);
        var nb = checkNum(v[1], '守方骰数', 1, 10, true);
        var sides = checkNum(v[2], '面数', 2, 20, true);
        var t = checkNum(v[3], '成功阈值', 2, sides, true);
        var p = (sides - t + 1) / sides;
        var pa = binomPmf(na, p), pb = binomPmf(nb, p);
        var cum = [], acc = 0, b, a;
        for (b = 0; b <= nb; b++) { acc += pb[b]; cum.push(acc); }
        var win = 0, tie = 0;
        for (a = 0; a <= na; a++) {
          if (a <= nb) tie += pa[a] * pb[a];
          if (a > 0) win += pa[a] * cum[Math.min(a - 1, nb)];
        }
        var lose = Math.max(0, 1 - win - tie);
        win = Math.max(0, Math.min(1, win));
        tie = Math.max(0, Math.min(1, tie));
        return na + 'd' + sides + ' 对 ' + nb + 'd' + sides + '（点数≥' + t + ' 成功）：攻方胜 ' + pct(win) +
          '，平局 ' + pct(tie) + '，守方胜 ' + pct(lose) + '；期望成功差 ' + signed((na - nb) * p, 3);
      }
    });

  add('tabletop-dice-keep-high', 'life', '取高取低骰池期望',
    '格式：骰子数,面数,保留数,模式。模式 1=取高（保留最高若干颗），-1=取低（保留最低若干颗）；骰子数 1~20，面数 2~100，保留数 1~骰子数的整数。输出保留骰的期望总和与平均每颗',
    '4,6,2,1', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数', '保留数', '模式']);
        var n = checkNum(v[0], '骰子数', 1, 20, true);
        var sides = checkNum(v[1], '面数', 2, 100, true);
        var k = checkNum(v[2], '保留数', 1, n, true);
        var mode = checkNum(v[3], '模式', -1, 1, true);
        if (mode === 0) fail('模式只能为 1（取高）或 -1（取低）');
        function topExpect(keep) {
          if (keep <= 0) return 0;
          var sum = 0;
          for (var vv = 1; vv <= sides; vv++) {
            var p = (sides - vv + 1) / sides;
            var pmf = binomPmf(n, p);
            for (var j = 0; j < keep; j++) {
              var cdf = 0;
              for (var i = 0; i <= j; i++) cdf += pmf[i];
              sum += 1 - cdf;
            }
          }
          return sum;
        }
        var full = n * (sides + 1) / 2;
        var e = mode === 1 ? topExpect(k) : full - topExpect(n - k);
        var label = mode === 1 ? '取高' : '取低';
        return n + 'd' + sides + ' ' + label + '保留 ' + k + ' 颗：期望总和 ' + fmt(e, 4) + '，平均每颗 ' +
          fmt(e / k, 4) + '；全保留期望 ' + fmt(full, 4) + '，变化 ' + signed(e - full, 4);
      }
    });

  add('tabletop-dice-pairs', 'life', '骰池配对数概率',
    '格式：骰子数,面数。统计 n 颗 s 面骰中至少出现一对同点数的概率、全部点数不同的概率及同点配对数的期望；骰子数 1~30，面数 2~100 的整数',
    '5,6', {
      '计算': function (s) {
        var v = splitNums(s, ['骰子数', '面数']);
        var n = checkNum(v[0], '骰子数', 1, 30, true);
        var sides = checkNum(v[1], '面数', 2, 100, true);
        var distinct = 0;
        if (n <= sides) {
          distinct = 1;
          for (var i = 0; i < n; i++) distinct *= (sides - i) / sides;
        }
        var expPairs = n * (n - 1) / (2 * sides);
        return n + 'd' + sides + '：至少一对同点 ' + pct(1 - distinct) + '，全部不同 ' + pct(distinct) +
          '；同点配对数期望 ' + fmt(expPairs, 4);
      }
    });

  /* ==================== 抽牌、盲抽与牌组（7 项） ==================== */

  add('tabletop-card-draw', 'life', '抽牌达标概率',
    '格式：牌堆总数,目标牌数,抽牌数,至少几张。从 N 张牌（含 K 张目标牌）无放回抽 n 张，求目标牌数 X≥r 的概率、X=r 的概率与期望；牌堆总数 1~500，目标牌数 0~牌堆总数，抽牌数 1~牌堆总数，至少几张 0~抽牌数的整数',
    '40,8,5,1', {
      '计算': function (s) {
        var v = splitNums(s, ['牌堆总数', '目标牌数', '抽牌数', '至少几张']);
        var N = checkNum(v[0], '牌堆总数', 1, 500, true);
        var K = checkNum(v[1], '目标牌数', 0, N, true);
        var n = checkNum(v[2], '抽牌数', 1, N, true);
        var r = checkNum(v[3], '至少几张', 0, n, true);
        var h = hyperPmf(N, K, n);
        var tail = 0, k;
        for (k = Math.max(r, h.lo); k <= h.hi; k++) tail += h.pmf[k - h.lo];
        tail = Math.max(0, Math.min(1, tail));
        var exact = (r >= h.lo && r <= h.hi) ? h.pmf[r - h.lo] : 0;
        var expected = n * K / N;
        return N + ' 张牌含 ' + K + ' 张目标牌，无放回抽 ' + n + ' 张：至少 ' + r + ' 张概率 ' + pct(tail) +
          '（恰好 ' + r + ' 张 ' + pct(exact) + '）；目标牌期望 ' + fmt(expected, 3) + ' 张';
      }
    });

  add('tabletop-card-hand-pattern', 'life', '起手牌重复结构分布',
    '格式：点数种数,每种花色数,手牌张数。牌堆为 R 种点数×S 种花色（无王牌），无放回抽 h 张，按点数重复结构统计概率；点数种数 5~20，花色数 2~4，手牌张数 1~min(8,R×S) 的整数。不判断顺子或同花',
    '13,4,5', {
      '计算': function (s) {
        var v = splitNums(s, ['点数种数', '每种花色数', '手牌张数']);
        var R = checkNum(v[0], '点数种数', 5, 20, true);
        var S = checkNum(v[1], '每种花色数', 2, 4, true);
        var h = checkNum(v[2], '手牌张数', 1, Math.min(8, R * S), true);
        var combos = [], k;
        for (k = 0; k <= S; k++) combos.push(combSmall(S, k));
        var dp = new Map();
        dp.set('0,0,0,0,0', 1);
        for (var ri = 0; ri < R; ri++) {
          var nd = new Map();
          dp.forEach(function (ways, key) {
            var parts = key.split(',').map(Number);
            var used = parts[0];
            for (var kk = 0; kk <= S && used + kk <= h; kk++) {
              var np = parts.slice();
              np[0] = used + kk;
              if (kk >= 1) np[kk] += 1;
              var nk = np.join(',');
              nd.set(nk, (nd.get(nk) || 0) + ways * combos[kk]);
            }
          });
          dp = nd;
        }
        var cats = { distinct: 0, pair: 0, twoPair: 0, trips: 0, full: 0, quads: 0, other: 0 };
        dp.forEach(function (ways, key) {
          var p = key.split(',').map(Number);
          if (p[0] !== h) return;
          var c2 = p[2], c3 = p[3], c4 = p[4];
          if (c4 >= 1) cats.quads += ways;
          else if (c3 === 0 && c2 === 0) cats.distinct += ways;
          else if (c3 === 0 && c2 === 1) cats.pair += ways;
          else if (c3 === 0 && c2 === 2) cats.twoPair += ways;
          else if (c3 === 1 && c2 === 0) cats.trips += ways;
          else if (c3 === 1 && c2 === 1) cats.full += ways;
          else cats.other += ways;
        });
        var total = combSmall(R * S, h);
        var order = [
          ['distinct', '全部不同'], ['pair', '一对'], ['twoPair', '两对'], ['trips', '三条'],
          ['full', '葫芦'], ['quads', '四条'], ['other', '其他']
        ];
        var out = [R + ' 种点数 × ' + S + ' 种花色，抽 ' + h + ' 张（共 ' + total + ' 种）：'];
        for (k = 0; k < order.length; k++) {
          var w = cats[order[k][0]];
          if (w > 0) out.push(order[k][1] + '：' + w + ' 种（' + pct(w / total) + '）');
        }
        return out.join('\n');
      }
    });

  add('tabletop-card-mulligan', 'life', '调度换牌成功率',
    '格式：牌堆总数,目标牌数,起手张数。起手抽 n 张，若无目标牌则把 n 张非目标牌放回牌堆（恢复原构成）并重抽 n 张一次（只调度一次）；牌堆总数 2~500，目标牌数 0~牌堆总数，起手张数 1~牌堆总数的整数。输出起手命中率、调度后命中率与提升',
    '40,8,5', {
      '计算': function (s) {
        var v = splitNums(s, ['牌堆总数', '目标牌数', '起手张数']);
        var N = checkNum(v[0], '牌堆总数', 2, 500, true);
        var K = checkNum(v[1], '目标牌数', 0, N, true);
        var n = checkNum(v[2], '起手张数', 1, N, true);
        var p0 = n <= N - K ? Math.exp(logC(N - K, n) - logC(N, n)) : 0;
        p0 = Math.max(0, Math.min(1, p0));
        var first = 1 - p0, after = 1 - p0 * p0, gain = after - first;
        return '起手 ' + n + ' 张命中率 ' + pct(first) + '；全换放回后命中率 ' + pct(after) + '（提升 ' +
          fmt(gain * 100, 2) + ' 个百分点）；起手落空时换牌命中率 ' + pct(first) + '（放回后牌堆恢复原构成）';
      }
    });

  add('tabletop-card-cost-curve', 'life', '牌组费用曲线',
    '格式：多行“费用,张数”，空行忽略。费用 0~20、张数 1~999 的整数，最多 30 行、总张数不超过 9999，同一费用合并统计。输出总张数、平均费用、中位费用（累计张数首次达到总张数一半向上取整处）与各费用占比',
    '0,4\n1,10\n2,12\n3,8\n4,4\n5,2', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length > 30) fail('费用行数不能超过 30 行');
        var costMap = {}, total = 0, weighted = 0, i, c;
        for (i = 0; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== 2) fail('第 ' + (i + 1) + ' 行格式应为“费用,张数”');
          c = intField(f[0], '第 ' + (i + 1) + ' 行费用', 0, 20);
          var cnt = intField(f[1], '第 ' + (i + 1) + ' 行张数', 1, 999);
          costMap[c] = (costMap[c] || 0) + cnt;
          total += cnt;
          weighted += c * cnt;
        }
        if (total > 9999) fail('总张数不能超过 9999 张');
        var half = Math.ceil(total / 2), cum = 0, median = null;
        var out = [];
        for (c = 0; c <= 20; c++) {
          if (!costMap[c]) continue;
          cum += costMap[c];
          if (median === null && cum >= half) median = c;
          out.push('费用 ' + c + '：' + costMap[c] + ' 张（' + pct(costMap[c] / total) + '）');
        }
        return '共 ' + total + ' 张，平均费用 ' + fmt(weighted / total, 3) + '，中位费用 ' + median + '；' + out.join('；');
      }
    });

  add('tabletop-card-deal', 'life', '均分发牌',
    '格式：总张数,牌堆数。把总张数尽量平均分成若干堆，余数从第 1 堆起依次多 1 张；总张数 1~1000，牌堆数 1~50 且不超过总张数的整数。输出各堆张数、基准与极差',
    '40,3', {
      '计算': function (s) {
        var v = splitNums(s, ['总张数', '牌堆数']);
        var N = checkNum(v[0], '总张数', 1, 1000, true);
        var P = checkNum(v[1], '牌堆数', 1, Math.min(50, N), true);
        var base = Math.floor(N / P), rem = N % P, sizes = [], i;
        for (i = 0; i < P; i++) sizes.push(base + (i < rem ? 1 : 0));
        var tail = rem === 0 ? '每堆 ' + base + ' 张，无余数' :
          '基准 ' + base + ' 张，余 ' + rem + ' 张依次分给前 ' + rem + ' 堆';
        return N + ' 张分 ' + P + ' 堆：' + sizes.join('、') + '（' + tail + '；最多 ' +
          Math.max.apply(null, sizes) + '，最少 ' + Math.min.apply(null, sizes) + '）';
      }
    });

  add('tabletop-bag-draw', 'life', '盲抽袋组合分布',
    '格式：首行抽取数量，其后每行“类型,数量”，空行忽略。从盲抽袋无放回抽若干枚，列出各类型张数的全部组合及概率；类型 2~4 种，抽取数量 1~5，每种数量 1~60 且总数不超过 60 的整数，类型名不重复且不超过 8 个字符',
    '2\n红,6\n蓝,4', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length < 3) fail('需要首行抽取数量，以及至少 2 行“类型,数量”');
        if (lines.length > 5) fail('类型最多 4 种');
        if (!INT_RE.test(lines[0])) fail('首行抽取数量必须是整数');
        var draw = intField(lines[0], '抽取数量', 1, 5);
        var types = [], total = 0, seen = Object.create(null), i;
        for (i = 1; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== 2) fail('第 ' + (i + 1) + ' 行格式应为“类型,数量”');
          var name = checkName(f[0], '第 ' + (i + 1) + ' 行类型名', seen, 8);
          var cnt = intField(f[1], '第 ' + (i + 1) + ' 行数量', 1, 60);
          types.push({ name: name, count: cnt });
          total += cnt;
        }
        if (total > 60) fail('袋中总数不能超过 60');
        if (draw > total) fail('抽取数量不能超过袋中总数 ' + total);
        var totalWays = combSmall(total, draw);
        var results = [];
        function rec(idx, left, picks, ways) {
          if (idx === types.length) {
            if (left === 0) results.push({ picks: picks.slice(), ways: ways });
            return;
          }
          var max = Math.min(types[idx].count, left);
          for (var k = 0; k <= max; k++) {
            picks.push(k);
            rec(idx + 1, left - k, picks, ways * combSmall(types[idx].count, k));
            picks.pop();
          }
        }
        rec(0, draw, [], 1);
        results.sort(function (a, b) { return b.ways - a.ways; });
        var out = ['袋中共 ' + total + ' 枚，无放回抽 ' + draw + ' 枚，共 ' + totalWays + ' 种等可能结果：'];
        for (i = 0; i < results.length; i++) {
          var picks = results[i].picks, parts = [];
          for (var j = 0; j < types.length; j++) if (picks[j] > 0) parts.push(types[j].name + ' ' + picks[j]);
          out.push(parts.join('、') + '：' + results[i].ways + ' 种（' + pct(results[i].ways / totalWays) + '）');
        }
        return out.join('\n');
      }
    });

  add('tabletop-card-deck-check', 'life', '牌组张数与上限校验',
    '格式：首行“总张数下限,总张数上限”，其后每行“牌名,张数,同名上限”，空行忽略。下限 1~2000、上限为 下限~2000、张数与同名上限 1~99 的整数，牌名 1~30 行、不重复且不超过 16 个字符。输出是否符合总张数范围、同名超限项与各牌占比',
    '40,60\n突袭,12,12\n格挡,10,12\n侦察,9,10\n补给,9,10', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length < 2) fail('需要首行总张数上下限，以及至少 1 行“牌名,张数,同名上限”');
        if (lines.length > 31) fail('牌名行数不能超过 30 行');
        var lim = csvSplit(lines[0]);
        if (lim.length !== 2) fail('首行格式应为“总张数下限,总张数上限”');
        var lo = intField(lim[0], '总张数下限', 1, 2000);
        var hi = intField(lim[1], '总张数上限', lo, 2000);
        var seen = Object.create(null), entries = [], total = 0, i;
        for (i = 1; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== 3) fail('第 ' + (i + 1) + ' 行格式应为“牌名,张数,同名上限”');
          var name = checkName(f[0], '第 ' + (i + 1) + ' 行牌名', seen, 16);
          var cnt = intField(f[1], '第 ' + (i + 1) + ' 行张数', 1, 99);
          var cap = intField(f[2], '第 ' + (i + 1) + ' 行同名上限', 1, 99);
          entries.push({ name: name, count: cnt, cap: cap });
          total += cnt;
        }
        var issues = [], over = [], detail = [];
        if (total < lo) issues.push('少于下限 ' + lo + ' 张（缺 ' + (lo - total) + ' 张）');
        if (total > hi) issues.push('超过上限 ' + hi + ' 张（多 ' + (total - hi) + ' 张）');
        for (i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (e.count > e.cap) over.push(e.name + ' ' + e.count + ' 张 > 上限 ' + e.cap + ' 张');
          detail.push(e.name + ' ' + e.count + ' 张（' + pct(e.count / total) + '）');
        }
        var status = issues.length === 0 ? '符合 ' + lo + '~' + hi + ' 张要求' :
          '不符合 ' + lo + '~' + hi + ' 张要求：' + issues.join('，');
        return '共 ' + total + ' 张，' + status + '\n' +
          (over.length ? '同名超限：' + over.join('；') : '同名上限均未超出') + '\n' +
          '构成：' + detail.join('、');
      }
    });

  /* ==================== 回合、资源与行动（8 项） ==================== */

  add('tabletop-turn-snake', 'life', '蛇形选秀顺位',
    '格式：玩家数,签位数。蛇形选秀按第 1 轮 1→N、第 2 轮 N→1 交替进行；玩家数 2~20，签位数 1~10000 的整数。输出所属轮次、本轮顺位、方向与选中的玩家编号',
    '4,6', {
      '计算': function (s) {
        var v = splitNums(s, ['玩家数', '签位数']);
        var N = checkNum(v[0], '玩家数', 2, 20, true);
        var k = checkNum(v[1], '签位数', 1, 10000, true);
        var round = Math.ceil(k / N), pos = ((k - 1) % N) + 1, reverse = round % 2 === 0;
        var player = reverse ? N + 1 - pos : pos;
        return '第 ' + k + ' 签：第 ' + round + ' 轮第 ' + pos + ' 顺位（该轮' +
          (reverse ? '逆序 ' + N + '→1' : '正序 1→' + N) + '），由玩家 ' + player + ' 选中';
      }
    });

  add('tabletop-turn-time-budget', 'life', '游戏时长每回合配额',
    '格式：总时长分钟,玩家人数,回合数,每轮公共结算分钟。总时长 1~1440、玩家人数 1~10、回合数 1~50、公共结算 0~60 的整数，且公共结算总时长须小于总时长。输出每个玩家回合可用秒数及换算',
    '120,4,5,5', {
      '计算': function (s) {
        var v = splitNums(s, ['总时长分钟', '玩家人数', '回合数', '每轮公共结算分钟']);
        var total = checkNum(v[0], '总时长分钟', 1, 1440, true);
        var players = checkNum(v[1], '玩家人数', 1, 10, true);
        var rounds = checkNum(v[2], '回合数', 1, 50, true);
        var overhead = checkNum(v[3], '每轮公共结算分钟', 0, 60, true);
        if (overhead * rounds >= total) {
          fail('每轮公共结算总时长（' + (overhead * rounds) + ' 分钟）必须小于总时长 ' + total + ' 分钟');
        }
        var common = overhead * rounds, remain = total - common;
        var playerTurns = players * rounds;
        var perTurn = remain * 60 / playerTurns;
        var t = Number(perTurn.toFixed(1)), m = Math.floor(t / 60), ss = t - 60 * m;
        var human = m > 0 ? m + ' 分 ' + fmt(ss, 1) + ' 秒' : fmt(ss, 1) + ' 秒';
        return '总时长 ' + total + ' 分钟，扣除公共结算 ' + common + ' 分钟（' + overhead + ' 分钟×' + rounds +
          ' 轮）后剩 ' + remain + ' 分钟；' + players + ' 人×' + rounds + ' 轮 = ' + playerTurns +
          ' 个玩家回合，每个回合 ' + fmt(perTurn, 1) + ' 秒（' + human + '）';
      }
    });

  add('tabletop-turn-goal', 'life', '资源达标所需回合',
    '格式：当前资源,目标资源,每轮收入,每轮支出,资源上限。每轮先加收入再减支出，资源限制在 0~上限；当前、目标、上限 0~1000000（上限至少 1 且不低于当前与目标），收入、支出 0~100000 的整数。输出达到目标所需轮数或无法达标',
    '10,50,12,4,60', {
      '计算': function (s) {
        var v = splitNums(s, ['当前资源', '目标资源', '每轮收入', '每轮支出', '资源上限']);
        var cur = checkNum(v[0], '当前资源', 0, 1000000, true);
        var goal = checkNum(v[1], '目标资源', 0, 1000000, true);
        var inc = checkNum(v[2], '每轮收入', 0, 100000, true);
        var exp = checkNum(v[3], '每轮支出', 0, 100000, true);
        var cap = checkNum(v[4], '资源上限', 1, 1000000, true);
        if (cur > cap) fail('当前资源不能超过资源上限');
        if (goal > cap) fail('目标资源不能超过资源上限');
        if (cur >= goal) return '当前资源 ' + cur + ' 已达到目标 ' + goal + '，无需等待（0 轮；资源上限 ' + cap + '）';
        var net = inc - exp;
        if (net <= 0) {
          return '每轮先收入 ' + inc + ' 再支出 ' + exp + '，净变化 ' + net + '；当前 ' + cur + ' 低于目标 ' +
            goal + '，按此收支永远无法达标';
        }
        var rounds = Math.ceil((goal - cur) / net);
        var finalRes = Math.min(cap, cur + rounds * net);
        return '每轮先收入 ' + inc + ' 再支出 ' + exp + '，净增 ' + net + '；需 ' + rounds + ' 轮达到目标 ' +
          goal + '（第 ' + rounds + ' 轮资源 ' + finalRes + '，上限 ' + cap + '）';
      }
    });

  add('tabletop-turn-economy', 'life', '回合资源收支推演',
    '格式：初始资源,每轮收入,每轮支出,资源上限,轮数,结算顺序。顺序 1=先收入后支出，0=先支出后收入；每步收入不超上限、支出不低于 0。初始 0~100000 且不超上限，收支 0~100000，上限 1~1000000，轮数 0~1000 的整数。输出最终资源、推演过程（含收入后与支出后）的最高/最低值及实际收支',
    '10,8,6,20,5,1', {
      '计算': function (s) {
        var v = splitNums(s, ['初始资源', '每轮收入', '每轮支出', '资源上限', '轮数', '结算顺序']);
        var cur = checkNum(v[0], '初始资源', 0, 100000, true);
        var inc = checkNum(v[1], '每轮收入', 0, 100000, true);
        var exp = checkNum(v[2], '每轮支出', 0, 100000, true);
        var cap = checkNum(v[3], '资源上限', 1, 1000000, true);
        var rounds = checkNum(v[4], '轮数', 0, 1000, true);
        var order = checkNum(v[5], '结算顺序', 0, 1, true);
        if (cur > cap) fail('初始资源不能超过资源上限');
        var hi = cur, lo = cur, actIn = 0, actOut = 0, t;
        function mark() {
          if (cur > hi) hi = cur;
          if (cur < lo) lo = cur;
        }
        for (t = 0; t < rounds; t++) {
          var add, pay;
          if (order === 1) {
            add = Math.min(inc, cap - cur); cur += add; actIn += add; mark();
            pay = Math.min(exp, cur); cur -= pay; actOut += pay; mark();
          } else {
            pay = Math.min(exp, cur); cur -= pay; actOut += pay; mark();
            add = Math.min(inc, cap - cur); cur += add; actIn += add; mark();
          }
        }
        var label = order === 1 ? '先收入后支出' : '先支出后收入';
        return '按' + label + '推演 ' + rounds + ' 轮：最终资源 ' + cur + '（最高 ' + hi + '，最低 ' + lo +
          '；累计实际收入 ' + actIn + '，实际支出 ' + actOut + '）';
      }
    });

  add('tabletop-turn-action-points', 'life', '行动点最多行动数',
    '格式：行动点,费用1,费用2,...。行动点 1~999，费用为 1~99 的整数、最多 30 项；每次行动消耗对应费用，可任选动作，求最多可执行动作数、所选费用与剩余点数（优先选费用最低者）',
    '10,6,3,4,3,5,2', {
      '计算': function (s) {
        var t = toText(s);
        var parts = t.replace(/[，、;；]/g, ',').split(',');
        if (parts.length < 2) fail('需要行动点以及至少 1 个动作费用');
        if (parts.length > 31) fail('动作费用最多 30 项');
        var apTok = parts[0].trim();
        if (!NUM_RE.test(apTok)) fail('行动点必须是有效数字');
        var ap = checkNum(Number(apTok), '行动点', 1, 999, true);
        var costs = [], i;
        for (i = 1; i < parts.length; i++) {
          var tok = parts[i].trim();
          if (!NUM_RE.test(tok)) fail('第 ' + i + ' 个动作费用必须是有效数字');
          costs.push(checkNum(Number(tok), '第 ' + i + ' 个动作费用', 1, 99, true));
        }
        var sorted = costs.slice().sort(function (a, b) { return a - b; });
        var used = 0, picked = [];
        for (i = 0; i < sorted.length; i++) {
          if (used + sorted[i] > ap) break;
          used += sorted[i];
          picked.push(sorted[i]);
        }
        var left = ap - used, skipped = costs.length - picked.length;
        if (!picked.length) {
          return '行动点 ' + ap + ' 不足以执行任何动作（最低费用 ' + sorted[0] + '），剩余 ' + left + ' 点';
        }
        return '最多执行 ' + picked.length + ' 个动作：费用 ' + picked.join('、') + '（合计 ' + used + '），剩余 ' +
          left + ' 点' + (skipped > 0 ? '，另有 ' + skipped + ' 个动作未选' : '');
      }
    });

  add('tabletop-turn-hand-limit', 'life', '手牌上限与弃牌统计',
    '格式：起始手牌,每回合抽牌,手牌上限,回合数。每回合先抽牌，回合结束弃到不超过上限；起始手牌 0~30 且不超上限，抽牌 0~20，上限 1~30，回合数 1~1000 的整数。输出结束手牌数、累计弃牌数与首次达到上限的回合',
    '3,2,7,5', {
      '计算': function (s) {
        var v = splitNums(s, ['起始手牌', '每回合抽牌', '手牌上限', '回合数']);
        var start = checkNum(v[0], '起始手牌', 0, 30, true);
        var draw = checkNum(v[1], '每回合抽牌', 0, 20, true);
        var max = checkNum(v[2], '手牌上限', 1, 30, true);
        var turns = checkNum(v[3], '回合数', 1, 1000, true);
        if (start > max) fail('起始手牌不能超过手牌上限');
        var hand = start, discarded = 0, first = 0, t;
        for (t = 1; t <= turns; t++) {
          hand += draw;
          if (hand > max) {
            discarded += hand - max;
            hand = max;
          }
          if (!first && hand === max) first = t;
        }
        return turns + ' 回合结束手牌 ' + hand + ' 张，累计弃牌 ' + discarded + ' 张；' +
          (first ? '第 ' + first + ' 回合首次达到上限 ' + max + ' 张' : '始终未达到上限 ' + max + ' 张');
      }
    });

  add('tabletop-turn-first-player', 'life', '先手轮转统计',
    '格式：玩家人数,轮数。每轮按玩家 1→N 循环轮流先手；玩家人数 2~20，轮数 1~200 的整数。输出先手顺序（超过 20 轮只列前 20 轮）与各人先手次数',
    '3,5', {
      '计算': function (s) {
        var v = splitNums(s, ['玩家人数', '轮数']);
        var N = checkNum(v[0], '玩家人数', 2, 20, true);
        var R = checkNum(v[1], '轮数', 1, 200, true);
        var seq = [], counts = [], p;
        for (p = 0; p < N; p++) counts.push(0);
        var shown = Math.min(R, 20);
        for (var r = 1; r <= R; r++) {
          var first = ((r - 1) % N) + 1;
          counts[first - 1]++;
          if (r <= shown) seq.push(first);
        }
        var seqText = seq.join('→') + (R > shown ? '→…（仅列前 20 轮）' : '');
        var cntText = [];
        for (p = 0; p < N; p++) cntText.push('玩家' + (p + 1) + ' ' + counts[p] + ' 次');
        return R + ' 轮先手顺序：' + seqText + '；各人先手次数：' + cntText.join('、');
      }
    });

  add('tabletop-turn-workers', 'life', '工人放置容量统计',
    '格式：每轮工人数,每轮工位数,轮数。每轮每名工人放置一次，每个工位限 1 人；三项均为 1~1000 的整数。输出每轮放置数、闲置工人数、空置工位数及累计值',
    '5,3,4', {
      '计算': function (s) {
        var v = splitNums(s, ['每轮工人数', '每轮工位数', '轮数']);
        var w = checkNum(v[0], '每轮工人数', 1, 1000, true);
        var spots = checkNum(v[1], '每轮工位数', 1, 1000, true);
        var rounds = checkNum(v[2], '轮数', 1, 1000, true);
        var placed = Math.min(w, spots), idle = w - placed, empty = spots - placed;
        return '每轮 ' + w + ' 名工人对 ' + spots + ' 个工位：每轮放置 ' + placed + ' 人、闲置 ' + idle + ' 人、空置 ' +
          empty + ' 位；' + rounds + ' 轮累计放置 ' + (placed * rounds) + ' 人次、闲置 ' + (idle * rounds) +
          ' 人次、空置 ' + (empty * rounds) + ' 位次';
      }
    });

  /* ==================== 计分、排名与统计（7 项） ==================== */

  add('tabletop-score-rank', 'life', '得分排名与并列名次',
    '格式：多行“玩家名,得分”，空行忽略。按得分从高到低竞赛排名（同分并列后跳号，如 1、2、2、4）；玩家 1~50 人，名称不重复且不超过 30 个字符，得分为 -999999~999999 的整数或最多 4 位小数',
    '甲,25\n乙,20\n丙,20\n丁,12', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length > 50) fail('玩家不能超过 50 人');
        var seen = Object.create(null), players = [], i;
        for (i = 0; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== 2) fail('第 ' + (i + 1) + ' 行格式应为“玩家名,得分”');
          var name = checkName(f[0], '第 ' + (i + 1) + ' 行玩家名', seen, 30);
          if (!NUM_RE.test(f[1])) fail('第 ' + (i + 1) + ' 行得分必须是有效数字');
          var score = Number(f[1]);
          if (!isFinite(score)) fail('第 ' + (i + 1) + ' 行得分必须是有限数字');
          if (score < -999999 || score > 999999) fail('第 ' + (i + 1) + ' 行得分须在 -999999~999999 之间');
          if (!decOk(score, 4)) fail('第 ' + (i + 1) + ' 行得分最多保留 4 位小数');
          players.push({ name: name, score: score });
        }
        var sorted = players.slice().sort(function (a, b) { return b.score - a.score; });
        var out = ['排名（同分并列）：'], rank = 0;
        for (i = 0; i < sorted.length; i++) {
          if (i === 0 || sorted[i].score !== sorted[i - 1].score) rank = i + 1;
          var tie = (i > 0 && sorted[i].score === sorted[i - 1].score) ||
            (i + 1 < sorted.length && sorted[i].score === sorted[i + 1].score);
          out.push(rank + '. ' + sorted[i].name + ' ' + fmt(sorted[i].score, 4) + ' 分' + (tie ? '（并列）' : ''));
        }
        return out.join('\n');
      }
    });

  add('tabletop-score-catchup', 'life', '追赶反超所需回合',
    '格式：领先者当前分,追赶者当前分,领先者每轮得分,追赶者每轮得分,剩余轮数。每轮结束双方各加固定得分，追赶者不低于领先者即追上（打平会注明）；分数 0~1000000、每轮得分 0~100000、剩余轮数 1~200 的整数。输出所需轮数及该轮比分或无法追上',
    '30,18,2,5,10', {
      '计算': function (s) {
        var v = splitNums(s, ['领先者当前分', '追赶者当前分', '领先者每轮得分', '追赶者每轮得分', '剩余轮数']);
        var lead = checkNum(v[0], '领先者当前分', 0, 1000000, true);
        var chase = checkNum(v[1], '追赶者当前分', 0, 1000000, true);
        var lr = checkNum(v[2], '领先者每轮得分', 0, 100000, true);
        var cr = checkNum(v[3], '追赶者每轮得分', 0, 100000, true);
        var remain = checkNum(v[4], '剩余轮数', 1, 200, true);
        if (chase >= lead) {
          return '追赶者当前 ' + chase + ' 分已不低于领先者 ' + lead + ' 分，无需追赶（0 轮；剩余 ' + remain + ' 轮）';
        }
        var gap = lead - chase, rate = cr - lr;
        if (rate <= 0) {
          return '分差 ' + gap + ' 分，追赶者每轮得分不高于领先者（净追 ' + rate + ' 分），剩余 ' + remain + ' 轮内无法追上';
        }
        var need = Math.ceil(gap / rate);
        if (need > remain) {
          return '分差 ' + gap + ' 分，每轮净追 ' + rate + ' 分，需要 ' + need + ' 轮，但仅剩 ' + remain + ' 轮，无法追上';
        }
        var leadAfter = lead + lr * need, chaseAfter = chase + cr * need, margin = chaseAfter - leadAfter;
        return '分差 ' + gap + ' 分，每轮净追 ' + rate + ' 分，需 ' + need + ' 轮追上（第 ' + need + ' 轮领先者 ' +
          leadAfter + ' 分、追赶者 ' + chaseAfter + ' 分，' + (margin === 0 ? '打平' : '追赶者领先 ' + margin + ' 分') +
          '；剩余 ' + remain + ' 轮）';
      }
    });

  add('tabletop-score-placement', 'life', '名次积分分配',
    '格式：两行。首行名次积分表（从第 1 名起，逗号分隔，1~20 项、每项 0~10000 的整数），次行完赛顺序（2~20 名玩家名，不重复且不超过 20 个字符）。超出积分表长度的完赛者得 0 分，输出每人得分与合计',
    '5,3,2,1\n甲,乙,丙,丁', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length !== 2) fail('需要两行：首行名次积分表，次行完赛顺序');
        var pf = csvSplit(lines[0]);
        if (pf.length < 1 || pf.length > 20) fail('名次积分表需要 1~20 项');
        var points = [], i;
        for (i = 0; i < pf.length; i++) points.push(intField(pf[i], '第 ' + (i + 1) + ' 名积分', 0, 10000));
        var nf = csvSplit(lines[1]);
        if (nf.length < 2 || nf.length > 20) fail('完赛玩家需要 2~20 人');
        var seen = Object.create(null), parts = [], total = 0;
        for (i = 0; i < nf.length; i++) {
          var name = checkName(nf[i], '第 ' + (i + 1) + ' 位玩家名', seen, 20);
          var pts = i < points.length ? points[i] : 0;
          total += pts;
          parts.push(name + ' ' + pts + ' 分' + (i < points.length ? '（第 ' + (i + 1) + ' 名）' : '（超出积分表，0 分）'));
        }
        return parts.join('；') + '；积分合计 ' + total + ' 分';
      }
    });

  add('tabletop-score-sheet', 'life', '回合得分表汇总',
    '格式：多行“玩家名,第1轮得分,第2轮得分,...”，空行忽略。玩家 1~20 人、轮数 1~20，各行轮数一致；得分为 -9999~9999 的整数，玩家名不重复且不超过 20 个字符。输出每人总分、各轮最高分与总领先者',
    '甲,10,12,8\n乙,9,15,11\n丙,12,10,13', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length > 20) fail('玩家不能超过 20 人');
        var seen = Object.create(null), players = [], roundCount = -1, i, j;
        for (i = 0; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length < 3 || f.length > 21) fail('第 ' + (i + 1) + ' 行应为“玩家名,第1轮得分,...”，轮数 1~20');
          var name = checkName(f[0], '第 ' + (i + 1) + ' 行玩家名', seen, 20);
          if (roundCount < 0) roundCount = f.length - 1;
          else if (f.length - 1 !== roundCount) {
            fail('第 ' + (i + 1) + ' 行有 ' + (f.length - 1) + ' 轮得分，应与首行的 ' + roundCount + ' 轮一致');
          }
          var scores = [];
          for (j = 1; j < f.length; j++) {
            scores.push(intField(f[j], '第 ' + (i + 1) + ' 行第 ' + j + ' 轮得分', -9999, 9999));
          }
          players.push({ name: name, scores: scores, total: 0 });
        }
        var bestTotal = -Infinity, leaders = [];
        for (i = 0; i < players.length; i++) {
          var tot = 0;
          for (j = 0; j < roundCount; j++) tot += players[i].scores[j];
          players[i].total = tot;
          if (tot > bestTotal) { bestTotal = tot; leaders = [players[i].name]; }
          else if (tot === bestTotal) leaders.push(players[i].name);
        }
        var totals = [];
        for (i = 0; i < players.length; i++) totals.push(players[i].name + ' ' + players[i].total);
        var roundText = [];
        for (j = 0; j < roundCount; j++) {
          var high = -Infinity, names = [];
          for (i = 0; i < players.length; i++) {
            var sc = players[i].scores[j];
            if (sc > high) { high = sc; names = [players[i].name]; }
            else if (sc === high) names.push(players[i].name);
          }
          roundText.push('第 ' + (j + 1) + ' 轮 ' + names.join('、') + ' ' + high + ' 分');
        }
        return '总分：' + totals.join('，') + '\n各轮最高：' + roundText.join('；') + '\n总领先：' +
          leaders.join('、') + (leaders.length > 1 ? ' 并列 ' : ' ') + bestTotal + ' 分';
      }
    });

  add('tabletop-score-elo', 'life', '对抗积分更新',
    '格式：A当前分,B当前分,K值,实际结果。按等级分公式 E=1/(1+10^((B-A)/400)) 更新，A新分=A+K×(S−E)，B新分=B+K×((1−S)−(1−E))；当前分 0~4000、K 值 1~100 的整数，实际结果只能为 1（A胜）、0.5（平）或 0（B胜）',
    '1500,1600,32,1', {
      '计算': function (s) {
        var v = splitNums(s, ['A当前分', 'B当前分', 'K值', '实际结果']);
        var a = checkNum(v[0], 'A当前分', 0, 4000, true);
        var b = checkNum(v[1], 'B当前分', 0, 4000, true);
        var k = checkNum(v[2], 'K值', 1, 100, true);
        var res = v[3];
        if (res !== 0 && res !== 0.5 && res !== 1) fail('实际结果只能为 1（A胜）、0.5（平）或 0（B胜）');
        var ea = 1 / (1 + Math.pow(10, (b - a) / 400));
        var changeA = k * (res - ea);
        return 'A 期望得分 ' + fmt(ea, 4) + '（B 期望 ' + fmt(1 - ea, 4) + '）；实际结果 ' + res + '：A 新分 ' +
          fmt(a + changeA, 2) + '，B 新分 ' + fmt(b - changeA, 2) + '（A 变化 ' + signed(changeA, 2) +
          '，B 变化 ' + signed(-changeA, 2) + '）';
      }
    });

  add('tabletop-score-league', 'life', '胜平负联赛积分',
    '格式：胜场数,平局数,负场数,每胜得分,每平得分,每负得分。场次各 0~1000 的整数且合计至少 1 场，各分值 -100~100 的整数。输出总场次、总积分与场均积分',
    '5,2,1,3,1,0', {
      '计算': function (s) {
        var v = splitNums(s, ['胜场数', '平局数', '负场数', '每胜得分', '每平得分', '每负得分']);
        var w = checkNum(v[0], '胜场数', 0, 1000, true);
        var d = checkNum(v[1], '平局数', 0, 1000, true);
        var l = checkNum(v[2], '负场数', 0, 1000, true);
        var pw = checkNum(v[3], '每胜得分', -100, 100, true);
        var pd = checkNum(v[4], '每平得分', -100, 100, true);
        var pl = checkNum(v[5], '每负得分', -100, 100, true);
        var games = w + d + l;
        if (games < 1) fail('胜、平、负场数之和至少为 1');
        var pts = w * pw + d * pd + l * pl;
        return '共 ' + games + ' 场（' + w + ' 胜 ' + d + ' 平 ' + l + ' 负）：总积分 ' + pts + '，场均 ' +
          fmt(pts / games, 3) + ' 分';
      }
    });

  add('tabletop-score-sets', 'life', '成套收集计分',
    '格式：多行“套系名,持有张数,每套所需张数,每套分值”，空行忽略。每满一套得分，余牌不计分；套系 1~12 行，持有张数 0~999、每套所需 2~99、每套分值 1~999 的整数，名称不重复且不超过 16 个字符。输出各套系完成套数、余牌、得分与合计',
    '红星,7,3,5\n蓝星,5,2,4', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length > 12) fail('套系不能超过 12 行');
        var seen = Object.create(null), details = [], totalSets = 0, totalLeft = 0, totalPts = 0, i;
        for (i = 0; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== 4) fail('第 ' + (i + 1) + ' 行格式应为“套系名,持有张数,每套所需张数,每套分值”');
          var name = checkName(f[0], '第 ' + (i + 1) + ' 行套系名', seen, 16);
          var count = intField(f[1], '第 ' + (i + 1) + ' 行持有张数', 0, 999);
          var need = intField(f[2], '第 ' + (i + 1) + ' 行每套所需张数', 2, 99);
          var value = intField(f[3], '第 ' + (i + 1) + ' 行每套分值', 1, 999);
          var sets = Math.floor(count / need), left = count % need, pts = sets * value;
          totalSets += sets; totalLeft += left; totalPts += pts;
          details.push(name + '：' + count + ' 张按 ' + need + ' 张/套完成 ' + sets + ' 套，余 ' + left + ' 张，得 ' + pts + ' 分');
        }
        return details.join('；') + '；合计完成 ' + totalSets + ' 套，余 ' + totalLeft + ' 张，总得分 ' + totalPts + ' 分';
      }
    });

  /* ==================== 版图、移动与赛事（9 项） ==================== */

  add('tabletop-grid-distance', 'life', '方格版图移动距离',
    '格式：起点列,起点行,终点列,终点行,移动方式。方格坐标从 1 起；移动方式 4=上下左右，8=八方向（斜走也计 1 步）；坐标 1~1000、移动方式只能为 4 或 8 的整数。输出最少步数与直走/斜走分解',
    '1,1,4,5,8', {
      '计算': function (s) {
        var v = splitNums(s, ['起点列', '起点行', '终点列', '终点行', '移动方式']);
        var c1 = checkNum(v[0], '起点列', 1, 1000, true);
        var r1 = checkNum(v[1], '起点行', 1, 1000, true);
        var c2 = checkNum(v[2], '终点列', 1, 1000, true);
        var r2 = checkNum(v[3], '终点行', 1, 1000, true);
        var mode = checkNum(v[4], '移动方式', 4, 8, true);
        if (mode !== 4 && mode !== 8) fail('移动方式只能为 4（四方向）或 8（八方向）');
        var dx = Math.abs(c2 - c1), dy = Math.abs(r2 - r1);
        if (dx === 0 && dy === 0) return '起点与终点相同，最少 0 步';
        if (mode === 4) return '四方向移动：最少 ' + (dx + dy) + ' 步（横向 ' + dx + ' 步 + 纵向 ' + dy + ' 步）';
        var diag = Math.min(dx, dy), straight = Math.max(dx, dy) - diag;
        return '八方向移动：最少 ' + (diag + straight) + ' 步（斜走 ' + diag + ' 步 + 直走 ' + straight + ' 步）';
      }
    });

  add('tabletop-grid-range', 'life', '射程覆盖格数',
    '格式：列数,行数,起点列,起点行,射程,范围类型。统计棋盘内距起点不超过射程的格数（含起点）；列数、行数 1~200，起点须在棋盘内，射程 0~200 的整数，范围类型 4=曼哈顿距离、8=切比雪夫距离。输出覆盖格数与占棋盘百分比',
    '8,8,4,4,2,4', {
      '计算': function (s) {
        var v = splitNums(s, ['列数', '行数', '起点列', '起点行', '射程', '范围类型']);
        var W = checkNum(v[0], '列数', 1, 200, true);
        var H = checkNum(v[1], '行数', 1, 200, true);
        var c0 = checkNum(v[2], '起点列', 1, W, true);
        var r0 = checkNum(v[3], '起点行', 1, H, true);
        var range = checkNum(v[4], '射程', 0, 200, true);
        var type = checkNum(v[5], '范围类型', 4, 8, true);
        if (type !== 4 && type !== 8) fail('范围类型只能为 4（曼哈顿距离）或 8（切比雪夫距离）');
        var count = 0, r, c;
        for (r = 1; r <= H; r++) {
          for (c = 1; c <= W; c++) {
            var dx = Math.abs(c - c0), dy = Math.abs(r - r0);
            var dist = type === 4 ? dx + dy : Math.max(dx, dy);
            if (dist <= range) count++;
          }
        }
        var total = W * H;
        return '棋盘 ' + W + '×' + H + '，起点 (' + c0 + ',' + r0 + ')，' + (type === 4 ? '曼哈顿' : '切比雪夫') +
          '射程 ' + range + '：覆盖 ' + count + ' 格，占 ' + pct(count / total) + '（含起点）';
      }
    });

  add('tabletop-grid-path', 'life', '障碍版图最短路',
    '格式：多行网格地图，字符 . 可通行、# 障碍、S 起点、T 终点（空行忽略）。只能上下左右移动；地图 1~30 行、1~30 列且为矩形，必须恰好各有一个 S 和 T。输出 S 到 T 的最短步数，不可达时明确提示',
    'S.#..\n.#.#.\n...T.', {
      '计算': function (s) {
        var t = toText(s);
        var raw = t.replace(/\r\n?/g, '\n').split('\n'), rows = [], i, j;
        for (i = 0; i < raw.length; i++) {
          var line = raw[i].trim();
          if (line !== '') rows.push(line);
        }
        if (!rows.length) fail('地图不能为空');
        if (rows.length > 30) fail('地图行数不能超过 30 行');
        var cols = rows[0].length;
        if (cols < 1 || cols > 30) fail('地图列数须在 1~30 之间');
        var hasS = false, hasT = false, sr = 0, sc = 0, gr = 0, gc = 0;
        for (i = 0; i < rows.length; i++) {
          if (rows[i].length !== cols) {
            fail('第 ' + (i + 1) + ' 行有 ' + rows[i].length + ' 列，应与首行的 ' + cols + ' 列一致');
          }
          for (j = 0; j < cols; j++) {
            var ch = rows[i][j];
            if (ch === 'S') {
              if (hasS) fail('地图只能有一个 S 起点');
              hasS = true; sr = i; sc = j;
            } else if (ch === 'T') {
              if (hasT) fail('地图只能有一个 T 终点');
              hasT = true; gr = i; gc = j;
            } else if (ch !== '.' && ch !== '#') {
              fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列字符“' + ch + '”无效，只能使用 . # S T');
            }
          }
        }
        if (!hasS) fail('地图缺少 S 起点');
        if (!hasT) fail('地图缺少 T 终点');
        var dist = [];
        for (i = 0; i < rows.length; i++) {
          dist.push([]);
          for (j = 0; j < cols; j++) dist[i].push(-1);
        }
        var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        var q = [[sr, sc]], head = 0;
        dist[sr][sc] = 0;
        while (head < q.length) {
          var cur = q[head++], r = cur[0], c = cur[1];
          if (r === gr && c === gc) break;
          for (var d = 0; d < 4; d++) {
            var nr = r + dirs[d][0], nc = c + dirs[d][1];
            if (nr >= 0 && nr < rows.length && nc >= 0 && nc < cols && dist[nr][nc] < 0 && rows[nr][nc] !== '#') {
              dist[nr][nc] = dist[r][c] + 1;
              q.push([nr, nc]);
            }
          }
        }
        var steps = dist[gr][gc];
        if (steps < 0) return '无法从 S 到达 T：' + rows.length + '×' + cols + ' 地图中没有可通行路径';
        return '最短 ' + steps + ' 步（从 S(' + (sr + 1) + ',' + (sc + 1) + ') 到 T(' + (gr + 1) + ',' + (gc + 1) +
          ')，共经过 ' + (steps + 1) + ' 格，向上/下/左/右移动）';
      }
    });

  add('tabletop-grid-rotate', 'life', '版图旋转坐标',
    '格式：列数,行数,列,行,旋转次数。把宽×高的矩形版图顺时针旋转 90° 若干次，求指定格子新坐标；列数、行数 1~200，列、行须在版图内，旋转次数 0~3 的整数。坐标从 1 起',
    '3,2,1,1,1', {
      '计算': function (s) {
        var v = splitNums(s, ['列数', '行数', '列', '行', '旋转次数']);
        var W0 = checkNum(v[0], '列数', 1, 200, true);
        var H0 = checkNum(v[1], '行数', 1, 200, true);
        var c = checkNum(v[2], '列', 1, W0, true);
        var r = checkNum(v[3], '行', 1, H0, true);
        var k = checkNum(v[4], '旋转次数', 0, 3, true);
        var ow = W0, oh = H0, oc = c, or = r;
        for (var t = 0; t < k; t++) {
          var nc = oh - or + 1, nr = oc, nw = oh, nh = ow;
          oc = nc; or = nr; ow = nw; oh = nh;
        }
        return W0 + '×' + H0 + ' 版图顺时针旋转 ' + k + ' 次后为 ' + ow + '×' + oh + '：格子 (' + c + ',' + r +
          ') → (' + oc + ',' + or + ')';
      }
    });

  add('tabletop-hex-distance', 'life', '六边形格距离',
    '格式：起点q,起点r,终点q,终点r。六边形版图轴向坐标距离 = (|Δq|+|Δr|+|Δq+Δr|)÷2；坐标 -10000~10000 的整数。输出六边形最短步数与坐标差',
    '0,0,2,-1', {
      '计算': function (s) {
        var v = splitNums(s, ['起点q', '起点r', '终点q', '终点r']);
        var q1 = checkNum(v[0], '起点q', -10000, 10000, true);
        var r1 = checkNum(v[1], '起点r', -10000, 10000, true);
        var q2 = checkNum(v[2], '终点q', -10000, 10000, true);
        var r2 = checkNum(v[3], '终点r', -10000, 10000, true);
        var dq = q2 - q1, dr = r2 - r1, ds = dq + dr;
        var dist = (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
        return '六边形轴向距离 ' + dist + ' 步（Δq=' + dq + '，Δr=' + dr + '，Δq+Δr=' + ds + '）';
      }
    });

  add('tabletop-hex-range', 'life', '六边形射程格数',
    '格式：射程。无限六边形版图上距起点不超过 R 的总格数 = 1+3R(R+1)，最外环格数 = 6R（R≥1）；射程 0~1000 的整数。输出范围内总格数（含起点）与本环格数',
    '2', {
      '计算': function (s) {
        var v = splitNums(s, ['射程']);
        var R = checkNum(v[0], '射程', 0, 1000, true);
        var total = 1 + 3 * R * (R + 1), ring = R === 0 ? 0 : 6 * R;
        return '六边形射程 ' + R + '：范围共 ' + total + ' 格（含起点）' +
          (R === 0 ? '，无外环' : '，最外环 ' + ring + ' 格');
      }
    });

  add('tabletop-area-majority', 'life', '区域控制统计',
    '格式：首行玩家名（逗号分隔，2~6 人），其后每行“区域名,玩家1单位数,玩家2单位数,...”，空行忽略。区域 1~20 个，单位数 0~999 的整数；名称不重复且玩家名不超过 12、区域名不超过 16 个字符。每区单位数严格最多者控制，并列最多则无人控制；输出各区控制者与统计',
    '甲,乙,丙\n北境,3,2,1\n港口,2,2,3\n森林,1,4,0', {
      '计算': function (s) {
        var lines = dataLines(s);
        if (lines.length < 2) fail('需要首行玩家名，以及至少 1 行“区域名,各玩家单位数”');
        if (lines.length > 21) fail('区域不能超过 20 个');
        var players = csvSplit(lines[0]), i, j;
        if (players.length < 2 || players.length > 6) fail('玩家需要 2~6 人（首行用逗号分隔玩家名）');
        var seenP = Object.create(null), names = [];
        for (i = 0; i < players.length; i++) names.push(checkName(players[i], '第 ' + (i + 1) + ' 个玩家名', seenP, 12));
        var P = names.length, seenR = Object.create(null), regions = [];
        for (i = 1; i < lines.length; i++) {
          var f = csvSplit(lines[i]);
          if (f.length !== P + 1) fail('第 ' + (i + 1) + ' 行应有 1 个区域名和 ' + P + ' 个玩家单位数，实际 ' + f.length + ' 列');
          var rn = checkName(f[0], '第 ' + (i + 1) + ' 行区域名', seenR, 16);
          var counts = [];
          for (j = 1; j < f.length; j++) {
            counts.push(intField(f[j], '第 ' + (i + 1) + ' 行“' + rn + '”的' + names[j - 1] + '单位数', 0, 999));
          }
          regions.push({ name: rn, counts: counts });
        }
        var ctrlCount = [], ctrlRegions = [], regionText = [], none = 0;
        for (i = 0; i < P; i++) { ctrlCount.push(0); ctrlRegions.push([]); }
        for (i = 0; i < regions.length; i++) {
          var reg = regions[i], max = -1, winners = [];
          for (j = 0; j < P; j++) {
            var val = reg.counts[j];
            if (val > max) { max = val; winners = [j]; }
            else if (val === max) winners.push(j);
          }
          if (winners.length === 1 && max > 0) {
            ctrlCount[winners[0]]++;
            ctrlRegions[winners[0]].push(reg.name);
            regionText.push(reg.name + '→' + names[winners[0]]);
          } else {
            none++;
            var tieNames = winners.map(function (x) { return names[x]; }).join('、');
            regionText.push(reg.name + '→无人控制' + (max > 0 ? '（' + tieNames + '并列 ' + max + '）' : '（全为 0）'));
          }
        }
        var sumText = [];
        for (i = 0; i < P; i++) {
          sumText.push(names[i] + ' ' + ctrlCount[i] + ' 区' +
            (ctrlRegions[i].length ? '（' + ctrlRegions[i].join('、') + '）' : ''));
        }
        return '区域控制：' + regionText.join('；') + '；统计：' + sumText.join('、') + '；无人控制 ' + none + ' 区';
      }
    });

  add('tabletop-event-tables', 'life', '比赛桌数与轮空编排',
    '格式：玩家人数,每桌人数,轮数。每轮尽量坐满，剩余不足一桌者轮空；玩家人数 2~500 且不少于每桌人数，每桌人数 2~12，轮数 1~30 的整数。输出每轮桌数、轮空人数与累计桌次',
    '10,4,3', {
      '计算': function (s) {
        var v = splitNums(s, ['玩家人数', '每桌人数', '轮数']);
        var players = checkNum(v[0], '玩家人数', 2, 500, true);
        var seats = checkNum(v[1], '每桌人数', 2, 12, true);
        var rounds = checkNum(v[2], '轮数', 1, 30, true);
        if (players < seats) fail('玩家人数不能少于每桌人数');
        var tables = Math.floor(players / seats), byes = players % seats;
        return players + ' 人分 ' + seats + ' 人桌：每轮 ' + tables + ' 桌、轮空 ' + byes + ' 人；' + rounds +
          ' 轮共 ' + (tables * rounds) + ' 桌次、轮空 ' + (byes * rounds) + ' 人次';
      }
    });

  add('tabletop-event-roundrobin', 'life', '单循环赛场次',
    '格式：玩家人数。单循环赛每两人交手一次，总场次 = N(N−1)÷2；偶数人需 N−1 轮，奇数人需 N 轮且每轮 1 人轮空；玩家人数 2~64 的整数。输出总场次、轮数、每轮场次与轮空人次',
    '5', {
      '计算': function (s) {
        var v = splitNums(s, ['玩家人数']);
        var n = checkNum(v[0], '玩家人数', 2, 64, true);
        var matches = n * (n - 1) / 2;
        var rounds = n % 2 === 0 ? n - 1 : n;
        var perRound = Math.floor(n / 2);
        return n + ' 人单循环：共 ' + matches + ' 场；需 ' + rounds + ' 轮，每轮 ' + perRound + ' 场' +
          (n % 2 === 1 ? '、1 人轮空（共 ' + rounds + ' 人次）' : '、无轮空');
      }
    });

  /* ======================================================================
   * Node 自测：node tabletop.js
   * ====================================================================== */

  function selfTest() {
    var passed = 0, failed = 0;

    function ok(cond, msg) {
      if (cond) passed++;
      else { failed++; console.error('失败：' + msg); }
    }

    function run(id, input) {
      if (!local[id]) throw Error('未注册工具：' + id);
      return local[id].actions['计算'](input);
    }

    function expect(id, input, re) {
      try {
        var out = run(id, input);
        if (typeof out !== 'string' || !out.trim()) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出为空或不是字符串'); return;
        }
        if (/NaN|Infinity|undefined|null/.test(out)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出含异常内容：' + out); return;
        }
        if (re && !re.test(out)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出不符合预期：' + out); return;
        }
        passed++;
      } catch (e) {
        failed++; console.error('失败 ' + id + '("' + input + '")：不应抛错，却报 ' + (e && e.message));
      }
    }

    function expectThrow(id, input, re) {
      try {
        run(id, input);
        failed++; console.error('失败 ' + id + '("' + input + '")：应当抛错但没有');
      } catch (e) {
        var msg = e && e.message;
        if (typeof msg === 'string' && /[\u4e00-\u9fff]/.test(msg) && (!re || re.test(msg))) passed++;
        else { failed++; console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期：' + msg); }
      }
    }

    function countWays(out) {
      var lines = out.split('\n').slice(1), sum = 0;
      for (var i = 0; i < lines.length; i++) {
        var m = /：(\d+) 种/.exec(lines[i]);
        if (m) sum += Number(m[1]);
      }
      return sum;
    }

    var ids = Object.keys(local);

    /* ---------- 1. 注册结构、命名与示例 ---------- */
    ok(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length + ' 个');
    ok(new Set(ids).size === 40, '工具 ID 不应重复');
    var seenNames = Object.create(null);
    ids.forEach(function (id) {
      var item = local[id], acts = item.actions;
      ok(item.cat === 'life', id + ' 分类应为 life');
      ok(/^tabletop-[a-z0-9-]+$/.test(id), id + ' 的 ID 应以 tabletop- 开头且只含小写字母、数字、连字符');
      ok(typeof item.name === 'string' && item.name.trim() !== '', id + ' 缺少中文名');
      ok(!seenNames[item.name], id + ' 中文名与其他工具重复：' + item.name);
      seenNames[item.name] = true;
      ok(typeof item.desc === 'string' && item.desc.indexOf('格式：') === 0, id + ' 说明应以“格式：”开头');
      ok(/\d+\s*~\s*\d+/.test(item.desc), id + ' 说明应写明数值限制');
      ok(typeof item.sample === 'string' && item.sample.trim() !== '', id + ' 缺少示例字符串');
      ok(acts && Object.keys(acts).length === 1 && typeof acts['计算'] === 'function', id + ' 应只提供一个“计算”动作');
      expect(id, item.sample, /^[\s\S]+$/);
    });

    /* ---------- 2. 通用输入校验与分隔符归一 ---------- */
    var checkedSep = 0;
    ids.forEach(function (id) {
      expectThrow(id, '', /输入不能为空/);
      expectThrow(id, '   \n\t ', /输入不能为空/);
      expectThrow(id, 123, /输入必须是文本/);
      expectThrow(id, null, /输入必须是文本/);
      var sample = local[id].sample;
      if (sample.indexOf('\n') < 0 && sample.indexOf(',') >= 0) {
        var base = run(id, sample);
        try {
          ok(run(id, sample.replace(/,/g, '，')) === base, id + ' 的中文逗号应与英文逗号等价');
          ok(run(id, '  ' + sample.split(',').join(' , ') + '  ') === base, id + ' 的逗号两侧空白应被忽略');
          checkedSep++;
        } catch (e) {
          failed++; console.error('失败 ' + id + '：分隔符或空白变体报错：' + (e && e.message));
        }
      }
    });
    ok(checkedSep === 29, '应有 29 个单行逗号示例工具检查分隔符归一，实际 ' + checkedSep + ' 个');

    /* ---------- 3. 骰池与概率（9 项） ---------- */
    expect('tabletop-dice-sum-dist', '3,6,12',
      /^3d6 共 216 种结果；和≥12 共 81 种（37\.5%）；期望和 10\.5\n和 3：1 种（0\.46%）/);
    expect('tabletop-dice-sum-dist', '3,6,12', /和 7：15 种（6\.94%）/);
    expect('tabletop-dice-sum-dist', '3,6,12', /和 18：1 种（0\.46%）$/);
    expect('tabletop-dice-sum-dist', '2,6,7',
      /^2d6 共 36 种结果；和≥7 共 21 种（58\.33%）；期望和 7\n/);
    expect('tabletop-dice-sum-dist', '1,12,12',
      /^1d12 共 12 种结果；和≥12 共 1 种（8\.33%）；期望和 6\.5\n/);
    expect('tabletop-dice-sum-dist', '6,12,72',
      /^6d12 共 2985984 种结果；和≥72 共 1 种（0\.000033%）；期望和 39\n/);
    expectThrow('tabletop-dice-sum-dist', '0,6,7', /骰子数/);
    expectThrow('tabletop-dice-sum-dist', '3,13,12', /面数/);
    expectThrow('tabletop-dice-sum-dist', '3,6,0', /达标总和/);
    expectThrow('tabletop-dice-sum-dist', '3,6,19', /达标总和/);
    expectThrow('tabletop-dice-sum-dist', '3.5,6,7', /整数/);
    expectThrow('tabletop-dice-sum-dist', '3,6', /需要 3 个数字/);
    expectThrow('tabletop-dice-sum-dist', '3,6,7,8', /需要 3 个数字/);

    expect('tabletop-dice-success-dist', '4,6,4',
      /^4d6 检定（点数≥4 成功）：共 1296 种，期望成功 2 次\n成功 0：81 种（6\.25%）/);
    expect('tabletop-dice-success-dist', '4,6,4', /成功 2：486 种（37\.5%）/);
    expect('tabletop-dice-success-dist', '4,6,4', /成功 4：81 种（6\.25%）$/);
    expect('tabletop-dice-success-dist', '1,2,2', /成功 0：1 种（50%）\n成功 1：1 种（50%）$/);
    expect('tabletop-dice-success-dist', '12,20,2',
      /^12d20 检定（点数≥2 成功）：共 4096000000000000 种，期望成功 11\.4 次\n成功 0：1 种（2\.44e-14%）/);
    expectThrow('tabletop-dice-success-dist', '13,6,4', /骰子数/);
    expectThrow('tabletop-dice-success-dist', '4,21,4', /面数/);
    expectThrow('tabletop-dice-success-dist', '4,6,1', /成功阈值/);
    expectThrow('tabletop-dice-success-dist', '4,6,7', /成功阈值/);
    expectThrow('tabletop-dice-success-dist', '4,6,4.5', /整数/);

    expect('tabletop-dice-reroll-expect', '5,6,2,1',
      /^掷出≤2 点时重掷，最多 1 次：单骰期望 4\.1667（普通 3\.5，提升 0\.6667）；5 颗骰子总期望 20\.8333$/);
    expect('tabletop-dice-reroll-expect', '1,6,0,1', /单骰期望 3\.5（普通 3\.5，提升 0）；1 颗骰子总期望 3\.5$/);
    expect('tabletop-dice-reroll-expect', '1,6,5,1', /单骰期望 3\.9167（普通 3\.5，提升 0\.4167）；1 颗骰子总期望 3\.9167$/);
    expect('tabletop-dice-reroll-expect', '1,6,5,20', /单骰期望 5\.9348（普通 3\.5，提升 2\.4348）/);
    expect('tabletop-dice-reroll-expect', '100,100,99,20', /单骰期望 59\.5136（普通 50\.5，提升 9\.0136）；100 颗骰子总期望 5951\.3607/);
    expectThrow('tabletop-dice-reroll-expect', '1,6,6,1', /重掷阈值/);
    expectThrow('tabletop-dice-reroll-expect', '1,6,-1,1', /重掷阈值/);
    expectThrow('tabletop-dice-reroll-expect', '1,6,2,0', /最多次数/);
    expectThrow('tabletop-dice-reroll-expect', '1,6,2,21', /最多次数/);
    expectThrow('tabletop-dice-reroll-expect', '101,6,2,1', /骰子数/);
    expectThrow('tabletop-dice-reroll-expect', '1,101,2,1', /面数/);

    expect('tabletop-dice-explode', '5,6',
      /^6 面爆骰（掷出 6 点追加一骰）：单骰期望 4\.2（普通 3\.5，提升 0\.7），至少爆 1 次概率 16\.67%；5 颗骰子总期望 21$/);
    expect('tabletop-dice-explode', '1,2',
      /单骰期望 3（普通 1\.5，提升 1\.5），至少爆 1 次概率 50%；1 颗骰子总期望 3$/);
    expect('tabletop-dice-explode', '100,100', /单骰期望 51\.0101（普通 50\.5，提升 0\.5101），至少爆 1 次概率 1%；100 颗骰子总期望 5101\.0101$/);
    expectThrow('tabletop-dice-explode', '0,6', /骰子数/);
    expectThrow('tabletop-dice-explode', '1,1', /面数/);
    expectThrow('tabletop-dice-explode', '1,101', /面数/);
    expectThrow('tabletop-dice-explode', '1.5,6', /整数/);

    expect('tabletop-dice-adv', '20,12,1',
      /^d20 目标≥12，优势（取高）：达标率 69\.75%（普通 45%）；期望点数 13\.825（普通 10\.5）$/);
    expect('tabletop-dice-adv', '20,12,-1',
      /^d20 目标≥12，劣势（取低）：达标率 20\.25%（普通 45%）；期望点数 7\.175（普通 10\.5）$/);
    expect('tabletop-dice-adv', '20,12,0', /普通单骰：达标率 45%（普通 45%）；期望点数 10\.5（普通 10\.5）$/);
    expect('tabletop-dice-adv', '2,2,1', /优势（取高）：达标率 75%（普通 50%）；期望点数 1\.75（普通 1\.5）$/);
    expectThrow('tabletop-dice-adv', '20,0,1', /目标值/);
    expectThrow('tabletop-dice-adv', '20,21,1', /目标值/);
    expectThrow('tabletop-dice-adv', '20,12,2', /模式/);
    expectThrow('tabletop-dice-adv', '20,12,0.5', /整数/);

    expect('tabletop-dice-opposed', '20,3,20,1',
      /^攻方 d20\+3 对守方 d20\+1：攻方胜 57\.25%，平局 4\.5%，守方胜 38\.25%（守方含平局 42\.75%）$/);
    expect('tabletop-dice-opposed', '6,0,6,0',
      /攻方胜 41\.67%，平局 16\.67%，守方胜 41\.67%（守方含平局 58\.33%）$/);
    expect('tabletop-dice-opposed', '2,-50,2,50',
      /^攻方 d2-50 对守方 d2\+50：攻方胜 0%，平局 0%，守方胜 100%（守方含平局 100%）$/);
    expectThrow('tabletop-dice-opposed', '1,0,6,0', /攻击面数/);
    expectThrow('tabletop-dice-opposed', '6,51,6,0', /攻击加值/);
    expectThrow('tabletop-dice-opposed', '6,0,6,-51', /防御加值/);
    expectThrow('tabletop-dice-opposed', '6,0,6', /需要 4 个数字/);

    expect('tabletop-dice-pool-opposed', '4,3,6,4',
      /^4d6 对 3d6（点数≥4 成功）：攻方胜 50%，平局 27\.34%，守方胜 22\.66%；期望成功差 \+0\.5$/);
    expect('tabletop-dice-pool-opposed', '3,4,6,4',
      /^3d6 对 4d6（点数≥4 成功）：攻方胜 22\.66%，平局 27\.34%，守方胜 50%；期望成功差 -0\.5$/);
    expect('tabletop-dice-pool-opposed', '1,1,2,2',
      /^1d2 对 1d2（点数≥2 成功）：攻方胜 25%，平局 50%，守方胜 25%；期望成功差 0$/);
    expectThrow('tabletop-dice-pool-opposed', '11,3,6,4', /攻方骰数/);
    expectThrow('tabletop-dice-pool-opposed', '4,0,6,4', /守方骰数/);
    expectThrow('tabletop-dice-pool-opposed', '4,3,21,4', /面数/);
    expectThrow('tabletop-dice-pool-opposed', '4,3,6,1', /成功阈值/);
    expectThrow('tabletop-dice-pool-opposed', '4,3,6,7', /成功阈值/);

    expect('tabletop-dice-keep-high', '4,6,2,1',
      /^4d6 取高保留 2 颗：期望总和 9\.3441，平均每颗 4\.6721；全保留期望 14，变化 -4\.6559$/);
    expect('tabletop-dice-keep-high', '4,6,2,-1',
      /^4d6 取低保留 2 颗：期望总和 4\.6559，平均每颗 2\.3279；全保留期望 14，变化 -9\.3441$/);
    expect('tabletop-dice-keep-high', '3,6,3,1', /期望总和 10\.5，平均每颗 3\.5；全保留期望 10\.5，变化 0$/);
    expect('tabletop-dice-keep-high', '1,100,1,-1', /期望总和 50\.5，平均每颗 50\.5；全保留期望 50\.5，变化 0$/);
    expectThrow('tabletop-dice-keep-high', '4,6,2,0', /模式只能为/);
    expectThrow('tabletop-dice-keep-high', '4,6,5,1', /保留数/);
    expectThrow('tabletop-dice-keep-high', '4,6,0,1', /保留数/);
    expectThrow('tabletop-dice-keep-high', '4,6,2,2', /模式/);

    expect('tabletop-dice-pairs', '5,6',
      /^5d6：至少一对同点 90\.74%，全部不同 9\.26%；同点配对数期望 1\.6667$/);
    expect('tabletop-dice-pairs', '1,6', /^1d6：至少一对同点 0%，全部不同 100%；同点配对数期望 0$/);
    expect('tabletop-dice-pairs', '3,2', /^3d2：至少一对同点 100%，全部不同 0%；同点配对数期望 1\.5$/);
    expect('tabletop-dice-pairs', '6,6', /至少一对同点 98\.46%，全部不同 1\.54%；同点配对数期望 2\.5$/);
    expectThrow('tabletop-dice-pairs', '31,6', /骰子数/);
    expectThrow('tabletop-dice-pairs', '1,101', /面数/);
    expectThrow('tabletop-dice-pairs', '1.5,6', /整数/);

    /* ---------- 4. 抽牌、盲抽与牌组（7 项） ---------- */
    expect('tabletop-card-draw', '40,8,5,1',
      /^40 张牌含 8 张目标牌，无放回抽 5 张：至少 1 张概率 69\.4%（恰好 1 张 43\.72%）；目标牌期望 1 张$/);
    expect('tabletop-card-draw', '52,4,5,1',
      /^52 张牌含 4 张目标牌，无放回抽 5 张：至少 1 张概率 34\.12%（恰好 1 张 29\.95%）；目标牌期望 0\.385 张$/);
    expect('tabletop-card-draw', '10,10,3,3', /至少 3 张概率 100%（恰好 3 张 100%）；目标牌期望 3 张$/);
    expect('tabletop-card-draw', '10,0,3,1', /至少 1 张概率 0%（恰好 1 张 0%）；目标牌期望 0 张$/);
    expect('tabletop-card-draw', '10,5,3,0', /至少 0 张概率 100%（恰好 0 张 8\.33%）；目标牌期望 1\.5 张$/);
    expect('tabletop-card-draw', '10,5,3,2', /至少 2 张概率 50%（恰好 2 张 41\.67%）；目标牌期望 1\.5 张$/);
    expectThrow('tabletop-card-draw', '501,8,5,1', /牌堆总数/);
    expectThrow('tabletop-card-draw', '40,41,5,1', /目标牌数/);
    expectThrow('tabletop-card-draw', '40,8,0,1', /抽牌数/);
    expectThrow('tabletop-card-draw', '40,8,5,6', /至少几张/);
    expectThrow('tabletop-card-draw', '40,8,5,-1', /至少几张/);
    expectThrow('tabletop-card-draw', '40,8,5', /需要 4 个数字/);

    var hp = run('tabletop-card-hand-pattern', '13,4,5');
    ok(/^13 种点数 × 4 种花色，抽 5 张（共 2598960 种）：\n全部不同：1317888 种（50\.71%）\n一对：1098240 种（42\.26%）\n两对：123552 种（4\.75%）\n三条：54912 种（2\.11%）\n葫芦：3744 种（0\.14%）\n四条：624 种（0\.02%）$/.test(hp),
      '起手牌 13×4 抽 5 的重复结构概率不符：' + hp);
    ok(countWays(hp) === 2598960, '起手牌 13×4 抽 5 各类方式数之和应等于 2598960');
    var hp2 = run('tabletop-card-hand-pattern', '5,2,2');
    ok(/^5 种点数 × 2 种花色，抽 2 张（共 45 种）：\n全部不同：40 种（88\.89%）\n一对：5 种（11\.11%）$/.test(hp2),
      '起手牌 5×2 抽 2 的输出不符：' + hp2);
    var hp3 = run('tabletop-card-hand-pattern', '5,4,6');
    ok(/其他：2320 种（5\.99%）$/.test(hp3) && countWays(hp3) === 38760, '起手牌 5×4 抽 6 应含“其他”且合计 38760');
    var hp4 = run('tabletop-card-hand-pattern', '20,4,8');
    ok(countWays(hp4) === 28987537150, '起手牌 20×4 抽 8 各类方式数之和应等于 28987537150');
    expectThrow('tabletop-card-hand-pattern', '4,4,5', /点数种数/);
    expectThrow('tabletop-card-hand-pattern', '5,5,5', /花色数/);
    expectThrow('tabletop-card-hand-pattern', '5,4,9', /手牌张数/);
    expectThrow('tabletop-card-hand-pattern', '5,4,0', /手牌张数/);
    expectThrow('tabletop-card-hand-pattern', '13,4,5.5', /整数/);

    expect('tabletop-card-mulligan', '40,8,5',
      /^起手 5 张命中率 69\.4%；全换放回后命中率 90\.63%（提升 21\.24 个百分点）；起手落空时换牌命中率 69\.4%（放回后牌堆恢复原构成）$/);
    expect('tabletop-card-mulligan', '5,1,4',
      /^起手 4 张命中率 80%；全换放回后命中率 96%（提升 16 个百分点）；起手落空时换牌命中率 80%（放回后牌堆恢复原构成）$/);
    expect('tabletop-card-mulligan', '2,0,1',
      /^起手 1 张命中率 0%；全换放回后命中率 0%（提升 0 个百分点）；起手落空时换牌命中率 0%（放回后牌堆恢复原构成）$/);
    expect('tabletop-card-mulligan', '2,1,1',
      /^起手 1 张命中率 50%；全换放回后命中率 75%（提升 25 个百分点）；起手落空时换牌命中率 50%（放回后牌堆恢复原构成）$/);
    expect('tabletop-card-mulligan', '2,2,1', /起手 1 张命中率 100%；全换放回后命中率 100%/);
    expect('tabletop-card-mulligan', '500,250,250', /起手 250 张命中率 100%；全换放回后命中率 100%/);
    expectThrow('tabletop-card-mulligan', '40,8,41', /起手张数/);
    expectThrow('tabletop-card-mulligan', '40,8,0', /起手张数/);
    expectThrow('tabletop-card-mulligan', '1,0,1', /牌堆总数/);
    expectThrow('tabletop-card-mulligan', '40,41,5', /目标牌数/);
    expectThrow('tabletop-card-mulligan', '40,8', /需要 3 个数字/);

    expect('tabletop-card-cost-curve', '0,4\n1,10\n2,12\n3,8\n4,4\n5,2',
      /^共 40 张，平均费用 2\.1，中位费用 2；费用 0：4 张（10%）；费用 1：10 张（25%）；费用 2：12 张（30%）；费用 3：8 张（20%）；费用 4：4 张（10%）；费用 5：2 张（5%）$/);
    expect('tabletop-card-cost-curve', '1,1\n1,2\n2,1', /^共 4 张，平均费用 1\.25，中位费用 1；费用 1：3 张（75%）；费用 2：1 张（25%）$/);
    expect('tabletop-card-cost-curve', '0,2', /^共 2 张，平均费用 0，中位费用 0；费用 0：2 张（100%）$/);
    expect('tabletop-card-cost-curve', '0,10\n1,1', /^共 11 张，平均费用 0\.091，中位费用 0；费用 0：10 张（90\.91%）；费用 1：1 张（9\.09%）$/);
    expect('tabletop-card-cost-curve', '1,1\n2,10', /^共 11 张，平均费用 1\.909，中位费用 2；费用 1：1 张（9\.09%）；费用 2：10 张（90\.91%）$/);
    expect('tabletop-card-cost-curve', '1,1\n\n2,1', /^共 2 张，平均费用 1\.5，中位费用 1；费用 1：1 张（50%）；费用 2：1 张（50%）$/);
    expect('tabletop-card-cost-curve', '1，1\n2，1', /^共 2 张，平均费用 1\.5，中位费用 1；费用 1：1 张（50%）；费用 2：1 张（50%）$/);
    expectThrow('tabletop-card-cost-curve', '1', /格式应为/);
    expectThrow('tabletop-card-cost-curve', '1,2,3', /格式应为/);
    expectThrow('tabletop-card-cost-curve', '21,1', /第 1 行费用/);
    expectThrow('tabletop-card-cost-curve', '1,0', /第 1 行张数/);
    expectThrow('tabletop-card-cost-curve', '1,1000', /第 1 行张数/);
    expectThrow('tabletop-card-cost-curve', '1,2.5', /第 1 行张数必须是整数/);
    var manyCosts = [], ci;
    for (ci = 0; ci < 31; ci++) manyCosts.push('1,1');
    expectThrow('tabletop-card-cost-curve', manyCosts.join('\n'), /不能超过 30 行/);
    var manyCards = [];
    for (ci = 0; ci < 11; ci++) manyCards.push('0,999');
    expectThrow('tabletop-card-cost-curve', manyCards.join('\n'), /总张数不能超过 9999 张/);

    expect('tabletop-card-deal', '40,3',
      /^40 张分 3 堆：14、13、13（基准 13 张，余 1 张依次分给前 1 堆；最多 14，最少 13）$/);
    expect('tabletop-card-deal', '9,3', /^9 张分 3 堆：3、3、3（每堆 3 张，无余数；最多 3，最少 3）$/);
    expect('tabletop-card-deal', '1,1', /^1 张分 1 堆：1（每堆 1 张，无余数；最多 1，最少 1）$/);
    expect('tabletop-card-deal', '1000,50', /^1000 张分 50 堆：20、20、/);
    expectThrow('tabletop-card-deal', '0,1', /总张数/);
    expectThrow('tabletop-card-deal', '1001,1', /总张数/);
    expectThrow('tabletop-card-deal', '5,0', /牌堆数/);
    expectThrow('tabletop-card-deal', '5,6', /牌堆数/);
    expectThrow('tabletop-card-deal', '100,51', /牌堆数/);
    expectThrow('tabletop-card-deal', '10,2.5', /整数/);

    expect('tabletop-bag-draw', '2\n红,6\n蓝,4',
      /^袋中共 10 枚，无放回抽 2 枚，共 45 种等可能结果：\n红 1、蓝 1：24 种（53\.33%）\n红 2：15 种（33\.33%）\n蓝 2：6 种（13\.33%）$/);
    expect('tabletop-bag-draw', '3\n红,3\n蓝,2\n绿,1', /^袋中共 6 枚，无放回抽 3 枚，共 20 种等可能结果：/);
    expect('tabletop-bag-draw', '3\n红,3\n蓝,2\n绿,1', /红 1、蓝 1、绿 1：6 种（30%）/);
    expect('tabletop-bag-draw', '3\n红,3\n蓝,2\n绿,1', /蓝 2、绿 1：1 种（5%）/);
    expect('tabletop-bag-draw', '1\n甲,1\n乙,1', /^袋中共 2 枚，无放回抽 1 枚，共 2 种等可能结果：\n/);
    expect('tabletop-bag-draw', '1\n甲,1\n乙,1', /甲 1：1 种（50%）/);
    expect('tabletop-bag-draw', '1\n甲,1\n乙,1', /乙 1：1 种（50%）/);
    expectThrow('tabletop-bag-draw', '0\n红,1\n蓝,1', /抽取数量/);
    expectThrow('tabletop-bag-draw', '3\n红,1\n蓝,1', /抽取数量不能超过/);
    expectThrow('tabletop-bag-draw', '2\n红,6', /至少 2 行/);
    expectThrow('tabletop-bag-draw', '2\n甲,1\n乙,1\n丙,1\n丁,1\n戊,1', /类型最多 4 种/);
    expectThrow('tabletop-bag-draw', '2\n红,1\n红,2', /类型名重复/);
    expectThrow('tabletop-bag-draw', '2\n红,0\n蓝,2', /第 2 行数量/);
    expectThrow('tabletop-bag-draw', '2\n红\n蓝,2', /第 2 行格式应为/);
    expectThrow('tabletop-bag-draw', '1\n甲,40\n乙,30', /袋中总数不能超过 60/);
    expectThrow('tabletop-bag-draw', '2.5\n红,1\n蓝,1', /首行抽取数量必须是整数/);

    expect('tabletop-card-deck-check', '40,60\n突袭,12,12\n格挡,10,12\n侦察,9,10\n补给,9,10',
      /^共 40 张，符合 40~60 张要求\n同名上限均未超出\n构成：突袭 12 张（30%）、格挡 10 张（25%）、侦察 9 张（22\.5%）、补给 9 张（22\.5%）$/);
    expect('tabletop-card-deck-check', '40,60\n突袭,5,4\n格挡,30,99',
      /^共 35 张，不符合 40~60 张要求：少于下限 40 张（缺 5 张）\n同名超限：突袭 5 张 > 上限 4 张\n构成：突袭 5 张（14\.29%）、格挡 30 张（85\.71%）$/);
    expect('tabletop-card-deck-check', '10,20\n甲,15,99\n乙,10,99',
      /^共 25 张，不符合 10~20 张要求：超过上限 20 张（多 5 张）\n同名上限均未超出\n/);
    expectThrow('tabletop-card-deck-check', '0,10\n甲,1,1', /总张数下限/);
    expectThrow('tabletop-card-deck-check', '10,9\n甲,1,1', /总张数上限/);
    expectThrow('tabletop-card-deck-check', '40,60', /至少 1 行/);
    expectThrow('tabletop-card-deck-check', '40,60\n甲,1', /格式应为/);
    expectThrow('tabletop-card-deck-check', '40,60\n甲,1,1\n甲,2,2', /牌名重复/);
    expectThrow('tabletop-card-deck-check', '40,60\n甲,100,4', /张数/);
    expectThrow('tabletop-card-deck-check', '40,60\n甲,1,0', /同名上限/);
    var manyCardsCheck = ['40,60'];
    for (ci = 0; ci < 31; ci++) manyCardsCheck.push('牌' + ci + ',1,1');
    expectThrow('tabletop-card-deck-check', manyCardsCheck.join('\n'), /不能超过 30 行/);

    /* ---------- 5. 回合、资源与行动（8 项） ---------- */
    expect('tabletop-turn-snake', '4,6',
      /^第 6 签：第 2 轮第 2 顺位（该轮逆序 4→1），由玩家 3 选中$/);
    expect('tabletop-turn-snake', '4,1', /^第 1 签：第 1 轮第 1 顺位（该轮正序 1→4），由玩家 1 选中$/);
    expect('tabletop-turn-snake', '4,4', /第 4 签：第 1 轮第 4 顺位（该轮正序 1→4），由玩家 4 选中$/);
    expect('tabletop-turn-snake', '4,5', /第 5 签：第 2 轮第 1 顺位（该轮逆序 4→1），由玩家 4 选中$/);
    expect('tabletop-turn-snake', '4,8', /第 8 签：第 2 轮第 4 顺位（该轮逆序 4→1），由玩家 1 选中$/);
    expect('tabletop-turn-snake', '4,9', /第 9 签：第 3 轮第 1 顺位（该轮正序 1→4），由玩家 1 选中$/);
    expect('tabletop-turn-snake', '20,10000', /第 10000 签：第 500 轮第 20 顺位（该轮逆序 20→1），由玩家 1 选中$/);
    expectThrow('tabletop-turn-snake', '1,5', /玩家数/);
    expectThrow('tabletop-turn-snake', '21,5', /玩家数/);
    expectThrow('tabletop-turn-snake', '4,0', /签位数/);
    expectThrow('tabletop-turn-snake', '4,10001', /签位数/);
    expectThrow('tabletop-turn-snake', '4.5,5', /整数/);

    expect('tabletop-turn-time-budget', '120,4,5,5',
      /^总时长 120 分钟，扣除公共结算 25 分钟（5 分钟×5 轮）后剩 95 分钟；4 人×5 轮 = 20 个玩家回合，每个回合 285 秒（4 分 45 秒）$/);
    expect('tabletop-turn-time-budget', '100,3,3,5',
      /扣除公共结算 15 分钟（5 分钟×3 轮）后剩 85 分钟；3 人×3 轮 = 9 个玩家回合，每个回合 566\.7 秒（9 分 26\.7 秒）$/);
    expect('tabletop-turn-time-budget', '60,3,4,0',
      /扣除公共结算 0 分钟（0 分钟×4 轮）后剩 60 分钟；3 人×4 轮 = 12 个玩家回合，每个回合 300 秒（5 分 0 秒）$/);
    expect('tabletop-turn-time-budget', '1440,1,1,0', /每个回合 86400 秒（1440 分 0 秒）$/);
    expectThrow('tabletop-turn-time-budget', '60,4,4,15', /必须小于总时长/);
    expectThrow('tabletop-turn-time-budget', '0,4,4,5', /总时长分钟/);
    expectThrow('tabletop-turn-time-budget', '120,11,5,5', /玩家人数/);
    expectThrow('tabletop-turn-time-budget', '120,4,51,5', /回合数/);
    expectThrow('tabletop-turn-time-budget', '120,4,5,61', /每轮公共结算分钟/);

    expect('tabletop-turn-goal', '10,50,12,4,60',
      /^每轮先收入 12 再支出 4，净增 8；需 5 轮达到目标 50（第 5 轮资源 50，上限 60）$/);
    expect('tabletop-turn-goal', '10,50,13,4,60',
      /净增 9；需 5 轮达到目标 50（第 5 轮资源 55，上限 60）$/);
    expect('tabletop-turn-goal', '50,50,12,4,60',
      /^当前资源 50 已达到目标 50，无需等待（0 轮；资源上限 60）$/);
    expect('tabletop-turn-goal', '0,0,0,0,10', /^当前资源 0 已达到目标 0，无需等待（0 轮；资源上限 10）$/);
    expect('tabletop-turn-goal', '10,50,4,4,60',
      /^每轮先收入 4 再支出 4，净变化 0；当前 10 低于目标 50，按此收支永远无法达标$/);
    expect('tabletop-turn-goal', '10,50,4,6,60', /净变化 -2；当前 10 低于目标 50，按此收支永远无法达标$/);
    expect('tabletop-turn-goal', '10,60,100000,0,1000000', /净增 100000；需 1 轮达到目标 60（第 1 轮资源 100010，上限 1000000）$/);
    expectThrow('tabletop-turn-goal', '61,50,12,4,60', /当前资源不能超过资源上限/);
    expectThrow('tabletop-turn-goal', '10,61,12,4,60', /目标资源不能超过资源上限/);
    expectThrow('tabletop-turn-goal', '10,50,12,4,0', /资源上限/);
    expectThrow('tabletop-turn-goal', '10,50,100001,4,60', /每轮收入/);
    expectThrow('tabletop-turn-goal', '10,50,12,100001,60', /每轮支出/);
    expectThrow('tabletop-turn-goal', '10,50,12,4', /需要 5 个数字/);

    expect('tabletop-turn-economy', '10,8,6,20,5,1',
      /^按先收入后支出推演 5 轮：最终资源 14（最高 20，最低 10；累计实际收入 34，实际支出 30）$/);
    expect('tabletop-turn-economy', '10,8,6,20,5,0',
      /^按先支出后收入推演 5 轮：最终资源 20（最高 20，最低 4；累计实际收入 40，实际支出 30）$/);
    expect('tabletop-turn-economy', '0,3,5,10,2,0',
      /^按先支出后收入推演 2 轮：最终资源 3（最高 3，最低 0；累计实际收入 6，实际支出 3）$/);
    expect('tabletop-turn-economy', '2,0,5,10,1,1',
      /^按先收入后支出推演 1 轮：最终资源 0（最高 2，最低 0；累计实际收入 0，实际支出 2）$/);
    expect('tabletop-turn-economy', '15,8,6,20,0,1',
      /^按先收入后支出推演 0 轮：最终资源 15（最高 15，最低 15；累计实际收入 0，实际支出 0）$/);
    expect('tabletop-turn-economy', '20,100000,100000,20,3,1',
      /^按先收入后支出推演 3 轮：最终资源 0（最高 20，最低 0；累计实际收入 40，实际支出 60）$/);
    expectThrow('tabletop-turn-economy', '21,8,6,20,5,1', /初始资源不能超过资源上限/);
    expectThrow('tabletop-turn-economy', '10,8,6,20,5,2', /结算顺序/);
    expectThrow('tabletop-turn-economy', '10,8,6,20,1001,1', /轮数/);
    expectThrow('tabletop-turn-economy', '10,8,6,0,5,1', /资源上限/);
    expectThrow('tabletop-turn-economy', '10,100001,6,20,5,1', /每轮收入/);
    expectThrow('tabletop-turn-economy', '10,8,6,20,-1,1', /轮数/);

    expect('tabletop-turn-action-points', '10,6,3,4,3,5,2',
      /^最多执行 3 个动作：费用 2、3、3（合计 8），剩余 2 点，另有 3 个动作未选$/);
    expect('tabletop-turn-action-points', '2,3,5',
      /^行动点 2 不足以执行任何动作（最低费用 3），剩余 2 点$/);
    expect('tabletop-turn-action-points', '6,3,3', /^最多执行 2 个动作：费用 3、3（合计 6），剩余 0 点$/);
    expect('tabletop-turn-action-points', '10,10,1,2,3,4', /^最多执行 4 个动作：费用 1、2、3、4（合计 10），剩余 0 点，另有 1 个动作未选$/);
    expect('tabletop-turn-action-points', '999,99,99,99,99,99,99,99,99,99,99,99', /^最多执行 10 个动作：费用 99、/);
    expectThrow('tabletop-turn-action-points', '10', /需要行动点以及至少 1 个动作费用/);
    expectThrow('tabletop-turn-action-points', '0,5', /行动点/);
    expectThrow('tabletop-turn-action-points', '10,0', /第 1 个动作费用/);
    expectThrow('tabletop-turn-action-points', '10,100', /第 1 个动作费用/);
    expectThrow('tabletop-turn-action-points', '10,abc', /第 1 个动作费用必须是有效数字/);
    var manyActions = ['10'];
    for (ci = 0; ci < 31; ci++) manyActions.push('1');
    expectThrow('tabletop-turn-action-points', manyActions.join(','), /最多 30 项/);

    expect('tabletop-turn-hand-limit', '3,2,7,5',
      /^5 回合结束手牌 7 张，累计弃牌 6 张；第 2 回合首次达到上限 7 张$/);
    expect('tabletop-turn-hand-limit', '0,2,5,3',
      /^3 回合结束手牌 5 张，累计弃牌 1 张；第 3 回合首次达到上限 5 张$/);
    expect('tabletop-turn-hand-limit', '0,2,5,2',
      /^2 回合结束手牌 4 张，累计弃牌 0 张；始终未达到上限 5 张$/);
    expect('tabletop-turn-hand-limit', '5,0,5,3',
      /^3 回合结束手牌 5 张，累计弃牌 0 张；第 1 回合首次达到上限 5 张$/);
    expect('tabletop-turn-hand-limit', '5,4,5,1',
      /^1 回合结束手牌 5 张，累计弃牌 4 张；第 1 回合首次达到上限 5 张$/);
    expect('tabletop-turn-hand-limit', '0,20,30,1000', /^1000 回合结束手牌 30 张，累计弃牌 19970 张；第 2 回合首次达到上限 30 张$/);
    expectThrow('tabletop-turn-hand-limit', '6,2,5,5', /起始手牌不能超过手牌上限/);
    expectThrow('tabletop-turn-hand-limit', '0,21,5,5', /每回合抽牌/);
    expectThrow('tabletop-turn-hand-limit', '0,2,0,5', /手牌上限/);
    expectThrow('tabletop-turn-hand-limit', '0,2,5,0', /回合数/);
    expectThrow('tabletop-turn-hand-limit', '0,2,5,1001', /回合数/);

    expect('tabletop-turn-first-player', '3,5',
      /^5 轮先手顺序：1→2→3→1→2；各人先手次数：玩家1 2 次、玩家2 2 次、玩家3 1 次$/);
    expect('tabletop-turn-first-player', '3,6', /^6 轮先手顺序：1→2→3→1→2→3；各人先手次数：玩家1 2 次、玩家2 2 次、玩家3 2 次$/);
    var fp = run('tabletop-turn-first-player', '2,21');
    ok(fp.indexOf('21 轮先手顺序：1→2→1→2→') === 0 && fp.indexOf('→…（仅列前 20 轮）；各人先手次数：玩家1 11 次、玩家2 10 次') > 0,
      '先手轮转 21 轮应只列前 20 轮且次数为 11/10：' + fp);
    var fp20 = run('tabletop-turn-first-player', '20,1');
    ok(/^1 轮先手顺序：1；各人先手次数：玩家1 1 次、玩家2 0 次、/.test(fp20) && /玩家20 0 次$/.test(fp20),
      '20 名玩家 1 轮的先手统计不符：' + fp20);
    expectThrow('tabletop-turn-first-player', '1,5', /玩家人数/);
    expectThrow('tabletop-turn-first-player', '21,5', /玩家人数/);
    expectThrow('tabletop-turn-first-player', '3,0', /轮数/);
    expectThrow('tabletop-turn-first-player', '3,201', /轮数/);
    expectThrow('tabletop-turn-first-player', '3,5.5', /整数/);

    expect('tabletop-turn-workers', '5,3,4',
      /^每轮 5 名工人对 3 个工位：每轮放置 3 人、闲置 2 人、空置 0 位；4 轮累计放置 12 人次、闲置 8 人次、空置 0 位次$/);
    expect('tabletop-turn-workers', '2,5,3',
      /^每轮 2 名工人对 5 个工位：每轮放置 2 人、闲置 0 人、空置 3 位；3 轮累计放置 6 人次、闲置 0 人次、空置 9 位次$/);
    expect('tabletop-turn-workers', '3,3,1',
      /^每轮 3 名工人对 3 个工位：每轮放置 3 人、闲置 0 人、空置 0 位；1 轮累计放置 3 人次、闲置 0 人次、空置 0 位次$/);
    expect('tabletop-turn-workers', '1000,1,1000', /^每轮 1000 名工人对 1 个工位：每轮放置 1 人、闲置 999 人、空置 0 位；1000 轮累计放置 1000 人次、闲置 999000 人次、空置 0 位次$/);
    expectThrow('tabletop-turn-workers', '0,3,4', /每轮工人数/);
    expectThrow('tabletop-turn-workers', '5,0,4', /每轮工位数/);
    expectThrow('tabletop-turn-workers', '5,3,0', /轮数/);
    expectThrow('tabletop-turn-workers', '1001,3,4', /每轮工人数/);
    expectThrow('tabletop-turn-workers', '5,3,1.5', /整数/);

    /* ---------- 6. 计分、排名与统计（7 项） ---------- */
    expect('tabletop-score-rank', '甲,25\n乙,20\n丙,20\n丁,12',
      /^排名（同分并列）：\n1\. 甲 25 分\n2\. 乙 20 分（并列）\n2\. 丙 20 分（并列）\n4\. 丁 12 分$/);
    expect('tabletop-score-rank', '甲,-1.5\n乙,2.25\n丙,-1.5',
      /^排名（同分并列）：\n1\. 乙 2\.25 分\n2\. 甲 -1\.5 分（并列）\n2\. 丙 -1\.5 分（并列）$/);
    expect('tabletop-score-rank', 'A,1\nB,1\nC,1',
      /^排名（同分并列）：\n1\. A 1 分（并列）\n1\. B 1 分（并列）\n1\. C 1 分（并列）$/);
    expect('tabletop-score-rank', '甲,0', /^排名（同分并列）：\n1\. 甲 0 分$/);
    expect('tabletop-score-rank', '\n甲，25\n\n乙，20\n', /^排名（同分并列）：\n1\. 甲 25 分\n2\. 乙 20 分$/);
    expect('tabletop-score-rank', '甲,999999\n乙,-999999', /^排名（同分并列）：\n1\. 甲 999999 分\n2\. 乙 -999999 分$/);
    expectThrow('tabletop-score-rank', '甲,1\n甲,2', /玩家名重复/);
    expectThrow('tabletop-score-rank', '甲,1\n乙,abc', /第 2 行得分必须是有效数字/);
    expectThrow('tabletop-score-rank', '甲,1000000', /须在 -999999~999999 之间/);
    expectThrow('tabletop-score-rank', '甲,1.23456', /最多保留 4 位小数/);
    expectThrow('tabletop-score-rank', '甲', /第 1 行格式应为/);
    expectThrow('tabletop-score-rank', ',1', /第 1 行玩家名不能为空/);
    expectThrow('tabletop-score-rank', '甲,1,2', /第 1 行格式应为/);
    var manyRank = [];
    for (ci = 0; ci < 51; ci++) manyRank.push('P' + ci + ',1');
    expectThrow('tabletop-score-rank', manyRank.join('\n'), /玩家不能超过 50 人/);

    expect('tabletop-score-catchup', '30,18,2,5,10',
      /^分差 12 分，每轮净追 3 分，需 4 轮追上（第 4 轮领先者 38 分、追赶者 38 分，打平；剩余 10 轮）$/);
    expect('tabletop-score-catchup', '30,18,2,7,10',
      /^分差 12 分，每轮净追 5 分，需 3 轮追上（第 3 轮领先者 36 分、追赶者 39 分，追赶者领先 3 分；剩余 10 轮）$/);
    expect('tabletop-score-catchup', '30,18,2,5,4', /需 4 轮追上（第 4 轮领先者 38 分、追赶者 38 分，打平；剩余 4 轮）$/);
    expect('tabletop-score-catchup', '30,18,2,5,3',
      /^分差 12 分，每轮净追 3 分，需要 4 轮，但仅剩 3 轮，无法追上$/);
    expect('tabletop-score-catchup', '20,25,3,2,5',
      /^追赶者当前 25 分已不低于领先者 20 分，无需追赶（0 轮；剩余 5 轮）$/);
    expect('tabletop-score-catchup', '20,20,5,1,1',
      /^追赶者当前 20 分已不低于领先者 20 分，无需追赶（0 轮；剩余 1 轮）$/);
    expect('tabletop-score-catchup', '30,18,2,2,10',
      /^分差 12 分，追赶者每轮得分不高于领先者（净追 0 分），剩余 10 轮内无法追上$/);
    expect('tabletop-score-catchup', '30,18,5,2,10',
      /^分差 12 分，追赶者每轮得分不高于领先者（净追 -3 分），剩余 10 轮内无法追上$/);
    expectThrow('tabletop-score-catchup', '30,18,2,5,0', /剩余轮数/);
    expectThrow('tabletop-score-catchup', '30,18,2,5,201', /剩余轮数/);
    expectThrow('tabletop-score-catchup', '-1,0,0,0,5', /领先者当前分/);
    expectThrow('tabletop-score-catchup', '30,18,100001,0,5', /领先者每轮得分/);
    expectThrow('tabletop-score-catchup', '30,18,2,5', /需要 5 个数字/);

    expect('tabletop-score-placement', '5,3,2,1\n甲,乙,丙,丁',
      /^甲 5 分（第 1 名）；乙 3 分（第 2 名）；丙 2 分（第 3 名）；丁 1 分（第 4 名）；积分合计 11 分$/);
    expect('tabletop-score-placement', '5,3,2\n甲,乙,丙,丁',
      /^甲 5 分（第 1 名）；乙 3 分（第 2 名）；丙 2 分（第 3 名）；丁 0 分（超出积分表，0 分）；积分合计 10 分$/);
    expect('tabletop-score-placement', '5，3\n甲，乙',
      /^甲 5 分（第 1 名）；乙 3 分（第 2 名）；积分合计 8 分$/);
    expect('tabletop-score-placement', '5,3,2\n甲,乙', /^甲 5 分（第 1 名）；乙 3 分（第 2 名）；积分合计 8 分$/);
    expect('tabletop-score-placement', '0,0\n甲,乙', /^甲 0 分（第 1 名）；乙 0 分（第 2 名）；积分合计 0 分$/);
    expectThrow('tabletop-score-placement', '5,3', /需要两行/);
    expectThrow('tabletop-score-placement', '5,3,2\n甲,乙\n丙', /需要两行/);
    expectThrow('tabletop-score-placement', '5,abc\n甲,乙', /第 2 名积分必须是整数/);
    expectThrow('tabletop-score-placement', '5,3\n甲,甲', /第 2 位玩家名重复/);
    expectThrow('tabletop-score-placement', '5,3\n甲', /完赛玩家需要 2~20 人/);
    expectThrow('tabletop-score-placement', '-1,3\n甲,乙', /第 1 名积分/);
    expectThrow('tabletop-score-placement', '10001,3\n甲,乙', /第 1 名积分/);
    var manyPoints = [];
    for (ci = 0; ci < 21; ci++) manyPoints.push('1');
    expectThrow('tabletop-score-placement', manyPoints.join(',') + '\n甲,乙', /名次积分表需要 1~20 项/);

    expect('tabletop-score-sheet', '甲,10,12,8\n乙,9,15,11\n丙,12,10,13',
      /^总分：甲 30，乙 35，丙 35\n各轮最高：第 1 轮 丙 12 分；第 2 轮 乙 15 分；第 3 轮 丙 13 分\n总领先：乙、丙 并列 35 分$/);
    expect('tabletop-score-sheet', '甲,10,5\n乙,10,8',
      /^总分：甲 15，乙 18\n各轮最高：第 1 轮 甲、乙 10 分；第 2 轮 乙 8 分\n总领先：乙 18 分$/);
    expect('tabletop-score-sheet', '甲,-5,-5\n乙,-10,0',
      /^总分：甲 -10，乙 -10\n各轮最高：第 1 轮 甲 -5 分；第 2 轮 乙 0 分\n总领先：甲、乙 并列 -10 分$/);
    expect('tabletop-score-sheet', '\n甲,1,2\n\n',
      /^总分：甲 3\n各轮最高：第 1 轮 甲 1 分；第 2 轮 甲 2 分\n总领先：甲 3 分$/);
    expectThrow('tabletop-score-sheet', '甲,1,2\n乙,3', /第 2 行应为“玩家名/);
    expectThrow('tabletop-score-sheet', '甲,1,2,3\n乙,3,4', /应与首行的 3 轮一致/);
    expectThrow('tabletop-score-sheet', '甲,1.5,2', /第 1 行第 1 轮得分必须是整数/);
    expectThrow('tabletop-score-sheet', '甲,10000,1', /须在 -9999~9999 之间/);
    expectThrow('tabletop-score-sheet', '甲,1', /轮数 1~20/);
    expectThrow('tabletop-score-sheet', '甲,1,2\n甲,3,4', /第 2 行玩家名重复/);
    var manySheet = [];
    for (ci = 0; ci < 21; ci++) manySheet.push('P' + ci + ',1');
    expectThrow('tabletop-score-sheet', manySheet.join('\n'), /玩家不能超过 20 人/);
    var wideRow = ['甲'];
    for (ci = 0; ci < 21; ci++) wideRow.push('1');
    expectThrow('tabletop-score-sheet', wideRow.join(','), /轮数 1~20/);

    expect('tabletop-score-elo', '1500,1600,32,1',
      /^A 期望得分 0\.3599（B 期望 0\.6401）；实际结果 1：A 新分 1520\.48，B 新分 1579\.52（A 变化 \+20\.48，B 变化 -20\.48）$/);
    expect('tabletop-score-elo', '1500,1500,40,0.5',
      /^A 期望得分 0\.5（B 期望 0\.5）；实际结果 0\.5：A 新分 1500，B 新分 1500（A 变化 0，B 变化 0）$/);
    expect('tabletop-score-elo', '1500,1600,32,0',
      /^A 期望得分 0\.3599（B 期望 0\.6401）；实际结果 0：A 新分 1488\.48，B 新分 1611\.52（A 变化 -11\.52，B 变化 \+11\.52）$/);
    expect('tabletop-score-elo', '2000,2000,100,1',
      /^A 期望得分 0\.5（B 期望 0\.5）；实际结果 1：A 新分 2050，B 新分 1950（A 变化 \+50，B 变化 -50）$/);
    expectThrow('tabletop-score-elo', '1500,1600,32,0.3', /实际结果只能为/);
    expectThrow('tabletop-score-elo', '1500,1600,32,2', /实际结果只能为/);
    expectThrow('tabletop-score-elo', '1500,1600,0,1', /K值/);
    expectThrow('tabletop-score-elo', '4001,1600,32,1', /A当前分/);
    expectThrow('tabletop-score-elo', '1500,1600,32', /需要 4 个数字/);

    expect('tabletop-score-league', '5,2,1,3,1,0',
      /^共 8 场（5 胜 2 平 1 负）：总积分 17，场均 2\.125 分$/);
    expect('tabletop-score-league', '1,0,1,3,1,-2',
      /^共 2 场（1 胜 0 平 1 负）：总积分 1，场均 0\.5 分$/);
    expect('tabletop-score-league', '0,3,0,3,1,0', /^共 3 场（0 胜 3 平 0 负）：总积分 3，场均 1 分$/);
    expect('tabletop-score-league', '0,0,1,3,1,0', /^共 1 场（0 胜 0 平 1 负）：总积分 0，场均 0 分$/);
    expectThrow('tabletop-score-league', '0,0,0,3,1,0', /胜、平、负场数之和至少为 1/);
    expectThrow('tabletop-score-league', '1,0,0,101,1,0', /每胜得分/);
    expectThrow('tabletop-score-league', '-1,0,0,3,1,0', /胜场数/);
    expectThrow('tabletop-score-league', '1,0,0,3,1', /需要 6 个数字/);

    expect('tabletop-score-sets', '红星,7,3,5\n蓝星,5,2,4',
      /^红星：7 张按 3 张\/套完成 2 套，余 1 张，得 10 分；蓝星：5 张按 2 张\/套完成 2 套，余 1 张，得 8 分；合计完成 4 套，余 2 张，总得分 18 分$/);
    expect('tabletop-score-sets', '甲,1,3,5',
      /^甲：1 张按 3 张\/套完成 0 套，余 1 张，得 0 分；合计完成 0 套，余 1 张，总得分 0 分$/);
    expect('tabletop-score-sets', '甲,0,2,5\n乙,4,2,3',
      /^甲：0 张按 2 张\/套完成 0 套，余 0 张，得 0 分；乙：4 张按 2 张\/套完成 2 套，余 0 张，得 6 分；合计完成 2 套，余 0 张，总得分 6 分$/);
    expect('tabletop-score-sets', '甲，999，2，999',
      /^甲：999 张按 2 张\/套完成 499 套，余 1 张，得 498501 分；合计完成 499 套，余 1 张，总得分 498501 分$/);
    expectThrow('tabletop-score-sets', '甲,7,1,5', /每套所需张数/);
    expectThrow('tabletop-score-sets', '甲,7,3,0', /每套分值/);
    expectThrow('tabletop-score-sets', '甲,1000,3,5', /持有张数/);
    expectThrow('tabletop-score-sets', '甲,1,2,3\n甲,2,2,3', /套系名重复/);
    expectThrow('tabletop-score-sets', '甲,1,2', /格式应为/);
    expectThrow('tabletop-score-sets', '甲,1,2,3.5', /每套分值必须是整数/);
    var manySets = [];
    for (ci = 0; ci < 13; ci++) manySets.push('套' + ci + ',1,2,3');
    expectThrow('tabletop-score-sets', manySets.join('\n'), /套系不能超过 12 行/);

    /* ---------- 7. 版图、移动与赛事（9 项） ---------- */
    expect('tabletop-grid-distance', '1,1,4,5,8',
      /^八方向移动：最少 4 步（斜走 3 步 [+] 直走 1 步）$/);
    expect('tabletop-grid-distance', '1,1,4,5,4',
      /^四方向移动：最少 7 步（横向 3 步 [+] 纵向 4 步）$/);
    expect('tabletop-grid-distance', '5,5,5,5,4', /^起点与终点相同，最少 0 步$/);
    expect('tabletop-grid-distance', '1,3,1,10,4', /^四方向移动：最少 7 步（横向 0 步 [+] 纵向 7 步）$/);
    expect('tabletop-grid-distance', '1,3,1,10,8', /^八方向移动：最少 7 步（斜走 0 步 [+] 直走 7 步）$/);
    expect('tabletop-grid-distance', '1,1,1000,1000,8', /^八方向移动：最少 999 步（斜走 999 步 [+] 直走 0 步）$/);
    expect('tabletop-grid-distance', '1,1,1000,1000,4', /^四方向移动：最少 1998 步（横向 999 步 [+] 纵向 999 步）$/);
    expectThrow('tabletop-grid-distance', '0,1,2,2,4', /起点列/);
    expectThrow('tabletop-grid-distance', '1,1,1001,2,4', /终点列/);
    expectThrow('tabletop-grid-distance', '1,1,2,2,5', /移动方式只能为 4/);
    expectThrow('tabletop-grid-distance', '1,1,2,2,9', /移动方式/);
    expectThrow('tabletop-grid-distance', '1,1,2,2,4.5', /整数/);

    expect('tabletop-grid-range', '8,8,4,4,2,4',
      /^棋盘 8×8，起点 \(4,4\)，曼哈顿射程 2：覆盖 13 格，占 20\.31%（含起点）$/);
    expect('tabletop-grid-range', '8,8,4,4,2,8',
      /^棋盘 8×8，起点 \(4,4\)，切比雪夫射程 2：覆盖 25 格，占 39\.06%（含起点）$/);
    expect('tabletop-grid-range', '10,10,5,5,0,4', /^棋盘 10×10，起点 \(5,5\)，曼哈顿射程 0：覆盖 1 格，占 1%（含起点）$/);
    expect('tabletop-grid-range', '3,3,1,1,10,8', /^棋盘 3×3，起点 \(1,1\)，切比雪夫射程 10：覆盖 9 格，占 100%（含起点）$/);
    expect('tabletop-grid-range', '8,8,1,1,2,4', /曼哈顿射程 2：覆盖 6 格，占 9\.38%（含起点）$/);
    expectThrow('tabletop-grid-range', '201,8,4,4,2,4', /列数/);
    expectThrow('tabletop-grid-range', '8,8,9,4,2,4', /起点列/);
    expectThrow('tabletop-grid-range', '8,8,4,0,2,4', /起点行/);
    expectThrow('tabletop-grid-range', '8,8,4,4,201,4', /射程/);
    expectThrow('tabletop-grid-range', '8,8,4,4,2,5', /范围类型只能为/);
    expectThrow('tabletop-grid-range', '8,8,4,4,2,9', /范围类型/);

    expect('tabletop-grid-path', 'S.#..\n.#.#.\n...T.',
      /^最短 5 步（从 S\(1,1\) 到 T\(3,4\)，共经过 6 格，向上\/下\/左\/右移动）$/);
    expect('tabletop-grid-path', 'S.#\n..#\n#.T', /^最短 4 步（从 S\(1,1\) 到 T\(3,3\)，共经过 5 格/);
    expect('tabletop-grid-path', 'ST', /^最短 1 步（从 S\(1,1\) 到 T\(1,2\)，共经过 2 格/);
    expect('tabletop-grid-path', 'S.\r\n.T', /^最短 2 步（从 S\(1,1\) 到 T\(2,2\)，共经过 3 格/);
    expect('tabletop-grid-path', '\nS.#..\n.#.#.\n...T.\n\n', /^最短 5 步/);
    expect('tabletop-grid-path', 'S#T', /^无法从 S 到达 T：1×3 地图中没有可通行路径$/);
    expect('tabletop-grid-path', 'S' + '.'.repeat(28) + 'T', /^最短 29 步（从 S\(1,1\) 到 T\(1,30\)/);
    expectThrow('tabletop-grid-path', '.#\n.T', /地图缺少 S 起点/);
    expectThrow('tabletop-grid-path', 'S.', /地图缺少 T 终点/);
    expectThrow('tabletop-grid-path', 'SS\n.T', /只能有一个 S 起点/);
    expectThrow('tabletop-grid-path', 'ST\n.T', /只能有一个 T 终点/);
    expectThrow('tabletop-grid-path', 'S.\n.T.', /第 2 行有 3 列，应与首行的 2 列一致/);
    expectThrow('tabletop-grid-path', 'S?\n.T', /字符“\?”无效，只能使用 \. # S T/);
    expectThrow('tabletop-grid-path', 'S' + '.'.repeat(29) + 'T', /地图列数须在 1~30 之间/);
    var manyRows = [];
    for (ci = 0; ci < 31; ci++) manyRows.push('S.T');
    expectThrow('tabletop-grid-path', manyRows.join('\n'), /地图行数不能超过 30 行/);

    expect('tabletop-grid-rotate', '3,2,1,1,1',
      /^3×2 版图顺时针旋转 1 次后为 2×3：格子 \(1,1\) → \(2,1\)$/);
    expect('tabletop-grid-rotate', '3,2,2,1,0',
      /^3×2 版图顺时针旋转 0 次后为 3×2：格子 \(2,1\) → \(2,1\)$/);
    expect('tabletop-grid-rotate', '3,2,1,1,2',
      /^3×2 版图顺时针旋转 2 次后为 3×2：格子 \(1,1\) → \(3,2\)$/);
    expect('tabletop-grid-rotate', '3,2,1,1,3',
      /^3×2 版图顺时针旋转 3 次后为 2×3：格子 \(1,1\) → \(1,3\)$/);
    expect('tabletop-grid-rotate', '5,3,5,1,1',
      /^5×3 版图顺时针旋转 1 次后为 3×5：格子 \(5,1\) → \(3,5\)$/);
    expect('tabletop-grid-rotate', '1,1,1,1,3',
      /^1×1 版图顺时针旋转 3 次后为 1×1：格子 \(1,1\) → \(1,1\)$/);
    expectThrow('tabletop-grid-rotate', '3,2,4,1,1', /列须在 1~3 之间/);
    expectThrow('tabletop-grid-rotate', '3,2,1,3,1', /行须在 1~2 之间/);
    expectThrow('tabletop-grid-rotate', '3,2,1,1,4', /旋转次数/);
    expectThrow('tabletop-grid-rotate', '3,2,1,1,-1', /旋转次数/);
    expectThrow('tabletop-grid-rotate', '0,2,1,1,1', /列数/);
    expectThrow('tabletop-grid-rotate', '3,2,1,1', /需要 5 个数字/);

    expect('tabletop-hex-distance', '0,0,2,-1',
      /^六边形轴向距离 2 步（Δq=2，Δr=-1，Δq\+Δr=1）$/);
    expect('tabletop-hex-distance', '0,0,0,0',
      /^六边形轴向距离 0 步（Δq=0，Δr=0，Δq\+Δr=0）$/);
    expect('tabletop-hex-distance', '1,1,-1,-1',
      /^六边形轴向距离 4 步（Δq=-2，Δr=-2，Δq\+Δr=-4）$/);
    expect('tabletop-hex-distance', '-10000,-10000,10000,10000',
      /^六边形轴向距离 40000 步（Δq=20000，Δr=20000，Δq\+Δr=40000）$/);
    expectThrow('tabletop-hex-distance', '-10001,0,0,0', /起点q/);
    expectThrow('tabletop-hex-distance', '0,10001,0,0', /起点r/);
    expectThrow('tabletop-hex-distance', '0,0,-10001,0', /终点q/);
    expectThrow('tabletop-hex-distance', '0,0,0,10001', /终点r/);
    expectThrow('tabletop-hex-distance', '0,0,0', /需要 4 个数字/);
    expectThrow('tabletop-hex-distance', '0,0,1.5,0', /整数/);

    expect('tabletop-hex-range', '2', /^六边形射程 2：范围共 19 格（含起点），最外环 12 格$/);
    expect('tabletop-hex-range', '0', /^六边形射程 0：范围共 1 格（含起点），无外环$/);
    expect('tabletop-hex-range', '1', /^六边形射程 1：范围共 7 格（含起点），最外环 6 格$/);
    expect('tabletop-hex-range', '1000', /^六边形射程 1000：范围共 3003001 格（含起点），最外环 6000 格$/);
    expectThrow('tabletop-hex-range', '-1', /射程/);
    expectThrow('tabletop-hex-range', '1001', /射程/);
    expectThrow('tabletop-hex-range', '2,3', /需要 1 个数字/);
    expectThrow('tabletop-hex-range', '2.5', /整数/);

    expect('tabletop-area-majority', '甲,乙,丙\n北境,3,2,1\n港口,2,2,3\n森林,1,4,0',
      /^区域控制：北境→甲；港口→丙；森林→乙；统计：甲 1 区（北境）、乙 1 区（森林）、丙 1 区（港口）；无人控制 0 区$/);
    expect('tabletop-area-majority', '甲,乙,丙\n北境,3,2,1\n港口,2,2,3\n森林,1,4,0\n荒原,2,2,1',
      /^区域控制：北境→甲；港口→丙；森林→乙；荒原→无人控制（甲、乙并列 2）；统计：甲 1 区（北境）、乙 1 区（森林）、丙 1 区（港口）；无人控制 1 区$/);
    expect('tabletop-area-majority', '甲,乙\n空地,0,0',
      /^区域控制：空地→无人控制（全为 0）；统计：甲 0 区、乙 0 区；无人控制 1 区$/);
    expect('tabletop-area-majority', '甲,乙\n全境,5,0',
      /^区域控制：全境→甲；统计：甲 1 区（全境）、乙 0 区；无人控制 0 区$/);
    expect('tabletop-area-majority', '甲，乙\n北境，1，0',
      /^区域控制：北境→甲；统计：甲 1 区（北境）、乙 0 区；无人控制 0 区$/);
    expect('tabletop-area-majority', '甲,乙,丙\n荒原,2,2,2',
      /^区域控制：荒原→无人控制（甲、乙、丙并列 2）；统计：甲 0 区、乙 0 区、丙 0 区；无人控制 1 区$/);
    expectThrow('tabletop-area-majority', '甲\n北境,1', /玩家需要 2~6 人/);
    expectThrow('tabletop-area-majority', '甲,甲\n北境,1,1', /第 2 个玩家名重复/);
    expectThrow('tabletop-area-majority', '甲,乙\n北境,1', /实际 2 列/);
    expectThrow('tabletop-area-majority', '甲,乙\n北境,1,x', /单位数必须是整数/);
    expectThrow('tabletop-area-majority', '甲,乙\n北境,1,1000', /须在 0~999 之间/);
    expectThrow('tabletop-area-majority', '甲,乙\n北境,1,1\n北境,2,2', /区域名重复/);
    expectThrow('tabletop-area-majority', '甲,乙,丙,丁,戊,己,庚\n区域,1,1,1,1,1,1', /玩家需要 2~6 人/);
    expectThrow('tabletop-area-majority', '甲,乙\n,1,1', /区域名不能为空/);
    var manyRegions = ['甲,乙'];
    for (ci = 0; ci < 21; ci++) manyRegions.push('区' + ci + ',1,0');
    expectThrow('tabletop-area-majority', manyRegions.join('\n'), /区域不能超过 20 个/);

    expect('tabletop-event-tables', '10,4,3',
      /^10 人分 4 人桌：每轮 2 桌、轮空 2 人；3 轮共 6 桌次、轮空 6 人次$/);
    expect('tabletop-event-tables', '12,4,3',
      /^12 人分 4 人桌：每轮 3 桌、轮空 0 人；3 轮共 9 桌次、轮空 0 人次$/);
    expect('tabletop-event-tables', '4,4,1',
      /^4 人分 4 人桌：每轮 1 桌、轮空 0 人；1 轮共 1 桌次、轮空 0 人次$/);
    expect('tabletop-event-tables', '5,2,1',
      /^5 人分 2 人桌：每轮 2 桌、轮空 1 人；1 轮共 2 桌次、轮空 1 人次$/);
    expect('tabletop-event-tables', '500,2,30',
      /^500 人分 2 人桌：每轮 250 桌、轮空 0 人；30 轮共 7500 桌次、轮空 0 人次$/);
    expectThrow('tabletop-event-tables', '3,4,1', /玩家人数不能少于每桌人数/);
    expectThrow('tabletop-event-tables', '1,2,1', /玩家人数/);
    expectThrow('tabletop-event-tables', '501,4,1', /玩家人数/);
    expectThrow('tabletop-event-tables', '10,1,1', /每桌人数/);
    expectThrow('tabletop-event-tables', '10,13,1', /每桌人数/);
    expectThrow('tabletop-event-tables', '10,4,0', /轮数/);
    expectThrow('tabletop-event-tables', '10,4,31', /轮数/);

    expect('tabletop-event-roundrobin', '5',
      /^5 人单循环：共 10 场；需 5 轮，每轮 2 场、1 人轮空（共 5 人次）$/);
    expect('tabletop-event-roundrobin', '6',
      /^6 人单循环：共 15 场；需 5 轮，每轮 3 场、无轮空$/);
    expect('tabletop-event-roundrobin', '2',
      /^2 人单循环：共 1 场；需 1 轮，每轮 1 场、无轮空$/);
    expect('tabletop-event-roundrobin', '3',
      /^3 人单循环：共 3 场；需 3 轮，每轮 1 场、1 人轮空（共 3 人次）$/);
    expect('tabletop-event-roundrobin', '64',
      /^64 人单循环：共 2016 场；需 63 轮，每轮 32 场、无轮空$/);
    expectThrow('tabletop-event-roundrobin', '1', /玩家人数/);
    expectThrow('tabletop-event-roundrobin', '65', /玩家人数/);
    expectThrow('tabletop-event-roundrobin', '4,2', /需要 1 个数字/);
    expectThrow('tabletop-event-roundrobin', '5.5', /整数/);

    var total = passed + failed;
    if (failed) { console.error('自测失败：' + failed + '/' + total); process.exitCode = 1; }
    else console.log('自测通过：' + passed + '/' + total);
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
})();
