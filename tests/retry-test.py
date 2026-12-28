#!/usr/bin/env python3
"""驗收：引擎 503 → 恢復 → 重評成功 → 重送同版本（通知不重複）。模擬引擎＋本 repo 的虛構測試企業資料。"""
import json, os, subprocess, sys, urllib.request, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
ENV = dict(os.environ, EKO_API='http://127.0.0.1:9933')
op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def mock(path): return json.loads(op.open('http://127.0.0.1:9933' + path).read())
def run(tag):
    out = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, text=True); d = json.load(open('data/eko-notices.json'))
    print(f'== {tag}：{out.stdout.strip() or out.stderr.strip()[:200]}')
    print('   待重評', {k: (v['tries'], v['last_error']) for k, v in d.get('pending', {}).items()})
    print('   通知', [n['id'] for n in d['notices']])
    for r in d['reevals']:
        if r['m2_level'] == 'TRIGGER_M1': print('   重評', r['id'], r['before'], '→', r['after'], '|', r['after_source'][:30])
    return d
shutil.copy('eko-events.json', '/tmp/eko-events.bak'); open('data/eko-notices.json', 'w').write('{}')
# 用格式正確的北辰事件（結構性判準為引擎定義的代碼）；v1 的判準格式錯誤，另由 criteria-test.py 驗
_ev = json.load(open('eko-events.json')); _ev['events'] = [e for e in _ev['events'] if not (e['id'] == 'EVT-TEST-0002' and e['version'] == 1)]
if not any(e['id'] == 'EVT-TEST-0002' for e in _ev['events']):
    _v = [e for e in json.load(open('/tmp/eko-events.bak'))['events'] if e['id'] == 'EVT-TEST-0002'][0]; _v = json.loads(json.dumps(_v)); _v['version'] = 2; _v['eko_signal']['value']['criteria'] = []; _ev['events'].insert(0, _v)
_ev['events'].sort(key=lambda e: e['id'] != 'EVT-TEST-0002'); json.dump(_ev, open('eko-events.json', 'w'), ensure_ascii=False)
K = 'BEICHEN__EVT-TEST-0002_v2'
try:
    mock('/__fail?n=1&after=2')             # 基準 2 次成功後，北辰重評回 503
    d1 = run('第 1 輪（北辰重評 503）')
    assert K in d1['pending'] and K not in d1['processed'] and not any(n['id'] == K for n in d1['notices'])
    d2 = run('第 2 輪（引擎恢復）')
    assert not d2['pending'] and any(n['id'] == K and n['level'] == 'TRIGGER_M1' for n in d2['notices'])
    ev = json.load(open('eko-events.json')); ev['events'].append(dict(ev['events'][0])); json.dump(ev, open('eko-events.json', 'w'), ensure_ascii=False)
    d3 = run('第 3 輪（重送同一事件版本）')
    ids = [n['id'] for n in d3['notices']]; assert len(ids) == len(set(ids)) == len(d2['notices'])
    print('通過：503 保留待重評 → 恢復後重評成功、結果寫回 → 重送同版本不重複通知')
finally:
    shutil.copy('/tmp/eko-events.bak', 'eko-events.json')
