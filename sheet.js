/* sheet.js — 15 个 Excel 工作表辅助工具
 * 经典浏览器脚本：IIFE、无依赖、不操作 DOM、不访问网络、不执行公式。
 * 依赖全局 add(id, cat, name, desc, sample, actions)。
 * id 均以 sheet- 开头，分类均为 office；非法输入一律抛出中文 Error。
 * 规模上限：区域展开最多 500 格；公式填充最多 500 条、总长 200000 字符。
 */
(function () {
  'use strict';

  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数');

  const MAX_ROW = 1048576;
  const MAX_COL = 16384;
  const MAX_SPLIT = 500;
  const MAX_FILL = 500;
  const MAX_FILL_CHARS = 200000;
  const MAX_FORMULA = 8192;

  const CELL_RE = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)$/;
  const COL_RE = /^(\$?)([A-Za-z]{1,3})$/;
  const ROW_RE = /^(\$?)([1-9]\d*)$/;
  const R1C1_RE = /^R(?:\[(-?\d+)\]|([1-9]\d*))?C(?:\[(-?\d+)\]|([1-9]\d*))?$/i;
  const CELL_AT = /(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)/y;

  function fail(message) { throw new Error(message); }

  function text(value, label) {
    if (typeof value !== 'string') fail((label || '输入') + '必须是文本');
    return value;
  }

  /* ---------- 列标与 A1 引用 ---------- */

  function colValue(letters) {
    const s = letters.toUpperCase();
    let n = 0;
    for (let i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64;
    return n;
  }

  function colNumber(letters, label) {
    const s = letters.toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(s)) fail((label || '列标') + '必须是 1–3 位英文字母（A–XFD）');
    const n = colValue(s);
    if (n < 1 || n > MAX_COL) fail((label || '列标') + '超出 Excel 范围（A–XFD）：' + letters);
    return n;
  }

  function colName(n) {
    let s = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function cellText(p) {
    return (p.cAbs ? '$' : '') + colName(p.c) + (p.rAbs ? '$' : '') + p.r;
  }

  function parseCell(token, label) {
    label = label || '单元格';
    const s = text(token, label).trim();
    if (!s) fail(label + '不能为空');
    const m = CELL_RE.exec(s);
    if (!m) fail(label + '不是有效的 A1 引用（列 A–XFD，行 1–1048576）：' + s);
    const c = colNumber(m[2], label + '列标');
    const r = Number(m[4]);
    if (!Number.isSafeInteger(r) || r > MAX_ROW) fail(label + '行号超出 Excel 范围（1–1048576）：' + s);
    return { r: r, c: c, rAbs: m[3] === '$', cAbs: m[1] === '$' };
  }

  function makeRangeRef(a, b) {
    const rMin = Math.min(a.r, b.r), rMax = Math.max(a.r, b.r);
    const cMin = Math.min(a.c, b.c), cMax = Math.max(a.c, b.c);

    function rowAbsAt(row, col) {
      if (a.r === b.r) return a.c === col ? a.rAbs : b.c === col ? b.rAbs : a.rAbs;
      return a.r === row ? a.rAbs : b.rAbs;
    }

    function colAbsAt(col, row) {
      if (a.c === b.c) return a.r === row ? a.cAbs : b.r === row ? b.cAbs : a.cAbs;
      return a.c === col ? a.cAbs : b.cAbs;
    }

    const first = { r: rMin, c: cMin, rAbs: rowAbsAt(rMin, cMin), cAbs: colAbsAt(cMin, rMin) };
    const last = { r: rMax, c: cMax, rAbs: rowAbsAt(rMax, cMax), cAbs: colAbsAt(cMax, rMax) };
    return { kind: 'range', a: first, b: last, r1: rMin, r2: rMax, c1: cMin, c2: cMax };
  }

  function parseColPart(token, label) {
    const m = COL_RE.exec(token);
    if (!m) fail(label + '列标格式有误：' + token);
    return { c: colNumber(m[2], label + '列标'), cAbs: m[1] === '$' };
  }

  function parseRowPart(token, label) {
    const m = ROW_RE.exec(token);
    if (!m) fail(label + '行号格式有误：' + token);
    const r = Number(m[2]);
    if (!Number.isSafeInteger(r) || r > MAX_ROW) fail(label + '行号超出 Excel 范围（1–1048576）：' + token);
    return { r: r, rAbs: m[1] === '$' };
  }

  /* 支持：单元格 A1、区域 A1:C3、整列 A:C、整行 1:3，可带 $ 标记 */
  function parseRef(value, label) {
    label = label || '引用';
    const source = text(value, label).trim();
    if (!source) fail(label + '不能为空');
    const list = source.split(':');
    if (list.length > 2) fail(label + '应为一个单元格或区域，不能含多个冒号：' + source);
    if (list.length === 1) {
      const one = parseCell(list[0], label);
      return { kind: 'cell', a: one, b: one, r1: one.r, r2: one.r, c1: one.c, c2: one.c };
    }
    const left = list[0].trim(), right = list[1].trim();
    if (!left || !right) fail(label + '的区域两端不能为空：' + source);

    if (COL_RE.test(left) && COL_RE.test(right)) {
      let ca = parseColPart(left, label), cb = parseColPart(right, label);
      if (ca.c > cb.c) { const t = ca; ca = cb; cb = t; }
      return { kind: 'col', a: ca, b: cb, r1: 1, r2: MAX_ROW, c1: ca.c, c2: cb.c };
    }
    if (ROW_RE.test(left) && ROW_RE.test(right)) {
      let ra = parseRowPart(left, label), rb = parseRowPart(right, label);
      if (ra.r > rb.r) { const t = ra; ra = rb; rb = t; }
      return { kind: 'row', a: ra, b: rb, r1: ra.r, r2: rb.r, c1: 1, c2: MAX_COL };
    }
    if (CELL_RE.test(left) && CELL_RE.test(right)) {
      return makeRangeRef(parseCell(left, label), parseCell(right, label));
    }
    fail(label + '不是有效的 A1 引用或区域（区域两端须同为单元格、整列或整行）：' + source);
  }

  function formatRef(ref) {
    if (ref.kind === 'col') {
      return (ref.a.cAbs ? '$' : '') + colName(ref.a.c) + ':' + (ref.b.cAbs ? '$' : '') + colName(ref.b.c);
    }
    if (ref.kind === 'row') {
      return (ref.a.rAbs ? '$' : '') + ref.a.r + ':' + (ref.b.rAbs ? '$' : '') + ref.b.r;
    }
    if (ref.kind === 'cell') return cellText(ref.a);
    return cellText(ref.a) + ':' + cellText(ref.b);
  }

  function formatBox(r1, c1, r2, c2) {
    if (r1 === 1 && r2 === MAX_ROW) return colName(c1) + ':' + colName(c2);
    if (c1 === 1 && c2 === MAX_COL) return r1 + ':' + r2;
    if (r1 === r2 && c1 === c2) return colName(c1) + r1;
    return colName(c1) + r1 + ':' + colName(c2) + r2;
  }

  function convertAbs(ref, fn) {
    const a = Object.assign({}, ref.a), b = Object.assign({}, ref.b);
    if (ref.kind === 'col') {
      a.cAbs = fn(a.cAbs);
      b.cAbs = fn(b.cAbs);
    } else if (ref.kind === 'row') {
      a.rAbs = fn(a.rAbs);
      b.rAbs = fn(b.rAbs);
    } else {
      a.rAbs = fn(a.rAbs);
      a.cAbs = fn(a.cAbs);
      b.rAbs = fn(b.rAbs);
      b.cAbs = fn(b.cAbs);
    }
    return { kind: ref.kind, a: a, b: b, r1: ref.r1, r2: ref.r2, c1: ref.c1, c2: ref.c2 };
  }

  function offsetRef(ref, dr, dc) {
    function shift(p, useR, useC) {
      const q = {};
      if (useR) {
        q.r = p.rAbs ? p.r : p.r + dr;
        if (q.r < 1 || q.r > MAX_ROW) fail('偏移后行号超出 Excel 范围（1–1048576）');
        q.rAbs = p.rAbs;
      }
      if (useC) {
        q.c = p.cAbs ? p.c : p.c + dc;
        if (q.c < 1 || q.c > MAX_COL) fail('偏移后列标超出 Excel 范围（A–XFD）');
        q.cAbs = p.cAbs;
      }
      return q;
    }

    if (ref.kind === 'col') {
      if (dr !== 0) fail('整列引用不能设置行偏移');
      const ca = shift(ref.a, false, true), cb = shift(ref.b, false, true);
      return { kind: 'col', a: ca, b: cb, r1: 1, r2: MAX_ROW, c1: ca.c, c2: cb.c };
    }
    if (ref.kind === 'row') {
      if (dc !== 0) fail('整行引用不能设置列偏移');
      const ra = shift(ref.a, true, false), rb = shift(ref.b, true, false);
      return { kind: 'row', a: ra, b: rb, r1: ra.r, r2: rb.r, c1: 1, c2: MAX_COL };
    }
    const a = shift(ref.a, true, true), b = shift(ref.b, true, true);
    return { kind: ref.kind, a: a, b: b, r1: a.r, r2: b.r, c1: a.c, c2: b.c };
  }

  /* ---------- 通用参数解析 ---------- */

  function parts(value, count, label) {
    const source = text(value, label || '输入');
    if (!source.trim()) fail('请输入' + (label || '内容'));
    const list = source.split(',').map(function (item) { return item.trim(); });
    if (list.length !== count) fail((label || '输入') + '需要 ' + count + ' 项，用英文逗号分隔');
    for (let i = 0; i < list.length; i++) {
      if (!list[i]) fail((label || '输入') + '第 ' + (i + 1) + ' 项不能为空');
    }
    return list;
  }

  function intInRange(token, label, min, max) {
    const s = text(token, label).trim();
    if (!/^[1-9]\d*$/.test(s)) fail(label + '必须是正整数');
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n < min || n > max) fail(label + '必须在 ' + min + '–' + max + ' 之间');
    return n;
  }

  function signedInt(token, label) {
    const s = text(token, label).trim();
    if (!/^[+-]?\d+$/.test(s)) fail(label + '必须是整数，可带正负号');
    const n = Number(s);
    if (!Number.isSafeInteger(n)) fail(label + '超出可计算范围');
    return n;
  }

  /* ---------- 工作表命名 ---------- */

  function sheetNameProblems(name) {
    const problems = [];
    if (!name.trim()) {
      problems.push('不能为空');
      return problems;
    }
    const length = Array.from(name).length;
    if (length > 31) problems.push('最多 31 个字符，当前 ' + length + ' 个');
    const bad = [];
    for (let i = 0; i < name.length; i++) {
      const ch = name.charAt(i);
      if (':\\/?*[]'.indexOf(ch) >= 0 && bad.indexOf(ch) < 0) bad.push(ch);
    }
    if (bad.length) problems.push('不能包含字符：' + bad.join(' '));
    if (/[\u0000-\u001F\u007F]/.test(name)) problems.push('不能包含换行或控制字符');
    if (name.charAt(0) === "'" || name.charAt(name.length - 1) === "'") problems.push('不能以单引号开头或结尾');
    if (/^history$/i.test(name)) problems.push('History 是 Excel 保留名称');
    return problems;
  }

  function validateSheetName(name) {
    const problems = sheetNameProblems(name);
    if (problems.length) fail('工作表名不合法：' + problems.join('；'));
  }

  function sanitizeSheetName(name) {
    let s = name.replace(/[:\\/?*\[\]]/g, '_').replace(/[\u0000-\u001F\u007F]/g, '');
    s = s.replace(/^'+|'+$/g, '');
    if (!s.trim()) s = 'Sheet1';
    if (/^history$/i.test(s)) s += '_';
    s = Array.from(s).slice(0, 31).join('').replace(/'+$/g, '');
    if (!s.trim()) s = 'Sheet1';
    return s;
  }

  function quoteSheetName(name) {
    const plain = /^[A-Za-z_\u3400-\u9FFF][A-Za-z0-9_.\u3400-\u9FFF]*$/.test(name)
      && !/^[A-Za-z]{1,3}\d+$/.test(name)
      && !/^[Rr]\d*[Cc]\d*$/.test(name)
      && !/^(true|false)$/i.test(name);
    return plain ? name : "'" + name.replace(/'/g, "''") + "'";
  }

  function sheetQualifyInput(value) {
    const raw = text(value, '跨表引用输入').replace(/\r\n?/g, '\n');
    const lines = raw.split('\n');
    while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
    if (lines.length !== 2) fail('请输入两行：第一行工作表名，第二行单元格或区域引用');
    const sheet = lines[0].trim();
    const refText = lines[1].trim();
    validateSheetName(sheet);
    if (!refText) fail('引用不能为空');
    return { sheet: sheet, ref: parseRef(refText, '引用') };
  }

  /* ---------- A1 与 R1C1 ---------- */

  function splitBase(value) {
    const source = text(value, '引用').replace(/\r\n?/g, '\n').trim();
    if (!source) fail('请输入要转换的引用');
    if (source.indexOf('\n') >= 0) fail('请输入一行：引用，或 引用,基准单元格');
    const list = source.split(',');
    if (list.length > 2) fail('格式应为 引用 或 引用,基准单元格');
    const refText = list[0].trim();
    if (!refText) fail('引用不能为空');
    return { refText: refText, base: list.length === 2 ? parseCell(list[1], '基准单元格') : null };
  }

  function a1ToR1C1(value) {
    const input = splitBase(value);
    const ref = parseRef(input.refText, '引用');
    if (ref.kind !== 'cell' && ref.kind !== 'range') fail('仅支持单元格或单元格区域，如 A1 或 A1:B2');

    function one(p) {
      if (!input.base) return 'R' + p.r + 'C' + p.c;
      const dr = p.r - input.base.r, dc = p.c - input.base.c;
      const row = p.rAbs ? 'R' + p.r : 'R' + (dr === 0 ? '' : '[' + dr + ']');
      const col = p.cAbs ? 'C' + p.c : 'C' + (dc === 0 ? '' : '[' + dc + ']');
      return row + col;
    }

    return ref.kind === 'cell' ? one(ref.a) : one(ref.a) + ':' + one(ref.b);
  }

  function parseR1C1(token) {
    const s = String(token == null ? '' : token).trim();
    if (!s) fail('R1C1 引用不能为空');
    const m = R1C1_RE.exec(s);
    if (!m) fail('不是有效的 R1C1 引用（示例：R2C2、R[1]C[1]）：' + s);

    function piece(rel, abs) {
      if (rel !== undefined) {
        const n = Number(rel);
        return { rel: true, off: n, huge: !Number.isSafeInteger(n) };
      }
      if (abs !== undefined) {
        const n = Number(abs);
        return { rel: false, value: n, huge: !Number.isSafeInteger(n) };
      }
      return { rel: true, off: 0, huge: false };
    }

    return { row: piece(m[1], m[2]), col: piece(m[3], m[4]) };
  }

  function r1c1ToA1(value) {
    const input = splitBase(value);
    const pieces = input.refText.split(':');
    if (pieces.length > 2) fail('仅支持一个 R1C1 引用或区域，如 R1C1:R2C2');

    function one(token) {
      const p = parseR1C1(token);
      const base = input.base;
      let r, c, rAbs = false, cAbs = false;

      if (p.row.rel) {
        if (!base) fail('相对引用需要基准单元格，请在逗号后填写，如 R[1]C[1],A1');
        if (p.row.huge) fail('R1C1 行偏移超出可计算范围');
        r = base.r + p.row.off;
      } else {
        if (p.row.huge) fail('R1C1 行号超出 Excel 范围（1–1048576）');
        r = p.row.value;
        rAbs = !!base;
      }

      if (p.col.rel) {
        if (!base) fail('相对引用需要基准单元格，请在逗号后填写，如 R[1]C[1],A1');
        if (p.col.huge) fail('R1C1 列偏移超出可计算范围');
        c = base.c + p.col.off;
      } else {
        if (p.col.huge) fail('R1C1 列号超出 Excel 范围（1–16384）');
        c = p.col.value;
        cAbs = !!base;
      }

      if (r < 1 || r > MAX_ROW) fail('行号超出 Excel 范围（1–1048576）：' + r);
      if (c < 1 || c > MAX_COL) fail('列号超出 Excel 范围（1–16384）：' + c);
      return { r: r, c: c, rAbs: rAbs, cAbs: cAbs };
    }

    const a = one(pieces[0]);
    if (pieces.length === 1) return cellText(a);
    const b = one(pieces[1]);
    if (a.r > b.r || (a.r === b.r && a.c > b.c)) return cellText(b) + ':' + cellText(a);
    return cellText(a) + ':' + cellText(b);
  }

  /* ---------- 公式生成辅助 ---------- */

  function parseIfArgs(value) {
    const raw = text(value, '条件公式参数').replace(/\r\n?/g, '\n').trim();
    if (!raw) fail('请输入条件区域、条件，以及可选的求和区域');
    let rangeText, criteria, sumText = '';

    if (raw.indexOf('\n') >= 0) {
      const lines = raw.split('\n');
      while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
      if (lines.length < 2) fail('至少需要两行：第一行条件区域，第二行条件');
      if (lines.length > 3) fail('最多三行：条件区域、条件、可选的求和区域');
      rangeText = lines[0].trim();
      criteria = lines[1].trim();
      sumText = (lines[2] || '').trim();
    } else {
      const list = raw.split(',');
      if (list.length < 2) fail('请输入 条件区域,条件，或另加 ,求和区域（英文逗号分隔）');
      rangeText = list[0].trim();
      if (list.length === 2) {
        criteria = list[1].trim();
      } else {
        criteria = list.slice(1, -1).join(',').trim();
        sumText = list[list.length - 1].trim();
      }
    }

    if (!rangeText) fail('条件区域不能为空');
    if (!criteria) fail('条件不能为空');
    const range = parseRef(rangeText, '条件区域');
    const sum = sumText ? parseRef(sumText, '求和区域') : null;
    if (sum && (range.r2 - range.r1 !== sum.r2 - sum.r1 || range.c2 - range.c1 !== sum.c2 - sum.c1)) {
      fail('求和区域与条件区域的行列数必须一致');
    }

    let c = criteria;
    if (c.length >= 2 && c.charAt(0) === '"' && c.charAt(c.length - 1) === '"') {
      c = c.slice(1, -1).replace(/""/g, '"');
    }
    if (!c) fail('条件不能为空');
    if (Array.from(c).length > 255) fail('条件长度不能超过 255 个字符');
    return {
      range: formatRef(range),
      sum: sum ? formatRef(sum) : '',
      criteria: '"' + c.replace(/"/g, '""') + '"'
    };
  }

  function parseLookupArgs(value) {
    const p = parts(value, 3, '查找公式参数');
    const key = parseCell(p[0], '查找值');
    const table = parseRef(p[1], '查找区域');
    if (!/^[1-9]\d*$/.test(p[2])) fail('返回列序号必须是正整数');
    const n = Number(p[2]);
    const width = table.c2 - table.c1 + 1;
    if (!Number.isSafeInteger(n) || n < 1 || n > width) fail('返回列序号必须在 1–' + width + ' 之间');

    const a = table.a, b = table.b;
    const colAbs = table.kind === 'row' ? false : !!a.cAbs;
    const rowAbsA = table.kind === 'col' ? false : !!a.rAbs;
    const rowAbsB = table.kind === 'col' ? false : !!b.rAbs;
    const rowA = (rowAbsA ? '$' : '') + table.r1;
    const rowB = (rowAbsB ? '$' : '') + table.r2;
    const lookupCol = (colAbs ? '$' : '') + colName(table.c1);
    const returnCol = (colAbs ? '$' : '') + colName(table.c1 + n - 1);

    return {
      key: cellText(key),
      table: formatRef(table),
      n: n,
      lookupArray: lookupCol + rowA + ':' + lookupCol + rowB,
      returnArray: returnCol + rowA + ':' + returnCol + rowB
    };
  }

  function shiftFormula(formula, dr, dc) {
    let out = '';
    let i = 0;
    const len = formula.length;

    while (i < len) {
      const ch = formula.charAt(i);

      if (ch === '"') {
        let j = i + 1;
        while (j < len) {
          if (formula.charAt(j) === '"') {
            if (formula.charAt(j + 1) === '"') j += 2;
            else { j++; break; }
          } else j++;
        }
        out += formula.slice(i, j);
        i = j;
        continue;
      }

      if (ch === "'") {
        let j = i + 1;
        while (j < len) {
          if (formula.charAt(j) === "'") {
            if (formula.charAt(j + 1) === "'") j += 2;
            else { j++; break; }
          } else j++;
        }
        out += formula.slice(i, j);
        i = j;
        continue;
      }

      if (ch === '[') {
        let depth = 1, j = i + 1;
        while (j < len && depth > 0) {
          if (formula.charAt(j) === '[') depth++;
          else if (formula.charAt(j) === ']') depth--;
          j++;
        }
        out += formula.slice(i, j);
        i = j;
        continue;
      }

      CELL_AT.lastIndex = i;
      const m = CELL_AT.exec(formula);
      if (m) {
        const prev = i > 0 ? formula.charAt(i - 1) : '';
        const next = formula.charAt(i + m[0].length);
        const col = colValue(m[2]);
        const row = Number(m[4]);
        const valid = col <= MAX_COL && Number.isSafeInteger(row) && row <= MAX_ROW
          && !/[A-Za-z0-9_$.]/.test(prev)
          && !/[A-Za-z0-9_(!.]/.test(next);
        if (valid) {
          const cAbs = m[1] === '$', rAbs = m[3] === '$';
          const nc = cAbs ? col : col + dc;
          const nr = rAbs ? row : row + dr;
          if (nc < 1 || nc > MAX_COL) fail('公式填充后列超出 Excel 范围（A–XFD）：' + m[0]);
          if (nr < 1 || nr > MAX_ROW) fail('公式填充后行超出 Excel 范围（1–1048576）：' + m[0]);
          out += (cAbs ? '$' : '') + colName(nc) + (rAbs ? '$' : '') + nr;
          i += m[0].length;
          continue;
        }
      }

      out += ch;
      i++;
    }
    return out;
  }

  function parseFillInput(value) {
    const raw = text(value, '填充输入').replace(/\r\n?/g, '\n');
    const nl = raw.indexOf('\n');
    if (nl < 0) fail('请输入两行：第一行 起始单元格,行数,列数，第二行公式');
    const head = raw.slice(0, nl).trim();
    const formula = raw.slice(nl + 1).trim();
    if (!head) fail('第一行参数不能为空');
    if (!formula) fail('公式不能为空');
    if (formula.indexOf('\n') >= 0) fail('公式必须写在同一行');
    const p = head.split(',').map(function (x) { return x.trim(); });
    if (p.length !== 3) fail('第一行需要 3 项：起始单元格,行数,列数（用英文逗号分隔）');
    for (let i = 0; i < 3; i++) if (!p[i]) fail('第一行第 ' + (i + 1) + ' 项不能为空');

    const start = parseCell(p[0], '起始单元格');
    const rows = intInRange(p[1], '行数', 1, MAX_FILL);
    const cols = intInRange(p[2], '列数', 1, 100);
    if (rows * cols > MAX_FILL) fail('填充数量过多：最多生成 ' + MAX_FILL + ' 条公式');
    if (start.r + rows - 1 > MAX_ROW) fail('填充行范围超出工作表边界（1–1048576）');
    if (start.c + cols - 1 > MAX_COL) fail('填充列范围超出工作表边界（A–XFD）');
    if (formula.charAt(0) !== '=') fail('公式必须以 = 开头');
    if (formula.length < 2) fail('公式内容不能为空');
    if (formula.length > MAX_FORMULA) fail('公式不能超过 ' + MAX_FORMULA + ' 个字符');
    return { start: start, rows: rows, cols: cols, formula: formula };
  }

  function fillFormulas(value, withAddress) {
    const x = parseFillInput(value);
    const out = [];
    let total = 0;
    for (let dr = 0; dr < x.rows; dr++) {
      for (let dc = 0; dc < x.cols; dc++) {
        const shifted = shiftFormula(x.formula, dr, dc);
        if (shifted.length > MAX_FORMULA) fail('填充后的公式超过 ' + MAX_FORMULA + ' 个字符，请缩短公式');
        const line = withAddress
          ? colName(x.start.c + dc) + (x.start.r + dr) + '：' + shifted
          : shifted;
        total += line.length + (out.length ? 1 : 0);
        if (total > MAX_FILL_CHARS) fail('生成的公式总长度超过 ' + MAX_FILL_CHARS + ' 个字符，请减少数量或缩短公式');
        out.push(line);
      }
    }
    return out.join('\n');
  }

  function splitRange(value, byRow) {
    const ref = parseRef(value, '区域');
    if (ref.kind !== 'cell' && ref.kind !== 'range') fail('仅支持单元格或单元格区域，如 A1:C3');
    const rows = ref.r2 - ref.r1 + 1, cols = ref.c2 - ref.c1 + 1;
    const total = rows * cols;
    if (total > MAX_SPLIT) fail('区域过大：最多展开 ' + MAX_SPLIT + ' 个单元格，当前 ' + total + ' 个');
    const out = [];
    if (byRow) {
      for (let r = ref.r1; r <= ref.r2; r++) {
        for (let c = ref.c1; c <= ref.c2; c++) out.push(colName(c) + r);
      }
    } else {
      for (let c = ref.c1; c <= ref.c2; c++) {
        for (let r = ref.r1; r <= ref.r2; r++) out.push(colName(c) + r);
      }
    }
    return out.join('\n');
  }

  /* ---------- 1. 列标换算 ---------- */

  add('sheet-col', 'office', 'Excel 列标换算', '列标与列号互转；范围 A–XFD，即 1–16384', 'AB', {
    '转列号': function (s) {
      const t = text(s, '列标').trim();
      if (!/^[A-Za-z]{1,3}$/.test(t)) fail('请输入 1–3 位英文字母列标，如 AB');
      return String(colNumber(t, '列标'));
    },
    '转列标': function (s) {
      return colName(intInRange(s, '列号', 1, MAX_COL));
    }
  });

  /* ---------- 2. 单元格地址 ---------- */

  add('sheet-cell', 'office', '单元格地址', '行列号与 A1 地址互转；行 1–1048576，列 1–16384', '3,28', {
    '生成地址': function (s) {
      const p = parts(s, 2, '行列号');
      const r = intInRange(p[0], '行号', 1, MAX_ROW);
      const c = intInRange(p[1], '列号', 1, MAX_COL);
      return colName(c) + r;
    },
    '解析地址': function (s) {
      const p = parseCell(s, '地址');
      return '列标：' + colName(p.c) + '\n列号：' + p.c + '\n行号：' + p.r;
    }
  });

  /* ---------- 3. 区域计数 ---------- */

  add('sheet-range', 'office', '区域计数', '统计区域的行数、列数与单元格数；支持整行、整列，上限为整张工作表', 'A1:C3', {
    '单元格数': function (s) {
      const ref = parseRef(s, '区域');
      return String((ref.r2 - ref.r1 + 1) * (ref.c2 - ref.c1 + 1));
    },
    '行列明细': function (s) {
      const ref = parseRef(s, '区域');
      const rows = ref.r2 - ref.r1 + 1, cols = ref.c2 - ref.c1 + 1;
      return '区域：' + formatRef(ref) + '\n行数：' + rows + '\n列数：' + cols + '\n单元格数：' + rows * cols;
    }
  });

  /* ---------- 4. 区域展开 ---------- */

  add('sheet-range-split', 'office', '区域展开', '把单元格区域展开为地址；按行或按列，最多 500 格', 'A1:B2', {
    '按行展开': function (s) { return splitRange(s, true); },
    '按列展开': function (s) { return splitRange(s, false); }
  });

  /* ---------- 5. 区域运算 ---------- */

  add('sheet-range-op', 'office', '区域运算', '求两个区域的交集或最小外接区域；支持整行、整列', 'A1:C5,B3:D8', {
    '交集': function (s) {
      const p = parts(s, 2, '两个区域');
      const a = parseRef(p[0], '第一个区域'), b = parseRef(p[1], '第二个区域');
      const r1 = Math.max(a.r1, b.r1), r2 = Math.min(a.r2, b.r2);
      const c1 = Math.max(a.c1, b.c1), c2 = Math.min(a.c2, b.c2);
      if (r1 > r2 || c1 > c2) fail('两个区域没有交集');
      return formatBox(r1, c1, r2, c2);
    },
    '外接区域': function (s) {
      const p = parts(s, 2, '两个区域');
      const a = parseRef(p[0], '第一个区域'), b = parseRef(p[1], '第二个区域');
      return formatBox(
        Math.min(a.r1, b.r1), Math.min(a.c1, b.c1),
        Math.max(a.r2, b.r2), Math.max(a.c2, b.c2)
      );
    }
  });

  /* ---------- 6. 区域序号定位 ---------- */

  add('sheet-range-index', 'office', '区域序号定位', '在区域内按行优先定位；序号从 1 开始，地址必须在区域内', 'A1:C3,5', {
    '序号转地址': function (s) {
      const p = parts(s, 2, '区域和序号');
      const ref = parseRef(p[0], '区域');
      const width = ref.c2 - ref.c1 + 1;
      const total = (ref.r2 - ref.r1 + 1) * width;
      if (!/^[1-9]\d*$/.test(p[1])) fail('序号必须是正整数');
      const n = Number(p[1]);
      if (!Number.isSafeInteger(n) || n < 1 || n > total) fail('序号超出区域范围：应在 1–' + total + ' 之间');
      const row = ref.r1 + Math.floor((n - 1) / width);
      const col = ref.c1 + ((n - 1) % width);
      return colName(col) + row;
    },
    '地址转序号': function (s) {
      const p = parts(s, 2, '区域和地址');
      const ref = parseRef(p[0], '区域');
      const cell = parseCell(p[1], '地址');
      if (cell.r < ref.r1 || cell.r > ref.r2 || cell.c < ref.c1 || cell.c > ref.c2) {
        fail('地址 ' + cellText(cell) + ' 不在区域 ' + formatRef(ref) + ' 内');
      }
      return String((cell.r - ref.r1) * (ref.c2 - ref.c1 + 1) + (cell.c - ref.c1) + 1);
    }
  });

  /* ---------- 7. 引用偏移 ---------- */

  add('sheet-offset', 'office', '引用偏移', '按公式复制规则偏移；输入 引用,行偏移,列偏移，$ 固定行或列', 'A1:C3,2,1', {
    '偏移': function (s) {
      const p = parts(s, 3, '引用偏移参数');
      const ref = parseRef(p[0], '引用');
      const dr = signedInt(p[1], '行偏移');
      const dc = signedInt(p[2], '列偏移');
      return formatRef(offsetRef(ref, dr, dc));
    }
  });

  /* ---------- 8. 引用绝对化 ---------- */

  add('sheet-abs', 'office', '引用绝对化', '相对、绝对、混合引用互转；支持区域、整行与整列', 'A1:B2', {
    '转绝对': function (s) {
      return formatRef(convertAbs(parseRef(s, '引用'), function () { return true; }));
    },
    '转相对': function (s) {
      return formatRef(convertAbs(parseRef(s, '引用'), function () { return false; }));
    },
    '切换$': function (s) {
      return formatRef(convertAbs(parseRef(s, '引用'), function (v) { return !v; }));
    }
  });

  /* ---------- 9. A1 与 R1C1 ---------- */

  add('sheet-a1-r1c1', 'office', 'A1 与 R1C1 互转', '默认绝对坐标；逗号后给基准单元格时按公式相对引用转换，$ 固定行列', 'B2', {
    'A1转R1C1': function (s) { return a1ToR1C1(s); },
    'R1C1转A1': function (s) { return r1c1ToA1(s); }
  });

  /* ---------- 10. 跨表引用 ---------- */

  add('sheet-qualify', 'office', '跨表引用', '首行工作表名、次行引用；自动加单引号并转义，名称须合法', '销售明细\nA1:B2', {
    '生成引用': function (s) {
      const x = sheetQualifyInput(s);
      return quoteSheetName(x.sheet) + '!' + formatRef(x.ref);
    },
    '加绝对引用': function (s) {
      const x = sheetQualifyInput(s);
      return quoteSheetName(x.sheet) + '!' + formatRef(convertAbs(x.ref, function () { return true; }));
    }
  });

  /* ---------- 11. 工作表命名检查 ---------- */

  add('sheet-name', 'office', '工作表命名检查', '检查名称：≤31 字符，禁用 : \\ / ? * [ ]，首尾无单引号，非 History；不查重名', '销售明细', {
    '检查': function (s) {
      const name = text(s, '工作表名');
      validateSheetName(name);
      return '合法：共 ' + Array.from(name).length + ' 个字符（上限 31）';
    },
    '规范化': function (s) {
      const name = text(s, '工作表名');
      if (!name.trim()) fail('工作表名不能为空');
      return sanitizeSheetName(name);
    }
  });

  /* ---------- 12. 表格公式生成 ---------- */

  add('sheet-formula', 'office', '表格公式生成', '按引用或区域生成聚合公式；仅生成公式文本，不计算公式', 'A2:A10', {
    '求和': function (s) { return '=SUM(' + formatRef(parseRef(s, '引用或区域')) + ')'; },
    '平均值': function (s) { return '=AVERAGE(' + formatRef(parseRef(s, '引用或区域')) + ')'; },
    '计数': function (s) { return '=COUNT(' + formatRef(parseRef(s, '引用或区域')) + ')'; },
    '最大值': function (s) { return '=MAX(' + formatRef(parseRef(s, '引用或区域')) + ')'; },
    '最小值': function (s) { return '=MIN(' + formatRef(parseRef(s, '引用或区域')) + ')'; }
  });

  /* ---------- 13. 条件公式生成 ---------- */

  add('sheet-formula-if', 'office', '条件公式生成', '输入 条件区域,条件[,求和区域] 生成 COUNTIF/SUMIF/AVERAGEIF；条件≤255 字符，不执行', 'B2:B10,>=60,C2:C10', {
    '计数': function (s) {
      const x = parseIfArgs(s);
      return '=COUNTIF(' + x.range + ',' + x.criteria + ')';
    },
    '求和': function (s) {
      const x = parseIfArgs(s);
      return '=SUMIF(' + x.range + ',' + x.criteria + (x.sum ? ',' + x.sum : '') + ')';
    },
    '平均': function (s) {
      const x = parseIfArgs(s);
      return '=AVERAGEIF(' + x.range + ',' + x.criteria + (x.sum ? ',' + x.sum : '') + ')';
    }
  });

  /* ---------- 14. 查找公式生成 ---------- */

  add('sheet-formula-lookup', 'office', '查找公式生成', '输入 查找值,查找区域,返回列序号（从 1 起）；生成 VLOOKUP/INDEX+MATCH/XLOOKUP，不执行', 'A2,B2:D100,2', {
    'VLOOKUP': function (s) {
      const x = parseLookupArgs(s);
      return '=VLOOKUP(' + x.key + ',' + x.table + ',' + x.n + ',FALSE)';
    },
    'INDEX+MATCH': function (s) {
      const x = parseLookupArgs(s);
      return '=INDEX(' + x.table + ',MATCH(' + x.key + ',' + x.lookupArray + ',0),' + x.n + ')';
    },
    'XLOOKUP': function (s) {
      const x = parseLookupArgs(s);
      return '=XLOOKUP(' + x.key + ',' + x.lookupArray + ',' + x.returnArray + ')';
    }
  });

  /* ---------- 15. 公式填充 ---------- */

  add('sheet-formula-fill', 'office', '公式填充', '首行 起始单元格,行数,列数，次行公式；按复制规则平移相对引用，最多 500 条', 'C1,3,1\n=SUM(A1:B1)', {
    '填充公式': function (s) { return fillFormulas(s, false); },
    '带地址': function (s) { return fillFormulas(s, true); }
  });
})();
