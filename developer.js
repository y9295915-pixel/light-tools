(function () {
  'use strict';

  if (typeof add !== 'function') {
    throw new Error('缺少全局 add 注册函数');
  }

  function text(s) {
    if (typeof s !== 'string') throw new Error('输入必须是文本');
    return s;
  }

  function parseJson(t) {
    try {
      return JSON.parse(t);
    } catch (e) {
      throw new Error('JSON 格式不正确，请检查语法');
    }
  }

  function show(v) {
    return v === '' || v === null || v === undefined ? '（无）' : String(v);
  }

  /* 1. URL 解析 */
  function parseUrl(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 URL');
    if (/\s/.test(t)) throw new Error('URL 不能包含空白字符');
    var u;
    try {
      u = new URL(t);
    } catch (e) {
      throw new Error('URL 格式不正确，请输入包含协议的完整链接');
    }
    return [
      '协议: ' + u.protocol,
      '用户名: ' + show(u.username),
      '密码: ' + show(u.password),
      '主机名: ' + show(u.hostname),
      '端口: ' + (u.port || '（默认）'),
      '路径: ' + show(u.pathname),
      '查询: ' + show(u.search),
      '锚点: ' + show(u.hash),
      '来源: ' + (u.origin && u.origin !== 'null' ? u.origin : '（无）')
    ].join('\n');
  }

  /* 2. 查询参数与 JSON 互转 */
  function queryToJson(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入查询字符串');
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(t)) {
      if (/\s/.test(t)) throw new Error('URL 不能包含空白字符');
      var u;
      try {
        u = new URL(t);
      } catch (e) {
        throw new Error('URL 格式不正确，请输入包含协议的完整链接');
      }
      t = u.search;
    }
    if (t.charAt(0) === '?') t = t.slice(1);
    var hash = t.indexOf('#');
    if (hash !== -1) t = t.slice(0, hash);
    if (!t) throw new Error('查询字符串为空');
    if (/%/.test(t.replace(/%[0-9A-Fa-f]{2}/g, ''))) {
      throw new Error('查询字符串包含无效的百分号编码');
    }
    var params = new URLSearchParams(t);
    var obj = Object.create(null);
    params.forEach(function (v, k) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        if (Array.isArray(obj[k])) obj[k].push(v);
        else obj[k] = [obj[k], v];
      } else {
        obj[k] = v;
      }
    });
    return JSON.stringify(obj, null, 2);
  }

  function encodeQueryValue(v, key) {
    if (v === null) return '';
    if (typeof v === 'string') return encodeURIComponent(v);
    if (typeof v === 'number' || typeof v === 'boolean') {
      return encodeURIComponent(String(v));
    }
    throw new Error('参数 "' + key + '" 的值必须是字符串、数字、布尔值或 null');
  }

  function jsonToQuery(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 对象');
    var v = parseJson(t);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) {
      throw new Error('输入必须是 JSON 对象');
    }
    var pairs = [];
    Object.keys(v).forEach(function (k) {
      if (k === '') throw new Error('参数名不能为空');
      var val = v[k];
      var ek = encodeURIComponent(k);
      if (Array.isArray(val)) {
        val.forEach(function (item) {
          pairs.push(ek + '=' + encodeQueryValue(item, k));
        });
      } else {
        pairs.push(ek + '=' + encodeQueryValue(val, k));
      }
    });
    return pairs.join('&');
  }

  /* 3. JSON 键排序 */
  function sortJsonValue(v) {
    if (Array.isArray(v)) return v.map(sortJsonValue);
    if (v !== null && typeof v === 'object') {
      var out = Object.create(null);
      Object.keys(v).sort().forEach(function (k) {
        out[k] = sortJsonValue(v[k]);
      });
      return out;
    }
    return v;
  }

  function sortJsonKeys(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 数据');
    var v = parseJson(t);
    return JSON.stringify(sortJsonValue(v), null, 2);
  }

  /* 4. JSON 路径列表 */
  function jsonPathKey(key) {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return '.' + key;
    return '[' + JSON.stringify(key) + ']';
  }

  function collectPaths(v, path, out) {
    if (Array.isArray(v)) {
      if (v.length === 0) {
        out.push(path);
        return;
      }
      for (var i = 0; i < v.length; i++) {
        collectPaths(v[i], path + '[' + i + ']', out);
      }
    } else if (v !== null && typeof v === 'object') {
      var keys = Object.keys(v);
      if (keys.length === 0) {
        out.push(path);
        return;
      }
      for (var j = 0; j < keys.length; j++) {
        collectPaths(v[keys[j]], path + jsonPathKey(keys[j]), out);
      }
    } else {
      out.push(path);
    }
  }

  function listJsonPaths(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 数据');
    var v = parseJson(t);
    var out = [];
    collectPaths(v, '$', out);
    return out.join('\n');
  }

  /* 5. JSON 转 TypeScript 类型 */
  function tsIndent(n) {
    var out = '';
    for (var i = 0; i < n; i++) out += '  ';
    return out;
  }

  function tsKey(k) {
    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
  }

  function tsTypeOf(v, level) {
    if (v === null) return 'null';
    var t = typeof v;
    if (t === 'string' || t === 'number' || t === 'boolean') return t;
    if (Array.isArray(v)) {
      if (v.length === 0) return 'unknown[]';
      var parts = [];
      var seen = Object.create(null);
      for (var i = 0; i < v.length; i++) {
        var item = tsTypeOf(v[i], level);
        if (!seen[item]) {
          seen[item] = true;
          parts.push(item);
        }
      }
      if (parts.length === 1) return parts[0] + '[]';
      return 'Array<' + parts.join(' | ') + '>';
    }
    if (t === 'object') {
      var keys = Object.keys(v);
      if (keys.length === 0) return '{}';
      var pad = tsIndent(level);
      var inner = tsIndent(level + 1);
      var lines = keys.map(function (k) {
        return inner + tsKey(k) + ': ' + tsTypeOf(v[k], level + 1) + ';';
      });
      return '{\n' + lines.join('\n') + '\n' + pad + '}';
    }
    return 'unknown';
  }

  function jsonToTs(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 数据');
    var v = parseJson(t);
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      return 'export interface Root ' + tsTypeOf(v, 0);
    }
    return 'export type Root = ' + tsTypeOf(v, 0) + ';';
  }

  /* 6. JSON 字符串转义 */
  function escapeJsonString(s) {
    var t = text(s);
    if (t.length === 0) throw new Error('请输入需要转义的文本');
    return JSON.stringify(t);
  }

  function unescapeJsonString(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 字符串字面量');
    var v = parseJson(t);
    if (typeof v !== 'string') throw new Error('输入不是 JSON 字符串字面量');
    return v;
  }

  /* 7. JSON Lines 与数组互转 */
  function jsonlToArray(s) {
    var t = text(s);
    if (!t.trim()) throw new Error('请输入 JSON Lines 文本');
    var lines = t.split(/\r\n|\r|\n/);
    var arr = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      try {
        arr.push(JSON.parse(line));
      } catch (e) {
        throw new Error('第 ' + (i + 1) + ' 行不是有效的 JSON');
      }
    }
    if (arr.length === 0) throw new Error('未找到有效的 JSON 行');
    return JSON.stringify(arr, null, 2);
  }

  function arrayToJsonl(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入 JSON 数组');
    var v = parseJson(t);
    if (!Array.isArray(v)) throw new Error('输入必须是 JSON 数组');
    return v.map(function (item) {
      return JSON.stringify(item);
    }).join('\n');
  }

  /* 8. UTF-8 十六进制编解码 */
  function utf8Encode(s) {
    if (/[\uD800-\uDFFF]/u.test(s)) throw Error('文本包含未配对的代理字符')
    return new TextEncoder().encode(s)
  }

  function bytesToHex(bytes) {
    var arr = [];
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      arr.push(h.length < 2 ? '0' + h : h);
    }
    return arr.join(' ');
  }

  function hexToBytes(input) {
    var t = input.trim();
    if (!t) throw new Error('请输入十六进制数据');
    var compact;
    if (/\\x/i.test(t)) {
      var c1 = t.replace(/\s+/g, '');
      if (!/^(?:\\x[0-9A-Fa-f]{2})+$/i.test(c1)) {
        throw new Error('十六进制格式不正确，应为 \\xHH 形式');
      }
      compact = c1.replace(/\\x/gi, '');
    } else if (/0x/i.test(t)) {
      var c2 = t.replace(/\s+/g, '');
      if (/^(?:0x[0-9A-Fa-f]{2})+$/i.test(c2)) {
        compact = c2.replace(/0x/gi, '');
      } else if (/^0x[0-9A-Fa-f]+$/i.test(c2)) {
        compact = c2.slice(2);
      } else {
        throw new Error('十六进制格式不正确，应为 0xHH 形式');
      }
    } else {
      compact = t.replace(/[\s,;:_-]+/g, '');
      if (!/^[0-9A-Fa-f]+$/.test(compact)) {
        throw new Error('十六进制格式不正确，只能包含 0-9 与 a-f');
      }
    }
    if (compact.length % 2 !== 0) {
      throw new Error('十六进制格式不正确，十六进制位数必须为偶数');
    }
    var bytes = [];
    for (var i = 0; i < compact.length; i += 2) {
      bytes.push(parseInt(compact.substr(i, 2), 16));
    }
    return bytes;
  }

  function utf8Decode(bytes) {
    try {
      return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(new Uint8Array(bytes))
    } catch {
      throw Error('不是有效的 UTF-8 字节序列')
    }
  }

  function textToHex(s) {
    var t = text(s);
    if (t.length === 0) throw new Error('请输入要编码的文本');
    return bytesToHex(utf8Encode(t));
  }

  function hexToText(s) {
    var t = text(s);
    return utf8Decode(hexToBytes(t));
  }

  /* 9. CSS 命名与驼峰转换 */
  var NAME_RE = /^-?[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*$/;

  function checkName(s) {
    var t = text(s).trim();
    if (!t) throw new Error('请输入命名');
    if (!NAME_RE.test(t)) {
      throw new Error('命名只能包含英文字母、数字、短横线或下划线，且必须以字母开头');
    }
    return t;
  }

  function toCamel(s) {
    var t = checkName(s);
    var parts = t.replace(/^-/, '').split(/[-_]/);
    var first = parts[0];
    var out;
    if (first === first.toUpperCase()) {
      out = first.toLowerCase();
    } else {
      out = first.charAt(0).toLowerCase() + first.slice(1);
    }
    for (var i = 1; i < parts.length; i++) {
      var w = parts[i].toLowerCase();
      out += w.charAt(0).toUpperCase() + w.slice(1);
    }
    return out;
  }

  function camelSegmentToKebab(seg) {
    return seg
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
      .toLowerCase();
  }

  function toKebab(s) {
    var t = checkName(s);
    var lead = t.charAt(0) === '-' ? '-' : '';
    var core = lead ? t.slice(1) : t;
    return lead + core.split(/[-_]/).map(camelSegmentToKebab).join('-');
  }

  /* 10. 正则字面量转义 */
  function escapeRegexLiteral(s) {
    var t = text(s);
    if (t.length === 0) throw new Error('请输入需要转义的文本');
    return t
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\//g, '\\/')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  /* 11. 文件路径解析 */
  function parseFilePath(s) {
    var p = text(s).trim();
    if (!p) throw new Error('请输入文件路径');
    if (/[\u0000-\u001F\u007F]/.test(p)) throw new Error('路径不能包含控制字符');

    var win = /^[A-Za-z]:/.test(p) || /^\\\\/.test(p);
    var sep = win ? '\\' : '/';
    var root = '';
    var rest = p;
    var absolute = false;
    var m;

    var um = /^\\\\([^\\\/]+)[\\\/]([^\\\/]+)([\\\/]?)/.exec(p);
    if (um) {
      root = '\\\\' + um[1] + '\\' + um[2];
      rest = p.slice(um[0].length);
      absolute = true;
    } else if ((m = /^([A-Za-z]:)([\\\/]?)/.exec(p))) {
      if (m[2]) {
        root = m[1] + sep;
        rest = p.slice(m[0].length);
        absolute = true;
      } else {
        root = m[1];
        rest = p.slice(2);
      }
    } else if (p.charAt(0) === '/' || p.charAt(0) === '\\') {
      root = '/';
      rest = p.slice(1).replace(/^[\\\/]+/, '');
      absolute = true;
    }

    var trailingSep = /[\\\/]$/.test(p);
    var body = rest.replace(/[\\\/]+$/, '');
    var segs = body ? body.split(/[\\\/]+/) : [];
    var filename = '';
    var dirSegs;
    if (segs.length && !trailingSep) {
      filename = segs[segs.length - 1];
      dirSegs = segs.slice(0, -1);
    } else {
      dirSegs = segs.slice();
    }

    var rootHasSep = /[\\\/]$/.test(root);
    var dir = root;
    if (dirSegs.length) {
      var mid = dirSegs.join(sep);
      dir = root ? (rootHasSep ? root + mid : root + sep + mid) : mid;
    }

    var name = '';
    var ext = '';
    if (filename) {
      if (filename === '.' || filename === '..') {
        name = filename;
      } else {
        var dot = filename.lastIndexOf('.');
        if (dot > 0) {
          name = filename.slice(0, dot);
          ext = filename.slice(dot);
        } else {
          name = filename;
        }
      }
    }

    return [
      '类型: ' + (absolute ? '绝对路径' : '相对路径'),
      '根: ' + show(root),
      '目录: ' + (dir || '.'),
      '文件名: ' + show(filename),
      '主名: ' + show(name),
      '扩展名: ' + show(ext)
    ].join('\n');
  }

  /* 12. 字节长度统计 */
  function countBytes(s) {
    var t = text(s);
    if (t.length === 0) throw new Error('请输入要统计的文本');
    var bytes = utf8Encode(t);
    var lines = t.split(/\r\n|\r|\n/).length;
    return [
      'UTF-8 字节: ' + bytes.length,
      '字符数: ' + Array.from(t).length,
      'UTF-16 码元: ' + t.length,
      '行数: ' + lines
    ].join('\n');
  }

  add('dev-url', 'dev', 'URL 解析', '拆分链接各组成部分', 'https://example.org/a', {
    '解析': parseUrl
  });

  add('dev-query', 'dev', '查询参数与 JSON 互转', '查询字符串与 JSON 对象互转',
    'a=1&b=hello&b=world', {
      '转JSON': queryToJson,
      '转查询': jsonToQuery
    });

  add('dev-json-sort', 'dev', 'JSON 键排序', '递归按字典序排列 JSON 对象的键',
    '{"b":1,"a":{"d":2,"c":3},"e":[{"z":0,"y":1}]}', {
      '排序': sortJsonKeys
    });

  add('dev-json-paths', 'dev', 'JSON 路径列表', '列出 JSON 中所有叶子节点的路径',
    '{"a":{"b":1},"c":[true,null],"d":{}}', {
      '列出': listJsonPaths
    });

  add('dev-json-ts', 'dev', 'JSON 转 TypeScript 类型', '根据 JSON 数据生成 TypeScript 类型定义',
    '{"name":"Ada","age":36,"tags":["math","code"],"address":{"city":"London"}}', {
      '生成类型': jsonToTs
    });

  add('dev-json-escape', 'dev', 'JSON 字符串转义', '在普通文本与 JSON 字符串字面量之间转换',
    '他说:"你好"，路径 C:\\tmp\\a.txt', {
      '转义': escapeJsonString,
      '还原': unescapeJsonString
    });

  add('dev-jsonl', 'dev', 'JSON Lines 与数组互转', 'JSON Lines 文本与 JSON 数组互转',
    '{"id":1,"name":"甲"}\n{"id":2,"name":"乙"}', {
      '转数组': jsonlToArray,
      '转JSONL': arrayToJsonl
    });

  add('dev-utf8hex', 'dev', 'UTF-8 十六进制编解码', '文本与 UTF-8 字节的十六进制表示互转',
    '你好，世界', {
      '编码': textToHex,
      '解码': hexToText
    });

  add('dev-case', 'dev', 'CSS 命名与驼峰转换', 'CSS 短横线命名与驼峰命名互转',
    'background-color', {
      '转驼峰': toCamel,
      '转短横': toKebab
    });

  add('dev-regex-escape', 'dev', '正则字面量转义', '转义正则元字符、斜杠与行终止符',
    'https://example.org/a.b?c=1 (测试)', {
      '转义': escapeRegexLiteral
    });

  add('dev-path', 'dev', '文件路径解析', '拆分目录、文件名、主名与扩展名',
    'C:\\Users\\me\\docs\\report.final.pdf', {
      '解析': parseFilePath
    });

  add('dev-bytes', 'dev', '字节长度统计', '统计文本的 UTF-8 字节数、字符数与行数',
    '你好，world', {
      '统计': countBytes
    });
})();
