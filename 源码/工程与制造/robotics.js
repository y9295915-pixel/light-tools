/* robotics.js — 机器人运动学教学计算（20 项，cat=eng，id=robot-*）
 * 纯数学演算，不连接、不控制任何真实设备。
 * 依赖 calc.js 的全局 calc(id, 分类, 名称, 参数说明, 示例, fn)；输入为逗号分隔的有限数字。
 * 角度输入为度（°），逆时针为正；长度 m，时间 s，角速度输入 rad/s（输出另标 °/s）。
 */
;(()=>{
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;
  const sin = a => Math.sin(a * RAD);
  const cos = a => Math.cos(a * RAD);
  const atan2d = (y, x) => Math.atan2(y, x) * DEG;

  function fin(v, label) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error(label + ' 必须是有限数字');
    return v;
  }

  function closed(v, label, lo, hi) {
    fin(v, label);
    if (v < lo || v > hi) throw Error(label + ' 须在 ' + lo + '~' + hi + ' 之间');
    return v;
  }

  function openClosed(v, label, lo, hi) {
    fin(v, label);
    if (!(v > lo && v <= hi)) throw Error(label + ' 须在 (' + lo + ', ' + hi + '] 内');
    return v;
  }

  // 有效数字 8 位；极小的三角函数舍入误差归零；兜底非有限结果
  function g(v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw Error('计算结果超出可计算范围');
    if (Object.is(v, -0) || Math.abs(v) < 1e-12) v = 0;
    const r = Number(v.toPrecision(8));
    return String(r === 0 ? 0 : r);
  }

  // 归一化到 (-180, 180]
  function wrapDeg(a) {
    let r = ((a + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(r + 180) < 1e-12) r = 180;
    if (Math.abs(r) < 1e-12) r = 0;
    return r;
  }

  function len(v, label) { return openClosed(v, label, 0, 1000); }
  function angle(v, label) { return closed(v, label, -360, 360); }
  function coord(v, label) { return closed(v, label, -1e4, 1e4); }

  // 平面 2R 逆解：sign=1 肘部向上（θ2≥0），sign=-1 肘部向下（θ2≤0）
  function ik2(l1, l2, x, y, sign, where) {
    where = where || '目标点';
    const r = Math.hypot(x, y);
    const lo = Math.abs(l1 - l2), hi = l1 + l2;
    const tol = 1e-9 * Math.max(1, hi);
    if (!Number.isFinite(r) || r > hi + tol || r < lo - tol) {
      throw Error(where + '超出工作空间：可达半径 ' + g(lo) + '~' + g(hi) + ' m');
    }
    if (r <= tol && Math.abs(l1 - l2) <= tol) {
      throw Error(where + '位于原点且两连杆等长，逆解不唯一');
    }
    let c2 = (r * r - l1 * l1 - l2 * l2) / (2 * l1 * l2);
    c2 = Math.max(-1, Math.min(1, c2));
    const raw2 = sign * Math.acos(c2) * DEG;
    const q2 = wrapDeg(raw2);
    const q1 = wrapDeg(atan2d(y, x) - atan2d(l2 * sin(raw2), l1 + l2 * c2));
    return { q1, q2, phi: wrapDeg(q1 + q2) };
  }

  /* ---------- 1. 平面 2R 正解 ---------- */
  calc('robot-planar2-fk', 'eng', '平面2R机械臂正解',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],θ1 关节1角 ° [-360,360],θ2 关节2角 ° [-360,360]；x=l1cosθ1+l2cos(θ1+θ2)，y=l1sinθ1+l2sin(θ1+θ2)',
    '1,0.8,30,45', (l1, l2, a1, a2) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); angle(a1, '关节1角 θ1'); angle(a2, '关节2角 θ2');
      const t = a1 + a2;
      const x = l1 * cos(a1) + l2 * cos(t), y = l1 * sin(a1) + l2 * sin(t);
      return '末端位置 x = ' + g(x) + ' m，y = ' + g(y) + ' m；姿态角 φ = ' + g(wrapDeg(t)) +
        '°（θ1 = ' + g(a1) + '°，θ2 = ' + g(a2) + '°）';
    });

  /* ---------- 2. 平面 2R 逆解（肘部向上） ---------- */
  calc('robot-planar2-ik', 'eng', '平面2R逆解（肘部向上）',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],x 末端横坐标 m [-1e4,1e4],y 末端纵坐标 m [-1e4,1e4]；取 θ2∈[0°,180°]，可达条件 |l1−l2|≤√(x²+y²)≤l1+l2',
    '1,1,1,1', (l1, l2, x, y) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); coord(x, '末端横坐标 x'); coord(y, '末端纵坐标 y');
      const q = ik2(l1, l2, x, y, 1);
      return '肘部向上解：θ1 = ' + g(q.q1) + '°，θ2 = ' + g(q.q2) + '°；末端姿态 φ = ' +
        g(q.phi) + '°（从 +x 轴逆时针为正）';
    });

  /* ---------- 3. 平面 2R 逆解（肘部向下） ---------- */
  calc('robot-planar2-ik-flip', 'eng', '平面2R逆解（肘部向下）',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],x 末端横坐标 m [-1e4,1e4],y 末端纵坐标 m [-1e4,1e4]；取 θ2∈[-180°,0°]，可达条件 |l1−l2|≤√(x²+y²)≤l1+l2',
    '1,1,1,1', (l1, l2, x, y) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); coord(x, '末端横坐标 x'); coord(y, '末端纵坐标 y');
      const q = ik2(l1, l2, x, y, -1);
      return '肘部向下解：θ1 = ' + g(q.q1) + '°，θ2 = ' + g(q.q2) + '°；末端姿态 φ = ' +
        g(q.phi) + '°（从 +x 轴逆时针为正）';
    });

  /* ---------- 4. 平面 3R 正解 ---------- */
  calc('robot-planar3-fk', 'eng', '平面3R机械臂正解',
    'l1,l2,l3 三段连杆长度 m（均在 (0,1000]）,θ1,θ2,θ3 三个关节角 °（均在 [-360,360]）；末端位置为三段连杆矢量之和，姿态 φ=θ1+θ2+θ3',
    '1,0.8,0.5,30,45,-20', (l1, l2, l3, a1, a2, a3) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); len(l3, '连杆3长度 l3');
      angle(a1, '关节1角 θ1'); angle(a2, '关节2角 θ2'); angle(a3, '关节3角 θ3');
      const t12 = a1 + a2, t123 = t12 + a3;
      const x = l1 * cos(a1) + l2 * cos(t12) + l3 * cos(t123);
      const y = l1 * sin(a1) + l2 * sin(t12) + l3 * sin(t123);
      return '末端位置 x = ' + g(x) + ' m，y = ' + g(y) + ' m；姿态角 φ = ' + g(wrapDeg(t123)) +
        '°（θ1 = ' + g(a1) + '°，θ2 = ' + g(a2) + '°，θ3 = ' + g(a3) + '°）';
    });

  /* ---------- 5. 平面 3R 逆解（肘部向上） ---------- */
  calc('robot-planar3-ik', 'eng', '平面3R逆解（肘部向上）',
    'l1,l2,l3 三段连杆长度 m（均在 (0,1000]）,x 末端横坐标 m [-1e4,1e4],y 末端纵坐标 m [-1e4,1e4],φ 末端姿态角 ° [-360,360]；先由腕部 p−l3[cosφ,sinφ] 解 2R（肘部向上），再 θ3=φ−θ1−θ2',
    '1,0.8,0.5,1.359868858,1.682316683,55', (l1, l2, l3, x, y, phi) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); len(l3, '连杆3长度 l3');
      coord(x, '末端横坐标 x'); coord(y, '末端纵坐标 y'); angle(phi, '末端姿态角 φ');
      const xw = x - l3 * cos(phi), yw = y - l3 * sin(phi);
      const q = ik2(l1, l2, xw, yw, 1, '腕部');
      const q3 = wrapDeg(phi - q.q1 - q.q2);
      return '肘部向上解：θ1 = ' + g(q.q1) + '°，θ2 = ' + g(q.q2) + '°，θ3 = ' + g(q3) +
        '°；腕部位置 xw = ' + g(xw) + ' m，yw = ' + g(yw) + ' m（末端姿态 φ = ' + g(wrapDeg(phi)) + '°）';
    });

  /* ---------- 6. 差速轮运动学正解 ---------- */
  calc('robot-diff-kinematics', 'eng', '差速轮运动学正解',
    'r 驱动轮半径 m (0,10],b 左右轮中心距 m (0,10],ωL 左轮角速度 rad/s [-1000,1000],ωR 右轮角速度 rad/s [-1000,1000]；v=r(ωL+ωR)/2，ω=r(ωR−ωL)/b，右轮更快时逆时针为正',
    '0.05,0.3,10,20', (r, b, wl, wr) => {
      openClosed(r, '驱动轮半径 r', 0, 10); openClosed(b, '左右轮中心距 b', 0, 10);
      closed(wl, '左轮角速度 ωL', -1000, 1000); closed(wr, '右轮角速度 ωR', -1000, 1000);
      const vL = r * wl, vR = r * wr, v = (vL + vR) / 2, om = (vR - vL) / b;
      let tail;
      if (Math.abs(om) < 1e-12) tail = '角速度 ω = 0 rad/s（直线行驶，转弯半径 R = ∞）';
      else {
        const dir = om > 0 ? '逆时针' : '顺时针';
        tail = '角速度 ω = ' + g(om) + ' rad/s，转弯半径 R = ' + g(Math.abs(v / om)) + ' m（' +
          (Math.abs(v) < 1e-12 ? '原地' : '') + dir + '转向）';
      }
      return '车体线速度 v = ' + g(v) + ' m/s，' + tail + '；左轮线速度 vL = ' + g(vL) +
        ' m/s，右轮线速度 vR = ' + g(vR) + ' m/s';
    });

  /* ---------- 7. 差速轮运动学逆解 ---------- */
  calc('robot-diff-inverse', 'eng', '差速轮运动学逆解',
    'r 驱动轮半径 m (0,10],b 左右轮中心距 m (0,10],v 车体线速度 m/s [-100,100],ω 车体角速度 rad/s [-100,100]；ωL=(v−ωb/2)/r，ωR=(v+ωb/2)/r',
    '0.05,0.3,0.5,2', (r, b, v, om) => {
      openClosed(r, '驱动轮半径 r', 0, 10); openClosed(b, '左右轮中心距 b', 0, 10);
      closed(v, '车体线速度 v', -100, 100); closed(om, '车体角速度 ω', -100, 100);
      const wl = (v - om * b / 2) / r, wr = (v + om * b / 2) / r;
      return '左轮角速度 ωL = ' + g(wl) + ' rad/s，右轮角速度 ωR = ' + g(wr) +
        ' rad/s；轮速差 ωR−ωL = ' + g(wr - wl) + ' rad/s（v = ' + g(v) + ' m/s，ω = ' + g(om) + ' rad/s）';
    });

  /* ---------- 8. 差速轮圆弧位移 ---------- */
  calc('robot-diff-arc', 'eng', '差速轮圆弧位移',
    'r 驱动轮半径 m (0,10],b 轮距 m (0,10],ωL 左轮角速度 rad/s [-1000,1000],ωR 右轮角速度 rad/s [-1000,1000],t 行驶时间 s (0,1e5]；起始位于原点且车头沿 +x，恒轮速下按圆弧积分求 Δx、Δy、Δθ',
    '0.05,0.3,10,20,0.6', (r, b, wl, wr, t) => {
      openClosed(r, '驱动轮半径 r', 0, 10); openClosed(b, '左右轮中心距 b', 0, 10);
      closed(wl, '左轮角速度 ωL', -1000, 1000); closed(wr, '右轮角速度 ωR', -1000, 1000);
      openClosed(t, '行驶时间 t', 0, 1e5);
      const v = r * (wl + wr) / 2, om = r * (wr - wl) / b, dth = om * t;
      let dx, dy, tail;
      if (Math.abs(dth) < 1e-10) {
        dx = v * t; dy = 0;
        tail = '近似直线，R = ∞';
      } else {
        const R = v / om;
        dx = R * Math.sin(dth); dy = R * (1 - Math.cos(dth));
        tail = '圆弧半径 R = ' + g(Math.abs(R)) + ' m' + (Math.abs(R) < 1e-12 ? '，原地转向' : '');
      }
      return '起始沿 +x，历时 t = ' + g(t) + ' s 后：Δθ = ' + g(wrapDeg(dth * DEG)) +
        '°，Δx = ' + g(dx) + ' m，Δy = ' + g(dy) + ' m（车体坐标；' + tail + '）';
    });

  /* ---------- 9. 差速轮轮式里程计 ---------- */
  calc('robot-diff-odometry', 'eng', '差速轮轮式里程计',
    'x0,y0 初始位置 m [-1e4,1e4],θ0 初始航向角 ° [-360,360],r 轮半径 m (0,10],b 轮距 m (0,10],ΔφL,ΔφR 左右轮转角增量 rad [-1e6,1e6]；按恒曲率圆弧积分更新 (x,y,θ)',
    '0,0,0,0.05,0.3,10,20', (x0, y0, a0, r, b, dl, dr) => {
      coord(x0, '初始横坐标 x0'); coord(y0, '初始纵坐标 y0'); angle(a0, '初始航向角 θ0');
      openClosed(r, '驱动轮半径 r', 0, 10); openClosed(b, '左右轮中心距 b', 0, 10);
      closed(dl, '左轮转角增量 ΔφL', -1e6, 1e6); closed(dr, '右轮转角增量 ΔφR', -1e6, 1e6);
      const ds = r * (dl + dr) / 2, dth = r * (dr - dl) / b;
      let lx, ly;
      if (Math.abs(dth) < 1e-10) { lx = ds; ly = 0; }
      else { const R = ds / dth; lx = R * Math.sin(dth); ly = R * (1 - Math.cos(dth)); }
      const dx = lx * cos(a0) - ly * sin(a0), dy = lx * sin(a0) + ly * cos(a0);
      const x = x0 + dx, y = y0 + dy, a = wrapDeg(a0 + dth * DEG);
      return '位姿更新：x = ' + g(x) + ' m，y = ' + g(y) + ' m，θ = ' + g(a) +
        '°（Δθ = ' + g(wrapDeg(dth * DEG)) + '°，车体局部位移 Δx = ' + g(lx) + ' m，Δy = ' + g(ly) +
        ' m，总位移 Δs = ' + g(ds) + ' m）';
    });

  /* ---------- 10. 平面 2R 雅可比矩阵 ---------- */
  calc('robot-planar2-jacobian', 'eng', '平面2R雅可比矩阵',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],θ1 关节1角 ° [-360,360],θ2 关节2角 ° [-360,360]；J=[[−l1sinθ1−l2sin(θ1+θ2),−l2sin(θ1+θ2)],[l1cosθ1+l2cos(θ1+θ2),l2cos(θ1+θ2)]]，输出 det、可操作度、奇异值与条件数',
    '1,0.8,30,45', (l1, l2, a1, a2) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); angle(a1, '关节1角 θ1'); angle(a2, '关节2角 θ2');
      const t12 = a1 + a2;
      const a = -l1 * sin(a1) - l2 * sin(t12), b = -l2 * sin(t12);
      const c = l1 * cos(a1) + l2 * cos(t12), d = l2 * cos(t12);
      const det = a * d - b * c;
      const F = a * a + b * b + c * c + d * d;
      const disc = Math.sqrt(Math.max(0, F * F - 4 * det * det));
      const s1 = Math.sqrt(Math.max(0, (F + disc) / 2)), s2 = Math.sqrt(Math.max(0, (F - disc) / 2));
      const singular = s2 <= 1e-9 * s1;
      return 'J = [' + g(a) + ', ' + g(b) + '; ' + g(c) + ', ' + g(d) + ']；det(J) = ' + g(det) +
        '，可操作度 w = |det(J)| = ' + g(Math.abs(det)) + '，奇异值 σ1 = ' + g(s1) + '、σ2 = ' + g(s2) +
        '，条件数 κ = ' + (singular ? '∞（奇异位形）' : g(s1 / s2));
    });

  /* ---------- 11. 平面 2R 逆雅可比（关节速度） ---------- */
  calc('robot-planar2-jacobian-inv', 'eng', '平面2R逆雅可比',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],θ1 关节1角 ° [-360,360],θ2 关节2角 ° [-360,360],vx 末端x向速度 m/s [-100,100],vy 末端y向速度 m/s [-100,100]；由 q̇=J⁻¹[vx,vy]ᵀ 求关节角速度，奇异位形（θ2≈0°或±180°）报错',
    '1,0.8,30,45,0.2,0', (l1, l2, a1, a2, vx, vy) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); angle(a1, '关节1角 θ1'); angle(a2, '关节2角 θ2');
      closed(vx, '末端速度 vx', -100, 100); closed(vy, '末端速度 vy', -100, 100);
      const t12 = a1 + a2;
      const j11 = -l1 * sin(a1) - l2 * sin(t12), j12 = -l2 * sin(t12);
      const j21 = l1 * cos(a1) + l2 * cos(t12), j22 = l2 * cos(t12);
      const det = j11 * j22 - j12 * j21;
      if (Math.abs(det) <= 1e-9 * l1 * l2) throw Error('机械臂处于奇异位形（θ2 ≈ 0° 或 ±180°），雅可比不可逆');
      const q1 = (j22 * vx - j12 * vy) / det, q2 = (-j21 * vx + j11 * vy) / det;
      return '关节角速度：dθ1/dt = ' + g(q1 * DEG) + ' °/s，dθ2/dt = ' + g(q2 * DEG) +
        ' °/s（' + g(q1) + ' rad/s，' + g(q2) + ' rad/s）；末端速度 vx = ' + g(vx) +
        ' m/s，vy = ' + g(vy) + ' m/s';
    });

  /* ---------- 12. 平面 2R 静力矩 ---------- */
  calc('robot-planar2-static-torque', 'eng', '平面2R静力矩',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],θ1 关节1角 ° [-360,360],θ2 关节2角 ° [-360,360],Fx 末端x向外力 N [-1e5,1e5],Fy 末端y向外力 N [-1e5,1e5]；由 τ=JᵀF 求平衡外力所需关节静力矩',
    '1,0.8,30,45,10,0', (l1, l2, a1, a2, fx, fy) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); angle(a1, '关节1角 θ1'); angle(a2, '关节2角 θ2');
      closed(fx, '末端外力 Fx', -1e5, 1e5); closed(fy, '末端外力 Fy', -1e5, 1e5);
      const t12 = a1 + a2;
      const j11 = -l1 * sin(a1) - l2 * sin(t12), j12 = -l2 * sin(t12);
      const j21 = l1 * cos(a1) + l2 * cos(t12), j22 = l2 * cos(t12);
      const tau1 = j11 * fx + j21 * fy, tau2 = j12 * fx + j22 * fy;
      return '关节静力矩：τ1 = ' + g(tau1) + ' N·m，τ2 = ' + g(tau2) +
        ' N·m（τ = JᵀF，用于平衡末端外力 Fx = ' + g(fx) + ' N、Fy = ' + g(fy) + ' N）';
    });

  /* ---------- 13. 平面 3R 雅可比行列式 ---------- */
  calc('robot-planar3-jacobian-det', 'eng', '平面3R雅可比行列式',
    'l1 连杆1长度 m (0,1000],l2 连杆2长度 m (0,1000],θ2 关节2角 ° [-360,360]；平面 3R 机械臂任务空间 (x,y,φ) 的 3×3 雅可比行列式 det(J)=l1·l2·sinθ2，与 l3、θ1、θ3 无关',
    '1,0.8,45', (l1, l2, a2) => {
      len(l1, '连杆1长度 l1'); len(l2, '连杆2长度 l2'); angle(a2, '关节2角 θ2');
      const det = l1 * l2 * sin(a2), singular = Math.abs(sin(a2)) <= 1e-9;
      return '3R 平面臂雅可比行列式 det(J) = l1·l2·sinθ2 = ' + g(det) + '；' +
        (singular ? '奇异（θ2 = 0° 或 ±180°，末端不能产生任意 (vx, vy, ω)）'
          : '非奇异（奇异当且仅当 θ2 = 0° 或 ±180°；与 l3、θ1、θ3 无关）');
    });

  /* ---------- 14. 平面位姿合成 ---------- */
  calc('robot-pose-compose', 'eng', '平面位姿合成',
    'x1,y1 坐标系1原点位置 m [-1e4,1e4],θ1 坐标系1姿态角 ° [-360,360],x2,y2 坐标系2在坐标系1中的位置 m [-1e4,1e4],θ2 坐标系2相对姿态角 ° [-360,360]；T=T1·T2',
    '1,2,30,0.5,0,90', (x1, y1, a1, x2, y2, a2) => {
      coord(x1, '坐标系1横坐标 x1'); coord(y1, '坐标系1纵坐标 y1'); angle(a1, '坐标系1姿态角 θ1');
      coord(x2, '坐标系2横坐标 x2'); coord(y2, '坐标系2纵坐标 y2'); angle(a2, '坐标系2姿态角 θ2');
      const x = x1 + cos(a1) * x2 - sin(a1) * y2, y = y1 + sin(a1) * x2 + cos(a1) * y2;
      return '合成位姿：x = ' + g(x) + ' m，y = ' + g(y) + ' m，θ = ' + g(wrapDeg(a1 + a2)) +
        '°（T = T1·T2，T2 定义在坐标系 1 中）';
    });

  /* ---------- 15. 平面位姿求逆 ---------- */
  calc('robot-pose-inverse', 'eng', '平面位姿求逆',
    'x 原点横坐标 m [-1e4,1e4],y 原点纵坐标 m [-1e4,1e4],θ 姿态角 ° [-360,360]；T⁻¹=[Rᵀ,−Rᵀp]，旋转部分取 −θ',
    '1,2,30', (x, y, a) => {
      coord(x, '原点横坐标 x'); coord(y, '原点纵坐标 y'); angle(a, '姿态角 θ');
      const xi = -(cos(a) * x + sin(a) * y), yi = sin(a) * x - cos(a) * y;
      return '逆位姿 T⁻¹：x = ' + g(xi) + ' m，y = ' + g(yi) + ' m，θ = ' + g(wrapDeg(-a)) +
        '°（满足 T·T⁻¹ = I）';
    });

  /* ---------- 16. 平面相对位姿 ---------- */
  calc('robot-pose-relative', 'eng', '平面相对位姿',
    'x1,y1 坐标系1原点位置 m [-1e4,1e4],θ1 坐标系1姿态角 ° [-360,360],x2,y2 坐标系2原点位置 m [-1e4,1e4],θ2 坐标系2姿态角 ° [-360,360]；求 T=T1⁻¹·T2，即坐标系2在坐标系1中的位姿',
    '1,2,30,2,3,60', (x1, y1, a1, x2, y2, a2) => {
      coord(x1, '坐标系1横坐标 x1'); coord(y1, '坐标系1纵坐标 y1'); angle(a1, '坐标系1姿态角 θ1');
      coord(x2, '坐标系2横坐标 x2'); coord(y2, '坐标系2纵坐标 y2'); angle(a2, '坐标系2姿态角 θ2');
      const dx = x2 - x1, dy = y2 - y1;
      const x = cos(a1) * dx + sin(a1) * dy, y = -sin(a1) * dx + cos(a1) * dy;
      return '坐标系 2 在坐标系 1 中的位姿：x = ' + g(x) + ' m，y = ' + g(y) + ' m，θ = ' +
        g(wrapDeg(a2 - a1)) + '°（T = T1⁻¹·T2）';
    });

  /* ---------- 17. 局部点坐标变换 ---------- */
  calc('robot-point-transform', 'eng', '局部点坐标变换',
    'x,y 局部坐标系原点在世界系中的位置 m [-1e4,1e4],θ 局部坐标系姿态角 ° [-360,360],px,py 点在局部系中的坐标 m [-1e4,1e4]；Pw=p+R(θ)·pl',
    '1,2,30,1,0', (x, y, a, px, py) => {
      coord(x, '原点横坐标 x'); coord(y, '原点纵坐标 y'); angle(a, '姿态角 θ');
      coord(px, '局部点横坐标 px'); coord(py, '局部点纵坐标 py');
      const X = x + cos(a) * px - sin(a) * py, Y = y + sin(a) * px + cos(a) * py;
      return '世界坐标：X = ' + g(X) + ' m，Y = ' + g(Y) + ' m（局部点 (' + g(px) + ', ' + g(py) +
        ') m 经绕 θ 旋转并平移后得到）';
    });

  /* ---------- 18. ZYX 欧拉角转旋转矩阵 ---------- */
  calc('robot-rpy-matrix', 'eng', 'ZYX欧拉角转旋转矩阵',
    'roll 绕x轴转角 ° [-360,360],pitch 绕y轴转角 ° [-360,360],yaw 绕z轴转角 ° [-360,360]；R=Rz(yaw)·Ry(pitch)·Rx(roll)（内旋 ZYX，等价于先 roll 后 pitch 再 yaw 的外旋）',
    '30,0,90', (roll, pitch, yaw) => {
      angle(roll, '横滚角 roll'); angle(pitch, '俯仰角 pitch'); angle(yaw, '偏航角 yaw');
      const cr = cos(roll), sr = sin(roll), cp = cos(pitch), sp = sin(pitch), cy = cos(yaw), sy = sin(yaw);
      const r11 = cy * cp, r12 = cy * sp * sr - sy * cr, r13 = cy * sp * cr + sy * sr;
      const r21 = sy * cp, r22 = sy * sp * sr + cy * cr, r23 = sy * sp * cr - cy * sr;
      const r31 = -sp, r32 = cp * sr, r33 = cp * cr;
      return 'R = Rz(yaw)·Ry(pitch)·Rx(roll) = [' + g(r11) + ', ' + g(r12) + ', ' + g(r13) + '; ' +
        g(r21) + ', ' + g(r22) + ', ' + g(r23) + '; ' + g(r31) + ', ' + g(r32) + ', ' + g(r33) +
        ']（roll = ' + g(roll) + '°，pitch = ' + g(pitch) + '°，yaw = ' + g(yaw) + '°）';
    });

  /* ---------- 19. 四元数转 ZYX 欧拉角 ---------- */
  calc('robot-quat-euler', 'eng', '四元数转ZYX欧拉角',
    'qw 实部,qx,qy,qz 虚部（均为无量纲四元数分量 [-1e6,1e6]，范数须大于 0）；先归一化，再由 R=Rz(yaw)·Ry(pitch)·Rx(roll) 求 roll、pitch、yaw（°）；pitch=±90° 为万向锁',
    '0.5,0.5,0.5,0.5', (qw, qx, qy, qz) => {
      closed(qw, '四元数实部 qw', -1e6, 1e6); closed(qx, '四元数 x 分量 qx', -1e6, 1e6);
      closed(qy, '四元数 y 分量 qy', -1e6, 1e6); closed(qz, '四元数 z 分量 qz', -1e6, 1e6);
      const n = Math.hypot(qw, qx, qy, qz);
      if (!(n > 0)) throw Error('四元数范数须大于 0，不能全为零');
      const w = qw / n, x = qx / n, y = qy / n, z = qz / n;
      const sinp = 2 * (w * y - z * x);
      const gimbal = Math.abs(Math.abs(sinp) - 1) <= 1e-12;
      let roll, yaw;
      const pitch = gimbal ? (sinp > 0 ? 90 : -90) : Math.asin(Math.max(-1, Math.min(1, sinp))) * DEG;
      // pitch=+90° 时仅 yaw−roll 可确定；pitch=−90° 时仅 yaw+roll 可确定，均取 roll=0
      if (gimbal) { roll = 0; yaw = (sinp > 0 ? -2 : 2) * atan2d(x, w); }
      else {
        roll = atan2d(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
        yaw = atan2d(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
      }
      return '欧拉角（ZYX）：roll = ' + g(wrapDeg(roll)) + '°，pitch = ' + g(pitch) + '°，yaw = ' +
        g(wrapDeg(yaw)) + '°；归一化四元数 (qw, qx, qy, qz) = (' + g(w) + ', ' + g(x) + ', ' + g(y) +
        ', ' + g(z) + ')' + (gimbal ? '；万向锁：pitch = ±90°，取 roll = 0°，仅 yaw+roll 可确定' : '');
    });

  /* ---------- 20. 梯形速度规划 ---------- */
  calc('robot-trapezoid-profile', 'eng', '梯形速度规划',
    'D 目标位移 m (0,1e6],vmax 最大速度 m/s (0,1000],amax 最大加速度 m/s² [1e-4,1e4]；初末速度均为 0，对称加速/减速，D≥vmax²/amax 时为梯形，否则为三角形（达不到 vmax）',
    '10,2,1', (D, vmax, amax) => {
      openClosed(D, '目标位移 D', 0, 1e6); openClosed(vmax, '最大速度 vmax', 0, 1000);
      closed(amax, '最大加速度 amax', 1e-4, 1e4);
      const dCrit = vmax * vmax / amax;
      let ta, tc, vp, kind;
      if (D >= dCrit) {
        ta = vmax / amax; tc = (D - dCrit) / vmax; vp = vmax; kind = '梯形速度规划';
      } else {
        ta = Math.sqrt(D / amax); tc = 0; vp = amax * ta; kind = '三角形速度规划（位移不足，未达到 vmax）';
      }
      const T = 2 * ta + tc;
      return kind + '：加速时间 ta = ' + g(ta) + ' s，匀速时间 tc = ' + g(tc) + ' s，总时间 T = ' +
        g(T) + ' s；峰值速度 vp = ' + g(vp) + ' m/s（给定 vmax = ' + g(vmax) + ' m/s，amax = ' +
        g(amax) + ' m/s²）';
    });
})();
