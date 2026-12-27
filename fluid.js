/* fluid.js - 流体力学计算（经典脚本 IIFE，调用父级全局 calc） */
(function () {
  'use strict';

  if (typeof calc !== 'function') throw new Error('缺少全局 calc 函数');

  const G = 9.80665;
  const PI = Math.PI;

  function positive(value, label) {
    if (!(value > 0)) throw new Error(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (!(value >= 0)) throw new Error(label + '不能为负数');
    return value;
  }

  function checked(value, label) {
    if (!Number.isFinite(value)) throw new Error(label + '计算结果超出可计算范围');
    return value;
  }

  function reynolds(rho, v, d, mu) {
    positive(rho, '密度');
    positive(v, '速度');
    positive(d, '直径');
    positive(mu, '动力黏度');
    return checked(rho * v * d / mu, '雷诺数');
  }

  function continuity(a1, v1, a2) {
    positive(a1, '截面1面积');
    nonNegative(v1, '截面1速度');
    positive(a2, '截面2面积');
    return checked(a1 * v1 / a2, '截面2速度');
  }

  function flowRate(a, v) {
    positive(a, '过流面积');
    nonNegative(v, '平均速度');
    return checked(a * v, '体积流量');
  }

  function bernoulli(rho, p1, v1, z1, v2, z2) {
    positive(rho, '密度');
    nonNegative(v1, '截面1速度');
    nonNegative(v2, '截面2速度');
    return checked(p1 + 0.5 * rho * (v1 * v1 - v2 * v2) + rho * G * (z1 - z2), '截面2压力');
  }

  function torricelli(h) {
    nonNegative(h, '液面与孔口高度差');
    return checked(Math.sqrt(2 * G * h), '出流速度');
  }

  function orifice(cd, a, dp, rho) {
    if (!(cd > 0 && cd <= 1)) throw new Error('流量系数必须大于 0 且不超过 1');
    positive(a, '孔口面积');
    nonNegative(dp, '孔口前后压差');
    positive(rho, '流体密度');
    return checked(cd * a * Math.sqrt(2 * dp / rho), '孔口出流流量');
  }

  function poiseuille(mu, l, q, r) {
    positive(mu, '动力黏度');
    positive(l, '管长');
    nonNegative(q, '体积流量');
    positive(r, '管半径');
    return checked(8 * mu * l * q / (PI * Math.pow(r, 4)), '层流压降');
  }

  function darcy(f, l, d, v, rho) {
    positive(f, '达西摩阻系数');
    positive(l, '管长');
    positive(d, '管径');
    nonNegative(v, '平均速度');
    positive(rho, '流体密度');
    return checked(f * (l / d) * rho * v * v / 2, '沿程压降');
  }

  function minorLoss(k, rho, v) {
    nonNegative(k, '局部阻力系数');
    positive(rho, '流体密度');
    nonNegative(v, '平均速度');
    return checked(k * rho * v * v / 2, '局部阻力压降');
  }

  function drag(cd, rho, a, v) {
    nonNegative(cd, '阻力系数');
    positive(rho, '流体密度');
    positive(a, '迎流面积');
    nonNegative(v, '来流速度');
    return checked(0.5 * cd * rho * a * v * v, '绕流阻力');
  }

  function lift(cl, rho, a, v) {
    positive(rho, '流体密度');
    positive(a, '参考面积');
    nonNegative(v, '来流速度');
    return checked(0.5 * cl * rho * a * v * v, '升力');
  }

  function stokesDrag(mu, r, v) {
    positive(mu, '动力黏度');
    positive(r, '球半径');
    nonNegative(v, '速度');
    return checked(6 * PI * mu * r * v, '斯托克斯阻力');
  }

  function stokesSettling(d, rhoP, rhoF, mu) {
    positive(d, '颗粒直径');
    positive(rhoP, '颗粒密度');
    positive(rhoF, '流体密度');
    if (!(rhoP > rhoF)) throw new Error('颗粒密度必须大于流体密度');
    positive(mu, '动力黏度');
    return checked(d * d * (rhoP - rhoF) * G / (18 * mu), '沉降速度');
  }

  function buoyancy(rho, v) {
    positive(rho, '流体密度');
    nonNegative(v, '排开体积');
    return checked(rho * G * v, '浮力');
  }

  function froude(v, l) {
    nonNegative(v, '流速');
    positive(l, '特征长度');
    return checked(v / Math.sqrt(G * l), '弗劳德数');
  }

  function mach(v, c) {
    nonNegative(v, '流速');
    positive(c, '当地声速');
    return checked(v / c, '马赫数');
  }

  function weber(rho, v, l, sigma) {
    positive(rho, '流体密度');
    nonNegative(v, '速度');
    positive(l, '特征长度');
    positive(sigma, '表面张力系数');
    return checked(rho * v * v * l / sigma, '韦伯数');
  }

  function pressureCoeff(p, pInf, rho, vInf) {
    positive(rho, '流体密度');
    positive(vInf, '远场速度');
    return checked((p - pInf) / (0.5 * rho * vInf * vInf), '压力系数');
  }

  function pumpPower(rho, q, h, eta) {
    positive(rho, '流体密度');
    nonNegative(q, '体积流量');
    nonNegative(h, '扬程');
    if (!(eta > 0 && eta <= 1)) throw new Error('泵效率必须大于 0 且不超过 1');
    return checked(rho * G * q * h / eta, '泵轴功率');
  }

  function manning(n, r, s) {
    positive(n, '曼宁糙率');
    positive(r, '水力半径');
    nonNegative(s, '水力坡度');
    return checked(Math.pow(r, 2 / 3) * Math.sqrt(s) / n, '曼宁流速');
  }

  calc('fl-re', 'physics', '雷诺数',
    '密度 kg/m³,速度 m/s,直径 m,动力黏度 Pa·s',
    '1000,1,0.1,0.001', reynolds);

  calc('fl-continuity', 'physics', '连续性方程出口速度（m/s）',
    '截面1面积 m²,截面1速度 m/s,截面2面积 m²',
    '0.01,2,0.005', continuity);

  calc('fl-flow-rate', 'physics', '体积流量（m³/s）',
    '过流面积 m²,平均速度 m/s',
    '0.00785398,2', flowRate);

  calc('fl-bernoulli', 'physics', '伯努利方程出口压力（Pa）',
    '密度 kg/m³,截面1压力 Pa,截面1速度 m/s,截面1高度 m,截面2速度 m/s,截面2高度 m（压力同一基准，取 g=9.80665 m/s²）',
    '1000,100000,1,0,2,5', bernoulli);

  calc('fl-torricelli', 'physics', '托里拆利出流速度（m/s）',
    '液面与孔口高度差 m（取 g=9.80665 m/s²）',
    '5', torricelli);

  calc('fl-orifice', 'physics', '孔口出流流量（m³/s）',
    '流量系数（无量纲，0<Cd≤1）,孔口面积 m²,孔口前后压差 Pa,流体密度 kg/m³',
    '0.62,0.001,10000,1000', orifice);

  calc('fl-poiseuille', 'physics', '泊肃叶层流压降（Pa）',
    '动力黏度 Pa·s,管长 m,体积流量 m³/s,管半径 m（层流、牛顿流体、不可压缩）',
    '0.001,1,0.0001,0.01', poiseuille);

  calc('fl-darcy', 'physics', '达西沿程压降（Pa）',
    '达西摩阻系数（无量纲）,管长 m,管径 m,平均速度 m/s,流体密度 kg/m³',
    '0.02,100,0.1,2,1000', darcy);

  calc('fl-minor-loss', 'physics', '局部阻力压降（Pa）',
    '局部阻力系数（无量纲）,流体密度 kg/m³,平均速度 m/s',
    '2,1000,3', minorLoss);

  calc('fl-drag', 'physics', '绕流阻力（N）',
    '阻力系数（无量纲）,流体密度 kg/m³,迎流面积 m²,来流速度 m/s',
    '0.47,1000,0.01,10', drag);

  calc('fl-lift', 'physics', '升力（N）',
    '升力系数（无量纲，可带符号）,流体密度 kg/m³,参考面积 m²,来流速度 m/s',
    '0.5,1.225,20,50', lift);

  calc('fl-stokes-drag', 'physics', '斯托克斯阻力（N）',
    '动力黏度 Pa·s,球半径 m,速度 m/s（Re≪1）',
    '0.001,0.005,0.01', stokesDrag);

  calc('fl-stokes-settling', 'physics', '斯托克斯沉降速度（m/s）',
    '颗粒直径 m,颗粒密度 kg/m³,流体密度 kg/m³,动力黏度 Pa·s（取 g=9.80665 m/s²，Re≪1）',
    '0.0001,2650,1000,0.001', stokesSettling);

  calc('fl-buoyancy', 'physics', '浮力（N）',
    '流体密度 kg/m³,排开体积 m³（取 g=9.80665 m/s²）',
    '1000,0.01', buoyancy);

  calc('fl-froude', 'physics', '弗劳德数',
    '流速 m/s,特征长度 m（取 g=9.80665 m/s²）',
    '3,2', froude);

  calc('fl-mach', 'physics', '马赫数',
    '流速 m/s,当地声速 m/s',
    '340,340', mach);

  calc('fl-weber', 'physics', '韦伯数',
    '流体密度 kg/m³,速度 m/s,特征长度 m,表面张力系数 N/m',
    '1000,1,0.1,0.0728', weber);

  calc('fl-pressure-coeff', 'physics', '压力系数',
    '局部静压 Pa,远场静压 Pa,流体密度 kg/m³,远场速度 m/s',
    '100000,101325,1.225,50', pressureCoeff);

  calc('fl-pump-power', 'physics', '泵轴功率（W）',
    '流体密度 kg/m³,体积流量 m³/s,扬程 m,泵效率（0<η≤1）（取 g=9.80665 m/s²）',
    '1000,0.02,20,0.75', pumpPower);

  calc('fl-manning', 'physics', '曼宁流速（m/s）',
    '曼宁糙率 n（s/m^(1/3)）,水力半径 m,水力坡度（无量纲）',
    '0.013,0.5,0.001', manning);
})();
