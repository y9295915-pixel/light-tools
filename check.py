from pathlib import Path
from playwright.sync_api import sync_playwright
import tempfile,sys
from PIL import Image

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge")
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(Path(sys.argv[1] if len(sys.argv)>1 else "index.html").resolve().as_uri(), timeout=30000)
    page.wait_for_selector("article")
    items = page.evaluate("tools.map(t=>[t.id,t.cat,displayName(t)])")
    print(len(items), "tools", flush=True)
    assert page.evaluate("tools.every(t=>cats[t.cat] && colors[t.cat] && paths[t.cat])")
    assert not page.evaluate("performance.getEntriesByType('resource').some(r=>/^https?:/.test(r.name))")
    assert len(set(t[0] for t in items)) == len(items)
    for width in [1440,768,390,320]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.body.scrollWidth<=innerWidth"),width
        if width in [1440,390]:
            shot = Path(tempfile.gettempdir())/f"lighttools-{Path(page.url).stem}-{width}.png"
            page.screenshot(path=shot)
            print(shot,flush=True)
    for i,category in enumerate(page.evaluate("Object.keys(cats)")):
        page.locator("#cats button").nth(i).click()
        count = sum(category in ('grid',cat) for _,cat,_ in items)
        assert count and page.locator("article").count()==min(count,48),category
    page.locator("#cats button").first.click()
    page.locator(".star").first.click()
    page.reload()
    page.locator("nav button").nth(1).click()
    assert page.locator("article").count()==1
    page.locator("nav button").first.click()
    page.locator("#query").fill("图片压缩")
    assert page.locator("article").count()==1
    page.locator("#query").fill("乘法 矩阵")
    assert "矩阵乘法" in page.locator("article b").all_text_contents()
    page.locator("#query").fill("Markdown 任务")
    assert page.locator("article").count()>=1
    page.locator("#query").fill("CSV 透视")
    assert "CSV · 透视汇总" in page.locator("article b").all_text_contents()
    for query,prefix in [('版本管理','release-'),('时间序列','ts-'),('多项式','poly-'),('字幕','srt-'),('NDJSON','jsonl-'),('区间运算','iv-'),
                         ('数据质量','audit-'),('组合计数','count-'),('天文观测','scope-'),('机械传动','gear-'),
                         ('视频剪辑','edit-'),('气象','met-'),('公交','bus-'),('数值分析','numan-'),
                         ('数字逻辑','logic-'),('计量校准','unc-'),('信息检索','rank-'),
                         ('机器人','robot-'),('平面曲线','curve-'),('问卷分析','poll-'),('多指标决策','mcd-')]:
        page.locator("#query").fill(query)
        shown = page.locator('article b').all_text_contents()
        expected = [name for key,_,name in items if key.startswith(prefix)]
        assert expected and all(name in shown for name in expected), query
    page.locator("#query").fill("")
    page.locator("#theme").click()
    page.locator("#views button").last.click()
    for index,(key,cat,name) in enumerate(items):
        if index and index%48==0:
            first=page.locator('article').first.element_handle()
            page.locator('#more').click()
            assert first.evaluate('el=>el===document.querySelector("article")')
            first.dispose()
            assert page.locator('article').count()==min(len(items),index+48)
        if index>=48 and cat!='image':
            error=page.evaluate('''async ([index,key,name])=>{
                const card=document.querySelectorAll("article .open")[index]
                if(card.getAttribute('aria-label')!==name) return '名称错误'
                const event=(target,type)=>new Promise(resolve=>target.addEventListener(type,resolve,{once:true}))
                const opened=event(window,'hashchange')
                card.click()
                await opened
                if(!dialog.open||location.hash.slice(1)!==key) return '工具未打开'
                document.querySelector('#sample').click()
                document.querySelector('#actions button').click()
                await Promise.resolve()
                const message=output.value?'':err.textContent||'空结果'
                const closed=event(dialog,'close')
                document.querySelector('#close').click()
                await closed
                return message
            }''',[index,key,name])
            if error: errors.append((key,error))
            continue
        card=page.locator("article .open").nth(index)
        assert card.get_attribute("aria-label")==name
        card.click()
        page.wait_for_selector("dialog[open]")
        if cat=="image":
            page.locator("#file").set_input_files(str(shot))
            for action in page.locator("#actions button").all():
                action.click()
                with page.expect_download() as d:
                    page.locator("#save").click()
                with Image.open(d.value.path()) as im:
                    im.load()
                    label=action.inner_text()
                    if key=='square-pad': assert im.size==(900,900)
                    if key=='frame-pad': assert im.size==(422,932)
                    if key=='threshold': assert set(im.convert('L').getdata())<={0,255}
                    if key=='rgb-channel':
                        with Image.open(shot) as source:
                            channel=source.convert('RGB').getchannel('红绿蓝'.index(label[0]))
                            assert im.convert('L').tobytes()==channel.tobytes()
                    if key=='crop' and label=='正方形': assert im.size==(390,390)
                    if key=='corners': assert im.convert('RGBA').getpixel((0,0))[3]==0
                    if key=='mirror' and label=='左右翻转':
                        with Image.open(shot) as source:
                            assert im.convert('RGB').tobytes()==source.transpose(Image.Transpose.FLIP_LEFT_RIGHT).convert('RGB').tobytes()
                    if key=='alpha': assert abs(im.getpixel((10,10))[3]-255*int(label[:-1])/100)<=1
                    if key=='mono' and label=='灰度图':
                        assert len(set(im.convert('RGB').getpixel((45,30))))==1
                    if key=="rotate" and "90" in action.inner_text(): assert im.size==(900,390)
        else:
            page.locator("#sample").click()
            page.locator("#actions button").first.click()
            if not page.locator("#output").input_value():errors.append((key,page.locator("#err").inner_text()))
        if key=='clr-gradient':
            assert page.locator('#swatches span').count()==5
            assert page.locator('#swatches span').first.evaluate('s=>s.style.backgroundColor')=='rgb(51, 102, 153)'
        if key=='color':
            assert page.locator('#swatches span').count()==1
        page.locator("#close").click()
        page.wait_for_function("!location.hash")
    print(errors,flush=True)
    assert not errors and len(items)==3530
    browser.close()
