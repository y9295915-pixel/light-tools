/* audio.js — 音频制作、录音、声道、采样与混音参数（40 项，cat=media，id 前缀 audio-）
 * 经典脚本 IIFE，纯离线：不联网、不读写文件、不操作 DOM，只做数值计算并返回文本。
 * 依赖页面已有的全局 add(id, cat, 名称, 说明, 示例, { '计算': s => 结果字符串 })。
 * 输入统一为英文或中文逗号分隔的数字；说明中写明参数顺序与单位；错误信息全部为中文。
 * 与 acoustics.js（房间声学/声压级）、signal.js（FFT/采样定理）、eng-*（基础电路）、
 * editing.js（剪辑时间线）错位，聚焦录音、混音、功放音箱与现场扩声的实用估算。
 * 所有结果均为公式估算，不含安全建议；自测：node audio.js
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const entries = [];
  const add = (id, cat, name, desc, sample, actions) => {
    entries.push({ id, cat, name, desc, sample: String(sample), actions });
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, String(sample), actions);
  };

  const PI = Math.PI;
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  function fail(message) { throw new Error(message); }

  // 四舍五入到 d 位并去掉 -0；固定小数位，便于阅读和比对
  function nf(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围');
    if (d === undefined) d = 2;
    let t = x.toFixed(d);
    if (/^-0(?:\.0+)?$/.test(t)) t = t.slice(1);
    return t;
  }

  function sgn(x, d) {
    if (d === undefined) d = 2;
    const eps = 0.5 * Math.pow(10, -d);
    if (Math.abs(x) < eps) x = 0;
    return (x > 0 ? '+' : '') + nf(x, d);
  }

  function count(x) { return String(Math.round(x)); }

  function parseNums(s, labels) {
    const text = String(s == null ? '' : s).trim();
    if (!text) fail('输入不能为空，请按说明用逗号分隔填写 ' + labels.length + ' 个参数');
    const parts = text.split(/[,，]/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个参数（' + labels.join('、') + '），请用逗号分隔，当前为 ' + parts.length + ' 项');
    }
    return parts.map((part, i) => {
      const raw = part.trim();
      const token = raw.replace(/[−－]/g, '-').replace(/＋/g, '+');
      if (!token) fail('第 ' + (i + 1) + ' 项“' + labels[i] + '”不能为空');
      if (!NUM_RE.test(token) || !Number.isFinite(Number(token))) {
        fail('第 ' + (i + 1) + ' 项“' + labels[i] + '”不是有效数字：' + raw);
      }
      return Number(token);
    });
  }

  function rng(x, label, min, max) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    if (x < min || x > max) fail(label + '必须在 ' + min + '～' + max + ' 之间');
    return x;
  }

  function pos(x, label) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(label + '必须是有限数字');
    if (!(x > 0)) fail(label + '必须大于 0');
    return x;
  }

  function intg(x, label, min, max) {
    if (!Number.isInteger(x)) fail(label + '必须是整数');
    if (x < min || x > max) fail(label + '必须在 ' + min + '～' + max + ' 的整数范围内');
    return x;
  }

  /* ================= 采样、节拍与数字音频 ================= */

  // 1. MIDI 音高 + 失谐 -> 音名与频率
  add('audio-midi-note', 'media', 'MIDI 音高转频率',
    'MIDI 音高（0～127，可小数）,失谐（音分，-100～100）→ 最近十二平均律音名、频率 Hz、相对 A4 音分；A4=440 Hz',
    '69,0', {
      '计算': s => {
        const [m, cents] = parseNums(s, ['MIDI 音高', '失谐音分']);
        rng(m, 'MIDI 音高', 0, 127);
        rng(cents, '失谐音分', -100, 100);
        const eff = m + cents / 100;
        if (eff < 0 || eff > 127) fail('MIDI 音高加失谐后超出 0～127 范围');
        const f = 440 * Math.pow(2, (eff - 69) / 12);
        const near = Math.round(eff);
        const octave = Math.floor(near / 12) - 1;
        const name = NOTE_NAMES[((near % 12) + 12) % 12] + octave;
        return '音名：' + name + '；频率：' + nf(f, 2) + ' Hz；相对 A4：' + sgn((eff - 69) * 100, 2) +
          ' 音分；距最近半音：' + sgn((eff - near) * 100, 2) + ' 音分';
      }
    });

  // 2. 频率 -> 最近音名与音分偏差
  add('audio-freq-note', 'media', '频率转音名与音分',
    '实测频率 Hz（20～20000）,参考音高 Hz（100～1000，常用 440）→ 最近十二平均律音名、标准频率 Hz、偏差音分；用于校音',
    '442,440', {
      '计算': s => {
        let [f, ref] = parseNums(s, ['频率', '参考音高']);
        rng(f, '频率', 20, 20000);
        rng(ref, '参考音高', 100, 1000);
        const n = 69 + 12 * Math.log2(f / ref);
        const near = Math.round(n);
        const std = ref * Math.pow(2, (near - 69) / 12);
        const cents = (n - near) * 100;
        const octave = Math.floor(near / 12) - 1;
        const name = NOTE_NAMES[((near % 12) + 12) % 12] + octave;
        return '最近音名：' + name + '；标准频率：' + nf(std, 2) + ' Hz；偏差：' + sgn(cents, 2) +
          ' 音分；实测与标准相差：' + sgn(f - std, 2) + ' Hz';
      }
    });

  // 3. 节拍同步延迟时间
  add('audio-delay-time', 'media', '节拍同步延迟时间',
    '速度 BPM（1～400）,音符时值拍数（四分音符=1，如 0.25、0.5、0.75、0.3333）,采样率 kHz（8～192）→ 延迟 ms、采样点数、每拍 ms',
    '120,0.25,48', {
      '计算': s => {
        const [bpm, beats, rate] = parseNums(s, ['速度 BPM', '时值拍数', '采样率 kHz']);
        rng(bpm, '速度 BPM', 1, 400);
        rng(beats, '时值拍数', 0.001, 64);
        rng(rate, '采样率 kHz', 8, 192);
        const beatMs = 60000 / bpm;
        const ms = beatMs * beats;
        const samples = ms * rate;
        return '延迟：' + nf(ms, 2) + ' ms；采样点数：' + nf(samples, 1) + ' 个（' + nf(rate, 3) +
          ' kHz）；每拍时长：' + nf(beatMs, 2) + ' ms';
      }
    });

  // 4. 小节循环长度与采样点数
  add('audio-loop-samples', 'media', '小节循环采样数',
    '速度 BPM（1～400，按拍号分母音符计）,每小节拍数（1～32，如 4/4 填 4）,小节数（0.25～256）,采样率 kHz（8～192）→ 循环时长 s、每拍采样点数、总采样点数（取整）',
    '120,4,8,48', {
      '计算': s => {
        const [bpm, perBar, bars, rate] = parseNums(s, ['速度 BPM', '每小节拍数', '小节数', '采样率 kHz']);
        rng(bpm, '速度 BPM', 1, 400);
        rng(perBar, '每小节拍数', 1, 32);
        rng(bars, '小节数', 0.25, 256);
        rng(rate, '采样率 kHz', 8, 192);
        const beatMs = 60000 / bpm;
        const totalBeats = perBar * bars;
        const seconds = totalBeats * beatMs / 1000;
        const beatSamples = beatMs * rate;
        const totalSamples = seconds * rate * 1000;
        return '循环时长：' + nf(seconds, 3) + ' s；总拍数：' + nf(totalBeats, 2) + ' 拍；每拍采样：' +
          nf(beatSamples, 2) + ' 个；总采样点数：' + count(totalSamples) + ' 个（理论值 ' + nf(totalSamples, 2) + '）';
      }
    });

  // 5. 渐快/渐慢总时长（BPM 随时间线性变化）
  add('audio-tempo-ramp', 'media', '渐快渐慢总时长',
    '起始 BPM（1～400）,目标 BPM（1～400）,持续拍数（0.25～10000）→ 总时长 s、平均 BPM、速度变化率 BPM/s；按 BPM 随时间线性变化，起止相同则匀速',
    '100,140,16', {
      '计算': s => {
        const [b1, b2, beats] = parseNums(s, ['起始 BPM', '目标 BPM', '持续拍数']);
        rng(b1, '起始 BPM', 1, 400);
        rng(b2, '目标 BPM', 1, 400);
        rng(beats, '持续拍数', 0.25, 10000);
        const steady = Math.abs(b2 - b1) < 1e-9;
        const avg = (b1 + b2) / 2;
        const t = 60 * beats / avg;
        const rate = (b2 - b1) / t;
        return (steady ? '匀速段：' : '变速段：') + '总时长 ' + nf(t, 3) + ' s；平均速度 ' +
          nf(avg, 2) + ' BPM；速度变化率 ' + sgn(rate, 2) + ' BPM/s；起止 ' + nf(b1, 2) + ' → ' + nf(b2, 2) + ' BPM';
      }
    });

  // 6. 变速（resample / varispeed）对音高和时长的影响
  add('audio-varispeed', 'media', '变速移调与时长',
    '变速百分比 %（>-100 且 ≤400，正数加速，如 5 表示加速 5%）,原时长 s（0.01～86400）→ 速度倍率、音高变化 半音/音分、新时长 s、时长变化 %',
    '5,180', {
      '计算': s => {
        const [pct, dur] = parseNums(s, ['变速百分比', '原时长']);
        if (!(pct > -100)) fail('变速百分比必须大于 -100（否则速度为 0 或反向）');
        if (pct > 400) fail('变速百分比不能超过 400');
        rng(dur, '原时长', 0.01, 86400);
        const ratio = 1 + pct / 100;
        const semis = 12 * Math.log2(ratio);
        const cents = semis * 100;
        const newDur = dur / ratio;
        const durPct = (1 / ratio - 1) * 100;
        return '速度倍率：' + nf(ratio, 3) + ' 倍；音高变化：' + sgn(semis, 3) + ' 半音（' + sgn(cents, 2) +
          ' 音分）；新时长：' + nf(newDur, 2) + ' s（原 ' + nf(dur, 2) + ' s，变化 ' + sgn(durPct, 2) + '%）';
      }
    });

  // 7. 位深与过采样理论动态范围
  add('audio-bit-oversample', 'media', '位深与过采样动态范围',
    '位深 bit（整数 2～32）,过采样倍数（整数 1～1024）→ 理想量化动态范围 dB、过采样改善 dB、等效动态范围 dB、量化级数；按白噪声模型',
    '24,64', {
      '计算': s => {
        const [bits, osr] = parseNums(s, ['位深', '过采样倍数']);
        intg(bits, '位深', 2, 32);
        intg(osr, '过采样倍数', 1, 1024);
        const dr = 6.02 * bits + 1.76;
        const gain = 10 * Math.log10(osr);
        const levels = Math.pow(2, bits);
        return '理想量化动态范围：' + nf(dr, 2) + ' dB（' + bits + ' bit）；过采样改善：' + sgn(gain, 2) +
          ' dB；等效动态范围：' + nf(dr + gain, 2) + ' dB；量化级数：' + count(levels) + ' 级（白噪声模型，同位深）';
      }
    });

  // 8. ADC 有效位数 ENOB
  add('audio-adc-enob', 'media', 'ADC 有效位数 ENOB',
    '实测 SINAD dB（1.8～150）,标称位深 bit（整数 2～32）→ 有效位数 bit、相对标称损失 bit、标称理论动态范围 dB',
    '98,24', {
      '计算': s => {
        const [sinad, bits] = parseNums(s, ['SINAD', '标称位深']);
        rng(sinad, 'SINAD', 1.8, 150);
        intg(bits, '标称位深', 2, 32);
        const enob = (sinad - 1.76) / 6.02;
        const lost = bits - enob;
        const nominal = 6.02 * bits + 1.76;
        const note = enob > bits ? '（有效位数高于标称位深，可能来自过采样或测试带宽限制）' : '';
        return '有效位数：' + nf(enob, 2) + ' bit；标称位深：' + bits + ' bit；相对标称' +
          (lost >= 0 ? '损失：' + nf(lost, 2) + ' bit' : '增益：' + nf(-lost, 2) + ' bit') +
          '；标称理论动态范围：' + nf(nominal, 2) + ' dB' + note;
      }
    });

  // 9. dBFS 与模拟电平 dBu / dBV
  add('audio-dbfs-dbu', 'media', 'dBFS 与模拟电平换算',
    '数字电平 dBFS（-120～+12）,接口 0 dBFS 对应模拟电平 dBu（0～+30，如 +22）→ 模拟电平 dBu、dBV、RMS 电压 V、正弦峰值电压 V',
    '-18,22', {
      '计算': s => {
        const [dbfs, fs] = parseNums(s, ['数字电平', '0 dBFS 对应 dBu']);
        rng(dbfs, '数字电平', -120, 12);
        rng(fs, '0 dBFS 对应 dBu', 0, 30);
        const dbu = dbfs + fs;
        const dbv = dbu + 20 * Math.log10(0.775);
        const vrms = 0.775 * Math.pow(10, dbu / 20);
        const vpeak = vrms * Math.SQRT2;
        return '模拟电平：' + sgn(dbu, 2) + ' dBu；电平：' + sgn(dbv, 2) + ' dBV；RMS 电压：' + nf(vrms, 3) +
          ' V；正弦峰值电压：' + nf(vpeak, 3) + ' V';
      }
    });

  // 10. 淡入/淡出曲线中点与 90% 时间点
  add('audio-fade-curve', 'media', '淡变曲线中点与采样',
    '淡变时长 ms（0.1～600000）,采样率 kHz（8～192）→ 总采样点数、线性曲线中点 dB、等功率曲线中点 dB、达到 90% 幅值的时间 ms',
    '1000,48', {
      '计算': s => {
        const [ms, rate] = parseNums(s, ['淡变时长', '采样率 kHz']);
        rng(ms, '淡变时长', 0.1, 600000);
        rng(rate, '采样率 kHz', 8, 192);
        const samples = Math.round(ms * rate);
        if (samples < 1) fail('淡变时长过短，不足 1 个采样点');
        return '总采样点数：' + samples + ' 个；线性中点：' + nf(20 * Math.log10(0.5), 2) + ' dB；等功率中点：' +
          nf(20 * Math.log10(Math.SQRT1_2), 2) + ' dB；达到 90% 幅值：线性 ' + nf(ms * 0.9, 1) +
          ' ms、等功率 ' + nf(ms * 0.81, 1) + ' ms';
      }
    });

  /* ================= 混音、声道与动态处理 ================= */

  // 11. 响度匹配增益与真峰值上限
  add('audio-loudness-match', 'media', '响度匹配与真峰值余量',
    '实测响度 LUFS（-70～0）,目标响度 LUFS（-70～0）,实测真峰值 dBTP（-60～+3）,峰值上限 dBTP（-12～0）→ 所需增益 dB、调整后真峰值 dBTP、距上限余量 dB、可行性',
    '-18,-14,-3,-1', {
      '计算': s => {
        const [meas, target, tp, ceil] = parseNums(s, ['实测响度', '目标响度', '实测真峰值', '峰值上限']);
        rng(meas, '实测响度', -70, 0);
        rng(target, '目标响度', -70, 0);
        rng(tp, '实测真峰值', -60, 3);
        rng(ceil, '峰值上限', -12, 0);
        const gain = target - meas;
        const newPeak = tp + gain;
        const margin = ceil - newPeak;
        const maxBoost = ceil - tp;
        let verdict;
        if (margin >= -1e-9) {
          verdict = '可行（调整后低于上限 ' + nf(Math.max(margin, 0), 2) + ' dB）';
        } else {
          verdict = '不可行，超出上限 ' + nf(-margin, 2) + ' dB';
          if (maxBoost >= 0) verdict += '（最多只能提升 ' + nf(maxBoost, 2) + ' dB）';
          else verdict += '（当前真峰值已高于上限 ' + nf(-maxBoost, 2) + ' dB）';
        }
        return '所需增益：' + sgn(gain, 2) + ' dB；调整后真峰值：' + sgn(newPeak, 2) + ' dBTP；距上限（' + sgn(ceil, 2) +
          ' dBTP）余量：' + sgn(margin, 2) + ' dB；结论：' + verdict;
      }
    });

  // 12. 压缩器硬拐点输出与增益衰减
  add('audio-compressor', 'media', '压缩器输出与增益衰减',
    '输入峰值 dBFS（-120～+12）,阈值 dBFS（-80～0）,压缩比（1～40）,补偿增益 dB（0～40）→ 增益衰减 dB、压缩器输出 dBFS、补偿后输出 dBFS、削波提示；硬拐点',
    '-6,-18,4,0', {
      '计算': s => {
        const [input, thr, ratio, makeup] = parseNums(s, ['输入峰值', '阈值', '压缩比', '补偿增益']);
        rng(input, '输入峰值', -120, 12);
        rng(thr, '阈值', -80, 0);
        rng(ratio, '压缩比', 1, 40);
        rng(makeup, '补偿增益', 0, 40);
        const over = input - thr;
        const gr = over > 0 ? over * (1 - 1 / ratio) : 0;
        const out = input - gr;
        const comp = out + makeup;
        const clip = comp > 0;
        return '增益衰减：' + nf(gr, 2) + ' dB' + (over > 0 ? '' : '（未超过阈值）') + '；压缩器输出：' + nf(out, 2) +
          ' dBFS；补偿后输出：' + nf(comp, 2) + ' dBFS；削波风险：' +
          (clip ? '有（超出 0 dBFS ' + nf(comp, 2) + ' dB）' : '无（余量 ' + nf(-comp, 2) + ' dB）');
      }
    });

  // 13. 均衡器 -3 dB 带宽与 Q 值
  add('audio-eq-q', 'media', 'EQ 带宽与 Q 值换算',
    '中心频率 Hz（20～20000）,−3 dB 带宽 Hz（>0 且小于 2×中心频率）→ Q 值、倍频程带宽 oct、下截止频率 Hz、上截止频率 Hz；按几何对称带通',
    '1000,200', {
      '计算': s => {
        const [f0, bw] = parseNums(s, ['中心频率', '-3 dB 带宽']);
        rng(f0, '中心频率', 20, 20000);
        pos(bw, '-3 dB 带宽');
        if (!(bw < 2 * f0)) fail('-3 dB 带宽必须小于中心频率的 2 倍（否则下截止频率不大于 0）');
        const f2 = (bw + Math.sqrt(bw * bw + 4 * f0 * f0)) / 2;
        const f1 = f2 - bw;
        const q = f0 / bw;
        const oct = Math.log2(f2 / f1);
        return 'Q 值：' + nf(q, 2) + '；倍频程带宽：' + nf(oct, 3) + ' oct；下限频率：' + nf(f1, 2) +
          ' Hz；上限频率：' + nf(f2, 2) + ' Hz';
      }
    });

  // 14. 恒定功率声像电位器
  add('audio-pan-law', 'media', '恒定功率声像与左右电平',
    '声像位置（-100 最左～+100 最右，0 居中）,单声道输入电平 dBu（-60～+30）→ 左/右增益 dB、左/右输出 dBu、总功率变化 dB；正弦/余弦恒定功率律',
    '0,0', {
      '计算': s => {
        const [p, level] = parseNums(s, ['声像位置', '输入电平']);
        rng(p, '声像位置', -100, 100);
        rng(level, '输入电平', -60, 30);
        const theta = (p + 100) / 200 * (PI / 2);
        const gl = Math.cos(theta), gr = Math.sin(theta);
        const fmtGain = g => g < 1e-12 ? '-∞ dB（无声）' : sgn(20 * Math.log10(g), 2) + ' dB';
        const fmtOut = g => g < 1e-12 ? '-∞ dBu' : nf(level + 20 * Math.log10(g), 2) + ' dBu';
        const total = 10 * Math.log10(gl * gl + gr * gr);
        return '左增益：' + fmtGain(gl) + '；右增益：' + fmtGain(gr) + '；左输出：' + fmtOut(gl) +
          '；右输出：' + fmtOut(gr) + '；总功率变化：' + nf(Math.abs(total) < 1e-9 ? 0 : total, 2) + ' dB（恒定功率）';
      }
    });

  // 15. 立体声相关度与单声道合成损失
  add('audio-mono-loss', 'media', '立体声相位与单声道损失',
    '左声道电平 dBu（-60～+30）,右声道电平 dBu（-60～+30）,左右相关系数（-1～+1）→ 单声道和 dBu、相对较响声道损失 dB、相对平均能量变化 dB、兼容性提示',
    '0,0,0.5', {
      '计算': s => {
        const [ldb, rdb, rho] = parseNums(s, ['左声道电平', '右声道电平', '相关系数']);
        rng(ldb, '左声道电平', -60, 30);
        rng(rdb, '右声道电平', -60, 30);
        rng(rho, '相关系数', -1, 1);
        const l = Math.pow(10, ldb / 20), r = Math.pow(10, rdb / 20);
        const m = 0.5 * Math.sqrt(Math.max(0, l * l + r * r + 2 * rho * l * r));
        const peak = Math.max(l, r);
        if (m < peak * 1e-9) {
          return '单声道和：完全抵消（-∞ dBu）；相对较响声道损失：∞ dB；兼容性：危险（左右反相且电平接近）';
        }
        const monoDb = 20 * Math.log10(m);
        const loss = 20 * Math.log10(peak / m);
        const ref = Math.sqrt((l * l + r * r) / 2);
        const energy = 20 * Math.log10(m / ref);
        let hint;
        if (loss <= 3.05) hint = '良好（损失约 3 dB 以内）';
        else if (loss <= 6.05) hint = '需注意（损失超过 3 dB）';
        else hint = '风险较高（损失超过 6 dB）';
        return '单声道和电平：' + nf(monoDb, 2) + ' dBu；相对较响声道损失：' + nf(loss, 2) +
          ' dB；相对平均能量变化：' + sgn(energy, 2) + ' dB；兼容性：' + hint;
      }
    });

  // 16. M/S 编码电平
  add('audio-mid-side', 'media', 'M/S 编码电平',
    '左声道电平 dBu（-60～+30）,右声道电平 dBu（-60～+30）→ M=(L+R)/2 电平 dBu、S=(L-R)/2 电平 dBu、S/M 差 dB、侧向能量占比 %',
    '0,-6', {
      '计算': s => {
        const [ldb, rdb] = parseNums(s, ['左声道电平', '右声道电平']);
        rng(ldb, '左声道电平', -60, 30);
        rng(rdb, '右声道电平', -60, 30);
        const l = Math.pow(10, ldb / 20), r = Math.pow(10, rdb / 20);
        const m = (l + r) / 2, side = (l - r) / 2;
        const mdb = 20 * Math.log10(m);
        if (Math.abs(side) < 1e-12) {
          return 'M 电平：' + nf(mdb, 2) + ' dBu；S 电平：-∞ dBu（无侧向成分）；S/M 差：-∞ dB；侧向能量占比：0.00%';
        }
        const sdb = 20 * Math.log10(Math.abs(side));
        const ratio = sdb - mdb;
        const frac = side * side / (m * m + side * side) * 100;
        return 'M 电平：' + nf(mdb, 2) + ' dBu；S 电平：' + nf(sdb, 2) + ' dBu；S/M 差：' + sgn(ratio, 2) +
          ' dB；侧向能量占比：' + nf(frac, 2) + '%';
      }
    });

  // 17. 多轨混音总线峰值估算
  add('audio-mix-bus', 'media', '多轨混音总线峰值估算',
    '单轨峰值 dBFS（-120～0）,轨数（整数 1～512）,轨间相关系数（0～1，0 为不相关、1 为完全相同）→ 总线峰值估算 dBFS、相对单轨增量 dB、到 0 dBFS 余量 dB、削波提示；等电平模型',
    '-18,4,0', {
      '计算': s => {
        const [level, n, rho] = parseNums(s, ['单轨峰值', '轨数', '相关系数']);
        rng(level, '单轨峰值', -120, 0);
        intg(n, '轨数', 1, 512);
        rng(rho, '相关系数', 0, 1);
        const amp = Math.pow(10, level / 20) * Math.sqrt(n + n * (n - 1) * rho);
        if (amp <= 0) fail('输入电平过低，无法估算总线峰值');
        const bus = 20 * Math.log10(amp);
        const delta = bus - level;
        const margin = -bus;
        return '总线峰值估算：' + nf(bus, 2) + ' dBFS；相对单轨增量：' + sgn(delta, 2) + ' dB；到 0 dBFS 余量：' +
          nf(margin, 2) + ' dB；削波风险：' + (margin < 0 ? '有（超出 0 dBFS ' + nf(-margin, 2) + ' dB）' : '无');
      }
    });

  // 18. 调音台链路增益结构
  add('audio-gain-staging', 'media', '调音台链路电平与余量',
    '话筒输出电平 dBu（-80～+10）,话放增益 dB（0～80）,通道推子 dB（-60～+10）,接口 0 dBFS 对应 dBu（0～+30）→ 推子后模拟电平 dBu、数字电平 dBFS、距 0 dBFS 余量 dB、状态',
    '-50,40,0,22', {
      '计算': s => {
        const [micOut, pre, fader, fs] = parseNums(s, ['话筒输出电平', '话放增益', '通道推子', '0 dBFS 对应 dBu']);
        rng(micOut, '话筒输出电平', -80, 10);
        rng(pre, '话放增益', 0, 80);
        rng(fader, '通道推子', -60, 10);
        rng(fs, '0 dBFS 对应 dBu', 0, 30);
        const analog = micOut + pre + fader;
        const dbfs = analog - fs;
        const margin = -dbfs;
        return '推子后模拟电平：' + nf(analog, 2) + ' dBu；数字电平：' + nf(dbfs, 2) + ' dBFS；距 0 dBFS 余量：' +
          nf(margin, 2) + ' dB；状态：' + (dbfs > 1e-9 ? '削波（超出 0 dBFS ' + nf(dbfs, 2) + ' dB）' : '正常');
      }
    });

  /* ================= 话筒、线缆与耳机 ================= */

  // 19. 话筒灵敏度 -> 输出电平与前置增益
  add('audio-mic-gain', 'media', '话筒输出与前置增益',
    '话筒灵敏度 mV/Pa（0.1～100，1 Pa=94 dB SPL）,声压级 dB SPL（0～160）,接口满刻度电平 dBu（-10～+30）→ 话筒输出 dBu、达到接口满刻度所需增益 dB；纯阻负载、正弦有效值',
    '12,110,20', {
      '计算': s => {
        const [sens, spl, fs] = parseNums(s, ['话筒灵敏度', '声压级', '接口满刻度']);
        rng(sens, '话筒灵敏度', 0.1, 100);
        rng(spl, '声压级', 0, 160);
        rng(fs, '接口满刻度', -10, 30);
        const vMv = sens * Math.pow(10, (spl - 94) / 20);
        const dbu = 20 * Math.log10(vMv / 775);
        const gain = fs - dbu;
        return '话筒输出：' + nf(dbu, 2) + ' dBu（' + nf(vMv, 2) + ' mVrms）；达到接口满刻度所需增益：' +
          (gain >= 0 ? sgn(gain, 2) + ' dB' : '衰减 ' + nf(-gain, 2) + ' dB（已超过满刻度）') +
          '；当前输入声压级：' + nf(spl, 2) + ' dB SPL';
      }
    });

  // 20. 双话筒拾音的梳状滤波抵消频率
  add('audio-mic-phase', 'media', '双话筒相位抵消频率',
    '两话筒间距 m（0.01～100）,声速 m/s（300～350）→ 到达时差 ms、第 1/2/3 个抵消频率 Hz、第一个同相频率 Hz；远场轴向点声源、等增益叠加模型',
    '1,343', {
      '计算': s => {
        const [d, c] = parseNums(s, ['话筒间距', '声速']);
        rng(d, '话筒间距', 0.01, 100);
        rng(c, '声速', 300, 350);
        const dt = d / c * 1000;
        const f1 = c / (2 * d);
        return '到达时差：' + nf(dt, 3) + ' ms；第 1/2/3 个抵消频率：' + nf(f1, 2) + ' / ' + nf(3 * f1, 2) +
          ' / ' + nf(5 * f1, 2) + ' Hz；第一个同相频率：' + nf(2 * f1, 2) + ' Hz';
      }
    });

  // 21. 话筒线分布电容低通估算
  add('audio-line-cap', 'media', '话筒线电容低通估算',
    '源阻抗 Ω（1～20000）,线缆电容 pF/m（10～500）,线长 m（0.1～500）→ 总电容 pF、−3 dB 截止频率 kHz、10%～90% 上升时间 µs；一阶 RC 模型',
    '600,100,10', {
      '计算': s => {
        const [r, cap, len] = parseNums(s, ['源阻抗', '线缆电容', '线长']);
        rng(r, '源阻抗', 1, 20000);
        rng(cap, '线缆电容', 10, 500);
        rng(len, '线长', 0.1, 500);
        const cpf = cap * len;
        const c = cpf * 1e-12;
        const fc = 1 / (2 * PI * r * c);
        const tr = 0.35 / fc * 1e6;
        if (cpf > 1e9) fail('总电容过大，超出可计算范围');
        return '总电容：' + nf(cpf, 1) + ' pF；-3 dB 截止频率：' + nf(fc / 1000, 2) + ' kHz；上升时间（10%～90%）：' +
          nf(tr, 2) + ' µs；一阶低通时间常数：' + nf(r * c * 1e6, 2) + ' µs';
      }
    });

  // 22. 48V 幻象供电馈电阻压降与功耗
  add('audio-phantom', 'media', '48V 幻象供电压降与功耗',
    '供电电压 V（24～52，P48 标称 48）,话筒电流 mA（0.1～20）,线缆环路电阻 Ω（0～100）→ 馈电阻压降 V、线缆压降 V、话筒端电压 V、话筒功耗 mW、状态提示；每路 6.8 kΩ 两只并联',
    '48,3,0.2', {
      '计算': s => {
        const [vs, ima, rloop] = parseNums(s, ['供电电压', '话筒电流', '线缆环路电阻']);
        rng(vs, '供电电压', 24, 52);
        rng(ima, '话筒电流', 0.1, 20);
        rng(rloop, '线缆环路电阻', 0, 100);
        const dropFeed = ima * 3.4;            // 3.4 kΩ × mA = V
        const dropCable = ima * rloop / 1000;  // mA × Ω = mV → V
        const vmic = vs - dropFeed - dropCable;
        if (vmic <= 0) fail('供电电压过低：扣除馈电阻与线缆压降后话筒端电压不大于 0 V');
        const power = vmic * ima;              // V × mA = mW
        const notes = [];
        if (ima > 10) notes.push('电流超过 P48 常见 10 mA 上限');
        if (vmic < 10) notes.push('话筒端电压低于 10 V');
        return '馈电阻压降：' + nf(dropFeed, 3) + ' V；线缆压降：' + nf(dropCable, 3) + ' V；话筒端电压：' +
          nf(vmic, 2) + ' V；话筒功耗：' + nf(power, 2) + ' mW；状态：' + (notes.length ? '注意，' + notes.join('；') : '正常');
      }
    });

  // 23. 耳机驱动功率、电压与电流
  add('audio-headphone', 'media', '耳机驱动功率与电压',
    '耳机阻抗 Ω（4～2000）,灵敏度 dB/mW（50～140）,目标声压级 dB SPL（60～130）→ 所需功率 mW、驱动电压 Vrms、驱动电流 mA；持续正弦模型',
    '300,100,110', {
      '计算': s => {
        const [r, sens, target] = parseNums(s, ['耳机阻抗', '灵敏度', '目标声压级']);
        rng(r, '耳机阻抗', 4, 2000);
        rng(sens, '灵敏度', 50, 140);
        rng(target, '目标声压级', 60, 130);
        const pMw = Math.pow(10, (target - sens) / 10);
        const v = Math.sqrt(pMw / 1000 * r);
        const iMa = v / r * 1000;
        return '所需功率：' + nf(pMw, 3) + ' mW（' + nf(pMw / 1000, 4) + ' W）；驱动电压：' + nf(v, 3) +
          ' Vrms；驱动电流：' + nf(iMa, 3) + ' mA；目标声压级：' + nf(target, 1) + ' dB SPL';
      }
    });

  /* ================= 功放、音箱、分频与线材 ================= */

  // 24. 音箱系统最大声压级
  add('audio-speaker-max', 'media', '音箱系统最大声压级',
    '灵敏度 dB/W/m（70～115）,单只额定功率 W（1～10000）,只数（整数 1～64）,听音距离 m（0.5～200）,峰值因子 dB（0～24）→ 单只 1 m 连续 SPL、系统连续 SPL、系统峰值 SPL（dB）；相干叠加、自由场',
    '98,500,4,20,12', {
      '计算': s => {
        const [sens, power, n, dist, crest] = parseNums(s, ['灵敏度', '单只功率', '只数', '听音距离', '峰值因子']);
        rng(sens, '灵敏度', 70, 115);
        rng(power, '单只功率', 1, 10000);
        intg(n, '只数', 1, 64);
        rng(dist, '听音距离', 0.5, 200);
        rng(crest, '峰值因子', 0, 24);
        const single1m = sens + 10 * Math.log10(power);
        const arrayGain = 20 * Math.log10(n);
        const system = single1m + arrayGain - 20 * Math.log10(dist);
        return '单只 1 m 连续声压级：' + nf(single1m, 2) + ' dB；系统连续声压级（' + nf(dist, 2) + ' m）：' +
          nf(system, 2) + ' dB；系统峰值声压级：' + nf(system + crest, 2) + ' dB；阵列相干增益：+' + nf(arrayGain, 2) + ' dB';
      }
    });

  // 25. 目标声压反推功放功率
  add('audio-amp-require', 'media', '目标声压所需功放功率',
    '目标连续声压级 dB（70～140）,听音距离 m（0.5～200）,音箱灵敏度 dB/W/m（70～115）,音箱只数（整数 1～64）,功率余量 dB（0～20）→ 每只连续功率 W、连续总功率 W、含余量每只 W 与总功率 W；相干叠加、自由场',
    '105,20,98,4,3', {
      '计算': s => {
        const [target, dist, sens, n, headroom] = parseNums(s, ['目标声压级', '听音距离', '灵敏度', '只数', '功率余量']);
        rng(target, '目标声压级', 70, 140);
        rng(dist, '听音距离', 0.5, 200);
        rng(sens, '灵敏度', 70, 115);
        intg(n, '只数', 1, 64);
        rng(headroom, '功率余量', 0, 20);
        const need1m = target + 20 * Math.log10(dist) - 20 * Math.log10(n);
        const per = Math.pow(10, (need1m - sens) / 10);
        const mult = Math.pow(10, headroom / 10);
        return '所需单只 1 m 连续声压级：' + nf(need1m, 2) + ' dB；每只连续功率：' + nf(per, 2) + ' W；连续总功率：' +
          nf(per * n, 2) + ' W；含 ' + nf(headroom, 1) + ' dB 余量：每只 ' + nf(per * mult, 2) + ' W（总 ' +
          nf(per * mult * n, 2) + ' W）';
      }
    });

  // 26. 功放与音箱功率余量
  add('audio-amp-headroom', 'media', '功放与音箱功率余量',
    '功放额定功率 W（1～50000）,音箱连续功率 W（1～50000）,节目峰值因子 dB（0～24）→ 连续功率余量 dB、峰值需求功率 W、峰值余量 dB、匹配结论；按额定阻抗下功率比较',
    '800,500,6', {
      '计算': s => {
        const [amp, spk, crest] = parseNums(s, ['功放额定功率', '音箱连续功率', '峰值因子']);
        rng(amp, '功放额定功率', 1, 50000);
        rng(spk, '音箱连续功率', 1, 50000);
        rng(crest, '峰值因子', 0, 24);
        const contMargin = 10 * Math.log10(amp / spk);
        const peakNeed = spk * Math.pow(10, crest / 10);
        const peakMargin = 10 * Math.log10(amp / peakNeed);
        let verdict;
        if (peakMargin >= -1e-9) verdict = '匹配：可覆盖连续与 ' + nf(crest, 1) + ' dB 峰值因子需求';
        else if (contMargin < -1e-9) verdict = '功放不足：连续余量 ' + nf(contMargin, 2) + ' dB，可能削波';
        else verdict = '峰值余量不足 ' + nf(-peakMargin, 2) + ' dB，大动态节目可能削波';
        return '连续功率余量：' + sgn(contMargin, 2) + ' dB；峰值需求功率：' + nf(peakNeed, 1) + ' W；峰值余量：' +
          sgn(peakMargin, 2) + ' dB；结论：' + verdict;
      }
    });

  // 27. 多只音箱并联阻抗与功率分配
  add('audio-speaker-parallel', 'media', '多只音箱并联阻抗与分功',
    '单只标称阻抗 Ω（2～32）,只数（整数 1～16）,功放输出功率 W（1～50000）,功放最小负载 Ω（1～32）→ 并联总阻抗 Ω、每只分得功率 W、负载状态；同型号音箱并联',
    '8,4,1000,2', {
      '计算': s => {
        const [z, n, power, minZ] = parseNums(s, ['单只阻抗', '只数', '功放输出功率', '功放最小负载']);
        rng(z, '单只阻抗', 2, 32);
        intg(n, '只数', 1, 16);
        rng(power, '功放输出功率', 1, 50000);
        rng(minZ, '功放最小负载', 1, 32);
        const ztot = z / n;
        const each = power / n;
        let state;
        if (ztot < minZ - 1e-9) state = '低于功放最小负载 ' + nf(minZ, 2) + ' Ω，不可直接并联';
        else if (Math.abs(ztot - minZ) < 1e-9) state = '等于最小负载 ' + nf(minZ, 2) + ' Ω，可并联但需留散热余量';
        else state = '高于最小负载 ' + nf(minZ, 2) + ' Ω（仅比较标称阻抗）';
        return '并联总阻抗：' + nf(ztot, 3) + ' Ω；每只分得功率：' + nf(each, 2) + ' W；总负载功率：' + nf(power, 2) +
          ' W；状态：' + state;
      }
    });

  // 28. 功放电压增益与输入灵敏度
  add('audio-amp-gain', 'media', '功放电压增益与输入灵敏度',
    '额定输出功率 W（1～50000）,负载阻抗 Ω（2～32）,输入灵敏度 Vrms（0.1～10）→ 额定输出电压 Vrms、电压增益 dB、输出 1 W 所需输入 mVrms',
    '800,8,1.4', {
      '计算': s => {
        const [power, z, vin] = parseNums(s, ['额定输出功率', '负载阻抗', '输入灵敏度']);
        rng(power, '额定输出功率', 1, 50000);
        rng(z, '负载阻抗', 2, 32);
        rng(vin, '输入灵敏度', 0.1, 10);
        const vout = Math.sqrt(power * z);
        const gainLin = vout / vin;
        const gainDb = 20 * Math.log10(gainLin);
        const inFor1W = Math.sqrt(z) / gainLin * 1000;
        return '额定输出电压：' + nf(vout, 2) + ' Vrms；电压增益：' + sgn(gainDb, 2) + ' dB；输出 1 W 所需输入：' +
          nf(inFor1W, 2) + ' mVrms；输入灵敏度对应满功率：' + nf(power, 1) + ' W @ ' + nf(z, 1) + ' Ω';
      }
    });

  // 29. 桥接单声道输出
  add('audio-bridge-mono', 'media', '桥接功放功率与输出',
    '每通道额定功率 W（1～30000）,每通道额定阻抗 Ω（2～32）→ 桥接理论功率 W、桥接最小阻抗 Ω、桥接输出电压 Vrms、输出电流 A；理论值 2 倍功率/2 倍阻抗，以厂家说明为准',
    '500,8', {
      '计算': s => {
        const [power, z] = parseNums(s, ['每通道功率', '每通道阻抗']);
        rng(power, '每通道功率', 1, 30000);
        rng(z, '每通道阻抗', 2, 32);
        const pBridge = 2 * power;
        const zBridge = 2 * z;
        const vout = Math.sqrt(pBridge * zBridge);
        const cur = vout / zBridge;
        return '桥接理论功率：' + nf(pBridge, 1) + ' W；桥接最小阻抗：' + nf(zBridge, 1) + ' Ω；桥接输出电压：' +
          nf(vout, 2) + ' Vrms；输出电流：' + nf(cur, 3) + ' A；提示：实际桥接需按厂家说明书设置';
      }
    });

  // 30. 无源分频 LC 元件值
  add('audio-crossover-lc', 'media', '无源分频 LC 元件值',
    '分频点 Hz（20～20000）,标称阻抗 Ω（2～32）,阶数（1 一阶 6 dB/oct；2 二阶 Butterworth 12 dB/oct）→ 电感 mH、电容 µF、接法；按纯阻负载、理想元件',
    '2500,8,2', {
      '计算': s => {
        const [fc, z, order] = parseNums(s, ['分频点', '标称阻抗', '阶数']);
        rng(fc, '分频点', 20, 20000);
        rng(z, '标称阻抗', 2, 32);
        intg(order, '阶数', 1, 2);
        const w = 2 * PI * fc;
        const k = order === 1 ? 1 : Math.SQRT2;
        const lH = k * z / w;
        const cF = k / (w * z);
        const form = order === 1 ? '一阶（6 dB/oct）' : '二阶 Butterworth（12 dB/oct）';
        const wiring = order === 1 ? '低通串 L，高通串 C' : '低通串 L 并 C，高通串 C 并 L';
        return '电感：' + nf(lH * 1000, 3) + ' mH；电容：' + nf(cF * 1e6, 3) + ' µF；形式：' + form +
          '；接法：' + wiring + '（按纯阻负载）';
      }
    });

  // 31. 音箱线电阻与功率损耗
  add('audio-cable-loss', 'media', '音箱线电阻与功率损耗',
    '线长 m（单程，0.5～500）,截面积 mm²（0.1～100）,音箱阻抗 Ω（2～32）,功放输出功率 W（1～50000）→ 回路电阻 Ω、线损功率 W、音箱实得功率 W、线损 dB、阻尼系数；铜 20°C 电阻率 0.0172 Ω·mm²/m',
    '20,2.5,8,400', {
      '计算': s => {
        const [len, area, z, power] = parseNums(s, ['线长', '截面积', '音箱阻抗', '功放输出功率']);
        rng(len, '线长', 0.5, 500);
        rng(area, '截面积', 0.1, 100);
        rng(z, '音箱阻抗', 2, 32);
        rng(power, '功放输出功率', 1, 50000);
        const rw = 0.0172 * 2 * len / area;
        const current = Math.sqrt(power / (z + rw));
        const pWire = current * current * rw;
        const pSpk = current * current * z;
        const lossDb = 10 * Math.log10(power / pSpk);
        return '回路电阻：' + nf(rw, 4) + ' Ω；线损功率：' + nf(pWire, 2) + ' W；音箱实得功率：' + nf(pSpk, 2) +
          ' W；线损：' + nf(lossDb, 3) + ' dB；阻尼系数：' + nf(z / rw, 2) + '（按铜 20°C 估算）';
      }
    });

  // 32. 主扩与超低/延时塔对齐
  add('audio-delay-align', 'media', '主扩与超低或延时塔对齐',
    '需补偿的距离差 m（0～100，近端设备少走的距离）,对齐频率 Hz（20～20000）,声速 m/s（300～350）,采样率 kHz（8～192）→ 理论延时 ms、取整延时 ms/采样点、补偿前相位差 °、取整后剩余相差 °',
    '2,100,343,48', {
      '计算': s => {
        const [dist, f, c, rate] = parseNums(s, ['距离差', '对齐频率', '声速', '采样率']);
        rng(dist, '距离差', 0, 100);
        rng(f, '对齐频率', 20, 20000);
        rng(c, '声速', 300, 350);
        rng(rate, '采样率', 8, 192);
        const t = dist / c * 1000; // ms
        const rawSamples = t * rate;
        const samples = Math.round(rawSamples);
        const tq = samples / rate;
        const phase = ((360 * f * dist / c) % 360 + 360) % 360;
        const phaseOut = Math.abs(phase - 360) < 1e-9 ? 0 : phase;
        const remain = 360 * f * (t - tq) / 1000;
        return '理论延时：' + nf(t, 3) + ' ms；取整延时：' + nf(tq, 3) + ' ms（' + samples + ' 采样点）；补偿前相位差：' +
          nf(phaseOut, 2) + '°；取整后剩余相差：' + sgn(remain, 2) + '°；对齐后同相（理想值 0°）';
      }
    });

  // 33. 音箱灵敏度单位换算（2.83 V 与 1 W）
  add('audio-speaker-sens', 'media', '音箱灵敏度单位换算',
    '2.83 V/1 m 灵敏度 dB（70～115）,标称阻抗 Ω（2～32）→ 2.83 V 对应功率 W、1 W/1 m 灵敏度 dB、两者差值 dB',
    '92,4', {
      '计算': s => {
        const [spl, z] = parseNums(s, ['2.83 V/1 m 灵敏度', '标称阻抗']);
        rng(spl, '2.83 V/1 m 灵敏度', 70, 115);
        rng(z, '标称阻抗', 2, 32);
        const p283 = 2.83 * 2.83 / z;
        const diff = 10 * Math.log10(p283);
        const sens1w = spl - diff;
        return '2.83 V 驱动功率：' + nf(p283, 3) + ' W；1 W/1 m 灵敏度：' + nf(sens1w, 2) +
          ' dB；与 2.83 V/1 m 标称值的差值：' + sgn(-diff, 2) + ' dB；换算：dB/W/m = 标称值 + 10·log10(阻抗÷8.0089)';
      }
    });

  /* ================= 多声道、节拍细分与音箱设计 ================= */

  // 34. 5.1 下混立体声最坏峰值
  add('audio-51-downmix', 'media', '5.1 下混立体声峰值估算',
    '左峰值 dBFS、右峰值 dBFS、中置峰值 dBFS、左环绕峰值 dBFS、右环绕峰值 dBFS（均 -60～0）,中置与环绕下混系数 dB（-12～0，常用 -3）→ 左/右下混峰值 dBFS、最大峰值、建议衰减 dB；LFE 不计，按同相相加最坏情况',
    '0,0,-3,-6,-6,-3', {
      '计算': s => {
        const [ldb, rdb, cdb, lsdb, rsdb, coeff] = parseNums(s,
          ['左声道峰值', '右声道峰值', '中置峰值', '左环绕峰值', '右环绕峰值', '下混系数']);
        rng(ldb, '左声道峰值', -60, 0);
        rng(rdb, '右声道峰值', -60, 0);
        rng(cdb, '中置峰值', -60, 0);
        rng(lsdb, '左环绕峰值', -60, 0);
        rng(rsdb, '右环绕峰值', -60, 0);
        rng(coeff, '下混系数', -12, 0);
        const lin = x => Math.pow(10, x / 20);
        const k = lin(coeff);
        const lo = lin(ldb) + k * (lin(cdb) + lin(lsdb));
        const ro = lin(rdb) + k * (lin(cdb) + lin(rsdb));
        const loDb = 20 * Math.log10(lo), roDb = 20 * Math.log10(ro);
        const mx = Math.max(loDb, roDb);
        const verdict = mx > 1e-9 ? '超过 0 dBFS ' + nf(mx, 2) + ' dB，建议整体衰减 ' + nf(mx, 2) + ' dB' : '未超过 0 dBFS（余量 ' + nf(-mx, 2) + ' dB）';
        return '左下混峰值：' + sgn(loDb, 2) + ' dBFS；右下混峰值：' + sgn(roDb, 2) + ' dBFS；最大峰值：' + sgn(mx, 2) +
          ' dBFS；结论：' + verdict;
      }
    });

  // 35. 5.1 监听音箱摆位坐标
  add('audio-51-layout', 'media', '5.1 监听摆位坐标',
    '听音距离 m（1～10，听音位到各音箱等距）,主声道角度 °（20～40，ITU 为 30）,环绕声道角度 °（90～150，ITU 为 110）→ 五个声道坐标 m（x 右为正、y 前为正）、主/环绕间距 m',
    '2,30,110', {
      '计算': s => {
        const [r, a, b] = parseNums(s, ['听音距离', '主声道角度', '环绕角度']);
        rng(r, '听音距离', 1, 10);
        rng(a, '主声道角度', 20, 40);
        rng(b, '环绕角度', 90, 150);
        const rad = d => d * PI / 180;
        const x = ang => r * Math.sin(ang), y = ang => r * Math.cos(ang);
        const lx = -x(rad(a)), ly = y(rad(a));
        const rx = x(rad(a)), ry = y(rad(a));
        const slx = -x(rad(b)), sly = y(rad(b));
        const srx = x(rad(b)), sry = y(rad(b));
        const pt = (px, py) => '(' + sgn(px, 2) + ', ' + sgn(py, 2) + ')';
        return '左主：' + pt(lx, ly) + '；右主：' + pt(rx, ry) + '；中置：' + pt(0, r) + '；左环绕：' + pt(slx, sly) +
          '；右环绕：' + pt(srx, sry) + '；主声道间距：' + nf(2 * rx, 2) + ' m；环绕间距：' + nf(2 * srx, 2) +
          ' m（x 轴向右、y 轴向前，听音位为原点）';
      }
    });

  // 36. 摇摆（swing）节奏偏移
  add('audio-swing', 'media', '摇摆节奏偏移与采样',
    '速度 BPM（20～400）,摇摆比例 %（50～75；50 为均分，66.7 接近三连音感，75 为硬摇摆）,采样率 kHz（8～192）→ 每拍 ms 与采样点、前半拍/后半拍 ms、后半拍延后 ms 与采样点',
    '120,66.7,48', {
      '计算': s => {
        const [bpm, swing, rate] = parseNums(s, ['速度 BPM', '摇摆比例', '采样率 kHz']);
        rng(bpm, '速度 BPM', 20, 400);
        rng(swing, '摇摆比例', 50, 75);
        rng(rate, '采样率 kHz', 8, 192);
        const beatMs = 60000 / bpm;
        const first = beatMs * swing / 100;
        const second = beatMs - first;
        const delay = first - beatMs / 2;
        return '每拍：' + nf(beatMs, 2) + ' ms（' + nf(beatMs * rate, 1) + ' 采样点）；前半拍：' + nf(first, 2) +
          ' ms；后半拍：' + nf(second, 2) + ' ms；后半拍相对均分延后：' + nf(delay, 2) + ' ms（' + nf(delay * rate, 1) +
          ' 个采样点）；摇摆比：' + nf(swing, 1) + ':' + nf(100 - swing, 1);
      }
    });

  // 37. 采样率转换比例与采样点数
  add('audio-resample-ratio', 'media', '采样率转换比例与点数',
    '原采样率 kHz（8～384）,目标采样率 kHz（8～384）,音频时长 s（0.01～86400）→ 采样率比、原采样点数、目标采样点数、差值；保持时长不变重采样',
    '44.1,48,60', {
      '计算': s => {
        const [src, dst, dur] = parseNums(s, ['原采样率', '目标采样率', '音频时长']);
        rng(src, '原采样率', 8, 384);
        rng(dst, '目标采样率', 8, 384);
        rng(dur, '音频时长', 0.01, 86400);
        const ratio = dst / src;
        const n1 = Math.round(dur * src * 1000);
        const n2 = Math.round(dur * dst * 1000);
        const diff = n2 - n1;
        return '采样率比：' + nf(ratio, 6) + '（' + nf(dst, 3) + ' / ' + nf(src, 3) + '）；原采样点数：' + count(n1) +
          ' 个；目标采样点数：' + count(n2) + ' 个；采样点差值：' + (diff >= 0 ? '+' : '') + count(diff) +
          ' 个；音频时长保持 ' + nf(dur, 3) + ' s';
      }
    });

  // 38. 倒相管调谐频率
  add('audio-port-tune', 'media', '倒相管调谐频率',
    '箱体净容积 L（1～1000）,倒相管直径 cm（1～30）,管长 cm（2～100）→ 调谐频率 Hz、管口修正长度 cm、有效管长 cm、倒相管截面积 cm²；单圆管、声速 343 m/s、管口修正 0.732×直径',
    '50,10,20', {
      '计算': s => {
        const [volL, diaCm, lenCm] = parseNums(s, ['箱体净容积', '倒相管直径', '管长']);
        rng(volL, '箱体净容积', 1, 1000);
        rng(diaCm, '倒相管直径', 1, 30);
        rng(lenCm, '管长', 2, 100);
        const area = PI * diaCm * diaCm / 4;
        const corr = 0.732 * diaCm;
        const effLen = lenCm + corr;
        const c = 34300; // cm/s
        const f = (c / (2 * PI)) * Math.sqrt(area / (volL * 1000 * effLen));
        return '倒相管截面积：' + nf(area, 2) + ' cm²；管口修正长度：' + nf(corr, 2) + ' cm；有效管长：' +
          nf(effLen, 2) + ' cm；调谐频率：' + nf(f, 2) + ' Hz（单圆管、' + nf(volL, 1) + ' L 净容积）';
      }
    });

  // 39. 分频单元间距上限
  add('audio-xover-spacing', 'media', '分频单元间距上限',
    '分频频率 Hz（100～20000）,声速 m/s（300～350）,允许相位差 °（0～180）→ 波长 cm、半波长 cm、按允许相位差折算的最大单元中心间距 cm；远场轴向模型',
    '2500,343,90', {
      '计算': s => {
        const [f, c, phase] = parseNums(s, ['分频频率', '声速', '允许相位差']);
        rng(f, '分频频率', 100, 20000);
        rng(c, '声速', 300, 350);
        rng(phase, '允许相位差', 0, 180);
        const lambdaCm = c / f * 100;
        const dmax = lambdaCm * phase / 360;
        return '波长：' + nf(lambdaCm, 2) + ' cm；半波长：' + nf(lambdaCm / 2, 2) + ' cm；允许 ' + nf(phase, 1) +
          '° 相位差的最大中心间距：' + nf(dmax, 2) + ' cm（1/4 波长为 ' + nf(lambdaCm / 4, 2) + ' cm）';
      }
    });

  // 40. 扬声器水平覆盖只数
  add('audio-coverage-count', 'media', '扬声器水平覆盖只数',
    '目标总覆盖角度 °（10～360）,单只水平覆盖角 °（10～180）,相邻重叠角 °（0～90 且小于单只覆盖角）→ 最少只数、按该重叠布置的总覆盖角 °、超出目标角度 °、相邻两只净增覆盖 °；同型号等间距',
    '120,60,15', {
      '计算': s => {
        const [total, box, overlap] = parseNums(s, ['目标覆盖角', '单只覆盖角', '相邻重叠角']);
        rng(total, '目标覆盖角', 10, 360);
        rng(box, '单只覆盖角', 10, 180);
        rng(overlap, '相邻重叠角', 0, 90);
        if (box <= overlap) fail('单只覆盖角必须大于相邻重叠角，否则增加只数无法扩大覆盖');
        const n = total <= box ? 1 : Math.ceil((total - overlap) / (box - overlap));
        const coverage = n * box - (n - 1) * overlap;
        return '最少只数：' + n + ' 只；按 ' + nf(overlap, 1) + '° 重叠布置总覆盖：' + nf(coverage, 1) + '°；超出目标覆盖：' +
          nf(coverage - total, 1) + '°；相邻两只净增覆盖：' + nf(box - overlap, 1) + '°';
      }
    });

  /* ================= Node 自测：全部示例 + 边界与中文报错 ================= */
  function selfTest() {
    let passed = 0, failed = 0;
    const ok = (cond, msg) => {
      if (cond) passed++;
      else { failed++; console.error('  ✗ ' + msg); }
    };
    const byId = {};
    for (const e of entries) byId[e.id] = e;
    const run = (id, input) => byId[id].actions['计算'](input);
    const expect = (id, input, re, label) => {
      let out;
      try { out = run(id, input); } catch (err) {
        ok(false, id + ' 意外报错：' + err.message);
        return;
      }
      ok(typeof out === 'string' && out.trim().length > 0 && !/NaN|Infinity|undefined/.test(out), id + ' 输出应为非空有效文本');
      if (re) ok(re.test(out), id + ' 期望匹配 ' + re + '，实际：' + out + (label ? '（' + label + '）' : ''));
    };
    const bad = (id, input, re) => {
      let threw = false, msg = '';
      try { run(id, input); } catch (err) { threw = true; msg = String(err && err.message || err); }
      ok(threw, id + ' 输入「' + input + '」应报错');
      if (!threw) return;
      ok(/[\u4e00-\u9fff]/.test(msg), id + ' 报错应为中文：「' + msg + '」');
      if (re) ok(re.test(msg), id + ' 报错应匹配 ' + re + '，实际：「' + msg + '」');
    };

    ok(entries.length === 40, '应注册 40 项，实际 ' + entries.length);
    ok(new Set(entries.map(e => e.id)).size === 40, '工具 id 不应重复');
    ok(new Set(entries.map(e => e.name)).size === 40, '工具名称不应重复');
    for (const e of entries) {
      ok(e.id.startsWith('audio-') && e.cat === 'media', e.id + ' 应属于 media 且以 audio- 开头');
      ok(typeof e.desc === 'string' && e.desc.length >= 12, e.id + ' 应有含单位的说明');
      ok(typeof e.sample === 'string' && e.sample.length > 0, e.id + ' 应有示例字符串');
      ok(Object.keys(e.actions).length === 1 && typeof e.actions['计算'] === 'function', e.id + ' 应有「计算」动作');
      // 每个工具的示例必须能跑通且输出干净
      expect(e.id, e.sample, null);
      // 通用边界：空输入、参数个数过多、中文错误信息
      bad(e.id, '', /输入不能为空/);
      bad(e.id, '1,2,3,4,5,6,7', /个参数|HH:MM/);
      bad(e.id, 'abc,def', /[\u4e00-\u9fff]/);
    }

    // 逐项示例关键值与专门边界
    expect('audio-midi-note', '69,0', /A4.*440\.00 Hz.*0\.00 音分/);
    expect('audio-midi-note', '60,0', /C4.*261\.63 Hz/);
    expect('audio-midi-note', '69,100', /A#4.*466\.16 Hz/);
    expect('audio-freq-note', '442,440', /A4.*440\.00 Hz.*\+7\.85 音分.*\+2\.00 Hz/);
    expect('audio-delay-time', '120,0.25,48', /125\.00 ms.*6000\.0 个/);
    expect('audio-loop-samples', '120,4,8,48', /16\.000 s.*24000\.00 个.*768000 个/);
    expect('audio-tempo-ramp', '100,140,16', /8\.000 s.*120\.00 BPM.*\+5\.00 BPM\/s/);
    expect('audio-tempo-ramp', '120,120,8', /匀速段：总时长 4\.000 s.*平均速度 120\.00 BPM.*0\.00 BPM\/s/);
    expect('audio-varispeed', '5,180', /1\.050 倍.*\+0\.845 半音.*\+84\.47 音分.*171\.43 s.*-4\.76%/);
    expect('audio-bit-oversample', '24,64', /146\.24 dB.*\+18\.06 dB.*164\.30 dB.*16777216 级/);
    expect('audio-adc-enob', '98,24', /15\.99 bit.*损失：8\.01 bit.*146\.24 dB/);
    expect('audio-dbfs-dbu', '-18,22', /\+4\.00 dBu.*\+1\.79 dBV.*1\.228 V.*1\.737 V/);
    expect('audio-fade-curve', '1000,48', /48000 个.*-6\.02 dB.*-3\.01 dB.*线性 900\.0 ms、等功率 810\.0 ms/);
    expect('audio-loudness-match', '-18,-14,-3,-1', /\+4\.00 dB.*\+1\.00 dBTP.*-2\.00 dB.*不可行.*最多只能提升 2\.00 dB/);
    expect('audio-loudness-match', '-18,-20,-3,-1', /-2\.00 dB.*-5\.00 dBTP.*\+4\.00 dB.*可行/);
    expect('audio-compressor', '-6,-18,4,0', /9\.00 dB.*-15\.00 dBFS.*-15\.00 dBFS.*削波风险：无/);
    expect('audio-compressor', '-30,-18,4,0', /0\.00 dB（未超过阈值）.*-30\.00 dBFS/);
    expect('audio-eq-q', '1000,200', /Q 值：5\.00.*0\.288 oct.*904\.99 Hz.*1104\.99 Hz/);
    expect('audio-pan-law', '0,0', /-3\.01 dB.*-3\.01 dB.*-3\.01 dBu.*-3\.01 dBu.*0\.00 dB/);
    expect('audio-pan-law', '-100,-6', /0\.00 dB.*-∞ dB（无声）.*-6\.00 dBu.*-∞ dBu/);
    expect('audio-mono-loss', '0,0,0.5', /-1\.25 dBu.*1\.25 dB.*-1\.25 dB.*良好/);
    expect('audio-mono-loss', '0,0,0', /-3\.01 dBu.*3\.01 dB.*-3\.01 dB.*良好/);
    expect('audio-mono-loss', '0,0,-0.8', /损失：10\.00 dB.*风险较高/);
    expect('audio-mono-loss', '0,0,-1', /完全抵消.*∞ dB.*危险/);
    expect('audio-mid-side', '0,-6', /-2\.49 dBu.*-12\.06 dBu.*-9\.57 dB.*9\.94%/);
    expect('audio-mid-side', '0,0', /0\.00 dBu.*-∞ dBu（无侧向成分）.*0\.00%/);
    expect('audio-mix-bus', '-18,4,0', /-11\.98 dBFS.*\+6\.02 dB.*11\.98 dB.*削波风险：无/);
    expect('audio-mix-bus', '-6,4,1', /6\.04 dBFS.*\+12\.04 dB.*-6\.04 dB.*削波风险：有/);
    expect('audio-gain-staging', '-50,40,0,22', /-10\.00 dBu.*-32\.00 dBFS.*32\.00 dB.*状态：正常/);
    expect('audio-mic-gain', '12,110,20', /-20\.20 dBu.*75\.71 mVrms.*\+40\.20 dB/);
    expect('audio-mic-phase', '1,343', /2\.915 ms.*171\.50 \/ 514\.50 \/ 857\.50 Hz.*343\.00 Hz/);
    expect('audio-line-cap', '600,100,10', /1000\.0 pF.*265\.26 kHz.*1\.32 µs/);
    expect('audio-phantom', '48,3,0.2', /10\.200 V.*0\.001 V.*37\.80 V.*113\.40 mW.*状态：正常/);
    expect('audio-phantom', '48,12,0', /注意，电流超过 P48 常见 10 mA 上限/);
    expect('audio-headphone', '300,100,110', /10\.000 mW.*1\.732 Vrms.*5\.774 mA/);
    expect('audio-speaker-max', '98,500,4,20,12', /124\.99 dB.*111\.01 dB.*123\.01 dB.*\+12\.04 dB/);
    expect('audio-amp-require', '105,20,98,4,3', /125\.30 W.*501\.19 W.*250\.00 W.*1000\.00 W/);
    expect('audio-amp-headroom', '800,500,6', /\+2\.04 dB.*1990\.5 W.*-3\.96 dB.*峰值余量不足 3\.96 dB/);
    expect('audio-amp-headroom', '2000,500,6', /\+6\.02 dB.*1990\.5 W.*\+0\.02 dB.*匹配/);
    expect('audio-speaker-parallel', '8,4,1000,2', /2\.000 Ω.*250\.00 W.*等于最小负载 2\.00 Ω/);
    expect('audio-speaker-parallel', '8,4,1000,4', /2\.000 Ω.*低于功放最小负载 4\.00 Ω，不可直接并联/);
    expect('audio-amp-gain', '800,8,1.4', /80\.00 Vrms.*\+35\.14 dB.*49\.50 mVrms/);
    expect('audio-bridge-mono', '500,8', /1000\.0 W.*16\.0 Ω.*126\.49 Vrms.*7\.906 A/);
    expect('audio-crossover-lc', '2500,8,2', /0\.720 mH.*11\.254 µF.*二阶 Butterworth.*低通串 L 并 C/);
    expect('audio-crossover-lc', '2500,8,1', /0\.509 mH.*7\.958 µF.*一阶（6 dB\/oct）/);
    expect('audio-cable-loss', '20,2.5,8,400', /0\.2752 Ω.*13\.30 W.*386\.70 W.*0\.147 dB.*29\.07/);
    expect('audio-delay-align', '2,100,343,48', /5\.831 ms.*5\.833 ms（280 采样点）.*209\.91°.*-0\.09°/);
    expect('audio-speaker-sens', '92,4', /2\.002 W.*88\.98 dB.*-3\.02 dB/);
    expect('audio-51-downmix', '0,0,-3,-6,-6,-3', /\+5\.37 dBFS.*\+5\.37 dBFS.*\+5\.37 dBFS.*建议整体衰减 5\.37 dB/);
    expect('audio-51-layout', '2,30,110', /左主：\(-1\.00, \+1\.73\).*右主：\(\+1\.00, \+1\.73\).*中置：\(0\.00, \+2\.00\).*左环绕：\(-1\.88, -0\.68\).*环绕间距：3\.76 m/);
    expect('audio-swing', '120,66.7,48', /500\.00 ms.*333\.50 ms.*166\.50 ms.*83\.50 ms.*4008\.0 个采样点/);
    expect('audio-resample-ratio', '44.1,48,60', /1\.088435.*2646000 个.*2880000 个.*\+234000 个/);
    expect('audio-port-tune', '50,10,20', /78\.54 cm².*7\.32 cm.*27\.32 cm.*41\.39 Hz/);
    expect('audio-xover-spacing', '2500,343,90', /13\.72 cm.*6\.86 cm.*3\.43 cm.*3\.43 cm/);
    expect('audio-coverage-count', '120,60,15', /3 只.*150\.0°.*30\.0°.*45\.0°/);

    // 边界与非法输入（中文报错）
    bad('audio-midi-note', '128,0', /MIDI 音高.*0～127/);
    bad('audio-midi-note', '-1,0', /MIDI 音高.*0～127/);
    bad('audio-midi-note', '0,-100', /超出 0～127 范围/);
    bad('audio-midi-note', '69,101', /失谐音分.*-100～100/);
    bad('audio-freq-note', '0,440', /频率.*20～20000/);
    bad('audio-freq-note', '1000,0', /参考音高.*100～1000/);
    bad('audio-delay-time', '0,0.25,48', /速度 BPM.*1～400/);
    bad('audio-delay-time', '120,0,48', /时值拍数.*0\.001～64/);
    bad('audio-delay-time', '120,0.25,7', /采样率 kHz.*8～192/);
    bad('audio-loop-samples', '120,4,0,48', /小节数.*0\.25～256/);
    bad('audio-loop-samples', '120,4,8,193', /采样率 kHz.*8～192/);
    bad('audio-tempo-ramp', '0,120,8', /起始 BPM.*1～400/);
    bad('audio-tempo-ramp', '100,401,8', /目标 BPM.*1～400/);
    bad('audio-tempo-ramp', '100,120,0', /持续拍数.*0\.25～10000/);
    bad('audio-varispeed', '-100,60', /变速百分比必须大于 -100/);
    bad('audio-varispeed', '401,60', /变速百分比不能超过 400/);
    bad('audio-varispeed', '5,0', /原时长.*0\.01～86400/);
    bad('audio-bit-oversample', '24,0', /过采样倍数.*1～1024/);
    bad('audio-bit-oversample', '24.5,2', /位深必须是整数/);
    bad('audio-adc-enob', '1,16', /SINAD.*1\.8～150/);
    bad('audio-adc-enob', '90,16.5', /标称位深必须是整数/);
    bad('audio-dbfs-dbu', '-121,22', /数字电平.*-120～12/);
    bad('audio-dbfs-dbu', '0,31', /0 dBFS 对应 dBu.*0～30/);
    bad('audio-fade-curve', '0,48', /淡变时长.*0\.1～600000/);
    bad('audio-fade-curve', '1000,0', /采样率 kHz.*8～192/);
    bad('audio-loudness-match', '-18,-14,-3,1', /峰值上限.*-12～0/);
    bad('audio-loudness-match', '-71,-14,-3,-1', /实测响度.*-70～0/);
    bad('audio-compressor', '-6,-18,0,0', /压缩比.*1～40/);
    bad('audio-compressor', '-6,-18,4,-1', /补偿增益.*0～40/);
    bad('audio-eq-q', '1000,2000', /带宽必须小于中心频率的 2 倍/);
    bad('audio-eq-q', '1000,0', /-3 dB 带宽必须大于 0/);
    bad('audio-pan-law', '101,0', /声像位置.*-100～100/);
    bad('audio-pan-law', '0,31', /输入电平.*-60～30/);
    bad('audio-mono-loss', '0,0,1.1', /相关系数.*-1～1/);
    bad('audio-mid-side', '31,0', /左声道电平.*-60～30/);
    bad('audio-mix-bus', '-18,0,0', /轨数.*1～512/);
    bad('audio-mix-bus', '-18,2.5,0', /轨数必须是整数/);
    bad('audio-mix-bus', '-18,4,1.1', /相关系数.*0～1/);
    bad('audio-gain-staging', '-50,81,0,22', /话放增益.*0～80/);
    bad('audio-gain-staging', '-50,40,-61,22', /通道推子.*-60～10/);
    bad('audio-mic-gain', '0,110,20', /话筒灵敏度.*0\.1～100/);
    bad('audio-mic-gain', '12,161,20', /声压级.*0～160/);
    bad('audio-mic-phase', '0,343', /话筒间距.*0\.01～100/);
    bad('audio-mic-phase', '1,299', /声速.*300～350/);
    bad('audio-line-cap', '0,100,10', /源阻抗.*1～20000/);
    bad('audio-line-cap', '600,100,0', /线长.*0\.1～500/);
    bad('audio-phantom', '24,20,0', /话筒端电压不大于 0 V/);
    bad('audio-phantom', '23,3,0', /供电电压.*24～52/);
    bad('audio-phantom', '48,21,0', /话筒电流.*0\.1～20/);
    bad('audio-headphone', '2,100,110', /耳机阻抗.*4～2000/);
    bad('audio-headphone', '300,141,110', /灵敏度.*50～140/);
    bad('audio-speaker-max', '98,0,4,20,12', /单只功率.*1～10000/);
    bad('audio-speaker-max', '98,500,0,20,12', /只数.*1～64/);
    bad('audio-amp-require', '105,0.1,98,4,3', /听音距离.*0\.5～200/);
    bad('audio-amp-require', '105,20,98,1,21', /功率余量.*0～20/);
    bad('audio-amp-headroom', '0,500,6', /功放额定功率.*1～50000/);
    bad('audio-speaker-parallel', '8,17,1000,2', /只数.*1～16/);
    bad('audio-amp-gain', '800,8,0', /输入灵敏度.*0\.1～10/);
    bad('audio-bridge-mono', '500,1', /每通道阻抗.*2～32/);
    bad('audio-crossover-lc', '2500,8,3', /阶数.*1～2/);
    bad('audio-crossover-lc', '2500,8,1.5', /阶数必须是整数/);
    bad('audio-cable-loss', '20,0,8,400', /截面积.*0\.1～100/);
    bad('audio-delay-align', '2,100,343,4', /采样率.*8～192/);
    bad('audio-speaker-sens', '92,0', /标称阻抗.*2～32/);
    bad('audio-51-downmix', '0,0,0,0,0,1', /下混系数.*-12～0/);
    bad('audio-51-layout', '2,30,89', /环绕角度.*90～150/);
    bad('audio-swing', '120,49,48', /摇摆比例.*50～75/);
    bad('audio-resample-ratio', '44.1,48,0', /音频时长.*0\.01～86400/);
    bad('audio-port-tune', '50,0,20', /倒相管直径.*1～30/);
    bad('audio-port-tune', '0,10,20', /箱体净容积.*1～1000/);
    bad('audio-xover-spacing', '2500,343,181', /允许相位差.*0～180/);
    bad('audio-coverage-count', '120,30,40', /单只覆盖角必须大于相邻重叠角/);
    bad('audio-coverage-count', '120,60,91', /相邻重叠角.*0～90/);

    if (failed) {
      console.error('audio.js 自测失败：' + failed + ' 项未通过，' + passed + ' 项通过');
      process.exitCode = 1;
    } else {
      console.log('audio.js 自测通过：' + passed + ' 项断言（40 个工具，全部示例、边界与中文报错）');
    }
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
