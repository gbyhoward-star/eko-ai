#!/usr/bin/env python3
"""驗收：個案回饋（Draft PR #5，TEST-ONLY，虛構北辰個案）
EKO 會員登入 → 建立個案（北辰答案）→ 背景基準 → 受控事件 EVT-CASE-SUB v1 → 事件重評
→ 回饋追加到同一個案（目標、行動、資金限制、判準證據、成果）→ 重送不重複 → 回饋重評（只送已確認可用的欄位）
→ 重新登入第二次回訪：原建議、企業做過的事、實際成果、下一個決定；第二個帳號讀不到。
ENGINE=mock（預設）用模擬引擎；ENGINE=real 用 EKO 測試引擎（背景程序直接呼叫，只印驗收摘要）。"""
import os, sys, subprocess, time, socket, json, urllib.request, urllib.error, shutil, glob
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
REAL = os.environ.get('ENGINE') == 'real'
API_ENGINE = os.environ.get('EKO_API', 'https://eko-rules-test.maggie-28f.workers.dev') if REAL else 'http://127.0.0.1:9933'
DATA = '/tmp/eko-fb-test'; shutil.rmtree(DATA, ignore_errors=True); os.makedirs(DATA)
LOG = '/tmp/eko-fb-mock-calls.jsonl'
if os.path.exists(LOG): os.remove(LOG)
procs = []
def up(cmd, env, port):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(60):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動：' + ' '.join(cmd))
for n in ['dev-server.mjs', 'mock-github.mjs', 'mock-engine.mjs', 'mock-eko-account.mjs']: subprocess.run(['pkill', '-f', n])
time.sleep(0.3)
if not REAL: up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933', 'MOCK_LOG': LOG}, 9933)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
up(['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966'}, 9966)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8765', 'ALLOWED_LOGINS': 'x', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token',
    'SESSION_SECRET': 'local-test-secret', 'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944',
    'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com,second-test@example.com'}, 9955)
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def call(url, body=None, auth=None):
    h = {'Content-Type': 'application/json'}
    if auth: h['Authorization'] = 'Bearer ' + auth
    rq = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=h, method='POST' if body is not None else 'GET')
    try: r = OP.open(rq); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API=API_ENGINE), capture_output=True, text=True)
    print('== 背景程序（' + tag + '）：' + (o.stdout.strip() or o.stderr.strip()[-300:]).replace('\n', '｜'))
def calls(): return [json.loads(l) for l in open(LOG)] if os.path.exists(LOG) else []
A = 'http://127.0.0.1:9955'; EV = 'EVT-CASE-SUB_v1'; SRC = '企業回填（虛構）'
def login(email):
    _, e = call('http://127.0.0.1:9966/v1/account/enter', {'email': email, 'password': 'pw-12345678'}); s, j = call(A + '/auth/eko', {'token': e['token']}); return j.get('session')
try:
    print('引擎：' + ('EKO 測試引擎 ' + API_ENGINE if REAL else '模擬引擎（不是 EKO 規則）'))
    fx = json.load(open('data/test-firms.json'))['firms'][0]['engine_request']; intake = json.loads(json.dumps(fx['intake']))
    intake['answers']['Q1'] = 4; intake['profile']['name'] = '北辰電子（虛構，回饋驗收）'; intake['signals'] = {}; intake['goals']['lastRound'] = ''; intake['goals']['target'] = ''
    S1 = login('howard-test@example.com'); S2 = login('second-test@example.com')
    s, j = call(A + '/api/cases', {'intake': intake, 'idem': 'fb-test-1'}, S1); CID = j.get('id'); check('建立個案（北辰答案）', s == 201, CID)
    worker('基準')
    s, j = call(A + '/api/cases/' + CID + '/feedback', {'id': 'FB-BC-0', 'kind': 'action', 'event_key': EV, 'source': SRC, 'period': {'from': '2027-01-01', 'to': '2027-01-31'}, 'action': 'x'}, S1)
    check('事件還沒重評前送回饋 → 409（無法綁定建議版本）', s == 409, j.get('error'))
    s, j = call(A + '/api/cases/' + CID + '/events', {'event_id': 'EVT-CASE-SUB', 'version': 1, 'answers_rev': 1}, S1); check('送入受控事件 EVT-CASE-SUB v1', s == 201)
    worker('事件重評')
    s, c0 = call(A + '/api/cases/' + CID, auth=S1); rv0 = (c0['state'].get('reevals') or [{}])[0]
    check('事件重評完成，有原建議可綁定', (c0['state'].get('processed') or {}).get(EV) is not None, (rv0.get('after_detail') or {}).get('direction'))
    N = lambda c, p=None: {'customer': c, 'change': 'subscription_procurement', 'form': '書面', 'grade': 'A', 'applies': True, 'period': p}
    TG = {'id': 'TG-BC-1', 'kind': 'target', 'event_key': EV, 'source': '企業設定（虛構，2027-02-15）', 'metric_id': 'trial_conversion', 'metric': '訂閱試辦轉換率', 'unit': '%', 'basis': '報價品項中改簽月費的品項比例（CRM 簽約紀錄）', 'baseline': 0, 'target': 30, 'better': 'higher', 'due': '2028-01-15', 'set_at': '2027-02-15', 'text': '兩年內新產品營收占比達到 20%；訂閱試辦轉換率 30%'}
    FBS = [TG,
      {'id': 'FB-BC-1', 'kind': 'action', 'event_key': EV, 'source': SRC, 'period': {'from': '2027-01-01', 'to': '2027-02-15'}, 'action': '業務取得第一家客戶書面通知（2027-07 起、三個品項、月費制）；財務完成 12 個月試算'},
      {'id': 'CS-BC-1', 'kind': 'constraint', 'event_key': EV, 'source': '財務試算（虛構）', 'period': {'from': '2027-01-01', 'to': '2027-02-15'}, 'category': 'funding', 'metric': '改訂閱後 12 個月營運資金需求', 'value': '增加約 800 萬元', 'amount': 8000000},
      {'id': 'EV-BC-1', 'kind': 'evidence', 'event_key': EV, 'source': '客戶書面通知（虛構）', 'period': {'from': '2027-01-01', 'to': '2027-03-01'}, 'criteria_code': 'multi', 'notices': [N('CUST-A'), N('CUST-B')]},
      {'id': 'EV-BC-2', 'kind': 'evidence', 'event_key': EV, 'source': 'CRM（虛構）', 'period': {'from': '2027-07-01', 'to': '2027-09-30'}, 'criteria_code': 'persist', 'notices': [N('CUST-A', '2027Q3')]},
      {'id': 'FB-BC-2', 'kind': 'action', 'event_key': EV, 'source': SRC, 'period': {'from': '2027-07-01', 'to': '2027-12-31'}, 'action': '對兩家客戶 20 個品項提出月費報價並追蹤簽約'},
      {'id': 'OC-BC-0', 'kind': 'outcome', 'event_key': EV, 'source': 'CRM（虛構，期中）', 'period': {'from': '2027-07-01', 'to': '2027-09-30'}, 'target_id': 'TG-BC-1', 'metric_id': 'trial_conversion', 'basis': TG['basis'], 'actual': 10, 'status': 'ongoing', 'data_complete': True},
      {'id': 'OC-BC-1', 'kind': 'outcome', 'event_key': EV, 'source': 'CRM 簽約紀錄（虛構，2028-01-10）', 'period': {'from': '2027-07-01', 'to': '2027-12-31'}, 'target_id': 'TG-BC-1', 'metric_id': 'trial_conversion', 'basis': TG['basis'], 'actual': 18, 'status': 'complete', 'data_complete': True}]
    R = {}
    for f in FBS: s, j = call(A + '/api/cases/' + CID + '/feedback', f, S1); R[f['id']] = (s, j)
    check('8 筆回饋都追加到同一個案（201）', all(v[0] == 201 for v in R.values()), {k: v[0] for k, v in R.items()})
    check('每筆綁定事件與建議版本（事件重評、原基準）', all(v[1].get('recommendation_ref', {}).get('version') == EV and v[1]['recommendation_ref'].get('baseline_rev') == 1 for v in R.values()))
    check('multi 證據核對通過、排入重評；persist 只有一期，未通過、不排入', R['EV-BC-1'][1]['gate']['confirmed'] and R['EV-BC-1'][1]['queued_reeval'] and not R['EV-BC-2'][1]['gate']['confirmed'] and not R['EV-BC-2'][1]['queued_reeval'])
    check('期中成果（試辦進行中）→ lastRound 保留待確認，不排入重評', not R['OC-BC-0'][1]['queued_reeval'] and '還在進行' in (R['OC-BC-0'][1].get('excluded') or {}).get('why', ''))
    check('完成觀察的成果 18%／目標 30% → lastRound=not_met，排入重評', (R['OC-BC-1'][1].get('engine_use') or {}).get('value') == 'not_met' and R['OC-BC-1'][1]['queued_reeval'])
    check('資金缺口另外記錄，不送引擎', '資金限制' in (R['CS-BC-1'][1].get('excluded') or {}).get('why', ''))
    s, j = call(A + '/api/cases/' + CID + '/feedback', FBS[-1], S1); check('同一筆成果重送 → 不重複入帳', s == 200 and j.get('existing'))
    bad = dict(FBS[-1], actual=25); s, j = call(A + '/api/cases/' + CID + '/feedback', bad, S1); check('同一編號不同內容 → 409（更正要用新編號）', s == 409)
    s, j = call(A + '/api/cases/' + CID + '/feedback', dict(FBS[-1], id='OC-BC-9', target_id='TG-NONE'), S1); check('成果找不到事先設定的目標 → 409', s == 409)
    nfiles = len(glob.glob(DATA + '/cases/' + CID + '/feedback/*.json')); nreq = len(glob.glob(DATA + '/cases/' + CID + '/requests/*-FB-*.json'))
    check('紀錄只有 8 筆、回饋重評請求只有 2 筆', nfiles == 8 and nreq == 2, (nfiles, nreq))
    before = len(calls()); worker('回饋重評')
    s, c1 = call(A + '/api/cases/' + CID + '/feedback', auth=S1); fu = c1.get('followups') or []
    check('兩筆回饋重評完成（EV-BC-1、OC-BC-1）', [x['feedback_id'] for x in fu] == ['EV-BC-1', 'OC-BC-1'], [x['feedback_id'] for x in fu])
    if len(fu) == 2:
        e1, e2 = fu[0]['engine_fields_sent'], fu[1]['engine_fields_sent']
        check('EV-BC-1 重評只送到當時為止的欄位：criteria=[multi]、goals.target、沒有 lastRound', e1['criteria'] == ['multi'] and e1['goals.lastRound'] is None and e1['goals.target'] == TG['text'], e1)
        check('OC-BC-1 重評送 goals.lastRound=not_met、goals.target（企業目標）、criteria=[multi]', e2['goals.lastRound'] == 'not_met' and e2['goals.target'] == TG['text'] and e2['criteria'] == ['multi'], e2)
        check('OC-BC-1 的 prev 是上一版建議（EV-BC-1 的回饋重評）', fu[1]['prev_file'] == 'reeval-' + EV + '--fb-EV-BC-1.json', fu[1]['prev_file'])
        if not REAL:
            L = calls()[before:]
            check('引擎實際收到的輸入：lastRound=not_met、目標文字、判準 [multi]；沒有 feedback／outcomes 欄位', L and L[-1]['lastRound'] == 'not_met' and L[-1]['target'] == TG['text'] and ['multi'] in L[-1]['criteria'] and 'feedback' not in L[-1]['keys'] and 'outcomes' not in L[-1]['keys'], L[-1] if L else None)
        rep = fu[1]['report']
        check('回訪報告：引擎結論與規則層行動分開；方向維持時說明為何調整報價或分期', rep['engine'] and rep['rule']['adjustment'].startswith('調整報價或分期') and 'CS-BC-1' in rep['rule']['why'] and ('方向維持' in rep['explain'] if fu[1]['engine']['changed'] is False else True))
        check('下一輪要看：同口徑轉換率與 persist／另一項判準', any('30%' in w for w in rep['rule']['next_watch']) and any('persist' in w for w in rep['rule']['next_watch']))
    n2 = len(calls()); worker('再跑一次'); check('再跑一次不重複呼叫引擎、不重複重評', (len(calls()) == n2 if not REAL else True) and len(call(A + '/api/cases/' + CID + '/feedback', auth=S1)[1]['followups']) == 2)
    # ---- 重新登入：第二次回訪 ----
    time.sleep(1.2); S1b = login('howard-test@example.com'); check('重新登入（新的工作階段）', S1b and S1b != S1)
    s, c = call(A + '/api/cases/' + CID, auth=S1b); st = c['state']; b1 = st['baselines']['1']; rv = st['reevals'][0]; last = st['followups'][-1]
    s1, rb = call(A + '/api/cases/' + CID + '/baseline/1', auth=S1b); s2, rr = call(A + '/api/cases/' + CID + '/reeval/' + EV, auth=S1b); s3, rf = call(A + '/api/cases/' + CID + '/reeval/' + EV + '--fb-OC-BC-1', auth=S1b)
    check('回訪看得到原建議：基準報告與事件重評報告都能回看', s1 == 200 and s2 == 200 and b1['summary']['direction'] and rv['after_detail']['direction'], (b1['summary']['direction'], rv['after_detail']['direction']))
    check('回訪看得到企業做過的事：行動 FB-BC-1、FB-BC-2', [x['id'] for x in c['feedback'] if x['kind'] == 'action'] == ['FB-BC-1', 'FB-BC-2'])
    check('回訪看得到實際成果：OC-BC-1 18%（目標 30%，同一口徑）', any(x['id'] == 'OC-BC-1' and x['actual'] == 18 for x in c['feedback']))
    check('回訪看得到下一個決定與依據，回饋重評報告也能回看', s3 == 200 and last['report']['rule']['decision'] == '改試辦條件' and last['report']['explain'])
    s, j = call(A + '/api/cases/' + CID + '/feedback', auth=S2); s4, _ = call(A + '/api/cases/' + CID + '/feedback', dict(FBS[1], id='FB-XX-1'), S2)
    check('第二個帳號讀不到、也不能寫回饋 → 403', s == 403 and s4 == 403)
    print('\n== 第二次回訪摘要（' + ('EKO 測試引擎' if REAL else '模擬引擎') + '）')
    print('原建議（基準）：' + str(b1['summary']['direction']) + '｜事件重評：' + str(rv['after_detail']['direction']) + '｜' + str((rv.get('engine_diff') or {}).get('conclusion')))
    print('企業做過的事：' + '；'.join(x['id'] + ' ' + x['action'] for x in c['feedback'] if x['kind'] == 'action'))
    print('實際成果：OC-BC-1 訂閱試辦轉換率 18%（目標 30%）→ lastRound=not_met')
    print('引擎（回饋重評）：方向 ' + str(last['engine']['direction']) + '｜結論 ' + str(last['engine']['conclusion']) + '｜changed ' + str(last['engine']['changed']))
    print('引擎理由：' + '；'.join(last['engine']['reasons'][:4]) + '｜引擎加註：' + '；'.join(last['engine']['notes'][:2]))
    print('規則層：' + last['report']['rule']['decision'] + ' → ' + last['report']['rule']['adjustment'] + '｜理由：' + last['report']['rule']['why'])
    print('下一輪要看：' + '；'.join(last['report']['rule']['next_watch']))
    print('引擎採用：' + '、'.join(last['report']['by_layer']['engine']))
    print('只由規則層引用：' + '、'.join(last['report']['by_layer']['rule_only']))
finally:
    for p in procs: p.terminate()
print('結果：' + ('全部通過' if ok else '有失敗')); sys.exit(0 if ok else 1)
