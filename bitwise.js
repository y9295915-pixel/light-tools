/* bitwise.js - 位运算与位表示工具（15 项，浏览器 IIFE，依赖全局 add） */
(function () {
  'use strict';

  if (typeof add !== 'function') return;

  var MASK32 = 4294967295n;
  var MASK64 = 18446744073709551615n;

  /* ---------- 输入与校验 ---------- */

  function text(value) {
    if (typeof value !== 'string') throw new Error('输入必须是文本');
    return value;
  }

  function parts(value, count, label) {
    var source = text(value);
    if (!source.trim()) throw new Error('请输入' + label);
    var list = source.split(',').map(function (item) { return item.trim(); });
    if (list.length !== count) {
      throw new Error(label + '需要 ' + count + ' 项，用英文逗号分隔');
    }
    for (var i = 0; i < list.length; i++) {
      if (!list[i]) throw new Error(label + '第 ' + (i + 1) + ' 项不能为空');
    }
    return list;
  }

  function parseUint(token, bits, label) {
    var source = String(token).trim();
    if (!source) throw new Error(label + '不能为空');
    var isHex = /^0[xX][0-9a-fA-F]+$/.test(source);
    if (!isHex && !/^\d+$/.test(source)) {
      throw new Error(label + '必须是十进制整数或 0x 十六进制整数');
    }
    var value;
    try {
      value = isHex
        ? BigInt('0x' + source.slice(2))
        : BigInt(source.replace(/^0+(?=\d)/, '') || '0');
    } catch (err) {
      throw new Error(label + '不是有效整数');
    }
    var max = (1n << BigInt(bits)) - 1n;
    if (value > max) {
      throw new Error(label + '必须在 0 到 ' + max.toString() + ' 之间（' + bits + ' 位无符号）');
    }
    return value;
  }

  function parseSigned(token, bits, label) {
    var source = String(token).trim();
    if (!/^[+-]?\d+$/.test(source)) throw new Error(label + '必须是十进制整数');
    var negative = source.charAt(0) === '-';
    var digits = source.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '') || '0';
    var value;
    try {
      value = BigInt((negative ? '-' : '') + digits);
    } catch (err) {
      throw new Error(label + '不是有效整数');
    }
    var min = -(1n << BigInt(bits - 1));
    var max = (1n << BigInt(bits - 1)) - 1n;
    if (value < min || value > max) {
      throw new Error(label + '必须在 ' + min.toString() + ' 到 ' + max.toString() + ' 之间（' + bits + ' 位补码）');
    }
    return value;
  }

  function parseWidth(token, label, max) {
    var source = String(token).trim();
    if (!/^\d+$/.test(source)) throw new Error(label + '必须是十进制整数');
    var value = Number(source);
    if (!Number.isSafeInteger(value) || value < 1 || value > max) {
      throw new Error(label + '必须在 1 到 ' + max + ' 之间');
    }
    return value;
  }

  function parseIndex(token, bits, label) {
    var source = String(token).trim();
    if (!/^\d+$/.test(source)) throw new Error(label + '必须是十进制整数');
    var value = Number(source);
    if (!Number.isSafeInteger(value) || value < 0 || value >= bits) {
      throw new Error(label + '必须在 0 到 ' + (bits - 1) + ' 之间');
    }
    return value;
  }

  function checkField(start, width) {
    if (start + width > 64) {
      throw new Error('起始位 ' + start + ' 加位宽 ' + width + ' 不能超过 64');
    }
  }

  /* ---------- 位模式输出 ---------- */

  function maskOf(width) {
    return (1n << BigInt(width)) - 1n;
  }

  function hexPad(value, digits) {
    var out = value.toString(16).toUpperCase();
    while (out.length < digits) out = '0' + out;
    return out;
  }

  function hexOf(value, bits) {
    return '0x' + hexPad(value, Math.ceil(bits / 4));
  }

  function binOf(value, bits) {
    var out = value.toString(2);
    while (out.length < bits) out = '0' + out;
    return '0b' + out;
  }

  function show(value, bits) {
    return value.toString() + '（' + hexOf(value, bits) + '）';
  }

  function popcount(value) {
    var count = 0;
    while (value) {
      count += Number(value & 1n);
      value >>= 1n;
    }
    return count;
  }

  function bitLength(value) {
    var length = 0;
    while (value) {
      length += 1;
      value >>= 1n;
    }
    return length;
  }

  /* ---------- 1-4. 固定 32 位按位运算 ---------- */

  function op32(value, name, fn) {
    var p = parts(value, 2, name);
    var a = parseUint(p[0], 32, name + '第一个数');
    var b = parseUint(p[1], 32, name + '第二个数');
    return show(fn(a, b), 32);
  }

  function op32One(value, name, fn) {
    var p = parts(value, 1, name);
    var a = parseUint(p[0], 32, name + '数值');
    return show(fn(a), 32);
  }

  add('bit-and', 'dev', '按位与', '两个无符号 32 位整数（0–4294967295，可用十进制或 0x 十六进制），英文逗号分隔', '12,10', {
    '计算': function (s) { return op32(s, '按位与', function (a, b) { return a & b; }); }
  });

  add('bit-or', 'dev', '按位或', '两个无符号 32 位整数（0–4294967295，可用十进制或 0x 十六进制），英文逗号分隔', '12,10', {
    '计算': function (s) { return op32(s, '按位或', function (a, b) { return a | b; }); }
  });

  add('bit-xor', 'dev', '按位异或', '两个无符号 32 位整数（0–4294967295，可用十进制或 0x 十六进制），英文逗号分隔', '12,10', {
    '计算': function (s) { return op32(s, '按位异或', function (a, b) { return a ^ b; }); }
  });

  add('bit-not', 'dev', '按位取反', '一个无符号 32 位整数（0–4294967295，可用十进制或 0x 十六进制），按 32 位取反', '12', {
    '计算': function (s) {
      return op32One(s, '按位取反', function (a) { return (~a) & MASK32; });
    }
  });

  /* ---------- 5-6. 固定 32 位移位 ---------- */

  function shift32(value, name, fn) {
    var p = parts(value, 2, name);
    var a = parseUint(p[0], 32, name + '数值');
    var k = parseIndex(p[1], 32, name + '位移量');
    return show(fn(a, BigInt(k)), 32);
  }

  add('bit-shl', 'dev', '左移', '值,位移量：值为 0–4294967295，位移量 0–31，英文逗号分隔', '12,2', {
    '左移': function (s) {
      return shift32(s, '左移', function (a, k) { return (a << k) & MASK32; });
    }
  });

  add('bit-shr', 'dev', '右移', '值,位移量：值为 0–4294967295，位移量 0–31；算术右移把值按 32 位补码解释，英文逗号分隔', '2147483648,1', {
    '逻辑右移': function (s) {
      return shift32(s, '逻辑右移', function (a, k) { return a >> k; });
    },
    '算术右移': function (s) {
      var p = parts(s, 2, '算术右移');
      var a = parseUint(p[0], 32, '算术右移数值');
      var k = parseIndex(p[1], 32, '算术右移位移量');
      var signed = a >= (1n << 31n) ? a - (1n << 32n) : a;
      var result = signed >> BigInt(k);
      return result.toString() + '（' + hexOf(result & MASK32, 32) + '）';
    }
  });

  /* ---------- 7-8. 固定 32 位循环移位 ---------- */

  function rotate32(value, name, left) {
    var p = parts(value, 2, name);
    var a = parseUint(p[0], 32, name + '数值');
    var k = BigInt(parseIndex(p[1], 32, name + '位移量'));
    var result = left
      ? ((a << k) | (a >> (32n - k))) & MASK32
      : ((a >> k) | (a << (32n - k))) & MASK32;
    return show(result, 32);
  }

  add('bit-rotl', 'dev', '循环左移', '值,位移量：值为 0–4294967295，位移量 0–31，按 32 位循环，英文逗号分隔', '305419896,8', {
    '循环左移': function (s) { return rotate32(s, '循环左移', true); }
  });

  add('bit-rotr', 'dev', '循环右移', '值,位移量：值为 0–4294967295，位移量 0–31，按 32 位循环，英文逗号分隔', '305419896,8', {
    '循环右移': function (s) { return rotate32(s, '循环右移', false); }
  });

  /* ---------- 9. 置位计数 ---------- */

  add('bit-popcount', 'dev', '置位计数', '一个 0–18446744073709551615 的无符号 64 位整数，可用十进制或 0x 十六进制', '255', {
    '计数': function (s) {
      var value = parseUint(s, 64, '数值');
      var count = popcount(value);
      return '置位数：' + count + '\n奇偶性：' + (count % 2 ? '奇' : '偶') + '\n位长度：' + bitLength(value);
    }
  });

  /* ---------- 10. 位掩码 ---------- */

  add('bit-mask', 'dev', '位掩码操作', '生成掩码：起始位,位宽（位宽 1–64，起始位+位宽≤64）；单位操作：值,位号（值 0–2^64-1，位号 0–63），英文逗号分隔', '8,8', {
    '生成掩码': function (s) {
      var p = parts(s, 2, '掩码参数');
      var start = parseIndex(p[0], 64, '起始位');
      var width = parseWidth(p[1], '位宽', 64);
      checkField(start, width);
      var mask = maskOf(width) << BigInt(start);
      return '掩码：' + show(mask, start + width);
    },
    '测试位': function (s) {
      var p = parts(s, 2, '测试位参数');
      var value = parseUint(p[0], 64, '数值');
      var bit = parseIndex(p[1], 64, '位号');
      return '第 ' + bit + ' 位：' + ((value & (1n << BigInt(bit))) ? '1' : '0');
    },
    '置位': function (s) {
      var p = parts(s, 2, '置位参数');
      var value = parseUint(p[0], 64, '数值');
      var bit = parseIndex(p[1], 64, '位号');
      return '新值：' + show(value | (1n << BigInt(bit)), 64);
    },
    '清位': function (s) {
      var p = parts(s, 2, '清位参数');
      var value = parseUint(p[0], 64, '数值');
      var bit = parseIndex(p[1], 64, '位号');
      return '新值：' + show(value & ~(1n << BigInt(bit)), 64);
    },
    '翻转位': function (s) {
      var p = parts(s, 2, '翻转位参数');
      var value = parseUint(p[0], 64, '数值');
      var bit = parseIndex(p[1], 64, '位号');
      return '新值：' + show(value ^ (1n << BigInt(bit)), 64);
    }
  });

  /* ---------- 11. 位反转 ---------- */

  add('bit-reverse', 'dev', '位反转', '值,位宽：位宽 1–64，值须小于 2^位宽，可用十进制或 0x 十六进制，英文逗号分隔', '0x12345678,32', {
    '反转': function (s) {
      var p = parts(s, 2, '位反转参数');
      var width = parseWidth(p[1], '位宽', 64);
      var value = parseUint(p[0], width, '数值');
      var result = 0n;
      for (var i = 0; i < width; i++) {
        result = (result << 1n) | ((value >> BigInt(i)) & 1n);
      }
      return '反转后：' + show(result, width);
    }
  });

  /* ---------- 12. 补码 ---------- */

  add('bit-twos-complement', 'dev', '补码转换', '编码：有符号数,位宽；解码：无符号位模式,位宽。位宽 1–64，位模式可用十进制或 0x 十六进制，英文逗号分隔', '-5,8', {
    '编码': function (s) {
      var p = parts(s, 2, '补码参数');
      var width = parseWidth(p[1], '位宽', 64);
      var value = parseSigned(p[0], width, '有符号数');
      var pattern = value < 0n ? (1n << BigInt(width)) + value : value;
      return width + ' 位补码：' + pattern.toString() + '（' + hexOf(pattern, width) + '，' + binOf(pattern, width) + '）';
    },
    '解码': function (s) {
      var p = parts(s, 2, '补码参数');
      var width = parseWidth(p[1], '位宽', 64);
      var pattern = parseUint(p[0], width, '位模式');
      var signed = pattern >= (1n << BigInt(width - 1))
        ? pattern - (1n << BigInt(width))
        : pattern;
      return '有符号值：' + signed.toString();
    }
  });

  /* ---------- 13. 字节序 ---------- */

  function byteText(value, count, little) {
    var bytes = [];
    for (var i = 0; i < count; i++) {
      var shift = little ? i : count - 1 - i;
      bytes.push(hexPad((value >> BigInt(shift * 8)) & 255n, 2));
    }
    return bytes.join(' ');
  }

  add('bit-endian', 'dev', '字节序转换', '无符号整数,字节数：字节数 1–8，整数须小于 2^(8×字节数)，可用十进制或 0x 十六进制，英文逗号分隔', '0x12345678,4', {
    '查看字节': function (s) {
      var p = parts(s, 2, '字节序参数');
      var count = parseWidth(p[1], '字节数', 8);
      var value = parseUint(p[0], count * 8, '整数');
      return '大端：' + byteText(value, count, false) + '\n小端：' + byteText(value, count, true);
    },
    '交换端序': function (s) {
      var p = parts(s, 2, '字节序参数');
      var count = parseWidth(p[1], '字节数', 8);
      var value = parseUint(p[0], count * 8, '整数');
      var result = 0n;
      for (var i = 0; i < count; i++) {
        result = (result << 8n) | ((value >> BigInt(i * 8)) & 255n);
      }
      return '交换后：' + show(result, count * 8);
    }
  });

  /* ---------- 14. 位域 ---------- */

  add('bit-field', 'dev', '位域提取/写入', '提取：值,起始位,位宽；写入：原值,字段值,起始位,位宽。起始位从 0 开始，位宽 1–64 且 起始位+位宽≤64，英文逗号分隔', '0x12345678,8,8', {
    '提取': function (s) {
      var p = parts(s, 3, '位域参数');
      var start = parseIndex(p[1], 64, '起始位');
      var width = parseWidth(p[2], '位宽', 64);
      checkField(start, width);
      var value = parseUint(p[0], 64, '数值');
      var field = (value >> BigInt(start)) & maskOf(width);
      return '字段值：' + field.toString() + '（' + hexOf(field, width) + '，' + binOf(field, width) + '）';
    },
    '写入': function (s) {
      var p = parts(s, 4, '位域参数');
      var start = parseIndex(p[2], 64, '起始位');
      var width = parseWidth(p[3], '位宽', 64);
      checkField(start, width);
      var base = parseUint(p[0], 64, '原值');
      var field = parseUint(p[1], width, '字段值');
      var mask = maskOf(width) << BigInt(start);
      var result = ((base & ~mask) | (field << BigInt(start))) & MASK64;
      return '新值：' + show(result, 64);
    }
  });

  /* ---------- 15. IEEE 754 ---------- */

  var buffer = new ArrayBuffer(8);
  var view = new DataView(buffer);

  function parsePrecision(token) {
    var source = String(token).trim();
    if (source !== '32' && source !== '64') throw new Error('精度只能是 32 或 64');
    return Number(source);
  }

  function parseFloatText(token, label) {
    var source = String(token).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(source)) {
      throw new Error(label + '必须是十进制数（可用科学计数法）');
    }
    var value = Number(source);
    if (!isFinite(value)) throw new Error(label + '超出可表示范围');
    return value;
  }

  function parseHexPattern(token, precision, label) {
    var source = String(token).trim();
    if (/^0[xX]/.test(source)) source = source.slice(2);
    var digits = precision / 4;
    if (source.length !== digits || !/^[0-9a-fA-F]+$/.test(source)) {
      throw new Error(label + '必须是 ' + digits + ' 位十六进制数（可加 0x）');
    }
    return source;
  }

  function formatFloat(value, precision) {
    if (Number.isNaN(value)) return 'NaN';
    if (value === Infinity) return '+Infinity';
    if (value === -Infinity) return '-Infinity';
    if (Object.is(value, -0)) return '-0';
    return precision === 32 ? String(Number(value.toPrecision(9))) : String(value);
  }

  function describe32(bits) {
    view.setUint32(0, bits, false);
    var value = view.getFloat32(0, false);
    var sign = bits >>> 31;
    var exponent = (bits >>> 23) & 255;
    var fraction = bits & 0x7FFFFF;
    var expText = exponent === 0
      ? '非规格化/零'
      : exponent === 255 ? '特殊值' : '实际 ' + (exponent - 127);
    return '位模式：0x' + hexPad(BigInt(bits), 8) +
      '\n值：' + formatFloat(value, 32) +
      '\n符号：' + sign + '，指数：' + exponent + '（' + expText + '），尾数：0x' + hexPad(BigInt(fraction), 6);
  }

  function describe64(bits) {
    var high = Number((bits >> 32n) & 0xFFFFFFFFn);
    var low = Number(bits & 0xFFFFFFFFn);
    view.setUint32(0, high, false);
    view.setUint32(4, low, false);
    var value = view.getFloat64(0, false);
    var sign = bits >> 63n;
    var exponent = (bits >> 52n) & 0x7FFn;
    var fraction = bits & ((1n << 52n) - 1n);
    var expText = exponent === 0n
      ? '非规格化/零'
      : exponent === 2047n ? '特殊值' : '实际 ' + (exponent - 1023n).toString();
    return '位模式：0x' + hexPad(bits, 16) +
      '\n值：' + formatFloat(value, 64) +
      '\n符号：' + sign.toString() + '，指数：' + exponent.toString() + '（' + expText + '），尾数：0x' + hexPad(fraction, 13);
  }

  add('bit-ieee754', 'dev', 'IEEE 754 位模式', '编码：十进制数,精度；解码：十六进制位模式,精度。精度只能是 32 或 64，英文逗号分隔', '-12.5,32', {
    '编码': function (s) {
      var p = parts(s, 2, 'IEEE 754 参数');
      var precision = parsePrecision(p[1]);
      var value = parseFloatText(p[0], '数值');
      if (precision === 32) {
        view.setFloat32(0, value, false);
        var bits32 = view.getUint32(0, false);
        if (!isFinite(view.getFloat32(0, false))) throw new Error('数值超出 float32 可表示范围');
        return describe32(bits32);
      }
      view.setFloat64(0, value, false);
      var high = view.getUint32(0, false);
      var low = view.getUint32(4, false);
      return describe64((BigInt(high) << 32n) | BigInt(low));
    },
    '解码': function (s) {
      var p = parts(s, 2, 'IEEE 754 参数');
      var precision = parsePrecision(p[1]);
      var pattern = parseHexPattern(p[0], precision, '位模式');
      if (precision === 32) return describe32(parseInt(pattern, 16));
      var high = parseInt(pattern.slice(0, 8), 16);
      var low = parseInt(pattern.slice(8), 16);
      return describe64((BigInt(high) << 32n) | BigInt(low));
    }
  });
})();
