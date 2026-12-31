#!/usr/bin/env python3
"""驗收：沿用現行 EKO 會員登入的個案後端（/auth/eko）＋現行頁面的引擎輸入（intake 模式）＋背景程序。
模擬：EKO 會員與金流服務（tests/mock-eko-account.mjs；身分確認用現有的 /v1/me）、私有資料 repo（mock-github）、引擎（mock-engine）。"""
import os, sys, subprocess, time, socket, json, urllib.request, urllib.error, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
DATA = '/tmp/eko-acct-test'; shutil.rmtree(DATA, ignore_errors=True); os.makedirs(DATA)
procs = []
def up(cmd, env, port):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動')
for n in ['dev-server.mjs', 'mock-github.mjs', 'mock-engine.mjs', 'mock-eko-account.mjs']: subprocess.run(['pkill', '-f', n])
time.sleep(0.3)
up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933'}, 9933)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
up(['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966'}, 9966)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8765', 'ALLOWED_LOGINS': 'gbyhoward-star', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token',
    'SESSION_SECRET': 'local-test-secret', 'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944',
    'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com,second-test@example.com'}, 9955)
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def call(url, body=None, auth=None, method=None):
    h = {'Content-Type': 'application/json'}
    if auth: h['Authorization'] = 'Bearer ' + auth
    rq = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method or ('POST' if body is not None else 'GET'))
    try: r = OP.open(rq); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True); print('== 背景程序（' + tag + '）：' + o.stdout.strip().replace('\n', '｜'))
A = 'http://127.0.0.1:9955'
try:
    fx = json.load(open('data/test-firms.json'))['firms'][0]['engine_request']; intake = json.loads(json.dumps(fx['intake'])); intake['answers']['Q1'] = 4; intake['profile']['name'] = '北辰電子（虛構，整合驗收）'
    _, e1 = call('http://127.0.0.1:9966/v1/account/enter', {'email': 'howard-test@example.com', 'password': 'pw-12345678'})
    _, e2 = call('http://127.0.0.1:9966/v1/account/enter', {'email': 'second-test@example.com', 'password': 'pw-12345678'})
    _, e3 = call('http://127.0.0.1:9966/v1/account/enter', {'email': 'stranger@example.com', 'password': 'pw-12345678'})
    s, j = call(A + '/auth/eko', {'token': e1['token']}); check('現行 EKO 會員 token → 後端確認身分 → 短期工作階段', s == 200 and j.get('login') == 'howard-test@example.com'); S1 = j['session']
    s, j = call(A + '/auth/eko', {'token': 'eko-forged'}); check('無效的 EKO 會員 token → 401', s == 401)
    s, j = call(A + '/auth/eko', {'token': e3['token']}); check('不在測試名單的 EKO 帳號 → 403', s == 403)
    s, j = call(A + '/api/cases', {'intake': intake}); check('未登入不能建立個案 → 401', s == 401)
    s, j = call(A + '/api/templates', auth=S1); check('受控事件範本由後端提供', s == 200 and len(j['templates']) == 3)
    s, j = call(A + '/api/cases', {'intake': intake, 'page': {'at': '2026-12-29T04:00:00Z', 'inputs_hash': 'page-hash-demo', 'direction': '頁面報告的方向'}}, auth=S1)
    check('以現行頁面的引擎輸入建立個案（第 1 版）', s == 201 and j['rev'] == 1, j); cid = j['id']
    s, j2 = call(A + '/api/cases', {'intake': intake, 'page': {'at': 'x'}, 'idem': 'v-2026-12-29T04:00:00Z'}, auth=S1); cidI = j2['id']
    s, j3 = call(A + '/api/cases', {'intake': intake, 'page': {'at': 'x'}, 'idem': 'v-2026-12-29T04:00:00Z'}, auth=S1); check('同一版重試（同一個 idem）只建立一個個案', j3['id'] == cidI and j3.get('existing'))
    s, j4 = call(A + '/api/cases/' + cidI + '/answers', {'intake': intake, 'idem': 'v2'}, auth=S1); s, j5 = call(A + '/api/cases/' + cidI + '/answers', {'intake': intake, 'idem': 'v2'}, auth=S1)
    check('同一版答案重送只建立一份（第 2 版）', j4['rev'] == 2 and j5['rev'] == 2 and j5.get('existing'))
    a1 = json.load(open(f'{DATA}/cases/{cid}/answers/r1.json')); check('答案版本原樣保存頁面送出的引擎輸入（Q1=4）與頁面報告摘要', a1['source'] == 'eko-page' and a1['intake']['answers']['Q1'] == 4 and a1['page']['inputs_hash'] == 'page-hash-demo')
    worker('基準'); s, j = call(A + '/api/cases/' + cid, auth=S1); B = j['state']['baselines']['1']; check('背景程序以這版答案產生基準', B['status'] == 'ok' and B['page']['inputs_hash'] == 'page-hash-demo')
    s, j = call(A + '/api/cases/' + cid + '/events', {'event_id': 'EVT-CASE-SUB', 'version': 1, 'answers_rev': 1}, auth=S1); check('送入受控事件（指定第 1 版答案）', s == 201 and j['answers_rev'] == 1)
    s, j = call(A + '/api/cases/' + cid + '/events', {'event_id': 'EVT-CASE-SUB', 'version': 1, 'answers_rev': 7}, auth=S1); check('指定不存在的答案版本 → 409 要求重新整理', s == 409 and '重新整理' in j['error'])
    # 兩版答案：從舊畫面（第 1 版）送事件 → 依第 1 版；最新版是第 2 版
    s, jx = call(A + '/api/cases/' + cidI + '/events', {'event_id': 'EVT-CASE-SUB-B', 'version': 1, 'answers_rev': 1}, auth=S1); check('兩版答案時從舊畫面送事件：記錄第 1 版、標示不是最新版', s == 201 and jx['answers_rev'] == 1 and jx['latest'] == 2 and jx['stale'])
    worker('事件（頁面已關閉）')
    sI = json.load(open(f'{DATA}/cases/{cidI}/state.json')); rI = [r for r in sI['reevals'] if r['event']['key'] == 'EVT-CASE-SUB-B_v1']
    check('後端依畫面選定的第 1 版答案與基準判斷（不是最新的第 2 版）', rI and rI[0]['baseline_ref']['rev'] == 1, rI and rI[0]['baseline_ref']['rev'])
    s, e1b = call('http://127.0.0.1:9966/v1/account/enter', {'email': 'howard-test@example.com', 'password': 'pw-12345678'})
    s, j = call(A + '/auth/eko', {'token': e1b['token']}); S1b = j['session']; check('重新登入（新的 EKO 會員 token）仍是同一位擁有者', s == 200 and e1b['token'] != e1['token'])
    s, j = call(A + '/api/cases/' + cid, auth=S1b); st = j['state']; rv = [r for r in st['reevals'] if r['event']['key'] == 'EVT-CASE-SUB_v1'][0]
    check('重新登入後回到同一個案：警報引用第 1 版答案與基準', s == 200 and rv['baseline_ref']['rev'] == 1 and rv['baseline_ref']['response_sha256'] == B['engine']['response_sha256'] and len(st['notices']) == 1)
    check('康和對照：不適用並留下理由', st['control']['EVT-CASE-SUB_v1']['applicability'] == 'NOT_APPLICABLE', st['control']['EVT-CASE-SUB_v1']['reason'])
    s, j = call(A + '/api/cases/' + cid + '/reeval/EVT-CASE-SUB_v1', auth=S1b); check('可取回重評後的完整引擎回應（供頁面顯示重評後報告）', s == 200 and j['baseline_rev'] == 1 and 'response' in j)
    call(A + '/api/cases/' + cid + '/events', {'event_id': 'EVT-CASE-SUB', 'version': 1}, auth=S1b); worker('重送同版本')
    s, j = call(A + '/api/cases/' + cid, auth=S1b); check('重送同版本：通知數不變', len(j['state']['notices']) == 1 and any(r['status'] == 'duplicate' for r in j['state']['requests'].values()))
    s, j = call(A + '/auth/eko', {'token': e2['token']}); S2 = j['session']
    s, j = call(A + '/api/cases/' + cid, auth=S2); check('第二個測試帳號（非擁有者）讀不到個案 → 403', s == 403)
    s, j = call(A + '/api/cases/' + cid + '/reeval/EVT-CASE-SUB_v1', auth=S2); check('非擁有者也取不到重評結果 → 403', s == 403)
    s, j = call(A + '/api/cases', auth=S2); check('非擁有者的個案清單不含這個個案', s == 200 and all(c['id'] != cid for c in j['cases']))
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    for p in procs: p.terminate()
