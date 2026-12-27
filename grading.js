/* grading.js — 40 个试卷题目分析、成绩分档与教学反馈工具
 * 纯前端离线文本处理，不访问网络、不操作 DOM。
 * IIFE 内通过全局 add(id, 'office', 中文名, 说明, 示例, {'处理': s => 字符串}) 注册，id 统一使用 grading- 前缀。
 * 直接运行 node grading.js 会执行内置自测（全部示例、边界与错误提示）。
 */
(function (root) {
  'use strict';

  var collected = [];
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions });
  };

  /* ==================== 通用校验与统计工具 ==================== */

  function fail(message) { throw new Error(message); }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字，请检查输入');
    if (Object.is(value, -0)) value = 0;
    if (digits == null) return String(Number(value.toPrecision(12)));
    return value.toFixed(digits);
  }

  function signed(value, digits) {
    if (Math.abs(value) < 1e-12) value = 0;
    var text = digits == null ? fmt(value) : value.toFixed(digits);
    return value > 0 ? '+' + text : text;
  }

  function percentText(ratio, digits) {
    return (ratio * 100).toFixed(digits == null ? 2 : digits) + '%';
  }

  function num(token, label, opts) {
    opts = opts || {};
    var text = trimCell(token);
    if (!text) fail(label + '不能为空');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) fail(label + '不是有效数字：' + text);
    var value = Number(text);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    if (opts.integer && !Number.isSafeInteger(value)) fail(label + '必须是整数');
    if (opts.min != null && value < opts.min) fail(label + '不能小于 ' + opts.min);
    if (opts.max != null && value > opts.max) fail(label + '不能大于 ' + opts.max);
    if (opts.gt != null && !(value > opts.gt)) fail(label + '必须大于 ' + opts.gt);
    return value;
  }

  function integer(token, label, min, max) {
    return num(token, label, { integer: true, min: min, max: max });
  }

  function trimCell(value) {
    return String(value == null ? '' : value).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  }

  function parseCsv(source) {
    var text = String(source == null ? '' : source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!text.trim()) fail('输入不能为空');
    var rows = [], row = [], field = '', quoted = false, closed = false, line = 1, rowLine = 1;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else { quoted = false; closed = true; }
        } else {
          if (ch === '\n') line++;
          field += ch;
        }
      } else if (ch === '"') {
        if (field !== '' || closed) fail('第 ' + line + ' 行引号位置不正确');
        quoted = true;
      } else if (ch === ',') {
        row.push(field); field = ''; closed = false;
      } else if (ch === '\n') {
        if (!(row.length === 0 && field === '' && !closed)) {
          row.push(field);
          rows.push(row);
        }
        row = []; field = ''; closed = false; line++; rowLine = line;
      } else {
        if (closed) fail('第 ' + line + ' 行引号结束后只能出现逗号或换行');
        field += ch;
      }
    }
    if (quoted) fail('第 ' + rowLine + ' 行引号未闭合');
    if (row.length > 0 || field !== '' || closed) {
      row.push(field);
      rows.push(row);
    }
    rows = rows.filter(function (r) { return !(r.length === 1 && trimCell(r[0]) === ''); });
    if (!rows.length) fail('输入不能为空');
    return rows;
  }

  function toCsv(rows) {
    return rows.map(function (row) {
      return row.map(function (value) {
        var text = String(value == null ? '' : value);
        return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }).join(',');
    }).join('\n');
  }

  function readTable(source, header) {
    var rows = parseCsv(source).map(function (r) { return r.map(trimCell); });
    var head = rows[0];
    if (head.length !== header.length || head.some(function (x, i) { return x !== header[i]; })) {
      fail('首行表头应为「' + header.join(',') + '」');
    }
    return rows;
  }

  function splitBlocks(source) {
    var text = String(source == null ? '' : source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) fail('输入不能为空');
    return text.split(/\n(?:[ \t\u3000]*\n)+/).map(function (b) {
      return b.replace(/^\n+|\n+$/g, '').trim();
    }).filter(function (b) { return b !== ''; });
  }

  function splitHead(source) {
    var text = String(source == null ? '' : source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) fail('输入不能为空');
    var pos = text.indexOf('\n');
    if (pos < 0) return { head: text, body: '' };
    return { head: text.slice(0, pos).trim(), body: text.slice(pos + 1).trim() };
  }

  function splitConfig(source, lines) {
    var text = String(source == null ? '' : source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) fail('输入不能为空');
    var arr = text.split('\n');
    if (arr.length <= lines) fail('请先填写 ' + lines + ' 行配置，再换行粘贴数据');
    var config = [];
    for (var i = 0; i < lines; i++) {
      var c = trimCell(arr[i]);
      if (!c) fail('第 ' + (i + 1) + ' 行配置不能为空');
      config.push(c);
    }
    return { config: config, body: arr.slice(lines).join('\n').trim() };
  }

  var collator = null;
  try {
    if (typeof Intl !== 'undefined' && Intl.Collator) collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  } catch (e) { collator = null; }

  function natCmp(a, b) {
    a = String(a); b = String(b);
    if (collator) return collator.compare(a, b);
    var ax = a.match(/\d+|\D+/g) || [], bx = b.match(/\d+|\D+/g) || [];
    var len = Math.min(ax.length, bx.length);
    for (var i = 0; i < len; i++) {
      var an = /^\d+$/.test(ax[i]), bn = /^\d+$/.test(bx[i]);
      if (an && bn) {
        var d = Number(ax[i]) - Number(bx[i]);
        if (d) return d;
      } else if (ax[i] !== bx[i]) return ax[i] < bx[i] ? -1 : 1;
    }
    return ax.length - bx.length;
  }

  /* 得分矩阵：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分 */
  function parseMatrix(source, options) {
    options = options || {};
    var rows = parseCsv(source).map(function (r) { return r.map(trimCell); });
    if (rows.length < 2) fail('得分矩阵至少需要表头「姓名,…」和满分行「满分,…」');
    var header = rows[0];
    if (header[0] !== '姓名') fail('首行表头首格应为「姓名」');
    var labels = header.slice(1);
    if (labels.length < 1) fail('至少需要一道题');
    if (labels.length > 60) fail('题目数量不能超过 60 道');
    if (labels.some(function (x) { return !x; })) fail('表头题名不能为空');
    if (new Set(labels).size !== labels.length) fail('表头题名不能重复');
    var fullRow = rows[1];
    if (fullRow[0] !== '满分') fail('第二行首格应为「满分」');
    if (fullRow.length !== header.length) fail('满分行应有 ' + header.length + ' 列（满分 + 各题分值）');
    var questions = labels.map(function (label, j) {
      var raw = fullRow[j + 1];
      if (!raw) fail('「' + label + '」的满分不能为空');
      var full = num(raw, '「' + label + '」的满分', { gt: 0, max: 1000 });
      return { label: label, full: full, index: j };
    });
    var studentRows = rows.slice(2);
    var minStudents = options.minStudents == null ? 1 : options.minStudents;
    if (studentRows.length < minStudents) fail('至少需要 ' + minStudents + ' 名学生的成绩');
    if (studentRows.length > 500) fail('学生人数不能超过 500 人');
    var students = [], names = new Set();
    studentRows.forEach(function (r, idx) {
      var line = idx + 3;
      if (r.length !== header.length) fail('第 ' + line + ' 行应有 ' + header.length + ' 列（姓名 + ' + labels.length + ' 道题得分）');
      var name = r[0];
      if (!name) fail('第 ' + line + ' 行姓名不能为空');
      if (names.has(name)) fail('姓名重复：' + name);
      names.add(name);
      var scores = [], total = 0, missing = [];
      for (var j = 0; j < questions.length; j++) {
        var raw = r[j + 1], q = questions[j];
        if (raw === '') {
          if (options.allowMissing) { scores.push(null); missing.push(j); continue; }
          fail('第 ' + line + ' 行「' + name + '」的「' + q.label + '」得分不能为空');
        }
        if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) fail('第 ' + line + ' 行「' + name + '」的「' + q.label + '」得分不是有效数字：' + raw);
        var v = Number(raw);
        if (!Number.isFinite(v)) fail('第 ' + line + ' 行「' + name + '」的「' + q.label + '」得分超出可计算范围');
        if (v < 0) fail('第 ' + line + ' 行「' + name + '」的「' + q.label + '」得分不能为负数');
        if (v > q.full) fail('第 ' + line + ' 行「' + name + '」的「' + q.label + '」得分不能超过该题满分 ' + fmt(q.full));
        scores.push(v); total += v;
      }
      students.push({ name: name, scores: scores, total: total, index: idx, missing: missing });
    });
    return { questions: questions, students: students, labels: labels };
  }

  function parseScoreList(source, full) {
    var rows = parseCsv(source).map(function (r) { return r.map(trimCell); });
    var head = rows[0];
    if (head.length !== 2 || head[0] !== '姓名' || head[1] !== '成绩') fail('首行表头应为「姓名,成绩」');
    if (rows.length < 2) fail('成绩单至少需要一名学生');
    if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
    var list = [], names = new Set();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（姓名,成绩）');
      if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
      if (names.has(r[0])) fail('姓名重复：' + r[0]);
      names.add(r[0]);
      if (!r[1]) fail('第 ' + (i + 1) + ' 行成绩不能为空');
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(r[1])) fail('第 ' + (i + 1) + ' 行成绩不是有效数字：' + r[1]);
      var score = Number(r[1]);
      if (!Number.isFinite(score)) fail('第 ' + (i + 1) + ' 行成绩超出可计算范围');
      if (score < 0) fail('第 ' + (i + 1) + ' 行成绩不能为负数');
      if (full != null && score > full) fail('第 ' + (i + 1) + ' 行成绩不能超过满分 ' + fmt(full));
      if (full == null && score > 1000) fail('第 ' + (i + 1) + ' 行成绩不能大于 1000');
      list.push({ name: r[0], score: score, index: i });
    }
    return list;
  }

  function mean(arr) {
    if (!arr.length) fail('数据为空，无法计算平均值');
    return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
  }

  function variancePop(arr) {
    var m = mean(arr), s = 0;
    for (var i = 0; i < arr.length; i++) s += (arr[i] - m) * (arr[i] - m);
    return s / arr.length;
  }

  function stdPop(arr) {
    return Math.sqrt(variancePop(arr));
  }

  function pearson(x, y) {
    var n = x.length;
    if (n < 2 || y.length !== n) return null;
    var mx = mean(x), my = mean(y), sxx = 0, syy = 0, sxy = 0;
    for (var i = 0; i < n; i++) {
      var dx = x[i] - mx, dy = y[i] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    if (sxx <= 1e-12 || syy <= 1e-12) return null;
    var r = sxy / Math.sqrt(sxx * syy);
    return Math.max(-1, Math.min(1, r));
  }

  /* 高低分组区分度：按总分降序取前 27% 与后 27%，每组人数 = max(1, round(人数×27%)) */
  function scoreGroups(students) {
    var n = students.length;
    var sorted = students.slice().sort(function (a, b) { return b.total - a.total || a.index - b.index; });
    var k = Math.max(1, Math.round(n * 0.27));
    var upper = sorted[k - 1].total, lower = sorted[n - k].total;
    if (upper - lower <= 1e-10) throw Error('分界线同分导致高低分组重叠，无法计算区分度');
    return {
      high: sorted.filter(s => s.total >= upper - 1e-10),
      low: sorted.filter(s => s.total <= lower + 1e-10)
    };
  }

  function discriminationFor({high, low}, qIndex, full) {
    var hm = mean(high.map(function (s) { return s.scores[qIndex]; }));
    var lm = mean(low.map(function (s) { return s.scores[qIndex]; }));
    return { highMean: hm, lowMean: lm, d: (hm - lm) / full };
  }

  function difficultyLevel(p) {
    if (p >= 0.85 - 1e-12) return '容易';
    if (p >= 0.70 - 1e-12) return '偏易';
    if (p >= 0.50 - 1e-12) return '中等';
    if (p >= 0.30 - 1e-12) return '偏难';
    return '难';
  }

  function gradeLevel(rate) {
    if (rate >= 0.9 - 1e-12) return 'A';
    if (rate >= 0.8 - 1e-12) return 'B';
    if (rate >= 0.7 - 1e-12) return 'C';
    if (rate >= 0.6 - 1e-12) return 'D';
    return 'E';
  }

  function parseRateToken(token, label) {
    var text = trimCell(token).replace(/[%％]$/, '');
    return num(text, label, { min: 0, max: 100 });
  }

  /* ==================== 一、试卷题目分析（16 个） ==================== */

  add('grading-paper-validate', 'office', '登分表校验',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（可留空表示缺项）。逐格检查空项、非数字、负数、超满分、重名与列数异常，输出汇总和问题明细。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,8,9,15\n李四,6,,22\n王五,缺考,10,12\n李四,7,7,14',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        if (rows.length < 2) fail('至少需要表头和满分行');
        var header = rows[0];
        if (header[0] !== '姓名') fail('表头首格应为「姓名」');
        var labels = header.slice(1);
        if (!labels.length) fail('至少需要一道题');
        if (labels.some(function (x) { return !x; })) fail('表头题名不能为空');
        if (new Set(labels).size !== labels.length) fail('表头题名不能重复');
        var fullRow = rows[1];
        if (fullRow[0] !== '满分') fail('第二行应为「满分,分值1,分值2…」');
        if (fullRow.length !== header.length) fail('满分行应有 ' + header.length + ' 列（满分 + 各题分值）');
        var fulls = labels.map(function (q, j) {
          var raw = fullRow[j + 1];
          if (!raw) fail('「' + q + '」的满分不能为空');
          if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) fail('「' + q + '」的满分不是有效数字：' + raw);
          var v = Number(raw);
          if (!Number.isFinite(v) || !(v > 0) || v > 1000) fail('「' + q + '」的满分必须大于 0 且不超过 1000');
          return v;
        });
        if (rows.length < 3) fail('至少需要一名学生的成绩');
        if (rows.length - 2 > 500) fail('学生人数不能超过 500 人');
        var issues = [], names = new Set();
        for (var i = 2; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== header.length) {
            issues.push(['第' + (i + 1) + '行', '（整行）', '', '列数为 ' + r.length + '，应为 ' + header.length]);
            continue;
          }
          var name = r[0];
          if (!name) { issues.push(['第' + (i + 1) + '行', '（姓名）', '', '姓名不能为空']); continue; }
          if (names.has(name)) { issues.push([name, '（姓名）', '', '姓名重复']); continue; }
          names.add(name);
          for (var j = 0; j < labels.length; j++) {
            var raw = r[j + 1];
            if (raw === '') { issues.push([name, labels[j], '（空）', '缺项，未填写得分']); continue; }
            if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) { issues.push([name, labels[j], raw, '不是有效数字']); continue; }
            var v = Number(raw);
            if (!Number.isFinite(v)) { issues.push([name, labels[j], raw, '超出可计算范围']); continue; }
            if (v < 0) issues.push([name, labels[j], raw, '得分不能为负数']);
            else if (v > fulls[j]) issues.push([name, labels[j], raw, '超过该题满分 ' + fmt(fulls[j])]);
          }
        }
        var totalFull = fulls.reduce(function (a, b) { return a + b; }, 0);
        var summary = '登分表校验：共 ' + labels.length + ' 道题，' + names.size + ' 名学生，满分合计 ' + fmt(totalFull) + ' 分，异常 ' + issues.length + ' 项。';
        if (!issues.length) return summary + '\n校验通过：未发现空项、非数字、负数、超分或重名。';
        return summary + '\n问题明细（列数异常或姓名重复的行仅列出首项）：\n' + toCsv([['姓名/位置', '题名', '得分', '问题']].concat(issues));
      }
    });

  add('grading-total-audit', 'office', '合分复核',
    '得分矩阵最后一列为登分总分：首行「姓名,题名1,题名2…,总分」，次行「满分,分值1,分值2…,满分合计」，其后每行学生各题得分与登分总分（各题须完整）。逐人计算各题得分之和并与登分总分比对，列出不一致者及差额。',
    '姓名,第1题,第2题,第3题,总分\n满分,10,10,20,40\n张三,8,9,15,32\n李四,6,7,12,26\n王五,10,8,18,36',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        if (rows.length < 3) fail('至少需要表头、满分行和一名学生成绩');
        var header = rows[0];
        if (header[0] !== '姓名') fail('首行表头首格应为「姓名」');
        if (header[header.length - 1] !== '总分') fail('首行最后一列应为「总分」');
        var labels = header.slice(1, -1);
        if (!labels.length) fail('至少需要一道题的得分列');
        if (labels.some(function (x) { return !x; })) fail('题名不能为空');
        if (labels.indexOf('总分') >= 0) fail('题名不能使用「总分」');
        if (new Set(labels).size !== labels.length) fail('题名不能重复');
        var fullRow = rows[1];
        if (fullRow[0] !== '满分') fail('第二行首格应为「满分」');
        if (fullRow.length !== header.length) fail('满分行应有 ' + header.length + ' 列');
        var fulls = labels.map(function (q, j) {
          var v = num(fullRow[j + 1], '「' + q + '」的满分', { gt: 0, max: 1000 });
          return v;
        });
        var sumFull = fulls.reduce(function (a, b) { return a + b; }, 0);
        var reportedFull = num(fullRow[fullRow.length - 1], '满分行总分', { gt: 0, max: 100000 });
        if (Math.abs(reportedFull - sumFull) > 1e-6) fail('满分行最后一列应等于各题满分之和 ' + fmt(sumFull) + '，实际为 ' + fmt(reportedFull));
        var mismatches = [], names = new Set(), checked = 0, absSum = 0;
        for (var i = 2; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== header.length) fail('第 ' + (i + 1) + ' 行应有 ' + header.length + ' 列');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var sum = 0;
          for (var j = 0; j < labels.length; j++) {
            if (r[j + 1] === '') fail('第 ' + (i + 1) + ' 行「' + r[0] + '」的「' + labels[j] + '」得分不能为空，缺项请先用登分表校验');
            var v = num(r[j + 1], '第 ' + (i + 1) + ' 行「' + r[0] + '」的「' + labels[j] + '」得分', { min: 0, max: fulls[j] });
            sum += v;
          }
          var reported = num(r[header.length - 1], '第 ' + (i + 1) + ' 行登分总分', { min: 0, max: 100000 });
          checked++;
          var diff = reported - sum;
          if (Math.abs(diff) > 1e-6) {
            absSum += Math.abs(diff);
            mismatches.push([r[0], fmt(sum), fmt(reported), signed(diff)]);
          }
        }
        if (!checked) fail('至少需要一名学生的成绩');
        if (!mismatches.length) return '合分复核通过：共 ' + checked + ' 人，各题得分合计与登分总分全部一致（满分合计 ' + fmt(sumFull) + ' 分）。';
        mismatches.sort(function (a, b) { return Math.abs(Number(b[3])) - Math.abs(Number(a[3])); });
        return '合分复核：共 ' + checked + ' 人，一致 ' + (checked - mismatches.length) + ' 人，不一致 ' + mismatches.length + ' 人，差额绝对值合计 ' + fmt(absSum) + ' 分。\n'
          + toCsv([['姓名', '各题合计', '登分总分', '差额']].concat(mismatches));
      }
    });

  add('grading-item-stats', 'office', '逐题得分统计',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（须完整、不超满分）。逐题输出满分、均分、最高分、最低分、总体标准差（除以人数）与极差。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,8,9,15\n李四,6,7,12\n王五,10,8,18\n赵六,4,5,9',
    {
      '处理': function (s) {
        var m = parseMatrix(s);
        var out = [['题名', '满分', '均分', '最高分', '最低分', '标准差', '极差']];
        m.questions.forEach(function (q, j) {
          var arr = m.students.map(function (st) { return st.scores[j]; });
          var hi = Math.max.apply(null, arr), lo = Math.min.apply(null, arr);
          out.push([q.label, fmt(q.full), mean(arr).toFixed(2), hi.toFixed(2), lo.toFixed(2), stdPop(arr).toFixed(2), (hi - lo).toFixed(2)]);
        });
        return '逐题得分统计（共 ' + m.students.length + ' 名学生，' + m.questions.length + ' 道题；标准差为总体口径）：\n' + toCsv(out);
      }
    });

  add('grading-item-difficulty', 'office', '题目难度系数',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。难度系数 = 该题均分 ÷ 该题满分（0–1，越大越容易）。等级：≥0.85 容易，0.70–0.85 偏易，0.50–0.70 中等，0.30–0.50 偏难，<0.30 难。',
    '姓名,第1题,第2题,第3题,第4题\n满分,10,10,20,20\n张三,9,8,14,6\n李四,8,6,10,5\n王五,10,7,12,4\n赵六,7,5,8,3',
    {
      '处理': function (s) {
        var m = parseMatrix(s);
        var out = [['题名', '满分', '均分', '难度系数', '难度等级']];
        m.questions.forEach(function (q, j) {
          var avg = mean(m.students.map(function (st) { return st.scores[j]; }));
          var p = avg / q.full;
          out.push([q.label, fmt(q.full), avg.toFixed(2), p.toFixed(3), difficultyLevel(p)]);
        });
        return '题目难度系数（共 ' + m.students.length + ' 名学生；系数越大表示题目越容易）：\n' + toCsv(out);
      }
    });

  add('grading-item-discrimination', 'office', '试题高低分组区分度',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（至少 2 人）。按总分降序取前 27% 为高分组、后 27% 为低分组（每组基准人数 = max(1, 四舍五入(人数×27%))，分界同分全部纳入，重叠时无法计算），区分度 D =（高分组均分 − 低分组均分）÷ 该题满分。评价：D≥0.40 优秀，0.30–0.40 良好，0.20–0.30 尚可，0–0.20 较差，负值为反向。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,9,18\n李四,9,8,16\n王五,8,7,12\n赵六,5,4,8\n钱七,4,3,6\n孙八,2,2,4',
    {
      '处理': function (s) {
        var m = parseMatrix(s, { minStudents: 2 });
        var groups = scoreGroups(m.students);
        var out = [['题名', '满分', '高分组均分', '低分组均分', '区分度', '评价']];
        m.questions.forEach(function (q, j) {
          var info = discriminationFor(groups, j, q.full), d = info.d;
          var ev = d >= 0.4 ? '优秀' : d >= 0.3 ? '良好' : d >= 0.2 ? '尚可' : d >= 0 ? '较差' : '反向';
          out.push([q.label, fmt(q.full), info.highMean.toFixed(2), info.lowMean.toFixed(2), d.toFixed(3), ev]);
        });
        return '高低分组区分度（共 ' + m.students.length + ' 人，高分组 ' + groups.high.length + ' 人、低分组 ' + groups.low.length + ' 人，按总分降序取前 27% 与后 27%）：\n' + toCsv(out);
      }
    });

  add('grading-item-total-corr', 'office', '题总相关',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（至少 2 人）。计算每题得分与该生总分（含该题）的皮尔逊相关系数；题目得分无变化时输出「—（无差异）」。评价：≥0.40 良好，0.20–0.40 一般，<0.20 偏低。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,9,18\n李四,9,8,16\n王五,8,7,12\n赵六,5,4,8\n钱七,4,3,6',
    {
      '处理': function (s) {
        var m = parseMatrix(s, { minStudents: 2 });
        var totals = m.students.map(function (st) { return st.total; });
        if (variancePop(totals) <= 1e-12) fail('学生总分完全相同，无法计算题总相关');
        var out = [['题名', '满分', '题总相关', '评价']];
        m.questions.forEach(function (q, j) {
          var arr = m.students.map(function (st) { return st.scores[j]; });
          var r = pearson(arr, totals);
          if (r == null) out.push([q.label, fmt(q.full), '—（无差异）', '无差异']);
          else out.push([q.label, fmt(q.full), r.toFixed(3), r >= 0.4 ? '良好' : r >= 0.2 ? '一般' : '偏低']);
        });
        return '题总相关（共 ' + m.students.length + ' 名学生；总分包含该题自身得分）：\n' + toCsv(out);
      }
    });

  add('grading-item-zero-full', 'office', '零分与满分比例',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。逐题统计零分、满分与部分得分人数及占比。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,0,20\n李四,10,5,12\n王五,10,10,8\n赵六,10,0,0',
    {
      '处理': function (s) {
        var m = parseMatrix(s), n = m.students.length;
        var out = [['题名', '满分', '人数', '零分人数', '零分率', '满分人数', '满分率', '部分得分人数', '部分得分率']];
        m.questions.forEach(function (q, j) {
          var zero = 0, full = 0;
          m.students.forEach(function (st) {
            var v = st.scores[j];
            if (v === 0) zero++;
            else if (Math.abs(v - q.full) <= 1e-9) full++;
          });
          var partial = n - zero - full;
          out.push([q.label, fmt(q.full), String(n), String(zero), percentText(zero / n), String(full), percentText(full / n), String(partial), percentText(partial / n)]);
        });
        return '零分与满分比例（共 ' + n + ' 名学生）：\n' + toCsv(out);
      }
    });

  add('grading-item-bands', 'office', '逐题得分段分布',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。按得分率将每题分为五档：零分、低于 60%、60%–80%、80%–90%、90% 及以上（区间含下限不含上限，90% 及以上含 100%），统计各档人数。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,0,18\n李四,9,6,12\n王五,8,8,10\n赵六,5,5,4\n钱七,2,2,0',
    {
      '处理': function (s) {
        var m = parseMatrix(s);
        var out = [['题名', '零分', '低于60%', '60%–80%', '80%–90%', '90%及以上']];
        m.questions.forEach(function (q, j) {
          var c = [0, 0, 0, 0, 0];
          m.students.forEach(function (st) {
            var v = st.scores[j], rate = v / q.full;
            if (v === 0) c[0]++;
            else if (rate < 0.6 - 1e-12) c[1]++;
            else if (rate < 0.8 - 1e-12) c[2]++;
            else if (rate < 0.9 - 1e-12) c[3]++;
            else c[4]++;
          });
          out.push([q.label].concat(c.map(String)));
        });
        return '逐题得分段分布（共 ' + m.students.length + ' 名学生）：\n' + toCsv(out);
      }
    });

  add('grading-item-corr-matrix', 'office', '题目相关矩阵',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（至少 2 人、2 道题）。计算各题得分之间的皮尔逊相关系数矩阵；某题得分无变化时对应格输出「—」。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,9,18\n李四,8,8,15\n王五,6,7,11\n赵六,4,4,8\n钱七,2,3,5',
    {
      '处理': function (s) {
        var m = parseMatrix(s, { minStudents: 2 });
        if (m.questions.length < 2) fail('至少需要 2 道题才能计算题目相关矩阵');
        var cols = m.questions.map(function (q, j) { return m.students.map(function (st) { return st.scores[j]; }); });
        var out = [['题名'].concat(m.questions.map(function (q) { return q.label; }))];
        m.questions.forEach(function (q, i) {
          var row = [q.label];
          m.questions.forEach(function (q2, j) {
            if (i === j) row.push('1.000');
            else {
              var r = pearson(cols[i], cols[j]);
              row.push(r == null ? '—' : r.toFixed(3));
            }
          });
          out.push(row);
        });
        return '题目相关矩阵（共 ' + m.students.length + ' 名学生，皮尔逊相关）：\n' + toCsv(out);
      }
    });

  add('grading-section-summary', 'office', '大题得分汇总',
    '首行填大题定义，分号分隔，每项用「大题名=题名1+题名2」引用矩阵中的题名（必须覆盖全部题目且不重复）；其后粘贴得分矩阵（首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行学生得分）。按大题汇总题数、满分、班级均分与得分率。',
    '一、选择=第1题+第2题;二、填空=第3题;三、解答=第4题+第5题\n姓名,第1题,第2题,第3题,第4题,第5题\n满分,4,4,6,18,18\n张三,4,3,5,15,14\n李四,3,4,4,12,10\n王五,4,2,6,16,12',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var defs = parts.config[0].split(/[;；]/).map(trimCell).filter(function (x) { return x !== ''; });
        if (!defs.length) fail('首行至少需要一个大题定义');
        var sections = [], secNames = new Set();
        defs.forEach(function (def, di) {
          var m = def.match(/^([^=＝]+)[=＝](.+)$/);
          if (!m) fail('第 ' + (di + 1) + ' 个大题定义格式应为「大题名=题名1+题名2」');
          var name = trimCell(m[1]), items = m[2].split(/[+＋]/).map(trimCell);
          if (!name) fail('第 ' + (di + 1) + ' 个大题名称不能为空');
          if (secNames.has(name)) fail('大题名称重复：' + name);
          secNames.add(name);
          if (!items.length || items.some(function (x) { return !x; })) fail('大题「' + name + '」的题名列表不能为空');
          sections.push({ name: name, items: items });
        });
        var matrix = parseMatrix(parts.body);
        var labelIndex = new Map();
        matrix.questions.forEach(function (q, j) { labelIndex.set(q.label, j); });
        var assigned = new Set();
        sections.forEach(function (sec) {
          sec.indices = sec.items.map(function (item) {
            if (!labelIndex.has(item)) fail('大题「' + sec.name + '」引用了不存在的题名：' + item);
            if (assigned.has(item)) fail('题名「' + item + '」被分到多个大题');
            assigned.add(item);
            return labelIndex.get(item);
          });
        });
        var unassigned = matrix.labels.filter(function (l) { return !assigned.has(l); });
        if (unassigned.length) fail('以下题名未归入任何大题：' + unassigned.join('、'));
        var out = [['大题', '题数', '满分', '班级均分', '得分率']];
        sections.forEach(function (sec) {
          var full = sec.indices.reduce(function (a, j) { return a + matrix.questions[j].full; }, 0);
          var studentSums = matrix.students.map(function (st) {
            return sec.indices.reduce(function (a, j) { return a + st.scores[j]; }, 0);
          });
          var avg = mean(studentSums);
          out.push([sec.name, String(sec.indices.length), fmt(full), avg.toFixed(2), percentText(avg / full)]);
        });
        return '大题得分汇总（共 ' + matrix.students.length + ' 名学生）：\n' + toCsv(out);
      }
    });

  add('grading-item-missing', 'office', '缺项排查',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（空单元格记为缺项，非空但非数字会报错）。统计缺项单元格总数，并按学生、按题目分别列出缺项数与缺项题名/缺项率；无缺项时返回通过说明。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,8,,15\n李四,6,7,12\n王五,,,18',
    {
      '处理': function (s) {
        var m = parseMatrix(s, { allowMissing: true });
        var totalMissing = 0;
        m.students.forEach(function (st) { totalMissing += st.missing.length; });
        if (!totalMissing) return '无缺项：共 ' + m.students.length + ' 名学生、' + m.questions.length + ' 道题，全部得分已填写。';
        var studentRows = [['姓名', '缺项数', '缺项题名']];
        m.students.forEach(function (st) {
          if (!st.missing.length) return;
          studentRows.push([st.name, String(st.missing.length), st.missing.map(function (j) { return m.questions[j].label; }).join('、')]);
        });
        var questionRows = [['题名', '满分', '缺项人数', '缺项率']];
        m.questions.forEach(function (q, j) {
          var miss = m.students.filter(function (st) { return st.scores[j] == null; }).length;
          if (miss) questionRows.push([q.label, fmt(q.full), String(miss), percentText(miss / m.students.length)]);
        });
        return '缺项排查：共 ' + m.students.length + ' 名学生、' + m.questions.length + ' 道题，缺项单元格 ' + totalMissing + ' 个。\n'
          + '按学生：\n' + toCsv(studentRows) + '\n按题目：\n' + toCsv(questionRows);
      }
    });

  add('grading-paper-levels', 'office', '试卷难度结构',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。先算每题难度系数（均分÷满分），按 ≥0.85 容易、0.70–0.85 偏易、0.50–0.70 中等、0.30–0.50 偏难、<0.30 难 汇总各等级题数、分值与分值占比，并给出全卷平均得分率。',
    '姓名,第1题,第2题,第3题,第4题,第5题\n满分,10,10,10,20,50\n张三,9,7,6,8,30\n李四,10,8,5,10,28\n王五,8,7,4,9,25\n赵六,9,6,5,7,22',
    {
      '处理': function (s) {
        var m = parseMatrix(s);
        var tiers = ['容易', '偏易', '中等', '偏难', '难'];
        var stat = {};
        tiers.forEach(function (t) { stat[t] = { count: 0, full: 0 }; });
        m.questions.forEach(function (q, j) {
          var p = mean(m.students.map(function (st) { return st.scores[j]; })) / q.full;
          var lv = difficultyLevel(p);
          stat[lv].count++;
          stat[lv].full += q.full;
        });
        var totalFull = m.questions.reduce(function (a, q) { return a + q.full; }, 0);
        var totalScore = m.students.reduce(function (a, st) { return a + st.total; }, 0);
        var out = [['难度等级', '题数', '分值', '分值占比']];
        tiers.forEach(function (t) {
          if (!stat[t].count) out.push([t, '0', '0', '0.00%']);
          else out.push([t, String(stat[t].count), fmt(stat[t].full), percentText(stat[t].full / totalFull)]);
        });
        return '试卷难度结构（全卷满分 ' + fmt(totalFull) + ' 分，' + m.questions.length + ' 道题，' + m.students.length + ' 名学生）：\n'
          + toCsv(out) + '\n全卷平均得分率：' + percentText(totalScore / (m.students.length * totalFull)) + '。';
      }
    });

  add('grading-choice-dist', 'office', '选择题选项分布',
    '首行填各题正确答案（英文逗号分隔，每题一个 A–H 字母，如 A,C,B,D）；其后每行一名学生作答「姓名,答1,答2,…」（不区分大小写；未作答或多选填 ?）。逐题输出正确人数、正确率、? 数量以及 A–H 各选项人数，正确率按全部学生人数计算。',
    'A,C,B,D\n张三,A,C,B,D\n李四,A,A,B,C\n王五,B,C,?,D\n赵六,A,C,B,D',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        if (rows.length < 2) fail('至少需要一行正确答案和一名学生作答');
        var key = rows[0].map(function (x) { return x.toUpperCase(); });
        if (!key.length || key.length > 100) fail('题目数量应为 1 到 100 道');
        key.forEach(function (x, j) {
          if (!/^[A-H]$/.test(x)) fail('首行第 ' + (j + 1) + ' 个正确答案必须为 A–H 的单个字母：' + (x || '（空）'));
        });
        var qn = key.length;
        if (rows.length - 1 > 500) fail('学生人数不能超过 500 人');
        var names = new Set();
        var counts = key.map(function () {
          var o = {}; 'ABCDEFGH'.split('').forEach(function (c) { o[c] = 0; });
          return { opt: o, qmark: 0 };
        });
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== qn + 1) fail('第 ' + (i + 1) + ' 行应有 ' + (qn + 1) + ' 列（姓名 + ' + qn + ' 个作答）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          for (var j = 0; j < qn; j++) {
            var raw = r[j + 1].toUpperCase();
            if (raw === '？') raw = '?';
            if (raw === '?') { counts[j].qmark++; continue; }
            if (!/^[A-H]$/.test(raw)) fail('第 ' + (i + 1) + ' 行「' + r[0] + '」第 ' + (j + 1) + ' 题作答必须为 A–H 的单个字母或 ?：' + (r[j + 1] || '（空）'));
            counts[j].opt[raw]++;
          }
        }
        var n = rows.length - 1;
        var out = [['题号', '正确答案', '正确人数', '正确率', '未答/多选'].concat('ABCDEFGH'.split(''))];
        key.forEach(function (ans, j) {
          var correct = counts[j].opt[ans];
          out.push(['第' + (j + 1) + '题', ans, String(correct), percentText(correct / n), String(counts[j].qmark)]
            .concat('ABCDEFGH'.split('').map(function (c) { return String(counts[j].opt[c]); })));
        });
        return '选择题选项分布（' + n + ' 名学生，' + qn + ' 道题）：\n' + toCsv(out);
      }
    });

  add('grading-choice-score', 'office', '选择题判分',
    '第一行填各题正确答案（英文逗号分隔，每题一个 A–H 字母），第二行填每题分值（正数，题数须一致）；其后每行一名学生作答「姓名,答1,答2,…」（未答或多选填 ? 记 0 分）。输出每人得分、正确/错误题数、未答多选数及错题题号，并附班级统计。',
    'A,C,B,D\n3,3,4,5\n张三,A,C,B,D\n李四,A,A,B,C\n王五,B,C,?,D',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 2);
        var key = parts.config[0].split(/[,，]/).map(function (x) { return x.toUpperCase(); });
        var markTokens = parts.config[1].split(/[,，]/).map(trimCell);
        if (!key.length || key.length > 100) fail('题目数量应为 1 到 100 道');
        key.forEach(function (x, j) { if (!/^[A-H]$/.test(x)) fail('第一行第 ' + (j + 1) + ' 个正确答案必须为 A–H 的单个字母'); });
        if (markTokens.length !== key.length) fail('每题分值的数量应与正确答案题数一致（' + key.length + ' 题）');
        var marks = markTokens.map(function (t, j) { return num(t, '第 ' + (j + 1) + ' 题分值', { gt: 0, max: 1000 }); });
        var qn = key.length;
        var rows = parseCsv(parts.body).map(function (r) { return r.map(trimCell); });
        if (!rows.length || rows[0].length !== qn + 1) {
          if (!rows.length) fail('学生作答不能为空');
          fail('学生作答每行应有 ' + (qn + 1) + ' 列（姓名 + ' + qn + ' 个作答）');
        }
        if (rows.length > 500) fail('学生人数不能超过 500 人');
        var names = new Set(), full = marks.reduce(function (a, b) { return a + b; }, 0), results = [];
        rows.forEach(function (r, idx) {
          var line = idx + 1;
          if (r.length !== qn + 1) fail('学生作答第 ' + line + ' 行应有 ' + (qn + 1) + ' 列');
          if (!r[0]) fail('学生作答第 ' + line + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var score = 0, correct = 0, wrong = [], blank = 0;
          for (var j = 0; j < qn; j++) {
            var raw = r[j + 1].toUpperCase();
            if (raw === '？') raw = '?';
            if (raw === '?') { blank++; continue; }
            if (!/^[A-H]$/.test(raw)) fail('学生作答第 ' + line + ' 行「' + r[0] + '」第 ' + (j + 1) + ' 题必须为 A–H 的单个字母或 ?');
            if (raw === key[j]) { score += marks[j]; correct++; }
            else wrong.push('第' + (j + 1) + '题');
          }
          results.push({ name: r[0], score: score, correct: correct, wrong: wrong, blank: blank });
        });
        var out = [['姓名', '得分', '满分', '正确题数', '错误题数', '未答/多选', '错题题号']];
        results.forEach(function (r) {
          out.push([r.name, fmt(r.score), fmt(full), String(r.correct), String(r.wrong.length), String(r.blank), r.wrong.length ? r.wrong.join('、') : '无']);
        });
        var scores = results.map(function (r) { return r.score; });
        return '选择题判分（满分 ' + fmt(full) + ' 分）：\n' + toCsv(out) + '\n统计：参考 ' + results.length + ' 人，平均分 ' + mean(scores).toFixed(2) + '，最高分 ' + fmt(Math.max.apply(null, scores)) + '，最低分 ' + fmt(Math.min.apply(null, scores)) + '。';
      }
    });

  add('grading-rater-gap', 'office', '双评差异核查',
    '首行填允许的分差阈值（非负数，分差超过阈值才需仲裁）；其后为 CSV 表头「学号,题名,评分1,评分2」，随后每行一条双评记录（评分 0–1000，学号+题名不重复）。统计平均绝对分差与最大分差，并列出超过阈值的记录。',
    '2\n学号,题名,评分1,评分2\n2026001,第1题,8,9\n2026001,第2题,7,10\n2026002,第1题,9,9\n2026002,第2题,6,7',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var threshold = num(parts.config[0], '分差阈值', { min: 0, max: 1000 });
        var rows = readTable(parts.body, ['学号', '题名', '评分1', '评分2']);
        if (rows.length < 2) fail('至少需要一条双评记录');
        if (rows.length - 1 > 10000) fail('双评记录不能超过 10000 条');
        var seen = new Map(), records = [];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 4) fail('第 ' + (i + 1) + ' 行应有 4 列（学号,题名,评分1,评分2）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行学号和题名不能为空');
          var key = r[0] + '\u0001' + r[1];
          if (seen.has(key)) fail('第 ' + (i + 1) + ' 行与第 ' + seen.get(key) + ' 行的学号与题名重复');
          seen.set(key, i + 1);
          var s1 = num(r[2], '第 ' + (i + 1) + ' 行评分1', { min: 0, max: 1000 });
          var s2 = num(r[3], '第 ' + (i + 1) + ' 行评分2', { min: 0, max: 1000 });
          var gap = Math.abs(s1 - s2);
          records.push({ id: r[0], title: r[1], s1: s1, s2: s2, gap: gap, avg: (s1 + s2) / 2 });
        }
        var totalGap = records.reduce(function (a, r) { return a + r.gap; }, 0);
        var maxGap = Math.max.apply(null, records.map(function (r) { return r.gap; }));
        var over = records.filter(function (r) { return r.gap > threshold + 1e-9; });
        var summary = '双评记录 ' + records.length + ' 条：分差超过阈值 ' + fmt(threshold) + ' 分的 ' + over.length + ' 条，平均绝对分差 ' + (totalGap / records.length).toFixed(2) + ' 分，最大分差 ' + fmt(maxGap) + ' 分。';
        if (!over.length) return summary + '\n全部记录分差均在阈值内，无需仲裁。';
        over.sort(function (a, b) { return b.gap - a.gap || natCmp(a.id, b.id) || natCmp(b.title, a.title); });
        var out = [['学号', '题名', '评分1', '评分2', '分差', '平均分']];
        over.forEach(function (r) { out.push([r.id, r.title, fmt(r.s1), fmt(r.s2), fmt(r.gap), r.avg.toFixed(2)]); });
        return summary + '\n需仲裁明细（按分差从大到小）：\n' + toCsv(out);
      }
    });

  add('grading-item-loss-rank', 'office', '失分题排行',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。计算每题总失分（满分×人数−实得总分）并按总失分从高到低排名（并列同名次），输出该题失分占全卷总失分的比例；全卷满分时返回说明。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,9,6,18\n李四,8,5,15\n王五,10,7,12\n赵六,7,4,16',
    {
      '处理': function (s) {
        var m = parseMatrix(s), n = m.students.length;
        var items = m.questions.map(function (q, j) {
          var sum = m.students.reduce(function (a, st) { return a + st.scores[j]; }, 0);
          var lost = q.full * n - sum;
          if (Math.abs(lost) < 1e-9) lost = 0;
          return { label: q.label, full: q.full, lost: lost, index: j };
        });
        var totalLost = items.reduce(function (a, x) { return a + x.lost; }, 0);
        if (totalLost <= 1e-9) return '全卷满分：共 ' + n + ' 名学生，所有题目均无失分，无失分题排行。';
        items.sort(function (a, b) { return b.lost - a.lost || a.index - b.index; });
        var out = [['排名', '题名', '满分', '总失分', '失分占全卷失分比']], prev = null, rank = 0;
        items.forEach(function (it, i) {
          var key = Number(it.lost.toFixed(6));
          if (prev == null || Math.abs(key - prev) > 1e-9) rank = i + 1;
          prev = key;
          out.push([String(rank), it.label, fmt(it.full), fmt(it.lost), percentText(it.lost / totalLost)]);
        });
        return '失分题排行（共 ' + n + ' 名学生，全卷总失分 ' + fmt(totalLost) + ' 分）：\n' + toCsv(out);
      }
    });

  /* ==================== 二、成绩分档（12 个） ==================== */

  add('grading-rank-list', 'office', '成绩排名表',
    '输入 CSV 表头「姓名,成绩」，其后每行一名学生（成绩 0–1000，不重名）。按成绩从高到低排序，采用并列同名次、后续名次顺延的排名规则（如 100、90、90、80 对应第 1、2、2、4 名）。',
    '姓名,成绩\n张三,92\n李四,88\n王五,88\n赵六,80\n钱七,75',
    {
      '处理': function (s) {
        var list = parseScoreList(s);
        var sorted = list.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var out = [['名次', '姓名', '成绩']], prev = null, rank = 0;
        sorted.forEach(function (st, i) {
          if (prev == null || Math.abs(st.score - prev) > 1e-9) rank = i + 1;
          prev = st.score;
          out.push([String(rank), st.name, fmt(st.score)]);
        });
        return '成绩排名表（共 ' + list.length + ' 人，并列同名次）：\n' + toCsv(out);
      }
    });

  add('grading-band-levels', 'office', '五级等级分档',
    '首行填满分（正数，不超过 1000）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。按得分率分为五级：A ≥90%，B 80%–90%，C 70%–80%，D 60%–70%，E <60%。输出每人的得分率、等级以及 A–E 各等级人数与占比。',
    '100\n姓名,成绩\n张三,95\n李四,86\n王五,78\n赵六,65\n钱七,58\n孙八,90',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var full = num(parts.config[0], '满分', { gt: 0, max: 1000 });
        var list = parseScoreList(parts.body, full);
        var counts = { A: 0, B: 0, C: 0, D: 0, E: 0 };
        var out = [['姓名', '成绩', '得分率', '等级']];
        list.forEach(function (st) {
          var rate = st.score / full, lv = gradeLevel(rate);
          counts[lv]++;
          out.push([st.name, fmt(st.score), percentText(rate), lv]);
        });
        var dist = [['等级', '人数', '占比']];
        ['A', 'B', 'C', 'D', 'E'].forEach(function (lv) {
          dist.push([lv, String(counts[lv]), percentText(counts[lv] / list.length)]);
        });
        return '五级等级分档（满分 ' + fmt(full) + ' 分，' + list.length + ' 人）：\n' + toCsv(out) + '\n等级分布：\n' + toCsv(dist);
      }
    });

  add('grading-score-hist', 'office', '十分段分数分布',
    '首行填满分（10–1000 且为 10 的倍数）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。按 10 分一段统计各段人数、占比及累计人数、累计占比；最高分段包含满分，其余分段含下限不含上限。',
    '100\n姓名,成绩\n张三,95\n李四,88\n王五,82\n赵六,76\n钱七,64\n孙八,55\n周九,100',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var full = integer(parts.config[0], '满分', 10, 1000);
        if (full % 10 !== 0) fail('满分必须是 10 的倍数（10～1000）');
        var list = parseScoreList(parts.body, full);
        var bins = full / 10, counts = new Array(bins).fill(0);
        list.forEach(function (st) {
          var idx = st.score >= full - 1e-12 ? bins - 1 : Math.min(bins - 1, Math.floor(st.score / 10));
          counts[idx]++;
        });
        var out = [['分数段', '人数', '占比', '累计人数', '累计占比']], cum = 0;
        for (var i = 0; i < bins; i++) {
          cum += counts[i];
          var lo = i * 10;
          var label = i === bins - 1 ? lo + '≤分≤' + full : lo + '≤分<' + (lo + 10);
          out.push([label, String(counts[i]), percentText(counts[i] / list.length), String(cum), percentText(cum / list.length)]);
        }
        return '十分段分数分布（满分 ' + fmt(full) + ' 分，共 ' + list.length + ' 人）：\n' + toCsv(out);
      }
    });

  add('grading-pass-gap', 'office', '及格线差距清单',
    '首行填「满分,及格线」（0<及格线≤满分）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。输出参考人数、及格人数与及格率，并按差距从小到大列出不及格学生的成绩和距及格线分数；全部及格时返回说明。',
    '100,60\n姓名,成绩\n张三,85\n李四,58\n王五,45\n赵六,60\n钱七,54',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var cfg = parts.config[0].split(/[,，]/).map(trimCell);
        if (cfg.length !== 2) fail('首行应填「满分,及格线」');
        var full = num(cfg[0], '满分', { gt: 0, max: 1000 });
        var passLine = num(cfg[1], '及格线', { gt: 0, max: 1000 });
        if (passLine > full) fail('及格线不能大于满分');
        var list = parseScoreList(parts.body, full);
        var passing = list.filter(function (st) { return st.score >= passLine; });
        var failing = list.filter(function (st) { return st.score < passLine; }).map(function (st) {
          return { name: st.name, score: st.score, gap: passLine - st.score, index: st.index };
        });
        var summary = '参考 ' + list.length + ' 人：及格 ' + passing.length + ' 人（及格率 ' + percentText(passing.length / list.length) + '），不及格 ' + failing.length + ' 人。';
        if (!failing.length) return summary + '\n全部及格，无需补考清单。';
        failing.sort(function (a, b) { return a.gap - b.gap || a.index - b.index; });
        var out = [['姓名', '成绩', '距及格线差']];
        failing.forEach(function (st) { out.push([st.name, fmt(st.score), fmt(st.gap)]); });
        return summary + '\n不及格清单（按距离及格线由近到远）：\n' + toCsv(out);
      }
    });

  add('grading-above-mean', 'office', '均分上下清单',
    '输入 CSV 表头「姓名,成绩」，其后每行一名学生（成绩 0–1000，不重名）。计算平均分、最高分、最低分，逐人输出与平均分的差值及「高于均分 / 低于均分 / 等于均分」位置标记。',
    '姓名,成绩\n张三,92\n李四,85\n王五,78\n赵六,65\n钱七,80',
    {
      '处理': function (s) {
        var list = parseScoreList(s), scores = list.map(function (st) { return st.score; });
        var avg = mean(scores);
        var out = [['姓名', '成绩', '与均分差', '位置']];
        list.forEach(function (st) {
          var diff = st.score - avg;
          var pos = diff > 1e-9 ? '高于均分' : diff < -1e-9 ? '低于均分' : '等于均分';
          out.push([st.name, fmt(st.score), Math.abs(diff) < 1e-9 ? '0.00' : signed(diff, 2), pos]);
        });
        return '平均分：' + avg.toFixed(2) + ' 分；最高分：' + fmt(Math.max.apply(null, scores)) + ' 分；最低分：' + fmt(Math.min.apply(null, scores)) + ' 分（共 ' + list.length + ' 人）。\n' + toCsv(out);
      }
    });

  add('grading-progress', 'office', '成绩进退步对比',
    '输入 CSV 表头「姓名,上次成绩,本次成绩」，其后每行一名学生（两次成绩均为 0–1000，不重名）。计算每人变化分数与趋势（进步/持平/退步），按变化从高到低排序，并统计进步、持平、退步人数及班级均分变化。',
    '姓名,上次成绩,本次成绩\n张三,80,88\n李四,90,90\n王五,75,68\n赵六,60,72',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '上次成绩', '本次成绩']);
        if (rows.length < 2) fail('至少需要一名学生');
        if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
        var list = [], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,上次成绩,本次成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var prev = num(r[1], '第 ' + (i + 1) + ' 行上次成绩', { min: 0, max: 1000 });
          var cur = num(r[2], '第 ' + (i + 1) + ' 行本次成绩', { min: 0, max: 1000 });
          list.push({ name: r[0], prev: prev, cur: cur, change: cur - prev, index: i });
        }
        var up = 0, same = 0, down = 0;
        list.forEach(function (st) { if (st.change > 1e-9) up++; else if (st.change < -1e-9) down++; else same++; });
        var sorted = list.slice().sort(function (a, b) { return b.change - a.change || a.index - b.index; });
        var out = [['姓名', '上次成绩', '本次成绩', '变化', '趋势']];
        sorted.forEach(function (st) {
          var trend = st.change > 1e-9 ? '进步' : st.change < -1e-9 ? '退步' : '持平';
          out.push([st.name, fmt(st.prev), fmt(st.cur), signed(st.change), trend]);
        });
        var avgChange = mean(list.map(function (s) { return s.cur; })) - mean(list.map(function (s) { return s.prev; }));
        return '成绩进退步对比：进步 ' + up + ' 人，持平 ' + same + ' 人，退步 ' + down + ' 人；班级均分变化 ' + signed(avgChange, 2) + ' 分。\n' + toCsv(out);
      }
    });

  add('grading-subject-balance', 'office', '学科均衡分析',
    '输入 CSV 表头「姓名,科目1,科目2,…」（2–10 个科目，科目名不重复），其后每行一名学生各科成绩（0–1000，须完整）。逐人输出总分、均分、最强/最弱科目、极差、学科总体标准差和均衡评价（极差≤10 均衡，10–20 轻度偏科，>20 明显偏科）。',
    '姓名,语文,数学,英语\n张三,88,92,90\n李四,95,72,80\n王五,65,98,70',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        var header = rows[0];
        if (header[0] !== '姓名') fail('首行表头首格应为「姓名」');
        var subjects = header.slice(1);
        if (subjects.length < 2) fail('至少需要 2 个科目');
        if (subjects.length > 10) fail('科目数量不能超过 10 个');
        if (subjects.some(function (x) { return !x; })) fail('科目名不能为空');
        if (new Set(subjects).size !== subjects.length) fail('科目名不能重复');
        if (rows.length < 2) fail('至少需要一名学生');
        if (rows.length - 1 > 1000) fail('学生人数不能超过 1000 人');
        var out = [['姓名', '总分', '均分', '最强科目', '最弱科目', '极差', '学科标准差', '均衡评价']], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== header.length) fail('第 ' + (i + 1) + ' 行应有 ' + header.length + ' 列（姓名 + ' + subjects.length + ' 个科目成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var scores = [];
          for (var j = 0; j < subjects.length; j++) {
            scores.push(num(r[j + 1], '第 ' + (i + 1) + ' 行「' + r[0] + '」的' + subjects[j], { min: 0, max: 1000 }));
          }
          var hi = 0, lo = 0;
          for (var k = 1; k < scores.length; k++) {
            if (scores[k] > scores[hi]) hi = k;
            if (scores[k] < scores[lo]) lo = k;
          }
          var range = scores[hi] - scores[lo], total = scores.reduce(function (a, b) { return a + b; }, 0);
          var ev = range <= 10 + 1e-9 ? '均衡' : range <= 20 + 1e-9 ? '轻度偏科' : '明显偏科';
          out.push([r[0], fmt(total), (total / scores.length).toFixed(2), subjects[hi] + ' ' + fmt(scores[hi]), subjects[lo] + ' ' + fmt(scores[lo]), fmt(range), stdPop(scores).toFixed(2), ev]);
        }
        return '学科均衡分析（共 ' + subjects.length + ' 个科目）：\n' + toCsv(out);
      }
    });

  add('grading-tscore', 'office', 'T 标准分换算',
    '首行填满分（正数，不超过 1000）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。按班级平均分与总体标准差（除以人数）换算 T 分 = 50 + 10 ×（个人成绩 − 平均分）÷ 标准差，按 T 分从高到低输出；全部成绩相同无法换算时返回中文错误。',
    '100\n姓名,成绩\n张三,92\n李四,85\n王五,78\n赵六,65\n钱七,80',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var full = num(parts.config[0], '满分', { gt: 0, max: 1000 });
        var list = parseScoreList(parts.body, full);
        var scores = list.map(function (st) { return st.score; });
        var avg = mean(scores), sd = stdPop(scores);
        if (sd <= 1e-12) fail('全部成绩相同，标准差为 0，无法换算 T 分');
        var rows = list.map(function (st) {
          return { name: st.name, score: st.score, t: 50 + 10 * (st.score - avg) / sd, index: st.index };
        });
        rows.sort(function (a, b) { return b.t - a.t || a.index - b.index; });
        var out = [['姓名', '成绩', '班级均分', '班级标准差', 'T 分']];
        rows.forEach(function (r) { out.push([r.name, fmt(r.score), avg.toFixed(2), sd.toFixed(2), r.t.toFixed(2)]); });
        return 'T 标准分换算（满分 ' + fmt(full) + ' 分，共 ' + list.length + ' 人）：\n' + toCsv(out);
      }
    });

  add('grading-quota-line', 'office', '名额划线',
    '首行填计划名额 K（正整数）；其后为 CSV 表头「姓名,成绩」，每行一名学生（成绩 0–1000）。按成绩降序确定第 K 名成绩为分数线，所有成绩不低于分数线的学生（含压线并列者）全部入选，输出分数线、入选人数及全员排名表。',
    '3\n姓名,成绩\n张三,95\n李四,90\n王五,88\n赵六,88\n钱七,80',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var quota = integer(parts.config[0], '计划名额', 1, 5000);
        var list = parseScoreList(parts.body);
        if (quota > list.length) fail('计划名额不能超过参考人数（当前 ' + list.length + ' 人）');
        var sorted = list.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var cut = sorted[quota - 1].score;
        var admitted = sorted.filter(function (st) { return st.score >= cut - 1e-9; });
        var tied = admitted.filter(function (st) { return Math.abs(st.score - cut) <= 1e-9; }).length;
        var out = [['名次', '姓名', '成绩', '是否入选']], prev = null, rank = 0;
        sorted.forEach(function (st, i) {
          if (prev == null || Math.abs(st.score - prev) > 1e-9) rank = i + 1;
          prev = st.score;
          out.push([String(rank), st.name, fmt(st.score), st.score >= cut - 1e-9 ? '是' : '否']);
        });
        return '录取分数线：' + fmt(cut) + ' 分；计划 ' + quota + ' 人，实际入选 ' + admitted.length + ' 人（压线并列 ' + tied + ' 人）。\n' + toCsv(out);
      }
    });

  add('grading-grade-point', 'office', '课程绩点与 GPA',
    '输入 CSV 表头「课程,学分,成绩」，其后每行一门课程（学分 >0 且不超过 30，成绩 0–100）。绩点换算：90–100=4.0，85–89.99=3.7，82–84.99=3.3，78–81.99=3.0，75–77.99=2.7，72–74.99=2.3，68–71.99=2.0，64–67.99=1.5，60–63.99=1.0，<60=0。输出每门课绩点、总学分、加权平均分与平均学分绩点 GPA。',
    '课程,学分,成绩\n高等数学,4,92\n大学英语,3,86\n程序设计,3,78\n体育,1,65\n军训,1,55',
    {
      '处理': function (s) {
        var rows = readTable(s, ['课程', '学分', '成绩']);
        if (rows.length < 2) fail('至少需要一门课程');
        if (rows.length - 1 > 500) fail('课程数量不能超过 500 门');
        function gp(score) {
          if (score >= 90) return 4.0;
          if (score >= 85) return 3.7;
          if (score >= 82) return 3.3;
          if (score >= 78) return 3.0;
          if (score >= 75) return 2.7;
          if (score >= 72) return 2.3;
          if (score >= 68) return 2.0;
          if (score >= 64) return 1.5;
          if (score >= 60) return 1.0;
          return 0;
        }
        var out = [['课程', '学分', '成绩', '绩点']], totalCredit = 0, weightedPoints = 0, weightedScore = 0;
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（课程,学分,成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行课程不能为空');
          var credit = num(r[1], '第 ' + (i + 1) + ' 行学分', { gt: 0, max: 30 });
          var score = num(r[2], '第 ' + (i + 1) + ' 行成绩', { min: 0, max: 100 });
          var point = gp(score);
          totalCredit += credit; weightedPoints += point * credit; weightedScore += score * credit;
          out.push([r[0], fmt(credit), fmt(score), point.toFixed(1)]);
        }
        return '课程绩点与 GPA：\n' + toCsv(out) + '\n总学分：' + fmt(totalCredit) + '；加权平均分：' + (weightedScore / totalCredit).toFixed(2)
          + '；平均学分绩点（GPA）：' + (weightedPoints / totalCredit).toFixed(2) + '。';
      }
    });

  add('grading-borderline', 'office', '及格临界生名单',
    '首行填「满分,及格线,临界分差」（0<及格线≤满分，临界分差≥0）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。列出成绩与及格线之差的绝对值不超过临界分差的学生（含线上与线下），输出与及格线的带符号分差和状态；无临界生时返回说明。',
    '100,60,5\n姓名,成绩\n张三,75\n李四,63\n王五,57\n赵六,55\n钱七,50\n孙八,60',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var cfg = parts.config[0].split(/[,，]/).map(trimCell);
        if (cfg.length !== 3) fail('首行应填「满分,及格线,临界分差」');
        var full = num(cfg[0], '满分', { gt: 0, max: 1000 });
        var passLine = num(cfg[1], '及格线', { gt: 0, max: 1000 });
        if (passLine > full) fail('及格线不能大于满分');
        var margin = num(cfg[2], '临界分差', { min: 0, max: 1000 });
        var list = parseScoreList(parts.body, full);
        var band = list.filter(function (st) { return Math.abs(st.score - passLine) <= margin + 1e-9; }).map(function (st) {
          return { name: st.name, score: st.score, gap: st.score - passLine, index: st.index };
        });
        var above = band.filter(function (x) { return x.gap >= -1e-9; }).length, below = band.length - above;
        var summary = '临界生 ' + band.length + ' 人（线上 ' + above + ' 人、线下 ' + below + ' 人），占参考人数 ' + percentText(band.length / list.length) + '（及格线上下 ' + fmt(margin) + ' 分内，共 ' + list.length + ' 人）。';
        if (!band.length) return '没有处于临界区间（及格线 ±' + fmt(margin) + ' 分）的学生。\n' + summary;
        band.sort(function (a, b) { return Math.abs(a.gap) - Math.abs(b.gap) || b.gap - a.gap || a.index - b.index; });
        var out = [['姓名', '成绩', '与及格线差', '状态']];
        band.forEach(function (x) {
          out.push([x.name, fmt(x.score), Math.abs(x.gap) < 1e-9 ? '0' : signed(x.gap), x.gap >= -1e-9 ? '已达线' : '未达线']);
        });
        return summary + '\n' + toCsv(out);
      }
    });

  add('grading-class-compare', 'office', '班级成绩对比',
    '首行填及格线（正数，不超过 1000）；其后为 CSV 表头「班级,姓名,成绩」，每行一名学生（成绩 0–1000，同班内姓名不重复）。按班级统计人数、平均分、最高分、最低分、及格人数与及格率，并按平均分从高到低排名（平均分并列名次相同）。',
    '60\n班级,姓名,成绩\n高一(1)班,张三,92\n高一(1)班,李四,58\n高一(1)班,王五,76\n高一(2)班,赵六,85\n高一(2)班,钱七,61\n高一(2)班,孙八,90',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var passLine = num(parts.config[0], '及格线', { gt: 0, max: 1000 });
        var rows = readTable(parts.body, ['班级', '姓名', '成绩']);
        if (rows.length < 2) fail('成绩单至少需要一名学生');
        if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
        var map = new Map(), seen = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（班级,姓名,成绩）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行班级和姓名不能为空');
          var key = r[0] + '\u0001' + r[1];
          if (seen.has(key)) fail('班级「' + r[0] + '」存在重复姓名：' + r[1]);
          seen.add(key);
          var score = num(r[2], '第 ' + (i + 1) + ' 行成绩', { min: 0, max: 1000 });
          if (!map.has(r[0])) map.set(r[0], { cls: r[0], scores: [] });
          map.get(r[0]).scores.push(score);
        }
        var groups = Array.from(map.values()).map(function (g) {
          var avg = mean(g.scores), passed = g.scores.filter(function (x) { return x >= passLine; }).length;
          return { cls: g.cls, n: g.scores.length, avg: avg, max: Math.max.apply(null, g.scores), min: Math.min.apply(null, g.scores), passed: passed, rate: passed / g.scores.length };
        });
        groups.sort(function (a, b) { return b.avg - a.avg || natCmp(a.cls, b.cls); });
        var out = [['名次', '班级', '人数', '平均分', '最高分', '最低分', '及格人数', '及格率']], prev = null, rank = 0;
        groups.forEach(function (g, i) {
          if (prev == null || Math.abs(g.avg - prev) > 1e-9) rank = i + 1;
          prev = g.avg;
          out.push([String(rank), g.cls, String(g.n), g.avg.toFixed(2), fmt(g.max), fmt(g.min), String(g.passed), percentText(g.rate)]);
        });
        return '班级成绩对比（及格线 ' + fmt(passLine) + ' 分，共 ' + groups.length + ' 个班级）：\n' + toCsv(out);
      }
    });

  /* ==================== 三、教学反馈（12 个） ==================== */

  add('grading-feedback-lines', 'office', '个性化成绩评语',
    '首行填满分（正数，不超过 1000）；其后为 CSV 表头「姓名,成绩,上次成绩」，每行一名学生（两次成绩均为 0 到满分，不重名）。根据本次得分率（≥90% 优秀、≥80% 良好、≥70% 中等、≥60% 及格、其余待提升）及与上次成绩的进退步，为每人生成一条含具体分数的评语。',
    '100\n姓名,成绩,上次成绩\n张三,92,85\n李四,83,88\n王五,72,72\n赵六,55,50',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var full = num(parts.config[0], '满分', { gt: 0, max: 1000 });
        var rows = readTable(parts.body, ['姓名', '成绩', '上次成绩']);
        if (rows.length < 2) fail('至少需要一名学生');
        if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
        var names = new Set(), lines = [];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,成绩,上次成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var score = num(r[1], '第 ' + (i + 1) + ' 行成绩', { min: 0, max: full });
          var prev = num(r[2], '第 ' + (i + 1) + ' 行上次成绩', { min: 0, max: full });
          var rate = score / full, delta = score - prev;
          var band = rate >= 0.9 - 1e-12 ? '优秀' : rate >= 0.8 - 1e-12 ? '良好' : rate >= 0.7 - 1e-12 ? '中等' : rate >= 0.6 - 1e-12 ? '及格' : '待提升';
          var trend = delta > 1e-9 ? '较上次提高 ' + fmt(delta) + ' 分，进步明显' : delta < -1e-9 ? '较上次下降 ' + fmt(-delta) + ' 分，需查漏补缺' : '与上次持平，需保持稳定';
          var advice;
          if (band === '优秀') advice = '请继续保持并挑战更高目标！';
          else if (band === '良好') advice = '基础较扎实，注意减少细节失分。';
          else if (band === '中等') advice = '仍有提升空间，请加强薄弱环节练习。';
          else if (band === '及格') advice = '刚过及格线，建议夯实基础并及时订正错题。';
          else advice = '当前距 60% 参考线（' + fmt(full * 0.6) + ' 分）还差 ' + fmt(Math.max(0, full * 0.6 - score)) + ' 分，建议从基础题入手，及时向老师请教。';
          lines.push(r[0] + '：本次 ' + fmt(score) + ' 分（' + band + '），' + trend + '。' + advice);
        }
        return lines.join('\n');
      }
    });

  add('grading-class-report', 'office', '班级成绩简报',
    '首行填「满分,及格线,优秀线」（0<及格线<优秀线≤满分）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。生成文字简报：参考人数、平均分、最高/最低分及姓名、及格与优秀人数及比率、A–E 等级分布、前三名和需关注名单（低于及格线）。',
    '100,60,85\n姓名,成绩\n张三,95\n李四,88\n王五,82\n赵六,76\n钱七,68\n孙八,55\n周九,92\n吴十,48',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var cfg = parts.config[0].split(/[,，]/).map(trimCell);
        if (cfg.length !== 3) fail('首行应填「满分,及格线,优秀线」');
        var full = num(cfg[0], '满分', { gt: 0, max: 1000 });
        var passLine = num(cfg[1], '及格线', { gt: 0, max: 1000 });
        var excellentLine = num(cfg[2], '优秀线', { gt: 0, max: 1000 });
        if (!(passLine < excellentLine)) fail('及格线必须小于优秀线');
        if (excellentLine > full) fail('优秀线不能超过满分');
        var list = parseScoreList(parts.body, full);
        var scores = list.map(function (st) { return st.score; });
        var maxScore = Math.max.apply(null, scores), minScore = Math.min.apply(null, scores);
        var maxNames = list.filter(function (st) { return Math.abs(st.score - maxScore) <= 1e-9; }).map(function (st) { return st.name; });
        var minNames = list.filter(function (st) { return Math.abs(st.score - minScore) <= 1e-9; }).map(function (st) { return st.name; });
        var passCount = scores.filter(function (x) { return x >= passLine; }).length;
        var excCount = scores.filter(function (x) { return x >= excellentLine; }).length;
        var bandCount = { A: 0, B: 0, C: 0, D: 0, E: 0 };
        list.forEach(function (st) { bandCount[gradeLevel(st.score / full)]++; });
        var sorted = list.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var top = sorted.slice(0, 3).map(function (st) { return st.name + '（' + fmt(st.score) + ' 分）'; });
        var failing = list.filter(function (st) { return st.score < passLine; }).map(function (st) { return st.name + '（' + fmt(st.score) + ' 分）'; });
        return '【班级成绩简报】\n'
          + '参考人数：' + list.length + ' 人\n'
          + '平均分：' + mean(scores).toFixed(2) + ' 分；最高分：' + fmt(maxScore) + ' 分（' + maxNames.join('、') + '）；最低分：' + fmt(minScore) + ' 分（' + minNames.join('、') + '）\n'
          + '及格人数：' + passCount + ' 人（及格率 ' + percentText(passCount / list.length) + '）；优秀人数：' + excCount + ' 人（优秀率 ' + percentText(excCount / list.length) + '）\n'
          + '等级分布：A 等 ' + bandCount.A + ' 人、B 等 ' + bandCount.B + ' 人、C 等 ' + bandCount.C + ' 人、D 等 ' + bandCount.D + ' 人、E 等 ' + bandCount.E + ' 人\n'
          + '成绩前三名：' + top.join('、') + '\n'
          + '需关注名单（低于及格线 ' + fmt(passLine) + ' 分）：' + (failing.length ? failing.join('、') : '无');
      }
    });

  add('grading-error-topics', 'office', '错题知识点统计',
    '首行填题号与知识点映射，格式「题号:知识点」，多项用英文分号分隔（如 1:集合;2:函数;3:函数）；其后每行一名学生的错题记录「姓名,题号,题号,…」（无错题只写姓名；姓名不重复，题号须在映射中且同一学生不重复）。按知识点统计涉及题数、错题人次与错误率（错题人次 ÷（学生数×该知识点题数））。',
    '1:集合;2:函数;3:函数;4:三角\n张三,1,3,4\n李四,2,3\n王五,3\n赵六',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var defs = parts.config[0].split(/[;；]/).map(trimCell).filter(function (x) { return x !== ''; });
        if (!defs.length) fail('首行至少需要一项题号与知识点映射');
        var qToTopic = new Map(), topicOrder = [], topicQCount = new Map();
        defs.forEach(function (def, i) {
          var m = def.match(/^([^:：]+)[:：](.+)$/);
          if (!m) fail('第 ' + (i + 1) + ' 项映射格式应为「题号:知识点」');
          var q = trimCell(m[1]), topic = trimCell(m[2]);
          if (!q || !topic) fail('第 ' + (i + 1) + ' 项映射的题号和知识点都不能为空');
          if (qToTopic.has(q)) fail('题号「' + q + '」重复映射');
          qToTopic.set(q, topic);
          if (!topicQCount.has(topic)) { topicQCount.set(topic, 0); topicOrder.push(topic); }
          topicQCount.set(topic, topicQCount.get(topic) + 1);
        });
        var rows = parseCsv(parts.body).map(function (r) { return r.map(trimCell); });
        if (rows.length > 1000) fail('学生人数不能超过 1000 人');
        var names = new Set(), wrongCount = new Map(), totalWrong = 0;
        topicOrder.forEach(function (t) { wrongCount.set(t, 0); });
        rows.forEach(function (r, i) {
          var name = r[0];
          if (!name) fail('第 ' + (i + 1) + ' 行学生姓名不能为空');
          if (names.has(name)) fail('学生姓名重复：' + name);
          names.add(name);
          var seen = new Set();
          for (var j = 1; j < r.length; j++) {
            var q = r[j];
            if (!q) fail('第 ' + (i + 1) + ' 行存在空题号');
            if (!qToTopic.has(q)) fail('学生「' + name + '」的错题号「' + q + '」未在映射中');
            if (seen.has(q)) fail('学生「' + name + '」的错题号「' + q + '」重复');
            seen.add(q);
            var topic = qToTopic.get(q);
            wrongCount.set(topic, wrongCount.get(topic) + 1);
            totalWrong++;
          }
        });
        if (!names.size) fail('至少需要一名学生');
        var out = [['知识点', '涉及题数', '错题人次', '错误率']];
        topicOrder.forEach(function (t) {
          var wc = wrongCount.get(t), qc = topicQCount.get(t);
          out.push([t, String(qc), String(wc), percentText(wc / (names.size * qc))]);
        });
        return '错题知识点统计（共 ' + names.size + ' 名学生，错题 ' + totalWrong + ' 人次）：\n' + toCsv(out);
      }
    });

  add('grading-teach-triage', 'office', '题目讲评分类',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分（至少 2 人）。计算每题得分率与高低分组区分度（前/后 27%，每组基准人数 max(1, 四舍五入(人数×27%))，分界同分全部纳入，重叠时无法计算），按规则给出讲评建议：得分率<60% 重点讲评；否则得分率≥85% 且区分度<0.20 可略讲或删减；否则区分度≥0.30 巩固训练；其余课堂讲评。按建议优先级排序输出。',
    '姓名,第1题,第2题,第3题,第4题\n满分,10,10,10,10\n张三,9,9,8,6\n李四,8,8,7,5\n王五,7,7,6,4\n赵六,4,4,5,3\n钱七,3,3,4,2\n孙八,2,2,3,1',
    {
      '处理': function (s) {
        var m = parseMatrix(s, { minStudents: 2 });
        var groups = scoreGroups(m.students);
        var items = m.questions.map(function (q, j) {
          var avg = mean(m.students.map(function (st) { return st.scores[j]; }));
          var p = avg / q.full, info = discriminationFor(groups, j, q.full), d = info.d;
          var priority, advice;
          if (p < 0.6 - 1e-12) { priority = 1; advice = '重点讲评'; }
          else if (p >= 0.85 - 1e-12 && d < 0.2 - 1e-12) { priority = 4; advice = '可略讲或删减'; }
          else if (d >= 0.3 - 1e-12) { priority = 3; advice = '巩固训练'; }
          else { priority = 2; advice = '课堂讲评'; }
          return { q: q, p: p, d: d, priority: priority, advice: advice, index: j };
        });
        items.sort(function (a, b) { return a.priority - b.priority || b.d - a.d || a.index - b.index; });
        var out = [['优先级', '题名', '满分', '得分率', '区分度', '建议']];
        items.forEach(function (it) { out.push([String(it.priority), it.q.label, fmt(it.q.full), percentText(it.p), it.d.toFixed(3), it.advice]); });
        return '题目讲评分类（共 ' + m.students.length + ' 名学生，高分组 ' + groups.high.length + ' 人、低分组 ' + groups.low.length + ' 人；优先级 1–4 从高到低）：\n' + toCsv(out)
          + '\n规则：得分率<60% 重点讲评；得分率≥85% 且区分度<0.20 可略讲或删减；区分度≥0.30 巩固训练；其余课堂讲评。';
      }
    });

  add('grading-tutor-pair', 'office', '结对帮扶配对',
    '输入 CSV 表头「姓名,成绩」，其后每行一名学生（至少 2 人、成绩 0–1000、不重名）。按成绩从高到低排序，第 1 名与最后 1 名结对、第 2 名与倒数第 2 名结对，依次配对；人数为奇数时中间成绩的学生不配对。输出各组名单、分差、平均分差及未配对说明。',
    '姓名,成绩\n张三,92\n李四,85\n王五,73\n赵六,61\n钱七,48',
    {
      '处理': function (s) {
        var list = parseScoreList(s);
        if (list.length < 2) fail('至少需要 2 名学生才能结对');
        var sorted = list.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var pairCount = Math.floor(sorted.length / 2), lines = ['结对帮扶安排（共 ' + sorted.length + ' 人，' + pairCount + ' 组）：'], gapSum = 0;
        for (var i = 0; i < pairCount; i++) {
          var hi = sorted[i], lo = sorted[sorted.length - 1 - i], gap = hi.score - lo.score;
          gapSum += gap;
          lines.push('第 ' + (i + 1) + ' 组：' + hi.name + '（' + fmt(hi.score) + '）— ' + lo.name + '（' + fmt(lo.score) + '），分差 ' + fmt(gap) + ' 分');
        }
        if (sorted.length % 2 === 1) {
          var mid = sorted[pairCount];
          lines.push('未配对（居中）：' + mid.name + '（' + fmt(mid.score) + ' 分）');
        } else lines.push('未配对：无（人数为偶数）');
        lines.push('配对平均分差：' + (gapSum / pairCount).toFixed(2) + ' 分。');
        return lines.join('\n');
      }
    });

  add('grading-rubric', 'office', '评分细则整理',
    '首行填「题号,满分」（题号非空，满分 0–1000 的正数）；其后每行一个评分点「得分点,分值」（得分点非空，分值为正数，用英文逗号分隔，得分点内如有逗号请用双引号包裹）。各得分点分值之和必须等于满分，输出规范编号的评分细则文本。',
    '第3题（解答题）,10\n写出公式,3\n代入数据正确,4\n计算结果正确,3',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var cfg = parseCsv(parts.config[0])[0].map(trimCell);
        if (cfg.length !== 2) fail('首行应填「题号,满分」2 项');
        if (!cfg[0]) fail('题号不能为空');
        var full = num(cfg[1], '满分', { gt: 0, max: 1000 });
        var rows = parseCsv(parts.body).map(function (r) { return r.map(trimCell); });
        if (!rows.length) fail('至少需要一个评分点');
        if (rows.length > 200) fail('评分点不能超过 200 个');
        var sum = 0, lines = ['【评分细则】' + cfg[0] + '（满分 ' + fmt(full) + ' 分）'];
        rows.forEach(function (r, i) {
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 个评分点应有 2 列（得分点,分值）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 个评分点名称不能为空');
          var score = num(r[1], '第 ' + (i + 1) + ' 个评分点分值', { gt: 0, max: 1000 });
          sum += score;
          lines.push((i + 1) + '. ' + r[0] + '（' + fmt(score) + ' 分）');
        });
        if (Math.abs(sum - full) > 1e-6) fail('各得分点分值合计为 ' + fmt(sum) + ' 分，与满分 ' + fmt(full) + ' 分不一致');
        lines.push('合计：' + fmt(sum) + ' 分，共 ' + rows.length + ' 个得分点。');
        return lines.join('\n');
      }
    });

  add('grading-honor-roll', 'office', '表彰名单生成',
    '输入 CSV 表头「姓名,本次成绩,上次成绩」，其后每行一名学生（两次成绩均为 0–1000，不重名）。生成两类表彰名单：学习标兵为本次成绩前 3 名（本次相同按上次成绩高者优先，再按名单顺序）；进步之星为进步分（本次−上次）为正的前 3 名（按进步分从高到低）；不足 3 人时全部列出。',
    '姓名,本次成绩,上次成绩\n张三,95,90\n李四,82,70\n王五,88,90\n赵六,76,60\n钱七,90,90',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '本次成绩', '上次成绩']);
        if (rows.length < 2) fail('至少需要一名学生');
        if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
        var list = [], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,本次成绩,上次成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var cur = num(r[1], '第 ' + (i + 1) + ' 行本次成绩', { min: 0, max: 1000 });
          var prev = num(r[2], '第 ' + (i + 1) + ' 行上次成绩', { min: 0, max: 1000 });
          list.push({ name: r[0], cur: cur, prev: prev, delta: cur - prev, index: i });
        }
        var top = list.slice().sort(function (a, b) { return b.cur - a.cur || b.prev - a.prev || a.index - b.index; }).slice(0, 3);
        var imp = list.filter(function (st) { return st.delta > 1e-9; })
          .sort(function (a, b) { return b.delta - a.delta || b.cur - a.cur || a.index - b.index; }).slice(0, 3);
        var lines = ['【学习标兵（本次成绩前 ' + top.length + ' 名）】'];
        top.forEach(function (st, i) { lines.push((i + 1) + '. ' + st.name + '：' + fmt(st.cur) + ' 分'); });
        lines.push('【进步之星（进步分前 ' + imp.length + ' 名）】');
        if (!imp.length) lines.push('暂无进步学生。');
        else imp.forEach(function (st, i) { lines.push((i + 1) + '. ' + st.name + '：进步 ' + fmt(st.delta) + ' 分（' + fmt(st.prev) + ' → ' + fmt(st.cur) + '）'); });
        return lines.join('\n');
      }
    });

  add('grading-homework-feedback', 'office', '作业完成反馈',
    '输入 CSV 表头「姓名,应交次数,实交次数」，其后每行一名学生（均为非负整数，应交次数>0 且实交不超过应交，不重名）。计算缺交次数与完成率，并给出反馈：100% 按时完成表现优秀；≥90% 基本按时偶有缺交请及时补交；≥75% 缺交较多请督促补交；<75% 缺交严重需重点关注。按完成率从低到高输出并附汇总。',
    '姓名,应交次数,实交次数\n张三,10,10\n李四,10,9\n王五,10,8\n赵六,10,6',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '应交次数', '实交次数']);
        if (rows.length < 2) fail('至少需要一名学生');
        if (rows.length - 1 > 5000) fail('学生人数不能超过 5000 人');
        var names = new Set(), list = [];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,应交次数,实交次数）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var due = integer(r[1], '第 ' + (i + 1) + ' 行应交次数', 0, 10000);
          if (due === 0) fail('第 ' + (i + 1) + ' 行应交次数必须大于 0');
          var done = integer(r[2], '第 ' + (i + 1) + ' 行实交次数', 0, 10000);
          if (done > due) fail('第 ' + (i + 1) + ' 行实交次数不能超过应交次数');
          var rate = done / due;
          var fb = rate >= 1 - 1e-12 ? '按时完成，表现优秀' : rate >= 0.9 - 1e-12 ? '基本按时，偶有缺交，请及时补交' : rate >= 0.75 - 1e-12 ? '缺交较多，请督促补交' : '缺交严重，需重点关注';
          list.push({ name: r[0], due: due, done: done, missing: due - done, rate: rate, fb: fb, index: i });
        }
        list.sort(function (a, b) { return a.rate - b.rate || a.index - b.index; });
        var out = [['姓名', '应交次数', '实交次数', '缺交次数', '完成率', '反馈']];
        list.forEach(function (x) { out.push([x.name, String(x.due), String(x.done), String(x.missing), percentText(x.rate), x.fb]); });
        var full = list.filter(function (x) { return x.missing === 0; }).length;
        var warn = list.filter(function (x) { return x.rate < 0.75 - 1e-12; }).length;
        return '作业完成反馈（按完成率从低到高）：\n' + toCsv(out) + '\n汇总：共 ' + list.length + ' 人，全部按时 ' + full + ' 人，需重点关注（完成率低于 75%）' + warn + ' 人。';
      }
    });

  add('grading-student-wrongs', 'office', '学生错题清单',
    '得分矩阵格式：首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行一名学生各题得分。逐人把未得满分的题按失分从多到少整理为错题清单，输出总分、总失分、错题数和每题失分；全部满分的学生标注无错题。',
    '姓名,第1题,第2题,第3题\n满分,10,10,20\n张三,10,6,18\n李四,8,9,12\n王五,10,10,20\n赵六,5,4,10',
    {
      '处理': function (s) {
        var m = parseMatrix(s);
        var totalFull = m.questions.reduce(function (a, q) { return a + q.full; }, 0);
        var lines = ['学生错题清单（按未得满分统计，共 ' + m.students.length + ' 人）：'];
        m.students.forEach(function (st) {
          var wrong = [];
          m.questions.forEach(function (q, j) {
            var v = st.scores[j];
            if (v < q.full - 1e-9) wrong.push({ label: q.label, loss: q.full - v, index: j });
          });
          wrong.sort(function (a, b) { return b.loss - a.loss || a.index - b.index; });
          var totalLost = wrong.reduce(function (a, x) { return a + x.loss; }, 0);
          lines.push(st.name + '（总分 ' + fmt(st.total) + '/' + fmt(totalFull) + '，失分 ' + fmt(totalLost) + ' 分，错 ' + wrong.length + ' 题）：'
            + (wrong.length ? wrong.map(function (x) { return x.label + '（失 ' + fmt(x.loss) + ' 分）'; }).join('、') : '无错题（全部满分）'));
        });
        return lines.join('\n');
      }
    });

  add('grading-review-plan', 'office', '试卷讲评时间分配',
    '首行填讲评总时长（1–600 的整数分钟）；其后为得分矩阵（首行「姓名,题名1,题名2…」，次行「满分,分值1,分值2…」，其后每行学生得分）。按各题总失分占全班总失分的比例分配讲评时间，以 0.5 分钟为最小单位用最大余数法确保合计恰好等于总时长，按失分从高到低输出；全班满分时返回无需讲评说明。',
    '20\n姓名,第1题,第2题,第3题,第4题\n满分,10,10,10,20\n张三,9,6,8,18\n李四,8,5,7,15\n王五,10,7,6,12\n赵六,7,4,9,16',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var minutes = integer(parts.config[0], '讲评总时长', 1, 600);
        var m = parseMatrix(parts.body), n = m.students.length;
        var items = m.questions.map(function (q, j) {
          var sum = m.students.reduce(function (a, st) { return a + st.scores[j]; }, 0);
          var lost = q.full * n - sum;
          if (Math.abs(lost) < 1e-12) lost = 0;
          return { label: q.label, lost: lost, index: j };
        });
        var totalLost = items.reduce(function (a, x) { return a + x.lost; }, 0);
        if (totalLost <= 1e-9) return '全班各题均为满分，无需安排讲评（共 ' + n + ' 名学生）。';
        var units = minutes * 2, alloc = [], used = 0;
        items.forEach(function (it) {
          var raw = it.lost / totalLost * units;
          var base = Math.floor(raw + 1e-12);
          alloc.push(base);
          used += base;
          it.rem = raw - base;
        });
        var remaining = units - used;
        var order = items.map(function (it, i) { return i; }).sort(function (a, b) { return items[b].rem - items[a].rem || items[a].index - items[b].index; });
        for (var k = 0; k < remaining; k++) alloc[order[k % order.length]]++;
        items.forEach(function (it, i) { it.minutes = alloc[i] / 2; it.share = it.lost / totalLost; });
        items.sort(function (a, b) { return b.lost - a.lost || a.index - b.index; });
        var out = [['题名', '总失分', '失分占比', '建议时长(分钟)']];
        items.forEach(function (it) { out.push([it.label, fmt(it.lost), percentText(it.share), it.minutes.toFixed(1)]); });
        return '试卷讲评时间分配（总时长 ' + minutes + ' 分钟，共 ' + n + ' 名学生，全班总失分 ' + fmt(totalLost) + ' 分）：\n' + toCsv(out)
          + '\n合计建议时长：' + minutes + ' 分钟（按失分比例分配，最小单位 0.5 分钟）。';
      }
    });

  add('grading-score-cards', 'office', '学生成绩反馈卡',
    '首行填「考试名称,满分,及格线,优秀线」（名称不含逗号，0<及格线<优秀线≤满分）；其后为 CSV 表头「姓名,成绩」，每行一名学生（0 到满分）。为每人生成一张成绩反馈卡，含成绩、等级（优秀/良好/待提升）、并列名次、提升空间和寄语。',
    '期中考试,100,60,85\n姓名,成绩\n张三,92\n李四,78\n王五,92\n赵六,55',
    {
      '处理': function (s) {
        var parts = splitConfig(s, 1);
        var cfg = parts.config[0].split(/[,，]/).map(trimCell);
        if (cfg.length !== 4) fail('首行应填「考试名称,满分,及格线,优秀线」4 项（名称不能含逗号）');
        if (!cfg[0]) fail('考试名称不能为空');
        var full = num(cfg[1], '满分', { gt: 0, max: 1000 });
        var passLine = num(cfg[2], '及格线', { gt: 0, max: 1000 });
        var excellentLine = num(cfg[3], '优秀线', { gt: 0, max: 1000 });
        if (!(passLine < excellentLine)) fail('及格线必须小于优秀线');
        if (excellentLine > full) fail('优秀线不能超过满分');
        var list = parseScoreList(parts.body, full);
        var sorted = list.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var info = new Map();
        for (var i = 0; i < sorted.length;) {
          var j = i + 1;
          while (j < sorted.length && Math.abs(sorted[j].score - sorted[i].score) <= 1e-9) j++;
          for (var k = i; k < j; k++) info.set(sorted[k].index, { rank: i + 1, ties: j - i });
          i = j;
        }
        var cards = list.map(function (st) {
          var rankInfo = info.get(st.index);
          var level = st.score >= excellentLine - 1e-9 ? '优秀' : st.score >= passLine - 1e-9 ? '良好' : '待提升';
          var room = level === '优秀' ? '距满分 ' + fmt(full - st.score) + ' 分'
            : level === '良好' ? '距优秀线 ' + fmt(excellentLine - st.score) + ' 分'
              : '距及格线 ' + fmt(passLine - st.score) + ' 分';
          var msg = level === '优秀' ? '表现优秀，继续保持并挑战更高目标！'
            : level === '良好' ? '已达到及格线，仍有提升空间，请巩固薄弱环节。'
              : '暂未达到及格线，请及时查漏补缺，主动向老师请教。';
          return '【成绩反馈卡】' + cfg[0] + '\n'
            + '姓名：' + st.name + '\n'
            + '成绩：' + fmt(st.score) + ' 分（满分 ' + fmt(full) + '）\n'
            + '等级：' + level + '（优秀线 ' + fmt(excellentLine) + '，及格线 ' + fmt(passLine) + '）\n'
            + '名次：' + (rankInfo.ties > 1 ? '并列' : '') + '第 ' + rankInfo.rank + ' 名（共 ' + list.length + ' 人）\n'
            + '提升空间：' + room + '\n'
            + '寄语：' + msg;
        });
        return cards.join('\n\n');
      }
    });

  add('grading-class-trend', 'office', '班级历次成绩趋势',
    '输入 CSV 表头「考试,平均分,及格率」，其后按时间顺序每行一次考试（至少 2 次；考试名不重复；平均分 0–1000；及格率填 0–100 的数值，可带 %）。逐次计算平均分变化、及格率变化（百分点）与趋势（上升/下降/持平），并给出整体趋势及最高、最低平均分。',
    '考试,平均分,及格率\n第一次月考,72.5,68%\n期中考试,75.8,74%\n第二次月考,74.2,71.5%',
    {
      '处理': function (s) {
        var rows = readTable(s, ['考试', '平均分', '及格率']);
        if (rows.length < 3) fail('至少需要 2 次考试记录才能分析趋势');
        if (rows.length - 1 > 500) fail('考试次数不能超过 500 次');
        var list = [], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（考试,平均分,及格率）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行考试名称不能为空');
          if (names.has(r[0])) fail('考试名称重复：' + r[0]);
          names.add(r[0]);
          var avg = num(r[1], '第 ' + (i + 1) + ' 行平均分', { min: 0, max: 1000 });
          var rate = parseRateToken(r[2], '第 ' + (i + 1) + ' 行及格率');
          list.push({ exam: r[0], avg: avg, rate: rate, index: i });
        }
        var out = [['考试', '平均分', '平均分变化', '及格率', '及格率变化(百分点)', '趋势']];
        var prevAvg = null, prevRate = null;
        list.forEach(function (it) {
          var avgChg = prevAvg == null ? '—' : signed(it.avg - prevAvg, 2);
          var rateChg = prevRate == null ? '—' : signed(it.rate - prevRate, 2);
          var trend = prevAvg == null ? '—' : it.avg - prevAvg > 1e-9 ? '上升' : it.avg - prevAvg < -1e-9 ? '下降' : '持平';
          out.push([it.exam, it.avg.toFixed(2), avgChg, it.rate.toFixed(2) + '%', rateChg, trend]);
          prevAvg = it.avg; prevRate = it.rate;
        });
        var first = list[0], last = list[list.length - 1];
        var overall = last.avg - first.avg > 1e-9 ? '上升' : last.avg - first.avg < -1e-9 ? '下降' : '持平';
        var maxIt = list[0], minIt = list[0];
        list.forEach(function (it) { if (it.avg > maxIt.avg) maxIt = it; if (it.avg < minIt.avg) minIt = it; });
        return '班级历次成绩趋势（共 ' + list.length + ' 次考试）：\n' + toCsv(out)
          + '\n整体趋势：' + overall + '（平均分累计变化 ' + signed(last.avg - first.avg, 2) + ' 分，及格率累计变化 ' + signed(last.rate - first.rate, 2) + ' 个百分点）；最高平均分：' + maxIt.avg.toFixed(2) + '（' + maxIt.exam + '），最低平均分：' + minIt.avg.toFixed(2) + '（' + minIt.exam + '）。';
      }
    });

  /* ==================== Node 自测 ==================== */

  function selfTest() {
    if (collected.length !== 40) {
      console.error('自测失败：工具数量应为 40，实际为 ' + collected.length);
      process.exitCode = 1;
      return;
    }
    var passed = 0, failed = 0;
    function ok(cond, msg) {
      if (cond) passed++;
      else { failed++; console.error('失败：' + msg); }
    }
    var ids = new Set(), names = new Set(), byId = {};
    collected.forEach(function (t) {
      ok(/^grading-[a-z0-9-]+$/.test(t.id), '编号不合规：' + t.id);
      ok(t.cat === 'office', '分类应为 office：' + t.id);
      ok(typeof t.name === 'string' && t.name.length > 0, '缺少中文名：' + t.id);
      ok(typeof t.desc === 'string' && /[（(]|首行|表头|输入|粘贴|每行/.test(t.desc), '说明缺少格式：' + t.id);
      ok(typeof t.sample === 'string' && t.sample.length > 0, '缺少示例：' + t.id);
      ok(t.actions && Object.keys(t.actions).length === 1 && typeof t.actions['处理'] === 'function', '动作应只有「处理」：' + t.id);
      ok(!ids.has(t.id), '编号重复：' + t.id);
      ok(!names.has(t.name), '名称重复：' + t.name);
      ids.add(t.id); names.add(t.name); byId[t.id] = t;
      try {
        var out = t.actions['处理'](t.sample);
        ok(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out), '示例输出异常：' + t.id + ' => ' + out);
      } catch (e) {
        failed++;
        console.error('失败：示例执行出错 ' + t.id + '：' + (e && e.message));
      }
    });
    function throws(id, input, pattern) {
      try {
        byId[id].actions['处理'](input);
        failed++; console.error('失败：应报错但通过 ' + id + ' => ' + JSON.stringify(input));
      } catch (e) {
        if (e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message))) passed++;
        else { failed++; console.error('失败：错误信息不符合预期 ' + id + ' => ' + (e && e.message)); }
      }
    }
    function run(id, input) { return byId[id].actions['处理'](input); }
    function match(actual, re, msg) {
      if (re.test(actual)) passed++;
      else { failed++; console.error('失败：' + msg + '，输出 ' + JSON.stringify(actual) + ' 不匹配 ' + re); }
    }
    function equal(actual, expected, msg) {
      if (actual === expected) passed++;
      else { failed++; console.error('失败：' + msg + '，期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)); }
    }

    /* 每个工具至少一个非法输入边界，全部要求中文报错 */
    throws('grading-paper-validate', '姓名,第1题\n满分,0\n张三,1', /满分必须大于 0/);
    throws('grading-paper-validate', '姓名,第1题\n满分,10', /至少需要一名学生/);
    throws('grading-total-audit', '姓名,第1题,总分\n满分,10,11\n张三,10,10', /各题满分之和/);
    throws('grading-total-audit', '姓名,第1题,总分\n满分,10,10\n张三,11,11', /不能大于 10/);
    throws('grading-item-stats', '姓名,第1题\n满分,10\n张三,11', /不能超过该题满分/);
    throws('grading-item-stats', '姓名,第1题\n满分,10\n张三,-1', /不能为负数/);
    throws('grading-item-difficulty', '姓名,第1题\n满分,10\n张三,', /得分不能为空/);
    throws('grading-item-difficulty', '姓名,第1题\n满分,10\n张三,abc', /不是有效数字/);
    throws('grading-item-discrimination', '姓名,第1题\n满分,10\n张三,10', /至少需要 2 名学生/);
    throws('grading-item-discrimination', '姓名,第1题,第1题\n满分,10,10\n张三,5,5\n李四,4,4', /题名不能重复/);
    throws('grading-item-total-corr', '姓名,第1题\n满分,10\n张三,10\n李四,10', /总分完全相同/);
    throws('grading-item-total-corr', '姓名,第1题\n满分,10\n张三,10', /至少需要 2 名学生/);
    throws('grading-item-zero-full', '姓名,第1题\n满分,10\n张三,99', /不能超过该题满分/);
    throws('grading-item-zero-full', '姓名,第1题\n满分,10\n张三,5\n张三,6', /姓名重复/);
    throws('grading-item-bands', '姓名,第1题\n满分,10\n张三,abc', /不是有效数字/);
    throws('grading-item-bands', '姓名\n满分\n张三', /至少需要一道题/);
    throws('grading-item-corr-matrix', '姓名,第1题\n满分,10\n张三,5\n李四,6', /至少需要 2 道题/);
    throws('grading-item-corr-matrix', '姓名,第1题,第2题\n满分,10,10\n张三,5,6', /至少需要 2 名学生/);
    throws('grading-section-summary', '一、选择=第9题\n姓名,第1题\n满分,10\n张三,5', /不存在的题名/);
    throws('grading-section-summary', '一、选择=第1题\n姓名,第1题,第2题\n满分,10,10\n张三,5,5', /未归入任何大题/);
    throws('grading-item-missing', '姓名,第1题\n满分,10\n张三,abc', /不是有效数字/);
    throws('grading-item-missing', '姓名,第1题\n满分,10', /至少需要 1 名学生/);
    throws('grading-paper-levels', '姓名,第1题\n满分,10\n张三,11', /不能超过该题满分/);
    throws('grading-paper-levels', '姓名,第1题\n满分,0\n张三,0', /必须大于 0/);
    throws('grading-choice-dist', 'A,Z\n张三,A,B', /单个字母/);
    throws('grading-choice-dist', 'A,B\n张三,A,I', /单个字母或 \?/);
    throws('grading-choice-score', 'A,B\n3\n张三,A,B', /数量应与正确答案题数一致/);
    throws('grading-choice-score', 'A,B\n3,4\n张三,A,X', /单个字母或 \?/);
    throws('grading-rater-gap', '-1\n学号,题名,评分1,评分2\n1,第1题,8,9', /不能小于 0/);
    throws('grading-rater-gap', '2\n学号,题名,评分1,评分2\n1,第1题,8,9\n1,第1题,7,8', /重复/);
    throws('grading-item-loss-rank', '姓名,第1题\n满分,10\n张三,11', /不能超过该题满分/);
    throws('grading-item-loss-rank', '姓名,第1题\n满分,10', /至少需要 1 名学生/);

    throws('grading-rank-list', '姓名,成绩\n张三,abc', /不是有效数字/);
    throws('grading-rank-list', '姓名,成绩\n张三,90\n张三,80', /姓名重复/);
    throws('grading-band-levels', '0\n姓名,成绩\n张三,0', /必须大于 0/);
    throws('grading-band-levels', '100\n姓名,成绩\n张三,101', /不能超过满分/);
    throws('grading-score-hist', '95\n姓名,成绩\n张三,90', /10 的倍数/);
    throws('grading-score-hist', '100\n姓名,成绩\n张三,-1', /不能为负数/);
    throws('grading-pass-gap', '100,110\n姓名,成绩\n张三,90', /及格线不能大于满分/);
    throws('grading-pass-gap', '100,60\n姓名,成绩\n张三,120', /不能超过满分/);
    throws('grading-above-mean', '姓名,成绩\n张三', /应有 2 列/);
    throws('grading-above-mean', '姓名,成绩\n张三,1001', /不能大于 1000/);
    throws('grading-progress', '姓名,上次成绩\n张三,80', /首行表头/);
    throws('grading-progress', '姓名,上次成绩,本次成绩\n张三,80,-1', /不能小于 0|不能为负数/);
    throws('grading-subject-balance', '姓名,语文\n张三,90', /至少需要 2 个科目/);
    throws('grading-subject-balance', '姓名,语文,数学\n张三,90', /应有 3 列/);
    throws('grading-tscore', '100\n姓名,成绩\n张三,90\n李四,90', /全部成绩相同/);
    throws('grading-tscore', '100\n姓名,成绩\n张三,101', /不能超过满分/);
    throws('grading-quota-line', '3\n姓名,成绩\n张三,90\n李四,80', /计划名额不能超过参考人数/);
    throws('grading-quota-line', '0\n姓名,成绩\n张三,90', /不能小于 1/);
    throws('grading-grade-point', '课程,学分,成绩\n数学,0,90', /必须大于 0/);
    throws('grading-grade-point', '课程,学分,成绩\n数学,2,101', /不能大于 100/);
    throws('grading-borderline', '100,60,-1\n姓名,成绩\n张三,60', /不能小于 0/);
    throws('grading-borderline', '100,60,5\n姓名,成绩\n张三,101', /不能超过满分/);
    throws('grading-class-compare', '60\n班级,姓名,成绩\n一班,张三,90\n一班,张三,80', /重复姓名/);
    throws('grading-class-compare', '60\n班级,姓名,成绩\n一班,张三,abc', /不是有效数字/);

    throws('grading-feedback-lines', '100\n姓名,成绩,上次成绩\n张三,101,90', /不能大于 100/);
    throws('grading-feedback-lines', '100\n姓名,成绩,上次成绩\n张三,90', /应有 3 列/);
    throws('grading-class-report', '100,85,85\n姓名,成绩\n张三,90', /及格线必须小于优秀线/);
    throws('grading-class-report', '100,60,85\n姓名,成绩\n张三,90\n李四,abc', /不是有效数字/);
    throws('grading-error-topics', '1集合\n张三,1', /映射格式/);
    throws('grading-error-topics', '1:集合\n张三,2', /未在映射中/);
    throws('grading-error-topics', '1:集合\n张三,1,1', /错题号「1」重复/);
    throws('grading-teach-triage', '姓名,第1题\n满分,10\n张三,10', /至少需要 2 名学生/);
    throws('grading-teach-triage', '姓名,第1题\n满分,10\n张三,11\n李四,5', /不能超过该题满分/);
    throws('grading-tutor-pair', '姓名,成绩\n张三,90', /至少需要 2 名学生/);
    throws('grading-tutor-pair', '姓名,成绩\n张三,90\n张三,80', /姓名重复/);
    throws('grading-rubric', '第1题,10\n要点一,5\n要点二,4', /不一致/);
    throws('grading-rubric', '第1题,10\n要点一,0', /必须大于 0/);
    throws('grading-honor-roll', '姓名,本次成绩,上次成绩\n张三,90,80\n张三,85,80', /姓名重复/);
    throws('grading-honor-roll', '姓名,本次成绩,上次成绩\n张三,90', /应有 3 列/);
    throws('grading-homework-feedback', '姓名,应交次数,实交次数\n张三,0,0', /应交次数必须大于 0/);
    throws('grading-homework-feedback', '姓名,应交次数,实交次数\n张三,5,6', /不能超过应交次数/);
    throws('grading-homework-feedback', '姓名,应交次数,实交次数\n张三,5,4.5', /必须是整数/);
    throws('grading-student-wrongs', '姓名,第1题\n满分,10\n张三,abc', /不是有效数字/);
    throws('grading-student-wrongs', '姓名,第1题\n满分,10', /至少需要 1 名学生/);
    throws('grading-review-plan', '0\n姓名,第1题\n满分,10\n张三,5', /不能小于 1/);
    throws('grading-review-plan', '10\n姓名,第1题\n满分,10\n张三,11', /不能超过该题满分/);
    throws('grading-score-cards', '期中,100,90,85\n姓名,成绩\n张三,95', /及格线必须小于优秀线/);
    throws('grading-score-cards', '期中,100,60,85\n姓名,成绩\n张三,101', /不能超过满分/);
    throws('grading-class-trend', '考试,平均分,及格率\n第一次,80,70%', /至少需要 2 次考试/);
    throws('grading-class-trend', '考试,平均分,及格率\n第一次,80,70%\n第二次,80,120%', /不能大于 100/);
    throws('grading-class-trend', '考试,平均分,及格率\n第一次,80,70%\n第一次,82,72%', /考试名称重复/);

    /* 关键边界与精确输出抽检 */
    var val = run('grading-paper-validate', '姓名,第1题,第2题\n满分,10,10\n张三,8,9\n李四,6,11\n王五,,7');
    match(val, /异常 2 项/, '登分表校验异常计数');
    match(run('grading-total-audit', '姓名,第1题,第2题,总分\n满分,10,10,20\n张三,8,9,17'), /全部一致/, '合分复核通过');
    match(run('grading-total-audit', '姓名,第1题,第2题,总分\n满分,10,10,20\n张三,8,9,19'), /不一致 1 人/, '合分复核不一致');
    match(run('grading-item-stats', '姓名,第1题\n满分,10\n张三,10\n李四,0'), /第1题,10,5\.00,10\.00,0\.00,5\.00,10\.00/, '逐题均分');
    match(run('grading-item-difficulty', '姓名,第1题\n满分,10\n张三,9\n李四,8'), /容易/, '难度等级容易');
    match(run('grading-item-difficulty', '姓名,第1题\n满分,10\n张三,1\n李四,2'), /偏难|难/, '难度等级偏难');
    match(run('grading-item-discrimination', '姓名,第1题\n满分,10\n张三,10\n李四,0'), /1\.000/, '区分度极值');
    match(run('grading-item-total-corr', '姓名,第1题,第2题\n满分,10,10\n张三,10,10\n李四,10,8'), /—（无差异）/, '无差异题总相关');
    match(run('grading-item-zero-full', '姓名,第1题\n满分,10\n张三,0\n李四,10'), /50\.00%.*50\.00%/, '零分满分比例');
    var bands = run('grading-item-bands', '姓名,第1题,第2题,第3题\n满分,10,10,10\n张三,0,8,9\n李四,6,10,10');
    match(bands, /第1题,1,0,1,0,0/, '得分段边界 60%');
    match(bands, /第2题,0,0,0,1,1/, '得分段边界 80%');
    match(bands, /第3题,0,0,0,0,2/, '得分段边界 90%');
    match(run('grading-item-corr-matrix', '姓名,第1题,第2题\n满分,10,10\n张三,10,10\n李四,10,8'), /—/, '相关矩阵无差异');
    match(run('grading-section-summary', '一、选择=第1题+第2题\n姓名,第1题,第2题\n满分,10,10\n张三,10,8\n李四,6,8'), /一、选择,2,20,16\.00,80\.00%/, '大题汇总');
    match(run('grading-item-missing', '姓名,第1题,第2题\n满分,10,10\n张三,10,10'), /无缺项/, '缺项排查无缺项');
    match(run('grading-paper-levels', '姓名,第1题\n满分,10\n张三,9\n李四,9'), /容易,1,10,100\.00%/, '试卷难度结构');
    var dist = run('grading-choice-dist', 'A,B\n张三,a,B\n李四,A,?\n王五,C,b');
    match(dist, /第1题,A,2,66\.67%,0,2,0,1,0/, '选项分布第一题');
    match(dist, /第2题,B,2,66\.67%,1,0,2,0,0/, '选项分布第二题');
    var cs = run('grading-choice-score', 'A,B\n3,4\n张三,A,B\n李四,A,?\n王五,C,B');
    match(cs, /张三,7,7,2,0,0,无/, '选择题判分全对');
    match(cs, /李四,3,7,1,0,1,无/, '选择题判分未答');
    match(cs, /王五,4,7,1,1,0,第1题/, '选择题判分错题');
    match(run('grading-rater-gap', '2\n学号,题名,评分1,评分2\n1,第1题,8,8\n2,第2题,7,9'), /分差超过阈值 2 分的 0 条/, '双评阈值等于分差不仲裁');
    match(run('grading-item-loss-rank', '姓名,第1题,第2题\n满分,10,10\n张三,10,10'), /全卷满分/, '失分排行全卷满分');
    match(run('grading-item-loss-rank', '姓名,第1题,第2题\n满分,10,10\n张三,10,4\n李四,8,4'), /第2题,10,12|第2题,10,12\.00/, '失分排行总失分');

    match(run('grading-rank-list', '姓名,成绩\n甲,100\n乙,90\n丙,90\n丁,80'), /1,甲,100\n2,乙,90\n2,丙,90\n4,丁,80/, '并列排名顺延');
    match(run('grading-band-levels', '100\n姓名,成绩\n甲,90\n乙,89.99\n丙,60\n丁,59.99'), /甲,90,90\.00%,A[\s\S]*乙,89\.99,89\.99%,B[\s\S]*丙,60,60\.00%,D[\s\S]*丁,59\.99,59\.99%,E/, '五级等级边界');
    match(run('grading-score-hist', '100\n姓名,成绩\n甲,100\n乙,99.99\n丙,0\n丁,9.99\n戊,10'), /0≤分<10,2,[\s\S]*90≤分≤100,2,/, '十分段边界');
    match(run('grading-pass-gap', '100,60\n姓名,成绩\n甲,60\n乙,59\n丙,50'), /及格 1 人（及格率 33\.33%），不及格 2 人[\s\S]*乙,59,1[\s\S]*丙,50,10/, '及格线边界');
    match(run('grading-pass-gap', '100,60\n姓名,成绩\n甲,60\n乙,90'), /全部及格/, '全部及格');
    match(run('grading-above-mean', '姓名,成绩\n甲,90\n乙,80\n丙,70'), /平均分：80\.00 分[\s\S]*甲,90,\+10\.00,高于均分[\s\S]*乙,80,0\.00,等于均分[\s\S]*丙,70,-10\.00,低于均分/, '均分上下清单');
    match(run('grading-progress', '姓名,上次成绩,本次成绩\n甲,80,90\n乙,80,80\n丙,80,70'), /进步 1 人，持平 1 人，退步 1 人；班级均分变化 0\.00 分/, '进退步统计');
    match(run('grading-subject-balance', '姓名,语文,数学\n甲,90,70\n乙,80,80'), /甲,160,80\.00,语文 90,数学 70,20,10\.00,明显偏科|甲,160,80\.00,语文 90,数学 70,20,10\.00,轻度偏科/, '学科均衡边界');
    match(run('grading-subject-balance', '姓名,语文,数学\n甲,80,80'), /甲,160,80\.00,语文 80,语文 80,0,0\.00,均衡/, '学科均衡全等');
    match(run('grading-tscore', '100\n姓名,成绩\n甲,90\n乙,80\n丙,70'), /甲,90,80\.00,8\.16,62\.25/, 'T 分换算');
    match(run('grading-quota-line', '3\n姓名,成绩\n甲,95\n乙,90\n丙,88\n丁,88\n戊,80'), /实际入选 4 人（压线并列 2 人）[\s\S]*3,丙,88,是\n3,丁,88,是\n5,戊,80,否/, '名额划线并列入选');
    match(run('grading-quota-line', '1\n姓名,成绩\n甲,90\n乙,90\n丙,80'), /实际入选 2 人/, '名额 1 并列全入选');
    match(run('grading-grade-point', '课程,学分,成绩\n甲,2,90\n乙,3,89.99\n丙,1,60\n丁,1,59.99\n戊,2,100'), /甲,2,90,4\.0[\s\S]*乙,3,89\.99,3\.7[\s\S]*丙,1,60,1\.0[\s\S]*丁,1,59\.99,0\.0[\s\S]*戊,2,100,4\.0/, '绩点映射边界');
    match(run('grading-grade-point', '课程,学分,成绩\n甲,2,80\n乙,2,90'), /GPA）：3\.50/, 'GPA 加权计算');
    match(run('grading-borderline', '100,60,5\n姓名,成绩\n甲,63\n乙,55\n丙,65\n丁,60\n戊,68'), /临界生 4 人（线上 3 人、线下 1 人）[\s\S]*丁,60,0,已达线[\s\S]*甲,63,\+3,已达线[\s\S]*丙,65,\+5,已达线[\s\S]*乙,55,-5,未达线/, '临界生区间边界');
    match(run('grading-borderline', '100,60,0\n姓名,成绩\n甲,60\n乙,59.9'), /临界生 1 人（线上 1 人、线下 0 人）/, '临界分差为 0');
    match(run('grading-class-compare', '60\n班级,姓名,成绩\n一班,甲,90\n一班,乙,60\n二班,丙,80\n二班,丁,50'), /1,一班,2,75\.00,90,60,2,100\.00%[\s\S]*2,二班,2,65\.00,80,50,1,50\.00%/, '班级对比');

    match(run('grading-feedback-lines', '100\n姓名,成绩,上次成绩\n甲,92,85\n乙,83,88\n丙,72,72\n丁,55,50'), /甲：本次 92 分（优秀），较上次提高 7 分[\s\S]*乙：本次 83 分（良好），较上次下降 5 分[\s\S]*丙：本次 72 分（中等），与上次持平[\s\S]*丁：本次 55 分（待提升）.*还差 5 分/, '个性化评语模板');
    var report = run('grading-class-report', '100,60,85\n姓名,成绩\n甲,95\n乙,85\n丙,60\n丁,59');
    match(report, /及格人数：3 人（及格率 75\.00%）；优秀人数：2 人（优秀率 50\.00%）/, '班级简报及格优秀');
    match(report, /需关注名单（低于及格线 60 分）：丁（59 分）/, '班级简报需关注名单');
    var et = run('grading-error-topics', '1:集合;2:函数;3:函数\n甲,1,2,3\n乙,2');
    match(et, /集合,1,1,50\.00%/, '知识点错误率集合');
    match(et, /函数,2,3,75\.00%/, '知识点错误率函数');
    match(run('grading-error-topics', '1:集合\n甲\n乙'), /集合,1,0,0\.00%/, '知识点零错题');
    var tri = run('grading-teach-triage', '姓名,第1题,第2题,第3题\n满分,10,10,10\n甲,10,9,9\n乙,10,8,8\n丙,10,4,4\n丁,10,2,2');
    match(tri, /重点讲评/, '讲评分类含重点讲评');
    match(tri, /巩固训练/, '讲评分类含巩固训练');
    match(run('grading-teach-triage', '姓名,第1题\n满分,10\n甲,10\n乙,9'), /可略讲或删减/, '讲评分类可略讲');
    match(run('grading-tutor-pair', '姓名,成绩\n甲,90\n乙,80\n丙,70\n丁,60\n戊,50'), /第 1 组：甲（90）— 戊（50）[\s\S]*第 2 组：乙（80）— 丁（60）[\s\S]*未配对（居中）：丙（70 分）/, '结对帮扶奇偶配对');
    match(run('grading-tutor-pair', '姓名,成绩\n甲,90\n乙,70'), /第 1 组：甲（90）— 乙（70），分差 20 分[\s\S]*未配对：无/, '结对帮扶两人');
    match(run('grading-rubric', '第1题,5\n"写出公式,并说明理由",3\n结果正确,2'), /【评分细则】第1题（满分 5 分）[\s\S]*1\. 写出公式,并说明理由（3 分）[\s\S]*合计：5 分，共 2 个得分点/, '评分细则带逗号得分点');
    var honor = run('grading-honor-roll', '姓名,本次成绩,上次成绩\n甲,90,80\n乙,90,70\n丙,85,85\n丁,70,60');
    match(honor, /学习标兵[\s\S]*1\. 甲：90 分\n2\. 乙：90 分\n3\. 丙：85 分/, '表彰名单标兵排序');
    match(honor, /进步之星[\s\S]*1\. 乙：进步 20 分[\s\S]*2\. 甲：进步 10 分[\s\S]*3\. 丁：进步 10 分/, '表彰名单进步之星');
    match(run('grading-honor-roll', '姓名,本次成绩,上次成绩\n甲,80,90'), /暂无进步学生/, '表彰名单无进步');
    var hw = run('grading-homework-feedback', '姓名,应交次数,实交次数\n甲,10,10\n乙,10,9\n丙,10,8\n丁,10,6');
    match(hw, /丁,10,6,4,60\.00%,缺交严重，需重点关注[\s\S]*丙,10,8,2,80\.00%,缺交较多，请督促补交[\s\S]*乙,10,9,1,90\.00%,基本按时，偶有缺交，请及时补交[\s\S]*甲,10,10,0,100\.00%,按时完成，表现优秀/, '作业反馈分档与排序');
    var sw = run('grading-student-wrongs', '姓名,第1题,第2题\n满分,10,20\n甲,10,5\n乙,10,20');
    match(sw, /甲（总分 15\/30，失分 15 分，错 1 题）：第2题（失 15 分）[\s\S]*乙（总分 30\/30，失分 0 分，错 0 题）：无错题（全部满分）/, '学生错题清单');
    var plan = run('grading-review-plan', '10\n姓名,第1题,第2题\n满分,10,10\n甲,10,6\n乙,10,4');
    match(plan, /第2题,10,100\.00%,10\.0[\s\S]*第1题,0,0\.00%,0\.0/, '讲评时间分配全给失分题');
    match(run('grading-review-plan', '10\n姓名,第1题\n满分,10\n甲,10'), /无需安排讲评/, '讲评时间全班满分');
    var plan2 = run('grading-review-plan', '1\n姓名,第1题,第2题,第3题\n满分,10,10,10\n甲,0,10,10\n乙,0,10,10');
    match(plan2, /合计建议时长：1 分钟/, '讲评时间最小总时长');
    var cards = run('grading-score-cards', '期中,100,60,85\n姓名,成绩\n甲,90\n乙,90\n丙,70\n丁,50');
    match(cards, /姓名：甲\n成绩：90 分（满分 100）\n等级：优秀[\s\S]*名次：并列第 1 名（共 4 人）[\s\S]*提升空间：距满分 10 分/, '成绩反馈卡并列第一');
    match(cards, /姓名：丙[\s\S]*等级：良好[\s\S]*名次：第 3 名（共 4 人）[\s\S]*提升空间：距优秀线 15 分/, '成绩反馈卡良好');
    match(cards, /姓名：丁[\s\S]*等级：待提升[\s\S]*提升空间：距及格线 10 分/, '成绩反馈卡待提升');
    var trend = run('grading-class-trend', '考试,平均分,及格率\n第一次,70,60%\n第二次,70,63\n第三次,75,60');
    match(trend, /第二次,70\.00,\+0\.00,63\.00%,\+3\.00,持平|第二次,70\.00,0\.00,63\.00%,\+3\.00,持平/, '班级趋势持平');
    match(trend, /整体趋势：上升（平均分累计变化 \+5\.00 分，及格率累计变化 0\.00 个百分点）/, '班级趋势整体统计');

    if (failed === 0) console.log('grading.js 自测通过：' + passed + ' 项检查（40 个工具示例 + 边界）');
    else { console.error('grading.js 自测失败：' + failed + ' 项失败，' + passed + ' 项通过'); process.exitCode = 1; }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
