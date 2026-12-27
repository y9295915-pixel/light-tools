/* palette.js —— 配色生成、色板分析与颜色空间工具（40 项，cat=design，id=palette-*）
 * 经典浏览器脚本：IIFE、纯 JS、无依赖、无网络、不读写 DOM。
 * 依赖全局 add(id, cat, name, desc, sample, actions)；Node 下自动收集供内置自测使用。
 * 所有工具均为单动作「处理」：输入纯文本，返回非空文本；参数不合法或超限时抛出中文错误。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
  };

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var MAX_TEXT = 6000;
  var D65 = [0.9504559270516716, 1, 1.0890577507598784];
  var LAB_DELTA = 6 / 29;

  /* ---------- 通用校验与格式化 ---------- */

  function fail(message) {
    throw new Error(message);
  }

  function textOf(input) {
    if (typeof input !== 'string') fail('输入必须是文本字符串');
    var text = input.replace(/^\uFEFF/, '').trim();
    if (!text) fail('输入不能为空');
    if (text.length > MAX_TEXT) fail('输入过长，请控制在 ' + MAX_TEXT + ' 个字符以内');
    return text;
  }

  function nonEmptyLines(input) {
    return textOf(input).split(/\r\n|\r|\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  }

  function parseNumToken(token, label) {
    if (typeof token !== 'string') fail(label + '必须是数字');
    var text = token.trim();
    if (!text) fail(label + '不能为空');
    if (!NUM_RE.test(text)) fail(label + '不是有效数字：' + text);
    var value = Number(text);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function splitArgs(input, names, required) {
    var text = textOf(input);
    if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔参数');
    var parts = text.split(',');
    var min = required === undefined ? names.length : required;
    if (parts.length < min || parts.length > names.length) {
      var expected = min === names.length ? String(names.length) : min + '~' + names.length;
      fail('需要 ' + expected + ' 项（' + names.join('、') + '），实际输入 ' + parts.length + ' 项');
    }
    return parts.map(function (part, index) {
      var token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）不能为空');
      if (!NUM_RE.test(token)) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）不是有效数字：' + token);
      var value = Number(token);
      if (!Number.isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + names[index] + '）超出可计算范围');
      return value;
    });
  }

  function inRange(value, label, min, max) {
    if (!(value >= min && value <= max)) fail(label + '必须在 ' + min + '~' + max + ' 之间');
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

  function integerIn(value, label, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) {
      fail(label + '必须是 ' + min + '~' + max + ' 的整数');
    }
    return value;
  }

  function fx(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字');
    var d = digits === undefined ? 4 : digits;
    var s = value.toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    if (s === '-0' || s === '') s = '0';
    return s;
  }

  function fixed(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数字');
    var text = value.toFixed(digits);
    return /^-0(?:\.0+)?$/.test(text) ? text.slice(1) : text;
  }

  function clamp01(value) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
  }

  function normDeg(value) {
    var r = value % 360;
    return r < 0 ? r + 360 : r;
  }

  function normRad(value) {
    var full = Math.PI * 2;
    var r = value % full;
    return r < 0 ? r + full : r;
  }

  /* ---------- 颜色解析 ---------- */

  function parseHex(input, label) {
    if (typeof input !== 'string') fail(label + '必须是 HEX 色值字符串');
    var text = input.trim();
    if (!text) fail('请输入' + label);
    if (/^#?(?:[0-9a-fA-F]{4}|[0-9a-fA-F]{8})$/.test(text)) {
      fail(label + '暂不支持带透明度的 4 位或 8 位 HEX，请使用 3 位或 6 位 HEX');
    }
    if (!/^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(text)) {
      fail(label + '格式错误，请输入 3 位或 6 位 HEX 色值，例如 #336699');
    }
    var hex = text.charAt(0) === '#' ? text.slice(1) : text;
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }

  function parseSingleHex(input, label) {
    return parseHex(textOf(input), label || '颜色');
  }

  function toHex(rgb) {
    return '#' + rgb.map(function (value) {
      var c = Math.max(0, Math.min(255, Math.round(value)));
      return c.toString(16).padStart(2, '0');
    }).join('').toUpperCase();
  }

  function parseColorList(input, min, max) {
    var text = textOf(input);
    if (/[，、；;]/.test(text)) fail('颜色之间请使用英文逗号、空格或换行分隔');
    var tokens = text.split(/[\s,]+/).filter(Boolean);
    if (tokens.length < min || tokens.length > max) {
      fail('需要 ' + min + '~' + max + ' 个 HEX 颜色（用英文逗号、空格或换行分隔），实际输入 ' + tokens.length + ' 个');
    }
    return tokens.map(function (token, index) {
      return parseHex(token, '第 ' + (index + 1) + ' 个颜色');
    });
  }

  /* ---------- 基础颜色换算 ---------- */

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var l = (max + min) / 2, h = 0, s = 0;
    if (d !== 0) {
      var rr = (max - r) / d, gg = (max - g) / d, bb = (max - b) / d;
      if (max === r) h = bb - gg;
      else if (max === g) h = 2 + rr - bb;
      else h = 4 + gg - rr;
      h = normDeg(h * 60);
      s = d / (1 - Math.abs(2 * l - 1));
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    h = normDeg(h) / 360;
    s = clamp01(s);
    l = clamp01(l);
    function channel(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (s === 0) {
      var gray = Math.round(l * 255);
      return [gray, gray, gray];
    }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    return [
      Math.round(channel(p, q, h + 1 / 3) * 255),
      Math.round(channel(p, q, h) * 255),
      Math.round(channel(p, q, h - 1 / 3) * 255)
    ];
  }

  function hslText(rgb) {
    var hsl = rgbToHsl(rgb);
    return 'hsl(' + fx(hsl[0], 1) + ', ' + fx(hsl[1] * 100, 1) + '%, ' + fx(hsl[2] * 100, 1) + '%)';
  }

  function srgbToLinear(channel) {
    var c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function linearToSrgb(v) {
    v = clamp01(v);
    return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  }

  function linearRgbOf(rgb) {
    return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
  }

  function relLum(rgb) {
    var c = linearRgbOf(rgb);
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrastRgb(a, b) {
    var la = relLum(a), lb = relLum(b);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function cbrtFinite(v) {
    return Math.cbrt(v);
  }

  /* sRGB（0~255）→ CIE XYZ（D65，Y=1 标度，CSS Color 4 矩阵） */
  function rgbToXyz(rgb) {
    var c = linearRgbOf(rgb);
    return [
      0.41239079926595934 * c[0] + 0.357584339383878 * c[1] + 0.1804807884018343 * c[2],
      0.21263900587151027 * c[0] + 0.715168678767756 * c[1] + 0.07219231536073371 * c[2],
      0.01933081871559182 * c[0] + 0.11919477979462598 * c[1] + 0.9505321522496607 * c[2]
    ];
  }

  function xyzToLinearRgb(xyz) {
    return [
      3.2409699419045226 * xyz[0] - 1.537383177570094 * xyz[1] - 0.4986107602930034 * xyz[2],
      -0.9692436362808796 * xyz[0] + 1.8759675015077202 * xyz[1] + 0.04155505740717559 * xyz[2],
      0.05563007969699366 * xyz[0] - 0.20397695888897652 * xyz[1] + 1.0569715142428786 * xyz[2]
    ];
  }

  function linearRgbToHex(lin) {
    var clipped = false;
    var rgb = lin.map(function (v) {
      if (v < -1e-5 || v > 1 + 1e-5) clipped = true;
      return Math.round(linearToSrgb(v) * 255);
    });
    return { hex: toHex(rgb), rgb: rgb, clipped: clipped };
  }

  function rgbToLab(rgb) {
    var xyz = rgbToXyz(rgb);
    var x = xyz[0] / D65[0], y = xyz[1] / D65[1], z = xyz[2] / D65[2];
    function f(t) {
      return t > LAB_DELTA * LAB_DELTA * LAB_DELTA ? cbrtFinite(t) : t / (3 * LAB_DELTA * LAB_DELTA) + 4 / 29;
    }
    var f0 = f(y);
    return [116 * f0 - 16, 500 * (f(x) - f0), 200 * (f0 - f(z))];
  }

  function labToXyz(lab) {
    var fy = (lab[0] + 16) / 116;
    var fx = fy + lab[1] / 500;
    var fz = fy - lab[2] / 200;
    function finv(t) {
      return t > LAB_DELTA ? t * t * t : 3 * LAB_DELTA * LAB_DELTA * (t - 4 / 29);
    }
    return [D65[0] * finv(fx), D65[1] * finv(fy), D65[2] * finv(fz)];
  }

  function labToHex(lab) {
    return linearRgbToHex(xyzToLinearRgb(labToXyz(lab)));
  }

  function labToLch(lab) {
    var c = Math.hypot(lab[1], lab[2]);
    var h = c < 1e-12 ? 0 : normDeg(Math.atan2(lab[2], lab[1]) * 180 / Math.PI);
    return [lab[0], c, h];
  }

  function lchToLab(lch) {
    var rad = lch[2] * Math.PI / 180;
    return [lch[0], lch[1] * Math.cos(rad), lch[1] * Math.sin(rad)];
  }

  function rgbToOklab(rgb) {
    var c = linearRgbOf(rgb);
    var l = 0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2];
    var m = 0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2];
    var s = 0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2];
    var l_ = cbrtFinite(l), m_ = cbrtFinite(m), s_ = cbrtFinite(s);
    return [
      0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
      1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
      0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    ];
  }

  function oklabToLinearRgb(lab) {
    var l_ = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
    var m_ = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
    var s_ = lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2];
    var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }

  function oklabToLch(lab) {
    var c = Math.hypot(lab[1], lab[2]);
    var h = c < 1e-12 ? 0 : normDeg(Math.atan2(lab[2], lab[1]) * 180 / Math.PI);
    return [lab[0], c, h];
  }

  function oklchToOklab(lch) {
    var rad = lch[2] * Math.PI / 180;
    return [lch[0], lch[1] * Math.cos(rad), lch[1] * Math.sin(rad)];
  }

  function rgbToYcbcr(rgb) {
    var r = rgb[0], g = rgb[1], b = rgb[2];
    return [
      0.299 * r + 0.587 * g + 0.114 * b,
      128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
      128 + 0.5 * r - 0.418688 * g - 0.081312 * b
    ];
  }

  function ycbcrToRgb(y, cb, cr) {
    var pb = cb - 128, pr = cr - 128;
    var raw = [y + 1.402 * pr, y - 0.344136 * pb - 0.714136 * pr, y + 1.772 * pb];
    var clipped = raw.some(function (v) { return v < -1e-6 || v > 255 + 1e-6; });
    return {
      rgb: raw.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))); }),
      clipped: clipped
    };
  }

  function rgbToHwb(rgb) {
    var hsl = rgbToHsl(rgb);
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    return [hsl[0], Math.min(r, g, b) * 100, (1 - Math.max(r, g, b)) * 100];
  }

  function hwbToRgb(h, w, b) {
    w /= 100;
    b /= 100;
    if (w + b >= 1) {
      var gray = Math.round(w / (w + b) * 255);
      return [gray, gray, gray];
    }
    var pure = hslToRgb(h, 1, 0.5);
    return pure.map(function (v) { return Math.round(v * (1 - w - b) + w * 255); });
  }

  function deltaE76(lab1, lab2) {
    var dl = lab1[0] - lab2[0], da = lab1[1] - lab2[1], db = lab1[2] - lab2[2];
    return Math.sqrt(dl * dl + da * da + db * db);
  }

  /* CIEDE2000（Sharma 等标准公式，kL=kC=kH=1） */
  function deltaE2000(lab1, lab2) {
    var L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    var L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    var C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
    var Cbar = (C1 + C2) / 2;
    var Cbar7 = Math.pow(Cbar, 7);
    var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
    var a1p = (1 + G) * a1, a2p = (1 + G) * a2;
    var C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    var h1p = C1p === 0 ? 0 : normDeg(Math.atan2(b1, a1p) * 180 / Math.PI);
    var h2p = C2p === 0 ? 0 : normDeg(Math.atan2(b2, a2p) * 180 / Math.PI);
    var dLp = L2 - L1;
    var dCp = C2p - C1p;
    var dhp;
    if (C1p * C2p === 0) dhp = 0;
    else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);
    var Lbarp = (L1 + L2) / 2;
    var Cbarp = (C1p + C2p) / 2;
    var hbarp;
    if (C1p * C2p === 0) hbarp = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
    var T = 1
      - 0.17 * Math.cos((hbarp - 30) * Math.PI / 180)
      + 0.24 * Math.cos(2 * hbarp * Math.PI / 180)
      + 0.32 * Math.cos((3 * hbarp + 6) * Math.PI / 180)
      - 0.20 * Math.cos((4 * hbarp - 63) * Math.PI / 180);
    var dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    var Cbarp7 = Math.pow(Cbarp, 7);
    var RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
    var SL = 1 + 0.015 * Math.pow(Lbarp - 50, 2) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    var SC = 1 + 0.045 * Cbarp;
    var SH = 1 + 0.015 * Cbarp * T;
    var RT = -Math.sin(2 * dTheta * Math.PI / 180) * RC;
    return Math.sqrt(
      Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH)
    );
  }

  /* 固定种子 PRNG（FNV-1a 哈希 + mulberry32） */
  function hashString(text) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function prng(seed) {
    var a = hashString(seed);
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function schemeText(title, colors) {
    return [title].concat(colors.map(function (rgb, index) {
      return (index + 1) + '. ' + toHex(rgb) + '  ' + hslText(rgb);
    })).join('\n');
  }

  function shiftedHueScheme(base, offsets) {
    var hsl = rgbToHsl(base);
    return offsets.map(function (offset) {
      return hslToRgb(hsl[0] + offset, hsl[1], hsl[2]);
    });
  }

  function parseThresholdAndColors(input, defaultThreshold, label) {
    var lines = nonEmptyLines(input);
    var threshold = defaultThreshold;
    var colorText;
    if (lines.length >= 2 && NUM_RE.test(lines[0])) {
      threshold = parseNumToken(lines[0], label);
      colorText = lines.slice(1).join(' ');
      if (!(threshold >= 0 && threshold <= 30)) fail(label + '必须在 0~30 之间');
    } else {
      colorText = lines.join(' ');
    }
    return { threshold: threshold, colors: parseColorList(colorText, 2, 12) };
  }

  /* ======================================================================
   * 一、配色生成（10 项）
   * ====================================================================== */

  add('palette-complementary', 'design', '互补色配色',
    '输入 1 个 HEX 色值，输出基色与色相 +180° 的互补色（保持 HSL 饱和度与明度）；仅支持 3/6 位 HEX，不生成透明度或色阶',
    '#336699', {
      '处理': function (s) {
        var base = parseSingleHex(s, '基色');
        var hsl = rgbToHsl(base);
        var comp = hslToRgb(hsl[0] + 180, hsl[1], hsl[2]);
        return ['互补色配色（基色 + 色相 +180° 的互补色）：',
          '基色   ' + toHex(base) + '  ' + hslText(base),
          '互补色 ' + toHex(comp) + '  ' + hslText(comp)].join('\n');
      }
    });

  add('palette-analogous', 'design', '邻近色配色',
    '输入 1 个 HEX 色值，按 -60°、-30°、0°、+30°、+60° 色相偏移生成 5 个邻近色；保持 HSL 饱和度与明度，仅支持 3/6 位 HEX',
    '#336699', {
      '处理': function (s) {
        var base = parseSingleHex(s, '基色');
        return schemeText('邻近色配色（色相偏移 -60°、-30°、0°、+30°、+60°）：', shiftedHueScheme(base, [-60, -30, 0, 30, 60]));
      }
    });

  add('palette-triadic', 'design', '三角配色',
    '输入 1 个 HEX 色值，按色相间隔 120° 生成 3 个三角配色；保持 HSL 饱和度与明度，只输出配色文本，不生成 CSS 代码',
    '#336699', {
      '处理': function (s) {
        var base = parseSingleHex(s, '基色');
        return schemeText('三角配色（色相间隔 120°）：', shiftedHueScheme(base, [0, 120, 240]));
      }
    });

  add('palette-split-complementary', 'design', '分裂互补配色',
    '输入 1 个 HEX 色值，输出基色及互补色两侧 ±30° 的分裂互补色（色相偏移 0°、+150°、+210°）；保持 HSL 饱和度与明度',
    '#336699', {
      '处理': function (s) {
        var base = parseSingleHex(s, '基色');
        return schemeText('分裂互补配色（基色 + 互补色两侧 ±30°）：', shiftedHueScheme(base, [0, 150, 210]));
      }
    });

  add('palette-tetradic', 'design', '方形四角配色',
    '输入 1 个 HEX 色值，按 0°、90°、180°、270° 生成方形四角配色；保持 HSL 饱和度与明度，不包含矩形四角（60° 间隔）方案',
    '#336699', {
      '处理': function (s) {
        var base = parseSingleHex(s, '基色');
        return schemeText('方形四角配色（色相间隔 90°）：', shiftedHueScheme(base, [0, 90, 180, 270]));
      }
    });

  add('palette-wheel', 'design', '等距色轮配色',
    '输入 基色,数量，数量为 3~12 的整数；从基色色相起沿色轮等距取色并保持 HSL 饱和度与明度，数量超过 12 会报错',
    '#336699,6', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 2) fail('需要 2 项（基色,数量），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var base = parseHex(raw[0], '基色');
        var count = integerIn(parseNumToken(raw[1], '数量'), '数量', 3, 12);
        var hsl = rgbToHsl(base);
        var colors = [];
        for (var i = 0; i < count; i += 1) colors.push(hslToRgb(hsl[0] + i * 360 / count, hsl[1], hsl[2]));
        return schemeText('等距色轮配色（从基色起 ' + count + ' 等分 360°）：', colors);
      }
    });

  add('palette-seeded', 'design', '种子随机配色',
    '输入 种子,数量，数量为 2~10 的整数；用种子哈希和黄金角 137.508° 生成可复现的随机配色，种子中不能有英文逗号，不保证满足无障碍对比度',
    'mint-2026,6', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 2) fail('需要 2 项（种子,数量），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var seed = raw[0].trim();
        if (!seed) fail('种子不能为空');
        if (seed.length > 40) fail('种子最多 40 个字符');
        if (/[，、；;]/.test(seed)) fail('种子中不能包含逗号或分号');
        var count = integerIn(parseNumToken(raw[1], '数量'), '数量', 2, 10);
        var rand = prng(seed);
        var startHue = rand() * 360;
        var colors = [];
        for (var i = 0; i < count; i += 1) {
          var hue = normDeg(startHue + i * 137.508 + (rand() - 0.5) * 12);
          var sat = 0.55 + rand() * 0.30;
          var light = 0.42 + rand() * 0.22;
          colors.push(hslToRgb(hue, sat, light));
        }
        return schemeText('种子随机配色（种子「' + seed + '」，数量 ' + count + '，同一输入结果固定）：', colors);
      }
    });

  add('palette-monochrome', 'design', '单色明度阶梯',
    '输入 基色,阶数，阶数为 3~9 的整数；固定基色的 HSL 色相与饱和度，明度在 12%~92% 等距取值，不等同于混入白/黑的 tint/shade',
    '#336699,5', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 2) fail('需要 2 项（基色,阶数），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var base = parseHex(raw[0], '基色');
        var steps = integerIn(parseNumToken(raw[1], '阶数'), '阶数', 3, 9);
        var hsl = rgbToHsl(base);
        var colors = [];
        for (var i = 0; i < steps; i += 1) {
          var l = 0.12 + (0.92 - 0.12) * i / (steps - 1);
          colors.push(hslToRgb(hsl[0], hsl[1], l));
        }
        return schemeText('单色明度阶梯（色相 ' + fx(hsl[0], 1) + '°，饱和度 ' + fx(hsl[1] * 100, 1) + '%，共 ' + steps + ' 阶）：', colors);
      }
    });

  add('palette-pastel', 'design', '粉彩配色',
    '输入 基色,数量，数量为 3~8 的整数；以基色色相为中心在 ±50° 内取色，饱和度固定为 62%~77%、明度 80%~88%，低对比度不适合作为正文文字色',
    '#336699,4', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 2) fail('需要 2 项（基色,数量），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var base = parseHex(raw[0], '基色');
        var count = integerIn(parseNumToken(raw[1], '数量'), '数量', 3, 8);
        var baseH = rgbToHsl(base)[0];
        var colors = [];
        for (var i = 0; i < count; i += 1) {
          var offset = count === 1 ? 0 : -50 + 100 * i / (count - 1);
          var sat = (62 + (i * 11) % 16) / 100;
          var light = (88 - (i % 3) * 4) / 100;
          colors.push(hslToRgb(baseH + offset, sat, light));
        }
        return schemeText('粉彩配色（以基色色相 ' + fx(baseH, 1) + '° 为中心，共 ' + count + ' 色）：', colors);
      }
    });

  add('palette-neutral-ramp', 'design', '中性灰阶色板',
    '输入 基色,级数，级数为 3~11 的整数；保留基色色相、饱和度不超过 6%，明度从 96% 到 8% 等距生成由浅到深的近中性灰阶',
    '#336699,5', {
      '处理': function (s) {
        var raw = textOf(s).split(',');
        if (raw.length !== 2) fail('需要 2 项（基色,级数），用英文逗号分隔，实际输入 ' + raw.length + ' 项');
        var base = parseHex(raw[0], '基色');
        var steps = integerIn(parseNumToken(raw[1], '级数'), '级数', 3, 11);
        var hsl = rgbToHsl(base);
        var sat = Math.min(hsl[1], 0.12) * 0.5;
        var colors = [];
        for (var i = 0; i < steps; i += 1) {
          var l = 0.96 - (0.96 - 0.08) * i / (steps - 1);
          colors.push(hslToRgb(hsl[0], sat, l));
        }
        return schemeText('中性灰阶色板（色相 ' + fx(hsl[0], 1) + '°，饱和度 ' + fx(sat * 100, 2) + '%，由浅到深共 ' + steps + ' 级）：', colors);
      }
    });

  /* ======================================================================
   * 二、色板分析（13 项）
   * ====================================================================== */

  add('palette-contrast-matrix', 'design', '色板对比度矩阵',
    '输入 2~12 个 HEX 颜色（英文逗号、空格或换行分隔），输出两两 WCAG 2.x 对比度矩阵与最高对比度色对；不判断色盲可辨性',
    '#336699,#FFFFFF,#FF6600,#111111', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 12);
        var n = cols.length;
        var lines = ['两两对比度矩阵（WCAG 2.x 相对亮度，行/列均为输入顺序）：'];
        var header = '      ';
        for (var k = 0; k < n; k += 1) header += ('[' + (k + 1) + ']').padStart(8);
        lines.push(header);
        var maxRatio = -1, maxI = 0, maxJ = 0;
        for (var i = 0; i < n; i += 1) {
          var row = '[' + (i + 1) + '] ' + toHex(cols[i]);
          for (var j = 0; j < n; j += 1) {
            var ratio = contrastRgb(cols[i], cols[j]);
            row += fixed(ratio, 2).padStart(8);
            if (i !== j && ratio > maxRatio) { maxRatio = ratio; maxI = i; maxJ = j; }
          }
          lines.push(row);
        }
        lines.push('最高对比度：' + toHex(cols[maxI]) + ' 与 ' + toHex(cols[maxJ]) + ' = ' + fixed(maxRatio, 2) + ':1');
        return lines.join('\n');
      }
    });

  add('palette-text-pick', 'design', '色板文字取色',
    '输入 背景色,候选文字色1,...,候选文字色8（共 2~9 个 HEX），按 WCAG 对比度选出最佳文字色并给出 AA/AAA 结论；不考虑字号、字重和透明度',
    '#FFFFFF,#336699,#777777,#000000', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 9);
        var bg = cols[0];
        var bestIdx = 1, bestRatio = -1;
        for (var i = 1; i < cols.length; i += 1) {
          var ratio = contrastRgb(cols[i], bg);
          if (ratio > bestRatio + 1e-12) { bestRatio = ratio; bestIdx = i; }
        }
        var verdict;
        if (bestRatio >= 7) verdict = '达到 AAA 正文（同时满足 AA 正文）';
        else if (bestRatio >= 4.5) verdict = '达到 AA 正文；未达到 AAA 正文';
        else if (bestRatio >= 3) verdict = '仅达到 AA 大号文字（≥3:1）；未达到 AA 正文（≥4.5:1）';
        else verdict = '未达到 AA 大号文字（≥3:1），不建议用于文字';
        return ['候选文字色序号：' + bestIdx + '（背景为第 1 个颜色）',
          '推荐文字色：' + toHex(cols[bestIdx]) + ' 配背景 ' + toHex(bg),
          '对比度：' + fixed(bestRatio, 2) + ':1（WCAG 2.x）',
          '结论：' + verdict].join('\n');
      }
    });

  add('palette-contrast-fix', 'design', '对比度修复建议',
    '输入 前景色,背景色[,目标对比度]（目标 1~21，默认 4.5）；只调整前景色 HSL 明度（保持色相、饱和度）并就近选择提亮或压暗，目标无法达到时返回中文错误',
    '#6699CC,#FFFFFF,4.5', {
      '处理': function (s) {
        var text = textOf(s);
        if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔前景色、背景色和目标对比度');
        var parts = text.split(',');
        if (parts.length < 2 || parts.length > 3) fail('需要 2~3 项（前景色、背景色、可选目标对比度），实际输入 ' + parts.length + ' 项');
        var fg = parseHex(parts[0], '前景色');
        var bg = parseHex(parts[1], '背景色');
        var target = parts.length === 3 ? parseNumToken(parts[2], '目标对比度') : 4.5;
        if (!(target >= 1 && target <= 21)) fail('目标对比度必须在 1~21 之间');
        var current = contrastRgb(fg, bg);
        if (current + 1e-12 >= target) {
          return ['无需调整：' + toHex(fg) + ' 配 ' + toHex(bg),
            '原对比度：' + fixed(current, 2) + ':1，已达到目标 ' + fixed(target, 2) + ':1'].join('\n');
        }
        var hsl = rgbToHsl(fg);
        var l0 = hsl[2];
        function candidate(lightness) {
          return hslToRgb(hsl[0], hsl[1], Math.max(0, Math.min(1, lightness)));
        }
        function lightSearch() {
          if (contrastRgb(candidate(1), bg) + 1e-12 < target) return null;
          var lo = l0, hi = 1;
          for (var i = 0; i < 55; i += 1) {
            var mid = (lo + hi) / 2;
            if (contrastRgb(candidate(mid), bg) >= target) hi = mid; else lo = mid;
          }
          var l = hi;
          for (var k = 0; k < 900; k += 1) {
            var rgb = candidate(l);
            var ratio = contrastRgb(rgb, bg);
            if (ratio + 1e-12 >= target) return { rgb: rgb, ratio: ratio, l: l };
            l += 1 / 510;
            if (l > 1) break;
          }
          return null;
        }
        function darkSearch() {
          if (contrastRgb(candidate(0), bg) + 1e-12 < target) return null;
          var lo = 0, hi = l0;
          for (var i = 0; i < 55; i += 1) {
            var mid = (lo + hi) / 2;
            if (contrastRgb(candidate(mid), bg) >= target) lo = mid; else hi = mid;
          }
          var l = lo;
          for (var k = 0; k < 900; k += 1) {
            var rgb = candidate(l);
            var ratio = contrastRgb(rgb, bg);
            if (ratio + 1e-12 >= target) return { rgb: rgb, ratio: ratio, l: l };
            l -= 1 / 510;
            if (l < 0) break;
          }
          return null;
        }
        var light = lightSearch();
        var dark = darkSearch();
        if (!light && !dark) {
          var reach = Math.max(contrastRgb([255, 255, 255], bg), contrastRgb([0, 0, 0], bg));
          fail('目标对比度 ' + fixed(target, 2) + ':1 无法仅通过调整前景色明度达到（最高约 ' + fixed(reach, 2) + ':1）');
        }
        var chosen;
        if (!light) chosen = dark;
        else if (!dark) chosen = light;
        else chosen = Math.abs(light.l - l0) <= Math.abs(dark.l - l0) ? light : dark;
        if (chosen.ratio + 1e-12 < target) fail('取整后无法稳定达到目标对比度，请略微调整目标值');
        var dir = chosen.l >= l0 ? '提亮' : '压暗';
        var delta = (chosen.l - l0) * 100;
        return ['调整后前景色：' + toHex(chosen.rgb) + ' 配背景 ' + toHex(bg),
          '原对比度：' + fixed(current, 2) + ':1 → 新对比度：' + fixed(chosen.ratio, 2) + ':1（目标 ' + fixed(target, 2) + ':1）',
          '明度调整：' + fx(l0 * 100, 2) + '% → ' + fx(chosen.l * 100, 2) + '%（' + dir + '，' + (delta >= 0 ? '+' : '') + fx(delta, 2) + ' 个百分点）'].join('\n');
      }
    });

  add('palette-diversity', 'design', '色板差异度',
    '输入 2~10 个 HEX 颜色，输出两两 CIE76 ΔE 的平均值、最小色对和最大色对；基于 D65 Lab 的快速色差，不等同于 CIEDE2000 感知色差',
    '#336699,#FF6600,#FFFFFF,#99CC33', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 10);
        var labs = cols.map(rgbToLab);
        var sum = 0, count = 0, minD = Infinity, maxD = -1, minI = 0, minJ = 0, maxI = 0, maxJ = 0;
        for (var i = 0; i < cols.length; i += 1) {
          for (var j = i + 1; j < cols.length; j += 1) {
            var d = deltaE76(labs[i], labs[j]);
            sum += d; count += 1;
            if (d < minD) { minD = d; minI = i; minJ = j; }
            if (d > maxD) { maxD = d; maxI = i; maxJ = j; }
          }
        }
        return ['色板差异度（CIE76 ΔE76，样本 ' + cols.length + ' 色、' + count + ' 对）：',
          '平均 ΔE76：' + fx(sum / count, 4),
          '最接近：' + toHex(cols[minI]) + ' 与 ' + toHex(cols[minJ]) + ' = ' + fx(minD, 4),
          '最远：' + toHex(cols[maxI]) + ' 与 ' + toHex(cols[maxJ]) + ' = ' + fx(maxD, 4)].join('\n');
      }
    });

  add('palette-lightness-profile', 'design', '明度分布概览',
    '输入 2~12 个 HEX 颜色，统计 HSL 明度 L 的最低、最高、均值、总体标准差及暗/中/亮三段数量；明度为感知近似值，不按 Lab 明度计算',
    '#112233,#336699,#88BBDD,#FFFFFF', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 12);
        var vals = cols.map(function (rgb) { return rgbToHsl(rgb)[2] * 100; });
        var min = Infinity, max = -Infinity, minI = 0, maxI = 0, sum = 0, dark = 0, mid = 0, light = 0;
        for (var i = 0; i < vals.length; i += 1) {
          var v = vals[i];
          sum += v;
          if (v < min) { min = v; minI = i; }
          if (v > max) { max = v; maxI = i; }
          if (v < 100 / 3) dark += 1; else if (v <= 200 / 3) mid += 1; else light += 1;
        }
        var mean = sum / vals.length;
        var variance = vals.reduce(function (acc, v) { return acc + (v - mean) * (v - mean); }, 0) / vals.length;
        return ['明度分布（HSL L，样本 ' + cols.length + ' 色）：',
          '最低：' + toHex(cols[minI]) + ' ' + fx(min, 2) + '%　最高：' + toHex(cols[maxI]) + ' ' + fx(max, 2) + '%',
          '均值：' + fx(mean, 2) + '%　总体标准差：' + fx(Math.sqrt(variance), 2) + '%',
          '暗部（L < 33.33%）：' + dark + ' 个',
          '中部（33.33% ≤ L ≤ 66.67%）：' + mid + ' 个',
          '亮部（L > 66.67%）：' + light + ' 个'].join('\n');
      }
    });

  add('palette-saturation-profile', 'design', '饱和度分布概览',
    '输入 2~12 个 HEX 颜色，统计 HSL 饱和度 S 的均值、总体标准差、范围及低/中/高三段数量；低饱和阈值 20%、高饱和阈值 60%，无彩色 S 记为 0',
    '#336699,#88BBDD,#CCCCCC,#FF6600', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 12);
        var vals = cols.map(function (rgb) { return rgbToHsl(rgb)[1] * 100; });
        var min = Infinity, max = -Infinity, minI = 0, maxI = 0, sum = 0, low = 0, mid = 0, high = 0;
        for (var i = 0; i < vals.length; i += 1) {
          var v = vals[i];
          sum += v;
          if (v < min) { min = v; minI = i; }
          if (v > max) { max = v; maxI = i; }
          if (v < 20) low += 1; else if (v < 60) mid += 1; else high += 1;
        }
        var mean = sum / vals.length;
        var variance = vals.reduce(function (acc, v) { return acc + (v - mean) * (v - mean); }, 0) / vals.length;
        return ['饱和度分布（HSL S，样本 ' + cols.length + ' 色）：',
          '最低：' + toHex(cols[minI]) + ' ' + fx(min, 2) + '%　最高：' + toHex(cols[maxI]) + ' ' + fx(max, 2) + '%',
          '均值：' + fx(mean, 2) + '%　总体标准差：' + fx(Math.sqrt(variance), 2) + '%',
          '低饱和（S < 20%）：' + low + ' 个',
          '中饱和（20% ≤ S < 60%）：' + mid + ' 个',
          '高饱和（S ≥ 60%）：' + high + ' 个'].join('\n');
      }
    });

  add('palette-hue-histogram', 'design', '色相区间统计',
    '输入 2~12 个 HEX 颜色，按 HSL 色相每 30° 分为 12 个区间并列出各区间颜色；饱和度 <8% 视为无彩色单独计数，边界角归入后一区间',
    '#E41A1C,#377EB8,#4DAF4A,#984EA3,#FF7F00,#999999', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 12);
        var names = ['红', '橙', '黄', '黄绿', '绿', '青绿', '青', '蓝', '蓝紫', '紫', '品红', '玫红'];
        var buckets = names.map(function () { return []; });
        var neutral = [];
        cols.forEach(function (rgb) {
          var hsl = rgbToHsl(rgb);
          if (hsl[1] < 0.08) { neutral.push(toHex(rgb)); return; }
          var idx = Math.floor(hsl[0] / 30);
          if (idx < 0) idx = 0;
          if (idx > 11) idx = 11;
          buckets[idx].push(toHex(rgb));
        });
        var lines = ['色相区间统计（HSL；饱和度 <8% 计为无彩色，30° 边界归入后一区间）：'];
        var best = 0;
        buckets.forEach(function (list, i) {
          if (list.length > buckets[best].length) best = i;
          lines.push((i * 30) + '°-' + (i * 30 + 30) + '° ' + names[i] + '：' + list.length + ' 个' + (list.length ? ' [' + list.join(' ') + ']' : ''));
        });
        lines.push('无彩色：' + neutral.length + ' 个' + (neutral.length ? ' [' + neutral.join(' ') + ']' : ''));
        if (buckets[best].length === 0) lines.push('主导区间：无（全部为无彩色）');
        else {
          var tied = buckets.map(function (list, i) { return list.length === buckets[best].length ? names[i] : null; }).filter(Boolean);
          lines.push('主导区间：' + tied.join('、') + '（各 ' + buckets[best].length + ' 个）');
        }
        return lines.join('\n');
      }
    });

  add('palette-temperature', 'design', '冷暖色温占比',
    '输入 2~12 个 HEX 颜色，按 HSL 色相启发式分类：H<90° 或 ≥330° 为暖，90°≤H<270° 为冷，其余及饱和度 <10% 为中性；不考虑面积与文化语境',
    '#FF6600,#FFCC00,#3366CC,#009988,#888888', {
      '处理': function (s) {
        var cols = parseColorList(s, 2, 12);
        var warm = [], cool = [], neutral = [];
        cols.forEach(function (rgb) {
          var hsl = rgbToHsl(rgb);
          var h = hsl[0];
          if (hsl[1] < 0.10) neutral.push(toHex(rgb));
          else if (h < 90 || h >= 330) warm.push(toHex(rgb));
          else if (h < 270) cool.push(toHex(rgb));
          else neutral.push(toHex(rgb));
        });
        var n = cols.length;
        var pct = function (list) { return fx(list.length / n * 100, 1) + '%'; };
        var counts = [warm.length, cool.length, neutral.length];
        var maxCount = Math.max.apply(null, counts);
        var labels = ['暖色', '冷色', '中性'];
        var dominant = labels.filter(function (_, i) { return counts[i] === maxCount; });
        return ['冷暖色温占比（HSL 色相启发式；饱和度 <10% 归为中性）：',
          '暖色（H<90° 或 H≥330°）：' + warm.length + ' 个（' + pct(warm) + '）' + (warm.length ? ' [' + warm.join(' ') + ']' : ''),
          '冷色（90°≤H<270°）：' + cool.length + ' 个（' + pct(cool) + '）' + (cool.length ? ' [' + cool.join(' ') + ']' : ''),
          '中性（270°≤H<330° 或无彩色）：' + neutral.length + ' 个（' + pct(neutral) + '）' + (neutral.length ? ' [' + neutral.join(' ') + ']' : ''),
          '暖冷数量比：' + (cool.length ? fx(warm.length / cool.length, 2) + ':1' : '冷色为 0，不计算比值'),
          '主导倾向：' + dominant.join('、')].join('\n');
      }
    });

  add('palette-dedupe', 'design', '近色聚类合并',
    '第一行可写 CIE76 阈值 0~30（省略则默认 8），其余为 2~12 个 HEX 颜色；按输入顺序贪心合并到最近簇代表色，结果与输入顺序有关',
    '8\n#336699,#3366A0,#FF6600,#F06000', {
      '处理': function (s) {
        var parsed = parseThresholdAndColors(s, 8, '阈值');
        var clusters = [];
        parsed.colors.forEach(function (rgb) {
          var lab = rgbToLab(rgb);
          var best = -1, bestD = Infinity;
          for (var i = 0; i < clusters.length; i += 1) {
            var d = deltaE76(lab, clusters[i].lab);
            if (d <= parsed.threshold + 1e-12 && d < bestD) { best = i; bestD = d; }
          }
          if (best < 0) clusters.push({ lab: lab, rep: toHex(rgb), members: [toHex(rgb)] });
          else clusters[best].members.push(toHex(rgb));
        });
        var lines = ['近色聚类（CIE76 ΔE76 阈值 ' + fx(parsed.threshold, 2) + '，按输入顺序贪心合并）：'];
        clusters.forEach(function (c, i) {
          lines.push('簇 ' + (i + 1) + '（' + c.members.length + ' 个，代表 ' + c.rep + '）：' + c.members.join('、'));
        });
        var merged = parsed.colors.length - clusters.length;
        lines.push('共 ' + clusters.length + ' 个聚类，' + (merged ? '合并 ' + merged + ' 个近色。' : '未合并近色。'));
        return lines.join('\n');
      }
    });

  add('palette-sort', 'design', '色板排序整理',
    '第一行可写排序键 hue/lightness/saturation（默认 hue），其余为 2~12 个 HEX 颜色；hue 按色相升序且无彩色排最后，lightness 从暗到亮，saturation 从低到高',
    'hue\n#FF6600,#336699,#22AA44,#CCCCCC', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        var key = 'hue';
        var colorText;
        var alias = { hue: 'hue', lightness: 'lightness', saturation: 'saturation', '色相': 'hue', '明度': 'lightness', '饱和度': 'saturation' };
        if (lines.length >= 2 && alias[lines[0].toLowerCase()]) {
          key = alias[lines[0].toLowerCase()];
          colorText = lines.slice(1).join(' ');
        } else if (lines.length >= 2 && alias[lines[0]]) {
          key = alias[lines[0]];
          colorText = lines.slice(1).join(' ');
        } else {
          colorText = lines.join(' ');
        }
        var cols = parseColorList(colorText, 2, 12);
        var items = cols.map(function (rgb, index) {
          var hsl = rgbToHsl(rgb);
          return { rgb: rgb, hex: toHex(rgb), h: hsl[0], s: hsl[1], l: hsl[2], index: index, neutral: hsl[1] < 0.05 };
        });
        items.sort(function (a, b) {
          if (key === 'hue') {
            if (a.neutral !== b.neutral) return a.neutral ? 1 : -1;
            if (!a.neutral && a.h !== b.h) return a.h - b.h;
            if (a.l !== b.l) return a.l - b.l;
          } else if (key === 'lightness') {
            if (a.l !== b.l) return a.l - b.l;
            if (a.h !== b.h) return a.h - b.h;
          } else {
            if (a.s !== b.s) return a.s - b.s;
            if (a.l !== b.l) return a.l - b.l;
          }
          return a.index - b.index;
        });
        var keyName = key === 'hue' ? '色相升序，无彩色最后' : key === 'lightness' ? '明度从暗到亮' : '饱和度从低到高';
        return ['色板排序（' + keyName + '）：'].concat(items.map(function (it, i) {
          return (i + 1) + '. ' + it.hex + '  H=' + fx(it.h, 1) + '°  S=' + fx(it.s * 100, 1) + '%  L=' + fx(it.l * 100, 1) + '%';
        })).join('\n');
      }
    });

  add('palette-ramp-check', 'design', '色阶单调性检查',
    '输入 3~12 个 HEX 颜色（按色阶顺序），检查 HSL 明度是否严格递增或递减并列出相邻对比度；非单调时仍输出报告，不检查色相与饱和度是否协调',
    '#0B1F3A,#1D4E89,#3C8DDE,#A8D5FF', {
      '处理': function (s) {
        var cols = parseColorList(s, 3, 12);
        var ls = cols.map(function (rgb) { return rgbToHsl(rgb)[2] * 100; });
        var diffs = [];
        for (var i = 0; i < ls.length - 1; i += 1) diffs.push(ls[i + 1] - ls[i]);
        var first = -1;
        for (var k = 0; k < diffs.length; k += 1) if (Math.abs(diffs[k]) > 1e-9) { first = k; break; }
        var dir = first < 0 ? 0 : diffs[first] > 0 ? 1 : -1;
        var broken = -1;
        if (dir === 0) broken = 0;
        else {
          for (var m = 0; m < diffs.length; m += 1) if (!(diffs[m] * dir > 1e-9)) { broken = m; break; }
        }
        var lines = ['色阶单调性检查（HSL 明度 L，按输入顺序）：',
          '明度序列：' + ls.map(function (v) { return fx(v, 2) + '%'; }).join(' → '),
          '相邻步长：' + diffs.map(function (v) { return (v >= 0 ? '+' : '') + fx(v, 2); }).join('、') + ' 个百分点'];
        if (broken < 0) {
          lines.push('单调性：通过（严格' + (dir > 0 ? '递增，由深到浅' : '递减，由浅到深') + '）');
        } else {
          lines.push('单调性：未通过（第 ' + (broken + 1) + ' 与第 ' + (broken + 2) + ' 个颜色之间出现持平或反向）');
        }
        var ratios = [];
        for (var j = 0; j < cols.length - 1; j += 1) ratios.push(fx(contrastRgb(cols[j], cols[j + 1]), 2) + ':1');
        lines.push('相邻对比度：' + ratios.join('、'));
        return lines.join('\n');
      }
    });

  add('palette-cvd-simulate', 'design', '色觉障碍模拟色板',
    '第一行写模拟类型 protan/deutan/tritan（或红色盲/绿色盲/蓝色盲），其余为 2~12 个 HEX 颜色；用 Machado 2009 完全型（severity=1.0）矩阵在线性 RGB 模拟，非医学诊断，不覆盖弱型色觉异常',
    'deutan\n#E41A1C,#377EB8,#4DAF4A,#984EA3', {
      '处理': function (s) {
        var lines = nonEmptyLines(s);
        if (lines.length < 2) fail('需要至少 2 行：第一行为模拟类型（protan/deutan/tritan），其余为颜色列表');
        var map = {
          protan: { code: 'protan', label: '红色盲 protan', m: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]] },
          protanopia: { code: 'protan', label: '红色盲 protan', m: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]] },
          '红色盲': { code: 'protan', label: '红色盲 protan', m: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]] },
          deutan: { code: 'deutan', label: '绿色盲 deutan', m: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]] },
          deuteran: { code: 'deutan', label: '绿色盲 deutan', m: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]] },
          deuteranopia: { code: 'deutan', label: '绿色盲 deutan', m: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]] },
          '绿色盲': { code: 'deutan', label: '绿色盲 deutan', m: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]] },
          tritan: { code: 'tritan', label: '蓝色盲 tritan', m: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]] },
          tritanopia: { code: 'tritan', label: '蓝色盲 tritan', m: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]] },
          '蓝色盲': { code: 'tritan', label: '蓝色盲 tritan', m: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]] }
        };
        var type = map[lines[0].toLowerCase()] || map[lines[0]];
        if (!type) fail('第一行模拟类型必须是 protan、deutan、tritan、红色盲、绿色盲或蓝色盲');
        var cols = parseColorList(lines.slice(1).join(' '), 2, 12);
        var sims = cols.map(function (rgb) {
          var lin = linearRgbOf(rgb);
          var mixed = type.m.map(function (row) {
            return clamp01(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]);
          });
          return mixed.map(function (v) { return Math.round(linearToSrgb(v) * 255); });
        });
        var labs = sims.map(rgbToLab);
        var minD = Infinity, minI = 0, minJ = 1;
        for (var i = 0; i < sims.length; i += 1) {
          for (var j = i + 1; j < sims.length; j += 1) {
            var d = deltaE76(labs[i], labs[j]);
            if (d < minD) { minD = d; minI = i; minJ = j; }
          }
        }
        var out = ['色觉障碍模拟（' + type.label + '，Machado 2009 完全型，在线性 RGB 计算后裁剪）：'];
        cols.forEach(function (rgb, index) {
          out.push((index + 1) + '. ' + toHex(rgb) + ' → ' + toHex(sims[index]));
        });
        out.push('模拟后最小色差：ΔE76 = ' + fx(minD, 4) + '（' + toHex(cols[minI]) + ' 与 ' + toHex(cols[minJ]) + ' 的模拟色）');
        return out.join('\n');
      }
    });

  add('palette-weight-share', 'design', '色板权重占比',
    '输入 2~12 项 #HEX:权重（权重为正数，英文逗号或换行分隔），相同 HEX 自动合并权重；输出归一化占比、前两名累计与熵有效色数，不推断实际面积',
    '#336699:60,#FF6600:30,#FFFFFF:10', {
      '处理': function (s) {
        var text = textOf(s);
        if (/[，、；;]/.test(text)) fail('请使用英文逗号、空格或换行分隔各项');
        var tokens = text.split(/[\s,]+/).filter(Boolean);
        if (tokens.length < 2 || tokens.length > 12) fail('需要 2~12 项「#HEX:权重」，实际输入 ' + tokens.length + ' 项');
        var map = new Map();
        tokens.forEach(function (token, index) {
          var pos = token.indexOf(':');
          var label = '第 ' + (index + 1) + ' 项';
          if (pos <= 0 || pos === token.length - 1) fail(label + '格式错误：缺少冒号或权重为空，应为 #HEX:权重，例如 #336699:60');
          if (token.indexOf(':', pos + 1) >= 0) fail(label + '只能包含一个冒号');
          var rgb = parseHex(token.slice(0, pos), label + '的颜色');
          var weight = parseNumToken(token.slice(pos + 1), label + '的权重');
          if (!(weight > 0)) fail(label + '的权重必须大于 0');
          var hex = toHex(rgb);
          map.set(hex, (map.get(hex) || 0) + weight);
        });
        var entries = [];
        map.forEach(function (weight, hex) { entries.push({ hex: hex, weight: weight }); });
        var total = entries.reduce(function (acc, item) { return acc + item.weight; }, 0);
        entries.sort(function (a, b) { return b.weight - a.weight; });
        entries.forEach(function (item) { item.share = item.weight / total; });
        var entropy = entries.reduce(function (acc, item) { return acc - item.share * Math.log(item.share); }, 0);
        var lines = ['色板权重占比（按占比从高到低，同色已合并）：'];
        entries.forEach(function (item, index) {
          lines.push((index + 1) + '. ' + item.hex + '：' + fx(item.share * 100, 2) + '%（权重 ' + fx(item.weight, 4) + '）');
        });
        var top2 = entries.slice(0, 2).reduce(function (acc, item) { return acc + item.share; }, 0);
        lines.push('最大占比：' + fx(entries[0].share * 100, 2) + '%（' + entries[0].hex + '）');
        lines.push('前两名累计：' + fx(top2 * 100, 2) + '%');
        lines.push('有效色数（熵指数 exp(H)）：' + fx(Math.exp(entropy), 2));
        return lines.join('\n');
      }
    });

  /* ======================================================================
   * 三、颜色空间（17 项）
   * ====================================================================== */

  add('palette-hex-to-xyz', 'design', 'HEX 转 CIE XYZ',
    '输入 1 个 3/6 位 HEX 色值，转换为 D65 白点的 CIE XYZ（Y=100 标度，CSS Color 4 sRGB 矩阵）；不处理透明度与广色域',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var xyz = rgbToXyz(rgb);
        return ['sRGB HEX：' + toHex(rgb),
          'CIE XYZ（D65，Y=100）：',
          'X = ' + fx(xyz[0] * 100, 4),
          'Y = ' + fx(xyz[1] * 100, 4),
          'Z = ' + fx(xyz[2] * 100, 4)].join('\n');
      }
    });

  add('palette-xyz-to-hex', 'design', 'CIE XYZ 转 HEX',
    '输入 X,Y,Z（D65，Y=100 标度，各分量 0~150），转换为 sRGB HEX；超出 sRGB 色域时裁剪通道并注明，不保留负亮度或 HDR 信息',
    '11.8655,12.5059,31.9266', {
      '处理': function (s) {
        var v = splitArgs(s, ['X', 'Y', 'Z'], 3);
        for (var i = 0; i < 3; i += 1) inRange(v[i], ['X', 'Y', 'Z'][i], 0, 150);
        var lin = xyzToLinearRgb([v[0] / 100, v[1] / 100, v[2] / 100]);
        var res = linearRgbToHex(lin);
        return 'sRGB HEX：' + res.hex + (res.clipped ? '\n说明：XYZ 超出 sRGB 色域，RGB 通道已裁剪到 0~255。' : '');
      }
    });

  add('palette-hex-to-lab', 'design', 'HEX 转 CIE Lab',
    '输入 1 个 3/6 位 HEX 色值，转换为 D65 白点的 CIE L*a*b*；采用标准 sRGB 传递函数，不包含 ICC 特性文件或色适应',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var lab = rgbToLab(rgb);
        return ['sRGB HEX：' + toHex(rgb),
          'CIE L*a*b*（D65）：',
          'L* = ' + fx(lab[0], 4),
          'a* = ' + fx(lab[1], 4),
          'b* = ' + fx(lab[2], 4)].join('\n');
      }
    });

  add('palette-lab-to-hex', 'design', 'CIE Lab 转 HEX',
    '输入 L*,a*,b*（D65；L 0~100，a/b 为 -128~128），转换为 sRGB HEX；超出 sRGB 色域时裁剪通道并注明，允许负 a/b 与超范围色相组合',
    '42.0092,-0.1459,-32.8451', {
      '处理': function (s) {
        var v = splitArgs(s, ['L*', 'a*', 'b*'], 3);
        inRange(v[0], 'L*', 0, 100);
        inRange(v[1], 'a*', -128, 128);
        inRange(v[2], 'b*', -128, 128);
        var res = labToHex(v);
        return 'sRGB HEX：' + res.hex + (res.clipped ? '\n说明：Lab 超出 sRGB 色域，RGB 通道已裁剪到 0~255。' : '');
      }
    });

  add('palette-hex-to-lch', 'design', 'HEX 转 CIE LCh',
    '输入 1 个 3/6 位 HEX 色值，转换为 D65 的 CIE LCh(ab)（L*、C*、色相角 h）；色相角以 +a* 为 0°、逆时针为正，无彩色时 C=0 且 h=0°',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var lch = labToLch(rgbToLab(rgb));
        return ['sRGB HEX：' + toHex(rgb),
          'CIE LCh(ab)（D65）：',
          'L* = ' + fx(lch[0], 4),
          'C* = ' + fx(lch[1], 4),
          'h = ' + fx(lch[2], 2) + '°'].join('\n');
      }
    });

  add('palette-lch-to-hex', 'design', 'CIE LCh 转 HEX',
    '输入 L*,C*,h（D65；L 0~100，C 0~150，h 为任意角度并自动归一化到 0°~360°），转换为 sRGB HEX；超色域时裁剪并注明',
    '42.0092,32.8455,269.75', {
      '处理': function (s) {
        var v = splitArgs(s, ['L*', 'C*', 'h'], 3);
        inRange(v[0], 'L*', 0, 100);
        inRange(v[1], 'C*', 0, 150);
        var lch = [v[0], v[1], normDeg(v[2])];
        var res = labToHex(lchToLab(lch));
        return 'sRGB HEX：' + res.hex + (res.clipped ? '\n说明：LCh 超出 sRGB 色域，RGB 通道已裁剪到 0~255。' : '');
      }
    });

  add('palette-hex-to-oklab', 'design', 'HEX 转 OKLab',
    '输入 1 个 3/6 位 HEX 色值，按 Björn Ottosson 的 OKLab 公式（线性 sRGB → LMS → 立方根 → 线性组合）转换；数值为 D65 下近似感知均匀坐标',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var lab = rgbToOklab(rgb);
        return ['sRGB HEX：' + toHex(rgb),
          'OKLab：',
          'L = ' + fx(lab[0], 6),
          'a = ' + fx(lab[1], 6),
          'b = ' + fx(lab[2], 6)].join('\n');
      }
    });

  add('palette-oklab-to-hex', 'design', 'OKLab 转 HEX',
    '输入 L,a,b（L 0~1，a/b 为 -0.5~0.5），按 OKLab 逆变换转为 sRGB HEX；超出 sRGB 色域时裁剪通道并注明，不输出广色域颜色',
    '0.499314,-0.033043,-0.092967', {
      '处理': function (s) {
        var v = splitArgs(s, ['L', 'a', 'b'], 3);
        inRange(v[0], 'L', 0, 1);
        inRange(v[1], 'a', -0.5, 0.5);
        inRange(v[2], 'b', -0.5, 0.5);
        var res = linearRgbToHex(oklabToLinearRgb(v));
        return 'sRGB HEX：' + res.hex + (res.clipped ? '\n说明：OKLab 超出 sRGB 色域，RGB 通道已裁剪到 0~255。' : '');
      }
    });

  add('palette-hex-to-oklch', 'design', 'HEX 转 OKLCH',
    '输入 1 个 3/6 位 HEX 色值，先转 OKLab 再转极坐标 OKLCH（L、C、色相角 h）；h 以 +a 为 0°、逆时针为正，无彩色时 C=0 且 h=0°',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var lch = oklabToLch(rgbToOklab(rgb));
        return ['sRGB HEX：' + toHex(rgb),
          'OKLCH：',
          'L = ' + fx(lch[0], 6),
          'C = ' + fx(lch[1], 6),
          'h = ' + fx(lch[2], 2) + '°'].join('\n');
      }
    });

  add('palette-oklch-to-hex', 'design', 'OKLCH 转 HEX',
    '输入 L,C,h（L 0~1，C 0~0.5，h 为任意角度并归一化到 0°~360°），转换为 sRGB HEX；超色域时裁剪并注明，不保留 HDR 或广色域信息',
    '0.499314,0.098664,250.43', {
      '处理': function (s) {
        var v = splitArgs(s, ['L', 'C', 'h'], 3);
        inRange(v[0], 'L', 0, 1);
        inRange(v[1], 'C', 0, 0.5);
        var lch = [v[0], v[1], normDeg(v[2])];
        var res = linearRgbToHex(oklabToLinearRgb(oklchToOklab(lch)));
        return 'sRGB HEX：' + res.hex + (res.clipped ? '\n说明：OKLCH 超出 sRGB 色域，RGB 通道已裁剪到 0~255。' : '');
      }
    });

  add('palette-hex-to-ycbcr', 'design', 'HEX 转 YCbCr',
    '输入 1 个 3/6 位 HEX 色值，转换为 BT.601 全范围（full-range）YCbCr，Y/Cb/Cr 均为 0~255；不适用于 BT.709 或 limited-range 视频',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var ycc = rgbToYcbcr(rgb);
        return ['sRGB HEX：' + toHex(rgb),
          'YCbCr（BT.601 全范围，0~255）：',
          'Y = ' + fx(ycc[0], 4),
          'Cb = ' + fx(ycc[1], 4),
          'Cr = ' + fx(ycc[2], 4)].join('\n');
      }
    });

  add('palette-ycbcr-to-hex', 'design', 'YCbCr 转 HEX',
    '输入 Y,Cb,Cr（BT.601 全范围，各 0~255），转换为 sRGB HEX；RGB 超出 0~255 时裁剪并注明，不支持 limited-range 或 BT.709',
    '92.565,162.1055,98.3531', {
      '处理': function (s) {
        var v = splitArgs(s, ['Y', 'Cb', 'Cr'], 3);
        inRange(v[0], 'Y', 0, 255);
        inRange(v[1], 'Cb', 0, 255);
        inRange(v[2], 'Cr', 0, 255);
        var res = ycbcrToRgb(v[0], v[1], v[2]);
        return 'sRGB HEX：' + toHex(res.rgb) + (res.clipped ? '\n说明：YCbCr 转换后的 RGB 超出 0~255，通道已裁剪。' : '');
      }
    });

  add('palette-hex-to-hwb', 'design', 'HEX 转 HWB',
    '输入 1 个 3/6 位 HEX 色值，转换为 CSS HWB（色相角 H、白度 W%、黑度 B%）；H 与 HSL 相同，无彩色时 H=0°，W+B 不超过 100%',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var hwb = rgbToHwb(rgb);
        return ['sRGB HEX：' + toHex(rgb),
          'HWB（CSS Color 4）：',
          'H = ' + fx(hwb[0], 2) + '°',
          'W = ' + fx(hwb[1], 4) + '%',
          'B = ' + fx(hwb[2], 4) + '%'].join('\n');
      }
    });

  add('palette-hwb-to-hex', 'design', 'HWB 转 HEX',
    '输入 H,W,B（H 为角度，W/B 为 0~100，可带 % 号；W+B 可超过 100，此时按 CSS 规则变为灰色），转换为 sRGB HEX；不处理 alpha',
    '210,20%,40%', {
      '处理': function (s) {
        var text = textOf(s);
        if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔 H、W、B');
        var parts = text.split(',');
        if (parts.length !== 3) fail('需要 3 项（H、W、B），实际输入 ' + parts.length + ' 项');
        var h = parseNumToken(parts[0], 'H');
        var wToken = parts[1].trim().replace(/%$/, '');
        var bToken = parts[2].trim().replace(/%$/, '');
        var w = parseNumToken(wToken, 'W');
        var b = parseNumToken(bToken, 'B');
        if (!(w >= 0 && w <= 100)) fail('W 必须在 0~100 之间');
        if (!(b >= 0 && b <= 100)) fail('B 必须在 0~100 之间');
        var rgb = hwbToRgb(h, w, b);
        return 'sRGB HEX：' + toHex(rgb) + '\nHWB（归一化 H）：H=' + fx(normDeg(h), 2) + '° W=' + fx(w, 2) + '% B=' + fx(b, 2) + '%';
      }
    });

  add('palette-delta-e76', 'design', 'CIE76 色差 ΔE',
    '输入两个 HEX 颜色（英文逗号分隔），转换为 D65 Lab 后计算 CIE76 欧氏色差；计算快速但感知均匀性一般，不等同于 CIEDE2000',
    '#336699,#3366AA', {
      '处理': function (s) {
        var text = textOf(s);
        if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔两个 HEX 颜色');
        var parts = text.split(',');
        if (parts.length !== 2) fail('需要 2 个 HEX 颜色（英文逗号分隔），实际输入 ' + parts.length + ' 项');
        var a = parseHex(parts[0], '第一个颜色');
        var b = parseHex(parts[1], '第二个颜色');
        var d = deltaE76(rgbToLab(a), rgbToLab(b));
        return 'ΔE76 = ' + fx(d, 4) + '（' + toHex(a) + ' ↔ ' + toHex(b) + '，CIE76 欧氏色差）';
      }
    });

  add('palette-delta-e2000', 'design', 'CIEDE2000 色差 ΔE',
    '输入两个 HEX 颜色（英文逗号分隔），转换为 D65 Lab 后按 Sharma 标准公式计算 CIEDE2000 色差；kL=kC=kH=1，不计算透明度或印刷介质色差',
    '#336699,#3366AA', {
      '处理': function (s) {
        var text = textOf(s);
        if (/[，、；;]/.test(text)) fail('请使用英文逗号分隔两个 HEX 颜色');
        var parts = text.split(',');
        if (parts.length !== 2) fail('需要 2 个 HEX 颜色（英文逗号分隔），实际输入 ' + parts.length + ' 项');
        var a = parseHex(parts[0], '第一个颜色');
        var b = parseHex(parts[1], '第二个颜色');
        var d = deltaE2000(rgbToLab(a), rgbToLab(b));
        return 'ΔE2000 = ' + fx(d, 4) + '（' + toHex(a) + ' ↔ ' + toHex(b) + '，CIEDE2000 色差）';
      }
    });

  add('palette-hex-to-xyz-d50', 'design', 'HEX 转 D50 XYZ',
    '输入 1 个 3/6 位 HEX 色值，先转 D65 XYZ，再用 Bradford 色适应矩阵转换为 D50 XYZ（Y=100 标度，ICC PCS 常用）；不生成 ICC 配置文件',
    '#336699', {
      '处理': function (s) {
        var rgb = parseSingleHex(s, 'HEX 色值');
        var xyz = rgbToXyz(rgb);
        var m = [
          [1.0479298208405488, 0.022946793341019088, -0.05019222954313557],
          [0.029627815688159344, 0.990434484573249, -0.01707382502938514],
          [-0.009243058152591178, 0.015055144896577895, 0.7518742899580008]
        ];
        var d50 = m.map(function (row) {
          return (row[0] * xyz[0] + row[1] * xyz[1] + row[2] * xyz[2]) * 100;
        });
        return ['sRGB HEX：' + toHex(rgb),
          'CIE XYZ（D50，Bradford 色适应，Y=100）：',
          'X = ' + fx(d50[0], 4),
          'Y = ' + fx(d50[1], 4),
          'Z = ' + fx(d50[2], 4)].join('\n');
      }
    });

  /* ---------- 内置自测 ---------- */

  function selfTest() {
    var ids = Object.keys(collected);
    var passed = 0, failed = 0;
    function ok(cond, message) {
      if (cond) passed += 1;
      else { failed += 1; console.error('失败：' + message); }
    }
    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id].actions['处理'](input);
    }
    function throws(id, input, pattern, label) {
      try {
        run(id, input);
        failed += 1;
        console.error('失败：应报错但通过 → ' + id + ' / ' + label);
      } catch (err) {
        ok(err instanceof Error && pattern.test(err.message) && /[\u4e00-\u9fff]/.test(err.message), id + ' / ' + label + ' → ' + err.message);
      }
    }

    ok(ids.length === 40, '工具数量应为 40，实际 ' + ids.length);
    var names = new Set();
    ids.forEach(function (id) {
      var t = collected[id];
      ok(/^palette-[a-z0-9-]+$/.test(id), 'id 前缀/格式：' + id);
      ok(t.cat === 'design', id + ' 分类应为 design');
      ok(t.name && t.desc && t.sample, id + ' 缺少名称/说明/示例');
      ok(t.desc.length >= 12, id + ' 说明过短');
      ok(Object.keys(t.actions).length === 1 && typeof t.actions['处理'] === 'function', id + ' 应只有「处理」动作');
      ok(!names.has(t.name), '工具名称重复：' + t.name);
      names.add(t.name);
      var out;
      try { out = run(id, t.sample); } catch (err) { failed += 1; console.error('失败：示例报错 ' + id + ' → ' + err.message); return; }
      ok(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out), id + ' 示例输出异常：' + out);
      ['', '   ', '@@@', '1,,2'].forEach(function (bad) {
        try { run(id, bad); ok(false, id + ' 应对非法输入报错：' + JSON.stringify(bad)); }
        catch (err) { ok(err instanceof Error && /[\u4e00-\u9fff]/.test(err.message), id + ' 非法输入应报中文错误：' + err.message); }
      });
    });

    ok(run('palette-complementary', '#336699').indexOf('#996633') >= 0, '互补色应为 #996633');
    ok(run('palette-complementary', '#f00').indexOf('#00FFFF') >= 0, '互补色 3 位 HEX 展开');
    ok(Object.keys(run('palette-analogous', '#336699').match(/#[0-9A-F]{6}/g) || {}).length === 5, '邻近色应输出 5 个 HEX');
    ok(run('palette-triadic', '#FF0000').indexOf('#00FF00') >= 0 && run('palette-triadic', '#FF0000').indexOf('#0000FF') >= 0, '三角配色红绿蓝');
    ok(run('palette-split-complementary', '#FF0000').split(/\n/).length === 4, '分裂互补应 4 行');
    ok(run('palette-tetradic', '#FF0000').indexOf('#00FFFF') >= 0, '四角配色应含补色 #00FFFF');
    ok(run('palette-wheel', '#FF0000,4').indexOf('#00FFFF') >= 0, '四等分色轮应含 #00FFFF');
    ok(run('palette-seeded', 'mint,6') === run('palette-seeded', 'mint,6'), '同种子结果应可复现');
    ok(run('palette-seeded', 'mint,6') !== run('palette-seeded', 'lime,6'), '不同种子结果应不同');
    ok(run('palette-monochrome', '#336699,3').indexOf('12%') >= 0 && run('palette-monochrome', '#336699,3').indexOf('92%') >= 0, '单色明度端点');
    ok(run('palette-pastel', '#336699,4').match(/#[0-9A-F]{6}/g).length === 4, '粉彩 4 色');
    ok(run('palette-neutral-ramp', '#336699,5').match(/#[0-9A-F]{6}/g).length === 5, '中性灰阶 5 级');
    throws('palette-wheel', '#fff,2', /数量/, '数量过小');
    throws('palette-wheel', '#fff,13', /数量/, '数量过大');
    throws('palette-seeded', ',6', /种子/, '缺少种子');
    throws('palette-monochrome', '#fff,2', /阶数/, '阶数过小');
    throws('palette-analogous', '#ffff', /透明度|格式错误/, '4 位 HEX 拒绝');
    throws('palette-triadic', '#GGGGGG', /格式错误/, '非法 HEX');

    ok(run('palette-contrast-matrix', '#000,#FFF').indexOf('21.00:1') >= 0, '黑白对比度 21');
    ok(run('palette-text-pick', '#FFFFFF,#EEEEEE,#000000').indexOf('#000000') >= 0, '文字取色应选黑色');
    ok(run('palette-text-pick', '#000000,#FFFFFF').indexOf('AAA') >= 0, '黑底白字 AAA');
    var fix = run('palette-contrast-fix', '#6699CC,#FFFFFF,4.5');
    ok(/新对比度：\d/.test(fix) && /提亮|压暗/.test(fix), '对比度修复应输出调整结果');
    ok(run('palette-contrast-fix', '#000000,#FFFFFF,4.5').indexOf('无需调整') >= 0, '已达标不调整');
    throws('palette-contrast-fix', '#777777,#777777,7', /无法|目标/, '目标不可达');
    throws('palette-contrast-fix', '#000,#fff,22', /目标对比度/, '目标超出 21');
    ok(run('palette-diversity', '#000,#FFF').indexOf('100') >= 0, '黑白 Lab 色差 100');
    ok(run('palette-lightness-profile', '#000,#FFF').indexOf('均值：50%') >= 0, '黑白明度均值 50%');
    ok(run('palette-saturation-profile', '#808080,#808080').indexOf('均值：0%') >= 0, '灰色饱和度均值 0');
    var hist = run('palette-hue-histogram', '#FF0000,#00FF00,#0000FF,#808080');
    ok(hist.indexOf('0°-30° 红：1 个') >= 0 && hist.indexOf('无彩色：1 个') >= 0, '色相直方图分桶');
    var temp = run('palette-temperature', '#FF0000,#0000FF,#808080');
    ok(temp.indexOf('暖色（H<90° 或 H≥330°）：1 个') >= 0 && temp.indexOf('冷色（90°≤H<270°）：1 个') >= 0, '冷暖分类');
    var dedupe = run('palette-dedupe', '8\n#336699,#3366A0,#FF6600');
    ok(dedupe.indexOf('共 2 个聚类，合并 1 个近色') >= 0, '默认阈值聚类');
    ok(run('palette-dedupe', '8\n#336699,#3366A0,#FF6600,#F06000').indexOf('合并 2 个近色') >= 0, '阈值 8 两簇各合并一个');
    ok(run('palette-dedupe', '0\n#336699,#336699,#FF6600').indexOf('共 2 个聚类') >= 0, '阈值为 0 仅合并完全相同');
    throws('palette-dedupe', '31\n#000,#fff', /阈值/, '阈值超范围');
    var sorted = run('palette-sort', 'lightness\n#FFFFFF,#000000,#808080');
    ok(sorted.indexOf('1. #000000') >= 0 && sorted.indexOf('3. #FFFFFF') >= 0, '明度排序');
    var hueSorted = run('palette-sort', 'hue\n#FFFFFF,#0000FF,#FF0000');
    ok(hueSorted.indexOf('1. #FF0000') >= 0 && hueSorted.indexOf('3. #FFFFFF') >= 0, '色相排序无彩色最后');
    ok(run('palette-ramp-check', '#000,#444,#888,#CCC').indexOf('单调性：通过') >= 0, '递增色阶通过');
    ok(run('palette-ramp-check', '#000,#888,#444').indexOf('单调性：未通过') >= 0, '非单调色阶报告');
    ok(run('palette-ramp-check', '#000,#000,#FFF').indexOf('未通过') >= 0, '持平色阶不通过');
    var cvd = run('palette-cvd-simulate', 'deutan\n#FF0000,#00FF00,#0000FF');
    ok(cvd.indexOf('绿色盲 deutan') >= 0 && cvd.split('→').length === 4, 'CVD 模拟三色');
    throws('palette-cvd-simulate', 'unknown\n#000,#FFF', /模拟类型/, '未知模拟类型');
    ok(run('palette-weight-share', '#000:1,#FFF:1').indexOf('50%') >= 0, '等权重各 50%');
    ok(run('palette-weight-share', '#000:1,#000:3,#FFF:4').indexOf('前两名累计：100%') >= 0, '同色权重合并');
    throws('palette-weight-share', '#000:0,#FFF:1', /必须大于 0/, '零权重');
    throws('palette-weight-share', '#000,#FFF', /冒号/, '缺少冒号');

    ok(run('palette-hex-to-xyz', '#FFFFFF').indexOf('Y = 100') >= 0, '白色 Y=100');
    ok(run('palette-xyz-to-hex', '95.047,100,108.883').indexOf('#FFFFFF') >= 0, '白点 XYZ 转白');
    var clippedXyz = run('palette-xyz-to-hex', '150,0,0');
    ok(/^sRGB HEX：#/.test(clippedXyz) && clippedXyz.indexOf('裁剪') >= 0, 'XYZ 超色域裁剪提示');
    throws('palette-xyz-to-hex', '-1,0,0', /不能|之间|必须/, '负 XYZ');
    ok(run('palette-hex-to-lab', '#FFFFFF').indexOf('L* = 100') >= 0, '白色 Lab L=100');
    ok(run('palette-lab-to-hex', '100,0,0') === 'sRGB HEX：#FFFFFF', 'Lab 白转 HEX');
    var labClip = run('palette-lab-to-hex', '50,128,128');
    ok(labClip.indexOf('裁剪') >= 0, 'Lab 超色域提示');
    throws('palette-lab-to-hex', '101,0,0', /L\*/, 'Lab L 超界');
    ok(run('palette-hex-to-lch', '#808080').indexOf('C* = 0') >= 0, '灰色 C*=0');
    var lchBack = run('palette-lch-to-hex', '53.585,0,250');
    ok(lchBack.indexOf('#808080') >= 0 || lchBack.indexOf('#818181') >= 0, 'LCh 灰回转');
    ok(run('palette-hex-to-oklab', '#FFFFFF').indexOf('L = 1') >= 0, '白色 OKLab L=1');
    var okBack = run('palette-oklab-to-hex', '1,0,0');
    ok(okBack.indexOf('#FFFFFF') >= 0, 'OKLab 白转 HEX');
    ok(run('palette-oklab-to-hex', '0,0,0').indexOf('#000000') >= 0, 'OKLab 黑转 HEX');
    throws('palette-oklab-to-hex', '1.2,0,0', /L/, 'OKLab L 超界');
    ok(run('palette-hex-to-oklch', '#FFFFFF').indexOf('C = 0') >= 0, '白色 OKLCH C=0');
    ok(run('palette-oklch-to-hex', '1,0,120').indexOf('#FFFFFF') >= 0, 'OKLCH 白转 HEX');
    var ycc = run('palette-hex-to-ycbcr', '#FFFFFF');
    ok(ycc.indexOf('Y = 255') >= 0 && ycc.indexOf('Cb = 128') >= 0, '白色 YCbCr');
    ok(run('palette-ycbcr-to-hex', '255,128,128').indexOf('#FFFFFF') >= 0, 'YCbCr 白转 HEX');
    ok(run('palette-ycbcr-to-hex', '255,255,255').indexOf('裁剪') >= 0, 'YCbCr 超范围裁剪提示');
    throws('palette-ycbcr-to-hex', '256,128,128', /Y/, 'Y 超界');
    ok(run('palette-hex-to-hwb', '#FF0000').indexOf('W = 0%') >= 0 && run('palette-hex-to-hwb', '#FF0000').indexOf('B = 0%') >= 0, '纯红 HWB');
    var hwb = run('palette-hwb-to-hex', '210,20%,40%');
    ok(/^sRGB HEX：#[0-9A-F]{6}/.test(hwb), 'HWB 转 HEX');
    throws('palette-hwb-to-hex', '210,120%,40%', /W/, 'W 超界');
    ok(run('palette-delta-e76', '#000000,#FFFFFF').indexOf('ΔE76 = 100') >= 0, '黑白 ΔE76=100');
    ok(run('palette-delta-e76', '#123456,#123456').indexOf('ΔE76 = 0') >= 0, '同色 ΔE76=0');
    ok(run('palette-delta-e2000', '#123456,#123456').indexOf('ΔE2000 = 0') >= 0, '同色 ΔE2000=0');
    ok(run('palette-delta-e2000', '#000000,#FFFFFF').indexOf('ΔE2000 = 100') >= 0, '黑白 ΔE2000=100');
    ok(Math.abs(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-4, 'Sharma CIEDE2000 测试对 1');
    ok(Math.abs(deltaE2000([50, 3.1571, -77.2803], [50, 0, -82.7485]) - 2.8615) < 1e-4, 'Sharma CIEDE2000 测试对 2');
    ok(Math.abs(deltaE2000([50, 2.8361, -74.02], [50, 0, -82.7485]) - 3.4412) < 1e-4, 'Sharma CIEDE2000 测试对 3');
    ok(Math.abs(deltaE2000([60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387]) - 1.2644) < 1e-4, 'Sharma CIEDE2000 测试对 7');
    ok(Math.abs(deltaE2000([50, 2.5, 0], [50, 0, -2.5]) - 4.3065) < 1e-4, 'Sharma CIEDE2000 测试对 17');
    var roundtrips = [
      ['palette-xyz-to-hex', '11.8655,12.5059,31.9266'],
      ['palette-lab-to-hex', '42.0092,-0.1459,-32.8451'],
      ['palette-lch-to-hex', '42.0092,32.8455,269.75'],
      ['palette-oklab-to-hex', '0.499314,-0.033043,-0.092967'],
      ['palette-oklch-to-hex', '0.499314,0.098664,250.43'],
      ['palette-ycbcr-to-hex', '92.565,162.1055,98.3531'],
      ['palette-hwb-to-hex', '210,20%,40%']
    ];
    roundtrips.forEach(function (pair) {
      ok(run(pair[0], pair[1]).indexOf('#336699') >= 0, pair[0] + ' 示例应回到 #336699');
    });
    var d50 = run('palette-hex-to-xyz-d50', '#FFFFFF');
    ok(d50.indexOf('X = 96.429') >= 0 && d50.indexOf('Y = 100') >= 0, 'D65 白经 Bradford 到 D50（X≈96.43）');

    if (failed) {
      console.error('palette.js 自测失败：' + failed + ' 项未通过，通过 ' + passed + ' 项');
      process.exitCode = 1;
    } else {
      console.log('palette.js 自测通过：' + passed + ' 项断言，' + ids.length + ' 个工具。');
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
