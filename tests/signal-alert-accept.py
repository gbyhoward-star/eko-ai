#!/usr/bin/env python3
"""市場訊號 → 個案判斷 → 背景重評 → 站內警報：本機端到端驗收（TEST-ONLY，虛構資料；會員、引擎、GitHub 資料區為模擬，不是線上驗收）
真的執行的部分：Pages 發布包、Worker 部署包（workerd）、背景程序 case-worker.mjs、專頁、警報頁與試用頁（Chromium）。
用法：EKO_SITE=<發布包 site> WORKER_JS=<worker.js> WRANGLER=<wrangler 路徑> MINIFLARE_FROM=<含 miniflare 的套件內任一檔案> python3 tests/signal-alert-accept.py"""
import os, sys, json, time, socket, subprocess, tempfile, urllib.request, glob, re
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT); SITE = os.path.abspath(os.environ['EKO_SITE'])
T = tempfile.mkdtemp(prefix='eko-alert-'); DATA = T + '/data'; OUTLOG = T + '/out.jsonl'; CALLS = T + '/calls.jsonl'; SHOT = os.environ.get('EKO_SHOTS') or T + '/shots'; os.makedirs(DATA); os.makedirs(SHOT, exist_ok=True); open(OUTLOG, 'w').close()
PH, RH, BH, CH = 'eko-ai-test.pages.dev', 'eko-rules-test.maggie-28f.workers.dev', 'eko-billing-test.maggie-28f.workers.dev', 'eko-case-api.maggie-28f.workers.dev'; PO, API = 'https://' + PH, 'https://' + CH
ADM, MEM = 'admin-test@example.com', 'member-test@example.com'; A = '/api/admin/signals'; procs, cnt = [], [0, 0]
def up(name, cmd, env, port):
    try: socket.create_connection(('127.0.0.1', port), 0.2).close(); sys.exit(f'連接埠 {port} 已被占用')
    except OSError: pass
    procs.append(subprocess.Popen(cmd, env=dict(os.environ, **env), cwd=ROOT, stdout=open(f'{T}/{name}.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True))
    for _ in range(450):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.2)
    sys.exit(f'{name} 沒有啟動：' + open(f'{T}/{name}.log').read()[-800:])
def check(t, c, x=''): cnt[0] += 1; cnt[1] += 0 if c else 1; print(('  通過 ' if c else '  失敗 ') + t + (f'：{x}' if x != '' else ''), flush=True)
def http(u): return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(u, timeout=60).read()
def worker():
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True); print('  背景程序：' + (o.stdout.strip() or o.stderr[-400:]).replace('\n', '｜'), flush=True); assert o.returncode == 0, o.stderr
calls = lambda: len(open(CALLS).read().splitlines()) if os.path.exists(CALLS) else 0
st = lambda c: json.load(open(f'{DATA}/cases/{c}/state.json')); box = lambda: json.load(open(DATA + '/signals/inbox.json')); reqs = lambda c: sorted(os.path.basename(f) for f in glob.glob(f'{DATA}/cases/{c}/requests/*'))
CALL = """async ([m,p,b,tok])=>{const h={'Content-Type':'application/json'};if(tok)h.Authorization='Bearer '+tok;const r=await fetch('%s'+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined});let j=null;try{j=await r.json()}catch(_){}return [r.status,j]}""" % API
SES = """async ()=>{const a=JSON.parse(sessionStorage.getItem('eko_acct'));const r=await fetch('%s/auth/eko',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:a.token})});const j=await r.json();return j.session}""" % API
def login(pg, e): pg.goto(PO + '/?lang=zh'); pg.wait_for_selector('#contact-email', timeout=30000); pg.fill('#contact-email', e); pg.fill('#acct-pw', 'pw-12345678'); pg.check('#consent-start'); pg.click('#start'); pg.wait_for_function("() => !!sessionStorage.getItem('eko_acct')", timeout=15000); pg.wait_for_timeout(600)
def msg(pg, has): pg.wait_for_function("t=>{const m=document.getElementById('msg');return m&&m.textContent.includes(t)}", arg=has, timeout=30000); return pg.inner_text('#msg')
def admin(pg): pg.goto(PO + '/signals-admin'); pg.wait_for_selector('#kw-form', timeout=20000)
def fill(pg, sid, targets, ev='verified_document', reason='2028 年的要求會影響電子組裝業的供貨資格'):
    pg.click(f'[data-submit={sid}]'); pg.wait_for_selector('#sub-form'); [pg.check(f'#sub-form [name=targets][value={t}]') for t in targets]; pg.fill('#sub-form [name=reason]', reason)
    pg.select_option('#sub-form [name=event_type]', 'policy'); pg.select_option('#sub-form [name=evidence_status]', ev); pg.fill('#sub-form [name=effective_at]', '2028-01-01'); pg.check('#sub-form [name=industries][value=subassembly]'); pg.check('#sub-form [name=regions][value=TW]')
    pg.select_option('#sub-form [name=related]', 'yes'); pg.select_option('#sub-form [name=challenge]', 'SC2'); pg.select_option('#sub-form [name=hard]', 'yes'); pg.check('#sub-form [name=reqs][value=data]'); pg.check('#sub-form [name=reqs][value=renewable]')
try:
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=eko-local', '-keyout', T + '/k.pem', '-out', T + '/c.pem'], check=True, capture_output=True)
    up('engine', ['node', 'tests/mock-engine.mjs'], {'PORT': '9933', 'MOCK_LOG': CALLS}, 9933); up('github', ['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token', 'MOCK_GH_LOG': T + '/gh.jsonl'}, 9944); up('account', ['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966', 'FREE_EMAILS': MEM}, 9966)
    up('pages', os.environ.get('WRANGLER', 'npx -y wrangler@4').split() + ['pages', 'dev', SITE, '--port', '8788', '--ip', '127.0.0.1', '--inspector-port', '9232'], {'WRANGLER_SEND_METRICS': 'false', 'CI': '1', 'HTTP_PROXY': '', 'HTTPS_PROXY': '', 'http_proxy': '', 'https_proxy': ''}, 8788)
    V = {'ALLOWED_ORIGINS': PO, 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret-0123456789abcdef', 'EKO_ACCOUNT_VERIFY_URL': f'https://{BH}/v1/me', 'EKO_ALLOWED_EMAILS': f'{ADM},{MEM}', 'EKO_ADMIN_EMAILS': ADM}
    up('worker', ['node', 'tests/signals-worker.mjs'], {'PORT': '9955', 'CTRL': '9956', 'OUT_LOG': OUTLOG, 'VARS': json.dumps(V), 'OUT_MAP': json.dumps({'api.github.com': 9944, BH: 9966, PH: 8788})}, 9956)
    up('edge', ['node', 'tests/local-edge.mjs'], {'PORT': '8443', 'EDGE_MAP': json.dumps({PH: 8788, RH: 9966, BH: 9966, CH: 9955}), 'EDGE_KEY': T + '/k.pem', 'EDGE_CERT': T + '/c.pem'}, 8443)
    # 既有紀錄的替身：確認整輪流程不會改到它
    OLD = 'EKO-C-20270101-0303-99DB'; os.makedirs(f'{DATA}/cases/{OLD}/answers'); json.dump({'case_id': OLD, 'owner': 'eko:' + ADM, 'created_at': '2027-01-01', 'name': '北辰電子（虛構範例）'}, open(f'{DATA}/cases/{OLD}/owner.json', 'w')); open(f'{DATA}/cases/{OLD}/state.json', 'w').write(json.dumps({'case_id': OLD, 'baselines': {}, 'requests': {}, 'processed': {}, 'reevals': [], 'notices': [], 'control': {}, 'pending': {}, 'followups': [], 'logs': []})); old0 = {f: open(f).read() for f in glob.glob(f'{DATA}/cases/{OLD}/*.json')}
    with sync_playwright() as p:
        br = p.chromium.launch(env={k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}, args=['--no-proxy-server', '--host-resolver-rules=' + ','.join(f'MAP {x}:443 127.0.0.1:8443' for x in (PH, RH, BH, CH)) + ',MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']); errs = []
        def ctx(w=1100): c = br.new_context(locale='zh-TW', viewport={'width': w, 'height': 900}, ignore_https_errors=True); g = c.new_page(); g.on('pageerror', lambda e: errs.append(str(e))); return c, g
        print('【一】收集、審閱與目標個案'); cx, pg = ctx(); login(pg, ADM); S = pg.evaluate(SES); admin(pg)
        pg.fill('#kw-form [name=term]', '產品碳足跡'); pg.select_option('#kw-form [name=category]', 'carbon'); pg.click('#kw-form button'); msg(pg, '已新增關鍵字'); pg.fill('#src-form [name=name]', 'EKO 測試來源 C（虛構）'); pg.fill('#src-form [name=url]', PO + '/signal-test/feed-alert.xml'); pg.click('#src-form button[type=submit]'); msg(pg, '已新增來源'); pg.click('#collect'); msg(pg, '新增 2 筆')
        X1, X2 = [next(i['id'] for i in box()['items'] if f'id={n}' in i['url']) for n in (21, 22)]; check('兩則虛構公告進審閱清單；待審閱時沒有送交按鈕', pg.query_selector(f'[data-submit={X1}]') is None)
        r = pg.evaluate(CALL, ['POST', f'{A}/items/{X1}/submit', {'confirm': True, 'reason': 'x', 'targets': ['EKO-C-AAAAAA']}, S]); check('還沒標記「納入分析」不能送交', r[0] == 409, r[1]['error'])
        for x in (X1, X2): pg.click(f'li[data-id={x}] button:has-text("納入分析")'); msg(pg, '已標記為「納入分析」'); pg.wait_for_selector(f'[data-submit={x}]')
        r = pg.evaluate(CALL, ['POST', f'{A}/items/{X1}/submit', {'confirm': True, 'reason': 'x', 'targets': ['EKO-C-AAAAAA']}, S]); check('背景程序還是舊版時擋下送交，不會被當成無效事件', r[0] == 409 and 'EKO_CODE_REF' in r[1]['error'], r[1]['error'])
        r = pg.evaluate(CALL, ['POST', A + '/targets', {'case_id': OLD}, S]); check('北辰既有個案在保護名單，不能登記', r[0] == 409, r[1]['error'])
        pg.click('#mk'); msg(pg, '已建立兩個虛構驗收個案'); cfg = json.load(open(DATA + '/signals/config.json')); BC, KC = [t['case_id'] for t in cfg['targets']]; worker(); n0 = calls(); check('兩個個案的基準由背景程序產生', st(BC)['baselines']['1']['status'] == 'ok' and st(KC)['baselines']['1']['status'] == 'ok', f'北辰 {BC}、康和 {KC}')
        pg.click('#rl'); msg(pg, '已更新判斷結果'); pg.wait_for_function("()=>(document.getElementById('tgt').textContent.match(/基準：已完成/g)||[]).length===2")
        print('【二】送交前確認'); fill(pg, X1, [BC, KC]); t = pg.inner_text('#sub-form'); pg.screenshot(path=SHOT + '/01_送交確認.png'); check('確認視窗列出來源、發布日期、摘要、審閱者與目標個案', all(k in t for k in ('EKO 測試來源 C', '2027-01-01', '電子組裝業者自 2028', ADM, BC, KC)) and pg.input_value('#sub-form [name=reason]') != '')
        pg.click('#sub-form button[type=submit]'); pg.wait_for_timeout(300); check('沒勾確認不會送出', reqs(BC) == [] and pg.query_selector('#sub-form') is not None); pg.check('#sub-form [name=confirm]'); pg.click('#sub-form button[type=submit]'); m = msg(pg, '已送交 2 個個案'); K = X1 + '_v1'; cx.close()
        EV = json.load(open(f'{DATA}/signals/events/{X1}-v1.json')); check('事件快照保存網址、當時摘要、審閱紀錄、命中與分類', EV['source']['url'].endswith('utm_source=rss') or 'id=21' in EV['source']['url'] and '電子組裝業' in EV['summary'] and EV['review']['by'] == ADM and EV['hits'] and EV['reason']); rq = open(f'{DATA}/cases/{BC}/requests/{reqs(BC)[0]}').read(); check('放進個案的請求不含管理員 Email', ADM not in rq and '市場訊號管理員' in rq)
        print('【三】關頁後背景處理（第一次引擎暫時失敗，再重試）'); http('http://127.0.0.1:9933/__fail?n=1'); worker(); check('引擎暫時失敗：保留待重評，沒有警報', st(BC)['notices'] == [] and list(st(BC)['requests'].values())[0]['status'] == 'retry'); worker(); s1, k1 = st(BC), st(KC)
        check('適用案例：一筆重評、一則警報', len(s1['reevals']) == 1 and len(s1['notices']) == 1 and s1['signals'][0]['verdict'] == 'APPLICABLE', s1['signals'][0]['why']); check('對照案例：不適用，保留判斷紀錄，沒有重評也沒有警報', k1['reevals'] == [] and k1['notices'] == [] and k1['signals'][0]['verdict'] == 'NOT_APPLICABLE', k1['signals'][0]['why'])
        a = s1['reevals'][0]['signal_alert']; check('重評回答三件事：元素與指標、策略與下一步、碳資產條件', a['q1']['elements'] and a['q1']['metric'] and a['q2']['strategy'] and a['q2']['next']['what'] and len([c for c in a['q3']['conditions'] if not c['known']]) > 0)
        n1 = calls(); worker(); check('再跑一次背景程序：沒有新的引擎呼叫，資料不變', calls() == n1 and st(BC) == s1)
        print('【四】重新登入讀回'); cx, pg = ctx(); pg.goto(PO + '/alerts'); pg.wait_for_selector('text=請先登入'); login(pg, ADM); pg.goto(f'{PO}/alerts?case={BC}'); pg.wait_for_selector('[data-alert]'); t = pg.inner_text('#app'); pg.screenshot(path=SHOT + '/02_警報.png', full_page=True)
        check('警報有：發生什麼事、為何有關、先做的一件事、來源、判斷限制', all(k in t for k in ('發生什麼事', '為什麼和你們有關', '現在先做這一件事', '來源', '判斷限制', '碳資產有沒有配置價值', '待確認'))); check('來源連結是原文網址', pg.get_attribute('[data-alert] a', 'href') == EV['source']['url']); open(SHOT + '/警報全文.txt', 'w').write(t)
        pg.select_option('#sel', KC); pg.wait_for_selector('[data-log]'); check('康和：目前沒有警報，只有收合的判斷紀錄', '目前沒有警報' in pg.inner_text('#body') and pg.query_selector('[data-alert]') is None and pg.get_attribute('[data-log] [data-key]', 'data-verdict') == 'NOT_APPLICABLE'); pg.click('[data-log] > summary'); pg.screenshot(path=SHOT + '/03_對照個案.png', full_page=True)
        it = json.load(open(f'{DATA}/cases/{BC}/answers/r1.json'))['intake']; it['eko_case'] = {'id': BC, 'revs': {}}   # 模擬會員的雲端進度指到這個個案，重新登入後由試用頁自己讀回
        pg.evaluate("async ([u,it])=>{const a=JSON.parse(sessionStorage.getItem('eko_acct'));await fetch(u+'/v1/account/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:a.token,data:{intake:it,view:null,done:true,lang:'zh'}})})}", ['https://' + BH, it]); cx.close(); cx, pg = ctx(); login(pg, ADM); pg.wait_for_timeout(1500)
        if not pg.query_selector('#eko-bell'): pg.screenshot(path=SHOT + '/x_試用頁.png'); [b.click() for b in pg.query_selector_all('button') if re.search('繼續|接續', b.inner_text() or '')][:1]
        pg.wait_for_function("()=>/警報（1）/.test((document.getElementById('eko-bell')||{}).textContent||'')", timeout=20000); ok = pg.inner_text('#eko-bell'); check('試用頁左下角顯示這個個案的警報數', '1' in ok, ok); pg.click('#eko-bell'); pg.wait_for_selector('#eko-ov [data-alert]', timeout=15000); check('試用頁的警報面板顯示同一則警報', s1['notices'][0]['id'] == pg.get_attribute('#eko-ov [data-alert]', 'data-alert')); pg.screenshot(path=SHOT + '/04_試用頁面板.png')
        print('【五】重送'); admin(pg); pg.wait_for_function("()=>document.getElementById('box').textContent.includes('已重評並發出警報')"); pg.screenshot(path=SHOT + '/05_專頁結果.png', full_page=True); pg.click(f'[data-submit={X1}]'); pg.wait_for_selector('#sub-form'); pg.check('#sub-form [name=confirm]'); pg.click('#sub-form button[type=submit]'); m = msg(pg, '沒有重複建立評估'); check('從專頁重送同一則（分類自動帶回）：沒有新增請求', len(reqs(BC)) == 1 and len(reqs(KC)) == 1, m)
        q = json.loads(rq); json.dump(q, open(f'{DATA}/cases/{BC}/requests/9999999999999-{X1}-v1.json', 'w')); q['event']['version'] = 2; json.dump(q, open(f'{DATA}/cases/{BC}/requests/9999999999999-{X1}-v2.json', 'w')); n1 = calls(); worker(); s2 = st(BC)
        check('直接把同一則再放進個案兩次（同版本、改版本）：都標為重送，仍是一筆重評、一則警報', len(s2['reevals']) == 1 and len(s2['notices']) == 1 and [r['status'] for r in s2['requests'].values()].count('duplicate') == 2 and calls() == n1)
        print('【六】證據不足'); admin(pg); fill(pg, X2, [BC], 'single_or_rumor', '想確認是否提前實施'); pg.check('#sub-form [name=confirm]'); pg.click('#sub-form button[type=submit]'); msg(pg, '已送交 1 個個案'); worker(); s3 = st(BC); j = s3['signals'][-1]; check('北辰：證據不足，寫明缺什麼，沒有重評也沒有警報', j['verdict'] == 'INSUFFICIENT' and j['missing'] and len(s3['notices']) == 1 and len(s3['reevals']) == 1, j['why'] + '｜缺少：' + '、'.join(j['missing']))
        fill(pg, X2, [BC], 'multiple_secondary', '已找到第二個獨立來源'); pg.check('#sub-form [name=confirm]'); pg.click('#sub-form button[type=submit]'); msg(pg, '已送交 1 個個案（' + X2 + '_v2'); worker(); s4 = st(BC); check('補上證據後以新版本重送：這時才重評並發一則警報', len(s4['notices']) == 2 and len(s4['reevals']) == 2 and s4['signals'][-1]['version'] == 2)
        cx.close()
        print('【七】權限'); cx, pg = ctx(); r0 = [pg.goto(PO + '/alerts')]; r = [pg.evaluate(CALL, [m, u, {} if m == 'POST' else None, None])[0] for m, u in (('GET', f'/api/cases/{BC}'), ('POST', f'{A}/items/{X1}/submit'))]; check('沒有登入：讀警報與送交都是 401', r == [401, 401], r); login(pg, MEM); MS = pg.evaluate(SES); n2 = {c: reqs(c) for c in (BC, KC)}
        L = [('POST', f'{A}/items/{X1}/submit', {'confirm': True, 'targets': [BC], 'reason': 'x'}), ('POST', A + '/targets', {'case_id': BC}), ('POST', f'{A}/targets/{BC}', {'enabled': False}), ('POST', A + '/test-cases', {}), ('GET', A + '/outcomes', None)]; r = [pg.evaluate(CALL, [m, u, b, MS])[0] for m, u, b in L]; check('一般會員：送交、登記目標、建立個案、看判斷結果都是 403', r == [403] * 5, r)
        r = [pg.evaluate(CALL, ['GET', u, None, MS])[0] for u in (f'/api/cases/{BC}', f'/api/cases/{KC}', f'/api/cases/{BC}/reeval/{K}', f'/api/cases/{BC}/baseline/1')]; check('一般會員讀其他企業的警報、重評與基準都是 403', r == [403] * 4, r); pg.goto(f'{PO}/alerts?case={BC}'); pg.wait_for_selector('text=你沒有這個個案的權限'); check('一般會員直接開警報網址：顯示沒有權限，沒有內容', pg.query_selector('[data-alert]') is None); check('被拒絕後沒有新的請求', n2 == {c: reqs(c) for c in (BC, KC)}); cx.close()
        print('【八】版面與既有紀錄'); cx, pg = ctx(390); login(pg, ADM); pg.goto(f'{PO}/alerts?case={BC}'); pg.wait_for_selector('[data-alert]'); w = pg.evaluate('document.documentElement.scrollWidth'); pg.screenshot(path=SHOT + '/06_手機警報.png', full_page=True); admin(pg); pg.wait_for_selector(f'[data-submit={X1}]'); w2 = pg.evaluate('document.documentElement.scrollWidth'); pg.click(f'[data-submit={X1}]'); pg.wait_for_selector('#sub-form'); w3 = pg.evaluate("document.querySelector('dialog').scrollWidth-document.querySelector('dialog').clientWidth"); pg.screenshot(path=SHOT + '/07_手機送交.png'); check('手機寬度沒有左右捲動', w <= 390 and w2 <= 390 and w3 <= 0, [w, w2, w3]); cx.close()
        check('北辰既有個案的檔案完全沒變', old0 == {f: open(f).read() for f in glob.glob(f'{DATA}/cases/{OLD}/*.json')}); check('頁面沒有程式錯誤', not errs, errs[:2] if errs else ''); br.close()
finally:
    for q in procs:
        try: os.killpg(q.pid, 15)
        except ProcessLookupError: pass
print(f'\n{cnt[0]} 項，失敗 {cnt[1]}｜畫面：{SHOT}'); sys.exit(1 if cnt[1] else 0)
