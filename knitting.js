/* knitting.js - 棒针 / 钩织 / 编织图解 / 毛线估算工具集（50 项）
 * 沿用 add(id, 分类, 名称, 说明, 示例, { 动作: 函数 }) 注册格式，全部注册到 life 分类，
 * id 统一以 knitting- 开头，每个工具只提供一个「计算」动作，输入为逗号分隔的数字串或图解文本，
 * 返回非空中文结果字符串；错误信息全部为中文。
 *
 * 与 textile.js 已有 sew-* 缝纫/编织工具的区分：
 *   sew-cut-piece、sew-layout-length、sew-shrinkage、sew-binding、sew-patchwork-count、
 *   sew-pillowcase、sew-fitted-sheet、sew-gather、sew-thread、sew-spool、sew-stitch-count、
 *   sew-button、sew-elastic、sew-cast-on、sew-knit-rows、sew-swatch-size、sew-yarn-weight、
 *   sew-yarn-balls、sew-decrease、sew-crochet-round 均不在此重复；
 *   本文件只做棒针成衣结构、钩织成形、编织图解读取与毛线用量估算，不含缝纫裁剪。
 *
 * 单位约定：
 *   长度 cm（线长、码 yd、盎司 oz 单独标注），重量 g（元、价格除外）；
 *   密度按每 10 cm 的针数/行数填写；百分比直接填 0~100 的数值；
 *   图解符号表：K 下针、P 上针、O 空加针（+1 针）、/ 左上二并一（-1 针）、
 *              \ 右上二并一（-1 针）、X 滑针、C 交叉针（不增减针）。
 *
 * 浏览器依赖 extras.js 提供的全局 add；直接运行 node knitting.js 执行内置自测。
 */
(function () {
  'use strict';

  var local = {};
  var register = typeof globalThis !== 'undefined' && typeof globalThis.add === 'function' ? globalThis.add : null;

  function add(id, cat, name, desc, sample, actions) {
    if (Object.prototype.hasOwnProperty.call(local, id)) throw Error('工具 ID 重复：' + id);
    local[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, actions: actions };
    if (register) register(id, cat, name, desc, sample, actions);
  }

  /* ---------- 通用：严格数字解析、格式化与校验 ---------- */

  var NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw Error(message); }

  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果超出可显示范围，请检查输入');
    var digits = d == null ? 2 : d;
    var factor = Math.pow(10, digits);
    var scaled = x * factor;
    if (!isFinite(scaled)) fail('计算结果超出可显示范围，请检查输入');
    var cleaned = Number(scaled.toPrecision(15));
    var rounded = Math.round(Math.abs(cleaned)) * (cleaned < 0 ? -1 : 1);
    var v = rounded / factor;
    if (v === 0) v = 0;
    return String(v);
  }

  function signed(x) {
    var n = Number(x);
    return n > 0 ? '+' + x : String(x);
  }

  function ceilSafe(x) {
    if (typeof x !== 'number' || !isFinite(x)) fail('计算结果超出可计算范围，请检查输入');
    var r = Math.round(x);
    if (r >= 1 && Math.abs(x - r) <= 1e-9 * Math.max(1, Math.abs(x))) return r;
    return Math.ceil(x);
  }

  function ceilRatio(a, b) { return ceilSafe(a / b); }

  /*
   * 逗号分隔的数字串：接受英文逗号、中文逗号、顿号、分号作为分隔符；
   * 严格校验参数个数、空项、数字格式（拒绝单位、中文、十六进制、Infinity 等）与有限性。
   */
  function nums(s, labels) {
    if (typeof s !== 'string') fail('输入必须是文本');
    var t = s.trim();
    if (!t) fail('输入不能为空，需要 ' + labels.length + ' 个数字（' + labels.join('、') + '）');
    var parts = t.replace(/[，、;；]/g, ',').split(',');
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际 ' + parts.length + ' 个');
    }
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var tok = parts[i].trim();
      if (!tok) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）不能为空');
      if (!NUM_RE.test(tok)) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）不是有效数字：' + tok);
      var v = Number(tok);
      if (!isFinite(v)) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）数值超出范围：' + tok);
      out.push(v);
    }
    return out;
  }

  function int(v, label, lo, hi) {
    if (!Number.isInteger(v)) fail(label + '必须是整数（当前 ' + fmt(v) + '）');
    if (!Number.isSafeInteger(v) || v < lo || v > hi) {
      fail(label + '须在 ' + lo + '~' + hi + ' 的整数范围内（当前 ' + fmt(v) + '）');
    }
    return v;
  }

  function dec(v, label, lo, hi) {
    if (!(v >= lo && v <= hi)) fail(label + '须在 ' + fmt(lo) + '~' + fmt(hi) + ' 之间（当前 ' + fmt(v) + '）');
    return v;
  }

  function safeCount(label, v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 1000000000) {
      fail(label + '过大或无效，超出可计算范围，请检查输入');
    }
    return v;
  }

  /* ---------- 通用：编织图解文本解析 ---------- */

  var SYMBOLS = [
    { tok: 'K', name: '下针', delta: 0, mirror: 'K' },
    { tok: 'P', name: '上针', delta: 0, mirror: 'P' },
    { tok: 'O', name: '空加针', delta: 1, mirror: 'O' },
    { tok: '/', name: '左上二并一', delta: -1, mirror: '\\' },
    { tok: '\\', name: '右上二并一', delta: -1, mirror: '/' },
    { tok: 'X', name: '滑针', delta: 0, mirror: 'X' },
    { tok: 'C', name: '交叉针', delta: 0, mirror: 'C' }
  ];
  var SYMBOL_MAP = {};
  for (var si = 0; si < SYMBOLS.length; si++) SYMBOL_MAP[SYMBOLS[si].tok] = SYMBOLS[si];
  var SYMBOL_TIP = 'K 下针、P 上针、O 空加针、/ 左上二并一、\\ 右上二并一、X 滑针、C 交叉针';
  var MAX_CHART_ROWS = 200;
  var MAX_CHART_COLS = 400;
  var MAX_CHART_CELLS = 20000;

  function chartRows(s) {
    if (typeof s !== 'string') fail('图解必须是文本');
    var text = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    var rawRows = text.split(/\n|;|；/);
    var rows = [];
    for (var i = 0; i < rawRows.length; i++) {
      var line = rawRows[i].trim();
      if (!line) continue;
      var toks = line.split(/[\s,，、]+/).filter(function (x) { return x !== ''; });
      if (toks.length) rows.push(toks);
      if (rows.length > MAX_CHART_ROWS) fail('图解超过 ' + MAX_CHART_ROWS + ' 行，超出处理上限，请拆分后校验');
    }
    if (!rows.length) fail('图解内容不能为空，请每行输入一行符号，符号之间用空格或逗号分隔');
    return rows;
  }

  function chartCheck(rows) {
    var total = 0;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].length > MAX_CHART_COLS) {
        fail('第 ' + (i + 1) + ' 行有 ' + rows[i].length + ' 格，超过单行 ' + MAX_CHART_COLS + ' 格上限');
      }
      total += rows[i].length;
      if (total > MAX_CHART_CELLS) fail('图解总格数超过 ' + MAX_CHART_CELLS + ' 格，超出处理上限，请拆分后校验');
      for (var j = 0; j < rows[i].length; j++) {
        if (!Object.prototype.hasOwnProperty.call(SYMBOL_MAP, rows[i][j])) {
          fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 个符号“' + rows[i][j] + '”无法识别（支持 ' + SYMBOL_TIP + '）');
        }
      }
    }
    return total;
  }

  /* ======================================================================
   * 一、棒针成衣结构（17 项）
   * ====================================================================== */

  /* 1. 换密度针数换算 */
  add('knitting-gauge-convert', 'life', '换密度针数换算',
    '原图解针数（针）,原图解行数（行）,原密度每 10 cm 针数（针）,原密度每 10 cm 行数（行）,我的密度每 10 cm 针数（针）,我的密度每 10 cm 行数（行）；换算应起针数、应织行数与成品尺寸 cm',
    '100,120,22,28,24,32', {
      '计算': function (s) {
        var v = nums(s, ['原图解针数', '原图解行数', '原针密', '原行密', '新针密', '新行密']);
        int(v[0], '原图解针数', 1, 100000);
        int(v[1], '原图解行数', 1, 100000);
        dec(v[2], '原针密', 0.5, 60);
        dec(v[3], '原行密', 0.5, 60);
        dec(v[4], '新针密', 0.5, 60);
        dec(v[5], '新行密', 0.5, 60);
        var sts = ceilSafe(v[0] * v[4] / v[2]);
        var rows = ceilSafe(v[1] * v[5] / v[3]);
        safeCount('换算针数', sts);
        safeCount('换算行数', rows);
        var w0 = v[0] * 10 / v[2], h0 = v[1] * 10 / v[3];
        var w1 = sts * 10 / v[4], h1 = rows * 10 / v[5];
        var dw = (v[4] - v[2]) / v[2] * 100, dh = (v[5] - v[3]) / v[3] * 100;
        return '应起 ' + sts + ' 针、织 ' + rows + ' 行；原图解成品约 ' + fmt(w0, 2) + '×' + fmt(h0, 2) +
          ' cm，换算后约 ' + fmt(w1, 2) + '×' + fmt(h1, 2) + ' cm（针密差 ' + signed(fmt(dw, 1)) +
          '%、行密差 ' + signed(fmt(dh, 1)) + '%）';
      }
    });

  /* 2. 成衣松量核算 */
  add('knitting-ease-fit', 'life', '成衣松量核算',
    '净胸围（cm）,成衣胸围（cm）,每 10 cm 针数（针）；算松量 cm、松量档位、松量率 %、成衣胸围针数（针）与前后片各分针数（针）',
    '90,98,22', {
      '计算': function (s) {
        var v = nums(s, ['净胸围', '成衣胸围', '每 10 cm 针数']);
        dec(v[0], '净胸围', 40, 200);
        dec(v[1], '成衣胸围', 20, 300);
        dec(v[2], '每 10 cm 针数', 0.5, 60);
        var e = v[1] - v[0], rate = e / v[0] * 100;
        var grade = e < 0 ? '负松量偏紧' : e < 4 ? '紧身' : e < 10 ? '合身' : e < 18 ? '宽松' : 'oversize 宽松';
        var rawSts = v[1] * v[2] / 10, sts = ceilSafe(rawSts);
        safeCount('成衣针数', sts);
        var each = sts % 2 === 0
          ? '前后片各 ' + (sts / 2) + ' 针'
          : '前片 ' + Math.ceil(sts / 2) + ' 针、后片 ' + Math.floor(sts / 2) + ' 针（近似均分）';
        return '松量 ' + signed(fmt(e, 2)) + ' cm（' + grade + '档），松量率 ' + signed(fmt(rate, 1)) +
          '%；成衣胸围约 ' + fmt(rawSts, 1) + ' 针，向上取整 ' + sts + ' 针，' + each + '（不计门襟）';
      }
    });

  /* 3. 插肩育克行数 */
  add('knitting-raglan-rows', 'life', '插肩育克行数',
    '育克深度（cm）,每 10 cm 行数（行）,领口起针（针）,育克末总针数（针）；插肩每加针圈加 8 针（每 2 行一次），算加针次数、所需行数与剩余平织行数（行）',
    '22,28,88,192', {
      '计算': function (s) {
        var v = nums(s, ['育克深度', '每 10 cm 行数', '领口起针', '育克末总针数']);
        dec(v[0], '育克深度', 5, 80);
        dec(v[1], '每 10 cm 行数', 1, 80);
        int(v[2], '领口起针', 8, 5000);
        int(v[3], '育克末总针数', 9, 20000);
        if (v[3] <= v[2]) fail('育克末总针数必须大于领口起针数（当前 ' + v[2] + ' → ' + v[3] + ' 针）');
        var diff = v[3] - v[2];
        if (diff % 8 !== 0) fail('育克末总针数与领口起针之差须为 8 的倍数（插肩每加针圈加 8 针），当前差 ' + diff + ' 针');
        var rounds = diff / 8;
        var available = Math.floor(v[0] * v[1] / 10 + 1e-9);
        var need = rounds * 2;
        if (available < need) {
          fail('育克深度不足：' + rounds + ' 次加针需 ' + need + ' 行，当前深度按行密只有 ' + available + ' 行，请加深育克或减少加针');
        }
        return '加针 ' + rounds + ' 次（每 2 行加 8 针，共加 ' + diff + ' 针）需 ' + need + ' 行，可织 ' +
          available + ' 行，余 ' + (available - need) + ' 行平织；育克末 ' + v[3] + ' 针';
      }
    });

  /* 4. 袖下加针排程 */
  add('knitting-sleeve-increase', 'life', '袖下加针排程',
    '每侧加针数（针）,可织总行数（行）,首尾各留平织行（行）；每加针行两侧各加 1 针，均匀排布加针行并保留首尾平织行',
    '10,40,2', {
      '计算': function (s) {
        var v = nums(s, ['每侧加针数', '可织总行数', '首尾各留平织行']);
        int(v[0], '每侧加针数', 1, 500);
        int(v[1], '可织总行数', 2, 5000);
        int(v[2], '首尾各留平织行', 0, 500);
        var k = v[0], total = v[1], buf = v[2];
        if (2 * buf + k > total) {
          fail('可织总行数不足：首尾各留 ' + buf + ' 行后需至少 ' + k + ' 行容纳 ' + k + ' 次加针，当前共 ' + total + ' 行');
        }
        if (k === 1) {
          return '两侧各加 1 针（共加 2 针）：' + (buf > 0 ? '首 ' + buf + ' 行平织，' : '') +
            '第 ' + (buf + 1) + ' 行两侧各加 1 针，其后平织至第 ' + total + ' 行';
        }
        var remaining = total - 2 * buf;
        var plain = remaining - k, gaps = k - 1;
        var q = Math.floor(plain / gaps), r = plain % gaps;
        var incRows = [], cur = buf + 1;
        for (var j = 0; j < k; j++) {
          incRows.push(cur);
          if (j === k - 1) break;
          cur += j < r ? q + 2 : q + 1;
        }
        var text = '两侧各加 ' + k + ' 针（共加 ' + (2 * k) + ' 针）：';
        if (buf > 0) text += '首 ' + buf + ' 行平织，';
        if (k <= 20) {
          text += '第 ' + incRows.join('、') + ' 行两侧各加 1 针';
        } else if (r === 0) {
          text += '加针行自第 ' + (buf + 1) + ' 行起，每个间隔 ' + (q + 1) + ' 行，末次加针在第 ' + (total - buf) + ' 行';
        } else {
          text += '加针行自第 ' + (buf + 1) + ' 行起，前 ' + r + ' 个间隔 ' + (q + 2) + ' 行、其余间隔 ' +
            (q + 1) + ' 行，末次加针在第 ' + (total - buf) + ' 行';
        }
        if (buf > 0) text += '，末 ' + buf + ' 行平织';
        return text;
      }
    });

  /* 5. 袜子后跟挑针 */
  add('knitting-sock-heel', 'life', '袜子后跟挑针',
    '袜筒总针数（针，偶数）,后跟占比（%）；后跟针数取偶数，跟片行数按同针数、每 2 行挑 1 针，算后跟针数、跟片行数、每侧挑针数、挑后总针数与回减圈数',
    '64,50', {
      '计算': function (s) {
        var v = nums(s, ['袜筒总针数', '后跟占比']);
        int(v[0], '袜筒总针数', 24, 240);
        if (v[0] % 2 !== 0) fail('袜筒总针数须为偶数（当前 ' + v[0] + ' 针）');
        dec(v[1], '后跟占比', 35, 65);
        var total = v[0], ratio = v[1];
        var heel = Math.round(total * ratio / 100 / 2) * 2;
        if (heel < 12 || heel > total - 8) {
          fail('后跟针数 ' + heel + ' 针不合理：须在 12~' + (total - 8) + ' 针之间（袜筒共 ' + total + ' 针），请调整后跟占比');
        }
        var rows = heel, pickup = rows / 2, after = total + 2 * pickup;
        return '后跟 ' + heel + ' 针（占 ' + fmt(heel / total * 100, 1) + '%），跟片织 ' + rows +
          ' 行；每侧挑 ' + pickup + ' 针，挑后共 ' + after + ' 针；每圈两侧各减 1 针，减 ' + pickup +
          ' 圈回到 ' + total + ' 针';
      }
    });

  /* 6. 袜尖减针收口 */
  add('knitting-toe-decrease', 'life', '袜尖减针收口',
    '袜尖起始总针数（针，8 的倍数）,末端留存针数（针，4 的倍数且小于起始一半）；隔行减 4 针至一半，再每行减 4 针至留存数，算减针次数、行数与缝合针数',
    '64,8', {
      '计算': function (s) {
        var v = nums(s, ['袜尖起始总针数', '末端留存针数']);
        int(v[0], '袜尖起始总针数', 16, 400);
        if (v[0] % 8 !== 0) fail('袜尖起始总针数须为 8 的倍数（当前 ' + v[0] + ' 针）');
        int(v[1], '末端留存针数', 4, 200);
        if (v[1] % 4 !== 0) fail('末端留存针数须为 4 的倍数（当前 ' + v[1] + ' 针）');
        if (v[1] >= v[0] / 2) {
          fail('末端留存针数须小于起始总针数的一半（当前 ' + v[1] + ' 针，起始一半为 ' + (v[0] / 2) + ' 针）');
        }
        var start = v[0], end = v[1];
        var r1 = start / 8, rows1 = 2 * r1 - 1, half = start / 2;
        var r2 = (half - end) / 4, totalRows = rows1 + r2;
        return '隔行减 4 针共 ' + r1 + ' 次（占 ' + rows1 + ' 行，剩 ' + half + ' 针），再每行减 4 针共 ' +
          r2 + ' 次（占 ' + r2 + ' 行，剩 ' + end + ' 针），合计 ' + totalRows + ' 行，最后前后各 ' +
          (end / 2) + ' 针缝合';
      }
    });

  /* 7. 手套拇指加针 */
  add('knitting-thumb-gusset', 'life', '手套拇指加针',
    '手掌总针数（针，偶数）,目标拇指围（针，偶数）,桥接加针（针）；起始拇指区 4 针、2 个加针点每 2 圈各加 1 针，算加针次数、占用圈数与分离后手掌针数',
    '40,18,2', {
      '计算': function (s) {
        var v = nums(s, ['手掌总针数', '目标拇指围', '桥接加针']);
        int(v[0], '手掌总针数', 16, 200);
        if (v[0] % 2 !== 0) fail('手掌总针数须为偶数（当前 ' + v[0] + ' 针）');
        int(v[1], '目标拇指围', 6, 80);
        if (v[1] % 2 !== 0) fail('目标拇指围须为偶数（当前 ' + v[1] + ' 针）');
        int(v[2], '桥接加针', 0, 12);
        var rounds = (v[1] - 4) / 2;
        var workRows = 2 * rounds - 1;
        var remain = v[0] - 4 + v[2];
        if (remain < 8) {
          fail('手掌总针数过少：分离拇指后仅剩 ' + remain + ' 针，至少需 8 针，请减小目标拇指围或增加手掌针数');
        }
        return '拇指加针 ' + rounds + ' 次（2 个加针点每 2 圈各加 1 针，共加 ' + (v[1] - 4) + ' 针，占 ' +
          workRows + ' 圈）；分离时拇指留 ' + v[1] + ' 针，桥接起 ' + v[2] + ' 针，手掌剩 ' + remain + ' 针';
      }
    });

  /* 8. 圆肩育克加针分配 */
  add('knitting-yoke-increase', 'life', '圆肩育克加针分配',
    '领口起针（针）,育克结束总针数（针）,加针圈数（圈）；把总加针量尽量均匀分到各加针圈，靠前的圈多分 1 针',
    '88,240,5', {
      '计算': function (s) {
        var v = nums(s, ['领口起针', '育克结束总针数', '加针圈数']);
        int(v[0], '领口起针', 8, 5000);
        int(v[1], '育克结束总针数', 9, 30000);
        int(v[2], '加针圈数', 1, 60);
        if (v[1] <= v[0]) fail('育克结束总针数必须大于领口起针数（当前 ' + v[0] + ' → ' + v[1] + ' 针）');
        var diff = v[1] - v[0], base = Math.floor(diff / v[2]), extra = diff % v[2];
        if (base < 1) fail('加针圈数过多：共需加 ' + diff + ' 针，无法分到 ' + v[2] + ' 圈（每圈至少加 1 针）');
        if (extra === 0) {
          return '共加 ' + diff + ' 针，分 ' + v[2] + ' 圈加完：每圈均匀加 ' + base + ' 针；育克末 ' + v[1] + ' 针';
        }
        return '共加 ' + diff + ' 针，分 ' + v[2] + ' 圈加完：前 ' + extra + ' 圈每圈均匀加 ' + (base + 1) +
          ' 针，后 ' + (v[2] - extra) + ' 圈每圈均匀加 ' + base + ' 针；育克末 ' + v[1] + ' 针';
      }
    });

  /* 9. 条纹循环排布 */
  add('knitting-stripe-plan', 'life', '条纹循环排布',
    '总行数（行）,A 色行数（行）,B 色行数（行）,起始色（1=A 色, 2=B 色）；按 A/B 交替循环算完整循环数、两色各织行数与收尾颜色',
    '37,4,2,1', {
      '计算': function (s) {
        var v = nums(s, ['总行数', 'A 色行数', 'B 色行数', '起始色']);
        int(v[0], '总行数', 1, 100000);
        int(v[1], 'A 色行数', 1, 5000);
        int(v[2], 'B 色行数', 1, 5000);
        int(v[3], '起始色', 1, 2);
        var total = v[0], a = v[1], b = v[2], start = v[3], cycle = a + b;
        var full = Math.floor(total / cycle), rem = total % cycle;
        var rowsA, rowsB;
        if (start === 1) { rowsA = full * a + Math.min(rem, a); rowsB = total - rowsA; }
        else { rowsB = full * b + Math.min(rem, b); rowsA = total - rowsB; }
        var endColor, segPos, segLen, segName;
        if (rem === 0) {
          endColor = start === 1 ? 'B' : 'A';
          segLen = endColor === 'A' ? a : b;
          segPos = segLen;
          segName = '末循环 ' + endColor + ' 段第 ' + segPos + '/' + segLen + ' 行';
        } else if (start === 1) {
          if (rem <= a) { endColor = 'A'; segPos = rem; segLen = a; }
          else { endColor = 'B'; segPos = rem - a; segLen = b; }
          segName = endColor + ' 段第 ' + segPos + '/' + segLen + ' 行';
        } else {
          if (rem <= b) { endColor = 'B'; segPos = rem; segLen = b; }
          else { endColor = 'A'; segPos = rem - b; segLen = a; }
          segName = endColor + ' 段第 ' + segPos + '/' + segLen + ' 行';
        }
        return total + ' 行按 A' + a + ' 行/B' + b + ' 行、自 ' + (start === 1 ? 'A' : 'B') + ' 色起循环：' +
          full + ' 个完整循环，A 色 ' + rowsA + ' 行、B 色 ' + rowsB + ' 行；最后一行是 ' + endColor + ' 色（' + segName + '）';
      }
    });

  /* 10. 下水定型缩水换算 */
  add('knitting-blocking-shrink', 'life', '下水定型缩水换算',
    '洗前织片宽（cm）,洗前织片高（cm）,洗后织片宽（cm）,洗后织片高（cm）,目标成品宽（cm）,目标成品高（cm）；按织片实测缩水比例反推下水前应织尺寸并报告缩水/伸长 %',
    '15,15,14.2,14.8,50,55', {
      '计算': function (s) {
        var v = nums(s, ['洗前织片宽', '洗前织片高', '洗后织片宽', '洗后织片高', '目标成品宽', '目标成品高']);
        dec(v[0], '洗前织片宽', 1, 200);
        dec(v[1], '洗前织片高', 1, 200);
        dec(v[2], '洗后织片宽', 0.5, 300);
        dec(v[3], '洗后织片高', 0.5, 300);
        dec(v[4], '目标成品宽', 1, 500);
        dec(v[5], '目标成品高', 1, 500);
        var preW = v[4] * v[0] / v[2], preH = v[5] * v[1] / v[3];
        if (preW > 1000 || preH > 1000) fail('反推的下水前尺寸超过 1000 cm，请检查缩水比例');
        function change(before, after, name) {
          var r = (before - after) / before * 100;
          if (Math.abs(r) < 0.005) return name + '不变';
          return r > 0 ? name + '缩水 ' + fmt(r, 2) + '%' : name + '伸长 ' + fmt(-r, 2) + '%';
        }
        return '按织片：' + change(v[0], v[2], '宽度') + '、' + change(v[1], v[3], '高度') +
          '；目标成品 ' + fmt(v[4], 2) + '×' + fmt(v[5], 2) + ' cm，下水前需织约 ' + fmt(preW, 2) +
          '×' + fmt(preH, 2) + ' cm';
      }
    });

  /* 11. 麻花对称排布 */
  add('knitting-cable-layout', 'life', '麻花对称排布',
    '身片总针数（针）,每组麻花占针数（针）,两组之间反针（针）,两侧边针各（针）；算可排麻花组数、组间反针数、两侧各留针数（余针须为偶数）',
    '100,8,2,2', {
      '计算': function (s) {
        var v = nums(s, ['身片总针数', '每组麻花占针数', '两组之间反针', '两侧边针各']);
        int(v[0], '身片总针数', 8, 5000);
        int(v[1], '每组麻花占针数', 2, 200);
        int(v[2], '两组之间反针', 0, 60);
        int(v[3], '两侧边针各', 0, 60);
        var total = v[0], c = v[1], g = v[2], edge = v[3];
        var minNeed = c + 2 * edge;
        var panels = Math.floor((total - 2 * edge + g) / (c + g));
        if (panels < 1) {
          fail('身片针数不足：排 1 组麻花加两侧边针至少需要 ' + minNeed + ' 针，当前 ' + total + ' 针');
        }
        var used = panels * c + (panels - 1) * g + 2 * edge;
        var leftover = total - used;
        if (leftover % 2 !== 0) {
          fail('排满 ' + panels + ' 组后余 ' + leftover + ' 针，无法左右对称分到两侧（余数须为偶数），请调整总针数或边针');
        }
        var side = edge + leftover / 2;
        var text = '可排 ' + panels + ' 组麻花共 ' + (panels * c) + ' 针';
        if (g > 0 && panels > 1) text += '，' + (panels - 1) + ' 处组间反针共 ' + ((panels - 1) * g) + ' 针';
        return text + '，两侧各 ' + side + ' 针（含边针 ' + edge + ' 针），合计 ' + total + ' 针';
      }
    });

  /* 12. 引返行分段 */
  add('knitting-short-row-split', 'life', '引返行分段',
    '需引返总针数（针）,引返次数（次）；把针数尽量均匀分到每次引返，靠前的次数多分 1 针',
    '40,6', {
      '计算': function (s) {
        var v = nums(s, ['需引返总针数', '引返次数']);
        int(v[0], '需引返总针数', 2, 5000);
        int(v[1], '引返次数', 1, 500);
        if (v[1] > v[0]) fail('引返次数不能多于引返总针数（每次至少 1 针，当前 ' + v[1] + ' 次 > ' + v[0] + ' 针）');
        var base = Math.floor(v[0] / v[1]), extra = v[0] % v[1];
        if (extra === 0) return '分 ' + v[1] + ' 次引返：每次 ' + base + ' 针，合计 ' + v[0] + ' 针';
        var text = '前 ' + extra + ' 次每次 ' + (base + 1) + ' 针';
        if (v[1] - extra > 0) text += '，后 ' + (v[1] - extra) + ' 次每次 ' + base + ' 针';
        return '分 ' + v[1] + ' 次引返：' + text + '，合计 ' + v[0] + ' 针';
      }
    });

  /* 13. 领口挑针数 */
  add('knitting-neckline-pickup', 'life', '领口挑针数',
    '前领边长（cm）,后领边长（cm）,每 10 cm 挑针数（针）,转角数（个）,每个转角加针（针）,挑针倍数（针）；算理论挑针数与按倍数向上取整后的挑针数（针）',
    '24,18,28,2,2,4', {
      '计算': function (s) {
        var v = nums(s, ['前领边长', '后领边长', '每 10 cm 挑针数', '转角数', '每个转角加针', '挑针倍数']);
        dec(v[0], '前领边长', 1, 200);
        dec(v[1], '后领边长', 1, 200);
        dec(v[2], '每 10 cm 挑针数', 1, 60);
        int(v[3], '转角数', 0, 8);
        int(v[4], '每个转角加针', 0, 10);
        int(v[5], '挑针倍数', 1, 20);
        var front = v[0] * v[2] / 10, back = v[1] * v[2] / 10, corner = v[3] * v[4];
        var raw = front + back + corner;
        if (raw > 10000) fail('理论挑针数 ' + fmt(raw, 1) + ' 针过大，请检查输入');
        var sts = ceilRatio(raw, v[5]) * v[5];
        return '理论挑针 ' + fmt(raw, 2) + ' 针（前领 ' + fmt(front, 2) + ' + 后领 ' + fmt(back, 2) +
          ' + 转角加 ' + corner + '），按 ' + v[5] + ' 针倍数向上取整为 ' + sts + ' 针';
      }
    });

  /* 14. 插肩领口分针 */
  add('knitting-raglan-neck-split', 'life', '插肩领口分针',
    '领口起针（针）,4 条插肩茎合计（针，4 的倍数且等宽）；两袖各取扣除茎针后余数的 1/8（向下取整），其余前后片平分（奇数时后片多 1 针）',
    '90,8', {
      '计算': function (s) {
        var v = nums(s, ['领口起针', '4 条插肩茎合计']);
        int(v[0], '领口起针', 12, 5000);
        int(v[1], '4 条插肩茎合计', 4, 80);
        if (v[1] % 4 !== 0) fail('4 条插肩茎合计须为 4 的倍数（当前 ' + v[1] + ' 针）');
        var rem = v[0] - v[1];
        if (rem < 8) {
          fail('领口起针过少：扣除茎针 ' + v[1] + ' 针后仅剩 ' + rem + ' 针，至少需 8 针分给前后片与两袖');
        }
        var line = v[1] / 4, sleeve = Math.floor(rem / 8), pool = rem - 2 * sleeve;
        if (sleeve < 1) fail('领口起针过少：扣除茎针后每只袖子不足 1 针，请增加起针或减少茎针');
        var back = Math.ceil(pool / 2), front = pool - back;
        return '后片 ' + back + ' 针、前片 ' + front + ' 针、两袖各 ' + sleeve + ' 针、4 条茎各 ' + line +
          ' 针（茎共 ' + v[1] + ' 针），合计 ' + v[0] + ' 针';
      }
    });

  /* 15. 口袋定位行数 */
  add('knitting-pocket-place', 'life', '口袋定位行数',
    '身片总行数（行）,底边罗纹行数（行）,袋口中心距衣底（cm，含罗纹）,袋口高（cm）,每 10 cm 行数（行）；行号自衣底第 1 行起算，给出袋口中心行与起止行号（行）',
    '180,12,28,16,28', {
      '计算': function (s) {
        var v = nums(s, ['身片总行数', '底边罗纹行数', '袋口中心距衣底', '袋口高', '每 10 cm 行数']);
        int(v[0], '身片总行数', 10, 5000);
        int(v[1], '底边罗纹行数', 0, 500);
        if (v[1] >= v[0]) fail('底边罗纹行数须小于身片总行数（当前 ' + v[1] + ' ≥ ' + v[0] + ' 行）');
        dec(v[2], '袋口中心距衣底', 0.5, 200);
        dec(v[3], '袋口高', 1, 100);
        dec(v[4], '每 10 cm 行数', 1, 80);
        var centerRow = Math.round(v[2] * v[4] / 10), pRows = Math.round(v[3] * v[4] / 10);
        if (pRows < 1) fail('袋口高太矮：按行密不足 1 行，请加大袋口高');
        var firstRow = centerRow - Math.floor(pRows / 2), lastRow = firstRow + pRows - 1;
        if (firstRow <= v[1]) {
          fail(v[1] > 0
            ? '袋口起始行为第 ' + firstRow + ' 行，落在或低于罗纹区（第 1~' + v[1] + ' 行），请上移口袋或减小袋口高度'
            : '袋口起始行为第 ' + firstRow + ' 行，须从第 1 行或之后开始，请下移口袋或减小袋口高度');
        }
        if (lastRow > v[0]) {
          fail('袋口结束行为第 ' + lastRow + ' 行，超出身片总行数 ' + v[0] + ' 行，请下移口袋或减小袋口高度');
        }
        return '口袋中心在第 ' + centerRow + ' 行（距衣底 ' + fmt(v[2], 2) + ' cm），袋口约 ' + pRows +
          ' 行：第 ' + firstRow + '~' + lastRow + ' 行（' + (v[1] > 0 ? '罗纹占第 1~' + v[1] + ' 行' : '无罗纹') + '）';
      }
    });

  /* 16. 棒针帽顶减针排布 */
  add('knitting-hat-crown', 'life', '棒针帽顶减针排布',
    '帽身总针数（针）,减针分区数（个，须整除总针数）；每区针数相同，先隔行每区减 1 针（减针圈之间夹 1 圈平织），再每行每区减 1 针，直到每区剩 1 针，算次数与圈数',
    '96,6', {
      '计算': function (s) {
        var v = nums(s, ['帽身总针数', '减针分区数']);
        int(v[0], '帽身总针数', 8, 2000);
        int(v[1], '减针分区数', 2, 20);
        if (v[0] % v[1] !== 0) {
          fail('帽身总针数须能被减针分区数整除（当前 ' + v[0] + ' ÷ ' + v[1] + ' 余 ' + (v[0] % v[1]) + ' 针）');
        }
        var q = v[0] / v[1];
        if (q < 2) fail('每个减针区至少需 2 针（当前每区 ' + q + ' 针），请减少分区数或增加帽身针数');
        var decTotal = q - 1, h = Math.floor(decTotal / 2), r = decTotal - h;
        var rows = (h > 0 ? 2 * h - 1 : 0) + r;
        var text = '分 ' + v[1] + ' 个减针区，每区 ' + q + ' 针：';
        if (h > 0) {
          text += '先隔行减 ' + v[1] + ' 针共 ' + h + ' 次（' + (2 * h - 1) + ' 圈，减针圈之间夹 1 圈平织），再每行减 ' +
            v[1] + ' 针共 ' + r + ' 次（' + r + ' 圈）';
        } else {
          text += '每行减 ' + v[1] + ' 针共 ' + r + ' 次（' + r + ' 圈）';
        }
        return text + '，共 ' + rows + ' 圈，最后剩 ' + v[1] + ' 针穿线收紧';
      }
    });

  /* 17. 圆肩育克身袖分针 */
  add('knitting-yoke-split', 'life', '圆肩育克身袖分针',
    '育克结束总针数（针）,每只袖子占育克比例（%）,每侧腋下加针（针）；算每袖暂留针数、分袖后身片针数与袖子挑织腋下后的袖圈针数（针）',
    '300,16,8', {
      '计算': function (s) {
        var v = nums(s, ['育克结束总针数', '每只袖子占比', '每侧腋下加针']);
        int(v[0], '育克结束总针数', 40, 5000);
        dec(v[1], '每只袖子占比', 5, 50);
        int(v[2], '每侧腋下加针', 0, 60);
        var total = v[0], rate = v[1], u = v[2];
        var sleeve = Math.round(total * rate / 100);
        if (sleeve < 1) {
          fail('袖子占比过小：按 ' + total + ' 针 × ' + fmt(rate, 1) + '% 计算每袖不足 1 针，请提高每只袖子占比');
        }
        var body = total - 2 * sleeve + 2 * u;
        if (body < 1) {
          fail('袖子占比过高：身片仅剩 ' + body + ' 针，请降低每只袖子占比或增加腋下加针');
        }
        return '每袖暂留 ' + sleeve + ' 针（占 ' + fmt(rate, 1) + '%），身片 ' + body + ' 针（含两侧腋下各加 ' +
          u + ' 针）；袖子挑织腋下 ' + u + ' 针后每袖 ' + (sleeve + u) + ' 针';
      }
    });

  /* ======================================================================
   * 二、钩织成形（9 项）
   * ====================================================================== */

  /* 18. 椭圆钩织圈数针数 */
  add('knitting-crochet-oval', 'life', '椭圆钩织圈数针数',
    '起针锁针数（针）,目标圈数（圈）；第 1 圈短针数为锁针数的 2 倍，之后每圈加 6 针（两端各加 3 针），算该圈针数与累计钩织针数（针）',
    '6,5', {
      '计算': function (s) {
        var v = nums(s, ['起针锁针数', '目标圈数']);
        int(v[0], '起针锁针数', 3, 200);
        int(v[1], '目标圈数', 1, 100);
        var n = v[0], r = v[1], first = 2 * n, last = first + 6 * (r - 1);
        var cum = r * first + 3 * r * (r - 1);
        safeCount('累计针数', cum);
        if (r === 1) {
          return '第 1 圈（起圈）：' + first + ' 针（起针 ' + n + ' 针 × 2），累计 ' + cum + ' 针';
        }
        return '首圈 ' + first + ' 针（起针 ' + n + ' 针 × 2），之后每圈加 6 针；第 ' + r + ' 圈 ' +
          last + ' 针，前 ' + r + ' 圈累计 ' + cum + ' 针';
      }
    });

  /* 19. 圆片加针节奏 */
  add('knitting-crochet-circle', 'life', '圆片加针节奏',
    '起圈针数（针）,每圈加针数（针，须整除起圈针数）,目标圈数（圈）；逐圈输出“几组 ×（加 1 针 + 隔几针）”的重复节奏与圈末针数（针）',
    '6,6,4', {
      '计算': function (s) {
        var v = nums(s, ['起圈针数', '每圈加针数', '目标圈数']);
        int(v[0], '起圈针数', 2, 60);
        int(v[1], '每圈加针数', 1, 60);
        int(v[2], '目标圈数', 2, 60);
        if (v[0] % v[1] !== 0) {
          fail('每圈加针数须能整除起圈针数（当前 ' + v[0] + ' ÷ ' + v[1] + ' 不能整除），否则各瓣无法等分加针');
        }
        var lines = [];
        for (var k = 2; k <= v[2]; k++) {
          var prev = v[0] + v[1] * (k - 2);
          var gaps = prev / v[1] - 1;
          var now = prev + v[1];
          lines.push('第 ' + k + ' 圈：' + v[1] + ' 组 ×（加 1 针 + 隔 ' + gaps + ' 针）→ ' + now + ' 针');
        }
        return lines.join('\n');
      }
    });

  /* 20. 玩偶球体圈数规划 */
  add('knitting-crochet-sphere', 'life', '玩偶球体圈数规划',
    '起圈针数（针）,每圈加针数（针）,加针圈数（圈）,中间平织圈数（圈）；先加针 k 圈、平织 m 圈、再对称减针 k 圈，算最大针数、总圈数与累计钩织针数（针）',
    '6,6,4,2', {
      '计算': function (s) {
        var v = nums(s, ['起圈针数', '每圈加针数', '加针圈数', '中间平织圈数']);
        int(v[0], '起圈针数', 2, 60);
        int(v[1], '每圈加针数', 1, 60);
        int(v[2], '加针圈数', 1, 60);
        int(v[3], '中间平织圈数', 0, 200);
        var S = v[0], I = v[1], k = v[2], m = v[3];
        var max = S + I * k, rounds = 1 + 2 * k + m;
        if (max > 100000) fail('最大针数 ' + max + ' 针超过 100000 针，请检查输入');
        var incSum = k * S + I * k * (k + 1) / 2;
        var decSum = k * S + I * k * (k - 1) / 2;
        var total = S + incSum + m * max + decSum;
        safeCount('累计针数', total);
        return '最大 ' + max + ' 针（加针结束时，第 ' + (1 + k) + ' 圈），共 ' + rounds + ' 圈（起圈 1 + 加针 ' +
          k + ' + 平织 ' + m + ' + 减针 ' + k + '），全程累计约 ' + total + ' 针';
      }
    });

  /* 21. 钩织帽圆片与平织 */
  add('knitting-crochet-hat', 'life', '钩织帽圆片与平织',
    '头围（cm）,每 10 cm 针数（针）,起圈针数（针）,每圈加针数（针）,帽深（cm）,每 10 cm 圈数（圈）；圆片加到帽围后平钩至帽深，算帽围针数、加针圈数、平织圈数与总圈数（圈）',
    '56,16,8,8,20,18', {
      '计算': function (s) {
        var v = nums(s, ['头围', '每 10 cm 针数', '起圈针数', '每圈加针数', '帽深', '每 10 cm 圈数']);
        dec(v[0], '头围', 30, 70);
        dec(v[1], '每 10 cm 针数', 8, 40);
        int(v[2], '起圈针数', 4, 40);
        int(v[3], '每圈加针数', 2, 30);
        dec(v[4], '帽深', 5, 50);
        dec(v[5], '每 10 cm 圈数', 5, 50);
        if (v[2] % v[3] !== 0) {
          fail('起圈针数须为每圈加针数的整数倍（当前 ' + v[2] + ' 针不能被 ' + v[3] + ' 整除）');
        }
        var raw = v[0] * v[1] / 10, max = ceilRatio(raw, v[3]) * v[3];
        if (max > 2000) fail('帽围针数 ' + max + ' 针过大，请检查输入');
        var inc = (max - v[2]) / v[3];
        if (inc < 1) {
          fail('帽围针数 ' + max + ' 针不大于起圈针数 ' + v[2] + ' 针，圆片无需也无法加针，请减小起圈针数或调整头围/密度');
        }
        var totalRounds = Math.round(v[4] * v[5] / 10);
        var minRounds = 1 + inc;
        if (totalRounds < minRounds) {
          fail('帽深不足：起圈 1 圈 + 圆片加针 ' + inc + ' 圈共需 ' + minRounds + ' 圈，当前帽深按圈密仅 ' +
            totalRounds + ' 圈，请加深帽深或减小头围/起圈针数');
        }
        var plain = totalRounds - minRounds, actual = max / v[1] * 10;
        var text = '帽围取 ' + max + ' 针（头围理论 ' + fmt(raw, 1) + ' 针，向上取整到 ' + v[3] + ' 针倍数，约 ' +
          fmt(actual, 1) + ' cm）：起圈 ' + v[2] + ' 针后圆片加针 ' + inc + ' 圈至 ' + max + ' 针（圆片共 ' +
          minRounds + ' 圈），';
        text += plain === 0 ? '无需平织，共 ' + totalRounds + ' 圈' : '再平织 ' + plain + ' 圈，共 ' + totalRounds + ' 圈';
        return text;
      }
    });

  /* 22. 祖母方格圈数针数 */
  add('knitting-crochet-granny', 'life', '祖母方格圈数针数',
    '目标边长（cm）,每圈边长增量（cm）；圈数=向上取整(目标边长÷每圈增量)，第 r 圈 12r 针（4r 组，角部 8 组、边中 4(r-2) 组），累计 6r(r+1) 针',
    '30,2.5', {
      '计算': function (s) {
        var v = nums(s, ['目标边长', '每圈边长增量']);
        dec(v[0], '目标边长', 1, 500);
        dec(v[1], '每圈边长增量', 0.2, 20);
        var r = ceilRatio(v[0], v[1]);
        if (r > 100) fail('所需圈数 ' + r + ' 圈超过 100 圈，请检查目标边长或每圈边长增量');
        if (r === 1) return '需 1 圈：第 1 圈 12 针（4 组角部花），累计 12 针';
        var sts = 12 * r, groups = 4 * r, cum = 6 * r * (r + 1);
        return '需 ' + r + ' 圈：第 ' + r + ' 圈 ' + sts + ' 针（' + groups + ' 组：角部 8 组、边中 ' +
          (4 * (r - 2)) + ' 组），前 ' + r + ' 圈累计 ' + cum + ' 针';
      }
    });

  /* 23. 拼花毯单元数与用线 */
  add('knitting-crochet-blanket', 'life', '拼花毯单元数与用线',
    '目标毯宽（cm）,目标毯长（cm）,单元花宽（cm）,单元花高（cm）,单元花用线（g/片）,拼接损耗（%）；横纵均向上取整算列数、行数、总片数、实际尺寸 cm 与总用线 g',
    '120,160,12,12,22,8', {
      '计算': function (s) {
        var v = nums(s, ['目标毯宽', '目标毯长', '单元花宽', '单元花高', '单元花用线', '拼接损耗']);
        dec(v[0], '目标毯宽', 5, 1000);
        dec(v[1], '目标毯长', 5, 1000);
        dec(v[2], '单元花宽', 0.5, 100);
        dec(v[3], '单元花高', 0.5, 100);
        dec(v[4], '单元花用线', 0.1, 1000);
        dec(v[5], '拼接损耗', 0, 50);
        var cols = ceilRatio(v[0], v[2]), rows = ceilRatio(v[1], v[3]);
        var count = cols * rows;
        if (count > 50000) fail('单元花数量 ' + count + ' 片超过 50000 片，超出估算范围，请检查尺寸');
        var actualW = cols * v[2], actualH = rows * v[3];
        var net = count * v[4], total = net * (1 + v[5] / 100);
        safeCount('总用线', total);
        return cols + ' 列 × ' + rows + ' 行 = ' + count + ' 片单元花，成品约 ' + fmt(actualW, 2) + '×' +
          fmt(actualH, 2) + ' cm（较目标 宽+' + fmt(actualW - v[0], 2) + '、高+' + fmt(actualH - v[1], 2) +
          ' cm）；净用线 ' + fmt(net, 1) + ' g，含 ' + fmt(v[5], 1) + '% 损耗共约 ' + fmt(total, 1) + ' g';
      }
    });

  /* 24. C2C 方块排布 */
  add('knitting-crochet-c2c', 'life', 'C2C 方块排布',
    '目标宽（cm）,目标高（cm）,单块边长（cm）；向上取整算列数、行数、总块数、实际尺寸 cm 与 C2C 对角行数（前段递增、中段保持、末段递减）',
    '50,35,5', {
      '计算': function (s) {
        var v = nums(s, ['目标宽', '目标高', '单块边长']);
        dec(v[0], '目标宽', 1, 500);
        dec(v[1], '目标高', 1, 500);
        dec(v[2], '单块边长', 0.5, 50);
        var cols = ceilRatio(v[0], v[2]), rows = ceilRatio(v[1], v[2]);
        if (cols > 300 || rows > 300 || cols * rows > 90000) {
          fail('方块数量 ' + cols + '×' + rows + ' 过大，超出估算范围，请检查尺寸');
        }
        var blocks = cols * rows, diag = cols + rows - 1, peak = Math.min(cols, rows), plateau = Math.abs(cols - rows);
        var text = 'C2C 方块排布：' + cols + ' 列 × ' + rows + ' 行 = ' + blocks + ' 块，成品约 ' +
          fmt(cols * v[2], 2) + '×' + fmt(rows * v[2], 2) + ' cm（较目标 宽+' + fmt(cols * v[2] - v[0], 2) +
          '、高+' + fmt(rows * v[2] - v[1], 2) + ' cm）；对角共 ' + diag + ' 行：';
        if (peak === 1) return text + '每行 1 块，逐行直织';
        if (plateau === 0) {
          return text + '前 ' + peak + ' 行逐行加 1 块，后 ' + (peak - 1) + ' 行逐行减 1 块';
        }
        return text + '前 ' + peak + ' 行逐行加 1 块（至每行 ' + peak + ' 块），随后 ' + plateau +
          ' 行每行保持 ' + peak + ' 块，最后 ' + (peak - 1) + ' 行逐行减 1 块';
      }
    });

  /* 25. 圈织条纹用线配比 */
  add('knitting-crochet-stripe-weight', 'life', '圈织条纹用线配比',
    '起圈针数（针）,每圈加针数（针，可为 0 或负数）,总圈数（圈）,A 色圈数（圈，每段）,起始色（1=A,2=B）,总用线（g）；每圈针数按等差变化，按各色累计针数占比分摊用线 g',
    '6,6,8,2,1,100', {
      '计算': function (s) {
        var v = nums(s, ['起圈针数', '每圈加针数', '总圈数', 'A 色圈数', '起始色', '总用线']);
        int(v[0], '起圈针数', 1, 2000);
        int(v[1], '每圈加针数', -50, 100);
        int(v[2], '总圈数', 1, 300);
        int(v[3], 'A 色圈数', 1, 300);
        int(v[4], '起始色', 1, 2);
        dec(v[5], '总用线', 0.1, 1000000);
        if (v[3] > v[2]) fail('A 色圈数不能多于总圈数（当前 ' + v[3] + ' 圈 > ' + v[2] + ' 圈）');
        var S = v[0], I = v[1], R = v[2], A = v[3], start = v[4], yarn = v[5], cycle = 2 * A;
        var sumA = 0, sumB = 0, countA = 0, countB = 0;
        for (var r = 1; r <= R; r++) {
          var st = S + I * (r - 1);
          if (st < 1) {
            fail('按每圈加针数计算，第 ' + r + ' 圈仅 ' + st + ' 针，每圈针数须至少为 1，请检查起圈针数与每圈加针数');
          }
          var slot = (r - 1) % cycle;
          var isA = start === 1 ? slot < A : slot >= A;
          if (isA) { sumA += st; countA++; } else { sumB += st; countB++; }
        }
        var totalSts = sumA + sumB;
        if (totalSts < 1) fail('累计针数为 0，请检查输入');
        var gA = yarn * sumA / totalSts, gB = yarn - gA;
        return '共 ' + R + ' 圈、累计 ' + totalSts + ' 针：A 色 ' + countA + ' 圈累计 ' + sumA + ' 针（' +
          fmt(sumA / totalSts * 100, 1) + '%）→ ' + fmt(gA, 2) + ' g；B 色 ' + countB + ' 圈累计 ' + sumB +
          ' 针（' + fmt(sumB / totalSts * 100, 1) + '%）→ ' + fmt(gB, 2) + ' g';
      }
    });

  /* 26. 方格钩织起针与尺寸 */
  add('knitting-crochet-filet', 'life', '方格钩织起针与尺寸',
    '图案宽度（格）,图案高度（行）,每格宽（cm）,每格高（cm）；方格钩织按每格 3 针锁针 + 1 针边针起针，算锁针数、成品尺寸 cm 与总格数（格）',
    '20,24,1,1', {
      '计算': function (s) {
        var v = nums(s, ['图案宽度', '图案高度', '每格宽', '每格高']);
        int(v[0], '图案宽度', 1, 200);
        int(v[1], '图案高度', 1, 500);
        dec(v[2], '每格宽', 0.2, 20);
        dec(v[3], '每格高', 0.2, 20);
        var chain = 3 * v[0] + 1;
        return '起 ' + chain + ' 针锁针（' + v[0] + ' 格 × 3 针 + 1 针边针），织 ' + v[1] + ' 行；成品约 ' +
          fmt(v[0] * v[2], 2) + '×' + fmt(v[1] * v[3], 2) + ' cm，共 ' + (v[0] * v[1]) + ' 格';
      }
    });
  /* ======================================================================
   * 三、编织图解与排布（9 项）
   * ====================================================================== */

  /* 27. 图解行列校验 */
  add('knitting-chart-size', 'life', '图解行列校验',
    '图解文本：每行一行，行间用换行或分号，符号间用空格/逗号分隔（支持 K、P、O、/、\\、X、C）；校验每行宽度一致，输出行数（行）×列数（针）与总格数（格）',
    'K P O /\nK O / P\nP K K \\', {
      '计算': function (s) {
        var rows = chartRows(s);
        chartCheck(rows);
        var cols = rows[0].length;
        for (var i = 1; i < rows.length; i++) {
          if (rows[i].length !== cols) {
            fail('第 ' + (i + 1) + ' 行有 ' + rows[i].length + ' 格，与第 1 行的 ' + cols + ' 格不一致');
          }
        }
        var total = rows.length * cols;
        if (rows.length === 1) return '单行图解：1 行 × ' + cols + ' 针（共 ' + total + ' 格）';
        return rows.length + ' 行 × ' + cols + ' 针（共 ' + total + ' 格），各行宽度一致';
      }
    });

  /* 28. 图解符号计数 */
  add('knitting-chart-symbols', 'life', '图解符号计数',
    '图解文本：每行一行，行间用换行或分号，符号间用空格/逗号分隔（支持 K、P、O、/、\\、X、C）；统计各符号出现次数（个）与合计符号数（个）',
    'K P O /\nK O / P', {
      '计算': function (s) {
        var rows = chartRows(s);
        var total = chartCheck(rows);
        var counts = {};
        for (var i = 0; i < rows.length; i++) {
          for (var j = 0; j < rows[i].length; j++) {
            var t = rows[i][j];
            counts[t] = (counts[t] || 0) + 1;
          }
        }
        var parts = [];
        for (var k = 0; k < SYMBOLS.length; k++) {
          var tok = SYMBOLS[k].tok;
          if (counts[tok]) parts.push(tok + '（' + SYMBOLS[k].name + '）' + counts[tok] + ' 个');
        }
        return parts.join('、') + '；合计 ' + total + ' 个符号';
      }
    });

  /* 29. 图解整行镜像 */
  add('knitting-chart-mirror', 'life', '图解整行镜像',
    '单行图解文本：符号间用空格或逗号分隔（支持 K、P、O、/、\\、X、C）；左右翻转整行顺序并互换 / 与 \\，输出镜像行（针）',
    'K O / K P \\ C', {
      '计算': function (s) {
        if (typeof s !== 'string') fail('图解必须是文本');
        if (/[\n\r;；]/.test(s)) fail('镜像只处理单行图解，请只输入一行符号（符号之间用空格或逗号分隔）');
        var line = s.replace(/^\uFEFF/, '').trim();
        if (!line) fail('图解内容不能为空，请输入一行符号（如 K O / K）');
        var toks = line.split(/[\s,，、]+/).filter(function (x) { return x !== ''; });
        if (!toks.length) fail('图解内容不能为空，请输入一行符号（如 K O / K）');
        if (toks.length > MAX_CHART_COLS) {
          fail('单行符号数 ' + toks.length + ' 超过 ' + MAX_CHART_COLS + ' 针上限，请分批处理');
        }
        for (var i = 0; i < toks.length; i++) {
          if (!Object.prototype.hasOwnProperty.call(SYMBOL_MAP, toks[i])) {
            fail('第 ' + (i + 1) + ' 个符号“' + toks[i] + '”无法识别（支持 ' + SYMBOL_TIP + '）');
          }
        }
        var out = [];
        for (var j = toks.length - 1; j >= 0; j--) out.push(SYMBOL_MAP[toks[j]].mirror);
        return '镜像行（' + toks.length + ' 针）：' + out.join(' ');
      }
    });

  /* 30. 图解逐行配平校验 */
  add('knitting-chart-width-check', 'life', '图解逐行配平校验',
    '图解文本：每行列出该行织完后的全部针法格（K/P/X/C 不增减，O 空加 1 针，/ 或 \\ 各并 1 针）；校验下行织前针数是否等于上行行末针数，输出起止针数（针）、空加/并针数（个）与逐行行末针数',
    'K O / K\nK P K K\nK O / K O\nK P K P K', {
      '计算': function (s) {
        var rows = chartRows(s);
        chartCheck(rows);
        var castOn = 0, prevAfter = 0, totalO = 0, totalDec = 0, afterList = [];
        for (var i = 0; i < rows.length; i++) {
          var cells = rows[i].length, delta = 0, o = 0, d = 0;
          for (var j = 0; j < cells; j++) {
            var info = SYMBOL_MAP[rows[i][j]];
            delta += info.delta;
            if (info.delta > 0) o++;
            else if (info.delta < 0) d++;
          }
          totalO += o;
          totalDec += d;
          var before = cells - delta;
          if (i === 0) {
            if (before < 1) {
              fail('第 1 行有 ' + cells + ' 格、净变化 ' + signed(delta) + ' 针，推得织前仅 ' + before + ' 针，起针数至少为 1');
            }
            castOn = before;
          } else if (before !== prevAfter) {
            fail('第 ' + (i + 1) + ' 行有 ' + cells + ' 格、净变化 ' + signed(delta) + ' 针，推得织前 ' + before +
              ' 针，但上一行行末为 ' + prevAfter + ' 针，行首行末不衔接（差 ' + signed(before - prevAfter) + ' 针）');
          }
          afterList.push(cells);
          prevAfter = cells;
        }
        var net = prevAfter - castOn;
        var netText = net === 0 ? '净变化 0 针' : net > 0 ? '净加 ' + net + ' 针' : '净减 ' + (-net) + ' 针';
        return '共 ' + rows.length + ' 行，配平通过：起针 ' + castOn + ' 针 → 结束 ' + prevAfter + ' 针（空加针 ' +
          totalO + ' 个、并针 ' + totalDec + ' 个，' + netText + '）；逐行行末针数：' + afterList.join(' → ') + ' 针';
      }
    });

  /* 31. 提花循环居中排布 */
  add('knitting-chart-repeat-center', 'life', '提花循环居中排布',
    '身片总针数（针）,花型循环针数（针）,单侧边针（针）；在边针以内排完整花型循环并左右居中，剩余针数（针）须为偶数',
    '120,12,1', {
      '计算': function (s) {
        var v = nums(s, ['身片总针数', '花型循环针数', '单侧边针']);
        int(v[0], '身片总针数', 2, 2000);
        int(v[1], '花型循环针数', 2, 200);
        int(v[2], '单侧边针', 0, 50);
        var usable = v[0] - 2 * v[2];
        var full = Math.floor(usable / v[1]);
        if (full < 1) {
          fail('去掉两侧边针后仅 ' + usable + ' 针，不足以排 1 组 ' + v[1] + ' 针的花型（总针数须至少为 ' + (v[1] + 2 * v[2]) + ' 针）');
        }
        var rem = usable - full * v[1];
        if (rem % 2 !== 0) {
          fail('排满 ' + full + ' 组后余 ' + rem + ' 针，无法左右对称居中（余数须为偶数），请调整总针数或换循环针数');
        }
        var base = full + ' 组完整花型共 ' + (full * v[1]) + ' 针';
        if (rem === 0) return base + '，左右各留 ' + v[2] + ' 针边针，合计 ' + v[0] + ' 针';
        return base + '，左右各留 ' + (v[2] + rem / 2) + ' 针（边针 ' + v[2] + ' 针 + 居中余针 ' +
          (rem / 2) + ' 针），合计 ' + v[0] + ' 针';
      }
    });

  /* 32. 片织图解实织行数 */
  add('knitting-chart-rs-rows', 'life', '片织图解实织行数',
    '图解标注行数（行）,是否含反面行（1=含, 0=只画正面行）；换算片织时实际要织的总行数、正面行数与反面行数（行）',
    '12,0', {
      '计算': function (s) {
        var v = nums(s, ['图解标注行数', '是否含反面行']);
        int(v[0], '图解标注行数', 1, 500);
        int(v[1], '是否含反面行', 0, 1);
        var n = v[0], actual, rs, ws, note;
        if (v[1] === 1) {
          actual = n;
          rs = Math.ceil(n / 2);
          ws = Math.floor(n / 2);
          note = '图解已含反面行，第 1 行为正面';
        } else {
          actual = 2 * n - 1;
          rs = n;
          ws = n - 1;
          note = '图解只画正面行，奇偶行交替正反面';
        }
        return '实织 ' + actual + ' 行：正面 ' + rs + ' 行、反面 ' + ws + ' 行（' + note + '）';
      }
    });

  /* 33. 配色图解用色占比 */
  add('knitting-chart-color-ratio', 'life', '配色图解用色占比',
    '配色图解文本：每行一行（换行或分号分行），每格 1~4 位中文/字母/数字作颜色标记，格间用空格或逗号分隔；要求矩形，输出各色格数（格）、占比 % 与总格数',
    'A A B B C C\nA B B B C C\nA A B B C C', {
      '计算': function (s) {
        if (typeof s !== 'string') fail('图解必须是文本');
        var text = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        var rawRows = text.split(/\n|;|；/), rows = [];
        for (var i = 0; i < rawRows.length; i++) {
          var line = rawRows[i].trim();
          if (!line) continue;
          var toks = line.split(/[\s,，、]+/).filter(function (x) { return x !== ''; });
          if (toks.length) rows.push(toks);
        }
        if (!rows.length) fail('配色图解不能为空，请每行输入一行颜色标记，标记之间用空格或逗号分隔');
        if (rows.length > 200) fail('配色图解超过 200 行，超出处理上限，请拆分后统计');
        var cols = rows[0].length;
        if (cols > MAX_CHART_COLS) {
          fail('第 1 行有 ' + cols + ' 格，超过单行 ' + MAX_CHART_COLS + ' 格上限');
        }
        var identRe = /^[A-Za-z0-9\u4e00-\u9fa5]{1,4}$/;
        var order = [], counts = {}, total = 0;
        for (i = 0; i < rows.length; i++) {
          if (rows[i].length !== cols) {
            fail('第 ' + (i + 1) + ' 行有 ' + rows[i].length + ' 格，与第 1 行的 ' + cols + ' 格不一致');
          }
          for (var j = 0; j < cols; j++) {
            var tok = rows[i][j];
            if (!identRe.test(tok)) {
              fail('第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 格“' + tok + '”不是有效颜色标记（每格限 1~4 位中文、字母或数字）');
            }
            if (!Object.prototype.hasOwnProperty.call(counts, tok)) {
              counts[tok] = 0;
              order.push(tok);
            }
            counts[tok]++;
          }
          total += cols;
          if (total > MAX_CHART_CELLS) fail('配色图解总格数超过 ' + MAX_CHART_CELLS + ' 格，超出处理上限，请拆分后统计');
        }
        var parts = [];
        for (i = 0; i < order.length; i++) {
          var k = order[i];
          parts.push(k + ' ' + counts[k] + ' 格（' + fmt(counts[k] / total * 100, 1) + '%）');
        }
        return parts.join('、') + '；共 ' + total + ' 格、' + order.length + ' 种颜色';
      }
    });

  /* 34. 花型循环适配目标宽度 */
  add('knitting-chart-repeat-width', 'life', '花型循环适配目标宽度',
    '目标宽度（cm）,每 10 cm 针数（针）,花型循环针数（针）,单侧边针（针）；在目标宽度内取最多完整循环，算起针数（针）、成品宽度（cm）与宽度差',
    '100,22,12,2', {
      '计算': function (s) {
        var v = nums(s, ['目标宽度', '每 10 cm 针数', '花型循环针数', '单侧边针']);
        dec(v[0], '目标宽度', 5, 300);
        dec(v[1], '每 10 cm 针数', 0.5, 60);
        int(v[2], '花型循环针数', 2, 200);
        int(v[3], '单侧边针', 0, 50);
        var raw = v[0] * v[1] / 10, targetSts = Math.floor(raw + 1e-9);
        var usable = targetSts - 2 * v[3];
        if (usable < v[2]) {
          fail('目标宽度内排不下 1 组花型：目标约 ' + targetSts + ' 针，扣两侧边针 ' + (2 * v[3]) + ' 针后仅 ' +
            usable + ' 针，循环需 ' + v[2] + ' 针');
        }
        var repeats = Math.floor(usable / v[2]), sts = repeats * v[2] + 2 * v[3];
        var width = sts * 10 / v[1], diff = width - v[0], unused = targetSts - sts;
        var tail = Math.abs(diff) < 0.005 ? '与目标一致' : '较目标窄 ' + fmt(-diff, 2) + ' cm';
        if (unused > 0) tail += '，余 ' + unused + ' 针';
        return '目标 ' + fmt(v[0], 2) + ' cm 按 ' + fmt(v[1], 2) + ' 针/10cm 约 ' + fmt(raw, 1) + ' 针：可排 ' +
          repeats + ' 组完整循环（' + (repeats * v[2]) + ' 针）+ 边针 ' + (2 * v[3]) + ' 针 = 起 ' + sts +
          ' 针，成品宽约 ' + fmt(width, 2) + ' cm（' + tail + '）';
      }
    });

  /* 35. 麻花扭针行号 */
  add('knitting-chart-cable-crossings', 'life', '麻花扭针行号',
    '总行数（行）,每隔几行扭一次（行）,首次扭针行号（行）；按等差行号列出所有扭麻花行（行）、扭针次数（次）与末次后剩余行数（行）',
    '60,6,6', {
      '计算': function (s) {
        var v = nums(s, ['总行数', '扭针间隔', '首次扭针行号']);
        int(v[0], '总行数', 1, 2000);
        int(v[1], '扭针间隔', 2, 200);
        int(v[2], '首次扭针行号', 1, 2000);
        if (v[2] > v[0]) fail('首次扭针行号须在 1~' + v[0] + ' 之间（当前 ' + v[2] + ' 行）');
        var count = Math.floor((v[0] - v[2]) / v[1]) + 1;
        var last = v[2] + (count - 1) * v[1], trailing = v[0] - last;
        var listText;
        if (count <= 12) {
          var arr = [];
          for (var i = 0; i < count; i++) arr.push(v[2] + i * v[1]);
          listText = '第 ' + arr.join('、') + ' 行';
        } else {
          listText = '第 ' + v[2] + '、' + (v[2] + v[1]) + '、…、' + last + ' 行（每 ' + v[1] + ' 行一次）';
        }
        return '共扭麻花 ' + count + ' 次：' + listText + '；末次后余 ' + trailing + ' 行';
      }
    });
  /* ======================================================================
   * 四、毛线估算与购线（15 项）
   * ====================================================================== */

  /* 36. 线标克重绞长换算 */
  add('knitting-yarn-label-metric', 'life', '线标克重绞长换算',
    '每团重（g）,每 100 g 长度（m）；换算每团长度（m）、每克长度（m/g）与每米克重（g/m）',
    '50,220', {
      '计算': function (s) {
        var v = nums(s, ['每团重', '每 100 g 长度']);
        dec(v[0], '每团重', 1, 1000);
        dec(v[1], '每 100 g 长度', 1, 5000);
        var perBall = v[0] / 100 * v[1], perGram = v[1] / 100, gPerM = 100 / v[1];
        return '每团 ' + fmt(v[0], 2) + ' g 含线约 ' + fmt(perBall, 2) + ' m；每克约 ' + fmt(perGram, 3) +
          ' m，每米约 ' + fmt(gPerM, 4) + ' g（每 100 g 为 ' + fmt(v[1], 2) + ' m）';
      }
    });

  /* 37. 按长度算用线与团数 */
  add('knitting-yarn-from-length', 'life', '按长度算用线与团数',
    '需要线长（m）,每 100 g 长度（m）,每团净重（g）；按长度换算净需克数（g）、应买团数（团）、实际克数（g）与可用长度/余线（m）',
    '420,220,50', {
      '计算': function (s) {
        var v = nums(s, ['需要线长', '每 100 g 长度', '每团净重']);
        dec(v[0], '需要线长', 1, 100000);
        dec(v[1], '每 100 g 长度', 1, 10000);
        dec(v[2], '每团净重', 0.5, 1000);
        var net = v[0] / v[1] * 100, balls = ceilRatio(net, v[2]);
        if (balls > 100000) fail('应买团数超过 100000 团，请检查输入');
        safeCount('应买团数', balls);
        var bought = balls * v[2], avail = bought / 100 * v[1], leftover = avail - v[0];
        return '净需约 ' + fmt(net, 2) + ' g（' + fmt(v[0], 2) + ' m ÷ ' + fmt(v[1], 2) + ' m/100g）；每团 ' +
          fmt(v[2], 2) + ' g，应买 ' + balls + ' 团共 ' + fmt(bought, 1) + ' g、可用约 ' + fmt(avail, 1) +
          ' m，余约 ' + fmt(Math.max(0, leftover), 1) + ' m';
      }
    });

  /* 38. 织片耗线密度换算 */
  add('knitting-yarn-swatch-weight', 'life', '织片耗线密度换算',
    '织片宽（cm）,织片高（cm）,织片重（g）；换算每 10 cm 见方用线（g）与每克线可织面积（cm²）',
    '15,15,4.5', {
      '计算': function (s) {
        var v = nums(s, ['织片宽', '织片高', '织片重']);
        dec(v[0], '织片宽', 1, 200);
        dec(v[1], '织片高', 1, 200);
        dec(v[2], '织片重', 0.1, 5000);
        var area = v[0] * v[1], per100 = v[2] / area * 100, perGram = area / v[2];
        return '织片面积 ' + fmt(area, 2) + ' cm²、重 ' + fmt(v[2], 2) + ' g：每 10×10 cm 约用线 ' +
          fmt(per100, 3) + ' g，每克线可织约 ' + fmt(perGram, 2) + ' cm²';
      }
    });

  /* 39. 成衣面积法估用线 */
  add('knitting-yarn-garment-weight', 'life', '成衣面积法估用线',
    '成衣胸围（cm）,衣长（cm）,袖长（cm）,单袖平铺宽（cm）,每 10 cm 见方用线（g）,损耗（%）；大身按胸围×衣长、两袖按 2×袖长×单袖宽估算面积（cm²）与用线（g）',
    '100,60,55,30,18,10', {
      '计算': function (s) {
        var v = nums(s, ['成衣胸围', '衣长', '袖长', '单袖平铺宽', '每 10 cm 见方用线', '损耗']);
        dec(v[0], '成衣胸围', 30, 200);
        dec(v[1], '衣长', 20, 150);
        dec(v[2], '袖长', 5, 100);
        dec(v[3], '单袖平铺宽', 5, 80);
        dec(v[4], '每 10 cm 见方用线', 0.5, 100);
        dec(v[5], '损耗', 0, 50);
        var body = v[0] * v[1], sleeves = 2 * v[2] * v[3], area = body + sleeves;
        var net = area / 100 * v[4], total = net * (1 + v[5] / 100);
        if (total > 10000000) fail('总用线超过 10000000 g，请检查输入');
        safeCount('总用线', total);
        return '大身 ' + fmt(body, 1) + ' cm² + 两袖 ' + fmt(sleeves, 1) + ' cm² = ' + fmt(area, 1) +
          ' cm²；按每 100 cm² 用线 ' + fmt(v[4], 2) + ' g 净需 ' + fmt(net, 1) + ' g，加 ' + fmt(v[5], 1) +
          '% 损耗共约 ' + fmt(total, 1) + ' g（' + fmt(total / 1000, 2) + ' kg）';
      }
    });

  /* 40. 余线可织面积与长度 */
  add('knitting-yarn-leftover', 'life', '余线可织面积与长度',
    '余线重（g）,每 100 g 长度（m）,每 10 cm 见方用线（g）；算余线总长（m）、可织面积（cm²）与可织 10 cm 见方片数（片）',
    '45,220,2', {
      '计算': function (s) {
        var v = nums(s, ['余线重', '每 100 g 长度', '每 10 cm 见方用线']);
        dec(v[0], '余线重', 0.1, 100000);
        dec(v[1], '每 100 g 长度', 1, 10000);
        dec(v[2], '每 10 cm 见方用线', 0.1, 1000);
        var len = v[0] / 100 * v[1], area = v[0] / v[2] * 100, squares = Math.floor(area / 100 + 1e-9);
        safeCount('可织面积', area);
        return '余线 ' + fmt(v[0], 2) + ' g 约 ' + fmt(len, 1) + ' m，按每 100 cm² 用线 ' + fmt(v[2], 2) +
          ' g 可织约 ' + fmt(area, 1) + ' cm²（约 ' + squares + ' 个 10×10 cm 方块）';
      }
    });

  /* 41. 合股线密度换算 */
  add('knitting-yarn-ply', 'life', '合股线密度换算',
    '单股每 100 g 长度（m）,合股股数（股）,合股后每团重（g）；同粗细单股并合后每 100 g 长度为单股长度÷股数，算合股线每 100 g 长度、每团长度（m）与每米克重（g/m）',
    '1100,3,50', {
      '计算': function (s) {
        var v = nums(s, ['单股每 100 g 长度', '合股股数', '合股后每团重']);
        dec(v[0], '单股每 100 g 长度', 1, 20000);
        int(v[1], '合股股数', 2, 12);
        dec(v[2], '合股后每团重', 0.5, 1000);
        var plied = v[0] / v[1], perBall = plied / 100 * v[2], gPerM = 100 / plied;
        return v[1] + ' 股合股后每 100 g 约 ' + fmt(plied, 2) + ' m；每团 ' + fmt(v[2], 2) + ' g 约 ' +
          fmt(perBall, 2) + ' m，每米约 ' + fmt(gPerM, 4) + ' g';
      }
    });

  /* 42. 双色提花用线分配 */
  add('knitting-yarn-colorwork-weight', 'life', '双色提花用线分配',
    '总净需线重（g）,主色占比（%）,每 100 g 长度（m）,损耗（%）；按占比分摊主色与配色重量（g）、含损耗重量（g）与各色线长（m）',
    '400,70,200,10', {
      '计算': function (s) {
        var v = nums(s, ['总净需线重', '主色占比', '每 100 g 长度', '损耗']);
        dec(v[0], '总净需线重', 1, 100000);
        dec(v[1], '主色占比', 0, 100);
        dec(v[2], '每 100 g 长度', 1, 20000);
        dec(v[3], '损耗', 0, 50);
        var mainNet = v[0] * v[1] / 100, accNet = v[0] - mainNet, factor = 1 + v[3] / 100;
        var mainW = mainNet * factor, accW = accNet * factor;
        var mainLen = mainW / 100 * v[2], accLen = accW / 100 * v[2];
        safeCount('合计用线', mainW + accW);
        return '主色 ' + fmt(v[1], 1) + '%：净 ' + fmt(mainNet, 1) + ' g → 含 ' + fmt(v[3], 1) + '% 损耗 ' +
          fmt(mainW, 1) + ' g（约 ' + fmt(mainLen, 1) + ' m）；配色 ' + fmt(100 - v[1], 1) + '%：净 ' +
          fmt(accNet, 1) + ' g → 含损耗 ' + fmt(accW, 1) + ' g（约 ' + fmt(accLen, 1) + ' m）；合计 ' +
          fmt(mainW + accW, 1) + ' g';
      }
    });

  /* 43. 单件用线成本 */
  add('knitting-yarn-project-cost', 'life', '单件用线成本',
    '需买团数（团）,每团价格（元）,运费（元）,配件成本（元）；算线材总价、含配件单件成本（元）与每团含运均价（元）',
    '4,39,10,12', {
      '计算': function (s) {
        var v = nums(s, ['需买团数', '每团价格', '运费', '配件成本']);
        int(v[0], '需买团数', 1, 10000);
        dec(v[1], '每团价格', 0.01, 10000);
        dec(v[2], '运费', 0, 10000);
        dec(v[3], '配件成本', 0, 100000);
        var yarn = v[0] * v[1], total = yarn + v[2] + v[3], perBall = (yarn + v[2]) / v[0];
        if (total > 1000000000) fail('总价超过可计算范围，请检查输入');
        return '线材 ' + v[0] + ' 团 × ' + fmt(v[1], 2) + ' 元 = ' + fmt(yarn, 2) + ' 元，加运费 ' +
          fmt(v[2], 2) + ' 元、配件 ' + fmt(v[3], 2) + ' 元，单件成本共 ' + fmt(total, 2) + ' 元（含运每团 ' +
          fmt(perBall, 2) + ' 元）';
      }
    });

  /* 44. 换线替用团数换算 */
  add('knitting-yarn-substitute', 'life', '换线替用团数换算',
    '原线每团重（g）,原线每团长（m）,原线需团数（团）,新线每团重（g）,新线每团长（m）；按等总长度换算新线需买团数（团）、总重（g）、可用长度与余线（m）及重量差（g）',
    '50,110,6,100,200', {
      '计算': function (s) {
        var v = nums(s, ['原线每团重', '原线每团长', '原线需团数', '新线每团重', '新线每团长']);
        dec(v[0], '原线每团重', 0.5, 1000);
        dec(v[1], '原线每团长', 1, 5000);
        int(v[2], '原线需团数', 1, 1000);
        dec(v[3], '新线每团重', 0.5, 1000);
        dec(v[4], '新线每团长', 1, 5000);
        var origLen = v[1] * v[2], origW = v[0] * v[2], newBalls = ceilRatio(origLen, v[4]);
        if (newBalls > 100000) fail('新线需买 ' + newBalls + ' 团，超过 100000 团，请检查输入');
        var newW = newBalls * v[3], avail = newBalls * v[4], diff = newW - origW;
        var diffText = Math.abs(diff) < 1e-9
          ? '与原线等重'
          : diff > 0 ? '比原线重 ' + fmt(diff, 1) + ' g' : '比原线轻 ' + fmt(-diff, 1) + ' g';
        return '原线 ' + v[2] + ' 团共 ' + fmt(origLen, 1) + ' m、' + fmt(origW, 1) + ' g；新线需 ' + newBalls +
          ' 团（每团 ' + fmt(v[3], 2) + ' g、' + fmt(v[4], 2) + ' m），共 ' + fmt(newW, 1) + ' g、可用 ' +
          fmt(avail, 1) + ' m（余 ' + fmt(avail - origLen, 1) + ' m），' + diffText;
      }
    });

  /* 45. 余线可续织行数 */
  add('knitting-yarn-remaining-rows', 'life', '余线可续织行数',
    '已织行数（行）,已织用线重（g）,剩余线重（g）,每 10 行高度（cm）；按已织平均每行耗线（g/行）估算还可续织行数（行）与高度（cm）',
    '20,18,45,3.5', {
      '计算': function (s) {
        var v = nums(s, ['已织行数', '已织用线重', '剩余线重', '每 10 行高度']);
        int(v[0], '已织行数', 1, 20000);
        dec(v[1], '已织用线重', 0.01, 100000);
        dec(v[2], '剩余线重', 0.01, 100000);
        dec(v[3], '每 10 行高度', 0.1, 100);
        var perRow = v[1] / v[0], extra = Math.floor(v[2] / perRow + 1e-9);
        if (extra > 1000000) fail('估算可再织 ' + extra + ' 行，超过 1000000 行上限，请检查输入');
        var cm = extra / 10 * v[3];
        return '已织 ' + v[0] + ' 行平均每行耗线 ' + fmt(perRow, 3) + ' g；余线 ' + fmt(v[2], 2) + ' g 约可再织 ' +
          extra + ' 行（约 ' + fmt(cm, 2) + ' cm），连前共 ' + (v[0] + extra) + ' 行';
      }
    });

  /* 46. 两线单价对比 */
  add('knitting-yarn-price-compare', 'life', '两线单价对比',
    'A 线每团价格（元）,A 线每团重（g）,A 线每团长（m）,B 线每团价格（元）,B 线每团重（g）,B 线每团长（m）；算两者每米价（元/m）、每克价（元/g）与更省的一种及节省 %',
    '39,50,110,68,100,200', {
      '计算': function (s) {
        var v = nums(s, ['A 线每团价格', 'A 线每团重', 'A 线每团长', 'B 线每团价格', 'B 线每团重', 'B 线每团长']);
        dec(v[0], 'A 线每团价格', 0.01, 100000);
        dec(v[1], 'A 线每团重', 0.5, 1000);
        dec(v[2], 'A 线每团长', 1, 10000);
        dec(v[3], 'B 线每团价格', 0.01, 100000);
        dec(v[4], 'B 线每团重', 0.5, 1000);
        dec(v[5], 'B 线每团长', 1, 10000);
        var aM = v[0] / v[2], aG = v[0] / v[1], bM = v[3] / v[5], bG = v[3] / v[4];
        function better(a, b, unit) {
          if (Math.abs(a - b) <= 1e-12 * Math.max(a, b)) return '两者每' + unit + '价相同';
          var cheap = a < b ? 'A 线' : 'B 线', hi = Math.max(a, b), lo = Math.min(a, b);
          return cheap + '更省（每' + unit + '约省 ' + fmt((hi - lo) / hi * 100, 1) + '%）';
        }
        return 'A 线：' + fmt(aM, 4) + ' 元/m、' + fmt(aG, 4) + ' 元/g；B 线：' + fmt(bM, 4) + ' 元/m、' +
          fmt(bG, 4) + ' 元/g；按长度 ' + better(aM, bM, '米') + '，按重量 ' + better(aG, bG, '克');
      }
    });

  /* 47. 按尺寸缩放用线 */
  add('knitting-yarn-size-scale', 'life', '按尺寸缩放用线',
    '原版宽（cm）,原版长（cm）,原版用线（g）,新版宽（cm）,新版长（cm）,备损（%）；按面积比例缩放用线量并加备损，输出倍数与新版用线（g）',
    '50,60,400,55,66,10', {
      '计算': function (s) {
        var v = nums(s, ['原版宽', '原版长', '原版用线', '新版宽', '新版长', '备损']);
        dec(v[0], '原版宽', 1, 1000);
        dec(v[1], '原版长', 1, 1000);
        dec(v[2], '原版用线', 0.1, 100000);
        dec(v[3], '新版宽', 1, 1000);
        dec(v[4], '新版长', 1, 1000);
        dec(v[5], '备损', 0, 50);
        var ratio = (v[3] * v[4]) / (v[0] * v[1]), net = v[2] * ratio, total = net * (1 + v[5] / 100);
        if (total > 100000000) fail('新版用线超过 100000000 g，请检查输入');
        safeCount('新版用线', total);
        return '新版面积是原版的 ' + fmt(ratio, 3) + ' 倍（' + fmt(ratio * 100, 1) + '%），净需约 ' +
          fmt(net, 1) + ' g，加 ' + fmt(v[5], 1) + '% 备损共约 ' + fmt(total, 1) + ' g';
      }
    });

  /* 48. 买线预算可买量 */
  add('knitting-yarn-budget', 'life', '买线预算可买量',
    '预算（元）,每团价格（元）,运费（元）,每团净重（g）,每 100 g 长度（m）；算可买团数（团）、总重（g）、总长度（m）与结余（元）',
    '300,39,10,100,200', {
      '计算': function (s) {
        var v = nums(s, ['预算', '每团价格', '运费', '每团净重', '每 100 g 长度']);
        dec(v[0], '预算', 0.01, 10000000);
        dec(v[1], '每团价格', 0.01, 100000);
        dec(v[2], '运费', 0, 1000000);
        dec(v[3], '每团净重', 0.5, 1000);
        dec(v[4], '每 100 g 长度', 1, 20000);
        if (v[0] < v[2]) fail('预算 ' + fmt(v[0], 2) + ' 元不足以支付运费 ' + fmt(v[2], 2) + ' 元');
        var avail = v[0] - v[2], balls = Math.floor(avail / v[1] + 1e-9);
        if (balls < 1) {
          fail('扣除运费后仅剩 ' + fmt(avail, 2) + ' 元，不足以买 1 团（每团 ' + fmt(v[1], 2) + ' 元）');
        }
        if (balls > 1000000) fail('可买团数 ' + balls + ' 团超过 1000000 团上限，请检查输入');
        var spent = balls * v[1], balance = avail - spent, weight = balls * v[3], len = weight / 100 * v[4];
        return '预算 ' + fmt(v[0], 2) + ' 元扣运费 ' + fmt(v[2], 2) + ' 元后，可买 ' + balls + ' 团（花 ' +
          fmt(spent, 2) + ' 元），结余 ' + fmt(balance, 2) + ' 元；共 ' + fmt(weight, 1) + ' g、约 ' +
          fmt(len, 1) + ' m 线';
      }
    });

  /* 49. 流苏用线估算 */
  add('knitting-yarn-tassel', 'life', '流苏用线估算',
    '流苏数量（束）,每束股数（股）,每股长（cm）,每 100 g 长度（m）,损耗（%）；算总股数（股）、总长（m）与需线（g）',
    '20,6,25,200,10', {
      '计算': function (s) {
        var v = nums(s, ['流苏数量', '每束股数', '每股长', '每 100 g 长度', '损耗']);
        int(v[0], '流苏数量', 1, 1000);
        int(v[1], '每束股数', 1, 50);
        dec(v[2], '每股长', 1, 100);
        dec(v[3], '每 100 g 长度', 1, 10000);
        dec(v[4], '损耗', 0, 50);
        var strands = v[0] * v[1], cm = strands * v[2], m = cm / 100;
        var net = m / v[3] * 100, total = net * (1 + v[4] / 100);
        safeCount('总股数', strands);
        return v[0] + ' 束 × ' + v[1] + ' 股 = ' + strands + ' 股，每股 ' + fmt(v[2], 1) + ' cm，共 ' +
          fmt(cm, 1) + ' cm = ' + fmt(m, 2) + ' m；按每 100 g ' + fmt(v[3], 1) + ' m 净需 ' + fmt(net, 2) +
          ' g，加 ' + fmt(v[4], 1) + '% 损耗约 ' + fmt(total, 2) + ' g';
      }
    });

  /* 50. 码盎司线标换算 */
  add('knitting-yarn-imperial', 'life', '码盎司线标换算',
    '线标长度（yd）,线标重量（oz）；按 1 yd = 0.9144 m、1 oz = 28.349523125 g 换算米（m）、克（g）与每 100 g 米数（m）',
    '120,3.5', {
      '计算': function (s) {
        var v = nums(s, ['线标长度', '线标重量']);
        dec(v[0], '线标长度', 1, 100000);
        dec(v[1], '线标重量', 0.01, 10000);
        var m = v[0] * 0.9144, g = v[1] * 28.349523125, per100 = m / g * 100;
        return fmt(v[0], 2) + ' yd ≈ ' + fmt(m, 2) + ' m，' + fmt(v[1], 2) + ' oz ≈ ' + fmt(g, 2) +
          ' g；折合每 100 g 约 ' + fmt(per100, 2) + ' m';
      }
    });
  /* ======================================================================
   * Node 自测：node knitting.js
   * ====================================================================== */

  function selfTest() {
    var passed = 0, failed = 0;

    function ok(cond, msg) {
      if (cond) passed++;
      else { failed++; console.error('失败：' + msg); }
    }

    function run(id, input) {
      if (!local[id]) throw Error('未注册工具：' + id);
      return local[id].actions['计算'](input);
    }

    function expect(id, input, re) {
      try {
        var out = run(id, input);
        if (typeof out !== 'string' || !out.trim()) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出为空或不是字符串'); return;
        }
        if (/NaN|Infinity|undefined|null/.test(out)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出含异常内容：' + out); return;
        }
        if (re && !re.test(out)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出不符合预期：' + out); return;
        }
        passed++;
      } catch (e) {
        failed++; console.error('失败 ' + id + '("' + input + '")：不应抛错，却报 ' + (e && e.message));
      }
    }

    function expectThrow(id, input, re) {
      try {
        run(id, input);
        failed++; console.error('失败 ' + id + '("' + input + '")：应当抛错但没有');
      } catch (e) {
        if (e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!re || re.test(e.message))) passed++;
        else { failed++; console.error('失败 ' + id + '("' + input + '")：错误信息不符合预期：' + (e && e.message)); }
      }
    }

    var ids = Object.keys(local);
    var textIds = [
      'knitting-chart-size', 'knitting-chart-symbols', 'knitting-chart-mirror',
      'knitting-chart-width-check', 'knitting-chart-color-ratio'
    ];
    var numericIds = ids.filter(function (id) { return textIds.indexOf(id) < 0; });

    /* ---------- 1. 注册结构检查 + 全部 50 个示例 ---------- */
    ok(ids.length === 50, '应注册 50 个工具，实际 ' + ids.length + ' 个');
    ok(numericIds.length === 45 && textIds.every(function (id) { return !!local[id]; }), '应为 45 个数字工具 + 5 个图解文本工具');
    var seenNames = {};
    ids.forEach(function (id) {
      var item = local[id], act = item && item.actions;
      ok(item.cat === 'life', id + ' 分类应为 life');
      ok(/^knitting-[a-z0-9-]+$/.test(id), id + ' 的 ID 应以 knitting- 开头且只含小写字母、数字、连字符');
      ok(typeof item.name === 'string' && item.name.trim() !== '', id + ' 缺少中文名');
      ok(!seenNames[item.name], id + ' 名称与其他工具重复：' + item.name);
      seenNames[item.name] = true;
      ok(typeof item.desc === 'string' && item.desc.trim() !== '', id + ' 缺少参数说明');
      ok(/cm|mm|g|m\/|针|行|圈|%|元|格|股|束|yd|oz/.test(item.desc), id + ' 说明中应写明单位');
      ok(typeof item.sample === 'string' && item.sample.trim() !== '', id + ' 缺少示例字符串');
      ok(act && Object.keys(act).length === 1 && typeof act['计算'] === 'function', id + ' 应只提供一个“计算”动作');
      expect(id, item.sample, /^[\s\S]+$/);
    });

    /* ---------- 2. 通用严格输入校验 ---------- */
    ids.forEach(function (id) {
      expectThrow(id, '', /不能为空/);
      expectThrow(id, '   ', /不能为空/);
      expectThrow(id, null, /不能为空|必须是文本/);
      expectThrow(id, 123, /不能为空|必须是文本/);
    });
    numericIds.forEach(function (id) {
      var sample = local[id].sample, parts = sample.split(',');
      var base = run(id, sample);
      var variants = [
        sample.replace(/,/g, '，'),
        sample.replace(/,/g, '、'),
        sample.replace(/,/g, ';'),
        sample.replace(/,/g, '；'),
        '  ' + parts.join(' , ') + '  '
      ];
      variants.forEach(function (v) {
        try { ok(run(id, v) === base, id + ' 的中英文分隔符与首尾空白应归一为同一结果'); }
        catch (e) { failed++; console.error('失败 ' + id + ' 分隔符变体 "' + v + '" 报错：' + (e && e.message)); }
      });
      expectThrow(id, sample + ',1', /需要 \d+ 个数字/);
      expectThrow(id, sample + '，', /需要 \d+ 个数字|不能为空/);
      expectThrow(id, parts.slice(0, parts.length - 1).join(','), /需要 \d+ 个数字/);
      for (var i = 0; i < parts.length; i++) {
        var a = parts.slice(); a[i] = 'abc';
        expectThrow(id, a.join(','), /不是有效数字/);
        a = parts.slice(); a[i] = '12针';
        expectThrow(id, a.join(','), /不是有效数字/);
        a = parts.slice(); a[i] = '0x10';
        expectThrow(id, a.join(','), /不是有效数字/);
        a = parts.slice(); a[i] = '1e999';
        expectThrow(id, a.join(','), /超出范围/);
        a = parts.slice(); a[i] = '';
        expectThrow(id, a.join(','), /不能为空/);
      }
    });

    /* ---------- 3. 逐工具示例与边界 ---------- */

    /* 1 换密度针数换算 */
    expect('knitting-gauge-convert', '100,120,22,28,24,32', /^应起 110 针、织 138 行；.*45\.45×42\.86 cm，换算后约 45\.83×43\.13 cm（针密差 \+9\.1%、行密差 \+14\.3%）$/);
    expect('knitting-gauge-convert', '100,120,22,28,22,28', /^应起 100 针、织 120 行；.*（针密差 0%、行密差 0%）$/);
    expect('knitting-gauge-convert', '100,120,22,28,20,20', /应起 91 针、织 86 行/);
    expect('knitting-gauge-convert', '1,1,0.5,0.5,60,60', /应起 120 针、织 120 行.*针密差 \+11900%/);
    expectThrow('knitting-gauge-convert', '100,120,0,28,24,32', /原针密须在 0\.5~60 之间/);
    expectThrow('knitting-gauge-convert', '100,120,22,28,24,61', /新行密须在 0\.5~60 之间/);
    expectThrow('knitting-gauge-convert', '100.5,120,22,28,24,32', /原图解针数必须是整数/);

    /* 2 成衣松量核算 */
    expect('knitting-ease-fit', '90,98,22', /^松量 \+8 cm（合身档），松量率 \+8\.9%；成衣胸围约 215\.6 针，向上取整 216 针，前后片各 108 针（不计门襟）$/);
    expect('knitting-ease-fit', '90,80,20', /松量 -10 cm（负松量偏紧档）.*-11\.1%/);
    expect('knitting-ease-fit', '90,90,22', /松量 0 cm（紧身档）/);
    expect('knitting-ease-fit', '90,108,22', /松量 \+18 cm（oversize 宽松档）/);
    expect('knitting-ease-fit', '90,95,22', /向上取整 209 针，前片 105 针、后片 104 针（近似均分）/);
    expectThrow('knitting-ease-fit', '90,98,0', /每 10 cm 针数须在 0\.5~60 之间/);
    expectThrow('knitting-ease-fit', '39,98,22', /净胸围须在 40~200 之间/);
    expectThrow('knitting-ease-fit', '90,301,22', /成衣胸围须在 20~300 之间/);

    /* 3 插肩育克行数 */
    expect('knitting-raglan-rows', '22,28,88,192', /^加针 13 次（每 2 行加 8 针，共加 104 针）需 26 行，可织 61 行，余 35 行平织；育克末 192 针$/);
    expect('knitting-raglan-rows', '5,4,8,16', /^加针 1 次.*需 2 行，可织 2 行，余 0 行平织；育克末 16 针$/);
    expect('knitting-raglan-rows', '20,30,88,168', /加针 10 次.*可织 60 行，余 40 行平织/);
    expectThrow('knitting-raglan-rows', '22,28,88,190', /之差须为 8 的倍数/);
    expectThrow('knitting-raglan-rows', '5,28,88,192', /育克深度不足/);
    expectThrow('knitting-raglan-rows', '22,28,100,100', /必须大于领口起针数/);
    expectThrow('knitting-raglan-rows', '4,28,88,192', /育克深度须在 5~80 之间/);

    /* 4 袖下加针排程 */
    expect('knitting-sleeve-increase', '10,40,2', /^两侧各加 10 针（共加 20 针）：首 2 行平织，第 3、7、11、15、19、23、27、31、35、38 行两侧各加 1 针，末 2 行平织$/);
    expect('knitting-sleeve-increase', '2,2,0', /^两侧各加 2 针（共加 4 针）：第 1、2 行两侧各加 1 针$/);
    expect('knitting-sleeve-increase', '1,5,2', /^两侧各加 1 针（共加 2 针）：首 2 行平织，第 3 行两侧各加 1 针，其后平织至第 5 行$/);
    expect('knitting-sleeve-increase', '4,7,0', /第 1、3、5、7 行两侧各加 1 针/);
    expect('knitting-sleeve-increase', '25,60,2', /首 2 行平织，加针行自第 3 行起，前 7 个间隔 3 行、其余间隔 2 行，末次加针在第 58 行，末 2 行平织/);
    expectThrow('knitting-sleeve-increase', '10,13,2', /可织总行数不足/);
    expectThrow('knitting-sleeve-increase', '1,1,0', /可织总行数须在 2~5000 的整数范围内/);
    expectThrow('knitting-sleeve-increase', '0,10,0', /每侧加针数须在 1~500 的整数范围内/);

    /* 5 袜子后跟挑针 */
    expect('knitting-sock-heel', '64,50', /^后跟 32 针（占 50%），跟片织 32 行；每侧挑 16 针，挑后共 96 针；每圈两侧各减 1 针，减 16 圈回到 64 针$/);
    expect('knitting-sock-heel', '24,65', /后跟 16 针（占 66\.7%）.*每侧挑 8 针，挑后共 40 针；.*减 8 圈回到 24 针/);
    expect('knitting-sock-heel', '24,50', /后跟 12 针（占 50%），跟片织 12 行；每侧挑 6 针，挑后共 36 针/);
    expect('knitting-sock-heel', '60,60', /后跟 36 针（占 60%），跟片织 36 行；每侧挑 18 针，挑后共 96 针/);
    expectThrow('knitting-sock-heel', '24,35', /后跟针数 8 针不合理/);
    expectThrow('knitting-sock-heel', '63,50', /袜筒总针数须为偶数/);
    expectThrow('knitting-sock-heel', '64,70', /后跟占比须在 35~65 之间/);
    expectThrow('knitting-sock-heel', '64,34.9', /后跟占比须在 35~65 之间/);

    /* 6 袜尖减针收口 */
    expect('knitting-toe-decrease', '64,8', /^隔行减 4 针共 8 次（占 15 行，剩 32 针），再每行减 4 针共 6 次（占 6 行，剩 8 针），合计 21 行，最后前后各 4 针缝合$/);
    expect('knitting-toe-decrease', '16,4', /^隔行减 4 针共 2 次（占 3 行，剩 8 针），再每行减 4 针共 1 次（占 1 行，剩 4 针），合计 4 行，最后前后各 2 针缝合$/);
    expect('knitting-toe-decrease', '48,20', /隔行减 4 针共 6 次（占 11 行，剩 24 针），再每行减 4 针共 1 次（占 1 行，剩 20 针），合计 12 行，最后前后各 10 针缝合/);
    expectThrow('knitting-toe-decrease', '60,8', /起始总针数须为 8 的倍数/);
    expectThrow('knitting-toe-decrease', '64,6', /末端留存针数须为 4 的倍数/);
    expectThrow('knitting-toe-decrease', '64,32', /末端留存针数须小于起始总针数的一半/);
    expectThrow('knitting-toe-decrease', '64,0', /末端留存针数须在 4~200 的整数范围内/);

    /* 7 手套拇指加针 */
    expect('knitting-thumb-gusset', '40,18,2', /^拇指加针 7 次（2 个加针点每 2 圈各加 1 针，共加 14 针，占 13 圈）；分离时拇指留 18 针，桥接起 2 针，手掌剩 38 针$/);
    expect('knitting-thumb-gusset', '16,6,0', /^拇指加针 1 次（2 个加针点每 2 圈各加 1 针，共加 2 针，占 1 圈）；分离时拇指留 6 针，桥接起 0 针，手掌剩 12 针$/);
    expect('knitting-thumb-gusset', '50,24,4', /拇指加针 10 次.*共加 20 针，占 19 圈.*手掌剩 50 针/);
    expectThrow('knitting-thumb-gusset', '41,18,2', /手掌总针数须为偶数/);
    expectThrow('knitting-thumb-gusset', '40,17,2', /目标拇指围须为偶数/);
    expectThrow('knitting-thumb-gusset', '40,4,2', /目标拇指围须在 6~80 的整数范围内/);
    expectThrow('knitting-thumb-gusset', '40,18.5,2', /目标拇指围必须是整数/);

    /* 8 圆肩育克加针分配 */
    expect('knitting-yoke-increase', '88,240,5', /^共加 152 针，分 5 圈加完：前 2 圈每圈均匀加 31 针，后 3 圈每圈均匀加 30 针；育克末 240 针$/);
    expect('knitting-yoke-increase', '88,238,5', /^共加 150 针，分 5 圈加完：每圈均匀加 30 针；育克末 238 针$/);
    expect('knitting-yoke-increase', '8,9,1', /^共加 1 针，分 1 圈加完：每圈均匀加 1 针；育克末 9 针$/);
    expect('knitting-yoke-increase', '88,110,3', /共加 22 针，分 3 圈加完：前 1 圈每圈均匀加 8 针，后 2 圈每圈均匀加 7 针；育克末 110 针/);
    expectThrow('knitting-yoke-increase', '88,90,5', /加针圈数过多/);
    expectThrow('knitting-yoke-increase', '88,88,1', /必须大于领口起针数/);
    expectThrow('knitting-yoke-increase', '88,240,61', /加针圈数须在 1~60 的整数范围内/);

    /* 9 条纹循环排布 */
    expect('knitting-stripe-plan', '37,4,2,1', /^37 行按 A4 行\/B2 行、自 A 色起循环：6 个完整循环，A 色 25 行、B 色 12 行；最后一行是 A 色（A 段第 1\/4 行）$/);
    expect('knitting-stripe-plan', '36,4,2,1', /^36 行.*：6 个完整循环，A 色 24 行、B 色 12 行；最后一行是 B 色（末循环 B 段第 2\/2 行）$/);
    expect('knitting-stripe-plan', '7,4,2,2', /自 B 色起循环：1 个完整循环，A 色 4 行、B 色 3 行；最后一行是 B 色（B 段第 1\/2 行）/);
    expect('knitting-stripe-plan', '5,2,3,2', /自 B 色起循环：1 个完整循环，A 色 2 行、B 色 3 行；最后一行是 A 色（末循环 A 段第 2\/2 行）/);
    expect('knitting-stripe-plan', '1,1,1,1', /0 个完整循环，A 色 1 行、B 色 0 行；最后一行是 A 色（A 段第 1\/1 行）/);
    expectThrow('knitting-stripe-plan', '37,4,2,3', /起始色须在 1~2 的整数范围内/);
    expectThrow('knitting-stripe-plan', '37,4,2,1.5', /起始色必须是整数/);
    expectThrow('knitting-stripe-plan', '37,0,2,1', /A 色行数须在 1~5000 的整数范围内/);

    /* 10 下水定型缩水换算 */
    expect('knitting-blocking-shrink', '15,15,14.2,14.8,50,55', /^按织片：宽度缩水 5\.33%、高度缩水 1\.33%；目标成品 50×55 cm，下水前需织约 52\.82×55\.74 cm$/);
    expect('knitting-blocking-shrink', '10,10,12,9,60,45', /宽度伸长 20%、高度缩水 10%；目标成品 60×45 cm，下水前需织约 50×50 cm/);
    expect('knitting-blocking-shrink', '10,10,10,10,30,40', /宽度不变、高度不变；目标成品 30×40 cm，下水前需织约 30×40 cm/);
    expectThrow('knitting-blocking-shrink', '200,200,0.5,0.5,500,500', /下水前尺寸超过 1000 cm/);
    expectThrow('knitting-blocking-shrink', '0,10,10,10,30,40', /洗前织片宽须在 1~200 之间/);
    expectThrow('knitting-blocking-shrink', '10,10,10,10,30,501', /目标成品高须在 1~500 之间/);

    /* 11 麻花对称排布 */
    expect('knitting-cable-layout', '100,8,2,2', /^可排 9 组麻花共 72 针，8 处组间反针共 16 针，两侧各 6 针（含边针 2 针），合计 100 针$/);
    expect('knitting-cable-layout', '8,8,2,0', /^可排 1 组麻花共 8 针，两侧各 0 针（含边针 0 针），合计 8 针$/);
    expect('knitting-cable-layout', '12,4,0,2', /^可排 2 组麻花共 8 针，两侧各 2 针（含边针 2 针），合计 12 针$/);
    expect('knitting-cable-layout', '14,8,2,2', /^可排 1 组麻花共 8 针，两侧各 3 针（含边针 2 针），合计 14 针$/);
    expectThrow('knitting-cable-layout', '101,8,2,2', /余 9 针，无法左右对称/);
    expectThrow('knitting-cable-layout', '10,8,2,2', /身片针数不足/);
    expectThrow('knitting-cable-layout', '100,1,2,2', /每组麻花占针数须在 2~200 的整数范围内/);

    /* 12 引返行分段 */
    expect('knitting-short-row-split', '40,6', /^分 6 次引返：前 4 次每次 7 针，后 2 次每次 6 针，合计 40 针$/);
    expect('knitting-short-row-split', '36,6', /^分 6 次引返：每次 6 针，合计 36 针$/);
    expect('knitting-short-row-split', '2,1', /^分 1 次引返：每次 2 针，合计 2 针$/);
    expect('knitting-short-row-split', '5,4', /^分 4 次引返：前 1 次每次 2 针，后 3 次每次 1 针，合计 5 针$/);
    expect('knitting-short-row-split', '5,5', /^分 5 次引返：每次 1 针，合计 5 针$/);
    expectThrow('knitting-short-row-split', '5,6', /引返次数不能多于引返总针数/);
    expectThrow('knitting-short-row-split', '5,0', /引返次数须在 1~500 的整数范围内/);

    /* 13 领口挑针数 */
    expect('knitting-neckline-pickup', '24,18,28,2,2,4', /^理论挑针 121\.6 针（前领 67\.2 \+ 后领 50\.4 \+ 转角加 4），按 4 针倍数向上取整为 124 针$/);
    expect('knitting-neckline-pickup', '25,25,20,0,0,2', /^理论挑针 100 针（前领 50 \+ 后领 50 \+ 转角加 0），按 2 针倍数向上取整为 100 针$/);
    expect('knitting-neckline-pickup', '10,10,10,0,0,1', /理论挑针 20 针.*向上取整为 20 针/);
    expect('knitting-neckline-pickup', '10,10,10,1,3,1', /理论挑针 23 针（前领 10 \+ 后领 10 \+ 转角加 3）/);
    expectThrow('knitting-neckline-pickup', '24,18,28,2,2,0', /挑针倍数须在 1~20 的整数范围内/);
    expectThrow('knitting-neckline-pickup', '24,18,28,9,2,4', /转角数须在 0~8 的整数范围内/);
    expectThrow('knitting-neckline-pickup', '0,18,28,2,2,4', /前领边长须在 1~200 之间/);

    /* 14 插肩领口分针 */
    expect('knitting-raglan-neck-split', '90,8', /^后片 31 针、前片 31 针、两袖各 10 针、4 条茎各 2 针（茎共 8 针），合计 90 针$/);
    expect('knitting-raglan-neck-split', '88,8', /^后片 30 针、前片 30 针、两袖各 10 针、4 条茎各 2 针（茎共 8 针），合计 88 针$/);
    expect('knitting-raglan-neck-split', '12,4', /^后片 3 针、前片 3 针、两袖各 1 针、4 条茎各 1 针（茎共 4 针），合计 12 针$/);
    expect('knitting-raglan-neck-split', '91,8', /^后片 32 针、前片 31 针、两袖各 10 针、4 条茎各 2 针（茎共 8 针），合计 91 针$/);
    expectThrow('knitting-raglan-neck-split', '90,6', /4 条插肩茎合计须为 4 的倍数/);
    expectThrow('knitting-raglan-neck-split', '18,12', /领口起针过少/);
    expectThrow('knitting-raglan-neck-split', '11,4', /领口起针须在 12~5000 的整数范围内/);

    /* 15 口袋定位行数 */
    expect('knitting-pocket-place', '180,12,28,16,28', /^口袋中心在第 78 行（距衣底 28 cm），袋口约 45 行：第 56~100 行（罗纹占第 1~12 行）$/);
    expect('knitting-pocket-place', '100,0,20,10,20', /^口袋中心在第 40 行（距衣底 20 cm），袋口约 20 行：第 30~49 行（无罗纹）$/);
    expect('knitting-pocket-place', '100,10,7.5,4,20', /^口袋中心在第 15 行（距衣底 7\.5 cm），袋口约 8 行：第 11~18 行（罗纹占第 1~10 行）$/);
    expect('knitting-pocket-place', '100,10,45,4,20', /袋口约 8 行：第 86~93 行/);
    expectThrow('knitting-pocket-place', '100,10,49,4,20', /袋口结束行为第 101 行，超出身片总行数 100 行/);
    expectThrow('knitting-pocket-place', '180,12,4,16,28', /落在或低于罗纹区/);
    expectThrow('knitting-pocket-place', '180,12,28,1,1', /袋口高太矮/);
    expectThrow('knitting-pocket-place', '20,20,5,4,20', /底边罗纹行数须小于身片总行数/);
    expectThrow('knitting-pocket-place', '180,12,28,16,0.5', /每 10 cm 行数须在 1~80 之间/);

    /* 16 棒针帽顶减针排布 */
    expect('knitting-hat-crown', '96,6', /^分 6 个减针区，每区 16 针：先隔行减 6 针共 7 次（13 圈，减针圈之间夹 1 圈平织），再每行减 6 针共 8 次（8 圈），共 21 圈，最后剩 6 针穿线收紧$/);
    expect('knitting-hat-crown', '12,6', /^分 6 个减针区，每区 2 针：每行减 6 针共 1 次（1 圈），共 1 圈，最后剩 6 针穿线收紧$/);
    expect('knitting-hat-crown', '90,6', /先隔行减 6 针共 7 次（13 圈，减针圈之间夹 1 圈平织），再每行减 6 针共 7 次（7 圈），共 20 圈/);
    expect('knitting-hat-crown', '8,2', /分 2 个减针区，每区 4 针：先隔行减 2 针共 1 次（1 圈，减针圈之间夹 1 圈平织），再每行减 2 针共 2 次（2 圈），共 3 圈，最后剩 2 针穿线收紧/);
    expectThrow('knitting-hat-crown', '100,6', /须能被减针分区数整除/);
    expectThrow('knitting-hat-crown', '20,20', /每个减针区至少需 2 针/);
    expectThrow('knitting-hat-crown', '96,1', /减针分区数须在 2~20 的整数范围内/);

    /* 17 圆肩育克身袖分针 */
    expect('knitting-yoke-split', '300,16,8', /^每袖暂留 48 针（占 16%），身片 220 针（含两侧腋下各加 8 针）；袖子挑织腋下 8 针后每袖 56 针$/);
    expect('knitting-yoke-split', '200,20,0', /^每袖暂留 40 针（占 20%），身片 120 针（含两侧腋下各加 0 针）；袖子挑织腋下 0 针后每袖 40 针$/);
    expect('knitting-yoke-split', '201,16,0', /^每袖暂留 32 针（占 16%），身片 137 针（含两侧腋下各加 0 针）；.*每袖 32 针$/);
    expect('knitting-yoke-split', '250,18,6', /^每袖暂留 45 针（占 18%），身片 172 针（含两侧腋下各加 6 针）；袖子挑织腋下 6 针后每袖 51 针$/);
    expectThrow('knitting-yoke-split', '100,50,0', /袖子占比过高/);
    expectThrow('knitting-yoke-split', '300,16,-1', /每侧腋下加针须在 0~60 的整数范围内/);
    expectThrow('knitting-yoke-split', '300,16,61', /每侧腋下加针须在 0~60 的整数范围内/);

    /* 18 椭圆钩织圈数针数 */
    expect('knitting-crochet-oval', '6,5', /^首圈 12 针（起针 6 针 × 2），之后每圈加 6 针；第 5 圈 36 针，前 5 圈累计 120 针$/);
    expect('knitting-crochet-oval', '3,1', /^第 1 圈（起圈）：6 针（起针 3 针 × 2），累计 6 针$/);
    expect('knitting-crochet-oval', '3,2', /^首圈 6 针.*第 2 圈 12 针，前 2 圈累计 18 针$/);
    expect('knitting-crochet-oval', '200,100', /第 100 圈 994 针，前 100 圈累计 69700 针/);
    expectThrow('knitting-crochet-oval', '2,5', /起针锁针数须在 3~200 的整数范围内/);
    expectThrow('knitting-crochet-oval', '6,101', /目标圈数须在 1~100 的整数范围内/);

    /* 19 圆片加针节奏 */
    expect('knitting-crochet-circle', '6,6,4', /^第 2 圈：6 组 ×（加 1 针 \+ 隔 0 针）→ 12 针\n第 3 圈：6 组 ×（加 1 针 \+ 隔 1 针）→ 18 针\n第 4 圈：6 组 ×（加 1 针 \+ 隔 2 针）→ 24 针$/);
    expect('knitting-crochet-circle', '8,8,2', /^第 2 圈：8 组 ×（加 1 针 \+ 隔 0 针）→ 16 针$/);
    expect('knitting-crochet-circle', '12,6,3', /^第 2 圈：6 组 ×（加 1 针 \+ 隔 1 针）→ 18 针\n第 3 圈：6 组 ×（加 1 针 \+ 隔 2 针）→ 24 针$/);
    expectThrow('knitting-crochet-circle', '6,4,3', /须能整除起圈针数/);
    expectThrow('knitting-crochet-circle', '4,8,2', /须能整除起圈针数/);
    expectThrow('knitting-crochet-circle', '6,6,1', /目标圈数须在 2~60 的整数范围内/);

    /* 20 玩偶球体圈数规划 */
    expect('knitting-crochet-sphere', '6,6,4,2', /^最大 30 针（加针结束时，第 5 圈），共 11 圈（起圈 1 \+ 加针 4 \+ 平织 2 \+ 减针 4），全程累计约 210 针$/);
    expect('knitting-crochet-sphere', '6,6,2,0', /^最大 18 针（加针结束时，第 3 圈），共 5 圈（起圈 1 \+ 加针 2 \+ 平织 0 \+ 减针 2），全程累计约 54 针$/);
    expect('knitting-crochet-sphere', '2,1,1,0', /^最大 3 针（加针结束时，第 2 圈），共 3 圈.*全程累计约 7 针$/);
    expectThrow('knitting-crochet-sphere', '6,0,4,2', /每圈加针数须在 1~60 的整数范围内/);
    expectThrow('knitting-crochet-sphere', '6,6,4,-1', /中间平织圈数须在 0~200 的整数范围内/);
    expectThrow('knitting-crochet-sphere', '6,6,61,2', /加针圈数须在 1~60 的整数范围内/);

    /* 21 钩织帽圆片与平织 */
    expect('knitting-crochet-hat', '56,16,8,8,20,18', /^帽围取 96 针（头围理论 89\.6 针，向上取整到 8 针倍数，约 60 cm）：起圈 8 针后圆片加针 11 圈至 96 针（圆片共 12 圈），再平织 24 圈，共 36 圈$/);
    expect('knitting-crochet-hat', '50,16,8,8,5,20', /^帽围取 80 针（头围理论 80 针，向上取整到 8 针倍数，约 50 cm）：起圈 8 针后圆片加针 9 圈至 80 针（圆片共 10 圈），无需平织，共 10 圈$/);
    expect('knitting-crochet-hat', '30,8,4,4,5,16', /帽围取 24 针（头围理论 24 针，向上取整到 4 针倍数，约 30 cm）：起圈 4 针后圆片加针 5 圈至 24 针（圆片共 6 圈），再平织 2 圈，共 8 圈/);
    expectThrow('knitting-crochet-hat', '56,16,6,8,20,18', /起圈针数须为每圈加针数的整数倍/);
    expectThrow('knitting-crochet-hat', '56,16,8,8,5,10', /帽深不足/);
    expectThrow('knitting-crochet-hat', '30,8,40,8,10,10', /不大于起圈针数/);
    expectThrow('knitting-crochet-hat', '29,16,8,8,20,18', /头围须在 30~70 之间/);
    expectThrow('knitting-crochet-hat', '56,16,8,8,20,51', /每 10 cm 圈数须在 5~50 之间/);

    /* 22 祖母方格圈数针数 */
    expect('knitting-crochet-granny', '30,2.5', /^需 12 圈：第 12 圈 144 针（48 组：角部 8 组、边中 40 组），前 12 圈累计 936 针$/);
    expect('knitting-crochet-granny', '3,2.5', /^需 2 圈：第 2 圈 24 针（8 组：角部 8 组、边中 0 组），前 2 圈累计 36 针$/);
    expect('knitting-crochet-granny', '1,2', /^需 1 圈：第 1 圈 12 针（4 组角部花），累计 12 针$/);
    expect('knitting-crochet-granny', '20,0.2', /^需 100 圈：第 100 圈 1200 针（400 组：角部 8 组、边中 392 组），前 100 圈累计 60600 针$/);
    expectThrow('knitting-crochet-granny', '500,0.2', /所需圈数 2500 圈超过 100 圈/);
    expectThrow('knitting-crochet-granny', '30,0.1', /每圈边长增量须在 0\.2~20 之间/);
    expectThrow('knitting-crochet-granny', '501,2', /目标边长须在 1~500 之间/);

    /* 23 拼花毯单元数与用线 */
    expect('knitting-crochet-blanket', '120,160,12,12,22,8', /^10 列 × 14 行 = 140 片单元花，成品约 120×168 cm（较目标 宽\+0、高\+8 cm）；净用线 3080 g，含 8% 损耗共约 3326\.4 g$/);
    expect('knitting-crochet-blanket', '100,100,10,10,20,0', /^10 列 × 10 行 = 100 片单元花，成品约 100×100 cm（较目标 宽\+0、高\+0 cm）；净用线 2000 g，含 0% 损耗共约 2000 g$/);
    expect('knitting-crochet-blanket', '31,44,10,15,25,5', /^4 列 × 3 行 = 12 片单元花，成品约 40×45 cm（较目标 宽\+9、高\+1 cm）；净用线 300 g，含 5% 损耗共约 315 g$/);
    expectThrow('knitting-crochet-blanket', '1000,1000,0.5,0.5,1,10', /超过 50000 片/);
    expectThrow('knitting-crochet-blanket', '120,160,12,12,22,51', /拼接损耗须在 0~50 之间/);
    expectThrow('knitting-crochet-blanket', '4,160,12,12,22,8', /目标毯宽须在 5~1000 之间/);

    /* 24 C2C 方块排布 */
    expect('knitting-crochet-c2c', '50,35,5', /^C2C 方块排布：10 列 × 7 行 = 70 块，成品约 50×35 cm（较目标 宽\+0、高\+0 cm）；对角共 16 行：前 7 行逐行加 1 块（至每行 7 块），随后 3 行每行保持 7 块，最后 6 行逐行减 1 块$/);
    expect('knitting-crochet-c2c', '15,15,5', /^C2C 方块排布：3 列 × 3 行 = 9 块，成品约 15×15 cm（较目标 宽\+0、高\+0 cm）；对角共 5 行：前 3 行逐行加 1 块，后 2 行逐行减 1 块$/);
    expect('knitting-crochet-c2c', '11,11,5', /3 列 × 3 行 = 9 块，成品约 15×15 cm（较目标 宽\+4、高\+4 cm）/);
    expect('knitting-crochet-c2c', '5,20,5', /^C2C 方块排布：1 列 × 4 行 = 4 块.*对角共 4 行：每行 1 块，逐行直织$/);
    expectThrow('knitting-crochet-c2c', '500,500,0.5', /方块数量 1000×1000 过大/);
    expectThrow('knitting-crochet-c2c', '50,35,0.4', /单块边长须在 0\.5~50 之间/);
    expectThrow('knitting-crochet-c2c', '0.5,35,5', /目标宽须在 1~500 之间/);

    /* 25 圈织条纹用线配比 */
    expect('knitting-crochet-stripe-weight', '6,6,8,2,1,100', /^共 8 圈、累计 216 针：A 色 4 圈累计 84 针（38\.9%）→ 38\.89 g；B 色 4 圈累计 132 针（61\.1%）→ 61\.11 g$/);
    expect('knitting-crochet-stripe-weight', '20,0,4,1,2,40', /^共 4 圈、累计 80 针：A 色 2 圈累计 40 针（50%）→ 20 g；B 色 2 圈累计 40 针（50%）→ 20 g$/);
    expect('knitting-crochet-stripe-weight', '10,2,3,3,1,30', /^共 3 圈、累计 36 针：A 色 3 圈累计 36 针（100%）→ 30 g；B 色 0 圈累计 0 针（0%）→ 0 g$/);
    expect('knitting-crochet-stripe-weight', '20,-2,5,2,1,10', /^共 5 圈、累计 80 针：A 色 3 圈累计 50 针（62\.5%）→ 6\.25 g；B 色 2 圈累计 30 针（37\.5%）→ 3\.75 g$/);
    expectThrow('knitting-crochet-stripe-weight', '6,6,8,9,1,100', /A 色圈数不能多于总圈数/);
    expectThrow('knitting-crochet-stripe-weight', '10,-10,3,1,1,50', /第 2 圈仅 0 针/);
    expectThrow('knitting-crochet-stripe-weight', '6,6,8,2,3,100', /起始色须在 1~2 的整数范围内/);
    expectThrow('knitting-crochet-stripe-weight', '6,6,8,2,1,0', /总用线须在 0\.1~1000000 之间/);

    /* 26 方格钩织起针与尺寸 */
    expect('knitting-crochet-filet', '20,24,1,1', /^起 61 针锁针（20 格 × 3 针 \+ 1 针边针），织 24 行；成品约 20×24 cm，共 480 格$/);
    expect('knitting-crochet-filet', '1,1,0.2,0.2', /^起 4 针锁针（1 格 × 3 针 \+ 1 针边针），织 1 行；成品约 0\.2×0\.2 cm，共 1 格$/);
    expect('knitting-crochet-filet', '200,500,20,20', /^起 601 针锁针（200 格 × 3 针 \+ 1 针边针），织 500 行；成品约 4000×10000 cm，共 100000 格$/);
    expectThrow('knitting-crochet-filet', '0,24,1,1', /图案宽度须在 1~200 的整数范围内/);
    expectThrow('knitting-crochet-filet', '20,501,1,1', /图案高度须在 1~500 的整数范围内/);
    expectThrow('knitting-crochet-filet', '20,24,0.1,1', /每格宽须在 0\.2~20 之间/);
    expectThrow('knitting-crochet-filet', '20,24,1,20.1', /每格高须在 0\.2~20 之间/);

    /* 27 图解行列校验 */
    expect('knitting-chart-size', 'K P O /\nK O / P\nP K K \\', /^3 行 × 4 针（共 12 格），各行宽度一致$/);
    expect('knitting-chart-size', 'K P / \\', /^单行图解：1 行 × 4 针（共 4 格）$/);
    expect('knitting-chart-size', 'K,P;P,K', /^2 行 × 2 针（共 4 格），各行宽度一致$/);
    expect('knitting-chart-size', 'K，P，O\nC，X，C\nX，C，X', /^3 行 × 3 针（共 9 格），各行宽度一致$/);
    expectThrow('knitting-chart-size', 'K P\nK P O', /第 2 行有 3 格，与第 1 行的 2 格不一致/);
    expectThrow('knitting-chart-size', 'K Q\nP K', /第 1 行第 2 个符号“Q”无法识别/);
    expectThrow('knitting-chart-size', '; ;', /图解内容不能为空/);

    /* 28 图解符号计数 */
    expect('knitting-chart-symbols', 'K P O /\nK O / P', /^K（下针）2 个、P（上针）2 个、O（空加针）2 个、\/（左上二并一）2 个；合计 8 个符号$/);
    expect('knitting-chart-symbols', 'K O /\nP P K C X \\', /^K（下针）2 个、P（上针）2 个、O（空加针）1 个、\/（左上二并一）1 个、\\（右上二并一）1 个、X（滑针）1 个、C（交叉针）1 个；合计 9 个符号$/);
    expect('knitting-chart-symbols', 'X', /^X（滑针）1 个；合计 1 个符号$/);
    expectThrow('knitting-chart-symbols', 'K Z', /第 1 行第 2 个符号“Z”无法识别/);
    expectThrow('knitting-chart-symbols', ',', /图解内容不能为空/);

    /* 29 图解整行镜像 */
    expect('knitting-chart-mirror', 'K O / K P \\ C', /^镜像行（7 针）：C \/ P K \\ O K$/);
    expect('knitting-chart-mirror', 'K', /^镜像行（1 针）：K$/);
    expect('knitting-chart-mirror', '/ / \\', /^镜像行（3 针）：\/ \\ \\$/);
    expect('knitting-chart-mirror', 'O，X，P', /^镜像行（3 针）：P X O$/);
    expectThrow('knitting-chart-mirror', 'K P\nK P', /镜像只处理单行图解/);
    expectThrow('knitting-chart-mirror', 'K Z', /第 2 个符号“Z”无法识别/);
    expectThrow('knitting-chart-mirror', ';', /镜像只处理单行图解|不能为空/);

    /* 30 图解逐行配平校验 */
    expect('knitting-chart-width-check', 'K O / K\nK P K K\nK O / K O\nK P K P K', /^共 4 行，配平通过：起针 4 针 → 结束 5 针（空加针 3 个、并针 2 个，净加 1 针）；逐行行末针数：4 → 4 → 5 → 5 针$/);
    expect('knitting-chart-width-check', 'K P\nK P', /^共 2 行，配平通过：起针 2 针 → 结束 2 针（空加针 0 个、并针 0 个，净变化 0 针）；逐行行末针数：2 → 2 针$/);
    expect('knitting-chart-width-check', '/ K /', /^共 1 行，配平通过：起针 5 针 → 结束 3 针（空加针 0 个、并针 2 个，净减 2 针）；逐行行末针数：3 针$/);
    expect('knitting-chart-width-check', 'K O O K', /^共 1 行，配平通过：起针 2 针 → 结束 4 针（空加针 2 个、并针 0 个，净加 2 针）；逐行行末针数：4 针$/);
    expectThrow('knitting-chart-width-check', 'K O / K\nK P K K\nK O O K', /第 3 行有 4 格、净变化 \+2 针，推得织前 2 针，但上一行行末为 4 针，行首行末不衔接（差 -2 针）/);
    expectThrow('knitting-chart-width-check', 'O O', /推得织前仅 0 针，起针数至少为 1/);
    expectThrow('knitting-chart-width-check', 'K Z', /无法识别/);

    /* 31 提花循环居中排布 */
    expect('knitting-chart-repeat-center', '120,12,1', /^9 组完整花型共 108 针，左右各留 6 针（边针 1 针 \+ 居中余针 5 针），合计 120 针$/);
    expect('knitting-chart-repeat-center', '120,12,0', /^10 组完整花型共 120 针，左右各留 0 针边针，合计 120 针$/);
    expect('knitting-chart-repeat-center', '2,2,0', /^1 组完整花型共 2 针，左右各留 0 针边针，合计 2 针$/);
    expect('knitting-chart-repeat-center', '14,6,0', /^2 组完整花型共 12 针，左右各留 1 针（边针 0 针 \+ 居中余针 1 针），合计 14 针$/);
    expectThrow('knitting-chart-repeat-center', '13,6,0', /余 1 针，无法左右对称居中/);
    expectThrow('knitting-chart-repeat-center', '4,6,1', /不足以排 1 组 6 针的花型/);
    expectThrow('knitting-chart-repeat-center', '120,1,1', /花型循环针数须在 2~200 的整数范围内/);

    /* 32 片织图解实织行数 */
    expect('knitting-chart-rs-rows', '12,0', /^实织 23 行：正面 12 行、反面 11 行（图解只画正面行，奇偶行交替正反面）$/);
    expect('knitting-chart-rs-rows', '12,1', /^实织 12 行：正面 6 行、反面 6 行（图解已含反面行，第 1 行为正面）$/);
    expect('knitting-chart-rs-rows', '11,1', /^实织 11 行：正面 6 行、反面 5 行（图解已含反面行，第 1 行为正面）$/);
    expect('knitting-chart-rs-rows', '1,0', /^实织 1 行：正面 1 行、反面 0 行/);
    expect('knitting-chart-rs-rows', '1,1', /^实织 1 行：正面 1 行、反面 0 行/);
    expectThrow('knitting-chart-rs-rows', '12,2', /是否含反面行须在 0~1 的整数范围内/);
    expectThrow('knitting-chart-rs-rows', '0,1', /图解标注行数须在 1~500 的整数范围内/);

    /* 33 配色图解用色占比 */
    expect('knitting-chart-color-ratio', 'A A B B C C\nA B B B C C\nA A B B C C', /^A 5 格（27\.8%）、B 7 格（38\.9%）、C 6 格（33\.3%）；共 18 格、3 种颜色$/);
    expect('knitting-chart-color-ratio', '红 红 白\n红 白 白', /^红 3 格（50%）、白 3 格（50%）；共 6 格、2 种颜色$/);
    expect('knitting-chart-color-ratio', 'A1', /^A1 1 格（100%）；共 1 格、1 种颜色$/);
    expect('knitting-chart-color-ratio', 'A,B;B,A', /^A 2 格（50%）、B 2 格（50%）；共 4 格、2 种颜色$/);
    expectThrow('knitting-chart-color-ratio', 'A B\nA', /第 2 行有 1 格，与第 1 行的 2 格不一致/);
    expectThrow('knitting-chart-color-ratio', 'A B\nA /', /第 2 行第 2 格“\/”不是有效颜色标记/);
    expectThrow('knitting-chart-color-ratio', 'LIGHTBLUE A', /第 1 行第 1 格“LIGHTBLUE”不是有效颜色标记/);

    /* 34 花型循环适配目标宽度 */
    expect('knitting-chart-repeat-width', '100,22,12,2', /^目标 100 cm 按 22 针\/10cm 约 220 针：可排 18 组完整循环（216 针）\+ 边针 4 针 = 起 220 针，成品宽约 100 cm（与目标一致）$/);
    expect('knitting-chart-repeat-width', '95,22,12,2', /^目标 95 cm 按 22 针\/10cm 约 209 针：可排 17 组完整循环（204 针）\+ 边针 4 针 = 起 208 针，成品宽约 94\.55 cm（较目标窄 0\.45 cm，余 1 针）$/);
    expect('knitting-chart-repeat-width', '10,10,2,0', /^目标 10 cm 按 10 针\/10cm 约 10 针：可排 5 组完整循环（10 针）\+ 边针 0 针 = 起 10 针，成品宽约 10 cm（与目标一致）$/);
    expectThrow('knitting-chart-repeat-width', '5,22,12,2', /目标宽度内排不下 1 组花型/);
    expectThrow('knitting-chart-repeat-width', '300,0.5,200,50', /目标宽度内排不下 1 组花型/);
    expectThrow('knitting-chart-repeat-width', '100,22,1,2', /花型循环针数须在 2~200 的整数范围内/);

    /* 35 麻花扭针行号 */
    expect('knitting-chart-cable-crossings', '60,6,6', /^共扭麻花 10 次：第 6、12、18、24、30、36、42、48、54、60 行；末次后余 0 行$/);
    expect('knitting-chart-cable-crossings', '1,2,1', /^共扭麻花 1 次：第 1 行；末次后余 0 行$/);
    expect('knitting-chart-cable-crossings', '100,6,6', /^共扭麻花 16 次：第 6、12、…、96 行（每 6 行一次）；末次后余 4 行$/);
    expect('knitting-chart-cable-crossings', '20,5,8', /^共扭麻花 3 次：第 8、13、18 行；末次后余 2 行$/);
    expectThrow('knitting-chart-cable-crossings', '10,4,11', /首次扭针行号须在 1~10 之间/);
    expectThrow('knitting-chart-cable-crossings', '10,1,2', /扭针间隔须在 2~200 的整数范围内/);
    expectThrow('knitting-chart-cable-crossings', '0,4,1', /总行数须在 1~2000 的整数范围内/);

    /* 36 线标克重绞长换算 */
    expect('knitting-yarn-label-metric', '50,220', /^每团 50 g 含线约 110 m；每克约 2\.2 m，每米约 0\.4545 g（每 100 g 为 220 m）$/);
    expect('knitting-yarn-label-metric', '100,250', /^每团 100 g 含线约 250 m；每克约 2\.5 m，每米约 0\.4 g（每 100 g 为 250 m）$/);
    expect('knitting-yarn-label-metric', '1,1', /^每团 1 g 含线约 0\.01 m；每克约 0\.01 m，每米约 100 g（每 100 g 为 1 m）$/);
    expectThrow('knitting-yarn-label-metric', '0,220', /每团重须在 1~1000 之间/);
    expectThrow('knitting-yarn-label-metric', '50,5001', /每 100 g 长度须在 1~5000 之间/);

    /* 37 按长度算用线与团数 */
    expect('knitting-yarn-from-length', '420,220,50', /^净需约 190\.91 g（420 m ÷ 220 m\/100g）；每团 50 g，应买 4 团共 200 g、可用约 440 m，余约 20 m$/);
    expect('knitting-yarn-from-length', '220,220,50', /^净需约 100 g（220 m ÷ 220 m\/100g）；每团 50 g，应买 2 团共 100 g、可用约 220 m，余约 0 m$/);
    expect('knitting-yarn-from-length', '1,10000,1000', /^净需约 0\.01 g（1 m ÷ 10000 m\/100g）；每团 1000 g，应买 1 团共 1000 g、可用约 100000 m，余约 99999 m$/);
    expect('knitting-yarn-from-length', '441,220,50', /^净需约 200\.45 g.*应买 5 团共 250 g、可用约 550 m，余约 109 m$/);
    expectThrow('knitting-yarn-from-length', '100000,1,0.5', /应买团数超过 100000 团/);
    expectThrow('knitting-yarn-from-length', '420,220,0.4', /每团净重须在 0\.5~1000 之间/);
    expectThrow('knitting-yarn-from-length', '0,220,50', /需要线长须在 1~100000 之间/);

    /* 38 织片耗线密度换算 */
    expect('knitting-yarn-swatch-weight', '15,15,4.5', /^织片面积 225 cm²、重 4\.5 g：每 10×10 cm 约用线 2 g，每克线可织约 50 cm²$/);
    expect('knitting-yarn-swatch-weight', '1,1,0.1', /^织片面积 1 cm²、重 0\.1 g：每 10×10 cm 约用线 10 g，每克线可织约 10 cm²$/);
    expect('knitting-yarn-swatch-weight', '20,10,36', /^织片面积 200 cm²、重 36 g：每 10×10 cm 约用线 18 g，每克线可织约 5\.56 cm²$/);
    expectThrow('knitting-yarn-swatch-weight', '0,15,4.5', /织片宽须在 1~200 之间/);
    expectThrow('knitting-yarn-swatch-weight', '15,15,0.05', /织片重须在 0\.1~5000 之间/);

    /* 39 成衣面积法估用线 */
    expect('knitting-yarn-garment-weight', '100,60,55,30,18,10', /^大身 6000 cm² \+ 两袖 3300 cm² = 9300 cm²；按每 100 cm² 用线 18 g 净需 1674 g，加 10% 损耗共约 1841\.4 g（1\.84 kg）$/);
    expect('knitting-yarn-garment-weight', '50,40,10,10,10,0', /^大身 2000 cm² \+ 两袖 200 cm² = 2200 cm²；按每 100 cm² 用线 10 g 净需 220 g，加 0% 损耗共约 220 g（0\.22 kg）$/);
    expect('knitting-yarn-garment-weight', '100,60,55,30,18,50', /净需 1674 g，加 50% 损耗共约 2511 g（2\.51 kg）/);
    expectThrow('knitting-yarn-garment-weight', '29,60,55,30,18,10', /成衣胸围须在 30~200 之间/);
    expectThrow('knitting-yarn-garment-weight', '100,60,55,30,18,51', /损耗须在 0~50 之间/);
    expectThrow('knitting-yarn-garment-weight', '100,19,55,30,18,10', /衣长须在 20~150 之间/);

    /* 40 余线可织面积与长度 */
    expect('knitting-yarn-leftover', '45,220,2', /^余线 45 g 约 99 m，按每 100 cm² 用线 2 g 可织约 2250 cm²（约 22 个 10×10 cm 方块）$/);
    expect('knitting-yarn-leftover', '10,100,10', /^余线 10 g 约 10 m，按每 100 cm² 用线 10 g 可织约 100 cm²（约 1 个 10×10 cm 方块）$/);
    expect('knitting-yarn-leftover', '0.1,1000,0.1', /余线 0\.1 g 约 1 m.*可织约 100 cm²（约 1 个 10×10 cm 方块）/);
    expect('knitting-yarn-leftover', '5,100,10', /余线 5 g 约 5 m.*可织约 50 cm²（约 0 个 10×10 cm 方块）/);
    expectThrow('knitting-yarn-leftover', '0,220,2', /余线重须在 0\.1~100000 之间/);
    expectThrow('knitting-yarn-leftover', '45,220,0', /每 10 cm 见方用线须在 0\.1~1000 之间/);

    /* 41 合股线密度换算 */
    expect('knitting-yarn-ply', '1100,3,50', /^3 股合股后每 100 g 约 366\.67 m；每团 50 g 约 183\.33 m，每米约 0\.2727 g$/);
    expect('knitting-yarn-ply', '100,2,100', /^2 股合股后每 100 g 约 50 m；每团 100 g 约 50 m，每米约 2 g$/);
    expect('knitting-yarn-ply', '2200,3,100', /^3 股合股后每 100 g 约 733\.33 m；每团 100 g 约 733\.33 m，每米约 0\.1364 g$/);
    expectThrow('knitting-yarn-ply', '1100,1,50', /合股股数须在 2~12 的整数范围内/);
    expectThrow('knitting-yarn-ply', '1100,2.5,50', /合股股数必须是整数/);
    expectThrow('knitting-yarn-ply', '0,3,50', /单股每 100 g 长度须在 1~20000 之间/);

    /* 42 双色提花用线分配 */
    expect('knitting-yarn-colorwork-weight', '400,70,200,10', /^主色 70%：净 280 g → 含 10% 损耗 308 g（约 616 m）；配色 30%：净 120 g → 含损耗 132 g（约 264 m）；合计 440 g$/);
    expect('knitting-yarn-colorwork-weight', '100,0,100,0', /^主色 0%：净 0 g → 含 0% 损耗 0 g（约 0 m）；配色 100%：净 100 g → 含损耗 100 g（约 100 m）；合计 100 g$/);
    expect('knitting-yarn-colorwork-weight', '100,100,100,10', /^主色 100%：净 100 g → 含 10% 损耗 110 g（约 110 m）；配色 0%：净 0 g → 含损耗 0 g（约 0 m）；合计 110 g$/);
    expectThrow('knitting-yarn-colorwork-weight', '400,101,200,10', /主色占比须在 0~100 之间/);
    expectThrow('knitting-yarn-colorwork-weight', '400,70,200,51', /损耗须在 0~50 之间/);

    /* 43 单件用线成本 */
    expect('knitting-yarn-project-cost', '4,39,10,12', /^线材 4 团 × 39 元 = 156 元，加运费 10 元、配件 12 元，单件成本共 178 元（含运每团 41\.5 元）$/);
    expect('knitting-yarn-project-cost', '1,0.01,0,0', /^线材 1 团 × 0\.01 元 = 0\.01 元，加运费 0 元、配件 0 元，单件成本共 0\.01 元（含运每团 0\.01 元）$/);
    expect('knitting-yarn-project-cost', '10,25.5,8,30', /^线材 10 团 × 25\.5 元 = 255 元，加运费 8 元、配件 30 元，单件成本共 293 元（含运每团 26\.3 元）$/);
    expectThrow('knitting-yarn-project-cost', '0,39,10,12', /需买团数须在 1~10000 的整数范围内/);
    expectThrow('knitting-yarn-project-cost', '4,0,10,12', /每团价格须在 0\.01~10000 之间/);
    expectThrow('knitting-yarn-project-cost', '4,39,-1,12', /运费须在 0~10000 之间/);

    /* 44 换线替用团数换算 */
    expect('knitting-yarn-substitute', '50,110,6,100,200', /^原线 6 团共 660 m、300 g；新线需 4 团（每团 100 g、200 m），共 400 g、可用 800 m（余 140 m），比原线重 100 g$/);
    expect('knitting-yarn-substitute', '50,100,4,100,200', /^原线 4 团共 400 m、200 g；新线需 2 团（每团 100 g、200 m），共 200 g、可用 400 m（余 0 m），与原线等重$/);
    expect('knitting-yarn-substitute', '100,200,4,50,250', /^原线 4 团共 800 m、400 g；新线需 4 团（每团 50 g、250 m），共 200 g、可用 1000 m（余 200 m），比原线轻 200 g$/);
    expectThrow('knitting-yarn-substitute', '0.5,5000,1000,1000,1', /新线需买 5000000 团，超过 100000 团/);
    expectThrow('knitting-yarn-substitute', '50,110,0,100,200', /原线需团数须在 1~1000 的整数范围内/);
    expectThrow('knitting-yarn-substitute', '50,110,6,0.4,200', /新线每团重须在 0\.5~1000 之间/);

    /* 45 余线可续织行数 */
    expect('knitting-yarn-remaining-rows', '20,18,45,3.5', /^已织 20 行平均每行耗线 0\.9 g；余线 45 g 约可再织 50 行（约 17\.5 cm），连前共 70 行$/);
    expect('knitting-yarn-remaining-rows', '1,1,1,1', /^已织 1 行平均每行耗线 1 g；余线 1 g 约可再织 1 行（约 0\.1 cm），连前共 2 行$/);
    expect('knitting-yarn-remaining-rows', '10,20,1,5', /^已织 10 行平均每行耗线 2 g；余线 1 g 约可再织 0 行（约 0 cm），连前共 10 行$/);
    expect('knitting-yarn-remaining-rows', '30,3,0.9,2', /^已织 30 行平均每行耗线 0\.1 g；余线 0\.9 g 约可再织 9 行（约 1\.8 cm），连前共 39 行$/);
    expectThrow('knitting-yarn-remaining-rows', '1,0.01,100000,100', /超过 1000000 行上限/);
    expectThrow('knitting-yarn-remaining-rows', '0,18,45,3.5', /已织行数须在 1~20000 的整数范围内/);
    expectThrow('knitting-yarn-remaining-rows', '20,18,45,0.05', /每 10 行高度须在 0\.1~100 之间/);

    /* 46 两线单价对比 */
    expect('knitting-yarn-price-compare', '39,50,110,68,100,200', /^A 线：0\.3545 元\/m、0\.78 元\/g；B 线：0\.34 元\/m、0\.68 元\/g；按长度 B 线更省（每米约省 4\.1%），按重量 B 线更省（每克约省 12\.8%）$/);
    expect('knitting-yarn-price-compare', '40,100,200,20,50,100', /按长度 两者每米价相同，按重量 两者每克价相同/);
    expect('knitting-yarn-price-compare', '20,100,100,30,100,100', /按长度 A 线更省（每米约省 33\.3%），按重量 A 线更省（每克约省 33\.3%）/);
    expect('knitting-yarn-price-compare', '40,100,200,16,50,100', /A 线：0\.2 元\/m、0\.4 元\/g；B 线：0\.16 元\/m、0\.32 元\/g；按长度 B 线更省（每米约省 20%），按重量 B 线更省（每克约省 20%）/);
    expectThrow('knitting-yarn-price-compare', '0,50,110,68,100,200', /A 线每团价格须在 0\.01~100000 之间/);
    expectThrow('knitting-yarn-price-compare', '39,50,110,68,0.4,200', /B 线每团重须在 0\.5~1000 之间/);

    /* 47 按尺寸缩放用线 */
    expect('knitting-yarn-size-scale', '50,60,400,55,66,10', /^新版面积是原版的 1\.21 倍（121%），净需约 484 g，加 10% 备损共约 532\.4 g$/);
    expect('knitting-yarn-size-scale', '10,10,100,10,10,0', /^新版面积是原版的 1 倍（100%），净需约 100 g，加 0% 备损共约 100 g$/);
    expect('knitting-yarn-size-scale', '20,30,200,10,15,0', /^新版面积是原版的 0\.25 倍（25%），净需约 50 g，加 0% 备损共约 50 g$/);
    expectThrow('knitting-yarn-size-scale', '0,60,400,55,66,10', /原版宽须在 1~1000 之间/);
    expectThrow('knitting-yarn-size-scale', '50,60,400,55,66,51', /备损须在 0~50 之间/);

    /* 48 买线预算可买量 */
    expect('knitting-yarn-budget', '300,39,10,100,200', /^预算 300 元扣运费 10 元后，可买 7 团（花 273 元），结余 17 元；共 700 g、约 1400 m 线$/);
    expect('knitting-yarn-budget', '10,5,0,50,100', /^预算 10 元扣运费 0 元后，可买 2 团（花 10 元），结余 0 元；共 100 g、约 100 m 线$/);
    expectThrow('knitting-yarn-budget', '8,39,10,50,100', /预算 8 元不足以支付运费 10 元/);
    expectThrow('knitting-yarn-budget', '40,39,10,50,100', /扣除运费后仅剩 30 元，不足以买 1 团/);
    expectThrow('knitting-yarn-budget', '0,39,10,50,100', /预算须在 0\.01~10000000 之间/);

    /* 49 流苏用线估算 */
    expect('knitting-yarn-tassel', '20,6,25,200,10', /^20 束 × 6 股 = 120 股，每股 25 cm，共 3000 cm = 30 m；按每 100 g 200 m 净需 15 g，加 10% 损耗约 16\.5 g$/);
    expect('knitting-yarn-tassel', '1,1,1,1,0', /^1 束 × 1 股 = 1 股，每股 1 cm，共 1 cm = 0\.01 m；按每 100 g 1 m 净需 1 g，加 0% 损耗约 1 g$/);
    expect('knitting-yarn-tassel', '10,3,20,150,5', /^10 束 × 3 股 = 30 股，每股 20 cm，共 600 cm = 6 m；按每 100 g 150 m 净需 4 g，加 5% 损耗约 4\.2 g$/);
    expectThrow('knitting-yarn-tassel', '0,6,25,200,10', /流苏数量须在 1~1000 的整数范围内/);
    expectThrow('knitting-yarn-tassel', '20,51,25,200,10', /每束股数须在 1~50 的整数范围内/);
    expectThrow('knitting-yarn-tassel', '20,6,101,200,10', /每股长须在 1~100 之间/);

    /* 50 码盎司线标换算 */
    expect('knitting-yarn-imperial', '120,3.5', /^120 yd ≈ 109\.73 m，3\.5 oz ≈ 99\.22 g；折合每 100 g 约 110\.59 m$/);
    expect('knitting-yarn-imperial', '1,0.01', /^1 yd ≈ 0\.91 m，0\.01 oz ≈ 0\.28 g；折合每 100 g 约 322\.55 m$/);
    expect('knitting-yarn-imperial', '1000,10', /^1000 yd ≈ 914\.4 m，10 oz ≈ 283\.5 g；折合每 100 g 约 322\.55 m$/);
    expectThrow('knitting-yarn-imperial', '0,3.5', /线标长度须在 1~100000 之间/);
    expectThrow('knitting-yarn-imperial', '120,0', /线标重量须在 0\.01~10000 之间/);
    expectThrow('knitting-yarn-imperial', '120,10001', /线标重量须在 0\.01~10000 之间/);

    var total = passed + failed;
    if (failed) {
      console.error('knitting.js 自测失败：' + failed + '/' + total + ' 项检查未通过');
      if (typeof process !== 'undefined') process.exitCode = 1;
    } else {
      console.log('knitting.js 自测通过：' + passed + '/' + total + ' 项检查（' + ids.length + ' 个工具的示例与边界全部通过）');
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
})();
