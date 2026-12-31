/* pantry.js - 家庭备餐、食材用量、采购清单与餐会分份工具（40 项，id=pantry-*，cat=life）
 * 依赖全局 add(id, 分类, 名称, 参数说明, 示例, 动作表)；经典脚本 IIFE，离线运行。
 *
 * 范围：仅做厨房与餐桌的算术估算——备餐排期与分装、主食/汤粥/馅料/勾芡/炖煮用量、
 * 采购清单合并/冲抵/取整/比价/核对/分摊、餐会桌数/分份/打包/摆盘。
 * 不包含烘焙配方、咖啡与茶饮冲煮、营养热量或任何健康、食品安全建议。
 *
 * 单位约定：
 *   质量用 g、kg（1 kg=1000 g）；市斤、两在 list-unify 中换算（1 斤=500 g，1 两=50 g）；
 *   体积用 mL、L（1 L=1000 mL）；长度为 cm，面积为 cm²，金额为元（清单金额保留到分）；
 *   比例、损耗率、出水率、可食率、到场率等用 %；
 *   粥量按 1 g 生米≈1 mL 计入，其余近似只在对应工具说明中注明。
 */
;(()=>{
  'use strict'

  const CAT = 'life'
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

  function fail(msg) { throw Error(msg) }

  function finite(x, name) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail(name + '必须是有限数字')
    return x
  }

  function range(x, name, min, max) {
    finite(x, name)
    if (!(x >= min && x <= max)) fail(name + '必须在 ' + min + ' 到 ' + max + ' 之间')
    return x
  }

  function int(x, name, min, max) {
    finite(x, name)
    if (!(Number.isInteger(x) && x >= min && x <= max)) fail(name + '必须为 ' + min + ' 到 ' + max + ' 之间的整数')
    return x
  }

  function numField(token, name) {
    const s = String(token == null ? '' : token).trim()
    if (!NUM_RE.test(s) || !Number.isFinite(+s)) fail(name + '「' + (s || '空') + '」不是有效数字')
    return +s
  }

  function qtyOf(token, name, max) {
    const v = numField(token, name)
    finite(v, name)
    if (!(v > 0)) fail(name + '必须大于 0')
    if (v < 0.001) fail(name + '过小，最小为 0.001')
    const top = max == null ? 1e9 : max
    if (v > top) fail(name + '不能超过 ' + top)
    return v
  }

  function numArgs(s, n) {
    if (typeof s !== 'string') fail('请输入数字，用逗号分隔')
    const parts = s.split(/[,，]/).map(t => t.trim())
    if (parts.length !== n) fail('需要 ' + n + ' 个数字（用逗号分隔），当前为 ' + parts.length + ' 项')
    return parts.map((t, i) => {
      if (!NUM_RE.test(t) || !Number.isFinite(+t)) fail('第 ' + (i + 1) + ' 项「' + (t || '空') + '」不是有效数字')
      return +t
    })
  }

  function nameField(token, label) {
    const s = String(token == null ? '' : token).trim()
    if (!s) fail(label + '不能为空')
    if (s.length > 24) fail(label + '「' + s.slice(0, 12) + '…」过长，请控制在 24 个字符以内')
    if (/[\u0000-\u001f\u007f]/.test(s)) fail(label + '包含控制字符')
    return s
  }

  function unitField(token, label) {
    const s = String(token == null ? '' : token).trim()
    if (!s) fail(label + '不能为空')
    if (s.length > 8) fail(label + '「' + s.slice(0, 8) + '…」过长，请控制在 8 个字符以内')
    if (/[\u0000-\u001f\u007f]/.test(s)) fail(label + '包含控制字符')
    return s
  }

  function textLines(s, maxChars, maxLines) {
    if (typeof s !== 'string') fail('请输入文本')
    if (s.length > maxChars) fail('输入过长，请控制在 ' + maxChars + ' 个字符以内')
    const raw = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim())
    while (raw.length && raw[0] === '') raw.shift()
    while (raw.length && raw[raw.length - 1] === '') raw.pop()
    if (!raw.length) fail('输入为空，请按示例格式填写')
    if (raw.length > maxLines) fail('行数过多，最多支持 ' + maxLines + ' 行')
    return raw
  }

  function dataLines(s, maxChars, maxLines) {
    return textLines(s, maxChars, maxLines).map((text, i) => {
      if (!text) fail('第 ' + (i + 1) + ' 行是空行，请删除段内空行')
      return { no: i + 1, text }
    })
  }

  function fieldsOf(text, n, where) {
    const f = text.split(/[,，]/).map(x => x.trim())
    if (f.length !== n) fail(where + '应有 ' + n + ' 项（用逗号分隔），实际为 ' + f.length + ' 项')
    return f
  }

  function fmt(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果无效，请检查输入范围')
    const s = x.toFixed(d == null ? 2 : d)
    if (/^-0(?:\.0+)?$/.test(s)) return String(Number(s.slice(1)))
    return String(Number(s))
  }

  function money(cents) {
    if (typeof cents !== 'number' || !Number.isFinite(cents)) fail('金额计算结果无效')
    const n = Math.round(cents)
    const neg = n < 0
    const a = Math.abs(n)
    return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0')
  }

  function centsOf(x, name, maxYuan) {
    finite(x, name)
    if (x < 0) fail(name + '不能为负数')
    if (x > maxYuan) fail(name + '不能超过 ' + maxYuan + ' 元')
    const c = x * 100
    const r = Math.round(c)
    if (Math.abs(c - r) > 1e-6) fail(name + '最多保留两位小数')
    return r
  }

  function yuanField(token, name, maxYuan) {
    const s = String(token == null ? '' : token).trim()
    if (!NUM_RE.test(s)) fail(name + '「' + (s || '空') + '」不是有效金额')
    return centsOf(+s, name, maxYuan)
  }

  function up(x) { return Math.ceil(x - 1e-12 * Math.max(1, Math.abs(x))) }
  function down(x) { return Math.floor(x + 1e-12 * Math.max(1, Math.abs(x))) }
  function clean(x) { return Math.abs(x) < 1e-9 ? 0 : x }

  // 按 d 位小数四舍五入；若非零结果小于该精度，则改为保留 4 位有效数字，避免把非零量显示成 0
  function fmtMin(x, d) {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果无效，请检查输入范围')
    const n = d == null ? 2 : d
    if (x !== 0 && Math.abs(x) < Math.pow(10, -n)) return String(Number(x.toPrecision(4)))
    return fmt(x, n)
  }

  /* ==================== 一、备餐计划与分装（7 项） ==================== */

  // 1. 备餐周期采购清单：每餐用量 × 天数 × 每天餐数 × (1+损耗率)
  add('pantry-mealprep-shoplist', CAT, '备餐周期采购清单',
    '首行填 备餐天数（天）,每天餐数（餐）,损耗率（%）；随后每行填 食材,每餐用量（g）。采购量 = 每餐用量×天数×每天餐数×(1+损耗率÷100)，输出各食材采购克数（g）与合计（g、kg）；食材不可重复，最多 60 种',
    '5,2,10\n鸡胸肉,120\n西兰花,150\n大米,80', {
      '计算': s => {
        const rows = dataLines(s, 30000, 61)
        const f = fieldsOf(rows[0].text, 3, '首行')
        const days = int(numField(f[0], '备餐天数'), '备餐天数', 1, 60)
        const perDay = int(numField(f[1], '每天餐数'), '每天餐数', 1, 8)
        const loss = range(numField(f[2], '损耗率'), '损耗率', 0, 100)
        if (rows.length < 2) fail('首行之后至少填写一行 食材,每餐用量')
        const meals = days * perDay
        const factor = meals * (1 + loss / 100)
        const seen = new Set(), items = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 2, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行食材')
          const perMeal = range(numField(r[1], '「' + name + '」每餐用量'), '「' + name + '」每餐用量', 0.01, 100000)
          if (seen.has(name)) fail('食材「' + name + '」重复，请合并为一行')
          seen.add(name)
          items.push({ name, grams: perMeal * factor })
        }
        const total = items.reduce((a, it) => a + it.grams, 0)
        const parts = items.map(it => it.name + ' ' + fmtMin(it.grams, 1) + ' g')
        return '共 ' + meals + ' 餐（' + days + ' 天×' + perDay + ' 餐，损耗率 ' + fmt(loss, 2) + '%）：' + parts.join('；') + '；采购合计 ' + fmtMin(total, 1) + ' g（' + fmtMin(total / 1000, 3) + ' kg）'
      }
    })

  // 2. 备餐盒最大份数：三类食材库存各自可配份数取最小
  add('pantry-mealprep-boxes', CAT, '备餐盒最大份数',
    '每份主食（g）,主食库存（g）,每份蛋白食材（g）,蛋白库存（g）,每份蔬菜（g）,蔬菜库存（g）。分别求库存可配的整份数（向下取整）并取最小值，输出最多可配份数（份）、限制食材与各类剩余库存（g）',
    '150,1200,120,700,200,1500', {
      '计算': s => {
        const a = numArgs(s, 6)
        const names = ['主食', '蛋白食材', '蔬菜']
        const per = [
          range(a[0], '每份主食', 0.01, 100000),
          range(a[2], '每份蛋白食材', 0.01, 100000),
          range(a[4], '每份蔬菜', 0.01, 100000)
        ]
        const stock = [
          range(a[1], '主食库存', 0, 1e8),
          range(a[3], '蛋白库存', 0, 1e8),
          range(a[5], '蔬菜库存', 0, 1e8)
        ]
        const can = per.map((p, i) => down(stock[i] / p))
        const boxes = Math.min(...can)
        const limits = names.filter((_, i) => can[i] === boxes)
        const left = names.map((n, i) => n + ' ' + fmtMin(clean(stock[i] - boxes * per[i]), 2) + ' g').join('、')
        const note = boxes === 0 ? '（库存不足配满 1 份）' : ''
        return '最多可配 ' + boxes + ' 份' + note + '（限制食材：' + limits.join('、') + '）；剩余库存：' + left
      }
    })

  // 3. 备餐盒分装规划：每盒几餐 → 需几盒 → 末盒余数
  add('pantry-mealprep-pack', CAT, '备餐盒分装规划',
    '每餐成品重（g）,每盒容量（g）,备餐餐数（餐）。先求每盒最多装几餐（向下取整），再求需几个盒（向上取整）、末盒装几餐与重量（g）及成品总重（g）',
    '350,1000,7', {
      '计算': s => {
        const [mealW, boxW, meals] = numArgs(s, 3)
        range(mealW, '每餐成品重', 1, 5000)
        range(boxW, '每盒容量', 1, 20000)
        int(meals, '备餐餐数', 1, 500)
        const perBox = down(boxW / mealW)
        if (perBox < 1) fail('每盒容量 ' + fmt(boxW) + ' g 不足装 1 餐（每餐 ' + fmt(mealW) + ' g），请换大盒或减少每餐量')
        const boxes = up(meals / perBox)
        const lastMeals = meals - (boxes - 1) * perBox
        const total = mealW * meals
        const full = boxes - 1
        const head = full > 0 ? '前 ' + full + ' 盒各 ' + perBox + ' 餐（' + fmt(perBox * mealW) + ' g），' : ''
        return '每盒可装 ' + perBox + ' 餐（' + fmt(perBox * mealW) + ' g）；' + meals + ' 餐需 ' + boxes + ' 个盒：' + head + '末盒 ' + lastMeals + ' 餐（' + fmt(lastMeals * mealW) + ' g）；成品总重 ' + fmt(total) + ' g'
      }
    })

  // 4. 备餐每餐食材成本：元/kg × 每份 g ÷ 1000，再乘份数
  add('pantry-mealprep-cost', CAT, '备餐每餐食材成本',
    '首行填 备餐份数（份，整数）；随后每行填 食材,每份用量（g）,每千克价格（元/kg）。每份成本 = 每份用量÷1000×每千克价格；输出各食材每份成本、整批成本与每份合计（元，最多 6 位小数）以及整批合计（元，保留到分）；食材不可重复',
    '6\n鸡腿肉,180,28\n土豆,120,6\n橄榄油,8,60', {
      '计算': s => {
        const rows = dataLines(s, 30000, 61)
        const f0 = fieldsOf(rows[0].text, 1, '首行')
        const parts = int(numField(f0[0], '备餐份数'), '备餐份数', 1, 500)
        if (rows.length < 2) fail('首行之后至少填写一行 食材,每份用量,每千克价格')
        const seen = new Set(), items = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行食材')
          const perServing = range(numField(r[1], '「' + name + '」每份用量'), '「' + name + '」每份用量', 0.01, 100000)
          const priceKg = range(numField(r[2], '「' + name + '」每千克价格'), '「' + name + '」每千克价格', 0, 100000)
          if (seen.has(name)) fail('食材「' + name + '」重复，请合并为一行')
          seen.add(name)
          items.push({ name, cost: perServing / 1000 * priceKg })
        }
        const perTotal = items.reduce((a, x) => a + x.cost, 0)
        const total = perTotal * parts
        const out = items.map(x => x.name + '：每份 ' + fmtMin(x.cost, 6) + ' 元，整批 ' + money(Math.round(x.cost * parts * 100)) + ' 元')
        return '备餐 ' + parts + ' 份；' + out.join('；') + '；每份合计 ' + fmtMin(perTotal, 6) + ' 元，整批合计 ' + money(Math.round(total * 100)) + ' 元'
      }
    })

  // 5. 备餐菜品轮换表：循环排餐，相邻两餐不同
  add('pantry-mealprep-rotate', CAT, '备餐菜品轮换表',
    '备餐天数（天）,每天餐数（餐）,菜品种数（种），均为正整数。按 菜1、菜2…菜N 的顺序循环排餐，相邻两餐菜品不同（仅 1 种菜且多于 1 餐时无法安排）；输出总餐数（餐）、每道菜的轮换次数（次）与每餐安排',
    '3,2,4', {
      '计算': s => {
        const [days, perDay, dishes] = numArgs(s, 3)
        int(days, '备餐天数', 1, 31)
        int(perDay, '每天餐数', 1, 6)
        int(dishes, '菜品种数', 1, 30)
        const total = days * perDay
        if (dishes === 1 && total > 1) fail('只有 1 种菜时无法让相邻两餐不重复，请至少准备 2 种菜')
        const base = Math.floor(total / dishes), rem = total % dishes
        const counts = []
        for (let d = 1; d <= dishes; d++) counts.push('菜' + d + '×' + (base + (d <= rem ? 1 : 0)))
        const order = []
        for (let i = 0; i < total; i++) {
          order.push('第' + (Math.floor(i / perDay) + 1) + '天第' + (i % perDay + 1) + '餐 菜' + (i % dishes + 1))
        }
        return '共 ' + total + ' 餐（' + days + ' 天×' + perDay + ' 餐，' + dishes + ' 种菜循环）；每道菜次数：' + counts.join('、') + '；排餐：' + order.join(' → ')
      }
    })

  // 6. 备餐盒冷冻层排布：两种平面朝向取大值，再乘层数
  add('pantry-mealprep-freezer', CAT, '备餐盒冷冻层排布',
    '冷冻层内宽（cm）,内深（cm）,内高（cm）,备餐盒长（cm）,宽（cm）,高（cm）。备餐盒平放且可水平旋转 90°、不可侧放；求每层最多盒数（盒）、可叠层数（层）与总盒数（盒），放不下时报错',
    '60,45,50,18,12,6', {
      '计算': s => {
        const [W, D, H, L, B, Hb] = numArgs(s, 6)
        range(W, '冷冻层内宽', 1, 1000)
        range(D, '冷冻层内深', 1, 1000)
        range(H, '冷冻层内高', 1, 1000)
        range(L, '备餐盒长', 0.5, 1000)
        range(B, '备餐盒宽', 0.5, 1000)
        range(Hb, '备餐盒高', 0.5, 1000)
        const a = down(W / L) * down(D / B)
        const b = down(W / B) * down(D / L)
        const perLayer = Math.max(a, b)
        const layers = down(H / Hb)
        if (perLayer < 1 || layers < 1) {
          fail('备餐盒放不进该冷冻层（内空 ' + fmt(W) + '×' + fmt(D) + '×' + fmt(H) + ' cm，盒 ' + fmt(L) + '×' + fmt(B) + '×' + fmt(Hb) + ' cm）')
        }
        return '每层最多 ' + perLayer + ' 盒（盒长沿内宽可放 ' + a + ' 盒，盒长沿内深可放 ' + b + ' 盒）；可叠 ' + layers + ' 层；共可放 ' + (perLayer * layers) + ' 盒'
      }
    })

  // 7. 菜谱按人数缩放
  add('pantry-recipe-scale', CAT, '菜谱按人数缩放',
    '首行填 原份数（份）,目标份数（份），均为正整数；随后每行填 食材,原用量,单位（如 g、mL、个、勺）。新用量 = 原用量×目标份数÷原份数（最多保留 4 位小数），输出缩放倍数与每种食材「原用量 → 新用量」；食材不可重复',
    '4,6\n五花肉,500,g\n冰糖,20,g\n生抽,30,mL', {
      '计算': s => {
        const rows = dataLines(s, 30000, 51)
        const f0 = fieldsOf(rows[0].text, 2, '首行')
        const src = int(numField(f0[0], '原份数'), '原份数', 1, 1000)
        const dst = int(numField(f0[1], '目标份数'), '目标份数', 1, 1000)
        if (rows.length < 2) fail('首行之后至少填写一行 食材,原用量,单位')
        const seen = new Set(), items = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行食材')
          const amount = range(numField(r[1], '「' + name + '」原用量'), '「' + name + '」原用量', 0.01, 1e6)
          const unit = unitField(r[2], '「' + name + '」单位')
          if (seen.has(name)) fail('食材「' + name + '」重复，请合并为一行')
          seen.add(name)
          items.push(name + '：' + fmt(amount, 4) + ' ' + unit + ' → ' + fmtMin(amount * dst / src, 4) + ' ' + unit)
        }
        return '缩放倍数 ×' + fmt(dst / src, 3) + '（' + src + ' 份 → ' + dst + ' 份）；' + items.join('；')
      }
    })

  /* ==================== 二、家常食材用量（12 项） ==================== */

  // 8. 电饭煲米饭配比：熟饭 → 生米 → 量米杯 → 加水
  add('pantry-rice-pot', CAT, '电饭煲米饭配比',
    '用餐人数（人）,每人熟饭量（g）,生米出饭率（熟重÷生重，如 2.2）,每量米杯生米（g）,水米比（mL 水/g 生米）。输出熟饭总量（g）、需生米（g）、量米杯数（杯）与加水量（mL）',
    '3,200,2.2,150,1.3', {
      '计算': s => {
        const [people, perPerson, yieldRate, cupG, waterRatio] = numArgs(s, 5)
        int(people, '用餐人数', 1, 100)
        range(perPerson, '每人熟饭量', 10, 3000)
        finite(yieldRate, '生米出饭率')
        if (!(yieldRate > 1 && yieldRate <= 10)) fail('生米出饭率必须大于 1 且不超过 10（熟重÷生重）')
        range(cupG, '每量米杯生米', 20, 1000)
        range(waterRatio, '水米比', 0.5, 5)
        const cooked = people * perPerson
        const raw = cooked / yieldRate
        const cups = raw / cupG
        const water = raw * waterRatio
        return '熟饭 ' + fmt(cooked, 1) + ' g；需生米 ' + fmt(raw, 2) + ' g（约 ' + fmtMin(cups, 2) + ' 量米杯，每杯 ' + fmt(cupG, 2) + ' g）；加水 ' + fmt(water, 2) + ' mL（水米比 1:' + fmt(waterRatio, 2) + ' mL/g 生米）'
      }
    })

  // 9. 煮粥米水与碗数
  add('pantry-congee-bowl', CAT, '煮粥米水与碗数',
    '生米（g）,水米比（mL 水/g 米）,每碗粥量（mL）。加水量 = 生米×水米比；粥总量按水（mL）加生米（按 1 g 生米≈1 mL 估算）；输出加水（mL）、粥总量（mL）、可盛满碗数（碗）与余量（mL）',
    '150,10,400', {
      '计算': s => {
        const [rice, ratio, bowl] = numArgs(s, 3)
        range(rice, '生米', 10, 5000)
        range(ratio, '水米比', 1, 50)
        range(bowl, '每碗粥量', 50, 2000)
        const water = rice * ratio
        const total = water + rice
        const bowls = down(total / bowl)
        const rem = clean(total - bowls * bowl)
        return '加水 ' + fmt(water, 2) + ' mL；粥总量约 ' + fmt(total, 2) + ' mL（按 1 g 生米≈1 mL 计入）；可盛满 ' + bowls + ' 碗（每碗 ' + fmt(bowl, 2) + ' mL），余 ' + fmtMin(rem, 2) + ' mL'
      }
    })

  // 10. 汤面备料：熟面 → 干面，碗数 → 汤量
  add('pantry-noodle-pot', CAT, '汤面备料',
    '用餐人数（人）,每人熟面量（g）,干面煮熟增重率（%，熟面比干面多出的重量占干面重）,每碗汤量（mL）,汤损耗率（%）。需干面 = 人数×每人熟面÷(1+增重率÷100)；需煮汤 = 人数×每碗汤×(1+损耗率÷100)；输出熟面（g）、干面（g）与汤量（mL）',
    '3,250,120,450,15', {
      '计算': s => {
        const [people, cookedPer, gainPct, soupPer, lossPct] = numArgs(s, 5)
        int(people, '用餐人数', 1, 100)
        range(cookedPer, '每人熟面量', 20, 2000)
        range(gainPct, '干面煮熟增重率', 0, 500)
        range(soupPer, '每碗汤量', 50, 3000)
        range(lossPct, '汤损耗率', 0, 100)
        const cooked = people * cookedPer
        const dry = cooked / (1 + gainPct / 100)
        const soup = people * soupPer * (1 + lossPct / 100)
        return '熟面总重 ' + fmt(cooked, 1) + ' g；需干面 ' + fmt(dry, 2) + ' g（干面煮熟增重率 ' + fmt(gainPct, 2) + '%）；需煮汤 ' + fmt(soup, 1) + ' mL（' + people + ' 碗×' + fmt(soupPer, 1) + ' mL，含 ' + fmt(lossPct, 2) + '% 损耗）'
      }
    })

  // 11. 饺子馅皮匹配
  add('pantry-dumpling-wrap', CAT, '饺子馅皮匹配',
    '馅料总量（g）,每只馅重（g）,饺子皮张数（张）。可包只数（只）= min(向下取整(馅料总量÷每只馅重), 饺子皮张数)；输出可包只数、限制项、剩余馅料（g）与剩余饺子皮（张）',
    '600,18,30', {
      '计算': s => {
        const [filling, per, wrappers] = numArgs(s, 3)
        range(filling, '馅料总量', 0.1, 100000)
        range(per, '每只馅重', 0.1, 500)
        int(wrappers, '饺子皮张数', 1, 5000)
        const byFilling = down(filling / per)
        if (byFilling < 1) fail('馅料不足包 1 只饺子（现有 ' + fmt(filling) + ' g，每只需 ' + fmt(per) + ' g）')
        const n = Math.min(byFilling, wrappers)
        const leftFilling = clean(filling - n * per)
        const leftWrappers = wrappers - n
        let limit
        if (byFilling === wrappers) limit = leftFilling === 0 ? '馅料与饺子皮同时用完' : '饺子皮恰好用完（剩余馅料不足 1 只）'
        else if (byFilling < wrappers) limit = '馅料先用完（馅料最多可包 ' + byFilling + ' 只）'
        else limit = '饺子皮先用完（现有 ' + wrappers + ' 张）'
        return '最多可包 ' + n + ' 只；限制项：' + limit + '；剩余馅料 ' + fmtMin(leftFilling, 2) + ' g，剩余饺子皮 ' + leftWrappers + ' 张'
      }
    })

  // 12. 菜肉馅出水折算：目标总馅 + 菜肉比 + 出水率 → 生菜毛重
  add('pantry-dumpling-veg', CAT, '菜肉馅出水折算',
    '目标馅料总重（g）,菜肉比后项 N（菜:肉 = N:1 的 N）,生菜出水率（%，(生菜重−杀水后重)÷生菜重×100）。肉馅 = 总重÷(N+1)，杀水后菜馅 = 总重−肉馅；需生菜 = 杀水后菜馅÷(1−出水率÷100)；输出肉馅、杀水后菜馅、需生菜与杀出水分（g）',
    '1000,2,30', {
      '计算': s => {
        const [total, ratio, loss] = numArgs(s, 3)
        range(total, '目标馅料总重', 10, 100000)
        range(ratio, '菜肉比后项 N', 0.1, 50)
        finite(loss, '生菜出水率')
        if (!(loss >= 0 && loss < 100)) fail('生菜出水率必须在 0 到 100 之间（不含 100）')
        const meat = total / (ratio + 1)
        const veg = total - meat
        const raw = veg / (1 - loss / 100)
        const water = raw - veg
        return '肉馅 ' + fmt(meat, 2) + ' g；杀水后菜馅 ' + fmt(veg, 2) + ' g；需生菜 ' + fmt(raw, 2) + ' g（出水率 ' + fmtMin(loss, 2) + '%，杀出水分 ' + fmtMin(water, 2) + ' g）；混合后总馅 ' + fmt(total, 2) + ' g'
      }
    })

  // 13. 勾芡淀粉水
  add('pantry-starch-slurry', CAT, '勾芡淀粉水',
    '待勾芡汤汁量（mL）,每 100 mL 汤用干淀粉（g）,淀粉与水比例 1:N 的 N（每 g 干淀粉配 N mL 清水）。干淀粉 = 汤量÷100×每100mL用淀粉，清水 = 干淀粉×N；输出干淀粉（g）、清水（mL）与淀粉水总量（mL）',
    '800,1.5,2', {
      '计算': s => {
        const [soup, per100, n] = numArgs(s, 3)
        range(soup, '待勾芡汤汁量', 10, 20000)
        range(per100, '每 100 mL 汤用干淀粉', 0.1, 20)
        range(n, '淀粉与水比例后项 N', 0.5, 20)
        const starch = soup / 100 * per100
        const water = starch * n
        return '干淀粉 ' + fmt(starch, 3) + ' g，清水 ' + fmt(water, 3) + ' mL，淀粉水共 ' + fmt(starch + water, 3) + ' mL（每 100 mL 汤用 ' + fmt(per100, 3) + ' g 干淀粉，淀粉:水 = 1:' + fmt(n, 3) + '）'
      }
    })

  // 14. 炖煮加水量：食材用水 + 时长×蒸发
  add('pantry-braise-liquid', CAT, '炖煮加水量',
    '食材总重（g）,每千克食材加水量（mL/kg）,预计炖煮时长（min）,每分钟蒸发量（mL/min）。需加水 = 食材总重÷1000×每千克加水量 + 时长×每分钟蒸发量；输出食材用水、蒸发补偿与合计（mL）',
    '1000,800,45,8', {
      '计算': s => {
        const [food, perKg, minutes, evap] = numArgs(s, 4)
        range(food, '食材总重', 50, 50000)
        range(perKg, '每千克食材加水量', 50, 5000)
        range(minutes, '预计炖煮时长', 1, 600)
        range(evap, '每分钟蒸发量', 0, 100)
        const base = food / 1000 * perKg
        const lost = minutes * evap
        const total = base + lost
        if (total > 100000) fail('合计加水量超过 100000 mL，请检查输入')
        return '食材用水 ' + fmt(base, 2) + ' mL，蒸发补偿 ' + fmtMin(lost, 2) + ' mL，需加水 ' + fmt(total, 2) + ' mL（食材 ' + fmt(food, 2) + ' g，炖煮 ' + fmt(minutes, 2) + ' min，蒸发 ' + fmtMin(evap, 2) + ' mL/min）'
      }
    })

  // 15. 干货泡发与分碗
  add('pantry-soak-yield', CAT, '干货泡发与分碗',
    '干料重（g）,泡发增重倍数（泡发后重÷干重）,每碗用泡发料（g）。泡发后重 = 干料重×倍数；输出泡发后总重（g）、可盛满碗数（碗）与剩余（g）',
    '50,4,150', {
      '计算': s => {
        const [dry, mult, perBowl] = numArgs(s, 3)
        range(dry, '干料重', 1, 10000)
        range(mult, '泡发增重倍数', 1, 20)
        range(perBowl, '每碗用泡发料', 5, 5000)
        const soaked = dry * mult
        const bowls = down(soaked / perBowl)
        const rem = clean(soaked - bowls * perBowl)
        return '泡发后约 ' + fmt(soaked, 2) + ' g；每碗 ' + fmt(perBowl, 2) + ' g 可盛满 ' + bowls + ' 碗，剩余 ' + fmtMin(rem, 2) + ' g'
      }
    })

  // 16. 火锅涮料按人备
  add('pantry-hotpot-shop', CAT, '火锅涮料按人备',
    '用餐人数（人）,每人肉片（g）,每人蔬菜（g）,每人丸滑（g）,加菜余量率（%）。各类备料 = 人数×每人量×(1+余量率÷100)；输出肉片、蔬菜、丸滑（g）与合计（g、kg）',
    '6,250,300,120,15', {
      '计算': s => {
        const [people, meat, veg, balls, buf] = numArgs(s, 5)
        int(people, '用餐人数', 1, 100)
        range(meat, '每人肉片', 0, 3000)
        range(veg, '每人蔬菜', 0, 3000)
        range(balls, '每人丸滑', 0, 3000)
        range(buf, '加菜余量率', 0, 100)
        if (meat + veg + balls <= 0) fail('每人肉片、蔬菜、丸滑不能全为 0')
        const f = people * (1 + buf / 100)
        const a = meat * f, b = veg * f, c = balls * f, total = a + b + c
        return '肉片 ' + fmtMin(a, 2) + ' g；蔬菜 ' + fmtMin(b, 2) + ' g；丸滑 ' + fmtMin(c, 2) + ' g；合计 ' + fmtMin(total, 2) + ' g（' + fmtMin(total / 1000, 3) + ' kg，按 ' + people + ' 人、余量率 ' + fmtMin(buf, 2) + '% 计）'
      }
    })

  // 17. 水果拼盘采购：净果肉占比 + 可食率 → 毛重
  add('pantry-fruit-platter', CAT, '水果拼盘采购',
    '人数（人）,每人净果肉（g）,水果A净果肉占比（%）,A可食率（%）,水果B净果肉占比（%）,B可食率（%）,水果C可食率（%）。C 占比 = 100−A−B（须大于 0）；可食率 = 净果肉÷毛重×100；输出每种水果净果肉（g）、采购毛重（g）与毛重合计（g、kg）',
    '8,150,40,85,35,70,60', {
      '计算': s => {
        const [people, perNet, shareA, edA, shareB, edB, edC] = numArgs(s, 7)
        int(people, '人数', 1, 200)
        range(perNet, '每人净果肉', 20, 2000)
        const checkPct = (v, label) => {
          finite(v, label)
          if (!(v > 0 && v <= 100)) fail(label + '必须大于 0 且不超过 100%')
          return v
        }
        checkPct(shareA, '水果A净果肉占比')
        checkPct(shareB, '水果B净果肉占比')
        if (!(shareA + shareB < 100)) fail('水果A与水果B的净果肉占比之和必须小于 100%（其余归水果C）')
        checkPct(edA, '水果A可食率')
        checkPct(edB, '水果B可食率')
        checkPct(edC, '水果C可食率')
        const shareC = 100 - shareA - shareB
        const netTotal = people * perNet
        let grossTotal = 0
        const parts = [['水果A', shareA, edA], ['水果B', shareB, edB], ['水果C', shareC, edC]].map(([name, share, ed]) => {
          const net = netTotal * share / 100
          const gross = net / (ed / 100)
          grossTotal += gross
          return name + '（占比 ' + fmt(share, 2) + '%）：净果肉 ' + fmtMin(net, 2) + ' g，可食率 ' + fmt(ed, 2) + '%，采购毛重 ' + fmtMin(gross, 2) + ' g'
        })
        return '净果肉合计 ' + fmtMin(netTotal, 2) + ' g（' + people + ' 人×' + fmt(perNet, 2) + ' g）；' + parts.join('；') + '；毛重合计 ' + fmtMin(grossTotal, 2) + ' g（' + fmtMin(grossTotal / 1000, 3) + ' kg）'
      }
    })

  // 18. 主粮可用天数：库存 → 整餐 → 整天 + 零头
  add('pantry-stock-days', CAT, '主粮可用天数',
    '现有存粮（g）,每餐用量（g）,每天餐数（餐）。先求每天用量（g）与可吃满的整餐数（向下取整），再折算整天数（天）；输出共可吃满餐数、整天数、零头餐数与最后余量（g）',
    '5000,75,2', {
      '计算': s => {
        const [stock, perMeal, perDay] = numArgs(s, 3)
        range(stock, '现有存粮', 1, 1e8)
        range(perMeal, '每餐用量', 10, 5000)
        int(perDay, '每天餐数', 1, 6)
        const daily = perMeal * perDay
        const meals = down(stock / perMeal)
        const days = Math.floor(meals / perDay)
        const extra = meals - days * perDay
        const left = clean(stock - meals * perMeal)
        let tail
        if (extra > 0) tail = '可吃满 ' + days + ' 整天，另可再吃 ' + extra + ' 餐' + (left > 0 ? '，最后余 ' + fmtMin(left, 2) + ' g（不足 1 餐）' : '，刚好用完')
        else if (left > 0) tail = '可吃满 ' + days + ' 整天，最后余 ' + fmtMin(left, 2) + ' g（不足 1 餐）'
        else tail = '可吃满 ' + days + ' 整天，刚好用完'
        return '每天用量 ' + fmt(daily, 2) + ' g；共可吃满 ' + meals + ' 餐；' + tail
      }
    })

  // 19. 烧烤炭量估算：耗炭 → 备用 → 整袋
  add('pantry-bbq-charcoal', CAT, '烧烤炭量估算',
    '烤炉数（个）,烧烤时长（h）,每炉每小时耗炭（kg）,备用率（%）,每袋木炭净重（kg）。需炭 = 烤炉数×时长×每炉每小时耗炭×(1+备用率÷100)；向上取整到整袋，输出需炭（kg）、整袋数（袋）、实购（kg）与余量（kg）',
    '2,3,1.2,20,5', {
      '计算': s => {
        const [grills, hours, rate, buf, bag] = numArgs(s, 5)
        int(grills, '烤炉数', 1, 20)
        range(hours, '烧烤时长', 0.5, 24)
        range(rate, '每炉每小时耗炭', 0.1, 20)
        range(buf, '备用率', 0, 100)
        range(bag, '每袋木炭净重', 0.5, 50)
        const need = grills * hours * rate * (1 + buf / 100)
        if (need > 10000) fail('需炭量超过 10000 kg，请检查输入')
        const bags = up(need / bag)
        const actual = bags * bag
        const surplus = clean(actual - need)
        return '需炭 ' + fmt(need, 2) + ' kg（' + grills + ' 炉×' + fmt(hours, 2) + ' h×' + fmt(rate, 2) + ' kg/h，含 ' + fmt(buf, 2) + '% 备用）；每袋 ' + fmt(bag, 2) + ' kg 需买 ' + bags + ' 袋，实购 ' + fmt(actual, 2) + ' kg，余量 ' + fmtMin(surplus, 2) + ' kg'
      }
    })

  /* ==================== 三、采购清单处理（11 项） ==================== */

  // 20. 采购清单合并：同名同单位求和
  add('pantry-list-merge', CAT, '采购清单合并',
    '每行填 品名,数量,单位（如 鸡蛋,6,个；牛奶,500,mL），最多 200 行。同名且同单位的行合并求和（单位英文不区分大小写），同名不同单位分别列出；按首次出现顺序输出每种食材的合计数量与单位',
    '鸡蛋,6,个\n牛奶,500,mL\n鸡蛋,4,个\n西红柿,3,个\n牛奶,250,mL', {
      '计算': s => {
        const rows = dataLines(s, 30000, 200)
        const map = new Map(), order = []
        for (const row of rows) {
          const f = fieldsOf(row.text, 3, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行品名')
          const qty = qtyOf(f[1], '「' + name + '」数量')
          const unit = unitField(f[2], '「' + name + '」单位')
          const key = name + '\u0000' + unit.toLowerCase()
          if (!map.has(key)) { map.set(key, { name, unit, qty: 0 }); order.push(key) }
          map.get(key).qty += qty
        }
        const out = order.map(k => {
          const it = map.get(k)
          return it.name + ' ' + fmt(it.qty, 4) + ' ' + it.unit
        })
        return '共 ' + rows.length + ' 行，合并为 ' + out.length + ' 项：' + out.join('；')
      }
    })

  // 21. 采购重量单位统一：g/kg/斤/两 → 克后按品名合并
  add('pantry-list-unify', CAT, '采购重量单位统一',
    '每行填 品名,数量,单位；仅支持重量单位 g、克、kg、千克、公斤、斤、市斤、两（1 kg=1000 g，1 斤=500 g，1 两=50 g），最多 200 行。按品名把各行换算成克后合并，输出每种食材的克数（g）与总重量（g、kg）',
    '排骨,1,kg\n排骨,500,g\n排骨,2,斤\n五花肉,1.5,斤', {
      '计算': s => {
        const rows = dataLines(s, 30000, 200)
        const units = new Map([['g', 1], ['克', 1], ['kg', 1000], ['千克', 1000], ['公斤', 1000], ['斤', 500], ['市斤', 500], ['两', 50]])
        const map = new Map(), order = []
        for (const row of rows) {
          const f = fieldsOf(row.text, 3, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行品名')
          const qty = qtyOf(f[1], '「' + name + '」数量')
          const unit = unitField(f[2], '「' + name + '」单位')
          const factor = units.get(unit.toLowerCase())
          if (factor == null) fail('第 ' + row.no + ' 行单位「' + unit + '」不支持，仅支持 g、克、kg、千克、公斤、斤、市斤、两')
          const grams = qty * factor
          if (!map.has(name)) { map.set(name, { grams: 0 }); order.push(name) }
          map.get(name).grams += grams
        }
        let total = 0
        const parts = order.map(n => {
          const g = map.get(n).grams
          total += g
          return n + '：' + fmt(g, 4) + ' g'
        })
        return '共 ' + rows.length + ' 行，按品名合并为 ' + parts.length + ' 种：' + parts.join('；') + '；总重量 ' + fmt(total, 4) + ' g（' + fmt(total / 1000, 6) + ' kg）'
      }
    })

  // 22. 库存冲抵采购
  add('pantry-list-stock', CAT, '库存冲抵采购',
    '每行填 品名,需要量,现有库存,单位（同一行前后单位一致，如 g、mL、个、袋），最多 100 行。净采购量 = max(需要量−现有库存, 0)；逐项输出是否需买、缺口数量或库存结余（单位同该行），并统计需买项数',
    '鸡蛋,10,4,个\n牛奶,1000,1000,mL\n鸡胸肉,750,500,g', {
      '计算': s => {
        const rows = dataLines(s, 30000, 100)
        const parts = [], needBuy = []
        for (const row of rows) {
          const f = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行品名')
          const need = qtyOf(f[1], '「' + name + '」需要量')
          const have = range(numField(f[2], '「' + name + '」现有库存'), '「' + name + '」现有库存', 0, 1e9)
          const unit = unitField(f[3], '「' + name + '」单位')
          if (have + 1e-12 < need) {
            const gap = clean(need - have)
            needBuy.push(name)
            parts.push(name + '：需买 ' + fmtMin(gap, 4) + ' ' + unit + '（需要 ' + fmtMin(need, 4) + '，库存 ' + fmtMin(have, 4) + ' ' + unit + '）')
          } else if (Math.abs(have - need) <= 1e-12) {
            parts.push(name + '：无需购买，库存刚好（' + fmtMin(need, 4) + ' ' + unit + '）')
          } else {
            parts.push(name + '：无需购买，结余 ' + fmtMin(clean(have - need), 4) + ' ' + unit + '（需要 ' + fmtMin(need, 4) + '，库存 ' + fmtMin(have, 4) + ' ' + unit + '）')
          }
        }
        return parts.join('；') + '；共 ' + rows.length + ' 项，需买 ' + needBuy.length + ' 项' + (needBuy.length ? '（' + needBuy.join('、') + '）' : '')
      }
    })

  // 23. 整包采购换算
  add('pantry-list-packs', CAT, '整包采购换算',
    '每行填 品名,需要量,每包规格,单位（需要量与规格同单位，如 g、mL、个、张），最多 100 行。需买包数（包）= 向上取整(需要量÷每包规格)；输出每项的包数、实购量与多余量（单位同该行），以及总包数（包）',
    '鸡蛋,10,6,个\n牛奶,1000,250,mL\n饺子皮,45,30,张', {
      '计算': s => {
        const rows = dataLines(s, 30000, 100)
        const parts = []
        let totalPacks = 0
        for (const row of rows) {
          const f = fieldsOf(row.text, 4, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行品名')
          const need = qtyOf(f[1], '「' + name + '」需要量')
          const spec = qtyOf(f[2], '「' + name + '」每包规格')
          const unit = unitField(f[3], '「' + name + '」单位')
          const packs = up(need / spec)
          if (packs > 1e9) fail('「' + name + '」需买包数过多，请检查数量与规格')
          const actual = packs * spec
          const extra = clean(actual - need)
          totalPacks += packs
          parts.push(name + '：' + packs + ' 包，实购 ' + fmtMin(actual, 4) + ' ' + unit + '，余 ' + fmtMin(extra, 4) + ' ' + unit)
        }
        return parts.join('；') + '；合计 ' + totalPacks + ' 包'
      }
    })

  // 24. 采购预算对照
  add('pantry-list-budget', CAT, '采购预算对照',
    '首行填 预算（元，最多两位小数）；随后每行填 品名,数量,单价（元，最多两位小数），最多 100 项。每项小计 = 数量×单价（四舍五入到分）；输出各项小计（元）、合计、预算余额或超支（元）及预算使用率（%）',
    '500\n排骨,2,28.5\n玉米,3,4.2\n酱油,1,12.8', {
      '计算': s => {
        const rows = dataLines(s, 30000, 101)
        const f0 = fieldsOf(rows[0].text, 1, '首行')
        const budget = yuanField(f0[0], '预算', 1e8)
        if (rows.length < 2) fail('首行之后至少填写一行 品名,数量,单价')
        let total = 0
        const parts = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 3, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行品名')
          const qty = qtyOf(r[1], '「' + name + '」数量', 100000)
          const price = yuanField(r[2], '「' + name + '」单价', 1000000)
          const sub = Math.round(qty * price)
          total += sub
          parts.push(name + '：' + fmt(qty, 4) + '×' + money(price) + ' = ' + money(sub) + ' 元')
        }
        let tail
        if (total <= budget) {
          const ratio = budget > 0 ? total / budget * 100 : 0
          tail = '预算 ' + money(budget) + ' 元，余额 ' + money(budget - total) + ' 元（使用 ' + fmt(ratio, 2) + '%）'
        } else {
          tail = '预算 ' + money(budget) + ' 元，超支 ' + money(total - budget) + ' 元' + (budget > 0 ? '（使用 ' + fmt(total / budget * 100, 2) + '%）' : '（预算为 0）')
        }
        return parts.join('；') + '；合计 ' + money(total) + ' 元；' + tail
      }
    })

  // 25. 大小包采购方案：枚举大包数，求覆盖需要量的最低花费
  add('pantry-list-bulk-deal', CAT, '大小包采购方案',
    '需要量（g，1–200000）,大包净含量（g，1–200000）,大包价格（元，最多两位小数）,小包净含量（g，1–200000）,小包价格（元，最多两位小数）。可买任意非负整数包的大、小包装并允许超量，求覆盖需要量的最低花费方案；同时列出只买大包、只买小包的花费（元）与实买量（g）',
    '1200,500,18.9,200,8.5', {
      '计算': s => {
        const [need, lg, lp, sg, sp] = numArgs(s, 5)
        range(need, '需要量', 1, 200000)
        range(lg, '大包净含量', 1, 200000)
        range(sg, '小包净含量', 1, 200000)
        const lpC = centsOf(lp, '大包价格', 1e7)
        const spC = centsOf(sp, '小包价格', 1e7)
        if (lpC <= 0) fail('大包价格必须大于 0')
        if (spC <= 0) fail('小包价格必须大于 0')
        const maxK = up(need / lg)
        let best = null
        for (let k = 0; k <= maxK; k++) {
          const rem = need - k * lg
          const sCnt = rem > 1e-9 ? Math.max(1, up(rem / sg)) : 0
          const cost = k * lpC + sCnt * spC
          const packs = k + sCnt
          if (best == null || cost < best.cost || (cost === best.cost && (packs < best.k + best.s || (packs === best.k + best.s && k > best.k)))) {
            best = { k, s: sCnt, cost }
          }
        }
        const kL = maxK
        const kS = up(need / sg)
        const pureL = kL * lpC
        const pureS = kS * spC
        const amt = best.k * lg + best.s * sg
        const pureLAmt = kL * lg, pureSAmt = kS * sg
        return '最优方案：大包 ' + best.k + ' 包 + 小包 ' + best.s + ' 包，实买 ' + fmt(amt, 3) + ' g，花费 ' + money(best.cost) + ' 元；只买大包：' + kL + ' 包（' + fmt(pureLAmt, 3) + ' g）花 ' + money(pureL) + ' 元，最优方案省 ' + money(pureL - best.cost) + ' 元；只买小包：' + kS + ' 包（' + fmt(pureSAmt, 3) + ' g）花 ' + money(pureS) + ' 元，最优方案省 ' + money(pureS - best.cost) + ' 元'
      }
    })

  // 26. 同品单价比较：每 100 g 单价
  add('pantry-list-compare', CAT, '同品单价比较',
    '每行填 名称,净含量（g）,价格（元，最多两位小数），至少 2 行、最多 30 行。求每 100 g 单价（元/100 g），标出最低价，并给出其余各项比最低价高出的百分比（%）',
    '鸡蛋,1500,18.9\n鸡蛋,900,12.5\n鸡蛋,3000,35.8', {
      '计算': s => {
        const rows = dataLines(s, 30000, 30)
        if (rows.length < 2) fail('至少填写 2 行 名称,净含量,价格 才能比较')
        const items = []
        for (const row of rows) {
          const f = fieldsOf(row.text, 3, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行名称')
          const net = range(numField(f[1], '「' + name + '」净含量'), '「' + name + '」净含量', 1, 100000)
          const price = yuanField(f[2], '「' + name + '」价格', 1e6)
          if (price <= 0) fail('「' + name + '」价格必须大于 0')
          items.push({ name, net, price, unit: price / net })
        }
        const min = Math.min(...items.map(x => x.unit))
        const TOL = 1e-9
        const parts = items.map((x, i) => {
          const label = '第' + (i + 1) + '行 ' + x.name + '（' + fmt(x.net, 2) + ' g，' + money(x.price) + ' 元）'
          if (Math.abs(x.unit - min) <= TOL) return label + '：每 100 g ' + fmtMin(x.unit, 4) + ' 元【最低价】'
          return label + '：每 100 g ' + fmtMin(x.unit, 4) + ' 元，比最低价高 ' + fmtMin((x.unit / min - 1) * 100, 2) + '%'
        })
        return '共 ' + items.length + ' 项，按每 100 g 单价比较：' + parts.join('；')
      }
    })

  // 27. 净菜采购折算
  add('pantry-list-trim', CAT, '净菜采购折算',
    '每行填 品名,净用量（g）,可食率（%，净用量占毛重比例），最多 50 行。采购毛重 = 净用量÷可食率×100，损耗 = 毛重−净用量；逐项输出毛重（g）与损耗（g），并给出净重合计、毛重合计（g、kg）与损耗合计（g）',
    '西兰花,300,70\n胡萝卜,200,85\n荷兰豆,150,90', {
      '计算': s => {
        const rows = dataLines(s, 30000, 50)
        let sumNet = 0, sumGross = 0
        const parts = []
        for (const row of rows) {
          const f = fieldsOf(row.text, 3, '第 ' + row.no + ' 行')
          const name = nameField(f[0], '第 ' + row.no + ' 行品名')
          const net = range(numField(f[1], '「' + name + '」净用量'), '「' + name + '」净用量', 0.01, 1e6)
          const ed = numField(f[2], '「' + name + '」可食率')
          if (!(ed > 0 && ed <= 100)) fail('「' + name + '」可食率必须大于 0 且不超过 100%')
          const gross = net / (ed / 100)
          sumNet += net
          sumGross += gross
          parts.push(name + '：净用量 ' + fmtMin(net, 2) + ' g → 毛重 ' + fmtMin(gross, 2) + ' g（损耗 ' + fmtMin(gross - net, 2) + ' g，可食率 ' + fmt(ed, 2) + '%）')
        }
        return parts.join('；') + '；净重合计 ' + fmtMin(sumNet, 2) + ' g，毛重合计 ' + fmtMin(sumGross, 2) + ' g（' + fmtMin(sumGross / 1000, 3) + ' kg，损耗合计 ' + fmtMin(sumGross - sumNet, 2) + ' g）'
      }
    })

  // 28. 采购清单核对：计划段 vs 实买段，空行分隔
  add('pantry-list-diff', CAT, '采购清单核对',
    '用空行分隔两段：空行前为计划清单，空行后为实买清单；每行填 品名,数量,单位（如 g、mL、个、张），同品名在两段中的单位须一致（最多各 100 行）。逐项标出 一致/少买/多买/未买/计划外及差异数量，并统计计划项数、各类项数与计划外项数',
    '鸡蛋,10,个\n牛奶,1000,mL\n西红柿,5,个\n饺子皮,30,张\n\n鸡蛋,10,个\n牛奶,800,mL\n西红柿,8,个', {
      '计算': s => {
        if (typeof s !== 'string') fail('请输入文本')
        if (s.length > 30000) fail('输入过长，请控制在 30000 个字符以内')
        const raw = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(x => x.trim())
        while (raw.length && !raw[0]) raw.shift()
        while (raw.length && !raw[raw.length - 1]) raw.pop()
        if (!raw.length) fail('输入为空，请按示例格式填写两段清单')
        const sections = [[]]
        for (const line of raw) {
          if (!line) {
            if (sections[sections.length - 1].length) sections.push([])
          } else sections[sections.length - 1].push(line)
        }
        if (sections.length !== 2 || sections.some(sec => !sec.length)) fail('请用且仅用一个空行分隔计划清单与实买清单（两段均不能为空，段内不要留空行）')
        const parse = (sec, label) => {
          if (sec.length > 100) fail(label + '最多 100 行')
          const map = new Map()
          sec.forEach((text, idx) => {
            const no = idx + 1
            const f = fieldsOf(text, 3, label + '第 ' + no + ' 行')
            const name = nameField(f[0], label + '第 ' + no + ' 行品名')
            const qty = qtyOf(f[1], '「' + name + '」数量')
            const unit = unitField(f[2], '「' + name + '」单位')
            if (map.has(name)) fail(label + '中「' + name + '」重复，请合并为一行')
            map.set(name, { qty, unit })
          })
          return map
        }
        const plan = parse(sections[0], '计划清单'), actual = parse(sections[1], '实买清单')
        const parts = []
        const stat = { same: 0, less: 0, more: 0, missing: 0, extra: 0 }
        for (const [name, p] of plan) {
          const a = actual.get(name)
          if (!a) {
            stat.missing++
            parts.push('未买：' + name + ' ' + fmtMin(p.qty, 4) + ' ' + p.unit)
            continue
          }
          if (a.unit.toLowerCase() !== p.unit.toLowerCase()) fail('「' + name + '」在计划清单与实买清单中的单位不一致（' + p.unit + ' 与 ' + a.unit + '）')
          const diff = clean(a.qty - p.qty)
          if (Math.abs(diff) <= 1e-9) {
            stat.same++
            parts.push('一致：' + name + ' ' + fmtMin(p.qty, 4) + ' ' + p.unit)
          } else if (diff < 0) {
            stat.less++
            parts.push('少买：' + name + ' 少 ' + fmtMin(-diff, 4) + ' ' + p.unit + '（计划 ' + fmtMin(p.qty, 4) + '，实买 ' + fmtMin(a.qty, 4) + ' ' + p.unit + '）')
          } else {
            stat.more++
            parts.push('多买：' + name + ' 多 ' + fmtMin(diff, 4) + ' ' + p.unit + '（计划 ' + fmtMin(p.qty, 4) + '，实买 ' + fmtMin(a.qty, 4) + ' ' + p.unit + '）')
          }
        }
        for (const [name, a] of actual) {
          if (!plan.has(name)) {
            stat.extra++
            parts.push('计划外：' + name + ' ' + fmtMin(a.qty, 4) + ' ' + a.unit)
          }
        }
        parts.push('计划 ' + plan.size + ' 项：一致 ' + stat.same + ' 项、少买 ' + stat.less + ' 项、多买 ' + stat.more + ' 项、未买 ' + stat.missing + ' 项；计划外 ' + stat.extra + ' 项')
        return parts.join('；')
      }
    })

  // 29. 拼单运费按金额分摊（最大余数法到分）
  add('pantry-list-groupbuy', CAT, '拼单运费按金额分摊',
    '首行填 运费（元，0–100000，最多两位小数）；随后每行填 参与者,商品金额（元，>0，最多两位小数），最多 100 人。运费按各人商品金额占比分摊，用最大余数法保留到分（保证分摊合计等于运费）；输出每人的商品金额、分摊运费与应付合计（元）及整单合计（元）',
    '10\n张三,33.33\n李四,33.33\n王五,33.34', {
      '计算': s => {
        const rows = dataLines(s, 30000, 101)
        const f0 = fieldsOf(rows[0].text, 1, '首行')
        const freight = yuanField(f0[0], '运费', 100000)
        if (rows.length < 2) fail('首行之后至少填写一行 参与者,商品金额')
        const seen = new Set(), people = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 2, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行参与者')
          if (seen.has(name)) fail('参与者「' + name + '」重复，请加编号区分')
          seen.add(name)
          const amount = yuanField(r[1], '「' + name + '」商品金额', 1e6)
          if (amount <= 0) fail('「' + name + '」商品金额必须大于 0')
          people.push({ name, amount })
        }
        const total = people.reduce((a, p) => a + p.amount, 0)
        const shares = people.map(p => {
          const num = freight * p.amount
          return { cents: Math.floor(num / total), rem: num % total }
        })
        const allocated = shares.reduce((a, x) => a + x.cents, 0)
        const centsLeft = freight - allocated
        const order = shares.map((_, i) => i).sort((i, j) => shares[j].rem - shares[i].rem || i - j)
        for (let k = 0; k < centsLeft; k++) shares[order[k]].cents += 1
        const parts = people.map((p, i) => p.name + '：商品 ' + money(p.amount) + ' 元 + 运费 ' + money(shares[i].cents) + ' 元 = ' + money(p.amount + shares[i].cents) + ' 元')
        return '运费 ' + money(freight) + ' 元按商品金额占比分摊；' + parts.join('；') + '；合计：商品 ' + money(total) + ' 元 + 运费 ' + money(freight) + ' 元 = ' + money(total + freight) + ' 元'
      }
    })

  // 30. 采购满减比选：多档满减中找可用且实付最低的一档
  add('pantry-list-promo', CAT, '采购满减比选',
    '首行填 采购总额（元，>0，最多两位小数）；随后每行填 满额门槛（元）,立减金额（元）（均为 >0，立减须小于门槛），1–20 档。比较所有满足 总额≥门槛 的档位，输出各档实付（元）与最省方案（实付、省下金额与省下比例 %）；无可用档位时按原价',
    '268\n100,10\n200,25\n300,50', {
      '计算': s => {
        const rows = dataLines(s, 30000, 21)
        const f0 = fieldsOf(rows[0].text, 1, '首行')
        const total = yuanField(f0[0], '采购总额', 1e8)
        if (total <= 0) fail('采购总额必须大于 0')
        if (rows.length < 2) fail('首行之后至少填写一行 满额门槛,立减金额')
        const tiers = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 2, '第 ' + rows[i].no + ' 行')
          const th = yuanField(r[0], '第 ' + rows[i].no + ' 行满额门槛', 1e8)
          const cut = yuanField(r[1], '第 ' + rows[i].no + ' 行立减金额', 1e8)
          if (th <= 0) fail('第 ' + rows[i].no + ' 行满额门槛必须大于 0')
          if (cut <= 0) fail('第 ' + rows[i].no + ' 行立减金额必须大于 0')
          if (cut >= th) fail('第 ' + rows[i].no + ' 行立减金额必须小于满额门槛')
          tiers.push({ th, cut })
        }
        let best = -1, bestPay = Infinity
        const parts = []
        tiers.forEach((t, i) => {
          const tag = '满' + fmt(t.th / 100, 2) + '减' + fmt(t.cut / 100, 2)
          if (total >= t.th) {
            const pay = total - t.cut
            if (pay < bestPay) { bestPay = pay; best = i }
            parts.push(tag + '：可用，实付 ' + money(pay) + ' 元')
          } else {
            parts.push(tag + '：不可用（还差 ' + money(t.th - total) + ' 元）')
          }
        })
        let tail
        if (best < 0) tail = '无可用满减档位，按原价实付 ' + money(total) + ' 元'
        else {
          const t = tiers[best]
          tail = '最省：满' + fmt(t.th / 100, 2) + '减' + fmt(t.cut / 100, 2) + '，实付 ' + money(bestPay) + ' 元，省 ' + money(t.cut) + ' 元（省 ' + fmt(t.cut / total * 100, 2) + '%）'
        }
        return '采购总额 ' + money(total) + ' 元；' + parts.join('；') + '；' + tail
      }
    })

  /* ==================== 四、餐会分份与聚会安排（10 项） ==================== */

  // 31. 桌餐菜数规划：到场率 → 桌数 → 各菜数
  add('pantry-party-dishes', CAT, '桌餐菜数规划',
    '邀请人数（人）,预计到场率（%，1–100）,每桌人数（人）,每桌荤菜数（道）,每桌素菜数（道）,每桌汤品数（道）。预计到场 = 邀请人数×到场率÷100；桌数（桌）= 向上取整(预计到场÷每桌人数)；各菜总数（道）= 桌数×每桌道数；输出预计到场（人）、桌数与各类菜品数',
    '20,85,8,4,3,1', {
      '计算': s => {
        const [invited, rate, perTable, meat, veg, soup] = numArgs(s, 6)
        int(invited, '邀请人数', 1, 100000)
        range(rate, '预计到场率', 1, 100)
        int(perTable, '每桌人数', 1, 50)
        int(meat, '每桌荤菜数', 0, 30)
        int(veg, '每桌素菜数', 0, 30)
        int(soup, '每桌汤品数', 0, 30)
        if (meat + veg + soup <= 0) fail('每桌荤菜、素菜、汤品数不能全为 0')
        const arrive = invited * rate / 100
        const tables = up(arrive / perTable)
        const m = tables * meat, v = tables * veg, sp = tables * soup, all = m + v + sp
        return '预计到场 ' + fmt(arrive, 2) + ' 人（邀请 ' + invited + ' 人×' + fmt(rate, 2) + '%）；需备 ' + tables + ' 桌（每桌 ' + perTable + ' 人）；荤菜 ' + m + ' 道、素菜 ' + v + ' 道、汤品 ' + sp + ' 道，共 ' + all + ' 道'
      }
    })

  // 32. 披萨分份加购
  add('pantry-party-pizza', CAT, '披萨分份加购',
    '现有披萨（张，可为 0）,每张切块数（块）,人数（人）,每人至少（块）。现有总块数不足 人数×每人至少 时，求至少需再加购几张（每张同样切块数）；输出是否够、加购张数（张）、分配后每人块数（块）与余块（块）；分配按每人先均分、余块从第 1 人起各多 1 块',
    '2,8,10,2', {
      '计算': s => {
        const [pizzas, slices, people, atLeast] = numArgs(s, 4)
        int(pizzas, '现有披萨', 0, 1000)
        int(slices, '每张切块数', 1, 100)
        int(people, '人数', 1, 10000)
        int(atLeast, '每人至少', 1, 100)
        const total = pizzas * slices
        const need = people * atLeast
        let finalTotal = total, note
        if (total >= need) {
          note = '现有 ' + pizzas + ' 张共 ' + total + ' 块，够 ' + people + ' 人每人至少 ' + atLeast + ' 块（需 ' + need + ' 块）'
        } else {
          const short = need - total
          const extra = up(short / slices)
          finalTotal = total + extra * slices
          note = '现有 ' + pizzas + ' 张共 ' + total + ' 块，按 ' + people + ' 人×' + atLeast + ' 块还差 ' + short + ' 块；至少再加购 ' + extra + ' 张（每张 ' + slices + ' 块），共 ' + finalTotal + ' 块'
        }
        const base = Math.floor(finalTotal / people), rem = finalTotal % people
        let dist
        if (rem > 0) dist = '每人先分 ' + base + ' 块，余 ' + rem + ' 块（前 ' + rem + ' 人各 ' + (base + 1) + ' 块，其余 ' + (people - rem) + ' 人各 ' + base + ' 块）'
        else dist = '每人分 ' + base + ' 块，刚好分完'
        return note + '；' + dist
      }
    })

  // 33. 披萨尺寸换算：圆面积折算
  add('pantry-party-pizza-area', CAT, '披萨尺寸换算',
    '小披萨直径（cm）,小披萨数量（张）,大披萨直径（cm）。按圆面积 π×(直径÷2)² 求小披萨总面积（cm²）、单张大披萨面积（cm²）、面积相当于几张（张），以及全部换购大披萨至少需买几张（张）和面积差（cm²）',
    '25,2,35', {
      '计算': s => {
        const [dSmall, count, dLarge] = numArgs(s, 3)
        range(dSmall, '小披萨直径', 5, 200)
        int(count, '小披萨数量', 1, 200)
        range(dLarge, '大披萨直径', 5, 200)
        const areaSmall = Math.PI * Math.pow(dSmall / 2, 2)
        const areaLarge = Math.PI * Math.pow(dLarge / 2, 2)
        const totalSmall = areaSmall * count
        const eq = totalSmall / areaLarge
        const need = up(eq)
        const totalLarge = need * areaLarge
        const diff = Math.abs(totalLarge - totalSmall) < 1e-7 ? 0 : totalLarge - totalSmall
        const diffText = diff === 0 ? '面积刚好相等' : (diff > 0 ? '比小披萨总面积多 ' + fmtMin(diff, 2) + ' cm²' : '比小披萨总面积少 ' + fmtMin(-diff, 2) + ' cm²')
        return count + ' 张直径 ' + fmt(dSmall, 2) + ' cm 小披萨总面积 ' + fmtMin(totalSmall, 2) + ' cm²；1 张直径 ' + fmt(dLarge, 2) + ' cm 大披萨面积 ' + fmtMin(areaLarge, 2) + ' cm²；面积相当于 ' + fmtMin(eq, 2) + ' 张大披萨；全部换购大披萨至少需买 ' + need + ' 张（总面积 ' + fmtMin(totalLarge, 2) + ' cm²，' + diffText + '）'
      }
    })

  // 34. 聚餐公共费用分摊：公共费用按人头均摊到分
  add('pantry-party-aa', CAT, '聚餐公共费用分摊',
    '首行填 公共费用（元，0–1000000，最多两位小数，如场地费、包间费）；随后每行填 姓名,个人消费（元，最多两位小数），最多 100 人。公共费用按人头均摊，用最大余数法保留到分（除不尽的分从第 1 人起各多 0.01 元）；输出每人的公共分摊与应付合计、整场合计与人均（元）',
    '120\n张三,88\n李四,62.5\n王五,105', {
      '计算': s => {
        const rows = dataLines(s, 30000, 101)
        const f0 = fieldsOf(rows[0].text, 1, '首行')
        const shared = yuanField(f0[0], '公共费用', 1e6)
        if (rows.length < 2) fail('首行之后至少填写一行 姓名,个人消费')
        const seen = new Set(), people = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 2, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行姓名')
          if (seen.has(name)) fail('姓名「' + name + '」重复，请加编号区分')
          seen.add(name)
          people.push({ name, spend: yuanField(r[1], '「' + name + '」个人消费', 1e7) })
        }
        const n = people.length
        const base = Math.floor(shared / n), rem = shared % n
        const personalTotal = people.reduce((a, p) => a + p.spend, 0)
        const grand = shared + personalTotal
        const parts = people.map((p, i) => {
          const sh = base + (i < rem ? 1 : 0)
          return p.name + '：个人 ' + money(p.spend) + ' 元 + 公共 ' + money(sh) + ' 元 = ' + money(p.spend + sh) + ' 元'
        })
        const note = rem > 0 ? '（按 ' + n + ' 人均摊，除不尽的 ' + rem + ' 分依次由前 ' + rem + ' 人各多 0.01 元）' : '（按 ' + n + ' 人均摊）'
        return '公共费用 ' + money(shared) + ' 元' + note + '；' + parts.join('；') + '；合计：个人 ' + money(personalTotal) + ' 元 + 公共 ' + money(shared) + ' 元 = ' + money(grand) + ' 元（人均约 ' + fmtMin(grand / n / 100, 2) + ' 元）'
      }
    })

  // 35. 百家宴供需：需求 = 人数×每人份数，供应 = 各户带菜之和
  add('pantry-party-potluck', CAT, '百家宴供需',
    '首行填 参加人数（人）,每人吃菜份数（份，1 份 = 一人份菜量）；随后每行填 带菜人,带菜份数（份，>0），最多 100 户。需求（份）= 人数×每人份数；供应（份）= 各户带菜份数之和；输出需求、供应、缺口或富余（份）、人均供应（份/人）与户均带菜（份/户）',
    '12,2\n张三,8\n李四,6\n王五,5', {
      '计算': s => {
        const rows = dataLines(s, 30000, 101)
        const f0 = fieldsOf(rows[0].text, 2, '首行')
        const people = int(numField(f0[0], '参加人数'), '参加人数', 1, 500)
        const perPerson = range(numField(f0[1], '每人吃菜份数'), '每人吃菜份数', 0.1, 20)
        if (rows.length < 2) fail('首行之后至少填写一行 带菜人,带菜份数')
        const seen = new Set(), bringers = []
        for (let i = 1; i < rows.length; i++) {
          const r = fieldsOf(rows[i].text, 2, '第 ' + rows[i].no + ' 行')
          const name = nameField(r[0], '第 ' + rows[i].no + ' 行带菜人')
          if (seen.has(name)) fail('带菜人「' + name + '」重复，请合并份数或加编号')
          seen.add(name)
          bringers.push(qtyOf(r[1], '「' + name + '」带菜份数', 1e6))
        }
        const demand = people * perPerson
        const supply = bringers.reduce((a, x) => a + x, 0)
        const diff = clean(supply - demand)
        const head = people + ' 人×' + fmt(perPerson, 2) + ' 份，需求 ' + fmtMin(demand, 2) + ' 份；' + bringers.length + ' 户共带 ' + fmtMin(supply, 2) + ' 份（户均 ' + fmtMin(supply / bringers.length, 2) + ' 份，人均供应 ' + fmtMin(supply / people, 2) + ' 份）'
        let tail
        if (Math.abs(diff) <= 1e-9) tail = '供需刚好平衡'
        else if (diff > 0) tail = '富余 ' + fmtMin(diff, 2) + ' 份（人均多 ' + fmtMin(diff / people, 2) + ' 份）'
        else tail = '缺口 ' + fmtMin(-diff, 2) + ' 份（人均缺 ' + fmtMin(-diff / people, 2) + ' 份）'
        return head + '；' + tail
      }
    })

  // 36. 剩菜打包分配：盒数取整后尽量均分给各户
  add('pantry-party-doggy-bag', CAT, '剩菜打包分配',
    '剩菜总量（g）,每盒容量（g）,分给户数（户）。需盒数（盒）= 向上取整(剩菜总量÷每盒容量)；把盒数尽量平均分给各户（盒数÷户数的余数从第 1 户起各多 1 盒）；输出需盒数、均分后每盒约重（g）与各户盒数、约重（g）',
    '1600,500,3', {
      '计算': s => {
        const [total, cap, homes] = numArgs(s, 3)
        range(total, '剩菜总量', 1, 100000)
        range(cap, '每盒容量', 1, 10000)
        int(homes, '分给户数', 1, 100)
        const boxes = up(total / cap)
        const avg = total / boxes
        const base = Math.floor(boxes / homes), rem = boxes % homes
        const perHome = []
        for (let h = 1; h <= homes; h++) {
          const b = base + (h <= rem ? 1 : 0)
          perHome.push('第 ' + h + ' 户 ' + b + ' 盒（约 ' + fmt(b * avg, 2) + ' g）')
        }
        const uneven = rem > 0 ? '；盒数无法整除，前 ' + rem + ' 户各多 1 盒' : ''
        const zero = base === 0 && rem < homes ? '；有 ' + (homes - rem) + ' 户未分到盒' : ''
        return '剩菜 ' + fmt(total, 2) + ' g，每盒容量 ' + fmt(cap, 2) + ' g，需 ' + boxes + ' 盒' + uneven + '；尽量均分后每盒约 ' + fmt(avg, 2) + ' g；' + homes + ' 户分配：' + perHome.join('，') + zero
      }
    })

  // 37. 汤品按勺分碗
  add('pantry-party-ladle', CAT, '汤品按勺分碗',
    '汤品总量（mL）,每勺容量（mL）,每碗勺数（勺）,人数（人）。每碗汤量 = 每勺容量×每碗勺数；可盛满碗数（碗）= 向下取整(汤品总量÷每碗汤量)；输出每碗（mL）、可盛满碗数、余汤（mL），并对照人数说明是否够每人一碗及多出或还差的汤量（mL）与约合碗数（碗）',
    '3500,120,2,14', {
      '计算': s => {
        const [total, ladle, spoons, people] = numArgs(s, 4)
        range(total, '汤品总量', 1, 100000)
        range(ladle, '每勺容量', 1, 500)
        int(spoons, '每碗勺数', 1, 20)
        int(people, '人数', 1, 1000)
        const perBowl = ladle * spoons
        const full = down(total / perBowl)
        const rem = clean(total - full * perBowl)
        const head = '每碗 ' + fmt(perBowl, 4) + ' mL（' + fmt(ladle, 4) + ' mL×' + spoons + ' 勺）；可盛满 ' + full + ' 碗，余汤 ' + fmtMin(rem, 4) + ' mL'
        if (full >= people) {
          const extra = full - people
          const extraMl = clean(total - people * perBowl)
          if (extra === 0) return head + '；' + people + ' 人每人一碗后，整碗刚好分完' + (rem > 0 ? '，另余汤 ' + fmtMin(rem, 4) + ' mL' : '，没有剩余')
          return head + '；够 ' + people + ' 人每人一碗，分后还多 ' + extra + ' 整碗（连同余汤共多 ' + fmtMin(extraMl, 4) + ' mL）'
        }
        const shortMl = clean(people * perBowl - total)
        return head + '；不够 ' + people + ' 人每人一碗：需 ' + fmt(people * perBowl, 4) + ' mL，现有 ' + fmt(total, 4) + ' mL，还差 ' + fmtMin(shortMl, 4) + ' mL（约 ' + fmtMin(shortMl / perBowl, 4) + ' 碗）'
      }
    })

  // 38. 拼餐带菜轮值表：按户号跨次循环
  add('pantry-party-rotate', CAT, '拼餐带菜轮值表',
    '户数（户，2–50）,聚餐次数（次，1–52）,每次带菜户数（户/次，不超过户数）。按户号 1…N 连续循环安排每次的带菜户（跨次接着循环，不因换次重置），输出每次的带菜户号与各户轮值次数（次，最多相差 1 次）',
    '4,5,2', {
      '计算': s => {
        const [homes, events, perEvent] = numArgs(s, 3)
        int(homes, '户数', 2, 50)
        int(events, '聚餐次数', 1, 52)
        int(perEvent, '每次带菜户数', 1, 50)
        if (perEvent > homes) fail('每次带菜户数不能超过户数 ' + homes)
        const slots = events * perEvent
        const base = Math.floor(slots / homes), rem = slots % homes
        const counts = []
        for (let h = 1; h <= homes; h++) counts.push(h + '户 ' + (base + (h <= rem ? 1 : 0)) + ' 次')
        const sessions = []
        for (let e = 0; e < events; e++) {
          const who = []
          for (let j = 0; j < perEvent; j++) who.push(((e * perEvent + j) % homes) + 1)
          sessions.push('第' + (e + 1) + '次 ' + who.join('、') + ' 户')
        }
        return homes + ' 户、' + events + ' 次聚餐、每次 ' + perEvent + ' 户带菜；每次带菜：' + sessions.join(' → ') + '；各户轮值次数：' + counts.join('、')
      }
    })

  // 39. 餐会托盘摆盘：方形网格
  add('pantry-party-tray', CAT, '餐会托盘摆盘',
    '托盘内长（cm）,托盘内宽（cm）,每只点心直径（cm）,相邻点心间距（cm，可为 0）,点心总数（只）。按方形网格整齐摆放：每列只数 = 向下取整((托盘内长+间距)÷(直径+间距))，每行只数同理（最外圈不留间距）；输出每盘行数（行）、列数（列）、只数（只），需托盘数（个）、末盘只数（只）与空位数（个）',
    '50,35,8,2,40', {
      '计算': s => {
        const [L, W, d, gap, total] = numArgs(s, 5)
        range(L, '托盘内长', 1, 500)
        range(W, '托盘内宽', 1, 500)
        range(d, '每只点心直径', 0.5, 100)
        range(gap, '相邻点心间距', 0, 50)
        int(total, '点心总数', 1, 100000)
        const cols = down((L + gap) / (d + gap))
        const rows = down((W + gap) / (d + gap))
        if (cols < 1 || rows < 1) fail('托盘放不下 1 只点心（托盘 ' + fmt(L) + '×' + fmt(W) + ' cm，直径 ' + fmt(d) + ' cm，间距 ' + fmt(gap) + ' cm）')
        const per = cols * rows
        const trays = up(total / per)
        const last = total - (trays - 1) * per
        const spare = per - last
        const tail = last === per ? '满盘' : '空 ' + spare + ' 个位'
        if (trays === 1) return '每盘可摆 ' + rows + ' 行 × ' + cols + ' 列 = ' + per + ' 只；' + total + ' 只只需 1 个托盘，装 ' + last + ' 只（' + tail + '）'
        return '每盘可摆 ' + rows + ' 行 × ' + cols + ' 列 = ' + per + ' 只；' + total + ' 只需 ' + trays + ' 个托盘，前 ' + (trays - 1) + ' 盘各 ' + per + ' 只，末盘 ' + last + ' 只（' + tail + '）'
      }
    })

  // 40. 分份重量偏差
  add('pantry-party-portion-check', CAT, '分份重量偏差',
    '成品总重（g）,计划份数（份）,每份标准重（g）,允许偏差（%，如 5 表示 ±5%，可为 0）。每份均分重 = 总重÷份数；偏差（%）= (均分重−标准重)÷标准重×100%；输出均分重（g）、偏差（%）、每份差（g）、总量差（g）、允许的每份重量范围（g）与是否合格',
    '2000,10,195,5', {
      '计算': s => {
        const [total, count, std, tol] = numArgs(s, 4)
        range(total, '成品总重', 1, 1e6)
        int(count, '计划份数', 1, 1000)
        range(std, '每份标准重', 0.1, 100000)
        range(tol, '允许偏差', 0, 50)
        const per = total / count
        const dev = clean((per - std) / std * 100)
        const perDiff = clean(per - std)
        const totalDiff = clean(total - count * std)
        const low = std * (1 - tol / 100), high = std * (1 + tol / 100)
        const ok = Math.abs(dev) <= tol + 1e-9
        const devText = (dev > 0 ? '+' : '') + fmtMin(dev, 2) + '%'
        const perText = Math.abs(perDiff) <= 1e-9 ? '与标准持平' : (perDiff > 0 ? '每份多 ' + fmtMin(perDiff, 3) + ' g' : '每份少 ' + fmtMin(-perDiff, 3) + ' g')
        const totText = Math.abs(totalDiff) <= 1e-9 ? '总量与标准持平' : (totalDiff > 0 ? '总量多 ' + fmtMin(totalDiff, 3) + ' g' : '总量少 ' + fmtMin(-totalDiff, 3) + ' g')
        const judge = ok ? '在 ±' + fmtMin(tol, 2) + '% 允许范围内：合格' : '超出 ±' + fmtMin(tol, 2) + '% 允许范围：偏' + (dev > 0 ? '大' : '小')
        return '每份均分 ' + fmtMin(per, 3) + ' g（标准 ' + fmtMin(std, 3) + ' g），偏差 ' + devText + '（' + perText + '，' + totText + '）；允许范围 ' + fmtMin(low, 3) + ' g 到 ' + fmtMin(high, 3) + ' g；' + judge
      }
    })
})()
