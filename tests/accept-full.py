#!/usr/bin/env python3
"""完整驗收（TEST-ONLY，虛構資料；會員、引擎、GitHub 資料區為模擬，不是線上驗收）
登入 → 五段問卷 → 完整報告 → 送事件 → 回填成果 → 關頁 → 重新登入讀回同一個案；同一筆回饋重送不重複重評；未登入 401；第二個（免費）帳號登入成功後讀寫第一個帳號的個案都是 403。
真的執行的部分：Pages 發布包（wrangler pages dev）、Worker 部署包（wrangler dev／workerd）、背景程序 case-worker.mjs；瀏覽器用真實網域名稱並自行執行 CORS。
用法：EKO_SITE=<發布包 site 資料夾> EKO_WORKER=<部署包資料夾> CASE_HOST=<頁面填入的後端網域> python3 tests/accept-full.py"""
import os, sys, json, time, socket, shutil, subprocess, hashlib, tempfile, ssl, http.client
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
SITE, WPKG, CH = os.path.abspath(os.environ['EKO_SITE']), os.path.abspath(os.environ['EKO_WORKER']), os.environ['CASE_HOST']
T = tempfile.mkdtemp(prefix='eko-full-'); DATA = T + '/data'; OUT = os.environ.get('EKO_SHOTS') or T + '/shots'; os.makedirs(DATA); os.makedirs(OUT, exist_ok=True); LOG = T + '/calls.jsonl'
PH, RH, BH = 'eko-ai-test.pages.dev', 'eko-rules-test.maggie-28f.workers.dev', 'eko-billing-test.maggie-28f.workers.dev'; PO, API = 'https://' + PH, 'https://' + CH
E1, E2 = 'howard-test@example.com', 'second-test@example.com'
procs = []
def up(name, cmd, env, port, cwd=None, wait=60):
    try: socket.create_connection(('127.0.0.1', port), 0.2).close(); sys.exit(f'連接埠 {port} 已被占用')
    except OSError: pass
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), cwd=cwd, stdout=open(f'{T}/{name}.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True); procs.append(p)
    for _ in range(wait * 5):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.2)
    sys.exit(f'{name} 沒有啟動：' + open(f'{T}/{name}.log').read()[-800:])
ok, cnt = True, [0, 0]
def check(name, c, extra=''):
    global ok; ok &= bool(c); cnt[0] += 1; cnt[1] += 0 if c else 1; print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''), flush=True)
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True); print('== 背景程序（' + tag + '）：' + (o.stdout.strip() or o.stderr[-300:]).replace('\n', '｜'), flush=True)
calls = lambda: len(open(LOG).read().splitlines()) if os.path.exists(LOG) else 0
def raw(host, path, headers=None):
    c = http.client.HTTPSConnection('127.0.0.1', 8443, context=ssl._create_unverified_context()); c.request('GET', path, headers=dict({'Host': host}, **(headers or {}))); r = c.getresponse(); return r.status, {k.lower(): v for k, v in r.getheaders()}, r.read()
def tree(d):
    h = hashlib.sha256()
    for r, ds, fs in sorted(os.walk(d)):
        for f in sorted(fs): h.update((os.path.relpath(os.path.join(r, f), d)).encode() + open(os.path.join(r, f), 'rb').read())
    return h.hexdigest()
FILL = """()=>{const A=window.SAMPLE.answers;for(const nm of new Set([...document.querySelectorAll('input[type=radio][name^="ans."]')].map(e=>e.name))){const v=A[nm.slice(4)];if(v==null)continue;const el=document.querySelector(`input[name="${nm}"][value="${v}"]`);if(el&&!el.checked)el.click();}}"""
CALL = """async ([api,m,p,b,tok])=>{const h={'Content-Type':'application/json'};if(tok)h.Authorization='Bearer '+tok;const r=await fetch(api+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined});let j=null;try{j=await r.json()}catch(_){}return [r.status,j]}"""
sess = """async (api)=>{const a=JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>{try{return JSON.parse(sessionStorage.getItem(k)).token}catch(_){return false}})));const r=await fetch(api+'/auth/eko',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:a.token})});return [r.status,await r.json()]}"""
n = [0]
def shot(pg, name): n[0] += 1; pg.screenshot(path=f'{OUT}/{n[0]:02d}_{name}.png', full_page=True)
def login(pg, email):
    pg.goto(PO + '/?lang=zh'); pg.wait_for_selector('#contact-email', timeout=20000); pg.fill('#contact-email', email); pg.fill('#acct-pw', 'pw-12345678'); pg.check('#consent-start'); pg.click('#start'); pg.wait_for_timeout(1500)
def stop():
    for p in procs:
        try: os.killpg(p.pid, 15)
        except ProcessLookupError: pass
try:
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=eko-local', '-keyout', T + '/k.pem', '-out', T + '/c.pem'], check=True, capture_output=True)
    up('engine', ['node', 'tests/mock-engine.mjs'], {'PORT': '9933', 'MOCK_LOG': LOG}, 9933)
    up('github', ['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
    up('account', ['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966', 'FREE_EMAILS': E2}, 9966)
    shutil.copytree(WPKG, T + '/worker'); open(T + '/worker/.dev.vars', 'w').write('\n'.join(['DATA_TOKEN=test-token', 'SESSION_SECRET=local-test-secret-0123456789abcdef', f'EKO_ALLOWED_EMAILS={E1},{E2}', 'GH_API=http://127.0.0.1:9944', 'EKO_ACCOUNT_VERIFY_URL=http://127.0.0.1:9966/v1/me']) + '\n')
    W = {'WRANGLER_SEND_METRICS': 'false', 'WRANGLER_HIDE_BANNER': 'true', 'CI': '1', 'HTTP_PROXY': '', 'HTTPS_PROXY': '', 'http_proxy': '', 'https_proxy': ''}
    WR = os.environ.get('WRANGLER', 'npx -y wrangler@4').split()
    up('case-api', WR + ['dev', '--port', '9955', '--ip', '127.0.0.1', '--inspector-port', '9231'], W, 9955, cwd=T + '/worker', wait=90)
    up('pages', WR + ['pages', 'dev', SITE, '--port', '8788', '--ip', '127.0.0.1', '--inspector-port', '9232'], W, 8788, cwd=T, wait=90)
    up('edge', ['node', 'tests/local-edge.mjs'], {'PORT': '8443', 'EDGE_MAP': json.dumps({PH: 8788, RH: 9966, BH: 9966, CH: 9955}), 'EDGE_KEY': T + '/k.pem', 'EDGE_CERT': T + '/c.pem'}, 8443)
    V = json.load(open(SITE + '/version.json')); WV = json.load(open(WPKG + '/VERSION.json')); print(f"前端 {V['page_version']}（{V['commit'][:7]}）｜Worker {WV['commit'][:7]}｜背景程序 {subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip()}")
    print('【一】發布包')
    s, h, b = raw(PH, '/'); check('首頁 200，且跳轉到試用頁', s == 200 and b'http-equiv="refresh"' in b and '%E5%95%8F%E5%8D%B7' in b.decode())
    P0 = '/%E5%95%8F%E5%8D%B7%E5%88%86%E6%AE%B5%E8%A9%95%E4%BC%B0_%E8%A9%A6%E7%94%A8'; s, h, b = raw(PH, P0 + '.html'); check('中文檔名 .html → 308 到無副檔名網址（與線上相同）', s == 308 and h['location'].endswith(P0), s)
    s, h, b = raw(PH, P0); check('中文檔名網址 200，內容與打包紀錄一致', s == 200 and hashlib.sha256(b).hexdigest() == V['page_sha256']); check('noindex 標頭保留', h.get('x-robots-tag') == 'noindex')
    with sync_playwright() as p:
        br = p.chromium.launch(env={k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}, args=['--no-proxy-server', '--host-resolver-rules=' + ','.join(f'MAP {x}:443 127.0.0.1:8443' for x in (PH, RH, BH, CH)) + ',MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']); errs = []
        def ctx():
            c = br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900}, ignore_https_errors=True); g = c.new_page(); g.on('pageerror', lambda e: errs.append((e.message + ' @ ' + (e.stack or '').split('\n')[1].strip()[:140]) if '\n' in (e.stack or '') else str(e))); return c, g
        cx, pg = ctx(); fbreq = []; pg.on('request', lambda q: fbreq.append(json.loads(q.post_data)) if q.method == 'POST' and q.url.endswith('/feedback') else None)
        pg.goto(PO + '/'); pg.wait_for_selector('#contact-email', timeout=20000); bar = pg.inner_text('#eko-int-bar')
        check('瀏覽器開綠色網址會停在試用頁', pg.url.startswith(PO + P0), pg.url.split('?')[0][-24:]); check('頁首有 TEST-ONLY 與頁面版本 ' + V['page_version'] + '，沒有「副本」', 'TEST-ONLY' in bar and V['page_version'] in bar and pg.query_selector('#eko-copy-bar') is None)
        print('【二】第一個帳號：登入 → 五段 → 完整報告')
        login(pg, E1); check('登入成功', pg.evaluate("Object.keys(sessionStorage).some(k=>{try{return !!JSON.parse(sessionStorage.getItem(k)).token}catch(_){return false}})"))
        pg.fill('#p-taxid', '99999999'); pg.dispatch_event('#p-taxid', 'change'); pg.wait_for_timeout(600); pg.select_option('#p-respondent', index=1); pg.select_option('#p-size', 'm'); pg.check('input[name="profile.focusSet"][value="CRBM"]'); pg.wait_for_timeout(300); pg.click('#next-profile'); pg.wait_for_timeout(800)
        done = 0
        for sec in range(5):
            pg.click(f'button[data-go="assess"][data-sec="{sec}"] >> nth=-1'); pg.wait_for_timeout(500)
            for _ in range(3): pg.evaluate(FILL); pg.wait_for_timeout(150)
            q = pg.evaluate("[new Set([...document.querySelectorAll('input[name^=\"ans.\"]')].map(e=>e.name)).size, document.querySelectorAll('input[name^=\"ans.\"]:checked').length]"); done += q[1] if q[0] == q[1] else 0
            pg.click('#next-sec'); pg.wait_for_timeout(700)
        check('五段 37 題都答完', done == 37, done)
        pg.click('#generate'); pg.wait_for_selector('text=已保存第 1 版答案', timeout=30000); shot(pg, '完整報告')
        pgs, bad = pg.evaluate("[...new Set([...document.querySelectorAll('#app [data-dpage]')].map(e=>e.dataset.dpage))].filter(k=>/^r[0-8]$/.test(k))"), []
        for k in pgs:
            pg.click(f'#app [data-dpage={k}] >> nth=0'); pg.wait_for_timeout(250); t = pg.inner_text('#app'); lock = '還沒解鎖' in t
            if (k == 'r4') != lock or len(t) < 400 or '限付費會員' in t: bad.append((k, lock, len(t)))
        check('完整報告：五段應有的各頁都能打開（外部要求分析要另填「碳資產」延伸評估，照設計未解鎖）', set(pgs) >= {'r0', 'r1', 'r2', 'r5', 'r6', 'r7', 'r8'} and not bad, bad or '、'.join(pgs)); pg.click('#app [data-dpage=r0] >> nth=0')
        cs = os.listdir(DATA + '/cases'); cid = cs[0]; D = f'{DATA}/cases/{cid}'; check('後端建立一個個案、第 1 版答案', len(cs) == 1 and os.listdir(D + '/answers') == ['r1.json'], cid)
        st = lambda: json.load(open(D + '/state.json')); rq = lambda: [f for f in os.listdir(D + '/requests') if '-FB-' in f]
        print('【三】事件與回填'); worker('基準'); pg.click('#eko-bell'); pg.wait_for_selector('#eko-send'); pg.select_option('#eko-ev', 'EVT-CASE-SUB'); pg.fill('#eko-ver', '1'); pg.click('#eko-send'); pg.wait_for_selector('text=已送出 EVT-CASE-SUB v1'); worker('事件重評'); check('事件以第 1 版答案重評完成', len(st()['reevals']) == 1 and st()['reevals'][0]['baseline_ref']['rev'] == 1)
        pg.click('#eko-ov-rv'); pg.wait_for_selector('#rv-rec')
        def fill(k, d):
            pg.click(f'#rv [data-rv=kind][data-k={k}]'); pg.wait_for_timeout(150)
            for a, v in d.items(): (pg.select_option if pg.eval_on_selector('#rv-' + a, 'e=>e.tagName') == 'SELECT' else pg.fill)('#rv-' + a, v)
            pg.click('#rv [data-rv=send]'); pg.wait_for_selector('#rv [role=status]:has-text("已保存")', timeout=15000)
        fill('target', {'metric': '訂閱試辦轉換率', 'baseline': '0', 'target': '30', 'unit': '%', 'basis': '改簽月費的品項比例', 'set_at': '2027-02-15', 'due': '2028-01-15', 'text': '訂閱試辦轉換率 30%', 'source': '企業設定（虛構）'})
        fill('action', {'action': '對兩家客戶提出月費報價', 'from': '2027-07-01', 'to': '2027-12-31', 'source': '企業回填（虛構）'})
        fill('outcome', {'actual': '18', 'from': '2027-07-01', 'to': '2027-12-31', 'status': 'complete', 'source': 'CRM（虛構）'})
        oc = fbreq[-1]; check('目標、行動、成果入帳，排入一次重評', len(os.listdir(D + '/feedback')) == 3 and len(rq()) == 1, oc['id'])
        s, j = pg.evaluate(sess, API); S1 = j['session']; r = pg.evaluate(CALL, [API, 'POST', f'/api/cases/{cid}/feedback', oc, S1]); check('重評前重送同一筆：不重複入帳、不再排程', r[0] == 200 and r[1]['existing'] and not r[1]['requeued'] and len(rq()) == 1 and len(os.listdir(D + '/feedback')) == 3, r[0])
        cx.close(); print('   （關閉頁面）'); c0 = calls(); worker('回饋重評'); check('重評完成一次，引擎只呼叫一次', len(st()['followups']) == 1 and calls() == c0 + 1, calls() - c0)
        print('【四】關頁後重新登入'); cx, pg = ctx(); login(pg, E1); pg.wait_for_selector('#rv-out', timeout=15000); t = pg.inner_text('#rv')
        check('讀回同一個個案', cid in t and len(os.listdir(DATA + '/cases')) == 1, cid); check('答案版本仍是第 1 版', '第 1 版答案' in t); check('讀回行動與成果 18% 對 30%', '對兩家客戶提出月費報價' in t and '18%' in pg.inner_text('#rv-out') and '30%' in pg.inner_text('#rv-out')); check('有下一步、再評估條件與試辦假設標示', '再試一期' in pg.inner_text('#rv-next') and '試辦假設' in pg.inner_text('#rv-next') and '訂閱試辦轉換率' in pg.inner_text('#rv-when')); shot(pg, '重新登入讀回')
        s, j = pg.evaluate(sess, API); S1 = j['session']; r = pg.evaluate(CALL, [API, 'POST', f'/api/cases/{cid}/feedback', oc, S1]); worker('重評後重送'); check('重評完成後再重送：請求、重評、引擎呼叫都沒有增加', r[1]['existing'] and not r[1]['requeued'] and len(rq()) == 1 and len(st()['followups']) == 1 and calls() == c0 + 1)
        def chk(g, btn):
            g.goto(PO + '/check.html'); g.wait_for_function("!document.getElementById('who').textContent.startsWith('讀取')"); g.fill('#cid', cid); g.click(btn); g.wait_for_function("!/檢查中/.test(document.getElementById('sum').textContent)", timeout=20000); return g.inner_text('#sum')
        CHK = os.path.exists(SITE + '/check.html')
        if CHK: h1 = tree(DATA); r = chk(pg, '#b3'); check('檢查頁：擁有者重送同一筆成果，沒有重複', r == '全部通過' and tree(DATA) == h1, r); r = chk(pg, '#b2'); check('檢查頁：擁有者按跨帳號檢查會被提醒換帳號，不寫入', '第二個帳號' in r and tree(DATA) == h1, r)
        ek = 'EVT-CASE-SUB_v1'; RD = [('GET', f'/api/cases/{cid}', None), ('GET', f'/api/cases/{cid}/feedback', None), ('GET', f'/api/cases/{cid}/baseline/1', None), ('GET', f'/api/cases/{cid}/reeval/{ek}', None)]
        r1 = json.load(open(D + '/answers/r1.json')); WT = [('POST', f'/api/cases/{cid}/answers', {'intake': r1['intake'], 'idem': 'x-other'}), ('POST', f'/api/cases/{cid}/events', {'event_id': 'EVT-CASE-SUB', 'version': 2, 'answers_rev': 1}), ('POST', f'/api/cases/{cid}/feedback', dict(oc, id='OC-OTHER-1')), ('POST', f'/api/cases/{cid}/feedback', oc)]
        ow = [pg.evaluate(CALL, [API, m, u, None, S1])[0] for m, u, _ in RD]; check('對照：擁有者讀這四個端點都是 200', ow == [200] * 4, ow); h0 = tree(DATA); cx.close()
        print('【五】未登入'); cx, pg = ctx(); pg.goto(PO + '/?lang=zh'); pg.wait_for_selector('#contact-email')
        LS = [('GET', '/api/me', None), ('GET', '/api/cases', None), ('POST', '/api/cases', {'intake': r1['intake']})] + RD + WT
        a = [pg.evaluate(CALL, [API, m, u, b, None])[0] for m, u, b in LS]; check(f'沒有登入：{len(LS)} 個讀寫請求都是 401', a == [401] * len(LS), a)
        a = [pg.evaluate(CALL, [API, m, u, b, S1[:-3] + 'abc'])[0] for m, u, b in LS]; check('竄改過的工作階段：全部 401', a == [401] * len(LS), a)
        r = pg.evaluate(CALL, [API, 'POST', '/auth/eko', {'token': 'eko-forged'}, None]); check('無效的會員憑證不能換工作階段 → 401', r[0] == 401)
        r = pg.evaluate(CALL, [API, 'GET', '/auth/login?return=' + PO + '/', None, None]); check('沒設定 GitHub OAuth 時：GitHub 登入回 501，EKO 會員登入不受影響', r[0] == 501, r[1])
        if CHK: r = chk(pg, '#b1'); check('檢查頁：未登入檢查全部 401', r == '全部通過', r)
        print('【六】第二個帳號（免費）'); login(pg, E2); s, j = pg.evaluate(sess, API); S2 = (j or {}).get('session'); me = pg.evaluate(CALL, [API, 'GET', '/api/me', None, S2]); check('第二個帳號登入成功（後端認得是自己）', s == 200 and me[0] == 200 and me[1]['login'].endswith(E2), me)
        check('維持免費會員', '免費' in pg.inner_text('#mbtn'), pg.inner_text('#mbtn')); check('登入後看不到別人的回訪', pg.query_selector('#rv') is None)
        r = pg.evaluate(CALL, [API, 'GET', '/api/cases', None, S2]); check('個案清單是空的', r[0] == 200 and r[1]['cases'] == [])
        a = [pg.evaluate(CALL, [API, m, u, b, S2])[0] for m, u, b in RD]; check('讀第一個帳號的個案：4 個端點都是 403', a == [403] * 4, a)
        a = [pg.evaluate(CALL, [API, m, u, b, S2])[0] for m, u, b in WT]; check('寫第一個帳號的個案：答案、事件、回饋（新的與重送）都是 403', a == [403] * 4, a)
        if CHK: r = chk(pg, '#b2'); check('檢查頁：第二個帳號跨帳號檢查全部 403', r == '全部通過', r); shot(pg, '跨帳號檢查')
        check('被擋下後資料區完全沒有變動', tree(DATA) == h0); shot(pg, '第二個帳號'); cx.close(); check('頁面沒有錯誤', not errs, '；'.join(errs[:3])); br.close()
finally: stop()
print(f'\n{cnt[0]} 項，失敗 {cnt[1]}｜結果：' + ('全部通過' if ok else '有失敗')); sys.exit(0 if ok else 1)
