/* craft.js - 手账 / 纸艺 / 折纸 / 相册 / 贴纸 / 手工装饰材料尺寸排布工具（20 项）
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)，按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 craft- 前缀并注册到 life 分类；只做纸品与装饰材料的尺寸、排布、用量算术。
 * 与 printing.js 区分：不做印张开料、出血文件、拼版、书脊、装订与网点。
 * 单位约定：长度 mm / cm / m，厚度 mm，角度无，百分比以 100 表示 100%。
 * 直接用 node craft.js 运行内置自测。
 */
(function () {
  'use strict';

  var local = {};
  var calc = typeof globalThis.calc === 'function' ? globalThis.calc
    : function (id, cat, name, desc, sample, fn) { local[id] = { id: id, cat: cat, name: name, desc: desc, sample: sample, fn: fn }; };

  function num(x, label, lo, hi, integer) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error(label + '必须是有限数字');
    if (integer && !Number.isInteger(x)) throw Error(label + '必须是整数');
    if (x < lo || x > hi) throw Error(label + '须在 ' + lo + '~' + hi + ' 之间');
    return x;
  }
  function mm(x, label, lo, hi) { return num(x, label, lo == null ? 1 : lo, hi == null ? 3000 : hi); }
  function cm(x, label, lo, hi) { return num(x, label, lo == null ? 1 : lo, hi == null ? 1000 : hi); }
  function nonneg(x, label, hi) { return num(x, label, 0, hi == null ? 200 : hi); }
  function pct(x, label) { return num(x, label, 0, 100); }
  function int(x, label, hi) { return num(x, label, 1, hi == null ? 10000 : hi, true); }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('结果超出可计算范围');
    var v = Number(x.toFixed(d == null ? 2 : d));
    return String(Object.is(v, -0) ? 0 : v);
  }

  // 1. 手账方格总数
  calc('craft-grid-page', 'life', '手账方格总数',
    '页宽 mm,页高 mm,四边统一边距 mm,格距 mm；计算边距内可排列数、行数与总格数',
    '148,210,10,5', function (w, h, m, step) {
      mm(w, '页宽', 50, 1000); mm(h, '页高', 50, 1000);
      nonneg(m, '边距', 100); mm(step, '格距', 2, 50);
      if (2 * m >= Math.min(w, h)) throw Error('边距过大，内页无可用区域');
      var cols = Math.floor((w - 2 * m) / step), rows = Math.floor((h - 2 * m) / step);
      if (cols < 1 || rows < 1) throw Error('格距大于可用区域，无法排满一格');
      return cols + ' 列 × ' + rows + ' 行，共 ' + (cols * rows) + ' 格（余宽 ' +
        fmt(w - 2 * m - cols * step, 1) + ' mm，余高 ' + fmt(h - 2 * m - rows * step, 1) + ' mm）';
    });

  // 2. 周计划单日格宽
  calc('craft-weekly-col', 'life', '周计划单日格宽',
    '页宽 mm,左右边距 mm,日格间距 mm,天数；均分每日格宽，天数取 1~14',
    '210,12,3,7', function (w, m, gap, days) {
      mm(w, '页宽', 50, 1000); nonneg(m, '左右边距', 100);
      nonneg(gap, '日格间距', 30); int(days, '天数', 14);
      var avail = w - 2 * m, usable = avail - gap * (days - 1);
      if (2 * m >= w || usable <= 0) throw Error('边距或间距过大，日格无可用宽度');
      return '每日格宽 ' + fmt(usable / days, 2) + ' mm（' + days + ' 天，总可用 ' + fmt(avail, 1) + ' mm）';
    });

  // 3. 和纸胶带分段数
  calc('craft-washi-pieces', 'life', '和纸胶带分段数',
    '整卷长 m,每段长 cm,损耗率 %；扣除损耗后可裁段数与余量 cm',
    '10,12,5', function (roll, seg, loss) {
      mm(roll, '整卷长', 0.5, 200); mm(seg, '每段长', 1, 500); pct(loss, '损耗率');
      var total = roll * 100 * (1 - loss / 100), n = Math.floor(total / seg);
      if (n < 1) throw Error('有效长度不足一段，请缩短每段长');
      return n + ' 段，每段 ' + fmt(seg, 1) + ' cm，余 ' + fmt(total - n * seg, 1) +
        ' cm（有效长 ' + fmt(total, 1) + ' cm）';
    });

  // 4. 胶带分装需用卷数
  calc('craft-washi-rolls', 'life', '胶带分装需用卷数',
    '单段长 cm,需要段数,每卷长 m；向上取整所需整卷数与末卷剩余 cm',
    '15,40,5', function (seg, pieces, roll) {
      mm(seg, '单段长', 1, 500); int(pieces, '需要段数', 10000); mm(roll, '每卷长', 0.5, 200);
      var need = seg * pieces, per = roll * 100, rolls = Math.ceil(need / per);
      return '需 ' + rolls + ' 卷（总长 ' + fmt(need, 1) + ' cm，末卷余 ' +
        fmt(rolls * per - need, 1) + ' cm）';
    });

  // 5. 方形贴纸整版排布
  calc('craft-sticker-sheet', 'life', '方形贴纸整版排布',
    '底纸宽 mm,高 mm,贴纸宽 mm,高 mm,间距 mm；行列数、枚数、面积利用率 % 与余边',
    '210,297,45,30,3', function (sw, sh, w, h, gap) {
      mm(sw, '底纸宽', 20, 2000); mm(sh, '底纸高', 20, 2000);
      mm(w, '贴纸宽', 3, 500); mm(h, '贴纸高', 3, 500); nonneg(gap, '间距', 50);
      var cols = Math.floor((sw + gap) / (w + gap)), rows = Math.floor((sh + gap) / (h + gap));
      if (cols < 1 || rows < 1) throw Error('贴纸尺寸超过底纸，无法排布');
      var count = cols * rows;
      return cols + ' 列 × ' + rows + ' 行，共 ' + count + ' 枚，利用率 ' +
        fmt(count * w * h / (sw * sh) * 100, 1) + '%，余边 ' +
        fmt(sw - cols * w - (cols - 1) * gap, 1) + '×' + fmt(sh - rows * h - (rows - 1) * gap, 1) + ' mm';
    });

  // 6. 圆形贴纸方排枚数
  calc('craft-sticker-round', 'life', '圆形贴纸方排枚数',
    '底纸宽 mm,高 mm,圆直径 mm,圆间距 mm；按方排计算枚数与圆面积利用率 %',
    '210,297,30,3', function (sw, sh, d, gap) {
      mm(sw, '底纸宽', 20, 2000); mm(sh, '底纸高', 20, 2000);
      mm(d, '圆直径', 5, 500); nonneg(gap, '圆间距', 50);
      var step = d + gap, cols = Math.floor(sw / step), rows = Math.floor(sh / step);
      if (cols < 1 || rows < 1) throw Error('圆形贴纸超过底纸，无法排布');
      var count = cols * rows;
      return cols + ' 列 × ' + rows + ' 行，共 ' + count + ' 枚，圆面积利用率 ' +
        fmt(count * Math.PI * (d / 2) * (d / 2) / (sw * sh) * 100, 1) + '%';
    });

  // 7. 模切贴纸刀版单元
  calc('craft-sticker-diecut', 'life', '模切贴纸刀版单元',
    '成品宽 mm,高 mm,单侧出血 mm,刀线间距 mm；刀版外廓与含间距占位单元 mm',
    '50,40,3,4', function (w, h, bleed, gap) {
      mm(w, '成品宽', 5, 500); mm(h, '成品高', 5, 500);
      nonneg(bleed, '单侧出血', 20); nonneg(gap, '刀线间距', 50);
      var dw = w + 2 * bleed, dh = h + 2 * bleed;
      return '刀版 ' + fmt(dw, 1) + '×' + fmt(dh, 1) + ' mm，含刀间距占位 ' +
        fmt(dw + gap, 1) + '×' + fmt(dh + gap, 1) + ' mm';
    });

  // 8. 相册照片排版
  calc('craft-album-layout', 'life', '相册照片排版',
    '相册页宽 mm,高 mm,照片宽 mm,高 mm,照片间距 mm；可放张数与居中单边留白 mm',
    '210,210,100,70,5', function (pw, ph, w, h, gap) {
      mm(pw, '页宽', 50, 1000); mm(ph, '页高', 50, 1000);
      mm(w, '照片宽', 10, 500); mm(h, '照片高', 10, 500); nonneg(gap, '照片间距', 50);
      var cols = Math.floor((pw + gap) / (w + gap)), rows = Math.floor((ph + gap) / (h + gap));
      if (cols < 1 || rows < 1) throw Error('照片尺寸超过相册页，无法排版');
      var mx = (pw - cols * w - (cols - 1) * gap) / 2, my = (ph - rows * h - (rows - 1) * gap) / 2;
      return cols + '×' + rows + ' = ' + cols * rows + ' 张，单边留白 ' +
        fmt(mx, 1) + '×' + fmt(my, 1) + ' mm';
    });

  // 9. 卡纸相框外尺寸
  calc('craft-photo-mat', 'life', '卡纸相框外尺寸',
    '照片宽 mm,高 mm,四边露出宽度 mm；开孔大小与卡纸外框尺寸 mm',
    '150,100,20', function (w, h, border) {
      mm(w, '照片宽', 20, 1000); mm(h, '照片高', 20, 1000); mm(border, '露出边宽', 3, 100);
      return '开孔 ' + fmt(w, 1) + '×' + fmt(h, 1) + ' mm，卡纸外尺寸 ' +
        fmt(w + 2 * border, 1) + '×' + fmt(h + 2 * border, 1) + ' mm';
    });

  // 10. 长方纸裁最大正方形
  calc('craft-origami-square', 'life', '长方纸裁最大正方形',
    '纸宽 mm,纸高 mm；可裁最大正方形边长 mm、块数与余料条尺寸 mm',
    '297,210', function (w, h) {
      mm(w, '纸宽', 20, 3000); mm(h, '纸高', 20, 3000);
      var side = Math.min(w, h), long = Math.max(w, h), n = Math.floor(long / side);
      return '最大边长 ' + fmt(side, 1) + ' mm，可裁 ' + n + ' 块，余料 ' +
        fmt(long - n * side, 1) + '×' + fmt(side, 1) + ' mm';
    });

  // 11. 正方形折纸对角线
  calc('craft-origami-diag', 'life', '正方形折纸对角线',
    '正方形纸边长 cm；对角线 cm 与沿对角线对折后三角形斜边高 cm',
    '15', function (a) {
      cm(a, '纸边长', 2, 100);
      return '对角线 ' + fmt(a * Math.SQRT2, 2) + ' cm，对折后三角形斜边高 ' +
        fmt(a / Math.SQRT2, 2) + ' cm';
    });

  // 12. 折纸等分折痕间距
  calc('craft-fold-crease', 'life', '折纸等分折痕间距',
    '纸张长度 mm,等分数（2~64）；每格折痕间距 mm 与折痕条数',
    '300,4', function (len, parts) {
      mm(len, '纸张长度', 20, 3000); int(parts, '等分数', 64);
      if (parts < 2) throw Error('等分数至少为 2');
      return '每格 ' + fmt(len / parts, 2) + ' mm，折痕 ' + (parts - 1) + ' 条（' + parts + ' 等分）';
    });

  // 13. 对折层数与总厚度
  calc('craft-fold-stack', 'life', '对折层数与总厚度',
    '纸张厚度 mm,连续对折次数（1~15）；叠层总数与总厚 mm',
    '0.1,6', function (t, n) {
      mm(t, '纸张厚度', 0.01, 5); int(n, '对折次数', 15);
      var layers = Math.pow(2, n), thick = t * layers;
      return layers + ' 层，总厚 ' + fmt(thick, 3) + ' mm（约 ' + fmt(thick / 10, 3) + ' cm）';
    });

  // 14. 卷纸展开长度
  calc('craft-paper-roll', 'life', '卷纸展开长度',
    '卷外径 mm,卷芯直径 mm,纸张厚度 mm；按环形截面积估算展开长度 m',
    '80,40,0.2', function (outer, core, thick) {
      mm(outer, '卷外径', 10, 1000); mm(core, '卷芯直径', 1, 990); mm(thick, '纸张厚度', 0.01, 5);
      if (outer <= core) throw Error('卷外径必须大于卷芯直径');
      var length = Math.PI * (outer * outer - core * core) / (4 * thick) / 1000;
      if (length > 100000) throw Error('展开长度超出可计算范围');
      return '展开长度约 ' + fmt(length, 2) + ' m（' + fmt(length * 100, 1) + ' cm）';
    });

  // 15. 贺卡展开尺寸
  calc('craft-card-fold', 'life', '贺卡展开尺寸',
    '折后成品宽 mm,高 mm,折页数（2~8）；沿宽边折叠的展开尺寸 mm',
    '105,148,2', function (w, h, pages) {
      mm(w, '成品宽', 30, 1000); mm(h, '成品高', 30, 1000); int(pages, '折页数', 8);
      if (pages < 2) throw Error('折页数至少为 2');
      return '展开尺寸 ' + fmt(w * pages, 1) + '×' + fmt(h, 1) + ' mm（' + pages + ' 折页）';
    });

  // 16. 信封展开下料尺寸
  calc('craft-envelope', 'life', '信封展开下料尺寸',
    '成品宽 mm,高 mm,单侧折边 mm,底折边 mm；展开下料宽×高 mm',
    '160,110,15,35', function (w, h, side, bottom) {
      mm(w, '成品宽', 40, 600); mm(h, '成品高', 30, 600);
      mm(side, '单侧折边', 5, 80); mm(bottom, '底折边', 5, 150);
      if (2 * side >= w) throw Error('两侧折边之和不能达到成品宽');
      if (bottom >= h) throw Error('底折边不能达到成品高');
      return '展开下料 ' + fmt(w + 2 * side, 1) + '×' + fmt(h + bottom, 1) + ' mm';
    });

  // 17. 手账插袋折后尺寸
  calc('craft-pocket', 'life', '手账插袋折后尺寸',
    '纸宽 mm,高 mm,左折边 mm,右折边 mm,底折边 mm；折后口袋宽×高 mm',
    '148,210,15,15,35', function (w, h, left, right, bottom) {
      mm(w, '纸宽', 50, 1000); mm(h, '纸高', 50, 1000);
      nonneg(left, '左折边', 200); nonneg(right, '右折边', 200); mm(bottom, '底折边', 5, 200);
      if (left + right >= w) throw Error('左右折边之和不能达到纸宽');
      if (bottom >= h) throw Error('底折边不能达到纸高');
      return '折后 ' + fmt(w - left - right, 1) + '×' + fmt(h - bottom, 1) + ' mm（袋深 ' +
        fmt(h - bottom, 1) + ' mm）';
    });

  // 18. 礼盒十字捆扎绳长
  calc('craft-twine-wrap', 'life', '礼盒十字捆扎绳长',
    '盒长 cm,宽 cm,高 cm,打结余量 cm；十字两圈加打结总绳长 cm',
    '30,20,10,25', function (len, wid, hei, knot) {
      cm(len, '盒长', 2, 200); cm(wid, '盒宽', 2, 200); cm(hei, '盒高', 1, 100);
      nonneg(knot, '打结余量', 200);
      var total = 2 * (len + hei) + 2 * (wid + hei) + knot;
      return '需绳 ' + fmt(total, 1) + ' cm（约 ' + fmt(total / 100, 2) + ' m）';
    });

  // 19. 三角旗串排布
  calc('craft-bunting', 'life', '三角旗串排布',
    '绳长 cm,单旗底宽 cm,旗间距 cm,旗高 cm；面数、占绳长 cm、余绳 cm 与用纸面积 cm²',
    '200,12,3,15', function (rope, w, gap, h) {
      mm(rope, '绳长', 20, 5000); mm(w, '旗底宽', 3, 100);
      nonneg(gap, '旗间距', 50); mm(h, '旗高', 3, 200);
      var step = w + gap, n = Math.floor(rope / step);
      if (n < 1) throw Error('旗宽与间距之和超过绳长，无法挂一面旗');
      var used = n * step - gap;
      return n + ' 面，占绳 ' + fmt(used, 1) + ' cm，余 ' + fmt(rope - used, 1) +
        ' cm，用纸 ' + fmt(n * w * h / 2, 1) + ' cm²';
    });

  // 20. 花环装饰球排布
  calc('craft-garland-ball', 'life', '花环装饰球排布',
    '花环周长 cm,装饰球直径 cm,目标净距 cm；可用球数与均分后的中心距、净距 cm',
    '120,6,4', function (circ, d, gap) {
      cm(circ, '花环周长', 20, 1000); cm(d, '装饰球直径', 1, 50); nonneg(gap, '目标净距', 100);
      var n = Math.floor(circ / (d + gap));
      if (n < 1) throw Error('球径与目标净距之和超过周长，无法排一个球');
      var center = circ / n;
      return n + ' 个，中心距 ' + fmt(center, 2) + ' cm，实际净距 ' +
        fmt(center - d, 2) + ' cm';
    });

  /* ---------- Node 自测（node craft.js） ---------- */

  function selfTest() {
    var ids = Object.keys(local);
    var expectCount = 20;
    if (ids.length !== expectCount) throw Error('应注册 ' + expectCount + ' 个工具，实际 ' + ids.length + ' 个');
    var passed = 0, failed = 0;
    function run(id, s) {
      var item = local[id];
      if (!item) throw Error('未注册工具：' + id);
      var args = String(s).split(/[,，]/);
      if (args.length !== item.fn.length) throw Error('参数个数不符：' + id);
      var vals = args.map(function (t, i) {
        var token = t.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) throw Error('第 ' + (i + 1) + ' 项不是有效数字');
        return Number(token);
      });
      var result = item.fn.apply(null, vals);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) throw Error('结果无效：' + id);
      return String(result);
    }
    function expect(id, input, pattern) {
      try {
        var out = run(id, input);
        if (pattern.test(out)) { passed++; return; }
        failed++;
        console.error('失败 ' + id + '("' + input + '")：结果 ' + out + ' 不匹配 ' + pattern);
      } catch (e) { failed++; console.error('失败 ' + id + '("' + input + '")：意外抛错 ' + e.message); }
    }
    function expectThrow(id, input, pattern) {
      try {
        run(id, input);
        failed++;
        console.error('失败 ' + id + '("' + input + '")：应当抛错但没有');
      } catch (e) {
        if (e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message))) { passed++; return; }
        failed++;
        console.error('失败 ' + id + '("' + input + '")：错误信息不符 ' + (e && e.message));
      }
    }

    ids.forEach(function (id) {
      var item = local[id];
      if (item.cat !== 'life' || !/^craft-/.test(id) || !item.name || !item.desc || !item.sample) {
        failed++; console.error('注册信息错误：' + id); return;
      }
      expect(id, item.sample, /[^\s]/);
    });

    expect('craft-grid-page', '148,210,10,5', /^25 列 × 38 行，共 950 格/);
    expect('craft-weekly-col', '210,12,3,7', /每日格宽 24 mm/);
    expect('craft-washi-pieces', '10,12,5', /^79 段/);
    expect('craft-washi-rolls', '15,40,5', /需 2 卷/);
    expect('craft-sticker-sheet', '210,297,45,30,3', /^4 列 × 9 行，共 36 枚/);
    expect('craft-sticker-round', '210,297,30,3', /^6 列 × 9 行，共 54 枚/);
    expect('craft-sticker-diecut', '50,40,3,4', /刀版 56×46 mm，含刀间距占位 60×50 mm/);
    expect('craft-album-layout', '210,210,100,70,5', /^2×2 = 4 张/);
    expect('craft-photo-mat', '150,100,20', /卡纸外尺寸 190×140 mm/);
    expect('craft-origami-square', '297,210', /最大边长 210 mm，可裁 1 块，余料 87×210 mm/);
    expect('craft-origami-diag', '15', /对角线 21\.21 cm/);
    expect('craft-fold-crease', '300,4', /每格 75 mm，折痕 3 条/);
    expect('craft-fold-stack', '0.1,6', /^64 层，总厚 6\.4 mm/);
    expect('craft-paper-roll', '80,40,0.2', /展开长度约 18\.85 m/);
    expect('craft-card-fold', '105,148,2', /展开尺寸 210×148 mm/);
    expect('craft-envelope', '160,110,15,35', /展开下料 190×145 mm/);
    expect('craft-pocket', '148,210,15,15,35', /折后 118×175 mm/);
    expect('craft-twine-wrap', '30,20,10,25', /需绳 165 cm/);
    expect('craft-bunting', '200,12,3,15', /^13 面，占绳 192 cm，余 8 cm，用纸 1170 cm²/);
    expect('craft-garland-ball', '120,6,4', /^12 个，中心距 10 cm，实际净距 4 cm/);

    expectThrow('craft-grid-page', '148,210,90,5', /边距/);
    expectThrow('craft-grid-page', '148,210,10,150', /格距/);
    expectThrow('craft-weekly-col', '210,12,3,7.5', /整数/);
    expectThrow('craft-washi-pieces', '10,12,120', /损耗率/);
    expectThrow('craft-washi-rolls', '15,0,5', /段数/);
    expectThrow('craft-sticker-sheet', '210,297,10,10,100', /间距/);
    expectThrow('craft-sticker-round', '210,297,400,3', /超过底纸/);
    expectThrow('craft-sticker-diecut', '50,40,-1,4', /出血/);
    expectThrow('craft-album-layout', '210,210,300,70,5', /超过相册页/);
    expectThrow('craft-photo-mat', '150,100,0', /露出边宽/);
    expectThrow('craft-origami-square', '0,210', /纸宽/);
    expectThrow('craft-origami-diag', '15,1', /参数个数/);
    expectThrow('craft-fold-crease', '300,1', /等分数/);
    expectThrow('craft-fold-stack', '0.1,20', /对折次数/);
    expectThrow('craft-paper-roll', '40,80,0.2', /卷外径/);
    expectThrow('craft-card-fold', '105,148,1', /折页数/);
    expectThrow('craft-envelope', '160,110,90,35', /折边/);
    expectThrow('craft-pocket', '148,210,90,90,35', /折边/);
    expectThrow('craft-twine-wrap', '30,20,10,abc', /有效数字/);
    expectThrow('craft-bunting', '20,18,3,15', /无法挂/);
    expectThrow('craft-garland-ball', '120,6,200', /净距/);

    var total = passed + failed;
    if (failed) { console.error('自测失败：' + failed + '/' + total); process.exitCode = 1; }
    else console.log('自测通过：' + passed + '/' + total);
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest();
})();
