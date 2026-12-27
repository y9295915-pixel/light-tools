/* unit.js - 单位换算工具集
 * 浏览器经典脚本，无任何外部依赖；不访问网络，不操作 DOM。
 * 通过全局 tools 数组注册 unit 分类工具，包括
 *   长度、面积、温度、速度、质量、存储容量。
 */
(function (root) {
  'use strict';

  /* 兼容浏览器中的顶层 const tools = []（词法全局绑定）与 Node 中的 global.tools = [] */
  var registry;
  if (typeof tools !== 'undefined') {
    registry = tools;
  } else if (root.tools != null) {
    registry = root.tools;
  } else {
    registry = root.tools = [];
  }
  if (!Array.isArray(registry)) {
    throw new Error('全局 tools 必须是数组');
  }

  /* 只接受普通十进制数字（可带正负号、小数点、科学计数法） */
  var NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function parseNumber(input) {
    var value;
    if (typeof input === 'number') {
      value = input;
    } else if (typeof input === 'string') {
      var text = input.trim();
      if (text === '') {
        throw new Error('输入不能为空');
      }
      if (!NUMBER_PATTERN.test(text)) {
        throw new Error('输入不是有效数字：' + input);
      }
      value = Number(text);
    } else {
      throw new Error('输入必须是数字或数字字符串');
    }
    if (!isFiniteNumber(value)) {
      throw new Error('数值超出可计算范围');
    }
    return value;
  }

  function formatNumber(value) {
    if (!isFiniteNumber(value)) {
      throw new Error('计算结果超出可计算范围');
    }
    if (value === 0) {
      return '0';
    }
    var abs = Math.abs(value);
    if (abs >= 1e-6 && abs < 1e15) {
      var fixed = value.toPrecision(10);
      if (fixed.indexOf('e') === -1 && fixed.indexOf('E') === -1) {
        if (fixed.indexOf('.') !== -1) {
          fixed = fixed.replace(/0+$/, '').replace(/\.$/, '');
        }
        return fixed;
      }
    }
    var exp = value.toExponential(8);
    var parts = exp.split('e');
    var mantissa = parts[0].replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return mantissa + 'e' + parts[1];
  }

  function formatUnits(units, baseValue) {
    var lines = [];
    for (var i = 0; i < units.length; i++) {
      var unit = units[i];
      lines.push(unit.label + '：' + formatNumber(baseValue / unit.factor));
    }
    return lines.join('\n');
  }

  /* 线性单位通用动作工厂：
   * unit.factor 表示 1 个该单位等于多少个基准单位；
   * 带 action 字段的单位会生成一个“从XX换算”的输入动作。
   */
  function makeLinearActions(units, signed) {
    var actions = {};
    for (var i = 0; i < units.length; i++) {
      (function (unit) {
        if (!unit.action) {
          return;
        }
        actions[unit.action] = function (input) {
          var value = parseNumber(input);
          if (!signed && value < 0) {
            throw new Error('输入不能为负数');
          }
          var baseValue = value * unit.factor;
          if (!isFiniteNumber(baseValue)) {
            throw new Error('数值过大，超出可计算范围');
          }
          return formatUnits(units, baseValue);
        };
      })(units[i]);
    }
    return actions;
  }

  /* ---------------- 长度（基准：米） ---------------- */
  registry.push({
    id: 'length',
    cat: 'unit',
    name: '长度换算',
    desc: '米、英尺等常用长度单位互转',
    sample: '1.5',
    actions: makeLinearActions([
      { key: 'm',   label: '米 (m)',     action: '从米换算',   factor: 1 },
      { key: 'km',  label: '千米 (km)',  action: '从千米换算', factor: 1000 },
      { key: 'cm',  label: '厘米 (cm)',  action: '从厘米换算', factor: 0.01 },
      { key: 'mm',  label: '毫米 (mm)',                        factor: 0.001 },
      { key: 'ft',  label: '英尺 (ft)',  action: '从英尺换算', factor: 0.3048 },
      { key: 'in',  label: '英寸 (in)',  action: '从英寸换算', factor: 0.0254 },
      { key: 'yd',  label: '码 (yd)',                          factor: 0.9144 },
      { key: 'mi',  label: '英里 (mi)',                        factor: 1609.344 },
      { key: 'nmi', label: '海里 (nmi)',                       factor: 1852 }
    ])
  });

  /* ---------------- 面积（基准：平方米） ---------------- */
  registry.push({
    id: 'area',
    cat: 'unit',
    name: '面积换算',
    desc: '平方米、公顷、亩等面积互转',
    sample: '100',
    actions: makeLinearActions([
      { key: 'm2',   label: '平方米 (m²)',     action: '从平方米换算',   factor: 1 },
      { key: 'km2',  label: '平方千米 (km²)', action: '从平方千米换算', factor: 1000000 },
      { key: 'ha',   label: '公顷 (ha)',       action: '从公顷换算',     factor: 10000 },
      { key: 'mu',   label: '亩',             action: '从亩换算',       factor: 2000 / 3 },
      { key: 'ft2',  label: '平方英尺 (ft²)', action: '从平方英尺换算', factor: 0.09290304 },
      { key: 'acre', label: '英亩 (acre)',                              factor: 4046.8564224 },
      { key: 'cm2',  label: '平方厘米 (cm²)',                           factor: 0.0001 }
    ])
  });

  /* ---------------- 温度（摄氏度 / 华氏度 / 开尔文 / 兰氏度） ---------------- */
  function makeTemperatureActions() {
    var temperatureUnits = [
      '摄氏度 (°C)',
      '华氏度 (°F)',
      '开尔文 (K)',
      '兰氏度 (°R)'
    ];

    function fromCelsius(celsius) {
      var kelvin = celsius + 273.15;
      var fahrenheit = celsius * 9 / 5 + 32;
      var rankine = kelvin * 9 / 5;
      return temperatureUnits[0] + '：' + formatNumber(celsius) + '\n' +
        temperatureUnits[1] + '：' + formatNumber(fahrenheit) + '\n' +
        temperatureUnits[2] + '：' + formatNumber(kelvin) + '\n' +
        temperatureUnits[3] + '：' + formatNumber(rankine);
    }

    function checkAbsoluteZero(celsius) {
      if (Math.abs(celsius + 273.15) < 1e-9) {
        return -273.15;
      }
      if (celsius < -273.15) {
        throw new Error('温度不能低于绝对零度（-273.15 摄氏度，即 0 开尔文）');
      }
      return celsius;
    }

    return {
      '从摄氏度换算': function (input) {
        return fromCelsius(checkAbsoluteZero(parseNumber(input)));
      },
      '从华氏度换算': function (input) {
        var value = parseNumber(input);
        var celsius = (value - 32) * 5 / 9;
        return fromCelsius(checkAbsoluteZero(celsius));
      },
      '从开尔文换算': function (input) {
        var value = parseNumber(input);
        if (value < 0) {
          throw new Error('温度不能低于绝对零度（-273.15 摄氏度，即 0 开尔文）');
        }
        return fromCelsius(checkAbsoluteZero(value - 273.15));
      },
      '从兰氏度换算': function (input) {
        var value = parseNumber(input);
        if (value < 0) {
          throw new Error('温度不能低于绝对零度（-273.15 摄氏度，即 0 开尔文）');
        }
        return fromCelsius(checkAbsoluteZero(value * 5 / 9 - 273.15));
      }
    };
  }

  registry.push({
    id: 'temperature',
    cat: 'unit',
    name: '温度换算',
    desc: '摄氏度、华氏度、开尔文、兰氏度互转',
    sample: '25',
    actions: makeTemperatureActions()
  });

  /* ---------------- 速度（基准：米每秒） ---------------- */
  registry.push({
    id: 'speed',
    cat: 'unit',
    name: '速度换算',
    desc: '米每秒、千米每小时、节等互转',
    sample: '100',
    actions: makeLinearActions([
      { key: 'mps', label: '米每秒 (m/s)',     action: '从米每秒换算',     factor: 1 },
      { key: 'kph', label: '千米每小时 (km/h)', action: '从千米每小时换算', factor: 1000 / 3600 },
      { key: 'mph', label: '英里每小时 (mph)',  action: '从英里每小时换算', factor: 0.44704 },
      { key: 'kn',  label: '节 (kn)',          action: '从节换算',         factor: 1852 / 3600 },
      { key: 'fps', label: '英尺每秒 (ft/s)',  action: '从英尺每秒换算',   factor: 0.3048 }
    ])
  });

  /* ---------------- 质量（基准：千克） ---------------- */
  registry.push({
    id: 'mass',
    cat: 'unit',
    name: '质量换算',
    desc: '千克、克、吨、斤、磅、盎司等常用质量单位互转',
    sample: '1',
    actions: makeLinearActions([
      { key: 'kg',  label: '千克 (kg)', action: '从千克换算', factor: 1 },
      { key: 'g',   label: '克 (g)',    action: '从克换算',   factor: 0.001 },
      { key: 'mg',  label: '毫克 (mg)',                     factor: 0.000001 },
      { key: 't',   label: '吨 (t)',    action: '从吨换算',   factor: 1000 },
      { key: 'jin', label: '斤',                              factor: 0.5 },
      { key: 'lb',  label: '磅 (lb)',   action: '从磅换算',   factor: 0.45359237 },
      { key: 'oz',  label: '盎司 (oz)', action: '从盎司换算', factor: 0.028349523125 }
    ])
  });

  /* ---------------- 存储容量（基准：位，1 字节 = 8 位，1 KB = 1024 字节） ---------------- */
  registry.push({
    id: 'storage',
    cat: 'unit',
    name: '存储容量换算',
    desc: '按 1 KB = 1024 字节换算容量',
    sample: '1024',
    actions: makeLinearActions([
      { key: 'bit', label: '位 (bit)',      factor: 1 },
      { key: 'b',   label: '字节 (B)',      action: '从字节换算',   factor: 8 },
      { key: 'kb',  label: '千字节 (KB)',   action: '从千字节换算', factor: 8 * 1024 },
      { key: 'mb',  label: '兆字节 (MB)',   action: '从兆字节换算', factor: 8 * 1024 * 1024 },
      { key: 'gb',  label: '吉字节 (GB)',   action: '从吉字节换算', factor: 8 * 1024 * 1024 * 1024 },
      { key: 'tb',  label: '太字节 (TB)',   action: '从太字节换算', factor: 8 * 1024 * 1024 * 1024 * 1024 },
      { key: 'pb',  label: '拍字节 (PB)',                                factor: 8 * 1024 * 1024 * 1024 * 1024 * 1024 }
    ])
  });

  var TABLE = [
    {
      id: 'u-volume',
      name: '体积换算',
      desc: '立方米、升、毫升、立方英尺、美制加仑互转',
      sample: '1',
      units: [
        ['立方米', 'm³', 1],
        ['升', 'L', 0.001],
        ['毫升', 'mL', 0.000001],
        ['立方英尺', 'ft³', 0.028316846592],
        ['美制加仑', 'gal', 0.003785411784]
      ]
    },
    {
      id: 'u-time',
      name: '时间间隔换算',
      desc: '秒、毫秒、分钟、小时、天互转',
      sample: '3600',
      units: [
        ['秒', 's', 1],
        ['毫秒', 'ms', 0.001],
        ['分钟', 'min', 60],
        ['小时', 'h', 3600],
        ['天', 'd', 86400]
      ]
    },
    {
      id: 'u-pressure',
      name: '压力换算',
      desc: '帕斯卡、千帕、兆帕、标准大气压、磅力每平方英寸互转',
      sample: '1',
      units: [
        ['帕斯卡', 'Pa', 1],
        ['千帕', 'kPa', 1000],
        ['兆帕', 'MPa', 1000000],
        ['标准大气压', 'atm', 101325],
        ['磅力每平方英寸', 'psi', 6894.757293168]
      ]
    },
    {
      id: 'u-energy',
      name: '能量换算',
      desc: '焦耳、千焦、卡路里、千卡、千瓦时互转',
      sample: '1',
      units: [
        ['焦耳', 'J', 1],
        ['千焦', 'kJ', 1000],
        ['卡路里', 'cal', 4.184],
        ['千卡', 'kcal', 4184],
        ['千瓦时', 'kWh', 3600000]
      ]
    },
    {
      id: 'u-power',
      name: '功率换算',
      desc: '瓦、千瓦、兆瓦、公制马力、英热单位每小时互转',
      sample: '1000',
      units: [
        ['瓦', 'W', 1],
        ['千瓦', 'kW', 1000],
        ['兆瓦', 'MW', 1000000],
        ['公制马力', 'PS', 735.49875],
        ['英热单位每小时', 'BTU/h', 0.2930710701722222]
      ]
    },
    {
      id: 'u-frequency',
      name: '频率换算',
      desc: '赫兹、千赫、兆赫、吉赫、转每分钟互转',
      sample: '50',
      units: [
        ['赫兹', 'Hz', 1],
        ['千赫', 'kHz', 1000],
        ['兆赫', 'MHz', 1000000],
        ['吉赫', 'GHz', 1000000000],
        ['转每分钟', 'rpm', 1 / 60]
      ]
    },
    {
      id: 'u-angle',
      name: '角度换算',
      desc: '度、弧度、角分、角秒、圈互转',
      sample: '180',
      units: [
        ['度', '°', 1],
        ['弧度', 'rad', 180 / Math.PI],
        ['角分', '′', 1 / 60],
        ['角秒', '″', 1 / 3600],
        ['圈', 'turn', 360]
      ]
    },
    {
      id: 'u-force',
      name: '力换算',
      desc: '牛顿、千牛、千克力、磅力、达因互转',
      sample: '1',
      units: [
        ['牛顿', 'N', 1],
        ['千牛', 'kN', 1000],
        ['千克力', 'kgf', 9.80665],
        ['磅力', 'lbf', 4.4482216152605],
        ['达因', 'dyn', 0.00001]
      ]
    },
    {
      id: 'u-density',
      name: '密度换算',
      desc: '千克每立方米、克每立方厘米、磅每立方英尺、磅每立方英寸互转',
      sample: '1000',
      units: [
        ['千克每立方米', 'kg/m³', 1],
        ['克每立方厘米', 'g/cm³', 1000],
        ['磅每立方英尺', 'lb/ft³', 16.01846337396014],
        ['磅每立方英寸', 'lb/in³', 27679.904710203122]
      ]
    },
    {
      id: 'u-flow',
      name: '流量换算',
      desc: '立方米每秒、立方米每小时、升每秒、升每分钟、美制加仑每分钟互转',
      sample: '1',
      units: [
        ['立方米每秒', 'm³/s', 1],
        ['立方米每小时', 'm³/h', 1 / 3600],
        ['升每秒', 'L/s', 0.001],
        ['升每分钟', 'L/min', 0.001 / 60],
        ['美制加仑每分钟', 'gpm', 0.003785411784 / 60]
      ]
    },
    {
      id: 'u-acceleration',
      name: '加速度换算',
      desc: '米每二次方秒、标准重力、厘米每二次方秒、英尺每二次方秒互转',
      sample: '9.80665',
      units: [
        ['米每二次方秒', 'm/s²', 1],
        ['标准重力', 'g', 9.80665],
        ['厘米每二次方秒', 'cm/s²', 0.01],
        ['英尺每二次方秒', 'ft/s²', 0.3048]
      ]
    },
    {
      id: 'u-torque',
      name: '扭矩换算',
      desc: '牛·米、千牛·米、千克力·米、磅力·英尺、磅力·英寸互转',
      sample: '100',
      units: [
        ['牛·米', 'N·m', 1],
        ['千牛·米', 'kN·m', 1000],
        ['千克力·米', 'kgf·m', 9.80665],
        ['磅力·英尺', 'lbf·ft', 1.3558179483314004],
        ['磅力·英寸', 'lbf·in', 0.1129848290276167]
      ]
    },
    {
      id: 'u-current',
      name: '电流换算',
      desc: '安培、毫安、微安、千安互转',
      sample: '1',
      units: [
        ['安培', 'A', 1],
        ['毫安', 'mA', 0.001],
        ['微安', 'μA', 0.000001],
        ['千安', 'kA', 1000]
      ]
    },
    {
      id: 'u-voltage',
      name: '电压换算',
      desc: '伏特、毫伏、微伏、千伏互转',
      sample: '220',
      units: [
        ['伏特', 'V', 1],
        ['毫伏', 'mV', 0.001],
        ['微伏', 'μV', 0.000001],
        ['千伏', 'kV', 1000]
      ]
    },
    {
      id: 'u-resistance',
      name: '电阻换算',
      desc: '欧姆、毫欧、千欧、兆欧互转',
      sample: '1000',
      units: [
        ['欧姆', 'Ω', 1],
        ['毫欧', 'mΩ', 0.001],
        ['千欧', 'kΩ', 1000],
        ['兆欧', 'MΩ', 1000000]
      ]
    },
    {
      id: 'u-data-rate',
      name: '数据速率换算',
      desc: '比特每秒、千比特每秒、兆比特每秒、吉比特每秒、兆字节每秒互转',
      sample: '100',
      units: [
        ['比特每秒', 'bit/s', 1],
        ['千比特每秒', 'kbit/s', 1000],
        ['兆比特每秒', 'Mbit/s', 1000000],
        ['吉比特每秒', 'Gbit/s', 1000000000],
        ['兆字节每秒', 'MB/s', 8000000]
      ]
    }
  ];

  const engineering = [
    ['charge','电荷量',{'C':1,'mC':1e-3,'μC':1e-6,'Ah':3600,'mAh':3.6},true],
    ['capacitance','电容',{'F':1,'mF':1e-3,'μF':1e-6,'nF':1e-9,'pF':1e-12}],
    ['inductance','电感',{'H':1,'mH':1e-3,'μH':1e-6,'nH':1e-9}],
    ['conductance','电导',{'S':1,'mS':1e-3,'μS':1e-6,'nS':1e-9}],
    ['conductivity','电导率',{'S/m':1,'S/cm':100,'mS/cm':0.1,'μS/cm':1e-4}],
    ['resistivity','电阻率',{'Ω·m':1,'Ω·cm':0.01,'μΩ·cm':1e-8,'Ω·mm²/m':1e-6}],
    ['field','电场强度',{'V/m':1,'V/cm':100,'kV/m':1000,'kV/cm':1e5},true],
    ['flux','磁通量',{'Wb':1,'mWb':1e-3,'μWb':1e-6,'Mx':1e-8},true],
    ['induction','磁感应强度',{'T':1,'mT':1e-3,'μT':1e-6,'G':1e-4},true],
    ['current-density','电流密度',{'A/m²':1,'A/cm²':1e4,'A/mm²':1e6,'mA/cm²':10},true],
    ['dynamic','动力黏度',{'Pa·s':1,'P':0.1,'cP':0.001,'μPa·s':1e-6}],
    ['kinematic','运动黏度',{'m²/s':1,'St':1e-4,'cSt':1e-6,'mm²/s':1e-6}],
    ['mass-flow','质量流量',{'kg/s':1,'g/s':0.001,'kg/min':1/60,'kg/h':1/3600,'t/h':1/3.6},true],
    ['surface','表面张力',{'N/m':1,'mN/m':1e-3,'dyn/cm':1e-3,'N/cm':100}],
    ['inertia','转动惯量',{'kg·m²':1,'kg·cm²':1e-4,'g·cm²':1e-7,'g·mm²':1e-9}],
    ['impulse','冲量',{'N·s':1,'kN·s':1e3,'dyn·s':1e-5,'kgf·s':9.80665},true],
    ['spin','角速度',{'rad/s':1,'°/s':Math.PI/180,'rpm':Math.PI/30,'r/s':2*Math.PI},true],
    ['angular-accel','角加速度',{'rad/s²':1,'°/s²':Math.PI/180,'rpm/s':Math.PI/30},true],
    ['solid-angle','立体角',{'sr':1,'msr':1e-3,'平方度':(Math.PI/180)**2,'全天球':4*Math.PI}],
    ['light','照度',{'lx':1,'klx':1000,'fc':1/0.3048**2,'ph':1e4}],
    ['luminance','亮度',{'cd/m²':1,'cd/cm²':1e4,'fL':1/(Math.PI*0.3048**2),'L（朗伯）':1e4/Math.PI}],
    ['heat','热导率',{'W/(m·K)':1,'mW/(m·K)':0.001,'W/(cm·K)':100}],
    ['heat-flux','热流密度',{'W/m²':1,'kW/m²':1000,'W/cm²':1e4,'mW/mm²':1e3},true],
    ['specific','比热容',{'J/(kg·K)':1,'J/(g·K)':1000,'calₜₕ/(g·K)':4184}],
    ['specific-energy','比能量',{'J/kg':1,'kJ/kg':1e3,'Wh/kg':3600,'kWh/kg':3.6e6},true],
    ['energy-density','体积能量密度',{'J/m³':1,'kJ/m³':1e3,'Wh/L':3.6e6,'MJ/L':1e9}],
    ['linear-mass','线密度',{'kg/m':1,'g/m':1e-3,'tex':1e-6,'dtex':1e-7,'den':1/9e6}],
    ['grammage','面密度',{'g/m²':1,'kg/m²':1e3,'mg/cm²':10,'oz/yd²':28.349523125/0.9144**2}],
    ['specific-volume','比体积',{'m³/kg':1,'L/kg':1e-3,'cm³/g':1e-3,'mL/kg':1e-6}],
    ['wavenumber','光谱波数',{'m⁻¹':1,'cm⁻¹':100,'mm⁻¹':1000,'μm⁻¹':1e6}],
    ['rain','降水强度',{'mm/h':1,'mm/min':60,'in/h':25.4,'L/(s·ha)':0.36}],
    ['expansion','线膨胀系数',{'K⁻¹':1,'ppm/K':1e-6,'%/K':0.01,'°F⁻¹':1.8},true]
  ]
  for (const [key,quantity,factors,signed] of engineering) {
    const units=Object.entries(factors).map(([label,factor])=>({label,factor,action:'从 '+label+' 换算'}))
    registry.push({id:'u-'+key,cat:'unit',name:quantity+'换算',sample:'1',
      desc:'输入数值，选择原单位。支持 '+Object.keys(factors).join('、'),
      actions:makeLinearActions(units,signed)})
  }

  for (const {id,name,desc,sample,units} of TABLE) {
    const signed = ['u-angle','u-force','u-acceleration','u-torque','u-current','u-voltage','u-power','u-energy','u-flow','u-pressure'].includes(id)
    const actions = makeLinearActions(units.map(([name,symbol,factor])=>({
      label:name+' ('+symbol+')', action:'从'+name+'换算', factor
    })),signed)
    registry.push({id,cat:'unit',name,desc,sample,actions})
  }

  /* ---------------- Node 自测（仅在直接执行 node unit.js 时运行） ---------------- */
  function runSelfTest() {
    function expect(condition, message) {
      if (!condition) {
        throw new Error('自测失败：' + message);
      }
    }

    function expectThrows(fn, message) {
      var threw = false;
      try {
        fn();
      } catch (error) {
        threw = error instanceof Error;
      }
      expect(threw, message);
    }

    function getTool(id) {
      for (var i = 0; i < registry.length; i++) {
        if (registry[i].id === id) {
          return registry[i];
        }
      }
      throw new Error('自测失败：找不到工具 ' + id);
    }

    expect(registry.length === 54, '应注册 54 个工具');
    expect(getTool('u-charge').actions['从 mAh 换算']('1000').includes('C：3600\n'), '毫安时转库仑');
    expect(getTool('u-spin').actions['从 rpm 换算']('-60').includes('°/s：-360\n'), '负转速换算');

    var ids = {};
    registry.forEach(function (tool) {
      expect(/^[a-z-]+$/.test(tool.id), 'id 应为英文小写：' + tool.id);
      expect(!ids[tool.id], 'id 不应重复：' + tool.id);
      ids[tool.id] = true;
      expect(tool.cat === 'unit', tool.id + ' 的分类应为 unit');
      expect(typeof tool.name === 'string' && tool.name.length > 0, tool.id + ' 缺少中文名称');
      expect(typeof tool.desc === 'string' && tool.desc.length > 0, tool.id + ' 缺少中文描述');
      expect(typeof tool.sample === 'string' && tool.sample.length > 0, tool.id + ' 缺少示例');
      var count = Object.keys(tool.actions).length;
      expect(count >= 3 && count <= 5, tool.id + ' 应有 3-5 个输入动作，实际 ' + count);
    });

    var length = getTool('length');
    var lengthOut = length.actions['从米换算']('1.5');
    expect(lengthOut.indexOf('米 (m)：1.5') !== -1, '1.5 米应等于 1.5 米');
    expect(lengthOut.indexOf('厘米 (cm)：150') !== -1, '1.5 米应等于 150 厘米');
    expect(lengthOut.indexOf('英尺 (ft)：4.921259843') !== -1, '1.5 米应约为 4.921259843 英尺');
    expect(length.actions['从英尺换算']('1').indexOf('米 (m)：0.3048') !== -1, '1 英尺应等于 0.3048 米');

    var area = getTool('area');
    var areaOut = area.actions['从公顷换算']('1');
    expect(areaOut.indexOf('平方米 (m²)：10000') !== -1, '1 公顷应等于 10000 平方米');
    expect(areaOut.indexOf('亩：15') !== -1, '1 公顷应等于 15 亩');
    expect(area.actions['从亩换算']('1').indexOf('平方米 (m²)：666.6666667') !== -1, '1 亩应约为 666.6666667 平方米');

    var temperature = getTool('temperature');
    var tempOut = temperature.actions['从摄氏度换算']('100');
    expect(tempOut.indexOf('华氏度 (°F)：212') !== -1, '100 摄氏度应等于 212 华氏度');
    expect(tempOut.indexOf('开尔文 (K)：373.15') !== -1, '100 摄氏度应等于 373.15 开尔文');
    expect(temperature.actions['从华氏度换算']('32').indexOf('摄氏度 (°C)：0') !== -1, '32 华氏度应等于 0 摄氏度');
    expect(temperature.actions['从开尔文换算']('0').indexOf('摄氏度 (°C)：-273.15') !== -1, '0 开尔文应等于 -273.15 摄氏度');
    expect(temperature.actions['从兰氏度换算']('491.67').indexOf('摄氏度 (°C)：0') !== -1, '491.67 兰氏度应等于 0 摄氏度');

    var speed = getTool('speed');
    var speedOut = speed.actions['从千米每小时换算']('100');
    expect(speedOut.indexOf('米每秒 (m/s)：27.77777778') !== -1, '100 km/h 应约为 27.77777778 m/s');
    expect(speedOut.indexOf('英里每小时 (mph)：62.13711922') !== -1, '100 km/h 应约为 62.13711922 mph');
    expect(speed.actions['从米每秒换算']('1').indexOf('千米每小时 (km/h)：3.6') !== -1, '1 m/s 应等于 3.6 km/h');

    var mass = getTool('mass');
    var massOut = mass.actions['从磅换算']('1');
    expect(massOut.indexOf('千克 (kg)：0.45359237') !== -1, '1 磅应等于 0.45359237 千克');
    expect(massOut.indexOf('盎司 (oz)：16') !== -1, '1 磅应等于 16 盎司');
    expect(mass.actions['从千克换算']('1').indexOf('斤：2') !== -1, '1 千克应等于 2 斤');
    expect(mass.actions['从吨换算']('1').indexOf('千克 (kg)：1000') !== -1, '1 吨应等于 1000 千克');

    var storage = getTool('storage');
    var storageOut = storage.actions['从千字节换算']('1');
    expect(storageOut.indexOf('位 (bit)：8192') !== -1, '1 KB 应等于 8192 位');
    expect(storageOut.indexOf('字节 (B)：1024') !== -1, '1 KB 应等于 1024 字节');
    expect(storageOut.indexOf('兆字节 (MB)：0.0009765625') !== -1, '1 KB 应等于 0.0009765625 MB');
    expect(storage.actions['从字节换算']('1').indexOf('位 (bit)：8') !== -1, '1 字节应等于 8 位');
    expect(storage.actions['从吉字节换算']('1').indexOf('兆字节 (MB)：1024') !== -1, '1 GB 应等于 1024 MB');

    /* 错误校验 */
    expectThrows(function () { length.actions['从米换算'](''); }, '空输入应报错');
    expectThrows(function () { length.actions['从米换算']('   '); }, '空白输入应报错');
    expectThrows(function () { length.actions['从米换算']('abc'); }, '非数字应报错');
    expectThrows(function () { length.actions['从米换算']('12abc'); }, '数字后缀应报错');
    expectThrows(function () { length.actions['从米换算']('0x10'); }, '十六进制应报错');
    expectThrows(function () { length.actions['从米换算']('Infinity'); }, 'Infinity 应报错');
    expectThrows(function () { length.actions['从米换算']('NaN'); }, 'NaN 应报错');
    expectThrows(function () { length.actions['从米换算']('-1'); }, '长度负数应报错');
    expectThrows(function () { length.actions['从米换算'](null); }, 'null 应报错');
    expectThrows(function () { length.actions['从米换算'](Infinity); }, 'Infinity 数字应报错');
    expectThrows(function () { length.actions['从米换算']('1e999'); }, '溢出输入应报错');
    expectThrows(function () { temperature.actions['从摄氏度换算']('-274'); }, '低于绝对零度应报错');
    expectThrows(function () { temperature.actions['从开尔文换算']('-1'); }, '开尔文负数应报错');
    expectThrows(function () { temperature.actions['从摄氏度换算']('abc'); }, '温度非数字应报错');
    expectThrows(function () { mass.actions['从千克换算']('-0.5'); }, '质量负数应报错');

    console.log('unit.js 自测通过：共 ' + registry.length + ' 个工具。');
  }

  if (typeof module !== 'undefined' && module.exports && typeof require === 'function' && require.main === module) {
    runSelfTest();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
