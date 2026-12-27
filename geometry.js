/* geometry.js - 几何计算工具集
 * 浏览器经典脚本，无外部依赖；不访问网络，不操作 DOM。
 * 通过已有的全局 add(id, cat, name, desc, sample, actions) 注册 16 个 geo 分类工具。
 * 直接运行 node geometry.js 会执行内置自测。
 */
(function (root) {
  'use strict';

  var collected = {};
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = actions; // Node 自测时的本地收集器
  };

  /* ---------- 共享辅助函数 ---------- */

  /* 只接受普通十进制数字（可带正负号、小数点、科学计数法） */
  var NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) {
    throw new Error(message);
  }

  /* 解析逗号分隔的数字串，严格校验个数、格式与有限性 */
  function parseList(input, labels) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    if (/[，、;；]/.test(text)) fail('请使用英文逗号分隔');
    var parts = text.split(',');
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (part, index) {
      var token = part.trim();
      if (!token) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不能为空');
      if (!NUMBER_PATTERN.test(token)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）不是有效数字：' + token);
      var value = Number(token);
      if (!isFinite(value)) fail('第 ' + (index + 1) + ' 项（' + labels[index] + '）超出可计算范围');
      return value;
    });
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (!(value >= 0)) fail(label + '不能为负数');
    return value;
  }

  function finite(value, label) {
    if (!isFinite(value)) fail(label + '结果不是有限数字，请检查输入范围');
    return value;
  }

  function format(value) {
    if (!isFinite(value)) fail('计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    return String(Number(value.toPrecision(12)));
  }

  function report(pairs) {
    return pairs.map(function (pair) {
      return pair[0] + '：' + format(pair[1]);
    }).join('，');
  }

  /* ---------- 平面图形 ---------- */

  add('geo-circle', 'geo', '圆形计算', '输入半径，计算周长与面积', '3', {
    '计算': function (s) {
      var r = positive(parseList(s, ['半径'])[0], '半径');
      return report([
        ['周长', finite(2 * Math.PI * r, '周长')],
        ['面积', finite(Math.PI * r * r, '面积')]
      ]);
    }
  });

  add('geo-rect', 'geo', '矩形计算', '输入宽,高，计算周长与面积', '3,4', {
    '计算': function (s) {
      var v = parseList(s, ['宽', '高']);
      var w = positive(v[0], '宽');
      var h = positive(v[1], '高');
      return report([
        ['周长', finite(2 * (w + h), '周长')],
        ['面积', finite(w * h, '面积')]
      ]);
    }
  });

  add('geo-triangle', 'geo', '三角形计算', '输入三边 a,b,c，计算周长与面积', '3,4,5', {
    '计算': function (s) {
      var v = parseList(s, ['边 a', '边 b', '边 c']);
      var a = positive(v[0], '边 a');
      var b = positive(v[1], '边 b');
      var c = positive(v[2], '边 c');
      if (a + b <= c || a + c <= b || b + c <= a) {
        fail('三边无法构成三角形：任意两边之和必须大于第三边');
      }
      var perimeter = finite(a + b + c, '周长');
      var p = perimeter / 2;
      var area = Math.sqrt(Math.max(0, p * (p - a) * (p - b) * (p - c)));
      return report([['周长', perimeter], ['面积', finite(area, '面积')]]);
    }
  });

  add('geo-right-triangle', 'geo', '直角三角形计算', '输入两条直角边 a,b，计算斜边、周长与面积', '3,4', {
    '计算': function (s) {
      var v = parseList(s, ['直角边 a', '直角边 b']);
      var a = positive(v[0], '直角边 a');
      var b = positive(v[1], '直角边 b');
      var c = Math.hypot(a, b);
      return report([
        ['斜边', finite(c, '斜边')],
        ['周长', finite(a + b + c, '周长')],
        ['面积', finite(a * b / 2, '面积')]
      ]);
    }
  });

  add('geo-trapezoid', 'geo', '梯形计算', '输入上底,下底,高，计算中位线与面积', '2,4,3', {
    '计算': function (s) {
      var v = parseList(s, ['上底', '下底', '高']);
      var a = nonNegative(v[0], '上底');
      var b = nonNegative(v[1], '下底');
      var h = positive(v[2], '高');
      var middle = (a + b) / 2;
      return report([
        ['中位线', finite(middle, '中位线')],
        ['面积', finite(middle * h, '面积')]
      ]);
    }
  });

  add('geo-parallelogram', 'geo', '平行四边形计算', '输入底,高，计算面积', '5,3', {
    '计算': function (s) {
      var v = parseList(s, ['底', '高']);
      var b = positive(v[0], '底');
      var h = positive(v[1], '高');
      return report([['面积', finite(b * h, '面积')]]);
    }
  });

  add('geo-rhombus', 'geo', '菱形计算', '输入两条对角线 d1,d2，计算边长与面积', '6,8', {
    '计算': function (s) {
      var v = parseList(s, ['对角线 d1', '对角线 d2']);
      var d1 = positive(v[0], '对角线 d1');
      var d2 = positive(v[1], '对角线 d2');
      return report([
        ['边长', finite(Math.hypot(d1, d2) / 2, '边长')],
        ['面积', finite(d1 * d2 / 2, '面积')]
      ]);
    }
  });

  add('geo-polygon', 'geo', '正多边形计算', '输入边数 n,边长 s，计算周长与面积', '6,2', {
    '计算': function (s) {
      var v = parseList(s, ['边数 n', '边长 s']);
      var n = v[0];
      var side = positive(v[1], '边长 s');
      if (n < 3 || n % 1 !== 0) fail('边数 n 必须是大于等于 3 的整数');
      var perimeter = finite(n * side, '周长');
      var apothem = side / (2 * Math.tan(Math.PI / n));
      return report([
        ['周长', perimeter],
        ['面积', finite(perimeter * apothem / 2, '面积')]
      ]);
    }
  });

  add('geo-sector', 'geo', '扇形计算', '输入半径 r,圆心角 θ（度），计算弧长与面积', '2,90', {
    '计算': function (s) {
      var v = parseList(s, ['半径 r', '圆心角 θ']);
      var r = positive(v[0], '半径 r');
      var angle = v[1];
      if (!(angle > 0) || angle > 360) fail('圆心角 θ 必须在 (0, 360] 度之间');
      return report([
        ['弧长', finite(Math.PI * r * angle / 180, '弧长')],
        ['面积', finite(Math.PI * r * r * angle / 360, '面积')]
      ]);
    }
  });

  /* ---------- 立体图形 ---------- */

  add('geo-sphere', 'geo', '球体计算', '输入半径，计算表面积与体积', '1', {
    '计算': function (s) {
      var r = positive(parseList(s, ['半径'])[0], '半径');
      return report([
        ['表面积', finite(4 * Math.PI * r * r, '表面积')],
        ['体积', finite(4 * Math.PI * r * r * r / 3, '体积')]
      ]);
    }
  });

  add('geo-cuboid', 'geo', '长方体计算', '输入长,宽,高，计算表面积与体积', '2,3,4', {
    '计算': function (s) {
      var v = parseList(s, ['长', '宽', '高']);
      var a = positive(v[0], '长');
      var b = positive(v[1], '宽');
      var c = positive(v[2], '高');
      return report([
        ['表面积', finite(2 * (a * b + b * c + a * c), '表面积')],
        ['体积', finite(a * b * c, '体积')]
      ]);
    }
  });

  add('geo-cylinder', 'geo', '圆柱计算', '输入底面半径 r,高 h，计算侧面积、表面积与体积', '1,2', {
    '计算': function (s) {
      var v = parseList(s, ['底面半径 r', '高 h']);
      var r = positive(v[0], '底面半径 r');
      var h = positive(v[1], '高 h');
      return report([
        ['侧面积', finite(2 * Math.PI * r * h, '侧面积')],
        ['表面积', finite(2 * Math.PI * r * (r + h), '表面积')],
        ['体积', finite(Math.PI * r * r * h, '体积')]
      ]);
    }
  });

  add('geo-cone', 'geo', '圆锥计算', '输入底面半径 r,高 h，计算母线、侧面积、表面积与体积', '3,4', {
    '计算': function (s) {
      var v = parseList(s, ['底面半径 r', '高 h']);
      var r = positive(v[0], '底面半径 r');
      var h = positive(v[1], '高 h');
      var slant = Math.hypot(r, h);
      return report([
        ['母线', finite(slant, '母线')],
        ['侧面积', finite(Math.PI * r * slant, '侧面积')],
        ['表面积', finite(Math.PI * r * (r + slant), '表面积')],
        ['体积', finite(Math.PI * r * r * h / 3, '体积')]
      ]);
    }
  });

  add('geo-frustum', 'geo', '圆台计算', '输入上底半径 r1,下底半径 r2,高 h，计算母线、侧面积、表面积与体积', '3,1,4', {
    '计算': function (s) {
      var v = parseList(s, ['上底半径 r1', '下底半径 r2', '高 h']);
      var r1 = nonNegative(v[0], '上底半径 r1');
      var r2 = nonNegative(v[1], '下底半径 r2');
      var h = positive(v[2], '高 h');
      var slant = Math.hypot(r1 - r2, h);
      var lateral = Math.PI * (r1 + r2) * slant;
      return report([
        ['母线', finite(slant, '母线')],
        ['侧面积', finite(lateral, '侧面积')],
        ['表面积', finite(Math.PI * (r1 * r1 + r2 * r2) + lateral, '表面积')],
        ['体积', finite(Math.PI * h * (r1 * r1 + r1 * r2 + r2 * r2) / 3, '体积')]
      ]);
    }
  });

  /* ---------- 坐标几何 ---------- */

  add('geo-distance', 'geo', '两点距离', '输入 x1,y1,x2,y2，计算两点间距离', '0,0,3,4', {
    '计算': function (s) {
      var v = parseList(s, ['x1', 'y1', 'x2', 'y2']);
      return report([['距离', finite(Math.hypot(v[2] - v[0], v[3] - v[1]), '距离')]]);
    }
  });

  add('geo-point-line', 'geo', '点到直线距离', '输入点 x0,y0 与直线上两点 x1,y1,x2,y2，计算点到直线的距离', '1,1,0,0,2,0', {
    '计算': function (s) {
      var v = parseList(s, ['x0', 'y0', 'x1', 'y1', 'x2', 'y2']);
      var dx = v[4] - v[2];
      var dy = v[5] - v[3];
      if (dx === 0 && dy === 0) fail('直线上的两点不能重合');
      var distance = Math.abs(dx * (v[1] - v[3]) - dy * (v[0] - v[2])) / Math.hypot(dx, dy);
      return report([['距离', finite(distance, '距离')]]);
    }
  });

  /* ---------- Node 自测（node geometry.js） ---------- */

  function selfTest() {
    var passed = 0;
    var failed = 0;

    function run(id, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      return collected[id]['计算'](input);
    }

    function expect(id, input, expected) {
      try {
        var actual = run(id, input);
        if (actual === expected) {
          passed += 1;
          return;
        }
        failed += 1;
        console.error('失败 ' + id + '("' + input + '")：期望 ' + expected + '，实际 ' + actual);
      } catch (error) {
        failed += 1;
        console.error('失败 ' + id + '("' + input + '")：意外抛错 ' + error.message);
      }
    }

    function expectSame(idA, inputA, idB, inputB) {
      try {
        var a = run(idA, inputA);
        var b = run(idB, inputB);
        if (a === b) {
          passed += 1;
          return;
        }
        failed += 1;
        console.error('失败 ' + idA + '("' + inputA + '") 与 ' + idB + '("' + inputB + '") 不一致：' + a + ' / ' + b);
      } catch (error) {
        failed += 1;
        console.error('失败 ' + idA + ' 与 ' + idB + '：意外抛错 ' + error.message);
      }
    }

    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        failed += 1;
        console.error('失败 ' + id + '("' + input + '")：应当抛错但没有');
      } catch (error) {
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message))) {
          passed += 1;
          return;
        }
        failed += 1;
        console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
      }
    }

    // 正常计算
    expect('geo-circle', '1', '周长：6.28318530718，面积：3.14159265359');
    expect('geo-rect', '3,4', '周长：14，面积：12');
    expect('geo-triangle', '3,4,5', '周长：12，面积：6');
    expect('geo-right-triangle', '3,4', '斜边：5，周长：12，面积：6');
    expect('geo-trapezoid', '2,4,3', '中位线：3，面积：9');
    expect('geo-parallelogram', '5,3', '面积：15');
    expect('geo-rhombus', '6,8', '边长：5，面积：24');
    expect('geo-polygon', '6,2', '周长：12，面积：10.3923048454');
    expect('geo-sector', '2,90', '弧长：3.14159265359，面积：3.14159265359');
    expect('geo-sphere', '1', '表面积：12.5663706144，体积：4.18879020479');
    expect('geo-cuboid', '2,3,4', '表面积：52，体积：24');
    expect('geo-cylinder', '1,2', '侧面积：12.5663706144，表面积：18.8495559215，体积：6.28318530718');
    expect('geo-cone', '3,4', '母线：5，侧面积：47.1238898038，表面积：75.3982236862，体积：37.6991118431');
    expect('geo-distance', '0,0,3,4', '距离：5');
    expect('geo-point-line', '1,1,0,0,2,0', '距离：1');

    // 圆台退化为圆锥，以及等半径时的计算
    expectSame('geo-frustum', '0,3,4', 'geo-cone', '3,4');
    expect('geo-frustum', '2,2,3', '母线：3，侧面积：37.6991118431，表面积：62.8318530718，体积：37.6991118431');

    // 非法输入与非法结果
    expectThrow('geo-circle', '', /不能为空/);
    expectThrow('geo-circle', 'abc', /不是有效数字/);
    expectThrow('geo-circle', '-1', /必须大于 0/);
    expectThrow('geo-circle', '1,2', /需要 1 个数字/);
    expectThrow('geo-circle', '1，2', /英文逗号/);
    expectThrow('geo-circle', '1e999', /超出可计算范围/);
    expectThrow('geo-circle', '1e200', /不是有限数字/);
    expectThrow('geo-rect', '3', /需要 2 个数字/);
    expectThrow('geo-triangle', '1,1,3', /无法构成三角形/);
    expectThrow('geo-polygon', '2,1', /整数/);
    expectThrow('geo-polygon', '2.5,1', /整数/);
    expectThrow('geo-sector', '1,0', /圆心角/);
    expectThrow('geo-sector', '1,361', /圆心角/);
    expectThrow('geo-rhombus', '0,2', /必须大于 0/);
    expectThrow('geo-trapezoid', '-1,2,3', /不能为负数/);
    expectThrow('geo-trapezoid', '1,2,0', /必须大于 0/);
    expectThrow('geo-frustum', '-1,2,3', /不能为负数/);
    expectThrow('geo-distance', '0,0,Infinity,0', /不是有效数字/);
    expectThrow('geo-distance', '1e308,0,-1e308,0', /不是有限数字/);
    expectThrow('geo-point-line', '0,0,1,1,1,1', /不能重合/);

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
