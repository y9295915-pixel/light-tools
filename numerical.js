;(()=>{
  function fmt(n){
    if(!Number.isFinite(n))throw Error('超出数值范围，请缩小数据尺度')
    return String(+n.toPrecision(12))
  }
  function values(line){
    const a=line.trim().split(/\s*[,，]\s*|\s+/)
    if(a.some(s=>!s||!Number.isFinite(+s)))throw Error('请输入有限数值，用逗号或空格分隔')
    return a.map(Number)
  }
  function grid(id,name,desc,fn){
    const sample=id==='three'?'0.5\n0,0.25,1,2.25,4,6.25,9':'1\n0,1,4,9,16,25,36,49,64'
    add('numan-'+id,'math',name,'首行输入正步长，次行输入等距采样值。'+desc,sample,{'计算':input=>{
      const lines=input.trim().split(/\r?\n/)
      if(lines.length!==2)throw Error('请分两行输入步长与数据')
      const step=values(lines[0]),a=values(lines[1])
      if(step.length!==1||step[0]<=0||a.length<2||a.length>10000)throw Error('需要一个正步长和 2 至 10000 个采样值')
      return fn(a,step[0])
    }})
  }
  function integrate(id,name,width,weights,scale){
    grid(id,name,'区间数须为 '+width+' 的倍数。',(a,h)=>{
      if((a.length-1)%width)throw Error('采样点数减一必须是 '+width+' 的倍数')
      let total=0
      for(let i=0;i<a.length-1;i+=width){
        for(let j=0;j<weights.length;j++)total+=weights[j]*a[i+j]
      }
      return fmt(total*h*scale)
    })
  }
  integrate('simpson','复合辛普森积分',2,[1,4,1],1/3)
  integrate('three','辛普森 3/8 积分',3,[1,3,3,1],3/8)
  integrate('boole','布尔公式复合积分',4,[7,32,12,32,7],2/45)
  grid('romberg','龙贝格积分表','区间数须为 2 的幂，逐行将步长减半。',(a,h)=>{
    const n=a.length-1
    if(n&(n-1))throw Error('采样点数须为 2、3、5、9、17 等（2 的幂加一）')
    let row=[n*h*(a[0]+a[n])/2]
    const table=[fmt(row[0])]
    for(let step=n/2;step>=1;step/=2){
      let sum=0
      for(let i=step;i<n;i+=2*step)sum+=a[i]
      const next=[row[0]/2+h*step*sum]
      for(let j=0;j<row.length;j++)next.push(next[j]+(next[j]-row[j])/(4**(j+1)-1))
      row=next
      table.push(row.map(fmt).join('\t'))
    }
    return table.join('\n')+'\n积分估计 '+fmt(row.at(-1))
  })
  grid('bounds','左右矩形积分对比','按左右端点分别累加。',(a,h)=>{
    let left=0,right=0
    for(let i=1;i<a.length;i++){left+=a[i-1]*h;right+=a[i]*h}
    return '左端点 '+fmt(left)+'\n右端点 '+fmt(right)
  })
  function stencil(id,name,w,d){
    grid(id,name,'仅输出可取完整 '+w.length+' 点窗口的中心位置。',(a,h)=>{
      if(a.length<w.length)throw Error('至少需要 '+w.length+' 个点')
      return a.slice(w.length-1).map((_,i)=>fmt(w.reduce((s,c,j)=>s+c*a[i+j],0)/d(h))).join(', ')
    })
  }
  stencil('first','三点中心一阶导数',[-1,0,1],h=>2*h)
  stencil('five','五点中心一阶导数',[1,-8,0,8,-1],h=>12*h)
  stencil('second','三点中心二阶导数',[1,-2,1],h=>h*h)
  stencil('fourth','五点中心四阶导数',[1,-4,6,-4,1],h=>h**4)
  function points(id,name,desc,fn){
    const sample=id==='three'?'0.5\n0,0.25,1,2.25,4,6.25,9':'1\n0,1,4,9,16,25,36,49,64'
    add('numan-'+id,'math',name,'首行输入查询值，其后每行输入 x,y，x 递增。'+desc,'1.5\n0,0\n1,1\n2,4\n3,9',{'计算':input=>{
      const lines=input.trim().split(/\r?\n/)
      if(lines.length<3||lines.length>10001)throw Error('需要 2 至 10000 个数据点')
      const q=values(lines.shift()),p=lines.map(values)
      if(q.length!==1||p.some(([x],i)=>p[i].length!==2||(i&&x<=p[i-1][0])))throw Error('查询值须为单个数，每行一对坐标，横坐标严格递增')
      return fmt(fn(q[0],p))
    }})
  }
  function segment(x,p){
    if(x<p[0][0]||x>p.at(-1)[0])throw Error('查询值超出采样范围')
    return Math.max(1,p.findIndex(a=>a[0]>=x))
  }
  points('linear','不等距分段线性插值','仅限区间内。',(x,p)=>{
    const i=segment(x,p),[a,b]=p[i-1],[c,d]=p[i]
    return b+(d-b)*((x-a)/(c-a))
  })
  points('inverse','单调表反查插值','输入 y 反查 x，要求 y 严格单调。',(y,p)=>{
    const sign=Math.sign(p[1][1]-p[0][1])
    if(p.some((a,i)=>i&&(a[1]-p[i-1][1])*sign<=0))throw Error('纵坐标必须严格单调')
    if(sign<0)p.reverse()
    const i=segment(y,p.map(([x,v])=>[v,x])),[a,b]=p[i-1],[c,d]=p[i]
    return a+(c-a)*((y-b)/(d-b))
  })
  points('lagrange','拉格朗日多项式插值','最多 12 点，高阶插值可能振荡。',(x,p)=>{
    if(p.length>12)throw Error('请选取附近最多 12 个点')
    segment(x,p)
    return p.reduce((s,[a,b],i)=>s+p.reduce((v,[c],j)=>i===j?v:v*((x-c)/(a-c)),b),0)
  })
  points('spline','自然三次样条插值','两端二阶导数取零。',(x,p)=>{
    const k=segment(x,p),n=p.length
    const h=p.slice(1).map(([a],i)=>a-p[i][0])
    const slope=h.map((v,i)=>(p[i+1][1]-p[i][1])/v)
    // 追赶法求节点二阶导数
    const c=[0],m=[0]
    for(let i=1;i<n-1;i++){
      const d=2*(h[i-1]+h[i])-h[i-1]*c[i-1]
      c[i]=h[i]/d
      m[i]=(6*(slope[i]-slope[i-1])-h[i-1]*m[i-1])/d
    }
    m[n-1]=0
    for(let i=n-2;i>0;i--)m[i]-=c[i]*m[i+1]
    const w=h[k-1],b=(x-p[k-1][0])/w,a=1-b
    return a*p[k-1][1]+b*p[k][1]+((a**3-a)*m[k-1]+(b**3-b)*m[k])*w*w/6
  })
  calc('numan-rich','math','理查森外推','粗网格估计,细网格估计,步长缩小倍数 (>1),误差阶 (>0)','1.2,1.05,2,2',(a,b,r,p)=>{
    if(r<=1||p<=0)throw Error('缩小倍数须大于 1，误差阶须为正')
    return b+(b-a)/Math.expm1(p*Math.log(r))
  })
})()
