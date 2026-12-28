#!/usr/bin/env python3
"""驗收：完整個案流程（本機）。網頁 → 個案後端（backend/case-api，短期登入工作階段）→ 模擬 GitHub（私有資料 repo＋OAuth）→ 背景程序（case-worker，模擬引擎）→ 關頁 → 重新開頁看結果 → 重送同版本。
真實引擎與真實 GitHub 不在本機測試範圍：真實引擎另由 Actions 診斷確認（tests/case-engine-diag.result.txt）。"""
import json, os, subprocess, sys, time, shutil, socket
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
DATA, OUT = '/tmp/eko-case-e2e', os.path.join(ROOT, 'tests', 'case-flow')
shutil.rmtree(DATA, ignore_errors=True); os.makedirs(DATA); os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
procs = []
def up(cmd, env, port):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動：' + str(cmd))
subprocess.run(['pkill', '-f', 'dev-server.mjs']); subprocess.run(['pkill', '-f', 'mock-engine.mjs']); subprocess.run(['pkill', '-f', 'mock-github.mjs']); subprocess.run(['pkill', '-f', 'http.server 8765']); time.sleep(0.3)
up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933'}, 9933)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
up([sys.executable, '-m', 'http.server', '8765'], {}, 8765)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8765', 'ALLOWED_LOGINS': 'gbyhoward-star,other-tester', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token',
    'SESSION_SECRET': 'local-test-secret', 'GH_OAUTH_ID': 'oauth-id', 'GH_OAUTH_SECRET': 'oauth-secret', 'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944'}, 9955)
BASE = 'http://127.0.0.1:8765/?case_api=http://127.0.0.1:9955'
import urllib.request
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def as_user(u): OP.open('http://127.0.0.1:9944/__login?as=' + u).read()
def api(path, tok, method='GET', body=None):
    rq = urllib.request.Request('http://127.0.0.1:9955' + path, method=method, data=json.dumps(body).encode() if body else None, headers={'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json'})
    try: r = OP.open(rq); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + extra) if extra else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True)
    print('== 背景程序（' + tag + '）：' + (o.stdout.strip() or o.stderr.strip()).replace('\n', '｜'))
def state(cid): return json.load(open(f'{DATA}/cases/{cid}/state.json'))
n = [0]
def shot(pg, name): n[0] += 1; pg.screenshot(path=f'{OUT}/{n[0]:02d}_{name}.png', full_page=True)
def connect(pg):
    pg.click('button[data-act=login]')
def storage(pg): return pg.evaluate('JSON.stringify({ls: Object.assign({}, localStorage), ss: Object.assign({}, sessionStorage)})')
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); errs = []
        # ---------- 第一次開頁：填答 → 送出 → 基準 ----------
        cx = br.new_context(viewport={'width': 390, 'height': 900}); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE); pg.wait_for_selector('button[data-act=case-new]'); shot(pg, '首頁')
        as_user('gbyhoward-star'); pg.click('button[data-act=case-new]'); pg.wait_for_selector('button[data-act=login]'); shot(pg, '登入'); check('頁面沒有 token 欄位', pg.query_selector('#gh-token') is None and pg.query_selector('input[type=password]') is None); connect(pg)
        pg.wait_for_selector('#p-focus'); check('帶入北辰，主要競爭方式已帶入', pg.input_value('#p-focus') == 'CRBM')
        pg.click('button[data-go=s0]'); pg.check('input[name=a-Q1][value="4"]'); shot(pg, '改答Q1')   # 改一項填答：Q1 2 → 4
        for _ in range(4): pg.click('#app .nav button.p')
        pg.click('#app .nav button.p'); pg.wait_for_selector('button[data-act=gen]'); shot(pg, '送出前')
        pg.click('button[data-act=gen]'); pg.wait_for_selector('text=目前基準'); time.sleep(0.5)
        cid = pg.evaluate('new URLSearchParams(location.search).get("case")'); print('   個案', cid)
        A1 = json.load(open(f'{DATA}/cases/{cid}/answers/r1.json'))
        check('答案寫入私有資料 repo（第 1 版），Q1 為改過的 4', A1['intake']['answers']['Q1'] == 4 and A1['intake']['profile']['focus'] == 'CRBM')
        check('網頁顯示等待背景程序', '等待背景程序產生' in pg.inner_text('#app')); shot(pg, '等待基準')
        worker('基準'); pg.click('button[data-act=case-reload]'); pg.wait_for_selector('text=看完整基準報告')
        S1 = state(cid); B1 = S1['baselines']['1']
        check('基準報告完成並保存（引擎回應雜湊、答案雜湊、引擎標示）', B1['status'] == 'ok' and B1['engine']['response_sha256'] and os.path.exists(f'{DATA}/cases/{cid}/baseline-r1.json'))
        check('網頁顯示基準方向與來源', B1['summary']['direction'] in pg.inner_text('#app')); shot(pg, '基準完成')
        pg.click('button[data-act=case-report]'); pg.wait_for_selector('text=商模策略報告'); shot(pg, '完整基準報告')
        check('完整基準報告標示來自背景程序產生的第 1 版', '第 1 版答案的基準報告' in pg.inner_text('#app'))
        pg.click(f'button[data-act=case-open]'); pg.wait_for_selector('#ev-id')
        # ---------- 送入事件 → 關頁 ----------
        pg.select_option('#ev-id', 'EVT-CASE-SUB'); pg.fill('#ev-ver', '1'); pg.dispatch_event('#ev-ver', 'change'); pg.click('button[data-act=ev-send]'); pg.wait_for_selector('text=已送出，等待背景程序')
        shot(pg, '事件已送出'); check('事件送出後顯示處理狀態', '已送出，等待背景程序' in pg.inner_text('#app'))
        st0 = storage(pg); tok = pg.evaluate('1') and None
        check('瀏覽器儲存沒有工作階段、token 或個案答案', 'Bearer' not in st0 and '"s"' not in st0 and 'eko_ai_v1' not in st0 and 'Q1' not in st0, st0[:120])
        cx.close(); print('   （已關閉頁面）')
        worker('事件，頁面已關閉')
        # ---------- 重新開頁：同一個案 ----------
        cx = br.new_context(viewport={'width': 390, 'height': 900}); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE + '&case=' + cid); pg.wait_for_selector('button[data-act=login]'); connect(pg); pg.wait_for_selector('text=警報與重評結果'); time.sleep(0.5)
        S2 = state(cid); rv = [r for r in S2['reevals'] if r['event']['key'] == 'EVT-CASE-SUB_v1'][0]; txt = pg.inner_text('#app'); shot(pg, '重新開頁看警報')
        check('警報引用這次建立的基準（第 1 版、同一回應雜湊）', rv['baseline_ref']['rev'] == 1 and rv['baseline_ref']['response_sha256'] == B1['engine']['response_sha256'] and B1['engine']['response_sha256'][:12] in txt)
        check('北辰個案收到通知（觸發重評）', len(S2['notices']) == 1 and S2['notices'][0]['level'] == 'TRIGGER_M1')
        check('重評用同一份答案＋上一版報告', rv['engine'] is not None and rv['engine_diff'] is not None)
        for k in ['發生什麼', '為什麼影響這家企業', '涉及哪些商模元素', '原建議變不變', '重評前後對照', '請誰查什麼', '證據來源']: check('警報顯示「' + k + '」', k in txt)
        c = S2['control']['EVT-CASE-SUB_v1']; check('康和對照個案留下不適用理由', c['applicability'] == 'NOT_APPLICABLE' and c['reason'] in txt, c['reason'])
        # ---------- 重送同版本 ----------
        pg.select_option('#ev-id', 'EVT-CASE-SUB'); pg.fill('#ev-ver', '1'); pg.dispatch_event('#ev-ver', 'change'); pg.click('button[data-act=ev-send]'); pg.wait_for_selector('text=已送出，等待背景程序')
        worker('重送同版本'); pg.click('button[data-act=case-reload]'); time.sleep(0.3)
        S3 = state(cid); check('重送同版本：通知數不變、狀態為重複', len(S3['notices']) == 1 and any(r['status'] == 'duplicate' for r in S3['requests'].values()))
        check('網頁顯示重送不重複處理', '重送同版本：不重複處理' in pg.inner_text('#app')); shot(pg, '重送同版本')
        # ---------- 改答 → 第 2 版基準 → 新版本事件引用第 2 版 ----------
        pg.click('button[data-act=case-edit]'); pg.click('button[data-go=s0]'); pg.check('input[name=a-Q1][value="5"]')
        for _ in range(5): pg.click('#app .nav button.p')
        pg.click('button[data-act=gen]'); pg.wait_for_selector('text=目前基準'); worker('第 2 版基準'); pg.click('button[data-act=case-reload]'); pg.wait_for_selector('text=與上一版')
        shot(pg, '第2版基準'); S4 = state(cid); check('第 2 版答案產生第 2 版基準，畫面列出與上一版比較', S4['baselines']['2']['status'] == 'ok' and '與上一版（第 1 版）比較' in pg.inner_text('#app'))
        pg.select_option('#ev-id', 'EVT-CASE-SUB'); pg.fill('#ev-ver', '2'); pg.dispatch_event('#ev-ver', 'change'); pg.click('button[data-act=ev-send]'); pg.wait_for_selector('text=已送出，等待背景程序')
        worker('事件 v2'); pg.click('button[data-act=case-reload]'); time.sleep(0.3)
        S5 = state(cid); r2 = [r for r in S5['reevals'] if r['event']['key'] == 'EVT-CASE-SUB_v2'][0]
        check('新版本事件引用第 2 版基準', r2['baseline_ref']['rev'] == 2 and r2['baseline_ref']['response_sha256'] == S4['baselines']['2']['engine']['response_sha256'])
        check('通知數 2（v1、v2 各一）', len(S5['notices']) == 2); shot(pg, '最終')
        # 不適用事件
        pg.select_option('#ev-id', 'EVT-CASE-PHARMA'); pg.fill('#ev-ver', '1'); pg.dispatch_event('#ev-ver', 'change'); pg.click('button[data-act=ev-send]'); pg.wait_for_selector('text=已送出，等待背景程序')
        worker('不適用事件'); S6 = state(cid); r3 = [r for r in S6['reevals'] if r['event']['key'] == 'EVT-CASE-PHARMA_v1'][0]
        check('製藥事件：北辰個案不適用、不通知；康和適用並重評', r3['applicability'] == 'NOT_APPLICABLE' and len(S6['notices']) == 2 and S6['control']['EVT-CASE-PHARMA_v1']['level'] == 'TRIGGER_M1', r3['reason'])
        # 權限：別的帳號讀不到這個個案；未授權帳號不能登入；無工作階段一律 401
        as_user('other-tester'); cx2 = br.new_context(); p2 = cx2.new_page(); p2.goto(BASE + '&case=' + cid); p2.wait_for_selector('button[data-act=login]'); p2.click('button[data-act=login]'); p2.wait_for_selector('text=沒有這個個案的權限'); check('其他帳號開不了這個個案（403）', '沒有這個個案的權限' in p2.inner_text('#app')); cx2.close()
        as_user('stranger'); cx3 = br.new_context(); p3 = cx3.new_page(); p3.goto(BASE); p3.click('button[data-act=case-new]'); p3.click('button[data-act=login]'); p3.wait_for_selector('text=此帳號沒有測試權限'); check('未授權帳號不能登入', True); cx3.close()
        code, j = api('/api/cases/' + cid, 'forged.token'); check('偽造或沒有工作階段 → 401', code == 401, str(code))
        code, j = api('/api/cases/' + cid + '/events', 'x', 'POST', {'event_id': 'EVIL', 'version': 1}); check('未登入不能送事件', code == 401)
        check('網頁沒有錯誤', not errs, '；'.join(errs))
        print('   畫面寬度', pg.evaluate('document.documentElement.scrollWidth'))
        br.close()
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    for p_ in procs: p_.terminate()
