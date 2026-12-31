(function (root) {
  'use strict';

  var registry = root.tools;
  if (!Array.isArray(registry)) {
    registry = [];
    root.tools = registry;
  }

  /* ---------- 通用辅助 ---------- */

  function asText(value) {
    if (typeof value === 'string') return value;
    if (value === null || value === undefined) return '';
    return String(value);
  }

  function fromCodePoint(cp) {
    if (cp <= 0xFFFF) return String.fromCharCode(cp);
    cp -= 0x10000;
    return String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
  }

  /* ---------- 1. JSON 格式化 ---------- */

  function parseJson(text) {
    var source = asText(text);
    if (!source.trim()) throw new Error('JSON 内容不能为空');
    try {
      return JSON.parse(source);
    } catch (err) {
      throw new Error('JSON 解析失败：语法错误，请检查引号、逗号、括号或转义字符');
    }
  }

  function jsonFormat(text) {
    return JSON.stringify(parseJson(text), null, 2);
  }

  function jsonMinify(text) {
    return JSON.stringify(parseJson(text));
  }

  function jsonValidate(text) {
    parseJson(text);
    return 'JSON 格式正确';
  }

  /* ---------- 2. Base64 编解码（Unicode） ---------- */

  var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var B64_LOOKUP = (function () {
    var table = {};
    for (var i = 0; i < B64_CHARS.length; i++) table[B64_CHARS.charAt(i)] = i;
    return table;
  })();

  function utf8Encode(text) {
    var bytes = [];
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF) {
        var next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
        if (next >= 0xDC00 && next <= 0xDFFF) {
          code = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00);
          i++;
        } else {
          code = 0xFFFD;
        }
      } else if (code >= 0xDC00 && code <= 0xDFFF) {
        code = 0xFFFD;
      }

      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
      } else if (code < 0x10000) {
        bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
      } else {
        bytes.push(
          0xF0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3F),
          0x80 | ((code >> 6) & 0x3F),
          0x80 | (code & 0x3F)
        );
      }
    }
    return bytes;
  }

  function utf8Decode(bytes) {
    var out = '';
    var i = 0;
    while (i < bytes.length) {
      var first = bytes[i++];
      var cp, need, min;

      if (first < 0x80) {
        out += String.fromCharCode(first);
        continue;
      } else if (first >= 0xC2 && first <= 0xDF) {
        cp = first & 0x1F;
        need = 1;
        min = 0x80;
      } else if (first >= 0xE0 && first <= 0xEF) {
        cp = first & 0x0F;
        need = 2;
        min = 0x800;
      } else if (first >= 0xF0 && first <= 0xF4) {
        cp = first & 0x07;
        need = 3;
        min = 0x10000;
      } else {
        throw new Error('Base64 解码失败：结果不是有效的 UTF-8 文本');
      }

      if (i + need > bytes.length) {
        throw new Error('Base64 解码失败：结果不是有效的 UTF-8 文本');
      }
      for (var j = 0; j < need; j++) {
        var cont = bytes[i + j];
        if ((cont & 0xC0) !== 0x80) {
          throw new Error('Base64 解码失败：结果不是有效的 UTF-8 文本');
        }
        cp = (cp << 6) | (cont & 0x3F);
      }
      i += need;

      if (cp < min || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) {
        throw new Error('Base64 解码失败：结果不是有效的 UTF-8 文本');
      }
      out += fromCodePoint(cp);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i];
      var has1 = i + 1 < bytes.length;
      var has2 = i + 2 < bytes.length;
      var b1 = has1 ? bytes[i + 1] : 0;
      var b2 = has2 ? bytes[i + 2] : 0;

      out += B64_CHARS.charAt(b0 >> 2);
      out += B64_CHARS.charAt(((b0 & 0x03) << 4) | (b1 >> 4));
      out += has1 ? B64_CHARS.charAt(((b1 & 0x0F) << 2) | (b2 >> 6)) : '=';
      out += has2 ? B64_CHARS.charAt(b2 & 0x3F) : '=';
    }
    return out;
  }

  function base64ToBytes(text) {
    // 容忍换行、空格等 ASCII 空白，与浏览器 atob 的行为保持一致
    var s = text.replace(/[\t\n\f\r ]/g, '');
    if (s === '') return [];

    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) {
      throw new Error('Base64 解码失败：包含无效字符或填充位置不正确');
    }

    var pad = 0;
    if (s.charAt(s.length - 1) === '=') pad++;
    if (s.length > 1 && s.charAt(s.length - 2) === '=') pad++;

    var data = pad ? s.slice(0, s.length - pad) : s;
    if (data.length === 0) {
      throw new Error('Base64 解码失败：缺少有效数据');
    }

    if (pad > 0) {
      if (s.length % 4 !== 0 || (pad === 1 && data.length % 4 !== 3) || (pad === 2 && data.length % 4 !== 2)) {
        throw new Error('Base64 解码失败：长度或填充格式不正确');
      }
    } else {
      var rem = data.length % 4;
      if (rem === 1) throw new Error('Base64 解码失败：长度不正确');
      if (rem === 2) data += '==';
      else if (rem === 3) data += '=';
    }

    var bytes = [];
    var buffer = 0;
    var bits = 0;
    for (var i = 0; i < data.length; i++) {
      var ch = data.charAt(i);
      if (ch === '=') continue;
      buffer = (buffer << 6) | B64_LOOKUP[ch];
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 0xFF);
        buffer &= (1 << bits) - 1;
      }
    }
    return bytes;
  }

  function base64Encode(text) {
    return bytesToBase64(utf8Encode(asText(text)));
  }

  function base64Decode(text) {
    return utf8Decode(base64ToBytes(asText(text)));
  }

  /* ---------- 3. URL 编解码 ---------- */

  function urlEncode(text) {
    try {
      return encodeURIComponent(asText(text));
    } catch (err) {
      throw new Error('URL 编码失败：输入包含无法编码的字符');
    }
  }

  function urlDecode(text) {
    try {
      return decodeURIComponent(asText(text));
    } catch (err) {
      throw new Error('URL 解码失败：包含无效的百分号编码');
    }
  }

  /* ---------- 4. HTML 实体 ---------- */

  var HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  var HTML_ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0',
    copy: '\u00A9', reg: '\u00AE', trade: '\u2122', euro: '\u20AC',
    pound: '\u00A3', yen: '\u00A5', cent: '\u00A2', curren: '\u00A4',
    sect: '\u00A7', para: '\u00B6', middot: '\u00B7', bull: '\u2022',
    hellip: '\u2026', prime: '\u2032', Prime: '\u2033', oline: '\u203E', frasl: '\u2044',
    ndash: '\u2013', mdash: '\u2014', lsquo: '\u2018', rsquo: '\u2019',
    sbquo: '\u201A', ldquo: '\u201C', rdquo: '\u201D', bdquo: '\u201E',
    laquo: '\u00AB', raquo: '\u00BB', lsaquo: '\u2039', rsaquo: '\u203A',
    times: '\u00D7', divide: '\u00F7', plusmn: '\u00B1', deg: '\u00B0', micro: '\u00B5',
    minus: '\u2212', lowast: '\u2217', radic: '\u221A', prop: '\u221D', infin: '\u221E',
    ang: '\u2220', and: '\u2227', or: '\u2228', cap: '\u2229', cup: '\u222A',
    int: '\u222B', there4: '\u2234', sim: '\u223C', cong: '\u2245', asymp: '\u2248',
    ne: '\u2260', equiv: '\u2261', le: '\u2264', ge: '\u2265',
    sub: '\u2282', sup: '\u2283', nsub: '\u2284', sube: '\u2286', supe: '\u2287',
    oplus: '\u2295', otimes: '\u2297', perp: '\u22A5', sdot: '\u22C5',
    lceil: '\u2308', rceil: '\u2309', lfloor: '\u230A', rfloor: '\u230B',
    larr: '\u2190', uarr: '\u2191', rarr: '\u2192', darr: '\u2193', harr: '\u2194', crarr: '\u21B5',
    lArr: '\u21D0', uArr: '\u21D1', rArr: '\u21D2', dArr: '\u21D3', hArr: '\u21D4',
    forall: '\u2200', part: '\u2202', exist: '\u2203', empty: '\u2205', nabla: '\u2207',
    isin: '\u2208', notin: '\u2209', ni: '\u220B', prod: '\u220F', sum: '\u2211',
    spades: '\u2660', clubs: '\u2663', hearts: '\u2665', diams: '\u2666',
    ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', zwnj: '\u200C', zwj: '\u200D',
    lrm: '\u200E', rlm: '\u200F', OElig: '\u0152', oelig: '\u0153', Scaron: '\u0160',
    scaron: '\u0161', Yuml: '\u0178', fnof: '\u0192', circ: '\u02C6', tilde: '\u02DC',
    Agrave: '\u00C0', Aacute: '\u00C1', Acirc: '\u00C2', Atilde: '\u00C3', Auml: '\u00C4',
    Aring: '\u00C5', AElig: '\u00C6', Ccedil: '\u00C7', Egrave: '\u00C8', Eacute: '\u00C9',
    Ecirc: '\u00CA', Euml: '\u00CB', Igrave: '\u00CC', Iacute: '\u00CD', Icirc: '\u00CE',
    Iuml: '\u00CF', ETH: '\u00D0', Ntilde: '\u00D1', Ograve: '\u00D2', Oacute: '\u00D3',
    Ocirc: '\u00D4', Otilde: '\u00D5', Ouml: '\u00D6', Oslash: '\u00D8', Ugrave: '\u00D9',
    Uacute: '\u00DA', Ucirc: '\u00DB', Uuml: '\u00DC', Yacute: '\u00DD', THORN: '\u00DE', szlig: '\u00DF',
    agrave: '\u00E0', aacute: '\u00E1', acirc: '\u00E2', atilde: '\u00E3', auml: '\u00E4',
    aring: '\u00E5', aelig: '\u00E6', ccedil: '\u00E7', egrave: '\u00E8', eacute: '\u00E9',
    ecirc: '\u00EA', euml: '\u00EB', igrave: '\u00EC', iacute: '\u00ED', icirc: '\u00EE',
    iuml: '\u00EF', eth: '\u00F0', ntilde: '\u00F1', ograve: '\u00F2', oacute: '\u00F3',
    ocirc: '\u00F4', otilde: '\u00F5', ouml: '\u00F6', oslash: '\u00F8', ugrave: '\u00F9',
    uacute: '\u00FA', ucirc: '\u00FB', uuml: '\u00FC', yacute: '\u00FD', thorn: '\u00FE', yuml: '\u00FF',
    Alpha: '\u0391', Beta: '\u0392', Gamma: '\u0393', Delta: '\u0394', Epsilon: '\u0395', Zeta: '\u0396',
    Eta: '\u0397', Theta: '\u0398', Iota: '\u0399', Kappa: '\u039A', Lambda: '\u039B', Mu: '\u039C',
    Nu: '\u039D', Xi: '\u039E', Omicron: '\u039F', Pi: '\u03A0', Rho: '\u03A1', Sigma: '\u03A3',
    Tau: '\u03A4', Upsilon: '\u03A5', Phi: '\u03A6', Chi: '\u03A7', Psi: '\u03A8', Omega: '\u03A9',
    alpha: '\u03B1', beta: '\u03B2', gamma: '\u03B3', delta: '\u03B4', epsilon: '\u03B5', zeta: '\u03B6',
    eta: '\u03B7', theta: '\u03B8', iota: '\u03B9', kappa: '\u03BA', lambda: '\u03BB', mu: '\u03BC',
    nu: '\u03BD', xi: '\u03BE', omicron: '\u03BF', pi: '\u03C0', rho: '\u03C1', sigmaf: '\u03C2',
    sigma: '\u03C3', tau: '\u03C4', upsilon: '\u03C5', phi: '\u03C6', chi: '\u03C7', psi: '\u03C8', omega: '\u03C9',
    thetasym: '\u03D1', upsih: '\u03D2', piv: '\u03D6'
  };

  function htmlEncode(text) {
    return asText(text).replace(/[&<>"']/g, function (ch) {
      return HTML_ESCAPE_MAP[ch];
    });
  }

  function htmlDecode(text) {
    return asText(text).replace(/&(?:#([0-9]+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g, function (raw, dec, hex, name) {
      if (dec !== undefined) {
        var code = parseInt(dec, 10);
        if (!isFinite(code) || code === 0 || code > 0x10FFFF || (code >= 0xD800 && code <= 0xDFFF)) {
          return '\uFFFD';
        }
        return fromCodePoint(code);
      }
      if (hex !== undefined) {
        var hexCode = parseInt(hex, 16);
        if (!isFinite(hexCode) || hexCode === 0 || hexCode > 0x10FFFF || (hexCode >= 0xD800 && hexCode <= 0xDFFF)) {
          return '\uFFFD';
        }
        return fromCodePoint(hexCode);
      }
      if (Object.prototype.hasOwnProperty.call(HTML_ENTITIES, name)) {
        return HTML_ENTITIES[name];
      }
      return raw;
    });
  }

  /* ---------- 5. Unicode 转义 ---------- */

  function unicodeEscape(text) {
    var source = asText(text);
    var out = '';
    for (var i = 0; i < source.length; i++) {
      var code = source.charCodeAt(i);
      if (code < 0x80) {
        out += source.charAt(i);
      } else {
        out += '\\u' + ('0000' + code.toString(16)).slice(-4);
      }
    }
    return out;
  }

  function unicodeUnescape(text) {
    var source = asText(text);
    var out = '';
    var i = 0;
    var len = source.length;

    while (i < len) {
      if (source.charAt(i) !== '\\') {
        out += source.charAt(i);
        i++;
        continue;
      }

      // 统计连续反斜杠：只有奇数个时，最后一个才作为转义起点
      var start = i;
      while (i < len && source.charAt(i) === '\\') i++;
      var count = i - start;

      if (i < len && source.charAt(i) === 'u' && count % 2 === 1) {
        for (var k = 0; k < count - 1; k++) out += '\\';
        i++; // 跳过 u

        if (source.charAt(i) === '{') {
          var close = source.indexOf('}', i + 1);
          if (close === -1) throw new Error('Unicode 反转义失败：\\u{...} 缺少右花括号');
          var hex = source.slice(i + 1, close);
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) {
            throw new Error('Unicode 反转义失败：\\u{...} 中的十六进制数无效');
          }
          var cp = parseInt(hex, 16);
          if (cp > 0x10FFFF) throw new Error('Unicode 反转义失败：码点超出 U+10FFFF 范围');
          out += fromCodePoint(cp);
          i = close + 1;
        } else {
          var hex4 = source.slice(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex4)) {
            throw new Error('Unicode 反转义失败：\\u 后必须跟 4 位十六进制数');
          }
          out += String.fromCharCode(parseInt(hex4, 16));
          i += 4;
        }
      } else {
        for (var j = 0; j < count; j++) out += '\\';
      }
    }
    return out;
  }

  /* ---------- 6. Unix 时间戳 ---------- */

  function padNumber(num, width) {
    var s = String(Math.abs(num));
    while (s.length < width) s = '0' + s;
    return (num < 0 ? '-' : '') + s;
  }

  function formatUtcDate(date) {
    return padNumber(date.getUTCFullYear(), 4) + '-' +
      padNumber(date.getUTCMonth() + 1, 2) + '-' +
      padNumber(date.getUTCDate(), 2) + ' ' +
      padNumber(date.getUTCHours(), 2) + ':' +
      padNumber(date.getUTCMinutes(), 2) + ':' +
      padNumber(date.getUTCSeconds(), 2);
  }

  function timestampToDate(text, milliseconds) {
    var s = asText(text).trim();
    if (!s) throw new Error('时间戳不能为空');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) {
      throw new Error('时间戳格式错误：请输入秒或毫秒级的数字时间戳');
    }

    var num = Number(s);
    if (!isFinite(num)) throw new Error('时间戳超出有效范围');

    var ms = milliseconds ? num : num * 1000;
    if (!isFinite(ms) || Math.abs(ms) > 8.64e15) {
      throw new Error('时间戳超出有效范围');
    }

    var date = new Date(ms);
    if (isNaN(date.getTime())) throw new Error('时间戳超出有效范围');
    if (date.getUTCFullYear()<0 || date.getUTCFullYear()>9999) throw Error('年份范围为 0000–9999');
    return formatUtcDate(date) + (milliseconds || date.getUTCMilliseconds() ? '.' + padNumber(date.getUTCMilliseconds(),3) : '');
  }

  // 年、分隔符、月、日、时、分、秒、小数秒、时区
  var DATE_TIME_RE = /^(\d{4})([-\/])(\d{1,2})\2(\d{1,2})(?:[ Tt](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(?:\s*(Z|z|[+-]\d{2}(?::?\d{2})?))?$/;

  function daysInMonth(year, month) {
    if (month === 2) {
      return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
    }
    if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
    return 31;
  }

  function dateToTimestamp(text, milliseconds) {
    var s = asText(text).trim();
    if (!s) throw new Error('日期时间不能为空');

    var m = DATE_TIME_RE.exec(s);
    if (!m) {
      throw new Error('日期格式错误：请使用 YYYY-MM-DD HH:mm:ss 或 ISO 8601 格式');
    }

    var year = parseInt(m[1], 10);
    var month = parseInt(m[3], 10);
    var day = parseInt(m[4], 10);
    var hour = m[5] === undefined ? 0 : parseInt(m[5], 10);
    var minute = m[6] === undefined ? 0 : parseInt(m[6], 10);
    var second = m[7] === undefined ? 0 : parseInt(m[7], 10);
    var frac = m[8] || '';
    var millis = frac ? parseInt((frac + '000').slice(0, 3), 10) : 0;

    if (month < 1 || month > 12) throw new Error('日期格式错误：月份必须在 1 到 12 之间');
    if (day < 1 || day > daysInMonth(year, month)) throw new Error('日期格式错误：该月没有这一天');
    if (hour > 23) throw new Error('时间格式错误：小时必须在 0 到 23 之间');
    if (minute > 59) throw new Error('时间格式错误：分钟必须在 0 到 59 之间');
    if (second > 59) throw new Error('时间格式错误：秒必须在 0 到 59 之间');

    var offsetMinutes = 0;
    var tz = m[9];
    if (tz && tz !== 'Z' && tz !== 'z') {
      var tm = /^([+-])(\d{2})(?::?(\d{2}))?$/.exec(tz);
      if (!tm) throw new Error('日期格式错误：时区偏移格式无效');
      var offHour = parseInt(tm[2], 10);
      var offMinute = tm[3] ? parseInt(tm[3], 10) : 0;
      if (offHour > 14 || offMinute > 59 || (offHour === 14 && offMinute > 0)) {
        throw new Error('日期格式错误：时区偏移超出有效范围');
      }
      offsetMinutes = (tm[1] === '-' ? -1 : 1) * (offHour * 60 + offMinute);
    }

    // 未写时区时统一按 UTC 解析；用 setUTCFullYear 避免 0-99 年被当成 19xx 年
    var date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, millis);

    var ms = date.getTime() - offsetMinutes * 60000;
    if (!isFinite(ms) || isNaN(new Date(ms).getTime())) {
      throw new Error('日期超出有效范围');
    }
    return String(milliseconds ? ms : ms / 1000);
  }

  /* ---------- 注册工具 ---------- */

  var jsonActions = {
    '格式化': jsonFormat,
    '压缩': jsonMinify,
    '校验': jsonValidate
  };

  var base64Actions = {
    '编码': base64Encode,
    '解码': base64Decode
  };

  var urlActions = {
    '编码': urlEncode,
    '解码': urlDecode
  };

  var htmlActions = {
    '编码': htmlEncode,
    '解码': htmlDecode
  };

  var unicodeActions = {
    '转义': unicodeEscape,
    '反转义': unicodeUnescape
  };

  var timestampActions = {
    '秒转日期': timestampToDate, '毫秒转日期': s=>timestampToDate(s,true),
    '日期转秒': dateToTimestamp, '日期转毫秒': s=>dateToTimestamp(s,true)
  };

  registry.push({
    id: 'json',
    cat: 'dev',
    name: 'JSON 格式化',
    desc: '美化、压缩并校验 JSON 数据',
    sample: '{"name":"工具箱","tags":["JSON","开发"],"version":1,"active":true}',
    actions: jsonActions
  });

  registry.push({
    id: 'base64',
    cat: 'dev',
    name: 'Base64 编解码',
    desc: '支持中文和表情的编码与解码',
    sample: '你好，世界！Hello 😀',
    actions: base64Actions
  });

  registry.push({
    id: 'url',
    cat: 'dev',
    name: 'URL 编解码',
    desc: 'URL 百分号编码与解码',
    sample: 'https://example.com/搜索?q=你好 世界&page=1#结果',
    actions: urlActions
  });

  registry.push({
    id: 'html',
    cat: 'dev',
    name: 'HTML 实体',
    desc: 'HTML 特殊字符与实体互相转换',
    sample: '<a href="https://example.com?a=1&b=2" title=\'链接\'>你好 & 世界</a>',
    actions: htmlActions
  });

  registry.push({
    id: 'unicode',
    cat: 'dev',
    name: 'Unicode 转义',
    desc: '文本与 Unicode 转义序列互相转换',
    sample: '你好，世界！Hello 😀',
    actions: unicodeActions
  });

  registry.push({
    id: 'timestamp',
    cat: 'dev',
    name: 'Unix 时间戳',
    desc: '秒、毫秒与 UTC 日期时间互转',
    sample: '1700000000',
    actions: timestampActions
  });
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : (typeof global !== 'undefined' ? global : this)));
