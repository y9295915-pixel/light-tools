;(()=>{
  function parse(s){
    try{return JSON.parse(s)}
    catch{throw Error('请输入有效的 JSON')}
  }
  const format=x=>JSON.stringify(x,null,2)
  function object(x){
    if(x===null||typeof x!=='object'||Array.isArray(x))throw Error('请输入 JSON 对象')
    return x
  }
  const sample='{"user":{"name":"小陈","tasks":[1,2]},"enabled":true}'
  add('json-pointer','dev','JSON Pointer 查询','首行输入路径，后续输入 JSON，支持 ~0 和 ~1 转义','/user/tasks/1\n'+sample,{
    '查询':s=>{
      const i=s.indexOf('\n')
      if(i<0)throw Error('请将路径与 JSON 分行填写')
      const path=s.slice(0,i).trimEnd()
      let x=parse(s.slice(i+1))
      if(!path)return format(x)
      if(!path.startsWith('/')||/~(?![01])/.test(path))throw Error('请检查路径开头及转义')
      for(const part of path.slice(1).split('/')){
        const k=part.replaceAll('~1','/').replaceAll('~0','~')
        if(!x||typeof x!=='object'||!Object.hasOwn(x,k)||(Array.isArray(x)&&!/^(0|[1-9]\d*)$/.test(k)))throw Error('路径不存在：'+k)
        x=x[k]
      }
      return format(x)
    }
  })
  add('json-fields','dev','JSON 字段对比','每行一个对象，比较顶层新增、删除和变更的字段','{"a":1,"b":2}\n{"a":10,"c":3}',{
    '对比':s=>{
      const rows=s.trim().split('\n')
      if(rows.length!==2)throw Error('请输入两个单行 JSON 对象')
      const [a,b]=rows.map(row=>object(parse(row)))
      const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
      return format({新增:Object.keys(b).filter(k=>!Object.hasOwn(a,k)),删除:Object.keys(a).filter(k=>!Object.hasOwn(b,k)),变更:Object.keys(a).filter(k=>Object.hasOwn(b,k)&&canonical(a[k])!==canonical(b[k]))})
    }
  })
  add('json-pairs','dev','JSON 键值对转换','对象与 [键,值] 二元组数组互转',sample,{
    '转数组':s=>format(Object.entries(object(parse(s)))),
    '转对象':s=>{
      const a=parse(s)
      if(!Array.isArray(a)||!a.every(p=>Array.isArray(p)&&p.length===2&&typeof p[0]==='string'))throw Error('需要 [键,值] 数组，键必须是字符串')
      if(new Set(a.map(p=>p[0])).size!==a.length)throw Error('不允许重复键')
      return format(Object.fromEntries(a))
    }
  })
  add('json-group','dev','JSON 数组分组','首行填字段名，后续填写对象数组','组\n[{"组":"甲","值":1},{"组":"乙","值":2}]',{
    '分组':s=>{
      const i=s.indexOf('\n')
      if(i<1)throw Error('请先填写字段名并换行')
      const key=s.slice(0,i).trim(),rows=parse(s.slice(i+1)),groups=Object.create(null)
      if(!Array.isArray(rows))throw Error('需要对象数组')
      for(const row of rows){
        if(!Object.hasOwn(object(row),key)||typeof row[key]!=='string')throw Error('分组字段必须存在且为字符串')
        ;(groups[row[key]]??=[]).push(row)
      }
      return format(groups)
    }
  })
  add('json-prune','dev','清理 JSON 空字段','递归移除对象中的 null 和空字符串，保留数组位置','{"a":null,"b":"","c":0,"d":false}',{
    '清理':s=>JSON.stringify(parse(s),(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==null&&x!=='')):v,2)
  })
  add('json-flatten','dev','JSON 数组展平','合并嵌套数组，保留对象内部结构','[[1,2],[3,[4,5]]]',{
    '展平一层':s=>flatten(s,1),'全部展平':s=>flatten(s,Infinity)
  })
  function flatten(s,depth){
    const a=parse(s)
    if(!Array.isArray(a))throw Error('请输入 JSON 数组')
    return format(a.flat(depth))
  }
})()
