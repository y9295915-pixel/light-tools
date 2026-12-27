/*
 * captions.js - 10 个本地 SRT 字幕处理工具（media）
 * 注册方式与 json-utils.js 一致：依赖全局 add(id, cat, name, desc, sample, actions)。
 * 纯字符串处理，无网络、无 DOM；所有时间戳按 HH:MM:SS,mmm 严格校验。
 */
;(()=>{
  'use strict'

  const pad=(x,n)=>String(x).padStart(n,'0')

  function fmtTime(ms){
    if(!Number.isSafeInteger(ms)||ms<0)throw Error('时间轴无效')
    const h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60
    return pad(h,2)+':'+pad(m,2)+':'+pad(s,2)+','+pad(ms%1000,3)
  }
  const fmtVttTime=ms=>fmtTime(ms).replace(',','.')
  const fmtSec=ms=>String(Number((ms/1000).toFixed(3)))

  function parseTimestamp(text,no){
    const m=/^(\d+):([0-5]\d):([0-5]\d),(\d{3})$/.exec(text)
    if(!m)throw Error('第 '+no+' 条字幕：时间格式应为 HH:MM:SS,mmm（例如 00:01:02,500）')
    const ms=((Number(m[1])*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4])
    if(!Number.isSafeInteger(ms))throw Error('第 '+no+' 条字幕：时间数值超出范围')
    return ms
  }

  function parseTimeLine(line,no){
    const parts=line.split('-->')
    if(parts.length!==2)throw Error('第 '+no+' 条字幕：时间行应包含且仅包含一个 --> 分隔符')
    const start=parseTimestamp(parts[0].trim(),no),end=parseTimestamp(parts[1].trim(),no)
    if(end<start)throw Error('第 '+no+' 条字幕：结束时间不能早于开始时间')
    return {start,end}
  }

  function parseSrt(s){
    if(typeof s!=='string')throw Error('请输入 SRT 字幕文本')
    const src=s.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
    if(!src.trim())throw Error('请输入 SRT 字幕内容')
    const blocks=src.split(/\n[ \t]*\n+/).map(b=>b.replace(/^[ \t]*\n+/,'').replace(/\n+[ \t]*$/,'')).filter(b=>b.trim())
    const cues=[]
    for(let n=0;n<blocks.length;n++){
      const lines=blocks[n].split('\n')
      let i=0
      if(/^\d+$/.test(lines[i].trim()))i++
      if(i>=lines.length)throw Error('第 '+(n+1)+' 条字幕：缺少时间行')
      const {start,end}=parseTimeLine(lines[i],n+1)
      const text=lines.slice(i+1).join('\n').trim()
      if(!text)throw Error('第 '+(n+1)+' 条字幕：缺少字幕文本')
      cues.push({start,end,text})
    }
    if(!cues.length)throw Error('未找到有效的 SRT 字幕')
    return cues
  }

  function toSrt(cues){
    return cues.map((c,i)=>(i+1)+'\n'+fmtTime(c.start)+' --> '+fmtTime(c.end)+'\n'+c.text).join('\n\n')
  }

  function splitHead(s,label){
    if(typeof s!=='string')throw Error('请输入文本')
    const src=s.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
    const i=src.indexOf('\n')
    if(i<0)throw Error('请将'+label+'放在首行，并在下一行粘贴 SRT 字幕')
    const head=src.slice(0,i).trim(),body=src.slice(i+1)
    if(!head)throw Error('首行请填写'+label)
    if(!body.trim())throw Error('请在首行之后粘贴 SRT 字幕')
    return {head,body}
  }

  function parseNumber(raw,label){
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))throw Error(label+'必须是有效数字（如 1.5）')
    const n=Number(raw)
    if(!Number.isFinite(n))throw Error(label+'数值超出范围')
    return n
  }

  const NAMED_ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
  function decodeEntities(s){
    return s.replace(/&(#x[\da-fA-F]+|#\d+|[a-zA-Z]+);/g,(m,key)=>{
      if(key[0]==='#'){
        const code=key[1]==='x'||key[1]==='X'?parseInt(key.slice(2),16):parseInt(key.slice(1),10)
        return code>0&&code<=0x10FFFF?String.fromCodePoint(code):m
      }
      const v=NAMED_ENTITIES[key.toLowerCase()]
      return v===undefined?m:v
    })
  }

  function stripMarkup(s){
    return s.replace(/\{\\[^}]*\}/g,'').replace(/<[^>]*>/g,'')
  }

  function cleanLine(line){
    return decodeEntities(stripMarkup(line))
      .replace(/[\u200B-\u200D\u2060\uFEFF]/g,'')
      .replace(/[ \t\u00a0\u3000]+/g,' ')
      .trim()
  }

  function cleanedLines(text){
    return text.split('\n').map(cleanLine).filter(Boolean)
  }

  const CJK=/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F\u3040-\u30FF]/
  function joinSmart(lines){
    let out=''
    for(const line of lines){
      if(!out){out=line;continue}
      out+=(CJK.test(out[out.length-1])||CJK.test(line[0])?'':' ')+line
    }
    return out
  }

  // 1. 时间平移
  add('srt-shift','media','SRT 时间平移','首行输入偏移秒数（正数延后、负数提前），其余粘贴 SRT；校验时间并整体平移',
    '1.5\n1\n00:00:01,000 --> 00:00:03,000\n你好，世界\n\n2\n00:00:04,000 --> 00:00:06,500\n第二句字幕', {
      '平移时间':s=>{
        const {head,body}=splitHead(s,'平移秒数')
        const offset=Math.round(parseNumber(head,'平移秒数')*1000)
        if(!Number.isSafeInteger(offset))throw Error('平移秒数超出范围')
        const cues=parseSrt(body).map((c,i)=>{
          const start=c.start+offset,end=c.end+offset
          if(start<0||end<0)throw Error('第 '+(i+1)+' 条字幕平移后早于 00:00:00,000，请减小提前量')
          if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end))throw Error('第 '+(i+1)+' 条字幕平移后时间超出范围')
          return {...c,start,end}
        })
        return toSrt(cues)
      }
    })

  // 2. 倍速校正
  add('srt-speed','media','SRT 倍速校正','首行输入播放倍速，其余粘贴 SRT；按倍速缩放全部时间戳（2 倍速时时间减半）',
    '2\n1\n00:00:02,000 --> 00:00:04,000\n加速后字幕\n\n2\n00:00:05,000 --> 00:00:07,500\n第二句', {
      '校正时间轴':s=>{
        const {head,body}=splitHead(s,'播放倍速')
        const factor=parseNumber(head,'播放倍速')
        if(!(factor>0))throw Error('播放倍速必须大于 0')
        const cues=parseSrt(body).map((c,i)=>{
          const start=Math.round(c.start/factor),end=Math.round(c.end/factor)
          if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start)throw Error('第 '+(i+1)+' 条字幕换算后的时间超出范围')
          return {...c,start,end}
        })
        return toSrt(cues)
      }
    })

  // 3. 转 WebVTT
  add('srt-to-vtt','media','SRT 转 WebVTT','将 SRT 字幕转换为 WebVTT 格式，保留序号与文本，时间戳改用小数点',
    '1\n00:00:01,000 --> 00:00:03,000\n你好，世界\n\n2\n00:00:04,500 --> 00:00:06,250\n第二句字幕', {
      '转 VTT':s=>{
        const cues=parseSrt(s)
        return 'WEBVTT\n\n'+cues.map((c,i)=>(i+1)+'\n'+fmtVttTime(c.start)+' --> '+fmtVttTime(c.end)+'\n'+c.text).join('\n\n')
      }
    })

  // 4. 提取纯文本
  add('srt-to-text','media','SRT 提取纯文本','移除序号、时间轴及样式标记，仅保留字幕文本；可选择每条一行或保留原始换行',
    '1\n00:00:01,000 --> 00:00:03,000\n<i>你好</i>，世界\n\n2\n00:00:04,000 --> 00:00:06,000\n第一行\n第二行', {
      '逐句提取':s=>{
        const rows=parseSrt(s).map(c=>joinSmart(cleanedLines(c.text))).filter(Boolean)
        if(!rows.length)throw Error('没有可提取的字幕文本')
        return rows.join('\n')
      },
      '保留换行':s=>{
        const rows=parseSrt(s).flatMap(c=>cleanedLines(c.text))
        if(!rows.length)throw Error('没有可提取的字幕文本')
        return rows.join('\n')
      }
    })

  // 5. 检查重叠
  add('srt-overlap','media','SRT 重叠检查','检查字幕时间轴是否重叠，列出冲突条目与重叠时长',
    '1\n00:00:01,000 --> 00:00:04,000\n第一句\n\n2\n00:00:03,500 --> 00:00:05,000\n第二句\n\n3\n00:00:06,000 --> 00:00:07,000\n第三句', {
      '检查重叠':s=>{
        const ordered=parseSrt(s).map((c,i)=>({...c,no:i+1})).sort((a,b)=>a.start-b.start||a.no-b.no)
        const found=[]
        for(let i=0;i<ordered.length;i++){
          const a=ordered[i]
          for(let j=i+1;j<ordered.length;j++){
            const b=ordered[j]
            if(b.start>=a.end)break
            const overlap=Math.min(a.end,b.end)-b.start
            if(overlap>0)found.push({a,b,overlap})
            if(found.length>10000)throw Error('重叠超过 10000 处，请分段检查')
          }
        }
        if(!found.length)return '未发现时间重叠'
        return '发现 '+found.length+' 处重叠：\n'+found.map(x=>{
          const from=Math.max(x.a.start,x.b.start),to=Math.min(x.a.end,x.b.end)
          return '第 '+x.a.no+' 条与第 '+x.b.no+' 条重叠 '+fmtSec(x.overlap)+' 秒（'+fmtTime(from)+' 至 '+fmtTime(to)+'）'
        }).join('\n')
      }
    })

  // 6. 重新编号
  add('srt-renumber','media','SRT 重新编号','忽略原有错号、缺号或重复序号，按当前顺序从 1 连续编号，不调整时间',
    '5\n00:00:01,000 --> 00:00:02,000\n第一句\n\n9\n00:00:03,000 --> 00:00:04,000\n第二句\n\n9\n00:00:05,000 --> 00:00:06,000\n第三句', {
      '重新编号':s=>toSrt(parseSrt(s))
    })

  function parseDuration(raw){
    if(/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)){
      const sec=Number(raw)
      if(!(sec>0))throw Error('片长必须大于 0 秒')
      const ms=Math.round(sec*1000)
      if(!Number.isSafeInteger(ms)||ms<=0)throw Error('片长数值过大或过小')
      return ms
    }
    let m=/^(\d+):([0-5]\d):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(raw),h,mi,se,frac
    if(m){h=Number(m[1]);mi=Number(m[2]);se=Number(m[3]);frac=m[4]}
    else{
      m=/^(\d+):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(raw)
      if(!m)throw Error('片长格式应为秒数或 时:分:秒（如 95、00:01:35）')
      h=0;mi=Number(m[1]);se=Number(m[2]);frac=m[3]
    }
    const ms=((h*60+mi)*60+se)*1000+(frac?Number(frac.padEnd(3,'0')):0)
    if(!Number.isSafeInteger(ms))throw Error('片长数值超出范围')
    if(ms<=0)throw Error('片长必须大于 0')
    return ms
  }

  // 7. 按片长裁剪
  add('srt-clamp','media','SRT 按片长裁剪','首行输入视频片长（秒或 HH:MM:SS），其余粘贴 SRT；删除超长字幕并截断跨末尾条目',
    '5\n1\n00:00:01,000 --> 00:00:03,000\n保留\n\n2\n00:00:04,000 --> 00:00:06,500\n末尾截断\n\n3\n00:00:07,000 --> 00:00:08,000\n超出删除', {
      '按片长裁剪':s=>{
        const {head,body}=splitHead(s,'片长')
        const limit=parseDuration(head),kept=[]
        for(const c of parseSrt(body)){
          if(c.start>=limit)continue
          kept.push({...c,end:Math.min(c.end,limit)})
        }
        if(!kept.length)throw Error('片长范围内没有剩余字幕')
        return toSrt(kept)
      }
    })

  // 8. 清理格式标记
  function cleanSrt(s,merge){
    return toSrt(parseSrt(s).map((c,i)=>{
      const lines=cleanedLines(c.text)
      const text=lines.length?(merge?joinSmart(lines):lines.join('\n')):''
      if(!text)throw Error('第 '+(i+1)+' 条字幕清理后没有文本')
      return {...c,text}
    }))
  }
  add('srt-clean','media','SRT 清理格式标记','清除字幕文本中的 HTML、ASS 样式标签、零宽字符和多余空格，保留时间轴',
    '1\n00:00:01,000 --> 00:00:03,000\n<i>你好，</i>世界\n\n2\n00:00:04,000 --> 00:00:06,000\n{\\an8}第二句  <font color="#ffcc00">重点</font>', {
      '清理文本':s=>cleanSrt(s,false),
      '合并为单行':s=>cleanSrt(s,true)
    })

  // 9. 长句折行
  function toAtoms(line){
    const atoms=[],re=/<[^>]*>|\{\\[^}]*\}/g
    let pending='',last=0,m
    const addText=part=>{
      for(const ch of Array.from(part)){
        atoms.push({ch,pre:pending})
        pending=''
      }
    }
    while((m=re.exec(line))){
      addText(line.slice(last,m.index))
      pending+=m[0]
      last=re.lastIndex
    }
    addText(line.slice(last))
    if(pending){
      if(!atoms.length)return []
      atoms[atoms.length-1].post=pending
    }
    return atoms
  }
  const renderAtoms=atoms=>atoms.map(a=>a.pre+a.ch+(a.post||'')).join('')
  function wrapLine(line,width){
    const atoms=toAtoms(line.trim())
    if(!atoms.length)return []
    const out=[]
    let i=0
    const skipSpace=()=>{
      let lost=''
      while(i<atoms.length&&/\s/.test(atoms[i].ch)){
        lost+=atoms[i].pre+(atoms[i].post||'')
        i++
      }
      if(lost){
        if(i<atoms.length)atoms[i].pre=lost+atoms[i].pre
        else if(out.length)out[out.length-1]+=lost
      }
    }
    while(i<atoms.length){
      skipSpace()
      if(i>=atoms.length)break
      if(atoms.length-i<=width){out.push(renderAtoms(atoms.slice(i)));break}
      let cut=width
      for(let k=width;k>=1;k--){
        if(/\s/.test(atoms[i+k].ch)){cut=k;break}
      }
      if(cut===width&&/[，。！？；：、,.!?;:）】》」』”’]/.test(atoms[i+cut].ch)&&cut>1)cut--
      out.push(renderAtoms(atoms.slice(i,i+cut)).trimEnd())
      i+=cut
    }
    return out.filter(Boolean)
  }
  add('srt-wrap','media','SRT 长句折行','首行输入每行最大字符数（1–200），其余粘贴 SRT；自动为过长文本折行，不改时间轴',
    '8\n1\n00:00:01,000 --> 00:00:04,000\n这是一句比较长的中文字幕用于测试折行效果', {
      '自动折行':s=>{
        const {head,body}=splitHead(s,'每行字符数')
        if(!/^\d+$/.test(head))throw Error('每行字符数必须是 1 到 200 的整数')
        const width=Number(head)
        if(width<1||width>200)throw Error('每行字符数必须是 1 到 200 的整数')
        return toSrt(parseSrt(body).map((c,i)=>{
          const lines=[]
          for(const raw of c.text.split('\n')){
            const line=raw.trim()
            if(line)lines.push(...wrapLine(line,width))
          }
          if(!lines.length)throw Error('第 '+(i+1)+' 条字幕没有可折行的文本')
          return {...c,text:lines.join('\n')}
        }))
      }
    })

  // 10. 字幕统计
  add('srt-stats','media','SRT 字幕统计','统计字幕条数、时间范围、时间跨度、总时长、文本字数、最长单条与平均语速',
    '1\n00:00:01,000 --> 00:00:03,000\n你好，世界\n\n2\n00:00:04,000 --> 00:00:07,500\n这是第二句字幕\n\n3\n00:00:08,000 --> 00:00:10,000\n<i>第三句</i>', {
      '统计':s=>{
        const cues=parseSrt(s)
        let minStart=Infinity,maxEnd=-Infinity,total=0,chars=0,longest=-1,longestNo=1
        cues.forEach((c,i)=>{
          if(c.start<minStart)minStart=c.start
          if(c.end>maxEnd)maxEnd=c.end
          const dur=c.end-c.start
          total+=dur
          if(dur>longest){longest=dur;longestNo=i+1}
          const plain=joinSmart(cleanedLines(c.text)).replace(/\s+/g,'')
          chars+=Array.from(plain).length
        })
        return [
          '字幕条数：'+cues.length,
          '最早开始：'+fmtTime(minStart),
          '最晚结束：'+fmtTime(maxEnd),
          '时间跨度：'+fmtSec(maxEnd-minStart)+' 秒',
          '字幕总时长：'+fmtSec(total)+' 秒',
          '文本字数：'+chars,
          '最长单条：第 '+longestNo+' 条（'+fmtSec(longest)+' 秒）',
          '平均语速：'+(total>0?(chars/(total/1000)).toFixed(2)+' 字/秒':'总时长为 0，无法计算')
        ].join('\n')
      }
    })
})()
