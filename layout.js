/* layout.js - 家居空间、收纳与家具布局计算（40 项）
 * 回归轻工具既有约定：IIFE 内调用全局 add(id, 'life', 中文名, 说明, 示例, { 计算: 字符串 => 字符串 })。
 * 所有输入均为逗号分隔的有限数字（兼容全角逗号、顿号、分号），错误提示均为中文。
 * 仅计算尺寸、数量与用料，不提供结构、承重、消防、电气或施工安全建议。
 *
 * 单位约定：长度按参数的 m / cm / mm 标注；面积 m²，体积 m³，风量 m³/h，照度 lx，光通量 lm，
 * 角度 °，衣物/家具数量按“件、双、个、盏、块、床、本、人”等标注；价格不做换算。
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
  const pos = (v, l, hi) => {
    if (!(v > 0)) fail(l + '必须大于 0')
    if (hi != null && v > hi) fail(l + '不能大于 ' + fmt(hi))
    return v
  }
  const int = (v, l, lo, hi) => {
    if (!Number.isSafeInteger(v)) fail(l + '必须是整数')
    if (v < lo || v > hi) fail(l + '必须在 ' + lo + ' 至 ' + hi + ' 之间')
    return v
  }
  const up = x => Math.ceil(x - 1e-9)

  /* ---------- 1. 房间对角线长度 ---------- */
  add('layout-room-diagonal', 'life', '房间对角线长度',
    '房间长 m,房间宽 m,房间净高 m；求地面对角线 m 与空间对角线 m（均保留三位小数）',
    '5,4,2.8', {
      '计算': s => {
        const [L, W, H] = nums(s, ['房间长', '房间宽', '房间净高'])
        range(L, '房间长', 0.1, 100); range(W, '房间宽', 0.1, 100); range(H, '房间净高', 0.1, 100)
        const floorDiag = Math.hypot(L, W)
        const spaceDiag = Math.sqrt(L * L + W * W + H * H)
        return '地面对角线 ' + fmt(floorDiag, 3) + ' m，空间对角线 ' + fmt(spaceDiag, 3) + ' m'
      }
    })

  /* ---------- 2. 房间体积与换气风量 ---------- */
  add('layout-room-airflow', 'life', '房间体积与换气风量',
    '房间长 m,房间宽 m,房间净高 m,每小时换气次数 次/h；按体积×换气次数估算循环风量 m³/h 与换气周期 min',
    '5,4,2.8,4', {
      '计算': s => {
        const [L, W, H, ach] = nums(s, ['房间长', '房间宽', '房间净高', '换气次数'])
        range(L, '房间长', 0.1, 100); range(W, '房间宽', 0.1, 100); range(H, '房间净高', 0.1, 100)
        range(ach, '换气次数', 0.1, 60)
        const volume = L * W * H
        const flow = volume * ach
        const period = 60 / ach
        return '体积 ' + fmt(volume, 2) + ' m³，所需循环风量 ' + fmt(flow, 1) + ' m³/h，约每 ' + fmt(period, 1) + ' min 换气 1 次'
      }
    })

  /* ---------- 3. 吊顶后净高与体积 ---------- */
  add('layout-ceiling-clearance', 'life', '吊顶后净高与体积',
    '房间长 m,房间宽 m,原层高 m,吊顶下吊 cm,地面抬升 cm；求装修后净高 m、净体积 m³ 与体积减少比例 %',
    '5,4,2.8,20,5', {
      '计算': s => {
        const [L, W, H, drop, raise] = nums(s, ['房间长', '房间宽', '原层高', '吊顶下吊', '地面抬升'])
        range(L, '房间长', 0.5, 100); range(W, '房间宽', 0.5, 100); range(H, '原层高', 1.5, 20)
        nonneg(drop, '吊顶下吊', 300); nonneg(raise, '地面抬升', 300)
        const netH = H - (drop + raise) / 100
        if (!(netH > 0)) fail('吊顶下吊与地面抬升合计必须小于原层高')
        const origV = L * W * H, netV = L * W * netH
        const reduced = origV - netV
        return '净高 ' + fmt(netH, 3) + ' m，净体积 ' + fmt(netV, 2) + ' m³，体积减少 ' +
          fmt(reduced, 2) + ' m³（' + fmt(reduced / origV * 100, 1) + '%）'
      }
    })

  /* ---------- 4. 斜顶阁楼净高与体积 ---------- */
  add('layout-attic-volume', 'life', '斜顶阁楼净高与体积',
    '阁楼长 m,阁楼宽 m（沿斜顶方向）,低侧净高 m,高侧净高 m,目标净高 m；按单向线性斜顶求总容积 m³、平均净高 m 与达标面积 m²',
    '5,4,1.2,2.8,1.8', {
      '计算': s => {
        const [L, W, low, high, target] = nums(s, ['阁楼长', '阁楼宽', '低侧净高', '高侧净高', '目标净高'])
        range(L, '阁楼长', 0.5, 50); range(W, '阁楼宽', 0.5, 50)
        range(low, '低侧净高', 0.1, 20); range(high, '高侧净高', 0.1, 20)
        if (!(high > low)) fail('高侧净高必须大于低侧净高')
        range(target, '目标净高', 0.1, 30)
        const avg = (low + high) / 2
        const volume = L * W * avg
        let ratio
        if (target <= low) ratio = 1
        else if (target >= high) ratio = 0
        else ratio = (high - target) / (high - low)
        const area = L * W * ratio
        return '平均净高 ' + fmt(avg, 2) + ' m，总容积 ' + fmt(volume, 2) + ' m³；净高不低于 ' +
          fmt(target, 2) + ' m 的面积 ' + fmt(area, 2) + ' m²（占 ' + fmt(ratio * 100, 1) + '%）'
      }
    })

  /* ---------- 5. 窗地面积比 ---------- */
  add('layout-window-floor-ratio', 'life', '窗地面积比',
    '窗宽 m,窗高 m,窗数量 扇,房间长 m,房间宽 m；求窗总面积 m²、地面面积 m²、窗地比 1:n 与百分比 %',
    '1.8,1.5,2,5,4', {
      '计算': s => {
        const [ww, wh, n, L, W] = nums(s, ['窗宽', '窗高', '窗数量', '房间长', '房间宽'])
        range(ww, '窗宽', 0.1, 30); range(wh, '窗高', 0.1, 20); int(n, '窗数量', 1, 200)
        range(L, '房间长', 0.5, 100); range(W, '房间宽', 0.5, 100)
        const winArea = ww * wh * n, floorArea = L * W
        const ratio = winArea / floorArea
        return '窗总面积 ' + fmt(winArea, 2) + ' m²，地面面积 ' + fmt(floorArea, 2) + ' m²，窗地比 1:' +
          fmt(1 / ratio, 2) + '（' + fmt(ratio * 100, 2) + '%）'
      }
    })

  /* ---------- 6. 楼梯踏步与梯段尺寸 ---------- */
  add('layout-stair-geometry', 'life', '楼梯踏步与梯段尺寸',
    '层高 mm,目标踏步高 mm,踏面深 mm,梯段净宽 mm；踏步数按四舍五入取整，踏面数=踏步数−1，求实际踏步高 mm、水平投影 m、坡度 ° 与梯段面积 m²',
    '2800,175,260,900', {
      '计算': s => {
        const [H, target, depth, width] = nums(s, ['层高', '目标踏步高', '踏面深', '梯段净宽'])
        range(H, '层高', 500, 6000); range(target, '目标踏步高', 80, 600)
        range(depth, '踏面深', 80, 600); range(width, '梯段净宽', 400, 5000)
        const riseCount = Math.round(H / target)
        if (riseCount < 2) fail('按目标踏步高四舍五入后不足 2 级，请调整层高或目标踏步高')
        if (riseCount > 60) fail('踏步数超过 60 级，请检查层高与目标踏步高')
        const rise = H / riseCount, treads = riseCount - 1
        const run = treads * depth / 1000
        const angle = Math.atan2(rise, depth) * 180 / Math.PI
        const area = run * width / 1000
        return '踏步 ' + riseCount + ' 级（踏面 ' + treads + ' 块），实际踏步高 ' + fmt(rise, 1) +
          ' mm，水平投影 ' + fmt(run, 2) + ' m，坡度 ' + fmt(angle, 1) + '°，梯段面积 ' + fmt(area, 2) + ' m²'
      }
    })

  /* ---------- 7. 旋转楼梯踏步扇面 ---------- */
  add('layout-spiral-stair-tread', 'life', '旋转楼梯踏步扇面',
    '旋转总角度 °,踏步数 级,楼梯内半径 m,楼梯外半径 m；求单级转角 °、中心线踏步宽 cm、内缘弧长 cm、外缘弧长 cm 与单级扇形面积 m²',
    '360,16,0.2,1.0', {
      '计算': s => {
        const [turn, n, rin, rout] = nums(s, ['旋转总角度', '踏步数', '楼梯内半径', '楼梯外半径'])
        range(turn, '旋转总角度', 30, 720); int(n, '踏步数', 3, 60)
        range(rin, '楼梯内半径', 0.05, 3); range(rout, '楼梯外半径', 0.2, 6)
        if (!(rout > rin)) fail('楼梯外半径必须大于内半径')
        const stepDeg = turn / n, stepRad = stepDeg * Math.PI / 180
        const midR = (rin + rout) / 2
        const area = 0.5 * (rout * rout - rin * rin) * stepRad
        return '单级转角 ' + fmt(stepDeg, 2) + '°，中心线踏步宽 ' + fmt(midR * stepRad * 100, 2) +
          ' cm，内缘弧长 ' + fmt(rin * stepRad * 100, 2) + ' cm，外缘弧长 ' + fmt(rout * stepRad * 100, 2) +
          ' cm，单级扇形面积 ' + fmt(area, 3) + ' m²'
      }
    })

  /* ---------- 8. 房间灯具数量估算 ---------- */
  add('layout-lamp-count', 'life', '房间灯具数量估算',
    '房间长 m,房间宽 m,目标照度 lx,单灯光通量 lm,利用系数（0–1）,维护系数（0–1）；按流明法估算所需灯具 盏 与估算平均照度 lx',
    '5,4,300,2000,0.6,0.8', {
      '计算': s => {
        const [L, W, E, flux, cu, mf] = nums(s, ['房间长', '房间宽', '目标照度', '单灯光通量', '利用系数', '维护系数'])
        range(L, '房间长', 0.5, 50); range(W, '房间宽', 0.5, 50)
        range(E, '目标照度', 10, 5000); range(flux, '单灯光通量', 50, 50000)
        range(cu, '利用系数', 0.05, 1); range(mf, '维护系数', 0.05, 1)
        const area = L * W, needFlux = E * area, perLamp = flux * cu * mf
        const count = up(needFlux / perLamp)
        if (count > 10000) fail('估算灯具数量超过 10000 盏，请检查房间面积、照度或单灯光通量')
        const actual = count * perLamp / area
        return '地面面积 ' + fmt(area, 2) + ' m²，需光通量 ' + fmt(needFlux, 1) + ' lm，需灯具 ' + count +
          ' 盏（单灯有效光通量 ' + fmt(perLamp, 1) + ' lm），估算平均照度 ' + fmt(actual, 1) + ' lx'
      }
    })

  /* ---------- 9. 筒灯间距排布数量 ---------- */
  add('layout-downlight-grid', 'life', '筒灯间距排布数量',
    '吊顶长 m,吊顶宽 m,筒灯中心间距上限 m,四周留边 m；按矩形均布求沿长/沿宽盏数、总盏数 盏 与实际间距 m',
    '6,4,1.2,0.5', {
      '计算': s => {
        const [L, W, spacing, edge] = nums(s, ['吊顶长', '吊顶宽', '筒灯中心间距', '四周留边'])
        range(L, '吊顶长', 0.5, 50); range(W, '吊顶宽', 0.5, 50)
        range(spacing, '筒灯中心间距', 0.1, 20); nonneg(edge, '四周留边', 10)
        const usableL = L - 2 * edge, usableW = W - 2 * edge
        if (usableL < -1e-9) fail('四周留边之和超过吊顶长度')
        if (usableW < -1e-9) fail('四周留边之和超过吊顶宽度')
        const nx = Math.floor(Math.max(0, usableL) / spacing + 1e-9) + 1
        const ny = Math.floor(Math.max(0, usableW) / spacing + 1e-9) + 1
        const total = nx * ny
        if (total > 5000) fail('筒灯数量超过 5000 盏，请检查吊顶尺寸与间距单位（均为 m）')
        const gapL = nx > 1 ? usableL / (nx - 1) : 0
        const gapW = ny > 1 ? usableW / (ny - 1) : 0
        return '沿长 ' + nx + ' 盏 × 沿宽 ' + ny + ' 盏 = ' + total + ' 盏；实际长向间距 ' +
          fmt(gapL, 2) + ' m，宽向间距 ' + fmt(gapW, 2) + ' m'
      }
    })

  /* ---------- 10. 得房率与公摊率 ---------- */
  add('layout-efficiency-rate', 'life', '得房率与公摊率',
    '建筑面积 m²,套内建筑面积 m²；求公摊面积 m²、得房率 % 与公摊率 %',
    '100,78', {
      '计算': s => {
        const [total, inside] = nums(s, ['建筑面积', '套内建筑面积'])
        range(total, '建筑面积', 1, 100000); pos(inside, '套内建筑面积', 100000)
        if (inside > total + 1e-9) fail('套内建筑面积不能大于建筑面积')
        const shared = total - inside
        return '公摊面积 ' + fmt(shared, 2) + ' m²，得房率 ' + fmt(inside / total * 100, 2) +
          '%，公摊率 ' + fmt(shared / total * 100, 2) + '%'
      }
    })

  /* ---------- 11. 平开门开启占位 ---------- */
  add('layout-door-swing', 'life', '平开门开启占位',
    '门扇宽 cm,开启角度 °（15–180）；门扇绕合页向室内旋转，求沿墙占位 cm、向室内伸出 cm 与扫掠面积 m²',
    '80,90', {
      '计算': s => {
        const [width, angleDeg] = nums(s, ['门扇宽', '开启角度'])
        range(width, '门扇宽', 20, 300); range(angleDeg, '开启角度', 15, 180)
        const rad = angleDeg * Math.PI / 180
        const along = width * Math.abs(Math.cos(rad))
        const inward = width * Math.sin(rad)
        const sweep = 0.5 * (width / 100) * (width / 100) * rad
        return '沿墙占位 ' + fmt(along, 1) + ' cm，向室内伸出 ' + fmt(inward, 1) +
          ' cm，扫掠面积 ' + fmt(sweep, 3) + ' m²'
      }
    })

  /* ---------- 12. 推拉门门扇宽度 ---------- */
  add('layout-sliding-door', 'life', '推拉门门扇宽度',
    '洞口净宽 cm,门扇数 扇,相邻门扇搭接 cm,两侧边框合计 cm；求每扇门宽 cm 与门扇总宽 cm',
    '240,3,4,6', {
      '计算': s => {
        const [opening, n, overlap, frame] = nums(s, ['洞口净宽', '门扇数', '相邻搭接', '两侧边框合计'])
        range(opening, '洞口净宽', 50, 2000); int(n, '门扇数', 2, 6)
        nonneg(overlap, '相邻搭接', 100); nonneg(frame, '两侧边框合计', 500)
        const usable = opening - frame
        if (!(usable > 0)) fail('两侧边框合计必须小于洞口净宽')
        const leaf = (usable + (n - 1) * overlap) / n
        if (!(leaf > overlap)) fail('相邻搭接过大，计算出的单扇门宽不大于搭接宽度')
        return '每扇门宽 ' + fmt(leaf, 2) + ' cm，门扇总宽 ' + fmt(leaf * n, 2) +
          ' cm（含搭接合计 ' + fmt((n - 1) * overlap, 2) + ' cm）'
      }
    })

  /* ---------- 13. 储物间双侧货架净通道 ---------- */
  add('layout-storage-aisle', 'life', '储物间双侧货架净通道',
    '储物间净宽 cm,两侧货架单侧深度 cm,中间固定障碍宽度 cm；求中间净通道宽 cm 与净通道占房间净宽比例 %',
    '240,45,0', {
      '计算': s => {
        const [W, shelfD, obstacle] = nums(s, ['储物间净宽', '两侧货架单侧深度', '中间固定障碍宽度'])
        range(W, '储物间净宽', 50, 3000); range(shelfD, '两侧货架单侧深度', 5, 500)
        nonneg(obstacle, '中间固定障碍宽度', 2500)
        const clear = W - 2 * shelfD - obstacle
        if (!(clear > 0)) fail('货架与障碍物占用后没有剩余净通道，请调整尺寸')
        return '净通道宽 ' + fmt(clear, 2) + ' cm，占房间净宽的 ' + fmt(clear / W * 100, 2) + '%'
      }
    })

  /* ---------- 14. 厨房工作三角 ---------- */
  add('layout-kitchen-triangle', 'life', '厨房工作三角',
    '冰箱到水槽距离 m,水槽到灶台距离 m,灶台到冰箱距离 m；三边须能构成三角形，求周长 m、平均边长 m 与围合面积 m²',
    '1.8,2.4,2.0', {
      '计算': s => {
        const [a, b, c] = nums(s, ['冰箱到水槽距离', '水槽到灶台距离', '灶台到冰箱距离'])
        range(a, '冰箱到水槽距离', 0.1, 30); range(b, '水槽到灶台距离', 0.1, 30); range(c, '灶台到冰箱距离', 0.1, 30)
        if (!(a + b > c + 1e-9 && b + c > a + 1e-9 && c + a > b + 1e-9)) {
          fail('三边距离不能构成三角形，请检查三个工作点的位置')
        }
        const p = a + b + c, semi = p / 2
        const area = Math.sqrt(semi * (semi - a) * (semi - b) * (semi - c))
        return '工作三角周长 ' + fmt(p, 2) + ' m，平均边长 ' + fmt(p / 3, 2) + ' m，围合面积 ' + fmt(area, 2) + ' m²'
      }
    })

  /* ---------- 15. L形台面延米与地柜数 ---------- */
  add('layout-kitchen-counter', 'life', 'L形台面延米与地柜数',
    'L形两墙段外沿长 A m,墙段B m,台面深 m,地柜单元宽 m；转角重叠按一个台面深扣除，求台面展开长 m、台面面积 m² 与地柜单元数 个',
    '3.2,2.4,0.6,0.8', {
      '计算': s => {
        const [A, B, depth, unitW] = nums(s, ['墙段A长', '墙段B长', '台面深', '地柜单元宽'])
        range(A, '墙段A长', 0.5, 30); range(B, '墙段B长', 0.5, 30)
        range(depth, '台面深', 0.2, 1.5); range(unitW, '地柜单元宽', 0.2, 2)
        if (!(depth < Math.min(A, B))) fail('台面深必须小于两段墙长，否则转角无法按 L 形展开')
        const length = A + B - depth
        const area = length * depth
        const units = up(length / unitW)
        return '台面展开长 ' + fmt(length, 2) + ' m，台面面积 ' + fmt(area, 2) + ' m²，地柜单元 ' +
          units + ' 个（按单元宽 ' + fmt(unitW, 2) + ' m 向上取整）'
      }
    })

  /* ---------- 16. 挂衣杆可挂件数 ---------- */
  add('layout-wardrobe-rod', 'life', '挂衣杆可挂件数',
    '柜内净宽 cm,挂衣杆两端预留合计 cm,每件衣物占杆长 cm；求可用挂长 cm、可挂件数 件 与剩余 cm',
    '180,6,7', {
      '计算': s => {
        const [W, reserve, per] = nums(s, ['柜内净宽', '两端预留合计', '每件衣物占杆长'])
        range(W, '柜内净宽', 20, 1000); nonneg(reserve, '两端预留合计', 300); range(per, '每件衣物占杆长', 1, 50)
        const usable = W - reserve
        if (!(usable > 0)) fail('两端预留合计必须小于柜内净宽')
        const pieces = Math.floor(usable / per + 1e-9)
        if (pieces < 1) fail('可用挂衣杆长度不足 1 件衣物')
        return '可用挂长 ' + fmt(usable, 2) + ' cm，可挂 ' + pieces + ' 件，余量 ' + fmt(usable - pieces * per, 2) + ' cm'
      }
    })

  /* ---------- 17. 衣柜挂衣区高度需求 ---------- */
  add('layout-wardrobe-height', 'life', '衣柜挂衣区高度需求',
    '柜内净高 cm,长衣长度 cm,短衣长度 cm,衣架高出衣领 cm,上下余量 cm；长衣区=衣长+衣架高+2×余量，短衣双层=2×(衣长+衣架高)+3×余量，逐项校核',
    '240,130,80,15,5', {
      '计算': s => {
        const [H, longL, shortL, hanger, gap] = nums(s, ['柜内净高', '长衣长度', '短衣长度', '衣架高出衣领', '上下余量'])
        range(H, '柜内净高', 50, 400); range(longL, '长衣长度', 20, 300); range(shortL, '短衣长度', 20, 300)
        nonneg(hanger, '衣架高出衣领', 100); nonneg(gap, '上下余量', 50)
        if (!(longL >= shortL)) fail('长衣长度应不小于短衣长度，请检查输入顺序')
        const needLong = longL + hanger + 2 * gap
        const needSingle = shortL + hanger + 2 * gap
        const needDouble = 2 * (shortL + hanger) + 3 * gap
        const check = (need, label) => {
          const diff = H - need
          return label + '需 ' + fmt(need, 1) + ' cm（' + (diff >= -1e-9 ? '余量 ' + fmt(Math.max(0, diff), 1) : '超出 ' + fmt(-diff, 1)) + ' cm）'
        }
        return '柜内净高 ' + fmt(H, 1) + ' cm；' + check(needLong, '长衣区') + '；' +
          check(needSingle, '短衣单层') + '；' + check(needDouble, '短衣双层')
      }
    })

  /* ---------- 18. 挂衣区净深校核 ---------- */
  add('layout-wardrobe-depth', 'life', '挂衣区净深校核',
    '衣柜净深 cm,衣架肩宽 cm,前后余量合计 cm；最小净深=肩宽+余量，求最小净深 cm 与当前余量/不足 cm',
    '60,45,8', {
      '计算': s => {
        const [depth, shoulder, clearance] = nums(s, ['衣柜净深', '衣架肩宽', '前后余量合计'])
        range(depth, '衣柜净深', 20, 150); range(shoulder, '衣架肩宽', 20, 100); nonneg(clearance, '前后余量合计', 50)
        const need = shoulder + clearance, diff = depth - need
        return '最小净深 ' + fmt(need, 1) + ' cm，当前净深 ' + fmt(depth, 1) + ' cm，' +
          (diff >= -1e-9 ? '余量 ' + fmt(Math.max(0, diff), 1) : '不足 ' + fmt(-diff, 1)) + ' cm'
      }
    })

  /* ---------- 19. 鞋柜可放鞋双数 ---------- */
  add('layout-shoe-cabinet', 'life', '鞋柜可放鞋双数',
    '柜内净宽 cm,柜内净高 cm,层板厚 cm,单层净高 cm,每双鞋并排占宽 cm；层数=⌊(净高+板厚)÷(单层净高+板厚)⌋，求层数、每层双数与总双数 双',
    '100,180,2,18,22', {
      '计算': s => {
        const [W, H, board, layerH, pairW] = nums(s, ['柜内净宽', '柜内净高', '层板厚', '单层净高', '每双鞋并排占宽'])
        range(W, '柜内净宽', 20, 500); range(H, '柜内净高', 30, 400); range(board, '层板厚', 0.5, 10)
        range(layerH, '单层净高', 5, 60); range(pairW, '每双鞋并排占宽', 5, 60)
        const layers = Math.floor((H + board) / (layerH + board) + 1e-9)
        if (layers < 1) fail('柜内净高不足以设置 1 层鞋位')
        const usedH = layers * layerH + (layers - 1) * board
        const perLayer = Math.floor(W / pairW + 1e-9)
        if (perLayer < 1) fail('柜内净宽不足以并排放 1 双鞋')
        return '可设 ' + layers + ' 层，每层 ' + perLayer + ' 双，共 ' + (layers * perLayer) +
          ' 双；层高占用 ' + fmt(usedH, 1) + ' cm，顶部余高 ' + fmt(H - usedH, 1) + ' cm'
      }
    })

  /* ---------- 20. 抽屉分隔格数 ---------- */
  add('layout-drawer-grid', 'life', '抽屉分隔格数',
    '抽屉内宽 cm,内深 cm,目标单格宽 cm,目标单格深 cm,隔板厚 cm；求可排格数（列×行）、格子总数 格 与隔板下料总长 cm',
    '50,35,10,8,0.6', {
      '计算': s => {
        const [W, D, cw, cd, t] = nums(s, ['抽屉内宽', '抽屉内深', '目标单格宽', '目标单格深', '隔板厚'])
        range(W, '抽屉内宽', 5, 300); range(D, '抽屉内深', 5, 300)
        range(cw, '目标单格宽', 2, 100); range(cd, '目标单格深', 2, 100); range(t, '隔板厚', 0.1, 5)
        const cols = Math.floor((W + t) / (cw + t) + 1e-9)
        const rows = Math.floor((D + t) / (cd + t) + 1e-9)
        if (cols < 1 || rows < 1) fail('抽屉内尺寸不足以放下 1 个目标格')
        const cells = cols * rows
        const dividerLen = (cols - 1) * D + (rows - 1) * W
        return '可排 ' + cols + ' 列 × ' + rows + ' 行 = ' + cells + ' 格；隔板下料总长 ' +
          fmt(dividerLen, 2) + ' cm（纵隔板 ' + (cols - 1) + ' 条×' + fmt(D, 1) + ' cm，横隔板 ' +
          (rows - 1) + ' 条×' + fmt(W, 1) + ' cm）'
      }
    })

  /* ---------- 21. 洞洞板挂钩容量 ---------- */
  add('layout-pegboard-hooks', 'life', '洞洞板挂钩容量',
    '洞洞板宽 cm,高 cm,四边边距 cm,孔距 cm,单钩占孔宽 孔,单钩占孔高 孔；求孔阵列与最多挂钩数 个',
    '60,40,2,2,2,2', {
      '计算': s => {
        const [W, H, edge, pitch, needW, needH] = nums(s, ['洞洞板宽', '洞洞板高', '四边边距', '孔距', '单钩占孔宽', '单钩占孔高'])
        range(W, '洞洞板宽', 5, 300); range(H, '洞洞板高', 5, 300); nonneg(edge, '四边边距', 100)
        range(pitch, '孔距', 0.5, 20); int(needW, '单钩占孔宽', 1, 20); int(needH, '单钩占孔高', 1, 20)
        const usableW = W - 2 * edge, usableH = H - 2 * edge
        if (usableW < 0 || usableH < 0) fail('四边边距之和超过洞洞板尺寸')
        const cols = Math.floor(usableW / pitch + 1e-9) + 1
        const rows = Math.floor(usableH / pitch + 1e-9) + 1
        const hooks = Math.floor(cols / needW) * Math.floor(rows / needH)
        if (hooks < 1) fail('洞洞板孔位不足以安装 1 个挂钩')
        const unused = cols * rows - hooks * needW * needH
        return '孔位 ' + cols + ' 列 × ' + rows + ' 行；单钩占 ' + needW + ' 孔宽 × ' + needH +
          ' 孔高，最多挂钩 ' + hooks + ' 个，未用孔位 ' + unused + ' 个'
      }
    })

  /* ---------- 22. 收纳箱净容积估算 ---------- */
  add('layout-storage-box-volume', 'life', '收纳箱净容积估算',
    '收纳箱外长 cm,外宽 cm,外高 cm,壁厚 mm；求内尺寸 cm、内净容积 L、外体积 L 与容积利用率 %',
    '60,40,35,3', {
      '计算': s => {
        const [oL, oW, oH, wall] = nums(s, ['收纳箱外长', '收纳箱外宽', '收纳箱外高', '壁厚'])
        range(oL, '收纳箱外长', 5, 300); range(oW, '收纳箱外宽', 5, 300); range(oH, '收纳箱外高', 5, 300)
        range(wall, '壁厚', 0.5, 30)
        const w = wall / 10
        const iL = oL - 2 * w, iW = oW - 2 * w, iH = oH - 2 * w
        if (!(iL > 0 && iW > 0 && iH > 0)) fail('壁厚过大，收纳箱内尺寸不大于 0')
        const innerV = iL * iW * iH / 1000, outerV = oL * oW * oH / 1000
        return '内尺寸 ' + fmt(iL, 2) + ' × ' + fmt(iW, 2) + ' × ' + fmt(iH, 2) + ' cm，净容积 ' +
          fmt(innerV, 2) + ' L，外体积 ' + fmt(outerV, 2) + ' L，容积利用率 ' + fmt(innerV / outerV * 100, 2) + '%'
      }
    })

  /* ---------- 23. 被褥压缩袋数量 ---------- */
  add('layout-quilt-bags', 'life', '被褥压缩袋数量',
    '被子数量 床,单床压缩后体积 L,每袋容量 L,预留空间比例 %；求总压缩体积 L、有效单袋容量 L 与所需袋数 个',
    '3,18,25,20', {
      '计算': s => {
        const [count, perVol, bagCap, reserve] = nums(s, ['被子数量', '单床压缩后体积', '每袋容量', '预留空间比例'])
        int(count, '被子数量', 1, 999); range(perVol, '单床压缩后体积', 0.5, 500)
        range(bagCap, '每袋容量', 0.5, 500); range(reserve, '预留空间比例', 0, 90)
        const total = count * perVol, eff = bagCap * (1 - reserve / 100)
        const bags = up(total / eff)
        return '总压缩体积 ' + fmt(total, 2) + ' L，有效单袋容量 ' + fmt(eff, 2) + ' L，需 ' + bags +
          ' 个收纳袋，剩余容量 ' + fmt(bags * eff - total, 2) + ' L'
      }
    })

  /* ---------- 24. 冰箱预留占地 ---------- */
  add('layout-fridge-alcove', 'life', '冰箱预留占地',
    '冰箱宽 mm,深 mm,高 mm,两侧各留 mm,背后留 mm,顶部留 mm；求预留宽/深/高 mm、占地 m² 与预留空间 m³',
    '900,700,1800,50,50,100', {
      '计算': s => {
        const [W, D, H, side, back, top] = nums(s, ['冰箱宽', '冰箱深', '冰箱高', '两侧各留', '背后留', '顶部留'])
        range(W, '冰箱宽', 300, 1500); range(D, '冰箱深', 300, 1200); range(H, '冰箱高', 800, 2500)
        nonneg(side, '两侧各留', 500); nonneg(back, '背后留', 500); nonneg(top, '顶部留', 500)
        const reqW = W + 2 * side, reqD = D + back, reqH = H + top
        const footprint = reqW * reqD / 1e6, space = reqW * reqD * reqH / 1e9
        return '预留宽×深×高 = ' + fmt(reqW, 1) + ' × ' + fmt(reqD, 1) + ' × ' + fmt(reqH, 1) +
          ' mm，占地 ' + fmt(footprint, 3) + ' m²，预留空间 ' + fmt(space, 3) + ' m³'
      }
    })

  /* ---------- 25. 书柜藏书所需净高 ---------- */
  add('layout-bookcase-height', 'life', '书柜藏书所需净高',
    '藏书数量 本,单本平均厚 cm,单本高 cm,柜内净宽 cm,层板厚 cm,单层余量 cm；先求每层本数，再求层数、所需柜内净高 cm 与末层余位 本',
    '120,2.5,24,80,2,3', {
      '计算': s => {
        const [count, thick, bookH, innerW, boardT, clearance] = nums(s, ['藏书数量', '单本平均厚', '单本高', '柜内净宽', '层板厚', '单层余量'])
        int(count, '藏书数量', 1, 5000); range(thick, '单本平均厚', 0.5, 15); range(bookH, '单本高', 10, 60)
        range(innerW, '柜内净宽', 20, 300); range(boardT, '层板厚', 0.5, 10); nonneg(clearance, '单层余量', 20)
        const perLayer = Math.floor(innerW / thick + 1e-9)
        if (perLayer < 1) fail('柜内净宽不足以竖放 1 本书')
        const layers = up(count / perLayer)
        const needH = layers * (bookH + clearance) + (layers - 1) * boardT
        if (needH > 5000) fail('所需柜内净高超过 5000 cm，请检查本数与单本尺寸')
        return '每层 ' + perLayer + ' 本，需 ' + layers + ' 层；柜内净高至少 ' + fmt(needH, 1) +
          ' cm（含层板厚），末层余位 ' + (layers * perLayer - count) + ' 本'
      }
    })

  /* ---------- 26. 电视屏幕与视距 ---------- */
  add('layout-tv-screen', 'life', '电视屏幕与视距',
    '屏幕对角线 in（按 16:9）,视距倍数（相对屏幕高度，1–6）；求屏幕宽 cm、高 cm、面积 m² 与视距 m',
    '65,3', {
      '计算': s => {
        const [diagIn, factor] = nums(s, ['屏幕对角线', '视距倍数'])
        range(diagIn, '屏幕对角线', 10, 200); range(factor, '视距倍数', 1, 6)
        const diagCm = diagIn * 2.54
        const k = Math.sqrt(16 * 16 + 9 * 9)
        const w = diagCm * 16 / k, h = diagCm * 9 / k
        const area = w * h / 10000, dist = factor * h / 100
        return '16:9 屏幕约宽 ' + fmt(w, 1) + ' cm × 高 ' + fmt(h, 1) + ' cm，面积 ' + fmt(area, 3) +
          ' m²；按 ' + fmt(factor, 2) + ' 倍屏高的视距约 ' + fmt(dist, 2) + ' m'
      }
    })

  /* ---------- 27. 沙发座位数 ---------- */
  add('layout-sofa-seats', 'life', '沙发座位数',
    '沙发总长 cm,两侧扶手总宽 cm,单人位宽 cm；求可排座位数 个、座位占用宽 cm 与余量 cm',
    '240,30,55', {
      '计算': s => {
        const [L, armTotal, seatW] = nums(s, ['沙发总长', '两侧扶手总宽', '单人位宽'])
        range(L, '沙发总长', 80, 600); nonneg(armTotal, '两侧扶手总宽', 300); range(seatW, '单人位宽', 25, 150)
        const usable = L - armTotal
        if (!(usable > 0)) fail('两侧扶手总宽必须小于沙发总长')
        const seats = Math.floor(usable / seatW + 1e-9)
        if (seats < 1) fail('扣除扶手后不足以排 1 个座位')
        const used = seats * seatW
        return '可排 ' + seats + ' 个座位，座位占用宽 ' + fmt(used, 1) + ' cm，余量 ' + fmt(usable - used, 1) + ' cm'
      }
    })

  /* ---------- 28. 沙发区进深校核 ---------- */
  add('layout-sofa-zone', 'life', '沙发区进深校核',
    '客厅净宽 cm,沙发深 cm,沙发到茶几间距 cm,茶几宽 cm,茶几到电视柜间距 cm,电视柜深 cm；求沙发区所需净宽 cm 与余量/超出 cm',
    '360,95,40,60,90,40', {
      '计算': s => {
        const [room, sofa, gap1, table, gap2, tv] = nums(s, ['客厅净宽', '沙发深', '沙发到茶几间距', '茶几宽', '茶几到电视柜间距', '电视柜深'])
        range(room, '客厅净宽', 100, 2000); range(sofa, '沙发深', 40, 200); range(gap1, '沙发到茶几间距', 10, 300)
        range(table, '茶几宽', 20, 200); range(gap2, '茶几到电视柜间距', 10, 300); range(tv, '电视柜深', 20, 120)
        const need = sofa + gap1 + table + gap2 + tv, diff = room - need
        return '沙发区需净宽 ' + fmt(need, 1) + ' cm，客厅净宽 ' + fmt(room, 1) + ' cm，' +
          (diff >= -1e-9 ? '余量 ' + fmt(Math.max(0, diff), 1) : '超出 ' + fmt(-diff, 1)) + ' cm'
      }
    })

  /* ---------- 29. 长方餐桌座位数 ---------- */
  add('layout-dining-seats', 'life', '长方餐桌座位数',
    '长方餐桌长 cm,桌宽 cm,每人占桌边宽 cm,每人餐位进深 cm；长边两侧各按⌊长÷占宽⌋坐人，桌宽不小于餐位进深时两端各加 1 人',
    '160,80,60,40', {
      '计算': s => {
        const [L, W, perW, perD] = nums(s, ['餐桌长', '餐桌宽', '每人占桌边宽', '每人餐位进深'])
        range(L, '餐桌长', 60, 400); range(W, '餐桌宽', 40, 200)
        range(perW, '每人占桌边宽', 35, 100); range(perD, '每人餐位进深', 25, 80)
        const side = Math.floor(L / perW + 1e-9)
        if (side < 1) fail('餐桌长度不足以安排 1 个餐位')
        const ends = W + 1e-9 >= perD ? 2 : 0
        return '长边两侧各 ' + side + ' 人，两端共 ' + ends + ' 人，合计 ' + (2 * side + ends) + ' 人'
      }
    })

  /* ---------- 30. 餐椅拉开后占地 ---------- */
  add('layout-dining-zone', 'life', '餐椅拉开后占地',
    '餐桌长 cm,桌宽 cm,餐椅座深 cm,拉出距离 cm,短边是否摆椅（0=不摆，1=两端各摆 1 把）；求拉椅后占地长×宽 m 与面积 m²',
    '160,80,45,25,1', {
      '计算': s => {
        const [L, W, chairD, pull, flag] = nums(s, ['餐桌长', '餐桌宽', '餐椅座深', '拉出距离', '短边是否摆椅'])
        range(L, '餐桌长', 60, 400); range(W, '餐桌宽', 40, 200); range(chairD, '餐椅座深', 25, 80)
        range(pull, '拉出距离', 0, 100); int(flag, '短边是否摆椅', 0, 1)
        const extra = chairD + pull
        const envL = L + (flag ? 2 * extra : 0), envW = W + 2 * extra
        return '拉椅后占地 ' + fmt(envL / 100, 2) + ' × ' + fmt(envW / 100, 2) + ' m，面积 ' +
          fmt(envL * envW / 10000, 2) + ' m²（单侧拉椅占深 ' + fmt(extra, 1) + ' cm）'
      }
    })

  /* ---------- 31. 圆桌转盘尺寸 ---------- */
  add('layout-turntable-size', 'life', '圆桌转盘尺寸',
    '圆桌直径 cm,每侧餐位进深 cm；转盘最大直径=桌径−2×餐位进深，求转盘直径 cm、面积 m² 与占桌面面积比例 %',
    '150,30', {
      '计算': s => {
        const [tableD, placeD] = nums(s, ['圆桌直径', '每侧餐位进深'])
        range(tableD, '圆桌直径', 60, 400); range(placeD, '每侧餐位进深', 10, 80)
        const td = tableD - 2 * placeD
        if (!(td > 0)) fail('每侧餐位进深过大，计算出的转盘直径不大于 0')
        const areaT = Math.PI * td * td / 40000, areaTable = Math.PI * tableD * tableD / 40000
        return '转盘最大直径 ' + fmt(td, 1) + ' cm，面积 ' + fmt(areaT, 3) + ' m²，占桌面面积 ' +
          fmt(areaT / areaTable * 100, 1) + '%'
      }
    })

  /* ---------- 32. 圆桌用餐区净空直径 ---------- */
  add('layout-round-dining-zone', 'life', '圆桌用餐区净空直径',
    '圆桌直径 cm,餐椅座深 cm,拉出距离 cm,椅后通行余量 cm；所需直径=桌径+2×(座深+拉出+通行)，求净空直径 m、半径 m 与面积 m²',
    '150,45,20,60', {
      '计算': s => {
        const [tableD, chairD, pull, passage] = nums(s, ['圆桌直径', '餐椅座深', '拉出距离', '椅后通行余量'])
        range(tableD, '圆桌直径', 60, 400); range(chairD, '餐椅座深', 25, 80)
        range(pull, '拉出距离', 0, 100); range(passage, '椅后通行余量', 0, 200)
        const zoneD = tableD + 2 * (chairD + pull + passage)
        const r = zoneD / 200
        if (r > 20) fail('计算出的用餐区半径超过 20 m，请检查单位（桌径、座深均为 cm）')
        return '所需净空直径 ' + fmt(zoneD / 100, 2) + ' m，半径 ' + fmt(r, 2) + ' m，用餐区面积 ' + fmt(Math.PI * r * r, 2) + ' m²'
      }
    })

  /* ---------- 33. 卧室家具占地率 ---------- */
  add('layout-bedroom-footprint', 'life', '卧室家具占地率',
    '房间长 m,房间宽 m,床长 m,床宽 m,衣柜长 m,衣柜深 m,床头柜数量 个,单个床头柜宽 m,单个床头柜深 m,书桌长 m,书桌深 m；求家具合计占地 m²、占地率 % 与剩余地面 m²',
    '4.2,3.3,2.1,1.8,2.4,0.6,2,0.5,0.4,1.2,0.6', {
      '计算': s => {
        const [L, W, bedL, bedW, wardL, wardD, nsCount, nsW, nsD, deskL, deskD] = nums(s,
          ['房间长', '房间宽', '床长', '床宽', '衣柜长', '衣柜深', '床头柜数量', '单个床头柜宽', '单个床头柜深', '书桌长', '书桌深'])
        range(L, '房间长', 1, 50); range(W, '房间宽', 1, 50)
        range(bedL, '床长', 0.5, 4); range(bedW, '床宽', 0.5, 4)
        nonneg(wardL, '衣柜长', 20); nonneg(wardD, '衣柜深', 5)
        int(nsCount, '床头柜数量', 0, 6)
        nonneg(nsW, '单个床头柜宽', 3); nonneg(nsD, '单个床头柜深', 3)
        nonneg(deskL, '书桌长', 10); nonneg(deskD, '书桌深', 5)
        const roomArea = L * W
        const total = bedL * bedW + wardL * wardD + nsCount * nsW * nsD + deskL * deskD
        if (total > roomArea + 1e-9) fail('家具合计占地 ' + fmt(total, 2) + ' m² 超过房间面积 ' + fmt(roomArea, 2) + ' m²，请检查尺寸')
        return '家具合计占地 ' + fmt(total, 2) + ' m²，占地率 ' + fmt(total / roomArea * 100, 2) +
          '%，剩余地面 ' + fmt(roomArea - total, 2) + ' m²'
      }
    })

  /* ---------- 34. 被套下摆尺寸 ---------- */
  add('layout-bedding-drape', 'life', '被套下摆尺寸',
    '床垫宽 cm,床垫长 cm,床垫厚 cm,被套宽 cm,被套长 cm；被套平铺后求两侧下垂 cm、床尾下垂 cm 与相对床垫底面的余量 cm',
    '180,200,25,220,240', {
      '计算': s => {
        const [mw, ml, thick, qw, ql] = nums(s, ['床垫宽', '床垫长', '床垫厚', '被套宽', '被套长'])
        range(mw, '床垫宽', 50, 250); range(ml, '床垫长', 100, 250); range(thick, '床垫厚', 5, 50)
        range(qw, '被套宽', 50, 350); range(ql, '被套长', 100, 350)
        if (qw < mw - 1e-9 || ql < ml - 1e-9) fail('被套宽和长都必须不小于床垫对应尺寸，否则无法覆盖')
        const side = (qw - mw) / 2, foot = ql - ml
        const sideGap = side - thick, footGap = foot - thick
        const gapText = (g, label) => label + (g >= -1e-9 ? '距床垫底面余 ' + fmt(Math.max(0, g), 1) + ' cm' : '低于床垫底面 ' + fmt(-g, 1) + ' cm')
        return '两侧下垂 ' + fmt(side, 1) + ' cm，床尾下垂 ' + fmt(foot, 1) + ' cm；' +
          gapText(sideGap, '两侧') + '，' + gapText(footGap, '床尾')
      }
    })

  /* ---------- 35. 床垫与床架配合余量 ---------- */
  add('layout-mattress-fit', 'life', '床垫与床架配合余量',
    '床架内宽 cm,床架内长 cm,床垫宽 cm,床垫长 cm；求两侧单边余量 cm 与长度方向余量 cm',
    '180,200,178,198', {
      '计算': s => {
        const [fw, fl, mw, ml] = nums(s, ['床架内宽', '床架内长', '床垫宽', '床垫长'])
        range(fw, '床架内宽', 60, 250); range(fl, '床架内长', 100, 250); range(mw, '床垫宽', 50, 250); range(ml, '床垫长', 100, 250)
        if (mw > fw + 1e-9) fail('床垫宽超过床架内宽，无法放入')
        if (ml > fl + 1e-9) fail('床垫长超过床架内长，无法放入')
        const side = (fw - mw) / 2, lengthGap = fl - ml
        return '两侧各余 ' + fmt(side, 2) + ' cm（合计 ' + fmt(fw - mw, 2) + ' cm），长度方向余 ' + fmt(lengthGap, 2) + ' cm'
      }
    })

  /* ---------- 36. 床尾净通道 ---------- */
  add('layout-bed-foot-clearance', 'life', '床尾净通道',
    '卧室净长 cm,床架长 cm,床头留缝 cm,床尾家具深 cm；求床尾净通道 cm',
    '420,210,5,45', {
      '计算': s => {
        const [roomL, bedL, headGap, footFurn] = nums(s, ['卧室净长', '床架长', '床头留缝', '床尾家具深'])
        range(roomL, '卧室净长', 150, 2000); range(bedL, '床架长', 100, 300)
        nonneg(headGap, '床头留缝', 100); nonneg(footFurn, '床尾家具深', 300)
        const clear = roomL - headGap - bedL - footFurn
        if (clear < -1e-9) fail('卧室净长不足以放下床、床头留缝与床尾家具，请检查尺寸')
        return '床尾净通道 ' + fmt(Math.max(0, clear), 1) + ' cm（已扣床头留缝与床尾家具深）'
      }
    })

  /* ---------- 37. 沙发区地毯尺寸 ---------- */
  add('layout-rug-size', 'life', '沙发区地毯尺寸',
    '沙发长 cm,两侧各超出沙发 cm,压入沙发底深度 cm,沙发深 cm,沙发前缘到茶几间距 cm,茶几宽 cm,茶几前缘超出 cm；求地毯长 cm、宽 cm 与面积 m²',
    '220,20,25,95,40,60,30', {
      '计算': s => {
        const [sofaL, sideExt, press, sofaD, gap, tableW, beyond] = nums(s,
          ['沙发长', '两侧各超出沙发', '压入沙发底深度', '沙发深', '沙发前缘到茶几间距', '茶几宽', '茶几前缘超出'])
        range(sofaL, '沙发长', 100, 400); range(sideExt, '两侧各超出沙发', 0, 100); range(press, '压入沙发底深度', 0, 100)
        range(sofaD, '沙发深', 50, 150); range(gap, '沙发前缘到茶几间距', 10, 150); range(tableW, '茶几宽', 30, 150)
        range(beyond, '茶几前缘超出', 0, 100)
        if (press > sofaD + 1e-9) fail('压入沙发底深度不能大于沙发深度')
        const rugL = sofaL + 2 * sideExt, rugW = press + gap + tableW + beyond
        return '地毯尺寸 ' + fmt(rugL, 1) + ' × ' + fmt(rugW, 1) + ' cm，面积 ' + fmt(rugL * rugW / 10000, 2) + ' m²'
      }
    })

  /* ---------- 38. 照片墙相框排布 ---------- */
  add('layout-photo-wall', 'life', '照片墙相框排布',
    '墙面可用宽 cm,单个相框宽 cm,相框数量 个,两侧各留白 cm；相框等宽单排居中，求相框间距 cm、首框左边距 cm 与各框左边距 cm',
    '300,40,5,20', {
      '计算': s => {
        const [wallW, frameW, n, margin] = nums(s, ['墙面可用宽', '单个相框宽', '相框数量', '两侧各留白'])
        range(wallW, '墙面可用宽', 50, 5000); range(frameW, '单个相框宽', 5, 500); int(n, '相框数量', 1, 20)
        nonneg(margin, '两侧各留白', 2000)
        const usable = wallW - 2 * margin
        if (!(usable > 0)) fail('两侧留白之和必须小于墙面可用宽')
        if (n * frameW > usable + 1e-9) fail('相框总宽 ' + fmt(n * frameW, 1) + ' cm 超过可用墙面宽 ' + fmt(usable, 1) + ' cm')
        if (n === 1) {
          const start = margin + (usable - frameW) / 2
          return '单框居中：左边距 ' + fmt(start, 2) + ' cm，相框宽 ' + fmt(frameW, 1) + ' cm（无相框间距）'
        }
        const gap = (usable - n * frameW) / (n - 1)
        const positions = []
        for (let i = 0; i < n; i++) positions.push(fmt(margin + i * (frameW + gap), 2))
        return '相框间距 ' + fmt(gap, 2) + ' cm，首框左边距 ' + fmt(margin, 2) + ' cm；各框左边距：' +
          positions.join('、') + ' cm'
      }
    })

  /* ---------- 39. 窗帘杆长度与吊环数 ---------- */
  add('layout-curtain-rod', 'life', '窗帘杆长度与吊环数',
    '窗宽 m,窗帘杆两侧各伸出 m,每米吊环数 个/m,支架最大间距 m；杆长=窗宽+2×伸出，求杆长 m、吊环数 个 与支架数 个',
    '2,0.25,6,1.2', {
      '计算': s => {
        const [winW, extend, ringsPerM, maxSpan] = nums(s, ['窗宽', '两侧各伸出', '每米吊环数', '支架最大间距'])
        range(winW, '窗宽', 0.3, 20); range(extend, '两侧各伸出', 0, 2); range(ringsPerM, '每米吊环数', 1, 20)
        range(maxSpan, '支架最大间距', 0.3, 5)
        const rod = winW + 2 * extend
        const rings = up(rod * ringsPerM)
        const intervals = up(rod / maxSpan)
        return '杆长 ' + fmt(rod, 2) + ' m，吊环 ' + rings + ' 个，支架 ' + (intervals + 1) +
          ' 个（分 ' + intervals + ' 段，每段不大于 ' + fmt(maxSpan, 2) + ' m）'
      }
    })

  /* ---------- 40. 长方桌桌布下摆尺寸 ---------- */
  add('layout-tablecloth-drop', 'life', '长方桌桌布下摆尺寸',
    '长方桌长 cm,桌宽 cm,桌高 cm,桌布每侧下垂长度 cm；求桌布所需长×宽 cm、下摆离地高度 cm 与桌面面积 m²',
    '180,90,75,30', {
      '计算': s => {
        const [L, W, H, drop] = nums(s, ['长方桌长', '长方桌宽', '桌高', '每侧下垂长度'])
        range(L, '长方桌长', 30, 400); range(W, '长方桌宽', 30, 400); range(H, '桌高', 30, 120); range(drop, '每侧下垂长度', 5, 150)
        const clothL = L + 2 * drop, clothW = W + 2 * drop, floorGap = H - drop
        return '桌布尺寸 ' + fmt(clothL, 1) + ' × ' + fmt(clothW, 1) + ' cm，' +
          (floorGap >= -1e-9 ? '下摆离地 ' + fmt(Math.max(0, floorGap), 1) + ' cm' : '下摆低于地面 ' + fmt(-floorGap, 1) + ' cm') +
          '，桌面面积 ' + fmt(L * W / 10000, 2) + ' m²'
      }
    })
})()
