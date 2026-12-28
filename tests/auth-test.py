#!/usr/bin/env python3
"""驗收：登入狀態（OAuth state 綁定發起登入的瀏覽器、回呼後失效、PKCE）。個案後端 dev-server＋模擬 GitHub（要求 PKCE、授權碼只能用一次）。"""
import os, sys, subprocess, time, socket, json, urllib.request, urllib.parse, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
procs = []
def up(cmd, env, port):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動')
subprocess.run(['pkill', '-f', 'dev-server.mjs']); subprocess.run(['pkill', '-f', 'mock-github.mjs']); time.sleep(0.3)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': '/tmp/eko-auth-test', 'MOCK_TOKEN': 'test-token'}, 9944)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8765', 'ALLOWED_LOGINS': 'gbyhoward-star', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token',
    'SESSION_SECRET': 'local-test-secret', 'GH_OAUTH_ID': 'oauth-id', 'GH_OAUTH_SECRET': 'oauth-secret', 'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944'}, 9955)
class NoRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
OP = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedir)
def get(url, cookie=None, auth=None):
    h = {};
    if cookie is not None: h['Cookie'] = cookie
    if auth: h['Authorization'] = 'Bearer ' + auth
    try: r = OP.open(urllib.request.Request(url, headers=h)); return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read().decode()
RET = 'http://127.0.0.1:8765/?x=1'
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + extra) if extra else ''))
def start():
    st, h, _ = get('http://127.0.0.1:9955/auth/login?return=' + urllib.parse.quote(RET))
    ck = h.get('set-cookie', ''); loc = h.get('location', '')
    st2, h2, _ = get(loc); cb = h2.get('location', '')   # 模擬 GitHub 同意後導回後端 callback
    return st, ck, loc, cb
def cval(setck): return setck.split(';')[0]
try:
    st, ck, loc, cb = start(); q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(loc).query))
    check('發起登入：導向 GitHub，帶 state 與 PKCE（S256）', st == 302 and q.get('state') and q.get('code_challenge') and q.get('code_challenge_method') == 'S256')
    check('登入 cookie：HttpOnly、SameSite=Lax、Path=/auth、10 分鐘', all(x in ck for x in ['HttpOnly', 'SameSite=Lax', 'Path=/auth', 'Max-Age=600']), ck.split(';', 1)[1] if ';' in ck else ck)
    check('state 本身不含 PKCE verifier 或 nonce 原文', cval(ck).split('=', 1)[1].split('.')[0] not in q['state'])
    # 1) 正常
    s1, h1, _ = get(cb, cval(ck)); back = h1.get('location', '')
    check('同一個瀏覽器回呼：登入成功、取得工作階段', s1 == 302 and '#s=' in back)
    check('回呼後清除登入 cookie（state 失效）', 'Max-Age=0' in h1.get('set-cookie', ''))
    tok = urllib.parse.unquote(back.split('#s=')[1]); s, _, b = get('http://127.0.0.1:9955/api/me', auth=tok); check('工作階段可用', s == 200 and 'gbyhoward-star' in b)
    # 2) 重放：同一個回呼網址再用一次
    s, _, b = get(cb); check('重放回呼（cookie 已清除）→ 拒絕', s == 400 and '不符' in b, b[:60])
    s, _, b = get(cb, cval(ck)); check('重放回呼（攻擊者留下舊 cookie）→ 授權碼已用過，拒絕', s in (400, 401) and '#s=' not in b, str(s))
    # 3) 缺少登入狀態
    st, ck2, loc2, cb2 = start()
    s, _, b = get(cb2); check('缺少登入 cookie（別的瀏覽器開啟回呼）→ 拒絕', s == 400, b[:60])
    st, ck3, loc3, cb3 = start()
    s, _, b = get(cb2, cval(ck3)); check('cookie 屬於另一次登入（不符）→ 拒絕', s == 400 and '不符' in b, b[:60])
    s, _, b = get(cb3.replace('state=', 'state=x')); check('state 遭竄改 → 拒絕', s == 400, b[:60])
    s, _, b = get(cb3.split('&state=')[0].split('?state=')[0] + ('&' if '?' in cb3 else '?') + 'code=abc', cval(ck3)); check('缺少 state → 拒絕', s == 400, b[:60])
    forged = cval(ck3)[:-4] + 'AAAA'; s, _, b = get(cb3, forged); check('偽造 cookie（簽章不符）→ 拒絕', s == 400, b[:60])
    s, h, b = get(cb3, cval(ck3)); check('原瀏覽器第一次回呼仍可登入', s == 302 and '#s=' in h.get('location', ''))
    # 4) PKCE：授權碼被攔截，但沒有 verifier
    st, ck4, loc4, cb4 = start(); code = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(cb4).query))['code']
    rq = urllib.request.Request('http://127.0.0.1:9944/login/oauth/access_token', data=json.dumps({'client_id': 'oauth-id', 'client_secret': 'oauth-secret', 'code': code}).encode(), headers={'Content-Type': 'application/json'})
    j = json.loads(OP.open(rq).read()); check('攔截授權碼但沒有 PKCE verifier → GitHub 不換發 token', 'access_token' not in j, json.dumps(j)[:80])
    s, _, b = get('http://127.0.0.1:9955/auth/login?return=' + urllib.parse.quote('https://evil.example/')); check('不允許的返回網址 → 拒絕', s == 400)
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    for p in procs: p.terminate()
