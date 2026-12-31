/* telescope.js
 * 望远镜与天文摄影（目镜 / 视场 / 出瞳 / 观测采样 / 成像）计算器（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：它按 fn.length 校验逗号分隔
 * 数字的个数与有限性，并把结果转为字符串。本文件只负责定义域校验与公式。
 *
 * 单位假设：
 *   口径 / 焦距 / 目镜焦距 / 视场光阑 mm；放大倍率 ×；视场角 °；分辨率 ″（角秒）；
 *   波长 nm；像元尺寸 µm；视宁度 / 允许拖尾 ″；赤纬 / 天顶角 °；叠加张数张。
 *   不含轨道力学（见 astronomy.js）、相机曝光 / 景深 / 闪光（见 photography.js）
 *   与一般薄透镜光学（见 optics.js）。
 *
 * 自测：node telescope.js
 */
(function () {
  'use strict';

  // Node 下没有全局 calc 时，注入模拟实现供文件末尾自测
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, title: title, params: params, example: example, fn: fn });
    };
  }

  var PI = Math.PI;
  // 1 rad 的角秒数
  var ARCSEC = 180 * 3600 / PI;

  // ---------- 定义域校验（中文报错）与格式化 ----------
  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error(name + '必须是有限数字');
    return x;
  }
  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw Error(name + '必须大于 0');
    return x;
  }
  function range(name, x, lo, hi) {
    finite(name, x);
    if (x < lo || x > hi) throw Error(name + '需在 ' + lo + '~' + hi + ' 之间');
    return x;
  }
  function fmt(x) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    return String(+x.toPrecision(6));
  }

  // ---------- 目镜与放大 ----------

  // 1. 放大倍率 = 物镜焦距 / 目镜焦距
  calc('scope-mag', 'astro', '放大倍率', '物镜焦距 mm,目镜焦距 mm', '1000,25',
    function (f, fe) {
      pos('物镜焦距', f); pos('目镜焦距', fe);
      return fmt(f / fe) + '×';
    });

  // 2. 出瞳直径 = 口径 / 放大倍率（>7 mm 时超出人眼瞳孔）
  calc('scope-exit-pupil', 'astro', '出瞳直径', '口径 mm,放大倍率 ×', '200,80',
    function (d, m) {
      pos('口径', d); pos('放大倍率', m);
      var ep = d / m;
      return fmt(ep) + ' mm' + (ep > 7 ? '（超出人眼瞳孔，有光损失）' : '');
    });

  // 3. 焦比 f/# = 焦距 / 口径
  calc('scope-focal-ratio', 'astro', '焦比', '焦距 mm,口径 mm', '1000,200',
    function (f, d) {
      pos('焦距', f); pos('口径', d);
      return 'f/' + fmt(f / d);
    });

  // ---------- 视场 ----------

  // 4. 实际视场 = 目镜视场角 / 放大倍率
  calc('scope-tfov', 'astro', '实际视场（目镜视场角）', '目镜视场角 °,放大倍率 ×', '68,40',
    function (afov, m) {
      range('目镜视场角', afov, 1, 180); pos('放大倍率', m);
      return fmt(afov / m) + ' °';
    });

  // 5. 实际视场（视场光阑）= 2·atan(光阑 / (2·焦距))
  calc('scope-field-stop', 'astro', '实际视场（视场光阑）', '视场光阑 mm,焦距 mm', '27,1000',
    function (fs, f) {
      pos('视场光阑', fs); pos('焦距', f);
      return fmt(2 * Math.atan(fs / (2 * f)) * 180 / PI) + ' °';
    });

  // ---------- 有效倍率范围 ----------

  // 6. 最大有效倍率 ≈ 2 × 口径（约 0.5 mm 出瞳）
  calc('scope-max-mag', 'astro', '最大有效倍率', '口径 mm', '200',
    function (d) {
      pos('口径', d);
      return fmt(2 * d) + '×（约 0.5 mm 出瞳）';
    });

  // 7. 最小有效倍率 ≈ 口径 / 7（7 mm 出瞳）
  calc('scope-min-mag', 'astro', '最小有效倍率', '口径 mm', '200',
    function (d) {
      pos('口径', d);
      return fmt(d / 7) + '×（7 mm 出瞳）';
    });

  // ---------- 分辨与集光 ----------

  // 8. 道斯分辨极限 ″ ≈ 116 / 口径 mm
  calc('scope-dawes', 'astro', '道斯分辨极限', '口径 mm', '200',
    function (d) {
      pos('口径', d);
      return fmt(116 / d) + ' ″';
    });

  // 9. 极限星等 ≈ 2.7 + 5·log10(口径 mm)
  calc('scope-limiting-mag', 'astro', '极限星等', '口径 mm', '200',
    function (d) {
      pos('口径', d);
      return fmt(2.7 + 5 * Math.log(d) / Math.LN10) + ' 等';
    });

  // 10. 聚光力 = (口径 / 7)²，相对 7 mm 瞳孔
  calc('scope-light-grasp', 'astro', '聚光力', '口径 mm', '200',
    function (d) {
      pos('口径', d);
      return fmt(Math.pow(d / 7, 2)) + '×（相对 7 mm 瞳孔）';
    });

  // 11. 爱里斑角直径 ″ = 2.44·波长 / 口径（弧度换算为角秒）
  calc('scope-airy', 'astro', '爱里斑角直径', '波长 nm,口径 mm', '550,200',
    function (lam, d) {
      range('波长', lam, 300, 1200); pos('口径', d);
      // 波长 nm → mm：×1e-6；角径(rad)=2.44·λ/D
      return fmt(ARCSEC * 2.44 * lam * 1e-6 / d) + ' ″';
    });

  // ---------- 光路与遮挡 ----------

  // 12. 副镜遮挡：遮挡率 d/D、面积损失 (d/D)²、有效口径 √(D²−d²)
  calc('scope-obstruction', 'astro', '副镜遮挡', '口径 mm,副镜直径 mm', '200,60',
    function (d, s) {
      pos('口径', d); finite('副镜直径', s);
      if (s < 0) throw Error('副镜直径不能为负');
      if (s >= d) throw Error('副镜直径必须小于口径');
      var k = s / d;
      return '遮挡 ' + fmt(k * 100) + '%，面积损失 ' + fmt(k * k * 100) +
        '%，有效口径 ' + fmt(Math.sqrt(d * d - s * s)) + ' mm';
    });

  // 13. 巴洛镜后：焦距 = 焦距 × 倍数，并给出新焦比
  calc('scope-barlow', 'astro', '巴洛镜后焦比', '焦距 mm,口径 mm,巴洛倍数 ×', '1000,200,2',
    function (f, d, b) {
      pos('焦距', f); pos('口径', d); pos('巴洛倍数', b);
      var nf = f * b;
      return 'f/' + fmt(nf / d) + '，焦距 ' + fmt(nf) + ' mm';
    });

  // 14. 减焦镜后：焦距 = 焦距 × 系数（0<系数<1），并给出新焦比
  calc('scope-reducer', 'astro', '减焦镜后焦比', '焦距 mm,口径 mm,减焦系数', '1000,200,0.8',
    function (f, d, r) {
      pos('焦距', f); pos('口径', d);
      if (!(r > 0 && r < 1)) throw Error('减焦系数需在 0~1 之间（不含端点）');
      var nf = f * r;
      return 'f/' + fmt(nf / d) + '，焦距 ' + fmt(nf) + ' mm';
    });

  // ---------- 天文摄影采样 ----------

  // 15. 像素尺度 ″/px = 206.265 × 像元 µm / 焦距 mm
  calc('scope-pixel-scale', 'astro', '像素尺度', '像元尺寸 µm,焦距 mm', '3.76,1000',
    function (p, f) {
      pos('像元尺寸', p); pos('焦距', f);
      return fmt(206.2648 * p / f) + ' ″/px';
    });

  // 16. 采样率 = 视宁度 / 像素尺度（每 FWHM 像素数），2~3 为合适
  calc('scope-sampling', 'astro', '采样率（每 FWHM 像素）', '像元尺寸 µm,焦距 mm,视宁度 ″', '3.76,1000,2',
    function (p, f, see) {
      pos('像元尺寸', p); pos('焦距', f); pos('视宁度', see);
      var ps = 206.2648 * p / f;
      var n = see / ps;
      var tag = n < 1.5 ? '欠采样' : (n <= 3 ? '合适' : '过采样');
      return fmt(n) + ' px/FWHM（' + tag + '）';
    });

  // 17. 焦平面比例尺 ″/mm = 206265 / 焦距 mm
  calc('scope-image-scale', 'astro', '焦平面比例尺', '焦距 mm', '1000',
    function (f) {
      pos('焦距', f);
      return fmt(ARCSEC / f) + ' ″/mm';
    });

  // 18. 叠加信噪比提升 = √张数（散粒噪声主导时）
  calc('scope-stack-snr', 'astro', '叠加信噪比增益', '叠加张数', '100',
    function (n) {
      if (!Number.isSafeInteger(n) || n < 1) throw Error('叠加张数须为正整数');
      return fmt(Math.sqrt(n)) + '×（信噪比提升）';
    });

  // 19. 盲跟最长曝光 = 允许拖尾 / (15.041·cos 赤纬)，单位 s
  calc('scope-drift', 'astro', '盲跟最长曝光', '允许拖尾 ″,赤纬 °', '5,0',
    function (tol, dec) {
      pos('允许拖尾', tol); range('赤纬', dec, -89.9, 89.9);
      var rate = 15.041 * Math.cos(dec * PI / 180); // ″/s
      return fmt(tol / rate) + ' s';
    });

  // 20. 大气质量 = 1 / cos(天顶角)
  calc('scope-airmass', 'astro', '大气质量', '天顶角 °', '30',
    function (z) {
      range('天顶角', z, 0, 89.9);
      return fmt(1 / Math.cos(z * PI / 180)) + '×（大气质量）';
    });

  // ---------- Node 自测：模拟 calc 按 fn.length 解析逗号数字 ----------
  if (tests) {
    var pass = 0, fail = 0;

    function check(id, input, fn, wantError) {
      var args = input.split(',').slice(0, fn.length).map(Number);
      try {
        var out = fn.apply(null, args);
        if (wantError) { fail += 1; console.log('FAIL ' + id + '(' + input + ') 应报错，却得到 ' + out); }
        else { pass += 1; console.log('OK   ' + id + '(' + input + ') = ' + out); }
      } catch (e) {
        if (wantError) { pass += 1; console.log('OK   ' + id + '(' + input + ') 已拦截：' + e.message); }
        else { fail += 1; console.log('FAIL ' + id + '(' + input + ') 出错：' + e.message); }
      }
    }

    var byId = {};
    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      if (t.id.indexOf('scope-') !== 0 || t.cat !== 'astro') {
        fail += 1;
        console.log('FAIL 命名/分类：' + t.id + ' / ' + t.cat);
      }
      check(t.id, t.example, t.fn, false);
    });

    // 定义域校验用例
    check('scope-mag', '0,25', byId['scope-mag'], true);
    check('scope-exit-pupil', '200,-1', byId['scope-exit-pupil'], true);
    check('scope-field-stop', '27,0', byId['scope-field-stop'], true);
    check('scope-airy', '2000,200', byId['scope-airy'], true);
    check('scope-obstruction', '200,200', byId['scope-obstruction'], true);
    check('scope-reducer', '1000,200,1.2', byId['scope-reducer'], true);
    check('scope-sampling', '3.76,1000,0', byId['scope-sampling'], true);
    check('scope-stack-snr', '0', byId['scope-stack-snr'], true);
    check('scope-drift', '5,90', byId['scope-drift'], true);
    check('scope-airmass', '90', byId['scope-airmass'], true);

    if (tests.length !== 20) {
      fail += 1;
      console.log('FAIL 计算器数量应为 20，实际 ' + tests.length);
    }

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
