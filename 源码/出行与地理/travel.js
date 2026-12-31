/* travel.js
 * 出行 / 油耗 / 行程 / 骑行 / 跑步配速 / 交通成本 计算器（20 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：它按 fn.length 从示例中
 * 取前 N 个逗号分隔的有限数字作为参数传给 fn。全局已有的 trip-fuel
 * （百公里油耗）不在本文件中重复定义。
 *
 * 单位假设：
 *   路程 km；时间 h（跑步相关为 min）；速度 km/h；油耗 L/100km；油价 元/L；
 *   电耗 kWh/100km；电价 元/kWh；费用 元；踏频 rpm；齿比无量纲；轮周长 m。
 *   汽油碳排放按 2.3 kg CO2 每升估算。
 *
 * 自测：node travel.js
 */
(function () {
  'use strict';

  // Node 下没有全局 calc 时，注入模拟实现供文件末尾自测
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, title: title, params: params, example: example, fn: fn });
    };
  }

  // ---------- 定义域校验（中文报错）与格式化 ----------
  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function pos(name, x) {
    finite(name, x);
    if (x <= 0) throw new Error(name + '必须大于 0');
    return x;
  }
  function nonneg(name, x) {
    finite(name, x);
    if (x < 0) throw new Error(name + '不能为负数');
    return x;
  }
  function int(name, x) {
    finite(name, x);
    if (x <= 0 || x % 1 !== 0) throw new Error(name + '必须是正整数');
    return x;
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }
  function pace(x) {
    if (!isFinite(x) || x <= 0) throw new Error('配速无效');
    var m = Math.floor(x);
    var s = Math.round((x - m) * 60);
    if (s === 60) { m += 1; s = 0; }
    return m + "'" + (s < 10 ? '0' : '') + s + '" /km';
  }

  // ---------- 油耗 ----------

  // 1. 油费 = 路程/100 × 百公里油耗 × 油价
  calc('trip-fuel-cost', 'life', '油费估算', '路程 km,百公里油耗 L,油价 元/L', '400,7.5,8',
    function (s, v, p) {
      pos('路程', s); pos('百公里油耗', v); nonneg('油价', p);
      return fmt(s / 100 * v * p, 2) + ' 元';
    });

  // 2. 续航 = 油量 / 百公里油耗 × 100
  calc('trip-fuel-range', 'life', '续航里程', '油量 L,百公里油耗 L', '50,7.5',
    function (s, v) {
      nonneg('油量', s); pos('百公里油耗', v);
      return fmt(s / v * 100, 1) + ' km';
    });

  // 3. 所需油量 = 路程 × 百公里油耗 / 100
  calc('trip-fuel-need', 'life', '所需油量', '路程 km,百公里油耗 L', '400,7.5',
    function (s, v) {
      pos('路程', s); pos('百公里油耗', v);
      return fmt(s * v / 100, 2) + ' L';
    });

  // 4. 每公里油费 = 百公里油耗 / 100 × 油价
  calc('trip-cost-km', 'life', '每公里油费', '百公里油耗 L,油价 元/L', '7.5,8',
    function (s, v) {
      pos('百公里油耗', s); nonneg('油价', v);
      return fmt(s * v / 100, 3) + ' 元/km';
    });

  // 5. 碳排放 = 耗油量 × 2.3 kg/L
  calc('trip-co2', 'life', '自驾碳排放', '路程 km,百公里油耗 L', '400,7.5',
    function (s, v) {
      pos('路程', s); pos('百公里油耗', v);
      return fmt(s * v / 100 * 2.3, 2) + ' kg CO2';
    });

  // ---------- 行程 ----------

  // 6. 平均速度 = 路程 / 时间
  calc('trip-speed', 'life', '平均速度', '路程 km,时间 h', '120,2',
    function (s, v) {
      pos('路程', s); pos('时间', v);
      return fmt(s / v, 1) + ' km/h';
    });

  // 7. 行驶时间 = 路程 / 速度
  calc('trip-time', 'life', '行驶时间', '路程 km,速度 km/h', '120,60',
    function (s, v) {
      pos('路程', s); pos('速度', v);
      var h = s / v;
      return fmt(h, 2) + ' h（' + Math.round(h * 60) + ' min）';
    });

  // 8. 预算能跑多远 = 预算 / 每公里油费
  calc('trip-budget-range', 'life', '预算续航', '预算 元,百公里油耗 L,油价 元/L', '300,7.5,8',
    function (s, v, p) {
      nonneg('预算', s); pos('百公里油耗', v); pos('油价', p);
      return fmt(s / (v * p / 100), 1) + ' km';
    });

  // 9. 过路费 = 路程 × 每公里费率
  calc('trip-toll', 'life', '高速过路费', '路程 km,每公里费率 元/km', '300,0.5',
    function (s, v) {
      pos('路程', s); nonneg('每公里费率', v);
      return fmt(s * v, 2) + ' 元';
    });

  // 10. 综合成本 = 油费 + 过路费 + 停车费
  calc('trip-total-cost', 'life', '综合出行成本', '油费 元,过路费 元,停车费 元', '240,150,20',
    function (s, v, p) {
      nonneg('油费', s); nonneg('过路费', v); nonneg('停车费', p);
      return fmt(s + v + p, 2) + ' 元';
    });

  // ---------- 骑行 ----------

  // 11. 速度 = 踏频 × 齿比 × 轮周长 × 60 / 1000
  calc('trip-bike-cadence', 'life', '踏频速度', '踏频 rpm,齿比,轮周长 m', '80,3.2,2.1',
    function (s, v, p) {
      pos('踏频', s); pos('齿比', v); pos('轮周长', p);
      return fmt(s * v * p * 60 / 1000, 1) + ' km/h';
    });

  // 12. 每公里成本 = (购车 + 维护) / 总里程
  calc('trip-bike-cost', 'life', '骑行每公里成本', '购车成本 元,维护费 元,总里程 km', '3000,600,10000',
    function (s, v, p) {
      nonneg('购车成本', s); nonneg('维护费', v); pos('总里程', p);
      return fmt((s + v) / p, 3) + ' 元/km';
    });

  // 13. 目标踏频 = 速度 × 1000 / 60 / (齿比 × 轮周长)
  calc('trip-bike-rpm', 'life', '目标踏频', '速度 km/h,齿比,轮周长 m', '25,3.2,2.1',
    function (s, v, p) {
      pos('速度', s); pos('齿比', v); pos('轮周长', p);
      return fmt(s * 1000 / 60 / (v * p), 1) + ' rpm';
    });

  // ---------- 跑步配速 ----------

  // 14. 配速 = 时间 / 距离
  calc('trip-run-pace', 'life', '跑步配速', '时间 min,距离 km', '45,8',
    function (s, v) {
      pos('时间', s); pos('距离', v);
      return pace(s / v);
    });

  // 15. 用时 = 距离 × 配速
  calc('trip-run-time', 'life', '跑步用时', '距离 km,配速 min/km', '8,5.5',
    function (s, v) {
      pos('距离', s); pos('配速', v);
      return fmt(s * v, 1) + ' min';
    });

  // 16. 速度 = 60 / 配速
  calc('trip-run-speed', 'life', '配速转速度', '配速 min/km', '5.5',
    function (s) {
      pos('配速', s);
      return fmt(60 / s, 2) + ' km/h';
    });

  // 17. 距离 = 时间 / 配速
  calc('trip-run-distance', 'life', '配速跑距离', '时间 min,配速 min/km', '45,5.5',
    function (s, v) {
      pos('时间', s); pos('配速', v);
      return fmt(s / v, 2) + ' km';
    });

  // ---------- 交通成本 ----------

  // 18. 打车费 = 起步价 + max(0, 总里程 - 起步里程) × 每公里
  calc('trip-taxi', 'life', '打车费用', '起步价 元,起步里程 km,总里程 km,每公里 元', '13,3,12,2.5',
    function (a, b, c, d) {
      nonneg('起步价', a); nonneg('起步里程', b); nonneg('总里程', c); nonneg('每公里', d);
      return fmt(a + Math.max(0, c - b) * d, 2) + ' 元';
    });

  // 19. 人均 = 总费用 / 人数
  calc('trip-share', 'life', '拼车人均', '总费用 元,人数', '120,4',
    function (s, v) {
      nonneg('总费用', s); int('人数', v);
      return fmt(s / v, 2) + ' 元/人';
    });

  // 20. 电费 = 路程 / 100 × 百公里电耗 × 电价
  calc('trip-ev-cost', 'life', '电动车电费', '路程 km,百公里电耗 kWh,电价 元/kWh', '300,15,0.6',
    function (s, v, p) {
      pos('路程', s); pos('百公里电耗', v); nonneg('电价', p);
      return fmt(s / 100 * v * p, 2) + ' 元';
    });

  // ---------- Node 自测：模拟 calc 按 fn.length 解析逗号数字 ----------
  if (tests) {
    var pass = 0, fail = 0;

    function check(id, input, fn, wantError) {
      var args = input.split(',').slice(0, fn.length).map(Number);
      try {
        var out = fn.apply(null, args);
        if (wantError) { fail += 1; console.log('FAIL ' + id + '(' + input + ') 应报错，却得到 ' + out); }
        else { pass += 1; console.log('OK   ' + id + '(' + input + ') = ' + out); }
      } catch (e) {
        if (wantError) { pass += 1; console.log('OK   ' + id + '(' + input + ') 已拦截：' + e.message); }
        else { fail += 1; console.log('FAIL ' + id + '(' + input + ') 出错：' + e.message); }
      }
    }

    var byId = {};
    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      if (t.id.indexOf('trip-') !== 0 || t.cat !== 'life') {
        fail += 1;
        console.log('FAIL 命名/分类：' + t.id + ' / ' + t.cat);
      }
      check(t.id, t.example, t.fn, false);
    });

    // 定义域校验用例
    check('trip-fuel-cost', '0,7.5,8', byId['trip-fuel-cost'], true);
    check('trip-run-speed', '-5', byId['trip-run-speed'], true);
    check('trip-share', '120,0', byId['trip-share'], true);
    check('trip-share', '120,2.5', byId['trip-share'], true);

    if (tests.length !== 20) {
      fail += 1;
      console.log('FAIL 计算器数量应为 20，实际 ' + tests.length);
    }

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
