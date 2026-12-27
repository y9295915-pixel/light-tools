/* lines.js —— 行文本处理工具集（8 个）
 * 经典浏览器脚本：IIFE、纯 JS、无依赖、无网络。
 * 依赖页面已有的全局注册函数（宿主提供）：
 *   add(id, 'text', 短名, 描述, 示例, { 按钮名: 输入字符串 => 输出字符串 })
 *
 * 工具一览（id 均以 line- 开头）：
 *   line-no       行号添加/移除
 *   line-wrap     行首尾加固定文字
 *   line-email    提取邮箱
 *   line-url      提取网址
 *   line-digits   提取数字
 *   line-count    逐行字数
 *   line-oddeven  奇偶行筛选
 *   line-join     多行合并
 */
(function () {
  'use strict';

  if (typeof add !== 'function') {
    console.warn('[lines.js] 未找到全局 add 注册函数，未注册任何工具');
    return;
  }

  /* ---------- 公共小函数 ---------- */

  // 按行拆分（兼容 \r\n、\r、\n）；空输入返回 []
  function toLines(s) {
    s = String(s == null ? '' : s);
    return s.length ? s.split(/\r\n|\r|\n/) : [];
  }

  // 行数组拼回字符串
  function out(lines) {
    return lines.join('\n');
  }

  const uniq = arr => [...new Set(arr)]
  const segmenter = new Intl.Segmenter()
  const count = line => [...segmenter.segment(line)].length

  // 在整段文本上做全局匹配，无匹配返回 []
  function pick(s, re) {
    return String(s == null ? '' : s).match(re) || [];
  }

  /* ---------- 1. line-no 行号添加/移除 ---------- */
  add('line-no', 'text', '行号添加/移除',
    '为每行编号，移除时保留正文数字',
    '苹果\n梨\n香蕉', {
    '添加': function (s) {
      return out(toLines(s).map(function (l, i) {
        return (i + 1) + '. ' + l;
      }));
    },
    '移除': function (s) {
      return out(toLines(s).map(function (l) {
        return l.replace(/^\s*\d+(?:[.．](?!\d)|[、)）:：]) ?/, '');
      }));
    }
  });

  /* ---------- 2. line-wrap 行首尾加固定文字 ---------- */
  // 首行为固定文字说明，格式"前缀|后缀"（只写一边也行，如"《|"或"|。"）
  function parseWrap(lines) {
    var head = lines.length ? lines.shift() : '|';
    var i = head.indexOf('|');
    return {
      pre: i >= 0 ? head.slice(0, i) : head,
      post: i >= 0 ? head.slice(i + 1) : ''
    };
  }
  add('line-wrap', 'text', '行首尾加固定文字',
    '首行写前缀|后缀，其余行填正文',
    '《|》\n苹果\n梨', {
    '添加': function (s) {
      var lines = toLines(s);
      var w = parseWrap(lines);
      return out(lines.map(function (l) {
        return w.pre + l + w.post;
      }));
    },
    '移除': function (s) {
      var lines = toLines(s);
      var w = parseWrap(lines);
      return out(lines.map(function (l) {
        if (w.pre && l.indexOf(w.pre) === 0) l = l.slice(w.pre.length);
        if (w.post && l.slice(-w.post.length) === w.post) l = l.slice(0, l.length - w.post.length);
        return l;
      }));
    }
  });

  /* ---------- 3. line-email 提取邮箱 ---------- */
  var EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  add('line-email', 'text', '提取邮箱',
    '提取或去重常见邮箱地址',
    '联系人 a@b.com，重复 a@b.com，李四 x_y-z@site.org', {
    '提取': function (s) {
      return out(pick(s, EMAIL_RE));
    },
    '去重': function (s) {
      return out(uniq(pick(s, EMAIL_RE)));
    }
  });

  /* ---------- 4. line-url 提取网址 ---------- */
  var URL_RE = /https?:\/\/[^\s"'<>（）【】\[\]{},，。、；！？“”‘’《》]+/gi;
  // 去掉网址末尾误吞的标点
  function cleanUrls(ms) {
    return ms.map(function (u) {
      return u.replace(/[.,;:!?，。；）)】》"']+$/, '');
    });
  }
  add('line-url', 'text', '提取网址',
    '提取或去重 HTTP、HTTPS 链接',
    '官网 https://a.com，文档 http://b.org/x?y=1，重复 https://a.com', {
    '提取': function (s) {
      return out(cleanUrls(pick(s, URL_RE)));
    },
    '去重': function (s) {
      return out(uniq(cleanUrls(pick(s, URL_RE))));
    }
  });

  /* ---------- 5. line-digits 提取数字 ---------- */
  var NUM_RE = /-?\d+(?:\.\d+)?/g;
  add('line-digits', 'text', '提取数字',
    '提取数字并求和，支持负数和小数',
    '买了 3 个苹果 12.5 元，打折 -4 元', {
    '提取': function (s) {
      return out(pick(s, NUM_RE));
    },
    '求和': function (s) {
      var m = pick(s, NUM_RE);
      if (!m.length) return '';
      var sum = 0;
      for (var i = 0; i < m.length; i++) sum += parseFloat(m[i]);
      if (!Number.isFinite(sum)) throw Error('求和超出范围');
      return String(sum);
    }
  });

  /* ---------- 6. line-count 逐行字数 ---------- */
  add('line-count', 'text', '逐行字数',
    '逐行统计字符数，空行计为 0',
    '苹果\n你好世界', {
    '统计': function (s) {
      return out(toLines(s).map(function (l, i) {
        return (i + 1) + '. ' + count(l) + '字 ' + l;
      }));
    },
    '总字数': function (s) {
      var lines = toLines(s);
      var n = 0;
      for (var i = 0; i < lines.length; i++) n += count(lines[i]);
      return String(n);
    }
  });

  /* ---------- 7. line-oddeven 奇偶行筛选 ---------- */
  add('line-oddeven', 'text', '奇偶行筛选',
    '按行号筛选奇偶行，空行也计数',
    '第1行\n第2行\n第3行\n第4行', {
    '奇数行': function (s) {
      return out(toLines(s).filter(function (l, i) { return i % 2 === 0; }));
    },
    '偶数行': function (s) {
      return out(toLines(s).filter(function (l, i) { return i % 2 === 1; }));
    }
  });

  /* ---------- 8. line-join 多行合并 ---------- */
  // 首行 sep=分隔符（可选，可为空格等任意文字），不写则各行直接相连
  function parseSep(lines) {
    if (lines.length && /^\s*sep=/.test(lines[0])) {
      return { sep: lines.shift().replace(/^\s*sep=/, ''), body: lines };
    }
    return { sep: '', body: lines };
  }
  add('line-join', 'text', '多行合并',
    '首行可写 sep=分隔符，默认直接拼接',
    'sep=，\n苹果\n梨\n苹果', {
    '合并': function (s) {
      var p = parseSep(toLines(s));
      return p.body.join(p.sep);
    },
    '去重合并': function (s) {
      var p = parseSep(toLines(s));
      return uniq(p.body).join(p.sep);
    }
  });
})();
