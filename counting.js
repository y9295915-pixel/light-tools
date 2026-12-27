/* counting.js - 经典组合计数与数列工具集
 * 浏览器经典脚本，无外部依赖；不访问网络，不操作 DOM。
 * 沿用 calc.js 的全局 calc(id, cat, name, desc, sample, fn) 接口，全部用 BigInt 精确计数。
 * 共注册 25 个 count-* 工具；与 math.js、numbers.js 的阶乘、斐波那契、排列组合不重复。
 * 直接运行 node counting.js 会执行内置自测。
 */
(function (root) {
  'use strict';

  var collected = {};
  var calc = typeof root.calc === 'function' ? root.calc : function (id, cat, name, desc, sample, fn) {
    collected[id] = { cat: cat, name: name, desc: desc, sample: sample, fn: fn }; // Node 自测时的本地收集器
  };

  /* ---------- 规模上限 ---------- */
  var MAX_N = 1000;      // 一般数列 / 动态规划
  var MAX_BELL = 300;    // 贝尔三角形 O(n²)
  var MAX_FUBINI = 200;  // 有序贝尔数 O(n²)
  var MAX_GRAPH = 200;   // 2^(n(n-1)/2) 位数较多
  var MAX_DF = 2000;     // 双阶乘
  var MAX_ZIGZAG = 500;  // 交错排列 O(n²)

  /* ---------- 共享辅助函数 ---------- */

  function fail(message) {
    throw new Error(message);
  }

  function integer(value, label, min, max) {
    if (!Number.isInteger(value)) fail(label + '必须是整数');
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function kRange(n, k) {
    if (k < 0 || k > n) fail('必须满足 0 ≤ k ≤ n');
  }

  function factorial(n) {
    var result = 1n;
    for (var i = 2; i <= n; i++) result *= BigInt(i);
    return result;
  }

  /* 组合数 C(n,k)，逐步整除，结果精确 */
  function binom(n, k) {
    if (k < 0 || k > n) return 0n;
    if (k > n - k) k = n - k;
    var result = 1n;
    for (var i = 0; i < k; i++) result = result * BigInt(n - i) / BigInt(i + 1);
    return result;
  }

  /* BigInt 快速幂，指数为 Number */
  function powBig(base, exp) {
    var result = 1n;
    var b = base;
    var e = exp;
    while (e > 0) {
      if (e % 2 === 1) result *= b;
      b *= b;
      e = Math.floor(e / 2);
    }
    return result;
  }

  /* 第二类斯特林数 S(n,k)：n 个元素分成 k 个非空集合 */
  function stirling2(n, k) {
    var dp = new Array(k + 1).fill(0n);
    dp[0] = 1n;
    for (var i = 1; i <= n; i++) {
      var up = Math.min(i, k);
      for (var j = up; j >= 1; j--) dp[j] = dp[j - 1] + BigInt(j) * dp[j];
      dp[0] = 0n;
    }
    return dp[k];
  }

  /* 无符号第一类斯特林数 c(n,k)：n 个元素恰有 k 个轮换 */
  function stirling1(n, k) {
    var dp = new Array(k + 1).fill(0n);
    dp[0] = 1n;
    for (var i = 1; i <= n; i++) {
      var up = Math.min(i, k);
      for (var j = up; j >= 1; j--) dp[j] = dp[j - 1] + BigInt(i - 1) * dp[j];
      dp[0] = 0n;
    }
    return dp[k];
  }

  /* 错排数 D(n) */
  function derange(n) {
    if (n === 0) return 1n;
    var a = 1n;
    var b = 0n;
    for (var i = 2; i <= n; i++) {
      var c = BigInt(i - 1) * (a + b);
      a = b;
      b = c;
    }
    return b;
  }

  /* 欧拉五边形数定理求整数分拆 p(n) */
  function partition(n) {
    var p = new Array(n + 1).fill(0n);
    p[0] = 1n;
    for (var i = 1; i <= n; i++) {
      var total = 0n;
      for (var k = 1; ; k++) {
        var g1 = k * (3 * k - 1) / 2;
        if (g1 > i) break;
        var sign = k % 2 === 1 ? 1n : -1n;
        total += sign * p[i - g1];
        var g2 = k * (3 * k + 1) / 2;
        if (g2 <= i) total += sign * p[i - g2];
      }
      p[i] = total;
    }
    return p[n];
  }

  function phi(n) {
    var result = n;
    var m = n;
    for (var p = 2; p * p <= m; p++) {
      if (m % p === 0) {
        while (m % p === 0) m /= p;
        result -= result / p;
      }
    }
    if (m > 1) result -= result / m;
    return result;
  }

  /* ---------- 25 个工具 ---------- */

  calc('count-catalan', 'math', '卡特兰数', '第 n 个卡特兰数 C(n)=C(2n,n)/(n+1)，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    return '卡特兰数 C(' + n + ')：' + binom(2 * n, n) / BigInt(n + 1);
  });

  calc('count-bell', 'math', '贝尔数', 'n 元集合的划分总数 B(n)，n ≤ 300', '10', function (n) {
    n = integer(n, 'n', 0, MAX_BELL);
    var row = [1n];
    for (var i = 1; i <= n; i++) {
      var next = new Array(i + 1);
      next[0] = row[i - 1];
      for (var j = 1; j <= i; j++) next[j] = next[j - 1] + row[j - 1];
      row = next;
    }
    return '贝尔数 B(' + n + ')：' + row[0];
  });

  calc('count-stirling2', 'math', '第二类斯特林数', 'S(n,k)：n 个元素分成 k 个非空集合，n ≤ 1000', '10,3', function (n, k) {
    n = integer(n, 'n', 0, MAX_N);
    k = integer(k, 'k', 0, n);
    kRange(n, k);
    return '第二类斯特林数 S(' + n + ',' + k + ')：' + stirling2(n, k);
  });

  calc('count-stirling1', 'math', '第一类斯特林数', '无符号 c(n,k)：n 个元素恰有 k 个轮换，n ≤ 1000', '10,3', function (n, k) {
    n = integer(n, 'n', 0, MAX_N);
    k = integer(k, 'k', 0, n);
    kRange(n, k);
    return '第一类斯特林数 c(' + n + ',' + k + ')：' + stirling1(n, k);
  });

  calc('count-derange', 'math', '错排数', 'n 个元素的完全错排数 D(n)，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    return '错排数 D(' + n + ')：' + derange(n);
  });

  calc('count-fixed-points', 'math', '恰有 k 个不动点的排列数', 'C(n,k)·D(n−k)，n ≤ 1000', '10,3', function (n, k) {
    n = integer(n, 'n', 0, MAX_N);
    k = integer(k, 'k', 0, n);
    return '恰有 ' + k + ' 个不动点的排列数：' + binom(n, k) * derange(n - k);
  });

  calc('count-partition', 'math', '整数分拆', '把 n 写成无序正整数之和的方法数 p(n)，n ≤ 1000', '30', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    return '整数分拆 p(' + n + ')：' + partition(n);
  });

  calc('count-partition-k', 'math', '恰好 k 部分的分拆', '把 n 分成恰好 k 个正整数之和，n ≤ 1000', '20,4', function (n, k) {
    n = integer(n, 'n', 0, MAX_N);
    k = integer(k, 'k', 1, Math.max(1, n));
    if (k > n) fail('k 不能大于 n');
    var rest = n - k;
    var dp = new Array(rest + 1).fill(0n);
    dp[0] = 1n;
    for (var part = 1; part <= k; part++) {
      for (var i = part; i <= rest; i++) dp[i] += dp[i - part];
    }
    return '恰好 ' + k + ' 部分的分拆数：' + dp[rest];
  });

  calc('count-composition', 'math', '有序分拆数', 'n 分成 k 个正整数之和的有序方案数 C(n−1,k−1)', '10,3', function (n, k) {
    n = integer(n, 'n', 1, MAX_N);
    k = integer(k, 'k', 1, n);
    return '有序分拆数（' + n + ' 分成 ' + k + ' 个正整数）：' + binom(n - 1, k - 1);
  });

  calc('count-composition-all', 'math', '有序分拆总数', 'n 的所有有序分拆数，n ≥ 1 时为 2^(n−1)', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    return '有序分拆总数（' + n + '）：' + (n === 0 ? 1n : powBig(2n, n - 1));
  });

  calc('count-delannoy', 'math', '格路数', '从 (0,0) 到 (m,n) 只走右、上、斜的方案数 D(m,n)', '5,5', function (m, n) {
    m = integer(m, 'm', 0, MAX_N);
    n = integer(n, 'n', 0, MAX_N);
    var total = 0n;
    var p2 = 1n;
    for (var k = 0; k <= Math.min(m, n); k++) {
      total += binom(m, k) * binom(n, k) * p2;
      p2 *= 2n;
    }
    return '格路数 D(' + m + ',' + n + ')：' + total;
  });

  calc('count-motzkin', 'math', '莫茨金数', '第 n 个莫茨金数 M(n)，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    if (n < 2) return '莫茨金数 M(' + n + ')：1';
    var a = 1n;
    var b = 1n;
    for (var i = 2; i <= n; i++) {
      var c = (BigInt(2 * i + 1) * b + BigInt(3 * i - 3) * a) / BigInt(i + 2);
      a = b;
      b = c;
    }
    return '莫茨金数 M(' + n + ')：' + b;
  });

  calc('count-schroder', 'math', '施罗德数', '第 n 个大施罗德数，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    if (n === 0) return '施罗德数 S(0)：1';
    var a = 1n;
    var b = 2n;
    for (var i = 1; i < n; i++) {
      var c = (BigInt(3 * (2 * i + 1)) * b - BigInt(i - 1) * a) / BigInt(i + 2);
      a = b;
      b = c;
    }
    return '施罗德数 S(' + n + ')：' + b;
  });

  calc('count-eulerian', 'math', '欧拉数', 'n 元排列中恰有 k 个升序相邻位的排列数 A(n,k)', '10,3', function (n, k) {
    n = integer(n, 'n', 1, MAX_N);
    k = integer(k, 'k', 0, n - 1);
    var dp = new Array(n).fill(0n);
    dp[0] = 1n;
    for (var i = 2; i <= n; i++) {
      for (var j = i - 1; j >= 1; j--) {
        dp[j] = BigInt(j + 1) * dp[j] + BigInt(i - j) * dp[j - 1];
      }
      dp[0] = 1n;
    }
    return '欧拉数 A(' + n + ',' + k + ')：' + dp[k];
  });

  calc('count-narayana', 'math', '纳拉亚纳数', 'N(n,k)=C(n,k)·C(n,k−1)/n，n ≤ 1000', '10,3', function (n, k) {
    n = integer(n, 'n', 1, MAX_N);
    k = integer(k, 'k', 1, n);
    return '纳拉亚纳数 N(' + n + ',' + k + ')：' + binom(n, k) * binom(n, k - 1) / BigInt(n);
  });

  calc('count-lah', 'math', '拉数', 'L(n,k)=C(n−1,k−1)·n!/k!，n ≤ 1000', '10,3', function (n, k) {
    n = integer(n, 'n', 1, MAX_N);
    k = integer(k, 'k', 1, n);
    return '拉数 L(' + n + ',' + k + ')：' + binom(n - 1, k - 1) * factorial(n) / factorial(k);
  });

  calc('count-fubini', 'math', '有序贝尔数', 'n 元集合的有序划分总数，n ≤ 200', '10', function (n) {
    n = integer(n, 'n', 0, MAX_FUBINI);
    var dp = new Array(n + 1).fill(0n);
    dp[0] = 1n;
    var facts = new Array(n + 1);
    facts[0] = 1n;
    for (var i = 1; i <= n; i++) {
      for (var j = i; j >= 1; j--) dp[j] = dp[j - 1] + BigInt(j) * dp[j];
      dp[0] = 0n;
      facts[i] = facts[i - 1] * BigInt(i);
    }
    var total = 0n;
    for (var k = 0; k <= n; k++) total += facts[k] * dp[k];
    return '有序贝尔数 F(' + n + ')：' + total;
  });

  calc('count-double-factorial', 'math', '双阶乘', 'n!! = n·(n−2)·…，n ≤ 2000', '20', function (n) {
    n = integer(n, 'n', 0, MAX_DF);
    var result = 1n;
    for (var i = n; i > 0; i -= 2) result *= BigInt(i);
    return '双阶乘 ' + n + '!!：' + result;
  });

  calc('count-cayley', 'math', '凯莱树数', 'n 个标号顶点的树数 n^(n−2)，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 1, MAX_N);
    return '标号树数（' + n + ' 个顶点）：' + (n === 1 ? 1n : powBig(BigInt(n), n - 2));
  });

  calc('count-labeled-graph', 'math', '标号简单图数', 'n 个标号顶点的简单图数 2^(n(n−1)/2)，n ≤ 200', '10', function (n) {
    n = integer(n, 'n', 0, MAX_GRAPH);
    return '标号简单图数（' + n + ' 个顶点）：' + powBig(2n, n * (n - 1) / 2);
  });

  calc('count-necklace', 'math', '二元项链数', '长度为 n 的二元项链数（旋转视为相同），n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 1, MAX_N);
    var total = 0n;
    for (var d = 1; d <= n; d++) {
      if (n % d === 0) total += BigInt(phi(d)) * powBig(2n, n / d);
    }
    return '二元项链数（长度 ' + n + '）：' + total / BigInt(n);
  });

  calc('count-surjection', 'math', '满射数', 'n 元集合到 k 元集合的满射数 k!·S(n,k)', '10,3', function (n, k) {
    n = integer(n, 'n', 1, MAX_N);
    k = integer(k, 'k', 1, n);
    return '满射数（' + n + ' 元到 ' + k + ' 元）：' + stirling2(n, k) * factorial(k);
  });

  calc('count-involution', 'math', '对合数', 'n 元集合上的对合排列数 I(n)，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 0, MAX_N);
    if (n < 2) return '对合数 I(' + n + ')：1';
    var a = 1n;
    var b = 1n;
    for (var i = 2; i <= n; i++) {
      var c = b + BigInt(i - 1) * a;
      a = b;
      b = c;
    }
    return '对合数 I(' + n + ')：' + b;
  });

  calc('count-zigzag', 'math', '交错排列数', '欧拉之字形数 E(n)（上下交替排列数），n ≤ 500', '10', function (n) {
    n = integer(n, 'n', 0, MAX_ZIGZAG);
    var prev = [1n];
    for (var i = 1; i <= n; i++) {
      var cur = new Array(i + 1).fill(0n);
      for (var k = 1; k <= i; k++) cur[k] = cur[k - 1] + prev[i - k];
      prev = cur;
    }
    return '交错排列数 E(' + n + ')：' + prev[n];
  });

  calc('count-circular', 'math', '圆排列数', 'n 个不同元素的圆排列数 (n−1)!，n ≤ 1000', '10', function (n) {
    n = integer(n, 'n', 1, MAX_N);
    return '圆排列数（' + n + ' 个元素）：' + factorial(n - 1);
  });

  /* ---------- Node 自测 ---------- */

  function run(id, input) {
    var tool = collected[id];
    if (!tool) throw new Error('未注册工具：' + id);
    var args = String(input == null ? '' : input).split(/[,，]/);
    if (args.length !== tool.fn.length) throw new Error('请按顺序输入 ' + tool.fn.length + ' 个数值，用逗号分隔');
    var values = args.map(function (part, index) {
      var token = part.trim();
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !isFinite(+token)) {
        throw new Error('第 ' + (index + 1) + ' 项不是有效数字');
      }
      return +token;
    });
    var result = tool.fn.apply(null, values);
    if (result == null || /NaN|Infinity|undefined/.test(String(result))) throw new Error('计算超出范围，请检查输入');
    return typeof result === 'number' ? String(+result.toPrecision(12)) : String(result);
  }

  function selfTest() {
    var passed = 0;
    var failed = 0;

    function pass() { passed++; }
    function failCase(message) { failed++; console.error('失败：' + message); }

    function expectContains(id, input, fragment) {
      try {
        var actual = run(id, input);
        if (actual.indexOf(fragment) >= 0) pass();
        else failCase(id + '("' + input + '")：期望包含 ' + fragment + '，实际 ' + actual);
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

    // 注册数量、元信息与示例可运行
    var ids = Object.keys(collected);
    if (ids.length === 25) pass(); else failCase('应注册 25 个工具，实际 ' + ids.length);
    ids.forEach(function (id) {
      var tool = collected[id];
      if (tool.cat === 'math' && tool.name && tool.desc && tool.sample) pass();
      else failCase(id + ' 元信息不完整');
      try {
        var output = run(id, tool.sample);
        if (typeof output === 'string' && output.trim() && !/NaN|Infinity|undefined/.test(output)) pass();
        else failCase(id + ' 示例输出异常：' + output);
      } catch (error) {
        failCase(id + ' 示例抛错：' + error.message);
      }
    });

    // 已知数列值
    expectContains('count-catalan', '10', '16796');
    expectContains('count-bell', '5', '52');
    expectContains('count-stirling2', '5,3', '25');
    expectContains('count-stirling1', '5,3', '35');
    expectContains('count-derange', '5', '44');
    expectContains('count-fixed-points', '4,2', '6');
    expectContains('count-partition', '10', '42');
    expectContains('count-partition-k', '10,3', '8');
    expectContains('count-composition', '5,2', '4');
    expectContains('count-composition-all', '5', '16');
    expectContains('count-delannoy', '2,2', '13');
    expectContains('count-motzkin', '5', '21');
    expectContains('count-schroder', '5', '394');
    expectContains('count-eulerian', '4,1', '11');
    expectContains('count-narayana', '4,2', '6');
    expectContains('count-lah', '4,2', '36');
    expectContains('count-fubini', '3', '13');
    expectContains('count-double-factorial', '6', '48');
    expectContains('count-cayley', '5', '125');
    expectContains('count-labeled-graph', '4', '64');
    expectContains('count-necklace', '4', '6');
    expectContains('count-surjection', '4,2', '14');
    expectContains('count-involution', '5', '26');
    expectContains('count-zigzag', '5', '16');
    expectContains('count-circular', '5', '24');

    // 非法输入
    expectThrow('count-catalan', '', /不是有效数字/);
    expectThrow('count-catalan', '1.5', /必须是整数/);
    expectThrow('count-catalan', '-1', /必须在 0 到/);
    expectThrow('count-bell', '301', /必须在 0 到 300/);
    expectThrow('count-stirling2', '3,5', /必须在 0 到 3/);
    expectThrow('count-stirling1', '3,-1', /必须在 0 到/);
    expectThrow('count-partition-k', '5,0', /必须在 1 到/);
    expectThrow('count-partition-k', '5,6', /必须在 1 到 5/);
    expectThrow('count-composition', '5,6', /必须在 1 到 5/);
    expectThrow('count-labeled-graph', '201', /必须在 0 到 200/);
    expectThrow('count-eulerian', '5,5', /必须在 0 到 4/);
    expectThrow('count-stirling2', '5,2,1', /请按顺序输入 2 个数值/);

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
