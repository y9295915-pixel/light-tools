/* computing.js
 * 计算机系统性能与容量计算（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：它按 fn.length 从示例中
 * 取前 N 个逗号分隔的有限数字作为参数传给 fn，并把数值结果转为字符串。
 *
 * 单位假设：
 *   CPU/缓存时间 ns；排队与下载时间 s；延迟输入 ms；频率 GHz（1 GHz = 1 周期/ns）；
 *   带宽 Mbps（10^6 bit/s）；缓存容量 KiB、帧缓冲 MiB 为二进制，MB/TB 为十进制；
 *   命中率、缺失率、利用率、可并行比例均为 0–1 的比例。
 *
 * 自测：node computing.js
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

  // ---------- 定义域校验（中文报错） ----------
  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw new Error(name + '必须大于 0');
    return x;
  }
  function nonneg(name, x) {
    finite(name, x);
    if (x < 0) throw new Error(name + '不能为负数');
    return x;
  }
  function int(name, x) {
    finite(name, x);
    if (x <= 0 || x % 1 !== 0) throw new Error(name + '必须是正整数');
    return x;
  }
  function ratio(name, x) {
    finite(name, x);
    if (x < 0 || x > 1) throw new Error(name + '必须介于 0 与 1 之间');
    return x;
  }
  function pow2(name, x) {
    int(name, x);
    if (Math.log2(x) % 1 !== 0) throw new Error(name + '必须是 2 的幂');
    return x;
  }

  // ---------- CPU 性能 ----------

  // 1. CPI = 时钟周期数 / 指令数
  calc('comp-cpi', 'dev', '平均 CPI（周期/指令）', '时钟周期数,指令数', '2000,1000',
    function (cycles, inst) {
      pos('时钟周期数', cycles); pos('指令数', inst);
      return cycles / inst;
    });

  // 2. IPC = 1 / CPI
  calc('comp-ipc', 'dev', 'IPC（指令/周期）', '平均 CPI', '2',
    function (cpi) {
      pos('平均 CPI', cpi);
      return 1 / cpi;
    });

  // 3. CPU 时间(ns) = 指令数 × CPI / 频率(GHz)
  calc('comp-cpu-time', 'dev', 'CPU 执行时间（ns）', '指令数,平均 CPI,时钟频率 GHz', '1000000,2,3',
    function (n, cpi, f) {
      pos('指令数', n); pos('平均 CPI', cpi); pos('时钟频率', f);
      return n * cpi / f;
    });

  // 4. MIPS = 频率(MHz) / CPI
  calc('comp-mips', 'dev', 'MIPS（百万指令/s）', '时钟频率 GHz,平均 CPI', '3,2',
    function (f, cpi) {
      pos('时钟频率', f); pos('平均 CPI', cpi);
      return f * 1000 / cpi;
    });

  // 5. 加速比 = 原执行时间 / 新执行时间
  calc('comp-speedup', 'dev', '加速比（倍）', '原执行时间,新执行时间', '10,2',
    function (oldT, newT) {
      pos('原执行时间', oldT); pos('新执行时间', newT);
      return oldT / newT;
    });

  // 6. Amdahl = 1 / ((1 - p) + p / s)
  calc('comp-amdahl', 'dev', 'Amdahl 加速比（倍）', '可并行比例 0–1,并行加速因子', '0.8,4',
    function (p, s) {
      ratio('可并行比例', p); pos('并行加速因子', s);
      return 1 / ((1 - p) + p / s);
    });

  // ---------- 缓存与存储 ----------

  // 7. AMAT = 命中时间 + 缺失率 × 缺失代价（假设两者不重叠）
  calc('comp-cache-amat', 'dev', '平均访存时间 AMAT（ns）', '命中时间 ns,缺失率 0–1,缺失代价 ns', '1,0.05,50',
    function (hit, miss, penalty) {
      nonneg('命中时间', hit); ratio('缺失率', miss); nonneg('缺失代价', penalty);
      return hit + miss * penalty;
    });

  // 8. 标记位 = 地址位宽 - log2(块大小) - log2(块数)
  calc('comp-cache-tag', 'dev', '缓存标记位数（bit）', '地址位宽,块大小 字节,缓存块数', '32,64,512',
    function (addr, block, blocks) {
      int('地址位宽', addr); pow2('块大小', block); pow2('缓存块数', blocks);
      var tag = addr - Math.log2(block) - Math.log2(blocks);
      if (tag <= 0) throw new Error('地址位宽不足以容纳块偏移与索引');
      return tag;
    });

  // 9. 组数 = 块数 / 相联度
  calc('comp-cache-sets', 'dev', '缓存组数', '缓存块数,相联度 路', '512,8',
    function (blocks, ways) {
      int('缓存块数', blocks); int('相联度', ways);
      if (blocks % ways !== 0) throw new Error('缓存块数必须能被相联度整除');
      return blocks / ways;
    });

  // 10. 容量(KiB) = 块数 × 块大小 / 1024
  calc('comp-cache-capacity', 'dev', '缓存容量（KiB）', '缓存块数,块大小 字节', '512,64',
    function (blocks, size) {
      int('缓存块数', blocks); int('块大小', size);
      return blocks * size / 1024;
    });

  // 11. RAID5 可用容量 = (磁盘数 - 1) × 单盘容量（1 块校验，忽略热备）
  calc('comp-raid5', 'dev', 'RAID5 可用容量（TB）', '磁盘数,单盘容量 TB', '5,4',
    function (n, cap) {
      int('磁盘数', n);
      if (n < 2) throw new Error('RAID5 至少需要 2 块磁盘');
      pos('单盘容量', cap);
      return (n - 1) * cap;
    });

  // ---------- 网络与吞吐 ----------

  // 12. 带宽延时积(字节) = 带宽(Mbps) × RTT(ms) × 125（忽略协议开销）
  calc('comp-bdp', 'dev', '带宽延时积（字节）', '带宽 Mbps,往返时延 ms', '100,40',
    function (bw, rtt) {
      nonneg('带宽', bw); nonneg('往返时延', rtt);
      return bw * rtt * 125;
    });

  // 13. 下载时间(s) = 文件大小(MB) × 8 / 带宽(Mbps)（忽略握手与协议开销）
  calc('comp-download-time', 'dev', '下载时间（s）', '文件大小 MB,带宽 Mbps', '100,100',
    function (size, bw) {
      nonneg('文件大小', size); pos('带宽', bw);
      return size * 8 / bw;
    });

  // 14. 带宽(GB/s) = 频率(MHz) × 位宽(bit) / 8000；单沿传输，DDR 需频率 ×2
  calc('comp-mem-bw', 'dev', '内存带宽（GB/s）', '时钟频率 MHz,总线位宽 bit', '1600,64',
    function (f, width) {
      pos('时钟频率', f); pos('总线位宽', width);
      return f * width / 8000;
    });

  // 15. IOPS = 队列深度 / 平均延迟(s) = 队列深度 × 1000 / 延迟(ms)
  calc('comp-ssd-iops', 'dev', '随机 IOPS', '队列深度,平均延迟 ms', '32,0.1',
    function (qd, lat) {
      pos('队列深度', qd); pos('平均延迟', lat);
      return qd * 1000 / lat;
    });

  // ---------- 排队论 ----------

  // 16. 利用率 ρ = 到达率 / 服务率
  calc('comp-util', 'dev', '排队利用率', '到达率 1/s,服务率 1/s', '8,10',
    function (lambda, mu) {
      nonneg('到达率', lambda); pos('服务率', mu);
      if (lambda > mu) throw new Error('到达率不能大于服务率（利用率不能超过 1）');
      return lambda / mu;
    });

  // 17. M/M/1 等待时间 Wq = ρ / (μ - λ)（泊松到达、指数服务、FIFO）
  calc('comp-mmq-wait', 'dev', 'M/M/1 平均等待时间（s）', '到达率 1/s,服务率 1/s', '8,10',
    function (lambda, mu) {
      nonneg('到达率', lambda); pos('服务率', mu);
      if (lambda >= mu) throw new Error('到达率必须小于服务率，否则队列无限增长');
      return (lambda / mu) / (mu - lambda);
    });

  // 18. Little 定律 L = λ × W
  calc('comp-little', 'dev', '系统内平均数量 L', '到达率 1/s,平均停留时间 s', '8,0.5',
    function (lambda, w) {
      nonneg('到达率', lambda); nonneg('平均停留时间', w);
      return lambda * w;
    });

  // ---------- 显示与可靠性 ----------

  // 19. 帧缓冲(MiB) = 宽 × 高 × bpp / 8 / 1048576（不含双缓冲）
  calc('comp-framebuffer', 'dev', '帧缓冲容量（MiB）', '宽度 像素,高度 像素,每像素位数 bpp', '1920,1080,32',
    function (w, h, bpp) {
      int('宽度', w); int('高度', h); pos('每像素位数', bpp);
      return w * h * bpp / 8 / 1048576;
    });

  // 20. 可用性 = MTBF / (MTBF + MTTR)
  calc('comp-availability', 'dev', '可用性（比例）', 'MTBF h,MTTR h', '10000,1',
    function (mtbf, mttr) {
      pos('MTBF', mtbf); nonneg('MTTR', mttr);
      return mtbf / (mtbf + mttr);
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
      if (t.id.indexOf('comp-') !== 0 || t.cat !== 'dev') {
        fail += 1;
        console.log('FAIL 命名/分类：' + t.id + ' / ' + t.cat);
      }
      check(t.id, t.example, t.fn, false);
    });

    // 定义域校验用例
    check('comp-cpi', '0,10', byId['comp-cpi'], true);
    check('comp-amdahl', '1.2,4', byId['comp-amdahl'], true);
    check('comp-cache-tag', '8,64,512', byId['comp-cache-tag'], true);
    check('comp-raid5', '1,4', byId['comp-raid5'], true);
    check('comp-util', '11,10', byId['comp-util'], true);
    check('comp-mmq-wait', '10,10', byId['comp-mmq-wait'], true);
    check('comp-framebuffer', '0,1080,32', byId['comp-framebuffer'], true);

    if (tests.length !== 20) {
      fail += 1;
      console.log('FAIL 计算器数量应为 20，实际 ' + tests.length);
    }

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
