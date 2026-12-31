const lines='苹果\n橙子\n苹果\n香蕉'
add('count','text','字数统计','统计字符、汉字、单词与段落','你好，世界！\nHello world 👋',{'统计':s=>{
  const chars=[...new Intl.Segmenter().segment(s)]
  return [
    '字符数（含空白）：'+chars.length,
    '字符数（不含空白）：'+chars.filter(c=>c.segment.trim()).length,
    '汉字：'+(s.match(/\p{Script=Han}/gu)||[]).length,
    '英文单词：'+(s.match(/[a-z]+(?:['’-][a-z]+)*/gi)||[]).length,
    '段落（非空行）：'+s.split('\n').filter(x=>x.trim()).length
  ].join('\n')
}})
add('dedup','text','文本去重','按行去重，保留首次出现的顺序',lines,{
 '精确去重':s=>[...new Set(s.split('\n'))].join('\n'),
 '去首尾空格后去重':s=>[...new Set(s.split('\n').map(x=>x.trim()))].join('\n')
})
add('case','text','大小写转换','英文大写、小写与首字母大写','Hello world',{
 '大写':s=>s.toUpperCase(),'小写':s=>s.toLowerCase(),'单词首字母大写':s=>s.replace(/[a-z]+/gi,x=>x[0].toUpperCase()+x.slice(1).toLowerCase())
})
const compare=new Intl.Collator('zh-CN',{numeric:true}).compare
add('sort','text','文本行排序','按拼音与数字顺序排列文本行',lines,{
 '升序':s=>s.split('\n').sort(compare).join('\n'),'降序':s=>s.split('\n').sort((a,b)=>compare(b,a)).join('\n')
})
add('spaces','text','空白清理','清理多余空格、空行或换行','  Hello    world  \n\n  你好  ',{
 '去行首尾空白':s=>s.split('\n').map(x=>x.trim()).join('\n'),
 '合并空格':s=>s.replace(/[ \t　]+/g,' '),'去空行':s=>s.split('\n').filter(x=>x.trim()).join('\n'),
 '去所有空白':s=>s.replace(/\s/g,'')
})
add('width','text','全半角转换','转换 ASCII 字符及对应全角形式','Ｈｅｌｌｏ　１２３！',{
 '转半角':s=>s.replace(/[！-～]/g,x=>String.fromCharCode(x.charCodeAt(0)-65248)).replaceAll('　',' '),
 '转全角':s=>s.replace(/[!-~]/g,x=>String.fromCharCode(x.charCodeAt(0)+65248)).replaceAll(' ','　')
})
add('reverse','text','文本反转','按字符或行反转，保留组合表情','你好 👩‍💻\nHello',{
 '反转字符':s=>[...new Intl.Segmenter().segment(s)].map(c=>c.segment).reverse().join(''),
 '反转行序':s=>s.split('\n').reverse().join('\n')
})
