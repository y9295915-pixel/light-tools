;(()=>{
  const day=86400000
  function date(s){
    const v=s.trim()
    const d=new Date(v+'T00:00:00Z')
    if(!/^\d{4}-\d\d-\d\d$/.test(v)||!Number.isFinite(+d)||iso(d)!==v)
      throw Error('请输入有效日期，格式为 YYYY-MM-DD')
    return d
  }
  function iso(d){
    if(!(d.getUTCFullYear()>=0&&d.getUTCFullYear()<=9999))throw Error('日期超出四位年份范围')
    return d.toISOString().slice(0,10)
  }
  function shift(d,n){return new Date(+d+n*day)}
  function pair(s){
    const parts=s.split(/[,，]/)
    if(parts.length!==2)throw Error('请用逗号分隔两项')
    return parts.map(x=>x.trim())
  }
  function tool(id,name,desc,sample,fn){
    add('date-'+id,'calendar',name,desc,sample,{'计算':fn})
  }
  const range='2024-02-28,2024-03-01',sample='2024-02-29'
  tool('diff','日期差','输入起止日期，计算相隔天数',range,s=>{
    const [a,b]=pair(s).map(date)
    return (b-a)/day+' 天'
  })
  tool('offset','日期推算','输入日期、偏移天数，负数向前推','2024-03-01,-1',s=>{
    const [a,n]=pair(s)
    if(!/^[+-]?\d{1,7}$/.test(n))throw Error('请输入整数天数，最多七位')
    return iso(shift(date(a),Number(n)))
  })
  tool('weekday','星期查询','查询指定日期是星期几',sample,s=>'星期'+'日一二三四五六'[date(s).getUTCDay()])
  tool('working','工作日计数','含起止日，仅排除周六、周日',range,s=>{
    const [a,b]=pair(s).map(date)
    if(b<a)throw Error('结束日期不能早于开始日期')
    const days=(b-a)/day+1
    let n=Math.floor(days/7)*5
    for(let i=0;i<days%7;i++)if((a.getUTCDay()+i+6)%7<5)n++
    return n+' 天'
  })
  tool('week','ISO 周数','按周一为首日，查询 ISO 周年份与周次',sample,s=>{
    const a=date(s),thu=shift(a,3-(a.getUTCDay()+6)%7)
    const y=iso(thu).slice(0,4)
    return y+'-W'+String(Math.floor((thu-date(y+'-01-01'))/(day*7))+1).padStart(2,'0')
  })
  tool('ordinal','年内日序','计算当年第几天和剩余天数',sample,s=>{
    const d=date(s),y=iso(d).slice(0,4)
    return '第 '+((d-date(y+'-01-01'))/day+1)+' 天，剩余 '+((date(y+'-12-31')-d)/day)+' 天'
  })
  tool('month','月历生成','输入年月，生成周一到周日的月历','2024-02',s=>{
    const start=date(s.trim()+'-01')
    const cells=Array((start.getUTCDay()+6)%7).fill('  ')
    for(let d=start;d.getUTCMonth()===start.getUTCMonth();d=shift(d,1))
      cells.push(String(d.getUTCDate()).padStart(2))
    return '一 二 三 四 五 六 日\n'+cells.map((x,i)=>x+((i+1)%7?' ':'\n')).join('')
  })
  tool('duration','时长换算','将秒数与时分秒格式相互转换','90061',s=>{
    const a=s.trim()
    if(/^\d{1,12}$/.test(a))return [Math.floor(a/3600),Math.floor(a/60)%60,a%60].map(x=>String(x).padStart(2,'0')).join(':')
    if(!/^\d{1,9}:[0-5]\d:[0-5]\d$/.test(a))throw Error('请输入秒数或 HH:MM:SS')
    return a.split(':').reduce((n,x)=>n*60+Number(x),0)+' 秒'
  })
  tool('quarter','季度起止日','查询日期所属自然季度及起止日',sample,s=>{
    const d=date(s),q=Math.floor(d.getUTCMonth()/3)
    d.setUTCMonth(q*3,1)
    const start=iso(d)
    d.setUTCMonth(q*3+3,0)
    return 'Q'+(q+1)+'  '+start+' 至 '+iso(d)
  })
  tool('monthshift','月份推算','输入日期、偏移月数，超出当月则取月末','2024-01-31,1',s=>{
    const [a,n]=pair(s),d=date(a)
    if(!/^[+-]?\d{1,6}$/.test(n))throw Error('请输入整数月数，最多六位')
    const original=d.getUTCDate()
    d.setUTCMonth(d.getUTCMonth()+Number(n)+1,0)
    d.setUTCDate(Math.min(d.getUTCDate(),original))
    return iso(d)
  })
  tool('weekspan','周起止日','查询所在周周一至周日的日期',sample,s=>{
    const d=date(s),start=shift(d,-((d.getUTCDay()+6)%7))
    return iso(start)+' 至 '+iso(shift(start,6))
  })
  tool('fromordinal','年内日序转日期','输入年份、第几天，从 1 开始','2024,60',s=>{
    const [year,n]=pair(s)
    if(!/^\d{1,3}$/.test(n)||+n<1)throw Error('请输入 1 到 366 之间的整数')
    const result=iso(shift(date(year+'-01-01'),Number(n)-1))
    if(!result.startsWith(year))throw Error('超出该年总天数')
    return result
  })
  tool('interval','日期区间交集','两行各填起止日期，逗号分隔，含首尾',range+'\n2024-02-29,2024-03-05',s=>{
    const rows=s.trim().split(/\r?\n/)
    if(rows.length!==2)throw Error('请填写两行起止日期')
    const [[a,b],[c,d]]=rows.map(row=>pair(row).map(date))
    if(b<a||d<c)throw Error('结束日期不得早于开始日期')
    const start=a>c?a:c,end=b<d?b:d
    return start>end?'没有重叠日期':iso(start)+' 至 '+iso(end)+'，共 '+((end-start)/day+1)+' 天'
  })
  tool('series','定期日期清单','输入起止日期、间隔天数，最多生成 1000 项','2026-01-01,2026-01-31,7',s=>{
    const parts=s.split(/[,，]/).map(x=>x.trim())
    if(parts.length!==3||!/^\d{1,7}$/.test(parts[2])||+parts[2]<1)throw Error('请填写两个日期和正整数间隔')
    const [a,b]=parts.slice(0,2).map(date),step=Number(parts[2])
    const count=Math.floor((b-a)/day/step)+1
    if(count<1||count>1000)throw Error('请检查起止顺序，最多生成 1000 项')
    return Array.from({length:count},(_,i)=>iso(shift(a,i*step))).join('\n')
  })
  function minutes(s){
    const m=s.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
    if(!m)throw Error('请用 24 小时制填写时间，例如 09:30')
    return Number(m[1])*60+Number(m[2])
  }
  const pad=n=>String(n).padStart(2,'0')
  const hhmm=n=>pad(Math.floor(n/60))+':'+pad(n%60)
  tool('clockshift','时刻推算','输入时刻与增减分钟数，自动标注跨天','23:30,75',s=>{
    const [a,n]=pair(s)
    if(!/^[+-]?\d{1,8}$/.test(n))throw Error('分钟数须为整数，最多八位')
    const end=minutes(a)+Number(n),days=Math.floor(end/1440)
    return hhmm(end-days*1440)+(days?'（'+(days>0?'+':'')+days+' 天）':'')
  })
  tool('angle','时钟夹角','查询时针与分针之间的较小夹角','03:30',s=>{
    const m=minutes(s),angle=Math.abs((m%720)*.5-m%60*6)
    return Math.min(angle,360-angle)+'°'
  })
  tool('clock12','时制转换','12 小时制与 24 小时制互转，如 9:45 PM','21:45',s=>{
    const m=s.trim().match(/^(0?[1-9]|1[012]):([0-5]\d)\s*(am|pm)$/i)
    if(m)return pad(+m[1]%12+(/pm/i.test(m[3])?12:0))+':'+m[2]
    const n=minutes(s)
    return (Math.floor(n/60)%12||12)+':'+pad(n%60)+(n<720?' AM':' PM')
  })
  tool('sum','时长累加','每行输入一段时长，格式为 小时:分钟:秒','01:20:00\n00:45:30',s=>{
    let total=0
    for(const line of s.trim().split('\n')){
      if(!/^\d{1,6}:[0-5]\d:[0-5]\d$/.test(line.trim()))throw Error('每行请填写时长，例如 01:20:00')
      total+=line.trim().split(':').reduce((n,x)=>n*60+Number(x),0)
    }
    return hhmm(Math.floor(total/60))+':'+pad(total%60)
  })
  tool('slots','预约时段生成','开始时刻,结束时刻,每段分钟数；只列出完整时段','09:00,11:00,30',s=>{
    const a=s.split(/[,，]/).map(x=>x.trim())
    if(a.length!==3||!/^[1-9]\d{0,3}$/.test(a[2]))throw Error('请填写两个时刻与正整数分钟数')
    const start=minutes(a[0]),end=minutes(a[1]),step=+a[2]
    if(end<=start)throw Error('结束时刻需晚于开始时刻')
    const count=Math.floor((end-start)/step)
    return Array.from({length:count},(_,i)=>hhmm(start+i*step)+' – '+hhmm(start+(i+1)*step)).join('\n')||'不足一个完整时段'
  })
  tool('shared','共同空闲时段','每行填一人的开始,结束时刻，限同一天','09:00,11:30\n10:00,13:00',s=>{
    let start=0,end=1440
    for(const line of s.trim().split('\n')){
      const [a,b]=pair(line).map(minutes)
      if(a>=b)throw Error('每行结束时刻需晚于开始时刻')
      start=Math.max(a,start);end=Math.min(b,end)
    }
    return end>start?hhmm(start)+' – '+hhmm(end)+'，共 '+(end-start)+' 分钟':'没有共同空闲时段'
  })
  tool('zones','世界时区对照','首行 UTC 日期和时刻，随后每行一个 IANA 时区','2026-01-01 00:00\nAsia/Shanghai\nEurope/London\nAmerica/New_York',s=>{
    const [stamp,...zones]=s.trim().split('\n')
    const [ymd,hm,...extra]=stamp.trim().split(/\s+/)
    if(!hm||extra.length||!zones.length||zones.length>50)throw Error('首行格式 YYYY-MM-DD HH:MM，随后填 1 到 50 个时区')
    const instant=+date(ymd)+minutes(hm)*60000
    return zones.map(z=>{
      try{return z.trim()+'  '+new Intl.DateTimeFormat('sv-SE',{timeZone:z.trim(),dateStyle:'short',timeStyle:'short'}).format(instant)}
      catch{throw Error('无法识别时区 '+z)}
    }).join('\n')
  })
  tool('excel','Excel 日期序号','1900 日期系统，输入日期或正整数序号','2024-01-01',s=>{
    const base=+date('1899-12-31'),v=s.trim()
    if(/^[1-9]\d{0,6}$/.test(v)){
      if(+v===60)throw Error('序号 60 对应虚构日期 1900-02-29')
      return iso(new Date(base+(+v-(+v>60?1:0))*day))
    }
    const n=(date(v)-base)/day
    if(n<1)throw Error('仅支持 1900 年及以后')
    return String(n+(n>=60?1:0))
  })
  tool('nth','每月第几个星期几','年月,序数 1–5,星期 1–7（周日为 7）','2026-01,2,5',s=>{
    const m=s.trim().match(/^(\d{4}-\d\d)\s*[,，]\s*([1-5])\s*[,，]\s*([1-7])$/)
    if(!m)throw Error('请按 2026-01,2,5 的格式输入')
    const d=date(m[1]+'-01'),r=shift(d,(+m[3]+7-d.getUTCDay())%7+7*(+m[2]-1))
    return r.getUTCMonth()===d.getUTCMonth()?iso(r):'本月没有该日期'
  })
  tool('weekday-count','按星期统计天数','含起止日期，分别计算每个星期几出现的次数',range,s=>{
    const [a,b]=pair(s).map(date)
    if(b<a)throw Error('结束日期不能早于开始日期')
    const days=(b-a)/day+1
    return [...'一二三四五六日'].map((v,i)=>'星期'+v+'  '+(Math.floor(days/7)+Number((i+8-a.getUTCDay())%7<days%7))+' 天').join('\n')
  })
})()
