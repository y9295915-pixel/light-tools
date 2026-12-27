(function (root) {
  'use strict';

  if (typeof root.add !== 'function') {
    throw new Error('缺少全局 add 函数，无法注册数据分析工具');
  }
  var add = root.add;
  var NUMBER = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
  var NUMBER_RE = new RegExp('^' + NUMBER + '$');
  var LIST_RE = new RegExp('^\\s*' + NUMBER + '(?:\\s*(?:,\\s*|\\s+)' + NUMBER + ')*\\s*$');
  var PAIR_RE = new RegExp('^\\s*(' + NUMBER + ')\\s*(?:,\\s*|\\s+)(' + NUMBER + ')\\s*$');
  var NUMBER_G = new RegExp(NUMBER, 'g');

  function fail(message) {
    throw new Error(message);
  }

  function fmt(value, message) {
    if (!Number.isFinite(value)) fail(message || '计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    if (Number.isInteger(value) && Math.abs(value) < 1e21) return String(value);
    var rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function text(input, label) {
    if (typeof input !== 'string') fail('请输入' + label);
    var value = input.trim();
    if (!value) fail('请输入' + label);
    return value;
  }

  function numbers(input, label) {
    var value = text(input, label);
    if (!LIST_RE.test(value)) {
      fail(label + '格式有误：请每行输入一个数字，可用英文逗号、空格或换行分隔');
    }
    return (value.match(NUMBER_G) || []).map(function (token, index) {
      var number = Number(token);
      if (!Number.isFinite(number)) fail('第 ' + (index + 1) + ' 个数字超出可计算范围');
      return number;
    });
  }

  function pairs(input, label) {
    var lines = text(input, label).replace(/\r\n?/g, '\n').split('\n');
    var result = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      var match = PAIR_RE.exec(line);
      if (!match) fail('第 ' + (i + 1) + ' 行格式有误：每行应为 x,y 两个数字');
      var x = Number(match[1]);
      var y = Number(match[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        fail('第 ' + (i + 1) + ' 行数字超出可计算范围');
      }
      result.push([x, y]);
    }
    if (!result.length) fail('请输入' + label);
    return result;
  }

  function headAndRest(input, label) {
    var lines = text(input, label).replace(/\r\n?/g, '\n').split('\n');
    return { first: lines[0].trim(), rest: lines.slice(1).join('\n') };
  }

  function singleNumber(token, label) {
    if (!NUMBER_RE.test(token)) fail(label + '必须是有效数字');
    var value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function positiveInteger(token, label) {
    if (!/^[+]?\d+$/.test(token)) fail(label + '必须是正整数');
    var value = Number(token);
    if (!Number.isSafeInteger(value) || value < 1) fail(label + '必须是正整数');
    return value;
  }

  function mean(values) {
    var sum = 0;
    for (var i = 0; i < values.length; i++) {
      sum += values[i];
      if (!Number.isFinite(sum)) fail('数值过大，无法计算均值');
    }
    return sum / values.length;
  }

  function median(sorted) {
    var middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[middle]
      : sorted[middle - 1] / 2 + sorted[middle] / 2;
  }

  function variance(values, sample) {
    var average = mean(values);
    var sum = 0;
    for (var i = 0; i < values.length; i++) {
      var delta = values[i] - average;
      sum += delta * delta;
      if (!Number.isFinite(sum)) fail('数值过大，无法计算方差');
    }
    var divisor = values.length - (sample ? 1 : 0);
    if (divisor <= 0) fail('至少需要 2 个数字');
    return sum / divisor;
  }

  function sortedCopy(values) {
    return values.slice().sort(function (a, b) { return a - b; });
  }

  function pairColumns(rows) {
    var xs = [], ys = [];
    for (var i = 0; i < rows.length; i++) {
      xs.push(rows[i][0]);
      ys.push(rows[i][1]);
    }
    return { xs: xs, ys: ys };
  }

  function formattedLines(label, values) {
    return label + '\n' + values.map(function (value) { return fmt(value); }).join('\n');
  }

  add('ana-pearson', 'data', '皮尔逊相关系数',
    '每行一对 x,y（逗号或空白分隔）；样本与总体的相关系数公式相同',
    '1,2\n2,4\n3,6', {
      '计算': function (input) {
        var rows = pairs(input, '成对数据');
        if (rows.length < 2) fail('皮尔逊相关至少需要 2 对数据');
        var columns = pairColumns(rows);
        var mx = mean(columns.xs), my = mean(columns.ys);
        var sxx = 0, syy = 0, sxy = 0;
        for (var i = 0; i < rows.length; i++) {
          var dx = columns.xs[i] - mx;
          var dy = columns.ys[i] - my;
          sxx += dx * dx;
          syy += dy * dy;
          sxy += dx * dy;
          if (!Number.isFinite(sxx) || !Number.isFinite(syy) || !Number.isFinite(sxy)) {
            fail('数值过大，无法计算相关系数');
          }
        }
        if (!(sxx > 0) || !(syy > 0)) fail('x 或 y 没有变化，无法计算相关系数');
        var denominator = Math.sqrt(sxx * syy);
        if (!Number.isFinite(denominator) || denominator === 0) {
          fail('数值过大，无法计算相关系数');
        }
        var r = sxy / denominator;
        if (!Number.isFinite(r)) fail('相关系数不是有限数字');
        if (r > 1) r = 1;
        if (r < -1) r = -1;
        return '皮尔逊相关系数 r：' + fmt(r);
      }
    });

  add('ana-regression', 'data', '线性回归',
    '每行一对 x,y（逗号或空白分隔）；最小二乘回归（样本）',
    '1,2\n2,4\n3,5', {
      '计算': function (input) {
        var rows = pairs(input, '成对数据');
        if (rows.length < 2) fail('线性回归至少需要 2 对数据');
        var columns = pairColumns(rows);
        var mx = mean(columns.xs), my = mean(columns.ys);
        var sxx = 0, sxy = 0, syy = 0;
        for (var i = 0; i < rows.length; i++) {
          var dx = columns.xs[i] - mx;
          var dy = columns.ys[i] - my;
          sxx += dx * dx;
          sxy += dx * dy;
          syy += dy * dy;
          if (!Number.isFinite(sxx) || !Number.isFinite(sxy) || !Number.isFinite(syy)) {
            fail('数值过大，无法计算回归结果');
          }
        }
        if (!(sxx > 0)) fail('x 没有变化，无法计算回归直线');
        var slope = sxy / sxx;
        var intercept = my - slope * mx;
        if (!Number.isFinite(slope) || !Number.isFinite(intercept)) {
          fail('回归结果不是有限数字');
        }
        var r2 = 1;
        if (syy > 0) {
          var numerator = sxy * sxy;
          var r2Denominator = sxx * syy;
          if (!Number.isFinite(numerator) || !Number.isFinite(r2Denominator) || r2Denominator === 0) {
            fail('数值过大，无法计算决定系数');
          }
          r2 = numerator / r2Denominator;
        }
        if (!Number.isFinite(r2)) fail('决定系数不是有限数字');
        if (r2 > 1) r2 = 1;
        if (r2 < 0) r2 = 0;
        var sign = slope < 0 ? ' - ' : ' + ';
        return '斜率 b：' + fmt(slope)
          + '\n截距 a：' + fmt(intercept)
          + '\n回归方程：y = ' + fmt(intercept) + sign + fmt(Math.abs(slope)) + 'x'
          + '\nR²：' + fmt(r2);
      }
    });

  add('ana-covariance', 'data', '协方差',
    '每行一对 x,y（逗号或空白分隔）；样本协方差（分母 n-1）',
    '1,2\n2,4\n3,6', {
      '计算': function (input) {
        var rows = pairs(input, '成对数据');
        if (rows.length < 2) fail('样本协方差至少需要 2 对数据');
        var columns = pairColumns(rows);
        var mx = mean(columns.xs), my = mean(columns.ys);
        var sum = 0;
        for (var i = 0; i < rows.length; i++) {
          sum += (columns.xs[i] - mx) * (columns.ys[i] - my);
          if (!Number.isFinite(sum)) fail('数值过大，无法计算协方差');
        }
        return '样本协方差（分母 n-1）：' + fmt(sum / (rows.length - 1));
      }
    });

  add('ana-mae', 'data', '平均绝对误差',
    '每行一对 实际值,预测值（逗号或空白分隔）；MAE',
    '1,1.5\n2,2\n3,2.5', {
      '计算': function (input) {
        var rows = pairs(input, '实际值与预测值');
        var sum = 0;
        for (var i = 0; i < rows.length; i++) {
          sum += Math.abs(rows[i][0] - rows[i][1]);
          if (!Number.isFinite(sum)) fail('数值过大，无法计算 MAE');
        }
        return 'MAE：' + fmt(sum / rows.length);
      }
    });

  add('ana-rmse', 'data', '均方根误差',
    '每行一对 实际值,预测值（逗号或空白分隔）；RMSE',
    '1,1.5\n2,2\n3,3.5', {
      '计算': function (input) {
        var rows = pairs(input, '实际值与预测值');
        var sum = 0;
        for (var i = 0; i < rows.length; i++) {
          var error = rows[i][0] - rows[i][1];
          sum += error * error;
          if (!Number.isFinite(sum)) fail('数值过大，无法计算 RMSE');
        }
        return 'RMSE：' + fmt(Math.sqrt(sum / rows.length));
      }
    });

  add('ana-mape', 'data', '平均绝对百分比误差',
    '每行一对 实际值,预测值（逗号或空白分隔）；实际值不能为 0，结果为百分比',
    '100,110\n200,190', {
      '计算': function (input) {
        var rows = pairs(input, '实际值与预测值');
        var sum = 0;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i][0] === 0) fail('第 ' + (i + 1) + ' 行实际值不能为 0');
          sum += Math.abs((rows[i][0] - rows[i][1]) / rows[i][0]);
          if (!Number.isFinite(sum)) fail('数值过大，无法计算 MAPE');
        }
        return 'MAPE：' + fmt(sum / rows.length * 100) + '%';
      }
    });

  add('ana-r2', 'data', '决定系数 R²',
    '每行一对 实际值,预测值（逗号或空白分隔）；以实际值均值为基准',
    '1,1.1\n2,1.9\n3,3.2', {
      '计算': function (input) {
        var rows = pairs(input, '实际值与预测值');
        if (rows.length < 2) fail('决定系数至少需要 2 对数据');
        var actual = pairColumns(rows).xs;
        var average = mean(actual);
        var sse = 0, sst = 0;
        for (var i = 0; i < rows.length; i++) {
          var error = rows[i][0] - rows[i][1];
          var delta = rows[i][0] - average;
          sse += error * error;
          sst += delta * delta;
          if (!Number.isFinite(sse) || !Number.isFinite(sst)) {
            fail('数值过大，无法计算决定系数');
          }
        }
        if (!(sst > 0)) fail('实际值没有变化，无法计算决定系数');
        return 'R²：' + fmt(1 - sse / sst);
      }
    });

  add('ana-zscore', 'data', 'Z 分数标准化',
    '每行一个数字（也可逗号或空格分隔）；使用总体标准差（分母 n）',
    '1\n2\n3', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        var average = mean(values);
        var varianceSum = 0;
        for (var i = 0; i < values.length; i++) {
          var delta = values[i] - average;
          varianceSum += delta * delta;
          if (!Number.isFinite(varianceSum)) fail('数值过大，无法计算 Z 分数');
        }
        var deviation = Math.sqrt(varianceSum / values.length);
        if (!(deviation > 0)) fail('所有数值相同，无法计算 Z 分数');
        var result = values.map(function (value) {
          var score = (value - average) / deviation;
          if (!Number.isFinite(score)) fail('Z 分数不是有限数字');
          return score;
        });
        return formattedLines('Z 分数（总体标准差）：', result);
      }
    });

  add('ana-minmax', 'data', '极差归一化',
    '每行一个数字（也可逗号或空格分隔）；线性映射到 0–1',
    '10\n20\n30', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        var min = values.reduce((x,y)=>Math.min(x,y));
        var max = values.reduce((x,y)=>Math.max(x,y));
        if (!(max > min)) fail('所有数值相同，无法进行极差归一化');
        var range = max - min;
        if (!Number.isFinite(range)) fail('极差超出可计算范围');
        var result = values.map(function (value) {
          var scaled = (value - min) / range;
          if (!Number.isFinite(scaled)) fail('归一化结果不是有限数字');
          return scaled;
        });
        return formattedLines('极差归一化（0–1）：', result);
      }
    });

  add('ana-moving-average', 'data', '移动平均',
    '首行窗口大小，其后每行一个数字；简单移动平均',
    '3\n1\n2\n3\n4\n5', {
      '计算': function (input) {
        var parts = headAndRest(input, '移动平均数据');
        var window = positiveInteger(parts.first, '窗口大小');
        var values = numbers(parts.rest, '数值列表');
        if (values.length < window) fail('数值个数不能少于窗口大小');
        var sum = 0;
        for (var i = 0; i < window; i++) {
          sum += values[i];
          if (!Number.isFinite(sum)) fail('数值过大，无法计算移动平均');
        }
        var result = [sum / window];
        for (var j = window; j < values.length; j++) {
          sum += values[j] - values[j - window];
          if (!Number.isFinite(sum)) fail('数值过大，无法计算移动平均');
          result.push(sum / window);
        }
        return formattedLines('移动平均（窗口 ' + window + '）：', result);
      }
    });

  add('ana-diff', 'data', '一阶差分',
    '每行一个数字（也可逗号或空格分隔）；相邻后项减前项',
    '1\n3\n6\n10', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        if (values.length < 2) fail('一阶差分至少需要 2 个数字');
        var result = [];
        for (var i = 1; i < values.length; i++) {
          var difference = values[i] - values[i - 1];
          if (!Number.isFinite(difference)) fail('差分结果不是有限数字');
          result.push(difference);
        }
        return formattedLines('一阶差分：', result);
      }
    });

  add('ana-cumsum', 'data', '累积和',
    '每行一个数字（也可逗号或空格分隔）；从左到右累加',
    '1\n2\n3\n4', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        var sum = 0;
        var result = [];
        for (var i = 0; i < values.length; i++) {
          sum += values[i];
          if (!Number.isFinite(sum)) fail('累积和超出可计算范围');
          result.push(sum);
        }
        return formattedLines('累积和：', result);
      }
    });

  add('ana-percentile', 'data', '百分位数',
    '首行百分位 0–100，其后每行一个数字；线性插值',
    '50\n1\n2\n3\n4', {
      '计算': function (input) {
        var parts = headAndRest(input, '百分位数数据');
        var percent = singleNumber(parts.first, '百分位');
        if (percent < 0 || percent > 100) fail('百分位必须在 0 到 100 之间');
        var sorted = sortedCopy(numbers(parts.rest, '数值列表'));
        var position = (sorted.length - 1) * percent / 100;
        var lower = Math.floor(position);
        var upper = Math.ceil(position);
        var value = lower === upper
          ? sorted[lower]
          : sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
        return '第 ' + fmt(percent) + ' 百分位数（线性插值）：' + fmt(value);
      }
    });

  add('ana-iqr', 'data', 'IQR 异常值',
    '每行一个数字（也可逗号或空格分隔）；Q1/Q3 取半区中位数，围栏为 1.5×IQR',
    '1\n2\n3\n4\n5\n100', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        if (values.length < 4) fail('IQR 异常值检测至少需要 4 个数字');
        var sorted = sortedCopy(values);
        var middle = Math.floor(sorted.length / 2);
        var q1 = median(sorted.slice(0, middle));
        var q3 = median(sorted.slice(sorted.length - middle));
        var iqr = q3 - q1;
        if (!Number.isFinite(iqr)) fail('IQR 超出可计算范围');
        var lowFence = q1 - 1.5 * iqr;
        var highFence = q3 + 1.5 * iqr;
        if (!Number.isFinite(lowFence) || !Number.isFinite(highFence)) {
          fail('异常值围栏超出可计算范围');
        }
        var outliers = sorted.filter(function (value) {
          return value < lowFence || value > highFence;
        });
        return 'Q1：' + fmt(q1) + '；Q3：' + fmt(q3) + '；IQR：' + fmt(iqr)
          + '\n下界：' + fmt(lowFence) + '；上界：' + fmt(highFence)
          + '\n异常值：' + (outliers.length
            ? outliers.map(function (value) { return fmt(value); }).join(', ')
            : '无');
      }
    });

  add('ana-cv', 'data', '变异系数',
    '每行一个数字（也可逗号或空格分隔）；样本标准差（分母 n-1）除以均值绝对值',
    '1\n2\n3\n4', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        if (values.length < 2) fail('样本变异系数至少需要 2 个数字');
        var average = mean(values);
        if (average === 0) fail('均值不能为 0');
        var cv = Math.sqrt(variance(values, true)) / Math.abs(average) * 100;
        if (!Number.isFinite(cv)) fail('变异系数不是有限数字');
        return '变异系数（样本，百分比）：' + fmt(cv) + '%';
      }
    });

  add('ana-rank', 'data', '排名',
    '每行一个数字（也可逗号或空格分隔）；升序排名，并列取平均名次',
    '10\n20\n20\n30', {
      '计算': function (input) {
        var values = numbers(input, '数值列表');
        var order = values.map(function (value, index) {
          return { value: value, index: index };
        }).sort(function (a, b) {
          if (a.value < b.value) return -1;
          if (a.value > b.value) return 1;
          return a.index - b.index;
        });
        var ranks = new Array(values.length);
        for (var i = 0; i < order.length;) {
          var j = i;
          while (j + 1 < order.length && order[j + 1].value === order[i].value) j++;
          var rank = (i + 1 + j + 1) / 2;
          for (var k = i; k <= j; k++) ranks[order[k].index] = rank;
          i = j + 1;
        }
        return '排名（升序，并列取平均名次）：\n' + values.map(function (value, index) {
          return fmt(value) + '：' + fmt(ranks[index]);
        }).join('\n');
      }
    });
})(typeof globalThis !== 'undefined' ? globalThis : this);
