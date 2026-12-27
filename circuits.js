/* circuits.js — 理想低压模拟电路、运放与滤波器分析（40 项，cat=eng，id=circuits-*）
 * 经典脚本 IIFE。浏览器中通过全局 add(id, cat, 名称, 参数说明, 示例, 动作表) 注册；
 * Node 直接运行时收集到本地并执行自测：node circuits.js
 * 约定：运放均为理想运放，输出须落在 ±15 V 理想低压线性范围内；电阻 kΩ/Ω、电容 µF/nF 等单位以每项说明为准。
 * 所有计算仅作电路教学与设计估算，不含安全建议。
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

  /* ---------- 校验与格式化 ---------- */

  const PI = Math.PI;
  const KB = 1.380649e-23; // 玻尔兹曼常数 J/K
  const VT = 0.02585;      // 室温热电压 V（约 300 K）

  function fail(message) {
    throw new Error(message);
  }

  const NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function range(label, unit, min, max) {
    return { label: label, unit: unit, min: min, max: max };
  }
  function pos(label, unit, max) {
    return { label: label, unit: unit, min: 0, max: max, exclusiveMin: true };
  }
  function intg(label, unit, min, max) {
    return { label: label, unit: unit, min: min, max: max, int: true };
  }
  function nonneg(label, unit, max) {
    return { label: label, unit: unit, min: 0, max: max };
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
      if (spec.exclusiveMin) {
        if (!(value > spec.min)) fail(spec.label + '必须大于 ' + spec.min + unit);
      } else if (spec.min !== undefined && value < spec.min) {
        fail(spec.label + '不能小于 ' + spec.min + unit);
      }
      if (spec.exclusiveMax) {
        if (!(value < spec.max)) fail(spec.label + '必须小于 ' + spec.max + unit);
      } else if (spec.max !== undefined && value > spec.max) {
        fail(spec.label + '不能大于 ' + spec.max + unit);
      }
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

  function lowVoltage(value, label) {
    if (!(Math.abs(value) <= 15 + 1e-9)) fail(label + ' ' + fmt(value) + ' V 超出理想低压线性范围 ±15 V');
    return value;
  }

  function positiveFinite(value, label) {
    if (!(value > 0) || !Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  /* ---------- 1. 运放线性放大器与运算电路 ---------- */

  add('circuits-inv-amp', 'eng', '反相比例放大器',
    '理想运放反相比例放大器：Vin 输入电压 V，Rin 输入电阻 kΩ，Rf 反馈电阻 kΩ；Av=-Rf/Rin（V/V），Vout=Av·Vin（V），要求 |Vout|≤15 V。',
    '1,10,47', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 Vin', 'V', -15, 15), range('输入电阻 Rin', 'kΩ', 0.001, 100000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000)]);
        const av = -a[2] / a[1];
        const vout = av * a[0];
        lowVoltage(vout, '输出电压 Vout');
        return '电压增益 ' + out(av, 'V/V') + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-noninv-amp', 'eng', '同相比例放大器',
    '理想运放同相比例放大器：Vin 输入电压 V，Rg 反相端接地电阻 kΩ，Rf 反馈电阻 kΩ；Av=1+Rf/Rg（V/V），Vout=Av·Vin（V），要求 |Vout|≤15 V。',
    '0.5,10,47', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 Vin', 'V', -15, 15), range('接地电阻 Rg', 'kΩ', 0.001, 100000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000)]);
        const av = 1 + a[2] / a[1];
        const vout = av * a[0];
        lowVoltage(vout, '输出电压 Vout');
        return '电压增益 ' + out(av, 'V/V') + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-diff-amp', 'eng', '差分放大器（减法器）',
    '理想运放四电阻差分放大器（电阻比严格匹配）：V1 反相输入端电压 V，V2 同相输入端电压 V，Rin 输入电阻 kΩ，Rf 反馈电阻 kΩ；Vout=(Rf/Rin)(V2-V1)（V），要求 |Vout|≤15 V。',
    '1,2,10,20', {
      '计算': function (s) {
        const a = parse(s, [range('反相输入电压 V1', 'V', -15, 15), range('同相输入电压 V2', 'V', -15, 15), range('输入电阻 Rin', 'kΩ', 0.001, 100000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000)]);
        const gain = a[3] / a[2];
        const vout = gain * (a[1] - a[0]);
        lowVoltage(vout, '输出电压 Vout');
        return '差模增益 ' + out(gain, 'V/V') + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-inv-sum', 'eng', '反相求和放大器',
    '理想运放两路反相求和放大器：V1、V2 两路输入电压 V，R1、R2 对应输入电阻 kΩ，Rf 反馈电阻 kΩ；Vout=-Rf·(V1/R1+V2/R2)（V），要求 |Vout|≤15 V。',
    '0.5,1,10,10,20', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 V1', 'V', -15, 15), range('输入电压 V2', 'V', -15, 15), range('输入电阻 R1', 'kΩ', 0.001, 100000), range('输入电阻 R2', 'kΩ', 0.001, 100000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000)]);
        const k1 = -a[4] / a[2];
        const k2 = -a[4] / a[3];
        const vout = k1 * a[0] + k2 * a[1];
        lowVoltage(vout, '输出电压 Vout');
        return '加权系数 ' + fmt(k1) + '、' + fmt(k2) + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-inamp', 'eng', '三运放仪表放大器',
    '三运放仪表放大器（输入缓冲级对称电阻 R，后级单位增益差动）：V1、V2 输入电压 V，R 缓冲级反馈电阻 kΩ，Rg 增益设置电阻 kΩ；G=1+2R/Rg（V/V），Vout=G(V2-V1)（V），要求 |Vout|≤15 V。',
    '1,2,10,20', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 V1', 'V', -15, 15), range('输入电压 V2', 'V', -15, 15), range('反馈电阻 R', 'kΩ', 0.001, 100000), range('增益电阻 Rg', 'kΩ', 0.001, 100000)]);
        const gain = 1 + 2 * a[2] / a[3];
        const vout = gain * (a[1] - a[0]);
        lowVoltage(vout, '输出电压 Vout');
        return '增益 ' + out(gain, 'V/V') + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-integrator-step', 'eng', '反相积分器（阶跃）',
    '理想反相积分器输入电压阶跃：Vin 阶跃电压 V，R 输入电阻 kΩ，C 反馈电容 µF，t 积分时间 ms；变化率=-Vin/(RC)（V/s），ΔVout=-Vin·t/(RC)（V），初始输出 0 V 且 |ΔVout|≤15 V。',
    '1,10,1,5', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 Vin', 'V', -15, 15), range('电阻 R', 'kΩ', 0.001, 100000), range('电容 C', 'µF', 0.000001, 1000000), range('时间 t', 'ms', 0.000001, 1000000)]);
        const rc = positiveFinite(a[1] * a[2], 'RC 乘积');
        const slope = -a[0] * 1000 / rc;
        const delta = -a[0] * a[3] / rc;
        lowVoltage(delta, '积分输出电压变化量');
        if (!Number.isFinite(slope)) fail('积分变化率超出可计算范围');
        return '变化率 ' + out(slope, 'V/s') + '，ΔVout ' + out(delta, 'V') + '（初始输出 0 V）';
      }
    });

  add('circuits-differentiator-ramp', 'eng', '反相微分器（斜坡）',
    '理想反相微分器输入线性斜坡：slope 输入电压斜率 V/ms，R 反馈电阻 kΩ，C 输入电容 µF；Vout=-R·C·slope（V），比例系数单位 ms，要求 |Vout|≤15 V。',
    '0.2,10,1', {
      '计算': function (s) {
        const a = parse(s, [range('输入斜率 slope', 'V/ms', -1000, 1000), range('反馈电阻 R', 'kΩ', 0.001, 100000), range('输入电容 C', 'µF', 0.000001, 1000000)]);
        const k = -positiveFinite(a[1] * a[2], 'RC 乘积');
        const vout = k * a[0];
        lowVoltage(vout, '输出电压 Vout');
        return '比例系数 ' + out(k, 'ms') + '，输出电压 ' + out(vout, 'V');
      }
    });

  add('circuits-gbw-limit', 'eng', '运放增益带宽积',
    '运放增益带宽积限制闭环带宽：GBW 增益带宽积 MHz，Acl 闭环噪声增益 V/V（≥1，无量纲）；f-3dB=GBW/Acl（MHz，kHz 为其千倍）。',
    '10,20', {
      '计算': function (s) {
        const a = parse(s, [range('增益带宽积 GBW', 'MHz', 0.000001, 10000), range('闭环增益 Acl', 'V/V', 1, 1000000)]);
        const bw = a[0] / a[1];
        return '闭环 -3 dB 带宽 ' + out(bw, 'MHz') + '（' + out(bw * 1000, 'kHz') + '）';
      }
    });

  add('circuits-slew-fpbw', 'eng', '运放全功率带宽',
    '压摆率限制的全功率带宽：SR 压摆率 V/µs，Vpk 输出正弦峰值电压 V（>0）；fFP=SR/(2π·Vpk)（Hz，结果换算 kHz），忽略上升沿非线性。',
    '2,5', {
      '计算': function (s) {
        const a = parse(s, [range('压摆率 SR', 'V/µs', 0.000001, 10000), range('峰值电压 Vpk', 'V', 0.001, 15)]);
        const fkhz = a[0] * 1000 / (2 * PI * a[1]);
        return '全功率带宽 ' + out(fkhz, 'kHz');
      }
    });

  add('circuits-thermal-noise', 'eng', '电阻热噪声有效值',
    '电阻热噪声（Nyquist 公式）：R 电阻 Ω，T 热力学温度 K，B 噪声带宽 kHz；噪声密度 en=√(4kTR)（nV/√Hz），积分噪声 Vn=√(4kTRB)（µV），k=1.380649×10^-23 J/K。',
    '10000,300,10000', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'Ω', 0.001, 1000000000), range('温度 T', 'K', 1, 1000), range('带宽 B', 'kHz', 0.000001, 1000000000)]);
        const density = Math.sqrt(4 * KB * a[1] * a[0]);
        const vn = Math.sqrt(4 * KB * a[1] * a[0] * a[2] * 1000);
        if (!(density > 0) || !Number.isFinite(density) || !(vn > 0) || !Number.isFinite(vn)) fail('热噪声结果超出可计算范围');
        return '噪声密度 ' + out(density * 1e9, 'nV/√Hz') + '，积分噪声 ' + out(vn * 1e6, 'µV');
      }
    });

  add('circuits-schmitt', 'eng', '反相施密特触发器阈值',
    '反相施密特触发器（反相输入信号，同相端正反馈）：Vref 参考电压 V，R1 输出至同相端反馈电阻 kΩ，R2 参考电压至同相端电阻 kΩ，VOH 高电平 V，VOL 低电平 V（VOH>VOL）；上限阈值=(VOH·R2+Vref·R1)/(R1+R2)，下限阈值=(VOL·R2+Vref·R1)/(R1+R2)，回差=(VOH-VOL)R2/(R1+R2)（均 V）。',
    '2.5,10,10,5,0', {
      '计算': function (s) {
        const a = parse(s, [range('参考电压 Vref', 'V', 0, 15), range('反馈电阻 R1', 'kΩ', 0.001, 100000), range('参考电阻 R2', 'kΩ', 0.001, 100000), range('高电平 VOH', 'V', 0, 15), range('低电平 VOL', 'V', 0, 15)]);
        if (!(a[3] > a[4])) fail('高电平 VOH 必须大于低电平 VOL');
        const sum = a[1] + a[2];
        const vut = (a[3] * a[2] + a[0] * a[1]) / sum;
        const vlt = (a[4] * a[2] + a[0] * a[1]) / sum;
        const hyst = (a[3] - a[4]) * a[2] / sum;
        return '上限阈值 ' + out(vut, 'V') + '，下限阈值 ' + out(vlt, 'V') + '，回差 ' + out(hyst, 'V');
      }
    });

  add('circuits-wien', 'eng', '文氏电桥振荡器',
    '等元件文氏电桥正弦振荡器：R 选频电阻 kΩ，C 选频电容 nF（两节 R、C 相等）；f0=1/(2πRC)（Hz，结果换算 kHz），同相放大器最小起振增益 3 V/V（无量纲）。',
    '10,10', {
      '计算': function (s) {
        const a = parse(s, [range('选频电阻 R', 'kΩ', 0.001, 100000), range('选频电容 C', 'nF', 0.000001, 1000000)]);
        const f0 = positiveFinite(1e6 / (2 * PI * a[0] * a[1]), '振荡频率');
        return '振荡频率 ' + out(f0 / 1000, 'kHz') + '，最小同相增益 3 V/V';
      }
    });

  /* ---------- 2. 整流、稳压与分立器件电路 ---------- */

  add('circuits-half-wave', 'eng', '半波整流输出',
    '理想二极管半波整流（正弦输入、无管压降）：Vpk 输入峰值电压 V（0<Vpk≤15 V）；Vavg=Vpk/π（V），Vrms=Vpk/2（V），纹波因数 √((π/2)²-1)（无量纲）。',
    '10', {
      '计算': function (s) {
        const a = parse(s, [range('峰值电压 Vpk', 'V', 0.001, 15)]);
        const vavg = a[0] / PI;
        const vrms = a[0] / 2;
        const ripple = Math.sqrt((PI / 2) * (PI / 2) - 1);
        return '平均值 ' + out(vavg, 'V') + '，有效值 ' + out(vrms, 'V') + '，纹波因数 ' + fmt(ripple);
      }
    });

  add('circuits-bridge-rectifier', 'eng', '全波桥式整流输出',
    '理想二极管桥式全波整流（正弦输入、无管压降）：Vpk 输入峰值电压 V（0<Vpk≤15 V）；Vavg=2Vpk/π（V），Vrms=Vpk/√2（V），纹波因数 √((π/(2√2))²-1)（无量纲）。',
    '10', {
      '计算': function (s) {
        const a = parse(s, [range('峰值电压 Vpk', 'V', 0.001, 15)]);
        const vavg = 2 * a[0] / PI;
        const vrms = a[0] / Math.SQRT2;
        const ripple = Math.sqrt((PI / (2 * Math.SQRT2)) * (PI / (2 * Math.SQRT2)) - 1);
        return '平均值 ' + out(vavg, 'V') + '，有效值 ' + out(vrms, 'V') + '，纹波因数 ' + fmt(ripple);
      }
    });

  add('circuits-ripple', 'eng', '全波整流电容滤波纹波',
    '全波整流电容滤波纹波估算：Iload 负载电流 mA，f 交流频率 Hz，C 滤波电容 µF；Vr(pp)=Iload/(2fC)（V），假设纹波小、恒定电流放电，结果纹波频率为 2f。',
    '100,50,1000', {
      '计算': function (s) {
        const a = parse(s, [range('负载电流 Iload', 'mA', 0.001, 5000), range('交流频率 f', 'Hz', 0.001, 1000), range('滤波电容 C', 'µF', 0.000001, 10000000)]);
        const vr = positiveFinite(1000 * a[0] / (2 * a[1] * a[2]), '纹波电压');
        return '纹波峰峰值 ' + out(vr, 'V') + '（纹波频率 ' + out(2 * a[1], 'Hz') + '）';
      }
    });

  add('circuits-zener-op', 'eng', '齐纳二极管稳压工作点',
    '理想齐纳二极管反偏稳压工作点：Vin 输入电压 V（>Vz），Vz 稳压值 V，R 限流电阻 Ω，RL 负载电阻 Ω；IR=(Vin-Vz)/R，IL=Vz/RL，Iz=IR-IL（均 mA），Pz=Vz·Iz（mW），要求 Iz≥0（处于稳压区）。',
    '12,5.1,470,1000', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 Vin', 'V', 0.001, 15), range('稳压值 Vz', 'V', 0.001, 15), range('限流电阻 R', 'Ω', 0.001, 1000000), range('负载电阻 RL', 'Ω', 0.001, 10000000)]);
        if (!(a[0] > a[1])) fail('输入电压 Vin 必须大于稳压值 Vz');
        const ir = (a[0] - a[1]) / a[2];
        const il = a[1] / a[3];
        let iz = ir - il;
        if (iz < 0) {
          if (iz > -1e-12) iz = 0;
          else fail('稳压管电流为负（Iz=' + fmt(iz * 1000) + ' mA），电路未进入稳压区（要求 IR≥IL）');
        }
        const pz = a[1] * iz * 1000;
        return 'IR=' + out(ir * 1000, 'mA') + '，IL=' + out(il * 1000, 'mA') + '，Iz=' + out(iz * 1000, 'mA') + '，Pz=' + out(pz, 'mW');
      }
    });

  add('circuits-bjt-bias', 'eng', 'BJT 分压偏置工作点',
    'NPN 双极晶体管分压偏置（正向放大区，忽略 Early 效应）：Vcc 电源电压 V，R1 上偏置电阻 kΩ，R2 下偏置电阻 kΩ，Rc 集电极电阻 kΩ，Re 发射极电阻 kΩ，β 电流放大倍数（无量纲整数），Vbe 基极-发射极电压 V；输出 Ib（µA）、Ic、Ie（mA）、Vce（V），要求 Vce≥0.2 V。',
    '12,47,10,2.2,0.47,150,0.7', {
      '计算': function (s) {
        const a = parse(s, [range('电源电压 Vcc', 'V', 0.001, 15), range('上偏置电阻 R1', 'kΩ', 0.001, 100000), range('下偏置电阻 R2', 'kΩ', 0.001, 100000), range('集电极电阻 Rc', 'kΩ', 0.001, 100000), range('发射极电阻 Re', 'kΩ', 0.001, 100000), intg('电流放大倍数 β', '', 2, 2000), range('基极压降 Vbe', 'V', 0.3, 1.2)]);
        const vth = a[0] * a[2] / (a[1] + a[2]);
        if (!(vth > a[6])) fail('分压偏置电压 Vth=' + fmt(vth) + ' V 不高于 Vbe=' + fmt(a[6]) + ' V，基极电流为零或负');
        const rb = a[1] * a[2] / (a[1] + a[2]);
        const denom = rb + (a[5] + 1) * a[4];
        const ib = (vth - a[6]) / denom;
        const ic = a[5] * ib;
        const ie = (a[5] + 1) * ib;
        const vce = a[0] - ic * a[3] - ie * a[4];
        if (vce < 0.2) fail('集射电压 Vce=' + fmt(vce) + ' V 低于 0.2 V，晶体管进入饱和区，放大区公式不适用');
        return 'Ib=' + out(ib * 1000, 'µA') + '，Ic=' + out(ic, 'mA') + '，Ie=' + out(ie, 'mA') + '，Vce=' + out(vce, 'V');
      }
    });

  add('circuits-bjt-ce-amp', 'eng', 'BJT 共射放大器增益与输入电阻',
    'BJT 共射小信号放大器（混合 π 模型，发射极电阻未旁路，忽略 ro）：β 电流放大倍数（无量纲整数），Ic 静态集电极电流 mA，Rc 集电极电阻 kΩ，RL 负载电阻 kΩ，Re 发射极电阻 kΩ；VT=25.85 mV，rπ=βVT/Ic，Av=-β(Rc∥RL)/(rπ+(β+1)Re)（V/V），Rin=rπ+(β+1)Re（kΩ）。',
    '150,2.66,2.2,10,0.47', {
      '计算': function (s) {
        const a = parse(s, [intg('电流放大倍数 β', '', 2, 2000), range('集电极电流 Ic', 'mA', 0.001, 100), range('集电极电阻 Rc', 'kΩ', 0.001, 100000), range('负载电阻 RL', 'kΩ', 0.001, 100000), range('发射极电阻 Re', 'kΩ', 0.001, 100000)]);
        const rpi = a[0] * VT / a[1];
        const denom = rpi + (a[0] + 1) * a[4];
        const rcEff = a[2] * a[3] / (a[2] + a[3]);
        const av = -a[0] * rcEff / denom;
        if (!Number.isFinite(av)) fail('电压增益超出可计算范围');
        const db = 20 * Math.log10(Math.abs(av));
        return '电压增益 ' + out(av, 'V/V') + '（' + out(db, 'dB') + '），输入电阻 ' + out(denom, 'kΩ');
      }
    });

  add('circuits-mos-cs-amp', 'eng', 'MOSFET 共源放大器增益',
    'MOSFET 共源小信号放大器（平方律饱和区，忽略沟道长度调制）：ID 静态漏极电流 mA，Vov 过驱动电压 V（Vgs-Vth>0），RD 漏极电阻 kΩ，RL 负载电阻 kΩ；gm=2ID/Vov（mS），Av=-gm(RD∥RL)（V/V）。',
    '1,0.5,10,10', {
      '计算': function (s) {
        const a = parse(s, [range('漏极电流 ID', 'mA', 0.001, 1000), range('过驱动电压 Vov', 'V', 0.001, 10), range('漏极电阻 RD', 'kΩ', 0.001, 100000), range('负载电阻 RL', 'kΩ', 0.001, 100000)]);
        const gm = 2 * a[0] / a[1];
        const rdEff = a[2] * a[3] / (a[2] + a[3]);
        const av = -gm * rdEff;
        if (!Number.isFinite(av)) fail('电压增益超出可计算范围');
        return '跨导 ' + out(gm, 'mS') + '，电压增益 ' + out(av, 'V/V') + '（' + out(20 * Math.log10(Math.abs(av)), 'dB') + '）';
      }
    });

  add('circuits-current-mirror', 'eng', 'MOS 电流镜输出电流',
    'MOS 电流镜（考虑沟道长度调制，忽略阈值失配）：Iref 参考电流 mA，ratio 输出/参考管宽长比 W2/W1（无量纲），Vds1、Vds2 两管漏源电压 V，λ 沟道长度调制系数 1/V；Iout=Iref·ratio·(1+λVds2)/(1+λVds1)（mA），并给出相对理想比例电流的偏差 %。',
    '1,2,0.8,1.2,0.1', {
      '计算': function (s) {
        const a = parse(s, [range('参考电流 Iref', 'mA', 0.001, 1000), range('宽长比 ratio', '', 0.001, 100), range('参考管 Vds1', 'V', 0, 15), range('输出管 Vds2', 'V', 0, 15), range('调制系数 λ', '1/V', 0, 10)]);
        const f1 = 1 + a[4] * a[2];
        const f2 = 1 + a[4] * a[3];
        const ideal = a[0] * a[1];
        const iout = ideal * f2 / f1;
        const dev = (f2 / f1 - 1) * 100;
        return '输出电流 ' + out(iout, 'mA') + '，相对理想比例电流 ' + out(ideal, 'mA') + ' 的偏差 ' + out(dev, '%');
      }
    });

  add('circuits-mos-diffpair', 'eng', 'MOS 差分对漏极电流分配',
    'MOS 差分对大信号电流分配（平方律饱和区，忽略沟道长度调制）：ISS 尾电流 mA，Vov 过驱动电压 V，Vid 差模输入电压 V；gm=ISS/Vov（mS），ΔId=ISS·(Vid/Vov)·√(1-(Vid/(2Vov))²)（mA），Id1=(ISS+ΔId)/2，Id2=(ISS-ΔId)/2（mA），要求 |Vid|≤√2·Vov。',
    '2,0.4,0.2', {
      '计算': function (s) {
        const a = parse(s, [range('尾电流 ISS', 'mA', 0.001, 1000), range('过驱动电压 Vov', 'V', 0.001, 10), range('差模电压 Vid', 'V', -20, 20)]);
        const limit = Math.SQRT2 * a[1];
        if (Math.abs(a[2]) > limit + 1e-12) fail('差模输入电压超出有效范围：|Vid| 必须不大于 √2·Vov=' + fmt(limit) + ' V');
        const bound = 1 / Math.SQRT2;
        const ratio = Math.max(-bound, Math.min(bound, a[2] / (2 * a[1])));
        const root = Math.sqrt(Math.max(0, 1 - ratio * ratio));
        let delta = a[0] * (a[2] / a[1]) * root;
        delta = Math.max(-a[0], Math.min(a[0], delta));
        const id1 = (a[0] + delta) / 2;
        const id2 = (a[0] - delta) / 2;
        const gm = a[0] / a[1];
        return 'Id1=' + out(id1, 'mA') + '，Id2=' + out(id2, 'mA') + '，差值 ' + out(delta, 'mA') + '，跨导 ' + out(gm, 'mS');
      }
    });

  add('circuits-cmrr', 'eng', '放大器共模抑制比',
    '放大器共模抑制比：Adm 差模增益 V/V（>0），Acm 共模增益 V/V（非零）；CMRR=|Adm/Acm|（无量纲线性比），CMRR_dB=20·log10(|Adm/Acm|)（dB）。',
    '1000,0.1', {
      '计算': function (s) {
        const a = parse(s, [range('差模增益 Adm', 'V/V', 0.000001, 1000000000), range('共模增益 Acm', 'V/V', -1000000, 1000000)]);
        if (a[1] === 0) fail('共模增益 Acm 不能为 0（此时 CMRR 为无穷大，无法得到有限 dB 值）');
        const ratio = a[0] / Math.abs(a[1]);
        const db = 20 * Math.log10(ratio);
        if (!Number.isFinite(ratio) || !Number.isFinite(db)) fail('共模抑制比超出可计算范围');
        return '共模抑制比 ' + out(db, 'dB') + '（线性比 ' + fmt(ratio) + '）';
      }
    });

  add('circuits-class-b', 'eng', '乙类推挽输出功率与效率',
    '理想乙类互补推挽功放（双电源 ±Vcc，正弦输出）：Vcc 单侧电源电压 V，Vpk 输出正弦峰值电压 V（Vpk≤Vcc），RL 负载电阻 Ω；Pout=Vpk²/(2RL)（W），Pdc=2Vcc·Vpk/(πRL)（W），效率 η=πVpk/(4Vcc)×100%，管耗=Pdc-Pout（W）。',
    '12,8,8', {
      '计算': function (s) {
        const a = parse(s, [range('电源电压 Vcc', 'V', 0.001, 15), range('输出峰值 Vpk', 'V', 0.001, 15), range('负载电阻 RL', 'Ω', 0.001, 100000)]);
        if (a[1] > a[0]) fail('输出峰值 Vpk 不能大于电源电压 Vcc');
        const pout = a[1] * a[1] / (2 * a[2]);
        const pdc = 2 * a[0] * a[1] / (PI * a[2]);
        const eta = pout / pdc * 100;
        const pdiss = pdc - pout;
        return '输出功率 ' + out(pout, 'W') + '，直流电源功率 ' + out(pdc, 'W') + '，效率 ' + out(eta, '%') + '，管耗 ' + out(pdiss, 'W');
      }
    });

  add('circuits-tia', 'eng', '运放跨阻放大器',
    '理想运放跨阻放大器（反相输入，反馈 Rf∥Cf）：Iin 输入电流 µA（流入反相端为正，可带符号），Rf 反馈电阻 kΩ，Cf 反馈电容 pF；Vout=-Iin·Rf（V），-3 dB 带宽=1/(2πRfCf)（Hz，结果 MHz），要求 |Vout|≤15 V。',
    '10,100,1', {
      '计算': function (s) {
        const a = parse(s, [range('输入电流 Iin', 'µA', -1000, 1000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000), range('反馈电容 Cf', 'pF', 0.000001, 1000000)]);
        const vout = -a[0] * a[1] / 1000;
        lowVoltage(vout, '跨阻输出电压 Vout');
        const fbw = positiveFinite(1000 / (2 * PI * a[1] * a[2]), '跨阻带宽');
        return '输出电压 ' + out(vout, 'V') + '，跨阻带宽 ' + out(fbw, 'MHz');
      }
    });

  /* ---------- 3. 无源 RC/RLC 与有源滤波器 ---------- */

  add('circuits-rc-lpf', 'eng', '一阶 RC 低通频率响应',
    '一阶无源 RC 低通滤波器：R 电阻 kΩ，C 电容 µF，f 测试频率 Hz；fc=1/(2πRC)（Hz），H=1/√(1+(f/fc)²)（V/V），增益=20log10(H)（dB），相移=-atan(f/fc)（°）。',
    '1,1,1000', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'kΩ', 0.001, 1000000), range('电容 C', 'µF', 0.000001, 1000000), range('频率 f', 'Hz', 0.001, 1000000000)]);
        const fc = positiveFinite(1000 / (2 * PI * a[0] * a[1]), '截止频率');
        const x = positiveFinite(a[2] / fc, '归一化频率');
        const mag = 1 / Math.sqrt(1 + x * x);
        const db = -10 * Math.log10(1 + x * x);
        const phase = -Math.atan(x) * 180 / PI;
        return '截止频率 ' + out(fc, 'Hz') + '，幅值增益 ' + out(mag, 'V/V') + '（' + out(db, 'dB') + '），相移 ' + out(phase, '°');
      }
    });

  add('circuits-rc-hpf', 'eng', '一阶 RC 高通频率响应',
    '一阶无源 RC 高通滤波器：R 电阻 kΩ，C 电容 µF，f 测试频率 Hz；fc=1/(2πRC)（Hz），H=(f/fc)/√(1+(f/fc)²)（V/V），增益=20log10(H)（dB），相移=90°-atan(f/fc)（°）。',
    '1,1,1000', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'kΩ', 0.001, 1000000), range('电容 C', 'µF', 0.000001, 1000000), range('频率 f', 'Hz', 0.001, 1000000000)]);
        const fc = positiveFinite(1000 / (2 * PI * a[0] * a[1]), '截止频率');
        const x = positiveFinite(a[2] / fc, '归一化频率');
        const mag = x / Math.sqrt(1 + x * x);
        const db = 20 * Math.log10(mag);
        const phase = (PI / 2 - Math.atan(x)) * 180 / PI;
        return '截止频率 ' + out(fc, 'Hz') + '，幅值增益 ' + out(mag, 'V/V') + '（' + out(db, 'dB') + '），相移 ' + out(phase, '°');
      }
    });

  add('circuits-rc-charge-time', 'eng', 'RC 充电达到目标电压时间',
    'RC 串联充电（电容初始电压 0 V，理想直流源）：Vin 输入电压 V（>0），Vtarget 目标电容电压 V（0<Vtarget<Vin），R 电阻 kΩ，C 电容 µF；t=-RC·ln(1-Vtarget/Vin)（ms，τ=RC 为 ms）。',
    '5,4,10,10', {
      '计算': function (s) {
        const a = parse(s, [range('输入电压 Vin', 'V', 0.001, 15), range('目标电压 Vtarget', 'V', 0.001, 15), range('电阻 R', 'kΩ', 0.001, 1000000), range('电容 C', 'µF', 0.000001, 1000000)]);
        if (!(a[1] < a[0])) fail('目标电压 Vtarget 必须小于输入电压 Vin（否则充电时间为无穷大）');
        const rc = positiveFinite(a[2] * a[3], 'RC 时间常数');
        const t = -rc * Math.log(1 - a[1] / a[0]);
        return 'RC 时间常数 ' + out(rc, 'ms') + '，充电至 ' + fmt(a[1]) + ' V 需要 ' + out(t, 'ms');
      }
    });

  add('circuits-rlc-series', 'eng', '串联 RLC 谐振特性',
    '串联 RLC 谐振：R 电阻 Ω，L 电感 mH，C 电容 µF；f0=1/(2π√(LC))（Hz），特性阻抗 Z0=√(L/C)（Ω），品质因数 Q=Z0/R（无量纲），带宽 BW=f0/Q=R/(2πL)（Hz）。',
    '10,10,1', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'Ω', 0.001, 1000000), range('电感 L', 'mH', 0.000001, 1000000), range('电容 C', 'µF', 0.000001, 1000000)]);
        const lc = positiveFinite(a[1] * a[2] * 1e-9, 'LC 乘积');
        const f0 = positiveFinite(1 / (2 * PI * Math.sqrt(lc)), '谐振频率');
        const z0 = positiveFinite(Math.sqrt((a[1] * 1e-3) / (a[2] * 1e-6)), '特性阻抗');
        const q = positiveFinite(z0 / a[0], '品质因数');
        const bw = positiveFinite(f0 / q, '带宽');
        return '谐振频率 ' + out(f0, 'Hz') + '，特性阻抗 ' + out(z0, 'Ω') + '，品质因数 ' + fmt(q) + '，带宽 ' + out(bw, 'Hz');
      }
    });

  add('circuits-rlc-parallel', 'eng', '并联 RLC 谐振特性',
    '并联 RLC 谐振（理想电阻 R 与 L、C 并联）：R 并联电阻 Ω，L 电感 mH，C 电容 µF；f0=1/(2π√(LC))（Hz），特性阻抗 Z0=√(L/C)（Ω），Q=R/Z0（无量纲），带宽 BW=f0/Q（Hz）。',
    '10000,10,1', {
      '计算': function (s) {
        const a = parse(s, [range('并联电阻 R', 'Ω', 0.001, 1000000000), range('电感 L', 'mH', 0.000001, 1000000), range('电容 C', 'µF', 0.000001, 1000000)]);
        const lc = positiveFinite(a[1] * a[2] * 1e-9, 'LC 乘积');
        const f0 = positiveFinite(1 / (2 * PI * Math.sqrt(lc)), '谐振频率');
        const z0 = positiveFinite(Math.sqrt((a[1] * 1e-3) / (a[2] * 1e-6)), '特性阻抗');
        const q = positiveFinite(a[0] / z0, '品质因数');
        const bw = positiveFinite(f0 / q, '带宽');
        return '谐振频率 ' + out(f0, 'Hz') + '，特性阻抗 ' + out(z0, 'Ω') + '，品质因数 ' + fmt(q) + '，带宽 ' + out(bw, 'Hz');
      }
    });

  add('circuits-rlc-lpf', 'eng', '串联 RLC 低通频率响应',
    '串联 RLC 二阶低通（输出取自电容两端）：R 电阻 Ω，L 电感 mH，C 电容 µF，f 测试频率 Hz；f0=1/(2π√(LC))，Q=√(L/C)/R，H(jf)=1/[(1-(f/f0)²)+j(f/f0)/Q]；输出 f0（Hz）、Q（无量纲）、幅值（V/V）、增益（dB）、相移（°）。',
    '10,10,1,1000', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'Ω', 0.001, 1000000), range('电感 L', 'mH', 0.000001, 1000000), range('电容 C', 'µF', 0.000001, 1000000), range('频率 f', 'Hz', 0.001, 1000000000)]);
        const lc = positiveFinite(a[1] * a[2] * 1e-9, 'LC 乘积');
        const f0 = positiveFinite(1 / (2 * PI * Math.sqrt(lc)), '谐振频率');
        const z0 = positiveFinite(Math.sqrt((a[1] * 1e-3) / (a[2] * 1e-6)), '特性阻抗');
        const q = positiveFinite(z0 / a[0], '品质因数');
        const x = positiveFinite(a[3] / f0, '归一化频率');
        const re = 1 - x * x;
        const im = x / q;
        const den = Math.hypot(re, im);
        if (!(den > 0) || !Number.isFinite(den)) fail('频率响应分母超出可计算范围');
        const mag = 1 / den;
        const db = 20 * Math.log10(mag);
        const phase = -Math.atan2(im, re) * 180 / PI;
        return '谐振频率 ' + out(f0, 'Hz') + '，品质因数 ' + fmt(q) + '，幅值 ' + out(mag, 'V/V') + '（' + out(db, 'dB') + '），相移 ' + out(phase, '°');
      }
    });

  add('circuits-twin-t', 'eng', '双T陷波器特性',
    '等元件双 T 陷波器：R 电阻 kΩ，C 电容 nF（两支路 R、C 相等）；f0=1/(2πRC)（Hz，结果 kHz），品质因数 Q=1/4=0.25（无量纲），-3 dB 带宽 BW=4f0（kHz），中心频率处理想陷波。',
    '10,10', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'kΩ', 0.001, 100000), range('电容 C', 'nF', 0.000001, 1000000)]);
        const f0 = positiveFinite(1e6 / (2 * PI * a[0] * a[1]), '陷波频率');
        return '陷波频率 ' + out(f0 / 1000, 'kHz') + '，品质因数 0.25，-3 dB 带宽 ' + out(4 * f0 / 1000, 'kHz');
      }
    });

  add('circuits-allpass', 'eng', '一阶全通滤波器相移与群时延',
    '一阶有源全通滤波器：R 电阻 kΩ，C 电容 µF，f 测试频率 Hz；fc=1/(2πRC)（Hz），相移 φ=-2atan(f/fc)（°，滞后），群时延 τg=2RC/(1+(f/fc)²)（结果 µs，RC 为 ms）。',
    '10,0.01,1000', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'kΩ', 0.001, 1000000), range('电容 C', 'µF', 0.000001, 1000000), range('频率 f', 'Hz', 0.001, 1000000000)]);
        const rc = positiveFinite(a[0] * a[1], 'RC 时间常数');
        const fc = positiveFinite(1000 / (2 * PI * rc), '特征频率');
        const x = positiveFinite(a[2] / fc, '归一化频率');
        const phase = -2 * Math.atan(x) * 180 / PI;
        const tg = positiveFinite(2 * rc / (1 + x * x) * 1000, '群时延');
        return '截止频率 ' + out(fc, 'Hz') + '，相移 ' + out(phase, '°') + '，群时延 ' + out(tg, 'µs');
      }
    });

  add('circuits-active-lpf', 'eng', '反相有源一阶低通响应',
    '反相有源一阶低通（反馈 Rf 并联 C）：Rin 输入电阻 kΩ，Rf 反馈电阻 kΩ，C 反馈电容 nF，f 测试频率 Hz；通带增益=-Rf/Rin（V/V），fc=1/(2πRfC)（Hz），f 处幅值=|Rf/Rin|/√(1+(f/fc)²)（V/V），相移=180°-atan(f/fc)（°）。',
    '10,100,1,1000', {
      '计算': function (s) {
        const a = parse(s, [range('输入电阻 Rin', 'kΩ', 0.001, 100000), range('反馈电阻 Rf', 'kΩ', 0.001, 100000), range('反馈电容 C', 'nF', 0.000001, 1000000), range('频率 f', 'Hz', 0.001, 1000000000)]);
        const fc = positiveFinite(1e6 / (2 * PI * a[1] * a[2]), '截止频率');
        const x = positiveFinite(a[3] / fc, '归一化频率');
        const g = a[1] / a[0];
        const gdb = 20 * Math.log10(g);
        const mag = g / Math.sqrt(1 + x * x);
        const db = 20 * Math.log10(mag);
        const phase = 180 - Math.atan(x) * 180 / PI;
        return '截止频率 ' + out(fc, 'Hz') + '，通带增益 ' + out(-g, 'V/V') + '（' + out(gdb, 'dB') + '），f 处幅值 ' + out(mag, 'V/V') + '（' + out(db, 'dB') + '），相移 ' + out(phase, '°');
      }
    });

  add('circuits-rc-enbw', 'eng', 'RC 低通等效噪声带宽',
    '一阶 RC 低通等效噪声带宽：R 电阻 kΩ，C 电容 nF；fc=1/(2πRC)（Hz），ENBW=(π/2)·fc=1/(4RC)（Hz），按单边功率传递函数 |H(f)|² 积分，结果换算 kHz。',
    '10,10', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R', 'kΩ', 0.001, 1000000), range('电容 C', 'nF', 0.000001, 1000000)]);
        const fc = positiveFinite(1e6 / (2 * PI * a[0] * a[1]), '截止频率');
        const enbw = positiveFinite(250000 / (a[0] * a[1]), '等效噪声带宽');
        return '截止频率 ' + out(fc / 1000, 'kHz') + '，等效噪声带宽 ' + out(enbw / 1000, 'kHz');
      }
    });

  add('circuits-sallen-key-lpf', 'eng', 'Sallen-Key 二阶低通滤波器',
    '压控电压源（VCVS）Sallen-Key 二阶低通：R1、R2 电阻 kΩ，C1 电容（中间节点至输出）nF，C2 电容（同相端至地）nF，K 运放同相增益 V/V（无量纲）；f0=1/(2π√(R1R2C1C2))（Hz），Q=√(R1R2C1C2)/[R2C2+R1C2+R1C1(1-K)]（无量纲，要求分母>0）。',
    '10,10,10,10,1.586', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R1', 'kΩ', 0.001, 100000), range('电阻 R2', 'kΩ', 0.001, 100000), range('电容 C1', 'nF', 0.000001, 1000000), range('电容 C2', 'nF', 0.000001, 1000000), range('同相增益 K', 'V/V', 0.01, 100)]);
        const root = positiveFinite(Math.sqrt(a[0] * a[1] * a[2] * a[3]), 'RC 乘积');
        const f0 = positiveFinite(1e6 / (2 * PI * root), '特征频率');
        const denom = a[1] * a[3] + a[0] * a[3] + a[0] * a[2] * (1 - a[4]);
        if (!(denom > 0)) fail('Q 的分母必须大于 0：当前同相增益 K=' + fmt(a[4]) + ' 过大或元件组合不满足稳定条件');
        const q = positiveFinite(root / denom, '品质因数');
        return '特征频率 ' + out(f0 / 1000, 'kHz') + '，品质因数 ' + fmt(q) + '，通带增益 ' + out(a[4], 'V/V') + '（' + out(20 * Math.log10(a[4]), 'dB') + '）';
      }
    });

  add('circuits-sallen-key-hpf', 'eng', 'Sallen-Key 二阶高通滤波器',
    '压控电压源（VCVS）Sallen-Key 二阶高通：R1 中间节点至输出电阻 kΩ，R2 同相端至地电阻 kΩ，C1、C2 串联输入电容 nF，K 运放同相增益 V/V（无量纲）；f0=1/(2π√(R1R2C1C2))（Hz），Q=√(R1R2C1C2)/[R1C1+R2C1+R2C2(1-K)]（无量纲，要求分母>0）。',
    '10,10,10,10,1', {
      '计算': function (s) {
        const a = parse(s, [range('电阻 R1', 'kΩ', 0.001, 100000), range('电阻 R2', 'kΩ', 0.001, 100000), range('电容 C1', 'nF', 0.000001, 1000000), range('电容 C2', 'nF', 0.000001, 1000000), range('同相增益 K', 'V/V', 0.01, 100)]);
        const root = positiveFinite(Math.sqrt(a[0] * a[1] * a[2] * a[3]), 'RC 乘积');
        const f0 = positiveFinite(1e6 / (2 * PI * root), '特征频率');
        const denom = a[0] * a[2] + a[1] * a[2] + a[1] * a[3] * (1 - a[4]);
        if (!(denom > 0)) fail('Q 的分母必须大于 0：当前同相增益 K=' + fmt(a[4]) + ' 过大或元件组合不满足稳定条件');
        const q = positiveFinite(root / denom, '品质因数');
        return '特征频率 ' + out(f0 / 1000, 'kHz') + '，品质因数 ' + fmt(q) + '，高频通带增益 ' + out(a[4], 'V/V') + '（' + out(20 * Math.log10(a[4]), 'dB') + '）';
      }
    });

  add('circuits-second-order-q', 'eng', '二阶低通滤波器 Q 指标',
    '标准二阶低通滤波器指标：f0 特征频率 Hz，Q 品质因数（无量纲，>0）；带宽 BW=f0/Q（Hz），阻尼比 ζ=1/(2Q)，Q>1/√2 时谐振峰值=20log10(Q/√(1-1/(4Q²)))（dB）、峰值频率 fp=f0√(1-1/(2Q²))（Hz），Q>1/2 时单位阶跃超调量=100·exp(-π/√(4Q²-1))（%）。',
    '1000,1', {
      '计算': function (s) {
        const a = parse(s, [range('特征频率 f0', 'Hz', 0.001, 1000000000), range('品质因数 Q', '', 0.01, 1000)]);
        const f0 = a[0];
        const q = a[1];
        const bw = f0 / q;
        const zeta = 1 / (2 * q);
        const lines = ['带宽 ' + out(bw, 'Hz'), '阻尼比 ' + fmt(zeta)];
        if (q > 1 / Math.SQRT2 + 1e-12) {
          const fp = f0 * Math.sqrt(1 - 1 / (2 * q * q));
          const mp = 20 * Math.log10(q / Math.sqrt(1 - 1 / (4 * q * q)));
          lines.push('谐振峰值 ' + out(mp, 'dB') + '（峰值频率 ' + out(fp, 'Hz') + '）');
        } else {
          lines.push('谐振峰值 0 dB（Q≤0.707107，无谐振峰）');
        }
        if (q > 0.5 + 1e-12) {
          const os = 100 * Math.exp(-PI / Math.sqrt(4 * q * q - 1));
          lines.push('阶跃超调量 ' + out(os, '%'));
        } else {
          lines.push('阶跃超调量 0%（Q≤0.5，无超调）');
        }
        return lines.join('\n');
      }
    });

  add('circuits-butterworth-order', 'eng', '巴特沃斯低通阶数估算',
    '巴特沃斯低通最小阶数与截止频率估算：fp 通带边缘频率 Hz，Ap 通带最大衰减 dB，fs 阻带边缘频率 Hz，As 阻带最小衰减 dB（fs>fp，As>Ap>0）；n=⌈log10((10^(As/10)-1)/(10^(Ap/10)-1))/(2log10(fs/fp))⌉，-3 dB 截止频率 fc=fp/(10^(Ap/10)-1)^(1/(2n))（Hz），并给出两侧实际衰减（dB）。',
    '1000,1,2000,40', {
      '计算': function (s) {
        const a = parse(s, [range('通带边缘频率 fp', 'Hz', 0.001, 1000000000), range('通带衰减 Ap', 'dB', 0.0001, 10), range('阻带边缘频率 fs', 'Hz', 0.002, 1000000000000), range('阻带衰减 As', 'dB', 0.0002, 200)]);
        if (!(a[3] > a[1])) fail('阻带衰减 As 必须大于通带衰减 Ap');
        if (!(a[2] > a[0])) fail('阻带边缘频率 fs 必须大于通带边缘频率 fp');
        const ep = Math.pow(10, a[1] / 10) - 1;
        const es = Math.pow(10, a[3] / 10) - 1;
        if (!(ep > 0) || !(es > 0) || !Number.isFinite(es)) fail('衰减参数过小或过大，无法计算阶数');
        const nReal = Math.log10(es / ep) / (2 * Math.log10(a[2] / a[0]));
        if (!Number.isFinite(nReal)) fail('阶数计算超出可计算范围');
        const n = Math.max(1, Math.ceil(nReal - 1e-12));
        if (n > 64) fail('所需阶数超过 64 阶，请放宽过渡带或衰减指标');
        const fc = positiveFinite(a[0] / Math.pow(ep, 1 / (2 * n)), '截止频率');
        const t = 2 * n * Math.log10(a[2] / fc);
        const attStored = t > 300 ? 10 * t : 10 * Math.log10(1 + Math.pow(10, t));
        return '阶数 n=' + n + '，-3 dB 截止频率 ' + out(fc, 'Hz') + '，通带边缘衰减 ' + out(a[1], 'dB') + '，阻带边缘衰减 ' + out(attStored, 'dB');
      }
    });

  add('circuits-chebyshev-order', 'eng', '切比雪夫 I 型低通阶数估算',
    '切比雪夫 I 型低通最小阶数估算：fp 通带边缘频率 Hz，Ap 通带纹波/最大衰减 dB（0<Ap≤6），fs 阻带边缘频率 Hz，As 阻带最小衰减 dB（fs>fp，As>Ap）；ε=√(10^(Ap/10)-1)，n=⌈acosh(√((10^(As/10)-1)/(10^(Ap/10)-1)))/acosh(fs/fp)⌉，-3 dB 截止频率由 ε·T_n(fc/fp)=1 解出（Hz，ε≤1 时 fc=fp·cosh(acosh(1/ε)/n)，ε>1 时 fc=fp·cos(acos(1/ε)/n)），并给出阻带边缘实际衰减（dB）。',
    '1000,1,2000,40', {
      '计算': function (s) {
        const a = parse(s, [range('通带边缘频率 fp', 'Hz', 0.001, 1000000000), range('通带纹波 Ap', 'dB', 0.0001, 6), range('阻带边缘频率 fs', 'Hz', 0.002, 1000000000000), range('阻带衰减 As', 'dB', 0.0002, 200)]);
        if (!(a[3] > a[1])) fail('阻带衰减 As 必须大于通带纹波 Ap');
        if (!(a[2] > a[0])) fail('阻带边缘频率 fs 必须大于通带边缘频率 fp');
        const ep = Math.pow(10, a[1] / 10) - 1;
        const es = Math.pow(10, a[3] / 10) - 1;
        if (!(ep > 0) || !(es > 0) || !Number.isFinite(es)) fail('衰减参数过小或过大，无法计算阶数');
        const eps = Math.sqrt(ep);
        const acosh = function (x) { return Math.log(x + Math.sqrt(x * x - 1)); };
        const ratio = Math.sqrt(es / ep);
        const nReal = acosh(ratio) / acosh(a[2] / a[0]);
        if (!Number.isFinite(nReal)) fail('阶数计算超出可计算范围');
        const n = Math.max(1, Math.ceil(nReal - 1e-12));
        if (n > 64) fail('所需阶数超过 64 阶，请放宽过渡带或衰减指标');
        const invEps = 1 / eps;
        let fc3;
        if (invEps >= 1) fc3 = a[0] * Math.cosh(acosh(invEps) / n);
        else fc3 = a[0] * Math.cos(Math.acos(invEps) / n);
        fc3 = positiveFinite(fc3, '-3 dB 截止频率');
        const u = n * acosh(a[2] / a[0]);
        let logT;
        if (u > 300) logT = u - Math.LN2;
        else logT = u - Math.LN2 + Math.log1p(Math.exp(-2 * u));
        const t = Math.log10(ep) + 2 * logT / Math.LN10;
        const attStored = t > 300 ? 10 * t : 10 * Math.log10(1 + Math.pow(10, t));
        return '阶数 n=' + n + '，纹波系数 ε=' + fmt(eps) + '，-3 dB 截止频率 ' + out(fc3, 'Hz') + '，通带边缘衰减 ' + out(a[1], 'dB') + '，阻带边缘衰减 ' + out(attStored, 'dB');
      }
    });

  add('circuits-butterworth-q', 'eng', '巴特沃斯极点 Q 分配',
    '巴特沃斯低通极点二阶节 Q 分配：n 阶数（1~8 的整数，无量纲）；偶数阶有 n/2 对共轭极点，φk=(2k-1)π/(2n)，奇数阶另有 1 个实数极点，φk=kπ/n；各二阶节 Qk=1/(2cosφk)（无量纲）。',
    '4', {
      '计算': function (s) {
        const a = parse(s, [intg('阶数 n', '', 1, 8)]);
        const n = a[0];
        const pairs = Math.floor(n / 2);
        const hasReal = n % 2 === 1;
        if (pairs === 0) return n + ' 阶：1 个实数极点，无复数极点对（Q 不适用）';
        const qs = [];
        for (let k = 1; k <= pairs; k++) {
          const phi = hasReal ? (k * PI / n) : ((2 * k - 1) * PI / (2 * n));
          qs.push(fmt(1 / (2 * Math.cos(phi))));
        }
        const stageText = pairs + ' 个二阶节' + (hasReal ? ' + 1 个实数极点' : '，无实数极点');
        return n + ' 阶：' + stageText + '，各节 Q = ' + qs.join('、');
      }
    });

  /* ---------- Node 自测（node circuits.js） ---------- */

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
      ['circuits-inv-amp', '1,10,47', '电压增益 -4.7 V/V，输出电压 -4.7 V'],
      ['circuits-noninv-amp', '0.5,10,47', '电压增益 5.7 V/V，输出电压 2.85 V'],
      ['circuits-diff-amp', '1,2,10,20', '差模增益 2 V/V，输出电压 2 V'],
      ['circuits-inv-sum', '0.5,1,10,10,20', '加权系数 -2、-2，输出电压 -3 V'],
      ['circuits-inamp', '1,2,10,20', '增益 2 V/V，输出电压 2 V'],
      ['circuits-integrator-step', '1,10,1,5', '变化率 -100 V/s，ΔVout -0.5 V（初始输出 0 V）'],
      ['circuits-differentiator-ramp', '0.2,10,1', '比例系数 -10 ms，输出电压 -2 V'],
      ['circuits-gbw-limit', '10,20', '闭环 -3 dB 带宽 0.5 MHz（500 kHz）'],
      ['circuits-slew-fpbw', '2,5', '全功率带宽 63.661977 kHz'],
      ['circuits-thermal-noise', '10000,300,10000', '噪声密度 12.871592 nV/√Hz，积分噪声 40.703548 µV'],
      ['circuits-schmitt', '2.5,10,10,5,0', '上限阈值 3.75 V，下限阈值 1.25 V，回差 2.5 V'],
      ['circuits-wien', '10,10', '振荡频率 1.5915494 kHz，最小同相增益 3 V/V'],
      ['circuits-half-wave', '10', '平均值 3.1830989 V，有效值 5 V，纹波因数 1.2113633'],
      ['circuits-bridge-rectifier', '10', '平均值 6.3661977 V，有效值 7.0710678 V，纹波因数 0.48342585'],
      ['circuits-ripple', '100,50,1000', '纹波峰峰值 1 V（纹波频率 100 Hz）'],
      ['circuits-zener-op', '12,5.1,470,1000', 'IR=14.680851 mA，IL=5.1 mA，Iz=9.5808511 mA，Pz=48.86234 mW'],
      ['circuits-bjt-bias', '12,47,10,2.2,0.47,150,0.7', 'Ib=17.739724 µA，Ic=2.6609587 mA，Ie=2.6786984 mA，Vce=4.8869027 V'],
      ['circuits-bjt-ce-amp', '150,2.66,2.2,10,0.47', '电压增益 -3.7346454 V/V（11.444987 dB），输入电阻 72.427707 kΩ'],
      ['circuits-mos-cs-amp', '1,0.5,10,10', '跨导 4 mS，电压增益 -20 V/V（26.0206 dB）'],
      ['circuits-current-mirror', '1,2,0.8,1.2,0.1', '输出电流 2.0740741 mA，相对理想比例电流 2 mA 的偏差 3.7037037%'],
      ['circuits-mos-diffpair', '2,0.4,0.2', 'Id1=1.4841229 mA，Id2=0.51587708 mA，差值 0.96824584 mA，跨导 5 mS'],
      ['circuits-cmrr', '1000,0.1', '共模抑制比 80 dB（线性比 10000）'],
      ['circuits-class-b', '12,8,8', '输出功率 4 W，直流电源功率 7.6394373 W，效率 52.359878%，管耗 3.6394373 W'],
      ['circuits-tia', '10,100,1', '输出电压 -1 V，跨阻带宽 1.5915494 MHz'],
      ['circuits-rc-lpf', '1,1,1000', '截止频率 159.15494 Hz，幅值增益 0.15717673 V/V（-16.072235 dB），相移 -80.956939°'],
      ['circuits-rc-hpf', '1,1,1000', '截止频率 159.15494 Hz，幅值增益 0.98757049 V/V（-0.1086379 dB），相移 9.0430611°'],
      ['circuits-rc-charge-time', '5,4,10,10', 'RC 时间常数 100 ms，充电至 4 V 需要 160.94379 ms'],
      ['circuits-rlc-series', '10,10,1', '谐振频率 1591.5494 Hz，特性阻抗 100 Ω，品质因数 10，带宽 159.15494 Hz'],
      ['circuits-rlc-parallel', '10000,10,1', '谐振频率 1591.5494 Hz，特性阻抗 100 Ω，品质因数 100，带宽 15.915494 Hz'],
      ['circuits-rlc-lpf', '10,10,1,1000', '谐振频率 1591.5494 Hz，品质因数 10，幅值 1.6434702 V/V（4.3152366 dB），相移 -5.9270581°'],
      ['circuits-twin-t', '10,10', '陷波频率 1.5915494 kHz，品质因数 0.25，-3 dB 带宽 6.3661977 kHz'],
      ['circuits-allpass', '10,0.01,1000', '截止频率 1591.5494 Hz，相移 -64.283815°，群时延 143.39136 µs'],
      ['circuits-active-lpf', '10,100,1,1000', '截止频率 1591.5494 Hz，通带增益 -10 V/V（20 dB），f 处幅值 8.4673302 V/V（18.55493 dB），相移 147.85809°'],
      ['circuits-rc-enbw', '10,10', '截止频率 1.5915494 kHz，等效噪声带宽 2.5 kHz'],
      ['circuits-sallen-key-lpf', '10,10,10,10,1.586', '特征频率 1.5915494 kHz，品质因数 0.70721358，通带增益 1.586 V/V（4.0060637 dB）'],
      ['circuits-sallen-key-hpf', '10,10,10,10,1', '特征频率 1.5915494 kHz，品质因数 0.5，高频通带增益 1 V/V（0 dB）'],
      ['circuits-second-order-q', '1000,1', '带宽 1000 Hz\n阻尼比 0.5\n谐振峰值 1.2493874 dB（峰值频率 707.10678 Hz）\n阶跃超调量 16.303353%'],
      ['circuits-butterworth-order', '1000,1,2000,40', '阶数 n=8，-3 dB 截止频率 1088.1195 Hz，通带边缘衰减 1 dB，阻带边缘衰减 42.296802 dB'],
      ['circuits-chebyshev-order', '1000,1,2000,40', '阶数 n=5，纹波系数 ε=0.50884714，-3 dB 截止频率 1033.8146 Hz，通带边缘衰减 1 dB，阻带边缘衰减 45.306046 dB'],
      ['circuits-butterworth-q', '4', '4 阶：2 个二阶节，无实数极点，各节 Q = 0.5411961、1.306563']
    ];

    const badInputs = [
      ['circuits-inv-amp', '15,1,100', /超出理想低压线性范围/],
      ['circuits-noninv-amp', '1,0,10', /接地电阻 Rg/],
      ['circuits-diff-amp', '1,2,10,0', /反馈电阻 Rf/],
      ['circuits-inv-sum', '1,1,10,10,1000', /超出理想低压线性范围/],
      ['circuits-inamp', '1,2,10,0', /增益电阻 Rg/],
      ['circuits-integrator-step', '15,1,1,100', /超出理想低压线性范围/],
      ['circuits-differentiator-ramp', '10,10,1', /超出理想低压线性范围/],
      ['circuits-gbw-limit', '10,0.5', /闭环增益 Acl/],
      ['circuits-slew-fpbw', '0,5', /压摆率 SR/],
      ['circuits-thermal-noise', '0,300,10', /电阻 R/],
      ['circuits-schmitt', '2.5,10,10,0,5', /高电平 VOH 必须大于/],
      ['circuits-wien', '10,0', /选频电容 C/],
      ['circuits-half-wave', '20', /不能大于 15 V/],
      ['circuits-bridge-rectifier', '0', /不能小于 0.001 V/],
      ['circuits-ripple', '100,50,0', /滤波电容 C/],
      ['circuits-zener-op', '5,5,470,1000', /输入电压 Vin 必须大于稳压值 Vz/],
      ['circuits-bjt-bias', '2,47,10,2.2,0.47,150,1.2', /不高于 Vbe/],
      ['circuits-bjt-ce-amp', '150,0,2.2,10,0.47', /集电极电流 Ic/],
      ['circuits-mos-cs-amp', '1,0,10,10', /过驱动电压 Vov/],
      ['circuits-current-mirror', '1,2,0.8,1.2,-0.1', /调制系数 λ/],
      ['circuits-mos-diffpair', '2,0.4,0.6', /差模输入电压超出有效范围/],
      ['circuits-cmrr', '1000,0', /共模增益 Acm 不能为 0/],
      ['circuits-class-b', '12,13,8', /输出峰值 Vpk 不能大于电源电压 Vcc/],
      ['circuits-tia', '1000,100,1', /超出理想低压线性范围/],
      ['circuits-rc-lpf', '0,1,1000', /电阻 R/],
      ['circuits-rc-hpf', '1,1,0', /频率 f/],
      ['circuits-rc-charge-time', '5,5,10,10', /目标电压 Vtarget 必须小于输入电压 Vin/],
      ['circuits-rlc-series', '0,10,1', /电阻 R/],
      ['circuits-rlc-parallel', '10000,10,0', /电容 C/],
      ['circuits-rlc-lpf', '10,10,1,0', /频率 f/],
      ['circuits-twin-t', '10,0', /电容 C/],
      ['circuits-allpass', '10,0.01,0', /频率 f/],
      ['circuits-active-lpf', '10,100,1,0', /频率 f/],
      ['circuits-rc-enbw', '0,10', /电阻 R/],
      ['circuits-sallen-key-lpf', '10,10,10,10,5', /Q 的分母必须大于 0/],
      ['circuits-sallen-key-hpf', '10,10,10,10,5', /Q 的分母必须大于 0/],
      ['circuits-second-order-q', '1000,0', /品质因数 Q/],
      ['circuits-butterworth-order', '1000,5,2000,3', /阻带衰减 As 必须大于通带衰减 Ap/],
      ['circuits-chebyshev-order', '1000,1,500,40', /阻带边缘频率 fs 必须大于通带边缘频率 fp/],
      ['circuits-butterworth-q', '2.5', /阶数 n必须是整数/]
    ];

    const ids = Object.keys(collected);
    check(ids.length === 40, '应注册 40 个工具，实际 ' + ids.length);
    check(new Set(ids.map(function (id) { return collected[id].name; })).size === ids.length, '工具名称应互不重复');

    ids.forEach(function (id) {
      const tool = collected[id];
      check(tool.cat === 'eng', id + ' 分类应为 eng，实际 ' + tool.cat);
      check(id.indexOf('circuits-') === 0, id + ' 编号应以 circuits- 开头');
      check(typeof tool.name === 'string' && tool.name.length > 0, id + ' 缺少中文名称');
      check(typeof tool.desc === 'string' && tool.desc.length > 0, id + ' 缺少参数说明');
      check(/[ΩVAFHKmshdB°%µ]|无量纲|整数|位|个/.test(tool.desc), id + ' 说明应包含单位或量纲');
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

    // 额外边界读数：截止点、极限 Q、无超调分支与临界稳压
    expect('circuits-second-order-q', '1000,0.5', '带宽 2000 Hz\n阻尼比 1\n谐振峰值 0 dB（Q≤0.707107，无谐振峰）\n阶跃超调量 0%（Q≤0.5，无超调）');
    expect('circuits-second-order-q', '1000,2.5', '带宽 400 Hz\n阻尼比 0.2\n谐振峰值 8.1360878 dB（峰值频率 959.1663 Hz）\n阶跃超调量 52.66206%');
    expect('circuits-butterworth-q', '3', '3 阶：1 个二阶节 + 1 个实数极点，各节 Q = 1');
    expect('circuits-butterworth-q', '1', '1 阶：1 个实数极点，无复数极点对（Q 不适用）');
    expect('circuits-butterworth-q', '6', '6 阶：3 个二阶节，无实数极点，各节 Q = 0.51763809、0.70710678、1.9318517');
    expect('circuits-zener-op', '10,5,500,500', 'IR=10 mA，IL=10 mA，Iz=0 mA，Pz=0 mW');
    expectThrow('circuits-zener-op', '5.1,5.1,470,1000', /输入电压 Vin 必须大于稳压值 Vz/);
    expectThrow('circuits-zener-op', '8,5,1000,500', /要求 IR≥IL/);
    expect('circuits-chebyshev-order', '1000,6,2000,40', '阶数 n=4，纹波系数 ε=1.726578，-3 dB 截止频率 971.74813 Hz，通带边缘衰减 6 dB，阻带边缘衰减 44.479314 dB');
    expect('circuits-butterworth-order', '1000,1,1000000,1.000001', '阶数 n=1，-3 dB 截止频率 1965.2267 Hz，通带边缘衰减 1 dB，阻带边缘衰减 54.131764 dB');
    expect('circuits-mos-diffpair', '2,0.4,0.565685424949238', 'Id1=2 mA，Id2=0 mA，差值 2 mA，跨导 5 mS');
    expectThrow('circuits-mos-diffpair', '2,0.4,0.57', /差模输入电压超出有效范围/);

    if (failed) {
      console.error('circuits.js 自测失败 ' + failed + '/' + (passed + failed) + ' 项断言');
      process.exitCode = 1;
    } else {
      console.log('circuits.js 自测通过 ' + passed + '/' + (passed + failed) + ' 项断言');
    }
  }

  if (isMain) selfTest();

})(typeof globalThis !== 'undefined' ? globalThis : this);
