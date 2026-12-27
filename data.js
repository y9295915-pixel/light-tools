function csv(source,sep=','){
  const rows=[]
  let row=[],field='',quoted=false,closed=false
  source=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n$/,'')
  for(let i=0;i<source.length;i++){
    const c=source[i]
    if(quoted){
      if(c!=='"')field+=c
      else if(source[i+1]==='"'){field+='"';i++}
      else{quoted=false;closed=true}
    }else if(c===sep||c==='\n'){
      row.push(field);field='';closed=false
      if(c==='\n'){rows.push(row);row=[]}
    }else if(closed)throw Error('引号结束后应为分隔符或换行')
    else if(c==='"'){
      if(field)throw Error('字段内的引号需成对转义')
      quoted=true
    }else field+=c
  }
  if(quoted)throw Error('引号未闭合')
  rows.push([...row,field])
  if(rows.some(r=>r.length!==rows[0].length))throw Error('各行列数不同，请检查分隔符')
  return rows
}
function table(rows,sep=','){
  return rows.map(row=>row.map(v=>{
    const s=String(v??'')
    return s.includes(sep)||/["\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
  }).join(sep)).join('\n')
}
const example='城市,月份,销量\n杭州,三月,120\n南京,三月,95'
add('csv','data','CSV 转 JSON','将带表头的表格转为对象数组',example,{'转换':s=>{
  const [keys,...rows]=csv(s)
  if(keys.some(k=>!k.trim())||new Set(keys).size!==keys.length)throw Error('表头不能为空或重复')
  return JSON.stringify(rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))),null,2)
}})
add('jsoncsv','data','JSON 转 CSV','将对象数组整理为表格文本','[{"城市":"杭州","销量":120},{"城市":"南京","销量":95}]',{'转换':s=>{
  let rows
  try{rows=JSON.parse(s)}catch{throw Error('请检查 JSON 格式')}
  if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('请输入非空对象数组')
  const keys=[...new Set(rows.flatMap(Object.keys))]
  if(!keys.length||keys.length*rows.length>1000000)throw Error('表格为空或超过一百万个单元格')
  return table([keys,...rows.map(r=>keys.map(k=>{
    const v=Object.hasOwn(r,k)?r[k]:''
    return v&&typeof v==='object'?JSON.stringify(v):v
  }))])
}})
add('transpose','data','表格转置','交换 CSV 或粘贴表格的行和列',example,{'转置':s=>{
  const sep=s.includes('\t')?'\t':',',r=csv(s,sep)
  return table(r[0].map((_,i)=>r.map(a=>a[i])),sep)
}})
add('markdown','data','Markdown 表格','从 CSV 或 Excel 粘贴生成表格',example,{'生成':s=>{
  const rows=csv(s,s.includes('\t')?'\t':',')
  rows.splice(1,0,rows[0].map(()=>'---'))
  return rows.map(r=>'| '+r.map(x=>x.replaceAll('\\','\\\\').replaceAll('|','\\|').replaceAll('\n','<br>')).join(' | ')+' |').join('\n')
}})
add('delimiter','data','表格分隔符转换','CSV、TSV 和分号分隔格式互转',example,{
  'CSV 转 TSV':s=>table(csv(s),'\t'),'TSV 转 CSV':s=>table(csv(s,'\t')),'逗号转分号':s=>table(csv(s),';'),'分号转逗号':s=>table(csv(s,';'))
})
add('frequency','data','频次统计','按行统计重复次数与占比','苹果\n香蕉\n苹果\n梨',{'统计':s=>{
  const map=new Map(),rows=s.split('\n').filter(x=>x.trim())
  if(!rows.length)throw Error('请输入非空文本')
  for(const x of rows)map.set(x,(map.get(x)||0)+1)
  return table([['内容','次数','占比'],...[...map].sort((a,b)=>b[1]-a[1]).map(([x,n])=>[x,n,(n/rows.length*100).toFixed(2)+'%'])],'\t')
}})
