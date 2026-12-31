/* regression.js — 回归拟合、残差诊断与预测误差工具（40 项）
 * 浏览器经典脚本 IIFE，无外部依赖、不访问网络、不操作 DOM。
 * 通过全局 add(id, cat, name, desc, sample, actions) 注册，全部归入 ml 分类；
 * id 统一以 regression- 开头，与 analytics.js 的 ana-regression 等已有工具不重复。
 *
 * 约定：
 *   - 数值保留 12 位有效数字；输入均为纯文本，严格校验格式与规模。
 *   - 单变量拟合与诊断的成对数据每行写 x,y（英文逗号或空白分隔）。
 *   - 多变量拟合每行首列为 y，其后为 x1…xp；带参数的工具首行写 key=value。
 *   - 所有异常均为中文 Error；离线运行，样本规模均有上限。
 *
 * 自测：node regression.js
 */
(function (root) {
  'use strict';

  var collected = Object.create(null);
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  /* ---------- 校验、解析与格式化 ---------- */

  var NUMBER_SRC = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  var NUMBER_RE = new RegExp('^' + NUMBER_SRC + '$');
  var LIST_RE = new RegExp('^\\s*' + NUMBER_SRC + '(?:(?:\\s*,\\s*|\\s+)' + NUMBER_SRC + ')*\\s*$');
  var NUMBER_G = new RegExp(NUMBER_SRC, 'g');

  function fail(message) { throw new Error(message); }

  function fmt(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      fail((label || '计算结果') + '不是有限数字，可能超出可计算范围');
    }
    if (Object.is(value, -0)) value = 0;
    if (Number.isInteger(value) && Math.abs(value) < 1e21) return String(value);
    var rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function fmtList(values, label) {
    return values.map(function (v) { return fmt(v, label); }).join(', ');
  }

  function text(input, label) {
    if (typeof input !== 'string') fail('请输入' + label);
    var value = input.trim();
    if (!value) fail('输入不能为空：请输入' + label);
    return value;
  }

  function linesOf(input, label) {
    var value = text(input, label).replace(/\r\n?/g, '\n');
    return value.split('\n').map(function (line) { return line.trim(); }).filter(function (line) { return line.length > 0; });
  }

  function tokenNumber(token, label) {
    if (!NUMBER_RE.test(token)) fail(label + '不是有效数字：' + (token || '（空）'));
    var value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function parsePairLine(line, label) {
    var parts;
    if (line.indexOf(',') >= 0) parts = line.split(',');
    else parts = line.split(/\s+/);
    if (parts.length !== 2) fail(label + '格式有误：每行应为两个数字（如 x,y 或 actual,pred），用英文逗号或空格分隔');
    var first = parts[0].trim(), second = parts[1].trim();
    if (!first || !second) fail(label + '中两个数字都不能为空');
    return [tokenNumber(first, label + '第 1 个数'), tokenNumber(second, label + '第 2 个数')];
  }

  /* 每行一对数字，返回 {a:[], b:[]} */
  function parsePairs(input, label, aName, bName) {
    var lines = linesOf(input, label);
    var a = [], b = [];
    for (var i = 0; i < lines.length; i++) {
      var pair = parsePairLine(lines[i], label + '第 ' + (i + 1) + ' 行');
      a.push(pair[0]);
      b.push(pair[1]);
    }
    if (!a.length) fail('输入不能为空：请输入' + label);
    return { a: a, b: b, n: a.length };
  }

  function parseList(input, label, minCount, maxCount) {
    var value = text(input, label);
    if (/[，、;；]/.test(value)) fail(label + '请使用英文逗号、空格或换行分隔数字');
    if (!LIST_RE.test(value)) fail(label + '格式有误：只能包含数字，用英文逗号、空格或换行分隔');
    var tokens = value.match(NUMBER_G) || [];
    if (tokens.length < minCount) fail(label + '至少需要 ' + minCount + ' 个数字，当前 ' + tokens.length + ' 个');
    if (tokens.length > maxCount) fail(label + '最多支持 ' + maxCount + ' 个数字，当前 ' + tokens.length + ' 个');
    return tokens.map(function (token, index) { return tokenNumber(token, '第 ' + (index + 1) + ' 个数字'); });
  }

  function parseMatrix(input, label, minRows, maxRows, minCols, maxCols) {
    var lines = linesOf(input, label);
    if (lines.length < minRows) fail(label + '至少需要 ' + minRows + ' 行，当前 ' + lines.length + ' 行');
    if (lines.length > maxRows) fail(label + '最多支持 ' + maxRows + ' 行，当前 ' + lines.length + ' 行');
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var cells = lines[i].split(',');
      if (cells.length < minCols) fail(label + '第 ' + (i + 1) + ' 行至少需要 ' + minCols + ' 列');
      if (cells.length > maxCols) fail(label + '第 ' + (i + 1) + ' 行最多支持 ' + maxCols + ' 列');
      if (rows.length && cells.length !== rows[0].length) {
        fail(label + '第 ' + (i + 1) + ' 行有 ' + cells.length + ' 列，与首行的 ' + rows[0].length + ' 列不一致');
      }
      var row = [];
      for (var j = 0; j < cells.length; j++) {
        var token = cells[j].trim();
        if (!token) fail(label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列为空');
        row.push(tokenNumber(token, label + '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列'));
      }
      rows.push(row);
    }
    return { rows: rows, n: rows.length, p: rows[0].length };
  }

  /* 首行 key=value，其余行原样返回 */
  function parseHeaderParam(input, key, label) {
    var lines = linesOf(input, label);
    if (lines.length < 2) fail('首行应为 ' + key + '=数值，其后输入数据');
    var head = lines[0];
    var eq = head.indexOf('=');
    if (eq < 1) fail((label || '参数') + '首行格式应为 ' + key + '=数值');
    var name = head.slice(0, eq).trim();
    var token = head.slice(eq + 1).trim();
    if (name !== key) fail((label || '参数') + '的参数名应为 ' + key + '，首行应写成 ' + key + '=数值');
    if (!token) fail((label || '参数') + ' ' + key + ' 不能为空');
    return { value: tokenNumber(token, (label || '参数') + ' ' + key), rest: lines.slice(1).join('\n') };
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (!(value < 0)) return value;
    fail(label + '不能为负数');
  }

  function checkFiniteValue(value, message) {
    if (!Number.isFinite(value)) fail(message || '数值过大，计算结果超出可计算范围');
    return value;
  }

  function signedLinear(a, b, term) {
    return fmt(a) + (b < 0 ? ' − ' + fmt(-b) : ' + ' + fmt(b)) + '·' + term;
  }

  function polyEquation(coef) {
    var names = ['x', 'x²', 'x³'];
    var expression = fmt(coef[0]);
    for (var i = 1; i < coef.length; i++) {
      expression += coef[i] < 0 ? ' − ' + fmt(-coef[i]) + '·' + names[i - 1] : ' + ' + fmt(coef[i]) + '·' + names[i - 1];
    }
    return expression;
  }

  function median(values) {
    if (!values.length) fail('无法计算空序列的中位数');
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function basicMean(values, label) {
    var sum = 0;
    for (var i = 0; i < values.length; i++) {
      sum += values[i];
      if (!Number.isFinite(sum)) fail(label + '数值过大，累加溢出');
    }
    return sum / values.length;
  }

  function pearson(a, b, label) {
    var n = a.length;
    var ma = basicMean(a, label), mb = basicMean(b, label);
    var saa = 0, sbb = 0, sab = 0;
    for (var i = 0; i < n; i++) {
      var da = a[i] - ma, db = b[i] - mb;
      if (!Number.isFinite(da) || !Number.isFinite(db)) fail(label + '离差溢出');
      saa += da * da; sbb += db * db; sab += da * db;
      if (!Number.isFinite(saa) || !Number.isFinite(sbb) || !Number.isFinite(sab)) fail(label + '平方和溢出');
    }
    if (!(saa > 0)) fail(label + '：第一个序列没有变化，相关系数无定义');
    if (!(sbb > 0)) fail(label + '：第二个序列没有变化，相关系数无定义');
    var r = sab / Math.sqrt(saa * sbb);
    if (!Number.isFinite(r)) fail(label + '相关系数不是有限数字');
    if (r > 1) r = 1;
    if (r < -1) r = -1;
    return r;
  }

  /* 正态分布双侧尾概率的 erfc 近似（Abramowitz & Stegun 7.1.26） */
  function erfc(x) {
    var z = Math.abs(x);
    var t = 1 / (1 + 0.5 * z);
    var ans = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
      t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? ans : 2 - ans;
  }

  /* ---------- 矩阵与最小二乘辅助 ---------- */

  function invertMatrix(matrix, label) {
    var n = matrix.length;
    var i, j;
    var rowMax = [], colMax = [], rowScale = [], colScale = [];
    for (i = 0; i < n; i++) {
      rowMax.push(0); colMax.push(0);
      for (j = 0; j < n; j++) {
        if (!Number.isFinite(matrix[i][j])) fail(label + '矩阵含有非有限数字，无法求逆');
        var av = Math.abs(matrix[i][j]);
        if (av > rowMax[i]) rowMax[i] = av;
        if (av > colMax[j]) colMax[j] = av;
      }
    }
    for (i = 0; i < n; i++) {
      if (!(rowMax[i] > 0) || !(colMax[i] > 0)) fail(label + '矩阵存在全为 0 的行或列（常见原因：常数列），无法求逆');
      rowScale.push(1 / rowMax[i]);
      colScale.push(1 / colMax[i]);
      if (!Number.isFinite(rowScale[i]) || !Number.isFinite(colScale[i])) fail(label + '矩阵数值量级过于极端，无法稳定求逆');
    }
    // 先做行列平衡缩放 B = R·A·C，使各行列量级接近 1，再对 B 做部分主元消元
    var a = [], scale = 0;
    for (i = 0; i < n; i++) {
      a.push([]);
      for (j = 0; j < n; j++) {
        var bv = matrix[i][j] * rowScale[i] * colScale[j];
        if (!Number.isFinite(bv)) fail(label + '矩阵缩放时溢出，无法求逆');
        a[i].push(bv);
        if (Math.abs(bv) > scale) scale = Math.abs(bv);
      }
    }
    if (!(scale > 0)) fail(label + '矩阵全为 0，无法求逆');
    var tol = scale * 1e-12;
    var inv = [];
    for (i = 0; i < n; i++) {
      inv.push([]);
      for (j = 0; j < n; j++) inv[i].push(i === j ? 1 : 0);
    }
    for (var k = 0; k < n; k++) {
      var pivot = k;
      var best = Math.abs(a[k][k]);
      for (i = k + 1; i < n; i++) {
        if (Math.abs(a[i][k]) > best) { best = Math.abs(a[i][k]); pivot = i; }
      }
      if (!(best > tol)) fail(label + '矩阵奇异或接近奇异（常见原因：完全共线性或自变量不足），无法求逆');
      if (pivot !== k) {
        var tmp = a[k]; a[k] = a[pivot]; a[pivot] = tmp;
        tmp = inv[k]; inv[k] = inv[pivot]; inv[pivot] = tmp;
      }
      var div = a[k][k];
      for (j = 0; j < n; j++) { a[k][j] /= div; inv[k][j] /= div; }
      for (i = 0; i < n; i++) {
        if (i === k) continue;
        var factor = a[i][k];
        if (factor === 0) continue;
        for (j = 0; j < n; j++) {
          a[i][j] -= factor * a[k][j];
          inv[i][j] -= factor * inv[k][j];
        }
      }
      for (i = 0; i < n; i++) {
        for (j = 0; j < n; j++) {
          if (!Number.isFinite(a[i][j]) || !Number.isFinite(inv[i][j])) {
            fail(label + '矩阵求逆时数值溢出，请检查数据量级');
          }
        }
      }
    }
    // A⁻¹ = C·B⁻¹·R
    var result = [];
    for (i = 0; i < n; i++) {
      result.push([]);
      for (j = 0; j < n; j++) {
        var v = colScale[i] * inv[i][j] * rowScale[j];
        if (!Number.isFinite(v)) fail(label + '矩阵求逆结果溢出，请检查数据量级');
        result[i].push(v);
      }
    }
    return result;
  }

  function matVec(matrix, vector, label) {
    var out = [];
    for (var i = 0; i < matrix.length; i++) {
      var sum = 0;
      for (var j = 0; j < vector.length; j++) {
        sum += matrix[i][j] * vector[j];
        if (!Number.isFinite(sum)) fail(label + '矩阵乘法溢出');
      }
      out.push(sum);
    }
    return out;
  }

  function evalPredictions(ys, preds, paramCount, label) {
    var n = ys.length;
    var my = basicMean(ys, label);
    var sst = 0, sse = 0;
    for (var i = 0; i < n; i++) {
      var dy = ys[i] - my;
      var e = ys[i] - preds[i];
      if (!Number.isFinite(preds[i]) || !Number.isFinite(e)) fail(label + '预测值或残差溢出');
      sst += dy * dy;
      sse += e * e;
      if (!Number.isFinite(sst) || !Number.isFinite(sse)) fail(label + '平方和溢出，请检查数据量级');
    }
    if (!(sst > 0)) fail('y 没有变化，R² 无定义');
    var df = n - paramCount;
    if (df <= 0) fail(label + '样本数不足，残差自由度为 0，无法估计误差');
    var r2 = 1 - sse / sst;
    if (r2 > 1 && r2 - 1 < 1e-10) r2 = 1;
    if (r2 < 0 && r2 > -1e-10) r2 = 0;
    return {
      sse: sse, sst: sst, r2: r2, df: df,
      adjR2: 1 - (1 - r2) * (n - 1) / df,
      rmse: Math.sqrt(sse / df)
    };
  }

  function fitLine(xs, ys, requireYVar, label) {
    var n = xs.length;
    if (n < 2) fail(label + '至少需要 2 对数据');
    var mx = basicMean(xs, label), my = basicMean(ys, label);
    var sxx = 0, sxy = 0, syy = 0;
    for (var i = 0; i < n; i++) {
      var dx = xs[i] - mx, dy = ys[i] - my;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) fail(label + '数值跨度过大，无法计算离差');
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
      if (!Number.isFinite(sxx) || !Number.isFinite(sxy) || !Number.isFinite(syy)) {
        fail(label + '平方和或交叉积溢出，请检查数据量级');
      }
    }
    if (!(sxx > 0)) fail(label + 'x 没有变化（或全部相同），无法拟合回归直线');
    if (requireYVar && !(syy > 0)) fail(label + 'y 没有变化，R² 无定义');
    var b = sxy / sxx;
    var a = my - b * mx;
    if (!Number.isFinite(a) || !Number.isFinite(b)) fail(label + '回归系数溢出');
    var preds = [], residuals = [];
    for (i = 0; i < n; i++) {
      var pred = a + b * xs[i];
      if (!Number.isFinite(pred)) fail(label + '预测值溢出');
      preds.push(pred);
      residuals.push(ys[i] - pred);
    }
    return {
      n: n, a: a, b: b, mx: mx, my: my, sxx: sxx, sxy: sxy, syy: syy,
      preds: preds, residuals: residuals
    };
  }

  function fitBasis(xs, ys, powers, label) {
    var n = xs.length, p = powers.length;
    if (n < p + 1) fail(label + '至少需要 ' + (p + 1) + ' 对数据，当前 ' + n + ' 对');
    var basis = [];
    var i, j, k;
    for (i = 0; i < n; i++) {
      var row = [];
      for (j = 0; j < p; j++) {
        var value = Math.pow(xs[i], powers[j]);
        if (!Number.isFinite(value)) fail(label + 'x 的幂次溢出，请缩小 x 的量级');
        row.push(value);
      }
      basis.push(row);
    }
    var normal = [], rhs = [];
    for (j = 0; j < p; j++) {
      normal.push([]);
      for (k = 0; k < p; k++) normal[j].push(0);
      rhs.push(0);
    }
    for (i = 0; i < n; i++) {
      for (j = 0; j < p; j++) {
        rhs[j] += basis[i][j] * ys[i];
        if (!Number.isFinite(rhs[j])) fail(label + '正规方程累加溢出，请检查数据量级');
        for (k = 0; k < p; k++) {
          normal[j][k] += basis[i][j] * basis[i][k];
          if (!Number.isFinite(normal[j][k])) fail(label + '正规方程累加溢出，请检查数据量级');
        }
      }
    }
    var inv = invertMatrix(normal, label + '正规方程');
    var coef = matVec(inv, rhs, label);
    var preds = [];
    for (i = 0; i < n; i++) {
      var pred = 0;
      for (j = 0; j < p; j++) pred += coef[j] * basis[i][j];
      if (!Number.isFinite(pred)) fail(label + '预测值溢出');
      preds.push(pred);
    }
    var metrics = evalPredictions(ys, preds, p, label);
    metrics.coef = coef;
    return metrics;
  }

  function readResponseMatrix(input, label, minRows, maxRows, minPred, maxPred) {
    var matrix = parseMatrix(input, label, minRows, maxRows, minPred + 1, maxPred + 1);
    var y = [], rows = [];
    for (var i = 0; i < matrix.n; i++) {
      y.push(matrix.rows[i][0]);
      rows.push(matrix.rows[i].slice(1));
    }
    return { y: y, x: rows, n: matrix.n, p: matrix.rows[0].length - 1 };
  }

  function fitMulti(input, lambda, label) {
    var data = readResponseMatrix(input, label, 3, 300, 1, 6);
    var n = data.n, p = data.p;
    if (n < p + 2) fail(label + '至少需要 p+2=' + (p + 2) + ' 行（p 为自变量个数），当前 ' + n + ' 行');
    var my = basicMean(data.y, label), mx = [];
    var i, j, k;
    for (j = 0; j < p; j++) {
      var col = [];
      for (i = 0; i < n; i++) col.push(data.x[i][j]);
      mx.push(basicMean(col, label));
    }
    var sxx = [], sxy = [];
    for (j = 0; j < p; j++) {
      sxx.push([]);
      for (k = 0; k < p; k++) sxx[j].push(0);
      sxy.push(0);
    }
    var syy = 0;
    for (i = 0; i < n; i++) {
      var dy = data.y[i] - my;
      if (!Number.isFinite(dy)) fail(label + '数值跨度过大');
      syy += dy * dy;
      for (j = 0; j < p; j++) {
        var dxj = data.x[i][j] - mx[j];
        if (!Number.isFinite(dxj)) fail(label + '数值跨度过大');
        sxy[j] += dxj * dy;
        for (k = 0; k < p; k++) {
          var dxk = data.x[i][k] - mx[k];
          sxx[j][k] += dxj * dxk;
        }
      }
    }
    if (!Number.isFinite(syy) || !(syy > 0)) fail(label + 'y 没有变化或平方和溢出，R² 无定义');
    for (j = 0; j < p; j++) {
      sxy[j] += 0;
      if (!Number.isFinite(sxy[j])) fail(label + '交叉积溢出');
      for (k = 0; k < p; k++) {
        if (!Number.isFinite(sxx[j][k])) fail(label + '自变量交叉积溢出');
        if (j === k) sxx[j][k] += lambda;
      }
    }
    var inv = invertMatrix(sxx, label + '自变量中心化矩阵');
    var coef = matVec(inv, sxy, label);
    var intercept = my;
    for (j = 0; j < p; j++) {
      intercept -= coef[j] * mx[j];
      if (!Number.isFinite(coef[j])) fail(label + '回归系数溢出');
    }
    if (!Number.isFinite(intercept)) fail(label + '截距溢出');
    var preds = [];
    for (i = 0; i < n; i++) {
      var pred = intercept;
      for (j = 0; j < p; j++) pred += coef[j] * data.x[i][j];
      if (!Number.isFinite(pred)) fail(label + '预测值溢出');
      preds.push(pred);
    }
    var metrics = evalPredictions(data.y, preds, p + 1, label);
    metrics.coef = coef;
    metrics.intercept = intercept;
    metrics.mx = mx;
    metrics.inv = inv;
    metrics.n = n;
    metrics.p = p;
    return metrics;
  }

  function originalScaleMetrics(ys, predictor, label) {
    var n = ys.length;
    var my = basicMean(ys, label);
    var sst = 0, sse = 0;
    for (var i = 0; i < n; i++) {
      var pred;
      try { pred = predictor(i); } catch (err) { fail(label + '预测值溢出'); }
      if (!Number.isFinite(pred)) fail(label + '预测值溢出');
      var dy = ys[i] - my, e = ys[i] - pred;
      if (!Number.isFinite(dy) || !Number.isFinite(e)) fail(label + '残差溢出');
      sst += dy * dy; sse += e * e;
      if (!Number.isFinite(sst) || !Number.isFinite(sse)) fail(label + '平方和溢出');
    }
    if (!(sst > 0)) fail(label + 'y 没有变化，R² 无定义');
    var r2 = 1 - sse / sst;
    if (r2 > 1 && r2 - 1 < 1e-10) r2 = 1;
    if (r2 < 0 && r2 > -1e-10) r2 = 0;
    return { sse: sse, sst: sst, r2: r2, rmse: Math.sqrt(sse / Math.max(1, n - 2)) };
  }

  /* ======================================================================
   * 一、回归拟合（16 项）
   * ==================================================================== */

  add('regression-piecewise-linear', 'ml', '分段线性回归（已知断点）',
    '首行 knot=断点 c；其后每行 x,y；限 5–200 对；模型 y=a+b₁x+b₂·max(0,x−c)，在 c 处连续，左右斜率分别为 b₁ 与 b₁+b₂；要求 x 在 c 两侧都有样本、y 有变化且设计矩阵满秩；断点必须由用户给定，不自动搜索；x 量级过大时可能溢出或不稳定。',
    'knot=2\n0,1\n1,2\n1.5,2.5\n2,3\n3,5\n4,7\n5,9', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'knot', '分段线性回归');
        var knot = head.value;
        var pairs = parsePairs(head.rest, '成对数据 x,y', 'x', 'y');
        var n = pairs.n;
        if (n < 5) fail('分段线性回归至少需要 5 对数据，当前 ' + n + ' 对');
        if (n > 200) fail('分段线性回归最多支持 200 对数据，当前 ' + n + ' 对');
        var minX = pairs.a[0], maxX = pairs.a[0], i, j;
        for (i = 1; i < n; i++) {
          if (pairs.a[i] < minX) minX = pairs.a[i];
          if (pairs.a[i] > maxX) maxX = pairs.a[i];
        }
        if (!(minX < knot && knot < maxX)) fail('断点 knot 必须严格位于 x 的最小值与最大值之间（两侧都要有样本）');
        var basis = [], normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rhs = [0, 0, 0];
        for (i = 0; i < n; i++) {
          var bx = [1, pairs.a[i], Math.max(0, pairs.a[i] - knot)];
          for (j = 0; j < 3; j++) if (!Number.isFinite(bx[j])) fail('分段线性基函数溢出，请缩小 x 量级');
          basis.push(bx);
          for (j = 0; j < 3; j++) {
            rhs[j] += bx[j] * pairs.b[i];
            for (var k = 0; k < 3; k++) normal[j][k] += bx[j] * bx[k];
          }
        }
        for (j = 0; j < 3; j++) {
          if (!Number.isFinite(rhs[j])) fail('分段线性回归正规方程累加溢出');
          for (k = 0; k < 3; k++) if (!Number.isFinite(normal[j][k])) fail('分段线性回归正规方程累加溢出');
        }
        var coef = matVec(invertMatrix(normal, '分段线性回归正规方程'), rhs, '分段线性回归');
        var preds = [];
        for (i = 0; i < n; i++) {
          var pred = coef[0] * basis[i][0] + coef[1] * basis[i][1] + coef[2] * basis[i][2];
          if (!Number.isFinite(pred)) fail('分段线性回归预测值溢出');
          preds.push(pred);
        }
        var metrics = evalPredictions(pairs.b, preds, 3, '分段线性回归');
        return '分段线性回归（断点 c = ' + fmt(knot) + '）：ŷ = a + b₁·x + b₂·max(0, x−c)；a = ' + fmt(coef[0]) +
          '，b₁ = ' + fmt(coef[1]) + '，b₂ = ' + fmt(coef[2]) + '；左斜率 = ' + fmt(coef[1]) +
          '，右斜率 = ' + fmt(coef[1] + coef[2]) + '；R² = ' + fmt(metrics.r2) + '；调整 R² = ' + fmt(metrics.adjR2) +
          '；RMSE = ' + fmt(metrics.rmse) + '；n = ' + n;
      }
    });

  add('regression-ols-multiple', 'ml', '多元线性回归（OLS）',
    '最小二乘拟合 y=a+Σbj·xj；每行首列为 y、其余为 x1…xp（英文逗号分隔）；p 限 1–6、n 限 p+2–300；要求 y 有变化且自变量矩阵满秩，否则报共线性错误。',
    '6,1,1\n5,2,0\n7,0,2\n10,3,1\n12,1,3\n4,0,1', {
      '计算': function (s) {
        var fit = fitMulti(s, 0, '多元线性回归');
        var terms = ['截距 = ' + fmt(fit.intercept)];
        for (var j = 0; j < fit.p; j++) terms.push('x' + (j + 1) + ' = ' + fmt(fit.coef[j]));
        return '回归系数：' + terms.join('，') + '；R² = ' + fmt(fit.r2) + '；调整 R² = ' + fmt(fit.adjR2) +
          '；RMSE = ' + fmt(fit.rmse) + '；n = ' + fit.n + '，p = ' + fit.p;
      }
    });

  add('regression-poly-quadratic', 'ml', '二次多项式回归',
    '最小二乘拟合 y=a+bx+cx²；每行 x,y；限 4–200 对且至少 3 个不同 x；y 须有变化；数值量级过大时可能因溢出报错。',
    '-2,9\n-1,2\n0,1\n1,6\n2,17', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 4) fail('二次多项式回归至少需要 4 对数据');
        if (pairs.n > 200) fail('二次多项式回归最多支持 200 对数据');
        var fit = fitBasis(pairs.a, pairs.b, [0, 1, 2], '二次多项式回归');
        return '拟合方程：ŷ = ' + polyEquation(fit.coef) + '；R² = ' + fmt(fit.r2) +
          '；调整 R² = ' + fmt(fit.adjR2) + '；RMSE = ' + fmt(fit.rmse) + '；n = ' + pairs.n;
      }
    });

  add('regression-poly-cubic', 'ml', '三次多项式回归',
    '最小二乘拟合 y=a+bx+cx²+dx³；每行 x,y；限 5–150 对且至少 4 个不同 x；y 须有变化；x 过大易溢出。',
    '-2,-23\n-1,-2\n0,1\n1,10\n2,49', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 5) fail('三次多项式回归至少需要 5 对数据');
        if (pairs.n > 150) fail('三次多项式回归最多支持 150 对数据');
        var fit = fitBasis(pairs.a, pairs.b, [0, 1, 2, 3], '三次多项式回归');
        return '拟合方程：ŷ = ' + polyEquation(fit.coef) + '；R² = ' + fmt(fit.r2) + '；调整 R² = ' + fmt(fit.adjR2) +
          '；RMSE = ' + fmt(fit.rmse) + '；n = ' + pairs.n;
      }
    });

  add('regression-exp', 'ml', '指数回归 y=a·e^(bx)',
    '对 ln y 与 x 做最小二乘再还原；每行 x,y；限 3–200 对；要求所有 y>0、x 与 y 均有变化；R² 按原始 y 尺度计算，预测溢出时报错。',
    '0,2\n1,4\n2,8\n3,16', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('指数回归至少需要 3 对数据');
        if (pairs.n > 200) fail('指数回归最多支持 200 对数据');
        var logs = [];
        for (var i = 0; i < pairs.n; i++) {
          positive(pairs.b[i], '第 ' + (i + 1) + ' 个 y');
          logs.push(checkFiniteValue(Math.log(pairs.b[i]), 'ln y 溢出'));
        }
        var fit = fitLine(pairs.a, logs, true, '指数回归');
        var a = Math.exp(fit.a);
        if (!Number.isFinite(a) || !(a > 0)) fail('指数回归的参数 a=exp(截距) 溢出');
        var metrics = originalScaleMetrics(pairs.b, function (i) {
          return a * Math.exp(fit.b * pairs.a[i]);
        }, '指数回归');
        return '拟合方程：ŷ = ' + fmt(a) + '·exp(' + fmt(fit.b) + '·x)；R²（原尺度）= ' + fmt(metrics.r2) +
          '；RMSE = ' + fmt(metrics.rmse) + '；n = ' + pairs.n + '（在 ln y 空间求解）';
      }
    });

  add('regression-power', 'ml', '幂函数回归 y=a·x^b',
    '对 ln y 与 ln x 做最小二乘再还原；每行 x,y；限 3–200 对；要求所有 x>0、y>0 且 x、y 均有变化；R² 按原始 y 尺度计算。',
    '1,3\n2,12\n3,27\n4,48', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('幂函数回归至少需要 3 对数据');
        if (pairs.n > 200) fail('幂函数回归最多支持 200 对数据');
        var lx = [], ly = [];
        for (var i = 0; i < pairs.n; i++) {
          positive(pairs.a[i], '第 ' + (i + 1) + ' 个 x');
          positive(pairs.b[i], '第 ' + (i + 1) + ' 个 y');
          lx.push(checkFiniteValue(Math.log(pairs.a[i]), 'ln x 溢出'));
          ly.push(checkFiniteValue(Math.log(pairs.b[i]), 'ln y 溢出'));
        }
        var fit = fitLine(lx, ly, true, '幂函数回归');
        var a = Math.exp(fit.a);
        if (!Number.isFinite(a) || !(a > 0)) fail('幂函数回归的参数 a=exp(截距) 溢出');
        var metrics = originalScaleMetrics(pairs.b, function (i) {
          var v = a * Math.pow(pairs.a[i], fit.b);
          if (!Number.isFinite(v)) throw new Error('overflow');
          return v;
        }, '幂函数回归');
        return '拟合方程：ŷ = ' + fmt(a) + '·x^(' + fmt(fit.b) + ')；R²（原尺度）= ' + fmt(metrics.r2) +
          '；RMSE = ' + fmt(metrics.rmse) + '；n = ' + pairs.n + '（x、y 均须为正）';
      }
    });

  add('regression-log', 'ml', '对数回归 y=a+b·ln x',
    '以 ln x 为自变量做最小二乘；每行 x,y；限 3–200 对；要求所有 x>0、x 不全相同且 y 有变化；不能处理 x≤0。',
    '1,2\n2,4.1\n4,6.2\n8,8.3', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('对数回归至少需要 3 对数据');
        if (pairs.n > 200) fail('对数回归最多支持 200 对数据');
        var logs = [];
        for (var i = 0; i < pairs.n; i++) {
          positive(pairs.a[i], '第 ' + (i + 1) + ' 个 x');
          logs.push(checkFiniteValue(Math.log(pairs.a[i]), 'ln x 溢出'));
        }
        var fit = fitLine(logs, pairs.b, true, '对数回归');
        var metrics = evalPredictions(pairs.b, fit.preds, 2, '对数回归');
        return '拟合方程：ŷ = ' + signedLinear(fit.a, fit.b, 'ln(x)') + '；R² = ' + fmt(metrics.r2) +
          '；调整 R² = ' + fmt(metrics.adjR2) + '；RMSE = ' + fmt(metrics.rmse) + '；n = ' + pairs.n;
      }
    });

  add('regression-inverse', 'ml', '倒数回归 y=a+b/x',
    '以 1/x 为自变量做最小二乘；每行 x,y；限 3–200 对；要求所有 x≠0、1/x 不全相同且 y 有变化；x 不能为 0。',
    '1,3\n2,2\n4,1.5\n0.5,5\n-1,-1', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('倒数回归至少需要 3 对数据');
        if (pairs.n > 200) fail('倒数回归最多支持 200 对数据');
        var z = [];
        for (var i = 0; i < pairs.n; i++) {
          if (pairs.a[i] === 0) fail('第 ' + (i + 1) + ' 个 x 为 0，倒数回归要求 x≠0');
          z.push(checkFiniteValue(1 / pairs.a[i], '1/x 溢出'));
        }
        var fit = fitLine(z, pairs.b, true, '倒数回归');
        var metrics = evalPredictions(pairs.b, fit.preds, 2, '倒数回归');
        return '拟合方程：ŷ = ' + signedLinear(fit.a, fit.b, '1/x') + '；R² = ' + fmt(metrics.r2) +
          '；调整 R² = ' + fmt(metrics.adjR2) + '；RMSE = ' + fmt(metrics.rmse) + '；n = ' + pairs.n;
      }
    });

  add('regression-through-origin', 'ml', '过原点线性回归',
    '无截距模型 y=bx，b=Σxy/Σx²；每行 x,y；限 2–300 对；Σx²>0 且 Σy²>0；R² 用未中心化平方和 1−SSE/Σy²，可能为负。',
    '1,2.5\n2,5\n3,7.5\n4,10', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 2) fail('过原点回归至少需要 2 对数据');
        if (pairs.n > 300) fail('过原点回归最多支持 300 对数据');
        var sxx = 0, sxy = 0, syy = 0;
        for (var i = 0; i < pairs.n; i++) {
          sxx += pairs.a[i] * pairs.a[i];
          sxy += pairs.a[i] * pairs.b[i];
          syy += pairs.b[i] * pairs.b[i];
          if (!Number.isFinite(sxx) || !Number.isFinite(sxy) || !Number.isFinite(syy)) {
            fail('平方和溢出，请检查数据量级');
          }
        }
        if (!(sxx > 0)) fail('x 全部为 0，无法估计过原点回归系数');
        if (!(syy > 0)) fail('y 全部为 0，未中心化 R² 无定义');
        var b = sxy / sxx;
        if (!Number.isFinite(b)) fail('回归系数溢出');
        var sse = 0;
        for (i = 0; i < pairs.n; i++) {
          var e = pairs.b[i] - b * pairs.a[i];
          if (!Number.isFinite(e)) fail('残差溢出');
          sse += e * e;
        }
        if (!Number.isFinite(sse)) fail('残差平方和溢出');
        var r2 = 1 - sse / syy;
        return '过原点回归：ŷ = ' + fmt(b) + '·x；R²（未中心化）= ' + fmt(r2) + '；SSE = ' + fmt(sse) +
          '；RMSE = ' + fmt(Math.sqrt(sse / (pairs.n - 1))) + '；n = ' + pairs.n;
      }
    });

  add('regression-ridge', 'ml', '岭回归（L2 惩罚）',
    '首行 lambda=非负数；其后每行 y,x1…xp；目标为 SSE+λΣbj²（截距不惩罚，数据中心化）；p 限 1–6、n 限 p+2–300；λ>0 时可缓解共线性，λ=0 要求矩阵满秩。',
    'lambda=0.5\n6,1,1\n5,2,0\n7,0,2\n10,3,1\n12,1,3\n4,0,1', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'lambda', '岭回归');
        var lambda = nonNegative(head.value, '岭回归惩罚系数 lambda');
        var fit = fitMulti(head.rest, lambda, '岭回归');
        var trace = 0;
        for (var j = 0; j < fit.p; j++) trace += fit.inv[j][j];
        var df = fit.p - lambda * trace;
        if (df < 0 && df > -1e-9) df = 0;
        var terms = ['截距 = ' + fmt(fit.intercept)];
        for (j = 0; j < fit.p; j++) terms.push('x' + (j + 1) + ' = ' + fmt(fit.coef[j]));
        return '岭回归（λ = ' + fmt(lambda) + '）：' + terms.join('，') + '；R² = ' + fmt(fit.r2) +
          '；调整 R² = ' + fmt(fit.adjR2) + '；RMSE = ' + fmt(fit.rmse) + '；有效自由度 ≈ ' + fmt(df) +
          '；n = ' + fit.n + '，p = ' + fit.p;
      }
    });

  add('regression-lasso', 'ml', 'Lasso 回归（坐标下降）',
    '首行 lambda=正数；其后每行 y,x1…xp；目标为 SSE/(2n)+λΣ|bj|（截距不惩罚）；p 限 1–6、n 限 p+2–200；固定最多 2000 轮、收敛阈值 1e-9，常数列会报错。',
    'lambda=0.05\n6,1,1\n5,2,0\n7,0,2\n10,3,1\n12,1,3\n4,0,1', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'lambda', 'Lasso 回归');
        var lambda = positive(head.value, 'Lasso 回归惩罚系数 lambda');
        var data = readResponseMatrix(head.rest, 'Lasso 回归', 3, 200, 1, 6);
        var n = data.n, p = data.p;
        if (n < p + 2) fail('Lasso 回归至少需要 p+2=' + (p + 2) + ' 行，当前 ' + n + ' 行');
        var my = basicMean(data.y, 'Lasso 回归'), mx = [];
        var z = [], i, j;
        var xc = [];
        for (i = 0; i < n; i++) xc.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.x[i][j]);
          var m = basicMean(col, 'Lasso 回归');
          mx.push(m);
          var zz = 0;
          for (i = 0; i < n; i++) {
            var d = data.x[i][j] - m;
            if (!Number.isFinite(d)) fail('Lasso 回归自变量离差溢出');
            xc[i][j] = d;
            zz += d * d;
          }
          if (!(zz > 0)) fail('第 ' + (j + 1) + ' 个自变量为常数，Lasso 回归无法识别其系数');
          z.push(zz / n);
        }
        var yc = [], residual = [], beta = [];
        var syy = 0;
        for (i = 0; i < n; i++) {
          var dy = data.y[i] - my;
          if (!Number.isFinite(dy)) fail('Lasso 回归因变量离差溢出');
          yc.push(dy); residual.push(dy); syy += dy * dy;
          beta.push(0);
        }
        if (!(syy > 0)) fail('y 没有变化，Lasso 回归的 R² 无定义');
        var iter = 0, maxDelta = 0;
        for (iter = 1; iter <= 2000; iter++) {
          maxDelta = 0;
          for (j = 0; j < p; j++) {
            var rho = 0;
            for (i = 0; i < n; i++) rho += xc[i][j] * (residual[i] + beta[j] * xc[i][j]);
            rho /= n;
            if (!Number.isFinite(rho)) fail('Lasso 回归坐标更新溢出');
            var updated = Math.abs(rho) <= lambda ? 0 : (rho - (rho > 0 ? lambda : -lambda)) / z[j];
            var diff = updated - beta[j];
            if (Math.abs(diff) > maxDelta) maxDelta = Math.abs(diff);
            if (diff !== 0) {
              for (i = 0; i < n; i++) residual[i] -= diff * xc[i][j];
              beta[j] = updated;
            }
          }
          if (maxDelta < 1e-9) break;
        }
        if (iter > 2000) iter = 2000;
        if (!(maxDelta < 1e-9)) fail('Lasso 坐标下降 2000 轮内未收敛，请减小 λ 或检查数据量级');
        var intercept = my;
        for (j = 0; j < p; j++) intercept -= beta[j] * mx[j];
        if (!Number.isFinite(intercept)) fail('Lasso 回归截距溢出');
        var preds = [];
        for (i = 0; i < n; i++) {
          var pred = intercept;
          for (j = 0; j < p; j++) pred += beta[j] * data.x[i][j];
          if (!Number.isFinite(pred)) fail('Lasso 回归预测值溢出');
          preds.push(pred);
        }
        var metrics = evalPredictions(data.y, preds, p + 1, 'Lasso 回归');
        var nonzero = [];
        var l1 = 0;
        for (j = 0; j < p; j++) {
          l1 += Math.abs(beta[j]);
          if (beta[j] !== 0) nonzero.push('x' + (j + 1) + ' = ' + fmt(beta[j]));
        }
        var objective = metrics.sse / (2 * n) + lambda * l1;
        return 'Lasso 回归（λ = ' + fmt(lambda) + '）：截距 = ' + fmt(intercept) + '；非零系数：' +
          (nonzero.length ? nonzero.join('，') : '无（全部收缩为 0）') + '；R² = ' + fmt(metrics.r2) +
          '；目标函数 = ' + fmt(objective) + '；迭代 ' + iter + ' 轮；n = ' + n + '，p = ' + p;
      }
    });

  add('regression-huber-irls', 'ml', 'Huber 稳健回归（IRLS）',
    '首行 delta=正数；其后每行 x,y；限 3–300 对；用迭代重加权最小二乘拟合 y=a+bx，Huber 阈值 δ；x 须有变化；最多 500 轮，不收敛会报错。',
    'delta=1\n1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,25\n6,12.1\n7,13.9\n8,16.2', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'delta', 'Huber 回归');
        var delta = positive(head.value, 'Huber 阈值 delta');
        var pairs = parsePairs(head.rest, '成对数据 x,y', 'x', 'y');
        var n = pairs.n;
        if (n < 3) fail('Huber 回归至少需要 3 对数据');
        if (n > 300) fail('Huber 回归最多支持 300 对数据');
        var initial = fitLine(pairs.a, pairs.b, false, 'Huber 回归');
        var a = initial.a, b = initial.b, iter = 0, converged = false;
        for (iter = 1; iter <= 500; iter++) {
          var sw = 0, swx = 0, swy = 0;
          for (var i = 0; i < n; i++) {
            var r = pairs.b[i] - (a + b * pairs.a[i]);
            if (!Number.isFinite(r)) fail('Huber 回归残差溢出');
            var w = Math.abs(r) <= delta ? 1 : delta / Math.abs(r);
            sw += w; swx += w * pairs.a[i]; swy += w * pairs.b[i];
            if (!Number.isFinite(sw) || !Number.isFinite(swx) || !Number.isFinite(swy)) fail('Huber 回归加权和溢出');
          }
          var mx = swx / sw, my = swy / sw;
          var wxx = 0, wxy = 0;
          for (i = 0; i < n; i++) {
            var r2 = pairs.b[i] - (a + b * pairs.a[i]);
            var w2 = Math.abs(r2) <= delta ? 1 : delta / Math.abs(r2);
            var dx = pairs.a[i] - mx;
            wxx += w2 * dx * dx;
            wxy += w2 * dx * (pairs.b[i] - my);
          }
          if (!(wxx > 0) || !Number.isFinite(wxx) || !Number.isFinite(wxy)) fail('Huber 回归加权自变量方差无效');
          var newB = wxy / wxx;
          var newA = my - newB * mx;
          if (!Number.isFinite(newA) || !Number.isFinite(newB)) fail('Huber 回归系数溢出');
          var change = Math.max(Math.abs(newA - a), Math.abs(newB - b));
          a = newA; b = newB;
          if (change <= 1e-10 * (1 + Math.abs(a) + Math.abs(b))) { converged = true; break; }
        }
        if (!converged) fail('Huber 回归 500 轮内未收敛，请检查数据量级或调整 delta');
        var loss = 0, outliers = 0;
        for (i = 0; i < n; i++) {
          var e = Math.abs(pairs.b[i] - (a + b * pairs.a[i]));
          if (e <= delta) loss += 0.5 * e * e; else { loss += delta * (e - 0.5 * delta); outliers++; }
        }
        return 'Huber 回归（δ = ' + fmt(delta) + '）：ŷ = ' + fmt(a) + ' + ' + fmt(b) + '·x；Huber 损失和 = ' +
          fmt(loss) + '；超出 δ 的样本数 = ' + outliers + '；迭代 ' + iter + ' 轮；n = ' + n;
      }
    });

  add('regression-theilsen', 'ml', 'Theil–Sen 稳健回归',
    '斜率为所有 xi≠xj 成对斜率的中位数，截距为 yi−b·xi 的中位数；每行 x,y；限 3–150 对；x 须有变化；对离群点稳健，但不适合超大样本。',
    '1,2\n2,4\n3,6\n4,8\n5,100', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        var n = pairs.n;
        if (n < 3) fail('Theil–Sen 回归至少需要 3 对数据');
        if (n > 150) fail('Theil–Sen 回归最多支持 150 对数据');
        var slopes = [];
        for (var i = 0; i < n; i++) {
          for (var j = i + 1; j < n; j++) {
            if (pairs.a[i] !== pairs.a[j]) {
              var slope = (pairs.b[j] - pairs.b[i]) / (pairs.a[j] - pairs.a[i]);
              if (!Number.isFinite(slope)) fail('Theil–Sen 斜率溢出');
              slopes.push(slope);
            }
          }
        }
        if (!slopes.length) fail('所有 x 相同，无法计算 Theil–Sen 斜率');
        var b = median(slopes);
        var intercepts = [];
        for (i = 0; i < n; i++) {
          var a = pairs.b[i] - b * pairs.a[i];
          if (!Number.isFinite(a)) fail('Theil–Sen 截距溢出');
          intercepts.push(a);
        }
        var a0 = median(intercepts);
        return 'Theil–Sen 回归：ŷ = ' + fmt(a0) + ' + ' + fmt(b) + '·x；有效成对斜率数 = ' + slopes.length +
          '；n = ' + n + '（中位数对离群点稳健）';
      }
    });

  add('regression-wls', 'ml', '加权最小二乘回归',
    '每行 x,y,w（w>0 为权重）；限 3–200 行；最小化 Σw(y−a−bx)²；要求 x 加权后有变化、Σw(y−ȳw)²>0；权重过大可能溢出。',
    '1,2,1\n2,4,1\n3,6,4\n4,8,1', {
      '计算': function (s) {
        var data = parseMatrix(s, '加权回归数据 x,y,w', 3, 200, 3, 3);
        var n = data.n, sw = 0, swx = 0, swy = 0, i;
        for (i = 0; i < n; i++) {
          var w = positive(data.rows[i][2], '第 ' + (i + 1) + ' 行权重 w');
          sw += w; swx += w * data.rows[i][0]; swy += w * data.rows[i][1];
          if (!Number.isFinite(sw) || !Number.isFinite(swx) || !Number.isFinite(swy)) fail('加权和溢出');
        }
        var mx = swx / sw, my = swy / sw;
        var wxx = 0, wxy = 0, wyy = 0;
        for (i = 0; i < n; i++) {
          var dx = data.rows[i][0] - mx, dy = data.rows[i][1] - my;
          wxx += data.rows[i][2] * dx * dx;
          wxy += data.rows[i][2] * dx * dy;
          wyy += data.rows[i][2] * dy * dy;
          if (!Number.isFinite(wxx) || !Number.isFinite(wxy) || !Number.isFinite(wyy)) fail('加权平方和溢出');
        }
        if (!(wxx > 0)) fail('x 加权后没有变化，无法拟合加权回归直线');
        if (!(wyy > 0)) fail('y 加权后没有变化，加权 R² 无定义');
        var b = wxy / wxx, a = my - b * mx;
        if (!Number.isFinite(a) || !Number.isFinite(b)) fail('加权回归系数溢出');
        var sse = 0;
        for (i = 0; i < n; i++) {
          var e = data.rows[i][1] - (a + b * data.rows[i][0]);
          if (!Number.isFinite(e)) fail('加权残差溢出');
          sse += data.rows[i][2] * e * e;
        }
        if (!Number.isFinite(sse)) fail('加权残差平方和溢出');
        var r2 = 1 - sse / wyy;
        if (r2 > 1 && r2 - 1 < 1e-10) r2 = 1;
        if (r2 < 0 && r2 > -1e-10) r2 = 0;
        return '加权最小二乘：ŷ = ' + fmt(a) + ' + ' + fmt(b) + '·x；加权 R² = ' + fmt(r2) +
          '；加权 SSE = ' + fmt(sse) + '；n = ' + n;
      }
    });

  add('regression-orthogonal', 'ml', '正交回归（Deming，λ=1）',
    '最小化点到直线的垂直平方距离（假设 x、y 误差方差相等）；每行 x,y；限 3–200 对；要求点不完全重合；若最佳直线为竖直线则无法写成 y=a+bx 并报错。',
    '1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,10.1', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        var n = pairs.n;
        if (n < 3) fail('正交回归至少需要 3 对数据');
        if (n > 200) fail('正交回归最多支持 200 对数据');
        var mx = basicMean(pairs.a, '正交回归'), my = basicMean(pairs.b, '正交回归');
        var sxx = 0, syy = 0, sxy = 0;
        for (var i = 0; i < n; i++) {
          var dx = pairs.a[i] - mx, dy = pairs.b[i] - my;
          sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
          if (!Number.isFinite(sxx) || !Number.isFinite(syy) || !Number.isFinite(sxy)) fail('正交回归平方和溢出');
        }
        if (!(sxx > 0) && !(syy > 0)) fail('所有点重合，无法确定正交回归直线');
        var theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        var c = Math.cos(theta);
        if (Math.abs(c) < 1e-12) fail('最佳正交回归直线为竖直线，无法写成 y=a+bx');
        var b = Math.tan(theta);
        if (!Number.isFinite(b)) fail('正交回归斜率溢出');
        var a = my - b * mx;
        if (!Number.isFinite(a)) fail('正交回归截距溢出');
        return '正交回归（Deming，λ=1）：ŷ = ' + fmt(a) + ' + ' + fmt(b) + '·x；主轴方向角 = ' +
          fmt(theta * 180 / Math.PI) + '°；n = ' + n + '（同时考虑 x、y 误差）';
      }
    });

  add('regression-logistic-simple', 'ml', '一元 Logistic 回归',
    '每行 x,y，y 只能为 0 或 1；限 4–300 行；用 Newton–Raphson 极大似然拟合 logit(p)=a+bx；要求两类都有样本且 x 有变化；完全分离或迭代不收敛会报错。',
    '-3,0\n-2,0\n-1,0\n-0.5,1\n0,0\n0.5,1\n1,0\n1.5,1\n2,1\n3,1', {
      '计算': function (s) {
        var pairs = parsePairs(s, 'Logistic 数据 x,y', 'x', 'y');
        var n = pairs.n;
        if (n < 4) fail('Logistic 回归至少需要 4 行数据');
        if (n > 300) fail('Logistic 回归最多支持 300 行数据');
        var c0 = 0, c1 = 0, i;
        for (i = 0; i < n; i++) {
          if (pairs.b[i] !== 0 && pairs.b[i] !== 1) fail('第 ' + (i + 1) + ' 行标签 y 只能为 0 或 1');
          if (pairs.b[i] === 0) c0++; else c1++;
        }
        if (c0 === 0 || c1 === 0) fail('Logistic 回归要求标签 y 同时包含 0 和 1');
        var xmin = pairs.a[0], xmax = pairs.a[0];
        for (i = 1; i < n; i++) { if (pairs.a[i] < xmin) xmin = pairs.a[i]; if (pairs.a[i] > xmax) xmax = pairs.a[i]; }
        if (!(xmax > xmin)) fail('x 没有变化，Logistic 回归斜率不可识别');
        function logLik(a, b) {
          var sum = 0;
          for (var t = 0; t < n; t++) {
            var z = a + b * pairs.a[t];
            if (!Number.isFinite(z)) return -Infinity;
            var soft = z >= 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z));
            sum += pairs.b[t] * z - soft;
          }
          return sum;
        }
        function sigmoid(z) {
          if (z >= 0) return 1 / (1 + Math.exp(-z));
          var ez = Math.exp(z);
          return ez / (1 + ez);
        }
        var a = 0, b = 0, iter = 0, converged = false;
        for (iter = 1; iter <= 100; iter++) {
          var g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
          for (i = 0; i < n; i++) {
            var z = a + b * pairs.a[i];
            var p = sigmoid(z);
            var w = p * (1 - p);
            g0 += pairs.b[i] - p;
            g1 += pairs.a[i] * (pairs.b[i] - p);
            h00 += w; h01 += pairs.a[i] * w; h11 += pairs.a[i] * pairs.a[i] * w;
          }
          var det = h00 * h11 - h01 * h01;
          if (!Number.isFinite(det) || !(det > 1e-18 * Math.max(1, h00 * h11))) fail('Logistic 回归信息矩阵奇异，无法继续迭代');
          var step0 = (h11 * g0 - h01 * g1) / det;
          var step1 = (h00 * g1 - h01 * g0) / det;
          if (!Number.isFinite(step0) || !Number.isFinite(step1)) fail('Logistic 回归步长溢出，数据可能完全分离');
          var oldLL = logLik(a, b);
          var scale = 1, newA = a, newB = b, newLL = oldLL;
          var accepted = false;
          for (var ls = 0; ls < 60; ls++) {
            newA = a + scale * step0; newB = b + scale * step1;
            newLL = logLik(newA, newB);
            if (Number.isFinite(newLL) && newLL >= oldLL - 1e-12) { accepted = true; break; }
            scale *= 0.5;
          }
          if (!accepted) fail('Logistic 回归线搜索失败，数据可能完全分离');
          var change = Math.max(Math.abs(scale * step0), Math.abs(scale * step1));
          a = newA; b = newB;
          if (change < 1e-10 * (1 + Math.abs(a) + Math.abs(b))) { converged = true; break; }
          if (Math.abs(a) > 60 || Math.abs(b) > 1e6 * Math.max(1, xmax - xmin)) {
            fail('Logistic 回归系数发散，数据可能完全分离');
          }
        }
        if (!converged) fail('Logistic 回归 100 轮内未收敛，数据可能存在完全分离或尺度极端');
        var separated = true;
        for (i = 0; i < n; i++) {
          var zz = a + b * pairs.a[i];
          if (pairs.b[i] === 1) { if (!(zz > 27.631021)) separated = false; }
          else { if (!(zz < -27.631021)) separated = false; }
        }
        if (separated) fail('拟合概率全部过度接近 0 或 1，数据可能存在完全分离');
        var ll = 0, correct = 0;
        for (i = 0; i < n; i++) {
          var zf = a + b * pairs.a[i];
          var pf = sigmoid(zf);
          ll += pairs.b[i] * Math.log(pf) + (1 - pairs.b[i]) * Math.log(1 - pf);
          if ((pf >= 0.5 ? 1 : 0) === pairs.b[i]) correct++;
        }
        if (!Number.isFinite(ll)) fail('Logistic 回归对数似然不是有限数字');
        var out = 'Logistic 回归：logit(p) = ' + fmt(a) + ' + ' + fmt(b) + '·x；对数损失 = ' + fmt(-ll / n) +
          '；训练准确率 = ' + fmt(correct / n) + '；迭代 ' + iter + ' 轮；n = ' + n;
        if (Math.abs(a) > 20 || Math.abs(b) > 20 * Math.max(1, xmax - xmin)) out += '（警告：系数较大，接近分离）';
        return out;
      }
    });

  /* ======================================================================
   * 二、残差诊断（12 项）
   * ==================================================================== */

  function diagnosticLine(input, minN, maxN, needSSE) {
    var pairs = parsePairs(input, '成对数据 x,y', 'x', 'y');
    if (pairs.n < minN) fail('该残差诊断至少需要 ' + minN + ' 对数据，当前 ' + pairs.n + ' 对');
    if (pairs.n > maxN) fail('该残差诊断最多支持 ' + maxN + ' 对数据，当前 ' + pairs.n + ' 对');
    var fit = fitLine(pairs.a, pairs.b, false, '残差诊断');
    var s2 = pairs.n > 2 ? 0 : NaN;
    if (pairs.n > 2) {
      var sse = 0;
      for (var i = 0; i < fit.residuals.length; i++) sse += fit.residuals[i] * fit.residuals[i];
      if (!Number.isFinite(sse)) fail('残差平方和溢出');
      s2 = sse / (pairs.n - 2);
      if (needSSE && !(s2 > 0)) fail('残差平方和为 0（完全拟合），该残差诊断的分母为 0，无法计算');
      fit.sse = sse;
    }
    fit.s2 = s2;
    return fit;
  }

  function leverageOf(fit) {
    var hs = [];
    for (var i = 0; i < fit.n; i++) {
      var dx = fit.xs[i] - fit.mx;
      var h = 1 / fit.n + dx * dx / fit.sxx;
      if (h < 0 && h > -1e-12) h = 0;
      if (h > 1 && h - 1 < 1e-12) h = 1;
      hs.push(h);
    }
    return hs;
  }
  function attachXs(pairs, fit) { fit.xs = pairs.a; return fit; }

  add('regression-residuals', 'ml', 'OLS 残差明细',
    '每行 x,y；限 3–300 对；先用最小二乘拟合 y=a+bx，再逐行输出原始残差 e=y−ŷ；要求 x 有变化；完全拟合时残差全为 0。',
    '1,3\n2,5\n3,7\n4,8', {
      '计算': function (s) {
        var fit = diagnosticLine(s, 3, 300, false);
        var parts = [], sum = 0, sumAbs = 0;
        for (var i = 0; i < fit.n; i++) {
          parts.push((i + 1) + ': ' + fmt(fit.residuals[i]));
          sum += fit.residuals[i];
          sumAbs += Math.abs(fit.residuals[i]);
        }
        if (Math.abs(sum) <= 1e-10 * Math.max(1, sumAbs)) sum = 0;
        return '原始残差 e = y−ŷ（按输入顺序）：' + parts.join('；') + '；残差和 = ' +
          fmt(sum) + '（OLS 含截距时理论上为 0）；n = ' + fit.n;
      }
    });

  add('regression-standardized-residuals', 'ml', '内学生化残差',
    '每行 x,y；限 3–300 对；rᵢ=eᵢ/[s√(1−hᵢ)]，其中 s²=SSE/(n−2)、hᵢ=1/n+(xᵢ−x̄)²/Sxx；要求 x 有变化且 SSE>0；完全拟合会报错。',
    '1,3\n2,5\n3,7\n4,8', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('内学生化残差至少需要 3 对数据');
        if (pairs.n > 300) fail('内学生化残差最多支持 300 对数据');
        var fit = attachXs(pairs, diagnosticLine(s, 3, 300, true));
        var hs = leverageOf(fit), sdev = Math.sqrt(fit.s2), parts = [], maxAbs = 0, maxIdx = 1;
        for (var i = 0; i < fit.n; i++) {
          var denom = Math.sqrt(1 - hs[i]);
          if (!(denom > 0)) fail('第 ' + (i + 1) + ' 个观测的杠杆值过于接近 1，内学生化残差无定义');
          var r = fit.residuals[i] / (sdev * denom);
          if (!Number.isFinite(r)) fail('内学生化残差溢出');
          if (Math.abs(r) > maxAbs) { maxAbs = Math.abs(r); maxIdx = i + 1; }
          parts.push((i + 1) + ': ' + fmt(r));
        }
        return '内学生化残差（按输入顺序）：' + parts.join('；') + '；最大绝对值 = ' + fmt(maxAbs) +
          '（第 ' + maxIdx + ' 个）；n = ' + fit.n;
      }
    });

  add('regression-cooks-distance', 'ml', 'Cook 距离',
    '每行 x,y；限 3–300 对；一元 OLS 的 Dᵢ=eᵢ²/(2s²)·hᵢ/(1−hᵢ)²；要求 x 有变化且 SSE>0；输出最大 Cook 距离、对应行及 Dᵢ>4/n 的强影响点。',
    '1,3\n2,5\n3,7\n4,8', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('Cook 距离至少需要 3 对数据');
        if (pairs.n > 300) fail('Cook 距离最多支持 300 对数据');
        var fit = attachXs(pairs, diagnosticLine(s, 3, 300, true));
        var hs = leverageOf(fit), values = [], flagged = [], maxD = -1, maxIdx = 1;
        for (var i = 0; i < fit.n; i++) {
          if (!(1 - hs[i] > 0)) fail('第 ' + (i + 1) + ' 个观测杠杆值为 1，Cook 距离无定义');
          var d = fit.residuals[i] * fit.residuals[i] * hs[i] / (2 * fit.s2 * (1 - hs[i]) * (1 - hs[i]));
          if (!Number.isFinite(d)) fail('Cook 距离溢出');
          if (d < 0 && d > -1e-12) d = 0;
          values.push(d);
          if (d > 4 / fit.n) flagged.push(i + 1);
          if (d > maxD) { maxD = d; maxIdx = i + 1; }
        }
        return 'Cook 距离（按输入顺序）：' + values.map(function (v, i) { return (i + 1) + ': ' + fmt(v); }).join('；') +
          '；最大 D = ' + fmt(maxD) + '（第 ' + maxIdx + ' 个）；阈值 4/n = ' + fmt(4 / fit.n) +
          '；强影响点：' + (flagged.length ? flagged.join('、') : '无');
      }
    });

  add('regression-leverage', 'ml', '杠杆值诊断',
    '每行 x,y；限 3–300 对；hᵢ=1/n+(xᵢ−x̄)²/Sxx；只依赖 x，不要求 SSE>0；要求 x 有变化；以 hᵢ>2p/n=4/n 标记高杠杆点。',
    '1,2\n2,4\n3,6\n4,8\n10,20', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('杠杆值诊断至少需要 3 对数据');
        if (pairs.n > 300) fail('杠杆值诊断最多支持 300 对数据');
        var fit = attachXs(pairs, fitLine(pairs.a, pairs.b, false, '杠杆值诊断'));
        var hs = leverageOf(fit), flagged = [];
        for (var i = 0; i < hs.length; i++) if (hs[i] > 4 / fit.n) flagged.push(i + 1);
        return '杠杆值 h（按输入顺序）：' + hs.map(function (v, i) { return (i + 1) + ': ' + fmt(v); }).join('；') +
          '；阈值 2p/n = ' + fmt(4 / fit.n) + '；高杠杆点：' + (flagged.length ? flagged.join('、') : '无') +
          '；n = ' + fit.n;
      }
    });

  add('regression-press', 'ml', 'PRESS 与预测 R²',
    '每行 x,y；限 3–300 对；留一残差 eᵢ/(1−hᵢ)，PRESS=Σ[eᵢ/(1−hᵢ)]²，预测 R²=1−PRESS/SST；要求 x、y 有变化；hᵢ 接近 1 会报错。',
    '1,2\n2,4\n3,6\n4,8\n5,11', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 3) fail('PRESS 至少需要 3 对数据');
        if (pairs.n > 300) fail('PRESS 最多支持 300 对数据');
        var fit = attachXs(pairs, fitLine(pairs.a, pairs.b, true, 'PRESS'));
        var hs = leverageOf(fit), press = 0;
        for (var i = 0; i < fit.n; i++) {
          if (!(1 - hs[i] > 0)) fail('第 ' + (i + 1) + ' 个观测杠杆值为 1，留一残差无定义');
          var loo = fit.residuals[i] / (1 - hs[i]);
          press += loo * loo;
          if (!Number.isFinite(press)) fail('PRESS 溢出');
        }
        var predR2 = 1 - press / fit.syy;
        if (predR2 > 1 && predR2 - 1 < 1e-10) predR2 = 1;
        return 'PRESS = ' + fmt(press) + '；预测 R² = ' + fmt(predR2) + '；留一 RMSE = ' +
          fmt(Math.sqrt(press / fit.n)) + '；n = ' + fit.n;
      }
    });

  add('regression-dffits', 'ml', 'DFFITS 影响诊断',
    '每行 x,y；限 4–300 对；DFFITSᵢ=eᵢ√hᵢ/[s(1−hᵢ)]，s²=SSE/(n−2)；要求 x 有变化且 SSE>0；以 |DFFITS|>2√(2/n) 作为经验标记阈值。',
    '1,2\n2,4\n3,6\n4,8\n5,11', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 4) fail('DFFITS 诊断至少需要 4 对数据');
        if (pairs.n > 300) fail('DFFITS 诊断最多支持 300 对数据');
        var fit = attachXs(pairs, diagnosticLine(s, 4, 300, true));
        var hs = leverageOf(fit), sdev = Math.sqrt(fit.s2), threshold = 2 * Math.sqrt(2 / fit.n);
        var maxAbs = -1, maxIdx = 1, flagged = [], values = [];
        for (var i = 0; i < fit.n; i++) {
          if (!(1 - hs[i] > 0)) fail('第 ' + (i + 1) + ' 个观测杠杆值为 1，DFFITS 无定义');
          var d = fit.residuals[i] * Math.sqrt(hs[i]) / (sdev * (1 - hs[i]));
          if (!Number.isFinite(d)) fail('DFFITS 溢出');
          values.push(d);
          if (Math.abs(d) > maxAbs) { maxAbs = Math.abs(d); maxIdx = i + 1; }
          if (Math.abs(d) > threshold) flagged.push(i + 1);
        }
        return 'DFFITS（按输入顺序）：' + values.map(function (v, i) { return (i + 1) + ': ' + fmt(v); }).join('；') +
          '；最大绝对值 = ' + fmt(maxAbs) + '（第 ' + maxIdx + ' 个，方向' + (values[maxIdx - 1] >= 0 ? '为正' : '为负') +
          '）；阈值 2√(2/n) = ' + fmt(threshold) + '；超出阈值的行：' + (flagged.length ? flagged.join('、') : '无');
      }
    });

  add('regression-durbin-watson', 'ml', 'Durbin–Watson 自相关检验',
    '输入一列残差（英文逗号、空格或换行分隔，可带负号）；限 3–2000 个；DW=Σ(eₜ−eₜ₋₁)²/Σeₜ²；要求残差平方和>0；仅检验一阶线性自相关，不适用于缺失或不等间隔序列。',
    '1,-1,2,-2,1,-1', {
      '计算': function (s) {
        var e = parseList(s, '残差序列', 3, 2000);
        var denom = 0, num = 0;
        for (var i = 0; i < e.length; i++) denom += e[i] * e[i];
        if (!(denom > 0) || !Number.isFinite(denom)) fail('残差平方和为 0 或溢出，Durbin–Watson 统计量无定义');
        for (i = 1; i < e.length; i++) {
          var d = e[i] - e[i - 1];
          num += d * d;
        }
        if (!Number.isFinite(num)) fail('差分平方和溢出');
        var dw = num / denom;
        if (dw < 0 && dw > -1e-12) dw = 0;
        return 'Durbin–Watson DW = ' + fmt(dw) + '；近似一阶自相关 r₁ ≈ 1−DW/2 = ' + fmt(1 - dw / 2) +
          '；n = ' + e.length + '（DW 接近 2 表示无明显一阶自相关）';
      }
    });

  add('regression-runs-test', 'ml', '残差游程检验（Runs Test）',
    '输入一列残差；限 8–2000 个，零值会被剔除，剩余序列须同时有正、负残差；按正负号统计游程并用正态近似计算双侧 p 值；小样本或强自相关时近似仅供参考。',
    '1,-1,1,-1,1,-1,1,-1,1,-1', {
      '计算': function (s) {
        var raw = parseList(s, '残差序列', 8, 2000);
        var values = raw.filter(function (v) { return v !== 0; });
        if (values.length < 8) fail('剔除 0 后有效残差至少需要 8 个，当前 ' + values.length + ' 个');
        var n1 = 0, n2 = 0, runs = 1, sign = values[0] > 0 ? 1 : -1, prev = sign;
        if (sign > 0) n1++; else n2++;
        for (var i = 1; i < values.length; i++) {
          var cur = values[i] > 0 ? 1 : -1;
          if (cur > 0) n1++; else n2++;
          if (cur !== prev) { runs++; prev = cur; }
        }
        if (n1 === 0 || n2 === 0) fail('有效残差必须同时包含正值和负值，无法进行游程检验');
        var n = n1 + n2;
        var expected = 1 + 2 * n1 * n2 / n;
        var variance = (2 * n1 * n2 * (2 * n1 * n2 - n)) / (n * n * (n - 1));
        if (!(variance > 0)) fail('游程数方差为 0，无法进行正态近似检验');
        var z = (runs - expected) / Math.sqrt(variance);
        var p = erfc(Math.abs(z) / Math.SQRT2);
        if (p > 1) p = 1;
        return '游程数 R = ' + runs + '（正残差 ' + n1 + ' 个，负残差 ' + n2 + ' 个，剔除 ' + (raw.length - n) +
          ' 个 0）；期望 = ' + fmt(expected) + '；z = ' + fmt(z) + '；双侧 p ≈ ' + fmt(p) +
          '；' + (p < 0.05 ? 'α=0.05 下拒绝随机性' : 'α=0.05 下不拒绝随机性');
      }
    });

  add('regression-vif', 'ml', '方差膨胀因子 VIF',
    '每行给出各自变量 x1…xp（无 y 列，英文逗号分隔）；限 p=2–10、n=4–300；VIFⱼ 为相关矩阵逆的对角元；每个自变量须有变化且相关矩阵满秩，否则报错；VIF>10 标记为高共线性。',
    '1,3,1\n2,3,2\n3,7,4\n4,7,3\n5,11,6\n6,11,5\n7,15,8\n8,15,7', {
      '计算': function (s) {
        var data = parseMatrix(s, '自变量矩阵', 4, 300, 2, 10);
        var n = data.n, p = data.p, i, j, k;
        var means = [], sds = [], z = [];
        for (i = 0; i < n; i++) z.push([]);
        for (j = 0; j < p; j++) {
          var col = [];
          for (i = 0; i < n; i++) col.push(data.rows[i][j]);
          var m = basicMean(col, 'VIF');
          var ss = 0;
          for (i = 0; i < n; i++) {
            var d = col[i] - m;
            ss += d * d;
            z[i][j] = d;
          }
          if (!(ss > 0) || !Number.isFinite(ss)) fail('第 ' + (j + 1) + ' 个自变量为常数或平方和溢出，VIF 无定义');
          means.push(m); sds.push(Math.sqrt(ss));
        }
        var corr = [];
        for (j = 0; j < p; j++) {
          corr.push([]);
          for (k = 0; k < p; k++) {
            var sum = 0;
            for (i = 0; i < n; i++) sum += z[i][j] * z[i][k];
            if (!Number.isFinite(sum)) fail('VIF 相关矩阵计算溢出');
            var val = sum / (sds[j] * sds[k]);
            if (Math.abs(val) > 1) val = val > 0 ? 1 : -1;
            corr[j][k] = val;
          }
        }
        var inv = invertMatrix(corr, '自变量相关矩阵');
        var vifs = [], high = [];
        for (j = 0; j < p; j++) {
          var v = inv[j][j];
          if (v < 1 && v > 1 - 1e-9) v = 1;
          if (!(v >= 1) || !Number.isFinite(v)) fail('VIF 计算出现异常值，相关矩阵可能接近奇异');
          vifs.push(v);
          if (v > 10) high.push('x' + (j + 1));
        }
        return 'VIF：' + vifs.map(function (v, idx) { return 'x' + (idx + 1) + ' = ' + fmt(v); }).join('，') +
          '；最大 VIF = ' + fmt(Math.max.apply(null, vifs)) + '；VIF>10 的高共线性变量：' +
          (high.length ? high.join('、') : '无') + '；n = ' + n + '，p = ' + p;
      }
    });

  add('regression-residual-x2-corr', 'ml', '残差–x² 相关（曲率诊断）',
    '每行 x,y；限 4–300 对；先作 OLS 直线拟合，再计算残差 e=y−ŷ 与 x² 的皮尔逊相关系数 r（并给出 r²）；要求 x、y 有变化、SSE>0 且 x² 有变化（x 不能只取 ±a 或全相同）；r 只是遗漏二次项的方向性诊断，不是正式显著性检验。',
    '-2,4\n-1,1\n0,0\n1,1\n2,5', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 4) fail('残差–x² 相关诊断至少需要 4 对数据');
        if (pairs.n > 300) fail('残差–x² 相关诊断最多支持 300 对数据');
        var fit = fitLine(pairs.a, pairs.b, true, '残差–x² 相关诊断');
        var sse = 0, xs2 = [], i;
        for (i = 0; i < pairs.n; i++) {
          sse += fit.residuals[i] * fit.residuals[i];
          var sq = pairs.a[i] * pairs.a[i];
          if (!Number.isFinite(sq)) fail('x² 溢出，请缩小 x 量级');
          xs2.push(sq);
        }
        if (!Number.isFinite(sse)) fail('残差平方和溢出');
        if (!(sse > 0)) fail('残差平方和为 0（完全拟合），残差无变化，曲率诊断无定义');
        var r = pearson(fit.residuals, xs2, '残差–x² 相关');
        return '残差与 x² 的皮尔逊相关系数 r = ' + fmt(r) + '；r² = ' + fmt(r * r) + '；n = ' + pairs.n +
          '（|r| 越大越提示遗漏二次项；r>0 表示两端残差偏正，r<0 表示两端残差偏负；仅为方向性诊断）';
      }
    });

  add('regression-breusch-pagan', 'ml', 'Breusch–Pagan 异方差检验',
    '每行 x,y；限 4–300 对；先做 OLS，再将残差平方对 x 回归，LM=n·R²_aux，p≈exp(−LM/2)（χ²₁ 近似）；要求 x 有变化且 SSE>0；辅助回归无变异时 LM=0、p=1。',
    '1,0\n2,3\n3,2\n4,5\n5,3\n6,8\n7,4\n8,11\n9,5\n10,14', {
      '计算': function (s) {
        var pairs = parsePairs(s, '成对数据 x,y', 'x', 'y');
        if (pairs.n < 4) fail('Breusch–Pagan 检验至少需要 4 对数据');
        if (pairs.n > 300) fail('Breusch–Pagan 检验最多支持 300 对数据');
        var fit = fitLine(pairs.a, pairs.b, false, 'Breusch–Pagan 检验');
        var sq = fit.residuals.map(function (r) { return r * r; });
        var sse0 = sq.reduce(function (a, b) { return a + b; }, 0);
        if (!(sse0 > 0)) fail('残差平方和为 0（完全拟合），Breusch–Pagan 检验无定义');
        var aux = fitLine(pairs.a, sq, false, '辅助回归');
        var meanSq = basicMean(sq, '辅助回归');
        var sst = 0, sse = 0;
        for (var i = 0; i < pairs.n; i++) {
          var dy = sq[i] - meanSq;
          var e = sq[i] - aux.preds[i];
          sst += dy * dy; sse += e * e;
          if (!Number.isFinite(sst) || !Number.isFinite(sse)) fail('辅助回归平方和溢出');
        }
        var r2aux = sst > 0 ? 1 - sse / sst : 0;
        if (r2aux < 0 && r2aux > -1e-10) r2aux = 0;
        var lm = pairs.n * r2aux;
        if (lm < 0 && lm > -1e-10) lm = 0;
        if (!Number.isFinite(lm)) fail('LM 统计量溢出');
        var p = Math.exp(-lm / 2);
        return 'Breusch–Pagan LM = ' + fmt(lm) + '；辅助 R² = ' + fmt(r2aux) + '；p ≈ ' + fmt(p) + '；' +
          (p < 0.05 ? 'α=0.05 下存在异方差迹象' : 'α=0.05 下未发现显著异方差') + '；n = ' + pairs.n;
      }
    });

  add('regression-cusum-residuals', 'ml', '残差累积和（CUSUM）',
    '输入一列残差；限 3–2000 个；按样本均值与样本标准差（n−1）标准化后计算累积和，报告最大绝对偏移；以 0.948√(n−1) 作为 5% 渐近参考线；序列须有变化。',
    '-1,-1,-1,1,1,1,1,1,1,1', {
      '计算': function (s) {
        var e = parseList(s, '残差序列', 3, 2000);
        var n = e.length, m = basicMean(e, 'CUSUM');
        var ss = 0;
        for (var i = 0; i < n; i++) {
          var d = e[i] - m;
          ss += d * d;
          if (!Number.isFinite(ss)) fail('残差平方和溢出');
        }
        if (!(ss > 0)) fail('残差没有变化，CUSUM 标准化无定义');
        var sd = Math.sqrt(ss / (n - 1));
        var cum = 0, maxAbs = -1, maxIdx = 1;
        var values = [];
        for (i = 0; i < n; i++) {
          cum += (e[i] - m) / sd;
          if (!Number.isFinite(cum)) fail('累积和溢出');
          values.push(cum);
          if (Math.abs(cum) > maxAbs) { maxAbs = Math.abs(cum); maxIdx = i + 1; }
        }
        var crit = 0.948 * Math.sqrt(n - 1);
        return '标准化残差累积和：' + values.map(function (v, idx) { return (idx + 1) + ': ' + fmt(v); }).join('；') +
          '；最大绝对偏移 = ' + fmt(maxAbs) + '（第 ' + maxIdx + ' 个）；5% 渐近参考线 = ' + fmt(crit) + '；' +
          (maxAbs > crit ? '超出参考线，提示残差存在漂移' : '未超出参考线') + '；n = ' + n;
      }
    });

  /* ======================================================================
   * 三、预测误差（12 项）
   * ==================================================================== */

  function parseScorePairs(input, label) {
    var pairs = parsePairs(input, label, '实际值 y', '预测值 ŷ');
    return { y: pairs.a, f: pairs.b, n: pairs.n };
  }

  add('regression-nrmse-range', 'ml', '极差归一化 RMSE（NRMSE）',
    '每行 actual,pred；限 2–2000 行；NRMSE=RMSE/[max(y)−min(y)]，其中 RMSE=√mean((y−ŷ)²)；要求实际值极差>0；结果无量纲、便于跨序列比较，但极差易受离群值影响；不要与“除以均值/标准差”的 NRMSE 定义混用。',
    '1,1.5\n2,2\n3,2.5\n4,5', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'NRMSE 数据');
        if (d.n < 2) fail('NRMSE 至少需要 2 行数据');
        if (d.n > 2000) fail('NRMSE 最多支持 2000 行数据');
        var sum = 0, mn = d.y[0], mx = d.y[0];
        for (var i = 0; i < d.n; i++) {
          var e = d.y[i] - d.f[i];
          sum += e * e;
          if (d.y[i] < mn) mn = d.y[i];
          if (d.y[i] > mx) mx = d.y[i];
        }
        if (!Number.isFinite(sum)) fail('平方误差和溢出');
        var range = mx - mn;
        if (!Number.isFinite(range) || !(range > 0)) fail('实际值极差为 0 或溢出（全部相同），NRMSE 无定义');
        var rmse = Math.sqrt(sum / d.n);
        return 'NRMSE（极差归一化）= ' + fmt(rmse / range) + '；RMSE = ' + fmt(rmse) + '；实际值极差 = ' +
          fmt(range) + '；n = ' + d.n + '（无量纲，越小越好）';
      }
    });

  add('regression-mse', 'ml', '均方误差 MSE',
    '每行 actual,pred；限 1–2000 行；MSE=mean((y−ŷ)²)，量纲为 y 的平方；对大误差敏感，不直接反映方向。',
    '1,1.5\n2,2\n3,2.5\n4,5', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'MSE 数据');
        if (d.n > 2000) fail('MSE 最多支持 2000 行数据');
        var sum = 0;
        for (var i = 0; i < d.n; i++) {
          var e = d.y[i] - d.f[i];
          sum += e * e;
        }
        if (!Number.isFinite(sum)) fail('平方误差和溢出');
        return 'MSE = ' + fmt(sum / d.n) + '；n = ' + d.n + '（量纲为实际值 y 的平方）';
      }
    });

  add('regression-msle', 'ml', '均方对数误差 MSLE',
    '每行 actual,pred；限 1–2000 行；MSLE=mean[(ln(1+y)−ln(1+ŷ))²]，RMSLE 为其平方根；要求所有 y>−1 且 ŷ>−1；对低估的惩罚重于高估，且要求两列同量纲、不能含 −1 及以下的值，通常用于非负右偏数据。',
    '1,1.5\n2,2\n3,2.5\n4,5', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'MSLE 数据');
        if (d.n > 2000) fail('MSLE 最多支持 2000 行数据');
        var sum = 0;
        for (var i = 0; i < d.n; i++) {
          if (!(d.y[i] > -1)) fail('第 ' + (i + 1) + ' 行实际值 y 必须大于 −1，否则 ln(1+y) 无定义');
          if (!(d.f[i] > -1)) fail('第 ' + (i + 1) + ' 行预测值 ŷ 必须大于 −1，否则 ln(1+ŷ) 无定义');
          var diff = Math.log1p(d.y[i]) - Math.log1p(d.f[i]);
          sum += diff * diff;
          if (!Number.isFinite(sum)) fail('MSLE 累加溢出');
        }
        var msle = sum / d.n;
        return 'MSLE = ' + fmt(msle) + '；RMSLE = ' + fmt(Math.sqrt(msle)) + '；n = ' + d.n +
          '（要求 y、ŷ>−1；低估惩罚更重）';
      }
    });

  add('regression-medae', 'ml', '中位绝对误差 MedAE',
    '每行 actual,pred；限 1–2000 行；MedAE=median(|y−ŷ|)，偶数个取中间两数均值；比 MAE 更抗离群值，但不处处可微。',
    '1,2\n2,2.5\n3,6\n4,4.2', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'MedAE 数据');
        if (d.n > 2000) fail('MedAE 最多支持 2000 行数据');
        var errors = [];
        for (var i = 0; i < d.n; i++) errors.push(Math.abs(d.y[i] - d.f[i]));
        return 'MedAE = ' + fmt(median(errors)) + '；n = ' + d.n + '（按绝对值排序取中位数）';
      }
    });

  add('regression-theil-u1', 'ml', '泰尔 U1 预测精度',
    '每行 actual,pred；限 1–2000 行；U1=√Σ(y−ŷ)²/[√Σy²+√Σŷ²]，范围 0–1（0 为完全一致，1 为最差）；要求实际值与预测值不能全为 0；对量纲不敏感、不会因单个接近 0 的实际值而爆炸，但不反映误差方向，也不是百分比误差。',
    '100,110\n200,190\n50,55', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'Theil U1 数据');
        if (d.n > 2000) fail('Theil U1 最多支持 2000 行数据');
        var se = 0, sy = 0, sf = 0;
        for (var i = 0; i < d.n; i++) {
          var e = d.y[i] - d.f[i];
          se += e * e; sy += d.y[i] * d.y[i]; sf += d.f[i] * d.f[i];
          if (!Number.isFinite(se) || !Number.isFinite(sy) || !Number.isFinite(sf)) fail('Theil U1 平方和溢出');
        }
        if (!(sy > 0) && !(sf > 0)) fail('实际值与预测值全为 0，Theil U1 的分母为 0');
        var u = Math.sqrt(se) / (Math.sqrt(sy) + Math.sqrt(sf));
        if (u > 1 && u - 1 < 1e-10) u = 1;
        if (!Number.isFinite(u)) fail('Theil U1 不是有限数字');
        return 'Theil U1 = ' + fmt(u) + '；n = ' + d.n + '（0 = 完全一致，1 = 最差；对量纲不敏感）';
      }
    });

  add('regression-smape', 'ml', '对称平均绝对百分比误差 sMAPE',
    '每行 actual,pred；限 1–2000 行；sMAPE=(100/n)Σ 2|y−ŷ|/(|y|+|ŷ|)%；当 y=ŷ=0 时该项按 0% 计（并给出计数）；分母接近 0 时结果不稳定。',
    '100,110\n200,190\n50,55', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'sMAPE 数据');
        if (d.n > 2000) fail('sMAPE 最多支持 2000 行数据');
        var sum = 0, zeroBoth = 0;
        for (var i = 0; i < d.n; i++) {
          var denom = Math.abs(d.y[i]) + Math.abs(d.f[i]);
          if (denom === 0) { zeroBoth++; continue; }
          sum += 2 * Math.abs(d.y[i] - d.f[i]) / denom;
          if (!Number.isFinite(sum)) fail('对称百分比误差累加溢出');
        }
        return 'sMAPE = ' + fmt(sum * 100 / d.n) + ' %；n = ' + d.n + '；y 与 ŷ 同时为 0 的行数 = ' + zeroBoth +
          '（按 0% 计入）';
      }
    });

  add('regression-wape', 'ml', '加权绝对百分比误差 WAPE',
    '每行 actual,pred；限 1–2000 行；WAPE=100·Σ|y−ŷ|/Σ|y|%；要求 Σ|y|>0；以实际值绝对值之和加权，避免小实际值导致百分比爆炸。',
    '100,110\n200,190\n50,55', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'WAPE 数据');
        if (d.n > 2000) fail('WAPE 最多支持 2000 行数据');
        var num = 0, den = 0;
        for (var i = 0; i < d.n; i++) {
          num += Math.abs(d.y[i] - d.f[i]);
          den += Math.abs(d.y[i]);
          if (!Number.isFinite(num) || !Number.isFinite(den)) fail('WAPE 累加溢出');
        }
        if (!(den > 0)) fail('Σ|实际值 y| = 0，WAPE 的分母为 0，无法计算');
        return 'WAPE = ' + fmt(num * 100 / den) + ' %；绝对误差和 = ' + fmt(num) + '；实际值绝对值之和 = ' +
          fmt(den) + '；n = ' + d.n;
      }
    });

  add('regression-mase', 'ml', '平均绝对标度误差 MASE',
    '每行按时间顺序给 actual,pred；限 2–2000 行；MASE=MAE / [Σ|yₜ−yₜ₋₁|/(n−1)]；分母为样本内朴素（上一期）预测 MAE；要求分母>0，MASE<1 优于朴素预测。',
    '10,11\n12,12.5\n13,14\n15,14.5', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'MASE 数据');
        if (d.n < 2) fail('MASE 至少需要 2 行数据');
        if (d.n > 2000) fail('MASE 最多支持 2000 行数据');
        var sumAbs = 0;
        for (var i = 0; i < d.n; i++) sumAbs += Math.abs(d.y[i] - d.f[i]);
        var naive = 0;
        for (i = 1; i < d.n; i++) naive += Math.abs(d.y[i] - d.y[i - 1]);
        naive /= (d.n - 1);
        if (!(naive > 0)) fail('实际序列没有变化，朴素预测 MAE 为 0，MASE 分母无定义');
        if (!Number.isFinite(sumAbs) || !Number.isFinite(naive)) fail('MASE 累加溢出');
        var mase = (sumAbs / d.n) / naive;
        return 'MASE = ' + fmt(mase) + '；MAE = ' + fmt(sumAbs / d.n) + '；朴素预测 MAE（样本内）= ' +
          fmt(naive) + '；n = ' + d.n + '（须按时间顺序输入）';
      }
    });

  add('regression-bias-me', 'ml', '平均误差 ME（预测偏倚）',
    '每行 actual,pred；限 1–2000 行；ME=mean(实际值−预测值)，正数表示整体低估、负数表示整体高估；正负误差会相互抵消，不能替代 MAE 或 RMSE。',
    '100,110\n200,190\n50,60', {
      '计算': function (s) {
        var d = parseScorePairs(s, 'ME 数据');
        if (d.n > 2000) fail('ME 最多支持 2000 行数据');
        var sum = 0;
        for (var i = 0; i < d.n; i++) sum += d.y[i] - d.f[i];
        if (!Number.isFinite(sum)) fail('误差和溢出');
        var me = sum / d.n;
        return 'ME = ' + fmt(me) + '；n = ' + d.n + '；' + (me > 0 ? '平均低估（实际值大于预测值）' : me < 0 ? '平均高估（实际值小于预测值）' : '无平均偏倚');
      }
    });

  add('regression-poisson-deviance', 'ml', '泊松偏差（计数预测）',
    '每行 actual,pred；限 1–2000 行；平均泊松偏差=(2/n)Σ[y·ln(y/ŷ)−(y−ŷ)]，约定 y=0 时 y·ln(y/ŷ)=0；要求实际值 y≥0、预测值 ŷ>0；偏差越小越好，对低估通常惩罚更重；仅适用于计数/率类非负数据，不适用于负值或连续大数值。',
    '10,12\n0,2\n10,9\n10,11', {
      '计算': function (s) {
        var d = parseScorePairs(s, '泊松偏差数据');
        if (d.n > 2000) fail('泊松偏差最多支持 2000 行数据');
        var sum = 0;
        for (var i = 0; i < d.n; i++) {
          if (d.y[i] < 0) fail('第 ' + (i + 1) + ' 行实际值 y 不能为负数（泊松偏差要求 y≥0）');
          if (!(d.f[i] > 0)) fail('第 ' + (i + 1) + ' 行预测值 ŷ 必须大于 0，否则出现除以 0 或对数无定义');
          var term = d.y[i] === 0 ? -(-d.f[i]) : d.y[i] * Math.log(d.y[i] / d.f[i]) - (d.y[i] - d.f[i]);
          if (!Number.isFinite(term)) fail('泊松偏差单项溢出');
          sum += term;
          if (!Number.isFinite(sum)) fail('泊松偏差累加溢出');
        }
        var dev = 2 * sum / d.n;
        if (dev < 0 && dev > -1e-10) dev = 0;
        return '平均泊松偏差 = ' + fmt(dev) + '；总偏差 = ' + fmt(2 * sum) + '；n = ' + d.n +
          '（y≥0、ŷ>0；0 时约定 0·ln0=0）';
      }
    });

  add('regression-quantile-loss', 'ml', '分位数损失（Pinball Loss）',
    '首行 alpha=分位数（0<alpha<1）；其后每行 actual,pred；限 1–2000 行；损失为 mean[α(y−ŷ) 若 y≥ŷ，否则 (1−α)(ŷ−y)]；α=0.5 时等于 MAE/2。',
    'alpha=0.8\n10,12\n10,9\n10,11', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'alpha', '分位数损失');
        if (!(head.value > 0 && head.value < 1)) fail('分位数损失 alpha 必须在 (0,1) 开区间内');
        var d = parseScorePairs(head.rest, '分位数损失数据');
        if (d.n > 2000) fail('分位数损失最多支持 2000 行数据');
        var sum = 0;
        for (var i = 0; i < d.n; i++) {
          var e = d.y[i] - d.f[i];
          sum += e >= 0 ? head.value * e : (head.value - 1) * e;
          if (!Number.isFinite(sum)) fail('分位数损失累加溢出');
        }
        return 'Pinball Loss（alpha = ' + fmt(head.value) + '）= ' + fmt(sum / d.n) + '；n = ' + d.n +
          '（alpha 越大越惩罚低估）';
      }
    });

  add('regression-huber-loss', 'ml', 'Huber 预测损失',
    '首行 delta=正数；其后每行 actual,pred；限 1–2000 行；平均损失：|e|≤δ 时为 e²/2，否则 δ(|e|−δ/2)；δ 越小越接近 MAE，越大越接近 MSE/2。',
    'delta=1\n1,0.5\n2,4\n3,2', {
      '计算': function (s) {
        var head = parseHeaderParam(s, 'delta', 'Huber 损失');
        var delta = positive(head.value, 'Huber 损失阈值 delta');
        var d = parseScorePairs(head.rest, 'Huber 损失数据');
        if (d.n > 2000) fail('Huber 损失最多支持 2000 行数据');
        var sum = 0, beyond = 0;
        for (var i = 0; i < d.n; i++) {
          var e = Math.abs(d.y[i] - d.f[i]);
          if (e <= delta) sum += 0.5 * e * e;
          else { sum += delta * (e - 0.5 * delta); beyond++; }
          if (!Number.isFinite(sum)) fail('Huber 损失累加溢出');
        }
        return '平均 Huber 损失（δ = ' + fmt(delta) + '）= ' + fmt(sum / d.n) + '；|e|>δ 的行数 = ' +
          beyond + '；n = ' + d.n;
      }
    });

  /* ---------- Node 直接运行时的示例与边界自测 ---------- */

  if (typeof module !== 'undefined' && module.exports && typeof require === 'function' && require.main === module) {
    var assert = require('node:assert/strict');
    var ids = Object.keys(collected);
    assert.equal(ids.length, 40, 'regression.js 必须注册 40 项工具');
    ids.forEach(function (id) {
      var t = collected[id];
      assert(id.indexOf('regression-') === 0, id);
      assert.equal(t.cat, 'ml', id);
      assert(t.name && t.desc && t.sample && Object.keys(t.actions).length === 1, id);
      assert.equal(typeof t.actions['计算'], 'function', id);
      var out = t.actions['计算'](t.sample);
      assert.equal(typeof out, 'string', id);
      assert(out.trim().length > 0, id);
      assert(!/NaN|Infinity|undefined/.test(out), id + ' -> ' + out);
    });
    assert.equal(new Set(ids.map(function (id) { return collected[id].name; })).size, 40, '工具名称须唯一');
    function run(id, s) { return collected[id].actions['计算'](s); }
    function has(id, input, parts) {
      var out = run(id, input);
      [].concat(parts).forEach(function (p) {
        if (typeof p === 'string') assert(out.indexOf(p) >= 0, id + ' 缺少 ' + p + '，实际：' + out);
        else assert.match(out, p, id + '：' + out);
      });
      return out;
    }
    function bad(id, input, re) { assert.throws(function () { run(id, input); }, re, id); }

    has('regression-piecewise-linear', collected['regression-piecewise-linear'].sample,
      ['分段线性回归（断点 c = 2）', 'a = 1', 'b₁ = 1', 'b₂ = 1', '左斜率 = 1', '右斜率 = 2', /R² = 1(?:；|$)/, 'n = 7']);
    bad('regression-piecewise-linear', 'knot=10\n0,1\n1,2\n2,3\n3,4\n4,5', /断点 knot 必须严格位于/);
    bad('regression-piecewise-linear', 'knot=2\n0,1\n1,2\n2,3\n3,4', /至少需要 5 对/);
    bad('regression-piecewise-linear', 'k=2\n0,1\n1,2\n2,3\n3,4\n4,5', /参数名应为 knot/);
    bad('regression-piecewise-linear', 'knot=1.5\n1,1\n1,1\n2,2\n2,2\n2,2', /奇异|接近奇异/);
    bad('regression-piecewise-linear', 'knot=2\n0,1\n1,1\n2,1\n3,1\n4,1', /R² 无定义|没有变化/);
    bad('regression-piecewise-linear', 'knot=2\n0,1\n1,x\n2,3\n3,4\n4,5', /不是有效数字/);

    has('regression-ols-multiple', collected['regression-ols-multiple'].sample, ['截距 = 1', 'x1 = 2', 'x2 = 3', 'R² = 1', 'n = 6，p = 2']);
    bad('regression-ols-multiple', '1,1,2\n2,2,4\n3,3,6\n4,4,8', /奇异/);
    bad('regression-ols-multiple', '1,1,2\n2,2,3\n3,3,4', /p\+2/);
    bad('regression-ols-multiple', '1,1\n2,2,3\n3,3,4\n4,4,5', /列不一致/);

    has('regression-poly-quadratic', collected['regression-poly-quadratic'].sample, ['1 + 2·x + 3·x²', 'R² = 1']);
    has('regression-poly-quadratic', '0,0\n1,1\n2,4\n3,9', ['R² = 1', 'x²']);
    bad('regression-poly-quadratic', '0,1\n1,2\n2,3', /至少需要 4 对/);
    has('regression-poly-cubic', collected['regression-poly-cubic'].sample, ['1 + 2·x + 3·x² + 4·x³', 'R² = 1']);
    bad('regression-poly-cubic', '0,1\n1,2\n2,3\n3,4', /至少需要 5 对/);

    has('regression-exp', '0,2\n1,4\n2,8\n3,16', ['2·exp(0.69314718056·x)', 'R²（原尺度）= 1']);
    bad('regression-exp', '0,-2\n1,-4\n2,-8', /y必须大于 0/);
    has('regression-power', '1,3\n2,12\n3,27\n4,48', ['3·x^(2)', 'R²（原尺度）= 1']);
    bad('regression-power', '0,1\n1,2\n2,3', /x必须大于 0/);
    has('regression-log', collected['regression-log'].sample, ['2', 'ln(x)', 'R² = 1']);
    bad('regression-log', '-1,2\n1,3\n2,4', /x必须大于 0/);
    has('regression-inverse', collected['regression-inverse'].sample, ['1', '/x', 'R² = 1']);
    bad('regression-inverse', '0,1\n1,2\n2,3', /x 为 0/);
    has('regression-through-origin', collected['regression-through-origin'].sample, ['2.5·x', 'R²（未中心化）= 1']);
    bad('regression-through-origin', '0,1\n0,2', /全部为 0/);
    bad('regression-through-origin', '1,0\n2,0', /未中心化 R² 无定义/);

    has('regression-ridge', collected['regression-ridge'].sample, ['岭回归（λ = 0.5）', 'R²', '有效自由度', 'n = 6，p = 2']);
    has('regression-ridge', 'lambda=0\n' + collected['regression-ridge'].sample.split('\n').slice(1).join('\n'), ['截距 = 1', 'x1 = 2', 'x2 = 3']);
    bad('regression-ridge', 'lambda=-1\n' + collected['regression-ridge'].sample.split('\n').slice(1).join('\n'), /不能为负数/);
    bad('regression-ridge', 'alpha=1\n1,1,2\n2,2,3\n3,3,4', /参数名应为 lambda/);

    has('regression-lasso', collected['regression-lasso'].sample, ['Lasso 回归（λ = 0.05）', '非零系数', 'R²', '迭代']);
    bad('regression-lasso', 'lambda=0\n6,1,1\n5,2,0\n7,0,2\n10,3,1\n12,1,3\n4,0,1', /必须大于 0/);
    bad('regression-lasso', 'lambda=0.1\n1,1,1\n2,1,1\n3,1,1\n4,1,1\n5,1,1', /常数列|为常数/);

    has('regression-huber-irls', collected['regression-huber-irls'].sample, ['Huber 回归（δ = 1）', '超出 δ 的样本数 = 1', '迭代']);
    bad('regression-huber-irls', 'delta=0\n1,2\n2,4\n3,6', /必须大于 0/);
    bad('regression-huber-irls', 'delta=1\n1,2\n1,4\n1,6', /没有变化/);

    has('regression-theilsen', collected['regression-theilsen'].sample, ['2·x', '有效成对斜率数 = 10']);
    bad('regression-theilsen', '1,2\n1,4\n1,6', /所有 x 相同/);
    has('regression-wls', collected['regression-wls'].sample, ['2', '加权 R² = 1']);
    bad('regression-wls', '1,2,1\n2,4,-1\n3,6,1', /权重 w必须大于 0/);
    has('regression-orthogonal', collected['regression-orthogonal'].sample, ['正交回归（Deming，λ=1）', '主轴方向角']);
    bad('regression-orthogonal', '0,1\n0,2\n0,3', /竖直线/);
    bad('regression-orthogonal', '1,1\n1,1\n1,1', /所有点重合/);

    has('regression-logistic-simple', collected['regression-logistic-simple'].sample, ['Logistic 回归：logit(p)', '对数损失', '训练准确率', 'n = 10']);
    bad('regression-logistic-simple', '1,0\n2,0\n3,0\n4,0', /同时包含 0 和 1/);
    bad('regression-logistic-simple', '1,0\n2,2\n3,0\n4,1', /只能为 0 或 1/);
    bad('regression-logistic-simple', '1,0\n2,0\n3,1\n4,1\n5,1', /完全分离|未收敛|发散/);
    bad('regression-logistic-simple', '1,0\n1,1\n1,0\n1,1', /x 没有变化/);

    has('regression-residuals', collected['regression-residuals'].sample, ['-0.2', '0.1', '0.4', '-0.3', '残差和 = 0']);
    has('regression-standardized-residuals', collected['regression-standardized-residuals'].sample, ['-0.942809041582', '0.308606699924', '1.2344267997', '-1.41421356237']);
    bad('regression-standardized-residuals', '1,2\n2,4\n3,6', /完全拟合|残差平方和为 0/);
    has('regression-cooks-distance', collected['regression-cooks-distance'].sample, ['Cook 距离', '最大 D = 2.33333333333', '阈值 4/n = 1', '强影响点：1、4']);
    bad('regression-cooks-distance', '1,2\n2,4\n3,6', /残差平方和为 0/);
    has('regression-leverage', collected['regression-leverage'].sample, ['高杠杆点：5', '阈值 2p/n = 0.8']);
    bad('regression-leverage', '1,2\n1,3\n1,4', /没有变化/);

    has('regression-press', collected['regression-press'].sample, ['PRESS', '预测 R²', '留一 RMSE']);
    bad('regression-press', '1,2\n2,2\n3,2', /R² 无定义|没有变化/);
    has('regression-dffits', collected['regression-dffits'].sample, ['DFFITS', '阈值 2√(2/n)', '超出阈值的行']);
    bad('regression-dffits', '1,2\n2,4\n3,6', /至少需要 4 对|残差平方和为 0/);
    has('regression-durbin-watson', '1,-1,2,-2,1,-1', ['DW = 3.5', '≈ 1−DW/2 = -0.75']);
    bad('regression-durbin-watson', '1,2', /至少需要 3 个/);
    bad('regression-durbin-watson', '0,0,0,0', /平方和为 0/);
    has('regression-runs-test', collected['regression-runs-test'].sample, ['游程数 R = 10', '期望 = 6', 'z = 2.683281573', '拒绝随机性']);
    bad('regression-runs-test', '1,-1,1,-1,1', /至少需要 8 个/);
    bad('regression-runs-test', '1,2,3,4,5,6,7,8', /同时包含正值和负值/);

    has('regression-vif', collected['regression-vif'].sample, ['VIF：x1 =', 'x2 =', 'x3 =', '最大 VIF', '高共线性变量']);
    bad('regression-vif', '1,2\n2,4\n3,6\n4,8', /奇异|接近奇异/);
    bad('regression-vif', '1,1\n1,2\n1,3\n1,4', /为常数/);
    bad('regression-vif', '1,2\n2,4\n3,6', /至少需要 4 行/);

    has('regression-residual-x2-corr', collected['regression-residual-x2-corr'].sample, [/r = 0\.996/, 'r² = ', 'n = 5', '方向性诊断']);
    has('regression-residual-x2-corr', '1,2\n2,4\n3,7\n4,8', ['r = ', 'n = 4']);
    bad('regression-residual-x2-corr', '1,2\n2,2\n3,2\n4,2', /R² 无定义|没有变化/);
    bad('regression-residual-x2-corr', '1,2\n2,4\n3,6\n4,8\n5,10', /残差无变化|残差平方和为 0/);
    bad('regression-residual-x2-corr', '-1,1\n-1,2\n1,3\n1,4', /没有变化/);
    bad('regression-residual-x2-corr', '1,2\n2,3\n3,4', /至少需要 4 对/);
    has('regression-breusch-pagan', collected['regression-breusch-pagan'].sample, ['Breusch–Pagan LM =', '辅助 R² =', 'p ≈', '异方差']);
    bad('regression-breusch-pagan', '1,2\n2,4\n3,6\n4,8', /完全拟合|残差平方和为 0/);
    has('regression-cusum-residuals', collected['regression-cusum-residuals'].sample, ['最大绝对偏移', '5% 渐近参考线', '超出参考线', 'n = 10']);
    bad('regression-cusum-residuals', '1,1,1,1', /没有变化/);

    has('regression-nrmse-range', collected['regression-nrmse-range'].sample, ['NRMSE（极差归一化）= 0.204124145232', 'RMSE = 0.612372435696', '实际值极差 = 3', 'n = 4']);
    bad('regression-nrmse-range', '5,1\n5,2', /极差为 0/);
    bad('regression-nrmse-range', '1,2', /至少需要 2 行/);
    has('regression-mse', collected['regression-mse'].sample, ['MSE = 0.375', 'n = 4']);
    has('regression-msle', collected['regression-msle'].sample, ['MSLE = 0.0252162068453', 'RMSLE = 0.158796117224', 'n = 4', 'y、ŷ>−1']);
    bad('regression-msle', '0,-1\n1,2', /预测值 ŷ 必须大于 −1/);
    bad('regression-msle', '-1,0\n1,1', /实际值 y 必须大于 −1/);
    bad('regression-msle', '0,abc', /不是有效数字/);
    has('regression-medae', collected['regression-medae'].sample, ['MedAE = 0.75']);
    has('regression-theil-u1', collected['regression-theil-u1'].sample, ['Theil U1 = ', 'n = 3', '对量纲不敏感']);
    has('regression-theil-u1', '0,2\n0,1', ['Theil U1 = 1', 'n = 2']);
    bad('regression-theil-u1', '0,0\n0,0', /分母为 0/);
    bad('regression-theil-u1', '1,abc', /不是有效数字/);
    has('regression-smape', collected['regression-smape'].sample, ['sMAPE = 8.05860805861 %', '同时为 0 的行数 = 0']);
    has('regression-smape', '0,0\n1,1', ['sMAPE = 0 %', '同时为 0 的行数 = 1']);
    has('regression-wape', collected['regression-wape'].sample, ['WAPE = 7.14285714286 %']);
    bad('regression-wape', '0,1\n0,2', /分母为 0/);
    has('regression-mase', collected['regression-mase'].sample, ['MASE = 0.45', 'MAE = 0.75', '朴素预测 MAE（样本内）= 1.66666666667']);
    bad('regression-mase', '5,6', /至少需要 2 行/);
    bad('regression-mase', '5,6\n5,5\n5,7', /分母无定义/);
    has('regression-bias-me', collected['regression-bias-me'].sample, ['ME = -3.33333333333', '平均高估']);
    has('regression-bias-me', '10,8\n12,8', ['ME = 3', '平均低估']);
    has('regression-poisson-deviance', collected['regression-poisson-deviance'].sample, ['平均泊松偏差 = ', '总偏差 = ', 'n = 4', 'y≥0、ŷ>0']);
    has('regression-poisson-deviance', '0,2\n10,10', ['平均泊松偏差 = 2；总偏差 = 4', 'n = 2']);
    bad('regression-poisson-deviance', '-1,2\n3,4', /不能为负数/);
    bad('regression-poisson-deviance', '1,0\n2,2', /预测值 ŷ 必须大于 0/);
    bad('regression-poisson-deviance', '1,abc', /不是有效数字/);
    has('regression-quantile-loss', collected['regression-quantile-loss'].sample, ['alpha = 0.8', '0.466666666667', 'n = 3']);
    has('regression-quantile-loss', 'alpha=0.5\n10,12\n10,9', ['0.75', 'n = 2']);
    bad('regression-quantile-loss', 'alpha=1\n10,12', /开区间/);
    bad('regression-quantile-loss', 'alpha=0\n10,12', /开区间/);
    has('regression-huber-loss', collected['regression-huber-loss'].sample, ['δ = 1', '0.708333333333', '|e|>δ 的行数 = 1']);
    bad('regression-huber-loss', 'delta=-1\n1,2', /必须大于 0/);

    console.log('regression.js 自测通过：40 项工具注册、示例与边界校验全部通过。');
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
