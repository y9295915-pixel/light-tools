/* rendering.js
 * 计算机图形学渲染计算器（三维相机投影 / 纹理 / 渲染资源估算 / 光栅坐标换算，20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)（见 calc.js）：它按 fn.length 校验逗号
 * 分隔数字的个数与有限性，并把结果转成字符串。本文件只负责公式与定义域校验，全部注册到
 * design 分类，id 统一使用 gfx- 前缀。
 *
 * 约定与单位：
 *   投影类长度 m，视口/光栅/纹理坐标 px，角度 °；视场角均为垂直视场角。
 *   相机空间 X 向右、Y 向上、前方为 +Z，NDC 深度 0~1（WebGPU/D3D 风格）。
 *   屏幕与纹理坐标原点在左上，X 向右、Y（V）向下；像素/纹素索引从 0 起，中心在索引 +0.5。
 *   双线性权重工具以连续纹素坐标的整数点为纹素中心；容量按 1024 进位（KiB/MiB）。
 *   不涉及摄影曝光/景深/码率、动画帧率/缓动/精灵图；MSAA 工具另计多重采样与解析目标。
 *
 * 自测：node rendering.js
 */
(function () {
  'use strict';

  // Node 下没有全局 calc 时，注入模拟实现供文件末尾自测
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, name: title, desc: params, sample: example, fn: fn });
    };
  }

  // ---------- 定义域校验与格式化 ----------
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
  function dim(name, x) {
    return integer(name, x, 1, 65536);
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw Error('计算结果无效');
    var v = parseFloat(x.toFixed(d == null ? 2 : d));
    return String(v === 0 ? 0 : v);
  }
  function sizeFmt(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) throw Error('计算结果无效');
    if (bytes >= 1048576) return fmt(bytes / 1048576, 2) + ' MiB';
    if (bytes >= 1024) return fmt(bytes / 1024, 2) + ' KiB';
    return fmt(bytes, 2) + ' B';
  }
  function vec(label, x, y, z, d) {
    return label + ' (' + fmt(x, d) + ', ' + fmt(y, d) + ', ' + fmt(z, d) + ')';
  }

  // ---------- 三维相机投影（6 项） ----------

  // 1. 透视投影到屏幕：nx=x/(z·tan(fov/2)·aspect)，ny=y/(z·tan(fov/2))；屏幕 y 向下
  calc('gfx-perspective-project', 'design', '透视投影到屏幕坐标',
    '相机空间 X m,相机空间 Y m,相机空间 Z m,垂直视场角 °,宽高比,视口宽 px,视口高 px',
    '1,0.5,4,60,1.7778,1920,1080',
    function (x, y, z, fovY, aspect, w, h) {
      dim('视口宽', w); dim('视口高', h);
      range('垂直视场角', fovY, 1, 179, '°');
      range('宽高比', aspect, 0.01, 100, '');
      range('相机 X', x, -1e6, 1e6, ' m');
      range('相机 Y', y, -1e6, 1e6, ' m');
      range('相机 Z', z, 0.001, 1e6, ' m');
      var t = Math.tan(fovY * Math.PI / 360);
      var nx = x / (z * t * aspect), ny = y / (z * t);
      var sx = (nx + 1) / 2 * w, sy = (1 - ny) / 2 * h;
      return '屏幕 (' + fmt(sx, 3) + ', ' + fmt(sy, 3) + ') px，NDC (' +
        fmt(nx, 4) + ', ' + fmt(ny, 4) + ')';
    });

  // 2. 透视投影矩阵（行主序，列向量）：+Z 向前，深度 0~1；M22=far/(far−near)，M32=−far·near/(far−near)
  calc('gfx-perspective-matrix', 'design', '透视投影矩阵（深度 0~1）',
    '垂直视场角 °,宽高比,近裁剪面 m,远裁剪面 m',
    '60,1.7778,0.1,100',
    function (fovY, aspect, near, far) {
      range('垂直视场角', fovY, 1, 179, '°');
      range('宽高比', aspect, 0.01, 100, '');
      range('近裁剪面', near, 0.001, 1e5, ' m');
      range('远裁剪面', far, 0.002, 1e7, ' m');
      if (far <= near) throw Error('远裁剪面必须大于近裁剪面');
      var t = 1 / Math.tan(fovY * Math.PI / 360);
      return 'M00=' + fmt(t / aspect, 6) + ', M11=' + fmt(t, 6) +
        ', M22=' + fmt(far / (far - near), 6) + ', M23=1, M32=' +
        fmt(-far * near / (far - near), 6) + ', M33=0（行主序，+Z 向前，深度 0~1）';
    });

  // 3. 正交投影矩阵（行主序，列向量）：+Z 向前，深度 0~1
  calc('gfx-ortho-matrix', 'design', '正交投影矩阵（深度 0~1）',
    '左边界 m,右边界 m,下边界 m,上边界 m,近裁剪面 m,远裁剪面 m',
    '-4,4,-3,3,0.1,100',
    function (left, right, bottom, top, near, far) {
      range('左边界', left, -1e6, 1e6, ' m');
      range('右边界', right, -1e6, 1e6, ' m');
      range('下边界', bottom, -1e6, 1e6, ' m');
      range('上边界', top, -1e6, 1e6, ' m');
      range('近裁剪面', near, -1e6, 1e6, ' m');
      range('远裁剪面', far, -1e6, 1e6, ' m');
      if (right <= left) throw Error('右边界必须大于左边界');
      if (top <= bottom) throw Error('上边界必须大于下边界');
      if (far <= near) throw Error('远裁剪面必须大于近裁剪面');
      var w = right - left, h = top - bottom, d = far - near;
      return 'M00=' + fmt(2 / w, 6) + ', M11=' + fmt(2 / h, 6) +
        ', M22=' + fmt(1 / d, 6) + ', M30=' + fmt(-(right + left) / w, 6) +
        ', M31=' + fmt(-(top + bottom) / h, 6) + ', M32=' + fmt(-near / d, 6) +
        ', M33=1（行主序，+Z 向前，深度 0~1）';
    });

  // 4. 轨道相机位置：x=tx+d·cosP·sinY，y=ty+d·sinP，z=tz+d·cosP·cosY（+Y 向上）
  calc('gfx-orbit-camera', 'design', '轨道相机位置',
    '目标 X m,目标 Y m,目标 Z m,方位角 °,俯仰角 °,距离 m',
    '0,0,0,45,30,10',
    function (tx, ty, tz, yaw, pitch, d) {
      range('目标 X', tx, -1e6, 1e6, ' m');
      range('目标 Y', ty, -1e6, 1e6, ' m');
      range('目标 Z', tz, -1e6, 1e6, ' m');
      range('方位角', yaw, -360, 360, '°');
      range('俯仰角', pitch, -89, 89, '°');
      range('距离', d, 0.001, 1e6, ' m');
      var yr = yaw * Math.PI / 180, pr = pitch * Math.PI / 180, cp = Math.cos(pr);
      var x = tx + d * cp * Math.sin(yr);
      var y = ty + d * Math.sin(pr);
      var z = tz + d * cp * Math.cos(yr);
      return '相机位置 (' + fmt(x, 4) + ', ' + fmt(y, 4) + ', ' + fmt(z, 4) +
        ') m（+Y 向上，yaw=0 位于 +Z）';
    });

  // 5. LookAt 相机基：前=normalize(target−eye)，右=normalize(前×世界上)，上=右×前
  calc('gfx-lookat-basis', 'design', 'LookAt 相机基向量',
    '相机 X m,相机 Y m,相机 Z m,目标 X m,目标 Y m,目标 Z m,上方向 X,上方向 Y,上方向 Z',
    '0,0,5,0,0,0,0,1,0',
    function (ex, ey, ez, tx, ty, tz, ux, uy, uz) {
      range('相机 X', ex, -1e6, 1e6, ' m');
      range('相机 Y', ey, -1e6, 1e6, ' m');
      range('相机 Z', ez, -1e6, 1e6, ' m');
      range('目标 X', tx, -1e6, 1e6, ' m');
      range('目标 Y', ty, -1e6, 1e6, ' m');
      range('目标 Z', tz, -1e6, 1e6, ' m');
      range('上方向 X', ux, -1e6, 1e6, '');
      range('上方向 Y', uy, -1e6, 1e6, '');
      range('上方向 Z', uz, -1e6, 1e6, '');
      var fx = tx - ex, fy = ty - ey, fz = tz - ez;
      var fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (fl <= 1e-9) throw Error('相机位置与目标不能重合');
      fx /= fl; fy /= fl; fz /= fl;
      var ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (ul <= 1e-9) throw Error('上方向向量不能为零');
      ux /= ul; uy /= ul; uz /= ul;
      var rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
      var rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (rl <= 1e-9) throw Error('上方向不能与视线方向平行');
      rx /= rl; ry /= rl; rz /= rl;
      var vx = ry * fz - rz * fy, vy = rz * fx - rx * fz, vz = rx * fy - ry * fx;
      return vec('右', rx, ry, rz, 4) + '；' + vec('上', vx, vy, vz, 4) +
        '；' + vec('前', fx, fy, fz, 4);
    });

  // 6. 像素反投影：像素索引中心 → NDC → 相机空间单位射线（X 向右、Y 向上、+Z 向前）
  calc('gfx-screen-ray', 'design', '像素反投影相机射线',
    '像素列号（0 起）,像素行号（0 起）,视口宽 px,视口高 px,垂直视场角 °',
    '0,0,1920,1080,60',
    function (px, py, w, h, fovY) {
      dim('视口宽', w); dim('视口高', h);
      integer('像素列号', px, 0, w - 1);
      integer('像素行号', py, 0, h - 1);
      range('垂直视场角', fovY, 1, 179, '°');
      var t = Math.tan(fovY * Math.PI / 360);
      var nx = 2 * (px + 0.5) / w - 1;
      var ny = 1 - 2 * (py + 0.5) / h;
      var dx = nx * (w / h) * t, dy = ny * t, dz = 1;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      return vec('单位方向', dx / len, dy / len, dz / len, 5);
    });

  // ---------- 纹理（6 项） ----------

  // 7. 纹理显存：逐级累加 max(1,⌊w/2^i⌋)·max(1,⌊h/2^i⌋)·bpp；最多 floor(log2(max(w,h)))+1 级
  calc('gfx-texture-memory', 'design', '纹理显存估算（含 Mipmap）',
    '纹理宽 px,纹理高 px,每像素字节 B,Mipmap 级数',
    '4096,4096,4,13',
    function (w, h, bpp, levels) {
      integer('纹理宽', w, 1, 32768);
      integer('纹理高', h, 1, 32768);
      range('每像素字节', bpp, 0.125, 64, ' B');
      var maxLevels = Math.floor(Math.log2(Math.max(w, h))) + 1;
      integer('Mipmap 级数', levels, 1, maxLevels);
      var bytes = 0;
      for (var i = 0; i < levels; i++) {
        var k = Math.pow(2, i);
        var mw = Math.max(1, Math.floor(w / k));
        var mh = Math.max(1, Math.floor(h / k));
        bytes += mw * mh * bpp;
      }
      return sizeFmt(bytes) + '（共 ' + levels + ' 级）';
    });

  // 8. 指定 Mipmap 层级尺寸：每级各轴折半向下取整，最小 1 px
  calc('gfx-mipmap-size', 'design', 'Mipmap 指定级尺寸',
    '基础宽 px,基础高 px,Mipmap 层级（0 起）',
    '1024,512,3',
    function (w, h, level) {
      integer('基础宽', w, 1, 32768);
      integer('基础高', h, 1, 32768);
      var maxLevel = Math.floor(Math.log2(Math.max(w, h)));
      integer('Mipmap 层级', level, 0, maxLevel);
      var k = Math.pow(2, level);
      var mw = Math.max(1, Math.floor(w / k));
      var mh = Math.max(1, Math.floor(h / k));
      return mw + ' × ' + mh + ' px（面积 ' + (mw * mh) + ' px²）';
    });

  // 9. UV 转纹素索引：U 向右、V 向下，原点左上；u=1/v=1 边界钳制到最后一个纹素
  calc('gfx-uv-texel', 'design', 'UV 转纹素索引',
    '纹理 U（0~1）,纹理 V（0~1）,纹理宽 px,纹理高 px',
    '0.3,0.6,1024,512',
    function (u, v, w, h) {
      range('纹理 U', u, 0, 1, '');
      range('纹理 V', v, 0, 1, '');
      integer('纹理宽', w, 1, 32768);
      integer('纹理高', h, 1, 32768);
      var tx = Math.min(w - 1, Math.floor(u * w + 1e-9));
      var ty = Math.min(h - 1, Math.floor(v * h + 1e-9));
      return '纹素 (' + tx + ', ' + ty + ')，中心 (' + fmt(tx + 0.5, 2) + ', ' +
        fmt(ty + 0.5, 2) + ') px（U 向右、V 向下）';
    });

  // 10. 立方体贴图查找（OpenGL 约定）：主轴取 |x|、|y|、|z| 最大者，并列按 X、Y、Z 优先
  calc('gfx-cubemap-face', 'design', '立方体贴图面与 UV',
    '方向 X,方向 Y,方向 Z（非零向量）',
    '0.2,0.8,-0.5',
    function (x, y, z) {
      range('方向 X', x, -1e6, 1e6, '');
      range('方向 Y', y, -1e6, 1e6, '');
      range('方向 Z', z, -1e6, 1e6, '');
      var ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
      if (Math.max(ax, ay, az) <= 1e-9) throw Error('方向向量不能为零');
      var face, sc, tc, ma;
      if (ax >= ay && ax >= az) {
        ma = ax;
        if (x > 0) { face = '+X'; sc = -z; tc = -y; }
        else { face = '-X'; sc = z; tc = -y; }
      } else if (ay >= az) {
        ma = ay;
        if (y > 0) { face = '+Y'; sc = x; tc = z; }
        else { face = '-Y'; sc = x; tc = -z; }
      } else {
        ma = az;
        if (z > 0) { face = '+Z'; sc = x; tc = -y; }
        else { face = '-Z'; sc = -x; tc = -y; }
      }
      var s = 0.5 * (sc / ma + 1), t = 0.5 * (tc / ma + 1);
      return face + ' 面，UV (' + fmt(s, 4) + ', ' + fmt(t, 4) + ')';
    });

  // 11. 双线性过滤权重：x 向右、y 向下，整数点为纹素中心；小数部分决定四邻域权重
  calc('gfx-bilinear-weights', 'design', '双线性过滤四邻域权重',
    '连续纹素 X（整数为中心）,连续纹素 Y（整数为中心）',
    '0.25,0.75',
    function (x, y) {
      range('连续纹素 X', x, -1e6, 1e6, '');
      range('连续纹素 Y', y, -1e6, 1e6, '');
      var x0 = Math.floor(x), y0 = Math.floor(y);
      var fx = x - x0, fy = y - y0;
      var w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
      var w01 = (1 - fx) * fy, w11 = fx * fy;
      return '左上 ' + fmt(w00 * 100, 4) + '%，右上 ' + fmt(w10 * 100, 4) +
        '%，左下 ' + fmt(w01 * 100, 4) + '%，右下 ' + fmt(w11 * 100, 4) + '%';
    });

  // 12. BC/ETC 4×4 压缩纹理：块数 = ceil(w/4)·ceil(h/4)，仅基础层（不计 Mipmap 链）
  calc('gfx-bc-blocks', 'design', 'BC 压缩纹理块数及显存',
    '纹理宽 px,纹理高 px,每块字节 B（8 或 16）',
    '1024,512,16',
    function (w, h, blockBytes) {
      integer('纹理宽', w, 1, 32768);
      integer('纹理高', h, 1, 32768);
      num('每块字节', blockBytes);
      if (blockBytes !== 8 && blockBytes !== 16) throw Error('每块字节仅支持 8 或 16 B');
      var blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
      return blocks + ' 块，' + sizeFmt(blocks * blockBytes) + '（基础层）';
    });

  // ---------- 渲染资源估算（2 项） ----------

  // 13. MSAA 帧缓冲：颜色/深度各占 w·h·samples，采样数 >1 时另计单样本颜色解析目标
  calc('gfx-msaa-framebuffer', 'design', 'MSAA 帧缓冲显存',
    '帧宽 px,帧高 px,颜色每样本字节 B,深度模板每样本字节 B,采样数',
    '1920,1080,4,4,4',
    function (w, h, colorBpp, depthBpp, samples) {
      integer('帧宽', w, 1, 16384);
      integer('帧高', h, 1, 16384);
      range('颜色每样本字节', colorBpp, 1, 64, ' B');
      range('深度模板每样本字节', depthBpp, 0, 64, ' B');
      integer('采样数', samples, 1, 16);
      var px = w * h;
      var color = px * samples * colorBpp;
      var depth = px * samples * depthBpp;
      var resolve = samples > 1 ? px * colorBpp : 0;
      return '颜色 ' + sizeFmt(color) + '，深度 ' + sizeFmt(depth) + '，解析 ' +
        sizeFmt(resolve) + '，合计 ' + sizeFmt(color + depth + resolve) +
        '（解析目标仅采样数>1 时计入）';
    });

  // 14. 网格缓冲（三角列表，无额外对齐填充）：顶点数·每顶点字节 + 三角形数·3·索引字节
  calc('gfx-mesh-buffer', 'design', '网格缓冲显存估算',
    '顶点数,每顶点字节 B,三角形数（三角列表）,索引字节 B（2 或 4）',
    '100000,32,200000,4',
    function (vertexCount, vertexBytes, triangleCount, indexBytes) {
      integer('顶点数', vertexCount, 1, 1e8);
      range('每顶点字节', vertexBytes, 1, 256, ' B');
      integer('三角形数', triangleCount, 0, 1e8);
      num('索引字节', indexBytes);
      if (indexBytes !== 2 && indexBytes !== 4) throw Error('索引字节仅支持 2 或 4 B');
      if (triangleCount > 0 && indexBytes === 2 && vertexCount > 65536) {
        throw Error('2 字节索引最多寻址 65536 个顶点');
      }
      var vb = vertexCount * vertexBytes;
      var ib = triangleCount * 3 * indexBytes;
      return '顶点 ' + sizeFmt(vb) + '，索引 ' + sizeFmt(ib) + '，合计 ' + sizeFmt(vb + ib);
    });

  // ---------- 光栅坐标与深度换算（6 项） ----------

  // 15. NDC → 视口像素坐标：sx=(nx+1)/2·w，sy=(1−ny)/2·h；左上原点，像素中心在半整数
  calc('gfx-ndc-to-pixel', 'design', 'NDC 转屏幕像素',
    'NDC X（-1~1）,NDC Y（-1~1）,视口宽 px,视口高 px',
    '0,0,1920,1080',
    function (nx, ny, w, h) {
      range('NDC X', nx, -1, 1, '');
      range('NDC Y', ny, -1, 1, '');
      dim('视口宽', w); dim('视口高', h);
      var sx = (nx + 1) / 2 * w, sy = (1 - ny) / 2 * h;
      return '屏幕 (' + fmt(sx, 4) + ', ' + fmt(sy, 4) + ') px（左上原点）';
    });

  // 16. 屏幕像素坐标 → NDC（与第 15 项互逆）：nx=2·sx/w−1，ny=1−2·sy/h
  //     屏幕坐标范围 [0,w]×[0,h]，像素中心位于 (列号+0.5, 行号+0.5)
  calc('gfx-pixel-to-ndc', 'design', '屏幕像素坐标转 NDC',
    '屏幕 X px,屏幕 Y px,视口宽 px,视口高 px',
    '960,540,1920,1080',
    function (px, py, w, h) {
      dim('视口宽', w); dim('视口高', h);
      range('屏幕 X', px, 0, w, ' px');
      range('屏幕 Y', py, 0, h, ' px');
      var nx = 2 * px / w - 1, ny = 1 - 2 * py / h;
      return 'NDC (' + fmt(nx, 6) + ', ' + fmt(ny, 6) + ')';
    });

  // 17. DDA 直线步数：steps=max(|dx|,|dy|)，每步增量 (dx/steps, dy/steps)，含起点共 steps+1 点
  calc('gfx-line-dda', 'design', '直线 DDA 步数与增量',
    '起点 X px,起点 Y px,终点 X px,终点 Y px',
    '0,0,10,4',
    function (x0, y0, x1, y1) {
      integer('起点 X', x0, -1e6, 1e6);
      integer('起点 Y', y0, -1e6, 1e6);
      integer('终点 X', x1, -1e6, 1e6);
      integer('终点 Y', y1, -1e6, 1e6);
      var dx = x1 - x0, dy = y1 - y0;
      var steps = Math.max(Math.abs(dx), Math.abs(dy));
      var ix = steps ? dx / steps : 0, iy = steps ? dy / steps : 0;
      return steps + ' 步，每步增量 (' + fmt(ix, 6) + ', ' + fmt(iy, 6) +
        ') px（含起点 ' + (steps + 1) + ' 个采样点）';
    });

  // 18. 屏幕三角形有向面积：area2=(x2−x1)(y3−y1)−(y2−y1)(x3−x1)，y 向下时正值=屏幕顺时针
  calc('gfx-triangle-area', 'design', '屏幕三角形有向面积',
    '顶点1 X px,顶点1 Y px,顶点2 X px,顶点2 Y px,顶点3 X px,顶点3 Y px',
    '0,0,100,0,0,50',
    function (x1, y1, x2, y2, x3, y3) {
      range('顶点1 X', x1, -1e6, 1e6, ' px'); range('顶点1 Y', y1, -1e6, 1e6, ' px');
      range('顶点2 X', x2, -1e6, 1e6, ' px'); range('顶点2 Y', y2, -1e6, 1e6, ' px');
      range('顶点3 X', x3, -1e6, 1e6, ' px'); range('顶点3 Y', y3, -1e6, 1e6, ' px');
      var area2 = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
      var tag = area2 > 0 ? '屏幕顺时针，y 向下' : (area2 < 0 ? '屏幕逆时针，y 向下' : '三点共线');
      return '有向面积 ' + fmt(area2 / 2, 4) + ' px²（' + tag + '）';
    });

  // 19. 重心坐标：p = w1·v1 + w2·v2 + w3·v3；权重均 ≥ −1e-9 判为覆盖（含边界）
  calc('gfx-barycentric', 'design', '重心坐标与覆盖判断',
    '点 X px,点 Y px,顶点1 X px,顶点1 Y px,顶点2 X px,顶点2 Y px,顶点3 X px,顶点3 Y px',
    '25,25,0,0,100,0,0,100',
    function (px, py, x1, y1, x2, y2, x3, y3) {
      range('点 X', px, -1e6, 1e6, ' px'); range('点 Y', py, -1e6, 1e6, ' px');
      range('顶点1 X', x1, -1e6, 1e6, ' px'); range('顶点1 Y', y1, -1e6, 1e6, ' px');
      range('顶点2 X', x2, -1e6, 1e6, ' px'); range('顶点2 Y', y2, -1e6, 1e6, ' px');
      range('顶点3 X', x3, -1e6, 1e6, ' px'); range('顶点3 Y', y3, -1e6, 1e6, ' px');
      var area2 = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
      if (Math.abs(area2) < 1e-12) throw Error('三点共线或面积过小，无法计算重心坐标');
      var w1 = ((y2 - y3) * (px - x3) + (x3 - x2) * (py - y3)) / area2;
      var w2 = ((y3 - y1) * (px - x3) + (x1 - x3) * (py - y3)) / area2;
      var w3 = 1 - w1 - w2;
      var inside = w1 >= -1e-9 && w2 >= -1e-9 && w3 >= -1e-9;
      var c1 = Math.abs(w1) < 1e-12 ? 0 : w1;
      var c2 = Math.abs(w2) < 1e-12 ? 0 : w2;
      var c3 = Math.abs(w3) < 1e-12 ? 0 : w3;
      return '重心 (' + fmt(c1, 6) + ', ' + fmt(c2, 6) + ', ' + fmt(c3, 6) + ')，' +
        (inside ? '位于三角形内（含边界）' : '位于三角形外');
    });

  // 20. NDC 深度（0~1，+Z 向前）反算透视视图深度：z = near·far / (far − d·(far−near))
  calc('gfx-depth-to-view', 'design', 'NDC 深度反算视图深度',
    'NDC 深度（0~1）,近裁剪面 m,远裁剪面 m',
    '0.5,0.1,100',
    function (zd, near, far) {
      range('NDC 深度', zd, 0, 1, '');
      range('近裁剪面', near, 0.001, 1e5, ' m');
      range('远裁剪面', far, 0.002, 1e7, ' m');
      if (far <= near) throw Error('远裁剪面必须大于近裁剪面');
      var z = near * far / (far - zd * (far - near));
      return '视图深度 ' + fmt(z, 6) + ' m';
    });

  // ---------- Node 自测：模拟 calc.js 的逗号数字解析 ----------
  if (tests) {
    var pass = 0, fail = 0, byId = {}, seen = {}, names = {};

    function ok(cond, label) {
      if (cond) pass += 1;
      else { fail += 1; console.log('FAIL ' + label); }
    }
    function run(fn, input) {
      var args = input.split(/[,，]/);
      if (args.length !== fn.length) throw Error('请按顺序输入 ' + fn.length + ' 个数值，用逗号分隔');
      var values = args.map(function (s, i) {
        var token = s.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !Number.isFinite(+token)) {
          throw Error('第 ' + (i + 1) + ' 项不是有效数字');
        }
        return +token;
      });
      var result = fn.apply(null, values);
      if (result == null || /NaN|Infinity|undefined/.test(String(result))) {
        throw Error('计算超出范围，请检查输入');
      }
      return String(result);
    }
    function eq(id, input, want) {
      var got;
      try { got = run(byId[id], input); } catch (e) { got = '错误：' + e.message; }
      ok(got === want, id + '(' + input + ') = ' + got + (got === want ? '' : '，期望 ' + want));
    }
    function bad(id, input) {
      var msg = null;
      try { run(byId[id], input); } catch (e) { msg = e.message; }
      ok(msg !== null, id + '(' + input + ') 应被拦截' + (msg === null ? '，却未报错' : '：' + msg));
    }

    // 注册项基础检查：数量、前缀、分类、id/名称唯一、说明与示例可执行
    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      ok(t.id.indexOf('gfx-') === 0 && t.cat === 'design', '编号/分类 ' + t.id + ' / ' + t.cat);
      ok(!seen[t.id], '编号唯一 ' + t.id); seen[t.id] = true;
      ok(!names[t.name], '名称唯一 ' + t.name); names[t.name] = true;
      ok(t.name && t.desc && t.sample, '标题/说明/示例非空 ' + t.id);
      try {
        var out = run(t.fn, t.sample);
        ok(out.length > 0, t.id + '(' + t.sample + ') = ' + out);
      } catch (e) {
        ok(false, t.id + '(' + t.sample + ') 出错：' + e.message);
      }
    });
    ok(tests.length === 20, '工具数量应为 20，实际 ' + tests.length);

    // 相机投影
    eq('gfx-perspective-project', '0,0,10,90,1,1000,1000', '屏幕 (500, 500) px，NDC (0, 0)');
    eq('gfx-perspective-project', '1,0,10,90,1,1000,1000', '屏幕 (550, 500) px，NDC (0.1, 0)');
    eq('gfx-perspective-matrix', '90,1,1,11', 'M00=1, M11=1, M22=1.1, M23=1, M32=-1.1, M33=0（行主序，+Z 向前，深度 0~1）');
    eq('gfx-ortho-matrix', '-1,1,-1,1,1,11', 'M00=1, M11=1, M22=0.1, M30=0, M31=0, M32=-0.1, M33=1（行主序，+Z 向前，深度 0~1）');
    eq('gfx-orbit-camera', '1,2,3,0,0,5', '相机位置 (1, 2, 8) m（+Y 向上，yaw=0 位于 +Z）');
    eq('gfx-orbit-camera', '0,0,0,90,0,10', '相机位置 (10, 0, 0) m（+Y 向上，yaw=0 位于 +Z）');
    eq('gfx-orbit-camera', '0,0,0,-90,0,10', '相机位置 (-10, 0, 0) m（+Y 向上，yaw=0 位于 +Z）');
    eq('gfx-lookat-basis', '0,0,5,0,0,0,0,1,0', '右 (1, 0, 0)；上 (0, 1, 0)；前 (0, 0, -1)');
    eq('gfx-lookat-basis', '0,0,0,10,0,0,0,1,0', '右 (0, 0, 1)；上 (0, 1, 0)；前 (1, 0, 0)');
    eq('gfx-screen-ray', '0,0,1,1,90', '单位方向 (0, 0, 1)');
    eq('gfx-screen-ray', '0,0,2,2,90', '单位方向 (-0.40825, 0.40825, 0.8165)');
    eq('gfx-screen-ray', '1,1,2,2,90', '单位方向 (0.40825, -0.40825, 0.8165)');

    // 纹理
    eq('gfx-texture-memory', '2,2,4,2', '20 B（共 2 级）');
    eq('gfx-texture-memory', '1024,1024,4,1', '4 MiB（共 1 级）');
    eq('gfx-texture-memory', '1024,1024,4,11', '5.33 MiB（共 11 级）');
    eq('gfx-mipmap-size', '1024,512,3', '128 × 64 px（面积 8192 px²）');
    eq('gfx-mipmap-size', '3,3,1', '1 × 1 px（面积 1 px²）');
    eq('gfx-mipmap-size', '300,200,2', '75 × 50 px（面积 3750 px²）');
    eq('gfx-uv-texel', '0.3,0.6,1024,512', '纹素 (307, 307)，中心 (307.5, 307.5) px（U 向右、V 向下）');
    eq('gfx-uv-texel', '1,1,2,2', '纹素 (1, 1)，中心 (1.5, 1.5) px（U 向右、V 向下）');
    eq('gfx-uv-texel', '0.29,0.5,100,10', '纹素 (29, 5)，中心 (29.5, 5.5) px（U 向右、V 向下）');
    eq('gfx-cubemap-face', '0.2,0.8,-0.5', '+Y 面，UV (0.625, 0.1875)');
    eq('gfx-cubemap-face', '1,0,0', '+X 面，UV (0.5, 0.5)');
    eq('gfx-cubemap-face', '-1,0,0', '-X 面，UV (0.5, 0.5)');
    eq('gfx-cubemap-face', '0,-1,0', '-Y 面，UV (0.5, 0.5)');
    eq('gfx-cubemap-face', '0,0,1', '+Z 面，UV (0.5, 0.5)');
    eq('gfx-cubemap-face', '0,0,-1', '-Z 面，UV (0.5, 0.5)');
    eq('gfx-cubemap-face', '1,1,1', '+X 面，UV (0, 0)');
    eq('gfx-bilinear-weights', '0.25,0.75', '左上 18.75%，右上 6.25%，左下 56.25%，右下 18.75%');
    eq('gfx-bilinear-weights', '0,0', '左上 100%，右上 0%，左下 0%，右下 0%');
    eq('gfx-bilinear-weights', '-0.25,0', '左上 25%，右上 75%，左下 0%，右下 0%');
    eq('gfx-bc-blocks', '1024,512,16', '32768 块，512 KiB（基础层）');
    eq('gfx-bc-blocks', '5,4,16', '2 块，32 B（基础层）');
    eq('gfx-bc-blocks', '4,4,8', '1 块，8 B（基础层）');

    // 渲染资源
    eq('gfx-msaa-framebuffer', '1920,1080,4,4,4',
      '颜色 31.64 MiB，深度 31.64 MiB，解析 7.91 MiB，合计 71.19 MiB（解析目标仅采样数>1 时计入）');
    eq('gfx-msaa-framebuffer', '4,4,4,4,1',
      '颜色 64 B，深度 64 B，解析 0 B，合计 128 B（解析目标仅采样数>1 时计入）');
    eq('gfx-mesh-buffer', '100000,32,200000,4', '顶点 3.05 MiB，索引 2.29 MiB，合计 5.34 MiB');
    eq('gfx-mesh-buffer', '3,32,1,2', '顶点 96 B，索引 6 B，合计 102 B');
    eq('gfx-mesh-buffer', '32,32,0,4', '顶点 1 KiB，索引 0 B，合计 1 KiB');

    // 光栅坐标与深度
    eq('gfx-ndc-to-pixel', '0,0,1920,1080', '屏幕 (960, 540) px（左上原点）');
    eq('gfx-ndc-to-pixel', '-1,1,1920,1080', '屏幕 (0, 0) px（左上原点）');
    eq('gfx-ndc-to-pixel', '1,-1,1920,1080', '屏幕 (1920, 1080) px（左上原点）');
    eq('gfx-ndc-to-pixel', '0.5,-0.5,800,600', '屏幕 (600, 450) px（左上原点）');
    eq('gfx-pixel-to-ndc', '1.5,1.5,3,3', 'NDC (0, 0)');
    eq('gfx-pixel-to-ndc', '0,0,3,3', 'NDC (-1, 1)');
    eq('gfx-pixel-to-ndc', '3,3,3,3', 'NDC (1, -1)');
    eq('gfx-pixel-to-ndc', '2.25,0.75,3,3', 'NDC (0.5, 0.5)');
    eq('gfx-pixel-to-ndc', '960,540,1920,1080', 'NDC (0, 0)');
    eq('gfx-line-dda', '0,0,10,4', '10 步，每步增量 (1, 0.4) px（含起点 11 个采样点）');
    eq('gfx-line-dda', '0,0,0,0', '0 步，每步增量 (0, 0) px（含起点 1 个采样点）');
    eq('gfx-line-dda', '10,4,0,0', '10 步，每步增量 (-1, -0.4) px（含起点 11 个采样点）');
    eq('gfx-line-dda', '0,0,0,-3', '3 步，每步增量 (0, -1) px（含起点 4 个采样点）');
    eq('gfx-triangle-area', '0,0,100,0,0,50', '有向面积 2500 px²（屏幕顺时针，y 向下）');
    eq('gfx-triangle-area', '0,0,0,50,100,0', '有向面积 -2500 px²（屏幕逆时针，y 向下）');
    eq('gfx-triangle-area', '0,0,10,10,20,20', '有向面积 0 px²（三点共线）');
    eq('gfx-barycentric', '25,25,0,0,100,0,0,100', '重心 (0.5, 0.25, 0.25)，位于三角形内（含边界）');
    eq('gfx-barycentric', '0,0,0,0,100,0,0,100', '重心 (1, 0, 0)，位于三角形内（含边界）');
    eq('gfx-barycentric', '60,60,0,0,100,0,0,100', '重心 (-0.2, 0.6, 0.6)，位于三角形外');
    eq('gfx-barycentric', '30,10,0,0,100,0,0,100', '重心 (0.6, 0.3, 0.1)，位于三角形内（含边界）');
    eq('gfx-barycentric', '30,10,0,0,0,100,100,0', '重心 (0.6, 0.1, 0.3)，位于三角形内（含边界）');
    eq('gfx-depth-to-view', '0.5,0.1,100', '视图深度 0.1998 m');
    eq('gfx-depth-to-view', '0,1,11', '视图深度 1 m');
    eq('gfx-depth-to-view', '1,1,11', '视图深度 11 m');
    eq('gfx-depth-to-view', '0.5,1,101', '视图深度 1.980392 m');

    // 越界 / 类型 / 退化情况拦截
    [
      ['gfx-perspective-project', '0,0,0,60,1,800,600'],
      ['gfx-perspective-project', '0,0,10,0,1,800,600'],
      ['gfx-perspective-project', '0,0,10,60,0,800,600'],
      ['gfx-perspective-project', '0,0,10,60,1,800.5,600'],
      ['gfx-perspective-matrix', '60,1.7778,0,100'],
      ['gfx-perspective-matrix', '60,1.7778,10,10'],
      ['gfx-perspective-matrix', '180,1,1,100'],
      ['gfx-ortho-matrix', '1,1,-1,1,1,11'],
      ['gfx-ortho-matrix', '-1,1,1,1,1,11'],
      ['gfx-ortho-matrix', '-1,1,-1,1,11,1'],
      ['gfx-orbit-camera', '0,0,0,0,0,0'],
      ['gfx-orbit-camera', '0,0,0,0,90,10'],
      ['gfx-orbit-camera', '0,0,0,361,0,10'],
      ['gfx-lookat-basis', '0,0,0,0,0,0,0,1,0'],
      ['gfx-lookat-basis', '0,0,5,0,0,0,0,0,0'],
      ['gfx-lookat-basis', '0,0,5,0,0,0,0,0,1'],
      ['gfx-screen-ray', '2,0,2,2,90'],
      ['gfx-screen-ray', '0,2,2,2,90'],
      ['gfx-screen-ray', '0.5,0,2,2,90'],
      ['gfx-texture-memory', '1024,1024,4,12'],
      ['gfx-texture-memory', '1024,1024,0,1'],
      ['gfx-texture-memory', '32769,1024,4,1'],
      ['gfx-mipmap-size', '3,3,2'],
      ['gfx-mipmap-size', '1024,512,-1'],
      ['gfx-mipmap-size', '1024,512,1.5'],
      ['gfx-uv-texel', '-0.1,0.5,100,100'],
      ['gfx-uv-texel', '0.5,1.1,100,100'],
      ['gfx-uv-texel', '0.5,0.5,100.5,100'],
      ['gfx-cubemap-face', '0,0,0'],
      ['gfx-cubemap-face', '1e-10,0,0'],
      ['gfx-cubemap-face', '1e7,0,0'],
      ['gfx-bilinear-weights', '1000001,0'],
      ['gfx-bilinear-weights', '0,-1000001'],
      ['gfx-bc-blocks', '1024,512,12'],
      ['gfx-bc-blocks', '1024,512,8.5'],
      ['gfx-bc-blocks', '40000,10,8'],
      ['gfx-msaa-framebuffer', '1920,1080,4,4,0'],
      ['gfx-msaa-framebuffer', '1920,1080,4,4,17'],
      ['gfx-msaa-framebuffer', '1920,1080,4,4,2.5'],
      ['gfx-msaa-framebuffer', '1920,1080,0,4,4'],
      ['gfx-msaa-framebuffer', '0,1080,4,4,4'],
      ['gfx-mesh-buffer', '100000,32,50000,1'],
      ['gfx-mesh-buffer', '100000,32,50000,8'],
      ['gfx-mesh-buffer', '0,32,1,4'],
      ['gfx-mesh-buffer', '10,0,1,4'],
      ['gfx-mesh-buffer', '10,32,-1,4'],
      ['gfx-mesh-buffer', '100000,32,1,2'],
      ['gfx-ndc-to-pixel', '1.1,0,800,600'],
      ['gfx-ndc-to-pixel', '0,-1.1,800,600'],
      ['gfx-ndc-to-pixel', '0,0,0,600'],
      ['gfx-ndc-to-pixel', '0,0,800.5,600'],
      ['gfx-pixel-to-ndc', '3.1,0,3,3'],
      ['gfx-pixel-to-ndc', '0,3.1,3,3'],
      ['gfx-pixel-to-ndc', '-0.1,0,3,3'],
      ['gfx-pixel-to-ndc', '0,0,3.5,3'],
      ['gfx-line-dda', '0.5,0,10,4'],
      ['gfx-line-dda', '0,0,1000001,4'],
      ['gfx-triangle-area', '1000001,0,100,0,0,50'],
      ['gfx-barycentric', '0,0,0,0,100,0,200,0'],
      ['gfx-barycentric', '0,0,0,0,1,0,2,1e-13'],
      ['gfx-barycentric', '0,1000001,0,0,100,0,0,100'],
      ['gfx-depth-to-view', '-0.1,0.1,100'],
      ['gfx-depth-to-view', '1.1,0.1,100'],
      ['gfx-depth-to-view', '0.5,10,10'],
      ['gfx-depth-to-view', '0.5,0.1,2e7']
    ].forEach(function (c) { bad(c[0], c[1]); });

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
