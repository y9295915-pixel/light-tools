/* signal.js — 信号处理、采样、滤波与频谱计算（20 项）
   依赖父级全局 calc(id, cat, 名称, 参数说明, 默认参数, fn)。
   sig-bin（FFT 频率间隔）已由全局提供，此处不重复注册。 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const calc = (id, cat, name, desc, sample, fn) => {
    entries.push({ id, cat, name, desc, sample, fn });
    if (!nodeMain && typeof root.calc === 'function') root.calc(id, cat, name, desc, sample, fn);
  };

  const fmt = x => {
    if (!Number.isFinite(x)) throw Error('计算结果不是有限数值');
    return String(+x.toPrecision(10));
  };
  const out = (x, unit) => fmt(x) + ' ' + unit;
  const pos = (x, name) => { if (!(Number.isFinite(x) && x > 0)) throw Error(name + '必须是大于 0 的有限数'); };
  const nonneg = (x, name) => { if (!(Number.isFinite(x) && x >= 0)) throw Error(name + '必须是非负有限数'); };
  const int = (x, name, min) => { if (!Number.isInteger(x) || x < min) throw Error(name + '必须是 ≥' + min + ' 的整数'); };

  calc('sig-nyq', 'eng', '奈奎斯特频率',
    'fs/2，fs 采样率 Hz', '1000', fs => {
      pos(fs, '采样率');
      return out(fs / 2, 'Hz');
    });

  calc('sig-alias', 'eng', '混叠频率',
    'f 频率 Hz,fs 采样率 Hz；折叠到 [0,fs/2]', '1200,1000', (f, fs) => {
      nonneg(f, '频率'); pos(fs, '采样率');
      const x = ((f % fs) + fs) % fs;
      return out(x > fs / 2 ? fs - x : x, 'Hz');
    });

  calc('sig-period', 'eng', '采样周期',
    '1/fs，fs 采样率 Hz', '1000', fs => {
      pos(fs, '采样率');
      return out(1 / fs, 's');
    });

  calc('sig-duration', 'eng', '采样时长',
    'N/fs，N 采样点数,fs 采样率 Hz', '1024,1000', (n, fs) => {
      int(n, '采样点数', 0); pos(fs, '采样率');
      return out(n / fs, 's');
    });

  calc('sig-oversample', 'eng', '过采样倍数',
    'fs/(2·fmax)，fs 采样率 Hz,fmax 最高频率 Hz', '8000,1000', (fs, fmax) => {
      pos(fs, '采样率'); pos(fmax, '最高频率');
      if (fs < 2 * fmax) throw Error('采样率必须不低于 2 倍最高频率');
      return out(fs / (2 * fmax), '倍');
    });

  calc('sig-decimate', 'eng', '抽取后采样率',
    'fs/M，fs 采样率 Hz,M 抽取因子', '8000,4', (fs, M) => {
      pos(fs, '采样率'); int(M, '抽取因子', 1);
      return out(fs / M, 'Hz');
    });

  calc('sig-interp', 'eng', '插值后采样率',
    'fs·L，fs 采样率 Hz,L 插值因子', '8000,4', (fs, L) => {
      pos(fs, '采样率'); int(L, '插值因子', 1);
      return out(fs * L, 'Hz');
    });

  calc('sig-ema-alpha', 'eng', 'EMA 平滑系数（无量纲）',
    '2/(N+1)，N 窗口长度', '10', N => {
      int(N, '窗口长度', 1);
      return fmt(2 / (N + 1));
    });

  calc('sig-lp-alpha', 'eng', '一阶低通系数（无量纲）',
    '1−e^(−2π·fc/fs)，fc 截止频率 Hz,fs 采样率 Hz', '100,1000', (fc, fs) => {
      pos(fc, '截止频率'); pos(fs, '采样率');
      if (fc >= fs / 2) throw Error('截止频率必须小于奈奎斯特频率');
      return fmt(1 - Math.exp(-2 * Math.PI * fc / fs));
    });

  calc('sig-lp-cutoff', 'eng', '一阶低通截止频率',
    '−fs·ln(1−α)/(2π)，α 平滑系数,fs 采样率 Hz', '0.1,1000', (a, fs) => {
      pos(fs, '采样率');
      if (!(a > 0 && a < 1)) throw Error('平滑系数必须在 (0,1) 内');
      return out(-fs * Math.log(1 - a) / (2 * Math.PI), 'Hz');
    });

  calc('sig-settle', 'eng', '一阶滤波稳定时间',
    '−ln(ε)/(2π·fc)，fc 截止频率 Hz,ε 容差', '100,0.01', (fc, eps) => {
      pos(fc, '截止频率');
      if (!(eps > 0 && eps < 1)) throw Error('容差必须在 (0,1) 内');
      return out(-Math.log(eps) / (2 * Math.PI * fc), 's');
    });

  calc('sig-movavg-noise', 'eng', '滑动平均降噪比（无量纲）',
    '1/√N，N 窗口长度；噪声均方根比', '16', N => {
      int(N, '窗口长度', 1);
      return fmt(1 / Math.sqrt(N));
    });

  calc('sig-fir-taps', 'eng', 'FIR 抽头数估算',
    '⌈3.3·fs/Δf⌉ 取奇数，fs 采样率 Hz,Δf 过渡带宽度 Hz；Hamming', '8000,500', (fs, df) => {
      pos(fs, '采样率'); pos(df, '过渡带宽度');
      if (df >= fs / 2) throw Error('过渡带宽度必须小于奈奎斯特频率');
      let n = Math.ceil(3.3 * fs / df);
      if (!Number.isFinite(n)) throw Error('抽头数超出可计算范围');
      if (n % 2 === 0) n++;
      return n + ' 点';
    });

  calc('sig-zero-freq', 'eng', '过零频率估算',
    'z/(2T)，z 过零次数,T 观察时长 s', '100,1', (z, T) => {
      int(z, '过零次数', 0); pos(T, '观察时长');
      return out(z / (2 * T), 'Hz');
    });

  calc('sig-phase-diff', 'eng', '相位差',
    '(360·f·Δt) mod 360，f 频率 Hz,Δt 时延 s', '50,0.001', (f, dt) => {
      nonneg(f, '频率'); nonneg(dt, '时延');
      const d = (360 * f * dt) % 360;
      return out(d < 0 ? d + 360 : d, '°');
    });

  calc('sig-phase-wrap', 'eng', '相位折叠',
    '折叠到 [−180,180)，φ 相位 °', '370', p => {
      if (!Number.isFinite(p)) throw Error('相位必须是有限数字');
      return out(((p + 180) % 360 + 360) % 360 - 180, '°');
    });

  calc('sig-iq-mag', 'eng', 'IQ 幅度',
    '√(I²+Q²)，与 I/Q 同单位', '3,4', (i, q) => {
      if (!Number.isFinite(i) || !Number.isFinite(q)) throw Error('I 和 Q 必须是有限数字');
      return fmt(Math.hypot(i, q));
    });

  calc('sig-iq-phase', 'eng', 'IQ 相位',
    'atan2(Q,I)，I/Q 不能同时为 0', '1,1', (i, q) => {
      if (!Number.isFinite(i) || !Number.isFinite(q)) throw Error('I 和 Q 必须是有限数字');
      if (i === 0 && q === 0) throw Error('I 与 Q 不能同时为 0');
      return out(Math.atan2(q, i) * 180 / Math.PI, '°');
    });

  calc('sig-dft-freq', 'eng', 'DFT 频点频率',
    'k·fs/N，k 频点序号,fs 采样率 Hz,N FFT 点数', '8,1000,128', (k, fs, N) => {
      int(k, '频点序号', 0); pos(fs, '采样率'); int(N, 'FFT 点数', 1);
      if (k >= N) throw Error('频点序号必须小于 FFT 点数');
      return out(k * fs / N, 'Hz');
    });

  calc('sig-peak-bin', 'eng', '峰值频点序号',
    'round(N·f/fs) mod N，f 频率 Hz,fs 采样率 Hz,N FFT 点数', '125,1000,128', (f, fs, N) => {
      nonneg(f, '频率'); pos(fs, '采样率'); int(N, 'FFT 点数', 1);
      const k = Math.round(N * f / fs);
      return out(((k % N) + N) % N, 'bin');
    });

  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, msg) => { if (ok) passed++; else { failed++; console.error('失败：' + msg); } };

    entries.forEach(e => {
      check(/^sig-/.test(e.id) && e.cat === 'eng', e.id + ' 前缀/分类');
      try {
        const args = e.sample.split(',').map(Number);
        check(args.length === e.fn.length && args.every(Number.isFinite), e.id + ' 示例参数');
        const r = e.fn(...args);
        check(typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r), e.id + ' 输出：' + r);
      } catch (err) {
        check(false, e.id + ' 示例异常：' + err.message);
      }
    });

    const by = id => entries.find(e => e.id === id);
    const throws = (id, args, re) => {
      try { by(id).fn(...args); check(false, id + ' 应报错'); }
      catch (err) { check(re.test(err.message), id + ' 错误信息：' + err.message); }
    };

    throws('sig-nyq', [0], /大于 0/);
    throws('sig-alias', [100, 0], /大于 0/);
    throws('sig-lp-alpha', [600, 1000], /奈奎斯特/);
    throws('sig-lp-cutoff', [1, 1000], /\(0,1\)/);
    throws('sig-dft-freq', [128, 1000, 128], /小于 FFT/);
    throws('sig-iq-phase', [0, 0], /不能同时为 0/);

    if (failed) {
      console.error('signal.js 自测失败：' + failed + ' 项');
      process.exitCode = 1;
    } else {
      console.log('signal.js 自测通过：' + passed + ' 项断言。');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
