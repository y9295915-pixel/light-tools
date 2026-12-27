(function () {
  'use strict';

  const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const INTEGER_RE = /^[+-]?\d+$/;
  const MAX_TERMS = 1000;
  const FACT_MAX = 170;

  function fail(message) {
    throw new Error(message);
  }

  function fmt(value, message) {
    if (!Number.isFinite(value)) fail(message || '计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    if (Number.isInteger(value) && Math.abs(value) < 1e21) return String(value);
    const rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function parts(input, label) {
    if (typeof input !== 'string') fail('请输入' + label);
    const text = input.trim();
    if (!text) fail('请输入' + label);
    const list = text.split(',').map(part => part.trim());
    list.forEach((part, index) => {
      if (!part) fail(label + '第 ' + (index + 1) + ' 项不能为空');
    });
    return list;
  }

  function number(token, label) {
    if (!NUMBER_RE.test(token)) fail(label + '不是有效数字：' + token);
    const value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function integer(token, label, min, max) {
    if (!INTEGER_RE.test(token)) fail(label + '必须是整数：' + token);
    const value = Number(token);
    if (!Number.isSafeInteger(value)) fail(label + '超出安全整数范围');
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function realList(input, label) {
    return parts(input, label).map((token, index) =>
      number(token, label + '第 ' + (index + 1) + ' 项')
    );
  }

  function exact(input, count, label) {
    const list = parts(input, label);
    if (list.length !== count) fail(label + '需要 ' + count + ' 个数字，用英文逗号分隔');
    return list.map((token, index) =>
      number(token, label + '第 ' + (index + 1) + ' 项')
    );
  }

  function ints(input, count, label) {
    const list = parts(input, label);
    if (list.length !== count) fail(label + '需要 ' + count + ' 个整数，用英文逗号分隔');
    return list.map((token, index) =>
      integer(token, label + '第 ' + (index + 1) + ' 项', Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)
    );
  }

  function single(input, label) {
    const list = parts(input, label);
    if (list.length !== 1) fail(label + '只能输入一个值，不能包含逗号');
    return list[0];
  }

  function median(sorted) {
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[mid]
      : sorted[mid - 1] / 2 + sorted[mid] / 2;
  }

  function sequenceResult(terms, n, last, sum) {
    return '数列：' + terms.join(', ')
      + '\n第 ' + n + ' 项：' + fmt(last)
      + '\n前 ' + n + ' 项和：' + fmt(sum);
  }

  function percent(input) {
    const [part, total] = exact(input, 2, '部分值和总数');
    if (total === 0) fail('总数不能为 0');
    return fmt(part / total * 100, '百分比结果超出可计算范围') + '%';
  }

  function growth(input) {
    const [start, end] = exact(input, 2, '初始值和最终值');
    if (start === 0) fail('初始值不能为 0');
    return fmt((end - start) / start * 100, '增长率结果超出可计算范围') + '%';
  }

  function weightedMean(input) {
    const list = realList(input, '数值与权重');
    if (list.length < 2 || list.length % 2 !== 0) fail('请按“数值,权重”成对输入，至少一组');
    let sum = 0;
    let weights = 0;
    for (let i = 0; i < list.length; i += 2) {
      if (list[i + 1] < 0) fail('第 ' + (i / 2 + 1) + ' 组权重不能为负数');
      sum += list[i] * list[i + 1];
      weights += list[i + 1];
      if (!Number.isFinite(sum) || !Number.isFinite(weights)) fail('加权计算超出可计算范围');
    }
    if (weights === 0) fail('权重之和不能为 0');
    return fmt(sum / weights, '加权均值超出可计算范围');
  }

  function geometricMean(input) {
    const list = realList(input, '非负数列');
    let hasZero = false;
    let logSum = 0;
    for (const value of list) {
      if (value < 0) fail('几何均值只接受非负数');
      if (value === 0) hasZero = true;
      else logSum += Math.log(value);
    }
    if (hasZero) return '0';
    return fmt(Math.exp(logSum / list.length), '几何均值超出可计算范围');
  }

  function harmonicMean(input) {
    const list = realList(input, '正数列');
    let min = Infinity;
    for (const value of list) {
      if (value <= 0) fail('调和均值只接受正数');
      if (value < min) min = value;
    }
    let scaled = 0;
    for (const value of list) scaled += min / value;
    return fmt(min * (list.length / scaled), '调和均值超出可计算范围');
  }

  function rootMeanSquare(input) {
    const list = realList(input, '数列');
    let max = 0;
    for (const value of list) max = Math.max(max, Math.abs(value));
    if (max === 0) return '0';
    let sum = 0;
    for (const value of list) {
      const ratio = value / max;
      sum += ratio * ratio;
    }
    return fmt(max * Math.sqrt(sum / list.length), '均方根超出可计算范围');
  }

  function mode(input) {
    const list = realList(input, '数列');
    const counts = new Map();
    let top = 0;
    for (const value of list) {
      const count = (counts.get(value) || 0) + 1;
      counts.set(value, count);
      if (count > top) top = count;
    }
    if (top === 1) return '无众数（各数值均只出现 1 次）';
    const modes = [];
    for (const [value, count] of counts) {
      if (count === top) modes.push(value);
    }
    modes.sort((a, b) => a - b);
    return modes.map(value => fmt(value)).join(', ');
  }

  function rangeQuartile(input) {
    const list = realList(input, '数列');
    const sorted = list.slice().sort((a, b) => a - b);
    const n = sorted.length;
    const q1 = median(sorted.slice(0, Math.ceil(n / 2)));
    const q2 = median(sorted);
    const q3 = median(sorted.slice(Math.floor(n / 2)));
    const range = sorted[n - 1] - sorted[0];
    return '极差：' + fmt(range, '极差超出可计算范围')
      + '；Q1：' + fmt(q1)
      + '；Q2：' + fmt(q2)
      + '；Q3：' + fmt(q3);
  }

  function factorial(input) {
    const n = integer(single(input, '阶乘的参数 n'), '阶乘的参数 n', 0, FACT_MAX);
    let result = 1n;
    for (let i = 2; i <= n; i++) result *= BigInt(i);
    return String(result);
  }

  function permutationCombination(input) {
    const [n, k] = ints(input, 2, 'n,k');
    if (n < 0 || k < 0 || k > n || k > FACT_MAX) fail('必须满足 0 ≤ k ≤ n，且 k ≤ 170');
    let permutations = 1n, divisor = 1n;
    for (let i = 0; i < k; i++) {
      permutations *= BigInt(n-i);
      divisor *= BigInt(i+1);
    }
    return '排列数：' + permutations + '；组合数：' + (permutations/divisor);
  }

  function fibonacci(input) {
    const n = integer(single(input, '项数 n'), '项数 n', 0, 1476);
    let a = 0n, b = 1n;
    for (let i = 0; i < n; i++) [a,b] = [b,a+b];
    return String(a);
  }

  function arithmeticSequence(input) {
    const list = parts(input, '首项、公差和项数');
    if (list.length !== 3) fail('首项、公差和项数需要 3 个值，用英文逗号分隔');
    const first = number(list[0], '首项');
    const diff = number(list[1], '公差');
    const n = integer(list[2], '项数 n', 1, MAX_TERMS);
    const terms = [];
    let term = first;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      if (!Number.isFinite(term)) fail('等差数列的项超出可计算范围');
      terms.push(fmt(term));
      sum += term;
      if (!Number.isFinite(sum)) fail('等差数列前 n 项和超出可计算范围');
      if (i + 1 < n) term += diff;
    }
    return sequenceResult(terms, n, term, sum);
  }

  function geometricSequence(input) {
    const list = parts(input, '首项、公比和项数');
    if (list.length !== 3) fail('首项、公比和项数需要 3 个值，用英文逗号分隔');
    const first = number(list[0], '首项');
    const ratio = number(list[1], '公比');
    const n = integer(list[2], '项数 n', 1, MAX_TERMS);
    if (first === 0) fail('等比数列的首项不能为 0');
    if (ratio === 0) fail('等比数列的公比不能为 0');
    const terms = [];
    let term = first;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      if (!Number.isFinite(term)) fail('等比数列的项超出可计算范围');
      terms.push(fmt(term));
      sum += term;
      if (!Number.isFinite(sum)) fail('等比数列前 n 项和超出可计算范围');
      if (i + 1 < n) term *= ratio;
    }
    return sequenceResult(terms, n, term, sum);
  }

  function quadratic(input) {
    const [a, b, c] = exact(input, 3, '二次项系数、一次项系数和常数项');
    if (a === 0) fail('二次项系数 a 不能为 0');
    const discriminant = b * b - 4 * a * c;
    if (!Number.isFinite(discriminant)) fail('判别式超出可计算范围');
    if (discriminant < 0) return '无实数根';
    if (discriminant === 0) {
      return 'x₁ = x₂ = ' + fmt(-b / (2 * a), '方程的根超出可计算范围');
    }
    const sqrt = Math.sqrt(discriminant);
    const q = -b / 2 - (b < 0 ? -sqrt : sqrt) / 2;
    let x1 = q / a;
    let x2 = c / q;
    if (x1 > x2) [x1, x2] = [x2, x1];
    return 'x₁ = ' + fmt(x1, '方程的根超出可计算范围')
      + '；x₂ = ' + fmt(x2, '方程的根超出可计算范围');
  }

  function linearSystem(input) {
    const [a, b, c, d, e, f] = exact(input, 6, '方程组系数 a,b,c,d,e,f');
    const det = a * e - b * d;
    if (!Number.isFinite(det)) fail('系数行列式超出可计算范围');
    if (det === 0) return '无唯一解（系数行列式为 0）';
    const x = (c * e - b * f) / det;
    const y = (a * f - c * d) / det;
    return 'x = ' + fmt(x, 'x 超出可计算范围')
      + '；y = ' + fmt(y, 'y 超出可计算范围');
  }

  function logarithm(input) {
    const [value, base] = exact(input, 2, '真数和底数');
    if (value <= 0) fail('真数必须大于 0');
    if (base <= 0) fail('底数必须大于 0');
    if (base === 1) fail('底数不能等于 1');
    return fmt(Math.log(value) / Math.log(base), '对数结果超出可计算范围');
  }

  add('num-percent', 'math', '百分比计算', '输入部分值,总数，逗号分隔，求百分比', '3,5', { '计算': percent });
  add('num-growth', 'math', '增长率计算', '输入初始值,最终值，逗号分隔，求增长率', '100,120', { '计算': growth });
  add('num-weighted-mean', 'math', '加权均值', '成对输入数值,权重（至少一组），逗号分隔', '80,2,90,3', { '计算': weightedMean });
  add('num-geometric-mean', 'math', '几何均值', '输入非负数列，逗号分隔，求几何均值', '2,8', { '计算': geometricMean });
  add('num-harmonic-mean', 'math', '调和均值', '输入正数列，逗号分隔，求调和均值', '2,6', { '计算': harmonicMean });
  add('num-rms', 'math', '均方根', '输入实数数列，逗号分隔，求均方根', '3,4', { '计算': rootMeanSquare });
  add('num-mode', 'math', '众数', '输入数列，逗号分隔，输出出现次数最多的数', '1,2,2,3', { '计算': mode });
  add('num-range-quartile', 'math', '极差与四分位', '输入数列，逗号分隔，按中位数分割法求极差与 Q1/Q2/Q3', '1,2,3,4,5', { '计算': rangeQuartile });
  add('num-factorial', 'math', '阶乘', '输入非负整数 n（0–170），求 n 的阶乘', '5', { '计算': factorial });
  add('num-permutation-combination', 'math', '排列组合', '输入 n,k（n≥k≥0 的整数），逗号分隔', '5,2', { '计算': permutationCombination });
  add('num-fibonacci', 'math', '斐波那契', '输入项数 n（0–1476，F₀=0，F₁=1），求第 n 项', '10', { '计算': fibonacci });
  add('num-arithmetic-sequence', 'math', '等差数列', '输入首项,公差,项数 n（1–1000），逗号分隔', '1,2,5', { '计算': arithmeticSequence });
  add('num-geometric-sequence', 'math', '等比数列', '输入首项,公比,项数 n（1–1000），逗号分隔', '1,2,5', { '计算': geometricSequence });
  add('num-quadratic', 'math', '一元二次方程', '输入 a,b,c（a≠0），解 ax²+bx+c=0，逗号分隔', '1,-3,2', { '计算': quadratic });
  add('num-linear-system', 'math', '二元一次方程组', '输入 a,b,c,d,e,f，解 ax+by=c 与 dx+ey=f', '2,1,5,1,-1,1', { '计算': linearSystem });
  add('num-logarithm', 'math', '对数', '输入真数,底数（真数>0，底数>0且≠1），逗号分隔', '8,2', { '计算': logarithm });
})();
