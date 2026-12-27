/* design.js - 设计换算工具集
 * 浏览器经典脚本，无外部依赖；不访问网络，不操作 DOM。
 * 通过已有的全局 add(id, cat, name, desc, sample, actions) 注册 8 个 design 分类工具（id 前缀 ds-）。
 * 直接运行 node design.js 会执行内置自测。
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

  /* 圆角简写：解析 1~4 个非负数，空格或英文逗号分隔 */
  function parseCorners(input) {
    var text = String(input == null ? '' : input).trim();
    if (!text) fail('输入不能为空');
    if (/[，、;；]/.test(text)) fail('请使用空格或英文逗号分隔');
    var tokens = text.split(/[\s,]+/);
    if (tokens.length < 1 || tokens.length > 4) {
      fail('需要 1~4 个圆角值，实际输入 ' + tokens.length + ' 个');
    }
    return tokens.map(function (token, index) {
      var item = token.trim();
      if (!item) fail('第 ' + (index + 1) + ' 个圆角值不能为空');
      if (!NUMBER_PATTERN.test(item)) fail('第 ' + (index + 1) + ' 个圆角值不是有效数字：' + item);
      var value = Number(item);
      if (!isFinite(value)) fail('第 ' + (index + 1) + ' 个圆角值超出可计算范围');
      if (value < 0) fail('第 ' + (index + 1) + ' 个圆角值不能为负数');
      return value;
    });
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function integer(value, label) {
    if (typeof value !== 'number' || !isFinite(value) || value !== Math.floor(value)) {
      fail(label + '必须是整数');
    }
    return value;
  }

  /* 设计换算保留 4 位小数足够；去掉多余的 0，整数不带小数点 */
  function fmt(value, label) {
    if (typeof value !== 'number' || !isFinite(value)) {
      fail((label || '计算结果') + '超出可计算范围');
    }
    return String(Number(value.toFixed(4)));
  }

  var GOLDEN = (1 + Math.sqrt(5)) / 2;
  var MM_PER_INCH = 25.4;

  /* ---------- 1. 像素与 rem 双向换算 ---------- */

  add('ds-rem', 'design', '像素与 rem 换算', '输入数值、根字号 px，英文逗号分隔（转 px 时数值为 rem）', '24,16', {
    '转 rem': function (s) {
      var v = parseList(s, ['数值', '根字号']);
      positive(v[1], '根字号');
      return fmt(v[0]) + 'px = ' + fmt(v[0] / v[1]) + 'rem';
    },
    '转 px': function (s) {
      var v = parseList(s, ['数值', '根字号']);
      positive(v[1], '根字号');
      return fmt(v[0]) + 'rem = ' + fmt(v[0] * v[1]) + 'px';
    }
  });

  /* ---------- 2. 像素与 vw 双向换算 ---------- */

  add('ds-vw', 'design', '像素与 vw 换算', '输入数值、视口宽 px，英文逗号分隔（转 px 时数值为 vw）', '24,1440', {
    '转 vw': function (s) {
      var v = parseList(s, ['数值', '视口宽']);
      positive(v[1], '视口宽');
      return fmt(v[0]) + 'px = ' + fmt(v[0] / v[1] * 100) + 'vw';
    },
    '转 px': function (s) {
      var v = parseList(s, ['数值', '视口宽']);
      positive(v[1], '视口宽');
      return fmt(v[0]) + 'vw = ' + fmt(v[0] / 100 * v[1]) + 'px';
    }
  });

  /* ---------- 3. PPI 计算 ---------- */

  add('ds-ppi', 'design', 'PPI 计算', '输入宽 px、高 px、对角线英寸，英文逗号分隔', '1920,1080,24', {
    '计算 PPI': function (s) {
      var v = parseList(s, ['宽', '高', '对角线英寸']);
      positive(v[0], '宽');
      positive(v[1], '高');
      positive(v[2], '对角线英寸');
      var diagonal = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
      return '对角线像素：' + fmt(diagonal, '对角线像素') + '，PPI：' + fmt(diagonal / v[2], 'PPI');
    }
  });

  /* ---------- 4. 印刷毫米与像素双向换算 ---------- */

  add('ds-print', 'design', '印刷毫米与像素换算', '输入数值、DPI，英文逗号分隔（毫米转像素填毫米，像素转毫米填像素）', '210,300', {
    '毫米转像素': function (s) {
      var v = parseList(s, ['毫米', 'DPI']);
      nonNegative(v[0], '毫米');
      positive(v[1], 'DPI');
      return fmt(v[0]) + 'mm = ' + fmt(v[0] / MM_PER_INCH * v[1]) + 'px';
    },
    '像素转毫米': function (s) {
      var v = parseList(s, ['像素', 'DPI']);
      nonNegative(v[0], '像素');
      positive(v[1], 'DPI');
      return fmt(v[0]) + 'px = ' + fmt(v[0] / v[1] * MM_PER_INCH) + 'mm';
    }
  });

  /* ---------- 5. 按比例缩放宽高 ---------- */

  add('ds-scale', 'design', '按比例缩放宽高', '输入宽 px、高 px、倍率，英文逗号分隔', '800,600,0.5', {
    '缩放': function (s) {
      var v = parseList(s, ['宽', '高', '倍率']);
      positive(v[0], '宽');
      positive(v[1], '高');
      positive(v[2], '倍率');
      return '宽：' + fmt(v[0] * v[2]) + 'px，高：' + fmt(v[1] * v[2]) + 'px';
    }
  });

  /* ---------- 6. 栅格列宽 ---------- */

  add('ds-grid', 'design', '栅格列宽计算', '输入总宽 px、列数、列间距 px，英文逗号分隔', '1200,12,24', {
    '计算列宽': function (s) {
      var v = parseList(s, ['总宽', '列数', '列间距']);
      positive(v[0], '总宽');
      integer(v[1], '列数');
      positive(v[1], '列数');
      nonNegative(v[2], '列间距');
      var width = (v[0] - (v[1] - 1) * v[2]) / v[1];
      if (!(width > 0)) fail('列间距过大，列宽不是正数，请检查输入');
      return '列宽：' + fmt(width) + 'px';
    }
  });

  /* ---------- 7. 黄金比例分割 ---------- */

  add('ds-golden', 'design', '黄金比例分割', '输入总长度（任意单位）', '100', {
    '分割': function (s) {
      var v = parseList(s, ['总长度']);
      positive(v[0], '总长度');
      var long = v[0] * GOLDEN / (GOLDEN + 1);
      return '较长：' + fmt(long) + '，较短：' + fmt(v[0] - long) + '，比例：' + fmt(GOLDEN) + ' : 1';
    }
  });

  /* ---------- 8. CSS 圆角简写展开 ---------- */

  add('ds-radius', 'design', 'CSS圆角简写展开', '输入 1~4 个圆角值，空格或英文逗号分隔，按 CSS 简写规则补全四角', '8 16 24', {
    '展开': function (s) {
      var v = parseCorners(s);
      /* CSS 规则：缺省右下同左上，缺省左下同右上 */
      var corners = [
        v[0],
        v.length > 1 ? v[1] : v[0],
        v.length > 2 ? v[2] : v[0],
        v.length > 3 ? v[3] : (v.length > 1 ? v[1] : v[0])
      ];
      return '左上：' + fmt(corners[0]) + 'px，右上：' + fmt(corners[1]) +
        'px，右下：' + fmt(corners[2]) + 'px，左下：' + fmt(corners[3]) + 'px';
    }
  });

  /* ---------- Node 自测（node design.js） ---------- */

  function selfTest() {
    var passed = 0;
    var failed = 0;

    function run(id, action, input) {
      if (!collected[id]) throw new Error('未注册工具：' + id);
      if (typeof collected[id][action] !== 'function') throw new Error('未注册动作：' + id + ' / ' + action);
      return collected[id][action](input);
    }

    function expect(id, action, input, expected) {
      try {
        var actual = run(id, action, input);
        if (actual === expected) {
          passed += 1;
          return;
        }
        failed += 1;
        console.error('失败 ' + id + ' / ' + action + '("' + input + '")：期望 ' + expected + '，实际 ' + actual);
      } catch (error) {
        failed += 1;
        console.error('失败 ' + id + ' / ' + action + '("' + input + '")：意外抛错 ' + error.message);
      }
    }

    function expectThrow(id, action, input, pattern) {
      try {
        run(id, action, input);
        failed += 1;
        console.error('失败 ' + id + ' / ' + action + '("' + input + '")：应当抛错但没有');
      } catch (error) {
        if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && (!pattern || pattern.test(error.message))) {
          passed += 1;
          return;
        }
        failed += 1;
        console.error('失败 ' + id + ' / ' + action + '("' + input + '")：错误信息不符合预期 ' + (error && error.message));
      }
    }

    // 正常计算
    expect('ds-rem', '转 rem', '24,16', '24px = 1.5rem');
    expect('ds-rem', '转 px', '1.5,16', '1.5rem = 24px');
    expect('ds-vw', '转 vw', '24,1440', '24px = 1.6667vw');
    expect('ds-vw', '转 px', '24,1440', '24vw = 345.6px');
    expect('ds-ppi', '计算 PPI', '1920,1080,24', '对角线像素：2202.9072，PPI：91.7878');
    expect('ds-print', '毫米转像素', '210,300', '210mm = 2480.315px');
    expect('ds-print', '像素转毫米', '210,300', '210px = 17.78mm');
    expect('ds-scale', '缩放', '800,600,0.5', '宽：400px，高：300px');
    expect('ds-grid', '计算列宽', '1200,12,24', '列宽：78px');
    expect('ds-golden', '分割', '100', '较长：61.8034，较短：38.1966，比例：1.618 : 1');
    expect('ds-radius', '展开', '8 16 24', '左上：8px，右上：16px，右下：24px，左下：16px');
    expect('ds-radius', '展开', '8', '左上：8px，右上：8px，右下：8px，左下：8px');
    expect('ds-radius', '展开', '8 16', '左上：8px，右上：16px，右下：8px，左下：16px');
    expect('ds-radius', '展开', '1,2,3,4', '左上：1px，右上：2px，右下：3px，左下：4px');

    // 非法输入与非法结果
    expectThrow('ds-rem', '转 rem', '', /不能为空/);
    expectThrow('ds-rem', '转 rem', 'abc,16', /不是有效数字/);
    expectThrow('ds-rem', '转 rem', '24，16', /英文逗号/);
    expectThrow('ds-rem', '转 rem', '24', /需要 2 个数字/);
    expectThrow('ds-rem', '转 rem', '24,0', /必须大于 0/);
    expectThrow('ds-rem', '转 rem', '1e999,16', /超出可计算范围/);
    expectThrow('ds-vw', '转 vw', '24,0', /必须大于 0/);
    expectThrow('ds-ppi', '计算 PPI', '1920,1080,-24', /必须大于 0/);
    expectThrow('ds-print', '毫米转像素', '-210,300', /不能为负数/);
    expectThrow('ds-print', '像素转毫米', '210,0', /必须大于 0/);
    expectThrow('ds-scale', '缩放', '800,600,0', /倍率必须大于 0/);
    expectThrow('ds-grid', '计算列宽', '1200,12.5,24', /整数/);
    expectThrow('ds-grid', '计算列宽', '1200,4,400', /列间距过大/);
    expectThrow('ds-radius', '展开', '8 16 24 32 40', /1~4 个/);
    expectThrow('ds-radius', '展开', '-8', /不能为负数/);
    expectThrow('ds-radius', '展开', '8；16', /空格或英文逗号/);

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
