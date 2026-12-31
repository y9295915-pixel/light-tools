/* transit.js
 * 公交时刻 / 发车间隔 / 运力 / 交通流 / 客流统计 计算器（20 项，cat=life，id=bus-*）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：按 fn.length 从示例取
 * 逗号分隔的有限数字传给 fn。全部为教学估算，不含运营与安全建议。
 *
 * 单位假设：时间 min（时刻为自 0:00 起的分钟数）；间隔 min；长度 km；
 *   定员、载客 人；客流 人次 或 人/h；周转量 人·km；比例 %。
 * 候车按“均匀发车、乘客随机到达”估算：平均候车 = 间隔 / 2。
 *
 * 自测：node 测试/test.cjs
 */
(function () {
  'use strict';


  // ---------- 校验与格式化 ----------
  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function within(name, x, lo, hi) {
    finite(name, x);
    if (x < lo || x > hi) throw new Error(name + '须在 ' + lo + '～' + hi + ' 之间');
    return x;
  }
  function positive(name, x, hi) {
    finite(name, x);
    if (x <= 0 || x > hi) throw new Error(name + '须大于 0 且不超过 ' + hi);
    return x;
  }
  function integer(name, x, lo, hi) {
    finite(name, x);
    if (x % 1 !== 0 || x < lo || x > hi) throw new Error(name + '须为 ' + lo + '～' + hi + ' 的整数');
    return x;
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }
  function clock(t) {
    var m = Math.round(t);
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function percent(name, part, total) {
    finite(name, part);
    if (part < 0) throw new Error(name + '不能为负数');
    if (total <= 0) throw new Error('总量须大于 0');
    if (part > total) throw new Error(name + '不能大于总量');
    return part / total * 100;
  }

  // ---------- 时刻与发车间隔 ----------
  // 1. 平均发车间隔 = 首末班跨度 / (班次数 - 1)
  calc('bus-headway', 'life', '平均发车间隔', '首末班跨度 min,班次数 班', '360,25',
    function (span, n) {
      positive('首末班跨度', span, 1440); integer('班次数', n, 2, 10000);
      return fmt(span / (n - 1), 2) + ' min';
    });

  // 2. 日计划班次 = floor(跨度 / 间隔) + 1
  calc('bus-trip-count', 'life', '日计划班次', '运营跨度 min,发车间隔 min', '360,15',
    function (span, h) {
      positive('运营跨度', span, 1440); positive('发车间隔', h, 1440);
      return (Math.floor(span / h + 1e-9) + 1) + ' 班';
    });

  // 3. 车辆周转时间 = 2 × (单程时间 + 终点站停站)
  calc('bus-cycle-time', 'life', '车辆周转时间', '单程时间 min,终点站停站 min', '45,10',
    function (one, lay) {
      positive('单程时间', one, 600); within('终点站停站', lay, 0, 600);
      return fmt(2 * (one + lay), 2) + ' min';
    });

  // 4. 最少配车数 = ceil(周转时间 / 发车间隔)
  calc('bus-fleet', 'life', '最少配车数', '周转时间 min,发车间隔 min', '110,15',
    function (cycle, h) {
      positive('周转时间', cycle, 1200); positive('发车间隔', h, 720);
      return Math.ceil(cycle / h - 1e-9) + ' 辆';
    });

  // 5. 线路运营速度 = 线路长度 / 单程时间 × 60
  calc('bus-route-speed', 'life', '线路运营速度', '线路长度 km,单程时间 min', '18,45',
    function (len, one) {
      within('线路长度', len, 0.1, 500); positive('单程时间', one, 600);
      return fmt(len / one * 60, 2) + ' km/h';
    });

  // 6. 下一班候车：当前时刻、首班、末班均为自 0:00 起的分钟数
  calc('bus-next-bus', 'life', '下一班候车', '当前、首班、末班时刻（自零点起的分钟数）,发车间隔 min；末班按指定时刻发车', '435,360,1380,15',
    function (now, first, last, h) {
      within('当前时刻', now, 0, 1439); within('首班时刻', first, 0, 1439);
      within('末班时刻', last, 0, 1440); positive('发车间隔', h, 720);
      if (first >= last) throw new Error('首班时刻须早于末班时刻');
      var t;
      if (now <= first) t = first;
      else if (now > last) return '今日末班已过（末班 ' + clock(last) + '）';
      else {
        t = Math.min(last, first + Math.ceil((now - first) / h - 1e-9) * h);
      }
      return '下一班 ' + clock(t) + '，候车 ' + fmt(t - now, 1) + ' min';
    });

  // 7. 第 k 班发车时刻 = 首班时刻 + (k - 1) × 间隔
  calc('bus-kth-time', 'life', '第 k 班发车时刻', '首班时刻 min,发车间隔 min,班次序号 k', '360,15,9',
    function (first, h, k) {
      within('首班时刻', first, 0, 1439); positive('发车间隔', h, 720);
      integer('班次序号', k, 1, 10000);
      var t = first + (k - 1) * h;
      if (t > 1440 + 1e-9) throw new Error('第 ' + k + ' 班超出当日 24:00');
      return '第 ' + k + ' 班 ' + clock(t) + ' 发车';
    });

  // ---------- 运力与客流 ----------
  // 8. 高峰小时运力 = 60 / 间隔 × 单车定员
  calc('bus-hour-capacity', 'life', '高峰小时运力', '发车间隔 min,单车定员 人', '10,80',
    function (h, rated) {
      positive('发车间隔', h, 720); within('单车定员', rated, 1, 500);
      var trips = 60 / h;
      return fmt(trips, 2) + ' 班/h，运力 ' + fmt(trips * rated, 1) + ' 人/h';
    });

  // 9. 满载率 = 实际载客 / 单车定员 × 100%（可超过 100%）
  calc('bus-load-factor', 'life', '满载率', '实际载客 人,单车定员 人', '72,80',
    function (load, rated) {
      within('实际载客', load, 0, 2000); within('单车定员', rated, 1, 500);
      return fmt(load / rated * 100, 1) + ' %';
    });

  // 10. 客运周转量 = 载客人次 × 平均乘距
  calc('bus-passenger-km', 'life', '客运周转量', '载客人次 人次,平均乘距 km', '12000,8.5',
    function (riders, dist) {
      within('载客人次', riders, 0, 100000000); within('平均乘距', dist, 0, 500);
      return fmt(riders * dist, 1) + ' 人·km';
    });

  // 11. 平均乘距 = 客运周转量 / 载客人次
  calc('bus-avg-ride', 'life', '平均乘距', '客运周转量 人·km,载客人次 人次', '102000,12000',
    function (pkm, riders) {
      positive('客运周转量', pkm, 1e12); positive('载客人次', riders, 100000000);
      return fmt(pkm / riders, 2) + ' km/人次';
    });

  // 12. 班均客运量 = 全日客运量 / 日班次
  calc('bus-avg-per-trip', 'life', '班均客运量', '全日客运量 人次,日班次 班', '9600,120',
    function (riders, trips) {
      within('全日客运量', riders, 0, 100000000); integer('日班次', trips, 1, 2000);
      return fmt(riders / trips, 2) + ' 人次/班';
    });

  // 13. 高峰小时客运量 = 60 / 间隔 × 定员 × 满载率
  calc('bus-hour-demand', 'life', '高峰小时客运量', '发车间隔 min,单车定员 人,满载率 %', '10,80,90',
    function (h, rated, lf) {
      positive('发车间隔', h, 720); within('单车定员', rated, 1, 500);
      within('满载率', lf, 0, 300);
      return fmt(60 / h * rated * lf / 100, 1) + ' 人/h';
    });

  // 14. 班均到达乘客 = 乘客到达率 × 发车间隔 / 60
  calc('bus-arrivals-per-trip', 'life', '班均到达乘客', '乘客到达率 人/h,发车间隔 min', '600,10',
    function (rate, h) {
      within('乘客到达率', rate, 0, 100000); positive('发车间隔', h, 720);
      return fmt(rate * h / 60, 2) + ' 人/班';
    });

  // ---------- 候车、分担率与交通流 ----------
  // 15. 平均候车 = 间隔 / 2，最长候车 = 间隔（均匀发车、随机到达）
  calc('bus-avg-wait', 'life', '平均候车时间', '发车间隔 min', '15',
    function (h) {
      positive('发车间隔', h, 720);
      return '平均候车 ' + fmt(h / 2, 2) + ' min，最长候车 ' + fmt(h, 2) + ' min';
    });

  // 16. 公交出行分担率 = 公交出行量 / 全方式出行量 × 100%
  calc('bus-share', 'life', '公交出行分担率', '公交出行量 人次,全方式出行量 人次', '180000,1000000',
    function (bus, total) {
      within('全方式出行量', total, 1, 100000000);
      return fmt(percent('公交出行量', bus, total), 2) + ' %';
    });

  // 17. 公交车流量占比 = 公交车流量 / 总车流量 × 100%
  calc('bus-flow-share', 'life', '公交车流量占比', '公交车流量 辆/h,总车流量 辆/h', '90,1500',
    function (bus, total) {
      within('总车流量', total, 1, 100000);
      return fmt(percent('公交车流量', bus, total), 2) + ' %';
    });

  // 18. 公交客流占比 = 公交小时客流 / 道路总客流 × 100%
  calc('bus-people-share', 'life', '公交客流占比', '公交小时客流 人/h,道路总客流 人/h', '4800,12000',
    function (bus, total) {
      within('道路总客流', total, 1, 10000000);
      return fmt(percent('公交小时客流', bus, total), 2) + ' %';
    });

  // 19. 高峰小时系数 PHF = 高峰小时班次 / (4 × 高峰 15 分钟最大班次)
  calc('bus-phf', 'life', '高峰小时系数', '高峰小时班次 辆,高峰15分钟最大班次 辆', '28,9',
    function (vh, v15) {
      within('高峰小时班次', vh, 1, 1000); within('高峰15分钟最大班次', v15, 1, 1000);
      if (vh > 4 * v15 + 1e-9) throw new Error('高峰15分钟最大班次×4 不能小于高峰小时班次');
      return fmt(vh / (4 * v15), 3);
    });

  // 20. 线路配车密度 = 配车数 / 线路长度
  calc('bus-fleet-density', 'life', '线路配车密度', '配车数 辆,线路长度 km', '20,16',
    function (fleet, len) {
      within('配车数', fleet, 1, 2000); within('线路长度', len, 0.5, 200);
      return fmt(fleet / len, 2) + ' 辆/km';
    });
})();
