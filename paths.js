/*
 * paths.js - 15 个本地文件路径清单处理工具（dev）
 * 注册方式与 json-utils.js 一致：依赖全局 add(id, cat, name, desc, sample, actions)。
 * 纯文本处理：输入是“每行一条路径”的清单，只做字符串分析，不读写任何用户文件。
 * 校验：输入最多 5000 行、单行最多 2000 字符、拒绝控制字符；输出最多 400 行。
 * 分组一律使用 Map/Set（键可为 __proto__、constructor 等），防止原型污染。
 * 自测：node paths.js
 */
;(function (root) {
  'use strict'

  // 浏览器里用宿主全局 add 注册；Node 下收集到 collected 供自测
  var collected = {}
  var add = typeof root.add === 'function' ? root.add : function (id, cat, name, desc, sample, actions) {
    collected[id] = { cat: cat, name: name, desc: desc, sample: sample, actions: actions }
  }

  /* ---------- 输入校验 ---------- */

  var MAX_LINES = 5000 // 输入行数上限
  var MAX_LINE = 2000  // 单行字符上限
  var OUT_MAX = 400    // 输出行数上限

  function splitLines(s) {
    var text = String(s == null ? '' : s).replace(/^\uFEFF/, '')
    var lines = text.length ? text.split(/\r\n|\r|\n/) : []
    if (lines.length > MAX_LINES) throw Error('输入超过 ' + MAX_LINES + ' 行，请分批处理')
    return lines
  }

  function checkLine(t) {
    if (t.length > MAX_LINE) throw Error('单行超过 ' + MAX_LINE + ' 字符，疑似粘贴错误')
    if (/[\u0000-\u001f\u007f]/.test(t)) throw Error('路径包含控制字符：' + t.slice(0, 30))
    return t
  }

  // 提取非空路径行（每行一条路径）
  function list(s) {
    var out = []
    for (var line of splitLines(s)) {
      var t = line.trim()
      if (!t) continue
      out.push(checkLine(t))
    }
    if (!out.length) throw Error('请输入路径清单，每行一条')
    return out
  }

  // 带首行参数的输入：返回 { first, items }
  function headed(s, what) {
    var lines = splitLines(s)
    if (!lines.length || !lines[0].trim()) throw Error('首行填写' + what + '，其余行填写路径清单')
    var first = lines[0].trim()
    if (first.length > MAX_LINE) throw Error('首行超过 ' + MAX_LINE + ' 字符')
    var rest = []
    for (var line of lines.slice(1)) {
      var t = line.trim()
      if (!t) continue
      rest.push(checkLine(t))
    }
    if (!rest.length) throw Error('首行之后请至少填写一条路径')
    return { first: first, items: rest }
  }

  /* ---------- 路径解析（纯文本，兼容 / 与 \） ---------- */

  // 拆成 { root, segs }：root 为 ''、'/' 或 'C:/'；segs 为去掉空段与“.”后的各层名称
  function parse(p) {
    var rest = p, root = ''
    var m = /^([A-Za-z]:)[\\/](.*)$/.exec(rest)
    var unc = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)(?:[\\/]|$)/.exec(rest)
    if (unc) { root = '//' + unc[1] + '/' + unc[2] + '/'; rest = rest.slice(unc[0].length) }
    else if (m) { root = m[1] + '/'; rest = m[2] }
    else if (/^[A-Za-z]:$/.test(rest)) { root = rest + '/'; rest = '' }
    else if (/^[\\/]/.test(rest)) { root = '/'; rest = rest.slice(1) }
    var segs = rest.split(/[\\/]+/).filter(function (x) { return x && x !== '.' })
    return { root: root, segs: segs }
  }

  var isDirLine = function (t) { return /[\\/]$/.test(t) } // 行尾分隔符 → 目录标记
  var segsOf = function (t) { return parse(t).segs }
  var baseOf = function (t) { var s = segsOf(t); return s.length ? s[s.length - 1] : '' }
  var normKey = function (t) { var r = parse(t); return r.root + r.segs.join('/') }
  var dirKey = function (t) { var r = parse(t); return r.root + r.segs.slice(0, -1).join('/') }
  var extOf = function (name) { var i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : '' }
  var fmtExt = function (ext) { return ext ? '.' + ext : '（无扩展名）' }

  // 排序：数字按数值比较（file2 < file10），忽略大小写
  var coll
  try { coll = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' }) }
  catch (e) { coll = null }
  var cmp = function (a, b) {
    if (coll) return coll.compare(a, b)
    return a < b ? -1 : a > b ? 1 : 0
  }

  /* ---------- 输出限制 ---------- */

  function limited(lines) {
    if (lines.length <= OUT_MAX) return lines.join('\n')
    return lines.slice(0, OUT_MAX).join('\n') + '\n… 输出超过 ' + OUT_MAX + ' 行，仅显示前 ' + OUT_MAX + ' 行（共 ' + lines.length + ' 行）'
  }

  /* ========== 1. path-tree 目录树 ========== */

  function treeNode() { return { dirs: new Map(), files: new Set() } }

  function buildTree(items) {
    var root = treeNode()
    for (var t of items) {
      var dir = isDirLine(t), segs = segsOf(t)
      if (!segs.length) continue // 仅有根（如“/”）
      var node = root
      for (var i = 0; i < segs.length - 1; i++) {
        var k = segs[i]
        if (node.files.has(k)) throw Error('同一名称既是文件又是目录：' + segs.slice(0, i + 1).join('/'))
        if (!node.dirs.has(k)) node.dirs.set(k, treeNode())
        node = node.dirs.get(k)
      }
      var last = segs[segs.length - 1], name = segs.join('/')
      if (dir) {
        if (node.files.has(last)) throw Error('同一名称既是文件又是目录：' + name)
        if (!node.dirs.has(last)) node.dirs.set(last, treeNode())
      } else {
        if (node.dirs.has(last)) throw Error('同一名称既是文件又是目录：' + name)
        node.files.add(last)
      }
    }
    return root
  }

  function renderTree(node, prefix, out, withCount) {
    var items = []
    for (var d of node.dirs) items.push([d[0], d[1], true])
    for (var f of node.files) items.push([f, null, false])
    items.sort(function (a, b) { return a[2] !== b[2] ? (a[2] ? -1 : 1) : cmp(a[0], b[0]) })
    items.forEach(function (item, i) {
      var name = item[0], dir = item[1], isDir = item[2]
      var last = i === items.length - 1
      out.push(prefix + (last ? '└── ' : '├── ') + name + (isDir ? '/' : '') + (withCount && isDir ? '（' + dir.files.size + ' 个文件）' : ''))
      if (isDir) renderTree(dir, prefix + (last ? '    ' : '│   '), out, withCount)
    })
  }

  add('path-tree', 'dev', '目录树', '由路径清单生成目录树，支持以 / 结尾的目录行',
    'src/main.js\nsrc/lib/util.js\nsrc/lib/core.js\ndocs/说明.md\nREADME.md', {
    '树视图': function (s) {
      var out = []
      renderTree(buildTree(list(s)), '', out, false)
      return limited(out)
    },
    '带计数': function (s) {
      var out = []
      renderTree(buildTree(list(s)), '', out, true)
      return limited(out)
    }
  })

  /* ========== 2. path-stats 清单统计 ========== */

  add('path-stats', 'dev', '清单统计', '统计路径总数、目录数、扩展名种数与最大深度',
    'src/app.js\nsrc/lib/util.js\ndocs/指南.md\nlogo.png\nREADME', {
    '统计': function (s) {
      var items = list(s)
      var files = 0, dirs = 0, maxDepth = 0, maxName = '', maxLen = -1
      var exts = new Map(), dirSet = new Set()
      for (var t of items) {
        var segs = segsOf(t)
        if (!segs.length) continue
        if (isDirLine(t)) dirs++
        else {
          files++
          var e = extOf(segs[segs.length - 1])
          exts.set(e, (exts.get(e) || 0) + 1)
        }
        if (segs.length > maxDepth) maxDepth = segs.length
        var k = dirKey(t)
        if (k) dirSet.add(k)
        var n = segs[segs.length - 1]
        if ([...n].length > maxLen) { maxLen = [...n].length; maxName = n }
      }
      var extList = [...exts.keys()].sort(cmp)
      var shown = extList.slice(0, 8).map(fmtExt).join('、') + (extList.length > 8 ? '…等' : '')
      return [
        '路径：' + items.length + ' 条（文件 ' + files + '，目录 ' + dirs + '）',
        '不同目录：' + dirSet.size + ' 个',
        '最大深度：' + maxDepth + ' 层',
        '扩展名：' + exts.size + ' 种' + (shown ? '（' + shown + '）' : ''),
        maxName ? '最长名称：' + maxName + '（' + maxLen + ' 字符）' : ''
      ].filter(Boolean).join('\n')
    },
    '深度分布': function (s) {
      var items = list(s)
      var byDepth = new Map()
      for (var t of items) {
        var d = segsOf(t).length
        byDepth.set(d, (byDepth.get(d) || 0) + 1)
      }
      if (!byDepth.size) return '未发现有效路径'
      var out = []
      for (var d2 of [...byDepth.keys()].sort(function (a, b) { return a - b }))
        out.push(d2 + ' 层：' + byDepth.get(d2) + ' 条')
      return limited(out)
    }
  })

  /* ========== 3. path-ext 扩展名分组 ========== */

  function fileLines(s) {
    var items = list(s).filter(function (t) { return !isDirLine(t) })
    if (!items.length) throw Error('未发现文件行（以 / 结尾的目录行已被跳过）')
    return items
  }

  function extGroups(items) {
    var groups = new Map()
    for (var t of items) {
      var e = extOf(baseOf(t))
      if (!groups.has(e)) groups.set(e, [])
      groups.get(e).push(t)
    }
    return groups
  }

  add('path-ext', 'dev', '扩展名分组', '按扩展名分组列出路径，或输出带条形的排名',
    'src/app.js\nsrc/lib/util.js\nsrc/style.css\ndocs/指南.md\nlogo.png\nREADME', {
    '分组': function (s) {
      var groups = extGroups(fileLines(s))
      var sorted = [...groups].sort(function (a, b) { return b[1].length - a[1].length || cmp(a[0], b[0]) })
      var out = []
      for (var g of sorted) {
        out.push(fmtExt(g[0]) + '（' + g[1].length + ' 个）')
        for (var p of g[1]) out.push('  ' + p)
      }
      return limited(out)
    },
    '排名': function (s) {
      var items = fileLines(s)
      var groups = extGroups(items)
      var total = items.length, max = Math.max(...[...groups.values()].map(function (a) { return a.length }))
      var sorted = [...groups].sort(function (a, b) { return b[1].length - a[1].length || cmp(a[0], b[0]) })
      var out = sorted.map(function (g) {
        return fmtExt(g[0]).padEnd(10) + String(g[1].length).padStart(3) + ' 个  ' +
          '█'.repeat(Math.max(1, Math.round(g[1].length / max * 12))) + ' ' + Math.round(g[1].length / total * 100) + '%'
      })
      return limited(out)
    }
  })

  /* ========== 4. path-dirs 目录清单 ========== */

  add('path-dirs', 'dev', '目录清单', '提取各目录及其文件数，或去重后的目录行',
    'src/app.js\nsrc/lib/util.js\nsrc/lib/core.js\ndocs/指南.md\nREADME', {
    '计数清单': function (s) {
      var groups = new Map()
      for (var t of list(s)) {
        if (isDirLine(t)) {
          var k0 = normKey(t)
          if (!groups.has(k0)) groups.set(k0, 0)
          continue
        }
        var k = dirKey(t)
        groups.set(k, (groups.get(k) || 0) + 1)
      }
      var sorted = [...groups].sort(function (a, b) { return b[1] - a[1] || cmp(a[0], b[0]) })
      var out = sorted.map(function (g) {
        return (g[0] ? g[0] + '/' : '（顶层）') + '  ' + g[1] + ' 个文件'
      })
      return limited(out)
    },
    '去重目录': function (s) {
      var set = new Set()
      for (var t of list(s)) {
        var k = dirKey(t)
        if (k) set.add(k)
        if (isDirLine(t)) { var d = normKey(t); if (d) set.add(d) }
      }
      if (!set.size) return '未发现目录'
      return limited([...set].sort(cmp))
    }
  })

  /* ========== 5. path-depth 深度分层 ========== */

  add('path-depth', 'dev', '深度分层', '按路径层级深度分层列出，或只看最深一层',
    'a.txt\nsrc/b.js\nsrc/lib/c.js\nsrc/lib/core/d.js', {
    '分层列出': function (s) {
      var groups = new Map()
      for (var t of list(s)) {
        var d = segsOf(t).length
        if (!groups.has(d)) groups.set(d, [])
        groups.get(d).push(t)
      }
      var out = []
      for (var d2 of [...groups.keys()].sort(function (a, b) { return a - b })) {
        out.push('【' + d2 + ' 层】')
        for (var p of groups.get(d2)) out.push('  ' + p)
      }
      return limited(out)
    },
    '仅最深层': function (s) {
      var groups = new Map(), max = 0
      for (var t of list(s)) {
        var d = segsOf(t).length
        if (!groups.has(d)) groups.set(d, [])
        groups.get(d).push(t)
        if (d > max) max = d
      }
      var arr = groups.get(max) || []
      if (!arr.length) return '未发现有效路径'
      return limited(arr)
    }
  })

  /* ========== 6. path-sort 路径排序 ========== */

  add('path-sort', 'dev', '路径排序', '自然排序（数字按数值），或按扩展名、深度排序',
    'file10.js\nfile2.js\nFile1.js\nsrc/app.js\na.txt', {
    '自然排序': function (s) { return limited([...list(s)].sort(cmp)) },
    '按扩展名': function (s) {
      return limited([...list(s)].sort(function (a, b) {
        var ea = extOf(baseOf(a)), eb = extOf(baseOf(b))
        return cmp(ea, eb) || cmp(baseOf(a), baseOf(b)) || cmp(a, b)
      }))
    },
    '按深度': function (s) {
      return limited([...list(s)].sort(function (a, b) {
        return segsOf(a).length - segsOf(b).length || cmp(a, b)
      }))
    }
  })

  /* ========== 7. path-clean 路径规范化 ========== */

  // 统一分隔符、去除空段与“.”、按文本规则解析“..”，保留目录行结尾
  function normPath(t, sep) {
    var r = parse(t), stack = []
    for (var s of r.segs) {
      if (s === '..') {
        if (stack.length && stack[stack.length - 1] !== '..') stack.pop()
        else if (!r.root) stack.push('..') // 相对路径顶层的 .. 保留
      } else stack.push(s)
    }
    var head = r.root ? r.root.split('/').join(sep) : ''
    return head + stack.join(sep) + (isDirLine(t) && stack.length ? sep : '') || '.'
  }

  add('path-clean', 'dev', '路径规范化', '统一分隔符并解析 .. 与冗余段，或去重',
    '.\\src\\util.js\nsrc/./lib//core.js\nsrc/lib/../lib/core.js\ndocs\\说明.md', {
    '统一为 /': function (s) { return limited(list(s).map(function (t) { return normPath(t, '/') })) },
    '统一为 \\': function (s) { return limited(list(s).map(function (t) { return normPath(t, '\\') })) },
    '去重': function (s) {
      var seen = new Set(), out = []
      for (var t of list(s)) {
        var k = normPath(t, '/')
        if (!seen.has(k)) { seen.add(k); out.push(k) }
      }
      return limited(out)
    }
  })

  /* ========== 8. path-dup 重名分析 ========== */

  add('path-dup', 'dev', '重名分析', '找出不同目录下的同名文件，或完全重复的行',
    '照片/封面.jpg\n备份/封面.jpg\n项目/封面.jpg\n笔记.txt', {
    '重名分组': function (s) {
      var groups = new Map()
      for (var t of list(s)) {
        if (isDirLine(t) || !segsOf(t).length) continue
        var b = baseOf(t)
        if (!groups.has(b)) groups.set(b, [])
        groups.get(b).push(t)
      }
      var dup = [...groups].filter(function (g) { return g[1].length > 1 }).sort(function (a, b) { return cmp(a[0], b[0]) })
      if (!dup.length) return '未发现重名文件'
      var out = []
      for (var g of dup) {
        out.push(g[0] + ' ×' + g[1].length)
        for (var p of g[1]) out.push('  ' + p)
      }
      return limited(out)
    },
    '完全重复': function (s) {
      var groups = new Map()
      for (var t of list(s)) {
        var k = normKey(t)
        groups.set(k, (groups.get(k) || 0) + 1)
      }
      var dup = [...groups].filter(function (g) { return g[1] > 1 }).sort(function (a, b) { return cmp(a[0], b[0]) })
      if (!dup.length) return '未发现完全重复的路径'
      return limited(dup.map(function (g) { return g[0] + ' ×' + g[1] }))
    }
  })

  /* ========== 9. path-dupcase 大小写冲突 ========== */

  // 按忽略大小写的键分组，保留原文；常用于 Windows→Linux 迁移前的检查
  function caseGroups(s, keyOf) {
    var groups = new Map()
    for (var t of list(s)) {
      var k = keyOf(t)
      if (!groups.has(k)) groups.set(k, new Set())
      groups.get(k).add(t)
    }
    var dup = [...groups].filter(function (g) { return g[1].size > 1 }).sort(function (a, b) { return cmp(a[0], b[0]) })
    if (!dup.length) return '未发现大小写冲突'
    var out = []
    for (var g of dup) {
      out.push('▍' + g[0])
      for (var t of g[1]) out.push('  ' + t)
    }
    return limited(out)
  }

  add('path-dupcase', 'dev', '大小写冲突', '检测忽略大小写后相同的路径或文件名（迁移风险）',
    'Docs/README.md\ndocs/readme.md\nIMG/照片.JPG\nimg/照片.jpg', {
    '全路径冲突': function (s) { return caseGroups(s, function (t) { return normKey(t).toLowerCase() }) },
    '文件名冲突': function (s) { return caseGroups(s, function (t) { return baseOf(t).toLowerCase() }) }
  })

  /* ========== 10. path-rel 相对路径 ========== */

  add('path-rel', 'dev', '相对路径', '首行基准目录，把各路径转为相对路径或拼接完整',
    '项目/模块\n项目/模块/工具.js\n项目/其他/文档.md\n项目/模块/子目录/说明.txt', {
    '转相对路径': function (s) {
      var h = headed(s, '基准目录')
      var b = parse(normPath(h.first, '/'))
      var out = h.items.map(function (t) {
        var r = parse(normPath(t, '/'))
        if (r.root.toLowerCase() !== b.root.toLowerCase()) return '（根不同，无法转换）'
        var i = 0
        while (i < b.segs.length && i < r.segs.length && (b.root.length > 1 ? b.segs[i].toLowerCase() === r.segs[i].toLowerCase() : b.segs[i] === r.segs[i])) i++
        var rel = b.segs.slice(i).map(function () { return '..' }).concat(r.segs.slice(i))
        return rel.length ? rel.join('/') : '.'
      })
      return limited(out)
    },
    '拼完整路径': function (s) {
      var h = headed(s, '基准目录')
      var b = parse(normPath(h.first, '/'))
      var out = h.items.map(function (t) {
        var r = parse(t)
        if (r.root) return normPath(t, '/') // 已是绝对路径，仅规范化
        return normPath(b.root + b.segs.concat(r.segs).join('/'), '/')
      })
      return limited(out)
    }
  })

  /* ========== 11. path-filter 关键词筛选 ========== */

  function filterBy(s, keep) {
    var h = headed(s, '关键词')
    var pats = h.first.split('|').map(function (x) { return x.trim() }).filter(Boolean)
    if (!pats.length) throw Error('请至少填写一个关键词')
    function matches(t, p) {
      if (!/[*?]/.test(p)) return t.includes(p)
      let i=0, j=0, star=-1, retry=0
      while (i<t.length) {
        if (p[j]==='*') { star=j++; retry=i }
        else if (p[j]==='?' || p[j]===t[i]) { i++; j++ }
        else if (star>=0) { j=star+1; i=++retry }
        else return false
      }
      while (p[j]==='*') j++
      return j===p.length
    }
    pats=pats.map(p=>p.toLowerCase())
    const out=h.items.filter(t=>{
      const path=t.toLowerCase()
      return pats.some(p=>matches(path,p))===keep
    })
    if (!out.length) return keep ? '未匹配到任何路径' : '全部路径均被排除'
    return limited(out)
  }

  add('path-filter', 'dev', '关键词筛选', '首行关键词或 * ? 通配，多个用 | 分隔',
    '*.js|util\nsrc/app.js\nsrc/lib/util.js\ndocs/指南.md\ntest/util.js', {
    '保留匹配': function (s) { return filterBy(s, true) },
    '排除匹配': function (s) { return filterBy(s, false) }
  })

  /* ========== 12. path-rename 批量改名预览 ========== */

  function renamePreview(s, nameOnly) {
    var h = headed(s, '替换规则（旧|新）')
    var bar = h.first.indexOf('|')
    if (bar < 0) throw Error('首行请用 | 分隔查找与替换内容')
    var old = h.first.slice(0, bar), fresh = h.first.slice(bar + 1)
    if (!old) throw Error('查找内容不能为空')
    var results = h.items.map(function (t) {
      if (!nameOnly) return t.split(old).join(fresh)
      var cut = Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\'))
      if (cut < 0) return t.split(old).join(fresh)
      return t.slice(0, cut + 1) + t.slice(cut + 1).split(old).join(fresh)
    })
    var counts = new Map()
    for (var r of results) {
      var k = normPath(r, '/').toLowerCase()
      counts.set(k, (counts.get(k) || 0) + 1)
    }
    var out = [], changed = 0, conflicts = 0
    h.items.forEach(function (t, idx) {
      var r = results[idx]
      if (r === t) { out.push(t + '（未匹配）'); return }
      changed++
      var bad = counts.get(normPath(r, '/').toLowerCase()) > 1
      if (bad) conflicts++
      out.push(t + ' → ' + r + (bad ? '  ⚠ 与其他路径冲突' : ''))
    })
    out.push('共 ' + h.items.length + ' 条，替换 ' + changed + ' 条，冲突 ' + conflicts + ' 条')
    return limited(out)
  }

  add('path-rename', 'dev', '批量改名预览', '首行 旧|新 规则，预览替换效果并忽略大小写标出冲突，不改动文件',
    '副本|最终\n报告-副本.txt\n报告-副本.md\n照片/风景-副本.jpg\n说明.txt', {
    '整体替换': function (s) { return renamePreview(s, false) },
    '仅文件名': function (s) { return renamePreview(s, true) }
  })

  /* ========== 13. path-flat 扁平化预览 ========== */

  function destinationPreview(items, prefix, renumber) {
    const counts = new Map(), seen = new Map()
    for (const t of items) {
      const key = baseOf(t).toLowerCase()
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    let changed = 0, conflicted = 0
    const out = items.map(t => {
      const b = baseOf(t), key = b.toLowerCase()
      let name = b, warning = ''
      if (renumber) {
        let n = seen.get(key) || 0
        if (n) {
          const dot = b.lastIndexOf('.') > 0 ? b.lastIndexOf('.') : b.length
          do { name = b.slice(0,dot) + '_' + (++n) + b.slice(dot) }
          while (counts.has(name.toLowerCase()))
          counts.set(name.toLowerCase(), 1)
          changed++
        }
        seen.set(key, n || 1)
      } else if (counts.get(key) > 1) {
        conflicted++
        warning = prefix ? '  ⚠ 与其他文件重名' : '  ⚠ 重名冲突'
      }
      return t + ' → ' + prefix + name + warning
    })
    out.push('共 ' + items.length + ' 个文件' + (renumber ? '，改名 ' + changed + ' 个' : '，冲突 ' + conflicted + ' 个'))
    return limited(out)
  }

  function flatPreview(s, renumber) {
    return destinationPreview(fileLines(s), '', renumber)
  }

  add('path-flat', 'dev', '扁平化预览', '预览压平到同一目录后的文件名，冲突可自动加序号',
    '照片/风景.jpg\n备份/风景.jpg\n文档/风景.jpg\n说明.md', {
    '预览': function (s) { return flatPreview(s, false) },
    '冲突自动加序号': function (s) { return flatPreview(s, true) }
  })

  /* ========== 14. path-move 移动预览 ========== */

  function movePreview(s, renumber) {
    var h = headed(s, '目标目录')
    var dest = normPath(h.first, '/').replace(/\/+$/, '')
    if (h.first.trim() && !dest) dest = '/' // 目标本身是根目录
    if (!dest) throw Error('目标目录不能为空')
    var files = h.items.filter(t => !isDirLine(t))
    if (!files.length) throw Error('未发现文件行（以 / 结尾的目录行已被跳过）')
    return destinationPreview(files, dest === '/' ? '/' : dest + '/', renumber)
  }

  add('path-move', 'dev', '移动预览', '首行目标目录，预览移动结果并标出同名冲突',
    '归档\n报告/年终.txt\n备份/年终.txt\n照片/风景.jpg', {
    '预览': function (s) { return movePreview(s, false) },
    '冲突自动改名': function (s) { return movePreview(s, true) }
  })

  /* ========== 15. path-parts 路径拆分 ========== */

  add('path-parts', 'dev', '路径拆分', '把每行路径拆成目录、文件名与扩展名三列',
    'src/lib/util.js\ndocs/指南.md\nREADME', {
    '拆分': function (s) {
      return limited(list(s).map(function (t) {
        var segs = segsOf(t)
        if (!segs.length) return '- | ' + t + ' | -'
        var name = segs[segs.length - 1]
        var dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : -1
        return (dirKey(t) || '-') + ' | ' + (dot > 0 ? name.slice(0, dot) : name) + ' | ' + (dot > 0 ? name.slice(dot + 1) : '-')
      }))
    },
    '仅文件名': function (s) {
      return limited(list(s).map(function (t) { return baseOf(t) || t }))
    },
    '仅扩展名': function (s) {
      var arr = fileLines(s).map(function (t) { return fmtExt(extOf(baseOf(t))) })
      return limited(arr)
    }
  })

  /* ========== Node 自测（node paths.js） ========== */

  function selfTest() {
    var passed = 0, failed = 0
    var ids = Object.keys(collected)

    function ok(cond, msg) {
      if (cond) passed++
      else { failed++; console.error('失败：' + msg) }
    }

    function run(id, label, input) {
      var tool = collected[id]
      if (!tool) throw Error('未注册工具：' + id)
      var fn = tool.actions[label]
      if (!fn) throw Error('工具 ' + id + ' 缺少按钮：' + label)
      return fn(input)
    }

    function expectThrow(id, label, input, re, msg) {
      try { run(id, label, input); ok(false, (msg || id) + ' 应报错但没有') }
      catch (err) { ok(re.test(err.message), (msg || id) + ' 错误信息不符：' + err.message) }
    }

    // 结构检查
    ok(ids.length === 15, '应注册 15 个工具，实际 ' + ids.length)
    ok(new Set(ids).size === ids.length, '工具 id 重复')
    ids.forEach(function (id) {
      var t = collected[id]
      ok(/^path-[a-z]+$/.test(id), id + ' id 前缀格式')
      ok(t.cat === 'dev', id + ' 分类应为 dev')
      ok(typeof t.name === 'string' && t.name.length <= 8, id + ' 名称过长')
      ok(typeof t.desc === 'string' && t.desc.length > 0 && t.desc.length <= 40, id + ' 描述长度')
      ok(typeof t.sample === 'string' && t.sample.indexOf('\n') >= 0, id + ' 示例应为多行')
      var labels = Object.keys(t.actions)
      ok(labels.length >= 1 && labels.length <= 3, id + ' 按钮数量应为 1–3，实际 ' + labels.length)
      labels.forEach(function (label) {
        ok(typeof t.actions[label] === 'function', id + '/' + label + ' 应为函数')
        ok(/[\u4e00-\u9fff]/.test(label), id + '/' + label + ' 按钮名应为中文')
      })
    })

    // 每个按钮用自带示例应产出非空、无异常值的文本
    ids.forEach(function (id) {
      var t = collected[id]
      Object.keys(t.actions).forEach(function (label) {
        try {
          var r = t.actions[label](t.sample)
          ok(typeof r === 'string' && r.trim() !== '', id + '/' + label + ' 示例输出为空')
          ok(!/NaN|undefined|\[object/.test(r), id + '/' + label + ' 输出含异常值：' + r)
        } catch (err) {
          ok(false, id + '/' + label + ' 示例异常：' + err.message)
        }
      })
    })

    // 目录树
    var tree = run('path-tree', '树视图', 'src/main.js\nsrc/lib/util.js\nREADME.md')
    ok(tree.indexOf('src/') >= 0 && tree.indexOf('util.js') >= 0 && /├──|└──/.test(tree), 'path-tree 树形输出')
    ok(!/\.js\/$/m.test(tree), 'path-tree 文件行不应带斜杠')
    ok(run('path-tree', '带计数', 'src/a.js\nsrc/b.js').indexOf('（2 个文件）') >= 0, 'path-tree 目录计数')
    expectThrow('path-tree', '树视图', 'a/x.js\na', /既是文件又是目录/, 'path-tree 文件目录冲突')

    // 清单统计
    var st = run('path-stats', '统计', 'src/app.js\nsrc/lib/util.js\ndocs/指南.md\nlogo.png')
    ok(st.indexOf('路径：4 条') >= 0 && st.indexOf('最大深度：3 层') >= 0, 'path-stats 统计')
    ok(run('path-stats', '深度分布', 'a.txt\nsrc/b.js\nsrc/lib/c.js').indexOf('2 层：1 条') >= 0, 'path-stats 深度分布')

    // 扩展名分组
    ok(run('path-ext', '分组', 'a.js\nb.js\nc.md').indexOf('.js（2 个）') >= 0, 'path-ext 分组')
    var rank = run('path-ext', '排名', 'a.js\nb.js\nc.md')
    ok(rank.indexOf('.js') === 0 && rank.indexOf('2 个') >= 0 && rank.indexOf('33%') >= 0, 'path-ext 排名')

    // 目录清单
    var dirs = run('path-dirs', '计数清单', 'src/a.js\nsrc/b.js\nc.js')
    ok(dirs.indexOf('src/  2 个文件') >= 0 && dirs.indexOf('（顶层）  1 个文件') >= 0, 'path-dirs 计数清单')
    ok(run('path-dirs', '去重目录', 'src/a.js\nsrc/b.js\nc.js') === 'src', 'path-dirs 去重目录')

    // 深度分层
    var depth = run('path-depth', '分层列出', 'a.txt\nsrc/b.js\nsrc/lib/c.js')
    ok(depth.indexOf('【1 层】') >= 0 && depth.indexOf('【3 层】') >= 0, 'path-depth 分层')
    ok(run('path-depth', '仅最深层', 'a.txt\nsrc/b.js\nsrc/lib/c.js') === 'src/lib/c.js', 'path-depth 最深层')

    // 路径排序
    var nat = run('path-sort', '自然排序', 'file10.js\nfile2.js\nFile1.js')
    ok(nat.indexOf('File1.js') < nat.indexOf('file2.js') && nat.indexOf('file2.js') < nat.indexOf('file10.js'), 'path-sort 自然排序')
    var byExt = run('path-sort', '按扩展名', 'b.js\na.txt\na.js')
    ok(byExt.indexOf('a.js') < byExt.indexOf('b.js') && byExt.indexOf('b.js') < byExt.indexOf('a.txt'), 'path-sort 按扩展名')
    var byDepth = run('path-sort', '按深度', 'src/a.js\nb.js\nsrc/lib/c.js')
    ok(byDepth.indexOf('b.js') === 0, 'path-sort 按深度')

    // 路径规范化
    var cleaned = run('path-clean', '统一为 /', '.\\src\\util.js\nsrc/./lib//core.js\na/b/../c.js')
    ok(cleaned.split('\n').join(' ') === 'src/util.js src/lib/core.js a/c.js', 'path-clean 统一分隔符')
    ok(run('path-clean', '统一为 \\', 'src/lib/a.js') === 'src\\lib\\a.js', 'path-clean 反斜杠')
    ok(run('path-clean', '统一为 /', '归档/').indexOf('归档/') >= 0, 'path-clean 保留目录结尾')
    ok(run('path-clean', '去重', 'a.js\nA/a.js\na.js') === 'a.js\nA/a.js', 'path-clean 去重')

    // 重名分析
    var dup = run('path-dup', '重名分组', '照片/封面.jpg\n备份/封面.jpg\n其他.txt')
    ok(dup.indexOf('封面.jpg ×2') >= 0 && dup.indexOf('备份/封面.jpg') >= 0, 'path-dup 重名分组')
    ok(run('path-dup', '重名分组', '唯一.txt') === '未发现重名文件', 'path-dup 无重名提示')
    ok(run('path-dup', '完全重复', 'a.js\na.js\nb.js').indexOf('a.js ×2') >= 0, 'path-dup 完全重复')

    // 大小写冲突
    var cs = run('path-dupcase', '全路径冲突', 'Docs/README.md\ndocs/readme.md\n其他.txt')
    ok(cs.indexOf('Docs/README.md') >= 0 && cs.indexOf('docs/readme.md') >= 0, 'path-dupcase 全路径冲突')
    ok(run('path-dupcase', '全路径冲突', 'a.js\nb.js') === '未发现大小写冲突', 'path-dupcase 无冲突提示')
    ok(run('path-dupcase', '文件名冲突', '甲/封面.jpg\n乙/封面.JPG').indexOf('封面.jpg') >= 0, 'path-dupcase 文件名冲突')

    // 相对路径
    var rel = run('path-rel', '转相对路径', '项目/模块\n项目/模块/工具.js\n项目/其他/文档.md')
    ok(rel === '工具.js\n../其他/文档.md', 'path-rel 相对路径')
    ok(run('path-rel', '转相对路径', '/usr\n/usr/local/bin/tool') === 'local/bin/tool', 'path-rel 绝对路径')
    ok(run('path-rel', '拼完整路径', '基础\n../x.js\ny/a.js') === 'x.js\n基础/y/a.js', 'path-rel 拼接')
    ok(run('path-rel', '转相对路径', 'C:/工作\nD:/其他.txt') === '（根不同，无法转换）', 'path-rel 根不同提示')

    // 关键词筛选
    ok(run('path-filter', '保留匹配', '*.js\na.js\nb.css') === 'a.js', 'path-filter 通配保留')
    ok(run('path-filter', '排除匹配', 'js\nsrc/a.js\nb.css') === 'b.css', 'path-filter 排除')
    ok(run('path-filter', '保留匹配', '照片*\n照片/a.jpg\n图片/b.png') === '照片/a.jpg', 'path-filter 目录通配')

    // 批量改名预览
    var rn = run('path-rename', '整体替换', '副本|最终\n报告-副本.txt\n照片/风景-副本.jpg\n说明.txt')
    ok(rn.indexOf('报告-副本.txt → 报告-最终.txt') >= 0, 'path-rename 整体替换')
    ok(rn.indexOf('说明.txt（未匹配）') >= 0 && rn.indexOf('共 3 条') >= 0, 'path-rename 汇总')
    var rn2 = run('path-rename', '仅文件名', '旧|新\n目录/文件-旧.js\n文件-旧.js')
    ok(rn2.indexOf('目录/文件-旧.js → 目录/文件-新.js') >= 0 && rn2.indexOf('文件-旧.js → 文件-新.js') >= 0, 'path-rename 仅文件名')
    var rn3 = run('path-rename', '整体替换', 'a|b\n甲/a.js\n甲/b.js')
    ok(rn3.indexOf('甲/a.js → 甲/b.js  ⚠') >= 0 && rn3.indexOf('冲突 1 条') >= 0, 'path-rename 冲突标记')

    // 扁平化预览
    ok(run('path-flat', '预览', '甲/风景.jpg\n乙/风景.jpg\n说明.md').indexOf('⚠ 重名冲突') >= 0, 'path-flat 冲突标记')
    ok(run('path-flat', '冲突自动加序号', '甲/风景.jpg\n乙/风景.jpg').indexOf('乙/风景.jpg → 风景_2.jpg') >= 0, 'path-flat 自动序号')

    // 移动预览
    var mv = run('path-move', '预览', '归档\n报告/年终.txt\n备份/年终.txt')
    ok(mv.indexOf('报告/年终.txt → 归档/年终.txt') >= 0 && mv.indexOf('⚠') >= 0, 'path-move 预览')
    ok(run('path-move', '冲突自动改名', '归档\n报告/年终.txt\n备份/年终.txt').indexOf('备份/年终.txt → 归档/年终_2.txt') >= 0, 'path-move 自动改名')

    // 路径拆分
    ok(run('path-parts', '拆分', 'src/lib/util.js').indexOf('src/lib | util | js') >= 0, 'path-parts 拆分')
    ok(run('path-parts', '拆分', 'README').indexOf('- | README | -') >= 0, 'path-parts 顶层无扩展名')
    ok(run('path-parts', '仅文件名', 'src/a.js') === 'a.js', 'path-parts 文件名')
    ok(run('path-parts', '仅扩展名', 'a.js\nREADME') === '.js\n（无扩展名）', 'path-parts 扩展名')

    // 校验范围
    expectThrow('path-clean', '统一为 /', '', /请输入路径/, '空输入')
    expectThrow('path-clean', '统一为 /', '   \n  ', /请输入路径/, '空白输入')
    expectThrow('path-sort', '自然排序', Array(MAX_LINES + 1).fill('a.js').join('\n'), /超过/, '行数超限')
    expectThrow('path-sort', '自然排序', 'x'.repeat(MAX_LINE + 1), /单行/, '单行超长')
    expectThrow('path-sort', '自然排序', 'a\u0000.js', /控制字符/, '控制字符')
    expectThrow('path-rel', '转相对路径', '项目/工具.js', /至少填写一条/, '缺少路径行')
    expectThrow('path-filter', '保留匹配', '\na.js', /首行填写/, '首行缺失')
    expectThrow('path-rename', '整体替换', 'a.js\nb.js', /\|/, '替换规则缺 |')
    expectThrow('path-rename', '整体替换', '|新\na-旧.js', /查找内容不能为空/, '查找内容为空')

    // 防原型污染：__proto__、constructor 等只当作普通名称
    var protoTree = run('path-tree', '树视图', '__proto__/a.js\nconstructor/b.js')
    ok(protoTree.indexOf('__proto__/') >= 0 && protoTree.indexOf('constructor/') >= 0, '防原型污染：目录树')
    ok(run('path-dup', '重名分组', 'x/__proto__\ny/__proto__').indexOf('__proto__ ×2') >= 0, '防原型污染：重名分组')
    ok(run('path-ext', '排名', '__proto__\nconstructor\na.js').indexOf('（无扩展名）') >= 0, '防原型污染：扩展名')
    ok(run('path-dupcase', '全路径冲突', '__proto__/a.js\n__proto__/a.js') === '未发现大小写冲突', '防原型污染：完全相同不误报')

    if (failed) {
      console.error('paths.js 自测失败：' + failed + ' 项未通过，通过 ' + passed + ' 项')
      process.exitCode = 1
    } else {
      console.log('paths.js 自测通过：' + passed + ' 项断言，' + ids.length + ' 个工具。')
    }
  }

  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) {
    selfTest()
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
