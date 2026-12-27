/* logic.js - 数字逻辑教学工具（20 项，浏览器 IIFE，依赖全局 add） */
(function () {
  'use strict';

  if (typeof add !== 'function') return;

  /* ---------- 输入校验与通用格式 ---------- */

  function fields(input, min, max, label) {
    if (typeof input !== 'string') throw new Error('输入必须是文本');
    var raw = input.trim();
    if (!raw) throw new Error('请输入' + label);
    var list = raw.split(/[,，]/).map(function (item) { return item.trim(); });
    if (list.length < min || list.length > max) {
      var span = min === max ? String(min) : min + '–' + max;
      throw new Error(label + '需要 ' + span + ' 项，用英文逗号分隔');
    }
    for (var i = 0; i < list.length; i++) {
      if (!list[i]) throw new Error(label + '第 ' + (i + 1) + ' 项不能为空');
    }
    return list;
  }

  function bit(token, label) {
    var s = String(token).trim();
    if (s !== '0' && s !== '1') throw new Error(label + '只能是 0 或 1');
    return s === '1' ? 1 : 0;
  }

  function bits(token, label) {
    var s = String(token).trim();
    if (!/^[01]+$/.test(s)) throw new Error(label + '必须是仅含 0 和 1 的二进制串');
    return s;
  }

  function uint(token, min, max, label) {
    var s = String(token).trim();
    if (!/^\d+$/.test(s)) throw new Error(label + '必须是整数');
    var value = Number(s);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    }
    return value;
  }

  function decimal(token, label) {
    var s = String(token).trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) {
      throw new Error(label + '不是有效数字');
    }
    var value = Number(s);
    if (!Number.isFinite(value)) throw new Error(label + '超出可计算范围');
    return value;
  }

  function pad(binary, width) {
    while (binary.length < width) binary = '0' + binary;
    return binary;
  }

  function binOf(value, width) {
    return pad((value >>> 0).toString(2).slice(-width), width);
  }

  function fmt(value, digits) {
    if (!Number.isFinite(value)) throw new Error('计算超出范围，请检查输入');
    var s = value.toFixed(digits == null ? 6 : digits);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0') s = '0';
    return s;
  }

  function signed(value) {
    return (value > 0 ? '+' : '') + value;
  }

  function popcount(value) {
    var count = 0;
    while (value) {
      count += value & 1;
      value >>>= 1;
    }
    return count;
  }

  /* ---------- 1. 基本门电路 ---------- */

  add('logic-gate', 'eng', '基本门电路',
    '输入两个逻辑位 A,B（各为 0 或 1，英文逗号分隔），一次求出与、或、非、与非、或非、异或、同或 7 种基本门的输出',
    '1,0', {
      '计算': function (s) {
        var f = fields(s, 2, 2, 'A,B');
        var a = bit(f[0], 'A'), b = bit(f[1], 'B');
        var and = a & b, or = a | b, xor = a ^ b;
        return [
          'A=' + a + '，B=' + b,
          '与 AND：A·B = ' + and,
          '或 OR：A+B = ' + or,
          '非 NOT：A\' = ' + (1 - a) + '，B\' = ' + (1 - b),
          '与非 NAND：(A·B)\' = ' + (1 - and),
          '或非 NOR：(A+B)\' = ' + (1 - or),
          '异或 XOR：A⊕B = ' + xor,
          '同或 XNOR：(A⊕B)\' = ' + (1 - xor)
        ].join('\n');
      }
    });

  /* ---------- 2. 最小项真值表 ---------- */

  add('logic-truth', 'eng', '最小项真值表',
    '输入变量个数（1–4）与最小项编号列表，如 3,1,2,5,7；只输入变量个数表示 F=0。输出真值表、Σm 表达式和标准与或式',
    '3,1,2,5,7', {
      '计算': function (s) {
        var f = fields(s, 1, 17, '变量个数与最小项编号');
        var n = uint(f[0], 1, 4, '变量个数');
        var total = 1 << n;
        var seen = {}, terms = [];
        for (var i = 1; i < f.length; i++) {
          var m = uint(f[i], 0, total - 1, '第 ' + i + ' 个最小项');
          if (!seen[m]) { seen[m] = true; terms.push(m); }
        }
        terms.sort(function (x, y) { return x - y; });
        var vars = 'ABCD'.slice(0, n).split('');
        var lines = ['变量：' + vars.join(' ') + '（' + vars[0] + ' 为最高位）'];
        if (terms.length) {
          lines.push('最小项：F(' + vars.join(',') + ') = Σm(' + terms.join(',') + ')');
        } else {
          lines.push('最小项：无（F 恒为 0）');
        }
        lines.push(vars.join(' ') + ' | F');
        for (var row = 0; row < total; row++) {
          lines.push(binOf(row, n).split('').join(' ') + ' | ' + (seen[row] ? 1 : 0));
        }
        var sop = terms.length ? terms.map(function (m) {
          var term = '';
          for (var b = n - 1; b >= 0; b--) term += vars[n - 1 - b] + ((m >> b) & 1 ? '' : '\'');
          return term;
        }).join(' + ') : '0';
        lines.push('标准与或式：F = ' + sop);
        return lines.join('\n');
      }
    });

  /* ---------- 3. 卡诺图化简 ---------- */

  function primeImplicants(ones, n) {
    var full = (1 << n) - 1;
    function key(t) { return t.val + '/' + t.mask; }
    function listKey(t) { return key(t); }
    var current = ones.map(function (m) { return { val: m, mask: 0 }; });
    var primes = new Map();
    while (current.length) {
      var used = new Set();
      var nextMap = new Map();
      for (var i = 0; i < current.length; i++) {
        for (var j = i + 1; j < current.length; j++) {
          var a = current[i], b = current[j];
          if (a.mask !== b.mask) continue;
          var diff = (a.val ^ b.val) & (full ^ a.mask);
          if (popcount(diff) !== 1) continue;
          used.add(listKey(a));
          used.add(listKey(b));
          var merged = { val: a.val & (full ^ diff), mask: a.mask | diff };
          nextMap.set(key(merged), merged);
        }
      }
      current.forEach(function (t) { if (!used.has(listKey(t))) primes.set(key(t), t); });
      current = Array.from(nextMap.values());
    }
    return Array.from(primes.values());
  }

  function termText(term, n) {
    var letters = 'ABCD';
    var out = '';
    for (var b = n - 1; b >= 0; b--) {
      if (term.mask & (1 << b)) continue;
      out += letters[n - 1 - b] + ((term.val & (1 << b)) ? '' : '\'');
    }
    return out || '1';
  }

  function kmapText(ones, n) {
    var on = {};
    ones.forEach(function (m) { on[m] = true; });
    var colBits = n === 2 ? 1 : 2;
    var rowBits = n - colBits;
    function gray(width) {
      var out = [];
      for (var i = 0; i < (1 << width); i++) out.push(pad((i ^ (i >> 1)).toString(2), width));
      return out;
    }
    var rows = gray(rowBits), cols = gray(colBits);
    var rowName = rowBits === 1 ? 'A' : 'AB';
    var colName = colBits === 1 ? 'B' : (n === 3 ? 'BC' : 'CD');
    var lines = [rowName + '\\' + colName + ' | ' + cols.join(' ')];
    rows.forEach(function (r) {
      var rv = parseInt(r, 2);
      var cells = cols.map(function (c) {
        var m = (rv << colBits) | parseInt(c, 2);
        return on[m] ? '1' : '0';
      });
      lines.push(r + ' | ' + cells.join(' '));
    });
    return lines.join('\n');
  }

  add('logic-kmap', 'eng', '卡诺图化简',
    '输入变量个数（2–4）与最小项编号列表，如 4,0,1,2,5,8,9,10；只输入变量个数表示 F=0。输出格雷码卡诺图、质蕴涵项与最简与或式',
    '4,0,1,2,5,8,9,10', {
      '计算': function (s) {
        var f = fields(s, 1, 17, '变量个数与最小项编号');
        var n = uint(f[0], 2, 4, '变量个数');
        var total = 1 << n, full = total - 1;
        var seen = {}, ones = [];
        for (var i = 1; i < f.length; i++) {
          var m = uint(f[i], 0, total - 1, '第 ' + i + ' 个最小项');
          if (!seen[m]) { seen[m] = true; ones.push(m); }
        }
        ones.sort(function (x, y) { return x - y; });
        var vars = 'ABCD'.slice(0, n).split('').join(' ');
        var lines = ['变量：' + vars + '（A 为最高位，卡诺图行列均按格雷码排列）'];
        lines.push(ones.length ? '最小项：Σm(' + ones.join(',') + ')' : '最小项：无（F 恒为 0）');
        lines.push(kmapText(ones, n));
        if (!ones.length) {
          lines.push('质蕴涵项：无');
          lines.push('最简与或式：F = 0');
          return lines.join('\n');
        }
        var primes = primeImplicants(ones, n);
        primes.sort(function (a, b) {
          return (popcount(b.mask) - popcount(a.mask)) || (a.val - b.val);
        });
        var target = 0, covers = [], literals = [];
        ones.forEach(function (m) { target |= 1 << m; });
        primes.forEach(function (t) {
          var cover = 0;
          ones.forEach(function (m) {
            if ((m & (full ^ t.mask)) === t.val) cover |= 1 << m;
          });
          covers.push(cover);
          literals.push(n - popcount(t.mask));
        });
        var best = null;
        var count = primes.length;
        for (var subset = 1; subset < (1 << count); subset++) {
          var cover = 0, terms = 0, lits = 0, chosen = [];
          for (var p = 0; p < count; p++) {
            if (subset & (1 << p)) {
              cover |= covers[p];
              terms++;
              lits += literals[p];
              chosen.push(p);
            }
          }
          if (cover !== target) continue;
          if (!best || terms < best.terms || (terms === best.terms && lits < best.literals)) {
            best = { terms: terms, literals: lits, chosen: chosen };
          }
        }
        var allPrimes = primes.map(function (t) { return termText(t, n); });
        var bestTerms = best.chosen.map(function (idx) { return primes[idx]; });
        bestTerms.sort(function (a, b) {
          return (popcount(b.mask) - popcount(a.mask)) || (a.val - b.val);
        });
        lines.push('质蕴涵项：' + allPrimes.join('、'));
        lines.push('最简与或式：F = ' + bestTerms.map(function (t) { return termText(t, n); }).join(' + '));
        return lines.join('\n');
      }
    });

  /* ---------- 4. 半加器 ---------- */

  add('logic-half-adder', 'eng', '半加器',
    '输入两个 1 位二进制数 A,B（各为 0 或 1），求半加器的本位和 S 与进位 C，并验算 A+B',
    '1,1', {
      '计算': function (s) {
        var f = fields(s, 2, 2, 'A,B');
        var a = bit(f[0], 'A'), b = bit(f[1], 'B');
        var sum = a ^ b, carry = a & b;
        return [
          'A=' + a + '，B=' + b,
          '本位和 S = A⊕B = ' + sum,
          '进位 C = A·B = ' + carry,
          '验算：' + a + ' + ' + b + ' = ' + carry + '' + sum + '₂（十进制 ' + (a + b) + '），即 C S = ' + carry + '' + sum
        ].join('\n');
      }
    });

  /* ---------- 5. 全加器 ---------- */

  add('logic-full-adder', 'eng', '全加器',
    '输入被加位 A、加位 B 与低位进位 Cin（各为 0 或 1），求全加器的本位和 S 与向高位的进位 Cout',
    '1,1,1', {
      '计算': function (s) {
        var f = fields(s, 3, 3, 'A,B,Cin');
        var a = bit(f[0], 'A'), b = bit(f[1], 'B'), cin = bit(f[2], 'Cin');
        var half = a ^ b;
        var sum = half ^ cin;
        var cout = (a & b) | (cin & half);
        var total = a + b + cin;
        return [
          'A=' + a + '，B=' + b + '，Cin=' + cin,
          '本位和 S = A⊕B⊕Cin = ' + sum,
          '进位 Cout = A·B + Cin·(A⊕B) = ' + cout,
          '中间量：A⊕B = ' + half + '，A·B = ' + (a & b),
          '验算：' + a + ' + ' + b + ' + ' + cin + ' = ' + cout + '' + sum + '₂（十进制 ' + total + '），即 Cout S = ' + cout + '' + sum
        ].join('\n');
      }
    });

  /* ---------- 6. 多位二进制加法器 ---------- */

  add('logic-adder', 'eng', '多位二进制加法器',
    '输入两个等宽二进制数 A,B（1–12 位，英文逗号分隔）及可选进位 Cin（0 或 1，缺省 0），如 1011,0110；展示逐位进位链并输出和',
    '1011,0110', {
      '计算': function (s) {
        var f = fields(s, 2, 3, 'A,B 与可选进位 Cin');
        var a = bits(f[0], 'A'), b = bits(f[1], 'B');
        if (a.length !== b.length) {
          throw new Error('A 和 B 的位数必须相同（当前 ' + a.length + ' 位与 ' + b.length + ' 位）');
        }
        if (a.length > 12) throw new Error('A 和 B 的位数必须在 1 到 12 之间');
        var cin = f.length === 3 ? bit(f[2], '进位 Cin') : 0;
        var carry = cin, sumBits = '', steps = [];
        for (var i = a.length - 1; i >= 0; i--) {
          var x = a.charCodeAt(i) - 48, y = b.charCodeAt(i) - 48;
          var t = x + y + carry, sbit = t & 1, next = t >> 1;
          steps.push('第 ' + (a.length - i) + ' 位（从右往左）：' + x + ' + ' + y + ' + 进位 ' + carry + ' = ' + t + ' → 本位 ' + sbit + '，进位 ' + next);
          sumBits = sbit + sumBits;
          carry = next;
        }
        var full = (carry ? '1' : '') + sumBits;
        var da = parseInt(a, 2), db = parseInt(b, 2);
        return [
          'A = ' + a + '₂（' + da + '），B = ' + b + '₂（' + db + '），Cin = ' + cin,
          '逐位进位（从最低位起）：',
          steps.join('\n'),
          '结果：' + full + '₂（十进制 ' + (da + db + cin) + '），最高位进位 Cout = ' + carry
        ].join('\n');
      }
    });

  /* ---------- 7. 补码减法器 ---------- */

  add('logic-subtractor', 'eng', '补码减法器',
    '输入两个等宽二进制数 A,B（2–8 位补码，英文逗号分隔），如 0101,0011；用“A + (−B 的补码) + 1”计算 A−B，并给出 Z、N、C、V 标志',
    '0101,0011', {
      '计算': function (s) {
        var f = fields(s, 2, 2, 'A,B');
        var a = bits(f[0], 'A'), b = bits(f[1], 'B');
        if (a.length !== b.length) {
          throw new Error('A 和 B 的位数必须相同（当前 ' + a.length + ' 位与 ' + b.length + ' 位）');
        }
        var n = a.length;
        if (n < 2 || n > 8) throw new Error('补码位宽必须在 2 到 8 位之间');
        var mod = 1 << n, half = 1 << (n - 1), mask = mod - 1;
        var ua = parseInt(a, 2), ub = parseInt(b, 2);
        var sa = ua >= half ? ua - mod : ua;
        var sb = ub >= half ? ub - mod : ub;
        var real = sa - sb;
        var negB = ((mask ^ ub) + 1) & mask;
        var total = ua + (mask ^ ub) + 1;
        var low = total & mask;
        var cout = total > mask ? 1 : 0;
        var sr = low >= half ? low - mod : low;
        var Z = low === 0 ? 1 : 0;
        var N = (low >> (n - 1)) & 1;
        var V = ((sa < 0) !== (sb < 0) && (sr < 0) !== (sa < 0)) ? 1 : 0;
        var fit = real >= -half && real <= half - 1;
        var range = -half + '～' + (half - 1);
        return [
          '位宽：' + n + ' 位补码（表示范围 ' + range + '）',
          'A = ' + a + '₂（' + signed(sa) + '），B = ' + b + '₂（' + signed(sb) + '）',
          '−B 的补码 = ' + binOf(negB, n) + '₂',
          '相加：' + a + ' + ' + binOf(negB, n) + ' + 1 = ' + total.toString(2) + '₂ → 低 ' + n + ' 位 ' + binOf(low, n) + '₂，Cout = ' + cout,
          '结果位模式：' + binOf(low, n) + '₂，按补码解释为 ' + signed(sr),
          '数学差：' + signed(sa) + ' − ' + signed(sb) + ' = ' + signed(real) + (fit ? '（在 ' + n + ' 位补码范围内）' : '（超出 ' + n + ' 位补码范围，发生溢出）'),
          '标志：Z=' + Z + '（' + (Z ? '结果为零' : '结果非零') + '），N=' + N + '（' + (N ? '结果为负' : '结果非负') + '），C=' + cout + '（' + (cout ? '无借位' : '有借位') + '），V=' + V + '（' + (V ? '有有符号溢出' : '无有符号溢出') + '）'
        ].join('\n');
      }
    });

  /* ---------- 8. 数值比较器 ---------- */

  add('logic-comparator', 'eng', '数值比较器',
    '输入两个等宽二进制数 A,B（1–8 位，英文逗号分隔），如 1010,1001；输出 A>B、A=B、A<B 三个比较结果',
    '1010,1001', {
      '计算': function (s) {
        var f = fields(s, 2, 2, 'A,B');
        var a = bits(f[0], 'A'), b = bits(f[1], 'B');
        if (a.length !== b.length) {
          throw new Error('A 和 B 的位数必须相同（当前 ' + a.length + ' 位与 ' + b.length + ' 位）');
        }
        if (a.length > 8) throw new Error('A 和 B 的位数必须在 1 到 8 之间');
        var da = parseInt(a, 2), db = parseInt(b, 2);
        var gt = da > db ? 1 : 0, eq = da === db ? 1 : 0, lt = da < db ? 1 : 0;
        var diff = '';
        for (var i = 0; i < a.length; i++) {
          if (a.charAt(i) !== b.charAt(i)) {
            diff = '首先不同的位是从高到低第 ' + (i + 1) + ' 位（A=' + a.charAt(i) + '，B=' + b.charAt(i) + '）';
            break;
          }
        }
        return [
          'A = ' + a + '₂（' + da + '），B = ' + b + '₂（' + db + '）',
          'A > B：' + gt,
          'A = B：' + eq,
          'A < B：' + lt,
          '结论：' + (gt ? 'A > B' : lt ? 'A < B' : 'A = B') + (diff ? '；' + diff : '；两数各位完全相同')
        ].join('\n');
      }
    });

  /* ---------- 9. 多路选择器 ---------- */

  add('logic-mux', 'eng', '多路选择器',
    '输入选择端 S（1–3 位二进制）与 2^|S| 个数据位 D0…Dn（0/1），英文逗号分隔；如 4 选 1：10,1,0,1,1 表示 S=10 时输出 D2',
    '10,1,0,1,1', {
      '计算': function (s) {
        var f = fields(s, 3, 9, '选择端 S 与数据位');
        var sel = bits(f[0], '选择端 S');
        if (sel.length > 3) throw new Error('选择端 S 的位数必须在 1 到 3 之间');
        var count = 1 << sel.length;
        if (f.length !== count + 1) {
          throw new Error('S 为 ' + sel.length + ' 位时需要 ' + count + ' 个数据位 D0…D' + (count - 1) + '（当前 ' + (f.length - 1) + ' 个）');
        }
        var data = [];
        for (var i = 0; i < count; i++) data.push(bit(f[i + 1], '数据位 D' + i));
        var idx = parseInt(sel, 2);
        var dataLine = data.map(function (v, i) { return 'D' + i + '=' + v; }).join('，');
        return [
          '选择端 S = ' + sel + '₂（十进制 ' + idx + '），共 ' + count + ' 路输入 → 选中 D' + idx,
          '数据输入：' + dataLine,
          '输出 Y = D' + idx + ' = ' + data[idx],
          '其余通道 D' + data.map(function (_, i) { return i; }).filter(function (i) { return i !== idx; }).join('、D') + ' 不参与输出'
        ].join('\n');
      }
    });

  /* ---------- 10. 数据分配器 ---------- */

  add('logic-demux', 'eng', '数据分配器',
    '输入数据 D（0/1）与选择端 S（1–3 位二进制），英文逗号分隔，如 1,10；把 D 分配到 2^|S| 路输出 Y0…Yn 中的一路，其余为 0',
    '1,10', {
      '计算': function (s) {
        var f = fields(s, 2, 2, '数据 D 与选择端 S');
        var d = bit(f[0], '数据 D');
        var sel = bits(f[1], '选择端 S');
        if (sel.length > 3) throw new Error('选择端 S 的位数必须在 1 到 3 之间');
        var count = 1 << sel.length, idx = parseInt(sel, 2);
        var outs = [];
        for (var i = 0; i < count; i++) outs.push('Y' + i + '=' + (i === idx ? d : 0));
        return [
          '数据 D = ' + d + '，选择端 S = ' + sel + '₂（十进制 ' + idx + '），共 ' + count + ' 路输出',
          outs.join('，'),
          '结论：D 被分配到 Y' + idx + '，其余输出为 0'
        ].join('\n');
      }
    });

  /* ---------- 11. 二进制译码器 ---------- */

  add('logic-decoder', 'eng', '二进制译码器',
    '输入 1–4 位二进制码（仅含 0/1），如 101；输出高电平有效与低电平有效两排独热码 Y0…Yn',
    '101', {
      '计算': function (s) {
        var f = fields(s, 1, 1, '二进制输入码');
        var code = bits(f[0], '输入码');
        if (code.length > 4) throw new Error('输入码的位数必须在 1 到 4 之间');
        var n = code.length, count = 1 << n, idx = parseInt(code, 2);
        var high = '', low = '';
        for (var i = count - 1; i >= 0; i--) {
          high += i === idx ? '1' : '0';
          low += i === idx ? '0' : '1';
        }
        return [
          '输入：' + code + '₂（十进制 ' + idx + '），n = ' + n + '，共 ' + count + ' 路输出',
          '高电平有效 Y' + (count - 1) + '…Y0：' + high + '（仅 Y' + idx + '=1）',
          '低电平有效 Y' + (count - 1) + '\'…Y0\'：' + low + '（仅 Y' + idx + '\'=0）',
          '说明：译码器把 n 位二进制码转换为 2^n 路独热码，任一时刻只有被选中的一路有效'
        ].join('\n');
      }
    });

  /* ---------- 12. 优先编码器 ---------- */

  add('logic-encoder', 'eng', '优先编码器',
    '输入 4 个或 8 个请求位 I0…I3 / I0…I7（各为 0/1，英文逗号分隔），下标越大优先级越高；输出最高优先级编号、二进制码和有效位 GS',
    '0,1,0,1,0,0,0,0', {
      '计算': function (s) {
        var f = fields(s, 4, 8, '请求输入位');
        if (f.length !== 4 && f.length !== 8) throw new Error('请输入 4 个或 8 个输入位（对应 I0…I3 或 I0…I7）');
        var req = [];
        for (var i = 0; i < f.length; i++) req.push(bit(f[i], 'I' + i));
        var width = f.length === 4 ? 2 : 3;
        var top = -1;
        for (var j = req.length - 1; j >= 0; j--) {
          if (req[j]) { top = j; break; }
        }
        var inputLine = req.map(function (v, i) { return 'I' + i + '=' + v; }).join('，');
        if (top < 0) {
          return [
            '输入：' + inputLine,
            '最高优先级请求：无（全部输入为 0）',
            '编码输出：Y = ' + pad('0', width) + '₂（十进制 0），有效位 GS = 0',
            '说明：GS=0 表示没有任何请求，此时输出码无意义，仅 GS=1 时编码有效'
          ].join('\n');
        }
        return [
          '输入：' + inputLine,
          '最高优先级请求：I' + top + '（下标越大优先级越高）',
          '编码输出：Y = ' + binOf(top, width) + '₂（十进制 ' + top + '），有效位 GS = 1',
          '说明：即使低位同时有多个请求，也只对优先级最高的 I' + top + ' 编码'
        ].join('\n');
      }
    });

  /* ---------- 13. 奇偶校验 ---------- */

  add('logic-parity', 'eng', '奇偶校验',
    '输入数据位（1–32 位二进制）、校验类型（奇/偶）及可选接收校验位，英文逗号分隔；如 1011,偶 生成校验位，1011,偶,1 同时检错',
    '1011,偶', {
      '计算': function (s) {
        var f = fields(s, 2, 3, '数据位、校验类型与可选接收校验位');
        var data = bits(f[0], '数据位');
        if (data.length > 32) throw new Error('数据位长度必须在 1 到 32 位之间');
        var mode = f[1].toLowerCase();
        var target;
        if (mode === '偶' || mode === 'even') target = 0;
        else if (mode === '奇' || mode === 'odd') target = 1;
        else throw new Error('校验类型只能是 奇 或 偶');
        var modeName = target === 0 ? '偶' : '奇';
        var ones = 0;
        for (var i = 0; i < data.length; i++) if (data.charAt(i) === '1') ones++;
        var p = (ones & 1) ^ target;
        var lines = [
          '数据位：' + data + '（共 ' + data.length + ' 位，其中 1 的个数为 ' + ones + '）',
          '校验方式：' + modeName + '校验（数据位与校验位中 1 的总数应为' + (target === 0 ? '偶数' : '奇数') + '）',
          '校验位 P = ' + p + '（' + ones + ' + ' + p + ' = ' + (ones + p) + ' 个 1）',
          '发送码字（数据位在前，P 在末位）：' + data + p
        ];
        if (f.length === 3) {
          var recv = bit(f[2], '接收校验位');
          var totalOnes = ones + recv;
          var ok = (totalOnes & 1) === target;
          lines.push('接收校验位 R = ' + recv + '，数据位与 R 中共有 ' + totalOnes + ' 个 1');
          lines.push(ok ? '校验结果：通过，未发现奇数个位翻转' : '校验结果：失败，检测到奇数个位翻转（至少 1 位出错）');
          lines.push('说明：奇偶校验只能发现奇数个位错误，不能发现偶数个位错误，也不能定位或纠正错误');
        } else {
          lines.push('说明：接收端重新统计“数据位 + 校验位”中 1 的个数，与' + modeName + '校验要求不符即发现奇数个位错误');
        }
        return lines.join('\n');
      }
    });

  /* ---------- 14. 触发器次态 ---------- */

  add('logic-ff', 'eng', '触发器次态',
    '按特性方程求触发器次态。格式：SR,Q,S,R；JK,Q,J,K；D,Q,D；T,Q,T（位均为 0 或 1），如 JK,0,1,1，英文逗号分隔',
    'JK,0,1,1', {
      '计算': function (s) {
        var f = fields(s, 3, 4, '触发器类型、现态与输入');
        var type = f[0].toUpperCase();
        if (['SR', 'JK', 'D', 'T'].indexOf(type) < 0) throw new Error('触发器类型只能是 SR、JK、D 或 T');
        var need = (type === 'SR' || type === 'JK') ? 4 : 3;
        var format = type === 'SR' ? 'SR,Q,S,R' : type === 'JK' ? 'JK,Q,J,K' : type + ',Q,' + type;
        if (f.length !== need) throw new Error(type + ' 触发器需要 ' + need + ' 项：' + format);
        var q = bit(f[1], '现态 Q');
        var lines = ['触发器：' + type + ' 触发器', '现态 Q = ' + q];
        if (type === 'SR') {
          var sIn = bit(f[2], 'S'), rIn = bit(f[3], 'R');
          lines[1] += '，输入 S=' + sIn + '，R=' + rIn;
          lines.push('特性方程：Q+ = S + R\'·Q（约束 S·R = 0）');
          if (sIn === 1 && rIn === 1) {
            lines.push('动作：禁止 / 不定态（S=R=1 违反约束）');
            lines.push('次态 Q+ = X（无法确定，实际电路应避免）');
          } else {
            var srNext = sIn ? 1 : (rIn ? 0 : q);
            lines.push('动作：' + (sIn ? '置 1（S=1，R=0）' : rIn ? '置 0（S=0，R=1）' : '保持（S=0，R=0）'));
            lines.push('次态 Q+ = ' + srNext);
          }
        } else if (type === 'JK') {
          var j = bit(f[2], 'J'), k = bit(f[3], 'K');
          lines[1] += '，输入 J=' + j + '，K=' + k;
          lines.push('特性方程：Q+ = J·Q\' + K\'·Q');
          var jkNext = (j & (1 - q)) | ((1 - k) & q);
          var jkAct = j === 0 && k === 0 ? '保持' : j === 0 && k === 1 ? '置 0（复位）' : j === 1 && k === 0 ? '置 1（置位）' : '翻转';
          lines.push('动作：' + jkAct + '（J=' + j + '，K=' + k + '）');
          lines.push('次态 Q+ = ' + jkNext);
        } else if (type === 'D') {
          var d = bit(f[2], 'D');
          lines[1] += '，输入 D=' + d;
          lines.push('特性方程：Q+ = D');
          lines.push('动作：' + (d ? '置 1' : '置 0') + '（次态跟随输入 D）');
          lines.push('次态 Q+ = ' + d);
        } else {
          var t = bit(f[2], 'T');
          lines[1] += '，输入 T=' + t;
          lines.push('特性方程：Q+ = T⊕Q');
          lines.push('动作：' + (t ? '翻转' : '保持') + '（T=' + t + '）');
          lines.push('次态 Q+ = ' + (t ? 1 - q : q));
        }
        return lines.join('\n');
      }
    });

  /* ---------- 15. 移位寄存器 ---------- */

  add('logic-shiftreg', 'eng', '移位寄存器',
    '输入初始状态（1–8 位二进制）、串行输入位串（1–16 位二进制）与方向（L 左移 / R 右移），英文逗号分隔，如 1010,1101,L；逐拍显示状态与移出位',
    '1010,1101,左移', {
      '计算': function (s) {
        var f = fields(s, 3, 3, '初始状态、输入序列与方向');
        var init = bits(f[0], '初始状态'), seq = bits(f[1], '输入序列');
        if (init.length > 8) throw new Error('初始状态的位数必须在 1 到 8 位之间');
        if (seq.length > 16) throw new Error('输入序列长度必须在 1 到 16 位之间');
        var dir = f[2].toLowerCase();
        var left = dir === 'l' || dir === '左' || dir === '左移';
        var right = dir === 'r' || dir === '右' || dir === '右移';
        if (!left && !right) throw new Error('方向只能是 L（左移）或 R（右移）');
        var width = init.length, mask = (1 << width) - 1;
        var state = parseInt(init, 2), outBits = [], trace = [];
        for (var i = 0; i < seq.length; i++) {
          var input = seq.charCodeAt(i) - 48, out;
          if (left) {
            out = (state >> (width - 1)) & 1;
            state = ((state << 1) | input) & mask;
          } else {
            out = state & 1;
            state = (state >> 1) | (input << (width - 1));
          }
          outBits.push(out);
          trace.push('→(入 ' + input + '，出 ' + out + ') ' + binOf(state, width));
        }
        return [
          '位宽：' + width + ' 位，方向：' + (left ? '左移（最高位移出，最低位补入串行输入）' : '右移（最低位移出，最高位补入串行输入）'),
          '初始状态：' + init + '；串行输入序列：' + seq.split('').join(' '),
          '状态变化：' + init + ' ' + trace.join(' '),
          '移出位序列（从先到后）：' + outBits.join(' '),
          '最终状态：' + binOf(state, width) + '₂（十进制 ' + state + '）'
        ].join('\n');
      }
    });

  /* ---------- 16. 二进制计数器 ---------- */

  function stateTrace(values, width, maxFull) {
    function show(v) { return binOf(v, width) + '(' + v + ')'; }
    if (values.length <= maxFull) return values.map(show).join(' → ');
    return values.slice(0, 8).map(show).join(' → ') + ' → … → ' + values.slice(-4).map(show).join(' → ') + '（共 ' + values.length + ' 个状态，仅显示首尾）';
  }

  add('logic-counter', 'eng', '二进制计数器',
    '输入位宽（2–12）与时钟脉冲数（0–100000），可带初值，如 4,5 或 4,5,10；按模 2^位宽 递增计数并显示状态序列与回绕次数',
    '4,5', {
      '计算': function (s) {
        var f = fields(s, 2, 3, '位宽、脉冲数与可选初值');
        var n = uint(f[0], 2, 12, '位宽');
        var pulses = uint(f[1], 0, 100000, '时钟脉冲数');
        var mod = 1 << n;
        var init = f.length === 3 ? uint(f[2], 0, mod - 1, '初值') : 0;
        var mask = mod - 1, value = init, states = [value];
        for (var i = 0; i < pulses; i++) {
          value = (value + 1) & mask;
          states.push(value);
        }
        var total = init + pulses;
        var wraps = Math.floor(total / mod);
        return [
          '位宽：' + n + ' 位，计数范围 0–' + (mod - 1) + '（模 ' + mod + '）',
          '初值：' + binOf(init, n) + '₂（' + init + '），时钟脉冲数：' + pulses,
          '状态序列：' + stateTrace(states, n, 17),
          '最终状态：' + binOf(value, n) + '₂（十进制 ' + value + '），回绕 ' + wraps + ' 次',
          '规则：每个有效时钟沿加 1，计到 ' + (mod - 1) + ' 后下一个脉冲回到 0 并产生一次回绕'
        ].join('\n');
      }
    });

  /* ---------- 17. 模 N 计数器 ---------- */

  add('logic-modcounter', 'eng', '模 N 计数器',
    '输入模值 N（2–64）与时钟脉冲数（0–100000），可带初值（0～N−1），如 10,13 或 10,13,8；状态按 0→…→N−1→0 循环',
    '10,13', {
      '计算': function (s) {
        var f = fields(s, 2, 3, '模值 N、脉冲数与可选初值');
        var n = uint(f[0], 2, 64, '模值 N');
        var pulses = uint(f[1], 0, 100000, '时钟脉冲数');
        var init = f.length === 3 ? uint(f[2], 0, n - 1, '初值') : 0;
        var value = init, states = [value];
        for (var i = 0; i < pulses; i++) {
          value = (value + 1) % n;
          states.push(value);
        }
        var total = init + pulses;
        var wraps = Math.floor(total / n);
        var width = Math.ceil(Math.log2(n));
        var seq = states.length <= 17
          ? states.join(' → ')
          : states.slice(0, 8).join(' → ') + ' → … → ' + states.slice(-4).join(' → ') + '（共 ' + states.length + ' 个状态，仅显示首尾）';
        return [
          '模值 N = ' + n + '（有效状态 0–' + (n - 1) + '，每 ' + n + ' 个脉冲循环一次）',
          '初值：' + init + '，时钟脉冲数：' + pulses,
          '计数状态：' + seq,
          '最终状态：' + value + '（' + binOf(value, width) + '₂），回绕 ' + wraps + ' 次',
          '规则：计到 N−1 后下一个脉冲回到 0；若 N 不是 2 的幂，剩余二进制码为无效状态'
        ].join('\n');
      }
    });

  /* ---------- 18. 序列检测器 ---------- */

  add('logic-seqdetect', 'eng', '序列检测器',
    '输入目标序列（1–8 位二进制）与输入位流（1–32 位二进制），英文逗号分隔，如 101,1101011；按可重叠方式检测并列出匹配位置',
    '101,1101011', {
      '计算': function (s) {
        var f = fields(s, 2, 2, '目标序列与输入位流');
        var pat = bits(f[0], '目标序列'), stream = bits(f[1], '输入位流');
        if (pat.length > 8) throw new Error('目标序列长度必须在 1 到 8 位之间');
        if (stream.length > 32) throw new Error('输入位流长度必须在 1 到 32 位之间');
        var hits = [];
        for (var i = 0; i + pat.length <= stream.length; i++) {
          if (stream.slice(i, i + pat.length) === pat) hits.push(i + 1);
        }
        var lines = [
          '目标序列：' + pat + '（长度 ' + pat.length + '，允许重叠检测）',
          '输入位流：' + stream + '（长度 ' + stream.length + '）',
          '匹配次数：' + hits.length
        ];
        if (hits.length) {
          lines.push('匹配位置（起始位从 1 开始）：' + hits.map(function (p) {
            return '第 ' + p + ' 位 [' + p + '–' + (p + pat.length - 1) + ']';
          }).join('、'));
          lines.push('说明：每发现一次匹配后，从下一个位置继续检测；重叠的匹配分别计数，例如 101 在 1101011 中匹配第 2–4 位和第 4–6 位，共用第 4 位');
        } else {
          lines.push('结论：输入位流中没有出现目标序列');
        }
        return lines.join('\n');
      }
    });

  /* ---------- 19. 线性反馈移位寄存器 ---------- */

  add('logic-lfsr', 'eng', '线性反馈移位寄存器',
    '输入位宽 n（3–8）、n 位非零初值二进制与步数（0–300），英文逗号分隔，如 4,0001,15；采用最大长度抽头，输出状态序列与串行输出位',
    '4,0001,15', {
      '计算': function (s) {
        var f = fields(s, 3, 3, '位宽、初值与步数');
        var n = uint(f[0], 3, 8, '位宽');
        var init = bits(f[1], '初值');
        var steps = uint(f[2], 0, 300, '步数');
        if (init.length !== n) throw new Error('初值必须正好是 ' + n + ' 位二进制数（当前 ' + init.length + ' 位）');
        if (init.indexOf('1') < 0) throw new Error('初值不能为全 0，否则 LFSR 会一直停在 0 状态');
        var taps = { 3: [3, 2], 4: [4, 3], 5: [5, 3], 6: [6, 5], 7: [7, 6], 8: [8, 6, 5, 4] }[n];
        var period = (1 << n) - 1, mask = period;
        var state = parseInt(init, 2), states = [state], outs = [];
        for (var step = 0; step < steps; step++) {
          outs.push((state >> (n - 1)) & 1);
          var feedback = 0;
          for (var t = 0; t < taps.length; t++) feedback ^= (state >> (taps[t] - 1)) & 1;
          state = ((state << 1) & mask) | feedback;
          states.push(state);
        }
        var stateStrings = states.map(function (v) { return binOf(v, n); });
        var trace = stateStrings.length <= 17
          ? stateStrings.join(' → ')
          : stateStrings.slice(0, 8).join(' → ') + ' → … → ' + stateStrings.slice(-4).join(' → ') + '（共 ' + stateStrings.length + ' 个状态，仅显示首尾）';
        var outText = !outs.length ? '无（步数为 0）'
          : outs.length <= 32 ? outs.join('')
            : outs.slice(0, 24).join('') + '…' + outs.slice(-8).join('') + '（共 ' + outs.length + ' 位）';
        var cycleText = steps === period
          ? '经过 ' + period + ' 拍后回到初值 ' + init + '，达到最大周期 ' + period
          : steps > period
            ? '步数已超过一个周期，序列每 ' + period + ' 拍重复一次'
            : '尚未走完一个周期，该抽头组合的最大周期为 ' + period;
        return [
          '位宽 n = ' + n + '，最大长度抽头：第 ' + taps.join('、') + ' 位（从低位起编号，最低位为第 1 位）',
          '反馈方式：新最低位 = 各抽头位异或；每拍左移一位，并移出原最高位作为串行输出',
          '初值：' + init + '，步数：' + steps + '，理论周期：2^' + n + '−1 = ' + period,
          '状态序列（含初态）：' + trace,
          '串行输出位（共 ' + steps + ' 位）：' + outText,
          '末状态：' + binOf(state, n) + '₂；' + cycleText
        ].join('\n');
      }
    });

  /* ---------- 20. 同步时序余量 ---------- */

  add('logic-timing', 'eng', '同步时序余量',
    '输入 Tclk,Tpcq,Tpd,Tsetup,Tccq,Tcd,Thold（时间单位 ns，Tclk>0，其余≥0），如 10,1.5,4,0.5,1,1.5,0.5；计算建立/保持余量、最高频率并判定是否违例',
    '10,1.5,4,0.5,1,1.5,0.5', {
      '计算': function (s) {
        var f = fields(s, 7, 7, 'Tclk,Tpcq,Tpd,Tsetup,Tccq,Tcd,Thold');
        var names = ['Tclk', 'Tpcq', 'Tpd', 'Tsetup', 'Tccq', 'Tcd', 'Thold'];
        var v = f.map(function (token, i) { return decimal(token, names[i]); });
        var tclk = v[0], tpcq = v[1], tpd = v[2], tsetup = v[3], tccq = v[4], tcd = v[5], thold = v[6];
        if (tclk <= 0) throw new Error('时钟周期 Tclk 必须大于 0');
        for (var i = 1; i < v.length; i++) {
          if (v[i] < 0) throw new Error(names[i] + ' 不能为负数');
          if (v[i] > 1e9) throw new Error(names[i] + ' 超出可计算范围（应不超过 1e9 ns）');
        }
        if (tclk > 1e9) throw new Error('时钟周期 Tclk 超出可计算范围（应不超过 1e9 ns）');
        var setupPath = tpcq + tpd + tsetup;
        if (setupPath <= 0) throw new Error('Tpcq + Tpd + Tsetup 必须大于 0，否则最高时钟频率无穷大');
        var setupSlack = tclk - setupPath;
        var holdPath = tccq + tcd;
        var holdSlack = holdPath - thold;
        var fmax = 1000 / setupPath;
        var fnow = 1000 / tclk;
        var setupOk = setupSlack >= 0, holdOk = holdSlack >= 0;
        return [
          '同步时序约束检查（时间单位 ns，频率单位 MHz）',
          '输入：' + v.map(function (x, i) { return names[i] + '=' + fmt(x); }).join('，'),
          '建立路径：Tpcq + Tpd + Tsetup = ' + fmt(tpcq) + ' + ' + fmt(tpd) + ' + ' + fmt(tsetup) + ' = ' + fmt(setupPath),
          '建立余量：Slack_setup = Tclk − ' + fmt(setupPath) + ' = ' + fmt(setupSlack) + ' → ' + (setupOk ? '满足建立时间' : '建立时间违例'),
          '最高频率：fmax = 1000 ÷ ' + fmt(setupPath) + ' ≈ ' + fmt(fmax, 3) + ' MHz（当前 Tclk 对应 ' + fmt(fnow, 3) + ' MHz）',
          '保持路径：Tccq + Tcd = ' + fmt(tccq) + ' + ' + fmt(tcd) + ' = ' + fmt(holdPath),
          '保持余量：Slack_hold = ' + fmt(holdPath) + ' − Thold(' + fmt(thold) + ') = ' + fmt(holdSlack) + ' → ' + (holdOk ? '满足保持时间' : '保持时间违例'),
          '结论：' + (setupOk && holdOk
            ? '建立时间与保持时间均满足，可按时钟周期 ' + fmt(tclk) + ' ns 工作'
            : [setupOk ? '建立时间满足' : '建立时间违例（需增大 Tclk 或减小 Tpcq+Tpd+Tsetup）', holdOk ? '保持时间满足' : '保持时间违例（需增大 Tccq+Tcd 或减小 Thold）'].join('；'))
        ].join('\n');
      }
    });

})();
