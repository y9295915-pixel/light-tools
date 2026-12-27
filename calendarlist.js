;(()=>{
  const DAY=86400000,MAX_LINES=20000,MAX_EVENTS=500
  const pad=(n,w=2)=>String(n).padStart(w,'0')
  const fail=m=>{throw Error(m)}
  const encoder=new TextEncoder()
  const bytes=s=>encoder.encode(s).length
  const isoDate=ms=>{const d=new Date(ms);return pad(d.getUTCFullYear(),4)+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate())}
  const icsDate=ms=>isoDate(ms).replace(/-/g,'')
  const icsDateTime=ms=>{const d=new Date(ms);return icsDate(ms)+'T'+pad(d.getUTCHours())+pad(d.getUTCMinutes())+pad(d.getUTCSeconds())+'Z'}
  const wallIcs=ms=>{const d=new Date(ms);return icsDate(ms)+'T'+pad(d.getUTCHours())+pad(d.getUTCMinutes())+pad(d.getUTCSeconds())}
  const clock=ms=>{const d=new Date(ms);return pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())}
  const mins=ms=>Math.round(ms/60000)
  function humanMinutes(m){
    const neg=m<0,a=Math.abs(m),d=Math.floor(a/1440),h=Math.floor(a%1440/60),mi=a%60,parts=[]
    if(d)parts.push(d+' 天');if(h)parts.push(h+' 小时');if(mi)parts.push(mi+' 分钟')
    return (neg?'-':'')+(parts.join(' ')||'0 分钟')
  }
  function dateOnly(s,label='日期'){
    const m=s.trim().match(/^(\d{4})-(\d\d)-(\d\d)$/)
    if(!m)fail('请输入有效'+label+'，格式为 YYYY-MM-DD')
    const y=+m[1],mo=+m[2],d=+m[3],ms=Date.UTC(y,mo-1,d),ck=new Date(ms)
    if(ck.getUTCFullYear()!==y||ck.getUTCMonth()!==mo-1||ck.getUTCDate()!==d||y<1900||y>2100)
      fail('请输入 1900 至 2100 年间的有效'+label)
    return ms
  }
  function hm(s,label='时刻'){
    const m=s.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
    if(!m)fail('请输入有效'+label+'，采用 24 小时制 HH:MM')
    return +m[1]*60+ +m[2]
  }
  const tzCache=new Map()
  function tzFormatter(tz){
    if(!tzCache.has(tz)){
      try{tzCache.set(tz,new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}))}
      catch{fail('无法识别 TZID 时区：'+tz)}
    }
    return tzCache.get(tz)
  }
  function tzOffset(tz,utcMs){
    const p={}
    for(const part of tzFormatter(tz).formatToParts(new Date(utcMs)))p[part.type]=part.value
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour%24,+p.minute,+p.second)-utcMs
  }
  function localMs(tz,y,mo,d,h,mi,s){
    const naive=Date.UTC(y,mo-1,d,h,mi,s)
    let off=tzOffset(tz,naive),utc=naive-off
    off=tzOffset(tz,utc)
    return naive-off
  }
  function unfold(s){
    if(typeof s!=='string'||!s.trim())fail('请输入 ICS 日历文本')
    const raw=s.replace(/\r\n/g,'\n').replace(/\r/g,'\n'),lines=[]
    for(const line of raw.split('\n')){
      if(lines.length>=MAX_LINES)fail('文本行数超过 '+MAX_LINES+' 行上限')
      if(/^[ \t]/.test(line)){
        if(!lines.length)fail('折行续行前缺少属性行')
        lines[lines.length-1]+=line.slice(1)
      }else if(line.length)lines.push(line)
    }
    if(!lines.length)fail('请输入 ICS 日历文本')
    return lines
  }
  function prop(line){
    const i=line.indexOf(':')
    if(i<0)fail('属性行缺少冒号分隔符：'+line.slice(0,50))
    const left=line.slice(0,i),name=left.split(';')[0].toUpperCase(),params={}
    if(!/^[A-Z0-9-]+$/.test(name))fail('属性名格式无效：'+name)
    let k=left.indexOf(';')
    while(k>=0){
      const end=left.indexOf(';',k+1),seg=end<0?left.slice(k+1):left.slice(k+1,end),j=seg.indexOf('=')
      if(j<0)fail('属性参数格式无效：'+seg)
      params[seg.slice(0,j).toUpperCase()]=seg.slice(j+1).replace(/^"|"$/g,'')
      k=end
    }
    return {name,params,left,value:line.slice(i+1)}
  }
  function unescape(s){
    if(typeof s!=='string'||!s.length)fail('请输入需要反转义的 ICS 文本')
    if(/\\$/.test(s))fail('末尾存在未完成的转义符')
    return s.replace(/\\(.)/gs,(_,c)=>{
      if(c==='n'||c==='N')return '\n'
      if(c==='\\'||c===','||c===';')return c
      return fail('无法识别的转义序列：\\'+c)
    })
  }
  function escapeText(s){
    if(typeof s!=='string')fail('请输入需要转义的文本')
    if(!s.length)fail('请输入需要转义的文本')
    if(s.length>2000)fail('单次最多转义 2000 个字符')
    return s.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,')
  }
  function foldLine(line){
    let out='',size=0
    for(const ch of line){
      const b=bytes(ch)
      if(size+b>75){out+='\r\n ';size=1}
      out+=ch;size+=b
    }
    return out
  }
  function parseTime(raw,params={}){
    const v=raw.trim()
    if(/^\d{8}$/.test(v)){
      if(params.TZID)fail('DATE 类型时间不能带 TZID 参数')
      const y=+v.slice(0,4),mo=+v.slice(4,6),d=+v.slice(6,8),ms=Date.UTC(y,mo-1,d),ck=new Date(ms)
      if(ck.getUTCFullYear()!==y||ck.getUTCMonth()!==mo-1||ck.getUTCDate()!==d)fail('日期数值无效：'+v)
      return {ms,allDay:true,tzid:'',utc:false,raw:v}
    }
    const m=v.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/)
    if(!m)fail('时间格式无效，应为 YYYYMMDD 或 YYYYMMDDTHHMMSS[Z]：'+v)
    const y=+m[1],mo=+m[2],d=+m[3],h=+m[4],mi=+m[5],s=+m[6],z=!!m[7],naive=Date.UTC(y,mo-1,d,h,mi,s),ck=new Date(naive)
    if(ck.getUTCFullYear()!==y||ck.getUTCMonth()!==mo-1||ck.getUTCDate()!==d||ck.getUTCHours()!==h||ck.getUTCMinutes()!==mi||ck.getUTCSeconds()!==s)
      fail('时间数值无效：'+v)
    if(z&&params.TZID)fail('UTC 时间不能同时带 TZID 参数')
    const tzid=z?'':(params.TZID||'')
    return {ms:z?naive:(tzid?localMs(tzid,y,mo,d,h,mi,s):naive),allDay:false,tzid,utc:z,raw:v}
  }
  function durationOf(s){
    const m=s.trim().match(/^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/)
    if(!m||(!m[2]&&!m[3]&&!m[4]&&!m[5]&&!m[6]))fail('DURATION 格式无效，应为 P1DT2H30M 之类：'+s)
    const ms=m[2]?+m[2]*7*DAY:(+m[3]||0)*DAY+(+m[4]||0)*3600000+(+m[5]||0)*60000+(+m[6]||0)*1000
    return m[1]==='-'?-ms:ms
  }
  function parseComponents(lines){
    const roots=[],stack=[]
    for(const line of lines){
      const p=prop(line)
      if(p.name==='BEGIN'){
        const c={name:p.value.trim().toUpperCase(),raw:[line],props:[],children:[]}
        if(stack.length)stack[stack.length-1].children.push(c);else roots.push(c)
        stack.push(c)
      }else if(p.name==='END'){
        if(!stack.length)fail('多余的 END:'+p.value+'，缺少对应的 BEGIN')
        const c=stack.pop()
        c.raw.push(line)
        if(c.name!==p.value.trim().toUpperCase())fail('组件 BEGIN:'+c.name+' 与 END:'+p.value+' 不匹配')
      }else{
        if(!stack.length)fail('组件外出现属性行：'+line.slice(0,50))
        stack[stack.length-1].raw.push(line)
        stack[stack.length-1].props.push(p)
      }
    }
    if(stack.length)fail('组件 BEGIN:'+stack[stack.length-1].name+' 未闭合')
    return roots
  }
  function eventOf(comp){
    const p=n=>comp.props.find(x=>x.name===n),val=n=>{const x=p(n);return x?unescape(x.value):''}
    const uid=val('UID')||'未知 UID'
    const startP=p('DTSTART')
    if(!startP)fail('事件缺少必填字段 DTSTART（'+uid+'）')
    const start=parseTime(startP.value,startP.params)
    const endP=p('DTEND'),durP=p('DURATION')
    if(endP&&durP)fail('事件不能同时包含 DTEND 与 DURATION（'+uid+'）')
    let end
    if(endP)end=parseTime(endP.value,endP.params)
    else if(durP)end={ms:start.ms+durationOf(durP.value),allDay:start.allDay,tzid:start.tzid,utc:start.utc,raw:''}
    else end={ms:start.ms+(start.allDay?DAY:0),allDay:start.allDay,tzid:start.tzid,utc:start.utc,raw:''}
    if(end.ms<start.ms)fail('事件时间无效：结束时间早于开始时间（'+uid+'）')
    const alarms=[]
    for(const ch of comp.children)if(ch.name==='VALARM')alarms.push({
      trigger:ch.props.find(x=>x.name==='TRIGGER')?.value||'',
      action:ch.props.find(x=>x.name==='ACTION')?.value||'',
      description:unescape(ch.props.find(x=>x.name==='DESCRIPTION')?.value||'')
    })
    return {comp,p,val,uid,summary:val('SUMMARY'),location:val('LOCATION'),description:val('DESCRIPTION'),
      rrule:val('RRULE'),categories:val('CATEGORIES'),attendees:comp.props.filter(x=>x.name==='ATTENDEE'),
      alarms,start,end}
  }
  function getEvents(s){
    const lines=unfold(s),roots=parseComponents(lines),found=[]
    const walk=c=>{if(c.name==='VEVENT')found.push(c);for(const ch of c.children)walk(ch)}
    for(const r of roots)walk(r)
    if(!found.length)fail('未找到 VEVENT 事件组件，请输入包含 BEGIN:VEVENT 的 ICS 文本')
    if(found.length>MAX_EVENTS)fail('事件数量超过 '+MAX_EVENTS+' 条上限，请拆分后处理')
    return {lines,roots,comps:found,events:found.map(eventOf)}
  }
  function rebuild(parsed,blocks,extra=''){
    const lines=parsed.lines
    let first=-1,last=-1
    for(let i=0;i<lines.length;i++){
      const p=prop(lines[i]),n=p.value.trim().toUpperCase()
      if(p.name==='BEGIN'&&n==='VEVENT'&&first<0)first=i
      if(p.name==='END'&&n==='VEVENT')last=i
    }
    const prefix=lines.slice(0,first).filter(l=>!/^END:VCALENDAR$/i.test(l.trim()))
    const hasCalendar=prefix.some(l=>/^BEGIN:VCALENDAR$/i.test(l.trim()))
    const head=hasCalendar?prefix:['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CalendarList//ICS//ZH']
    return head.concat(extra?[extra]:[],...blocks,'END:VCALENDAR').join('\r\n')
  }
  function splitParam(s,format){
    if(typeof s!=='string'||!s.trim())fail('请输入首行参数与 ICS 文本：'+format)
    const i=s.search(/\r?\n/)
    if(i<0)fail('请用换行分隔首行参数与 ICS 文本：'+format)
    const head=s.slice(0,i).trim(),body=s.slice(i).replace(/^\r?\n/,'')
    if(!head)fail('缺少首行参数：'+format)
    if(!body.trim())fail('参数后缺少 ICS 文本')
    return [head,body]
  }
  function sortEvents(evs){return [...evs].sort((a,b)=>a.start.ms-b.start.ms||a.end.ms-b.end.ms||a.summary.localeCompare(b.summary,'zh'))}
  function rawWall(v){const m=v.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/);return m?m[1]+'-'+m[2]+'-'+m[3]+' '+m[4]+':'+m[5]:''}
  function wallStart(e){return e.start.allDay?e.start.raw.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3（全天）'):rawWall(e.start.raw)}
  function wallEnd(e){
    const d=e.end.raw||e.start.raw
    if(e.end.allDay)return d.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3（全天）')
    if(e.end.raw)return rawWall(d)
    const wall=Date.UTC(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8),+d.slice(9,11),+d.slice(11,13))+(e.end.ms-e.start.ms),t=new Date(wall)
    return pad(t.getUTCFullYear(),4)+'-'+pad(t.getUTCMonth()+1)+'-'+pad(t.getUTCDate())+' '+pad(t.getUTCHours())+':'+pad(t.getUTCMinutes())
  }
  function writeShifted(t,deltaMs,days,minutes){
    const shiftMs=days*DAY+deltaMs
    if(t.allDay){
      if(shiftMs%DAY)fail('含全天事件，分钟偏移量必须为 1440 的整数倍')
      return icsDate(Date.UTC(+t.raw.slice(0,4),+t.raw.slice(4,6)-1,+t.raw.slice(6,8))+shiftMs)
    }
    const y=+t.raw.slice(0,4),mo=+t.raw.slice(4,6),d=+t.raw.slice(6,8),h=+t.raw.slice(9,11),mi=+t.raw.slice(11,13),s=+t.raw.slice(13,15)
    const wall=Date.UTC(y,mo-1,d,h,mi,s)+shiftMs
    return t.utc?icsDateTime(wall):wallIcs(wall)
  }
  function parseRrule(str){
    const out={}
    for(const seg of str.split(';')){
      const i=seg.indexOf('=')
      if(i<1)fail('RRULE 规则格式无效：'+str)
      out[seg.slice(0,i).toUpperCase()]=seg.slice(i+1).toUpperCase()
    }
    if(!out.FREQ)fail('RRULE 缺少 FREQ 字段')
    if(!/^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(out.FREQ))fail('暂不支持的 RRULE 频率：'+out.FREQ)
    if(out.INTERVAL!==undefined&&!/^[1-9]\d{0,3}$/.test(out.INTERVAL))fail('RRULE 的 INTERVAL 须为正整数')
    if(out.COUNT!==undefined&&!/^[1-9]\d{0,4}$/.test(out.COUNT))fail('RRULE 的 COUNT 须为正整数')
    if(out.UNTIL&&!/^\d{8}(T\d{6}Z?)?$/.test(out.UNTIL))fail('RRULE 的 UNTIL 格式无效')
    return out
  }
  const DOW={SU:0,MO:1,TU:2,WE:3,TH:4,FR:5,SA:6}
  function expandRrule(ev,limit){
    const r=parseRrule(ev.rrule),interval=+(r.INTERVAL||1),count=r.COUNT?+r.COUNT:Infinity
    const until=r.UNTIL?parseTime(r.UNTIL).ms:Infinity
    const st=ev.start,sy=+st.raw.slice(0,4),smo=+st.raw.slice(4,6),sd2=+st.raw.slice(6,8)
    const sd=new Date(Date.UTC(sy,smo-1,sd2))
    for(const key of Object.keys(r))if(!['FREQ','COUNT','UNTIL','INTERVAL','BYMONTH','BYDAY','BYMONTHDAY'].includes(key))fail('暂不支持展开 RRULE 字段 '+key)
    const sh=+st.raw.slice(9,11),smin=+st.raw.slice(11,13),ss=+st.raw.slice(13,15)
    const wallOf=(y,mo,d)=>st.utc?Date.UTC(y,mo-1,d,sh,smin,ss):(st.tzid?localMs(st.tzid,y,mo,d,sh,smin,ss):Date.UTC(y,mo-1,d,sh,smin,ss))
    const byday=(r.BYDAY||'').split(',').filter(Boolean)
    const bymonth=(r.BYMONTH||'').split(',').filter(Boolean).map(Number)
    const bymonthday=(r.BYMONTHDAY||'').split(',').filter(Boolean).map(Number)
    for(const d of byday)if(!/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.test(d))fail('RRULE 的 BYDAY 格式无效：'+d)
    for(const m of bymonth)if(!Number.isInteger(m)||m<1||m>12)fail('BYMONTH 应为 1 至 12 的整数')
    for(const d of bymonthday)if(!Number.isInteger(d)||!d||Math.abs(d)>31)fail('BYMONTHDAY 无效')
    const weekdays=byday.map(b=>{
      const n=Number(b.slice(0,-2))
      if(b.length>2&&(!n||Math.abs(n)>53||!['MONTHLY','YEARLY'].includes(r.FREQ)))fail('BYDAY 序号无效')
      return {n,day:DOW[b.slice(-2)]}
    })
    const out=[],max=Math.min(limit,count)
    function push(y,mo,d){
      if(out.length>=max||y>2100||bymonth.length&&!bymonth.includes(mo))return
      const last=new Date(Date.UTC(y,mo,0)).getUTCDate()
      if(d>last||bymonthday.length&&!bymonthday.includes(d)&&!bymonthday.includes(d-last-1))return
      const date=new Date(Date.UTC(y,mo-1,d))
      if(date<sd)return
      if(weekdays.length){
        const yearly=r.FREQ==='YEARLY'&&!bymonth.length
        const before=yearly?(date-Date.UTC(y,0,1))/DAY:d-1
        const after=yearly?(Date.UTC(y,11,31)-date)/DAY:last-d
        if(!weekdays.some(({n,day})=>day===date.getUTCDay()&&(!n||n===1+Math.floor(before/7)||n===-1-Math.floor(after/7))))return
      }
      const ms=wallOf(y,mo,d)
      if(st.tzid&&ms+tzOffset(st.tzid,ms)!==Date.UTC(y,mo-1,d,sh,smin,ss))return
      if(ms>=st.ms&&ms<=until)out.push(ms)
    }
    const startDow=sd.getUTCDay()
    const end=Math.min(Date.UTC(2100,11,31),until+DAY)
    if(r.FREQ==='DAILY'||r.FREQ==='WEEKLY'){
      const weekly=r.FREQ==='WEEKLY'
      const first=sd.getTime()-(weekly?(startDow+6)%7:0)*DAY
      const span=weekly?7:1
      for(let t=first;t<=end&&out.length<max;t+=interval*span*DAY){
        for(let i=0;i<span;i++){
          const day=new Date(t+i*DAY)
          if(!weekly||byday.length||day.getUTCDay()===startDow)push(day.getUTCFullYear(),day.getUTCMonth()+1,day.getUTCDate())
        }
      }
    }else{
      const yearly=r.FREQ==='YEARLY',filter=byday.length||bymonthday.length
      for(let t=sy*12+(yearly?0:smo-1);t<2101*12&&out.length<max;t+=interval*(yearly?12:1)){
        const y=Math.floor(t/12)
        if(Date.UTC(y,t%12,1)>end)break
        for(let mo=yearly?1:t%12+1;mo<=(yearly?12:t%12+1);mo++){
          if(!filter){if(!yearly||bymonth.length||mo===smo)push(y,mo,sd2)}
          else for(let d=1;d<=31;d++)push(y,mo,d)
        }
      }
    }
    return out
  }
  function csvCell(v){return '"'+String(v).replace(/"/g,'""')+'"'}
  const S=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//示例//日程//ZH','CALSCALE:GREGORIAN','X-WR-CALNAME:示例日程',
    'BEGIN:VEVENT','UID:a1@example.com','DTSTAMP:20260301T000000Z',
    'DTSTART;TZID=Asia/Shanghai:20260302T090000','DTEND;TZID=Asia/Shanghai:20260302T103000',
    'SUMMARY:项目例会','LOCATION:三楼会议室','DESCRIPTION:讨论进度与风险',
    'ATTENDEE;CN=张三:mailto:zhang@example.com','ATTENDEE;CN=李四:mailto:li@example.com',
    'BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY','DESCRIPTION:例会提醒','END:VALARM','END:VEVENT',
    'BEGIN:VEVENT','UID:a2@example.com','DTSTAMP:20260301T000000Z',
    'DTSTART;VALUE=DATE:20260303','DTEND;VALUE=DATE:20260304',
    'SUMMARY:产品发布日','CATEGORIES:发布,重要','END:VEVENT','END:VCALENDAR'
  ].join('\r\n')
  const R=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//示例//日程//ZH',
    'BEGIN:VEVENT','UID:r1@example.com','DTSTAMP:20260301T000000Z',
    'DTSTART;TZID=Asia/Shanghai:20260302T090000','DTEND;TZID=Asia/Shanghai:20260302T093000',
    'RRULE:FREQ=DAILY;COUNT=3','SUMMARY:每日站会','END:VEVENT','END:VCALENDAR'
  ].join('\r\n')
  const D=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//示例//日程//ZH',
    'BEGIN:VEVENT','UID:d1@example.com','DTSTAMP:20260301T000000Z',
    'DTSTART:20260302T090000Z','DURATION:PT1H30M','SUMMARY:时长示例','END:VEVENT','END:VCALENDAR'
  ].join('\r\n')
  const withParam=(head,body=S)=>head+'\r\n'+body

  add('calendarlist-validate','calendar','ICS 日历校验',
    '输入 ICS 文本，校验 BEGIN/END 配对、属性语法、必填字段（UID、DTSTAMP、DTSTART、SUMMARY）、时间格式、TZID、DURATION 与 RRULE；上限 500 个事件',
    S,{'处理':s=>{
      const lines=unfold(s),errs=[]
      let roots
      try{roots=parseComponents(lines)}catch(e){return '校验失败：'+e.message}
      const comps=[]
      const walk=c=>{if(c.name==='VEVENT')comps.push(c);for(const ch of c.children)walk(ch)}
      for(const r of roots)walk(r)
      if(!comps.length)errs.push('未找到任何 BEGIN:VEVENT 事件组件')
      if(comps.length>MAX_EVENTS)errs.push('事件数量超过 '+MAX_EVENTS+' 条上限')
      let props=0
      for(let i=0;i<comps.length;i++){
        const c=comps[i],tag='第 '+(i+1)+' 个事件',p=n=>c.props.find(x=>x.name===n)
        props+=c.props.length
        for(const x of c.props)try{unescape(x.value)}catch(e){errs.push(tag+'：'+e.message)}
        for(const k of ['UID','DTSTAMP','DTSTART','SUMMARY'])if(!p(k))errs.push(tag+'：缺少必填字段 '+k)
        const stamp=p('DTSTAMP'),stampT=stamp?parseTime(stamp.value,stamp.params):null
        if(stamp&&(!stampT||stampT.allDay||!stampT.utc))errs.push(tag+'：DTSTAMP 须为以 Z 结尾的 UTC 时间戳')
        const ds=p('DTSTART'),de=p('DTEND'),du=p('DURATION')
        if(ds&&de&&du)errs.push(tag+'：不能同时包含 DTEND 与 DURATION')
        let st=null,en=null
        if(ds)try{st=parseTime(ds.value,ds.params)}catch(e){errs.push(tag+'：DTSTART '+e.message)}
        if(de)try{en=parseTime(de.value,de.params)}catch(e){errs.push(tag+'：DTEND '+e.message)}
        if(du)try{durationOf(du.value)}catch(e){errs.push(tag+'：'+e.message)}
        if(st&&en){
          if(en.ms<=st.ms)errs.push(tag+'：DTEND 必须晚于 DTSTART')
          if(st.allDay!==en.allDay)errs.push(tag+'：DTSTART 与 DTEND 的日期/日期时间类型不一致')
        }
        const rr=p('RRULE')
        if(rr)try{parseRrule(unescape(rr.value))}catch(e){errs.push(tag+'：'+e.message)}
      }
      if(errs.length)return '校验失败：共 '+errs.length+' 处问题\n'+errs.slice(0,30).map((e,i)=>(i+1)+'. '+e).join('\n')
      return '校验通过：'+comps.length+' 个事件，'+props+' 条属性，结构、时间与时区均有效'
    }})

  add('calendarlist-unfold','calendar','ICS 折行还原',
    '输入按 RFC 5545 折叠的 ICS 文本，展开以空格或制表符开头的续行并统一为 CRLF 行尾；最多 20000 行，无 BEGIN 组件时报错',
    ['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:x@example.com','DTSTAMP:20260301T000000Z',
      'DTSTART:20260302T090000Z','SUMMARY:折行示例，这是很长',' 的标题','END:VEVENT','END:VCALENDAR'].join('\r\n'),
{'处理':s=>{
      const lines=unfold(s)
      if(!lines.some(l=>/^BEGIN:/i.test(l)))fail('未找到 BEGIN 组件行，请输入 ICS 文本')
      return lines.join('\r\n')
    }})

  add('calendarlist-fold','calendar','ICS 折行编码',
    '输入未折叠的 ICS 文本，按 RFC 5545 将每行折为不超过 75 字节，按 UTF-8 字符边界切分并使用 CRLF 与行首空格；最多 20000 行',
    ['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','SUMMARY:这是一条超过七十五字节的长标题，用于演示自动折行效果，包含中文与 English words',
      'END:VEVENT','END:VCALENDAR'].join('\r\n'),
{'处理':s=>{
      const lines=unfold(s)
      if(!lines.some(l=>/:/.test(l)))fail('未找到含冒号的 ICS 属性行')
      return lines.map(foldLine).join('\r\n')
    }})

  add('calendarlist-escape','calendar','ICS 属性值转义',
    '输入纯文本（最多 2000 字符），将反斜杠、换行、分号与逗号转义为 ICS 属性值格式（\\\\、\\n、\\;、\\,）',
    '例会: 讨论 A;B,C\n第二天 09:00',
    {'处理':s=>escapeText(s)})

  add('calendarlist-unescape','calendar','ICS 属性值反转义',
    '输入含 ICS 转义符的文本，还原 \\\\、\\n、\\N、\\;、\\,；遇到未知转义序列或末尾孤立反斜杠报中文错误',
    '例会: 讨论 A\\;B\\,C\\n第二天 09:00\\\\结束',
    {'处理':s=>unescape(s)})

  add('calendarlist-headers','calendar','日历头属性提取',
    '输入 ICS 文本，仅列出 VCALENDAR 组件的属性（如 VERSION、PRODID、CALSCALE、X-WR-CALNAME）；需包含 BEGIN:VCALENDAR',
    S,{'处理':s=>{
      const lines=unfold(s),roots=parseComponents(lines),cal=roots.find(c=>c.name==='VCALENDAR')
      if(!cal)fail('未找到 BEGIN:VCALENDAR 日历头组件')
      if(!cal.props.length)fail('VCALENDAR 中没有可提取的头属性')
      return '日历头共 '+cal.props.length+' 项\n'+cal.props.map(p=>p.name+': '+unescape(p.value)).join('\n')
    }})

  add('calendarlist-overview','calendar','日历事件概览统计',
    '输入含 BEGIN:VEVENT 的 ICS 文本，统计总事件数、全天/定时/跨日、重复、提醒、地点、参会人与分类数量；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      const cnt=f=>events.filter(f).length
      const allDay=cnt(e=>e.start.allDay),timed=events.length-allDay
      return ['事件总数：'+events.length,
        '全天事件：'+allDay,'定时事件：'+timed,
        '跨日事件：'+cnt(e=>!e.start.allDay&&isoDate(e.end.ms-1)!==isoDate(e.start.ms)),
        '重复事件：'+cnt(e=>!!e.rrule),'含提醒：'+cnt(e=>e.alarms.length>0),
        '含地点：'+cnt(e=>!!e.location),'含参会人：'+cnt(e=>e.attendees.length>0),
        '含分类：'+cnt(e=>!!e.categories)].join('\n')
    }})

  add('calendarlist-timezones','calendar','ICS 时区使用统计',
    '输入 ICS 文本，统计 DTSTART/DTEND 中 TZID 参数的使用次数，并核对是否存在对应的 VTIMEZONE 定义；不支持无法识别的时区',
    S,{'处理':s=>{
      const lines=unfold(s),roots=parseComponents(lines),{events}=getEvents(s)
      const defs=new Set(),found=[]
      const walk=c=>{if(c.name==='VTIMEZONE'){const p=c.props.find(x=>x.name==='TZID');if(p)defs.add(unescape(p.value))}for(const ch of c.children)walk(ch)}
      for(const r of roots)walk(r)
      for(const e of events){
        for(const key of ['DTSTART','DTEND']){
          const p=e.p(key)
          if(p?.params.TZID){
            tzFormatter(p.params.TZID)
            found.push(p.params.TZID)
          }
        }
      }
      if(!found.length)return '未使用 TZID（事件均为 UTC 或浮动时间）'
      const counts=new Map()
      for(const tz of found)counts.set(tz,(counts.get(tz)||0)+1)
      return [...counts].map(([tz,n])=>tz+'：'+n+' 次，'+(defs.has(tz)?'已定义 VTIMEZONE':'未定义 VTIMEZONE')).join('\n')
    }})

  add('calendarlist-attendees','calendar','参会人清单统计',
    '输入 ICS 文本，解析 ATTENDEE 的 CN 与 mailto 地址，按出现次数降序列出；无参会人时返回中文提示',
    S,{'处理':s=>{
      const {events}=getEvents(s),counts=new Map()
      for(const e of events)for(const p of e.attendees){
        const cn=p.params.CN?unescape(p.params.CN):''
        const mail=p.value.replace(/^mailto:/i,'').trim()
        const key=(cn?cn+' <'+mail+'>':mail)||'（空地址）'
        counts.set(key,(counts.get(key)||0)+1)
      }
      if(!counts.size)return '未找到参会人信息'
      return '参会人共 '+counts.size+' 位\n'+[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'zh'))
        .map(([k,n])=>k+'：'+n+' 次').join('\n')
    }})

  add('calendarlist-alarms','calendar','事件提醒清单',
    '输入 ICS 文本，逐条列出 VALARM 的 TRIGGER、ACTION 与 DESCRIPTION（按事件自身时区显示开始时间）；无提醒时返回中文提示',
    S,{'处理':s=>{
      const {events}=getEvents(s),rows=[]
      for(const e of sortEvents(events))for(const a of e.alarms)
        rows.push((e.summary||e.uid)+'（'+wallStart(e)+'）\n  提前/触发：'+(a.trigger||'未设置')+'，动作：'+(a.action||'未设置')+(a.description?'，说明：'+a.description:''))
      return rows.length?'提醒共 '+rows.length+' 条\n'+rows.join('\n'):'未找到 VALARM 提醒设置'
    }})

  add('calendarlist-list','calendar','ICS 日程清单',
    '输入含 BEGIN:VEVENT 的 ICS 文本，按开始时间升序列出「时间 | 标题 | 地点」；定时事件按原始本地钟点显示，不换算时区',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      return sortEvents(events).map((e,i)=>{
        const when=e.start.allDay?isoDate(e.start.ms)+'（全天）':wallStart(e)+'–'+wallEnd(e).slice(11)+(e.start.tzid?' '+e.start.tzid:'')+(e.start.utc?' UTC':'')
        return (i+1)+'. '+when+' | '+(e.summary||'（无标题）')+(e.location?' | '+e.location:'')
      }).join('\n')
    }})

  add('calendarlist-detail','calendar','ICS 事件明细展开',
    '输入含 BEGIN:VEVENT 的 ICS 文本，逐条输出 UID、开始/结束（UTC）、时长、摘要、地点、描述与重复规则；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      return sortEvents(events).map((e,i)=>{
        const rows=['【'+(i+1)+'】'+(e.summary||'（无标题）'),
          '  UID：'+(e.uid||'（缺失）'),
          '  开始：'+(e.start.allDay?isoDate(e.start.ms)+'（全天）':icsDateTime(e.start.ms)),
          '  结束：'+(e.end.allDay?isoDate(e.end.ms)+'（全天）':icsDateTime(e.end.ms)),
          '  时长：'+humanMinutes(mins(e.end.ms-e.start.ms))]
        if(e.location)rows.push('  地点：'+e.location)
        if(e.description)rows.push('  描述：'+e.description.replace(/\n/g,' / '))
        if(e.rrule)rows.push('  重复：'+e.rrule)
        return rows.join('\n')
      }).join('\n')
    }})

  add('calendarlist-duration','calendar','事件时长统计',
    '输入 ICS 文本，逐条计算每个事件的分钟数与可读时长（含全天事件按 1440 分钟/天），并给出合计；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s),rows=sortEvents(events).map((e,i)=>
        (i+1)+'. '+(e.summary||e.uid)+'：'+mins(e.end.ms-e.start.ms)+' 分钟（'+humanMinutes(mins(e.end.ms-e.start.ms))+'）'+(e.start.allDay?' [全天]':''))
      const total=events.reduce((n,e)=>n+mins(e.end.ms-e.start.ms),0)
      return rows.join('\n')+'\n合计：'+events.length+' 个事件，'+total+' 分钟（'+humanMinutes(total)+'）'
    }})

  add('calendarlist-busy','calendar','忙碌区间合并',
    '输入 ICS 文本，将事件按 UTC 换算为半开区间 [开始,结束) 后合并重叠与相邻区间，输出合并后的忙碌时段与总分钟数',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      const iv=sortEvents(events).filter(e=>e.end.ms>e.start.ms).map(e=>[e.start.ms,e.end.ms])
      if(!iv.length)return '没有有效占用时段'
      const merged=[iv[0]]
      for(const [a,b] of iv.slice(1)){
        const last=merged[merged.length-1]
        if(a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b])
      }
      const total=merged.reduce((n,[a,b])=>n+mins(b-a),0)
      return '合并后共 '+merged.length+' 段，总计 '+total+' 分钟（'+humanMinutes(total)+'）\n'+
        merged.map(([a,b],i)=>(i+1)+'. '+isoDate(a)+' '+clock(a)+' – '+isoDate(b)+' '+clock(b)+' UTC（'+mins(b-a)+' 分钟）').join('\n')
    }})

  add('calendarlist-free','calendar','指定时段空闲查找',
    '首行填 YYYY-MM-DD,HH:MM,HH:MM（UTC 查询窗口，结束须晚于开始），随后为 ICS 文本；输出窗口内未被事件占用的间隙',
    withParam('2026-03-02,00:00,23:59'),{'处理':s=>{
      const [head,body]=splitParam(s,'YYYY-MM-DD,HH:MM,HH:MM + ICS')
      const p=head.split(/[,，]/)
      if(p.length!==3)fail('首行须用逗号分隔日期、开始时刻与结束时刻')
      const day=dateOnly(p[0],'查询日期'),a=hm(p[1],'开始时刻'),b=hm(p[2],'结束时刻')
      if(b<=a)fail('结束时刻须晚于开始时刻')
      const start=day+a*60000,end=day+b*60000
      const iv=sortEvents(getEvents(body).events).map(e=>[Math.max(start,e.start.ms),Math.min(end,e.end.ms)])
        .filter(([x,y])=>y>x).sort((x,y)=>x[0]-y[0])
      const gaps=[];let cursor=start
      for(const [x,y] of iv){
        if(x>cursor)gaps.push([cursor,x])
        cursor=Math.max(cursor,y)
      }
      if(cursor<end)gaps.push([cursor,end])
      if(!gaps.length)return '该时段已全部被占用，没有空闲间隙'
      return '空闲共 '+gaps.length+' 段\n'+gaps.map(([x,y],i)=>
        (i+1)+'. '+clock(x)+' – '+clock(y)+' UTC（'+mins(y-x)+' 分钟）').join('\n')
    }})

  add('calendarlist-overlap','calendar','事件冲突检测',
    '输入 ICS 文本，按 UTC 换算后找出所有两两重叠的事件对与重叠分钟数；上限 500 个事件，无冲突时返回中文提示',
    S,{'处理':s=>{
      const {events}=getEvents(s),rows=[]
      for(let i=0;i<events.length;i++)for(let j=i+1;j<events.length;j++){
        const a=events[i],b=events[j],st=Math.max(a.start.ms,b.start.ms),en=Math.min(a.end.ms,b.end.ms)
        if(en>st)rows.push((a.summary||a.uid)+' ↔ '+(b.summary||b.uid)+'：重叠 '+mins(en-st)+' 分钟（UTC '+isoDate(st)+' '+clock(st)+'–'+clock(en)+'）')
      }
      return rows.length?'发现 '+rows.length+' 组冲突\n'+rows.join('\n'):'未发现时间冲突'
    }})

  add('calendarlist-daily','calendar','按日日程负载统计',
    '输入 ICS 文本，按 UTC 日期统计每日涉及事件数与占用分钟数（跨日事件按天分摊）；无事件时报错',
    S,{'处理':s=>{
      const {events}=getEvents(s),days=new Map()
      for(const e of events){
        for(let d=Math.floor(e.start.ms/DAY)*DAY;d<e.end.ms;d+=DAY){
          const item=days.get(d)||{n:0,m:0}
          item.n++;item.m+=mins(Math.min(e.end.ms,d+DAY)-Math.max(e.start.ms,d))
          days.set(d,item)
        }
      }
      if(!days.size)return '没有可统计的日期占用'
      return [...days].sort((a,b)=>a[0]-b[0]).map(([d,v])=>
        isoDate(d)+'：事件 '+v.n+' 条，占用 '+v.m+' 分钟（'+humanMinutes(v.m)+'）').join('\n')
    }})

  add('calendarlist-weekday','calendar','星期分布统计',
    '输入 ICS 文本，按事件开始时间的 UTC 日期统计周一至周日各出现多少次，并给出总数；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s),counts=Array(7).fill(0)
      for(const e of events)counts[(new Date(e.start.ms).getUTCDay()+6)%7]++
      return [...'一二三四五六日'].map((c,i)=>'星期'+c+'：'+counts[i]+' 条').join('\n')+'\n合计：'+events.length+' 条'
    }})

  add('calendarlist-gap','calendar','相邻事件间隔分析',
    '输入 ICS 文本，按开始时间排序后计算相邻事件的间隔（负值表示重叠），并给出最小/最大间隔；仅 1 个事件时返回提示',
    S,{'处理':s=>{
      const evs=sortEvents(getEvents(s).events)
      if(evs.length<2)return '事件少于 2 条，无法计算相邻间隔'
      const gaps=[]
      for(let i=1;i<evs.length;i++)gaps.push({a:evs[i-1],b:evs[i],m:mins(evs[i].start.ms-evs[i-1].end.ms)})
      return gaps.map((g,i)=>(i+1)+'. '+g.a.summary+' → '+g.b.summary+'：'+(g.m>=0?'空闲 '+g.m+' 分钟':'重叠 '+(-g.m)+' 分钟')).join('\n')+
        '\n最小间隔：'+Math.min(...gaps.map(g=>g.m))+' 分钟，最大间隔：'+Math.max(...gaps.map(g=>g.m))+' 分钟'
    }})

  add('calendarlist-span','calendar','日历时间跨度',
    '输入 ICS 文本，计算最早开始、最晚结束、覆盖天数（按 UTC 日期含首尾）与涉及的不同日期数；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      const first=Math.min(...events.map(e=>e.start.ms)),last=Math.max(...events.map(e=>e.end.ms))
      const days=new Set()
      for(const e of events)for(let d=Math.floor(e.start.ms/DAY)*DAY;d<e.end.ms;d+=DAY)days.add(d)
      return '最早开始：'+isoDate(first)+' '+clock(first)+' UTC\n最晚结束：'+isoDate(last)+' '+clock(last)+' UTC\n'+
        '跨度：'+Math.round((Math.floor(last/DAY)-Math.floor(first/DAY)+1))+' 个日历日（含首尾），涉及 '+days.size+' 个有事件的日期'
    }})

  add('calendarlist-dedup','calendar','ICS 重复事件去重',
    '输入 ICS 文本，按 UID + 原始 DTSTART + 标题判定重复，保留首次出现的事件并输出完整 ICS（附 X-CALENDARLIST-REMOVED 头属性）',
    S,{'处理':s=>{
      const parsed=getEvents(s),seen=new Set(),kept=[]
      for(const e of parsed.events){
        const key=e.uid+'\u0000'+(e.p('DTSTART')?.value||'')+'\u0000'+e.summary
        if(seen.has(key))continue
        seen.add(key);kept.push(e.comp.raw)
      }
      return rebuild(parsed,kept,'X-CALENDARLIST-REMOVED:'+(parsed.events.length-kept.length))
    }})

  add('calendarlist-filter-keyword','calendar','ICS 关键词筛选',
    '首行填关键词（1 至 40 字符，不区分大小写），随后为 ICS 文本；匹配标题、地点与描述，输出保留事件的完整 ICS',
    withParam('例会'),{'处理':s=>{
      const [head,body]=splitParam(s,'关键词 + ICS')
      const kw=head.trim().toLowerCase()
      if(kw.length>40)fail('关键词最多 40 个字符')
      const parsed=getEvents(body),kept=parsed.events.filter(e=>
        (e.summary+' '+e.location+' '+e.description).toLowerCase().includes(kw)).map(e=>e.comp.raw)
      if(!kept.length)fail('没有匹配的事件，请更换关键词')
      return rebuild(parsed,kept)
    }})

  add('calendarlist-filter-range','calendar','ICS 日期区间筛选',
    '首行填 YYYY-MM-DD,YYYY-MM-DD（含首尾，结束不得早于开始），随后为 ICS 文本；保留与区间相交的事件并输出完整 ICS',
    withParam('2026-03-03,2026-03-04'),{'处理':s=>{
      const [head,body]=splitParam(s,'YYYY-MM-DD,YYYY-MM-DD + ICS')
      const p=head.split(/[,，]/)
      if(p.length!==2)fail('首行须用逗号分隔起止日期')
      const a=dateOnly(p[0],'开始日期'),b=dateOnly(p[1],'结束日期')+DAY
      if(b-DAY<a)fail('结束日期不能早于开始日期')
      const parsed=getEvents(body),kept=parsed.events.filter(e=>e.start.ms<b&&e.end.ms>a).map(e=>e.comp.raw)
      if(!kept.length)fail('该日期范围内没有事件')
      return rebuild(parsed,kept)
    }})

  add('calendarlist-shift','calendar','ICS 时间整体平移',
    '首行填偏移量 [+|-]整数d 或 [+|-]整数m（d 为天、m 为分钟，最多七位），随后为 ICS 文本；平移 DTSTART/DTEND/DTSTAMP 并输出完整 ICS',
    withParam('+1d'),{'处理':s=>{
      const [head,body]=splitParam(s,'[+|-]N[d|m] + ICS')
      const m=head.match(/^([+-])(\d{1,7})([dm])$/)
      if(!m)fail('偏移量格式无效，应为 +2d 或 -90m')
      const sign=m[1]==='-'?-1:1,num=+m[2]*sign,days=m[3]==='d'?num:0,minutes=m[3]==='m'?num:0
      const deltaMs=minutes*60000
      const parsed=getEvents(body)
      const blocks=parsed.events.map(e=>e.comp.raw.map(line=>{
        const p=prop(line)
        if(!/^(DTSTART|DTEND|DTSTAMP)$/.test(p.name))return line
        const t=parseTime(p.value,p.params),newVal=writeShifted(t,deltaMs,days,minutes)
        return p.left+':'+newVal
      }))
      return rebuild(parsed,blocks)
    }})

  add('calendarlist-to-utc','calendar','ICS 时间统一转 UTC',
    '输入 ICS 文本，将带 TZID 或无时区的本地日期时间按对应时区换算为以 Z 结尾的 UTC 时间并移除 TZID 参数，全天 DATE 保持不变；输出完整 ICS',
    S,{'处理':s=>{
      const parsed=getEvents(s)
      const blocks=parsed.events.map(e=>e.comp.raw.map(line=>{
        const p=prop(line)
        if(!/^(DTSTART|DTEND|DTSTAMP)$/.test(p.name))return line
        const t=parseTime(p.value,p.params)
        if(t.utc||t.allDay)return line
        return p.name+':'+icsDateTime(t.ms)
      }))
      return rebuild(parsed,blocks)
    }})

  add('calendarlist-duration-to-end','calendar','DURATION 展开为 DTEND',
    '输入使用 DURATION（如 PT1H30M、P1D）的 ICS 文本，按 DTSTART 的日期/时区样式生成对应 DTEND 并替换原属性；无 DURATION 时返回中文提示',
    D,{'处理':s=>{
      const parsed=getEvents(s)
      let count=0
      const blocks=parsed.events.map(e=>e.comp.raw.map(line=>{
        const p=prop(line)
        if(p.name!=='DURATION')return line
        count++
        const st=e.p('DTSTART'),t=parseTime(st.value,st.params)
        const endMs=t.ms+durationOf(p.value)
        const val=t.allDay?icsDate(endMs):(t.utc?icsDateTime(endMs):wallIcs(endMs))
        const params=t.tzid?';TZID='+t.tzid:(st.params.VALUE?';VALUE='+st.params.VALUE:'')
        return 'DTEND'+params+':'+val
      }))
      if(!count)fail('没有使用 DURATION 的事件，无需转换')
      return rebuild(parsed,blocks)
    }})

  add('calendarlist-rrule-expand','calendar','重复事件展开',
    '首行填展开次数上限（1 至 50 的整数），随后为含 RRULE 的 ICS 文本；支持 DAILY/WEEKLY/MONTHLY/YEARLY 与 INTERVAL/COUNT/UNTIL/BYDAY/BYMONTHDAY，按 UTC 列出出现时刻',
    withParam('5',R),{'处理':s=>{
      const [head,body]=splitParam(s,'展开次数上限 + ICS')
      if(!/^[1-9]\d?$/.test(head)||+head>50)fail('展开次数上限须为 1 至 50 的整数')
      const limit=+head,{events}=getEvents(body),rows=[]
      for(const e of sortEvents(events)){
        const list=e.rrule?expandRrule(e,limit):[e.start.ms]
        rows.push('【'+(e.summary||e.uid)+'】'+(e.rrule?'（'+e.rrule+'）':'（不重复）'))
        for(let i=0;i<list.length;i++)rows.push('  '+(i+1)+'. '+(e.start.allDay?isoDate(list[i]):isoDate(list[i])+' '+clock(list[i])+' UTC'))
      }
      return rows.join('\n')
    }})

  add('calendarlist-to-csv','calendar','ICS 转 CSV 日程表',
    '输入 ICS 文本，导出带表头的 CSV（UID,开始,结束,全天,标题,地点,描述,重复规则）；定时事件以 UTC 的 YYYY-MM-DDTHH:MM:SSZ 表示，字段按 CSV 规范加引号',
    S,{'处理':s=>{
      const {events}=getEvents(s),rows=[['UID','开始','结束','全天','标题','地点','描述','重复规则']]
      for(const e of sortEvents(events))rows.push([
        e.uid,e.start.allDay?isoDate(e.start.ms):icsDateTime(e.start.ms),
        e.end.allDay?isoDate(e.end.ms):icsDateTime(e.end.ms),
        e.start.allDay?'是':'否',e.summary,e.location,e.description.replace(/\n/g,' / '),e.rrule
      ])
      return rows.map(r=>r.map(csvCell).join(',')).join('\r\n')
    }})

  add('calendarlist-to-json','calendar','ICS 转 JSON 数据',
    '输入 ICS 文本，导出结构化 JSON 数组；字段含 uid、start、end、allDay、summary、location、description、categories、rrule、attendees、alarms；上限 500 个事件',
    S,{'处理':s=>{
      const {events}=getEvents(s)
      const data=sortEvents(events).map(e=>({
        uid:e.uid,start:e.start.allDay?isoDate(e.start.ms):icsDateTime(e.start.ms),
        end:e.end.allDay?isoDate(e.end.ms):icsDateTime(e.end.ms),allDay:e.start.allDay,
        summary:e.summary,location:e.location,description:e.description,categories:e.categories,
        rrule:e.rrule,attendees:e.attendees.map(p=>({cn:p.params.CN?unescape(p.params.CN):'',value:unescape(p.value)})),alarms:e.alarms
      }))
      return JSON.stringify(data,null,2)
    }})

  add('calendarlist-from-lines','calendar','日程清单生成 ICS',
    '每行填 YYYY-MM-DD,HH:MM,HH:MM,标题[,地点] 或 YYYY-MM-DD,全天,,标题[,地点]；日期限 1900–2100，结束须晚于开始，最多 200 行，输出标准 VCALENDAR 文本',
    '2026-03-02,09:00,10:30,项目例会,三楼会议室\n2026-03-03,全天,,产品发布日',{'处理':s=>{
      const lines=unfold(s)
      if(lines.length>200)fail('单次最多生成 200 个事件')
      const stamp=icsDateTime(Date.now()),body=[]
      lines.forEach((line,i)=>{
        const p=line.split(/[,，]/)
        if(p.length!==4&&p.length!==5)fail('第 '+(i+1)+' 行须为 4 或 5 个逗号分隔字段')
        const day=dateOnly(p[0],'第 '+(i+1)+' 行日期'),ymd=icsDate(day)
        const summary=p[3].trim(),location=(p[4]||'').trim()
        if(!summary)fail('第 '+(i+1)+' 行缺少标题')
        const allDay=p[1].trim()==='全天'
        let start,end
        if(allDay){
          if(p[2].trim())fail('第 '+(i+1)+' 行全天事件的结束时刻须留空')
          start=ymd;end=icsDate(day+DAY)
        }else{
          const a=hm(p[1],'第 '+(i+1)+' 行开始时刻'),b=hm(p[2],'第 '+(i+1)+' 行结束时刻')
          if(b<=a)fail('第 '+(i+1)+' 行结束时刻须晚于开始时刻')
          start=ymd+'T'+pad(Math.floor(a/60))+pad(a%60)+'00Z'
          end=ymd+'T'+pad(Math.floor(b/60))+pad(b%60)+'00Z'
        }
        body.push('BEGIN:VEVENT','UID:calendarlist-'+i+'-'+day+'@local','DTSTAMP:'+stamp,
          'DTSTART'+(allDay?';VALUE=DATE':'')+':'+start,'DTEND'+(allDay?';VALUE=DATE':'')+':'+end,
          'SUMMARY:'+escapeText(summary))
        if(location)body.push('LOCATION:'+escapeText(location))
        body.push('END:VEVENT')
      })
      return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CalendarList//日程清单//ZH','CALSCALE:GREGORIAN',...body,'END:VCALENDAR'].join('\r\n')
    }})
})()
