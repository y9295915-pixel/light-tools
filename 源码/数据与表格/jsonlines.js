/* jsonlines.js —— JSON Lines 行数据实用工具集（15 项，cat=data，id 前缀 jsonl-）
 * 沿用 json-utils.js 的 add(id, 分类, 名称, 说明, 示例, {动作: 输入=>输出}) 注册格式，IIFE 自包含。
 * 约定：每行一个 JSON 值（多数工具要求为对象）；空行一律忽略；带配置的工具首行写配置、换行后粘数据；
 * 报错行号按原文行号计。规模限制：输入 50 万字符 / 2 万行，字段总量 100 万，输出 100 万字符，超出提示分批。
 * 防原型污染：构建对象时拒绝 __proto__/constructor/prototype 字段，分组用 Map，取值用 Object.hasOwn。
 * 已避开重复：dev-jsonl（JSONL 与数组互转）、csv/jsoncsv（CSV 与 JSON 数组）、dedup（纯文本去重）、
 * json-group/json-fields（JSON 数组工具）、tbl-*（制表符表格）——本集只做 JSONL 行数据。
 * 浏览器依赖 extras.js 提供的全局 add；直接运行 node jsonlines.js 执行内置自测。 */
;(()=>{
  'use strict'
  const local={}
  const add=typeof globalThis.add==='function'?globalThis.add:
    (id,cat,name,desc,sample,actions)=>{local[id]={id,cat,name,desc,sample,actions}}

  const MAX_CHARS=500000,MAX_LINES=20000,MAX_CELLS=1000000,MAX_OUT=1000000
  const BAD=new Set(['__proto__','constructor','prototype'])
  const fail=m=>{throw Error(m)}
  const trunc=t=>{t=String(t);return t.length>50?t.slice(0,50)+'…':t}
  const norm=s=>String(s??'').replace(/\r\n?/g,'\n').replace(/\n+$/g,'')
  function parseValue(text,label,allowText=false){
    try{
      return JSON.parse(text,(_,v)=>{
        if(typeof v==='number'&&(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER))
          fail(label+'数值超出安全范围，请为大整数编号加双引号')
        return v
      })
    }catch(e){
      if(!(e instanceof SyntaxError))throw e
      if(allowText)return text
      fail(label+'不是有效 JSON：'+trunc(text))
    }
  }
  function safeKey(k,what='字段名'){
    const t=String(k).trim()
    if(!t)fail(what+'不能为空')
    if(BAD.has(t))fail(what+'不合法：'+t)
    return t
  }
  const own=(o,k)=>Object.hasOwn(o,k)
  const typeName=v=>v===null?'null':Array.isArray(v)?'数组':typeof v==='object'?'对象':typeof v==='number'?'数字':typeof v==='string'?'文本':'布尔'
  const fmt=v=>{if(!Number.isFinite(v))fail('计算结果不是有限数值');return String(Number(v.toFixed(4)))}

  /* 数据文本 → 非空行条目（n 为原文行号），并限制规模 */
  function ents(s){
    const t=norm(s)
    if(!t)fail('请输入 JSONL 数据')
    if(t.length>MAX_CHARS)fail('输入超过 50 万字符，请分批处理')
    const out=[]
    t.split('\n').forEach((text,i)=>{if(text.trim())out.push({n:i+1,text})})
    if(!out.length)fail('请输入 JSONL 数据')
    if(out.length>MAX_LINES)fail('数据超过 2 万行，请分批处理')
    return out
  }
  function withValues(es){
    return es.map(e=>{
      e.value=parseValue(e.text,'第 '+e.n+' 行')
      return e
    })
  }
  function objects(s){
    return withValues(ents(s)).map(e=>{
      const v=e.value
      if(v===null||typeof v!=='object'||Array.isArray(v))fail('第 '+e.n+' 行不是 JSON 对象')
      return e
    })
  }
  /* 配置行工具：[配置行, 数据文本] */
  function conf(s){
    const t=String(s??'').replace(/\r\n?/g,'\n')
    const i=t.indexOf('\n')
    if(i<0)fail('首行填写配置，换行后粘贴 JSONL 数据')
    const head=t.slice(0,i).trim()
    if(!head)fail('首行配置不能为空')
    return [head,t.slice(i)]
  }
  const items=head=>{
    const parts=head.split(/[,，、]/).map(x=>x.trim())
    if(parts.some(x=>x===''))fail('配置行含有空项，请检查分隔符')
    return parts
  }
  /* 由键值对构建新对象，拒绝危险键名 */
  function build(pairs){
    const o={}
    for(const [k,v] of pairs){
      safeKey(k)
      if(own(o,k))fail('字段名重复：'+trunc(k))
      o[k]=v
    }
    return o
  }
  const emit=(ls,sep='\n')=>{
    const r=ls.join(sep)
    if(r.length>MAX_OUT)fail('结果超过 100 万字符，请分批处理')
    return r
  }

  /* 1. 校验 */
  function check(s,needObj){
    const t=norm(s)
    if(!t)fail('请输入 JSONL 数据')
    if(t.length>MAX_CHARS)fail('输入超过 50 万字符，请分批处理')
    const bad=[];let blank=0,rows=0,good=0
    t.split('\n').forEach((text,i)=>{
      if(!text.trim()){blank++;return}
      rows++
      let v
      try{v=JSON.parse(text)}
      catch{bad.push('第 '+(i+1)+' 行无效：'+trunc(text));return}
      if(needObj&&(v===null||typeof v!=='object'||Array.isArray(v))){
        bad.push('第 '+(i+1)+' 行不是 JSON 对象（实际为 '+typeName(v)+'）：'+trunc(text));return
      }
      good++
    })
    if(!rows)fail('请输入 JSONL 数据')
    if(rows>MAX_LINES)fail('数据超过 2 万行，请分批处理')
    const label=needObj?' JSON 对象':'有效 JSON'
    const head='共 '+rows+' 行数据'+(blank?'，忽略空行 '+blank+' 行':'')+'：'+good+' 行为'+label+'，'+bad.length+' 行无效'
    const detail=bad.slice(0,20)
    if(bad.length>20)detail.push('……无效行较多，仅显示前 20 行')
    return [head,...detail].join('\n')
  }
  add('jsonl-validate','data','JSONL 校验','逐行校验 JSONL，报告无效行的原文行号与内容；空行忽略；对象校验额外要求每行是 JSON 对象',
    '{"姓名":"小陈","年龄":28}\n{"姓名":"小林","年龄":30}\n\n{"姓名"："小周","分数":95}',{
    '校验':s=>check(s,false),
    '对象校验':s=>check(s,true)
  })

  /* 2. 条件筛选 */
  function condition(head){
    const m=head.match(/^(.*?)(>=|<=|!=|=|>|<|包含|不含)(.*)$/)
    if(!m)fail('条件格式：字段 操作符 值，如 分数>=60 或 姓名包含小')
    const key=safeKey(m[1].trim()),op=m[2],raw=m[3].trim()
    if(!raw)fail('条件的值不能为空')
    let val
    val=parseValue(raw,'筛选条件',true)
    if(['>','>=','<','<='].includes(op)&&!(typeof val==='number'&&isFinite(val)))
      fail('数值比较的值必须是数字，如 分数>=60')
    return {key,op,raw,val}
  }
  function hit(row,c){
    if(!own(row,c.key))return false
    const v=row[c.key]
    const needle=typeof c.val==='string'?c.val:c.raw
    const sub=typeof v==='string'?v.includes(needle):Array.isArray(v)&&v.some(x=>x===c.val||x===needle)
    switch(c.op){
      case '=':return v===c.val
      case '!=':return v!==c.val
      case '>':return typeof v==='number'&&isFinite(v)&&v>c.val
      case '>=':return typeof v==='number'&&isFinite(v)&&v>=c.val
      case '<':return typeof v==='number'&&isFinite(v)&&v<c.val
      case '<=':return typeof v==='number'&&isFinite(v)&&v<=c.val
      case '包含':return sub
      default:return !sub
    }
  }
  function pick(s,reverse){
    const [head,data]=conf(s)
    const c=condition(head)
    const es=objects(data)
    return emit(es.filter(e=>hit(e.value,c)!==reverse).map(e=>e.text))
  }
  add('jsonl-filter','data','JSONL 条件筛选','首行条件，后续 JSONL。支持 字段=值、字段!=值、字段>数字、字段>=数字、字段<数字、字段<=数字、字段包含文本、字段不含文本；值按 JSON 解析（失败按字符串），比较严格区分类型，字段缺失视为不匹配',
    '分数>=60\n{"姓名":"小陈","分数":82}\n{"姓名":"小林","分数":45}\n{"姓名":"王老师","分数":100}',{
    '筛选':s=>pick(s,false),
    '反选':s=>pick(s,true)
  })

  /* 3. 数值统计 */
  add('jsonl-stats','data','JSONL 数值统计','首行字段名，后续每行一个 JSON 对象；统计该字段的和、均值、最小、最大、中位数与样本标准差，只计入数字值',
    '分数\n{"姓名":"小陈","分数":60}\n{"姓名":"小林","分数":"九十"}\n{"姓名":"王老师","分数":80}\n{"姓名":"周工","分数":100}\n{"姓名":"小于","分数":40}',{
    '统计':s=>{
      const [head,data]=conf(s)
      const key=safeKey(head)
      const es=objects(data)
      const xs=es.map(e=>e.value[key]).filter(v=>typeof v==='number'&&isFinite(v))
      if(!xs.length)fail('字段「'+key+'」在任何行中都不是数字，无法统计')
      xs.sort((a,b)=>a-b)
      const n=xs.length,sum=xs.reduce((a,b)=>a+b,0),mean=sum/n
      const mid=n%2?xs[(n-1)/2]:(xs[n/2-1]+xs[n/2])/2
      const sd=n>1?fmt(Math.sqrt(xs.reduce((a,x)=>a+(x-mean)**2,0)/(n-1))):'—（不足 2 行）'
      return ['字段 '+key+'：数据 '+es.length+' 行',
        '数值 '+n+' 行，非数值或缺失 '+(es.length-n)+' 行',
        '总和 '+fmt(sum)+'，均值 '+fmt(mean)+'，最小 '+fmt(xs[0])+'，最大 '+fmt(xs[n-1]),
        '中位数 '+fmt(mid)+'，样本标准差 '+sd].join('\n')
    }
  })

  /* 4. 字段盘点 */
  add('jsonl-fields','data','JSONL 字段盘点','统计每个顶层字段的出现行数、缺失行数与类型分布',
    '{"姓名":"小陈","年龄":28,"标签":["细心"]}\n{"姓名":"小林","年龄":"三十"}\n{"姓名":"王老师","年龄":45,"标签":["耐心","幽默"]}\n{"姓名":"周工"}',{
    '盘点':s=>{
      const es=objects(s)
      const info=new Map()
      let cells=0
      for(const {value:row} of es){
        cells+=Object.keys(row).length
        if(cells>MAX_CELLS)fail('字段总量过大，请分批处理')
        for(const k of Object.keys(row)){
          let it=info.get(k)
          if(!it)info.set(k,it={count:0,types:new Map()})
          it.count++
          const tn=typeName(row[k])
          it.types.set(tn,(it.types.get(tn)||0)+1)
        }
      }
      if(!info.size)fail('数据中没有字段')
      const total=es.length
      const lines=['数据 '+total+' 行，字段 '+info.size+' 个']
      for(const [k,it] of info)
        lines.push(k+'：'+it.count+'/'+total+(it.count<total?'，缺失 '+(total-it.count):'')+'，类型：'+[...it.types.keys()].join('、'))
      return emit(lines)
    }
  })

  /* 5. 多块合并 */
  function joinBlocks(s,dedupe){
    const t=norm(s)
    if(!t)fail('请输入 JSONL 数据')
    if(t.length>MAX_CHARS)fail('输入超过 50 万字符，请分批处理')
    const es=ents(t)
    if(!es.some((e,i)=>i>0&&e.n>es[i-1].n+1))fail('请用空行分隔至少两块 JSONL')
    withValues(es)
    if(!dedupe)return emit(es.map(e=>e.text))
    const seen=new Set(),kept=[]
    for(const e of es){
      const k=JSON.stringify(e.value)
      if(!seen.has(k)){seen.add(k);kept.push(e.text)}
    }
    return emit(kept)
  }
  add('jsonl-merge','data','JSONL 多块合并','粘贴多块 JSONL，块之间用空行分隔；顺序合并按块拼接，去重合并按行内容去重（忽略多余空格，保留首条）',
    '{"编号":1,"品":"苹果"}\n{"编号":2,"品":"梨"}\n\n{"编号":3,"品":"枣"}\n{"编号":1,"品":"苹果"}',{
    '顺序合并':s=>joinBlocks(s,false),
    '去重合并':s=>joinBlocks(s,true)
  })

  /* 6. 拆分 */
  function chunk(s,mode){
    const [head,data]=conf(s)
    if(!/^\d+$/.test(head))fail('首行必须是正整数')
    const n=Number(head)
    if(n<1||n>1000000)fail('首行数字超出范围（1 至 100 万）')
    const es=ents(data),count=es.length
    const parts=[]
    if(mode==='size'){
      if(n>count)fail('每份行数 '+n+' 不能超过总行数 '+count)
      for(let a=0;a<count;a+=n)parts.push(es.slice(a,Math.min(a+n,count)))
    }else{
      if(n<2)fail('份数至少为 2')
      if(n>count)fail('份数 '+n+' 不能超过总行数 '+count)
      for(let i=0;i<n;i++)parts.push(es.slice(Math.floor(count*i/n),Math.floor(count*(i+1)/n)))
    }
    return emit(parts.map(p=>p.map(e=>e.text).join('\n')),'\n\n')
  }
  add('jsonl-split','data','JSONL 拆分','首行数字：按行数拆分=每份行数；均分=目标份数。输出各份之间以空行分隔',
    '2\n{"名":"甲"}\n{"名":"乙"}\n{"名":"丙"}\n{"名":"丁"}\n{"名":"戊"}',{
    '按行数拆分':s=>chunk(s,'size'),
    '均分 N 份':s=>chunk(s,'parts')
  })

  /* 7. 排序 */
  add('jsonl-sort','data','JSONL 排序','首行 字段名 或 字段名,降序（默认升序）；数字按大小、其余按字符序；字段缺失的行固定排在最后',
    '年龄,降序\n{"姓名":"小陈","年龄":28}\n{"姓名":"王老师","年龄":62}\n{"姓名":"小李","年龄":30}',{
    '排序':s=>{
      const [head,data]=conf(s)
      const m=head.match(/^(.+?)(?:[,，](升序|降序))?$/)
      if(!m||/[,，]/.test(m[1]))fail('首行格式：字段名 或 字段名,降序')
      const key=safeKey(m[1].trim())
      const desc=(m[2]||'升序')==='降序'
      const es=objects(data)
      const num=v=>typeof v==='number'&&isFinite(v)
      const cmp=(a,b)=>{
        const x=a.value[key],y=b.value[key]
        if(num(x)&&num(y))return x-y
        if(num(x)!==num(y))return num(x)?-1:1
        const sx=String(x),sy=String(y)
        return sx<sy?-1:sx>sy?1:0
      }
      const has=es.filter(e=>own(e.value,key)),miss=es.filter(e=>!own(e.value,key))
      has.sort((a,b)=>desc?-cmp(a,b):cmp(a,b))
      return emit([...has,...miss].map(e=>e.text))
    }
  })

  /* 8. 按字段去重 */
  function dedupeBy(s,keepLast){
    const [head,data]=conf(s)
    const key=safeKey(head)
    const es=objects(data)
    const keyOf=e=>own(e.value,key)?JSON.stringify(e.value[key]):'\u0000缺失'
    if(!keepLast){
      const seen=new Set(),kept=[]
      for(const e of es){const k=keyOf(e);if(!seen.has(k)){seen.add(k);kept.push(e.text)}}
      return emit(kept)
    }
    const map=new Map()
    for(const e of es)map.set(keyOf(e),e.text)
    return emit([...map.values()])
  }
  add('jsonl-dedupe','data','JSONL 按字段去重','首行字段名，后续 JSONL；按该字段的值去重，保留首次=每组留最早一条，保留末次=每组留最晚一条（输出按首次出现顺序）；字段缺失的行归为一组',
    '编号\n{"编号":101,"品":"苹果"}\n{"编号":102,"品":"梨"}\n{"编号":101,"品":"红苹果"}',{
    '保留首次':s=>dedupeBy(s,false),
    '保留末次':s=>dedupeBy(s,true)
  })

  /* 9. 字段裁剪 */
  function pickFields(s,keep){
    const [head,data]=conf(s)
    const fields=items(head).map(x=>safeKey(x))
    if(fields.length>100)fail('字段列表过长（最多 100 个）')
    if(new Set(fields).size!==fields.length)fail('字段列表不能重复')
    const es=objects(data)
    return emit(es.map(e=>{
      const row=e.value,pairs=[]
      for(const k of Object.keys(row))if(keep===fields.includes(k))pairs.push([k,row[k]])
      return JSON.stringify(build(pairs))
    }))
  }
  add('jsonl-pick','data','JSONL 字段裁剪','首行逗号分隔字段列表；仅保留=只留下这些字段，移除=删掉这些字段；缺失字段不补空',
    '姓名,年龄\n{"姓名":"小陈","年龄":28,"城市":"杭州"}\n{"姓名":"小林","城市":"南京"}',{
    '仅保留':s=>pickFields(s,true),
    '移除':s=>pickFields(s,false)
  })

  /* 10. 重命名字段 */
  add('jsonl-rename','data','JSONL 重命名字段','首行 旧名=新名 对（逗号分隔）；仅重命名存在的字段，新名与已有字段冲突时报错',
    '姓名=name,年龄=age\n{"姓名":"小陈","年龄":28}\n{"姓名":"小林","年龄":30}',{
    '重命名':s=>{
      const [head,data]=conf(s)
      const rules=items(head.replace(/＝/g,'=')).map(p=>{
        const i=p.indexOf('=')
        if(i<1)fail('格式：旧名=新名，如 姓名=name')
        return [p.slice(0,i).trim(),safeKey(p.slice(i+1))]
      })
      if(!rules.length)fail('至少填写一对重命名规则')
      if(new Set(rules.map(r=>r[0])).size!==rules.length)fail('旧字段名重复')
      if(new Set(rules.map(r=>r[1])).size!==rules.length)fail('新字段名重复')
      const es=objects(data)
      return emit(es.map(e=>{
        const row=e.value,pairs=[]
        for(const k of Object.keys(row)){
          const rule=rules.find(r=>r[0]===k)
          if(rule){
            if(rule[1]!==k&&own(row,rule[1]))fail('第 '+e.n+' 行新字段「'+rule[1]+'」与已有字段冲突')
            pairs.push([rule[1],row[k]])
          }else pairs.push([k,row[k]])
        }
        return JSON.stringify(build(pairs))
      }))
    }
  })

  /* 11. 类型转换 */
  add('jsonl-convert','data','JSONL 类型转换','首行 字段:类型 对（逗号分隔），类型为 number、string 或 boolean；仅当值可转换时才转换：number 只转纯数字字符串，string 只转数字与布尔，boolean 只转 "true"/"false"，其余保持原值',
    '年龄:number,在职:boolean\n{"姓名":"小陈","年龄":"28","在职":"true"}\n{"姓名":"小林","年龄":"三十","在职":false}',{
    '转换':s=>{
      const [head,data]=conf(s)
      const rules=new Map()
      for(const p of items(head.replace(/：/g,':'))){
        const i=p.indexOf(':')
        if(i<1)fail('格式：字段:类型，如 年龄:number')
        const k=safeKey(p.slice(0,i)),t=p.slice(i+1).trim()
        if(!['number','string','boolean'].includes(t))fail('类型只能是 number、string 或 boolean')
        if(rules.has(k))fail('字段「'+k+'」重复配置')
        rules.set(k,t)
      }
      if(!rules.size)fail('至少填写一条转换规则')
      const es=objects(data)
      const conv=(k,v)=>{
        const t=rules.get(k)
        if(t==='number'&&typeof v==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())&&Math.abs(Number(v))<=Number.MAX_SAFE_INTEGER)return Number(v)
        if(t==='string'&&(typeof v==='number'||typeof v==='boolean'))return String(v)
        if(t==='boolean'&&typeof v==='string'&&(v==='true'||v==='false'))return v==='true'
        return v
      }
      return emit(es.map(e=>{
        const row=e.value,pairs=[]
        for(const k of Object.keys(row))pairs.push([k,rules.has(k)?conv(k,row[k]):row[k]])
        return JSON.stringify(build(pairs))
      }))
    }
  })

  /* 12. 缺失填充 */
  add('jsonl-fill','data','JSONL 缺失填充','首行 字段=默认值 对（逗号分隔，默认值按 JSON 解析、失败按字符串，不要含逗号或顿号）；为缺少该字段的行补上默认值，已有字段不改动',
    '城市=未知,分数=0\n{"姓名":"小陈","城市":"杭州"}\n{"姓名":"小林","分数":95}',{
    '填充':s=>{
      const [head,data]=conf(s)
      const rules=[]
      for(const p of items(head.replace(/＝/g,'='))){
        const i=p.indexOf('=')
        if(i<1)fail('格式：字段=默认值，如 城市=未知')
        const k=safeKey(p.slice(0,i))
        if(rules.some(r=>r[0]===k))fail('字段「'+k+'」重复配置')
        let v
        v=parseValue(p.slice(i+1),'默认值',true)
        rules.push([k,v])
      }
      if(!rules.length)fail('至少填写一条填充规则')
      const es=objects(data)
      return emit(es.map(e=>{
        const row=e.value,pairs=[]
        for(const k of Object.keys(row))pairs.push([k,row[k]])
        for(const [k,v] of rules)if(!own(row,k))pairs.push([k,v])
        return JSON.stringify(build(pairs))
      }))
    }
  })

  /* 13. 嵌套拍平 */
  function flatPairs(v,prefix,depth){
    if(depth>32)fail('嵌套超过 32 层')
    if(v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length){
      const pairs=[]
      for(const k of Object.keys(v)){
        if(k.includes('.')||safeKey(k)!==k)fail('字段名含点或首尾空白，无法无损拍平')
        pairs.push(...flatPairs(v[k],prefix?prefix+'.'+k:k,depth+1))
      }
      return pairs
    }
    return [[prefix,v]]
  }
  add('jsonl-flat','data','JSONL 嵌套拍平','拍平把嵌套对象展开为一层「点路径」键（空对象与数组保持原值）；还原按点路径重建嵌套对象，路径冲突时报错',
    '{"姓名":"小陈","地址":{"省":"浙江","市":"杭州"},"标签":["安静","细心"]}\n{"姓名":"小林","地址":{}}',{
    '拍平':s=>{
      const es=objects(s)
      return emit(es.map(e=>{
        const keys=Object.keys(e.value)
        return JSON.stringify(build(keys.length?flatPairs(e.value,'',0):[]))
      }))
    },
    '还原':s=>{
      const es=objects(s)
      return emit(es.map(e=>{
        const row=e.value,tree=new Map()
        const insert=(segs,v)=>{
          let node=tree
          for(let i=0;i<segs.length-1;i++){
            const seg=safeKey(segs[i])
            let next=node.get(seg)
            if(next===undefined){next=new Map();node.set(seg,next)}
            else if(!(next instanceof Map))fail('第 '+e.n+' 行路径冲突：'+segs.join('.'))
            node=next
          }
          const last=safeKey(segs[segs.length-1])
          if(node.has(last))fail('第 '+e.n+' 行路径冲突：'+segs.join('.'))
          node.set(last,v)
        }
        for(const k of Object.keys(row)){
          if(!k.includes('.')){insert([k],row[k]);continue}
          const segs=k.split('.')
          if(segs.some(x=>x===''))fail('第 '+e.n+' 行路径不合法：'+k)
          insert(segs,row[k])
        }
        const toObj=map=>{
          const o={}
          for(const [k,v] of map)o[safeKey(k)]=v instanceof Map?toObj(v):v
          return o
        }
        return JSON.stringify(toObj(tree))
      }))
    }
  })

  /* 14. 与 CSV 互转 */
  function csvParse(text){
    const rows=[];let row=[],field='',quoted=false,closed=false
    for(let i=0;i<text.length;i++){
      const c=text[i]
      if(quoted){
        if(c!=='"')field+=c
        else if(text[i+1]==='"'){field+='"';i++}
        else{quoted=false;closed=true}
      }else if(c===','){row.push(field);field='';closed=false}
      else if(c==='\n'){
        const blank=row.length===0&&field===''&&!closed&&rows.length>0
        row.push(field);field='';closed=false
        if(blank){row=[];continue}
        rows.push(row);row=[]
      }else if(closed)fail('CSV 引号结束后应为逗号或换行')
      else if(c==='"'){
        if(field)fail('CSV 字段内引号需成对转义')
        quoted=true
      }else field+=c
    }
    if(quoted)fail('CSV 引号未闭合')
    row.push(field);rows.push(row)
    if(!rows.length||!rows[0].length)fail('请输入带表头的 CSV')
    return rows
  }
  add('jsonl-csv','data','JSONL 与 CSV 互转','转 CSV：JSONL 对象转表头加数据的 CSV，嵌套值以 JSON 文本填充，空缺补空；转 JSONL：粘贴带表头的 CSV，各列一律转为字符串',
    '{"姓名":"小陈","年龄":28,"城市":"杭州"}\n{"姓名":"小,林","年龄":30}',{
    '转 CSV':s=>{
      const es=objects(s)
      const keys=[],seen=new Set()
      let cells=0
      for(const {value:row} of es){
        cells+=Object.keys(row).length
        if(cells>MAX_CELLS)fail('字段总量过大，请分批处理')
        for(const k of Object.keys(row))if(!seen.has(k)){seen.add(k);keys.push(k)}
      }
      if(!keys.length)fail('数据中没有字段')
      const esc=v=>{
        const t=v===null?'':v!==null&&typeof v==='object'?JSON.stringify(v):String(v)
        return /[",\n\r]/.test(t)?'"'+t.replaceAll('"','""')+'"':t
      }
      return emit([keys.map(esc).join(','),...es.map(({value:row})=>keys.map(k=>esc(own(row,k)?row[k]:'')).join(','))])
    },
    '转 JSONL':s=>{
      const t=String(s??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n+$/,'')
      if(!t.trim())fail('请输入 CSV 文本')
      if(t.length>MAX_CHARS)fail('输入超过 50 万字符，请分批处理')
      const rows=csvParse(t)
      const keys=rows[0].map(h=>safeKey(h.trim(),'表头'))
      if(!keys.length)fail('表头不能为空')
      if(new Set(keys).size!==keys.length)fail('表头不能重复')
      const out=[]
      for(let i=1;i<rows.length;i++){
        if(rows[i].length!==keys.length)fail('第 '+(i+1)+' 行列数与表头不符')
        out.push(JSON.stringify(build(keys.map((k,j)=>[k,rows[i][j]]))))
      }
      if(!out.length)fail('没有数据行')
      if(out.length>MAX_LINES)fail('数据超过 2 万行，请分批处理')
      return emit(out)
    }
  })

  /* 15. 抽样预览 */
  function sampleLines(s,mode){
    const [head,data]=conf(s)
    if(!/^\d+$/.test(head))fail('首行必须是正整数')
    const n=Number(head)
    if(n<1||n>1000000)fail('首行数字超出范围（1 至 100 万）')
    const es=ents(data)
    if(mode==='even')return emit(es.filter((_,i)=>i%n===0).map(e=>e.text))
    if(es.length<=2*n)return emit(es.map(e=>e.text))
    return emit([...es.slice(0,n).map(e=>e.text),'……省略 '+(es.length-2*n)+' 行……',...es.slice(-n).map(e=>e.text)])
  }
  add('jsonl-sample','data','JSONL 抽样预览','首行数字：等距抽样从第 1 行起每隔 N 行取一行；首尾预览保留前后各 N 行，中间以省略提示分隔',
    '3\n{"项":1}\n{"项":2}\n{"项":3}\n{"项":4}\n{"项":5}\n{"项":6}\n{"项":7}',{
    '等距抽样':s=>sampleLines(s,'even'),
    '首尾预览':s=>sampleLines(s,'ends')
  })

  /* ---------- node 自测 ---------- */
  if(typeof module!=='undefined'&&typeof require==='function'&&require.main===module)(()=>{
    let passed=0,failed=0
    const good=(name,cond)=>{cond?passed++:(failed++,console.error('失败：'+name))}
    const run=(id,act,s)=>{
      const t=local[id]
      if(!t)throw Error('未注册工具：'+id)
      const fn=t.actions[act]
      if(typeof fn!=='function')throw Error('未注册动作：'+id+'/'+act)
      return fn(s)
    }
    const expect=(id,act,s,want)=>{
      try{const got=run(id,act,s);got===want?passed++:good(id+'/'+act+' 输出 '+JSON.stringify(got),false)}
      catch(e){good(id+'/'+act+' 意外抛错：'+e.message,false)}
    }
    const expectThrow=(id,act,s,re)=>{
      try{run(id,act,s);good(id+'/'+act+' 应抛错',false)}
      catch(e){good(id+'/'+act+' 错误不符：'+e.message,e instanceof Error&&re.test(e.message))}
    }
    const S=id=>local[id].sample

    /* 结构检查 */
    const metas=Object.values(local),ids=Object.keys(local)
    good('注册 15 个工具',ids.length===15)
    good('id 唯一',new Set(ids).size===15)
    good('jsonl- 前缀且 data 分类',metas.every(t=>/^jsonl-[\w-]+$/.test(t.id)&&t.cat==='data'))
    good('名称唯一',new Set(metas.map(t=>t.name)).size===15)
    good('名称与说明非空',metas.every(t=>t.name.trim()&&t.desc.trim()))
    good('示例含中文',metas.every(t=>/[\u4e00-\u9fff]/.test(t.sample)))
    good('动作非空且为函数',metas.every(t=>Object.keys(t.actions).length&&Object.values(t.actions).every(f=>typeof f==='function')))
    for(const t of metas){
      try{
        const r=Object.values(t.actions)[0](t.sample)
        good(t.id+' 示例可用',typeof r==='string'&&r.trim()!==''&&!/NaN|Infinity|undefined/.test(r))
      }catch(e){good(t.id+' 示例抛错：'+e.message,false)}
    }

    /* 校验 */
    expect('jsonl-validate','校验',S('jsonl-validate'),
      '共 3 行数据，忽略空行 1 行：2 行为有效 JSON，1 行无效\n第 4 行无效：{"姓名"："小周","分数":95}')
    expect('jsonl-validate','对象校验',S('jsonl-validate'),
      '共 3 行数据，忽略空行 1 行：2 行为 JSON 对象，1 行无效\n第 4 行无效：{"姓名"："小周","分数":95}')
    expect('jsonl-validate','对象校验','{"a":1}\n[1,2]\n"文本"',
      '共 3 行数据：1 行为 JSON 对象，2 行无效\n第 2 行不是 JSON 对象（实际为 数组）：[1,2]\n第 3 行不是 JSON 对象（实际为 文本）："文本"')
    expectThrow('jsonl-validate','校验','',/请输入 JSONL 数据/)

    /* 筛选 */
    expect('jsonl-filter','筛选',S('jsonl-filter'),
      '{"姓名":"小陈","分数":82}\n{"姓名":"王老师","分数":100}')
    expect('jsonl-filter','反选',S('jsonl-filter'),'{"姓名":"小林","分数":45}')
    expect('jsonl-filter','筛选','姓名包含小\n{"姓名":"小陈","分数":82}\n{"姓名":"王老师","分数":100}',
      '{"姓名":"小陈","分数":82}')
    expectThrow('jsonl-filter','筛选','分数\n{"a":1}',/条件格式/)
    expectThrow('jsonl-filter','筛选','分数>=\n{"a":1}',/值不能为空/)
    expectThrow('jsonl-filter','筛选','分数>=高\n{"a":1}',/必须是数字/)

    /* 数值统计 */
    expect('jsonl-stats','统计',S('jsonl-stats'),
      '字段 分数：数据 5 行\n数值 4 行，非数值或缺失 1 行\n总和 280，均值 70，最小 40，最大 100\n中位数 70，样本标准差 25.8199')
    expectThrow('jsonl-stats','统计','邮箱\n{"姓名":"小陈"}',/任何行中都不是数字/)

    /* 字段盘点 */
    expect('jsonl-fields','盘点',S('jsonl-fields'),
      '数据 4 行，字段 3 个\n姓名：4/4，类型：文本\n年龄：3/4，缺失 1，类型：数字、文本\n标签：2/4，缺失 2，类型：数组')

    /* 合并 */
    expect('jsonl-merge','顺序合并',S('jsonl-merge'),
      '{"编号":1,"品":"苹果"}\n{"编号":2,"品":"梨"}\n{"编号":3,"品":"枣"}\n{"编号":1,"品":"苹果"}')
    expect('jsonl-merge','去重合并',S('jsonl-merge'),
      '{"编号":1,"品":"苹果"}\n{"编号":2,"品":"梨"}\n{"编号":3,"品":"枣"}')
    expectThrow('jsonl-merge','顺序合并','{"a":1}',/至少两块/)

    /* 拆分 */
    expect('jsonl-split','按行数拆分',S('jsonl-split'),
      '{"名":"甲"}\n{"名":"乙"}\n\n{"名":"丙"}\n{"名":"丁"}\n\n{"名":"戊"}')
    expect('jsonl-split','均分 N 份',S('jsonl-split'),
      '{"名":"甲"}\n{"名":"乙"}\n\n{"名":"丙"}\n{"名":"丁"}\n{"名":"戊"}')
    expectThrow('jsonl-split','按行数拆分','两\n{"a":1}',/正整数/)
    expectThrow('jsonl-split','均分 N 份','5\n{"a":1}\n{"b":2}',/不能超过总行数/)

    /* 排序 */
    expect('jsonl-sort','排序',S('jsonl-sort'),
      '{"姓名":"王老师","年龄":62}\n{"姓名":"小李","年龄":30}\n{"姓名":"小陈","年龄":28}')
    expect('jsonl-sort','排序','年龄\n{"姓名":"小陈","年龄":28}\n{"姓名":"小李","年龄":30}\n{"姓名":"无年龄"}',
      '{"姓名":"小陈","年龄":28}\n{"姓名":"小李","年龄":30}\n{"姓名":"无年龄"}')

    /* 去重 */
    expect('jsonl-dedupe','保留首次',S('jsonl-dedupe'),
      '{"编号":101,"品":"苹果"}\n{"编号":102,"品":"梨"}')
    expect('jsonl-dedupe','保留末次',S('jsonl-dedupe'),
      '{"编号":101,"品":"红苹果"}\n{"编号":102,"品":"梨"}')
    expect('jsonl-dedupe','保留首次','编号\n{"a":1}\n{"b":2}','{"a":1}')
    expectThrow('jsonl-dedupe','保留首次','编号',/首行填写配置/)

    /* 字段裁剪 */
    expect('jsonl-pick','仅保留',S('jsonl-pick'),'{"姓名":"小陈","年龄":28}\n{"姓名":"小林"}')
    expect('jsonl-pick','移除',S('jsonl-pick'),'{"城市":"杭州"}\n{"城市":"南京"}')
    expectThrow('jsonl-pick','仅保留','a,a\n{"a":1}',/不能重复/)

    /* 重命名 */
    expect('jsonl-rename','重命名',S('jsonl-rename'),'{"name":"小陈","age":28}\n{"name":"小林","age":30}')
    expectThrow('jsonl-rename','重命名','a=b\n{"a":1,"b":2}',/冲突/)
    expectThrow('jsonl-rename','重命名','a\n{"a":1}',/格式：旧名=新名/)

    /* 类型转换 */
    expect('jsonl-convert','转换',S('jsonl-convert'),
      '{"姓名":"小陈","年龄":28,"在职":true}\n{"姓名":"小林","年龄":"三十","在职":false}')
    expectThrow('jsonl-convert','转换','a:int\n{"a":1}',/类型只能是/)

    /* 缺失填充 */
    expect('jsonl-fill','填充',S('jsonl-fill'),
      '{"姓名":"小陈","城市":"杭州","分数":0}\n{"姓名":"小林","分数":95,"城市":"未知"}')
    expectThrow('jsonl-fill','填充','a\n{"a":1}',/格式：字段=默认值/)

    /* 嵌套拍平 */
    const flatOut=run('jsonl-flat','拍平',S('jsonl-flat'))
    expect('jsonl-flat','拍平',S('jsonl-flat'),
      '{"姓名":"小陈","地址.省":"浙江","地址.市":"杭州","标签":["安静","细心"]}\n{"姓名":"小林","地址":{}}')
    expect('jsonl-flat','还原',flatOut,S('jsonl-flat'))
    expectThrow('jsonl-flat','还原','{"a":1,"a.b":2}',/路径冲突/)
    expectThrow('jsonl-flat','还原','{"a..b":1}',/路径不合法/)

    /* CSV 互转 */
    expect('jsonl-csv','转 CSV',S('jsonl-csv'),
      '姓名,年龄,城市\n小陈,28,杭州\n"小,林",30,')
    expect('jsonl-csv','转 JSONL','姓名,年龄\n小陈,28\n"小,林",30',
      '{"姓名":"小陈","年龄":"28"}\n{"姓名":"小,林","年龄":"30"}')
    expectThrow('jsonl-csv','转 JSONL','a,a\n1,2',/表头不能重复/)
    expectThrow('jsonl-csv','转 JSONL','a,b\n1',/列数与表头不符/)
    expectThrow('jsonl-csv','转 JSONL','a\n"x',/引号未闭合/)
    expectThrow('jsonl-csv','转 CSV','{}',/没有字段/)

    /* 抽样预览 */
    expect('jsonl-sample','等距抽样',S('jsonl-sample'),'{"项":1}\n{"项":4}\n{"项":7}')
    expect('jsonl-sample','首尾预览',S('jsonl-sample'),
      '{"项":1}\n{"项":2}\n{"项":3}\n……省略 1 行……\n{"项":5}\n{"项":6}\n{"项":7}')

    /* 防原型污染 */
    expectThrow('jsonl-fill','填充','__proto__=1\n{"a":1}',/不合法/)
    expectThrow('jsonl-pick','仅保留','__proto__,a\n{"a":1}',/不合法/)
    expectThrow('jsonl-flat','还原','{"__proto__.污染":1}',/不合法/)
    expectThrow('jsonl-csv','转 JSONL','__proto__,a\n1,2',/不合法/)
    expect('jsonl-pick','仅保留','a\n{"a":1,"__proto__":{"污染":1}}','{"a":1}')
    good('Object.prototype 未被污染',!('污染' in {}))

    /* 规模限制 */
    expectThrow('jsonl-validate','校验',Array(20001).fill('{}').join('\n'),/2 万行/)
    expectThrow('jsonl-validate','校验','{"a":"'+ 'x'.repeat(500000) +'"}',/50 万字符/)

    if(failed){console.error('jsonlines.js 自测失败：'+failed+' 项，通过 '+passed+' 项');process.exitCode=1}
    else console.log('jsonlines.js 自测通过：'+passed+' 项断言（15 个 jsonl- 工具）。')
  })()
})()
