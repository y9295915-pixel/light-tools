const assert = require('node:assert/strict')
const fs = require('node:fs'),vm=require('node:vm')
global.tools=[]
for(const [,src] of fs.readFileSync('index.html','utf8').matchAll(/<script src="([^"]+\.js)"/g)){
  if(!src.endsWith('/app.js'))vm.runInThisContext(fs.readFileSync(src,'utf8'),{filename:src})
}
const byId=Object.fromEntries(tools.map(t=>[t.id,t]))
assert.equal(Object.keys(byId).length,tools.length)
assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
function run(id,s,index=0){return Object.values(byId[id].actions)[index](s)}
for(const t of tools){
  assert(t.name&&t.desc&&Object.keys(t.actions).length)
  if(t.cat!=='image'){
    const result=run(t.id,t.sample)
    assert.equal(typeof result,'string',t.id)
    assert(result.trim()&&!/NaN|Infinity|undefined/.test(result),t.id)
  }
  if(t.cat==='unit')for(const fn of Object.values(t.actions)){
    assert.throws(()=>fn('123abc'))
    assert.throws(()=>fn(''))
    assert(!/NaN|Infinity/.test(fn('0')))
  }
}
assert.match(run('temperature','0'),/32/)
assert.throws(()=>run('temperature','-274'))
assert.match(run('base-convert','9007199254740993,10,16'),/20000000000001/)
assert.throws(()=>run('base-convert','2,2,10'))
assert.match(run('stats','1,2,3'),/0\.81649/)
assert.match(run('gcd-lcm','12,18'),/6.*36/)
assert.equal(run('contrast','#fff #000').slice(0,5),'21.00')
assert.equal(run('ratio','1920x1080'),'16 : 9')
assert.equal(run('color','rgb(0, 255, 0)',1),'#00FF00')
const sample='name,value\n"你,好","a""b\nc"'
assert.equal(run('jsoncsv',run('csv',sample)),sample)
assert.throws(()=>run('csv','a,a\n1,2'))
for(const id of ['url','base64','unicode','html']){
 const s='中文 😄 "<&>'
 assert.equal(run(id,run(id,s),1),s)
}
assert.throws(()=>run('json','{]'))
assert.equal(run('timestamp','86400000',1),'1970-01-02 00:00:00.000')
assert.equal(run('timestamp','1970-01-01 08:00:00+08:00',2),'0')
assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
assert.equal(run('date-offset','2024-03-01,-1'),'2024-02-29')
assert.throws(()=>run('date-weekday','2023-02-29'))
assert.equal(run('date-week','2021-01-01'),'2020-W53')
assert.equal(run('date-working','2024-03-01,2024-03-04'),'2 天')
assert.equal(run('date-duration','25:01:01'),'90061 秒')
assert.equal(run('reverse','A👩‍💻'),'👩‍💻A')
assert.equal(run('dedup','a\na\nb'),'a\nb')
assert.equal(run('width',run('width','a b!',1)),'a b!')
assert.match(run('u-angle','-180'),/rad.*-3\.14159/)
assert.match(run('u-data-rate','8',2),/MB\/s.*：1$/)
assert.match(run('u-volume','1',1),/mL.*：1000/)
assert.match(run('u-energy','1',4),/J.*：3600000/)
assert.match(run('u-pressure','1',3),/Pa.*：101325/)
assert.match(run('geo-triangle','3,4,5'),/面积：6$/)
assert.throws(()=>run('geo-triangle','1,2,3'))
assert.throws(()=>run('geo-point-line','1,2,3,4,3,4'))
assert.equal(run('mat-det','0 1\n1 0'),'-1')
assert.equal(run('mat-inverse','1 2\n3 4'),'-2\t1\n1.5\t-0.5')
assert.throws(()=>run('mat-inverse','2 2\n1 1'))
assert.equal(run('mat-product','1 2 3\n\n1\n2\n3'),'14')
assert.throws(()=>run('mat-product','1 2\n\n1 2'))
assert.equal(run('vec-cross','1 0 0\n0 1 0'),'0\t0\t1')
assert.throws(()=>run('vec-angle','0 0\n1 0'))
assert.match(run('eng-ohm','12,4'),/3 A$/)
assert.throws(()=>run('eng-pwm','120,100'))
assert.throws(()=>run('eng-divider','1,0,0'))
assert.match(run('eng-samples','48000,10,2,16'),/1920000 字节/)
assert.match(run('ana-pearson','1,3\n2,2\n3,1'),/：-1$/)
assert.throws(()=>run('ana-pearson','1,1\n1,2'))
assert.match(run('ana-percentile','50\n1\n2\n3\n4'),/：2\.5$/)
assert.match(run('ana-rmse','1,4\n0,4'),/3\.53553/)
assert.equal(run('set-intersect','a\na\nb\n\na\nc'),'a')
assert.throws(()=>run('set-zip','a\nb\n\nc'))
assert.throws(()=>run('set-union','a'))
assert.match(run('mech-kinetic','2,3'),/9 J$/)
assert.throws(()=>run('mech-centripetal','5,0'))
assert.match(run('mech-work','-3,4'),/-12 J$/)
assert.match(run('ds-rem','24,16'),/1\.5rem$/)
assert.match(run('ds-grid','1200,12,24'),/78px$/)
assert.throws(()=>run('ds-ppi','100,100,0'))
assert.equal(run('dev-utf8hex',run('dev-utf8hex','A中文 👩‍💻'),1),'A中文 👩‍💻')
assert.throws(()=>run('dev-utf8hex','ff',1))
assert.deepEqual(JSON.parse(run('dev-query','tag=a&tag=b')),{tag:['a','b']})
assert.deepEqual(JSON.parse(run('dev-jsonl','{"x":1}\n{"x":2}')),[{x:1},{x:2}])
assert.equal(run('dev-case','margin-top'),'marginTop')
assert.match(run('prob-binomial','10,0.5,3'),/0\.1171875$/)
assert.match(run('prob-entropy','0.5,0.5'),/= 1 比特/)
assert.throws(()=>run('prob-normal','1,0,2'))
assert.throws(()=>run('prob-bayes','1.1,0.2,0.3'))
assert.throws(()=>run('dev-utf8hex','\uD800'))
assert.equal(run('clr-invert','#000'),'#FFFFFF')
assert.equal(run('clr-hsl-to-hex','210,50%,40%'),'#336699')
assert.equal(run('clr-mix','#ff0000,#0000ff,50'),'#800080')
assert.throws(()=>run('clr-gradient','#fff,#000,9999999'))
assert.match(run('trip-fuel','400,30'),/^7.5 L/)
assert.equal(run('ml-brier','1,0.8'),'0.04')
assert.equal(run('ml-f1','10,2,3'),'0.8')
assert.throws(()=>run('ml-brier','1,1.5'))
assert.throws(()=>run('th-heat','1,,2'))
assert.equal(run('th-heat','2，4200，5'),'42000 J')
assert.equal(run('astro-v','100,4'),'5 km/s')
assert.equal(run('opt-lens-image','10,30'),'15 cm')
assert.throws(()=>run('opt-lens-image','10,10'))
assert.equal(run('fl-re','1000,1,0.1,0.001'),'100000')
assert.equal(run('ag-line-slope','1,2,4,8'),'2')
assert.match(run('mach-rpm','100,20'),/1591\.549/)
assert.equal(run('sig-nyq','1000'),'500 Hz')
assert.equal(run('comp-cpi','2000,1000'),'2')
assert.equal(run('off-page','93,10'),'10 页')
assert.equal(run('home-tile','10,60,60'),'28 片')
assert.equal(run('trip-fuel-cost','400,7.5,8'),'240 元')
assert.match(run('solid-torus','4,1'),/78\.95683/)
assert.throws(()=>run('solid-torus','1,1'))
assert.equal(run('tbl-head','1\n名,值\n"甲,乙",1\n丙,2'),'名,值\n"甲,乙",1')
assert.match(run('tbl-groupsum','类别,数\n类别,数\n甲,2\n甲,4'),/甲,6,2,3/)
assert.throws(()=>run('tbl-groupsum','类别,数\n类别,数\n甲,abc'))
assert.equal(run('md-task','- [x] 一\n- [ ] 二'),'一\n二')
assert.equal(run('md-link','[资料](https://example.org)'),'资料')
assert.equal(run('stock-pallet','241,40'),'7 托')
assert.throws(()=>run('stock-pallet','10,0'))
assert.equal(run('date-monthshift','2024-01-31,1'),'2024-02-29')
assert.equal(run('date-fromordinal','2024,60'),'2024-02-29')
assert.throws(()=>run('date-fromordinal','2023,366'))
assert.match(run('date-quarter','2026-12-31'),/2026-10-01 至 2026-12-31/)
assert.throws(()=>run('date-series','2000-01-01,2026-01-01,1'))
assert(tools.filter(t=>t.id.startsWith('stock-')).every(t=>t.cat==='office'))
assert.match(run('bit-popcount','0xffffffffffffffff'),/置位数：64/)
assert.match(run('bit-ieee754','1,32'),/0x3F800000/)
assert.match(run('bit-shl','1,31'),/2147483648/)
assert.throws(()=>run('bit-shl','1,32'))
assert.equal(run('uc-script','aはアー字',3),'はアー')
assert.equal(run('uc-codepoint','U+1F600',2),'😀')
assert.throws(()=>run('uc-codepoint','U+D800',2))
assert.equal(run('uc-emoji','hi👩‍💻'),'👩‍💻')
assert.equal(run('json-pointer','/a~1b/0\n{"a/b":[42]}'),'42')
assert.throws(()=>run('json-pointer','/__proto__\n{}'))
assert.throws(()=>run('json-pairs','[["a",1],["a",2]]',1))
assert.equal(run('json-prune','{"ok":false,"x":null}'),'{\n  "ok": false\n}')
assert.match(run('cam-dof','35,8,0.03,10'),/无穷远/)
assert.equal(run('cam-ev','4,0.0625'),'8 EV')
assert.equal(run('date-excel','1900-03-01'),'61')
assert.throws(()=>run('date-excel','60'))
assert.equal(run('date-clockshift','00:10,-20'),'23:50（-1 天）')
assert.equal(run('date-angle','03:30'),'75°')
assert.equal(run('date-clock12','12:00 AM'),'00:00')
assert.equal(run('date-sum','22:10:59\n02:49:01'),'25:00:00')
assert.equal(run('date-nth','2024-02,5,4'),'2024-02-29')
assert.match(run('date-zones','2026-01-01 00:00\nAsia/Shanghai'),/08:00/)
const tablesPair='ID\tA\tB\n01\t1\t2\n\nID\tB\tA\n01\t2\t3\n02\t4\t5'
assert.match(run('bus-headway', '360,25'),/^15 min$/)
assert.match(run('bus-trip-count', '360,15'),/^25 班$/)
assert.match(run('bus-cycle-time', '45,10'),/^110 min$/)
assert.match(run('bus-fleet', '110,15'),/^8 辆$/)
assert.match(run('bus-route-speed', '18,45'),/^24 km\/h$/)
assert.match(run('bus-next-bus', '421,360,1380,15'),/^下一班 07:15，候车 14 min$/)
assert.match(run('bus-next-bus','1378,360,1382,17'),/23:00，候车 2 min/)
assert.match(run('bus-next-bus','1381,360,1382,17'),/23:02，候车 1 min/)
assert.match(run('bus-next-bus', '1390,360,1380,15'),/^今日末班已过/)
assert.match(run('bus-kth-time', '360,15,9'),/^第 9 班 08:00 发车$/)
assert.match(run('bus-hour-capacity', '10,80'),/^6 班\/h，运力 480 人\/h$/)
assert.match(run('bus-load-factor', '72,80'),/^90 %$/)
assert.match(run('bus-load-factor', '100,80'),/^125 %$/)
assert.match(run('bus-passenger-km', '12000,8.5'),/^102000 人·km$/)
assert.match(run('bus-avg-ride', '102000,12000'),/^8\.5 km\/人次$/)
assert.match(run('bus-avg-per-trip', '9600,120'),/^80 人次\/班$/)
assert.match(run('bus-hour-demand', '10,80,90'),/^432 人\/h$/)
assert.match(run('bus-arrivals-per-trip', '600,10'),/^100 人\/班$/)
assert.match(run('bus-avg-wait', '15'),/^平均候车 7\.5 min，最长候车 15 min$/)
assert.match(run('bus-share', '180000,1000000'),/^18 %$/)
assert.match(run('bus-flow-share', '90,1500'),/^6 %$/)
assert.match(run('bus-people-share', '4800,12000'),/^40 %$/)
assert.match(run('bus-phf', '30,10'),/^0\.75$/)
assert.match(run('bus-fleet-density', '20,16'),/^1\.25 辆\/km$/)
assert.throws(()=>run('bus-headway', '360,1'),/班次数/)
assert.throws(()=>run('bus-headway', '0,10'),/首末班跨度/)
assert.throws(()=>run('bus-trip-count', '360,0'),/发车间隔/)
assert.throws(()=>run('bus-cycle-time', '45,-1'),/终点站停站/)
assert.match(run('bus-fleet', '110,10.5'),/^11 辆$/)
assert.throws(()=>run('bus-fleet', '0,15'),/周转时间/)
assert.throws(()=>run('bus-route-speed', '0,45'),/线路长度/)
assert.throws(()=>run('bus-next-bus', '435,360,1441,15'),/末班时刻/)
assert.throws(()=>run('bus-next-bus', '420,1380,360,15'),/首班时刻须早于末班时刻/)
assert.throws(()=>run('bus-next-bus', '1440,360,1380,15'),/当前时刻/)
assert.throws(()=>run('bus-kth-time', '1380,40,3'),/超出当日/)
assert.throws(()=>run('bus-kth-time', '360,15,1.5'),/班次序号/)
assert.throws(()=>run('bus-hour-capacity', '10,0'),/单车定员/)
assert.throws(()=>run('bus-load-factor', '-1,80'),/实际载客/)
assert.throws(()=>run('bus-passenger-km', '12000,501'),/平均乘距/)
assert.throws(()=>run('bus-avg-ride', '102000,0'),/载客人次/)
assert.throws(()=>run('bus-avg-per-trip', '9600,0'),/日班次/)
assert.throws(()=>run('bus-hour-demand', '10,80,301'),/满载率/)
assert.throws(()=>run('bus-arrivals-per-trip', '600,721'),/发车间隔/)
assert.throws(()=>run('bus-avg-wait', '0'),/发车间隔/)
assert.throws(()=>run('bus-share', '1200000,1000000'),/公交出行量不能大于总量/)
assert.throws(()=>run('bus-flow-share', '90,0'),/总车流量/)
assert.throws(()=>run('bus-people-share', '4800,0'),/道路总客流/)
assert.throws(()=>run('bus-phf', '40,9'),/不能小于/)
assert.throws(()=>run('bus-fleet-density', '20,201'),/线路长度/)
assert.match(run('edit-df-timecode', '1800,29.97'),/^00:01:00;02（29\.97 fps）$/)
assert.match(run('edit-df-timecode', '1798,29.97'),/^00:00:59;28/)
assert.match(run('edit-df-timecode', '1799,29.97'),/^00:00:59;29/)
assert.match(run('edit-df-timecode', '17982,29.97'),/^00:10:00;00/)
assert.match(run('edit-df-timecode', '2589407,29.97'),/^23:59:59;29/)
assert.match(run('edit-df-timecode', '3600,59.94'),/^00:01:00;04（59\.94 fps）$/)
assert.match(run('edit-df-frames', '0,1,0,2,29.97'),/^1800 帧.*60\.06 s/)
assert.match(run('edit-df-frames', '0,10,0,0,29.97'),/^17982 帧/)
assert.match(run('edit-df-frames', '0,1,0,4,59.94'),/^3600 帧/)
assert.match(run('edit-df-frames', '0,10,0,0,59.94'),/^35964 帧/)
assert.match(run('edit-timeline-total', '4,5,3,0.5'),/^18\.5 s（00:00:18\.500）$/)
assert.match(run('edit-speed-duration', '10,2'),/^5 s（2× 变速，时长缩短 50%）$/)
assert.match(run('edit-speed-duration', '10,0.5'),/^20 s（0\.5× 变速，时长增加 100%）$/)
assert.match(run('edit-speed-match', '10,5'),/^2×（速度 200%，加速）$/)
assert.match(run('edit-speed-ramp', '10,1,2'),/^6\.931 s（平均 1\.443×，1×→2×）$/)
assert.match(run('edit-speed-ramp', '10,2,2'),/^5 s（平均 2×，2×→2×）$/)
assert.match(run('edit-transition-handles', '0.5,24'),/^12 帧（前后各 6 帧）$/)
assert.match(run('edit-transition-handles', '0.1,25'),/^3 帧（前后各 1\.5 帧；总帧为奇数/)
assert.match(run('edit-storyboard-split', '180,10,20,24'),/^8\.5 s\/镜（约 204 帧\/镜，共 20 镜）$/)
assert.match(run('edit-storyboard-coverage', '210,180'),/^116\.67%（超出 30 s）$/)
assert.match(run('edit-storyboard-coverage', '180,180'),/^100%/)
assert.match(run('edit-cut-rate', '180,36'),/^5 s\/镜（每分钟约 12 个镜头）$/)
assert.match(run('edit-proxy-scale', '3840,2160,50'),/^1920×1080 px（宽高取偶数，像素数为原片 25%）$/)
assert.match(run('edit-proxy-savings', '120,100,10'),/^源 90 GB → 代理 9 GB，节省 81 GB（90%）$/)
assert.match(run('edit-bitrate-target', '100,60,192'),/^视频码率 13141\.3 kbps（总码率 13333\.3 kbps ≈ 13\.333 Mbps）$/)
assert.match(run('edit-bitrate-savings', '10,50,25'),/^转码后 5 GB，节省 5 GB（50%）$/)
assert.match(run('edit-export-time', '30,2'),/^15 分钟（00:15:00，按 2× 实时速度）$/)
assert.match(run('edit-audio-offset', '100,24,48'),/^2\.4 帧 \/ 4800 个采样点/)
assert.match(run('edit-audio-offset', '-100,25,48'),/^-2\.5 帧 \/ -4800 个采样点/)
assert.match(run('edit-audio-drift', '60,10,48'),/^36 ms \/ 1728 个采样点（音频累计延后）$/)
assert.match(run('edit-audio-drift', '60,-10,48'),/^-36 ms \/ -1728 个采样点（音频累计超前）$/)
assert.match(run('edit-trim-ratio', '120,3'),/^40:1（素材选用率 2\.5%，剪掉 97\.5%）$/)
assert.match(run('edit-aspect-fit', '1920,1080,1440,1080'),/^适配 1440×810 px，上下各 135 px 黑边（占目标面积 75%）$/)
assert.match(run('edit-aspect-fit', '1920,1080,1080,1920'),/^适配 1080×607\.5 px，上下各 656\.25 px 黑边/)
assert.match(run('edit-aspect-fit', '1080,1920,1920,1080'),/^适配 607\.5×1080 px，左右各 656\.25 px 黑边/)
assert.match(run('edit-aspect-fit', '1920,1080,1920,1080'),/无黑边.*100%/)
assert.match(run('edit-fade-margin', '8,0.5,1'),/^中间满音量 6\.5 s（淡入淡出合计 1\.5 s，占片段 18\.75%）$/)
assert.match(run('edit-fade-margin', '2,1,1'),/^无满音量区间/)
assert.throws(()=>run('edit-timeline-total', '4,5,4,0.5'))
assert.throws(()=>run('edit-timeline-total', '4,5,3,6'))
assert.throws(()=>run('edit-timeline-total', '0,5,0,0'))
assert.throws(()=>run('edit-df-timecode', '1800,30'))
assert.throws(()=>run('edit-df-timecode', '2589408,29.97'))
assert.throws(()=>run('edit-df-timecode', '1800.5,29.97'))
assert.throws(()=>run('edit-df-frames', '0,1,0,1,29.97'))
assert.throws(()=>run('edit-df-frames', '0,1,0,3,59.94'))
assert.throws(()=>run('edit-df-frames', '24,0,0,0,29.97'))
assert.throws(()=>run('edit-df-frames', '0,1,0,2,25'))
assert.throws(()=>run('edit-speed-duration', '10,0'))
assert.throws(()=>run('edit-speed-duration', '10,25'))
assert.throws(()=>run('edit-speed-duration', '0,2'))
assert.throws(()=>run('edit-speed-match', '10,0'))
assert.throws(()=>run('edit-speed-match', '10,0.1'))
assert.throws(()=>run('edit-speed-ramp', '10,0.01,2'))
assert.throws(()=>run('edit-speed-ramp', '10,1,25'))
assert.throws(()=>run('edit-transition-handles', '0.02,24'))
assert.throws(()=>run('edit-transition-handles', '1,0'))
assert.throws(()=>run('edit-storyboard-split', '180,180,20,24'))
assert.throws(()=>run('edit-storyboard-split', '180,10,20.5,24'))
assert.throws(()=>run('edit-storyboard-split', '180,10,20,0'))
assert.throws(()=>run('edit-storyboard-coverage', '0,180'))
assert.throws(()=>run('edit-storyboard-coverage', '180,0'))
assert.throws(()=>run('edit-cut-rate', '180,0'))
assert.throws(()=>run('edit-cut-rate', '180,1.5'))
assert.throws(()=>run('edit-proxy-scale', '3840,2160,101'))
assert.throws(()=>run('edit-proxy-scale', '3840,2160,0'))
assert.throws(()=>run('edit-proxy-scale', '100.5,100,50'))
assert.throws(()=>run('edit-proxy-savings', '120,10,10'))
assert.throws(()=>run('edit-proxy-savings', '120,10,12'))
assert.throws(()=>run('edit-proxy-savings', '0,100,10'))
assert.throws(()=>run('edit-bitrate-target', '1,60,192'))
assert.throws(()=>run('edit-bitrate-target', '100,60,2000'))
assert.throws(()=>run('edit-bitrate-target', '100,0,192'))
assert.throws(()=>run('edit-bitrate-savings', '10,50,50'))
assert.throws(()=>run('edit-bitrate-savings', '10,50,60'))
assert.throws(()=>run('edit-bitrate-savings', '0,50,25'))
assert.throws(()=>run('edit-export-time', '30,0'))
assert.throws(()=>run('edit-export-time', '30,0.001'))
assert.throws(()=>run('edit-audio-offset', '6000,24,48'))
assert.throws(()=>run('edit-audio-offset', '100,0,48'))
assert.throws(()=>run('edit-audio-drift', '0.01,10,48'))
assert.throws(()=>run('edit-audio-drift', '60,2000,48'))
assert.throws(()=>run('edit-audio-drift', '60,10,0'))
assert.throws(()=>run('edit-trim-ratio', '120,180'))
assert.throws(()=>run('edit-trim-ratio', '0,3'))
assert.throws(()=>run('edit-aspect-fit', '1920,1080,0,1080'))
assert.throws(()=>run('edit-aspect-fit', '1920.5,1080,1440,1080'))
assert.throws(()=>run('edit-aspect-fit', '1920,1080,30000,1080'))
assert.throws(()=>run('edit-fade-margin', '8,5,4'))
assert.throws(()=>run('edit-fade-margin', '8,-1,1'))
assert.throws(()=>run('edit-fade-margin', '8,9,0'))
{
    const expect=(id,input,want)=>assert.equal(run(id,input),want,id)
    const expectThrow=(id,input,re)=>assert.throws(()=>run(id,input),re)
    // 多边形
    expect('curve-poly-area', '0,0 4,0 4,3 0,3', '面积：12，周长：14');
    expect('curve-poly-area', '0,0 4,0 4,3 0,3 0,0', '面积：12，周长：14');
    expect('curve-poly-area', '0,0 1,0 1,1', '面积：0.5，周长：3.41421356237');
    expect('curve-poly-orient', '0,0 4,0 4,3 0,3', '绕向：逆时针，有向面积：12');
    expect('curve-poly-orient', '0,0 0,3 4,3 4,0', '绕向：顺时针，有向面积：-12');
    expect('curve-poly-orient', '0,0 1,1 2,2', '绕向：退化，有向面积：0');
    expect('curve-poly-centroid', '0,0 4,0 4,3 0,3', '重心 x：2，重心 y：1.5，面积：12');
    expect('curve-poly-centroid', '0,0 3,0 0,3', '重心 x：1，重心 y：1，面积：4.5');
    expectThrow('curve-poly-centroid', '0,0 1,1 2,2', /无定义/);
    expect('curve-poly-bbox', '1,-2 5,4 -3,0', 'x：-3 ~ 5，y：-2 ~ 4，宽：8，高：6');
    expect('curve-poly-reverse', '0,0 4,0 4,3 0,3', '0,0 0,3 4,3 4,0');
    expect('curve-poly-reverse', '0,0 1,0 0,1 0,0', '0,0 0,1 1,0');
    expect('curve-poly-hull', '0,0 4,0 4,3 0,3 2,1.5', '凸包顶点：0,0 4,0 4,3 0,3，顶点数：4，凸包面积：12');
    expect('curve-poly-hull', '0,0 1,0 2,0', '凸包顶点：0,0 2,0，顶点数：2，凸包面积：0');
    expect('curve-poly-contain', '0,0 4,0 4,3 0,3 | 2,1', '位置：内部');
    expect('curve-poly-contain', '0,0 4,0 4,3 0,3 | 4,1.5', '位置：边上');
    expect('curve-poly-contain', '0,0 4,0 4,3 0,3 | 5,1', '位置：外部');
    expect('curve-poly-contain', '0,0 4,0 4,4 2,2 0,4 | 2,3', '位置：外部');
    expect('curve-poly-contain', '0,0 4,0 4,4 2,2 0,4 | 2,1', '位置：内部');
    expect('curve-poly-simplify', '0,0 2,0 4,0 4,3 0,3 | 0.1', '简化后 4 点：0,0 4,0 4,3 0,3');
    expect('curve-poly-simplify', '0,0 2,0 4,0 2,3 | 0', '简化后 3 点：0,0 4,0 2,3');
    expectThrow('curve-poly-simplify', '0,0 4,0 4,3 0,3 | 10', /不足 3 个顶点/);
    expectThrow('curve-poly-simplify', '0,0 4,0 4,3 0,3 | -1', /不能为负数/);
    expect('curve-poly-resample', '0,0 4,0 4,4 0,4 | 8', '重采样 8 点：0,0 2,0 4,0 4,2 4,4 2,4 0,4 0,2');
    expect('curve-poly-resample', '0,0 4,0 4,4 0,4 | 4', '重采样 4 点：0,0 4,0 4,4 0,4');
    expectThrow('curve-poly-resample', '0,0 4,0 4,4 0,4 | 2', /3 到 2000/);
    expectThrow('curve-poly-resample', '0,0 4,0 4,4 0,4 | 8.5', /整数/);

    // 折线
    expect('curve-line-length', '0,0 3,0 3,4', '长度：7，段数：2');
    expect('curve-line-length', '0,0 1,0 2,0 3,0', '长度：3，段数：3');
    expect('curve-line-simplify', '0,0 1,0.1 2,-0.05 3,0 | 0.2', '简化后 2 点：0,0 3,0');
    expect('curve-line-simplify', '0,0 1,0 2,0 2,2 | 0', '简化后 3 点：0,0 2,0 2,2');
    expect('curve-line-resample', '0,0 3,0 3,4 | 5', '重采样 5 点：0,0 1.75,0 3,0.5 3,2.25 3,4');
    expect('curve-line-resample', '0,0 3,0 3,4 | 2', '重采样 2 点：0,0 3,4');
    expectThrow('curve-line-resample', '0,0 3,0 3,4 | 1', /2 到 2000/);
    expect('curve-line-at', '0,0 3,0 3,4 | 5.25', '点：3,2.25，距起点：5.25');
    expect('curve-line-at', '0,0 3,0 3,0 3,4 | 3.5', '点：3,0.5，距起点：3.5');
    expect('curve-line-at', '0,0 3,0 3,4 | 0', '点：0,0，距起点：0');
    expect('curve-line-at', '0,0 3,0 3,4 | 7', '点：3,4，距起点：7');
    expectThrow('curve-line-at', '0,0 3,0 3,4 | 7.1', /超出折线总长 7/);
    expectThrow('curve-line-at', '0,0 3,0 3,4 | -1', /不能为负数/);
    expect('curve-line-turn', '0,0 2,0 2,2 0,2', '净转角：180°，累计转角：180°');
    expect('curve-line-turn', '0,0 1,0 1,1 2,1', '净转角：0°，累计转角：180°');
    expect('curve-line-turn', '0,0 2,0 2,-2 0,-2', '净转角：-180°，累计转角：180°');
    expect('curve-line-turn', '0,0 1,1', '净转角：0°，累计转角：0°');
    expectThrow('curve-line-turn', '0,0 0,0 1,0', /重合/);

    // 曲线
    expect('curve-bezier-quad', '0,0,0,4,4,4,0.5', 'x：1，y：3');
    expect('curve-bezier-quad', '1,2,3,4,5,2,0', 'x：1，y：2');
    expect('curve-bezier-quad', '1,2,3,4,5,2,1', 'x：5，y：2');
    expectThrow('curve-bezier-quad', '0,0,0,4,4,4,1.2', /0 到 1/);
    expect('curve-bezier-cubic', '0,0,0,4,4,4,4,0,0.5', 'x：2，y：3');
    expect('curve-bezier-cubic', '0,0,0,4,4,4,4,0,0.25', 'x：0.625，y：2.25');
    expect('curve-bezier-cubic', '1,2,3,4,5,6,7,8,0', 'x：1，y：2');
    expect('curve-bezier-cubic', '1,2,3,4,5,6,7,8,1', 'x：7，y：8');
    expectThrow('curve-bezier-cubic', '0,0,0,4,4,4,4,0,1.5', /0 到 1/);
    expect('curve-bezier-split', '0,0,0,4,4,4,4,0,0.5', '左段：0,0 0,2 1,3 2,3；右段：2,3 3,3 4,2 4,0');
    expect('curve-bezier-split', '0,0,0,4,4,4,4,0,0', '左段：0,0 0,0 0,0 0,0；右段：0,0 0,4 4,4 4,0');
    expectThrow('curve-bezier-split', '0,0,0,4,4,4,4,0,-0.1', /0 到 1/);
    expect('curve-catmull-rom', '0,0 2,3 4,0 | 0.25', 'x：0.875，y：1.6875');
    expect('curve-catmull-rom', '0,0 2,3 4,0 | 0', 'x：0，y：0');
    expect('curve-catmull-rom', '0,0 2,3 4,0 | 0.5', 'x：2，y：3');
    expect('curve-catmull-rom', '0,0 2,3 4,0 | 1', 'x：4，y：0');
    expectThrow('curve-catmull-rom', '0,0 2,3 4,0 | 1.5', /0 到 1/);
    expect('curve-arc-point', '0,0,2,0,90,0.5', 'x：1.41421356237，y：1.41421356237，角度：45°');
    expect('curve-arc-point', '0,0,2,0,90,1', 'x：0，y：2，角度：90°');
    expect('curve-arc-point', '0,0,2,0,-90,0.5', 'x：1.41421356237，y：-1.41421356237，角度：-45°');
    expect('curve-arc-point', '0,0,2,0,180,0.5', 'x：0，y：2，角度：90°');
    expectThrow('curve-arc-point', '0,0,0,0,90,0.5', /必须大于 0/);
    expectThrow('curve-arc-point', '0,0,2,0,90,2', /0 到 1/);
    expect('curve-arc-through3', '0,0,2,0,0,2', '圆心 x：1，圆心 y：1，半径：1.41421356237');
    expect('curve-arc-through3', '0,0,4,0,0,3', '圆心 x：2，圆心 y：1.5，半径：2.5');
    expect('curve-arc-through3', '1,1,5,1,1,4', '圆心 x：3，圆心 y：2.5，半径：2.5');
    expectThrow('curve-arc-through3', '0,0,1,1,2,2', /共线/);
    expectThrow('curve-arc-through3', '0,0,1,1,0,0', /共线或重合/);

    // 输入校验
    expectThrow('curve-poly-area', '', /不能为空/);
    expectThrow('curve-poly-area', '0,0 1,1', /至少需要 3 个点/);
    expectThrow('curve-poly-area', '0,0 1,1 2', /写成 x,y/);
    expectThrow('curve-poly-area', '0,0 1,abc 2,2', /不是有效数字/);
    expectThrow('curve-poly-area', '0,0 1,0 0,0', /不重复/);
    expectThrow('curve-line-length', '0,0', /至少需要 2 个点/);
    expectThrow('curve-line-simplify', '0,0 1,1', /\|/);
    expectThrow('curve-line-simplify', '0,0 1,1 | 1e999', /不是有效数字/);
    expectThrow('curve-line-resample', '0,0 3,0 | 0', /2 到 2000/);
    expectThrow('curve-line-resample', '0,0 3,0 | 5.0', /整数/);
    expectThrow('curve-catmull-rom', '0,0 1,1', /\|/);
    expectThrow('curve-poly-contain', '0,0 4,0 4,3 0,3 | 1', /写成 x,y/);

}
{
    const has=(id,input,parts)=>{const result=run(id,input);assert(parts.every(p=>result.includes(p)),id+' '+result)}
    const throws=(id,input,re)=>assert.throws(()=>run(id,input),re)
    // 20 个示例均可计算，且关键结果正确
    has('robot-planar2-fk', '1,0.8,30,45', ['x = 1.0730806 m', 'y = 1.2727407 m', 'φ = 75°']);
    has('robot-planar2-fk', '1,1,0,270', ['x = 1 m', 'y = -1 m', 'φ = -90°']);
    has('robot-planar2-ik', '1,1,1,1', ['θ1 = 0°', 'θ2 = 90°', 'φ = 90°']);
    has('robot-planar2-ik', '1,0.8,1.07308064,1.272740661', ['θ1 = 30°', 'θ2 = 45°', 'φ = 75°']);
    throws('robot-planar2-ik', '1,1,3,0', /超出工作空间/);
    throws('robot-planar2-ik', '1,1,0,0', /逆解不唯一/);
    has('robot-planar2-ik-flip', '1,1,1,1', ['θ1 = 90°', 'θ2 = -90°', 'φ = 0°']);
    throws('robot-planar2-ik-flip', '1,3,0,1', /超出工作空间/);

    has('robot-planar3-fk', '1,0.8,0.5,30,45,-20', ['x = 1.3598689 m', 'y = 1.6823167 m', 'φ = 55°']);
    has('robot-planar3-ik', '1,0.8,0.5,1.359868858,1.682316683,55', ['θ1 = 30°', 'θ2 = 45°', 'θ3 = -20°', '腕部位置']);
    throws('robot-planar3-ik', '1,0.8,0.5,5,5,0', /腕部超出工作空间/);

    has('robot-diff-kinematics', '0.05,0.3,10,20', ['v = 0.75 m/s', 'ω = 1.6666667 rad/s', 'R = 0.45 m', 'vL = 0.5 m/s', 'vR = 1 m/s']);
    has('robot-diff-kinematics', '0.05,0.3,10,10', ['v = 0.5 m/s', 'ω = 0 rad/s', 'R = ∞']);
    throws('robot-diff-kinematics', '0,0.3,10,20', /驱动轮半径/);
    has('robot-diff-inverse', '0.05,0.3,0.5,2', ['ωL = 4 rad/s', 'ωR = 16 rad/s', 'ωR−ωL = 12 rad/s']);
    throws('robot-diff-inverse', '0.05,0.3,0.5,101', /车体角速度/);
    has('robot-diff-arc', '0.05,0.3,10,20,0.6', ['Δθ = 57.29578°', 'Δx = 0.37866194 m', 'Δy = 0.20686396 m', 'R = 0.45 m']);
    has('robot-diff-arc', '0.05,0.3,10,10,2', ['Δθ = 0°', 'Δx = 1 m', 'Δy = 0 m', 'R = ∞']);
    throws('robot-diff-arc', '0.05,0.3,10,20,0', /行驶时间/);
    has('robot-diff-odometry', '0,0,0,0.05,0.3,10,20', ['x = 0.44793358 m', 'y = 0.4930756 m', 'θ = 95.492966°', '总位移 Δs = 0.75 m']);
    has('robot-diff-odometry', '1,2,90,0.05,0.3,10,10', ['x = 1 m', 'y = 2.5 m', 'θ = 90°']);
    throws('robot-diff-odometry', '0,0,0,0.05,0.3,1', /请按顺序输入 7 个数值/);

    has('robot-planar2-jacobian', '1,0.8,30,45', ['J = [-1.2727407, -0.77274066; 1.0730806, 0.20705524]', 'det(J) = 0.56568542', 'w = |det(J)| = 0.56568542', 'κ = 5.859856']);
    has('robot-planar2-jacobian', '1,0.8,30,0', ['det(J) = 0', 'κ = ∞（奇异位形）']);
    has('robot-planar2-jacobian-inv', '1,0.8,30,45,0.2,0', ['dθ1/dt = 4.1943422 °/s', 'dθ2/dt = -21.73752 °/s', '0.073205081 rad/s', '-0.3793913 rad/s']);
    throws('robot-planar2-jacobian-inv', '1,0.8,30,180,0.2,0', /奇异位形/);
    has('robot-planar2-static-torque', '1,0.8,30,45,10,0', ['τ1 = -12.727407 N·m', 'τ2 = -7.7274066 N·m']);
    has('robot-planar2-static-torque', '1,0.8,30,45,0,0', ['τ1 = 0 N·m', 'τ2 = 0 N·m']);
    has('robot-planar3-jacobian-det', '1,0.8,45', ['det(J) = l1·l2·sinθ2 = 0.56568542', '非奇异']);
    has('robot-planar3-jacobian-det', '1,0.8,180', ['det(J) = l1·l2·sinθ2 = 0', '奇异']);
    throws('robot-planar3-jacobian-det', '1,0.8,361', /关节2角 θ2 须在/);

    has('robot-pose-compose', '1,2,30,0.5,0,90', ['x = 1.4330127 m', 'y = 2.25 m', 'θ = 120°']);
    has('robot-pose-inverse', '1,2,30', ['x = -1.8660254 m', 'y = -1.2320508 m', 'θ = -30°']);
    has('robot-pose-relative', '1,2,30,2,3,60', ['x = 1.3660254 m', 'y = 0.3660254 m', 'θ = 30°']);
    has('robot-pose-relative', '1,2,30,1,2,30', ['x = 0 m', 'y = 0 m', 'θ = 0°']);
    has('robot-point-transform', '1,2,30,1,0', ['X = 1.8660254 m', 'Y = 2.5 m']);
    has('robot-point-transform', '1,2,90,0,1', ['X = 0 m', 'Y = 2 m']);
    throws('robot-pose-compose', '10001,2,30,0.5,0,90', /横坐标 x1 须在/);
    throws('robot-point-transform', '1,2,30,abc,0', /不是有效数字/);

    has('robot-rpy-matrix', '30,0,90', ['R = Rz(yaw)·Ry(pitch)·Rx(roll) = [0, -0.8660254, 0.5; 1, 0, 0; 0, 0.5, 0.8660254]']);
    has('robot-rpy-matrix', '0,0,0', ['[1, 0, 0; 0, 1, 0; 0, 0, 1]']);
    throws('robot-rpy-matrix', '0,0,361', /偏航角 yaw 须在/);
    has('robot-quat-euler', '0.5,0.5,0.5,0.5', ['roll = 90°', 'pitch = 0°', 'yaw = 90°', '(qw, qx, qy, qz) = (0.5, 0.5, 0.5, 0.5)']);
    has('robot-quat-euler', '1,1,1,1', ['roll = 90°', 'pitch = 0°', 'yaw = 90°', '(0.5, 0.5, 0.5, 0.5)']);
    has('robot-quat-euler', '0.7071067811865476,0,0.7071067811865476,0', ['pitch = 90°', 'roll = 0°', 'yaw = 0°', '万向锁']);
    has('robot-quat-euler', '0.5,-0.5,0.5,0.5', ['pitch = 90°', 'roll = 0°', 'yaw = 90°', '万向锁']);
    has('robot-quat-euler', '0.5,0.5,-0.5,0.5', ['pitch = -90°', 'roll = 0°', 'yaw = 90°', '万向锁']);
    throws('robot-quat-euler', '0,0,0,0', /范数须大于 0/);

    has('robot-trapezoid-profile', '10,2,1', ['梯形速度规划', 'ta = 2 s', 'tc = 3 s', 'T = 7 s', 'vp = 2 m/s']);
    has('robot-trapezoid-profile', '2,2,1', ['三角形速度规划', 'ta = 1.4142136 s', 'tc = 0 s', 'T = 2.8284271 s', 'vp = 1.4142136 m/s']);
    has('robot-trapezoid-profile', '4,2,1', ['梯形速度规划', 'tc = 0 s', 'T = 4 s', 'vp = 2 m/s']);
    throws('robot-trapezoid-profile', '0,2,1', /目标位移 D 须在/);
    throws('robot-trapezoid-profile', '10,0,1', /最大速度 vmax 须在/);
    throws('robot-trapezoid-profile', '10,2,0', /最大加速度 amax 须在/);

    // 模拟 calc.js 的数字格式与参数个数校验
    throws('robot-planar2-fk', '1,abc,30,45', /第 2 项不是有效数字/);
    throws('robot-planar2-fk', '1,1e999,30,45', /第 2 项不是有效数字/);
    throws('robot-planar2-fk', '1,,30,45', /第 2 项不是有效数字/);
    throws('robot-planar2-fk', '1,0.8,30', /请按顺序输入 4 个数值/);
    has('robot-planar2-fk', '1，0.8，30，45', ['x = 1.0730806 m']);

}
{
    const good=(id,input,want)=>{
      const out=run(id,input)
      if(typeof want==='string')assert(out.includes(want),id+' '+out)
      else assert.match(out,want)
    }
    const bad=(id,input)=>assert.throws(()=>run(id,input))
    /* DCG / NDCG */
    good('rank-dcg', byId['rank-dcg'].sample, /平均 DCG@3 = 6\.26185950714（2 个查询）/);
    good('rank-dcg', '0,0,0', 'DCG@3 = 0');
    bad('rank-dcg', 'K=0\n1,2');
    bad('rank-dcg', '1,21');
    bad('rank-dcg', '1,abc');
    bad('rank-dcg', '1,,2');
    bad('rank-dcg', '1,2,');
    good('rank-ndcg', byId['rank-ndcg'].sample, /平均 NDCG@3 = 0\.783722161443（2 个查询）/);
    good('rank-ndcg', '0,0,0', 'NDCG@3 = 0');
    good('rank-ndcg', '3,0,0', 'NDCG@3 = 1');
    bad('rank-ndcg', '1,-1');

    /* MRR / Hit / MAP / R-Precision */
    good('rank-mrr', byId['rank-mrr'].sample, /平均 MRR@3 = 0\.277777777778（3 个查询）/);
    good('rank-mrr', '0,0,0\n0,1,0', /平均 MRR@3 = 0\.25（2 个查询）/);
    bad('rank-mrr', '0,2,0');
    good('rank-hit', byId['rank-hit'].sample, /平均 HR@2 = 0\.666666666667（3 个查询）/);
    good('rank-hit', 'K=1\n0,1\n1,0\n0,1', /平均 HR@1 = 0\.333333333333/);
    bad('rank-hit', '1,-1');
    good('rank-map', byId['rank-map'].sample, /平均 MAP@3 = 0\.569444444444（2 个查询）/);
    good('rank-map', '0,0,0', 'AP@3 = 0');
    good('rank-map', '1,0,1', 'AP@3 = 0.833333333333');
    bad('rank-map', '1,2,0');
    good('rank-rprecision', byId['rank-rprecision'].sample, /平均 R-Precision = 0\.333333333333（2 个查询）/);
    good('rank-rprecision', '0,0,0', 'R-Precision = 0');
    bad('rank-rprecision', '0,-1');

    /* Bpref / AUC / MPR */
    good('rank-bpref', byId['rank-bpref'].sample, /平均 Bpref = 0\.875（2 个查询）/);
    good('rank-bpref', '1,0,-1,1,0', 'Bpref = 0.75');
    good('rank-bpref', '1,1', 'Bpref = 1');
    good('rank-bpref', '0,0,0,1', 'Bpref = 0'); // 相关项排在 3 个不相关之后：1−3/1 截断为 0
    bad('rank-bpref', '0,0,-1');
    bad('rank-bpref', '1,2');
    good('rank-auc', byId['rank-auc'].sample, /ROC-AUC = 0\.722222222222（正样本 3 个，负样本 3 个）/);
    good('rank-auc', '0.5,0.5\n0.5', 'ROC-AUC = 0.5（正样本 2 个，负样本 1 个）');
    good('rank-auc', '0.9,0.8\n0.1,0.2', 'ROC-AUC = 1（正样本 2 个，负样本 2 个）');
    bad('rank-auc', '0.9\n0.2\n0.1');
    bad('rank-auc', '0.9,x');
    good('rank-mpr', byId['rank-mpr'].sample, /用户 1：MPR = 0\.111111111111[\s\S]*用户 2：MPR = 0\.518518518519[\s\S]*平均 MPR = 0\.314814814815（2 个用户）/);
    good('rank-mpr', 'N=5\n1', 'MPR = 0\n（N=5：0 最好，0.5 相当于随机，越小越好）');
    good('rank-mpr', 'N=2\n2,1', 'MPR = 0.5\n（N=2：0 最好，0.5 相当于随机，越小越好）');
    bad('rank-mpr', '1,2');
    bad('rank-mpr', 'N=1\n1');
    bad('rank-mpr', 'N=5\n1,6');
    bad('rank-mpr', 'N=5\n2,2');

    /* 排序一致性 */
    good('rank-spearman', byId['rank-spearman'].sample, 'Spearman ρ = 0.8（n=5，并列取平均秩）');
    good('rank-spearman', '1,2,2,3\n1,2,3,4', /Spearman ρ = 0\.948683298051/);
    good('rank-spearman', '1,2,3\n3,2,1', 'Spearman ρ = -1（n=3，并列取平均秩）');
    bad('rank-spearman', '5,5\n1,2');
    bad('rank-spearman', '1,2,3\n1,2');
    good('rank-kendall', byId['rank-kendall'].sample, /Kendall τ-b = 0\.6（n=5，一致对 8，不一致对 2；x 并列对 0，y 并列对 0）/);
    good('rank-kendall', '1,2,2,3\n1,3,2,4', /Kendall τ-b = 0\.912870929175/);
    good('rank-kendall', '1,2,3\n3,2,1', /Kendall τ-b = -1/);
    bad('rank-kendall', '5,5,5\n1,2,3');
    bad('rank-kendall', '1,2\n1,2,3');
    good('rank-kendall-w', byId['rank-kendall-w'].sample, 'Kendall W = 0.777777777778（m=3 个排序，n=4 个物品，χ² = 7，df = 3）');
    good('rank-kendall-w', 'A,B,C\nA,B,C', 'Kendall W = 1（m=2 个排序，n=3 个物品，χ² = 4，df = 2）');
    good('rank-kendall-w', 'A,B,C\nC,B,A', 'Kendall W = 0（m=2 个排序，n=3 个物品，χ² = 0，df = 2）');
    bad('rank-kendall-w', 'A,B,C');
    bad('rank-kendall-w', 'A,B,C\nA,B,D');
    bad('rank-kendall-w', 'A,B,C\nA,A,B');
    good('rank-topk', byId['rank-topk'].sample, 'Jaccard@3 = 0.5（共同 2 个，并集 4 个；共同物品：A、C）');
    good('rank-topk', 'K=2\nA,B,C\nA,C,B', 'Jaccard@2 = 0.333333333333（共同 1 个，并集 3 个；共同物品：A）');
    good('rank-topk', 'A,B\nC,D', 'Jaccard@2 = 0（共同 0 个，并集 4 个）');
    bad('rank-topk', 'A,A\nA,B');
    bad('rank-topk', 'A,B');
    good('rank-rbo', byId['rank-rbo'].sample, 'RBO@4（p=0.9）= 0.869148008142（归一化加权平均，范围 0–1）');
    good('rank-rbo', 'A,B,C\nA,B,C', 'RBO@3（p=0.9）= 1（归一化加权平均，范围 0–1）');
    good('rank-rbo', 'A,B\nC,D', 'RBO@2（p=0.9）= 0（归一化加权平均，范围 0–1）');
    bad('rank-rbo', 'p=1\nA,B\nA,B');
    bad('rank-rbo', 'p=0\nA,B\nA,B');
    bad('rank-rbo', 'p=0.9\nA,A\nA,B');
    bad('rank-rbo', 'K=3\nA,B\nA,B');
    good('rank-shift', byId['rank-shift'].sample, '平均绝对位移 = 1.2 名（最大位移 2 名：C（前移 2 名）；0/5 个物品名次不变）');
    good('rank-shift', 'A,B\nA,B', '平均绝对位移 = 0 名（两行排序完全一致；2/2 个物品名次不变）');
    bad('rank-shift', 'A,B\nA,C');
    bad('rank-shift', 'A\nA');

    /* 推荐多样性与覆盖率 */
    good('rank-coverage', byId['rank-coverage'].sample, '目录覆盖率 = 3.5%（去重物品 7 / 目录 200）\n推荐总条数 11 条，重复曝光 4 条，人均推荐 2.75 条 / 用户（4 个用户）');
    good('rank-coverage', 'N=2\nA,A,B', '目录覆盖率 = 100%（去重物品 2 / 目录 2）\n推荐总条数 3 条，重复曝光 1 条，人均推荐 3 条 / 用户（1 个用户）');
    bad('rank-coverage', 'N=2\nA,B,C');
    bad('rank-coverage', 'N=0\nA');
    bad('rank-coverage', 'N=2\nA,,B');
    good('rank-novelty', byId['rank-novelty'].sample, /平均新颖性 = 3\.24144607117 bit\/次（共 4 次推荐；流行度越低越新颖）/);
    good('rank-novelty', '1', '平均新颖性 = 0 bit/次（共 1 次推荐；流行度越低越新颖）');
    bad('rank-novelty', '0');
    bad('rank-novelty', '1.2');
    bad('rank-novelty', '0.5,-0.1');
    good('rank-diversity', byId['rank-diversity'].sample, /用户 1：类目多样性 = 0\.625[\s\S]*用户 2：类目多样性 = 0\.625[\s\S]*平均 类目多样性 = 0\.625（2 个用户）/);
    good('rank-diversity', 'A,A,A', '类目多样性 = 0');
    good('rank-diversity', 'A,B,C,D', '类目多样性 = 0.75');
    bad('rank-diversity', 'A,,B');
    good('rank-personalization', byId['rank-personalization'].sample, '个性化程度 = 0.6（用户对平均 Jaccard 相似度 = 0.4，3 个用户、3 对）');
    good('rank-personalization', 'A,B\nA,B', '个性化程度 = 0（用户对平均 Jaccard 相似度 = 1，2 个用户、1 对）');
    good('rank-personalization', 'A\nB', '个性化程度 = 1（用户对平均 Jaccard 相似度 = 0，2 个用户、1 对）');
    bad('rank-personalization', 'A,B');
    good('rank-gini', byId['rank-gini'].sample, '曝光基尼系数 = 0.625（n=4，总曝光 40 次；0 = 完全均匀，越大越集中）');
    good('rank-gini', '5,5,5,5', '曝光基尼系数 = 0（n=4，总曝光 20 次；0 = 完全均匀，越大越集中）');
    good('rank-gini', '0,0,0,10', '曝光基尼系数 = 0.75（n=4，总曝光 10 次；0 = 完全均匀，越大越集中）');
    bad('rank-gini', '0,0,0');
    bad('rank-gini', '1.5,2');
    bad('rank-gini', '-1,2');
    bad('rank-gini', '5');

}
{
    const has=(id,input,parts)=>{const out=run(id,input);assert([].concat(parts).every(p=>out.includes(p)),id+' '+out)}
    const throws=(id,input,re)=>assert.throws(()=>run(id,input),re)
    /* 1. 示值误差、相对误差、引用误差与修正值 */
    has('unc-error-basic', '10.02,10.00,20', ['示值误差 e = x − x0 = 0.02', '0.2 %', '0.1 %FS', '修正值 = −e = -0.02']);
    has('unc-error-basic', '9.80,10,20', ['-0.2', '-2 %', '-1 %FS', '0.2']);
    throws('unc-error-basic', '10,0,20', /参考值 x0 不能为 0/);
    throws('unc-error-basic', '10,10,0', /量程上限 FS 必须大于 0/);
    throws('unc-error-basic', '10,10,-5', /量程上限 FS 必须大于 0/);
    throws('unc-error-basic', '10,10', /需要 3 个数值/);
    throws('unc-error-basic', '10,10,20,30', /需要 3 个数值/);
    throws('unc-error-basic', '10,abc,20', /参考值 x0 不是有效数字/);

    /* 2. 最大允许误差符合性判定 */
    has('unc-mpe', '0.015,0.02,0.003', ['区间 = [0.012, 0.018]', '判定：合格', '余量 MPE−|e| = 0.005']);
    has('unc-mpe', '0.018,0.02,0.003', ['区间 = [0.015, 0.021]', '判定：待定']);
    has('unc-mpe', '0.025,0.02,0.003', ['判定：不合格', '下界 |e|−U = 0.022']);
    has('unc-mpe', '0.02,0.02,0', ['判定：合格', '余量 MPE−|e| = 0']);
    has('unc-mpe', '-0.021,0.02,0', ['判定：不合格', '|e| = 0.021']);
    throws('unc-mpe', '0.015,0,0.003', /最大允许误差绝对值 MPE 必须大于 0/);
    throws('unc-mpe', '0.015,0.02,-0.001', /扩展不确定度 U 不能为负数/);

    /* 3. 端基线性度 */
    has('unc-linearity', '0,100,1.2', ['YFS = yFS − y0 = 100', '端基线性度 = |Δy|max/YFS = 1.2 %FS']);
    has('unc-linearity', '0.02,100.02,1.2', ['100', '1.2 %FS']);
    throws('unc-linearity', '100,0,1.2', /yFS 必须大于零点输出 y0/);
    throws('unc-linearity', '10,10,1.2', /yFS 必须大于零点输出 y0/);
    throws('unc-linearity', '0,100,-0.1', /最大非线性偏差 \|Δy\|max 不能为负数/);

    /* 4. 回程误差 */
    has('unc-hysteresis', '0,100,0.8', ['YFS = yFS − y0 = 100', '回程误差（迟滞） = ΔH/YFS = 0.8 %FS']);
    has('unc-hysteresis', '5,25,0.5', ['20', '2.5 %FS']);
    throws('unc-hysteresis', '0,100,-0.8', /正反行程最大示值差 ΔH 不能为负数/);
    throws('unc-hysteresis', '50,50,0.8', /yFS 必须大于零点输出 y0/);

    /* 5. A 类标准不确定度 */
    has('unc-type-a', '0.015,6', ['0.00612372435696', '自由度 ν = n−1 = 5', '0.408248290464']);
    has('unc-type-a', '0.02,4', ['0.01', 'ν = n−1 = 3', '0.5']);
    has('unc-type-a', '0,6', ['uA = s/√n = 0']);
    throws('unc-type-a', '0.015,1', /测量次数 n 必须是 2～1000000 的整数/);
    throws('unc-type-a', '0.015,6.5', /测量次数 n 必须是 2～1000000 的整数/);
    throws('unc-type-a', '0.015,1000001', /测量次数 n 必须是 2～1000000 的整数/);
    throws('unc-type-a', '-0.1,6', /样本标准差 s 不能为负数/);

    /* 6. B 类标准不确定度（5 种分布） */
    has('unc-type-b', '0.05,1', ['0.0288675134595', '矩形（均匀）分布', 'k = 1.73205080757', '57.735026919 %']);
    has('unc-type-b', '0.05,2', ['0.0204124145232', '三角分布', '40.8248290464 %']);
    has('unc-type-b', '0.05,3', ['0.0255102040816', '正态分布 95%', 'k = 1.96', '51.0204081633 %']);
    has('unc-type-b', '0.05,4', ['0.0194099378882', '正态分布 99%', 'k = 2.576', '38.8198757764 %']);
    has('unc-type-b', '0.05,5', ['0.0353553390593', '反正弦（投影）分布', 'k = 1.41421356237', '70.7106781187 %']);
    throws('unc-type-b', '0.05,0', /分布代号 必须是 1～5 的整数/);
    throws('unc-type-b', '0.05,6', /分布代号 必须是 1～5 的整数/);
    throws('unc-type-b', '0.05,1.5', /分布代号 必须是 1～5 的整数/);
    throws('unc-type-b', '0,1', /区间半宽 a 必须大于 0/);
    throws('unc-type-b', '-0.05,1', /区间半宽 a 必须大于 0/);

    /* 7. 分辨力 */
    has('unc-resolution', '0.01', ['区间半宽 a = δ/2 = 0.005', '0.00288675134595', 'u/δ = 0.288675134595']);
    has('unc-resolution', '1', ['0.5', '0.288675134595']);
    throws('unc-resolution', '0', /仪器分辨力 δ 必须大于 0/);
    throws('unc-resolution', '-0.01', /仪器分辨力 δ 必须大于 0/);
    throws('unc-resolution', '0.01,0.02', /需要 1 个数值/);

    /* 8. 合成标准不确定度 */
    has('unc-combine', '0.012,0.006,0.0035', ['0.0138654246239', '分量数 n = 3', '74.9024707412 %（第 1 个分量）']);
    has('unc-combine', '0.012 0.006 0.0035', ['0.0138654246239']);
    has('unc-combine', '0.006,0.008', ['uc = √Σui² = 0.01', '64 %（第 2 个分量）']);
    has('unc-combine', '0.012，0，0', ['0.012', '100 %（第 1 个分量）']);
    throws('unc-combine', '0.012', /标准不确定度分量需要 2～12 个数值/);
    throws('unc-combine', '0.012,0,0.0061,0.0062,0.0063,0.0064,0.0065,0.0066,0.0067,0.0068,0.0069,0.007,0.0071', /需要 2～12 个数值/);
    throws('unc-combine', '0,0', /不能全部为 0/);
    throws('unc-combine', '-0.01,0.02', /第 1 个标准不确定度分量不能为负数/);
    throws('unc-combine', 'abc,0.1', /第 1 项不是有效数字/);
    throws('unc-combine', '1e308,1.5e308', /超出可计算范围/);

    /* 9. 乘积与商的不确定度传递 */
    has('unc-product', '12.5,0.08,4.0,0.05,1', ['商 x/y = 3.125', '0.0438848368602', '1.40431477953 %']);
    has('unc-product', '12.5,0.08,4.0,0.05,0', ['乘积 x·y = 50', '0.702157389764', '1.40431477953 %']);
    has('unc-product', '2,0,3,0,0', ['乘积 x·y = 6', 'uc = |结果|·√[(ux/x)²+(uy/y)²] = 0', '0 %']);
    has('unc-product', '2,0.02,-4,0.1,1', ['商 x/y = -0.5', '相对标准不确定度 = 2.69258240357 %']);
    throws('unc-product', '12.5,0.08,4.0,0.05,2', /运算代号只能是 0（乘积）或 1（商）/);
    throws('unc-product', '12.5,0.08,4.0,0.05,0.5', /运算代号只能是 0（乘积）或 1（商）/);
    throws('unc-product', '0,0.08,4,0.05,1', /量 x 不能为 0/);
    throws('unc-product', '12.5,0.08,0,0.05,0', /量 y 不能为 0/);
    throws('unc-product', '12.5,-0.08,4,0.05,0', /x 的标准不确定度 ux 不能为负数/);
    throws('unc-product', '1e308,0,1e308,0,0', /运算结果溢出/);

    /* 10. 幂函数的不确定度传递 */
    has('unc-power', '2.5,0.02,3', ['幂函数值 y = xⁿ = 15.625', 'u(y) = |n|·xⁿ⁻¹·ux = 0.375', '2.4 %']);
    has('unc-power', '2.5,0.02,-2', ['0.16', '0.00256', '1.6 %']);
    has('unc-power', '2.5,0.02,0', ['y = xⁿ = 1', 'u(y) = |n|·xⁿ⁻¹·ux = 0', '0 %']);
    has('unc-power', '4,0.1,0.5', ['2', '0.025', '1.25 %']);
    throws('unc-power', '0,0.02,3', /底数 x 必须大于 0/);
    throws('unc-power', '-2.5,0.02,3', /底数 x 必须大于 0/);
    throws('unc-power', '2.5,-0.02,3', /x 的标准不确定度 ux 不能为负数/);
    throws('unc-power', '10,0.1,400', /幂函数结果溢出/);

    /* 11. 有效自由度 */
    has('unc-eff-dof', '0.006,5,0.004,8', ['9.28571428571', '向下取整为 νeff ≈ 9', 'uc = 0.00721110255093']);
    has('unc-eff-dof', '0.006,5,0,5', ['有效自由度 νeff = (u1²+u2²)²/(u1⁴/ν1+u2⁴/ν2) = 5；', 'νeff ≈ 5']);
    throws('unc-eff-dof', '0,5,0.004,8', /分量1标准不确定度 u1 必须大于 0/);
    throws('unc-eff-dof', '0.006,0.5,0.004,8', /分量1自由度 ν1 必须大于等于 1/);
    throws('unc-eff-dof', '0.006,5,0.004,0.9', /分量2自由度 ν2 必须大于等于 1/);
    throws('unc-eff-dof', '0.006,5,-0.004,8', /分量2标准不确定度 u2 不能为负数/);

    /* 12. 扩展不确定度 */
    has('unc-expanded', '100.05,0.0139,2', ['U = k·uc = 0.0278', '100.05 ± 0.0278', 'k = 2', '0.0277861069465 %']);
    has('unc-expanded', '-5,0.1,3', ['U = k·uc = 0.3', '-5 ± 0.3', '6 %']);
    throws('unc-expanded', '0,0.0139,2', /测量结果 y 不能为 0/);
    throws('unc-expanded', '100,0,2', /合成标准不确定度 uc 必须大于 0/);
    throws('unc-expanded', '100,0.01,0', /包含因子 k 必须大于 0/);
    throws('unc-expanded', '100,0.01,-2', /包含因子 k 必须大于 0/);

    /* 13. 重复测量统计 */
    has('unc-repeat-stats', '10.12,10.15,10.09,10.13,10.11,10.14',
      ['读数个数 n = 6', '均值 x̄ = 10.1233333333', 's = 0.0216024689947', 'uA = s/√n = 0.00881917103688', '极差 R = 0.06', '自由度 ν = n−1 = 5']);
    has('unc-repeat-stats', '5,5,5', ['n = 3', '均值 x̄ = 5', 's = 0', 'uA = s/√n = 0', '极差 R = 0']);
    has('unc-repeat-stats', '1\n2\n3\n4', ['n = 4', '均值 x̄ = 2.5', 's = 1.29099444874', 'uA = s/√n = 0.645497224368']);
    has('unc-repeat-stats', '10，11 12', ['n = 3', '均值 x̄ = 11', '极差 R = 2']);
    throws('unc-repeat-stats', '10.1', /重复测量读数需要 2～50 个数值/);
    throws('unc-repeat-stats', new Array(52).join('1,'), /重复测量读数需要 2～50 个数值/);
    throws('unc-repeat-stats', '10.1,abc', /第 2 项不是有效数字/);

    /* 14. 合并样本标准差 */
    has('unc-repeat-pooled', '6,0.014,0.012,0.016', ['组数 m = 3', 'n = 6', '合并样本标准差 sp = √(Σsi²/m) = 0.0140949163412', 'uA = sp/√n = 0.00575422550054', 'sp/√(mn) = 0.00332220364172', 'ν = m(n−1) = 15']);
    has('unc-repeat-pooled', '4,0.01,0.02', ['m = 2', '合并样本标准差 sp = √(Σsi²/m) = 0.0158113883008', 'ν = m(n−1) = 6']);
    has('unc-repeat-pooled', '4,0,0', ['合并样本标准差 sp = √(Σsi²/m) = 0', 'uA = sp/√n = 0', 'ν = m(n−1) = 6']);
    throws('unc-repeat-pooled', '6,0.014', /需要 3～21 个数值/);
    throws('unc-repeat-pooled', '1,0.014,0.012', /每组重复测量次数 n 必须是 2～1000000 的整数/);
    throws('unc-repeat-pooled', '6.5,0.014,0.012', /每组重复测量次数 n 必须是 2～1000000 的整数/);
    throws('unc-repeat-pooled', '6,0.014,-0.012', /第 2 组标准差不能为负数/);

    /* 15. 极差法 */
    has('unc-repeat-range', '0.06,6', ['极差系数 dₙ = 2.534', 's = R/dₙ = 0.0236779794791', 'u = s/√n = 0.00966649464397']);
    has('unc-repeat-range', '0.06,2', ['dₙ = 1.128', '0.0531914893617', '0.0376120628291']);
    has('unc-repeat-range', '0.1,10', ['dₙ = 3.078', '0.0324886289799', '0.0102738065633']);
    has('unc-repeat-range', '0,5', ['s = R/dₙ = 0', 'u = s/√n = 0']);
    throws('unc-repeat-range', '0.06,1', /测量次数 n 必须是 2～10 的整数/);
    throws('unc-repeat-range', '0.06,11', /测量次数 n 必须是 2～10 的整数/);
    throws('unc-repeat-range', '0.06,5.5', /测量次数 n 必须是 2～10 的整数/);
    throws('unc-repeat-range', '-0.06,5', /极差 R 不能为负数/);

    /* 16. 格拉布斯准则（临界值为双侧 α=0.05 / 0.01，n=3～20） */
    has('unc-outlier-grubbs', '10.12,10.15,10.09,10.13,10.11,10.45,0.05',
      ['读数个数 n = 6', '均值 x̄ = 10.175', 's = 0.136198384719', 'x = 10.45', 'G = |x−x̄|/s = 2.01911352009', 'G临界(α=0.05, n=6) = 1.887', '判定：可疑值，应剔除（G > G临界']);
    has('unc-outlier-grubbs', '10.12,10.15,10.09,10.13,10.11,10.45,0.01', ['G临界(α=0.01, n=6) = 1.973', '判定：可疑值，应剔除']);
    has('unc-outlier-grubbs', '10.12,10.15,10.09,10.13,10.11,10.14,0.05', ['G = |x−x̄|/s = 1.54303349962', 'G临界(α=0.05, n=6) = 1.887', '判定：保留（未达剔除标准）（G ≤ G临界']);
    has('unc-outlier-grubbs', '10.12,10.15,10.09,10.13,10.11,10.20,0.05', ['G = |x−x̄|/s = 1.74077655956', '判定：保留']);
    has('unc-outlier-grubbs', '5,5,5,0.05', ['所有读数相同（s = 0），无可疑值可判别']);
    throws('unc-outlier-grubbs', '10.1,10.2,10.3,0.10', /只能取 0.05 或 0.01/);
    throws('unc-outlier-grubbs', '10.1,10.2,0.05', /需要 4～21 个数值/);
    throws('unc-outlier-grubbs', '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,0.05', /需要 4～21 个数值/);
    throws('unc-outlier-grubbs', '10.1,abc,10.3,0.05', /第 2 项不是有效数字/);

    /* 17. 重复性限与复现性限 */
    has('unc-repeat-limit', '0.02,0.035', ['重复性限 r = 2.8·sr = 0.056', '复现性限 R = 2.8·sR = 0.098', 'R/r = sR/sr = 1.75']);
    has('unc-repeat-limit', '0.02,0.02', ['r = 0.056', 'R = 0.056', 'R/r = sR/sr = 1']);
    throws('unc-repeat-limit', '0.03,0.02', /复现性标准差 sR 不能小于重复性标准差 sr/);
    throws('unc-repeat-limit', '0,0.01', /重复性标准差 sr 必须大于 0/);
    throws('unc-repeat-limit', '0.02,-0.01', /复现性标准差 sR 不能小于重复性标准差 sr/);

    /* 18. 线性校准直线（最小二乘） */
    has('unc-calib-linear', '0,0.02,20,20.05,40,39.98,60,60.04,80,80.01,100,100.03',
      ['校准点数 n = 6', 'b = 0.999985714286', 'a = 0.022380952381', 'R² = 0.999999559716', 's = 0.0277574528816',
        'u(b) = 0.000331765018064', 'u(a) = 0.0200893694884', '最大绝对残差 = 0.0418095238095']);
    has('unc-calib-linear', '0,1,10,21,20,41,30,61', ['n = 4', 'b = 2', 'a = 1', 'R² = 1', 's = 0', 'u(b) = 0', 'u(a) = 0']);
    has('unc-calib-linear', '1,2.1,2,4.1,3,6.2', ['n = 3', 'b = 2.05', 'a = 0.0333333333333', 'R² = 0.999801744647', 's = 0.0408248290464']);
    throws('unc-calib-linear', '0,1,10,21,20', /需要 6～60 个数值/);
    throws('unc-calib-linear', '0,1,10,21,20,41,30', /应为偶数/);
    throws('unc-calib-linear', '5,1,5,2,5,3', /所有标准值 x 相同/);
    throws('unc-calib-linear', '1,5,3,5,2,5', /所有仪器示值 y 相同/);
    throws('unc-calib-linear', '0,1,10,x,20,41', /第 4 项不是有效数字/);
    throws('unc-calib-linear', '0,1,10,21,20,41,0,2,10,22,20,42,0,3,10,23,20,43,0,4,10,24,20,44,0,5,10,25,20,45,0,6,10,26,20,46,0,7,10,27,20,47,0,8,10,28,20,48,0,9,10,29,20,49,0,10,10,30,20,50,0,11,10,31,20,51', /需要 6～60 个数值/);

    /* 19. 校准直线反向修正 */
    has('unc-calib-inverse', '1.0002,0.012,50.05', ['标准值 x = (y−a)/b = 50.0279944011', '修正值 c = x−y = -0.0220055988802', '相对修正 c/|y| = -0.0439672305299 %']);
    has('unc-calib-inverse', '2,1,21', ['标准值 x = (y−a)/b = 10', '修正值 c = x−y = -11', '相对修正 c/|y| = -52.380952381 %']);
    has('unc-calib-inverse', '1.0002,0.012,0', ['标准值 x = (y−a)/b = -0.0119976004799', '修正值 c = x−y = -0.0119976004799', '示值 y = 0，相对修正无定义']);
    throws('unc-calib-inverse', '0,0.012,50', /校准直线斜率 b 必须大于 0/);
    throws('unc-calib-inverse', '-1,0.012,50', /校准直线斜率 b 必须大于 0/);

    /* 20. 校准漂移量 */
    has('unc-calib-drift', '0.012,0.018,12', ['漂移量 Δ = e2 − e1 = 0.006', '月漂移率 = Δ/Δt = 0.0005 /月', '年化漂移率 = 12Δ/Δt = 0.006 /年']);
    has('unc-calib-drift', '-0.004,0.002,6', ['漂移量 Δ = e2 − e1 = 0.006', '/月', '0.001 /月', '0.012 /年']);
    has('unc-calib-drift', '0.01,0.01,12', ['漂移量 Δ = e2 − e1 = 0', '月漂移率 = Δ/Δt = 0 /月', '年化漂移率 = 12Δ/Δt = 0 /年']);
    throws('unc-calib-drift', '0.012,0.018,0', /校准间隔 Δt 必须大于 0/);
    throws('unc-calib-drift', '0.012,0.018,-12', /校准间隔 Δt 必须大于 0/);

}
{
    const ok=assert
    const expectContains=(id,input,parts,label)=>{const out=run(id,input);assert(parts.every(p=>out.includes(p)),label+' '+out)}
    const expectError=(id,input,re,label)=>assert.throws(()=>run(id,input),re,label)
    // 1. 反向计分
    expectContains('poll-reverse', byId['poll-reverse'].sample,
      ['受访者\t题1\t题2\t题3\t题4', '1\t4\t1\t2\t2', '2\t2\t4\t5\t1', '3\t5\t2\t1\t4', '4\t3\t3\t3', '反向题号：2、4'], 'poll-reverse 示例');
    expectError('poll-reverse', '1,5,2,2\n4,4,4', /重复/, 'poll-reverse 重复反向题号');
    expectError('poll-reverse', '1,5,2\n6,4,4', /超出量表范围/, 'poll-reverse 超范围');
    expectError('poll-reverse', '1,5,4\n4,4,4', /超出实际题数/, 'poll-reverse 题号越界');
    expectError('poll-reverse', '5,1,2\n3,3,3', /最低分必须小于最高分/, 'poll-reverse 范围反转');
    expectError('poll-reverse', '1,5,2\n4,x,4', /不是有效数字/, 'poll-reverse 非数字');

    // 2. 李克特描述统计
    expectContains('poll-likert', byId['poll-likert'].sample,
      ['题项\t有效N\t均值\t标准差\t中位数\t高分率', '题1\t5\t3.6\t1.14\t4\t60%', '题2\t4\t4.25\t0.957\t4.5\t75%', '题3\t5\t3.4\t1.14\t3\t40%', '总体均值（全部有效作答）= 3.71，有效作答 14 个'], 'poll-likert 示例');
    expectContains('poll-likert', '1,5\n4,5\n4,4', ['有效作答 4 个'], 'poll-likert 缺失行');
    expectError('poll-likert', '1,5\n4,6,3', /超出量表范围/, 'poll-likert 超范围');
    expectError('poll-likert', '1\n4,4', /首行须为/, 'poll-likert 参数缺失');
    expectError('poll-likert', '1,1.5\n1,1.2', /至少为 1/, 'poll-likert 量表跨度过小');
    expectError('poll-likert', '1,5\n4,x,3', /不是有效数字/, 'poll-likert 非数字');

    // 3. 维度汇总
    expectContains('poll-dimension', byId['poll-dimension'].sample,
      ['剔除含缺失问卷 1 份', '满意\t3\t4\t11\t3.667', '信任\t3\t5\t10.2\t3.4', '全卷总分\t6\t4\t21\t3.5'], 'poll-dimension 示例');
    expectError('poll-dimension', 'A=1-2;B=2-3\n1,2,3', /重叠/, 'poll-dimension 范围重叠');
    expectError('poll-dimension', 'A=1-4\n1,2,3', /超出实际题数/, 'poll-dimension 越界');
    expectError('poll-dimension', 'A=1-2\n1,\n,2', /没有完整作答样本/, 'poll-dimension 维度无完整样本');
    expectError('poll-dimension', 'A=1-2;B=3-4\n1,2,,\n,,3,4', /全卷总分没有完整作答样本/, 'poll-dimension 总分无完整样本');
    expectError('poll-dimension', 'A:1-2\n1,2', /格式有误/, 'poll-dimension 定义格式');

    // 4. Cronbach's α
    expectContains('poll-reliability', byId['poll-reliability'].sample,
      ['有效样本 N = 6，题项数 k = 4，剔除不完整/含缺失问卷 1 份', "Cronbach's α = 0.892（良好", '题1\t3.5\t1.049\t0.937\t0.788', '题2\t3.667\t0.816\t0.678\t0.891', '题3\t4\t0.632\t0.579\t0.924', '题4\t3.5\t1.049\t0.937\t0.788'], 'poll-reliability 示例');
    var rel2 = run('poll-reliability', '3,3\n4,4\n5,5\n2,2\n4,4');
    ok(/α = 1（优秀/.test(rel2) && /\t1\t—/.test(rel2), 'poll-reliability 两题完全平行应得 α=1 且删除后 α 为 —');
    expectError('poll-reliability', '3\n4\n5', /至少需要 2 个题项/, 'poll-reliability 单题');
    expectError('poll-reliability', '3,4\n,4\n4,', /完整作答问卷不足 2 份/, 'poll-reliability 完整样本不足');
    expectError('poll-reliability', '3,3\n3,3\n3,3', /总分方差为 0/, 'poll-reliability 零方差');
    expectError('poll-reliability', '3,\n4,\n5,', /没有任何有效数据/, 'poll-reliability 空列');

    // 5. 奇偶折半
    expectContains('poll-split-half', byId['poll-split-half'].sample,
      ['有效样本 N = 6，题项数 k = 4（奇数题 2 题、偶数题 2 题）', '两半总分 Pearson r = 0.881', 'Spearman-Brown 折半信度 = 0.936（优秀'], 'poll-split-half 示例');
    expectContains('poll-split-half', '1,2,1,2\n2,3,2,3\n3,4,3,4\n4,5,4,5',
      ['Pearson r = 1', '折半信度 = 1（优秀'], 'poll-split-half 完全平行');
    expectError('poll-split-half', '1,4\n2,3\n3,2\n4,1', /校正无定义/, 'poll-split-half 完全负相关');
    expectError('poll-split-half', '1,2\n1,3\n1,4', /没有变异/, 'poll-split-half 半个无变异');
    expectError('poll-split-half', '3\n4\n5', /至少需要 2 个题项/, 'poll-split-half 单题');

    // 6. CR 与 AVE
    expectContains('poll-cr-ave', byId['poll-cr-ave'].sample,
      ['标准化载荷个数 = 4', '组合信度 CR = 0.867（常用参考 ≥0.7，达到）', '平均方差抽取量 AVE = 0.621（常用参考 ≥0.5，达到）', '√AVE = 0.788'], 'poll-cr-ave 示例');
    expectContains('poll-cr-ave', '0.8,0.8,0.8', ['组合信度 CR = 0.842', '平均方差抽取量 AVE = 0.64'], 'poll-cr-ave 等载荷');
    expectError('poll-cr-ave', '0.8', /至少需要 2 个/, 'poll-cr-ave 单个载荷');
    expectError('poll-cr-ave', '0.8,1', /大于 0 且小于 1/, 'poll-cr-ave 载荷为 1');
    expectError('poll-cr-ave', '0.8,0', /大于 0 且小于 1/, 'poll-cr-ave 载荷为 0');
    expectError('poll-cr-ave', 'abc', /至少需要 2 个/, 'poll-cr-ave 非数字');

    // 7. CVI
    expectContains('poll-cvi', byId['poll-cvi'].sample,
      ['专家数 = 5，题项数 = 4', '题1\t5/5\t1', '题2\t5/5\t1', '题3\t4/5\t0.8', '题4\t4/5\t0.8', 'S-CVI/Ave = 0.9，S-CVI/UA = 0.5'], 'poll-cvi 示例');
    expectContains('poll-cvi', '4,3\n3,4', ['S-CVI/Ave = 1', 'S-CVI/UA = 1'], 'poll-cvi 无表头');
    expectError('poll-cvi', '4,3\n4,', /评分缺失/, 'poll-cvi 缺失');
    expectError('poll-cvi', '4,3\n5,4', /须为 1–4 的整数/, 'poll-cvi 超范围');
    expectError('poll-cvi', '4,3\n3,4,4', /应与(表头|首行)一致/, 'poll-cvi 列数不一致');
    expectError('poll-cvi', '4,3', /至少需要 2 名专家/, 'poll-cvi 单专家');
    expectError('poll-cvi', '4\n3\n4', /至少需要 2 个题项/, 'poll-cvi 单题');

    // 8. 选项分布
    expectContains('poll-option-freq', byId['poll-option-freq'].sample,
      ['题项\t有效N\t1\t2\t3\t4\t5', '题1\t5\t0 (0%)\t1 (20%)\t1 (20%)\t2 (40%)\t1 (20%)', '题2\t4\t0 (0%)\t0 (0%)\t1 (25%)\t1 (25%)\t2 (50%)', '题3\t5\t0 (0%)\t1 (20%)\t2 (40%)\t1 (20%)\t1 (20%)'], 'poll-option-freq 示例');
    expectError('poll-option-freq', '1,2,3,4,5\n4,6,3,4', /不在选项分值中/, 'poll-option-freq 非选项分值');
    expectError('poll-option-freq', '1,3,2,4,5\n1,2,3,4,5', /严格升序/, 'poll-option-freq 非升序');
    expectError('poll-option-freq', '3\n1,2', /至少需要 2 个选项分值/, 'poll-option-freq 单选项');

    // 9. 满意度指数
    expectContains('poll-satisfaction', byId['poll-satisfaction'].sample,
      ['有效选项 k = 5，总人数 N = 40', '加权均分 = 3.55（按 1–5 计分）', '满意度指数 = 63.8 / 100', '满意率（最高与次高两档）= 57.5%', '非常不满意\t2\t5%\t1', '非常满意\t8\t20%\t5'], 'poll-satisfaction 示例');
    expectContains('poll-satisfaction', '选项,人数\n不满意,1\n满意,3',
      ['加权均分 = 1.75', '满意度指数 = 75 / 100', '满意率（最高与次高两档）= 100%'], 'poll-satisfaction 表头与两档');
    expectError('poll-satisfaction', '不满意,0\n满意,0', /总人数须大于 0/, 'poll-satisfaction 零人数');
    expectError('poll-satisfaction', '不满意,-1\n满意,3', /非负整数/, 'poll-satisfaction 负人数');
    expectError('poll-satisfaction', '满意,1\n满意,2', /选项名重复/, 'poll-satisfaction 重名');
    expectError('poll-satisfaction', '满意,3', /至少需要 2 个满意度选项/, 'poll-satisfaction 单选项');

    // 10. NPS
    expectContains('poll-nps', byId['poll-nps'].sample,
      ['有效评分 N = 20', '推荐者（9–10 分）：11 人，55%', '被动者（7–8 分）：7 人，35%', '贬损者（0–6 分）：2 人，10%', 'NPS = 45'], 'poll-nps 示例');
    expectContains('poll-nps', '10,10,9', ['NPS = 100'], 'poll-nps 全推荐');
    expectContains('poll-nps', '0,1,6', ['NPS = -100'], 'poll-nps 全贬损');
    expectError('poll-nps', '11,9', /0–10 之间/, 'poll-nps 超出 10');
    expectError('poll-nps', '-1,9', /0–10 的整数/, 'poll-nps 负数');
    expectError('poll-nps', '9.5,8', /0–10 的整数/, 'poll-nps 小数');
    expectError('poll-nps', '  ', /请输入 0–10/, 'poll-nps 空输入');

    // 11. IPA
    expectContains('poll-ipa', byId['poll-ipa'].sample,
      ['量表范围 1–5，分界中点 3（≥ 中点记为高）', '价格\t4.6\t2.8\t-1.8\t重点改进（高重要低满意）', '质量\t4.8\t4.5\t-0.3\t优势保持（高重要高满意）', '外观\t2.8\t4.1\t1.3\t可能过度（低重要高满意）', '促销\t2.5\t2.7\t0.2\t低优先级（低重要低满意）', '象限分布：优势保持 2 个；重点改进 1 个；可能过度 1 个；低优先级 1 个'], 'poll-ipa 示例');
    expectContains('poll-ipa', '1,5\nX,3,3\nY,2.9,3', ['X\t3\t3\t0\t优势保持', 'Y\t2.9\t3\t0.1\t可能过度'], 'poll-ipa 中点归高');
    expectError('poll-ipa', '1,5\n价格,6,3', /超出量表范围/, 'poll-ipa 超范围');
    expectError('poll-ipa', '1,5\n价格,4.6', /格式应为/, 'poll-ipa 缺列');
    expectError('poll-ipa', '1,5\n价格,4,3\n价格,3,4', /指标名重复/, 'poll-ipa 重名');

    // 12. 多选频数
    expectContains('poll-multi', byId['poll-multi'].sample,
      ['有效受访者 N = 5，选择总次数 = 13，人均选择 2.6 个', '质量\t4\t30.8%\t80%', '价格\t4\t30.8%\t80%', '服务\t4\t30.8%\t80%', '外观\t1\t7.7%\t20%'], 'poll-multi 示例');
    expectContains('poll-multi', 'A;A;B\nA', ['有效受访者 N = 2，选择总次数 = 3，人均选择 1.5 个', 'A\t2\t66.7%\t100%', 'B\t1\t33.3%\t50%'], 'poll-multi 行内去重');
    expectError('poll-multi', 'A;;B', /空选项/, 'poll-multi 空选项');

    // 13. 多选分组交叉
    expectContains('poll-multi-cross', byId['poll-multi-cross'].sample,
      ['有效受访者 N = 5，分组数 = 2；各组人数：男 = 3，女 = 2', '选项\t男人数\t男普及率\t女人数\t女普及率\t全样本普及率', '质量\t2\t66.7%\t1\t50%\t60%', '价格\t3\t100%\t1\t50%\t80%', '服务\t2\t66.7%\t1\t50%\t60%', '外观\t0\t0%\t2\t100%\t40%'], 'poll-multi-cross 示例');
    expectError('poll-multi-cross', '男质量;价格', /格式应为/, 'poll-multi-cross 缺逗号');
    expectError('poll-multi-cross', '男,', /未填写选项/, 'poll-multi-cross 无选项');
    expectError('poll-multi-cross', '男,A;;B', /空选项/, 'poll-multi-cross 空选项');

    // 14. 多选共现
    expectContains('poll-multi-combo', byId['poll-multi-combo'].sample,
      ['有效受访者 N = 5，不同选项数 = 4，两两组合数 = 6', '质量 + 价格\t3\t60%\t60%', '质量 + 服务\t3\t60%\t60%', '价格 + 服务\t3\t60%\t60%', '质量 + 外观\t1\t25%\t20%', '价格 + 外观\t1\t25%\t20%', '服务 + 外观\t1\t25%\t20%'], 'poll-multi-combo 示例');
    expectError('poll-multi-combo', 'A;A\nA', /至少需要 2 个不同的选项/, 'poll-multi-combo 单选项');
    var many = [];
    for (var mi = 0; mi < 31; mi++) many.push('O' + mi);
    expectError('poll-multi-combo', many.join(';') + '\nO0', /超过 30 个/, 'poll-multi-combo 选项过多');

    // 15. 排序题
    expectContains('poll-rank', byId['poll-rank'].sample,
      ['有效排序 N = 6，选项数 k = 4', '名次\t选项\t平均排名\t首位率\t前三率', '1\t质量\t1.33\t66.7%\t100%', '2\t价格\t1.83\t33.3%\t100%', '3\t服务\t3.17\t0%\t66.7%', '4\t外观\t3.67\t0%\t33.3%'], 'poll-rank 示例');
    expectContains('poll-rank', 'A,B,C\nB,A,C\nA,C,B', ['1\tA\t1.33\t66.7%\t100%', '2\tB\t2\t33.3%\t100%', '3\tC\t2.67\t0%\t100%'], 'poll-rank 逗号分隔');
    expectError('poll-rank', 'A>B\nB>A', /至少需要 3 个选项/, 'poll-rank 选项过少');
    expectError('poll-rank', 'A>B>C\nA>B>D', /不在首行选项中/, 'poll-rank 选项集合不一致');
    expectError('poll-rank', 'A>A>B', /选项重复/, 'poll-rank 行内重复');
    expectError('poll-rank', 'A>>B>C', /空选项/, 'poll-rank 空选项');

    // 16. 区分度
    expectContains('poll-discrimination', byId['poll-discrimination'].sample,
      ['完整作答 N = 10，高分组 3 人、低分组 3 人', '题1\t4.67\t2\t2.67\t良好', '题2\t4.33\t2\t2.33\t良好', '题3\t3\t2.33\t0.67\t一般'], 'poll-discrimination 示例');
    var discSame = run('poll-discrimination', '3,3\n3,3\n3,3\n3,3\n3,3\n3,3');
    ok(/题1\t—\t—\t—\t无变异/.test(discSame), 'poll-discrimination 无变异题应标 —');
    expectError('poll-discrimination', '1,2\n2,3\n3,4\n4,5\n5,5', /至少需要 6 份完整作答/, 'poll-discrimination 样本不足');

    // 17. 直线作答
    expectContains('poll-straightlining', byId['poll-straightlining'].sample,
      ['完整作答 N = 5，剔除含缺失/非数字问卷 1 份', '直线作答 2 份，占 40%', '数据行\t作答模式\t各题得分', '1\t全选 4\t4,4,4,4', '3\t全选 5\t5,5,5,5'], 'poll-straightlining 示例');
    expectContains('poll-straightlining', '3,4\n4,3', ['未发现直线作答'], 'poll-straightlining 无直线作答');
    expectError('poll-straightlining', '3\n4', /至少需要 2 个题项/, 'poll-straightlining 单题');
    expectError('poll-straightlining', '4,\n,4', /没有完整作答问卷/, 'poll-straightlining 无完整问卷');

    // 18. 代表性检验
    expectContains('poll-represent', byId['poll-represent'].sample,
      ['类别\t样本人数\t样本占比\t总体占比\t期望人数\t卡方贡献', '男\t60\t60%\t50%\t50\t2', '女\t40\t40%\t50%\t50\t2', '总样本 N = 100，类别数 = 2，自由度 df = 1', 'χ² = 4，p = 0.0455', '结论（α=0.05）：样本结构与总体构成存在显著差异'], 'poll-represent 示例');
    expectContains('poll-represent', '男,50,50\n女,50,50', ['χ² = 0，p = 1', '未发现样本结构与总体构成存在显著差异'], 'poll-represent 完全一致');
    expectContains('poll-represent', 'A,10,20\nB,30,30\nC,60,50', ['自由度 df = 2', 'χ² = 7，p = 0.0302', '存在显著差异'], 'poll-represent 三类');
    expectContains('poll-represent', '男,5,50\n女,5,50', ['χ² = 0，p = 1', '未发现样本结构与总体构成存在显著差异'], 'poll-represent 期望恰为 5');
    expectError('poll-represent', '男,60,50\n女,40,40', /总体占比之和/, 'poll-represent 占比和不为 100');
    expectError('poll-represent', '男,4,50\n女,4,50', /期望人数/, 'poll-represent 期望频数不足');
    expectError('poll-represent', '男,6.5,50\n女,3.5,50', /非负整数/, 'poll-represent 人数非整数');
    expectError('poll-represent', '男,6,50\n男,4,50', /类别名重复/, 'poll-represent 类别重复');

    // 19. 加权与设计效应
    expectContains('poll-weight', byId['poll-weight'].sample,
      ['有效样本 n = 5，权重和 Σw = 6', '加权均值 = 85', '加权标准差（加权总体，除以 Σw）= 14.4338', 'Kish 设计效应 DEFF = 1.181', '有效样本量 n / DEFF = 4.24'], 'poll-weight 示例');
    expectContains('poll-weight', '80,1\n90,1\n70,1', ['加权均值 = 80', '加权标准差（加权总体，除以 Σw）= 8.165', 'Kish 设计效应 DEFF = 1（', '有效样本量 n / DEFF = 3'], 'poll-weight 等权');
    expectContains('poll-weight', '80,2\n90,2\n70,2', ['加权均值 = 80', '加权标准差（加权总体，除以 Σw）= 8.165', 'Kish 设计效应 DEFF = 1（', 'n = 3'], 'poll-weight 权重缩放不变');
    expectError('poll-weight', '80,0\n90,1', /大于 0/, 'poll-weight 零权重');
    expectError('poll-weight', '80,-1\n90,1', /大于 0/, 'poll-weight 负权重');
    expectError('poll-weight', '80,abc\n90,1', /不是有效数字/, 'poll-weight 非数字权重');
    expectError('poll-weight', '80,1,2\n90,1', /两列/, 'poll-weight 列数错误');

    // 20. 样本量
    expectContains('poll-sample-size', byId['poll-sample-size'].sample,
      ['无限总体样本量 n0 = 384.15', '有限总体校正后样本量 n = 369.97（总体规模 N = 10000）', '设计效应 DEFF = 1.2 校正后所需有效样本 = 444 份（向上取整）', '按预计有效回收率 80% 放大，计划发放问卷 = 555 份（向上取整）'], 'poll-sample-size 示例');
    expectContains('poll-sample-size', '0.5,0.95,5,0,1,1',
      ['不做有限总体校正（N = 0，视为无限总体）', '设计效应 DEFF = 1 校正后所需有效样本 = 385 份（向上取整）', '按预计有效回收率 100% 放大，计划发放问卷 = 385 份（向上取整）'], 'poll-sample-size 无限总体');
    expectContains('poll-sample-size', '0.5,0.95,5,1000,1.2,0.3',
      ['注意：计划发放数 1114 超过总体规模 1000', '预计有效样本约 300 份，仍低于所需有效样本 334 份'], 'poll-sample-size 发放数超总体提示');
    expectError('poll-sample-size', '0.5,0.95,5,10000,1.2', /请按顺序输入 6 个数值/, 'poll-sample-size 参数个数');
    expectError('poll-sample-size', '0,0.95,5,0,1,1', /预期比例/, 'poll-sample-size p=0');
    expectError('poll-sample-size', '1,0.95,5,0,1,1', /预期比例/, 'poll-sample-size p=1');
    expectError('poll-sample-size', '0.5,0.8,5,0,1,1', /置信水平仅支持/, 'poll-sample-size 置信水平');
    expectError('poll-sample-size', '0.5,0.95,0,0,1,1', /允许误差/, 'poll-sample-size E=0');
    expectError('poll-sample-size', '0.5,0.95,5,-1,1,1', /总体规模/, 'poll-sample-size N 为负');
    expectError('poll-sample-size', '0.5,0.95,5,100.5,1,1', /总体规模/, 'poll-sample-size N 非整数');
    expectError('poll-sample-size', '0.5,0.95,5,0,0.9,1', /设计效应/, 'poll-sample-size DEFF<1');
    expectError('poll-sample-size', '0.5,0.95,5,0,1,0', /有效回收率/, 'poll-sample-size 回收率为 0');
    expectError('poll-sample-size', '0.5,0.95,5,0,1,1.2', /有效回收率/, 'poll-sample-size 回收率>1');

}
{
    const DEMO=byId['mcd-entropy'].sample,DEMO_W=byId['mcd-topsis'].sample
    const result=(id,input,label)=>label?byId[id].actions[label](input):run(id,input)
    const eq=(id,input,want,label)=>assert.equal(result(id,input,label),want,id)
    const has=(id,input,re,label)=>assert.match(result(id,input,label),re,id)
    const throws=(id,input,re,label)=>assert.throws(()=>result(id,input,label),re,id)
    /* 1 熵权法 */
    eq('mcd-entropy', DEMO, [
      '指标\t信息熵\t差异系数\t权重',
      '价格\t0.5887\t0.4113\t0.3321',
      '质量\t0.5700\t0.4300\t0.3472',
      '交期\t0.6028\t0.3972\t0.3207',
    ].join('\n'))
    has('mcd-entropy', '方案,指标1,指标2\nA,1,5\nB,2,5\nC,3,5', /指标2\t1\.0000\t0\.0000\t0\.0000/)
    throws('mcd-entropy', '方案,甲,乙\nA,1,2\nB,1,2', /无法确定/)
    throws('mcd-entropy', '方案,甲,乙\n权重,0.5,0.5\nA,1,2\nB,2,3', /不使用权重行/)

    /* 2 CRITIC */
    eq('mcd-critic', DEMO, [
      '指标\t标准差\t冲突性\t信息量\t权重',
      '价格\t0.4086\t1.9386\t0.7920\t0.2458',
      '质量\t0.4086\t3.5622\t1.4553\t0.4517',
      '交期\t0.4110\t2.3706\t0.9742\t0.3024',
    ].join('\n'))
    has('mcd-critic', '方案,指标1,指标2\nA,1,5\nB,2,5\nC,4,5', /指标2\t0\.0000\t0\.0000\t0\.0000\t0\.0000/)
    throws('mcd-critic', '方案,甲,乙\nA,1,2\nB,1,2', /无差异或完全正相关/)
    throws('mcd-critic', '方案,甲,乙\nA,1,1\nB,2,2', /无差异或完全正相关/)

    /* 3 变异系数法 */
    eq('mcd-cv', DEMO, [
      '指标\t均值\t标准差\t变异系数\t权重',
      '价格\t0.5111\t0.4086\t0.7993\t0.3323',
      '质量\t0.4889\t0.4086\t0.8357\t0.3474',
      '交期\t0.5333\t0.4110\t0.7706\t0.3203',
    ].join('\n'))
    has('mcd-cv', '方案,指标1,指标2\nA,1,5\nB,3,5', /指标2\t0\.0000\t0\.0000\t0\.0000\t0\.0000/)

    /* 4 AHP */
    eq('mcd-ahp', '指标,价格,质量,交期\n价格,1,2,5\n质量,1/2,1,3\n交期,1/5,1/3,1', [
      '指标\t权重',
      '价格\t0.5816',
      '质量\t0.3090',
      '交期\t0.1095',
      '最大特征根 λmax=3.0037，CI=0.0018，RI=0.52，CR=0.0036，一致性检验通过（CR ≤ 0.1）',
    ].join('\n'))
    eq('mcd-ahp', '1,1/3\n3,1', ['指标\t权重', '指标1\t0.2500', '指标2\t0.7500',
      '最大特征根 λmax=2.0000，CI=0.0000，RI=0.00，CR=0.0000，一致性检验通过（CR ≤ 0.1）'].join('\n'))
    has('mcd-ahp', '1,9,1/9\n1/9,1,9\n9,1/9,1', /一致性检验未通过/)
    throws('mcd-ahp', '1,2\n3,1', /正互反矩阵/)
    throws('mcd-ahp', '2,1\n1,1', /主对角线/)
    throws('mcd-ahp', '1,0\n0,1', /必须大于 0/)
    throws('mcd-ahp', '1,1/0\n0,1', /分母不能为 0/)
    throws('mcd-ahp', '1', /至少需要 2 行/)
    throws('mcd-ahp', '甲,乙\n1,2\n3,4\n5,6', /方阵/)

    /* 5 环比评分法 */
    eq('mcd-g1', '1.4,1.2,1.1', [
      '指标\t相对权重\t归一化权重',
      '指标1\t1.8480\t0.3508',
      '指标2\t1.3200\t0.2506',
      '指标3\t1.1000\t0.2088',
      '指标4\t1.0000\t0.1898',
    ].join('\n'))
    eq('mcd-g1', '1.4，1.2\n1.1', [
      '指标\t相对权重\t归一化权重',
      '指标1\t1.8480\t0.3508',
      '指标2\t1.3200\t0.2506',
      '指标3\t1.1000\t0.2088',
      '指标4\t1.0000\t0.1898',
    ].join('\n'))
    throws('mcd-g1', '0.5,200', /0\.01~100/)
    throws('mcd-g1', '0', /0\.01~100/)
    throws('mcd-g1', '', /输入为空/)
    throws('mcd-g1', Array(20).fill('1.2').join(','), /1~19 个/)

    /* 6 组合赋权 */
    eq('mcd-combine', '指标,价格,质量,交期,服务\n主观,0.4,0.3,0.2,0.1\n客观,0.2,0.3,0.35,0.15\n系数,0.6', [
      '指标\t主观权重\t客观权重\t组合权重',
      '价格\t0.4000\t0.2000\t0.3200',
      '质量\t0.3000\t0.3000\t0.3000',
      '交期\t0.2000\t0.3500\t0.2600',
      '服务\t0.1000\t0.1500\t0.1200',
      '组合系数 α=0.6000（组合权重 = α×主观归一化权重 + (1-α)×客观归一化权重）',
    ].join('\n'))
    eq('mcd-combine', '主观,1,1,2\n客观,3,2,1', [
      '指标\t主观权重\t客观权重\t组合权重',
      '指标1\t0.2500\t0.5000\t0.3750',
      '指标2\t0.2500\t0.3333\t0.2917',
      '指标3\t0.5000\t0.1667\t0.3333',
      '组合系数 α=0.5000（组合权重 = α×主观归一化权重 + (1-α)×客观归一化权重）',
    ].join('\n'))
    throws('mcd-combine', '主观,1,1\n客观,1,1\n系数,1.2', /0~1/)
    throws('mcd-combine', '主观,1,1\n客观,1,2,3', /应与指标数/)
    throws('mcd-combine', '主观,1,-1\n客观,1,2', /不能为负/)
    throws('mcd-combine', '主观,1,1', /缺少/)

    /* 7 权重归一化 */
    eq('mcd-weight-norm', '指标,权重\n价格,35\n质量,25\n交期,20\n服务,20', [
      '指标\t原始权重\t归一化权重\t占比',
      '价格\t35.0000\t0.3500\t35.00%',
      '质量\t25.0000\t0.2500\t25.00%',
      '交期\t20.0000\t0.2000\t20.00%',
      '服务\t20.0000\t0.2000\t20.00%',
      '原始合计：100；归一化后合计：1',
    ].join('\n'))
    eq('mcd-weight-norm', '1,3', ['指标\t原始权重\t归一化权重\t占比', '指标1\t1.0000\t0.2500\t25.00%', '指标2\t3.0000\t0.7500\t75.00%', '原始合计：4；归一化后合计：1'].join('\n'))
    throws('mcd-weight-norm', '指标,权重\n甲,-1\n乙,2', /不能为负/)
    throws('mcd-weight-norm', '0,0', /之和必须大于 0/)
    throws('mcd-weight-norm', '指标,权重\n甲,1\n甲,2', /重复/)
    throws('mcd-weight-norm', '指标,权重\n甲,1', /至少需要 2 个指标/)

    /* 8 标准化 */
    eq('mcd-standardize', DEMO, [
      '方案\t价格\t质量\t交期',
      'A\t0.0000\t1.0000\t0.0000',
      'B\t1.0000\t0.4667\t0.6000',
      'C\t0.5333\t0.0000\t1.0000',
    ].join('\n'), '极差标准化')
    eq('mcd-standardize', DEMO, [
      '方案\t价格\t质量\t交期',
      'A\t-1.2510\t1.2510\t-1.2978',
      'B\t1.1966\t-0.0544\t0.1622',
      'C\t0.0544\t-1.1966\t1.1355',
    ].join('\n'), 'Z-score 标准化')
    eq('mcd-standardize', DEMO, [
      '方案\t价格\t质量\t交期',
      'A\t-0.6363\t0.6294\t0.4813',
      'B\t-0.5170\t0.5734\t0.5845',
      'C\t-0.5726\t0.5245\t0.6532',
    ].join('\n'), '向量归一化')
    eq('mcd-standardize', '方案,甲,乙\nA,5,2\nB,5,4', ['方案\t甲\t乙', 'A\t0.0000\t0.0000', 'B\t0.0000\t1.0000'].join('\n'), '极差标准化')
    eq('mcd-standardize', '方案,甲,乙\nA,5,2\nB,5,4', ['方案\t甲\t乙', 'A\t0.0000\t-1.0000', 'B\t0.0000\t1.0000'].join('\n'), 'Z-score 标准化')
    throws('mcd-standardize', '方案,甲,乙\n权重,0.5,0.5\nA,1,2\nB,2,3', /不使用权重行/)

    /* 9 TOPSIS */
    eq('mcd-topsis', DEMO_W, [
      '排名\t方案\t贴近度\t正理想距离\t负理想距离',
      '1\tB\t0.6884\t0.0266\t0.0587',
      '2\tC\t0.5987\t0.0386\t0.0575',
      '3\tA\t0.3093\t0.0703\t0.0315',
    ].join('\n'))
    throws('mcd-topsis', '方案,甲,乙\nA,1,2\nB,1,2', /无差异/)

    /* 10 SAW */
    eq('mcd-saw', DEMO_W, ['排名\t方案\t综合得分', '1\tB\t72.00', '2\tC\t51.33', '3\tA\t30.00'].join('\n'))
    eq('mcd-saw', '方案,甲,乙\nA,1,2\nB,1,2', ['排名\t方案\t综合得分', '1\tA\t0.00', '1\tB\t0.00'].join('\n'))

    /* 11 WASPAS */
    eq('mcd-waspas', DEMO_W, [
      '排名\t方案\t综合得分\tWSM得分\tWPM得分',
      '1\tB\t70.16\t72.03\t68.29',
      '2\tC\t30.59\t51.38\t9.79',
      '3\tA\t15.43\t30.07\t0.79',
    ].join('\n'))

    /* 12 VIKOR */
    const vikorBase = ['排名\t方案\tQ值\tS值\tR值', '1\tB\t0.0000\t0.2800\t0.1600']
    eq('mcd-vikor', DEMO_W, [...vikorBase, '2\tC\t0.5377\t0.4867\t0.3000', '3\tA\t1.0000\t0.7000\t0.4000'].join('\n'), '折中 v=0.5')
    eq('mcd-vikor', DEMO_W, [...vikorBase, '2\tC\t0.5194\t0.4867\t0.3000', '3\tA\t1.0000\t0.7000\t0.4000'].join('\n'), '偏重多数 v=0.7')
    eq('mcd-vikor', DEMO_W, [...vikorBase, '2\tC\t0.5560\t0.4867\t0.3000', '3\tA\t1.0000\t0.7000\t0.4000'].join('\n'), '偏重遗憾 v=0.3')
    eq('mcd-vikor', '方案,甲,乙\nA,1,2\nB,1,2', ['排名\t方案\tQ值\tS值\tR值', '1\tA\t0.0000\t0.0000\t0.0000', '1\tB\t0.0000\t0.0000\t0.0000'].join('\n'), '折中 v=0.5')

    /* 13 MOORA */
    eq('mcd-moora', DEMO_W, ['排名\t方案\t比率得分', '1\tB\t0.1406', '2\tC\t0.1243', '3\tA\t0.0787'].join('\n'))

    /* 14 MABAC */
    eq('mcd-mabac', DEMO_W, ['排名\t方案\t边界距离和', '1\tB\t0.2673', '2\tC\t0.0607', '3\tA\t-0.1527'].join('\n'))
    eq('mcd-mabac', '方案,甲,乙\nA,1,2\nB,1,2', ['排名\t方案\t边界距离和', '1\tA\t0.0000', '1\tB\t0.0000'].join('\n'))

    /* 15 GRA */
    eq('mcd-gra', DEMO_W, ['排名\t方案\t关联度', '1\tB\t0.7118', '2\tC\t0.6069', '3\tA\t0.5333'].join('\n'))
    eq('mcd-gra', '方案,甲,乙\nA,1,2\nB,1,2', ['排名\t方案\t关联度', '1\tA\t1.0000', '1\tB\t1.0000'].join('\n'))

    /* 16 模糊综合评价 */
    eq('mcd-fce', '指标,优,良,中,差\n权重,0.4,0.3,0.3\n分值,96,82,68,55\n教学,0.5,0.3,0.15,0.05\n师资,0.4,0.35,0.2,0.05\n课程,0.35,0.4,0.2,0.05', [
      '综合得分：84.08（满分 100）',
      '等级\t综合隶属度',
      '优\t0.4250',
      '良\t0.3450',
      '中\t0.1800',
      '差\t0.0500',
    ].join('\n'))
    eq('mcd-fce', '指标,好,差\n分值,100,0\n单一,0.6,0.6\n双项,0.9,0.3', [
      '综合得分：62.50（满分 100）',
      '等级\t综合隶属度',
      '好\t0.6250',
      '差\t0.3750',
    ].join('\n'))
    throws('mcd-fce', '指标,好,差\n权重,0.5,0.3,0.2\n分值,100,0\n甲,0.5,0.5', /权重个数/)
    throws('mcd-fce', '指标,好,差\n甲,0.5,0.5', /缺少「分值/)
    throws('mcd-fce', '指标,好,差\n分值,100,0\n甲,0.5,1.5', /隶属度须在 0~1/)
    throws('mcd-fce', '指标,好,差\n分值,101,0\n甲,0.5,0.5', /分值须在 0~100/)
    throws('mcd-fce', '指标,好,差\n分值,100,0\n甲,0,0', /之和须大于 0/)

    /* 17 RSR */
    eq('mcd-rsr', '方案,成本,质量,交期\n权重,0.3,0.4,0.3\nA,2,1,3\nB,3,2,1\nC,1,3,2\nD,2,2,2', [
      '排名\t方案\tRSR',
      '1\tA\t0.7750',
      '2\tB\t0.7500',
      '2\tD\t0.7500',
      '4\tC\t0.7250',
    ].join('\n'))
    throws('mcd-rsr', '方案,甲,乙\nA,1,4\nB,2,2\nC,3,1', /须在 1~3 之间/)
    throws('mcd-rsr', '方案,甲,乙\nA,0,1\nB,2,2\nC,3,3', /正整数/)
    throws('mcd-rsr', '方案,甲,乙\nA,1.5,1\nB,2,2\nC,3,3', /正整数/)

    /* 18 Borda */
    eq('mcd-borda', '方案,评委1,评委2,评委3\nA,1,2,2\nB,2,1,3\nC,3,3,1', ['排名\t方案\tBorda得分', '1\tA\t4', '2\tB\t3', '3\tC\t2'].join('\n'))
    eq('mcd-borda', '方案,评委1,评委2\nA,1,2\nB,2,1', ['排名\t方案\tBorda得分', '1\tA\t1', '1\tB\t1'].join('\n'))
    throws('mcd-borda', '方案,评委1,评委2\nA,1,4\nB,2,1\nC,3,2', /须在 1~3 之间/)

    /* 19 Copeland */
    eq('mcd-copeland', '方案,评委1,评委2,评委3\nA,1,2,2\nB,2,1,3\nC,3,3,1', [
      '排名\t方案\t科普兰得分\t胜\t负\t平',
      '1\tA\t2\t2\t0\t0',
      '2\tB\t0\t1\t1\t0',
      '3\tC\t-2\t0\t2\t0',
    ].join('\n'))
    eq('mcd-copeland', '方案,评委1,评委2\nA,1,2\nB,2,1', [
      '排名\t方案\t科普兰得分\t胜\t负\t平',
      '1\tA\t0\t0\t0\t1',
      '1\tB\t0\t0\t0\t1',
    ].join('\n'))

    /* 20 DEMATEL */
    eq('mcd-dematel', '指标,价格,质量,交期,服务\n价格,0,2,3,1\n质量,1,0,2,1\n交期,2,1,0,2\n服务,3,2,2,0', [
      '排名\t指标\t中心度\t原因度\t影响度\t被影响度\t权重',
      '1\t交期\t7.7063\t-0.9368\t3.3848\t4.3216\t0.2738',
      '2\t价格\t7.4396\t-0.0586\t3.6905\t3.7491\t0.2643',
      '3\t服务\t7.1143\t1.5158\t4.3151\t2.7993\t0.2528',
      '4\t质量\t5.8848\t-0.5204\t2.6822\t3.2026\t0.2091',
    ].join('\n'))
    throws('mcd-dematel', '5,0\n0,5', /0~4/)
    throws('mcd-dematel', '0,0\n0,0', /不能全为 0/)
    throws('mcd-dematel', '0,1\n1,0', /奇异/)
    throws('mcd-dematel', '0,0,0\n0,0,0\n0,0,0', /不能全为 0/)

    /* 公共解析：列数、数字格式、规模与保留字 */
    throws('mcd-topsis', '方案,甲,乙\nA,1\nB,2,3', /应为 3 列/)
    throws('mcd-topsis', '方案,甲,乙\nA,1,x\nB,2,3', /不是有效数字/)
    throws('mcd-topsis', '方案,甲,乙\nA,1,2', /至少需要 2 个方案/)
    throws('mcd-topsis', '方案,甲,甲\nA,1,2\nB,3,4', /指标名称不能重复/)
    throws('mcd-topsis', '方案,甲,乙\nA,1,2\nA,3,4', /方案名称重复/)
    throws('mcd-topsis', '方案,甲,乙\n方向,中,效益\nA,1,2\nB,3,4', /方向须为/)
    throws('mcd-topsis', '方案,甲,乙\n权重,-0.1,1.1\nA,1,2\nB,3,4', /不能为负/)
    throws('mcd-topsis', '方案,甲,乙\n权重,0,0\nA,1,2\nB,3,4', /之和必须大于 0/)
    throws('mcd-topsis', '方案,' + Array.from({ length: 31 }, (_, i) => '指标' + (i + 1)).join(',') + '\nA,' + Array(31).fill(1).join(','), /2~30/)
    throws('mcd-topsis', '方案,甲,乙\n' + Array.from({ length: 201 }, (_, i) => 'P' + i + ',1,1').join('\n'), /不能超过 200/)
    throws('mcd-topsis', 'x'.repeat(300001), /输入过长/)
    throws('mcd-topsis', '', /输入为空/)
    throws('mcd-borda', '方案,评委1,评委2\n' + Array.from({ length: 61 }, (_, i) => 'P' + i + ',1,1').join('\n'), /不能超过 60/)
    throws('mcd-borda', '方案', /评委数量须在/)

}
assert.equal(tools.length,3530)
assert.match(run('timetable-transfer-date','2026-12-31 23:55\n00:10|15'),/2027-01-01 00:10.*间隔 15 分.*满足/)
assert.match(run('moving-unpack-box-check','A1,杯子,5\n\nA1,杯子,3,完好'),/短少.*差 -2 件/)
assert.match(run('library-loan-due','2024-02-28|1|1|1|2'),/原到期日：2024-02-29.*当前到期日：2024-03-01/s)
assert.match(run('tabletop-dice-sum-dist','2,6,7'),/和≥7 共 21 种.*和 7：6 种/s)
assert.match(run('barcodes-batch-check','\nABC\n(00)036000291452\n036000291452'),/第 2 行：无效.*第 3 行：无效.*第 4 行：036000291452 → 有效/s)
assert.match(run('barcodes-batch-fix','306000291452'),/换位：036000291452/)
assert.match(run('barcodes-serial-range','99999999999999999998,99999999999999999999,1,20'),/共 2 个号码\n99999999999999999998\n99999999999999999999$/)
assert.match(run('solar-self-use','0,0,12'),/自用率 = 无定义；自给率 = 0 %；网购电量 = 12 kWh/)
assert.match(run('solar-self-use','10,10,0'),/自用率 = 0 %；自给率 = 无定义/)
assert.throws(()=>run('solar-self-use','0,1,12'),/不能大于/)
assert.match(run('solar-daily-yield','5,4,80'),/16 kWh/)
for(const t of tools.filter(t=>t.id.startsWith('fixtures-'))){
  assert.equal(run(t.id,t.sample),run(t.id,t.sample),t.id)
}
const pairRows=run('fixtures-pairwise','os=linux|win\nbrowser=a|b\nmode=x|y').split('\n')
assert.match(pairRows.pop(),/12\/12/)
assert(pairRows.every(row=>row.split(',').length===4))
assert.equal(run('mailtext-header-encoded-word','=?UTF-8?B?5L2g?= =?UTF-8?Q?=E5=A5=BD?='),'你好')
assert.match(run('mailtext-timeline','2024-01-01T00:30:00Z\t后\n2024-01-01T08:00:00+08:00\t前'),/首封\t前\n2\t.*30 分\t后/)
assert.throws(()=>run('mailtext-date-parse','2023-02-29T00:00:00Z'),/不存在/)
assert.equal(run('configs-redact','export API_KEY="demo" # note'),'export API_KEY="******" # note')
assert.match(run('configs-redact-scan','password value'),/password（口令密码）/)
assert.throws(()=>run('configs-env-check','A=1\nA=2'),/重复/)
assert.throws(()=>run('configs-env-expand','A=$B\nB=$A'),/循环/)
assert.throws(()=>run('configs-env-expand','A0=x\n'+Array.from({length:18},(_,i)=>'A'+(i+1)+'=$A'+i+'$A'+i).join('\n')),/20 万/)
assert.match(run('motoring-full-tank-economy','100,40,1\n200,5,0\n300,10,1\n400,8,0'),/有效里程 200\.00 km.*综合油耗 7\.50/)
assert.throws(()=>run('motoring-odometer-intervals','100\n99'))
assert.match(run('motoring-charge-loss','60,20.2,20.3,0.06,1'),/充电效率 100\.00%/)
assert.throws(()=>run('motoring-charge-loss','60,20.2,20.3,0.05,1'),/桩端输入电量/)
assert.match(run('palette-delta-e2000','#123456,#123456'),/ΔE2000 = 0（/)
assert.equal(run('vectorart-abs','m1 2 h3 v4 z'),'M 1 2 L 4 2 L 4 6 Z')
assert.equal(run('bib-doi-bare','https://doi.org/10.1000/xyz123'),'10.1000/xyz123')
assert.match(run('layout-room-diagonal','3,4,2.8'),/地面对角线 5 m/)
assert.match(run('tiling-tile-grid','360,300,60,60,2'),/整砖 20 片、切砖 10 片/)
assert.match(run('sqltext-like-escape','a_b%'),/a!_b!%/)
assert.equal(JSON.parse(run('schema-infer','{"id":7}')).properties.id.type,'integer')
assert.match(run('regression-through-origin','1,3\n2,6\n3,9'),/ŷ = 3·x.*SSE = 0/)
assert.match(run('cluster-kmeans','k=2\n0,0\n0,1\n5,5\n5,6'),/SSE = 1；/)
assert.match(run('corpus-gloss-check','模型=model\n\n模型 ||| model\n模型 ||| system'),/一致率 50/)
assert.match(run('publishing-mixed-punct','你好,世界。'),/第 1 行第 3 列/)
assert.match(run('localization-placeholder-parity','{a} {a}\n{a}'),/原文 2 次，译文 1 次/)
assert.match(run('localization-placeholder-types','%ld\n%d'),/类型不一致/)
assert.match(run('localization-positional-gap','{10000}'),/\{0\}–\{9999\}/)
assert.throws(()=>run('localization-positional-gap','{9007199254740993}'),/安全整数/)
assert.match(run('perf-latency-summary',Array.from({length:100},(_,i)=>100-i).join(',')),/90 \/ 95 \/ 99 ms/)
assert.match(run('perf-rps-timeline','1714521620\n1714521600100'),/最长连续空档：19 秒/)
assert.equal(run('logs-collapse-repeat','A\nA\nB\nA'),'A  [×2]\nB\nA')
assert.equal(run('logs-daily-active','2024-02-28 a\n2024-03-01 b').match(/前一天无记录/g).length,2)
assert.match(run('logs-daily-active','2024-02-29 a\n2024-02-29 a\n2024-03-01 a\n2024-03-01 b'),/按日去重：3 人次.*最后一天较前一天变化：\+100%/s)
assert.match(run('pottery-shrink-tolerance','89,1,10,12'),/唯一湿坯长度约 100 mm/)
assert.match(run('pottery-shrink-comp','81,10,10'),/湿坯成形长 100 mm.*总收缩率 19%/)
assert.match(run('beads-bracelet-pattern','160,8,4,4'),/主珠 18、配珠 4.*余 0 mm/)
assert.match(run('beads-pegboard-minis','13,11,6,5,1'),/共 4 个小图案.*余量 0×0 格/)
assert.match(run('pantry-mealprep-pack','300,900,7'),/需 3 个盒.*末盒 1 餐/)
assert.match(run('pantry-dumpling-wrap','205,20,15'),/可包 10 只.*剩余馅料 5 g，剩余饺子皮 5 张/)
assert.match(run('pantry-list-packs','米,0.3,0.1,kg\n面,501,250,g'),/米：3 包.*面：3 包.*余 249 g.*合计 6 包/)
assert.match(run('pantry-list-groupbuy','0.01\n甲,1\n乙,1'),/甲：商品 1.00 元 \+ 运费 0.01 元.*乙：商品 1.00 元 \+ 运费 0.00 元.*2.01 元$/)
assert.match(run('retail-basket-size','1,1\n5,1'),/中位件数：3 件/)
assert.match(run('retail-basket-size','1,1\n5,2'),/中位件数：5 件/)
assert.match(run('retail-dwell-bands','15,2\n4,2'),/中位停留：9\.5 分钟/)
assert.match(run('retail-pair-lift','A,B\n1,A,B\n2,A\n3,C'),/提升度：1\.5 倍/)
assert.match(run('lodging-occupancy-trend','A,1,1\nB,0,9'),/加权出租率 10%\n日均出租率（简单平均）：50%/)
assert.match(run('lodging-turnover-count','0,10,10'),/无退房/)
assert.match(run('running-lap-pace','5000,400,20:00'),/12 圈 \+ 200 m.*1:36.*4:00\/km/)
assert.match(run('running-swim-target-pace','6:00,400'),/1:30.*0:45.*6:00$/)
assert.throws(()=>run('running-lap-pace','5000,400,19:60'),/秒数/)
assert.match(run('ball-tennis-tiebreak','8,8,7'),/平分/)
assert.match(run('ball-tennis-tiebreak','10,11,10'),/B 占先，再得 1 分即可赢下抢十/)
assert.throws(()=>run('ball-tennis-tiebreak','10,8,7'),/已结束/)
{
  const header='姓名,A,B\n满分,10,10\n'
  for(const id of ['grading-item-discrimination','grading-teach-triage']){
    assert.throws(()=>run(id,header+'甲,10,0\n乙,0,10'),/重叠/)
    const result=run(id,header+'甲,10,0\n乙,0,10\n丙,0,0')
    assert.match(result,/高分组 2 人、低分组 1 人/)
    assert.equal(result,run(id,header+'乙,0,10\n甲,10,0\n丙,0,0'))
  }
  assert.match(run('grading-rank-list','姓名,成绩\n甲,88\n乙,88\n丙,0'),/1,甲,88\n1,乙,88\n3,丙,0/)
  assert.throws(()=>run('grading-rank-list','姓名,成绩\n甲,缺考'),/有效数字/)
  const names=['甲','乙','丙','丁','戊','己','庚']
  for(let seed=1;seed<=30;seed++){
    const result=run('roster-group-random',[seed+',3',...names].join('\n'))
    assert.deepEqual(result.match(/[甲乙丙丁戊己庚]/g).sort(),names.slice().sort())
  }
}
assert.match(run('tracks-midpoint','0,179\n0,-179'),/经度 180\.000000°/)
assert.match(run('tracks-position-at-time','3\n0,-179,0\n0,179,4'),/经度 179\.500000°/)
assert.match(run('terrain-lonlat-tile','0,0,10'),/x=512，y=512/)
assert.match(run('markov-branching-extinct','0,1'),/q = 0；/)
assert.match(run('markov-branching-extinct','0.5,0,0.5'),/q = 1；/)
assert.match(run('markov-branching-extinct','0.3,0.1,0,0.6'),/q = 0\.3660254/)
assert.match(run('distributions-normal-q','0,1,0.975'),/1\.95996398/)
assert.match(run('circuits-rc-lpf','1,1,'+(500/Math.PI)),/0\.7071.*-3\.010.*-45/)
assert.match(run('circuits-butterworth-q','3'),/1 个实数极点.*Q = 1$/)
assert.match(run('comms-shannon','20,0'),/20 Mbps/)
assert.match(run('comms-fm-carson','75,15'),/180 kHz/)
assert.match(run('comms-dds-ftw','128,16,32'),/536870912.*频率误差 0 Hz/)
assert.throws(()=>run('comms-dds-ftw','128,64,32'),/奈奎斯特/)
assert.match(run('knitting-gauge-convert','101,121,20,30,21,31'),/应起 107 针、织 126 行/)
assert.match(run('knitting-chart-repeat-width','50,20,12,2'),/8 组完整循环.*起 100 针/)
assert.throws(()=>run('knitting-chart-repeat-width','5,20,8,2'),/排不下/)
assert.match(run('knitting-yarn-from-length','440,220,50'),/4 团/)
assert.match(run('knitting-yarn-from-length','441,220,50'),/5 团/)
assert.match(run('audio-resample-ratio','48,44.1,10'),/480000 个.*441000 个.*-39000 个/)
assert.match(run('audio-mix-bus','-12,2,1'),/-5\.98 dBFS/)
assert.match(run('stage-projector-brightness','3000,10,1'),/300\.0 lx.*95\.49 cd/)
assert.match(run('stage-dmx-address','1,16,33'),/Universe 2 的 1～16/)
assert.doesNotMatch(run('stage-power-load','1000,10,220,1,1'),/建议断路器/)
{
  const id='calendarlist-rrule-expand'
  const dates=(start,rule)=>run(id,byId[id].sample.replaceAll('20260302',start)
    .replace('DAILY;COUNT=3',rule+';COUNT=3')).match(/\d{4}-\d\d-\d\d/g)
  assert.deepEqual(dates('20260131','MONTHLY'),['2026-01-31','2026-03-31','2026-05-31'])
  assert.deepEqual(dates('20240229','YEARLY'),['2024-02-29','2028-02-29','2032-02-29'])
  assert.deepEqual(dates('20260130','MONTHLY;BYDAY=-1FR'),['2026-01-30','2026-02-27','2026-03-27'])
  assert.deepEqual(dates('20260131','MONTHLY;BYMONTHDAY=-1'),['2026-01-31','2026-02-28','2026-03-31'])
  assert.deepEqual(dates('20260302','MONTHLY;BYDAY=MO'),['2026-03-02','2026-03-09','2026-03-16'])
  const card='BEGIN:VCARD\nVERSION:3.0\nFN:'+'张三🌻'.repeat(30)+'\nEND:VCARD'
  const folded=run('contacts-vcard-fold',card)
  assert(folded.split(/\r?\n/).every(l=>Buffer.byteLength(l)<=75))
  assert.equal(run('contacts-vcard-unfold',folded).replace(/\r/g,''),card)
  assert.match(run('vibration-spring-mass','2,18'),/ω = 3 rad/)
  assert.match(run('electromag-null-point','1,9,8'),/q₁ = 2 m/)
}
assert.deepEqual(run('release-semver-sort','1.0.0\n1.0.0-9007199254740993\n1.0.0-9007199254740992').split('\n').slice(1),
  ['1.0.0-9007199254740992','1.0.0-9007199254740993','1.0.0'])
assert.match(run('release-semver-bump','9007199254740992.0.0 major'),/9007199254740993\.0\.0$/)
assert.match(run('release-semver-bump','1.0.0-rc.9007199254740992 pre'),/rc\.9007199254740993$/)
assert.match(run('release-semver-range','^0.2.0 | 0.3.0'),/未命中/)
assert.equal(run('release-changelog-extract','1.0.0\n## [1.1.0] - 2025-04-01\n### Added\n- 新功能\n## [1.0.0] - 2025-03-01\n### Added\n- 首版').includes('新功能'),false)

assert.equal(run('numan-boole','1\n0,1,16,81,256'),'204.8')
assert.match(run('numan-romberg','1\n0,1,16,81,256'),/积分估计 204\.8$/)
assert.throws(()=>run('numan-romberg','1\n0,1,4,9'))

assert.throws(()=>run('logic-gate','2,1'))
for(const a of [0,1])for(const b of [0,1])for(const c of [0,1]){
  const bits=(a+b+c).toString(2).padStart(2,'0')
  assert(run('logic-full-adder',[a,b,c].join(',')).endsWith('Cout S = '+bits))
}



for(const fps of [29.97,59.94]){
  for(let minute=1;minute<1440;minute++){
    const start=(minute*1800-2*(minute-Math.floor(minute/10))+(minute%10?2:0))*(fps===29.97?1:2)
    for(const frame of [start-1,start]){
      const tc=run('edit-df-timecode',frame+','+fps).slice(0,11).replace(/[:;]/g,',')
      assert.equal(parseInt(run('edit-df-frames',tc+','+fps)),frame)
    }
  }
}
assert.equal(run('met-dewpoint','20,100'),'20 °C')
assert.throws(()=>run('met-rh-dewpoint','20,21'))
assert.equal(run('numan-simpson','0.5\n0,0.25,1,2.25,4,6.25,9'),'9')
assert.equal(run('numan-three','1\n0,1,8,27'),'20.25')
assert.equal(run('numan-five','1\n0,1,4,9,16'),'4')
assert.equal(run('numan-spline','1.5\n0,0\n1,1\n2,4\n3,9'),'2.2')
assert.equal(run('numan-lagrange','1.5\n0,0\n1,1\n2,4'),'2.25')
assert.equal(run('numan-inverse','3\n0,4\n1,2\n3,1'),'0.5')
assert.equal(run('numan-rich','1.2,1.05,2,2'),'1')
assert.throws(()=>run('numan-five','1\n0,1,2'))
assert.throws(()=>run('numan-linear','2\n1,0\n1,1'))
assert.throws(()=>run('numan-spline','3\n0,0\n1,1'))
assert.match(run('shift-span-hours','22,6,30'),/7\.5/)
assert.throws(()=>run('shift-span-hours','22,6,500'))
assert.match(run('shift-rotation-balance','4,3,30'),/22\.5 班/)
assert.match(run('infer-ci-mean-t','100,15,16,0.95'),/92\.00706/)
assert.match(run('css-linear-gradient','135,#6366f1,#ec4899'),/135deg/)
assert.throws(()=>run('css-linear-gradient','135,red;display:none,#eeeeee'))
assert.match(run('ctrl-first-order-step','2,0.5,1'),/1\.72933/)
assert.throws(()=>run('ctrl-first-order-step','2,0,1'))
assert.match(run('xf-vector-angle','1,0,0,-1'),/-90°/)
assert.match(run('xf-xy-to-polar','1,3,1,1'),/90°/)
assert.equal(run('scope-mag','1000,25'),'40×')
assert.match(run('gear-angular-pitch','20'),/18°/)
assert.match(run('count-catalan','20'),/6564120420/)
assert.match(run('hydro-rect-section','3,1.5,0.013,0.001'),/0\.75 m/)
assert.match(run('craft-grid-page','148,210,10,5'),/950 格/)
assert.match(run('box-unfold-rsc','400,300,250,35'),/1435×550/)
assert.match(run('audit-date','日期\n日期\n2024-02-29\n2025-02-29'),/2025-02-29/)
assert.equal(run('audit-date','日期\n日期\n2024-02-29'),'未找到符合条件的记录')
assert.equal(run('audit-fill','名\n名,值\n甲,1\n,2'),'名,值\n甲,1\n甲,2')
assert.match(run('audit-multiline','名,值\n"甲\n乙",0'),/甲\n乙/)
assert.throws(()=>run('audit-number','值\n值,值\n1,2'))
assert.match(run('iv-intersect','1,2\n\n2,3'),/^2（单点）/)
assert.equal(run('iv-difference','1,2\n\n1,2'),'（差集为空）')
assert.match(run('iv-symmetric','1,2\n\n2,3'),/^\[1, 2\)\n\(2, 3\]/)
assert.match(run('iv-complement','0,10\n5,5'),/^\[0, 5\)\n\(5, 10\]/)
assert.match(run('iv-schedule','1,2\n2,3'),/可选 2 个/)
assert.match(run('jsonl-validate','\n{}\nxx'),/第 3 行无效/)
assert.throws(()=>run('jsonl-pick','x\n\n{bad'),/第 3 行/)
assert.throws(()=>run('jsonl-merge','{}\n\n{bad'),/第 3 行/)
assert.throws(()=>run('jsonl-pick','id\n{"id":9007199254740993}'),/双引号/)
assert.equal(run('jsonl-convert','id:number\n{"id":"9007199254740993"}'),'{"id":"9007199254740993"}')
assert.equal(run('jsonl-fill','x=1\n{"x":null}\n{}'),'{"x":null}\n{"x":1}')
assert.throws(()=>run('jsonl-flat','{"a.b":1,"a":{"b":2}}'),/无法无损拍平/)
assert.match(run('queue-mm1k','1e18,1,3'),/λ_eff = 1 单\/h/)
assert.match(run('queue-mmck','0,5,2,5'),/W = 0\.2 h/)
assert.throws(()=>run('queue-mmc-metrics','10,5,2'))
assert.match(run('queue-repairman','5,1e18,1'),/λ_eff = 1 次\/h/)
assert.match(run('gfx-ndc-to-pixel','0,0,1920,1080'),/960, 540/)
assert.match(run('gfx-texture-memory','4096,4096,4,13'),/85\.33 MiB/)
assert.match(run('gfx-pixel-to-ndc','960,540,1920,1080'),/NDC \(0, 0\)/)
assert.match(run('event-checkin-lanes','3,40,1,0'),/开放通道：3 条/)
assert.throws(()=>run('event-checkin-lanes','3,90,1,0'))
assert.match(run('section-trapezoid','60,100,80'),/yc = 36\.666/)
assert.match(run('fdm-layer-count','0.6,0.2'),/共 3 层/)
assert.match(run('ops-funnel','2000,800,240,120'),/^整体转化率 6%/)
assert.throws(()=>run('ops-funnel','5,7'))
assert.match(run('bike-pedal-power','30,80'),/251\.33 W/)
assert.match(run('section-parallel-axis','1000000,1200,50'),/4000000 mm/)
assert.equal(run('recon-fill','ID\tA\n1\t\n2\t0\n\nID\tA\n1\t9\n2\t4'),'ID\tA\n1\t9\n2\t0')
assert.equal(run('recon-order','ID\tA\n2\t0\n\nID\tA\n1\t9\n2\t4'),'ID\tA\n2\t4\n1\t9')
assert.match(run('recon-schema',tablesPair),/A\t2\t3/)
assert.equal(run('train-kv-cache','32,8,4096,128,2'),'512 MiB')
assert.equal(run('train-conv-out','224,7,2,3,1'),'112 px')
assert.throws(()=>run('train-batches','12,0'))
assert.equal(run('cmp-edit','kitten\nsitting'),'3')
assert.equal(run('cmp-edit','👨‍👩‍👧‍👦\n甲'),'1')
assert.equal(run('cmp-find','aaaa\naa'),'1, 2, 3')
assert.equal(run('cmp-lcs','ABC\nAC'),'2')
assert.equal(run('cmp-substring','abcxyz\nxyzabc'),'abc')
assert.equal(run('cmp-dice','aaa\naa'),'0.666667')
assert.equal(run('recon-upsert',tablesPair),'ID\tA\tB\n01\t3\t2\n02\t5\t4')
assert.equal(run('recon-changes',tablesPair),'编号\t字段\t原值\t新值\n01\tA\t1\t3')
assert.throws(()=>run('recon-join',tablesPair+'\n02\t6\t7'))
assert.equal(run('mat-cholesky','4 2\n2 5'),'2\t0\n1\t2')
assert.throws(()=>run('mat-cholesky','1 2\n2 1'))
assert.equal(run('mat-kron','1 2\n\n3\n4'),'3\t6\n4\t8')
assert.equal(run('mat-cov','1 2\n3 4'),'2\t2\n2\t2')
assert.equal(run('vec-reflect','1 -1\n0 1'),'1\t1')
assert.equal(run('path-rel','C:\\Work\nc:\\work\\img\\a.png'),'img/a.png')
assert.equal(run('path-rel','C:/work\n../../a.txt',1),'C:/a.txt')
assert.equal(run('path-clean','\\\\server\\share\\a\\..\\b'),'//server/share/b')
assert.equal(run('path-filter','*.js|?.md\nsrc/a.JS\nb.md\nreadme.md'),'src/a.JS\nb.md')
assert.match(run('path-rename','旧|新\n旧.txt\n新.TXT'),/冲突 1 条/)
assert.equal(run('path-flat','a/x.txt\nb/x.txt\nc/x_2.txt',1).split('\n')[0],'a/x.txt → x.txt')
assert.match(run('path-move','out\na/x.txt\nb/X.txt\nc/x_2.txt',1),/out\/X_3.txt/)
assert.match(run('path-ext','a.js\nb.js',1),/\.js/)
assert.match(run('prt-impose','210,148,3,2,4'),/426×598/)
assert.match(run('prt-impose','90,55,3,6,4,2',1),/384×122/)
assert.throws(()=>run('prt-impose','90,55,3,5,4,2',1))
assert.match(run('prt-bleed','210,148,3'),/216×154/)
assert.throws(()=>run('prt-saddle','13'))
for(const n of [4,8,16,100,1000]){
  const rows=run('prt-saddle',String(n)).split('\n')
  assert.equal(rows.length,n/4)
  const seen=new Set()
  rows.forEach((row,i)=>{
    const [,a,b,c,d]=row.match(/\d+/g).map(Number)
    assert.equal(a+b,n+1)
    assert.equal(c+d,n+1)
    ;[a,b,c,d].forEach((p,j)=>{
      seen.add(p)
      assert.equal(run('prt-saddle',n+','+p,1),'第 '+p+' 页位于第 '+(i+1)+' 张'+['外侧左','外侧右','内侧左','内侧右'][j])
    })
  })
  assert.equal(seen.size,n)
}
assert.match(run('wood-cut-count','2000,240,3,10'),/余料 46 mm/)
assert.match(run('wood-cut-count','483,240,3,0'),/余料 0 mm（已计 1 道/)
assert.throws(()=>run('graph-dijkstra','a,b\n\na,b,-1'))
assert.match(run('graph-topological','a→b\nb→a'),/有环/)
assert.match(run('graph-bipartite','a-b\nb-c\nc-a'),/不是二分图/)
assert.match(run('graph-dijkstra','a,c\n\na-b-2\nb-c-1\na-c-9'),/最短距离 3/)
assert.match(run('qc-oc-pa','50,3,1'),/Pa = 0\.5（/)
assert.match(run('qc-cpk','8,12,10.5,0.5'),/Cpk = 1$/)
assert.throws(()=>run('qc-cpk','8,12,10,0'))
assert.equal(run('cx-mul','1,2,3,-1'),'5 + 5i')
assert.equal(run('cx-sqrt','-4,0'),'2i')
assert.throws(()=>run('cx-div','1,2,0,0'))
assert.match(run('sport-venue-slots','4,8,45,2'),/^最多 80 场/)
assert.match(run('sport-defense','0,2,0,0,1'),/最长连续零封 2 场/)
assert.match(run('brew-extract','18,36,10'),/20%/)
assert.equal(run('ac-spl','0.2,0.00002'),'80 dB')
assert.match(run('anim-rotate-shortest','350,10,50'),/^0°/)
assert.match(run('edu-grade-excellent','60,90\n55,60,82,90,97'),/优秀率 40%/)
assert.match(run('pm-pert','4,6,14'),/7 天/)
assert.match(run('map-distance','0,0,10,30,40,130'),/斜距 130 m/)
assert.match(run('sew-stitch-count','30,2.5'),/120 针/)
const cue='1\n00:00:01,000 --> 00:00:03,000\n测试'
assert.match(run('srt-to-vtt',cue),/^WEBVTT[\s\S]*00:00:01\.000/)
assert.match(run('srt-shift','-0.5\n'+cue),/00:00:00,500/)
assert.throws(()=>run('srt-speed','0\n'+cue))
assert.equal(run('poly-roots','0,1,2'),'1, -3, 2, 0')
assert.equal(run('poly-div','1,0,-1\n1,-1'),'商：1, 1\n余式：0')
assert.equal(run('poly-div','2\n1,1'),'商：0\n余式：2')
assert.throws(()=>run('poly-div','1,2\n0'))
assert.equal(run('poly-area','3,0,0\n0\n2'),'8')
assert.equal(run('ts-median','1,3,8,4\n2'),'2, 5.5, 6')
assert.equal(run('ts-integral','0,1,2\n2'),'0, 1, 4')
assert.equal(run('ts-detrend','1,3,5,7'),'0, 0, 0, 0')
assert.throws(()=>run('ts-acf','1,1,1\n1'))
assert.equal(run('bake-baker-pct','500\n水,320\n盐,10'),'水 64%\n盐 2%')
assert.equal(run('bake-ingredient-pct','500\n水,64\n盐,2'),'水 320 g\n盐 10 g')
assert.throws(()=>run('bake-baker-pct','500\n盐,'))
assert.equal(run('sheet-range-index','A1:C3,B2',1),'5')
assert.equal(run('sheet-a1-r1c1','R2C2',1),'B2')
assert.match(run('sheet-cell','AB3',1),/列号：28/)
for(let i=1;i<=16384;i++)assert.equal(run('sheet-col',run('sheet-col',String(i),1)),String(i))
assert.equal(run('sheet-col','XFD'),'16384')
assert.throws(()=>run('sheet-col','XFE'))
assert.throws(()=>run('sheet-range-split','A1:A501'))
assert.equal(run('sheet-formula-fill','C1,2,1\n=$A1+B$2+"A1"'),'=$A1+B$2+"A1"\n=$A2+B$2+"A1"')
assert.equal(run('garden-pot','20,20,10'),'3.142 L')
assert.equal(run('garden-rows','1.2,25,10'),'5 行')
assert.throws(()=>run('garden-planter','50,20,15,16'))
assert.equal(run('bake-batch','88,5,12'),'每份 100 g，共 500 g')
assert.throws(()=>run('bake-batch','88,5,100'))
assert.equal(run('bake-loss','500,440'),'60 g（失重 12%）')
assert.equal(run('line-no','2026年\n3.14\n2、正文',1),'2026年\n3.14\n正文')
assert.equal(run('line-count','👩‍💻\n\n你',1),'2')
assert.equal(run('line-url','“HTTPS://a.com”，https://b.org。'),'HTTPS://a.com\nhttps://b.org')
assert.equal(run('line-oddeven','甲\n\n乙'),'甲\n乙')
assert.equal(run('num-factorial','25'),'15511210043330985984000000')
assert.equal(run('num-fibonacci','100'),'354224848179261915075')
assert.match(run('num-permutation-combination','60,30'),/118264581564861424$/)
assert.throws(()=>run('num-logarithm','2,1'))
assert.throws(()=>run('num-geometric-sequence','1,2,1001'))
assert.match(run('num-quadratic','1,-1e16,1'),/1e-16/)
assert.match(run('num-permutation-combination','1000,170'),/组合数：\d+$/)
console.log(tools.length+' tools passed')
