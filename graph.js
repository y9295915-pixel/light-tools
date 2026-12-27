/* graph.js - 图论工具（15 项，经典脚本 IIFE，依赖全局 add）
   输入约定：每行一条边，顶点用 - / ，/ → 等分隔（如 甲-乙、甲→乙、甲,乙）；
   带权边末尾再写权重（如 甲-乙-6，负权重请用逗号：甲,乙,-3）；
   单独一行只写顶点名表示孤立点；重复边自动忽略（以首次出现为准）；
   规模上限：顶点 300 个、边 3000 条、顶点名 40 字符。 */
(function () {
  'use strict';
  if (typeof add !== 'function') return;

  var MAX_V = 300;   /* 顶点数上限 */
  var MAX_E = 3000;  /* 边数上限 */
  var MAX_NAME = 40; /* 顶点名长度上限（字符） */

  /* 边内分隔符：短横线、各类破折号、逗号、箭头或空白 */
  var SEP = /\s*(?:->|→|[-—–,，])\s*|\s+/;

  /* ---------- 解析与建图 ---------- */

  function build(text, opt) {
    opt = opt || {};
    var directed = !!opt.directed, weighted = !!opt.weighted;
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var order = [], index = Object.create(null), adj = [];
    var edgeKeys = Object.create(null), edges = [], wmap = Object.create(null);
    var dup = 0, loops = 0, loopAt = Object.create(null);

    function vertex(name) {
      if (name.length > MAX_NAME) throw new Error('顶点名「' + name + '」超过 ' + MAX_NAME + ' 个字符，请改短些');
      if (!(name in index)) {
        if (order.length >= MAX_V) throw new Error('顶点超过 ' + MAX_V + ' 个的上限，请缩小规模');
        index[name] = order.length; order.push(name); adj.push([]);
      }
      return index[name];
    }

    for (var li = 0; li < lines.length; li++) {
      var line = lines[li].trim();
      if (!line) continue;
      var raw = line.split(SEP);
      /* 逗号后的负权重（如 甲,乙,-3）会被短横线拆成空段，这里合并回去 */
      if (weighted && raw.length === 4 && raw[2] === '' && raw[3] !== '') raw = [raw[0], raw[1], '-' + raw[3]];
      if (raw.length !== 1 && raw.some(function (f) { return !f; })) {
        throw new Error('第 ' + (li + 1) + ' 行「' + line + '」有空段：分隔符只写一个，顶点名中也不能含分隔符');
      }
      if (raw.length === 1) { vertex(raw[0]); continue; } /* 孤立点 */
      var want = weighted ? 3 : 2;
      if (raw.length !== want) {
        var form = weighted ? '顶点-顶点-权重（如 甲-乙-6）' : '顶点-顶点（如 甲-乙）';
        throw new Error('第 ' + (li + 1) + ' 行「' + line + '」应为 ' + form + '；孤立点单独一行只写名称');
      }
      var a = vertex(raw[0]), b = vertex(raw[1]), w = 1;
      if (weighted) {
        w = Number(raw[2]);
        if (!isFinite(w)) throw new Error('第 ' + (li + 1) + ' 行的权重「' + raw[2] + '」不是有效数字');
        if (opt.minWeight !== undefined && w < opt.minWeight) {
          throw new Error('第 ' + (li + 1) + ' 行的权重 ' + w + ' 小于 ' + opt.minWeight + '，本工具要求权重不小于 ' + opt.minWeight);
        }
      }
      var key = directed ? a + ',' + b : (a < b ? a + ',' + b : b + ',' + a);
      if (key in edgeKeys) { dup++; continue; } /* 重复边 */
      if (edges.length >= MAX_E) throw new Error('边超过 ' + MAX_E + ' 条的上限，请缩小规模');
      edgeKeys[key] = true;
      edges.push([a, b, w]);
      wmap[key] = w;
      adj[a].push(b);
      if (!directed) adj[b].push(a);
      if (a === b) { loops++; loopAt[a] = true; } /* 自环 */
    }
    if (!order.length) throw new Error('请输入边列表：每行一条（如 甲-乙）；孤立点单独一行只写名称');

    return {
      n: order.length, order: order, index: index, adj: adj, edges: edges,
      directed: directed, weighted: weighted, dup: dup, loops: loops, loopAt: loopAt,
      w: function (u, v) { return wmap[directed ? u + ',' + v : (u < v ? u + ',' + v : v + ',' + u)]; }
    };
  }

  /* 首行参数 + 空行 + 边列表 */
  function headed(text, count, label, example) {
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    var cut = -1;
    for (var i = 0; i < lines.length; i++) if (!lines[i].trim()) { cut = i; break; }
    if (cut !== 1) {
      throw new Error('请在第一行填写' + label + '（如 ' + example + '），第二行留空，之后每行一条边');
    }
    var fields = lines[0].split(/\s*[,，]\s*|\s+/);
    if (fields.length !== count || fields.some(function (f) { return !f; })) {
      throw new Error('第一行应填 ' + count + ' 项：' + label + '（如 ' + example + '）');
    }
    return { params: fields, body: lines.slice(2).join('\n') };
  }

  /* ---------- 通用辅助 ---------- */

  function dupNote(g) {
    return g.dup ? '（有 ' + g.dup + ' 条重复边被忽略，以首次出现为准）' : '';
  }
  function fmt(x) { return String(Math.round(x * 1e6) / 1e6); }
  function joinNames(g, ids) {
    return ids.map(function (i) { return g.order[i]; }).join('、');
  }
  function pathText(g, ids) {
    return ids.map(function (i) { return g.order[i]; }).join(' → ');
  }
  function cycleText(g, ids, sep) {
    if (ids.length === 1) return '「' + g.order[ids[0]] + '」自环';
    var s = sep || '-';
    return ids.map(function (i) { return g.order[i]; }).join(s) + s + g.order[ids[0]];
  }
  function vertexId(g, name, role) {
    if (!(name in g.index)) throw new Error(role + '「' + name + '」不在图中：请核对名称，或单独一行写该名称');
    return g.index[name];
  }

  /* ---------- 算法 ---------- */

  function components(g) {
    var seen = new Array(g.n).fill(false), list = [];
    for (var i = 0; i < g.n; i++) {
      if (seen[i]) continue;
      var comp = [], queue = [i]; seen[i] = true;
      for (var q = 0; q < queue.length; q++) {
        var u = queue[q]; comp.push(u);
        var nb = g.adj[u];
        for (var k = 0; k < nb.length; k++) if (!seen[nb[k]]) { seen[nb[k]] = true; queue.push(nb[k]); }
      }
      list.push(comp);
    }
    return list;
  }

  function bfs(g, s) {
    var dist = new Array(g.n).fill(-1), prev = new Array(g.n).fill(-1);
    dist[s] = 0;
    var queue = [s];
    for (var q = 0; q < queue.length; q++) {
      var u = queue[q], nb = g.adj[u];
      for (var k = 0; k < nb.length; k++) {
        var v = nb[k];
        if (dist[v] < 0) { dist[v] = dist[u] + 1; prev[v] = u; queue.push(v); }
      }
    }
    return { dist: dist, prev: prev };
  }

  function route(g, r, dst) {
    var ids = [], u = dst;
    while (u >= 0) { ids.push(u); u = r.prev[u]; }
    return ids.reverse();
  }

  function dijkstra(g, s) {
    var n = g.n, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
    dist[s] = 0;
    for (var round = 0; round < n; round++) {
      var u = -1, best = Infinity;
      for (var i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) break;
      done[u] = true;
      var nb = g.adj[u];
      for (var k = 0; k < nb.length; k++) {
        var v = nb[k], nd = dist[u] + g.w(u, v);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; }
      }
    }
    return { dist: dist, prev: prev };
  }

  function kruskal(g) {
    var ids = [];
    for (var i = 0; i < g.edges.length; i++) ids.push(i);
    ids.sort(function (x, y) { return g.edges[x][2] - g.edges[y][2] || x - y; });
    var parent = [];
    for (i = 0; i < g.n; i++) parent.push(i);
    function find(x) {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
      return x;
    }
    var picked = [], skipped = [];
    for (i = 0; i < ids.length; i++) {
      var e = g.edges[ids[i]], ra = find(e[0]), rb = find(e[1]);
      if (ra === rb) skipped.push(ids[i]);
      else { parent[ra] = rb; picked.push(ids[i]); }
    }
    return { picked: picked, skipped: skipped };
  }

  /* 有向图找一条环（三色标记），返回环上顶点序列或 null */
  function findCycle(g) {
    var color = new Array(g.n).fill(0), stack = [];
    function go(u) {
      color[u] = 1; stack.push(u);
      var nb = g.adj[u];
      for (var k = 0; k < nb.length; k++) {
        var v = nb[k];
        if (color[v] === 1) return stack.slice(stack.indexOf(v));
        if (color[v] === 0) { var c = go(v); if (c) return c; }
      }
      color[u] = 2; stack.pop();
      return null;
    }
    for (var i = 0; i < g.n; i++) if (!color[i]) { var c = go(i); if (c) return c; }
    return null;
  }

  /* Kosaraju 强连通分量 */
  function sccs(g) {
    var n = g.n, seen = new Array(n).fill(false), post = [];
    function dfs1(u) {
      seen[u] = true;
      var nb = g.adj[u];
      for (var k = 0; k < nb.length; k++) if (!seen[nb[k]]) dfs1(nb[k]);
      post.push(u);
    }
    for (var i = 0; i < n; i++) if (!seen[i]) dfs1(i);
    var radj = [];
    for (i = 0; i < n; i++) radj.push([]);
    for (i = 0; i < g.edges.length; i++) radj[g.edges[i][1]].push(g.edges[i][0]);
    var comp = new Array(n).fill(-1), cnt = 0;
    function dfs2(u, c) {
      comp[u] = c;
      var nb = radj[u];
      for (var k = 0; k < nb.length; k++) if (comp[nb[k]] < 0) dfs2(nb[k], c);
    }
    for (i = n - 1; i >= 0; i--) {
      var u = post[i];
      if (comp[u] < 0) dfs2(u, cnt++);
    }
    var list = [];
    for (i = 0; i < cnt; i++) list.push([]);
    for (i = 0; i < n; i++) list[comp[i]].push(i);
    return list;
  }

  /* 生成树上 a 到 b 的路径（并查集破环时用） */
  function treePath(adj, a, b) {
    var prev = new Array(adj.length).fill(-2); prev[a] = -1;
    var queue = [a];
    for (var q = 0; q < queue.length; q++) {
      var u = queue[q];
      if (u === b) break;
      for (var k = 0; k < adj[u].length; k++) {
        var v = adj[u][k];
        if (prev[v] === -2) { prev[v] = u; queue.push(v); }
      }
    }
    var ids = [], u = b;
    while (u >= 0) { ids.push(u); u = prev[u]; }
    return ids.reverse();
  }

  /* ---------- 一笔画（欧拉路径 / 回路） ---------- */

  function eulerInfo(g) {
    if (!g.edges.length) return { ok: false, why: '图中没有边，谈不上“一笔画”。' };
    var deg = [];
    for (var i = 0; i < g.n; i++) deg.push(g.adj[i].length);
    var comps = components(g), edgeComps = 0;
    for (var c = 0; c < comps.length; c++) {
      for (var j = 0; j < comps[c].length; j++) {
        if (deg[comps[c][j]] > 0) { edgeComps++; break; }
      }
    }
    if (edgeComps > 1) return { ok: false, why: '不能一笔画：含边的顶点分属 ' + edgeComps + ' 个连通分量。' };
    var odd = [];
    for (i = 0; i < g.n; i++) if (deg[i] % 2) odd.push(i);
    if (odd.length > 2) {
      return { ok: false, why: '不能一笔画：奇点有 ' + odd.length + ' 个（' + joinNames(g, odd) + '），最多只允许 2 个。' };
    }
    var start = odd.length ? odd[0] : -1;
    if (start < 0) for (i = 0; i < g.n; i++) if (deg[i] > 0) { start = i; break; }
    return { ok: true, circuit: !odd.length, odd: odd, start: start };
  }

  function eulerText(g) {
    var info = eulerInfo(g);
    if (!info.ok) return info.why;
    return info.circuit
      ? '可以一笔画成回路（欧拉回路）：奇点 0 个，从任一含边的顶点出发都能回到原点。'
      : '可以一笔画（欧拉路径）：奇点 2 个——' + joinNames(g, info.odd) + '，须从其中一个出发、到另一个结束。';
  }

  /* Hierholzer 找一条具体的欧拉路径 */
  function hierholzer(g, start) {
    var m = g.edges.length, inc = [];
    for (var i = 0; i < g.n; i++) inc.push([]);
    for (i = 0; i < m; i++) { inc[g.edges[i][0]].push(i); inc[g.edges[i][1]].push(i); }
    var used = new Array(m).fill(false), ptr = new Array(g.n).fill(0);
    var stack = [start], path = [];
    while (stack.length) {
      var u = stack[stack.length - 1], moved = false;
      while (ptr[u] < inc[u].length) {
        var eid = inc[u][ptr[u]++];
        if (used[eid]) continue;
        used[eid] = true;
        var e = g.edges[eid];
        stack.push(e[0] === u ? e[1] : e[0]);
        moved = true;
        break;
      }
      if (!moved) path.push(stack.pop());
    }
    path.reverse();
    var count = 0;
    for (i = 0; i < m; i++) if (used[i]) count++;
    return count === m ? path : null;
  }

  /* ---------- 15 个工具 ---------- */

  add('graph-adjacency', 'math', '无向邻接表',
    '无向图转邻接表：每行一条边（甲-乙，也可用逗号或空格分隔），单独一行只写顶点名表示孤立点，重复边自动去重',
    '甲-乙\n乙-丙\n甲-丁\n戊',
    { '生成': function (s) {
        var g = build(s);
        var out = [];
        for (var i = 0; i < g.n; i++) {
          var seen = Object.create(null), names = [];
          for (var k = 0; k < g.adj[i].length; k++) {
            var v = g.adj[i][k];
            if (v !== i && !seen[v]) { seen[v] = true; names.push(g.order[v]); }
          }
          var deg = g.adj[i].length;
          out.push(g.order[i] + '（度 ' + deg + '）：' + (names.length ? names.join('、') : (deg ? '仅自环' : '孤立点')) + (g.loopAt[i] ? '（含自环）' : ''));
        }
        out.push('共 ' + g.n + ' 个顶点、' + g.edges.length + ' 条边');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-digraph', 'math', '有向邻接表',
    '有向图转邻接表：每行一条有向边（甲→乙，也可写成 甲,乙），单独一行只写顶点名表示孤立点，重复边自动去重',
    '甲→乙\n乙→丙\n丙→甲\n甲→丁\n戊',
    { '生成': function (s) {
        var g = build(s, { directed: true });
        var indeg = new Array(g.n).fill(0), k;
        for (k = 0; k < g.edges.length; k++) indeg[g.edges[k][1]]++;
        var out = [];
        for (var i = 0; i < g.n; i++) {
          var names = [];
          for (k = 0; k < g.adj[i].length; k++) names.push(g.order[g.adj[i][k]]);
          var alone = !g.adj[i].length && !indeg[i];
          out.push(g.order[i] + '（出 ' + g.adj[i].length + ' / 入 ' + indeg[i] + '）：' + (alone ? '孤立点' : (names.length ? names.join('、') : '无出边')) + (g.loopAt[i] ? '（含自环）' : ''));
        }
        out.push('共 ' + g.n + ' 个顶点、' + g.edges.length + ' 条边');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-components', 'math', '连通分量',
    '无向图按连通性分组：每行一条边（甲-乙），单独一行只写孤立点；输出每个分量里的顶点',
    '甲-乙\n乙-丙\n丁\n戊-己',
    { '分组': function (s) {
        var g = build(s);
        var comps = components(g);
        var out = [];
        for (var i = 0; i < comps.length; i++) {
          out.push('分量 ' + (i + 1) + '（' + comps[i].length + ' 个顶点）：' + joinNames(g, comps[i]));
        }
        out.push(comps.length === 1 ? '图连通：全部 ' + g.n + ' 个顶点在同一分量' : '共 ' + comps.length + ' 个连通分量');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-reach', 'math', '有向图可达点',
    '第一行填起点，空一行后每行一条有向边（甲→乙），单独一行可写孤立点；输出从起点几步能到哪些点、哪些不可达',
    '甲\n\n甲→乙\n乙→丙\n丙→甲\n甲→丁\n戊',
    { '计算': function (s) {
        var h = headed(s, 1, '起点', '甲');
        var g = build(h.body, { directed: true });
        var src = vertexId(g, h.params[0], '起点');
        var r = bfs(g, src);
        var levels = [], reach = 0, i;
        for (i = 0; i < g.n; i++) {
          if (r.dist[i] < 0) continue;
          reach++;
          (levels[r.dist[i]] || (levels[r.dist[i]] = [])).push(i);
        }
        var out = ['从「' + g.order[src] + '」出发可达 ' + reach + ' 个点（含起点）：'];
        for (i = 0; i < levels.length; i++) out.push('  ' + i + ' 步：' + joinNames(g, levels[i]));
        var miss = [];
        for (i = 0; i < g.n; i++) if (r.dist[i] < 0) miss.push(g.order[i]);
        out.push(miss.length ? '不可达：' + miss.join('、') : '图中所有点均可达');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-shortest-path', 'math', '无权最短路',
    '第一行填 起点,终点，空一行后每行一条边（甲-乙），可写孤立点；BFS 求最少边数与具体路径',
    '甲,丁\n\n甲-乙\n乙-丁\n乙-丙\n丙-戊',
    { '最短路径': function (s) {
        var h = headed(s, 2, '起点,终点', '甲,丁');
        var g = build(h.body);
        var src = vertexId(g, h.params[0], '起点'), dst = vertexId(g, h.params[1], '终点');
        var r = bfs(g, src);
        if (r.dist[dst] < 0) return '「' + h.params[0] + '」到「' + h.params[1] + '」不可达' + (g.dup ? dupNote(g) : '');
        return h.params[0] + ' → ' + h.params[1] + '：' + r.dist[dst] + ' 步\n路径：' + pathText(g, route(g, r, dst)) + (g.dup ? '\n' + dupNote(g) : '');
      },
      '到各点距离': function (s) {
        var h = headed(s, 2, '起点,终点', '甲,丁');
        var g = build(h.body);
        var src = vertexId(g, h.params[0], '起点');
        var r = bfs(g, src);
        var out = [];
        for (var i = 0; i < g.n; i++) out.push(g.order[i] + '：' + (r.dist[i] < 0 ? '不可达' : r.dist[i] + ' 步'));
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-dijkstra', 'math', '带权最短路',
    '第一行填 起点,终点，空一行后每行一条 顶点-顶点-权重（如 甲-乙-6，权重不小于 0）；Dijkstra 求最短距离与路径',
    '甲,丁\n\n甲-乙-1\n乙-丁-2\n甲-丁-5\n乙-丙-4',
    { '最短路径': function (s) {
        var h = headed(s, 2, '起点,终点', '甲,丁');
        var g = build(h.body, { weighted: true, minWeight: 0 });
        var src = vertexId(g, h.params[0], '起点'), dst = vertexId(g, h.params[1], '终点');
        var r = dijkstra(g, src);
        if (r.dist[dst] === Infinity) return '「' + h.params[0] + '」到「' + h.params[1] + '」不可达' + (g.dup ? dupNote(g) : '');
        return h.params[0] + ' → ' + h.params[1] + '：最短距离 ' + fmt(r.dist[dst]) + '\n路径：' + pathText(g, route(g, r, dst)) + (g.dup ? '\n' + dupNote(g) : '');
      },
      '到各点距离': function (s) {
        var h = headed(s, 2, '起点,终点', '甲,丁');
        var g = build(h.body, { weighted: true, minWeight: 0 });
        var src = vertexId(g, h.params[0], '起点');
        var r = dijkstra(g, src);
        var out = [];
        for (var i = 0; i < g.n; i++) out.push(g.order[i] + '：' + (r.dist[i] === Infinity ? '不可达' : fmt(r.dist[i])));
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-mst', 'math', '最小生成树',
    '无向带权图：每行一条 顶点-顶点-权重（如 甲-乙-6）；Kruskal 挑总权重最小的连边方案，图不连通时给出生成森林',
    '甲-乙-4\n乙-丙-5\n甲-丙-2\n丙-丁-7\n戊-己-1',
    { '计算': function (s) {
        var g = build(s, { weighted: true });
        var r = kruskal(g);
        var total = 0, k;
        for (k = 0; k < r.picked.length; k++) total += g.edges[r.picked[k]][2];
        var trees = g.n - r.picked.length;
        var out;
        if (!g.edges.length) out = ['图中没有边：' + g.n + ' 个顶点均为孤立点，总权重 0'];
        else if (trees === 1) out = ['最小生成树总权重 ' + fmt(total) + '（' + r.picked.length + ' 条边）：'];
        else out = ['图不连通：最小生成森林共 ' + trees + ' 棵树，总权重 ' + fmt(total) + '（' + r.picked.length + ' 条边）：'];
        for (k = 0; k < r.picked.length; k++) {
          var e = g.edges[r.picked[k]];
          out.push('  ' + g.order[e[0]] + '-' + g.order[e[1]] + '（' + fmt(e[2]) + '）');
        }
        if (r.skipped.length) {
          var skip = [];
          for (k = 0; k < r.skipped.length; k++) {
            var e2 = g.edges[r.skipped[k]];
            skip.push(g.order[e2[0]] + '-' + g.order[e2[1]] + '（' + fmt(e2[2]) + '）');
          }
          out.push('成环跳过 ' + r.skipped.length + ' 条：' + skip.join('、'));
        }
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-tree', 'math', '树判断',
    '判断无向图是否为树（连通、无环、边数 = 顶点数 - 1）：每行一条边（甲-乙），单独一行可写孤立点',
    '甲-乙\n乙-丙\n丙-丁',
    { '判断': function (s) {
        var g = build(s), m = g.edges.length, verdict;
        if (g.loops) verdict = '不是树：图中存在自环';
        else if (g.n === 1) verdict = '是树：只有 1 个顶点、0 条边（平凡树）';
        else if (m > g.n - 1) verdict = '不是树：' + g.n + ' 个顶点却有 ' + m + ' 条边（多于 ' + (g.n - 1) + '），必有环';
        else if (m < g.n - 1) verdict = '不是树：' + g.n + ' 个顶点只有 ' + m + ' 条边（少于 ' + (g.n - 1) + '），不连通';
        else {
          var comps = components(g);
          verdict = comps.length === 1
            ? '是树：' + g.n + ' 个顶点、' + m + ' 条边，连通且无环'
            : '不是树：边数虽为 ' + m + '，但分成 ' + comps.length + ' 个连通分量，不连通且含环';
        }
        return verdict + '。' + (g.dup ? dupNote(g) : '');
      } });

  add('graph-bipartite', 'math', '二分图判断',
    '判断无向图能否二分（相邻顶点染成两色）：每行一条边（甲-乙），单独一行可写孤立点；成立时给出左右两部',
    '甲-乙\n乙-丙\n丙-丁',
    { '判断': function (s) {
        var g = build(s);
        var color = new Array(g.n).fill(-1), bad = null;
        for (var start = 0; start < g.n && !bad; start++) {
          if (color[start] >= 0) continue;
          color[start] = 0;
          var queue = [start];
          for (var q = 0; q < queue.length && !bad; q++) {
            var u = queue[q], nb = g.adj[u];
            for (var k = 0; k < nb.length; k++) {
              var v = nb[k];
              if (color[v] < 0) { color[v] = 1 - color[u]; queue.push(v); }
              else if (color[v] === color[u]) { bad = [u, v]; break; }
            }
          }
        }
        if (bad) return '不是二分图：边「' + g.order[bad[0]] + '-' + g.order[bad[1]] + '」两端同色，存在奇数环。' + (g.dup ? dupNote(g) : '');
        var left = [], right = [];
        for (var i = 0; i < g.n; i++) (color[i] ? right : left).push(i);
        var out = ['是二分图，可分为：', '左部：' + joinNames(g, left), '右部：' + joinNames(g, right)];
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-topological', 'math', '拓扑排序',
    '有向图拓扑排序（依赖顺序）：每行一条边（甲→乙），单独一行可写孤立点；有环时给出一条具体的环',
    '甲→乙\n甲→丙\n乙→丁\n丙→丁\n丁→戊',
    { '排序': function (s) {
        var g = build(s, { directed: true });
        var indeg = new Array(g.n).fill(0), k;
        for (k = 0; k < g.edges.length; k++) indeg[g.edges[k][1]]++;
        var queue = [];
        for (var i = 0; i < g.n; i++) if (!indeg[i]) queue.push(i);
        var seq = [], head = 0, unique = true;
        while (head < queue.length) {
          if (queue.length - head > 1) unique = false;
          var u = queue[head++];
          seq.push(u);
          var nb = g.adj[u];
          for (var j = 0; j < nb.length; j++) if (--indeg[nb[j]] === 0) queue.push(nb[j]);
        }
        if (seq.length < g.n) {
          var cyc = findCycle(g);
          return '有环，无法拓扑排序。环：' + (cyc ? cycleText(g, cyc, ' → ') : '未知');
        }
        var out = ['拓扑序：' + pathText(g, seq)];
        if (!unique) out.push('（入度同时为 0 的点不止一个，拓扑序不唯一，这里给出其中一种）');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-scc', 'math', '强连通分量',
    '有向图强连通分量（相互可达的顶点分组）：每行一条边（甲→乙），单独一行可写孤立点',
    '甲→乙\n乙→丙\n丙→甲\n丙→丁\n丁→戊\n戊→丁',
    { '分组': function (s) {
        var g = build(s, { directed: true });
        var list = sccs(g);
        var out = [];
        for (var i = 0; i < list.length; i++) {
          out.push('分量 ' + (i + 1) + '（' + list[i].length + ' 个顶点）：' + joinNames(g, list[i]));
        }
        out.push(list.length === 1 ? '整个图强连通' : '共 ' + list.length + ' 个强连通分量');
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-traverse', 'math', '图遍历（DFS/BFS）',
    '无向图遍历：第一行填起点，空一行后每行一条边（甲-乙）；给出深度优先与广度优先的访问顺序（近邻按输入顺序）',
    '甲\n\n甲-乙\n乙-丙\n甲-丁',
    { '深度优先': function (s) { return walk(s, true); },
      '广度优先': function (s) { return walk(s, false); } });

  function walk(s, depthFirst) {
    var h = headed(s, 1, '起点', '甲');
    var g = build(h.body);
    var src = vertexId(g, h.params[0], '起点');
    var seen = new Array(g.n).fill(false), seq = [];
    function go(u) {
      seen[u] = true; seq.push(u);
      var nb = g.adj[u];
      for (var k = 0; k < nb.length; k++) if (!seen[nb[k]]) go(nb[k]);
    }
    if (depthFirst) go(src);
    else {
      var queue = [src]; seen[src] = true;
      for (var q = 0; q < queue.length; q++) {
        var u = queue[q]; seq.push(u);
        var nb = g.adj[u];
        for (var k = 0; k < nb.length; k++) if (!seen[nb[k]]) { seen[nb[k]] = true; queue.push(nb[k]); }
      }
    }
    var out = [pathText(g, seq) + '（共 ' + seq.length + ' 个点）'];
    var miss = [];
    for (var i = 0; i < g.n; i++) if (!seen[i]) miss.push(g.order[i]);
    if (miss.length) out.push('未访问到：' + miss.join('、'));
    var note = dupNote(g); if (note) out.push(note);
    return out.join('\n');
  }

  add('graph-euler', 'math', '一笔画判断',
    '判断无向图能否一笔画（欧拉路径/回路）：每行一条边（甲-乙）；奇点 0 个可画成回路、2 个可画成路径，并可给出具体画法',
    '甲-乙\n乙-丙\n丙-甲\n甲-丁',
    { '判断': function (s) {
        var g = build(s);
        return eulerText(g) + (g.dup ? dupNote(g) : '');
      },
      '给出一种画法': function (s) {
        var g = build(s), info = eulerInfo(g);
        if (!info.ok) return eulerText(g);
        var ids = hierholzer(g, info.start);
        if (!ids) return eulerText(g);
        return '画法（' + (ids.length - 1) + ' 条边）：' + pathText(g, ids) + (g.dup ? '\n' + dupNote(g) : '');
      } });

  add('graph-coloring', 'math', '顶点着色',
    '无向图贪心着色（相邻不同色，按度数从大到小依次涂最小编号的颜色）：每行一条边（甲-乙）；颜色数不保证最少',
    '甲-乙\n乙-丙\n丙-甲\n甲-丁',
    { '着色': function (s) {
        var g = build(s);
        if (g.loops) throw new Error('图中有自环（顶点连自己），无法着色');
        var seq = [];
        for (var i = 0; i < g.n; i++) seq.push(i);
        seq.sort(function (a, b) { return g.adj[b].length - g.adj[a].length || a - b; });
        var color = new Array(g.n).fill(0), used = 0;
        for (i = 0; i < g.n; i++) {
          var u = seq[i], nb = g.adj[u], taken = Object.create(null);
          for (var k = 0; k < nb.length; k++) if (color[nb[k]]) taken[color[nb[k]]] = true;
          var c = 1;
          while (taken[c]) c++;
          color[u] = c;
          if (c > used) used = c;
        }
        var groups = [];
        for (i = 0; i < used; i++) groups.push([]);
        for (i = 0; i < g.n; i++) groups[color[i] - 1].push(i);
        var out = ['贪心着色用了 ' + used + ' 种颜色（不保证最少）：'];
        for (i = 0; i < used; i++) out.push('颜色 ' + (i + 1) + '：' + joinNames(g, groups[i]));
        var note = dupNote(g); if (note) out.push(note);
        return out.join('\n');
      } });

  add('graph-cycle', 'math', '无向环检测',
    '检测无向图是否有环：每行一条边（甲-乙），单独一行可写孤立点；有环时给出一个具体的环',
    '甲-乙\n乙-丙\n丙-甲\n甲-丁',
    { '检测': function (s) {
        var g = build(s);
        var parent = [];
        for (var i = 0; i < g.n; i++) parent.push(i);
        function find(x) {
          while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
          return x;
        }
        var tree = [];
        for (i = 0; i < g.n; i++) tree.push([]);
        for (i = 0; i < g.edges.length; i++) {
          var e = g.edges[i], ra = find(e[0]), rb = find(e[1]);
          if (ra === rb) {
            var ids = e[0] === e[1] ? [e[0]] : treePath(tree, e[0], e[1]);
            return '有环：' + cycleText(g, ids) + '。' + (g.dup ? dupNote(g) : '');
          }
          parent[ra] = rb;
          tree[e[0]].push(e[1]); tree[e[1]].push(e[0]);
        }
        var comps = components(g);
        return '无环：整个图是森林（' + comps.length + ' 棵树' + (g.edges.length ? '' : '，均为孤立点') + '）。' + (g.dup ? dupNote(g) : '');
      } });
})();
