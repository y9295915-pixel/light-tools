/* sets.js - 列表与集合工具（经典脚本 IIFE，依赖全局 add） */
(function () {
  'use strict';
  if (typeof add !== 'function') { return; }

  var MAX_ITEMS = 2000; /* 每组最多行数 */
  var MAX_PAIRS = 2000; /* 笛卡尔积最多输出条数 */

  /* 输入：每行一项（行首尾空白忽略），空行分隔两组 */
  function parse(text, want) {
    var raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var groups = [], cur = [], i, t;
    for (i = 0; i < raw.length; i++) {
      t = raw[i].trim();
      if (t === '') {
        if (cur.length) { groups.push(cur); cur = []; }
      } else {
        cur.push(t);
      }
    }
    if (cur.length) { groups.push(cur); }
    if (groups.length < want) {
      throw Error('需要 ' + want + ' 组列表，用空行分隔；当前只有 ' + groups.length + ' 组。');
    }
    if (groups.length > want) {
      throw Error('最多 ' + want + ' 组列表；当前有 ' + groups.length + ' 组。');
    }
    for (i = 0; i < groups.length; i++) {
      if (groups[i].length > MAX_ITEMS) {
        throw Error('第 ' + (i + 1) + ' 组有 ' + groups[i].length + ' 行，超过上限 ' + MAX_ITEMS + ' 行。');
      }
    }
    return groups;
  }

  function has(list, x) { return list.indexOf(x) >= 0; }

  const uniq = list => [...new Set(list)]
  function inter(a,b) {
    const other=new Set(b)
    return uniq(a).filter(x=>other.has(x))
  }
  function diff(a,b) {
    const other=new Set(b)
    return uniq(a).filter(x=>!other.has(x))
  }

  function one(fn) {
    return function (s) {
      return fn(...parse(s, 1));
    };
  }

  function two(fn) {
    return function (s) {
      return fn(...parse(s, 2));
    };
  }

  add('set-intersect', 'text', '列表交集',
    '输入两组列表：每行一项，用空行分隔。输出同时出现在两组中的项，按第一组顺序、自动去重。',
    '甲\n乙\n\n乙\n丙',
    { '计算': two(function (a, b) {
        var r = inter(a, b);
        return r.length ? r.join('\n') : '（交集为空）';
      }) });

  add('set-union', 'text', '列表并集',
    '输入两组列表：每行一项，用空行分隔。输出两组的全部项，先第一组后第二组，自动去重。',
    '甲\n乙\n\n乙\n丙',
    { '计算': two(function (a, b) { return uniq(a.concat(b)).join('\n'); }) });

  add('set-difference', 'text', '列表差集',
    '输入两组列表：每行一项，用空行分隔。输出在第一组中、但不在第二组中的项，按第一组顺序、自动去重。',
    '甲\n乙\n\n乙\n丙',
    { '计算': two(function (a, b) {
        var r = diff(a, b);
        return r.length ? r.join('\n') : '（差集为空）';
      }) });

  add('set-symmetric-difference', 'text', '对称差集',
    '输入两组列表：每行一项，用空行分隔。输出只出现在其中一组里的项（先第一组独有，再第二组独有），自动去重。',
    '甲\n乙\n\n乙\n丙',
    { '计算': two(function (a, b) { return uniq(diff(a, b).concat(diff(b, a))).join('\n'); }) });

  add('set-cartesian-product', 'text', '笛卡尔积',
    '输入两组列表：每行一项，用空行分隔。逐个配对输出「A × B」，最多 ' + MAX_PAIRS + ' 条。',
    '红\n蓝\n\nS\nM',
    { '计算': two(function (a, b) {
        var A = uniq(a), B = uniq(b), out = [], i, j;
        if (A.length * B.length > MAX_PAIRS) {
          throw Error('会产生 ' + (A.length * B.length) + ' 条配对，超过上限 ' + MAX_PAIRS + ' 条，请缩短列表。');
        }
        if (A.join('').length*B.length+B.join('').length*A.length>2000000) {
          throw Error('配对结果过长，请缩短条目')
        }
        for (i = 0; i < A.length; i++) {
          for (j = 0; j < B.length; j++) { out.push(A[i] + ' × ' + B[j]); }
        }
        return out.join('\n');
      }) });

  add('set-zip', 'text', '两列逐行配对',
    '输入两组列表：每行一项，用空行分隔。两组行数必须相同，逐行输出「A ↔ B」。',
    '甲\n乙\n\n1\n2',
    { '计算': two(function (a, b) {
        if (a.length !== b.length) {
          throw Error('两组行数不同（' + a.length + ' 行 / ' + b.length + ' 行），无法逐行配对。');
        }
        var out = [], i;
        for (i = 0; i < a.length; i++) { out.push(a[i] + ' ↔ ' + b[i]); }
        return out.join('\n');
      }) });

  add('set-interleave', 'text', '交错合并',
    '输入两组列表：每行一项，用空行分隔。按 A1、B1、A2、B2…… 交错输出，较长一组多出的行接在末尾。',
    '甲\n乙\n\n一\n二',
    { '计算': two(function (a, b) {
        var out = [], n = Math.max(a.length, b.length), i;
        for (i = 0; i < n; i++) {
          if (i < a.length) { out.push(a[i]); }
          if (i < b.length) { out.push(b[i]); }
        }
        return out.join('\n');
      }) });

  add('set-subset', 'text', '列表子集判断',
    '输入两组列表：每行一项，用空行分隔。判断第一组是否第二组的子集（重复项忽略）。',
    '甲\n乙\n\n甲\n乙\n丙',
    { '计算': two(function (a, b) {
        var miss = diff(a, b);
        if (!miss.length) {
          return '是：第一组 ' + uniq(a).length + ' 项全部包含在第二组中。';
        }
        return '否：第一组有 ' + miss.length + ' 项不在第二组中：' + miss.join('、');
      }) });

  add('set-jaccard', 'text', 'Jaccard 相似度',
    '输入两组列表：每行一项，用空行分隔。输出 交集大小 ÷ 并集大小（0~1），附分数与百分比。',
    '甲\n乙\n\n乙\n丙',
    { '计算': two(function (a, b) {
        var i = inter(a, b).length, u = uniq(a.concat(b)).length, v;
        if (!u) { return '无法计算：并集为空。'; }
        v = i / u;
        return v.toFixed(4) + '（交集 ' + i + ' / 并集 ' + u + '，即 ' + (v * 100).toFixed(1) + '%）';
      }) });

  add('set-duplicates', 'text', '重复行定位',
    '只需一组列表：每行一项，不要用空行分组。列出重复出现的项、次数和行号。',
    '甲\n乙\n甲\n丙\n乙\n甲',
    { '计算': one(function (a) {
        var out = [], done = [], i, j, pos;
        for (i = 0; i < a.length; i++) {
          if (has(done, a[i])) { continue; }
          pos = [];
          for (j = 0; j < a.length; j++) { if (a[j] === a[i]) { pos.push(j + 1); } }
          if (pos.length > 1) {
            out.push(a[i] + '：出现 ' + pos.length + ' 次，第 ' + pos.join('、') + ' 行');
            done.push(a[i]);
          }
        }
        return out.length ? out.join('\n') : '没有重复行（共 ' + a.length + ' 行，全部唯一）。';
      }) });
})();
