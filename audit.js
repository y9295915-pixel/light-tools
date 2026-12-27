;(()=>{
  const sample='编号,城市,金额,日期,备注\n001,北京,12,2026-01-01,\n002, 上海 ,待定,2026-02-30,\n001,北京,,2026-01-03,'
  const blank=x=>!x.trim()
  const numeric=x=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x.trim())&&Number.isFinite(+x)
  function audit(id,name,desc,fn,key=''){
    add('audit-'+id,'data',name,desc+'。'+(key?'首行填列名，随后':'直接')+'粘贴带表头的 CSV',key?key+'\n'+sample:sample,{'检查':s=>{
      if(s.length>500000)throw Error('请分批输入，每次最多 50 万字符')
      const pos=s.indexOf('\n')
      if(key&&pos<0)throw Error('列名后请换行粘贴表格')
      const [h,...rows]=csv(key?s.slice(pos+1):s)
      if(!rows.length||rows.length>5000||h.length>100)throw Error('请输入 1 至 5000 条数据，最多 100 列')
      const j=rows.findIndex(r=>r.length!==h.length)
      if(j>=0)throw Error('第 '+(j+1)+' 条数据与表头列数不同')
      const k=key?h.indexOf(s.slice(0,pos).trim()):-1
      if(key&&(k<0||h.lastIndexOf(h[k])!==k))throw Error('指定列名不存在或不唯一')
      const out=fn(h,rows,k)
      return out.length>1?table(out):'未找到符合条件的记录'
    }})
  }
  function profile(id,name,desc,labels,fn){
    audit(id,name,desc,(h,rows)=>[['列号','列名',...labels],...h.map((col,i)=>[i+1,col,...fn(rows.map(r=>r[i]))].map(String))])
  }
  profile('missing','列缺失率','纯空白按缺失处理',['缺失数','缺失率'],a=>{
    const n=a.filter(blank).length
    return [n,(100*n/a.length).toFixed(2)+'%']
  })
  profile('unique','候选主键检查','逐列检查是否非空且唯一，保留前导零',['非空不同值','重复次数','可作主键'],a=>{
    const b=a.filter(x=>!blank(x)),n=new Set(b).size
    return [n,b.length-n,n===a.length?'是':'否']
  })
  profile('width','字段长度分布','按 Unicode 码点计，忽略空白单元格',['最短','最长','平均'],a=>{
    const b=a.filter(x=>!blank(x)).map(x=>[...x].length)
    return b.length?[Math.min(...b),Math.max(...b),(b.reduce((x,y)=>x+y)/b.length).toFixed(2)]:['','','']
  })
  profile('type','列类型概览','统计数字、布尔、其他文本和空白',['数字','布尔','其他文本','空白'],a=>{
    const n=[0,0,0,0]
    for(const x of a)n[blank(x)?3:numeric(x)?0:/^(true|false)$/i.test(x.trim())?1:2]++
    return n
  })
  profile('mode','高频值占比','忽略空值，并列时取首次出现的值',['最高频值','出现次数','占非空比例'],a=>{
    const m=new Map(),b=a.filter(x=>!blank(x))
    for(const x of b)m.set(x,(m.get(x)||0)+1)
    const [x,n]=[...m].sort((x,y)=>y[1]-x[1])[0]||['',0]
    return [x,n,n?(100*n/b.length).toFixed(2)+'%':'']
  })
  function locate(id,name,desc,test,key=''){
    audit(id,name,desc,(h,rows,k)=>{
      const out=[['数据序号','列号','列名','原值']]
      let size=0
      rows.forEach((r,i)=>r.forEach((x,j)=>{
        if((k<0||k===j)&&test(x)){
          size+=h[j].length+x.length+20
          if(size>500000)throw Error('命中结果过多，请分批检查')
          out.push([String(i+1),String(j+1),h[j],x])
        }
      }))
      return out
    },key)
  }
  locate('space','首尾空白定位','列出含首尾空白的单元格',x=>x.trim()!==x)
  locate('multiline','跨行单元格定位','查找字段内的换行符',x=>/[\r\n]/.test(x))
  locate('zero','前导零编号定位','查找转为数字后会丢失前导零的编号',x=>/^0\d+$/.test(x))
  locate('precision','超长整数定位','查找超出安全整数范围的十进制整数',x=>/^[+-]?\d+$/.test(x)&&!Number.isSafeInteger(+x))
  locate('number','非数字值定位','忽略空值，支持十进制和科学计数法',x=>!blank(x)&&!numeric(x),'金额')
  locate('date','非法日期定位','检查非空值是否为有效 YYYY-MM-DD 日期',x=>{
    if(blank(x))return false
    const d=new Date(x+'T00:00:00Z')
    return !/^\d{4}-\d\d-\d\d$/.test(x)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==x
  },'日期')
  audit('duplicates','重复键明细','按指定列列出全部重复记录，忽略空键',(h,rows,k)=>{
    const m=new Map()
    for(const r of rows)m.set(r[k],(m.get(r[k])||0)+1)
    return [h,...rows.filter(r=>!blank(r[k])&&m.get(r[k])>1)]
  },'编号')
  audit('complete','完整记录提取','仅保留所有列均非空的记录',(h,rows)=>[h,...rows.filter(r=>!r.some(blank))])
  audit('empty','移除全空列','删除所有数据均为空白的列',(h,rows)=>{
    const keep=h.map((_,i)=>rows.some(r=>!blank(r[i])))
    if(!keep.some(Boolean))throw Error('所有列都为空')
    return [h,...rows].map(r=>r.filter((_,i)=>keep[i]))
  })
  audit('fill','向下填充空值','指定列沿用上方最近的非空值，开头空值保持不变',(h,rows,k)=>{
    let last=''
    for(const r of rows)if(blank(r[k]))r[k]=last;else last=r[k]
    return [h,...rows]
  },'金额')
})()
