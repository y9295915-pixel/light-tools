;(()=>{
  const sample='8,10,9,12,15,13,18'
  const sum=a=>a.reduce((s,x)=>s+x,0)
  const mean=a=>sum(a)/a.length
  const sort=a=>a.sort((a,b)=>a-b)
  function fmt(x){
    if(!Number.isFinite(x))throw Error('结果超出计算范围')
    return String(+x.toPrecision(10))
  }
  function tool(id,name,desc,fn,param){
    const example=param===undefined?sample:sample+'\n'+param
    add('ts-'+id,'data',name,'首行按时间顺序输入等间隔数值。'+desc,example,{'分析':s=>{
      const lines=s.trim().split(/\r?\n/)
      const a=lines[0].trim().split(/\s*[,，]\s*|\s+/)
      if(a.length<2||a.length>10000||a.some(x=>!x||!Number.isFinite(+x)))throw Error('请输入 2 至 10000 个数值')
      if(lines.length!==(param===undefined?1:2))throw Error('请按示例检查行数')
      const k=Number(lines[1])
      if(param!==undefined&&(!Number.isFinite(k)||k<=0))throw Error('第二行需要一个正数')
      const result=fn(a.map(Number),k)
      return Array.isArray(result)?result.map(fmt).join(', '):result
    }})
  }
  function windowed(id,name,fn){
    tool(id,name,'第二行填窗口长度（最多 500），从首个完整窗口开始输出',(a,k)=>{
      if(!Number.isInteger(k)||k>Math.min(a.length,500))throw Error('窗口长度须为不超过序列长度和 500 的正整数')
      return a.slice(k-1).map((_,i)=>fn(a.slice(i,i+k)))
    },3)
  }
  windowed('median','滚动中位数',a=>{
    sort(a)
    return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
  })
  windowed('std','滚动标准差',a=>{
    const m=mean(a)
    return Math.sqrt(mean(a.map(x=>(x-m)**2)))
  })
  windowed('range','滚动极差',a=>Math.max(...a)-Math.min(...a))
  windowed('wma','线性加权移动平均',a=>sum(a.map((x,i)=>x*(i+1)))/(a.length*(a.length+1)/2))
  tool('ema','指数平滑序列','第二行填平滑系数 α，取首值为初值',(a,k)=>{
    if(k>1)throw Error('平滑系数不能超过 1')
    let v=a[0]
    return a.map(x=>v=k*x+(1-k)*v)
  },0.3)
  tool('season','季节差分','第二行填周期，每项减去上一周期的对应值',(a,k)=>{
    if(!Number.isInteger(k)||k>=a.length)throw Error('周期必须为小于序列长度的正整数')
    return a.slice(k).map((x,i)=>x-a[i])
  },3)
  tool('acf','滞后自相关','第二行填滞后阶数，以全序列离差平方和归一化',(a,k)=>{
    if(!Number.isInteger(k)||k>=a.length)throw Error('阶数必须为小于序列长度的正整数')
    const m=mean(a),d=a.map(x=>x-m),v=sum(d.map(x=>x*x))
    if(!v)throw Error('常数序列没有可计算的相关系数')
    return fmt(sum(d.slice(k).map((x,i)=>x*d[i]))/v)
  },1)
  tool('change','逐期环比变化率','相邻差值除以前一期数值，输出百分数',a=>{
    if(a.slice(0,-1).includes(0))throw Error('前一期不能为零')
    return a.slice(1).map((x,i)=>fmt((x/a[i]-1)*100)+'%').join(', ')
  })
  tool('base','定基指数序列','第一期设为 100，其余按同一基准换算',a=>{
    if(!a[0])throw Error('基期不能为零')
    return a.map(x=>x/a[0]*100)
  })
  tool('turn','局部峰谷定位','严格高于或低于左右邻点，序号从 1 起',a=>{
    const out=[]
    for(let i=1;i<a.length-1;i++){
      if(a[i]>Math.max(a[i-1],a[i+1]))out.push('峰值')
      else if(a[i]<Math.min(a[i-1],a[i+1]))out.push('谷值')
      else continue
      out[out.length-1]+=' · 第 '+(i+1)+' 期 · '+fmt(a[i])
    }
    return out.join('\n')||'没有严格峰谷'
  })
  tool('streak','最长连续上升区间','统计严格递增的最长区间，并列取最早一段',a=>{
    let start=0,best=0,n=1
    for(let i=1;i<a.length;i++){
      if(a[i]<=a[i-1])start=i
      if(i-start+1>n){best=start;n=i-start+1}
    }
    return n===1?'没有连续上升':'第 '+(best+1)+' 至 '+(best+n)+' 期，连续上升 '+(n-1)+' 次'
  })
  tool('detrend','线性去趋势','减去最小二乘拟合的直线趋势',a=>{
    const m=mean(a),c=(a.length-1)/2
    const slope=sum(a.map((x,i)=>(i-c)*(x-m)))*12/(a.length*(a.length**2-1))
    return a.map((x,i)=>x-m-(i-c)*slope)
  })
  tool('block','分段降采样','第二行填每组长度，按不重叠分组取均值，保留末尾不足一组的数据',(a,k)=>{
    if(!Number.isInteger(k)||k>a.length)throw Error('组长须为不超过序列长度的正整数')
    return Array.from({length:Math.ceil(a.length/k)},(_,i)=>mean(a.slice(i*k,(i+1)*k)))
  },2)
  tool('upsample','线性插值加密','第二行填每个间隔等分数，保留首尾点',(a,k)=>{
    if(!Number.isInteger(k)||k<2||(a.length-1)*k>50000)throw Error('等分数须为至少 2 的整数，最多输出 50001 点')
    const out=[a[0]]
    for(let i=1;i<a.length;i++){
      for(let j=1;j<k;j++)out.push(a[i-1]+(a[i]-a[i-1])*j/k)
      out.push(a[i])
    }
    return out
  },2)
  tool('integral','梯形累计积分','第二行填采样间隔，初始积分为 0',(a,k)=>{
    let total=0
    return [0,...a.slice(1).map((x,i)=>total+=(x+a[i])*k/2)]
  },0.5)
})()
