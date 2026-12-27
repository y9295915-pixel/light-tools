(function () {
  'use strict';

  const need = s => {
    if (typeof s !== 'string') throw new Error('请输入文本：参数必须是字符串');
    return s;
  };
  const count = (s, re) => String((s.match(re) || []).length);
  const uplus = c => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');

  // 兼容规范化
  add('uc-nfkc', 'text', '兼容规范化', 'NFKC 合并连字、上标、全角等兼容字符；NFKD 只分解。', 'ﬁ①㍿', {
    NFKC: s => need(s).normalize('NFKC'),
    NFKD: s => need(s).normalize('NFKD')
  });

  // 组合附加符
  add('uc-combining', 'text', '组合附加符', '去除、提取或统计组合附加符（Mn/Mc/Me），可用于去音标。', 'cafe\u0301', {
    去除: s => need(s).replace(/\p{M}/gu, ''),
    提取: s => (need(s).match(/\p{M}/gu) || []).join(''),
    计数: s => count(need(s), /\p{M}/gu)
  });

  // 不可见字符
  const INVIS = /[\p{Cf}\u200B-\u200F\u2060-\u206F\uFEFF\u00AD\u034F]/gu;
  add('uc-invisible', 'text', '不可见字符', '清理、标记或统计零宽空格、连接符、BOM、软连字符等。', 'a\u200Bb\uFEFFc', {
    去除: s => need(s).replace(INVIS, ''),
    标记: s => need(s).replace(INVIS, c => '<' + uplus(c) + '>'),
    计数: s => count(need(s), INVIS)
  });

  // 变体选择符
  const VS = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
  const vsName = c => {
    const cp = c.codePointAt(0);
    return '<VS' + (cp >= 0xE0100 ? cp - 0xE0100 + 17 : cp - 0xFE00 + 1) + '>';
  };
  add('uc-variation', 'text', '变体选择符', '去除、标记或统计控制字形与表情样式的变体选择符（VS1–VS256）。', '\u2764\uFE0F', {
    去除: s => need(s).replace(VS, ''),
    标记: s => need(s).replace(VS, vsName),
    计数: s => count(need(s), VS)
  });

  // 码点
  add('uc-codepoint', 'text', '码点列表', '把文本拆成 U+XXXX 或十进制码点，也可把码点列表还原为文本。', 'A😀', {
    十六进制: s => [...need(s)].map(uplus).join(' '),
    十进制: s => [...need(s)].map(c => c.codePointAt(0)).join(' '),
    还原: s => {
      const list = need(s).trim();
      if (!list) throw new Error('请输入码点列表');
      return list.split(/[\s,，]+/).map(t => {
        const h = /^(?:U\+|0x)([0-9a-f]{1,6})$/i.exec(t);
        const d = /^(\d{1,7})$/.exec(t);
        const n = h ? parseInt(h[1], 16) : d ? parseInt(d[1], 10) : -1;
        if (!(n >= 0 && n <= 0x10FFFF && !(n>=0xD800 && n<=0xDFFF))) throw new Error('无效码点：' + t);
        return String.fromCodePoint(n);
      }).join('');
    }
  });

  // 字素簇
  const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const graphemes = s => (SEG ? Array.from(SEG.segment(s), x => x.segment) : Array.from(s));
  add('uc-grapheme', 'text', '字素簇', '按用户感知字符（字素簇）切分、计数或反转，表情与组合字符不会被拆开。', '👍🏽a', {
    切分: s => graphemes(need(s)).join('|'),
    计数: s => String(graphemes(need(s)).length),
    反转: s => graphemes(need(s)).reverse().join('')
  });

  // 标点
  add('uc-punct', 'text', '标点处理', '去除、提取标点，或把标点替换为空格（Unicode P* 类别）。', '你好，世界！', {
    去除: s => need(s).replace(/\p{P}/gu, ''),
    提取: s => (need(s).match(/\p{P}/gu) || []).join(''),
    替换为空格: s => need(s).replace(/\p{P}+/gu, ' ').trim()
  });

  // 文字系统
  const SCRIPT_NAMES = ['Han', 'Latin', 'Hiragana', 'Katakana', 'Hangul', 'Cyrillic', 'Greek', 'Arabic', 'Hebrew', 'Thai', 'Devanagari'];
  const scriptRe = n => new RegExp('\\p{Script=' + n + '}', 'u');
  const scriptOnly = (s, n) => s.replace(new RegExp('\\P{Script=' + n + '}', 'gu'), '');
  add('uc-script', 'text', '文字系统', '识别文本包含的文字系统，或只保留汉字、拉丁、假名等。', 'Hello 世界', {
    检测: s => {
      s = need(s);
      const r = SCRIPT_NAMES.filter(n => scriptRe(n).test(s));
      return r.length ? r.join(' ') : '无文字系统';
    },
    提取汉字: s => scriptOnly(need(s), 'Han'),
    提取拉丁字母: s => scriptOnly(need(s), 'Latin'),
    提取假名: s => need(s).replace(/[^\p{Script=Hiragana}\p{Script=Katakana}ー]/gu, '')
  });

  // 通用类别
  const CATS = ['Lu', 'Ll', 'Lt', 'Lm', 'Lo', 'Mn', 'Mc', 'Me', 'Nd', 'Nl', 'No', 'Pc', 'Pd', 'Ps', 'Pe', 'Pi', 'Pf', 'Po', 'Sm', 'Sc', 'Sk', 'So', 'Zs', 'Zl', 'Zp', 'Cc', 'Cf', 'Cs', 'Co', 'Cn'];
  const CAT_RE = CATS.map(k => [k, new RegExp('\\p{' + k + '}', 'u')]);
  const catOf = c => (CAT_RE.find(p => p[1].test(c)) || ['Cn'])[0];
  add('uc-category', 'text', '通用类别', '列出每个字符的 Unicode 通用类别（Lu、Nd、Po…），或汇总、只保留字母。', 'A1，', {
    列出类别: s => [...need(s)].map(c => c + '→' + catOf(c)).join(' '),
    汇总: s => {
      const m = {};
      [...need(s)].forEach(c => { const k = catOf(c); m[k] = (m[k] || 0) + 1; });
      return Object.keys(m).map(k => k + '×' + m[k]).join(' ') || '空文本';
    },
    保留字母: s => need(s).replace(/\P{L}/gu, '')
  });

  // 表情符号
  const isEmoji = g => /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u20E3]/u.test(g);
  add('uc-emoji', 'text', '表情符号', '按字素簇提取、去除或统计表情（含 ZWJ 组合、旗帜与键帽）。', 'hi😀', {
    提取: s => graphemes(need(s)).filter(isEmoji).join(''),
    去除: s => graphemes(need(s)).filter(g => !isEmoji(g)).join(''),
    计数: s => String(graphemes(need(s)).filter(isEmoji).length)
  });

  // 引号与破折号
  const quote = (s, q, open, close) => s.replace(new RegExp('(^|[\\s(\\[{<])' + q + '|' + q, 'g'), (m, p) => (p === undefined ? close : p + open));
  add('uc-quote', 'text', '引号与破折号', '直引号转弯引号、弯引号转直引号，或统一各种破折号。', '"你好"', {
    转弯引号: s => quote(quote(need(s), '"', '“', '”'), "'", '‘', '’'),
    转直引号: s => need(s).replace(/[“”„‟«»]/g, '"').replace(/[‘’‚‛‹›]/g, "'"),
    统一破折号: s => need(s).replace(/[\u2010-\u2015\u2212]/g, '-')
  });

  // 形近字符
  const CONFUSABLE = 'а:a е:e о:o р:p с:c х:x у:y і:i ѕ:s ԁ:d һ:h ӏ:l ј:j ԛ:q ԝ:w ο:o α:a ρ:p ε:e ι:i κ:k ν:v τ:t υ:u χ:x γ:y ω:w';
  const CONF_MAP = new Map(CONFUSABLE.split(/\s+/).map(p => [p[0], p[2]]));
  add('uc-confusable', 'text', '形近字符', '把西里尔、希腊等形近字母归一为 ASCII，或检测是否混用文字系统。', 'аpple', {
    归一化: s => [...need(s)].map(c => CONF_MAP.get(c) || c).join(''),
    检测: s => {
      s = need(s);
      const r = SCRIPT_NAMES.filter(n => scriptRe(n).test(s));
      return r.length > 1 ? '混用：' + r.join(' + ') : '单一：' + (r[0] || '无文字系统');
    }
  });

  // 假名
  const kana = (s, a, b, d) => [...need(s)].map(c => {
    const cp = c.codePointAt(0);
    return cp >= a && cp <= b ? String.fromCodePoint(cp + d) : c;
  }).join('');
  add('uc-kana', 'text', '假名转换', '平假名与片假名互转，浊音、小写假名一并处理。', 'あいう', {
    转片假名: s => kana(s, 0x3041, 0x3096, 0x60),
    转平假名: s => kana(s, 0x30A1, 0x30F6, -0x60)
  });
})();
