#!/usr/bin/env python3
"""驗收：狀態或事件來源讀取失敗時，既有通知不被清空、不被重發；恢復後也不重發。"""
import hashlib, http.server, json, os, shutil, subprocess, threading
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
ENV = dict(os.environ, EKO_API='http://127.0.0.1:9933', NO_PROXY='127.0.0.1,localhost', no_proxy='127.0.0.1,localhost')
for k in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'): ENV.pop(k, None)
SF = 'data/eko-notices.json'; h = lambda f: hashlib.sha256(open(f, 'rb').read()).hexdigest()[:12]
# 先建立「已發布」狀態：跑一次正常排程
open(SF, 'w').write('{}'); subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, check=True)
PUB = json.load(open(SF)); PUBTXT = json.dumps(PUB); N = len(PUB['notices']); print('已發布狀態：通知', N, '則', [n['id'] for n in PUB['notices']])
ROUTES = {'/ok': (200, PUBTXT), '/500': (500, 'error'), '/empty': (200, '{}'), '/404': (404, 'not found'), '/placeholder': (200, '{"note":"佔位"}'), '/nots': (200, json.dumps({'notices': PUB['notices']}))}
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        c, b = ROUTES.get(self.path.split('?')[0], (404, '')); self.send_response(c); self.end_headers(); self.wfile.write(b.encode())
    def log_message(self, *a): pass
srv = http.server.HTTPServer(('127.0.0.1', 9944), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
def fetch(route, out='/tmp/eko-state-out.json', init='0'):
    open(out, 'w').write('PREVIOUS-LOCAL-FILE'); e = dict(ENV, STATE_URL='http://127.0.0.1:9944' + route, EKO_INIT=init)
    r = subprocess.run(['bash', 'scripts/fetch-state.sh', out], env=e, capture_output=True, text=True)
    return r.returncode, r.stdout.strip(), open(out).read()
ok = True
def check(name, cond, detail=''):
    global ok; ok &= bool(cond); print(('  通過 ' if cond else '  失敗 ') + name + ('：' + detail if detail else ''))
print('== 狀態讀取')
rc, msg, out = fetch('/500'); check('HTTP 500 → 停止，不覆蓋', rc != 0 and out == 'PREVIOUS-LOCAL-FILE', msg)
rc, msg, out = fetch('/empty'); check('回傳空狀態 → 停止，不覆蓋', rc != 0 and out == 'PREVIOUS-LOCAL-FILE', msg)
srv_port_dead = dict(ENV, STATE_URL='http://127.0.0.1:9955/x'); open('/tmp/o2.json', 'w').write('PREVIOUS-LOCAL-FILE')
r = subprocess.run(['bash', 'scripts/fetch-state.sh', '/tmp/o2.json'], env=srv_port_dead, capture_output=True, text=True); check('連不上 → 停止，不覆蓋', r.returncode != 0 and open('/tmp/o2.json').read() == 'PREVIOUS-LOCAL-FILE', r.stdout.strip())
rc, msg, out = fetch('/404'); check('404 但未要求首次初始化 → 停止，不覆蓋', rc != 0 and out == 'PREVIOUS-LOCAL-FILE', msg)
rc, msg, out = fetch('/404', init='1'); check('404 且明確首次初始化 → 從空狀態開始', rc == 0 and out.strip() == '{}', msg)
rc, msg, out = fetch('/placeholder'); check('空白佔位檔但未要求初始化 → 停止', rc != 0 and out == 'PREVIOUS-LOCAL-FILE', msg)
rc, msg, out = fetch('/placeholder', init='1'); check('空白佔位檔且明確首次初始化 → 從空狀態開始', rc == 0 and out.strip() == '{}', msg)
rc, msg, out = fetch('/nots', init='1'); check('有通知但缺 updated_at，即使要求初始化 → 停止，不清空', rc != 0 and out == 'PREVIOUS-LOCAL-FILE', msg)
rc, msg, out = fetch('/ok'); check('200 → 取回已發布狀態', rc == 0 and len(json.loads(out)['notices']) == N, msg)
print('== 處理時讀取失敗（狀態檔為已發布內容）')
open(SF, 'w').write(PUBTXT); before = h(SF); shutil.copy('eko-events.json', '/tmp/ev.bak'); shutil.copy('data/test-firms.json', '/tmp/fx.bak')
try:
    open('eko-events.json', 'w').write('{ 這不是 JSON'); r = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, text=True)
    check('事件檔損壞 → 停止，狀態不變', r.returncode != 0 and h(SF) == before, r.stderr.strip()[:60]); shutil.copy('/tmp/ev.bak', 'eko-events.json')
    open('eko-events.json', 'w').write('{"note":"x"}'); r = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, text=True)
    check('事件檔缺 events → 停止，狀態不變', r.returncode != 0 and h(SF) == before, r.stderr.strip()[:60]); shutil.copy('/tmp/ev.bak', 'eko-events.json')
    os.remove('data/test-firms.json'); r = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=ENV, capture_output=True, text=True)
    check('測試企業資料缺檔 → 停止，狀態不變', r.returncode != 0 and h(SF) == before, r.stderr.strip()[:60]); shutil.copy('/tmp/fx.bak', 'data/test-firms.json')
    open(SF, 'w').write('{}'); r = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=dict(ENV, EKO_REQUIRE_STATE='1'), capture_output=True, text=True)
    check('應有狀態卻讀到空狀態 → 停止，不從頭重發', r.returncode != 0 and open(SF).read() == '{}', r.stderr.strip()[:60])
    print('== 恢復後')
    open(SF, 'w').write(PUBTXT); r = subprocess.run(['node', 'scripts/eko-worker.mjs'], env=dict(ENV, EKO_REQUIRE_STATE='1'), capture_output=True, text=True); d = json.load(open(SF))
    check('恢復後通知數不變、沒有重發', len(d['notices']) == N and [n['id'] for n in d['notices']] == [n['id'] for n in PUB['notices']] and all(n['at'] == p['at'] for n, p in zip(d['notices'], PUB['notices'])), r.stdout.strip())
finally:
    shutil.copy('/tmp/ev.bak', 'eko-events.json'); shutil.copy('/tmp/fx.bak', 'data/test-firms.json'); srv.shutdown()
print('結果：' + ('全部通過' if ok else '有失敗'))
