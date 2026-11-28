"""Build worker.js from src/app.html + src/worker.src.js. Run: python3 scripts/build.py"""
import base64, json, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
html = (R/'src/app.html').read_text().replace('__LOGO_WHITE__', 'data:image/png;base64,' + base64.b64encode((R/'assets/logo_white.png').read_bytes()).decode())
icons = {n: base64.b64encode((R/f'assets/icon-{n}.png').read_bytes()).decode() for n in (180, 192, 512)}
out = (R/'src/worker.src.js').read_text().replace('__HTML__', json.dumps(html)).replace('__ICONS__', json.dumps(icons)).replace('__MANIFEST__', json.dumps((R/'assets/manifest.webmanifest').read_text()))
(R/'worker.js').write_text(out); print('worker.js', len(out), 'bytes')
