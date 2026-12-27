;(()=>{
  const sample='1,-3,2', pair=sample+'\n1,-1'
  function trim(a){
    const i=a.findIndex(x=>x!==0)
    return i<0?[0]:a.slice(i)
  }
  function parse(row){
    const fields=row.trim().split(/\s*[,，]\s*|\s+/)
    if(fields.length>101||fields.some(x=>!x||!Number.isFinite(+x)))throw Error('每行输入 1 至 101 个有限数值')
    return fields.map(Number)
  }
  function format(a){
    return trim(a).map(x=>{
      if(!Number.isFinite(x))throw Error('结果超出计算范围')
      return +x.toPrecision(12)
    }).join(', ')
  }
  function tool(id,name,desc,example,fn){
    add('poly-'+id,'math',name,'系数按降幂排列，缺项填 0。'+desc,example,{'计算':s=>{
      const rows=s.trim().split(/\r?\n/)
      if(rows.length!==fn.length)throw Error('请输入 '+fn.length+' 行')
      const args=rows.map(parse)
      args[0]=trim(args[0])
      if(['sum','sub','mul','div','compose'].includes(id))args[1]=trim(args[1])
      const result=fn(...args)
      if(/Infinity|NaN/.test(result))throw Error('结果超出计算范围')
      return result
    }})
  }
  function sum(a,b,sign=1){
    const n=Math.max(a.length,b.length)
    return trim(Array.from({length:n},(_,i)=>(a[i+a.length-n]??0)+sign*(b[i+b.length-n]??0)))
  }
  function mul(a,b){
    const result=Array(a.length+b.length-1).fill(0)
    a.forEach((x,i)=>b.forEach((y,j)=>result[i+j]+=x*y))
    return trim(result)
  }
  function scalar(a){
    if(a.length!==1)throw Error('该行只能输入一个数')
    return a[0]
  }
  const value=(a,x)=>a.reduce((v,c)=>v*x+c,0)
  const derivative=a=>trim(a.slice(0,-1).map((x,i)=>x*(a.length-1-i)))
  const integral=a=>[...a.map((x,i)=>x/(a.length-i)),0]
  const compose=(a,b)=>a.reduce((r,c)=>sum(mul(r,b),[c]),[0])
  tool('sum','多项式加法','两行分别输入两个多项式',pair,(a,b)=>format(sum(a,b)))
  tool('sub','多项式减法','第一行减第二行',pair,(a,b)=>format(sum(a,b,-1)))
  tool('mul','多项式乘法','两行分别输入两个多项式',pair,(a,b)=>format(mul(a,b)))
  tool('div','多项式长除法','第一行被除式，第二行除式',pair,(a,b)=>{
    if(!b[0])throw Error('除式不能为零')
    const q=[]
    for(let i=0;i<=a.length-b.length;i++){
      const c=a[i]/b[0]
      q.push(c)
      for(let j=1;j<b.length;j++)a[i+j]-=c*b[j]
    }
    return '商：'+format(q)+'\n余式：'+format(a.slice(q.length))
  })
  tool('eval','多项式求值','第二行输入 x',sample+'\n3',(a,x)=>format([value(a,scalar(x))]))
  tool('diff','多项式求导','输入一行系数',sample,a=>format(derivative(a)))
  tool('int','多项式原函数','积分常数取 0',sample,a=>format(integral(a)))
  tool('area','多项式定积分','第二、三行分别输入下限和上限',sample+'\n0\n3',(a,l,r)=>{
    const f=integral(a)
    return format([value(f,scalar(r))-value(f,scalar(l))])
  })
  tool('compose','多项式复合','两行依次输入外层与内层，输出 f(g(x))',pair,(a,b)=>{
    if((a.length-1)*(b.length-1)>500)throw Error('复合后次数不能超过 500')
    return format(compose(a,b))
  })
  tool('shift','多项式平移','第二行输入 h，输出 f(x−h)',sample+'\n1',(a,h)=>format(compose(a,[1,-scalar(h)])))
  tool('tangent','曲线切线方程','第二行输入切点横坐标，输出斜率和截距',sample+'\n2',(a,p)=>{
    const x=scalar(p), k=value(derivative(a),x)
    return '斜率：'+format([k])+'\n截距：'+format([value(a,x)-x*k])
  })
  tool('power','多项式乘方','第二行输入正整数指数，最高 100 次幂',sample+'\n3',(a,p)=>{
    const n=scalar(p)
    if(!Number.isInteger(n)||n<1||n>100||(a.length-1)*n>500)throw Error('指数限 1 至 100，结果次数不超过 500')
    let r=[1]
    for(let i=0;i<n;i++)r=mul(r,a)
    return format(r)
  })
  tool('parts','多项式奇偶分解','按幂次拆分，输出两组系数',sample,a=>{
    const part=n=>format(a.map((v,i)=>(a.length-i-1)%2===n?v:0))
    return '奇次项：'+part(1)+'\n偶次项：'+part(0)
  })
  add('poly-roots','math','由实根构造多项式','输入一行实根，保留重数。输出首一多项式的降幂系数','0,1,2',{'构造':s=>{
    const roots=parse(s)
    if(roots.length>100)throw Error('请输入 1 至 100 个实根')
    return format(roots.reduce((a,x)=>mul(a,[1,-x]),[1]))
  }})
  tool('bound','多项式根的模上界','用柯西界估计全部根的最大模',sample,a=>{
    if(a.length<2)throw Error('请输入非常数多项式')
    return String(1+Math.max(...a.slice(1).map(x=>Math.abs(x/a[0]))))
  })
})()
