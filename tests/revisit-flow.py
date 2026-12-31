#!/usr/bin/env python3
"""驗收：第二次回訪畫面（Maggie repo 的 howard 分支頁面；模擬會員、引擎、私有資料，不是線上驗收）
登入 → 報告與基準 → 受控事件重評 → 在頁面回填目標、行動、限制、成果 18%（第一次排程失敗，重送補排）→ 關頁 → 背景重評
→ 全新瀏覽器重新登入 → 同一頁看到原建議、行動、18% 對 30%、下一步、再評估條件。頁面路徑由 EKO_PAGE 指定。
EKO_AS_PAGES=1：瀏覽器以 https://eko-ai-test.pages.dev 的網域開頁（內容與服務都導到本機模擬），用來驗網域判斷與後端允許來源；仍不是線上驗收。"""
import os, sys, json, time, socket, shutil, subprocess, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
PAGE = os.environ.get('EKO_PAGE', '/home/claude/eko-local/eko_integrated.html'); PDIR, PNAME = os.path.dirname(PAGE), os.path.basename(PAGE)
DATA, OUT = '/tmp/eko-rv-e2e', os.environ.get('EKO_SHOTS', '/tmp/eko-rv-shots')
shutil.rmtree(DATA, ignore_errors=True); os.makedirs(DATA); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
AS_PAGES = os.environ.get('EKO_AS_PAGES') == '1'; PO = 'https://eko-ai-test.pages.dev'
ORIGINS = __import__('re').search(r'^ALLOWED_ORIGINS = "(.*)"$', open('backend/case-api/wrangler.toml').read(), 8).group(1) if AS_PAGES else 'http://127.0.0.1:8766'
procs = []
def up(cmd, env, port, cwd=None):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(60):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動：' + ' '.join(cmd))
for n in ['dev-server.mjs', 'mock-github.mjs', 'mock-engine.mjs', 'mock-eko-account.mjs', 'http.server 8766']: subprocess.run(['pkill', '-f', n])
time.sleep(0.4)
up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933'}, 9933)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
up(['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966'}, 9966)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': ORIGINS, 'ALLOWED_LOGINS': 'x', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret',
    'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944', 'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com,second-test@example.com'}, 9955)
up([sys.executable, '-m', 'http.server', '8766'], {}, 8766, cwd=PDIR)
U = f'http://127.0.0.1:8766/{PNAME}?api=http://127.0.0.1:9966&bill=http://127.0.0.1:9966&case_api=http://127.0.0.1:9955'
FILL = """(chg)=>{const A=Object.assign({},window.SAMPLE.answers,chg);const names=[...new Set([...document.querySelectorAll('input[type=radio][name^="ans."]')].map(e=>e.name))];let n=0;
for(const nm of names){const q=nm.slice(4),v=A[q];if(v==null)continue;const el=document.querySelector(`input[name="${nm}"][value="${v}"]`);if(el){el.click();n++;}}return n}"""
def pages(cx):   # 以 Pages 網域開頁：頁面取自本機檔案，EKO 測試服務與個案後端導到本機模擬（保留 Origin）
    if not AS_PAGES: return cx
    M = {'https://eko-rules-test.maggie-28f.workers.dev': 'http://127.0.0.1:9966', 'https://eko-billing-test.maggie-28f.workers.dev': 'http://127.0.0.1:9966', 'https://case-api.test': 'http://127.0.0.1:9955'}
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def h(route):
        q = route.request; u = q.url
        if u.startswith(PO + '/'): return route.fulfill(status=200, content_type='text/html; charset=utf-8', body=open(PAGE, encoding='utf-8').read().replace("window.EKO_CASE_API_URL = '';", "window.EKO_CASE_API_URL = 'https://case-api.test';"))
        for a, b in M.items():
            if u.startswith(a):
                hd = {k: v for k, v in q.headers.items() if k in ('content-type', 'authorization')}; hd['Origin'] = PO
                try: x = op.open(urllib.request.Request(b + u[len(a):], data=q.post_data_buffer, headers=hd, method=q.method))
                except urllib.error.HTTPError as e: x = e
                hs = {k.lower(): v for k, v in x.headers.items() if k.lower() in ('content-type', 'access-control-allow-origin', 'access-control-allow-headers', 'access-control-allow-methods')}
                return route.fulfill(status=getattr(x, 'status', None) or x.code, headers=hs, body=x.read())
        return route.abort()
    cx.route('**/*', h); return cx
if AS_PAGES: U = PO + '/%E5%95%8F%E5%8D%B7%E5%88%86%E6%AE%B5%E8%A9%95%E4%BC%B0_%E8%A9%A6%E7%94%A8?lang=zh'
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True); print('== 背景程序（' + tag + '）：' + o.stdout.strip().replace('\n', '｜'))
def cases(): return sorted(os.listdir(DATA + '/cases')) if os.path.exists(DATA + '/cases') else []
def state(c): return json.load(open(f'{DATA}/cases/{c}/state.json'))
n = [0]
def shot(pg, name, full=True): n[0] += 1; pg.screenshot(path=f'{OUT}/{n[0]:02d}_{name}.png', full_page=full)
def login(pg, email):
    pg.goto(U); pg.wait_for_selector('#contact-email'); pg.fill('#contact-email', email); pg.fill('#acct-pw', 'pw-12345678'); pg.check('#consent-start'); pg.click('#start'); pg.wait_for_timeout(1500)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); errs = []
        cx = pages(br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900})); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        # ---- 1) 綠色首頁登入 → 北辰（統編 99999999 帶入虛構示範）→ 改答 Q1 → 產生報告 ----
        login(pg, 'howard-test@example.com')
        pg.fill('#p-taxid', '99999999'); pg.dispatch_event('#p-taxid', 'change'); pg.wait_for_timeout(600)
        pg.select_option('#p-respondent', index=1); pg.select_option('#p-size', 'm'); pg.check('input[name="profile.focusSet"][value="CRBM"]'); pg.wait_for_timeout(300)
        pg.click('#next-profile'); pg.wait_for_timeout(800)
        for sec in range(5):
            pg.click(f'button[data-go="assess"][data-sec="{sec}"] >> nth=-1'); pg.wait_for_timeout(500)
            for _ in range(3): pg.evaluate(FILL, {'Q1': 4}); pg.wait_for_timeout(150)
            pg.click('#next-sec'); pg.wait_for_timeout(700)
        pg.click('#generate'); pg.wait_for_selector('text=已保存第 1 版答案', timeout=20000); cid = cases()[0]; worker('基準')
        pg.click('#eko-bell'); pg.wait_for_selector('#eko-send'); pg.select_option('#eko-ev', 'EVT-CASE-SUB'); pg.fill('#eko-ver', '1'); pg.click('#eko-send'); pg.wait_for_selector('text=已送出 EVT-CASE-SUB v1'); worker('事件重評')
        if AS_PAGES: check('Pages 授權入口：保留 TEST-ONLY 標示與頁面版本，不再顯示「副本」', 'TEST-ONLY' in pg.inner_text('#eko-int-bar') and '頁面版本' in pg.inner_text('#eko-int-bar') and pg.query_selector('#eko-copy-bar') is None, pg.inner_text('#eko-int-bar')[-28:])
        pg.click('#eko-ov-rv'); pg.wait_for_selector('#rv-rec'); check('事件重評後可打開「第二次回訪」，尚未回填時不顯示下一步', '回填成果並完成背景重評後，才會有下一步' in pg.inner_text('#rv-next')); shot(pg, '回填前')
        def kind(k): pg.click(f'#rv [data-rv=kind][data-k={k}]'); pg.wait_for_timeout(150)
        def fill(d):
            for k, v in d.items():
                el = '#rv-' + k
                if pg.eval_on_selector(el, 'e=>e.tagName') == 'SELECT': pg.select_option(el, v)
                else: pg.fill(el, v)
        def send(want='已保存'): pg.click('#rv [data-rv=send]'); pg.wait_for_selector(f'#rv [role=status]:has-text("{want}")', timeout=10000); return pg.inner_text('#rv [role=status]')
        kind('outcome'); check('沒有目標時不能回填成果', '請先回填目標' in pg.inner_text('#rv-fill'))
        kind('target'); fill({'metric': '訂閱試辦轉換率', 'baseline': '0', 'target': '30', 'unit': '%', 'basis': '報價品項中改簽月費的品項比例', 'set_at': '2027-02-15', 'due': '2028-01-15', 'text': '訂閱試辦轉換率 30%', 'source': '企業設定（虛構）'}); send()
        kind('action'); m = (pg.click('#rv [data-rv=send]'), pg.wait_for_selector('#rv [role=status]:has-text("送出沒有完成")'), pg.inner_text('#rv [role=status]'))[2]; check('缺欄位時說明原因，不標示已保存', '缺欄位' in m, m[:80])
        fill({'action': '對兩家客戶 20 個品項提出月費報價並追蹤簽約', 'from': '2027-07-01', 'to': '2027-12-31', 'source': '企業回填（虛構）'}); send()
        kind('constraint'); fill({'category': 'funding', 'metric': '改訂閱後 12 個月營運資金需求', 'value': '增加約 800 萬元', 'from': '2027-01-01', 'to': '2027-02-15', 'source': '財務試算（虛構）'}); send()
        kind('outcome'); check('成果自動帶入目標口徑', pg.input_value('#rv-basis') == '報價品項中改簽月費的品項比例')
        fill({'actual': '18', 'from': '2027-07-01', 'to': '2027-12-31', 'status': 'complete', 'source': 'CRM 簽約紀錄（虛構）'})
        urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://127.0.0.1:9944/__failput?match=/requests/&n=1').read()
        m = send('已入帳，但排入重評失敗'); check('排程失敗：頁面說明已入帳、可重送同一筆', '重送同一筆' in m); shot(pg, '排程失敗')
        m = send('已補排一次'); D = f'{DATA}/cases/{cid}'; fbs = os.listdir(D + '/feedback'); rqs = [f for f in os.listdir(D + '/requests') if '-FB-' in f]
        check('重送後：回饋 4 筆、重評請求 1 筆', len(fbs) == 4 and len(rqs) == 1, (len(fbs), len(rqs))); shot(pg, '已補排等待重評')
        check('等待重評時有說明', '還在等背景重評' in pg.inner_text('#rv'))
        cx.close(); print('   （關閉頁面與瀏覽器）'); worker('回饋重評（頁面已關閉）'); worker('再跑一次')
        check('重評只做一次', len(state(cid)['followups']) == 1)
        cx = pages(br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900})); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, 'howard-test@example.com'); pg.wait_for_selector('#rv-rec', timeout=10000); check('全新瀏覽器重新登入：直接打開第二次回訪', '#revisit' in pg.url, pg.url.split('#')[-1])
        g = {k: pg.inner_text('#rv-' + k) for k in ('rec', 'act', 'out', 'next', 'when')}; rv = state(cid)['reevals'][0]
        check('同一頁：原建議', rv['after_detail']['direction'] in g['rec'], rv['after_detail']['direction'])
        check('同一頁：已採取的行動', '對兩家客戶 20 個品項提出月費報價' in g['act'] and '800 萬元' in g['act'])
        check('同一頁：成果 18% 對 30%', '18%' in g['out'] and '30%' in g['out'] and '未達標' in g['out'] and '60%' in g['out'])
        check('同一頁：下一步', '調整報價或分期條件，再試一期' in g['next'])
        check('「達目標 50%」標為試辦假設、尚未驗證', '試辦假設' in g['next'] and '尚未驗證' in g['next'])
        check('同一頁：再評估條件', '訂閱試辦轉換率' in g['when'] and '新版本' in g['when']); shot(pg, '重新登入第二次回訪')
        pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(300); w = pg.evaluate('document.documentElement.scrollWidth'); check('手機寬度不會左右捲動', w <= 390, w); shot(pg, '手機')
        pg.goto('about:blank'); pg.goto(U); pg.wait_for_timeout(1500); pg.click('#start'); pg.wait_for_selector('#rv-rec', timeout=10000); check('仍在登入狀態重新開頁：按開始就讀回同一筆紀錄', '18%' in pg.inner_text('#rv-out'))
        cx.close(); cx = pages(br.new_context(locale='zh-TW')); pg = cx.new_page(); login(pg, 'second-test@example.com'); pg.wait_for_timeout(800); check('另一個帳號登入看不到這份回訪', pg.query_selector('#rv') is None); cx.close()
        check('頁面沒有錯誤', not errs, '；'.join(errs[:3])); br.close()
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    for p_ in procs: p_.terminate()
sys.exit(0 if ok else 1)
