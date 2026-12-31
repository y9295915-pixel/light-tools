/* questionnaire.js
 * 问卷分析轻工具（20 项）
 *
 * 分类统一为 data，id 统一以 poll- 开头，沿用全局 add / calc：
 *   - 文本型工具用 add(id, 'data', 名称, 说明, 示例, { 按钮: input => 文本 })
 *   - 纯数值工具（比例抽样样本量）用 calc，按逗号分隔数值传参
 *
 * 约定：
 *   - 矩阵数据每行一名受访者、每列一个题项；逗号（中英文）、制表符或空格分隔；
 *     可带表头（首行含列名文字时自动跳过）；空白单元格记缺失。
 *   - 信度/折半/区分度/直线作答仅使用完整作答行，并报告剔除份数；非数字按缺失处理。
 *   - 百分比均以 0–100 显示；统计检验为渐近近似，小样本或期望频数不足时不适用。
 *   - 所有输入均做范围/格式校验，错误信息为中文；仅本地计算，不上传数据。
 *
 * 自测：node 测试/test.cjs
 */
(function () {
  'use strict';

  // ---------- 通用解析与校验 ----------
  function fail(message) { throw new Error(message); }

  var NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  function isNumToken(token) { return NUM_RE.test(token); }

  function numOf(token, where) {
    var t = String(token == null ? '' : token).trim();
    if (t === '') fail(where + '为空');
    if (!NUM_RE.test(t)) fail(where + '不是有效数字：' + t);
    var v = +t;
    if (!Number.isFinite(v)) fail(where + '数值超出范围：' + t);
    return v;
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果不是有限数字');
    var digits = d == null ? 2 : d;
    var factor = Math.pow(10, digits);
    var scaled = x * factor;
    if (!Number.isFinite(scaled)) fail('计算结果超出可显示范围');
    // 先按 15 位有效数字消除二进制浮点噪声，再四舍五入（负数远离零）
    var cleaned = Number(scaled.toPrecision(15));
    var rounded = (cleaned < 0 ? -1 : 1) * Math.round(Math.abs(cleaned));
    var v = rounded / factor;
    return String(v === 0 ? 0 : v);
  }
  function pct(x, d) { return fmt(x * 100, d == null ? 1 : d) + '%'; }
  function cleanZero(v) { return Math.abs(v) < 1e-12 ? 0 : v; }

  function linesOf(input) {
    if (typeof input !== 'string') fail('请输入文本数据');
    var raw = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var t = raw[i].trim();
      if (t !== '') out.push(t);
    }
    return out;
  }

  function cellsOf(line) {
    var s = line.trim();
    if (/[,，\t]/.test(s)) return s.split(/[,，\t]/).map(function (x) { return x.trim(); });
    return s.split(/\s+/).map(function (x) { return x.trim(); });
  }

  function splitTokens(input) {
    if (typeof input !== 'string') fail('请输入文本数据');
    var s = input.replace(/^\uFEFF/, '').trim();
    return s ? s.split(/[\s,，;；、]+/).filter(function (x) { return x !== ''; }) : [];
  }

  // 首行是否为表头：首格为文字，或至少两个非空文字单元格
  function isHeaderRow(cells) {
    var texts = 0, firstText = false;
    for (var i = 0; i < cells.length; i++) {
      if (cells[i] !== '' && !isNumToken(cells[i])) {
        texts++;
        if (i === 0) firstText = true;
      }
    }
    return firstText || texts >= 2;
  }

  function buildRows(dataLines, header) {
    if (!dataLines.length) fail('请至少输入 1 行数据');
    if (dataLines.length > 20000) fail('数据行过多（最多 20000 行），请分批处理');
    var rows = dataLines.map(function (line, i) { return { no: i + 1, cells: cellsOf(line) }; });
    var k = header ? header.length : 0;
    rows.forEach(function (r) { if (r.cells.length > k) k = r.cells.length; });
    if (k === 0) fail('没有可分析的数据列');
    if (k > 300) fail('数据列过多（最多 300 列），请分批处理');
    return { header: header || null, rows: rows, k: k };
  }

  function readTable(input, allowHeader) {
    var lines = linesOf(input);
    if (!lines.length) fail('请输入数据');
    var header = null, start = 0;
    if (allowHeader) {
      var first = cellsOf(lines[0]);
      if (isHeaderRow(first)) { header = first; start = 1; }
    }
    if (start >= lines.length) fail('请至少输入 1 行数据');
    return buildRows(lines.slice(start), header);
  }

  // lenient=true：空白与非数字均记为缺失；否则非数字报错
  function valsOf(row, k, lenient) {
    var out = [];
    for (var j = 0; j < k; j++) {
      var t = j < row.cells.length ? row.cells[j] : '';
      if (t === '') { out.push(null); continue; }
      if (!isNumToken(t)) {
        if (lenient) { out.push(null); continue; }
        fail('第 ' + row.no + ' 行第 ' + (j + 1) + ' 项不是有效数字：' + t);
      }
      var v = +t;
      if (!Number.isFinite(v)) fail('第 ' + row.no + ' 行第 ' + (j + 1) + ' 项数值超出范围');
      out.push(v);
    }
    return out;
  }

  function itemNames(header, k) {
    var names = [];
    for (var i = 0; i < k; i++) {
      var h = header && i < header.length ? String(header[i] || '').trim() : '';
      names.push(h || ('题' + (i + 1)));
    }
    return names;
  }

  // 返回全部解析行（含缺失）与完整作答行
  function completeData(tbl) {
    var parsed = tbl.rows.map(function (r) { return { no: r.no, vals: valsOf(r, tbl.k, true) }; });
    for (var j = 0; j < tbl.k; j++) {
      var any = false;
      for (var r = 0; r < parsed.length; r++) if (parsed[r].vals[j] !== null) { any = true; break; }
      if (!any) fail('第 ' + (j + 1) + ' 项没有任何有效数据，无法分析');
    }
    var complete = parsed.filter(function (p) { return p.vals.every(function (v) { return v !== null; }); });
    return { parsed: parsed, complete: complete };
  }

  function grid(rows) {
    return rows.map(function (r) {
      return r.map(function (v) { return v == null ? '' : String(v); }).join('\t');
    }).join('\n');
  }

  // ---------- 统计辅助 ----------
  function meanOf(a) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  }
  function varianceOf(a) { // 样本方差（n−1）
    if (a.length < 2) fail('计算方差至少需要 2 个数据点');
    var m = meanOf(a), s = 0;
    for (var i = 0; i < a.length; i++) { var d = a[i] - m; s += d * d; }
    return s / (a.length - 1);
  }
  function sdOf(a) { return Math.sqrt(varianceOf(a)); }
  function medianOf(a) {
    var b = a.slice().sort(function (x, y) { return x - y; });
    var n = b.length;
    return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2;
  }
  function pearson(xs, ys) {
    var n = xs.length, mx = meanOf(xs), my = meanOf(ys), sxx = 0, syy = 0, sxy = 0;
    for (var i = 0; i < n; i++) {
      var dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    if (!(sxx > 0) || !(syy > 0)) return null;
    var r = sxy / Math.sqrt(sxx * syy);
    return r > 1 ? 1 : (r < -1 ? -1 : r);
  }

  function alphaEval(a) {
    if (a >= 0.9) return '优秀';
    if (a >= 0.8) return '良好';
    if (a >= 0.7) return '可接受';
    if (a >= 0.6) return '尚可';
    return '不足';
  }
  // rows: 完整作答的数值矩阵；cols: 参与计算的列下标
  function alphaOf(rows, cols) {
    var totals = rows.map(function (r) {
      var s = 0;
      for (var i = 0; i < cols.length; i++) s += r[cols[i]];
      return s;
    });
    var tv = varianceOf(totals);
    if (!(tv > 0)) return null;
    var sv = 0;
    for (var c = 0; c < cols.length; c++) {
      sv += varianceOf(rows.map(function (r) { return r[cols[c]]; }));
    }
    var a = cols.length / (cols.length - 1) * (1 - sv / tv);
    return Number.isFinite(a) ? a : null;
  }

  // 多项选择行解析：每行一名受访者，分号分隔选项，行内重复选项只计一次
  function readMultiRows(input) {
    var lines = linesOf(input);
    if (!lines.length) fail('请输入作答数据（每行一名受访者，选项用分号分隔）');
    if (lines.length > 20000) fail('作答行数过多（最多 20000 行），请分批处理');
    return lines.map(function (line, i) {
      var parts = line.split(/[;；]/).map(function (x) { return x.trim(); });
      var uniq = [];
      for (var p = 0; p < parts.length; p++) {
        if (parts[p] === '') fail('第 ' + (i + 1) + ' 行存在空选项，请检查分号');
        if (uniq.indexOf(parts[p]) < 0) uniq.push(parts[p]);
      }
      return { no: i + 1, options: uniq };
    });
  }

  // 伽马函数对数与正则化上不完全伽马 Q(a,x)，用于卡方分布右尾 p 值
  var LANCZOS = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  function gammaLn(xx) {
    var x = xx, y = xx, tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    var ser = 1.000000000190015;
    for (var j = 0; j < 6; j++) ser += LANCZOS[j] / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  function gammaQ(a, x) {
    if (!(a > 0) || x < 0) return NaN;
    if (x === 0) return 1;
    var q;
    if (x < a + 1) {
      var ap = a, sum = 1 / a, del = sum;
      for (var n = 1; n <= 1000; n++) {
        ap += 1; del *= x / ap; sum += del;
        if (Math.abs(del) < Math.abs(sum) * 1e-15) break;
      }
      q = 1 - sum * Math.exp(-x + a * Math.log(x) - gammaLn(a));
    } else {
      var tiny = 1e-300, b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
      for (var i = 1; i <= 1000; i++) {
        var an = -i * (i - a);
        b += 2;
        d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
        c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
        d = 1 / d;
        var delta = d * c;
        h *= delta;
        if (Math.abs(delta - 1) < 1e-15) break;
      }
      q = Math.exp(-x + a * Math.log(x) - gammaLn(a)) * h;
    }
    return q < 0 ? 0 : (q > 1 ? 1 : q);
  }

  // calc 全局不可用但 add 可用时的等价数值解析兜底
  function registerCalc(id, cat, name, desc, sample, fn) {
    if (typeof calc === 'function') { calc(id, cat, name, desc, sample, fn); return; }
    add(id, cat, name, desc, sample, {
      '计算': function (input) {
        var args = String(input).split(/[,，]/);
        if (args.length !== fn.length) fail('请按顺序输入 ' + fn.length + ' 个数值，用逗号分隔');
        var values = args.map(function (s, i) {
          var t = s.trim();
          if (!NUM_RE.test(t)) fail('第 ' + (i + 1) + ' 项不是有效数字');
          var v = +t;
          if (!Number.isFinite(v)) fail('第 ' + (i + 1) + ' 项数值超出范围');
          return v;
        });
        return fn.apply(null, values);
      }
    });
  }

  // ============================================================
  // 1. 反向计分转换
  // ============================================================
  add('poll-reverse', 'data', '反向计分转换',
    '首行写「最低分,最高分,反向题号…」（如 1,5,2,4 表示 1–5 分、第 2 和第 4 题反向）；其后每行一名受访者各题得分（空值记缺失）。反向题按 最低分+最高分−原分 转换，其余题不变，输出计分后的完整得分表。',
    '1,5,2,4\n4,5,2,4\n2,2,5,5\n5,4,1,2\n3,3,3,',
    { '转换': function (input) {
      var lines = linesOf(input);
      if (lines.length < 2) fail('首行为量表范围与反向题号，其后至少输入 1 行作答数据');
      var cfg = cellsOf(lines[0]);
      if (cfg.length < 3) fail('首行至少写 最低分,最高分,反向题号（如 1,5,2,4）');
      var lo = numOf(cfg[0], '最低分'), hi = numOf(cfg[1], '最高分');
      if (!(lo < hi)) fail('最低分必须小于最高分');
      var rev = [];
      for (var i = 2; i < cfg.length; i++) {
        if (!/^[1-9]\d*$/.test(cfg[i])) fail('反向题号须为正整数：' + cfg[i]);
        var idx = +cfg[i];
        if (!Number.isSafeInteger(idx)) fail('反向题号过大：' + cfg[i]);
        if (rev.indexOf(idx) >= 0) fail('反向题号重复：' + idx);
        rev.push(idx);
      }
      var tbl = buildRows(lines.slice(1), null);
      rev.forEach(function (id) { if (id > tbl.k) fail('反向题号 ' + id + ' 超出实际题数 ' + tbl.k); });
      var out = [['受访者']];
      for (var c = 0; c < tbl.k; c++) out[0].push('题' + (c + 1));
      for (var r = 0; r < tbl.rows.length; r++) {
        var row = tbl.rows[r], vals = valsOf(row, tbl.k, false), lineOut = [r + 1];
        for (var j = 0; j < tbl.k; j++) {
          if (vals[j] === null) { lineOut.push(''); continue; }
          var v = vals[j];
          if (v < lo || v > hi) fail('第 ' + row.no + ' 行第 ' + (j + 1) + ' 题得分 ' + fmt(v, 6) + ' 超出量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6));
          if (rev.indexOf(j + 1) >= 0) v = cleanZero(lo + hi - v);
          lineOut.push(fmt(v, 10));
        }
        out.push(lineOut);
      }
      return '反向题号：' + rev.join('、') + '（共 ' + tbl.rows.length + ' 名受访者、' + tbl.k + ' 个题项）\n' + grid(out);
    } });

  // ============================================================
  // 2. 李克特题项描述统计
  // ============================================================
  add('poll-likert', 'data', '李克特题项描述统计',
    '首行写量表「最低分,最高分」（如 1,5，最高分与最低分至少相差 1）；其后每行一名受访者各题得分（空值记缺失）。逐题输出有效 N、均值、样本标准差、中位数、高分率（≥最高分−1 的占比）及全部有效作答的总均值。',
    '1,5\n4,5,3\n2,4,4\n5,5,2\n3,3,3\n4,,5',
    { '描述统计': function (input) {
      var lines = linesOf(input);
      if (lines.length < 2) fail('首行为量表范围，其后至少输入 1 行作答数据');
      var cfg = cellsOf(lines[0]);
      if (cfg.length !== 2) fail('首行须为「最低分,最高分」（如 1,5）');
      var lo = numOf(cfg[0], '量表最低分'), hi = numOf(cfg[1], '量表最高分');
      if (!(lo < hi)) fail('量表最低分必须小于最高分');
      if (hi - lo < 1) fail('量表最高分与最低分之差须至少为 1（如 1–5）');
      var tbl = buildRows(lines.slice(1), null);
      var cols = [];
      for (var j = 0; j < tbl.k; j++) cols.push([]);
      var totalSum = 0, totalN = 0;
      for (var r = 0; r < tbl.rows.length; r++) {
        var row = tbl.rows[r], vals = valsOf(row, tbl.k, false);
        for (var c = 0; c < tbl.k; c++) {
          if (vals[c] === null) continue;
          if (vals[c] < lo || vals[c] > hi) {
            fail('第 ' + row.no + ' 行第 ' + (c + 1) + ' 题得分 ' + fmt(vals[c], 6) + ' 超出量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6));
          }
          cols[c].push(vals[c]); totalSum += vals[c]; totalN++;
        }
      }
      var names = itemNames(null, tbl.k), out = [['题项', '有效N', '均值', '标准差', '中位数', '高分率']];
      var cut = hi - 1;
      for (var q = 0; q < tbl.k; q++) {
        var a = cols[q];
        if (!a.length) fail('第 ' + (q + 1) + ' 题没有有效作答');
        var high = a.filter(function (v) { return v >= cut - 1e-12; }).length;
        out.push([names[q], a.length, fmt(meanOf(a), 2), a.length >= 2 ? fmt(sdOf(a), 3) : '—', fmt(medianOf(a), 3), pct(high / a.length, 1)]);
      }
      return '量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6) + '，高分界值 ' + fmt(cut, 6) + '\n' + grid(out) +
        '\n总体均值（全部有效作答）= ' + fmt(totalSum / totalN, 2) + '，有效作答 ' + totalN + ' 个';
    } });

  // ============================================================
  // 3. 维度与总分汇总
  // ============================================================
  add('poll-dimension', 'data', '维度与总分汇总',
    '首行写维度定义「维度名=起始题-结束题」，多个用分号分隔（如 满意=1-3;信任=4-6）；其后每行一名受访者各题得分（空值记缺失）。各维度仅用该维度无缺失的样本，输出题数、有效 N、总分均值、题均分；全卷总分仅用所有维度题项均无缺失的样本，未纳入维度的题不计分。',
    '满意=1-3;信任=4-6\n4,5,,4,3,4\n3,4,3,2,3,2\n5,5,4,5,4,5\n2,3,2,3,2,1\n4,4,5,4,5,4',
    { '汇总得分': function (input) {
      var lines = linesOf(input);
      if (lines.length < 2) fail('首行写维度定义，其后至少输入 1 行作答数据');
      var defs = lines[0].split(/[;；]/).map(function (x) { return x.trim(); }).filter(Boolean);
      if (!defs.length) fail('首行至少定义一个维度，如 满意=1-3;信任=4-6');
      var dims = [];
      defs.forEach(function (part) {
        var m = /^([^=＝]+)[=＝](\d+)\s*[-–—~～]\s*(\d+)$/.exec(part);
        if (!m) fail('维度定义格式有误：' + part + '（应为 维度名=起始题-结束题）');
        var name = m[1].trim();
        if (!name) fail('维度名不能为空');
        if (dims.some(function (d) { return d.name === name; })) fail('维度名重复：' + name);
        var a = +m[2], b = +m[3];
        if (a < 1 || b < a) fail('维度「' + name + '」的题号范围无效：' + m[2] + '-' + m[3]);
        dims.push({ name: name, a: a, b: b });
      });
      var tbl = buildRows(lines.slice(1), null);
      dims.forEach(function (d) { if (d.b > tbl.k) fail('维度「' + d.name + '」的结束题 ' + d.b + ' 超出实际题数 ' + tbl.k); });
      for (var x = 0; x < dims.length; x++) {
        for (var y = x + 1; y < dims.length; y++) {
          if (dims[x].a <= dims[y].b && dims[y].a <= dims[x].b) {
            fail('维度「' + dims[x].name + '」与「' + dims[y].name + '」的题号范围重叠');
          }
        }
      }
      var parsed = tbl.rows.map(function (r) { return { no: r.no, vals: valsOf(r, tbl.k, false) }; });
      function scoreOf(vals, d) {
        var s = 0;
        for (var q = d.a - 1; q < d.b; q++) { if (vals[q] === null) return null; s += vals[q]; }
        return s;
      }
      var out = [['维度', '题数', '有效N', '总分均值', '题均分']];
      dims.forEach(function (d) {
        var scores = [];
        parsed.forEach(function (p) { var s = scoreOf(p.vals, d); if (s !== null) scores.push(s); });
        if (!scores.length) fail('维度「' + d.name + '」没有完整作答样本');
        var count = d.b - d.a + 1, m = meanOf(scores);
        out.push([d.name, count, scores.length, fmt(m, 3), fmt(m / count, 3)]);
      });
      var totalItems = 0, totalScores = [];
      dims.forEach(function (d) { totalItems += d.b - d.a + 1; });
      parsed.forEach(function (p) {
        var sum = 0, ok = true;
        for (var q = 0; q < dims.length; q++) {
          var s = scoreOf(p.vals, dims[q]);
          if (s === null) { ok = false; break; }
          sum += s;
        }
        if (ok) totalScores.push(sum);
      });
      if (!totalScores.length) fail('全卷总分没有完整作答样本（所有维度题项均无缺失的问卷为 0 份）');
      var tm = meanOf(totalScores), excluded = parsed.length - totalScores.length;
      out.push(['全卷总分', totalItems, totalScores.length, fmt(tm, 3), fmt(tm / totalItems, 3)]);
      return '各维度按对应题项无缺失的样本计算，全卷口径剔除含缺失问卷 ' + excluded + ' 份\n' + grid(out);
    } });

  // ============================================================
  // 4. Cronbach's α 信度分析
  // ============================================================
  add('poll-reliability', 'data', "Cronbach's α 信度分析",
    '每行一名受访者、每列一个题项（可带表头；空白或非数字按缺失，仅用完整作答行）。至少 2 个题项、2 份完整问卷；输出 Cronbach\'s α、各题均值/样本标准差、CITC（校正项总计相关）、删除该题后的 α，评价为常用参考（≥0.9 优秀、≥0.8 良好、≥0.7 可接受、≥0.6 尚可）。',
    '题1,题2,题3,题4\n4,4,5,4\n3,4,4,3\n5,5,4,5\n2,3,3,2\n4,3,4,4\n3,3,4,3\n4,,4,4',
    { '计算信度': function (input) {
      var tbl = readTable(input, true);
      if (tbl.k < 2) fail('至少需要 2 个题项才能计算 Cronbach\'s α');
      var cd = completeData(tbl), vals = cd.complete.map(function (p) { return p.vals; });
      if (vals.length < 2) {
        fail('完整作答问卷不足 2 份（当前 ' + vals.length + ' 份；已剔除含缺失/非数字的问卷 ' + (cd.parsed.length - cd.complete.length) + ' 份）');
      }
      var k = tbl.k, allCols = [], names = itemNames(tbl.header, k), excluded = cd.parsed.length - vals.length;
      for (var c = 0; c < k; c++) allCols.push(c);
      var alpha = alphaOf(vals, allCols);
      if (alpha === null) fail('总分方差为 0（完整问卷总分无变异），无法计算 Cronbach\'s α');
      var totals = vals.map(function (r) {
        var s = 0; for (var q = 0; q < k; q++) s += r[q]; return s;
      });
      var out = [['题项', '均值', '标准差', 'CITC', '删除后 α']];
      for (var j = 0; j < k; j++) {
        var item = vals.map(function (r) { return r[j]; });
        var rest = vals.map(function (r, i) { return totals[i] - item[i]; });
        var citc = pearson(item, rest);
        var del = null;
        if (k > 2) {
          var cols = allCols.filter(function (q) { return q !== j; });
          del = alphaOf(vals, cols);
        }
        out.push([names[j], fmt(meanOf(item), 3), fmt(sdOf(item), 3), citc === null ? '—' : fmt(citc, 3), del === null ? '—' : fmt(del, 3)]);
      }
      return '有效样本 N = ' + vals.length + '，题项数 k = ' + k + '，剔除不完整/含缺失问卷 ' + excluded + ' 份\n' +
        "Cronbach's α = " + fmt(alpha, 3) + '（' + alphaEval(alpha) + '，常用参考）\n' + grid(out);
    } });

  // ============================================================
  // 5. 奇偶折半信度
  // ============================================================
  add('poll-split-half', 'data', '奇偶折半信度',
    '每行一名受访者、每列一个题项（可带表头；空白或非数字按缺失，仅用完整作答行）。按奇数题（1,3,5…）与偶数题（2,4,6…）拆成两半，输出两半总分的 Pearson r 与 Spearman-Brown 校正信度 2r/(1+r)（假设两半平行）。至少 2 题、2 份完整问卷且两半均有变异。',
    '题1,题2,题3,题4\n4,4,5,4\n3,4,4,3\n5,5,4,5\n2,3,3,2\n4,3,4,4\n3,3,4,3',
    { '折半信度': function (input) {
      var tbl = readTable(input, true);
      if (tbl.k < 2) fail('至少需要 2 个题项才能折半');
      var cd = completeData(tbl), vals = cd.complete.map(function (p) { return p.vals; });
      if (vals.length < 2) {
        fail('完整作答问卷不足 2 份（当前 ' + vals.length + ' 份；已剔除含缺失/非数字的问卷 ' + (cd.parsed.length - cd.complete.length) + ' 份）');
      }
      var oddCols = [], evenCols = [];
      for (var j = 0; j < tbl.k; j++) (j % 2 === 0 ? oddCols : evenCols).push(j);
      var odd = vals.map(function (r) { return oddCols.reduce(function (s, j) { return s + r[j]; }, 0); });
      var even = vals.map(function (r) { return evenCols.reduce(function (s, j) { return s + r[j]; }, 0); });
      var r = pearson(odd, even);
      if (r === null) fail('奇数题或偶数题总分没有变异，无法计算折半信度');
      if (1 + r <= 1e-12) fail('两半总分完全负相关（r = -1），Spearman-Brown 校正无定义');
      var sb = 2 * r / (1 + r);
      if (!Number.isFinite(sb)) fail('折半信度计算结果超出范围');
      return '有效样本 N = ' + vals.length + '，题项数 k = ' + tbl.k + '（奇数题 ' + oddCols.length + ' 题、偶数题 ' + evenCols.length + ' 题），剔除不完整/含缺失问卷 ' + (cd.parsed.length - vals.length) + ' 份\n' +
        '两半总分 Pearson r = ' + fmt(r, 3) + '\n' +
        'Spearman-Brown 折半信度 = ' + fmt(sb, 3) + '（' + alphaEval(sb) + '，常用参考）';
    } });

  // ============================================================
  // 6. 组合信度 CR 与 AVE
  // ============================================================
  add('poll-cr-ave', 'data', '组合信度 CR 与 AVE',
    '输入一个潜变量的标准化因子载荷（0–1 之间，不含端点；逗号、空格或换行分隔，2–100 个），按 CR=(Σλ)²/[(Σλ)²+Σ(1−λ²)]、AVE=Σλ²/[Σλ²+Σ(1−λ²)] 计算组合信度与平均方差抽取量。常用参考：CR≥0.7、AVE≥0.5 较理想，√AVE 可与维度间相关系数比较。',
    '0.78,0.82,0.75,0.80',
    { '计算 CR/AVE': function (input) {
      var tokens = splitTokens(input);
      if (!tokens.length) fail('请输入标准化因子载荷');
      if (tokens.length < 2) fail('至少需要 2 个标准化因子载荷');
      if (tokens.length > 100) fail('标准化载荷过多（最多 100 个）');
      var s1 = 0, s2 = 0;
      for (var i = 0; i < tokens.length; i++) {
        var lam = numOf(tokens[i], '第 ' + (i + 1) + ' 个标准化载荷');
        if (!(lam > 0 && lam < 1)) fail('第 ' + (i + 1) + ' 个标准化载荷须大于 0 且小于 1：' + tokens[i]);
        s1 += lam; s2 += lam * lam;
      }
      var k = tokens.length, sumTheta = k - s2;
      var cr = s1 * s1 / (s1 * s1 + sumTheta), ave = s2 / (s2 + sumTheta), rootAve = Math.sqrt(ave);
      return '标准化载荷个数 = ' + k + '\n' +
        '组合信度 CR = ' + fmt(cr, 3) + '（常用参考 ≥0.7，' + (cr >= 0.7 ? '达到' : '未达到') + '）\n' +
        '平均方差抽取量 AVE = ' + fmt(ave, 3) + '（常用参考 ≥0.5，' + (ave >= 0.5 ? '达到' : '未达到') + '）\n' +
        '√AVE = ' + fmt(rootAve, 3) + '（可与该维度与其他维度的相关系数比较）';
    } });

  // ============================================================
  // 7. 内容效度指数 CVI
  // ============================================================
  add('poll-cvi', 'data', '内容效度指数 CVI',
    '每行一名专家、每列一个题项，按 1–4 分评定相关性（4=非常相关，3=相关，2=不太相关，1=不相关；可带表头，不允许缺失或非整数）。至少 2 名专家、2 个题项。输出各题 I-CVI（评 3 或 4 的专家占比）、S-CVI/Ave（I-CVI 均值）和 S-CVI/UA（全部专家均评 3 或 4 的题项占比）。常用参考：I-CVI≥0.78、S-CVI/Ave≥0.90、S-CVI/UA≥0.80（随专家人数而变化，非统一标准）。',
    '题1,题2,题3,题4\n4,4,4,3\n4,3,4,2\n3,4,3,4\n4,4,4,3\n3,4,2,3',
    { '计算 CVI': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入专家评分矩阵');
      var header = null, start = 0, first = cellsOf(lines[0]);
      if (isHeaderRow(first)) { header = first; start = 1; }
      var dataLines = lines.slice(start);
      if (!dataLines.length) fail('请至少输入 1 名专家的评分');
      var k = header ? header.length : cellsOf(dataLines[0]).length;
      if (k < 2) fail('至少需要 2 个题项');
      if (dataLines.length < 2) fail('至少需要 2 名专家');
      var scores = [];
      for (var i = 0; i < dataLines.length; i++) {
        var cells = cellsOf(dataLines[i]);
        if (cells.length !== k) fail('第 ' + (i + 1) + ' 行有 ' + cells.length + ' 个评分，应与' + (header ? '表头' : '首行') + '一致（共 ' + k + ' 题）');
        var row = [];
        for (var j = 0; j < k; j++) {
          var t = cells[j];
          if (t === '') fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 题评分缺失，CVI 不允许缺失');
          if (!/^[1-4]$/.test(t)) fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 题评分须为 1–4 的整数：' + t);
          row.push(+t);
        }
        scores.push(row);
      }
      var n = scores.length, names = itemNames(header, k), out = [['题项', '评 3–4 分人数', 'I-CVI']], icvis = [], allGood = 0;
      for (var q = 0; q < k; q++) {
        var good = 0;
        for (var e = 0; e < n; e++) if (scores[e][q] >= 3) good++;
        var icvi = good / n;
        icvis.push(icvi);
        if (good === n) allGood++;
        out.push([names[q], good + '/' + n, fmt(icvi, 3)]);
      }
      var ave = meanOf(icvis), ua = allGood / k;
      return '专家数 = ' + n + '，题项数 = ' + k + '\n' + grid(out) + '\n' +
        'S-CVI/Ave = ' + fmt(ave, 3) + '，S-CVI/UA = ' + fmt(ua, 3) + '\n' +
        '常用参考：I-CVI ≥ 0.78、S-CVI/Ave ≥ 0.90、S-CVI/UA ≥ 0.80（随专家人数变化）';
    } });

  // ============================================================
  // 8. 李克特选项分布
  // ============================================================
  add('poll-option-freq', 'data', '李克特选项分布',
    '首行写选项分值列表（严格升序，2–10 个，如 1,2,3,4,5）；其后每行一名受访者各题得分（空值记缺失，非选项分值报错）。逐题输出有效 N 及各选项人数（占该题有效样本的百分比）。',
    '1,2,3,4,5\n4,5,3,4\n2,4,4,3\n5,5,2,5\n3,3,3,2\n4,,5,4',
    { '频数分布': function (input) {
      var lines = linesOf(input);
      if (lines.length < 2) fail('首行为选项分值列表，其后至少输入 1 行作答数据');
      var opts = cellsOf(lines[0]).filter(function (x) { return x !== ''; }).map(function (t, i) { return numOf(t, '第 ' + (i + 1) + ' 个选项分值'); });
      if (opts.length < 2) fail('至少需要 2 个选项分值（如 1,2,3,4,5）');
      if (opts.length > 10) fail('选项分值过多（最多 10 个）');
      for (var o = 1; o < opts.length; o++) {
        if (!(opts[o] > opts[o - 1])) fail('选项分值须严格升序且不重复：' + fmt(opts[o - 1], 6) + ' 后为 ' + fmt(opts[o], 6));
      }
      var tbl = buildRows(lines.slice(1), null), counts = [], validN = [];
      for (var j = 0; j < tbl.k; j++) {
        var arr = [];
        for (var q = 0; q < opts.length; q++) arr.push(0);
        counts.push(arr); validN.push(0);
      }
      for (var r = 0; r < tbl.rows.length; r++) {
        var row = tbl.rows[r], vals = valsOf(row, tbl.k, false);
        for (var c = 0; c < tbl.k; c++) {
          if (vals[c] === null) continue;
          var idx = opts.indexOf(vals[c]);
          if (idx < 0) fail('第 ' + row.no + ' 行第 ' + (c + 1) + ' 题得分 ' + fmt(vals[c], 6) + ' 不在选项分值中（' + opts.map(function (v) { return fmt(v, 6); }).join(', ') + '）');
          counts[c][idx]++; validN[c]++;
        }
      }
      for (var v = 0; v < tbl.k; v++) if (!validN[v]) fail('第 ' + (v + 1) + ' 题没有有效作答');
      var head = ['题项', '有效N'];
      opts.forEach(function (v) { head.push(fmt(v, 6)); });
      var out = [head];
      for (var i = 0; i < tbl.k; i++) {
        var line = ['题' + (i + 1), validN[i]];
        for (var p = 0; p < opts.length; p++) line.push(counts[i][p] + ' (' + pct(counts[i][p] / validN[i], 1) + ')');
        out.push(line);
      }
      return grid(out);
    } });

  // ============================================================
  // 9. 满意度指数（选项频数）
  // ============================================================
  add('poll-satisfaction', 'data', '满意度指数（选项频数）',
    '每行一个满意度选项，按满意程度从低到高排列，格式「选项名,人数」（如 非常不满意,2；可带表头「选项,人数」，人数为非负整数）。输出各选项占比、加权均分、0–100 满意度指数 =（均分−1）/(k−1)×100，以及满意率（最高与次高两档人数占比）。至少 2 个选项、总人数大于 0。',
    '非常不满意,2\n不满意,5\n一般,10\n满意,15\n非常满意,8',
    { '满意度指数': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入各满意度选项及人数');
      var rows = [];
      for (var i = 0; i < lines.length; i++) {
        var parts = lines[i].split(/[,，\t]/).map(function (x) { return x.trim(); });
        if (parts.length !== 2) fail('第 ' + (i + 1) + ' 行格式应为「选项名,人数」（选项名不要含逗号）');
        if (i === 0 && /^(选项|选项名|选项名称|满意度选项)$/.test(parts[0]) && !/^\d+$/.test(parts[1])) continue;
        if (!parts[0]) fail('第 ' + (i + 1) + ' 行选项名不能为空');
        if (!/^\d+$/.test(parts[1])) fail('第 ' + (i + 1) + ' 行人数须为非负整数：' + parts[1]);
        var count = +parts[1];
        if (!Number.isSafeInteger(count)) fail('第 ' + (i + 1) + ' 行人数过大');
        if (rows.some(function (r) { return r.name === parts[0]; })) fail('选项名重复：' + parts[0]);
        rows.push({ name: parts[0], count: count });
      }
      if (rows.length < 2) fail('至少需要 2 个满意度选项');
      if (rows.length > 20) fail('选项过多（最多 20 个）');
      var total = 0, weighted = 0;
      rows.forEach(function (r, idx) { total += r.count; weighted += (idx + 1) * r.count; });
      if (!(total > 0)) fail('总人数须大于 0');
      if (!Number.isFinite(total) || !Number.isFinite(weighted)) fail('人数过大，无法计算');
      var k = rows.length, mean = weighted / total, index = (mean - 1) / (k - 1) * 100;
      var top2 = rows[k - 1].count + rows[k - 2].count;
      var out = [['选项', '人数', '占比', '计分']];
      rows.forEach(function (r, idx) {
        out.push([r.name, r.count, pct(r.count / total, 1), idx + 1]);
      });
      return '有效选项 k = ' + k + '，总人数 N = ' + total + '\n' +
        '加权均分 = ' + fmt(mean, 2) + '（按 1–' + k + ' 计分）\n' +
        '满意度指数 = ' + fmt(index, 1) + ' / 100\n' +
        '满意率（最高与次高两档）= ' + pct(top2 / total, 1) + '\n' + grid(out);
    } });

  // ============================================================
  // 10. NPS 净推荐值
  // ============================================================
  add('poll-nps', 'data', 'NPS 净推荐值',
    '输入 0–10 的推荐意愿评分（整数，逗号、空格或换行分隔）。9–10 分为推荐者，7–8 分为被动者，0–6 分为贬损者；NPS = 推荐者占比 − 贬损者占比（范围 −100 到 100）。至少 1 个有效评分。',
    '10,9,10,9,10,8,7,9,8,6,10,9,7,8,5,10,9,8,7,9',
    { '计算 NPS': function (input) {
      var tokens = splitTokens(input);
      if (!tokens.length) fail('请输入 0–10 的推荐意愿评分');
      if (tokens.length > 200000) fail('评分数量过多（最多 200000 个），请分批处理');
      var promoters = 0, passives = 0, detractors = 0;
      for (var i = 0; i < tokens.length; i++) {
        if (!/^\d+$/.test(tokens[i])) fail('第 ' + (i + 1) + ' 个评分须为 0–10 的整数：' + tokens[i]);
        var v = +tokens[i];
        if (v < 0 || v > 10) fail('第 ' + (i + 1) + ' 个评分须在 0–10 之间：' + tokens[i]);
        if (v >= 9) promoters++; else if (v >= 7) passives++; else detractors++;
      }
      var n = tokens.length, nps = (promoters - detractors) / n * 100;
      return '有效评分 N = ' + n + '\n' +
        '推荐者（9–10 分）：' + promoters + ' 人，' + pct(promoters / n, 1) + '\n' +
        '被动者（7–8 分）：' + passives + ' 人，' + pct(passives / n, 1) + '\n' +
        '贬损者（0–6 分）：' + detractors + ' 人，' + pct(detractors / n, 1) + '\n' +
        'NPS = ' + fmt(nps, 1);
    } });

  // ============================================================
  // 11. 重要性-满意度象限分析（IPA）
  // ============================================================
  add('poll-ipa', 'data', '重要性-满意度象限分析（IPA）',
    '首行写量表「最低分,最高分」（如 1,5）；其后每行一个指标，格式「指标名,重要性均值,满意度均值」（指标名不得含逗号；可带表头，首行后两格均为文字时跳过）。以量表中点 (最低+最高)/2 为分界，≥ 中点记为高：高重要高满意=优势保持，高重要低满意=重点改进，低重要高满意=可能过度，低重要低满意=低优先级。',
    '1,5\n价格,4.6,2.8\n质量,4.8,4.5\n外观,2.8,4.1\n促销,2.5,2.7\n服务,4.2,3.9',
    { '象限分析': function (input) {
      var lines = linesOf(input);
      if (lines.length < 2) fail('首行为量表范围，其后至少输入 1 个指标');
      var cfg = cellsOf(lines[0]);
      if (cfg.length !== 2) fail('首行须为「最低分,最高分」（如 1,5）');
      var lo = numOf(cfg[0], '量表最低分'), hi = numOf(cfg[1], '量表最高分');
      if (!(lo < hi)) fail('量表最低分必须小于最高分');
      var mid = (lo + hi) / 2, start = 1, first = cellsOf(lines[1]);
      if (first.length === 3 && !isNumToken(first[1]) && !isNumToken(first[2])) start = 2;
      if (start >= lines.length) fail('请至少输入 1 个指标（指标名,重要性均值,满意度均值）');
      var names = ['优势保持', '重点改进', '可能过度', '低优先级'], counts = [0, 0, 0, 0];
      var out = [['指标', '重要性', '满意度', '满意度−重要性', '象限']], seen = [];
      for (var i = start; i < lines.length; i++) {
        var cells = cellsOf(lines[i]);
        var no = i - start + 1;
        if (cells.length !== 3) fail('第 ' + no + ' 个指标格式应为「指标名,重要性均值,满意度均值」');
        var name = cells[0];
        if (!name) fail('第 ' + no + ' 个指标名不能为空');
        if (seen.indexOf(name) >= 0) fail('指标名重复：' + name);
        seen.push(name);
        var imp = numOf(cells[1], '第 ' + no + ' 个指标的重要性'), sat = numOf(cells[2], '第 ' + no + ' 个指标的满意度');
        if (imp < lo || imp > hi) fail('指标「' + name + '」的重要性 ' + fmt(imp, 6) + ' 超出量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6));
        if (sat < lo || sat > hi) fail('指标「' + name + '」的满意度 ' + fmt(sat, 6) + ' 超出量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6));
        var q, qi;
        if (imp >= mid && sat >= mid) { q = '优势保持（高重要高满意）'; qi = 0; }
        else if (imp >= mid) { q = '重点改进（高重要低满意）'; qi = 1; }
        else if (sat >= mid) { q = '可能过度（低重要高满意）'; qi = 2; }
        else { q = '低优先级（低重要低满意）'; qi = 3; }
        counts[qi]++;
        out.push([name, fmt(imp, 6), fmt(sat, 6), fmt(cleanZero(sat - imp), 6), q]);
      }
      return '量表范围 ' + fmt(lo, 6) + '–' + fmt(hi, 6) + '，分界中点 ' + fmt(mid, 6) + '（≥ 中点记为高）\n' + grid(out) + '\n' +
        '象限分布：' + names.map(function (n, idx) { return n + ' ' + counts[idx] + ' 个'; }).join('；');
    } });

  // ============================================================
  // 12. 多选频数与普及率
  // ============================================================
  add('poll-multi', 'data', '多选频数与普及率',
    '每行一名受访者（不要表头），选项间用分号（; 或 ；）分隔，空行忽略；行内重复填写同一选项只计一次。输出每个选项的选择人数、响应率（占全部选择次数）和普及率（占有效受访者人数），按选项首次出现顺序排列，并给出人均选择数。',
    '质量;价格;服务\n质量;价格\n价格;服务\n质量;服务\n质量;价格;服务;外观',
    { '多选统计': function (input) {
      var rows = readMultiRows(input), n = rows.length, order = [], cnt = new Map(), totalSel = 0;
      rows.forEach(function (r) {
        r.options.forEach(function (o) {
          if (!cnt.has(o)) { cnt.set(o, 0); order.push(o); }
          cnt.set(o, cnt.get(o) + 1);
          totalSel++;
        });
      });
      var out = [['选项', '选择人数', '响应率', '普及率']];
      order.forEach(function (o) {
        var c = cnt.get(o);
        out.push([o, c, pct(c / totalSel, 1), pct(c / n, 1)]);
      });
      return '有效受访者 N = ' + n + '，选择总次数 = ' + totalSel + '，人均选择 ' + fmt(totalSel / n, 2) + ' 个\n' + grid(out);
    } });

  // ============================================================
  // 13. 多选分组交叉分析
  // ============================================================
  add('poll-multi-cross', 'data', '多选分组交叉分析',
    '每行一名受访者（不要表头），格式「分组,选项1;选项2…」：首个逗号前为分组名（分组名不得含逗号），其余为分号分隔的多选选项，空行忽略；行内重复选项只计一次。输出各组人数，以及每个选项在该组的选择人数、组内普及率（占本组受访者）和全样本普及率。',
    '男,质量;价格\n男,价格;服务\n男,质量;服务;价格\n女,质量;外观\n女,价格;外观;服务',
    { '交叉统计': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入作答数据（每行「分组,选项1;选项2…」）');
      if (lines.length > 20000) fail('作答行数过多（最多 20000 行），请分批处理');
      var groupMap = new Map(), groups = [], totalMap = new Map(), order = [], totalN = 0;
      for (var i = 0; i < lines.length; i++) {
        var m = /^([^,，\t]+)[,，\t](.*)$/.exec(lines[i]);
        if (!m) fail('第 ' + (i + 1) + ' 行格式应为「分组,选项1;选项2…」');
        var gname = m[1].trim(), body = m[2].trim();
        if (!gname) fail('第 ' + (i + 1) + ' 行分组名不能为空');
        if (!body) fail('第 ' + (i + 1) + ' 行未填写选项');
        var parts = body.split(/[;；]/).map(function (x) { return x.trim(); }), uniq = [];
        for (var p = 0; p < parts.length; p++) {
          if (parts[p] === '') fail('第 ' + (i + 1) + ' 行存在空选项，请检查分号');
          if (uniq.indexOf(parts[p]) < 0) uniq.push(parts[p]);
        }
        if (!groupMap.has(gname)) { groupMap.set(gname, { name: gname, n: 0, cnt: new Map() }); groups.push(groupMap.get(gname)); }
        var g = groupMap.get(gname);
        g.n++; totalN++;
        uniq.forEach(function (o) {
          if (!totalMap.has(o)) { totalMap.set(o, 0); order.push(o); }
          totalMap.set(o, totalMap.get(o) + 1);
          g.cnt.set(o, (g.cnt.get(o) || 0) + 1);
        });
      }
      var head = ['选项'];
      groups.forEach(function (g) { head.push(g.name + '人数', g.name + '普及率'); });
      head.push('全样本普及率');
      var out = [head];
      order.forEach(function (o) {
        var line = [o];
        groups.forEach(function (g) { var c = g.cnt.get(o) || 0; line.push(c, pct(c / g.n, 1)); });
        line.push(pct(totalMap.get(o) / totalN, 1));
        out.push(line);
      });
      return '有效受访者 N = ' + totalN + '，分组数 = ' + groups.length + '；各组人数：' +
        groups.map(function (g) { return g.name + ' = ' + g.n; }).join('，') + '\n' + grid(out);
    } });

  // ============================================================
  // 14. 多选组合共现分析
  // ============================================================
  add('poll-multi-combo', 'data', '多选组合共现分析',
    '每行一名受访者（不要表头），选项间用分号（; 或 ；）分隔，空行忽略，行内重复选项只计一次。统计两两选项同时被选择的人数、共现率（同时选择人数 ÷ 至少选择其一的人数）和占全部受访者比例；最多 30 个不同选项，至少 2 个不同选项。',
    '质量;价格;服务\n质量;价格\n价格;服务\n质量;服务\n质量;价格;服务;外观',
    { '共现统计': function (input) {
      var rows = readMultiRows(input), n = rows.length, order = [], index = new Map(), idxRows = [];
      rows.forEach(function (r) {
        var list = [];
        r.options.forEach(function (o) {
          if (!index.has(o)) { index.set(o, order.length); order.push(o); }
          list.push(index.get(o));
        });
        idxRows.push(list);
      });
      var u = order.length;
      if (u < 2) fail('至少需要 2 个不同的选项才能统计共现');
      if (u > 30) fail('不同选项超过 30 个（实际 ' + u + ' 个），两两组合过多，请先合并选项');
      var totals = [], pairCount = new Map();
      for (var a = 0; a < u; a++) totals.push(0);
      idxRows.forEach(function (list) {
        list.forEach(function (a) { totals[a]++; });
        for (var i = 0; i < list.length; i++) {
          for (var j = i + 1; j < list.length; j++) {
            var key = list[i] + ',' + list[j];
            pairCount.set(key, (pairCount.get(key) || 0) + 1);
          }
        }
      });
      var pairs = [];
      for (var p = 0; p < u; p++) {
        for (var q = p + 1; q < u; q++) {
          var both = pairCount.get(p + ',' + q) || 0;
          var union = totals[p] + totals[q] - both;
          pairs.push({ i: p, j: q, both: both, jac: union > 0 ? both / union : 0 });
        }
      }
      pairs.sort(function (x, y) { return y.both - x.both || x.i - y.i || x.j - y.j; });
      var out = [['选项组合', '共现人数', '共现率（占并集）', '占全部受访者']];
      pairs.forEach(function (x) {
        out.push([order[x.i] + ' + ' + order[x.j], x.both, pct(x.jac, 1), pct(x.both / n, 1)]);
      });
      return '有效受访者 N = ' + n + '，不同选项数 = ' + u + '，两两组合数 = ' + pairs.length + '\n' + grid(out);
    } });

  // ============================================================
  // 15. 排序题平均排名
  // ============================================================
  add('poll-rank', 'data', '排序题平均排名',
    '每行一份排序作答（不要表头），按从第 1 名（最偏好）到末名的顺序写选项，用 >（或 ＞、逗号）分隔，空行忽略。每份作答须包含相同的 3–30 个不同选项（顺序可不同）。输出各选项的平均排名（1 为最好）、首位率和前三率，按平均排名升序、并列按首次出现顺序排列。',
    '质量>价格>服务>外观\n价格>质量>服务>外观\n质量>服务>价格>外观\n质量>价格>外观>服务\n价格>质量>外观>服务\n质量>价格>服务>外观',
    { '平均排名': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入排序作答（每行一份，用 > 或逗号分隔选项）');
      if (lines.length > 20000) fail('作答行数过多（最多 20000 行），请分批处理');
      var rows = [];
      for (var i = 0; i < lines.length; i++) {
        if (!/[>＞,，]/.test(lines[i])) fail('第 ' + (i + 1) + ' 行须用 > 或逗号分隔选项');
        var parts = lines[i].split(/\s*[>＞,，]\s*/).map(function (x) { return x.trim(); });
        if (parts.some(function (x) { return x === ''; })) fail('第 ' + (i + 1) + ' 行存在空选项，请检查分隔符');
        var seen = [];
        parts.forEach(function (x) { if (seen.indexOf(x) >= 0) fail('第 ' + (i + 1) + ' 行选项重复：' + x); seen.push(x); });
        rows.push(seen);
      }
      var base = rows[0], k = base.length;
      if (k < 3) fail('每行至少需要 3 个选项（当前 ' + k + ' 个）');
      if (k > 30) fail('每行选项过多（最多 30 个）');
      for (var r = 1; r < rows.length; r++) {
        if (rows[r].length !== k) fail('第 ' + (r + 1) + ' 行有 ' + rows[r].length + ' 个选项，应与首行一致（共 ' + k + ' 个）');
        for (var q = 0; q < rows[r].length; q++) {
          if (base.indexOf(rows[r][q]) < 0) fail('第 ' + (r + 1) + ' 行选项「' + rows[r][q] + '」不在首行选项中，或缺少其他选项');
        }
      }
      var n = rows.length, stats = base.map(function (name, idx) {
        return { name: name, order: idx, sum: 0, first: 0, top3: 0 };
      });
      rows.forEach(function (row) {
        row.forEach(function (name, pos) {
          var s = stats[base.indexOf(name)], rank = pos + 1;
          s.sum += rank;
          if (rank === 1) s.first++;
          if (rank <= 3) s.top3++;
        });
      });
      stats.forEach(function (s) { s.avg = s.sum / n; });
      stats.sort(function (a, b) { return a.avg - b.avg || a.order - b.order; });
      var out = [['名次', '选项', '平均排名', '首位率', '前三率']];
      stats.forEach(function (s, idx) {
        out.push([idx + 1, s.name, fmt(s.avg, 2), pct(s.first / n, 1), pct(s.top3 / n, 1)]);
      });
      return '有效排序 N = ' + n + '，选项数 k = ' + k + '\n' + grid(out);
    } });

  // ============================================================
  // 16. 高低分组区分度
  // ============================================================
  add('poll-discrimination', 'data', '高低分组区分度',
    '每行一名受访者、每列一个题项得分（可带表头；空白或非数字按缺失，仅用完整作答行）。按总分降序取前 27% 为高分组、后 27% 为低分组（每组人数 = round(0.27×N)，至少 2 人；总分并列按原始顺序）。至少 6 份完整问卷、1 个题项。逐题输出两组均值、均值差（高−低）及经验参考（≥1.0 良好、0.5–0.999 一般、0–0.5 偏弱、<0 反向；题项无变异记「无变异」）。',
    '题1,题2,题3\n4,4,3\n5,5,3\n4,3,3\n3,4,2\n5,4,3\n2,3,3\n3,2,2\n1,2,3\n4,4,3\n2,2,2',
    { '区分度分析': function (input) {
      var tbl = readTable(input, true), k = tbl.k;
      if (k < 1) fail('至少需要 1 个题项');
      var cd = completeData(tbl), complete = cd.complete, n = complete.length;
      if (n < 6) fail('至少需要 6 份完整作答（当前 ' + n + ' 份，已剔除含缺失/非数字的问卷 ' + (cd.parsed.length - n) + ' 份）');
      var names = itemNames(tbl.header, k);
      var order = complete.map(function (p, idx) {
        return { idx: idx, total: p.vals.reduce(function (s, v) { return s + v; }, 0) };
      });
      order.sort(function (a, b) { return b.total - a.total || a.idx - b.idx; });
      var g = Math.round(0.27 * n);
      if (g < 2) fail('高/低分组人数不足 2 人，请增加样本量');
      var highIdx = order.slice(0, g).map(function (x) { return x.idx; });
      var lowIdx = order.slice(n - g).map(function (x) { return x.idx; });
      var out = [['题项', '高分组均值', '低分组均值', '均值差（高−低）', '区分度参考']];
      for (var j = 0; j < k; j++) {
        var allVals = complete.map(function (p) { return p.vals[j]; });
        var same = allVals.every(function (v) { return Math.abs(v - allVals[0]) < 1e-12; });
        if (same) { out.push([names[j], '—', '—', '—', '无变异']); continue; }
        var mh = meanOf(highIdx.map(function (i) { return complete[i].vals[j]; }));
        var ml = meanOf(lowIdx.map(function (i) { return complete[i].vals[j]; }));
        var diff = mh - ml, label;
        if (Math.abs(diff) < 1e-9) label = '无区分';
        else if (diff >= 1 - 1e-9) label = '良好';
        else if (diff >= 0.5 - 1e-9) label = '一般';
        else if (diff > 0) label = '偏弱';
        else label = '反向';
        out.push([names[j], fmt(mh, 2), fmt(ml, 2), fmt(cleanZero(diff), 2), label]);
      }
      return '完整作答 N = ' + n + '，高分组 ' + g + ' 人、低分组 ' + g + ' 人（每组 round(0.27×N)，按总分降序；并列按原始顺序）\n' + grid(out) +
        '\n注：区分度分级与 27% 分组为经验做法，结果需结合题项内容判断。';
    } });

  // ============================================================
  // 17. 直线作答筛查
  // ============================================================
  add('poll-straightlining', 'data', '直线作答筛查',
    '每行一名受访者、每列一个量表题项（可带表头；空白或非数字按缺失，仅用完整作答行）。若某份完整问卷在所有题项上得分完全相同（标准差为 0），则标记为直线作答。输出完整样本数、直线作答人数与占比，并列出可疑数据行序号（不含表头，空行忽略）与作答。仅提示可疑，不等同于无效。',
    '题1,题2,题3,题4\n4,4,4,4\n3,4,4,3\n5,5,5,5\n2,3,3,2\n4,3,4,4\n4,3,4,',
    { '直线筛查': function (input) {
      var tbl = readTable(input, true), k = tbl.k;
      if (k < 2) fail('至少需要 2 个题项才能判断直线作答');
      var cd = completeData(tbl), complete = cd.complete, n = complete.length;
      if (!n) fail('没有完整作答问卷（共 ' + cd.parsed.length + ' 行数据均含缺失或非数字）');
      var bad = complete.filter(function (p) {
        var v0 = p.vals[0];
        return p.vals.every(function (v) { return Math.abs(v - v0) < 1e-12; });
      });
      var lines = ['完整作答 N = ' + n + '，剔除含缺失/非数字问卷 ' + (cd.parsed.length - n) + ' 份'];
      if (!bad.length) { lines.push('未发现直线作答（完整问卷在各题项上均有变化）'); return lines.join('\n'); }
      lines.push('直线作答 ' + bad.length + ' 份，占 ' + pct(bad.length / n, 1));
      lines.push('可疑数据行（不含表头，空行忽略）：');
      var out = [['数据行', '作答模式', '各题得分']];
      bad.forEach(function (p) {
        out.push([p.no, '全选 ' + fmt(p.vals[0], 8), p.vals.map(function (v) { return fmt(v, 8); }).join(',')]);
      });
      lines.push(grid(out));
      return lines.join('\n');
    } });

  // ============================================================
  // 18. 样本结构代表性检验（卡方拟合优度）
  // ============================================================
  add('poll-represent', 'data', '样本结构代表性检验',
    '每行一个类别，格式「类别,样本人数,总体占比%」（总体占比为百分数，如 52.5 表示 52.5%；可带表头，首行人数与占比两格均为文字时跳过）。各项总体占比之和须约为 100%，且每类期望人数≥5。检验样本分布与总体构成是否一致：χ²=Σ(观测−期望)²/期望，df=类别数−1，输出 χ²、p 值与 α=0.05 结论。',
    '类别,样本人数,总体占比%\n男,60,50\n女,40,50',
    { '代表性检验': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入各类别的样本人数与总体占比');
      var start = 0, first = cellsOf(lines[0]);
      if (first.length === 3 && first[1] !== '' && first[2] !== '' && !isNumToken(first[1]) && !isNumToken(first[2])) start = 1;
      if (start >= lines.length) fail('请至少输入 1 行类别数据');
      var rows = [], labels = [];
      for (var i = start; i < lines.length; i++) {
        var cells = cellsOf(lines[i]), no = i - start + 1;
        if (cells.length !== 3) fail('第 ' + no + ' 行格式应为「类别,样本人数,总体占比%」');
        var name = cells[0];
        if (!name) fail('第 ' + no + ' 行类别名不能为空');
        if (labels.indexOf(name) >= 0) fail('类别名重复：' + name);
        labels.push(name);
        if (!/^\d+$/.test(cells[1])) fail('第 ' + no + ' 行样本人数须为非负整数：' + cells[1]);
        var count = +cells[1];
        if (!Number.isSafeInteger(count)) fail('第 ' + no + ' 行样本人数过大');
        var share = numOf(cells[2], '第 ' + no + ' 行总体占比');
        if (!(share > 0 && share <= 100)) fail('第 ' + no + ' 行总体占比须大于 0 且不超过 100（百分数）：' + cells[2]);
        rows.push({ name: name, count: count, share: share });
      }
      if (rows.length < 2) fail('至少需要 2 个类别');
      if (rows.length > 50) fail('类别过多（最多 50 个），请先合并类别');
      var shareSum = 0, N = 0;
      rows.forEach(function (r) { shareSum += r.share; N += r.count; });
      if (Math.abs(shareSum - 100) > 0.5) fail('总体占比之和为 ' + fmt(shareSum, 3) + '%，应约为 100%（允许 ±0.5 个百分点）');
      if (!(N > 0)) fail('样本总人数须大于 0');
      var chi2 = 0, out = [['类别', '样本人数', '样本占比', '总体占比', '期望人数', '卡方贡献']];
      rows.forEach(function (r) {
        var expected = N * r.share / 100;
        if (expected < 5 - 1e-12) fail('类别「' + r.name + '」的期望人数 ' + fmt(expected, 2) + ' 小于 5，卡方近似不适用，建议合并类别或增加样本');
        var contrib = (r.count - expected) * (r.count - expected) / expected;
        chi2 += contrib;
        out.push([r.name, r.count, pct(r.count / N, 1), fmt(r.share, 3) + '%', fmt(expected, 2), fmt(contrib, 3)]);
      });
      var df = rows.length - 1, p = gammaQ(df / 2, chi2 / 2);
      if (!Number.isFinite(p)) fail('p 值计算失败，请检查数据规模');
      var pText = p < 0.001 ? 'p < 0.001' : 'p = ' + fmt(p, 4);
      var sig = p < 0.05;
      return grid(out) + '\n\n' +
        '总样本 N = ' + N + '，类别数 = ' + rows.length + '，自由度 df = ' + df + '\n' +
        'χ² = ' + fmt(chi2, 3) + '，' + pText + '\n' +
        '结论（α=0.05）：' + (sig ? '样本结构与总体构成存在显著差异' : '未发现样本结构与总体构成存在显著差异') + '\n' +
        '注：卡方拟合优度为渐近近似，要求各类期望频数≥5。';
    } });

  // ============================================================
  // 19. 加权均值与设计效应
  // ============================================================
  add('poll-weight', 'data', '加权均值与设计效应',
    '每行一名受访者，格式「得分,权重」（权重 >0；逗号、制表符或空格分隔；可带表头，首行两格均为文字时跳过）。输出有效样本量 n、权重和、加权均值、加权总体标准差（除以权重和 Σw）、Kish 设计效应 DEFF = n·Σw²/(Σw)²（等价于 1+权重变异系数²）和有效样本量 n/DEFF。权重无须归一化。',
    '得分,权重\n80,1.0\n90,1.5\n70,0.5\n100,2.0\n60,1.0',
    { '加权统计': function (input) {
      var lines = linesOf(input);
      if (!lines.length) fail('请输入「得分,权重」数据');
      if (lines.length > 20001) fail('数据行过多（最多 20000 行），请分批处理');
      var start = 0, first = cellsOf(lines[0]);
      if (first.length === 2 && first[0] !== '' && first[1] !== '' && !isNumToken(first[0]) && !isNumToken(first[1])) start = 1;
      var dataLines = lines.slice(start);
      if (!dataLines.length) fail('请至少输入 1 行数据');
      var data = [];
      for (var i = 0; i < dataLines.length; i++) {
        var no = i + 1, cells = cellsOf(dataLines[i]);
        if (cells.length !== 2) fail('第 ' + no + ' 行应为「得分,权重」两列（逗号、制表符或空格分隔）');
        var x = numOf(cells[0], '第 ' + no + ' 行得分'), w = numOf(cells[1], '第 ' + no + ' 行权重');
        if (!(w > 0)) fail('第 ' + no + ' 行权重大于 0 才能参与加权计算');
        data.push({ x: x, w: w });
      }
      var n = data.length, sw = 0, swx = 0;
      data.forEach(function (d) { sw += d.w; swx += d.w * d.x; });
      if (!Number.isFinite(sw) || !(sw > 0)) fail('权重总和无效或过大');
      if (!Number.isFinite(swx)) fail('加权和过大，超出可计算范围');
      var wm = swx / sw, swxx = 0, sw2 = 0;
      data.forEach(function (d) {
        var delta = d.x - wm;
        swxx += d.w * delta * delta;
        sw2 += d.w * d.w;
      });
      if (!Number.isFinite(swxx) || !Number.isFinite(sw2)) fail('加权方差或设计效应过大，超出可计算范围');
      var wvar = swxx / sw, wsd = Math.sqrt(wvar), deff = n * sw2 / (sw * sw);
      if (deff < 1 && deff > 1 - 1e-12) deff = 1;
      var neff = n / deff;
      return '有效样本 n = ' + n + '，权重和 Σw = ' + fmt(sw, 6) + '\n' +
        '加权均值 = ' + fmt(wm, 4) + '\n' +
        '加权标准差（加权总体，除以 Σw）= ' + fmt(wsd, 4) + '\n' +
        'Kish 设计效应 DEFF = ' + fmt(deff, 3) + '（= 1 + 权重变异系数²）\n' +
        '有效样本量 n / DEFF = ' + fmt(neff, 2);
    } });

  // ============================================================
  // 20. 比例抽样样本量估算（calc 数值型）
  // ============================================================
  registerCalc('poll-sample-size', 'data', '比例抽样样本量估算',
    '按顺序输入 6 个数值（逗号分隔）：预期比例 p（0–1，保守取 0.5）、置信水平（仅支持 0.90、0.95、0.99）、允许误差 E（百分点，如 3 表示 ±3 个百分点，0–100 不含端点）、总体规模 N（正整数；未知填 0）、设计效应 DEFF（1–100，简单随机抽样取 1）、预计有效回收率（0–1，不含 0，无流失取 1）。计算 n0=z²p(1−p)/E²，有限总体校正 n=n0/[1+(n0−1)/N]，乘 DEFF 后向上取整，再除以回收率并向上取整得到计划发放数。',
    '0.5,0.95,5,10000,1.2,0.8',
    function (p, level, ePercent, N, deff, rr) {
      if (!(p > 0 && p < 1)) fail('预期比例 p 须在 0 到 1 之间（不含端点，保守可取 0.5）');
      var z;
      if (Math.abs(level - 0.9) < 1e-9) z = 1.6448536269514722;
      else if (Math.abs(level - 0.95) < 1e-9) z = 1.959963984540054;
      else if (Math.abs(level - 0.99) < 1e-9) z = 2.5758293035489004;
      else fail('置信水平仅支持 0.90、0.95 或 0.99');
      if (!(ePercent > 0 && ePercent < 100)) fail('允许误差 E 须在 0 到 100 之间（单位为百分点，如 5 表示 ±5 个百分点）');
      if (!Number.isSafeInteger(N) || N < 0) fail('总体规模 N 须为非负整数（未知填 0）');
      if (!(deff >= 1 && deff <= 100)) fail('设计效应 DEFF 须在 1 到 100 之间（简单随机抽样取 1）');
      if (!(rr > 0 && rr <= 1)) fail('预计有效回收率须在 0 到 1 之间（不含 0，无流失取 1）');
      function ceilSafe(x) {
        var r = Math.round(x);
        return Math.abs(x - r) <= 1e-9 * Math.max(1, Math.abs(x)) ? r : Math.ceil(x);
      }
      var E = ePercent / 100;
      var n0 = z * z * p * (1 - p) / (E * E);
      if (!Number.isFinite(n0)) fail('样本量超出可计算范围，请增大允许误差');
      var corrected = N > 0 ? n0 / (1 + (n0 - 1) / N) : n0;
      if (!Number.isFinite(corrected)) fail('有限总体校正结果超出可计算范围');
      var rawEff = corrected * deff;
      if (!Number.isFinite(rawEff) || rawEff > 1e12) fail('所需有效样本量过大，超出可计算范围');
      var nEff = ceilSafe(rawEff);
      var rawInvite = nEff / rr;
      if (!Number.isFinite(rawInvite) || rawInvite > 1e12) fail('计划发放问卷数过大，超出可计算范围');
      var invite = ceilSafe(rawInvite);
      var lines = ['无限总体样本量 n0 = ' + fmt(n0, 2)];
      if (N > 0) lines.push('有限总体校正后样本量 n = ' + fmt(corrected, 2) + '（总体规模 N = ' + N + '）');
      else lines.push('不做有限总体校正（N = 0，视为无限总体）');
      lines.push('设计效应 DEFF = ' + fmt(deff, 3) + ' 校正后所需有效样本 = ' + nEff + ' 份（向上取整）');
      lines.push('按预计有效回收率 ' + fmt(rr * 100, 2) + '% 放大，计划发放问卷 = ' + invite + ' 份（向上取整）');
      if (N > 0 && invite > N) {
        var expected = N * rr;
        lines.push('注意：计划发放数 ' + invite + ' 超过总体规模 ' + N + '，最多发放 ' + N + ' 份，按回收率预计有效样本约 ' + fmt(expected, 2) + ' 份' +
          (expected + 1e-9 < nEff ? '，仍低于所需有效样本 ' + nEff + ' 份，请核对参数或改为普查。' : '。'));
      }
      return lines.join('\n');
    });

  // ============================================================
})();
