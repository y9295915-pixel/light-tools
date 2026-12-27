/*
 * markdown.js - 20 个 Markdown 编辑/提取/转换工具（office）
 * 宿主需提供全局 add(id, cat, name, desc, example, methods)。
 * 所有方法接收 Markdown 字符串并返回字符串；无网络、无 DOM、不执行输入。
 */
(function () {
  'use strict';

  /* ---------- 通用辅助 ---------- */

  function text(s) {
    if (typeof s !== 'string') throw new Error('输入必须是字符串');
    return s;
  }

  function splitLines(s) {
    return text(s).split(/\r?\n/);
  }

  function rep(ch, n) {
    var out = '';
    while (n-- > 0) out += ch;
    return out;
  }

  function uniq(arr) {
    var seen = {}, out = [], i, v;
    for (i = 0; i < arr.length; i++) {
      v = arr[i];
      if (!Object.prototype.hasOwnProperty.call(seen, v)) {
        seen[v] = 1;
        out.push(v);
      }
    }
    return out;
  }

  function fenceMask(ls) {
    var inside = false, mask = [], i;
    for (i = 0; i < ls.length; i++) {
      if (/^ {0,3}(`{3,}|~{3,})/.test(ls[i])) {
        inside = !inside;
        mask.push(true);
      } else {
        mask.push(inside);
      }
    }
    return mask;
  }

  function eachLine(s, fn) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i;
    for (i = 0; i < ls.length; i++) out.push(mask[i] ? ls[i] : fn(ls[i]));
    return out.join('\n');
  }

  function scanLines(s, fn) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, r;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      r = fn(ls[i]);
      if (r && r.length) out = out.concat(r);
    }
    return out;
  }

  function isHr(line) {
    return /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
  }

  /* ---------- 标题 / 目录 ---------- */

  function atxHeadings(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m, t;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      m = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/.exec(ls[i]);
      if (!m) continue;
      t = m[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
      out.push({ level: m[1].length, text: t });
    }
    return out;
  }

  function slug(t) {
    return t.toLowerCase()
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_~]/g, '')
      .replace(/[^\w\u4e00-\u9fa5\- ]/g, '')
      .trim()
      .replace(/ +/g, '-');
  }

  /* ---------- 列表 / 任务 ---------- */

  function listItems(s, re) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m;
    for (i = 0; i < ls.length; i++) {
      if (mask[i] || isHr(ls[i])) continue;
      m = re.exec(ls[i]);
      if (m) out.push(ls[i].slice(m[0].length));
    }
    return out.join('\n');
  }

  function taskItems(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      m = /^[ \t]*[-*+] +\[([ xX])\](?:[ \t]+(.*))?$/.exec(ls[i]);
      if (m) out.push({ done: m[1] !== ' ', text: (m[2] || '').replace(/[ \t]+$/, '') });
    }
    return out;
  }

  /* ---------- 代码 / 链接 / 图片 ---------- */

  function fencedBlocks(s) {
    var ls = splitLines(s), out = [], cur = null, i, m;
    for (i = 0; i < ls.length; i++) {
      m = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(ls[i]);
      if (!cur) {
        if (m) cur = { mark: m[1], lang: m[2].trim().split(/[ \t]+/)[0], code: [] };
      } else if (m && m[1].charAt(0) === cur.mark.charAt(0) && m[1].length >= cur.mark.length && !m[2].trim()) {
        out.push({ lang: cur.lang, code: cur.code.join('\n') });
        cur = null;
      } else {
        cur.code.push(ls[i]);
      }
    }
    if (cur) out.push({ lang: cur.lang, code: cur.code.join('\n') });
    return out;
  }

  function inlineCodes(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, re, m;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      re = /`([^`\n]+)`/g;
      while ((m = re.exec(ls[i]))) out.push(m[1]);
    }
    return out.join('\n');
  }

  function scanInlineLinks(line, images) {
    var re = /!?\[([^\]]*)\]\([ \t]*([^)\s]*)(?:[ \t]+"[^"]*")?[ \t]*\)/g, out = [], m, img;
    while ((m = re.exec(line))) {
      img = m[0].charAt(0) === '!';
      if (img === images) out.push(img ? { alt: m[1], src: m[2] } : { text: m[1], url: m[2] });
    }
    return out;
  }

  function linkItems(s) {
    return scanLines(s, function (line) { return scanInlineLinks(line, false); });
  }

  function imageItems(s) {
    return scanLines(s, function (line) { return scanInlineLinks(line, true); });
  }

  function linkPlain(s) {
    return eachLine(s, function (line) {
      return line.replace(/!?\[([^\]]*)\]\([ \t]*([^)\s]*)(?:[ \t]+"[^"]*")?[ \t]*\)/g, function (all, txt) {
        return all.charAt(0) === '!' ? all : txt;
      });
    });
  }

  function imagePlain(s) {
    return eachLine(s, function (line) {
      return line.replace(/!\[([^\]]*)\]\([ \t]*([^)\s]*)(?:[ \t]+"[^"]*")?[ \t]*\)/g, '$1');
    });
  }

  /* ---------- 引用式链接 / 脚注 ---------- */

  function refDefs(s) {
    var ls = splitLines(s), mask = fenceMask(ls), map = {}, ids = [], i, m, id;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      m = /^ {0,3}\[([^\]]+)\]:[ \t]*(\S+)/.exec(ls[i]);
      if (!m || m[1].charAt(0) === '^') continue;
      id = m[1].toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(map, id)) {
        map[id] = m[2];
        ids.push(id);
      }
    }
    return { map: map, ids: ids };
  }

  function footnoteDefs(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      m = /^ {0,3}\[\^([^\]]+)\]:[ \t]*(.*)$/.exec(ls[i]);
      if (m) out.push({ id: m[1], text: m[2] });
    }
    return out;
  }

  /* ---------- 强调 / 前置元数据 / 注释 ---------- */

  function emphasisItems(s, kind) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, line, re, m;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      line = ls[i];
      if (kind === 'bold') {
        re = /\*\*([^*\n]+)\*\*|__([^_\n]+)__/g;
        while ((m = re.exec(line))) out.push(m[1] || m[2]);
      } else if (kind === 'italic') {
        line = line.replace(/\*\*([^*\n]+)\*\*/g, '').replace(/__([^_\n]+)__/g, '');
        re = /\*([^*\n]+)\*|_([^_\n]+)_/g;
        while ((m = re.exec(line))) out.push(m[1] || m[2]);
      } else {
        re = /~~([^~\n]+)~~/g;
        while ((m = re.exec(line))) out.push(m[1]);
      }
    }
    return out.join('\n');
  }

  function stripEmphasis(s) {
    return eachLine(s, function (line) {
      return line
        .replace(/~~([^~\n]+)~~/g, '$1')
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        .replace(/__([^_\n]+)__/g, '$1')
        .replace(/\*([^*\n]+)\*/g, '$1')
        .replace(/_([^_\n]+)_/g, '$1');
    });
  }

  function splitFront(s) {
    var t = text(s);
    var m = /^---[ \t]*\r?\n([\s\S]*?)(?:\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(t);
    if (!m) return { meta: '', body: t };
    return { meta: m[1], body: t.slice(m[0].length) };
  }

  function comments(s) {
    var out = [], re = /<!--([\s\S]*?)-->/g, m, t = text(s);
    while ((m = re.exec(t))) out.push(m[1].trim());
    return out;
  }

  /* ---------- 转义 / Setext / 有序列表 / 段落 ---------- */

  function escapeMd(s) {
    var ls = splitLines(s), out = [], i, line;
    for (i = 0; i < ls.length; i++) {
      line = ls[i];
      line = line.replace(/([\\`*_\[\]~])/g, '\\$1');
      line = line.replace(/^([ \t]*)(#{1,6})(?=[ \t]|$)/, '$1\\$2');
      line = line.replace(/^([ \t]*)([>+-])(?=[ \t]|$)/, '$1\\$2');
      line = line.replace(/^([ \t]*\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2');
      line = line.replace(/^([ \t]*)([-*_])((?:[ \t]*\2){2,}[ \t]*)$/, '$1\\$2$3');
      line = line.replace(/^([ \t]*)(=+)([ \t]*)$/, '$1\\$2$3');
      out.push(line);
    }
    return out.join('\n');
  }

  function unescapeMd(s) {
    return text(s).replace(/\\([\\`*_{}\[\]()#+\-.!|>~=])/g, '$1');
  }

  function isBlockStart(t) {
    return /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-*+][ \t]|\d{1,9}[.)][ \t]|`{3,}|~{3,}|[|<])/.test(t) ||
      /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(t) ||
      /^ {0,3}\[[^\]]+\]:/.test(t) ||
      /^ {4,}/.test(t);
  }

  function setextItems(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m;
    for (i = 0; i + 1 < ls.length; i++) {
      if (mask[i] || mask[i + 1]) continue;
      if (!ls[i].trim() || isBlockStart(ls[i])) continue;
      m = /^ {0,3}(=+|-+)[ \t]*$/.exec(ls[i + 1]);
      if (m) {
        out.push({ text: ls[i].trim(), level: m[1].charAt(0) === '=' ? 1 : 2, index: i });
        i++;
      }
    }
    return out;
  }

  function renumber(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], counters = {}, i, m, indent, k;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) { out.push(ls[i]); continue; }
      m = /^([ \t]*)(\d{1,9})([.)])([ \t]+)(.*)$/.exec(ls[i]);
      if (m) {
        indent = m[1].length;
        counters[indent] = (counters[indent] || 0) + 1;
        for (k in counters) {
          if (Object.prototype.hasOwnProperty.call(counters, k) && +k > indent) delete counters[k];
        }
        out.push(m[1] + counters[indent] + m[3] + m[4] + m[5]);
      } else {
        out.push(ls[i]);
        if (ls[i].trim() && !/^[ \t]/.test(ls[i])) counters = {};
      }
    }
    return out.join('\n');
  }

  function joinText(a, b) {
    if (!a) return b;
    if (/[\u4e00-\u9fa5]$/.test(a) || /^[\u4e00-\u9fa5]/.test(b)) return a + b;
    return a + ' ' + b;
  }

  function mergeParagraphs(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], canJoin = false, i, line, last, hard;
    for (i = 0; i < ls.length; i++) {
      line = ls[i];
      if (mask[i] || !line.trim() || isBlockStart(line)) {
        out.push(line);
        canJoin = false;
        continue;
      }
      hard = /(?: {2,}|\\)$/.test(line);
      if (canJoin && out.length) {
        last = out[out.length - 1].replace(/[ \t]+$/, '');
        out[out.length - 1] = joinText(last, line.trim());
      } else {
        out.push(line);
      }
      canJoin = !hard;
    }
    return out.join('\n');
  }

  /* ---------- 数学 / 换行 / 行内 HTML / 提示块 ---------- */

  function mathScan(s) {
    var ls = splitLines(s), blocks = [], inlines = [], out = [],
      inFence = false, inMath = false, buf = [], i, line, m, re;

    for (i = 0; i < ls.length; i++) {
      line = ls[i];
      if (inMath) {
        if (/^[ \t]*\$\$[ \t]*$/.test(line)) {
          blocks.push(buf.join('\n').trim());
          inMath = false;
          buf = [];
          out.push('');
        } else {
          buf.push(line);
        }
        continue;
      }
      if (inFence) {
        out.push(line);
        if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) inFence = false;
        continue;
      }
      if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) {
        inFence = true;
        out.push(line);
        continue;
      }
      m = /^[ \t]*\$\$([\s\S]+?)\$\$[ \t]*$/.exec(line);
      if (m) {
        blocks.push(m[1].trim());
        out.push('');
        continue;
      }
      if (/^[ \t]*\$\$[ \t]*$/.test(line)) {
        inMath = true;
        buf = [];
        continue;
      }
      re = /(^|[^$\\])\$(?!\$)([^$\n]+?)\$(?!\$)/g;
      out.push(line.replace(re, function (all, pre, body) {
        if (/^\s/.test(body) || /\s$/.test(body)) return all;
        inlines.push(body);
        return pre;
      }));
    }
    if (inMath) {
      out.push('$$');
      out = out.concat(buf);
    }
    return { blocks: blocks, inlines: inlines, strip: out.join('\n') };
  }

  function attrValue(attrs, name) {
    var m = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", 'i').exec(attrs);
    if (!m) return null;
    if (m[1] !== undefined) return m[1];
    if (m[2] !== undefined) return m[2];
    return m[3];
  }

  function htmlToMd(line) {
    line = line.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, function (all, attrs, body) {
      var href = attrValue(attrs, 'href');
      return href === null ? all : '[' + body + '](' + href + ')';
    });
    line = line.replace(/<img\b([^>]*?)\/?>/gi, function (all, attrs) {
      var src = attrValue(attrs, 'src');
      if (src === null) return all;
      var alt = attrValue(attrs, 'alt');
      return '![' + (alt || '') + '](' + src + ')';
    });
    return line
      .replace(/<(strong|b)\b[^>]*>/gi, '**')
      .replace(/<\/(strong|b)\s*>/gi, '**')
      .replace(/<(em|i)\b[^>]*>/gi, '*')
      .replace(/<\/(em|i)\s*>/gi, '*')
      .replace(/<(del|s|strike)\b[^>]*>/gi, '~~')
      .replace(/<\/(del|s|strike)\s*>/gi, '~~')
      .replace(/<code\b[^>]*>/gi, '`')
      .replace(/<\/code\s*>/gi, '`');
  }

  function alertBlocks(s) {
    var ls = splitLines(s), mask = fenceMask(ls), out = [], i, j, m, body, q;
    for (i = 0; i < ls.length; i++) {
      if (mask[i]) continue;
      m = /^ {0,3}>[ \t]?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*$/i.exec(ls[i]);
      if (!m) continue;
      body = [];
      for (j = i + 1; j < ls.length && !mask[j]; j++) {
        q = /^ {0,3}>[ \t]?(.*)$/.exec(ls[j]);
        if (!q) break;
        body.push(q[1]);
      }
      out.push({ type: m[1].toUpperCase(), body: body.join('\n'), index: i });
      i = j - 1;
    }
    return out;
  }

  /* ---------- 注册 ---------- */

  function register(add) {
    if (typeof add !== 'function') throw new Error('缺少 add 注册函数');

    add('md-list', 'office', '列表提取', '提取无序/有序列表项内容（跳过代码块）',
      '- 苹果\n- 香蕉\n\n1. 第一步\n2. 第二步', {
        '无序': function (s) { return listItems(s, /^[ \t]*[-*+] +/); },
        '有序': function (s) { return listItems(s, /^[ \t]*\d{1,9}[.)] +/); },
        '全部': function (s) { return listItems(s, /^[ \t]*(?:[-*+]|\d{1,9}[.)]) +/); }
      });

    add('md-task', 'office', '任务列表', '提取/筛选任务项并统计完成数',
      '- [x] 写文档\n- [ ] 跑测试\n- [x] 提交', {
        '提取': function (s) {
          return taskItems(s).map(function (t) { return t.text; }).join('\n');
        },
        '已完成': function (s) {
          return taskItems(s).filter(function (t) { return t.done; })
            .map(function (t) { return t.text; }).join('\n');
        },
        '未完成': function (s) {
          return taskItems(s).filter(function (t) { return !t.done; })
            .map(function (t) { return t.text; }).join('\n');
        },
        '统计': function (s) {
          var t = taskItems(s), done = 0, i;
          for (i = 0; i < t.length; i++) if (t[i].done) done++;
          return done + '/' + t.length;
        }
      });

    add('md-toc', 'office', '目录生成', '按 ATX 标题生成缩进目录或 GitHub 锚点',
      '# 项目\n\n## 安装\n\n### 依赖\n\n## 使用', {
        '生成': function (s) {
          return atxHeadings(s).map(function (h) {
            return rep('  ', h.level - 1) + '- ' + h.text;
          }).join('\n');
        },
        '锚点': function (s) {
          var seen = {}, out = [];
          atxHeadings(s).forEach(function (h) {
            var base = slug(h.text) || 'section', anchor = base, n = seen[base] || 0;
            if (n) anchor = base + '-' + n;
            seen[base] = n + 1;
            out.push(anchor);
          });
          return out.join('\n');
        }
      });

    add('md-code', 'office', '代码提取', '提取围栏代码、语言标记或行内代码',
      '```js\nconst a = 1;\n```\n\n行内 `a`：\n\n```py\nprint(a)\n```', {
        '围栏': function (s) {
          return fencedBlocks(s).map(function (b) { return b.code; }).join('\n');
        },
        '语言': function (s) {
          return uniq(fencedBlocks(s).map(function (b) { return b.lang; })
            .filter(function (x) { return !!x; })).join('\n');
        },
        '行内': function (s) { return inlineCodes(s); }
      });

    add('md-link', 'office', '链接处理', '提取链接文本/地址或转为纯文本（不处理图片）',
      '[文档](https://example.com) 与 [仓库](https://github.com/x/y)', {
        '文本': function (s) {
          return linkItems(s).map(function (x) { return x.text; }).join('\n');
        },
        '地址': function (s) {
          return linkItems(s).map(function (x) { return x.url; }).join('\n');
        },
        '纯文本': linkPlain
      });

    add('md-image', 'office', '图片处理', '提取图片描述/地址或转为描述文本',
      '![架构](./arch.png) 与 ![结果](https://example.com/r.png)', {
        '描述': function (s) {
          return imageItems(s).map(function (x) { return x.alt; }).join('\n');
        },
        '地址': function (s) {
          return imageItems(s).map(function (x) { return x.src; }).join('\n');
        },
        '纯文本': imagePlain
      });

    add('md-ref-link', 'office', '引用链接', '提取引用式链接定义或展开为行内链接',
      '见[文档][doc]与[code][]。\n\n[doc]: https://example.com\n[code]: ./a.js', {
        '定义': function (s) {
          var d = refDefs(s);
          return d.ids.map(function (id) { return '[' + id + ']: ' + d.map[id]; }).join('\n');
        },
        '展开': function (s) {
          var defs = refDefs(s).map;
          return eachLine(s, function (line) {
            return line.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, function (all, txt, id) {
              var key = (id || txt).toLowerCase();
              return Object.prototype.hasOwnProperty.call(defs, key)
                ? '[' + txt + '](' + defs[key] + ')' : all;
            });
          });
        }
      });

    add('md-footnote', 'office', '脚注处理', '提取脚注定义/引用或删除定义（单行）',
      '正文[^1]与[^note]\n\n[^1]: 第一条\n[^note]: 第二条', {
        '定义': function (s) {
          return footnoteDefs(s).map(function (d) { return d.id + ': ' + d.text; }).join('\n');
        },
        '引用': function (s) {
          var ls = splitLines(s), mask = fenceMask(ls), out = [], i, re, m;
          for (i = 0; i < ls.length; i++) {
            if (mask[i] || /^ {0,3}\[\^[^\]]+\]:/.test(ls[i])) continue;
            re = /\[\^([^\]]+)\]/g;
            while ((m = re.exec(ls[i]))) out.push(m[1]);
          }
          return out.join('\n');
        },
        '删除': function (s) {
          var ls = splitLines(s), mask = fenceMask(ls), out = [], i;
          for (i = 0; i < ls.length; i++) {
            if (!mask[i] && /^ {0,3}\[\^[^\]]+\]:/.test(ls[i])) continue;
            out.push(ls[i]);
          }
          return out.join('\n');
        }
      });

    add('md-blockquote', 'office', '引用块', '提取引用内容或去除引用标记',
      '> 第一行\n> 第二行\n\n正文', {
        '提取': function (s) {
          var ls = splitLines(s), mask = fenceMask(ls), out = [], i, m;
          for (i = 0; i < ls.length; i++) {
            if (mask[i]) continue;
            m = /^ {0,3}>[ \t]?(.*)$/.exec(ls[i]);
            if (m) out.push(m[1]);
          }
          return out.join('\n');
        },
        '去除': function (s) {
          return eachLine(s, function (line) {
            return line.replace(/^ {0,3}>[ \t]?/, '');
          });
        }
      });

    add('md-emphasis', 'office', '强调处理', '提取加粗/斜体/删除线内容或去除标记',
      '这是 **加粗**、*斜体* 与 ~~删除~~ 文本', {
        '加粗': function (s) { return emphasisItems(s, 'bold'); },
        '斜体': function (s) { return emphasisItems(s, 'italic'); },
        '删除线': function (s) { return emphasisItems(s, 'strike'); },
        '去除': stripEmphasis
      });

    add('md-frontmatter', 'office', '前置元数据', '提取或删除开头的 YAML front matter',
      '---\ntitle: 示例\ntags: [a, b]\n---\n\n# 正文', {
        '提取': function (s) { return splitFront(s).meta; },
        '删除': function (s) { return splitFront(s).body; }
      });

    add('md-comment', 'office', '注释处理', '提取或删除 HTML 注释（支持多行）',
      '文字 <!-- 待补充 --> 结尾\n<!--\n多行注释\n-->', {
        '提取': function (s) { return comments(s).join('\n'); },
        '删除': function (s) { return text(s).replace(/<!--[\s\S]*?-->/g, ''); }
      });

    add('md-escape', 'office', '转义处理', '转义行首标记与行内符号，或还原反斜杠转义',
      '# 标题 *重点* [链接](url)', {
        '转义': escapeMd,
        '还原': unescapeMd
      });

    add('md-setext', 'office', '下划线标题', '提取 Setext 标题或转为 ATX 标题',
      '标题一\n======\n\n标题二\n------', {
        '提取': function (s) {
          return setextItems(s).map(function (h) { return h.text; }).join('\n');
        },
        '转ATX': function (s) {
          var ls = splitLines(s), items = setextItems(s), map = {}, out = [], i;
          for (i = 0; i < items.length; i++) map[items[i].index] = items[i];
          for (i = 0; i < ls.length; i++) {
            if (map[i]) {
              out.push(rep('#', map[i].level) + ' ' + map[i].text);
              i++;
            } else {
              out.push(ls[i]);
            }
          }
          return out.join('\n');
        }
      });

    add('md-ordered', 'office', '有序列表', '有序列表重编号或转为无序列表',
      '1. 第一\n1. 第二\n   1. 子项\n1. 第三', {
        '重编号': renumber,
        '转无序': function (s) {
          return eachLine(s, function (line) {
            return line.replace(/^([ \t]*)\d{1,9}[.)][ \t]+/, '$1- ');
          });
        }
      });

    add('md-paragraph', 'office', '段落合并', '合并段落内的软换行，保留列表/标题/代码等结构',
      '这是\n一段\n文字。\n\n- 列表\n- 项', {
        '合并': mergeParagraphs
      });

    add('md-math', 'office', '数学公式', '提取行内/块级公式或去除公式',
      '质能方程 $E=mc^2$：\n\n$$\na^2+b^2=c^2\n$$', {
        '行内': function (s) { return mathScan(s).inlines.join('\n'); },
        '块级': function (s) { return mathScan(s).blocks.join('\n'); },
        '去除': function (s) { return mathScan(s).strip; }
      });

    add('md-linebreak', 'office', '硬换行', '把行尾双空格转为反斜杠/<br>或去除行尾空白',
      '第一行  \n第二行\n第三行  ', {
        '转反斜杠': function (s) {
          return eachLine(s, function (line) {
            return line.trim() ? line.replace(/[ \t]{2,}$/, '\\') : line;
          });
        },
        '转HTML': function (s) {
          return eachLine(s, function (line) {
            return line.trim() ? line.replace(/[ \t]{2,}$/, '<br>') : line;
          });
        },
        '去除': function (s) {
          return eachLine(s, function (line) { return line.replace(/[ \t]+$/, ''); });
        }
      });

    add('md-inline-html', 'office', '行内HTML', '常见行内 HTML 标签转为 Markdown 或提取标签名',
      '这是 <strong>重点</strong> 与 <a href="https://example.com">链接</a>', {
        '转换': function (s) { return eachLine(s, htmlToMd); },
        '标签': function (s) {
          var out = [];
          eachLine(s, function (line) {
            var re = /<\/?([a-zA-Z][a-zA-Z0-9-]*)/g, m;
            while ((m = re.exec(line))) out.push(m[1].toLowerCase());
            return line;
          });
          return uniq(out).join('\n');
        }
      });

    add('md-alert', 'office', '提示块', '提取或去除 GitHub 提示块标记（[!NOTE] 等）',
      '> [!NOTE]\n> 这是一条提示\n\n> [!WARNING]\n> 小心', {
        '类型': function (s) {
          return alertBlocks(s).map(function (a) { return a.type; }).join('\n');
        },
        '内容': function (s) {
          return alertBlocks(s).map(function (a) { return a.body; }).join('\n');
        },
        '去标记': function (s) {
          var ls = splitLines(s), drop = {}, items = alertBlocks(s), out = [], i;
          for (i = 0; i < items.length; i++) drop[items[i].index] = true;
          for (i = 0; i < ls.length; i++) if (!drop[i]) out.push(ls[i]);
          return out.join('\n');
        }
      });
  }

  /* ---------- 启动 / 自测 ---------- */

  if (typeof add === 'function') register(add);

  if (typeof module !== 'undefined' && module.exports) module.exports = register;

  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
    var tools = {};
    register(function (id, cat, name, desc, example, methods) {
      if (tools[id]) throw new Error('工具重复: ' + id);
      if (!/^md-/.test(id)) throw new Error('前缀错误: ' + id);
      if (cat !== 'office') throw new Error('分类错误: ' + id);
      if (!example) throw new Error('示例为空: ' + id);
      tools[id] = { name: name, desc: desc, example: example, methods: methods };
    });

    function eq(actual, expected, label) {
      if (actual !== expected) {
        throw new Error(label + ' 失败: ' + JSON.stringify(actual) + ' != ' + JSON.stringify(expected));
      }
    }

    var ids = Object.keys(tools);
    eq(ids.length, 20, '工具数量');

    ids.forEach(function (id) {
      Object.keys(tools[id].methods).forEach(function (key) {
        var r = tools[id].methods[key](tools[id].example);
        if (typeof r !== 'string') throw new Error(id + '.' + key + ' 未返回字符串');
      });
    });

    eq(tools['md-list'].methods['无序']('- a\n- b'), 'a\nb', 'md-list');
    eq(tools['md-task'].methods['统计']('- [x] a\n- [ ] b\n- [x] c'), '2/3', 'md-task');
    eq(tools['md-toc'].methods['锚点']('# A B\n## C'), 'a-b\nc', 'md-toc');
    eq(tools['md-code'].methods['语言']('```js\nx\n```\n```py\ny\n```'), 'js\npy', 'md-code');
    eq(tools['md-link'].methods['纯文本']('[a](u) ![i](v)'), 'a ![i](v)', 'md-link');
    eq(tools['md-image'].methods['纯文本']('![a](u) [b](v)'), 'a [b](v)', 'md-image');
    eq(tools['md-ref-link'].methods['展开']('[a][x]\n\n[x]: u'), '[a](u)\n\n[x]: u', 'md-ref-link');
    eq(tools['md-footnote'].methods['删除']('a[^1]\n\n[^1]: b'), 'a[^1]\n', 'md-footnote');
    eq(tools['md-blockquote'].methods['去除']('> a\nb'), 'a\nb', 'md-blockquote');
    eq(tools['md-emphasis'].methods['加粗']('**a** __b__'), 'a\nb', 'md-emphasis');
    eq(tools['md-frontmatter'].methods['提取']('---\na: 1\n---\n正文'), 'a: 1', 'md-frontmatter');
    eq(tools['md-comment'].methods['删除']('a<!-- b -->c'), 'ac', 'md-comment');
    eq(tools['md-escape'].methods['还原'](tools['md-escape'].methods['转义']('# 标题 *x*')),
      '# 标题 *x*', 'md-escape');
    eq(tools['md-setext'].methods['转ATX']('A\n===\n\nB\n---'), '# A\n\n## B', 'md-setext');
    eq(tools['md-ordered'].methods['重编号']('1. a\n1. b\n   9. c\n1. d'),
      '1. a\n2. b\n   1. c\n3. d', 'md-ordered');
    eq(tools['md-paragraph'].methods['合并']('这\n是\n\n- 列表'), '这是\n\n- 列表', 'md-paragraph');
    eq(tools['md-math'].methods['行内']('a $x+y$ b'), 'x+y', 'md-math');
    eq(tools['md-linebreak'].methods['转反斜杠']('a\u0020\u0020\nb'), 'a\\\nb', 'md-linebreak');
    eq(tools['md-inline-html'].methods['转换']('<b>粗</b> <a href="u">链</a>'),
      '**粗** [链](u)', 'md-inline-html');
    eq(tools['md-alert'].methods['类型']('> [!note]\n> x'), 'NOTE', 'md-alert');

    var threw = false;
    try {
      tools['md-list'].methods['无序'](null);
    } catch (e) {
      threw = /字符串/.test(e.message);
    }
    if (!threw) throw new Error('非法输入未抛中文错误');

    console.log('markdown.js 自测通过：' + ids.length + ' 个工具');
  }
})();
