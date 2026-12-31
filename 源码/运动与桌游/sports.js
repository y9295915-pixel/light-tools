/* sports.js
 * 体育赛事编排 / 积分 / 胜率 / 联赛统计 计算器（19 项）
 *
 * 依赖全局 calc(id, 分类, 标题, 参数说明, 示例, fn)：按 fn.length 解析逗号分隔的有限数字。
 * 全部使用 sport- 前缀并注册到 life 分类；需在 calc.js 之后加载。
 *
 * 单位假设：
 *   队伍、场次、天数等计数为整数；时长 h / min；积分 分；进球 球；命中与出手 次。
 *   百分比以 0–100 的数值输出；Elo 采用 400 分制，赛果为 1 胜 / 0.5 平 / 0 负。
 *
 * 自测：node sports.js
 */
(function () {
  'use strict';

  // Node 下没有全局 calc 时，注入模拟实现供文件末尾自测
  var tests = null;
  if (typeof module !== 'undefined' && typeof require === 'function' &&
      require.main === module && typeof calc === 'undefined') {
    tests = [];
    global.add = function (id,cat,title,params,example,actions) { tests.push({id,cat,title,params,example,fn:Object.values(actions)[0]}) };
    global.calc = function (id, cat, title, params, example, fn) {
      tests.push({ id: id, cat: cat, title: title, params: params, example: example, fn: fn });
    };
  }

  // ---------- 定义域校验（中文报错）与格式化 ----------
  function finite(name, x) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error(name + '必须是有限数字');
    return x;
  }
  function num(name, x, min, max) {
    finite(name, x);
    if (x < min || x > max) throw new Error(name + '必须在 ' + min + ' 到 ' + max + ' 之间');
    return x;
  }
  function integer(name, x, min, max) {
    finite(name, x);
    if (x % 1 !== 0 || x < min || x > max) {
      throw new Error(name + '必须是 ' + min + ' 到 ' + max + ' 之间的整数');
    }
    return x;
  }
  function fmt(x, d) {
    if (typeof x !== 'number' || !isFinite(x)) throw new Error('计算结果无效');
    return String(parseFloat(x.toFixed(d == null ? 2 : d)));
  }

  // ---------- 赛事编排 ----------

  // 1. 单循环总场次 = n × (n − 1) ÷ 2
  calc('sport-round-robin', 'life', '单循环总场次',
    '总场次 = 队伍数 × (队伍数 − 1) ÷ 2；每队打 队伍数 − 1 场；队伍数取 2–64 的整数',
    '8', function (teams) {
      integer('队伍数', teams, 2, 64);
      return teams * (teams - 1) / 2 + ' 场（每队 ' + (teams - 1) + ' 场）';
    });

  // 2. 双循环总场次 = n × (n − 1)
  calc('sport-double-round-robin', 'life', '双循环总场次',
    '总场次 = 队伍数 × (队伍数 − 1)，每对队伍主客场各赛一场；每队打 2 × (队伍数 − 1) 场；队伍数取 2–64 的整数',
    '8', function (teams) {
      integer('队伍数', teams, 2, 64);
      return teams * (teams - 1) + ' 场（每队 ' + 2 * (teams - 1) + ' 场）';
    });

  // 3. 单循环轮次数：偶数队 n − 1 轮，奇数队 n 轮
  calc('sport-round-robin-rounds', 'life', '单循环轮次数',
    '偶数队需 队伍数 − 1 轮，奇数队需 队伍数 轮；每轮 floor(队伍数 ÷ 2) 场，奇数队每轮 1 队轮空；队伍数取 2–64 的整数',
    '8', function (teams) {
      integer('队伍数', teams, 2, 64);
      var rounds = teams % 2 === 0 ? teams - 1 : teams;
      var perRound = Math.floor(teams / 2);
      var bye = teams % 2 === 0 ? '无轮空' : '每轮 1 队轮空';
      return rounds + ' 轮（每轮 ' + perRound + ' 场，' + bye + '）';
    });

  // 4. 小组赛总场次 = 组数 × 每组单循环场次 × 组内回合数
  calc('sport-group-matches', 'life', '小组赛总场次',
    '总场次 = 小组数 × 每组队数 × (每组队数 − 1) ÷ 2 × 组内回合数；各组队数相同；小组数 1–32、每组队数 2–16、回合数 1–2，均为整数',
    '4,4,2', function (groups, teamsPerGroup, legs) {
      integer('小组数', groups, 1, 32);
      integer('每组队数', teamsPerGroup, 2, 16);
      integer('组内回合数', legs, 1, 2);
      var perGroup = teamsPerGroup * (teamsPerGroup - 1) / 2 * legs;
      return groups * perGroup + ' 场（每组 ' + perGroup + ' 场）';
    });

  // 5. 单败淘汰总场次 = 参赛队数 − 1
  calc('sport-knockout-matches', 'life', '单败淘汰总场次',
    '总场次 = 参赛队数 − 1（每场淘汰 1 队，直至决出 1 支冠军）；参赛队数取 2–256 的整数',
    '16', function (teams) {
      integer('参赛队数', teams, 2, 256);
      return teams - 1 + ' 场';
    });

  // 6. 淘汰赛轮空数 = 不小于参赛队数的最小 2 的幂 − 参赛队数
  calc('sport-knockout-byes', 'life', '淘汰赛轮空数',
    '签表位数 = 不小于参赛队数的最小 2 的幂；轮空数 = 签表位数 − 参赛队数；首轮场次 = (参赛队数 − 轮空数) ÷ 2；参赛队数取 2–256 的整数',
    '6', function (teams) {
      integer('参赛队数', teams, 2, 256);
      var bracket = 1;
      while (bracket < teams) bracket *= 2;
      var byes = bracket - teams;
      var firstRound = (teams - byes) / 2;
      return byes + ' 队轮空（签表 ' + bracket + ' 位，首轮 ' + firstRound + ' 场）';
    });

  // 7. 可排场次 = 场地数 × 天数 × floor(每天时长 × 60 ÷ 每场用时)
  calc('sport-venue-slots', 'life', '场地可排场次',
    '最多场次 = 场地数 × 天数 × 向下取整(每天时长 × 60 ÷ 每场用时)；场地数 1–100 整数，每天时长 1–24 h，每场用时 1–300 min，天数 1–60 整数',
    '4,8,45,2', function (courts, hours, minutes, days) {
      integer('场地数', courts, 1, 100);
      num('每天时长', hours, 1, 24);
      num('每场用时', minutes, 1, 300);
      integer('天数', days, 1, 60);
      var total = courts * days * hours * 60;
      var slots = courts * days * Math.floor(hours * 60 / minutes + 1e-9);
      var rest = total - slots * minutes;
      if (rest < 1e-9) rest = 0;
      return '最多 ' + slots + ' 场（剩余 ' + fmt(rest, 1) + ' min）';
    });

  // 8. 排赛天数 = ceil(总场次 ÷ (场地数 × 每场地每日场次))
  calc('sport-schedule-days', 'life', '排赛所需天数',
    '天数 = 向上取整(总场次 ÷ (场地数 × 每场地每日可排场次))；最后一天 = 总场次 − (天数 − 1) × 每日容量；总场次 1–100000、场地数 1–100、每场地每日 1–50，均为整数',
    '56,4,6', function (total, courts, perCourt) {
      integer('总场次', total, 1, 100000);
      integer('场地数', courts, 1, 100);
      integer('每场地每日场次', perCourt, 1, 50);
      var daily = courts * perCourt;
      var days = Math.ceil(total / daily);
      var last = total - (days - 1) * daily;
      return days + ' 天（每天最多 ' + daily + ' 场，最后一天 ' + last + ' 场）';
    });

  // ---------- 积分与胜率 ----------

  // 9. 联赛积分 = 胜场 × 胜场积分 + 平局 × 平局积分
  calc('sport-league-points', 'life', '联赛积分',
    '积分 = 胜场 × 胜场积分 + 平局 × 平局积分（负场不计分）；胜/平/负 各 0–999 场整数，胜场积分与平局积分各 0–10 分',
    '18,5,7,3,1', function (wins, draws, losses, winPts, drawPts) {
      integer('胜场', wins, 0, 999);
      integer('平局', draws, 0, 999);
      integer('负场', losses, 0, 999);
      num('胜场积分', winPts, 0, 10);
      num('平局积分', drawPts, 0, 10);
      return fmt(wins * winPts + draws * drawPts, 2) + ' 分';
    });

  // 10. 场均积分 = 总积分 ÷ 比赛场次
  calc('sport-ppg', 'life', '场均积分',
    '场均积分 = 总积分 ÷ 比赛场次；总积分 0–100000 分，比赛场次 1–1000 的整数',
    '52,24', function (points, matches) {
      num('总积分', points, 0, 100000);
      integer('比赛场次', matches, 1, 1000);
      return fmt(points / matches, 2) + ' 分/场';
    });

  // 11. 胜率 = 胜场 ÷ 总场次 × 100%
  calc('sport-win-rate', 'life', '胜率',
    '胜率 = 胜场 ÷ 总场次 × 100%；胜场 0–1000 场、总场次 1–1000 场且均为整数，胜场不能大于总场次',
    '15,24', function (wins, matches) {
      integer('胜场', wins, 0, 1000);
      integer('总场次', matches, 1, 1000);
      if (wins > matches) throw new Error('胜场不能大于总场次');
      return fmt(wins / matches * 100, 2) + '%';
    });

  // 12. 不败率 = (胜场 + 平局) ÷ (胜场 + 平局 + 负场) × 100%
  calc('sport-unbeaten-rate', 'life', '不败率',
    '不败率 = (胜场 + 平局) ÷ (胜场 + 平局 + 负场) × 100%；胜、平、负各 0–1000 场整数，合计必须大于 0',
    '15,5,5', function (wins, draws, losses) {
      integer('胜场', wins, 0, 1000);
      integer('平局', draws, 0, 1000);
      integer('负场', losses, 0, 1000);
      var total = wins + draws + losses;
      if (total === 0) throw new Error('胜、平、负场次合计必须大于 0');
      return fmt((wins + draws) / total * 100, 2) + '%';
    });

  // 13. 胜场差 = ((领先队胜场 − 本队胜场) + (本队负场 − 领先队负场)) ÷ 2
  calc('sport-games-behind', 'life', '胜场差',
    '胜场差 = ((领先队胜场 − 本队胜场) + (本队负场 − 领先队负场)) ÷ 2；正数表示落后、负数表示领先；四项各 0–999 的整数',
    '40,20,36,23', function (leaderWins, leaderLosses, teamWins, teamLosses) {
      integer('领先队胜场', leaderWins, 0, 999);
      integer('领先队负场', leaderLosses, 0, 999);
      integer('本队胜场', teamWins, 0, 999);
      integer('本队负场', teamLosses, 0, 999);
      var diff = ((leaderWins - teamWins) + (teamLosses - leaderLosses)) / 2;
      if (diff > 0) return '落后 ' + fmt(diff, 2) + ' 场';
      if (diff < 0) return '领先 ' + fmt(-diff, 2) + ' 场';
      return '胜场差 0 场';
    });

  // ---------- 联赛统计 ----------

  // 14. 净胜球 = 进球数 − 失球数
  calc('sport-goal-diff', 'life', '净胜球',
    '净胜球 = 进球数 − 失球数；正数带 + 号；进球数与失球数各取 0–9999 的整数',
    '52,34', function (goalsFor, goalsAgainst) {
      integer('进球数', goalsFor, 0, 9999);
      integer('失球数', goalsAgainst, 0, 9999);
      var diff = goalsFor - goalsAgainst;
      return (diff > 0 ? '+' : '') + diff + ' 球';
    });

  // 15. 场均进球 = 进球数 ÷ 比赛场次
  calc('sport-goals-per-game', 'life', '场均进球',
    '场均进球 = 进球数 ÷ 比赛场次；进球数 0–9999 球、比赛场次 1–1000 场，均为整数',
    '48,22', function (goals, matches) {
      integer('进球数', goals, 0, 9999);
      integer('比赛场次', matches, 1, 1000);
      return fmt(goals / matches, 2) + ' 球/场';
    });

  add('sport-defense','life','失球与零封统计','按场次顺序输入每场失球数，用逗号分隔','0,2,0,0,1',{
    '统计':s=>{
      const values=s.split(/[,，]/).map(x=>x.trim())
      if(values.some(x=>!/^\d{1,4}$/.test(x)))throw Error('每场失球数应为 0 至 9999 的整数')
      let clean=0,streak=0,longest=0,total=0
      for(const v of values){
        total+=Number(v)
        if(Number(v)===0){clean++;longest=Math.max(longest,++streak)}
        else streak=0
      }
      return '场均失球 '+fmt(total/values.length,2)+' 球，零封率 '+fmt(100*clean/values.length,2)+'%，最长连续零封 '+longest+' 场'
    }
  })

  // 18. 命中率 = 命中数 ÷ 出手数 × 100%
  calc('sport-shooting-pct', 'life', '命中率',
    '命中率 = 命中数 ÷ 出手数 × 100%；命中数 0–1000 次、出手数 1–1000 次且均为整数，命中数不能大于出手数',
    '24,50', function (made, attempts) {
      integer('命中数', made, 0, 1000);
      integer('出手数', attempts, 1, 1000);
      if (made > attempts) throw new Error('命中数不能大于出手数');
      return fmt(made / attempts * 100, 2) + '%';
    });

  // 19. 每次出手得分 = 总得分 ÷ 出手次数
  calc('sport-points-per-shot', 'life', '每次出手得分',
    '每次出手得分 = 总得分 ÷ 出手次数；总得分 0–9999 分、出手次数 1–1000 次，均为整数',
    '56,50', function (points, attempts) {
      integer('总得分', points, 0, 9999);
      integer('出手次数', attempts, 1, 1000);
      return fmt(points / attempts, 2) + ' 分/次';
    });

  // 20. Elo 新积分 = 己方积分 + K × (赛果 − 预期得分)
  calc('sport-elo-update', 'life', 'Elo 积分更新',
    '预期得分 = 1 ÷ (1 + 10^((对手积分 − 己方积分) ÷ 400))，变化 = K 因子 × (赛果 − 预期得分)，新积分 = 己方积分 + 变化；积分 0–4000 分，赛果仅 0/0.5/1（负/平/胜），K 因子 1–100',
    '1500,1500,1,32', function (rating, opponent, result, k) {
      num('己方积分', rating, 0, 4000);
      num('对手积分', opponent, 0, 4000);
      finite('赛果', result);
      if (result !== 0 && result !== 0.5 && result !== 1) {
        throw new Error('赛果只能是 0（负）、0.5（平）或 1（胜）');
      }
      num('K 因子', k, 1, 100);
      var expected = 1 / (1 + Math.pow(10, (opponent - rating) / 400));
      var change = k * (result - expected);
      if (Math.abs(change) < 0.005) change = 0;
      return (change > 0 ? '+' : '') + fmt(change, 2) + ' 分（新积分 ' + fmt(rating + change, 2) + ' 分）';
    });

  // ---------- Node 自测：模拟 calc 注册并按逗号解析有限数字 ----------
  if (tests) {
    var pass = 0, fail = 0;
    var byId = {}, seenId = {}, seenTitle = {};

    function ok(msg) { pass += 1; console.log('OK   ' + msg); }
    function bad(msg) { fail += 1; console.log('FAIL ' + msg); }

    tests.forEach(function (t) {
      byId[t.id] = t.fn;
      if (!/^sport-[a-z0-9-]+$/.test(t.id) || t.cat !== 'life') {
        bad('命名/分类：' + t.id + ' / ' + t.cat);
      }
      if (seenId[t.id]) bad('重复 id：' + t.id);
      if (seenTitle[t.title]) bad('重复名称：' + t.title);
      seenId[t.id] = true;
      seenTitle[t.title] = true;
    });
    if (tests.length !== 19) bad('工具数量应为 19，实际 ' + tests.length);

    function parse(input, count) {
      var parts = String(input).split(/[,，]/);
      if (parts.length !== count) throw new Error('需要 ' + count + ' 个数值');
      return parts.map(function (part) {
        var token = part.trim();
        if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token) || !isFinite(+token)) {
          throw new Error('不是有效数字：' + token);
        }
        return +token;
      });
    }
    function check(id, input, expected, wantError) {
      var fn = byId[id];
      if (!fn) { bad(id + ' 未注册'); return; }
      try {
        var out = fn.apply(null, parse(input, fn.length));
        if (wantError) bad(id + '(' + input + ') 应报错，却得到 ' + out);
        else if (String(out) !== expected) bad(id + '(' + input + ') 期望 ' + expected + '，实际 ' + out);
        else ok(id + '(' + input + ') = ' + out);
      } catch (e) {
        if (wantError) ok(id + '(' + input + ') 已拦截：' + e.message);
        else bad(id + '(' + input + ') 出错：' + e.message);
      }
    }

    // 每个工具的示例输入及预期结果
    var cases = [
      ['sport-round-robin', '8', '28 场（每队 7 场）'],
      ['sport-double-round-robin', '8', '56 场（每队 14 场）'],
      ['sport-round-robin-rounds', '8', '7 轮（每轮 4 场，无轮空）'],
      ['sport-group-matches', '4,4,2', '48 场（每组 12 场）'],
      ['sport-knockout-matches', '16', '15 场'],
      ['sport-knockout-byes', '6', '2 队轮空（签表 8 位，首轮 2 场）'],
      ['sport-venue-slots', '4,8,45,2', '最多 80 场（剩余 240 min）'],
      ['sport-schedule-days', '56,4,6', '3 天（每天最多 24 场，最后一天 8 场）'],
      ['sport-league-points', '18,5,7,3,1', '59 分'],
      ['sport-ppg', '52,24', '2.17 分/场'],
      ['sport-win-rate', '15,24', '62.5%'],
      ['sport-unbeaten-rate', '15,5,5', '80%'],
      ['sport-games-behind', '40,20,36,23', '落后 3.5 场'],
      ['sport-goal-diff', '52,34', '+18 球'],
      ['sport-goals-per-game', '48,22', '2.18 球/场'],
      ['sport-shooting-pct', '24,50', '48%'],
      ['sport-points-per-shot', '56,50', '1.12 分/次'],
      ['sport-elo-update', '1500,1500,1,32', '+16 分（新积分 1516 分）']
    ];
    cases.forEach(function (c) { check(c[0], c[1], c[2], false); });

    // 边界与特殊分支
    check('sport-round-robin-rounds', '7', '7 轮（每轮 3 场，每轮 1 队轮空）', false);
    check('sport-knockout-byes', '7', '1 队轮空（签表 8 位，首轮 3 场）', false);
    check('sport-knockout-matches', '2', '1 场', false);
    check('sport-venue-slots', '1,1,60,1', '最多 1 场（剩余 0 min）', false);
    check('sport-games-behind', '20,10,30,5', '领先 7.5 场', false);
    check('sport-goal-diff', '30,30', '0 球', false);
    check('sport-win-rate', '0,1', '0%', false);
    check('sport-elo-update', '1500,1500,0.5,32', '0 分（新积分 1500 分）', false);
    check('sport-elo-update', '1500,1500,0,32', '-16 分（新积分 1484 分）', false);

    // 范围、类型与逻辑校验
    var badCases = [
      ['sport-round-robin', '1'],
      ['sport-round-robin', '2.5'],
      ['sport-round-robin', '65'],
      ['sport-double-round-robin', '65'],
      ['sport-round-robin-rounds', '1'],
      ['sport-group-matches', '0,4,2'],
      ['sport-group-matches', '4,17,2'],
      ['sport-group-matches', '4,4,3'],
      ['sport-knockout-matches', '1'],
      ['sport-knockout-matches', '257'],
      ['sport-knockout-byes', '3.5'],
      ['sport-venue-slots', '0,8,45,2'],
      ['sport-venue-slots', '4,25,45,2'],
      ['sport-venue-slots', '4,8,0,2'],
      ['sport-venue-slots', '4,8,45,61'],
      ['sport-schedule-days', '0,4,6'],
      ['sport-schedule-days', '56,4,0'],
      ['sport-league-points', '-1,0,0,3,1'],
      ['sport-league-points', '1,0,0,11,1'],
      ['sport-ppg', '52,0'],
      ['sport-ppg', '52,2.5'],
      ['sport-win-rate', '25,24'],
      ['sport-win-rate', '0,0'],
      ['sport-unbeaten-rate', '0,0,0'],
      ['sport-unbeaten-rate', '-1,0,1'],
      ['sport-games-behind', '40,20,36,23.5'],
      ['sport-games-behind', '1000,0,0,0'],
      ['sport-goal-diff', '-1,0'],
      ['sport-goal-diff', '10000,0'],
      ['sport-goals-per-game', '48,0'],
      ['sport-goals-per-game', '10000,22'],
      ['sport-shooting-pct', '51,50'],
      ['sport-shooting-pct', '0,0'],
      ['sport-points-per-shot', '56,0'],
      ['sport-points-per-shot', '-1,50'],
      ['sport-elo-update', '1500,1500,0.75,32'],
      ['sport-elo-update', '1500,1500,1,0'],
      ['sport-elo-update', '4001,1500,1,32']
    ];
    badCases.forEach(function (c) { check(c[0], c[1], null, true); });

    // 注册示例必须与自测用例一致
    cases.forEach(function (c) {
      for (var i = 0; i < tests.length; i++) {
        if (tests[i].id === c[0] && String(tests[i].example) !== c[1]) {
          bad(c[0] + ' 的注册示例应为 ' + c[1] + '，实际 ' + tests[i].example);
        }
      }
    });

    console.log('\n自测完成：' + pass + ' 通过，' + fail + ' 失败');
    if (fail) process.exitCode = 1;
  }
})();
