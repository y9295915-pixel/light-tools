/* library.js — 40 个图书馆与阅读管理工具（cat=office，id=library-*）
 * 浏览器经典脚本 IIFE，纯离线、不访问网络、不操作 DOM。
 * 注册格式：add(id, 'office', 中文名, 说明（含格式与限制）, 示例字符串, { '处理': s => 非空字符串 })。
 * 非法输入统一抛出中文 Error；在浏览器中通过全局 add() 注册，直接运行 `node library.js` 时执行内置自测。
 * 覆盖范围：阅读进度、阅读打卡、图书库存与借还、图书馆流通分析、书架索书号与清单处理；
 * 不涉及参考文献、出版排版与仓储物流。
 */
;(function () {
  'use strict'

  const local = []
  function add(id, cat, name, desc, sample, actions) {
    local.push({ id, cat, name, desc, sample, actions })
    if (typeof globalThis !== 'undefined' && typeof globalThis.add === 'function' && globalThis.add !== add) {
      globalThis.add(id, cat, name, desc, sample, actions)
    }
  }

  /* ================= 通用辅助 ================= */

  const MAX_INPUT = 200000
  const MAX_LINES = 5000

  function fail(message) { throw new Error(message) }

  function daysInMonth(year, month) {
    if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28
    return [4, 6, 9, 11].indexOf(month) >= 0 ? 30 : 31
  }
  function dayFromParts(year, month, day) {
    return Math.floor(Date.UTC(year, month - 1, day) / 86400000)
  }
  const MIN_DAY = dayFromParts(1900, 1, 1)
  const MAX_DAY = dayFromParts(2100, 12, 31)

  function requireText(source, label) {
    label = label || '输入'
    if (typeof source !== 'string') fail(label + '必须是文本')
    if (source.length > MAX_INPUT) fail(label + '过长，最多 ' + MAX_INPUT + ' 个字符')
    const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    if (!text.trim()) fail(label + '不能为空')
    return text
  }

  function lineEntries(source, label, maxRows) {
    const text = requireText(source, label)
    const raw = text.split('\n'), out = []
    for (let i = 0; i < raw.length; i++) {
      const value = raw[i].trim()
      if (value) out.push({ text: value, no: i + 1 })
    }
    if (!out.length) fail(label + '不能为空')
    const limit = maxRows || MAX_LINES
    if (out.length > limit) fail(label + '最多 ' + limit + ' 行，实际 ' + out.length + ' 行')
    return out
  }

  function splitPipe(line) {
    return line.replace(/｜/g, '|').split('|').map(function (part) { return part.trim() })
  }

  function parsePipeEntry(entry, cols) {
    const parts = splitPipe(entry.text)
    if (parts.length !== cols) {
      fail('第 ' + entry.no + ' 行格式错误：需要 ' + cols + ' 个字段（用 | 分隔），实际 ' + parts.length + ' 个')
    }
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i]) fail('第 ' + entry.no + ' 行第 ' + (i + 1) + ' 个字段不能为空')
    }
    return parts
  }

  function pipeRows(source, label, cols, minRows, maxRows) {
    const entries = lineEntries(source, label, maxRows)
    if (entries.length < minRows) {
      fail(label + '至少需要 ' + minRows + ' 行有效记录，实际 ' + entries.length + ' 行')
    }
    return entries.map(function (entry) {
      return { p: parsePipeEntry(entry, cols), no: entry.no, text: entry.text }
    })
  }

  function trimNum(value, digits) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围')
    if (Object.is(value, -0)) value = 0
    const dp = digits === undefined ? 4 : digits
    let text = value.toFixed(dp)
    if (text.indexOf('.') >= 0) text = text.replace(/0+$/, '').replace(/\.$/, '')
    if (text === '-0') text = '0'
    return text
  }

  function money(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围')
    let text = Math.abs(value).toFixed(2)
    const parts = text.split('.')
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const sign = value < 0 && Number(text) !== 0 ? '-' : ''
    return sign + parts.join('.')
  }

  function pctStr(part, total, digits) {
    if (!total) return '0%'
    return trimNum(part / total * 100, digits === undefined ? 2 : digits) + '%'
  }

  function bar10(ratio) {
    let filled = Math.floor(ratio * 10 + 1e-12)
    if (filled < 0) filled = 0
    if (filled > 10) filled = 10
    return '[' + '█'.repeat(filled) + '░'.repeat(10 - filled) + ']'
  }

  function parseFinite(token, label, options) {
    options = options || {}
    const text = String(token == null ? '' : token).trim()
    if (!text) fail(label + '不能为空')
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) fail(label + '必须是有效数字：' + text)
    const value = Number(text)
    if (!Number.isFinite(value)) fail(label + '超出可计算范围')
    if (options.int && !Number.isInteger(value)) fail(label + '必须是整数：' + text)
    if (options.int && !Number.isSafeInteger(value)) fail(label + '超出可计算范围：' + text)
    if (options.min !== undefined && value < options.min) {
      fail(label + '不能小于 ' + trimNum(options.min, 6) + '，实际为 ' + text)
    }
    if (options.max !== undefined && value > options.max) {
      fail(label + '不能大于 ' + trimNum(options.max, 6) + '，实际为 ' + text)
    }
    return value
  }
  function parseIntIn(token, label, min, max) {
    return parseFinite(token, label, { int: true, min: min, max: max })
  }
  function parseNumIn(token, label, min, max) {
    return parseFinite(token, label, { min: min, max: max })
  }

  function parseDate(token, label) {
    const text = String(token == null ? '' : token).trim()
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
    if (!m) fail(label + '格式应为 YYYY-MM-DD：' + (text || '空'))
    const year = Number(m[1]), month = Number(m[2]), day = Number(m[3])
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
      fail(label + '不存在：' + text)
    }
    if (year < 1900 || year > 2100) {
      fail(label + '必须在 1900-01-01 到 2100-12-31 之间：' + text)
    }
    return dayFromParts(year, month, day)
  }

  function checkDayRange(day, label) {
    if (!Number.isSafeInteger(day) || day < MIN_DAY || day > MAX_DAY) {
      fail(label + '超出支持范围（1900-01-01 至 2100-12-31）')
    }
    return day
  }

  function dateStr(day) {
    checkDayRange(day, '日期')
    return new Date(day * 86400000).toISOString().slice(0, 10)
  }

  function dayRange(start, end) {
    return start === end ? dateStr(start) : dateStr(start) + ' 至 ' + dateStr(end)
  }

  function formatDayList(days, limit) {
    const shown = days.slice(0, limit).map(dateStr).join('、')
    return days.length > limit ? shown + ' 等 ' + days.length + ' 天' : shown
  }

  function parseCheckinEntries(entries, start) {
    const seen = new Set(), rows = []
    for (let i = start; i < entries.length; i++) {
      const entry = entries[i], p = parsePipeEntry(entry, 2)
      const day = parseDate(p[0], '第 ' + entry.no + ' 行日期')
      if (seen.has(day)) fail('第 ' + entry.no + ' 行日期重复：' + p[0])
      seen.add(day)
      const minutes = parseIntIn(p[1], '第 ' + entry.no + ' 行阅读分钟', 0, 1440)
      rows.push({ day: day, date: dateStr(day), minutes: minutes, no: entry.no })
    }
    rows.sort(function (a, b) { return a.day - b.day })
    return rows
  }

  function parseCheckinRows(source, label, minRows, maxRows) {
    const entries = lineEntries(source, label, maxRows)
    if (entries.length < minRows) {
      fail(label + '至少需要 ' + minRows + ' 条记录（日期|阅读分钟），实际 ' + entries.length + ' 条')
    }
    return parseCheckinEntries(entries, 0)
  }

  /* ================= 一、阅读进度（8） ================= */

  add('library-reading-progress', 'office', '单书阅读进度',
    '格式：当前页|总页数（两列为 0～100000000 的整数，总页数须大于 0，当前页不超过总页数）；仅支持单条记录，不处理批量或多书汇总；输出完成百分比、10 格进度条（每格 10%，向下取整）和剩余页数，不估算阅读时间',
    '128|320', {
      '处理': function (s) {
        const p = pipeRows(s, '阅读进度', 2, 1, 1)[0].p
        const cur = parseIntIn(p[0], '当前页', 0, 100000000)
        const total = parseIntIn(p[1], '总页数', 1, 100000000)
        if (cur > total) fail('当前页不能大于总页数：' + cur + ' > ' + total)
        return '阅读进度：' + pctStr(cur, total, 2) + '（' + cur + '/' + total + ' 页' + (cur === total ? '，已读完' : '') + '）\n'
          + '进度条：' + bar10(cur / total) + '\n'
          + '已读页数：' + cur + ' 页；剩余页数：' + (total - cur) + ' 页'
      }
    })

  add('library-reading-overview', 'office', '多书阅读进度总览',
    '格式：每行 书名|当前页|总页数（页数为 0～100000000 的整数，总页数须大于 0，当前页不超过总页数；书名不可重复；至少 1 本、最多 500 本）；按总页数加权计算整体完成率，并统计已读完、在读、未开始数量及进度最高与最低书目；不估算时间',
    '三体|210|302\n小王子|120|120\n人类简史|0|440', {
      '处理': function (s) {
        const rows = pipeRows(s, '多书进度', 3, 1, 500)
        const seen = new Map(), books = []
        let totalPages = 0, donePages = 0, finished = 0, reading = 0, notStarted = 0
        rows.forEach(function (row) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const cur = parseIntIn(row.p[1], '第 ' + row.no + ' 行当前页', 0, 100000000)
          const total = parseIntIn(row.p[2], '第 ' + row.no + ' 行总页数', 1, 100000000)
          if (cur > total) fail('第 ' + row.no + ' 行当前页不能大于总页数：' + cur + ' > ' + total)
          const ratio = cur / total
          let status
          if (cur === 0) { status = '未开始'; notStarted++ }
          else if (cur === total) { status = '已读完'; finished++ }
          else { status = '在读'; reading++ }
          books.push({ title: title, cur: cur, total: total, ratio: ratio, status: status })
          totalPages += total
          donePages += cur
        })
        let lead = books[0], lag = books[0]
        books.forEach(function (b) {
          if (b.ratio > lead.ratio) lead = b
          if (b.ratio < lag.ratio) lag = b
        })
        let out = '多书阅读进度总览（共 ' + books.length + ' 本）\n'
          + '整体完成率：' + pctStr(donePages, totalPages, 2) + '（已读 ' + donePages + '/' + totalPages + ' 页）\n'
          + '已读完：' + finished + ' 本；在读：' + reading + ' 本；未开始：' + notStarted + ' 本'
        books.forEach(function (b) {
          out += '\n- ' + b.title + '：' + pctStr(b.cur, b.total, 2) + '（' + b.cur + '/' + b.total + ' 页，' + b.status + '）' + bar10(b.ratio)
        })
        out += '\n领跑：' + lead.title + '（' + pctStr(lead.cur, lead.total, 2) + '）；待追赶：' + lag.title + '（' + pctStr(lag.cur, lag.total, 2) + '）'
        return out
      }
    })

  add('library-reading-speed', 'office', '阅读速度换算',
    '格式：已读页数|用时分钟（页数 1～100000 的整数，用时 0.1～100000 分钟，可带小数）；仅支持单条记录；换算每小时页数、每页分钟数，并按相同速度估算读完 300 页的小时数与分钟数',
    '45|75', {
      '处理': function (s) {
        const p = pipeRows(s, '阅读速度', 2, 1, 1)[0].p
        const pages = parseIntIn(p[0], '已读页数', 1, 100000)
        const minutes = parseNumIn(p[1], '用时分钟', 0.1, 100000)
        const perHour = pages * 60 / minutes
        const perPage = minutes / pages
        const needMinutes = 300 * minutes / pages
        return '阅读速度：' + trimNum(perHour, 2) + ' 页/小时\n'
          + '每页用时：' + trimNum(perPage, 2) + ' 分钟\n'
          + '读完 300 页预计：' + trimNum(needMinutes / 60, 2) + ' 小时（' + trimNum(needMinutes, 2) + ' 分钟）'
      }
    })

  add('library-reading-remaining', 'office', '剩余阅读时长估算',
    '格式：剩余页数|每页字数|阅读速度|每日阅读分钟（剩余页数 0～100000、每页字数 1～100000 为整数；速度 1～100000 字/分钟；每日阅读分钟 0～1440，0 表示未设置）；仅支持单条记录；按剩余页数×每页字数÷速度估算总分钟数，再按每日分钟向上取整估算天数，不含休息与回读',
    '180|650|350|40', {
      '处理': function (s) {
        const p = pipeRows(s, '剩余阅读时长', 4, 1, 1)[0].p
        const remaining = parseIntIn(p[0], '剩余页数', 0, 100000)
        const perPage = parseIntIn(p[1], '每页字数', 1, 100000)
        const speed = parseNumIn(p[2], '阅读速度', 1, 100000)
        const daily = parseNumIn(p[3], '每日阅读分钟', 0, 1440)
        const chars = remaining * perPage
        const minutes = chars / speed
        let out = '剩余字数：' + chars + ' 字\n'
        if (remaining === 0) {
          out += '预计阅读时长：0 分钟（已无剩余页数）\n'
            + '天数估算：已读完，无需安排每日阅读天数'
          return out
        }
        out += '预计阅读时长：' + trimNum(minutes, 2) + ' 分钟（约 ' + trimNum(minutes / 60, 2) + ' 小时）\n'
        if (daily === 0) {
          out += '按每日阅读 0 分钟：未设置每日阅读时长，不估算所需天数'
        } else {
          const days = Math.ceil(minutes / daily - 1e-12)
          out += '按每日 ' + trimNum(daily, 2) + ' 分钟：约 ' + days + ' 天读完（计划总时长 ' + trimNum(days * daily, 2) + ' 分钟）'
        }
        return out
      }
    })

  add('library-reading-deadline', 'office', '阅读目标可行性',
    '格式：总页数|已读页数|截止日期|当前日期|每日阅读页数（总页数 1～100000、已读页数 0～总页数为整数；每日页数 0～10000；日期为 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，当前日期不晚于截止日期）；仅支持单条记录；按含首尾的自然日计算所需速度、富余或缺口与预计读完日期',
    '300|80|2026-04-30|2026-04-01|10', {
      '处理': function (s) {
        const p = pipeRows(s, '阅读目标可行性', 5, 1, 1)[0].p
        const total = parseIntIn(p[0], '总页数', 1, 100000)
        const done = parseIntIn(p[1], '已读页数', 0, 100000)
        if (done > total) fail('已读页数不能大于总页数：' + done + ' > ' + total)
        const deadline = parseDate(p[2], '截止日期')
        const today = parseDate(p[3], '当前日期')
        const daily = parseNumIn(p[4], '每日阅读页数', 0, 10000)
        if (today > deadline) fail('当前日期不能晚于截止日期：' + dateStr(today) + ' 晚于 ' + dateStr(deadline))
        const daysLeft = deadline - today + 1
        const remaining = total - done
        const required = remaining / daysLeft
        let out = '目标周期：' + dateStr(today) + ' 至 ' + dateStr(deadline) + '，共 ' + daysLeft + ' 天（含首尾）\n'
          + '剩余页数：' + remaining + ' 页；按期所需速度：' + trimNum(required, 2) + ' 页/天'
        if (remaining === 0) {
          out += '\n当前状态：已读完，无需再安排页数\n预计读完日期：' + dateStr(today) + '（今天）'
          return out
        }
        if (daily === 0) {
          out += '\n按每日 0 页：无法推进阅读\n判断：无法按期完成\n预计读完日期：无法估算（请设置每日阅读页数大于 0）'
          return out
        }
        const capacity = daily * daysLeft
        const finishDays = Math.ceil(remaining / daily - 1e-12)
        const finishDay = today + finishDays - 1
        out += '\n按每日 ' + trimNum(daily, 4) + ' 页，剩余周期可读 ' + trimNum(capacity, 4) + ' 页\n'
        if (finishDays <= daysLeft) {
          const ahead = daysLeft - finishDays
          out += '判断：可以按期完成，富余 ' + trimNum(capacity - remaining, 4) + ' 页\n'
            + '预计读完日期：' + dateStr(finishDay) + '（第 ' + finishDays + ' 天，' + (ahead === 0 ? '正好按期' : '提前 ' + ahead + ' 天') + '）'
        } else {
          out += '判断：无法按期完成，缺口 ' + trimNum(remaining - capacity, 4) + ' 页（需 ' + trimNum((remaining - capacity) / daysLeft, 2) + ' 页/天）\n'
          if (finishDay > MAX_DAY) {
            out += '预计读完日期：晚于 2100-12-31（超出日期支持范围；至少超出截止日期 ' + (MAX_DAY - deadline + 1) + ' 天）'
          } else {
            out += '预计读完日期：' + dateStr(finishDay) + '（超出截止日期 ' + (finishDay - deadline) + ' 天）'
          }
        }
        return out
      }
    })

  add('library-reading-daily-plan', 'office', '阅读目标拆解',
    '格式：总页数|阅读天数|休息日数|每日上限页数（总页数 1～100000；阅读天数 1～3650、休息日数 0～3650 且总天数不超过 3650；每日上限 0～10000，0 表示不限，均为整数）；仅支持单条记录；把总页数平均拆到阅读日，前若干天各多 1 页，并校验单日最多页数是否超过上限',
    '320|16|4|25', {
      '处理': function (s) {
        const p = pipeRows(s, '阅读目标拆解', 4, 1, 1)[0].p
        const total = parseIntIn(p[0], '总页数', 1, 100000)
        const readingDays = parseIntIn(p[1], '阅读天数', 1, 3650)
        const restDays = parseIntIn(p[2], '休息日数', 0, 3650)
        const cap = parseIntIn(p[3], '每日上限页数', 0, 10000)
        if (readingDays + restDays > 3650) {
          fail('阅读天数与休息日数之和不能大于 3650 天，实际为 ' + (readingDays + restDays) + ' 天')
        }
        const base = Math.floor(total / readingDays), extra = total % readingDays
        const maxDaily = base + (extra > 0 ? 1 : 0)
        if (cap > 0 && maxDaily > cap) {
          fail('按当前阅读日拆解，单日最多需 ' + maxDaily + ' 页，超过每日上限 ' + cap + ' 页；请增加阅读日、减少休息日或提高上限')
        }
        let out = '计划周期：' + (readingDays + restDays) + ' 天（阅读 ' + readingDays + ' 天，休息 ' + restDays + ' 天）\n'
        if (extra === 0) {
          out += '每日页数：' + base + ' 页 × ' + readingDays + ' 天\n'
        } else if (base === 0) {
          out += '每日页数：1 页 × ' + extra + ' 天 + 0 页 × ' + (readingDays - extra) + ' 天（先读 1 页，其余阅读日可复习）\n'
        } else {
          out += '每日页数：' + (base + 1) + ' 页 × ' + extra + ' 天 + ' + base + ' 页 × ' + (readingDays - extra) + ' 天（先多后少）\n'
        }
        out += '单日最多：' + maxDaily + ' 页；单日最少：' + base + ' 页；每日上限：' + (cap > 0 ? cap + ' 页（拆解可行）' : '不限') + '\n'
          + '校验结果：总页数 ' + total + ' 页，拆解合计 ' + total + ' 页，可行'
        return out
      }
    })

  add('library-reading-chapter-locate', 'office', '章节阅读定位',
    '格式：首行“当前页=页码”（1～100000000 的整数），其后每行“章节名|起始页”（起始页为 1～100000000 的整数且严格递增，章节名不可重复；至少 1 章、最多 2000 章，当前页不早于第一章起始页）；仅支持一个当前页，定位所在章节、章内进度与距下一章页数，最后一章不计算章内百分比',
    '当前页=168\n第一章 起源|1\n第二章 发展|90\n第三章 转折|180\n第四章 结语|260', {
      '处理': function (s) {
        const entries = lineEntries(s, '章节阅读定位', 5000)
        const m = /^当前页\s*[=＝]\s*(.+)$/.exec(entries[0].text)
        if (!m) fail('第 ' + entries[0].no + ' 行格式错误：首行应为“当前页=页码”')
        const cur = parseIntIn(m[1].trim(), '当前页', 1, 100000000)
        const chapterEntries = entries.slice(1)
        if (!chapterEntries.length) fail('至少需要 1 行章节记录（章节名|起始页）')
        if (chapterEntries.length > 2000) fail('章节最多 2000 章，实际 ' + chapterEntries.length + ' 章')
        const seen = new Set(), chapters = []
        chapterEntries.forEach(function (entry) {
          const p = parsePipeEntry(entry, 2)
          const name = p[0], start = parseIntIn(p[1], '第 ' + entry.no + ' 行起始页', 1, 100000000)
          if (seen.has(name)) fail('第 ' + entry.no + ' 行章节名重复：' + name)
          seen.add(name)
          if (chapters.length && start <= chapters[chapters.length - 1].start) {
            fail('第 ' + entry.no + ' 行起始页必须大于上一章起始页 ' + chapters[chapters.length - 1].start + '：实际为 ' + start)
          }
          chapters.push({ name: name, start: start })
        })
        if (cur < chapters[0].start) fail('当前页 ' + cur + ' 不能早于第一章起始页 ' + chapters[0].start)
        let idx = 0
        for (let i = 0; i < chapters.length; i++) if (chapters[i].start <= cur) idx = i
        const ch = chapters[idx], pos = idx + 1
        if (idx < chapters.length - 1) {
          const next = chapters[idx + 1]
          const chapterPages = next.start - ch.start
          const read = cur - ch.start + 1
          return '当前页：' + cur + '（位于第 ' + pos + ' 章“' + ch.name + '”）\n'
            + '章内进度：' + pctStr(read, chapterPages, 2) + '（本章 ' + chapterPages + ' 页，已读 ' + read + ' 页）\n'
            + '距下一章“' + next.name + '”：还需 ' + (next.start - cur) + ' 页'
        }
        return '当前页：' + cur + '（位于第 ' + pos + ' 章“' + ch.name + '”，最后一章）\n'
          + '章内已读：' + (cur - ch.start + 1) + ' 页（最后一章未给出结束页，不计算章内百分比）\n'
          + '下一章：无（已到最后一章）'
      }
    })

  add('library-reading-parallel-plan', 'office', '多书并行阅读排期',
    '格式：每行 书名|剩余页数|每日阅读页数（剩余页数 0～100000 的整数；每日页数 0.1～10000，可带小数；书名不可重复；至少 1 本、最多 500 本）；按每本每天固定页数并行推进，计算各自读完天数（向上取整）、全部读完天数、剩余总页数及最早与最晚读完书目',
    '三体|180|15\n小王子|60|20\n人类简史|300|10', {
      '处理': function (s) {
        const rows = pipeRows(s, '并行阅读排期', 3, 1, 500)
        const seen = new Map(), books = []
        let totalPages = 0, maxDays = 0, earliest = null, latest = null
        rows.forEach(function (row) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const remaining = parseIntIn(row.p[1], '第 ' + row.no + ' 行剩余页数', 0, 100000)
          const daily = parseNumIn(row.p[2], '第 ' + row.no + ' 行每日阅读页数', 0.1, 10000)
          const days = remaining === 0 ? 0 : Math.ceil(remaining / daily - 1e-12)
          const book = { title: title, remaining: remaining, daily: daily, days: days }
          books.push(book)
          totalPages += remaining
          if (!earliest || days < earliest.days) earliest = book
          if (!latest || days > latest.days) latest = book
          if (days > maxDays) maxDays = days
        })
        let out = '并行阅读排期（共 ' + books.length + ' 本，剩余 ' + totalPages + ' 页）\n'
          + '全部读完：' + (maxDays === 0 ? '已全部读完（0 天）' : '第 ' + maxDays + ' 天')
        books.forEach(function (b) {
          out += '\n- ' + b.title + '：' + (b.remaining === 0
            ? '已读完（剩余 0 页）'
            : '剩余 ' + b.remaining + ' 页，每日 ' + trimNum(b.daily, 2) + ' 页，预计 ' + b.days + ' 天读完')
        })
        const fmtBook = function (b) { return b.title + '（' + (b.days === 0 ? '已读完' : '第 ' + b.days + ' 天') + '）' }
        out += '\n最早读完：' + fmtBook(earliest) + '；最晚读完：' + fmtBook(latest)
        return out
      }
    })

  /* ================= 二、阅读打卡（7） ================= */

  add('library-checkin-streak', 'office', '连续阅读打卡统计',
    '格式：每行 日期|阅读分钟（日期为 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，不可重复；分钟为 0～1440 的整数，0 表示未打卡；至少 1 条、最多 5000 条）；连续天数按首末记录之间的自然日逐日计算，未列出的日期视为未打卡；“当前连续”从最后一条记录向前数，不读取系统日期',
    '2026-03-01|35\n2026-03-02|20\n2026-03-04|40\n2026-03-05|0\n2026-03-06|50\n2026-03-07|45\n2026-03-08|30', {
      '处理': function (s) {
        const rows = parseCheckinRows(s, '连续阅读打卡统计', 1, 5000)
        const first = rows[0].day, last = rows[rows.length - 1].day
        const totalDays = last - first + 1
        const map = new Map()
        let checkinDays = 0, totalMinutes = 0
        rows.forEach(function (r) {
          map.set(r.day, r.minutes)
          if (r.minutes > 0) { checkinDays++; totalMinutes += r.minutes }
        })
        let curLen = 0, curStart = null
        if (map.get(last) > 0) {
          curLen = 1
          curStart = last
          for (let d = last - 1; d >= first; d--) {
            if (map.get(d) > 0) { curLen++; curStart = d } else break
          }
        }
        let bestLen = 0, bestStart = null, bestEnd = null, run = 0
        for (let d = first; d <= last; d++) {
          if (map.get(d) > 0) {
            run++
            if (run > bestLen) { bestLen = run; bestStart = d - run + 1; bestEnd = d }
          } else {
            run = 0
          }
        }
        let out = '统计区间：' + dateStr(first) + ' 至 ' + dateStr(last) + '（共 ' + totalDays + ' 天）\n'
          + '打卡天数：' + checkinDays + ' 天（打卡率 ' + pctStr(checkinDays, totalDays, 2) + '）；累计阅读：' + totalMinutes + ' 分钟\n'
        out += curLen > 0
          ? '当前连续：' + curLen + ' 天（' + dayRange(curStart, last) + '）\n'
          : '当前连续：0 天（最后记录日未打卡）\n'
        out += bestLen > 0
          ? '最长连续：' + bestLen + ' 天（' + dayRange(bestStart, bestEnd) + '）\n'
          : '最长连续：0 天（没有有效打卡）\n'
        out += '日均阅读：' + trimNum(totalMinutes / totalDays, 2) + ' 分钟（按区间 ' + totalDays + ' 天）；打卡日均：'
          + trimNum(checkinDays ? totalMinutes / checkinDays : 0, 2) + ' 分钟'
        return out
      }
    })

  add('library-checkin-calendar', 'office', '月度阅读打卡日历',
    '格式：首行“YYYY-MM”（年份 1900～2100，月份 01～12），其后每行“日|分钟”（日为 1～当月天数，分钟为 0～1440 的整数，0 视为未打卡；同一日不可重复；未列出的日期视为未打卡；最多 31 条日记录）；输出周一至周日的月历、打卡天数、累计分钟与打卡日均',
    '2026-03\n1|30\n2|0\n3|45\n4|20\n5|0\n6|35\n7|25\n8|40\n9|15', {
      '处理': function (s) {
        const entries = lineEntries(s, '月度阅读打卡日历', 32)
        const hm = /^(\d{4})-(\d{2})$/.exec(entries[0].text)
        if (!hm) fail('第 ' + entries[0].no + ' 行格式错误：首行应为“YYYY-MM”')
        const year = Number(hm[1]), month = Number(hm[2])
        if (year < 1900 || year > 2100) fail('年份必须在 1900 到 2100 之间：' + hm[1])
        if (month < 1 || month > 12) fail('月份必须在 01 到 12 之间：' + hm[2])
        const dim = daysInMonth(year, month)
        if (entries.length < 2) fail('至少需要 1 条日记录（日|分钟）')
        if (entries.length - 1 > 31) fail('日记录最多 31 条，实际 ' + (entries.length - 1) + ' 条')
        const map = new Map()
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i], p = parsePipeEntry(entry, 2)
          const day = parseIntIn(p[0], '第 ' + entry.no + ' 行日期（日）', 1, dim)
          if (map.has(day)) fail('第 ' + entry.no + ' 行日期重复：' + p[0] + ' 日')
          map.set(day, parseIntIn(p[1], '第 ' + entry.no + ' 行阅读分钟', 0, 1440))
        }
        let checkinDays = 0, totalMinutes = 0
        map.forEach(function (minutes) { if (minutes > 0) { checkinDays++; totalMinutes += minutes } })
        const weekNames = ['一', '二', '三', '四', '五', '六', '日']
        let out = year + ' 年 ' + month + ' 月阅读打卡日历（周一至周日，* 表示已打卡）\n'
          + weekNames.map(function (w) { return w + '  ' }).join(' ').replace(/\s+$/, '') + '\n'
        const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
        const offset = (firstDow + 6) % 7
        const cells = []
        for (let i = 0; i < offset; i++) cells.push('    ')
        for (let d = 1; d <= dim; d++) {
          let cell = (d < 10 ? ' ' : '') + d + (map.get(d) > 0 ? '*' : ' ')
          while (cell.length < 4) cell += ' '
          cells.push(cell)
        }
        while (cells.length % 7) cells.push('    ')
        const weeks = []
        for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7).join(' ').replace(/\s+$/, ''))
        out += weeks.join('\n') + '\n'
        out += '打卡天数：' + checkinDays + ' 天 / ' + dim + ' 天（' + pctStr(checkinDays, dim, 2) + '）；累计阅读：' + totalMinutes + ' 分钟；打卡日均：'
          + trimNum(checkinDays ? totalMinutes / checkinDays : 0, 2) + ' 分钟'
        return out
      }
    })

  add('library-checkin-freeze', 'office', '补签卡使用规划',
    '格式：首行“截止日期|补签卡数量”（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31；补签卡 0～5000 的整数），其后每行一个打卡日期（不可重复，至少 1 行、最多 5000 行；晚于截止日的日期忽略）；以截止日前（含截止日）最早的实际打卡日为锚点，从截止日向前逐日检查：已打卡日直接计入，未打卡日消耗 1 张补签卡，补签卡耗尽或到达锚点即停，不在锚点之前补签；截止日前无实际打卡记录时无法形成连续记录；补签日期超过 24 天时仅列前 24 天并注明总数',
    '2026-03-10|2\n2026-03-03\n2026-03-05\n2026-03-06\n2026-03-08\n2026-03-09\n2026-03-10', {
      '处理': function (s) {
        const entries = lineEntries(s, '补签卡使用规划', 5001)
        const p = parsePipeEntry(entries[0], 2)
        const end = parseDate(p[0], '截止日期')
        const cards = parseIntIn(p[1], '补签卡数量', 0, 5000)
        if (entries.length < 2) fail('至少需要 1 条打卡日期（每行一个 YYYY-MM-DD）')
        if (entries.length - 1 > 5000) fail('打卡日期最多 5000 行，实际 ' + (entries.length - 1) + ' 行')
        const checked = new Set()
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i]
          if (splitPipe(entry.text).length !== 1) fail('第 ' + entry.no + ' 行格式错误：打卡日期每行只能写一个 YYYY-MM-DD')
          const day = parseDate(entry.text, '第 ' + entry.no + ' 行日期')
          if (checked.has(day)) fail('第 ' + entry.no + ' 行日期重复：' + entry.text)
          checked.add(day)
        }
        let anchor = null
        checked.forEach(function (day) { if (day <= end && (anchor === null || day < anchor)) anchor = day })
        if (anchor === null) {
          return '截止日期：' + dateStr(end) + '（未打卡）\n'
            + '可连续至截止日：0 天\n'
            + '原因：截止日前没有实际打卡记录，无法以补签卡起算连续天数'
        }
        const endChecked = checked.has(end)
        if (!endChecked && cards === 0) {
          return '截止日期：' + dateStr(end) + '（未打卡，且补签卡为 0 张）\n'
            + '可连续至截止日：0 天\n'
            + '建议：先完成截止日打卡或增加补签卡'
        }
        const filled = []
        let left = cards, used = 0, length = 0, start = null
        for (let cur = end; cur >= anchor; cur--) {
          if (!checked.has(cur)) {
            if (left <= 0) break
            left--
            used++
            filled.push(cur)
          }
          length++
          start = cur
        }
        let out = '截止日期：' + dateStr(end) + '（' + (endChecked ? '已打卡' : '未打卡，使用补签卡') + '）\n'
          + '最长可连续至截止日：' + length + ' 天（' + dayRange(start, end) + '）\n'
          + '使用补签卡：' + used + ' 张；剩余 ' + left + ' 张\n'
        if (!filled.length) {
          out += '补签日期：无（全部为实际打卡）'
        } else {
          filled.sort(function (a, b) { return a - b })
          out += '补签日期：' + formatDayList(filled, 24)
        }
        return out
      }
    })

  add('library-checkin-weekday', 'office', '打卡星期偏好分析',
    '格式：每行 日期|阅读分钟（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，不可重复；分钟为 0～1440 的整数，0 不计为打卡；至少 1 条、最多 5000 条）；按周一至周日统计打卡天数、累计分钟和打卡日均分钟，并列最多时全部列出，并统计周末打卡占比',
    '2026-03-02|30\n2026-03-03|45\n2026-03-09|40\n2026-03-10|20\n2026-03-11|50\n2026-03-14|60\n2026-03-15|0\n2026-03-16|35', {
      '处理': function (s) {
        const rows = parseCheckinRows(s, '打卡星期偏好分析', 1, 5000)
        const names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
        const counts = names.map(function () { return 0 }), sums = names.map(function () { return 0 })
        let validDays = 0, totalMinutes = 0
        rows.forEach(function (r) {
          if (r.minutes <= 0) return
          const dow = (new Date(r.day * 86400000).getUTCDay() + 6) % 7
          counts[dow]++
          sums[dow] += r.minutes
          validDays++
          totalMinutes += r.minutes
        })
        let out = '打卡星期分布（周一至周日；有效打卡 ' + validDays + ' 天，累计 ' + totalMinutes + ' 分钟）'
        for (let i = 0; i < 7; i++) {
          out += '\n' + names[i] + '：' + counts[i] + ' 天，' + sums[i] + ' 分钟，日均 ' + trimNum(counts[i] ? sums[i] / counts[i] : 0, 2) + ' 分钟'
        }
        let maxCount = 0
        counts.forEach(function (c) { if (c > maxCount) maxCount = c })
        if (maxCount === 0) {
          out += '\n打卡最多：无有效打卡记录；周末打卡：0 天（占 0%）'
        } else {
          const top = []
          for (let i = 0; i < 7; i++) if (counts[i] === maxCount) top.push(names[i])
          const weekend = counts[5] + counts[6]
          out += '\n打卡最多：' + top.join('、') + '（' + maxCount + ' 天）；周末打卡：' + weekend + ' 天（占 ' + pctStr(weekend, validDays, 2) + '）'
        }
        return out
      }
    })

  add('library-checkin-goal', 'office', '打卡目标达成评估',
    '格式：首行“目标打卡天数|目标累计分钟”（天数 0～100000、分钟 0～100000000 的整数，不能同时为 0），其后每行“日期|阅读分钟”（日期 YYYY-MM-DD 不可重复；分钟 0～1440 的整数，仅大于 0 计入有效打卡；至少 1 条、最多 5000 条日记录）；综合达成率为两项达成率各按 100% 封顶后的平均值，目标为 0 的单项按 100% 计',
    '20|600\n2026-03-01|40\n2026-03-02|35\n2026-03-03|0\n2026-03-04|50\n2026-03-05|45', {
      '处理': function (s) {
        const entries = lineEntries(s, '打卡目标评估', 5001)
        const header = parsePipeEntry(entries[0], 2)
        const targetDays = parseIntIn(header[0], '目标打卡天数', 0, 100000)
        const targetMinutes = parseIntIn(header[1], '目标累计分钟', 0, 100000000)
        if (targetDays === 0 && targetMinutes === 0) fail('目标打卡天数与目标累计分钟不能同时为 0')
        if (entries.length < 2) fail('至少需要 1 条打卡日记录（日期|阅读分钟）')
        if (entries.length - 1 > 5000) fail('打卡日记录最多 5000 条，实际 ' + (entries.length - 1) + ' 条')
        const rows = parseCheckinEntries(entries, 1)
        let actualDays = 0, actualMinutes = 0
        rows.forEach(function (r) { if (r.minutes > 0) { actualDays++; actualMinutes += r.minutes } })
        const daysOk = targetDays === 0 || actualDays >= targetDays
        const minutesOk = targetMinutes === 0 || actualMinutes >= targetMinutes
        const dayRaw = targetDays === 0 ? 100 : actualDays / targetDays * 100
        const minuteRaw = targetMinutes === 0 ? 100 : actualMinutes / targetMinutes * 100
        const composite = (Math.min(100, dayRaw) + Math.min(100, minuteRaw)) / 2
        const dayText = targetDays === 0 ? '目标为 0，达成率按 100% 计' : '达成率 ' + pctStr(actualDays, targetDays, 2)
        const minuteText = targetMinutes === 0 ? '目标为 0，达成率按 100% 计' : '达成率 ' + pctStr(actualMinutes, targetMinutes, 2)
        const conclusion = daysOk && minutesOk ? '已达标（天数与分钟目标均完成）' : (!daysOk && !minutesOk ? '未达标（天数与分钟目标均未完成）' : '部分达标（仅一项完成）')
        function detail(label, actual, target, unit) {
          if (target === 0) return '- ' + label + '：已达标（目标为 0，无需打卡）'
          if (actual >= target) {
            return '- ' + label + '：已达标（' + (actual === target ? '刚好完成目标' : '超出目标 ' + (actual - target) + ' ' + unit) + '）'
          }
          return '- ' + label + '：未达标，缺口 ' + (target - actual) + ' ' + unit
        }
        return '打卡目标评估\n'
          + '打卡天数：' + actualDays + '/' + targetDays + ' 天，' + dayText + '\n'
          + '累计分钟：' + actualMinutes + '/' + targetMinutes + ' 分钟，' + minuteText + '\n'
          + '综合达成率：' + trimNum(composite, 2) + '%（两项达成率各按 100% 封顶后取平均）\n'
          + '结论：' + conclusion + '\n'
          + detail('天数目标', actualDays, targetDays, '天') + '\n'
          + detail('分钟目标', actualMinutes, targetMinutes, '分钟')
      }
    })

  add('library-checkin-missing', 'office', '漏打卡日期清单',
    '格式：首行“开始日期|结束日期”（YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，开始不晚于结束，区间最多 3660 天），其后每行“日期”或“日期|阅读分钟”（分钟 0～1440 的整数；省略分钟或大于 0 视为已打卡，0 视为未打卡；日期不可重复；至少 1 条、最多 5000 条，区间外日期忽略）；列出区间内全部漏打卡日期与出勤率',
    '2026-03-01|2026-03-10\n2026-03-01|30\n2026-03-02|0\n2026-03-04\n2026-03-05|45\n2026-03-06|0\n2026-03-08|25\n2026-03-10|15', {
      '处理': function (s) {
        const entries = lineEntries(s, '漏打卡日期清单', 5001)
        const header = parsePipeEntry(entries[0], 2)
        const start = parseDate(header[0], '开始日期'), end = parseDate(header[1], '结束日期')
        if (start > end) fail('开始日期不能晚于结束日期：' + dateStr(start) + ' 晚于 ' + dateStr(end))
        const span = end - start + 1
        if (span > 3660) fail('统计区间最多 3660 天，实际 ' + span + ' 天')
        if (entries.length < 2) fail('至少需要 1 条打卡日期记录')
        if (entries.length - 1 > 5000) fail('打卡日期记录最多 5000 条，实际 ' + (entries.length - 1) + ' 条')
        const seen = new Set(), checked = new Set()
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i], p = splitPipe(entry.text)
          if (p.length !== 1 && p.length !== 2) fail('第 ' + entry.no + ' 行格式错误：应为“日期”或“日期|阅读分钟”')
          if (!p[0] || (p.length === 2 && !p[1])) fail('第 ' + entry.no + ' 行存在空字段')
          const minutes = p.length === 2 ? parseIntIn(p[1], '第 ' + entry.no + ' 行阅读分钟', 0, 1440) : 1
          const day = parseDate(p[0], '第 ' + entry.no + ' 行日期')
          if (seen.has(day)) fail('第 ' + entry.no + ' 行日期重复：' + p[0])
          seen.add(day)
          if (day >= start && day <= end && minutes > 0) checked.add(day)
        }
        const missed = []
        for (let d = start; d <= end; d++) if (!checked.has(d)) missed.push(d)
        const checkedCount = span - missed.length
        return '统计区间：' + dateStr(start) + ' 至 ' + dateStr(end) + '（共 ' + span + ' 天）\n'
          + '已打卡：' + checkedCount + ' 天；漏打卡：' + missed.length + ' 天；出勤率：' + pctStr(checkedCount, span, 2) + '\n'
          + '漏打卡日期：' + (missed.length ? missed.map(dateStr).join('、') : '无（区间内全部已打卡）')
      }
    })

  add('library-checkin-duration', 'office', '打卡时长分布',
    '格式：每行 日期|阅读分钟（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，不可重复；分钟为 0～1440 的整数，0 不计入分布但计入 0 分钟记录数；至少 1 条、最多 5000 条）；按 1～14、15～29、30～59、60～89、90～119、120 分钟及以上六档统计有效打卡天数与占比，并给出最短、最长、中位数及中位数所在档（偶数个记录的中位数为中间两数均值，所在档按该均值向下取整后的整数分钟归档，如 14.5 分钟归入 1～14 分钟档）',
    '2026-03-01|10\n2026-03-02|20\n2026-03-03|30\n2026-03-04|45\n2026-03-05|60\n2026-03-06|90\n2026-03-07|120\n2026-03-08|0', {
      '处理': function (s) {
        const rows = parseCheckinRows(s, '打卡时长分布', 1, 5000)
        const bins = [
          { lo: 1, hi: 14, label: '1～14 分钟' },
          { lo: 15, hi: 29, label: '15～29 分钟' },
          { lo: 30, hi: 59, label: '30～59 分钟' },
          { lo: 60, hi: 89, label: '60～89 分钟' },
          { lo: 90, hi: 119, label: '90～119 分钟' },
          { lo: 120, hi: 1440, label: '120 分钟及以上' }
        ]
        const valid = rows.filter(function (r) { return r.minutes > 0 })
        const zeroCount = rows.length - valid.length
        bins.forEach(function (b) { b.count = 0 })
        valid.forEach(function (r) {
          for (let i = 0; i < bins.length; i++) if (r.minutes >= bins[i].lo && r.minutes <= bins[i].hi) { bins[i].count++; break }
        })
        let out = '打卡时长分布（有效打卡 ' + valid.length + ' 天，0 分钟记录 ' + zeroCount + ' 条）'
        bins.forEach(function (b) { out += '\n' + b.label + '：' + b.count + ' 天（' + pctStr(b.count, valid.length, 2) + '）' })
        if (!valid.length) {
          out += '\n无有效打卡时长，不计算最短、最长与中位数'
          return out
        }
        const values = valid.map(function (r) { return r.minutes }).sort(function (a, b) { return a - b })
        const minVal = values[0], maxVal = values[values.length - 1]
        const minRec = valid.find(function (r) { return r.minutes === minVal })
        const maxRec = valid.find(function (r) { return r.minutes === maxVal })
        const mid = values.length % 2 ? values[(values.length - 1) / 2] : (values[values.length / 2 - 1] + values[values.length / 2]) / 2
        const midKey = Math.floor(mid)
        const medianBin = bins.find(function (b) { return midKey >= b.lo && midKey <= b.hi })
        out += '\n最短：' + minVal + ' 分钟（' + minRec.date + '）；最长：' + maxVal + ' 分钟（' + maxRec.date + '）；中位数：' + trimNum(mid, 2) + ' 分钟（落在 ' + medianBin.label + '档）'
        return out
      }
    })

  /* ================= 三、图书库存与借还（10） ================= */

  add('library-inventory-summary', 'office', '图书库存汇总',
    '格式：每行 书名|馆藏数|借出数|遗失数（馆藏数 1～100000000，借出数与遗失数 0～100000000，均为整数，且借出数＋遗失数不超过馆藏数；书名不可重复；至少 1 种、最多 1000 种）；在架数＝馆藏数－借出数－遗失数，汇总借出率并列出在架为零的书目',
    '三体|12|8|1\n小王子|6|2|0\n人类简史|5|5|0', {
      '处理': function (s) {
        const rows = pipeRows(s, '图书库存汇总', 4, 1, 1000)
        const seen = new Map(), books = []
        let totalCopies = 0, totalBorrowed = 0, totalLost = 0
        rows.forEach(function (row) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const copies = parseIntIn(row.p[1], '第 ' + row.no + ' 行馆藏数', 1, 100000000)
          const borrowed = parseIntIn(row.p[2], '第 ' + row.no + ' 行借出数', 0, 100000000)
          const lost = parseIntIn(row.p[3], '第 ' + row.no + ' 行遗失数', 0, 100000000)
          if (borrowed + lost > copies) fail('第 ' + row.no + ' 行借出数与遗失数之和不能大于馆藏数：' + (borrowed + lost) + ' > ' + copies)
          const available = copies - borrowed - lost
          books.push({ title: title, copies: copies, borrowed: borrowed, lost: lost, available: available })
          totalCopies += copies
          totalBorrowed += borrowed
          totalLost += lost
        })
        const totalAvailable = totalCopies - totalBorrowed - totalLost
        const zero = books.filter(function (b) { return b.available === 0 }).map(function (b) { return b.title })
        let out = '图书库存汇总（共 ' + books.length + ' 种）\n'
          + '馆藏合计：' + totalCopies + ' 册；借出：' + totalBorrowed + ' 册；遗失：' + totalLost + ' 册；在架可借：' + totalAvailable + ' 册\n'
          + '整体借出率：' + pctStr(totalBorrowed, totalCopies, 2) + '（' + totalBorrowed + '/' + totalCopies + '）'
        books.forEach(function (b) {
          out += '\n- ' + b.title + '：馆藏 ' + b.copies + ' 册，借出 ' + b.borrowed + ' 册，遗失 ' + b.lost + ' 册，在架 ' + b.available + ' 册（借出率 ' + pctStr(b.borrowed, b.copies, 2) + '）'
        })
        out += '\n在架为零（' + zero.length + ' 种）：' + (zero.length ? zero.join('、') : '无')
        return out
      }
    })

  add('library-inventory-audit', 'office', '馆藏盘点差异',
    '格式：每行 书名|系统库存|实盘库存（库存为 0～100000000 的整数；书名不可重复；至少 1 种、最多 1000 种）；差异＝实盘库存－系统库存，正数为盘盈、负数为盘亏、0 为相符；输出逐项差异、盘盈盘亏合计、净差异与相符书目占比',
    '三体|12|11\n小王子|6|7\n人类简史|5|5\n活着|4|2', {
      '处理': function (s) {
        const rows = pipeRows(s, '馆藏盘点差异', 3, 1, 1000)
        const seen = new Map(), items = []
        let surplus = 0, shortage = 0, matched = 0, net = 0
        rows.forEach(function (row) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const system = parseIntIn(row.p[1], '第 ' + row.no + ' 行系统库存', 0, 100000000)
          const actual = parseIntIn(row.p[2], '第 ' + row.no + ' 行实盘库存', 0, 100000000)
          const diff = actual - system
          if (diff > 0) surplus += diff
          else if (diff < 0) shortage += -diff
          else matched++
          net += diff
          items.push({ title: title, system: system, actual: actual, diff: diff })
        })
        let out = '馆藏盘点差异（共 ' + items.length + ' 种）\n'
          + '盘盈：' + surplus + ' 册；盘亏：' + shortage + ' 册；净差异：' + (net > 0 ? '+' : '') + net + ' 册\n'
          + '盘点准确率：' + pctStr(matched, items.length, 2) + '（' + matched + '/' + items.length + ' 种相符）'
        items.forEach(function (it) {
          const desc = it.diff > 0 ? '盘盈 ' + it.diff + ' 册' : (it.diff < 0 ? '盘亏 ' + (-it.diff) + ' 册' : '相符')
          out += '\n- ' + it.title + '：系统 ' + it.system + ' 册，实盘 ' + it.actual + ' 册，' + desc
        })
        return out
      }
    })

  add('library-acquisition-suggest', 'office', '图书补采建议',
    '格式：每行 书名|馆藏数|借出数|预约数（馆藏数 1～100000000，借出数 0～馆藏数，预约数 0～100000000，均为整数；书名不可重复；至少 1 种、最多 1000 种）；在架可借＝馆藏数－借出数，建议补采数＝max(0, 预约数－在架可借数)；借出率达到 80% 及以上标记“流通紧张”',
    '三体|12|10|5\n小王子|6|2|1\n人类简史|5|5|0\n活着|4|4|3', {
      '处理': function (s) {
        const rows = pipeRows(s, '图书补采建议', 4, 1, 1000)
        const seen = new Map(), items = []
        let totalSuggest = 0, needTitles = 0, tightCount = 0, zeroAvail = 0
        rows.forEach(function (row) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const copies = parseIntIn(row.p[1], '第 ' + row.no + ' 行馆藏数', 1, 100000000)
          const borrowed = parseIntIn(row.p[2], '第 ' + row.no + ' 行借出数', 0, copies)
          const reserved = parseIntIn(row.p[3], '第 ' + row.no + ' 行预约数', 0, 100000000)
          const available = copies - borrowed
          const suggest = Math.max(0, reserved - available)
          const tight = borrowed * 10 >= copies * 8
          if (suggest > 0) { totalSuggest += suggest; needTitles++ }
          if (tight) tightCount++
          if (available === 0) zeroAvail++
          items.push({ title: title, copies: copies, borrowed: borrowed, reserved: reserved, available: available, suggest: suggest, tight: tight })
        })
        let out = '图书补采建议（共 ' + items.length + ' 种）\n'
          + '建议补采合计：' + totalSuggest + ' 册；需补采书目：' + needTitles + ' 种\n'
          + '流通紧张（借出率≥80%）：' + tightCount + ' 种；在架为零：' + zeroAvail + ' 种'
        items.forEach(function (it) {
          out += '\n- ' + it.title + '：在架 ' + it.available + ' 册，预约 ' + it.reserved + ' 人，建议补采 ' + it.suggest + ' 册；借出率 ' + pctStr(it.borrowed, it.copies, 2) + (it.tight ? '，流通紧张' : '')
        })
        return out
      }
    })

  add('library-loan-due', 'office', '借阅到期与续借',
    '格式：借出日期|借期天数|已续借次数|每次续借天数|最多续借次数（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31；借期与每次续借为 1～365 的整数；已续借与最多续借为 0～20 的整数，已续借不超过最多续借；仅支持单条记录）；原到期日＝借出日期＋借期天数，当前到期日再顺延已续借次数×每次续借天数，并给出剩余可续借次数与最大到期日；计算结果不得晚于 2100-12-31',
    '2026-03-01|30|1|15|2', {
      '处理': function (s) {
        const p = pipeRows(s, '借阅到期与续借', 5, 1, 1)[0].p
        const checkout = parseDate(p[0], '借出日期')
        const term = parseIntIn(p[1], '借期天数', 1, 365)
        const used = parseIntIn(p[2], '已续借次数', 0, 20)
        const renewDays = parseIntIn(p[3], '每次续借天数', 1, 365)
        const maxRenew = parseIntIn(p[4], '最多续借次数', 0, 20)
        if (used > maxRenew) fail('已续借次数不能大于最多续借次数：' + used + ' > ' + maxRenew)
        const original = checkout + term
        checkDayRange(original, '原到期日')
        const currentDue = original + used * renewDays
        checkDayRange(currentDue, '续借后的当前到期日')
        const maxDue = original + maxRenew * renewDays
        checkDayRange(maxDue, '最大到期日')
        const remaining = maxRenew - used
        const remainText = remaining === 0
          ? (maxRenew === 0 ? '0 次（未开放续借）' : '0 次（续借次数已用完）')
          : remaining + ' 次'
        return '借出日期：' + dateStr(checkout) + '；借期：' + term + ' 天\n'
          + '原到期日：' + dateStr(original) + '\n'
          + '已续借：' + used + ' 次（每次 ' + renewDays + ' 天）；当前到期日：' + dateStr(currentDue) + '\n'
          + '剩余可续借：' + remainText + '；最大到期日：' + dateStr(maxDue)
      }
    })

  add('library-overdue-fine', 'office', '逾期天数与罚款',
    '格式：应还日期|归还日期|日罚款|宽限天数|罚款上限（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31；日罚款 0～10000 元、罚款上限 0～1000000 元，可带小数；宽限天数 0～365 的整数；仅支持单条记录，归还日期不得早于应还日期）；逾期天数＝归还日期－应还日期，宽限期内罚款为 0，计费天数×日罚款且不超过上限，金额保留两位小数',
    '2026-03-01|2026-03-12|0.5|3|20', {
      '处理': function (s) {
        const p = pipeRows(s, '逾期天数与罚款', 5, 1, 1)[0].p
        const due = parseDate(p[0], '应还日期'), ret = parseDate(p[1], '归还日期')
        const daily = parseNumIn(p[2], '日罚款', 0, 10000)
        const grace = parseIntIn(p[3], '宽限天数', 0, 365)
        const cap = parseNumIn(p[4], '罚款上限', 0, 1000000)
        if (ret < due) fail('归还日期不能早于应还日期：' + dateStr(ret) + ' 早于 ' + dateStr(due))
        const overdue = ret - due
        const chargeable = Math.max(0, overdue - grace)
        const raw = chargeable * daily
        const capped = raw > cap + 1e-9
        const fine = capped ? cap : raw
        let first
        if (overdue === 0) first = '逾期天数：0 天（未逾期）；宽限期：' + grace + ' 天'
        else if (chargeable === 0) first = '逾期天数：' + overdue + ' 天（在 ' + grace + ' 天宽限期内）；宽限期：' + grace + ' 天'
        else first = '逾期天数：' + overdue + ' 天；宽限期：' + grace + ' 天'
        return first + '\n'
          + '计费天数：' + chargeable + ' 天；日罚款：' + money(daily) + ' 元；罚款上限：' + money(cap) + ' 元\n'
          + '应缴罚款：' + money(fine) + ' 元' + (capped ? '（按上限收取；未封顶应为 ' + money(raw) + ' 元）' : '')
      }
    })

  add('library-hold-pickup', 'office', '预约取书到期提醒',
    '格式：首行“当前日期=YYYY-MM-DD”，其后每行“读者|书名|到书日期|取书截止日期”（日期范围 1900-01-01 至 2100-12-31，到书日期不得晚于取书截止日期；至少 1 条、最多 1000 条记录）；按当前日期分为待到书、待取、已过期，待取按截止日先后、过期按逾期天数从多到少排列',
    '当前日期=2026-03-10\n张敏|三体|2026-03-08|2026-03-12\n李雷|小王子|2026-03-01|2026-03-07\n王芳|人类简史|2026-03-12|2026-03-15\n赵磊|活着|2026-03-10|2026-03-10', {
      '处理': function (s) {
        const entries = lineEntries(s, '预约取书到期提醒', 1001)
        const m = /^当前日期\s*[=＝]\s*(.+)$/.exec(entries[0].text)
        if (!m) fail('第 ' + entries[0].no + ' 行格式错误：首行应为“当前日期=YYYY-MM-DD”')
        const today = parseDate(m[1].trim(), '当前日期')
        if (entries.length < 2) fail('至少需要 1 条预约记录（读者|书名|到书日期|取书截止日期）')
        if (entries.length - 1 > 1000) fail('预约记录最多 1000 条，实际 ' + (entries.length - 1) + ' 条')
        const pickup = [], arrival = [], expired = []
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i], p = parsePipeEntry(entry, 4)
          const arrive = parseDate(p[2], '第 ' + entry.no + ' 行到书日期')
          const deadline = parseDate(p[3], '第 ' + entry.no + ' 行取书截止日期')
          if (arrive > deadline) fail('第 ' + entry.no + ' 行到书日期不能晚于取书截止日期：' + dateStr(arrive) + ' 晚于 ' + dateStr(deadline))
          const item = { reader: p[0], book: p[1], arrive: arrive, deadline: deadline, idx: i }
          if (today < arrive) arrival.push(item)
          else if (today > deadline) expired.push(item)
          else pickup.push(item)
        }
        pickup.sort(function (a, b) { return (a.deadline - b.deadline) || (a.idx - b.idx) })
        arrival.sort(function (a, b) { return (a.arrive - b.arrive) || (a.idx - b.idx) })
        expired.sort(function (a, b) { return (b.deadline - a.deadline) || (a.idx - b.idx) })
        let out = '预约取书提醒（当前日期：' + dateStr(today) + '，共 ' + (pickup.length + arrival.length + expired.length) + ' 条）\n'
          + '待取：' + pickup.length + ' 条；待到书：' + arrival.length + ' 条；已过期：' + expired.length + ' 条\n'
          + '待取（按截止日先后）：'
        if (!pickup.length) out += '\n- 无'
        pickup.forEach(function (it) {
          const left = it.deadline - today
          out += '\n- ' + it.reader + '《' + it.book + '》：' + (left === 0
            ? '今日截止（剩 0 天），请当天取书'
            : '剩 ' + left + ' 天，取书截止 ' + dateStr(it.deadline))
        })
        out += '\n待到书（按到书日期先后）：'
        if (!arrival.length) out += '\n- 无'
        arrival.forEach(function (it) {
          out += '\n- ' + it.reader + '《' + it.book + '》：' + dateStr(it.arrive) + ' 到书（还有 ' + (it.arrive - today) + ' 天），取书截止 ' + dateStr(it.deadline)
        })
        out += '\n已过期（按过期天数从多到少）：'
        if (!expired.length) out += '\n- 无'
        expired.forEach(function (it) {
          out += '\n- ' + it.reader + '《' + it.book + '》：已过期 ' + (today - it.deadline) + ' 天（取书截止 ' + dateStr(it.deadline) + '）'
        })
        return out
      }
    })

  add('library-loan-due-list', 'office', '借阅到期提醒清单',
    '格式：首行“当前日期=YYYY-MM-DD”，其后每行“读者|书名|借出日期|借期天数”（借期为 1～365 的整数；日期范围 1900-01-01 至 2100-12-31，借出日期不得晚于当前日期，计算所得到期日不得晚于 2100-12-31；同一读者对同一书名不可重复；至少 1 条、最多 1000 条）；到期日＝借出日期＋借期天数，按剩余天数从少到多分为已逾期、3 天内到期、正常在借',
    '当前日期=2026-03-10\n张敏|三体|2026-02-01|30\n李雷|小王子|2026-02-12|28\n王芳|人类简史|2026-03-01|30\n赵磊|活着|2026-02-10|28', {
      '处理': function (s) {
        const entries = lineEntries(s, '借阅到期提醒清单', 1001)
        const m = /^当前日期\s*[=＝]\s*(.+)$/.exec(entries[0].text)
        if (!m) fail('第 ' + entries[0].no + ' 行格式错误：首行应为“当前日期=YYYY-MM-DD”')
        const today = parseDate(m[1].trim(), '当前日期')
        if (entries.length < 2) fail('至少需要 1 条借阅记录（读者|书名|借出日期|借期天数）')
        if (entries.length - 1 > 1000) fail('借阅记录最多 1000 条，实际 ' + (entries.length - 1) + ' 条')
        const seen = new Map(), items = []
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i], p = parsePipeEntry(entry, 4)
          const checkout = parseDate(p[2], '第 ' + entry.no + ' 行借出日期')
          const term = parseIntIn(p[3], '第 ' + entry.no + ' 行借期天数', 1, 365)
          if (checkout > today) fail('第 ' + entry.no + ' 行借出日期不能晚于当前日期：' + dateStr(checkout) + ' 晚于 ' + dateStr(today))
          const due = checkout + term
          checkDayRange(due, '第 ' + entry.no + ' 行到期日')
          const key = JSON.stringify([p[0], p[1]])
          if (seen.has(key)) fail('第 ' + entry.no + ' 行读者与书名重复：' + p[0] + '《' + p[1] + '》（首次出现在第 ' + seen.get(key) + ' 行）')
          seen.set(key, entry.no)
          items.push({ reader: p[0], book: p[1], checkout: checkout, term: term, due: due, left: due - today, idx: i })
        }
        items.sort(function (a, b) { return (a.left - b.left) || (a.idx - b.idx) })
        let overdue = 0, soon = 0, normal = 0
        items.forEach(function (it) {
          if (it.left < 0) overdue++
          else if (it.left <= 3) soon++
          else normal++
        })
        let out = '借阅到期提醒（当前日期：' + dateStr(today) + '，共 ' + items.length + ' 条）\n'
          + '已逾期：' + overdue + ' 条；3 天内到期：' + soon + ' 条；正常在借：' + normal + ' 条'
        items.forEach(function (it) {
          const tag = it.left < 0 ? '已逾期 ' + (-it.left) + ' 天' : (it.left === 0 ? '今日到期' : (it.left <= 3 ? '剩 ' + it.left + ' 天' : '正常，剩 ' + it.left + ' 天'))
          out += '\n- [' + tag + '] ' + it.reader + '《' + it.book + '》：' + dateStr(it.checkout) + ' 借出，借期 ' + it.term + ' 天，应还 ' + dateStr(it.due)
        })
        return out
      }
    })

  add('library-renew-check', 'office', '续借资格审核',
    '格式：首行“当前日期=YYYY-MM-DD”，其后每行“读者|书名|应还日期|已续借次数|最多续借次数|是否有预约”（日期范围 1900-01-01 至 2100-12-31；续借次数为 0～20 的整数且已续借不超过最多续借；是否有预约只能填“是”或“否”；同一读者对同一书名不可重复；至少 1 条、最多 1000 条）；应还日期早于当前日期为逾期、等于当前日期仍可续借，仅未逾期、未用完续借次数且无预约时通过',
    '当前日期=2026-03-10\n张敏|三体|2026-03-20|1|2|否\n李雷|小王子|2026-03-05|0|2|否\n王芳|人类简史|2026-03-15|2|2|否\n赵磊|活着|2026-03-10|0|1|是\n孙悦|围城|2026-03-10|0|1|否', {
      '处理': function (s) {
        const entries = lineEntries(s, '续借资格审核', 1001)
        const m = /^当前日期\s*[=＝]\s*(.+)$/.exec(entries[0].text)
        if (!m) fail('第 ' + entries[0].no + ' 行格式错误：首行应为“当前日期=YYYY-MM-DD”')
        const today = parseDate(m[1].trim(), '当前日期')
        if (entries.length < 2) fail('至少需要 1 条续借审核记录（读者|书名|应还日期|已续借次数|最多续借次数|是否有预约）')
        if (entries.length - 1 > 1000) fail('续借审核记录最多 1000 条，实际 ' + (entries.length - 1) + ' 条')
        const seen = new Map(), items = []
        for (let i = 1; i < entries.length; i++) {
          const entry = entries[i], p = parsePipeEntry(entry, 6)
          const due = parseDate(p[2], '第 ' + entry.no + ' 行应还日期')
          const used = parseIntIn(p[3], '第 ' + entry.no + ' 行已续借次数', 0, 20)
          const max = parseIntIn(p[4], '第 ' + entry.no + ' 行最多续借次数', 0, 20)
          if (used > max) fail('第 ' + entry.no + ' 行已续借次数不能大于最多续借次数：' + used + ' > ' + max)
          if (p[5] !== '是' && p[5] !== '否') fail('第 ' + entry.no + ' 行是否有预约只能填“是”或“否”：' + p[5])
          const key = JSON.stringify([p[0], p[1]])
          if (seen.has(key)) fail('第 ' + entry.no + ' 行读者与书名重复：' + p[0] + '《' + p[1] + '》（首次出现在第 ' + seen.get(key) + ' 行）')
          seen.set(key, entry.no)
          const overdue = today > due
          const parts = []
          if (overdue) parts.push('已逾期 ' + (today - due) + ' 天，须先归还')
          if (used >= max) parts.push(max === 0 ? '未开放续借（最多 0 次）' : '已续借 ' + used + ' 次，已达上限 ' + max + ' 次')
          if (p[5] === '是') parts.push('该书已有读者预约')
          const pass = parts.length === 0
          let text
          if (pass) {
            text = '通过（应还 ' + dateStr(due) + '，' + (today === due ? '今日到期仍可续借，' : '未逾期，') + '剩余可续借 ' + (max - used) + ' 次，无预约）'
          } else {
            text = '不通过（' + parts.join('；') + '）'
          }
          items.push({ reader: p[0], book: p[1], pass: pass, text: text })
        }
        const passCount = items.filter(function (it) { return it.pass }).length
        let out = '续借资格审核（当前日期：' + dateStr(today) + '，共 ' + items.length + ' 条）\n'
          + '通过：' + passCount + ' 条；不通过：' + (items.length - passCount) + ' 条；通过率：' + pctStr(passCount, items.length, 2)
        items.forEach(function (it) {
          out += '\n- ' + it.reader + '《' + it.book + '》：' + it.text
        })
        return out
      }
    })

  add('library-lost-compensation', 'office', '遗失赔偿估算',
    '格式：图书原价|已借年限|年折旧率|赔偿倍数|最低赔偿（原价 0.01～1000000 元、最低赔偿 0～1000000 元、赔偿倍数 0.1～10，均可带小数；已借年限 0～50 的整数；年折旧率 0～100% 的百分数，可带小数；仅支持单条记录）；现值＝max(0, 原价×(1－已借年限×年折旧率÷100))，赔偿额＝max(最低赔偿, 现值×赔偿倍数)，金额四舍五入保留两位小数',
    '68|4|10|1.5|10', {
      '处理': function (s) {
        const p = pipeRows(s, '遗失赔偿估算', 5, 1, 1)[0].p
        const price = parseNumIn(p[0], '图书原价', 0.01, 1000000)
        const years = parseIntIn(p[1], '已借年限', 0, 50)
        const rate = parseNumIn(p[2], '年折旧率', 0, 100)
        const multiple = parseNumIn(p[3], '赔偿倍数', 0.1, 10)
        const minComp = parseNumIn(p[4], '最低赔偿', 0, 1000000)
        const depPct = years * rate
        const present = price * Math.max(0, 1 - depPct / 100)
        const calc = present * multiple
        const comp = Math.max(minComp, calc)
        const appliedMin = minComp > calc + 1e-9
        const depText = depPct >= 100 ? '累计折旧 ' + trimNum(depPct, 2) + '%，现值不低于 0' : '累计折旧 ' + trimNum(depPct, 2) + '%'
        return '图书原价：' + money(price) + ' 元；已借 ' + years + ' 年，年折旧率 ' + trimNum(rate, 2) + '%\n'
          + '折旧后现值：' + money(present) + ' 元（' + depText + '）\n'
          + '按现值 × 赔偿倍数：' + money(calc) + ' 元（' + trimNum(multiple, 2) + ' 倍）\n'
          + '最低赔偿：' + money(minComp) + ' 元\n'
          + '应付赔偿：' + money(comp) + ' 元' + (appliedMin
            ? '（低于最低赔偿 ' + money(minComp) + ' 元，按最低标准收取）'
            : '（不低于最低赔偿 ' + money(minComp) + ' 元）')
      }
    })

  add('library-loan-ledger', 'office', '借还流水核对',
    '格式：每行 读者|书名|操作（操作为“借”或“还”，三列用 | 分隔；至少 1 条、最多 5000 条）；按行顺序登记，同一读者对同一书未还时才能借、已借时才能还；输出借还次数、按借出先后排列的未还清单与未还读者册数；任一行非法即报错，不输出部分结果',
    '张敏|三体|借\n李雷|小王子|借\n张敏|三体|还\n王芳|人类简史|借\n张敏|活着|借\n王芳|人类简史|还\n张敏|三体|借', {
      '处理': function (s) {
        const rows = pipeRows(s, '借还流水核对', 3, 1, 5000)
        const active = new Map()
        let borrowCount = 0, returnCount = 0
        rows.forEach(function (row, idx) {
          const ord = idx + 1
          const reader = row.p[0], book = row.p[1], op = row.p[2], key = JSON.stringify([reader, book])
          if (op !== '借' && op !== '还') fail('第 ' + row.no + ' 行操作只能填“借”或“还”：' + op)
          if (op === '借') {
            if (active.has(key)) {
              fail('第 ' + row.no + ' 行：' + reader + ' 对《' + book + '》尚未归还，不能重复借阅（首次借出于第 ' + active.get(key).seq + ' 条）')
            }
            active.set(key, { reader: reader, book: book, seq: ord })
            borrowCount++
          } else {
            if (!active.has(key)) fail('第 ' + row.no + ' 行：' + reader + ' 对《' + book + '》没有未还借阅，不能归还')
            active.delete(key)
            returnCount++
          }
        })
        const outstanding = Array.from(active.values())
        let out = '借还流水核对完成：共 ' + rows.length + ' 条，借 ' + borrowCount + ' 次，还 ' + returnCount + ' 次，当前未还 ' + outstanding.length + ' 本'
        if (!outstanding.length) {
          return out + '\n未还清单：无（全部已归还）\n未还读者：无'
        }
        out += '\n未还清单（按借出先后）：'
        const byReader = new Map()
        outstanding.forEach(function (it) {
          out += '\n- ' + it.reader + '《' + it.book + '》：第 ' + it.seq + ' 条借出，尚未归还'
          byReader.set(it.reader, (byReader.get(it.reader) || 0) + 1)
        })
        const readers = Array.from(byReader.entries()).map(function (entry, idx) { return { name: entry[0], count: entry[1], idx: idx } })
        readers.sort(function (a, b) { return (b.count - a.count) || (a.idx - b.idx) })
        out += '\n未还读者（按未还册数从多到少）：' + readers.map(function (r) { return r.name + ' ' + r.count + ' 本' }).join('、')
        return out
      }
    })

  /* ================= 四、图书馆流通分析（8） ================= */

  add('library-circ-monthly', 'office', '月度借阅量统计',
    '格式：每行 日期|借阅册数（日期 YYYY-MM-DD，范围 1900-01-01 至 2100-12-31，可重复；借阅册数为 0～100000000 的整数；至少 1 条、最多 5000 条）；同一日期先合并再统计，按年月汇总借阅册数、有记录日期数（含 0 册记录日）与日均册数，并指出借阅量最高月份与单日峰值（并列取最早）',
    '2026-01-05|120\n2026-01-20|80\n2026-02-03|150\n2026-02-18|90\n2026-03-02|60\n2026-03-15|60', {
      '处理': function (s) {
        const rows = pipeRows(s, '月度借阅量统计', 2, 1, 5000)
        const months = new Map(), days = new Map()
        let total = 0
        rows.forEach(function (row) {
          const day = parseDate(row.p[0], '第 ' + row.no + ' 行日期')
          const count = parseIntIn(row.p[1], '第 ' + row.no + ' 行借阅册数', 0, 100000000)
          const key = dateStr(day).slice(0, 7)
          if (!months.has(key)) months.set(key, { key: key, total: 0, days: new Set() })
          const month = months.get(key)
          month.total += count
          month.days.add(day)
          days.set(day, (days.get(day) || 0) + count)
          total += count
        })
        const monthList = Array.from(months.values()).sort(function (a, b) { return a.key < b.key ? -1 : 1 })
        const dayList = Array.from(days.entries()).map(function (e) { return { day: e[0], count: e[1] } }).sort(function (a, b) { return a.day - b.day })
        let bestMonth = monthList[0], peakDay = dayList[0]
        monthList.forEach(function (m) { if (m.total > bestMonth.total) bestMonth = m })
        dayList.forEach(function (d) { if (d.count > peakDay.count) peakDay = d })
        let out = '月度借阅量统计（共 ' + monthList.length + ' 个月，' + rows.length + ' 条记录，' + dayList.length + ' 个记录日）\n'
          + '借阅合计：' + total + ' 册；记录日均：' + trimNum(total / dayList.length, 2) + ' 册/日'
        monthList.forEach(function (m) {
          out += '\n' + m.key + '：' + m.total + ' 册（' + m.days.size + ' 天，日均 ' + trimNum(m.total / m.days.size, 2) + ' 册）'
        })
        out += '\n借阅最高月份：' + bestMonth.key + '（' + bestMonth.total + ' 册）\n'
          + '单日峰值：' + dateStr(peakDay.day) + '（' + peakDay.count + ' 册）'
        return out
      }
    })

  add('library-circ-category', 'office', '分类借阅占比',
    '格式：每行 分类名称|借阅册次（分类名称不可重复；借阅册次为 1～100000000 的整数；至少 1 类、最多 500 类）；按借阅册次从多到少排列（并列按输入先后），计算占比、累计占比、前三名合计（不足三类按实际类数），并给出累计占比首次达到 80% 时的前若干类',
    '文学|420\n科技|260\n历史|150\n少儿|110\n艺术|60', {
      '处理': function (s) {
        const rows = pipeRows(s, '分类借阅占比', 2, 1, 500)
        const seen = new Map(), items = []
        let total = 0
        rows.forEach(function (row, idx) {
          const name = row.p[0]
          if (seen.has(name)) fail('第 ' + row.no + ' 行分类名称重复：' + name + '（首次出现在第 ' + seen.get(name) + ' 行）')
          seen.set(name, row.no)
          const count = parseIntIn(row.p[1], '第 ' + row.no + ' 行借阅册次', 1, 100000000)
          items.push({ name: name, count: count, idx: idx })
          total += count
        })
        items.sort(function (a, b) { return (b.count - a.count) || (a.idx - b.idx) })
        let out = '分类借阅占比（共 ' + items.length + ' 类，合计 ' + total + ' 册）', cum = 0
        items.forEach(function (it, i) {
          cum += it.count
          out += '\n' + (i + 1) + '. ' + it.name + '：' + it.count + ' 册（' + pctStr(it.count, total, 2) + '，累计 ' + pctStr(cum, total, 2) + '）'
        })
        const top = items.slice(0, 3)
        const topSum = top.reduce(function (acc, it) { return acc + it.count }, 0)
        out += '\n前三名合计：' + topSum + ' 册（' + pctStr(topSum, total, 2) + '）'
        cum = 0
        let k = 0
        for (let i = 0; i < items.length; i++) {
          cum += items[i].count
          if (cum * 5 >= total * 4) { k = i + 1; break }
        }
        out += '\n累计占比达到 80%：前 ' + k + ' 类（' + items.slice(0, k).map(function (it) { return it.name }).join('、') + '）'
        return out
      }
    })

  add('library-circ-reader-type', 'office', '读者类型人均借阅',
    '格式：每行 读者类型|借阅人次|借阅册数（读者类型不可重复；借阅人次 1～100000000、借阅册数 0～100000000，均为整数；至少 1 类、最多 200 类）；人均借阅册数＝借阅册数÷借阅人次，按人均从高到低排名（并列按输入先后），并给出册数占比、整体人均、人均最高与册数最多的类型',
    '本科生|1200|3600\n研究生|450|2250\n教师|120|960\n校外读者|80|160', {
      '处理': function (s) {
        const rows = pipeRows(s, '读者类型人均借阅', 3, 1, 200)
        const seen = new Map(), items = []
        let totalVisits = 0, totalVolumes = 0
        rows.forEach(function (row, idx) {
          const name = row.p[0]
          if (seen.has(name)) fail('第 ' + row.no + ' 行读者类型重复：' + name + '（首次出现在第 ' + seen.get(name) + ' 行）')
          seen.set(name, row.no)
          const visits = parseIntIn(row.p[1], '第 ' + row.no + ' 行借阅人次', 1, 100000000)
          const volumes = parseIntIn(row.p[2], '第 ' + row.no + ' 行借阅册数', 0, 100000000)
          items.push({ name: name, visits: visits, volumes: volumes, avg: volumes / visits, idx: idx })
          totalVisits += visits
          totalVolumes += volumes
        })
        const sorted = items.slice().sort(function (a, b) { return (b.avg - a.avg) || (a.idx - b.idx) })
        let maxVol = items[0]
        items.forEach(function (it) { if (it.volumes > maxVol.volumes) maxVol = it })
        let out = '读者类型人均借阅（共 ' + items.length + ' 类，借阅 ' + totalVisits + ' 人次、' + totalVolumes + ' 册）'
        sorted.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.name + '：' + it.volumes + ' 册 ÷ ' + it.visits + ' 人次 = ' + trimNum(it.avg, 2) + ' 册/人次（册数占比 ' + pctStr(it.volumes, totalVolumes, 2) + '）'
        })
        out += '\n整体人均：' + trimNum(totalVolumes / totalVisits, 2) + ' 册/人次（' + totalVolumes + ' ÷ ' + totalVisits + '）\n'
          + '人均最高：' + sorted[0].name + '（' + trimNum(sorted[0].avg, 2) + ' 册/人次）；册数最多：' + maxVol.name + '（' + maxVol.volumes + ' 册）'
        return out
      }
    })

  add('library-circ-turnover', 'office', '馆藏周转率分析',
    '格式：每行 分类|馆藏册数|年借阅册次（分类不可重复；馆藏册数 1～100000000、年借阅册次 0～100000000，均为整数；至少 1 类、最多 500 类）；周转率＝年借阅册次÷馆藏册数，按周转率从高到低排名（并列按输入先后），同时给出馆藏占比、借阅占比、整体周转率，并标记周转率低于 0.5 的类别',
    '文学|5000|12000\n科技|3000|4500\n历史|1000|600\n艺术|500|100', {
      '处理': function (s) {
        const rows = pipeRows(s, '馆藏周转率分析', 3, 1, 500)
        const seen = new Map(), items = []
        let totalCopies = 0, totalLoans = 0
        rows.forEach(function (row, idx) {
          const name = row.p[0]
          if (seen.has(name)) fail('第 ' + row.no + ' 行分类重复：' + name + '（首次出现在第 ' + seen.get(name) + ' 行）')
          seen.set(name, row.no)
          const copies = parseIntIn(row.p[1], '第 ' + row.no + ' 行馆藏册数', 1, 100000000)
          const loans = parseIntIn(row.p[2], '第 ' + row.no + ' 行年借阅册次', 0, 100000000)
          items.push({ name: name, copies: copies, loans: loans, rate: loans / copies, idx: idx })
          totalCopies += copies
          totalLoans += loans
        })
        const sorted = items.slice().sort(function (a, b) { return (b.rate - a.rate) || (a.idx - b.idx) })
        let low = items[0]
        items.forEach(function (it) { if (it.rate < low.rate) low = it })
        const lowList = items.filter(function (it) { return it.rate < 0.5 }).map(function (it) { return it.name })
        let out = '馆藏周转率分析（共 ' + items.length + ' 类；馆藏 ' + totalCopies + ' 册，年借阅 ' + totalLoans + ' 册次）\n'
          + '整体周转率：' + trimNum(totalLoans / totalCopies, 2) + ' 次/册·年'
        sorted.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.name + '：周转率 ' + trimNum(it.rate, 3) + '（借阅 ' + it.loans + ' ÷ 馆藏 ' + it.copies + '）；馆藏占比 '
            + pctStr(it.copies, totalCopies, 2) + '，借阅占比 ' + pctStr(it.loans, totalLoans, 2)
        })
        out += '\n周转率最高：' + sorted[0].name + '（' + trimNum(sorted[0].rate, 3) + '）；最低：' + low.name + '（' + trimNum(low.rate, 3) + '）\n'
          + '周转率低于 0.5' + (lowList.length ? '（' + lowList.length + ' 类）：' + lowList.join('、') : '：无')
        return out
      }
    })

  add('library-circ-overdue', 'office', '借阅逾期率分析',
    '格式：每行 分类|借阅册次|逾期册次（分类不可重复；借阅册次 1～100000000、逾期册次 0～借阅册次，均为整数；至少 1 类、最多 500 类）；逾期率＝逾期册次÷借阅册次，按逾期率从高到低排列（并列按输入先后），给出整体逾期率，并标记逾期率达到 10% 的类别',
    '文学|12000|900\n科技|4500|360\n历史|600|90\n艺术|100|5', {
      '处理': function (s) {
        const rows = pipeRows(s, '借阅逾期率分析', 3, 1, 500)
        const seen = new Map(), items = []
        let totalLoans = 0, totalOverdue = 0
        rows.forEach(function (row, idx) {
          const name = row.p[0]
          if (seen.has(name)) fail('第 ' + row.no + ' 行分类重复：' + name + '（首次出现在第 ' + seen.get(name) + ' 行）')
          seen.set(name, row.no)
          const loans = parseIntIn(row.p[1], '第 ' + row.no + ' 行借阅册次', 1, 100000000)
          const overdue = parseIntIn(row.p[2], '第 ' + row.no + ' 行逾期册次', 0, loans)
          items.push({ name: name, loans: loans, overdue: overdue, rate: overdue / loans, idx: idx })
          totalLoans += loans
          totalOverdue += overdue
        })
        const sorted = items.slice().sort(function (a, b) { return (b.rate - a.rate) || (a.idx - b.idx) })
        let low = items[0]
        items.forEach(function (it) { if (it.rate < low.rate) low = it })
        const flagged = items.filter(function (it) { return it.overdue * 10 >= it.loans }).map(function (it) { return it.name })
        let out = '借阅逾期率分析（共 ' + items.length + ' 类；借阅 ' + totalLoans + ' 册次，逾期 ' + totalOverdue + ' 册次）\n'
          + '整体逾期率：' + pctStr(totalOverdue, totalLoans, 2)
        sorted.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.name + '：逾期率 ' + pctStr(it.overdue, it.loans, 2) + '（' + it.overdue + '/' + it.loans + '）'
        })
        out += '\n逾期率最高：' + sorted[0].name + '（' + pctStr(sorted[0].overdue, sorted[0].loans, 2) + '）；最低：' + low.name + '（' + pctStr(low.overdue, low.loans, 2) + '）\n'
          + '逾期率达到 10%' + (flagged.length ? '（' + flagged.length + ' 类）：' + flagged.join('、') : '：无')
        return out
      }
    })

  add('library-circ-peak-slot', 'office', '借阅高峰时段分析',
    '格式：每行 时段名称|借阅册次（时段名称非空、不超过 30 个字符且不可重复；借阅册次为 1～100000000 的整数；至少 1 个、最多 24 个时段）；按借阅册次从多到少排列（并列按输入先后），计算占比与累计占比，给出高峰时段及累计占比首次达到 70% 的时段序号',
    '08:00-09:00|80\n09:00-10:00|160\n10:00-11:00|120\n14:00-15:00|150\n15:00-16:00|140\n19:00-20:00|90', {
      '处理': function (s) {
        const entries = lineEntries(s, '借阅高峰时段分析', 24)
        const seen = new Map(), items = []
        let total = 0
        entries.forEach(function (entry, idx) {
          const p = parsePipeEntry(entry, 2)
          const slot = p[0]
          if (slot.length > 30) fail('第 ' + entry.no + ' 行时段名称过长，最多 30 个字符，实际 ' + slot.length + ' 个字符')
          if (seen.has(slot)) fail('第 ' + entry.no + ' 行时段名称重复：' + slot + '（首次出现在第 ' + seen.get(slot) + ' 行）')
          seen.set(slot, entry.no)
          const count = parseIntIn(p[1], '第 ' + entry.no + ' 行借阅册次', 1, 100000000)
          items.push({ slot: slot, count: count, idx: idx })
          total += count
        })
        items.sort(function (a, b) { return (b.count - a.count) || (a.idx - b.idx) })
        let out = '借阅高峰时段分析（共 ' + items.length + ' 个时段，合计 ' + total + ' 册次）', cum = 0
        items.forEach(function (it, i) {
          cum += it.count
          out += '\n' + (i + 1) + '. ' + it.slot + '：' + it.count + ' 册次（' + pctStr(it.count, total, 2) + '，累计 ' + pctStr(cum, total, 2) + '）'
        })
        cum = 0
        let hit = null
        for (let i = 0; i < items.length; i++) {
          cum += items[i].count
          if (cum * 10 >= total * 7) { hit = { rank: i + 1, item: items[i], cum: cum }; break }
        }
        out += '\n高峰时段：' + items[0].slot + '（' + items[0].count + ' 册次，占 ' + pctStr(items[0].count, total, 2) + '）\n'
          + '累计占比达到 70%：第 ' + hit.rank + ' 个时段（' + hit.item.slot + '，累计 ' + pctStr(hit.cum, total, 2) + '）'
        return out
      }
    })

  add('library-circ-reader-tier', 'office', '读者活跃分层',
    '格式：每行 读者|年借阅册数（读者不可重复；借阅册数为 0～100000 的整数；至少 1 人、最多 5000 人）；按 20 册及以上为“高频”、5～19 册为“一般”、1～4 册为“低频”、0 册为“沉睡”分层，输出各层人数、读者占比、册数占比和同层按借阅册数从高到低排列的名单（并列按输入先后）',
    '张敏|28\n李雷|12\n王芳|5\n赵磊|3\n孙悦|0\n周宁|20\n吴迪|8', {
      '处理': function (s) {
        const rows = pipeRows(s, '读者活跃分层', 2, 1, 5000)
        const seen = new Map(), items = []
        let totalVolumes = 0
        rows.forEach(function (row, idx) {
          const name = row.p[0]
          if (seen.has(name)) fail('第 ' + row.no + ' 行读者重复：' + name + '（首次出现在第 ' + seen.get(name) + ' 行）')
          seen.set(name, row.no)
          const volumes = parseIntIn(row.p[1], '第 ' + row.no + ' 行年借阅册数', 0, 100000)
          items.push({ name: name, volumes: volumes, idx: idx })
          totalVolumes += volumes
        })
        const tiers = [
          { name: '高频', rule: '≥20 册', test: function (v) { return v >= 20 } },
          { name: '一般', rule: '5～19 册', test: function (v) { return v >= 5 && v <= 19 } },
          { name: '低频', rule: '1～4 册', test: function (v) { return v >= 1 && v <= 4 } },
          { name: '沉睡', rule: '0 册', test: function (v) { return v === 0 } }
        ]
        let out = '读者活跃分层（共 ' + items.length + ' 人，年借阅合计 ' + totalVolumes + ' 册）'
        tiers.forEach(function (tier) {
          const list = items.filter(function (it) { return tier.test(it.volumes) }).sort(function (a, b) { return (b.volumes - a.volumes) || (a.idx - b.idx) })
          const volumeSum = list.reduce(function (acc, it) { return acc + it.volumes }, 0)
          out += '\n' + tier.name + '（' + tier.rule + '）：' + list.length + ' 人（' + pctStr(list.length, items.length, 2) + '），借阅 ' + volumeSum + ' 册（' + pctStr(volumeSum, totalVolumes, 2) + '）'
          out += '\n  ' + (list.length ? list.map(function (it) { return it.name + '：' + it.volumes + ' 册' }).join('；') : '无')
        })
        return out
      }
    })

  add('library-circ-zero-loan', 'office', '零借阅图书排查',
    '格式：每行 书名|馆藏册数|过去一年借阅册次（书名不可重复；馆藏册数 1～100000000、借阅册次 0～100000000，均为整数；至少 1 种、最多 2000 种）；借阅册次为 0 的图书列为“零借阅”，按馆藏册数从多到少列出（并列按输入先后），统计零借阅品种占比与馆藏占比，并列出借阅 1～2 次的低借阅图书（按输入先后）',
    '三体|12|48\n小王子|6|2\n人类简史|5|0\n活着|4|0\n围城|8|1\n百年孤独|3|0', {
      '处理': function (s) {
        const rows = pipeRows(s, '零借阅图书排查', 3, 1, 2000)
        const seen = new Map(), items = []
        let totalCopies = 0, totalLoans = 0
        rows.forEach(function (row, idx) {
          const title = row.p[0]
          if (seen.has(title)) fail('第 ' + row.no + ' 行书名重复：' + title + '（首次出现在第 ' + seen.get(title) + ' 行）')
          seen.set(title, row.no)
          const copies = parseIntIn(row.p[1], '第 ' + row.no + ' 行馆藏册数', 1, 100000000)
          const loans = parseIntIn(row.p[2], '第 ' + row.no + ' 行借阅册次', 0, 100000000)
          items.push({ title: title, copies: copies, loans: loans, idx: idx })
          totalCopies += copies
          totalLoans += loans
        })
        const zeros = items.filter(function (it) { return it.loans === 0 }).sort(function (a, b) { return (b.copies - a.copies) || (a.idx - b.idx) })
        const zeroCopies = zeros.reduce(function (acc, it) { return acc + it.copies }, 0)
        const lows = items.filter(function (it) { return it.loans >= 1 && it.loans <= 2 })
        let out = '零借阅图书排查（共 ' + items.length + ' 种，馆藏合计 ' + totalCopies + ' 册，年借阅合计 ' + totalLoans + ' 册次）\n'
          + '零借阅：' + zeros.length + ' 种（占品种 ' + pctStr(zeros.length, items.length, 2) + '），涉及馆藏 ' + zeroCopies + ' 册（占馆藏 ' + pctStr(zeroCopies, totalCopies, 2) + '）\n'
          + '零借阅清单（按馆藏册数从多到少）：'
        if (!zeros.length) out += '\n- 无'
        zeros.forEach(function (it) { out += '\n- ' + it.title + '：馆藏 ' + it.copies + ' 册，年借阅 0 册次' })
        out += '\n低借阅（1～2 次）：' + lows.length + ' 种'
        if (!lows.length) out += '\n- 无'
        lows.forEach(function (it) { out += '\n- ' + it.title + '：借阅 ' + it.loans + ' 次，馆藏 ' + it.copies + ' 册' })
        return out
      }
    })

  /* ================= 五、书架索书号与清单处理（7） ================= */

  const CLASS_NAMES = {
    A: '马克思主义、列宁主义、毛泽东思想、邓小平理论',
    B: '哲学、宗教',
    C: '社会科学总论',
    D: '政治、法律',
    E: '军事',
    F: '经济',
    G: '文化、科学、教育、体育',
    H: '语言、文字',
    I: '文学',
    J: '艺术',
    K: '历史、地理',
    N: '自然科学总论',
    O: '数理科学和化学',
    P: '天文学、地球科学',
    Q: '生物科学',
    R: '医药、卫生',
    S: '农业科学',
    T: '工业技术',
    U: '交通运输',
    V: '航空、航天',
    X: '环境科学、安全科学',
    Z: '综合性图书'
  }
  const CLASS_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'X', 'Z']
  const CALLNO_HELP = '应为“分类字母+分类数字[.小数][=版本]/种次号[:卷次]”，例如 I247.57/1234:2 或 TP312.8=2/56'
  const CALLNO_RE = /^((?:T[A-Z]?|[A-KN-SU-VXZ]))(\d{1,12}(?:\.\d{1,12})?)(?:=([0-9A-Z]{1,12}))?\/([0-9A-Z]{1,12})(?::(\d{1,6}))?$/

  function toHalfWidth(text) {
    let out = ''
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code === 0x3000) out += ' '
      else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0)
      else out += text[i]
    }
    return out
  }

  function stripLeadingZeros(digits) {
    return digits.replace(/^0+(?=\d)/, '')
  }

  function parseCallNo(raw, label) {
    label = label || '索书号'
    if (typeof raw !== 'string') fail(label + '必须是文本')
    const original = raw.trim()
    if (!original) fail(label + '不能为空')
    const text = toHalfWidth(original).toUpperCase().replace(/\s+/g, '')
    if (text.length > 64) fail(label + '过长，最多 64 个字符')
    const letters = /^([A-Z]+)/.exec(text)
    if (letters && !/^(?:T[A-Z]?|[A-KN-SU-VXZ])$/.test(letters[1])) {
      fail(label + '分类字母“' + letters[1] + '”不在支持的中图法大类内（仅支持 A～K、N～S、U～V、X、Z 及 T 类双字母）')
    }
    const m = CALLNO_RE.exec(text)
    if (!m) fail(label + '格式无效：' + original + '；' + CALLNO_HELP)
    const prefix = m[1]
    const dot = m[2].indexOf('.')
    const intRaw = dot >= 0 ? m[2].slice(0, dot) : m[2]
    const fracRaw = dot >= 0 ? m[2].slice(dot + 1) : ''
    const intNorm = stripLeadingZeros(intRaw)
    const fracNorm = fracRaw.replace(/0+$/, '')
    const cls = prefix + intNorm + (fracNorm ? '.' + fracNorm : '')
    let version = m[3] || null
    if (version && /^\d+$/.test(version)) version = stripLeadingZeros(version)
    let bookNo = m[4]
    if (/^\d+$/.test(bookNo)) {
      bookNo = stripLeadingZeros(bookNo)
      if (Number(bookNo) === 0) fail(label + '的种次号/著者号不能为 0：' + original)
    }
    let volume = null
    if (m[5] !== undefined) {
      const vol = Number(m[5])
      if (!Number.isSafeInteger(vol) || vol <= 0) fail(label + '的卷次必须为大于 0 的整数：' + original)
      volume = vol
    }
    const canonical = cls + (version ? '=' + version : '') + '/' + bookNo + (volume !== null ? ':' + volume : '')
    return {
      canonical: canonical,
      prefix: prefix,
      main: prefix.charAt(0),
      className: CLASS_NAMES[prefix.charAt(0)],
      cls: cls,
      clsInt: Number(intNorm),
      clsFrac: fracNorm,
      version: version,
      bookNo: bookNo,
      volume: volume
    }
  }

  function compareToken(a, b) {
    const an = /^\d+$/.test(a), bn = /^\d+$/.test(b)
    if (an && bn) {
      const x = Number(a), y = Number(b)
      return x < y ? -1 : (x > y ? 1 : 0)
    }
    if (an !== bn) return an ? -1 : 1
    return a < b ? -1 : (a > b ? 1 : 0)
  }

  function compareCallNo(a, b) {
    if (a.prefix !== b.prefix) return a.prefix < b.prefix ? -1 : 1
    if (a.clsInt !== b.clsInt) return a.clsInt < b.clsInt ? -1 : 1
    const len = Math.max(a.clsFrac.length, b.clsFrac.length)
    const fa = a.clsFrac.padEnd(len, '0'), fb = b.clsFrac.padEnd(len, '0')
    if (fa !== fb) return fa < fb ? -1 : 1
    if (a.version === null && b.version !== null) return -1
    if (a.version !== null && b.version === null) return 1
    if (a.version !== null) {
      const dv = compareToken(a.version, b.version)
      if (dv) return dv
    }
    const dn = compareToken(a.bookNo, b.bookNo)
    if (dn) return dn
    if (a.volume === null && b.volume !== null) return -1
    if (a.volume !== null && b.volume === null) return 1
    if (a.volume !== null && a.volume !== b.volume) return a.volume < b.volume ? -1 : 1
    return 0
  }

  function formatCallParts(c) {
    return '分类号 ' + c.cls + '（大类 ' + c.main + '：' + c.className + '），版本号：' + (c.version === null ? '无' : c.version)
      + '，种次号/著者号：' + c.bookNo + '，卷次：' + (c.volume === null ? '无' : String(c.volume))
  }

  add('library-callno-parse', 'office', '索书号解析',
    '格式：每行一个索书号（至少 1 个、最多 500 个），形如“分类字母+分类数字[.小数][=版本]/种次号[:卷次]”，如 I247.57/1234:2、TP312.8=2/56；仅支持中图法大类 A～K、N～S、U～V、X、Z 及 T 类双字母（如 TP、TU），不接受 L、M、W、Y 等字母；允许大小写、全角字符和空格，单行最多 64 个字符，解析分类号、大类、版本号、种次号/著者号与卷次并规范化',
    'I247.57/1234:2\nTP312.8=2/56', {
      '处理': function (s) {
        const entries = lineEntries(s, '索书号解析', 500)
        let out = '共解析 ' + entries.length + ' 个索书号'
        entries.forEach(function (entry, i) {
          const c = parseCallNo(entry.text, '第 ' + entry.no + ' 行索书号')
          out += '\n' + (i + 1) + '. ' + c.canonical + '：' + formatCallParts(c)
        })
        return out
      }
    })

  add('library-callno-normalize', 'office', '索书号规范化',
    '格式：每行一个索书号（至少 1 行、最多 1000 行，单行最多 64 个字符）；转为半角、大写分类字母并去除全部空白，规范“=版本”“/种次号”“:卷次”写法，去掉分类号整数部分及纯数字版本号、种次号、卷次的前导零，并去掉分类号小数末尾的零；按规范化结果去重并保留首次出现顺序；分类字母限制与“索书号解析”相同，不支持馆藏地前缀或条形码',
    'ｉ２４７．５０ ／ ００１２３ ： ０２\ntp312.8 ＝ 2 ／ 56\nI247.5/123:2', {
      '处理': function (s) {
        const entries = lineEntries(s, '索书号规范化', 1000)
        const seen = new Set(), result = []
        let duplicates = 0
        entries.forEach(function (entry) {
          const c = parseCallNo(entry.text, '第 ' + entry.no + ' 行索书号')
          if (seen.has(c.canonical)) duplicates++
          else { seen.add(c.canonical); result.push(c.canonical) }
        })
        return '共 ' + entries.length + ' 行，规范化成功 ' + entries.length + ' 行，去重后 ' + result.length + ' 个索书号\n'
          + result.join('\n') + '\n去重移除：' + duplicates + ' 行'
      }
    })

  add('library-callno-sort', 'office', '索书号排序',
    '格式：每行 索书号|书名（书名非空；索书号规则同“索书号解析”；至少 1 条、最多 2000 条，索书号可重复表示不同副本）；升序规则：分类字母→分类数字（数值，含小数）→版本号（无版本在前，纯数字按数值且排在字母版本前）→种次号（纯数字按数值且排在字母数字混合号前，混合号按大写字符顺序）→卷次（无卷次在前，按数值）；同键保持输入先后',
    'I247.57/1234:2|三体（下）\nTP312.8=2/56|Java 编程\nI247.5/1234|活着\nTP312/56|C 语言\nI247.57/1234|三体（上）\nI247.57/1234:10|三体（卷十）', {
      '处理': function (s) {
        const rows = pipeRows(s, '索书号排序', 2, 1, 2000)
        const items = rows.map(function (row, idx) {
          return { c: parseCallNo(row.p[0], '第 ' + row.no + ' 行索书号'), title: row.p[1], idx: idx }
        })
        items.sort(function (a, b) { return compareCallNo(a.c, b.c) || (a.idx - b.idx) })
        let out = '共排序 ' + items.length + ' 条图书记录'
        items.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.c.canonical + ' | ' + it.title
        })
        return out
      }
    })

  add('library-shelf-misplace', 'office', '错架检测',
    '格式：每行 索书号|书名（按书架从左到右的现有顺序录入；书名非空；索书号规则同“索书号解析”；至少 2 条、最多 2000 条，索书号可重复）；采用与“索书号排序”相同的升序规则，当前项严格小于前一项时判为相邻逆序，输出全部错架位置及按正确顺序排列的完整清单，相同索书号不算错架',
    'I247.5/1234|活着\nI247.57/1234|三体（上）\nTP312/56|C 语言\nI247.57/1234:2|三体（下）\nI247.57/1234:10|三体（卷十）', {
      '处理': function (s) {
        const rows = pipeRows(s, '错架检测', 2, 2, 2000)
        const items = rows.map(function (row, idx) {
          return { c: parseCallNo(row.p[0], '第 ' + row.no + ' 行索书号'), title: row.p[1], idx: idx }
        })
        const bad = []
        for (let i = 1; i < items.length; i++) {
          if (compareCallNo(items[i - 1].c, items[i].c) > 0) bad.push(i)
        }
        let out = '错架检测（共 ' + items.length + ' 条，' + (bad.length ? '发现 ' + bad.length + ' 处相邻逆序' : '未发现相邻逆序') + '）'
        bad.forEach(function (i) {
          const cur = items[i], prev = items[i - 1]
          out += '\n- 第 ' + (i + 1) + ' 项《' + cur.title + '》（' + cur.c.canonical + '）小于前一项第 ' + i + ' 项《' + prev.title + '》（' + prev.c.canonical + '）'
        })
        const sorted = items.slice().sort(function (a, b) { return compareCallNo(a.c, b.c) || (a.idx - b.idx) })
        out += '\n正确排序清单：'
        sorted.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.c.canonical + ' | ' + it.title
        })
        return out
      }
    })

  add('library-shelf-list-merge', 'office', '书架清单去重合并',
    '格式：每行 书名|作者|索书号|册数（书名、作者非空；索书号规则同“索书号解析”；册数为 1～100000 的整数；至少 1 行、最多 2000 行）；按“规范化索书号＋书名”合并重复记录并累加册数，同一键下作者不一致则报错；输出按索书号升序排列的合并清单、品种数与总册数',
    '三体（上）|刘慈欣|I247.57/1234|2\n活着|余华|I247.5/1234|3\n三体（上）|刘慈欣|i247.57/1234|4\nC 语言|谭浩强|TP312/56|2', {
      '处理': function (s) {
        const rows = pipeRows(s, '书架清单去重合并', 4, 1, 2000)
        const map = new Map()
        let mergedRows = 0
        rows.forEach(function (row, idx) {
          const title = row.p[0], author = row.p[1]
          const c = parseCallNo(row.p[2], '第 ' + row.no + ' 行索书号')
          const copies = parseIntIn(row.p[3], '第 ' + row.no + ' 行册数', 1, 100000)
          const key = JSON.stringify([c.canonical, title])
          if (map.has(key)) {
            const old = map.get(key)
            if (old.author !== author) {
              fail('第 ' + row.no + ' 行与第 ' + old.no + ' 行索书号、书名相同但作者不一致：' + old.author + ' / ' + author)
            }
            old.copies += copies
            mergedRows++
          } else {
            map.set(key, { c: c, title: title, author: author, copies: copies, idx: idx, no: row.no })
          }
        })
        const list = Array.from(map.values()).sort(function (a, b) { return compareCallNo(a.c, b.c) || (a.idx - b.idx) })
        const totalCopies = list.reduce(function (acc, it) { return acc + it.copies }, 0)
        let out = '书架清单合并完成：输入 ' + rows.length + ' 行，合并为 ' + list.length + ' 种，总册数 ' + totalCopies + ' 册，合并重复记录 ' + mergedRows + ' 行'
        list.forEach(function (it, i) {
          out += '\n' + (i + 1) + '. ' + it.c.canonical + ' | ' + it.title + ' | ' + it.author + ' | ' + it.copies + ' 册'
        })
        return out
      }
    })

  add('library-shelf-length', 'office', '排架长度测算',
    '格式：首行“每层宽度|层数”（单位 mm；宽度 1～100000 的整数，层数 1～100 的整数），其后每行“书名|册数|单册厚度(mm)”（册数 1～100000 的整数，厚度 0.1～1000 mm 可带小数；至少 1 条、最多 2000 条图书记录，书名可重复并按行分别计算）；同一书名集中排架、不同书名不混排同一层、单册不跨层，每行所需层数＝向上取整(册数×厚度÷每层宽度)，汇总层数、层内空隙与剩余或缺少容量',
    '900|5\n三体|6|45\n小王子|4|30\n人类简史|5|60', {
      '处理': function (s) {
        const entries = lineEntries(s, '排架长度测算', 2001)
        const head = parsePipeEntry(entries[0], 2)
        const width = parseIntIn(head[0], '每层宽度', 1, 100000)
        const layers = parseIntIn(head[1], '层数', 1, 100)
        const rowEntries = entries.slice(1)
        if (!rowEntries.length) fail('至少需要 1 行图书记录（书名|册数|单册厚度）')
        if (rowEntries.length > 2000) fail('图书记录最多 2000 行，实际 ' + rowEntries.length + ' 行')
        const items = []
        let totalCopies = 0, totalThickness = 0, requiredLayers = 0
        rowEntries.forEach(function (entry, idx) {
          const p = parsePipeEntry(entry, 3)
          const copies = parseIntIn(p[1], '第 ' + entry.no + ' 行册数', 1, 100000)
          const thickness = parseNumIn(p[2], '第 ' + entry.no + ' 行单册厚度', 0.1, 1000)
          const rowMM = copies * thickness
          const rawLayers = rowMM / width
          const nearLayers = Math.round(rawLayers)
          const rowLayers = nearLayers >= 1 && Math.abs(rawLayers - nearLayers) <= Number.EPSILON * 32 * Math.max(1, rawLayers)
            ? nearLayers
            : Math.ceil(rawLayers)
          totalCopies += copies
          totalThickness += rowMM
          requiredLayers += rowLayers
          items.push({ title: p[0], copies: copies, thickness: thickness, mm: rowMM, layers: rowLayers, idx: idx })
        })
        const totalCapacity = width * layers
        const usedCapacity = requiredLayers * width
        const gap = usedCapacity - totalThickness
        let out = '排架长度测算（每层宽 ' + width + ' mm，共 ' + layers + ' 层，总容量 ' + totalCapacity + ' mm）\n'
          + '图书合计：' + totalCopies + ' 册（' + rowEntries.length + ' 条记录），并排总厚度 ' + trimNum(totalThickness, 2) + ' mm\n'
        if (requiredLayers <= layers) {
          out += '所需层数：' + requiredLayers + ' 层（可排下，空余 ' + (layers - requiredLayers) + ' 层）\n'
            + '层内空隙：' + trimNum(gap, 2) + ' mm；含空层的总剩余空间：' + trimNum(totalCapacity - totalThickness, 2) + ' mm'
        } else {
          const extra = requiredLayers - layers
          out += '所需层数：' + requiredLayers + ' 层（放不下，超出 ' + extra + ' 层）\n'
            + '层内空隙：' + trimNum(gap, 2) + ' mm；需增加容量：' + trimNum(extra * width, 2) + ' mm（增加 ' + extra + ' 层）'
        }
        items.forEach(function (it) {
          const rowGap = it.layers * width - it.mm
          out += '\n- ' + it.title + '：' + it.copies + ' 册 × ' + trimNum(it.thickness, 2) + ' mm = ' + trimNum(it.mm, 2) + ' mm，需 ' + it.layers + ' 层（层内余 ' + trimNum(rowGap, 2) + ' mm）'
        })
        return out
      }
    })

  add('library-shelf-class-stats', 'office', '馆藏排架分类统计',
    '格式：每行 索书号|书名（书名非空但不参与统计；索书号规则同“索书号解析”；至少 1 条、最多 2000 条，允许重复）；按中图法大类归并，统计各大类条目数、占比及该类最小与最大索书号（按排架升序），按条目数从多到少列出（并列按大类字母顺序），并列出未覆盖的大类',
    'I247.5/1234|活着\nI247.57/1234|三体（上）\nI247.57/1234:2|三体（下）\nTP312/56|C 语言\nK825.6=76/12|苏轼传', {
      '处理': function (s) {
        const rows = pipeRows(s, '馆藏排架分类统计', 2, 1, 2000)
        const groups = new Map(), items = []
        rows.forEach(function (row, idx) {
          const c = parseCallNo(row.p[0], '第 ' + row.no + ' 行索书号')
          items.push({ c: c, idx: idx })
          if (!groups.has(c.main)) groups.set(c.main, [])
          groups.get(c.main).push(c)
        })
        const list = Array.from(groups.entries()).map(function (entry) {
          const arr = entry[1]
          let min = arr[0], max = arr[0]
          arr.forEach(function (c) {
            if (compareCallNo(c, min) < 0) min = c
            if (compareCallNo(c, max) > 0) max = c
          })
          return { main: entry[0], count: arr.length, min: min, max: max }
        })
        list.sort(function (a, b) { return (b.count - a.count) || (CLASS_ORDER.indexOf(a.main) - CLASS_ORDER.indexOf(b.main)) })
        const covered = new Set(list.map(function (g) { return g.main }))
        const uncovered = CLASS_ORDER.filter(function (c) { return !covered.has(c) })
        let out = '馆藏排架分类统计（共 ' + items.length + ' 条记录，覆盖 ' + list.length + ' 个大类）'
        list.forEach(function (g, i) {
          out += '\n' + (i + 1) + '. ' + g.main + ' ' + CLASS_NAMES[g.main] + '：' + g.count + ' 条（' + pctStr(g.count, items.length, 2) + '），索书号范围 '
            + g.min.canonical + ' ～ ' + g.max.canonical
        })
        out += '\n未覆盖大类' + (uncovered.length ? '（' + uncovered.length + ' 个）：' + uncovered.join('、') : '：无')
        return out
      }
    })

  /* ================= Node 自测 ================= */

  function selfTest() {
    const errors = []
    let passed = 0
    const byId = new Map(), names = new Set()
    if (local.length !== 40) errors.push('应注册 40 个工具，实际 ' + local.length + ' 个')
    local.forEach(function (t) {
      if (!/^library-[a-z0-9-]+$/.test(t.id)) errors.push('工具 id 不符合 library-xxx 规范：' + t.id)
      if (byId.has(t.id)) errors.push('工具 id 重复：' + t.id)
      byId.set(t.id, t)
      if (t.cat !== 'office') errors.push(t.id + ' 分类应为 office，实际为 ' + t.cat)
      if (!t.name || !t.name.trim()) errors.push(t.id + ' 缺少中文名')
      if (names.has(t.name)) errors.push('中文名重复：' + t.name)
      names.add(t.name)
      if (!t.desc || t.desc.indexOf('格式：') !== 0 || t.desc.length < 40) errors.push(t.id + ' 说明缺少“格式：”或过短')
      if (!/(?:最多|仅支持|单条)/.test(t.desc || '')) errors.push(t.id + ' 说明未写明数量或范围限制')
      if (typeof t.sample !== 'string' || !t.sample.trim()) errors.push(t.id + ' 示例字符串为空')
      const keys = Object.keys(t.actions || {})
      if (keys.length !== 1 || keys[0] !== '处理' || typeof t.actions['处理'] !== 'function') {
        errors.push(t.id + ' 动作必须且只能有一个“处理”函数')
        return
      }
      let out
      try { out = t.actions['处理'](t.sample) } catch (e) { errors.push('示例执行报错 ' + t.id + '：' + (e && e.message)); return }
      if (typeof out !== 'string' || !out.trim()) errors.push('示例返回空或非字符串：' + t.id)
      else if (/(?:NaN|Infinity|undefined)/.test(out)) errors.push('示例输出含 NaN/Infinity/undefined：' + t.id)
      else passed++
    })

    function check(id, input, expected, label) {
      const t = byId.get(id)
      if (!t) { errors.push('未注册工具：' + id); return }
      let out
      try { out = t.actions['处理'](input) } catch (e) { errors.push('意外抛错 ' + id + (label ? '（' + label + '）' : '') + '：' + (e && e.message)); return }
      let good
      if (typeof expected === 'function') good = !!expected(out)
      else if (expected instanceof RegExp) good = expected.test(out)
      else good = out === expected
      if (!good) { errors.push('输出不符 ' + id + (label ? '（' + label + '）' : '') + '：期望 ' + String(expected) + '，实际 ' + JSON.stringify(out)); return }
      if (typeof out !== 'string' || !out.trim() || /(?:NaN|Infinity|undefined)/.test(out)) { errors.push('输出无效 ' + id + (label ? '（' + label + '）' : '')); return }
      passed++
    }
    function throws(id, input, re, label) {
      const t = byId.get(id)
      if (!t) { errors.push('未注册工具：' + id); return }
      try {
        const out = t.actions['处理'](input)
        errors.push('应当报错但通过 ' + id + (label ? '（' + label + '）' : '') + '：' + JSON.stringify(out))
      } catch (e) {
        if (e instanceof Error && /[\u3400-\u9fff]/.test(e.message) && (!re || re.test(e.message))) passed++
        else errors.push('错误信息不符（须为中文）' + id + (label ? '（' + label + '）' : '') + '：' + (e && e.message))
      }
    }
    const inc = function (s) {
      return function (out) {
        return Array.isArray(s) ? s.every(function (x) { return x instanceof RegExp ? x.test(out) : out.indexOf(x) >= 0 }) : out.indexOf(s) >= 0
      }
    }

    /* 1. 单书阅读进度 */
    check('library-reading-progress', byId.get('library-reading-progress').sample, inc(['阅读进度：40%（128/320 页）', '进度条：[████░░░░░░]', '剩余页数：192 页']), '示例')
    check('library-reading-progress', '0|320', inc(['阅读进度：0%（0/320 页）', '进度条：[░░░░░░░░░░]', '剩余页数：320 页']), '零进度')
    check('library-reading-progress', '320|320', inc(['阅读进度：100%（320/320 页，已读完）', '进度条：[██████████]', '剩余页数：0 页']), '读完边界')
    check('library-reading-progress', '1|1000', inc(['阅读进度：0.1%（1/1000 页）', '进度条：[░░░░░░░░░░]']), '不足一格')
    throws('library-reading-progress', '321|320', /当前页不能大于总页数/)
    throws('library-reading-progress', '10|0', /总页数不能小于 1/)
    throws('library-reading-progress', '1.5|10', /当前页必须是整数/)
    throws('library-reading-progress', '-1|10', /当前页不能小于 0/)
    throws('library-reading-progress', '1|2\n3|4', /最多 1 行/)
    throws('library-reading-progress', '1', /需要 2 个字段/)
    throws('library-reading-progress', '', /不能为空/)

    /* 2. 多书阅读进度总览 */
    check('library-reading-overview', byId.get('library-reading-overview').sample, inc(['多书阅读进度总览（共 3 本）', '整体完成率：38.28%（已读 330/862 页）', '已读完：1 本；在读：1 本；未开始：1 本', '- 三体：69.54%（210/302 页，在读）[██████░░░░]', '- 小王子：100%（120/120 页，已读完）[██████████]', '- 人类简史：0%（0/440 页，未开始）[░░░░░░░░░░]', '领跑：小王子（100%）；待追赶：人类简史（0%）']), '示例')
    check('library-reading-overview', 'A|10|10\nB|5|5', inc(['整体完成率：100%（已读 15/15 页）', '已读完：2 本；在读：0 本；未开始：0 本']), '全部读完')
    check('library-reading-overview', 'A|0|10\nB|0|20', inc(['整体完成率：0%（已读 0/30 页）', '已读完：0 本；在读：0 本；未开始：2 本', '领跑：A（0%）；待追赶：A（0%）']), '全部未开始')
    throws('library-reading-overview', 'A|1|2\nA|1|2', /书名重复/)
    throws('library-reading-overview', 'A|3|2', /当前页不能大于总页数/)
    throws('library-reading-overview', 'A|0|0', /总页数不能小于 1/)
    throws('library-reading-overview', 'A|x|2', /当前页必须是有效数字/)
    throws('library-reading-overview', 'A|0|x', /总页数必须是有效数字/)
    throws('library-reading-overview', 'A|1', /需要 3 个字段/)
    throws('library-reading-overview', '  ', /不能为空/)

    /* 3. 阅读速度换算 */
    check('library-reading-speed', byId.get('library-reading-speed').sample, inc(['阅读速度：36 页/小时', '每页用时：1.67 分钟', '读完 300 页预计：8.33 小时（500 分钟）']), '示例')
    check('library-reading-speed', '1|0.1', inc(['阅读速度：600 页/小时', '每页用时：0.1 分钟', '读完 300 页预计：0.5 小时（30 分钟）']), '极快与小数用时')
    check('library-reading-speed', '100|60', inc(['阅读速度：100 页/小时', '每页用时：0.6 分钟', '读完 300 页预计：3 小时（180 分钟）']), '整小时')
    throws('library-reading-speed', '0|60', /已读页数不能小于 1/)
    throws('library-reading-speed', '10|0', /用时分钟不能小于 0.1/)
    throws('library-reading-speed', '10|0.05', /用时分钟不能小于 0.1/)
    throws('library-reading-speed', '1.5|10', /已读页数必须是整数/)
    throws('library-reading-speed', '-1|10', /已读页数不能小于 1/)
    throws('library-reading-speed', '10|20|30', /需要 2 个字段/)
    throws('library-reading-speed', '', /不能为空/)

    /* 4. 剩余阅读时长估算 */
    check('library-reading-remaining', byId.get('library-reading-remaining').sample, inc(['剩余字数：117000 字', '预计阅读时长：334.29 分钟（约 5.57 小时）', '按每日 40 分钟：约 9 天读完（计划总时长 360 分钟）']), '示例')
    check('library-reading-remaining', '0|300|300|30', inc(['剩余字数：0 字', '预计阅读时长：0 分钟（已无剩余页数）', '已读完，无需安排每日阅读天数']), '零剩余')
    check('library-reading-remaining', '10|100|250|0', inc(['剩余字数：1000 字', '预计阅读时长：4 分钟（约 0.07 小时）', '按每日阅读 0 分钟：未设置每日阅读时长，不估算所需天数']), '未设置每日时长')
    check('library-reading-remaining', '10|100|250|30', inc(['剩余字数：1000 字', '预计阅读时长：4 分钟（约 0.07 小时）', '按每日 30 分钟：约 1 天读完（计划总时长 30 分钟）']), '向上取整一天')
    throws('library-reading-remaining', '1|1|1|1441', /每日阅读分钟不能大于 1440/)
    throws('library-reading-remaining', '1|1|0|30', /阅读速度不能小于 1/)
    throws('library-reading-remaining', '1|0|100|30', /每页字数不能小于 1/)
    throws('library-reading-remaining', '1.5|100|100|30', /剩余页数必须是整数/)
    throws('library-reading-remaining', '1|100|100|30|1', /需要 4 个字段/)
    throws('library-reading-remaining', '', /不能为空/)

    /* 5. 阅读目标可行性 */
    check('library-reading-deadline', byId.get('library-reading-deadline').sample, inc(['目标周期：2026-04-01 至 2026-04-30，共 30 天（含首尾）', '剩余页数：220 页；按期所需速度：7.33 页/天', '判断：可以按期完成，富余 80 页', '预计读完日期：2026-04-22（第 22 天，提前 8 天）']), '示例')
    check('library-reading-deadline', '10|5|2026-03-10|2026-03-10|5', inc(['共 1 天（含首尾）', '剩余页数：5 页；按期所需速度：5 页/天', '判断：可以按期完成，富余 0 页', '预计读完日期：2026-03-10（第 1 天，正好按期）']), '当天正好完成')
    check('library-reading-deadline', '10|5|2026-03-10|2026-03-10|3', inc(['判断：无法按期完成，缺口 2 页', '预计读完日期：2026-03-11（超出截止日期 1 天）']), '当天未完成')
    check('library-reading-deadline', '100|100|2026-04-01|2026-03-10|0', inc(['剩余页数：0 页；按期所需速度：0 页/天', '当前状态：已读完，无需再安排页数', '预计读完日期：2026-03-10（今天）']), '已读完')
    check('library-reading-deadline', '100|0|2026-04-01|2026-03-10|0', inc(['按每日 0 页：无法推进阅读', '判断：无法按期完成', '预计读完日期：无法估算']), '每日页数为零')
    check('library-reading-deadline', '100|0|2100-12-31|2100-12-31|1', inc(['判断：无法按期完成，缺口 99 页', '晚于 2100-12-31（超出日期支持范围；至少超出截止日期 1 天）']), '预计日期超出上限')
    throws('library-reading-deadline', '100|0|2026-03-01|2026-03-10|5', /当前日期不能晚于截止日期/)
    throws('library-reading-deadline', '0|0|2026-03-01|2026-03-10|5', /总页数不能小于 1/)
    throws('library-reading-deadline', '100|110|2026-03-01|2026-03-10|5', /已读页数不能大于总页数/)
    throws('library-reading-deadline', '100|0|2026-02-30|2026-03-10|5', /不存在/)
    throws('library-reading-deadline', '100|0|2026-03-01|2026-03-10|10001', /每日阅读页数不能大于 10000/)
    throws('library-reading-deadline', '100|0|2026-03-01|2026-03-10', /需要 5 个字段/)
    throws('library-reading-deadline', '', /不能为空/)

    /* 6. 阅读目标拆解 */
    check('library-reading-daily-plan', byId.get('library-reading-daily-plan').sample, inc(['计划周期：20 天（阅读 16 天，休息 4 天）', '每日页数：20 页 × 16 天', '单日最多：20 页；单日最少：20 页；每日上限：25 页（拆解可行）', '校验结果：总页数 320 页，拆解合计 320 页，可行']), '示例')
    check('library-reading-daily-plan', '322|16|0|21', inc(['每日页数：21 页 × 2 天 + 20 页 × 14 天（先多后少）', '单日最多：21 页；单日最少：20 页']), '有余数')
    check('library-reading-daily-plan', '2|5|0|0', inc(['每日页数：1 页 × 2 天 + 0 页 × 3 天（先读 1 页，其余阅读日可复习）', '单日最多：1 页；单日最少：0 页；每日上限：不限']), '页数少于阅读日且不限上限')
    throws('library-reading-daily-plan', '320|16|0|19', /超过每日上限 19 页/)
    throws('library-reading-daily-plan', '10|3650|1|10', /之和不能大于 3650 天/)
    throws('library-reading-daily-plan', '10|0|0|10', /阅读天数不能小于 1/)
    throws('library-reading-daily-plan', '10|1|0|10001', /每日上限页数不能大于 10000/)
    throws('library-reading-daily-plan', '10|1|0|1.5', /每日上限页数必须是整数/)
    throws('library-reading-daily-plan', '10|1|0', /需要 4 个字段/)
    throws('library-reading-daily-plan', '', /不能为空/)

    /* 7. 章节阅读定位 */
    check('library-reading-chapter-locate', byId.get('library-reading-chapter-locate').sample, inc(['当前页：168（位于第 2 章“第二章 发展”）', '章内进度：87.78%（本章 90 页，已读 79 页）', '距下一章“第三章 转折”：还需 12 页']), '示例')
    check('library-reading-chapter-locate', '当前页=180\nA|1\nB|180', inc(['当前页：180（位于第 2 章“B”，最后一章）', '章内已读：1 页（最后一章未给出结束页，不计算章内百分比）', '下一章：无（已到最后一章）']), '下一章起始页边界')
    check('library-reading-chapter-locate', '当前页=1\nA|1\nB|10', inc(['位于第 1 章“A”', '章内进度：11.11%（本章 9 页，已读 1 页）', '还需 9 页']), '第一章起始页')
    throws('library-reading-chapter-locate', '当前页=1\nA|5', /不能早于第一章起始页/)
    throws('library-reading-chapter-locate', '当前页=5\nA|1\nA|10', /章节名重复/)
    throws('library-reading-chapter-locate', '当前页=5\nA|1\nB|1', /必须大于上一章起始页/)
    throws('library-reading-chapter-locate', '页码=5\nA|1', /首行应为“当前页=页码”/)
    throws('library-reading-chapter-locate', '当前页=5', /至少需要 1 行章节记录/)
    throws('library-reading-chapter-locate', '当前页=0\nA|1', /当前页不能小于 1/)
    throws('library-reading-chapter-locate', '当前页=5\nA|1|2', /需要 2 个字段/)
    throws('library-reading-chapter-locate', '', /不能为空/)

    /* 8. 多书并行阅读排期 */
    check('library-reading-parallel-plan', byId.get('library-reading-parallel-plan').sample, inc(['并行阅读排期（共 3 本，剩余 540 页）', '全部读完：第 30 天', '- 三体：剩余 180 页，每日 15 页，预计 12 天读完', '- 小王子：剩余 60 页，每日 20 页，预计 3 天读完', '- 人类简史：剩余 300 页，每日 10 页，预计 30 天读完', '最早读完：小王子（第 3 天）；最晚读完：人类简史（第 30 天）']), '示例')
    check('library-reading-parallel-plan', 'A|0|10\nB|0|20', inc(['并行阅读排期（共 2 本，剩余 0 页）', '全部读完：已全部读完（0 天）', '- A：已读完（剩余 0 页）', '最早读完：A（已读完）；最晚读完：A（已读完）']), '全部读完')
    check('library-reading-parallel-plan', 'A|0|10\nB|10|4', inc(['全部读完：第 3 天', '最早读完：A（已读完）；最晚读完：B（第 3 天）']), '含已读完书目')
    check('library-reading-parallel-plan', 'A|10|3', inc(['全部读完：第 4 天', '- A：剩余 10 页，每日 3 页，预计 4 天读完']), '向上取整')
    throws('library-reading-parallel-plan', 'A|1|10\nA|2|10', /书名重复/)
    throws('library-reading-parallel-plan', 'A|1|0', /每日阅读页数不能小于 0.1/)
    throws('library-reading-parallel-plan', 'A|1|10000.1', /每日阅读页数不能大于 10000/)
    throws('library-reading-parallel-plan', 'A|1.5|10', /剩余页数必须是整数/)
    throws('library-reading-parallel-plan', 'A|-1|10', /剩余页数不能小于 0/)
    throws('library-reading-parallel-plan', 'A|1', /需要 3 个字段/)
    throws('library-reading-parallel-plan', '', /不能为空/)

    /* 9. 连续阅读打卡统计 */
    check('library-checkin-streak', byId.get('library-checkin-streak').sample, inc(['统计区间：2026-03-01 至 2026-03-08（共 8 天）', '打卡天数：6 天（打卡率 75%）；累计阅读：220 分钟', '当前连续：3 天（2026-03-06 至 2026-03-08）', '最长连续：3 天（2026-03-06 至 2026-03-08）', '日均阅读：27.5 分钟（按区间 8 天）；打卡日均：36.67 分钟']), '示例')
    check('library-checkin-streak', '2026-03-01|30', inc(['（共 1 天）', '打卡天数：1 天（打卡率 100%）；累计阅读：30 分钟', '当前连续：1 天（2026-03-01）', '最长连续：1 天（2026-03-01）']), '单条打卡')
    check('library-checkin-streak', '2026-03-01|30\n2026-03-03|0', inc(['（共 3 天）', '打卡天数：1 天（打卡率 33.33%）；累计阅读：30 分钟', '当前连续：0 天（最后记录日未打卡）', '最长连续：1 天（2026-03-01）', '日均阅读：10 分钟（按区间 3 天）；打卡日均：30 分钟']), '末日未打卡与空档')
    check('library-checkin-streak', '2026-03-01|10\n2026-03-03|20', inc(['（共 3 天）', '打卡天数：2 天（打卡率 66.67%）；累计阅读：30 分钟', '当前连续：1 天（2026-03-03）', '最长连续：1 天（2026-03-01）']), '未列出日期视为未打卡')
    check('library-checkin-streak', '2026-03-01|0\n2026-03-02|0', inc(['打卡天数：0 天（打卡率 0%）；累计阅读：0 分钟', '当前连续：0 天（最后记录日未打卡）', '最长连续：0 天（没有有效打卡）', '日均阅读：0 分钟（按区间 2 天）；打卡日均：0 分钟']), '全部零分钟')
    throws('library-checkin-streak', '2026-03-01|30\n2026-03-01|20', /日期重复/)
    throws('library-checkin-streak', '2026-02-30|30', /不存在/)
    throws('library-checkin-streak', '2026-03-01|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-streak', '2026-03-01|30.5', /阅读分钟必须是整数/)
    throws('library-checkin-streak', '2026-03-01', /需要 2 个字段/)
    throws('library-checkin-streak', '', /不能为空/)

    /* 10. 月度阅读打卡日历 */
    check('library-checkin-calendar', byId.get('library-checkin-calendar').sample, inc(['2026 年 3 月阅读打卡日历（周一至周日，* 表示已打卡）', '一   二   三   四   五   六   日', '                               1*', ' 2    3*   4*   5    6*   7*   8*', '30   31', '打卡天数：7 天 / 31 天（22.58%）；累计阅读：210 分钟；打卡日均：30 分钟']), '示例')
    check('library-checkin-calendar', '2024-02\n29|30', inc(['2024 年 2 月阅读打卡日历', '29*', '打卡天数：1 天 / 29 天（3.45%）；累计阅读：30 分钟；打卡日均：30 分钟']), '闰年二月')
    check('library-checkin-calendar', '2026-03\n1|0', inc(['打卡天数：0 天 / 31 天（0%）；累计阅读：0 分钟；打卡日均：0 分钟']), '全部未打卡')
    throws('library-checkin-calendar', '2026-02\n29|30', /日期（日）不能大于 28/)
    throws('library-checkin-calendar', '2026-03\n01|10\n1|20', /日期重复/)
    throws('library-checkin-calendar', '2026-13\n1|10', /月份必须在 01 到 12 之间/)
    throws('library-checkin-calendar', '1899-12\n1|10', /年份必须在 1900 到 2100 之间/)
    throws('library-checkin-calendar', '2026/03\n1|10', /首行应为“YYYY-MM”/)
    throws('library-checkin-calendar', '2026-03', /至少需要 1 条日记录/)
    throws('library-checkin-calendar', '2026-03\n0|10', /日期（日）不能小于 1/)
    throws('library-checkin-calendar', '2026-03\n1|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-calendar', '2026-03\n1|10|20', /需要 2 个字段/)
    throws('library-checkin-calendar', '', /不能为空/)

    /* 11. 补签卡使用规划 */
    check('library-checkin-freeze', byId.get('library-checkin-freeze').sample, inc(['截止日期：2026-03-10（已打卡）', '最长可连续至截止日：8 天（2026-03-03 至 2026-03-10）', '使用补签卡：2 张；剩余 0 张', '补签日期：2026-03-04、2026-03-07']), '示例')
    check('library-checkin-freeze', '2026-03-10|1\n2026-03-03\n2026-03-05\n2026-03-06\n2026-03-08\n2026-03-09\n2026-03-10', inc(['最长可连续至截止日：6 天（2026-03-05 至 2026-03-10）', '使用补签卡：1 张；剩余 0 张', '补签日期：2026-03-07']), '补签卡不足')
    check('library-checkin-freeze', '2026-03-10|0\n2026-03-09', inc(['截止日期：2026-03-10（未打卡，且补签卡为 0 张）', '可连续至截止日：0 天', '建议：先完成截止日打卡或增加补签卡']), '无卡且截止日未打卡')
    check('library-checkin-freeze', '2026-03-10|0\n2026-03-10', inc(['截止日期：2026-03-10（已打卡）', '最长可连续至截止日：1 天（2026-03-10）', '使用补签卡：0 张；剩余 0 张', '补签日期：无（全部为实际打卡）']), '无卡但截止日已打卡')
    check('library-checkin-freeze', '2026-03-10|2\n2026-03-09', inc(['截止日期：2026-03-10（未打卡，使用补签卡）', '最长可连续至截止日：2 天（2026-03-09 至 2026-03-10）', '使用补签卡：1 张；剩余 1 张', '补签日期：2026-03-10']), '截止日未打卡且不越过最早实际打卡日')
    check('library-checkin-freeze', '2026-03-10|1\n2026-03-12', inc(['截止日期：2026-03-10（未打卡）', '可连续至截止日：0 天', '原因：截止日前没有实际打卡记录，无法以补签卡起算连续天数']), '晚于截止日的打卡忽略且无锚点')
    check('library-checkin-freeze', '2026-03-10|5\n2026-03-03\n2026-03-05\n2026-03-06\n2026-03-08\n2026-03-09\n2026-03-10', inc(['最长可连续至截止日：8 天（2026-03-03 至 2026-03-10）', '使用补签卡：2 张；剩余 3 张']), '剩余补签卡不越过锚点')
    throws('library-checkin-freeze', '2026-03-10|2\n2026-03-01\n2026-03-01', /日期重复/)
    throws('library-checkin-freeze', '2026-03-10|2\n2026-03-01|30', /打卡日期每行只能写一个/)
    throws('library-checkin-freeze', '2026-02-30|2\n2026-03-01', /不存在/)
    throws('library-checkin-freeze', '2026-03-10|-1\n2026-03-01', /补签卡数量不能小于 0/)
    throws('library-checkin-freeze', '2026-03-10|5001\n2026-03-01', /补签卡数量不能大于 5000/)
    throws('library-checkin-freeze', '2026-03-10|1.5\n2026-03-01', /补签卡数量必须是整数/)
    throws('library-checkin-freeze', '2026-03-10|2', /至少需要 1 条打卡日期/)
    throws('library-checkin-freeze', '2026-03-10\n2026-03-01', /需要 2 个字段/)
    throws('library-checkin-freeze', '', /不能为空/)

    /* 12. 打卡星期偏好分析 */
    check('library-checkin-weekday', byId.get('library-checkin-weekday').sample, inc(['打卡星期分布（周一至周日；有效打卡 7 天，累计 280 分钟）', '周一：3 天，105 分钟，日均 35 分钟', '周二：2 天，65 分钟，日均 32.5 分钟', '周三：1 天，50 分钟，日均 50 分钟', '周四：0 天，0 分钟，日均 0 分钟', '周五：0 天，0 分钟，日均 0 分钟', '周六：1 天，60 分钟，日均 60 分钟', '周日：0 天，0 分钟，日均 0 分钟', '打卡最多：周一（3 天）；周末打卡：1 天（占 14.29%）']), '示例')
    check('library-checkin-weekday', '2026-03-02|10\n2026-03-03|20', inc(['有效打卡 2 天，累计 30 分钟', '打卡最多：周一、周二（1 天）；周末打卡：0 天（占 0%）']), '并列最多')
    check('library-checkin-weekday', '2026-03-01|15', inc(['有效打卡 1 天，累计 15 分钟', '周日：1 天，15 分钟，日均 15 分钟', '打卡最多：周日（1 天）；周末打卡：1 天（占 100%）']), '仅周日')
    check('library-checkin-weekday', '2026-03-02|0', inc(['有效打卡 0 天，累计 0 分钟', '打卡最多：无有效打卡记录；周末打卡：0 天（占 0%）']), '全部零分钟')
    throws('library-checkin-weekday', '2026-03-01|10\n2026-03-01|20', /日期重复/)
    throws('library-checkin-weekday', '2026-03-01|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-weekday', '2026-03-01|10|20', /需要 2 个字段/)
    throws('library-checkin-weekday', '', /不能为空/)

    /* 13. 打卡目标达成评估 */
    check('library-checkin-goal', byId.get('library-checkin-goal').sample, inc(['打卡目标评估', '打卡天数：4/20 天，达成率 20%', '累计分钟：170/600 分钟，达成率 28.33%', '综合达成率：24.17%（两项达成率各按 100% 封顶后取平均）', '结论：未达标（天数与分钟目标均未完成）', '- 天数目标：未达标，缺口 16 天', '- 分钟目标：未达标，缺口 430 分钟']), '示例')
    check('library-checkin-goal', '5|100\n2026-03-01|120\n2026-03-02|0', inc(['打卡天数：1/5 天，达成率 20%', '累计分钟：120/100 分钟，达成率 120%', '综合达成率：60%（两项达成率各按 100% 封顶后取平均）', '结论：部分达标（仅一项完成）', '- 天数目标：未达标，缺口 4 天', '- 分钟目标：已达标（超出目标 20 分钟）']), '单项超额与部分达标')
    check('library-checkin-goal', '2|60\n2026-03-01|30\n2026-03-02|30', inc(['打卡天数：2/2 天，达成率 100%', '累计分钟：60/60 分钟，达成率 100%', '综合达成率：100%', '结论：已达标（天数与分钟目标均完成）', '- 天数目标：已达标（刚好完成目标）', '- 分钟目标：已达标（刚好完成目标）']), '刚好全部达标')
    check('library-checkin-goal', '0|60\n2026-03-01|60', inc(['打卡天数：1/0 天，目标为 0，达成率按 100% 计', '累计分钟：60/60 分钟，达成率 100%', '综合达成率：100%', '- 天数目标：已达标（目标为 0，无需打卡）']), '零目标单项')
    check('library-checkin-goal', '5|60\n2026-03-01|0', inc(['打卡天数：0/5 天，达成率 0%', '累计分钟：0/60 分钟，达成率 0%', '综合达成率：0%', '结论：未达标（天数与分钟目标均未完成）']), '全部零分钟')
    throws('library-checkin-goal', '0|0\n2026-03-01|10', /不能同时为 0/)
    throws('library-checkin-goal', '5|60', /至少需要 1 条打卡日记录/)
    throws('library-checkin-goal', '5|60\n2026-03-01|10\n2026-03-01|20', /日期重复/)
    throws('library-checkin-goal', '5|60\n2026-03-01|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-goal', '5|60|1\n2026-03-01|10', /需要 2 个字段/)
    throws('library-checkin-goal', '-1|60\n2026-03-01|10', /目标打卡天数不能小于 0/)
    throws('library-checkin-goal', '', /不能为空/)

    /* 14. 漏打卡日期清单 */
    check('library-checkin-missing', byId.get('library-checkin-missing').sample, inc(['统计区间：2026-03-01 至 2026-03-10（共 10 天）', '已打卡：5 天；漏打卡：5 天；出勤率：50%', '漏打卡日期：2026-03-02、2026-03-03、2026-03-06、2026-03-07、2026-03-09']), '示例')
    check('library-checkin-missing', '2026-03-01|2026-03-02\n2026-03-01\n2026-03-02|0', inc(['已打卡：1 天；漏打卡：1 天；出勤率：50%', '漏打卡日期：2026-03-02']), '省略分钟与零分钟')
    check('library-checkin-missing', '2026-03-01|2026-03-01\n2026-03-01', inc(['（共 1 天）', '已打卡：1 天；漏打卡：0 天；出勤率：100%', '漏打卡日期：无（区间内全部已打卡）']), '单日全部打卡')
    check('library-checkin-missing', '2026-03-01|2026-03-02\n2026-03-03\n2026-02-28', inc(['已打卡：0 天；漏打卡：2 天；出勤率：0%', '漏打卡日期：2026-03-01、2026-03-02']), '区间外日期忽略')
    throws('library-checkin-missing', '2026-03-02|2026-03-01\n2026-03-01', /开始日期不能晚于结束日期/)
    throws('library-checkin-missing', '2010-01-01|2020-03-01\n2015-01-01', /统计区间最多 3660 天/)
    throws('library-checkin-missing', '2026-03-01|2026-03-02\n2026-03-01\n2026-03-01', /日期重复/)
    throws('library-checkin-missing', '2026-03-01|2026-03-02\n2026-03-01|30|x', /应为“日期”或“日期\|阅读分钟”/)
    throws('library-checkin-missing', '2026-03-01|2026-03-02\n2026-03-01|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-missing', '2026-03-01|2026-03-02', /至少需要 1 条打卡日期记录/)
    throws('library-checkin-missing', '2026-03-01\n2026-03-01', /需要 2 个字段/)
    throws('library-checkin-missing', '', /不能为空/)

    /* 15. 打卡时长分布 */
    check('library-checkin-duration', byId.get('library-checkin-duration').sample, inc(['打卡时长分布（有效打卡 7 天，0 分钟记录 1 条）', '1～14 分钟：1 天（14.29%）', '15～29 分钟：1 天（14.29%）', '30～59 分钟：2 天（28.57%）', '60～89 分钟：1 天（14.29%）', '90～119 分钟：1 天（14.29%）', '120 分钟及以上：1 天（14.29%）', '最短：10 分钟（2026-03-01）；最长：120 分钟（2026-03-07）；中位数：45 分钟（落在 30～59 分钟档）']), '示例')
    check('library-checkin-duration', '2026-03-01|10\n2026-03-02|20', inc(['有效打卡 2 天，0 分钟记录 0 条', '1～14 分钟：1 天（50%）', '15～29 分钟：1 天（50%）', '中位数：15 分钟（落在 15～29 分钟档）']), '偶数个中位数')
    check('library-checkin-duration', '2026-03-01|14\n2026-03-02|15\n2026-03-03|120', inc(['有效打卡 3 天，0 分钟记录 0 条', '1～14 分钟：1 天（33.33%）', '15～29 分钟：1 天（33.33%）', '120 分钟及以上：1 天（33.33%）', '中位数：15 分钟（落在 15～29 分钟档）']), '档位边界')
    check('library-checkin-duration', '2026-03-01|14\n2026-03-02|15', inc(['中位数：14.5 分钟（落在 1～14 分钟档）']), '跨档中位数向下归档')
    check('library-checkin-duration', '2026-03-01|119\n2026-03-02|120', inc(['中位数：119.5 分钟（落在 90～119 分钟档）']), '最高两档中位数边界')
    check('library-checkin-duration', '2026-03-01|0\n2026-03-02|0', inc(['有效打卡 0 天，0 分钟记录 2 条', '1～14 分钟：0 天（0%）', '无有效打卡时长，不计算最短、最长与中位数']), '全部零分钟')
    throws('library-checkin-duration', '2026-03-01|1441', /阅读分钟不能大于 1440/)
    throws('library-checkin-duration', '2026-03-01|30.5', /阅读分钟必须是整数/)
    throws('library-checkin-duration', '2026-03-01|10\n2026-03-01|20', /日期重复/)
    throws('library-checkin-duration', '2026-03-01|10|20', /需要 2 个字段/)
    throws('library-checkin-duration', '', /不能为空/)

    /* 16. 图书库存汇总 */
    check('library-inventory-summary', byId.get('library-inventory-summary').sample, inc(['图书库存汇总（共 3 种）', '馆藏合计：23 册；借出：15 册；遗失：1 册；在架可借：7 册', '整体借出率：65.22%（15/23）', '- 三体：馆藏 12 册，借出 8 册，遗失 1 册，在架 3 册（借出率 66.67%）', '- 人类简史：馆藏 5 册，借出 5 册，遗失 0 册，在架 0 册（借出率 100%）', '在架为零（1 种）：人类简史']), '示例')
    check('library-inventory-summary', 'A|5|0|5', inc(['馆藏合计：5 册；借出：0 册；遗失：5 册；在架可借：0 册', '整体借出率：0%（0/5）', '在架为零（1 种）：A']), '全部遗失')
    check('library-inventory-summary', 'A|5|2|0\nB|3|1|1', inc(['馆藏合计：8 册；借出：3 册；遗失：1 册；在架可借：4 册', '整体借出率：37.5%（3/8）', '在架为零（0 种）：无']), '无零在架')
    throws('library-inventory-summary', 'A|1|0|0\nA|2|0|0', /书名重复/)
    throws('library-inventory-summary', 'A|5|4|2', /之和不能大于馆藏数/)
    throws('library-inventory-summary', 'A|0|0|0', /馆藏数不能小于 1/)
    throws('library-inventory-summary', 'A|5|-1|0', /借出数不能小于 0/)
    throws('library-inventory-summary', 'A|5|1', /需要 4 个字段/)
    throws('library-inventory-summary', '', /不能为空/)

    /* 17. 馆藏盘点差异 */
    check('library-inventory-audit', byId.get('library-inventory-audit').sample, inc(['馆藏盘点差异（共 4 种）', '盘盈：1 册；盘亏：3 册；净差异：-2 册', '盘点准确率：25%（1/4 种相符）', '- 三体：系统 12 册，实盘 11 册，盘亏 1 册', '- 小王子：系统 6 册，实盘 7 册，盘盈 1 册', '- 人类简史：系统 5 册，实盘 5 册，相符']), '示例')
    check('library-inventory-audit', 'A|3|3\nB|0|0', inc(['盘盈：0 册；盘亏：0 册；净差异：0 册', '盘点准确率：100%（2/2 种相符）', '- B：系统 0 册，实盘 0 册，相符']), '全部相符')
    check('library-inventory-audit', 'A|2|5', inc(['盘盈：3 册；盘亏：0 册；净差异：+3 册', '盘点准确率：0%（0/1 种相符）']), '盘盈为正')
    throws('library-inventory-audit', 'A|1|1\nA|2|2', /书名重复/)
    throws('library-inventory-audit', 'A|-1|0', /系统库存不能小于 0/)
    throws('library-inventory-audit', 'A|1.5|0', /系统库存必须是整数/)
    throws('library-inventory-audit', 'A|1', /需要 3 个字段/)
    throws('library-inventory-audit', '', /不能为空/)

    /* 18. 图书补采建议 */
    check('library-acquisition-suggest', byId.get('library-acquisition-suggest').sample, inc(['图书补采建议（共 4 种）', '建议补采合计：6 册；需补采书目：2 种', '流通紧张（借出率≥80%）：3 种；在架为零：2 种', '- 三体：在架 2 册，预约 5 人，建议补采 3 册；借出率 83.33%，流通紧张', '- 小王子：在架 4 册，预约 1 人，建议补采 0 册；借出率 33.33%', '- 活着：在架 0 册，预约 3 人，建议补采 3 册；借出率 100%，流通紧张']), '示例')
    check('library-acquisition-suggest', 'A|10|1|0', inc(['建议补采合计：0 册；需补采书目：0 种', '流通紧张（借出率≥80%）：0 种；在架为零：0 种', '- A：在架 9 册，预约 0 人，建议补采 0 册；借出率 10%']), '无需补采')
    check('library-acquisition-suggest', 'A|10|8|0', inc(['流通紧张（借出率≥80%）：1 种', '借出率 80%，流通紧张']), '80% 阈值')
    check('library-acquisition-suggest', 'A|10|7|0', inc(['流通紧张（借出率≥80%）：0 种']), '70% 不标记')
    check('library-acquisition-suggest', 'A|2|2|5', inc(['建议补采合计：5 册；需补采书目：1 种', '- A：在架 0 册，预约 5 人，建议补采 5 册；借出率 100%，流通紧张']), '预约超过在架')
    throws('library-acquisition-suggest', 'A|2|3|0', /借出数不能大于 2/)
    throws('library-acquisition-suggest', 'A|0|0|0', /馆藏数不能小于 1/)
    throws('library-acquisition-suggest', 'A|2|1|-1', /预约数不能小于 0/)
    throws('library-acquisition-suggest', 'A|2|1|1\nA|2|1|1', /书名重复/)
    throws('library-acquisition-suggest', 'A|2|1', /需要 4 个字段/)
    throws('library-acquisition-suggest', '', /不能为空/)

    /* 19. 借阅到期与续借 */
    check('library-loan-due', byId.get('library-loan-due').sample, inc(['借出日期：2026-03-01；借期：30 天', '原到期日：2026-03-31', '已续借：1 次（每次 15 天）；当前到期日：2026-04-15', '剩余可续借：1 次；最大到期日：2026-04-30']), '示例')
    check('library-loan-due', '2026-03-01|30|0|15|2', inc(['原到期日：2026-03-31', '已续借：0 次（每次 15 天）；当前到期日：2026-03-31', '剩余可续借：2 次；最大到期日：2026-04-30']), '未续借')
    check('library-loan-due', '2026-03-01|30|2|15|2', inc(['当前到期日：2026-04-30', '剩余可续借：0 次（续借次数已用完）；最大到期日：2026-04-30']), '续借次数用完')
    check('library-loan-due', '2026-03-01|30|0|15|0', inc(['当前到期日：2026-03-31', '剩余可续借：0 次（未开放续借）；最大到期日：2026-03-31']), '未开放续借')
    check('library-loan-due', '2100-12-01|30|0|15|0', inc(['原到期日：2100-12-31', '最大到期日：2100-12-31']), '到期日上限边界')
    throws('library-loan-due', '2026-03-01|30|3|15|2', /已续借次数不能大于最多续借次数/)
    throws('library-loan-due', '2026-03-01|30|0|15|21', /最多续借次数不能大于 20/)
    throws('library-loan-due', '2026-03-01|30|-1|15|2', /已续借次数不能小于 0/)
    throws('library-loan-due', '2026-03-01|0|0|15|2', /借期天数不能小于 1/)
    throws('library-loan-due', '2026-03-01|366|0|15|2', /借期天数不能大于 365/)
    throws('library-loan-due', '2100-12-01|30|0|15|1', /最大到期日超出支持范围/)
    throws('library-loan-due', '2100-12-31|1|0|15|0', /原到期日超出支持范围/)
    throws('library-loan-due', '2026-02-30|30|0|15|2', /不存在/)
    throws('library-loan-due', '2026-03-01|30|0|15|2\n2026-03-02|30|0|15|2', /最多 1 行/)
    throws('library-loan-due', '2026-03-01|30|0|15', /需要 5 个字段/)
    throws('library-loan-due', '', /不能为空/)

    /* 20. 逾期天数与罚款 */
    check('library-overdue-fine', byId.get('library-overdue-fine').sample, inc(['逾期天数：11 天；宽限期：3 天', '计费天数：8 天；日罚款：0.50 元；罚款上限：20.00 元', '应缴罚款：4.00 元']), '示例')
    check('library-overdue-fine', '2026-03-01|2026-03-01|1|3|20', inc(['逾期天数：0 天（未逾期）；宽限期：3 天', '计费天数：0 天', '应缴罚款：0.00 元']), '当天归还')
    check('library-overdue-fine', '2026-03-01|2026-03-04|1|3|20', inc(['逾期天数：3 天（在 3 天宽限期内）；宽限期：3 天', '计费天数：0 天', '应缴罚款：0.00 元']), '宽限期最后一天')
    check('library-overdue-fine', '2026-03-01|2026-03-31|2|0|30', inc(['逾期天数：30 天；宽限期：0 天', '计费天数：30 天', '应缴罚款：30.00 元（按上限收取；未封顶应为 60.00 元）']), '触及罚款上限')
    check('library-overdue-fine', '2026-03-01|2026-03-11|1|0|10', function (out) { return out.indexOf('应缴罚款：10.00 元') >= 0 && out.indexOf('按上限收取') < 0 }, '刚好等于上限不提示封顶')
    check('library-overdue-fine', '2026-03-01|2026-03-10|0|0|20', inc(['计费天数：9 天', '应缴罚款：0.00 元']), '日罚款为零')
    throws('library-overdue-fine', '2026-03-10|2026-03-09|1|0|20', /归还日期不能早于应还日期/)
    throws('library-overdue-fine', '2026-03-01|2026-03-10|10001|0|20', /日罚款不能大于 10000/)
    throws('library-overdue-fine', '2026-03-01|2026-03-10|1|0|1000001', /罚款上限不能大于 1000000/)
    throws('library-overdue-fine', '2026-03-01|2026-03-10|1|366|20', /宽限天数不能大于 365/)
    throws('library-overdue-fine', '2026-03-01|2026-03-10|1|1.5|20', /宽限天数必须是整数/)
    throws('library-overdue-fine', '2026-03-01|2026-03-10|1|0', /需要 5 个字段/)
    throws('library-overdue-fine', '', /不能为空/)

    /* 21. 预约取书到期提醒 */
    check('library-hold-pickup', byId.get('library-hold-pickup').sample, inc(['预约取书提醒（当前日期：2026-03-10，共 4 条）', '待取：2 条；待到书：1 条；已过期：1 条', '待取（按截止日先后）：', '- 赵磊《活着》：今日截止（剩 0 天），请当天取书', '- 张敏《三体》：剩 2 天，取书截止 2026-03-12', '- 王芳《人类简史》：2026-03-12 到书（还有 2 天），取书截止 2026-03-15', '- 李雷《小王子》：已过期 3 天（取书截止 2026-03-07）']), '示例')
    check('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-10|2026-03-10', inc(['待取：1 条；待到书：0 条；已过期：0 条', '- A《B》：今日截止（剩 0 天），请当天取书', '待到书（按到书日期先后）：\n- 无', '已过期（按过期天数从多到少）：\n- 无']), '当天到书当天截止')
    check('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-11|2026-03-12', inc(['待取：0 条；待到书：1 条；已过期：0 条', '待取（按截止日先后）：\n- 无', '- A《B》：2026-03-11 到书（还有 1 天），取书截止 2026-03-12', '已过期（按过期天数从多到少）：\n- 无']), '尚未到书')
    check('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-08|2026-03-09', inc(['待取：0 条；待到书：0 条；已过期：1 条', '- A《B》：已过期 1 天（取书截止 2026-03-09）']), '过期一天')
    check('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-01|2026-03-05\nC|D|2026-03-01|2026-03-08', inc(['已过期：2 条', '- C《D》：已过期 2 天（取书截止 2026-03-08）', '- A《B》：已过期 5 天（取书截止 2026-03-05）']), '过期天数从多到少')
    throws('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-12|2026-03-11', /到书日期不能晚于取书截止日期/)
    throws('library-hold-pickup', '今天=2026-03-10\nA|B|2026-03-10|2026-03-11', /首行应为“当前日期=YYYY-MM-DD”/)
    throws('library-hold-pickup', '当前日期=2026-03-10', /至少需要 1 条预约记录/)
    throws('library-hold-pickup', '当前日期=2026-02-30\nA|B|2026-03-10|2026-03-11', /不存在/)
    throws('library-hold-pickup', '当前日期=2026-03-10\nA|B|2026-03-10', /需要 4 个字段/)
    throws('library-hold-pickup', '', /不能为空/)

    /* 22. 借阅到期提醒清单 */
    check('library-loan-due-list', byId.get('library-loan-due-list').sample, inc(['借阅到期提醒（当前日期：2026-03-10，共 4 条）', '已逾期：1 条；3 天内到期：2 条；正常在借：1 条', '- [已逾期 7 天] 张敏《三体》：2026-02-01 借出，借期 30 天，应还 2026-03-03', '- [今日到期] 赵磊《活着》：2026-02-10 借出，借期 28 天，应还 2026-03-10', '- [剩 2 天] 李雷《小王子》：2026-02-12 借出，借期 28 天，应还 2026-03-12', '- [正常，剩 21 天] 王芳《人类简史》：2026-03-01 借出，借期 30 天，应还 2026-03-31']), '示例')
    check('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-10|3', inc(['3 天内到期：1 条', '- [剩 3 天] A《B》']), '3 天边界')
    check('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-10|4', inc(['正常在借：1 条', '- [正常，剩 4 天] A《B》']), '4 天归正常')
    check('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-08|1', inc(['已逾期：1 条；3 天内到期：0 条；正常在借：0 条', '- [已逾期 1 天] A《B》']), '逾期一天')
    throws('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-11|30', /借出日期不能晚于当前日期/)
    throws('library-loan-due-list', '当前日期=2100-12-31\nA|B|2100-12-31|1', /到期日超出支持范围/)
    throws('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-01|30\nA|B|2026-03-02|30', /读者与书名重复/)
    throws('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-01|0', /借期天数不能小于 1/)
    throws('library-loan-due-list', '当前日期=2026-03-10\nA|B|2026-03-01|366', /借期天数不能大于 365/)
    throws('library-loan-due-list', '当前日期=2026-03-10', /至少需要 1 条借阅记录/)
    throws('library-loan-due-list', '日期=2026-03-10\nA|B|2026-03-01|30', /首行应为“当前日期=YYYY-MM-DD”/)
    throws('library-loan-due-list', '', /不能为空/)

    /* 23. 续借资格审核 */
    check('library-renew-check', byId.get('library-renew-check').sample, inc(['续借资格审核（当前日期：2026-03-10，共 5 条）', '通过：2 条；不通过：3 条；通过率：40%', '- 张敏《三体》：通过（应还 2026-03-20，未逾期，剩余可续借 1 次，无预约）', '- 李雷《小王子》：不通过（已逾期 5 天，须先归还）', '- 王芳《人类简史》：不通过（已续借 2 次，已达上限 2 次）', '- 赵磊《活着》：不通过（该书已有读者预约）', '- 孙悦《围城》：通过（应还 2026-03-10，今日到期仍可续借，剩余可续借 1 次，无预约）']), '示例')
    check('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-09|0|1|否', inc(['通过：0 条；不通过：1 条；通过率：0%', '- A《B》：不通过（已逾期 1 天，须先归还）']), '逾期一天不通过')
    check('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-10|0|0|否', inc(['- A《B》：不通过（未开放续借（最多 0 次））']), '未开放续借')
    check('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-01|2|2|是', inc(['- A《B》：不通过（已逾期 9 天，须先归还；已续借 2 次，已达上限 2 次；该书已有读者预约）']), '多个不通过原因')
    check('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-10|0|1|否\nC|D|2026-03-20|1|2|否', inc(['通过：2 条；不通过：0 条；通过率：100%']), '全部通过')
    throws('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-20|0|1|也许', /只能填“是”或“否”/)
    throws('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-20|2|1|否', /已续借次数不能大于最多续借次数/)
    throws('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-20|0|1|否\nA|B|2026-03-21|0|1|否', /读者与书名重复/)
    throws('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-20|0|21|否', /最多续借次数不能大于 20/)
    throws('library-renew-check', '当前日期=2026-03-10', /至少需要 1 条续借审核记录/)
    throws('library-renew-check', '当前日期=2026-03-10\nA|B|2026-03-20|0|1', /需要 6 个字段/)
    throws('library-renew-check', '', /不能为空/)

    /* 24. 遗失赔偿估算 */
    check('library-lost-compensation', byId.get('library-lost-compensation').sample, inc(['图书原价：68.00 元；已借 4 年，年折旧率 10%', '折旧后现值：40.80 元（累计折旧 40%）', '按现值 × 赔偿倍数：61.20 元（1.5 倍）', '最低赔偿：10.00 元', '应付赔偿：61.20 元（不低于最低赔偿 10.00 元）']), '示例')
    check('library-lost-compensation', '50|0|0|1|80', inc(['折旧后现值：50.00 元（累计折旧 0%）', '按现值 × 赔偿倍数：50.00 元（1 倍）', '应付赔偿：80.00 元（低于最低赔偿 80.00 元，按最低标准收取）']), '触发最低赔偿')
    check('library-lost-compensation', '50|0|0|1|50', function (out) { return out.indexOf('应付赔偿：50.00 元（不低于最低赔偿 50.00 元）') >= 0 }, '等于最低赔偿')
    check('library-lost-compensation', '100|10|10|2|0', inc(['折旧后现值：0.00 元（累计折旧 100%，现值不低于 0）', '按现值 × 赔偿倍数：0.00 元（2 倍）', '应付赔偿：0.00 元（不低于最低赔偿 0.00 元）']), '折旧到 100% 封顶')
    check('library-lost-compensation', '100|20|10|2|5', inc(['折旧后现值：0.00 元（累计折旧 200%，现值不低于 0）', '按现值 × 赔偿倍数：0.00 元（2 倍）', '应付赔偿：5.00 元（低于最低赔偿 5.00 元，按最低标准收取）']), '折旧超过 100% 与最低赔偿')
    throws('library-lost-compensation', '0|0|0|1|10', /图书原价不能小于 0.01/)
    throws('library-lost-compensation', '50|51|0|1|10', /已借年限不能大于 50/)
    throws('library-lost-compensation', '50|1|101|1|10', /年折旧率不能大于 100/)
    throws('library-lost-compensation', '50|1|10|0.05|10', /赔偿倍数不能小于 0.1/)
    throws('library-lost-compensation', '50|1|10|1|-1', /最低赔偿不能小于 0/)
    throws('library-lost-compensation', '50|1.5|10|1|10', /已借年限必须是整数/)
    throws('library-lost-compensation', '50|1|10|1|10\n50|1|10|1|10', /最多 1 行/)
    throws('library-lost-compensation', '50|1|10|1', /需要 5 个字段/)
    throws('library-lost-compensation', '', /不能为空/)

    /* 25. 借还流水核对 */
    check('library-loan-ledger', byId.get('library-loan-ledger').sample, inc(['借还流水核对完成：共 7 条，借 5 次，还 2 次，当前未还 3 本', '未还清单（按借出先后）：', '- 李雷《小王子》：第 2 条借出，尚未归还', '- 张敏《活着》：第 5 条借出，尚未归还', '- 张敏《三体》：第 7 条借出，尚未归还', '未还读者（按未还册数从多到少）：张敏 2 本、李雷 1 本']), '示例')
    check('library-loan-ledger', '张敏|三体|借\n张敏|三体|还', inc(['借还流水核对完成：共 2 条，借 1 次，还 1 次，当前未还 0 本', '未还清单：无（全部已归还）', '未还读者：无']), '全部归还')
    check('library-loan-ledger', 'A|B|借\nA|B|还\nA|B|借', inc(['共 3 条，借 2 次，还 1 次，当前未还 1 本', '- A《B》：第 3 条借出，尚未归还', '未还读者（按未还册数从多到少）：A 1 本']), '归还后再次借阅')
    throws('library-loan-ledger', 'A|B|借\nA|B|借', /尚未归还，不能重复借阅/)
    throws('library-loan-ledger', 'A|B|还', /没有未还借阅，不能归还/)
    throws('library-loan-ledger', 'A|B|买', /操作只能填“借”或“还”/)
    throws('library-loan-ledger', 'A|B', /需要 3 个字段/)
    throws('library-loan-ledger', '', /不能为空/)

    /* 26. 月度借阅量统计 */
    check('library-circ-monthly', byId.get('library-circ-monthly').sample, inc(['月度借阅量统计（共 3 个月，6 条记录，6 个记录日）', '借阅合计：560 册；记录日均：93.33 册/日', '2026-01：200 册（2 天，日均 100 册）', '2026-02：240 册（2 天，日均 120 册）', '2026-03：120 册（2 天，日均 60 册）', '借阅最高月份：2026-02（240 册）', '单日峰值：2026-02-03（150 册）']), '示例')
    check('library-circ-monthly', '2026-01-05|100\n2026-01-05|50\n2026-01-06|0', inc(['共 1 个月，3 条记录，2 个记录日', '借阅合计：150 册；记录日均：75 册/日', '2026-01：150 册（2 天，日均 75 册）', '单日峰值：2026-01-05（150 册）']), '同日合并与零册')
    check('library-circ-monthly', '2026-01-05|10\n2026-02-05|10\n2026-03-05|10', inc(['借阅最高月份：2026-01（10 册）', '单日峰值：2026-01-05（10 册）']), '并列取最早')
    check('library-circ-monthly', '2025-12-31|5\n2026-01-01|5', inc(['共 2 个月，2 条记录，2 个记录日', '2025-12：5 册（1 天，日均 5 册）\n2026-01：5 册（1 天，日均 5 册）']), '跨年按年月排序')
    throws('library-circ-monthly', '2026-02-30|10', /不存在/)
    throws('library-circ-monthly', '2026-01-01|100000001', /借阅册数不能大于 100000000/)
    throws('library-circ-monthly', '2026-01-01|-1', /借阅册数不能小于 0/)
    throws('library-circ-monthly', '2026-01-01|1.5', /借阅册数必须是整数/)
    throws('library-circ-monthly', '2026-01-01', /需要 2 个字段/)
    throws('library-circ-monthly', '', /不能为空/)

    /* 27. 分类借阅占比 */
    check('library-circ-category', byId.get('library-circ-category').sample, inc(['分类借阅占比（共 5 类，合计 1000 册）', '1. 文学：420 册（42%，累计 42%）', '2. 科技：260 册（26%，累计 68%）', '3. 历史：150 册（15%，累计 83%）', '4. 少儿：110 册（11%，累计 94%）', '5. 艺术：60 册（6%，累计 100%）', '前三名合计：830 册（83%）', '累计占比达到 80%：前 3 类（文学、科技、历史）']), '示例')
    check('library-circ-category', 'B|10\nA|10\nC|5', inc(['1. B：10 册（40%，累计 40%）', '2. A：10 册（40%，累计 80%）', '3. C：5 册（20%，累计 100%）', '累计占比达到 80%：前 2 类（B、A）']), '并列按输入先后且恰好 80%')
    check('library-circ-category', '文学|5', inc(['分类借阅占比（共 1 类，合计 5 册）', '前三名合计：5 册（100%）', '累计占比达到 80%：前 1 类（文学）']), '单类不足三名')
    throws('library-circ-category', '文学|5\n文学|3', /分类名称重复/)
    throws('library-circ-category', '文学|0', /借阅册次不能小于 1/)
    throws('library-circ-category', '文学|1.5', /借阅册次必须是整数/)
    throws('library-circ-category', '文学', /需要 2 个字段/)
    throws('library-circ-category', '', /不能为空/)

    /* 28. 读者类型人均借阅 */
    check('library-circ-reader-type', byId.get('library-circ-reader-type').sample, inc(['读者类型人均借阅（共 4 类，借阅 1850 人次、6970 册）', '1. 教师：960 册 ÷ 120 人次 = 8 册/人次（册数占比 13.77%）', '2. 研究生：2250 册 ÷ 450 人次 = 5 册/人次（册数占比 32.28%）', '3. 本科生：3600 册 ÷ 1200 人次 = 3 册/人次（册数占比 51.65%）', '4. 校外读者：160 册 ÷ 80 人次 = 2 册/人次（册数占比 2.3%）', '整体人均：3.77 册/人次（6970 ÷ 1850）', '人均最高：教师（8 册/人次）；册数最多：本科生（3600 册）']), '示例')
    check('library-circ-reader-type', 'A|10|20\nB|5|10', inc(['1. A：20 册 ÷ 10 人次 = 2 册/人次', '2. B：10 册 ÷ 5 人次 = 2 册/人次', '整体人均：2 册/人次', '人均最高：A（2 册/人次）；册数最多：A（20 册）']), '人均并列按输入先后')
    check('library-circ-reader-type', 'A|10|0\nB|5|0', inc(['借阅 15 人次、0 册', '1. A：0 册 ÷ 10 人次 = 0 册/人次（册数占比 0%）', '整体人均：0 册/人次', '册数最多：A（0 册）']), '册数全为零')
    throws('library-circ-reader-type', 'A|1|1\nA|2|2', /读者类型重复/)
    throws('library-circ-reader-type', 'A|0|1', /借阅人次不能小于 1/)
    throws('library-circ-reader-type', 'A|1|-1', /借阅册数不能小于 0/)
    throws('library-circ-reader-type', 'A|1.5|1', /借阅人次必须是整数/)
    throws('library-circ-reader-type', 'A|1', /需要 3 个字段/)
    throws('library-circ-reader-type', '', /不能为空/)

    /* 29. 馆藏周转率分析 */
    check('library-circ-turnover', byId.get('library-circ-turnover').sample, inc(['馆藏周转率分析（共 4 类；馆藏 9500 册，年借阅 17200 册次）', '整体周转率：1.81 次/册·年', '1. 文学：周转率 2.4（借阅 12000 ÷ 馆藏 5000）；馆藏占比 52.63%，借阅占比 69.77%', '4. 艺术：周转率 0.2（借阅 100 ÷ 馆藏 500）；馆藏占比 5.26%，借阅占比 0.58%', '周转率最高：文学（2.4）；最低：艺术（0.2）', '周转率低于 0.5（1 类）：艺术']), '示例')
    check('library-circ-turnover', 'A|1000|500\nB|1000|499\nC|1000|501', inc(['整体周转率：0.5 次/册·年', '1. C：周转率 0.501', '2. A：周转率 0.5', '3. B：周转率 0.499', '周转率最高：C（0.501）；最低：B（0.499）', '周转率低于 0.5（1 类）：B']), '0.5 阈值边界')
    check('library-circ-turnover', 'A|100|0\nB|100|0', inc(['整体周转率：0 次/册·年', '周转率最高：A（0）；最低：A（0）', '周转率低于 0.5（2 类）：A、B']), '全部零借阅')
    throws('library-circ-turnover', 'A|0|0', /馆藏册数不能小于 1/)
    throws('library-circ-turnover', 'A|100|-1', /年借阅册次不能小于 0/)
    throws('library-circ-turnover', 'A|1|1\nA|2|2', /分类重复/)
    throws('library-circ-turnover', 'A|1.5|1', /馆藏册数必须是整数/)
    throws('library-circ-turnover', 'A|100', /需要 3 个字段/)
    throws('library-circ-turnover', '', /不能为空/)

    /* 30. 借阅逾期率分析 */
    check('library-circ-overdue', byId.get('library-circ-overdue').sample, inc(['借阅逾期率分析（共 4 类；借阅 17200 册次，逾期 1355 册次）', '整体逾期率：7.88%', '1. 历史：逾期率 15%（90/600）', '2. 科技：逾期率 8%（360/4500）', '3. 文学：逾期率 7.5%（900/12000）', '4. 艺术：逾期率 5%（5/100）', '逾期率最高：历史（15%）；最低：艺术（5%）', '逾期率达到 10%（1 类）：历史']), '示例')
    check('library-circ-overdue', 'A|100|10\nB|100|9', inc(['整体逾期率：9.5%', '1. A：逾期率 10%（10/100）', '2. B：逾期率 9%（9/100）', '逾期率达到 10%（1 类）：A']), '10% 阈值边界')
    check('library-circ-overdue', 'A|10|0\nB|20|0', inc(['整体逾期率：0%', '逾期率最高：A（0%）；最低：A（0%）', '逾期率达到 10%：无']), '全部零逾期')
    throws('library-circ-overdue', 'A|10|11', /逾期册次不能大于 10/)
    throws('library-circ-overdue', 'A|0|0', /借阅册次不能小于 1/)
    throws('library-circ-overdue', 'A|10|0\nA|20|0', /分类重复/)
    throws('library-circ-overdue', 'A|10', /需要 3 个字段/)
    throws('library-circ-overdue', '', /不能为空/)

    /* 31. 借阅高峰时段分析 */
    check('library-circ-peak-slot', byId.get('library-circ-peak-slot').sample, inc(['借阅高峰时段分析（共 6 个时段，合计 740 册次）', '1. 09:00-10:00：160 册次（21.62%，累计 21.62%）', '2. 14:00-15:00：150 册次（20.27%，累计 41.89%）', '3. 15:00-16:00：140 册次（18.92%，累计 60.81%）', '4. 10:00-11:00：120 册次（16.22%，累计 77.03%）', '5. 19:00-20:00：90 册次（12.16%，累计 89.19%）', '6. 08:00-09:00：80 册次（10.81%，累计 100%）', '高峰时段：09:00-10:00（160 册次，占 21.62%）', '累计占比达到 70%：第 4 个时段（10:00-11:00，累计 77.03%）']), '示例')
    check('library-circ-peak-slot', 'A|10\nB|10\nC|5', inc(['1. A：10 册次（40%，累计 40%）', '2. B：10 册次（40%，累计 80%）', '3. C：5 册次（20%，累计 100%）', '高峰时段：A（10 册次，占 40%）', '累计占比达到 70%：第 2 个时段（B，累计 80%）']), '并列按输入先后')
    check('library-circ-peak-slot', 'A|7\nB|3', inc(['累计占比达到 70%：第 1 个时段（A，累计 70%）']), '恰好 70%')
    check('library-circ-peak-slot', '晚高峰|100', inc(['借阅高峰时段分析（共 1 个时段，合计 100 册次）', '高峰时段：晚高峰（100 册次，占 100%）', '累计占比达到 70%：第 1 个时段（晚高峰，累计 100%）']), '单时段')
    throws('library-circ-peak-slot', 'A|10\nA|5', /时段名称重复/)
    throws('library-circ-peak-slot', 'A|0', /借阅册次不能小于 1/)
    throws('library-circ-peak-slot', '甲'.repeat(31) + '|1', /时段名称过长/)
    throws('library-circ-peak-slot', Array.from({ length: 25 }, function (_, i) { return (i + 1) + '|1' }).join('\n'), /最多 24 行/)
    throws('library-circ-peak-slot', 'A', /需要 2 个字段/)
    throws('library-circ-peak-slot', '', /不能为空/)

    /* 32. 读者活跃分层 */
    check('library-circ-reader-tier', byId.get('library-circ-reader-tier').sample, inc(['读者活跃分层（共 7 人，年借阅合计 76 册）', '高频（≥20 册）：2 人（28.57%），借阅 48 册（63.16%）', '  张敏：28 册；周宁：20 册', '一般（5～19 册）：3 人（42.86%），借阅 25 册（32.89%）', '  李雷：12 册；吴迪：8 册；王芳：5 册', '低频（1～4 册）：1 人（14.29%），借阅 3 册（3.95%）', '  赵磊：3 册', '沉睡（0 册）：1 人（14.29%），借阅 0 册（0%）', '  孙悦：0 册']), '示例')
    check('library-circ-reader-tier', 'A|20\nB|19\nC|5\nD|4\nE|1\nF|0', inc(['读者活跃分层（共 6 人，年借阅合计 49 册）', '高频（≥20 册）：1 人（16.67%），借阅 20 册（40.82%）', '  A：20 册', '一般（5～19 册）：2 人（33.33%），借阅 24 册（48.98%）', '  B：19 册；C：5 册', '低频（1～4 册）：2 人（33.33%），借阅 5 册（10.2%）', '  D：4 册；E：1 册', '沉睡（0 册）：1 人（16.67%），借阅 0 册（0%）', '  F：0 册']), '分层边界 20/19/5/4/1/0')
    check('library-circ-reader-tier', 'A|0\nB|0', inc(['读者活跃分层（共 2 人，年借阅合计 0 册）', '高频（≥20 册）：0 人（0%），借阅 0 册（0%）', '高频（≥20 册）：0 人（0%），借阅 0 册（0%）\n  无', '沉睡（0 册）：2 人（100%），借阅 0 册（0%）\n  A：0 册；B：0 册']), '全部沉睡')
    throws('library-circ-reader-tier', 'A|1\nA|2', /读者重复/)
    throws('library-circ-reader-tier', 'A|100001', /年借阅册数不能大于 100000/)
    throws('library-circ-reader-tier', 'A|-1', /年借阅册数不能小于 0/)
    throws('library-circ-reader-tier', 'A|1.5', /年借阅册数必须是整数/)
    throws('library-circ-reader-tier', 'A', /需要 2 个字段/)
    throws('library-circ-reader-tier', '', /不能为空/)

    /* 33. 零借阅图书排查 */
    check('library-circ-zero-loan', byId.get('library-circ-zero-loan').sample, inc(['零借阅图书排查（共 6 种，馆藏合计 38 册，年借阅合计 51 册次）', '零借阅：3 种（占品种 50%），涉及馆藏 12 册（占馆藏 31.58%）', '零借阅清单（按馆藏册数从多到少）：', '- 人类简史：馆藏 5 册，年借阅 0 册次', '- 活着：馆藏 4 册，年借阅 0 册次', '- 百年孤独：馆藏 3 册，年借阅 0 册次', '低借阅（1～2 次）：2 种', '- 小王子：借阅 2 次，馆藏 6 册', '- 围城：借阅 1 次，馆藏 8 册']), '示例')
    check('library-circ-zero-loan', 'A|5|10\nB|3|2', inc(['零借阅：0 种（占品种 0%），涉及馆藏 0 册（占馆藏 0%）', '零借阅清单（按馆藏册数从多到少）：\n- 无', '低借阅（1～2 次）：1 种', '- B：借阅 2 次，馆藏 3 册']), '无零借阅')
    check('library-circ-zero-loan', 'A|5|0\nB|3|3', inc(['零借阅：1 种（占品种 50%），涉及馆藏 5 册（占馆藏 62.5%）', '- A：馆藏 5 册，年借阅 0 册次', '低借阅（1～2 次）：0 种', '低借阅（1～2 次）：0 种\n- 无']), '无低借阅')
    check('library-circ-zero-loan', 'A|5|0\nB|5|1\nC|5|0', inc(['零借阅：2 种（占品种 66.67%），涉及馆藏 10 册（占馆藏 66.67%）', '- A：馆藏 5 册，年借阅 0 册次\n- C：馆藏 5 册，年借阅 0 册次']), '零借阅并列按输入先后')
    throws('library-circ-zero-loan', 'A|1|0\nA|2|0', /书名重复/)
    throws('library-circ-zero-loan', 'A|0|0', /馆藏册数不能小于 1/)
    throws('library-circ-zero-loan', 'A|1|-1', /借阅册次不能小于 0/)
    throws('library-circ-zero-loan', 'A|1.5|1', /馆藏册数必须是整数/)
    throws('library-circ-zero-loan', 'A|1', /需要 3 个字段/)
    throws('library-circ-zero-loan', '', /不能为空/)

    /* 34. 索书号解析 */
    check('library-callno-parse', byId.get('library-callno-parse').sample, inc(['共解析 2 个索书号', '1. I247.57/1234:2：分类号 I247.57（大类 I：文学），版本号：无，种次号/著者号：1234，卷次：2', '2. TP312.8=2/56：分类号 TP312.8（大类 T：工业技术），版本号：2，种次号/著者号：56，卷次：无']), '示例')
    check('library-callno-parse', 'ｉ２４７．５０ ／ ００１２３ ： ０２', inc(['共解析 1 个索书号', '1. I247.5/123:2：分类号 I247.5（大类 I：文学），版本号：无，种次号/著者号：123，卷次：2']), '全角空格与前导零')
    check('library-callno-parse', 'K825.6=a01/12b', inc(['1. K825.6=A01/12B：分类号 K825.6（大类 K：历史、地理），版本号：A01，种次号/著者号：12B，卷次：无']), '字母版本与字母种次号')
    check('library-callno-parse', 'O1.0/2\nA0001.050/0001', inc(['1. O1/2：分类号 O1（大类 O：数理科学和化学），版本号：无，种次号/著者号：2，卷次：无', '2. A1.05/1：分类号 A1.05（大类 A：马克思主义、列宁主义、毛泽东思想、邓小平理论），版本号：无，种次号/著者号：1，卷次：无']), '小数末尾零与类号前导零')
    throws('library-callno-parse', 'L123/45', /分类字母“L”不在支持的中图法大类内/)
    throws('library-callno-parse', 'W1/2', /分类字母“W”不在支持的中图法大类内/)
    throws('library-callno-parse', 'M1/2', /分类字母“M”不在支持的中图法大类内/)
    throws('library-callno-parse', 'Y1/2', /分类字母“Y”不在支持的中图法大类内/)
    throws('library-callno-parse', 'I247.57', /格式无效/)
    throws('library-callno-parse', 'I247.57/', /格式无效/)
    throws('library-callno-parse', 'I247.57/0', /种次号\/著者号不能为 0/)
    throws('library-callno-parse', 'I247.57/123:0', /卷次必须为大于 0 的整数/)
    throws('library-callno-parse', 'T1234567890123/1', /格式无效/)
    throws('library-callno-parse', '长'.repeat(65), /过长，最多 64 个字符/)
    throws('library-callno-parse', 'I1/1\nL2/2', /第 2 行索书号分类字母“L”/)
    throws('library-callno-parse', Array.from({ length: 501 }, function (_, i) { return 'I1/' + (i + 1) }).join('\n'), /最多 500 行/)
    throws('library-callno-parse', '', /不能为空/)

    /* 35. 索书号规范化 */
    check('library-callno-normalize', byId.get('library-callno-normalize').sample, inc(['共 3 行，规范化成功 3 行，去重后 2 个索书号', 'I247.5/123:2', 'TP312.8=2/56', '去重移除：1 行']), '示例')
    check('library-callno-normalize', 'K825.6 = 0076 / 00012', inc(['去重后 1 个索书号\nK825.6=76/12\n去重移除：0 行']), '纯数字版本前导零')
    check('library-callno-normalize', 'K825.6=a01/12B', inc(['K825.6=A01/12B']), '字母版本保留内部零并大写')
    check('library-callno-normalize', 'I247.57/1\nｉ２４７．５７ ／ ００１', inc(['共 2 行，规范化成功 2 行，去重后 1 个索书号', 'I247.57/1\n去重移除：1 行']), '规范化后去重')
    throws('library-callno-normalize', 'I247.5/1\nL2/2', /第 2 行索书号分类字母“L”/)
    throws('library-callno-normalize', 'I247.5/1\nI2', /第 2 行索书号格式无效/)
    throws('library-callno-normalize', Array.from({ length: 1001 }, function (_, i) { return 'I1/' + (i + 1) }).join('\n'), /最多 1000 行/)
    throws('library-callno-normalize', '  ', /不能为空/)

    /* 36. 索书号排序 */
    check('library-callno-sort', byId.get('library-callno-sort').sample, inc(['共排序 6 条图书记录', '1. I247.5/1234 | 活着', '2. I247.57/1234 | 三体（上）', '3. I247.57/1234:2 | 三体（下）', '4. I247.57/1234:10 | 三体（卷十）', '5. TP312/56 | C 语言', '6. TP312.8=2/56 | Java 编程']), '示例')
    check('library-callno-sort', 'TP312.8=10/2|X\nTP312.8=2/10|Y\nTP312.8=2/2|Z\nTP312.8=A/2|W\nTP312.8/99|V', function (out) {
      const order = ['TP312.8/99 | V', 'TP312.8=2/2 | Z', 'TP312.8=2/10 | Y', 'TP312.8=10/2 | X', 'TP312.8=A/2 | W']
      let last = -1
      return order.every(function (s) { const p = out.indexOf(s); if (p <= last) return false; last = p; return true })
    }, '版本与种次号次序')
    check('library-callno-sort', 'Z1/1|Z\nA1/1|A\nT1/1|T\nTB1/1|TB\nTP1/1|TP', function (out) {
      const order = ['A1/1 | A', 'T1/1 | T', 'TB1/1 | TB', 'TP1/1 | TP', 'Z1/1 | Z']
      let last = -1
      return order.every(function (s) { const p = out.indexOf(s); if (p <= last) return false; last = p; return true })
    }, '分类字母次序')
    check('library-callno-sort', 'I1/1|B\nI1/1|A', inc(['1. I1/1 | B', '2. I1/1 | A']), '同键保持输入先后')
    throws('library-callno-sort', 'I1/1|A\nL1/1|B', /第 2 行索书号分类字母“L”/)
    throws('library-callno-sort', 'I1/1|', /第 2 个字段不能为空/)
    throws('library-callno-sort', 'I1/1|A|多余', /需要 2 个字段/)
    throws('library-callno-sort', '', /不能为空/)

    /* 37. 错架检测 */
    check('library-shelf-misplace', byId.get('library-shelf-misplace').sample, inc(['错架检测（共 5 条，发现 1 处相邻逆序）', '- 第 4 项《三体（下）》（I247.57/1234:2）小于前一项第 3 项《C 语言》（TP312/56）', '正确排序清单：', '1. I247.5/1234 | 活着', '2. I247.57/1234 | 三体（上）', '3. I247.57/1234:2 | 三体（下）', '4. I247.57/1234:10 | 三体（卷十）', '5. TP312/56 | C 语言']), '示例')
    check('library-shelf-misplace', 'I247.5/1234|活着\nI247.57/1234|三体（上）\nI247.57/1234:2|三体（下）\nI247.57/1234:10|三体（卷十）\nTP312/56|C 语言', function (out) { return out.indexOf('错架检测（共 5 条，未发现相邻逆序）') >= 0 && out.indexOf('小于前一项') < 0 }, '顺序正确')
    check('library-shelf-misplace', 'I1/1:1|甲\nI1/1:1|乙', inc(['未发现相邻逆序', '1. I1/1:1 | 甲', '2. I1/1:1 | 乙']), '相同索书号不算错架')
    check('library-shelf-misplace', 'TP1/1|A\nI2/1|B\nI1/1|C', inc(['发现 2 处相邻逆序', '- 第 2 项《B》（I2/1）小于前一项第 1 项《A》（TP1/1）', '- 第 3 项《C》（I1/1）小于前一项第 2 项《B》（I2/1）', '正确排序清单：\n1. I1/1 | C\n2. I2/1 | B\n3. TP1/1 | A']), '多处逆序')
    throws('library-shelf-misplace', 'I1/1|A', /至少需要 2 行/)
    throws('library-shelf-misplace', 'I1/1|A\nL1/1|B', /第 2 行索书号分类字母“L”/)
    throws('library-shelf-misplace', 'I1/1|A\nI2/2|', /第 2 行第 2 个字段不能为空/)
    throws('library-shelf-misplace', 'I1/1|A|多余\nI2/1|B|多余', /需要 2 个字段/)
    throws('library-shelf-misplace', '', /不能为空/)

    /* 38. 书架清单去重合并 */
    check('library-shelf-list-merge', byId.get('library-shelf-list-merge').sample, inc(['书架清单合并完成：输入 4 行，合并为 3 种，总册数 11 册，合并重复记录 1 行', '1. I247.5/1234 | 活着 | 余华 | 3 册', '2. I247.57/1234 | 三体（上） | 刘慈欣 | 6 册', '3. TP312/56 | C 语言 | 谭浩强 | 2 册']), '示例')
    check('library-shelf-list-merge', 'A书|甲|I1/1|2\nB书|乙|I1/2|3', inc(['输入 2 行，合并为 2 种，总册数 5 册，合并重复记录 0 行', '1. I1/1 | A书 | 甲 | 2 册', '2. I1/2 | B书 | 乙 | 3 册']), '无重复')
    check('library-shelf-list-merge', 'A书|甲|I1/1|2\nA书|甲|i1/01|3\nA书|甲|I1/1|4', inc(['输入 3 行，合并为 1 种，总册数 9 册，合并重复记录 2 行', '1. I1/1 | A书 | 甲 | 9 册']), '规范化后合并')
    check('library-shelf-list-merge', 'A书|甲|I1/1|2\nA书|甲|I2/1|3', inc(['合并为 2 种，总册数 5 册', '1. I1/1 | A书 | 甲 | 2 册', '2. I2/1 | A书 | 甲 | 3 册']), '同书名不同索书号不合并')
    throws('library-shelf-list-merge', 'A书|甲|I1/1|2\nA书|乙|I1/1|3', /作者不一致/)
    throws('library-shelf-list-merge', 'A书|甲|I1/1|0', /册数不能小于 1/)
    throws('library-shelf-list-merge', 'A书|甲|I1/1|100001', /册数不能大于 100000/)
    throws('library-shelf-list-merge', 'A书|甲|I1/1|2\nA书|甲|L1/1|2', /第 2 行索书号分类字母“L”/)
    throws('library-shelf-list-merge', 'A书|甲|I1/1', /需要 4 个字段/)
    throws('library-shelf-list-merge', '', /不能为空/)

    /* 39. 排架长度测算 */
    check('library-shelf-length', byId.get('library-shelf-length').sample, inc(['排架长度测算（每层宽 900 mm，共 5 层，总容量 4500 mm）', '图书合计：15 册（3 条记录），并排总厚度 690 mm', '所需层数：3 层（可排下，空余 2 层）', '层内空隙：2010 mm；含空层的总剩余空间：3810 mm', '- 三体：6 册 × 45 mm = 270 mm，需 1 层（层内余 630 mm）']), '示例')
    check('library-shelf-length', '900|1\nA|10|90', inc(['所需层数：1 层（可排下，空余 0 层）', '层内空隙：0 mm；含空层的总剩余空间：0 mm', '- A：10 册 × 90 mm = 900 mm，需 1 层（层内余 0 mm）']), '恰好排满一层')
    check('library-shelf-length', '900|3\nA|25|100', inc(['所需层数：3 层（可排下，空余 0 层）', '层内空隙：200 mm；含空层的总剩余空间：200 mm', '- A：25 册 × 100 mm = 2500 mm，需 3 层（层内余 200 mm）']), '单行跨多层')
    check('library-shelf-length', '900|2\nA|1|500\nB|1|500\nC|1|500', inc(['所需层数：3 层（放不下，超出 1 层）', '层内空隙：1200 mm；需增加容量：900 mm（增加 1 层）']), '超出层数')
    check('library-shelf-length', '100|1\nA|3|30.5', inc(['并排总厚度 91.5 mm', '层内空隙：8.5 mm；含空层的总剩余空间：8.5 mm', '- A：3 册 × 30.5 mm = 91.5 mm，需 1 层（层内余 8.5 mm）']), '小数厚度')
    check('library-shelf-length', '100|2\nA|1|50\nA|1|50', inc(['图书合计：2 册（2 条记录），并排总厚度 100 mm', '所需层数：2 层（可排下，空余 0 层）']), '同名按行分别占层')
    throws('library-shelf-length', '0|1\nA|1|10', /每层宽度不能小于 1/)
    throws('library-shelf-length', '900|101\nA|1|10', /层数不能大于 100/)
    throws('library-shelf-length', '900|1', /至少需要 1 行图书记录/)
    throws('library-shelf-length', '900|1\nA|0|10', /册数不能小于 1/)
    throws('library-shelf-length', '900|1\nA|1|0.05', /单册厚度不能小于 0.1/)
    throws('library-shelf-length', '900|1\nA|1|1000.1', /单册厚度不能大于 1000/)
    throws('library-shelf-length', '900|1\nA|1.5|10', /册数必须是整数/)
    throws('library-shelf-length', '900|1|2\nA|1|10', /需要 2 个字段/)
    throws('library-shelf-length', '900|1\nA|1', /需要 3 个字段/)
    throws('library-shelf-length', '', /不能为空/)

    /* 40. 馆藏排架分类统计 */
    check('library-shelf-class-stats', byId.get('library-shelf-class-stats').sample, inc(['馆藏排架分类统计（共 5 条记录，覆盖 3 个大类）', '1. I 文学：3 条（60%），索书号范围 I247.5/1234 ～ I247.57/1234:2', '2. K 历史、地理：1 条（20%），索书号范围 K825.6=76/12 ～ K825.6=76/12', '3. T 工业技术：1 条（20%），索书号范围 TP312/56 ～ TP312/56', '未覆盖大类（19 个）：A、B、C、D、E、F、G、H、J、N、O、P、Q、R、S、U、V、X、Z']), '示例')
    check('library-shelf-class-stats', 'I1/1|A\nI2/2|B', inc(['共 2 条记录，覆盖 1 个大类', '1. I 文学：2 条（100%），索书号范围 I1/1 ～ I2/2', '未覆盖大类（21 个）：A、B、C、D、E、F、G、H、J、K、N、O、P、Q、R、S、T、U、V、X、Z']), '单大类')
    check('library-shelf-class-stats', 'TP1/1|A\nTU2/2|B\nT3/3|C', inc(['1. T 工业技术：3 条（100%），索书号范围 T3/3 ～ TU2/2']), 'T 类合并与范围')
    check('library-shelf-class-stats', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'X', 'Z'].map(function (c, i) { return c + '1/' + (i + 1) + '|书' + i }).join('\n'), inc(['共 22 条记录，覆盖 22 个大类', '未覆盖大类：无']), '覆盖全部 22 个大类')
    throws('library-shelf-class-stats', 'I1/1|A\nL1/1|B', /第 2 行索书号分类字母“L”/)
    throws('library-shelf-class-stats', 'I1/1|', /第 2 个字段不能为空/)
    throws('library-shelf-class-stats', 'I1/1', /需要 2 个字段/)
    throws('library-shelf-class-stats', '', /不能为空/)

    if (errors.length) {
      console.error('library.js 自测失败：' + errors.length + ' 项')
      errors.forEach(function (e) { console.error(' - ' + e) })
      if (typeof process !== 'undefined') process.exitCode = 1
      return
    }
    console.log('library.js 自测通过：' + local.length + ' 个工具，' + passed + ' 项断言（含全部示例与边界）')
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) selfTest()
})()
