/* editing.js
 * 视频剪辑与后期统筹计算器（时间线 / 掉帧时间码 / 变速 / 转场 / 分镜 / 代理素材 / 码率 等，20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)（见 calc.js）：它按 fn.length 校验逗号分隔
 * 数字的个数与有限性，并把结果转为字符串。本文件只做纯数值计算，不读取或改动任何媒体文件。
 * 与 photography.js（曝光 / 景深 / 快门 / 色温 / 码率算体积）和 animation.js（关键帧 / 缓动 /
 * 精灵图 / 非掉帧时间码）不重复：
 *   - 掉帧时间码仅处理 29.97 / 59.94 fps 的 SMPTE 丢帧规则及其反算；
 *   - 变速按剪辑倍率计算时长、目标匹配倍率与线性变速斜坡；
 *   - 码率类按目标体积反推可用视频码率，或估算转码 / 代理素材的体积变化。
 *
 * 单位约定：时长 s / min 均注明；帧率 fps；码率 kbps / Mbps；文件大小 MB、GB 按十进制
 * （1 MB = 1000 KB，1 Mbps = 1000 kbps，1 GB = 1000 MB）；偏移 ms；时钟偏差 ppm；
 * 代理缩放与淡入淡出占比用 %；像素尺寸 px。
 *
 * 自测：node 测试/test.cjs
 */
(function () {
  'use strict';

  // ---------- 定义域校验（中文报错）与格式化 ----------
  function num(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error(name + '必须是有限数字');
    return x;
  }
  function range(name, x, lo, hi, unit) {
    num(name, x);
    if (x < lo || x > hi) throw Error(name + '需在 ' + lo + '~' + hi + (unit || '') + ' 之间');
    return x;
  }
  function integer(name, x, lo, hi) {
    num(name, x);
    if (Math.floor(x) !== x) throw Error(name + '必须是整数');
    if (x < lo || x > hi) throw Error(name + '需在 ' + lo + '~' + hi + ' 之间');
    return x;
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    var v = parseFloat(x.toFixed(d == null ? 2 : d));
    return String(v === 0 ? 0 : v);
  }
  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }
  // 秒数转 HH:MM:SS[.mmm]，整秒时省略毫秒
  function clock(sec) {
    num('时长', sec);
    if (sec < 0) throw Error('时长不能为负');
    var ms = Math.round(sec * 1000);
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s) +
      (ms ? '.' + String(1000 + ms).slice(1) : '');
  }

  // ---------- 时间线与素材取舍 ----------

  // 1. 成片时长 = 片段数 × 单段时长 − 转场数 × 单转场重叠时长
  calc('edit-timeline-total', 'media', '时间线成片时长',
    '片段数,单段时长 s,转场数（0~片段数−1）,单个转场时长 s', '4,5,3,0.5',
    function (n, d, k, t) {
      integer('片段数', n, 1, 5000);
      range('单段时长', d, 0.01, 86400, ' s');
      integer('转场数', k, 0, n - 1);
      range('单个转场时长', t, 0, 86400, ' s');
      if (k > 0 && t <= 0) throw Error('有转场时单个转场时长必须大于 0');
      if (k > 0 && t > d) throw Error('单个转场时长不能超过单段时长');
      var total = n * d - k * t;
      return fmt(total, 3) + ' s（' + clock(total) + '）';
    });

  // 18. 拍摄比 = 素材总时长 / 成片时长；选用率 = 成片 / 素材
  calc('edit-trim-ratio', 'media', '素材选用率与拍摄比',
    '拍摄素材总时长 min,成片时长 min', '120,3',
    function (rawMin, finalMin) {
      range('拍摄素材总时长', rawMin, 0.01, 1000000, ' min');
      range('成片时长', finalMin, 0.01, 1000000, ' min');
      if (finalMin > rawMin) throw Error('成片时长不能超过拍摄素材总时长');
      var ratio = rawMin / finalMin;
      var usage = finalMin / rawMin * 100;
      return fmt(ratio, 2) + ':1（素材选用率 ' + fmt(usage, 2) + '%，剪掉 ' + fmt(100 - usage, 2) + '%）';
    });

  // ---------- 掉帧时间码（SMPTE 29.97 / 59.94 DF） ----------

  function dfInfo(fps) {
    if (Math.abs(fps - 29.97) < 1e-9) return { nominal: 30, drop: 2, actual: 30000 / 1001 };
    if (Math.abs(fps - 59.94) < 1e-9) return { nominal: 60, drop: 4, actual: 60000 / 1001 };
    throw Error('帧率仅支持 29.97 或 59.94 fps（掉帧时间码）');
  }
  function dfFramesPer24h(d) {
    var per10Min = (d.nominal * 60 - d.drop) * 9 + d.nominal * 60;
    return per10Min * 6 * 24;
  }

  // 2. 帧号 → 掉帧时间码：每分钟开头丢 2 帧（29.97）或 4 帧（59.94），整十分钟不丢
  calc('edit-df-timecode', 'media', '掉帧时间码（帧号转 TC）',
    '帧号（从 0 起）,帧率 fps（29.97 或 59.94）', '1800,29.97',
    function (frame, fps) {
      var d = dfInfo(fps);
      integer('帧号', frame, 0, dfFramesPer24h(d) - 1);
      var per10Min = (d.nominal * 60 - d.drop) * 9 + d.nominal * 60;
      var perMin = d.nominal * 60 - d.drop;
      var tens = Math.floor(frame / per10Min);
      var rem = frame % per10Min;
      var tc = frame + d.drop * 9 * tens +
        (rem > d.drop ? d.drop * Math.floor((rem - d.drop) / perMin) : 0);
      var ff = tc % d.nominal;
      var sec = Math.floor(tc / d.nominal);
      var ss = sec % 60, mm = Math.floor(sec / 60) % 60, hh = Math.floor(sec / 3600);
      return pad2(hh) + ':' + pad2(mm) + ':' + pad2(ss) + ';' + pad2(ff) + '（' + fmt(fps, 2) + ' fps）';
    });

  // 3. 掉帧时间码 → 帧号；非整十分钟的第 0 秒 ;00~;01（或 ;00~;03）被跳过
  calc('edit-df-frames', 'media', '掉帧时间码转帧号',
    '时,分,秒,帧,帧率 fps（29.97 或 59.94）', '0,1,0,2,29.97',
    function (h, m, s, f, fps) {
      var d = dfInfo(fps);
      integer('时', h, 0, 23);
      integer('分', m, 0, 59);
      integer('秒', s, 0, 59);
      integer('帧', f, 0, d.nominal - 1);
      if (s === 0 && m % 10 !== 0 && f < d.drop) {
        throw Error('该时间码在掉帧规则中被跳过（非整十分钟的 0 秒不存在 ;00~;' + pad2(d.drop - 1) + '）');
      }
      var totalMin = h * 60 + m;
      var frame = (totalMin * 60 + s) * d.nominal + f - d.drop * (totalMin - Math.floor(totalMin / 10));
      return frame + ' 帧（实际经过 ' + fmt(frame / d.actual, 3) + ' s）';
    });

  // ---------- 变速 ----------

  // 4. 变速后时长 = 原时长 / 速度倍率
  calc('edit-speed-duration', 'media', '变速后片段时长',
    '原时长 s,速度倍率（>1 加速，<1 慢放）', '10,2',
    function (dur, k) {
      range('原时长', dur, 0.01, 86400, ' s');
      range('速度倍率', k, 0.05, 20, '×');
      var out = dur / k;
      if (Math.abs(k - 1) < 1e-12) return fmt(out, 3) + ' s（保持 1× 原速，时长不变）';
      var pct = Math.abs((1 / k - 1) * 100);
      return fmt(out, 3) + ' s（' + fmt(k, 2) + '× 变速，时长' + (k > 1 ? '缩短 ' : '增加 ') + fmt(pct, 2) + '%）';
    });

  // 5. 目标时长所需倍率 = 原时长 / 目标时长
  calc('edit-speed-match', 'media', '目标时长所需倍率',
    '原时长 s,目标时长 s', '10,5',
    function (orig, target) {
      range('原时长', orig, 0.01, 86400, ' s');
      range('目标时长', target, 0.01, 86400, ' s');
      var k = orig / target;
      range('所需倍率', k, 0.05, 20, '×');
      var word = Math.abs(k - 1) < 1e-12 ? '原速' : (k > 1 ? '加速' : '慢放');
      return fmt(k, 4) + '×（速度 ' + fmt(k * 100, 2) + '%，' + word + '）';
    });

  // 6. 线性变速斜坡：速度随原片时间从 k0 线性变到 k1
  //    成片时长 = 原时长 × ln(k1/k0) / (k1−k0)，平均倍率取对数平均
  calc('edit-speed-ramp', 'media', '线性变速斜坡时长',
    '原时长 s,起始倍率,结束倍率（速度随原片时间线性变化）', '10,1,2',
    function (dur, k0, k1) {
      range('原时长', dur, 0.01, 86400, ' s');
      range('起始倍率', k0, 0.05, 20, '×');
      range('结束倍率', k1, 0.05, 20, '×');
      var r = k1 / k0;
      var factor = Math.abs(r - 1) < 1e-8 ? 1 + (r - 1) / 2 : (r - 1) / Math.log(r);
      var avg = k0 * factor;
      var out = dur / avg;
      return fmt(out, 3) + ' s（平均 ' + fmt(avg, 3) + '×，' + fmt(k0, 2) + '×→' + fmt(k1, 2) + '×）';
    });

  // ---------- 转场 ----------

  // 7. 转场至少占用帧数 = ⌈转场时长 × 帧率⌉，前后两个镜头各让出一半
  calc('edit-transition-handles', 'media', '转场所需手柄帧数',
    '转场时长 s,帧率 fps', '0.5,24',
    function (dur, fps) {
      range('转场时长', dur, 0.01, 600, ' s');
      range('帧率', fps, 1, 240, ' fps');
      var frames = Math.ceil(dur * fps - 1e-9);
      if (frames < 2) throw Error('转场至少需要 2 帧（前后各 1 帧）');
      if (frames % 2 === 0) return frames + ' 帧（前后各 ' + (frames / 2) + ' 帧）';
      return frames + ' 帧（前后各 ' + fmt(frames / 2, 1) + ' 帧；总帧为奇数，建议取偶数帧）';
    });

  // ---------- 分镜与剪辑节奏 ----------

  // 8. 每镜均分时长 = (成片总时长 − 片头片尾) / 镜头数
  calc('edit-storyboard-split', 'media', '分镜均分时长',
    '成片总时长 s,片头片尾合计 s,镜头数,帧率 fps', '180,10,20,24',
    function (total, headTail, shots, fps) {
      range('成片总时长', total, 0.1, 864000, ' s');
      range('片头片尾合计', headTail, 0, 864000, ' s');
      if (headTail >= total) throw Error('片头片尾合计必须小于成片总时长');
      integer('镜头数', shots, 1, 2000);
      range('帧率', fps, 1, 240, ' fps');
      var each = (total - headTail) / shots;
      var frames = Math.max(1, Math.round(each * fps));
      return fmt(each, 3) + ' s/镜（约 ' + frames + ' 帧/镜，共 ' + shots + ' 镜）';
    });

  // 9. 分镜覆盖率 = 已规划总时长 / 目标成片时长 × 100%
  calc('edit-storyboard-coverage', 'media', '分镜时长覆盖率',
    '分镜已规划总时长 s,目标成片时长 s', '210,180',
    function (planned, target) {
      range('分镜已规划总时长', planned, 0.1, 864000, ' s');
      range('目标成片时长', target, 0.1, 864000, ' s');
      var diff = planned - target;
      if (Math.abs(diff) < 1e-9) return '100%（分镜规划与成片目标刚好一致）';
      return fmt(planned / target * 100, 2) + '%（' + (diff > 0 ? '超出 ' : '缺口 ') + fmt(Math.abs(diff), 3) + ' s）';
    });

  // 10. 平均镜头长度 ASL = 成片时长 / 镜头数；每分钟镜头数 = 镜头数 × 60 / 成片时长
  calc('edit-cut-rate', 'media', '剪辑节奏（平均镜头长度）',
    '成片时长 s,镜头数', '180,36',
    function (total, shots) {
      range('成片时长', total, 0.1, 864000, ' s');
      integer('镜头数', shots, 1, 100000);
      var asl = total / shots;
      var cpm = shots * 60 / total;
      return fmt(asl, 2) + ' s/镜（每分钟约 ' + fmt(cpm, 2) + ' 个镜头）';
    });

  // ---------- 代理素材 ----------

  // 11. 代理分辨率：按比例缩小后宽高各取最接近的偶数，最小 2 px
  calc('edit-proxy-scale', 'media', '代理素材分辨率',
    '原始宽 px,原始高 px,代理缩小比例 %', '3840,2160,50',
    function (w, h, pct) {
      integer('原始宽', w, 16, 16384);
      integer('原始高', h, 16, 16384);
      range('代理缩小比例', pct, 5, 100, '%');
      var pw = Math.max(2, Math.round(w * pct / 100 / 2) * 2);
      var ph = Math.max(2, Math.round(h * pct / 100 / 2) * 2);
      var pixelPct = pw * ph / (w * h) * 100;
      return pw + '×' + ph + ' px（宽高取偶数，像素数为原片 ' + fmt(pixelPct, 2) + '%）';
    });

  // 12. 代理体积：GB = 码率 Mbps × 60 × 时长 min / 8 / 1000（十进制 GB）
  calc('edit-proxy-savings', 'media', '代理素材体积与节省',
    '素材总时长 min,源码率 Mbps,代理码率 Mbps（须低于源码率）', '120,100,10',
    function (minutes, srcMbps, proxyMbps) {
      range('素材总时长', minutes, 0.01, 100000, ' min');
      range('源码率', srcMbps, 0.1, 100000, ' Mbps');
      range('代理码率', proxyMbps, 0.01, 100000, ' Mbps');
      if (proxyMbps >= srcMbps) throw Error('代理码率必须低于源码率');
      var srcGB = srcMbps * 60 * minutes / 8 / 1000;
      var proxyGB = proxyMbps * 60 * minutes / 8 / 1000;
      var saveGB = srcGB - proxyGB;
      var pct = (1 - proxyMbps / srcMbps) * 100;
      return '源 ' + fmt(srcGB, 2) + ' GB → 代理 ' + fmt(proxyGB, 2) + ' GB，节省 ' + fmt(saveGB, 2) +
        ' GB（' + fmt(pct, 2) + '%）';
    });

  // ---------- 码率与导出 ----------

  // 13. 反推可用视频码率：总码率 kbps = 目标大小 MB × 8000 / 时长 s，再扣音频码率
  calc('edit-bitrate-target', 'media', '目标体积反推视频码率',
    '目标文件大小 MB（十进制）,时长 s,音频码率 kbps', '100,60,192',
    function (sizeMB, seconds, audioKbps) {
      range('目标文件大小', sizeMB, 0.01, 10000000, ' MB');
      range('时长', seconds, 0.1, 864000, ' s');
      range('音频码率', audioKbps, 0, 1536, ' kbps');
      var totalKbps = sizeMB * 8000 / seconds;
      var videoKbps = totalKbps - audioKbps;
      if (videoKbps <= 0) throw Error('扣除音频码率后视频码率不大于 0，请增大目标体积或缩短时长');
      return '视频码率 ' + fmt(videoKbps, 1) + ' kbps（总码率 ' + fmt(totalKbps, 1) + ' kbps ≈ ' +
        fmt(totalKbps / 1000, 3) + ' Mbps）';
    });

  // 14. 转码体积：同片长下新体积 = 原体积 × 新码率 / 原码率
  calc('edit-bitrate-savings', 'media', '转码体积与节省估算',
    '原文件大小 GB,原码率 Mbps,新码率 Mbps（须低于原码率）', '10,50,25',
    function (origGB, origMbps, newMbps) {
      range('原文件大小', origGB, 0.001, 100000, ' GB');
      range('原码率', origMbps, 0.01, 100000, ' Mbps');
      range('新码率', newMbps, 0.001, 100000, ' Mbps');
      if (newMbps >= origMbps) throw Error('新码率必须低于原码率');
      var newGB = origGB * newMbps / origMbps;
      var saveGB = origGB - newGB;
      var pct = (1 - newMbps / origMbps) * 100;
      return '转码后 ' + fmt(newGB, 3) + ' GB，节省 ' + fmt(saveGB, 3) + ' GB（' + fmt(pct, 2) + '%）';
    });

  // 15. 导出耗时 = 成片时长 / 导出速度倍率（1 = 实时，2 = 2 倍速）
  calc('edit-export-time', 'media', '导出耗时估算',
    '成片时长 min,导出速度倍率（相对实时，1=实时）', '30,2',
    function (minutes, speed) {
      range('成片时长', minutes, 0.01, 100000, ' min');
      range('导出速度倍率', speed, 0.01, 1000, '×');
      var outMin = minutes / speed;
      return fmt(outMin, 2) + ' 分钟（' + clock(outMin * 60) + '，按 ' + fmt(speed, 2) + '× 实时速度）';
    });

  // ---------- 音画同步与音频 ----------

  // 16. 偏移换算：帧数 = 偏移 ms / 1000 × 帧率；采样点 = 偏移 ms × 采样率 kHz
  calc('edit-audio-offset', 'media', '音画偏移换算',
    '音频偏移 ms（正=音频延后，负=提前）,帧率 fps,采样率 kHz', '100,24,48',
    function (offsetMs, fps, rateKHz) {
      range('音频偏移', offsetMs, -5000, 5000, ' ms');
      range('帧率', fps, 1, 240, ' fps');
      range('采样率', rateKHz, 1, 192, ' kHz');
      var frames = offsetMs / 1000 * fps;
      var samples = offsetMs * rateKHz;
      return fmt(frames, 2) + ' 帧 / ' + fmt(samples, 1) + ' 个采样点（正=音频延后，负=提前）';
    });

  // 17. 时钟漂移：漂移 ms = 时长 min × 60 × 偏差 ppm / 1000；采样点 = 漂移 ms × 采样率 kHz
  calc('edit-audio-drift', 'media', '音画时钟漂移估算',
    '素材时长 min,时钟偏差 ppm（正=录音时钟偏慢）,采样率 kHz', '60,10,48',
    function (durMin, ppm, rateKHz) {
      range('素材时长', durMin, 0.1, 10000, ' min');
      range('时钟偏差', ppm, -1000, 1000, ' ppm');
      range('采样率', rateKHz, 1, 192, ' kHz');
      var driftMs = durMin * 60 * ppm / 1000;
      if (Math.abs(driftMs) < 1e-9) return '无累计漂移（0 ms / 0 个采样点）';
      var samples = driftMs * rateKHz;
      return fmt(driftMs, 2) + ' ms / ' + fmt(samples, 1) + ' 个采样点（音频累计' +
        (driftMs > 0 ? '延后' : '超前') + '）';
    });

  // 20. 淡入淡出后中间满音量时长 = 片段时长 − 淡入 − 淡出
  calc('edit-fade-margin', 'media', '淡入淡出余量',
    '片段时长 s,淡入时长 s,淡出时长 s', '8,0.5,1',
    function (dur, fadeIn, fadeOut) {
      range('片段时长', dur, 0.01, 86400, ' s');
      range('淡入时长', fadeIn, 0, dur, ' s');
      range('淡出时长', fadeOut, 0, dur, ' s');
      if (fadeIn + fadeOut > dur + 1e-9) throw Error('淡入与淡出之和不能超过片段时长');
      var middle = Math.max(0, dur - fadeIn - fadeOut);
      var fadeSum = fadeIn + fadeOut;
      var pct = fadeSum / dur * 100;
      if (middle < 1e-9) return '无满音量区间（淡入淡出合计 ' + fmt(fadeSum, 3) + ' s，占片段 100%）';
      return '中间满音量 ' + fmt(middle, 3) + ' s（淡入淡出合计 ' + fmt(fadeSum, 3) + ' s，占片段 ' +
        fmt(pct, 2) + '%）';
    });

  // ---------- 画幅适配 ----------

  // 19. 等比缩放到目标画幅内：缩放比 = min(目标宽/源宽, 目标高/源高)，剩余部分留黑边
  calc('edit-aspect-fit', 'media', '画幅适配与黑边',
    '源宽 px,源高 px,目标宽 px,目标高 px', '1920,1080,1440,1080',
    function (sw, sh, tw, th) {
      integer('源宽', sw, 16, 20000);
      integer('源高', sh, 16, 20000);
      integer('目标宽', tw, 16, 20000);
      integer('目标高', th, 16, 20000);
      var scale = Math.min(tw / sw, th / sh);
      var fitW = sw * scale;
      var fitH = sh * scale;
      var bar;
      if (th - fitH > 1e-7) bar = '上下各 ' + fmt((th - fitH) / 2, 2) + ' px 黑边';
      else if (tw - fitW > 1e-7) bar = '左右各 ' + fmt((tw - fitW) / 2, 2) + ' px 黑边';
      else bar = '无黑边';
      var areaPct = fitW * fitH / (tw * th) * 100;
      return '适配 ' + fmt(fitW, 2) + '×' + fmt(fitH, 2) + ' px，' + bar +
        '（占目标面积 ' + fmt(Math.min(100, areaPct), 2) + '%）';
    });
})();
