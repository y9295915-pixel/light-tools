/* barcodes.js — 条码与商品编码计算工具集（35 项，cat=office，id=barcodes-*）
 * 轻工具注册格式：add(id, 'office', 中文名, 说明含格式与限制, 示例字符串, {'处理': s => 非空字符串})
 * 浏览器依赖轻工具全局 add；直接运行 node barcodes.js 执行内置示例与边界自测。
 * 全部离线数字/文本计算：仅做编码校验、结构拆解、纠错候选、码字与排版数据，
 * 不制作真实凭证、不伪造身份、不提供 ISBN 相关工具（已有 ISBN 校验/转换）。
 */
;(() => {
  'use strict'

  const local = {}
  const add = typeof globalThis.add === 'function'
    ? globalThis.add
    : function (id, cat, name, desc, sample, actions) {
        local[id] = { id, cat, name, desc, sample, actions }
      }

  const fail = msg => { throw new Error(msg) }
  const asText = v => (typeof v === 'string' ? v : (v == null ? '' : String(v)))
  const raw = (s, max = 20000) => {
    const t = asText(s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
    if (!t) fail('输入不能为空')
    if (t.length > (max || 20000)) fail('输入过长，请限制在 ' + (max || 20000) + ' 个字符以内')
    return t
  }
  const cleanNum = (s, label) => {
    const t = asText(s == null ? '' : s).trim()
    if (!t) fail((label || '号码') + '不能为空')
    const c = t.replace(/[\s\-‐‑‒–—―－_]/g, '')
    if (!c) fail((label || '号码') + '不能为空')
    if (!/^\d+$/.test(c)) fail((label || '号码') + '只能包含数字、空格和连字符')
    return c
  }
  const num = (v, label) => {
    const t = asText(v).trim()
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) fail((label || '数值') + '不是有效数字：' + t)
    const x = Number(t)
    if (!Number.isFinite(x)) fail((label || '数值') + '超出可计算范围')
    return x
  }
  const fmt = x => {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可计算范围')
    if (Object.is(x, -0)) x = 0
    let s = x.toFixed(4)
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
    return s === '-0' ? '0' : s
  }
  const int = (v, label, lo, hi) => {
    const x = num(v, label)
    if (!Number.isSafeInteger(x)) fail(label + '必须是整数')
    if (x < lo || x > hi) fail(label + '必须在 ' + lo + '~' + hi + ' 之间')
    return x
  }
  const rangeNum = (v, label, lo, hi) => {
    const x = num(v, label)
    if (x < lo || x > hi) fail(label + '必须在 ' + fmt(lo) + '~' + fmt(hi) + ' 之间')
    return x
  }
  const splitParts = (s, count, hint) => {
    const parts = raw(s).replace(/[，、;；]/g, ',').split(',')
    if (parts.length !== count) fail('需要 ' + count + ' 项（' + hint + '），实际 ' + parts.length + ' 项')
    return parts.map(x => x.trim())
  }
  const lines = (s, max) => {
    const text = asText(s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    if (text.length > 200000) fail('输入过长，请限制在 200000 个字符以内')
    const arr = text.trimEnd().split('\n').map(x => x.trim())
    if (arr.length > max) fail('最多支持 ' + max + ' 行')
    const out = []
    arr.forEach((x, i) => { if (x) out.push({ no: i + 1, text: x }) })
    if (!out.length) fail('没有找到有效内容')
    return out
  }

  /* ---------- GS1 模 10 校验位（从右往左权重 3,1 交替） ---------- */
  function weighted10(body) {
    let sum = 0, w = 3
    for (let i = body.length - 1; i >= 0; i--) {
      sum += (body.charCodeAt(i) - 48) * w
      w = w === 3 ? 1 : 3
    }
    return sum
  }
  const mod10 = body => (10 - (weighted10(body) % 10)) % 10
  const gtinName = len => ({ 8: 'GTIN-8 / EAN-8', 12: 'GTIN-12 / UPC-A', 13: 'GTIN-13 / EAN-13', 14: 'GTIN-14' })[len] || ('GTIN-' + len)
  const validGtin = d => [8, 12, 13, 14].includes(d.length) && Number(d[d.length - 1]) === mod10(d.slice(0, -1))
  const checkErr = (d, label) => {
    const exp = mod10(d.slice(0, -1))
    fail((label || gtinName(d.length)) + ' 校验位错误：应为 ' + exp + '，实际 ' + d[d.length - 1] + '（加权和 ' + weighted10(d.slice(0, -1)) + '）')
  }

  /* ---------- EAN/UPC 数位编码表（7 模块） ---------- */
  const L_CODE = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
  const G_CODE = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
  const R_CODE = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
  const EAN13_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
  const EAN8_PARITY = ['LLL', null, 'LLG', null, 'LGL', null, 'LGG', null, 'GLL']

  /* UPC-E 展开为 12 位 UPC-A（按第 6 位压缩数据选择四种零抑制模式） */
  function expandUpcE(d) {
    if (d.length !== 8) fail('UPC-E 应为 8 位（首位 0/1 + 6 位压缩数据 + 校验位），实际 ' + d.length + ' 位')
    if (d[0] !== '0' && d[0] !== '1') fail('UPC-E 首位数制码只能是 0 或 1，实际 ' + d[0])
    const N = d[0], p = d.slice(1, 7), C = d[7]
    const M = N + p.slice(0, 2), tail = p.slice(2, 5), last = p[5]
    let a12, rule
    if ('012'.includes(last)) {
      a12 = M + last + '0000' + tail + C
      rule = '末位 ' + last + '：厂商末位 + 4 个零'
    } else if (last === '3') {
      a12 = M + p[2] + '00000' + p[3] + p[4] + C
      rule = '末位 3：5 个零位于第 5~9 位'
    } else if (last === '4') {
      a12 = M + p.slice(2, 4) + '00000' + p[4] + C
      rule = '末位 4：5 个零位于第 6~10 位'
    } else {
      a12 = M + tail + '0000' + last + C
      rule = '末位 ' + last + '：4 个零 + 商品末位'
    }
    const exp = mod10(a12.slice(0, 11))
    if (Number(C) !== exp) fail('UPC-E 校验位错误：展开为 UPC-A ' + a12 + ' 后校验位应为 ' + exp + '，实际 ' + C)
    return { a12, rule, ck: C }
  }

  /* ---------- Code 39 宽窄元素表（9 元素：条空交替，n=窄，w=宽） ---------- */
  const C39 = {
    '0': 'NnNwWnWnN', '1': 'WnNwNnNnW', '2': 'NnWwNnNnW', '3': 'WnWwNnNnN', '4': 'NnNwWnNnW',
    '5': 'WnNwWnNnN', '6': 'NnWwWnNnN', '7': 'NnNwNnWnW', '8': 'WnNwNnWnN', '9': 'NnWwNnWnN',
    'A': 'WnNnNwNnW', 'B': 'NnWnNwNnW', 'C': 'WnWnNwNnN', 'D': 'NnNnWwNnW', 'E': 'WnNnWwNnN',
    'F': 'NnWnWwNnN', 'G': 'NnNnNwWnW', 'H': 'WnNnNwWnN', 'I': 'NnWnNwWnN', 'J': 'NnNnWwWnN',
    'K': 'WnNnNnNwW', 'L': 'NnWnNnNwW', 'M': 'WnWnNnNwN', 'N': 'NnNnWnNwW', 'O': 'WnNnWnNwN',
    'P': 'NnWnWnNwN', 'Q': 'NnNnNnWwW', 'R': 'WnNnNnWwN', 'S': 'NnWnNnWwN', 'T': 'NnNnWnWwN',
    'U': 'WwNnNnNnW', 'V': 'NwWnNnNnW', 'W': 'WwWnNnNnN', 'X': 'NwNnWnNnW', 'Y': 'WwNnWnNnN',
    'Z': 'NwWnWnNnN', '-': 'NwNnNnWnW', '.': 'WwNnNnWnN', ' ': 'NwWnNnWnN',
    '$': 'NwNwNwNnN', '/': 'NwNwNnNwN', '+': 'NwNnNwNwN', '%': 'NnNwNwNwN', '*': 'NwNnWnWnN'
  }
  const C39_VALUES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'

  /* ---------- Code 93 字符集（0~42 数据，43~46 为全 ASCII 移位） ---------- */
  const C93_VALUES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'
  const c93Val = ch => C93_VALUES.indexOf(ch)

  /* ---------- Code 128 码字模式（0~106，11 模块；106 为停止符） ---------- */
  const C128_PATTERNS = [
    '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
    '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
    '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
    '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
    '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
    '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
    '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
    '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
    '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
    '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
    '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
    '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
    '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
    '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
    '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
    '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
    '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
    '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
    '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
    '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
    '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
    '11010011100', '11000111010'
  ]
  function runsOf(pattern) {
    const out = []
    let i = 0
    while (i < pattern.length) {
      let j = i
      while (j < pattern.length && pattern[j] === pattern[i]) j++
      out.push(j - i)
      i = j
    }
    return out
  }
  function c128Auto(text) {
    const n = text.length
    const sets = ['A', 'B', 'C']
    const startCode = { A: 103, B: 104, C: 105 }
    const switchCode = { A: 101, B: 100, C: 99 }
    const dp = Array.from({ length: n + 1 }, () => [null, null, null])
    for (let si = 0; si < 3; si++) dp[0][si] = { cost: 0, tokens: [startCode[sets[si]]] }
    for (let i = 0; i <= n; i++) {
      for (let pass = 0; pass < 3; pass++) {
        for (let si = 0; si < 3; si++) {
          const cur = dp[i][si]
          if (!cur) continue
          for (let tj = 0; tj < 3; tj++) {
            if (tj === si) continue
            const tks = [switchCode[sets[tj]]]
            const cost = cur.cost + tks.length * 100 + 1
            if (!dp[i][tj] || cost < dp[i][tj].cost) dp[i][tj] = { cost, tokens: cur.tokens.concat(tks) }
          }
        }
      }
      for (let si = 0; si < 3; si++) {
        const cur = dp[i][si]
        if (!cur || i >= n) continue
        const s = sets[si], c = text.charCodeAt(i)
        const put = (j, tj, tks) => {
          const cost = cur.cost + tks.length * 100
          if (!dp[j][tj] || cost < dp[j][tj].cost) dp[j][tj] = { cost, tokens: cur.tokens.concat(tks) }
        }
        if (s === 'A') put(i + 1, si, c <= 95 ? [c] : [98, c - 32])
        else if (s === 'B') put(i + 1, si, c >= 32 ? [c - 32] : [98, c])
        if (s === 'C' && i + 1 < n && /[0-9]/.test(text[i]) && /[0-9]/.test(text[i + 1])) {
          put(i + 2, si, [Number(text.slice(i, i + 2))])
        }
      }
    }
    let best = null
    for (let si = 0; si < 3; si++) if (dp[n][si] && (!best || dp[n][si].cost < best.cost)) best = dp[n][si]
    if (!best) fail('该文本无法用 Code 128 编码')
    const codes = best.tokens.slice()
    let sum = codes[0], weight = 0
    for (let k = 1; k < codes.length; k++) { weight++; sum += weight * codes[k] }
    const check = sum % 103
    return { start: codes[0], data: codes.slice(1), check, codes: codes.concat([check, 106]) }
  }

  /* ---------- GS1 常见前缀离线简表 ---------- */
  const PREFIXES = [
    ['000', '019', '美国 / 加拿大'], ['020', '029', '限制流通（店内码）'],
    ['030', '039', '美国 / 加拿大'], ['040', '049', '美国 / 加拿大'],
    ['050', '059', '美国 / 加拿大'], ['060', '139', '美国 / 加拿大'],
    ['200', '299', '限制流通（店内码）'], ['300', '379', '法国 / 摩纳哥'],
    ['380', '380', '保加利亚'], ['383', '383', '斯洛文尼亚'], ['385', '385', '克罗地亚'],
    ['387', '387', '波黑'], ['389', '389', '黑山'], ['400', '440', '德国'],
    ['450', '459', '日本'], ['460', '469', '俄罗斯'], ['471', '471', '中国台湾'],
    ['474', '474', '爱沙尼亚'], ['475', '475', '拉脱维亚'], ['477', '477', '立陶宛'],
    ['478', '478', '乌兹别克斯坦'], ['479', '479', '斯里兰卡'], ['480', '480', '菲律宾'],
    ['481', '481', '白俄罗斯'], ['482', '482', '乌克兰'], ['485', '485', '亚美尼亚'],
    ['486', '486', '格鲁吉亚'], ['487', '487', '哈萨克斯坦'], ['489', '489', '中国香港'],
    ['490', '499', '日本'], ['500', '509', '英国'], ['520', '521', '希腊'],
    ['528', '528', '黎巴嫩'], ['529', '529', '塞浦路斯'], ['530', '530', '阿尔巴尼亚'],
    ['535', '535', '马耳他'], ['539', '539', '爱尔兰'], ['540', '549', '比利时 / 卢森堡'],
    ['560', '560', '葡萄牙'], ['569', '569', '冰岛'], ['570', '579', '丹麦'],
    ['590', '590', '波兰'], ['594', '594', '罗马尼亚'], ['599', '599', '匈牙利'],
    ['600', '601', '南非'], ['603', '603', '加纳'], ['608', '608', '巴林'],
    ['611', '611', '摩洛哥'], ['615', '615', '尼日利亚'], ['616', '616', '肯尼亚'],
    ['618', '618', '科特迪瓦'], ['619', '619', '突尼斯'], ['620', '620', '坦桑尼亚'],
    ['622', '622', '埃及'], ['624', '624', '利比亚'], ['625', '625', '约旦'],
    ['626', '626', '伊朗'], ['627', '627', '科威特'], ['628', '628', '沙特阿拉伯'],
    ['629', '629', '阿联酋'], ['640', '649', '芬兰'], ['690', '699', '中国大陆'],
    ['700', '709', '挪威'], ['730', '739', '瑞典'], ['740', '749', '危地马拉'],
    ['750', '750', '墨西哥'], ['754', '755', '加拿大'], ['760', '769', '瑞士'],
    ['770', '771', '哥伦比亚'], ['775', '775', '秘鲁'], ['779', '779', '阿根廷'],
    ['780', '780', '智利'], ['789', '790', '巴西'], ['800', '839', '意大利'],
    ['840', '849', '西班牙'], ['858', '858', '斯洛伐克'], ['859', '859', '捷克'],
    ['860', '860', '塞尔维亚'], ['865', '865', '蒙古'], ['868', '869', '土耳其'],
    ['870', '879', '荷兰'], ['880', '881', '韩国'], ['884', '884', '柬埔寨'],
    ['885', '885', '泰国'], ['888', '888', '新加坡'], ['890', '890', '印度'],
    ['893', '893', '越南'], ['896', '896', '巴基斯坦'], ['899', '899', '印度尼西亚'],
    ['900', '919', '奥地利'], ['930', '939', '澳大利亚'], ['940', '949', '新西兰'],
    ['950', '951', 'GS1 全球办公室'], ['955', '955', '马来西亚'], ['958', '958', '中国澳门'],
    ['960', '969', 'GS1 全球办公室']
  ]
  function prefixLookup(d) {
    const p = d.slice(0, 3).padEnd(3, '0')
    const hit = PREFIXES.find(([a, b]) => p >= a && p <= b)
    if (!hit) fail('未收录该前缀码段（' + p + '）；离线简表仅含常见 GS1 前缀')
    return { range: hit[0] === hit[1] ? hit[0] : hit[0] + '-' + hit[1], label: hit[2], digits: p }
  }

  /* ---------- GS1 应用标识符常见表（长度规则） ---------- */
  const AI_FIXED = {
    '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6,
    '20': 2, '422': 3, '402': 17,
    '410': 13, '411': 13, '412': 13, '413': 13, '414': 13, '415': 13, '416': 13, '417': 13
  }
  const AI_VAR = {
    '10': 20, '21': 20, '22': 20, '30': 8, '37': 8, '40': 30, '240': 30, '241': 30,
    '250': 20, '251': 20, '400': 30, '401': 30, '420': 20, '421': 15,
    '4300': 20, '4301': 20, '4302': 20, '4303': 20, '4304': 20, '4305': 20
  }
  const AI_DESC = {
    '00': 'SSCC 物流单元', '01': 'GTIN 贸易项目', '02': '内含物 GTIN', '10': '批号',
    '11': '生产日期', '12': '到期付款日', '13': '包装日期', '15': '此日期前最佳',
    '16': '此日期前销售', '17': '有效期', '20': '变体', '21': '序列号',
    '22': 'HRI 批号', '30': '项目数量', '37': '消费单元数量', '40': '客户订单号',
    '420': '收货方邮编', '421': '收货方国家及邮编', '422': '原产国', '414': '物理位置 GLN'
  }
  const DATE_AI = ['11', '12', '13', '15', '16', '17']
  function aiRule(ai) {
    if (Object.hasOwn(AI_FIXED, ai)) return { fixed: AI_FIXED[ai] }
    if (Object.hasOwn(AI_VAR, ai)) return { max: AI_VAR[ai] }
    fail('未收录应用标识符 AI ' + ai + '；本工具仅支持内置常见 AI 表，定长 AI 须按标准位数输入')
  }
  function checkDate(s, ai) {
    const yy = Number(s.slice(0, 2)), mm = Number(s.slice(2, 4)), dd = Number(s.slice(4, 6))
    const year = 2000 + yy
    const dim = new Date(year, mm, 0).getDate()
    if (mm < 1 || mm > 12 || dd < 1 || dd > dim) fail('AI ' + ai + ' 日期 ' + s + ' 不是有效的 YYMMDD 日期')
    return year + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0')
  }
  function aiCheckValue(ai, val) {
    if (ai === '00') {
      if (val.length !== 18 || !/^\d+$/.test(val)) fail('AI 00 须为 18 位数字')
      if (Number(val[17]) !== mod10(val.slice(0, 17))) fail('AI 00 的 SSCC 校验位错误，应为 ' + mod10(val.slice(0, 17)))
      return '（SSCC 校验通过）'
    }
    if (ai === '01' || ai === '02') {
      if (!/^\d{14}$/.test(val)) fail('AI ' + ai + ' 须为 14 位数字')
      if (Number(val[13]) !== mod10(val.slice(0, 13))) fail('AI ' + ai + ' 的 GTIN 校验位错误，应为 ' + mod10(val.slice(0, 13)))
      return '（GTIN 校验通过）'
    }
    if (ai === '414' || /^41[0-7]$/.test(ai)) {
      if (Number(val[12]) !== mod10(val.slice(0, 12))) fail('AI ' + ai + ' 的 GLN 校验位错误，应为 ' + mod10(val.slice(0, 12)))
      return '（GLN 校验通过）'
    }
    if (DATE_AI.includes(ai)) return '（日期 ' + checkDate(val, ai) + '）'
    return ''
  }

  /* ================= 1. GTIN 校验与类型识别 ================= */
  add('barcodes-gtin-check', 'office', 'GTIN 校验与类型识别',
    '输入 8/12/13/14 位 GTIN（可含空格或连字符），按 GS1 模 10 算法（自右向左权重 3、1 交替）校验校验位并识别 EAN-8/UPC-A/EAN-13/GTIN-14；不处理 ISBN',
    '4006381333931', {
      '处理': s => {
        const d = cleanNum(raw(s), 'GTIN')
        if (![8, 12, 13, 14].includes(d.length)) fail('GTIN 长度应为 8、12、13 或 14 位，实际 ' + d.length + ' 位')
        const body = d.slice(0, -1), sum = weighted10(body), ck = Number(d[d.length - 1]), exp = (10 - sum % 10) % 10
        if (ck !== exp) checkErr(d)
        return gtinName(d.length) + ' 校验通过：' + d + '（校验位 ' + ck + '，加权和 ' + sum + '，补至 ' + (Math.ceil(sum / 10) * 10) + '）'
      }
    })

  /* ================= 2. GTIN 校验位生成 ================= */
  add('barcodes-gtin-calc', 'office', 'GTIN 校验位生成',
    '输入「无校验位数字主体,目标总长（8/12/13/14）」，左侧补零至主体长度并对加权和取模 10 求末位校验数字；仅计算数字，不代表已分配的商品编码',
    '400638133393,13', {
      '处理': s => {
        const p = splitParts(s, 2, '无校验位主体,目标总长')
        const body = cleanNum(p[0], '数字主体')
        const len = int(p[1], '目标总长', 8, 14)
        if (![8, 12, 13, 14].includes(len)) fail('目标总长只能是 8、12、13 或 14')
        if (body.length > len - 1) fail('数字主体 ' + body.length + ' 位超过目标总长所需的 ' + (len - 1) + ' 位')
        const padded = '0'.repeat(len - 1 - body.length) + body
        const sum = weighted10(padded), ck = mod10(padded)
        return '补足主体：' + padded + ' → 加权和 ' + sum + ' → 校验位 ' + ck + ' → 完整 ' + gtinName(len) + '：' + padded + ck
      }
    })

  /* ================= 3. GTIN/EAN/UPC/SSCC 号码清洗 ================= */
  add('barcodes-gtin-clean', 'office', '条码号码清洗',
    '输入含空格、连字符、全角短横或下划线的 GTIN/EAN/UPC/SSCC 文本，去除分隔符输出纯数字与位长类型；仅规范格式，不做校验位判定',
    '400-6381 33393－1', {
      '处理': s => {
        const t = raw(s)
        const c = cleanNum(t, '条码号码')
        if (![8, 12, 13, 14, 18].includes(c.length)) fail('清洗后为 ' + c.length + ' 位，不属于 GTIN(8/12/13/14) 或 SSCC(18) 常见长度')
        return '规范数字：' + c + '（原 ' + t.length + ' 字符 → ' + c.length + ' 位，' + (c.length === 18 ? 'SSCC-18' : gtinName(c.length)) + '）；仅做格式规范，未校验校验位'
      }
    })

  /* ================= 4. 单码纠错提示 ================= */
  add('barcodes-gtin-fix', 'office', '单码纠错提示',
    '输入一个校验失败的 8/12/13/14 位 GTIN 或 18 位 SSCC，枚举「单数字替换」与「相邻两位换位」后能通过模 10 校验的候选（最多列 20 条）；候选仅供核对原始单据，不代表有效商品编号',
    '4006381333938', {
      '处理': s => {
        const d = cleanNum(raw(s), '待纠错号码'), L = d.length
        if (![8, 12, 13, 14, 18].includes(L)) fail('长度应为 8/12/13/14（GTIN）或 18（SSCC），实际 ' + L + ' 位')
        const ok = c => Number(c[L - 1]) === mod10(c.slice(0, -1))
        if (ok(d)) return '该 ' + (L === 18 ? 'SSCC-18' : gtinName(L)) + ' 校验已通过，无需纠错：' + d
        const cands = []
        const tryPos = i => {
          for (let k = 0; k <= 9; k++) {
            if (String(k) === d[i]) continue
            const c = d.slice(0, i) + k + d.slice(i + 1)
            if (ok(c)) cands.push('第 ' + (i + 1) + ' 位 ' + d[i] + '→' + k + '：' + c)
          }
        }
        tryPos(L - 1)
        for (let i = 0; i < L - 1; i++) tryPos(i)
        for (let i = 0; i < L - 1; i++) {
          if (d[i] === d[i + 1]) continue
          const c = d.slice(0, i) + d[i + 1] + d[i] + d.slice(i + 2)
          if (ok(c)) cands.push('第 ' + (i + 1) + '~' + (i + 2) + ' 位换位：' + c)
        }
        if (!cands.length) return '未找到可通过校验的单数字替换或相邻两位换位候选（原码 ' + d + '）；可能存在多处录入错误或长度错误'
        const shown = cands.slice(0, 20)
        return '共 ' + cands.length + ' 个候选（列前 ' + shown.length + ' 个，仅供核对原始单据）：\n' + shown.join('\n')
      }
    })

  /* ================= 5. EAN-13 结构与左右编码 ================= */
  add('barcodes-ean13-parts', 'office', 'EAN-13 结构与编码拆解',
    '输入校验有效的 13 位 EAN-13，拆解首位指引位、左 6 位 L/G 奇偶方案、右 6 位 R 编码与校验位，并给出各级 7 模块数；首位由左侧奇偶模式隐含，不单独画条',
    '4006381333931', {
      '处理': s => {
        const d = cleanNum(raw(s), 'EAN-13')
        if (d.length !== 13) fail('EAN-13 必须是 13 位数字，实际 ' + d.length + ' 位')
        if (Number(d[12]) !== mod10(d.slice(0, 12))) checkErr(d, 'EAN-13')
        const parity = EAN13_PARITY[Number(d[0])]
        const left = [], right = []
        for (let i = 0; i < 6; i++) {
          const dl = Number(d[i + 1]), dr = Number(d[i + 7])
          left.push(d[i + 1] + '(' + parity[i] + ':' + (parity[i] === 'L' ? L_CODE[dl] : G_CODE[dl]) + ')')
          right.push(d[i + 7] + '(R:' + R_CODE[dr] + ')')
        }
        const pf = prefixLookup(d)
        return 'EAN-13 校验通过：' + d + '（校验位 ' + d[12] + '）\n' +
          '前缀段：' + pf.digits + ' → ' + pf.label + '（' + pf.range + '）\n' +
          '首位指引：' + d[0] + ' → 左侧奇偶 ' + parity + '（首位不单独成条）\n' +
          '左 6 位：' + left.join(' ') + '\n右 6 位：' + right.join(' ') + '\n' +
          '模块构成：起始 3 + 左 6×7 + 中间 5 + 右 6×7 + 结束 3 = 95X'
      }
    })

  /* ================= 6. EAN-8 结构与编码拆解 ================= */
  add('barcodes-ean8-parts', 'office', 'EAN-8 结构与编码拆解',
    '输入校验有效的 8 位 EAN-8（首位须为 0/2/4/6/8），拆解 2 位前缀、左 3 位 L/G 奇偶方案、右 4 位 R 编码与校验位，并给出 67X 模块构成',
    '40063812', {
      '处理': s => {
        const d = cleanNum(raw(s), 'EAN-8')
        if (d.length !== 8) fail('EAN-8 必须是 8 位数字，实际 ' + d.length + ' 位')
        const parity = EAN8_PARITY[Number(d[0])]
        if (!parity) fail('EAN-8 首位只能是 0、2、4、6、8，实际为 ' + d[0])
        if (Number(d[7]) !== mod10(d.slice(0, 7))) checkErr(d, 'EAN-8')
        const left = [], right = []
        for (let i = 0; i < 3; i++) {
          const dl = Number(d[i + 1])
          left.push(d[i + 1] + '(' + parity[i] + ':' + (parity[i] === 'L' ? L_CODE[dl] : G_CODE[dl]) + ')')
        }
        for (let i = 0; i < 4; i++) right.push(d[i + 4] + '(R:' + R_CODE[Number(d[i + 4])] + ')')
        const pf = prefixLookup(d)
        return 'EAN-8 校验通过：' + d + '（校验位 ' + d[7] + '）\n' +
          '前缀段：' + pf.digits + ' → ' + pf.label + '（' + pf.range + '）\n' +
          '首位指引：' + d[0] + ' → 左侧奇偶 ' + parity + '\n' +
          '左 3 位：' + left.join(' ') + '\n右 4 位：' + right.join(' ') + '\n' +
          '模块构成：起始 3 + 左 3×7 + 中间 5 + 右 4×7 + 结束 3 = 67X'
      }
    })

  /* ================= 7. UPC-A 结构拆解 ================= */
  add('barcodes-upca-parts', 'office', 'UPC-A 结构拆解',
    '输入校验有效的 12 位 UPC-A，拆解数制码、5 位厂商码、5 位商品码与校验位，并给出对应 13 位 EAN-13 表示；厂商前缀实际位数以 GS1 分配为准',
    '036000291452', {
      '处理': s => {
        const d = cleanNum(raw(s), 'UPC-A')
        if (d.length !== 12) fail('UPC-A 必须是 12 位数字，实际 ' + d.length + ' 位')
        if (Number(d[11]) !== mod10(d.slice(0, 11))) checkErr(d, 'UPC-A')
        return 'UPC-A 校验通过：' + d + '\n' +
          '数制码：' + d[0] + '；厂商码（第 2~6 位，经典划分）：' + d.slice(1, 6) +
          '；商品码（第 7~11 位）：' + d.slice(6, 11) + '；校验位：' + d[11] + '\n' +
          '对应 EAN-13（前补 0）：0' + d + '（具体公司前缀长度以 GS1 分配为准）'
      }
    })

  /* ================= 8. UPC-E 展开 ================= */
  add('barcodes-upce-expand', 'office', 'UPC-E 展开为 UPC-A',
    '输入 8 位 UPC-E（首位 0 或 1 + 6 位压缩数据 + 1 位校验），按第 6 位压缩数据的四种零抑制规则还原 12 位 UPC-A/GTIN-12，并核对展开后的校验位',
    '01234558', {
      '处理': s => {
        const d = cleanNum(raw(s), 'UPC-E')
        const res = expandUpcE(d)
        return 'UPC-E ' + d + ' → UPC-A / GTIN-12：' + res.a12 + '（' + res.rule + '；校验位 ' + res.ck + '；对应 EAN-13：0' + res.a12 + '）'
      }
    })

  /* ================= 9. UPC-A 压缩为 UPC-E ================= */
  add('barcodes-upce-compress', 'office', 'UPC-A 压缩为 UPC-E',
    '输入校验有效的 12 位 UPC-A（首位 0 或 1），按零抑制四种模式返回规范的 8 位 UPC-E；不满足连续 4 个零的压缩条件时报错，不强行压缩',
    '034000005673', {
      '处理': s => {
        const d = cleanNum(raw(s), 'UPC-A')
        if (d.length !== 12) fail('UPC-A 必须是 12 位数字，实际 ' + d.length + ' 位')
        if (Number(d[11]) !== mod10(d.slice(0, 11))) checkErr(d, 'UPC-A')
        if (d[0] !== '0' && d[0] !== '1') fail('UPC-E 仅支持数制码 0 或 1，实际首位 ' + d[0])
        const A = d.slice(0, 11), N = A[0]
        let p, mode
        if ('012'.includes(A[3]) && A.slice(4, 8) === '0000') {
          p = N + A[1] + A[2] + A[8] + A[9] + A[10] + A[3]; mode = '厂商末位 0/1/2 + 4 个零'
        } else if (A.slice(4, 9) === '00000') {
          p = N + A[1] + A[2] + A[3] + A[9] + A[10] + '3'; mode = '5 个零，末位标记 3'
        } else if (A.slice(5, 10) === '00000') {
          p = N + A[1] + A[2] + A[3] + A[4] + A[10] + '4'; mode = '5 个零，末位标记 4'
        } else if (A.slice(6, 10) === '0000' && '56789'.includes(A[10])) {
          p = N + A.slice(1, 6) + A[10]; mode = '4 个零 + 商品末位 5~9'
        } else {
          fail('该 UPC-A 不满足 UPC-E 零压缩条件（需含规定的连续 4 个或 5 个零）')
        }
        return 'UPC-A ' + d + ' → 规范 UPC-E：' + p + d[11] + '（' + mode + '；校验位 ' + d[11] + '；展开可还原原码）'
      }
    })

  /* ================= 10. SSCC-18 校验与拆解 ================= */
  add('barcodes-sscc-check', 'office', 'SSCC-18 校验与拆解',
    '输入 18 位 SSCC（可带 (00) 应用标识符前缀、空格或连字符），按 GS1 模 10 校验并拆解扩展位与其余 17 位；不假定 GS1 公司前缀的具体长度',
    '(00) 306141411234567891', {
      '处理': s => {
        let t = raw(s).replace(/^\(00\)\s*/, '')
        const d = cleanNum(t, 'SSCC')
        if (d.length !== 18) fail('SSCC-18 应为 18 位数字，实际 ' + d.length + ' 位')
        const body = d.slice(0, 17), sum = weighted10(body), ck = Number(d[17]), exp = mod10(body)
        if (ck !== exp) checkErr(d, 'SSCC-18')
        return 'SSCC-18 校验通过：' + d + '（AI (00) 串为 (00)' + d + '）\n' +
          '扩展位：' + d[0] + '；后 16 位（' + d.slice(1, 17) + '）由 GS1 公司前缀（7~10 位）+ 序列号组成，本工具不假定前缀分界\n' +
          '校验位：' + ck + '（加权和 ' + sum + '）'
      }
    })

  /* ================= 11. SSCC-18 校验位生成 ================= */
  add('barcodes-sscc-build', 'office', 'SSCC-18 生成',
    '输入「扩展位(1位),GS1公司前缀(7~10位),序列号」，序列号左侧补零使扩展位+前缀+序列号合计 17 位，再按模 10 求第 18 位；仅作编码计算，不代表已分配 GS1 前缀',
    '3,0614141,123456789', {
      '处理': s => {
        const p = splitParts(s, 3, '扩展位,公司前缀,序列号')
        const ext = cleanNum(p[0], '扩展位'), pre = cleanNum(p[1], '公司前缀'), ser = cleanNum(p[2], '序列号')
        if (ext.length !== 1) fail('扩展位必须是 1 位数字，实际 ' + ext.length + ' 位')
        if (pre.length < 7 || pre.length > 10) fail('GS1 公司前缀通常 7~10 位，实际 ' + pre.length + ' 位')
        const need = 17 - ext.length - pre.length
        if (ser.length > need) fail('序列号 ' + ser.length + ' 位超过可用 ' + need + ' 位')
        const serial = '0'.repeat(need - ser.length) + ser
        const body = ext + pre + serial, ck = mod10(body)
        return '主体 17 位：' + body + '（扩展位 ' + ext + ' + 前缀 ' + pre + ' + 序列号 ' + serial + '）\n' +
          '校验位：' + ck + ' → SSCC-18：' + body + ck + '（AI 串 (00)' + body + ck + '）'
      }
    })

  /* ================= 12. GS1 前缀码段查询 ================= */
  add('barcodes-gs1-prefix', 'office', 'GS1 前缀码段查询',
    '输入 2~3 位前缀数字或完整 GTIN/EAN/SSCC 号码，查询内置离线常见 GS1 前缀段与分配地区/用途；简表非权威名录，不能作为产地证明',
    '6901234567892', {
      '处理': s => {
        const d = cleanNum(raw(s), '前缀或号码')
        if (d.length < 2) fail('请至少输入 2 位前缀数字')
        if (d.length > 18) fail('输入不能超过 18 位')
        const hit = prefixLookup(d)
        return '前缀 ' + hit.digits + ' → ' + hit.label + '（码段 ' + hit.range + '）；离线常见前缀简表，权威分配请以 GS1 官方名录为准，不能作为产地证明'
      }
    })

  /* ================= 13. GTIN 不同长度互转 ================= */
  add('barcodes-gtin-convert', 'office', 'GTIN 长度互转',
    '输入「GTIN,目标位数(8/12/13/14)」，通过左侧补零或仅去除前导零转换表示长度，并核对校验位在补零前后一致；含非零有效位时不能缩短',
    '036000291452,14', {
      '处理': s => {
        const p = splitParts(s, 2, 'GTIN,目标位数')
        const d = cleanNum(p[0], 'GTIN'), len = int(p[1], '目标位数', 8, 14)
        if (![8, 12, 13, 14].includes(len)) fail('目标位数只能是 8、12、13 或 14')
        if (!validGtin(d)) checkErr(d)
        let out
        if (len >= d.length) out = '0'.repeat(len - d.length) + d
        else {
          let t = d
          while (t.length > len && t[0] === '0') t = t.slice(1)
          if (t.length !== len) fail('无法通过去除前导零缩短到 ' + len + ' 位（会丢失非零有效位）')
          out = t
        }
        return gtinName(d.length) + ' ' + d + ' → ' + gtinName(out.length) + '：' + out +
          '（补零不改变 GS1 模 10 校验位 ' + out[out.length - 1] + '，仅改变表示长度）'
      }
    })

  function batchDigits(row, out) {
    try {
      const digits = cleanNum(row.text.replace(/^\(00\)\s*/, ''), '号码')
      if (row.text.startsWith('(00)') && digits.length !== 18) fail('(00) 后须为 18 位 SSCC')
      return digits
    } catch (err) {
      out.push('第 ' + row.no + ' 行：无效（' + err.message + '）')
      return null
    }
  }

  /* ================= 14. 批量条码校验 ================= */
  add('barcodes-batch-check', 'office', '批量条码校验',
    '每行一个 GTIN(8/12/13/14) 或 SSCC-18（允许空格、连字符与 (00) 前缀），逐行输出有效/错误原因并汇总；最多 200 行，空行跳过',
    '4006381333931\n036000291452\n4006381333938\n12345', {
      '处理': s => {
        const rows = lines(s, 200), out = []
        let ok = 0, bad = 0
        for (const r of rows) {
          const d = batchDigits(r, out)
          if (!d) { bad++; continue }
          const label = d.length === 18 ? 'SSCC-18' : gtinName(d.length)
          if (![8, 12, 13, 14, 18].includes(d.length)) {
            bad++; out.push('第 ' + r.no + ' 行：' + d + ' → 无效（长度 ' + d.length + ' 位，应为 8/12/13/14 或 18 位）')
          } else if (Number(d[d.length - 1]) !== mod10(d.slice(0, -1))) {
            bad++; out.push('第 ' + r.no + ' 行：' + d + ' → 无效（' + label + ' 校验位应为 ' + mod10(d.slice(0, -1)) + '，实际 ' + d[d.length - 1] + '）')
          } else {
            ok++; out.push('第 ' + r.no + ' 行：' + d + ' → 有效（' + label + '）')
          }
        }
        return '共 ' + rows.length + ' 行：有效 ' + ok + ' 行，无效 ' + bad + ' 行\n' + out.join('\n')
      }
    })

  /* ================= 15. 批量纠错提示 ================= */
  add('barcodes-batch-fix', 'office', '批量纠错提示',
    '每行一个待核对的 8/12/13/14 位 GTIN 或 18 位 SSCC，逐行给出单数字替换或相邻两位换位的校验通过候选（每行最多 5 条）；最多 50 行，候选仅供核对原始单据',
    '4006381333938\n036000291452', {
      '处理': s => {
        const rows = lines(s, 50), out = []
        let fixed = 0
        for (const r of rows) {
          const d = batchDigits(r, out)
          if (!d) continue
          const L = d.length
          if (![8, 12, 13, 14, 18].includes(L)) {
            out.push('第 ' + r.no + ' 行：' + d + ' → 长度 ' + L + ' 位不在 GTIN/SSCC 范围，不作纠错'); continue
          }
          const ok = c => Number(c[L - 1]) === mod10(c.slice(0, -1))
          if (ok(d)) { out.push('第 ' + r.no + ' 行：' + d + ' → 校验已通过'); continue }
          const cands = []
          const tryPos = i => {
            for (let k = 0; k <= 9 && cands.length < 5; k++) {
              if (String(k) === d[i]) continue
              const c = d.slice(0, i) + k + d.slice(i + 1)
              if (ok(c)) cands.push('第 ' + (i + 1) + ' 位 ' + d[i] + '→' + k + '：' + c)
            }
          }
          tryPos(L - 1)
          for (let i = 0; i < L - 1 && cands.length < 5; i++) {
            if (d[i] === d[i + 1]) continue
            const c = d.slice(0, i) + d[i + 1] + d[i] + d.slice(i + 2)
            if (ok(c)) cands.push('第 ' + (i + 1) + '~' + (i + 2) + ' 位换位：' + c)
          }
          for (let i = 0; i < L - 1 && cands.length < 5; i++) tryPos(i)
          if (cands.length) { fixed++; out.push('第 ' + r.no + ' 行：' + d + ' → 候选（最多 5 条）：\n  ' + cands.join('\n  ')) }
          else out.push('第 ' + r.no + ' 行：' + d + ' → 未找到单数字/相邻换位候选')
        }
        return '共 ' + rows.length + ' 行，' + fixed + ' 行给出纠错候选（仅供核对原始单据）\n' + out.join('\n')
      }
    })

  /* ================= 16. EAN-13 模块数与宽度 ================= */
  add('barcodes-ean13-modules', 'office', 'EAN-13 模块数与排版宽度',
    '输入「13 位 EAN-13,X 尺寸(mm)」，输出起始/左数据/中间/右数据/结束模块数、左右静区（11X/7X）、总模块数与印刷宽度；X 常用 0.264~0.660 mm',
    '4006381333931,0.33', {
      '处理': s => {
        const p = splitParts(s, 2, '13位EAN,X尺寸(mm)')
        const d = cleanNum(p[0], 'EAN-13'), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (d.length !== 13) fail('EAN-13 必须是 13 位数字')
        if (Number(d[12]) !== mod10(d.slice(0, 12))) checkErr(d, 'EAN-13')
        const bars = 3 + 6 * 7 + 5 + 6 * 7 + 3, total = bars + 11 + 7
        return 'EAN-13 ' + d + '：条空 3+42+5+42+3 = ' + bars + 'X；静区左 11X / 右 7X；含静区共 ' + total + 'X\n' +
          'X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(bars * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 17. EAN-8 模块数与宽度 ================= */
  add('barcodes-ean8-modules', 'office', 'EAN-8 模块数与排版宽度',
    '输入「8 位 EAN-8（首位须为 0/2/4/6/8）,X 尺寸(mm)」，校验首位与校验位后给出 3+28+5+28+3 = 67X 条空、左右静区各 7X 及印刷宽度',
    '40063812,0.33', {
      '处理': s => {
        const p = splitParts(s, 2, '8位EAN,X尺寸(mm)')
        const d = cleanNum(p[0], 'EAN-8'), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (d.length !== 8) fail('EAN-8 必须是 8 位数字')
        if (!EAN8_PARITY[Number(d[0])]) fail('EAN-8 首位只能是 0、2、4、6、8')
        if (Number(d[7]) !== mod10(d.slice(0, 7))) checkErr(d, 'EAN-8')
        const bars = 3 + 4 * 7 + 5 + 4 * 7 + 3, total = bars + 7 + 7
        return 'EAN-8 ' + d + '：条空 3+28+5+28+3 = ' + bars + 'X；静区左右各 7X；含静区共 ' + total + 'X\n' +
          'X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(bars * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 18. UPC-A 模块数与宽度 ================= */
  add('barcodes-upca-modules', 'office', 'UPC-A 模块数与排版宽度',
    '输入「12 位 UPC-A,X 尺寸(mm)」，输出 95X 条空与左右各 9X 静区、人眼可读数字位置提示及印刷宽度',
    '036000291452,0.33', {
      '处理': s => {
        const p = splitParts(s, 2, '12位UPC-A,X尺寸(mm)')
        const d = cleanNum(p[0], 'UPC-A'), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (d.length !== 12) fail('UPC-A 必须是 12 位数字')
        if (Number(d[11]) !== mod10(d.slice(0, 11))) checkErr(d, 'UPC-A')
        const bars = 3 + 6 * 7 + 5 + 6 * 7 + 3, total = bars + 9 + 9
        return 'UPC-A ' + d + '：条空 3+42+5+42+3 = ' + bars + 'X；静区左右各 9X（首位/末位数字通常印于静区）；含静区共 ' + total + 'X\n' +
          'X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(bars * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 19. UPC-E 模块数与宽度 ================= */
  add('barcodes-upce-modules', 'office', 'UPC-E 模块数与排版宽度',
    '输入「8 位 UPC-E,X 尺寸(mm)」，先按零抑制规则验证校验位，再输出 3+42+6 = 51X 条空、左 9X/右 7X 静区及印刷宽度',
    '01234558,0.33', {
      '处理': s => {
        const p = splitParts(s, 2, '8位UPC-E,X尺寸(mm)')
        const d = cleanNum(p[0], 'UPC-E'), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (d.length !== 8) fail('UPC-E 必须是 8 位数字')
        const res = expandUpcE(d)
        const bars = 3 + 6 * 7 + 6, total = bars + 9 + 7
        return 'UPC-E ' + d + '（展开 ' + res.a12 + '）：条空 3+42+6 = ' + bars + 'X；静区左 9X / 右 7X；含静区共 ' + total + 'X\n' +
          'X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(bars * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 20. ITF-14 模块数与宽度 ================= */
  add('barcodes-itf14-modules', 'office', 'ITF-14 模块数与排版宽度',
    '输入「14 位 GTIN-14,X 尺寸(mm)」，按交织 2/5 宽窄比 3:1 计算起始 4X + 7 组×18X + 终止 5X = 135X，左右静区各 10X',
    '00036000291452,0.4', {
      '处理': s => {
        const p = splitParts(s, 2, '14位GTIN-14,X尺寸(mm)')
        const d = cleanNum(p[0], 'GTIN-14'), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (d.length !== 14) fail('ITF-14 承载 14 位 GTIN-14，实际输入 ' + d.length + ' 位')
        if (Number(d[13]) !== mod10(d.slice(0, 13))) checkErr(d, 'GTIN-14')
        const bars = 4 + 7 * 18 + 5, total = bars + 10 + 10
        return 'ITF-14（宽窄比 3:1）' + d + '：起始 4X + 7 组×18X + 终止 5X = ' + bars + 'X；静区左右各 10X；含静区共 ' + total + 'X\n' +
          'X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(bars * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 21. Code 39 模块数与宽度 ================= */
  add('barcodes-code39-modules', 'office', 'Code 39 模块数与排版宽度',
    '输入「数据,宽窄比(2或3),X尺寸(mm)」，数据仅支持大写字母/数字/空格/-.$/+%且最多 48 字符，自动加首尾 *；每字符 6 窄 + 3 宽元素，字符间 1X 间隔，静区 10X',
    'ABC-123,3,0.33', {
      '处理': s => {
        const p = splitParts(s, 3, '数据,宽窄比(2或3),X尺寸(mm)')
        const text = raw(p[0]), w = int(p[1], '宽窄比', 2, 3), x = rangeNum(p[2], 'X 尺寸', 0.05, 2)
        if (text.length > 48) fail('Code 39 数据最多 48 个字符')
        for (const ch of text) if (!Object.hasOwn(C39, ch) || ch === '*') fail('Code 39 不支持字符「' + ch + '」（* 仅作起止符，禁止出现在数据中；小写请先转大写）')
        const n = text.length + 2, per = 6 + 3 * w
        const symbol = n * per + (n - 1), total = symbol + 20
        return 'Code 39 *' + text + '*：共 ' + n + ' 个字符（含首尾 *），每字符 ' + per + 'X（宽窄比 1:' + w + '），字符间隔 ' + (n - 1) + 'X\n' +
          '符号 ' + symbol + 'X，左右静区各 10X，含静区共 ' + total + 'X；X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(symbol * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 22. Code 128 模块数与宽度 ================= */
  add('barcodes-code128-modules', 'office', 'Code 128 模块数与排版宽度',
    '输入「可打印 ASCII 文本,X尺寸(mm)」，文本长度 1~48 且字符码 32~126，用 A/B/C 子集自动最优化计算码字数；起始/数据/校验各 11X，停止 13X，静区左右各 10X',
    'ABC-123,0.33', {
      '处理': s => {
        const p = splitParts(s, 2, '可打印ASCII文本,X尺寸(mm)')
        const text = raw(p[0]), x = rangeNum(p[1], 'X 尺寸', 0.05, 2)
        if (!/^[\x20-\x7e]+$/.test(text)) fail('Code 128 本工具仅支持 ASCII 32~126 的可打印字符')
        if (text.length > 48) fail('文本最多 48 个字符')
        const enc = c128Auto(text)
        const k = enc.data.length, symbol = 11 * (k + 2) + 13, total = symbol + 20
        return 'Code 128「' + text + '」：起始码字 ' + enc.start + ' + 数据 ' + k + ' 个 + 校验 ' + enc.check + ' + 停止 106\n' +
          '符号 ' + symbol + 'X（11×' + (k + 2) + '+13），左右静区各 10X，含静区共 ' + total + 'X；X = ' + fmt(x) + ' mm → 符号宽 ' + fmt(symbol * x) + ' mm，含静区总宽 ' + fmt(total * x) + ' mm'
      }
    })

  /* ================= 23. 静区与标签最小宽度 ================= */
  add('barcodes-quiet-zone', 'office', '静区与标签最小宽度',
    '输入「条码条空模块数,X尺寸(mm),每侧静区倍数」，计算左右静区宽度、含静区总模块数与标签所需最小净宽；静区倍数低于 10X 时提示可能影响识读',
    '95,0.33,10', {
      '处理': s => {
        const p = splitParts(s, 3, '条空模块数,X尺寸(mm),每侧静区倍数')
        const bars = int(p[0], '条空模块数', 1, 10000), x = rangeNum(p[1], 'X 尺寸', 0.05, 5), q = rangeNum(p[2], '每侧静区倍数', 1, 50)
        const qz = q * x, total = bars + 2 * q
        const note = q < 10 ? '提示：每侧静区小于常见规范建议的 10X，可能影响扫描识读' : '静区满足常见 ≥10X 建议'
        return '条空 ' + bars + 'X，X = ' + fmt(x) + ' mm；每侧静区 ' + fmt(q) + 'X = ' + fmt(qz) + ' mm\n' +
          '含静区总宽 ' + total + 'X = ' + fmt(total * x) + ' mm（标签净宽须不小于此值）；' + note
      }
    })

  /* ================= 24. X 尺寸与打印像素换算 ================= */
  add('barcodes-dpi-pixels', 'office', '模块像素与 X 尺寸换算',
    '输入「X尺寸(mm),打印分辨率(dpi)」，换算单模块理想像素、四舍五入整数像素及对应实际 X 尺寸与偏差；模块不足 1 像素时报错',
    '0.33,300', {
      '处理': s => {
        const p = splitParts(s, 2, 'X尺寸(mm),打印分辨率(dpi)')
        const x = rangeNum(p[0], 'X 尺寸', 0.05, 5), dpi = rangeNum(p[1], '打印分辨率', 50, 2400)
        const ideal = x / 25.4 * dpi
        if (ideal < 1) fail('单模块仅 ' + fmt(ideal) + ' 像素，低于 1 像素，请增大 X 尺寸或提高分辨率')
        const px = Math.round(ideal), realX = px * 25.4 / dpi, dev = (realX / x - 1) * 100
        return 'X = ' + fmt(x) + ' mm @ ' + fmt(dpi) + ' dpi → 单模块理想 ' + fmt(ideal) + ' 像素，建议取 ' + px + ' 像素\n' +
          '对应实际 X = ' + fmt(realX) + ' mm（偏差 ' + (dev >= 0 ? '+' : '') + fmt(dev) + '%）；宽条取 ' + fmt(2 * px) + ' / ' + fmt(3 * px) + ' 像素'
      }
    })

  /* ================= 25. Code 39 字符集与元素编码 ================= */
  add('barcodes-code39-encode', 'office', 'Code 39 字符编码表',
    '输入 1~16 个 Code 39 数据字符（大写 A-Z、0-9、空格、-.$/+%，* 仅作起止符），逐字符输出校验值与 9 元素宽窄模式（n=窄、w=宽，条空交替）',
    'AB-9', {
      '处理': s => {
        const text = raw(s)
        if (text.length > 16) fail('最多查询 16 个字符')
        const out = []
        for (const ch of text) {
          if (!Object.hasOwn(C39, ch) || ch === '*') fail('字符「' + ch + '」不是 Code 39 数据字符（* 仅作起止符，不支持小写）')
          const pat = C39[ch]
          const wide = []
          for (let i = 0; i < pat.length; i++) if (pat[i] === 'W' || pat[i] === 'w') wide.push(i + 1 + '(' + (i % 2 === 0 ? '条' : '空') + ')')
          out.push(ch === ' ' ? '[空格]' : ch + '（值 ' + C39_VALUES.indexOf(ch) + '）：' + pat + '，宽元素 ' + wide.join('、'))
        }
        return 'Code 39 起止符 * 的元素模式：' + C39['*'] + '\n' + out.join('\n')
      }
    })

  /* ================= 26. Code 128 自动码字编码 ================= */
  add('barcodes-code128-codewords', 'office', 'Code 128 码字序列生成',
    '输入 1~48 个 ASCII 32~126 可打印字符，用动态规划选择 A/B/C 子集最短码字序列，输出起始码字、数据码字、模 103 校验码字与停止码；仅输出码字与排版数据，不生成图片',
    'ABC-123', {
      '处理': s => {
        const text = raw(s)
        if (!/^[\x20-\x7e]+$/.test(text)) fail('仅支持 ASCII 32~126 可打印字符')
        if (text.length > 48) fail('文本最多 48 个字符')
        const enc = c128Auto(text)
        const startName = { 103: 'A', 104: 'B', 105: 'C' }[enc.start]
        const switches = []
        let cur = startName
        enc.data.forEach(v => {
          if (v === 99) { cur = 'C'; switches.push('切至 C(99)') }
          else if (v === 100) { cur = 'B'; switches.push('切至 B(100)') }
          else if (v === 101) { cur = 'A'; switches.push('切至 A(101)') }
          else if (v === 98) switches.push('移位(98)')
        })
        return 'Code 128「' + text + '」：起始 ' + enc.start + '（子集 ' + startName + '）\n' +
          '数据码字（' + enc.data.length + ' 个）：[' + enc.data.join(', ') + ']\n' +
          '子集切换：' + (switches.length ? switches.join(' → ') : '无') + '\n' +
          '模 103 校验码字：' + enc.check + '；停止码：106\n' +
          '完整码字：[' + enc.codes.join(', ') + ']（共 ' + enc.codes.length + ' 个码字）'
      }
    })

  /* ================= 27. Code 128 宽窄模式查询 ================= */
  add('barcodes-code128-patterns', 'office', 'Code 128 码字模式查询',
    '输入 0~106 的单个码字值或逗号分隔的多个值（最多 20 个），输出每个码字的 11 模块 0/1 模式与 6 段宽窄序列（条/空交替）；106 为停止符模式',
    '33,104,106', {
      '处理': s => {
        const parts = raw(s).replace(/[，、;；]/g, ',').split(',')
        if (parts.length > 20) fail('最多查询 20 个码字')
        const out = parts.map(t => {
          const v = int(t, '码字值', 0, 106)
          const pat = C128_PATTERNS[v]
          return v + '：' + pat + '（宽窄 ' + runsOf(pat).join('-') + (v === 106 ? '，停止符号 11 模块 + 终止 2 模块 = 13X' : '') + '）'
        })
        return '共 ' + parts.length + ' 个码字模式：\n' + out.join('\n')
      }
    })

  /* ================= 28. Code 93 双校验位 ================= */
  add('barcodes-code93-check', 'office', 'Code 93 双校验位计算',
    '输入 1~48 个不含校验位的 Code 93 数据（0-9、A-Z、- . 空格 $ / + %），按模 47 计算 C（权重 1~20 循环）与 K（含 C，权重 1~15 循环）双校验字符；输入不含起止符 *',
    'CODE 93', {
      '处理': s => {
        const text = raw(s)
        if (text.length > 48) fail('Code 93 数据最多 48 个字符')
        const vals = []
        for (const ch of text) {
          const v = c93Val(ch)
          if (v < 0 || v > 42) fail('字符「' + ch + '」不在 Code 93 基础字符集（0-9、A-Z、- . 空格 $ / + %）内')
          vals.push(v)
        }
        let sumC = 0
        for (let i = 0; i < vals.length; i++) sumC += vals[vals.length - 1 - i] * (i % 20 + 1)
        const c = sumC % 47
        const all = vals.concat([c])
        let sumK = 0
        for (let i = 0; i < all.length; i++) sumK += all[all.length - 1 - i] * (i % 15 + 1)
        const k = sumK % 47
        return 'Code 93 数据「' + text + '」：值序列 [' + vals.join(', ') + ']\n' +
          'C 加权和 ' + sumC + ' % 47 = ' + c + ' → 校验字符 ' + C93_VALUES[c] + '\n' +
          'K 加权和 ' + sumK + ' % 47 = ' + k + ' → 校验字符 ' + C93_VALUES[k] + '\n' +
          '完整数据（不含起止 *）：' + text + C93_VALUES[c] + C93_VALUES[k]
      }
    })

  /* ================= 29. Codabar 起止符与字符集校验 ================= */
  add('barcodes-codabar-check', 'office', 'Codabar 起止符校验',
    '输入「起止符 + 数据 + 起止符」，起止符须为 A/B/C/D（或扩展 T/N），数据仅允许 0-9 与 - $ : / . +，共 4~60 字符；Codabar 无内置校验位',
    'A12345678B', {
      '处理': s => {
        const t = raw(s)
        if (t.length < 4 || t.length > 60) fail('Codabar 总长度应在 4~60 个字符之间')
        const starts = 'ABCDTN', dataSet = '0123456789-$:/.+'
        const a = t[0], b = t[t.length - 1], mid = t.slice(1, -1)
        if (!starts.includes(a) || !starts.includes(b)) fail('起止符必须为 A/B/C/D（或扩展 T/N），实际为「' + a + '」与「' + b + '」')
        for (const ch of mid) if (!dataSet.includes(ch)) fail('数据含非法字符「' + ch + '」；仅支持 0-9 与 - $ : / . +')
        return 'Codabar 格式校验通过：' + t + '（起始 ' + a + '，数据 ' + mid.length + ' 位：' + mid + '，终止 ' + b + '）；无校验位，仅字符集与起止符检查'
      }
    })

  /* ================= 30. ITF-14 校验位 ================= */
  add('barcodes-itf14-check', 'office', 'ITF-14 校验位计算与校验',
    '输入 13 位数字则生成 ITF-14 校验位输出 14 位码；输入 14 位数字则校验末位（与 GTIN-14 模 10 算法一致，自右向左权重 3、1 交替）',
    '0003600029145', {
      '处理': s => {
        const d = cleanNum(raw(s), 'ITF-14 数字')
        if (d.length !== 13 && d.length !== 14) fail('应输入 13 位（求校验位）或 14 位（校验），实际 ' + d.length + ' 位')
        const base = d.length === 13 ? d : d.slice(0, 13)
        const sum = weighted10(base), ck = mod10(base)
        if (d.length === 13) return 'ITF-14 主体 13 位：' + d + ' → 加权和 ' + sum + ' → 校验位 ' + ck + ' → 完整 GTIN-14：' + d + ck
        if (Number(d[13]) !== ck) checkErr(d, 'ITF-14 / GTIN-14')
        return 'ITF-14 / GTIN-14 校验通过：' + d + '（校验位 ' + ck + '，加权和 ' + sum + '）'
      }
    })

  /* ================= 31. GS1 应用标识符串解析 ================= */
  add('barcodes-gs1-ai-parse', 'office', 'GS1 AI 串解析',
    '输入括号表示法 GS1 数据串，如 (01)14位GTIN(17)YYMMDD(10)批号；按内置常见 AI 表识别定长/变长字段，校验 GTIN/SSCC/GLN 校验位与日期，最多 30 段',
    '(01)09506000134352(17)261231(10)ABC123', {
      '处理': s => {
        const t = raw(s)
        const tokens = t.match(/\((\d+)\)([^(]*)/g)
        if (!tokens || !t.startsWith('(')) fail('请输入括号表示法 GS1 串，如 (01)09506000134352(17)261231')
        if (tokens.length > 30) fail('最多解析 30 段 AI')
        const out = []
        for (const tk of tokens) {
          const m = /^\((\d+)\)([^(]*)$/.exec(tk)
          const ai = m[1], val = m[2]
          const rule = aiRule(ai)
          if (!/^\d+$/.test(ai)) fail('AI 必须是数字')
          if (rule.fixed != null) {
            if (val.length !== rule.fixed) fail('AI ' + ai + ' 为定长字段，应为 ' + rule.fixed + ' 位，实际 ' + val.length + ' 位')
          } else {
            if (val.length > rule.max) fail('AI ' + ai + ' 最多 ' + rule.max + ' 位，实际 ' + val.length + ' 位')
          }
          const note = aiCheckValue(ai, val)
          out.push('(' + ai + ') ' + (AI_DESC[ai] || '常见 AI') + ' = ' + val + note)
        }
        return '共解析 ' + tokens.length + ' 段 AI：\n' + out.join('\n')
      }
    })

  /* ================= 32. GS1 AI 串生成 ================= */
  add('barcodes-gs1-ai-build', 'office', 'GS1 AI 串生成',
    '每行一项「AI=值」，按内置常见 AI 表检查定长/变长与校验位，按 AI 升序输出括号表示法与 FNC1 分隔提示；最多 30 行，不含 FNC1 图形编码',
    '01=09506000134352\n17=261231\n10=ABC123', {
      '处理': s => {
        const rows = lines(s, 30), items = []
        for (const r of rows) {
          const i = r.text.indexOf('=')
          if (i < 1) fail('第 ' + r.no + ' 行格式应为 AI=值')
          const ai = r.text.slice(0, i).trim(), val = r.text.slice(i + 1).trim()
          const rule = aiRule(ai)
          if (rule.fixed != null && val.length !== rule.fixed) fail('AI ' + ai + ' 为定长 ' + rule.fixed + ' 位，实际 ' + val.length + ' 位')
          if (rule.max != null && val.length > rule.max) fail('AI ' + ai + ' 最多 ' + rule.max + ' 位，实际 ' + val.length + ' 位')
          if (ai !== '10' && ai !== '21' && ai !== '22' && !/^\d+$/.test(val)) fail('AI ' + ai + ' 的值应为数字')
          aiCheckValue(ai, val)
          items.push({ ai, val })
        }
        items.sort((a, b) => a.ai.localeCompare(b.ai))
        const hri = items.map(x => '(' + x.ai + ')' + x.val).join('')
        const fnc1 = items.map((x, i) => {
          const isVar = Object.hasOwn(AI_VAR, x.ai)
          return x.ai + x.val + (isVar && i < items.length - 1 ? ' [FNC1]' : '')
        }).join(' ')
        return '按 AI 升序输出：\n括号表示法：' + hri + '\nFNC1 串（变长 AI 后须插入 FNC1 分隔）：' + fnc1
      }
    })

  /* ================= 33. SKU / 商品货号规范化 ================= */
  add('barcodes-sku-format', 'office', 'SKU 货号规范化',
    '输入单个 SKU/内部货号（1~64 字符，允许字母、数字、中文及 - _ / . 空格 分隔），将 ASCII 转大写、分隔符统一为 -、压缩连续 -；不含校验，不代表已注册商品编码',
    'sku- abc_123 / 红  M', {
      '处理': s => {
        const t = raw(s)
        if (t.length > 64) fail('货号最多 64 个字符')
        if (!/^[A-Za-z0-9\u4e00-\u9fff\-_/.\s]+$/.test(t)) fail('货号含不支持的字符（仅允许字母、数字、中文及 - _ / . 空格）')
        const norm = t.replace(/[_/.\s]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').toUpperCase()
        if (!norm) fail('规范化后为空，请检查输入')
        const segs = norm.split('-')
        return '规范货号：' + norm + '（共 ' + segs.length + ' 段：' + segs.join(' / ') + '；长度 ' + norm.length + ' 字符）；仅文本规范，不含校验位'
      }
    })

  /* ================= 34. 店内码（价格/重量）生成与解析 ================= */
  add('barcodes-instore-price', 'office', '店内码生成与解析',
    '输入「2位前缀(20~29),5位商品码,5位数值」生成 13 位店内 EAN-13；或输入 13 位店内码拆解字段并校验；数值含义（金额分或重量克）由门店自行约定，非通用标准',
    '20,12345,01500', {
      '处理': s => {
        const t = raw(s)
        if (t.includes(',')) {
          const p = splitParts(t, 3, '2位前缀(20~29),5位商品码,5位数值')
          const pre = cleanNum(p[0], '前缀'), item = cleanNum(p[1], '商品码'), val = cleanNum(p[2], '数值')
          if (pre.length !== 2 || Number(pre) < 20 || Number(pre) > 29) fail('店内码前缀应为 20~29 的两位数字')
          if (item.length !== 5) fail('商品码应为 5 位数字')
          if (val.length !== 5) fail('数值应为 5 位数字（金额分或重量克）')
          const body = pre + item + val, ck = mod10(body)
          return '店内码主体：' + body + ' → 校验位 ' + ck + ' → 13 位店内 EAN-13：' + body + ck +
            '（前缀 ' + pre + '，商品码 ' + item + '，数值 ' + Number(val) + '；数值口径由门店约定）'
        }
        const d = cleanNum(t, '店内码')
        if (d.length !== 13) fail('店内码应为 13 位数字，实际 ' + d.length + ' 位')
        const pre = d.slice(0, 2)
        if (Number(pre) < 20 || Number(pre) > 29) fail('前缀 ' + pre + ' 不在店内码 20~29 范围')
        if (Number(d[12]) !== mod10(d.slice(0, 12))) checkErr(d, '店内 EAN-13')
        return '店内码 ' + d + ' 校验通过：前缀 ' + pre + '，商品码 ' + d.slice(2, 7) +
          '，数值 ' + d.slice(7, 12) + '（' + Number(d.slice(7, 12)) + '；金额分或重量克按门店约定），校验位 ' + d[12]
      }
    })

  /* ================= 35. 定宽数字条码号段展开 ================= */
  add('barcodes-serial-range', 'office', '条码号段展开与计数',
    '输入「起始号,结束号,步长,固定位数」，按十进制定宽补零逐行展开号段并统计数量；最多 200 个号码，步长须大于 0，起止号位数不得超过固定位数',
    '000123,000130,1,6', {
      '处理': s => {
        const p = splitParts(s, 4, '起始号,结束号,步长,固定位数')
        const a = cleanNum(p[0], '起始号'), b = cleanNum(p[1], '结束号')
        const step = int(p[2], '步长', 1, 1000000), width = int(p[3], '固定位数', 1, 20)
        if (a.length > width || b.length > width) fail('起止号位数不能超过固定位数 ' + width)
        const start = BigInt(a), end = BigInt(b)
        if (start > end) fail('起始号不能大于结束号')
        const count = (end - start) / BigInt(step) + 1n
        if (count > 200) fail('号段包含 ' + count + ' 个号码，超过 200 个上限，请缩小范围或增大步长')
        const out = []
        for (let v = start; v <= end; v += BigInt(step)) out.push(String(v).padStart(width, '0'))
        return '号段 ' + a + ' → ' + b + '，步长 ' + step + '，固定 ' + width + ' 位：共 ' + count + ' 个号码\n' + out.join('\n')
      }
    })

  /* ---------- Node 自测（node barcodes.js） ---------- */
  function selfTest() {
    const ids = Object.keys(local)
    if (ids.length !== 35) fail('应注册 35 个工具，实际 ' + ids.length + ' 个：' + ids.join('、'))
    let passed = 0, failed = 0
    function run(id, input, action = '处理') {
      const t = local[id]
      if (!t) fail('未注册工具：' + id)
      if (t.cat !== 'office') fail('分类应为 office：' + id)
      if (Object.keys(t.actions).length !== 1 || !t.actions[action]) fail('应仅有「处理」动作：' + id)
      const fn = t.actions[action]
      return fn(input)
    }
    function expect(id, input, pattern) {
      try {
        const r = run(id, input)
        if (typeof r !== 'string' || !r.trim() || /NaN|Infinity|undefined/.test(r)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出无效 ' + r); return
        }
        if (pattern && !pattern.test(r)) {
          failed++; console.error('失败 ' + id + '("' + input + '")：输出不匹配 ' + pattern + '，实际 ' + r); return
        }
        passed++
      } catch (e) {
        failed++; console.error('失败 ' + id + '("' + input + '")：意外抛错 ' + e.message)
      }
    }
    function throws(id, input, pattern) {
      try {
        const r = run(id, input)
        failed++; console.error('失败 ' + id + '("' + input + '")：应当抛错但返回 ' + r)
      } catch (e) {
        if (e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && (!pattern || pattern.test(e.message))) { passed++; return }
        failed++; console.error('失败 ' + id + '("' + input + '")：中文错误信息不符 ' + (e && e.message))
      }
    }
    function sampleAll() {
      for (const t of Object.values(local)) expect(t.id, t.sample)
    }
    sampleAll()

    /* Code 128 模式表不变量 */
    if (C128_PATTERNS.length !== 107) fail('Code 128 模式表必须是 107 项')
    C128_PATTERNS.forEach((p, i) => {
      if (p.length !== 11) fail('码字 ' + i + ' 模式长度不是 11')
      const r = runsOf(p)
      if (r.length !== 6) fail('码字 ' + i + ' 不是 6 段')
      const bars = r[0] + r[2] + r[4], spaces = r[1] + r[3] + r[5]
      if (bars % 2 !== 0 || spaces % 2 !== 1 || bars + spaces !== 11) fail('码字 ' + i + ' 条空校验失败')
    })
    passed++

    /* 1~15：GTIN / EAN / UPC / SSCC / 批量 */
    expect('barcodes-gtin-check', '4006381333931', /EAN-13 校验通过.*校验位 1/)
    expect('barcodes-gtin-check', '400-6381 33393-1', /校验通过/)
    expect('barcodes-gtin-check', '036000291452', /UPC-A 校验通过/)
    expect('barcodes-gtin-check', '40063812', /EAN-8 校验通过/)
    expect('barcodes-gtin-check', '00036000291452', /GTIN-14 校验通过/)
    throws('barcodes-gtin-check', '', /不能为空/)
    throws('barcodes-gtin-check', '12345', /长度应为 8/)
    throws('barcodes-gtin-check', '4006381333938', /校验位错误：应为 1，实际 8/)
    throws('barcodes-gtin-check', '400638133393X', /只能包含数字/)
    expect('barcodes-gtin-calc', '400638133393,13', /校验位 1 → 完整 GTIN-13 \/ EAN-13：4006381333931/)
    expect('barcodes-gtin-calc', '1,8', /补足主体：0000001 → 加权和 3 → 校验位 7/)
    throws('barcodes-gtin-calc', '12345678901234,13', /超过/)
    throws('barcodes-gtin-calc', '400638133393,15', /目标总长必须在 8~14/)
    expect('barcodes-gtin-clean', '400-6381 33393－1', /规范数字：4006381333931/)
    throws('barcodes-gtin-clean', '400-abc', /只能包含数字/)
    expect('barcodes-gtin-fix', '4006381333938', /第 13 位 8→1：4006381333931/)
    expect('barcodes-gtin-fix', '4006381333931', /校验已通过/)
    throws('barcodes-gtin-fix', '12345', /长度应为/)
    expect('barcodes-ean13-parts', '4006381333931', /左侧奇偶 LGLLGG.*模块构成.*95X/s)
    throws('barcodes-ean13-parts', '4006381333938', /校验位错误/)
    expect('barcodes-ean8-parts', '40063812', /首位指引：4 → 左侧奇偶 LGL.*模块构成.*67X/s)
    throws('barcodes-ean8-parts', '96385074', /首位只能是 0、2、4、6、8/)
    expect('barcodes-upca-parts', '036000291452', /厂商码（第 2~6 位，经典划分）：36000[\s\S]*对应 EAN-13（前补 0）：0036000291452/)
    expect('barcodes-upce-expand', '01234558', /UPC-A \/ GTIN-12：012345000058/)
    expect('barcodes-upce-expand', '03456703', /034000005673/)
    expect('barcodes-upce-expand', '09847531', /098400000751/)
    expect('barcodes-upce-expand', '04567840', /045670000080/)
    throws('barcodes-upce-expand', '21234555', /首位数制码只能是 0 或 1/)
    throws('barcodes-upce-expand', '01234559', /校验位错误/)
    expect('barcodes-upce-compress', '034000005673', /规范 UPC-E：03456703/)
    expect('barcodes-upce-compress', '098400000751', /规范 UPC-E：09847531/)
    expect('barcodes-upce-compress', '045670000080', /规范 UPC-E：04567840/)
    expect('barcodes-upce-compress', '012345000058', /规范 UPC-E：01234558/)
    expect('barcodes-upce-compress', '012345000058', /规范 UPC-E：01234558/)
    throws('barcodes-upce-compress', '400638133393', /校验位错误/)
    throws('barcodes-upce-compress', '036000291452', /不满足 UPC-E 零压缩条件/)
    expect('barcodes-sscc-check', '(00) 306141411234567891', /SSCC-18 校验通过.*扩展位：3/s)
    expect('barcodes-sscc-check', '376104250021234569', /校验通过/)
    throws('barcodes-sscc-check', '306141411234567899', /校验位错误/)
    expect('barcodes-sscc-build', '3,0614141,123456789', /SSCC-18：306141411234567891/)
    expect('barcodes-gs1-prefix', '6901234567892', /中国大陆（码段 690-699）/)
    throws('barcodes-gs1-prefix', '999', /未收录该前缀码段/)
    expect('barcodes-gtin-convert', '036000291452,14', /00036000291452/)
    expect('barcodes-gtin-convert', '00036000291452,12', /036000291452/)
    throws('barcodes-gtin-convert', '4006381333931,8', /无法通过去除前导零/)
    expect('barcodes-batch-check', '4006381333931\n036000291452\n4006381333938\n12345', /有效 2 行，无效 2 行/)
    expect('barcodes-batch-fix', '4006381333938\n036000291452', /1 行给出纠错候选.*第 13 位 8→1：4006381333931/s)

    /* 16~24：模块数与排版 */
    expect('barcodes-ean13-modules', '4006381333931,0.33', /95X.*37\.29 mm/s)
    throws('barcodes-ean13-modules', '4006381333938,0.33', /校验位错误/)
    expect('barcodes-ean8-modules', '40063812,0.33', /67X.*26\.73 mm/s)
    expect('barcodes-upca-modules', '036000291452,0.33', /95X.*37\.29 mm/s)
    expect('barcodes-upce-modules', '01234558,0.33', /51X.*22\.11 mm/s)
    expect('barcodes-itf14-modules', '00036000291452,0.4', /135X.*62 mm/s)
    expect('barcodes-code39-modules', 'ABC-123,3,0.33', /符号 143X.*53\.79 mm/s)
    expect('barcodes-code39-modules', 'ABC,2,0.25', /符号 64X/s)
    throws('barcodes-code39-modules', 'abc,3,0.33', /不支持字符/)
    throws('barcodes-code39-modules', 'AB*C,3,0.33', /仅作起止符/)
    expect('barcodes-code128-modules', 'ABC-123,0.33', /符号 112X.*43\.56 mm/s)
    throws('barcodes-code128-modules', '中文,0.33', /ASCII/)
    expect('barcodes-quiet-zone', '95,0.33,10', /总宽 115X = 37\.95 mm/)
    expect('barcodes-quiet-zone', '95,0.33,6', /可能影响扫描识读/)
    expect('barcodes-dpi-pixels', '0.33,300', /建议取 4 像素/)
    throws('barcodes-dpi-pixels', '0.05,203', /低于 1 像素/)

    /* 25~35：文本编码、校验与商品编码 */
    expect('barcodes-code39-encode', 'AB-9', /A（值 10）：WnNnNwNnW，宽元素 1\(条\)、6\(空\)、9\(条\)/)
    throws('barcodes-code39-encode', 'a', /不是 Code 39 数据字符/)
    expect('barcodes-code128-codewords', 'ABC-123', /起始 10[34]（子集 [AB]）[\s\S]*模 103 校验码字：\d+/)
    expect('barcodes-code128-codewords', '00012345', /起始 105（子集 C）/)
    throws('barcodes-code128-codewords', '', /不能为空/)
    expect('barcodes-code128-patterns', '33,104,106', /10100011000.*1-1-1-3-2-3/s)
    throws('barcodes-code128-patterns', '107', /必须在 0~106/)
    expect('barcodes-code93-check', 'CODE 93', /校验字符 E.*校验字符 0/s)
    throws('barcodes-code93-check', 'abc', /不在 Code 93 基础字符集/)
    expect('barcodes-codabar-check', 'A12345678B', /格式校验通过/)
    throws('barcodes-codabar-check', 'A1', /总长度应在 4~60/)
    throws('barcodes-codabar-check', 'A12aB', /非法字符/)
    throws('barcodes-codabar-check', 'X1234B', /起止符必须/)
    expect('barcodes-itf14-check', '0003600029145', /完整 GTIN-14：00036000291452/)
    expect('barcodes-itf14-check', '00036000291452', /校验通过/)
    throws('barcodes-itf14-check', '00036000291459', /校验位错误/)
    expect('barcodes-gs1-ai-parse', '(01)09506000134352(17)261231(10)ABC123', /GTIN 校验通过.*日期 2026-12-31.*批号 = ABC123/s)
    throws('barcodes-gs1-ai-parse', '(01)0950600013435', /定长字段，应为 14 位/)
    throws('barcodes-gs1-ai-parse', '(99)ABC', /未收录应用标识符/)
    expect('barcodes-gs1-ai-build', '10=ABC123\n01=09506000134352\n17=261231', /括号表示法：\(01\)09506000134352\(10\)ABC123\(17\)261231/)
    expect('barcodes-sku-format', 'sku- abc_123 / 红  M', /规范货号：SKU-ABC-123-红-M/)
    throws('barcodes-sku-format', 'A@B', /不支持的字符/)
    expect('barcodes-instore-price', '20,12345,01500', /13 位店内 EAN-13：2012345015005/)
    expect('barcodes-instore-price', '2012345015005', /前缀 20，商品码 12345，数值 01500/)
    throws('barcodes-instore-price', '30,12345,01500', /前缀应为 20~29/)
    expect('barcodes-serial-range', '000123,000130,1,6', /共 8 个号码\n000123\n000124[\s\S]*000130/)
    throws('barcodes-serial-range', '000130,000123,1,6', /起始号不能大于结束号/)
    throws('barcodes-serial-range', '1,1000,1,4', /超过 200 个上限/)

    const total = passed + failed
    if (failed) { console.error('自测失败：' + failed + '/' + total); process.exitCode = 1 }
    else console.log('自测通过：' + passed + '/' + total)
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest()
})()
