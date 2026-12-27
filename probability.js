/* probability.js - 概率统计工具集
 * 浏览器经典脚本，无外部依赖；不访问网络，不操作 DOM。
 * 通过已有的全局 add(id, cat, name, desc, sample, actions) 注册 10 个 prob-* 工具。
 * 直接运行 node probability.js 会执行内置自测。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { cat: cat, name: name, desc: desc, sample: sample, actions: actions }; // Node 自测时的本地收集器
  };

  /* ---------- 共享辅助函数 ---------- */

  var MAX_COUNT = 1000000; // 计数类参数上限，保证循环有界
  var MAX_ITEMS = 1000;    // 列表类参数项数上限
  var SUM_EPS = 1e-6;      // 概率之和容差
  var NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) {
    throw new Error(message);
  }

  /* 解析逗号分隔的数字串，严格校验个数、格式与有限性 */
  function parseList(input, labels) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    if (/[，、;；]/.test(text)) fail('请使用英文逗号分隔');
    var parts = text.split(',');
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (part, index) {
      var token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不能为空');
      if (!NUMBER_PATTERN.test(token)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不是有效数字：' + token);
      var value = Number(token);
      if (!isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）超出可计算范围');
      return value;
    });
  }

  /* 解析不定长数字列表，并限制项数 */
  function numberList(input, label, maxItems) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    if (/[，、;；]/.test(text)) fail('请使用英文逗号分隔');
    var parts = text.split(',');
    if (parts.length > maxItems) fail(label + '最多 ' + maxItems + ' 项');
    return parts.map(function (part, index) {
      var token = part.trim();
      if (!token) fail(label + '第 ' + (index + 1) + ' 项不能为空');
      if (!NUMBER_PATTERN.test(token)) fail(label + '第 ' + (index + 1) + ' 项不是有效数字：' + token);
      var value = Number(token);
      if (!isFinite(value)) fail(label + '第 ' + (index + 1) + ' 项超出可计算范围');
      return value;
    });
  }

  function probability(value, label, allowZero) {
    if (!(value >= 0 && value <= 1)) fail(label + '必须在 0 到 1 之间');
    if (!allowZero && value === 0) fail(label + '必须大于 0');
    return value;
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (!(value >= 0)) fail(label + '不能为负数');
    return value;
  }

  function integer(value, label, min, max) {
    if (!Number.isInteger(value)) fail(label + '必须是整数');
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function finite(value, label) {
    if (!isFinite(value)) fail(label + '不是有限数字，请检查输入范围');
    return value;
  }

  function format(value) {
    if (!isFinite(value)) fail('计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function report(pairs) {
    return pairs.map(function (pair) {
      return pair[0] + '：' + format(pair[1]);
    }).join('，');
  }

  function log1p(x) {
    return Math.log1p ? Math.log1p(x) : Math.log(1 + x);
  }

  function expm1(x) {
    return Math.expm1 ? Math.expm1(x) : Math.exp(x) - 1;
  }

  /* 概率列表之和必须为 1 */
  function checkSum(values, label) {
    var sum = 0;
    for (var i = 0; i < values.length; i++) sum += values[i];
    if (Math.abs(sum - 1) > SUM_EPS) fail(label + '之和必须为 1（当前为 ' + format(sum) + '）');
  }

  /* ---------- 二项分布 PMF ---------- */

  add('prob-binomial', 'math', '二项分布', '输入试验数 n、成功概率 p、成功数 k，计算 P(X = k)', '10,0.5,3', {
    '计算': function (s) {
      var v = parseList(s, ['试验数 n', '成功概率 p', '成功数 k']);
      var n = integer(v[0], '试验数 n', 1, MAX_COUNT);
      var p = probability(v[1], '成功概率 p', true);
      var k = integer(v[2], '成功数 k', 0, n);
      var pmf;
      if (p === 0) {
        pmf = k === 0 ? 1 : 0;
      } else if (p === 1) {
        pmf = k === n ? 1 : 0;
      } else {
        /* 对数空间计算 C(n,k)·p^k·(1-p)^(n-k)，避免阶乘溢出 */
        var m = Math.min(k, n - k);
        var lp = 0;
        for (var i = 1; i <= m; i++) lp += Math.log(n - m + i) - Math.log(i);
        lp += k * Math.log(p) + (n - k) * log1p(-p);
        pmf = Math.min(Math.exp(lp), 1);
      }
      return 'P(X = ' + k + ') = ' + format(pmf);
    }
  });

  /* ---------- 泊松分布 PMF ---------- */

  add('prob-poisson', 'math', '泊松分布', '输入平均数 λ、事件数 k，计算 P(X = k)', '5,3', {
    '计算': function (s) {
      var v = parseList(s, ['平均数 λ', '事件数 k']);
      var lambda = positive(v[0], '平均数 λ');
      if (lambda > MAX_COUNT) fail('平均数 λ 不能超过 ' + MAX_COUNT);
      var k = integer(v[1], '事件数 k', 0, MAX_COUNT);
      var logFact = 0;
      for (var i = 2; i <= k; i++) logFact += Math.log(i);
      var pmf = Math.min(Math.exp(-lambda + k * Math.log(lambda) - logFact), 1);
      return 'P(X = ' + k + ') = ' + format(pmf);
    }
  });

  /* ---------- 几何分布 PMF ---------- */

  add('prob-geometric', 'math', '几何分布', '输入成功概率 p、首次成功所需试验数 k，计算 P(X = k)', '0.25,3', {
    '计算': function (s) {
      var v = parseList(s, ['成功概率 p', '试验次数 k']);
      var p = probability(v[0], '成功概率 p', false);
      var k = integer(v[1], '试验次数 k', 1, MAX_COUNT);
      return 'P(X = ' + k + ') = ' + format(p * Math.pow(1 - p, k - 1));
    }
  });

  /* ---------- 指数分布 CDF ---------- */

  add('prob-exponential', 'math', '指数分布', '输入速率 λ、时间 x（≥0），计算 P(X ≤ x)', '0.5,2', {
    '计算': function (s) {
      var v = parseList(s, ['速率 λ', '时间 x']);
      var lambda = positive(v[0], '速率 λ');
      var x = nonNegative(v[1], '时间 x');
      return 'P(X ≤ ' + format(x) + ') = ' + format(-expm1(-lambda * x));
    }
  });

  /* ---------- 正态分布密度函数 ---------- */

  add('prob-normal', 'math', '正态分布', '输入均值 μ、标准差 σ（>0）、取值 x，计算密度 f(x)', '0,1,0', {
    '计算': function (s) {
      var v = parseList(s, ['均值 μ', '标准差 σ', '取值 x']);
      var mu = v[0];
      var sigma = positive(v[1], '标准差 σ');
      var x = v[2];
      var z = (x - mu) / sigma;
      var e = isFinite(z) ? Math.exp(-0.5 * z * z) : 0;
      var pdf = e === 0 ? 0 : e / (sigma * Math.sqrt(2 * Math.PI));
      return 'f(' + format(x) + ') = ' + format(finite(pdf, '密度'));
    }
  });

  /* ---------- 均匀分布区间概率 ---------- */

  add('prob-uniform', 'math', '均匀分布', '输入区间 a,b（a<b）与查询区间 c,d（c≤d），计算 P(c ≤ X ≤ d)', '0,10,2,5', {
    '计算': function (s) {
      var v = parseList(s, ['区间下限 a', '区间上限 b', '查询下限 c', '查询上限 d']);
      if (!(v[0] < v[1])) fail('区间必须满足 a < b');
      if (!(v[2] <= v[3])) fail('查询区间必须满足 c ≤ d');
      var width = finite(v[1] - v[0], '区间宽度');
      var lo = Math.max(v[0], v[2]);
      var hi = Math.min(v[1], v[3]);
      var prob = hi > lo ? (hi - lo) / width : 0;
      if (prob > 1) prob = 1;
      return 'P(' + format(v[2]) + ' ≤ X ≤ ' + format(v[3]) + ') = ' + format(prob);
    }
  });

  /* ---------- 独立事件至少发生一次 ---------- */

  add('prob-atleastonce', 'math', '至少一次', '输入多个独立事件的概率（英文逗号分隔）', '0.3,0.4,0.5', {
    '计算': function (s) {
      var list = numberList(s, '概率', MAX_ITEMS);
      var logMiss = 0;
      for (var i = 0; i < list.length; i++) {
        var p = probability(list[i], '第 ' + (i + 1) + ' 个概率', true);
        if (p === 1) return '至少发生一次的概率 = 1';
        logMiss += log1p(-p);
      }
      return '至少发生一次的概率 = ' + format(-expm1(logMiss));
    }
  });

  /* ---------- 贝叶斯后验概率 ---------- */

  add('prob-bayes', 'math', '贝叶斯后验', '输入先验 P(A)、似然 P(B|A)、误报率 P(B|非A)，计算 P(A|B)', '0.01,0.9,0.05', {
    '计算': function (s) {
      var v = parseList(s, ['先验 P(A)', '似然 P(B|A)', '误报率 P(B|非A)']);
      var prior = probability(v[0], '先验 P(A)', true);
      var sens = probability(v[1], '似然 P(B|A)', true);
      var fpr = probability(v[2], '误报率 P(B|非A)', true);
      var total = sens * prior + fpr * (1 - prior);
      if (!(total > 0)) fail('P(B) 为 0，无法计算后验概率');
      return 'P(A|B) = ' + format(sens * prior / total);
    }
  });

  /* ---------- 离散期望与方差 ---------- */

  add('prob-expectation', 'math', '期望与方差', '输入成对的 x,p 数据（英文逗号分隔，概率和为 1）', '1,0.2,2,0.3,3,0.5', {
    '计算': function (s) {
      var list = numberList(s, '数据', MAX_ITEMS * 2);
      if (list.length % 2 !== 0) fail('数据必须成对：x,p,x,p,…');
      var pairs = list.length / 2;
      var ps = [];
      var mean = 0;
      var i;
      for (i = 0; i < pairs; i++) {
        ps.push(probability(list[2 * i + 1], '第 ' + (i + 1) + ' 个概率', true));
        mean += list[2 * i] * ps[i];
      }
      checkSum(ps, '概率');
      var variance = 0;
      for (i = 0; i < pairs; i++) {
        var d = list[2 * i] - mean;
        variance += d * d * ps[i];
      }
      finite(mean, '期望');
      finite(variance, '方差');
      if (variance < 0) variance = 0;
      return report([['E[X]', mean], ['Var(X)', variance], ['标准差', Math.sqrt(variance)]]);
    }
  });

  /* ---------- 香农熵 ---------- */

  add('prob-entropy', 'math', '香农熵', '输入概率分布（英文逗号分隔，和为 1），计算香农熵（比特）', '0.5,0.25,0.25', {
    '计算': function (s) {
      var list = numberList(s, '概率分布', MAX_ITEMS);
      var i;
      for (i = 0; i < list.length; i++) probability(list[i], '第 ' + (i + 1) + ' 个概率', true);
      checkSum(list, '概率');
      var h = 0;
      for (i = 0; i < list.length; i++) {
        if (list[i] > 0) h -= list[i] * Math.log(list[i]) / Math.LN2;
      }
      if (h < 0) h = 0;
      return 'H = ' + format(h) + ' 比特';
    }
  });

  /* ---------- Node 自测（node probability.js） ---------- */

  function selfTest() {
    var passed = 0;
    var failed = 0;
    var ids = Object.keys(collected);

    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id].actions['计算'](input);
    }

    function pass() {
      passed += 1;
    }

    function failCase(message) {
      failed += 1;
      console.error('失败 ' + message);
    }

    function expect(id, input, expected) {
      try {
        var actual = run(id, input);
        if (expected instanceof RegExp ? expected.test(actual) : actual === expected) {
          pass();
          return;
        }
        failCase(id + '("' + input + '")：期望 ' + expected + '，实际 ' + actual);
      } catch (error) {
        failCase(id + '("' + input + '")：意外抛错 ' + error.message);
      }
    }

    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        failCase(id + '("' + input + '")：应当抛错但没有');
      } catch (error) {
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message))) {
          pass();
          return;
        }
        failCase(id + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
      }
    }

    // 注册数量与元信息、示例可运行
    if (ids.length === 10) pass(); else failCase('应注册 10 个工具，实际 ' + ids.length);
    ids.forEach(function (id) {
      var tool = collected[id];
      if (tool.cat === 'math' && tool.name && tool.desc && tool.sample) pass(); else failCase(id + ' 元信息不完整');
      try {
        var output = run(id, tool.sample);
        if (typeof output === 'string' && output.trim() && !/NaN|Infinity|undefined/.test(output)) pass();
        else failCase(id + ' 示例输出异常：' + output);
      } catch (error) {
        failCase(id + ' 示例抛错：' + error.message);
      }
    });

    // 正常计算
    expect('prob-binomial', '10,0.5,3', 'P(X = 3) = 0.1171875');
    expect('prob-binomial', '5,0,0', 'P(X = 0) = 1');
    expect('prob-binomial', '5,1,5', 'P(X = 5) = 1');
    expect('prob-poisson', '5,3', /^P\(X = 3\) = 0\.14037389/);
    expect('prob-geometric', '0.25,3', 'P(X = 3) = 0.140625');
    expect('prob-geometric', '1,1', 'P(X = 1) = 1');
    expect('prob-exponential', '0.5,2', 'P(X ≤ 2) = 0.632120558829');
    expect('prob-exponential', '1,0', 'P(X ≤ 0) = 0');
    expect('prob-normal', '0,1,0', 'f(0) = 0.398942280401');
    expect('prob-normal', '2,2,2', 'f(2) = 0.199471140201');
    expect('prob-uniform', '0,10,2,5', 'P(2 ≤ X ≤ 5) = 0.3');
    expect('prob-uniform', '0,10,20,30', 'P(20 ≤ X ≤ 30) = 0');
    expect('prob-atleastonce', '0.3,0.4,0.5', '至少发生一次的概率 = 0.79');
    expect('prob-atleastonce', '0', '至少发生一次的概率 = 0');
    expect('prob-bayes', '0.01,0.9,0.05', 'P(A|B) = 0.153846153846');
    expect('prob-expectation', '1,0.2,2,0.3,3,0.5', /^E\[X\]：2\.3，Var\(X\)：0\.61，标准差：0\.78102496759/);
    expect('prob-entropy', '0.5,0.25,0.25', 'H = 1.5 比特');
    expect('prob-entropy', '1', 'H = 0 比特');
    expect('prob-entropy', '0.5,0.5', 'H = 1 比特');

    // 非法输入
    expectThrow('prob-binomial', '', /不能为空/);
    expectThrow('prob-binomial', '10，0.5，3', /英文逗号/);
    expectThrow('prob-binomial', '10,0.5', /需要 3 个数字/);
    expectThrow('prob-binomial', 'abc,0.5,1', /不是有效数字/);
    expectThrow('prob-binomial', '1e999,0.5,1', /超出可计算范围/);
    expectThrow('prob-binomial', '0,0.5,0', /试验数 n必须在 1 到/);
    expectThrow('prob-binomial', '10,1.5,3', /必须在 0 到 1 之间/);
    expectThrow('prob-binomial', '10,0.5,1.5', /必须是整数/);
    expectThrow('prob-binomial', '10,0.5,11', /成功数 k必须在 0 到 10/);
    expectThrow('prob-poisson', '0,1', /必须大于 0/);
    expectThrow('prob-poisson', '5,-1', /事件数 k必须/);
    expectThrow('prob-geometric', '0,3', /必须大于 0/);
    expectThrow('prob-geometric', '0.5,0', /试验次数 k必须/);
    expectThrow('prob-exponential', '0.5,-1', /不能为负数/);
    expectThrow('prob-normal', '0,0,1', /标准差 σ必须大于 0/);
    expectThrow('prob-normal', '0,-1,1', /必须大于 0/);
    expectThrow('prob-uniform', '5,5,1,2', /a < b/);
    expectThrow('prob-uniform', '0,10,5,2', /c ≤ d/);
    expectThrow('prob-atleastonce', '', /不能为空/);
    expectThrow('prob-atleastonce', '0.5,1.2', /必须在 0 到 1 之间/);
    expectThrow('prob-bayes', '1.2,0.9,0.1', /必须在 0 到 1 之间/);
    expectThrow('prob-bayes', '0,0.9,0', /P\(B\) 为 0/);
    expectThrow('prob-expectation', '1,0.5,2', /成对/);
    expectThrow('prob-expectation', '1,0.5,2,0.6', /之和必须为 1/);
    expectThrow('prob-entropy', '0.5,0.6', /之和必须为 1/);
    expectThrow('prob-entropy', '1.5,-0.5', /必须在 0 到 1 之间/);

    var total = passed + failed;
    if (failed === 0) {
      console.log('自测通过：' + passed + '/' + total);
    } else {
      console.error('自测失败：' + failed + '/' + total);
      process.exitCode = 1;
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
