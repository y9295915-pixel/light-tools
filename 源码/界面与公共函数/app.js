const $=s=>document.querySelector(s)
const paths={
 physics:'M5 3h14M9 3v7L3 20h18l-6-10V3M7 14h10',
 astro:'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M6 12Q-6 27 14 15Q28 5 17 9',
 media:'M3 6h5l2-3h4l2 3h5v14H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 ml:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
 life:'M2 11 12 3l10 8M5 9v12h14V9M10 21v-7h4v7',
 office:'M4 3h11l5 5v13H4zM14 3v6h6M8 13h8m-8 4h5',
 eng:'M2 12h4l3-8 5 16 3-8h5',
 matrix:'M7 3H3v18h4M17 3h4v18h-4M8 8h1m6 0h1M8 16h1m6 0h1',
 geo:'M3 20 3 4 21 20Z M3 15h5v5',
 calendar:'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2',
 data:'M3 4h18v16H3zM3 10h18M3 15h18M10 4v16',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
 star:'M12 2 15 8.5 22 9.5 17 14.5 18 22 12 18.5 6 22 7 14.5 2 9.5 9 8.5Z',
 time:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
 moon:'M21 14A9 9 0 0 1 10 3a9.3 9.3 0 1 0 11 11Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 close:'M5 5l14 14M5 19 19 5',search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
 dev:'M7 6l-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
 json:'M9 3Q5 3 5 7v2q0 3-3 3 3 0 3 3v2q0 4 4 4M15 3q4 0 4 4v2q0 3 3 3-3 0-3 3v2q0 4-4 4',
 text:'M4 8V4h16v4M12 4v16m-4 0h8',
 image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
 math:'M4 3h16v18H4zM8 7h8M8 12h.5m3.5 0h.5m3.5 0h.5M8 16h.5m3.5 0h.5m3.5 0h.5',
 unit:'M3 7h18l-4-4M21 17H3l4 4',
 design:'M12 2a10 10 0 0 0 0 20c6 0-2-7 5-7 8 0 5-13-5-13ZM7 11h.5M10 7h.5M15 7h.5M18 11h.5',
 stats:'M4 20V10m8 10V4m8 16v-7',length:'M2 16 16 2l6 6L8 22zM6 12l3 3m1-7 3 3m1-7 3 3',
 temperature:'M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M12 10v8',
 rotate:'M3 4v7h7M3 11a9 9 0 1 1 2 7',ratio:'M2 5h20v14H2zM6 12V9h3m6 6h3v-3',
 resize:'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6M4 4l6 6m4 4 6 6',
}
function icon(key,size=18){return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'}
const cats={grid:'全部',dev:'开发工具',text:'文本处理',image:'图片工具',design:'设计工具',math:'数学计算',unit:'单位换算',data:'数据处理',geo:'几何计算',calendar:'日期时间',eng:'工程计算',matrix:'矩阵向量',physics:'物理计算',astro:'天文计算',media:'摄影视频',ml:'机器学习',life:'生活出行',office:'办公工具'}
for(const key of Object.keys(cats))if(key!=='grid'&&!tools.some(t=>t.cat===key))delete cats[key]
const colors={dev:'#3368ef',text:'#9052df',image:'#099c80',design:'#e5588d',math:'#e58318',unit:'#107fae',data:'#147f67',geo:'#c16217',calendar:'#5655d9',eng:'#bf502f',matrix:'#29779c',physics:'#087f90',astro:'#6447c1',media:'#bb5487',ml:'#2467bc',life:'#177a55',office:'#c05b32'}
const tabs={grid:'工具广场',star:'我的收藏',time:'最近使用'}
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
let tab='grid',cat='grid',view=read('view','grid'),favorites=read('favorites',[]),recent=read('recent',[])
function button(parent,label,html,handler,cls=''){
 const b=document.createElement('button')
 b.setAttribute('aria-label',label);b.title=label;b.innerHTML=html;b.onclick=handler;b.className=cls
 parent.append(b);return b
}
function choices(selector,options,current,select){
 const el=$(selector);el.replaceChildren()
 for(const [k,v] of Object.entries(options)){
  const b=button(el,v,icon(k)+(selector==='#views'?'':v),()=>{select(k);limit=batch;render();el.querySelector('.active').focus({preventScroll:true})},current===k?'active':'')
  b.setAttribute('aria-pressed',current===k)
 }
}
function theme(dark){
 document.body.classList.toggle('dark',dark)
 $('#theme').innerHTML=icon(dark?'sun':'moon',21)
}
theme(read('dark',false))
$('#theme').onclick=()=>{const d=!document.body.classList.contains('dark');theme(d);save('dark',d)}
$('.search i').innerHTML=icon('search',22)
const query=$('#query'),cards=$('#cards'),dialog=$('dialog')
$('.brand').onclick=e=>{e.preventDefault();tab=cat='grid';limit=batch;query.value='';render();window.scrollTo(0,0)}
query.oninput=()=>{limit=batch;render()}
document.addEventListener('keydown',e=>{if(!dialog.open&&e.key==='/'&&document.activeElement!==query){e.preventDefault();query.focus()}})
const priority=['json','compress','count','color','时间戳','length','Base64','stats','date-diff','crop','eng-ohm','mat-product','date-series','bit-ieee754','stock-pallet','corners','trip-fuel','sig-bin','ml-f1','th-heat']
function rank(t){let n=priority.findIndex(x=>x===t.id||t.name.includes(x));return n<0?100:n}
tools.sort((a,b)=>rank(a)-rank(b))
const families={mcd:'多指标决策 综合评价 赋权',poll:'问卷分析 量表 调查',unc:'计量校准 测量不确定度',logic:'数字逻辑 数字电路',rank:'信息检索 推荐系统 排序评测',robot:'机器人 运动学 机械臂',curve:'平面曲线 多边形 折线',edit:'视频剪辑 时间线',met:'气象 天气 气候',bus:'公交 客流 排班',numan:'数值分析 数值计算',shift:'办公排班 生产排程',infer:'统计推断 假设检验',css:'CSS 网页布局',ctrl:'自动控制 控制系统',xf:'平面变换 坐标变换',scope:'望远镜 天文观测',gear:'机械传动',count:'组合计数 数列',hydro:'水力学 明渠',craft:'纸艺 手账',box:'纸箱 包装',audit:'CSV 数据质量 检查',iv:'区间运算',jsonl:'JSONL NDJSON 行数据',queue:'排队论 服务能力 等待时间',gfx:'计算机图形学 渲染 GPU',event:'活动 会议筹备',fdm:'3D打印 三维打印 耗材',ops:'产品运营 用户增长',bike:'自行车 骑行',section:'材料力学 截面',train:'深度学习 训练 推理',cmp:'文字比对 文本比较',recon:'Excel 双表 比对 TSV',path:'文件 路径 清单',prt:'印刷 排版',wood:'木作 家具 木工',graph:'图论 网络结构',qc:'制造 质量统计 质量控制',cx:'复数',sport:'体育 赛事 联赛',brew:'咖啡 茶饮 冲煮',ac:'声学',anim:'动画',edu:'教学 考务',pm:'项目管理 迭代',map:'地图 测量',sew:'缝纫 布料 编织',srt:'字幕 SRT',poly:'多项式',ts:'时间序列',md:'Markdown',tbl:'CSV',sig:'信号处理',mach:'机械加工',fl:'流体力学',th:'热学',opt:'光学',home:'装修',trip:'出行',comp:'计算机',ml:'机器学习',cam:'摄影',bake:'烘焙 配方',stock:'仓储 物流',garden:'园艺 种植',uc:'Unicode',sheet:'Excel',bit:'位运算'}
Object.assign(families,{
 barcodes:'条码 条形码 商品编号',
 timetable:'铁路 航班 时刻表',moving:'搬家 家庭物品',library:'图书馆 阅读 借还',tabletop:'桌游 骰子 抽牌',
 solar:'太阳能 光伏 日照 家庭用电',
 fixtures:'模拟数据 测试数据',mailtext:'邮件整理 电子邮件',
 configs:'配置文件 环境变量',
 motoring:'汽车 行车记录 油耗 车辆能耗',
 pantry:'家庭备餐 采购 食材',knitting:'针织 棒针 钩织 毛线',corpus:'中文语料 词表',bib:'文献管理 参考文献 引用',
 audio:'录音 音频制作 混音',stage:'舞台 演出',sqltext:'SQL 数据库',schema:'数据结构 JSON Schema',
 running:'运动成绩 跑步 游泳',ball:'球赛 计分',lodging:'酒店 民宿 住宿',retail:'零售 门店',
 palette:'配色 色板 色彩',vectorart:'SVG 矢量设计',regression:'回归分析 拟合',cluster:'聚类 数据预处理',
 circuits:'模拟电路 电子',comms:'通信原理',roster:'名单管理',grading:'教学评估 成绩分析',
 terrain:'GIS 地形 栅格',tracks:'GPS 轨迹',layout:'家居 收纳',tiling:'装修 铺贴',
 perf:'软件性能 压测',logs:'日志分析',markov:'马尔可夫 随机过程',distributions:'概率分布',
 publishing:'图书出版 校对',localization:'本地化 翻译 i18n',pottery:'陶艺 陶瓷',beads:'串珠 拼豆',
 vibration:'振动 波动',electromag:'电磁学',calendarlist:'日程 日历 ICS',contacts:'通讯录 联系人 vCard',release:'发布 版本管理'
})
const displayName=t=>(/^(md|tbl)-/.test(t.id)?family(t)+' · ':'')+t.name
const family=t=>families[t.id.split('-')[0]]||''
const searchText=new Map(tools.map(t=>[t,[t.name,t.desc,t.id,family(t),cats[t.cat],...Object.keys(t.actions)].join(' ').toLowerCase()]))
const batch=48
let limit=batch
const more=$('#more')
more.onclick=()=>{
 const first=cards.children.length
 limit+=batch
 render(first)
 cards.children[first]?.querySelector('.open').focus({preventScroll:true})
}
function render(offset=0){
 choices('nav',tabs,tab,k=>{tab=k;cat='grid';query.value=''})
 choices('#cats',cats,cat,k=>cat=k)
 choices('#views',{grid:'网格视图',list:'列表视图'},view,k=>{view=k;save('view',k)})
 const term=query.value.trim().toLowerCase()
 const words=term.split(/\s+/)
 const list=(tab==='time'?recent.map(id=>tools.find(t=>t.id===id)).filter(Boolean):tools).filter(t=>
 (tab!=='star'||favorites.includes(t.id))&&(cat==='grid'||t.cat===cat)&&words.every(word=>searchText.get(t).includes(word)))
 $('main h2').textContent=term?'搜索结果':tab!=='grid'?tabs[tab]:cat==='grid'?'全部工具':cats[cat]
 $('#total').textContent=list.length+' 个工具'
 if(!offset){cards.className=view;cards.replaceChildren()}
 if(!list.length)cards.innerHTML='<p class="empty">'+(term||cat!=='grid'?'没有匹配的工具，试试其他关键词或分类':tab==='star'?'点击工具右上角的星标，即可收藏':'打开过的工具会出现在这里')+'</p>'
 more.hidden=list.length<=limit
 more.textContent='加载更多（已显示 '+Math.min(limit,list.length)+' / '+list.length+'）'
 for(const t of list.slice(offset,limit)){
  const article=document.createElement('article'),color=colors[t.cat]
  const key=paths[t.id]?t.id:t.name.includes('时间戳')?'time':t.cat
  const open=button(article,displayName(t),'<i style="color:'+color+';background:'+color+'18">'+icon(key,26)+'</i><b></b><small></small>',()=>location.hash=t.id,'open')
  open.querySelector('b').textContent=displayName(t)
  open.querySelector('small').textContent=t.desc
  const active=favorites.includes(t.id)
  const star=button(article,(active?'取消收藏':'收藏')+t.name,icon('star',19),()=>{
   favorites=active?favorites.filter(id=>id!==t.id):[...favorites,t.id];save('favorites',favorites)
   const index=[...cards.children].indexOf(article);render();cards.children[index]?.querySelector('.star').focus({preventScroll:true})
  },active?'star active':'star')
  star.setAttribute('aria-pressed',active)
  cards.append(article)
 }
}
const input=$('#input'),output=$('#output'),file=$('#file'),result=$('#result'),download=$('#save'),err=$('#err')
let version=0
function reset(){
 version++;$('#swatches').replaceChildren();err.textContent='';output.value='';$('#copy').textContent='复制结果'
 if(result.src)URL.revokeObjectURL(result.src)
 result.removeAttribute('src');result.hidden=download.hidden=true
}
file.onchange=input.oninput=reset
$('#clear').onclick=()=>{reset();file.value=input.value='';input.focus()}
$('#copy').onclick=async()=>{
 if(!output.value)return
 try{await navigator.clipboard.writeText(output.value);$('#copy').textContent='已复制'}
 catch{output.select();err.textContent='请按 Ctrl+C 或使用系统菜单复制'}
}
$('#close').innerHTML=icon('close')
$('#close').onclick=()=>dialog.close()
dialog.onclose=()=>{reset();history.replaceState(null,'',location.href.split('#')[0]);if(tab==='time')render()}
function route(){
 const t=tools.find(t=>t.id===location.hash.slice(1))
 if(!t){dialog.close();return}
 reset();input.value=file.value=''
 recent=[t.id,...recent.filter(id=>id!==t.id)].slice(0,30);save('recent',recent)
 output.style.fontFamily=t.id==='date-month'?'monospace':'';$('#title').textContent=displayName(t);$('#desc').textContent=t.desc
 const image=t.cat==='image'
 for(const el of [input,output,$('#sample'),$('#copy'),$('label[for=output]')])el.hidden=image
 file.hidden=!image
 $('label[for=input],label[for=file]').htmlFor=image?'file':'input'
 $('#fields label').textContent=image?'选择图片':'输入内容'
 input.placeholder='例如：'+(t.sample??'')
 $('#sample').onclick=()=>{reset();input.value=t.sample}
 const actions=$('#actions');actions.replaceChildren()
 for(const [label,fn] of Object.entries(t.actions))button(actions,label,label,async()=>{
  reset();const run=version
  try{
   if(!image&&!input.value)throw Error('请先输入内容或填入示例')
   const value=await fn(image?file.files[0]:input.value)
   if(run!==version)return
   if(!image){
    output.value=value
    if(t.cat==='design'){
      const hex=/#(?:[a-f\d]{6}|[a-f\d]{3})\b/gi
      const swatches=value.match(hex)||input.value.match(hex)||[]
      for(const color of swatches.slice(0,64)){
        const swatch=document.createElement('span')
        swatch.title=swatch.style.backgroundColor=color
        $('#swatches').append(swatch)
      }
    }
    return
   }
   result.src=download.href=URL.createObjectURL(value)
   download.download=t.id+'.'+value.type.split('/')[1]
   download.textContent='下载图片（'+(value.size/1024).toFixed(1)+' KB）'
   result.hidden=download.hidden=false
  }catch(e){if(run===version)err.textContent=e instanceof DOMException?'图片读取失败，请检查文件格式和尺寸':e.message}
 })
 dialog.setAttribute('aria-labelledby','title');dialog.showModal()
}
window.onhashchange=route
render();route()
