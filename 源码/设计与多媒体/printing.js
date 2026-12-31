/* printing.js - 印刷排版实用工具集
 * 沿用 json-utils.js 的 add(id, 分类, 名称, 说明, 示例, {动作: 函数}) 注册格式，
 * 注册 10 个 design 分类工具（id 前缀 prt-），示例均为中文常用印刷场景。
 * 避开已有工具：拼版张数 / 书脊厚度（office.js）、印刷毫米与像素换算（design.js）。
 * 浏览器依赖 extras.js 提供的全局 add；直接运行 node printing.js 执行内置自测。
 */
;(()=>{
  'use strict'
  const local={}
  const add=typeof globalThis.add==='function'?globalThis.add:function(id,cat,name,desc,sample,actions){local[id]=actions}

  /* ---------- 共享辅助：严格数字解析与校验 ---------- */
  const NUM=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/
  const fail=m=>{throw Error(m)}
  function fmt(v){
    if(typeof v!=='number'||!isFinite(v))fail('计算结果超出可计算范围')
    if(Object.is(v,-0))v=0
    return String(Number(v.toFixed(4)))
  }
  /* 逗号分隔的数字串，全角逗号、顿号、分号自动归一；严格校验个数、格式与有限性 */
  function nums(s,labels){
    const t=String(s==null?'':s).trim()
    if(!t)fail('输入不能为空')
    const parts=t.replace(/[，、;；]/g,',').split(',')
    if(parts.length!==labels.length)fail('需要 '+labels.length+' 个数字（'+labels.join('、')+'），实际 '+parts.length+' 个')
    return parts.map((p,i)=>{
      const tok=p.trim()
      if(!tok)fail('第 '+(i+1)+' 项（'+labels[i]+'）不能为空')
      if(!NUM.test(tok))fail('第 '+(i+1)+' 项（'+labels[i]+'）不是有效数字：'+tok)
      const v=Number(tok)
      if(!isFinite(v))fail('第 '+(i+1)+' 项（'+labels[i]+'）超出可计算范围')
      return v
    })
  }
  const pos=(v,l)=>{if(!(v>0))fail(l+'必须大于 0');return v}
  const int=(v,l)=>{if(!Number.isInteger(v))fail(l+'必须是整数');return v}
  const range=(v,l,lo,hi)=>{if(!(v>=lo&&v<=hi))fail(l+'必须在 '+fmt(lo)+'~'+fmt(hi)+' 之间');return v}

  /* ---------- 1. 纸张开数分切 ---------- */

  add('prt-sheet-cut','design','纸张开数分切','输入全张宽、全张高（mm）与开数，给出最接近原纸比例的分切方案；另一动作反查一张全张能裁多少页','787,1092,16',{
    '开数分切':s=>{
      const v=nums(s,['全张宽','全张高','开数'])
      pos(v[0],'全张宽');range(v[0],'全张宽',1,3000)
      pos(v[1],'全张高');range(v[1],'全张高',1,3000)
      int(v[2],'开数');range(v[2],'开数',1,1024)
      const W=v[0],H=v[1],N=v[2],pairs=[]
      for(let a=1;a*a<=N;a++)if(N%a===0){pairs.push([a,N/a]);if(a*a!==N)pairs.push([N/a,a])}
      const sheet=Math.log(Math.max(W,H)/Math.min(W,H))
      let best=pairs[0],score=Infinity
      for(const p of pairs){
        const pw=W/p[0],ph=H/p[1]
        const dev=Math.abs(Math.log(Math.max(pw,ph)/Math.min(pw,ph))-sheet)
        if(dev<score-1e-12){best=p;score=dev}
      }
      return '全张 '+fmt(W)+'×'+fmt(H)+' mm 的 '+N+' 开：按 '+best[0]+'×'+best[1]+' 分切，单页 '+fmt(W/best[0])+'×'+fmt(H/best[1])+' mm，每张 '+N+' 页'
    },
    '反查可裁数':s=>{
      const v=nums(s,['全张宽','全张高','页宽','页高'])
      pos(v[0],'全张宽');range(v[0],'全张宽',1,3000)
      pos(v[1],'全张高');range(v[1],'全张高',1,3000)
      pos(v[2],'页宽');range(v[2],'页宽',0.1,3000)
      pos(v[3],'页高');range(v[3],'页高',0.1,3000)
      const c1=Math.floor(v[0]/v[2]),r1=Math.floor(v[1]/v[3])
      const c2=Math.floor(v[0]/v[3]),r2=Math.floor(v[1]/v[2])
      const n1=c1*r1,n2=c2*r2
      if(!n1&&!n2)fail('页面尺寸大于全张纸，无法裁切')
      return '直排 '+c1+'×'+r1+'='+n1+' 页，旋转 '+c2+'×'+r2+'='+n2+' 页 → 整齐同向排列最多 '+Math.max(n1,n2)+' 页'
    }
  })

  /* ---------- 2. 出血尺寸计算 ---------- */

  add('prt-bleed','design','出血尺寸计算','输入成品宽、成品高与出血（mm，常用 3 mm），输出含出血的文件尺寸；另一动作由成品与文件尺寸反查出血','210,148,3',{
    '加出血':s=>{
      const v=nums(s,['成品宽','成品高','出血'])
      pos(v[0],'成品宽');range(v[0],'成品宽',1,2000)
      pos(v[1],'成品高');range(v[1],'成品高',1,2000)
      range(v[2],'出血',0,50)
      return '成品 '+fmt(v[0])+'×'+fmt(v[1])+' mm，四边出血 '+fmt(v[2])+' mm → 文件尺寸 '+fmt(v[0]+2*v[2])+'×'+fmt(v[1]+2*v[2])+' mm'
    },
    '反查出血':s=>{
      const v=nums(s,['文件宽','文件高','成品宽','成品高'])
      pos(v[0],'文件宽');pos(v[1],'文件高')
      pos(v[2],'成品宽');range(v[2],'成品宽',1,2000)
      pos(v[3],'成品高');range(v[3],'成品高',1,2000)
      if(v[0]<v[2]||v[1]<v[3])fail('文件尺寸小于成品尺寸，请检查输入')
      const bw=(v[0]-v[2])/2,bh=(v[1]-v[3])/2
      range(bw,'横向出血',0,50);range(bh,'纵向出血',0,50)
      return '横向出血 '+fmt(bw)+' mm，纵向出血 '+fmt(bh)+' mm'+(Math.abs(bw-bh)<1e-9?'（四边一致）':'（不一致，请复核）')
    }
  })

  /* ---------- 3. 书脊克重估厚（体积法，区别于 office.js 按张厚实测的书脊厚度） ---------- */

  add('prt-spine-gsm','design','书脊克重估厚','输入内页克重（g/m²）、内页页数、纸张松厚系数与胶层封面加厚（mm），按克重体积法估算书脊厚度','80,200,1.2,0.5',{
    '估算':s=>{
      const v=nums(s,['克重','内页页数','松厚系数','胶层封面加厚'])
      range(v[0],'克重',20,500)
      int(v[1],'内页页数');range(v[1],'内页页数',1,20000)
      range(v[2],'松厚系数',0.3,5)
      range(v[3],'胶层封面加厚',0,20)
      const leaves=Math.ceil(v[1]/2),per=v[0]*v[2]/1000,spine=leaves*per+v[3]
      if(spine>200)fail('书脊约 '+fmt(spine)+' mm，超过 200 mm，超出常见书籍范围，请检查输入')
      return '书脊约 '+fmt(spine)+' mm（内页 '+leaves+' 张 × '+fmt(per)+' mm/张 + 胶层封面 '+fmt(v[3])+' mm）'
    }
  })

  /* ---------- 4. 骑马订页序 ---------- */

  add('prt-saddle','design','骑马订页序','输入骑马订总页数（4 的倍数），生成每张纸正反面左右页码的配页表；另一动作反查某页所在张与面','16',{
    '配页表':s=>{
      const v=nums(s,['总页数'])
      int(v[0],'总页数');range(v[0],'总页数',4,1000)
      const N=v[0],pad=(4-N%4)%4
      if(pad)fail('骑马订页数必须是 4 的倍数（当前 '+N+'，建议补 '+pad+' 页白页至 '+(N+pad)+'）')
      const lines=[]
      for(let i=1;i<=N/4;i++)lines.push('第 '+i+' 张：外 '+(N-2*i+2)+'·'+(2*i-1)+'，里 '+(2*i)+'·'+(N-2*i+1))
      return lines.join('\n')
    },
    '查页位置':s=>{
      const v=nums(s,['总页数','页码'])
      int(v[0],'总页数');range(v[0],'总页数',4,1000)
      int(v[1],'页码')
      const N=v[0],pad=(4-N%4)%4
      if(pad)fail('骑马订页数必须是 4 的倍数（当前 '+N+'，建议补 '+pad+' 页白页至 '+(N+pad)+'）')
      if(v[1]<1||v[1]>N)fail('页码必须在 1~'+N+' 之间')
      const p=v[1]
      let i,side
      if(p<=N/2){i=Math.ceil(p/2);side=p%2?'外侧右':'内侧左'}
      else{const q=N+1-p;i=Math.ceil(q/2);side=q%2?'外侧左':'内侧右'}
      return '第 '+p+' 页位于第 '+i+' 张'+side
    }
  })

  /* ---------- 5. 拼版版面规划（区别于 office.js 只算张数的拼版张数） ---------- */

  add('prt-impose','design','拼版版面规划','输入成品宽、成品高、出血（mm）与横纵向页数，计算拼版版面尺寸；共刀仅四周出血，适用于相邻边可共切的页面。双刀请在出血后插入刀距（含两侧出血）','210,148,3,2,4',{
    '共刀连拼':s=>{
      const v=nums(s,['成品宽','成品高','出血','横向页数','纵向页数'])
      pos(v[0],'成品宽');range(v[0],'成品宽',1,1000)
      pos(v[1],'成品高');range(v[1],'成品高',1,1000)
      range(v[2],'出血',0,50)
      int(v[3],'横向页数');range(v[3],'横向页数',1,50)
      int(v[4],'纵向页数');range(v[4],'纵向页数',1,50)
      const w=v[3]*v[0]+2*v[2],h=v[4]*v[1]+2*v[2]
      if(w>2000||h>2000)fail('版面尺寸 '+fmt(Math.max(w,h))+' mm 超过 2000 mm，超出常见印刷幅面')
      return '版面 '+fmt(w)+'×'+fmt(h)+' mm（单面 '+v[3]+'×'+v[4]+'='+(v[3]*v[4])+' 页位，双面 '+(2*v[3]*v[4])+' 页位）'
    },
    '双刀留距':s=>{
      const v=nums(s,['成品宽','成品高','出血','刀距','横向页数','纵向页数'])
      pos(v[0],'成品宽');range(v[0],'成品宽',1,1000)
      pos(v[1],'成品高');range(v[1],'成品高',1,1000)
      range(v[2],'出血',0,50)
      range(v[3],'刀距',0,50)
      int(v[4],'横向页数');range(v[4],'横向页数',1,50)
      int(v[5],'纵向页数');range(v[5],'纵向页数',1,50)
      if((v[4]>1||v[5]>1)&&v[3]<2*v[2])fail('刀距须至少容纳两侧出血')
      const w=v[4]*v[0]+2*v[2]+(v[4]-1)*v[3],h=v[5]*v[1]+2*v[2]+(v[5]-1)*v[3]
      if(w>2000||h>2000)fail('版面尺寸 '+fmt(Math.max(w,h))+' mm 超过 2000 mm，超出常见印刷幅面')
      return '版面 '+fmt(w)+'×'+fmt(h)+' mm（单面 '+v[4]+'×'+v[5]+'='+(v[4]*v[5])+' 页位，双面 '+(2*v[4]*v[5])+' 页位）'
    }
  })

  /* ---------- 6. 封面展开尺寸 ---------- */

  add('prt-cover','design','封面展开尺寸','输入封面成品宽、高、书脊厚与出血（mm），计算无线胶装封面展开尺寸；含勒口动作可另填勒口宽','210,285,6,3',{
    '胶装展开':s=>{
      const v=nums(s,['成品宽','成品高','书脊厚','出血'])
      pos(v[0],'成品宽');range(v[0],'成品宽',10,1000)
      pos(v[1],'成品高');range(v[1],'成品高',10,1000)
      pos(v[2],'书脊厚');range(v[2],'书脊厚',0.1,200)
      range(v[3],'出血',0,50)
      const w=2*v[0]+v[2]+2*v[3],h=v[1]+2*v[3]
      if(w>1500||h>1500)fail('封面展开尺寸 '+fmt(Math.max(w,h))+' mm 超过 1500 mm，超出常见印刷幅面')
      return '封面展开 '+fmt(w)+'×'+fmt(h)+' mm（书脊 '+fmt(v[2])+' mm，四边出血 '+fmt(v[3])+' mm）'
    },
    '含勒口展开':s=>{
      const v=nums(s,['成品宽','成品高','书脊厚','勒口','出血'])
      pos(v[0],'成品宽');range(v[0],'成品宽',10,1000)
      pos(v[1],'成品高');range(v[1],'成品高',10,1000)
      pos(v[2],'书脊厚');range(v[2],'书脊厚',0.1,200)
      range(v[3],'勒口',0,200)
      range(v[4],'出血',0,50)
      const w=2*(v[0]+v[3])+v[2]+2*v[4],h=v[1]+2*v[4]
      if(w>1500||h>1500)fail('封面展开尺寸 '+fmt(Math.max(w,h))+' mm 超过 1500 mm，超出常见印刷幅面')
      return '封面展开 '+fmt(w)+'×'+fmt(h)+' mm（勒口各 '+fmt(v[3])+' mm，书脊 '+fmt(v[2])+' mm，出血 '+fmt(v[4])+' mm）'
    }
  })

  /* ---------- 7. 版心页边距 ---------- */

  add('prt-margin','design','版心页边距','输入成品宽、成品高与基准边距（mm），按 天:地:内:外 = 1:1.3:1.25:1.44 分配页边距并求版心；另一动作按版心反推','185,260,20',{
    '按基准计算':s=>{
      const v=nums(s,['成品宽','成品高','基准边距'])
      pos(v[0],'成品宽');range(v[0],'成品宽',10,1000)
      pos(v[1],'成品高');range(v[1],'成品高',10,1000)
      pos(v[2],'基准边距');range(v[2],'基准边距',1,100)
      const top=v[2],foot=1.3*v[2],inner=1.25*v[2],outer=1.44*v[2]
      const cw=v[0]-inner-outer,ch=v[1]-top-foot
      if(cw<=0||ch<=0)fail('基准边距过大，版心出现负值，请减小基准边距')
      return '天头 '+fmt(top)+'，地脚 '+fmt(foot)+'，订口 '+fmt(inner)+'，切口 '+fmt(outer)+' mm（基准 '+fmt(v[2])+'）\n版心 '+fmt(cw)+'×'+fmt(ch)+' mm'
    },
    '按版心反推':s=>{
      const v=nums(s,['成品宽','成品高','版心宽','版心高'])
      pos(v[0],'成品宽');pos(v[1],'成品高')
      pos(v[2],'版心宽');pos(v[3],'版心高')
      if(v[2]>=v[0])fail('版心宽必须小于成品宽')
      const x=(v[0]-v[2])/2.69
      const top=x,foot=1.3*x,inner=1.25*x,outer=1.44*x
      const ch=v[1]-top-foot
      if(ch<=0)fail('版心高度超出成品高，无法反推')
      let note=''
      if(Math.abs(ch-v[3])>1)note='（给定版心高 '+fmt(v[3])+' mm 与比例推算 '+fmt(ch)+' mm 不一致，已按宽度反推）'
      return '天头 '+fmt(top)+'，地脚 '+fmt(foot)+'，订口 '+fmt(inner)+'，切口 '+fmt(outer)+' mm（基准 '+fmt(x)+'）\n版心 '+fmt(v[2])+'×'+fmt(ch)+' mm'+note
    }
  })

  /* ---------- 8. 版面容字估算 ---------- */

  add('prt-typeset','design','版面容字估算','输入版心宽、版心高（mm）、字号（pt）与行距倍数，估算每行字数与每面容字量；另一动作按总字数折算面数与印张','130,200,10.5,1.6',{
    '每面容字':s=>{
      const v=nums(s,['版心宽','版心高','字号','行距倍数'])
      pos(v[0],'版心宽');range(v[0],'版心宽',1,2000)
      pos(v[1],'版心高');range(v[1],'版心高',1,2000)
      pos(v[2],'字号');range(v[2],'字号',1,200)
      pos(v[3],'行距倍数');range(v[3],'行距倍数',0.5,4)
      const cw=v[2]*127/360,perLine=Math.floor(v[0]/cw),lh=cw*v[3]
      if(perLine<1)fail('版心宽度不足一个字宽（'+fmt(cw)+' mm）')
      const lines=Math.floor(v[1]/lh)
      if(lines<1)fail('版心高度不足一行（行高 '+fmt(lh)+' mm）')
      return '每行 '+perLine+' 字 × '+lines+' 行 → 每面约 '+(perLine*lines)+' 字（字号 '+fmt(v[2])+' pt，行高 '+fmt(lh)+' mm）'
    },
    '面数与印张':s=>{
      const v=nums(s,['总字数','每面字数','开数'])
      int(v[0],'总字数');range(v[0],'总字数',1,1e9)
      int(v[1],'每面字数');range(v[1],'每面字数',1,1000000)
      int(v[2],'开数');range(v[2],'开数',1,1024)
      const pages=Math.ceil(v[0]/v[1])
      if(pages>1000000)fail('面数超过 100 万，请检查输入')
      return '约 '+pages+' 面 → '+fmt(pages/v[2])+' 印张 → 双面印刷需 '+fmt(pages/v[2]/2)+' 全张'
    }
  })

  /* ---------- 9. 印张与用纸量 ---------- */

  add('prt-paper','design','印张与用纸量','输入印数（册）、每册面数、开数与加放率（%），计算印张、净用纸、加放与令数（净用纸按全张向上取整）；另一动作按纸价估算纸张成本','5000,208,16,8',{
    '生产用纸量':s=>{
      const v=nums(s,['印数','每册面数','开数','加放率'])
      int(v[0],'印数');range(v[0],'印数',1,5000000)
      int(v[1],'每册面数');range(v[1],'每册面数',1,10000)
      int(v[2],'开数');range(v[2],'开数',1,1024)
      range(v[3],'加放率',0,100)
      const per=v[1]/v[2],total=v[0]*per,net=Math.ceil(total/2)
      const extra=Math.ceil(net*v[3]/100),gross=net+extra
      if(gross>10000000)fail('用纸量约 '+fmt(gross)+' 全张，超过 1000 万全张，超出可计算上限')
      return '每册 '+fmt(per)+' 印张，总计 '+fmt(total)+' 印张\n净用纸 '+fmt(net)+' 全张 + 加放 '+extra+' 张（'+fmt(v[3])+'%）= '+fmt(gross)+' 全张（合 '+fmt(gross/500)+' 令）'
    },
    '用纸成本':s=>{
      const v=nums(s,['印数','每册面数','开数','加放率','纸价'])
      int(v[0],'印数');range(v[0],'印数',1,5000000)
      int(v[1],'每册面数');range(v[1],'每册面数',1,10000)
      int(v[2],'开数');range(v[2],'开数',1,1024)
      range(v[3],'加放率',0,100)
      pos(v[4],'纸价');range(v[4],'纸价',1,100000)
      const per=v[1]/v[2],total=v[0]*per,net=Math.ceil(total/2)
      const extra=Math.ceil(net*v[3]/100),gross=net+extra
      if(gross>10000000)fail('用纸量约 '+fmt(gross)+' 全张，超过 1000 万全张，超出可计算上限')
      return '需 '+fmt(gross)+' 全张（'+fmt(gross/500)+' 令）× '+fmt(v[4])+' 元/令 ≈ '+fmt(gross/500*v[4])+' 元'
    }
  })

  /* ---------- 10. 网点面积与扩大 ---------- */

  add('prt-dot','design','网点面积与扩大','输入纸白密度、实地密度、网点密度，按默里-戴维斯公式换算印刷网点面积率；另一动作计算网点扩大','0.06,1.5,0.9',{
    '密度算网点':s=>{
      const v=nums(s,['纸白密度','实地密度','网点密度'])
      range(v[0],'纸白密度',0,2)
      pos(v[1],'实地密度');range(v[1],'实地密度',0.1,5)
      range(v[2],'网点密度',0,5)
      if(v[2]<=v[0])fail('网点密度应大于纸白密度')
      if(v[2]>=v[1])fail('网点密度应小于实地密度')
      const num=1-Math.pow(10,-(v[2]-v[0])),den=1-Math.pow(10,-(v[1]-v[0]))
      return '网点面积率约 '+fmt(num/den*100)+'%（默里-戴维斯）'
    },
    '网点扩大':s=>{
      const v=nums(s,['原版网点','实测网点'])
      range(v[0],'原版网点',0,100)
      range(v[1],'实测网点',0,100)
      const d=v[1]-v[0]
      return '原版 '+fmt(v[0])+'%，实测 '+fmt(v[1])+'% → 网点'+(d>=0?'扩大':'缩小')+' '+fmt(Math.abs(d))+' 个百分点'
    }
  })

  /* ---------- Node 自测（node printing.js） ---------- */

  function selfTest(){
    const ids=Object.keys(local)
    if(ids.length!==10)fail('应注册 10 个工具，实际 '+ids.length+' 个：'+ids.join('、'))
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

    /* 正常计算 */
    expect('prt-sheet-cut','开数分切','787,1092,16','全张 787×1092 mm 的 16 开：按 4×4 分切，单页 196.75×273 mm，每张 16 页')
    expect('prt-sheet-cut','开数分切','787，1092，16','全张 787×1092 mm 的 16 开：按 4×4 分切，单页 196.75×273 mm，每张 16 页')
    expect('prt-sheet-cut','开数分切','1092,787,16','全张 1092×787 mm 的 16 开：按 4×4 分切，单页 273×196.75 mm，每张 16 页')
    expect('prt-sheet-cut','反查可裁数','787,1092,210,297','直排 3×3=9 页，旋转 2×5=10 页 → 整齐同向排列最多 10 页')
    expect('prt-bleed','加出血','210,148,3','成品 210×148 mm，四边出血 3 mm → 文件尺寸 216×154 mm')
    expect('prt-bleed','反查出血','216,154,210,148','横向出血 3 mm，纵向出血 3 mm（四边一致）')
    expect('prt-bleed','反查出血','216,155,210,148','横向出血 3 mm，纵向出血 3.5 mm（不一致，请复核）')
    expect('prt-spine-gsm','估算','80,200,1.2,0.5','书脊约 10.1 mm（内页 100 张 × 0.096 mm/张 + 胶层封面 0.5 mm）')
    expect('prt-saddle','配页表','16','第 1 张：外 16·1，里 2·15\n第 2 张：外 14·3，里 4·13\n第 3 张：外 12·5，里 6·11\n第 4 张：外 10·7，里 8·9')
    expect('prt-saddle','配页表','8','第 1 张：外 8·1，里 2·7\n第 2 张：外 6·3，里 4·5')
    expect('prt-saddle','查页位置','16,7','第 7 页位于第 4 张外侧右')
    expect('prt-saddle','查页位置','16,15','第 15 页位于第 1 张内侧右')
    expect('prt-impose','共刀连拼','210,148,3,2,4','版面 426×598 mm（单面 2×4=8 页位，双面 16 页位）')
    expect('prt-impose','双刀留距','90,55,3,6,4,2','版面 384×122 mm（单面 4×2=8 页位，双面 16 页位）')
    expect('prt-cover','胶装展开','210,285,6,3','封面展开 432×291 mm（书脊 6 mm，四边出血 3 mm）')
    expect('prt-cover','含勒口展开','185,260,8,60,3','封面展开 504×266 mm（勒口各 60 mm，书脊 8 mm，出血 3 mm）')
    expect('prt-margin','按基准计算','185,260,20','天头 20，地脚 26，订口 25，切口 28.8 mm（基准 20）\n版心 131.2×214 mm')
    expect('prt-margin','按版心反推','210,297,156.2,251','天头 20，地脚 26，订口 25，切口 28.8 mm（基准 20）\n版心 156.2×251 mm')
    expect('prt-margin','按版心反推','210,297,156.2,235','天头 20，地脚 26，订口 25，切口 28.8 mm（基准 20）\n版心 156.2×251 mm（给定版心高 235 mm 与比例推算 251 mm 不一致，已按宽度反推）')
    expect('prt-typeset','每面容字','130,200,10.5,1.6','每行 35 字 × 33 行 → 每面约 1155 字（字号 10.5 pt，行高 5.9267 mm）')
    expect('prt-typeset','面数与印张','300000,1155,16','约 260 面 → 16.25 印张 → 双面印刷需 8.125 全张')
    expect('prt-paper','生产用纸量','5000,208,16,8','每册 13 印张，总计 65000 印张\n净用纸 32500 全张 + 加放 2600 张（8%）= 35100 全张（合 70.2 令）')
    expect('prt-paper','用纸成本','5000,208,16,8,450','需 35100 全张（70.2 令）× 450 元/令 ≈ 31590 元')
    expect('prt-dot','密度算网点','0.06,1.5,0.9','网点面积率约 88.7686%（默里-戴维斯）')
    expect('prt-dot','网点扩大','50,58','原版 50%，实测 58% → 网点扩大 8 个百分点')

    /* 非法输入与输出上限 */
    expectThrow('prt-sheet-cut','开数分切','',/不能为空/)
    expectThrow('prt-sheet-cut','开数分切','787,abc,16',/不是有效数字/)
    expectThrow('prt-sheet-cut','开数分切','787,1092',/需要 3 个/)
    expectThrow('prt-sheet-cut','开数分切','787,0,16',/全张高必须大于 0/)
    expectThrow('prt-sheet-cut','开数分切','787,1092,0',/开数必须/)
    expectThrow('prt-sheet-cut','开数分切','787,1092,16.5',/整数/)
    expectThrow('prt-sheet-cut','开数分切','787,1092,2000',/开数必须/)
    expectThrow('prt-sheet-cut','开数分切','787,1e999,16',/超出可计算范围/)
    expectThrow('prt-sheet-cut','反查可裁数','100,100,210,297',/无法裁切/)
    expectThrow('prt-sheet-cut','反查可裁数','787,1092,0,297',/页宽必须大于 0/)
    expectThrow('prt-bleed','加出血','210,148',/需要 3 个/)
    expectThrow('prt-bleed','加出血','0,148,3',/成品宽必须大于 0/)
    expectThrow('prt-bleed','加出血','210,148,-3',/出血必须/)
    expectThrow('prt-bleed','加出血','210,148,60',/出血必须/)
    expectThrow('prt-bleed','反查出血','210,100,210,148',/文件尺寸小于成品/)
    expectThrow('prt-bleed','反查出血','320,154,210,148',/横向出血必须/)
    expectThrow('prt-spine-gsm','估算','80,200,1.2',/需要 4 个/)
    expectThrow('prt-spine-gsm','估算','80,0,1.2,0.5',/内页页数必须/)
    expectThrow('prt-spine-gsm','估算','80,200.5,1.2,0.5',/整数/)
    expectThrow('prt-spine-gsm','估算','80,30000,1.2,0.5',/内页页数必须/)
    expectThrow('prt-spine-gsm','估算','80,200,10,0.5',/松厚系数必须/)
    expectThrow('prt-spine-gsm','估算','300,20000,5,20',/超过 200 mm/)
    expectThrow('prt-saddle','配页表','30',/建议补 2 页白页至 32/)
    expectThrow('prt-saddle','配页表','31',/建议补 1 页白页至 32/)
    expectThrow('prt-saddle','配页表','16.5',/整数/)
    expectThrow('prt-saddle','配页表','2000',/总页数必须/)
    expectThrow('prt-saddle','查页位置','30,7',/4 的倍数/)
    expectThrow('prt-saddle','查页位置','16,0',/页码必须/)
    expectThrow('prt-saddle','查页位置','16,17',/页码必须/)
    expectThrow('prt-impose','共刀连拼','210,148,3,2',/需要 5 个/)
    expectThrow('prt-impose','共刀连拼','210,148,60,2,4',/出血必须/)
    expectThrow('prt-impose','共刀连拼','210,148,3,0,4',/横向页数必须/)
    expectThrow('prt-impose','共刀连拼','800,900,50,3,3',/超过 2000/)
    expectThrow('prt-impose','双刀留距','90,55,3,6,4',/需要 6 个/)
    expectThrow('prt-cover','胶装展开','210,285,6',/需要 4 个/)
    expectThrow('prt-cover','胶装展开','210,285,0,3',/书脊厚必须大于 0/)
    expectThrow('prt-cover','胶装展开','210,285,250,3',/书脊厚必须/)
    expectThrow('prt-cover','胶装展开','1000,1000,200,50',/超过 1500/)
    expectThrow('prt-cover','含勒口展开','185,260,8,250,3',/勒口必须/)
    expectThrow('prt-margin','按基准计算','185,260',/需要 3 个/)
    expectThrow('prt-margin','按基准计算','185,260,90',/版心出现负值/)
    expectThrow('prt-margin','按版心反推','210,297,260,100',/版心宽必须小于/)
    expectThrow('prt-typeset','每面容字','3,200,10.5,1.6',/版心宽度不足/)
    expectThrow('prt-typeset','每面容字','130,2,10.5,1.6',/版心高度不足/)
    expectThrow('prt-typeset','每面容字','130,200,0.5,1.6',/字号必须/)
    expectThrow('prt-typeset','每面容字','130,200,10.5,5',/行距倍数必须/)
    expectThrow('prt-typeset','面数与印张','0,1155,16',/总字数必须/)
    expectThrow('prt-typeset','面数与印张','2000000000,1,16',/总字数必须/)
    expectThrow('prt-typeset','面数与印张','300000,1155,0',/开数必须/)
    expectThrow('prt-paper','生产用纸量','0,208,16,8',/印数必须/)
    expectThrow('prt-paper','生产用纸量','5000,208,16',/需要 4 个/)
    expectThrow('prt-paper','生产用纸量','5000,208,16.5,8',/开数必须是整数/)
    expectThrow('prt-paper','生产用纸量','5000,208,16,120',/加放率必须/)
    expectThrow('prt-paper','生产用纸量','5000000,10000,1,10',/超过 1000 万/)
    expectThrow('prt-paper','用纸成本','5000,208,16,8',/需要 5 个/)
    expectThrow('prt-paper','用纸成本','5000,208,16,8,0',/纸价必须/)
    expectThrow('prt-dot','密度算网点','0.06,1.5,0.06',/应大于纸白/)
    expectThrow('prt-dot','密度算网点','0.06,1.5,1.5',/应小于实地/)
    expectThrow('prt-dot','密度算网点','0.06,1.5,9',/网点密度必须/)
    expectThrow('prt-dot','网点扩大','50,120',/实测网点必须/)

    const total=passed+failed
    if(failed){console.error('自测失败：'+failed+'/'+total);process.exitCode=1}
    else console.log('自测通过：'+passed+'/'+total)
  }

  if(typeof module!=='undefined'&&typeof require==='function'&&require.main===module)selfTest()
})()
