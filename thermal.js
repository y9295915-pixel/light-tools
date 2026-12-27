(function () {
  'use strict';

  const R = 8.314462618;          // J/(mol·K)
  const SIGMA = 5.670374419e-8;  // W/(m²·K⁴)
  const WIEN_B = 2.897771955e-3; // m·K

  calc('th-heat', 'physics', '显热',
    'Q=m·c·ΔT，m kg，c J/(kg·K)，ΔT K；无相变',
    '2,4200,5', (m, c, dT) => {
      if (m <= 0 || c <= 0) throw Error('质量和比热须为正');
      return m * c * dT + ' J';
    });

  calc('th-latent', 'physics', '潜热',
    'Q=m·L，m kg，L J/kg；恒温相变',
    '1,334000', (m, L) => {
      if (m <= 0 || L <= 0) throw Error('质量和潜热须为正');
      return m * L + ' J';
    });

  calc('th-heating-time', 'physics', '加热时间',
    't=m·c·ΔT/P，m kg，c J/(kg·K)，ΔT K，P W；忽略散热',
    '2,4200,5,1000', (m, c, dT, P) => {
      if (m <= 0 || c <= 0 || P <= 0) throw Error('质量、比热和功率须为正');
      if (dT < 0) throw Error('温差不能为负');
      return m * c * dT / P + ' s';
    });

  calc('th-conduction', 'physics', '导热功率',
    'Φ=k·A·ΔT/d，k W/(m·K)，A m²，ΔT K，d m；一维稳态',
    '50,0.2,20,0.05', (k, A, dT, d) => {
      if (k <= 0 || A <= 0 || d <= 0) throw Error('导热系数、面积和厚度须为正');
      return k * A * dT / d + ' W';
    });

  calc('th-resistance', 'physics', '导热热阻',
    'R=d/(k·A)，d m，k W/(m·K)，A m²',
    '0.05,50,0.2', (d, k, A) => {
      if (d <= 0 || k <= 0 || A <= 0) throw Error('厚度、导热系数和面积须为正');
      return d / (k * A) + ' K/W';
    });

  calc('th-convection', 'physics', '对流换热',
    'Φ=h·A·ΔT，h W/(m²·K)，A m²，ΔT K',
    '10,2,30', (h, A, dT) => {
      if (h <= 0 || A <= 0) throw Error('换热系数和面积须为正');
      return h * A * dT + ' W';
    });

  calc('th-radiation', 'physics', '辐射换热',
    'P=ε·σ·A·(T⁴−T₀⁴)，ε 发射率，A m²，T、T₀ K',
    '0.8,1,400,300', (e, A, T, T0) => {
      if (e <= 0 || e > 1) throw Error('发射率须在 (0,1] 内');
      if (A <= 0) throw Error('面积须为正');
      if (T <= 0 || T0 <= 0) throw Error('热力学温度须为正');
      return e * SIGMA * A * (Math.pow(T, 4) - Math.pow(T0, 4)) + ' W';
    });

  calc('th-wien', 'physics', '维恩位移',
    'λmax=b/T，b=2.897771955×10⁻³ m·K，T K',
    '3000', (T) => {
      if (T <= 0) throw Error('温度须为正');
      return WIEN_B / T + ' m';
    });

  calc('th-cooling', 'physics', '牛顿冷却',
    'T(t)=Ta+(T0−Ta)·e^(−k·t)，T0、Ta、T 为 °C，k 1/s，t s',
    '100,20,0.1,10', (T0, Ta, k, t) => {
      if (T0 < Ta) throw Error('初温不能低于环境温度');
      if (k <= 0) throw Error('冷却系数须为正');
      if (t < 0) throw Error('时间不能为负');
      return Ta + (T0 - Ta) * Math.exp(-k * t) + ' °C';
    });

  calc('th-cooling-time', 'physics', '冷却时间',
    't=−ln((T−Ta)/(T0−Ta))/k，T0>Ta，T 介于 Ta 与 T0，°C、s',
    '100,20,30,0.1', (T0, Ta, T, k) => {
      if (T0 <= Ta) throw Error('初温须高于环境温度');
      if (T <= Ta || T > T0) throw Error('目标温度须高于环境温度且不高于初温');
      if (k <= 0) throw Error('冷却系数须为正');
      return -Math.log((T - Ta) / (T0 - Ta)) / k + ' s';
    });

  calc('th-diffusivity', 'physics', '热扩散率',
    'α=k/(ρ·c)，k W/(m·K)，ρ kg/m³，c J/(kg·K)',
    '0.6,1000,4200', (k, rho, c) => {
      if (k <= 0 || rho <= 0 || c <= 0) throw Error('导热系数、密度和比热须为正');
      return k / (rho * c) + ' m²/s';
    });

  calc('th-expansion', 'physics', '线膨胀',
    'ΔL=α·L·ΔT，α 1/K，L m，ΔT K',
    '0.000012,2,50', (alpha, L, dT) => {
      if (alpha <= 0 || L <= 0) throw Error('线膨胀系数和长度须为正');
      return alpha * L * dT + ' m';
    });

  calc('th-volume-expansion', 'physics', '体膨胀',
    'ΔV=β·V·ΔT，β 1/K，V m³，ΔT K',
    '0.0002,1,50', (beta, V, dT) => {
      if (beta <= 0 || V <= 0) throw Error('体膨胀系数和体积须为正');
      return beta * V * dT + ' m³';
    });

  calc('th-mixing', 'physics', '绝热混合终温',
    'T=(m1c1T1+m2c2T2)/(m1c1+m2c2)，m kg，c J/(kg·K)，T K；无相变、无散热',
    '2,4200,80,1,4200,20', (m1, c1, T1, m2, c2, T2) => {
      if (m1 <= 0 || m2 <= 0 || c1 <= 0 || c2 <= 0) throw Error('质量和比热须为正');
      return (m1 * c1 * T1 + m2 * c2 * T2) / (m1 * c1 + m2 * c2) + ' K';
    });

  calc('th-ideal-pressure', 'physics', '理想气体压强',
    'P=nRT/V，n mol，T K，V m³，R=8.314462618 J/(mol·K)',
    '1,300,0.024', (n, T, V) => {
      if (n <= 0 || T <= 0 || V <= 0) throw Error('物质的量、温度和体积须为正');
      return n * R * T / V + ' Pa';
    });

  calc('th-ideal-volume', 'physics', '理想气体体积',
    'V=nRT/P，n mol，T K，P Pa',
    '1,300,101325', (n, T, P) => {
      if (n <= 0 || T <= 0 || P <= 0) throw Error('物质的量、温度和压强须为正');
      return n * R * T / P + ' m³';
    });

  calc('th-ideal-density', 'physics', '理想气体密度',
    'ρ=P·M/(RT)，P Pa，M kg/mol，T K',
    '101325,0.029,300', (P, M, T) => {
      if (P <= 0 || M <= 0 || T <= 0) throw Error('压强、摩尔质量和温度须为正');
      return P * M / (R * T) + ' kg/m³';
    });

  calc('th-adiabatic-pressure', 'physics', '绝热膨胀压强',
    'P2=P1·(V1/V2)^γ，P Pa，V m³，γ 绝热指数；可逆绝热',
    '100000,1,2,1.4', (P1, V1, V2, g) => {
      if (P1 <= 0 || V1 <= 0 || V2 <= 0) throw Error('压强和体积须为正');
      if (g <= 1) throw Error('绝热指数须大于 1');
      return P1 * Math.pow(V1 / V2, g) + ' Pa';
    });

  calc('th-adiabatic-temp', 'physics', '绝热膨胀温度',
    'T2=T1·(V1/V2)^(γ−1)，T K，V m³，γ 绝热指数；可逆绝热',
    '300,1,2,1.4', (T1, V1, V2, g) => {
      if (T1 <= 0 || V1 <= 0 || V2 <= 0) throw Error('温度和体积须为正');
      if (g <= 1) throw Error('绝热指数须大于 1');
      return T1 * Math.pow(V1 / V2, g - 1) + ' K';
    });

  calc('th-thermal-stress', 'physics', '热应力',
    'σ=E·α·ΔT，E Pa，α 1/K，ΔT K；完全约束、线弹性',
    '200000000000,0.000012,50', (E, alpha, dT) => {
      if (E <= 0 || alpha <= 0) throw Error('弹性模量和线膨胀系数须为正');
      return E * alpha * dT + ' Pa';
    });
})();
