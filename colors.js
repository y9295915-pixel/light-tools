/* colors.js —— 颜色计算工具集（10 个）
 * 经典浏览器脚本：IIFE、纯 JS、无依赖、无网络。
 * 依赖页面已有的全局注册函数 add 与 HEX 解析函数 rgb：
 *   add(id, 'design', 短名, 描述, 示例, { 按钮名: 输入字符串 => 输出字符串 })
 *   rgb(s) 将 3/6 位 HEX 解析为 [r, g, b]
 */
(function () {
  'use strict';

  if (typeof add !== 'function') {
    throw new Error('缺少全局 add 注册函数');
  }

  var MAX_GRADIENT_STEPS = 20;
  var WHITE = [255, 255, 255];
  var BLACK = [0, 0, 0];

  /* ---------- 公共辅助 ---------- */

  function fail(message) {
    throw new Error(message);
  }

  function readInput(input, label) {
    if (typeof input !== 'string') fail(label + '必须是字符串');
    var text = input.trim();
    if (!text) fail('请输入' + label);
    return text;
  }

  function parseHex(input, label) {
    if (typeof input !== 'string') fail(label + '必须是 HEX 色值字符串');
    var text = input.trim();
    if (!text) fail('请输入' + label);
    if (!/^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(text)) {
      fail(label + '格式错误，请输入 3 位或 6 位 HEX 色值，例如 #336699');
    }
    if (typeof rgb !== 'function') fail('缺少全局 rgb 解析函数');
    var channels = rgb(text);
    if (!channels || channels.length !== 3) fail('全局 rgb 函数返回格式错误');
    for (var i = 0; i < 3; i += 1) {
      if (!Number.isInteger(channels[i]) || channels[i] < 0 || channels[i] > 255) {
        fail('全局 rgb 函数返回的通道值无效');
      }
    }
    return [Number(channels[0]), Number(channels[1]), Number(channels[2])];
  }

  function toHex(channels) {
    return '#' + channels.map(function (value) {
      var channel = Math.max(0, Math.min(255, Math.round(value)));
      return channel.toString(16).padStart(2, '0');
    }).join('').toUpperCase();
  }

  /* 百分比和色相保留两位小数，去掉多余的 0 */
  function fmt(value) {
    if (!Number.isFinite(value)) fail('计算结果不是有限数字');
    var rounded = Math.round(value * 100) / 100;
    if (Object.is(rounded, -0)) rounded = 0;
    return String(rounded);
  }

  function mixChannels(from, to, amount) {
    return [0, 1, 2].map(function (index) {
      return Math.round(from[index] * (1 - amount) + to[index] * amount);
    });
  }

  function hueOf(r, g, b, max, delta) {
    var hue;
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
    return hue < 0 ? hue + 360 : hue;
  }

  function rgbToHsl(channels) {
    var r = channels[0] / 255;
    var g = channels[1] / 255;
    var b = channels[2] / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var delta = max - min;
    var h = 0;
    var s = 0;
    var l = (max + min) / 2;
    if (delta !== 0) {
      h = hueOf(r, g, b, max, delta);
      s = delta / (1 - Math.abs(2 * l - 1));
    }
    return [h, s * 100, l * 100];
  }

  function rgbToHsv(channels) {
    var r = channels[0] / 255;
    var g = channels[1] / 255;
    var b = channels[2] / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var delta = max - min;
    return [
      delta === 0 ? 0 : hueOf(r, g, b, max, delta),
      max === 0 ? 0 : delta / max * 100,
      max * 100
    ];
  }

  function rgbToCmyk(channels) {
    var r = channels[0] / 255;
    var g = channels[1] / 255;
    var b = channels[2] / 255;
    var k = 1 - Math.max(r, g, b);
    if (k >= 1) return [0, 0, 0, 100];
    return [
      (1 - r - k) / (1 - k) * 100,
      (1 - g - k) / (1 - k) * 100,
      (1 - b - k) / (1 - k) * 100,
      k * 100
    ].map(function (value) {
      return Math.round(value);
    });
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s /= 100;
    l /= 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = l - c / 2;
    var r = 0;
    var g = 0;
    var b = 0;
    if (h < 60) {
      r = c; g = x;
    } else if (h < 120) {
      r = x; g = c;
    } else if (h < 180) {
      g = c; b = x;
    } else if (h < 240) {
      g = x; b = c;
    } else if (h < 300) {
      r = x; b = c;
    } else {
      r = c; b = x;
    }
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }

  function splitComma(input, label) {
    var text = readInput(input, label);
    if (/[，；;、]/.test(text)) fail('请使用英文逗号分隔各项');
    return text.split(',').map(function (part) {
      return part.trim();
    });
  }

  function requirePart(parts, index, label) {
    if (!parts[index]) {
      fail('第 ' + (index + 1) + ' 项（' + label + '）不能为空');
    }
    return parts[index];
  }

  function parsePercent(token, label, min, max) {
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(token)) {
      fail(label + '必须是 ' + min + ' 到 ' + max + ' 之间的数字，可带 %');
    }
    var value = Number(token.charAt(token.length - 1) === '%' ? token.slice(0, -1) : token);
    if (!Number.isFinite(value) || value < min || value > max) {
      fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    }
    return value;
  }

  function parseInteger(token, label, min, max) {
    if (!/^\d+$/.test(token)) fail(label + '必须是整数');
    var value = Number(token);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
      fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    }
    return value;
  }

  function parseOpacity(token) {
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(token)) {
      fail('不透明度必须是 0 到 1 的小数或 0% 到 100% 的百分数');
    }
    var percent = token.charAt(token.length - 1) === '%';
    var value = Number(percent ? token.slice(0, -1) : token);
    if (!Number.isFinite(value)) fail('不透明度超出可计算范围');
    if (percent) {
      if (value > 100) fail('不透明度百分比不能超过 100%');
      return value / 100;
    }
    if (value <= 1) return value;
    if (value > 100) fail('不透明度不能超过 100%');
    return value / 100;
  }

  /* ---------- 1. clr-invert RGB 反色 ---------- */

  add('clr-invert', 'design', '反色计算',
    '输入 HEX 色值（3 或 6 位，可带 #），按 R/G/B 分别取反',
    '#336699', {
      '计算': function (s) {
        var channels = parseHex(s, 'HEX 色值');
        return toHex([255 - channels[0], 255 - channels[1], 255 - channels[2]]);
      }
    });

  /* ---------- 2. clr-grayscale 灰度色 ---------- */

  add('clr-grayscale', 'design', '灰度色',
    '输入 HEX 色值（3 或 6 位，可带 #），按 0.299R+0.587G+0.114B 转为灰度',
    '#336699', {
      '计算': function (s) {
        var channels = parseHex(s, 'HEX 色值');
        var gray = Math.round(0.299 * channels[0] + 0.587 * channels[1] + 0.114 * channels[2]);
        return toHex([gray, gray, gray]);
      }
    });

  /* ---------- 3. clr-hex-to-hsl HEX 转 HSL ---------- */

  add('clr-hex-to-hsl', 'design', 'HEX转HSL',
    '输入 HEX 色值（3 或 6 位，可带 #），输出 hsl(H, S%, L%)',
    '#336699', {
      '计算': function (s) {
        var hsl = rgbToHsl(parseHex(s, 'HEX 色值'));
        return 'hsl(' + fmt(hsl[0]) + ', ' + fmt(hsl[1]) + '%, ' + fmt(hsl[2]) + '%)';
      }
    });

  /* ---------- 4. clr-hsl-to-hex HSL 转 HEX ---------- */

  add('clr-hsl-to-hex', 'design', 'HSL转HEX',
    '输入 H,S%,L%（H 为 0–360，S/L 为 0–100%，可写 hsl(...)），输出 HEX 色值',
    '210,50%,40%', {
      '计算': function (s) {
        var text = readInput(s, 'HSL 颜色');
        var inner = text;
        if (/^hsl\(/i.test(text)) {
          if (!/\)$/.test(text)) fail('HSL 的右括号未闭合');
          inner = text.slice(4, -1).trim();
        } else if (/[()]/.test(text)) {
          fail('HSL 格式应为 hsl(H, S%, L%) 或 H,S%,L%');
        }
        if (!inner) fail('请输入 HSL 颜色');
        if (/[，；;、]/.test(inner)) fail('请使用英文逗号或空格分隔 H、S、L');
        var parts;
        if (inner.indexOf(',') !== -1) {
          parts = inner.split(',').map(function (part) {
            return part.trim();
          });
          if (parts.some(function (part) { return !part; })) {
            fail('H、S、L 三项都不能为空');
          }
        } else {
          parts = inner.split(/\s+/);
        }
        if (parts.length !== 3) fail('需要 H、S、L 共 3 个值，用英文逗号或空格分隔');
        var hm = parts[0].match(/^(\d+(?:\.\d+)?|\.\d+)(?:deg)?$/i);
        if (!hm) fail('色相 H 必须是 0 到 360 的数字，可带 deg');
        var h = Number(hm[1]);
        if (h < 0 || h > 360) fail('色相 H 必须在 0 到 360 之间');
        var sm = parts[1].match(/^(\d+(?:\.\d+)?|\.\d+)%?$/);
        if (!sm) fail('饱和度 S 必须是 0% 到 100% 的数字');
        var sat = Number(sm[1]);
        if (sat < 0 || sat > 100) fail('饱和度 S 必须在 0% 到 100% 之间');
        var lm = parts[2].match(/^(\d+(?:\.\d+)?|\.\d+)%?$/);
        if (!lm) fail('亮度 L 必须是 0% 到 100% 的数字');
        var light = Number(lm[1]);
        if (light < 0 || light > 100) fail('亮度 L 必须在 0% 到 100% 之间');
        return toHex(hslToRgb(h, sat, light));
      }
    });

  /* ---------- 5. clr-hex-to-hsv HEX 转 HSV ---------- */

  add('clr-hex-to-hsv', 'design', 'HEX转HSV',
    '输入 HEX 色值（3 或 6 位，可带 #），输出 hsv(H, S%, V%)',
    '#336699', {
      '计算': function (s) {
        var hsv = rgbToHsv(parseHex(s, 'HEX 色值'));
        return 'hsv(' + fmt(hsv[0]) + ', ' + fmt(hsv[1]) + '%, ' + fmt(hsv[2]) + '%)';
      }
    });

  /* ---------- 6. clr-cmyk 基础 CMYK 估算 ---------- */

  add('clr-cmyk', 'design', '基础CMYK估算',
    '输入 HEX 色值（3 或 6 位，可带 #），按 R/G/B 估算 CMYK 百分比',
    '#336699', {
      '计算': function (s) {
        var cmyk = rgbToCmyk(parseHex(s, 'HEX 色值'));
        return 'cmyk(' + cmyk[0] + '%, ' + cmyk[1] + '%, ' + cmyk[2] + '%, ' + cmyk[3] + '%)';
      }
    });

  /* ---------- 7. clr-mix 两色混合 ---------- */

  add('clr-mix', 'design', '两色混合',
    '输入 颜色1,颜色2[,颜色1占比%]，占比 0–100（默认 50），英文逗号分隔',
    '#ff0000,#0000ff,50', {
      '计算': function (s) {
        var parts = splitComma(s, '两种颜色和混合比例');
        if (parts.length < 2) fail('至少需要两个颜色，格式：颜色1,颜色2[,颜色1占比%]');
        if (parts.length > 3) fail('最多输入 3 项：颜色1,颜色2[,颜色1占比%]');
        var first = parseHex(requirePart(parts, 0, '颜色1'), '颜色1');
        var second = parseHex(requirePart(parts, 1, '颜色2'), '颜色2');
        var ratio = parts.length === 3
          ? parsePercent(requirePart(parts, 2, '颜色1占比'), '颜色1占比', 0, 100)
          : 50;
        return toHex(mixChannels(second, first, ratio / 100));
      }
    });

  /* ---------- 8. clr-gradient 渐变色阶 ---------- */

  add('clr-gradient', 'design', '渐变色阶',
    '输入 起始色,结束色[,阶数]，阶数 2–20（默认 5），英文逗号分隔，每行输出一个 HEX',
    '#336699,#ff6600,5', {
      '计算': function (s) {
        var parts = splitComma(s, '起始色、结束色和阶数');
        if (parts.length < 2) fail('至少需要起始色和结束色，格式：起始色,结束色[,阶数]');
        if (parts.length > 3) fail('最多输入 3 项：起始色,结束色[,阶数]');
        var start = parseHex(requirePart(parts, 0, '起始色'), '起始色');
        var end = parseHex(requirePart(parts, 1, '结束色'), '结束色');
        var steps = parts.length === 3
          ? parseInteger(requirePart(parts, 2, '阶数'), '阶数', 2, MAX_GRADIENT_STEPS)
          : 5;
        var colors = [];
        for (var i = 0; i < steps; i += 1) {
          colors.push(toHex(mixChannels(start, end, i / (steps - 1))));
        }
        return colors.join('\n');
      }
    });

  /* ---------- 9. clr-overlay 透明色叠底 ---------- */

  add('clr-overlay', 'design', '透明色叠底',
    '输入 前景色,不透明度,背景色，不透明度可写 0–1 小数或百分数（如 0.5、50%），英文逗号分隔',
    '#ff0000,50%,#ffffff', {
      '计算': function (s) {
        var parts = splitComma(s, '前景色、不透明度和背景色');
        if (parts.length !== 3) fail('需要 前景色,不透明度,背景色 共 3 项，用英文逗号分隔');
        var foreground = parseHex(requirePart(parts, 0, '前景色'), '前景色');
        var opacity = requirePart(parts, 1, '不透明度');
        var background = parseHex(requirePart(parts, 2, '背景色'), '背景色');
        var alpha = parseOpacity(opacity);
        return toHex(mixChannels(background, foreground, alpha));
      }
    });

  /* ---------- 10. clr-css-vars CSS 调色板变量生成 ---------- */

  var PALETTE_STOPS = [
    ['50', 'tint', 0.9],
    ['100', 'tint', 0.8],
    ['200', 'tint', 0.6],
    ['300', 'tint', 0.4],
    ['400', 'tint', 0.2],
    ['500', 'base', 0],
    ['600', 'shade', 0.2],
    ['700', 'shade', 0.4],
    ['800', 'shade', 0.6],
    ['900', 'shade', 0.8]
  ];

  add('clr-css-vars', 'design', 'CSS调色板变量生成',
    '输入一个 HEX 色值（3 或 6 位，可带 #），生成 --color-50 至 --color-900 及 --color-rgb',
    '#336699', {
      '计算': function (s) {
        var base = parseHex(s, 'HEX 色值');
        var lines = [':root {'];
        PALETTE_STOPS.forEach(function (stop) {
          var color = base;
          if (stop[1] === 'tint') color = mixChannels(base, WHITE, stop[2]);
          else if (stop[1] === 'shade') color = mixChannels(base, BLACK, stop[2]);
          lines.push('  --color-' + stop[0] + ': ' + toHex(color) + ';');
        });
        lines.push('  --color-rgb: ' + base.join(', ') + ';');
        lines.push('}');
        return lines.join('\n');
      }
    });
})();
