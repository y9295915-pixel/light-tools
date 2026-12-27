/* complex.js — 复数运算工具集（20 项）
 * 浏览器经典脚本 / Node 均可运行，无外部依赖，不访问网络与 DOM。
 * 通过全局 add(id, cat, name, desc, sample, actions) 注册；若只提供 calc 接口，
 * 则回退为每项注册首个分支。直接运行 `node complex.js` 会执行内置自测。
 *
 * 约定：
 *   直角坐标输入为“实部,虚部”，即 a,b 表示 a+bi（无量纲）；
 *   极坐标输入为“模 r,辐角 θ”，r≥0，θ 按所选分支使用角度制（°）或弧度制（rad）；
 *   复指数、对数、三角函数与反三角函数的结果均按主分支输出，角度单位为弧度；
 *   所有输入均须为有限实数，非有限值、越界值、极点与未定义分支会抛出中文错误。
 */
(function (root) {
  'use strict';

  var CAT = 'math';
  var MAX_ANGLE = 1e9;        // 角度制（°）或弧度制（rad）的绝对值上限
  var MAX_INT_EXP = 100000;   // 整数幂指数的绝对值上限
  var MAX_ROOT_N = 64;        // n 次方根的根次数上限，限制输出行数
  var MAX_HYPER_SINGLE = 709; // sinh/cosh 自变量上限（cosh(709) 仍为有限数）
  var MAX_HYPER_DOUBLE = 354; // tan/tanh 中 2x 的自变量上限
  var POLE_EPS = 1e-15;       // 极点附近分母的判定阈值
  var SNAP_REL = 5e-16;       // 仅用于超越函数输出：消除相对极小的浮点噪声分量

  var NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  var INTEGER_RE = /^[+-]?\d+$/;

  /* ---------- 基础校验与格式化 ---------- */

  function fail(message) {
    throw new Error(message);
  }

  function cleanZero(x) {
    return Object.is(x, -0) ? 0 : x;
  }

  function readTokens(input, labels) {
    if (typeof input !== 'string') fail('请输入由逗号分隔的数字');
    var text = input.trim();
    if (!text) fail('输入不能为空');
    var tokens = text.split(/[,，]/);
    if (tokens.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），用逗号分隔');
    }
    return tokens.map(function (token, index) {
      var value = token.trim();
      if (!value) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不能为空');
      return value;
    });
  }

  function toNumber(token, label) {
    if (!NUMBER_RE.test(token)) fail(label + '不是有效数字：' + token);
    var value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return cleanZero(value);
  }

  function toInteger(token, label, min, max) {
    if (!INTEGER_RE.test(token)) fail(label + '必须是整数：' + token);
    var value = Number(token);
    if (!Number.isSafeInteger(value)) fail(label + '超出安全整数范围');
    if (value < min || value > max) fail(label + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return value;
  }

  function numbers(input, labels) {
    return readTokens(input, labels).map(function (token, index) {
      return toNumber(token, labels[index]);
    });
  }

  function readComplex(input, labels) {
    var values = numbers(input, labels);
    return { re: values[0], im: values[1] };
  }

  function readPair(input, labels) {
    var values = numbers(input, labels);
    return [
      { re: values[0], im: values[1] },
      { re: values[2], im: values[3] }
    ];
  }

  function checkAbs(value, limit, label, unit) {
    if (Math.abs(value) > limit) {
      var limitText = limit === MAX_ANGLE ? '1e9' : String(limit);
      fail(label + ' 的绝对值不能超过 ' + limitText + (unit ? ' ' + unit : ''));
    }
  }

  function checkAngle(value, label) {
    checkAbs(value, MAX_ANGLE, label, 'rad');
  }

  function fmtReal(value) {
    if (!Number.isFinite(value)) fail('计算结果超出可计算范围');
    value = cleanZero(value);
    var rounded = Number(value.toPrecision(12));
    if (Object.is(rounded, -0)) rounded = 0;
    return String(rounded);
  }

  function fmtComplexFrom(re, im) {
    if (!Number.isFinite(re) || !Number.isFinite(im)) fail('计算结果超出可计算范围');
    var reText = fmtReal(re);
    var imText = fmtReal(im);
    if (reText === '0' && imText === '0') return '0';
    if (imText === '0') return reText;
    if (reText === '0') {
      if (imText === '1') return 'i';
      if (imText === '-1') return '-i';
      return imText + 'i';
    }
    var negative = imText.charAt(0) === '-';
    var absIm = negative ? imText.slice(1) : imText;
    if (absIm === '1') absIm = '';
    return reText + (negative ? ' - ' : ' + ') + absIm + 'i';
  }

  function fmtComplex(z) {
    return fmtComplexFrom(z.re, z.im);
  }

  function ensureFinite(re, im, message) {
    if (!Number.isFinite(re) || !Number.isFinite(im)) {
      fail(message || '计算结果超出可计算范围');
    }
    return { re: cleanZero(re), im: cleanZero(im) };
  }

  /* 仅用于超越函数：若某一分量相对另一分量小于 SNAP_REL，则视为浮点噪声归零 */
  function snapPair(z) {
    var re = cleanZero(z.re);
    var im = cleanZero(z.im);
    var ar = Math.abs(re);
    var ai = Math.abs(im);
    if (ar > 0 && ai > 0) {
      if (ar <= SNAP_REL * ai) re = 0;
      else if (ai <= SNAP_REL * ar) im = 0;
    }
    return { re: re, im: im };
  }

  /* ---------- 复数核心运算 ---------- */

  function cadd(z, w) {
    return ensureFinite(z.re + w.re, z.im + w.im, '加法结果超出可计算范围');
  }

  function csub(z, w) {
    return ensureFinite(z.re - w.re, z.im - w.im, '减法结果超出可计算范围');
  }

  function cmul(z, w) {
    var re = z.re * w.re - z.im * w.im;
    var im = z.re * w.im + z.im * w.re;
    return ensureFinite(re, im, '乘法结果超出可计算范围');
  }

  function cdiv(z, w) {
    if (w.re === 0 && w.im === 0) fail('除数不能为 0');
    if (z.re === 0 && z.im === 0) return { re: 0, im: 0 };
    var zs = Math.max(Math.abs(z.re), Math.abs(z.im));
    var ws = Math.max(Math.abs(w.re), Math.abs(w.im));
    var scale = zs / ws;
    if (!Number.isFinite(scale)) fail('除法结果超出可计算范围');
    var ar = z.re / zs;
    var br = z.im / zs;
    var cr = w.re / ws;
    var dr = w.im / ws;
    var den = cr * cr + dr * dr;
    var re = (ar * cr + br * dr) / den * scale;
    var im = (br * cr - ar * dr) / den * scale;
    return ensureFinite(re, im, '除法结果超出可计算范围');
  }

  function csqrt(z) {
    var x = z.re;
    var y = z.im;
    if (x === 0 && y === 0) return { re: 0, im: 0 };
    var r = Math.hypot(x, y);
    if (!Number.isFinite(r)) fail('模超出可计算范围');
    var re;
    var im;
    if (x >= 0) {
      re = Math.sqrt((r + x) / 2);
      im = y / (2 * re);
    } else {
      im = Math.sqrt((r - x) / 2);
      if (y < 0) im = -im;
      re = Math.abs(y) / (2 * Math.abs(im));
    }
    return ensureFinite(re, im, '平方根结果超出可计算范围');
  }

  function cexp(z) {
    if (Math.abs(z.im) > MAX_ANGLE) {
      fail('指数虚部（弧度）的绝对值不能超过 ' + MAX_ANGLE);
    }
    var magnitude = Math.exp(z.re);
    if (!Number.isFinite(magnitude)) fail('实部过大，e^a 超出可计算范围');
    var re = magnitude * Math.cos(z.im);
    var im = magnitude * Math.sin(z.im);
    return snapPair(ensureFinite(re, im, '复指数结果超出可计算范围'));
  }

  function clog(z) {
    if (z.re === 0 && z.im === 0) fail('0 没有对数，实部与虚部不能同时为 0');
    var r = Math.hypot(z.re, z.im);
    if (!Number.isFinite(r)) fail('模超出可计算范围');
    var re = Math.log(r);
    var im = Math.atan2(z.im, z.re);
    return ensureFinite(re, im, '复对数结果超出可计算范围');
  }

  function cpowInt(z, n) {
    if (n === 0) {
      if (z.re === 0 && z.im === 0) fail('0 的 0 次幂无定义');
      return { re: 1, im: 0 };
    }
    if (z.re === 0 && z.im === 0) {
      if (n < 0) fail('0 的负数次幂无定义（除数不能为 0）');
      return { re: 0, im: 0 };
    }
    var base = z;
    var exponent = n;
    if (exponent < 0) {
      base = cdiv({ re: 1, im: 0 }, base);
      exponent = -exponent;
    }
    var result = { re: 1, im: 0 };
    while (exponent > 0) {
      if (exponent % 2 === 1) result = cmul(result, base);
      exponent = Math.floor(exponent / 2);
      if (exponent > 0) base = cmul(base, base);
    }
    return result;
  }

  function cpow(z, w) {
    if (z.re === 0 && z.im === 0) fail('一般复数幂要求底数 z 不能为 0');
    return cexp(cmul(w, clog(z)));
  }

  function csin(z) {
    checkAngle(z.re, '实部 a');
    checkAbs(z.im, MAX_HYPER_SINGLE, '虚部 b');
    var ch = Math.cosh(z.im);
    var sh = Math.sinh(z.im);
    if (!Number.isFinite(ch) || !Number.isFinite(sh)) fail('虚部过大，双曲函数超出可计算范围');
    return snapPair(ensureFinite(Math.sin(z.re) * ch, Math.cos(z.re) * sh));
  }

  function ccos(z) {
    checkAngle(z.re, '实部 a');
    checkAbs(z.im, MAX_HYPER_SINGLE, '虚部 b');
    var ch = Math.cosh(z.im);
    var sh = Math.sinh(z.im);
    if (!Number.isFinite(ch) || !Number.isFinite(sh)) fail('虚部过大，双曲函数超出可计算范围');
    return snapPair(ensureFinite(Math.cos(z.re) * ch, -Math.sin(z.re) * sh));
  }

  function ctan(z) {
    checkAngle(z.re, '实部 a');
    checkAbs(z.im, MAX_HYPER_DOUBLE, '虚部 b');
    var den = Math.cos(2 * z.re) + Math.cosh(2 * z.im);
    if (!(den > POLE_EPS)) fail('正切在 z=π/2+kπ 处无定义（或过于接近极点）');
    var re = Math.sin(2 * z.re) / den;
    var im = Math.sinh(2 * z.im) / den;
    return snapPair(ensureFinite(re, im, '正切结果超出可计算范围'));
  }

  function csinh(z) {
    checkAbs(z.re, MAX_HYPER_SINGLE, '实部 a');
    checkAngle(z.im, '虚部 b');
    var ch = Math.cosh(z.re);
    var sh = Math.sinh(z.re);
    if (!Number.isFinite(ch) || !Number.isFinite(sh)) fail('实部过大，双曲函数超出可计算范围');
    return snapPair(ensureFinite(sh * Math.cos(z.im), ch * Math.sin(z.im)));
  }

  function ccosh(z) {
    checkAbs(z.re, MAX_HYPER_SINGLE, '实部 a');
    checkAngle(z.im, '虚部 b');
    var ch = Math.cosh(z.re);
    var sh = Math.sinh(z.re);
    if (!Number.isFinite(ch) || !Number.isFinite(sh)) fail('实部过大，双曲函数超出可计算范围');
    return snapPair(ensureFinite(ch * Math.cos(z.im), sh * Math.sin(z.im)));
  }

  function ctanh(z) {
    checkAbs(z.re, MAX_HYPER_DOUBLE, '实部 a');
    checkAngle(z.im, '虚部 b');
    var den = Math.cosh(2 * z.re) + Math.cos(2 * z.im);
    if (!(den > POLE_EPS)) fail('双曲正切在 z=i(π/2+kπ) 处无定义（或过于接近极点）');
    var re = Math.sinh(2 * z.re) / den;
    var im = Math.sin(2 * z.im) / den;
    return snapPair(ensureFinite(re, im, '双曲正切结果超出可计算范围'));
  }

  function casin(z) {
    if (z.re === 0 && z.im === 0) return { re: 0, im: 0 };
    // |z| 很小时 asin z = z + O(z³)，直接返回 z 可避免 z² 下溢，精度优于双精度机器 epsilon
    if (Math.hypot(z.re, z.im) < 1e-8) return { re: z.re, im: z.im };
    var square = cmul(z, z);
    var oneMinus = ensureFinite(1 - square.re, -square.im, '1-z² 超出可计算范围');
    var root = csqrt(oneMinus);
    var iz = { re: -z.im, im: z.re };
    var sum = cadd(iz, root);
    if (sum.re === 0 && sum.im === 0) fail('反正弦主分支的中间项为 0，输入超出可定义范围');
    var logarithm = clog(sum);
    var result = { re: logarithm.im, im: -logarithm.re };
    return snapPair(ensureFinite(result.re, result.im, '反正弦结果超出可计算范围'));
  }

  /* ---------- 注册适配：优先 add，其次 calc ---------- */

  var local = [];
  var addFn = typeof root.add === 'function' ? root.add : (typeof add === 'function' ? add : null);
  var calcFn = typeof root.calc === 'function' ? root.calc : (typeof calc === 'function' ? calc : null);

  function calcFallback(tool) {
    var actionNames = Object.keys(tool.actions);
    var primary = tool.actions[actionNames[0]];
    var arity = String(tool.sample).split(/[,，]/).length;
    var fn;
    if (arity === 2) {
      fn = function (a, b) { return primary(a + ',' + b); };
    } else if (arity === 3) {
      fn = function (a, b, c) { return primary(a + ',' + b + ',' + c); };
    } else if (arity === 4) {
      fn = function (a, b, c, d) { return primary(a + ',' + b + ',' + c + ',' + d); };
    } else {
      fail(tool.id + ' 的示例参数个数不受 calc 回退支持');
    }
    calcFn(tool.id, CAT, tool.name, tool.desc, tool.sample, fn);
  }

  function register(id, name, desc, sample, actions) {
    var tool = { id: id, cat: CAT, name: name, desc: desc, sample: sample, actions: actions };
    local.push(tool);
    if (addFn) {
      addFn(id, CAT, name, desc, sample, actions);
    } else if (calcFn) {
      calcFallback(tool);
    }
  }

  /* ---------- 20 个复数工具 ---------- */

  register('cx-add', '复数加法',
    '输入 z₁ 实部,虚部,z₂ 实部,虚部（均为无量纲实数），计算 (a+bi)+(c+di)',
    '3,4,1,-2', {
      '计算': function (input) {
        var pair = readPair(input, ['z₁ 实部', 'z₁ 虚部', 'z₂ 实部', 'z₂ 虚部']);
        return fmtComplex(cadd(pair[0], pair[1]));
      }
    });

  register('cx-sub', '复数减法',
    '输入被减数 z₁ 实部,虚部,减数 z₂ 实部,虚部（无量纲），计算 (a+bi)−(c+di)',
    '3,4,1,-2', {
      '计算': function (input) {
        var pair = readPair(input, ['被减数 z₁ 实部', '被减数 z₁ 虚部', '减数 z₂ 实部', '减数 z₂ 虚部']);
        return fmtComplex(csub(pair[0], pair[1]));
      }
    });

  register('cx-mul', '复数乘法',
    '输入 z₁ 实部,虚部,z₂ 实部,虚部（无量纲），计算 (ac−bd)+(ad+bc)i',
    '1,2,3,-1', {
      '计算': function (input) {
        var pair = readPair(input, ['z₁ 实部', 'z₁ 虚部', 'z₂ 实部', 'z₂ 虚部']);
        return fmtComplex(cmul(pair[0], pair[1]));
      }
    });

  register('cx-div', '复数除法',
    '输入分子 z₁ 实部,虚部,分母 z₂ 实部,虚部（无量纲）；要求 z₂≠0，结果为 z₁÷z₂',
    '1,2,1,-1', {
      '计算': function (input) {
        var pair = readPair(input, ['分子 z₁ 实部', '分子 z₁ 虚部', '分母 z₂ 实部', '分母 z₂ 虚部']);
        return fmtComplex(cdiv(pair[0], pair[1]));
      }
    });

  register('cx-conj', '复数共轭',
    '输入实部,虚部（无量纲），输出共轭复数 a−bi；实轴上的数保持不变',
    '3,4', {
      '计算': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        return fmtComplexFrom(z.re, -z.im);
      }
    });

  register('cx-rect-to-polar', '直角坐标转极坐标',
    '输入实部,虚部（无量纲）；输出模 r≥0 与主辐角 θ，角度制范围 (−180°,180°]，弧度制范围 (−π,π]；零向量约定 θ=0',
    '3,4', {
      '角度制（°）': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        var r = Math.hypot(z.re, z.im);
        if (!Number.isFinite(r)) fail('模超出可计算范围');
        var theta = r === 0 ? 0 : Math.atan2(z.im, z.re) * 180 / Math.PI;
        return 'r=' + fmtReal(r) + '，θ=' + fmtReal(theta) + '°';
      },
      '弧度制（rad）': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        var r = Math.hypot(z.re, z.im);
        if (!Number.isFinite(r)) fail('模超出可计算范围');
        var theta = r === 0 ? 0 : Math.atan2(z.im, z.re);
        return 'r=' + fmtReal(r) + '，θ=' + fmtReal(theta) + ' rad';
      }
    });

  register('cx-polar-to-rect', '极坐标转直角坐标',
    '输入模 r（≥0，无量纲）,辐角 θ（角度制 ° 或弧度制 rad，|θ|≤1e9）；输出直角坐标 a+bi',
    '5,53.1301023542', {
      '角度制（°）': function (input) {
        var values = numbers(input, ['模 r', '辐角 θ（°）']);
        var r = values[0];
        var theta = values[1];
        if (r < 0) fail('模 r 不能为负数（要求 r≥0）');
        checkAbs(theta, MAX_ANGLE, '辐角 θ', '°');
        if (r === 0) return '0';
        var rad = theta * Math.PI / 180;
        return fmtComplex(snapPair(ensureFinite(r * Math.cos(rad), r * Math.sin(rad), '直角坐标超出可计算范围')));
      },
      '弧度制（rad）': function (input) {
        var values = numbers(input, ['模 r', '辐角 θ（rad）']);
        var r = values[0];
        var theta = values[1];
        if (r < 0) fail('模 r 不能为负数（要求 r≥0）');
        checkAngle(theta, '辐角 θ');
        if (r === 0) return '0';
        return fmtComplex(snapPair(ensureFinite(r * Math.cos(theta), r * Math.sin(theta), '直角坐标超出可计算范围')));
      }
    });

  register('cx-pow-int', '复数整数幂',
    '输入底数实部,虚部（无量纲）,整数指数 n（−100000≤n≤100000）；n<0 要求底数≠0，0 的 0 次幂无定义',
    '1,1,8', {
      '计算': function (input) {
        var tokens = readTokens(input, ['底数实部', '底数虚部', '整数指数 n']);
        var z = { re: toNumber(tokens[0], '底数实部'), im: toNumber(tokens[1], '底数虚部') };
        var n = toInteger(tokens[2], '整数指数 n', -MAX_INT_EXP, MAX_INT_EXP);
        return fmtComplex(cpowInt(z, n));
      }
    });

  register('cx-pow', '复数一般幂',
    '输入底数 z 实部,虚部,指数 w 实部,虚部（无量纲）；按主分支 zʷ=exp(w·Log z) 计算，要求 z≠0，结果须在浮点范围内',
    '-1,0,0.5,0', {
      '计算': function (input) {
        var pair = readPair(input, ['底数 z 实部', '底数 z 虚部', '指数 w 实部', '指数 w 虚部']);
        return fmtComplex(cpow(pair[0], pair[1]));
      }
    });

  register('cx-sqrt', '复数平方根',
    '输入实部,虚部（无量纲）；主值取 Re≥0（负实轴取 +i 方向），另一分支为相反数',
    '-4,0', {
      '主值': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        return fmtComplex(csqrt(z));
      },
      '全部平方根（±）': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        var root = csqrt(z);
        var other = { re: cleanZero(-root.re), im: cleanZero(-root.im) };
        return 'k=0：' + fmtComplex(root) + '\nk=1：' + fmtComplex(other);
      }
    });

  register('cx-roots', '复数 n 次方根',
    '输入实部,虚部,根次数 n（1–64 的整数）；按 k=0…n−1 输出全部 n 个根，k=0 为主分支',
    '-8,0,3', {
      '全部 n 个根': function (input) {
        var tokens = readTokens(input, ['实部', '虚部', '根次数 n']);
        var z = { re: toNumber(tokens[0], '实部'), im: toNumber(tokens[1], '虚部') };
        var n = toInteger(tokens[2], '根次数 n', 1, MAX_ROOT_N);
        var r = Math.hypot(z.re, z.im);
        if (!Number.isFinite(r)) fail('模超出可计算范围');
        if (r === 0) {
          var zeros = [];
          for (var j = 0; j < n; j += 1) zeros.push('k=' + j + '：0');
          return zeros.join('\n');
        }
        var rootR = Math.pow(r, 1 / n);
        if (!Number.isFinite(rootR)) fail('模的 n 次方根超出可计算范围');
        var theta = Math.atan2(z.im, z.re);
        var lines = [];
        for (var k = 0; k < n; k += 1) {
          var angle = (theta + 2 * Math.PI * k) / n;
          var x = rootR * Math.cos(angle);
          var y = rootR * Math.sin(angle);
          lines.push('k=' + k + '：' + fmtComplex(snapPair(ensureFinite(x, y, '方根结果超出可计算范围'))));
        }
        return lines.join('\n');
      }
    });

  register('cx-exp', '复指数函数',
    '输入 z 实部 a,虚部 b（b 为弧度，|b|≤1e9）；计算 eᶻ=eᵃ(cos b+i sin b)，实部过大溢出时报错',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a', '虚部 b（rad）']);
        return fmtComplex(cexp(z));
      }
    });

  register('cx-log', '复对数函数',
    '输入实部,虚部（无量纲，不能同时为 0）；输出主值 Ln z=ln|z|+i·Arg z，Arg∈(−π,π]，负实轴取 +π；其余分支可由加法加 2kπi',
    '1,1', {
      '主值': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        return fmtComplex(clog(z));
      }
    });

  register('cx-sin', '复正弦',
    '输入 z 实部 a,虚部 b（a、b 均为弧度，|a|≤1e9，|b|≤709）；计算 sin z=sin a·cosh b+i·cos a·sinh b',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a（rad）', '虚部 b（rad）']);
        return fmtComplex(csin(z));
      }
    });

  register('cx-cos', '复余弦',
    '输入 z 实部 a,虚部 b（a、b 均为弧度，|a|≤1e9，|b|≤709）；计算 cos z=cos a·cosh b−i·sin a·sinh b',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a（rad）', '虚部 b（rad）']);
        return fmtComplex(ccos(z));
      }
    });

  register('cx-tan', '复正切',
    '输入 z 实部 a,虚部 b（a、b 均为弧度，|a|≤1e9，|b|≤354）；在 z=π/2+kπ 处无定义，接近极点时报错',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a（rad）', '虚部 b（rad）']);
        return fmtComplex(ctan(z));
      }
    });

  register('cx-sinh', '复双曲正弦',
    '输入 z 实部 a,虚部 b（a 为双曲变量，b 为弧度；|a|≤709，|b|≤1e9）；计算 sinh z=sinh a·cos b+i·cosh a·sin b',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a', '虚部 b（rad）']);
        return fmtComplex(csinh(z));
      }
    });

  register('cx-cosh', '复双曲余弦',
    '输入 z 实部 a,虚部 b（a 为双曲变量，b 为弧度；|a|≤709，|b|≤1e9）；计算 cosh z=cosh a·cos b+i·sinh a·sin b',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a', '虚部 b（rad）']);
        return fmtComplex(ccosh(z));
      }
    });

  register('cx-tanh', '复双曲正切',
    '输入 z 实部 a,虚部 b（a 为双曲变量，b 为弧度；|a|≤354，|b|≤1e9）；在 z=i(π/2+kπ) 处无定义，接近极点时报错',
    '1,1', {
      '计算': function (input) {
        var z = readComplex(input, ['实部 a', '虚部 b（rad）']);
        return fmtComplex(ctanh(z));
      }
    });

  register('cx-asin', '复反正弦',
    '输入实部,虚部（无量纲）；按主分支计算 arcsin z=−i·Log(iz+√(1−z²))，结果单位为弧度，分支切割为实轴 (−∞,−1)∪(1,∞)',
    '2,0', {
      '主值（rad）': function (input) {
        var z = readComplex(input, ['实部', '虚部']);
        return fmtComplex(casin(z));
      }
    });

  /* ---------- Node 自测 ---------- */

  function selfTest() {
    var passed = 0;
    var failed = 0;

    function ok(condition, message) {
      if (condition) {
        passed += 1;
      } else {
        failed += 1;
        console.error('失败：' + message);
      }
    }

    function tool(id) {
      for (var i = 0; i < local.length; i += 1) {
        if (local[i].id === id) return local[i];
      }
      fail('未找到工具 ' + id);
    }

    function run(id, input, actionIndex) {
      var actions = tool(id).actions;
      var names = Object.keys(actions);
      var index = actionIndex || 0;
      if (!names[index]) fail(id + ' 没有第 ' + (index + 1) + ' 个分支');
      return actions[names[index]](input);
    }

    function expectEqual(id, input, expected, actionIndex) {
      try {
        var output = run(id, input, actionIndex);
        ok(output === expected, id + '("' + input + '") 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(output));
      } catch (error) {
        ok(false, id + '("' + input + '") 意外抛错：' + error.message);
      }
    }

    function expectMatch(id, input, pattern, actionIndex) {
      try {
        var output = run(id, input, actionIndex);
        ok(pattern.test(output), id + '("' + input + '") 输出 ' + JSON.stringify(output) + ' 不匹配 ' + pattern);
      } catch (error) {
        ok(false, id + '("' + input + '") 意外抛错：' + error.message);
      }
    }

    function expectThrow(id, input, pattern, actionIndex) {
      try {
        var output = run(id, input, actionIndex);
        ok(false, id + '("' + input + '") 应当抛错，实际返回 ' + JSON.stringify(output));
      } catch (error) {
        ok(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message)),
          id + '("' + input + '") 错误信息不符合预期：' + (error && error.message));
      }
    }

    /* 元信息、唯一性、所有分支示例可运行 */
    ok(local.length === 20, '应注册 20 个工具，实际 ' + local.length);
    var ids = {};
    var names = {};
    local.forEach(function (item) {
      ok(/^cx-/.test(item.id), item.id + ' 应以 cx- 开头');
      ok(item.cat === 'math', item.id + ' 分类应为 math');
      ok(item.name && item.desc && item.sample, item.id + ' 元信息不完整');
      ok(/[\u4e00-\u9fff]/.test(item.name) && /[\u4e00-\u9fff]/.test(item.desc), item.id + ' 名称与说明应为中文');
      ok(!ids[item.id], '重复 id：' + item.id);
      ok(!names[item.name], '重复名称：' + item.name);
      ids[item.id] = true;
      names[item.name] = true;
      var actionNames = Object.keys(item.actions);
      ok(actionNames.length >= 1, item.id + ' 没有分支');
      actionNames.forEach(function (actionName) {
        ok(typeof item.actions[actionName] === 'function', item.id + ' 的 ' + actionName + ' 不是函数');
        try {
          var output = item.actions[actionName](item.sample);
          ok(typeof output === 'string' && output.trim() !== '' && !/NaN|Infinity|undefined/.test(output),
            item.id + ' 的 ' + actionName + ' 示例输出异常：' + output);
        } catch (error) {
          ok(false, item.id + ' 的 ' + actionName + ' 示例抛错：' + error.message);
        }
      });
    });

    /* 四则与共轭 */
    expectEqual('cx-add', '3,4,1,-2', '4 + 2i');
    expectEqual('cx-add', '3，4，1，-2', '4 + 2i');
    expectEqual('cx-sub', '3,4,1,-2', '2 + 6i');
    expectEqual('cx-mul', '1,2,3,-1', '5 + 5i');
    expectEqual('cx-div', '1,2,1,-1', '-0.5 + 1.5i');
    expectThrow('cx-div', '1,2,0,0', /除数不能为 0/);
    expectEqual('cx-conj', '3,4', '3 - 4i');
    expectEqual('cx-conj', '0,-1', 'i');
    expectEqual('cx-div', '1e308,1e308,1e308,1e308', '1');

    /* 极坐标与主辐角分支 */
    expectEqual('cx-rect-to-polar', '3,4', 'r=5，θ=53.1301023542°', 0);
    expectMatch('cx-rect-to-polar', '3,4', /^r=5，θ=0\.927295218002 rad$/, 1);
    expectEqual('cx-rect-to-polar', '-1,0', 'r=1，θ=180°', 0);
    expectEqual('cx-rect-to-polar', '0,0', 'r=0，θ=0°', 0);
    expectEqual('cx-rect-to-polar', '0,-2', 'r=2，θ=-90°', 0);
    expectEqual('cx-polar-to-rect', '5,53.1301023542', '3 + 4i', 0);
    expectEqual('cx-polar-to-rect', '5,90', '5i', 0);
    expectEqual('cx-polar-to-rect', '2,1.5707963267948966', '2i', 1);
    expectEqual('cx-polar-to-rect', '0,123', '0', 0);
    expectThrow('cx-polar-to-rect', '-1,0', /不能为负数/);
    expectThrow('cx-polar-to-rect', '1,1000000001', /1e9/);

    /* 幂、根与主分支 */
    expectEqual('cx-pow-int', '1,1,8', '16');
    expectEqual('cx-pow-int', '0,1,2', '-1');
    expectEqual('cx-pow-int', '2,0,-1', '0.5');
    expectEqual('cx-pow-int', '0,0,5', '0');
    expectEqual('cx-pow-int', '1,1,0', '1');
    expectThrow('cx-pow-int', '0,0,0', /无定义/);
    expectThrow('cx-pow-int', '0,0,-1', /无定义/);
    expectThrow('cx-pow-int', '1,1,100001', /100000/);
    expectThrow('cx-pow-int', '1,1,1.5', /必须是整数/);
    expectEqual('cx-pow', '-1,0,0.5,0', 'i');
    expectEqual('cx-pow', '1,1,2,0', '2i');
    expectEqual('cx-pow', '1,0,2,0', '1');
    expectThrow('cx-pow', '0,0,1,0', /不能为 0/);
    expectEqual('cx-sqrt', '-4,0', '2i', 0);
    expectEqual('cx-sqrt', '3,4', '2 + i', 0);
    expectEqual('cx-sqrt', '-4,0', 'k=0：2i\nk=1：-2i', 1);
    expectEqual('cx-sqrt', '0,0', 'k=0：0\nk=1：0', 1);
    expectEqual('cx-roots', '-8,0,3', 'k=0：1 + 1.73205080757i\nk=1：-2\nk=2：1 - 1.73205080757i');
    expectMatch('cx-roots', '1,0,4', /k=0：1\nk=1：i\nk=2：-1\nk=3：-i/);
    expectThrow('cx-roots', '1,0,0', /1 到 64/);
    expectThrow('cx-roots', '1,0,65', /1 到 64/);

    /* 指数与对数（逆运算组合） */
    expectEqual('cx-exp', '1,0', '2.71828182846');
    expectEqual('cx-exp', '0,3.141592653589793', '-1');
    expectThrow('cx-exp', '1000,0', /超出可计算范围/);
    expectEqual('cx-log', '-1,0', '3.14159265359i');
    expectEqual('cx-log', '1,1', '0.34657359028 + 0.785398163397i');
    expectThrow('cx-log', '0,0', /不能同时为 0/);
    expectMatch('cx-exp', (function () {
      var logged = run('cx-log', '3,4');
      var match = logged.match(/^(-?[\d.]+(?:e[+-]?\d+)?) ([+-]) ([\d.]+(?:e[+-]?\d+)?)i$/);
      if (!match) fail('对数输出无法解析：' + logged);
      var im = Number(match[3]) * (match[2] === '-' ? -1 : 1);
      return match[1] + ',' + im;
    })(), /^2\.99999999999 \+ 3\.99999999998i$/);

    /* 三角函数与双曲函数 */
    expectEqual('cx-sin', '0,1', '1.17520119364i');
    expectEqual('cx-sin', '1,0', '0.841470984808');
    expectEqual('cx-sin', '0,0', '0');
    expectEqual('cx-cos', '0,1', '1.54308063482');
    expectEqual('cx-cos', '1,0', '0.540302305868');
    expectEqual('cx-tan', '0,0', '0');
    expectEqual('cx-tan', '1,0', '1.55740772465');
    expectThrow('cx-tan', '1.5707963267948966,0', /无定义|极点/);
    expectEqual('cx-sinh', '1,0', '1.17520119364');
    expectEqual('cx-sinh', '0,1', '0.841470984808i');
    expectEqual('cx-cosh', '0,1', '0.540302305868');
    expectEqual('cx-cosh', '1,0', '1.54308063482');
    expectEqual('cx-tanh', '1,0', '0.761594155956');
    expectEqual('cx-tanh', '0,0', '0');
    expectThrow('cx-tanh', '0,1.5707963267948966', /无定义|极点/);
    expectThrow('cx-sin', '1,800', /709/);
    expectThrow('cx-tan', '1,400', /354/);
    expectThrow('cx-tanh', '400,1', /354/);

    /* 反正弦主分支与边界 */
    expectEqual('cx-asin', '0,0', '0');
    expectEqual('cx-asin', '2,0', '1.57079632679 - 1.31695789692i');
    expectEqual('cx-asin', '0,1', '0.88137358702i');
    expectMatch('cx-asin', '-2,0', /^-1\.57079632679 \+ 1\.31695789692i$/);
    expectMatch('cx-sin', (function () {
      var value = run('cx-asin', '0.5,0');
      return value + ',0';
    })(), /^0\.5$/);

    /* 通用输入校验 */
    expectThrow('cx-add', '', /不能为空/);
    expectThrow('cx-add', '3,4,1', /需要 4 个数字/);
    expectThrow('cx-add', '3,4,1,x', /不是有效数字/);
    expectThrow('cx-add', '1e999,0,0,0', /超出可计算范围/);
    expectThrow('cx-add', '3,4,,1', /不能为空/);
    expectThrow('cx-conj', '1,2,3', /需要 2 个数字/);

    var total = passed + failed;
    if (failed === 0) {
      console.log('complex.js 自测通过：' + passed + '/' + total);
    } else {
      console.error('complex.js 自测失败：' + failed + ' 项未通过（共 ' + total + ' 项）');
      if (typeof process !== 'undefined') process.exitCode = 1;
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
