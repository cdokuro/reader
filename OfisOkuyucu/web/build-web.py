"""Reader web sürümünü (iPhone / tarayıcı için PWA) ../web-dist altına toplar.

Android ile aynı görüntüleyici (assets/viewer.js, motorlar) kullanılır; bu klasördeki dosyalar
Android köprüsünün yerini tutar. Çıktı, sunucuda /reader/ altına olduğu gibi kopyalanır.
"""
import hashlib, json, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'web-dist'))

shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT)
for f in ['style.css', 'viewer.js', 'pptx.js', 'legacy.js', 'chart.js', 'odf.js', 'docedit.js']:
    shutil.copy(os.path.join(ASSETS, f), OUT)
for d in ['lib', 'grid', 'word']:
    shutil.copytree(os.path.join(ASSETS, d), os.path.join(OUT, d))
for f in ['index.html', 'home.css', 'home.js', 'pdf-edit.js', 'home-night.js', 'install.js', 'store.js', 'shim.js', 'web.js', 'update.js', 'web.css', 'manifest.webmanifest']:
    shutil.copy(os.path.join(HERE, f), OUT)
for d in ['icons', 'pdf']:
    shutil.copytree(os.path.join(HERE, d), os.path.join(OUT, d))

# viewer.html: Android sürümündekinin aynısı + web köprüsü
v = open(os.path.join(ASSETS, 'viewer.html'), encoding='utf-8').read()
head = ('<meta name="theme-color" content="#1F3A5F">\n'
        '<meta name="apple-mobile-web-app-capable" content="yes">\n'
        '<meta name="mobile-web-app-capable" content="yes">\n'
        '<meta name="apple-mobile-web-app-title" content="Reader">\n'
        '<link rel="manifest" href="manifest.webmanifest">\n'
        '<link rel="icon" href="icons/icon-192.png">\n'
        '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n'
        '<script src="store.js"></script>\n<script src="shim.js"></script>\n<script>')
# Satır içi betik, sitenin içerik güvenliği kuralı (CSP) için ayrı dosyaya: viewer-boot.js
m = re.search(r'<script>\n(.*?)</script>', v, re.S)
open(os.path.join(OUT, 'viewer-boot.js'), 'w', encoding='utf-8').write(m.group(1))
v = v.replace(m.group(0), head[:-len('<script>')] + '<script src="viewer-boot.js"></script>')
v = v.replace('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="web.css">', 1)
v = v.replace('<script src="viewer.js"></script>', '<script src="viewer.js"></script>\n<script src="web.js"></script>\n<script src="update.js"></script>', 1)
assert v.count('shim.js') == 1 and v.count('web.js') == 1 and '<script>' not in v
open(os.path.join(OUT, 'viewer.html'), 'w', encoding='utf-8').write(v)

# service worker: dosya listesi ve içerik özetinden sürüm
files = []
for root, _, names in os.walk(OUT):
    for n in names:
        files.append(os.path.relpath(os.path.join(root, n), OUT).replace(os.sep, '/'))
files.sort()
h = hashlib.sha256()
for f in files:
    if f == 'sw.js':
        continue
    h.update(f.encode()); h.update(open(os.path.join(OUT, f), 'rb').read())
version = h.hexdigest()[:12]
core = ['./'] + [f for f in files if not f.endswith('.wasm')]
lazy = [f for f in files if f.endswith('.wasm')]
sw = open(os.path.join(HERE, 'sw.js'), encoding='utf-8').read()
sw = sw.replace('__VERSION__', version).replace('__CORE__', json.dumps(core)).replace('__LAZY__', json.dumps(lazy))
open(os.path.join(OUT, 'sw.js'), 'w', encoding='utf-8').write(sw)

total = sum(os.path.getsize(os.path.join(OUT, f)) for f in files)
print('web-dist:', OUT, '|', len(files) + 1, 'dosya,', round(total / 1048576, 1), 'MB | sürüm', version)
