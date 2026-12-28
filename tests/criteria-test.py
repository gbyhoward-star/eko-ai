#!/usr/bin/env python3
"""驗收：北辰 EVT-TEST-0002_v1 的結構性判準 structural、target 不是引擎定義的代碼（線上 /v1/generate 回 HTTP 500）。
修正後：已在待重評的 v1 停止重試、保留待重評紀錄、不送引擎、不發通知；康和留下不適用理由；改發 v2 後北辰收到通知；重送 v2 不重複。"""
import json, os, subprocess, shutil, copy
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
ENV = dict(os.environ, EKO_API='http://127.0.0.1:9933', EKO_REQUIRE_STATE='1')
def run():
    o = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, text=True); print(o.stdout.strip() or o.stderr.strip()); return json.load(open('data/eko-notices.json'))
shutil.copy('eko-events.json', '/tmp/ct-ev.bak'); shutil.copy('data/eko-notices.json', '/tmp/ct-st.bak')
ok = True
def check(name, c):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name)
try:
    ev = json.load(open('eko-events.json')); v1 = [e for e in ev['events'] if e['id'] == 'EVT-TEST-0002' and e['version'] == 1][0]
    ev['events'] = [v1]; json.dump(ev, open('eko-events.json', 'w'), ensure_ascii=False)
    K1, K2 = 'BEICHEN__EVT-TEST-0002_v1', 'BEICHEN__EVT-TEST-0002_v2'
    # 線上現況：v1 已連續 HTTP 500、在待重評；康和已判不適用
    st = {'updated_at': '2026-12-28T18:13:46Z', 'processed': {'KANGHE__EVT-TEST-0002_v1': {'at': '2026-12-28T18:05:00Z', 'level': 'IGNORE'}}, 'pending': {K1: {'tries': 3, 'first_at': '2026-12-28T18:05:00Z', 'last_at': '2026-12-28T18:13:46Z', 'last_error': '引擎暫時錯誤 HTTP 500'}}, 'notices': [], 'reevals': [], 'logs': [], 'baselines': {}}
    json.dump(st, open('data/eko-notices.json', 'w'), ensure_ascii=False)
    print('== 第 1 輪：v1 仍在待重評'); d = run()
    check('v1 停止重試、待重評紀錄保留（次數與錯誤不變）', d['pending'][K1]['status'] == 'stopped' and d['pending'][K1]['tries'] == 3 and d['pending'][K1]['last_error'] == '引擎暫時錯誤 HTTP 500')
    check('v1 標記完成並記下原因、不發通知', 'structural' in (d['processed'][K1].get('engine_error') or '') and not any(n['id'] == K1 for n in d['notices']))
    v2 = copy.deepcopy(v1); v2['version'] = 2; v2['eko_signal']['value']['criteria'] = []; ev['events'] = [v1, v2]; json.dump(ev, open('eko-events.json', 'w'), ensure_ascii=False)
    print('== 第 2 輪：改發 v2'); d = run()
    check('北辰 v2 重評成功並收到通知', any(n['id'] == K2 and n['level'] == 'TRIGGER_M1' for n in d['notices']))
    kg = [r for r in d['reevals'] if r['id'] == 'KANGHE__EVT-TEST-0002_v2']
    check('康和 v2 判不適用並留下理由、無通知', kg and kg[0]['m2_level'] == 'IGNORE' and kg[0]['reason'] and not any(n['firm'] == 'KANGHE' and n['id'].endswith('0002_v2') for n in d['notices']))
    n2 = len(d['notices']); ev['events'].append(copy.deepcopy(v2)); json.dump(ev, open('eko-events.json', 'w'), ensure_ascii=False)
    print('== 第 3 輪：重送 v2'); d = run()
    check('重送同版本，通知數不變', len(d['notices']) == n2)
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    shutil.copy('/tmp/ct-ev.bak', 'eko-events.json'); shutil.copy('/tmp/ct-st.bak', 'data/eko-notices.json')
