(function (root) {
  'use strict';

  var tools = root.tools;
  if (tools == null) {
    tools = root.tools = [];
  } else if (!Array.isArray(tools)) {
    throw new Error('全局 tools 必须是数组');
  }

  function fail(message) {
    throw new Error(message);
  }

  function requireString(value, label) {
    if (typeof value !== 'string') {
      fail(label + '必须是字符串');
    }
    return value;
  }

  function readInput(value, label) {
    var text = requireString(value, label).trim();
    if (!text) {
      fail('请输入' + label);
    }
    return text;
  }

  function splitCommaList(text, label) {
    if (/[，、;；]/.test(text)) {
      fail(label + '请使用英文逗号分隔');
    }
    var parts = text.split(',').map(function (part) {
      return part.trim();
    });
    parts.forEach(function (part, index) {
      if (!part) {
        fail(label + '第 ' + (index + 1) + ' 项不能为空');
      }
    });
    return parts;
  }

  function parseDecimalNumber(text, label) {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
      fail(label + '不是有效数字：' + text);
    }
    var value = Number(text);
    if (!Number.isFinite(value)) {
      fail(label + '超出可计算范围');
    }
    return value;
  }

  function parseNumberList(input, label) {
    var text = readInput(input, label);
    return splitCommaList(text, label).map(function (part, index) {
      return parseDecimalNumber(part, '第 ' + (index + 1) + ' 个数字');
    });
  }

  function formatNumber(value) {
    if (!Number.isFinite(value)) {
      fail('计算结果不是有限数字');
    }
    if (Object.is(value, -0)) {
      value = 0;
    }
    return String(Number(value.toPrecision(12)));
  }

  function calculateStats(input) {
    var values = parseNumberList(input, '数字列表');
    var count = 0;
    var mean = 0;
    var m2 = 0;

    values.forEach(function (value) {
      count += 1;
      var delta = value - mean;
      mean += delta / count;
      m2 += delta * (value - mean);
    });

    if (!Number.isFinite(mean) || !Number.isFinite(m2)) {
      fail('数值过大，无法计算统计结果');
    }

    var sorted = values.slice().sort(function (a, b) {
      return a - b;
    });
    var middle = Math.floor(sorted.length / 2);
    var median = sorted.length % 2 === 1
      ? sorted[middle]
      : sorted[middle - 1] / 2 + sorted[middle] / 2;
    var variance = Math.max(0, m2 / count);
    var deviation = Math.sqrt(variance);

    return '均值：' + formatNumber(mean)
      + '；中位数：' + formatNumber(median)
      + '；标准差：' + formatNumber(deviation);
  }

  function parseNonNegativeIntegers(input, label) {
    var text = readInput(input, label);
    var parts = splitCommaList(text, label);
    if (parts.length < 2) {
      fail('请至少输入两个非负整数');
    }
    return parts.map(function (part, index) {
      if (!/^[+]?\d+$/.test(part)) {
        fail('第 ' + (index + 1) + ' 项必须是非负整数：' + part);
      }
      var value = Number(part);
      if (!Number.isSafeInteger(value)) {
        fail('第 ' + (index + 1) + ' 项超出安全整数范围');
      }
      return value;
    });
  }

  function gcdPair(a, b) {
    while (b !== 0) {
      var remainder = a % b;
      a = b;
      b = remainder;
    }
    return a;
  }

  function lcmPair(a, b) {
    if (a === 0 || b === 0) {
      return 0;
    }
    var value = (a / gcdPair(a, b)) * b;
    if (!Number.isSafeInteger(value)) {
      fail('最小公倍数超出安全整数范围');
    }
    return value;
  }

  function calculateGcdLcm(input) {
    var values = parseNonNegativeIntegers(input, '整数列表');
    var gcd = values.reduce(gcdPair);
    var lcm = values.reduce(lcmPair);

    return '最大公约数：' + gcd + '；最小公倍数：' + lcm;
  }

  var PRIME_MAX = 1000000000;

  function isPrime(value) {
    if (value < 2) {
      return false;
    }
    if (value % 2 === 0) {
      return value === 2;
    }
    if (value % 3 === 0) {
      return value === 3;
    }
    for (var divisor = 5; divisor * divisor <= value; divisor += 6) {
      if (value % divisor === 0 || value % (divisor + 2) === 0) {
        return false;
      }
    }
    return true;
  }

  function checkPrime(input) {
    var text = readInput(input, '整数');
    if (!/^\d+$/.test(text)) {
      fail('质数判断只支持非负整数');
    }
    var value = Number(text);
    if (!Number.isSafeInteger(value)) {
      fail('整数超出安全范围');
    }
    if (value > PRIME_MAX) {
      fail('数字超出范围，仅支持 0 到 ' + PRIME_MAX);
    }
    return value + (isPrime(value) ? ' 是质数' : ' 不是质数');
  }

  function parseRadix(text, label) {
    if (!/^\d+$/.test(text)) {
      fail(label + '必须是整数');
    }
    var radix = Number(text);
    if (!Number.isInteger(radix) || radix < 2 || radix > 36) {
      fail(label + '必须在 2 到 36 之间');
    }
    return radix;
  }

  function digitValue(character) {
    var code = character.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      return code - 48;
    }
    if (code >= 65 && code <= 90) {
      return code - 55;
    }
    if (code >= 97 && code <= 122) {
      return code - 87;
    }
    return -1;
  }

  function convertBase(input) {
    var text = readInput(input, '转换内容');
    var parts = splitCommaList(text, '转换内容');
    if (parts.length !== 3) {
      fail('请按“数值,原进制,目标进制”输入，例如 255,10,16');
    }

    var raw = parts[0];
    var fromBase = parseRadix(parts[1], '原进制');
    var toBase = parseRadix(parts[2], '目标进制');
    var negative = false;

    if (raw.charAt(0) === '-') {
      negative = true;
      raw = raw.slice(1);
    }
    if (!raw) {
      fail('数值不能为空');
    }

    var base = BigInt(fromBase);
    var value = 0n;
    for (var index = 0; index < raw.length; index += 1) {
      var digit = digitValue(raw.charAt(index));
      if (digit < 0 || digit >= fromBase) {
        fail('“' + raw.charAt(index) + '”不是 ' + fromBase + ' 进制的有效数字');
      }
      value = value * base + BigInt(digit);
    }
    if (negative) {
      value = -value;
    }

    var result = value.toString(toBase).toUpperCase();
    return parts[0] + '（' + fromBase + ' 进制）= ' + result + '（' + toBase + ' 进制）';
  }

  tools.push(
    {
      id: 'stats',
      cat: 'math',
      name: '数据统计',
      desc: '均值、中位数与总体标准差',
      sample: '1,2,3',
      actions: {
        '计算': calculateStats
      }
    },
    {
      id: 'gcd-lcm',
      cat: 'math',
      name: '最大公约数与最小公倍数',
      desc: '输入逗号分隔的非负整数',
      sample: '12,18',
      actions: {
        '计算': calculateGcdLcm
      }
    },
    {
      id: 'prime-check',
      cat: 'math',
      name: '质数判断',
      desc: '判断十亿以内的整数是否为质数',
      sample: '97',
      actions: {
        '判断': checkPrime
      }
    },
    {
      id: 'base-convert',
      cat: 'math',
      name: '进制转换',
      desc: '输入整数、原进制、目标进制（2–36）',
      sample: '255,10,16',
      actions: {
        '转换': convertBase
      }
    }
  );
})(typeof globalThis !== 'undefined' ? globalThis : this);
