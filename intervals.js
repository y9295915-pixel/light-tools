/* intervals.js - 15 个数值闭区间处理工具（math）
 * 注册方式与 json-utils.js 一致：依赖全局 add(id, 分类, 名称, 说明, 示例, {动作: 函数})。
 * 全部注册到 math 分类，id 前缀 iv-；纯数值计算，无网络、无 DOM。
 * 直接运行 node intervals.js 执行内置自测。
 *
 * 端点约定：每行一个闭区间「起,止」，起 ≤ 止（相等表示单点）；数值须为有限数且 |值| ≤ 1e15；
 * 全角逗号、顿号、分号自动归一为英文逗号；输出一律按起点升序。
 * 「相触」指前一区间止点等于后一区间起点（如 [1,2] 与 [2,3]）：
 *   合并、差集、补集、对称差、覆盖判断把相触视为相连；
 *   深度、冲突、调度、分组把相触视为不冲突（接力可共存）；
 *   交集保留相触的单点；
 *   差集、补集用圆括号标出排除的端点。
 *
 * 规模限制：每组最多 1000 行区间；冲突最多列出 10000 对；查询点最多 100 个；等分最多 1000 份。
 * 避开已有工具：日期区间交集（calendar.js）、SRT 时间轴重叠（captions.js）、列表集合运算（sets.js）。
 */
;(()=>{
  'use strict'
  const local={}
  const add=typeof globalThis.add==='function'?globalThis.add:function(id,cat,name,desc,sample,actions){local[id]=actions}

  const MAX_IV=1000,MAX_PAIRS=10000,MAX_POINTS=100,MAX_SPLIT=1000,LIM=1e15
  const NUM=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/
  const fail=m=>{throw Error(m)}

  function fmt(v){
    if(!Number.isFinite(v))fail('结果超出计算范围')
    if(Object.is(v,-0))v=0
    return String(Number(v.toFixed(6)))
  }
  function num(tok,label){
    if(!NUM.test(tok))fail(label+'不是有效数字：'+tok)
    const v=Number(tok)
    if(!(Math.abs(v)<=LIM))fail(label+'绝对值不能超过 1e15')
    return v
  }
  function iv(line,label){
    const parts=String(line).replace(/[，、;；]/g,',').split(',')
    if(parts.length!==2)fail(label+'应写成「起,止」两个数字')
    const s=num(parts[0].trim(),label+'起点'),e=num(parts[1].trim(),label+'终点')
    if(e<s)fail(label+'终点不得早于起点')
    return [s,e]
  }
  const splitLines=s=>String(s).replace(/^\uFEFF/,'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean)
  function parseLines(lines,label){
    if(!lines.length)fail(label+'至少需要一行「起,止」')
    if(lines.length>MAX_IV)fail(label+'最多 '+MAX_IV+' 行区间，当前 '+lines.length+' 行')
    return lines.map((l,i)=>iv(l,label+'第 '+(i+1)+' 行'))
  }
  const one=s=>parseLines(splitLines(s),'区间')
  function two(s){
    const rows=String(s).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n')
    const gs=[[],[]]
    let g=0,closed=false
    for(const r of rows){
      const t=r.trim()
      if(!t){if(gs[0].length){g=1;if(gs[1].length)closed=true}continue}
      if(closed)fail('最多两组区间，请只用一个空行分隔')
      gs[g].push(t)
    }
    if(!gs[0].length||!gs[1].length)fail('请用空行分隔两组区间，每组至少一行「起,止」')
    return gs
  }
  function headBody(s,label){
    const t=String(s).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
    const i=t.indexOf('\n')
    if(i<0)fail('首行请填写'+label+'，后续每行一个区间')
    const head=t.slice(0,i).trim(),body=t.slice(i+1)
    if(!head)fail('首行请填写'+label)
    return [head,body]
  }
  const pairGroups=(s,names)=>two(s).map((g,i)=>norm(parseLines(g,names[i])))

  /* 合并：相触即相连 */
  function norm(ivs){
    const a=ivs.slice().sort((x,y)=>x[0]-y[0]||x[1]-y[1])
    const out=[]
    for(const [s,e] of a){
      const t=out[out.length-1]
      if(t&&s<=t[1]){if(e>t[1])t[1]=e}
      else out.push([s,e])
    }
    return out
  }
  /* 交集：闭区间相触保留单点 */
  function inter(a,b){
    const out=[];let i=0,j=0
    while(i<a.length&&j<b.length){
      const s=Math.max(a[i][0],b[j][0]),e=Math.min(a[i][1],b[j][1])
      if(e>=s)out.push([s,e])
      if(a[i][1]<b[j][1])i++
      else if(a[i][1]>b[j][1])j++
      else{i++;j++}
    }
    return out
  }
  // 两个附加标记分别表示左、右端点是否排除。
  function subtract(a,b){
    const out=[]
    for(const [s,e] of a){
      let cur=s,open=false
      for(const [bs,be] of b){
        if(be<cur)continue
        if(bs>e)break
        if(bs>cur)out.push([cur,bs,open,true])
        cur=be
        open=true
        if(cur>=e)break
      }
      if(cur<e||(!open&&cur===e))out.push([cur,e,open,false])
    }
    return out
  }
  const total=ivs=>ivs.reduce((sum,[a,b])=>sum+(b-a),0)
  const seg=([a,b,left,right])=>left||right?(left?'(':'[')+fmt(a)+', '+fmt(b)+(right?')':']'):a===b?fmt(a)+'（单点）':fmt(a)+' 至 '+fmt(b)
  const list=ivs=>ivs.map(seg).join('\n')

  /* 1. 区间合并 */
  add('iv-merge','math','区间合并','每行一个闭区间「起,止」（起 ≤ 止）。把互相重叠或端点相触的区间连成一段（相触即相连，如 [1,2] 与 [2,3] 合为 [1,3]），输出按起点升序，附行数与覆盖总长','9,10\n9.5,11\n13,14\n13.5,14.5\n16,16',{
    '合并':s=>{
      const rows=splitLines(s),m=norm(parseLines(rows,'区间'))
      return list(m)+'\n'+rows.length+' 行合并为 '+m.length+' 段，覆盖总长 '+fmt(total(m))
    }
  })

  /* 2. 区间交集 */
  add('iv-intersect','math','区间交集','空行分隔两组区间，每行「起,止」。输出两组都覆盖的段，保留相触的单点','9,12\n13,15\n\n10,14\n15,17',{
    '相交':s=>{
      const [A,B]=pairGroups(s,['第一组','第二组'])
      const r=inter(A,B)
      return r.length?list(r)+'\n交集 '+r.length+' 段，总长 '+fmt(total(r)):'（交集为空）'
    }
  })

  /* 3. 区间差集 */
  add('iv-difference','math','区间差集','空行分隔两组区间，每行「起,止」。输出第一组减去第二组的剩余段；圆括号表示端点不包含在内','9,17\n\n9.5,10.5\n13,14',{
    '求差':s=>{
      const [A,B]=pairGroups(s,['第一组','第二组'])
      const r=subtract(A,B)
      return r.length?list(r)+'\n差集 '+r.length+' 段，总长 '+fmt(total(r)):'（差集为空）'
    }
  })

  /* 4. 区间对称差 */
  add('iv-symmetric','math','区间对称差','空行分隔两组区间，每行「起,止」。输出只被其中一组覆盖的段，共同端点排除','1,4\n6,8\n\n3,7',{
    '对称差':s=>{
      const [A,B]=pairGroups(s,['第一组','第二组'])
      const r=subtract(A,B).concat(subtract(B,A)).sort((x,y)=>x[0]-y[0])
      return r.length?list(r)+'\n对称差 '+r.length+' 段，总长 '+fmt(total(r)):'（对称差为空）'
    }
  })

  /* 5. 区间补集 */
  add('iv-complement','math','区间补集','首行填全集「起,止」（起 < 止），后续每行一个已覆盖区间。输出全集内未被覆盖的段，全集外的部分自动忽略；圆括号表示排除端点','0,24\n0,8\n12,12.5\n20,24',{
    '求补集':s=>{
      const [head,body]=headBody(s,'全集')
      const U=iv(head,'全集')
      if(!(U[0]<U[1]))fail('全集起须小于止')
      const r=subtract([U],norm(parseLines(splitLines(body),'区间')))
      return r.length?list(r)+'\n全集内剩余 '+r.length+' 段，总长 '+fmt(total(r)):'（全集被完全覆盖）'
    }
  })

  /* 6. 覆盖统计 */
  add('iv-cover','math','覆盖统计','首行填全集「起,止」（起 < 止），后续每行区间。统计全集内的覆盖段、覆盖总长与占比、空隙总长，以及全集外被忽略的长度','0,10\n1,3\n2,5\n8,9\n9,20',{
    '统计':s=>{
      const [head,body]=headBody(s,'全集')
      const U=iv(head,'全集')
      if(!(U[0]<U[1]))fail('全集起须小于止')
      const m=norm(parseLines(splitLines(body),'区间'))
      let covered=0,outside=0
      const inside=[]
      for(const [a,b] of m){
        const lo=Math.max(a,U[0]),hi=Math.min(b,U[1])
        if(hi>lo){covered+=hi-lo;inside.push([lo,hi])}
        if(a<U[0])outside+=Math.min(b,U[0])-a
        if(b>U[1])outside+=b-Math.max(a,U[1])
      }
      const span=U[1]-U[0]
      return [
        inside.length?'覆盖段（全集内，按起点升序）：\n'+list(inside):'全集内没有覆盖',
        '覆盖总长 '+fmt(covered)+'，占全集 '+fmt(span)+' 的 '+(covered/span*100).toFixed(2)+'%',
        '空隙总长 '+fmt(span-covered)+'，全集外忽略 '+fmt(outside)
      ].join('\n')
    }
  })

  /* 7. 空隙定位 */
  add('iv-gaps','math','空隙定位','每行一个闭区间。合并后列出相邻覆盖段之间的空隙（不含首尾外侧），附每处长度与合计；相触视为无缝','8,9.5\n10,12\n12,14\n15,16',{
    '找空隙':s=>{
      const m=norm(one(s))
      if(m.length<2)return '合并后仅 '+m.length+' 段覆盖，没有空隙'
      const gaps=[]
      for(let i=1;i<m.length;i++)gaps.push([m[i-1][1],m[i][0]])
      const sum=gaps.reduce((t,[a,b])=>t+(b-a),0)
      return gaps.map(([a,b])=>fmt(a)+' 至 '+fmt(b)+'（长 '+fmt(b-a)+'）').join('\n')
        +'\n共 '+gaps.length+' 处空隙，合计 '+fmt(sum)
    }
  })

  /* 8. 重叠深度 */
  add('iv-depth','math','重叠深度','每行一个闭区间。扫描线求同时重叠的最大层数与最深区段，并给出各层的覆盖总长；相触不叠加（[1,2] 与 [2,3] 深度仍为 1），单点区间不增加深度','8,9.5\n9,10\n9.5,11\n13,14',{
    '算深度':s=>{
      const ivs=one(s),ev=[]
      for(const [a,b] of ivs)if(a<b)ev.push([a,1],[b,-1])
      if(!ev.length)fail('请至少输入一个长度大于 0 的区间')
      ev.sort((x,y)=>x[0]-y[0]||x[1]-y[1])
      const runs=[];let d=0,prev=null
      for(const [x,t] of ev){
        if(prev!==null&&x>prev&&d>0)runs.push([prev,x,d])
        d+=t;prev=x
      }
      let max=0
      for(const r of runs)if(r[2]>max)max=r[2]
      const at=[]
      for(let k=1;k<=max;k++){
        let sum=0
        for(const [a,b,d2] of runs)if(d2>=k)sum+=b-a
        at.push('至少 '+k+' 层：覆盖长 '+fmt(sum))
      }
      if(max===1)return '最大重叠深度：1（区间互不重叠或仅相触）\n'+at.join('；')
      const peaks=[];let cur=null
      for(const [a,b,d2] of runs){
        if(d2===max){
          if(cur&&a<=cur[1]){if(b>cur[1])cur[1]=b}
          else{if(cur)peaks.push(cur);cur=[a,b]}
        }else if(cur){peaks.push(cur);cur=null}
      }
      if(cur)peaks.push(cur)
      return '最大重叠深度：'+max+'\n最深区段（合计长 '+fmt(total(peaks))+'）：\n'
        +list(peaks)+'\n'+at.join('；')
    }
  })

  /* 9. 冲突检测 */
  function conflicts(s,touch){
    const ivs=one(s).map((r,i)=>({r,i:i+1}))
    ivs.sort((x,y)=>x.r[0]-y.r[0]||x.r[1]-y.r[1]||x.i-y.i)
    const found=[]
    for(let i=0;i<ivs.length;i++){
      const A=ivs[i]
      for(let j=i+1;j<ivs.length;j++){
        const B=ivs[j]
        if(touch?B.r[0]>A.r[1]:B.r[0]>=A.r[1])break
        const o=Math.min(A.r[1],B.r[1])-B.r[0]
        if(touch?o>=0:o>0)found.push([A,B,o])
        if(found.length>MAX_PAIRS)fail('冲突超过 '+MAX_PAIRS+' 对，请分段检查')
      }
    }
    if(!found.length)return touch?'未发现冲突（含相触）':'未发现重叠冲突'
    return '发现 '+found.length+' 处'+(touch?'冲突（含相触）':'重叠冲突')+'：\n'+found.map(([A,B,o])=>{
      const p=A.i<B.i?A:B,q=A.i<B.i?B:A
      const lo=Math.max(A.r[0],B.r[0]),hi=Math.min(A.r[1],B.r[1])
      return '第 '+p.i+' 行（'+seg(p.r)+'）与第 '+q.i+' 行（'+seg(q.r)+'）'
        +(o>0?'重叠 '+fmt(o)+'（'+fmt(lo)+' 至 '+fmt(hi)+'）':'端点相触于 '+fmt(lo))
    }).join('\n')
  }
  add('iv-conflict','math','冲突检测','每行一个闭区间，按输入行号报告两两冲突。默认只报公共长度大于 0 的重叠；另一动作把端点相触也算冲突','9,10\n9.5,11\n13,14\n14,15.5',{
    '重叠冲突':s=>conflicts(s,false),
    '相触也算':s=>conflicts(s,true)
  })

  /* 10. 最大不重叠调度 */
  const rowsOf=s=>one(s).map((r,i)=>({s:r[0],e:r[1],i:i+1}))
  const tail=drop=>drop.length?'\n舍弃：第 '+drop.map(t=>t.i).join('、')+' 行':''
  add('iv-schedule','math','最大不重叠调度','每行一个闭区间（任务起止）。默认按最早结束贪心选出数量最多的互不重叠组合（相触可接力，如 [1,2] 与 [2,3] 可同选）；另一动作用动态规划改选总时长最长的组合','9,12\n10,11\n11.5,14\n12,13',{
    '最多数量':s=>{
      const a=rowsOf(s).sort((x,y)=>x.e-y.e||x.s-y.s||x.i-y.i)
      const pick=[],drop=[];let last=-Infinity
      for(const t of a){
        if(t.s>=last){pick.push(t);last=t.e}
        else drop.push(t)
      }
      drop.sort((x,y)=>x.i-y.i)
      return '最多数量：可选 '+pick.length+' 个，合计时长 '+fmt(total(pick.map(t=>[t.s,t.e])))
        +'\n'+pick.map(t=>'第 '+t.i+' 行：'+fmt(t.s)+' 至 '+fmt(t.e)).join('\n')+tail(drop)
    },
    '最长总时长':s=>{
      const a=rowsOf(s).sort((x,y)=>x.e-y.e||x.s-y.s||x.i-y.i)
      const n=a.length,dp=[0],pk=[0],tk=[false]
      for(let k=1;k<=n;k++){
        const t=a[k-1]
        let p=0
        while(p<k-1&&a[p].e<=t.s)p++
        const cand=dp[p]+(t.e-t.s)
        if(cand>dp[k-1]){dp[k]=cand;tk[k]=true}
        else{dp[k]=dp[k-1];tk[k]=false}
        pk[k]=p
      }
      const pick=[];let k=n
      while(k>0){
        if(tk[k]){pick.push(a[k-1]);k=pk[k]}
        else k--
      }
      pick.reverse()
      const drop=a.filter(t=>!pick.includes(t)).sort((x,y)=>x.i-y.i)
      return '最长总时长：'+pick.length+' 个区间，合计 '+fmt(total(pick.map(t=>[t.s,t.e])))
        +'\n'+pick.map(t=>'第 '+t.i+' 行：'+fmt(t.s)+' 至 '+fmt(t.e)).join('\n')+tail(drop)
    }
  })

  /* 11. 最少并行分组 */
  add('iv-pack','math','最少并行分组','每行一个闭区间（需同时占用的时段）。分到最少的组使组内互不重叠、相触可同组接力；组数即最少并行资源数，等于最大同时重叠层数','9,10.5\n10,11.5\n11,12\n9.5,10',{
    '分组':s=>{
      const a=rowsOf(s).sort((x,y)=>x.s-y.s||x.e-y.e||x.i-y.i)
      const groups=[]
      for(const t of a){
        let g=null
        for(const G of groups)if(G.last<=t.s){g=G;break}
        if(!g){g={last:-Infinity,items:[]};groups.push(g)}
        g.items.push(t);g.last=t.e
      }
      return '最少 '+groups.length+' 组：\n'+groups.map((G,gi)=>
        '组 '+(gi+1)+'：'+G.items.map(t=>'第 '+t.i+' 行（'+seg([t.s,t.e])+'）').join('、')
      ).join('\n')
    }
  })

  /* 12. 区间裁剪 */
  add('iv-clip','math','区间裁剪','首行填窗口「起,止」（起 < 止），后续每行区间。逐行裁剪到窗口内：越界截断、完全在窗外的行删除、相触与单点保留，按输入行号输出','10,20\n8,12\n14,14\n18,25\n30,35',{
    '裁剪':s=>{
      const [head,body]=headBody(s,'窗口')
      const W=iv(head,'窗口')
      if(!(W[0]<W[1]))fail('窗口起须小于止')
      const ivs=parseLines(splitLines(body),'区间')
      const out=[],drop=[]
      ivs.forEach((r,i)=>{
        const lo=Math.max(r[0],W[0]),hi=Math.min(r[1],W[1])
        if(lo<=hi)out.push('第 '+(i+1)+' 行：'+seg([lo,hi]))
        else drop.push(i+1)
      })
      if(!out.length)fail('窗口内没有剩余区间')
      return out.join('\n')+'\n保留 '+out.length+' 行'
        +(drop.length?'，删除 '+drop.length+' 行（第 '+drop.join('、')+' 行）':'')
    }
  })

  /* 13. 区间等分 */
  function splitIv(s,full){
    const parts=String(s).replace(/^\uFEFF/,'').replace(/[，、;；]/g,',').split(',')
    if(parts.length!==3)fail('应写成「起,止,份数」')
    const a=num(parts[0].trim(),'起点'),b=num(parts[1].trim(),'终点')
    const n=num(parts[2].trim(),'份数')
    if(!(a<b))fail('起点须小于终点')
    if(!Number.isInteger(n)||n<1||n>MAX_SPLIT)fail('份数须为 1 至 '+MAX_SPLIT+' 的整数')
    const w=(b-a)/n
    if(!full){
      const cuts=[]
      for(let k=1;k<n;k++)cuts.push(fmt(a+k*w))
      return cuts.length?cuts.join('、'):'（1 份没有切分点）'
    }
    const segs=[]
    for(let k=0;k<n;k++)segs.push((k+1)+'. '+fmt(a+k*w)+' 至 '+fmt(k===n-1?b:a+(k+1)*w))
    return '每段长 '+fmt(w)+'：\n'+segs.join('\n')
  }
  add('iv-split','math','区间等分','单行输入 起,止,份数（起 < 止，份数 1 至 1000）。把闭区间等分逐段列出；另一动作只列内部切分点','0,10,4',{
    '分段列出':s=>splitIv(s,true),
    '只列切分点':s=>splitIv(s,false)
  })

  /* 14. 点覆盖查询 */
  add('iv-point','math','点覆盖查询','首行填查询点（逗号分隔，最多 100 个），后续每行一个闭区间。逐点输出被多少个区间覆盖（闭区间含端点）及所在行号','9.5,10,15\n8,9.5\n9.5,13\n12,14',{
    '查询':s=>{
      const [head,body]=headBody(s,'查询点')
      const pts=head.replace(/[，、;；]/g,',').split(',').map((x,i)=>num(x.trim(),'第 '+(i+1)+' 个查询点'))
      if(!pts.length)fail('请至少填写一个查询点')
      if(pts.length>MAX_POINTS)fail('查询点最多 '+MAX_POINTS+' 个，当前 '+pts.length+' 个')
      const ivs=parseLines(splitLines(body),'区间')
      return pts.map(p=>{
        const hit=[]
        ivs.forEach((r,i)=>{if(r[0]<=p&&p<=r[1])hit.push(i+1)})
        return fmt(p)+'：'+(hit.length?'被 '+hit.length+' 个区间覆盖（第 '+hit.join('、')+' 行）':'未被覆盖')
      }).join('\n')
    }
  })

  /* 15. 覆盖包含判断 */
  add('iv-cover-check','math','覆盖包含判断','空行分隔两组区间。判断第一组是否全部落在第二组的并集内（相触视为已覆盖）；不满足时列出第一组未覆盖的剩余段','9,12\n13,15\n\n9.5,12\n14,15',{
    '判断':s=>{
      const [A,B]=pairGroups(s,['第一组','第二组'])
      const left=subtract(A,B)
      return left.length?'否：第一组有 '+left.length+' 段未被覆盖：\n'+list(left)+'\n未覆盖总长 '+fmt(total(left))
        :'是：第一组全部被第二组覆盖'
    }
  })

  /* ---------- Node 自测（node intervals.js） ---------- */

  function selfTest(){
    const ids=Object.keys(local)
    if(ids.length!==15)fail('应注册 15 个工具，实际 '+ids.length+' 个：'+ids.join('、'))
    for(const id of ids)if(!id.startsWith('iv-'))fail('工具 id 应使用 iv- 前缀：'+id)
    let passed=0,failed=0
    function run(id,action,input){
      if(!local[id])fail('未注册工具：'+id)
      const fn=local[id][action]
      if(typeof fn!=='function')fail('未注册动作：'+id+' / '+action)
      return fn(input)
    }
    function expect(id,action,input,expected){
      try{
        const actual=run(id,action,input)
        if(actual===expected){passed++;return}
        failed++
        console.error('失败 '+id+' / '+action+'("'+input+'")：期望 '+expected+'，实际 '+actual)
      }catch(e){failed++;console.error('失败 '+id+' / '+action+'("'+input+'")：意外抛错 '+e.message)}
    }
    function expectThrow(id,action,input,pattern){
      try{
        run(id,action,input)
        failed++
        console.error('失败 '+id+' / '+action+'("'+input+'")：应当抛错但没有')
      }catch(e){
        if(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)&&(!pattern||pattern.test(e.message))){passed++;return}
        failed++
        console.error('失败 '+id+' / '+action+'("'+input+'")：错误信息不符合预期 '+(e&&e.message))
      }
    }

    /* 正常输出 */
    expect('iv-merge','合并','9,10\n9.5,11\n13,14\n13.5,14.5\n16,16','9 至 11\n13 至 14.5\n16（单点）\n5 行合并为 3 段，覆盖总长 3.5')
    expect('iv-merge','合并','1,2','1 至 2\n1 行合并为 1 段，覆盖总长 1')
    expect('iv-merge','合并','-5,-3\n-4,-1\n2,3','-5 至 -1\n2 至 3\n3 行合并为 2 段，覆盖总长 5')
    expect('iv-intersect','相交','9,12\n13,15\n\n10,14\n15,17','10 至 12\n13 至 14\n15（单点）\n交集 3 段，总长 3')
    expect('iv-intersect','相交','1,2\n\n3,4','（交集为空）')
    expect('iv-intersect','相交','5,5\n\n5,7','5（单点）\n交集 1 段，总长 0')
    expect('iv-difference','求差','9,17\n\n9.5,10.5\n13,14','[9, 9.5)\n(10.5, 13)\n(14, 17]\n差集 3 段，总长 6')
    expect('iv-difference','求差','0,10\n\n5,5','[0, 5)\n(5, 10]\n差集 2 段，总长 10')
    expect('iv-difference','求差','1,2\n\n0,3','（差集为空）')
    expect('iv-symmetric','对称差','1,4\n6,8\n\n3,7','[1, 3)\n(4, 6)\n(7, 8]\n对称差 3 段，总长 5')
    expect('iv-complement','求补集','0,24\n0,8\n12,12.5\n20,24','(8, 12)\n(12.5, 20)\n全集内剩余 2 段，总长 11.5')
    expect('iv-complement','求补集','0,10\n0,4\n4,10','（全集被完全覆盖）')
    expect('iv-complement','求补集','0,10\n-5,-2\n5,6','[0, 5)\n(6, 10]\n全集内剩余 2 段，总长 9')
    expect('iv-cover','统计','0,10\n1,3\n2,5\n8,9\n9,20','覆盖段（全集内，按起点升序）：\n1 至 5\n8 至 10\n覆盖总长 6，占全集 10 的 60.00%\n空隙总长 4，全集外忽略 10')
    expect('iv-cover','统计','0,10\n-5,-2\n12,15','全集内没有覆盖\n覆盖总长 0，占全集 10 的 0.00%\n空隙总长 10，全集外忽略 6')
    expect('iv-gaps','找空隙','8,9.5\n10,12\n12,14\n15,16','9.5 至 10（长 0.5）\n14 至 15（长 1）\n共 2 处空隙，合计 1.5')
    expect('iv-gaps','找空隙','1,5','合并后仅 1 段覆盖，没有空隙')
    expect('iv-depth','算深度','8,9.5\n9,10\n9.5,11\n13,14','最大重叠深度：2\n最深区段（合计长 1）：\n9 至 10\n至少 1 层：覆盖长 4；至少 2 层：覆盖长 1')
    expect('iv-depth','算深度','1,2\n3,4','最大重叠深度：1（区间互不重叠或仅相触）\n至少 1 层：覆盖长 2')
    expect('iv-depth','算深度','1,2\n2,3','最大重叠深度：1（区间互不重叠或仅相触）\n至少 1 层：覆盖长 2')
    expect('iv-conflict','重叠冲突','9,10\n9.5,11\n13,14\n14,15.5','发现 1 处重叠冲突：\n第 1 行（9 至 10）与第 2 行（9.5 至 11）重叠 0.5（9.5 至 10）')
    expect('iv-conflict','相触也算','9,10\n9.5,11\n13,14\n14,15.5','发现 2 处冲突（含相触）：\n第 1 行（9 至 10）与第 2 行（9.5 至 11）重叠 0.5（9.5 至 10）\n第 3 行（13 至 14）与第 4 行（14 至 15.5）端点相触于 14')
    expect('iv-conflict','重叠冲突','1,2\n5,6','未发现重叠冲突')
    expect('iv-conflict','重叠冲突','13,14\n9,13.5','发现 1 处重叠冲突：\n第 1 行（13 至 14）与第 2 行（9 至 13.5）重叠 0.5（13 至 13.5）')
    expect('iv-schedule','最多数量','9,12\n10,11\n11.5,14\n12,13','最多数量：可选 2 个，合计时长 2\n第 2 行：10 至 11\n第 4 行：12 至 13\n舍弃：第 1、3 行')
    expect('iv-schedule','最长总时长','9,12\n10,11\n11.5,14\n12,13','最长总时长：2 个区间，合计 4\n第 1 行：9 至 12\n第 4 行：12 至 13\n舍弃：第 2、3 行')
    expect('iv-schedule','最多数量','5,6','最多数量：可选 1 个，合计时长 1\n第 1 行：5 至 6')
    expect('iv-pack','分组','9,10.5\n10,11.5\n11,12\n9.5,10','最少 2 组：\n组 1：第 1 行（9 至 10.5）、第 3 行（11 至 12）\n组 2：第 4 行（9.5 至 10）、第 2 行（10 至 11.5）')
    expect('iv-pack','分组','1,2\n3,4','最少 1 组：\n组 1：第 1 行（1 至 2）、第 2 行（3 至 4）')
    expect('iv-clip','裁剪','10,20\n8,12\n14,14\n18,25\n30,35','第 1 行：10 至 12\n第 2 行：14（单点）\n第 3 行：18 至 20\n保留 3 行，删除 1 行（第 4 行）')
    expect('iv-clip','裁剪','10,20\n20,21','第 1 行：20（单点）\n保留 1 行')
    expect('iv-split','分段列出','0,10,4','每段长 2.5：\n1. 0 至 2.5\n2. 2.5 至 5\n3. 5 至 7.5\n4. 7.5 至 10')
    expect('iv-split','只列切分点','0,10,4','2.5、5、7.5')
    expect('iv-split','分段列出','0,10,3','每段长 3.333333：\n1. 0 至 3.333333\n2. 3.333333 至 6.666667\n3. 6.666667 至 10')
    expect('iv-split','只列切分点','0,10,1','（1 份没有切分点）')
    expect('iv-point','查询','9.5,10,15\n8,9.5\n9.5,13\n12,14','9.5：被 2 个区间覆盖（第 1、2 行）\n10：被 1 个区间覆盖（第 2 行）\n15：未被覆盖')
    expect('iv-cover-check','判断','9,12\n13,15\n\n9.5,12\n14,15','否：第一组有 2 段未被覆盖：\n[9, 9.5)\n[13, 14)\n未覆盖总长 1.5')
    expect('iv-cover-check','判断','1,2\n\n0,3','是：第一组全部被第二组覆盖')

    /* 非法输入与规模上限 */
    expectThrow('iv-merge','合并','',/至少需要一行/)
    expectThrow('iv-merge','合并','1,a',/不是有效数字/)
    expectThrow('iv-merge','合并','5,3',/终点不得早于起点/)
    expectThrow('iv-merge','合并','1,2,3',/应写成/)
    expectThrow('iv-merge','合并','1 2',/应写成/)
    expectThrow('iv-merge','合并','1e16,2',/绝对值不能超过/)
    expectThrow('iv-merge','合并','1e999,2',/绝对值不能超过/)
    expectThrow('iv-merge','合并',Array(1001).fill('0,1').join('\n'),/最多 1000 行/)
    expectThrow('iv-intersect','相交','1,2\n3,4',/空行分隔两组/)
    expectThrow('iv-intersect','相交','1,2\n\n3,4\n\n5,6',/最多两组/)
    expectThrow('iv-difference','求差','1,2\n\n3,4,5',/应写成/)
    expectThrow('iv-symmetric','对称差','1,2\n3,4',/空行分隔两组/)
    expectThrow('iv-complement','求补集','0,24',/首行请填写全集/)
    expectThrow('iv-complement','求补集','5,5\n1,2',/全集起须小于止/)
    expectThrow('iv-complement','求补集','0,24\n',/至少需要一行/)
    expectThrow('iv-complement','求补集','0,24\n1,x',/不是有效数字/)
    expectThrow('iv-cover','统计','5,5\n1,2',/全集起须小于止/)
    expectThrow('iv-cover','统计','0,10',/首行请填写全集/)
    expectThrow('iv-gaps','找空隙','3,1',/终点不得早于起点/)
    expectThrow('iv-depth','算深度','5,5',/长度大于 0/)
    expectThrow('iv-conflict','重叠冲突',Array(200).fill('0,1').join('\n'),/冲突超过/)
    expectThrow('iv-schedule','最多数量','',/至少需要一行/)
    expectThrow('iv-schedule','最长总时长','1,x',/不是有效数字/)
    expectThrow('iv-pack','分组','1,x',/不是有效数字/)
    expectThrow('iv-clip','裁剪','5,5\n1,2',/窗口起须小于止/)
    expectThrow('iv-clip','裁剪','10,20\n30,35',/窗口内没有剩余区间/)
    expectThrow('iv-clip','裁剪','10,20\n1,x',/不是有效数字/)
    expectThrow('iv-split','分段列出','0,10',/应写成/)
    expectThrow('iv-split','分段列出','5,3,2',/起点须小于终点/)
    expectThrow('iv-split','分段列出','0,10,0',/份数须为/)
    expectThrow('iv-split','分段列出','0,10,1.5',/份数须为/)
    expectThrow('iv-split','分段列出','0,10,1001',/份数须为/)
    expectThrow('iv-point','查询','\n1,2',/首行请填写查询点/)
    expectThrow('iv-point','查询',Array(101).fill('1').join(',')+'\n1,2',/查询点最多/)
    expectThrow('iv-point','查询','1,x\n1,2',/查询点不是有效数字/)
    expectThrow('iv-cover-check','判断','1,2\n\n3,x',/不是有效数字/)

    const count=passed+failed
    if(failed){console.error('自测失败：'+failed+'/'+count);process.exitCode=1}
    else console.log('自测通过：'+passed+'/'+count)
  }

  if(typeof module!=='undefined'&&typeof require==='function'&&require.main===module)selfTest()
})()
