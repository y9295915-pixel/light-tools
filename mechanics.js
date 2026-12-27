(function () {
  'use strict';

  const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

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

  function exact(input, labels) {
    const list = tokens(input, labels.join('、'));
    if (list.length !== labels.length) fail(labels.join('、') + '需要 ' + labels.length + ' 个数字，用英文逗号分隔');
    return list.map((t, i) => num(t, labels[i]));
  }

  function positive(value, label) {
    if (value <= 0) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function kinetic(input) {
    const [m, v] = exact(input, ['质量', '速度']);
    positive(m, '质量');
    nonNegative(v, '速度');
    return '动能 Ek = ' + fmt(0.5 * m * v * v, '动能超出可计算范围') + ' J';
  }

  function gravityPe(input) {
    const [m, g, h] = exact(input, ['质量', '重力加速度', '高度']);
    positive(m, '质量');
    positive(g, '重力加速度');
    nonNegative(h, '高度');
    return '重力势能 Ep = ' + fmt(m * g * h, '重力势能超出可计算范围') + ' J';
  }

  function momentum(input) {
    const [m, v] = exact(input, ['质量', '速度']);
    positive(m, '质量');
    return '动量 p = ' + fmt(m * v, '动量超出可计算范围') + ' kg·m/s';
  }

  function newton2(input) {
    const [m, a] = exact(input, ['质量', '加速度']);
    positive(m, '质量');
    return '合力 F = ' + fmt(m * a, '合力超出可计算范围') + ' N';
  }

  function displacement(input) {
    const [v0, a, t] = exact(input, ['初速度', '加速度', '时间']);
    nonNegative(t, '时间');
    return '位移 s = ' + fmt(v0 * t + 0.5 * a * t * t, '位移超出可计算范围') + ' m';
  }

  function spring(input) {
    const [k, x] = exact(input, ['劲度系数', '形变量']);
    positive(k, '劲度系数');
    nonNegative(x, '形变量');
    return '弹力 F = ' + fmt(k * x, '弹力超出可计算范围') + ' N';
  }

  function centripetal(input) {
    const [v, r] = exact(input, ['速度', '半径']);
    nonNegative(v, '速度');
    positive(r, '半径');
    return '向心加速度 a = ' + fmt(v * v / r, '向心加速度超出可计算范围') + ' m/s²';
  }

  function friction(input) {
    const [mu, n] = exact(input, ['摩擦因数', '正压力']);
    nonNegative(mu, '摩擦因数');
    nonNegative(n, '正压力');
    return '摩擦力 f = ' + fmt(mu * n, '摩擦力超出可计算范围') + ' N';
  }

  function lever(input) {
    const [f1, l1, l2] = exact(input, ['动力', '动力臂', '阻力臂']);
    nonNegative(f1, '动力');
    positive(l1, '动力臂');
    positive(l2, '阻力臂');
    return '阻力 F2 = ' + fmt(f1 * l1 / l2, '阻力超出可计算范围') + ' N';
  }

  function work(input) {
    const [f, s] = exact(input, ['力', '位移']);
    nonNegative(s, '位移');
    return '机械功 W = ' + fmt(f * s, '机械功超出可计算范围') + ' J';
  }

  add('mech-kinetic', 'eng', '动能计算', '按顺序输入质量 kg、速度 m/s，英文逗号分隔；公式 Ek = ½mv²', '2,3', { '计算': kinetic });
  add('mech-gravity-pe', 'eng', '重力势能', '按顺序输入质量 kg、重力加速度 m/s²、高度 m，英文逗号分隔；公式 Ep = mgh', '2,10,5', { '计算': gravityPe });
  add('mech-momentum', 'eng', '动量', '按顺序输入质量 kg、速度 m/s（可为负，表示反向），英文逗号分隔；公式 p = mv', '2,3', { '计算': momentum });
  add('mech-newton2', 'eng', '牛顿第二定律', '按顺序输入质量 kg、加速度 m/s²（可为负），英文逗号分隔；公式 F = ma', '2,3', { '计算': newton2 });
  add('mech-displacement', 'eng', '匀加速位移', '按顺序输入初速度 m/s、加速度 m/s²、时间 s，英文逗号分隔；公式 s = v₀t + ½at²', '0,2,3', { '计算': displacement });
  add('mech-spring', 'eng', '弹簧弹力', '按顺序输入劲度系数 N/m、形变量 m，英文逗号分隔；公式 F = kx', '100,0.05', { '计算': spring });
  add('mech-centripetal', 'eng', '向心加速度', '按顺序输入速度 m/s、半径 m，英文逗号分隔；公式 a = v²/r', '10,2', { '计算': centripetal });
  add('mech-friction', 'eng', '滑动摩擦力', '按顺序输入动摩擦因数（无量纲）、正压力 N，英文逗号分隔；公式 f = μN', '0.3,100', { '计算': friction });
  add('mech-lever', 'eng', '杠杆平衡', '按顺序输入动力 N、动力臂 m、阻力臂 m，英文逗号分隔；公式 F₁L₁ = F₂L₂', '10,2,1', { '计算': lever });
  add('mech-work', 'eng', '机械功', '输入沿位移方向的力分量 N、位移 m，英文逗号分隔；公式 W = Fs', '10,5', { '计算': work });
})();
