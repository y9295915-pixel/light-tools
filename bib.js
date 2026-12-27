/*
 * bib.js — 50 个学术参考文献清洗、BibTeX / RIS / DOI 列表与引用核对工具（office）
 * 经典浏览器脚本：IIFE、纯离线、不访问网络、不操作 DOM。
 * 宿主需提供全局 add(id, cat, name, desc, sample, actions)。
 * 所有工具 id 以 bib- 开头、分类为 office；每个工具仅有“处理”一个动作，接收字符串并返回非空字符串。
 * 非法输入统一抛出中文 Error；格式限制写入各工具说明。
 */
(function () {
  'use strict';

  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数');

  var MAX_INPUT = 1000000;
  var DOI_RE = /^10\.\d{4,9}\/[-._;()\/:A-Za-z0-9]+$/;
  var DOI_SCAN_RE = /10\.\d{4,9}\/[-._;()\/:A-Za-z0-9]+/g;
  var NO_RE = /^\s*(?:[\[［(（]\s*\d{1,4}\s*[\]］)）]|\d{1,3}\s*[.．]|\d{1,4}\s*[、)）])\s*/;

  function fail(message) { throw new Error(message); }

  function requireText(s, label) {
    if (typeof s !== 'string') fail((label || '输入') + '必须是文本');
    if (s.length > MAX_INPUT) fail((label || '输入') + '过长，最多 ' + MAX_INPUT + ' 个字符');
    return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  function collapseWs(s) { return String(s).replace(/\s+/g, ' ').trim(); }

  function nonEmptyLineEntries(s, label) {
    var lines = requireText(s, label).split('\n'), out = [];
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (t) out.push({ text: t, no: i + 1 });
    }
    if (!out.length) fail((label || '输入内容') + '不能为空');
    return out;
  }

  function nonEmptyLines(s, label) {
    return nonEmptyLineEntries(s, label).map(function (x) { return x.text; });
  }

  function pct(n, d) {
    if (!d) return '0%';
    return (Math.round(n / d * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%';
  }

  function isCjkChar(ch) {
    return /[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(ch || '');
  }

  function uniqPush(list, seen, value, key) {
    key = key === undefined ? value : key;
    if (Object.prototype.hasOwnProperty.call(seen, key)) return false;
    seen[key] = true;
    list.push(value);
    return true;
  }

  /* ======================= 一、纯文本参考文献清洗与统计 ======================= */

  add('bib-clean-space', 'office', '参考文献空白清理',
    '逐行清理：全角空格、不换行空格、制表符转普通空格，合并连续空白并删除空行；不合并断行、不改标点',
    '  [1]   张三，李四.\t深度学习.\n\n　计算机学报，  2024.  ', {
    '处理': s => nonEmptyLines(s, '参考文献内容').map(function (line) {
      return line.replace(/[\u3000\u00a0\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
    }).join('\n')
  });

  add('bib-clean-punct', 'office', '参考文献标点规范',
    '仅用于参考文献著录：全角逗号/分号/冒号/句点/括号/方括号转半角，数字区间中的 – — − ~ ～ 等统一为 -，去掉标点前和左括号后的空格；不改顿号、问号、叹号',
    '[1] 张三，李四．深度学习：方法与应用［J］．计算机学报，2024，47（3）：12–28．', {
    '处理': s => nonEmptyLines(s, '参考文献内容').map(function (line) {
      var t = line
        .replace(/，/g, ',').replace(/；/g, ';').replace(/：/g, ':').replace(/．/g, '.')
        .replace(/（/g, '(').replace(/）/g, ')').replace(/［/g, '[').replace(/］/g, ']');
      t = t.replace(/(\d)\s*[–—−‐‑‒~～－〜]\s*(?=\d)/g, '$1-');
      t = t.replace(/ {2,}/g, ' ').replace(/ +([,.;:!?\)\]])/g, '$1').replace(/([\(\[]) +/g, '$1');
      return t.trim();
    }).join('\n')
  });

  add('bib-strip-number', 'office', '去除文献序号',
    '删除行首批量序号：[1]、［1］、(1)、（1）、1.、1．、1、或 1)；括号形式最多 4 位，纯数字后接 . 或 ． 时最多 3 位（避免误删“2020.”开头的年份）；不识别“一、”“参考文献 1”等中文序号',
    '[1] Smith J. Deep learning. Nature, 2020.\n2. Adams J. Optimization. MIT Press, 2019.\n（3）王伟．中文文献分类研究［J］．计算机学报，2023.', {
    '处理': s => {
      var out = nonEmptyLines(s, '参考文献内容').map(function (line) {
        return line.replace(NO_RE, '').trim();
      }).filter(Boolean);
      if (!out.length) fail('去除序号后没有剩余文献内容');
      return out.join('\n');
    }
  });

  add('bib-strip-html', 'office', '去除 HTML 标签与实体',
    '逐行删除 HTML 标签并解码常见命名/数字实体（&amp;、&lt;、&#8211; 等），合并空白；不处理跨行标签或属性中含 > 的标签',
    '<i>Deep learning</i> &amp; <b>AI</b>&nbsp;2024&#8211;2025<br>Smith, J. &lt;Nature&gt;', {
    '处理': s => {
      var named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™', middot: '·', times: '×' };
      var out = nonEmptyLineEntries(s, '参考文献内容').map(function (e) {
        var t = e.text.replace(/<[^>]*>/g, ' ');
        t = t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, body) {
          if (body.charAt(0) === '#') {
            var hex = body.charAt(1).toLowerCase() === 'x';
            var n = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
            if (Number.isFinite(n) && n >= 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF)) return String.fromCodePoint(n);
            return m;
          }
          var v = named[body.toLowerCase()];
          return v === undefined ? m : v;
        });
        return collapseWs(t);
      }).filter(Boolean);
      if (!out.length) fail('去除 HTML 标签后没有剩余文献内容');
      return out.join('\n');
    }
  });

  function joinWrapLine(a, b) {
    if (!a) return b;
    if (/[-‐]$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
    if (isCjkChar(a.charAt(a.length - 1)) || isCjkChar(b.charAt(0))) return a + b;
    return a + ' ' + b;
  }

  add('bib-join-wrap', 'office', '合并断行文献',
    '用空行分隔各条文献，把同一条内的断行合并为一行；英文行尾小写单词断字时去掉连字符直接拼接，中文与中文之间不补空格；不支持把无空行的整段自动拆成多条',
    'Smith J. Deep learning for\nmedical imaging. Nature, 2020.\n\n王伟，李娜．基于注意力机制的\n中文文献分类研究［J］．计算机学报，2023，46（2）：12–28．', {
    '处理': s => {
      var src = requireText(s, '参考文献内容');
      if (!src.trim()) fail('参考文献内容不能为空');
      var groups = src.split(/\n[ \t]*\n+/), out = [];
      for (var i = 0; i < groups.length; i++) {
        var ls = groups[i].split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        if (!ls.length) continue;
        var line = '';
        for (var j = 0; j < ls.length; j++) line = joinWrapLine(line, ls[j]);
        if (line) out.push(line);
      }
      if (!out.length) fail('没有可合并的文献内容');
      return out.join('\n');
    }
  });

  var refCollator = typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator('en', { sensitivity: 'base', numeric: true })
    : null;

  add('bib-sort', 'office', '文献字母排序',
    '每条文献占一行，去掉开头序号后按不区分大小写的字母顺序排序并输出不带序号的文本；不解析作者姓氏，不重编号，相同项保持原顺序',
    '[2] Zhang W. Neural networks. 2021.\n[1] adams J. Optimization. 2019.\n[3] Brown T. Language models. 2020.', {
    '处理': s => {
      var items = nonEmptyLineEntries(s, '参考文献内容').map(function (e, i) {
        var t = e.text.replace(NO_RE, '').trim();
        if (!t) fail('第 ' + e.no + ' 行只有序号，没有文献内容');
        return { text: t, i: i };
      });
      items.sort(function (a, b) {
        var c = refCollator ? refCollator.compare(a.text, b.text) : (a.text.toLowerCase() < b.text.toLowerCase() ? -1 : a.text.toLowerCase() > b.text.toLowerCase() ? 1 : 0);
        return c || a.i - b.i;
      });
      return items.map(function (x) { return x.text; }).join('\n');
    }
  });

  add('bib-dedupe', 'office', '重复文献去重',
    '每条文献占一行，忽略大小写、空白和常见中英文标点后比较，保留首次出现的原行；不做作者、年份或语义级相似判断',
    'Smith J. Deep learning. Nature, 2020.\nSmith  J． Deep learning． Nature， 2020.\nAdams J. Optimization. 2019.\n赵明．文献计量研究［J］．情报学报，2021.', {
    '处理': s => {
      var lines = nonEmptyLineEntries(s, '参考文献内容'), seen = Object.create(null), out = [];
      for (var i = 0; i < lines.length; i++) {
        var key = lines[i].text.toLowerCase().replace(/[\s.,;:!?'"`~@#$%^&*()\[\]{}<>\/\\|_+\-–—．，。；：！？、、“”‘’（）【】《》［］｛｝／＼｜＿＋－＝·]/g, '');
        if (!key) key = lines[i].text.toLowerCase();
        if (!seen[key]) { seen[key] = true; out.push(lines[i].text); }
      }
      return out.join('\n');
    }
  });

  add('bib-year-stats', 'office', '文献年份统计',
    '每条文献占一行，统计其中 1500–2100 之间的四位年份出现次数并列出无年份行号；不区分出版年、卷期或页码中的四位数字，独立四位数才计入',
    'Smith J. Deep learning. Nature, 2020.\nAdams J. Optimization. MIT Press, 2019.\nBrown T. Language models. 2020.\n王伟．中文文献分类研究［J］．计算机学报，2023.\n无年份的会议摘要．', {
    '处理': s => {
      var lines = nonEmptyLines(s, '参考文献内容'), counts = Object.create(null), noYear = [], withYear = 0;
      var yrRe = /(?:^|[^\d])((?:1[5-9]\d{2}|20\d{2}|2100))(?=[^\d]|$)/g;
      for (var i = 0; i < lines.length; i++) {
        var ms = [], m;
        yrRe.lastIndex = 0;
        while ((m = yrRe.exec(lines[i]))) ms.push(m[1]);
        if (!ms.length) { noYear.push(i + 1); continue; }
        withYear++;
        for (var j = 0; j < ms.length; j++) counts[ms[j]] = (counts[ms[j]] || 0) + 1;
      }
      var out = ['文献条数：' + lines.length + '；含年份：' + withYear + ' 条；无年份：' + noYear.length + ' 条'];
      Object.keys(counts).sort().forEach(function (y) { out.push(y + '：' + counts[y] + ' 次'); });
      out.push(noYear.length ? '无年份行号：' + noYear.join('、') : '无年份条目：0 条');
      return out.join('\n');
    }
  });

  add('bib-type-stats', 'office', '文献类型标识统计',
    '统计方括号（全角或半角）内的大写类型标识（如 [J]、[M]、[D]、[C]、[EB/OL]），一行可识别多个；不校验标识含义，未识别的行单独列出',
    '[1] 张三．深度学习研究［J］．计算机学报，2020．\n[2] 李四．优化方法［M］．北京：科学出版社，2019．\n[3] 王五．综述［J/OL］．软件学报，2021．\n[4] 无类型标识的文献条目．2022．', {
    '处理': s => {
      var lines = nonEmptyLines(s, '参考文献内容'), counts = Object.create(null), noMarker = [], withMarker = 0, total = 0;
      var re = /[\[［]([A-Z]{1,2}(?:\/[A-Z]{1,2})?)[\]］]/g;
      for (var i = 0; i < lines.length; i++) {
        var ms = lines[i].match(re);
        if (!ms || !ms.length) { noMarker.push(i + 1); continue; }
        withMarker++;
        for (var j = 0; j < ms.length; j++) {
          var code = ms[j].slice(1, -1);
          counts[code] = (counts[code] || 0) + 1;
          total++;
        }
      }
      if (!total) fail('未识别到参考文献类型标识（如 [J]、[M]、[EB/OL]）');
      var codes = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : a > b ? 1 : 0); });
      var out = ['文献条数：' + lines.length + '；含类型标识：' + withMarker + ' 条（共 ' + total + ' 个标识）；未识别：' + noMarker.length + ' 条'];
      codes.forEach(function (c) { out.push('[' + c + ']：' + counts[c] + ' 个（' + pct(counts[c], total) + '）'); });
      out.push(noMarker.length ? '未识别行号：' + noMarker.join('、') : '未识别条目：0 条');
      return out.join('\n');
    }
  });

  /* ======================= 二、DOI 与链接工具 ======================= */

  function trimDoiCandidate(c) {
    var changed = true;
    while (c && changed) {
      changed = false;
      var last = c.charAt(c.length - 1);
      if ('.,;:!?\'"'.indexOf(last) >= 0) { c = c.slice(0, -1); changed = true; continue; }
      if (last === ')') {
        var open = 0, close = 0;
        for (var i = 0; i < c.length; i++) { if (c.charAt(i) === '(') open++; else if (c.charAt(i) === ')') close++; }
        if (close > open) { c = c.slice(0, -1); changed = true; }
      }
    }
    return c;
  }

  function extractDoiRecords(text) {
    var out = [], m;
    DOI_SCAN_RE.lastIndex = 0;
    while ((m = DOI_SCAN_RE.exec(text))) {
      var start = m.index;
      if (start > 0 && /[0-9A-Za-z.]/.test(text.charAt(start - 1))) continue;
      var cand = trimDoiCandidate(m[0]);
      if (DOI_RE.test(cand)) out.push({ doi: cand, index: start });
    }
    return out;
  }

  function uniqueDoiList(records) {
    var out = [], seen = Object.create(null);
    for (var i = 0; i < records.length; i++) uniqPush(out, seen, records[i].doi, records[i].doi.toLowerCase());
    return out;
  }

  function normalizeDoiToken(raw) {
    var s = String(raw).trim(), prev;
    while (s.length >= 2 && ((s.charAt(0) === '<' && s.charAt(s.length - 1) === '>') ||
      (s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') ||
      (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'"))) {
      s = s.slice(1, -1).trim();
    }
    do {
      prev = s;
      s = s.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*|dx\.doi\.org\/|doi\.org\/)/i, '').trim();
    } while (s !== prev);
    return s;
  }

  function doiIssue(bare) {
    if (!/^10\./.test(bare)) return '必须以 10. 开头';
    if (!/^10\.\d{4,9}\//.test(bare)) return '前缀须为 10. 加 4–9 位数字和斜杠';
    var suffix = bare.slice(bare.indexOf('/') + 1);
    if (!suffix) return '斜杠后缺少后缀';
    if (!/^[-._;()\/:A-Za-z0-9]+$/.test(suffix)) return '后缀含不支持的字符（仅允许字母、数字及 - . _ ; ( ) / :）';
    return '';
  }

  function doiKey(doi, used) {
    var base = 'doi_' + doi.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!base || base === 'doi_') base = 'doi_ref';
    if (base.length > 48) base = base.slice(0, 48).replace(/_+$/g, '');
    var key = base, n = 2;
    while (used[key]) { key = base + '_' + n; n++; }
    used[key] = true;
    return key;
  }

  add('bib-doi-extract', 'office', 'DOI 提取去重',
    '从任意文本中提取 10. 开头的 DOI（后缀仅限字母、数字及 - . _ ; ( ) / :），去除句末标点和不成对右括号，按不区分大小写去重；不识别跨行或含其他字符的 DOI',
    '参见 doi:10.1038/nature14539。另见 https://doi.org/10.1038/nature14539. 以及 (10.1000/xyz123) 和 10.1016/j.neunet.2019.01.001; 无效编号 11.1234/abcd。', {
    '处理': s => {
      var src = requireText(s, '文本');
      var dois = uniqueDoiList(extractDoiRecords(src));
      if (!dois.length) fail('未识别到有效 DOI（应以 10. 开头，如 10.1000/xyz123）');
      return dois.join('\n');
    }
  });

  add('bib-doi-normalize', 'office', 'DOI 转标准链接',
    '每行一个 DOI，可带 doi:、doi.org/、dx.doi.org/ 或 https://doi.org/ 前缀，忽略首尾空白与包裹尖括号；校验格式后逐行转为 https://doi.org/ 链接，保留顺序与重复项',
    'doi:10.1038/nature14539\nhttps://dx.doi.org/10.1000/XYZ_123\n<https://doi.org/10.1016/j.neunet.2019.01.001>', {
    '处理': s => nonEmptyLineEntries(s, 'DOI 列表').map(function (e) {
      var bare = normalizeDoiToken(e.text);
      var issue = doiIssue(bare);
      if (issue) fail('第 ' + e.no + ' 行不是有效 DOI：' + issue + '（' + e.text + '）');
      return 'https://doi.org/' + bare;
    }).join('\n')
  });

  add('bib-doi-bare', 'office', 'DOI 去链接前缀',
    '每行一个 DOI 或 doi: / doi.org 链接，去掉链接前缀并校验格式，逐行输出裸 DOI；保留顺序与重复项，不提取一行中的多个 DOI',
    'https://doi.org/10.1038/nature14539\ndoi: 10.1000/xyz123\nhttp://dx.doi.org/10.1016/j.neunet.2019.01.001', {
    '处理': s => nonEmptyLineEntries(s, 'DOI 列表').map(function (e) {
      var bare = normalizeDoiToken(e.text);
      var issue = doiIssue(bare);
      if (issue) fail('第 ' + e.no + ' 行不是有效 DOI：' + issue + '（' + e.text + '）');
      return bare;
    }).join('\n')
  });

  add('bib-doi-check', 'office', 'DOI 格式校验',
    '每行一个 DOI 或 doi: / doi.org 链接，逐行校验 10. + 4–9 位注册机构数字 + 斜杠 + 常用后缀字符；输出有效/无效清单与原因，不联网验证 DOI 是否存在',
    'doi:10.1038/nature14539\nhttps://doi.org/10.1000/xyz123\n10.12345/abc\n11.1000/xyz', {
    '处理': s => {
      var entries = nonEmptyLineEntries(s, 'DOI 列表'), ok = 0, bad = 0, out = [];
      var lines = entries.map(function (e) {
        var bare = normalizeDoiToken(e.text), issue = doiIssue(bare);
        if (!issue) { ok++; return '有效：第 ' + e.no + ' 行 → ' + bare; }
        bad++;
        return '无效：第 ' + e.no + ' 行 → ' + e.text + '（' + issue + '）';
      });
      out.push('共检查 ' + entries.length + ' 个 DOI：有效 ' + ok + ' 个，无效 ' + bad + ' 个');
      return out.concat(lines).join('\n');
    }
  });

  add('bib-doi-prefixes', 'office', 'DOI 前缀统计',
    '逐行识别 DOI（可夹在文本中、可带 doi: 或链接前缀），按 10.xxxx 注册机构前缀统计出现次数并列出无法识别的行；只做前缀频次统计，不判断出版社名称',
    '10.1038/nature14539\nhttps://doi.org/10.1038/s41586-021-03819-2\ndoi:10.1016/j.neunet.2019.01.001\n这是一条没有 DOI 的文献', {
    '处理': s => {
      var entries = nonEmptyLineEntries(s, 'DOI 列表'), counts = Object.create(null), bad = [], total = 0;
      for (var i = 0; i < entries.length; i++) {
        var recs = extractDoiRecords(entries[i].text);
        if (!recs.length) { bad.push(entries[i].no); continue; }
        for (var j = 0; j < recs.length; j++) {
          var prefix = recs[j].doi.slice(0, recs[j].doi.indexOf('/'));
          counts[prefix] = (counts[prefix] || 0) + 1;
          total++;
        }
      }
      if (!total) fail('未识别到有效 DOI，无法统计前缀');
      var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : a > b ? 1 : 0); });
      var out = ['共识别 ' + total + ' 个 DOI，涉及 ' + keys.length + ' 个前缀；无法识别 ' + bad.length + ' 行'];
      keys.forEach(function (k) { out.push(k + '：' + counts[k] + ' 个（' + pct(counts[k], total) + '）'); });
      out.push(bad.length ? '无法识别的行：第 ' + bad.join('、') + ' 行' : '无法识别的行：无');
      return out.join('\n');
    }
  });

  add('bib-doi-compare', 'office', '两组 DOI 差异核对',
    '用单独一行 --- 分隔左右两组 DOI 列表（每行可含多个 DOI，可带 doi: 或链接前缀）；按不区分大小写的集合比较，输出仅左、仅右与相同数量，不输出共有明细',
    '10.1038/nature14539\ndoi:10.1000/xyz123\n---\nhttps://doi.org/10.1000/xyz123\n10.1016/j.neunet.2019.01.001', {
    '处理': s => {
      var lines = requireText(s, 'DOI 列表').split('\n');
      var sep = [];
      for (var i = 0; i < lines.length; i++) if (lines[i].trim() === '---') sep.push(i);
      if (sep.length !== 1) fail('请用单独一行 --- 分隔左右两组 DOI 列表');
      var leftText = lines.slice(0, sep[0]).join('\n'), rightText = lines.slice(sep[0] + 1).join('\n');
      var leftRecs = extractDoiRecords(leftText), rightRecs = extractDoiRecords(rightText);
      if (!leftRecs.length) fail('分隔线左侧未识别到有效 DOI');
      if (!rightRecs.length) fail('分隔线右侧未识别到有效 DOI');
      var left = [], right = [], seenL = Object.create(null), seenR = Object.create(null);
      leftRecs.forEach(function (r) { uniqPush(left, seenL, r.doi, r.doi.toLowerCase()); });
      rightRecs.forEach(function (r) { uniqPush(right, seenR, r.doi, r.doi.toLowerCase()); });
      var onlyL = left.filter(function (d) { return !seenR[d.toLowerCase()]; });
      var onlyR = right.filter(function (d) { return !seenL[d.toLowerCase()]; });
      var same = left.filter(function (d) { return seenR[d.toLowerCase()]; }).length;
      return [
        '左侧 ' + left.length + ' 个，右侧 ' + right.length + ' 个，相同 ' + same + ' 个',
        '仅左侧（' + onlyL.length + ' 个）：' + (onlyL.length ? onlyL.join('；') : '无'),
        '仅右侧（' + onlyR.length + ' 个）：' + (onlyR.length ? onlyR.join('；') : '无')
      ].join('\n');
    }
  });

  function parseDoiListStrict(s) {
    var entries = nonEmptyLineEntries(s, 'DOI 列表'), out = [], seen = Object.create(null);
    entries.forEach(function (e) {
      var bare = normalizeDoiToken(e.text), issue = doiIssue(bare);
      if (issue) fail('第 ' + e.no + ' 行不是有效 DOI：' + issue + '（' + e.text + '）');
      uniqPush(out, seen, bare, bare.toLowerCase());
    });
    return out;
  }

  add('bib-doi-to-bib', 'office', 'DOI 列表转 BibTeX 骨架',
    '每行一个有效 DOI（可带 doi: 或 doi.org 链接），去重后生成仅含 doi、url 和待补全说明的 @misc 骨架；不联网补全作者、题名、年份等题录',
    '10.1038/nature14539\ndoi:10.1000/xyz123\nhttps://doi.org/10.1038/nature14539', {
    '处理': s => {
      var dois = parseDoiListStrict(s), used = Object.create(null);
      return dois.map(function (doi) {
        var key = doiKey(doi, used);
        return '@misc{' + key + ',\n  doi = {' + doi + '},\n  url = {https://doi.org/' + doi + '},\n  note = {题录信息待补全}\n}';
      }).join('\n\n');
    }
  });

  add('bib-doi-to-ris', 'office', 'DOI 列表转 RIS 骨架',
    '每行一个有效 DOI（可带 doi: 或 doi.org 链接），去重后生成 TY=GEN 的 RIS 骨架，含 DO、UR 与待补全说明；不联网补全作者、题名、年份等题录',
    '10.1038/nature14539\ndoi:10.1000/xyz123\nhttps://doi.org/10.1038/nature14539', {
    '处理': s => {
      var dois = parseDoiListStrict(s);
      return dois.map(function (doi) {
        return ['TY  - GEN', 'DO  - ' + doi, 'UR  - https://doi.org/' + doi, 'N1  - 题录信息待补全', 'ER  - '].join('\n');
      }).join('\n\n');
    }
  });

  var URL_TRACK_EXACT = { fbclid: 1, gclid: 1, dclid: 1, msclkid: 1, yclid: 1, mc_cid: 1, mc_eid: 1, igshid: 1, mkt_tok: 1, _hsenc: 1, _hsmi: 1, vero_id: 1, oly_anon_id: 1, oly_enc_id: 1, s_cid: 1 };

  function isTrackingParam(seg) {
    var rawName = seg.split('=')[0], name;
    try { name = decodeURIComponent(rawName.replace(/\+/g, ' ')); } catch (e) { name = rawName; }
    name = name.toLowerCase();
    return name.indexOf('utm_') === 0 || URL_TRACK_EXACT[name] === 1;
  }

  function cleanUrlLine(line, no) {
    if (!/^https?:\/\/[^\s\/?#]+[^\s]*$/i.test(line)) fail('第 ' + no + ' 行必须是有效的 http/https 链接：' + line);
    try {
      var u = new URL(line);
      if (!u.hostname) fail('缺少主机名');
    } catch (e) {
      fail('第 ' + no + ' 行不是有效链接：' + line);
    }
    var hashIdx = line.indexOf('#');
    var hash = hashIdx >= 0 ? line.slice(hashIdx) : '';
    var beforeHash = hashIdx >= 0 ? line.slice(0, hashIdx) : line;
    var qIdx = beforeHash.indexOf('?');
    if (qIdx < 0) return line;
    var base = beforeHash.slice(0, qIdx), query = beforeHash.slice(qIdx + 1);
    var parts = query === '' ? [] : query.split('&');
    var kept = parts.filter(function (p) { return p !== '' && !isTrackingParam(p); });
    return base + (kept.length ? '?' + kept.join('&') : '') + hash;
  }

  add('bib-url-clean', 'office', 'URL 跟踪参数清理',
    '每行一个 http/https 链接；去掉 utm_*、fbclid、gclid、mc_cid、mc_eid、igshid、mkt_tok、_hsenc、_hsmi 等跟踪参数，保留其余参数顺序与 #锚点；不访问网络、不跟随短链',
    'https://example.org/article?id=42&utm_source=newsletter&utm_medium=email&fbclid=abc#sec2\nhttps://example.org/path?utm_campaign=spring', {
    '处理': s => nonEmptyLineEntries(s, '链接列表').map(function (e) {
      return cleanUrlLine(e.text, e.no);
    }).join('\n')
  });

  /* ======================= 三、BibTeX 解析引擎 ======================= */

  function makeLineStarts(src) {
    var starts = [0];
    for (var i = 0; i < src.length; i++) if (src.charAt(i) === '\n') starts.push(i + 1);
    return starts;
  }

  function lineAt(starts, idx) {
    var lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= idx) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  }

  var BIB_DIRECTIVES = { comment: 1, preamble: 1, string: 1 };

  function scanBib(source, allowProse) {
    var src = requireText(source, 'BibTeX 内容');
    var starts = makeLineStarts(src);
    var entries = [], i = 0, proseChunks = [], proseStart = 0, outsidePos = -1;

    function err(pos, msg) { fail('第 ' + lineAt(starts, pos) + ' 行：' + msg); }

    while (i < src.length) {
      var ch = src.charAt(i);
      if (ch === '%') {
        var cEnd = i;
        while (cEnd < src.length && src.charAt(cEnd) !== '\n') cEnd++;
        i = cEnd;
        continue;
      }
      if (ch !== '@') {
        if (!(allowProse || /\s/.test(ch)) && outsidePos < 0) outsidePos = i;
        i++;
        continue;
      }

      var t0 = i + 1, p = t0;
      while (p < src.length && /[A-Za-z]/.test(src.charAt(p))) p++;
      if (p === t0) {
        if (allowProse) { i++; continue; }
        err(i, '@ 后缺少 BibTeX 条目类型');
      }
      var typeRaw = src.slice(t0, p), q = p;
      while (q < src.length && /\s/.test(src.charAt(q))) q++;
      if (src.charAt(q) !== '{' && src.charAt(q) !== '(') {
        if (allowProse) { i++; continue; }
        err(i, '@' + typeRaw + ' 后应为 { 或 (');
      }

      var open = src.charAt(q), close = open === '{' ? '}' : ')', end = -1, m, c;
      if (open === '{') {
        var depth = 1;
        for (m = q + 1; m < src.length; m++) {
          c = src.charAt(m);
          if (c === '\\') { m++; continue; }
          if (c === '{') depth++;
          else if (c === '}') { depth--; if (depth === 0) { end = m; break; } }
        }
      } else {
        var bd = 0, inQuote = false;
        for (m = q + 1; m < src.length; m++) {
          c = src.charAt(m);
          if (c === '\\') { m++; continue; }
          if (c === '{') bd++;
          else if (c === '}') {
            if (bd === 0) err(m, '圆括号 BibTeX 条目中出现多余的 }');
            bd--;
          } else if (c === '"' && bd === 0) inQuote = !inQuote;
          else if (c === ')' && bd === 0 && !inQuote) { end = m; break; }
        }
      }
      if (end < 0) err(i, 'BibTeX 条目未闭合：@' + typeRaw + '…');

      var typeLower = typeRaw.toLowerCase();
      if (BIB_DIRECTIVES[typeLower]) {
        if (allowProse) {
          proseChunks.push(src.slice(proseStart, i));
          proseChunks.push(src.slice(i, end + 1).replace(/[^\n]/g, ' '));
          proseStart = end + 1;
        }
        i = end + 1;
        continue;
      }

      var bodyStart = q + 1, bodyEnd = end;
      if (bodyEnd <= bodyStart) err(i, 'BibTeX 条目内容不能为空：@' + typeRaw);
      var comma = src.indexOf(',', bodyStart);
      if (comma > bodyEnd) comma = -1;
      var keyLimit = comma >= 0 ? comma : bodyEnd;
      var ks = bodyStart, ke = keyLimit;
      while (ks < keyLimit && /\s/.test(src.charAt(ks))) ks++;
      while (ke > ks && /\s/.test(src.charAt(ke - 1))) ke--;
      var key = src.slice(ks, ke);
      if (!key) err(i, 'BibTeX 条目缺少引用键：@' + typeRaw);
      if (!/^[^\s,{}()\\]+$/.test(key)) err(i, 'BibTeX 引用键格式有误（不能含空白、逗号、括号或反斜杠）：' + key);

      var fields = [], seen = Object.create(null);
      if (comma >= 0) {
        var fpos = comma + 1;
        while (true) {
          while (fpos < bodyEnd && /\s/.test(src.charAt(fpos))) fpos++;
          if (fpos >= bodyEnd) break;
          if (src.charAt(fpos) === ',') err(fpos, 'BibTeX 字段之间存在多余逗号：@' + typeRaw + '{' + key + '}');
          var fs = fpos;
          while (fpos < bodyEnd && /[A-Za-z0-9_:-]/.test(src.charAt(fpos))) fpos++;
          if (fpos === fs) err(fpos, 'BibTeX 字段名格式有误：@' + typeRaw + '{' + key + '}');
          var nameRaw = src.slice(fs, fpos);
          if (!/^[A-Za-z][A-Za-z0-9_:-]*$/.test(nameRaw)) err(fs, 'BibTeX 字段名须以英文字母开头，且仅含字母、数字、_ : -：' + nameRaw);
          while (fpos < bodyEnd && /\s/.test(src.charAt(fpos))) fpos++;
          if (src.charAt(fpos) !== '=') err(fpos, 'BibTeX 字段 ' + nameRaw + ' 后缺少等号');
          fpos++;
          while (fpos < bodyEnd && /\s/.test(src.charAt(fpos))) fpos++;
          if (fpos >= bodyEnd) err(fs, 'BibTeX 字段 ' + nameRaw + ' 缺少值');

          var vs = fpos, ve, inner;
          if (src.charAt(fpos) === '{') {
            var d2 = 0, q2 = fpos;
            for (; q2 < bodyEnd; q2++) {
              var c2 = src.charAt(q2);
              if (c2 === '\\') { q2++; continue; }
              if (c2 === '{') d2++;
              else if (c2 === '}') { d2--; if (d2 === 0) { q2++; break; } }
            }
            if (d2 !== 0) err(vs, 'BibTeX 字段 ' + nameRaw + ' 的花括号未闭合');
            ve = q2;
            inner = src.slice(vs + 1, ve - 1);
          } else if (src.charAt(fpos) === '"') {
            var d3 = 0, q3 = fpos + 1, closed = false;
            for (; q3 < bodyEnd; q3++) {
              var c3 = src.charAt(q3);
              if (c3 === '\\') { q3++; continue; }
              if (c3 === '{') d3++;
              else if (c3 === '}') {
                if (d3 === 0) err(q3, 'BibTeX 字段 ' + nameRaw + ' 的引号值中出现多余的 }');
                d3--;
              } else if (c3 === '"' && d3 === 0) { q3++; closed = true; break; }
            }
            if (!closed) err(vs, 'BibTeX 字段 ' + nameRaw + ' 的引号未闭合');
            ve = q3;
            inner = src.slice(vs + 1, ve - 1);
          } else {
            var q4 = fpos;
            while (q4 < bodyEnd && !/[\s,#]/.test(src.charAt(q4))) q4++;
            if (q4 === fpos) err(fpos, 'BibTeX 字段 ' + nameRaw + ' 的值格式有误');
            ve = q4;
            inner = src.slice(vs, ve);
          }

          var lower = nameRaw.toLowerCase();
          if (seen[lower]) err(fs, 'BibTeX 条目 ' + key + ' 的字段重复：' + lower);
          seen[lower] = true;
          fields.push({
            name: lower, nameRaw: nameRaw, start: fs, end: ve,
            valueStart: vs, valueEnd: ve, rawValue: src.slice(vs, ve),
            inner: collapseWs(inner), value: collapseWs(inner)
          });

          fpos = ve;
          while (fpos < bodyEnd && /\s/.test(src.charAt(fpos))) fpos++;
          if (fpos < bodyEnd) {
            if (src.charAt(fpos) === '#') err(fpos, 'BibTeX 字段 ' + lower + ' 不支持 # 字符串拼接');
            if (src.charAt(fpos) !== ',') err(fpos, 'BibTeX 字段 ' + lower + ' 后缺少逗号');
            fpos++;
          } else break;
        }
      }

      var fieldMap = Object.create(null);
      for (var fi = 0; fi < fields.length; fi++) fieldMap[fields[fi].name] = fields[fi];
      entries.push({
        type: typeLower, typeRaw: typeRaw, key: key,
        start: i, end: end + 1, raw: src.slice(i, end + 1),
        open: open, closeChar: close, bodyStart: bodyStart, bodyEnd: bodyEnd,
        keyStart: ks, keyEnd: ke, fields: fields, fieldMap: fieldMap,
        line: lineAt(starts, i)
      });

      if (allowProse) {
        proseChunks.push(src.slice(proseStart, i));
        proseChunks.push(src.slice(i, end + 1).replace(/[^\n]/g, ' '));
        proseStart = end + 1;
      }
      i = end + 1;
    }

    if (!entries.length) fail('未找到 BibTeX 条目（应以 @类型{引用键,…} 开头）');
    if (outsidePos >= 0) err(outsidePos, 'BibTeX 条目之外存在多余文本：' + src.charAt(outsidePos));
    return { src: src, entries: entries, prose: allowProse ? proseChunks.concat([src.slice(proseStart)]).join('') : '' };
  }

  function rebuildEntry(src, e, fields) {
    var head = src.slice(e.start, e.keyEnd);
    if (!fields.length) return head + '\n' + e.closeChar;
    var body = fields.map(function (f) { return '  ' + src.slice(f.start, f.end).trim(); }).join(',\n');
    return head + ',\n' + body + '\n' + e.closeChar;
  }

  function duplicateKeyGroups(entries) {
    var map = Object.create(null), order = [];
    for (var i = 0; i < entries.length; i++) {
      var k = entries[i].key;
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(entries[i]);
    }
    return order.filter(function (k) { return map[k].length > 1; }).map(function (k) { return { key: k, entries: map[k] }; });
  }

  function getField(e, name) { return e.fieldMap[name] || null; }

  var COMBINING = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307', c: '\u0327', v: '\u030c', u: '\u0306', H: '\u030b', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
  var LATEX_SPECIAL = { textasciitilde: '~', textasciicircum: '^', textbackslash: '\\', textbar: '|', textless: '<', textgreater: '>', ss: 'ß', SS: 'ẞ', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', LaTeX: 'LaTeX', TeX: 'TeX', ldots: '…', dots: '…', textendash: '–', textemdash: '—', textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”', nobreakspace: ' ', quad: ' ', qquad: ' ' };

  function latexToText(input) {
    var s = String(input);
    s = s.replace(/\\(["'`^~=\.])\s*\{?\s*([A-Za-z])\s*\}?/g, function (m, acc, ch) { return ch + COMBINING[acc]; });
    s = s.replace(/\\([cvuHkrdb])\s*\{\s*([A-Za-z])\s*\}/g, function (m, acc, ch) { return ch + COMBINING[acc]; });
    if (s.normalize) s = s.normalize('NFC');
    s = s.replace(/\\([A-Za-z]+)\*?(\{\})?/g, function (m, name) {
      return Object.prototype.hasOwnProperty.call(LATEX_SPECIAL, name) ? LATEX_SPECIAL[name] : m;
    });
    s = s.replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, '$1');
    var prev;
    do {
      prev = s;
      s = s.replace(/\\(?:emph|textit|textbf|textrm|texttt|textsc|textsf|textnormal|textup|textsl|mkbibemph|mkbibbold|url|nolinkurl|mbox|hbox|textsuperscript|textsubscript)\s*\{([^{}]*)\}/g, '$1');
    } while (s !== prev);
    s = s.replace(/\\[A-Za-z]+\*?/g, '');
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '\\' && (s.charAt(i + 1) === '{' || s.charAt(i + 1) === '}')) { out += s.charAt(i + 1); i++; continue; }
      if (c === '{' || c === '}') continue;
      out += c;
    }
    return collapseWs(out.replace(/\\([&%$#_])/g, '$1'));
  }

  function unbraceRaw(input) {
    var s = String(input), out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '\\' && (s.charAt(i + 1) === '{' || s.charAt(i + 1) === '}')) { out += s.charAt(i + 1); i++; continue; }
      if (c === '{' || c === '}') continue;
      out += c;
    }
    return collapseWs(out.replace(/\\([&%$#_])/g, '$1'));
  }

  function fieldText(e, name) {
    var f = getField(e, name);
    return f ? latexToText(f.inner) : '';
  }

  function fieldLink(e, name) {
    var f = getField(e, name);
    return f ? unbraceRaw(f.inner) : '';
  }

  function findEntryDoi(e, strict) {
    var f = getField(e, 'doi');
    if (f && f.inner.trim()) {
      var raw = unbraceRaw(f.inner);
      var bare = normalizeDoiToken(raw);
      if (DOI_RE.test(bare)) return bare;
      var recs = extractDoiRecords(raw);
      if (recs.length) return recs[0].doi;
      if (strict) fail('条目 ' + e.key + ' 的 doi 字段不是有效 DOI：' + raw);
    }
    var u = getField(e, 'url');
    if (u && u.inner.trim()) {
      var recs2 = extractDoiRecords(unbraceRaw(u.inner));
      if (recs2.length) return recs2[0].doi;
    }
    return '';
  }

  function foldAscii(s) {
    var t = String(s);
    if (t.normalize) t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return t;
  }

  function surnameAscii(name) {
    var t = String(name).trim(), comma = t.indexOf(',');
    var surname = comma >= 0 ? t.slice(0, comma) : (t.split(/\s+/).pop() || '');
    return foldAscii(surname).toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  var TITLE_STOP = { a: 1, an: 1, the: 1, on: 1, in: 1, of: 1, for: 1, and: 1, to: 1, with: 1, from: 1, by: 1, at: 1, as: 1, or: 1, is: 1, are: 1 };

  function titleKeyword(title) {
    var t = foldAscii(title), words = t.match(/[A-Za-z]+/g) || [];
    for (var i = 0; i < words.length; i++) {
      var w = words[i].toLowerCase();
      if (!TITLE_STOP[w]) return w.slice(0, 16);
    }
    return 'item';
  }

  function uniqueKey(base, used) {
    var key = base, n = 2;
    while (used[key]) { key = base + n; n++; }
    used[key] = true;
    return key;
  }

  function entryYearText(e) {
    var y = fieldText(e, 'year');
    if (y) { var m = /\d{4}/.exec(y); return m ? m[0] : y; }
    var d = fieldText(e, 'date');
    if (d) { var m2 = /\d{4}/.exec(d); return m2 ? m2[0] : d; }
    return '';
  }

  function splitAuthors(text) {
    return String(text || '').split(/\s+and\s+/i).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function escapeBibText(s) {
    var input = String(s), out = '';
    for (var i = 0; i < input.length; i++) {
      var c = input.charAt(i);
      if (c === '\\') out += '\\textbackslash{}';
      else if (c === '&') out += '\\&';
      else if (c === '%') out += '\\%';
      else if (c === '$') out += '\\$';
      else if (c === '#') out += '\\#';
      else if (c === '_') out += '\\_';
      else if (c === '{') out += '\\{';
      else if (c === '}') out += '\\}';
      else if (c === '~') out += '\\textasciitilde{}';
      else if (c === '^') out += '\\textasciicircum{}';
      else out += c;
    }
    return out;
  }

  function isWrappedBraceGroup(s) {
    if (s.length < 2 || s.charAt(0) !== '{' || s.charAt(s.length - 1) !== '}') return false;
    var d = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (c === '\\') { i++; continue; }
      if (c === '{') d++;
      else if (c === '}') { d--; if (d === 0) return i === s.length - 1; if (d < 0) return false; }
    }
    return false;
  }

  var BIB_TO_RIS = { article: 'JOUR', inproceedings: 'CONF', conference: 'CONF', book: 'BOOK', incollection: 'CHAP', inbook: 'CHAP', phdthesis: 'THES', mastersthesis: 'THES', thesis: 'THES', techreport: 'RPRT', report: 'RPRT', misc: 'GEN', online: 'ELEC', electronic: 'ELEC', unpublished: 'UNPB', booklet: 'BOOK', manual: 'GEN', proceedings: 'BOOK' };
  var RIS_TO_BIB = { JOUR: 'article', CONF: 'inproceedings', BOOK: 'book', CHAP: 'incollection', THES: 'phdthesis', RPRT: 'techreport', ELEC: 'online', UNPB: 'unpublished', GEN: 'misc', MGZN: 'article', NEWS: 'article', PAT: 'misc', STAND: 'misc', DATA: 'misc' };
  var FIELD_ORDER = ['author', 'editor', 'title', 'booktitle', 'journal', 'year', 'date', 'volume', 'number', 'pages', 'publisher', 'address', 'edition', 'series', 'doi', 'isbn', 'issn', 'url', 'abstract', 'keywords', 'language', 'note'];

  function normalizePages(text) {
    return String(text || '').trim().replace(/\s*-{1,2}\s*/g, '–');
  }

  function splitPageRange(text) {
    var t = String(text || '').trim();
    if (!t) return { sp: '', ep: '' };
    var parts = t.split(/\s*[-–—]+\s*/);
    if (parts.length >= 2 && parts[0] && parts[1]) return { sp: parts[0], ep: parts.slice(1).join('-') };
    return { sp: t, ep: '' };
  }

  function ensureUniqueBibKeys(parsed) {
    var groups = duplicateKeyGroups(parsed.entries);
    if (groups.length) fail('BibTeX 中存在重复引用键：' + groups.map(function (g) { return g.key; }).join('、'));
  }

  /* ======================= 四、BibTeX 工具 ======================= */

  add('bib-bibtex-lint', 'office', 'BibTeX 结构检查',
    '检查条目定界、字段名/等号/逗号/引号/花括号配对、重复字段与重复引用键，报告首个中文错误；不展开 @string 宏与 # 拼接，不校验字段内容真实性',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  journal = {Nature},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  publisher = {MIT Press},\n  year = {2019}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      ensureUniqueBibKeys(parsed);
      return '结构检查通过：共 ' + parsed.entries.length + ' 条 BibTeX 条目，字段语法正确、引用键无重复。';
    }
  });

  add('bib-bibtex-check', 'office', 'BibTeX 必填字段检查',
    '逐条检查 title、author/editor（至少一项）、year/date（至少一项）是否存在且非空；不校验期刊名、卷期页码等类型专属字段，不判断内容真假',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  journal = {Nature},\n  year = {2020}\n}\n\n@article{lee2021,\n  author = {Lee, Min},\n  title = {Unfinished Record},\n  journal = {Journal of Tests}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), bad = [];
      parsed.entries.forEach(function (e) {
        var miss = [];
        if (!fieldText(e, 'title')) miss.push('title');
        if (!fieldText(e, 'author') && !fieldText(e, 'editor')) miss.push('author/editor');
        if (!fieldText(e, 'year') && !fieldText(e, 'date')) miss.push('year/date');
        if (miss.length) bad.push('- ' + e.key + '：缺少 ' + miss.join('、'));
      });
      if (!bad.length) return '必填字段检查通过：' + parsed.entries.length + ' 条条目均含 title、author/editor 与 year/date。';
      return ['必填字段检查：' + bad.length + ' / ' + parsed.entries.length + ' 条存在缺失'].concat(bad).join('\n');
    }
  });

  add('bib-bibtex-keys', 'office', 'BibTeX 引用键列表',
    '按条目出现顺序每行输出一个引用键；重复键照常列出，不排序、不去重（查重请用“BibTeX 重复键检查”）',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  journal = {Nature},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  publisher = {MIT Press},\n  year = {2019}\n}', {
    '处理': s => scanBib(s, false).entries.map(function (e) { return e.key; }).join('\n')
  });

  add('bib-bibtex-dupkeys', 'office', 'BibTeX 重复键检查',
    '检查 BibTeX 条目中重复出现的引用键（区分大小写），列出出现次数、条目序号与起始行号；不检查键名是否符合 ASCII 命名规则',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  year = {2019}\n}\n\n@misc{smith2020,\n  author = {Smith, John},\n  title = {Erratum},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), groups = duplicateKeyGroups(parsed.entries);
      if (!groups.length) return '未发现重复引用键：共 ' + parsed.entries.length + ' 条条目，' + parsed.entries.length + ' 个不同键。';
      var out = ['发现 ' + groups.length + ' 组重复引用键：'];
      groups.forEach(function (g) {
        var idx = g.entries.map(function (e) { return parsed.entries.indexOf(e) + 1; });
        var lines = g.entries.map(function (e) { return e.line; });
        out.push('- ' + g.key + '：出现 ' + g.entries.length + ' 次（条目序号 ' + idx.join('、') + '；起始行 ' + lines.join('、') + '）');
      });
      return out.join('\n');
    }
  });

  add('bib-bibtex-keygen', 'office', 'BibTeX 引用键重建',
    '按“第一作者姓（无作者取编者，再取 anon）+ 四位年份（无则 nd）+ 标题首个非停用词（无则 item）”生成小写 ASCII 引用键，重复时加 2、3…；无法转为 ASCII 的姓名回退为 anon，不更新 crossref 与正文引用',
    '@article{old:key1,\n  author = {M{\\"u}ller, Hans and Doe, Jane},\n  title = {Deep Learning for Imaging},\n  year = {2020}\n}\n\n@article{whatever,\n  author = {M{\\"u}ller, Hans},\n  title = {Deep Learning Again},\n  year = {2020}\n}\n\n@misc{nokeyinfo,\n  title = {The Study}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), used = Object.create(null);
      return parsed.entries.map(function (e) {
        var authors = splitAuthors(fieldText(e, 'author'));
        if (!authors.length) authors = splitAuthors(fieldText(e, 'editor'));
        var surname = authors.length ? surnameAscii(authors[0]) : '';
        var yearText = entryYearText(e), year = /\d{4}/.exec(yearText);
        var base = (surname || 'anon') + (year ? year[0] : 'nd') + titleKeyword(fieldText(e, 'title'));
        var key = uniqueKey(base, used);
        return parsed.src.slice(e.start, e.keyStart) + key + parsed.src.slice(e.keyEnd, e.end);
      }).join('\n\n');
    }
  });

  add('bib-bibtex-keycheck', 'office', 'BibTeX 键名规范检查',
    '检查引用键是否为 ASCII 命名：仅允许字母、数字和 _ . : -，且以字母或数字开头；不检查重复键，也不检查键是否有语义',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  year = {2020}\n}\n\n@misc{张三2021,\n  author = {张三},\n  title = {中文键名示例},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), bad = [];
      parsed.entries.forEach(function (e) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(e.key)) bad.push('- 第 ' + e.line + ' 行：' + e.key);
      });
      if (!bad.length) return '键名检查通过：' + parsed.entries.length + ' 个引用键均符合 ASCII 命名规则。';
      return ['键名检查：' + bad.length + ' / ' + parsed.entries.length + ' 个引用键不规范（仅允许字母、数字和 _ . : -，且以字母或数字开头）'].concat(bad).join('\n');
    }
  });

  add('bib-bibtex-types', 'office', 'BibTeX 条目类型统计',
    '按 @ 后的条目类型统计条数与占比（不区分大小写），按条数降序、类型名升序输出；只统计条目类型，不推断文献质量',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  year = {2019}\n}\n\n@article{lee2022,\n  author = {Lee, Min},\n  title = {Follow-up Study},\n  year = {2022}\n}\n\n@inproceedings{wang2023,\n  author = {Wang, Wei},\n  title = {A Conference Paper},\n  year = {2023}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), counts = Object.create(null), total = parsed.entries.length;
      parsed.entries.forEach(function (e) { counts[e.type] = (counts[e.type] || 0) + 1; });
      var types = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : a > b ? 1 : 0); });
      return ['BibTeX 条目：' + total + ' 条'].concat(types.map(function (t) {
        return t + '：' + counts[t] + ' 条（' + pct(counts[t], total) + '）';
      })).join('\n');
    }
  });

  add('bib-bibtex-missing-doi', 'office', 'BibTeX 缺 DOI 清单',
    '检查每条 BibTeX 条目是否有可识别的 DOI：优先 doi 字段，其次 url 中的 doi.org 链接；缺失时列出引用键与类型，不联网补全，不判断 DOI 是否可解析',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  doi = {10.1038/nature14539},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  url = {https://doi.org/10.1000/xyz123},\n  year = {2019}\n}\n\n@misc{lee2021,\n  author = {Lee, Min},\n  title = {Unregistered Note},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), missing = [];
      parsed.entries.forEach(function (e) { if (!findEntryDoi(e, false)) missing.push(e); });
      if (!missing.length) return '全部条目均有 DOI：共 ' + parsed.entries.length + ' 条。';
      return ['缺少 DOI：' + missing.length + ' / ' + parsed.entries.length + ' 条'].concat(missing.map(function (e) {
        return '- ' + e.key + '（' + e.type + '）';
      })).join('\n');
    }
  });

  add('bib-bibtex-protect-title', 'office', 'BibTeX 标题大小写保护',
    '把每条 BibTeX 的 title 值整体包成双花括号 {{…}} 以保护大小写，已整体保护的不变；只处理 title 字段，不处理 booktitle、journal，不改变条目顺序',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning with {DNA}},\n  journal = {Nature},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {{Optimization Methods}},\n  publisher = {MIT Press},\n  year = {2019}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      return parsed.entries.map(function (e) {
        var f = getField(e, 'title');
        if (!f) return e.raw;
        var rv = f.rawValue, inner = (rv.charAt(0) === '{' || rv.charAt(0) === '"') ? rv.slice(1, -1) : rv;
        var norm = collapseWs(inner);
        var next = isWrappedBraceGroup(norm) ? rv : '{{' + norm + '}}';
        return parsed.src.slice(e.start, f.valueStart) + next + parsed.src.slice(f.valueEnd, e.end);
      }).join('\n\n');
    }
  });

  add('bib-bibtex-strip-fields', 'office', 'BibTeX 删除摘要等字段',
    '删除每条 BibTeX 条目中的 abstract、keywords、file 三个字段（支持嵌套花括号与多行值），保留其余字段、条目顺序与引用键；不删除 url、note、doi',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  journal = {Nature},\n  year = {2020},\n  abstract = {This is a long abstract.\n    It spans two lines.},\n  keywords = {deep learning, medical imaging},\n  file = {smith2020.pdf}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), remove = { abstract: 1, keywords: 1, file: 1 };
      return parsed.entries.map(function (e) {
        var kept = e.fields.filter(function (f) { return !remove[f.name]; });
        return rebuildEntry(parsed.src, e, kept);
      }).join('\n\n');
    }
  });

  add('bib-bibtex-to-json', 'office', 'BibTeX 转 JSON',
    '输出 JSON 数组，每项含 type、key 与 fields；字段值去除外层定界符并解码常见 LaTeX 重音与格式命令，不展开 @string 宏，不保留 # 拼接，不保留条目外注释',
    '@article{smith2020,\n  author = {M{\\"u}ller, Hans and Doe, Jane},\n  title = {{Deep Learning} for {DNA}},\n  journal = {Nature},\n  year = {2020},\n  volume = {12},\n  pages = {45--67}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization Methods},\n  publisher = {MIT Press},\n  year = {2019}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      var list = parsed.entries.map(function (e) {
        var fields = {};
        e.fields.forEach(function (f) { fields[f.name] = latexToText(f.inner); });
        return { type: e.type, key: e.key, fields: fields };
      });
      return JSON.stringify(list, null, 2);
    }
  });

  add('bib-bibtex-to-ris', 'office', 'BibTeX 转 RIS',
    '把常见 BibTeX 条目转为 RIS：映射 article、inproceedings、book、incollection、thesis、techreport、misc、online 等类型及作者、题名、期刊/会议录、年卷期页、出版社、DOI、URL、摘要、关键词等常见字段；未知类型记为 GEN，缺失字段不输出，无效 doi 字段报中文错误',
    '@article{smith2020,\n  author = {Smith, John and Doe, Jane},\n  title = {Deep Learning for Medical Imaging},\n  journal = {Nature},\n  year = {2020},\n  volume = {12},\n  number = {3},\n  pages = {45--67},\n  doi = {10.1038/nature14539}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization Methods},\n  publisher = {MIT Press},\n  address = {Cambridge},\n  year = {2019},\n  isbn = {978-0-262-04300-7}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      var blocks = parsed.entries.map(function (e) {
        var ty = BIB_TO_RIS[e.type] || 'GEN', lines = ['TY  - ' + ty];
        var title = fieldText(e, 'title');
        if (title) lines.push('TI  - ' + title);
        splitAuthors(fieldText(e, 'author')).forEach(function (a) { lines.push('AU  - ' + a); });
        splitAuthors(fieldText(e, 'editor')).forEach(function (a) { lines.push('A2  - ' + a); });
        var journal = fieldText(e, 'journal'), booktitle = fieldText(e, 'booktitle');
        if (e.type === 'article') { if (journal) lines.push('JO  - ' + journal); }
        else if (booktitle && (e.type === 'inproceedings' || e.type === 'conference' || e.type === 'incollection' || e.type === 'inbook')) lines.push('T2  - ' + booktitle);
        else if (journal) lines.push('JO  - ' + journal);
        else if (booktitle) lines.push('T2  - ' + booktitle);
        var year = entryYearText(e);
        if (year) lines.push('PY  - ' + year);
        var volume = fieldText(e, 'volume'), number = fieldText(e, 'number'), pages = fieldText(e, 'pages');
        if (volume) lines.push('VL  - ' + volume);
        if (number) lines.push('IS  - ' + number);
        if (pages) {
          var pr = splitPageRange(pages);
          if (pr.sp) lines.push('SP  - ' + pr.sp);
          if (pr.ep) lines.push('EP  - ' + pr.ep);
        }
        var publisher = fieldText(e, 'publisher'), address = fieldText(e, 'address');
        if (publisher) lines.push('PB  - ' + publisher);
        if (address) lines.push('CY  - ' + address);
        var isbn = fieldText(e, 'isbn'), issn = fieldText(e, 'issn');
        if (isbn) lines.push('SN  - ' + isbn);
        if (issn) lines.push('SN  - ' + issn);
        var doi = findEntryDoi(e, true);
        if (doi) lines.push('DO  - ' + doi);
        var url = fieldLink(e, 'url');
        if (url) lines.push('UR  - ' + url);
        var abstract = fieldText(e, 'abstract');
        if (abstract) lines.push('AB  - ' + abstract);
        var kw = fieldText(e, 'keywords');
        if (kw) kw.split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (k) { lines.push('KW  - ' + k); });
        var lang = fieldText(e, 'language') || fieldText(e, 'langid');
        if (lang) lines.push('LA  - ' + lang);
        var note = fieldText(e, 'note');
        if (note) lines.push('N1  - ' + note);
        lines.push('ER  - ');
        return lines.join('\n');
      });
      return blocks.join('\n\n');
    }
  });

  add('bib-bibtex-to-doi', 'office', 'BibTeX DOI 清单',
    '逐条读取 doi 字段（去掉 doi: 或链接前缀），缺失时从 url 的 doi.org 链接提取，按首次出现去重输出裸 DOI；不联网查询，不输出无法识别的字段文本',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  doi = {https://doi.org/10.1038/nature14539},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  url = {https://doi.org/10.1000/xyz123},\n  year = {2019}\n}\n\n@misc{lee2021,\n  author = {Lee, Min},\n  title = {No Identifier},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), dois = [], seen = Object.create(null);
      parsed.entries.forEach(function (e) {
        var d = findEntryDoi(e, false);
        if (d) uniqPush(dois, seen, d, d.toLowerCase());
      });
      if (!dois.length) fail('未在 BibTeX 条目中找到有效 DOI（doi 字段或 doi.org 链接）');
      return dois.join('\n');
    }
  });

  add('bib-bibtex-escape', 'office', 'BibTeX 特殊字符转义',
    '每行一段纯文本，逐字符转义 BibTeX/TeX 特殊字符 \\ & % $ # _ { } ~ ^；不解析已有 LaTeX 命令，反斜杠按普通字符转义，输出可粘贴进字段值的文本',
    'Deep learning & AI: 100% of $x_i #1 {demo} ~ ^ \\ path\nA_B and C_D', {
    '处理': s => nonEmptyLines(s, '纯文本').map(escapeBibText).join('\n')
  });

  add('bib-bibtex-doi-fill', 'office', 'BibTeX DOI 字段补齐',
    '对缺少 doi 字段的条目，从其 url 字段中的 doi.org 链接提取 DOI 并追加 doi = {…}；已有 doi 字段（即使为空）不覆盖，不联网查询，不处理其他字段中的链接',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  url = {https://doi.org/10.1038/nature14539},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  doi = {10.1000/already},\n  year = {2019}\n}\n\n@misc{lee2021,\n  author = {Lee, Min},\n  title = {No DOI},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      return parsed.entries.map(function (e) {
        if (getField(e, 'doi')) return e.raw;
        var u = getField(e, 'url');
        if (!u) return e.raw;
        var recs = extractDoiRecords(unbraceRaw(u.inner));
        if (!recs.length) return e.raw;
        var beforeClose = e.raw.slice(0, -1);
        var trimmed = beforeClose.replace(/\s+$/, '');
        var sep = /,$/.test(trimmed) ? '\n' : ',\n';
        return trimmed + sep + '  doi = {' + recs[0].doi + '}\n' + e.closeChar;
      }).join('\n\n');
    }
  });

  add('bib-bibtex-sort', 'office', 'BibTeX 按引用键排序',
    '把 BibTeX 条目按引用键升序排列（不区分大小写，键相同保持原顺序），条目内容原样输出；不改写正文引用，不合并重复键',
    '@article{zeta2022,\n  author = {Zeta, Zoe},\n  title = {Last Alphabetically},\n  year = {2022}\n}\n\n@book{Alpha2020,\n  author = {Alpha, Ann},\n  title = {First Alphabetically},\n  year = {2020}\n}\n\n@misc{mu2021,\n  author = {Mu, Max},\n  title = {In the Middle},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      var items = parsed.entries.map(function (e, i) { return { e: e, i: i }; });
      items.sort(function (a, b) {
        var ka = a.e.key.toLowerCase(), kb = b.e.key.toLowerCase();
        return ka < kb ? -1 : ka > kb ? 1 : a.i - b.i;
      });
      return items.map(function (x) { return x.e.raw; }).join('\n\n');
    }
  });

  add('bib-bibtex-dedupe', 'office', 'BibTeX 按 DOI 去重',
    '比较各条目 doi 字段或 url 中 doi.org 链接的 DOI（不区分大小写），保留首次出现的条目，无 DOI 的条目全部保留；被移除项以 % 注释列在末尾，不比较题名或作者',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  doi = {10.1000/ABC_123},\n  year = {2020}\n}\n\n@article{smith2020copy,\n  author = {Smith, John},\n  title = {Deep Learning},\n  url = {https://doi.org/10.1000/abc_123},\n  year = {2020}\n}\n\n@misc{lee2021,\n  author = {Lee, Min},\n  title = {No DOI and Kept},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), kept = [], removed = [], seen = Object.create(null);
      parsed.entries.forEach(function (e) {
        var doi = findEntryDoi(e, false);
        if (!doi) { kept.push(e.raw); return; }
        var k = doi.toLowerCase();
        if (seen[k]) removed.push({ e: e, kept: seen[k] });
        else { seen[k] = e.key; kept.push(e.raw); }
      });
      removed.forEach(function (r) {
        kept.push('% 已按 DOI 去重移除：' + r.e.key + '（与 ' + r.kept + ' 重复）');
      });
      return kept.join('\n\n');
    }
  });

  add('bib-bibtex-field-order', 'office', 'BibTeX 字段顺序整理',
    '每条内按 author→editor→title→booktitle→journal→year→date→volume→number→pages→publisher→address→edition→series→doi→isbn→issn→url→abstract→keywords→language→note 重排字段，未列字段按字母序排在末尾；不改字段值、不重排条目',
    '@article{smith2020,\n  year = {2020},\n  doi = {10.1038/nature14539},\n  title = {Deep Learning},\n  author = {Smith, John},\n  journal = {Nature},\n  volume = {12},\n  pages = {45--67},\n  keywords = {deep learning},\n  custom = {kept last}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      return parsed.entries.map(function (e) {
        var sorted = e.fields.slice().sort(function (a, b) {
          var ia = FIELD_ORDER.indexOf(a.name), ib = FIELD_ORDER.indexOf(b.name);
          if (ia < 0 && ib < 0) return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
          if (ia < 0) return 1;
          if (ib < 0) return -1;
          return ia - ib;
        });
        return rebuildEntry(parsed.src, e, sorted);
      }).join('\n\n');
    }
  });

  add('bib-bibtex-to-md', 'office', 'BibTeX 转 Markdown 列表',
    '每条 BibTeX 输出一个 Markdown 列表项，使用 author/editor、title、journal/booktitle、year/date、volume、number、pages、publisher、doi、url；缺作者写“佚名”、缺年份写“n.d.”、缺 title 报中文错误，不改写姓名顺序',
    '@article{smith2020,\n  author = {Smith, John and Doe, Jane},\n  title = {Deep Learning for Medical Imaging},\n  journal = {Nature},\n  year = {2020},\n  volume = {12},\n  number = {3},\n  pages = {45--67},\n  doi = {10.1038/nature14539}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization Methods},\n  publisher = {MIT Press},\n  year = {2019}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false);
      return parsed.entries.map(function (e) {
        var title = fieldText(e, 'title').replace(/[.。]+$/, '');
        if (!title) fail('条目 ' + e.key + ' 缺少 title，无法生成 Markdown');
        var titleTail = /[?!？！]$/.test(title) ? title : title + '.';
        var authors = splitAuthors(fieldText(e, 'author'));
        if (!authors.length) authors = splitAuthors(fieldText(e, 'editor'));
        var authorText = authors.length ? authors.join('; ') : '佚名';
        var year = entryYearText(e) || 'n.d.';
        var journal = fieldText(e, 'journal'), booktitle = fieldText(e, 'booktitle');
        var volume = fieldText(e, 'volume'), number = fieldText(e, 'number'), pages = normalizePages(fieldText(e, 'pages'));
        var publisher = fieldText(e, 'publisher'), loc = '';
        if (journal) {
          loc = '*' + journal + '*';
          if (volume) loc += ', ' + volume + (number ? '(' + number + ')' : '');
          else if (number) loc += ', (' + number + ')';
          if (pages) loc += ': ' + pages;
        } else if (booktitle) {
          loc = 'In *' + booktitle + '*' + (publisher ? ' (' + publisher + ')' : '');
          if (pages) loc += ', ' + pages;
        } else {
          if (publisher) loc = publisher;
          if (pages) loc += (loc ? ', ' : '') + pages;
        }
        var doi = findEntryDoi(e, false), url = fieldLink(e, 'url');
        var link = doi ? ' https://doi.org/' + doi : (url ? ' ' + url : '');
        var item = '- ' + authorText + ' (' + year + '). *' + titleTail + '*';
        if (loc) item += ' ' + loc + (/[.!?]$/.test(loc) ? '' : '.');
        return item + link;
      }).join('\n');
    }
  });

  add('bib-bibtex-crossref', 'office', 'BibTeX crossref 核对',
    '检查 crossref 字段指向的引用键是否存在于同一批 BibTeX 条目中，列出缺失指向与行号；不检查 @proceedings 类型、必填字段或字段继承关系，不解析 xref 等字段',
    '@inproceedings{paperA,\n  author = {Smith, John},\n  title = {Paper A},\n  booktitle = {Proceedings of Testing},\n  year = {2023},\n  crossref = {proc2023}\n}\n\n@inproceedings{paperB,\n  author = {Doe, Jane},\n  title = {Paper B},\n  booktitle = {Proceedings of Testing},\n  year = {2023},\n  crossref = {proc2022}\n}\n\n@proceedings{proc2023,\n  title = {Proceedings of Testing},\n  year = {2023}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), keys = Object.create(null), withRef = 0, bad = [];
      parsed.entries.forEach(function (e) { keys[e.key] = true; });
      parsed.entries.forEach(function (e) {
        var f = getField(e, 'crossref');
        if (!f) return;
        withRef++;
        var target = unbraceRaw(f.inner).replace(/^["']|["']$/g, '').trim();
        if (!target) bad.push('- 第 ' + e.line + ' 行：' + e.key + ' 的 crossref 为空');
        else if (!keys[target]) bad.push('- 第 ' + e.line + ' 行：' + e.key + ' → ' + target + '（库中不存在）');
      });
      if (!withRef) return '未发现 crossref 字段：共 ' + parsed.entries.length + ' 条条目。';
      if (!bad.length) return 'crossref 核对通过：共 ' + withRef + ' 条含 crossref 的条目，指向的键均存在。';
      return ['crossref 核对：发现 ' + bad.length + ' 个问题（共 ' + withRef + ' 条含 crossref 的条目）'].concat(bad).join('\n');
    }
  });

  add('bib-ref-number-check', 'office', '参考文献编号检查',
    '逐行识别行首编号：[1]、［1］、(1)、（1）、1.、1．、1、或 1)；括号形式最多 4 位，带点号或顿号等形式最多 3 位（避免把“2020.”年份当编号），检查是否从 1 开始连续、有无重复、缺号、倒序、未编号行与空条目；不识别“一、”等中文序号',
    '[1] Smith J. Deep learning. Nature, 2020.\n[2] Adams J. Optimization. MIT Press, 2019.\n[2] Brown T. Language models. 2021.\n[4] Lee M. Uncited work. 2022.\n未编号的一条文献', {
    '处理': s => {
      var rawLines = requireText(s, '参考文献列表').split('\n');
      var nums = [], numbered = [], unnumbered = [], empties = [], noRe = /^\s*(?:[\[［(（]\s*(\d{1,4})\s*[\]］)）]|(\d{1,3})\s*[.．、)）]|(\d{4})\s*[、)）])\s*(.*)$/;
      for (var i = 0; i < rawLines.length; i++) {
        if (!rawLines[i].trim()) continue;
        var m = noRe.exec(rawLines[i]);
        if (!m) { unnumbered.push(i + 1); continue; }
        var n = parseInt(m[1] || m[2] || m[3], 10), body = (m[4] || '').trim();
        nums.push(n); numbered.push({ n: n, no: i + 1 });
        if (!body) empties.push(i + 1);
      }
      if (!numbered.length) fail('未识别到参考文献编号（支持 [1]、1.、(1) 等行首编号）');
      var counts = Object.create(null), pos = Object.create(null), max = 0;
      numbered.forEach(function (x, idx) {
        counts[x.n] = (counts[x.n] || 0) + 1;
        if (!pos[x.n]) pos[x.n] = [];
        pos[x.n].push(idx + 1);
        if (x.n > max) max = x.n;
      });
      var issues = [], dups = [], missing = [];
      Object.keys(counts).forEach(function (k) { if (counts[k] > 1) dups.push(parseInt(k, 10)); });
      dups.sort(function (a, b) { return a - b; });
      dups.forEach(function (n) { issues.push('编号 ' + n + ' 重复出现 ' + counts[n] + ' 次（第 ' + pos[n].join('、') + ' 条）'); });
      for (var k = 1; k <= max; k++) if (!counts[k]) missing.push(k);
      if (missing.length) issues.push('缺少编号：' + missing.join('、'));
      if (numbered[0].n !== 1) issues.push('起始编号为 ' + numbered[0].n + '，应从 1 开始');
      for (var j = 1; j < numbered.length; j++) {
        if (numbered[j].n < numbered[j - 1].n) issues.push('第 ' + (j + 1) + ' 条编号 ' + numbered[j].n + ' 小于前一条编号 ' + numbered[j - 1].n + '（顺序错乱）');
      }
      if (unnumbered.length) issues.push('未编号行：第 ' + unnumbered.join('、') + ' 行');
      if (empties.length) issues.push('编号后没有文献内容的行：第 ' + empties.join('、') + ' 行');
      if (!issues.length) return '编号检查通过：共 ' + numbered.length + ' 条，编号 1–' + numbered.length + ' 连续、无重复且顺序正确。';
      return ['编号检查：共识别 ' + numbered.length + ' 条编号文献（最大编号 ' + max + '），发现以下问题：'].concat(issues.map(function (x) { return '- ' + x; })).join('\n');
    }
  });

  add('bib-bibtex-year-check', 'office', 'BibTeX 年份合理性检查',
    '检查每条 BibTeX：year 须为 1500–2100 的四位整数；没有 year 时 date 须以该范围的四位年份开头；只查格式与范围，不判断年份是否真实或是否未来',
    '@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  date = {2019-05-01}\n}\n\n@misc{lee2021,\n  author = {Lee, Min},\n  title = {No Date}\n}\n\n@misc{old1499,\n  author = {Old, Author},\n  title = {Too Early},\n  year = {1499}\n}', {
    '处理': s => {
      var parsed = scanBib(s, false), bad = [];
      parsed.entries.forEach(function (e) {
        var y = fieldText(e, 'year'), d = fieldText(e, 'date');
        if (y) {
          if (!/^\d{4}$/.test(y) || +y < 1500 || +y > 2100) bad.push('- ' + e.key + '：year 值无效（' + y + '），应为 1500–2100 的四位年份');
        } else if (d) {
          var m = /^(\d{4})/.exec(d);
          if (!m || +m[1] < 1500 || +m[1] > 2100) bad.push('- ' + e.key + '：date 值无效（' + d + '），应以 1500–2100 的四位年份开头');
        } else {
          bad.push('- ' + e.key + '：缺少 year/date');
        }
      });
      if (!bad.length) return '年份检查通过：' + parsed.entries.length + ' 条条目均为 1500–2100 的有效年份格式。';
      return ['年份检查：' + bad.length + ' / ' + parsed.entries.length + ' 条存在问题'].concat(bad).join('\n');
    }
  });

  /* ======================= 五、RIS 工具 ======================= */

  var RIS_LINE_RE = /^([A-Za-z][A-Za-z0-9])[ \t]{1,3}-[ \t]?(.*)$/;

  function parseRis(source) {
    var src = requireText(source, 'RIS 内容'), rawLines = src.split('\n');
    var records = [], open = null, last = null;
    for (var i = 0; i < rawLines.length; i++) {
      var no = i + 1, raw = rawLines[i].replace(/[ \t]+$/, '');
      if (!raw.trim()) continue;
      if (/^[ \t]/.test(raw)) {
        if (!last) fail('第 ' + no + ' 行：续行前没有可归属的标签');
        last.value = (last.value ? last.value + ' ' : '') + raw.trim();
        continue;
      }
      var m = RIS_LINE_RE.exec(raw);
      if (!m) fail('第 ' + no + ' 行不是有效的 RIS 标签行（应为 “XX  - 值”）：' + raw.trim().slice(0, 40));
      var tag = m[1].toUpperCase(), value = m[2].trim();
      if (tag === 'TY') {
        if (open) fail('第 ' + no + ' 行：上一条 RIS 记录缺少 ER 结束标签');
        open = { line: no, fields: [] };
        last = { tag: 'TY', value: value, line: no };
        open.fields.push(last);
        continue;
      }
      if (!open) fail('第 ' + no + ' 行：每条 RIS 记录必须以 TY 标签开头');
      var f = { tag: tag, value: value, line: no };
      open.fields.push(f);
      last = f;
      if (tag === 'ER') { records.push(open); open = null; last = null; }
    }
    if (open) fail('第 ' + open.line + ' 行开始的 RIS 记录缺少 ER 结束标签');
    if (!records.length) fail('未找到 RIS 记录（每条记录以 TY 开始、ER 结束）');
    return records;
  }

  function risGet(rec, tags) {
    for (var i = 0; i < rec.fields.length; i++) {
      var f = rec.fields[i];
      if (tags.indexOf(f.tag) >= 0 && f.value !== '') return f.value;
    }
    return '';
  }

  function risAll(rec, tags) {
    var out = [];
    for (var i = 0; i < rec.fields.length; i++) {
      var f = rec.fields[i];
      if (tags.indexOf(f.tag) >= 0 && f.value !== '') out.push(f.value);
    }
    return out;
  }

  function risYear(rec) {
    var v = risGet(rec, ['PY', 'Y1', 'DA']), m = /\d{4}/.exec(v || '');
    return m ? m[0] : '';
  }

  function canonicalRis(records) {
    return records.map(function (rec) {
      return rec.fields.map(function (f) { return f.tag + '  - ' + f.value; }).join('\n');
    }).join('\n\n');
  }

  add('bib-ris-check', 'office', 'RIS 必备字段检查',
    '按 TY 开始、ER 结束解析 RIS，逐条检查 TY（非空）、TI/T1（题名）、AU/A1（作者）、PY/Y1/DA（年份）是否齐全；结构错误报中文错误，不校验字段内容真假',
    'TY  - JOUR\nTI  - Deep learning\nAU  - Smith, John\nPY  - 2020\nER  - \n\nTY  - BOOK\nTI  - Optimization\nPB  - MIT Press\nER  - ', {
    '处理': s => {
      var records = parseRis(s), bad = [];
      records.forEach(function (rec, i) {
        var miss = [];
        if (!risGet(rec, ['TY'])) miss.push('TY（类型）');
        if (!risGet(rec, ['TI', 'T1'])) miss.push('TI/T1（题名）');
        if (!risGet(rec, ['AU', 'A1'])) miss.push('AU/A1（作者）');
        if (!risGet(rec, ['PY', 'Y1', 'DA'])) miss.push('PY/Y1/DA（年份）');
        if (miss.length) bad.push('- 第 ' + (i + 1) + ' 条（起始第 ' + rec.line + ' 行）：缺少 ' + miss.join('、'));
      });
      if (!bad.length) return '检查通过：共 ' + records.length + ' 条 RIS 记录，TY、TI/T1、AU/A1、PY/Y1/DA 均齐全。';
      return ['RIS 必填字段检查：' + bad.length + ' / ' + records.length + ' 条记录存在缺失'].concat(bad).join('\n');
    }
  });

  add('bib-ris-clean', 'office', 'RIS 标签格式规范',
    '按标准 RIS 解析后重新输出：标签转大写、统一为“XX  - 值”、以空格开头的续行并入上一标签、删除空行；要求每条记录有 TY 与 ER，结构错误报中文错误',
    'ty - JOUR\nti -   Deep learning  \nau - Smith, John\n    and Doe, Jane\npy - 2020\ndo - 10.1038/nature14539\ner - ', {
    '处理': s => canonicalRis(parseRis(s))
  });

  add('bib-ris-to-bibtex', 'office', 'RIS 转 BibTeX',
    '把标准 RIS 记录转为 BibTeX：支持 JOUR/CONF/BOOK/CHAP/THES/RPRT/ELEC/UNPB/GEN 等类型及 ID/TI/T1/AU/A1/A2/JO/JF/T2/PY/Y1/DA/VL/IS/SP/EP/PB/CY/SN/DO/UR/AB/KW/LA/N1；未知 TY 记为 misc，ID 作引用键否则按第一作者姓+年份生成并去重，无效 DO 报中文错误',
    'TY  - JOUR\nID  - smith2020\nTI  - Deep learning\nAU  - Smith, John\nAU  - Doe, Jane\nJO  - Nature\nPY  - 2020\nVL  - 12\nIS  - 3\nSP  - 45\nEP  - 67\nDO  - 10.1038/nature14539\nER  - ', {
    '处理': s => {
      var records = parseRis(s), used = Object.create(null);
      return records.map(function (rec, idx) {
        var ty = (risGet(rec, ['TY']) || 'GEN').toUpperCase();
        var type = RIS_TO_BIB[ty] || 'misc';
        var id = risGet(rec, ['ID']).trim();
        var key;
        if (id && /^[^\s,{}()\\]+$/.test(id)) key = uniqueKey(id, used);
        else {
          var au = risAll(rec, ['AU', 'A1']), surname = au.length ? surnameAscii(au[0]) : '';
          key = uniqueKey((surname || 'ref') + (risYear(rec) || 'nd'), used);
        }
        var out = [];
        function addField(name, value, raw) {
          if (value === '' || value === null || value === undefined) return;
          out.push('  ' + name + ' = {' + (raw ? value : escapeBibText(value)) + '}');
        }
        var authors = risAll(rec, ['AU', 'A1']);
        if (authors.length) addField('author', authors.map(escapeBibText).join(' and '), true);
        var editors = risAll(rec, ['A2', 'ED']);
        if (editors.length) addField('editor', editors.map(escapeBibText).join(' and '), true);
        var title = risGet(rec, ['TI', 'T1']);
        if (title) addField('title', title);
        var journal = risGet(rec, ['JO', 'JF', 'T2']);
        var booktitle = risGet(rec, ['T2', 'BT']);
        if (type === 'article') addField('journal', journal);
        else if (type === 'inproceedings' || type === 'incollection') addField('booktitle', booktitle || journal);
        else {
          if (journal && ty !== 'BOOK') addField('journal', journal);
          if (booktitle && ty === 'BOOK') addField('series', booktitle);
        }
        addField('year', risYear(rec), true);
        addField('volume', risGet(rec, ['VL']), true);
        addField('number', risGet(rec, ['IS']), true);
        var sp = risGet(rec, ['SP']), ep = risGet(rec, ['EP']), pages = '';
        if (sp && ep) pages = sp + '--' + ep;
        else if (sp) pages = sp;
        else if (ep) pages = ep;
        if (pages) addField('pages', pages, true);
        addField('publisher', risGet(rec, ['PB']));
        addField('address', risGet(rec, ['CY']));
        addField('edition', risGet(rec, ['ET']));
        var sns = risAll(rec, ['SN']), isbn = '', issn = '';
        sns.forEach(function (v) {
          var compact = v.replace(/[-\s]/g, '').toUpperCase();
          if (!isbn && /^(?:97[89])?\d{9}[\dX]$/.test(compact)) isbn = v;
          else if (!issn && /^\d{7}[\dX]$/.test(compact)) issn = v;
        });
        if (!isbn && !issn && sns.length) {
          if (type === 'article') issn = sns[0]; else isbn = sns[0];
        }
        addField('isbn', isbn, true);
        addField('issn', issn, true);
        var doi = '', doRaw = risGet(rec, ['DO']);
        if (doRaw) {
          var bare = normalizeDoiToken(doRaw);
          if (DOI_RE.test(bare)) doi = bare;
          else {
            var recs = extractDoiRecords(doRaw);
            if (recs.length) doi = recs[0].doi;
            else fail('第 ' + (idx + 1) + ' 条 RIS 记录的 DO 字段不是有效 DOI：' + doRaw);
          }
        }
        var urls = risAll(rec, ['UR']);
        if (!doi) {
          for (var ui = 0; ui < urls.length; ui++) {
            var ur = extractDoiRecords(urls[ui]);
            if (ur.length) { doi = ur[0].doi; break; }
          }
        }
        addField('doi', doi, true);
        if (urls.length) addField('url', unbraceRaw(urls[0]), true);
        var abs = risAll(rec, ['AB']).join(' ');
        if (abs) addField('abstract', abs);
        var kws = risAll(rec, ['KW']);
        if (kws.length) addField('keywords', kws.join(', '));
        var lang = risGet(rec, ['LA']);
        if (lang) addField('language', lang);
        var notes = risAll(rec, ['N1']);
        if (notes.length) addField('note', notes.join(' / '));
        if (out.length) return '@' + type + '{' + key + ',\n' + out.join(',\n') + '\n}';
        return '@' + type + '{' + key + '\n}';
      }).join('\n\n');
    }
  });

  add('bib-ris-to-doi', 'office', 'RIS DOI 清单',
    '逐条读取 RIS 的 DO 字段，缺失时从 UR 字段的 doi.org 链接提取；按不区分大小写去重输出裸 DOI；DO 字段存在但无效时报中文错误，不联网查询',
    'TY  - JOUR\nTI  - Deep learning\nDO  - https://doi.org/10.1038/nature14539\nER  - \n\nTY  - CONF\nTI  - A conference paper\nUR  - https://doi.org/10.1000/xyz123\nER  - ', {
    '处理': s => {
      var records = parseRis(s), out = [], seen = Object.create(null);
      records.forEach(function (rec, idx) {
        var doRaw = risGet(rec, ['DO']), doi = '';
        if (doRaw) {
          var bare = normalizeDoiToken(doRaw);
          if (DOI_RE.test(bare)) doi = bare;
          else {
            var recs = extractDoiRecords(doRaw);
            if (recs.length) doi = recs[0].doi;
            else fail('第 ' + (idx + 1) + ' 条 RIS 记录的 DO 字段不是有效 DOI：' + doRaw);
          }
        }
        if (!doi) {
          var urls = risAll(rec, ['UR']);
          for (var i = 0; i < urls.length; i++) {
            var found = extractDoiRecords(urls[i]);
            if (found.length) { doi = found[0].doi; break; }
          }
        }
        if (doi) uniqPush(out, seen, doi, doi.toLowerCase());
      });
      if (!out.length) fail('未在 RIS 记录中找到有效 DOI（DO 字段或 doi.org 链接）');
      return out.join('\n');
    }
  });

  /* ======================= 六、引用核对与标识符工具 ======================= */

  function stripTexComments(src) {
    var lines = src.split('\n'), out = [];
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      for (var i = 0; i < line.length; i++) {
        if (line.charAt(i) === '%') {
          var bs = 0;
          for (var j = i - 1; j >= 0 && line.charAt(j) === '\\'; j--) bs++;
          if (bs % 2 === 0) { line = line.slice(0, i); break; }
        }
      }
      out.push(line);
    }
    return out.join('\n');
  }

  var CITE_RE = /\\(cite|citep|citet|citealp|citealt|citeauthor|citeyear|citeyearpar|parencite|textcite|autocite|footcite|smartcite|supercite)\*?(?:\s*\[[^\]]*\]){0,2}\s*\{([^}]*)\}/g;

  function extractCitations(source) {
    var text = stripTexComments(source);
    if (/\\nocite(?![A-Za-z])/.test(text)) fail('不支持 \\nocite，请先展开为具体引用键或移除');
    if (/\\verb(?![A-Za-z])/.test(text)) fail('不支持 \\verb，请先移除该命令后再处理');
    var out = [], m;
    CITE_RE.lastIndex = 0;
    while ((m = CITE_RE.exec(text))) {
      var inside = m[2], pieces = inside.split(',');
      for (var i = 0; i < pieces.length; i++) {
        var key = pieces[i].trim();
        if (!key) fail('引用命令 \\' + m[1] + '{' + inside + '} 中存在空引用键');
        if (/\s/.test(key)) fail('引用键不能含空白：' + key);
        if (key === '*') fail('不支持通配引用键 *');
        out.push({ key: key, cmd: m[1] });
      }
    }
    if (!out.length) fail('未找到引用命令（如 \\cite{key}、\\citep{key}、\\textcite{key}）');
    return out;
  }

  add('bib-cite-extract', 'office', 'LaTeX 引用键提取',
    '从 LaTeX 正文提取 \\cite、\\citep、\\citet、\\citealp、\\citealt、\\citeauthor、\\citeyear、\\parencite、\\textcite、\\autocite、\\footcite 等命令（支持星号、最多两个可选参数、逗号分隔多键）并按首次出现去重；忽略 % 注释，不支持 \\nocite 与 \\verb',
    '如文献\\cite{smith2020, adams2019}所述，另见\\citep[第2章][pp. 1--3]{brown2021}与\\textcite{smith2020}。\n% 注释中的\\cite{ignored2020}不统计', {
    '处理': s => {
      var src = requireText(s, 'LaTeX 正文'), cites = extractCitations(src), out = [], seen = Object.create(null);
      cites.forEach(function (c) { uniqPush(out, seen, c.key); });
      return out.join('\n');
    }
  });

  add('bib-cite-count', 'office', 'LaTeX 引用频次统计',
    '按支持的 LaTeX 引用命令统计每个引用键的出现次数（同一命令内重复写同一键按多次计），按次数降序、键名升序输出；忽略 % 注释，不支持 \\nocite 与 \\verb',
    '\\cite{smith2020, adams2019} 与 \\citep{smith2020, brown2021}，再由 \\textcite{smith2020} 讨论。', {
    '处理': s => {
      var src = requireText(s, 'LaTeX 正文'), cites = extractCitations(src), counts = Object.create(null);
      cites.forEach(function (c) { counts[c.key] = (counts[c.key] || 0) + 1; });
      var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : a > b ? 1 : 0); });
      var cmdCount = (stripTexComments(src).match(CITE_RE) || []).length;
      return ['引用命令 ' + cmdCount + ' 处；键出现 ' + cites.length + ' 次，涉及 ' + keys.length + ' 个不同键'].concat(keys.map(function (k) {
        return k + '：' + counts[k] + ' 次';
      })).join('\n');
    }
  });

  add('bib-cite-check', 'office', '正文引用与 BibTeX 核对',
    '在同一输入中粘贴 LaTeX 正文与 BibTeX 条目：自动识别 @类型{键,…} 为库、其余为正文，列出缺失引用（正文有库中无）和未被引用条目（库中有正文未引）；仅支持 \\cite、\\citep、\\citet、\\citealp、\\citealt、\\citeauthor、\\citeyear、\\parencite、\\textcite、\\autocite、\\footcite 等命令（星号、最多两个可选参数），不支持 \\nocite 与 \\verb，重复 BibTeX 键报中文错误',
    '正文：深度学习已广泛应用\\cite{smith2020, adams2019}，后续研究见\\citet[p. 3]{brown2021}。\n\n@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  journal = {Nature},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  publisher = {MIT Press},\n  year = {2019}\n}\n\n@misc{unused2022,\n  author = {Lee, Min},\n  title = {Unused Note},\n  year = {2022}\n}', {
    '处理': s => {
      var parsed = scanBib(s, true);
      ensureUniqueBibKeys(parsed);
      var cites = extractCitations(parsed.prose), cited = [], seen = Object.create(null);
      cites.forEach(function (c) { uniqPush(cited, seen, c.key); });
      var libSeen = Object.create(null);
      parsed.entries.forEach(function (e) { libSeen[e.key] = true; });
      var missing = cited.filter(function (k) { return !libSeen[k]; });
      var unused = parsed.entries.filter(function (e) { return !seen[e.key]; }).map(function (e) { return e.key; });
      if (!missing.length && !unused.length) {
        return '核对通过：正文引用 ' + cited.length + ' 个键均在库中，库中 ' + parsed.entries.length + ' 条均被引用。';
      }
      var out = ['核对结果：发现 ' + missing.length + ' 个缺失引用、' + unused.length + ' 条未被引用', '库中条目：' + parsed.entries.length + '；正文引用键：' + cited.length];
      out.push('缺失引用（正文有、BibTeX 无）：' + (missing.length ? '' : '无'));
      missing.forEach(function (k) { out.push('  - ' + k); });
      out.push('未被引用（BibTeX 有、正文未引用）：' + (unused.length ? '' : '无'));
      unused.forEach(function (k) { out.push('  - ' + k); });
      return out.join('\n');
    }
  });

  add('bib-cite-order', 'office', 'BibTeX 按引用顺序重排',
    '在同一输入中粘贴 LaTeX 正文与 BibTeX 条目，按正文首次引用顺序输出 BibTeX 条目，未被引用的条目按原顺序附在末尾并在开头用 % 注释说明；正文引用库中不存在的键报中文错误，不支持 \\nocite，不重编号正文',
    '正文引用顺序：先\\cite{brown2021}，后\\citet{smith2020}。\n\n@article{smith2020,\n  author = {Smith, John},\n  title = {Deep Learning},\n  year = {2020}\n}\n\n@book{adams2019,\n  author = {Adams, Jane},\n  title = {Optimization},\n  year = {2019}\n}\n\n@misc{brown2021,\n  author = {Brown, Tom},\n  title = {Language Models},\n  year = {2021}\n}', {
    '处理': s => {
      var parsed = scanBib(s, true);
      ensureUniqueBibKeys(parsed);
      var cites = extractCitations(parsed.prose), order = [], seen = Object.create(null), byKey = Object.create(null);
      parsed.entries.forEach(function (e) { byKey[e.key] = e; });
      cites.forEach(function (c) { if (!seen[c.key]) { seen[c.key] = true; order.push(c.key); } });
      var missing = order.filter(function (k) { return !byKey[k]; });
      if (missing.length) fail('正文引用了库中不存在的键：' + missing.join('、'));
      var uncited = parsed.entries.filter(function (e) { return !seen[e.key]; });
      var ordered = order.map(function (k) { return byKey[k]; }).concat(uncited);
      var header = uncited.length
        ? '% 按正文首次引用顺序排列（共 ' + ordered.length + ' 条；未被引用 ' + uncited.length + ' 条：' + uncited.map(function (e) { return e.key; }).join('、') + '）'
        : '% 按正文首次引用顺序排列（共 ' + ordered.length + ' 条，均被引用）';
      return [header].concat(ordered.map(function (e) { return e.raw; })).join('\n\n');
    }
  });

  function takeIsbnToken(capture) {
    var canon = '', rawLen = 0, target = /^97[89]/.test(capture.replace(/[-\s]/g, '')) ? 13 : 10;
    for (var i = 0; i < capture.length; i++) {
      var c = capture.charAt(i);
      if (/[0-9Xx]/.test(c)) {
        canon += c.toUpperCase();
        rawLen = i + 1;
        if (canon.length === target) break;
      }
    }
    return { canon: canon, rawLen: rawLen };
  }

  function isbnStatus(canon) {
    if (canon.length === 10) {
      if (!/^\d{9}[\dX]$/.test(canon)) return { ok: false, type: 'ISBN-10', msg: '格式应为 9 位数字加 1 位数字或 X' };
      var sum10 = 0;
      for (var i = 0; i < 9; i++) sum10 += +canon.charAt(i) * (10 - i);
      sum10 += canon.charAt(9) === 'X' ? 10 : +canon.charAt(9);
      if (sum10 % 11 !== 0) {
        var s10 = 0;
        for (var a = 0; a < 9; a++) s10 += +canon.charAt(a) * (10 - a);
        var ck = (11 - (s10 % 11)) % 11;
        return { ok: false, type: 'ISBN-10', msg: '校验位错误，应为 ' + (ck === 10 ? 'X' : ck) };
      }
      return { ok: true, type: 'ISBN-10' };
    }
    if (canon.length === 13) {
      if (!/^\d{13}$/.test(canon)) return { ok: false, type: 'ISBN-13', msg: '只能包含数字' };
      if (!/^97[89]/.test(canon)) return { ok: false, type: 'ISBN-13', msg: '须以 978 或 979 开头' };
      var sum13 = 0;
      for (var b = 0; b < 13; b++) sum13 += +canon.charAt(b) * (b % 2 === 0 ? 1 : 3);
      if (sum13 % 10 !== 0) {
        var s13 = 0;
        for (var d = 0; d < 12; d++) s13 += +canon.charAt(d) * (d % 2 === 0 ? 1 : 3);
        return { ok: false, type: 'ISBN-13', msg: '校验位错误，应为 ' + ((10 - (s13 % 10)) % 10) };
      }
      return { ok: true, type: 'ISBN-13' };
    }
    return { ok: false, type: 'ISBN', msg: '长度应为 10 或 13 位，实际 ' + canon.length + ' 位' };
  }

  add('bib-isbn-extract', 'office', 'ISBN 提取与校验',
    '识别带 ISBN/ISBN-10/ISBN-13 前缀的号码、带连字符或空格的标准 10/13 位号码，以及 978/979 开头的裸 13 位数字；校验校验位并去重输出无连字符大写形式；不识别无前缀的裸 10 位数字，不联网查询',
    'ISBN 978-0-306-40615-7；另一版本 0-306-40615-2。\n错误示例：ISBN 978-0-306-40615-8。', {
    '处理': s => {
      var src = requireText(s, '文本'), rawFound = [], covered = [];
      function pushCandidate(canon, raw, pos) {
        canon = canon.replace(/[-\s]/g, '').toUpperCase();
        if (canon) rawFound.push({ canon: canon, raw: raw, pos: pos });
      }
      function isCovered(a, b) {
        for (var i = 0; i < covered.length; i++) if (a < covered[i].b && b > covered[i].a) return true;
        return false;
      }
      var preRe = /ISBN(?:-1[03])?\s*[:：]?\s*([0-9Xx][0-9Xx\s-]{8,24}[0-9Xx])/gi, m;
      while ((m = preRe.exec(src))) {
        var capStart = m.index + m[0].length - m[1].length;
        var taken = takeIsbnToken(m[1]);
        if (taken.canon.length === 0) continue;
        var end = capStart + Math.max(taken.rawLen, 1);
        pushCandidate(taken.canon, src.slice(m.index, end).trim(), m.index);
        covered.push({ a: m.index, b: end });
        preRe.lastIndex = Math.max(end, m.index + 1);
      }
      var sepRe = /(^|[^0-9A-Za-z-])((?:97[89][-\s])?\d{1,7}[-\s]\d{1,7}[-\s]\d{1,7}[-\s][0-9Xx])(?![0-9A-Za-z])/g;
      while ((m = sepRe.exec(src))) {
        var st = m.index + m[1].length, en = st + m[2].length;
        if (isCovered(st, en)) continue;
        pushCandidate(m[2], m[2], st);
        covered.push({ a: st, b: en });
      }
      var c13Re = /(^|[^0-9A-Za-z])(97[89]\d{10})(?![0-9A-Za-z])/g;
      while ((m = c13Re.exec(src))) {
        var st13 = m.index + m[1].length, en13 = st13 + m[2].length;
        if (isCovered(st13, en13)) continue;
        pushCandidate(m[2], m[2], st13);
        covered.push({ a: st13, b: en13 });
      }
      if (!rawFound.length) fail('未找到 ISBN 号码（支持 ISBN 前缀、带连字符/空格的 10/13 位号码或 978/979 开头的 13 位数字）');
      rawFound.sort(function (a, b) { return a.pos - b.pos; });
      var found = [], seen = Object.create(null);
      rawFound.forEach(function (x) { if (!seen[x.canon]) { seen[x.canon] = true; found.push(x); } });
      var ok = 0, bad = 0;
      var lines = found.map(function (x) {
        var st = isbnStatus(x.canon);
        if (st.ok) { ok++; return x.canon + '：有效（' + st.type + '）'; }
        bad++;
        return x.canon + '：无效（' + st.type + '，' + st.msg + '）';
      });
      return ['共识别 ' + found.length + ' 个不同 ISBN：有效 ' + ok + ' 个，无效 ' + bad + ' 个'].concat(lines).join('\n');
    }
  });

  function parseArxivId(token) {
    var t = String(token || '').trim().replace(/^arxiv:\s*/i, '').replace(/\.pdf$/i, '').replace(/[?#].*$/, '').replace(/[.,;:)\]]+$/, '');
    var m = /^(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})(?:v\d+)?$/.exec(t);
    if (m) return m[1];
    m = /^([a-z-]+(?:\.[A-Za-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v\d+)?$/i.exec(t);
    if (m) return m[1];
    return '';
  }

  add('bib-arxiv-normalize', 'office', 'arXiv 编号规范化',
    '从文本中识别 arXiv:编号、arxiv.org/abs 或 /pdf 链接及裸编号；支持新式 YYMM.NNNNN/NNNN（月份 01–12）与旧式 archive/YYMMNNN，去除版本号 vN，去重并按出现顺序输出 https://arxiv.org/abs/ 链接；不联网核验存在性',
    '参见 arXiv:2001.12345v2、https://arxiv.org/abs/hep-th/9901001 与 1501.00001。', {
    '处理': s => {
      var src = requireText(s, '文本'), hits = [], m;
      var urlRe = /(?:https?:\/\/)?(?:www\.)?arxiv\.org\/(?:abs|pdf)\/([A-Za-z0-9][A-Za-z0-9._\/-]*)/gi;
      while ((m = urlRe.exec(src))) {
        var id = parseArxivId(m[1]);
        if (id) hits.push({ id: id, index: m.index });
      }
      var preRe = /arxiv\s*:\s*([A-Za-z0-9._\/-]+)/gi;
      while ((m = preRe.exec(src))) {
        var id2 = parseArxivId(m[1]);
        if (id2) hits.push({ id: id2, index: m.index });
      }
      var newRe = /(^|[^0-9A-Za-z.\/-])((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})(?:v\d+)?)(?![0-9A-Za-z]|\.[0-9])/g;
      while ((m = newRe.exec(src))) {
        var id3 = parseArxivId(m[2]);
        if (id3) hits.push({ id: id3, index: m.index + m[1].length });
      }
      var oldRe = /(^|[^A-Za-z0-9.\/-])([a-z-]+(?:\.[A-Za-z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3}(?:v\d+)?)(?![0-9A-Za-z])/gi;
      while ((m = oldRe.exec(src))) {
        var id4 = parseArxivId(m[2]);
        if (id4) hits.push({ id: id4, index: m.index + m[1].length });
      }
      hits.sort(function (a, b) { return a.index - b.index; });
      var out = [], seen = Object.create(null);
      hits.forEach(function (h) { uniqPush(out, seen, 'https://arxiv.org/abs/' + h.id, h.id.toLowerCase()); });
      if (!out.length) fail('未识别到有效 arXiv 编号（如 2001.12345、hep-th/9901001 或 arxiv.org/abs/… 链接）');
      return out.join('\n');
    }
  });
})();
