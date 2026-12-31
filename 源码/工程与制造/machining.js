/* machining.js - 机械加工与齿轮传动计算（经典脚本，全局 calc 注册） */
(function (root) {
  'use strict';

  var isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  var entries = [];
  var calc = root.calc;
  if (isMain) {
    calc = function (id, cat, name, desc, sample, fn) {
      entries.push({ id: id, cat: cat, name: name, desc: desc, sample: sample, fn: fn });
    };
  }
  if (typeof calc !== 'function') throw new Error('缺少全局 calc 注册函数');

  function fail(message) { throw new Error(message); }

  function fmt(value) {
    if (!Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function positiveInteger(value, label) {
    if (!Number.isSafeInteger(value) || value <= 0) fail(label + '必须是正整数');
    return value;
  }

  function angle(value, label) {
    if (!(value > 0 && value < 90)) fail(label + '必须在 0° 到 90° 之间（不含端点）');
    return value;
  }

  /* ---------- 机械加工 ---------- */

  calc('mach-rpm', 'eng', '车削转速', '输入切削速度 m/min、工件直径 mm，英文逗号分隔；n = 1000v/(πD)', '100,20', function (v, d) {
    positive(v, '切削速度');
    positive(d, '工件直径');
    return '主轴转速 n = ' + fmt(1000 * v / (Math.PI * d)) + ' rpm';
  });

  calc('mach-cutting-speed', 'eng', '车削切削速度', '输入主轴转速 rpm、工件直径 mm，英文逗号分隔；v = πDn/1000', '1000,50', function (n, d) {
    positive(n, '主轴转速');
    positive(d, '工件直径');
    return '切削速度 v = ' + fmt(Math.PI * d * n / 1000) + ' m/min';
  });

  calc('mach-turning-feed', 'eng', '车削进给速度', '输入每转进给量 mm/r、主轴转速 rpm，英文逗号分隔；vf = fn', '0.2,1000', function (f, n) {
    positive(f, '每转进给量');
    positive(n, '主轴转速');
    return '进给速度 vf = ' + fmt(f * n) + ' mm/min';
  });

  calc('mach-turning-time', 'eng', '车削机动时间', '输入切削长度 mm、每转进给量 mm/r、主轴转速 rpm，英文逗号分隔；t = L/(fn)', '100,0.2,1000', function (l, f, n) {
    positive(l, '切削长度');
    positive(f, '每转进给量');
    positive(n, '主轴转速');
    var minutes = l / (f * n);
    return '机动时间 t = ' + fmt(minutes) + ' min（' + fmt(minutes * 60) + ' s）';
  });

  calc('mach-turning-mrr', 'eng', '车削材料去除率', '输入切削速度 m/min、每转进给量 mm/r、背吃刀量 mm，英文逗号分隔；Q = 1000vfap', '120,0.2,2', function (v, f, ap) {
    positive(v, '切削速度');
    positive(f, '每转进给量');
    positive(ap, '背吃刀量');
    var q = 1000 * v * f * ap;
    return '材料去除率 Q = ' + fmt(q) + ' mm³/min（' + fmt(q / 1000) + ' cm³/min）';
  });

  calc('mach-milling-feed', 'eng', '铣削进给速度', '输入每齿进给量 mm/z、铣刀齿数、主轴转速 rpm，英文逗号分隔；vf = fz·z·n', '0.1,4,1000', function (fz, z, n) {
    positive(fz, '每齿进给量');
    positiveInteger(z, '铣刀齿数');
    positive(n, '主轴转速');
    return '进给速度 vf = ' + fmt(fz * z * n) + ' mm/min';
  });

  calc('mach-milling-mrr', 'eng', '铣削材料去除率', '输入切削宽度 mm、背吃刀量 mm、进给速度 mm/min，英文逗号分隔；Q = ae·ap·vf', '10,2,300', function (ae, ap, vf) {
    positive(ae, '切削宽度');
    positive(ap, '背吃刀量');
    positive(vf, '进给速度');
    var q = ae * ap * vf;
    return '材料去除率 Q = ' + fmt(q) + ' mm³/min（' + fmt(q / 1000) + ' cm³/min）';
  });

  calc('mach-drilling-mrr', 'eng', '钻孔材料去除率', '输入钻头直径 mm、每转进给量 mm/r、主轴转速 rpm，英文逗号分隔；Q = πD²fn/4', '10,0.2,800', function (d, f, n) {
    positive(d, '钻头直径');
    positive(f, '每转进给量');
    positive(n, '主轴转速');
    var q = Math.PI * d * d / 4 * f * n;
    return '材料去除率 Q = ' + fmt(q) + ' mm³/min（' + fmt(q / 1000) + ' cm³/min）';
  });

  calc('mach-grinding-speed', 'eng', '磨削线速度', '输入砂轮直径 mm、主轴转速 rpm，英文逗号分隔；v = πDn/60000', '300,1500', function (d, n) {
    positive(d, '砂轮直径');
    positive(n, '主轴转速');
    return '砂轮线速度 vs = ' + fmt(Math.PI * d * n / 60000) + ' m/s';
  });

  calc('mach-surface-roughness', 'eng', '理论表面粗糙度', '输入每转进给量 mm/r、刀尖圆弧半径 mm，英文逗号分隔；Rz = 1000f²/(8r)', '0.2,0.8', function (f, r) {
    positive(f, '每转进给量');
    positive(r, '刀尖圆弧半径');
    return '理论表面粗糙度 Rz = ' + fmt(1000 * f * f / (8 * r)) + ' μm';
  });

  /* ---------- 齿轮传动 ---------- */

  calc('mach-gear-pitch-dia', 'eng', '齿轮分度圆直径', '输入模数 mm、齿数，英文逗号分隔；d = mz', '2,20', function (m, z) {
    positive(m, '模数');
    positiveInteger(z, '齿数');
    return '分度圆直径 d = ' + fmt(m * z) + ' mm';
  });

  calc('mach-gear-tip-dia', 'eng', '齿轮齿顶圆直径', '输入模数 mm、齿数，英文逗号分隔；da = m(z+2)', '2,20', function (m, z) {
    positive(m, '模数');
    positiveInteger(z, '齿数');
    return '齿顶圆直径 da = ' + fmt(m * (z + 2)) + ' mm';
  });

  calc('mach-gear-root-dia', 'eng', '齿轮齿根圆直径', '输入模数 mm、齿数，英文逗号分隔；df = m(z-2.5)', '2,20', function (m, z) {
    positive(m, '模数');
    positiveInteger(z, '齿数');
    if (z < 3) fail('齿数必须不小于 3（保证齿根圆直径为正值）');
    return '齿根圆直径 df = ' + fmt(m * (z - 2.5)) + ' mm';
  });

  calc('mach-gear-center', 'eng', '齿轮标准中心距', '输入模数 mm、主动轮齿数、从动轮齿数，英文逗号分隔；a = m(z1+z2)/2', '2,20,40', function (m, z1, z2) {
    positive(m, '模数');
    positiveInteger(z1, '主动轮齿数');
    positiveInteger(z2, '从动轮齿数');
    return '标准中心距 a = ' + fmt(m * (z1 + z2) / 2) + ' mm';
  });

  calc('mach-gear-ratio', 'eng', '齿轮传动比', '输入主动轮齿数、从动轮齿数，英文逗号分隔；i = z2/z1', '20,40', function (z1, z2) {
    positiveInteger(z1, '主动轮齿数');
    positiveInteger(z2, '从动轮齿数');
    return '传动比 i = ' + fmt(z2 / z1) + '（无量纲）';
  });

  calc('mach-gear-output-speed', 'eng', '从动轮转速', '输入主动轮转速 rpm、主动轮齿数、从动轮齿数，英文逗号分隔；n2 = n1·z1/z2', '1500,20,40', function (n1, z1, z2) {
    positive(n1, '主动轮转速');
    positiveInteger(z1, '主动轮齿数');
    positiveInteger(z2, '从动轮齿数');
    return '从动轮转速 n2 = ' + fmt(n1 * z1 / z2) + ' rpm';
  });

  calc('mach-gear-output-torque', 'eng', '从动轮转矩', '输入主动轮转矩 N·m、主动轮齿数、从动轮齿数、传动效率（0~1），英文逗号分隔；T2 = T1·z2/z1·η', '100,20,40,0.9', function (t1, z1, z2, eta) {
    positive(t1, '主动轮转矩');
    positiveInteger(z1, '主动轮齿数');
    positiveInteger(z2, '从动轮齿数');
    if (!(eta > 0 && eta <= 1)) fail('传动效率必须大于 0 且不大于 1');
    return '从动轮转矩 T2 = ' + fmt(t1 * z2 / z1 * eta) + ' N·m';
  });

  calc('mach-gear-circular-pitch', 'eng', '齿轮分度圆齿距', '输入模数 mm，英文逗号分隔；p = πm', '2', function (m) {
    positive(m, '模数');
    return '分度圆齿距 p = ' + fmt(Math.PI * m) + ' mm';
  });

  calc('mach-gear-base-pitch', 'eng', '齿轮基圆齿距', '输入模数 mm、压力角 °，英文逗号分隔；pb = πm·cosα', '2,20', function (m, alpha) {
    positive(m, '模数');
    angle(alpha, '压力角');
    return '基圆齿距 pb = ' + fmt(Math.PI * m * Math.cos(alpha * Math.PI / 180)) + ' mm';
  });

  calc('mach-helical-center', 'eng', '斜齿轮中心距', '输入法向模数 mm、主动轮齿数、从动轮齿数、螺旋角 °，英文逗号分隔；a = mn(z1+z2)/(2cosβ)', '2,20,40,15', function (mn, z1, z2, beta) {
    positive(mn, '法向模数');
    positiveInteger(z1, '主动轮齿数');
    positiveInteger(z2, '从动轮齿数');
    angle(beta, '螺旋角');
    return '中心距 a = ' + fmt(mn * (z1 + z2) / (2 * Math.cos(beta * Math.PI / 180))) + ' mm';
  });

  /* ---------- Node 自测：模拟全局 calc 的逗号数字解析 ---------- */

  function selfTest() {
    var passed = 0;
    var total = 0;

    function run(id, input) {
      var entry = null;
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].id === id) { entry = entries[i]; break; }
      }
      if (!entry) fail('未注册工具：' + id);
      var parts = String(input).split(',').map(function (s) { return s.trim(); });
      if (parts.length !== entry.fn.length) fail('参数个数不正确');
      var nums = parts.map(function (token) {
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) fail('不是有效数字：' + token);
        var number = Number(token);
        if (!Number.isFinite(number)) fail('数值超出有限范围');
        return number;
      });
      return entry.fn.apply(null, nums);
    }

    function ok(id, input, pattern) {
      total += 1;
      try {
        var output = run(id, input);
        if (typeof output === 'string' && pattern.test(output) && !/NaN|Infinity|undefined/.test(output)) {
          passed += 1;
        } else {
          console.error('失败 ' + id + '("' + input + '")：' + output);
        }
      } catch (error) {
        console.error('失败 ' + id + '("' + input + '")：意外抛错 ' + error.message);
      }
    }

    function bad(id, input, pattern) {
      total += 1;
      try {
        run(id, input);
        console.error('失败 ' + id + '("' + input + '")：应当抛出错误');
      } catch (error) {
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message))) {
          passed += 1;
        } else {
          console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
        }
      }
    }

    total += 1;
    if (entries.length === 20) passed += 1;
    else console.error('失败：应注册 20 个工具，实际 ' + entries.length);

    entries.forEach(function (entry) {
      total += 1;
      if (/^mach-/.test(entry.id) && entry.cat === 'eng' && entry.name && entry.desc && entry.fn.length > 0) {
        passed += 1;
      } else {
        console.error('失败：工具定义不完整 ' + entry.id);
      }
    });

    var samples = [
      ['mach-rpm', '100,20', /^主轴转速 n = 1591\.54943092 rpm$/],
      ['mach-cutting-speed', '1000,50', /^切削速度 v = 157\.079632679 m\/min$/],
      ['mach-turning-feed', '0.2,1000', /^进给速度 vf = 200 mm\/min$/],
      ['mach-turning-time', '100,0.2,1000', /^机动时间 t = 0\.5 min（30 s）$/],
      ['mach-turning-mrr', '120,0.2,2', /^材料去除率 Q = 48000 mm³\/min（48 cm³\/min）$/],
      ['mach-milling-feed', '0.1,4,1000', /^进给速度 vf = 400 mm\/min$/],
      ['mach-milling-mrr', '10,2,300', /^材料去除率 Q = 6000 mm³\/min（6 cm³\/min）$/],
      ['mach-drilling-mrr', '10,0.2,800', /^材料去除率 Q = 12566\.3706144 mm³\/min（12\.5663706144 cm³\/min）$/],
      ['mach-grinding-speed', '300,1500', /^砂轮线速度 vs = 23\.5619449019 m\/s$/],
      ['mach-surface-roughness', '0.2,0.8', /^理论表面粗糙度 Rz = 6\.25 μm$/],
      ['mach-gear-pitch-dia', '2,20', /^分度圆直径 d = 40 mm$/],
      ['mach-gear-tip-dia', '2,20', /^齿顶圆直径 da = 44 mm$/],
      ['mach-gear-root-dia', '2,20', /^齿根圆直径 df = 35 mm$/],
      ['mach-gear-center', '2,20,40', /^标准中心距 a = 60 mm$/],
      ['mach-gear-ratio', '20,40', /^传动比 i = 2（无量纲）$/],
      ['mach-gear-output-speed', '1500,20,40', /^从动轮转速 n2 = 750 rpm$/],
      ['mach-gear-output-torque', '100,20,40,0.9', /^从动轮转矩 T2 = 180 N·m$/],
      ['mach-gear-circular-pitch', '2', /^分度圆齿距 p = 6\.28318530718 mm$/],
      ['mach-gear-base-pitch', '2,20', /^基圆齿距 pb = 5\.90426286819 mm$/],
      ['mach-helical-center', '2,20,40,15', /^中心距 a = 62\.1165708246 mm$/]
    ];
    samples.forEach(function (row) { ok(row[0], row[1], row[2]); });

    // 定义域与非法齿数、角度、效率校验
    bad('mach-rpm', '0,20', /切削速度必须大于 0/);
    bad('mach-rpm', '100,-20', /工件直径必须大于 0/);
    bad('mach-cutting-speed', '1000,0', /工件直径必须大于 0/);
    bad('mach-turning-feed', '0,1000', /每转进给量必须大于 0/);
    bad('mach-turning-time', '100,0,1000', /每转进给量必须大于 0/);
    bad('mach-turning-mrr', '120,0.2,-2', /背吃刀量必须大于 0/);
    bad('mach-milling-feed', '0.1,4.5,1000', /铣刀齿数必须是正整数/);
    bad('mach-milling-mrr', '10,2,0', /进给速度必须大于 0/);
    bad('mach-drilling-mrr', '-10,0.2,800', /钻头直径必须大于 0/);
    bad('mach-grinding-speed', '300,0', /主轴转速必须大于 0/);
    bad('mach-surface-roughness', '0.2,0', /刀尖圆弧半径必须大于 0/);
    bad('mach-gear-pitch-dia', '2,0', /齿数必须是正整数/);
    bad('mach-gear-tip-dia', '2,20.5', /齿数必须是正整数/);
    bad('mach-gear-root-dia', '0,20', /模数必须大于 0/);
    bad('mach-gear-root-dia', '2,2', /齿数必须不小于 3/);
    bad('mach-gear-center', '2,20,-40', /从动轮齿数必须是正整数/);
    bad('mach-gear-ratio', '0,40', /主动轮齿数必须是正整数/);
    bad('mach-gear-output-speed', '1500,20,0', /从动轮齿数必须是正整数/);
    bad('mach-gear-output-torque', '100,20,40,0', /传动效率必须大于 0 且不大于 1/);
    bad('mach-gear-output-torque', '100,20,40,1.1', /传动效率必须大于 0 且不大于 1/);
    bad('mach-gear-circular-pitch', '0', /模数必须大于 0/);
    bad('mach-gear-base-pitch', '2,0', /压力角必须在 0° 到 90° 之间/);
    bad('mach-helical-center', '2,20,40,90', /螺旋角必须在 0° 到 90° 之间/);

    if (passed === total) console.log('自测通过：' + passed + '/' + total);
    else {
      console.error('自测失败：' + (total - passed) + '/' + total);
      process.exitCode = 1;
    }
  }

  if (isMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
