/* motoring.js — 汽车行车记录、油耗、充电日志、续航实测与车队行程统计（40 项，cat=life，id=motoring-*）
 * 浏览器经典脚本 IIFE：调用全局 add(id, cat, name, desc, sample, actions) 注册工具。
 * 直接运行 node motoring.js 时使用内置收集器，并执行全部示例与边界自测。
 * 仅做离线记账与算术统计，不含任何安全、驾驶或运营操作建议。
 *
 * 单位约定：
 *   里程 km；时长 min 或 h（按各项说明）；速度 km/h；油量 L；油耗 L/100km；
 *   电量 kWh；电耗 kWh/100km；功率 kW；SOC 与效率用 %；金额 元；
 *   单价 元/L、元/kWh；费用分摊 元/km；货运周转量 t·km。
 */
(function (root) {
  'use strict';

  const nodeMain = typeof module !== 'undefined' && typeof require === 'function' && require.main === module;
  const local = {};
  const add = (id, cat, name, desc, sample, actions) => {
    local[id] = { id, cat, name, desc, sample, actions };
    if (!nodeMain && typeof root.add === 'function') root.add(id, cat, name, desc, sample, actions);
  };

  /* ---------- 通用解析、校验与格式化 ---------- */

  const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function fail(message) { throw new Error(message); }

  function checkFinite(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('计算结果超出可计算范围');
    if (Object.is(value, -0)) return 0;
    return value;
  }

  function fx(value, digits) {
    checkFinite(value);
    const d = digits == null ? 2 : digits;
    let s = value.toFixed(d);
    if (/^-0(?:\.0+)?$/.test(s)) s = s.slice(1);
    return s;
  }

  function signed(value, digits) {
    const s = fx(value, digits);
    return Number(s) > 0 ? '+' + s : s;
  }

  function num(token, label) {
    const text = String(token == null ? '' : token).trim();
    if (!text) fail(label + '不能为空');
    if (!NUMBER.test(text)) fail(label + '不是有效数字：' + (text.length > 20 ? text.slice(0, 20) + '…' : text));
    const value = Number(text);
    if (!Number.isFinite(value)) fail(label + '超出可计算范围');
    return value;
  }

  function positive(value, label) {
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function nonNegative(value, label) {
    if (value < 0) fail(label + '不能为负数');
    return value;
  }

  function inRange(value, lo, hi, label) {
    if (value < lo || value > hi) fail(label + '须在 ' + lo + '–' + hi + ' 之间');
    return value;
  }

  function integer(value, lo, hi, label) {
    if (!Number.isInteger(value) || value < lo || value > hi) {
      fail(label + '须为 ' + lo + '–' + hi + ' 的整数');
    }
    return value;
  }

  function percentUnit(value, label) {
    inRange(value, 0, 100, label);
    if (!(value > 0)) fail(label + '必须大于 0');
    return value;
  }

  function parseNums(input, labels) {
    if (typeof input !== 'string') fail('请输入用逗号分隔的 ' + labels.length + ' 个数值：' + labels.join('、'));
    const text = input.replace(/^\uFEFF/, '').trim();
    if (!text) fail('输入不能为空，请填写 ' + labels.join('、'));
    const parts = text.split(/[,，]/);
    if (parts.length !== labels.length) {
      fail('需要 ' + labels.length + ' 个数值（' + labels.join('、') + '），实际输入 ' + parts.length + ' 个');
    }
    return parts.map((part, i) => num(part, '第 ' + (i + 1) + ' 项（' + labels[i] + '）'));
  }

  /* 解析多行记录；columns 中带 text:true 的列作为名称，其余列解析为有限数字。 */
  function parseRows(input, columns, options) {
    const opt = options || {};
    const minRows = opt.minRows == null ? 1 : opt.minRows;
    const maxRows = opt.maxRows == null ? 500 : opt.maxRows;
    if (typeof input !== 'string') fail('请输入多行记录，每行用逗号分隔 ' + columns.length + ' 个字段');
    const raw = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!raw) fail('输入不能为空，请按行填写记录');
    const lines = raw.split('\n').map(line => line.trim());
    if (lines.length < minRows) fail('至少需要 ' + minRows + ' 行记录，实际 ' + lines.length + ' 行');
    if (lines.length > maxRows) fail('最多支持 ' + maxRows + ' 行记录，实际 ' + lines.length + ' 行');
    const names = columns.map(col => col.label).join('、');
    return lines.map((line, i) => {
      const rowNo = '第 ' + (i + 1) + ' 行';
      if (!line) fail(rowNo + '为空行，请删除空行');
      const parts = line.split(/[,，]/);
      if (parts.length !== columns.length) {
        fail(rowNo + '需要 ' + columns.length + ' 个字段（' + names + '），实际 ' + parts.length + ' 个');
      }
      const row = {};
      columns.forEach((col, j) => {
        const token = parts[j].trim();
        if (col.text) {
          if (!token) fail(rowNo + col.label + '不能为空');
          if (token.length > 30) fail(rowNo + col.label + '不能超过 30 个字符');
          row[col.key] = token;
        } else {
          row[col.key] = num(token, rowNo + col.label);
        }
      });
      return row;
    });
  }

  function uniqueText(rows, key, what) {
    const seen = new Set();
    rows.forEach((row, i) => {
      if (seen.has(row[key])) fail(what + '名称重复：' + row[key] + '（第 ' + (i + 1) + ' 行）');
      seen.add(row[key]);
    });
  }

  function strictIncrease(values, label) {
    for (let i = 1; i < values.length; i++) {
      if (!(values[i] > values[i - 1])) fail('第 ' + (i + 1) + ' 行' + label + '必须大于上一行（须严格递增）');
    }
  }

  /* ---------- 一、行车记录与行程日志（1–8） ---------- */

  add('motoring-trip-log-summary', 'life', '行程日志汇总',
    '逐行输入行程：里程 km（>0）、时长 min（>0）、耗油 L（≥0），英文逗号分隔，1–500 行；汇总行程数、总里程、总时长（h）、加权均速（km/h）、总耗油（L）与综合油耗（L/100km）',
    '32.5,48,2.6\n18,35,1.7\n56.2,62,4.1', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'km', label: '里程' },
          { key: 'minutes', label: '时长' },
          { key: 'fuel', label: '耗油' }
        ], { minRows: 1, maxRows: 500 });
        let km = 0, minutes = 0, fuel = 0;
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          positive(row.minutes, '第 ' + (i + 1) + ' 行时长');
          nonNegative(row.fuel, '第 ' + (i + 1) + ' 行耗油');
          km += row.km;
          minutes += row.minutes;
          fuel += row.fuel;
        });
        const hours = minutes / 60;
        return '行程 ' + rows.length + ' 条，总里程 ' + fx(km, 2) + ' km，总时长 ' + fx(hours, 2) +
          ' h，加权均速 ' + fx(km / hours, 2) + ' km/h，总耗油 ' + fx(fuel, 2) + ' L，综合油耗 ' +
          fx(fuel / km * 100, 2) + ' L/100km';
      }
    });

  add('motoring-odometer-intervals', 'life', '里程表区间统计',
    '逐行输入里程表读数 km（0–2000000，2–500 行，读数须严格递增）；统计区间数、总增里程（km）、平均每段增里程（km）以及最长/最短单段增里程（km）与对应段号',
    '10000\n10240\n10610\n11300\n11950', {
      '计算': s => {
        const rows = parseRows(s, [{ key: 'odo', label: '里程表读数' }], { minRows: 2, maxRows: 500 });
        rows.forEach((row, i) => inRange(row.odo, 0, 2000000, '第 ' + (i + 1) + ' 行里程表读数'));
        strictIncrease(rows.map(row => row.odo), '里程表读数');
        const gaps = [];
        for (let i = 1; i < rows.length; i++) gaps.push(rows[i].odo - rows[i - 1].odo);
        let total = 0, maxGap = gaps[0], minGap = gaps[0], maxIndex = 0, minIndex = 0;
        gaps.forEach((gap, i) => {
          total += gap;
          if (gap > maxGap) { maxGap = gap; maxIndex = i; }
          if (gap < minGap) { minGap = gap; minIndex = i; }
        });
        return '区间 ' + gaps.length + ' 段，总增里程 ' + fx(total, 2) + ' km，平均每段 ' + fx(total / gaps.length, 2) +
          ' km，最长 ' + fx(maxGap, 2) + ' km（第 ' + (maxIndex + 1) + ' 段），最短 ' + fx(minGap, 2) +
          ' km（第 ' + (minIndex + 1) + ' 段）';
      }
    });

  add('motoring-speed-bias', 'life', '分段均速偏差',
    '逐行输入各段行程：里程 km（>0）、时长 min（>0），英文逗号分隔，1–500 行；比较加权均速（总里程÷总时长，km/h）与各段均速的算术平均（km/h），输出两者差值、相对偏差（%）及最快/最慢段',
    '10,15\n40,30\n20,60', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'km', label: '里程' },
          { key: 'minutes', label: '时长' }
        ], { minRows: 1, maxRows: 500 });
        const speeds = [];
        let totalKm = 0, totalMinutes = 0, simpleSum = 0;
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          positive(row.minutes, '第 ' + (i + 1) + ' 行时长');
          const speed = row.km / (row.minutes / 60);
          speeds.push(speed);
          simpleSum += speed;
          totalKm += row.km;
          totalMinutes += row.minutes;
        });
        const weighted = totalKm / (totalMinutes / 60);
        const simple = simpleSum / speeds.length;
        const bias = simple - weighted;
        let fast = 0, slow = 0;
        speeds.forEach((speed, i) => {
          if (speed > speeds[fast]) fast = i;
          if (speed < speeds[slow]) slow = i;
        });
        return '加权均速 ' + fx(weighted, 2) + ' km/h，分段均速算术平均 ' + fx(simple, 2) + ' km/h，算术平均偏差 ' +
          signed(bias, 2) + ' km/h（相对加权均速 ' + signed(bias / weighted * 100, 2) + '%）；最快第 ' +
          (fast + 1) + ' 段 ' + fx(speeds[fast], 2) + ' km/h，最慢第 ' + (slow + 1) + ' 段 ' +
          fx(speeds[slow], 2) + ' km/h';
      }
    });

  add('motoring-trip-cost-mix', 'life', '行程费用结构统计',
    '逐行输入行程：里程 km（>0）、能源费 元（≥0）、其他费用 元（≥0，如过路、停车），英文逗号分隔，1–500 行；汇总总里程、总费用、能源费占比（%，总费用为 0 时记 0%）、每公里总费用与每公里能源费（元/km）',
    '120,72,35\n45,28,8\n300,180,110', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'km', label: '里程' },
          { key: 'energy', label: '能源费' },
          { key: 'other', label: '其他费用' }
        ], { minRows: 1, maxRows: 500 });
        let km = 0, energy = 0, other = 0;
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          nonNegative(row.energy, '第 ' + (i + 1) + ' 行能源费');
          nonNegative(row.other, '第 ' + (i + 1) + ' 行其他费用');
          km += row.km;
          energy += row.energy;
          other += row.other;
        });
        const total = energy + other;
        const share = total > 0 ? energy / total * 100 : 0;
        return '行程 ' + rows.length + ' 条，总里程 ' + fx(km, 2) + ' km，总费用 ' + fx(total, 2) +
          ' 元，能源费占比 ' + fx(share, 2) + '%，每公里总费用 ' + fx(total / km, 3) + ' 元/km，每公里能源费 ' +
          fx(energy / km, 3) + ' 元/km';
      }
    });

  add('motoring-trip-time-split', 'life', '单程时间构成',
    '输入单程里程 km（>0）、行驶时长 min（>0）、停车等待 min（≥0），英文逗号分隔；按总耗时=行驶+等待计算行驶占比、等待占比（%）以及全程均速、行驶均速（km/h）',
    '36,42,18', {
      '计算': s => {
        const [km, moving, waiting] = parseNums(s, ['里程', '行驶时长', '停车等待']);
        positive(km, '里程');
        positive(moving, '行驶时长');
        nonNegative(waiting, '停车等待');
        const elapsed = moving + waiting;
        return '总耗时 ' + fx(elapsed, 2) + ' min，行驶占比 ' + fx(moving / elapsed * 100, 2) + '%，等待占比 ' +
          fx(waiting / elapsed * 100, 2) + '%；全程均速 ' + fx(km / (elapsed / 60), 2) + ' km/h，行驶均速 ' +
          fx(km / (moving / 60), 2) + ' km/h';
      }
    });

  add('motoring-duration-deviation', 'life', '行程时长偏差统计',
    '逐行输入行程：计划时长 min（>0）、实际时长 min（>0），英文逗号分隔，1–500 行；统计计划/实际总时长、总体偏差（%，正值为超时）、超时/提前/持平条数、平均每程偏差（min）与最大超时幅度（min）及序号',
    '40,45\n60,58\n30,36\n25,25', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'plan', label: '计划时长' },
          { key: 'actual', label: '实际时长' }
        ], { minRows: 1, maxRows: 500 });
        let totalPlan = 0, totalActual = 0, over = 0, early = 0, equal = 0;
        let maxOver = 0, maxOverRow = -1;
        rows.forEach((row, i) => {
          positive(row.plan, '第 ' + (i + 1) + ' 行计划时长');
          positive(row.actual, '第 ' + (i + 1) + ' 行实际时长');
          totalPlan += row.plan;
          totalActual += row.actual;
          const diff = row.actual - row.plan;
          if (diff > 1e-9) {
            over += 1;
            if (maxOverRow < 0 || diff > maxOver) { maxOver = diff; maxOverRow = i; }
          } else if (diff < -1e-9) {
            early += 1;
          } else {
            equal += 1;
          }
        });
        const overall = (totalActual - totalPlan) / totalPlan * 100;
        const avgDiff = (totalActual - totalPlan) / rows.length;
        const maxText = maxOverRow >= 0 ? fx(maxOver, 2) + ' min（第 ' + (maxOverRow + 1) + ' 条）' : '无';
        return '共 ' + rows.length + ' 条，计划总时长 ' + fx(totalPlan, 2) + ' min，实际总时长 ' + fx(totalActual, 2) +
          ' min，总体偏差 ' + signed(overall, 2) + '%（正值为超时）；超时 ' + over + ' 条、提前 ' + early +
          ' 条、持平 ' + equal + ' 条，平均每程偏差 ' + signed(avgDiff, 2) + ' min，最大超时 ' + maxText;
      }
    });

  add('motoring-odo-gps-bias', 'life', '里程表与GPS偏差统计',
    '逐行输入同一行程的里程表增量 km（>0）与 GPS 里程 km（>0），英文逗号分隔，1–500 行；按合计量与逐行绝对值统计里程表相对 GPS 的偏差（%，正值为里程表偏高），并给出最大绝对偏差行程',
    '105,100\n52,50\n210,205\n88,90', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'odo', label: '里程表增量' },
          { key: 'gps', label: 'GPS 里程' }
        ], { minRows: 1, maxRows: 500 });
        let totalOdo = 0, totalGps = 0, absSum = 0;
        let maxAbs = -1, maxSigned = 0, maxRow = 0;
        rows.forEach((row, i) => {
          positive(row.odo, '第 ' + (i + 1) + ' 行里程表增量');
          positive(row.gps, '第 ' + (i + 1) + ' 行GPS 里程');
          const rel = (row.odo - row.gps) / row.gps * 100;
          totalOdo += row.odo;
          totalGps += row.gps;
          absSum += Math.abs(rel);
          if (Math.abs(rel) > maxAbs) { maxAbs = Math.abs(rel); maxSigned = rel; maxRow = i; }
        });
        const totalBias = (totalOdo - totalGps) / totalGps * 100;
        return '里程表合计 ' + fx(totalOdo, 2) + ' km，GPS 合计 ' + fx(totalGps, 2) + ' km，总量偏差 ' +
          signed(totalBias, 2) + '%（正值为里程表偏高）；各行程平均绝对偏差 ' + fx(absSum / rows.length, 2) +
          '%，最大绝对偏差 ' + signed(maxSigned, 2) + '%（第 ' + (maxRow + 1) + ' 条）';
      }
    });

  add('motoring-fuel-baseline', 'life', '行程油耗基准偏差',
    '逐行输入“行程名,实测油耗 L/100km,基准油耗 L/100km”，英文逗号分隔，1–50 行，行程名不重复且两种油耗均>0；统计实测/基准的算术平均（L/100km）、平均偏差（百分点）、平均相对偏差（%）、高于/低于/持平条数与最大偏高幅度',
    '通勤,8.2,7.8\n周末,9.1,8.5\n长途,6.4,7', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '行程名', text: true },
          { key: 'actual', label: '实测油耗' },
          { key: 'base', label: '基准油耗' }
        ], { minRows: 1, maxRows: 50 });
        uniqueText(rows, 'name', '行程');
        let sumActual = 0, sumBase = 0, sumDiff = 0, sumRel = 0;
        let above = 0, below = 0, equal = 0, maxUp = 0, maxUpName = null;
        rows.forEach((row, i) => {
          positive(row.actual, '第 ' + (i + 1) + ' 行实测油耗');
          positive(row.base, '第 ' + (i + 1) + ' 行基准油耗');
          const diff = row.actual - row.base;
          sumActual += row.actual;
          sumBase += row.base;
          sumDiff += diff;
          sumRel += diff / row.base * 100;
          if (diff > 1e-9) {
            above += 1;
            if (maxUpName == null || diff > maxUp) { maxUp = diff; maxUpName = row.name; }
          } else if (diff < -1e-9) {
            below += 1;
          } else {
            equal += 1;
          }
        });
        const n = rows.length;
        const maxText = maxUpName == null ? '无' : '+' + fx(maxUp, 2) + ' 个百分点（' + maxUpName + '）';
        return '行程 ' + n + ' 条，实测平均油耗 ' + fx(sumActual / n, 2) + ' L/100km，基准平均 ' +
          fx(sumBase / n, 2) + ' L/100km，平均偏差 ' + signed(sumDiff / n, 2) + ' 个百分点，平均相对偏差 ' +
          signed(sumRel / n, 2) + '%；高于基准 ' + above + ' 条、低于基准 ' + below + ' 条、持平 ' + equal +
          ' 条，最大偏高 ' + maxText;
      }
    });

  /* ---------- 二、油耗与补能费用（9–13） ---------- */

  add('motoring-full-tank-economy', 'life', '满箱法油耗核算',
    '按里程递增逐行输入加油记录：里程表 km（0–2000000，严格递增）、本次加油量 L（>0）、是否加满（1=加满，0=未加满），2–500 行；首行须为加满起点且其油量不计，之后累计油量到下一次加满形成一个区间，末尾未加满的油量不计；输出有效区间数、有效里程（km）、有效油量（L）、综合油耗（L/100km）及最低/最高区间油耗（含区间序号）',
    '10000,40,1\n10420,10,0\n10600,45,1\n11050,36,1\n11300,20,0', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'odo', label: '里程表' },
          { key: 'liters', label: '加油量' },
          { key: 'full', label: '是否加满' }
        ], { minRows: 2, maxRows: 500 });
        rows.forEach((row, i) => {
          inRange(row.odo, 0, 2000000, '第 ' + (i + 1) + ' 行里程表');
          positive(row.liters, '第 ' + (i + 1) + ' 行加油量');
          if (row.full !== 0 && row.full !== 1) fail('第 ' + (i + 1) + ' 行是否加满只能填 1（加满）或 0（未加满）');
        });
        strictIncrease(rows.map(row => row.odo), '里程表');
        if (rows[0].full !== 1) fail('首行必须为加满记录（1），作为核算起点');
        const intervals = [];
        let baseOdo = rows[0].odo;
        let accLiters = 0;
        for (let i = 1; i < rows.length; i++) {
          accLiters += rows[i].liters;
          if (rows[i].full === 1) {
            const km = rows[i].odo - baseOdo;
            intervals.push({ km: km, liters: accLiters, economy: accLiters / km * 100 });
            baseOdo = rows[i].odo;
            accLiters = 0;
          }
        }
        if (!intervals.length) fail('至少需要一次在起始加满之后的加满记录，才能形成一个油耗区间');
        let totalKm = 0, totalLiters = 0, best = 0, worst = 0;
        intervals.forEach((item, i) => {
          totalKm += item.km;
          totalLiters += item.liters;
          if (item.economy < intervals[best].economy) best = i;
          if (item.economy > intervals[worst].economy) worst = i;
        });
        const pending = accLiters > 1e-9 ? '（末尾未加满累计 ' + fx(accLiters, 2) + ' L 不计）' : '';
        return '有效满箱区间 ' + intervals.length + ' 个' + pending + '，有效里程 ' + fx(totalKm, 2) +
          ' km，有效油量 ' + fx(totalLiters, 2) + ' L，综合油耗 ' + fx(totalLiters / totalKm * 100, 2) +
          ' L/100km；最低区间油耗 ' + fx(intervals[best].economy, 2) + ' L/100km（第 ' + (best + 1) +
          ' 区间），最高 ' + fx(intervals[worst].economy, 2) + ' L/100km（第 ' + (worst + 1) + ' 区间）';
      }
    });

  add('motoring-fuel-cost-ledger', 'life', '加油台账费用统计',
    '逐行输入加油记录：里程表 km（0–2000000，2–500 行且严格递增）、加油量 L（>0）、油费 元（≥0），英文逗号分隔；输出加油次数、累计油量（L）、累计油费（元）、加权均价（元/L）、里程跨度（km）与按记录跨度的每公里油费（元/km，总油费÷里程跨度，仅作台账分摊）',
    '10000,40,312\n10480,35,280\n10950,42,336\n11420,38,304', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'odo', label: '里程表' },
          { key: 'liters', label: '加油量' },
          { key: 'cost', label: '油费' }
        ], { minRows: 2, maxRows: 500 });
        let totalLiters = 0, totalCost = 0;
        rows.forEach((row, i) => {
          inRange(row.odo, 0, 2000000, '第 ' + (i + 1) + ' 行里程表');
          positive(row.liters, '第 ' + (i + 1) + ' 行加油量');
          nonNegative(row.cost, '第 ' + (i + 1) + ' 行油费');
          totalLiters += row.liters;
          totalCost += row.cost;
        });
        strictIncrease(rows.map(row => row.odo), '里程表');
        const span = rows[rows.length - 1].odo - rows[0].odo;
        return '加油 ' + rows.length + ' 次，累计油量 ' + fx(totalLiters, 2) + ' L，累计油费 ' + fx(totalCost, 2) +
          ' 元，加权均价 ' + fx(totalCost / totalLiters, 2) + ' 元/L，里程跨度 ' + fx(span, 2) +
          ' km，每公里油费 ' + fx(totalCost / span, 3) + ' 元/km';
      }
    });

  add('motoring-hybrid-trip-cost', 'life', '混动行程能耗费用',
    '输入纯电里程 km（≥0）、纯电电耗 kWh/100km（>0）、燃油里程 km（≥0）、燃油油耗 L/100km（>0）、电价 元/kWh（≥0）、油价 元/L（≥0），英文逗号分隔，两种里程之和须>0；输出总里程（km）、纯电/燃油/总能源费用（元）、每公里能源费（元/km），并与全部里程按燃油油耗行驶的基准费用比较（正数为节省，负数为多支出）',
    '80,15,120,6.5,0.6,8', {
      '计算': s => {
        const [evKm, evUse, fuelKm, fuelUse, elecPrice, fuelPrice] = parseNums(s,
          ['纯电里程', '纯电电耗', '燃油里程', '燃油油耗', '电价', '油价']);
        nonNegative(evKm, '纯电里程');
        positive(evUse, '纯电电耗');
        nonNegative(fuelKm, '燃油里程');
        positive(fuelUse, '燃油油耗');
        nonNegative(elecPrice, '电价');
        nonNegative(fuelPrice, '油价');
        const totalKm = evKm + fuelKm;
        if (!(totalKm > 0)) fail('纯电里程与燃油里程之和必须大于 0');
        const evCost = evKm * evUse / 100 * elecPrice;
        const fuelCost = fuelKm * fuelUse / 100 * fuelPrice;
        const totalCost = evCost + fuelCost;
        const baseline = totalKm * fuelUse / 100 * fuelPrice;
        const diff = baseline - totalCost;
        let compare;
        if (diff > 1e-9) compare = '混动节省 ' + fx(diff, 2) + ' 元';
        else if (diff < -1e-9) compare = '混动多支出 ' + fx(-diff, 2) + ' 元';
        else compare = '与全燃油基准持平';
        return '总里程 ' + fx(totalKm, 2) + ' km，纯电费用 ' + fx(evCost, 2) + ' 元，燃油费用 ' +
          fx(fuelCost, 2) + ' 元，能源总费用 ' + fx(totalCost, 2) + ' 元，每公里 ' + fx(totalCost / totalKm, 3) +
          ' 元/km；全燃油基准 ' + fx(baseline, 2) + ' 元，' + compare;
      }
    });

  add('motoring-economy-units', 'life', '油耗单位换算',
    '输入油耗数值（>0）与单位代码：1=L/100km，2=km/L，3=美制 MPG，4=英制 MPG，英文逗号分隔；按 1 L/100km = 100 km/L = 235.215 美制 MPG = 282.481 英制 MPG 换算，输出四种单位结果',
    '7.5,1', {
      '计算': s => {
        const [value, code] = parseNums(s, ['油耗数值', '单位代码']);
        positive(value, '油耗数值');
        integer(code, 1, 4, '单位代码');
        let l100;
        if (code === 1) l100 = value;
        else if (code === 2) l100 = 100 / value;
        else if (code === 3) l100 = 235.215 / value;
        else l100 = 282.481 / value;
        return fx(l100, 3) + ' L/100km = ' + fx(100 / l100, 3) + ' km/L = ' + fx(235.215 / l100, 3) +
          ' MPG（美制） = ' + fx(282.481 / l100, 3) + ' MPG（英制）';
      }
    });

  add('motoring-fuel-vs-ev-payback', 'life', '油电差价回收里程',
    '输入购车差价 元（≥0）、燃油车每公里能源费 元/km（>0）、电动车每公里能源费 元/km（≥0），英文逗号分隔；燃油车每公里能源费须高于电动车，否则报错；输出每公里节省（元/km）、回收里程（km）与万 km；仅比较购车差价与能源费，不含保养、保险、残值等费用',
    '30000,0.56,0.12', {
      '计算': s => {
        const [priceGap, fuelCost, evCost] = parseNums(s, ['购车差价', '燃油车每公里能源费', '电动车每公里能源费']);
        nonNegative(priceGap, '购车差价');
        positive(fuelCost, '燃油车每公里能源费');
        nonNegative(evCost, '电动车每公里能源费');
        if (!(fuelCost > evCost)) fail('燃油车每公里能源费必须高于电动车每公里能源费，否则不存在回收里程');
        const saving = fuelCost - evCost;
        const payback = priceGap / saving;
        return '每公里能源费节省 ' + fx(saving, 3) + ' 元/km，购车差价回收里程 ' + fx(payback, 2) + ' km（' +
          fx(payback / 10000, 2) + ' 万 km）';
      }
    });

  /* ---------- 三、充电日志（14–22） ---------- */

  add('motoring-charge-bill-summary', 'life', '充电账单汇总',
    '逐行输入充电记录：充电量 kWh（>0）、充电费用 元（≥0），英文逗号分隔，1–500 行；汇总充电次数、累计电量（kWh）、累计费用（元）、加权均价（元/kWh）、平均单次电量（kWh）与费用（元）、单次最高费用（元）及序号',
    '30,24\n45,40.5\n25,30\n40,28', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'energy', label: '充电量' },
          { key: 'cost', label: '充电费用' }
        ], { minRows: 1, maxRows: 500 });
        let totalEnergy = 0, totalCost = 0, maxCost = -1, maxIndex = 0;
        rows.forEach((row, i) => {
          positive(row.energy, '第 ' + (i + 1) + ' 行充电量');
          nonNegative(row.cost, '第 ' + (i + 1) + ' 行充电费用');
          totalEnergy += row.energy;
          totalCost += row.cost;
          if (row.cost > maxCost) { maxCost = row.cost; maxIndex = i; }
        });
        return '充电 ' + rows.length + ' 次，累计电量 ' + fx(totalEnergy, 2) + ' kWh，累计费用 ' + fx(totalCost, 2) +
          ' 元，加权均价 ' + fx(totalCost / totalEnergy, 3) + ' 元/kWh，平均单次 ' + fx(totalEnergy / rows.length, 2) +
          ' kWh / ' + fx(totalCost / rows.length, 2) + ' 元，单次最高费用 ' + fx(maxCost, 2) + ' 元（第 ' +
          (maxIndex + 1) + ' 次）';
      }
    });

  add('motoring-charge-loss', 'life', '充电效率与损耗',
    '输入电池容量 kWh（>0）、起始 SOC %、结束 SOC %（0–100，结束>起始）、桩端输入电量 kWh（>0且不小于电池净充入电量）、电价 元/kWh（≥0），英文逗号分隔；电池净充入=容量×SOC差÷100；输出净充入电量、损耗电量（kWh）、充电效率（%）、损耗费用（元）与电池净充入侧有效电价（元/kWh）',
    '60,20,80,46,1.2', {
      '计算': s => {
        const [capacity, start, end, grid, price] = parseNums(s, ['电池容量', '起始SOC', '结束SOC', '桩端输入电量', '电价']);
        positive(capacity, '电池容量');
        inRange(start, 0, 100, '起始 SOC');
        inRange(end, 0, 100, '结束 SOC');
        if (!(end > start)) fail('结束 SOC 必须大于起始 SOC');
        positive(grid, '桩端输入电量');
        nonNegative(price, '电价');
        const estimate = capacity * (end - start) / 100;
        if (estimate - grid > 4 * Number.EPSILON * capacity) fail('桩端输入电量不能小于电池净充入电量 ' + fx(estimate, 2) + ' kWh');
        const net = Math.min(estimate, grid);
        const loss = grid - net;
        return '电池净充入 ' + fx(net, 2) + ' kWh，桩端输入 ' + fx(grid, 2) + ' kWh，损耗 ' + fx(loss, 2) +
          ' kWh，充电效率 ' + fx(net / grid * 100, 2) + '%，损耗费用 ' + fx(loss * price, 2) +
          ' 元，电池侧有效电价 ' + fx(grid * price / net, 3) + ' 元/kWh';
      }
    });

  add('motoring-charge-constant-power', 'life', '恒功率充电时长与费用',
    '按恒功率模型输入起始 SOC %、目标 SOC %（0–100，目标>起始）、电池容量 kWh（>0）、电池侧充电功率 kW（>0）、充电效率 %（>0且≤100）、电价 元/kWh（≥0），英文逗号分隔；电池需充入=容量×SOC差÷100，桩端购电=电池需充入÷效率，时长=电池需充入÷功率，费用=桩端购电×电价；不含涓流与温度影响',
    '20,80,60,60,90,1.2', {
      '计算': s => {
        const [start, target, capacity, power, efficiency, price] = parseNums(s,
          ['起始SOC', '目标SOC', '电池容量', '充电功率', '充电效率', '电价']);
        inRange(start, 0, 100, '起始 SOC');
        inRange(target, 0, 100, '目标 SOC');
        if (!(target > start)) fail('目标 SOC 必须大于起始 SOC');
        positive(capacity, '电池容量');
        positive(power, '充电功率');
        percentUnit(efficiency, '充电效率');
        nonNegative(price, '电价');
        const battery = capacity * (target - start) / 100;
        const grid = battery / (efficiency / 100);
        const hours = battery / power;
        return '电池需充入 ' + fx(battery, 2) + ' kWh，桩端购电 ' + fx(grid, 2) + ' kWh，充电时长 ' +
          fx(hours, 2) + ' h（' + fx(hours * 60, 2) + ' min），充电费用 ' + fx(grid * price, 2) + ' 元';
      }
    });

  add('motoring-charge-power-stats', 'life', '充电功率统计',
    '逐行输入充电记录：充电量 kWh（>0）、充电时长 min（>0），英文逗号分隔，1–500 行；单次平均功率=充电量÷(时长÷60) kW；输出累计电量（kWh）、累计时长（h）、综合平均功率（总电量÷总时长，kW）、单次最高/最低平均功率（kW）及序号',
    '30,40\n45,30\n20,25\n50,60', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'energy', label: '充电量' },
          { key: 'minutes', label: '充电时长' }
        ], { minRows: 1, maxRows: 500 });
        let totalEnergy = 0, totalMinutes = 0;
        let maxPower = -Infinity, minPower = Infinity, maxIndex = 0, minIndex = 0;
        rows.forEach((row, i) => {
          positive(row.energy, '第 ' + (i + 1) + ' 行充电量');
          positive(row.minutes, '第 ' + (i + 1) + ' 行充电时长');
          const power = row.energy / (row.minutes / 60);
          totalEnergy += row.energy;
          totalMinutes += row.minutes;
          if (power > maxPower) { maxPower = power; maxIndex = i; }
          if (power < minPower) { minPower = power; minIndex = i; }
        });
        return '充电 ' + rows.length + ' 次，累计电量 ' + fx(totalEnergy, 2) + ' kWh，累计时长 ' +
          fx(totalMinutes / 60, 2) + ' h，综合平均功率 ' + fx(totalEnergy / (totalMinutes / 60), 2) +
          ' kW；单次最高 ' + fx(maxPower, 2) + ' kW（第 ' + (maxIndex + 1) + ' 次），最低 ' + fx(minPower, 2) +
          ' kW（第 ' + (minIndex + 1) + ' 次）';
      }
    });

  add('motoring-tou-charge-cost', 'life', '分时电价充电成本',
    '逐行输入“时段名,充电量 kWh,电价 元/kWh”，英文逗号分隔，1–12 行，时段名不重复，充电量>0、电价≥0；输出总电量（kWh）、总电费（元）、加权平均电价（元/kWh）、最高单价时段（同价取先出现者）以及各时段电费（元）与占比（%，总电费为 0 时不计占比）',
    '谷时,40,0.35\n平时,25,0.65\n峰时,15,1.05', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '时段名', text: true },
          { key: 'energy', label: '充电量' },
          { key: 'price', label: '电价' }
        ], { minRows: 1, maxRows: 12 });
        uniqueText(rows, 'name', '时段');
        let totalEnergy = 0, totalCost = 0, highIndex = 0;
        rows.forEach((row, i) => {
          positive(row.energy, '第 ' + (i + 1) + ' 行充电量');
          nonNegative(row.price, '第 ' + (i + 1) + ' 行电价');
          row.cost = row.energy * row.price;
          totalEnergy += row.energy;
          totalCost += row.cost;
          if (row.price > rows[highIndex].price) highIndex = i;
        });
        let head = '总电量 ' + fx(totalEnergy, 2) + ' kWh，总电费 ' + fx(totalCost, 2) + ' 元，加权平均电价 ' +
          fx(totalCost / totalEnergy, 3) + ' 元/kWh；';
        if (totalCost === 0) head += '总电费为 0，不计费用占比；';
        head += '最高单价时段：' + rows[highIndex].name + '（' + fx(rows[highIndex].price, 3) + ' 元/kWh）';
        const lines = rows.map(row => row.name + '：电费 ' + fx(row.cost, 2) + ' 元' +
          (totalCost > 0 ? '（' + fx(row.cost / totalCost * 100, 2) + '%）' : ''));
        return head + '\n' + lines.join('\n');
      }
    });

  add('motoring-charge-infer-capacity', 'life', '充电反推电池容量',
    '输入起始 SOC %、结束 SOC %（0–100，结束>起始）、桩端输入电量 kWh（>0）、充电效率 %（>0且≤100），英文逗号分隔；电池净充入=桩端电量×效率，反推满电可用容量=净充入÷(SOC差÷100)，并输出每 1% SOC 对应电量（kWh）',
    '30,80,40,90', {
      '计算': s => {
        const [start, end, grid, efficiency] = parseNums(s, ['起始SOC', '结束SOC', '桩端输入电量', '充电效率']);
        inRange(start, 0, 100, '起始 SOC');
        inRange(end, 0, 100, '结束 SOC');
        if (!(end > start)) fail('结束 SOC 必须大于起始 SOC');
        positive(grid, '桩端输入电量');
        percentUnit(efficiency, '充电效率');
        const delta = end - start;
        const net = grid * efficiency / 100;
        const capacity = net / (delta / 100);
        return '电池净充入 ' + fx(net, 2) + ' kWh，SOC 上升 ' + fx(delta, 2) + ' 个百分点，反推满电可用容量 ' +
          fx(capacity, 2) + ' kWh，每 1% SOC 对应 ' + fx(capacity / 100, 2) + ' kWh';
      }
    });

  add('motoring-battery-degradation', 'life', '电池容量衰减统计',
    '逐行输入电池健康记录：累计里程 km（0–2000000，2–200 行且严格递增）、可用容量 kWh（>0），英文逗号分隔；用最小二乘线性拟合容量随里程的变化，输出首末里程（km）与容量（kWh）、末期容量保持率（%）、拟合斜率（kWh/万 km），并在斜率为负时线性外推到初始容量 80% 的累计里程（km）；末期已不高于 80% 或斜率非负时不外推',
    '0,60\n10000,58.8\n20000,57.2\n30000,56.1', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'km', label: '累计里程' },
          { key: 'capacity', label: '可用容量' }
        ], { minRows: 2, maxRows: 200 });
        rows.forEach((row, i) => {
          inRange(row.km, 0, 2000000, '第 ' + (i + 1) + ' 行累计里程');
          positive(row.capacity, '第 ' + (i + 1) + ' 行可用容量');
        });
        strictIncrease(rows.map(row => row.km), '累计里程');
        const n = rows.length;
        let meanX = 0, meanY = 0;
        rows.forEach(row => { meanX += row.km; meanY += row.capacity; });
        meanX /= n;
        meanY /= n;
        let sxx = 0, sxy = 0;
        rows.forEach(row => {
          const dx = row.km - meanX;
          sxx += dx * dx;
          sxy += dx * (row.capacity - meanY);
        });
        if (!(sxx > 0)) fail('累计里程变化不足，无法拟合');
        const slope = sxy / sxx;
        const perWan = slope * 10000;
        const first = rows[0], last = rows[n - 1];
        const retention = last.capacity / first.capacity * 100;
        const target = first.capacity * 0.8;
        let projection;
        if (last.capacity <= target + 1e-12) {
          projection = '末期容量已不高于 80% 容量线（' + fx(target, 2) + ' kWh）';
        } else if (!(slope < 0)) {
          projection = '线性斜率不为负，不外推 80% 里程';
        } else {
          const km80 = last.km + (target - last.capacity) / slope;
          if (!Number.isFinite(km80)) fail('外推里程超出可计算范围');
          projection = '按线性趋势外推至 80% 容量（' + fx(target, 2) + ' kWh）约 ' + fx(km80, 0) + ' km';
        }
        return '记录 ' + n + ' 条，里程 ' + fx(first.km, 2) + '→' + fx(last.km, 2) + ' km，可用容量 ' +
          fx(first.capacity, 2) + '→' + fx(last.capacity, 2) + ' kWh，末期容量保持率 ' + fx(retention, 2) +
          '%；线性拟合斜率 ' + signed(perWan, 3) + ' kWh/万 km；' + projection;
      }
    });

  add('motoring-charge-cycle-economy', 'life', '充电周期电耗成本',
    '逐行输入两次充电之间的用车周期：行驶里程 km（>0）、充电量 kWh（>0）、充电费用 元（≥0），英文逗号分隔，1–500 行；输出总里程（km）、总充电量（kWh）、总费用（元）、综合电耗（kWh/100km）、百公里电费（元/100km）、每公里电费（元/km）以及电耗最低/最高周期及序号',
    '280,48,36\n320,56,44.8\n150,25,20\n400,68,54.4', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'km', label: '行驶里程' },
          { key: 'energy', label: '充电量' },
          { key: 'cost', label: '充电费用' }
        ], { minRows: 1, maxRows: 500 });
        let totalKm = 0, totalEnergy = 0, totalCost = 0;
        let low = 0, high = 0;
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行行驶里程');
          positive(row.energy, '第 ' + (i + 1) + ' 行充电量');
          nonNegative(row.cost, '第 ' + (i + 1) + ' 行充电费用');
          row.economy = row.energy / row.km * 100;
          totalKm += row.km;
          totalEnergy += row.energy;
          totalCost += row.cost;
          if (row.economy < rows[low].economy) low = i;
          if (row.economy > rows[high].economy) high = i;
        });
        return '共 ' + rows.length + ' 个充电周期，总里程 ' + fx(totalKm, 2) + ' km，总充电量 ' + fx(totalEnergy, 2) +
          ' kWh，总费用 ' + fx(totalCost, 2) + ' 元，综合电耗 ' + fx(totalEnergy / totalKm * 100, 2) +
          ' kWh/100km，百公里电费 ' + fx(totalCost / totalKm * 100, 2) + ' 元/100km，每公里电费 ' +
          fx(totalCost / totalKm, 3) + ' 元/km；电耗最低第 ' + (low + 1) + ' 周期 ' + fx(rows[low].economy, 2) +
          ' kWh/100km，最高第 ' + (high + 1) + ' 周期 ' + fx(rows[high].economy, 2) + ' kWh/100km';
      }
    });

  add('motoring-charge-range-gain', 'life', '补能续航换算',
    '输入桩端输入电量 kWh（>0）、充电效率 %（>0且≤100）、百公里电耗 kWh/100km（>0），英文逗号分隔；电池净充入=桩端电量×效率，可增加续航=净充入÷电耗×100（km），输出净充入电量（kWh）、充电损耗（kWh）与可增加续航（km）',
    '40,90,16', {
      '计算': s => {
        const [grid, efficiency, consumption] = parseNums(s, ['桩端输入电量', '充电效率', '百公里电耗']);
        positive(grid, '桩端输入电量');
        percentUnit(efficiency, '充电效率');
        positive(consumption, '百公里电耗');
        const net = grid * efficiency / 100;
        return '电池净充入 ' + fx(net, 2) + ' kWh，充电损耗 ' + fx(grid - net, 2) + ' kWh，按 ' +
          fx(consumption, 2) + ' kWh/100km 可增加续航 ' + fx(net / consumption * 100, 2) + ' km';
      }
    });

  /* ---------- 四、续航实测（23–28） ---------- */

  add('motoring-range-achievement', 'life', '续航达成率',
    '输入实测行驶里程 km（>0）、起始 SOC %、结束 SOC %（0–100，结束<起始）、标称续航 km（>0），英文逗号分隔；标称消耗续航=标称续航×SOC差÷100，达成率=实测里程÷标称消耗续航×100%，并输出 SOC 消耗（百分点）、满电折算续航（km）与实测相对标称消耗的里程差（km）',
    '320,90,25,600', {
      '计算': s => {
        const [distance, start, end, nominal] = parseNums(s, ['实测里程', '起始SOC', '结束SOC', '标称续航']);
        positive(distance, '实测里程');
        inRange(start, 0, 100, '起始 SOC');
        inRange(end, 0, 100, '结束 SOC');
        if (!(end < start)) fail('结束 SOC 必须小于起始 SOC');
        positive(nominal, '标称续航');
        const delta = start - end;
        const nominalUsed = nominal * delta / 100;
        const rate = distance / nominalUsed * 100;
        const fullRange = distance / delta * 100;
        const diff = distance - nominalUsed;
        let diffText;
        if (diff > 1e-9) diffText = '多 ' + fx(diff, 2) + ' km';
        else if (diff < -1e-9) diffText = '少 ' + fx(-diff, 2) + ' km';
        else diffText = '持平（0.00 km）';
        return 'SOC 消耗 ' + fx(delta, 2) + ' 个百分点，标称消耗续航 ' + fx(nominalUsed, 2) + ' km，实测 ' +
          fx(distance, 2) + ' km，续航达成率 ' + fx(rate, 2) + '%，满电折算续航 ' + fx(fullRange, 2) +
          ' km，实测较标称消耗' + diffText;
      }
    });

  add('motoring-range-energy-test', 'life', '续航实测电耗折算',
    '输入电池可用容量 kWh（>0）、起始 SOC %、结束 SOC %（0–100，结束<起始）、实测里程 km（>0），英文逗号分隔；消耗电量=容量×SOC差÷100，实测电耗=消耗电量÷里程×100（kWh/100km），满电折算续航=里程÷SOC差×100（km），每 kWh 可行驶里程=里程÷消耗电量（km/kWh）',
    '60,90,20,350', {
      '计算': s => {
        const [capacity, start, end, distance] = parseNums(s, ['电池可用容量', '起始SOC', '结束SOC', '实测里程']);
        positive(capacity, '电池可用容量');
        inRange(start, 0, 100, '起始 SOC');
        inRange(end, 0, 100, '结束 SOC');
        if (!(end < start)) fail('结束 SOC 必须小于起始 SOC');
        positive(distance, '实测里程');
        const delta = start - end;
        const used = capacity * delta / 100;
        return 'SOC 消耗 ' + fx(delta, 2) + ' 个百分点，消耗电量 ' + fx(used, 2) + ' kWh，实测电耗 ' +
          fx(used / distance * 100, 2) + ' kWh/100km，满电折算续航 ' + fx(distance / delta * 100, 2) +
          ' km，每 kWh 行驶 ' + fx(distance / used, 2) + ' km';
      }
    });

  add('motoring-range-display-bias', 'life', '表显续航偏差',
    '输入表显续航减少量 km（>0）、实际行驶里程 km（>0），英文逗号分隔；实际/表显比值=实际÷表显减少，偏差率=(实际−表显减少)÷表显减少×100%（正值为实际多于表显），并输出表显每减少 100 km 对应的实际里程（km）',
    '120,105', {
      '计算': s => {
        const [displayDrop, actual] = parseNums(s, ['表显续航减少量', '实际行驶里程']);
        positive(displayDrop, '表显续航减少量');
        positive(actual, '实际行驶里程');
        const ratio = actual / displayDrop;
        const bias = (actual - displayDrop) / displayDrop * 100;
        return '实际/表显比值 ' + fx(ratio, 3) + '，偏差 ' + signed(bias, 2) +
          '%（正值为实际多于表显，负值为实际少于表显），表显每减少 100 km 实际行驶 ' + fx(ratio * 100, 2) + ' km';
      }
    });

  add('motoring-range-multi-condition', 'life', '多工况续航对比',
    '逐行输入“工况名,实测里程 km,标称续航 km”，英文逗号分隔，1–30 行，工况名不重复，里程均>0；各工况达成率=实测÷标称×100%，并输出算术平均达成率（%）、按标称续航加权的平均达成率（%）、最高与最低达成率工况及其实测/标称里程',
    '市区,410,500\n高速,300,500\n冬季,330,480', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '工况名', text: true },
          { key: 'actual', label: '实测里程' },
          { key: 'nominal', label: '标称续航' }
        ], { minRows: 1, maxRows: 30 });
        uniqueText(rows, 'name', '工况');
        let sumRate = 0, sumActual = 0, sumNominal = 0, high = 0, low = 0;
        rows.forEach((row, i) => {
          positive(row.actual, '第 ' + (i + 1) + ' 行实测里程');
          positive(row.nominal, '第 ' + (i + 1) + ' 行标称续航');
          row.rate = row.actual / row.nominal * 100;
          sumRate += row.rate;
          sumActual += row.actual;
          sumNominal += row.nominal;
          if (row.rate > rows[high].rate) high = i;
          if (row.rate < rows[low].rate) low = i;
        });
        const hi = rows[high], lo = rows[low];
        return '共 ' + rows.length + ' 种工况，算术平均达成率 ' + fx(sumRate / rows.length, 2) + '%，加权平均达成率 ' +
          fx(sumActual / sumNominal * 100, 2) + '%；最高：' + hi.name + ' ' + fx(hi.rate, 2) + '%（实测 ' +
          fx(hi.actual, 2) + ' / 标称 ' + fx(hi.nominal, 2) + ' km），最低：' + lo.name + ' ' + fx(lo.rate, 2) +
          '%（实测 ' + fx(lo.actual, 2) + ' / 标称 ' + fx(lo.nominal, 2) + ' km）';
      }
    });

  add('motoring-range-display-full', 'life', '表显续航满电折算',
    '输入当前表显剩余续航 km（>0）、当前 SOC %（0–100，不含 0）、电池可用容量 kWh（>0），英文逗号分隔；按表显续航与 SOC 成正比折算满电表显续航=当前表显÷SOC×100（km）、每 kWh 对应表显续航（km/kWh）与每 1% SOC 对应表显续航（km）',
    '210,35,50', {
      '计算': s => {
        const [display, soc, capacity] = parseNums(s, ['当前表显续航', '当前SOC', '电池可用容量']);
        positive(display, '当前表显续航');
        inRange(soc, 0, 100, '当前 SOC');
        if (!(soc > 0)) fail('当前 SOC 必须大于 0');
        positive(capacity, '电池可用容量');
        const full = display / (soc / 100);
        return '满电折算表显续航 ' + fx(full, 2) + ' km，每 kWh 对应表显续航 ' + fx(display / capacity, 2) +
          ' km/kWh，每 1% SOC 对应 ' + fx(full / 100, 2) + ' km';
      }
    });

  add('motoring-range-margin', 'life', '电量续航余量核算',
    '输入当前 SOC %（0–100）、电池可用容量 kWh（>0）、百公里电耗 kWh/100km（>0）、目标里程 km（>0），英文逗号分隔；当前可用电量=容量×SOC÷100，预计续航=可用电量÷电耗×100，目标需电量=目标里程×电耗÷100，并输出相对目标的续航余量或缺口（km）与目标所需 SOC（%，可超过 100%）',
    '65,60,15,240', {
      '计算': s => {
        const [soc, capacity, consumption, target] = parseNums(s, ['当前SOC', '电池可用容量', '百公里电耗', '目标里程']);
        inRange(soc, 0, 100, '当前 SOC');
        positive(capacity, '电池可用容量');
        positive(consumption, '百公里电耗');
        positive(target, '目标里程');
        const available = capacity * soc / 100;
        const range = available / consumption * 100;
        const needEnergy = target * consumption / 100;
        const needSoc = needEnergy / capacity * 100;
        const margin = range - target;
        const marginText = margin >= 0 ? '余量 ' + fx(margin, 2) + ' km' : '缺口 ' + fx(-margin, 2) + ' km';
        return '当前可用电量 ' + fx(available, 2) + ' kWh，预计续航 ' + fx(range, 2) + ' km，较目标里程 ' +
          fx(target, 2) + ' km ' + marginText + '；目标需电量 ' + fx(needEnergy, 2) + ' kWh（对应 SOC ' +
          fx(needSoc, 2) + '%）';
      }
    });

  /* ---------- 五、车队统计、保养与油箱核对（29–40） ---------- */

  add('motoring-fleet-trip-summary', 'life', '车队行程汇总',
    '逐行输入“车辆,里程 km,时长 min,耗油 L”，英文逗号分隔，1–60 行，车辆名不重复，里程>0、时长>0、耗油≥0；按车辆输出里程（km）、时长（h）、均速（km/h）、油耗（L/100km），并给出车队总里程、总时长、综合油耗（L/100km）与综合均速（km/h）',
    '甲车,320,380,24\n乙车,480,520,33.6\n丙车,260,300,22.1', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'km', label: '里程' },
          { key: 'minutes', label: '时长' },
          { key: 'fuel', label: '耗油' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let totalKm = 0, totalMinutes = 0, totalFuel = 0;
        const lines = ['车辆\t里程 km\t时长 h\t均速 km/h\t油耗 L/100km'];
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          positive(row.minutes, '第 ' + (i + 1) + ' 行时长');
          nonNegative(row.fuel, '第 ' + (i + 1) + ' 行耗油');
          totalKm += row.km;
          totalMinutes += row.minutes;
          totalFuel += row.fuel;
          lines.push(row.name + '\t' + fx(row.km, 2) + '\t' + fx(row.minutes / 60, 2) + '\t' +
            fx(row.km / (row.minutes / 60), 2) + '\t' + fx(row.fuel / row.km * 100, 2));
        });
        lines.push('车队合计\t' + fx(totalKm, 2) + '\t' + fx(totalMinutes / 60, 2) + '\t' +
          fx(totalKm / (totalMinutes / 60), 2) + '\t' + fx(totalFuel / totalKm * 100, 2) + '（总耗油 ' +
          fx(totalFuel, 2) + ' L）');
        return lines.join('\n');
      }
    });

  add('motoring-fleet-cost-summary', 'life', '车队费用汇总',
    '逐行输入“车辆,里程 km,能源费 元,其他费用 元”，英文逗号分隔，1–60 行，车辆名不重复，里程>0、各项费用均≥0；按车辆输出总费用（元）与每公里费用（元/km），并给出车队总费用、总里程、综合每公里费用（元/km）、费用最高车辆及占比（%）',
    '甲车,320,192,80\n乙车,480,264,60\n丙车,260,169,100', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'km', label: '里程' },
          { key: 'energy', label: '能源费' },
          { key: 'other', label: '其他费用' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let totalKm = 0, totalCost = 0, highIndex = 0;
        const lines = ['车辆\t里程 km\t费用 元\t每公里 元/km'];
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          nonNegative(row.energy, '第 ' + (i + 1) + ' 行能源费');
          nonNegative(row.other, '第 ' + (i + 1) + ' 行其他费用');
          row.cost = row.energy + row.other;
          totalKm += row.km;
          totalCost += row.cost;
          if (row.cost > rows[highIndex].cost) highIndex = i;
          lines.push(row.name + '\t' + fx(row.km, 2) + '\t' + fx(row.cost, 2) + '\t' + fx(row.cost / row.km, 3));
        });
        const hi = rows[highIndex];
        const share = totalCost > 0 ? hi.cost / totalCost * 100 : 0;
        lines.push('车队合计\t' + fx(totalKm, 2) + '\t' + fx(totalCost, 2) + '\t' + fx(totalCost / totalKm, 3) +
          '；费用最高：' + hi.name + ' ' + fx(hi.cost, 2) + ' 元（占 ' + fx(share, 2) + '%）');
        return lines.join('\n');
      }
    });

  add('motoring-fleet-utilization', 'life', '车队出车利用率',
    '输入车辆数 辆（1–10000 的整数）、统计天数 天（1–3660 的整数）、总出车车日 车日（0–车辆数×天数的整数），英文逗号分隔；出车利用率=总出车车日÷(车辆数×天数)×100%，并输出车日容量、日均出车车辆数（辆）、平均每车出车天数（天）与未出车车日',
    '20,30,480', {
      '计算': s => {
        const [vehicles, days, activeDays] = parseNums(s, ['车辆数', '统计天数', '总出车车日']);
        integer(vehicles, 1, 10000, '车辆数');
        integer(days, 1, 3660, '统计天数');
        const capacity = vehicles * days;
        integer(activeDays, 0, capacity, '总出车车日');
        return '车日容量 ' + capacity + ' 车日，总出车 ' + activeDays + ' 车日，出车利用率 ' +
          fx(activeDays / capacity * 100, 2) + '%，日均出车 ' + fx(activeDays / days, 2) + ' 辆，平均每车出车 ' +
          fx(activeDays / vehicles, 2) + ' 天，未出车 ' + (capacity - activeDays) + ' 车日';
      }
    });

  add('motoring-fleet-completion', 'life', '车队里程完成率',
    '逐行输入“车辆,计划里程 km,实际里程 km”，英文逗号分隔，1–60 行，车辆名不重复，计划里程>0、实际里程≥0；按车辆计算完成率=实际÷计划×100%，并给出车队计划/实际总里程（km）、综合完成率（%）、超额/未完成/持平车辆数',
    '甲车,300,320\n乙车,450,410\n丙车,250,250', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'plan', label: '计划里程' },
          { key: 'actual', label: '实际里程' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let totalPlan = 0, totalActual = 0, over = 0, under = 0, equal = 0;
        const lines = ['车辆\t计划 km\t实际 km\t完成率'];
        rows.forEach((row, i) => {
          positive(row.plan, '第 ' + (i + 1) + ' 行计划里程');
          nonNegative(row.actual, '第 ' + (i + 1) + ' 行实际里程');
          totalPlan += row.plan;
          totalActual += row.actual;
          const diff = row.actual - row.plan;
          if (diff > 1e-9) over += 1;
          else if (diff < -1e-9) under += 1;
          else equal += 1;
          lines.push(row.name + '\t' + fx(row.plan, 2) + '\t' + fx(row.actual, 2) + '\t' +
            fx(row.actual / row.plan * 100, 2) + '%');
        });
        lines.push('车队合计\t' + fx(totalPlan, 2) + '\t' + fx(totalActual, 2) + '\t' +
          fx(totalActual / totalPlan * 100, 2) + '%；超额 ' + over + ' 辆、未完成 ' + under + ' 辆、持平 ' + equal + ' 辆');
        return lines.join('\n');
      }
    });

  add('motoring-fleet-daily-ops', 'life', '车队逐日运输统计',
    '逐行输入“日期标签,出车车辆数 辆,行驶里程 km,完成行程 次”，英文逗号分隔，1–366 行，日期标签不重复；出车车辆数为 0–10000 的整数，里程为 0–500000 km，行程数为 0–10000 的整数；出车为 0 时里程与行程数也须为 0，全表里程合计与行程合计均须>0；输出统计天数、总里程（km）、总出车车日、总行程数、日均里程（km/天）、车日均里程（km/车日）、行程平均里程（km/次）与里程最高日期',
    '周一,12,3600,24\n周二,15,4650,30\n周三,10,2800,20', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'date', label: '日期标签', text: true },
          { key: 'vehicles', label: '出车车辆数' },
          { key: 'km', label: '行驶里程' },
          { key: 'trips', label: '完成行程数' }
        ], { minRows: 1, maxRows: 366 });
        uniqueText(rows, 'date', '日期标签');
        let totalKm = 0, totalVehicleDays = 0, totalTrips = 0, highIndex = 0;
        rows.forEach((row, i) => {
          integer(row.vehicles, 0, 10000, '第 ' + (i + 1) + ' 行出车车辆数');
          inRange(row.km, 0, 500000, '第 ' + (i + 1) + ' 行行驶里程');
          integer(row.trips, 0, 10000, '第 ' + (i + 1) + ' 行完成行程数');
          if (row.vehicles === 0 && (row.km !== 0 || row.trips !== 0)) {
            fail('第 ' + (i + 1) + ' 行出车车辆数为 0 时，行驶里程与完成行程数也必须为 0');
          }
          totalKm += row.km;
          totalVehicleDays += row.vehicles;
          totalTrips += row.trips;
          if (row.km > rows[highIndex].km) highIndex = i;
        });
        if (!(totalKm > 0)) fail('合计行驶里程必须大于 0');
        if (!(totalTrips > 0)) fail('合计完成行程数必须大于 0');
        if (!(totalVehicleDays > 0)) fail('合计出车车日必须大于 0');
        const hi = rows[highIndex];
        return '共 ' + rows.length + ' 天，总里程 ' + fx(totalKm, 2) + ' km，总出车 ' + totalVehicleDays +
          ' 车日，总行程 ' + totalTrips + ' 次，日均里程 ' + fx(totalKm / rows.length, 2) + ' km/天，车日均里程 ' +
          fx(totalKm / totalVehicleDays, 2) + ' km/车日，行程平均里程 ' + fx(totalKm / totalTrips, 2) +
          ' km/次；里程最高：' + hi.date + ' ' + fx(hi.km, 2) + ' km';
      }
    });

  add('motoring-fleet-tco', 'life', '车辆周期成本',
    '输入购车价 元（>0）、使用期末残值 元（0≤残值≤购车价）、使用年限 年（>0且≤30）、年保险 元（≥0）、年维护 元（≥0）、年能源费 元（≥0）、年行驶里程 km（>0），英文逗号分隔；总成本=购车价−残值+年限×(年保险+年维护+年能源费)，总里程=年限×年行驶里程，输出周期总成本（元）、总里程（km）、每公里综合成本（元/km）、固定成本（折旧+保险+维护，元/km）与能源成本（元/km）',
    '150000,60000,5,4500,3000,6000,15000', {
      '计算': s => {
        const [price, residual, years, insurance, maintenance, energy, annualKm] = parseNums(s,
          ['购车价', '残值', '使用年限', '年保险', '年维护', '年能源费', '年行驶里程']);
        positive(price, '购车价');
        nonNegative(residual, '残值');
        if (residual > price) fail('残值不能大于购车价');
        positive(years, '使用年限');
        if (years > 30) fail('使用年限不能超过 30 年');
        nonNegative(insurance, '年保险');
        nonNegative(maintenance, '年维护');
        nonNegative(energy, '年能源费');
        positive(annualKm, '年行驶里程');
        const depreciation = price - residual;
        const totalCost = depreciation + years * (insurance + maintenance + energy);
        const totalKm = years * annualKm;
        const fixedCost = depreciation + years * (insurance + maintenance);
        const energyCost = years * energy;
        return '周期总成本 ' + fx(totalCost, 2) + ' 元，总里程 ' + fx(totalKm, 2) + ' km，每公里综合成本 ' +
          fx(totalCost / totalKm, 3) + ' 元/km；其中固定成本 ' + fx(fixedCost / totalKm, 3) + ' 元/km，能源成本 ' +
          fx(energyCost / totalKm, 3) + ' 元/km';
      }
    });

  add('motoring-empty-run-rate', 'life', '空驶率核算',
    '输入总行驶里程 km（>0）与载运里程 km（>0且≤总行驶里程），英文逗号分隔；空驶里程=总行驶里程−载运里程，空驶率=空驶里程÷总行驶里程×100%，载运率=载运里程÷总行驶里程×100%，并输出每 1 km 载运里程对应的总行驶里程（km）',
    '1200,860', {
      '计算': s => {
        const [total, loaded] = parseNums(s, ['总行驶里程', '载运里程']);
        positive(total, '总行驶里程');
        positive(loaded, '载运里程');
        if (loaded > total) fail('载运里程不能大于总行驶里程');
        const empty = total - loaded;
        return '空驶里程 ' + fx(empty, 2) + ' km，空驶率 ' + fx(empty / total * 100, 2) + '%，载运率 ' +
          fx(loaded / total * 100, 2) + '%，每 1 km 载运里程对应总行驶 ' + fx(total / loaded, 3) + ' km';
      }
    });

  add('motoring-fleet-economy-rank', 'life', '车队油耗排名',
    '逐行输入“车辆,里程 km,耗油 L”，英文逗号分隔，1–60 行，车辆名不重复，里程>0、耗油≥0；按油耗 L/100km 从低到高排名（同油耗保持输入顺序），并给出车队加权综合油耗（L/100km）、最低/最高油耗车辆以及高于车队综合油耗的车辆数',
    '甲车,320,24\n乙车,480,33.6\n丙车,260,22.1\n丁车,400,36', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'km', label: '里程' },
          { key: 'fuel', label: '耗油' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let totalKm = 0, totalFuel = 0;
        rows.forEach((row, i) => {
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          nonNegative(row.fuel, '第 ' + (i + 1) + ' 行耗油');
          row.economy = row.fuel / row.km * 100;
          row.index = i;
          totalKm += row.km;
          totalFuel += row.fuel;
        });
        const fleet = totalFuel / totalKm * 100;
        const order = rows.slice().sort((a, b) => a.economy - b.economy || a.index - b.index);
        let above = 0;
        rows.forEach(row => { if (row.economy > fleet + 1e-9) above += 1; });
        const lines = ['排名\t车辆\t里程 km\t油耗 L/100km'];
        order.forEach((row, i) => {
          lines.push((i + 1) + '\t' + row.name + '\t' + fx(row.km, 2) + '\t' + fx(row.economy, 2));
        });
        lines.push('车队综合油耗 ' + fx(fleet, 2) + ' L/100km；最低 ' + order[0].name + ' ' +
          fx(order[0].economy, 2) + ' L/100km，最高 ' + order[order.length - 1].name + ' ' +
          fx(order[order.length - 1].economy, 2) + ' L/100km，高于综合油耗 ' + above + ' 辆');
        return lines.join('\n');
      }
    });

  add('motoring-fleet-freight-turnover', 'life', '车队货运周转量',
    '逐行输入“车辆,载货量 t,里程 km”，英文逗号分隔，1–60 行，车辆名不重复，载货量>0、里程>0；单车周转量=载货量×里程（t·km），并给出各车周转量（t·km）与占比（%）、车队总周转量（t·km）、平均每车周转量（t·km）与最高车辆',
    '货车A,12,320\n货车B,8,450\n货车C,15,260', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'load', label: '载货量' },
          { key: 'km', label: '里程' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let total = 0, highIndex = 0;
        rows.forEach((row, i) => {
          positive(row.load, '第 ' + (i + 1) + ' 行载货量');
          positive(row.km, '第 ' + (i + 1) + ' 行里程');
          row.turnover = row.load * row.km;
          total += row.turnover;
        });
        rows.forEach((row, i) => { if (row.turnover > rows[highIndex].turnover) highIndex = i; });
        const lines = rows.map(row => row.name + '\t' + fx(row.turnover, 2) + ' t·km（' +
          fx(row.turnover / total * 100, 2) + '%）');
        const hi = rows[highIndex];
        lines.push('总周转量 ' + fx(total, 2) + ' t·km，平均每车 ' + fx(total / rows.length, 2) +
          ' t·km；最高：' + hi.name + ' ' + fx(hi.turnover, 2) + ' t·km');
        return lines.join('\n');
      }
    });

  add('motoring-fleet-charge-summary', 'life', '车队充电汇总',
    '逐行输入“车辆,充电量 kWh,充电费用 元,充电时长 min”，英文逗号分隔，1–60 行，车辆名不重复，充电量>0、费用≥0、时长>0；按车辆输出平均充电功率（kW）与单位电量费用（元/kWh），并给出车队总电量（kWh）、总费用（元）、总时长（h）、综合单位费用（元/kWh）与综合平均功率（kW）',
    '一号车,180,144,150\n二号车,240,216,180\n三号车,150,135,125', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'name', label: '车辆', text: true },
          { key: 'energy', label: '充电量' },
          { key: 'cost', label: '充电费用' },
          { key: 'minutes', label: '充电时长' }
        ], { minRows: 1, maxRows: 60 });
        uniqueText(rows, 'name', '车辆');
        let totalEnergy = 0, totalCost = 0, totalMinutes = 0;
        const lines = ['车辆\t电量 kWh\t费用 元\t时长 h\t平均功率 kW\t单价 元/kWh'];
        rows.forEach((row, i) => {
          positive(row.energy, '第 ' + (i + 1) + ' 行充电量');
          nonNegative(row.cost, '第 ' + (i + 1) + ' 行充电费用');
          positive(row.minutes, '第 ' + (i + 1) + ' 行充电时长');
          totalEnergy += row.energy;
          totalCost += row.cost;
          totalMinutes += row.minutes;
          lines.push(row.name + '\t' + fx(row.energy, 2) + '\t' + fx(row.cost, 2) + '\t' +
            fx(row.minutes / 60, 2) + '\t' + fx(row.energy / (row.minutes / 60), 2) + '\t' +
            fx(row.cost / row.energy, 3));
        });
        const totalHours = totalMinutes / 60;
        lines.push('车队合计\t' + fx(totalEnergy, 2) + '\t' + fx(totalCost, 2) + '\t' + fx(totalHours, 2) + '\t' +
          fx(totalEnergy / totalHours, 2) + '\t' + fx(totalCost / totalEnergy, 3));
        return lines.join('\n');
      }
    });

  add('motoring-maintenance-ledger', 'life', '保养费用台账统计',
    '逐行输入保养记录：里程表 km（0–2000000，2–200 行且严格递增）、本次保养费用 元（≥0），英文逗号分隔；输出保养次数、里程跨度（km）、累计保养费用（元）、平均单次费用（元）、按里程跨度折算的每万公里保养费（元/万 km）与单次最高费用（元）及序号',
    '15000,680\n23000,920\n31500,750\n40000,1350', {
      '计算': s => {
        const rows = parseRows(s, [
          { key: 'odo', label: '里程表' },
          { key: 'cost', label: '保养费用' }
        ], { minRows: 2, maxRows: 200 });
        let totalCost = 0, maxCost = -1, maxIndex = 0;
        rows.forEach((row, i) => {
          inRange(row.odo, 0, 2000000, '第 ' + (i + 1) + ' 行里程表');
          nonNegative(row.cost, '第 ' + (i + 1) + ' 行保养费用');
          totalCost += row.cost;
          if (row.cost > maxCost) { maxCost = row.cost; maxIndex = i; }
        });
        strictIncrease(rows.map(row => row.odo), '里程表');
        const span = rows[rows.length - 1].odo - rows[0].odo;
        return '保养 ' + rows.length + ' 次，里程跨度 ' + fx(span, 2) + ' km，累计保养费用 ' + fx(totalCost, 2) +
          ' 元，平均单次 ' + fx(totalCost / rows.length, 2) + ' 元，每万公里保养费 ' +
          fx(totalCost / (span / 10000), 2) + ' 元/万 km，单次最高 ' + fx(maxCost, 2) + ' 元（第 ' +
          (maxIndex + 1) + ' 次）';
      }
    });

  add('motoring-tank-gauge-check', 'life', '加油量与油表核对',
    '输入油箱容积 L（20–200）、加油前表显油量 %（0–99）、本次加油量 L（>0），英文逗号分隔；按线性油表计算理论加满需加量=容积×(1−加油前油量÷100)、加油后理论油量=加油前油量+本次加油量÷容积×100%，后者须≤100%；输出理论加满需加量（L）、加油后理论油量（%）及本次加油量与理论加满需加量之差（L，正值为多加、负值为少加）',
    '50,25,30', {
      '计算': s => {
        const [capacity, before, added] = parseNums(s, ['油箱容积', '加油前油量', '本次加油量']);
        inRange(capacity, 20, 200, '油箱容积');
        inRange(before, 0, 99, '加油前油量');
        positive(added, '本次加油量');
        let after = before + added / capacity * 100;
        if (after > 100 && after <= 100 + 1e-9) after = 100;
        if (after > 100) fail('加油后理论油量超过 100%，请检查油箱容积、加油前油量或本次加油量');
        const need = capacity * (1 - before / 100);
        return '理论加满需加量 ' + fx(need, 2) + ' L，按本次加油量推算加油后油量 ' + fx(after, 2) +
          '%（线性油表估算），本次加油量与理论加满需加量之差 ' + signed(added - need, 2) +
          ' L（正值为多加，负值为少加）';
      }
    });

  /* ---------- Node 自测：示例输出、边界与非法输入 ---------- */

  function selfTest() {
    let passed = 0, failed = 0;
    const check = (ok, message) => {
      if (ok) passed += 1;
      else { failed += 1; console.error('失败：' + message); }
    };
    const ids = Object.keys(local);
    check(ids.length === 40, '工具数应为 40，实际 ' + ids.length);

    const seenNames = new Set();
    ids.forEach(id => {
      const tool = local[id];
      check(/^motoring-[a-z0-9-]+$/.test(id), id + ' 的 id 应以 motoring- 开头');
      check(tool.cat === 'life', id + ' 的 cat 应为 life');
      check(typeof tool.name === 'string' && tool.name.trim() !== '', id + ' 缺少名称');
      check(!seenNames.has(tool.name), '名称重复：' + tool.name);
      seenNames.add(tool.name);
      check(typeof tool.desc === 'string' && /km|kWh|元|L|%|min|天|车日/.test(tool.desc), id + ' 的说明缺少单位');
      check(typeof tool.sample === 'string' && tool.sample.trim() !== '', id + ' 缺少示例');
      check(tool.actions && Object.keys(tool.actions).length === 1 && typeof tool.actions['计算'] === 'function',
        id + ' 应有且仅有「计算」动作');
    });

    const run = (id, input) => {
      if (!local[id]) fail('未注册工具：' + id);
      return local[id].actions['计算'](input);
    };

    const expect = (id, input, expected) => {
      try {
        const out = run(id, input);
        check(typeof out === 'string' && out.trim() !== '' && !/NaN|Infinity|undefined/.test(out),
          id + ' 输出含无效内容：' + out);
        check(out === expected, id + '(' + JSON.stringify(input) + ') 结果不符，实际：' + JSON.stringify(out) +
          '，期望：' + JSON.stringify(expected));
      } catch (err) {
        check(false, id + '(' + JSON.stringify(input) + ') 意外异常：' + err.message);
      }
    };

    const throws = (id, input, pattern) => {
      try {
        const out = run(id, input);
        check(false, id + '(' + JSON.stringify(input) + ') 应报错但返回：' + out);
      } catch (err) {
        check(err instanceof Error && /[\u4e00-\u9fff]/.test(err.message) && pattern.test(err.message),
          id + '(' + JSON.stringify(input) + ') 错误信息不符：' + err.message);
      }
    };

    /* 全部 40 项示例 */
    expect('motoring-trip-log-summary', '32.5,48,2.6\n18,35,1.7\n56.2,62,4.1',
      '行程 3 条，总里程 106.70 km，总时长 2.42 h，加权均速 44.15 km/h，总耗油 8.40 L，综合油耗 7.87 L/100km');
    expect('motoring-odometer-intervals', '10000\n10240\n10610\n11300\n11950',
      '区间 4 段，总增里程 1950.00 km，平均每段 487.50 km，最长 690.00 km（第 3 段），最短 240.00 km（第 1 段）');
    expect('motoring-speed-bias', '10,15\n40,30\n20,60',
      '加权均速 40.00 km/h，分段均速算术平均 46.67 km/h，算术平均偏差 +6.67 km/h（相对加权均速 +16.67%）；最快第 2 段 80.00 km/h，最慢第 3 段 20.00 km/h');
    expect('motoring-trip-cost-mix', '120,72,35\n45,28,8\n300,180,110',
      '行程 3 条，总里程 465.00 km，总费用 433.00 元，能源费占比 64.67%，每公里总费用 0.931 元/km，每公里能源费 0.602 元/km');
    expect('motoring-trip-time-split', '36,42,18',
      '总耗时 60.00 min，行驶占比 70.00%，等待占比 30.00%；全程均速 36.00 km/h，行驶均速 51.43 km/h');
    expect('motoring-duration-deviation', '40,45\n60,58\n30,36\n25,25',
      '共 4 条，计划总时长 155.00 min，实际总时长 164.00 min，总体偏差 +5.81%（正值为超时）；超时 2 条、提前 1 条、持平 1 条，平均每程偏差 +2.25 min，最大超时 6.00 min（第 3 条）');
    expect('motoring-odo-gps-bias', '105,100\n52,50\n210,205\n88,90',
      '里程表合计 455.00 km，GPS 合计 445.00 km，总量偏差 +2.25%（正值为里程表偏高）；各行程平均绝对偏差 3.42%，最大绝对偏差 +5.00%（第 1 条）');
    expect('motoring-fuel-baseline', '通勤,8.2,7.8\n周末,9.1,8.5\n长途,6.4,7',
      '行程 3 条，实测平均油耗 7.90 L/100km，基准平均 7.77 L/100km，平均偏差 +0.13 个百分点，平均相对偏差 +1.21%；高于基准 2 条、低于基准 1 条、持平 0 条，最大偏高 +0.60 个百分点（周末）');
    expect('motoring-full-tank-economy', '10000,40,1\n10420,10,0\n10600,45,1\n11050,36,1\n11300,20,0',
      '有效满箱区间 2 个（末尾未加满累计 20.00 L 不计），有效里程 1050.00 km，有效油量 91.00 L，综合油耗 8.67 L/100km；最低区间油耗 8.00 L/100km（第 2 区间），最高 9.17 L/100km（第 1 区间）');
    expect('motoring-fuel-cost-ledger', '10000,40,312\n10480,35,280\n10950,42,336\n11420,38,304',
      '加油 4 次，累计油量 155.00 L，累计油费 1232.00 元，加权均价 7.95 元/L，里程跨度 1420.00 km，每公里油费 0.868 元/km');
    expect('motoring-hybrid-trip-cost', '80,15,120,6.5,0.6,8',
      '总里程 200.00 km，纯电费用 7.20 元，燃油费用 62.40 元，能源总费用 69.60 元，每公里 0.348 元/km；全燃油基准 104.00 元，混动节省 34.40 元');
    expect('motoring-economy-units', '7.5,1',
      '7.500 L/100km = 13.333 km/L = 31.362 MPG（美制） = 37.664 MPG（英制）');
    expect('motoring-fuel-vs-ev-payback', '30000,0.56,0.12',
      '每公里能源费节省 0.440 元/km，购车差价回收里程 68181.82 km（6.82 万 km）');
    expect('motoring-charge-bill-summary', '30,24\n45,40.5\n25,30\n40,28',
      '充电 4 次，累计电量 140.00 kWh，累计费用 122.50 元，加权均价 0.875 元/kWh，平均单次 35.00 kWh / 30.63 元，单次最高费用 40.50 元（第 2 次）');
    expect('motoring-charge-loss', '60,20,80,46,1.2',
      '电池净充入 36.00 kWh，桩端输入 46.00 kWh，损耗 10.00 kWh，充电效率 78.26%，损耗费用 12.00 元，电池侧有效电价 1.533 元/kWh');
    expect('motoring-charge-constant-power', '20,80,60,60,90,1.2',
      '电池需充入 36.00 kWh，桩端购电 40.00 kWh，充电时长 0.60 h（36.00 min），充电费用 48.00 元');
    expect('motoring-charge-power-stats', '30,40\n45,30\n20,25\n50,60',
      '充电 4 次，累计电量 145.00 kWh，累计时长 2.58 h，综合平均功率 56.13 kW；单次最高 90.00 kW（第 2 次），最低 45.00 kW（第 1 次）');
    expect('motoring-tou-charge-cost', '谷时,40,0.35\n平时,25,0.65\n峰时,15,1.05',
      '总电量 80.00 kWh，总电费 46.00 元，加权平均电价 0.575 元/kWh；最高单价时段：峰时（1.050 元/kWh）\n谷时：电费 14.00 元（30.43%）\n平时：电费 16.25 元（35.33%）\n峰时：电费 15.75 元（34.24%）');
    expect('motoring-charge-infer-capacity', '30,80,40,90',
      '电池净充入 36.00 kWh，SOC 上升 50.00 个百分点，反推满电可用容量 72.00 kWh，每 1% SOC 对应 0.72 kWh');
    expect('motoring-battery-degradation', '0,60\n10000,58.8\n20000,57.2\n30000,56.1',
      '记录 4 条，里程 0.00→30000.00 km，可用容量 60.00→56.10 kWh，末期容量保持率 93.50%；线性拟合斜率 -1.330 kWh/万 km；按线性趋势外推至 80% 容量（48.00 kWh）约 90902 km');
    expect('motoring-charge-cycle-economy', '280,48,36\n320,56,44.8\n150,25,20\n400,68,54.4',
      '共 4 个充电周期，总里程 1150.00 km，总充电量 197.00 kWh，总费用 155.20 元，综合电耗 17.13 kWh/100km，百公里电费 13.50 元/100km，每公里电费 0.135 元/km；电耗最低第 3 周期 16.67 kWh/100km，最高第 2 周期 17.50 kWh/100km');
    expect('motoring-charge-range-gain', '40,90,16',
      '电池净充入 36.00 kWh，充电损耗 4.00 kWh，按 16.00 kWh/100km 可增加续航 225.00 km');
    expect('motoring-range-achievement', '320,90,25,600',
      'SOC 消耗 65.00 个百分点，标称消耗续航 390.00 km，实测 320.00 km，续航达成率 82.05%，满电折算续航 492.31 km，实测较标称消耗少 70.00 km');
    expect('motoring-range-energy-test', '60,90,20,350',
      'SOC 消耗 70.00 个百分点，消耗电量 42.00 kWh，实测电耗 12.00 kWh/100km，满电折算续航 500.00 km，每 kWh 行驶 8.33 km');
    expect('motoring-range-display-bias', '120,105',
      '实际/表显比值 0.875，偏差 -12.50%（正值为实际多于表显，负值为实际少于表显），表显每减少 100 km 实际行驶 87.50 km');
    expect('motoring-range-multi-condition', '市区,410,500\n高速,300,500\n冬季,330,480',
      '共 3 种工况，算术平均达成率 70.25%，加权平均达成率 70.27%；最高：市区 82.00%（实测 410.00 / 标称 500.00 km），最低：高速 60.00%（实测 300.00 / 标称 500.00 km）');
    expect('motoring-range-display-full', '210,35,50',
      '满电折算表显续航 600.00 km，每 kWh 对应表显续航 4.20 km/kWh，每 1% SOC 对应 6.00 km');
    expect('motoring-range-margin', '65,60,15,240',
      '当前可用电量 39.00 kWh，预计续航 260.00 km，较目标里程 240.00 km 余量 20.00 km；目标需电量 36.00 kWh（对应 SOC 60.00%）');
    expect('motoring-fleet-trip-summary', '甲车,320,380,24\n乙车,480,520,33.6\n丙车,260,300,22.1',
      '车辆\t里程 km\t时长 h\t均速 km/h\t油耗 L/100km\n甲车\t320.00\t6.33\t50.53\t7.50\n乙车\t480.00\t8.67\t55.38\t7.00\n丙车\t260.00\t5.00\t52.00\t8.50\n车队合计\t1060.00\t20.00\t53.00\t7.52（总耗油 79.70 L）');
    expect('motoring-fleet-cost-summary', '甲车,320,192,80\n乙车,480,264,60\n丙车,260,169,100',
      '车辆\t里程 km\t费用 元\t每公里 元/km\n甲车\t320.00\t272.00\t0.850\n乙车\t480.00\t324.00\t0.675\n丙车\t260.00\t269.00\t1.035\n车队合计\t1060.00\t865.00\t0.816；费用最高：乙车 324.00 元（占 37.46%）');
    expect('motoring-fleet-utilization', '20,30,480',
      '车日容量 600 车日，总出车 480 车日，出车利用率 80.00%，日均出车 16.00 辆，平均每车出车 24.00 天，未出车 120 车日');
    expect('motoring-fleet-completion', '甲车,300,320\n乙车,450,410\n丙车,250,250',
      '车辆\t计划 km\t实际 km\t完成率\n甲车\t300.00\t320.00\t106.67%\n乙车\t450.00\t410.00\t91.11%\n丙车\t250.00\t250.00\t100.00%\n车队合计\t1000.00\t980.00\t98.00%；超额 1 辆、未完成 1 辆、持平 1 辆');
    expect('motoring-fleet-daily-ops', '周一,12,3600,24\n周二,15,4650,30\n周三,10,2800,20',
      '共 3 天，总里程 11050.00 km，总出车 37 车日，总行程 74 次，日均里程 3683.33 km/天，车日均里程 298.65 km/车日，行程平均里程 149.32 km/次；里程最高：周二 4650.00 km');
    expect('motoring-fleet-tco', '150000,60000,5,4500,3000,6000,15000',
      '周期总成本 157500.00 元，总里程 75000.00 km，每公里综合成本 2.100 元/km；其中固定成本 1.700 元/km，能源成本 0.400 元/km');
    expect('motoring-empty-run-rate', '1200,860',
      '空驶里程 340.00 km，空驶率 28.33%，载运率 71.67%，每 1 km 载运里程对应总行驶 1.395 km');
    expect('motoring-fleet-economy-rank', '甲车,320,24\n乙车,480,33.6\n丙车,260,22.1\n丁车,400,36',
      '排名\t车辆\t里程 km\t油耗 L/100km\n1\t乙车\t480.00\t7.00\n2\t甲车\t320.00\t7.50\n3\t丙车\t260.00\t8.50\n4\t丁车\t400.00\t9.00\n车队综合油耗 7.92 L/100km；最低 乙车 7.00 L/100km，最高 丁车 9.00 L/100km，高于综合油耗 2 辆');
    expect('motoring-fleet-freight-turnover', '货车A,12,320\n货车B,8,450\n货车C,15,260',
      '货车A\t3840.00 t·km（33.86%）\n货车B\t3600.00 t·km（31.75%）\n货车C\t3900.00 t·km（34.39%）\n总周转量 11340.00 t·km，平均每车 3780.00 t·km；最高：货车C 3900.00 t·km');
    expect('motoring-fleet-charge-summary', '一号车,180,144,150\n二号车,240,216,180\n三号车,150,135,125',
      '车辆\t电量 kWh\t费用 元\t时长 h\t平均功率 kW\t单价 元/kWh\n一号车\t180.00\t144.00\t2.50\t72.00\t0.800\n二号车\t240.00\t216.00\t3.00\t80.00\t0.900\n三号车\t150.00\t135.00\t2.08\t72.00\t0.900\n车队合计\t570.00\t495.00\t7.58\t75.16\t0.868');
    expect('motoring-maintenance-ledger', '15000,680\n23000,920\n31500,750\n40000,1350',
      '保养 4 次，里程跨度 25000.00 km，累计保养费用 3700.00 元，平均单次 925.00 元，每万公里保养费 1480.00 元/万 km，单次最高 1350.00 元（第 4 次）');
    expect('motoring-tank-gauge-check', '50,25,30',
      '理论加满需加量 37.50 L，按本次加油量推算加油后油量 85.00%（线性油表估算），本次加油量与理论加满需加量之差 -7.50 L（正值为多加，负值为少加）');

    /* 边界有效值 */
    expect('motoring-trip-log-summary', '10,30,0',
      '行程 1 条，总里程 10.00 km，总时长 0.50 h，加权均速 20.00 km/h，总耗油 0.00 L，综合油耗 0.00 L/100km');
    expect('motoring-odometer-intervals', '0\n1',
      '区间 1 段，总增里程 1.00 km，平均每段 1.00 km，最长 1.00 km（第 1 段），最短 1.00 km（第 1 段）');
    expect('motoring-speed-bias', '12,30',
      '加权均速 24.00 km/h，分段均速算术平均 24.00 km/h，算术平均偏差 0.00 km/h（相对加权均速 0.00%）；最快第 1 段 24.00 km/h，最慢第 1 段 24.00 km/h');
    expect('motoring-trip-cost-mix', '10,0,0',
      '行程 1 条，总里程 10.00 km，总费用 0.00 元，能源费占比 0.00%，每公里总费用 0.000 元/km，每公里能源费 0.000 元/km');
    expect('motoring-trip-time-split', '30,30,0',
      '总耗时 30.00 min，行驶占比 100.00%，等待占比 0.00%；全程均速 60.00 km/h，行驶均速 60.00 km/h');
    expect('motoring-duration-deviation', '30,30',
      '共 1 条，计划总时长 30.00 min，实际总时长 30.00 min，总体偏差 0.00%（正值为超时）；超时 0 条、提前 0 条、持平 1 条，平均每程偏差 0.00 min，最大超时 无');
    expect('motoring-odo-gps-bias', '100,100',
      '里程表合计 100.00 km，GPS 合计 100.00 km，总量偏差 0.00%（正值为里程表偏高）；各行程平均绝对偏差 0.00%，最大绝对偏差 0.00%（第 1 条）');
    expect('motoring-fuel-baseline', '通勤,7,7',
      '行程 1 条，实测平均油耗 7.00 L/100km，基准平均 7.00 L/100km，平均偏差 0.00 个百分点，平均相对偏差 0.00%；高于基准 0 条、低于基准 0 条、持平 1 条，最大偏高 无');
    expect('motoring-full-tank-economy', '1000,30,1\n1500,35,1',
      '有效满箱区间 1 个，有效里程 500.00 km，有效油量 35.00 L，综合油耗 7.00 L/100km；最低区间油耗 7.00 L/100km（第 1 区间），最高 7.00 L/100km（第 1 区间）');
    expect('motoring-fuel-cost-ledger', '0,10,0\n100,12,0',
      '加油 2 次，累计油量 22.00 L，累计油费 0.00 元，加权均价 0.00 元/L，里程跨度 100.00 km，每公里油费 0.000 元/km');
    expect('motoring-hybrid-trip-cost', '0,15,100,6.5,0.6,8',
      '总里程 100.00 km，纯电费用 0.00 元，燃油费用 52.00 元，能源总费用 52.00 元，每公里 0.520 元/km；全燃油基准 52.00 元，与全燃油基准持平');
    expect('motoring-hybrid-trip-cost', '100,30,100,7,2,8',
      '总里程 200.00 km，纯电费用 60.00 元，燃油费用 56.00 元，能源总费用 116.00 元，每公里 0.580 元/km；全燃油基准 112.00 元，混动多支出 4.00 元');
    expect('motoring-economy-units', '31.362,3',
      '7.500 L/100km = 13.333 km/L = 31.362 MPG（美制） = 37.664 MPG（英制）');
    expect('motoring-fuel-vs-ev-payback', '0,0.5,0.2',
      '每公里能源费节省 0.300 元/km，购车差价回收里程 0.00 km（0.00 万 km）');
    expect('motoring-charge-bill-summary', '10,0\n20,0',
      '充电 2 次，累计电量 30.00 kWh，累计费用 0.00 元，加权均价 0.000 元/kWh，平均单次 15.00 kWh / 0.00 元，单次最高费用 0.00 元（第 1 次）');
    expect('motoring-charge-loss', '50,10,50,20,0.5',
      '电池净充入 20.00 kWh，桩端输入 20.00 kWh，损耗 0.00 kWh，充电效率 100.00%，损耗费用 0.00 元，电池侧有效电价 0.500 元/kWh');
    expect('motoring-charge-constant-power', '0,100,50,25,100,0',
      '电池需充入 50.00 kWh，桩端购电 50.00 kWh，充电时长 2.00 h（120.00 min），充电费用 0.00 元');
    expect('motoring-charge-power-stats', '15,30',
      '充电 1 次，累计电量 15.00 kWh，累计时长 0.50 h，综合平均功率 30.00 kW；单次最高 30.00 kW（第 1 次），最低 30.00 kW（第 1 次）');
    expect('motoring-tou-charge-cost', '谷时,10,0\n峰时,5,0',
      '总电量 15.00 kWh，总电费 0.00 元，加权平均电价 0.000 元/kWh；总电费为 0，不计费用占比；最高单价时段：谷时（0.000 元/kWh）\n谷时：电费 0.00 元\n峰时：电费 0.00 元');
    expect('motoring-charge-infer-capacity', '0,100,60,80',
      '电池净充入 48.00 kWh，SOC 上升 100.00 个百分点，反推满电可用容量 48.00 kWh，每 1% SOC 对应 0.48 kWh');
    expect('motoring-battery-degradation', '0,50\n10000,51',
      '记录 2 条，里程 0.00→10000.00 km，可用容量 50.00→51.00 kWh，末期容量保持率 102.00%；线性拟合斜率 +1.000 kWh/万 km；线性斜率不为负，不外推 80% 里程');
    expect('motoring-battery-degradation', '0,50\n10000,39',
      '记录 2 条，里程 0.00→10000.00 km，可用容量 50.00→39.00 kWh，末期容量保持率 78.00%；线性拟合斜率 -11.000 kWh/万 km；末期容量已不高于 80% 容量线（40.00 kWh）');
    expect('motoring-charge-cycle-economy', '100,20,0',
      '共 1 个充电周期，总里程 100.00 km，总充电量 20.00 kWh，总费用 0.00 元，综合电耗 20.00 kWh/100km，百公里电费 0.00 元/100km，每公里电费 0.000 元/km；电耗最低第 1 周期 20.00 kWh/100km，最高第 1 周期 20.00 kWh/100km');
    expect('motoring-charge-range-gain', '30,100,12',
      '电池净充入 30.00 kWh，充电损耗 0.00 kWh，按 12.00 kWh/100km 可增加续航 250.00 km');
    expect('motoring-range-achievement', '300,80,20,500',
      'SOC 消耗 60.00 个百分点，标称消耗续航 300.00 km，实测 300.00 km，续航达成率 100.00%，满电折算续航 500.00 km，实测较标称消耗持平（0.00 km）');
    expect('motoring-range-achievement', '350,80,20,500',
      'SOC 消耗 60.00 个百分点，标称消耗续航 300.00 km，实测 350.00 km，续航达成率 116.67%，满电折算续航 583.33 km，实测较标称消耗多 50.00 km');
    expect('motoring-range-energy-test', '50,100,0,400',
      'SOC 消耗 100.00 个百分点，消耗电量 50.00 kWh，实测电耗 12.50 kWh/100km，满电折算续航 400.00 km，每 kWh 行驶 8.00 km');
    expect('motoring-range-display-bias', '100,110',
      '实际/表显比值 1.100，偏差 +10.00%（正值为实际多于表显，负值为实际少于表显），表显每减少 100 km 实际行驶 110.00 km');
    expect('motoring-range-multi-condition', '市区,450,500',
      '共 1 种工况，算术平均达成率 90.00%，加权平均达成率 90.00%；最高：市区 90.00%（实测 450.00 / 标称 500.00 km），最低：市区 90.00%（实测 450.00 / 标称 500.00 km）');
    expect('motoring-range-display-full', '500,100,60',
      '满电折算表显续航 500.00 km，每 kWh 对应表显续航 8.33 km/kWh，每 1% SOC 对应 5.00 km');
    expect('motoring-range-margin', '0,60,15,100',
      '当前可用电量 0.00 kWh，预计续航 0.00 km，较目标里程 100.00 km 缺口 100.00 km；目标需电量 15.00 kWh（对应 SOC 25.00%）');
    expect('motoring-range-margin', '70,60,15,280',
      '当前可用电量 42.00 kWh，预计续航 280.00 km，较目标里程 280.00 km 余量 0.00 km；目标需电量 42.00 kWh（对应 SOC 70.00%）');
    expect('motoring-range-margin', '10,40,20,400',
      '当前可用电量 4.00 kWh，预计续航 20.00 km，较目标里程 400.00 km 缺口 380.00 km；目标需电量 80.00 kWh（对应 SOC 200.00%）');
    expect('motoring-fleet-trip-summary', '甲车,100,60,0',
      '车辆\t里程 km\t时长 h\t均速 km/h\t油耗 L/100km\n甲车\t100.00\t1.00\t100.00\t0.00\n车队合计\t100.00\t1.00\t100.00\t0.00（总耗油 0.00 L）');
    expect('motoring-fleet-cost-summary', '甲车,100,0,0',
      '车辆\t里程 km\t费用 元\t每公里 元/km\n甲车\t100.00\t0.00\t0.000\n车队合计\t100.00\t0.00\t0.000；费用最高：甲车 0.00 元（占 0.00%）');
    expect('motoring-fleet-utilization', '10,10,0',
      '车日容量 100 车日，总出车 0 车日，出车利用率 0.00%，日均出车 0.00 辆，平均每车出车 0.00 天，未出车 100 车日');
    expect('motoring-fleet-utilization', '10,10,100',
      '车日容量 100 车日，总出车 100 车日，出车利用率 100.00%，日均出车 10.00 辆，平均每车出车 10.00 天，未出车 0 车日');
    expect('motoring-fleet-completion', '甲车,100,0',
      '车辆\t计划 km\t实际 km\t完成率\n甲车\t100.00\t0.00\t0.00%\n车队合计\t100.00\t0.00\t0.00%；超额 0 辆、未完成 1 辆、持平 0 辆');
    expect('motoring-fleet-daily-ops', '周日,0,0,0\n周一,5,500,4',
      '共 2 天，总里程 500.00 km，总出车 5 车日，总行程 4 次，日均里程 250.00 km/天，车日均里程 100.00 km/车日，行程平均里程 125.00 km/次；里程最高：周一 500.00 km');
    expect('motoring-fleet-tco', '100000,0,1,0,0,0,10000',
      '周期总成本 100000.00 元，总里程 10000.00 km，每公里综合成本 10.000 元/km；其中固定成本 10.000 元/km，能源成本 0.000 元/km');
    expect('motoring-empty-run-rate', '100,100',
      '空驶里程 0.00 km，空驶率 0.00%，载运率 100.00%，每 1 km 载运里程对应总行驶 1.000 km');
    expect('motoring-fleet-economy-rank', '甲车,100,0',
      '排名\t车辆\t里程 km\t油耗 L/100km\n1\t甲车\t100.00\t0.00\n车队综合油耗 0.00 L/100km；最低 甲车 0.00 L/100km，最高 甲车 0.00 L/100km，高于综合油耗 0 辆');
    expect('motoring-fleet-freight-turnover', '货车A,10,100',
      '货车A\t1000.00 t·km（100.00%）\n总周转量 1000.00 t·km，平均每车 1000.00 t·km；最高：货车A 1000.00 t·km');
    expect('motoring-fleet-charge-summary', '甲车,60,0,60',
      '车辆\t电量 kWh\t费用 元\t时长 h\t平均功率 kW\t单价 元/kWh\n甲车\t60.00\t0.00\t1.00\t60.00\t0.000\n车队合计\t60.00\t0.00\t1.00\t60.00\t0.000');
    expect('motoring-maintenance-ledger', '1000,0\n11000,0',
      '保养 2 次，里程跨度 10000.00 km，累计保养费用 0.00 元，平均单次 0.00 元，每万公里保养费 0.00 元/万 km，单次最高 0.00 元（第 1 次）');
    expect('motoring-tank-gauge-check', '50,25,37.5',
      '理论加满需加量 37.50 L，按本次加油量推算加油后油量 100.00%（线性油表估算），本次加油量与理论加满需加量之差 0.00 L（正值为多加，负值为少加）');

    /* 代表性非法输入与边界校验（均须中文报错） */
    throws('motoring-trip-log-summary', '0,10,1', /里程必须大于 0/);
    throws('motoring-trip-log-summary', '10,0,1', /时长必须大于 0/);
    throws('motoring-trip-log-summary', '10,10,-1', /耗油不能为负数/);
    throws('motoring-trip-log-summary', '10,10', /需要 3 个字段/);
    throws('motoring-odometer-intervals', '100', /至少需要 2 行/);
    throws('motoring-odometer-intervals', '100\n100', /严格递增/);
    throws('motoring-odometer-intervals', '-1\n2', /0–2000000/);
    throws('motoring-odometer-intervals', '100\n2000001', /0–2000000/);
    throws('motoring-speed-bias', '10,0', /时长必须大于 0/);
    throws('motoring-speed-bias', '0,10', /里程必须大于 0/);
    throws('motoring-speed-bias', '10,10,5', /需要 2 个字段/);
    throws('motoring-trip-cost-mix', '10,-1,0', /能源费不能为负数/);
    throws('motoring-trip-cost-mix', '10,5,-1', /其他费用不能为负数/);
    throws('motoring-trip-cost-mix', '0,10,5', /里程必须大于 0/);
    throws('motoring-trip-time-split', '10,0,0', /行驶时长必须大于 0/);
    throws('motoring-trip-time-split', '10,10,-1', /停车等待不能为负数/);
    throws('motoring-trip-time-split', '10,10', /需要 3 个数值/);
    throws('motoring-duration-deviation', '10,0', /实际时长必须大于 0/);
    throws('motoring-duration-deviation', '0,10', /计划时长必须大于 0/);
    throws('motoring-duration-deviation', '10,5,3', /需要 2 个字段/);
    throws('motoring-odo-gps-bias', '100,0', /GPS 里程必须大于 0/);
    throws('motoring-odo-gps-bias', '0,100', /里程表增量必须大于 0/);
    throws('motoring-odo-gps-bias', '100,-1', /GPS 里程必须大于 0/);
    throws('motoring-fuel-baseline', '通勤,0,7', /实测油耗必须大于 0/);
    throws('motoring-fuel-baseline', '通勤,7,0', /基准油耗必须大于 0/);
    throws('motoring-fuel-baseline', '通勤,7,7\n通勤,8,8', /名称重复/);
    throws('motoring-fuel-baseline', '通勤,7', /需要 3 个字段/);
    throws('motoring-full-tank-economy', '1000,40,0\n1500,35,1', /首行必须为加满记录/);
    throws('motoring-full-tank-economy', '1000,40,1\n1500,35,0', /至少需要一次/);
    throws('motoring-full-tank-economy', '1000,40,1\n1000,35,1', /严格递增/);
    throws('motoring-full-tank-economy', '1000,40,1\n1500,35,2', /只能填 1/);
    throws('motoring-full-tank-economy', '1000,0,1\n1500,35,1', /加油量必须大于 0/);
    throws('motoring-full-tank-economy', '1000,40,1', /至少需要 2 行/);
    throws('motoring-fuel-cost-ledger', '1000,10,100', /至少需要 2 行/);
    throws('motoring-fuel-cost-ledger', '1000,10,100\n1000,10,100', /严格递增/);
    throws('motoring-fuel-cost-ledger', '1000,0,10\n1100,5,20', /加油量必须大于 0/);
    throws('motoring-fuel-cost-ledger', '-1,10,100\n1100,5,20', /0–2000000/);
    throws('motoring-fuel-cost-ledger', '1000,10,-1\n1100,5,20', /油费不能为负数/);
    throws('motoring-hybrid-trip-cost', '0,15,0,6.5,0.6,8', /之和必须大于 0/);
    throws('motoring-hybrid-trip-cost', '10,0,20,6.5,0.6,8', /纯电电耗必须大于 0/);
    throws('motoring-hybrid-trip-cost', '10,15,20,0,0.6,8', /燃油油耗必须大于 0/);
    throws('motoring-hybrid-trip-cost', '10,15,20,6.5,-1,8', /电价不能为负数/);
    throws('motoring-economy-units', '0,1', /油耗数值必须大于 0/);
    throws('motoring-economy-units', '7.5,5', /单位代码须为 1–4 的整数/);
    throws('motoring-economy-units', '7.5,1.5', /单位代码须为 1–4 的整数/);
    throws('motoring-economy-units', 'abc,1', /不是有效数字/);
    throws('motoring-fuel-vs-ev-payback', '30000,0.3,0.3', /必须高于/);
    throws('motoring-fuel-vs-ev-payback', '30000,0.2,0.3', /必须高于/);
    throws('motoring-fuel-vs-ev-payback', '-100,0.5,0.2', /购车差价不能为负数/);
    throws('motoring-fuel-vs-ev-payback', '100,0,0', /燃油车每公里能源费必须大于 0/);
    throws('motoring-charge-bill-summary', '0,10', /充电量必须大于 0/);
    throws('motoring-charge-bill-summary', '10,-1', /充电费用不能为负数/);
    throws('motoring-charge-loss', '60,50,40,30,1', /结束 SOC 必须大于起始 SOC/);
    throws('motoring-charge-loss', '60,50,50,30,1', /结束 SOC 必须大于起始 SOC/);
    throws('motoring-charge-loss', '60,20,80,30,1', /桩端输入电量不能小于/);
    throws('motoring-charge-loss', '60,-1,80,46,1', /起始 SOC须在 0–100 之间/);
    throws('motoring-charge-loss', '60,20,101,46,1', /结束 SOC须在 0–100 之间/);
    throws('motoring-charge-constant-power', '80,20,60,60,90,1.2', /目标 SOC 必须大于起始 SOC/);
    throws('motoring-charge-constant-power', '20,80,60,0,90,1', /充电功率必须大于 0/);
    throws('motoring-charge-constant-power', '20,80,60,60,0,1', /充电效率必须大于 0/);
    throws('motoring-charge-constant-power', '20,80,60,60,101,1', /充电效率须在 0–100 之间/);
    throws('motoring-charge-constant-power', '20,101,60,60,90,1', /目标 SOC须在 0–100 之间/);
    throws('motoring-charge-constant-power', '20,80,60,60,90', /需要 6 个数值/);
    throws('motoring-charge-power-stats', '10,0', /充电时长必须大于 0/);
    throws('motoring-charge-power-stats', '0,10', /充电量必须大于 0/);
    throws('motoring-tou-charge-cost', '峰时,10,1\n峰时,5,1', /名称重复/);
    throws('motoring-tou-charge-cost', '峰时,0,1', /充电量必须大于 0/);
    throws('motoring-tou-charge-cost', '峰时,10,-1', /电价不能为负数/);
    throws('motoring-charge-infer-capacity', '50,50,40,90', /结束 SOC 必须大于起始 SOC/);
    throws('motoring-charge-infer-capacity', '30,80,0,90', /桩端输入电量必须大于 0/);
    throws('motoring-charge-infer-capacity', '30,80,40,0', /充电效率必须大于 0/);
    throws('motoring-charge-infer-capacity', '30,80,40,120', /充电效率须在 0–100 之间/);
    throws('motoring-battery-degradation', '0,60', /至少需要 2 行/);
    throws('motoring-battery-degradation', '0,60\n0,58', /严格递增/);
    throws('motoring-battery-degradation', '1000,0\n2000,58', /可用容量必须大于 0/);
    throws('motoring-battery-degradation', '-1,60\n2000,58', /0–2000000/);
    throws('motoring-charge-cycle-economy', '0,20,10', /行驶里程必须大于 0/);
    throws('motoring-charge-cycle-economy', '100,0,10', /充电量必须大于 0/);
    throws('motoring-charge-cycle-economy', '100,20,-1', /充电费用不能为负数/);
    throws('motoring-charge-range-gain', '40,0,16', /充电效率必须大于 0/);
    throws('motoring-charge-range-gain', '40,101,16', /充电效率须在 0–100 之间/);
    throws('motoring-charge-range-gain', '40,90,0', /百公里电耗必须大于 0/);
    throws('motoring-range-achievement', '320,25,90,600', /结束 SOC 必须小于起始 SOC/);
    throws('motoring-range-achievement', '320,30,30,600', /结束 SOC 必须小于起始 SOC/);
    throws('motoring-range-achievement', '320,101,25,600', /起始 SOC须在 0–100 之间/);
    throws('motoring-range-achievement', '0,90,25,600', /实测里程必须大于 0/);
    throws('motoring-range-achievement', '320,90,25,0', /标称续航必须大于 0/);
    throws('motoring-range-energy-test', '60,20,90,350', /结束 SOC 必须小于起始 SOC/);
    throws('motoring-range-energy-test', '0,90,20,350', /电池可用容量必须大于 0/);
    throws('motoring-range-energy-test', '60,90,20,0', /实测里程必须大于 0/);
    throws('motoring-range-display-bias', '0,100', /表显续航减少量必须大于 0/);
    throws('motoring-range-display-bias', '100,0', /实际行驶里程必须大于 0/);
    throws('motoring-range-display-bias', '100', /需要 2 个数值/);
    throws('motoring-range-multi-condition', '市区,400,500\n市区,410,500', /名称重复/);
    throws('motoring-range-multi-condition', '市区,0,500', /实测里程必须大于 0/);
    throws('motoring-range-multi-condition', '市区,400,0', /标称续航必须大于 0/);
    throws('motoring-range-multi-condition', '市区,400', /需要 3 个字段/);
    throws('motoring-range-display-full', '210,0,50', /当前 SOC 必须大于 0/);
    throws('motoring-range-display-full', '210,101,50', /当前 SOC须在 0–100 之间/);
    throws('motoring-range-display-full', '0,35,50', /当前表显续航必须大于 0/);
    throws('motoring-range-display-full', '210,35,0', /电池可用容量必须大于 0/);
    throws('motoring-range-margin', '101,60,15,240', /当前 SOC须在 0–100 之间/);
    throws('motoring-range-margin', '65,60,15,0', /目标里程必须大于 0/);
    throws('motoring-range-margin', '65,0,15,240', /电池可用容量必须大于 0/);
    throws('motoring-range-margin', '65,60,0,240', /百公里电耗必须大于 0/);
    throws('motoring-fleet-trip-summary', '甲车,100,60,5\n甲车,200,120,10', /名称重复/);
    throws('motoring-fleet-trip-summary', '甲车,0,60,5', /里程必须大于 0/);
    throws('motoring-fleet-trip-summary', '甲车,100,0,5', /时长必须大于 0/);
    throws('motoring-fleet-trip-summary', '甲车,100,60,-1', /耗油不能为负数/);
    throws('motoring-fleet-trip-summary', '甲车,100,60', /需要 4 个字段/);
    throws('motoring-fleet-cost-summary', '甲车,100,0,0\n甲车,200,10,10', /名称重复/);
    throws('motoring-fleet-cost-summary', '甲车,0,10,0', /里程必须大于 0/);
    throws('motoring-fleet-cost-summary', '甲车,100,-1,0', /能源费不能为负数/);
    throws('motoring-fleet-cost-summary', '甲车,100,0,-1', /其他费用不能为负数/);
    throws('motoring-fleet-utilization', '0,30,0', /车辆数须为 1–10000 的整数/);
    throws('motoring-fleet-utilization', '20,0,0', /统计天数须为 1–3660 的整数/);
    throws('motoring-fleet-utilization', '20,30,601', /总出车车日须为 0–600 的整数/);
    throws('motoring-fleet-utilization', '20,30,480.5', /总出车车日须为 0–600 的整数/);
    throws('motoring-fleet-utilization', '20.5,30,480', /车辆数须为 1–10000 的整数/);
    throws('motoring-fleet-utilization', '20,30,-1', /总出车车日须为 0–600 的整数/);
    throws('motoring-fleet-completion', '甲车,100,90\n甲车,200,180', /名称重复/);
    throws('motoring-fleet-completion', '甲车,0,90', /计划里程必须大于 0/);
    throws('motoring-fleet-completion', '甲车,100,-1', /实际里程不能为负数/);
    throws('motoring-fleet-daily-ops', '周一,0,10,0', /出车车辆数为 0 时/);
    throws('motoring-fleet-daily-ops', '周一,1,10,0', /合计完成行程数必须大于 0/);
    throws('motoring-fleet-daily-ops', '周一,1,0,2', /合计行驶里程必须大于 0/);
    throws('motoring-fleet-daily-ops', '周一,1,10,2\n周一,2,20,4', /名称重复/);
    throws('motoring-fleet-daily-ops', '周一,1.5,10,2', /出车车辆数须为 0–10000 的整数/);
    throws('motoring-fleet-daily-ops', '周一,1,10,2.5', /完成行程数须为 0–10000 的整数/);
    throws('motoring-fleet-daily-ops', '周一,1,-1,2', /行驶里程须在 0–500000 之间/);
    throws('motoring-fleet-daily-ops', '周一,1,500001,2', /行驶里程须在 0–500000 之间/);
    throws('motoring-fleet-tco', '100000,120000,5,0,0,0,10000', /残值不能大于购车价/);
    throws('motoring-fleet-tco', '100000,0,0,0,0,0,10000', /使用年限必须大于 0/);
    throws('motoring-fleet-tco', '100000,0,31,0,0,0,10000', /使用年限不能超过 30 年/);
    throws('motoring-fleet-tco', '100000,0,5,0,0,0,0', /年行驶里程必须大于 0/);
    throws('motoring-fleet-tco', '0,0,5,0,0,0,10000', /购车价必须大于 0/);
    throws('motoring-empty-run-rate', '1200,0', /载运里程必须大于 0/);
    throws('motoring-empty-run-rate', '1200,1201', /载运里程不能大于总行驶里程/);
    throws('motoring-empty-run-rate', '0,0', /总行驶里程必须大于 0/);
    throws('motoring-fleet-economy-rank', '甲车,100,10\n甲车,200,20', /名称重复/);
    throws('motoring-fleet-economy-rank', '甲车,0,10', /里程必须大于 0/);
    throws('motoring-fleet-economy-rank', '甲车,100,-1', /耗油不能为负数/);
    throws('motoring-fleet-freight-turnover', '货车A,10,100\n货车A,5,100', /名称重复/);
    throws('motoring-fleet-freight-turnover', '货车A,0,100', /载货量必须大于 0/);
    throws('motoring-fleet-freight-turnover', '货车A,10,0', /里程必须大于 0/);
    throws('motoring-fleet-charge-summary', '甲车,60,10,60\n甲车,50,8,50', /名称重复/);
    throws('motoring-fleet-charge-summary', '甲车,0,10,60', /充电量必须大于 0/);
    throws('motoring-fleet-charge-summary', '甲车,60,-1,60', /充电费用不能为负数/);
    throws('motoring-fleet-charge-summary', '甲车,60,10,0', /充电时长必须大于 0/);
    throws('motoring-maintenance-ledger', '1000,100', /至少需要 2 行/);
    throws('motoring-maintenance-ledger', '1000,100\n1000,200', /严格递增/);
    throws('motoring-maintenance-ledger', '1000,100\n1100,-1', /保养费用不能为负数/);
    throws('motoring-maintenance-ledger', '1000,100\n2000001,200', /0–2000000/);
    throws('motoring-tank-gauge-check', '19,25,30', /油箱容积须在 20–200 之间/);
    throws('motoring-tank-gauge-check', '201,25,30', /油箱容积须在 20–200 之间/);
    throws('motoring-tank-gauge-check', '50,100,10', /加油前油量须在 0–99 之间/);
    throws('motoring-tank-gauge-check', '50,-1,10', /加油前油量须在 0–99 之间/);
    throws('motoring-tank-gauge-check', '50,25,0', /本次加油量必须大于 0/);
    throws('motoring-tank-gauge-check', '50,60,30', /加油后理论油量超过 100%/);
    throws('motoring-tank-gauge-check', '50,25', /需要 3 个数值/);

    /* 行数上限边界 */
    const makeRows = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('\n');
    expect('motoring-trip-log-summary', makeRows(500, () => '1,60,0'),
      '行程 500 条，总里程 500.00 km，总时长 500.00 h，加权均速 1.00 km/h，总耗油 0.00 L，综合油耗 0.00 L/100km');
    throws('motoring-trip-log-summary', makeRows(501, () => '1,60,0'), /最多支持 500 行/);
    throws('motoring-odometer-intervals', makeRows(501, i => String(i)), /最多支持 500 行/);
    throws('motoring-fuel-baseline', makeRows(51, i => '行程' + i + ',7,7'), /最多支持 50 行/);
    throws('motoring-tou-charge-cost', makeRows(13, i => '时段' + i + ',10,1'), /最多支持 12 行/);
    throws('motoring-range-multi-condition', makeRows(31, i => '工况' + i + ',400,500'), /最多支持 30 行/);
    throws('motoring-battery-degradation', makeRows(201, i => i + ',60'), /最多支持 200 行/);
    throws('motoring-fleet-trip-summary', makeRows(61, i => '车' + i + ',100,60,5'), /最多支持 60 行/);
    throws('motoring-fleet-daily-ops', makeRows(367, i => '日' + i + ',1,10,1'), /最多支持 366 行/);
    throws('motoring-maintenance-ledger', makeRows(201, i => (i * 100) + ',100'), /最多支持 200 行/);
    expect('motoring-fleet-trip-summary', makeRows(60, i => '车' + i + ',100,60,5'),
      (() => {
        const lines = ['车辆\t里程 km\t时长 h\t均速 km/h\t油耗 L/100km'];
        for (let i = 0; i < 60; i++) lines.push('车' + i + '\t100.00\t1.00\t100.00\t5.00');
        lines.push('车队合计\t6000.00\t60.00\t100.00\t5.00（总耗油 300.00 L）');
        return lines.join('\n');
      })());

    /* 空输入、非数字与多余字段（全部工具） */
    ids.forEach(id => {
      throws(id, '', /不能为空|至少需要|请输入/);
      throws(id, 'abc', /不是有效数字|需要 \d+ 个字段|需要 \d+ 个数值|至少需要 \d+ 行/);
    });

    console.log('\n自测完成：' + passed + ' 通过，' + failed + ' 失败');
    if (failed) process.exitCode = 1;
  }

  if (nodeMain) selfTest();
})(typeof globalThis !== 'undefined' ? globalThis : this);
