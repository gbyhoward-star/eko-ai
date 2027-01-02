#!/usr/bin/env python3
"""打包綠色測試入口 eko-ai-test.pages.dev（TEST-ONLY；只打包，不上傳）。
用法：python3 scripts/build-green-pages.py --repo <Eko-Ai-demo clone> --ref <完整或短 SHA> --out <輸出資料夾> [--case-api https://eko-case-api.<子網域>.workers.dev]
內容與線上現有結構相同：index.html（跳轉）、問卷分段評估_試用.html、_headers（noindex），另加 version.json 供核對。
頁面只替換一個地方：window.EKO_CASE_API_URL；沒給 --case-api 就留空，檔名標示 NEEDS_WORKER_URL，不可當最後版本。"""
import argparse, hashlib, json, os, re, subprocess, sys, zipfile
A = argparse.ArgumentParser(); A.add_argument('--repo', required=True); A.add_argument('--ref', required=True); A.add_argument('--out', required=True); A.add_argument('--case-api', default=''); A.add_argument('--check', action='store_true', help='附驗收檢查頁 check.html'); A.add_argument('--base', default='', help='頁面的 howard 基準 commit（打包的 ref 不在 howard 上時必填）'); A.add_argument('--patch', default='', help='套在基準上的 patch 檔'); A.add_argument('--patch-note', default=''); A.add_argument('--bill-api', default='https://eko-billing-test.maggie-28f.workers.dev'); A.add_argument('--signals', action='store_true', help='附市場訊號管理員專頁 signals-admin.html 與固定測試來源 signal-test/'); A.add_argument('--signals-ref', default='HEAD', help='專頁與測試來源取自這個 commit'); a = A.parse_args()
NAME = '問卷分段評估_試用.html'; Q = '%E5%95%8F%E5%8D%B7%E5%88%86%E6%AE%B5%E8%A9%95%E4%BC%B0_%E8%A9%A6%E7%94%A8.html'
api = a.case_api.rstrip('/')
if api and not re.fullmatch(r'https://[a-z0-9-]+(\.[a-z0-9-]+)+', api): sys.exit('--case-api 只接受 https 網域，不含路徑')
git = lambda *c: subprocess.run(['git', '-C', a.repo, *c], capture_output=True, check=True).stdout
sha = git('rev-parse', a.ref + '^{commit}').decode().strip(); src = git('show', f'{sha}:{NAME}').decode('utf-8')
slot = "window.EKO_CASE_API_URL = '';"
if src.count(slot) != 1: sys.exit('頁面的後端網址欄位不是剛好一個，停止')
if 'TEST-ONLY' not in src: sys.exit('頁面沒有 TEST-ONLY 標示，停止')
ver = re.search(r"window\.EKO_PAGE_VERSION = '([^']+)'", src).group(1); html = src.replace(slot, f"window.EKO_CASE_API_URL = '{api}';").encode('utf-8')
INDEX = ('<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>EKO AI 整合測試版</title>\n'
         f'<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=./{Q}"></head>\n'
         f'<body><p><a href="./{Q}">前往 EKO AI 整合測試版</a></p></body></html>\n').encode('utf-8')
h = lambda b: hashlib.sha256(b).hexdigest()
on_howard = subprocess.run(['git', '-C', a.repo, 'merge-base', '--is-ancestor', sha, 'origin/howard'], capture_output=True).returncode == 0
if not on_howard and not (a.base and a.patch): sys.exit('打包的 commit 不在 howard 上：請用 --base 與 --patch 如實標示來源')
SPLICE = [   # 個案內的市場訊號警報：r5 頁面只多這四處，每處都必須剛好出現一次
    ("<script>window.EKO_BUILD = ", "<script src=\"./signal-card.js\"></script><script>window.EKO_BUILD = "),
    ("  function ekoCard(rv, st) {\n", "  function ekoCard(rv, st) {\n    if (rv.signal_alert && window.EKO_SIGNAL_CARD) return window.EKO_SIGNAL_CARD(rv, st);\n"),
    ("市場事件目前由人工從受控範本送入（虛構測試事件）。", "市場訊號由管理員審閱後送入；受控範本事件為虛構測試。"),
    ("尚無。送入事件、背景處理完成後會出現在這裡。</p>'}`);", "尚無。送入事件、背景處理完成後會出現在這裡。</p>'}${window.EKO_SIGNAL_LOG ? window.EKO_SIGNAL_LOG(st) : ''}`);")]
if a.signals:
    page = html.decode('utf-8')
    for x, y in SPLICE:
        if page.count(x) != 1: sys.exit('頁面的警報掛鉤位置不是剛好一個，停止：' + x[:40])
        page = page.replace(x, y)
    html = page.encode('utf-8')
src_label = 'huhu911-hub/Eko-Ai-demo@howard' if on_howard else f"huhu911-hub/Eko-Ai-demo@howard {git('rev-parse', '--short', a.base + '^{commit}').decode().strip()}（r2）＋免費開放 patch（{a.patch_note}；尚未同步進 howard）"
V = {'page_version': ver, 'source': src_label, 'commit': sha, 'case_api': api, 'page_sha256': h(html), 'source_page_sha256': h(src.encode('utf-8')), 'status': 'TEST-ONLY'}
if not on_howard: V.update({'commit_note': '本機 commit，不在 howard 上；howard 同步後 commit 編號會不同，頁面內容相同', 'base_commit': git('rev-parse', a.base + '^{commit}').decode().strip(), 'patch_file': os.path.basename(a.patch), 'patch_sha256': h(open(a.patch, 'rb').read()), 'synced_to_howard': False})
files = {'index.html': INDEX, NAME: html, '_headers': b'/*\n  X-Robots-Tag: noindex\n', 'version.json': (json.dumps(V, ensure_ascii=False, indent=1) + '\n').encode('utf-8')}
if a.check:
    if not api: sys.exit('--check 需要 --case-api')
    c = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'green-check.html'), encoding='utf-8').read().replace('__CASE_API__', api).replace('__BILL_API__', a.bill_api.rstrip('/')).encode('utf-8'); files['check.html'] = c; V['check_page_sha256'] = h(c); files['version.json'] = (json.dumps(V, ensure_ascii=False, indent=1) + '\n').encode('utf-8')
if a.signals:
    if not api: sys.exit('--signals 需要 --case-api')
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); g2 = lambda *c: subprocess.run(['git', '-C', here, *c], capture_output=True, check=True).stdout; ssha = g2('rev-parse', a.signals_ref + '^{commit}').decode().strip(); show = lambda n: g2('show', f'{ssha}:pages/{n}')
    c = show('signals-admin.html').decode('utf-8').replace('__CASE_API__', api).encode('utf-8'); files['signals-admin.html'] = c; V['signals_commit'] = ssha; V['signals_page_sha256'] = h(c)
    files['alerts.html'] = show('alerts.html').decode('utf-8').replace('__CASE_API__', api).encode('utf-8'); files['signal-card.js'] = show('signal-card.js')
    for n in ('article.html', 'feed-a.xml', 'feed-alert.xml', 'feed-b.json'): files['signal-test/' + n] = show('signal-test/' + n)
    files['version.json'] = (json.dumps(V, ensure_ascii=False, indent=1) + '\n').encode('utf-8')
site = os.path.join(a.out, 'site'); os.makedirs(site, exist_ok=False)
for n, b in files.items(): os.makedirs(os.path.dirname(os.path.join(site, n)), exist_ok=True); open(os.path.join(site, n), 'wb').write(b)
z = os.path.join(a.out, f'eko-ai-test_pages_{ver}' + ('_check' if a.check else '') + ('_signals' if a.signals else '') + ('' if api else '_NEEDS_WORKER_URL') + '.zip')
with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
    for n, b in files.items(): f.writestr(zipfile.ZipInfo(n, (2026, 12, 30, 0, 0, 0)), b, zipfile.ZIP_DEFLATED)   # 中文檔名以 UTF-8 標記寫入；固定時間，重打包可比對
print(json.dumps(dict(V, zip=z, zip_sha256=h(open(z, 'rb').read()), index_sha256=h(INDEX)), ensure_ascii=False, indent=1))
