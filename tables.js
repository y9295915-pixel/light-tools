/* tables.js —— CSV 表格处理工具集（20 个）
 * 经典浏览器脚本：IIFE、纯 JS、无依赖、无网络、不执行输入。
 * 依赖宿主提供的全局函数：
 *   add(id, 'data', 短名, 描述, 示例, { 按钮名: 输入字符串 => 输出字符串 })
 *   csv(source)   把 CSV 文本解析为二维字符串数组（global csv）
 *   table(rows)   把二维字符串数组转回 CSV 文本（global table）
 *
 * 统一约定：
 *   - 分类统一为 data，id 统一以 tbl- 开头。
 *   - 除 tbl-stats、tbl-clean 外，首行都是参数行，从第二行起才是 CSV。
 *     参数行只占一行，按 CSV 单行规则解析：含逗号、双引号时用双引号括起，引号内部的双引号写成两个。
 *   - CSV 第一行永远是表头，不参与数据操作；列可用列名或从 1 开始的列号指定
 *     （先按列名精确匹配，找不到再把纯数字当作列号；表头重名时只能写列号）。
 *   - 参数中的列名、新列名、填充值、查找/替换内容、常量值会去掉首尾空白；
 *     tbl-merge 的连接符和 tbl-split 的分隔符原样使用。
 *   - 规模上限：输入最多 2000000 个字符；含表头最多 5000 行、100 列、500000 个单元格。
 *   - 非法输入一律抛出中文 Error。
 */
(function () {
  'use strict';

  if (typeof add !== 'function') throw new Error('缺少全局 add 注册函数');
  if (typeof csv !== 'function' || typeof table !== 'function') throw new Error('缺少全局 csv 或 table 函数');

  const MAX_INPUT = 2000000;
  const MAX_ROWS = 5000;
  const MAX_COLS = 100;
  const MAX_CELLS = 500000;
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const COND_RE = /^\s*([^=!<>]+?)\s*(>=|<=|!=|不包含|包含|=|>|<)\s*(.*?)\s*$/;
  const collator = new Intl.Collator('zh-CN', { numeric: true });

  function fail(msg) { throw new Error(msg); }

  /* 拆出首行参数与后续 CSV 文本；兼容 BOM、CRLF、CR */
  function splitInput(s) {
    if (typeof s !== 'string') fail('请输入 CSV 表格文本');
    if (s.length > MAX_INPUT) fail('输入内容过长，最多 ' + MAX_INPUT + ' 个字符');
    s = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const i = s.indexOf('\n');
    if (i < 0) fail('首行写参数，后续行写 CSV 表格');
    const line = s.slice(0, i);
    if (!line.trim()) fail('首行参数不能为空');
    let args;
    try { args = csv(line)[0]; } catch (e) { fail('首行参数格式有误：' + e.message); }
    return { args: args, text: s.slice(i + 1) };
  }

  /* 仅解析 CSV（无参数行），统一做规模校验 */
  function parseTable(text) {
    if (typeof text !== 'string' || !text.trim()) fail('请输入 CSV 表格数据');
    if (text.length > MAX_INPUT) fail('CSV 内容过长，最多 ' + MAX_INPUT + ' 个字符');
    let rows;
    try { rows = csv(text); } catch (e) { fail('CSV 格式有误：' + e.message); }
    if (!rows || !rows.length || !rows[0].length) fail('请输入 CSV 表格数据');
    if (rows.length < 2) fail('表格至少需要表头行和一行数据');
    if (rows.length > MAX_ROWS) fail('表格行数过多，最多 ' + MAX_ROWS + ' 行（含表头）');
    if (rows[0].length > MAX_COLS) fail('表格列数过多，最多 ' + MAX_COLS + ' 列');
    if (rows.length * rows[0].length > MAX_CELLS) fail('表格规模过大，最多 ' + MAX_CELLS + ' 个单元格');
    return rows;
  }

  /* 结果校验并转回 CSV */
  function emit(rows) {
    const cols = rows[0].length;
    if (!cols || rows.some(r => r.length !== cols)) fail('结果各行列数不一致');
    if (rows.length > MAX_ROWS) fail('结果超过 ' + MAX_ROWS + ' 行，请缩小处理范围');
    if (cols > MAX_COLS) fail('结果超过 ' + MAX_COLS + ' 列，请缩小处理范围');
    if (rows.length * cols > MAX_CELLS) fail('结果超过 ' + MAX_CELLS + ' 个单元格，请缩小处理范围');
    return table(rows);
  }

  function need(args, n, hint) {
    if (args.length !== n) fail('首行参数格式有误：' + hint);
    return args;
  }

  function intArg(token, label, min, max) {
    const t = String(token == null ? '' : token).trim();
    if (!/^\d+$/.test(t)) fail(label + '必须是非负整数');
    const n = Number(t);
    if (!Number.isSafeInteger(n) || n < min || n > max) fail(label + '需在 ' + min + '～' + max + ' 之间');
    return n;
  }

  /* 列名优先、列号（从 1 开始）兜底 */
  function colIndex(rows, token, label) {
    const name = String(token == null ? '' : token).trim();
    if (!name) fail((label || '列名') + '不能为空');
    const header = rows[0], hits = [];
    for (let i = 0; i < header.length; i++) if (header[i].trim() === name) hits.push(i);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) fail('表头中「' + name + '」出现 ' + hits.length + ' 次，请改用列号（从 1 开始）');
    if (/^[1-9]\d*$/.test(name)) {
      const i = Number(name) - 1;
      if (i < header.length) return i;
      fail('列号 ' + name + ' 超出范围，共 ' + header.length + ' 列');
    }
    fail('找不到列「' + name + '」，可用列：' + header.map((h, i) => (i + 1) + '.' + (h || '（空）')).join('、'));
  }

  function fmt(n) {
    if (!Number.isFinite(n)) fail('计算结果超出范围');
    const v = Number(n.toPrecision(12));
    return String(v === 0 ? 0 : v);
  }

  /* 1. 表格前几行 */
  add('tbl-head', 'data', '表格前几行',
    '保留表头和前 N 行数据。首行写行数 N（0～' + (MAX_ROWS - 1) + '），后续为 CSV；CSV 第一行是表头，不计入 N。',
    '2\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '提取': s => {
        const { args, text } = splitInput(s);
        need(args, 1, '只写一个行数，如 2');
        const n = intArg(args[0], '行数', 0, MAX_ROWS - 1);
        const rows = parseTable(text);
        return emit([rows[0], ...rows.slice(1, n + 1)]);
      }
    });

  /* 2. 表格后几行 */
  add('tbl-tail', 'data', '表格后几行',
    '保留表头和最后 N 行数据。首行写行数 N（0～' + (MAX_ROWS - 1) + '），后续为 CSV；CSV 第一行是表头，不计入 N。',
    '2\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '提取': s => {
        const { args, text } = splitInput(s);
        need(args, 1, '只写一个行数，如 2');
        const n = intArg(args[0], '行数', 0, MAX_ROWS - 1);
        const rows = parseTable(text);
        const data = rows.slice(1);
        return emit([rows[0], ...(n ? data.slice(-n) : [])]);
      }
    });

  /* 3. 截取行区间 */
  add('tbl-slice', 'data', '截取行区间',
    '保留表头和指定区间的数据行。首行写 起始行,结束行（从 1 开始，含首尾），后续为 CSV；CSV 第一行是表头，结束行超出时截到末行。',
    '2,3\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '提取': s => {
        const { args, text } = splitInput(s);
        need(args, 2, '写 起始行,结束行，如 2,3');
        const start = intArg(args[0], '起始行', 1, MAX_ROWS - 1);
        const end = intArg(args[1], '结束行', 1, MAX_ROWS - 1);
        if (start > end) fail('起始行不能大于结束行');
        const rows = parseTable(text);
        const data = rows.slice(1);
        if (start > data.length) fail('起始行 ' + start + ' 超出数据行数（共 ' + data.length + ' 行）');
        return emit([rows[0], ...data.slice(start - 1, end)]);
      }
    });

  /* 4. 选取列 */
  add('tbl-select', 'data', '选取列',
    '按指定顺序保留列。首行写列名或从 1 开始的列号，多个用逗号分隔；后续为 CSV，第一行是表头。',
    '销量,城市\n城市,月份,销量\n杭州,三月,120\n南京,三月,95', {
      '提取': s => {
        const { args, text } = splitInput(s);
        if (!args.length) fail('首行至少写一个要保留的列名或列号');
        const rows = parseTable(text);
        const idxs = args.map((a, i) => colIndex(rows, a, '第 ' + (i + 1) + ' 个列名'));
        if (new Set(idxs).size !== idxs.length) fail('同一列不能重复选取');
        return emit(rows.map(r => idxs.map(i => r[i])));
      }
    });

  /* 5. 删除列 */
  add('tbl-drop', 'data', '删除列',
    '删除指定列并保留其余列。首行写要删除的列名或从 1 开始的列号，多个用逗号分隔；后续为 CSV，第一行是表头。',
    '月份\n城市,月份,销量\n杭州,三月,120\n南京,三月,95', {
      '删除': s => {
        const { args, text } = splitInput(s);
        if (!args.length) fail('首行至少写一个要删除的列名或列号');
        const rows = parseTable(text);
        const drop = new Set(args.map((a, i) => colIndex(rows, a, '第 ' + (i + 1) + ' 个列名')));
        if (drop.size >= rows[0].length) fail('不能删除全部列，至少要保留一列');
        const keep = rows[0].map((_, i) => i).filter(i => !drop.has(i));
        return emit(rows.map(r => keep.map(i => r[i])));
      }
    });

  /* 6. 重命名列 */
  add('tbl-rename', 'data', '重命名列',
    '重命名一列或多列。首行写 旧列=新列名，多组用逗号分隔（新列名不能与其他列重名）；后续为 CSV，第一行是表头。',
    '月份=月\n城市,月份,销量\n杭州,三月,120\n南京,三月,95', {
      '重命名': s => {
        const { args, text } = splitInput(s);
        if (!args.length) fail('首行至少写一组 旧列=新列名');
        const rows = parseTable(text);
        const header = rows[0].slice(), renamed = new Map();
        args.forEach((arg, i) => {
          const k = arg.indexOf('=');
          if (k < 0) fail('第 ' + (i + 1) + ' 组格式应为 旧列=新列名：' + arg);
          const name = arg.slice(k + 1).trim();
          if (!name) fail('新列名不能为空');
          const idx = colIndex(rows, arg.slice(0, k), '第 ' + (i + 1) + ' 组旧列');
          if (renamed.has(idx)) fail('第 ' + (idx + 1) + ' 列被重复重命名');
          renamed.set(idx, name);
        });
        for (const [idx, name] of renamed) {
          for (let j = 0; j < header.length; j++) {
            if (j === idx) continue;
            const other = renamed.has(j) ? renamed.get(j) : header[j].trim();
            if (other === name) fail('新列名「' + name + '」与第 ' + (j + 1) + ' 列重名');
          }
        }
        for (const [idx, name] of renamed) header[idx] = name;
        return emit([header, ...rows.slice(1)]);
      }
    });

  /* 7. 添加列 */
  add('tbl-addcol', 'data', '添加列',
    '在表格末尾追加一列或多列固定内容。首行写 列名=内容，多列用逗号分隔（内容可为空，首尾空白自动忽略）；后续为 CSV，第一行是表头。',
    '备注=已核对\n城市,销量\n杭州,120\n南京,95', {
      '添加': s => {
        const { args, text } = splitInput(s);
        if (!args.length) fail('首行至少写一组 列名=内容');
        const rows = parseTable(text);
        const names = [], values = [];
        args.forEach((arg, i) => {
          const k = arg.indexOf('=');
          if (k < 0) fail('第 ' + (i + 1) + ' 组格式应为 列名=内容：' + arg);
          const name = arg.slice(0, k).trim(), value = arg.slice(k + 1).trim();
          if (!name) fail('新列名不能为空');
          if (rows[0].some(h => h.trim() === name)) fail('列名「' + name + '」已存在');
          if (names.includes(name)) fail('新列名「' + name + '」重复');
          names.push(name); values.push(value);
        });
        if (rows[0].length + names.length > MAX_COLS) fail('添加后列数超过上限 ' + MAX_COLS);
        return emit(rows.map((r, i) => i === 0 ? [...r, ...names] : [...r, ...values]));
      }
    });

  /* 8. 列统计 */
  add('tbl-stats', 'data', '列统计',
    '逐列统计非空、空值、唯一值，并给出数值列的合计、平均、最小、最大。直接输入 CSV（不需要参数行），CSV 第一行是表头；非数字单元格只计入非空与唯一值。',
    '城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '统计': s => {
        const rows = parseTable(s);
        const header = rows[0], data = rows.slice(1);
        const out = [['列名', '非空', '空值', '唯一值', '数值个数', '合计', '平均', '最小', '最大']];
        for (let i = 0; i < header.length; i++) {
          let nonEmpty = 0, empty = 0, numCount = 0, sum = 0, min = Infinity, max = -Infinity;
          const uniq = new Set();
          for (const r of data) {
            const v = r[i].trim();
            if (v === '') { empty++; continue; }
            nonEmpty++; uniq.add(v);
            if (NUM_RE.test(v)) {
              const n = Number(v);
              if (Number.isFinite(n)) {
                numCount++; sum += n;
                if (n < min) min = n;
                if (n > max) max = n;
              }
            }
          }
          out.push([header[i], String(nonEmpty), String(empty), String(uniq.size), String(numCount),
            numCount ? fmt(sum) : '', numCount ? fmt(sum / numCount) : '',
            numCount ? fmt(min) : '', numCount ? fmt(max) : '']);
        }
        return emit(out);
      }
    });

  /* 9. 分组计数 */
  add('tbl-group', 'data', '分组计数',
    '按指定列分组计数并计算占比，按次数从高到低排列。首行写一个或多个分组列（列名或从 1 开始的列号，逗号分隔），后续为 CSV；CSV 第一行是表头，按单元格原文分组。',
    '月份\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '统计': s => {
        const { args, text } = splitInput(s);
        if (!args.length) fail('首行至少写一个分组列');
        const rows = parseTable(text);
        const idxs = args.map((a, i) => colIndex(rows, a, '第 ' + (i + 1) + ' 个分组列'));
        const map = new Map();
        for (const r of rows.slice(1)) {
          const key = idxs.map(i => r[i]), id = JSON.stringify(key);
          if (!map.has(id)) map.set(id, { key: key, n: 0 });
          map.get(id).n++;
        }
        const total = rows.length - 1;
        const groups = [...map.values()];
        groups.forEach((g, i) => { g.order = i; });
        groups.sort((a, b) => b.n - a.n || a.order - b.order);
        return emit([
          [...idxs.map(i => rows[0][i]), '次数', '占比'],
          ...groups.map(g => [...g.key, String(g.n), (g.n / total * 100).toFixed(2) + '%'])
        ]);
      }
    });

  /* 10. 分组求和 */
  add('tbl-groupsum', 'data', '分组求和',
    '按指定列分组，对数值列求和并给出条数与平均，按分组首次出现顺序输出。首行写 分组列,数值列（列名或从 1 开始的列号），后续为 CSV；CSV 第一行是表头，数值列为空的行跳过、非数字会报错。',
    '月份,销量\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '汇总': s => {
        const { args, text } = splitInput(s);
        need(args, 2, '写 分组列,数值列，如 月份,销量');
        const rows = parseTable(text);
        const gi = colIndex(rows, args[0], '分组列'), vi = colIndex(rows, args[1], '数值列');
        const map = new Map();
        rows.slice(1).forEach((row, r) => {
          const key = row[gi];
          if (!map.has(key)) map.set(key, { key: key, sum: 0, n: 0 });
          const cell = row[vi].trim();
          if (cell === '') return;
          if (!NUM_RE.test(cell)) fail('第 ' + (r + 1) + ' 行数据「' + rows[0][vi] + '」不是有效数字：' + cell);
          const n = Number(cell);
          if (!Number.isFinite(n)) fail('第 ' + (r + 1) + ' 行数据「' + rows[0][vi] + '」超出可计算范围：' + cell);
          const g = map.get(key);
          g.sum += n; g.n++;
        });
        const out = [[rows[0][gi], '合计', '条数', '平均']];
        for (const g of map.values()) {
          out.push([g.key, fmt(g.sum), String(g.n), g.n ? fmt(g.sum / g.n) : '']);
        }
        return emit(out);
      }
    });

  /* 11. 透视汇总 */
  add('tbl-pivot', 'data', '透视汇总',
    '生成透视表：交叉单元格为数值列之和，无数据填 0。首行写 行字段,列字段,数值字段（列名或从 1 开始的列号），后续为 CSV；CSV 第一行是表头，数值列为空的行跳过、非数字会报错。',
    '城市,月份,销量\n城市,月份,销量\n杭州,三月,120\n杭州,四月,80\n南京,三月,95', {
      '汇总': s => {
        const { args, text } = splitInput(s);
        need(args, 3, '写 行字段,列字段,数值字段，如 城市,月份,销量');
        const rows = parseTable(text);
        const ri = colIndex(rows, args[0], '行字段'), ci = colIndex(rows, args[1], '列字段'), vi = colIndex(rows, args[2], '数值字段');
        const rowIdx = new Map(), colIdx = new Map(), rowKeys = [], colKeys = [], cells = new Map();
        rows.slice(1).forEach((row, r) => {
          const cell = row[vi].trim();
          if (cell === '') return;
          if (!NUM_RE.test(cell)) fail('第 ' + (r + 1) + ' 行数据「' + rows[0][vi] + '」不是有效数字：' + cell);
          const n = Number(cell);
          if (!Number.isFinite(n)) fail('第 ' + (r + 1) + ' 行数据「' + rows[0][vi] + '」超出可计算范围：' + cell);
          const rk = row[ri], ck = row[ci];
          if (!rowIdx.has(rk)) { rowIdx.set(rk, rowKeys.length); rowKeys.push(rk); }
          if (!colIdx.has(ck)) { colIdx.set(ck, colKeys.length); colKeys.push(ck); }
          const id = rowIdx.get(rk) + '\u0000' + colIdx.get(ck);
          cells.set(id, (cells.get(id) || 0) + n);
        });
        if (!rowKeys.length) fail('数值列全为空，没有可汇总的数据');
        const outRows = rowKeys.length + 1, outCols = colKeys.length + 1;
        if (outRows > MAX_ROWS || outCols > MAX_COLS || outRows * outCols > MAX_CELLS) {
          fail('透视结果过大（' + outRows + ' 行 × ' + outCols + ' 列），请减少行或列的取值种类');
        }
        const out = [[rows[0][ri], ...colKeys]];
        rowKeys.forEach((rk, i) => out.push([rk, ...colKeys.map((_, j) => {
          const v = cells.get(i + '\u0000' + j);
          return v === undefined ? '0' : fmt(v);
        })]));
        return emit(out);
      }
    });

  /* 12. 条件筛选 */
  add('tbl-filter', 'data', '条件筛选',
    '按条件保留数据行。首行写 列名 运算符 值，运算符支持 =、!=、>、>=、<、<=、包含、不包含（如 销量>=100；列名含运算符时请写列号），后续为 CSV；CSV 第一行是表头。文本比较区分大小写，数值比较时非数字单元格视为不匹配。',
    '销量>=100\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '筛选': s => {
        const { args, text } = splitInput(s);
        need(args, 1, '只写一个条件，如 销量>=100');
        const m = COND_RE.exec(args[0]);
        if (!m) fail('筛选条件格式应为 列名 运算符 值，例如 销量>=100');
        const op = m[2], value = m[3];
        if (/^(?:>|<|>=|<=)$/.test(op)) {
          if (!NUM_RE.test(value)) fail('数值比较的筛选值必须是数字：' + (value || '（空）'));
        } else if ((op === '包含' || op === '不包含') && !value) {
          fail('包含/不包含的关键词不能为空');
        }
        const rows = parseTable(text);
        const idx = colIndex(rows, m[1], '筛选列');
        const keep = rows.slice(1).filter(r => {
          const cell = r[idx].trim();
          if (op === '=') return cell === value;
          if (op === '!=') return cell !== value;
          if (op === '包含') return cell.includes(value);
          if (op === '不包含') return !cell.includes(value);
          if (!NUM_RE.test(cell)) return false;
          const a = Number(cell), b = Number(value);
          return op === '>' ? a > b : op === '>=' ? a >= b : op === '<' ? a < b : a <= b;
        });
        return emit([rows[0], ...keep]);
      }
    });

  /* 13. 关键词搜索 */
  add('tbl-find', 'data', '关键词搜索',
    '在全部列中搜索关键词，保留包含关键词的数据行（英文不区分大小写，表头不参与搜索）。首行写关键词，含逗号时用双引号括起，后续为 CSV；CSV 第一行是表头。',
    '三月\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '搜索': s => {
        const { args, text } = splitInput(s);
        need(args, 1, '只写一个关键词');
        const kw = args[0].trim();
        if (!kw) fail('关键词不能为空');
        const rows = parseTable(text), low = kw.toLowerCase();
        const hits = rows.slice(1).filter(r => r.some(c => c.toLowerCase().includes(low)));
        return emit([rows[0], ...hits]);
      }
    });

  /* 14. 表格排序 */
  function sortTable(s, dir) {
    const { args, text } = splitInput(s);
    need(args, 1, '只写一个排序列，如 销量');
    const rows = parseTable(text), idx = colIndex(rows, args[0], '排序列'), data = rows.slice(1);
    const numeric = data.filter(r => r[idx].trim() !== '').every(r => {
      const v = r[idx].trim();
      return NUM_RE.test(v) && Number.isFinite(Number(v));
    });
    const compare = numeric
      ? (a, b) => Number(a[idx]) - Number(b[idx])
      : (a, b) => collator.compare(a[idx].trim(), b[idx].trim());
    const sorted = data.slice().sort((a, b) => {
      const ae = a[idx].trim() === '', be = b[idx].trim() === '';
      if (ae || be) return ae && be ? 0 : ae ? 1 : -1;
      return dir * compare(a, b);
    });
    return emit([rows[0], ...sorted]);
  }
  add('tbl-sort', 'data', '表格排序',
    '按指定列排序，表头保留。首行写排序列（列名或从 1 开始的列号），后续为 CSV；CSV 第一行是表头。该列非空值全为数字时按数值排序，否则按拼音与数字顺序排序；空值始终排在最后。',
    '销量\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n上海,四月,110', {
      '升序': s => sortTable(s, 1),
      '降序': s => sortTable(s, -1)
    });

  /* 15. 表格去重 */
  function dedupeTable(s, keepLast) {
    const { args, text } = splitInput(s);
    if (!args.length) fail('首行写判重列，或写 全部');
    const rows = parseTable(text);
    const all = args.length === 1 && args[0].trim() === '全部';
    if (!all && args.some(a => a.trim() === '全部')) fail('“全部”不能和其他列一起写');
    const idxs = all ? rows[0].map((_, i) => i) : args.map((a, i) => colIndex(rows, a, '第 ' + (i + 1) + ' 个判重列'));
    const data = rows.slice(1);
    const keyOf = r => JSON.stringify(idxs.map(i => r[i]));
    let picked;
    if (keepLast) {
      const last = new Map();
      data.forEach((r, i) => last.set(keyOf(r), i));
      picked = data.filter((r, i) => last.get(keyOf(r)) === i);
    } else {
      const seen = new Set();
      picked = data.filter(r => {
        const k = keyOf(r);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    return emit([rows[0], ...picked]);
  }
  add('tbl-dedupe', 'data', '表格去重',
    '按指定列去重，表头保留。首行写判重列（列名或从 1 开始的列号，多个用逗号分隔），写 全部 表示整行判重；后续为 CSV，CSV 第一行是表头。按单元格原文比较，区分大小写与空格。',
    '城市\n城市,月份,销量\n杭州,三月,120\n南京,三月,95\n杭州,四月,80', {
      '保留首次': s => dedupeTable(s, false),
      '保留末次': s => dedupeTable(s, true)
    });

  /* 16. 空值填充 */
  add('tbl-fill', 'data', '空值填充',
    '把指定列的空单元格（含只有空白的单元格）填充为固定内容。首行写 列名,填充值（列名写 全部 表示所有列，名为“全部”的列请用列号），后续为 CSV；CSV 第一行是表头。',
    '备注,无\n城市,备注,销量\n杭州,,120\n南京,补货,95', {
      '填充': s => {
        const { args, text } = splitInput(s);
        need(args, 2, '写 列名,填充值，如 备注,无');
        const value = args[1].trim();
        if (!value) fail('填充值不能为空');
        const rows = parseTable(text);
        const col = args[0].trim();
        const idxs = col === '全部' ? rows[0].map((_, i) => i) : [colIndex(rows, col, '填充列')];
        const targets = new Set(idxs);
        return emit(rows.map((r, i) => i === 0 ? r.slice() : r.map((c, j) => targets.has(j) && c.trim() === '' ? value : c)));
      }
    });

  /* 17. 拆分列 */
  add('tbl-split', 'data', '拆分列',
    '按分隔符把一列拆成多列，新列紧跟原列并命名为 原列名_1、原列名_2…，不足补空。首行写 列名,分隔符（按普通文字匹配，分隔符含逗号时用双引号括起），后续为 CSV；CSV 第一行是表头。',
    '标签,;\n城市,标签,销量\n杭州,生鲜;水果,120\n南京,水果,95', {
      '拆分': s => {
        const { args, text } = splitInput(s);
        need(args, 2, '写 列名,分隔符，如 标签,;');
        const sep = args[1];
        if (!sep) fail('分隔符不能为空');
        const rows = parseTable(text), idx = colIndex(rows, args[0], '拆分列');
        const data = rows.slice(1);
        const pieces = data.map(r => r[idx] === '' ? [''] : r[idx].split(sep));
        const parts = pieces.reduce((m, p) => Math.max(m, p.length), 1);
        if (rows[0].length - 1 + parts > MAX_COLS) fail('拆分后列数超过上限 ' + MAX_COLS + ' 列，请换用更少的分隔符');
        const base = rows[0][idx];
        const header = [
          ...rows[0].slice(0, idx),
          ...Array.from({ length: parts }, (_, i) => base + '_' + (i + 1)),
          ...rows[0].slice(idx + 1)
        ];
        return emit([header, ...data.map((r, k) => [
          ...r.slice(0, idx),
          ...Array.from({ length: parts }, (_, i) => pieces[k][i] === undefined ? '' : pieces[k][i]),
          ...r.slice(idx + 1)
        ])]);
      }
    });

  /* 18. 合并列 */
  add('tbl-merge', 'data', '合并列',
    '把多列内容用连接符拼成一列，新列追加在末尾。首行写 新列名,连接符,列1,列2…（至少两列，列可写列名或从 1 开始的列号；连接符可为空、原样使用，含逗号时用双引号括起），后续为 CSV；CSV 第一行是表头。',
    '全称,-,城市,月份\n城市,月份,销量\n杭州,三月,120\n南京,三月,95', {
      '合并': s => {
        const { args, text } = splitInput(s);
        if (args.length < 4) fail('首行参数格式应为 新列名,连接符,列1,列2（至少两列）');
        const name = args[0].trim(), sep = args[1];
        if (!name) fail('新列名不能为空');
        const rows = parseTable(text);
        if (rows[0].some(h => h.trim() === name)) fail('列名「' + name + '」已存在');
        const idxs = args.slice(2).map((a, i) => colIndex(rows, a, '第 ' + (i + 1) + ' 个待合并列'));
        if (rows[0].length + 1 > MAX_COLS) fail('合并后列数超过上限 ' + MAX_COLS);
        return emit(rows.map((r, i) => i === 0 ? [...r, name] : [...r, idxs.map(j => r[j]).join(sep)]));
      }
    });

  /* 19. 列内容替换 */
  add('tbl-replace', 'data', '列内容替换',
    '把指定列中的文字全部替换为另一段文字（按普通文字匹配、区分大小写）。首行写 列名,查找内容,替换内容（列名可写 全部，替换内容可留空表示删除，查找内容不能为空，首尾空白自动忽略），后续为 CSV；CSV 第一行是表头。',
    '月份,三月,3月\n城市,月份,销量\n杭州,三月,120\n南京,三月,95', {
      '替换': s => {
        const { args, text } = splitInput(s);
        need(args, 3, '写 列名,查找内容,替换内容，如 月份,三月,3月');
        const find = args[1].trim(), rep = args[2].trim();
        if (!find) fail('查找内容不能为空');
        const rows = parseTable(text);
        const col = args[0].trim();
        const targets = new Set(col === '全部' ? rows[0].map((_, i) => i) : [colIndex(rows, col, '目标列')]);
        return emit(rows.map((r, i) => i === 0 ? r.slice() : r.map((c, j) => targets.has(j) ? c.split(find).join(rep) : c)));
      }
    });

  /* 20. 清理表格 */
  function dropEmptyRows(rows) {
    return [rows[0], ...rows.slice(1).filter(r => r.some(c => c.trim() !== ''))];
  }
  function dropEmptyCols(rows) {
    const keep = rows[0].map((_, i) => rows.some(r => r[i].trim() !== ''));
    if (!keep.some(Boolean)) fail('清理后没有剩余列');
    return rows.map(r => r.filter((_, i) => keep[i]));
  }
  add('tbl-clean', 'data', '清理表格',
    '清理表格中的多余空白、空行和空列，表头保留。直接输入 CSV（不需要参数行），CSV 第一行是表头；只有表头和全部数据都为空的列才会被当作空列删除。',
    '  城市 , 月份 ,销量\n 杭州 , 三月 ,120\n南京, 三月 ,95', {
      '去首尾空白': s => emit(parseTable(s).map(r => r.map(c => c.trim()))),
      '删除空行': s => emit(dropEmptyRows(parseTable(s))),
      '删除空列': s => emit(dropEmptyCols(parseTable(s))),
      '全部清理': s => emit(dropEmptyCols(dropEmptyRows(parseTable(s).map(r => r.map(c => c.trim())))))
    });
})();
