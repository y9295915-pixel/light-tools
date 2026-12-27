/* roster.js — 40 个名单整理、抽签、分组座位与考勤工具
 * 纯前端离线文本处理，不访问网络、不操作 DOM。
 * IIFE 内通过全局 add(id, 'office', 中文名, 说明, 示例, {'处理': s => 字符串}) 注册，id 统一使用 roster- 前缀。
 * 直接运行 node roster.js 会执行内置自测（全部示例、边界与错误提示）。
 */
(function (root) {
  'use strict';

  var collected = [];
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions });
  };

  /* ==================== 通用校验与文本工具 ==================== */

  function fail(message) { throw new Error(message); }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字，请检查输入');
    if (Object.is(value, -0)) value = 0;
    if (digits == null) return String(Number(value.toPrecision(12)));
    return value.toFixed(digits);
  }

  function pct(part, total, digits) {
    if (!(total > 0)) fail('总数必须大于 0');
    return (part / total * 100).toFixed(digits == null ? 2 : digits) + '%';
  }

  function signed(value, digits) {
    var text = digits == null ? fmt(value) : value.toFixed(digits);
    return value > 0 ? '+' + text : text;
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

  function parseCsv(source, sep) {
    sep = sep || ',';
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
      } else if (ch === sep) {
        row.push(field); field = ''; closed = false;
      } else if (ch === '\n') {
        if (!(row.length === 0 && field === '' && !closed)) {
          row.push(field);
          rows.push(row);
        }
        row = []; field = ''; closed = false; line++; rowLine = line;
      } else {
        if (closed) fail('第 ' + line + ' 行引号结束后只能出现分隔符或换行');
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

  function bodyLines(body, label, min, max, dupText) {
    if (!body) fail(label + '不能为空');
    var lines = body.split('\n').map(trimCell).filter(function (x) { return x !== ''; });
    if (lines.length < min) fail(label + '至少需要 ' + min + ' 项');
    if (max != null && lines.length > max) fail(label + '不能超过 ' + max + ' 项');
    var seen = new Set();
    for (var i = 0; i < lines.length; i++) {
      if (seen.has(lines[i])) fail(dupText + '：' + lines[i]);
      seen.add(lines[i]);
    }
    return lines;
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

  function validDate(text) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    var d = new Date(text + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
  }

  function parsePersonTable(source) {
    var rows = readTable(source, ['姓名', '学号', '班级']);
    if (rows.length < 2) fail('名单至少需要一行数据');
    if (rows.length - 1 > 5000) fail('名单人数过多，请分批处理（最多 5000 人）');
    var list = [];
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,学号,班级）');
      if (!r[0] || !r[1] || !r[2]) fail('第 ' + (i + 1) + ' 行姓名、学号、班级均不能为空');
      list.push({ name: r[0], id: r[1], cls: r[2], line: i + 1 });
    }
    return list;
  }

  function parseSeed(token, label) {
    var text = trimCell(token);
    label = label || '随机种子';
    if (!/^\d+$/.test(text)) fail(label + '必须是 0 到 4294967295 之间的整数');
    var value = Number(text);
    if (!Number.isSafeInteger(value) || value > 4294967295) fail(label + '必须是 0 到 4294967295 之间的整数');
    return value;
  }

  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(list, rng) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  var STATUSES = ['出勤', '迟到', '早退', '请假', '旷课'];

  function parseAttendance(source, withClass) {
    var rows = parseCsv(source).map(function (r) { return r.map(trimCell); });
    var expected = withClass ? ['日期', '班级', '学号', '姓名', '状态'] : ['日期', '学号', '姓名', '状态'];
    var head = rows[0];
    if (head.length !== expected.length || head.some(function (x, i) { return x !== expected[i]; })) {
      fail('首行表头应为「' + expected.join(',') + '」');
    }
    if (rows.length < 2) fail('考勤记录至少需要一条数据');
    if (rows.length - 1 > 10000) fail('考勤记录过多，请分批处理（最多 10000 条）');
    var list = [], idMap = new Map();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (r.length !== expected.length) fail('第 ' + (i + 1) + ' 行应有 ' + expected.length + ' 列');
      var date = r[0];
      if (!validDate(date)) fail('第 ' + (i + 1) + ' 行日期无效，应为 YYYY-MM-DD：' + (date || '（空）'));
      var rec = { line: i + 1, date: date };
      if (withClass) {
        rec.cls = r[1];
        if (!rec.cls) fail('第 ' + (i + 1) + ' 行班级不能为空');
      }
      var off = withClass ? 1 : 0;
      rec.id = r[off + 1]; rec.name = r[off + 2]; rec.status = r[off + 3];
      if (!rec.id) fail('第 ' + (i + 1) + ' 行学号不能为空');
      if (!rec.name) fail('第 ' + (i + 1) + ' 行姓名不能为空');
      if (STATUSES.indexOf(rec.status) < 0) fail('第 ' + (i + 1) + ' 行状态只能是：出勤、迟到、早退、请假、旷课');
      if (idMap.has(rec.id)) {
        var old = idMap.get(rec.id);
        if (old.name !== rec.name) fail('学号 ' + rec.id + ' 对应了多个姓名，请核对第 ' + (i + 1) + ' 行');
        if (withClass && old.cls !== rec.cls) fail('学号 ' + rec.id + ' 对应了多个班级，请核对第 ' + (i + 1) + ' 行');
      } else idMap.set(rec.id, { name: rec.name, cls: rec.cls });
      list.push(rec);
    }
    return list;
  }

  function emptyCounts() {
    var o = {};
    STATUSES.forEach(function (s) { o[s] = 0; });
    return o;
  }

  function groupAttendance(list) {
    var map = new Map();
    list.forEach(function (r) {
      if (!map.has(r.id)) map.set(r.id, { id: r.id, name: r.name, counts: emptyCounts(), total: 0 });
      var item = map.get(r.id);
      item.counts[r.status]++;
      item.total++;
    });
    return Array.from(map.values()).sort(function (a, b) { return natCmp(a.id, b.id); });
  }

  function presentCount(c) { return c['出勤'] + c['迟到'] + c['早退']; }

  /* ==================== 一、名单整理（10 个） ==================== */

  add('roster-clean', 'office', '名单清洗整理',
    '输入带表头的 CSV 名单（英文逗号分隔，如 姓名,学号,班级）。自动去除首尾空白与全角空格、空行、完全重复行和重复表头，输出清洗后的 CSV 及处理统计。',
    '姓名,学号,班级\n 张三 ,2026001, 高一(1)班\n李四,2026002,高一(1)班\n\n张三,2026001,高一(1)班\n王五,2026003,\u3000高一(2)班',
    {
      '处理': function (s) {
        var raw = String(s == null ? '' : s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        var rawLines = raw.split('\n');
        while (rawLines.length && trimCell(rawLines[rawLines.length - 1]) === '') rawLines.pop();
        var blankLines = rawLines.filter(function (line) { return trimCell(line) === ''; }).length;
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        var width = rows[0].length;
        var header = rows[0];
        if (header.some(function (x) { return !x; })) fail('表头不能有空列名');
        if (new Set(header).size !== header.length) fail('表头列名不能重复');
        if (rows.length < 2) fail('名单至少需要一行数据');
        var seenHeader = new Set([header.join('\u0001')]);
        var seen = new Set(), kept = [], dup = 0, dupHeader = 0;
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== width) fail('第 ' + (i + 1) + ' 行列数与表头不一致（应为 ' + width + ' 列）');
          if (r.every(function (x) { return x === ''; })) continue;
          var key = r.join('\u0001');
          if (seenHeader.has(key)) { dupHeader++; continue; }
          if (seen.has(key)) { dup++; continue; }
          seen.add(key);
          kept.push(r);
        }
        if (!kept.length) fail('清洗后没有有效数据行');
        var out = [header].concat(kept);
        return toCsv(out) + '\n统计：原数据 ' + (rows.length - 1) + ' 行，保留 ' + kept.length + ' 行，去除重复行 ' + dup + ' 行、重复表头 ' + dupHeader + ' 行，忽略空行 ' + blankLines + ' 行。';
      }
    });

  add('roster-validate', 'office', '花名册字段校验',
    '输入 CSV 表头「姓名,学号,班级」，其后每行一人。校验：姓名 2–20 个字符且仅含中英文、空格、点或间隔号；学号 4–20 位字母或数字；班级 1–30 个字符；并检查学号重复。输出问题明细（行号按 CSV 实际行号）。',
    '姓名,学号,班级\n张三,2026001,高一(1)班\n李四,2026,高一(1)班\n王五,2026001,',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '学号', '班级']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        if (rows.length - 1 > 5000) fail('名单人数过多，请分批处理（最多 5000 人）');
        var issues = [], firstSeen = new Map();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,学号,班级）');
          var name = r[0], id = r[1], cls = r[2], list = [];
          if (!name) list.push('姓名不能为空');
          else {
            var nlen = Array.from(name).length;
            if (nlen < 2 || nlen > 20) list.push('姓名长度须为 2–20 个字符');
            if (!/^[\u4e00-\u9fffA-Za-z·.\s\u3000\-]+$/.test(name)) list.push('姓名只能包含中文、英文字母、空格、点或间隔号');
          }
          if (!id) list.push('学号不能为空');
          else if (!/^[A-Za-z0-9]{4,20}$/.test(id)) list.push('学号须为 4–20 位字母或数字');
          if (!cls) list.push('班级不能为空');
          else if (Array.from(cls).length > 30) list.push('班级不能超过 30 个字符');
          if (id) {
            if (firstSeen.has(id)) list.push('学号重复（首次出现于第 ' + firstSeen.get(id) + ' 行）');
            else firstSeen.set(id, i + 1);
          }
          if (list.length) issues.push([String(i + 1), name || '（空）', id || '（空）', cls || '（空）', list.join('；')]);
        }
        if (!issues.length) return '校验通过：共 ' + (rows.length - 1) + ' 人，姓名、学号、班级均合规，且无重复学号。';
        return '校验完成：共 ' + (rows.length - 1) + ' 人，发现 ' + issues.length + ' 行问题：\n' + toCsv([['行号', '姓名', '学号', '班级', '问题']].concat(issues));
      }
    });

  add('roster-same-name', 'office', '重名排查',
    '输入 CSV 表头「姓名,学号,班级」，其后每行一人。按姓名统计出现次数，列出出现两次及以上的同名学生及其学号、班级；无重名时返回通过说明。',
    '姓名,学号,班级\n张伟,2026001,高一(1)班\n李娜,2026002,高一(1)班\n张伟,2026003,高一(2)班\n王芳,2026004,高一(2)班',
    {
      '处理': function (s) {
        var list = parsePersonTable(s), groups = new Map();
        list.forEach(function (p) {
          if (!groups.has(p.name)) groups.set(p.name, []);
          groups.get(p.name).push(p);
        });
        var rows = [];
        groups.forEach(function (arr, name) {
          if (arr.length > 1) arr.forEach(function (p) { rows.push([name, String(arr.length), p.id, p.cls]); });
        });
        if (!rows.length) return '未发现重名：共 ' + list.length + ' 人，' + groups.size + ' 个不同姓名。';
        rows.sort(function (a, b) { return NatCompareNames(a, b); });
        return '发现重名学生 ' + new Set(rows.map(function (r) { return r[0]; })).size + ' 个，共 ' + rows.length + ' 人次：\n'
          + toCsv([['姓名', '同名人数', '学号', '班级']].concat(rows));
      }
    });

  function NatCompareNames(a, b) {
      var c = natCmp(a[0], b[0]);
      if (c) return c;
      c = natCmp(a[2], b[2]);
      return c || natCmp(a[3], b[3]);
  }

  add('roster-missing', 'office', '缺交核对',
    '第一段为应交名单（每行一个姓名，不要表头，不得重名），空一行后第二段为已交名单（每行一个姓名，可重复）。输出缺交、未在应交名单及重复提交情况。',
    '张三\n李四\n王五\n赵六\n\n李四\n张三\n钱七\n李四',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 2) fail('请用空行分隔应交名单与已交名单两段');
        var full = bodyLines(blocks[0], '应交名单', 1, 5000, '应交名单存在重复姓名');
        var handed = blocks[1].split('\n').map(trimCell).filter(function (x) { return x !== ''; });
        if (!handed.length) fail('已交名单不能为空');
        if (handed.length > 10000) fail('已交名单不能超过 10000 项');
        var handedCount = new Map();
        handed.forEach(function (n) { handedCount.set(n, (handedCount.get(n) || 0) + 1); });
        var fullSet = new Set(full);
        var missing = full.filter(function (n) { return !handedCount.has(n); });
        var extra = [];
        handedCount.forEach(function (count, n) { if (!fullSet.has(n)) extra.push(n); });
        var dup = [];
        handedCount.forEach(function (count, n) { if (count > 1) dup.push(n + '（' + count + ' 次）'); });
        return '应交 ' + full.length + ' 人，已交 ' + handed.length + ' 人次，缺交 ' + missing.length + ' 人。\n'
          + '缺交名单：' + (missing.length ? missing.join('、') : '无') + '\n'
          + '未在应交名单：' + (extra.length ? extra.join('、') : '无') + '\n'
          + '重复提交：' + (dup.length ? dup.join('、') : '无');
      }
    });

  add('roster-merge', 'office', '双名单合并查冲突',
    '粘贴两份 CSV 名单，均以「学号,姓名,班级」为表头，中间空一行分隔。按学号合并去重（学号、姓名、班级完全相同视为重复），同一学号信息不一致记为冲突并以第一份为准。',
    '学号,姓名,班级\n2026001,张三,高一(1)班\n2026002,李四,高一(1)班\n\n学号,姓名,班级\n2026001,张三,高一(1)班\n2026002,李四,高一(2)班\n2026003,王五,高一(2)班',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 2) fail('请用空行分隔两份名单');
        var labels = ['第一份', '第二份'];
        var map = new Map(), conflicts = [], total = 0;
        blocks.forEach(function (block, bi) {
          var rows = readTable(block, ['学号', '姓名', '班级']);
          if (rows.length < 2) fail(labels[bi] + '名单至少需要一行数据');
          for (var i = 1; i < rows.length; i++) {
            var r = rows[i];
            if (r.length !== 3) fail(labels[bi] + '第 ' + (i + 1) + ' 行应有 3 列（学号,姓名,班级）');
            if (!r[0] || !r[1] || !r[2]) fail(labels[bi] + '第 ' + (i + 1) + ' 行学号、姓名、班级均不能为空');
            total++;
            if (!map.has(r[0])) map.set(r[0], { name: r[1], cls: r[2], from: labels[bi] });
            else {
              var old = map.get(r[0]);
              if (old.name !== r[1] || old.cls !== r[2]) {
                conflicts.push([r[0], old.from + '：' + old.name + '/' + old.cls, labels[bi] + '：' + r[1] + '/' + r[2]]);
              }
            }
          }
        });
        var merged = Array.from(map.entries()).sort(function (a, b) { return natCmp(a[0], b[0]); })
          .map(function (e) { return [e[0], e[1].name, e[1].cls]; });
        var out = ['合并结果（共 ' + merged.length + ' 人，读入 ' + total + ' 条）：', toCsv([['学号', '姓名', '班级']].concat(merged))];
        if (conflicts.length) {
          conflicts.sort(function (a, b) { return natCmp(a[0], b[0]); });
          out.push('冲突记录（' + conflicts.length + ' 条，以第一份为准）：', toCsv([['学号', '第一份', '第二份']].concat(conflicts)));
        } else out.push('冲突记录：无。');
        return out.join('\n');
      }
    });

  add('roster-class-sort', 'office', '班级学号排序编号',
    '输入 CSV 表头「班级,学号,姓名」，其后每行一人。按班级、学号自然顺序排序（数字按数值比较），并在每个班级内从 1 起重新编号，输出「班级,序号,学号,姓名」CSV。',
    '班级,学号,姓名\n高一(2)班,2026010,赵六\n高一(1)班,2026002,李四\n高一(1)班,2026001,张三\n高一(2)班,2026003,钱七',
    {
      '处理': function (s) {
        var rows = readTable(s, ['班级', '学号', '姓名']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var list = [];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（班级,学号,姓名）');
          if (!r[0] || !r[1] || !r[2]) fail('第 ' + (i + 1) + ' 行班级、学号、姓名均不能为空');
          list.push({ cls: r[0], id: r[1], name: r[2], index: i });
        }
        list.sort(function (a, b) { return natCmp(a.cls, b.cls) || natCmp(a.id, b.id) || a.index - b.index; });
        var count = new Map(), out = [['班级', '序号', '学号', '姓名']];
        list.forEach(function (p) {
          var seq = (count.get(p.cls) || 0) + 1;
          count.set(p.cls, seq);
          out.push([p.cls, String(seq), p.id, p.name]);
        });
        return toCsv(out);
      }
    });

  add('roster-gender', 'office', '性别比例统计',
    '输入 CSV 表头「班级,姓名,性别」，性别只能填「男」或「女」。按班级统计总人数、男女生人数及占比，并给出合计行。',
    '班级,姓名,性别\n高一(1)班,张三,男\n高一(1)班,李娜,女\n高一(2)班,王强,男\n高一(2)班,赵敏,女\n高一(2)班,钱七,男',
    {
      '处理': function (s) {
        var rows = readTable(s, ['班级', '姓名', '性别']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var map = new Map();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（班级,姓名,性别）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行班级和姓名不能为空');
          if (r[2] !== '男' && r[2] !== '女') fail('第 ' + (i + 1) + ' 行性别只能填「男」或「女」：' + (r[2] || '（空）'));
          if (!map.has(r[0])) map.set(r[0], { cls: r[0], total: 0, male: 0, female: 0 });
          var g = map.get(r[0]);
          g.total++;
          if (r[2] === '男') g.male++; else g.female++;
        }
        var groups = Array.from(map.values()).sort(function (a, b) { return natCmp(a.cls, b.cls); });
        var out = [['班级', '总人数', '男生', '女生', '男生占比', '女生占比']];
        var tm = 0, tf = 0;
        groups.forEach(function (g) {
          tm += g.male; tf += g.female;
          out.push([g.cls, String(g.total), String(g.male), String(g.female), pct(g.male, g.total), pct(g.female, g.total)]);
        });
        var tt = tm + tf;
        out.push(['合计', String(tt), String(tm), String(tf), pct(tm, tt), pct(tf, tt)]);
        return toCsv(out);
      }
    });

  add('roster-mask', 'office', '公示名单脱敏',
    '输入 CSV 表头「姓名,学号,班级」。姓名保留首字、其余每个字符替换为 *；学号保留前 2 位和后 2 位、中间替换为等长 *（3–4 位学号仅保留首尾各 1 位）；班级原样保留。输出脱敏后的 CSV。',
    '姓名,学号,班级\n张三,20260012,高一(1)班\n王小明,2026003,高一(2)班\n李四,A2605,高一(2)班',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '学号', '班级']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var out = [['姓名', '学号', '班级']];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 3) fail('第 ' + (i + 1) + ' 行应有 3 列（姓名,学号,班级）');
          if (!r[0] || !r[1] || !r[2]) fail('第 ' + (i + 1) + ' 行姓名、学号、班级均不能为空');
          var nameChars = Array.from(r[0]);
          if (nameChars.length < 2) fail('第 ' + (i + 1) + ' 行姓名至少需要 2 个字符');
          if (!/^[A-Za-z0-9]{3,30}$/.test(r[1])) fail('第 ' + (i + 1) + ' 行学号须为 3–30 位字母或数字');
          var id = r[1];
          var maskedId = id.length >= 5
            ? id.slice(0, 2) + '*'.repeat(id.length - 4) + id.slice(-2)
            : id[0] + '*'.repeat(id.length - 2) + id[id.length - 1];
          out.push([nameChars[0] + '*'.repeat(nameChars.length - 1), maskedId, r[2]]);
        }
        return toCsv(out);
      }
    });

  add('roster-class-roster', 'office', '班级花名册排版',
    '输入 CSV 表头「班级,姓名」，其后每行一人。按班级自然顺序整理成「班级（人数）：姓名、姓名」格式的花名册文本，并统计班级总数与总人数。',
    '班级,姓名\n高一(1)班,张三\n高一(1)班,李四\n高一(2)班,王五\n高一(1)班,赵六',
    {
      '处理': function (s) {
        var rows = readTable(s, ['班级', '姓名']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var map = new Map();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（班级,姓名）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行班级和姓名不能为空');
          if (!map.has(r[0])) map.set(r[0], []);
          map.get(r[0]).push(r[1]);
        }
        var groups = Array.from(map.entries()).sort(function (a, b) { return natCmp(a[0], b[0]); });
        var lines = groups.map(function (e) {
          return e[0] + '（' + e[1].length + ' 人）：' + e[1].join('、');
        });
        lines.push('共 ' + (rows.length - 1) + ' 人，' + groups.length + ' 个班级。');
        return lines.join('\n');
      }
    });

  add('roster-phone', 'office', '联系电话校验',
    '输入 CSV 表头「姓名,联系电话」，其后每行一人。校验号码是否为 11 位手机号（1 开头、第二位 3–9）或带区号座机号（0 开头 3–4 位区号 + 7–8 位号码，可用 - 分隔），并检查重复号码。',
    '姓名,联系电话\n张三,13800138000\n李四,1380013800\n王五,0571-88886666\n赵六,13800138000',
    {
      '处理': function (s) {
        var rows = readTable(s, ['姓名', '联系电话']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var firstPhone = new Map(), issues = [];
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（姓名,联系电话）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行姓名和联系电话不能为空');
          var phone = r[1], list = [];
          var ok = /^1[3-9]\d{9}$/.test(phone) || /^0\d{2,3}-?\d{7,8}$/.test(phone);
          if (!ok) list.push('号码格式无效（应为 11 位手机号或带区号座机号）');
          if (firstPhone.has(phone)) list.push('与第 ' + firstPhone.get(phone) + ' 行号码重复');
          else firstPhone.set(phone, i + 1);
          if (list.length) issues.push([String(i + 1), r[0], phone, list.join('；')]);
        }
        if (!issues.length) return '校验通过：共 ' + (rows.length - 1) + ' 条联系电话，格式全部有效且无重复号码。';
        return '校验完成：共 ' + (rows.length - 1) + ' 条，发现 ' + issues.length + ' 条问题：\n' + toCsv([['行号', '姓名', '联系电话', '问题']].concat(issues));
      }
    });

  /* ==================== 二、抽签（8 个） ==================== */

  add('roster-draw-order', 'office', '随机抽签顺序',
    '首行填随机种子（0–4294967295 的整数），其后每行一个候选人姓名或项目（不重复）。按种子确定性生成完整抽签顺序并编号；相同种子与名单结果可复现。',
    '2026\n张三\n李四\n王五\n赵六',
    {
      '处理': function (s) {
        var parts = splitHead(s), seed = parseSeed(parts.head);
        var names = bodyLines(parts.body, '候选名单', 1, 5000, '候选名单存在重复项');
        var order = shuffled(names, makeRng(seed));
        var lines = order.map(function (n, i) { return (i + 1) + '. ' + n; });
        return '随机种子：' + seed + '；候选 ' + names.length + ' 人\n' + lines.join('\n');
      }
    });

  add('roster-draw-winners', 'office', '定额中签与候补',
    '首行填「随机种子,中签人数[,候补人数]」（候补可省略，默认 0），其后每行一个候选人（不重复）。确定性抽取中签名单和候补顺序，中签与候补人数之和不能超过候选人数。',
    '7,2,1\n张三\n李四\n王五\n赵六\n钱七',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var cfg = parts.head.split(/[,，]/).map(trimCell);
        if (cfg.length < 2 || cfg.length > 3) fail('首行应填「随机种子,中签人数[,候补人数]」');
        var seed = parseSeed(cfg[0]);
        var winCount = integer(cfg[1], '中签人数', 1, 5000);
        var reserveCount = cfg.length === 3 && cfg[2] !== '' ? integer(cfg[2], '候补人数', 0, 5000) : 0;
        var names = bodyLines(parts.body, '候选名单', 1, 5000, '候选名单存在重复项');
        if (winCount > names.length) fail('中签人数不能超过候选人数（当前 ' + names.length + ' 人）');
        if (winCount + reserveCount > names.length) fail('中签人数与候补人数之和不能超过候选人数（当前 ' + names.length + ' 人）');
        var order = shuffled(names, makeRng(seed));
        var winners = order.slice(0, winCount), reserves = order.slice(winCount, winCount + reserveCount);
        return '随机种子：' + seed + '；候选 ' + names.length + ' 人；中签 ' + winCount + ' 人；候补 ' + reserveCount + ' 人\n'
          + '中签名单（' + winCount + ' 人）：' + winners.join('、') + '\n'
          + '候补名单（' + reserveCount + ' 人）：' + (reserves.length ? reserves.join('、') : '无');
      }
    });

  add('roster-draw-weight', 'office', '加权抽签',
    '首行填随机种子，其后每行「名称,权重正整数」（名称不重复，权重 1–1000000000）。按权重占总权重比例确定性抽取 1 名中签者，并显示其中签权重与理论概率。',
    '42\n甲,3\n乙,1\n丁,2',
    {
      '处理': function (s) {
        var parts = splitHead(s), seed = parseSeed(parts.head);
        if (!parts.body) fail('候选名单不能为空');
        var lines = parts.body.split('\n').map(trimCell).filter(function (x) { return x !== ''; });
        if (lines.length > 5000) fail('候选名单不能超过 5000 项');
        var items = [], names = new Set(), total = 0;
        lines.forEach(function (line, i) {
          var cells = line.split(/[,，]/).map(trimCell);
          if (cells.length !== 2) fail('第 ' + (i + 1) + ' 项应填「名称,权重」');
          if (!cells[0]) fail('第 ' + (i + 1) + ' 项名称不能为空');
          if (names.has(cells[0])) fail('候选名称重复：' + cells[0]);
          names.add(cells[0]);
          var weight = integer(cells[1], '第 ' + (i + 1) + ' 项权重', 1, 1000000000);
          total += weight;
          if (!Number.isSafeInteger(total)) fail('权重合计超出可计算范围');
          items.push({ name: cells[0], weight: weight });
        });
        var rng = makeRng(seed), r = rng() * total, acc = 0, picked = items[items.length - 1];
        for (var i = 0; i < items.length; i++) {
          acc += items[i].weight;
          if (r < acc) { picked = items[i]; break; }
        }
        return '随机种子：' + seed + '；总权重：' + total + '；候选：' + items.length + ' 项\n'
          + '中签：' + picked.name + '（权重 ' + picked.weight + '，理论概率 ' + pct(picked.weight, total) + '）';
      }
    });

  add('roster-draw-numbers', 'office', '号码抽签',
    '首行填「随机种子,起始号码,结束号码,抽取个数」，号码范围 0–99999 且起始不大于结束，抽取个数为 1 至号码总数。确定性抽取不重复号码，结果按升序输出。',
    '8,1,20,5',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var cfg = parts.head.split(/[,，]/).map(trimCell);
        if (cfg.length !== 4) fail('首行应填「随机种子,起始号码,结束号码,抽取个数」4 项');
        var seed = parseSeed(cfg[0]);
        var start = integer(cfg[1], '起始号码', 0, 99999);
        var end = integer(cfg[2], '结束号码', 0, 99999);
        if (start > end) fail('起始号码不能大于结束号码');
        var count = integer(cfg[3], '抽取个数', 1, 100000);
        var size = end - start + 1;
        if (size > 100000) fail('号码范围过大（最多 100000 个号码）');
        if (count > size) fail('抽取个数不能超过号码总数（共 ' + size + ' 个号码）');
        var pool = [];
        for (var i = 0; i < size; i++) pool.push(start + i);
        var rng = makeRng(seed);
        for (var j = 0; j < count; j++) {
          var k = j + Math.floor(rng() * (size - j));
          var t = pool[j]; pool[j] = pool[k]; pool[k] = t;
        }
        var result = pool.slice(0, count).sort(function (a, b) { return a - b; });
        return '随机种子：' + seed + '；号码范围：' + start + '–' + end + '；抽取 ' + count + ' 个\n'
          + '抽取结果（升序）：' + result.join('、');
      }
    });

  add('roster-draw-pair', 'office', '随机配对',
    '首行填随机种子，其后每行一个姓名（至少 2 人、人数为偶数且不重复）。按种子确定性打乱后两两配对，输出组号与配对名单。',
    '15\n张三\n李四\n王五\n赵六\n钱七\n孙八',
    {
      '处理': function (s) {
        var parts = splitHead(s), seed = parseSeed(parts.head);
        var names = bodyLines(parts.body, '配对名单', 2, 1000, '配对名单存在重复姓名');
        if (names.length % 2 !== 0) fail('配对人数必须为偶数，当前为 ' + names.length + ' 人');
        var order = shuffled(names, makeRng(seed));
        var lines = [];
        for (var i = 0; i < order.length; i += 2) lines.push('第 ' + (i / 2 + 1) + ' 组：' + order[i] + ' — ' + order[i + 1]);
        return '随机种子：' + seed + '；共 ' + names.length + ' 人，配成 ' + (names.length / 2) + ' 组\n' + lines.join('\n');
      }
    });

  add('roster-draw-verify', 'office', '抽签结果复核',
    '分三段并用空行分隔：第一段只填随机种子；第二段每行一个候选名单；第三段每行一个公布的抽签顺序（可带「1. 」序号）。按同一算法复算并核对公布顺序是否一致，不一致时列出差异位置。',
    '2026\n\n张三\n李四\n王五\n赵六\n\n1. 王五\n2. 赵六\n3. 张三\n4. 李四',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 3) fail('请按“种子 / 候选名单 / 公布顺序”三段输入，并用空行分隔');
        var seedLines = blocks[0].split('\n').map(trimCell).filter(function (x) { return x !== ''; });
        if (seedLines.length !== 1) fail('第一段只能填写一行随机种子');
        var seed = parseSeed(seedLines[0]);
        var candidates = bodyLines(blocks[1], '候选名单', 1, 5000, '候选名单存在重复项');
        var claimed = [];
        blocks[2].split('\n').forEach(function (line) {
          var t = trimCell(line).replace(/^\d+\s*[.、．:：)）]\s*/, '');
          if (t) claimed.push(t);
        });
        if (!claimed.length) fail('公布顺序不能为空');
        var candSet = new Set(candidates), counts = new Map();
        claimed.forEach(function (n) { counts.set(n, (counts.get(n) || 0) + 1); });
        var missing = candidates.filter(function (n) { return !counts.has(n); });
        var extra = [], dup = [];
        counts.forEach(function (c, n) {
          if (!candSet.has(n)) extra.push(n);
          if (c > 1) dup.push(n + '（' + c + ' 次）');
        });
        if (missing.length || extra.length || dup.length || claimed.length !== candidates.length) {
          return '复核不通过：公布名单与候选名单不一致。\n'
            + '缺少：' + (missing.length ? missing.join('、') : '无') + '\n'
            + '多出：' + (extra.length ? extra.join('、') : '无') + '\n'
            + '重复：' + (dup.length ? dup.join('、') : '无');
        }
        var expected = shuffled(candidates, makeRng(seed));
        var diffs = [];
        for (var i = 0; i < expected.length; i++) if (expected[i] !== claimed[i]) diffs.push(i);
        if (!diffs.length) return '复核通过：公布顺序与种子 ' + seed + ' 生成的抽签顺序一致（共 ' + candidates.length + ' 人）。';
        var lines = diffs.slice(0, 20).map(function (i) {
          return '第 ' + (i + 1) + ' 位：公布「' + claimed[i] + '」，应为「' + expected[i] + '」';
        });
        if (diffs.length > 20) lines.push('……其余 ' + (diffs.length - 20) + ' 处不一致未列出');
        return '复核不通过：共 ' + candidates.length + ' 人，有 ' + diffs.length + ' 个位置与种子 ' + seed + ' 的抽签结果不一致。\n' + lines.join('\n');
      }
    });

  add('roster-draw-bracket', 'office', '淘汰赛对阵抽签',
    '首行填随机种子，其后每行一名参赛者（2–64 人、不重复）。按种子确定性打乱签位；人数为奇数时最后一位轮空，其余按顺序两两配对生成首轮对阵。',
    '9\n张三\n李四\n王五\n赵六\n钱七',
    {
      '处理': function (s) {
        var parts = splitHead(s), seed = parseSeed(parts.head);
        var names = bodyLines(parts.body, '参赛名单', 2, 64, '参赛名单存在重复姓名');
        var order = shuffled(names, makeRng(seed));
        var bye = null;
        if (order.length % 2 === 1) bye = order.pop();
        var lines = [];
        for (var i = 0; i < order.length; i += 2) lines.push((i / 2 + 1) + '. ' + order[i] + ' vs ' + order[i + 1]);
        return '随机种子：' + seed + '；参赛 ' + names.length + ' 人；首轮 ' + (order.length / 2) + ' 场；轮空 ' + (bye ? 1 : 0) + ' 人'
          + (bye ? '：' + bye : '') + '\n' + lines.join('\n') + '\n轮空：' + (bye || '无');
      }
    });

  add('roster-draw-avoid', 'office', '回避抽取',
    '分两段并用空行分隔：第一段首行填「随机种子,抽取人数」，其后每行一个需回避的姓名（可无）；第二段每行一个候选姓名（不重复）。从候选名单中排除回避人员后确定性抽取指定人数。',
    '11,2\n李四\n\n张三\n李四\n王五\n赵六\n钱七',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 2) fail('请用空行分隔第一段（配置与回避名单）和第二段（候选名单）');
        var first = blocks[0].split('\n').map(trimCell).filter(function (x) { return x !== ''; });
        if (!first.length) fail('第一段不能为空');
        var cfg = first[0].split(/[,，]/).map(trimCell);
        if (cfg.length !== 2) fail('第一段首行应填「随机种子,抽取人数」');
        var seed = parseSeed(cfg[0]);
        var count = integer(cfg[1], '抽取人数', 1, 5000);
        var avoid = first.slice(1), avoidSet = new Set();
        avoid.forEach(function (n) { if (avoidSet.has(n)) fail('回避名单存在重复姓名：' + n); avoidSet.add(n); });
        var candidates = bodyLines(blocks[1], '候选名单', 1, 5000, '候选名单存在重复项');
        var eligible = candidates.filter(function (n) { return !avoidSet.has(n); });
        if (eligible.length < count) fail('可抽取人数不足：需抽 ' + count + ' 人，回避后仅剩 ' + eligible.length + ' 人');
        var winners = shuffled(eligible, makeRng(seed)).slice(0, count);
        return '随机种子：' + seed + '；候选 ' + candidates.length + ' 人，回避 ' + avoid.length + ' 人，可抽 ' + eligible.length + ' 人\n'
          + '回避名单：' + (avoid.length ? avoid.join('、') : '无') + '\n'
          + '中签名单（' + count + ' 人）：' + winners.join('、');
      }
    });

  /* ==================== 三、分组座位（10 个） ==================== */

  add('roster-group-random', 'office', '随机均衡分组',
    '首行填「随机种子,组数」，其后每行一个姓名（人数不少于组数、不重复）。按种子确定性打乱后轮流分发到各组，各组人数最多相差 1 人。',
    '5,3\n张三\n李四\n王五\n赵六\n钱七\n孙八\n周九',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var cfg = parts.head.split(/[,，]/).map(trimCell);
        if (cfg.length !== 2) fail('首行应填「随机种子,组数」');
        var seed = parseSeed(cfg[0]);
        var groupsCount = integer(cfg[1], '组数', 1, 500);
        var names = bodyLines(parts.body, '分组名单', 1, 5000, '分组名单存在重复姓名');
        if (groupsCount > names.length) fail('组数不能超过人数（当前 ' + names.length + ' 人）');
        var order = shuffled(names, makeRng(seed)), groups = [];
        for (var g = 0; g < groupsCount; g++) groups.push([]);
        order.forEach(function (n, i) { groups[i % groupsCount].push(n); });
        var lines = groups.map(function (arr, i) { return '第 ' + (i + 1) + ' 组（' + arr.length + ' 人）：' + arr.join('、'); });
        return '随机种子：' + seed + '；共 ' + names.length + ' 人，分 ' + groupsCount + ' 组\n' + lines.join('\n');
      }
    });

  add('roster-group-snake', 'office', '成绩蛇形分组',
    '首行填组数；其后为 CSV 表头「姓名,成绩」，随后每行一名学生（成绩 0–1000，不重名）。按成绩从高到低排序（同分按原顺序），蛇形轮流分入各组，使各组实力均衡，输出各组名单、总分和均分。',
    '3\n姓名,成绩\n张三,95\n李四,90\n王五,86\n赵六,80\n钱七,75\n孙八,70\n周九,62',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        if (parts.head.indexOf(',') >= 0 || parts.head.indexOf('，') >= 0) fail('首行只需填写组数');
        var groupsCount = integer(parts.head, '组数', 1, 500);
        var rows = readTable(parts.body, ['姓名', '成绩']);
        if (rows.length < 2) fail('学生成绩至少需要一行数据');
        var list = [], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（姓名,成绩）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          var score = num(r[1], '第 ' + (i + 1) + ' 行成绩', { min: 0, max: 1000 });
          list.push({ name: r[0], score: score, index: i });
        }
        if (groupsCount > list.length) fail('组数不能超过学生人数（当前 ' + list.length + ' 人）');
        list.sort(function (a, b) { return b.score - a.score || a.index - b.index; });
        var groups = [];
        for (var g = 0; g < groupsCount; g++) groups.push([]);
        list.forEach(function (st, pos) {
          var row = Math.floor(pos / groupsCount), off = pos % groupsCount;
          var gi = row % 2 === 0 ? off : groupsCount - 1 - off;
          groups[gi].push(st);
        });
        var lines = ['共 ' + list.length + ' 人，分 ' + groupsCount + ' 组（按成绩降序蛇形分配）'];
        groups.forEach(function (arr, gi) {
          var sum = arr.reduce(function (a, b) { return a + b.score; }, 0);
          lines.push('第 ' + (gi + 1) + ' 组（' + arr.length + ' 人，总分 ' + fmt(sum) + '，均分 ' + fmt(sum / arr.length, 2) + '）：'
            + arr.map(function (st) { return st.name + '(' + fmt(st.score) + ')'; }).join('、'));
        });
        return lines.join('\n');
      }
    });

  add('roster-group-gender', 'office', '性别均衡分组',
    '首行填组数；其后为 CSV 表头「姓名,性别」（男/女），随后每行一名学生（不重名）。男生、女生分别按原顺序循环分入各组，女生从男生分完后的下一个组继续，尽量保持每组人数与男女比例均衡。',
    '3\n姓名,性别\n张三,男\n李四,男\n王五,男\n赵六,男\n钱七,女\n孙八,女\n周九,女',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        if (parts.head.indexOf(',') >= 0 || parts.head.indexOf('，') >= 0) fail('首行只需填写组数');
        var groupsCount = integer(parts.head, '组数', 1, 500);
        var rows = readTable(parts.body, ['姓名', '性别']);
        if (rows.length < 2) fail('学生名单至少需要一行数据');
        var males = [], females = [], names = new Set();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（姓名,性别）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行姓名不能为空');
          if (names.has(r[0])) fail('姓名重复：' + r[0]);
          names.add(r[0]);
          if (r[1] !== '男' && r[1] !== '女') fail('第 ' + (i + 1) + ' 行性别只能填「男」或「女」');
          if (r[1] === '男') males.push(r[0]); else females.push(r[0]);
        }
        var total = males.length + females.length;
        if (groupsCount > total) fail('组数不能超过人数（当前 ' + total + ' 人）');
        var groups = [];
        for (var g = 0; g < groupsCount; g++) groups.push({ male: [], female: [] });
        males.forEach(function (n, i) { groups[i % groupsCount].male.push(n); });
        var start = males.length % groupsCount;
        females.forEach(function (n, i) { groups[(start + i) % groupsCount].female.push(n); });
        var lines = ['共 ' + total + ' 人，分 ' + groupsCount + ' 组（男女分别均衡分配）'];
        groups.forEach(function (grp, gi) {
          var all = grp.male.map(function (n) { return n + '(男)'; }).concat(grp.female.map(function (n) { return n + '(女)'; }));
          lines.push('第 ' + (gi + 1) + ' 组（' + all.length + ' 人，男' + grp.male.length + '、女' + grp.female.length + '）：' + (all.length ? all.join('、') : '（空）'));
        });
        return lines.join('\n');
      }
    });

  add('roster-group-organize', 'office', '按组别整理名单',
    '输入 CSV 表头「组别,姓名」，其后每行一人（已分好组）。按组别自然顺序整理各组名单与人数，并检查同一姓名是否出现在多个组或重复出现。',
    '组别,姓名\nA组,张三\nB组,李四\nA组,王五\nC组,赵六\nB组,张三',
    {
      '处理': function (s) {
        var rows = readTable(s, ['组别', '姓名']);
        if (rows.length < 2) fail('名单至少需要一行数据');
        var groups = new Map(), nameGroups = new Map();
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 2) fail('第 ' + (i + 1) + ' 行应有 2 列（组别,姓名）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行组别和姓名不能为空');
          if (!groups.has(r[0])) groups.set(r[0], []);
          groups.get(r[0]).push(r[1]);
          if (!nameGroups.has(r[1])) nameGroups.set(r[1], []);
          nameGroups.get(r[1]).push(r[0]);
        }
        var sorted = Array.from(groups.entries()).sort(function (a, b) { return natCmp(a[0], b[0]); });
        var lines = sorted.map(function (e) { return e[0] + '（' + e[1].length + ' 人）：' + e[1].join('、'); });
        var dups = [];
        nameGroups.forEach(function (gs, name) {
          if (gs.length > 1) dups.push(name + '（' + Array.from(new Set(gs)).join('、') + '）');
        });
        lines.push('重复姓名：' + (dups.length ? dups.join('；') : '无'));
        lines.push('合计：' + (rows.length - 1) + ' 人次，' + sorted.length + ' 个组。');
        return lines.join('\n');
      }
    });

  add('roster-seat-random', 'office', '随机排座',
    '首行填「随机种子,行数,列数」（行数 1–100、列数 1–30 且座位总数不超过 2000），其后每行一个姓名（不重复，人数不超过座位数）。按种子确定性打乱后逐排逐列填入座位表，空位显示（空）。',
    '3,2,3\n张三\n李四\n王五\n赵六',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var cfg = parts.head.split(/[,，]/).map(trimCell);
        if (cfg.length !== 3) fail('首行应填「随机种子,行数,列数」');
        var seed = parseSeed(cfg[0]);
        var rowsCount = integer(cfg[1], '行数', 1, 100);
        var colsCount = integer(cfg[2], '列数', 1, 30);
        var capacity = rowsCount * colsCount;
        if (capacity > 2000) fail('座位总数不能超过 2000');
        var names = bodyLines(parts.body, '排座名单', 1, 2000, '排座名单存在重复姓名');
        if (names.length > capacity) fail('座位数不足：共 ' + rowsCount + '×' + colsCount + '=' + capacity + ' 个座位，无法安排 ' + names.length + ' 人');
        var order = shuffled(names, makeRng(seed)), idx = 0, grid = [];
        var header = ['排/列'];
        for (var c = 0; c < colsCount; c++) header.push('第' + (c + 1) + '列');
        grid.push(header);
        for (var r = 0; r < rowsCount; r++) {
          var row = ['第' + (r + 1) + '排'];
          for (var cc = 0; cc < colsCount; cc++) row.push(idx < order.length ? order[idx++] : '（空）');
          grid.push(row);
        }
        return '随机种子：' + seed + '；' + rowsCount + ' 排 × ' + colsCount + ' 列，安排 ' + names.length + ' 人\n' + toCsv(grid);
      }
    });

  add('roster-seat-snake', 'office', '名单蛇形排座',
    '首行填「行数,列数」（行数 1–100、列数 1–30 且座位总数不超过 2000），其后按名单顺序每行一个姓名（不重复，人数不超过座位数）。第 1 排从左到右、第 2 排从右到左交替蛇形填座，空位显示（空）。',
    '3,4\n张三\n李四\n王五\n赵六\n钱七\n孙八\n周九',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var cfg = parts.head.split(/[,，]/).map(trimCell);
        if (cfg.length !== 2) fail('首行应填「行数,列数」');
        var rowsCount = integer(cfg[0], '行数', 1, 100);
        var colsCount = integer(cfg[1], '列数', 1, 30);
        var capacity = rowsCount * colsCount;
        if (capacity > 2000) fail('座位总数不能超过 2000');
        var names = bodyLines(parts.body, '排座名单', 1, 2000, '排座名单存在重复姓名');
        if (names.length > capacity) fail('座位数不足：共 ' + rowsCount + '×' + colsCount + '=' + capacity + ' 个座位，无法安排 ' + names.length + ' 人');
        var grid = [['排/列']];
        for (var c = 0; c < colsCount; c++) grid[0].push('第' + (c + 1) + '列');
        var idx = 0;
        for (var r = 0; r < rowsCount; r++) {
          var row = new Array(colsCount).fill('（空）');
          for (var cc = 0; cc < colsCount; cc++) {
            var target = r % 2 === 0 ? cc : colsCount - 1 - cc;
            if (idx < names.length) row[target] = names[idx++];
          }
          grid.push(['第' + (r + 1) + '排'].concat(row));
        }
        return '蛇形排座：' + rowsCount + ' 排 × ' + colsCount + ' 列，安排 ' + names.length + ' 人\n' + toCsv(grid);
      }
    });

  add('roster-seat-rotate', 'office', '座位周期轮换',
    '首行填每轮循环平移的列数（整数，正数向右、负数向左，0 表示不变）；其后粘贴无表头座位表 CSV（每排一行、列数相同，空座留空）。将每一排循环平移指定列数，输出轮换后的座位表。',
    '1\n张三,李四,王五,赵六\n钱七,孙八,,周九\n吴十,郑一,王二,冯三',
    {
      '处理': function (s) {
        var parts = splitHead(s);
        var step = integer(parts.head, '平移列数', -10000, 10000);
        var rows = parseCsv(parts.body).map(function (r) { return r.map(trimCell); });
        if (!rows.length) fail('座位表不能为空');
        var cols = rows[0].length;
        if (cols < 1) fail('座位表列数不能为空');
        if (!rows.some(function (r) { return r.some(function (x) { return x !== ''; }); })) fail('座位表不能全部为空');
        rows.forEach(function (r, i) {
          if (r.length !== cols) fail('第 ' + (i + 1) + ' 排座位数与首排不同（应为 ' + cols + ' 列）');
        });
        var shift = ((step % cols) + cols) % cols, out = [];
        rows.forEach(function (r) {
          if (shift === 0) out.push(r.slice());
          else out.push(r.slice(cols - shift).concat(r.slice(0, cols - shift)));
        });
        return '循环平移 ' + step + ' 列（实际右移 ' + shift + ' 列），共 ' + rows.length + ' 排 × ' + cols + ' 列\n' + toCsv(out);
      }
    });

  add('roster-seat-mirror', 'office', '座位表教师视角',
    '粘贴无表头座位表 CSV：首列为排名（如 第1排），其后各列为学生视角从左到右的座位（空座留空）；每排行列数须相同。保持排名与排顺序不变，将每排座位左右倒序，得到教师面向学生时的视角。',
    '第1排,张三,李四,王五\n第2排,赵六,,钱七\n第3排,孙八,周九,吴十',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        if (!rows.length) fail('座位表不能为空');
        var cols = rows[0].length;
        if (cols < 2) fail('座位表至少需要排名和 1 个座位，共 2 列');
        var hasSeat = false;
        rows.forEach(function (r, i) {
          if (r.length !== cols) fail('第 ' + (i + 1) + ' 排座位数与首排不同（应为 ' + cols + ' 列）');
          if (!r[0]) fail('第 ' + (i + 1) + ' 行首列排名不能为空');
          if (r.slice(1).some(function (x) { return x !== ''; })) hasSeat = true;
        });
        if (!hasSeat) fail('座位表没有任何学生');
        var out = rows.map(function (r) { return [r[0]].concat(r.slice(1).reverse()); });
        return toCsv([['排名'].concat(Array.from({ length: cols - 1 }, function (_, i) { return '座' + (i + 1); }))].concat(out));
      }
    });

  add('roster-seat-adjacent', 'office', '相邻同班检查',
    '粘贴无表头座位表 CSV（每排一行、列数相同，空座留空），有学生的格子写「姓名(班级)」或「姓名（班级）」。检查上下左右相邻座位是否存在同班学生，列出全部同班相邻对；无冲突时返回通过说明。',
    '张三(一班),李四(二班),王五(一班)\n赵六(二班),钱七(一班),孙八(二班)',
    {
      '处理': function (s) {
        var rows = parseCsv(s).map(function (r) { return r.map(trimCell); });
        if (!rows.length) fail('座位表不能为空');
        var cols = rows[0].length;
        if (!rows.some(function (r) { return r.some(function (x) { return x !== ''; }); })) fail('座位表不能全部为空');
        var seats = [], filled = 0;
        rows.forEach(function (r, i) {
          if (r.length !== cols) fail('第 ' + (i + 1) + ' 排座位数与首排不同（应为 ' + cols + ' 列）');
          seats.push(r.map(function (cell, j) {
            if (!cell) return null;
            var m = cell.match(/^([^()（）]+)[(（]([^()（）]+)[)）]$/);
            if (!m || !trimCell(m[1]) || !trimCell(m[2])) fail('第 ' + (i + 1) + ' 排第 ' + (j + 1) + ' 列格式应为 姓名(班级)：' + cell);
            filled++;
            return { name: trimCell(m[1]), cls: trimCell(m[2]) };
          }));
        });
        var conflicts = [];
        function check(r1, c1, r2, c2) {
          var a = seats[r1][c1], b = seats[r2][c2];
          if (a && b && a.cls === b.cls) {
            conflicts.push(['第' + (r1 + 1) + '排第' + (c1 + 1) + '座', '第' + (r2 + 1) + '排第' + (c2 + 1) + '座', a.name, b.name, a.cls]);
          }
        }
        for (var r = 0; r < rows.length; r++) {
          for (var c = 0; c < cols; c++) {
            if (c + 1 < cols) check(r, c, r, c + 1);
            if (r + 1 < rows.length) check(r, c, r + 1, c);
          }
        }
        if (!conflicts.length) return '检查通过：共 ' + (rows.length * cols) + ' 个座位（' + filled + ' 名学生），未发现同班相邻。';
        return '发现同班相邻 ' + conflicts.length + ' 处（检查上下左右相邻）：\n'
          + toCsv([['位置1', '位置2', '学生1', '学生2', '班级']].concat(conflicts));
      }
    });

  add('roster-seat-check', 'office', '座位表名单核对',
    '第一段为完整名单（每行一个姓名，不得重名），空一行后第二段为无表头座位表 CSV（每排一行、列数相同，每格一个姓名，空座留空）。核对重复安排、未安排学生、非名单人员及空座数。',
    '张三\n李四\n王五\n赵六\n\n张三,李四,\n王五,张三,钱七',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 2) fail('请用空行分隔名单与座位表两段');
        var roster = bodyLines(blocks[0], '名单', 1, 5000, '名单存在重复姓名');
        var rosterSet = new Set(roster);
        var rows = parseCsv(blocks[1]).map(function (r) { return r.map(trimCell); });
        if (!rows.length) fail('座位表不能为空');
        var cols = rows[0].length;
        var positions = new Map(), order = [], empty = 0, totalCells = 0;
        rows.forEach(function (r, i) {
          if (r.length !== cols) fail('第 ' + (i + 1) + ' 排座位数与首排不同（应为 ' + cols + ' 列）');
          r.forEach(function (cell, j) {
            totalCells++;
            if (!cell) { empty++; return; }
            var pos = '第' + (i + 1) + '排第' + (j + 1) + '座';
            if (!positions.has(cell)) { positions.set(cell, []); order.push(cell); }
            positions.get(cell).push(pos);
          });
        });
        var placed = roster.filter(function (n) { return positions.has(n); });
        var missing = roster.filter(function (n) { return !positions.has(n); });
        var dup = [], unknown = [];
        order.forEach(function (n) {
          var ps = positions.get(n);
          if (!rosterSet.has(n)) unknown.push(n + '（' + ps.join('、') + '）');
          else if (ps.length > 1) dup.push(n + '（' + ps.join('、') + '）');
        });
        var lines = ['名单 ' + roster.length + ' 人，已安排 ' + placed.length + ' 人，空座 ' + empty + ' 个（共 ' + totalCells + ' 个座位）；重复安排 ' + dup.length + ' 人，未安排 ' + missing.length + ' 人，非名单人员 ' + unknown.length + ' 人。'];
        if (!missing.length && !dup.length && !unknown.length) lines.push('核对通过：名单与座位表完全一致。');
        else {
          lines.push('未安排：' + (missing.length ? missing.join('、') : '无'));
          lines.push('重复安排：' + (dup.length ? dup.join('；') : '无'));
          lines.push('非名单人员：' + (unknown.length ? unknown.join('；') : '无'));
        }
        return lines.join('\n');
      }
    });

  /* ==================== 四、考勤（12 个） ==================== */

  add('roster-attend-summary', 'office', '个人考勤汇总',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」（日期 YYYY-MM-DD，状态限 出勤/迟到/早退/请假/旷课），其后每行一条。按学号汇总每人各状态次数与出勤率（出勤率 =（出勤+迟到+早退）÷ 记录总数）。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,迟到\n2026-03-03,2026001,张三,早退\n2026-03-03,2026002,李四,请假\n2026-03-04,2026001,张三,出勤\n2026-03-04,2026002,李四,旷课',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), groups = groupAttendance(list);
        var out = [['学号', '姓名', '出勤', '迟到', '早退', '请假', '旷课', '合计', '出勤率']];
        groups.forEach(function (g) {
          var c = g.counts;
          out.push([g.id, g.name, String(c['出勤']), String(c['迟到']), String(c['早退']), String(c['请假']), String(c['旷课']), String(g.total), pct(presentCount(c), g.total)]);
        });
        return '个人考勤汇总（共 ' + groups.length + ' 人，' + list.length + ' 条记录）：\n' + toCsv(out);
      }
    });

  add('roster-attend-daily', 'office', '每日出勤统计',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」，状态限 出勤/迟到/早退/请假/旷课。按日期汇总各状态次数、出勤率（出勤+迟到+早退计入出勤）及缺勤名单（请假或旷课），按日期升序输出。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,请假\n2026-03-02,2026003,王五,旷课\n2026-03-03,2026001,张三,迟到\n2026-03-03,2026002,李四,出勤',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), map = new Map();
        list.forEach(function (r) {
          if (!map.has(r.date)) map.set(r.date, { counts: emptyCounts(), total: 0, absent: [] });
          var d = map.get(r.date);
          d.counts[r.status]++; d.total++;
          if ((r.status === '请假' || r.status === '旷课') && d.absent.indexOf(r.name) < 0) d.absent.push(r.name);
        });
        var dates = Array.from(map.keys()).sort();
        var out = [['日期', '记录数', '出勤', '迟到', '早退', '请假', '旷课', '出勤率', '缺勤名单']];
        dates.forEach(function (date) {
          var d = map.get(date), c = d.counts;
          out.push([date, String(d.total), String(c['出勤']), String(c['迟到']), String(c['早退']), String(c['请假']), String(c['旷课']), pct(presentCount(c), d.total), d.absent.length ? d.absent.join('、') : '无']);
        });
        return '每日出勤统计（共 ' + dates.length + ' 天，' + list.length + ' 条记录）：\n' + toCsv(out);
      }
    });

  add('roster-attend-weekly', 'office', '每周出勤趋势',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。按自然周（周一至周日）汇总记录数、各状态次数与出勤率，输出每周一行并按周升序排列。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-03,2026002,李四,请假\n2026-03-06,2026001,张三,迟到\n2026-03-09,2026001,张三,出勤\n2026-03-10,2026002,李四,旷课',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), map = new Map();
        list.forEach(function (r) {
          var d = new Date(r.date + 'T00:00:00Z');
          var diff = (d.getUTCDay() + 6) % 7;
          var start = new Date(d.getTime() - diff * 86400000);
          var end = new Date(start.getTime() + 6 * 86400000);
          var key = start.toISOString().slice(0, 10);
          if (!map.has(key)) map.set(key, { label: key + ' 至 ' + end.toISOString().slice(0, 10), counts: emptyCounts(), total: 0 });
          var w = map.get(key);
          w.counts[r.status]++; w.total++;
        });
        var keys = Array.from(map.keys()).sort();
        var out = [['周次（周一至周日）', '记录数', '出勤', '迟到', '早退', '请假', '旷课', '出勤率']];
        keys.forEach(function (k) {
          var w = map.get(k), c = w.counts;
          out.push([w.label, String(w.total), String(c['出勤']), String(c['迟到']), String(c['早退']), String(c['请假']), String(c['旷课']), pct(presentCount(c), w.total)]);
        });
        return '每周出勤趋势（共 ' + keys.length + ' 周）：\n' + toCsv(out);
      }
    });

  add('roster-attend-class', 'office', '班级出勤对比',
    '输入 CSV 考勤记录，表头「日期,班级,学号,姓名,状态」（同班同号须对应同一姓名）。按班级汇总各状态次数与出勤率，按出勤率从高到低排名（出勤率相同名次并列）。',
    '日期,班级,学号,姓名,状态\n2026-03-02,高一(1)班,2026001,张三,出勤\n2026-03-02,高一(1)班,2026002,李四,迟到\n2026-03-02,高一(2)班,2026010,王五,旷课\n2026-03-03,高一(2)班,2026010,王五,出勤\n2026-03-03,高一(1)班,2026001,张三,请假',
    {
      '处理': function (s) {
        var list = parseAttendance(s, true), map = new Map();
        list.forEach(function (r) {
          if (!map.has(r.cls)) map.set(r.cls, { cls: r.cls, counts: emptyCounts(), total: 0 });
          var c = map.get(r.cls);
          c.counts[r.status]++; c.total++;
        });
        var groups = Array.from(map.values());
        groups.forEach(function (g) { g.present = presentCount(g.counts); g.rate = g.present / g.total; });
        groups.sort(function (a, b) { return b.rate - a.rate || natCmp(a.cls, b.cls); });
        var out = [['名次', '班级', '记录数', '出勤', '迟到', '早退', '请假', '旷课', '出勤率']], prevRate = null, rank = 0;
        groups.forEach(function (g, i) {
          if (prevRate == null || Math.abs(g.rate - prevRate) > 1e-12) rank = i + 1;
          prevRate = g.rate;
          var c = g.counts;
          out.push([String(rank), g.cls, String(g.total), String(c['出勤']), String(c['迟到']), String(c['早退']), String(c['请假']), String(c['旷课']), pct(g.present, g.total)]);
        });
        return '班级出勤对比（共 ' + groups.length + ' 个班级，' + list.length + ' 条记录）：\n' + toCsv(out);
      }
    });

  add('roster-attend-perfect', 'office', '全勤学生名单',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。统计每条记录状态均为「出勤」（无迟到、早退、请假、旷课）且至少有一条记录的学生，输出全勤学生名单及各自记录次数；无全勤时明确说明。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,迟到\n2026-03-02,2026003,王五,出勤\n2026-03-03,2026001,张三,出勤\n2026-03-03,2026003,王五,出勤',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), groups = groupAttendance(list);
        var perfect = groups.filter(function (g) { return g.counts['出勤'] === g.total; });
        if (!perfect.length) return '全勤学生：无（共统计 ' + groups.length + ' 名学生，' + list.length + ' 条记录）。';
        return '全勤学生（' + perfect.length + ' 人，共统计 ' + groups.length + ' 名学生）：\n'
          + perfect.map(function (g) { return g.name + '（' + g.id + '，' + g.total + ' 次）'; }).join('、');
      }
    });

  add('roster-attend-consecutive', 'office', '连续旷课预警',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。以记录中出现过的全部日期为上课日并按日期升序排列，同一学生连续两个及以上上课日状态均为「旷课」即预警，输出连续旷课区间与天数；无预警时返回说明。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,旷课\n2026-03-02,2026003,王五,旷课\n2026-03-03,2026001,张三,出勤\n2026-03-03,2026002,李四,旷课\n2026-03-03,2026003,王五,出勤\n2026-03-04,2026001,张三,旷课\n2026-03-04,2026002,李四,出勤\n2026-03-04,2026003,王五,旷课\n2026-03-05,2026002,李四,旷课\n2026-03-05,2026003,王五,旷课',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), dates = Array.from(new Set(list.map(function (r) { return r.date; }))).sort();
        var groups = groupAttendance(list);
        var warnings = [];
        groups.forEach(function (g) {
          var absent = new Set();
          list.forEach(function (r) { if (r.id === g.id && r.status === '旷课') absent.add(r.date); });
          var runs = [], start = null;
          for (var i = 0; i < dates.length; i++) {
            if (absent.has(dates[i])) { if (start == null) start = i; }
            else if (start != null) { if (i - start >= 2) runs.push({ from: dates[start], to: dates[i - 1], len: i - start }); start = null; }
          }
          if (start != null && dates.length - start >= 2) runs.push({ from: dates[start], to: dates[dates.length - 1], len: dates.length - start });
          if (runs.length) warnings.push({ id: g.id, name: g.name, runs: runs });
        });
        if (!warnings.length) return '未发现连续旷课（共 ' + dates.length + ' 个上课日，' + groups.length + ' 名学生）。';
        warnings.sort(function (a, b) { return natCmp(a.id, b.id); });
        var lines = ['连续旷课预警（' + warnings.length + ' 人，共 ' + dates.length + ' 个上课日）：'];
        warnings.forEach(function (w) {
          lines.push(w.id + ' ' + w.name + '：' + w.runs.map(function (r) { return r.from + ' 至 ' + r.to + '（连续 ' + r.len + ' 个上课日）'; }).join('；'));
        });
        return lines.join('\n');
      }
    });

  add('roster-attend-conflict', 'office', '考勤冲突核对',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。检查同一学号在同一日期出现多条记录的情况：状态完全相同记为「重复记录」，状态不同记为「冲突记录」，列出明细；无重复与冲突时返回通过说明。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,请假\n2026-03-02,2026002,李四,请假\n2026-03-03,2026001,张三,迟到\n2026-03-03,2026001,张三,出勤',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), map = new Map();
        list.forEach(function (r) {
          var key = r.date + '\u0001' + r.id;
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(r);
        });
        var rows = [], dupGroups = 0, conflictGroups = 0;
        map.forEach(function (arr) {
          if (arr.length < 2) return;
          var statuses = arr.map(function (r) { return r.status; });
          var distinct = new Set(statuses);
          var type = distinct.size === 1 ? '重复记录' : '冲突记录';
          if (distinct.size === 1) dupGroups++; else conflictGroups++;
          rows.push({ id: arr[0].id, name: arr[0].name, date: arr[0].date, statuses: statuses.join(' / '), type: type });
        });
        var summary = '共 ' + list.length + ' 条记录：重复记录 ' + dupGroups + ' 组，冲突记录 ' + conflictGroups + ' 组。';
        if (!rows.length) return summary + '\n未发现重复或冲突记录。';
        rows.sort(function (a, b) { return natCmp(a.id, b.id) || a.date.localeCompare(b.date); });
        var out = [['学号', '姓名', '日期', '状态记录', '类型']];
        rows.forEach(function (r) { out.push([r.id, r.name, r.date, r.statuses, r.type]); });
        return summary + '\n' + toCsv(out);
      }
    });

  add('roster-attend-score', 'office', '考勤量化评分',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。按规则量化：基础分 100，迟到每次扣 1 分，早退每次扣 2 分，旷课每次扣 5 分，请假与出勤不扣分，最低 0 分。按得分从低到高输出每人扣分与得分。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,迟到\n2026-03-02,2026003,王五,旷课\n2026-03-03,2026001,张三,早退\n2026-03-03,2026002,李四,请假\n2026-03-04,2026003,王五,旷课',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), groups = groupAttendance(list);
        var rows = groups.map(function (g) {
          var c = g.counts;
          var deduction = c['迟到'] * 1 + c['早退'] * 2 + c['旷课'] * 5;
          return { g: g, deduction: deduction, score: Math.max(0, 100 - deduction) };
        });
        rows.sort(function (a, b) { return a.score - b.score || natCmp(a.g.id, b.g.id); });
        var out = [['学号', '姓名', '出勤', '迟到', '早退', '请假', '旷课', '扣分', '得分']];
        rows.forEach(function (r) {
          var c = r.g.counts;
          out.push([r.g.id, r.g.name, String(c['出勤']), String(c['迟到']), String(c['早退']), String(c['请假']), String(c['旷课']), String(r.deduction), String(r.score)]);
        });
        return '考勤量化评分（基础分 100，迟到-1/早退-2/旷课-5，按得分升序）：\n' + toCsv(out);
      }
    });

  add('roster-attend-notice', 'office', '考勤告知单生成',
    '输入 CSV 考勤记录，表头「日期,学号,姓名,状态」。为存在迟到、早退、请假或旷课记录的学生各生成一条家长告知单文本（含各项次数和出勤率）；全部全勤时返回无需生成说明。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,迟到\n2026-03-03,2026002,李四,请假\n2026-03-03,2026003,王五,旷课\n2026-03-04,2026001,张三,出勤\n2026-03-04,2026003,王五,出勤',
    {
      '处理': function (s) {
        var list = parseAttendance(s, false), groups = groupAttendance(list), lines = [];
        groups.forEach(function (g) {
          var c = g.counts;
          var parts = [];
          ['迟到', '早退', '请假', '旷课'].forEach(function (k) { if (c[k] > 0) parts.push(k + ' ' + c[k] + ' 次'); });
          if (!parts.length) return;
          lines.push(g.name + '（' + g.id + '）：' + parts.join('、') + '，出勤率 ' + pct(presentCount(c), g.total) + '，请家长知悉并配合学校做好教育引导。');
        });
        if (!lines.length) return '全部学生全勤，无需生成告知单（共 ' + groups.length + ' 名学生，' + list.length + ' 条记录）。';
        return '考勤告知单（共 ' + lines.length + ' 人需沟通）：\n' + lines.join('\n');
      }
    });

  add('roster-attend-merge', 'office', '考勤记录合并',
    '粘贴两段 CSV 考勤记录（各带表头「日期,学号,姓名,状态」），中间空一行分隔。按「日期+学号」合并：完全相同的记录只保留一条，状态不同的冲突以后一段为准并在末尾列出冲突明细。',
    '日期,学号,姓名,状态\n2026-03-02,2026001,张三,出勤\n2026-03-02,2026002,李四,请假\n\n日期,学号,姓名,状态\n2026-03-02,2026002,李四,请假\n2026-03-03,2026001,张三,出勤\n2026-03-03,2026002,李四,旷课',
    {
      '处理': function (s) {
        var blocks = splitBlocks(s);
        if (blocks.length !== 2) fail('请用空行分隔两段考勤记录');
        var all = parseAttendance(blocks[0], false).concat(parseAttendance(blocks[1], false));
        var names = new Map();
        all.forEach(function (r) {
          if (names.has(r.id) && names.get(r.id) !== r.name) fail('学号 ' + r.id + ' 在两段记录中姓名不一致，请核对');
          names.set(r.id, r.name);
        });
        var map = new Map(), dup = 0, conflicts = [];
        all.forEach(function (r) {
          var key = r.date + '\u0001' + r.id;
          if (!map.has(key)) map.set(key, r);
          else {
            var old = map.get(key);
            if (old.status === r.status) dup++;
            else {
              conflicts.push([r.date, r.id, r.name, old.status, r.status]);
              map.set(key, r);
            }
          }
        });
        var merged = Array.from(map.values()).sort(function (a, b) { return a.date.localeCompare(b.date) || natCmp(a.id, b.id); });
        var out = ['合并结果（共 ' + merged.length + ' 条；重复忽略 ' + dup + ' 条；冲突覆盖 ' + conflicts.length + ' 条）：', toCsv([['日期', '学号', '姓名', '状态']].concat(merged.map(function (r) { return [r.date, r.id, r.name, r.status]; })))];
        if (conflicts.length) {
          conflicts.sort(function (a, b) { return a[0].localeCompare(b[0]) || natCmp(a[1], b[1]); });
          out.push('冲突处理明细（以后一段为准）：', toCsv([['日期', '学号', '姓名', '原状态', '新状态']].concat(conflicts)));
        } else out.push('冲突处理明细：无。');
        return out.join('\n');
      }
    });

  add('roster-attend-quota', 'office', '请假额度核对',
    '输入 CSV 表头「学号,姓名,可请假次数,已请假次数」，均为非负整数且学号不重复。计算每人剩余次数并标记是否超限，按学号升序输出表格与汇总。',
    '学号,姓名,可请假次数,已请假次数\n2026001,张三,3,2\n2026002,李四,2,4\n2026003,王五,5,0',
    {
      '处理': function (s) {
        var rows = readTable(s, ['学号', '姓名', '可请假次数', '已请假次数']);
        if (rows.length < 2) fail('至少需要一行数据');
        if (rows.length - 1 > 10000) fail('名单人数过多，请分批处理（最多 10000 人）');
        var list = [], ids = new Set(), normal = 0, over = 0;
        for (var i = 1; i < rows.length; i++) {
          var r = rows[i];
          if (r.length !== 4) fail('第 ' + (i + 1) + ' 行应有 4 列（学号,姓名,可请假次数,已请假次数）');
          if (!r[0] || !r[1]) fail('第 ' + (i + 1) + ' 行学号和姓名不能为空');
          if (ids.has(r[0])) fail('学号重复：' + r[0]);
          ids.add(r[0]);
          var quota = integer(r[2], '第 ' + (i + 1) + ' 行可请假次数', 0, 10000);
          var used = integer(r[3], '第 ' + (i + 1) + ' 行已请假次数', 0, 10000);
          var status = used <= quota ? '正常' : '超限 ' + (used - quota) + ' 次';
          if (used <= quota) normal++; else over++;
          list.push([r[0], r[1], String(quota), String(used), String(quota - used), status]);
        }
        list.sort(function (a, b) { return natCmp(a[0], b[0]); });
        return toCsv([['学号', '姓名', '可请假次数', '已请假次数', '剩余次数', '状态']].concat(list))
          + '\n汇总：共 ' + list.length + ' 人，正常 ' + normal + ' 人，超限 ' + over + ' 人。';
      }
    });

  add('roster-attend-goal', 'office', '出勤率达标测算',
    '输入「已出勤次数,已记录次数,目标出勤率(%)」，英文逗号分隔；已出勤不超过已记录且已记录至少为 1，目标大于 0 且不超过 100。计算之后连续全勤还需多少次才能达到目标；已达标记为 0，目标 100% 且已有缺勤则返回无法达到。',
    '85,100,90',
    {
      '处理': function (s) {
        var text = trimCell(s);
        if (!text) fail('输入不能为空');
        if (/\n/.test(text)) fail('只需输入一行三个数值，用英文逗号分隔');
        var parts = text.split(/[,，]/).map(trimCell);
        if (parts.length !== 3) fail('请按「已出勤次数,已记录次数,目标出勤率(%)」输入 3 个数值');
        var present = integer(parts[0], '已出勤次数', 0, 1000000);
        var total = integer(parts[1], '已记录次数', 1, 1000000);
        if (present > total) fail('已出勤次数不能超过已记录次数');
        var target = num(parts[2], '目标出勤率(%)', { gt: 0, max: 100 });
        var cur = present / total * 100;
        var head = '当前出勤率：' + cur.toFixed(2) + '%（' + present + '/' + total + '）；';
        if (cur >= target - 1e-9) return head + '已达到目标 ' + fmt(target) + '%，无需补足。';
        if (Math.abs(target - 100) < 1e-9) return head + '目标为 100%，但已有缺勤记录，无法达到 100%。';
        var need = Math.ceil((target * total - 100 * present) / (100 - target) - 1e-9);
        if (need < 0) need = 0;
        while ((present + need) / (total + need) * 100 < target - 1e-9) need++;
        while (need > 0 && (present + need - 1) / (total + need - 1) * 100 >= target - 1e-9) need--;
        var finalRate = (present + need) / (total + need) * 100;
        return head + '达到 ' + fmt(target) + '% 还需连续全勤 ' + need + ' 次（届时 ' + (present + need) + '/' + (total + need) + '，出勤率 ' + finalRate.toFixed(2) + '%）。';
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
      ok(/^roster-[a-z0-9-]+$/.test(t.id), '编号不合规：' + t.id);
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
    function equal(actual, expected, msg) {
      if (actual === expected) passed++;
      else { failed++; console.error('失败：' + msg + '，期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)); }
    }
    function match(actual, re, msg) {
      if (re.test(actual)) passed++;
      else { failed++; console.error('失败：' + msg + '，输出 ' + JSON.stringify(actual) + ' 不匹配 ' + re); }
    }

    /* 每个工具至少一个非法输入边界，全部要求中文报错 */
    throws('roster-clean', '姓名,学号\n张三', /列数与表头不一致/);
    throws('roster-clean', '姓名,姓名\n张三,李四', /表头列名不能重复/);
    match(byId['roster-validate'].actions['处理']('姓名,学号,班级\n张,2026,班'), /发现 1 行问题/, '姓名过短校验');
    throws('roster-validate', '姓名,学号,班级\n张三', /应有 3 列/);
    throws('roster-same-name', '姓名,学号,班级\n张三,,班', /不能为空/);
    match(byId['roster-same-name'].actions['处理']('姓名,学号,班级\n张三,2026001,班\n张三,2026001,班'), /发现重名学生 1 个/, '重名排查');
    throws('roster-missing', '张三\n李四', /空行分隔/);
    throws('roster-missing', '张三\n张三\n\n李四', /重复姓名/);
    throws('roster-merge', '学号,姓名,班级\n1,张三,班\n\n学号,姓名,班级\n2,李四,班\n\n学号,姓名,班级\n3,王五,班', /空行分隔两份名单/);
    throws('roster-merge', '学号,姓名,班级\n1,张三,班\n\n姓名,学号,班级\n2,李四,班', /表头/);
    throws('roster-class-sort', '班级,学号,姓名\n一班,1', /应有 3 列/);
    throws('roster-class-sort', '班级,学号,姓名\n一班,,张三', /不能为空/);
    throws('roster-gender', '班级,姓名,性别\n一班,张三,未知', /只能填/);
    throws('roster-gender', '班级,姓名,性别\n一班,张三', /应有 3 列/);
    throws('roster-mask', '姓名,学号,班级\n张,2026001,一班', /至少需要 2 个字符/);
    throws('roster-mask', '姓名,学号,班级\n张三,12,一班', /3–30 位/);
    throws('roster-class-roster', '班级,姓名\n一班', /应有 2 列/);
    match(byId['roster-phone'].actions['处理']('姓名,联系电话\n张三,12345'), /格式无效/, '电话格式校验');
    throws('roster-phone', '姓名,联系电话\n张三', /应有 2 列/);

    throws('roster-draw-order', 'abc\n张三', /随机种子/);
    throws('roster-draw-order', '1\n张三\n张三', /重复/);
    throws('roster-draw-winners', '1,3\n张三\n李四', /不能超过候选人数/);
    throws('roster-draw-winners', '1,1,2\n张三\n李四', /之和不能超过/);
    throws('roster-draw-weight', '1\n甲,0', /不能小于 1/);
    throws('roster-draw-weight', '1\n甲,1\n甲,2', /名称重复/);
    throws('roster-draw-numbers', '1,10,5,2', /起始号码不能大于结束号码/);
    throws('roster-draw-numbers', '1,1,3,4', /不能超过号码总数/);
    throws('roster-draw-pair', '1\n张三\n李四\n王五', /必须为偶数/);
    throws('roster-draw-pair', '1\n张三', /至少需要 2 项/);
    throws('roster-draw-verify', '1\n张三\n\n张三', /三段/);
    match(byId['roster-draw-verify'].actions['处理']('1\n\n张三\n李四\n\n张三\n王五'), /复核不通过：公布名单与候选名单不一致/, '抽签复核名单不一致');
    throws('roster-draw-bracket', '1\n张三', /至少需要 2 项/);
    throws('roster-draw-bracket', '1\n张三\n张三', /重复/);
    throws('roster-draw-avoid', '1,3\n张三\n\n张三\n李四', /可抽取人数不足/);
    throws('roster-draw-avoid', '1,1\n李四\n李四\n\n张三\n李四', /回避名单存在重复/);

    throws('roster-group-random', '1,3\n张三\n李四', /组数不能超过人数/);
    throws('roster-group-random', '1,2\n张三\n张三', /重复/);
    throws('roster-group-snake', '1,2\n姓名,成绩\n张三,90\n李四,80', /只需填写组数/);
    throws('roster-group-snake', '2\n姓名,成绩\n张三,90', /组数不能超过/);
    throws('roster-group-gender', '2\n姓名,性别\n张三,未知', /只能填/);
    throws('roster-group-gender', '3\n姓名,性别\n张三,男\n李四,女', /组数不能超过/);
    throws('roster-group-organize', '组别,姓名\nA组', /应有 2 列/);
    match(byId['roster-group-organize'].actions['处理']('组别,姓名\nA组,张三\nB组,张三'), /重复姓名：张三（A组、B组）/, '跨组重复姓名');
    throws('roster-seat-random', '1,2,2\n张三\n李四\n王五\n钱七\n孙八', /座位数不足/);
    throws('roster-seat-random', '1,0,2\n张三', /不能小于 1/);
    throws('roster-seat-snake', '2,2\n张三\n李四\n王五\n钱七\n孙八', /座位数不足/);
    throws('roster-seat-snake', '2,2\n张三\n张三', /重复/);
    throws('roster-seat-rotate', '1\n张三,李四\n王五', /座位数与首排不同/);
    throws('roster-seat-rotate', 'x\n张三,李四', /必须是整数|不是有效数字/);
    throws('roster-seat-mirror', '第1排', /至少需要排名和 1 个座位/);
    throws('roster-seat-mirror', '第1排,,', /没有任何学生/);
    throws('roster-seat-adjacent', '张三,李四', /格式应为 姓名\(班级\)/);
    throws('roster-seat-adjacent', '张三(一班),李四(二班)\n王五(一班)', /座位数与首排不同/);
    throws('roster-seat-check', '张三\n李四', /空行分隔/);
    throws('roster-seat-check', '张三\n张三\n\n张三,李四', /重复姓名/);

    throws('roster-attend-summary', '日期,学号,姓名,状态\n2026-02-30,1,张三,出勤', /日期无效/);
    throws('roster-attend-summary', '日期,学号,姓名,状态\n2026-03-01,1,张三,未到', /状态只能是/);
    throws('roster-attend-daily', '日期,学号,姓名,状态\n2026-03-01,1,张三', /应有 4 列/);
    throws('roster-attend-daily', '日期,学号,姓名\n2026-03-01,1,张三', /表头/);
    throws('roster-attend-weekly', '日期,学号,姓名,状态\n2026-03-01,1,张三,出勤\n2026-03-02,1,李四,出勤', /多个姓名/);
    throws('roster-attend-weekly', '', /输入不能为空/);
    throws('roster-attend-class', '日期,班级,学号,姓名,状态\n2026-03-01,一班,1,张三,出勤\n2026-03-02,二班,1,张三,出勤', /多个班级/);
    throws('roster-attend-class', '日期,班级,学号,姓名,状态\n2026-03-01,,1,张三,出勤', /班级不能为空/);
    match(byId['roster-attend-perfect'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,早退'), /全勤学生：无/, '无全勤学生');
    throws('roster-attend-perfect', '日期,学号,姓名,状态', /至少需要一条数据/);
    throws('roster-attend-consecutive', '日期,学号,姓名,状态\n20260301,1,张三,旷课', /日期无效/);
    match(byId['roster-attend-consecutive'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,旷课\n2026-03-02,1,张三,旷课'), /连续旷课预警（1 人/, '连续旷课预警');
    throws('roster-attend-conflict', '日期,学号,姓名,状态\n2026-03-01,1,张三,出勤\n2026-03-01,1,李四,出勤', /多个姓名/);
    match(byId['roster-attend-conflict'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,出勤'), /未发现重复或冲突记录/, '考勤无冲突');
    match(byId['roster-attend-score'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,旷课'), /,5,95/, '考勤单次旷课扣分');
    throws('roster-attend-score', '日期,学号,姓名,状态\n2026-03-01,,张三,旷课', /学号不能为空/);
    match(byId['roster-attend-notice'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,出勤'), /无需生成告知单/, '全勤无需告知单');
    match(byId['roster-attend-notice'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,张三,出勤\n2026-03-02,1,张三,旷课'), /考勤告知单（共 1 人需沟通）/, '考勤告知单生成');
    throws('roster-attend-merge', '日期,学号,姓名,状态\n2026-03-01,1,张三,出勤', /空行分隔两段/);
    throws('roster-attend-merge', '日期,学号,姓名,状态\n2026-03-01,1,张三,出勤\n\n日期,学号,姓名,状态\n2026-03-02,1,李四,出勤', /姓名不一致/);
    throws('roster-attend-quota', '学号,姓名,可请假次数,已请假次数\n1,张三,-1,0', /不能小于 0/);
    throws('roster-attend-quota', '学号,姓名,可请假次数,已请假次数\n1,张三,2,1.5', /必须是整数/);
    throws('roster-attend-goal', '85,100', /输入 3 个数值/);
    throws('roster-attend-goal', '110,100,90', /不能超过已记录次数/);
    match(byId['roster-attend-goal'].actions['处理']('90,100,100'), /无法达到 100%/, '目标 100% 已缺勤');
    throws('roster-attend-goal', '90,100,0', /必须大于 0/);

    /* 关键边界与确定性校验 */
    var clean = byId['roster-clean'].actions['处理']('姓名,学号\n 张三 ,1\n张三,1\n\u3000李四\u3000,2\n\n李四,2');
    match(clean, /保留 2 行/, '清洗去重');
    match(byId['roster-validate'].actions['处理']('姓名,学号,班级\n张三,2026001,高一(1)班\n李四,2026001,高一(2)班'), /学号重复/, '重复学号校验');
    match(byId['roster-mask'].actions['处理']('姓名,学号,班级\n张三,20260012,一班\n李四,123,二班'), /张\*,20\*\*\*\*12,一班[\s\S]*李\*,1\*3,二班/, '脱敏规则');
    var merge = byId['roster-merge'].actions['处理']('学号,姓名,班级\n1,张三,一班\n\n学号,姓名,班级\n1,张三,二班\n2,李四,二班');
    match(merge, /共 2 人/, '合并人数'); match(merge, /冲突记录（1 条/, '合并冲突计数');
    var orderA = byId['roster-draw-order'].actions['处理']('42\n甲\n乙\n丙\n丁\n戊');
    var orderB = byId['roster-draw-order'].actions['处理']('42\n甲\n乙\n丙\n丁\n戊');
    equal(orderA, orderB, '同种子抽签顺序应可复现');
    match(orderA, /戊/, '抽签输出包含候选');
    equal(shuffled(['甲', '乙', '丙', '丁', '戊'], makeRng(42)).join(''), shuffled(['甲', '乙', '丙', '丁', '戊'], makeRng(42)).join(''), '洗牌确定性');
    match(byId['roster-draw-winners'].actions['处理']('7,2\n甲\n乙\n丙'), /中签名单（2 人）：[^\\n]+、[^\\n]+[\s\S]*候补名单（0 人）：无/, '定额中签与候补');
    match(byId['roster-draw-weight'].actions['处理']('42\n甲,3\n乙,1\n丁,2'), /中签：.+理论概率 \d+\.\d\d%/, '加权抽签概率');
    match(byId['roster-draw-numbers'].actions['处理']('8,1,5,5'), /1、2、3、4、5/, '号码抽签升序');
    match(byId['roster-draw-pair'].actions['处理']('15\n甲\n乙\n丙\n丁'), /第 2 组/, '随机配对组数');
    var expectedOrder = shuffled(['甲', '乙', '丙', '丁'], makeRng(7));
    var verifyText = '7\n\n甲\n乙\n丙\n丁\n\n' + expectedOrder.map(function (n, i) { return (i + 1) + '. ' + n; }).join('\n');
    match(byId['roster-draw-verify'].actions['处理'](verifyText), /复核通过/, '抽签复核通过');
    var wrongOrder = expectedOrder.slice(); wrongOrder[0] = expectedOrder[0] === '甲' ? '乙' : '甲';
    match(byId['roster-draw-verify'].actions['处理']('7\n\n甲\n乙\n丙\n丁\n\n' + wrongOrder.join('\n')), /复核不通过/, '抽签复核不通过');
    match(byId['roster-draw-bracket'].actions['处理']('9\n甲\n乙\n丙'), /轮空 1 人[\s\S]*轮空：/, '奇数对阵轮空');
    match(byId['roster-draw-avoid'].actions['处理']('1,1\n甲\n\n甲\n乙'), /中签名单（1 人）：乙/, '回避抽取排除回避人');

    var snake = byId['roster-group-snake'].actions['处理']('2\n姓名,成绩\n甲,90\n乙,80\n丙,70\n丁,60');
    match(snake, /第 1 组[^\n]*甲\(90\)、丁\(60\)/, '蛇形分组第一组');
    match(snake, /第 2 组[^\n]*乙\(80\)、丙\(70\)/, '蛇形分组第二组');
    var gender = byId['roster-group-gender'].actions['处理']('2\n姓名,性别\n甲,男\n乙,男\n丙,男\n丁,女\n戊,女');
    match(gender, /第 1 组（3 人，男2、女1）/, '性别均衡第一组');
    var rotate = byId['roster-seat-rotate'].actions['处理']('1\nA,B,C\nD,,E');
    match(rotate, /C,A,B\nE,D,/, '座位循环右移');
    match(byId['roster-seat-rotate'].actions['处理']('-1\nA,B,C'), /B,C,A/, '座位循环左移');
    match(byId['roster-seat-mirror'].actions['处理']('第1排,A,,B'), /第1排,B,,A/, '教师视角镜像');
    match(byId['roster-seat-adjacent'].actions['处理']('甲(一班),乙(二班)'), /检查通过/, '无同班相邻');
    var seatCheck = byId['roster-seat-check'].actions['处理']('甲\n乙\n\n甲,丙\n乙,');
    match(seatCheck, /重复安排 0 人，未安排 0 人，非名单人员 1 人/, '座位核对统计');

    match(byId['roster-attend-daily'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,甲,出勤\n2026-03-01,2,乙,请假\n2026-03-01,3,丙,出勤'), /66\.67%/, '每日出勤率');
    match(byId['roster-attend-weekly'].actions['处理']('日期,学号,姓名,状态\n2025-12-29,1,甲,出勤\n2026-01-04,1,甲,迟到\n2026-01-05,1,甲,旷课'), /2025-12-29 至 2026-01-04[\s\S]*2026-01-05 至 2026-01-11/, '跨年自然周');
    var consec = byId['roster-attend-consecutive'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,甲,旷课\n2026-03-02,1,甲,请假\n2026-03-03,1,甲,旷课\n2026-03-04,1,甲,旷课\n2026-03-05,1,甲,旷课');
    match(consec, /2026-03-03 至 2026-03-05（连续 3 个上课日）/, '连续旷课区间');
    var manyAbsent = '日期,学号,姓名,状态\n' + Array(21).fill('2026-03-01,1,甲,旷课').join('\n') + '\n2026-03-02,1,甲,请假';
    match(byId['roster-attend-score'].actions['处理'](manyAbsent), /,105,0\n|,105,0$/, '考勤扣分保底 0');
    var mergeAtt = byId['roster-attend-merge'].actions['处理']('日期,学号,姓名,状态\n2026-03-01,1,甲,出勤\n\n日期,学号,姓名,状态\n2026-03-01,1,甲,旷课');
    match(mergeAtt, /冲突覆盖 1 条/, '考勤合并冲突覆盖');
    match(mergeAtt, /原状态,新状态\n2026-03-01,1,甲,出勤,旷课/, '考勤合并冲突明细');
    match(byId['roster-attend-quota'].actions['处理']('学号,姓名,可请假次数,已请假次数\n1,甲,2,2\n2,乙,2,4'), /正常 1 人，超限 1 人/, '请假额度汇总');
    match(byId['roster-attend-goal'].actions['处理']('90,100,90'), /无需补足/, '出勤率已达标');
    match(byId['roster-attend-goal'].actions['处理']('85,100,90'), /还需连续全勤 50 次（届时 135\/150，出勤率 90\.00%）/, '出勤率达标测算');
    match(byId['roster-attend-goal'].actions['处理']('100,100,100'), /无需补足/, '100% 全勤达成');
    match(byId['roster-attend-goal'].actions['处理']('50,100,50'), /无需补足/, '恰好达标');

    if (failed === 0) console.log('roster.js 自测通过：' + passed + ' 项检查（40 个工具示例 + 边界）');
    else { console.error('roster.js 自测失败：' + failed + ' 项失败，' + passed + ' 项通过'); process.exitCode = 1; }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
