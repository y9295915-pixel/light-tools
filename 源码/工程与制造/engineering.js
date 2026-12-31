(function () {
  'use strict';

  const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const INT = /^[+-]?\d+$/;
  const TAU2 = 2 * Math.PI;
  const MB = 1048576;

  function fail(message) { throw new Error(message); }

  function fmt(value, message) {
    if (!Number.isFinite(value)) fail(message || '计算结果不是有限数字');
    if (Object.is(value, -0)) value = 0;
    if (Number.isInteger(value) && Math.abs(value) < 1e21) return String(value);
    const rounded = Number(value.toPrecision(12));
    return String(rounded === 0 ? 0 : rounded);
  }

  function tokens(input, label) {
    if (typeof input !== 'string') fail('请输入' + label);
    const text = input.trim();
    if (!text) fail('请输入' + label);
    const list = text.split(',').map(s => s.trim());
    list.forEach((s, i) => { if (!s) fail(label + '第 ' + (i + 1) + ' 项不能为空'); });
    return list;
  }

  function num(token, label) {
    if (!NUM.test(token)) fail(label + '不是有效数字：' + token);
    const value = Number(token);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function int(token, label) {
    if (!INT.test(token)) fail(label + '必须是整数：' + token);
    const value = Number(token);
    if (!Number.isSafeInteger(value)) fail(label + '超出安全整数范围');
    return value;
  }

  function exact(input, count, label) {
    const list = tokens(input, label);
    if (list.length !== count) fail(label + '需要 ' + count + ' 个数字，用英文逗号分隔');
    return list.map((t, i) => num(t, label + '第 ' + (i + 1) + ' 项'));
  }

  function list(input, label) {
    const items = tokens(input, label);
    if (items.length < 2) fail(label + '至少需要 2 个数字，用英文逗号分隔');
    return items.map((t, i) => num(t, label + '第 ' + (i + 1) + ' 项'));
  }

  function positive(value, label) {
    if (value <= 0) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function ohm(input) {
    const [v, r] = exact(input, 2, '电压和电阻');
    positive(r, '电阻');
    return '电流 I = ' + fmt(v / r, '电流超出可计算范围') + ' A';
  }

  function resistors(input) {
    const values = list(input, '电阻');
    let series = 0;
    let reciprocal = 0;
    values.forEach((r, i) => {
      positive(r, '电阻第 ' + (i + 1) + ' 项');
      series += r;
      reciprocal += 1 / r;
    });
    if (!Number.isFinite(series) || !Number.isFinite(reciprocal)) fail('电阻计算结果超出可计算范围');
    return '串联 R = ' + fmt(series, '串联电阻超出可计算范围') + ' Ω\n'
      + '并联 R = ' + fmt(1 / reciprocal, '并联电阻超出可计算范围') + ' Ω';
  }

  function capacitors(input) {
    const values = list(input, '电容');
    let parallel = 0;
    let reciprocal = 0;
    values.forEach((c, i) => {
      positive(c, '电容第 ' + (i + 1) + ' 项');
      parallel += c;
      reciprocal += 1 / c;
    });
    if (!Number.isFinite(parallel) || !Number.isFinite(reciprocal)) fail('电容计算结果超出可计算范围');
    return '串联 C = ' + fmt(1 / reciprocal, '串联电容超出可计算范围') + ' F\n'
      + '并联 C = ' + fmt(parallel, '并联电容超出可计算范围') + ' F';
  }

  function divider(input) {
    const [vin, r1, r2] = exact(input, 3, '输入电压、上电阻和下电阻');
    nonNegative(r1, '上电阻 R1');
    nonNegative(r2, '下电阻 R2');
    if (r1 + r2 === 0) fail('上电阻与下电阻不能同时为 0');
    return '输出电压 Vout = ' + fmt(vin * r2 / (r1 + r2), '输出电压超出可计算范围') + ' V';
  }

  function led(input) {
    const [vs, vf, ma] = exact(input, 3, '电源电压、LED 压降和电流');
    if (vs <= vf) fail('电源电压必须大于 LED 正向压降');
    positive(ma, '电流');
    return '限流电阻 R = ' + fmt((vs - vf) / (ma / 1000), '限流电阻超出可计算范围') + ' Ω';
  }

  function rcTau(input) {
    const [r, c] = exact(input, 2, '电阻和电容');
    positive(r, '电阻');
    positive(c, '电容');
    return '时间常数 τ = ' + fmt(r * c, '时间常数超出可计算范围') + ' s';
  }

  function rcCutoff(input) {
    const [r, c] = exact(input, 2, '电阻和电容');
    positive(r, '电阻');
    positive(c, '电容');
    const rc = r * c;
    if (!Number.isFinite(rc)) fail('RC 乘积超出可计算范围');
    return '截止频率 fc = ' + fmt(1 / (TAU2 * rc), '截止频率超出可计算范围') + ' Hz';
  }

  function rlTau(input) {
    const [l, r] = exact(input, 2, '电感和电阻');
    positive(l, '电感');
    positive(r, '电阻');
    return '时间常数 τ = ' + fmt(l / r, '时间常数超出可计算范围') + ' s';
  }

  function lcFreq(input) {
    const [l, c] = exact(input, 2, '电感和电容');
    positive(l, '电感');
    positive(c, '电容');
    const lc = l * c;
    if (!Number.isFinite(lc)) fail('LC 乘积超出可计算范围');
    return '谐振频率 f0 = ' + fmt(1 / (TAU2 * Math.sqrt(lc)), '谐振频率超出可计算范围') + ' Hz';
  }

  function capReactance(input) {
    const [c, f] = exact(input, 2, '电容和频率');
    positive(c, '电容');
    positive(f, '频率');
    const cf = c * f;
    if (!Number.isFinite(cf)) fail('电容与频率的乘积超出可计算范围');
    return '容抗 Xc = ' + fmt(1 / (TAU2 * cf), '容抗超出可计算范围') + ' Ω';
  }

  function indReactance(input) {
    const [l, f] = exact(input, 2, '电感和频率');
    positive(l, '电感');
    positive(f, '频率');
    return '感抗 XL = ' + fmt(TAU2 * f * l, '感抗超出可计算范围') + ' Ω';
  }

  function powerDb(input) {
    const [p, ref] = exact(input, 2, '功率和参考功率');
    positive(p, '功率');
    positive(ref, '参考功率');
    return '功率分贝 = ' + fmt(10 * Math.log10(p / ref), '分贝值超出可计算范围') + ' dB';
  }

  function voltageDb(input) {
    const [v, ref] = exact(input, 2, '电压和参考电压');
    positive(v, '电压');
    positive(ref, '参考电压');
    return '电压分贝 = ' + fmt(20 * Math.log10(v / ref), '分贝值超出可计算范围') + ' dB';
  }

  function pwm(input) {
    const [ton, period] = exact(input, 2, '高电平时间和周期');
    nonNegative(ton, '高电平时间');
    positive(period, '周期');
    if (ton > period) fail('高电平时间不能大于周期');
    return '占空比 = ' + fmt(ton / period * 100, '占空比超出可计算范围') + '%';
  }

  function adcStep(input) {
    const list = tokens(input, '参考电压和位数');
    if (list.length !== 2) fail('参考电压和位数需要 2 个数字，用英文逗号分隔');
    const vref = num(list[0], '参考电压');
    const bits = int(list[1], '位数');
    positive(vref, '参考电压');
    if (bits <= 0) fail('位数必须大于 0');
    const levels = Math.pow(2, bits);
    if (!Number.isFinite(levels)) fail('位数过大，超出可计算范围');
    const step = vref / levels;
    if (!(step > 0)) fail('量化步长过小，超出可计算范围');
    return '量化步长 = ' + fmt(step, '量化步长超出可计算范围') + ' V';
  }

  function sampleData(input) {
    const list = tokens(input, '采样率、时长、通道数和位深');
    if (list.length !== 4) fail('采样率、时长、通道数和位深需要 4 个数字，用英文逗号分隔');
    const fs = num(list[0], '采样率');
    const seconds = num(list[1], '时长');
    const channels = int(list[2], '通道数');
    const bits = int(list[3], '位深');
    positive(fs, '采样率');
    positive(seconds, '时长');
    if (channels <= 0) fail('通道数必须大于 0');
    if (bits <= 0) fail('位深必须大于 0');
    const samples = fs * seconds;
    if (!Number.isFinite(samples)) fail('采样点数超出可计算范围');
    if (!(samples > 0)) fail('采样点数过小，超出可计算范围');
    const bytes = samples * channels * bits / 8;
    if (!Number.isFinite(bytes)) fail('数据量超出可计算范围');
    if (!(bytes > 0)) fail('数据量过小，超出可计算范围');
    return '采样点数 = ' + fmt(samples, '采样点数超出可计算范围') + ' 点\n'
      + '数据量 = ' + fmt(bytes, '数据量超出可计算范围') + ' 字节（'
      + fmt(bytes / MB, '数据量超出可计算范围') + ' MiB）';
  }

  add('eng-ohm', 'eng', '欧姆定律', '输入电压 V、电阻 Ω，英文逗号分隔', '12,4', { '计算': ohm });
  add('eng-resistor', 'eng', '电阻串并联', '输入各电阻 Ω（至少 2 个），英文逗号分隔', '100,200', { '计算': resistors });
  add('eng-capacitor', 'eng', '电容串并联', '输入各电容 F（至少 2 个），英文逗号分隔', '1e-6,2e-6', { '计算': capacitors });
  add('eng-divider', 'eng', '分压器', '输入电压 V、上电阻 R1 Ω、下电阻 R2 Ω，英文逗号分隔', '12,10,20', { '计算': divider });
  add('eng-led', 'eng', 'LED限流电阻', '输入电源电压 V、LED 压降 V、目标电流 mA，英文逗号分隔', '5,2,20', { '计算': led });
  add('eng-rc-tau', 'eng', 'RC时间常数', '输入电阻 Ω、电容 F，英文逗号分隔', '1000,1e-6', { '计算': rcTau });
  add('eng-rc-cutoff', 'eng', 'RC截止频率', '输入电阻 Ω、电容 F，英文逗号分隔', '1000,1e-6', { '计算': rcCutoff });
  add('eng-rl-tau', 'eng', 'RL时间常数', '输入电感 H、电阻 Ω，英文逗号分隔', '0.1,10', { '计算': rlTau });
  add('eng-lc-freq', 'eng', 'LC谐振频率', '输入电感 H、电容 F，英文逗号分隔', '1e-3,1e-6', { '计算': lcFreq });
  add('eng-xc', 'eng', '容抗', '输入电容 F、频率 Hz，英文逗号分隔', '1e-6,1000', { '计算': capReactance });
  add('eng-xl', 'eng', '感抗', '输入电感 H、频率 Hz，英文逗号分隔', '1e-3,1000', { '计算': indReactance });
  add('eng-power-db', 'eng', '功率分贝', '输入功率、参考功率（同单位），英文逗号分隔', '100,1', { '计算': powerDb });
  add('eng-voltage-db', 'eng', '电压分贝', '输入电压、参考电压（同单位），英文逗号分隔', '10,1', { '计算': voltageDb });
  add('eng-pwm', 'eng', 'PWM占空比', '输入高电平时间、周期（同单位），英文逗号分隔', '25,100', { '计算': pwm });
  add('eng-adc-step', 'eng', 'ADC量化步长', '输入参考电压 V、位数 bit，英文逗号分隔', '3.3,12', { '计算': adcStep });
  add('eng-samples', 'eng', '采样数据量', '输入采样率 Hz、时长 s、通道数、位深 bit，英文逗号分隔', '48000,10,2,16', { '计算': sampleData });
})();
