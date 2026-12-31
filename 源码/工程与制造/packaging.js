// 包装结构与装箱计算：盒型展开、瓦楞纸板、缓冲防护、装箱排列
// 单位假设：尺寸 mm（缓冲章节用 cm），重量 kg，环压/ECT N/m，耐破 kPa，定量 g/m²，静应力 kPa，能量 J。
;(function () {
  'use strict';
  const root = typeof globalThis !== 'undefined' ? globalThis : this;
  const isMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  if (isMain) {
    root.add = (id, cat, name, desc, sample, actions) => (root.tools = root.tools || []).push({ id, cat, name, desc, sample, actions });
    if (typeof root.calc !== 'function')
      require('node:vm').runInThisContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '../界面与公共函数/calc.js'), 'utf8'));
  }

  const fmt = n => String(+n.toPrecision(10));
  function num(v, label, min, max, integer) {
    if (!Number.isFinite(v)) throw Error(label + '必须为有限数字');
    if (integer && !Number.isInteger(v)) throw Error(label + '必须为整数');
    if (v < min || v > max) throw Error(label + '需在 ' + min + '～' + max + ' 之间');
    return v;
  }
  const rng = (v, label, min, max) => num(v, label, min, max, false);
  const int = (v, label, min, max) => num(v, label, min, max, true);
  const box = (id, name, desc, sample, fn) => calc('box-' + id, 'office', name, desc, sample, fn);
  function grid(L, W, l, w, g) {
    const nx = Math.floor((L + g) / (l + g)), ny = Math.floor((W + g) / (w + g));
    if (nx > 400 || ny > 400) throw Error('箱内尺寸与单品尺寸差异过大，请缩小范围');
    return { nx, ny };
  }
  function dims(L, W, H, min, max) {
    rng(L, '长', min, max); rng(W, '宽', min, max); rng(H, '高', min, max);
  }
  const size2 = (L, W, min, max) => { rng(L, '箱内长', min, max); rng(W, '箱内宽', min, max); };

  // ---- 盒型展开与开料 ----
  box('unfold-rsc', 'RSC纸箱展开尺寸',
    '0201 开槽箱；参数：箱内长(mm),箱内宽(mm),箱内高(mm),粘口宽(mm)；展开宽=2(长+宽)+粘口，展开高=高+宽（上下摇盖各半宽）',
    '400,300,250,35', (L, W, H, glue) => {
      dims(L, W, H, 50, 3000); rng(glue, '粘口宽', 0, 100);
      if (glue > W) throw Error('粘口宽不能超过箱宽');
      return '展开 ' + fmt(2 * (L + W) + glue) + '×' + fmt(H + W) + ' mm（宽×高，含粘口 ' + glue + ' mm）';
    });

  box('flap-gap', 'RSC摇盖长度',
    '箱宽(mm),中缝间隙(mm)；两侧摇盖等长，各为 (箱宽-间隙)/2',
    '300,3', (W, gap) => {
      rng(W, '箱宽', 50, 3000); rng(gap, '中缝间隙', 0, 50);
      if (gap >= W) throw Error('中缝间隙必须小于箱宽');
      return '每片摇盖 ' + fmt((W - gap) / 2) + ' mm，中缝 ' + gap + ' mm';
    });

  box('unfold-tuck', '管式插舌盒展开尺寸',
    '两端各一片整盖加插舌；参数：盒长(mm),盒宽(mm),盒高(mm),插舌长(mm),粘口宽(mm)；展开宽=2(长+宽)+粘口，展开高=高+2(宽+插舌)',
    '120,80,160,20,12', (L, W, H, tuck, glue) => {
      dims(L, W, H, 20, 2000); rng(tuck, '插舌长', 0, 100); rng(glue, '粘口宽', 0, 60);
      return '展开 ' + fmt(2 * (L + W) + glue) + '×' + fmt(H + 2 * (W + tuck)) + ' mm（含粘口与双端插舌）';
    });

  box('sheet-yield', '纸板开料出片数',
    '原纸长(mm),原纸宽(mm),盒坯长(mm),盒坯宽(mm)；比较两种排向，取整齐裁切的最大片数',
    '1600,1200,600,450', (SL, SW, bL, bW) => {
      rng(SL, '原纸长', 50, 5000); rng(SW, '原纸宽', 50, 5000);
      rng(bL, '盒坯长', 20, 5000); rng(bW, '盒坯宽', 20, 5000);
      const a1 = Math.floor(SL / bL), b1 = Math.floor(SW / bW);
      const a2 = Math.floor(SL / bW), b2 = Math.floor(SW / bL);
      const n1 = a1 * b1, n2 = a2 * b2;
      if (!Math.max(n1, n2)) throw Error('盒坯尺寸超过原纸，无法裁切');
      return n1 >= n2
        ? '每张可裁 ' + n1 + ' 片（正向 ' + a1 + '×' + b1 + ' 排）'
        : '每张可裁 ' + n2 + ' 片（旋转 ' + a2 + '×' + b2 + ' 排）';
    });

  // ---- 瓦楞纸板与纸箱强度 ----
  box('board-ect', '实测边压强度 ECT', '试样最大压力 N,受压边长 mm', '500,100', (a,b) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);

      return fmt(a*1000/b) + ' N/m';
    });

  box('board-burst', '纸板耐破指数', '实测耐破压力 kPa,纸板定量 g/m²', '700,500', (a,b) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);

      return fmt(a/b) + ' kPa·m²/g';
    });

  box('board-thickness', '纸板平均厚度', '叠放实测总厚度 mm,张数（整数）', '42,10', (a,b) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);
      if(!Number.isInteger(b))throw Error('张数必须是整数');
      return fmt(a/b) + ' mm';
    });

  box('board-grammage', '瓦楞纸板定量',
    '外面纸(g/m²),内面纸(g/m²),芯纸(g/m²),瓦楞展开系数；定量=外+内+系数×芯',
    '200,180,120,1.5', (g1, g2, gm, k) => {
      rng(g1, '外面纸定量', 30, 600); rng(g2, '内面纸定量', 30, 600);
      rng(gm, '芯纸定量', 30, 600); rng(k, '瓦楞展开系数', 1, 2.5);
      return '纸板定量 ' + fmt(g1 + g2 + k * gm) + ' g/m²';
    });

  box('board-mass', '纸箱坯料净重', '净展开面积 m²,纸板定量 g/m²，不含胶带', '1.5,500', (a,b) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);

      return fmt(a*b) + ' g';
    });

  box('stack-safety', '堆码安全系数',
    '空箱抗压(N),单箱毛重(kg),堆码层数；系数=抗压/[毛重×9.81×(层数-1)]，仅作静载比值估算，不能据此确定安全堆码层数',
    '3800,12,5', (bct, weight, layers) => {
      rng(bct, '空箱抗压', 100, 100000); rng(weight, '单箱毛重', 0.1, 1000);
      int(layers, '堆码层数', 2, 20);
      return '堆码安全系数 ' + fmt(bct / (weight * 9.81 * (layers - 1))) + '（' + layers + ' 层）';
    });

  // ---- 缓冲包装 ----
  box('cushion-gap', '单侧缓冲间隙', '箱内宽 mm,居中放置的产品宽 mm', '300,260', (a,b) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);
      if(a<b)throw Error('产品宽度超过内宽');
      return fmt((a-b)/2) + ' mm';
    });

  box('cushion-wrap', '包裹后外径', '圆柱直径 mm,单层厚度 mm,包裹层数（整数）', '60,5,3', (a,b,c) => {
      rng(a,'第一项',0.001,1000000); rng(b,'第二项',0.001,1000000);
      int(c,'层数',1,1000);
      return fmt(a+2*b*c) + ' mm';
    });

  box('cushion-area', '缓冲垫最小承压面积',
    '产品重量(kg),材料许用静应力(kPa)；面积=重量×9.81/静应力，附等效方形边长',
    '8,4', (w, stress) => {
      rng(w, '产品重量', 0.1, 500); rng(stress, '许用静应力', 0.5, 500);
      const a = w * 98.1 / stress;
      return '承压面积至少 ' + fmt(a) + ' cm²（方形边长约 ' + fmt(Math.sqrt(a)) + ' cm）';
    });

  box('cushion-energy', '跌落冲击能量',
    '产品重量(kg),跌落高度(cm)；能量=重量×9.81×高度(m)',
    '8,60', (w, h) => {
      rng(w, '产品重量', 0.1, 500); rng(h, '跌落高度', 1, 300);
      return '冲击能量 ' + fmt(w * 9.81 * h / 100) + ' J';
    });

  box('void-ratio', '箱内空隙率',
    '箱内长(cm),箱内宽(cm),箱内高(cm),产品总体积(cm³)；空隙率=1-产品体积/箱容积',
    '40,30,25,18000', (L, W, H, v) => {
      dims(L, W, H, 1, 300); const boxV = L * W * H;
      rng(v, '产品体积', 0, boxV);
      return '空隙率 ' + fmt((1 - v / boxV) * 100) + '%，空隙体积 ' + fmt(boxV - v) + ' cm³';
    });

  box('wrap-length', '气泡膜十字缠绕用量',
    '产品长(cm),宽(cm),高(cm),缠绕组数；每组=2(长+宽)+2(宽+高)',
    '30,20,15,2', (L, W, H, n) => {
      dims(L, W, H, 1, 500); int(n, '缠绕组数', 1, 100);
      const per = 2 * (L + W) + 2 * (W + H);
      return '每组 ' + fmt(per) + ' cm，共需 ' + fmt(per * n / 100) + ' m';
    });

  // ---- 装箱排列 ----
  box('pack-grid', '单层整齐排列数',
    '箱内长(mm),箱内宽(mm),单品长(mm),单品宽(mm),间隙(mm)；不旋转，按行列向下取整',
    '400,300,80,60,5', (L, W, l, w, g) => {
      size2(L, W, 20, 5000); rng(l, '单品长', 1, L); rng(w, '单品宽', 1, W); rng(g, '间隙', 0, 50);
      const { nx, ny } = grid(L, W, l, w, g);
      return '每层 ' + (nx * ny) + ' 件（' + nx + ' 列 × ' + ny + ' 行）';
    });

  box('pack-rotate', '单层分区混排件数',
    '箱内长(mm),箱内宽(mm),单品长(mm),单品宽(mm),间隙(mm)；允许单品旋转90°，比较同向与按整列/整行分区混排',
    '400,300,80,60,5', (L, W, l, w, g) => {
      size2(L, W, 20, 5000); rng(l, '单品长', 1, L); rng(w, '单品宽', 1, W); rng(g, '间隙', 0, 50);
      const { nx, ny } = grid(L, W, l, w, g);
      const same = Math.max(nx * ny, Math.floor((L + g) / (w + g)) * Math.floor((W + g) / (l + g)));
      const p = l + g, q = w + g;
      const colA = Math.floor((W + g) / q), colB = Math.floor((W + g) / p);
      const rowA = Math.floor((L + g) / p), rowB = Math.floor((L + g) / q);
      let best = same;
      for (let a = 0; a * p <= L + g; a++) best = Math.max(best, a * colA + Math.floor((L + g - a * p) / q) * colB);
      for (let b = 0; b * q <= W + g; b++) best = Math.max(best, b * rowA + Math.floor((W + g - b * q) / p) * rowB);
      return '最多 ' + best + ' 件/层（同向最优 ' + same + ' 件，仅比较 90° 分区混排）';
    });

  box('pack-layers', '整箱可装件数与层数',
    '箱内长(mm),箱内宽(mm),箱内高(mm),单品长(mm),单品宽(mm),单品高(mm),间隙(mm)；不旋转整齐堆叠',
    '400,300,250,80,60,50,5', (L, W, H, l, w, h, g) => {
      dims(L, W, H, 20, 5000); rng(l, '单品长', 1, L); rng(w, '单品宽', 1, W);
      rng(h, '单品高', 1, H); rng(g, '间隙', 0, 50);
      const { nx, ny } = grid(L, W, l, w, g), nz = Math.floor((H + g) / (h + g));
      if (!nz) throw Error('单品高度超过箱内高度');
      return '每层 ' + (nx * ny) + ' 件 × ' + nz + ' 层 = ' + (nx * ny * nz) + ' 件';
    });

  box('pack-util', '装箱体积利用率',
    '箱内长(mm),箱内宽(mm),箱内高(mm),单品长(mm),单品宽(mm),单品高(mm),实际装入件数',
    '400,300,250,80,60,50,50', (L, W, H, l, w, h, n) => {
      dims(L, W, H, 20, 5000); rng(l, '单品长', 1, L); rng(w, '单品宽', 1, W);
      rng(h, '单品高', 1, H); int(n, '装入件数', 0, 100000);
      const boxV = L * W * H, used = n * l * w * h;
      if (used > boxV) throw Error('装入件数体积超过箱内容积');
      return '体积利用率 ' + fmt(used / boxV * 100) + '%，剩余空隙 ' + fmt((boxV - used) / 1e6) + ' L';
    });

  if (isMain) {
    const byId = Object.fromEntries(root.tools.map(t => [t.id, t]));
    let passed = 0, failed = 0;
    const run = (id, s) => byId['box-' + id].actions['计算'](s);
    const eq = (id, s, want) => {
      try {
        const got = run(id, s);
        if (String(got) !== want) throw Error('得到 ' + got + '，预期 ' + want);
        passed++;
      } catch (e) { failed++; console.error('FAIL ' + id + ' ' + s + ': ' + e.message); }
    };
    const throws = (id, s) => {
      try { run(id, s); failed++; console.error('FAIL ' + id + ' ' + s + ': 应报错'); }
      catch (e) { passed++; }
    };
    eq('unfold-rsc', '400,300,250,35', '展开 1435×550 mm（宽×高，含粘口 35 mm）');
    eq('flap-gap', '300,3', '每片摇盖 148.5 mm，中缝 3 mm');
    eq('unfold-tuck', '120,80,160,20,12', '展开 412×360 mm（含粘口与双端插舌）');
    eq('sheet-yield', '1600,1200,600,450', '每张可裁 6 片（旋转 3×2 排）');
    eq('board-ect', '500,100', '5000 N/m');
    eq('board-burst', '700,500', '1.4 kPa·m²/g');
    eq('board-thickness', '42,10', '4.2 mm');
    eq('board-grammage', '200,180,120,1.5', '纸板定量 560 g/m²');
    eq('board-mass', '1.5,500', '750 g');
    eq('stack-safety', '3800,12,5', '堆码安全系数 8.069996602（5 层）');
    eq('cushion-gap', '300,260', '20 mm');
    eq('cushion-wrap', '60,5,3', '90 mm');
    eq('cushion-area', '8,4', '承压面积至少 196.2 cm²（方形边长约 14.00714104 cm）');
    eq('cushion-energy', '8,60', '冲击能量 47.088 J');
    eq('void-ratio', '40,30,25,18000', '空隙率 40%，空隙体积 12000 cm³');
    eq('wrap-length', '30,20,15,2', '每组 170 cm，共需 3.4 m');
    eq('pack-grid', '400,300,80,60,5', '每层 16 件（4 列 × 4 行）');
    eq('pack-rotate', '400,300,80,60,5', '最多 20 件/层（同向最优 18 件，仅比较 90° 分区混排）');
    eq('pack-layers', '400,300,250,80,60,50,5', '每层 16 件 × 4 层 = 64 件');
    eq('pack-util', '400,300,250,80,60,50,50', '体积利用率 40%，剩余空隙 18 L');
    throws('unfold-rsc', '0,300,250,35');
    throws('board-ect', '500,0');
    throws('stack-safety', '3800,12,1');
    throws('cushion-wrap', '60,1,0.5');
    throws('void-ratio', '40,30,25,40000');
    throws('pack-layers', '400,300,250,80,60,300,5');
    throws('pack-util', '400,300,250,80,60,50,999');
    throws('pack-grid', '400,300,80,60,5,1');
    if (failed) { console.error('packaging.js 自测失败 ' + failed + '/' + (passed + failed)); process.exitCode = 1; }
    else console.log('packaging.js 自测通过 ' + passed + '/' + (passed + failed) + ' 项断言');
  }
})();
