;(()=>{
  const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'})
  const split=s=>Array.from(segmenter.segment(s),x=>x.segment)
  function pair(id,name,desc,fn){
    add('cmp-'+id,'text',name,'分两行输入，按可见字符簇比较。'+desc,'春风又绿江南岸\n春风再绿江南岸',{'比较':s=>{
      const rows=s.replace(/\r\n?/g,'\n').split('\n')
      if(rows.length!==2||rows.some(x=>!x))throw Error('请输入两行非空文字')
      if(s.length>12000)throw Error('请缩短至 12000 个字符以内')
      const [a,b]=rows.map(split)
      if(a.length*b.length>4000000)throw Error('两行长度乘积不能超过 400 万')
      return fn(a,b)
    }})
  }
  function align(a,b,mode){
    const row=new Uint32Array(b.length+1)
    if(mode==='edit')for(let j=0;j<=b.length;j++)row[j]=j
    let best=0,end=0
    for(let i=1;i<=a.length;i++){
      let prev=row[0]
      if(mode==='edit')row[0]=i
      for(let j=1;j<=b.length;j++){
        const up=row[j],same=a[i-1]===b[j-1]
        if(mode==='edit')row[j]=same?prev:1+Math.min(prev,up,row[j-1])
        else if(same)row[j]=prev+1
        else row[j]=mode==='substring'?0:Math.max(up,row[j-1])
        if(row[j]>best){best=row[j];end=i}
        prev=up
      }
    }
    return mode==='substring'?a.slice(end-best,end).join(''):row[b.length]
  }
  pair('edit','文本编辑距离','插入、删除、替换各计一次',(a,b)=>String(align(a,b,'edit')))
  pair('substring','最长公共子串','找出连续相同的最长片段',(a,b)=>align(a,b,'substring')||'没有公共片段')
  pair('lcs','最长公共子序列长度','允许跳过字符，保留原顺序',(a,b)=>String(align(a,b,'lcs')))
  pair('edges','公共前后缀','分别查找相同开头与结尾',(a,b)=>{
    let i=0,j=0
    while(i<a.length&&a[i]===b[i])i++
    while(j<a.length&&a.at(-1-j)===b.at(-1-j))j++
    return '前缀：'+(a.slice(0,i).join('')||'无')+'\n后缀：'+(a.slice(a.length-j).join('')||'无')
  })
  pair('position','逐字差异定位','逐位置对照，不自动对齐插入项',(a,b)=>{
    const out=[]
    for(let i=0;i<Math.max(a.length,b.length);i++)
      if(a[i]!==b[i])out.push((i+1)+'\t'+(a[i]??'〈缺失〉')+' → '+(b[i]??'〈缺失〉'))
    return out.join('\n')||'两行相同'
  })
  pair('anagram','字符重排检查','忽略排列顺序，列出增减的字符和数量',(a,b)=>{
    const counts=new Map()
    for(const x of a)counts.set(x,(counts.get(x)||0)-1)
    for(const x of b)counts.set(x,(counts.get(x)||0)+1)
    return [...counts].filter(([,v])=>v).map(([x,v])=>JSON.stringify(x)+' '+(v>0?'+':'')+v).join('\n')||'字符及数量相同'
  })
  pair('dice','双字符相似度','按相邻字符对计算 Sørensen–Dice 系数，保留重复次数',(a,b)=>{
    if(a.length<2||b.length<2)throw Error('每行至少两个字符')
    const counts=new Map()
    let hits=0
    for(const row of [a,b])for(let i=1;i<row.length;i++){
      const k=JSON.stringify([row[i-1],row[i]]),n=counts.get(k)||0
      if(row===a)counts.set(k,n+1)
      else if(n){hits++;counts.set(k,n-1)}
    }
    return (2*hits/(a.length+b.length-2)).toFixed(6)
  })
  pair('find','重叠匹配位置','在首行查找第二行，起始位置从 1 开始',(a,b)=>{
    const hits=[]
    for(let i=0;i<=a.length-b.length;i++)if(b.every((x,j)=>a[i+j]===x))hits.push(i+1)
    return hits.join(', ')||'未找到'
  })
})()
