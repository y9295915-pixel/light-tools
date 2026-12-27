/* photography.js
 * 摄影与视频制作（曝光 / 闪光 / 景深 / 画幅视角 / 快门帧率 / 延时升格 / 色温存储）计算器（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：它按 fn.length 校验逗号分隔
 * 数字的个数与有限性，并把结果转为字符串。本文件只负责定义域校验与公式。
 *
 * 单位假设：
 *   光圈为 f 值；快门/时长 s（事件时长 min 另注）；距离 m；焦距/传感器对角线/弥散圆 mm；
 *   帧率 fps；EV 均为 EV100（ISO100 基准）；闪光指数 GN 为 ISO100·米；
 *   色温 K；码率 Mbps；弥散圆全画幅常取 0.03 mm。
 *   不含一般光学（薄透镜/折射等见 optics.js）、印刷与 PPI 类计算。
 *
 * 自测：node photography.js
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
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }
  // 曝光秒数：不足 1 s 时附分数快门近似
  function sec(t, d) {
    if (typeof t !== 'number' || !isFinite(t) || t <= 0) throw Error('曝光秒数无效');
    return fmt(t, d == null ? 6 : d) + ' s' +
      (t <= 1 ? '（≈1/' + Math.round(1 / t) + ' s）' : '');
  }

  // ---------- 曝光 ----------

  // 1. 曝光值 EV100 = log2(N²/t)，ISO100 基准
  calc('cam-ev', 'media', '曝光值 EV100', '光圈值 f,曝光秒数 s', '4,0.01',
    function (f, t) {
      pos('光圈值', f); pos('曝光秒数', t);
      return fmt(Math.log2(f * f / t), 2) + ' EV';
    });

  // 2. 由 EV100 反推快门 t = N² / (2^EV100 × ISO/100)
  calc('cam-ev-shutter', 'media', 'EV100 反推快门', 'EV100,光圈值 f,ISO', '13,4,400',
    function (ev, f, iso) {
      if (ev < -10 || ev > 25) throw Error('EV100 需在 -10~25 常用范围内');
      pos('光圈值', f); pos('ISO', iso);
      return sec(f * f / (Math.pow(2, ev) * iso / 100));
    });

  // 3. 曝光差 = EV100(组2) − EV100(组1)，1 档 = 1 EV（正 = 组1更亮）
  calc('cam-ev-diff', 'media', '曝光差（正=组1更亮）', '光圈值f1,快门1 s,光圈值f2,快门2 s', '2.8,0.004,4,0.004',
    function (f1, t1, f2, t2) {
      pos('光圈值f1', f1); pos('快门1', t1); pos('光圈值f2', f2); pos('快门2', t2);
      return fmt(Math.log2(f2 * f2 / t2) - Math.log2(f1 * f1 / t1), 2) + ' 档';
    });

  // 4. 加 ND 后新快门 t2 = t1 × 2^档数
  calc('cam-nd', 'media', 'ND 减光换算快门', '原快门 s,ND 减光档数', '0.004,3',
    function (t, s) {
      pos('原快门', t);
      if (s < 0 || s > 20) throw Error('ND 减光档数需在 0~20 之间');
      return sec(t * Math.pow(2, s));
    });

  // 5. 入射式测光：被摄体照度 E ≈ 2.5 × 2^EV100（lx，ISO100）
  calc('cam-ev-lux', 'media', 'EV100 对应照度', 'EV100', '15',
    function (ev) {
      if (ev < -10 || ev > 25) throw Error('EV100 需在 -10~25 常用范围内');
      return fmt(2.5 * Math.pow(2, ev), 5) + ' lx';
    });

  // ---------- 闪光 ----------

  // 6. 闪光指数 GN = 光圈 × 距离（ISO100·米，直闪）
  calc('cam-flash-gn', 'media', '闪光指数 GN', '光圈值 f,闪光距离 m', '4,5',
    function (f, d) {
      pos('光圈值', f); pos('闪光距离', d);
      return fmt(f * d, 1) + ' m（ISO100 基准）';
    });

  // 7. 闪光曝光光圈 = GN / 距离
  calc('cam-flash-f', 'media', '闪光曝光光圈', '闪光指数 GN m,闪光距离 m', '36,6',
    function (gn, d) {
      pos('闪光指数', gn); pos('闪光距离', d);
      return 'f/' + fmt(gn / d, 1);
    });

  // ---------- 对焦与景深 ----------

  // 8. 超焦距 H = f²/(N·c) + f（自焦平面起）
  calc('cam-hyperfocal', 'media', '超焦距', '焦距 mm,光圈值 f,弥散圆 mm', '35,8,0.03',
    function (f, n, c) {
      pos('焦距', f); pos('光圈值', n); pos('弥散圆', c);
      return fmt((f * f / (n * c) + f) / 1000, 2) + ' m';
    });

  // 9. 此处 H 不含焦距项，景深近界 Hs/(H+s−f)、远界 Hs/(H−s+f)，f 换算为 m
  calc('cam-dof', 'media', '景深范围', '焦距 mm,光圈值 f,弥散圆 mm,对焦距离 m', '35,8,0.03,3',
    function (f, n, c, s) {
      pos('焦距', f); pos('光圈值', n); pos('弥散圆', c); pos('对焦距离', s);
      if (s * 1000 <= f) throw Error('对焦距离 m 必须大于焦距 mm');
      var H = f * f / (n * c) / 1000, fm = f / 1000;
      var near = H * s / (H + s - fm);
      if (s >= H + fm) return fmt(near, 2) + ' m 至无穷远';
      var far = H * s / (H - s + fm);
      return fmt(near, 2) + '~' + fmt(far, 2) + ' m（总深 ' + fmt(far - near, 2) + ' m）';
    });

  // 10. 近摄延伸环放大倍率 ≈ 延伸量 / 焦距（不含镜头原有放大）
  calc('cam-tube', 'media', '延伸环放大倍率', '镜头焦距 mm,延伸量 mm', '50,25',
    function (f, e) {
      pos('镜头焦距', f); pos('延伸量', e);
      return fmt(e / f, 2) + '×（不含镜头原有放大）';
    });

  // ---------- 画幅与视角 ----------

  // 11. 等效焦距 = 实际焦距 × 43.267 / 传感器对角线（全画幅对角线 43.267 mm）
  calc('cam-equiv-focal', 'media', '等效焦距（全画幅）', '实际焦距 mm,传感器对角线 mm', '25,28.4',
    function (f, d) {
      pos('实际焦距', f); pos('传感器对角线', d);
      return fmt(f * 43.267 / d, 1) + ' mm';
    });

  // 12. 对角线视角 = 2·atan(对角线/(2f))
  calc('cam-fov', 'media', '对角线视角', '焦距 mm,传感器对角线 mm', '50,43.267',
    function (f, d) {
      pos('焦距', f); pos('传感器对角线', d);
      return fmt(2 * Math.atan(d / (2 * f)) * 180 / Math.PI, 1) + ' °';
    });

  // 13. 手持安全快门 ≈ 1/(焦距 × 裁切系数)，经验法则
  calc('cam-safe-shutter', 'media', '手持快门估算', '焦距 mm,裁切系数，按等效焦距倒数估算', '50,1.5',
    function (f, k) {
      pos('焦距', f); pos('裁切系数', k);
      return sec(1 / (f * k));
    });

  // 14. 星空 500 法则：最大快门 = 常数 / 等效焦距（常数常取 300/500/600）
  calc('cam-astro500', 'media', '星空 500 法则快门', '等效焦距 mm,法则常数', '24,500',
    function (f, k) {
      pos('等效焦距', f); pos('法则常数', k);
      return sec(k / f, 2);
    });

  // ---------- 视频帧率与快门 ----------

  // 15. 180° 快门规则：快门 = 1/(2 × 帧率)
  calc('cam-shutter180', 'media', '视频 180° 快门', '帧率 fps', '24',
    function (fps) {
      pos('帧率', fps);
      return sec(1 / (2 * fps));
    });

  // 16. 快门角度定曝光：t = 角度/(360 × 帧率)
  calc('cam-shutter-angle', 'media', '快门角度定曝光', '快门角度 °,帧率 fps', '45,24',
    function (a, fps) {
      if (a <= 0 || a > 360) throw Error('快门角度需在 0~360° 之间');
      pos('帧率', fps);
      return sec(a / (360 * fps));
    });

  // 17. 升格成片时长 = 实拍时长 × 拍摄fps / 回放fps
  calc('cam-slowmo', 'media', '升格成片时长', '拍摄帧率 fps,回放帧率 fps,实拍时长 s', '120,24,10',
    function (rf, pf, t) {
      pos('拍摄帧率', rf); pos('回放帧率', pf); pos('实拍时长', t);
      return fmt(t * rf / pf, 2) + ' s（' + fmt(rf / pf, 1) + '× 慢放）';
    });

  // 18. 延时成片时长 = 事件秒 / 间隔 / 帧率
  calc('cam-timelapse', 'media', '延时成片时长', '事件时长 min,拍摄间隔 s,成片帧率 fps', '60,5,24',
    function (m, g, fps) {
      pos('事件时长', m); pos('拍摄间隔', g); pos('成片帧率', fps);
      return fmt(m * 60 / g / fps, 2) + ' s（约 ' + Math.round(m * 60 / g) + ' 张）';
    });

  // ---------- 色温与存储 ----------

  // 19. 色温转换微倒值 = 10⁶/目标K − 10⁶/当前K（正 = 需加暖色滤镜降色温）
  calc('cam-mired', 'media', '色温转换微倒值', '当前色温 K,目标色温 K', '6500,3200',
    function (k1, k2) {
      if (k1 < 1000 || k1 > 30000 || k2 < 1000 || k2 > 30000) {
        throw Error('色温需在 1000~30000 K 之间');
      }
      return fmt(1e6 / k2 - 1e6 / k1, 0) + ' mired（正=加暖色滤镜）';
    });

  // 20. 视频文件大小 MB = Mbps × 60 × min / 8（按含音轨总码率估算）
  calc('cam-bitrate-size', 'media', '视频文件大小估算', '码率 Mbps,时长 min', '50,10',
    function (b, m) {
      pos('码率', b); pos('时长', m);
      var mb = b * 60 * m / 8;
      return fmt(mb, 1) + ' MB（≈ ' + fmt(mb / 1024, 2) + ' GB）';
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
      if (t.id.indexOf('cam-') !== 0 || t.cat !== 'media') {
        fail += 1;
        console.log('FAIL 命名/分类：' + t.id + ' / ' + t.cat);
      }
      check(t.id, t.example, t.fn, false);
    });

    // 定义域校验用例
    check('cam-ev', '0,0.01', byId['cam-ev'], true);
    check('cam-ev-shutter', '30,4,100', byId['cam-ev-shutter'], true);
    check('cam-dof', '35,8,0.03,10', byId['cam-dof'], false);
    check('cam-shutter-angle', '400,24', byId['cam-shutter-angle'], true);
    check('cam-mired', '500,3200', byId['cam-mired'], true);
    check('cam-nd', '0.004,-1', byId['cam-nd'], true);

    if (tests.length !== 20) {
      fail += 1;
      console.log('FAIL 计算器数量应为 20，实际 ' + tests.length);
    }

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
