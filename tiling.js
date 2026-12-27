/* tiling.js - 瓷砖、地板、壁纸与墙面排版用料计算（40 项）
 * 回归轻工具既有约定：IIFE 内调用全局 add(id, 'life', 中文名, 说明, 示例, { 计算: 字符串 => 字符串 })。
 * 所有输入均为逗号分隔的有限数字（兼容全角逗号、顿号、分号），离线校验失败一律抛出中文错误。
 * 仅计算排版、片数、卷数、面积与用量，不含结构、承重、防水、防火、电气等施工安全建议。
 *
 * 单位约定：房间与瓷砖尺寸按 cm，地板按 m，缝宽/倒角/板厚按 mm（参数中逐项标注）；
 * 面积 m²，体积/砂浆 L，价格 元，重量 g 或 kg，角度 °；片数、卷数、箱数、根数等按题意向上取整。
 */
;(() => {
  'use strict'

  const local = {}
  const add = typeof globalThis.add === 'function'
    ? globalThis.add
    : function (id, cat, name, desc, sample, actions) { local[id] = actions }

  /* ---------- 公共输入解析与校验：所有报错均为中文 ---------- */
  const NUM = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/
  const fail = m => { throw Error(m) }

  function fmt(v, digits = 2) {
    if (typeof v !== 'number' || !Number.isFinite(v)) fail('计算结果超出可计算范围，请检查输入')
    const d = digits == null ? 2 : digits
    let s = v.toFixed(d)
    if (/^-0(?:\.0+)?$/.test(s)) s = '0'
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
    return s
  }

  function nums(s, labels) {
    const t = String(s == null ? '' : s).trim()
    if (!t) fail('输入不能为空')
    const parts = t.replace(/[，、;；]/g, ',').split(',')
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数字（' + labels.join('、') + '），实际 ' + parts.length + ' 个')
    }
    return parts.map((p, i) => {
      const tok = p.trim()
      if (!tok) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）不能为空')
      if (!NUM.test(tok)) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）不是有效数字：' + tok)
      const v = Number(tok)
      if (!Number.isFinite(v)) fail('第 ' + (i + 1) + ' 项（' + labels[i] + '）超出可计算范围')
      return v
    })
  }

  const range = (v, l, lo, hi) => {
    if (!(v >= lo && v <= hi)) fail(l + '必须在 ' + fmt(lo) + ' 至 ' + fmt(hi) + ' 之间')
    return v
  }
  const nonneg = (v, l, hi) => {
    if (!(v >= 0)) fail(l + '不能小于 0')
    if (hi != null && v > hi) fail(l + '不能大于 ' + fmt(hi))
    return v
  }
  const int = (v, l, lo, hi) => {
    if (!Number.isSafeInteger(v)) fail(l + '必须是整数')
    if (v < lo || v > hi) fail(l + '必须在 ' + lo + ' 至 ' + hi + ' 之间')
    return v
  }
  const up = x => Math.ceil(x - 1e-9)
  const gcd = (a, b) => { while (b) { const t = a % b; a = b; b = t } return a }

  /* ---------- 多边形与矩形相交面积（用于 45° 菱形斜铺逐格计数） ---------- */
  function clipPoly(poly, inside, cross) {
    const out = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      const ia = inside(a), ib = inside(b)
      if (ia) out.push(a)
      if (ia !== ib) out.push(cross(a, b))
    }
    return out
  }
  function polyArea(poly) {
    let sum = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]
      sum += a[0] * b[1] - b[0] * a[1]
    }
    return Math.abs(sum) / 2
  }
  function cellOverlapArea(poly, x0, y0, x1, y1) {
    let p = clipPoly(poly, q => q[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])])
    if (p.length < 3) return 0
    p = clipPoly(p, q => q[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])])
    if (p.length < 3) return 0
    p = clipPoly(p, q => q[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0])
    if (p.length < 3) return 0
    p = clipPoly(p, q => q[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1])
    if (p.length < 3) return 0
    return polyArea(p)
  }
  function oneDimRows(R, t, j) {
    // 从起铺边向另一端排：整砖 t、砖缝 j，返回行数与靠末端一块的可见宽度
    const pitch = t + j
    let rows = 0, full = 0, cut = 0, lastVisible = 0
    for (let k = 0; ; k++) {
      const start = k * pitch
      if (start >= R - 1e-9) break
      const vis = Math.min(t, R - start)
      if (vis <= 1e-9) break
      rows++
      lastVisible = vis
      if (vis >= t - 1e-9) full++
      else cut++
      if (rows > 100000) fail('排砖行数超过 100000 行，请检查尺寸单位（均为 cm）')
    }
    return { rows, full, cut, lastVisible }
  }

  /* =====================================================================
   * 一、瓷砖排版与用料（20 项）
   * ===================================================================== */

  /* ---------- 1. 地砖通缝排布与边砖 ---------- */
  add('tiling-tile-grid', 'life', '地砖通缝排布与边砖',
    '房间净长 cm,房间净宽 cm,砖长 cm,砖宽 cm,缝宽 mm；从一角起铺通缝，求列×行总片数、末列边砖宽 cm、末行边砖高 cm 与整砖/切砖片数',
    '360,300,60,60,2', {
      '计算': s => {
        const [L, W, tl, tw, joint] = nums(s, ['房间净长', '房间净宽', '砖长', '砖宽', '缝宽'])
        range(L, '房间净长', 10, 5000); range(W, '房间净宽', 10, 5000)
        range(tl, '砖长', 2, 500); range(tw, '砖宽', 2, 500); range(joint, '缝宽', 0, 30)
        const j = joint / 10
        const cols = up((L + j) / (tl + j)), rows = up((W + j) / (tw + j))
        if (cols * rows > 1000000) fail('排布片数超过 100 万片，请检查尺寸单位（房间与瓷砖均用 cm）')
        const lastW = L - (cols - 1) * (tl + j), lastH = W - (rows - 1) * (tw + j)
        const fullCols = lastW < tl - 1e-9 ? cols - 1 : cols
        const fullRows = lastH < tw - 1e-9 ? rows - 1 : rows
        const full = fullCols * fullRows, cut = cols * rows - full
        return '每行 ' + cols + ' 列 × ' + rows + ' 行 = ' + (cols * rows) + ' 片；末列边砖宽 ' + fmt(lastW, 2) +
          ' cm、末行边砖高 ' + fmt(lastH, 2) + ' cm；整砖 ' + full + ' 片、切砖 ' + cut + ' 片'
      }
    })

  /* ---------- 2. 地砖居中对称排布 ---------- */
  add('tiling-tile-centered', 'life', '地砖居中对称排布',
    '房间净长 cm,房间净宽 cm,砖长 cm,砖宽 cm,缝宽 mm；整砖网格居中后两侧/两端对称裁切，求列×行总片数、两侧边砖宽 cm、两端边砖高 cm 与整砖/切砖片数',
    '310,250,60,60,2', {
      '计算': s => {
        const [L, W, tl, tw, joint] = nums(s, ['房间净长', '房间净宽', '砖长', '砖宽', '缝宽'])
        range(L, '房间净长', 10, 5000); range(W, '房间净宽', 10, 5000)
        range(tl, '砖长', 2, 500); range(tw, '砖宽', 2, 500); range(joint, '缝宽', 0, 30)
        const j = joint / 10
        const cols = up((L + j) / (tl + j)), rows = up((W + j) / (tw + j))
        if (cols * rows > 1000000) fail('排布片数超过 100 万片，请检查尺寸单位（房间与瓷砖均用 cm）')
        const spanL = cols * tl + (cols - 1) * j, spanW = rows * tw + (rows - 1) * j
        const trimL = (spanL - L) / 2, trimW = (spanW - W) / 2
        if (trimL > tl / 2 + 1e-6 || trimW > tw / 2 + 1e-6) fail('居中排布计算异常，请检查输入尺寸')
        const cutL = trimL > 1e-9, cutW = trimW > 1e-9
        const edgeW = cols === 1 ? (cutL ? L : tl) : (cutL ? tl - trimL : tl)
        const edgeH = rows === 1 ? (cutW ? W : tw) : (cutW ? tw - trimW : tw)
        const midCols = cutL ? (cols === 1 ? 0 : cols - 2) : cols
        const midRows = cutW ? (rows === 1 ? 0 : rows - 2) : rows
        const full = midCols * midRows, total = cols * rows, cut = total - full
        const xText = cols === 1
          ? (cutL ? '单列边砖宽 ' + fmt(edgeW, 2) + ' cm（单砖两侧各裁掉 ' + fmt(trimL, 2) + ' cm）' : '单列整砖宽 ' + fmt(tl, 2) + ' cm')
          : (cutL ? '两侧边砖各宽 ' + fmt(edgeW, 2) + ' cm（每侧裁掉 ' + fmt(trimL, 2) + ' cm）' : '两侧边砖为整砖（宽 ' + fmt(tl, 2) + ' cm）')
        const yText = rows === 1
          ? (cutW ? '单行边砖高 ' + fmt(edgeH, 2) + ' cm（单砖两端各裁掉 ' + fmt(trimW, 2) + ' cm）' : '单行整砖高 ' + fmt(tw, 2) + ' cm')
          : (cutW ? '两端边砖各高 ' + fmt(edgeH, 2) + ' cm（每端裁掉 ' + fmt(trimW, 2) + ' cm）' : '两端边砖为整砖（高 ' + fmt(tw, 2) + ' cm）')
        return '每行 ' + cols + ' 列 × ' + rows + ' 行 = ' + total + ' 片；' + xText + '，' + yText +
          '；中部整砖 ' + full + ' 片、边角切砖 ' + cut + ' 片'
      }
    })

  /* ---------- 3. 45°菱形斜铺整砖与切砖 ---------- */
  add('tiling-tile-diamond', 'life', '45°菱形斜铺整砖与切砖',
    '房间净长 m,房间净宽 m,瓷砖边长 cm,破损备用率 %；瓷砖相对墙面旋转 45° 菱形斜铺（从房间一角起铺），逐格判断完整砖与边界切砖，给出整砖片数、切砖片数、合计片数 片 与含备用采购片数 片',
    '3.6,3.0,60,5', {
      '计算': s => {
        const [roomL, roomW, sideCm, waste] = nums(s, ['房间净长', '房间净宽', '瓷砖边长', '破损备用率'])
        range(roomL, '房间净长', 0.5, 30); range(roomW, '房间净宽', 0.5, 30)
        range(sideCm, '瓷砖边长', 5, 200); range(waste, '破损备用率', 0, 30)
        const W = roomL * 100, H = roomW * 100, side = sideCm, rt2 = Math.SQRT2
        // 旋转坐标：u=(x+y)/√2, v=(y-x)/√2；房间在 uv 平面内为平行四边形
        const poly = [[0, 0], [W / rt2, -W / rt2], [(W + H) / rt2, (H - W) / rt2], [H / rt2, H / rt2]]
        let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity
        for (const p of poly) {
          if (p[0] < umin) umin = p[0]; if (p[0] > umax) umax = p[0]
          if (p[1] < vmin) vmin = p[1]; if (p[1] > vmax) vmax = p[1]
        }
        const i0 = Math.floor(umin / side) - 1, i1 = Math.floor(umax / side) + 1
        const j0 = Math.floor(vmin / side) - 1, j1 = Math.floor(vmax / side) + 1
        if ((i1 - i0 + 1) * (j1 - j0 + 1) > 300000) {
          fail('房间过大或瓷砖边长过小，45° 斜铺待检查格数超过 30 万，请缩小范围')
        }
        const tileArea = side * side
        let full = 0, cut = 0
        for (let i = i0; i <= i1; i++) {
          for (let j = j0; j <= j1; j++) {
            const area = cellOverlapArea(poly, i * side, j * side, (i + 1) * side, (j + 1) * side)
            if (area <= 1e-7) continue
            if (area >= tileArea - 1e-6) full++
            else cut++
          }
        }
        const total = full + cut
        if (total < 1) fail('没有计算出有效瓷砖，请检查房间与瓷砖尺寸')
        const purchase = up(total * (1 + waste / 100))
        return '整砖 ' + full + ' 片，切砖 ' + cut + ' 片，合计 ' + total + ' 片；含 ' + fmt(waste, 1) +
          '% 破损备用需采购 ' + purchase + ' 片（按 45° 菱形斜铺、边界切砖计入）'
      }
    })

  /* ---------- 4. 地砖门中对缝起铺 ---------- */
  add('tiling-tile-door-center', 'life', '地砖门中对缝起铺',
    '房间净宽 cm,门洞中心距左墙 cm,砖宽 cm,缝宽 mm；以门洞中心线为一条砖缝中心向两侧排砖，求总片数、左侧/右侧片数 片 与左右墙边砖宽 cm',
    '360,100,60,2', {
      '计算': s => {
        const [W, doorPos, tile, joint] = nums(s, ['房间净宽', '门洞中心距左墙', '砖宽', '缝宽'])
        range(W, '房间净宽', 30, 5000); range(doorPos, '门洞中心距左墙', 1, 4999)
        if (!(doorPos < W)) fail('门洞中心距左墙必须小于房间净宽')
        range(tile, '砖宽', 5, 300); range(joint, '缝宽', 0, 30)
        if (doorPos < 1e-9 || W - doorPos < 1e-9) fail('门洞中心必须位于房间净宽范围内')
        const j = joint / 10, pitch = tile + j
        const left = -doorPos, right = W - doorPos
        const kMin = Math.floor((left - tile - j) / pitch) - 1
        const kMax = Math.ceil((right + tile + j) / pitch) + 1
        if (kMax - kMin > 20000) fail('排砖片数超过 2 万片，请检查尺寸单位（房间与瓷砖均用 cm）')
        let leftCount = 0, rightCount = 0, full = 0, cut = 0
        let firstVisible = 0, lastVisible = 0, found = false
        for (let k = kMin; k <= kMax; k++) {
          const a = k * pitch + j / 2, b = (k + 1) * pitch - j / 2
          const vis = Math.min(b, right) - Math.max(a, left)
          if (vis <= 1e-8) continue
          if (!found) { firstVisible = vis; found = true }
          lastVisible = vis
          if (k < 0) leftCount++; else rightCount++
          if (vis >= tile - 1e-8) full++; else cut++
        }
        const total = leftCount + rightCount
        if (!total) fail('没有排出有效瓷砖，请检查输入尺寸')
        return '共 ' + total + ' 片（左侧 ' + leftCount + ' 片、右侧 ' + rightCount + ' 片；整砖 ' + full +
          ' 片、切砖 ' + cut + ' 片）；靠左墙边砖宽 ' + fmt(firstVisible, 2) + ' cm，靠右墙边砖宽 ' +
          fmt(lastVisible, 2) + ' cm；砖缝中心距左墙 ' + fmt(doorPos, 2) + ' cm'
      }
    })

  /* ---------- 5. 墙砖腰线上下排砖 ---------- */
  add('tiling-tile-band-rows', 'life', '墙砖腰线上下排砖',
    '墙面净高 cm,腰线中心离地 cm,腰线宽 cm,墙砖高 cm,缝宽 mm；从腰线上下边缘分别向地面/顶面排砖，求腰线上下沿离地 cm 与上下整行/切行高度 cm',
    '260,110,8,30,2', {
      '计算': s => {
        const [H, center, band, tileH, joint] = nums(s, ['墙面净高', '腰线中心离地', '腰线宽', '墙砖高', '缝宽'])
        range(H, '墙面净高', 80, 600); range(center, '腰线中心离地', 1, 599); range(band, '腰线宽', 1, 60)
        range(tileH, '墙砖高', 5, 100); range(joint, '缝宽', 0, 30)
        const j = joint / 10
        const rawTop = center - band / 2, rawBottom = center + band / 2
        if (rawTop < -1e-9 || rawBottom > H + 1e-9) fail('腰线超出墙面净高范围，请检查中心高度与腰线宽')
        const lowerTop = Math.max(0, rawTop), upperBottom = Math.min(H, rawBottom)
        const lowerR = lowerTop, upperR = H - upperBottom
        const low = lowerR > 1e-9 ? oneDimRows(lowerR, tileH, j) : { rows: 0, full: 0, cut: 0, lastVisible: 0 }
        const upp = upperR > 1e-9 ? oneDimRows(upperR, tileH, j) : { rows: 0, full: 0, cut: 0, lastVisible: 0 }
        const sideText = (o, edgeName) => {
          if (!o.rows) return '无排砖空间'
          return o.rows + ' 行（' + o.full + ' 整行' + (o.cut ? ' + ' + o.cut + ' 切行' : '，无切行') +
            (o.cut ? '，靠' + edgeName + '边砖高 ' + fmt(o.lastVisible, 2) + ' cm' : '') + '）'
        }
        return '腰线下沿离地 ' + fmt(lowerTop, 2) + ' cm、上沿离地 ' + fmt(upperBottom, 2) + ' cm；腰线下 ' +
          sideText(low, '地') + '；腰线上 ' + sideText(upp, '顶') + '；腰线占高 ' + fmt(band, 2) + ' cm'
      }
    })

  /* ---------- 6. 六边形砖用量 ---------- */
  add('tiling-hex-tile', 'life', '六边形砖用量',
    '铺贴面积 m²,正六边形砖边长 cm,损耗率 %；单片面积按 (3√3/2)×边长² 计算，求单片面积 cm²、理论片数与含损耗采购片数 片',
    '12,10,8', {
      '计算': s => {
        const [area, side, waste] = nums(s, ['铺贴面积', '六边形砖边长', '损耗率'])
        range(area, '铺贴面积', 0.1, 10000); range(side, '六边形砖边长', 1, 50); range(waste, '损耗率', 0, 50)
        const hexArea = 3 * Math.sqrt(3) / 2 * side * side
        const exact = area * 10000 / hexArea
        const base = up(exact), purchase = up(exact * (1 + waste / 100))
        return '单片面积 ' + fmt(hexArea, 2) + ' cm²，理论需 ' + base + ' 片，含 ' + fmt(waste, 1) +
          '% 损耗需采购 ' + purchase + ' 片（多备 ' + (purchase - base) + ' 片）'
      }
    })

  /* ---------- 7. 六边形砖填缝剂 ---------- */
  add('tiling-hex-grout', 'life', '六边形砖填缝剂',
    '铺贴面积 m²,六边形砖边长 mm,缝宽 mm,缝深 mm,填缝剂密度 g/cm³；每条缝由两块砖均分，按每片 3 条边长估算砖缝总长 m 与填缝剂 kg',
    '12,100,3,4,1.6', {
      '计算': s => {
        const [area, sideMm, joint, depth, density] = nums(s, ['铺贴面积', '六边形砖边长', '缝宽', '缝深', '填缝剂密度'])
        range(area, '铺贴面积', 0.1, 5000); range(sideMm, '六边形砖边长', 5, 500)
        range(joint, '缝宽', 0.5, 20); range(depth, '缝深', 1, 30); range(density, '填缝剂密度', 0.8, 3)
        const aCm = sideMm / 10
        const hexArea = 3 * Math.sqrt(3) / 2 * aCm * aCm
        const pieces = up(area * 10000 / hexArea)
        const seamCm = 3 * aCm * pieces
        const seamM = seamCm / 100
        const volume = seamCm * (joint / 10) * (depth / 10)
        const kg = volume * density / 1000
        return '约需 ' + pieces + ' 片六边形砖，砖缝总长约 ' + fmt(seamM, 2) + ' m，填缝剂约 ' + fmt(kg, 3) +
          ' kg（未含损耗，边界缝未单独扣除）'
      }
    })

  /* ---------- 8. 马赛克网片用量 ---------- */
  add('tiling-mosaic', 'life', '马赛克网片用量',
    '铺贴面积 m²,单粒边长 mm,粒间缝宽 mm,网片边长 cm,损耗率 %；求每边粒数、每片网片粒数、理论网片数与含损耗采购网片数 片',
    '6,20,1,30,8', {
      '计算': s => {
        const [area, grainMm, gapMm, sheetCm, waste] = nums(s, ['铺贴面积', '单粒边长', '粒间缝宽', '网片边长', '损耗率'])
        range(area, '铺贴面积', 0.1, 5000); range(grainMm, '单粒边长', 5, 100); range(gapMm, '粒间缝宽', 0.5, 10)
        range(sheetCm, '网片边长', 10, 100); range(waste, '损耗率', 0, 50)
        const grain = grainMm / 10, gap = gapMm / 10
        const perSide = Math.floor((sheetCm + gap) / (grain + gap) + 1e-9)
        if (perSide < 1) fail('网片尺寸不足以排下 1 粒马赛克')
        const perSheet = perSide * perSide
        const exactSheets = area * 10000 / (sheetCm * sheetCm)
        const base = up(exactSheets), purchase = up(exactSheets * (1 + waste / 100))
        return '每边 ' + perSide + ' 粒、每片网片 ' + perSheet + ' 粒；理论需 ' + base + ' 片，含 ' +
          fmt(waste, 1) + '% 损耗需采购 ' + purchase + ' 片（共 ' + purchase * perSheet + ' 粒）'
      }
    })

  /* ---------- 9. 地砖波打线边框面积 ---------- */
  add('tiling-wave-border', 'life', '地砖波打线边框面积',
    '房间净长 m,房间净宽 m,波打线宽 cm；沿四周边框铺设，求边框面积 m²、内区尺寸 m、外/内/中心线周长 m',
    '5,4,15', {
      '计算': s => {
        const [L, W, bw] = nums(s, ['房间净长', '房间净宽', '波打线宽'])
        range(L, '房间净长', 0.5, 50); range(W, '房间净宽', 0.5, 50); range(bw, '波打线宽', 3, 100)
        const b = bw / 100
        if (!(b < Math.min(L, W) / 2)) fail('波打线宽度过大，必须小于房间短边的一半')
        const innerL = L - 2 * b, innerW = W - 2 * b
        const border = L * W - innerL * innerW
        const outerP = 2 * (L + W), innerP = 2 * (innerL + innerW), centerP = 2 * ((L - b) + (W - b))
        return '边框面积 ' + fmt(border, 2) + ' m²，内区 ' + fmt(innerL, 2) + ' × ' + fmt(innerW, 2) +
          ' m；外周长 ' + fmt(outerP, 2) + ' m，内周长 ' + fmt(innerP, 2) + ' m，中心线周长 ' + fmt(centerP, 2) + ' m'
      }
    })

  /* ---------- 10. 门槛石尺寸与面积 ---------- */
  add('tiling-threshold-stone', 'life', '门槛石尺寸与面积',
    '门洞宽 cm,墙厚 cm,门槛石数量 块,两侧各加宽 cm,损耗率 %；求每块门槛石长×宽 cm、单块面积 m²、合计面积 m² 与含损耗备料 m²',
    '90,24,3,5,10', {
      '计算': s => {
        const [doorW, wallT, count, extend, waste] = nums(s, ['门洞宽', '墙厚', '门槛石数量', '两侧各加宽', '损耗率'])
        range(doorW, '门洞宽', 30, 500); range(wallT, '墙厚', 8, 100); int(count, '门槛石数量', 1, 50)
        range(extend, '两侧各加宽', 0, 50); range(waste, '损耗率', 0, 50)
        const stoneL = doorW + 2 * extend, stoneW = wallT
        const single = stoneL * stoneW / 10000, total = single * count
        const purchase = total * (1 + waste / 100)
        return '每块 ' + fmt(stoneL, 1) + ' × ' + fmt(stoneW, 1) + ' cm，单块面积 ' + fmt(single, 4) +
          ' m²；' + count + ' 块合计 ' + fmt(total, 3) + ' m²，含 ' + fmt(waste, 1) + '% 损耗需备 ' + fmt(purchase, 3) + ' m²'
      }
    })

  /* ---------- 11. 对角拼花三角砖用量 ---------- */
  add('tiling-triangle-inlay', 'life', '对角拼花三角砖用量',
    '拼花面积 m²,瓷砖长 cm,瓷砖宽 cm,损耗率 %；每片瓷砖沿对角线切成 2 片全等三角形，求单片三角面积 cm²、需三角片数 片 与需原砖片数 片',
    '4,60,60,8', {
      '计算': s => {
        const [area, tl, tw, waste] = nums(s, ['拼花面积', '瓷砖长', '瓷砖宽', '损耗率'])
        range(area, '拼花面积', 0.1, 5000); range(tl, '瓷砖长', 5, 300); range(tw, '瓷砖宽', 5, 300); range(waste, '损耗率', 0, 50)
        const triArea = tl * tw / 2
        const exactTri = area * 10000 / triArea
        const triangles = up(exactTri * (1 + waste / 100))
        const parents = up(triangles / 2)
        return '单片三角面积 ' + fmt(triArea, 2) + ' cm²，理论需 ' + up(exactTri) + ' 片；含 ' + fmt(waste, 1) +
          '% 损耗需三角片 ' + triangles + ' 片，需原砖 ' + parents + ' 片（每片原砖出 2 片）'
      }
    })

  /* ---------- 12. 美缝剂支数 ---------- */
  add('tiling-grout-tube', 'life', '美缝剂支数',
    '砖缝总长 m,缝宽 mm,缝深 mm,美缝剂密度 g/cm³,每支净重 g；求美缝剂质量 kg 与所需支数 支（未含损耗）',
    '100,2,3,1.6,400', {
      '计算': s => {
        const [seamM, joint, depth, density, tubeG] = nums(s, ['砖缝总长', '缝宽', '缝深', '美缝剂密度', '每支净重'])
        range(seamM, '砖缝总长', 0.1, 50000); range(joint, '缝宽', 0.5, 20); range(depth, '缝深', 1, 30)
        range(density, '美缝剂密度', 0.8, 3); range(tubeG, '每支净重', 50, 2000)
        const volume = seamM * 100 * (joint / 10) * (depth / 10)
        const massG = volume * density
        const tubes = up(massG / tubeG)
        return '美缝剂约需 ' + fmt(massG / 1000, 3) + ' kg（' + fmt(massG, 1) + ' g），每支 ' +
          fmt(tubeG, 1) + ' g，需 ' + tubes + ' 支（未含损耗）'
      }
    })

  /* ---------- 13. 瓷砖砖缝总长 ---------- */
  add('tiling-seam-length', 'life', '瓷砖砖缝总长',
    '铺贴面积 m²,砖长 cm,砖宽 cm；按矩形砖通缝估算砖缝总长 m（未扣边界），可用于按米计价的美缝或填缝',
    '30,60,60', {
      '计算': s => {
        const [area, tl, tw] = nums(s, ['铺贴面积', '砖长', '砖宽'])
        range(area, '铺贴面积', 0.1, 20000); range(tl, '砖长', 2, 300); range(tw, '砖宽', 2, 300)
        const seamM = area * 10000 * (tl + tw) / (tl * tw) / 100
        return '砖缝总长约 ' + fmt(seamM, 2) + ' m（按 ' + fmt(area, 2) + ' m²、' + fmt(tl, 1) + '×' + fmt(tw, 1) + ' cm 矩形砖通缝估算）'
      }
    })

  /* ---------- 14. 墙地砖对缝周期 ---------- */
  add('tiling-wall-floor-joint', 'life', '墙地砖对缝周期',
    '地砖边长 mm,墙砖边长 mm（均为整数）,墙面净宽 mm；求墙地砖对缝周期 mm、每周期墙砖/地砖块数与整面墙对缝位置数 处（含起点）',
    '600,300,3600', {
      '计算': s => {
        const [floorMm, wallMm, wallWidth] = nums(s, ['地砖边长', '墙砖边长', '墙面净宽'])
        int(floorMm, '地砖边长', 20, 3000); int(wallMm, '墙砖边长', 20, 3000); int(wallWidth, '墙面净宽', 100, 100000)
        const period = floorMm / gcd(floorMm, wallMm) * wallMm
        if (period > 1000000) fail('对缝周期超过 1000000 mm，超出常见墙地砖模数范围')
        if (wallWidth < period) fail('墙面净宽小于对缝周期，无法形成完整对缝重复')
        const perPeriodWall = period / wallMm, perPeriodFloor = period / floorMm
        const hits = Math.floor(wallWidth / period) + 1
        return '对缝周期 ' + period + ' mm，每周期含墙砖 ' + perPeriodWall + ' 块、地砖 ' + perPeriodFloor +
          ' 块；墙面净宽 ' + wallWidth + ' mm 内对缝位置共 ' + hits + ' 处（含起点）'
      }
    })

  /* ---------- 15. 瓷砖实际损耗率审计 ---------- */
  add('tiling-tile-loss-audit', 'life', '瓷砖实际损耗率审计',
    '铺贴净面积 m²,采购片数 片,砖长 cm,砖宽 cm；按采购面积与净面积之差核算超出面积 m² 与实际损耗率 %（含裁切、破损与余料）',
    '48,180,60,60', {
      '计算': s => {
        const [netArea, pieces, tl, tw] = nums(s, ['铺贴净面积', '采购片数', '砖长', '砖宽'])
        range(netArea, '铺贴净面积', 0.1, 20000); int(pieces, '采购片数', 1, 1000000)
        range(tl, '砖长', 2, 300); range(tw, '砖宽', 2, 300)
        const bought = pieces * tl * tw / 10000
        if (bought < netArea - 1e-9) fail('采购瓷砖总面积 ' + fmt(bought, 2) + ' m² 小于铺贴净面积 ' + fmt(netArea, 2) + ' m²，请检查片数或砖尺寸')
        const extra = bought - netArea
        return '采购面积 ' + fmt(bought, 2) + ' m²，超出净面积 ' + fmt(extra, 2) + ' m²，实际损耗率 ' +
          fmt(extra / netArea * 100, 2) + '%'
      }
    })

  /* ---------- 16. 瓷砖排版损耗率核算 ---------- */
  add('tiling-layout-loss-rate', 'life', '瓷砖排版损耗率核算',
    '房间净长 cm,房间净宽 cm,砖长 cm,砖宽 cm,缝宽 mm；比较通缝排布片数与面积理论片数，求排布片数、理论片数、多出片数 片、排版损耗率 % 与切砖片数 片',
    '365,305,60,60,2', {
      '计算': s => {
        const [L, W, tl, tw, joint] = nums(s, ['房间净长', '房间净宽', '砖长', '砖宽', '缝宽'])
        range(L, '房间净长', 10, 5000); range(W, '房间净宽', 10, 5000)
        range(tl, '砖长', 2, 500); range(tw, '砖宽', 2, 500); range(joint, '缝宽', 0, 30)
        const j = joint / 10
        const cols = up((L + j) / (tl + j)), rows = up((W + j) / (tw + j))
        const total = cols * rows
        if (total > 1000000) fail('排布片数超过 100 万片，请检查尺寸单位（房间与瓷砖均用 cm）')
        const lastW = L - (cols - 1) * (tl + j), lastH = W - (rows - 1) * (tw + j)
        const fullCols = lastW < tl - 1e-9 ? cols - 1 : cols
        const fullRows = lastH < tw - 1e-9 ? rows - 1 : rows
        const cutPieces = total - fullCols * fullRows
        const roomArea = L * W / 10000, tileArea = tl * tw / 10000
        const theory = up(roomArea / tileArea)
        const layoutArea = total * tileArea
        const lossPct = (layoutArea - roomArea) / roomArea * 100
        return '通缝排布 ' + cols + ' 列 × ' + rows + ' 行 = ' + total + ' 片；面积理论 ' + theory +
          ' 片，多出 ' + (total - theory) + ' 片；排版损耗率 ' + fmt(lossPct, 2) + '%（切砖 ' + cutPieces + ' 片，未含破损）'
      }
    })

  /* ---------- 17. 瓷砖加工踢脚线片数 ---------- */
  add('tiling-skirt-strips', 'life', '瓷砖加工踢脚线片数',
    '房间周长 m,门洞总宽 m,踢脚线高度 cm,瓷砖长 cm,瓷砖宽 cm,损耗率 %；将瓷砖切成踢脚线条，求净长 m、每片砖可切条数、需条数 条 与需瓷砖片数 片',
    '28,3,10,60,60,5', {
      '计算': s => {
        const [perimeter, doorW, skirtH, tl, tw, waste] = nums(s, ['房间周长', '门洞总宽', '踢脚线高度', '瓷砖长', '瓷砖宽', '损耗率'])
        range(perimeter, '房间周长', 1, 500); range(doorW, '门洞总宽', 0, 499)
        if (!(doorW < perimeter)) fail('门洞总宽必须小于房间周长')
        range(skirtH, '踢脚线高度', 5, 40); range(tl, '瓷砖长', 20, 200); range(tw, '瓷砖宽', 20, 200); range(waste, '损耗率', 0, 50)
        const stripsPerTile = Math.floor(tw / skirtH + 1e-9)
        if (stripsPerTile < 1) fail('踢脚线高度大于瓷砖宽度，无法切出整条')
        const netLen = perimeter - doorW, stripLen = tl / 100
        const strips = up(netLen / stripLen * (1 + waste / 100))
        const tiles = up(strips / stripsPerTile)
        return '净踢脚线长 ' + fmt(netLen, 2) + ' m，每条长 ' + fmt(stripLen, 2) + ' m，每片砖可切 ' + stripsPerTile +
          ' 条；含 ' + fmt(waste, 1) + '% 损耗需 ' + strips + ' 条，需瓷砖 ' + tiles + ' 片'
      }
    })

  /* ---------- 18. 瓷砖粘结砂浆体积 ---------- */
  add('tiling-mortar-volume', 'life', '瓷砖粘结砂浆体积',
    '铺贴面积 m²,砂浆层厚 mm,损耗率 %,每袋干混砂浆可拌体积 L；按 1 m²×1 mm=1 L 求净体积 L、含损耗体积 L 与袋数 袋',
    '28,6,8,20', {
      '计算': s => {
        const [area, thick, waste, bagVol] = nums(s, ['铺贴面积', '砂浆层厚', '损耗率', '每袋可拌体积'])
        range(area, '铺贴面积', 0.1, 5000); range(thick, '砂浆层厚', 1, 50); range(waste, '损耗率', 0, 50); range(bagVol, '每袋可拌体积', 5, 100)
        const net = area * thick, need = net * (1 + waste / 100), bags = up(need / bagVol)
        return '砂浆净体积 ' + fmt(net, 2) + ' L，含 ' + fmt(waste, 1) + '% 损耗需 ' + fmt(need, 2) +
          ' L；每袋可拌 ' + fmt(bagVol, 1) + ' L，需 ' + bags + ' 袋'
      }
    })

  /* ---------- 19. 瓷砖阳角倒角与收边条 ---------- */
  add('tiling-chamfer-trim', 'life', '瓷砖阳角倒角与收边条',
    '阳角处数 处,每处高度 m,收边条单根长 m,收边条损耗率 %；每处阳角两块砖各磨一边，求阳角总长 m、倒角磨边总长 m、收边条净长/含损耗 m 与根数 根',
    '6,2.4,2.5,8', {
      '计算': s => {
        const [corners, height, trimLen, waste] = nums(s, ['阳角处数', '每处高度', '收边条单根长', '收边条损耗率'])
        int(corners, '阳角处数', 1, 200); range(height, '每处高度', 0.3, 20); range(trimLen, '收边条单根长', 0.5, 10); range(waste, '收边条损耗率', 0, 50)
        const cornerLen = corners * height
        const chamferLen = cornerLen * 2
        const need = cornerLen * (1 + waste / 100), roots = up(need / trimLen)
        return '阳角总长 ' + fmt(cornerLen, 2) + ' m，45° 倒角磨边总长 ' + fmt(chamferLen, 2) +
          ' m（每处两块砖各一边）；收边条净长 ' + fmt(cornerLen, 2) + ' m，含损耗需 ' + fmt(need, 2) +
          ' m，每根 ' + fmt(trimLen, 2) + ' m 需 ' + roots + ' 根'
      }
    })

  /* ---------- 20. 瓷砖找平器用量 ---------- */
  add('tiling-leveling-clips', 'life', '瓷砖找平器用量',
    '需铺瓷砖片数 片,每片使用找平器 个,每包数量 个,损耗率 %；求净需个数、含损耗个数、需买包数 包 与余量 个',
    '46,4,100,10', {
      '计算': s => {
        const [pieces, perTile, perPack, waste] = nums(s, ['需铺瓷砖片数', '每片使用找平器', '每包数量', '损耗率'])
        int(pieces, '需铺瓷砖片数', 1, 1000000); int(perTile, '每片使用找平器', 1, 20)
        int(perPack, '每包数量', 10, 10000); range(waste, '损耗率', 0, 50)
        const net = pieces * perTile
        const need = up(net * (1 + waste / 100))
        const packs = up(need / perPack)
        return '净需 ' + net + ' 个，含 ' + fmt(waste, 1) + '% 损耗需 ' + need + ' 个；每包 ' + perPack +
          ' 个，需买 ' + packs + ' 包（共 ' + packs * perPack + ' 个，余 ' + (packs * perPack - need) + ' 个）'
      }
    })

  /* =====================================================================
   * 二、地板排版、辅料与楼梯（9 项）
   * ===================================================================== */

  /* ---------- 21. 地板错缝排布与箱数 ---------- */
  add('tiling-floor-stagger', 'life', '地板错缝排布与箱数',
    '房间净长 m（沿板长方向）,房间净宽 m,地板长 m,地板宽 m,错缝等分数（2 或 3）,每箱片数 片,损耗率 %；按循环错缝逐排统计整板/切割板，求排数、排版片数、含损耗采购片数 片 与箱数 箱',
    '5,4,1.2,0.2,3,10,8', {
      '计算': s => {
        const [L, W, plankL, plankW, k, perBox, waste] = nums(s, ['房间净长', '房间净宽', '地板长', '地板宽', '错缝等分数', '每箱片数', '损耗率'])
        range(L, '房间净长', 0.5, 50); range(W, '房间净宽', 0.5, 50)
        range(plankL, '地板长', 0.3, 3); range(plankW, '地板宽', 0.05, 0.5)
        int(k, '错缝等分数', 2, 3); int(perBox, '每箱片数', 1, 100); range(waste, '损耗率', 0, 30)
        if (k !== 2 && k !== 3) fail('错缝等分数只能是 2（二分之一错缝）或 3（三分之一错缝）')
        const rows = up(W / plankW)
        if (rows > 5000) fail('排数超过 5000 排，请检查地板宽与房间宽单位（均为 m）')
        let layoutPieces = 0, fullPieces = 0, cutPieces = 0, rowPiecesMax = 0, rowPiecesMin = Infinity
        for (let r = 0; r < rows; r++) {
          const sLen = ((r % k) / k) * plankL
          let pieces, full, cut
          if (sLen <= 1e-9) {
            full = Math.floor(L / plankL + 1e-9)
            const tail = L - full * plankL
            cut = tail > 1e-6 ? 1 : 0
            pieces = full + cut
          } else {
            const rem = L - sLen
            if (rem <= 1e-9) { pieces = 1; full = 0; cut = 1 }
            else {
              full = Math.floor(rem / plankL + 1e-9)
              const tail = rem - full * plankL
              cut = 1 + (tail > 1e-6 ? 1 : 0)
              pieces = cut + full
            }
          }
          layoutPieces += pieces; fullPieces += full; cutPieces += cut
          if (pieces > rowPiecesMax) rowPiecesMax = pieces
          if (pieces < rowPiecesMin) rowPiecesMin = pieces
          if (layoutPieces > 1000000) fail('排版片数超过 100 万片，请检查尺寸单位（房间与地板均用 m）')
        }
        const purchase = up(layoutPieces * (1 + waste / 100))
        const boxes = up(purchase / perBox)
        return '共 ' + rows + ' 排（错缝 1/' + k + '），每排 ' + rowPiecesMin + (rowPiecesMax !== rowPiecesMin ? '–' + rowPiecesMax : '') +
          ' 片；排版需 ' + layoutPieces + ' 片（整板 ' + fullPieces + ' 片、切割 ' + cutPieces + ' 片）；含 ' +
          fmt(waste, 1) + '% 损耗采购 ' + purchase + ' 片，每箱 ' + perBox + ' 片需 ' + boxes + ' 箱'
      }
    })

  /* ---------- 22. 地板防潮垫卷数 ---------- */
  add('tiling-floor-underlay', 'life', '地板防潮垫卷数',
    '房间净长 m,净宽 m,防潮垫卷宽 m,卷长 m,相邻搭接 cm,端部余量 cm；按卷宽减搭接逐条铺设，求条数、每条长 m、总长 m、卷数 卷、余料 m 与条间胶带约 m',
    '5,4,1.2,20,10,5', {
      '计算': s => {
        const [L, W, rollW, rollL, overlapCm, endCm] = nums(s, ['房间净长', '房间净宽', '防潮垫卷宽', '卷长', '相邻搭接', '端部余量'])
        range(L, '房间净长', 0.5, 50); range(W, '房间净宽', 0.5, 50)
        range(rollW, '防潮垫卷宽', 0.5, 3); range(rollL, '卷长', 5, 100)
        range(overlapCm, '相邻搭接', 2, 30); nonneg(endCm, '端部余量', 50)
        const usable = rollW * 100 - overlapCm
        if (!(usable > 0)) fail('相邻搭接必须小于防潮垫卷宽')
        const strips = up(W * 100 / usable)
        if (strips > 5000) fail('防潮垫条数超过 5000 条，请检查卷宽与搭接单位')
        const stripLen = L + endCm / 100, totalLen = strips * stripLen
        const rolls = up(totalLen / rollL), used = rolls * rollL
        const tape = (strips - 1) * L
        return '需 ' + strips + ' 条，每条长 ' + fmt(stripLen, 2) + ' m，总长 ' + fmt(totalLen, 2) + ' m；每卷 ' +
          fmt(rollL, 1) + ' m 需 ' + rolls + ' 卷（余料 ' + fmt(used - totalLen, 2) + ' m），条间胶带约 ' + fmt(tape, 1) + ' m'
      }
    })

  /* ---------- 23. 楼梯踏步地板用量 ---------- */
  add('tiling-floor-stair-treads', 'life', '楼梯踏步地板用量',
    '踏步级数 级,踏步宽 cm,踏面深 cm,立板高 cm,前缘探出 cm,地板板长 cm,板宽 cm,损耗率 %；求踏面面积 m²、立板面积 m²、合计面积 m² 与含损耗地板片数 片',
    '14,100,28,18,2,120,20,8', {
      '计算': s => {
        const [steps, width, treadD, riserH, nosing, plankL, plankW, waste] = nums(s,
          ['踏步级数', '踏步宽', '踏面深', '立板高', '前缘探出', '地板板长', '板宽', '损耗率'])
        int(steps, '踏步级数', 1, 120); range(width, '踏步宽', 40, 300); range(treadD, '踏面深', 15, 60); range(riserH, '立板高', 10, 40)
        nonneg(nosing, '前缘探出', 10); range(plankL, '地板板长', 30, 300); range(plankW, '板宽', 5, 60); range(waste, '损耗率', 0, 40)
        const topArea = steps * width * (treadD + nosing) / 10000
        const riserArea = steps * width * riserH / 10000
        const totalArea = topArea + riserArea
        const exactPlanks = totalArea * 10000 / (plankL * plankW)
        const planks = up(exactPlanks * (1 + waste / 100))
        const boughtArea = planks * plankL * plankW / 10000
        return '踏面 ' + fmt(topArea, 2) + ' m²、立板 ' + fmt(riserArea, 2) + ' m²，合计 ' + fmt(totalArea, 2) +
          ' m²；理论需 ' + fmt(exactPlanks, 2) + ' 片，含 ' + fmt(waste, 1) + '% 损耗需地板 ' + planks +
          ' 片（约 ' + fmt(boughtArea, 2) + ' m²）'
      }
    })

  /* ---------- 24. 地板龙骨排布用量 ---------- */
  add('tiling-floor-joist', 'life', '地板龙骨排布用量',
    '房间净长 m,净宽 m,龙骨中心间距 m,龙骨单根长 m,损耗率 %；从一侧边按间距排至另一侧，求龙骨根数 根、净总长 m、含损耗总长 m 与需购根数 根',
    '5,4,0.4,4,5', {
      '计算': s => {
        const [L, W, spacing, pieceLen, waste] = nums(s, ['房间净长', '房间净宽', '龙骨中心间距', '龙骨单根长', '损耗率'])
        range(L, '房间净长', 0.5, 50); range(W, '房间净宽', 0.5, 50)
        range(spacing, '龙骨中心间距', 0.2, 1.5); range(pieceLen, '龙骨单根长', 1, 6); range(waste, '损耗率', 0, 30)
        const rows = Math.floor(W / spacing + 1e-9) + 1
        if (rows > 1000) fail('龙骨排数超过 1000 排，请检查龙骨间距与房间净宽')
        const netLen = rows * L, needLen = netLen * (1 + waste / 100)
        const pieces = up(needLen / pieceLen)
        return '龙骨 ' + rows + ' 根，净总长 ' + fmt(netLen, 2) + ' m；含 ' + fmt(waste, 1) + '% 损耗需 ' +
          fmt(needLen, 2) + ' m，单根 ' + fmt(pieceLen, 2) + ' m 需购 ' + pieces + ' 根（余料 ' +
          fmt(pieces * pieceLen - needLen, 2) + ' m）'
      }
    })

  /* ---------- 25. 人字拼地板左右手板箱数 ---------- */
  add('tiling-floor-herringbone', 'life', '人字拼地板左右手板箱数',
    '房间净面积 m²,地板长 cm,地板宽 cm,损耗率 %,每箱片数 片（同手性）；左右手板按 1:1 配套、分箱包装，求含损耗需板片数、左右手各需片数 片、左手箱数/右手箱数 箱 与总箱数 箱',
    '20,60,12,12,20', {
      '计算': s => {
        const [area, plankL, plankW, waste, perBox] = nums(s, ['房间净面积', '地板长', '地板宽', '损耗率', '每箱片数'])
        range(area, '房间净面积', 0.5, 5000); range(plankL, '地板长', 20, 300); range(plankW, '地板宽', 3, 60)
        range(waste, '损耗率', 0, 40); int(perBox, '每箱片数', 2, 100)
        const exact = area * 10000 / (plankL * plankW)
        const purchase = up(exact * (1 + waste / 100))
        const eachHand = up(purchase / 2)
        const boxesEach = up(eachHand / perBox)
        const totalBoxes = boxesEach * 2, actual = totalBoxes * perBox
        return '理论需 ' + fmt(exact, 2) + ' 片，含 ' + fmt(waste, 1) + '% 损耗需 ' + purchase +
          ' 片；左右手各 ' + eachHand + ' 片，每箱 ' + perBox + ' 片，需左手 ' + boxesEach + ' 箱 + 右手 ' +
          boxesEach + ' 箱 = 共 ' + totalBoxes + ' 箱（实得 ' + actual + ' 片，左右各 ' + boxesEach * perBox + ' 片）'
      }
    })

  /* ---------- 26. 地面找平砂浆袋数 ---------- */
  add('tiling-floor-leveling', 'life', '地面找平砂浆袋数',
    '房间长 m,房间宽 m,找平厚度 mm,每毫米每平方米用量 kg,损耗率 %,每袋重量 kg；求地面面积 m²、净用料 kg、含损耗用料 kg 与需购袋数 袋',
    '5,4,20,1.6,8,25', {
      '计算': s => {
        const [L, W, thick, rate, waste, bagKg] = nums(s, ['房间长', '房间宽', '找平厚度', '每毫米每平方米用量', '损耗率', '每袋重量'])
        range(L, '房间长', 0.5, 50); range(W, '房间宽', 0.5, 50); range(thick, '找平厚度', 1, 100)
        range(rate, '每毫米每平方米用量', 0.1, 10); range(waste, '损耗率', 0, 50); range(bagKg, '每袋重量', 5, 100)
        const area = L * W, netKg = area * thick * rate, needKg = netKg * (1 + waste / 100), bags = up(needKg / bagKg)
        return '地面面积 ' + fmt(area, 2) + ' m²，净用料 ' + fmt(netKg, 2) + ' kg，含 ' + fmt(waste, 1) +
          '% 损耗需 ' + fmt(needKg, 2) + ' kg；每袋 ' + fmt(bagKg, 1) + ' kg，需 ' + bags + ' 袋'
      }
    })

  /* ---------- 27. 地板余料改踢脚线可做长度 ---------- */
  add('tiling-floor-leftover-skirting', 'life', '地板余料改踢脚线可做长度',
    '余料地板片数 片,地板长 m,地板宽 cm,踢脚线高度 cm,需要踢脚线总长 m；每片余料沿宽度切条，求每片可切条数、可做条数、可做总长 m 与富余/缺口 m',
    '6,1.2,20,8,12', {
      '计算': s => {
        const [pieces, plankL, plankW, skirtH, needed] = nums(s, ['余料地板片数', '地板长', '地板宽', '踢脚线高度', '需要踢脚线总长'])
        int(pieces, '余料地板片数', 1, 1000); range(plankL, '地板长', 0.3, 3); range(plankW, '地板宽', 5, 50)
        range(skirtH, '踢脚线高度', 3, 30); range(needed, '需要踢脚线总长', 0.1, 500)
        const per = Math.floor(plankW / skirtH + 1e-9)
        if (per < 1) fail('地板宽度不足踢脚线高度，无法切出整条')
        const strips = pieces * per, totalLen = strips * plankL, diff = totalLen - needed
        return '每片可切 ' + per + ' 条，共 ' + strips + ' 条，可做踢脚线 ' + fmt(totalLen, 2) + ' m；需要 ' +
          fmt(needed, 2) + ' m，' + (diff >= -1e-9 ? '富余 ' + fmt(Math.max(0, diff), 2) + ' m' : '缺少 ' + fmt(-diff, 2) + ' m')
      }
    })

  /* ---------- 28. 地板错缝比例校核 ---------- */
  add('tiling-floor-stagger-ratio', 'life', '地板错缝比例校核',
    '地板长 cm,相邻两排起始错位 cm；取错位与（板长−错位）的较小值作为最小端缝净距，求最小端缝净距 cm 与有效错缝率 %',
    '120,40', {
      '计算': s => {
        const [plankL, offset] = nums(s, ['地板长', '相邻两排起始错位'])
        range(plankL, '地板长', 30, 300); range(offset, '相邻两排起始错位', 0, 299)
        if (!(offset < plankL)) fail('相邻两排起始错位必须小于地板长度')
        const clear = Math.min(offset, plankL - offset)
        return '相邻排端缝最小净距 ' + fmt(clear, 2) + ' cm，有效错缝率 ' + fmt(clear / plankL * 100, 2) + '%'
      }
    })

  /* ---------- 29. 地板箱价折算平米价 ---------- */
  add('tiling-floor-box-price', 'life', '地板箱价折算平米价',
    '每箱价格 元,每箱片数 片,地板长 m,地板宽 m；求每箱面积 m²、折合每平方米价格 元/m² 与每片价格 元',
    '298,10,1.2,0.2', {
      '计算': s => {
        const [price, perBox, plankL, plankW] = nums(s, ['每箱价格', '每箱片数', '地板长', '地板宽'])
        range(price, '每箱价格', 1, 100000); int(perBox, '每箱片数', 1, 100)
        range(plankL, '地板长', 0.3, 3); range(plankW, '地板宽', 0.05, 0.5)
        const boxArea = perBox * plankL * plankW
        return '每箱面积 ' + fmt(boxArea, 3) + ' m²，折合 ' + fmt(price / boxArea, 2) + ' 元/m²，每片 ' + fmt(price / perBox, 2) + ' 元'
      }
    })

  /* =====================================================================
   * 三、壁纸、墙布与墙面排版（11 项）
   * ===================================================================== */

  /* ---------- 30. 壁纸按幅卷数 ---------- */
  add('tiling-wallpaper-strips', 'life', '壁纸按幅卷数',
    '房间周长 m,层高 m,卷宽 m,卷长 m,每幅上下修边合计 cm；先算每卷可裁幅数，再按周长合并估算总幅数与卷数 卷',
    '18,2.7,0.53,10,10', {
      '计算': s => {
        const [perimeter, wallH, rollW, rollL, trimCm] = nums(s, ['房间周长', '层高', '卷宽', '卷长', '每幅上下修边合计'])
        range(perimeter, '房间周长', 1, 500); range(wallH, '层高', 1, 20); range(rollW, '卷宽', 0.1, 3)
        range(rollL, '卷长', 1, 100); nonneg(trimCm, '每幅上下修边合计', 200)
        const dropCm = wallH * 100 + trimCm
        const perRoll = Math.floor(rollL * 100 / dropCm + 1e-9)
        if (perRoll < 1) fail('卷长不足以裁出 1 幅壁纸，请检查层高、修边与卷长')
        const strips = up(perimeter / rollW), rolls = up(strips / perRoll)
        const cap = rolls * perRoll
        return '每卷可裁 ' + perRoll + ' 幅（每幅用长 ' + fmt(dropCm, 1) + ' cm），共需 ' + strips + ' 幅，需 ' +
          rolls + ' 卷（可裁 ' + cap + ' 幅，余 ' + (cap - strips) + ' 幅容量）；裁切总用长 ' + fmt(strips * dropCm / 100, 2) + ' m'
      }
    })

  /* ---------- 31. 壁纸对花节距每幅用长 ---------- */
  add('tiling-wallpaper-repeat', 'life', '壁纸对花节距每幅用长',
    '卷长 m,层高 m,图案循环节距 cm,每幅上下修边合计 cm；每幅裁长向上取整到节距的整数倍，求每幅裁切长 cm、对花损耗 cm、每卷可裁幅数 幅 与余料 cm',
    '10,2.7,53,10', {
      '计算': s => {
        const [rollL, wallH, repeat, trimCm] = nums(s, ['卷长', '层高', '图案循环节距', '每幅上下修边合计'])
        range(rollL, '卷长', 1, 100); range(wallH, '层高', 0.5, 20); range(repeat, '图案循环节距', 5, 300); nonneg(trimCm, '每幅上下修边合计', 200)
        const raw = wallH * 100 + trimCm
        const cycles = Math.max(1, Math.ceil(raw / repeat - 1e-9))
        const drop = cycles * repeat, patternLoss = drop - raw
        const perRoll = Math.floor(rollL * 100 / drop + 1e-9)
        if (perRoll < 1) fail('按对花节距裁切后每卷不足 1 幅，请检查卷长、层高与节距')
        const rem = rollL * 100 - perRoll * drop
        return '每幅裁切长 ' + fmt(drop, 1) + ' cm（需 ' + cycles + ' 个花距，对花多留 ' + fmt(patternLoss, 1) +
          ' cm），每卷可裁 ' + perRoll + ' 幅，每卷余料 ' + fmt(rem, 1) + ' cm'
      }
    })

  /* ---------- 32. 分墙壁纸幅数核算 ---------- */
  add('tiling-wallpaper-multiwall', 'life', '分墙壁纸幅数核算',
    '四面墙净宽 A m,B m,C m,D m,卷宽 m,层高 m,卷长 m,每幅上下修边合计 cm；每面墙分别向上取整幅数，求各墙幅数 幅、总幅数 幅、每卷可裁幅数与卷数 卷',
    '4.2,3.6,4.2,3.6,0.53,2.7,10,10', {
      '计算': s => {
        const [a, b, c, d, rollW, wallH, rollL, trimCm] = nums(s,
          ['墙A净宽', '墙B净宽', '墙C净宽', '墙D净宽', '卷宽', '层高', '卷长', '每幅上下修边合计'])
        for (const [v, l] of [[a, '墙A净宽'], [b, '墙B净宽'], [c, '墙C净宽'], [d, '墙D净宽']]) range(v, l, 0.5, 30)
        range(rollW, '卷宽', 0.1, 3); range(wallH, '层高', 0.5, 20); range(rollL, '卷长', 1, 100); nonneg(trimCm, '每幅上下修边合计', 200)
        const widths = [a, b, c, d], counts = widths.map(w => up(w / rollW))
        const total = counts.reduce((x, y) => x + y, 0)
        const perRoll = Math.floor(rollL * 100 / (wallH * 100 + trimCm) + 1e-9)
        if (perRoll < 1) fail('卷长不足以裁出 1 幅壁纸，请检查层高、修边与卷长')
        const rolls = up(total / perRoll), cap = rolls * perRoll
        return '各墙幅数 ' + counts.join('、') + ' 幅，合计 ' + total + ' 幅（逐面向上取整）；每卷可裁 ' + perRoll +
          ' 幅，需 ' + rolls + ' 卷（余 ' + (cap - total) + ' 幅容量）'
      }
    })

  /* ---------- 33. 壁纸长短幅套裁卷数 ---------- */
  add('tiling-wallpaper-cutting-stock', 'life', '壁纸长短幅套裁卷数',
    '卷长 m,长幅用长 cm,长幅数量 幅,短幅用长 cm,短幅数量 幅；每幅长度已含修边与对花，按整数规划做长短幅一维套裁，求最少卷数 卷、最优套裁方案与总余料 cm',
    '10,270,8,180,5', {
      '计算': s => {
        const [rollM, longCm, longCount, shortCm, shortCount] = nums(s, ['卷长', '长幅用长', '长幅数量', '短幅用长', '短幅数量'])
        range(rollM, '卷长', 2, 20); range(longCm, '长幅用长', 30, 1500); int(longCount, '长幅数量', 0, 80)
        range(shortCm, '短幅用长', 30, 1500); int(shortCount, '短幅数量', 0, 80)
        if (longCount + shortCount < 1) fail('长幅数量与短幅数量合计必须大于 0')
        const C = rollM * 100
        if (longCount > 0 && longCm > C + 1e-9) fail('长幅用长超过每卷可用长度，无法裁切')
        if (shortCount > 0 && shortCm > C + 1e-9) fail('短幅用长超过每卷可用长度，无法裁切')
        const maxA = Math.min(longCount, Math.floor(C / longCm + 1e-9))
        const patterns = []
        for (let a = 0; a <= maxA; a++) {
          const bMax = Math.min(shortCount, Math.floor((C - a * longCm) / shortCm + 1e-9))
          for (let b = 0; b <= bMax; b++) {
            if (a === 0 && b === 0) continue
            patterns.push([a, b])
          }
        }
        const Sc = shortCount + 1, states = (longCount + 1) * Sc
        const INF = 0x3fffffff
        const dp = new Int32Array(states).fill(INF)
        const prev = new Int32Array(states).fill(-1)
        const prevP = new Int16Array(states).fill(-1)
        dp[0] = 0
        for (let l = 0; l <= longCount; l++) {
          for (let sh = 0; sh <= shortCount; sh++) {
            const idx = l * Sc + sh
            if (dp[idx] === INF) continue
            for (let p = 0; p < patterns.length; p++) {
              const nl = l + patterns[p][0], ns = sh + patterns[p][1]
              if (nl > longCount || ns > shortCount) continue
              const ni = nl * Sc + ns
              if (dp[idx] + 1 < dp[ni]) {
                dp[ni] = dp[idx] + 1
                prev[ni] = idx
                prevP[ni] = p
              }
            }
          }
        }
        const goal = longCount * Sc + shortCount
        if (dp[goal] >= INF) fail('无法完成套裁，请检查各幅长度是否超过卷长')
        const rolls = dp[goal]
        const usedPatterns = []
        for (let cur = goal; cur !== 0; cur = prev[cur]) usedPatterns.push(prevP[cur])
        const grouped = new Map()
        for (const pi of usedPatterns) grouped.set(pi, (grouped.get(pi) || 0) + 1)
        const parts = [...grouped.entries()].sort((x, y) => {
          const p = patterns[x[0]], q = patterns[y[0]]
          return q[0] - p[0] || q[1] - p[1]
        }).map(([pi, times]) => {
          const [a, b] = patterns[pi]
          const label = (a ? a + ' 长幅' : '') + (a && b ? '+' : '') + (b ? b + ' 短幅' : '')
          return label + '×' + times + ' 卷'
        })
        const usedLen = longCount * longCm + shortCount * shortCm
        const wasteCm = rolls * C - usedLen
        return '最少需 ' + rolls + ' 卷：' + parts.join('、') + '；总余料 ' + fmt(wasteCm, 1) + ' cm'
      }
    })

  /* ---------- 34. 墙布搭接卷数 ---------- */
  add('tiling-wallcloth-overlap', 'life', '墙布搭接卷数',
    '墙面净宽 m,层高 m,墙布卷宽 m,卷长 m,相邻搭接 cm,每幅上下修边合计 cm；求所需幅数 幅、每幅裁长 cm、墙布总用宽 m、每卷可裁幅数 幅 与卷数 卷',
    '7.5,2.8,2.8,5,4,10', {
      '计算': s => {
        const [wallW, wallH, rollW, rollL, overlapCm, trimCm] = nums(s, ['墙面净宽', '层高', '墙布卷宽', '卷长', '相邻搭接', '每幅上下修边合计'])
        range(wallW, '墙面净宽', 0.5, 30); range(wallH, '层高', 0.5, 20); range(rollW, '墙布卷宽', 0.5, 5)
        range(rollL, '卷长', 1, 100); nonneg(overlapCm, '相邻搭接', 100); nonneg(trimCm, '每幅上下修边合计', 200)
        const ov = overlapCm / 100
        if (!(rollW > ov)) fail('墙布卷宽必须大于相邻搭接宽度')
        const effective = rollW - ov
        const strips = Math.max(1, up((wallW - ov) / effective))
        const totalWidth = strips * rollW - (strips - 1) * ov
        const dropCm = wallH * 100 + trimCm
        const perRoll = Math.floor(rollL * 100 / dropCm + 1e-9)
        if (perRoll < 1) fail('卷长不足以裁出 1 幅墙布，请检查层高、修边与卷长')
        const rolls = up(strips / perRoll), cap = rolls * perRoll
        return '需 ' + strips + ' 幅（相邻搭接 ' + fmt(overlapCm, 1) + ' cm），每幅裁长 ' + fmt(dropCm, 1) +
          ' cm，墙布总用宽 ' + fmt(totalWidth, 2) + ' m；每卷可裁 ' + perRoll + ' 幅，需 ' + rolls +
          ' 卷（余 ' + (cap - strips) + ' 幅容量）'
      }
    })

  /* ---------- 35. 壁纸胶粉与兑水用量 ---------- */
  add('tiling-wallpaper-glue', 'life', '壁纸胶粉与兑水用量',
    '贴纸面积 m²,每平方米胶粉用量 g/m²,每袋胶粉 g,每袋兑水 L；求需胶粉 kg、需购袋数 袋、实得胶粉 kg 与总兑水 L',
    '52,28,1000,8', {
      '计算': s => {
        const [area, rate, bagG, waterPerBag] = nums(s, ['贴纸面积', '每平方米胶粉用量', '每袋胶粉', '每袋兑水'])
        range(area, '贴纸面积', 0.5, 5000); range(rate, '每平方米胶粉用量', 5, 200); range(bagG, '每袋胶粉', 100, 10000); range(waterPerBag, '每袋兑水', 0.5, 50)
        const powderG = area * rate, bags = up(powderG / bagG)
        return '需胶粉 ' + fmt(powderG / 1000, 3) + ' kg；每袋 ' + fmt(bagG, 0) + ' g 需 ' + bags +
          ' 袋（实得胶粉 ' + fmt(bags * bagG / 1000, 3) + ' kg），总兑水 ' + fmt(bags * waterPerBag, 2) + ' L'
      }
    })

  /* ---------- 36. 护墙板竖向排版张数 ---------- */
  add('tiling-panel-strips', 'life', '护墙板竖向排版张数',
    '墙面净宽 m,护墙板高度 m,条板宽 m,原板长 m,原板宽 m,损耗率 %；原板开料成竖向条板，求需竖条数 条、末条宽 cm、每张原板可裁条数 条、需原板张数 张 与板材利用率 %',
    '4.2,2.2,0.2,2.44,1.22,5', {
      '计算': s => {
        const [wallW, panelH, stripW, boardL, boardW, waste] = nums(s, ['墙面净宽', '护墙板高度', '条板宽', '原板长', '原板宽', '损耗率'])
        range(wallW, '墙面净宽', 0.5, 30); range(panelH, '护墙板高度', 0.5, 6); range(stripW, '条板宽', 0.05, 0.6)
        range(boardL, '原板长', 0.6, 6); range(boardW, '原板宽', 0.3, 3); range(waste, '损耗率', 0, 30)
        const along = Math.floor(boardL / panelH + 1e-9), across = Math.floor(boardW / stripW + 1e-9)
        const perBoard = along * across
        if (perBoard < 1) fail('原板尺寸不足以裁出 1 条护墙板（需原板长≥板高且原板宽≥条板宽）')
        const strips = up(wallW / stripW)
        if (strips > 100000) fail('竖条数量超过 10 万条，请检查尺寸单位（均为 m）')
        const lastW = wallW - (strips - 1) * stripW
        const baseBoards = up(strips / perBoard), boards = up(baseBoards * (1 + waste / 100))
        const usedArea = wallW * panelH, boughtArea = boards * boardL * boardW
        return '需竖条 ' + strips + ' 条（末条宽 ' + fmt(lastW * 100, 2) + ' cm），每张原板可裁 ' + perBoard +
          ' 条（沿长 ' + along + ' 段 × 沿宽 ' + across + ' 条）；需原板 ' + boards + ' 张（含 ' + fmt(waste, 1) +
          '% 损耗），板材利用率 ' + fmt(usedArea / boughtArea * 100, 2) + '%'
      }
    })

  /* ---------- 37. 格栅墙板根数 ---------- */
  add('tiling-grille-battens', 'life', '格栅墙板根数',
    '墙面净宽 mm,格栅板宽 mm,板间缝宽 mm,两侧各留边 mm；求可排格栅板根数 根、板间缝道数、占用宽 mm、最小留边后余量 mm 与实际单侧留边 mm',
    '3000,40,20,30', {
      '计算': s => {
        const [W, boardW, gap, edge] = nums(s, ['墙面净宽', '格栅板宽', '板间缝宽', '两侧各留边'])
        range(W, '墙面净宽', 100, 20000); range(boardW, '格栅板宽', 5, 300); range(gap, '板间缝宽', 2, 100); nonneg(edge, '两侧各留边', 500)
        const usable = W - 2 * edge
        if (usable < boardW - 1e-9) fail('两侧留边后不足以放下 1 根格栅板')
        const n = Math.floor((usable + gap) / (boardW + gap) + 1e-9)
        const used = n * boardW + (n - 1) * gap, rem = usable - used, actualEdge = edge + rem / 2
        return '可排 ' + n + ' 根格栅板，板间缝 ' + (n - 1) + ' 道，占用宽 ' + fmt(used, 2) +
          ' mm；两侧最小留边后余量 ' + fmt(rem, 2) + ' mm，实际单侧留边 ' + fmt(actualEdge, 2) + ' mm'
      }
    })

  /* ---------- 38. 墙裙腰线高度定位 ---------- */
  add('tiling-wall-skirt-waist', 'life', '墙裙腰线高度定位',
    '房间层高 cm,踢脚线高 cm,墙裙净高 cm,腰线宽 cm,房间周长 m,门洞总宽 m（按通高扣减）；腰线压在墙裙上沿，求腰线下沿/上沿/中心离地 cm、墙裙面积 m²、腰线净长 m 与上部墙面面积 m²',
    '280,10,90,8,18,2.5', {
      '计算': s => {
        const [H, baseH, skirtH, waistW, perimeter, doorW] = nums(s, ['房间层高', '踢脚线高', '墙裙净高', '腰线宽', '房间周长', '门洞总宽'])
        range(H, '房间层高', 150, 600); range(baseH, '踢脚线高', 3, 30); range(skirtH, '墙裙净高', 20, 300); range(waistW, '腰线宽', 2, 30)
        range(perimeter, '房间周长', 1, 500); nonneg(doorW, '门洞总宽', 499)
        if (!(doorW < perimeter)) fail('门洞总宽必须小于房间周长')
        const lower = baseH + skirtH, upper = lower + waistW
        if (!(upper < H)) fail('踢脚线、墙裙与腰线合计高度 ' + fmt(upper, 2) + ' cm 已达到或超过层高 ' + fmt(H, 1) + ' cm')
        const center = (lower + upper) / 2, netP = perimeter - doorW
        const skirtArea = netP * skirtH / 100, upperH = H - upper, upperArea = netP * upperH / 100
        return '腰线下沿离地 ' + fmt(lower, 2) + ' cm、上沿离地 ' + fmt(upper, 2) + ' cm、中心离地 ' + fmt(center, 2) +
          ' cm；墙裙面积 ' + fmt(skirtArea, 2) + ' m²，腰线净长 ' + fmt(netP, 2) + ' m，上部墙面净高 ' +
          fmt(upperH, 2) + ' cm（面积 ' + fmt(upperArea, 2) + ' m²）'
      }
    })

  /* ---------- 39. 软包背景墙模块数 ---------- */
  add('tiling-upholstered-panels', 'life', '软包背景墙模块数',
    '墙面宽 cm,墙面高 cm,模块宽 cm,模块高 cm,模块间缝宽 cm,四周留边 cm,面料损耗率 %；求列×行模块数 块、排布占用尺寸 cm、水平/垂直余量 cm、实际留边 cm、模块面积 m² 与含损耗面料 m²',
    '360,240,60,60,2,15,10', {
      '计算': s => {
        const [W, H, mw, mh, gap, margin, waste] = nums(s, ['墙面宽', '墙面高', '模块宽', '模块高', '模块间缝宽', '四周留边', '面料损耗率'])
        range(W, '墙面宽', 50, 2000); range(H, '墙面高', 50, 2000); range(mw, '模块宽', 5, 200); range(mh, '模块高', 5, 200)
        range(gap, '模块间缝宽', 0, 20); nonneg(margin, '四周留边', 500); range(waste, '面料损耗率', 0, 40)
        const usableW = W - 2 * margin, usableH = H - 2 * margin
        if (usableW < mw - 1e-9 || usableH < mh - 1e-9) fail('四周留边后不足以排下 1 块软包模块')
        const cols = Math.floor((usableW + gap) / (mw + gap) + 1e-9)
        const rows = Math.floor((usableH + gap) / (mh + gap) + 1e-9)
        if (cols * rows > 100000) fail('模块数量超过 10 万块，请检查尺寸单位（均为 cm）')
        const usedW = cols * mw + (cols - 1) * gap, usedH = rows * mh + (rows - 1) * gap
        const remW = usableW - usedW, remH = usableH - usedH
        const edgeLR = margin + remW / 2, edgeTB = margin + remH / 2
        const moduleArea = cols * rows * mw * mh / 10000, fabric = moduleArea * (1 + waste / 100)
        return '可排 ' + cols + ' 列 × ' + rows + ' 行 = ' + (cols * rows) + ' 块；排布占用 ' + fmt(usedW, 1) + ' × ' +
          fmt(usedH, 1) + ' cm，水平余量 ' + fmt(remW, 1) + ' cm、垂直余量 ' + fmt(remH, 1) +
          ' cm（实际左右留边 ' + fmt(edgeLR, 1) + ' cm、上下留边 ' + fmt(edgeTB, 1) + ' cm）；模块面积 ' +
          fmt(moduleArea, 2) + ' m²，含 ' + fmt(waste, 1) + '% 损耗面料 ' + fmt(fabric, 2) + ' m²'
      }
    })

  /* ---------- 40. 软包菱形拉扣排布 ---------- */
  add('tiling-button-tufting', 'life', '软包菱形拉扣排布',
    '背景墙宽 cm,高 cm,四周留边 cm,拉扣横向间距 cm,拉扣纵向间距 cm；直排行与错位半距行交替，求行数、直排行每行个数、错位行每行个数 个 与拉扣总数 个',
    '350,240,20,30,26', {
      '计算': s => {
        const [W, H, edge, sx, sy] = nums(s, ['背景墙宽', '背景墙高', '四周留边', '拉扣横向间距', '拉扣纵向间距'])
        range(W, '背景墙宽', 50, 2000); range(H, '背景墙高', 50, 2000); nonneg(edge, '四周留边', 500)
        range(sx, '拉扣横向间距', 5, 200); range(sy, '拉扣纵向间距', 5, 200)
        const usableW = W - 2 * edge, usableH = H - 2 * edge
        if (usableW < 0 || usableH < 0) fail('四周留边之和超过背景墙尺寸')
        const rows = Math.floor(usableH / sy + 1e-9) + 1
        if (rows > 2000) fail('拉扣行数超过 2000 行，请检查纵向间距与背景墙高度')
        const evenCount = Math.floor(usableW / sx + 1e-9) + 1
        const oddCount = usableW + 1e-9 >= sx / 2 ? Math.floor((usableW - sx / 2) / sx + 1e-9) + 1 : 0
        const evenRows = Math.ceil(rows / 2), oddRows = Math.floor(rows / 2)
        const total = evenRows * evenCount + oddRows * oddCount
        return '共 ' + rows + ' 行（' + evenRows + ' 行直排 + ' + oddRows + ' 行错位）；直排行每行 ' + evenCount +
          ' 个，错位行每行 ' + oddCount + ' 个（半距错开）；拉扣合计 ' + total + ' 个'
      }
    })
})()
