;(()=>{
  const sample='编号\t品名\t库存\n01\t铅笔\t8\n02\t钢笔\t4\n\n编号\t品名\t库存\n01\t铅笔\t6\n03\t橡皮\t9'
  function table(text){
    const [cols,...rows]=text.split('\n').map(r=>r.split('\t'))
    if(!rows.length||cols.length<2||cols.some(c=>!c.trim())||new Set(cols).size!==cols.length)
      throw Error('每表至少两列和一行数据，表头不可为空或重复')
    const data=new Map()
    for(const row of rows){
      if(row.length!==cols.length)throw Error('数据列数与表头不符')
      if(!row[0].trim()||data.has(row[0]))throw Error('首列不能为空或重复，请检查编号 '+row[0])
      data.set(row[0],row)
    }
    return {cols,data}
  }
  function tool(id,name,desc,fn){
    add('recon-'+id,'office',name,'粘贴两张带表头的制表符表格，空行分隔，首列为唯一键。'+desc,sample,{'核对':s=>{
      if(s.length>500000)throw Error('请分批输入，每次最多 50 万字符')
      const parts=s.replace(/\r\n?/g,'\n').replace(/^\n+|\n+$/g,'').split(/\n\n+/)
      if(parts.length!==2)throw Error('请用空行分隔两张表')
      const [a,b]=parts.map(table)
      const out=fn(a,b)
      return out.length>1?out.map(r=>r.join('\t')).join('\n'):'没有符合条件的记录'
    }})
  }
  tool('new','双表新增记录','列出仅在第二张表出现的记录',(a,b)=>[b.cols,...[...b.data.values()].filter(r=>!a.data.has(r[0]))])
  tool('schema','双表列结构检查','比较两张表的列名和顺序',(a,b)=>{
    const left=new Map(a.cols.map((x,i)=>[x,i+1])), right=new Map(b.cols.map((x,i)=>[x,i+1]))
    return [['字段','原列号','新列号'],...[...new Set([...a.cols,...b.cols])].filter(x=>left.get(x)!==right.get(x)).map(x=>[x,left.get(x)??'新增',right.get(x)??'删除'])]
  })
  tool('order','按清单重排明细','按第一张表的编号顺序排列第二张表，未列出的记录保留在末尾',(a,b)=>{
    const out=[b.cols]
    for(const key of a.data.keys())if(b.data.has(key)){
      out.push(b.data.get(key))
      b.data.delete(key)
    }
    return out.concat([...b.data.values()])
  })
  tool('fill','按编号补齐空单元格','仅用第二张表的同名字段补空，保留已有值和原行序',(a,b)=>{
    const positions=new Map(b.cols.map((c,i)=>[c,i]))
    return [a.cols,...[...a.data].map(([key,row])=>row.map((x,i)=>{
      const j=positions.get(a.cols[i])
      return x===''&&j ? b.data.get(key)?.[j]??'' : x
    }))]
  })
  tool('missing','双表缺失记录','列出第一张表中未在第二张表找到的记录',(a,b)=>[a.cols,...[...a.data.values()].filter(r=>!b.data.has(r[0]))])
  tool('changes','双表字段变更明细','只比较共同编号下的同名字段，按原文精确比较',(a,b)=>{
    const out=[['编号','字段','原值','新值']]
    const index=new Map(b.cols.map((c,i)=>[c,i]))
    let size=0
    for(const [key,row] of a.data){
      const other=b.data.get(key)
      if(!other)continue
      for(let i=1;i<a.cols.length;i++){
        const col=a.cols[i],j=index.get(col)
        if(j&&row[i]!==other[j]){
          size+=key.length+col.length+row[i].length+other[j].length+4
          if(size>1000000)throw Error('差异过多，请分批核对')
          out.push([key,col,row[i],other[j]])
        }
      }
    }
    return out
  })
  tool('join','双表横向关联','按编号匹配，保留左表全部行，右表未匹配处留空',(a,b)=>{
    if(a.data.size*b.cols.length>500000)throw Error('合并结果过大，请分批处理')
    const blank=Array(b.cols.length-1).fill('')
    return [[...a.cols,...b.cols.slice(1).map(c=>'右表.'+c)],...[...a.data].map(([k,r])=>r.concat(b.data.get(k)?.slice(1)??blank))]
  })
  tool('upsert','按编号更新主表','同名列可换序。第二张表整行覆盖同编号，新增行追加到末尾',(a,b)=>{
    const positions=new Map(b.cols.map((c,i)=>[c,i]))
    const order=a.cols.map(c=>positions.get(c))
    if(order[0]!==0||order.includes(undefined)||a.cols.length!==b.cols.length)throw Error('两张表的首列名和字段集合必须相同')
    for(const [key,row] of b.data)a.data.set(key,order.map(i=>row[i]))
    return [a.cols,...a.data.values()]
  })
})()
