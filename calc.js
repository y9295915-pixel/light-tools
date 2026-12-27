function calc(id,cat,name,desc,sample,fn){
  add(id,cat,name,desc,String(sample),{'计算':input=>{
    const args=input.split(/[,，]/)
    if(args.length!==fn.length)throw Error('请按顺序输入 '+fn.length+' 个数值，用逗号分隔')
    const values=args.map((s,i)=>{
      const token=s.trim()
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(token)||!Number.isFinite(+token))
        throw Error('第 '+(i+1)+' 项不是有效数字')
      return +token
    })
    const result=fn(...values)
    if(result==null||/NaN|Infinity|undefined/.test(String(result)))throw Error('计算超出范围，请检查输入')
    return typeof result==='number'?String(+result.toPrecision(12)):String(result)
  }})
}
calc('trip-fuel','life','百公里油耗','里程 km,耗油量 L','400,30',(km,l)=>{
  if(km<=0||l<0)throw Error('里程必须为正，耗油量不能为负')
  return +(l/km*100).toPrecision(12)+' L/100km'
})
calc('sig-bin','eng','FFT 频率间隔','采样率 Hz,FFT 点数','1000,128',(rate,n)=>{
  if(rate<=0||!Number.isSafeInteger(n)||n<1)throw Error('采样率必须为正，点数须为正整数')
  return rate/n+' Hz'
})
