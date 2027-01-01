#!/usr/bin/env python3
"""市場訊號管理員專頁：本機驗收（TEST-ONLY，虛構文章；會員服務與 GitHub 資料區為模擬，不是線上驗收）
真的執行的部分：Pages 發布包（wrangler pages dev）、Worker 部署包（workerd）、專頁與登入頁（Chromium）。Worker 的對外連線逐筆記錄，用來證明停用的來源真的沒有被抓。
用法：EKO_SITE=<發布包 site> WORKER_JS=<worker.js> WRANGLER=<wrangler 路徑> MINIFLARE_FROM=<含 miniflare 的套件內任一檔案> python3 tests/signals-accept.py"""
import os, sys, json, time, socket, subprocess, tempfile, urllib.request, concurrent.futures
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT); SITE = os.path.abspath(os.environ['EKO_SITE'])
T = tempfile.mkdtemp(prefix='eko-signals-'); DATA = T + '/data'; OUTLOG = T + '/out.jsonl'; SHOT = os.environ.get('EKO_SHOTS') or T + '/shots'; os.makedirs(DATA); os.makedirs(SHOT, exist_ok=True); open(OUTLOG, 'w').close()
PH, RH, BH, CH = 'eko-ai-test.pages.dev', 'eko-rules-test.maggie-28f.workers.dev', 'eko-billing-test.maggie-28f.workers.dev', 'eko-case-api.maggie-28f.workers.dev'; PO, API = 'https://' + PH, 'https://' + CH
ADM, MEM, OUTS = 'admin-test@example.com', 'member-test@example.com', 'outsider@example.com'
procs, cnt = [], [0, 0]
def up(name, cmd, env, port):
    try: socket.create_connection(('127.0.0.1', port), 0.2).close(); sys.exit(f'連接埠 {port} 已被占用')
    except OSError: pass
    procs.append(subprocess.Popen(cmd, env=dict(os.environ, **env), cwd=ROOT, stdout=open(f'{T}/{name}.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True))
    for _ in range(450):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.2)
    sys.exit(f'{name} 沒有啟動：' + open(f'{T}/{name}.log').read()[-800:])
def check(t, c, x=''): cnt[0] += 1; cnt[1] += 0 if c else 1; print(('  通過 ' if c else '  失敗 ') + t + (f'：{x}' if x != '' else ''), flush=True)
box = lambda: json.load(open(DATA + '/signals/inbox.json')); cfg = lambda: json.load(open(DATA + '/signals/config.json')); outs = lambda: [json.loads(l) for l in open(OUTLOG)]
feeds = lambda n: [x['p'] for x in outs()[n:] if x['h'] == PH]
def ctrl(p, b=b'{}'): return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request('http://127.0.0.1:9956' + p, data=b), timeout=60).read()
CALL = """async ([m,p,b,tok])=>{const h={'Content-Type':'application/json'};if(tok)h.Authorization='Bearer '+tok;const r=await fetch('%s'+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined});let j=null;try{j=await r.json()}catch(_){}return [r.status,j]}""" % API
SES = """async ()=>{const a=JSON.parse(sessionStorage.getItem('eko_acct'));const r=await fetch('%s/auth/eko',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:a.token})});const j=await r.json();return [r.status,j.session]}""" % API
A = '/api/admin/signals'
def login(pg, e): pg.goto(PO + '/?lang=zh'); pg.wait_for_selector('#contact-email', timeout=30000); pg.fill('#contact-email', e); pg.fill('#acct-pw', 'pw-12345678'); pg.check('#consent-start'); pg.click('#start'); pg.wait_for_function("() => !!sessionStorage.getItem('eko_acct')", timeout=15000); pg.wait_for_timeout(600)
def msg(pg, has): pg.wait_for_function("t=>{const m=document.getElementById('msg');return m&&m.textContent.includes(t)}", arg=has, timeout=30000); return pg.inner_text('#msg')
def admin(pg): pg.goto(PO + '/signals-admin'); pg.wait_for_selector('#kw-form', timeout=20000)
def add_kw(pg, t, c): pg.fill('#kw-form [name=term]', t); pg.select_option('#kw-form [name=category]', c); pg.click('#kw-form button'); msg(pg, '已新增關鍵字')
def add_src(pg, n, ty, u, want='已新增來源'): pg.fill('#src-form [name=name]', n); pg.select_option('#src-form [name=type]', ty); pg.fill('#src-form [name=url]', u); pg.click('#src-form button[type=submit]'); return msg(pg, want)
def collect(pg): n = len(outs()); pg.click('#collect'); m = msg(pg, '收集完成'); r = box()['runs'][0]; return m, json.load(open(f"{DATA}/signals/runs/{r['id']}.json")), n
def hits(run): return {x['url'].split('id=')[1].split('&')[0]: [h['term'] for h in x['hits']] for x in run['results'] if 'id=' in x['url']}
try:
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=eko-local', '-keyout', T + '/k.pem', '-out', T + '/c.pem'], check=True, capture_output=True)
    up('github', ['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token', 'MOCK_GH_LOG': T + '/gh.jsonl'}, 9944); up('account', ['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966', 'FREE_EMAILS': MEM}, 9966); up('bad', ['node', 'tests/signals-badfeeds.mjs'], {'PORT': '9977'}, 9977)
    up('pages', os.environ.get('WRANGLER', 'npx -y wrangler@4').split() + ['pages', 'dev', SITE, '--port', '8788', '--ip', '127.0.0.1', '--inspector-port', '9232'], {'WRANGLER_SEND_METRICS': 'false', 'CI': '1', 'HTTP_PROXY': '', 'HTTPS_PROXY': '', 'http_proxy': '', 'https_proxy': ''}, 8788)
    V = {'ALLOWED_ORIGINS': PO, 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret-0123456789abcdef', 'EKO_ACCOUNT_VERIFY_URL': f'https://{BH}/v1/me', 'EKO_ALLOWED_EMAILS': f'{ADM},{MEM}', 'SIGNAL_APPROVED_HOSTS': 'feeds.example'}
    up('worker', ['node', 'tests/signals-worker.mjs'], {'PORT': '9955', 'CTRL': '9956', 'OUT_LOG': OUTLOG, 'VARS': json.dumps(V), 'OUT_MAP': json.dumps({'api.github.com': 9944, BH: 9966, PH: 8788, 'feeds.example': 9977})}, 9956)
    up('edge', ['node', 'tests/local-edge.mjs'], {'PORT': '8443', 'EDGE_MAP': json.dumps({PH: 8788, RH: 9966, BH: 9966, CH: 9955}), 'EDGE_KEY': T + '/k.pem', 'EDGE_CERT': T + '/c.pem'}, 8443)
    with sync_playwright() as p:
        br = p.chromium.launch(env={k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}, args=['--no-proxy-server', '--host-resolver-rules=' + ','.join(f'MAP {x}:443 127.0.0.1:8443' for x in (PH, RH, BH, CH)) + ',MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']); errs = []
        def ctx(w=1200): c = br.new_context(locale='zh-TW', viewport={'width': w, 'height': 900}, ignore_https_errors=True); g = c.new_page(); g.on('pageerror', lambda e: errs.append(str(e))); return c, g
        ALL = [('GET', '', None), ('POST', '/keywords', {'term': 'CBAM', 'category': 'regulation'}), ('POST', '/keywords/KW-00000000', {'enabled': False}), ('POST', '/sources', {'name': 'x', 'type': 'rss', 'url': PO + '/signal-test/feed-a.xml'}), ('POST', '/sources/SRC-00000000', {'enabled': False}), ('POST', '/collect', {}), ('POST', '/articles', {'url': 'https://a.b/c', 'title': 't', 'date': '2027-01-01', 'summary': 's', 'reason': 'r'}), ('POST', '/items/SG-0000000000000000/review', {'status': 'included'}), ('GET', '/runs/RUN-20270101000000-0000', None), ('GET', '/unknown', None)]
        print('【一】權限'); cx, pg = ctx(); pg.goto(PO + '/signals-admin'); pg.wait_for_selector('text=請先登入'); check('沒有登入直接開專頁：只看到登入提示', pg.query_selector('#kw-form') is None); r = [pg.evaluate(CALL, [m, A + u, b, None])[0] for m, u, b in ALL]; check(f'沒有登入：{len(ALL)} 個管理 API 都是 401', r == [401] * len(ALL), r)
        login(pg, MEM); st, s = pg.evaluate(SES); check('一般會員登入 r5 成功', st == 200); r = [pg.evaluate(CALL, [m, A + u, b, s])[0] for m, u, b in ALL]; check('還沒設定管理員名單：沒有人能用（全部 403）', r == [403] * len(ALL), r)
        V2 = {'EKO_ADMIN_EMAILS': f'{ADM},{OUTS}'}; ctrl('/__env', json.dumps(V2).encode())
        r = [pg.evaluate(CALL, [m, A + u, b, s])[0] for m, u, b in ALL]; check(f'一般會員：{len(ALL)} 個管理 API（讀設定、改設定、抓取、指定文章、審閱）都是 403', r == [403] * len(ALL), r); pg.goto(PO + '/signals-admin'); pg.wait_for_selector('text=沒有管理員權限'); check('一般會員直接開專頁：顯示沒有權限，沒有任何設定內容', pg.query_selector('#kw-form') is None); pg.screenshot(path=SHOT + '/01_一般會員被拒絕.png')
        pg.goto(PO + '/check'); pg.wait_for_function("t=>document.getElementById('who').textContent.includes(t)", arg=MEM); pg.click('#b4'); pg.wait_for_function("()=>!/^(檢查中.*)?$/.test(document.getElementById('sum').textContent)"); t = pg.inner_text('#out'); check('驗收頁「管理 API 檢查」：一般會員 9 項都是 403，並顯示後端版本', pg.inner_text('#sum') == '全部通過' and t.count('通過：403') == 9 and os.environ.get('EXPECT_COMMIT', '') in t)
        check('被拒絕後沒有寫入任何資料，也沒有對外抓取', not os.path.exists(DATA + '/signals') and not feeds(0)); r = pg.evaluate(CALL, ['GET', '/api/me', None, s]); check('一般會員原本的 r5 功能不受影響', r[0] == 200); MS = s; cx.close()
        cx, pg = ctx(); login(pg, ADM); pg.goto(PO + '/check'); pg.wait_for_function("t=>document.getElementById('who').textContent.includes(t)", arg=ADM); pg.click('#b4'); pg.wait_for_function("()=>!/^(檢查中.*)?$/.test(document.getElementById('sum').textContent)"); check('同一個按鈕用管理員按：會顯示沒通過（證明檢查分得出權限），而且沒有寫入', pg.inner_text('#sum') == '有項目沒通過' and not os.path.exists(DATA + '/signals')); cx.close()
        print('【二】管理員：新增來源並抓取'); cx, pg = ctx(); login(pg, ADM); admin(pg); check('管理員能開啟專頁，設定一開始是空的（程式沒有內建來源）', '還沒有來源' in pg.inner_text('#src'))
        m = add_src(pg, '未核准', 'rss', 'https://evil.example/feed.xml', '不在核准網域'); check('未核准網域不能新增', '不在核准網域' in m); check('新增失敗時保留已填內容', pg.input_value('#src-form [name=url]') == 'https://evil.example/feed.xml')
        add_kw(pg, 'CBAM', 'regulation'); add_kw(pg, 'GRI', 'regulation'); add_src(pg, '測試來源 A', 'rss', PO + '/signal-test/feed-a.xml'); add_src(pg, '測試來源 B', 'api', PO + '/signal-test/feed-b.json')
        m, r1, n = collect(pg); check('抓取用的是管理員儲存的兩個來源', sorted(feeds(n)) == ['/signal-test/feed-a.xml', '/signal-test/feed-b.json'], feeds(n)); check('第一次：抓到 8 筆，只有 CBAM 那篇命中；GRI 沒有誤中 Agriculture', r1['summary']['fetched'] == 8 and {k: v for k, v in hits(r1).items() if v} == {'1': ['CBAM']}, m)
        t = pg.inner_text('#src'); check('來源顯示最近抓取時間、成功與筆數', '成功' in t and '抓到 6 筆，命中 1 筆，新增 1 筆' in t and '抓到 2 筆，命中 0 筆' in t); check('清單顯示命中的關鍵字、來源與待審閱', all(x in pg.inner_text('#box') for x in ('CBAM（標題）', '測試來源 A', '待審閱'))); pg.screenshot(path=SHOT + '/02_第一次收集.png', full_page=True)
        print('【三】修改關鍵字前後比較、重抓不重複'); k = [x for x in cfg()['keywords'] if x['term'] == 'GRI'][0]; li = f"#kw li[data-id={k['id']}]"; pg.click(li + ' >> text=修改'); pg.fill(li + ' [name=term]', '碳費'); pg.select_option(li + ' [name=category]', 'carbon'); pg.click(li + ' >> text=儲存'); msg(pg, '已修改關鍵字'); add_kw(pg, '訂閱制', 'business_model'); add_kw(pg, 'ESG', 'esg')
        m, r2, n = collect(pg); check('同一批文章：改關鍵字後命中變成 CBAM、碳費、訂閱制、ESG', {k: v for k, v in hits(r2).items() if v} == {'1': ['CBAM'], '2': ['碳費'], '3': ['訂閱制'], '6': ['ESG']}, json.dumps({'前': {k: v for k, v in hits(r1).items() if v}, '後': {k: v for k, v in hits(r2).items() if v}}, ensure_ascii=False)); check('兩次抓到的是同一批文章', [x['url'] for x in r1['results']] == [x['url'] for x in r2['results']])
        b = box(); check('兩個來源都有的文章只建一筆，來源記兩個', len(b['items']) == 4 and [len(x['sources']) for x in b['items'] if x['url'].split('id=')[1].startswith('2')] == [2])
        m, r3, n = collect(pg); check('關鍵字不變再抓一次：新增 0 筆，清單仍是 4 筆', r3['summary']['added'] == 0 and len(box()['items']) == 4, m)
        S = pg.evaluate(SES)[1]; 
        pg.evaluate("""async ([c,s])=>{const f=eval(c);return Promise.all([1,2,3].map(()=>f(['POST','/api/admin/signals/collect',{},s])))}""", [CALL, S]); b = box(); check('三個收集同時執行：沒有重複，三次都有紀錄', len(b['items']) == 4 and len({x['id'] for x in b['items']}) == 4 and len(b['runs']) == 6, len(b['runs']))
        kid = [x['id'] for x in cfg()['keywords'] if x['term'] == 'ESG'][0]; admin(pg); pg.click(f'#kw li[data-id={kid}] >> text=停用'); msg(pg, '已停用「ESG」'); m, r4, n = collect(pg); it = [x for x in box()['items'] if 'id=6' in x['url']][0]; check('停用關鍵字後：不再命中，原本那筆保留並留下先前命中依據', hits(r4)['6'] == [] and it['hits'] == [] and [[h['term'] for h in e['hits']] for e in it['evidence']] == [['ESG'], []] and '先前命中：ESG' in pg.inner_text('#box'))
        print('【四】停用來源'); sid = [x['id'] for x in cfg()['sources'] if x['type'] == 'rss'][0]; pg.click(f'#src li[data-id={sid}] >> text=停用'); msg(pg, '下次收集會跳過'); before = box()['sources'][sid]; m, r5, n = collect(pg)
        check('停用後再抓：對外連線紀錄裡沒有來源 A', feeds(n) == ['/signal-test/feed-b.json'], feeds(n)); check('執行紀錄寫明跳過的來源；來源 A 的最近抓取時間沒有變', [x['name'] for x in r5['skipped']] == ['測試來源 A'] and box()['sources'][sid] == before, m); r = pg.evaluate(CALL, ['POST', A + '/collect', {'source_id': sid}, S]); check('指定抓取已停用的來源也會被擋', r[0] == 409 and len(feeds(n)) == 1, r[1]['error'])
        pg.click('#run tbody tr:first-child button'); pg.wait_for_selector('text=跳過的來源：測試來源 A'); pg.screenshot(path=SHOT + '/03_停用來源後.png', full_page=True)
        print('【五】定時收集'); n = len(outs()); x = ctrl('/__scheduled').decode(); time.sleep(1); r = box()['runs'][0]; check('定時觸發走同一份設定：只抓啟用的來源 B', r['trigger'] == 'schedule' and feeds(n) == ['/signal-test/feed-b.json'] and r['config_rev'] == cfg()['rev'], x)
        pg.click(f'#src li[data-id={sid}] >> text=啟用'); msg(pg, '已啟用'); n = len(outs()); ctrl('/__scheduled'); time.sleep(1); check('重新啟用後，定時收集又會抓來源 A', sorted(feeds(n)) == ['/signal-test/feed-a.xml', '/signal-test/feed-b.json'])
        print('【六】失敗的來源'); admin(pg); [add_src(pg, n0, 'rss', 'https://feeds.example' + u) for n0, u in (('壞來源 500', '/500'), ('壞來源 HTML', '/html'), ('轉址到未核准', '/redir'), ('轉址到內部位址', '/redir-http'), ('過大', '/big'), ('惡意標題', '/xss'))]
        m, r6, n = collect(pg); E = {x['name']: x['error'] for x in r6['sources'] if not x['ok']}; check('失敗逐一列出原因，其他來源照常抓到', len(E) == 5 and r6['summary']['sources_ok'] == 3, json.dumps(E, ensure_ascii=False)); check('轉址到未核准網域或內部位址時沒有連線', not [x for x in outs()[n:] if x['h'] in ('evil.example', '169.254.169.254')]); check('畫面顯示失敗與原因', '失敗：來源回應 HTTP 500' in pg.inner_text('#src'))
        pg.wait_for_timeout(300); check('外部標題裡的 HTML 不會執行，javascript: 連結不收', pg.evaluate('window.__x') is None and not pg.query_selector('#box img') and not pg.query_selector('a[href^="javascript"]') and [x['invalid'] for x in r6['sources'] if x['name'] == '惡意標題'] == [1]); pg.screenshot(path=SHOT + '/04_失敗來源.png', full_page=True)
        print('【七】指定文章'); pg.fill('#art-form [name=url]', 'https://news.example.org/special?utm_source=mail'); pg.fill('#art-form [name=title]', '主要客戶的供應鏈政策聲明（虛構）'); pg.fill('#art-form [name=date]', '2026-12-28'); pg.fill('#art-form [name=summary]', '客戶預告兩年內調整採購條件。'); pg.fill('#art-form [name=reason]', '直接影響北辰的主要客戶，雖然沒有命中關鍵字仍要追蹤。'); n = len(outs()); pg.click('#art-form button'); msg(pg, '待審閱')
        x = [i for i in box()['items'] if i['origin'] == 'manual'][0]; check('沒有命中關鍵字也能加入，先是待審閱；系統沒有去抓原文', x['hits'] == [] and x['status'] == 'pending' and not [o for o in outs()[n:] if o['h'] == 'news.example.org']); li = f"#box li[data-id={x['id']}]"; pg.fill(li + ' input', '週會討論'); pg.click(li + ' button:has-text("納入分析")'); msg(pg, '已標記為「納入分析」')
        r = pg.evaluate(CALL, ['POST', A + '/articles', {'url': 'https://news.example.org/special', 'title': 't', 'date': '2027-01-01', 'summary': 's', 'reason': 'r'}, S]); check('同一篇再加一次：擋下，不會重複', r[0] == 409 and len([i for i in box()['items'] if i['origin'] == 'manual']) == 1, r[1]['error'])
        c1 = [i for i in box()['items'] if 'id=1&' in i['url']][0]; r = pg.evaluate(CALL, ['POST', A + '/articles', {'url': c1['url'], 'title': '改寫標題', 'date': '2027-01-01', 'summary': 's', 'reason': '指定'}, S]); check('指定的文章已經收集過：補資料，不另建一筆', r[0] == 200 and r[1]['merged'] and len([i for i in box()['items'] if i['canon'] == c1['canon']]) == 1); r = pg.evaluate(CALL, ['POST', A + '/articles', {'url': 'https://a.b/c', 'title': '', 'date': '2027-02-30', 'summary': '', 'reason': ''}, S]); check('缺欄位會說明', r[0] == 400, r[1]['error'])
        m, r7, n = collect(pg); y = [i for i in box()['items'] if i['id'] == x['id']][0]; check('之後再收集，不會改掉審閱狀態與理由', y['status'] == 'included' and y['manual'] == x['manual']); check('這一輪沒有寫入個案、沒有觸發其他流程', sorted(os.listdir(DATA)) == ['signals']); cx.close()
        print('【八】關頁後重新登入'); cx, pg = ctx(); pg.goto(PO + '/signals-admin'); pg.wait_for_selector('text=請先登入'); login(pg, ADM); admin(pg); t = pg.inner_text(li); check('讀回原文連結、納入理由、審閱狀態與備註', pg.get_attribute(li + ' h3 a', 'href') == 'https://news.example.org/special?utm_source=mail' and '直接影響北辰的主要客戶' in t and '納入分析' in t and pg.get_attribute(li, 'data-status') == 'included' and pg.input_value(li + ' input') == '週會討論'); pg.locator(li).screenshot(path=SHOT + '/05_指定文章重新登入.png'); S = pg.evaluate(SES)[1]
        ctrl('/__env', json.dumps({'EKO_ADMIN_EMAILS': OUTS}).encode()); r = pg.evaluate(CALL, ['GET', A, None, S]); check('從名單移除後，原本的登入立刻失去管理員權限', r[0] == 403); ctrl('/__env', json.dumps(V2).encode())
        cx.close(); cx, pg = ctx(); login(pg, OUTS); r = pg.evaluate(SES); check('在管理員名單、但不在 r5 測試名單：不能登入後端', r[0] == 403); cx.close()
        print('【九】版面'); cx, pg = ctx(390); login(pg, ADM); admin(pg); w = pg.evaluate('document.documentElement.scrollWidth'); check('手機寬度沒有左右捲動', w <= 390, w); pg.screenshot(path=SHOT + '/06_手機.png', full_page=True); cx.close(); check('頁面沒有錯誤', not errs, '；'.join(errs[:3])); br.close()
finally:
    for q in procs:
        try: os.killpg(q.pid, 15)
        except ProcessLookupError: pass
print(f'\n{cnt[0]} 項，失敗 {cnt[1]}｜畫面：{SHOT}'); sys.exit(1 if cnt[1] else 0)
