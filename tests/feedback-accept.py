#!/usr/bin/env python3
"""驗收（Draft PR #5，TEST-ONLY，虛構北辰個案；模擬引擎，不是 EKO 規則）
案例一：同一企業有兩則不同事件。各自的回饋重評只採用該事件的證據、成果與限制；企業層級共用目標可跨事件使用，並明確標示。
案例二：回饋已寫入、排入重評失敗。重送同一筆後補排一次；再重送、背景程序再跑，都不重複排程、不重複重評。
第二則事件是測試專用範本，只加在暫存的程式副本，不進 data/event-templates.json。"""
import os, sys, subprocess, time, socket, json, urllib.request, urllib.error, shutil, glob
SRC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = '/tmp/eko-fa-code'; DATA = '/tmp/eko-fa-data'; LOG = '/tmp/eko-fa-calls.jsonl'
for d in (ROOT, DATA): shutil.rmtree(d, ignore_errors=True)
os.makedirs(DATA); os.makedirs(ROOT)
if os.path.exists(LOG): os.remove(LOG)
for n in ('backend', 'scripts', 'data', 'tests'): shutil.copytree(os.path.join(SRC, n), os.path.join(ROOT, n))
for n in ('case-core.js', 'feedback-core.js'): shutil.copy(os.path.join(SRC, n), ROOT)
os.chdir(ROOT)
TF = json.load(open('data/event-templates.json')); T2 = json.loads(json.dumps(next(t for t in TF['templates'] if t['id'] == 'EVT-CASE-SUB')))
T2.update(id='EVT-CASE-SPEC', title='主要客戶要求新規格（測試專用範本，虛構）', summary='測試專用（虛構）：主要客戶以書面要求電子模組新增規格。', event_subtype='new_spec')
T2['eko_signal'] = {'key': 'new_product', 'value': dict(T2['eko_signal']['value'], text='[EVT-CASE-SPEC] 主要客戶要求新規格（合成）')}
TF['templates'].append(T2); json.dump(TF, open('data/event-templates.json', 'w'), ensure_ascii=False)
procs = []
def up(cmd, env, port):
    try: socket.create_connection(('127.0.0.1', port), 0.2).close(); sys.exit(f'連接埠 {port} 已被占用，請先停止其他測試服務')
    except OSError: pass
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(60):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動：' + ' '.join(cmd))
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def call(url, body=None, auth=None):
    h = {'Content-Type': 'application/json'}
    if auth: h['Authorization'] = 'Bearer ' + auth
    rq = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=h, method='POST' if body is not None else 'GET')
    try: r = OP.open(rq); return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ok = True; cnt = [0, 0]
def check(name, c, extra=''):
    global ok; ok &= bool(c); cnt[0] += 1; cnt[1] += 0 if c else 1; print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True)
    print('== 背景程序（' + tag + '）：' + (o.stdout.strip() or o.stderr.strip()[-300:]).replace('\n', '｜'))
def calls(): return [json.loads(l) for l in open(LOG)] if os.path.exists(LOG) else []
A = 'http://127.0.0.1:9955'; E1, E2 = 'EVT-CASE-SUB_v1', 'EVT-CASE-SPEC_v1'; SRC_T = '企業回填（虛構）'
P1 = {'from': '2027-01-01', 'to': '2027-06-30'}; P2 = {'from': '2027-07-01', 'to': '2027-12-31'}
def N(c, change): return {'customer': c, 'change': change, 'form': '書面', 'grade': 'A', 'applies': True, 'period': None}
def target(i, ev, mid, metric, tgt, text, **k): return dict({'id': i, 'kind': 'target', 'event_key': ev, 'source': '企業設定（虛構）', 'metric_id': mid, 'metric': metric, 'unit': '%', 'basis': metric + '（同一口徑）', 'baseline': 0, 'target': tgt, 'better': 'higher', 'due': '2028-01-15', 'set_at': '2027-01-10', 'text': text}, **k)
def outcome(i, ev, tid, mid, metric, actual): return {'id': i, 'kind': 'outcome', 'event_key': ev, 'source': 'CRM（虛構）', 'period': P2, 'target_id': tid, 'metric_id': mid, 'basis': metric + '（同一口徑）', 'actual': actual, 'status': 'complete', 'data_complete': True}
try:
    up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933', 'MOCK_LOG': LOG}, 9933)
    up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
    up(['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966'}, 9966)
    up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8765', 'ALLOWED_LOGINS': 'x', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret',
        'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944', 'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com'}, 9955)
    _, e = call('http://127.0.0.1:9966/v1/account/enter', {'email': 'howard-test@example.com', 'password': 'pw-12345678'}); _, j = call(A + '/auth/eko', {'token': e['token']}); S = j['session']
    fx = json.load(open('data/test-firms.json'))['firms'][0]['engine_request']; it0 = json.loads(json.dumps(fx['intake'])); it0['signals'] = {}; it0['goals']['lastRound'] = ''; it0['goals']['target'] = ''
    def new_case(tag):
        it = json.loads(json.dumps(it0)); it['profile']['name'] = '北辰電子（虛構，' + tag + '）'
        s, j = call(A + '/api/cases', {'intake': it, 'idem': 'fa-' + tag}, S); assert s == 201, j; return j['id']
    def event(cid, eid): s, j = call(A + f'/api/cases/{cid}/events', {'event_id': eid, 'version': 1, 'answers_rev': 1}, S); assert s == 201, j
    def fb(cid, b): return call(A + f'/api/cases/{cid}/feedback', b, S)
    def reqs(cid): return sorted(os.path.basename(f) for f in glob.glob(f'{DATA}/cases/{cid}/requests/*-FB-*.json'))
    # ---------------- 案例一 ----------------
    print('【案例一】同一企業、兩則事件')
    C1 = new_case('兩則事件'); worker('基準'); event(C1, 'EVT-CASE-SUB'); event(C1, 'EVT-CASE-SPEC'); worker('兩則事件重評')
    s, c = call(A + f'/api/cases/{C1}', auth=S); check('兩則事件都完成重評', sorted(k for k in c['state']['processed']) == sorted([E1, E2]), sorted(c['state']['processed']))
    M1, M2, MG = '訂閱試辦轉換率', '新規格送樣通過率', '新產品營收占比'
    TG = target('TG-ENT-1', E1, 'new_revenue_share', MG, 20, '企業共用目標：兩年內新產品營收占比 20%', scope='enterprise')
    seq = [TG, target('TG-SUB-1', E1, 'trial_conversion', M1, 30, '訂閱試辦轉換率 30%'),
        {'id': 'CS-SUB-1', 'kind': 'constraint', 'event_key': E1, 'source': SRC_T, 'period': P1, 'category': 'funding', 'metric': '營運資金需求', 'value': '增加約 800 萬元'},
        {'id': 'FB-SUB-1', 'kind': 'action', 'event_key': E1, 'source': SRC_T, 'period': P1, 'action': '提出月費報價'},
        {'id': 'EV-SUB-1', 'kind': 'evidence', 'event_key': E1, 'source': SRC_T, 'period': P1, 'criteria_code': 'multi', 'notices': [N('CUST-A', 'subscription'), N('CUST-B', 'subscription')]},
        outcome('OC-SUB-1', E1, 'TG-SUB-1', 'trial_conversion', M1, 18)]
    R = {b['id']: fb(C1, b) for b in seq}; check('事件一的 6 筆回饋入帳', all(v[0] == 201 for v in R.values()), {k: v[0] for k, v in R.items()})
    s, j = fb(C1, outcome('OC-SPEC-X', E2, 'TG-SUB-1', 'trial_conversion', M1, 18)); check('事件二的成果不能對照事件一專屬的目標 → 409', s == 409, j.get('error'))
    s, j = fb(C1, target('TG-BAD-1', E1, 'x_y', 'x', 1, 't', scope='all')); check('目標範圍只接受 event／enterprise → 400', s == 400)
    # 事件二先只回填自己的證據，再回填對照企業共用目標的成果（達標）
    s, ev2 = fb(C1, {'id': 'EV-SPEC-1', 'kind': 'evidence', 'event_key': E2, 'source': SRC_T, 'period': P2, 'criteria_code': 'persist', 'notices': [dict(N('CUST-C', 'spec'), period='2027Q3'), dict(N('CUST-C', 'spec'), period='2027Q4')]}); check('事件二的證據入帳並排入重評', s == 201 and ev2['queued_reeval'])
    s, oc2 = fb(C1, outcome('OC-SPEC-1', E2, 'TG-ENT-1', 'new_revenue_share', MG, 22)); check('事件二的成果可對照企業共用目標 → lastRound=met', s == 201 and oc2['engine_use']['value'] == 'met', oc2.get('engine_use'))
    b0 = len(calls()); worker('兩則事件的回饋重評'); s, r = call(A + f'/api/cases/{C1}/feedback', auth=S); F = {x['feedback_id']: x for x in r['followups']}
    check('四筆回饋重評完成', sorted(F) == ['EV-SPEC-1', 'EV-SUB-1', 'OC-SPEC-1', 'OC-SUB-1'], sorted(F))
    if len(F) == 4:
        s1, s2a, s2 = (F[k]['engine_fields_sent'] for k in ('OC-SUB-1', 'EV-SPEC-1', 'OC-SPEC-1'))
        check('事件一只送自己的判準 multi、lastRound=not_met', s1['criteria'] == ['multi'] and s1['goals.lastRound'] == 'not_met', s1)
        check('事件二只有證據時：沒有帶入事件一的 lastRound、判準只有 persist', s2a['goals.lastRound'] is None and s2a['criteria'] == ['persist'], s2a)
        check('事件二的成果重評：lastRound=met（自己的成果）、判準只有 persist', s2['goals.lastRound'] == 'met' and s2['criteria'] == ['persist'], s2)
        check('事件二送出的目標是企業共用目標，且標示 scope=enterprise', s2['goals.target'] == TG['text'] and s2.get('goals.target_scope') == 'enterprise' and s2.get('goals.target_id') == 'TG-ENT-1', s2)
        check('事件一送出自己的目標，標示 scope=event', s1['goals.target'] == '訂閱試辦轉換率 30%' and s1.get('goals.target_scope') == 'event', s1)
        L = calls()[b0:]; check('引擎實際收到：事件二的請求沒有 not_met、也沒有 multi', all(x['lastRound'] != 'not_met' and ['multi'] not in x['criteria'] for x in L if 'new_product' in x['signals']) and sum('new_product' in x['signals'] for x in L) == 2, [(x['signals'], x['lastRound'], x['criteria']) for x in L])
        check('事件二的 prev 是事件二自己的上一版建議', F['OC-SPEC-1']['prev_file'] == f'reeval-{E2}--fb-EV-SPEC-1.json' and F['EV-SPEC-1']['prev_file'] == f'reeval-{E2}.json', F['OC-SPEC-1']['prev_file'])
        rp = F['OC-SPEC-1']['report']; txt = json.dumps(rp, ensure_ascii=False)
        check('事件二的回訪報告不引用事件一的任何紀錄', not any(k in txt for k in ('CS-SUB-1', 'FB-SUB-1', 'EV-SUB-1', 'OC-SUB-1', 'TG-SUB-1')), rp['rule']['cited'])
        check('回訪報告明確寫出「企業共用目標」', any('TG-ENT-1' in x and '企業共用目標' in x for x in rp['by_layer']['engine']), rp['by_layer']['engine'])
        by = r.get('engine_fields_by_event') or {}; check('GET 回饋依事件分開列出送入欄位，共用目標標示 shared', by.get(E1, {}).get('goals.lastRound') == 'not_met' and by.get(E2, {}).get('goals.lastRound') == 'met' and any(u['id'] == 'TG-ENT-1' and u.get('shared') for u in by[E2]['used']))
    # ---------------- 案例二 ----------------
    print('【案例二】回饋已寫入、排程失敗')
    C2 = new_case('排程失敗'); worker('基準'); event(C2, 'EVT-CASE-SUB'); worker('事件重評')
    fb(C2, target('TG-SUB-1', E1, 'trial_conversion', M1, 30, '訂閱試辦轉換率 30%')); OC = outcome('OC-SUB-1', E1, 'TG-SUB-1', 'trial_conversion', M1, 18)
    call('http://127.0.0.1:9944/__failput?match=/requests/&n=1'); s, j = fb(C2, OC)
    check('第一次送出：回饋已寫入、排程失敗 → 502，說明請重送', s == 502 and j.get('stored') is True and '重送' in j.get('error', ''), (s, j.get('error')))
    check('當下：回饋 1 筆、重評請求 0 筆', len(glob.glob(f'{DATA}/cases/{C2}/feedback/OC-SUB-1.json')) == 1 and len(reqs(C2)) == 0, reqs(C2))
    worker('排程失敗時'); s, r = call(A + f'/api/cases/{C2}/feedback', auth=S); check('沒有請求時不會憑空重評', len(r['followups']) == 0)
    s, j = fb(C2, OC); check('重送同一筆：不重複入帳、補排一次', s == 200 and j.get('existing') and j.get('requeued') is True and len(reqs(C2)) == 1, (j, reqs(C2)))
    s, j = fb(C2, OC); check('補排後再重送（尚未處理）：不再排程', s == 200 and j.get('requeued') is False and len(reqs(C2)) == 1, reqs(C2))
    n0 = len(calls()); worker('補排後'); s, r = call(A + f'/api/cases/{C2}/feedback', auth=S)
    check('補排的重評完成一次、引擎只多呼叫 1 次', [x['feedback_id'] for x in r['followups']] == ['OC-SUB-1'] and len(calls()) == n0 + 1, len(calls()) - n0)
    s, j = fb(C2, OC); worker('完成後重送'); s, r = call(A + f'/api/cases/{C2}/feedback', auth=S)
    check('重評完成後再重送：請求仍 1 筆、重評仍 1 次、引擎不再呼叫', j.get('requeued') is False and len(reqs(C2)) == 1 and len(r['followups']) == 1 and len(calls()) == n0 + 1, (len(reqs(C2)), len(r['followups']), len(calls()) - n0))
    # 補排太晚：較新的回饋已重評（已含這一筆）→ 不再用舊資料重評一次
    call('http://127.0.0.1:9944/__failput?match=/requests/&n=1'); EVB = {'id': 'EV-SUB-9', 'kind': 'evidence', 'event_key': E1, 'source': SRC_T, 'period': P1, 'criteria_code': 'multi', 'notices': [N('CUST-A', 'subscription'), N('CUST-B', 'subscription')]}
    s1_, _ = fb(C2, EVB); s2_, _ = fb(C2, dict(outcome('OC-SUB-2', E1, 'TG-SUB-1', 'trial_conversion', M1, 24))); worker('較新的回饋先重評'); n1 = len(calls()); s3_, j = fb(C2, EVB); worker('舊回饋才補排'); s, r = call(A + f'/api/cases/{C2}/feedback', auth=S)
    check('較新的重評已包含這筆證據：補排後標為已涵蓋、不重複重評，最新建議不被舊資料蓋掉', (s1_, s2_, s3_) == (502, 201, 200) and j.get('requeued') is True and len(calls()) == n1 and r['latest']['feedback_id'] == 'OC-SUB-2' and r['latest']['engine_fields_sent']['criteria'] == ['multi'], r['latest']['feedback_id'])
finally:
    for p in procs: p.terminate()
print(f'\n{cnt[0]} 項，失敗 {cnt[1]}｜結果：' + ('全部通過' if ok else '有失敗')); sys.exit(0 if ok else 1)
