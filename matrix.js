;(()=>{
  function parse(s){
    if(s.length>100000)throw Error('请将输入限制在 10 万字符以内')
    const rows=s.trim().split(/\r?\n/).map(line=>line.trim().split(/\s*[,，]\s*|\s+/).map(x=>{
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x)||!Number.isFinite(+x))throw Error('请使用空格或逗号分隔有限数字')
      return +x
    }))
    if(rows.some(row=>row.length!==rows[0].length))throw Error('每行的列数必须相同')
    return rows
  }
  function fmt(x){
    if(!Number.isFinite(x))throw Error('结果超出数值范围')
    return String(+x.toPrecision(12))
  }
  const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0)
  const show=a=>a.map(row=>row.map(fmt).join('\t')).join('\n')
  function vectors(id,name,desc,fn){
    add('vec-'+id,'matrix',name,desc,'1 2 3\n4 5 6',{'计算':s=>{
      const v=parse(s)
      if(v.length!==2)throw Error('请分两行输入两个等长向量')
      return fn(...v)
    }})
  }
  vectors('dot','向量点积','每行一个向量，分量用空格分隔',(a,b)=>fmt(dot(a,b)))
  vectors('cross','向量叉积','分两行输入三维向量，计算 a × b',(a,b)=>{
    if(a.length!==3)throw Error('每个向量需有三个分量')
    return show([a.map((_,i)=>{
      const j=(i+1)%3,k=(i+2)%3
      return a[j]*b[k]-a[k]*b[j]
    })])
  })
  vectors('angle','向量夹角','两行非零向量，计算夹角和余弦相似度',(a,b)=>{
    const x=Math.hypot(...a),y=Math.hypot(...b)
    if(!x||!y||!Number.isFinite(x)||!Number.isFinite(y))throw Error('向量长度必须有限且大于零')
    const c=Math.max(-1,Math.min(1,dot(a.map(v=>v/x),b.map(v=>v/y))))
    return '夹角 '+fmt(Math.acos(c)*180/Math.PI)+'°\n余弦相似度 '+fmt(c)
  })
  vectors('project','向量投影','将第一行向量正交投影到第二行方向',(a,b)=>{
    const n=Math.hypot(...b)
    if(!n||!Number.isFinite(n))throw Error('请检查第二个向量的长度')
    const unit=b.map(x=>x/n),scale=dot(a,unit)
    return show([unit.map(x=>x*scale)])
  })
  const example='1 2\n3 4'
  add('mat-product','matrix','矩阵乘法','矩阵间空一行，每行用空格分列',example+'\n\n2 0\n1 2',{'相乘':s=>{
    const m=s.trim().split(/\r?\n\s*\r?\n/)
    if(m.length!==2)throw Error('请用空行分隔两个矩阵')
    const [a,b]=m.map(parse)
    if(a[0].length!==b.length)throw Error('左矩阵列数必须等于右矩阵行数')
    if(a.length*b.length*b[0].length>1000000||a.length*b[0].length>10000)throw Error('矩阵过大，请减小维度')
    const cols=b[0].map((_,i)=>b.map(row=>row[i]))
    return show(a.map(row=>cols.map(col=>dot(row,col))))
  }})
  function square(id,name,fn,sample=example,desc='输入方阵，每行用空格分列，最多 64 阶'){
    add('mat-'+id,'matrix',name,desc,sample,{'计算':s=>{
      const a=parse(s)
      if(a.length!==a[0].length||a.length>64)throw Error('请输入不超过 64 阶的方阵')
      return fn(a)
    }})
  }
  square('trace','矩阵的迹',a=>fmt(a.reduce((n,row,i)=>n+row[i],0)))
  function eliminate(a,inverse){
    let det=1
    const identity=a.map((_,i)=>a.map((_,j)=>Number(i===j)))
    for(let i=0;i<a.length;i++){
      let pivot=i
      for(let j=i+1;j<a.length;j++)if(Math.abs(a[j][i])>Math.abs(a[pivot][i]))pivot=j
      if(pivot!==i){
        for(const m of [a,identity])[m[i],m[pivot]]=[m[pivot],m[i]]
        det=-det
      }
      const d=a[i][i]
      if(!d){
        if(inverse)throw Error('矩阵奇异，无法求逆')
        return '0'
      }
      det*=d
      for(const m of [a,identity])m[i]=m[i].map(x=>x/d)
      for(let j=0;j<a.length;j++)if(j!==i){
        const f=a[j][i]
        for(const m of [a,identity])m[j]=m[j].map((x,k)=>x-f*m[i][k])
      }
    }
    return inverse?show(identity):fmt(det)
  }
  square('det','行列式计算',a=>eliminate(a,false))
  square('inverse','逆矩阵计算',a=>eliminate(a,true))
  vectors('dist','向量距离','两行等长向量，计算欧氏、曼哈顿和切比雪夫距离',(a,b)=>{
    const d=a.map((x,i)=>Math.abs(x-b[i]))
    return '欧氏 '+fmt(Math.hypot(...d))+'\n曼哈顿 '+fmt(d.reduce((x,y)=>x+y))+'\n切比雪夫 '+fmt(Math.max(...d))
  })
  vectors('outer','向量外积矩阵','两行等长向量，计算列向量与行向量的张量积',(a,b)=>{
    if(a.length>100)throw Error('向量最多 100 维')
    return show(a.map(x=>b.map(y=>x*y)))
  })
  vectors('reflect','向量镜面反射','第一行为入射向量，第二行为非零法向量',(a,b)=>{
    const n=Math.hypot(...b)
    if(!n||!Number.isFinite(n))throw Error('法向量长度须有限且非零')
    const u=b.map(x=>x/n), k=2*dot(a,u)
    return show([a.map((x,i)=>x-k*u[i])])
  })
  function rectangular(id,name,desc,fn){
    add('mat-'+id,'matrix',name,desc,'1 2 3\n4 5 6',{'计算':s=>{
      const a=parse(s)
      if(a.length>128||a[0].length>128)throw Error('行列数均不得超过 128')
      return fn(a)
    }})
  }
  const transpose=a=>a[0].map((_,i)=>a.map(row=>row[i]))
  rectangular('transpose','矩阵转置','交换行列，输出制表符分隔的数值',a=>show(transpose(a)))
  rectangular('gram','Gram 矩阵','每行一个向量，计算所有两两内积',a=>show(a.map(r=>a.map(q=>dot(r,q)))))
  rectangular('norm','矩阵范数','计算列和、行和与 Frobenius 范数',a=>{
    const maxSum=m=>Math.max(...m.map(r=>r.reduce((v,x)=>v+Math.abs(x),0)))
    return '1 范数 '+fmt(maxSum(transpose(a)))+'\n无穷范数 '+fmt(maxSum(a))+'\nFrobenius '+fmt(Math.hypot(...a.flat()))
  })
  rectangular('unit','行向量单位化','按行缩放，使每行的欧氏长度为 1',a=>show(a.map(r=>{
    const n=Math.hypot(...r)
    if(!n||!Number.isFinite(n))throw Error('各行长度须有限且非零')
    return r.map(x=>x/n)
  })))
  rectangular('center','矩阵列中心化','每列减去该列的均值',a=>show(transpose(transpose(a).map(col=>{
    const mean=col.reduce((s,x)=>s+x,0)/col.length
    return col.map(x=>x-mean)
  }))))
  rectangular('cov','样本协方差矩阵','每行一个观测，每列一个变量，分母为样本数减一',a=>{
    if(a.length<2)throw Error('至少输入两行观测')
    const cols=transpose(a).map(col=>{
      const m=col.reduce((s,x)=>s+x,0)/col.length
      return col.map(x=>x-m)
    })
    return show(cols.map(r=>cols.map(q=>dot(r,q)/(a.length-1))))
  })
  square('diagonal','矩阵对角线提取',a=>'主对角线\n'+show([a.map((r,i)=>r[i])])+'\n副对角线\n'+show([a.map((r,i)=>r[a.length-1-i])]))
  square('split','对称与反对称分解',a=>{
    const part=k=>show(a.map((r,i)=>r.map((x,j)=>x/2+k*a[j][i]/2)))
    return '对称部分\n'+part(1)+'\n反对称部分\n'+part(-1)
  })
  square('cholesky','Cholesky 分解',a=>{
    const l=a.map(r=>r.map(()=>0))
    for(let i=0;i<a.length;i++)for(let j=0;j<=i;j++){
      if(a[i][j]!==a[j][i])throw Error('矩阵必须对称')
      const x=a[i][j]-dot(l[i],l[j])
      if(i===j&&x<=0)throw Error('矩阵非正定或数值精度不足')
      l[i][j]=i===j?Math.sqrt(x):x/l[j][j]
    }
    return show(l)
  },'4 2\n2 5','输入实对称正定矩阵，输出满足 A = LLᵀ 的下三角矩阵 L')
  for(const [id,name,op] of [['add','矩阵加减',(x,y)=>x+y],['hadamard','矩阵逐元素乘积',(x,y)=>x*y],['kron','矩阵克罗内克积',null]]){
    const run=f=>s=>{
      const rows=s.trim().split(/\r?\n\s*\r?\n/)
      if(rows.length!==2)throw Error('请用空行分隔两个矩阵')
      const [a,b]=rows.map(parse)
      if(!f){
        if(a.length*a[0].length*b.length*b[0].length>10000)throw Error('结果最多 10000 个元素')
        return show(a.flatMap(r=>b.map(q=>r.flatMap(x=>q.map(y=>x*y)))))
      }
      if(a.length!==b.length||a[0].length!==b[0].length)throw Error('两个矩阵须同形')
      return show(a.map((r,i)=>r.map((x,j)=>f(x,b[i][j]))))
    }
    add('mat-'+id,'matrix',name,'两矩阵间空一行，每行用空格分列',example+'\n\n2 0\n1 2',
      id==='add'?{'相加':run(op),'相减':run((x,y)=>x-y)}:{'计算':run(op)})
  }
})()
