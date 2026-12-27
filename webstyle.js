/* webstyle.js - CSS 与网页布局工具集（30 项，design 分类，id 前缀 css-）
 * 浏览器经典脚本，无外部依赖；不访问网络、不操作 DOM，只返回 CSS 或计算文本。
 * 通过 calc.js 体系的全局 add(id, cat, name, desc, sample, actions) 注册；Node 下自动收集供自测。
 * 参数用英文或中文逗号分隔，HEX 颜色支持 3/6 位并可省略 #；每个工具的 desc 写明单位与顺序。
 * 自测：node webstyle.js
 */
(function (root) {
  'use strict';

  var collected = {};
  var isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;

  function collect(id, cat, name, desc, sample, actions) {
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: String(sample), actions: actions };
  }

  var add = isMain || typeof root.add !== 'function' ? collect : root.add;

  /* ---------- 公共校验与格式化 ---------- */

  var NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  var HEX_PATTERN = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  var MAX_COLUMNS = 16;

  function fail(message) {
    throw new Error(message);
  }

  function numToken(token, label, spec) {
    if (!token) fail(label + '不能为空');
    if (!NUMBER_PATTERN.test(token)) fail(label + '不是有效数字：' + token);
    var value = Number(token);
    if (!isFinite(value)) fail(label + '超出可计算范围');
    if (spec.int && value !== Math.floor(value)) fail(label + '必须是整数');
    if (value < spec.min || value > spec.max) {
      fail(label + '需在 ' + spec.min + '~' + spec.max + (spec.unit || '') + ' 之间');
    }
    return value;
  }

  function parseHex(raw, label) {
    var token = String(raw == null ? '' : raw).trim();
    if (!HEX_PATTERN.test(token)) fail(label + '必须是 3 位或 6 位 HEX 颜色，如 #3366ff');
    var h = token.replace(/^#/, '').toLowerCase();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return {
      hex: '#' + h,
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    };
  }

  /* specs: [{ label, hex? } | { label, min, max, unit?, int? }] */
  function parse(input, specs) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    var parts = text.split(/[,，]/);
    var labels = specs.map(function (s) { return s.label; });
    if (parts.length !== specs.length) {
      fail('需要 ' + specs.length + ' 个参数（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (part, i) {
      var spec = specs[i], label = spec.label, token = part.trim();
      if (spec.hex) {
        if (!token) fail('第 ' + (i + 1) + ' 项（' + label + '）不能为空');
        return parseHex(token, label);
      }
      return numToken(token, '第 ' + (i + 1) + ' 项（' + label + '）', spec);
    });
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !isFinite(value)) fail('计算结果超出可计算范围');
    var d = digits == null ? 4 : digits;
    var n = Number(value.toFixed(d));
    return String(n === 0 ? 0 : n);
  }

  function len(value) {
    return value === 0 ? '0' : fmt(value) + 'px';
  }

  function rgba(color, opacityPercent) {
    return 'rgba(' + color.r + ', ' + color.g + ', ' + color.b + ', ' + fmt(opacityPercent / 100) + ')';
  }

  function ramp(min, max, minVw, maxVw, name) {
    if (!(max > min)) fail('最大' + name + '必须大于最小' + name);
    if (!(maxVw > minVw)) fail('最大视口宽度必须大于最小视口宽度');
    var slope = (max - min) / (maxVw - minVw);
    return { vw: slope * 100, fixed: min - slope * minVw };
  }

  /* clamp() 中间项：fixed + slope·vw，fixed 为 0 时省略，负值写成 vw - rem/px */
  function clampMiddle(vw, fixed, unit) {
    var s = fmt(vw) + 'vw';
    var b = Number(fixed.toFixed(4));
    if (b > 0) return fmt(b) + unit + ' + ' + s;
    if (b < 0) return s + ' - ' + fmt(-b) + unit;
    return s;
  }

  function ratioText(a, b) {
    if (Number.isInteger(a) && Number.isInteger(b)) {
      var x = a, y = b, t;
      while (y) { t = x % y; x = y; y = t; }
      if (x > 1) { a /= x; b /= x; }
    }
    return fmt(a) + ' / ' + fmt(b);
  }

  /* ---------- 1. 线性渐变 ---------- */
  add('css-linear-gradient', 'design', '线性渐变代码',
    '按「角度°, 起始色HEX, 结束色HEX」输入，生成 linear-gradient CSS', '135,#6366f1,#ec4899', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '角度', unit: '°', min: -360, max: 360 },
          { label: '起始色', hex: true },
          { label: '结束色', hex: true }
        ]);
        return 'background: linear-gradient(' + fmt(v[0]) + 'deg, ' + v[1].hex + ' 0%, ' + v[2].hex + ' 100%);';
      }
    });

  /* ---------- 2. 径向渐变 ---------- */
  add('css-radial-gradient', 'design', '径向渐变代码',
    '按「圆心X%, 圆心Y%, 内色HEX, 外色HEX」输入，生成圆形 radial-gradient CSS', '30,20,#ffffff,#3b82f6', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '圆心X', unit: '%', min: 0, max: 100 },
          { label: '圆心Y', unit: '%', min: 0, max: 100 },
          { label: '内色', hex: true },
          { label: '外色', hex: true }
        ]);
        return 'background: radial-gradient(circle at ' + fmt(v[0]) + '% ' + fmt(v[1]) + '%, ' + v[2].hex + ' 0%, ' + v[3].hex + ' 100%);';
      }
    });

  /* ---------- 3. 重复锥形渐变 ---------- */
  add('css-conic-gradient', 'design', '锥形条纹渐变代码',
    '按「起始角度°, 单段角度°(1~180), 颜色AHEX, 颜色BHEX」输入，生成 repeating-conic-gradient 条纹 CSS', '0,10,#1f2937,#e5e7eb', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '起始角度', unit: '°', min: -360, max: 360 },
          { label: '单段角度', unit: '°', min: 1, max: 180 },
          { label: '颜色A', hex: true },
          { label: '颜色B', hex: true }
        ]);
        var a = fmt(v[1]), b = fmt(v[1] * 2);
        return 'background: repeating-conic-gradient(from ' + fmt(v[0]) + 'deg, ' + v[2].hex + ' 0deg ' + a + 'deg, ' + v[3].hex + ' ' + a + 'deg ' + b + 'deg);';
      }
    });

  /* ---------- 4. 盒阴影 ---------- */
  add('css-box-shadow', 'design', '盒阴影代码',
    '按「水平偏移px, 垂直偏移px, 模糊px, 扩散px, 颜色HEX, 不透明度%, 内阴影(0或1)」输入，生成 box-shadow CSS', '0,8,24,0,#000000,25,0', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '水平偏移', unit: 'px', min: -1000, max: 1000 },
          { label: '垂直偏移', unit: 'px', min: -1000, max: 1000 },
          { label: '模糊半径', unit: 'px', min: 0, max: 1000 },
          { label: '扩散半径', unit: 'px', min: -1000, max: 1000 },
          { label: '颜色', hex: true },
          { label: '不透明度', unit: '%', min: 0, max: 100 },
          { label: '内阴影(0/1)', int: true, min: 0, max: 1 }
        ]);
        return 'box-shadow: ' + (v[6] === 1 ? 'inset ' : '') + len(v[0]) + ' ' + len(v[1]) + ' ' + len(v[2]) + ' ' + len(v[3]) + ' ' + rgba(v[4], v[5]) + ';';
      }
    });

  /* ---------- 5. 文字阴影 ---------- */
  add('css-text-shadow', 'design', '文字阴影代码',
    '按「水平偏移px, 垂直偏移px, 模糊px, 颜色HEX, 不透明度%」输入，生成 text-shadow CSS', '0,2,4,#000000,30', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '水平偏移', unit: 'px', min: -1000, max: 1000 },
          { label: '垂直偏移', unit: 'px', min: -1000, max: 1000 },
          { label: '模糊半径', unit: 'px', min: 0, max: 1000 },
          { label: '颜色', hex: true },
          { label: '不透明度', unit: '%', min: 0, max: 100 }
        ]);
        return 'text-shadow: ' + len(v[0]) + ' ' + len(v[1]) + ' ' + len(v[2]) + ' ' + rgba(v[3], v[4]) + ';';
      }
    });

  /* ---------- 6. 边框与圆角 ---------- */
  function borderCss(input, style) {
    var v = parse(input, [
      { label: '边框宽', unit: 'px', min: 0, max: 100 },
      { label: '颜色', hex: true },
      { label: '圆角', unit: 'px', min: 0, max: 10000 }
    ]);
    return 'border: ' + len(v[0]) + ' ' + style + ' ' + v[1].hex + ';\nborder-radius: ' + len(v[2]) + ';';
  }
  add('css-border', 'design', 'CSS边框代码',
    '按「边框宽px, 颜色HEX, 圆角px」输入，选择实线/虚线/点线生成边框与圆角 CSS', '1,#d1d5db,8', {
      '实线': function (s) { return borderCss(s, 'solid'); },
      '虚线': function (s) { return borderCss(s, 'dashed'); },
      '点线': function (s) { return borderCss(s, 'dotted'); }
    });

  /* ---------- 7. 渐变边框 ---------- */
  add('css-gradient-border', 'design', '渐变边框代码',
    '按「边框宽px, 角度°, 起始色HEX, 结束色HEX, 内底色HEX」输入，生成双层背景的渐变边框 CSS', '4,135,#6366f1,#ec4899,#ffffff', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '边框宽', unit: 'px', min: 1, max: 100 },
          { label: '角度', unit: '°', min: -360, max: 360 },
          { label: '起始色', hex: true },
          { label: '结束色', hex: true },
          { label: '内底色', hex: true }
        ]);
        return 'border: ' + len(v[0]) + ' solid transparent;\nbackground:\n  linear-gradient(' + v[4].hex + ', ' + v[4].hex + ') padding-box,\n  linear-gradient(' + fmt(v[1]) + 'deg, ' + v[2].hex + ', ' + v[3].hex + ') border-box;';
      }
    });

  /* ---------- 8. 纯 CSS 三角形 ---------- */
  function triangleCss(input, direction) {
    var v = parse(input, [
      { label: '边长', unit: 'px', min: 1, max: 10000 },
      { label: '颜色', hex: true }
    ]);
    var edges = {
      '向上': ['border-left', 'border-right', 'border-bottom'],
      '向下': ['border-left', 'border-right', 'border-top'],
      '向左': ['border-top', 'border-bottom', 'border-right'],
      '向右': ['border-top', 'border-bottom', 'border-left']
    }[direction];
    var size = len(v[0]), lines = ['width: 0;', 'height: 0;'];
    edges.forEach(function (edge, i) {
      lines.push(edge + ': ' + size + ' solid ' + (i === edges.length - 1 ? v[1].hex : 'transparent') + ';');
    });
    return lines.join('\n');
  }
  add('css-triangle', 'design', '纯CSS三角形',
    '按「边长px, 颜色HEX」输入，选择指向方向，用透明边框生成纯 CSS 三角形', '20,#3b82f6', {
      '向上': function (s) { return triangleCss(s, '向上'); },
      '向下': function (s) { return triangleCss(s, '向下'); },
      '向左': function (s) { return triangleCss(s, '向左'); },
      '向右': function (s) { return triangleCss(s, '向右'); }
    });

  /* ---------- 9. 自适应网格 ---------- */
  add('css-grid-auto', 'design', '自适应网格代码',
    '按「最小列宽px, 间距px」输入，生成 auto-fit + minmax 的自适应网格 CSS', '240,24', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '最小列宽', unit: 'px', min: 1, max: 5000 },
          { label: '间距', unit: 'px', min: 0, max: 1000 }
        ]);
        return 'display: grid;\ngrid-template-columns: repeat(auto-fit, minmax(min(100%, ' + len(v[0]) + '), 1fr));\ngap: ' + len(v[1]) + ';';
      }
    });

  /* ---------- 10. Flex 布局 ---------- */
  var FLEX_DECLS = {
    '居中': ['justify-content: center;', 'align-items: center;'],
    '两端对齐': ['justify-content: space-between;', 'align-items: center;'],
    '纵向居中': ['flex-direction: column;', 'justify-content: center;', 'align-items: center;'],
    '等分排列': ['justify-content: space-around;', 'align-items: center;']
  };
  function flexCss(input, label) {
    var v = parse(input, [{ label: '间距', unit: 'px', min: 0, max: 1000 }]);
    return ['display: flex;'].concat(FLEX_DECLS[label], ['gap: ' + len(v[0]) + ';']).join('\n');
  }
  add('css-flex-layout', 'design', 'Flex布局代码',
    '按「间距px」输入，选择居中/两端对齐/纵向居中/等分排列，生成 Flex 容器 CSS', '16', {
      '居中': function (s) { return flexCss(s, '居中'); },
      '两端对齐': function (s) { return flexCss(s, '两端对齐'); },
      '纵向居中': function (s) { return flexCss(s, '纵向居中'); },
      '等分排列': function (s) { return flexCss(s, '等分排列'); }
    });

  /* ---------- 11. 多列文本布局 ---------- */
  add('css-columns', 'design', '多列文本布局计算',
    '按「容器宽px, 理想列宽px, 列间距px」输入，计算可容纳列数（上限16）并生成 column-count 多列 CSS', '1200,240,24', {
      '计算并生成': function (s) {
        var v = parse(s, [
          { label: '容器宽', unit: 'px', min: 1, max: 100000 },
          { label: '理想列宽', unit: 'px', min: 1, max: 100000 },
          { label: '列间距', unit: 'px', min: 0, max: 10000 }
        ]);
        var w = v[0], ideal = v[1], gap = v[2];
        var cols = Math.floor((w + gap) / (ideal + gap));
        if (cols < 1) cols = 1;
        if (cols > MAX_COLUMNS) fail('列数超过上限 ' + MAX_COLUMNS + '，请增大理想列宽或减小容器宽度');
        var width = (w - (cols - 1) * gap) / cols;
        return '单列宽约：' + fmt(width) + 'px\ncolumn-count: ' + cols + ';\ncolumn-gap: ' + len(gap) + ';';
      }
    });

  /* ---------- 12. 圆形裁剪 ---------- */
  add('css-clip-circle', 'design', '圆形裁剪代码',
    '按「半径%, 圆心X%, 圆心Y%」输入，生成 circle() 的 clip-path CSS', '40,50,50', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '半径', unit: '%', min: 0, max: 100 },
          { label: '圆心X', unit: '%', min: 0, max: 100 },
          { label: '圆心Y', unit: '%', min: 0, max: 100 }
        ]);
        return 'clip-path: circle(' + fmt(v[0]) + '% at ' + fmt(v[1]) + '% ' + fmt(v[2]) + '%);';
      }
    });

  /* ---------- 13. 多边形裁剪 ---------- */
  add('css-clip-polygon', 'design', '正多边形裁剪代码',
    '按「边数(3~12整数), 旋转角度°」输入，生成外接于 50% 中心的正多边形 polygon() 裁剪 CSS', '6,0', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '边数', int: true, min: 3, max: 12 },
          { label: '旋转角度', unit: '°', min: -360, max: 360 }
        ]);
        var n = v[0], points = [];
        for (var i = 0; i < n; i++) {
          var rad = (-90 + v[1] + i * 360 / n) * Math.PI / 180;
          points.push(fmt(50 + 50 * Math.cos(rad), 2) + '% ' + fmt(50 + 50 * Math.sin(rad), 2) + '%');
        }
        return 'clip-path: polygon(' + points.join(', ') + ');';
      }
    });

  /* ---------- 14. 内凹矩形裁剪 ---------- */
  add('css-clip-inset', 'design', '内凹矩形裁剪代码',
    '按「上px, 右px, 下px, 左px, 圆角px(0为直角)」输入，生成 inset() 的 clip-path CSS', '12,24,12,24,8', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '上', unit: 'px', min: 0, max: 10000 },
          { label: '右', unit: 'px', min: 0, max: 10000 },
          { label: '下', unit: 'px', min: 0, max: 10000 },
          { label: '左', unit: 'px', min: 0, max: 10000 },
          { label: '圆角', unit: 'px', min: 0, max: 10000 }
        ]);
        return 'clip-path: inset(' + len(v[0]) + ' ' + len(v[1]) + ' ' + len(v[2]) + ' ' + len(v[3]) + (v[4] > 0 ? ' round ' + len(v[4]) : '') + ');';
      }
    });

  /* ---------- 15. 2D 变换 ---------- */
  add('css-transform', 'design', '2D变换代码',
    '按「平移Xpx, 平移Ypx, 旋转°, 缩放倍率(0.01~100), 倾斜X°(-89~89)」输入，生成 2D transform CSS', '12,-8,8,1.1,0', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '平移X', unit: 'px', min: -10000, max: 10000 },
          { label: '平移Y', unit: 'px', min: -10000, max: 10000 },
          { label: '旋转', unit: '°', min: -3600, max: 3600 },
          { label: '缩放倍率', min: 0.01, max: 100 },
          { label: '倾斜X', unit: '°', min: -89, max: 89 }
        ]);
        return 'transform: translate(' + len(v[0]) + ', ' + len(v[1]) + ') rotate(' + fmt(v[2]) + 'deg) scale(' + fmt(v[3]) + ') skewX(' + fmt(v[4]) + 'deg);';
      }
    });

  /* ---------- 16. 毛玻璃效果 ---------- */
  add('css-glass', 'design', '毛玻璃效果代码',
    '按「模糊px, 饱和度%, 背景色HEX, 背景不透明度%」输入，生成带 -webkit 前缀的毛玻璃 CSS', '16,160,#ffffff,20', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '模糊', unit: 'px', min: 0, max: 200 },
          { label: '饱和度', unit: '%', min: 0, max: 500 },
          { label: '背景色', hex: true },
          { label: '背景不透明度', unit: '%', min: 0, max: 100 }
        ]);
        var filter = 'blur(' + fmt(v[0]) + 'px) saturate(' + fmt(v[1]) + '%)';
        return 'background: ' + rgba(v[2], v[3]) + ';\n-webkit-backdrop-filter: ' + filter + ';\nbackdrop-filter: ' + filter + ';';
      }
    });

  /* ---------- 17. 滤镜链 ---------- */
  add('css-filter', 'design', 'CSS滤镜链代码',
    '按「亮度%, 对比度%, 饱和度%, 模糊px, 灰度%, 色相旋转°」输入，生成组合 filter CSS', '110,105,120,2,10,15', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '亮度', unit: '%', min: 0, max: 1000 },
          { label: '对比度', unit: '%', min: 0, max: 1000 },
          { label: '饱和度', unit: '%', min: 0, max: 1000 },
          { label: '模糊', unit: 'px', min: 0, max: 100 },
          { label: '灰度', unit: '%', min: 0, max: 100 },
          { label: '色相旋转', unit: '°', min: -360, max: 360 }
        ]);
        return 'filter: brightness(' + fmt(v[0]) + '%) contrast(' + fmt(v[1]) + '%) saturate(' + fmt(v[2]) + '%) blur(' + fmt(v[3]) + 'px) grayscale(' + fmt(v[4]) + '%) hue-rotate(' + fmt(v[5]) + 'deg);';
      }
    });

  /* ---------- 18. 流体字号 clamp ---------- */
  add('css-fluid-type', 'design', '流体字号clamp代码',
    '按「最小字号px, 最大字号px, 最小视口px, 最大视口px, 根字号px」输入，生成随视口线性缩放的 font-size clamp() CSS', '16,24,375,1440,16', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '最小字号', unit: 'px', min: 1, max: 500 },
          { label: '最大字号', unit: 'px', min: 1, max: 500 },
          { label: '最小视口', unit: 'px', min: 1, max: 100000 },
          { label: '最大视口', unit: 'px', min: 1, max: 100000 },
          { label: '根字号', unit: 'px', min: 1, max: 100 }
        ]);
        var r = ramp(v[0], v[1], v[2], v[3], '字号');
        var middle = clampMiddle(r.vw, r.fixed / v[4], 'rem');
        return 'font-size: clamp(' + fmt(v[0] / v[4]) + 'rem, ' + middle + ', ' + fmt(v[1] / v[4]) + 'rem);';
      }
    });

  /* ---------- 19. 流体间距 clamp ---------- */
  add('css-fluid-space', 'design', '流体间距clamp代码',
    '按「最小间距px, 最大间距px, 最小视口px, 最大视口px」输入，生成线性缩放的 padding clamp() CSS', '16,32,320,1280', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '最小间距', unit: 'px', min: 0, max: 10000 },
          { label: '最大间距', unit: 'px', min: 0, max: 10000 },
          { label: '最小视口', unit: 'px', min: 1, max: 100000 },
          { label: '最大视口', unit: 'px', min: 1, max: 100000 }
        ]);
        var r = ramp(v[0], v[1], v[2], v[3], '间距');
        var middle = clampMiddle(r.vw, r.fixed, 'px');
        return 'padding: clamp(' + fmt(v[0]) + 'px, ' + middle + ', ' + fmt(v[1]) + 'px);';
      }
    });

  /* ---------- 20. 响应式容器媒体查询 ---------- */
  add('css-media-container', 'design', '响应式容器媒体查询',
    '按「断点宽度px, 容器最大宽px, 内边距px」输入，生成移动优先的 .container 媒体查询 CSS', '768,1200,24', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '断点宽度', unit: 'px', min: 1, max: 100000 },
          { label: '容器最大宽', unit: 'px', min: 1, max: 100000 },
          { label: '内边距', unit: 'px', min: 0, max: 1000 }
        ]);
        return '@media (min-width: ' + fmt(v[0]) + 'px) {\n  .container {\n    box-sizing: border-box;\n    max-width: ' + fmt(v[1]) + 'px;\n    margin-inline: auto;\n    padding-inline: ' + len(v[2]) + ';\n  }\n}';
      }
    });

  /* ---------- 21. 宽高比适配尺寸 ---------- */
  function aspectFit(input, mode) {
    var v = parse(input, [
      { label: '容器宽', unit: 'px', min: 1, max: 100000 },
      { label: '容器高', unit: 'px', min: 1, max: 100000 },
      { label: '宽高比宽', min: 0.01, max: 100000 },
      { label: '宽高比高', min: 0.01, max: 100000 }
    ]);
    var w = v[0], h = v[1], rw = v[2], rh = v[3];
    var scale = mode === 'contain' ? Math.min(w / rw, h / rh) : Math.max(w / rw, h / rh);
    var cw = rw * scale, ch = rh * scale;
    var lines = ['aspect-ratio: ' + ratioText(rw, rh) + ';', '内容尺寸：' + fmt(cw) + ' × ' + fmt(ch) + ' px'];
    if (mode === 'contain') {
      lines.push('左右留白：' + fmt((w - cw) / 2) + ' px/侧，上下留白：' + fmt((h - ch) / 2) + ' px/侧');
    } else {
      lines.push('左右裁切：' + fmt((cw - w) / 2) + ' px/侧，上下裁切：' + fmt((ch - h) / 2) + ' px/侧');
    }
    return lines.join('\n');
  }
  add('css-aspect-fit', 'design', '宽高比适配尺寸计算',
    '按「容器宽px, 容器高px, 宽高比宽, 宽高比高」输入，计算 contain 留白或 cover 裁切后的内容尺寸并给出 aspect-ratio', '800,600,16,9', {
      '包含 contain': function (s) { return aspectFit(s, 'contain'); },
      '填充 cover': function (s) { return aspectFit(s, 'cover'); }
    });

  /* ---------- 22. 多行文本截断 ---------- */
  add('css-line-clamp', 'design', '多行文本截断代码',
    '按「行数(1~50整数), 字号px, 行高倍数(0.5~5)」输入，生成多行截断 CSS 并计算 max-height', '3,16,1.5', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '行数', int: true, min: 1, max: 50 },
          { label: '字号', unit: 'px', min: 1, max: 500 },
          { label: '行高倍数', min: 0.5, max: 5 }
        ]);
        var maxHeight = v[0] * v[1] * v[2];
        return 'display: -webkit-box;\n-webkit-box-orient: vertical;\n-webkit-line-clamp: ' + v[0] + ';\noverflow: hidden;\nfont-size: ' + len(v[1]) + ';\nline-height: ' + fmt(v[2]) + ';\nmax-height: ' + len(maxHeight) + ';';
      }
    });

  /* ---------- 23. 锚点滚动偏移 ---------- */
  add('css-anchor-offset', 'design', '锚点滚动偏移代码',
    '按「固定顶栏高度px, 额外间距px」输入，生成 scroll-padding-top 与 scroll-margin-top 的锚点偏移 CSS', '64,16', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '顶栏高度', unit: 'px', min: 0, max: 5000 },
          { label: '额外间距', unit: 'px', min: 0, max: 5000 }
        ]);
        var total = v[0] + v[1];
        if (total === 0) fail('顶栏高度与额外间距不能同时为 0');
        var offset = len(total);
        return 'html {\n  scroll-padding-top: ' + offset + ';\n}\n[id] {\n  scroll-margin-top: ' + offset + ';\n}';
      }
    });

  /* ---------- 24. 渐变遮罩淡出 ---------- */
  add('css-mask-fade', 'design', '渐变遮罩淡出代码',
    '按「方向角度°, 边缘淡出长度%(0~50)」输入，生成两端透明淡出的 mask-image CSS（含 -webkit 前缀）', '90,12', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '方向角度', unit: '°', min: -360, max: 360 },
          { label: '淡出长度', unit: '%', min: 0, max: 50 }
        ]);
        var gradient;
        if (v[1] === 0) {
          gradient = 'linear-gradient(' + fmt(v[0]) + 'deg, #000 0%, #000 100%)';
        } else {
          var f = fmt(v[1]), inner = fmt(100 - v[1]);
          gradient = 'linear-gradient(' + fmt(v[0]) + 'deg, transparent 0%, #000 ' + f + '%, #000 ' + inner + '%, transparent 100%)';
        }
        return '-webkit-mask-image: ' + gradient + ';\nmask-image: ' + gradient + ';';
      }
    });

  /* ---------- 25. 3D 倾斜卡片 ---------- */
  add('css-tilt-3d', 'design', '3D倾斜卡片变换代码',
    '按「绕X轴旋转°, 绕Y轴旋转°（均为 -89~89）, 透视距离px(100~10000)」输入，生成 3D 倾斜卡片 transform CSS', '8,-12,800', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '绕X轴旋转', unit: '°', min: -89, max: 89 },
          { label: '绕Y轴旋转', unit: '°', min: -89, max: 89 },
          { label: '透视距离', unit: 'px', min: 100, max: 10000 }
        ]);
        return 'transform: perspective(' + fmt(v[2]) + 'px) rotateX(' + fmt(v[0]) + 'deg) rotateY(' + fmt(v[1]) + 'deg);\ntransform-style: preserve-3d;';
      }
    });

  /* ---------- 26. 流式容器宽度 ---------- */
  add('css-fluid-width', 'design', '流式容器宽度clamp代码',
    '按「最小宽度px, 首选宽度vw(1~100), 最大宽度px」输入，生成 width 的 clamp() 流式容器 CSS', '320,80,1200', {
      '生成': function (s) {
        var v = parse(s, [
          { label: '最小宽度', unit: 'px', min: 1, max: 100000 },
          { label: '首选宽度', unit: 'vw', min: 1, max: 100 },
          { label: '最大宽度', unit: 'px', min: 1, max: 100000 }
        ]);
        if (v[2] < v[0]) fail('最大宽度不能小于最小宽度');
        return 'width: clamp(' + fmt(v[0]) + 'px, ' + fmt(v[1]) + 'vw, ' + fmt(v[2]) + 'px);';
      }
    });

  /* ---------- 27. Grid 跨列宽度 ---------- */
  add('css-grid-span', 'design', 'Grid跨列宽度计算',
    '按「容器宽px, 列数(1~24整数), 列间距px, 目标宽px」输入，计算最接近目标宽的跨列数并生成 grid-column 与实际宽度', '1200,12,24,500', {
      '计算': function (s) {
        var v = parse(s, [
          { label: '容器宽', unit: 'px', min: 1, max: 100000 },
          { label: '列数', int: true, min: 1, max: 24 },
          { label: '列间距', unit: 'px', min: 0, max: 10000 },
          { label: '目标宽', unit: 'px', min: 1, max: 100000 }
        ]);
        var w = v[0], n = v[1], gap = v[2], target = v[3];
        if ((n - 1) * gap >= w) fail('列间距过大，容器宽度不足以容纳 ' + n + ' 列');
        var unit = (w + gap) / n;
        var span = Math.max(1, Math.min(n, Math.round((target + gap) / unit)));
        var width = span * unit - gap;
        return 'grid-column: span ' + span + ';\n实际宽度：' + fmt(width) + 'px（' + n + ' 列，列间距 ' + fmt(gap) + 'px）';
      }
    });

  /* ---------- 28. Grid fr 权重列宽 ---------- */
  add('css-fr-columns', 'design', 'Grid fr权重列宽计算',
    '按「容器宽px, 列间距px, fr权重（空格分隔，最多12项，每项0.01~1000）」输入，计算各列宽度并生成 grid-template-columns', '1200,24,2 1 1', {
      '计算': function (s) {
        var text = String(s == null ? '' : s).trim();
        if (!text) fail('输入不能为空');
        var parts = text.split(/[,，]/);
        if (parts.length !== 3) fail('需要 3 段参数（容器宽px, 列间距px, fr 权重），实际输入 ' + parts.length + ' 段');
        var w = numToken(parts[0].trim(), '第 1 项（容器宽）', { unit: 'px', min: 1, max: 100000 });
        var gap = numToken(parts[1].trim(), '第 2 项（列间距）', { unit: 'px', min: 0, max: 10000 });
        var weightText = parts[2].trim();
        if (!weightText) fail('第 3 项（fr 权重）不能为空');
        var tokens = weightText.split(/\s+/);
        if (tokens.length > 12) fail('fr 权重最多 12 项，实际输入 ' + tokens.length + ' 项');
        var weights = tokens.map(function (token, i) {
          return numToken(token, '第 3 项第 ' + (i + 1) + ' 个 fr 权重', { min: 0.01, max: 1000 });
        });
        if ((weights.length - 1) * gap >= w) fail('列间距过大，容器宽度不足以容纳 ' + weights.length + ' 列');
        var avail = w - (weights.length - 1) * gap;
        var total = weights.reduce(function (a, b) { return a + b; }, 0);
        var widths = weights.map(function (fr) { return fmt(avail * fr / total) + 'px'; });
        var template = weights.map(function (fr) { return fmt(fr) + 'fr'; }).join(' ');
        return 'grid-template-columns: ' + template + ';\n列宽：' + widths.join(' / ');
      }
    });

  /* ---------- 29. 视口剩余高度 ---------- */
  add('css-viewport-height', 'design', '视口剩余高度计算',
    '按「视口高px, 顶栏高px, 底栏高px, 额外间距px」输入，计算主内容可用高度并生成带 vh/dvh 回退的 min-height CSS', '900,64,56,24', {
      '计算': function (s) {
        var v = parse(s, [
          { label: '视口高', unit: 'px', min: 1, max: 100000 },
          { label: '顶栏高', unit: 'px', min: 0, max: 100000 },
          { label: '底栏高', unit: 'px', min: 0, max: 100000 },
          { label: '额外间距', unit: 'px', min: 0, max: 10000 }
        ]);
        var reserved = v[1] + v[2] + v[3];
        if (reserved >= v[0]) fail('顶栏、底栏与间距之和必须小于视口高度');
        var lines = ['可用高度：' + fmt(v[0] - reserved) + 'px'];
        if (reserved === 0) {
          lines.push('min-height: 100vh;', 'min-height: 100dvh;');
        } else {
          var r = len(reserved);
          lines.push('min-height: calc(100vh - ' + r + ');', 'min-height: calc(100dvh - ' + r + ');');
        }
        return lines.join('\n');
      }
    });

  /* ---------- 30. 视口断点命中 ---------- */
  add('css-breakpoint-hit', 'design', '视口断点命中查询',
    '按「当前视口宽px, 断点列表（空格分隔、严格递增、最多12个）」输入，判断移动优先样式命中的断点与生效区间', '1100,640 768 1024 1280', {
      '查询': function (s) {
        var text = String(s == null ? '' : s).trim();
        if (!text) fail('输入不能为空');
        var parts = text.split(/[,，]/);
        if (parts.length !== 2) fail('需要 2 段参数（当前视口宽px, 断点列表），实际输入 ' + parts.length + ' 段');
        var viewport = numToken(parts[0].trim(), '第 1 项（当前视口宽）', { unit: 'px', min: 1, max: 100000 });
        var listText = parts[1].trim();
        if (!listText) fail('第 2 项（断点列表）不能为空');
        var tokens = listText.split(/\s+/);
        if (tokens.length > 12) fail('断点最多 12 个，实际输入 ' + tokens.length + ' 个');
        var points = tokens.map(function (token, i) {
          return numToken(token, '第 2 项第 ' + (i + 1) + ' 个断点', { unit: 'px', min: 1, max: 100000 });
        });
        for (var i = 1; i < points.length; i++) {
          if (points[i] <= points[i - 1]) fail('断点列表必须严格递增，第 ' + (i + 1) + ' 个断点未大于前一个');
        }
        var active = -1;
        for (var j = 0; j < points.length; j++) {
          if (points[j] <= viewport) active = j;
        }
        if (active < 0) return '命中断点：基础样式\n生效区间：(-∞, ' + fmt(points[0]) + 'px)';
        var next = active + 1 < points.length ? points[active + 1] : null;
        var range = '[' + fmt(points[active]) + 'px, ' + (next === null ? '+∞' : fmt(next) + 'px') + ')';
        var bp = fmt(points[active]);
        return '命中断点：' + bp + 'px\n生效区间：' + range + '\n@media (min-width: ' + bp + 'px) { ... }';
      }
    });

  /* ---------- Node 自测（node webstyle.js） ---------- */

  function selfTest() {
    var passed = 0, failed = 0;

    function check(ok, message) {
      if (ok) { passed += 1; return; }
      failed += 1;
      console.error('失败：' + message);
    }

    function run(id, action, input) {
      var tool = collected[id];
      if (!tool) throw new Error('未注册工具：' + id);
      if (typeof tool.actions[action] !== 'function') throw new Error('未注册动作：' + id + ' / ' + action);
      return tool.actions[action](input);
    }

    function expect(id, action, input, expected) {
      try {
        var actual = run(id, action, input);
        check(actual === expected, id + ' / ' + action + '("' + input + '")：期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual));
      } catch (error) {
        check(false, id + ' / ' + action + '("' + input + '")：意外抛错 ' + (error && error.message));
      }
    }

    function expectThrow(id, action, input, pattern) {
      try {
        run(id, action, input);
        check(false, id + ' / ' + action + '("' + input + '")：应当抛错但没有');
      } catch (error) {
        check(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message)),
          id + ' / ' + action + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
      }
    }

    /* 注册表：数量、分类、编号、动作，以及所有示例都能产出干净文本 */
    var ids = Object.keys(collected);
    check(ids.length === 30, '应注册 30 个工具，实际 ' + ids.length);
    ids.forEach(function (id) {
      var tool = collected[id];
      check(tool.cat === 'design', id + ' 分类应为 design，实际 ' + tool.cat);
      check(/^css-/.test(id), id + ' 编号应以 css- 开头');
      check(Object.keys(tool.actions).length > 0, id + ' 没有动作');
      Object.keys(tool.actions).forEach(function (action) {
        try {
          var out = run(id, action, tool.sample);
          check(typeof out === 'string' && out.length > 0 && !/NaN|Infinity|undefined/.test(out), id + ' / ' + action + ' 示例输出异常：' + out);
        } catch (error) {
          check(false, id + ' / ' + action + ' 示例执行失败：' + (error && error.message));
        }
      });
    });

    /* 渐变 */
    expect('css-linear-gradient', '生成', '135,#6366f1,#ec4899', 'background: linear-gradient(135deg, #6366f1 0%, #ec4899 100%);');
    expect('css-linear-gradient', '生成', '0,#fff,#000', 'background: linear-gradient(0deg, #ffffff 0%, #000000 100%);');
    expect('css-linear-gradient', '生成', '90，#abc，#123456', 'background: linear-gradient(90deg, #aabbcc 0%, #123456 100%);');
    expectThrow('css-linear-gradient', '生成', '135,#6366f1', /需要 3 个参数/);
    expectThrow('css-linear-gradient', '生成', '400,#fff,#000', /角度.*需在 -360~360° 之间/);
    expectThrow('css-linear-gradient', '生成', '0,#12,#000', /HEX 颜色/);
    expectThrow('css-linear-gradient', '生成', 'abc,#fff,#000', /不是有效数字/);
    expectThrow('css-linear-gradient', '生成', '   ', /不能为空/);

    expect('css-radial-gradient', '生成', '30,20,#ffffff,#3b82f6', 'background: radial-gradient(circle at 30% 20%, #ffffff 0%, #3b82f6 100%);');
    expect('css-radial-gradient', '生成', '0,100,#fff,#000', 'background: radial-gradient(circle at 0% 100%, #ffffff 0%, #000000 100%);');
    expectThrow('css-radial-gradient', '生成', '101,50,#fff,#000', /圆心X.*需在 0~100% 之间/);
    expectThrow('css-radial-gradient', '生成', '50,-1,#fff,#000', /圆心Y.*需在 0~100% 之间/);
    expectThrow('css-radial-gradient', '生成', '50,50,#ffff,#000', /HEX 颜色/);
    expectThrow('css-radial-gradient', '生成', '50,50,#fff', /需要 4 个参数/);

    expect('css-conic-gradient', '生成', '0,10,#1f2937,#e5e7eb', 'background: repeating-conic-gradient(from 0deg, #1f2937 0deg 10deg, #e5e7eb 10deg 20deg);');
    expect('css-conic-gradient', '生成', '30,15.5,#000,#fff', 'background: repeating-conic-gradient(from 30deg, #000000 0deg 15.5deg, #ffffff 15.5deg 31deg);');
    expectThrow('css-conic-gradient', '生成', '361,10,#000,#fff', /起始角度.*需在 -360~360° 之间/);
    expectThrow('css-conic-gradient', '生成', '0,0,#000,#fff', /单段角度.*需在 1~180° 之间/);
    expectThrow('css-conic-gradient', '生成', '0,181,#000,#fff', /单段角度.*需在 1~180° 之间/);
    expectThrow('css-conic-gradient', '生成', '0,10,#000', /需要 4 个参数/);

    /* 阴影、边框、三角形 */
    expect('css-box-shadow', '生成', '0,8,24,0,#000000,25,0', 'box-shadow: 0 8px 24px 0 rgba(0, 0, 0, 0.25);');
    expect('css-box-shadow', '生成', '-4,6,12,2,#fff,50,1', 'box-shadow: inset -4px 6px 12px 2px rgba(255, 255, 255, 0.5);');
    expect('css-box-shadow', '生成', '1,1,0,0,#000,0,0', 'box-shadow: 1px 1px 0 0 rgba(0, 0, 0, 0);');
    expectThrow('css-box-shadow', '生成', '0,8,24,0,#000000,25,2', /内阴影.*需在 0~1 之间/);
    expectThrow('css-box-shadow', '生成', '0,8,24,0,#000000,25,0.5', /必须是整数/);
    expectThrow('css-box-shadow', '生成', '0,8,24,0,#000000,101,0', /不透明度.*需在 0~100% 之间/);
    expectThrow('css-box-shadow', '生成', '0,-1001,24,0,#000000,25,0', /垂直偏移.*需在 -1000~1000px 之间/);
    expectThrow('css-box-shadow', '生成', '0,8,-1,0,#000000,25,0', /模糊半径.*需在 0~1000px 之间/);
    expectThrow('css-box-shadow', '生成', '0,8,24,0,#ggg,25,0', /HEX 颜色/);
    expectThrow('css-box-shadow', '生成', '0,8,24,0,#000000,25', /需要 7 个参数/);

    expect('css-text-shadow', '生成', '0,2,4,#000000,30', 'text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);');
    expect('css-text-shadow', '生成', '-1,-2,0,#fff,100', 'text-shadow: -1px -2px 0 rgba(255, 255, 255, 1);');
    expectThrow('css-text-shadow', '生成', '0,2,4,#000000,101', /不透明度.*需在 0~100% 之间/);
    expectThrow('css-text-shadow', '生成', '0,2,-1,#000000,30', /模糊半径.*需在 0~1000px 之间/);
    expectThrow('css-text-shadow', '生成', '1001,2,4,#000000,30', /水平偏移.*需在 -1000~1000px 之间/);
    expectThrow('css-text-shadow', '生成', '0,2,4,#12345,30', /HEX 颜色/);
    expectThrow('css-text-shadow', '生成', '0,2,4,#000000', /需要 5 个参数/);

    expect('css-border', '实线', '1,#d1d5db,8', 'border: 1px solid #d1d5db;\nborder-radius: 8px;');
    expect('css-border', '虚线', '2,#000,0', 'border: 2px dashed #000000;\nborder-radius: 0;');
    expect('css-border', '点线', '0.5,#fff,4.5', 'border: 0.5px dotted #ffffff;\nborder-radius: 4.5px;');
    expectThrow('css-border', '实线', '-1,#000,8', /边框宽.*需在 0~100px 之间/);
    expectThrow('css-border', '实线', '101,#000,8', /边框宽.*需在 0~100px 之间/);
    expectThrow('css-border', '实线', '1,#000,10001', /圆角.*需在 0~10000px 之间/);
    expectThrow('css-border', '实线', '1,#0000,8', /HEX 颜色/);
    expectThrow('css-border', '实线', '1,#000', /需要 3 个参数/);

    expect('css-gradient-border', '生成', '4,135,#6366f1,#ec4899,#ffffff',
      'border: 4px solid transparent;\nbackground:\n  linear-gradient(#ffffff, #ffffff) padding-box,\n  linear-gradient(135deg, #6366f1, #ec4899) border-box;');
    expect('css-gradient-border', '生成', '1,0,#000,#fff,#eee',
      'border: 1px solid transparent;\nbackground:\n  linear-gradient(#eeeeee, #eeeeee) padding-box,\n  linear-gradient(0deg, #000000, #ffffff) border-box;');
    expectThrow('css-gradient-border', '生成', '0,135,#6366f1,#ec4899,#ffffff', /边框宽.*需在 1~100px 之间/);
    expectThrow('css-gradient-border', '生成', '4,361,#6366f1,#ec4899,#ffffff', /角度.*需在 -360~360° 之间/);
    expectThrow('css-gradient-border', '生成', '4,135,#6366f1,not,#ffffff', /HEX 颜色/);
    expectThrow('css-gradient-border', '生成', '4,135,#6366f1,#ec4899', /需要 5 个参数/);

    expect('css-triangle', '向上', '20,#3b82f6', 'width: 0;\nheight: 0;\nborder-left: 20px solid transparent;\nborder-right: 20px solid transparent;\nborder-bottom: 20px solid #3b82f6;');
    expect('css-triangle', '向下', '20,#3b82f6', 'width: 0;\nheight: 0;\nborder-left: 20px solid transparent;\nborder-right: 20px solid transparent;\nborder-top: 20px solid #3b82f6;');
    expect('css-triangle', '向左', '10,#fff', 'width: 0;\nheight: 0;\nborder-top: 10px solid transparent;\nborder-bottom: 10px solid transparent;\nborder-right: 10px solid #ffffff;');
    expect('css-triangle', '向右', '10,#fff', 'width: 0;\nheight: 0;\nborder-top: 10px solid transparent;\nborder-bottom: 10px solid transparent;\nborder-left: 10px solid #ffffff;');
    expectThrow('css-triangle', '向上', '0,#3b82f6', /边长.*需在 1~10000px 之间/);
    expectThrow('css-triangle', '向上', '10001,#3b82f6', /边长.*需在 1~10000px 之间/);
    expectThrow('css-triangle', '向上', '20,red', /HEX 颜色/);
    expectThrow('css-triangle', '向上', '20,#3b82f6,1', /需要 2 个参数/);

    /* 网格、Flex、多列 */
    expect('css-grid-auto', '生成', '240,24', 'display: grid;\ngrid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));\ngap: 24px;');
    expect('css-grid-auto', '生成', '180.5,0', 'display: grid;\ngrid-template-columns: repeat(auto-fit, minmax(min(100%, 180.5px), 1fr));\ngap: 0;');
    expectThrow('css-grid-auto', '生成', '0,24', /最小列宽.*需在 1~5000px 之间/);
    expectThrow('css-grid-auto', '生成', '240,-1', /间距.*需在 0~1000px 之间/);
    expectThrow('css-grid-auto', '生成', '240', /需要 2 个参数/);

    expect('css-flex-layout', '居中', '16', 'display: flex;\njustify-content: center;\nalign-items: center;\ngap: 16px;');
    expect('css-flex-layout', '两端对齐', '16', 'display: flex;\njustify-content: space-between;\nalign-items: center;\ngap: 16px;');
    expect('css-flex-layout', '纵向居中', '16', 'display: flex;\nflex-direction: column;\njustify-content: center;\nalign-items: center;\ngap: 16px;');
    expect('css-flex-layout', '等分排列', '16', 'display: flex;\njustify-content: space-around;\nalign-items: center;\ngap: 16px;');
    expect('css-flex-layout', '居中', '0', 'display: flex;\njustify-content: center;\nalign-items: center;\ngap: 0;');
    expectThrow('css-flex-layout', '居中', '-1', /间距.*需在 0~1000px 之间/);
    expectThrow('css-flex-layout', '居中', 'auto', /不是有效数字/);
    expectThrow('css-flex-layout', '居中', '16,8', /需要 1 个参数/);

    expect('css-columns', '计算并生成', '1200,240,24', '单列宽约：282px\ncolumn-count: 4;\ncolumn-gap: 24px;');
    expect('css-columns', '计算并生成', '500,240,20', '单列宽约：240px\ncolumn-count: 2;\ncolumn-gap: 20px;');
    expect('css-columns', '计算并生成', '200,240,24', '单列宽约：200px\ncolumn-count: 1;\ncolumn-gap: 24px;');
    expect('css-columns', '计算并生成', '600,200,0', '单列宽约：200px\ncolumn-count: 3;\ncolumn-gap: 0;');
    expectThrow('css-columns', '计算并生成', '0,240,24', /容器宽.*需在 1~100000px 之间/);
    expectThrow('css-columns', '计算并生成', '1200,0,24', /理想列宽.*需在 1~100000px 之间/);
    expectThrow('css-columns', '计算并生成', '1200,240,-1', /列间距.*需在 0~10000px 之间/);
    expectThrow('css-columns', '计算并生成', '5000,200,20', /列数超过上限 16/);
    expectThrow('css-columns', '计算并生成', '1200,240', /需要 3 个参数/);

    /* 裁剪与变换 */
    expect('css-clip-circle', '生成', '40,50,50', 'clip-path: circle(40% at 50% 50%);');
    expect('css-clip-circle', '生成', '100,0,100', 'clip-path: circle(100% at 0% 100%);');
    expectThrow('css-clip-circle', '生成', '101,50,50', /半径.*需在 0~100% 之间/);
    expectThrow('css-clip-circle', '生成', '40,-1,50', /圆心X.*需在 0~100% 之间/);
    expectThrow('css-clip-circle', '生成', '40,50', /需要 3 个参数/);

    expect('css-clip-polygon', '生成', '6,0', 'clip-path: polygon(50% 0%, 93.3% 25%, 93.3% 75%, 50% 100%, 6.7% 75%, 6.7% 25%);');
    expect('css-clip-polygon', '生成', '4,0', 'clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);');
    expect('css-clip-polygon', '生成', '3,180', 'clip-path: polygon(50% 100%, 6.7% 25%, 93.3% 25%);');
    expectThrow('css-clip-polygon', '生成', '2,0', /边数.*需在 3~12 之间/);
    expectThrow('css-clip-polygon', '生成', '13,0', /边数.*需在 3~12 之间/);
    expectThrow('css-clip-polygon', '生成', '4.5,0', /必须是整数/);
    expectThrow('css-clip-polygon', '生成', '6,361', /旋转角度.*需在 -360~360° 之间/);
    expectThrow('css-clip-polygon', '生成', '6', /需要 2 个参数/);

    expect('css-clip-inset', '生成', '12,24,12,24,8', 'clip-path: inset(12px 24px 12px 24px round 8px);');
    expect('css-clip-inset', '生成', '0,10,0,10,0', 'clip-path: inset(0 10px 0 10px);');
    expect('css-clip-inset', '生成', '1.5,2,3,4,5.5', 'clip-path: inset(1.5px 2px 3px 4px round 5.5px);');
    expectThrow('css-clip-inset', '生成', '-1,0,0,0,0', /需在 0~10000px 之间/);
    expectThrow('css-clip-inset', '生成', '0,0,0,0,10001', /圆角.*需在 0~10000px 之间/);
    expectThrow('css-clip-inset', '生成', '1,2,3,4', /需要 5 个参数/);

    expect('css-transform', '生成', '12,-8,8,1.1,0', 'transform: translate(12px, -8px) rotate(8deg) scale(1.1) skewX(0deg);');
    expect('css-transform', '生成', '0,0,0,1,0', 'transform: translate(0, 0) rotate(0deg) scale(1) skewX(0deg);');
    expect('css-transform', '生成', '-10.5,20,45,0.5,-10', 'transform: translate(-10.5px, 20px) rotate(45deg) scale(0.5) skewX(-10deg);');
    expectThrow('css-transform', '生成', '0,0,0,0,0', /缩放倍率.*需在 0.01~100 之间/);
    expectThrow('css-transform', '生成', '0,0,0,101,0', /缩放倍率.*需在 0.01~100 之间/);
    expectThrow('css-transform', '生成', '0,0,0,1,90', /倾斜X.*需在 -89~89° 之间/);
    expectThrow('css-transform', '生成', '10001,0,0,1,0', /平移X.*需在 -10000~10000px 之间/);
    expectThrow('css-transform', '生成', '0,0,0,1', /需要 5 个参数/);

    expect('css-tilt-3d', '生成', '8,-12,800', 'transform: perspective(800px) rotateX(8deg) rotateY(-12deg);\ntransform-style: preserve-3d;');
    expect('css-tilt-3d', '生成', '0,0,1000', 'transform: perspective(1000px) rotateX(0deg) rotateY(0deg);\ntransform-style: preserve-3d;');
    expect('css-tilt-3d', '生成', '-89,89,100', 'transform: perspective(100px) rotateX(-89deg) rotateY(89deg);\ntransform-style: preserve-3d;');
    expectThrow('css-tilt-3d', '生成', '90,0,800', /绕X轴旋转.*需在 -89~89° 之间/);
    expectThrow('css-tilt-3d', '生成', '0,0,99', /透视距离.*需在 100~10000px 之间/);
    expectThrow('css-tilt-3d', '生成', '0,0,10001', /透视距离.*需在 100~10000px 之间/);
    expectThrow('css-tilt-3d', '生成', '0,0', /需要 3 个参数/);

    /* 视觉效果 */
    expect('css-glass', '生成', '16,160,#ffffff,20', 'background: rgba(255, 255, 255, 0.2);\n-webkit-backdrop-filter: blur(16px) saturate(160%);\nbackdrop-filter: blur(16px) saturate(160%);');
    expect('css-glass', '生成', '0,0,#000000,0', 'background: rgba(0, 0, 0, 0);\n-webkit-backdrop-filter: blur(0px) saturate(0%);\nbackdrop-filter: blur(0px) saturate(0%);');
    expect('css-glass', '生成', '10,120,#fff,33.33', 'background: rgba(255, 255, 255, 0.3333);\n-webkit-backdrop-filter: blur(10px) saturate(120%);\nbackdrop-filter: blur(10px) saturate(120%);');
    expectThrow('css-glass', '生成', '-1,160,#ffffff,20', /模糊.*需在 0~200px 之间/);
    expectThrow('css-glass', '生成', '16,501,#ffffff,20', /饱和度.*需在 0~500% 之间/);
    expectThrow('css-glass', '生成', '16,160,#ffffff,101', /背景不透明度.*需在 0~100% 之间/);
    expectThrow('css-glass', '生成', '16,160,#ffff,20', /HEX 颜色/);
    expectThrow('css-glass', '生成', '16,160,#ffffff', /需要 4 个参数/);

    expect('css-filter', '生成', '110,105,120,2,10,15', 'filter: brightness(110%) contrast(105%) saturate(120%) blur(2px) grayscale(10%) hue-rotate(15deg);');
    expect('css-filter', '生成', '100,100,100,0,0,0', 'filter: brightness(100%) contrast(100%) saturate(100%) blur(0px) grayscale(0%) hue-rotate(0deg);');
    expect('css-filter', '生成', '0,1000,1000,100,100,-360', 'filter: brightness(0%) contrast(1000%) saturate(1000%) blur(100px) grayscale(100%) hue-rotate(-360deg);');
    expectThrow('css-filter', '生成', '1001,100,100,0,0,0', /亮度.*需在 0~1000% 之间/);
    expectThrow('css-filter', '生成', '100,100,100,101,0,0', /模糊.*需在 0~100px 之间/);
    expectThrow('css-filter', '生成', '100,100,100,0,101,0', /灰度.*需在 0~100% 之间/);
    expectThrow('css-filter', '生成', '100,100,100,0,0,361', /色相旋转.*需在 -360~360° 之间/);
    expectThrow('css-filter', '生成', '100,100,100,0,0', /需要 6 个参数/);

    expect('css-mask-fade', '生成', '90,12', '-webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 12%, #000 88%, transparent 100%);\nmask-image: linear-gradient(90deg, transparent 0%, #000 12%, #000 88%, transparent 100%);');
    expect('css-mask-fade', '生成', '180,0', '-webkit-mask-image: linear-gradient(180deg, #000 0%, #000 100%);\nmask-image: linear-gradient(180deg, #000 0%, #000 100%);');
    expect('css-mask-fade', '生成', '45,50', '-webkit-mask-image: linear-gradient(45deg, transparent 0%, #000 50%, #000 50%, transparent 100%);\nmask-image: linear-gradient(45deg, transparent 0%, #000 50%, #000 50%, transparent 100%);');
    expect('css-mask-fade', '生成', '90,12.5', '-webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 12.5%, #000 87.5%, transparent 100%);\nmask-image: linear-gradient(90deg, transparent 0%, #000 12.5%, #000 87.5%, transparent 100%);');
    expectThrow('css-mask-fade', '生成', '90,50.1', /淡出长度.*需在 0~50% 之间/);
    expectThrow('css-mask-fade', '生成', '90,-0.1', /淡出长度.*需在 0~50% 之间/);
    expectThrow('css-mask-fade', '生成', '361,10', /方向角度.*需在 -360~360° 之间/);
    expectThrow('css-mask-fade', '生成', '90', /需要 2 个参数/);

    /* 响应式字号、间距、媒体查询、宽度 */
    expect('css-fluid-type', '生成', '16,24,375,1440,16', 'font-size: clamp(1rem, 0.8239rem + 0.7512vw, 1.5rem);');
    expect('css-fluid-type', '生成', '16,32,480,960,16', 'font-size: clamp(1rem, 3.3333vw, 2rem);');
    expect('css-fluid-type', '生成', '12,16,800,810,16', 'font-size: clamp(0.75rem, 40vw - 19.25rem, 1rem);');
    expectThrow('css-fluid-type', '生成', '24,16,375,1440,16', /最大字号必须大于最小字号/);
    expectThrow('css-fluid-type', '生成', '16,24,1440,375,16', /最大视口宽度必须大于最小视口宽度/);
    expectThrow('css-fluid-type', '生成', '0,24,375,1440,16', /最小字号.*需在 1~500px 之间/);
    expectThrow('css-fluid-type', '生成', '16,501,375,1440,16', /最大字号.*需在 1~500px 之间/);
    expectThrow('css-fluid-type', '生成', '16,24,375,1440,0', /根字号.*需在 1~100px 之间/);
    expectThrow('css-fluid-type', '生成', '16,24,375,1440', /需要 5 个参数/);

    expect('css-fluid-space', '生成', '16,32,320,1280', 'padding: clamp(16px, 10.6667px + 1.6667vw, 32px);');
    expect('css-fluid-space', '生成', '8,24,480,1440', 'padding: clamp(8px, 1.6667vw, 24px);');
    expect('css-fluid-space', '生成', '4,24,1000,1200', 'padding: clamp(4px, 10vw - 96px, 24px);');
    expectThrow('css-fluid-space', '生成', '32,16,320,1280', /最大间距必须大于最小间距/);
    expectThrow('css-fluid-space', '生成', '16,32,1280,320', /最大视口宽度必须大于最小视口宽度/);
    expectThrow('css-fluid-space', '生成', '-1,32,320,1280', /最小间距.*需在 0~10000px 之间/);
    expectThrow('css-fluid-space', '生成', '16,32,320', /需要 4 个参数/);

    expect('css-media-container', '生成', '768,1200,24', '@media (min-width: 768px) {\n  .container {\n    box-sizing: border-box;\n    max-width: 1200px;\n    margin-inline: auto;\n    padding-inline: 24px;\n  }\n}');
    expect('css-media-container', '生成', '480,720,0', '@media (min-width: 480px) {\n  .container {\n    box-sizing: border-box;\n    max-width: 720px;\n    margin-inline: auto;\n    padding-inline: 0;\n  }\n}');
    expectThrow('css-media-container', '生成', '0,1200,24', /断点宽度.*需在 1~100000px 之间/);
    expectThrow('css-media-container', '生成', '768,0,24', /容器最大宽.*需在 1~100000px 之间/);
    expectThrow('css-media-container', '生成', '768,1200,-1', /内边距.*需在 0~1000px 之间/);
    expectThrow('css-media-container', '生成', '768,1200', /需要 3 个参数/);

    expect('css-fluid-width', '生成', '320,80,1200', 'width: clamp(320px, 80vw, 1200px);');
    expect('css-fluid-width', '生成', '600,50,600', 'width: clamp(600px, 50vw, 600px);');
    expect('css-fluid-width', '生成', '320.5,66.67,1200.25', 'width: clamp(320.5px, 66.67vw, 1200.25px);');
    expectThrow('css-fluid-width', '生成', '0,80,1200', /最小宽度.*需在 1~100000px 之间/);
    expectThrow('css-fluid-width', '生成', '320,0,1200', /首选宽度.*需在 1~100vw 之间/);
    expectThrow('css-fluid-width', '生成', '320,101,1200', /首选宽度.*需在 1~100vw 之间/);
    expectThrow('css-fluid-width', '生成', '1200,80,320', /最大宽度不能小于最小宽度/);
    expectThrow('css-fluid-width', '生成', '320,80', /需要 3 个参数/);

    /* 宽高比适配、截断、锚点 */
    expect('css-aspect-fit', '包含 contain', '800,600,16,9', 'aspect-ratio: 16 / 9;\n内容尺寸：800 × 450 px\n左右留白：0 px/侧，上下留白：75 px/侧');
    expect('css-aspect-fit', '填充 cover', '800,600,16,9', 'aspect-ratio: 16 / 9;\n内容尺寸：1066.6667 × 600 px\n左右裁切：133.3333 px/侧，上下裁切：0 px/侧');
    expect('css-aspect-fit', '包含 contain', '1920,1080,1600,900', 'aspect-ratio: 16 / 9;\n内容尺寸：1920 × 1080 px\n左右留白：0 px/侧，上下留白：0 px/侧');
    expect('css-aspect-fit', '填充 cover', '400,300,1,1', 'aspect-ratio: 1 / 1;\n内容尺寸：400 × 400 px\n左右裁切：0 px/侧，上下裁切：50 px/侧');
    expect('css-aspect-fit', '包含 contain', '800,600,2.39,1', 'aspect-ratio: 2.39 / 1;\n内容尺寸：800 × 334.728 px\n左右留白：0 px/侧，上下留白：132.636 px/侧');
    expectThrow('css-aspect-fit', '包含 contain', '0,600,16,9', /容器宽.*需在 1~100000px 之间/);
    expectThrow('css-aspect-fit', '包含 contain', '800,600,0,9', /宽高比宽.*需在 0.01~100000 之间/);
    expectThrow('css-aspect-fit', '包含 contain', '800,600,16,-9', /宽高比高.*需在 0.01~100000 之间/);
    expectThrow('css-aspect-fit', '填充 cover', '800,600,16', /需要 4 个参数/);
    expectThrow('css-aspect-fit', '填充 cover', '800,600,16,abc', /不是有效数字/);

    expect('css-line-clamp', '生成', '3,16,1.5', 'display: -webkit-box;\n-webkit-box-orient: vertical;\n-webkit-line-clamp: 3;\noverflow: hidden;\nfont-size: 16px;\nline-height: 1.5;\nmax-height: 72px;');
    expect('css-line-clamp', '生成', '1,16,1', 'display: -webkit-box;\n-webkit-box-orient: vertical;\n-webkit-line-clamp: 1;\noverflow: hidden;\nfont-size: 16px;\nline-height: 1;\nmax-height: 16px;');
    expect('css-line-clamp', '生成', '2,15,1.6', 'display: -webkit-box;\n-webkit-box-orient: vertical;\n-webkit-line-clamp: 2;\noverflow: hidden;\nfont-size: 15px;\nline-height: 1.6;\nmax-height: 48px;');
    expectThrow('css-line-clamp', '生成', '0,16,1.5', /行数.*需在 1~50 之间/);
    expectThrow('css-line-clamp', '生成', '2.5,16,1.5', /必须是整数/);
    expectThrow('css-line-clamp', '生成', '3,0,1.5', /字号.*需在 1~500px 之间/);
    expectThrow('css-line-clamp', '生成', '3,16,0.4', /行高倍数.*需在 0.5~5 之间/);
    expectThrow('css-line-clamp', '生成', '3,16', /需要 3 个参数/);

    expect('css-anchor-offset', '生成', '64,16', 'html {\n  scroll-padding-top: 80px;\n}\n[id] {\n  scroll-margin-top: 80px;\n}');
    expect('css-anchor-offset', '生成', '48,0', 'html {\n  scroll-padding-top: 48px;\n}\n[id] {\n  scroll-margin-top: 48px;\n}');
    expect('css-anchor-offset', '生成', '64.5,15.5', 'html {\n  scroll-padding-top: 80px;\n}\n[id] {\n  scroll-margin-top: 80px;\n}');
    expectThrow('css-anchor-offset', '生成', '0,0', /不能同时为 0/);
    expectThrow('css-anchor-offset', '生成', '-1,16', /顶栏高度.*需在 0~5000px 之间/);
    expectThrow('css-anchor-offset', '生成', '64,5001', /额外间距.*需在 0~5000px 之间/);
    expectThrow('css-anchor-offset', '生成', '64', /需要 2 个参数/);

    /* Grid 跨度、fr 分配、视口高度、断点 */
    expect('css-grid-span', '计算', '1200,12,24,500', 'grid-column: span 5;\n实际宽度：486px（12 列，列间距 24px）');
    expect('css-grid-span', '计算', '1200,12,24,50', 'grid-column: span 1;\n实际宽度：78px（12 列，列间距 24px）');
    expect('css-grid-span', '计算', '1200,12,24,2000', 'grid-column: span 12;\n实际宽度：1200px（12 列，列间距 24px）');
    expect('css-grid-span', '计算', '1200,12,24,129', 'grid-column: span 2;\n实际宽度：180px（12 列，列间距 24px）');
    expect('css-grid-span', '计算', '800,1,40,500', 'grid-column: span 1;\n实际宽度：800px（1 列，列间距 40px）');
    expectThrow('css-grid-span', '计算', '1200,12,120,500', /列间距过大/);
    expectThrow('css-grid-span', '计算', '1200,0,24,500', /列数.*需在 1~24 之间/);
    expectThrow('css-grid-span', '计算', '1200,12.5,24,500', /必须是整数/);
    expectThrow('css-grid-span', '计算', '1200,12,24,0', /目标宽.*需在 1~100000px 之间/);
    expectThrow('css-grid-span', '计算', '1200,12,-1,500', /列间距.*需在 0~10000px 之间/);
    expectThrow('css-grid-span', '计算', '1200,12,24', /需要 4 个参数/);

    expect('css-fr-columns', '计算', '1200,24,2 1 1', 'grid-template-columns: 2fr 1fr 1fr;\n列宽：576px / 288px / 288px');
    expect('css-fr-columns', '计算', '1200,0,1 2', 'grid-template-columns: 1fr 2fr;\n列宽：400px / 800px');
    expect('css-fr-columns', '计算', '1000,20,1 1 2', 'grid-template-columns: 1fr 1fr 2fr;\n列宽：240px / 240px / 480px');
    expect('css-fr-columns', '计算', '1000,20,0.5 1.5', 'grid-template-columns: 0.5fr 1.5fr;\n列宽：245px / 735px');
    expect('css-fr-columns', '计算', '100,60,1 1', 'grid-template-columns: 1fr 1fr;\n列宽：20px / 20px');
    expect('css-fr-columns', '计算', '500,24,3', 'grid-template-columns: 3fr;\n列宽：500px');
    expect('css-fr-columns', '计算', '1200，24，1 1', 'grid-template-columns: 1fr 1fr;\n列宽：588px / 588px');
    expectThrow('css-fr-columns', '计算', '100,100,1 1', /列间距过大/);
    expectThrow('css-fr-columns', '计算', '1200,24,1 1 1 1 1 1 1 1 1 1 1 1 1', /最多 12 项/);
    expectThrow('css-fr-columns', '计算', '1200,24,2 0 1', /fr 权重.*需在 0.01~1000 之间/);
    expectThrow('css-fr-columns', '计算', '1200,24,2 -1', /fr 权重.*需在 0.01~1000 之间/);
    expectThrow('css-fr-columns', '计算', '0,24,1 1', /容器宽.*需在 1~100000px 之间/);
    expectThrow('css-fr-columns', '计算', '1200,24', /需要 3 段参数/);
    expectThrow('css-fr-columns', '计算', '1200,24,', /fr 权重.*不能为空/);
    expectThrow('css-fr-columns', '计算', '1200,24,2 x', /不是有效数字/);

    expect('css-viewport-height', '计算', '900,64,56,24', '可用高度：756px\nmin-height: calc(100vh - 144px);\nmin-height: calc(100dvh - 144px);');
    expect('css-viewport-height', '计算', '900,0,0,0', '可用高度：900px\nmin-height: 100vh;\nmin-height: 100dvh;');
    expect('css-viewport-height', '计算', '900.5,64.25,56,24.25', '可用高度：756px\nmin-height: calc(100vh - 144.5px);\nmin-height: calc(100dvh - 144.5px);');
    expectThrow('css-viewport-height', '计算', '100,60,50,0', /之和必须小于视口高度/);
    expectThrow('css-viewport-height', '计算', '100,80,30,0', /之和必须小于视口高度/);
    expectThrow('css-viewport-height', '计算', '0,0,0,0', /视口高.*需在 1~100000px 之间/);
    expectThrow('css-viewport-height', '计算', '900,-1,56,24', /顶栏高.*需在 0~100000px 之间/);
    expectThrow('css-viewport-height', '计算', '900,64,56,10001', /额外间距.*需在 0~10000px 之间/);
    expectThrow('css-viewport-height', '计算', '900,64,56', /需要 4 个参数/);

    expect('css-breakpoint-hit', '查询', '1100,640 768 1024 1280', '命中断点：1024px\n生效区间：[1024px, 1280px)\n@media (min-width: 1024px) { ... }');
    expect('css-breakpoint-hit', '查询', '640,640 768', '命中断点：640px\n生效区间：[640px, 768px)\n@media (min-width: 640px) { ... }');
    expect('css-breakpoint-hit', '查询', '639.5,640 768', '命中断点：基础样式\n生效区间：(-∞, 640px)');
    expect('css-breakpoint-hit', '查询', '1280,640 768 1024 1280', '命中断点：1280px\n生效区间：[1280px, +∞)\n@media (min-width: 1280px) { ... }');
    expect('css-breakpoint-hit', '查询', '2000,640 1280', '命中断点：1280px\n生效区间：[1280px, +∞)\n@media (min-width: 1280px) { ... }');
    expect('css-breakpoint-hit', '查询', '800,768', '命中断点：768px\n生效区间：[768px, +∞)\n@media (min-width: 768px) { ... }');
    expect('css-breakpoint-hit', '查询', '500,768', '命中断点：基础样式\n生效区间：(-∞, 768px)');
    expect('css-breakpoint-hit', '查询', '800,640.5 800.5', '命中断点：640.5px\n生效区间：[640.5px, 800.5px)\n@media (min-width: 640.5px) { ... }');
    expect('css-breakpoint-hit', '查询', '1100，640 768 1024', '命中断点：1024px\n生效区间：[1024px, +∞)\n@media (min-width: 1024px) { ... }');
    expectThrow('css-breakpoint-hit', '查询', '0,640 768', /当前视口宽.*需在 1~100000px 之间/);
    expectThrow('css-breakpoint-hit', '查询', '1100,640 640', /严格递增/);
    expectThrow('css-breakpoint-hit', '查询', '1100,768 640', /严格递增/);
    expectThrow('css-breakpoint-hit', '查询', '1100,0 768', /需在 1~100000px 之间/);
    expectThrow('css-breakpoint-hit', '查询', '1100,640 768 1024 1280 1440 1600 1760 1920 2080 2240 2400 2560 2720', /最多 12 个/);
    expectThrow('css-breakpoint-hit', '查询', '1100,640 x', /不是有效数字/);
    expectThrow('css-breakpoint-hit', '查询', '1100', /需要 2 段参数/);
    expectThrow('css-breakpoint-hit', '查询', '1100,', /断点列表.*不能为空/);

    var total = passed + failed;
    if (failed === 0) {
      console.log('自测通过：' + passed + '/' + total);
    } else {
      console.error('自测失败：' + failed + '/' + total);
      process.exitCode = 1;
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
