/* configs.js —— 离线配置文件文本工具集（35 项，cat=dev，id 前缀 configs-）
 * 支持 INI、.env、Java properties、简化 TOML 四类文本的校验、解析、规范化、互转、
 * 合并、比对与敏感值脱敏。纯文本计算：不读取磁盘配置、不执行命令、不联网。
 * 直接运行 node configs.js 执行内置示例与边界自测；浏览器中复用全局 add 注册。 */
;(()=>{
  'use strict'
  const local={}
  const add=typeof globalThis.add==='function'?globalThis.add:
    (id,cat,name,desc,sample,actions)=>{local[id]={id,cat,name,desc,sample,actions}}

  const LIMIT='仅处理粘贴文本，不读取磁盘、不执行命令、不联网；输入上限 20 万字符 / 5000 行 / 3000 个配置项。'
  const desc=d=>d+' '+LIMIT
  const fail=m=>{throw Error(m)}
  const norm=s=>{
    if(typeof s!=='string'&&typeof s!=='number')fail('请输入配置文本')
    return String(s).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  }
  function lines(s){
    const t=norm(s)
    if(!t.trim())fail('请输入配置文本')
    if(t.length>200000)fail('输入超过 20 万字符，请分批处理')
    const ls=t.split('\n')
    if(ls.length>5000)fail('输入超过 5000 行，请分批处理')
    return ls
  }
  const short=(v,n=80)=>String(v).length>n?String(v).slice(0,n)+'…':String(v)
  const KEY_RE=/^[A-Za-z0-9_.-]+$/
  const SEC_RE=/^[A-Za-z0-9_.-]+$/
  const TOML_SEG=/^[A-Za-z0-9_-]+$/

  /* ---------- INI ---------- */
  function unescapeIni(s,lineNo){
    let out=''
    for(let i=0;i<s.length;i++){
      if(s[i]!=='\\'){out+=s[i];continue}
      const c=s[++i]
      const map={n:'\n',r:'\r',t:'\t','\\':'\\','"':'"'}
      if(!(c in map))fail('第 '+lineNo+' 行含不支持的转义符 \\'+(c??'')+'（双引号内仅支持 \\n \\r \\t \\\\ \\"）')
      out+=map[c]
    }
    return out
  }
  function parseIni(s){
    const ls=lines(s),items=[],seen=new Map(),sections=[]
    let cur=''
    ls.forEach((raw,n)=>{
      const lineNo=n+1,line=raw.trim()
      if(!line||line[0]==='#'||line[0]===';')return
      if(line[0]==='['){
        if(!line.endsWith(']'))fail('第 '+lineNo+' 行节名缺少右方括号')
        const sec=line.slice(1,-1).trim()
        if(!SEC_RE.test(sec))fail('第 '+lineNo+' 行节名“'+sec+'”无效：仅允许字母、数字、下划线、点和连字符')
        cur=sec
        if(!sections.includes(sec))sections.push(sec)
        return
      }
      const i=line.search(/[=:]/)
      if(i<0)fail('第 '+lineNo+' 行缺少等号或冒号：应为“键=值”或“[节名]”')
      const key=line.slice(0,i).trim(),rawVal=line.slice(i+1).trim()
      if(!KEY_RE.test(key))fail('第 '+lineNo+' 行键名“'+key+'”无效：仅允许字母、数字、下划线、点和连字符')
      let val=rawVal
      if(rawVal.length>=2&&rawVal[0]==='"'&&rawVal.endsWith('"'))val=unescapeIni(rawVal.slice(1,-1),lineNo)
      else if(rawVal.length>=2&&rawVal[0]==="'"&&rawVal.endsWith("'"))val=rawVal.slice(1,-1)
      const full=cur?cur+'.'+key:key
      if(seen.has(full))fail('第 '+lineNo+' 行键“'+full+'”重复（首次出现在第 '+seen.get(full)+' 行）')
      if(items.length>=3000)fail('配置项超过 3000 个，请分批处理')
      seen.set(full,lineNo)
      items.push({key:full,value:val,line:lineNo})
    })
    if(!items.length)fail('未解析到任何 INI 配置项')
    return {items,sections}
  }
  const iniVal=v=>{
    const str=String(v)
    if(str===''||/[\s#;="'\n\r]/.test(str))return '"'+str.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\n/g,'\\n').replace(/\r/g,'\\r')+'"'
    return str
  }
  const sectionOf=k=>{
    const i=k.lastIndexOf('.')
    return i>0?{section:k.slice(0,i),local:k.slice(i+1)}:{section:'',local:k}
  }
  function emitIni(items){
    const out=[],groups=new Map()
    for(const it of items){
      const {section,local}=sectionOf(it.key)
      if(!section)out.push(local+'='+iniVal(it.value))
      else{
        if(!groups.has(section))groups.set(section,[])
        groups.get(section).push(local+'='+iniVal(it.value))
      }
    }
    for(const [sec,list] of groups){out.push('['+sec+']');out.push(...list)}
    return out.join('\n')
  }

  /* ---------- .env ---------- */
  function unescapeEnv(s,lineNo){
    let out=''
    for(let i=0;i<s.length;i++){
      if(s[i]!=='\\'){out+=s[i];continue}
      const c=s[++i]
      const map={n:'\n',r:'\r',t:'\t','"':'"','\\':'\\','$':'$'}
      if(!(c in map))fail('第 '+lineNo+' 行含不支持的转义符 \\'+(c??'')+'（双引号内仅支持 \\n \\r \\t \\" \\\\ \\$）')
      out+=map[c]
    }
    return out
  }
  function parseEnv(s){
    const ls=lines(s),items=[],seen=new Map()
    ls.forEach((raw,n)=>{
      const lineNo=n+1,line=raw.trim()
      if(!line||line[0]==='#')return
      const body=line.replace(/^export[ \t]+/,'')
      const i=body.indexOf('=')
      if(i<0)fail('第 '+lineNo+' 行缺少等号：应为“KEY=值”')
      const key=body.slice(0,i).trim(),rawVal=body.slice(i+1).trim()
      if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))fail('第 '+lineNo+' 行变量名“'+key+'”无效：应以字母或下划线开头，仅含字母、数字、下划线')
      if(seen.has(key))fail('第 '+lineNo+' 行变量“'+key+'”重复（首次出现在第 '+seen.get(key)+' 行）')
      let val
      if(rawVal[0]==='"'){
        let end=-1
        for(let p=1;p<rawVal.length;p++){
          if(rawVal[p]==='\\'){p++;continue}
          if(rawVal[p]==='"'){end=p;break}
        }
        if(end<0)fail('第 '+lineNo+' 行双引号未闭合')
        const tail=rawVal.slice(end+1).trim()
        if(tail&&!tail.startsWith('#'))fail('第 '+lineNo+' 行右引号后存在多余内容')
        val=unescapeEnv(rawVal.slice(1,end),lineNo)
      }else if(rawVal[0]==="'"){
        const end=rawVal.indexOf("'",1)
        if(end<0)fail('第 '+lineNo+' 行单引号未闭合')
        const tail=rawVal.slice(end+1).trim()
        if(tail&&!tail.startsWith('#'))fail('第 '+lineNo+' 行右引号后存在多余内容')
        val=rawVal.slice(1,end)
      }else{
        const hash=rawVal.search(/\s+#/)
        val=(hash<0?rawVal:rawVal.slice(0,hash)).trim()
      }
      if(items.length>=3000)fail('变量超过 3000 个，请分批处理')
      seen.set(key,lineNo)
      items.push({key,value:val,line:lineNo})
    })
    if(!items.length)fail('未解析到任何 .env 变量')
    return {items}
  }
  const envVal=v=>{
    const str=String(v)
    if(str!==''&&!/[\s#"'$=\\]/.test(str))return str
    return '"'+str.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\$/g,'\\$')
      .replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\t/g,'\\t')+'"'
  }
  function envKey(k){
    const s=k.replace(/[^A-Za-z0-9_]+/g,'_').replace(/^[^A-Za-z_]+/,'_').toUpperCase()
    if(!s)fail('键名“'+k+'”无法映射为 .env 变量名')
    return s
  }
  function emitEnv(items){
    const seen=new Map(),out=[]
    for(const it of items){
      const k=envKey(it.key)
      if(seen.has(k))fail('键“'+it.key+'”映射为 .env 变量名“'+k+'”后与“'+seen.get(k)+'”重名，请调整键名')
      seen.set(k,it.key)
      out.push(k+'='+envVal(it.value))
    }
    return out.join('\n')
  }

  /* ---------- Java properties ---------- */
  function logicalLines(ls){
    const out=[]
    for(let i=0;i<ls.length;){
      const start=i+1
      let cur=ls[i]
      while(cur.endsWith('\\')){
        let bs=0
        for(let j=cur.length-1;j>=0&&cur[j]==='\\';j--)bs++
        if(bs%2===0||i+1>=ls.length)break
        cur=cur.slice(0,-1)+ls[++i].replace(/^[ \t\f]+/,'')
      }
      out.push({raw:cur,line:start})
      i++
    }
    return out
  }
  function unescapeProps(s,lineNo,forKey=false){
    let out=''
    for(let i=0;i<s.length;i++){
      if(s[i]!=='\\'){out+=s[i];continue}
      const c=s[++i]
      if(c===undefined){out+='\\';break}
      const simple={n:'\n',r:'\r',t:'\t',f:'\f'}
      if(c in simple){out+=simple[c];continue}
      if(c==='u'){
        const hex=s.slice(i+1,i+5),cp=parseInt(hex,16)
        if(!/^[0-9a-fA-F]{4}$/.test(hex))fail('第 '+lineNo+' 行 \\u 转义后需要 4 位十六进制数字')
        if(cp>=0xD800&&cp<=0xDBFF){
          if(s.slice(i+5,i+7)!=='\\u')fail('第 '+lineNo+' 行高代理项缺少配对的低代理项')
          const low=s.slice(i+7,i+11)
          if(!/^[0-9a-fA-F]{4}$/.test(low))fail('第 '+lineNo+' 行低代理项不是 4 位十六进制数字')
          const lp=parseInt(low,16)
          if(lp<0xDC00||lp>0xDFFF)fail('第 '+lineNo+' 行低代理项码位无效')
          out+=String.fromCodePoint(0x10000+(cp-0xD800)*0x400+(lp-0xDC00))
          i+=10
        }else if(cp>=0xDC00&&cp<=0xDFFF)fail('第 '+lineNo+' 行出现孤立低代理项')
        else{out+=String.fromCharCode(cp);i+=4}
        continue
      }
      if('=:#!\\ '.includes(c)||(forKey&&/\s/.test(c))){out+=c;continue}
      fail('第 '+lineNo+' 行含不支持的转义符 \\'+c+'（仅支持 \\n \\r \\t \\f \\uXXXX 与分隔符、反斜杠转义）')
    }
    return out
  }
  function escapeProps(v,ascii=false){
    let out=String(v).replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/\r/g,'\\r')
      .replace(/\t/g,'\\t').replace(/\f/g,'\\f').replace(/=/g,'\\=').replace(/:/g,'\\:')
    if(out[0]===' '||out[0]==='\t')out='\\'+out[0]+out.slice(1)
    if(ascii){
      let res=''
      for(const ch of out){
        const cp=ch.codePointAt(0)
        if(cp<=0x7E)res+=ch
        else if(cp<=0xFFFF)res+='\\u'+cp.toString(16).padStart(4,'0')
        else{
          const x=cp-0x10000
          res+='\\u'+(0xD800+(x>>10)).toString(16).padStart(4,'0')+'\\u'+(0xDC00+(x&0x3FF)).toString(16).padStart(4,'0')
        }
      }
      out=res
    }
    return out
  }
  function parseProps(s){
    const ls=lines(s),items=[],seen=new Map(),logical=logicalLines(ls)
    for(const {raw,line:lineNo} of logical){
      if(!raw.trim()||/^[ \t]*[#!]/.test(raw))continue
      let sep=-1,sepChar=''
      for(let p=0;p<raw.length;p++){
        if(raw[p]==='\\'){p++;continue}
        if(raw[p]==='='||raw[p]===':'){sep=p;sepChar=raw[p];break}
        if(/\s/.test(raw[p])){
          let q=p
          while(q<raw.length&&/\s/.test(raw[q]))q++
          if(q<raw.length&&raw[q]!=='='&&raw[q]!==':'){sep=p;sepChar=' ';break}
          p=q-1
        }
      }
      if(sep<0)fail('第 '+lineNo+' 行缺少分隔符：应为“键=值”“键:值”或“键 值”')
      const rawKey=raw.slice(0,sep).trimEnd()
      const rawVal=(sepChar===' '?raw.slice(sep):raw.slice(sep+1)).trimStart()
      if(!rawKey)fail('第 '+lineNo+' 行键名不能为空')
      const key=unescapeProps(rawKey,lineNo,true)
      const val=unescapeProps(rawVal,lineNo)
      if(!key)fail('第 '+lineNo+' 行键名不能为空')
      if(seen.has(key))fail('第 '+lineNo+' 行键“'+key+'”重复（首次出现在第 '+seen.get(key)+' 行）')
      if(items.length>=3000)fail('配置项超过 3000 个，请分批处理')
      seen.set(key,lineNo)
      items.push({key,value:val,line:lineNo})
    }
    if(!items.length)fail('未解析到任何 Java properties 配置项')
    return {items}
  }
  const emitProps=items=>{
    for(const it of items)if(!KEY_RE.test(it.key))fail('键“'+it.key+'”含不适合 properties 的字符')
    return items.map(it=>it.key+'='+escapeProps(it.value,true)).join('\n')
  }

  /* ---------- 简化 TOML ---------- */
  function stripTomlComment(raw){
    let q=''
    for(let i=0;i<raw.length;i++){
      const c=raw[i]
      if(q==='"'&&c==='\\'){i++;continue}
      if(q){if(c===q)q=''}
      else if(c==='"'||c==="'")q=c
      else if(c==='#')return raw.slice(0,i)
    }
    return raw
  }
  function findTomlEq(line){
    let q=''
    for(let i=0;i<line.length;i++){
      const c=line[i]
      if(q==='"'&&c==='\\'){i++;continue}
      if(q){if(c===q)q=''}
      else if(c==='"'||c==="'")q=c
      else if(c==='=')return i
    }
    return -1
  }
  function unescapeToml(s,lineNo){
    let out=''
    for(let i=0;i<s.length;i++){
      if(s[i]!=='\\'){out+=s[i];continue}
      const c=s[++i]
      const map={n:'\n',r:'\r',t:'\t','"':'"','\\':'\\',b:'\b',f:'\f'}
      if(c==='u'){
        const hex=s.slice(i+1,i+5)
        if(!/^[0-9a-fA-F]{4}$/.test(hex))fail('第 '+lineNo+' 行 \\u 转义后需要 4 位十六进制数字')
        out+=String.fromCharCode(parseInt(hex,16))
        i+=4
      }else if(c in map)out+=map[c]
      else fail('第 '+lineNo+' 行含不支持的转义符 \\'+(c??'')+'（仅支持 \\n \\r \\t \\b \\f \\" \\\\ \\uXXXX）')
    }
    return out
  }
  function splitTomlArray(body,lineNo){
    const parts=[],qStack=[]
    let depth=0,start=0
    for(let i=0;i<body.length;i++){
      const c=body[i]
      if(depth===0&&(c==='"'||c==="'")){
        qStack.push(c)
        while(i+1<body.length){
          i++
          if(c==='"'&&body[i]==='\\'){i++;continue}
          if(body[i]===c)break
        }
        continue
      }
      if(c==='[')depth++
      else if(c===']')depth--
      else if(c===','&&depth===0){parts.push(body.slice(start,i).trim());start=i+1}
    }
    parts.push(body.slice(start).trim())
    return parts.filter((p,i)=>p||i<parts.length-1)
  }
  function parseTomlScalar(raw,lineNo){
    const s=raw.trim()
    if(!s)fail('第 '+lineNo+' 行数组元素不能为空')
    if(s[0]==='"'){
      if(!s.endsWith('"')||s.length<2)fail('第 '+lineNo+' 行双引号字符串未闭合')
      return {value:unescapeToml(s.slice(1,-1),lineNo),type:'字符串',raw:s}
    }
    if(s[0]==="'"){
      const end=s.indexOf("'",1)
      if(end<0||s.slice(end+1).trim())fail('第 '+lineNo+' 行单引号字符串未闭合或有多余内容')
      return {value:s.slice(1,end),type:'字符串',raw:s}
    }
    if(s==='true'||s==='false')return {value:s,type:'布尔',raw:s}
    if(/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)){
      const num=Number(s)
      if(!Number.isFinite(num)||(Number.isInteger(num)&&!Number.isSafeInteger(num)))fail('第 '+lineNo+' 行数字“'+s+'”超出安全范围')
      return {value:s,type:'数字',raw:s}
    }
    fail('第 '+lineNo+' 行值“'+short(s,40)+'”不受支持：仅支持字符串、布尔、有限数字或一维标量数组')
  }
  function parseTomlValue(raw,lineNo){
    const s=raw.trim()
    if(!s)fail('第 '+lineNo+' 行缺少值')
    if(s[0]==='['){
      if(!s.endsWith(']'))fail('第 '+lineNo+' 行数组缺少右方括号')
      const inner=s.slice(1,-1).trim()
      if(!inner)return {value:'[]',type:'数组',raw:'[]'}
      const parts=splitTomlArray(inner,lineNo)
      if(parts.length>1&&parts[parts.length-1]==='')parts.pop()
      const vals=parts.map(p=>parseTomlScalar(p,lineNo))
      return {value:JSON.stringify(vals.map(v=>v.value)),type:'数组',raw:'['+vals.map(v=>v.raw).join(', ')+']'}
    }
    return parseTomlScalar(s,lineNo)
  }
  function parseToml(s){
    const ls=lines(s),items=[],seen=new Map(),tables=[]
    let cur=''
    ls.forEach((raw,n)=>{
      const lineNo=n+1,line=stripTomlComment(raw).trim()
      if(!line)return
      if(line[0]==='['){
        if(!line.endsWith(']'))fail('第 '+lineNo+' 行表名缺少右方括号')
        const path=line.slice(1,-1).trim()
        if(!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(path))fail('第 '+lineNo+' 行表名“'+path+'”无效：仅支持点分字母、数字、下划线和连字符')
        if(tables.includes(path))fail('第 '+lineNo+' 行表“'+path+'”重复定义')
        cur=path
        tables.push(path)
        return
      }
      const i=findTomlEq(line)
      if(i<0)fail('第 '+lineNo+' 行缺少等号：应为“键 = 值”或“[表名]”')
      const key=line.slice(0,i).trim()
      if(!TOML_SEG.test(key))fail('第 '+lineNo+' 行键名“'+key+'”无效：仅允许字母、数字、下划线和连字符')
      const full=cur?cur+'.'+key:key
      if(seen.has(full))fail('第 '+lineNo+' 行键“'+full+'”重复（首次出现在第 '+seen.get(full)+' 行）')
      if(items.length>=3000)fail('配置项超过 3000 个，请分批处理')
      const v=parseTomlValue(line.slice(i+1),lineNo)
      seen.set(full,lineNo)
      items.push({key:full,value:v.value,type:v.type,raw:v.raw,line:lineNo})
    })
    if(!items.length)fail('未解析到任何简化 TOML 配置项')
    return {items,tables}
  }
  const tomlStr=v=>'"'+String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\t/g,'\\t')+'"'
  function emitToml(items){
    const out=[],groups=new Map()
    for(const it of items){
      const {section,local}=sectionOf(it.key)
      if(!TOML_SEG.test(local))fail('键名“'+local+'”不适合简化 TOML：仅允许字母、数字、下划线和连字符')
      const val=it.raw||tomlStr(it.value)
      if(!section)out.push(local+' = '+val)
      else{
        if(!/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(section))fail('表名“'+section+'”不适合简化 TOML')
        if(!groups.has(section))groups.set(section,[])
        groups.get(section).push(local+' = '+val)
      }
    }
    for(const [sec,list] of groups){out.push('['+sec+']');out.push(...list)}
    return out.join('\n')
  }

  /* ---------- 通用：双文档解析、合并、比对 ---------- */
  const PARSERS={ini:parseIni,env:parseEnv,props:parseProps,toml:parseToml}
  const EMITTERS={ini:emitIni,env:emitEnv,props:emitProps,toml:emitToml}
  function splitPair(s){
    const ls=lines(s),idx=[]
    ls.forEach((l,i)=>{if(/^\s*===\s*$/.test(l))idx.push(i)})
    if(idx.length!==1)fail('请用单独一行“===”分隔两份配置，且分隔符只出现一次')
    const a=ls.slice(0,idx[0]).join('\n'),b=ls.slice(idx[0]+1).join('\n')
    if(!a.trim())fail('第一份配置不能为空')
    if(!b.trim())fail('第二份配置不能为空')
    return [a,b]
  }
  function readTwo(s,fmt){
    const parser=PARSERS[fmt]
    if(!parser)fail('不支持的格式“'+fmt+'”：仅支持 ini / env / props / toml')
    const [a,b]=splitPair(s)
    return [parser(a).items,parser(b).items]
  }
  function mergePair(s,fmt){
    const [a,b]=readTwo(s,fmt),map=new Map(),over=[]
    for(const it of a)map.set(it.key,it)
    for(const it of b){
      if(map.has(it.key))over.push(it.key)
      map.set(it.key,it)
    }
    const items=[...map.values()]
    const head='# 合并完成：共 '+items.length+' 项，后一份覆盖前一份 '+over.length+' 项'
    return head+'\n'+EMITTERS[fmt](items)
  }
  function canonItems(fmt,text){
    const seen=new Map()
    return PARSERS[fmt](text).items.map(it=>{
      const k=envKey(it.key)
      if(seen.has(k))fail('第 '+it.line+' 行键“'+it.key+'”统一映射为“'+k+'”后与“'+seen.get(k)+'”重名，请先调整键名')
      seen.set(k,it.key)
      return {key:k,value:it.value}
    })
  }
  function diffPair(aItems,bItems){
    const a=new Map(aItems.map(x=>[x.key,x.value])),b=new Map(bItems.map(x=>[x.key,x.value]))
    const added=[],removed=[],changed=[],same=[]
    for(const [k,v] of b){
      if(!a.has(k))added.push([k,v])
      else if(a.get(k)!==v)changed.push([k,a.get(k),v])
      else same.push(k)
    }
    for(const [k,v] of a)if(!b.has(k))removed.push([k,v])
    const out=[]
    const block=(title,list,fn)=>{
      out.push(title+'：'+list.length+' 项')
      list.slice(0,200).forEach(x=>out.push('  '+fn(x)))
      if(list.length>200)out.push('  ……其余 '+(list.length-200)+' 项略')
    }
    block('新增',added,x=>'+ '+x[0]+'='+short(x[1]))
    block('删除',removed,x=>'- '+x[0]+'='+short(x[1]))
    block('变更',changed,x=>'~ '+x[0]+'：'+short(x[1])+' -> '+short(x[2]))
    out.push('相同：'+same.length+' 项')
    return out.join('\n')
  }

  /* ---------- 通用：敏感键脱敏 ---------- */
  const RULES=[
    ['口令密码',/password|passwd|pwd|密码|口令/i],
    ['密钥令牌',/secret|token|api[_-]?key|access[_-]?key|private[_-]?key|密钥|令牌/i],
    ['会话授权',/authorization|cookie|session|credential|auth|会话|凭证/i]
  ]
  const sensitiveKind=k=>{
    for(const [label,re] of RULES)if(re.test(k))return label
    return null
  }
  const assignment=/^([ \t]*(?:export[ \t]+)?)([A-Za-z0-9_.\-\u4e00-\u9fa5]+)([ \t]*[=:][ \t]*|[ \t]+)(.*)$/
  function redactLine(raw,lineNo,matchKey){
    if(/^[ \t]*(?:[#;!]|\[)/.test(raw))return {text:raw,hit:null}
    const m=raw.match(assignment)
    if(!m)return {text:raw,hit:null}
    const [,indent,key,sep,rest]=m
    if(!matchKey(key))return {text:raw,hit:null}
    if(rest[0]==='"'||rest[0]==="'"){
      const q=rest[0]
      let p=1
      while(p<rest.length){
        if(q==='"'&&rest[p]==='\\'){p+=2;continue}
        if(rest[p]===q)break
        p++
      }
      if(p>=rest.length)fail('第 '+lineNo+' 行引号未闭合，无法脱敏')
      return {text:indent+key+sep+q+'******'+q+rest.slice(p+1),hit:key}
    }
    const cm=rest.search(/[ \t]+[#;]/)
    const end=cm<0?rest.length:cm
    return {text:indent+key+sep+'******'+rest.slice(end),hit:key}
  }
  function checkRedactInput(s){
    const ls=lines(s)
    let assign=0
    for(const raw of ls){
      if(assignment.test(raw))assign++
    }
    if(!assign)fail('未找到“键=值”形式的配置项：请粘贴 INI、.env、properties 或简化 TOML 文本')
    return ls
  }

  /* ================= 1—7：INI ================= */
  add('configs-ini-check','dev','INI 语法检查',
    desc('格式：粘贴 INI 文本，支持 [节名]、键=值 或 键:值、# 与 ; 整行注释、单双引号值（双引号内支持 \\n \\r \\t \\\\ \\"）；不支持行内注释、多行续行和节内重复键，重复键或非法字符报中文错误并指出行号。'),
    '[db]\nhost=127.0.0.1\nport=5432\npassword="sec\\nret"\n[app]\ndebug=true',{
      '处理':s=>{const r=parseIni(s);return '检查通过：共 '+r.items.length+' 个键，'+r.sections.length+' 个节（顶层 '+r.items.filter(x=>!sectionOf(x.key).section).length+' 个键）'}
    })
  add('configs-ini-parse','dev','INI 转扁平键值对',
    desc('格式：粘贴 INI 文本，输出“键=值”逐行清单；节内键名写成“节名.键名”，顶层键保持原名，空值保留；不支持行内注释与重复键。'),
    '[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时',{
      '处理':s=>parseIni(s).items.map(x=>x.key+'='+x.value).join('\n')
    })
  add('configs-ini-sections','dev','INI 分节清单',
    desc('格式：粘贴 INI 文本，按出现顺序列出各节名称、节内键数与首个键所在行号；顶层键单独列出；不支持行内注释与重复键。'),
    '[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时',{
      '处理':s=>{
        const r=parseIni(s),out=[]
        const top=r.items.filter(x=>!sectionOf(x.key).section)
        if(top.length)out.push('（顶层）键数：'+top.length)
        for(const sec of r.sections){
          const list=r.items.filter(x=>sectionOf(x.key).section===sec)
          out.push('['+sec+'] 键数：'+list.length+'，首行：'+list[0].line)
        }
        return out.join('\n')
      }
    })
  add('configs-ini-normalize','dev','INI 规范化排序',
    desc('格式：粘贴 INI 文本，去除注释与空行、统一为“键=值”、顶层键在前、各节按名称字典序排列、节内按键名字典序排列，并对需要的值加双引号；不推断类型。'),
    '[app]\nname=工时\n[db]\nport=5432\nhost=127.0.0.1\n# 注释\n[app]\ntheme=dark',{
      '处理':s=>emitIni(parseIni(s).items.slice().sort((a,b)=>a.key.localeCompare(b.key,'en')))
    })
  add('configs-ini-to-env','dev','INI 转 .env',
    desc('格式：粘贴 INI 文本，输出 .env 变量清单；键名中的非 [A-Za-z0-9_] 字符替换为下划线并转大写（如 db.pool.size → DB_POOL_SIZE），映射后重名会报中文错误；值统一按字符串安全加引号，不推断类型。'),
    '[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时',{
      '处理':s=>emitEnv(parseIni(s).items)
    })
  add('configs-ini-to-props','dev','INI 转 Java properties',
    desc('格式：粘贴 INI 文本，节名与键名用点号拼接，输出 key=value 形式的 ASCII 兼容 .properties（非 ASCII 字符转 \\uXXXX，分隔符与换行转义）；值统一按字符串处理。'),
    '[db]\nhost=127.0.0.1\n[app]\nname=工时',{
      '处理':s=>emitProps(parseIni(s).items)
    })
  add('configs-ini-to-toml','dev','INI 转简化 TOML',
    desc('格式：粘贴 INI 文本，最后一处点号前的部分作为 [表名]、其余作为键名，输出“键 = "字符串"”；所有值按字符串加引号，不推断数字或布尔类型；键名与表名需仅含字母、数字、下划线和连字符。'),
    '[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时',{
      '处理':s=>emitToml(parseIni(s).items)
    })

  /* ================= 8—14：.env ================= */
  add('configs-env-check','dev','.env 语法检查',
    desc('格式：粘贴 .env 文本，支持 export 前缀、# 整行注释、单引号字面量与双引号转义（\\n \\r \\t \\" \\\\ \\$）、未加引号值后的“空格+#”注释；变量名须以字母或下划线开头，重复变量报中文错误。'),
    'export DB_HOST=127.0.0.1\nDB_PORT=5432\nAPP_NAME="工时 系统"\n# 注释',{
      '处理':s=>{const r=parseEnv(s);return '检查通过：共 '+r.items.length+' 个变量，首行：'+r.items[0].line}
    })
  add('configs-env-parse','dev','.env 转扁平键值对',
    desc('格式：粘贴 .env 文本，去掉 export 前缀与值外层引号、还原双引号转义与行内注释，输出“KEY=值”逐行清单；单引号内不做转义还原，不允许重复变量。'),
    'export DB_HOST=127.0.0.1\nDB_PORT=5432\nAPP_NAME="工时\\n系统" # 说明',{
      '处理':s=>parseEnv(s).items.map(x=>x.key+'='+x.value).join('\n')
    })
  add('configs-env-template','dev','.env 生成空白模板',
    desc('格式：粘贴 .env 文本，仅保留变量名并按字典序输出“KEY=”空值模板（隐藏原值，便于分发填写）；不保留注释，重复变量报中文错误。'),
    'export DB_HOST=127.0.0.1\nDB_PASSWORD=abc123\nDB_PORT=5432',{
      '处理':s=>'# 空白模板（共 '+parseEnv(s).items.length+' 项）\n'+
        parseEnv(s).items.slice().sort((a,b)=>a.key.localeCompare(b.key,'en')).map(x=>x.key+'=').join('\n')
    })
  add('configs-env-expand','dev','.env 变量引用展开',
    desc('格式：粘贴 .env 文本，展开值中的 ${KEY} 与 $KEY 引用（嵌套最多 100 层，结果最多 20 万字符），输出全部 KEY=值；未定义变量或循环引用报中文错误；大括号形式适合与相邻字符连写。'),
    'HOST=127.0.0.1\nPORT=5432\nURL=postgres://${HOST}:${PORT}/app',{
      '处理':s=>{
        const items=parseEnv(s).items,map=new Map(items.map(x=>[x.key,x.value]))
        const cache=new Map()
        let budget=200000-(items.length-1)
        const resolve=(key,stack,lineNo)=>{
          if(cache.has(key)){
            const cached=cache.get(key)
            if(stack.size+cached.depth>100)fail('变量引用嵌套超过 100 层')
            return cached.value
          }
          if(stack.size>=100)fail('变量引用嵌套超过 100 层')
          if(!map.has(key))fail('第 '+lineNo+' 行引用了未定义的变量“'+key+'”')
          if(stack.has(key))fail('第 '+lineNo+' 行存在循环变量引用：“'+[...stack,key].join(' → ')+'”')
          stack.add(key)
          let size=0,depth=1
          const v=map.get(key).replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,(_,a,b)=>{
            const part=resolve(a||b,stack,lineNo)
            depth=Math.max(depth,1+cache.get(a||b).depth)
            size+=part.length
            if(size>budget)fail('展开结果超过 20 万字符')
            return part
          })
          budget-=key.length+1+envVal(v).length
          if(budget<0)fail('展开结果超过 20 万字符')
          cache.set(key,{value:v,depth})
          stack.delete(key)
          return v
        }
        return items.map(x=>x.key+'='+envVal(resolve(x.key,new Set(),x.line))).join('\n')
      }
    })
  add('configs-env-to-ini','dev','.env 转 INI',
    desc('格式：粘贴 .env 文本，全部变量放入 [env] 节并保留原变量名，输出 INI 文本；值按字符串安全加引号，不拆分下划线为节名。'),
    'DB_HOST=127.0.0.1\nDB_PORT=5432\nAPP_NAME=工时',{
      '处理':s=>emitIni(parseEnv(s).items.map(x=>({key:'env.'+x.key,value:x.value})))
    })
  add('configs-env-to-props','dev','.env 转 Java properties',
    desc('格式：粘贴 .env 文本，保留变量名并输出 ASCII 兼容 .properties（非 ASCII 字符转 \\uXXXX，等号、冒号、反斜杠与换行转义）；值统一按字符串处理。'),
    'DB_HOST=127.0.0.1\nAPP_NAME=工时',{
      '处理':s=>emitProps(parseEnv(s).items)
    })
  add('configs-env-to-toml','dev','.env 转简化 TOML',
    desc('格式：粘贴 .env 文本，全部变量放入 [env] 表并输出“KEY = "字符串"”；值统一按字符串加引号，不推断数字或布尔类型，变量名需仅含字母、数字、下划线。'),
    'DB_HOST=127.0.0.1\nDB_PORT=5432',{
      '处理':s=>emitToml(parseEnv(s).items.map(x=>({key:'env.'+x.key,value:x.value})))
    })

  /* ================= 15—19：Java properties ================= */
  add('configs-props-check','dev','Java properties 语法检查',
    desc('格式：粘贴 .properties 文本，支持 # / ! 注释、= / : / 空白分隔、反斜杠续行、\\n \\r \\t \\f \\uXXXX 及分隔符转义；未知转义、非法 \\u 或重复键报中文错误并指出行号。'),
    '# 应用配置\napp.title=设备管理\napp.path=C\\:\\\\data\napp.note=第一行\\\n  第二行',{
      '处理':s=>{const r=parseProps(s);return '检查通过：共 '+r.items.length+' 个键，'+logicalLines(lines(s)).length+' 行有效逻辑行'}
    })
  add('configs-props-parse','dev','Java properties 转扁平键值对',
    desc('格式：粘贴 .properties 文本，还原 \\n \\t \\uXXXX 等转义并合并续行，输出“键=值”逐行清单；值中的真实换行以 \\n 表示，避免破坏逐行格式；重复键报中文错误。'),
    'app.title=设备管理\napp.greeting=\\u4f60\\u597d\\n欢迎\napp.path=C\\:\\\\data',{
      '处理':s=>parseProps(s).items.map(x=>x.key+'='+x.value.replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\t/g,'\\t')).join('\n')
    })
  add('configs-props-to-ini','dev','Java properties 转 INI',
    desc('格式：粘贴 .properties 文本，键名最后一处点号之前作为 [节名]（可含点号，如 a.b.c → [a.b] 与 c），无点号键放在顶层；值统一按字符串转义为 INI 双引号形式。'),
    'db.host=127.0.0.1\ndb.pool.size=10\napp=工时',{
      '处理':s=>emitIni(parseProps(s).items)
    })
  add('configs-props-to-env','dev','Java properties 转 .env',
    desc('格式：粘贴 .properties 文本，键名中的点号等非 [A-Za-z0-9_] 字符替换为下划线并转大写（如 db.pool.size → DB_POOL_SIZE），映射重名报中文错误；值按字符串安全加引号。'),
    'db.host=127.0.0.1\ndb.pool.size=10\napp.name=工时',{
      '处理':s=>emitEnv(parseProps(s).items)
    })
  add('configs-props-to-toml','dev','Java properties 转简化 TOML',
    desc('格式：粘贴 .properties 文本，键名按点号拆为 [表名] 与键名（如 db.pool.size → [db.pool] 下 size），输出“键 = "字符串"”；值统一按字符串，不推断类型。'),
    'db.host=127.0.0.1\ndb.pool.size=10',{
      '处理':s=>emitToml(parseProps(s).items)
    })

  /* ================= 20—25：简化 TOML ================= */
  add('configs-toml-check','dev','简化 TOML 语法检查',
    desc('格式：粘贴简化 TOML，支持 [表] 与 [a.b] 点分表、双引号/单引号字符串、true/false、有限十进制数字、一维标量数组、# 注释；不支持内联表、数组表、多行字符串、日期与点分键，重复表或键报中文错误。'),
    'title = "工时"\nport = 5432\nenabled = true\ntags = ["dev", "local"]\n\n[db]\nhost = "127.0.0.1"',{
      '处理':s=>{
        const r=parseToml(s),types={}
        for(const it of r.items)types[it.type]=(types[it.type]||0)+1
        return '检查通过：共 '+r.items.length+' 个键，'+r.tables.length+' 个表；'+Object.entries(types).map(([k,v])=>k+' '+v).join('、')
      }
    })
  add('configs-toml-parse','dev','简化 TOML 转扁平键值对',
    desc('格式：粘贴简化 TOML，输出“节.键=值”逐行清单；字符串去掉引号，数组以 JSON 形式输出，布尔与数字保持原样；不支持内联表、数组表与多行字符串。'),
    'title = "工时"\nport = 5432\n[db]\nhost = "127.0.0.1"\ntags = ["a", "b"]',{
      '处理':s=>parseToml(s).items.map(x=>x.key+'='+x.value).join('\n')
    })
  add('configs-toml-tables','dev','简化 TOML 表清单',
    desc('格式：粘贴简化 TOML，按定义顺序列出每个 [表名] 的直接键数、首行号与键名清单；顶层键单独列出；不支持内联表或数组表。'),
    'title = "工时"\n[db]\nhost = "127.0.0.1"\nport = 5432\n[db.pool]\nmax = 10',{
      '处理':s=>{
        const r=parseToml(s),out=[]
        const top=r.items.filter(x=>!sectionOf(x.key).section)
        if(top.length)out.push('（顶层）键数：'+top.length+'，键：'+top.map(x=>sectionOf(x.key).local).join(', '))
        for(const t of r.tables){
          const list=r.items.filter(x=>sectionOf(x.key).section===t)
          out.push('['+t+'] 键数：'+list.length+'，首行：'+list[0].line+'，键：'+list.map(x=>sectionOf(x.key).local).join(', '))
        }
        return out.join('\n')
      }
    })
  add('configs-toml-to-ini','dev','简化 TOML 转 INI',
    desc('格式：粘贴简化 TOML，表转为 INI 的 [节名]，字符串、布尔、数字与一维数组统一转为字符串值并按需加引号；不支持内联表、数组表与多行字符串。'),
    'title = "工时"\nport = 5432\n[db]\nhost = "127.0.0.1"\nenabled = true',{
      '处理':s=>emitIni(parseToml(s).items)
    })
  add('configs-toml-to-env','dev','简化 TOML 转 .env',
    desc('格式：粘贴简化 TOML，键名最后一段前的路径以下划线连接并转大写（如 db.pool.max → DB_POOL_MAX），映射重名报中文错误；字符串、布尔、数字与一维数组统一转为字符串并按 .env 规则转义。'),
    'port = 5432\n[db]\nhost = "127.0.0.1"\n[db.pool]\nmax = 10',{
      '处理':s=>emitEnv(parseToml(s).items)
    })
  add('configs-toml-to-props','dev','简化 TOML 转 Java properties',
    desc('格式：粘贴简化 TOML，表路径与键名以点号拼接，输出 ASCII 兼容 .properties（非 ASCII 字符转 \\uXXXX）；字符串、布尔、数字与一维数组统一转为字符串，不保留类型。'),
    'title = "工时"\n[db]\nhost = "127.0.0.1"\nport = 5432',{
      '处理':s=>emitProps(parseToml(s).items)
    })

  /* ================= 26—29：合并 ================= */
  add('configs-merge-ini','dev','INI 配置合并',
    desc('格式：两份 INI 配置以单独一行“===”分隔，第一份为基准、第二份优先；键按“节名.键名”匹配，输出合并后的 INI 及覆盖统计；同名节与重复键按各自文件规则校验。'),
    '[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时\n===\n[db]\nport=5433\n[app]\ntheme=dark',{
      '处理':s=>mergePair(s,'ini')
    })
  add('configs-merge-env','dev','.env 配置合并',
    desc('格式：两份 .env 配置以单独一行“===”分隔，第二份同名的变量覆盖第一份；保留原变量名与顺序（覆盖项取第二份位置），输出合并结果与覆盖统计；支持 export 与引号值。'),
    'DB_HOST=127.0.0.1\nDB_PORT=5432\nAPP=工时\n===\nDB_PORT=5433\nAPP="工时 系统"\nNEW=1',{
      '处理':s=>mergePair(s,'env')
    })
  add('configs-merge-props','dev','Java properties 配置合并',
    desc('格式：两份 .properties 配置以单独一行“===”分隔，第二份同名键覆盖第一份；输出合并结果与覆盖统计（键值按 ASCII \\uXXXX 转义）；支持续行与转义，重复键按各自文件校验。'),
    'db.host=127.0.0.1\ndb.port=5432\n===\ndb.port=5433\napp.name=\\u5de5\\u65f6',{
      '处理':s=>mergePair(s,'props')
    })
  add('configs-merge-toml','dev','简化 TOML 配置合并',
    desc('格式：两份简化 TOML 以单独一行“===”分隔，第二份同名键（含表路径）覆盖第一份；保留字符串、布尔、数字与一维数组字面量，输出合并结果与覆盖统计；不支持内联表与数组表。'),
    '[db]\nhost = "127.0.0.1"\nport = 5432\n===\n[db]\nport = 5433\n[app]\nname = "工时"',{
      '处理':s=>mergePair(s,'toml')
    })

  /* ================= 30—32：比对 ================= */
  add('configs-diff-ini','dev','INI 配置比对',
    desc('格式：两份 INI 以单独一行“===”分隔，按“节名.键名”比对新增、删除、变更与相同项，输出中文清单；每类最多列出 200 项，超长值截断至 80 字符；不支持行内注释与重复键。'),
    '[db]\nhost=127.0.0.1\nport=5432\n===\n[db]\nport=5433\nuser=admin',{
      '处理':s=>{const [a,b]=readTwo(s,'ini');return diffPair(a,b)}
    })
  add('configs-diff-env','dev','.env 配置比对',
    desc('格式：两份 .env 以单独一行“===”分隔，按变量名比对新增、删除、变更与相同项（先还原引号与转义再比较），输出中文清单；每类最多列出 200 项，超长值截断至 80 字符。'),
    'DB_HOST=127.0.0.1\nDB_PORT=5432\n===\nDB_PORT=5433\nAPP=工时',{
      '处理':s=>{const [a,b]=readTwo(s,'env');return diffPair(a,b)}
    })
  add('configs-diff-cross','dev','跨格式配置比对',
    desc('格式：首行写“格式A/格式B”（可选 ini、env、props、toml），之后两份配置以单独一行“===”分隔；键名统一映射为大写下划线形式（非字母数字字符替换为下划线，如 db.host 与 DB_HOST 视为同一项），映射后重名报中文错误；按字符串值比对，每类最多列出 200 项，超长值截断至 80 字符。'),
    'ini/env\n[db]\nhost=127.0.0.1\nport=5432\n===\nDB_HOST=127.0.0.1\nDB_PORT=5433',{
      '处理':s=>{
        const t=norm(s),i=t.indexOf('\n')
        if(i<0)fail('请先在首行写明格式，如“ini/env”，再换行粘贴两份配置')
        const parts=t.slice(0,i).trim().split('/')
        if(parts.length!==2||!PARSERS[parts[0]]||!PARSERS[parts[1]])fail('首行格式须为 ini、env、props、toml 中的两种，以“/”连接')
        const [docA,docB]=splitPair(t.slice(i+1))
        return diffPair(canonItems(parts[0],docA),canonItems(parts[1],docB))
      }
    })

  /* ================= 33—35：脱敏 ================= */
  add('configs-redact','dev','配置文件敏感值脱敏',
    desc('格式：粘贴 INI、.env、Java properties 或简化 TOML 文本，自动识别口令/密码、密钥/令牌、会话/授权类键名（含中文键名），仅将值替换为 ****** 并保留引号与行内注释；不识别的键原样保留，无敏感项时原样返回。'),
    '[db]\nhost=127.0.0.1\npassword=Abc123!\napi_key="sk_live_98765" # 生产',{
      '处理':s=>{
        const ls=checkRedactInput(s)
        return ls.map((raw,i)=>redactLine(raw,i+1,k=>!!sensitiveKind(k)).text).join('\n')
      }
    })
  add('configs-redact-scan','dev','配置文件敏感键扫描',
    desc('格式：粘贴 INI、.env、Java properties 或简化 TOML 文本，列出敏感键所在行号、键名与类别（口令密码 / 密钥令牌 / 会话授权），不输出任何原始值；仅做文本匹配，不校验配置语法。'),
    'DB_HOST=127.0.0.1\nDB_PASSWORD=Abc123!\nAPI_KEY="sk_live_98765"\nSESSION_ID=x1y2z3',{
      '处理':s=>{
        const ls=checkRedactInput(s),hits=[]
        let assign=0
        ls.forEach((raw,i)=>{
          const r=redactLine(raw,i+1,()=>true)
          if(r.hit)assign++
          if(r.hit){
            const kind=sensitiveKind(r.hit)
            if(kind)hits.push('第 '+(i+1)+' 行：'+r.hit+'（'+kind+'）')
          }
        })
        return hits.length?hits.join('\n'):'未发现敏感键（共检查 '+ls.length+' 行，'+assign+' 个赋值项）'
      }
    })
  add('configs-redact-keys','dev','按关键字脱敏配置值',
    desc('格式：首行填写逗号分隔的自定义关键字（不区分大小写、不为空），换行后粘贴 INI、.env、Java properties 或简化 TOML 文本；键名包含任一关键字时将其值替换为 ******，保留引号、行内注释与其余内容。'),
    'host,port\n[db]\nhost=127.0.0.1\nport=5432\nuser=admin',{
      '处理':s=>{
        const t=norm(s),i=t.indexOf('\n')
        if(i<0)fail('请先在首行填写关键字，再换行粘贴配置文本')
        const keys=t.slice(0,i).split(/[,，]/).map(x=>x.trim()).filter(Boolean)
        if(!keys.length)fail('首行关键字不能为空：请用逗号分隔一个或多个关键字')
        const ls=checkRedactInput(t.slice(i+1))
        return ls.map((raw,n)=>redactLine(raw,n+1,k=>keys.some(w=>k.toLowerCase().includes(w.toLowerCase()))).text).join('\n')
      }
    })

  /* ---------- Node 自测：示例、边界与去重校验 ---------- */
  if(typeof module!=='undefined'&&typeof require==='function'&&require.main===module){
    const fs=require('fs'),vm=require('vm')
    const all=Object.values(local),byId=Object.fromEntries(all.map(t=>[t.id,t]))
    const ok=(c,m)=>{if(!c)throw Error('自测失败：'+m)}
    const run=(id,s)=>byId[id].actions['处理'](s)
    const err=(fn,frag)=>{
      let msg=''
      try{fn()}catch(e){msg=String(e.message)}
      ok(msg.includes(frag),'期望中文错误“'+frag+'”，实际：'+msg)
    }
    ok(all.length===35,'应有 35 项工具，实际 '+all.length)
    ok(new Set(all.map(t=>t.id)).size===35,'工具 id 存在重复')
    ok(new Set(all.map(t=>t.name)).size===35,'工具名称存在重复')
    for(const t of all){
      ok(t.cat==='dev','分类应为 dev：'+t.id)
      ok(t.desc.includes('不读取磁盘')&&t.desc.includes('20 万字符'),'说明缺少格式限制：'+t.id)
      ok(typeof t.sample==='string'&&t.sample.trim(),'示例不能为空：'+t.id)
      ok(Object.keys(t.actions).length===1&&Object.hasOwn(t.actions,'处理'),'动作应为单个“处理”：'+t.id)
      const r=run(t.id,t.sample)
      ok(typeof r==='string'&&r.trim()&&!/NaN|Infinity|undefined/.test(r),'示例输出异常：'+t.id)
    }
    if(fs.existsSync('index.html')){
      global.tools=[]
      for(const [,src] of fs.readFileSync('index.html','utf8').matchAll(/src="([^"]+\.js)"/g)){
        if(!src.endsWith('/app.js')&&!src.endsWith('/configs.js'))vm.runInThisContext(fs.readFileSync(src,'utf8'),{filename:src})
      }
      const existing=new Set(global.tools.map(t=>t.id+'|'+t.name))
      for(const t of all)ok(!existing.has(t.id+'|'+t.name),'与现有工具重复：'+t.id)
    }

    /* 解析与校验边界 */
    err(()=>run('configs-ini-check',''),'请输入配置文本')
    err(()=>run('configs-ini-check','[db\na=1'),'缺少右方括号')
    err(()=>run('configs-ini-check','a=1\na=2'),'重复')
    err(()=>run('configs-ini-check','a=1\nbadline'),'缺少等号或冒号')
    err(()=>run('configs-ini-check','a="x\\q"'),'不支持的转义符')
    err(()=>run('configs-ini-check','x'.repeat(200001)),'20 万字符')
    err(()=>run('configs-ini-check',Array(5002).fill('a=1').join('\n')),'5000 行')
    err(()=>run('configs-ini-check',Array(3001).fill(0).map((_,i)=>'k'+i+'=1').join('\n')),'3000 个')
    ok(run('configs-ini-check','; 注释\n[a]\nk: "x\\ny"\n[b]\nm=1').includes('检查通过'),'INI 合法文本')
    ok(run('configs-ini-parse','[a]\nk="x\\ny"\n[b]\nm=1')==='a.k=x\ny\nb.m=1','INI 引号转义还原')

    err(()=>run('configs-env-check','BAD-KEY=1'),'变量名')
    err(()=>run('configs-env-check','A=1\nA=2'),'重复')
    err(()=>run('configs-env-check','A="unterminated'),'双引号未闭合')
    err(()=>run('configs-env-check','A="\\q"'),'不支持的转义符')
    err(()=>run('configs-env-check','A="x" trailing'),'多余内容')
    ok(run('configs-env-parse','export A="a\\nb" # 注释\nB=\'x\\ny\'\nC=1 # 尾注')==='A=a\nb\nB=x\\ny\nC=1','.env 引号规则')
    ok(run('configs-env-expand','A=1\nB=${A}2\nC=$B/3\nD=${B}9').includes('C=12/3')&&run('configs-env-expand','A=1\nB=${A}2\nC=$B/3\nD=${B}9').includes('D=129'),'变量展开')
    err(()=>run('configs-env-expand','A=$B\nB=$A'),'循环变量引用')
    err(()=>run('configs-env-expand','A=${MISSING}'),'未定义的变量')
    ok(run('configs-env-template','A=secret\nB=123').includes('A=\nB='),'空白模板不泄值')
    ok(!run('configs-env-template','A=secret').includes('secret'),'模板隐藏原值')

    err(()=>run('configs-props-check','a=1\na=2'),'重复')
    err(()=>run('configs-props-check','a=\\q'),'不支持的转义符')
    err(()=>run('configs-props-check','a=\\u12'),'4 位十六进制数字')
    err(()=>run('configs-props-check','no-separator'),'缺少分隔符')
    ok(run('configs-props-parse','a=\\u4e2d\\u6587\\nnext\nb : val\nc=\\\n  cont\nd \\\n  val')==='a=中文\\nnext\nb=val\nc=cont\nd=val','properties 转义与续行')
    ok(run('configs-props-to-ini','db.pool.size=10\napp=工时')==='app=工时\n[db.pool]\nsize=10','properties 转 INI')

    err(()=>run('configs-toml-check','a = [1, [2]]'),'不受支持')
    err(()=>run('configs-toml-check','[db]\nx=1\n[db]\ny=2'),'重复定义')
    err(()=>run('configs-toml-check','a = 01'),'不受支持')
    err(()=>run('configs-toml-check','a = 99999999999999999999'),'超出安全范围')
    err(()=>run('configs-toml-check','a = "x\\q"'),'不支持的转义符')
    err(()=>run('configs-toml-check','[a..b]\ny = 1'),'表名')
    ok(run('configs-toml-check','a = 1 # 注释\nt = true\narr = ["x", 2]\n[db]\nh = \'127.0.0.1\'').includes('检查通过'),'TOML 合法文本')
    ok(run('configs-toml-parse','[db]\nhost = "127.0.0.1"\ntags = ["a", "b"]')==='db.host=127.0.0.1\ndb.tags=["a","b"]','TOML 扁平化')

    /* 互转与往返 */
    const baseIni='[db]\nhost=127.0.0.1\nport=5432\n[app]\nname=工时'
    ok(run('configs-ini-to-env',baseIni)==='DB_HOST=127.0.0.1\nDB_PORT=5432\nAPP_NAME=工时','INI 转 .env')
    ok(run('configs-ini-to-toml',baseIni).includes('[db]\nhost = "127.0.0.1"'),'INI 转 TOML')
    err(()=>run('configs-ini-to-env','[a]\nx_y=1\n[a]\nx.y=2'),'重名，请调整键名')
    ok(run('configs-env-to-ini','DB_HOST=127.0.0.1').includes('[env]'),'env 转 INI')
    ok(run('configs-toml-to-env','[db.pool]\nmax = 10')==='DB_POOL_MAX=10','TOML 转 .env')
    ok(run('configs-toml-to-props','title = "工时"').includes('\\u5de5\\u65f6'),'TOML 转 properties 非 ASCII 转义')
    ok(run('configs-ini-normalize',baseIni)===run('configs-ini-normalize',run('configs-ini-to-props',baseIni).replace(/\\u5de5\\u65f6/g,'工时')),'INI 规范化幂等')

    /* 合并、比对、脱敏 */
    ok(run('configs-merge-ini','[db]\na=1\nb=2\n===\n[db]\nb=3\nc=4').includes('覆盖前一份 1 项'),'合并覆盖统计')
    ok(run('configs-merge-ini','[db]\na=1\n===\n[db]\nb=3').includes('共 2 项'),'合并保留项')
    ok(run('configs-merge-toml','[db]\nport = 5432\n===\n[db]\nport = 5433\non = true').includes('on = true'),'TOML 合并保留布尔字面量')
    err(()=>run('configs-merge-ini','a=1'),'分隔两份配置')
    err(()=>run('configs-merge-ini','a=1\n===\nb=2\n===\nc=3'),'只出现一次')
    err(()=>run('configs-merge-env','=== \nA=1'),'第一份配置不能为空')
    err(()=>run('configs-merge-env','A=1\n===\n'),'第二份配置不能为空')
    const d=run('configs-diff-ini','[db]\na=1\nb=2\n===\n[db]\nb=3\nc=4')
    ok(d.includes('新增：1 项')&&d.includes('删除：1 项')&&d.includes('变更：1 项')&&d.includes('相同：0 项'),'INI 比对统计')
    ok(run('configs-diff-env','A=1\nB=2\n===\nA=1\nB=3').includes('相同：1 项'),'env 比对')
    ok(run('configs-diff-cross','ini/env\n[db]\nhost=127.0.0.1\n===\nDB_HOST=127.0.0.1').includes('相同：1 项'),'跨格式比对')
    err(()=>run('configs-diff-cross','json/ini\na=1\n===\nb=2'),'首行格式')
    err(()=>run('configs-diff-cross','ini/env\na=1'),'分隔两份配置')
    const red=run('configs-redact','[db]\npassword=Abc123!\napi_key="sk_123" # 生产\nhost=127.0.0.1')
    ok(red.includes('password=******')&&red.includes('api_key="******" # 生产')&&red.includes('host=127.0.0.1'),'敏感值脱敏')
    ok(!red.includes('Abc123')&&!red.includes('sk_123'),'脱敏不泄露原值')
    ok(run('configs-redact','DB_HOST=127.0.0.1')==='DB_HOST=127.0.0.1','无敏感项原样返回')
    ok(run('configs-redact-scan','DB_PASSWORD=Abc123!').includes('口令密码')&&!run('configs-redact-scan','DB_PASSWORD=Abc123!').includes('Abc123'),'扫描不输出原值')
    ok(run('configs-redact-scan','DB_HOST=127.0.0.1').includes('未发现敏感键'),'扫描无命中')
    ok(run('configs-redact-keys','HOST\nhost=127.0.0.1\nport=5432')==='host=******\nport=5432','自定义关键字脱敏')
    err(()=>run('configs-redact-keys','\nA=1'),'首行关键字不能为空')
    err(()=>run('configs-redact','no_assignment'),'未找到')
    console.log('configs.js 自测通过：35 项工具，示例、互转、合并比对脱敏与边界用例全部通过')
  }
})()
