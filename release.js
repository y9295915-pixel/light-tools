/* release.js — 语义化版本、变更日志、Git 提交清单与发布说明整理（35 项，cat=dev，id=release-*）
 * 依赖 extras.js 提供的全局 add(id, 分类, 名称, 说明, 示例, 动作表)。
 * 仅处理粘贴文本，全部离线计算；输入格式不符时抛出中文错误。
 */
(function () {
  'use strict';

  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数');

  var MAX_LEN = 200000;
  function fail(msg) { throw new Error(msg); }

  function rawText(s) {
    if (typeof s !== 'string') fail('输入必须是粘贴的文本');
    var t = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!t.trim()) fail('输入不能为空，请粘贴文本');
    if (t.length > MAX_LEN) fail('输入过长，请限制在 200000 个字符以内');
    return t;
  }

  function nonBlankLines(s, maxLines, what) {
    var raw = rawText(s).replace(/\n+$/, '').split('\n');
    if (raw.length > maxLines) fail(what + '不能超过 ' + maxLines + ' 行');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var v = raw[i].trim();
      if (v) out.push({ no: i + 1, text: v });
    }
    if (!out.length) fail('没有找到有效的' + what);
    return out;
  }

  function fmt(x, d) {
    if (!Number.isFinite(x)) fail('统计结果超出可计算范围');
    var v = x.toFixed(d == null ? 1 : d);
    return /^-0(?:\.0+)?$/.test(v) ? v.slice(1) : v;
  }

  /* ---------- 语义化版本 2.0.0 ---------- */

  var SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

  function stripV(s) {
    return s.replace(/^[vV](?=\d)/, '');
  }

  function parseSemver(input, label, allowShort) {
    var s = String(input == null ? '' : input).trim();
    if (allowShort) s = stripV(s);
    if (!s) fail(label + '不能为空');
    if (/^[vV]/.test(s)) fail(label + '不能带 v 前缀');
    if (allowShort) {
      if (/^\d+$/.test(s)) s += '.0.0';
      else if (/^\d+\.\d+$/.test(s)) s += '.0';
    }
    var m = SEMVER_RE.exec(s);
    if (!m) {
      if (/^\d+(?:\.\d+)?(?:[-+]|$)/.test(s)) {
        fail(label + '必须包含主版本、次版本、修订号三段');
      }
      if (/(?:^|\.)(?:0\d+)(?=\.|$|-|\+)/.test(s)) {
        fail(label + '的数字段不允许前导零');
      }
      fail(label + '格式不正确，应为 主版本.次版本.修订号[-预发布][+构建元数据]');
    }
    if (m[4]) {
      var ids = m[4].split('.');
      for (var i = 0; i < ids.length; i++) {
        if (/^\d+$/.test(ids[i]) && ids[i].length > 1 && ids[i].charAt(0) === '0') {
          fail(label + '的预发布数字标识符不允许前导零');
        }
      }
    }
    return {
      major: BigInt(m[1]), minor: BigInt(m[2]), patch: BigInt(m[3]),
      pre: m[4] || '', build: m[5] || '',
      core: m[1] + '.' + m[2] + '.' + m[3],
      text: s
    };
  }

  function cmpSemver(a, b) {
    var keys = ['major', 'minor', 'patch'];
    for (var i = 0; i < 3; i++) {
      if (a[keys[i]] !== b[keys[i]]) return a[keys[i]] < b[keys[i]] ? -1 : 1;
    }
    if (!a.pre && !b.pre) return 0;
    if (!a.pre) return 1;
    if (!b.pre) return -1;
    var x = a.pre.split('.'), y = b.pre.split('.');
    var n = Math.min(x.length, y.length);
    for (var j = 0; j < n; j++) {
      if (x[j] === y[j]) continue;
      var xn = /^\d+$/.test(x[j]), yn = /^\d+$/.test(y[j]);
      if (xn && yn) return BigInt(x[j]) < BigInt(y[j]) ? -1 : 1;
      if (xn) return -1;
      if (yn) return 1;
      return x[j] < y[j] ? -1 : 1;
    }
    return x.length === y.length ? 0 : (x.length < y.length ? -1 : 1);
  }

  function isDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  function dateDays(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000;
  }

  /* ---------- Keep a Changelog 解析 ---------- */

  var SECTIONS = {
    'Added': '新增', '新增': '新增', '新功能': '新增',
    'Changed': '变更', '变更': '变更', '修改': '变更',
    'Deprecated': '废弃', '废弃': '废弃',
    'Removed': '移除', '移除': '移除', '删除': '移除',
    'Fixed': '修复', '修复': '修复',
    'Security': '安全', '安全': '安全',
    'Performance': '优化', '优化': '优化', '性能': '优化',
    'Other': '其他', '其他': '其他'
  };
  var SECTION_ORDER = ['新增', '变更', '废弃', '移除', '修复', '安全', '优化', '其他'];
  var HEAD_RE = /^##\s+\[([^\]]+)\](?:\s*-\s*(\S+))?\s*$/;
  var SUB_RE = /^###\s+(.+?)\s*$/;
  var ITEM_RE = /^[-*]\s+(.+?)\s*$/;
  var REF_RE = /^\[([^\]]+)\]:\s*(\S+)\s*$/;
  var TITLE_RE = /^#\s+(?:Changelog|更新日志|变更日志)\s*$/i;

  function sectionName(name, no) {
    var canon = SECTIONS[name];
    if (!canon) {
      fail('第 ' + no + ' 行分类「' + name + '」不受支持，仅允许：新增、变更、废弃、移除、修复、安全、优化、其他（或对应英文名）');
    }
    return canon;
  }

  function parseChangelog(input) {
    var raw = rawText(input).replace(/\n+$/, '').split('\n');
    if (raw.length > 2000) fail('变更日志不能超过 2000 行');
    var releases = [], cur = null, sec = null;
    for (var i = 0; i < raw.length; i++) {
      var line = raw[i], no = i + 1, trimmed = line.trim();
      if (!trimmed) continue;
      if (no === 1 && TITLE_RE.test(trimmed)) continue;
      var h = HEAD_RE.exec(trimmed);
      if (h) {
        var ver = h[1], date = h[2] || '';
        if (ver !== 'Unreleased' && ver !== '未发布') {
          parseSemver(stripV(ver), '第 ' + no + ' 行版本号', false);
          if (!isDate(date)) fail('第 ' + no + ' 行发布日期格式不正确，应为 YYYY-MM-DD');
        }
        cur = { version: stripV(ver), date: date, line: no, sections: [] };
        releases.push(cur);
        sec = null;
        continue;
      }
      var sh = SUB_RE.exec(trimmed);
      if (sh) {
        if (!cur) fail('第 ' + no + ' 行分类标题前缺少版本标题「## [版本] - YYYY-MM-DD」');
        sec = { name: sectionName(sh[1], no), line: no, items: [] };
        cur.sections.push(sec);
        continue;
      }
      var it = ITEM_RE.exec(trimmed);
      if (it) {
        if (!cur) fail('第 ' + no + ' 行条目前缺少版本标题');
        if (!sec) fail('第 ' + no + ' 行条目前缺少分类标题「### 分类」');
        sec.items.push(it[1]);
        continue;
      }
      fail('第 ' + no + ' 行格式不正确：仅允许「## [版本] - YYYY-MM-DD」「### 分类」与「- 条目」');
    }
    if (!releases.length) fail('未找到版本标题，请使用「## [主.次.修] - YYYY-MM-DD」格式');
    if (!releases.some(function (r) { return r.sections.some(function (s) { return s.items.length; }); })) {
      fail('变更日志中没有有效条目');
    }
    return releases;
  }

  function flatItems(releases) {
    var out = [];
    releases.forEach(function (r) {
      r.sections.forEach(function (s) {
        s.items.forEach(function (x) { out.push(x); });
      });
    });
    return out;
  }

  var SAMPLE_CHANGELOG = [
    '# Changelog',
    '',
    '## [1.2.0] - 2026-03-15',
    '',
    '### 新增',
    '- 支持语义化版本范围比较',
    '- 新增变更日志分类统计',
    '',
    '### 修复',
    '- 修复空输入时的报错提示',
    '',
    '## [1.1.0] - 2026-01-20',
    '',
    '### 修复',
    '- 修复日期解析边界'
  ].join('\n');

  /* ---------- Conventional Commit 解析 ---------- */

  var TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'];
  var CONV_RE = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\(([A-Za-z0-9_./-]+)\))?(!)?:\s+(.+)$/;
  var BRK_SEP = ' | BREAKING CHANGE: ';

  function parseConv(line, no) {
    var text = line.trim(), note = '';
    var p = text.indexOf(BRK_SEP);
    if (p !== -1) {
      note = text.slice(p + BRK_SEP.length).trim();
      if (!note) fail('第 ' + no + ' 行 BREAKING CHANGE 说明不能为空');
      text = text.slice(0, p).trim();
    }
    if (/^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([A-Za-z0-9_./-]+\))?!?:\s*$/.test(text)) {
      fail('第 ' + no + ' 行提交说明不能为空');
    }
    var m = CONV_RE.exec(text);
    if (!m) {
      fail('第 ' + no + ' 行不是有效的 Conventional Commit，应为「类型(可选范围)(可选!): 说明」，类型限 ' + TYPES.join('/'));
    }
    var subject = m[4].trim();
    if (!subject) fail('第 ' + no + ' 行提交说明不能为空');
    return { type: m[1], scope: m[2] || '', breaking: !!m[3] || !!note, subject: subject, note: note };
  }

  var SAMPLE_COMMITS = [
    'feat(version): 支持范围比较',
    'fix(parser): 修复前导零误判',
    'feat(api)!: 移除旧版接口 | BREAKING CHANGE: 请改用 v2 接口'
  ].join('\n');

  var ONELINE_RE = /^([0-9a-f]{7,40})\s+(.+)$/i;
  var DECORATED_RE = /^([0-9a-f]{7,40})\s+(?:\(([^)]+)\)\s+)?(.+)$/i;

  /* ==================== 一、语义化版本（10 项） ==================== */

  /* 1 */
  add('release-semver-validate', 'dev', '语义化版本格式校验',
    '逐行校验版本号，格式「主.次.修[-预发布][+构建]」，不允许前导零与 v 前缀；每行一个，最多 500 行；输出合法性与原因',
    '1.2.3\n2.0.0-rc.1+build.9\n0.1.0', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '版本号');
        var ok = 0, pre = 0;
        var out = [];
        ls.forEach(function (item) {
          try {
            var v = parseSemver(item.text, '第 ' + item.no + ' 行版本号', false);
            ok++;
            if (v.pre) pre++;
            out.push('第 ' + item.no + ' 行：' + item.text + ' → 合法（' + (v.pre ? '预发布版' : '正式版') + '）');
          } catch (e) {
            fail('第 ' + item.no + ' 行「' + item.text + '」校验失败：' + e.message);
          }
        });
        return '全部 ' + ok + ' 个版本号格式正确（正式版 ' + (ok - pre) + ' 个，预发布版 ' + pre + ' 个）\n' + out.join('\n');
      }
    });

  /* 2 */
  add('release-semver-normalize', 'dev', '版本号规范化补全',
    '每行一个版本，可带 v/V 前缀并省略次版本或修订号，如 v1.2 或 2；按 SemVer 2.0.0 补零并保留预发布与构建元数据；最多 500 行',
    'v1.2\n2\n1.3.4-beta.1+build.7\nV0.5', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '版本号');
        var out = ls.map(function (item) {
          var v = parseSemver(item.text, '第 ' + item.no + ' 行版本号', true);
          return item.text + ' → ' + v.text;
        });
        return '共规范化 ' + out.length + ' 个版本：\n' + out.join('\n');
      }
    });

  /* 3 */
  add('release-semver-parse', 'dev', '版本号结构拆解',
    '仅输入 1 行严格 SemVer 版本，格式「主.次.修[-预发布][+构建]」，不含 v 前缀与前导零；拆解各字段并判定正式版或预发布版',
    '2.3.4-beta.2+20261226', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 3, '版本号');
        if (ls.length !== 1) fail('请只输入 1 个版本号，当前为 ' + ls.length + ' 个');
        var v = parseSemver(ls[0].text, '版本号', false);
        return [
          '原始版本：' + v.text,
          '主版本：' + v.major,
          '次版本：' + v.minor,
          '修订号：' + v.patch,
          '预发布：' + (v.pre || '（无）'),
          '构建元数据：' + (v.build || '（无）'),
          '版本类型：' + (v.pre ? '预发布版' : '正式版')
        ].join('\n');
      }
    });

  /* 4 */
  add('release-semver-compare', 'dev', '两个版本优先级比较',
    '输入两行版本号，或单行「版本A | 版本B」；可带 v 前缀；按 SemVer 2.0.0 比较，构建元数据不参与优先级',
    '1.2.3-rc.1 | 1.2.3', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 3, '版本号');
        var pair;
        if (ls.length === 1) {
          pair = ls[0].text.split('|').map(function (x) { return x.trim(); });
          if (pair.length !== 2 || !pair[0] || !pair[1]) fail('请用 | 分隔两个版本号，且两侧均不能为空');
        } else if (ls.length === 2) {
          pair = [ls[0].text, ls[1].text];
        } else {
          fail('只能输入两个版本号');
        }
        var a = parseSemver(pair[0], '左侧版本号', true);
        var b = parseSemver(pair[1], '右侧版本号', true);
        var c = cmpSemver(a, b);
        var sign = c > 0 ? '>' : (c < 0 ? '<' : '=');
        var why = c === 0 ? '两者优先级相同（构建元数据不影响优先级）'
          : (a.pre !== b.pre ? '预发布版优先级低于同版本号的正式版'
            : (c > 0 ? '左侧版本号更高' : '右侧版本号更高'));
        return a.text + ' ' + sign + ' ' + b.text + '\n说明：' + why;
      }
    });

  /* 5 */
  add('release-semver-sort', 'dev', '版本列表升序排序',
    '每行一个 SemVer 版本（可带 v 前缀），按主/次/修与预发布优先级升序排列，同优先级去重计数；最多 1000 行',
    '1.2.3\n1.2.3-rc.1\n2.0.0\n1.2.3+build.2', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '版本号');
        var items = ls.map(function (item) {
          return { raw: item.text, v: parseSemver(item.text, '第 ' + item.no + ' 行版本号', true) };
        });
        items.sort(function (x, y) {
          var c = cmpSemver(x.v, y.v);
          return c !== 0 ? c : (x.raw < y.raw ? -1 : (x.raw > y.raw ? 1 : 0));
        });
        var dup = 0;
        for (var i = 1; i < items.length; i++) {
          if (cmpSemver(items[i].v, items[i - 1].v) === 0) dup++;
        }
        return '共 ' + items.length + ' 个版本（同优先级 ' + dup + ' 个），升序如下：\n' +
          items.map(function (x) { return x.raw; }).join('\n');
      }
    });

  /* 6 */
  add('release-semver-max', 'dev', '最高版本与出现次数提取',
    '每行一个 SemVer 版本（可带 v 前缀），找出优先级最高的版本及其出现次数、首次行号；构建元数据不影响比较；最多 1000 行',
    '1.4.0\n2.0.0-rc.1\n2.0.0\n1.9.9', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '版本号');
        var best = null, count = 0, firstLine = 0;
        ls.forEach(function (item) {
          var v = parseSemver(item.text, '第 ' + item.no + ' 行版本号', true);
          if (!best || cmpSemver(v, best) > 0) {
            best = v; count = 1; firstLine = item.no;
          } else if (cmpSemver(v, best) === 0) {
            count++;
          }
        });
        return '最高版本：' + best.text + '\n同优先级出现次数：' + count + '\n首次出现：第 ' + firstLine + ' 行\n参与比较：' + ls.length + ' 个版本';
      }
    });

  /* 7 */
  add('release-semver-bump', 'dev', '版本号升级推导',
    '单行「版本号 升级类型」，以空格或逗号分隔；类型限 major/minor/patch/pre/release；pre 要求已含「-标签.数字」并递增末尾数字，release 去除预发布；最多 2 行',
    '1.2.3-alpha.1 pre', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 2, '内容');
        if (ls.length !== 1) fail('请在一行内输入版本号与升级类型');
        var parts = ls[0].text.split(/[\s,，]+/);
        if (parts.length !== 2) fail('格式应为「版本号 升级类型」，例如 1.2.3 minor');
        var v = parseSemver(parts[0], '版本号', true);
        var kind = parts[1].toLowerCase();
        var next = '';
        if (kind === 'major') next = (v.major + 1n) + '.0.0';
        else if (kind === 'minor') next = v.major + '.' + (v.minor + 1n) + '.0';
        else if (kind === 'patch') next = v.core.split('.').slice(0, 2).concat(String(v.patch + 1n)).join('.');
        else if (kind === 'release') {
          if (!v.pre) fail('当前版本不是预发布版，无需转为正式版');
          next = v.core;
        } else if (kind === 'pre') {
          if (!v.pre) fail('当前版本没有预发布标识，无法递增预发布号，请先使用如 1.2.3-alpha.0 的格式');
          var ids = v.pre.split('.');
          var last = ids[ids.length - 1];
          if (/^\d+$/.test(last)) ids[ids.length - 1] = String(BigInt(last) + 1n);
          else ids.push('0');
          next = v.core + '-' + ids.join('.');
        } else {
          fail('升级类型「' + parts[1] + '」不受支持，仅允许 major、minor、patch、pre、release');
        }
        return '原版本：' + v.text + '\n升级类型：' + kind + '\n新版本：' + next;
      }
    });

  /* 8 */
  add('release-semver-range', 'dev', '版本范围命中判定',
    '单行「范围表达式 | 版本号」，版本可带 v 前缀；范围仅支持单个 *、^、~、=、>、>=、<、<= 比较符，输出是否命中及展开区间；最多 2 行',
    '^1.2.0 | 1.9.4', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 2, '内容');
        if (ls.length !== 1) fail('请在一行内输入范围表达式与版本号');
        var parts = ls[0].text.split('|').map(function (x) { return x.trim(); });
        if (parts.length !== 2 || !parts[0] || !parts[1]) fail('格式应为「范围表达式 | 版本号」');
        var v = parseSemver(parts[1], '待判定版本号', true);
        var expr = parts[0], lo = null, hi = null, desc = '';
        if (expr === '*' || expr === 'x' || expr === 'X') {
          desc = '任意版本';
        } else {
          var m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(expr);
          if (!m) fail('范围表达式格式不正确');
          var op = m[1] || '=';
          var base = parseSemver(m[2], '范围基准版本', true);
          if (op === '^') {
            lo = base;
            if (base.major > 0) hi = (base.major + 1n) + '.0.0';
            else if (base.minor > 0) hi = '0.' + (base.minor + 1n) + '.0';
            else hi = '0.0.' + (base.patch + 1n);
            desc = '>=' + lo.text + ' 且 <' + hi;
          } else if (op === '~') {
            lo = base;
            hi = base.major + '.' + (base.minor + 1n) + '.0';
            desc = '>=' + lo.text + ' 且 <' + hi;
          } else {
            var c = cmpSemver(v, base);
            var hit = op === '=' ? c === 0 : (op === '>' ? c > 0 : (op === '>=' ? c >= 0 : (op === '<' ? c < 0 : c <= 0)));
            return '范围：' + expr + '\n版本：' + v.text + '\n判定：' + (hit ? '命中' : '未命中') + '\n说明：与基准版本 ' + base.text + ' 比较为 ' + (c > 0 ? '高于' : (c < 0 ? '低于' : '等于'));
          }
        }
        var ok = true;
        if (lo && cmpSemver(v, lo) < 0) ok = false;
        if (hi && cmpSemver(v, parseSemver(hi, '范围上界', false)) >= 0) ok = false;
        return '范围：' + expr + '\n版本：' + v.text + '\n判定：' + (ok ? '命中' : '未命中') + '\n展开区间：' + desc;
      }
    });

  /* 9 */
  add('release-semver-gap', 'dev', '相邻版本跨度判定',
    '每行一个按发布顺序排列的 SemVer 版本（可带 v 前缀），逐对判定主版本、次版本、修订号、预发布推进、回退或相同；最多 500 行',
    '1.0.0\n1.1.0\n1.1.1\n2.0.0', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '版本号');
        if (ls.length < 2) fail('至少需要 2 个版本号才能判定相邻跨度');
        var vs = ls.map(function (item) {
          return { no: item.no, v: parseSemver(item.text, '第 ' + item.no + ' 行版本号', true) };
        });
        var out = [];
        for (var i = 1; i < vs.length; i++) {
          var a = vs[i - 1].v, b = vs[i].v, c = cmpSemver(b, a), kind;
          if (c === 0) kind = '版本相同';
          else if (c < 0) kind = '版本回退';
          else if (b.major !== a.major) kind = '主版本升级（不兼容风险）';
          else if (b.minor !== a.minor) kind = '次版本升级';
          else if (b.patch !== a.patch) kind = '修订号升级';
          else kind = '预发布推进';
          out.push('第 ' + vs[i - 1].no + '→' + vs[i].no + ' 行：' + a.text + ' → ' + b.text + '（' + kind + '）');
        }
        return '共 ' + out.length + ' 组相邻跨度：\n' + out.join('\n');
      }
    });

  /* 10 */
  add('release-semver-compat', 'dev', '主版本兼容分组',
    '每行一个 SemVer 版本（可带 v 前缀），按主版本分组；0.x 按 SemVer 规则改按主次版本分组；最多 1000 行',
    '1.0.0\n1.5.2\n2.0.0-rc.1\n0.4.1\n0.5.0', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '版本号');
        var groups = new Map();
        ls.forEach(function (item) {
          var v = parseSemver(item.text, '第 ' + item.no + ' 行版本号', true);
          var key = v.major === 0n ? '0.' + v.minor + '.x' : v.major + '.x';
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(v.text);
        });
        var keys = Array.from(groups.keys()).sort(function (a, b) {
          var pa = a.split('.'), pb = b.split('.');
          for (var i = 0; i < 3; i++) {
            var xa = pa[i] === 'x' ? -1 : +pa[i], xb = pb[i] === 'x' ? -1 : +pb[i];
            if (xa !== xb) return xa - xb;
          }
          return 0;
        });
        return '按兼容区间分为 ' + keys.length + ' 组（0.x 视为不稳定 API）：\n' +
          keys.map(function (k) {
            return k + '：' + groups.get(k).length + ' 个 → ' + groups.get(k).join('、');
          }).join('\n');
      }
    });

  /* ==================== 二、变更日志（7 项） ==================== */

  /* 11 */
  add('release-changelog-validate', 'dev', '变更日志格式校验',
    '格式：# Changelog 标题，## [主.次.修] - YYYY-MM-DD 版本标题，### 分类（新增/变更/废弃/移除/修复/安全/优化/其他），- 条目；最多 2000 行；校验日期、层级与重复版本',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var releases = parseChangelog(s);
        var seen = new Map();
        var items = 0;
        releases.forEach(function (r) {
          if (seen.has(r.version)) {
            fail('版本 [' + r.version + '] 重复出现（第 ' + seen.get(r.version) + ' 行与第 ' + r.line + ' 行）');
          }
          seen.set(r.version, r.line);
          items += flatItems([r]).length;
        });
        return '变更日志格式正确：' + releases.length + ' 个版本、' + items + ' 条变更，无重复版本与非法日期';
      }
    });

  /* 12 */
  add('release-changelog-sections', 'dev', '变更日志分类条目统计',
    '格式：## [版本] - YYYY-MM-DD、### 分类（新增/变更/废弃/移除/修复/安全/优化/其他）与 - 条目；最多 2000 行；逐版本统计各分类条数及总计',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var releases = parseChangelog(s);
        var total = 0;
        var out = releases.map(function (r) {
          var counts = new Map(), sum = 0;
          r.sections.forEach(function (sec) {
            counts.set(sec.name, (counts.get(sec.name) || 0) + sec.items.length);
            sum += sec.items.length;
          });
          total += sum;
          var detail = SECTION_ORDER.filter(function (k) { return counts.has(k); })
            .map(function (k) { return k + ' ' + counts.get(k); }).join('、');
          return r.version + (r.date ? '（' + r.date + '）' : '') + '：' + detail + '；合计 ' + sum + ' 条';
        });
        return out.join('\n') + '\n总计：' + total + ' 条变更，' + releases.length + ' 个版本';
      }
    });

  /* 13 */
  add('release-changelog-extract', 'dev', '指定版本变更条目提取',
    '首行为目标版本号（如 1.2.0），其后为 Keep a Changelog 文本「## [版本] - YYYY-MM-DD」「### 分类」「- 条目」；提取该版本全部分类条目',
    '1.2.0\n' + SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '内容');
        var target = parseSemver(stripV(ls[0].text), '首行目标版本号', false).text;
        var lines = rawText(s).split('\n');
        lines.splice(0, ls[0].no);
        var rest = lines.join('\n');
        if (!rest.trim()) fail('目标版本号之后缺少变更日志内容');
        var releases = parseChangelog(rest);
        var hit = null;
        releases.forEach(function (r) { if (r.version === target) hit = r; });
        if (!hit) fail('变更日志中未找到版本 [' + target + ']');
        var out = ['## [' + target + ']' + (hit.date ? ' - ' + hit.date : '')];
        hit.sections.forEach(function (sec) {
          out.push('### ' + sec.name);
          sec.items.forEach(function (it) { out.push('- ' + it); });
        });
        return out.join('\n');
      }
    });

  /* 14 */
  add('release-changelog-from-commits', 'dev', '提交清单转变更日志',
    '每行一条 Conventional Commit「类型(范围)(!): 说明」，可追加「 | BREAKING CHANGE: 说明」；按类型映射为 Keep a Changelog 分类并输出「## [未发布]」草稿；最多 500 行',
    SAMPLE_COMMITS, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '提交记录');
        var map = new Map();
        var breaking = [];
        var TYPE_MAP = {
          feat: '新增', fix: '修复', perf: '优化', refactor: '变更',
          docs: '变更', revert: '移除', style: '其他', test: '其他',
          build: '其他', ci: '其他', chore: '其他'
        };
        ls.forEach(function (item) {
          var c = parseConv(item.text, item.no);
          var text = c.subject + (c.scope ? '（' + c.scope + '）' : '');
          if (c.breaking) breaking.push(text + (c.note ? '：' + c.note : ''));
          var cat = TYPE_MAP[c.type];
          if (!map.has(cat)) map.set(cat, []);
          map.get(cat).push(text);
        });
        var out = ['## [未发布]'];
        if (breaking.length) {
          out.push('', '### 破坏性变更');
          breaking.forEach(function (x) { out.push('- ' + x); });
        }
        SECTION_ORDER.forEach(function (cat) {
          if (!map.has(cat)) return;
          out.push('', '### ' + cat);
          map.get(cat).forEach(function (x) { out.push('- ' + x); });
        });
        return out.join('\n') + '\n\n（共 ' + ls.length + ' 条提交）';
      }
    });

  /* 15 */
  add('release-changelog-refs', 'dev', '版本对比链接引用检查',
    'Keep a Changelog 文本：## [版本] - YYYY-MM-DD 与链接定义 [版本]: 网址；检查每个版本是否有对应链接引用及是否存在孤立引用；最多 500 行',
    '# Changelog\n\n## [1.2.0] - 2026-03-15\n\n### 修复\n- 修复日期解析\n\n## [1.1.0] - 2026-01-20\n\n### 修复\n- 修复空指针\n\n[1.2.0]: /compare/1.1.0...1.2.0\n[1.0.0]: /compare/0.9.0...1.0.0', {
      '处理': function (s) {
        var raw = rawText(s).replace(/\n+$/, '').split('\n');
        if (raw.length > 500) fail('变更日志不能超过 500 行');
        var versions = [], refs = new Map();
        for (var i = 0; i < raw.length; i++) {
          var t = raw[i].trim(), no = i + 1;
          if (!t || TITLE_RE.test(t)) continue;
          var h = HEAD_RE.exec(t);
          if (h) {
            var v = stripV(h[1]);
            parseSemver(v, '第 ' + no + ' 行版本号', false);
            if (h[2] && !isDate(h[2])) fail('第 ' + no + ' 行日期格式不正确，应为 YYYY-MM-DD');
            versions.push({ v: v, line: no });
            continue;
          }
          var r = REF_RE.exec(t);
          if (r) {
            if (!/^(https?:\/\/|\/)/.test(r[2])) fail('第 ' + no + ' 行链接引用格式不正确，应为 http(s):// 或 / 开头的地址');
            if (refs.has(r[1])) fail('第 ' + no + ' 行链接引用 [' + r[1] + '] 重复定义');
            refs.set(r[1], no);
            continue;
          }
          if (SUB_RE.test(t) || ITEM_RE.test(t)) continue;
          fail('第 ' + no + ' 行格式不正确：仅允许版本标题「## [版本] - YYYY-MM-DD」、分类「### 分类」、条目「- 内容」与链接定义「[版本]: 地址」');
        }
        if (!versions.length) fail('未找到任何版本标题');
        var missing = versions.filter(function (x) { return !refs.has(x.v); });
        var orphans = [];
        refs.forEach(function (line, key) {
          if (!versions.some(function (x) { return x.v === key; })) orphans.push(key + '（第 ' + line + ' 行）');
        });
        var out = ['版本 ' + versions.length + ' 个，链接引用 ' + refs.size + ' 个'];
        if (missing.length) out.push('缺少链接：' + missing.map(function (x) { return x.v + '（第 ' + x.line + ' 行）'; }).join('、'));
        if (orphans.length) out.push('孤立引用：' + orphans.join('、'));
        if (!missing.length && !orphans.length) out.push('检查通过：所有版本均已配置对比链接，无孤立引用');
        return out.join('\n');
      }
    });

  /* 16 */
  add('release-changelog-dates', 'dev', '发布日期与版本顺序检查',
    'Keep a Changelog 文本：## [版本] - YYYY-MM-DD，按新到旧排列；校验真实日历日期并检查版本与日期是否倒挂；最多 500 行',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var releases = parseChangelog(s).filter(function (r) { return r.date; });
        if (releases.length < 2) fail('至少需要 2 个带 YYYY-MM-DD 日期的版本才能检查顺序');
        var problems = [], out = [];
        out.push('共 ' + releases.length + ' 个带日期版本（按输入顺序）：');
        for (var i = 0; i < releases.length; i++) {
          var r = releases[i];
          out.push(r.date + '  [' + r.version + ']（第 ' + r.line + ' 行）');
          if (i > 0) {
            var prev = releases[i - 1];
            if (dateDays(r.date) > dateDays(prev.date)) {
              problems.push('第 ' + r.line + ' 行日期 ' + r.date + ' 晚于前一版本 ' + prev.date + '，日期倒挂');
            }
            if (cmpSemver(parseSemver(r.version, '版本号', false), parseSemver(prev.version, '版本号', false)) >= 0) {
              problems.push('第 ' + r.line + ' 行版本 ' + r.version + ' 不低于前一版本 ' + prev.version + '，版本顺序异常');
            }
          }
        }
        out.push(problems.length ? '发现问题 ' + problems.length + ' 处：\n' + problems.join('\n') : '日期与版本顺序校验通过');
        return out.join('\n');
      }
    });

  /* 17 */
  add('release-changelog-merge', 'dev', '多段变更日志合并去重',
    '可粘贴多段以 # Changelog 与 ## [版本] - YYYY-MM-DD 开头的 Keep a Changelog 文本；按 SemVer 降序合并，内容一致的重复版本自动去重，冲突则报错',
    SAMPLE_CHANGELOG + '\n\n# Changelog\n\n## [1.1.0] - 2026-01-20\n\n### 修复\n- 修复日期解析边界\n\n## [1.3.0] - 2026-05-01\n\n### 新增\n- 新增发布节奏统计', {
      '处理': function (s) {
        var raw = rawText(s).replace(/\n+$/, '').split('\n');
        if (raw.length > 2000) fail('变更日志不能超过 2000 行');
        var releases = new Map(), cur = null, sec = null;
        function keyOf(r) {
          return r.sections.map(function (x) {
            return x.name + ':' + x.items.join('|');
          }).join(';');
        }
        for (var i = 0; i < raw.length; i++) {
          var t = raw[i].trim(), no = i + 1;
          if (!t || TITLE_RE.test(t)) continue;
          var h = HEAD_RE.exec(t);
          if (h) {
            var ver = stripV(h[1]);
            parseSemver(ver, '第 ' + no + ' 行版本号', false);
            if (!isDate(h[2] || '')) fail('第 ' + no + ' 行发布日期格式不正确，应为 YYYY-MM-DD');
            cur = { version: ver, date: h[2], line: no, sections: [] };
            if (releases.has(ver)) {
              var old = releases.get(ver);
              if (old.date !== cur.date) fail('版本 [' + ver + '] 的发布日期冲突（第 ' + old.line + ' 行与第 ' + no + ' 行）');
              cur = old;
            } else {
              releases.set(ver, cur);
            }
            sec = null;
            continue;
          }
          var sh = SUB_RE.exec(t);
          if (sh) {
            if (!cur) fail('第 ' + no + ' 行分类标题前缺少版本标题');
            sec = { name: sectionName(sh[1], no), line: no, items: [] };
            cur.sections.push(sec);
            continue;
          }
          var it = ITEM_RE.exec(t);
          if (it) {
            if (!cur || !sec) fail('第 ' + no + ' 行条目前缺少版本或分类标题');
            sec.items.push(it[1]);
            continue;
          }
          fail('第 ' + no + ' 行格式不正确：仅允许版本标题、分类标题与「- 条目」');
        }
        if (!releases.size) fail('未找到任何版本标题');
        var list = Array.from(releases.values()).sort(function (a, b) {
          return cmpSemver(parseSemver(b.version, '版本号', false), parseSemver(a.version, '版本号', false));
        });
        var out = ['# Changelog'];
        list.forEach(function (r, idx) {
          if (releases.size > 1 && idx > 0 && keyOf(r) === keyOf(list[idx - 1])) return;
          out.push('', '## [' + r.version + '] - ' + r.date);
          r.sections.forEach(function (sec) {
            out.push('', '### ' + sec.name);
            sec.items.forEach(function (it) { out.push('- ' + it); });
          });
        });
        return out.join('\n');
      }
    });

  /* ==================== 三、Git 提交清单（10 项） ==================== */

  /* 18 */
  add('release-git-conventional', 'dev', 'Conventional Commit 规范校验',
    '每行一条「类型(可选范围)(可选!): 说明」，类型限 feat/fix/docs/style/refactor/perf/test/build/ci/chore/revert，可追加「 | BREAKING CHANGE: 说明」；最多 1000 行',
    SAMPLE_COMMITS, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var breaking = 0;
        var out = ls.map(function (item) {
          var c = parseConv(item.text, item.no);
          if (c.breaking) breaking++;
          return '第 ' + item.no + ' 行：合法（类型 ' + c.type +
            (c.scope ? '，范围 ' + c.scope : '') + (c.breaking ? '，破坏性变更' : '') + '）';
        });
        return '全部 ' + ls.length + ' 条提交符合 Conventional Commit 规范（破坏性变更 ' + breaking + ' 条）\n' + out.join('\n');
      }
    });

  /* 19 */
  add('release-git-types', 'dev', '提交类型分布统计',
    '每行一条 Conventional Commit「类型(范围)(!): 说明」；统计各类型条数与占比（按条数降序）；最多 1000 行',
    SAMPLE_COMMITS, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var counts = new Map();
        ls.forEach(function (item) {
          var c = parseConv(item.text, item.no);
          counts.set(c.type, (counts.get(c.type) || 0) + 1);
        });
        var rows = Array.from(counts.entries()).sort(function (a, b) {
          return b[1] - a[1] || TYPES.indexOf(a[0]) - TYPES.indexOf(b[0]);
        });
        return '提交总数 ' + ls.length + ' 条，涉及 ' + rows.length + ' 种类型：\n' +
          rows.map(function (r) {
            return r[0] + '：' + r[1] + ' 条（' + fmt(100 * r[1] / ls.length) + '%）';
          }).join('\n');
      }
    });

  /* 20 */
  add('release-git-scopes', 'dev', '提交作用域分组',
    '每行一条 Conventional Commit「类型(范围)(!): 说明」；按括号中的作用域分组并列出提交说明，无作用域归入「（无作用域）」；最多 1000 行',
    SAMPLE_COMMITS, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var groups = new Map();
        ls.forEach(function (item) {
          var c = parseConv(item.text, item.no);
          var key = c.scope || '（无作用域）';
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push('[' + c.type + (c.breaking ? '!' : '') + '] ' + c.subject);
        });
        var keys = Array.from(groups.keys()).sort(function (a, b) {
          if (a === '（无作用域）') return 1;
          if (b === '（无作用域）') return -1;
          return a < b ? -1 : (a > b ? 1 : 0);
        });
        return '共 ' + keys.length + ' 个作用域分组：\n' + keys.map(function (k) {
          return k + '（' + groups.get(k).length + ' 条）：\n  - ' + groups.get(k).join('\n  - ');
        }).join('\n');
      }
    });

  /* 21 */
  add('release-git-breaking', 'dev', '破坏性变更提取',
    '每行一条 Conventional Commit；以「类型!: 说明」或行尾追加「 | BREAKING CHANGE: 说明」标识破坏性变更；提取并汇总，无结果时返回中文提示；最多 1000 行',
    SAMPLE_COMMITS, {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var hits = [];
        ls.forEach(function (item) {
          var c = parseConv(item.text, item.no);
          if (c.breaking) {
            hits.push('第 ' + item.no + ' 行：[' + c.type + (c.scope ? '(' + c.scope + ')' : '') + '!] ' + c.subject +
              (c.note ? '\n  说明：' + c.note : ''));
          }
        });
        if (!hits.length) return '未发现破坏性变更（共检查 ' + ls.length + ' 条提交）';
        return '破坏性变更共 ' + hits.length + ' 条（共检查 ' + ls.length + ' 条提交）：\n' + hits.join('\n');
      }
    });

  /* 22 */
  add('release-git-oneline', 'dev', 'git log 单行清单解析',
    '粘贴 git log --oneline 输出，每行「7~40 位十六进制哈希 + 空格 + 提交说明」，不含 (tag: ...) 装饰；逐行校验并输出短哈希与说明表格；最多 1000 行',
    'a1b2c3d 支持范围比较\n9f8e7d6 修复前导零误判\n0a1b2c3d4e5f67890 移除旧版接口', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var out = ls.map(function (item) {
          if (/\([^)]*tag:/i.test(item.text)) {
            fail('第 ' + item.no + ' 行包含版本标签装饰，本工具仅接受无装饰的 git log --oneline 输出');
          }
          var m = ONELINE_RE.exec(item.text);
          if (!m) fail('第 ' + item.no + ' 行格式不正确，应为「7~40 位十六进制哈希 提交说明」');
          return m[1].toLowerCase().slice(0, 7) + '\t' + m[2].trim();
        });
        return '短哈希\t提交说明\n' + out.join('\n') + '\n\n共 ' + out.length + ' 条提交';
      }
    });

  /* 23 */
  add('release-git-dedup', 'dev', '提交哈希去重',
    '粘贴 git log --oneline 输出，每行「十六进制哈希 + 空格 + 提交说明」；按哈希完整字符串去重（大小写不敏感），保留首次出现并报告剔除条数；最多 1000 行',
    'a1b2c3d 支持范围比较\na1b2c3d 支持范围比较\n9f8e7d6 修复前导零误判', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var seen = new Set(), kept = [], dup = 0;
        ls.forEach(function (item) {
          var m = ONELINE_RE.exec(item.text);
          if (!m) fail('第 ' + item.no + ' 行格式不正确，应为「7~40 位十六进制哈希 提交说明」');
          var hash = m[1].toLowerCase();
          if (seen.has(hash)) { dup++; return; }
          seen.add(hash);
          kept.push(item.text);
        });
        return '保留 ' + kept.length + ' 条，剔除重复 ' + dup + ' 条（共 ' + ls.length + ' 条）：\n' + kept.join('\n');
      }
    });

  /* 24 */
  add('release-git-tags', 'dev', '按版本标签切分提交',
    '粘贴 git log --oneline --decorate 输出，每行「哈希 [(tag: vX.Y.Z)] 说明」；按标签版本分组提交，标签版本须符合 SemVer；最多 1000 行',
    'c3d4e5f (tag: v1.2.0) 发布 1.2.0\nb2c3d4e 修复日期解析\na1b2c3d (tag: v1.1.0) 发布 1.1.0', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '提交记录');
        var groups = new Map(), current = '未打标签', tagCount = 0;
        groups.set(current, []);
        ls.forEach(function (item) {
          var m = DECORATED_RE.exec(item.text);
          if (!m) fail('第 ' + item.no + ' 行格式不正确，应为「哈希 [装饰] 提交说明」');
          var dec = m[2] || '', tag = null;
          var tm = /(?:^|,\s*)tag:\s*([^\s,)]+)/.exec(dec);
          if (tm) {
            tag = parseSemver(stripV(tm[1]), '第 ' + item.no + ' 行标签版本号', true).text;
            current = 'v' + tag;
            if (!groups.has(current)) { groups.set(current, []); tagCount++; }
          }
          groups.get(current).push(m[1].toLowerCase().slice(0, 7) + ' ' + m[3].trim());
        });
        if (!tagCount) fail('未找到 (tag: vX.Y.Z) 装饰，请使用 git log --oneline --decorate 输出');
        var keys = Array.from(groups.keys()).filter(function (k) { return groups.get(k).length; });
        return '共 ' + tagCount + ' 个版本标签，按输入顺序（git log 通常为新到旧）分组：\n' +
          keys.map(function (k) {
            return '【' + k + '】' + groups.get(k).length + ' 条\n  - ' + groups.get(k).join('\n  - ');
          }).join('\n');
      }
    });

  /* 25 */
  add('release-git-authors', 'dev', '提交作者贡献统计',
    '粘贴 git shortlog -sn 输出，每行「正整数提交数 + 空白 + 作者名」；同名作者累加，按提交数降序统计总数与占比；最多 500 行',
    '12\t张三\n8\t李四\n5\t王五', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '作者统计行');
        var counts = new Map(), total = 0;
        ls.forEach(function (item) {
          var m = /^(\d+)\s+(.+)$/.exec(item.text);
          if (!m) fail('第 ' + item.no + ' 行格式不正确，应为「提交数 作者名」，例如 12\\t张三');
          var n = +m[1];
          if (!Number.isSafeInteger(n) || n <= 0 || n > 10000000) fail('第 ' + item.no + ' 行提交数应为 1 到 10000000 的整数');
          var name = m[2].trim();
          counts.set(name, (counts.get(name) || 0) + n);
          total += n;
        });
        var rows = Array.from(counts.entries()).sort(function (a, b) {
          return b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
        });
        return '总计 ' + total + ' 次提交，' + rows.length + ' 位作者：\n' +
          rows.map(function (r) {
            return r[0] + '：' + r[1] + ' 次（' + fmt(100 * r[1] / total) + '%）';
          }).join('\n');
      }
    });

  /* 26 */
  add('release-git-files', 'dev', '变更文件路径频次汇总',
    '粘贴 git log --name-only --pretty=format: 输出，每行一个仓库相对路径、空行分隔提交；禁止前导斜杠与 .. 路径段；统计文件与顶层目录频次；最多 2000 行',
    'src/version.js\nsrc/parser.js\nsrc/version.js\ndocs/changelog.md', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 2000, '文件路径');
        var files = new Map(), dirs = new Map();
        ls.forEach(function (item) {
          var p = item.text;
          if (/[\u0000-\u001F\u007F]/.test(p)) fail('第 ' + item.no + ' 行路径包含控制字符');
          if (p.charAt(0) === '/' || /^[A-Za-z]:/.test(p)) fail('第 ' + item.no + ' 行必须为仓库相对路径，不能是绝对路径');
          if (p.split(/[\\/]+/).indexOf('..') !== -1) fail('第 ' + item.no + ' 行路径不能包含 .. 路径段');
          var norm = p.replace(/\\/g, '/');
          files.set(norm, (files.get(norm) || 0) + 1);
          var top = norm.indexOf('/') === -1 ? '（根目录）' : norm.split('/')[0];
          dirs.set(top, (dirs.get(top) || 0) + 1);
        });
        var fr = Array.from(files.entries()).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
        var dr = Array.from(dirs.entries()).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
        return '共 ' + ls.length + ' 条文件记录，涉及 ' + fr.length + ' 个文件：\n' +
          fr.map(function (r) { return r[0] + '：' + r[1] + ' 次'; }).join('\n') +
          '\n\n顶层目录分布：\n' + dr.map(function (r) { return r[0] + '：' + r[1] + ' 次'; }).join('\n');
      }
    });

  /* 27 */
  add('release-git-coauthors', 'dev', 'Co-authored-by 署名提取',
    '空行分隔多个提交信息块，署名行格式「Co-authored-by: 姓名 <邮箱>」；去重统计每位共同作者的出现次数；最多 500 块',
    'feat: 支持范围比较\n\nCo-authored-by: 张三 <zhangsan@example.com>\nCo-authored-by: 李四 <lisi@example.com>\n\nfix: 修复空输入\n\nCo-authored-by: 张三 <zhangsan@example.com>', {
      '处理': function (s) {
        var blocks = rawText(s).replace(/\n+$/, '').split(/\n\s*\n/).map(function (x) { return x.trim(); }).filter(Boolean);
        if (blocks.length > 500) fail('提交信息块不能超过 500 个');
        if (!blocks.length) fail('没有找到有效的提交信息块');
        var counts = new Map();
        blocks.forEach(function (block, bi) {
          block.split('\n').forEach(function (line, li) {
            var t = line.trim();
            if (!/^Co-authored-by\s*:/i.test(t)) return;
            var m = /^Co-authored-by\s*:\s*(.+?)\s*<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>\s*$/i.exec(t);
            if (!m) fail('第 ' + (bi + 1) + ' 块第 ' + (li + 1) + ' 行署名格式不正确，应为「Co-authored-by: 姓名 <邮箱>」');
            var key = m[1].trim() + ' <' + m[2].toLowerCase() + '>';
            counts.set(key, (counts.get(key) || 0) + 1);
          });
        });
        if (!counts.size) return '未找到 Co-authored-by 署名（共检查 ' + blocks.length + ' 个提交块）';
        var rows = Array.from(counts.entries()).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
        return '共同作者共 ' + rows.length + ' 位（检查 ' + blocks.length + ' 个提交块）：\n' +
          rows.map(function (r) { return r[0] + '：' + r[1] + ' 次'; }).join('\n');
      }
    });

  /* ==================== 四、发布说明整理（8 项） ==================== */

  /* 28 */
  add('release-notes-outline', 'dev', '发布说明条目结构整理',
    '每行一条「- [类型] 内容」或「* [类型] 内容」，类型限 新增/变更/废弃/移除/修复/安全/优化/其他（或英文对应名）；按固定分类顺序输出 Markdown 发布说明；最多 500 行',
    '- [新增] 支持语义化版本范围比较\n- [修复] 修复空输入报错\n- [新增] 新增发布节奏统计\n- [安全] 校验链接引用', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 500, '条目');
        var groups = new Map();
        ls.forEach(function (item) {
          var m = /^[-*]\s+\[([^\]]+)\]\s+(.+)$/.exec(item.text);
          if (!m) fail('第 ' + item.no + ' 行格式不正确，应为「- [类型] 内容」，类型限 新增/变更/废弃/移除/修复/安全/优化/其他');
          var cat = sectionName(m[1].trim(), item.no);
          if (!groups.has(cat)) groups.set(cat, []);
          groups.get(cat).push(m[2].trim());
        });
        var out = ['## 发布说明'];
        SECTION_ORDER.forEach(function (cat) {
          if (!groups.has(cat)) return;
          out.push('', '### ' + cat);
          groups.get(cat).forEach(function (x) { out.push('- ' + x); });
        });
        return out.join('\n') + '\n\n（共 ' + ls.length + ' 条）';
      }
    });

  /* 29 */
  add('release-notes-dedup', 'dev', '发布条目去重合并',
    '每行一条变更条目，可选「- 」或「* 」前缀；合并连续空格并去除中文间空格后按原文去重，保留首次出现顺序；最多 1000 行',
    '- 修复空输入时的报错提示\n* 支持语义化版本范围比较\n- 修复  空输入时的报错提示\n- 新增发布节奏统计', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '条目');
        var seen = new Set(), kept = [], dup = 0;
        ls.forEach(function (item) {
          var t = item.text.replace(/^[-*]\s+/, '').replace(/\s+/g, ' ')
            .replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2').trim();
          if (!t) fail('第 ' + item.no + ' 行条目内容不能为空');
          if (seen.has(t)) { dup++; return; }
          seen.add(t);
          kept.push(t);
        });
        return '去重后 ' + kept.length + ' 条（剔除重复 ' + dup + ' 条，原共 ' + ls.length + ' 条）：\n' +
          kept.map(function (x) { return '- ' + x; }).join('\n');
      }
    });

  /* 30 */
  add('release-notes-classify', 'dev', '发布条目关键词归类',
    '每行一条不带分类标签的变更条目，可选「- 」前缀，禁止 [类型] 标签；按安全、破坏性、修复、优化、新增、变更关键词优先级自动归类；最多 1000 行',
    '- 修复空指针异常\n- 支持版本范围比较\n- 移除已废弃的旧接口\n- 提升解析性能', {
      '处理': function (s) {
        var ls = nonBlankLines(s, 1000, '条目');
        var RULES = [
          ['安全', /(安全|漏洞|CVE|security|鉴权|加密)/i],
          ['破坏性变更', /(破坏性|不兼容|breaking|移除|删除|废弃|remove|deprecate)/i],
          ['修复', /(修复|修正|解决|bug|fix|错误|异常)/i],
          ['优化', /(优化|性能|加速|提速|降低|perf)/i],
          ['新增', /(新增|支持|添加|加入|新功能|feat|add)/i],
          ['变更', /(变更|调整|修改|升级|重构|change|refactor)/i]
        ];
        var groups = new Map();
        ls.forEach(function (item) {
          var t = item.text.replace(/^[-*]\s+/, '').trim();
          if (!t) fail('第 ' + item.no + ' 行条目内容不能为空');
          if (/^\[[^\]]+\]/.test(t)) fail('第 ' + item.no + ' 行带有分类标签，请去掉 [类型] 前缀后再归类');
          var cat = '其他';
          for (var i = 0; i < RULES.length; i++) {
            if (RULES[i][1].test(t)) { cat = RULES[i][0]; break; }
          }
          if (!groups.has(cat)) groups.set(cat, []);
          groups.get(cat).push(t);
        });
        var order = ['安全', '破坏性变更', '新增', '优化', '变更', '修复', '其他'];
        return '按关键词归类 ' + ls.length + ' 条：\n' + order.filter(function (k) { return groups.has(k); })
          .map(function (k) {
            return '### ' + k + '（' + groups.get(k).length + '）\n' + groups.get(k).map(function (x) { return '- ' + x; }).join('\n');
          }).join('\n');
      }
    });

  /* 31 */
  add('release-notes-secrets', 'dev', '发布说明敏感信息检查',
    '任意发布说明纯文本；逐行检查疑似密钥/口令/令牌、私钥头与带凭据链接，输出行号与脱敏结果，不泄露原始值；最多 100000 字符',
    '## [1.2.0] - 2026-03-15\n\n### 修复\n- 修复空输入时的报错提示\n配置示例：token=demo_not_a_real_secret_123', {
      '处理': function (s) {
        var t = rawText(s);
        var lines = t.replace(/\n+$/, '').split('\n');
        if (lines.length > 2000) fail('发布说明不能超过 2000 行');
        var PATTERNS = [
          { name: '疑似密钥或口令', re: /(?:api[_-]?key|secret|token|passwd|password|access[_-]?key)\s*[:=]\s*["']?([A-Za-z0-9_\-./+=]{6,})/i },
          { name: '私钥头', re: /-----BEGIN\s+[A-Z ]*PRIVATE KEY-----/ },
          { name: '带凭据链接', re: /https?:\/\/[^/\s:@]+:[^@\s]+@/i }
        ];
        var hits = [];
        lines.forEach(function (line, i) {
          PATTERNS.forEach(function (p) {
            var m = p.re.exec(line);
            if (!m) return;
            var val = m[1] || m[0];
            hits.push('第 ' + (i + 1) + ' 行：' + p.name + '（已脱敏，长度 ' + val.length + '，请发布前删除或替换）');
          });
        });
        if (!hits.length) return '未发现疑似敏感信息（共检查 ' + lines.length + ' 行）';
        return '发现 ' + hits.length + ' 处疑似敏感信息（共检查 ' + lines.length + ' 行）：\n' + hits.join('\n');
      }
    });

  /* 32 */
  add('release-notes-checklist', 'dev', '发布说明完整性检查',
    'Markdown 发布说明，应含「## [版本] - YYYY-MM-DD」「### 分类」「- 条目」；检查版本日期、分类、条目、空章节及 TBD/TODO/待补充 等占位符；最多 100000 字符',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var raw = rawText(s).replace(/\n+$/, '').split('\n');
        if (raw.length > 2000) fail('发布说明不能超过 2000 行');
        var versionOk = false, sectionOk = false, itemOk = false, emptySec = 0;
        var curSec = null, curCount = 0;
        raw.forEach(function (line) {
          var t = line.trim();
          var h = HEAD_RE.exec(t);
          if (h) {
            if (versionOk && h[2] && isDate(h[2])) versionOk = true;
            else if (h[1] !== 'Unreleased' && h[1] !== '未发布' && isDate(h[2] || '')) versionOk = true;
            if (curSec && curCount === 0) emptySec++;
            curSec = null; curCount = 0;
            return;
          }
          if (SUB_RE.test(t)) {
            sectionOk = true;
            if (curSec && curCount === 0) emptySec++;
            curSec = t; curCount = 0;
            return;
          }
          if (ITEM_RE.test(t)) { itemOk = true; curCount++; }
        });
        if (curSec && curCount === 0) emptySec++;
        var placeholder = /(?:TBD|TODO|FIXME|待补充|待定|待确认)/i.test(raw.join('\n'));
        var checks = [
          ['版本日期标题「## [版本] - YYYY-MM-DD」', versionOk],
          ['至少一个「### 分类」标题', sectionOk],
          ['至少一条「- 变更条目」', itemOk],
          ['无空分类章节', emptySec === 0],
          ['无 TBD/TODO/待补充 等占位符', !placeholder]
        ];
        var passed = checks.filter(function (c) { return c[1]; }).length;
        return checks.map(function (c) {
          return (c[1] ? '- [x] ' : '- [ ] ') + c[0];
        }).join('\n') + '\n\n通过 ' + passed + '/' + checks.length + ' 项';
      }
    });

  /* 33 */
  add('release-notes-json', 'dev', '变更日志转结构化 JSON',
    '格式：# Changelog、## [版本] - YYYY-MM-DD、### 分类（新增/变更/废弃/移除/修复/安全/优化/其他）与 - 条目；最多 2000 行；输出版本、日期与分类条目数组',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var releases = parseChangelog(s);
        var data = releases.map(function (r) {
          var sections = {};
          r.sections.forEach(function (sec) {
            sections[sec.name] = (sections[sec.name] || []).concat(sec.items);
          });
          return { version: r.version, date: r.date, sections: sections };
        });
        return JSON.stringify(data, null, 2);
      }
    });

  /* 34 */
  add('release-notes-diff', 'dev', '两版发布条目差异比对',
    '两段 Keep a Changelog 文本以单独一行「===」分隔，旧版在前、新版在后；逐条目比对，列出仅新版有、仅旧版有与共同条目；最多 2000 行',
    '## [1.1.0] - 2026-01-20\n\n### 修复\n- 修复日期解析边界\n- 修正空指针\n\n===\n\n## [1.2.0] - 2026-03-15\n\n### 修复\n- 修复日期解析边界\n\n### 新增\n- 新增发布节奏统计', {
      '处理': function (s) {
        var raw = rawText(s).replace(/\n+$/, '').split('\n');
        if (raw.length > 2000) fail('输入不能超过 2000 行');
        var sep = -1;
        for (var i = 0; i < raw.length; i++) {
          if (raw[i].trim() === '===') {
            if (sep !== -1) fail('只能使用一个「===」分隔两版发布说明');
            sep = i;
          }
        }
        if (sep === -1) fail('缺少分隔行「===」，请旧版在前、新版在后，中间以单独一行 === 分隔');
        var oldPart = raw.slice(0, sep).join('\n');
        var newPart = raw.slice(sep + 1).join('\n');
        var oldSet = new Set(flatItems(parseChangelog(oldPart)));
        var newSet = new Set(flatItems(parseChangelog(newPart)));
        var onlyNew = [], onlyOld = [], common = [];
        newSet.forEach(function (x) { (oldSet.has(x) ? common : onlyNew).push(x); });
        oldSet.forEach(function (x) { if (!newSet.has(x)) onlyOld.push(x); });
        var out = ['仅新版有（' + onlyNew.length + ' 条）：' + (onlyNew.length ? '\n' + onlyNew.map(function (x) { return '- ' + x; }).join('\n') : ' 无')];
        out.push('仅旧版有（' + onlyOld.length + ' 条）：' + (onlyOld.length ? '\n' + onlyOld.map(function (x) { return '- ' + x; }).join('\n') : ' 无'));
        out.push('共同条目：' + common.length + ' 条');
        return out.join('\n');
      }
    });

  /* 35 */
  add('release-notes-cadence', 'dev', '版本发布节奏统计',
    'Keep a Changelog 文本：至少 2 个「## [版本] - YYYY-MM-DD」标题；按日期升序计算相邻发布间隔天数、平均间隔与最长/最短间隔；最多 500 行',
    SAMPLE_CHANGELOG, {
      '处理': function (s) {
        var releases = parseChangelog(s).filter(function (r) { return r.date; });
        if (releases.length < 2) fail('至少需要 2 个带 YYYY-MM-DD 日期的版本才能统计发布节奏');
        var dated = releases.slice().sort(function (a, b) { return dateDays(a.date) - dateDays(b.date); });
        var gaps = [], out = [];
        for (var i = 1; i < dated.length; i++) {
          var days = dateDays(dated[i].date) - dateDays(dated[i - 1].date);
          gaps.push(days);
          out.push(dated[i - 1].date + ' → ' + dated[i].date + '：' + days + ' 天');
        }
        var sum = gaps.reduce(function (a, b) { return a + b; }, 0);
        return '共 ' + dated.length + ' 个版本，' + gaps.length + ' 段发布间隔：\n' + out.join('\n') +
          '\n平均间隔：' + fmt(sum / gaps.length) + ' 天；最短：' + Math.min.apply(null, gaps) +
          ' 天；最长：' + Math.max.apply(null, gaps) + ' 天';
      }
    });
})();
