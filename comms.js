/* comms.js — 通信理论、信号调制与带宽分析（40 项，cat=eng，id=comms-*）
 * 经典脚本 IIFE。浏览器中通过全局 add(id, cat, 名称, 参数说明, 示例, 动作表) 注册；
 * Node 直接运行时收集到本地并执行自测：node comms.js
 * 约定：每项说明写明输入顺序、单位与公式；dB 功率量按 10·log10 换算，dB 电压/增益量按 20·log10 换算。
 * 所有计算仅作通信教学与链路估算，不含安全建议。
 */
(function (root) {
  'use strict';

  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const collected = Object.create(null);

  function collect(id, cat, name, desc, sample, actions) {
    if (collected[id]) throw new Error('工具编号重复：' + id);
    collected[id] = { id: id, cat: cat, name: name, desc: desc, sample: String(sample), actions: actions };
  }

  const add = (isMain || typeof root.add !== 'function') ? collect : root.add;

  /* ---------- 校验、单位与格式化 ---------- */

  const PI = Math.PI;
  const KB = 1.380649e-23; // 玻尔兹曼常数 J/K
  const C0 = 299792458;    // 真空光速 m/s
  const T0 = 290;          // 标准噪声参考温度 K

  function fail(message) {
    throw new Error(message);
  }

  const NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function range(label, unit, min, max) {
    return { label: label, unit: unit, min: min, max: max };
  }
  function intg(label, unit, min, max) {
    return { label: label, unit: unit, min: min, max: max, int: true };
  }

  function parse(input, specs) {
    if (typeof input !== 'string') fail('输入必须是用逗号分隔的数字');
    const text = input.trim();
    if (!text) fail('输入不能为空');
    const parts = text.split(/[,，]/);
    if (parts.length !== specs.length) {
      fail('需要 ' + specs.length + ' 个参数（' + specs.map(function (x) { return x.label; }).join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map(function (part, i) {
      const spec = specs[i];
      const token = part.trim();
      const unit = spec.unit ? ' ' + spec.unit : '';
      if (!token) fail('第 ' + (i + 1) + ' 个参数（' + spec.label + '）不能为空');
      if (!NUM_RE.test(token)) fail('第 ' + (i + 1) + ' 个参数（' + spec.label + '）不是有效数字：' + token);
      const value = Number(token);
      if (!Number.isFinite(value)) fail(spec.label + '超出可计算范围');
      if (spec.int && !Number.isSafeInteger(value)) fail(spec.label + '必须是整数');
      if (spec.min !== undefined && value < spec.min) fail(spec.label + '不能小于 ' + spec.min + unit);
      if (spec.max !== undefined && value > spec.max) fail(spec.label + '不能大于 ' + spec.max + unit);
      return value;
    });
  }

  function fmt(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果不是有限数值，请检查输入范围');
    const y = +value.toPrecision(digits == null ? 8 : digits);
    return String(Object.is(y, -0) ? 0 : y);
  }

  function out(value, unit, digits) {
    if (!unit) return fmt(value, digits);
    return fmt(value, digits) + (unit === '%' || unit === '°' ? unit : ' ' + unit);
  }

  function sci(value, digits) {
    if (typeof value !== 'number' || !(value > 0) || !Number.isFinite(value)) fail('概率结果超出可表示范围');
    return value.toExponential(digits == null ? 5 : digits - 1);
  }

  function dbToLin(db) {
    return Math.pow(10, db / 10);
  }

  function isPow2(m) {
    return Number.isInteger(m) && m >= 2 && m <= 1024 && (m & (m - 1)) === 0;
  }

  // 互补误差函数 erfc(x)，Numerical Recipes 有理近似（相对误差约 1.2e-7）
  function erfc(x) {
    const z = Math.abs(x);
    const t = 2 / (2 + z);
    const ans = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? ans : 2 - ans;
  }

  function qfunc(x) {
    return 0.5 * erfc(x / Math.SQRT2);
  }

  /* ---------- 1. 通信理论、噪声、容量与编码 ---------- */

  add('comms-shannon', 'eng', '香农容量',
    '香农-哈特利信道容量：B 信道带宽 MHz，SNR 信噪比 dB（线性比 10^(SNR/10)）；C=B·log2(1+SNR)（bit/s，结果换算 Mbps），频谱效率 η=log2(1+SNR)（bit/s/Hz，无量纲）。',
    '20,20', {
      '计算': function (s) {
        const a = parse(s, [range('信道带宽 B', 'MHz', 0.001, 1000000), range('信噪比 SNR', 'dB', -50, 200)]);
        const snr = dbToLin(a[1]);
        const se = Math.log2(1 + snr);
        const cap = a[0] * se;
        if (!(se > 0) || !Number.isFinite(cap)) fail('香农容量超出可计算范围');
        return '信道容量 ' + out(cap, 'Mbps') + '，频谱效率 ' + out(se, 'bit/s/Hz');
      }
    });

  add('comms-nyquist-rate', 'eng', '奈奎斯特极限速率',
    '奈奎斯特无码间干扰极限速率（理想基带 M 进制 PAM）：B 信道带宽 kHz，M 电平数（2 的整数次幂，2~1024，无量纲）；符号速率 Rs=2B（kBd），比特速率 Rb=2B·log2 M（kbps）。',
    '100,16', {
      '计算': function (s) {
        const a = parse(s, [range('信道带宽 B', 'kHz', 0.001, 1000000000), intg('电平数 M', '', 2, 1024)]);
        if (!isPow2(a[1])) fail('电平数 M 必须是 2 的整数次幂（2~1024）');
        const rs = 2 * a[0];
        const rb = rs * Math.log2(a[1]);
        return '符号速率 ' + out(rs, 'kBd') + '，比特速率 ' + out(rb, 'kbps') + '（理想奈奎斯特脉冲）';
      }
    });

  add('comms-snr-ebn0', 'eng', '信噪比与比特信噪比换算',
    '信噪比与每比特信噪比换算：SNR 信噪比 dB，Rb 比特速率 kbps，B 带宽 kHz；Eb/N0(dB)=SNR(dB)+10·log10(B/Rb)，线性比=10^(EbN0/10)（无量纲）。',
    '20,100,200', {
      '计算': function (s) {
        const a = parse(s, [range('信噪比 SNR', 'dB', -50, 200), range('比特速率 Rb', 'kbps', 0.001, 1000000000), range('带宽 B', 'kHz', 0.001, 1000000000)]);
        const ebn0 = a[0] + 10 * Math.log10(a[2] / a[1]);
        const lin = dbToLin(ebn0);
        if (!Number.isFinite(ebn0) || !Number.isFinite(lin)) fail('换算结果超出可计算范围');
        return 'Eb/N0 ' + out(ebn0, 'dB') + '（线性比 ' + fmt(lin) + '）';
      }
    });

  add('comms-thermal-noise', 'eng', '热噪声底功率',
    '接收机热噪声底功率：T 热力学温度 K，B 带宽 kHz；Pn=kTB（W），k=1.380649×10^-23 J/K，换算为 dBm 与 fW（1 fW=10^-15 W）。',
    '290,1000', {
      '计算': function (s) {
        const a = parse(s, [range('温度 T', 'K', 1, 1000), range('带宽 B', 'kHz', 0.001, 1000000000)]);
        const pw = KB * a[0] * a[1] * 1000;
        if (!(pw > 0) || !Number.isFinite(pw)) fail('热噪声功率超出可计算范围');
        const dbm = 10 * Math.log10(pw * 1000);
        const fw = pw * 1e15;
        return '热噪声功率 ' + out(dbm, 'dBm') + '（' + out(fw, 'fW') + '）';
      }
    });

  add('comms-nf-temp', 'eng', '噪声系数与等效噪声温度',
    '噪声系数与等效噪声温度：NF 噪声系数 dB；F=10^(NF/10)（线性，无量纲），Te=T0(F-1)（K），T0=290 K。',
    '3', {
      '计算': function (s) {
        const a = parse(s, [range('噪声系数 NF', 'dB', 0, 100)]);
        const f = dbToLin(a[0]);
        const te = T0 * (f - 1);
        if (!Number.isFinite(te)) fail('等效噪声温度超出可计算范围');
        return '噪声系数 ' + fmt(f) + '（线性，' + fmt(a[0]) + ' dB），等效噪声温度 ' + out(te, 'K');
      }
    });

  add('comms-friis-nf', 'eng', '两级级联噪声系数',
    '两级级联噪声系数（Friis 公式）：NF1 第一级噪声系数 dB，G1 第一级增益 dB，NF2 第二级噪声系数 dB；F1、F2、G1 取线性值，Ftot=F1+(F2-1)/G1（线性），NFtot=10·log10(Ftot)（dB）。',
    '2,20,5', {
      '计算': function (s) {
        const a = parse(s, [range('第一级噪声系数 NF1', 'dB', 0, 100), range('第一级增益 G1', 'dB', -50, 100), range('第二级噪声系数 NF2', 'dB', 0, 100)]);
        const f1 = dbToLin(a[0]);
        const g1 = dbToLin(a[1]);
        const f2 = dbToLin(a[2]);
        const ft = f1 + (f2 - 1) / g1;
        if (!(ft > 0) || !Number.isFinite(ft)) fail('级联噪声系数超出可计算范围');
        return '总噪声系数 ' + fmt(ft) + '（线性，' + out(10 * Math.log10(ft), 'dB') + '）';
      }
    });

  add('comms-sensitivity', 'eng', '接收机灵敏度估算',
    '接收机灵敏度估算：B 带宽 kHz，NF 噪声系数 dB，SNRmin 解调所需最小信噪比 dB；取 290 K 热噪声参考 -174 dBm/Hz，Pmin=-174+10log10(B·1000)+NF+SNRmin（dBm），并换算最低功率 fW。',
    '200,5,10', {
      '计算': function (s) {
        const a = parse(s, [range('带宽 B', 'kHz', 0.001, 1000000000), range('噪声系数 NF', 'dB', 0, 100), range('最小信噪比 SNRmin', 'dB', -20, 100)]);
        const sens = -174 + 10 * Math.log10(a[0] * 1000) + a[1] + a[2];
        const fw = dbToLin(sens - 30) * 1e15;
        if (!(fw > 0) || !Number.isFinite(fw)) fail('接收灵敏度超出可计算范围');
        return '接收灵敏度 ' + out(sens, 'dBm') + '（最低功率 ' + out(fw, 'fW') + '）';
      }
    });

  add('comms-quant-sqnr', 'eng', '均匀量化信噪比',
    '理想均匀量化器信噪比（满量程正弦、仅量化噪声、无过载）：N 量化位数 bit（1~32 整数）；SQNR=6.02N+1.76（dB）。',
    '12', {
      '计算': function (s) {
        const a = parse(s, [intg('量化位数 N', 'bit', 1, 32)]);
        const sqnr = 6.02 * a[0] + 1.76;
        return '量化信噪比 ' + out(sqnr, 'dB') + '（满量程正弦，' + a[0] + ' bit）';
      }
    });

  add('comms-hamming', 'eng', '汉明码校验位与码率',
    '系统汉明码参数：k 数据位数 bit（1~1000 整数）；最小校验位数 r 满足 2^r≥k+r+1（位），码长 n=k+r（位），码率=k/n（无量纲），冗余=r/n×100（%）。',
    '8', {
      '计算': function (s) {
        const a = parse(s, [intg('数据位数 k', 'bit', 1, 1000)]);
        let r = 0;
        while (Math.pow(2, r) < a[0] + r + 1) r += 1;
        const n = a[0] + r;
        const rate = a[0] / n;
        const overhead = r / n * 100;
        return '校验位 r=' + r + ' 位，码长 n=' + n + ' 位，码率 ' + fmt(rate) + '（冗余 ' + fmt(overhead) + '%）';
      }
    });

  add('comms-dsss-gain', 'eng', '直接序列扩频处理增益',
    '直接序列扩频处理增益：Rc 码片速率 kcps，Rb 比特速率 kbps（要求 Rc≥Rb）；扩频因子=Rc/Rb（无量纲），处理增益 Gp=10·log10(Rc/Rb)（dB）。',
    '1228.8,9.6', {
      '计算': function (s) {
        const a = parse(s, [range('码片速率 Rc', 'kcps', 0.001, 1000000000), range('比特速率 Rb', 'kbps', 0.001, 1000000000)]);
        if (a[0] < a[1]) fail('码片速率 Rc 不能低于比特速率 Rb（否则不构成直接序列扩频）');
        const ratio = a[0] / a[1];
        const gp = 10 * Math.log10(ratio);
        if (!Number.isFinite(gp)) fail('处理增益超出可计算范围');
        return '处理增益 ' + out(gp, 'dB') + '（扩频因子 ' + fmt(ratio) + '）';
      }
    });

  add('comms-cdma-capacity', 'eng', 'CDMA 极点容量估算',
    'CDMA 单载波极点容量估算（单小区、理想功率控制、忽略邻区干扰）：W 扩频带宽 kHz，R 比特速率 kbps，Eb/N0 比特信噪比 dB；N_pole=1+(W/R)/(Eb/N0)_linear（个用户，无量纲）。',
    '1228.8,9.6,7', {
      '计算': function (s) {
        const a = parse(s, [range('扩频带宽 W', 'kHz', 0.001, 1000000000), range('比特速率 R', 'kbps', 0.001, 1000000000), range('比特信噪比 Eb/N0', 'dB', -20, 50)]);
        const g = dbToLin(a[2]);
        const np = 1 + (a[0] / a[1]) / g;
        if (!(np > 0) || !Number.isFinite(np)) fail('极点容量超出可计算范围');
        return '极点容量约 ' + fmt(np) + ' 个用户（单载波、理想功率控制）';
      }
    });

  /* ---------- 2. 数字调制误码率与模拟调制 ---------- */

  add('comms-bpsk-ber', 'eng', 'BPSK 相干误码率',
    'BPSK 相干解调误码率（AWGN 信道、理想同步）：Eb/N0 比特信噪比 dB（-20~25）；Pb=0.5·erfc(√(Eb/N0))（无量纲概率），Q 因子=√(2Eb/N0)（无量纲）。',
    '10', {
      '计算': function (s) {
        const a = parse(s, [range('比特信噪比 Eb/N0', 'dB', -20, 25)]);
        const g = dbToLin(a[0]);
        const ber = 0.5 * erfc(Math.sqrt(g));
        const q = Math.sqrt(2 * g);
        if (!(ber > 0) || !Number.isFinite(ber)) fail('误码率超出可计算范围');
        return '误码率 ' + sci(ber, 6) + '，Q 因子 ' + fmt(q, 6);
      }
    });

  add('comms-dpsk-ber', 'eng', '2DPSK 差分相干误码率',
    '2DPSK 差分相干解调误码率（AWGN 信道）：Eb/N0 比特信噪比 dB（-20~25）；Pb=0.5·exp(-Eb/N0)（无量纲概率）。',
    '10', {
      '计算': function (s) {
        const a = parse(s, [range('比特信噪比 Eb/N0', 'dB', -20, 25)]);
        const g = dbToLin(a[0]);
        const ber = 0.5 * Math.exp(-g);
        if (!(ber > 0) || !Number.isFinite(ber)) fail('误码率超出可计算范围');
        return '误码率 ' + sci(ber, 6);
      }
    });

  add('comms-2fsk-ber', 'eng', '2FSK 非相干误码率',
    '二进制正交 2FSK 非相干（包络检波）误码率（AWGN 信道）：Eb/N0 比特信噪比 dB（-20~25）；Pb=0.5·exp(-Eb/(2N0))（无量纲概率）。',
    '10', {
      '计算': function (s) {
        const a = parse(s, [range('比特信噪比 Eb/N0', 'dB', -20, 25)]);
        const g = dbToLin(a[0]);
        const ber = 0.5 * Math.exp(-g / 2);
        if (!(ber > 0) || !Number.isFinite(ber)) fail('误码率超出可计算范围');
        return '误码率 ' + sci(ber, 6);
      }
    });

  add('comms-qam-ber', 'eng', '方形 QAM 误码率估算',
    '方形 M-QAM 误码率近似（AWGN 信道、Gray 映射、高信噪比近似）：Eb/N0 比特信噪比 dB（-20~25），调制阶数 M（仅 4、16、64、256、1024，无量纲）；Ps≈4(1-1/√M)·Q(√(3log2(M)·Eb/N0/(M-1)))，Pb≈Ps/log2 M（无量纲概率）。',
    '15,16', {
      '计算': function (s) {
        const allowed = [4, 16, 64, 256, 1024];
        const a = parse(s, [range('比特信噪比 Eb/N0', 'dB', -20, 25), intg('调制阶数 M', '', 4, 1024)]);
        if (allowed.indexOf(a[1]) < 0) fail('调制阶数 M 仅支持 4、16、64、256、1024（方形 QAM）');
        const g = dbToLin(a[0]);
        const k = Math.log2(a[1]);
        const arg = Math.sqrt(3 * k / (a[1] - 1) * g);
        const q = qfunc(arg);
        const ser = 4 * (1 - 1 / Math.sqrt(a[1])) * q;
        const ber = ser / k;
        if (!(ser > 0) || !(ser < 1) || !(ber > 0) || !Number.isFinite(ber)) fail('QAM 近似误码率超出 (0,1) 范围，请调整 Eb/N0 或调制阶数');
        return '符号误码率 ' + sci(ser, 6) + '，比特误码率 ' + sci(ber, 6) + '（方形 ' + a[1] + '-QAM 近似）';
      }
    });

  add('comms-am-power', 'eng', 'AM 调幅功率分配',
    '单音普通调幅（未过调制）功率分配：Pc 载波功率 W（>0），m 调幅系数（0≤m≤1，无量纲）；总功率=Pc(1+m²/2)（W），单边带=Pc·m²/4（W），边带总功率=Pc·m²/2（W），调制效率=m²/(2+m²)×100（%）。',
    '100,0.5', {
      '计算': function (s) {
        const a = parse(s, [range('载波功率 Pc', 'W', 0.001, 1000000), range('调幅系数 m', '', 0, 1)]);
        const pc = a[0];
        const m = a[1];
        const total = pc * (1 + m * m / 2);
        const each = pc * m * m / 4;
        const side = pc * m * m / 2;
        const eff = m * m / (2 + m * m) * 100;
        return '总功率 ' + out(total, 'W') + '，单边带功率 ' + out(each, 'W') + '，边带总功率 ' + out(side, 'W') + '，调制效率 ' + out(eff, '%');
      }
    });

  add('comms-fm-carson', 'eng', 'FM 调制指数与卡森带宽',
    '单音调频调制指数与卡森带宽：Δf 峰值频偏 kHz（>0），fm 调制频率 kHz（>0）；调制指数 β=Δf/fm（无量纲），卡森带宽 B≈2(Δf+fm)（kHz）。',
    '3,1', {
      '计算': function (s) {
        const a = parse(s, [range('峰值频偏 Δf', 'kHz', 0.001, 1000000), range('调制频率 fm', 'kHz', 0.001, 1000000)]);
        const beta = a[0] / a[1];
        const bw = 2 * (a[0] + a[1]);
        return '调制指数 ' + fmt(beta) + '（无量纲），卡森带宽 ' + out(bw, 'kHz');
      }
    });

  add('comms-pm-carson', 'eng', 'PM 调相指数与卡森带宽',
    '单音调相调制指数与卡森带宽：Kp 调相灵敏度 rad/V，Vm 调制信号峰值 V（>0），fm 调制频率 kHz（>0）；调相指数 βp=Kp·Vm（rad），卡森带宽 B≈2(βp+1)fm（kHz）。',
    '1,2,1', {
      '计算': function (s) {
        const a = parse(s, [range('调相灵敏度 Kp', 'rad/V', 0, 1000000), range('调制幅度 Vm', 'V', 0.001, 15), range('调制频率 fm', 'kHz', 0.001, 1000000)]);
        const beta = a[0] * a[1];
        const bw = 2 * (beta + 1) * a[2];
        if (!Number.isFinite(bw)) fail('卡森带宽超出可计算范围');
        return '调相指数 ' + out(beta, 'rad') + '，卡森带宽 ' + out(bw, 'kHz');
      }
    });

  add('comms-2fsk-bandwidth', 'eng', '2FSK 第一零点带宽',
    '二进制 FSK 第一零点带宽（矩形脉冲、两频点间隔 2Δf）：Rb 比特速率 kbps（>0），Δf 频偏 kHz（>0）；B=2(Δf+Rb)（kHz）。',
    '10,5', {
      '计算': function (s) {
        const a = parse(s, [range('比特速率 Rb', 'kbps', 0.001, 1000000000), range('频偏 Δf', 'kHz', 0.001, 1000000000)]);
        const bw = 2 * (a[1] + a[0]);
        return '第一零点带宽 ' + out(bw, 'kHz') + '（二进制，矩形脉冲）';
      }
    });

  add('comms-mpsk-bandwidth', 'eng', 'MPSK 第一零点带宽',
    'M 进制 PSK 矩形脉冲第一零点带宽：Rb 比特速率 kbps（>0），M 调制阶数（2 的整数次幂，2~1024，无量纲）；符号速率 Rs=Rb/log2 M（kBd），第一零点带宽 B=2Rs（kHz）。',
    '100,8', {
      '计算': function (s) {
        const a = parse(s, [range('比特速率 Rb', 'kbps', 0.001, 1000000000), intg('调制阶数 M', '', 2, 1024)]);
        if (!isPow2(a[1])) fail('调制阶数 M 必须是 2 的整数次幂（2~1024）');
        const rs = a[0] / Math.log2(a[1]);
        const bw = 2 * rs;
        return '符号速率 ' + out(rs, 'kBd') + '，第一零点带宽 ' + out(bw, 'kHz') + '（M=' + a[1] + '，矩形脉冲）';
      }
    });

  add('comms-rolloff-bandwidth', 'eng', '升余弦滚降带宽',
    '升余弦/根升余弦滚降信号占用带宽：Rb 比特速率 kbps（>0），M 调制阶数（2 的整数次幂，2~1024，无量纲），α 滚降系数（0≤α≤1，无量纲）；Rs=Rb/log2 M（kBd），通带占用带宽 B=Rs(1+α)（kHz），频谱效率=Rb/B（bit/s/Hz）。',
    '100,4,0.35', {
      '计算': function (s) {
        const a = parse(s, [range('比特速率 Rb', 'kbps', 0.001, 1000000000), intg('调制阶数 M', '', 2, 1024), range('滚降系数 α', '', 0, 1)]);
        if (!isPow2(a[1])) fail('调制阶数 M 必须是 2 的整数次幂（2~1024）');
        const rs = a[0] / Math.log2(a[1]);
        const bw = rs * (1 + a[2]);
        const eff = a[0] / bw;
        return '符号速率 ' + out(rs, 'kBd') + '，占用带宽 ' + out(bw, 'kHz') + '，频谱效率 ' + out(eff, 'bit/s/Hz');
      }
    });

  add('comms-ofdm-params', 'eng', 'OFDM 子载波间隔与符号时长',
    'OFDM 参数：B 占用带宽 MHz（>0），N FFT 点数（2~65536 整数），CP 循环前缀比例 %（0~50）；子载波间隔 Δf=B·1000/N（kHz），有用符号时长 Tu=1/Δf（µs），循环前缀 Tcp=Tu·CP/100（µs），完整符号 Ts=Tu+Tcp（µs）。',
    '20,1024,25', {
      '计算': function (s) {
        const a = parse(s, [range('占用带宽 B', 'MHz', 0.001, 1000000), intg('FFT 点数 N', '', 2, 65536), range('循环前缀比例 CP', '%', 0, 50)]);
        const df = a[0] * 1000 / a[1];
        const tu = 1000 / df;
        const tcp = tu * a[2] / 100;
        const ts = tu + tcp;
        return '子载波间隔 ' + out(df, 'kHz') + '，有用符号时长 ' + out(tu, 'µs') + '，循环前缀 ' + out(tcp, 'µs') + '，完整符号时长 ' + out(ts, 'µs');
      }
    });

  add('comms-dds-ftw', 'eng', 'DDS 频率调谐字',
    '直接数字频率合成（DDS）频率调谐字：fclk 时钟频率 MHz，fout 目标输出频率 MHz（须小于 fclk/2），N 相位累加器位数 bit（8~32 整数）；FTW=round(fout·2^N/fclk)（无量纲整数），实际输出=fclk·FTW/2^N（MHz），频率误差=实际-目标（Hz）。',
    '100,1.25,32', {
      '计算': function (s) {
        const a = parse(s, [range('时钟频率 fclk', 'MHz', 0.001, 1000000), range('输出频率 fout', 'MHz', 0.000001, 1000000), intg('相位累加器位数 N', 'bit', 8, 32)]);
        if (!(a[1] < a[0] / 2)) fail('输出频率 fout 必须小于时钟频率的一半（奈奎斯特限制）');
        const pow2 = Math.pow(2, a[2]);
        const ftw = Math.round(a[1] * pow2 / a[0]);
        if (!Number.isSafeInteger(ftw)) fail('频率调谐字超出安全整数范围');
        const actual = ftw * a[0] / pow2;
        const errHz = (actual - a[1]) * 1e6;
        return '频率调谐字 ' + ftw + '（' + a[2] + ' bit），实际输出 ' + out(actual, 'MHz', 11) + '，频率误差 ' + out(errHz, 'Hz', 6);
      }
    });

  add('comms-superhet', 'eng', '超外差混频与镜像频率',
    '超外差接收机高本振注入混频：fRF 射频频率 MHz，fLO 本振频率 MHz（须 fLO>fRF）；中频 fIF=fLO-fRF（MHz），镜像频率 fimg=2fLO-fRF=fLO+fIF（MHz）。',
    '100,110', {
      '计算': function (s) {
        const a = parse(s, [range('射频频率 fRF', 'MHz', 0.001, 1000000), range('本振频率 fLO', 'MHz', 0.002, 1000000)]);
        if (!(a[1] > a[0])) fail('本振频率 fLO 必须大于射频频率 fRF（高本振注入）');
        const fif = a[1] - a[0];
        const fimg = 2 * a[1] - a[0];
        return '中频 ' + out(fif, 'MHz') + '，镜像频率 ' + out(fimg, 'MHz') + '（高本振注入）';
      }
    });

  /* ---------- 3. 无线传播、天线、分集与链路预算 ---------- */

  add('comms-eirp', 'eng', '等效全向辐射功率 EIRP',
    '等效全向辐射功率：Pt 发射功率 dBm，Gt 发射天线增益 dBi，Lc 线缆损耗 dB（≥0）；EIRP=Pt+Gt-Lc（dBm），并换算为 mW（1 mW=0 dBm）。',
    '20,6,1.5', {
      '计算': function (s) {
        const a = parse(s, [range('发射功率 Pt', 'dBm', -50, 100), range('发射天线增益 Gt', 'dBi', -20, 80), range('线缆损耗 Lc', 'dB', 0, 100)]);
        const eirp = a[0] + a[1] - a[2];
        const mw = dbToLin(eirp); // dBm 按 10^(dBm/10) 直接换算为 mW
        if (!(mw > 0) || !Number.isFinite(mw)) fail('EIRP 超出可计算范围');
        return 'EIRP ' + out(eirp, 'dBm') + '（' + out(mw, 'mW') + '）';
      }
    });

  add('comms-fspl', 'eng', '自由空间路径损耗',
    '自由空间路径损耗（Friis 公式）：d 传播距离 km（>0），f 频率 MHz（>0）；FSPL=32.45+20log10(d_km)+20log10(f_MHz)（dB），线性功率比=10^(FSPL/10)（无量纲）。',
    '1,2400', {
      '计算': function (s) {
        const a = parse(s, [range('距离 d', 'km', 0.000001, 1000000), range('频率 f', 'MHz', 0.001, 1000000)]);
        const fspl = 32.45 + 20 * Math.log10(a[0]) + 20 * Math.log10(a[1]);
        const lin = dbToLin(fspl);
        if (!Number.isFinite(fspl) || !(lin > 0) || !Number.isFinite(lin)) fail('路径损耗超出可计算范围');
        return '路径损耗 ' + out(fspl, 'dB') + '（线性功率比 ' + lin.toExponential(5) + '）';
      }
    });

  add('comms-friis-rx', 'eng', '弗里斯传输方程接收功率',
    '弗里斯传输方程（视距、理想点对点、无附加损耗）：Pt 发射功率 dBm，Gt 发射天线增益 dBi，Gr 接收天线增益 dBi，f 频率 MHz，d 距离 km；Pr=Pt+Gt+Gr-FSPL（dBm），FSPL=32.45+20log10(d)+20log10(f)（dB），并换算 pW。',
    '20,6,2,2400,1', {
      '计算': function (s) {
        const a = parse(s, [range('发射功率 Pt', 'dBm', -50, 100), range('发射天线增益 Gt', 'dBi', -20, 80), range('接收天线增益 Gr', 'dBi', -20, 80), range('频率 f', 'MHz', 0.001, 1000000), range('距离 d', 'km', 0.000001, 1000000)]);
        const fspl = 32.45 + 20 * Math.log10(a[4]) + 20 * Math.log10(a[3]);
        const pr = a[0] + a[1] + a[2] - fspl;
        const pw = dbToLin(pr - 30) * 1e12;
        if (!(pw > 0) || !Number.isFinite(pw) || !Number.isFinite(pr)) fail('接收功率超出可计算范围');
        return '接收功率 ' + out(pr, 'dBm') + '（' + out(pw, 'pW') + '）';
      }
    });

  add('comms-log-distance', 'eng', '对数距离路径损耗模型',
    '对数距离路径损耗模型：PL0 参考距离处路径损耗 dB，d0 参考距离 m，d 传播距离 m（d≥d0），n 路径损耗指数（1~10，无量纲）；PL(d)=PL0+10n·log10(d/d0)（dB）。',
    '40,1,100,3', {
      '计算': function (s) {
        const a = parse(s, [range('参考距离路径损耗 PL0', 'dB', 0, 200), range('参考距离 d0', 'm', 0.001, 1000000), range('距离 d', 'm', 0.001, 1000000000), range('路径损耗指数 n', '', 1, 10)]);
        if (a[2] < a[1]) fail('距离 d 不能小于参考距离 d0');
        const inc = 10 * a[3] * Math.log10(a[2] / a[1]);
        const pl = a[0] + inc;
        return '路径损耗 ' + out(pl, 'dB') + '（相对参考距离增量 ' + out(inc, 'dB') + '）';
      }
    });

  add('comms-fresnel', 'eng', '第一菲涅尔区半径',
    '第一菲涅尔区半径（路径中点/任意点，λ=300/f_MHz m）：f 频率 MHz，d1 发射端至该点距离 km，d2 该点至接收端距离 km；r=√(λ·d1·d2/(d1+d2))（m，距离换算为 m），即 r=√(300000·d1·d2/(f·(d1+d2)))（m）。',
    '2400,0.5,0.5', {
      '计算': function (s) {
        const a = parse(s, [range('频率 f', 'MHz', 0.001, 1000000), range('距离 d1', 'km', 0.000001, 1000000), range('距离 d2', 'km', 0.000001, 1000000)]);
        const r2 = 300000 * a[1] * a[2] / (a[0] * (a[1] + a[2]));
        if (!(r2 > 0) || !Number.isFinite(r2)) fail('菲涅尔半径超出可计算范围');
        return '第一菲涅尔区半径 ' + out(Math.sqrt(r2), 'm');
      }
    });

  add('comms-radio-horizon', 'eng', '视距传播距离',
    '视距传播距离估算（4/3 等效地球半径、光滑球面、标准大气折射）：h1、h2 收发天线高度 m（0~1000，不能同时为 0）；d≈3.57(√h1+√h2)（km）。',
    '30,10', {
      '计算': function (s) {
        const a = parse(s, [range('天线1高度 h1', 'm', 0, 1000), range('天线2高度 h2', 'm', 0, 1000)]);
        if (a[0] === 0 && a[1] === 0) fail('两天线高度不能同时为 0');
        const d = 3.57 * (Math.sqrt(a[0]) + Math.sqrt(a[1]));
        return '视距传播距离 ' + out(d, 'km');
      }
    });

  add('comms-doppler', 'eng', '移动信道多普勒频移',
    '移动信道多普勒频移：v 运动速度 m/s（0~1000），f 载波频率 MHz，θ 运动方向与到达波方向的夹角 °（0~180）；fd=v·f·cosθ/c（Hz），c=299792458 m/s，正值为相互接近，负值为远离。',
    '30,2400,0', {
      '计算': function (s) {
        const a = parse(s, [range('运动速度 v', 'm/s', 0, 1000), range('频率 f', 'MHz', 0.001, 1000000), range('夹角 θ', '°', 0, 180)]);
        const fd = a[0] * a[1] * 1e6 * Math.cos(a[2] * PI / 180) / C0;
        if (!Number.isFinite(fd)) fail('多普勒频移超出可计算范围');
        return '多普勒频移 ' + out(fd, 'Hz') + '（正值为接近）';
      }
    });

  add('comms-coherence-time', 'eng', 'Jakes 相干时间',
    'Jakes/Clarke 模型相干时间估算：fd 多普勒扩展 Hz（>0）；Tc≈0.423/fd（s，结果换算 ms）。',
    '100', {
      '计算': function (s) {
        const a = parse(s, [range('多普勒扩展 fd', 'Hz', 0.001, 1000000)]);
        const tc = 0.423 / a[0] * 1000;
        return '相干时间 ' + out(tc, 'ms') + '（fd=' + fmt(a[0]) + ' Hz）';
      }
    });

  add('comms-coherence-bandwidth', 'eng', '相干带宽估算',
    '相干带宽估算（0.5 频率相关、指数功率时延谱近似）：στ 均方根时延扩展 µs（>0）；Bc≈1/(5·στ)（MHz，kHz 为其千倍）。',
    '1', {
      '计算': function (s) {
        const a = parse(s, [range('时延扩展 στ', 'µs', 0.000001, 1000000)]);
        const bc = 1 / (5 * a[0]);
        return '相干带宽 ' + out(bc, 'MHz') + '（' + out(bc * 1000, 'kHz') + '）';
      }
    });

  add('comms-parabolic-gain', 'eng', '抛物面天线增益',
    '抛物面天线口径增益：D 口径直径 m（>0），f 频率 GHz（>0），η 口径效率（0<η≤1，无量纲）；λ=0.3/f（m），G=η(πD/λ)²（线性），增益=10·log10(G)（dBi）。',
    '1.2,12,0.65', {
      '计算': function (s) {
        const a = parse(s, [range('口径直径 D', 'm', 0.001, 1000), range('频率 f', 'GHz', 0.001, 1000), range('口径效率 η', '', 0, 1)]);
        if (!(a[2] > 0)) fail('口径效率 η 必须大于 0');
        const lam = 0.3 / a[1];
        const g = a[2] * Math.pow(PI * a[0] / lam, 2);
        if (!(g > 0) || !Number.isFinite(g)) fail('天线增益超出可计算范围');
        return '天线增益 ' + out(10 * Math.log10(g), 'dBi') + '（波长 ' + out(lam * 100, 'cm') + '，效率 ' + fmt(a[2]) + '）';
      }
    });

  add('comms-antenna-aperture', 'eng', '天线有效口径',
    '天线有效口径：G 天线增益 dBi，f 频率 GHz（>0）；λ=0.3/f（m），线性增益=10^(G/10)，Ae=G_linear·λ²/(4π)（m²），波长换算 cm。',
    '20,2.4', {
      '计算': function (s) {
        const a = parse(s, [range('天线增益 G', 'dBi', -20, 80), range('频率 f', 'GHz', 0.001, 1000)]);
        const lam = 0.3 / a[1];
        const ae = dbToLin(a[0]) * lam * lam / (4 * PI);
        if (!(ae > 0) || !Number.isFinite(ae)) fail('有效口径超出可计算范围');
        return '有效口径 ' + out(ae, 'm²') + '（波长 ' + out(lam * 100, 'cm') + '）';
      }
    });

  add('comms-rayleigh-outage', 'eng', '瑞利衰落中断概率',
    '瑞利衰落中断概率（平坦慢衰落、平均信噪比恒定）：平均信噪比 dB，门限信噪比 dB；Pout=1-exp(-γth/γbar)（无量纲），γth、γbar 为线性值，结果换算 %。',
    '20,10', {
      '计算': function (s) {
        const a = parse(s, [range('平均信噪比', 'dB', -50, 100), range('门限信噪比', 'dB', -50, 100)]);
        const ratio = dbToLin(a[1] - a[0]);
        const pout = -Math.expm1(-ratio);
        if (!(pout >= 0) || !Number.isFinite(pout)) fail('中断概率超出可计算范围');
        return '中断概率 ' + out(pout * 100, '%');
      }
    });

  add('comms-reuse-sir', 'eng', '蜂窝同频复用信干比估算',
    '蜂窝同频复用信干比估算（第一层 6 个同频小区、只计大尺度路径损耗）：N 小区簇大小（1~1000 整数，无量纲，常用 3、4、7、12），n 路径损耗指数（1~10，无量纲）；复用距离比 D/R=√(3N)，SIR=(√(3N))^n/6（线性），SIR_dB=10log10(SIR)（dB）。',
    '7,4', {
      '计算': function (s) {
        const a = parse(s, [intg('小区簇大小 N', '', 1, 1000), range('路径损耗指数 n', '', 1, 10)]);
        const sir = Math.pow(Math.sqrt(3 * a[0]), a[1]) / 6;
        if (!(sir > 0) || !Number.isFinite(sir)) fail('信干比超出可计算范围');
        return '信干比 ' + fmt(sir) + '（' + out(10 * Math.log10(sir), 'dB') + '）';
      }
    });

  add('comms-mrc-gain', 'eng', '最大比合并分集增益',
    '最大比合并（MRC，N 条独立同分布瑞利支路、各支路平均信噪比相同）：N 分集支路数（1~64 整数，无量纲），γ 单支路平均信噪比 dB；阵列增益=10log10 N（dB），合并后平均 SNR=γ+10log10 N（dB）。',
    '4,10', {
      '计算': function (s) {
        const a = parse(s, [intg('分集支路数 N', '', 1, 64), range('单支路信噪比 γ', 'dB', -50, 100)]);
        const gainDb = 10 * Math.log10(a[0]);
        const outDb = a[1] + gainDb;
        return '分集增益 ' + out(gainDb, 'dB') + '，合并后平均 SNR ' + out(outDb, 'dB');
      }
    });

  add('comms-link-margin', 'eng', '链路余量',
    '链路余量：Pt 发射功率 dBm，Gt 发射天线增益 dBi，Gr 接收天线增益 dBi，Lfs 自由空间路径损耗 dB，Lm 附加损耗 dB（≥0），Srx 接收灵敏度 dBm；余量=Pt+Gt+Gr-Lfs-Lm-Srx（dB），正值为高于灵敏度。',
    '20,6,2,100,3,-85', {
      '计算': function (s) {
        const a = parse(s, [range('发射功率 Pt', 'dBm', -50, 100), range('发射天线增益 Gt', 'dBi', -20, 80), range('接收天线增益 Gr', 'dBi', -20, 80), range('自由空间损耗 Lfs', 'dB', 0, 400), range('附加损耗 Lm', 'dB', 0, 100), range('接收灵敏度 Srx', 'dBm', -200, 50)]);
        const margin = a[0] + a[1] + a[2] - a[3] - a[4] - a[5];
        return '链路余量 ' + out(margin, 'dB') + '（正值为高于接收灵敏度）';
      }
    });

  add('comms-matched-filter-snr', 'eng', '匹配滤波器最大输出信噪比',
    '匹配滤波器最大输出信噪比：Eb 比特能量 fJ（1 fJ=10^-15 J），N0 噪声功率谱密度 dBm/Hz；N0 换算为 W/Hz 后，SNRmax=2Eb/N0（线性），并给出 dB 值。',
    '1,-170', {
      '计算': function (s) {
        const a = parse(s, [range('比特能量 Eb', 'fJ', 0.000001, 1000000000), range('噪声功率谱密度 N0', 'dBm/Hz', -250, 0)]);
        const snr = 2 * (a[0] * 1e-15) / dbToLin(a[1] - 30);
        if (!(snr > 0) || !Number.isFinite(snr)) fail('输出信噪比超出可计算范围');
        return '最大输出信噪比 ' + fmt(snr) + '（' + out(10 * Math.log10(snr), 'dB') + '）';
      }
    });

  /* ---------- Node 自测（node comms.js） ---------- */

  function selfTest() {
    let passed = 0;
    let failed = 0;

    function check(ok, message) {
      if (ok) { passed += 1; return; }
      failed += 1;
      console.error('失败：' + message);
    }

    function run(id, input) {
      const tool = collected[id];
      if (!tool) throw new Error('未注册工具：' + id);
      if (!tool.actions || typeof tool.actions['计算'] !== 'function') throw new Error('未注册计算动作：' + id);
      return tool.actions['计算'](input);
    }

    function expect(id, input, want) {
      try {
        const got = run(id, input);
        check(got === want, id + '("' + input + '")：期望 ' + JSON.stringify(want) + '，实际 ' + JSON.stringify(got));
      } catch (e) {
        check(false, id + '("' + input + '")：意外抛错 ' + (e && e.message));
      }
    }

    function expectThrow(id, input, pattern) {
      try {
        const got = run(id, input);
        check(false, id + '("' + input + '")：应当抛错，实际返回 ' + JSON.stringify(got));
      } catch (e) {
        check(e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message)),
          id + '("' + input + '")：错误信息不符合预期 ' + (e && e.message));
      }
    }

    const sampleChecks = [
      ['comms-shannon', '20,20', '信道容量 133.16423 Mbps，频谱效率 6.6582115 bit/s/Hz'],
      ['comms-nyquist-rate', '100,16', '符号速率 200 kBd，比特速率 800 kbps（理想奈奎斯特脉冲）'],
      ['comms-snr-ebn0', '20,100,200', 'Eb/N0 23.0103 dB（线性比 200）'],
      ['comms-thermal-noise', '290,1000', '热噪声功率 -113.97519 dBm（4.0038821 fW）'],
      ['comms-nf-temp', '3', '噪声系数 1.9952623（线性，3 dB），等效噪声温度 288.62607 K'],
      ['comms-friis-nf', '2,20,5', '总噪声系数 1.606516（线性，2.0588505 dB）'],
      ['comms-sensitivity', '200,5,10', '接收灵敏度 -105.9897 dBm（最低功率 25.178508 fW）'],
      ['comms-quant-sqnr', '12', '量化信噪比 74 dB（满量程正弦，12 bit）'],
      ['comms-hamming', '8', '校验位 r=4 位，码长 n=12 位，码率 0.66666667（冗余 33.333333%）'],
      ['comms-dsss-gain', '1228.8,9.6', '处理增益 21.0721 dB（扩频因子 128）'],
      ['comms-cdma-capacity', '1228.8,9.6,7', '极点容量约 26.539358 个用户（单载波、理想功率控制）'],
      ['comms-bpsk-ber', '10', '误码率 3.87211e-6，Q 因子 4.47214'],
      ['comms-dpsk-ber', '10', '误码率 2.27000e-5'],
      ['comms-2fsk-ber', '10', '误码率 3.36897e-3'],
      ['comms-qam-ber', '15,16', '符号误码率 7.36742e-7，比特误码率 1.84186e-7（方形 16-QAM 近似）'],
      ['comms-am-power', '100,0.5', '总功率 112.5 W，单边带功率 6.25 W，边带总功率 12.5 W，调制效率 11.111111%'],
      ['comms-fm-carson', '3,1', '调制指数 3（无量纲），卡森带宽 8 kHz'],
      ['comms-pm-carson', '1,2,1', '调相指数 2 rad，卡森带宽 6 kHz'],
      ['comms-2fsk-bandwidth', '10,5', '第一零点带宽 30 kHz（二进制，矩形脉冲）'],
      ['comms-mpsk-bandwidth', '100,8', '符号速率 33.333333 kBd，第一零点带宽 66.666667 kHz（M=8，矩形脉冲）'],
      ['comms-rolloff-bandwidth', '100,4,0.35', '符号速率 50 kBd，占用带宽 67.5 kHz，频谱效率 1.4814815 bit/s/Hz'],
      ['comms-ofdm-params', '20,1024,25', '子载波间隔 19.53125 kHz，有用符号时长 51.2 µs，循环前缀 12.8 µs，完整符号时长 64 µs'],
      ['comms-dds-ftw', '100,1.25,32', '频率调谐字 53687091（32 bit），实际输出 1.2499999953 MHz，频率误差 -0.00465661 Hz'],
      ['comms-superhet', '100,110', '中频 10 MHz，镜像频率 120 MHz（高本振注入）'],
      ['comms-eirp', '20,6,1.5', 'EIRP 24.5 dBm（281.83829 mW）'],
      ['comms-fspl', '1,2400', '路径损耗 100.05422 dB（线性功率比 1.01256e+10）'],
      ['comms-friis-rx', '20,6,2,2400,1', '接收功率 -72.054225 dBm（62.312836 pW）'],
      ['comms-log-distance', '40,1,100,3', '路径损耗 100 dB（相对参考距离增量 60 dB）'],
      ['comms-fresnel', '2400,0.5,0.5', '第一菲涅尔区半径 5.5901699 m'],
      ['comms-radio-horizon', '30,10', '视距传播距离 30.843027 km'],
      ['comms-doppler', '30,2400,0', '多普勒频移 240.16615 Hz（正值为接近）'],
      ['comms-coherence-time', '100', '相干时间 4.23 ms（fd=100 Hz）'],
      ['comms-coherence-bandwidth', '1', '相干带宽 0.2 MHz（200 kHz）'],
      ['comms-parabolic-gain', '1.2,12,0.65', '天线增益 41.696956 dBi（波长 2.5 cm，效率 0.65）'],
      ['comms-antenna-aperture', '20,2.4', '有效口径 0.1243398 m²（波长 12.5 cm）'],
      ['comms-rayleigh-outage', '20,10', '中断概率 9.5162582%'],
      ['comms-reuse-sir', '7,4', '信干比 73.5（18.662873 dB）'],
      ['comms-mrc-gain', '4,10', '分集增益 6.0205999 dB，合并后平均 SNR 16.0206 dB'],
      ['comms-link-margin', '20,6,2,100,3,-85', '链路余量 10 dB（正值为高于接收灵敏度）'],
      ['comms-matched-filter-snr', '1,-170', '最大输出信噪比 200000（53.0103 dB）']
    ];

    const badInputs = [
      ['comms-shannon', '20,300', /信噪比 SNR/],
      ['comms-nyquist-rate', '100,12', /2 的整数次幂/],
      ['comms-snr-ebn0', '20,100,0', /带宽 B/],
      ['comms-thermal-noise', '0,1000', /温度 T/],
      ['comms-nf-temp', '-1', /噪声系数 NF/],
      ['comms-friis-nf', '2,20,-5', /第二级噪声系数 NF2/],
      ['comms-sensitivity', '0,5,10', /带宽 B/],
      ['comms-quant-sqnr', '12.5', /量化位数 N必须是整数/],
      ['comms-hamming', '0', /数据位数 k/],
      ['comms-dsss-gain', '9.6,1228.8', /码片速率 Rc 不能低于比特速率 Rb/],
      ['comms-cdma-capacity', '0,9.6,7', /扩频带宽 W/],
      ['comms-bpsk-ber', '30', /比特信噪比 Eb\/N0/],
      ['comms-dpsk-ber', '-30', /比特信噪比 Eb\/N0/],
      ['comms-2fsk-ber', '30', /比特信噪比 Eb\/N0/],
      ['comms-qam-ber', '15,8', /仅支持 4、16、64、256、1024/],
      ['comms-am-power', '100,1.5', /调幅系数 m/],
      ['comms-fm-carson', '3,0', /调制频率 fm/],
      ['comms-pm-carson', '1,2,0', /调制频率 fm/],
      ['comms-2fsk-bandwidth', '10,0', /频偏 Δf/],
      ['comms-mpsk-bandwidth', '100,6', /2 的整数次幂/],
      ['comms-rolloff-bandwidth', '100,4,1.2', /滚降系数 α/],
      ['comms-ofdm-params', '20,1,25', /FFT 点数 N/],
      ['comms-dds-ftw', '100,60,32', /输出频率 fout 必须小于时钟频率的一半/],
      ['comms-superhet', '110,100', /本振频率 fLO 必须大于射频频率 fRF/],
      ['comms-eirp', '20,6,-1', /线缆损耗 Lc/],
      ['comms-fspl', '0,2400', /距离 d/],
      ['comms-friis-rx', '20,6,2,2400,0', /距离 d/],
      ['comms-log-distance', '40,10,5,3', /距离 d 不能小于参考距离 d0/],
      ['comms-fresnel', '2400,0.5,0', /距离 d2/],
      ['comms-radio-horizon', '0,0', /两天线高度不能同时为 0/],
      ['comms-doppler', '30,2400,200', /夹角 θ/],
      ['comms-coherence-time', '0', /多普勒扩展 fd/],
      ['comms-coherence-bandwidth', '0', /时延扩展 στ/],
      ['comms-parabolic-gain', '1.2,12,0', /口径效率 η 必须大于 0/],
      ['comms-antenna-aperture', '20,0', /频率 f/],
      ['comms-rayleigh-outage', '-60,10', /平均信噪比/],
      ['comms-reuse-sir', '7,0', /路径损耗指数 n/],
      ['comms-mrc-gain', '4.5,10', /分集支路数 N必须是整数/],
      ['comms-link-margin', '20,6,2,100,-1,-85', /附加损耗 Lm/],
      ['comms-matched-filter-snr', '0,-170', /比特能量 Eb/]
    ];

    const ids = Object.keys(collected);
    check(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length);
    check(new Set(ids.map(function (id) { return collected[id].name; })).size === ids.length, '工具名称应互不重复');

    ids.forEach(function (id) {
      const tool = collected[id];
      check(tool.cat === 'eng', id + ' 分类应为 eng，实际 ' + tool.cat);
      check(id.indexOf('comms-') === 0, id + ' 编号应以 comms- 开头');
      check(typeof tool.name === 'string' && tool.name.length > 0, id + ' 缺少中文名称');
      check(typeof tool.desc === 'string' && tool.desc.length > 0, id + ' 缺少参数说明');
      check(/[A-Za-zµΩ²°%]|无量纲|整数|位|个|dB/.test(tool.desc), id + ' 说明应包含单位或量纲');
      check(typeof tool.sample === 'string' && tool.sample.length > 0, id + ' 缺少示例');
      check(Object.keys(tool.actions).length === 1 && typeof tool.actions['计算'] === 'function', id + ' 应只有计算动作');
      try {
        const output = run(id, tool.sample);
        check(typeof output === 'string' && output.trim().length > 0 && !/NaN|Infinity|undefined/.test(output), id + ' 示例输出异常：' + output);
      } catch (e) {
        check(false, id + ' 示例执行失败：' + (e && e.message));
      }
      const arity = tool.sample.split(/[,，]/).length;
      expectThrow(id, '', /输入不能为空/);
      expectThrow(id, Array(arity + 1).fill('1').join(','), /需要 \d+ 个参数/);
      expectThrow(id, ['abc'].concat(Array(arity - 1).fill('1')).join(','), /不是有效数字/);
    });

    check(sampleChecks.length === 40, '示例精确断言应覆盖 40 项，实际 ' + sampleChecks.length);
    sampleChecks.forEach(function (item) { expect(item[0], item[1], item[2]); });

    check(badInputs.length === 40, '边界错误断言应覆盖 40 项，实际 ' + badInputs.length);
    badInputs.forEach(function (item) { expectThrow(item[0], item[1], item[2]); });

    // 额外边界读数：零值、上下界、互补分支与概率归一
    expect('comms-shannon', '1,0', '信道容量 1 Mbps，频谱效率 1 bit/s/Hz');
    expect('comms-quant-sqnr', '1', '量化信噪比 7.78 dB（满量程正弦，1 bit）');
    expect('comms-hamming', '1', '校验位 r=2 位，码长 n=3 位，码率 0.33333333（冗余 66.666667%）');
    expect('comms-am-power', '100,0', '总功率 100 W，单边带功率 0 W，边带总功率 0 W，调制效率 0%');
    expect('comms-am-power', '100,1', '总功率 150 W，单边带功率 25 W，边带总功率 50 W，调制效率 33.333333%');
    expect('comms-rolloff-bandwidth', '100,4,0', '符号速率 50 kBd，占用带宽 50 kHz，频谱效率 2 bit/s/Hz');
    expect('comms-rolloff-bandwidth', '100,4,1', '符号速率 50 kBd，占用带宽 100 kHz，频谱效率 1 bit/s/Hz');
    expect('comms-ofdm-params', '20,1024,0', '子载波间隔 19.53125 kHz，有用符号时长 51.2 µs，循环前缀 0 µs，完整符号时长 51.2 µs');
    expect('comms-dds-ftw', '100,25,8', '频率调谐字 64（8 bit），实际输出 25 MHz，频率误差 0 Hz');
    expect('comms-doppler', '30,2400,180', '多普勒频移 -240.16615 Hz（正值为接近）');
    expect('comms-rayleigh-outage', '10,10', '中断概率 63.212056%');
    expect('comms-mrc-gain', '1,10', '分集增益 0 dB，合并后平均 SNR 10 dB');
    expect('comms-link-margin', '20,6,2,100,5,-77', '链路余量 0 dB（正值为高于接收灵敏度）');
    expectThrow('comms-qam-ber', '-20,1024', /超出 \(0,1\) 范围/);
    expectThrow('comms-dds-ftw', '100,50,32', /必须小于时钟频率的一半/);

    if (failed) {
      console.error('comms.js 自测失败 ' + failed + '/' + (passed + failed) + ' 项断言');
      process.exitCode = 1;
    } else {
      console.log('comms.js 自测通过 ' + passed + '/' + (passed + failed) + ' 项断言');
    }
  }

  if (isMain) selfTest();

})(typeof globalThis !== 'undefined' ? globalThis : this);
