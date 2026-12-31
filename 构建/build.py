from pathlib import Path
from base64 import b64encode
import re

def read(file):
    return Path(file).read_text(encoding='utf-8-sig')

art = 'data:image/svg+xml;base64,' + b64encode(read('源码/界面与公共函数/art.svg').encode()).decode()
style = read('源码/界面与公共函数/style.css').replace('art.svg', art)
html = read('index.html').replace('<link rel="stylesheet" href="源码/界面与公共函数/style.css">', '<style>'+style+'</style>')
def inline_script(match):
    source = read(match[1])
    if '</script' in source.lower():
        raise ValueError(f'{match[1]} contains an unescaped script end tag')
    return '<script>'+source+'</script>'

html = re.sub(r'<script src="([^"]+)"></script>', inline_script, html)
html = html.replace('<!doctype html>', '<!doctype html>\n<!--\n' + read('LICENSE') + '\n-->', 1)
Path('轻工具.html').write_bytes(html.encode('utf-8'))
