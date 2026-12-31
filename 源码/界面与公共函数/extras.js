function rgb(s){
  const hex=s.trim().replace(/^#/,'')
  if(!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex))throw Error('请输入 3 位或 6 位 HEX 色值')
  return (hex.length===3?[...hex].map(x=>x+x):hex.match(/../g)).map(x=>parseInt(x,16))
}
function imageAction(type,quality=1,width=Infinity,rotate=0,options={}){
  return async file=>{
    if(!file || !/^image\/(jpeg|png|webp)$/.test(file.type))throw Error('请选择 PNG、JPEG 或 WebP 图片')
    const bitmap=await createImageBitmap(file)
    try{
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,width/Math.max(bitmap.width,bitmap.height))
      const w=Math.max(1,Math.round(bitmap.width*scale)),h=Math.max(1,Math.round(bitmap.height*scale))
      const {ratio,flipX,flipY,radius,filter,background,alpha,square,pad,block,pixels,trim}=options
      canvas.width=ratio?Math.max(1,Math.min(w,Math.round(h*ratio))):rotate%180?h:w
      canvas.height=ratio?Math.max(1,Math.min(h,Math.round(w/ratio))):rotate%180?w:h
      if(square)canvas.width=canvas.height=Math.max(w,h)
      if(pad){canvas.width+=2*pad;canvas.height+=2*pad}
      if((square||pad||pixels||trim||block)&&canvas.width*canvas.height>24000000)throw Error('请先将图片缩小到 2400 万像素以内')
      const ctx=canvas.getContext('2d')
      if(type==='jpeg'||background){
        ctx.fillStyle=background||'white'
        ctx.fillRect(0,0,canvas.width,canvas.height)
        if(pad)ctx.clearRect(pad,pad,w,h)
      }
      if(radius){
        ctx.beginPath()
        ctx.roundRect(0,0,canvas.width,canvas.height,Math.min(canvas.width,canvas.height)*radius)
        ctx.clip()
      }
      if(filter){
        if(!('filter' in ctx))throw Error('当前浏览器不支持图片滤镜，请使用新版 Edge 或 Chrome')
        ctx.filter=filter
      }
      if(alpha)ctx.globalAlpha=alpha
      ctx.translate(square?Math.floor((canvas.width-w)/2)+w/2:canvas.width/2,square?Math.floor((canvas.height-h)/2)+h/2:canvas.height/2)
      ctx.rotate(rotate*Math.PI/180)
      ctx.scale(flipX?-1:1,flipY?-1:1)
      if(block){
        const small=document.createElement('canvas')
        small.width=Math.ceil(w/block);small.height=Math.ceil(h/block)
        small.getContext('2d').drawImage(bitmap,0,0,small.width,small.height)
        ctx.imageSmoothingEnabled=false
        ctx.drawImage(small,-w/2,-h/2,w,h)
      }else ctx.drawImage(bitmap,-w/2,-h/2,w,h)
      if(pixels||trim){
        const frame=ctx.getImageData(0,0,w,h),d=frame.data
        if(trim){
          let left=w,top=h,right=-1,bottom=-1
          for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            if(!d[4*(y*w+x)+3])continue
            left=Math.min(left,x);right=Math.max(right,x)
            top=Math.min(top,y);bottom=y
          }
          if(right<0)throw Error('图片完全透明，没有可保留的内容')
          canvas.width=right-left+1;canvas.height=bottom-top+1
          ctx.putImageData(frame,-left,-top)
        }else{
          for(let i=0;i<d.length;i+=4)pixels(d,i)
          ctx.putImageData(frame,0,0)
        }
      }
      return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('图片过大，请换用较小的图片')),'image/'+type,quality))
    }finally{bitmap.close()}
  }
}
function add(id,cat,name,desc,sample,actions){tools.push({id,cat,name,desc,sample,actions})}
add('compress','image','图片压缩','调整图片质量，导出 WebP 文件',null,{'高质量 90%':imageAction('webp',.9),'均衡 75%':imageAction('webp',.75),'小体积 45%':imageAction('webp',.45)})
add('format','image','图片格式转换','PNG、JPEG 与 WebP 格式互转',null,{'转 PNG':imageAction('png'),'转 JPEG（白底）':imageAction('jpeg',.95),'转 WebP':imageAction('webp',.95)})
add('resize','image','图片缩放','限制最长边，等比缩小图片',null,Object.fromEntries([320,640,1280,1920].map(n=>[n+' px',imageAction('png',1,n)])))
add('rotate','image','图片旋转','按指定角度旋转并保存 PNG',null,Object.fromEntries([90,180,270].map(n=>['顺时针 '+n+'°',imageAction('png',1,Infinity,n)])))
function pngTool(id,name,desc,options){
  add(id,'image',name,desc,null,Object.fromEntries(Object.entries(options).map(
    ([label,settings])=>[label,imageAction('png',1,Infinity,0,settings)])))
}
pngTool('crop','图片居中裁剪','按目标宽高比裁切并保留中心区域',{
 '正方形':{ratio:1},'横图 16:9':{ratio:16/9},'竖图 9:16':{ratio:9/16},'照片 4:3':{ratio:4/3}
})
pngTool('mirror','图片镜像','水平或垂直翻转图片',{'左右翻转':{flipX:true},'上下翻转':{flipY:true}})
pngTool('corners','图片圆角','透明圆角或居中裁出圆形头像',{
 '轻圆角':{radius:.05},'大圆角':{radius:.2},'圆形头像':{ratio:1,radius:.5}
})
pngTool('matte','透明图片铺底','用纯色填充图片透明区域',{
 '白色':{background:'#fff'},'黑色':{background:'#000'},'浅灰色':{background:'#eee'}
})
pngTool('alpha','图片透明度','按比例降低原图不透明度',{
 '25%':{alpha:.25},'50%':{alpha:.5},'75%':{alpha:.75}
})
pngTool('mono','图片去色','减少色彩或转为灰度图',{'半去色':{filter:'grayscale(50%)'},'灰度图':{filter:'grayscale(100%)'}})
pngTool('light','图片明暗调节','调整亮度或对比度',{
 '提亮':{filter:'brightness(120%)'},'压暗':{filter:'brightness(80%)'},'增强对比':{filter:'contrast(125%)'}
})
pngTool('blur','图片模糊','对整张图片应用高斯模糊',{
 '轻微 2px':{filter:'blur(2px)'},'中度 6px':{filter:'blur(6px)'},'强烈 16px':{filter:'blur(16px)'}
})
pngTool('trim-alpha','裁去透明边缘','保留全部非透明像素的最小矩形',{'自动裁边':{trim:true}})
pngTool('square-pad','图片补成正方形','居中保留完整原图，仅补齐短边',{'透明留白':{square:true},'白色留白':{square:true,background:'#fff'}})
pngTool('frame-pad','图片外加边框','在原图四周向外扩展等宽边框',{'白边 16px':{pad:16,background:'#fff'},'黑边 16px':{pad:16,background:'#000'}})
pngTool('pixelate','图片像素化','缩小后按最近邻放回原尺寸，生成块状效果',{'小块':{block:8},'大块':{block:24}})
pngTool('negative','图片反色','反转 RGB 颜色，保留透明度',{'生成负片':{filter:'invert(100%)'}})
pngTool('alpha-mask','透明度蒙版导出','透明为黑，不透明为白，半透明为灰',{'导出灰度蒙版':{pixels:(d,i)=>{
  d[i]=d[i+1]=d[i+2]=d[i+3];d[i+3]=255
}}})
pngTool('rgb-channel','RGB 通道分离','将选定的颜色通道导出为灰度图，保留透明度',
 Object.fromEntries(['红','绿','蓝'].map((label,k)=>[label+'通道',{pixels:(d,i)=>{d[i]=d[i+1]=d[i+2]=d[i+k]}}])))
pngTool('threshold','图片黑白二值化','按加权灰度阈值分为黑白两色，保留透明度',
 Object.fromEntries([80,128,180].map(t=>['阈值 '+t,{pixels:(d,i)=>{
   d[i]=d[i+1]=d[i+2]=299*d[i]+587*d[i+1]+114*d[i+2]>=1000*t?255:0
 }}])))
add('color','design','颜色转换','HEX、RGB 颜色格式互转','#3366FF',{'HEX 转 RGB':s=>'rgb('+rgb(s).join(', ')+')','RGB 转 HEX':s=>{
  const m=s.trim().replace(/^rgb\((.*)\)$/i,'$1').split(/\s*[,，]\s*|\s+/)
  if(m.length!==3||m.some(x=>!/^\d{1,3}$/.test(x)||+x>255))throw Error('请用逗号分隔三个 0 到 255 的整数')
  return '#'+m.map(x=>(+x).toString(16).padStart(2,'0')).join('').toUpperCase()
}})
add('contrast','design','对比度检查','检查两种颜色的文字可读性','#3366ff #ffffff',{'计算对比度':s=>{
  const l=s.trim().split(/\s+/).map(x=>rgb(x).reduce((sum,v,i)=>{
    v/=255
    return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  },.05))
  if(l.length!==2)throw Error('请输入两个 HEX 色值，以空格分隔')
  const r=Math.max(...l)/Math.min(...l)
  return r.toFixed(2)+' : 1\n普通文本 WCAG AA '+(r>=4.5?'通过':'未通过')
}})
add('ratio','design','宽高比计算','化简图片或屏幕的宽高比例','1920 × 1080',{'计算比例':s=>{
  const m=s.trim().match(/^([1-9]\d{0,8})\s*[:：×xX* ]\s*([1-9]\d{0,8})$/)
  if(!m)throw Error('请按 1920 × 1080 格式输入正整数，每项最多 9 位')
  let a=+m[1],b=+m[2]
  while(b)[a,b]=[b,a%b]
  return m[1]/a+' : '+m[2]/a
}})
