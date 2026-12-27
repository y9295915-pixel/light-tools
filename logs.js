/* logs.js —— 离线日志清洗与事件统计工具集（40 项，cat=dev，id 前缀 logs-）
 * 全部工具只离线分析粘贴的日志文本，不联网、不读取本地文件、不执行命令。统一注册：
 *   add('logs-xxx', 'dev', 中文名, 含格式说明, 示例字符串, {'处理': s => 非空字符串})
 * 浏览器依赖 extras.js 的全局 add；直接运行 node logs.js 可执行内置自测。 */
(function (root) {
  'use strict';

  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    const entry = { id, cat, name, desc, sample, actions };
    local[id] = entry;
    if (typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions);
    else if (Array.isArray(root.tools)) root.tools.push(entry);
  };

  const MAX_CHARS = 400000;
  const MAX_LINES = 20000;
  const MAX_OUT = 500000;
  const fail = message => { throw new Error(message); };
  const asText = value => value === null || value === undefined ? '' : String(value);

  /* ---------- 基础格式 ---------- */
  const fmt = (x, digits = 2) => {
    if (typeof x !== 'number' || !Number.isFinite(x)) fail('计算结果超出可表示范围，请检查输入数值');
    if (Object.is(x, -0)) x = 0;
    let s = x.toFixed(digits);
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s === '-0' ? '0' : s;
  };
  const fmtInt = x => {
    if (!Number.isSafeInteger(x)) fail('整数超出安全计算范围');
    return String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };
  const pct = (x, digits = 2) => fmt(x * 100, digits) + '%';
  const bytesFmt = n => {
    if (!Number.isFinite(n) || n < 0) fail('字节数不是有效非负数');
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let v = n, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return fmt(v, 2) + ' ' + units[i];
  };
  const emit = value => {
    const s = Array.isArray(value) ? value.join('\n') : String(value);
    if (!s.trim()) fail('处理结果为空，请检查输入内容');
    if (s.length > MAX_OUT) fail('结果超过 50 万字符，请减少输入行数后分批处理');
    return s;
  };
  const humanSeconds = sec => {
    if (!Number.isFinite(sec) || sec < 0) fail('时长不是有效非负数');
    if (sec < 60) return fmt(sec, 2) + ' 秒';
    if (sec < 3600) {
      const m = Math.floor(sec / 60), s = sec - m * 60;
      return m + ' 分 ' + fmt(s, 1) + ' 秒';
    }
    if (sec < 86400) {
      const h = Math.floor(sec / 3600), m = Math.floor((sec - h * 3600) / 60), s = sec - h * 3600 - m * 60;
      return h + ' 小时 ' + m + ' 分 ' + fmt(s, 0) + ' 秒';
    }
    const d = Math.floor(sec / 86400), rem = sec - d * 86400;
    const h = Math.floor(rem / 3600), m = Math.floor((rem - h * 3600) / 60);
    return d + ' 天 ' + h + ' 小时 ' + m + ' 分';
  };
  const truncText = (s, max = 60) => {
    const chars = Array.from(String(s));
    return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('');
  };
  const pad2 = n => String(n).padStart(2, '0');
  const parseNum = (token, label) => {
    const s = String(token).trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) fail(label + '不是有效数字');
    const x = Number(s);
    if (!Number.isFinite(x)) fail(label + '超出可计算范围');
    return x;
  };
  const nonneg = (token, label, positive) => {
    const x = parseNum(token, label);
    if (x < 0) fail(label + '不能为负数');
    if (positive && x === 0) fail(label + '必须大于 0');
    return x;
  };
  const intIn = (token, label, min, max, message) => {
    const s = String(token).trim();
    if (!/^[+-]?\d+$/.test(s)) fail(label + '须为整数');
    const x = Number(s);
    if (!Number.isSafeInteger(x) || x < min || x > max) {
      fail(message || (label + '须为 ' + min + ' 到 ' + max + ' 的整数'));
    }
    return x;
  };
  const fieldsOf = text => text.split(/[\s,，]+/).filter(Boolean);

  /* ---------- 原文读取 ---------- */
  const rawKeep = value => asText(value).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rawLog = (value, message) => {
    const t = rawKeep(value).replace(/\r/g, '\n');
    if (!t.trim()) fail(message || '请粘贴日志文本');
    if (t.length > MAX_CHARS) fail('输入日志超过 40 万字符，请分批处理');
    return t;
  };
  const nonEmpty = (value, message, limit) => {
    const t = rawLog(value, message);
    const out = [];
    t.split('\n').forEach((raw, i) => {
      if (raw.trim()) out.push({ n: i + 1, raw, t: raw.trim() });
    });
    if (!out.length) fail(message || '没有有效日志行');
    const max = limit || MAX_LINES;
    if (out.length > max) fail('日志超过 ' + max + ' 行，请分批处理');
    return out;
  };
  const headRows = (value, message) => {
    const t = rawLog(value, message);
    const arr = t.split('\n');
    let i = 0;
    while (i < arr.length && !arr[i].trim()) i++;
    if (i >= arr.length) fail(message || '请输入配置行和日志数据');
    const head = arr[i].trim();
    const rows = [];
    for (let j = i + 1; j < arr.length; j++) {
      if (arr[j].trim()) rows.push({ n: j + 1, raw: arr[j], t: arr[j].trim() });
    }
    if (rows.length > MAX_LINES) fail('数据超过 ' + MAX_LINES + ' 行，请分批处理');
    return { head, headLine: i + 1, rows };
  };

  /* ---------- ANSI 清理 ---------- */
  const stripAnsi = s => String(s)
    .replace(/\u001B\][^\u0007]*(?:\u0007|\u001B\\)/g, '')
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001B[@-_]/g, '');

  /* ---------- 时间解析 ---------- */
  const TIME_RE = /^(\[?)(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})[T ](\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,9}))?(Z|[+-]\d{2}:?\d{2})?(\]?)(?=\s|$)/;
  const leadingTime = line => {
    const m = String(line).match(TIME_RE);
    if (!m) return null;
    if ((m[1] === '[') !== (m[10] === ']')) return null;
    const y = Number(m[2]), mo = Number(m[3]), d = Number(m[4]), h = Number(m[5]), mi = Number(m[6]), se = Number(m[7]);
    const frac = m[8] ? Number('0.' + m[8]) * 1000 : 0;
    if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
    const fracWhole = Math.floor(frac);
    const baseInt = Date.UTC(y, mo - 1, d, h, mi, se, fracWhole);
    const chk = new Date(baseInt);
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d || chk.getUTCHours() !== h || chk.getUTCMinutes() !== mi || chk.getUTCSeconds() !== se) return null;
    let offset = 0;
    if (m[9] && m[9] !== 'Z') {
      const z = m[9].match(/^([+-])(\d{2}):?(\d{2})$/);
      const zh = Number(z[2]), zm = Number(z[3]);
      if (zh > 23 || zm > 59) return null;
      offset = (z[1] === '+' ? 1 : -1) * (zh * 60 + zm);
    }
    const base = baseInt + (frac - fracWhole);
    return { raw: m[0], y, mo, d, h, mi, se, frac, base, key: base - offset * 60000, offset, hasZone: !!m[9] };
  };
  const formatKey = key => {
    const d = new Date(key);
    if (!Number.isFinite(key) || Number.isNaN(d.getTime())) fail('时间超出可显示范围');
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' +
      pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  };
  const parseTimeToken = (token, label) => {
    const raw = String(token).trim();
    const t = leadingTime(raw);
    if (!t || t.raw.length !== raw.length) fail(label + '时间格式无法识别，支持 YYYY-MM-DD HH:mm:ss、YYYY-MM-DDTHH:mm:ss、YYYY/MM/DD HH:mm:ss（可带小数秒和时区）');
    return t;
  };
  const minuteKeyOf = t => t.y + '-' + pad2(t.mo) + '-' + pad2(t.d) + ' ' + pad2(t.h) + ':' + pad2(t.mi);
  const WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const SLOT_NAMES = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'];

  /* ---------- 日志级别 ---------- */
  const LEVEL_ALIASES = {
    TRACE: 'TRACE', '跟踪': 'TRACE',
    DEBUG: 'DEBUG', DBG: 'DEBUG', '调试': 'DEBUG',
    INFO: 'INFO', INF: 'INFO', INFORMATION: 'INFO', '信息': 'INFO',
    WARN: 'WARN', WARNING: 'WARN', WRN: 'WARN', '警告': 'WARN',
    ERROR: 'ERROR', ERR: 'ERROR', SEVERE: 'ERROR', '错误': 'ERROR',
    FATAL: 'FATAL', CRIT: 'FATAL', CRITICAL: 'FATAL', PANIC: 'FATAL', '致命': 'FATAL'
  };
  const LEVEL_ORDER = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'];
  const levelOfToken = token => {
    const s = String(token).trim();
    if (Object.hasOwn(LEVEL_ALIASES, s)) return LEVEL_ALIASES[s];
    const up = s.toUpperCase();
    return Object.hasOwn(LEVEL_ALIASES, up) ? LEVEL_ALIASES[up] : null;
  };
  const detectLevel = text => {
    const head = String(text).slice(0, 200);
    const bracketRe = /\[([A-Za-z\u4e00-\u9fff]{2,12})\]/g;
    let m;
    while ((m = bracketRe.exec(head))) {
      const lv = levelOfToken(m[1]);
      if (lv) return lv;
    }
    const t = leadingTime(text);
    let rest = t ? String(text).slice(t.raw.length) : String(text);
    rest = rest.replace(/^[\s:：\-|]+/, '');
    const m2 = rest.match(/^([A-Za-z\u4e00-\u9fff]{2,12})(?=$|[\s:：\-|])/);
    return m2 ? levelOfToken(m2[1]) : null;
  };

  /* ---------- 统计 ---------- */
  const sum = xs => xs.reduce((a, b) => a + b, 0);
  const mean = xs => sum(xs) / xs.length;
  const sortNum = xs => xs.slice().sort((a, b) => a - b);
  const percentile = (sorted, p) => {
    if (!sorted.length) fail('没有可计算的样本');
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p / 100 * sorted.length) - 1))];
  };

  /* ---------- CSV ---------- */
  const parseCsvRecords = text => {
    const records = [];
    let row = [], field = '', inQuotes = false, fieldQuoted = false, justClosed = false;
    let line = 1, recordLine = 1;
    const finish = () => {
      records.push({ line: recordLine, cells: row.concat([field]) });
      row = []; field = ''; fieldQuoted = false; justClosed = false; recordLine = line + 1;
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else { inQuotes = false; justClosed = true; }
        } else {
          if (c === '\n') line++;
          field += c;
        }
        continue;
      }
      if (justClosed) {
        if (c === ',') { row.push(field); field = ''; justClosed = false; fieldQuoted = false; continue; }
        if (c === '\n') {
          if (!(row.length === 0 && field === '' && !fieldQuoted)) { records.push({ line: recordLine, cells: row.concat([field]) }); }
          row = []; field = ''; fieldQuoted = false; justClosed = false; line++; recordLine = line; continue;
        }
        fail('第 ' + line + ' 行引号闭合后须为逗号或换行');
      }
      if (c === '"') {
        if (field !== '' || fieldQuoted) fail('第 ' + line + ' 行引号位置不合法');
        inQuotes = true; fieldQuoted = true; continue;
      }
      if (c === ',') { row.push(field); field = ''; fieldQuoted = false; continue; }
      if (c === '\n') {
        if (!(row.length === 0 && field === '' && !fieldQuoted)) {
          records.push({ line: recordLine, cells: row.concat([field]) });
        }
        row = []; field = ''; fieldQuoted = false; line++; recordLine = line; continue;
      }
      field += c;
    }
    if (inQuotes) fail('CSV 引号未闭合');
    if (row.length > 0 || field !== '' || fieldQuoted) records.push({ line: recordLine, cells: row.concat([field]) });
    return records;
  };
  const csvCell = value => {
    const s = String(value);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  /* ---------- Nginx 组合日志 ---------- */
  const NGINX_RE = /^(\S+)\s+\S+\s+(\S+)\s+\[([^\]]+)\]\s+"([^"]*)"\s+(\d{3})\s+(\d+|-)\s+"([^"]*)"\s+"([^"]*)"\s*$/;
  const MONTH_NUM = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  const parseNginxTime = (text, label) => {
    const m = text.match(/^(\d{1,2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}):(\d{2}):(\d{2})(?:\s+([+-])(\d{2})(\d{2}))?$/);
    if (!m || !Object.hasOwn(MONTH_NUM, m[2])) fail(label + '时间格式无法识别，应为 10/Oct/2024:13:55:36 +0800');
    const d = Number(m[1]), mo = MONTH_NUM[m[2]], y = Number(m[3]), h = Number(m[4]), mi = Number(m[5]), se = Number(m[6]);
    if (d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) fail(label + '时间数值超出范围');
    const base = Date.UTC(y, mo - 1, d, h, mi, se);
    const chk = new Date(base);
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d || chk.getUTCHours() !== h || chk.getUTCMinutes() !== mi || chk.getUTCSeconds() !== se) fail(label + '日期不存在，请检查日志时间');
    let offset = 0;
    if (m[7]) {
      const zh = Number(m[8]), zm = Number(m[9]);
      if (zh > 23 || zm > 59) fail(label + '时区偏移不合法');
      offset = (m[7] === '+' ? 1 : -1) * (zh * 60 + zm);
    }
    const t = { y, mo, d, h, mi, se, base, key: base - offset * 60000 };
    t.minuteKey = minuteKeyOf(t);
    return t;
  };
  const parseNginx = (line, n) => {
    const m = String(line).match(NGINX_RE);
    if (!m) fail('第 ' + n + ' 行不是标准 Nginx 组合日志格式');
    const status = Number(m[5]);
    if (status < 100 || status > 599) fail('第 ' + n + ' 行状态码须为 100–599');
    const time = parseNginxTime(m[3], '第 ' + n + ' 行');
    const request = m[4];
    const rm = request.match(/^([A-Z]+)\s+(\S+)\s+(HTTP\/[\d.]+)$/);
    const bytes = m[6] === '-' ? 0 : Number(m[6]);
    if (!Number.isSafeInteger(bytes)) fail('第 ' + n + ' 行响应字节数超出安全范围');
    return {
      line: n, ip: m[1], timeText: m[3], time, request,
      method: rm ? rm[1] : null, target: rm ? rm[2] : null,
      path: rm ? rm[2].split('?')[0] : null, protocol: rm ? rm[3] : null,
      status, bytes, referer: m[7], ua: m[8]
    };
  };

  /* ---------- IP ---------- */
  const IPV4_CORE = '(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
  const IPV6_CORE = '(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|[0-9A-Fa-f]{1,4}:(?:(?::[0-9A-Fa-f]{1,4}){1,6})|:(?:(?::[0-9A-Fa-f]{1,4}){1,7}|:))';
  const IPV4_FULL = new RegExp('^' + IPV4_CORE + '$');
  const IPV6_FULL = new RegExp('^' + IPV6_CORE + '$');
  const IPV4_G = new RegExp('(?<![\\d.])' + IPV4_CORE + '(?![\\d.])', 'g');
  const IPV6_G = new RegExp('(?<![0-9A-Fa-f:])' + IPV6_CORE + '(?![0-9A-Fa-f:])', 'g');
  const isIP = s => IPV4_FULL.test(s) || IPV6_FULL.test(s);

  /* =====================================================================
   * 一、日志清洗与格式整理（1–12）
   * ===================================================================== */

  /* 1. ANSI 控制符清理 */
  add('logs-ansi-clean', 'dev', 'ANSI 控制符清理',
    '格式：直接粘贴含 ANSI 颜色/光标转义、退格(\\b)或回车覆盖(\\r)的原始日志文本。逐行清除 ANSI 转义与其他控制字符，回车只保留最后一次覆盖后的内容，退格删除前一字符，保留 \\n 与制表符。',
    '\u001b[32m2024-05-01 10:00:00 INFO\u001b[0m 服务启动\n\u001b[31mERROR\u001b[0m 支付失败\n进度 10%\r进度 100%\nabc\b\bXY 完成', {
    '处理': s => {
      const raw = rawKeep(s);
      if (!raw.trim()) fail('请粘贴含 ANSI 控制符的日志文本');
      if (raw.length > MAX_CHARS) fail('输入日志超过 40 万字符，请分批处理');
      const lines = raw.split('\n').map(line => {
        let x = stripAnsi(line);
        const cr = x.lastIndexOf('\r');
        if (cr >= 0) x = x.slice(cr + 1);
        const chars = [];
        for (const ch of x) {
          if (ch === '\b') chars.pop();
          else if (ch === '\t' || (ch >= ' ' && ch !== '\u007f' && !(ch >= '\u0080' && ch <= '\u009f'))) chars.push(ch);
        }
        return chars.join('');
      });
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      const out = lines.join('\n');
      if (!out.trim()) fail('清理后没有可显示的日志内容');
      return emit(out);
    }
  });

  /* 2. 空白与空行规整 */
  add('logs-space-clean', 'dev', '空白与空行规整',
    '格式：粘贴原始日志文本。去除每行首尾空白（含全角空格），把连续多个空行压缩为一个空行，并去掉开头与结尾的空行；不改变行内空格与制表符。',
    '  2024-05-01 10:00:00 INFO 服务启动   \n\n\n  2024-05-01 10:00:01 WARN 磁盘 82%\t\n\n\n\n2024-05-01 10:00:02 ERROR 写入失败  ', {
    '处理': s => {
      const t = rawLog(s, '没有可清理的日志内容');
      const cleaned = t.split('\n').map(line => line.trim());
      const out = [];
      let blank = false;
      for (const line of cleaned) {
        if (!line) {
          if (out.length && !blank) out.push('');
          blank = true;
        } else {
          out.push(line);
          blank = false;
        }
      }
      while (out.length && out[out.length - 1] === '') out.pop();
      const result = out.join('\n');
      if (!result) fail('没有可清理的日志内容');
      return emit(result);
    }
  });

  /* 3. 连续重复日志折叠 */
  add('logs-collapse-repeat', 'dev', '连续重复日志折叠',
    '格式：每行一条日志文本。忽略空行，按去除行尾空白后的整行内容比较；连续相同的日志只保留一条，并在其后标注 [×N]（N>1），非连续重复不合并。',
    '2024-05-01 10:00:01 WARN 连接池等待耗尽\n2024-05-01 10:00:01 WARN 连接池等待耗尽\n2024-05-01 10:00:03 INFO 请求完成\n2024-05-01 10:00:04 ERROR 下游超时\n2024-05-01 10:00:04 ERROR 下游超时\n2024-05-01 10:00:04 ERROR 下游超时\n2024-05-01 10:00:07 INFO 请求完成', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const out = [];
      let prev = null, count = 0;
      const flush = () => {
        if (prev !== null) out.push(prev + (count > 1 ? '  [×' + count + ']' : ''));
      };
      for (const r of rows) {
        const line = r.raw.replace(/[ \t]+$/, '');
        if (line === prev) count++;
        else { flush(); prev = line; count = 1; }
      }
      flush();
      return emit(out);
    }
  });

  /* 4. 堆栈续行合并 */
  add('logs-join-stack', 'dev', '堆栈续行合并',
    '格式：每行一条日志或堆栈行。缩进行、at ...、Caused by:、Suppressed:、... N more、Exception/Error/Throwable 行、Traceback 及 File "..." 行视为上一条日志的续行；忽略空行，用“ ⏎ ”把同一事件的续行合并为单行。',
    '2024-05-01 10:00:01 ERROR 订单创建失败\njava.lang.IllegalStateException: 库存锁定失败\n    at com.acme.OrderService.create(OrderService.java:42)\n    at com.acme.Api.handle(Api.java:18)\nCaused by: java.sql.SQLException: timeout\n    at com.acme.Db.query(Db.java:77)\n\n2024-05-01 10:00:02 INFO 下一步任务开始', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const CONT = /^(?:\s+|at\s|Caused by:|Suppressed:|\.\.\.\s*\d+\s+more\b|Traceback\b|During handling of the above exception|File\s+".*",\s+line\s+\d+|[\w.$]+(?:Exception|Error|Throwable)(?::|$))/;
      const records = [];
      for (const r of rows) {
        const line = r.raw.replace(/[ \t]+$/, '');
        if (CONT.test(line)) {
          if (!records.length) fail('第 ' + r.n + ' 行是堆栈续行，但前面没有日志主行');
          records[records.length - 1].push(line.trim().replace(/\s+/g, ' '));
        } else {
          records.push([line.trim().replace(/\s+/g, ' ')]);
        }
      }
      return emit(records.map(rec => rec.join(' ⏎ ')));
    }
  });

  /* 5. 转义字符还原 */
  add('logs-unescape', 'dev', '转义字符还原',
    '格式：粘贴带字面量转义序列的日志文本。将 \\n 还原为换行、\\t 还原为制表符、\\" 与 \\\' 还原为引号、\\\\ 还原为反斜杠、\\uXXXX 还原为对应 Unicode 字符；其余未知转义保持原样，单次扫描不重复还原。',
    '2024-05-01 10:00:00 INFO msg="{\\"user\\":\\"小明\\",\\"note\\":\\"第一行\\n第二行\\t完成\\"}"\n2024-05-01 10:00:01 INFO code=\\u4e2d\\u6587 keep=\\q slash=\\\\', {
    '处理': s => {
      const t = asText(s);
      if (!t.trim()) fail('请粘贴含转义序列的日志文本');
      if (t.length > MAX_CHARS) fail('输入日志超过 40 万字符，请分批处理');
      const map = { n: '\n', t: '\t', '"': '"', "'": "'", '\\': '\\' };
      const out = t.replace(/\\(u[0-9a-fA-F]{4}|[nt"'\\])/g, (m, g) => {
        if (g[0] === 'u') return String.fromCharCode(parseInt(g.slice(1), 16));
        return map[g];
      });
      if (!out.trim()) fail('还原后没有可显示的日志内容');
      return emit(out);
    }
  });

  /* 6. 超长日志行截断 */
  add('logs-truncate', 'dev', '超长日志行截断',
    '格式：首行输入最大字符数 N（10–500 的整数），其后每行一条日志。超过 N 的行保留前 N−1 个字符并追加一个“…”（省略号计入 N），其余原样；按 Unicode 字符计数，忽略空行。',
    '40\n2024-05-01 10:00:00 INFO 订单创建成功 order=202405010001\n2024-05-01 10:00:01 ERROR 下游支付服务响应超时，已自动重试三次仍未恢复\n2024-05-01 10:00:02 INFO 完成', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入最大长度和日志行');
      const limit = intIn(head, '最大字符数', 10, 500, '最大字符数须为 10 到 500 的整数');
      if (!rows.length) fail('请在最大字符数后粘贴至少一行日志');
      const lines = rows.map(r => {
        const chars = Array.from(r.raw.replace(/[ \t]+$/, ''));
        return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : chars.join('');
      });
      return emit(lines);
    }
  });

  /* 7. 探针与健康检查噪声过滤 */
  add('logs-noise-filter', 'dev', '探针与健康检查噪声过滤',
    '格式：每行一条日志。过滤包含健康检查/探活路径（/health、/healthz、/ready、/readyz、/livez、/ping、/actuator/health）或监控 User-Agent（kube-probe、ELB-HealthChecker、GoogleHC、Consul Health Check、UptimeRobot）的行；只输出保留行，若全部被过滤则说明过滤数量。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/orders HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n10.0.0.8 - - [10/Oct/2024:13:55:37 +0800] "GET /healthz HTTP/1.1" 200 2 "-" "kube-probe/1.28"\n198.51.100.7 - - [10/10/2024:13:55:38 +0800] "GET /ready HTTP/1.1" 200 2 "-" "ELB-HealthChecker/2.0"\n203.0.113.11 - - [10/Oct/2024:13:55:39 +0800] "POST /api/pay HTTP/1.1" 500 128 "-" "Mozilla/5.0"\n192.0.2.20 - - [10/Oct/2024:13:55:40 +0800] "GET /ping HTTP/1.1" 200 0 "-" "curl/8.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const NOISE = /\/(?:healthz?|readyz?|livez?|ping|actuator\/health)(?:[\/?#\s"]|$)|kube-probe|ELB-HealthChecker|GoogleHC|Consul Health Check|UptimeRobot/i;
      const kept = rows.filter(r => !NOISE.test(r.raw)).map(r => r.raw.replace(/[ \t]+$/, ''));
      const noise = rows.length - kept.length;
      if (!kept.length) return emit('已过滤 ' + noise + ' 行探针/健康检查噪声，无剩余日志');
      return emit(kept);
    }
  });

  /* 8. 敏感信息脱敏 */
  add('logs-mask-sensitive', 'dev', '敏感信息脱敏',
    '格式：粘贴原始日志文本。对 password/passwd/pwd/secret/token/access_token/refresh_token/api_key/authorization/cookie/session_id 等键值及 Bearer/Basic 令牌、18 位身份证号、中国大陆手机号、邮箱进行掩码脱敏（行首 Cookie/Set-Cookie 头的整个值替换为 ***）；无可脱敏内容时原样返回。',
    '2024-05-01 10:00:00 INFO 用户 zhang.san@example.com 手机 13812345678 登录，password=Abc123! token="tok_9f8e7d"\n2024-05-01 10:00:01 ERROR Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig 请求失败\n2024-05-01 10:00:02 INFO 身份证 110101199003071234 校验通过', {
    '处理': s => {
      const raw = asText(s);
      if (!raw.trim()) fail('请粘贴日志文本');
      if (raw.length > MAX_CHARS) fail('输入日志超过 40 万字符，请分批处理');
      let out = raw;
      const SENSITIVE_KEYS = 'password|passwd|pwd|secret|client_secret|token|access_token|refresh_token|id_token|api[_-]?key|authorization|cookie|set-cookie|session[_-]?id';
      const keyRe = new RegExp('(^|[^A-Za-z0-9_])(["\']?)(' + SENSITIVE_KEYS + ')\\2(\\s*[:=]\\s*)("(?:\\\\.|[^"])*"|\'(?:\\\\.|[^\'])*\'|(?:Bearer|Basic)\\s+[^\\s,;&}]+|[^\\s,;&}]+)', 'gi');
      out = out.replace(keyRe, (m, lead, quote, key, sep, value) => {
        let masked;
        if ((value[0] === '"' && value[value.length - 1] === '"') || (value[0] === "'" && value[value.length - 1] === "'")) masked = value[0] + '***' + value[0];
        else if (/^(Bearer|Basic)\s+/i.test(value)) masked = /^Bearer/i.test(value) ? 'Bearer ***' : 'Basic ***';
        else masked = '***';
        return lead + quote + key + quote + sep + masked;
      });
      out = out.replace(/^([ \t]*(?:cookie|set-cookie)[ \t]*:[ \t]*).*$/gim, '$1***');
      out = out.replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{6,}=*/g, 'Bearer ***');
      out = out.replace(/(^|\D)(\d{6})(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(\d{3}[\dXx])(?!\d)/g,
        (m, lead, area, tail) => lead + area + '********' + tail);
      out = out.replace(/(^|\D)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, (m, lead, head, tail) => lead + head + '****' + tail);
      out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
        m => m[0] + '***@' + m.slice(m.indexOf('@') + 1));
      if (!out.trim()) fail('脱敏后没有可显示内容');
      return emit(out);
    }
  });

  /* 9. 键值日志转 CSV */
  add('logs-kv-to-csv', 'dev', '键值日志转 CSV',
    '格式：每行一条 key=value 形式的日志（如 ts=... level=info user="张三" msg="登录成功"），值可用双引号包裹并支持 \\" 与 \\\\ 转义；同一行键名不可重复，所有行的键取并集作为 CSV 表头，缺失字段留空，含逗号/引号/换行的值按 CSV 规则转义。',
    'ts=2024-05-01T10:00:00 level=info user="张三" msg="登录成功" latency_ms=32\nts=2024-05-01T10:00:05 level=error user="李四" msg="支付失败, 重试" code=500\nts=2024-05-01T10:00:09 level=warn user="王五" msg="库存不足" latency_ms=41', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 key=value 日志');
      const keyOrder = [], seenKeys = new Set(), parsed = [];
      for (const r of rows) {
        const line = r.raw.trim();
        let i = 0;
        const pairs = new Map();
        while (i < line.length) {
          while (i < line.length && /\s/.test(line[i])) i++;
          if (i >= line.length) break;
          const ks = i;
          while (i < line.length && !/[\s=]/.test(line[i])) i++;
          const key = line.slice(ks, i);
          while (i < line.length && /\s/.test(line[i])) i++;
          if (line[i] !== '=') fail('第 ' + r.n + ' 行字段“' + key + '”后缺少等号（需为 key=value）');
          i++;
          let value = '';
          if (line[i] === '"') {
            i++;
            let closed = false;
            while (i < line.length) {
              const c = line[i++];
              if (c === '"') { closed = true; break; }
              if (c === '\\') {
                if (i >= line.length) fail('第 ' + r.n + ' 行引号值转义不完整');
                const e = line[i++];
                value += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e;
              } else value += c;
            }
            if (!closed) fail('第 ' + r.n + ' 行引号值未闭合');
            if (i < line.length && !/\s/.test(line[i])) fail('第 ' + r.n + ' 行引号值后须为空白');
          } else {
            const vs = i;
            while (i < line.length && !/\s/.test(line[i])) i++;
            value = line.slice(vs, i);
          }
          if (!/^[A-Za-z_\u4e00-\u9fff][\w\u4e00-\u9fff.-]*$/.test(key)) fail('第 ' + r.n + ' 行字段名不合法：“' + key + '”');
          if (pairs.has(key)) fail('第 ' + r.n + ' 行字段重复：' + key);
          pairs.set(key, value);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            keyOrder.push(key);
            if (keyOrder.length > 200) fail('不同字段超过 200 个，请分批处理');
          }
        }
        if (!pairs.size) fail('第 ' + r.n + ' 行没有 key=value 字段');
        parsed.push(pairs);
      }
      const lines = [keyOrder.map(csvCell).join(',')];
      for (const pairs of parsed) lines.push(keyOrder.map(k => csvCell(pairs.has(k) ? pairs.get(k) : '')).join(','));
      return emit(lines);
    }
  });

  /* 10. 日志级别标准化 */
  add('logs-level-normalize', 'dev', '日志级别标准化',
    '格式：每行一条带级别的日志，级别须位于行首（可在日期时间之后），支持 [级别] 或 级别: 的写法。把 warning/warn/wrn、err/severe、crit/critical/panic、debug/dbg、inf/info、中文“调试/信息/警告/错误/致命”等统一为 [TRACE]/[DEBUG]/[INFO]/[WARN]/[ERROR]/[FATAL]；无法识别行首级别时按行号报错。',
    '2024-05-01 10:00:00 warning 磁盘使用率 82%\n[err] 连接数据库失败\nINFO: 服务启动完成\n致命：内存不足，进程退出\n2024-05-01 10:00:05 [dbg] 缓存命中', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴带级别的日志');
      const out = rows.map(r => {
        const t = leadingTime(r.raw);
        let prefix = '', rest = r.raw;
        if (t) {
          prefix = t.raw;
          rest = r.raw.slice(t.raw.length).replace(/^\s+/, '');
        } else rest = r.raw.replace(/^\s+/, '');
        let m, token, body;
        if (rest[0] === '[') {
          m = rest.match(/^\[([A-Za-z\u4e00-\u9fff]+)\]\s*(?:[:：\-|]\s*)?(.*)$/);
          if (!m) fail('第 ' + r.n + ' 行行首未找到可识别的日志级别（示例：[WARN] 信息 或 ERROR: 信息）');
          token = m[1]; body = m[2];
        } else {
          m = rest.match(/^([A-Za-z\u4e00-\u9fff]+)(?=$|[\s:：\-|])\s*(?:[:：\-|]\s*)?(.*)$/);
          if (!m) fail('第 ' + r.n + ' 行行首未找到可识别的日志级别（示例：WARN 信息 或 [ERROR] 信息）');
          token = m[1]; body = m[2];
        }
        const level = levelOfToken(token);
        if (!level) fail('第 ' + r.n + ' 行行首级别无法识别：' + token);
        body = body.trim();
        return (prefix ? prefix + ' ' : '') + '[' + level + ']' + (body ? ' ' + body : '');
      });
      return emit(out);
    }
  });

  /* 11. 按时间排序日志 */
  add('logs-sort-time', 'dev', '按时间排序日志',
    '格式：每行一条日志且行首为时间戳，支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss、ISO 8601（T 分隔、小数秒、Z 或 ±HH:MM 时区）以及可选方括号包裹。按时间升序稳定排序并输出原日志行；无时区时间按字面 UTC 基准，带时区时间换算到 UTC 后比较。',
    '2024-05-01 10:00:05 INFO 第三条到达\n2024-05-01T10:00:01+08:00 INFO 时区换算后最早\n2024-05-01 10:00:03 INFO 第二条\n2024/05/01 10:00:04 INFO 第三条之前\n2024-05-01 02:00:02Z INFO UTC 时间', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴带时间戳的日志');
      const list = rows.map(r => {
        const t = leadingTime(r.raw);
        if (!t) fail('第 ' + r.n + ' 行行首不是可识别的时间戳（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601）');
        return { key: t.key, index: listIndex(r), raw: r.raw.replace(/[ \t]+$/, '') };
      });
      function listIndex(r) { return r.n; }
      list.sort((a, b) => a.key - b.key || a.index - b.index);
      return emit(list.map(x => x.raw));
    }
  });

  /* 12. 异常根因提取 */
  add('logs-root-cause', 'dev', '异常根因提取',
    '格式：粘贴包含异常堆栈的日志，错误块之间用空行分隔。每个块优先取最后一个“Caused by: ...”作为根因；没有 Caused by 时取块内第一条含 XxxException、XxxError、Throwable 的异常行（保留其后消息）。输出每个错误块的根因、来源与错误块统计；普通日志块自动忽略。',
    '2024-05-01 10:00:01 ERROR 订单创建失败\njava.lang.IllegalStateException: 库存锁定失败\n    at com.acme.OrderService.create(OrderService.java:42)\nCaused by: java.sql.SQLException: timeout\n    at com.acme.Db.query(Db.java:77)\n\n2024-05-01 10:00:02 INFO 健康检查正常\n\n2024-05-01 10:00:03 ERROR 支付回调失败\njava.lang.NullPointerException: callback 为空\n    at com.acme.PayCallback.handle(PayCallback.java:19)', {
    '处理': s => {
      const raw = rawLog(s, '请粘贴包含异常堆栈的日志');
      const blocks = raw.split(/\n[ \t]*\n+/).map(b => b.split('\n').map(x => x.trim()).filter(Boolean)).filter(b => b.length);
      const EX_RE = /((?:[A-Za-z_$][\w$]*\.)*(?:[A-Za-z_$][\w$]*(?:Exception|Error|Throwable)|Exception|Error|Throwable))(?![A-Za-z0-9_$])(?::\s*(.*))?/;
      const roots = [];
      for (const block of blocks) {
        let root = null;
        for (let i = block.length - 1; i >= 0; i--) {
          const m = block[i].match(/^Caused by:\s*(.+)$/);
          if (m) { root = { text: m[1].trim(), source: 'Caused by' }; break; }
        }
        if (!root) {
          for (const line of block) {
            const m = line.match(EX_RE);
            if (m) {
              const text = m[1] + (m[2] && m[2].trim() ? ': ' + m[2].trim() : '');
              root = { text, source: '异常行' };
              break;
            }
          }
        }
        if (root) roots.push(root);
      }
      if (!roots.length) fail('未找到异常根因：每个错误块需包含 Exception/Error/Throwable 行或 Caused by 行');
      if (blocks.length > MAX_LINES) fail('错误块过多，请分批处理');
      const lines = ['共识别 ' + roots.length + ' 个错误块（输入 ' + blocks.length + ' 个块，普通日志块已忽略）'];
      roots.slice(0, 50).forEach((r, i) => lines.push('根因 ' + (i + 1) + '（来自 ' + r.source + '）：' + r.text));
      if (roots.length > 50) lines.push('……其余 ' + (roots.length - 50) + ' 个根因未展示');
      return emit(lines);
    }
  });

  /* =====================================================================
   * 二、结构化日志与访问日志统计（13–17）
   * ===================================================================== */

  /* 13. Nginx 组合日志概览 */
  add('logs-nginx-summary', 'dev', 'Nginx 组合日志概览',
    '格式：每行一条标准 Nginx combined 日志（$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "$http_referer" "$http_user_agent"）。统计请求总数、独立 IP、响应体总量与均值、状态分类、错误率、请求方法分布及访问最多的前 5 个路径（不含查询串）。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/orders?id=42 HTTP/1.1" 200 512 "-" "Mozilla/5.0 订单客户端"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET /api/orders?id=43 HTTP/1.1" 200 640 "https://example.com/" "curl/8.0"\n203.0.113.10 - - [10/Oct/2024:13:55:38 +0800] "POST /api/pay HTTP/1.1" 500 128 "-" "Mozilla/5.0"\n198.51.100.7 - - [10/Oct/2024:13:55:39 +0800] "GET /index.html HTTP/1.1" 200 2048 "-" "Mozilla/5.0"\n198.51.100.7 - - [10/Oct/2024:13:55:40 +0800] "GET /old HTTP/1.1" 301 0 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:41 +0800] "GET /missing HTTP/1.1" 404 256 "-" "curl/8.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const parsed = rows.map(r => {
        const x = parseNginx(r.raw, r.n);
        if (!x.method || !x.path) fail('第 ' + r.n + ' 行请求行无法解析，应为 "METHOD /path HTTP/1.1"');
        return x;
      });
      const total = parsed.length;
      const bytes = sum(parsed.map(x => x.bytes));
      const ips = new Set(parsed.map(x => x.ip));
      const classes = [0, 0, 0, 0, 0];
      parsed.forEach(x => classes[Math.floor(x.status / 100) - 1]++);
      const methods = new Map(), paths = new Map();
      parsed.forEach(x => {
        methods.set(x.method, (methods.get(x.method) || 0) + 1);
        paths.set(x.path, (paths.get(x.path) || 0) + 1);
      });
      const methodList = [...methods.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const pathList = [...paths.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const errors = classes[3] + classes[4];
      const lines = [
        '请求总数：' + total + '；独立客户端 IP：' + ips.size,
        '响应体总量：' + fmtInt(bytes) + ' 字节（' + bytesFmt(bytes) + '）；平均每请求：' + fmt(bytes / total) + ' 字节（' + bytesFmt(bytes / total) + '）',
        '状态分类：' + classes.map((c, i) => (i + 1) + 'xx ' + c + '（' + pct(c / total) + '）').join('；'),
        '错误率（4xx+5xx）：' + pct(errors / total) + '（' + errors + ' / ' + total + '）',
        '请求方法：' + methodList.map(x => x[0] + ' ' + x[1] + ' 次').join('，') + '；最常见方法：' + methodList[0][0],
        '访问最多路径 Top ' + Math.min(5, pathList.length) + '（已去除查询串）：'
      ];
      pathList.slice(0, 5).forEach((x, i) => lines.push('  ' + (i + 1) + '. ' + x[0] + '：' + x[1] + ' 次（' + pct(x[1] / total) + '）'));
      if (pathList.length > 5) lines.push('  其余 ' + (pathList.length - 5) + ' 个路径未展示');
      return emit(lines);
    }
  });

  /* 14. JSONL 接口访问日志统计 */
  add('logs-json-api', 'dev', 'JSONL 接口访问日志统计',
    '格式：每行一个 JSON 对象，必填 path（非空字符串）、status（100–599 整数）、latency_ms（非负数字），可选 method（字符串）。按 path 分组输出请求数、错误数（status≥400）、错误率、平均延迟、P95 延迟（最近秩法）和最大延迟；并汇总整体错误率、平均延迟与 P95，最多展示前 20 个路径。',
    '{"method":"GET","path":"/api/orders","status":200,"latency_ms":35}\n{"method":"GET","path":"/api/orders","status":200,"latency_ms":42}\n{"method":"GET","path":"/api/orders","status":500,"latency_ms":120}\n{"method":"POST","path":"/api/pay","status":200,"latency_ms":95}\n{"method":"POST","path":"/api/pay","status":200,"latency_ms":130}\n{"method":"GET","path":"/api/users","status":404,"latency_ms":18}', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 JSONL 访问日志');
      const methods = new Map(), groups = new Map(), allLat = [];
      for (const r of rows) {
        let obj;
        try { obj = JSON.parse(r.raw); } catch (e) { fail('第 ' + r.n + ' 行不是有效 JSON'); }
        if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) fail('第 ' + r.n + ' 行须为 JSON 对象');
        if (typeof obj.path !== 'string' || !obj.path.trim()) fail('第 ' + r.n + ' 行缺少非空字符串字段 path');
        if (typeof obj.status !== 'number' || !Number.isInteger(obj.status) || obj.status < 100 || obj.status > 599) fail('第 ' + r.n + ' 行 status 须为 100–599 的整数');
        if (typeof obj.latency_ms !== 'number' || !Number.isFinite(obj.latency_ms) || obj.latency_ms < 0) fail('第 ' + r.n + ' 行 latency_ms 须为非负数字');
        if (obj.method !== undefined) {
          if (typeof obj.method !== 'string' || !obj.method.trim()) fail('第 ' + r.n + ' 行 method 若填写须为非空字符串');
          const mth = obj.method.trim().toUpperCase();
          methods.set(mth, (methods.get(mth) || 0) + 1);
        }
        const path = obj.path.trim();
        if (!groups.has(path)) groups.set(path, { total: 0, errors: 0, lats: [] });
        const g = groups.get(path);
        g.total++;
        if (obj.status >= 400) g.errors++;
        g.lats.push(obj.latency_ms);
        allLat.push(obj.latency_ms);
      }
      const total = rows.length;
      const totalErrors = sum([...groups.values()].map(g => g.errors));
      const sortedAll = sortNum(allLat);
      const list = [...groups.entries()].map(([path, g]) => {
        const sorted = sortNum(g.lats);
        return { path, total: g.total, errors: g.errors, avg: mean(g.lats), p95: percentile(sorted, 95), max: sorted[sorted.length - 1] };
      }).sort((a, b) => b.total - a.total || a.path.localeCompare(b.path));
      const lines = [
        '请求总数：' + total + '；路径数：' + list.length + '；整体错误率（status≥400）：' + pct(totalErrors / total) + '（' + totalErrors + ' / ' + total + '）',
        '整体延迟：平均 ' + fmt(mean(allLat)) + ' ms，P95 ' + fmt(percentile(sortedAll, 95)) + ' ms（最近秩法），最大 ' + fmt(sortedAll[sortedAll.length - 1]) + ' ms' +
          (methods.size ? '；方法分布：' + [...methods.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(x => x[0] + ' ' + x[1]).join('，') : '')
      ];
      list.slice(0, 20).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.path + '：请求 ' + x.total + '（' + pct(x.total / total) + '），错误 ' + x.errors + '（' + pct(x.errors / x.total) + '），平均 ' + fmt(x.avg) + ' ms，P95 ' + fmt(x.p95) + ' ms，最大 ' + fmt(x.max) + ' ms');
      });
      if (list.length > 20) lines.push('……其余 ' + (list.length - 20) + ' 个路径未展示');
      const worst = list.slice().sort((a, b) => b.p95 - a.p95 || a.path.localeCompare(b.path))[0];
      lines.push('P95 最高路径：' + worst.path + '（' + fmt(worst.p95) + ' ms）');
      return emit(lines);
    }
  });

  /* 15. CSV 日志按服务汇总 */
  add('logs-csv-service', 'dev', 'CSV 日志按服务汇总',
    '格式：首行 CSV 表头须含 service 和 level 两列（如 time,service,level,message），其后每行一条日志；支持带引号、逗号和双引号转义的 CSV 字段。按 service 汇总日志量、ERROR/FATAL 数、WARN 数、错误率与占比，并输出整体级别分布；level 支持 DEBUG/INFO/WARN/ERROR/FATAL 及常见别名，其余归入“其他”。',
    'time,service,level,message\n2024-05-01T10:00:00,order,INFO,创建订单\n2024-05-01T10:00:03,order,ERROR,库存扣减失败\n2024-05-01T10:00:05,pay,WARN,重试支付\n2024-05-01T10:00:08,pay,ERROR,"支付失败, 已记录"\n2024-05-01T10:00:10,user,INFO,"用户登录"\n2024-05-01T10:00:12,order,ERROR,数据库超时', {
    '处理': s => {
      const text = rawLog(s, '请粘贴带表头的 CSV 日志');
      const records = parseCsvRecords(text);
      if (records.length < 2) fail('CSV 至少需要一行表头和一行日志数据');
      const header = records[0].cells.map(x => x.trim());
      if (header.some(x => !x)) fail('CSV 表头存在空列名');
      const lower = header.map(x => x.toLowerCase());
      if (new Set(lower).size !== lower.length) fail('CSV 表头列名不能重复');
      const si = lower.indexOf('service'), li = lower.indexOf('level');
      if (si < 0 || li < 0) fail('CSV 表头须包含 service 和 level 两列（如 time,service,level,message）');
      const services = new Map(), levels = new Map();
      let total = 0, totalErrors = 0, totalWarns = 0;
      for (const rec of records.slice(1)) {
        if (rec.cells.length !== header.length) fail('第 ' + rec.line + ' 行有 ' + rec.cells.length + ' 列，与表头的 ' + header.length + ' 列不一致');
        const service = rec.cells[si].trim();
        const rawLevel = rec.cells[li].trim();
        if (!service) fail('第 ' + rec.line + ' 行 service 不能为空');
        if (!rawLevel) fail('第 ' + rec.line + ' 行 level 不能为空');
        const level = levelOfToken(rawLevel) || '其他';
        if (!services.has(service)) services.set(service, { total: 0, errors: 0, warns: 0 });
        const sv = services.get(service);
        sv.total++;
        if (level === 'ERROR' || level === 'FATAL') { sv.errors++; totalErrors++; }
        if (level === 'WARN') { sv.warns++; totalWarns++; }
        levels.set(level, (levels.get(level) || 0) + 1);
        total++;
      }
      if (!total) fail('CSV 中没有日志数据行');
      const list = [...services.entries()].map(([service, v]) => ({ service, total: v.total, errors: v.errors, warns: v.warns, rate: v.errors / v.total }))
        .sort((a, b) => b.total - a.total || a.service.localeCompare(b.service));
      const worst = list.slice().sort((a, b) => b.rate - a.rate || b.errors - a.errors || a.service.localeCompare(b.service))[0];
      const levelOrder = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL', '其他'];
      const lines = [
        '日志总数：' + total + '；服务数：' + list.length + '；整体错误率（ERROR+FATAL）：' + pct(totalErrors / total) + '；WARN 占比：' + pct(totalWarns / total),
        '级别分布：' + levelOrder.filter(k => levels.has(k)).map(k => k + ' ' + levels.get(k) + '（' + pct(levels.get(k) / total) + '）').join('；'),
        '服务明细（按日志量降序）：'
      ];
      list.forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.service + '：' + x.total + ' 条（' + pct(x.total / total) + '），ERROR/FATAL ' + x.errors + ' 条，WARN ' + x.warns + ' 条，错误率 ' + pct(x.rate));
      });
      lines.push('错误率最高服务：' + worst.service + '（' + pct(worst.rate) + '，' + worst.errors + ' / ' + worst.total + '）');
      return emit(lines);
    }
  });

  /* 16. Syslog 主机与程序统计 */
  add('logs-syslog-summary', 'dev', 'Syslog 主机与程序统计',
    '格式：每行一条标准 BSD Syslog，如 Oct 10 12:00:01 web01 nginx[1234]: 消息（月份为 Jan–Dec，主机与程序名不含空格，PID 可省略）。统计日志总数、主机数与程序数、各主机日志量占比，以及程序日志量排行（最多前 5 个）。',
    'Oct 10 12:00:01 web01 nginx[1234]: GET /api/orders 200\nOct 10 12:00:02 web01 nginx[1234]: GET /health 200\nOct 10 12:00:03 web01 nginx[1234]: POST /api/pay 500\nOct 10 12:00:04 web01 sshd[567]: Accepted publickey for deploy\nOct 10 12:00:05 db01 postgres[901]: checkpoint complete\nOct 10 12:00:07 cache01 redis[77]: background save done\nOct 10 12:00:09 web01 kernel: TCP: Possible SYN flooding', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Syslog 日志');
      const MONTH_DAYS = { Jan: 31, Feb: 29, Mar: 31, Apr: 30, May: 31, Jun: 30, Jul: 31, Aug: 31, Sep: 30, Oct: 31, Nov: 30, Dec: 31 };
      const hosts = new Map(), programs = new Map();
      for (const r of rows) {
        const m = r.raw.trim().match(/^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\S+)\s+([^\s:\[]+)(?:\[(\d+)\])?:\s?(.*)$/);
        const ok = m && Object.hasOwn(MONTH_DAYS, m[1]) && Number(m[2]) >= 1 && Number(m[2]) <= MONTH_DAYS[m[1]] &&
          Number(m[3]) <= 23 && Number(m[4]) <= 59 && Number(m[5]) <= 59;
        if (!ok) fail('第 ' + r.n + ' 行不是标准 Syslog 格式（例：Oct 10 12:00:01 host app[123]: 消息）');
        const host = m[6], program = m[7];
        hosts.set(host, (hosts.get(host) || 0) + 1);
        programs.set(program, (programs.get(program) || 0) + 1);
      }
      const total = rows.length;
      const hostList = [...hosts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const progList = [...programs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const lines = [
        '日志总数：' + total + '；主机数：' + hostList.length + '；程序数：' + progList.length,
        '主机分布（按日志量降序）：'
      ];
      hostList.forEach(([name, c], i) => lines.push('  ' + (i + 1) + '. ' + name + '：' + c + ' 条（' + pct(c / total) + '）'));
      lines.push('最活跃主机：' + hostList[0][0] + '（' + pct(hostList[0][1] / total) + '）');
      lines.push('程序日志量 Top ' + Math.min(5, progList.length) + '：');
      progList.slice(0, 5).forEach(([name, c], i) => lines.push('  ' + (i + 1) + '. ' + name + '：' + c + ' 条（' + pct(c / total) + '）'));
      if (progList.length > 5) lines.push('  其余 ' + (progList.length - 5) + ' 个程序未展示');
      lines.push('最活跃程序：' + progList[0][0] + '（' + pct(progList[0][1] / total) + '）');
      return emit(lines);
    }
  });

  /* 17. TraceId 调用链耗时归并 */
  add('logs-trace-summary', 'dev', 'TraceId 调用链耗时归并',
    '格式：每行“traceId 服务名 耗时ms”，traceId 与服务名不含空格，耗时为非负毫秒。按 traceId 汇总 span 数、耗时合计、最长单 span、覆盖服务数及涉及服务；按 span 耗时合计降序列出最慢前 10 条链路，并按服务汇总调用次数、总耗时、平均耗时与耗时占比（前 10 个服务）。',
    'trace-a OrderService 120\ntrace-a Db.query 85\ntrace-a Cache.get 8\ntrace-b OrderService 45\ntrace-b Db.query 30\ntrace-c SearchService 210\ntrace-c SearchService 190\ntrace-c Cache.get 15', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴调用链日志');
      const traces = new Map(), services = new Map();
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“traceId 服务名 耗时ms”');
        const traceId = f[0], service = f[1], dur = nonneg(f[2], '第 ' + r.n + ' 行耗时');
        if (!traces.has(traceId)) traces.set(traceId, { spans: 0, total: 0, max: 0, maxService: '', services: new Set() });
        const tr = traces.get(traceId);
        tr.spans++; tr.total += dur; tr.services.add(service);
        if (dur > tr.max || tr.spans === 1) { tr.max = dur; tr.maxService = service; }
        if (!services.has(service)) services.set(service, { calls: 0, total: 0 });
        const sv = services.get(service);
        sv.calls++; sv.total += dur;
      }
      const totalSpans = rows.length, totalTime = sum([...services.values()].map(x => x.total));
      const traceList = [...traces.entries()].map(([id, v]) => ({ id, spans: v.spans, total: v.total, max: v.max, maxService: v.maxService, serviceCount: v.services.size, services: [...v.services] }))
        .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
      const svcList = [...services.entries()].map(([name, v]) => ({ name, calls: v.calls, total: v.total, avg: v.total / v.calls, share: v.total / totalTime }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      const lines = [
        '链路数：' + traceList.length + '；span 总数：' + totalSpans + '；平均每链路 span 数：' + fmt(totalSpans / traceList.length) + '；span 耗时合计：' + fmt(totalTime) + ' ms',
        '最慢链路 Top ' + Math.min(10, traceList.length) + '（按 span 耗时合计降序）：'
      ];
      traceList.slice(0, 10).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.id + '：合计 ' + fmt(x.total) + ' ms，span ' + x.spans + ' 个，覆盖服务 ' + x.serviceCount + ' 个，最长 span ' + fmt(x.max) + ' ms（' + x.maxService + '），涉及 ' + x.services.join('、'));
      });
      if (traceList.length > 10) lines.push('……其余 ' + (traceList.length - 10) + ' 条链路未展示');
      lines.push('服务耗时 Top ' + Math.min(10, svcList.length) + '（服务名 | 调用次数 | 总耗时 | 平均耗时 | 耗时占比）：');
      svcList.slice(0, 10).forEach((x, i) => lines.push((i + 1) + '. ' + x.name + ' | ' + x.calls + ' 次 | ' + fmt(x.total) + ' ms | ' + fmt(x.avg) + ' ms | ' + pct(x.share)));
      if (svcList.length > 10) lines.push('……其余 ' + (svcList.length - 10) + ' 个服务未展示');
      lines.push('耗时最高服务：' + svcList[0].name + '（占总 span 耗时 ' + pct(svcList[0].share) + '）');
      return emit(lines);
    }
  });

  /* =====================================================================
   * 三、通用日志事件统计（18–40）
   * ===================================================================== */

  /* 18. 日志级别计数与占比 */
  add('logs-level-count', 'dev', '日志级别计数与占比',
    '格式：每行一条日志。识别行首级别词（可位于日期时间之后）或行内 [级别] 标记：TRACE/DEBUG/INFO/WARN/WARNING/ERROR/FATAL/CRITICAL/CRIT 及常见缩写；识别不到级别的行计入“未识别”。输出各标准级别计数、占比、未识别行数、主导级别与错误及以上（ERROR+FATAL）占比。',
    '2024-05-01 10:00:00 INFO 服务启动\n2024-05-01 10:00:01 DEBUG 加载配置\n2024-05-01 10:00:02 WARN 磁盘使用率 82%\n[ERROR] 2024-05-01 10:00:03 支付失败\n2024-05-01 10:00:04 ERROR 重试支付\n2024-05-01 10:00:05 FATAL 数据库不可用\n无级别前缀的普通日志行\n2024-05-01 10:00:06 普通消息', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const counts = new Map();
      LEVEL_ORDER.forEach(k => counts.set(k, 0));
      let unknown = 0;
      for (const r of rows) {
        const lv = detectLevel(r.raw);
        if (lv) counts.set(lv, counts.get(lv) + 1);
        else unknown++;
      }
      const recognized = rows.length - unknown;
      if (!recognized) fail('未识别到日志级别，请使用 [INFO]、WARN 或 ERROR 等标记');
      const total = rows.length;
      const errPlus = counts.get('ERROR') + counts.get('FATAL');
      const entries = LEVEL_ORDER.map(k => [k, counts.get(k)]).concat([['未识别', unknown]]);
      const orderOf = k => k === '未识别' ? LEVEL_ORDER.length : LEVEL_ORDER.indexOf(k);
      const dominant = entries.slice().sort((a, b) => b[1] - a[1] || orderOf(a[0]) - orderOf(b[0]))[0];
      const lines = ['日志总数：' + total + '；已识别级别：' + recognized + '；未识别：' + unknown];
      entries.forEach(([k, c]) => lines.push(k + '：' + c + ' 条（' + pct(c / total) + '）'));
      lines.push('主导级别：' + (dominant[1] === 0 ? '无' : dominant[0] + '（' + dominant[1] + ' 条，' + pct(dominant[1] / total) + '）'));
      lines.push('错误及以上（ERROR+FATAL）：' + errPlus + ' 条，占全部日志 ' + pct(errPlus / total) + '，占已识别日志 ' + pct(errPlus / recognized));
      return emit(lines);
    }
  });

  /* 19. 按小时访问量分布 */
  add('logs-hourly', 'dev', '按小时访问量分布',
    '格式：每行一条以时间戳开头的日志，时间戳支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601（可带小数秒与时区）。按日志中书写的小时（0–23 时，不做时区换算）统计各小时日志量，输出 24 小时条形分布、峰值小时与零日志小时数。',
    '2024-05-01 09:15:00 INFO 用户登录\n2024-05-01 09:45:00 INFO 查询订单\n2024-05-01 10:05:00 INFO 创建订单\n2024-05-01 14:30:00 WARN 支付重试\n2024-05-01 14:31:00 INFO 支付成功\n2024-05-01 14:45:00 ERROR 库存不足\n2024-05-01 22:10:00 INFO 日终对账', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴带时间戳的日志');
      const counts = new Array(24).fill(0);
      for (const r of rows) {
        const t = leadingTime(r.raw);
        if (!t) fail('第 ' + r.n + ' 行行首不是可识别的时间戳（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601）');
        counts[t.h]++;
      }
      const total = rows.length, max = Math.max(...counts);
      let peak = 0;
      for (let i = 1; i < 24; i++) if (counts[i] > counts[peak]) peak = i;
      const zeroHours = counts.filter(c => c === 0).length;
      const lines = ['日志总数：' + total + '；峰值小时：' + pad2(peak) + ' 时（' + counts[peak] + ' 条，' + pct(counts[peak] / total) + '）；零日志小时数：' + zeroHours];
      for (let h = 0; h < 24; h++) {
        const bar = counts[h] ? '█'.repeat(Math.max(1, Math.round(counts[h] / max * 20))) : '';
        lines.push(pad2(h) + ' 时 | ' + bar.padEnd(20, ' ') + ' ' + String(counts[h]).padStart(5, ' ') + ' 条  ' + pct(counts[h] / total, 1));
      }
      return emit(lines);
    }
  });

  /* 20. 星期×时段热力分布 */
  add('logs-heatmap', 'dev', '星期×时段热力分布',
    '格式：每行一条以时间戳开头的日志（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss、ISO 8601）。按日志书写的日期求星期（周一至周日），把一天分为 00–04、04–08、08–12、12–16、16–20、20–24 六个时段，统计 7×6 矩阵并找出峰值时段与活跃时段数。',
    '2024-05-06 09:10:00 INFO 周一上午请求\n2024-05-06 10:20:00 INFO 周一上午请求\n2024-05-07 14:05:00 INFO 周二下午请求\n2024-05-08 10:15:00 INFO 周三上午请求\n2024-05-08 20:30:00 INFO 周三晚上请求\n2024-05-08 21:10:00 INFO 周三晚上请求\n2024-05-11 21:05:00 INFO 周六晚上请求\n2024-05-12 10:05:00 INFO 周日上午请求', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴带时间戳的日志');
      const matrix = Array.from({ length: 7 }, () => new Array(6).fill(0));
      for (const r of rows) {
        const t = leadingTime(r.raw);
        if (!t) fail('第 ' + r.n + ' 行行首不是可识别的时间戳（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601）');
        const dow = new Date(Date.UTC(t.y, t.mo - 1, t.d)).getUTCDay();
        matrix[dow][Math.floor(t.h / 4)]++;
      }
      const cells = [];
      for (let d = 0; d < 7; d++) for (let s = 0; s < 6; s++) if (matrix[d][s] > 0) cells.push({ d, s, c: matrix[d][s] });
      cells.sort((a, b) => b.c - a.c || a.d - b.d || a.s - b.s);
      const total = rows.length, peak = cells[0];
      const lines = [
        '日志总数：' + total + '；活跃时段：' + cells.length + ' / 42；峰值时段：' + WEEK_NAMES[peak.d] + ' ' + SLOT_NAMES[peak.s] + '（' + peak.c + ' 条，' + pct(peak.c / total) + '）',
        '星期 \\ 时段\t' + SLOT_NAMES.join('\t') + '\t合计'
      ];
      for (let d = 0; d < 7; d++) lines.push(WEEK_NAMES[d] + '\t' + matrix[d].join('\t') + '\t' + sum(matrix[d]));
      lines.push('次高峰时段：' + cells.slice(1, 4).map(x => WEEK_NAMES[x.d] + ' ' + SLOT_NAMES[x.s] + '（' + x.c + ' 条）').join('；'));
      return emit(lines);
    }
  });

  /* 21. 日志模板聚类 */
  add('logs-template-mining', 'dev', '日志模板聚类',
    '格式：每行一条日志文本。把引号字符串替换为 <STR>，日期时间替换为 <TIME>，UUID 替换为 <UUID>，IPv4 替换为 <IP>，0x 十六进制替换为 <HEX>，其余数字替换为 <N>，压缩空白后作为模板；按出现次数降序列出前 10 个模板及占比，并给出模板总数。',
    '2024-05-01 10:00:01 INFO 用户 1001 登录成功，耗时 35ms\n2024-05-01 10:00:03 INFO 用户 1002 登录成功，耗时 41ms\n2024-05-01 10:00:05 ERROR 订单 A-9081 支付失败：超时\n2024-05-01 10:00:07 ERROR 订单 A-9082 支付失败：超时\n2024-05-01 10:00:09 WARN 库存不足：SKU-778 剩余 3 件', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const counts = new Map();
      for (const r of rows) {
        let x = stripAnsi(r.raw).trim();
        x = x.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '<STR>');
        x = x.replace(/\d{4}[-\/]\d{1,2}[-\/]\d{1,2}[T ]\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, '<TIME>');
        x = x.replace(/\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?/g, '<TIME>');
        x = x.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>');
        x = x.replace(/(?:\d{1,3}\.){3}\d{1,3}/g, '<IP>');
        x = x.replace(/0x[0-9a-f]+/gi, '<HEX>');
        x = x.replace(/\d+(?:\.\d+)?/g, '<N>');
        x = x.replace(/\s+/g, ' ').trim();
        const tpl = x || '<空>';
        counts.set(tpl, (counts.get(tpl) || 0) + 1);
      }
      const total = rows.length;
      const list = [...counts.entries()].map(([tpl, c]) => ({ tpl, c })).sort((a, b) => b.c - a.c || a.tpl.localeCompare(b.tpl));
      const top = list.slice(0, 10), topHits = sum(top.map(x => x.c));
      const lines = [
        '日志总数：' + total + '；不同模板数：' + list.length + '；Top ' + top.length + ' 模板覆盖 ' + pct(topHits / total) + ' 的日志',
        '模板排行（出现次数降序）：'
      ];
      top.forEach((x, i) => lines.push((i + 1) + '. ' + x.c + ' 次（' + pct(x.c / total) + '）  ' + truncText(x.tpl, 100)));
      if (list.length > top.length) lines.push('……其余 ' + (list.length - top.length) + ' 个模板共 ' + (total - topHits) + ' 条日志未展示');
      lines.push('最高频模板占比：' + pct(list[0].c / total) + '（' + list[0].c + ' 条）');
      return emit(lines);
    }
  });

  /* 22. 异常类型排行 */
  add('logs-exception-top', 'dev', '异常类型排行',
    '格式：每行一条日志文本。提取以 Exception、Error 或 Throwable 结尾的异常类型名（可带包名，如 java.lang.NullPointerException、TimeoutError、com.acme.PaymentException）；同一行重复出现只计 1 次。按出现行数降序列出前 15 类、占比、首次出现行号；无匹配时报错。',
    '2024-05-01 10:00:01 ERROR java.lang.NullPointerException: userId 为空\n    at com.acme.UserService.load(UserService.java:88)\n2024-05-01 10:00:02 ERROR java.net.SocketTimeoutException: Read timed out\n2024-05-01 10:00:03 WARN com.acme.PaymentException: 支付渠道超时\n2024-05-01 10:00:04 ERROR java.net.SocketTimeoutException: Read timed out\n2024-05-01 10:00:05 ERROR TimeoutError: 下游响应超时', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴包含异常名的日志');
      const EX_G = /(?:[A-Za-z_$][\w$]*\.)*(?:[A-Za-z_$][\w$]*(?:Exception|Error|Throwable)|Exception|Error|Throwable)\b/g;
      const map = new Map();
      let hitLines = 0, totalHits = 0;
      for (const r of rows) {
        const clean = stripAnsi(r.raw);
        const matches = clean.match(EX_G) || [];
        if (!matches.length) continue;
        hitLines++;
        const uniq = new Set(matches);
        for (const name of uniq) {
          if (!map.has(name)) map.set(name, { name, count: 0, first: r.n });
          const it = map.get(name);
          it.count++; totalHits++;
        }
      }
      if (!map.size) fail('未识别到异常类型（需以 Exception、Error 或 Throwable 结尾，如 NullPointerException、TimeoutError）');
      const list = [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      const lines = [
        '识别异常的行数：' + hitLines + ' / ' + rows.length + '；异常类型数：' + list.length + '；类型命中合计：' + totalHits + ' 次（同类型同行去重）',
        '异常类型排行（最多前 15 类）：'
      ];
      list.slice(0, 15).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.name + '：' + x.count + ' 行（' + pct(x.count / totalHits) + '），首次出现于第 ' + x.first + ' 行');
      });
      if (list.length > 15) lines.push('……其余 ' + (list.length - 15) + ' 类异常未展示');
      lines.push('最常见异常：' + list[0].name + '（' + list[0].count + ' 行）');
      return emit(lines);
    }
  });

  /* 23. 多关键词命中统计 */
  add('logs-keyword-count', 'dev', '多关键词命中统计',
    '格式：首行输入关键词列表（用英文或中文逗号分隔，最多 20 个，不可重复），其后每行一条日志。不区分大小写统计每个关键词的出现次数（同词不重叠计数）与命中行数，按出现次数降序输出次数、命中行数、行命中率与占全部命中的比例。',
    '超时,失败,error\n2024-05-01 10:00:01 ERROR 请求超时，超时时间 3s\n2024-05-01 10:00:02 WARN 重试失败 error=timeout\n2024-05-01 10:00:03 INFO 请求成功\n2024-05-01 10:00:04 ERROR 支付失败：下游超时', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入关键词行和日志');
      const parts = head.split(/[,，]/);
      const keywords = [];
      if (parts.some(p => !p.trim())) fail('关键词列表含空项，请检查逗号分隔');
      for (const p of parts) {
        const k = p.trim();
        if (!k) fail('关键词不能为空');
        if (keywords.some(x => x.toLowerCase() === k.toLowerCase())) fail('关键词重复：' + k);
        keywords.push(k);
      }
      if (!keywords.length) fail('关键词列表不能为空');
      if (keywords.length > 20) fail('关键词最多 20 个，请分批处理');
      if (!rows.length) fail('请在关键词行后粘贴至少一行日志');
      const lowerLines = rows.map(r => r.raw.toLowerCase());
      const stats = keywords.map(k => {
        const needle = k.toLowerCase();
        let occurrences = 0, lineHits = 0;
        for (const line of lowerLines) {
          let idx = 0, hit = false;
          while ((idx = line.indexOf(needle, idx)) !== -1) { occurrences++; hit = true; idx += needle.length; }
          if (hit) lineHits++;
        }
        return { k, occurrences, lineHits };
      });
      const totalHits = sum(stats.map(x => x.occurrences));
      const sorted = stats.slice().sort((a, b) => b.occurrences - a.occurrences || a.k.localeCompare(b.k));
      const lines = [
        '日志行数：' + rows.length + '；关键词数：' + keywords.length + '；总命中次数：' + totalHits + '（不区分大小写）'
      ];
      sorted.forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.k + '：出现 ' + x.occurrences + ' 次，命中 ' + x.lineHits + ' 行（行命中率 ' + pct(x.lineHits / rows.length) + '），占全部命中的 ' + (totalHits === 0 ? '0%（无命中）' : pct(x.occurrences / totalHits)) + '');
      });
      lines.push(totalHits === 0 ? '结论：所有关键词均未命中' : '命中最多：' + sorted[0].k + '（' + sorted[0].occurrences + ' 次）');
      return emit(lines);
    }
  });

  /* 24. IP 频次排行 */
  add('logs-ip-top', 'dev', 'IP 频次排行',
    '格式：每行一条日志文本。提取其中的合法 IPv4 与 IPv6 地址（忽略端口与 CIDR 后缀，同一 IP 在一行内多次出现只计 1 次），统计各 IP 的命中行数、占全部 IP 命中次数的比例及占日志总行数的比例；无 IP 时报错。',
    '2024-05-01 10:00:01 INFO 客户端 203.0.113.5 请求 /api/orders\n2024-05-01 10:00:02 WARN 客户端 203.0.113.5 重试\n2024-05-01 10:00:03 INFO 客户端 198.51.100.7:52341 请求 /api/home\n2024-05-01 10:00:04 INFO 代理 2001:db8::1 转发请求\n2024-05-01 10:00:05 INFO 客户端 203.0.113.5 与 198.51.100.7 同时出现\n2024-05-01 10:00:06 INFO 无地址健康检查', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日志文本');
      const map = new Map();
      let hitLines = 0, totalHits = 0;
      for (const r of rows) {
        const line = stripAnsi(r.raw);
        const set = new Set();
        const v4 = line.match(IPV4_G) || [];
        const v6 = line.match(IPV6_G) || [];
        v4.forEach(ip => set.add(ip));
        v6.forEach(ip => { if (ip !== '::' || IPV6_FULL.test(ip)) set.add(ip); });
        if (!set.size) continue;
        hitLines++;
        for (const ip of set) { map.set(ip, (map.get(ip) || 0) + 1); totalHits++; }
      }
      if (!map.size) fail('未在日志中识别到合法 IPv4 或 IPv6 地址');
      const list = [...map.entries()].map(([ip, count]) => ({ ip, count })).sort((a, b) => b.count - a.count || a.ip.localeCompare(b.ip));
      const lines = [
        '日志行数：' + rows.length + '；含 IP 的行数：' + hitLines + '；不同 IP 数：' + list.length + '；IP 命中合计：' + totalHits + ' 次（同 IP 同行只计 1 次）',
        'IP 排行（最多前 10 个）：'
      ];
      list.slice(0, 10).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.ip + '：命中 ' + x.count + ' 行，占 IP 命中 ' + pct(x.count / totalHits) + '，占全部日志行 ' + pct(x.count / rows.length));
      });
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个 IP 未展示');
      lines.push('出现最多：' + list[0].ip + '（' + list[0].count + ' 行）');
      return emit(lines);
    }
  });

  /* 25. 登录失败来源与成功率 */
  add('logs-failed-login', 'dev', '登录失败来源与成功率',
    '格式：首行输入告警阈值 N（正整数，同一 IP 失败次数 ≥N 标记告警），其后每行“时间 IP 结果”，时间不含空格（如 2024-05-01T10:00:01 或 10/13 位 Unix 时间戳），结果支持 成功/失败/success/fail/ok。统计总尝试、成功率、各 IP 成功/失败数与失败占比，按失败次数降序列出来源（最多 20 个）。',
    '3\n2024-05-01T10:00:01 203.0.113.5 失败\n2024-05-01T10:00:05 203.0.113.5 失败\n2024-05-01T10:00:09 203.0.113.5 失败\n2024-05-01T10:00:13 203.0.113.5 成功\n2024-05-01T10:00:17 198.51.100.7 失败\n2024-05-01T10:00:21 198.51.100.7 失败\n2024-05-01T10:00:25 198.51.100.8 成功\n2024-05-01T10:00:30 203.0.113.5 失败', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入告警阈值和登录日志');
      const threshold = intIn(head, '告警阈值 N', 1, 100000, '告警阈值 N 须为 1 到 100000 的整数');
      if (!rows.length) fail('请在阈值后粘贴至少一行登录日志');
      const map = new Map();
      let total = 0, failures = 0, successes = 0;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 3) fail('第 ' + r.n + ' 行格式应为“时间 IP 结果”（时间不含空格）');
        const [timeTok, ip, rawRes] = f;
        const timeOk = /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}T\d{2}:\d{2}:\d{2}$/.test(timeTok) || /^\d{10}$|^\d{13}$/.test(timeTok);
        if (!timeOk || (timeTok.includes('T') && !leadingTime(timeTok))) fail('第 ' + r.n + ' 行时间格式无法识别（用 2024-05-01T10:00:01 或 10/13 位 Unix 时间戳）');
        if (!isIP(ip)) fail('第 ' + r.n + ' 行 IP 地址不合法：' + ip);
        const low = rawRes.toLowerCase();
        let result;
        if (low === '成功' || low === 'success' || low === 'ok') result = 'success';
        else if (low === '失败' || low === 'fail' || low === 'failed') result = 'failure';
        else fail('第 ' + r.n + ' 行结果须为 成功/失败（或 success/fail）');
        if (!map.has(ip)) map.set(ip, { ip, total: 0, failures: 0, successes: 0 });
        const it = map.get(ip);
        it.total++; total++;
        if (result === 'success') { it.successes++; successes++; } else { it.failures++; failures++; }
      }
      const list = [...map.values()].map(x => ({ ...x, flagged: x.failures >= threshold })).sort((a, b) => b.failures - a.failures || b.total - a.total || a.ip.localeCompare(b.ip));
      const flagged = list.filter(x => x.flagged);
      const lines = [
        '登录尝试：' + total + ' 次；成功 ' + successes + ' 次，失败 ' + failures + ' 次；整体成功率：' + pct(successes / total) + '；独立 IP：' + list.length + ' 个',
        '告警阈值：同一 IP 失败 ≥' + threshold + ' 次；触发告警 IP：' + flagged.length + ' 个' + (flagged.length ? '（' + flagged.map(x => x.ip).join('、') + '）' : '')
      ];
      if (failures === 0) {
        lines.push('未发现登录失败记录');
        return emit(lines);
      }
      lines.push('失败来源排行（按失败次数降序，最多 20 个）：');
      list.slice(0, 20).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.ip + '：失败 ' + x.failures + ' 次 / 成功 ' + x.successes + ' 次（失败占全部失败 ' + pct(x.failures / failures) + '）' + (x.flagged ? '  [告警]' : ''));
      });
      if (list.length > 20) lines.push('……其余 ' + (list.length - 20) + ' 个 IP 未展示');
      lines.push('失败最多来源：' + list[0].ip + '（' + list[0].failures + ' 次）');
      return emit(lines);
    }
  });

  /* 26. 日志耗时字段统计 */
  add('logs-duration-stats', 'dev', '日志耗时字段统计',
    '格式：每行一条日志，支持嵌入的耗时字段：耗时=35ms、duration=0.25s、elapsed: 120ms、latency_ms=45、latency=120ms、rt=0.235、took 1200ms（也支持冒号/空格分隔与中文单位毫秒、秒）。latency_ms 与 rt 可省略单位（分别按毫秒、秒计），其余键须带单位；输出命中次数/行数、最小/平均/中位/P95/最大耗时（最近秩法）与最慢 5 条明细。',
    '2024-05-01 10:00:01 INFO 请求完成 耗时=35ms path=/orders\n2024-05-01 10:00:02 INFO 下游调用 duration=0.25s 耗时: 120ms\n2024-05-01 10:00:03 WARN rt=0.480 慢请求\n2024-05-01 10:00:04 INFO latency_ms=45 缓存命中\n2024-05-01 10:00:05 ERROR 超时 took 1200ms', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴含耗时字段的日志');
      const DUR_RE = /(\b(?:duration|elapsed|latency_ms|latency|rt|took)\b|耗时)\s*(?:=|:|：|\s)\s*(\d+(?:\.\d+)?)\s*(ms|毫秒|s|秒)?/gi;
      const hits = [];
      for (const r of rows) {
        const line = stripAnsi(r.raw);
        DUR_RE.lastIndex = 0;
        let m;
        while ((m = DUR_RE.exec(line)) !== null) {
          const key = m[1].toLowerCase();
          const val = Number(m[2]);
          const unit = m[3] ? m[3].toLowerCase() : '';
          let msValue;
          if (unit === 'ms' || unit === '毫秒') msValue = val;
          else if (unit === 's' || unit === '秒') msValue = val * 1000;
          else if (!unit && key === 'latency_ms') msValue = val;
          else if (!unit && key === 'rt') msValue = val * 1000;
          else continue;
          if (!Number.isFinite(msValue)) fail('第 ' + r.n + ' 行耗时数值超出可计算范围');
          hits.push({ line: r.n, ms: msValue, text: truncText(line.trim(), 70) });
        }
      }
      if (!hits.length) fail('未识别到耗时字段（示例：耗时=35ms、duration=0.25s、latency_ms=45、rt=0.235、took 1200ms）');
      const vals = hits.map(x => x.ms), sorted = sortNum(vals);
      const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      const hitLines = new Set(hits.map(x => x.line)).size;
      const slowest = hits.slice().sort((a, b) => b.ms - a.ms || a.line - b.line);
      const lines = [
        '命中耗时字段：' + hits.length + ' 次，分布在 ' + hitLines + ' / ' + rows.length + ' 行',
        '最小 / 平均 / 中位数 / P95（最近秩法）/ 最大：' + fmt(sorted[0]) + ' / ' + fmt(mean(vals)) + ' / ' + fmt(med) + ' / ' + fmt(percentile(sorted, 95)) + ' / ' + fmt(sorted[sorted.length - 1]) + ' ms',
        '最慢 5 条明细：'
      ];
      slowest.slice(0, 5).forEach((x, i) => lines.push((i + 1) + '. 第 ' + x.line + ' 行：' + fmt(x.ms) + ' ms  ' + x.text));
      return emit(lines);
    }
  });

  /* 27. User-Agent 终端分类统计 */
  add('logs-user-agent', 'dev', 'User-Agent 终端分类统计',
    '格式：每行一条标准 Nginx combined 日志，读取最后一对引号内的 User-Agent。按优先级归类：监控探针（kube-probe/ELB-HealthChecker/GoogleHC 等）、脚本/压测客户端（curl/Wget/python-requests/Postman 等）、爬虫（bot/crawler/spider）、微信内置浏览器（MicroMessenger）、Opera、Edge、Firefox、Chrome、Safari、其他；输出各类次数、占比与最高占比类别。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/home HTTP/1.1" 200 512 "-" "Mozilla/5.0 Chrome/124.0 Safari/537.36"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET /api/home HTTP/1.1" 200 512 "-" "Mozilla/5.0 Chrome/125.0 Safari/537.36"\n198.51.100.7 - - [10/Oct/2024:13:55:38 +0800] "GET / HTTP/1.1" 200 1024 "-" "Mozilla/5.0 (iPhone) Version/17.4 Mobile Safari/604.1"\n198.51.100.8 - - [10/Oct/2024:13:55:39 +0800] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0 (compatible; bingbot/2.0)"\n192.0.2.5 - - [10/Oct/2024:13:55:40 +0800] "GET /api HTTP/1.1" 200 128 "-" "curl/8.4.0"\n10.0.0.8 - - [10/Oct/2024:13:55:41 +0800] "GET /healthz HTTP/1.1" 200 2 "-" "kube-probe/1.28"\n203.0.113.12 - - [10/Oct/2024:13:55:42 +0800] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0 Firefox/125.0"\n203.0.113.13 - - [10/Oct/2024:13:55:43 +0800] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0 Chrome/124.0 Safari/537.36 Edg/124.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const classify = ua => {
        if (/kube-probe|ELB-HealthChecker|GoogleHC|Consul Health Check|UptimeRobot|Prometheus|blackbox-exporter|健康检查/i.test(ua)) return '监控探针';
        if (/curl\/|Wget\/|python-requests|Go-http-client|PostmanRuntime|okhttp|Apache-HttpClient|HTTPie|libwww-perl/i.test(ua)) return '脚本/压测客户端';
        if (/bot\b|bot\/|crawler|spider|Googlebot|bingbot|Baiduspider|YandexBot|DuckDuckBot/i.test(ua)) return '爬虫';
        if (/MicroMessenger/i.test(ua)) return '微信内置浏览器';
        if (/OPR\/|Opera/i.test(ua)) return 'Opera';
        if (/Edg[A-Za-z]*\//i.test(ua)) return 'Edge';
        if (/Firefox\/|FxiOS\//i.test(ua)) return 'Firefox';
        if (/Chrome\/|CriOS\//i.test(ua)) return 'Chrome';
        if (/Safari\//i.test(ua)) return 'Safari';
        return '其他';
      };
      const map = new Map();
      for (const r of rows) {
        const x = parseNginx(r.raw, r.n);
        const cat = classify(x.ua);
        map.set(cat, (map.get(cat) || 0) + 1);
      }
      const total = rows.length;
      const list = [...map.entries()].map(([cat, c]) => ({ cat, c })).sort((a, b) => b.c - a.c || a.cat.localeCompare(b.cat));
      const lines = ['日志总数：' + total + '；终端类别数：' + list.length, '终端分类分布（按占比降序）：'];
      list.forEach((x, i) => lines.push((i + 1) + '. ' + x.cat + '：' + x.c + ' 次（' + pct(x.c / total) + '）'));
      lines.push('占比最高：' + list[0].cat + '（' + pct(list[0].c / total) + '）' + (map.has('其他') ? '；其他类别 ' + map.get('其他') + ' 次，建议检查异常 UA' : ''));
      return emit(lines);
    }
  });

  /* 28. 来源域名排行 */
  add('logs-referer-top', 'dev', '来源域名排行',
    '格式：每行一条标准 Nginx combined 日志，读取倒数第二对引号内的 Referer。Referer 为 “-”或空计为直接访问；其余提取主机名（协议、路径、端口、用户信息舍弃，域名转小写并保留 www），无法解析归入“无效来源”。输出直接访问占比、独立来源域名数、来源域名排行（最多 10 个）。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET / HTTP/1.1" 200 512 "https://www.google.com/search?q=log" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET / HTTP/1.1" 200 512 "https://www.google.com/search?q=perf" "Mozilla/5.0"\n198.51.100.7 - - [10/Oct/2024:13:55:38 +0800] "GET / HTTP/1.1" 200 512 "https://m.baidu.com/s?word=日志" "Mozilla/5.0"\n198.51.100.8 - - [10/Oct/2024:13:55:39 +0800] "GET / HTTP/1.1" 200 512 "http://EXAMPLE.com:8080/page" "Mozilla/5.0"\n192.0.2.5 - - [10/Oct/2024:13:55:40 +0800] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n192.0.2.6 - - [10/Oct/2024:13:55:41 +0800] "GET / HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.12 - - [10/Oct/2024:13:55:42 +0800] "GET / HTTP/1.1" 200 512 "https://www.google.com/" "Mozilla/5.0"\n203.0.113.13 - - [10/Oct/2024:13:55:43 +0800] "GET / HTTP/1.1" 200 512 "http://example.com/article" "Mozilla/5.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const direct = { name: '直接访问', c: 0 }, invalid = { name: '无效来源', c: 0 };
      const map = new Map();
      for (const r of rows) {
        const x = parseNginx(r.raw, r.n);
        const ref = x.referer.trim();
        if (!ref || ref === '-') { direct.c++; continue; }
        const m = ref.match(/^(?:[a-z][a-z0-9+.-]*:)?\/\/([^\/?#]+)/i);
        if (!m) { invalid.c++; continue; }
        let host = m[1].replace(/^[^@]*@/, '').toLowerCase();
        if (host.startsWith('[')) {
          const end = host.indexOf(']');
          host = end >= 0 ? host.slice(0, end + 1) + host.slice(end + 1).replace(/:\d+$/, '') : host;
        } else host = host.replace(/:\d+$/, '');
        if (!host) { invalid.c++; continue; }
        map.set(host, (map.get(host) || 0) + 1);
      }
      const list = [...map.entries()].map(([name, c]) => ({ name, c })).sort((a, b) => b.c - a.c || a.name.localeCompare(b.name));
      if (invalid.c) list.push(invalid);
      const total = rows.length;
      const lines = [
        '日志总数：' + total + '；直接访问：' + direct.c + '（' + pct(direct.c / total) + '）；外部来源域名数：' + map.size + (invalid.c ? '；无效来源：' + invalid.c + '（' + pct(invalid.c / total) + '）' : ''),
        '来源排行（最多前 10 个）：'
      ];
      const all = list.slice(0, 10);
      all.forEach((x, i) => lines.push((i + 1) + '. ' + x.name + '：' + x.c + ' 次（' + pct(x.c / total) + '）'));
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个来源未展示');
      lines.push('最大外部来源：' + (map.size ? [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] + '（' + [...map.values()].reduce((a, b) => Math.max(a, b), 0) + ' 次）' : '无外部来源'));
      return emit(lines);
    }
  });

  /* 29. 事件转化漏斗 */
  add('logs-funnel', 'dev', '事件转化漏斗',
    '格式：首行输入按顺序排列的漏斗步骤（用英文或中文逗号分隔，至少 2 步、最多 20 步，不可重复），其后每行“用户 事件”（用户与事件均不含空格）并按时间顺序排列。用户必须按步骤顺序完成事件才推进（中间可穿插无关事件，已完成的步骤不会倒退）；输出每步到达人数、较上一步转化率、总体转化率及最大流失环节。',
    '浏览商品,加入购物车,提交订单,支付成功\nu1 浏览商品\nu1 加入购物车\nu1 提交订单\nu1 支付成功\nu2 浏览商品\nu2 加入购物车\nu3 浏览商品\nu2 提交订单\nu4 浏览商品\nu4 加入购物车', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入漏斗步骤和用户事件');
      const rawParts = head.split(/[,，]/);
      if (rawParts.some(p => !p.trim())) fail('漏斗步骤列表含空项，请检查逗号分隔');
      const steps = rawParts.map(p => p.trim());
      if (steps.length < 2) fail('漏斗至少需要 2 个步骤，用逗号分隔');
      if (steps.length > 20) fail('漏斗步骤最多 20 个，请分批处理');
      if (new Set(steps).size !== steps.length) fail('漏斗步骤不能重复');
      if (!rows.length) fail('请在步骤行后粘贴至少一行“用户 事件”');
      const state = new Map();
      let events = 0;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“用户 事件”');
        const [user, event] = f;
        events++;
        const cur = state.get(user) || 0;
        if (cur < steps.length && event === steps[cur]) state.set(user, cur + 1);
        else if (!state.has(user)) state.set(user, 0);
      }
      const reached = steps.map((_, i) => [...state.values()].filter(v => v > i).length);
      if (!reached[0]) fail('没有任何用户完成首个事件“' + steps[0] + '”，无法计算漏斗');
      const lines = [
        '用户数：' + state.size + '；事件记录：' + events + '；漏斗步骤：' + steps.length,
        '步骤到达：'
      ];
      reached.forEach((c, i) => {
        const conv = i === 0 ? '100%' : pct(reached[i] / reached[i - 1]);
        lines.push((i + 1) + '. ' + steps[i] + '：' + c + ' 人（较上一步 ' + conv + '，总体 ' + pct(c / reached[0]) + '）');
      });
      let worst = 1, maxLoss = reached[0] - reached[1], worstConv = reached[1] / reached[0];
      for (let i = 2; i < reached.length; i++) {
        const loss = reached[i - 1] - reached[i], conv = reached[i] / reached[i - 1];
        if (loss > maxLoss || (loss === maxLoss && conv < worstConv)) { worst = i; maxLoss = loss; worstConv = conv; }
      }
      if (maxLoss === 0) lines.push('流失情况：所有完成首个事件的用户均走完全部步骤，无流失');
      else lines.push('最大流失步骤：' + steps[worst - 1] + ' → ' + steps[worst] + '，流失 ' + maxLoss + ' 人（该步转化率 ' + pct(worstConv) + '）');
      lines.push('总体转化率：' + pct(reached[reached.length - 1] / reached[0]) + '（' + steps[0] + ' ' + reached[0] + ' 人 → ' + steps[steps.length - 1] + ' ' + reached[reached.length - 1] + ' 人）');
      return emit(lines);
    }
  });

  /* 30. 用户会话切分 */
  add('logs-session', 'dev', '用户会话切分',
    '格式：首行输入会话超时分钟（>0），其后每行“时间 用户 事件”；时间支持 YYYY-MM-DD[T ]HH:mm:ss（可带小数秒，不含时区），用户不含空格，事件可含空格，行顺序不限。按用户时间排序，相邻事件间隔超过超时阈值即切分会话（恰好等于阈值不切分）；输出会话数、用户数、人均会话、平均每会话事件数、平均时长、跳出会话（仅 1 个事件）占比与最长前 10 个会话。',
    '20\n2024-05-01 10:00:00 u1 浏览商品\n2024-05-01 10:10:00 u1 加入购物车\n2024-05-01 10:50:00 u1 提交订单\n2024-05-01 10:05:00 u2 浏览商品\n2024-05-01 10:15:00 u2 搜索\n2024-05-01 10:36:00 u2 浏览商品\n2024-05-01 10:00:00 u3 浏览商品', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入会话超时时间和用户事件');
      const timeoutMin = nonneg(head, '会话超时分钟', true);
      if (!rows.length) fail('请在超时时间后粘贴至少一行“时间 用户 事件”');
      const LINE_RE = /^(\[?\d{4}[-\/]\d{1,2}[-\/]\d{1,2}[T ]\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,9})?\]?)\s+(\S+)\s+(.+)$/;
      const byUser = new Map();
      for (const r of rows) {
        const m = r.raw.trim().match(LINE_RE);
        if (!m) fail('第 ' + r.n + ' 行格式应为“时间 用户 事件”（时间不含时区）');
        const t = parseTimeToken(m[1], '第 ' + r.n + ' 行');
        if (t.hasZone) fail('第 ' + r.n + ' 行会话时间不支持时区后缀，请使用 YYYY-MM-DD HH:mm:ss');
        const user = m[2], event = m[3].trim();
        if (!event) fail('第 ' + r.n + ' 行事件不能为空');
        if (!byUser.has(user)) byUser.set(user, []);
        byUser.get(user).push({ n: r.n, key: t.key, event });
      }
      const sessions = [];
      for (const [user, evs] of byUser.entries()) {
        evs.sort((a, b) => a.key - b.key || a.n - b.n);
        let cur = null;
        for (const ev of evs) {
          if (!cur || ev.key - cur.end > timeoutMin * 60000 + 1e-6) {
            cur = { user, start: ev.key, end: ev.key, count: 1 };
            sessions.push(cur);
          } else {
            cur.end = ev.key; cur.count++;
          }
        }
      }
      const totalEvents = rows.length, totalSessions = sessions.length, users = byUser.size;
      const durations = sessions.map(x => (x.end - x.start) / 1000);
      const bounce = sessions.filter(x => x.count === 1).length;
      const list = sessions.map((x, i) => ({ ...x, idx: i, durationSec: (x.end - x.start) / 1000 }))
        .sort((a, b) => b.durationSec - a.durationSec || a.start - b.start || a.user.localeCompare(b.user) || a.idx - b.idx);
      const lines = [
        '用户数：' + users + '；事件数：' + totalEvents + '；会话数：' + totalSessions + '；人均会话：' + fmt(totalSessions / users) + '；平均每会话事件：' + fmt(totalEvents / totalSessions),
        '平均会话时长：' + fmt(mean(durations)) + ' 秒（' + humanSeconds(mean(durations)) + '）；跳出会话（仅 1 个事件）：' + bounce + ' 个（' + pct(bounce / totalSessions) + '）',
        '最长会话：' + list[0].user + '，' + humanSeconds(list[0].durationSec) + '（' + list[0].count + ' 个事件，' + formatKey(list[0].start) + ' 至 ' + formatKey(list[0].end) + '）',
        '会话明细（按时长降序，最多 10 个）：'
      ];
      list.slice(0, 10).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.user + '：' + formatKey(x.start) + ' → ' + formatKey(x.end) + '，时长 ' + humanSeconds(x.durationSec) + '，事件 ' + x.count + ' 条');
      });
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个会话未展示');
      return emit(lines);
    }
  });

  /* 31. 事件转移路径 Top */
  add('logs-transition', 'dev', '事件转移路径 Top',
    '格式：每行“用户 事件”（均不含空格），同一用户的事件按行出现顺序视为时间顺序。统计每个用户相邻事件构成的转移 A → B 出现次数（同一事件可连续出现，只有 1 个事件的用户不产生转移），按次数降序列出前 10 条路径与占比；没有任何转移时输出说明。',
    'u1 浏览\nu1 加购\nu1 下单\nu2 浏览\nu2 加购\nu3 浏览\nu3 搜索\nu3 下单\nu1 支付', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴用户事件日志');
      const last = new Map(), transitions = new Map(), users = new Set();
      let totalEvents = 0;
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“用户 事件”');
        const [user, event] = f;
        users.add(user);
        totalEvents++;
        if (last.has(user)) {
          const key = JSON.stringify([last.get(user), event]);
          transitions.set(key, (transitions.get(key) || 0) + 1);
        }
        last.set(user, event);
      }
      const totalTrans = sum([...transitions.values()]);
      const lines = ['事件数：' + totalEvents + '；用户数：' + users.size + '；转移总数：' + totalTrans];
      if (!transitions.size) {
        lines.push('没有可统计的事件转移（每位用户仅 1 个事件）');
        return emit(lines);
      }
      const list = [...transitions.entries()].map(([key, c]) => { const [from, to] = JSON.parse(key); return { from, to, c }; })
        .sort((a, b) => b.c - a.c || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
      lines.push('事件转移 Top ' + Math.min(10, list.length) + '：');
      list.slice(0, 10).forEach((x, i) => lines.push((i + 1) + '. ' + x.from + ' → ' + x.to + '：' + x.c + ' 次（占全部转移 ' + pct(x.c / totalTrans) + '）'));
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 条转移未展示');
      lines.push('最常见转移：' + list[0].from + ' → ' + list[0].to + '（' + list[0].c + ' 次）');
      return emit(lines);
    }
  });

  /* 32. 用户活跃与事件分布 */
  add('logs-user-activity', 'dev', '用户活跃与事件分布',
    '格式：每行“用户 事件”（均不含空格）。统计总事件数、独立用户数、人均事件数、用户事件数中位数，按事件数降序列出前 10 个用户（含事件占比与该用户不同事件类型数），并把用户按事件数分到“1 次 / 2–4 次 / 5–9 次 / ≥10 次”四档。',
    'u1 浏览\nu1 加购\nu1 下单\nu1 支付\nu1 浏览\nu1 搜索\nu2 浏览\nu2 加购\nu2 离开\nu3 浏览', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴用户事件日志');
      const map = new Map();
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“用户 事件”');
        const [user, event] = f;
        if (!map.has(user)) map.set(user, { user, count: 0, events: new Set() });
        const u = map.get(user);
        u.count++; u.events.add(event);
      }
      const totalEvents = rows.length, users = map.size;
      const counts = sortNum([...map.values()].map(x => x.count));
      const median = counts.length % 2 ? counts[(counts.length - 1) / 2] : (counts[counts.length / 2 - 1] + counts[counts.length / 2]) / 2;
      const list = [...map.values()].map(x => ({ user: x.user, count: x.count, types: x.events.size })).sort((a, b) => b.count - a.count || a.user.localeCompare(b.user));
      const buckets = [0, 0, 0, 0];
      for (const c of counts) {
        if (c === 1) buckets[0]++; else if (c <= 4) buckets[1]++; else if (c <= 9) buckets[2]++; else buckets[3]++;
      }
      const label = ['1 次', '2–4 次', '5–9 次', '≥10 次'];
      const lines = [
        '事件总数：' + totalEvents + '；独立用户：' + users + '；人均事件：' + fmt(totalEvents / users) + '；用户事件数中位数：' + fmt(median),
        '活跃用户 Top ' + Math.min(10, list.length) + '（按事件数降序）：'
      ];
      list.slice(0, 10).forEach((x, i) => lines.push((i + 1) + '. ' + x.user + '：' + x.count + ' 个事件（' + pct(x.count / totalEvents) + '），涉及 ' + x.types + ' 种事件类型'));
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个用户未展示');
      lines.push('用户事件数分档：' + label.map((l, i) => l + ' ' + buckets[i] + ' 人（' + pct(buckets[i] / users) + '）').join('；'));
      lines.push('最活跃用户：' + list[0].user + '（' + list[0].count + ' 个事件，占全部事件 ' + pct(list[0].count / totalEvents) + '）');
      return emit(lines);
    }
  });

  /* 33. 错误分钟突发检测 */
  add('logs-error-burst', 'dev', '错误分钟突发检测',
    '格式：首行输入告警阈值 N（正整数，某分钟 ERROR/FATAL 条数 ≥N 判为突发），其后每行一条以时间戳开头的日志（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss、ISO 8601）。识别 ERROR/FATAL 级别（行首级别词或 [级别] 标记），按日志书写时间精确到分钟聚合；输出错误总数、错误日志占比、错误分钟数、峰值分钟与全部突发分钟（最多 20 个）。',
    '3\n2024-05-01 10:00:10 INFO 服务启动\n2024-05-01 10:00:20 ERROR 支付失败\n2024-05-01 10:01:05 ERROR 支付失败\n2024-05-01 10:01:15 FATAL 数据库连接耗尽\n2024-05-01 10:01:25 ERROR 下单失败\n2024-05-01 10:02:05 WARN 重试\n2024-05-01 10:02:15 ERROR 库存不足\n2024-05-01 10:02:30 ERROR 超时\n2024-05-01 10:02:40 INFO 降级成功', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入告警阈值和带时间戳的日志');
      const threshold = intIn(head, '告警阈值 N', 1, 1000000, '告警阈值 N 须为 1 到 1000000 的整数');
      if (!rows.length) fail('请在阈值后粘贴至少一行日志');
      const minutes = new Map();
      let errors = 0;
      for (const r of rows) {
        const t = leadingTime(r.raw);
        if (!t) fail('第 ' + r.n + ' 行行首不是可识别的时间戳（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601）');
        const lv = detectLevel(r.raw);
        if (lv === 'ERROR' || lv === 'FATAL') {
          const key = minuteKeyOf(t);
          minutes.set(key, (minutes.get(key) || 0) + 1);
          errors++;
        }
      }
      const total = rows.length;
      const lines = ['日志总数：' + total + '；ERROR/FATAL 行数：' + errors + '（' + pct(errors / total) + '）；出现错误的分钟数：' + minutes.size + '；阈值：每分钟 ≥' + threshold + ' 条'];
      if (!errors) {
        lines.push('未发现 ERROR/FATAL 级别日志');
        return emit(lines);
      }
      const mins = [...minutes.entries()].map(([key, c]) => ({ key, c })).sort((a, b) => a.key.localeCompare(b.key));
      const peak = mins.slice().sort((a, b) => b.c - a.c || a.key.localeCompare(b.key))[0];
      const burst = mins.filter(x => x.c >= threshold);
      lines.push('峰值分钟：' + peak.key + '，' + peak.c + ' 条 ERROR/FATAL');
      if (!burst.length) {
        lines.push('未发现达到阈值 ' + threshold + ' 的错误突发分钟（阈值高于当前峰值 ' + peak.c + ' 条）');
      } else {
        lines.push('突发分钟：' + burst.length + ' 个（达到阈值，最多展示 20 个）：');
        burst.slice(0, 20).forEach((x, i) => lines.push((i + 1) + '. ' + x.key + '：' + x.c + ' 条' + (x.key === peak.key ? '  [峰值]' : '')));
        if (burst.length > 20) lines.push('……其余 ' + (burst.length - 20) + ' 个突发分钟未展示');
      }
      return emit(lines);
    }
  });

  /* 34. 可疑扫描与注入请求识别 */
  add('logs-attack-scan', 'dev', '可疑扫描与注入请求识别',
    '格式：每行一条标准 Nginx combined 日志。对请求目标做最多两次 URL 解码（不区分大小写）并按类别匹配：路径穿越（../、..\\）、敏感文件探测（.env、.git、wp-config.php、web.config、/etc/passwd、id_rsa 等）、管理入口扫描（wp-admin、wp-login、phpmyadmin、phpunit、actuator/env、jolokia 等）、SQL 注入（union select、or 1=1、information_schema、sleep(、benchmark( 等）、跨站脚本（<script、javascript:、onerror=、onload=）、命令与 JNDI 注入（${jndi:、cmd.exe、/bin/sh、;whoami、wget http 等）。输出可疑请求数、类别命中、可疑来源 IP 排行与前 10 条命中明细；未发现时输出检查结论。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/orders?page=2 HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.99 - - [10/Oct/2024:13:55:37 +0800] "GET /..%2f..%2fetc/passwd HTTP/1.1" 400 128 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:38 +0800] "GET /products HTTP/1.1" 200 640 "-" "Mozilla/5.0"\n198.51.100.23 - - [10/Oct/2024:13:55:39 +0800] "GET /?id=1%20union%20select%201,2,3 HTTP/1.1" 403 128 "-" "sqlmap/1.7"\n203.0.113.99 - - [10/Oct/2024:13:55:40 +0800] "GET /wp-admin/install.php HTTP/1.1" 404 64 "-" "Mozilla/5.0"\n198.51.100.23 - - [10/Oct/2024:13:55:41 +0800] "GET /search?q=%3Cscript%3Ealert(1)%3C/script%3E HTTP/1.1" 200 128 "-" "Mozilla/5.0"\n192.0.2.5 - - [10/Oct/2024:13:55:42 +0800] "POST /api/login?next=${jndi:ldap://x/a} HTTP/1.1" 400 64 "-" "curl/8.0"\n203.0.113.99 - - [10/Oct/2024:13:55:43 +0800] "GET /api/health HTTP/1.1" 200 2 "-" "kube-probe/1.28"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const cats = [
        { name: '路径穿越', re: /(?:\.\.\/|\.\.\\)/i },
        { name: '敏感文件探测', re: /(?:\.env(?:[?#/]|$)|\.git(?:\/|$)|wp-config\.php|web\.config|\/etc\/passwd|id_rsa|\.aws\/credentials|\.ds_store)/i },
        { name: '管理入口扫描', re: /(?:wp-admin|wp-login|phpmyadmin|phpunit|actuator\/env|jolokia)/i },
        { name: 'SQL 注入', re: /(?:union(?:\s|\+|%20)+select|or(?:\s|\+|%20)+1=1|information_schema|sleep\(|benchmark\(|'\s+or\s+')/i },
        { name: '跨站脚本', re: /(?:<script|javascript:|onerror=|onload=)/i },
        { name: '命令与 JNDI 注入', re: /(?:\$\{jndi:|cmd\.exe|\/bin\/sh|(?:;|\|)whoami|wget\s+https?:\/\/|curl\s+https?:\/\/)/i }
      ];
      const decodeTarget = raw => {
        let out = raw;
        for (let i = 0; i < 2; i++) {
          try { const d = decodeURIComponent(out); if (d === out) break; out = d; } catch (e) { break; }
        }
        return out;
      };
      const catCounts = new Map(cats.map(c => [c.name, 0]));
      const ipCounts = new Map(), suspicious = [];
      for (const r of rows) {
        const x = parseNginx(r.raw, r.n);
        if (!x.method || !x.target) fail('第 ' + r.n + ' 行请求行无法解析，应为 "METHOD /path HTTP/1.1"');
        const decoded = decodeTarget(x.target);
        const hit = cats.filter(c => c.re.test(decoded)).map(c => c.name);
        if (!hit.length) continue;
        hit.forEach(name => catCounts.set(name, catCounts.get(name) + 1));
        ipCounts.set(x.ip, (ipCounts.get(x.ip) || 0) + 1);
        suspicious.push({ line: r.n, ip: x.ip, method: x.method, target: x.target, cats: hit });
      }
      const total = rows.length;
      const lines = ['检查请求数：' + total + '；可疑请求：' + suspicious.length + ' 个（' + pct(suspicious.length / total) + '）；可疑来源 IP：' + ipCounts.size + ' 个'];
      if (!suspicious.length) {
        lines.push('未发现明显扫描或注入特征');
        return emit(lines);
      }
      lines.push('类别命中次数（同一请求可命中多类）：' + cats.map(c => c.name + ' ' + catCounts.get(c.name)).join('；'));
      const ips = [...ipCounts.entries()].map(([ip, c]) => ({ ip, c })).sort((a, b) => b.c - a.c || a.ip.localeCompare(b.ip));
      lines.push('可疑来源 IP 排行（最多前 5 个）：' + ips.slice(0, 5).map((x, i) => (i + 1) + '. ' + x.ip + ' ' + x.c + ' 次').join('；'));
      lines.push('命中明细（最多前 10 条）：');
      suspicious.slice(0, 10).forEach((x, i) => {
        lines.push((i + 1) + '. 第 ' + x.line + ' 行 ' + x.ip + ' ' + x.method + ' ' + truncText(x.target, 80) + ' → [' + x.cats.join('、') + ']');
      });
      if (suspicious.length > 10) lines.push('……其余 ' + (suspicious.length - 10) + ' 条可疑请求未展示');
      lines.push('结论：存在明显扫描或注入探测特征，建议结合来源 IP 与路径排查访问控制规则');
      return emit(lines);
    }
  });

  /* 35. 访问状态时间线 */
  add('logs-status-timeline', 'dev', '访问状态时间线',
    '格式：每行一条标准 Nginx combined 日志（time_local 如 10/Oct/2024:13:55:36 +0800）。按日志书写时间精确到分钟聚合请求数、1xx–5xx 分类、错误率（4xx+5xx ÷ 请求数），按分钟升序输出；给出整体请求与错误率、流量峰值分钟、错误率最高分钟与全部时间线（最多 100 分钟）。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/orders HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET /api/home HTTP/1.1" 200 640 "-" "Mozilla/5.0"\n203.0.113.12 - - [10/Oct/2024:13:55:38 +0800] "GET /api/pay HTTP/1.1" 500 128 "-" "Mozilla/5.0"\n203.0.113.10 - - [10/Oct/2024:13:56:01 +0800] "GET /api/orders HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:56:02 +0800] "GET /api/orders HTTP/1.1" 404 256 "-" "Mozilla/5.0"\n203.0.113.12 - - [10/Oct/2024:13:56:03 +0800] "GET /api/pay HTTP/1.1" 503 128 "-" "Mozilla/5.0"\n203.0.113.10 - - [10/Oct/2024:13:57:10 +0800] "GET /api/home HTTP/1.1" 301 0 "-" "Mozilla/5.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const mins = new Map();
      let total = 0, totalErr = 0;
      for (const r of rows) {
        const x = parseNginx(r.raw, r.n);
        const key = x.time.minuteKey;
        if (!mins.has(key)) mins.set(key, { key, total: 0, cls: [0, 0, 0, 0, 0] });
        const m = mins.get(key);
        m.total++; m.cls[Math.floor(x.status / 100) - 1]++;
        total++;
        if (x.status >= 400) totalErr++;
      }
      const list = [...mins.values()].map(x => ({ ...x, err: x.cls[3] + x.cls[4], rate: (x.cls[3] + x.cls[4]) / x.total })).sort((a, b) => a.key.localeCompare(b.key));
      const peakTotal = list.slice().sort((a, b) => b.total - a.total || a.key.localeCompare(b.key))[0];
      const peakRate = list.slice().sort((a, b) => b.rate - a.rate || b.err - a.err || a.key.localeCompare(b.key))[0];
      const lines = [
        '请求总数：' + total + '；分钟数：' + list.length + '；整体错误率（4xx+5xx）：' + pct(totalErr / total) + '（' + totalErr + ' / ' + total + '）',
        '流量峰值分钟：' + peakTotal.key + '（' + peakTotal.total + ' 个请求）；错误率最高分钟：' + peakRate.key + '（' + pct(peakRate.rate) + '，' + peakRate.err + ' / ' + peakRate.total + '）',
        '分钟 | 请求数 | 1xx | 2xx | 3xx | 4xx | 5xx | 错误率'
      ];
      list.slice(0, 100).forEach(x => {
        lines.push(x.key + ' | ' + x.total + ' | ' + x.cls.join(' | ') + ' | ' + pct(x.rate));
      });
      if (list.length > 100) lines.push('……其余 ' + (list.length - 100) + ' 分钟未展示');
      return emit(lines);
    }
  });

  /* 36. URL 查询参数键统计 */
  add('logs-query-keys', 'dev', 'URL 查询参数键统计',
    '格式：每行一条标准 Nginx combined 日志。从请求目标的 ? 后解析查询串（忽略 # 之后片段），按 & 拆分、取第一个 = 之前的部分作为参数键并做 URL 解码（+ 视为空格）；同一请求内重复键按出现次数累计。输出携带查询参数的请求数、无参数请求数、不同键数、键出现次数排行（最多 15 个）；无任何查询键时输出说明。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /search?q=log&page=2 HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET /api/orders?status=paid&page=1 HTTP/1.1" 200 640 "-" "Mozilla/5.0"\n203.0.113.12 - - [10/Oct/2024:13:55:38 +0800] "GET /api/orders?status=paid&status=shipped HTTP/1.1" 200 640 "-" "Mozilla/5.0"\n203.0.113.13 - - [10/Oct/2024:13:55:39 +0800] "GET /api/home HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.14 - - [10/Oct/2024:13:55:40 +0800] "GET /search?q=%E6%97%A5%E5%BF%97 HTTP/1.1" 200 512 "-" "Mozilla/5.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const keys = new Map();
      let withQuery = 0, withKeys = 0, totalOcc = 0;
      for (const r of rows) {
        const x = parseNginx(r.raw, r.n);
        if (!x.method || !x.target) fail('第 ' + r.n + ' 行请求行无法解析，应为 "METHOD /path HTTP/1.1"');
        const qPos = x.target.indexOf('?');
        if (qPos < 0) continue;
        withQuery++;
        let query = x.target.slice(qPos + 1);
        const hash = query.indexOf('#');
        if (hash >= 0) query = query.slice(0, hash);
        let hit = false;
        for (const part of query.split('&')) {
          if (!part) continue;
          let key = part.split('=')[0].replace(/\+/g, ' ');
          try { key = decodeURIComponent(key); } catch (e) { /* 保留原始键 */ }
          key = key.trim();
          if (!key) continue;
          keys.set(key, (keys.get(key) || 0) + 1);
          totalOcc++; hit = true;
        }
        if (hit) withKeys++;
      }
      const total = rows.length;
      const lines = ['请求总数：' + total + '；带查询串的请求：' + withQuery + '；成功解析出查询键的请求：' + withKeys + '（' + pct(withKeys / total) + '）；无查询参数请求：' + (total - withKeys) + '；不同参数键：' + keys.size + '；键出现总次数：' + totalOcc];
      if (!keys.size) {
        lines.push('所有请求均未携带可解析的查询参数');
        return emit(lines);
      }
      const list = [...keys.entries()].map(([key, c]) => ({ key, c })).sort((a, b) => b.c - a.c || a.key.localeCompare(b.key));
      lines.push('参数键排行（最多前 15 个）：');
      list.slice(0, 15).forEach((x, i) => lines.push((i + 1) + '. ' + x.key + '：' + x.c + ' 次（' + pct(x.c / totalOcc) + '）'));
      if (list.length > 15) lines.push('……其余 ' + (list.length - 15) + ' 个参数键未展示');
      lines.push('使用最多参数键：' + list[0].key + '（' + list[0].c + ' 次）');
      return emit(lines);
    }
  });

  /* 37. 日活用户与峰值 */
  add('logs-daily-active', 'dev', '日活用户与峰值',
    '格式：每行“日期 用户”，日期为 YYYY-MM-DD，用户不含空格；同一用户同一天多次出现只计 1 个日活。按日期升序输出去重日活（DAU）、日活峰值日、最低日活日、平均日活、整个周期独立用户数，以及最后一天相对前一天的 DAU 变化率（最多展示 100 天）。',
    '2024-05-01 alice\n2024-05-01 bob\n2024-05-01 alice\n2024-05-02 alice\n2024-05-02 carol\n2024-05-03 bob\n2024-05-03 carol\n2024-05-03 dave', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴日期和用户');
      const days = new Map(), allUsers = new Set();
      for (const r of rows) {
        const f = fieldsOf(r.t);
        if (f.length !== 2) fail('第 ' + r.n + ' 行格式应为“日期 用户”');
        const [date, user] = f;
        const dm = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!dm) fail('第 ' + r.n + ' 行日期格式须为 YYYY-MM-DD');
        const y = Number(dm[1]), mo = Number(dm[2]), d = Number(dm[3]);
        const dt = new Date(Date.UTC(y, mo - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) fail('第 ' + r.n + ' 行日期不存在：' + date);
        if (!days.has(date)) days.set(date, new Set());
        days.get(date).add(user);
        allUsers.add(user);
      }
      const list = [...days.entries()].map(([date, set]) => ({ date, dau: set.size })).sort((a, b) => a.date.localeCompare(b.date));
      const totalDau = sum(list.map(x => x.dau));
      const peak = list.slice().sort((a, b) => b.dau - a.dau || a.date.localeCompare(b.date))[0];
      const low = list.slice().sort((a, b) => a.dau - b.dau || a.date.localeCompare(b.date))[0];
      function dailyChange(i, detail = false) {
        if (!i) return detail ? '仅 1 个活跃日，无法计算日环比' : '—';
        const prev = list[i - 1], last = list[i];
        if (Date.parse(last.date) - Date.parse(prev.date) !== 86400000) return '前一天无记录，无法计算日环比';
        const ch = (last.dau - prev.dau) / prev.dau * 100;
        return (ch >= 0 ? '+' : '') + fmt(ch) + '%' +
          (detail ? '（' + prev.date + ' ' + prev.dau + ' → ' + last.date + ' ' + last.dau + '）' : '');
      }
      const lines = [
        '原始记录数：' + rows.length + '；按日去重：' + totalDau + ' 人次；活跃天数：' + list.length + '；周期独立用户：' + allUsers.size + '；活跃日平均日活：' + fmt(totalDau / list.length),
        '日活峰值：' + peak.date + '（' + peak.dau + ' 人）；日活最低：' + low.date + '（' + low.dau + ' 人）；最后一天较前一天变化：' + dailyChange(list.length - 1,true),
        '逐日 DAU（最多展示 100 天）：'
      ];
      list.slice(0, 100).forEach((x, i) => lines.push((i + 1) + '. ' + x.date + '：' + x.dau + ' 人（较前一日 ' + dailyChange(i) + '）'));
      if (list.length > 100) lines.push('……其余 ' + (list.length - 100) + ' 天未展示');
      return emit(lines);
    }
  });

  /* 38. 响应体大小分布 */
  add('logs-response-size', 'dev', '响应体大小分布',
    '格式：每行一条标准 Nginx combined 日志，取 $body_bytes_sent（“-”按 0 字节计）。按 <1 KiB、1–<10 KiB、10–<100 KiB、100 KiB–<1 MiB、≥1 MiB 五档统计请求数与占比，输出总响应字节、平均字节、中位数、P95（最近秩法）、最大值及最大 3 个响应明细。',
    '203.0.113.10 - - [10/Oct/2024:13:55:36 +0800] "GET /api/orders HTTP/1.1" 200 512 "-" "Mozilla/5.0"\n203.0.113.11 - - [10/Oct/2024:13:55:37 +0800] "GET /api/home HTTP/1.1" 200 2048 "-" "Mozilla/5.0"\n203.0.113.12 - - [10/Oct/2024:13:55:38 +0800] "GET /api/list HTTP/1.1" 200 15360 "-" "Mozilla/5.0"\n203.0.113.13 - - [10/Oct/2024:13:55:39 +0800] "GET /api/detail HTTP/1.1" 200 204800 "-" "Mozilla/5.0"\n203.0.113.14 - - [10/Oct/2024:13:55:40 +0800] "GET /export HTTP/1.1" 200 1500000 "-" "Mozilla/5.0"\n203.0.113.15 - - [10/Oct/2024:13:55:41 +0800] "GET /empty HTTP/1.1" 204 - "-" "Mozilla/5.0"', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴 Nginx 组合日志');
      const list = rows.map(r => {
        const x = parseNginx(r.raw, r.n);
        return { line: r.n, bytes: x.bytes, method: x.method, target: x.target || x.request || '(无请求行)', status: x.status };
      });
      const total = list.length, totalBytes = sum(list.map(x => x.bytes));
      const sorted = sortNum(list.map(x => x.bytes));
      const buckets = [[0, 1024, '<1 KiB'], [1024, 10240, '1–<10 KiB'], [10240, 102400, '10–<100 KiB'], [102400, 1048576, '100 KiB–<1 MiB'], [1048576, Infinity, '≥1 MiB']];
      const counts = buckets.map(() => 0);
      for (const x of list) {
        for (let i = 0; i < buckets.length; i++) if (x.bytes >= buckets[i][0] && x.bytes < buckets[i][1]) { counts[i]++; break; }
      }
      const maxEntry = list.slice().sort((a, b) => b.bytes - a.bytes || a.line - b.line).slice(0, 3);
      const lines = [
        '请求数：' + total + '；响应体总量：' + fmtInt(totalBytes) + ' 字节（' + bytesFmt(totalBytes) + '）；平均：' + fmt(totalBytes / total) + ' 字节（' + bytesFmt(totalBytes / total) + '）',
        '中位数：' + fmt(percentile(sorted, 50)) + ' 字节（' + bytesFmt(percentile(sorted, 50)) + '）；P95：' + fmt(percentile(sorted, 95)) + ' 字节（' + bytesFmt(percentile(sorted, 95)) + '）；最大：' + fmt(sorted[sorted.length - 1]) + ' 字节（' + bytesFmt(sorted[sorted.length - 1]) + '）',
        '响应体大小分布（左闭右开）：'
      ];
      buckets.forEach((b, i) => lines.push('  ' + b[2].padEnd(18, ' ') + ' ' + String(counts[i]).padStart(5, ' ') + ' 个（' + pct(counts[i] / total) + '）'));
      lines.push('最大 3 个响应：');
      maxEntry.forEach((x, i) => lines.push('  ' + (i + 1) + '. 第 ' + x.line + ' 行 ' + fmtInt(x.bytes) + ' 字节（' + bytesFmt(x.bytes) + '） ' + (x.method && x.target ? x.method + ' ' + truncText(x.target, 60) : '(无有效请求行)') + ' → ' + x.status));
      lines.push('结论：≥1 MiB 的大响应共 ' + counts[4] + ' 个，占 ' + pct(counts[4] / total) + '，可结合业务判断是否压缩、分页或改为流式传输');
      return emit(lines);
    }
  });

  /* 39. 实体首末次出现与活跃跨度 */
  add('logs-entity-span', 'dev', '实体首末次出现与活跃跨度',
    '格式：每行“实体 时间”，实体不含空格，时间支持 YYYY-MM-DD[T ]HH:mm:ss（可带小数秒，不含时区），行顺序不限。按时间排序后计算每个实体的首次出现、末次出现、出现次数与活跃跨度（末次−首次），按跨度降序列出前 10 个实体；输出实体总数、记录总数、平均跨度与最长活跃实体。',
    'order-1001 2024-05-01 10:00:00\norder-1001 2024-05-01 10:25:00\norder-1002 2024-05-01 10:05:00\norder-1002 2024-05-01 10:35:00\norder-1001 2024-05-01 10:50:00\njob-7 2024-05-01 10:10:00', {
    '处理': s => {
      const rows = nonEmpty(s, '请粘贴实体和时间');
      const map = new Map();
      for (const r of rows) {
        const line = r.raw.trim();
        const sp = line.search(/\s/);
        if (sp <= 0) fail('第 ' + r.n + ' 行格式应为“实体 时间”');
        const entity = line.slice(0, sp);
        const timeText = line.slice(sp + 1).trim();
        const t = parseTimeToken(timeText, '第 ' + r.n + ' 行');
        if (t.hasZone) fail('第 ' + r.n + ' 行时间不支持时区后缀，请使用 YYYY-MM-DD HH:mm:ss');
        if (!map.has(entity)) map.set(entity, { entity, first: t.key, last: t.key, count: 0 });
        const e = map.get(entity);
        e.first = Math.min(e.first, t.key);
        e.last = Math.max(e.last, t.key);
        e.count++;
      }
      const list = [...map.values()].map(x => ({ ...x, spanSec: (x.last - x.first) / 1000 })).sort((a, b) => b.spanSec - a.spanSec || a.entity.localeCompare(b.entity));
      const avgSpan = mean(list.map(x => x.spanSec));
      const lines = [
        '实体数：' + list.length + '；记录数：' + rows.length + '；平均活跃跨度：' + fmt(avgSpan) + ' 秒（' + humanSeconds(avgSpan) + '）',
        '最长活跃实体：' + list[0].entity + '（' + humanSeconds(list[0].spanSec) + '，' + list[0].count + ' 次，' + formatKey(list[0].first) + ' → ' + formatKey(list[0].last) + '）',
        '实体活跃跨度排行（最多前 10 个）：'
      ];
      list.slice(0, 10).forEach((x, i) => {
        lines.push((i + 1) + '. ' + x.entity + '：首次 ' + formatKey(x.first) + '，末次 ' + formatKey(x.last) + '，跨度 ' + humanSeconds(x.spanSec) + '（' + fmt(x.spanSec) + ' 秒），出现 ' + x.count + ' 次');
      });
      if (list.length > 10) lines.push('……其余 ' + (list.length - 10) + ' 个实体未展示');
      return emit(lines);
    }
  });

  /* 40. 日志静默时段检测 */
  add('logs-silence-gap', 'dev', '日志静默时段检测',
    '格式：首行输入静默阈值（分钟，>0，可为小数），其后每行一条以时间戳开头的日志（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss、ISO 8601，可带小数秒与 Z/±HH:MM 时区）。按时间排序后比较相邻日志，间隔严格大于阈值即记为静默区间；输出静默区间数量、静默总时长、最大静默区间与前 10 个最长静默区间（带时区日志统一换算为 UTC 展示）。',
    '5\n2024-05-01 10:00:00 INFO 服务启动\n2024-05-01 10:03:00 INFO 心跳\n2024-05-01 10:15:00 INFO 恢复处理\n2024-05-01 10:16:00 INFO 任务完成\n2024-05-01 10:40:00 INFO 下一轮开始', {
    '处理': s => {
      const { head, rows } = headRows(s, '请输入静默阈值和带时间戳的日志');
      const threshold = nonneg(head, '静默阈值（分钟）', true);
      if (!rows.length) fail('请在阈值后粘贴至少一行带时间戳的日志');
      const list = rows.map(r => {
        const t = leadingTime(r.raw);
        if (!t) fail('第 ' + r.n + ' 行行首不是可识别的时间戳（支持 YYYY-MM-DD HH:mm:ss、YYYY/MM/DD HH:mm:ss 和 ISO 8601）');
        return { key: t.key, n: r.n };
      }).sort((a, b) => a.key - b.key || a.n - b.n);
      const lines = ['日志条数：' + list.length + '；静默阈值：' + fmt(threshold) + ' 分钟（间隔严格大于阈值才计为静默）'];
      if (list.length < 2) {
        lines.push('仅 1 条日志，无法形成相邻间隔');
        return emit(lines);
      }
      const thresholdSec = threshold * 60;
      let maxGapSec = 0, maxGapStart = null, maxGapEnd = null;
      const gaps = [];
      for (let i = 1; i < list.length; i++) {
        const gapSec = (list[i].key - list[i - 1].key) / 1000;
        if (i === 1 || gapSec > maxGapSec) { maxGapSec = gapSec; maxGapStart = list[i - 1].key; maxGapEnd = list[i].key; }
        if (gapSec > thresholdSec + 1e-9) gaps.push({ start: list[i - 1].key, end: list[i].key, gapSec });
      }
      if (!gaps.length) {
        lines.push('未发现超过阈值的静默时段；最大相邻间隔 ' + humanSeconds(maxGapSec) + '（' + formatKey(maxGapStart) + ' → ' + formatKey(maxGapEnd) + '）');
        return emit(lines);
      }
      gaps.sort((a, b) => b.gapSec - a.gapSec || a.start - b.start);
      const totalSilence = sum(gaps.map(g => g.gapSec));
      lines.push('静默区间数：' + gaps.length + '；静默总时长：' + humanSeconds(totalSilence) + '（' + fmt(totalSilence) + ' 秒）');
      lines.push('最大静默：' + humanSeconds(gaps[0].gapSec) + '（' + formatKey(gaps[0].start) + ' → ' + formatKey(gaps[0].end) + '）');
      lines.push('最长静默区间（最多前 10 个，时间为 UTC 基准，无时区日志保持原书写时间）：');
      gaps.slice(0, 10).forEach((g, i) => lines.push((i + 1) + '. ' + formatKey(g.start) + ' → ' + formatKey(g.end) + '：' + humanSeconds(g.gapSec) + '（' + fmt(g.gapSec) + ' 秒）'));
      if (gaps.length > 10) lines.push('……其余 ' + (gaps.length - 10) + ' 个静默区间未展示');
      return emit(lines);
    }
  });

  /* ---------- Node 自测 ---------- */
  if (typeof module !== 'undefined' && typeof require === 'function' && require.main === module) (() => {
    let passed = 0, failed = 0;
    const ok = (name, cond) => { if (cond) passed++; else { failed++; console.error('失败：' + name); } };
    const run = (id, s) => {
      const t = local[id];
      if (!t) throw Error('未注册工具：' + id);
      return t.actions['处理'](s);
    };
    const expect = (id, s, want) => {
      try {
        const got = run(id, s);
        if (got === want) passed++;
        else { failed++; console.error('失败：' + id + '\n  期望：' + JSON.stringify(want) + '\n  实际：' + JSON.stringify(got)); }
      } catch (e) { failed++; console.error('失败：' + id + ' 抛出异常：' + e.message); }
    };
    const expectMatch = (id, s, re) => {
      try {
        const got = run(id, s);
        if (re.test(got)) passed++;
        else { failed++; console.error('失败：' + id + ' 不匹配 ' + re + '\n  实际：' + JSON.stringify(got)); }
      } catch (e) { failed++; console.error('失败：' + id + ' 抛出异常：' + e.message); }
    };
    const expectThrow = (id, s, re) => {
      try { run(id, s); failed++; console.error('失败：' + id + ' 应报错但返回了结果'); }
      catch (e) { ok(id + ' 报错信息：' + e.message, e instanceof Error && re.test(e.message)); }
    };
    const sample = id => local[id].sample;

    /* 结构与示例 */
    const metas = Object.values(local), ids = Object.keys(local);
    ok('注册 40 项', ids.length === 40);
    ok('id 唯一且带 logs- 前缀', new Set(ids).size === 40 && metas.every(t => /^logs-[a-z0-9-]+$/.test(t.id) && t.cat === 'dev'));
    ok('中文名唯一', new Set(metas.map(t => t.name)).size === 40);
    ok('说明均含格式', metas.every(t => t.name.trim() && /格式：/.test(t.desc)));
    ok('单一处理动作', metas.every(t => Object.keys(t.actions).length === 1 && typeof t.actions['处理'] === 'function'));
    for (const t of metas) {
      try {
        const r = t.actions['处理'](t.sample);
        ok(t.id + ' 示例返回非空字符串', typeof r === 'string' && r.trim() !== '' && !/NaN|Infinity|undefined/.test(r));
      } catch (e) { failed++; console.error('失败：' + t.id + ' 示例异常：' + e.message); }
      for (const fn of Object.values(t.actions)) {
        try { fn(''); failed++; console.error('失败：' + t.id + ' 空输入应报错'); } catch (e) { ok(t.id + ' 空输入中文报错', e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)); }
      }
    }

    /* 1–5 清洗 */
    expect('logs-ansi-clean', sample('logs-ansi-clean'), '2024-05-01 10:00:00 INFO 服务启动\nERROR 支付失败\n进度 100%\naXY 完成');
    expectThrow('logs-ansi-clean', '\u001b[31m\u001b[0m', /没有可显示/);
    expect('logs-ansi-clean', 'A\tB\x07C', 'A\tBC');

    expect('logs-space-clean', sample('logs-space-clean'), '2024-05-01 10:00:00 INFO 服务启动\n\n2024-05-01 10:00:01 WARN 磁盘 82%\n\n2024-05-01 10:00:02 ERROR 写入失败');
    expect('logs-space-clean', '  a  \n\u3000\n\n b\t', 'a\n\nb');
    expectThrow('logs-space-clean', '  \n\t\n', /没有可清理/);

    expect('logs-collapse-repeat', sample('logs-collapse-repeat'),
      '2024-05-01 10:00:01 WARN 连接池等待耗尽  [×2]\n2024-05-01 10:00:03 INFO 请求完成\n2024-05-01 10:00:04 ERROR 下游超时  [×3]\n2024-05-01 10:00:07 INFO 请求完成');
    expect('logs-collapse-repeat', 'a   \n\na', 'a  [×2]');
    expect('logs-collapse-repeat', 'a\n \na', 'a  [×2]');
    expect('logs-collapse-repeat', 'a', 'a');

    expectMatch('logs-join-stack', sample('logs-join-stack'), /^2024-05-01 10:00:01 ERROR 订单创建失败 ⏎ java\.lang\.IllegalStateException: 库存锁定失败 ⏎ at com\.acme\.OrderService\.create\(OrderService\.java:42\) ⏎ at com\.acme\.Api\.handle\(Api\.java:18\) ⏎ Caused by: java\.sql\.SQLException: timeout ⏎ at com\.acme\.Db\.query\(Db\.java:77\)\n2024-05-01 10:00:02 INFO 下一步任务开始$/);
    expectMatch('logs-join-stack', '2024-05-01 10:00:00 ERROR x\nTraceback (most recent call last):\n  File "a.py", line 1, in <module>\nValueError: bad', /^2024-05-01 10:00:00 ERROR x ⏎ Traceback \(most recent call last\): ⏎ File "a\.py", line 1, in <module> ⏎ ValueError: bad$/);
    expectThrow('logs-join-stack', '    at stack.without.main(F.java:1)', /前面没有日志主行/);

    expect('logs-unescape', sample('logs-unescape'), '2024-05-01 10:00:00 INFO msg="{"user":"小明","note":"第一行\n第二行\t完成"}"\n2024-05-01 10:00:01 INFO code=中文 keep=\\q slash=\\');
    expectMatch('logs-unescape', 'a\\\\nb', /^a\\nb$/);
    expect('logs-unescape', 'a\\qb', 'a\\qb');
    expectMatch('logs-unescape', '\\u4e2d\\u6587', /^中文$/);
    expectThrow('logs-unescape', '\\n\\t', /没有可显示/);

    expectMatch('logs-truncate', sample('logs-truncate'), /^2024-05-01 10:00:00 INFO 订单创建成功 order=2…\n2024-05-01 10:00:01 ERROR 下游支付服务响应超时，已自…\n2024-05-01 10:00:02 INFO 完成$/);
    expect('logs-truncate', '10\nabcdefghij\nabcdefghijk', 'abcdefghij\nabcdefghi…');
    expect('logs-truncate', '10\n😀😀😀😀😀😀😀😀😀😀\n😀😀😀😀😀😀😀😀😀😀😀', '😀😀😀😀😀😀😀😀😀😀\n😀😀😀😀😀😀😀😀😀…');
    expectThrow('logs-truncate', '9\na', /最大字符数须为 10 到 500 的整数/);
    expectThrow('logs-truncate', '10', /至少一行日志/);

    expectMatch('logs-noise-filter', sample('logs-noise-filter'), /GET \/api\/orders/);
    expectMatch('logs-noise-filter', sample('logs-noise-filter'), /POST \/api\/pay/);
    ok('logs-noise-filter 过滤 3 行', !/healthz|\/ready|\/ping/.test(run('logs-noise-filter', sample('logs-noise-filter'))));
    expectMatch('logs-noise-filter', 'GET /healthz 200\nkube-probe 200', /已过滤 2 行.*无剩余日志/);

    /* 8 脱敏 */
    const maskOut = run('logs-mask-sensitive', sample('logs-mask-sensitive'));
    ok('logs-mask-sensitive 邮箱', maskOut.includes('z***@example.com') && !maskOut.includes('zhang.san@example.com'));
    ok('logs-mask-sensitive 手机', maskOut.includes('138****5678') && !maskOut.includes('13812345678'));
    ok('logs-mask-sensitive 密码/令牌', maskOut.includes('password=***') && maskOut.includes('token="***"') && !maskOut.includes('tok_9f8e7d') && !maskOut.includes('Abc123!'));
    ok('logs-mask-sensitive Bearer', maskOut.includes('Authorization: Bearer ***') && !maskOut.includes('eyJhbGci'));
    ok('logs-mask-sensitive 身份证', maskOut.includes('110101********1234') && !maskOut.includes('110101199003071234'));
    expect('logs-mask-sensitive', '普通日志 无敏感信息', '普通日志 无敏感信息');
    expectMatch('logs-mask-sensitive', 'token=abc; user=alice', /^token=\*\*\*; user=alice$/);
    expect('logs-mask-sensitive', 'Cookie: sid=xyz; uid=1', 'Cookie: ***');
    expect('logs-mask-sensitive', 'Authorization: Basic dXNlcjpwYXNz', 'Authorization: Basic ***');
    expectMatch('logs-mask-sensitive', 'ctx Cookie: sid=xyz; uid=1', /^ctx Cookie: \*\*\*; uid=1$/);
    expectMatch('logs-mask-sensitive', '{"password":"p@ss","name":"张三"}', /^\{"password":"\*\*\*","name":"张三"\}$/);
    expectThrow('logs-mask-sensitive', '  \n ', /请粘贴日志文本/);

    /* 9 KV 转 CSV */
    expect('logs-kv-to-csv', sample('logs-kv-to-csv'),
      'ts,level,user,msg,latency_ms,code\n2024-05-01T10:00:00,info,张三,登录成功,32,\n2024-05-01T10:00:05,error,李四,"支付失败, 重试",,500\n2024-05-01T10:00:09,warn,王五,库存不足,41,');
    expect('logs-kv-to-csv', 'a=1 b="x \\"y\\" z"\nc=2', 'a,b,c\n1,"x ""y"" z",\n,,2');
    expect('logs-kv-to-csv', 'a="x\\ny"', 'a\n"x\ny"');
    expectThrow('logs-kv-to-csv', '2024-05-01T10:00:00 INFO hello', /缺少等号|字段名不合法/);
    expectThrow('logs-kv-to-csv', 'a=1 a=2', /字段重复：a/);
    expectThrow('logs-kv-to-csv', 'a="oops', /引号值未闭合/);

    /* 10 级别标准化 */
    expect('logs-level-normalize', sample('logs-level-normalize'),
      '2024-05-01 10:00:00 [WARN] 磁盘使用率 82%\n[ERROR] 连接数据库失败\n[INFO] 服务启动完成\n[FATAL] 内存不足，进程退出\n2024-05-01 10:00:05 [DEBUG] 缓存命中');
    expect('logs-level-normalize', 'warning: 磁盘\n[critical] 挂了\ninfo 完成', '[WARN] 磁盘\n[FATAL] 挂了\n[INFO] 完成');
    expectThrow('logs-level-normalize', 'notice 未知级别', /无法识别|未找到可识别的日志级别/);
    expectThrow('logs-level-normalize', '2024-05-01 10:00:00 hello world', /行首级别无法识别|未找到可识别的日志级别/);

    /* 11 时间排序 */
    expect('logs-sort-time', sample('logs-sort-time'),
      '2024-05-01T10:00:01+08:00 INFO 时区换算后最早\n2024-05-01 02:00:02Z INFO UTC 时间\n2024-05-01 10:00:03 INFO 第二条\n2024/05/01 10:00:04 INFO 第三条之前\n2024-05-01 10:00:05 INFO 第三条到达');
    expect('logs-sort-time', '2024-05-01 10:00:00 B\n2024-05-01 10:00:00 A\n2024-05-01 09:59:59 C', '2024-05-01 09:59:59 C\n2024-05-01 10:00:00 B\n2024-05-01 10:00:00 A');
    expect('logs-sort-time', '[2024-05-01 10:00:02] B\n[2024-05-01 10:00:01] A', '[2024-05-01 10:00:01] A\n[2024-05-01 10:00:02] B');
    expect('logs-sort-time', '[2024-05-01T10:00:00.123456Z] b\n2024-05-01T10:00:00.123400Z a', '2024-05-01T10:00:00.123400Z a\n[2024-05-01T10:00:00.123456Z] b');
    expectThrow('logs-sort-time', '2024-02-30 10:00:00 不存在', /不是可识别的时间戳/);
    expectThrow('logs-sort-time', 'INFO 无时间', /不是可识别的时间戳/);

    /* 12 根因 */
    expectMatch('logs-root-cause', sample('logs-root-cause'), /共识别 2 个错误块（输入 3 个块/);
    expectMatch('logs-root-cause', sample('logs-root-cause'), /根因 1（来自 Caused by）：java\.sql\.SQLException: timeout/);
    expectMatch('logs-root-cause', sample('logs-root-cause'), /根因 2（来自 异常行）：java\.lang\.NullPointerException: callback 为空/);
    expectMatch('logs-root-cause', 'x ERROR 失败\nCaused by: AException: a\nCaused by: BException: b', /根因 1（来自 Caused by）：BException: b/);
    expectMatch('logs-root-cause', 'x ERROR 失败\nError: connect ECONNREFUSED', /根因 1（来自 异常行）：Error: connect ECONNREFUSED/);
    expectThrow('logs-root-cause', '普通日志\n没有异常信息', /未找到异常根因/);

    /* 13–17 结构化日志 */
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /请求总数：6；独立客户端 IP：3/);
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /响应体总量：3,584 字节（3\.5 KiB）；平均每请求：597\.33 字节/);
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /2xx 3（50%）；3xx 1（16\.67%）；4xx 1（16\.67%）；5xx 1（16\.67%）/);
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /错误率（4xx\+5xx）：33\.33%/);
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /请求方法：GET 5 次，POST 1 次/);
    expectMatch('logs-nginx-summary', sample('logs-nginx-summary'), /1\. \/api\/orders：2 次（33\.33%）/);
    expectThrow('logs-nginx-summary', 'not a log line', /不是标准 Nginx 组合日志格式/);
    expectThrow('logs-nginx-summary', '1.2.3.4 - - [31/Feb/2024:10:00:00 +0800] "GET / HTTP/1.1" 200 1 "-" "ua"', /日期不存在/);

    expectMatch('logs-json-api', sample('logs-json-api'), /请求总数：6；路径数：3；整体错误率（status≥400）：33\.33%（2 \/ 6）/);
    expectMatch('logs-json-api', sample('logs-json-api'), /整体延迟：平均 73\.33 ms，P95 130 ms/);
    expectMatch('logs-json-api', sample('logs-json-api'), /1\. \/api\/orders：请求 3（50%），错误 1（33\.33%），平均 65\.67 ms，P95 120 ms，最大 120 ms/);
    expectMatch('logs-json-api', sample('logs-json-api'), /P95 最高路径：\/api\/pay（130 ms）/);
    expectThrow('logs-json-api', '{bad}', /第 1 行不是有效 JSON/);
    expectThrow('logs-json-api', '[1,2]', /第 1 行须为 JSON 对象/);
    expectThrow('logs-json-api', '{"path":"/a","status":99,"latency_ms":1}', /status 须为 100–599 的整数/);
    expectThrow('logs-json-api', '{"path":"/a","status":200,"latency_ms":-1}', /latency_ms 须为非负数字/);

    expectMatch('logs-csv-service', sample('logs-csv-service'), /日志总数：6；服务数：3；整体错误率（ERROR\+FATAL）：50%\uff1b|日志总数：6；服务数：3；整体错误率（ERROR\+FATAL）：50%/);
    expectMatch('logs-csv-service', sample('logs-csv-service'), /1\. order：3 条（50%），ERROR\/FATAL 2 条，WARN 0 条，错误率 66\.67%/);
    expectMatch('logs-csv-service', sample('logs-csv-service'), /2\. pay：2 条（33\.33%），ERROR\/FATAL 1 条，WARN 1 条，错误率 50%/);
    expectMatch('logs-csv-service', sample('logs-csv-service'), /错误率最高服务：order（66\.67%，2 \/ 3）/);
    expectMatch('logs-csv-service', 'time,service,level\n10:00,a,NOTICE\n10:01,b,warning', /WARN 1（50%）；其他 1（50%）/);
    expectThrow('logs-csv-service', 'time,message\n10:00,x', /须包含 service 和 level/);
    expectThrow('logs-csv-service', 'time,service,level\n10:00,a', /列，与表头的 3 列不一致/);
    expectThrow('logs-csv-service', 'service,level,message\na,INFO,"未闭合', /引号未闭合/);
    expectThrow('logs-csv-service', 'time,service,level\n10:00,a,INFO\n\n10:01,b', /第 4 行有 2 列，与表头的 3 列不一致/);
    expectMatch('logs-csv-service', 'time,service,level\n10:00,a,INFO\n\n10:01,b,ERROR', /日志总数：2；服务数：2；整体错误率（ERROR\+FATAL）：50%/);

    expectMatch('logs-syslog-summary', sample('logs-syslog-summary'), /日志总数：7；主机数：3；程序数：5/);
    expectMatch('logs-syslog-summary', sample('logs-syslog-summary'), /最活跃主机：web01（71\.43%）/);
    expectMatch('logs-syslog-summary', sample('logs-syslog-summary'), /最活跃程序：nginx（42\.86%）/);
    expectMatch('logs-syslog-summary', 'Feb 29 00:00:00 host app: ok', /日志总数：1/);
    expectThrow('logs-syslog-summary', 'Apr 31 00:00:00 host app: bad', /不是标准 Syslog 格式/);
    expectThrow('logs-syslog-summary', '2024-05-01 10:00:00 INFO x', /不是标准 Syslog 格式/);

    expectMatch('logs-trace-summary', sample('logs-trace-summary'), /链路数：3；span 总数：8；平均每链路 span 数：2\.67；span 耗时合计：703 ms/);
    expectMatch('logs-trace-summary', sample('logs-trace-summary'), /1\. trace-c：合计 415 ms，span 3 个，覆盖服务 2 个，最长 span 210 ms（SearchService）/);
    expectMatch('logs-trace-summary', sample('logs-trace-summary'), /2\. trace-a：合计 213 ms，span 3 个，覆盖服务 3 个，最长 span 120 ms（OrderService）/);
    expectMatch('logs-trace-summary', sample('logs-trace-summary'), /最慢链路.*\n[\s\S]*服务耗时 Top/);
    expectMatch('logs-trace-summary', sample('logs-trace-summary'), /1\. SearchService \| 2 次 \| 400 ms \| 200 ms \| 56\.9%/);
    expectThrow('logs-trace-summary', 'trace-a Svc', /格式应为/);
    expectThrow('logs-trace-summary', 'trace-a Svc -1', /不能为负数/);

    /* 18–22 事件统计 */
    expectMatch('logs-level-count', sample('logs-level-count'), /日志总数：8；已识别级别：6；未识别：2/);
    expectMatch('logs-level-count', sample('logs-level-count'), /ERROR：2 条（25%）/);
    expectMatch('logs-level-count', sample('logs-level-count'), /FATAL：1 条（12\.5%）/);
    expectMatch('logs-level-count', sample('logs-level-count'), /主导级别：ERROR（2 条，25%）/);
    expectMatch('logs-level-count', sample('logs-level-count'), /错误及以上（ERROR\+FATAL）：3 条，占全部日志 37\.5%/);
    expectThrow('logs-level-count', '只有普通消息\n没有任何级别', /未识别到日志级别/);

    expectMatch('logs-hourly', sample('logs-hourly'), /日志总数：7；峰值小时：14 时（3 条，42\.86%）；零日志小时数：20/);
    expectMatch('logs-hourly', sample('logs-hourly'), /14 时 \| █+ +3 条  42\.9%/);
    expectMatch('logs-hourly', '2024-05-01T09:00:00+08:00 a\n2024-05-01T22:00:00+08:00 b', /峰值小时：09 时（1 条，50%）/);
    expectThrow('logs-hourly', '没有时间的日志', /不是可识别的时间戳/);

    expectMatch('logs-heatmap', sample('logs-heatmap'), /日志总数：8；活跃时段：6 \/ 42；峰值时段：周一 08–12（2 条，25%）/);
    expectMatch('logs-heatmap', sample('logs-heatmap'), /周三\t0\t0\t1\t0\t0\t2\t3/);
    expectMatch('logs-heatmap', sample('logs-heatmap'), /次高峰时段：周三 20–24（2 条）；周日 08–12（1 条）；周二 12–16（1 条）/);
    expectThrow('logs-heatmap', '2024-05-01 25:00:00 x', /不是可识别的时间戳/);

    const tplOut = run('logs-template-mining', sample('logs-template-mining'));
    expectMatch('logs-template-mining', sample('logs-template-mining'), /日志总数：5；不同模板数：3；Top 3 模板覆盖 100% 的日志/);
    ok('logs-template-mining 数值与时间归一', tplOut.includes('INFO 用户 <N> 登录成功，耗时 <N>ms') && tplOut.includes('ERROR 订单 A-<N> 支付失败：超时') && tplOut.includes('WARN 库存不足：SKU-<N> 剩余 <N> 件'));
    expectMatch('logs-template-mining', '2024-05-01 10:00:00 INFO id=550e8400-e29b-41d4-a716-446655440000 ip=10.0.0.1 flag=0x1f msg="hello 123"', /INFO id=<UUID> ip=<IP> flag=<HEX> msg=<STR>/);
    expectMatch('logs-template-mining', '10:00:01 WARN retry=3', /WARN retry=<N>/);

    expectMatch('logs-exception-top', sample('logs-exception-top'), /识别异常的行数：5 \/ 6；异常类型数：4；类型命中合计：5 次/);
    expectMatch('logs-exception-top', sample('logs-exception-top'), /1\. java\.net\.SocketTimeoutException：2 行（40%），首次出现于第 3 行/);
    expectMatch('logs-exception-top', sample('logs-exception-top'), /最常见异常：java\.net\.SocketTimeoutException（2 行）/);
    expectMatch('logs-exception-top', 'a Error: x\nb Error: y\nc java.lang.Error', /1\. Error：2 行（66\.67%）/);
    expectMatch('logs-exception-top', 'a\nb TimeoutError x\nc rusqlite.Error', /TimeoutError：1 行/);
    expectThrow('logs-exception-top', 'ERROR 只是普通错误日志，没有异常类名', /未识别到异常类型/);

    expectMatch('logs-keyword-count', sample('logs-keyword-count'), /日志行数：4；关键词数：3；总命中次数：8（不区分大小写）/);
    expectMatch('logs-keyword-count', sample('logs-keyword-count'), /1\. 超时：出现 3 次，命中 2 行（行命中率 50%），占全部命中的 37\.5%/);
    expectMatch('logs-keyword-count', sample('logs-keyword-count'), /2\. error：出现 3 次，命中 3 行（行命中率 75%），占全部命中的 37\.5%/);
    expectMatch('logs-keyword-count', sample('logs-keyword-count'), /3\. 失败：出现 2 次，命中 2 行（行命中率 50%），占全部命中的 25%/);
    expectMatch('logs-keyword-count', 'a,b\naaaa\nbb', /1\. a：出现 4 次，命中 1 行/);
    expectMatch('logs-keyword-count', 'a,b\nhello\nworld', /所有关键词均未命中/);
    expectThrow('logs-keyword-count', 'a,,b\nx', /含空项/);
    expectThrow('logs-keyword-count', 'a,A\nx', /关键词重复/);
    expectThrow('logs-keyword-count', 'a,b', /请.*粘贴至少一行日志/);

    /* 24 IP */
    const ipOut = run('logs-ip-top', sample('logs-ip-top'));
    expectMatch('logs-ip-top', sample('logs-ip-top'), /日志行数：6；含 IP 的行数：5；不同 IP 数：3；IP 命中合计：6 次/);
    expectMatch('logs-ip-top', sample('logs-ip-top'), /1\. 203\.0\.113\.5：命中 3 行，占 IP 命中 50%，占全部日志行 50%/);
    expectMatch('logs-ip-top', sample('logs-ip-top'), /2\. 198\.51\.100\.7：命中 2 行/);
    ok('logs-ip-top IPv6 命中', ipOut.includes('2001:db8::1：命中 1 行'));
    expectMatch('logs-ip-top', 'a 256.1.1.1\nb 1.2.3\nc 10.0.0.1:80', /1\. 10\.0\.0\.1：命中 1 行/);
    expectThrow('logs-ip-top', '这里没有 IP 地址 256.256.256.256', /未在日志中识别/);

    /* 25 登录 */
    expectMatch('logs-failed-login', sample('logs-failed-login'), /登录尝试：8 次；成功 2 次，失败 6 次；整体成功率：25%；独立 IP：3 个/);
    expectMatch('logs-failed-login', sample('logs-failed-login'), /触发告警 IP：1 个（203\.0\.113\.5）/);
    expectMatch('logs-failed-login', sample('logs-failed-login'), /1\. 203\.0\.113\.5：失败 4 次 \/ 成功 1 次（失败占全部失败 66\.67%）  \[告警\]/);
    expectMatch('logs-failed-login', sample('logs-failed-login'), /2\. 198\.51\.100\.7：失败 2 次 \/ 成功 0 次/);
    expectMatch('logs-failed-login', '3\n1700000000 10.0.0.1 ok\n1700000001 10.0.0.1 success', /未发现登录失败记录/);
    expectThrow('logs-failed-login', '3\n2024-05-01T10:00:00 999.1.1.1 失败', /IP 地址不合法/);
    expectThrow('logs-failed-login', '3\n2024-05-01T10:00:00 10.0.0.1 未知', /结果须为/);
    expectThrow('logs-failed-login', '3\n2024-05-01 10:00:00 10.0.0.1 失败', /格式应为/);

    /* 26 耗时字段 */
    expectMatch('logs-duration-stats', sample('logs-duration-stats'), /命中耗时字段：6 次，分布在 5 \/ 5 行/);
    expectMatch('logs-duration-stats', sample('logs-duration-stats'), /最小 \/ 平均 \/ 中位数 \/ P95（最近秩法）\/ 最大：35 \/ 355 \/ 185 \/ 1200 \/ 1200 ms/);
    expectMatch('logs-duration-stats', sample('logs-duration-stats'), /1\. 第 5 行：1200 ms  2024-05-01 10:00:05 ERROR 超时 took 1200ms/);
    expectMatch('logs-duration-stats', sample('logs-duration-stats'), /2\. 第 3 行：480 ms/);
    expectMatch('logs-duration-stats', '耗时=35ms latency_ms=50 rt=0.2', /：35 \/ 95 \/ 50 \/ 200 \/ 200 ms/);
    expectMatch('logs-duration-stats', '耗时=35 latency_ms=50 rt=0.2', /命中耗时字段：2 次/);
    expectThrow('logs-duration-stats', '耗时=35 没有单位', /未识别到耗时字段/);
    expectThrow('logs-duration-stats', '没有任何耗时信息', /未识别到耗时字段/);

    /* 27 UA */
    expectMatch('logs-user-agent', sample('logs-user-agent'), /日志总数：8；终端类别数：7/);
    expectMatch('logs-user-agent', sample('logs-user-agent'), /1\. Chrome：2 次（25%）/);
    expectMatch('logs-user-agent', sample('logs-user-agent'), /Safari：1 次/);
    expectMatch('logs-user-agent', sample('logs-user-agent'), /Edge：1 次/);
    expectMatch('logs-user-agent', sample('logs-user-agent'), /占比最高：Chrome（25%）/);
    expectMatch('logs-user-agent', '1.2.3.4 - - [10/Oct/2024:13:55:36 +0800] "GET / HTTP/1.1" 200 1 "-" "MicroMessenger/8.0 Chrome/100"', /微信内置浏览器：1 次/);
    expectThrow('logs-user-agent', 'curl/8.0', /不是标准 Nginx 组合日志格式/);

    /* 28 Referer */
    expectMatch('logs-referer-top', sample('logs-referer-top'), /日志总数：8；直接访问：2（25%）；外部来源域名数：3/);
    expectMatch('logs-referer-top', sample('logs-referer-top'), /1\. www\.google\.com：3 次（37\.5%）/);
    expectMatch('logs-referer-top', sample('logs-referer-top'), /2\. example\.com：2 次（25%）/);
    expectMatch('logs-referer-top', sample('logs-referer-top'), /3\. m\.baidu\.com：1 次（12\.5%）/);
    expectMatch('logs-referer-top', sample('logs-referer-top'), /最大外部来源：www\.google\.com（3 次）/);
    expectMatch('logs-referer-top', '1.2.3.4 - - [10/Oct/2024:13:55:36 +0800] "GET / HTTP/1.1" 200 1 "not a url" "ua"', /无效来源：1（100%）/);

    /* 29 漏斗 */
    expectMatch('logs-funnel', sample('logs-funnel'), /用户数：4；事件记录：10；漏斗步骤：4/);
    expectMatch('logs-funnel', sample('logs-funnel'), /1\. 浏览商品：4 人（较上一步 100%，总体 100%）/);
    expectMatch('logs-funnel', sample('logs-funnel'), /2\. 加入购物车：3 人（较上一步 75%，总体 75%）/);
    expectMatch('logs-funnel', sample('logs-funnel'), /3\. 提交订单：2 人（较上一步 66\.67%，总体 50%）/);
    expectMatch('logs-funnel', sample('logs-funnel'), /4\. 支付成功：1 人（较上一步 50%，总体 25%）/);
    expectMatch('logs-funnel', sample('logs-funnel'), /最大流失步骤：提交订单 → 支付成功，流失 1 人（该步转化率 50%）/);
    expectMatch('logs-funnel', 'A,B\nu A\nu B\nv A\nv A', /1\. A：2 人.*\n2\. B：1 人（较上一步 50%，总体 50%）/s);
    expectMatch('logs-funnel', 'A,B,C\nu A\nu B\nu C', /所有完成首个事件的用户均走完全部步骤，无流失/);
    expectThrow('logs-funnel', 'A,B\nX B', /没有任何用户完成首个事件/);
    expectThrow('logs-funnel', 'A,A\nu A', /漏斗步骤不能重复/);

    /* 30 会话 */
    expectMatch('logs-session', sample('logs-session'), /用户数：3；事件数：7；会话数：5；人均会话：1\.67；平均每会话事件：1\.4/);
    expectMatch('logs-session', sample('logs-session'), /平均会话时长：240 秒（4 分 0 秒）；跳出会话（仅 1 个事件）：3 个（60%）/);
    expectMatch('logs-session', sample('logs-session'), /最长会话：u1，10 分 0 秒（2 个事件，2024-05-01 10:00:00 至 2024-05-01 10:10:00）/);
    expectMatch('logs-session', '20\n2024-05-01 10:00:00 u1 a\n2024-05-01 10:20:01 u1 b', /会话数：2/);
    expectMatch('logs-session', '20\n2024-05-01 10:00:00 u1 a\n2024-05-01 10:20:01 u1 b', /跳出会话（仅 1 个事件）：2 个（100%）/);
    expectMatch('logs-session', '20\n2024-05-01 10:00:00 u1 a\n2024-05-01 10:20:00 u1 b', /会话数：1/);
    expectThrow('logs-session', '0\n2024-05-01 10:00:00 u1 a', /会话超时分钟必须大于 0/);
    expectThrow('logs-session', '20\n2024-05-01 10:00:00 u1', /格式应为/);

    /* 31 转移 */
    expectMatch('logs-transition', sample('logs-transition'), /事件数：9；用户数：3；转移总数：6/);
    expectMatch('logs-transition', sample('logs-transition'), /1\. 浏览 → 加购：2 次（占全部转移 33\.33%）/);
    expectMatch('logs-transition', 'u1 A\nu2 B', /没有可统计的事件转移/);
    expectThrow('logs-transition', 'u1 A B', /格式应为/);

    /* 32 活跃 */
    expectMatch('logs-user-activity', sample('logs-user-activity'), /事件总数：10；独立用户：3；人均事件：3\.33；用户事件数中位数：3/);
    expectMatch('logs-user-activity', sample('logs-user-activity'), /1\. u1：6 个事件（60%），涉及 5 种事件类型/);
    expectMatch('logs-user-activity', sample('logs-user-activity'), /用户事件数分档：1 次 1 人（33\.33%）；2–4 次 1 人（33\.33%）；5–9 次 1 人（33\.33%）；≥10 次 0 人（0%）/);
    expectMatch('logs-user-activity', sample('logs-user-activity'), /最活跃用户：u1（6 个事件，占全部事件 60%）/);

    /* 33 错误突发 */
    expectMatch('logs-error-burst', sample('logs-error-burst'), /日志总数：9；ERROR\/FATAL 行数：6（66\.67%）；出现错误的分钟数：3；阈值：每分钟 ≥3 条/);
    expectMatch('logs-error-burst', sample('logs-error-burst'), /峰值分钟：2024-05-01 10:01，3 条 ERROR\/FATAL/);
    expectMatch('logs-error-burst', sample('logs-error-burst'), /突发分钟：1 个（达到阈值，最多展示 20 个）：\n1\. 2024-05-01 10:01：3 条  \[峰值\]/);
    expectMatch('logs-error-burst', '5\n2024-05-01 10:00:00 INFO ok\n2024-05-01 10:00:01 ERROR fail', /未发现达到阈值 5 的错误突发分钟/);
    expectMatch('logs-error-burst', '2\n2024-05-01 10:00:00 INFO ok', /未发现 ERROR\/FATAL 级别日志/);
    expectThrow('logs-error-burst', '2\nINFO 无时间', /行首不是可识别的时间戳/);

    /* 34 攻击扫描 */
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /检查请求数：8；可疑请求：5 个（62\.5%）；可疑来源 IP：3 个/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /路径穿越 1；敏感文件探测 1；管理入口扫描 1；SQL 注入 1；跨站脚本 1；命令与 JNDI 注入 1/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /1\. 198\.51\.100\.23 2 次；2\. 203\.0\.113\.99 2 次；3\. 192\.0\.2\.5 1 次/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /1\. 第 2 行 203\.0\.113\.99 GET \/\.\.%2f\.\.%2fetc\/passwd → \[路径穿越、敏感文件探测\]/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /2\. 第 4 行 198\.51\.100\.23 GET \/\?id=1%20union%20select%201,2,3 → \[SQL 注入\]/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /3\. 第 5 行 203\.0\.113\.99 GET \/wp-admin\/install\.php → \[管理入口扫描\]/);
    expectMatch('logs-attack-scan', sample('logs-attack-scan'), /5\. 第 7 行 192\.0\.2\.5 POST \/api\/login\?next=\$\{jndi:ldap:\/\/x\/a\} → \[命令与 JNDI 注入\]/);
    expectMatch('logs-attack-scan', sample('logs-nginx-summary'), /未发现明显扫描或注入特征/);
    expectMatch('logs-attack-scan', '1.2.3.4 - - [10/Oct/2024:13:55:36 +0800] "GET /ok HTTP/1.1" 200 1 "-" "ua"', /未发现明显扫描或注入特征/);

    /* 35 状态时间线 */
    expectMatch('logs-status-timeline', sample('logs-status-timeline'), /请求总数：7；分钟数：3；整体错误率（4xx\+5xx）：42\.86%（3 \/ 7）/);
    expectMatch('logs-status-timeline', sample('logs-status-timeline'), /流量峰值分钟：2024-10-10 13:55（3 个请求）；错误率最高分钟：2024-10-10 13:56（66\.67%，2 \/ 3）/);
    expectMatch('logs-status-timeline', sample('logs-status-timeline'), /2024-10-10 13:55 \| 3 \| 0 \| 2 \| 0 \| 0 \| 1 \| 33\.33%/);
    expectThrow('logs-status-timeline', 'bad', /不是标准 Nginx 组合日志格式/);

    /* 36 查询参数键 */
    expectMatch('logs-query-keys', sample('logs-query-keys'), /请求总数：5；带查询串的请求：4；成功解析出查询键的请求：4（80%）；无查询参数请求：1；不同参数键：3；键出现总次数：7/);
    expectMatch('logs-query-keys', sample('logs-query-keys'), /1\. status：3 次（42\.86%）/);
    expectMatch('logs-query-keys', sample('logs-query-keys'), /2\. page：2 次（28\.57%）/);
    expectMatch('logs-query-keys', '1.2.3.4 - - [10/Oct/2024:13:55:36 +0800] "GET /api/home HTTP/1.1" 200 1 "-" "ua"', /所有请求均未携带可解析的查询参数/);
    expectMatch('logs-query-keys', '1.2.3.4 - - [10/Oct/2024:13:55:36 +0800] "GET /s?a%20b=1&a+b=2&x= HTTP/1.1" 200 1 "-" "ua"', /1\. a b：2 次/);

    /* 37 日活 */
    expectMatch('logs-daily-active', sample('logs-daily-active'), /原始记录数：8；按日去重：7 人次；活跃天数：3；周期独立用户：4；活跃日平均日活：2\.33/);
    expectMatch('logs-daily-active', sample('logs-daily-active'), /日活峰值：2024-05-03（3 人）；日活最低：2024-05-01（2 人）；最后一天较前一天变化：\+50%/);
    expectMatch('logs-daily-active', sample('logs-daily-active'), /1\. 2024-05-01：2 人（较前一日 —）/);
    expectMatch('logs-daily-active', sample('logs-daily-active'), /3\. 2024-05-03：3 人（较前一日 \+50%）/);
    expectMatch('logs-daily-active', '2024-02-29 alice', /日活峰值：2024-02-29（1 人）.*仅 1 个活跃日/s);
    expectThrow('logs-daily-active', '2023-02-29 alice', /日期不存在/);
    expectThrow('logs-daily-active', '2024-05-01', /格式应为/);

    /* 38 响应体大小 */
    expectMatch('logs-response-size', sample('logs-response-size'), /请求数：6；响应体总量：1,722,720 字节（1\.64 MiB）；平均：287120 字节/);
    expectMatch('logs-response-size', sample('logs-response-size'), /中位数：2048 字节（2 KiB）；P95：1500000 字节（1\.43 MiB）；最大：1500000 字节/);
    expectMatch('logs-response-size', sample('logs-response-size'), /<1 KiB\s+2 个（33\.33%）/);
    expectMatch('logs-response-size', sample('logs-response-size'), /≥1 MiB\s+1 个（16\.67%）/);
    expectMatch('logs-response-size', sample('logs-response-size'), /1\. 第 5 行 1,500,000 字节（1\.43 MiB） GET \/export → 200/);
    expectThrow('logs-response-size', 'bad', /不是标准 Nginx 组合日志格式/);

    /* 39 实体跨度 */
    expectMatch('logs-entity-span', sample('logs-entity-span'), /实体数：3；记录数：6；平均活跃跨度：1600 秒（26 分 40 秒）/);
    expectMatch('logs-entity-span', sample('logs-entity-span'), /最长活跃实体：order-1001（50 分 0 秒，3 次，2024-05-01 10:00:00 → 2024-05-01 10:50:00）/);
    expectMatch('logs-entity-span', sample('logs-entity-span'), /1\. order-1001：首次 2024-05-01 10:00:00，末次 2024-05-01 10:50:00，跨度 50 分 0 秒（3000 秒），出现 3 次/);
    expectMatch('logs-entity-span', sample('logs-entity-span'), /2\. order-1002：.*跨度 30 分 0 秒（1800 秒），出现 2 次/);
    expectMatch('logs-entity-span', sample('logs-entity-span'), /3\. job-7：.*跨度 0 秒（0 秒），出现 1 次/);
    expectThrow('logs-entity-span', 'order-1 2024-05-01 10:00:00+08:00', /时间格式无法识别|不支持时区/);

    /* 40 静默间隔 */
    expectMatch('logs-silence-gap', sample('logs-silence-gap'), /日志条数：5；静默阈值：5 分钟/);
    expectMatch('logs-silence-gap', sample('logs-silence-gap'), /静默区间数：2；静默总时长：36 分 0 秒（2160 秒）/);
    expectMatch('logs-silence-gap', sample('logs-silence-gap'), /最大静默：24 分 0 秒（2024-05-01 10:16:00 → 2024-05-01 10:40:00）/);
    expectMatch('logs-silence-gap', sample('logs-silence-gap'), /1\. 2024-05-01 10:16:00 → 2024-05-01 10:40:00：24 分 0 秒（1440 秒）/);
    expectMatch('logs-silence-gap', sample('logs-silence-gap'), /2\. 2024-05-01 10:03:00 → 2024-05-01 10:15:00：12 分 0 秒（720 秒）/);
    expectMatch('logs-silence-gap', '5\n2024-05-01 10:00:00 a\n2024-05-01 10:05:00 b', /未发现超过阈值的静默时段；最大相邻间隔 5 分 0 秒/);
    expectMatch('logs-silence-gap', '5\n2024-05-01 10:00:00 a', /仅 1 条日志，无法形成相邻间隔/);
    expectMatch('logs-silence-gap', '5\n2024-05-01 10:00:00 a\n2024-05-01 10:00:00 b', /最大相邻间隔 0 秒（2024-05-01 10:00:00 → 2024-05-01 10:00:00）/);
    expectMatch('logs-silence-gap', '5\n2024-05-01T10:00:00+08:00 a\n2024-05-01T10:10:00+08:00 b', /2024-05-01 02:00:00 → 2024-05-01 02:10:00：10 分 0 秒/);
    expectThrow('logs-silence-gap', '0\n2024-05-01 10:00:00 a', /静默阈值（分钟）必须大于 0/);
    expectThrow('logs-silence-gap', '5\n没有时间戳', /行首不是可识别的时间戳/);

    if (failed) {
      console.error('logs.js 自测失败：' + failed + ' 项，通过 ' + passed + ' 项');
      process.exitCode = 1;
    } else {
      console.log('logs.js 自测通过：' + passed + ' 项断言，40 个 logs- 工具');
    }
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);
