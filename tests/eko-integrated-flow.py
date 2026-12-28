#!/usr/bin/env python3
"""驗收：現行 EKO 綠色首頁（整合測試版，本機檔案，不在公開 repo）→ EKO 會員登入 → 北辰改答 → 報告 → 自動保存基準（不開警報、直接關頁）
→ 背景程序 → 重新登入 → 同一企業個案送事件、關頁 → 背景程序 → 重新登入看警報 → 同版本重送 → 第二個帳號讀不到。
本機用模擬：EKO 會員與金流服務、引擎、私有資料 repo。整合頁路徑由 EKO_PAGE 指定（預設 /home/claude/eko-local/eko_integrated.html）。"""
import os, sys, json, time, socket, shutil, subprocess, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
PAGE = os.environ.get('EKO_PAGE', '/home/claude/eko-local/eko_integrated.html'); PDIR, PNAME = os.path.dirname(PAGE), os.path.basename(PAGE)
DATA, OUT = '/tmp/eko-int-e2e', os.environ.get('EKO_SHOTS', '/home/claude/eko-local/e2e')
shutil.rmtree(DATA, ignore_errors=True); os.makedirs(DATA); shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
procs = []
def up(cmd, env, port, cwd=None):
    p = subprocess.Popen(cmd, env=dict(os.environ, **env), cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); procs.append(p)
    for _ in range(60):
        try: socket.create_connection(('127.0.0.1', port), 0.2).close(); return
        except OSError: time.sleep(0.1)
    sys.exit('服務沒有啟動：' + ' '.join(cmd))
for n in ['dev-server.mjs', 'mock-github.mjs', 'mock-engine.mjs', 'mock-eko-account.mjs', 'http.server 8766']: subprocess.run(['pkill', '-f', n])
time.sleep(0.4)
up(['node', 'tests/mock-engine.mjs'], {'PORT': '9933'}, 9933)
up(['node', 'tests/mock-github.mjs'], {'PORT': '9944', 'DATA_DIR': DATA, 'MOCK_TOKEN': 'test-token'}, 9944)
up(['node', 'tests/mock-eko-account.mjs'], {'PORT': '9966'}, 9966)
up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8766', 'ALLOWED_LOGINS': 'x', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret',
    'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944', 'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com,second-test@example.com'}, 9955)
up([sys.executable, '-m', 'http.server', '8766'], {}, 8766, cwd=PDIR)
U = f'http://127.0.0.1:8766/{PNAME}?api=http://127.0.0.1:9966&bill=http://127.0.0.1:9966&case_api=http://127.0.0.1:9955'
FILL = """(chg)=>{const A=Object.assign({},window.SAMPLE.answers,chg);const names=[...new Set([...document.querySelectorAll('input[type=radio][name^="ans."]')].map(e=>e.name))];let n=0;
for(const nm of names){const q=nm.slice(4),v=A[q];if(v==null)continue;const el=document.querySelector(`input[name="${nm}"][value="${v}"]`);if(el){el.click();n++;}}return n}"""
ok = True
def check(name, c, extra=''):
    global ok; ok &= bool(c); print(('  通過 ' if c else '  失敗 ') + name + (('：' + str(extra)) if extra != '' else ''))
def worker(tag):
    o = subprocess.run(['node', 'scripts/case-worker.mjs'], env=dict(os.environ, DATA_DIR=DATA, EKO_API='http://127.0.0.1:9933'), capture_output=True, text=True); print('== 背景程序（' + tag + '）：' + o.stdout.strip().replace('\n', '｜'))
def cases(): return sorted(os.listdir(DATA + '/cases')) if os.path.exists(DATA + '/cases') else []
def state(c): return json.load(open(f'{DATA}/cases/{c}/state.json'))
n = [0]
def shot(pg, name, full=True): n[0] += 1; pg.screenshot(path=f'{OUT}/{n[0]:02d}_{name}.png', full_page=full)
def login(pg, email):
    pg.goto(U); pg.wait_for_selector('#contact-email'); pg.fill('#contact-email', email); pg.fill('#acct-pw', 'pw-12345678'); pg.check('#consent-start'); pg.click('#start'); pg.wait_for_timeout(1500)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(); errs = []
        cx = br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900}); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        # ---- 1) 綠色首頁登入 → 北辰（統編 99999999 帶入虛構示範）→ 改答 Q1 → 產生報告 ----
        pg.goto(U); pg.wait_for_selector('#contact-email'); shot(pg, '綠色首頁', False)
        login(pg, 'howard-test@example.com')
        pg.fill('#p-taxid', '99999999'); pg.dispatch_event('#p-taxid', 'change'); pg.wait_for_timeout(600)
        pg.select_option('#p-respondent', index=1); pg.select_option('#p-size', 'm'); pg.check('input[name="profile.focusSet"][value="CRBM"]'); pg.wait_for_timeout(300)
        pg.click('#next-profile'); pg.wait_for_timeout(800)
        for sec in range(5):
            pg.click(f'button[data-go="assess"][data-sec="{sec}"] >> nth=-1'); pg.wait_for_timeout(500)
            for _ in range(3): pg.evaluate(FILL, {'Q1': 4}); pg.wait_for_timeout(150)
            pg.click('#next-sec'); pg.wait_for_timeout(700)
        # ---- 情境一：報告一出現就關頁 ----
        pg.click('#generate'); pg.wait_for_selector('text=商模策略的第一步', timeout=15000)
        txt = pg.inner_text('main'); shot(pg, '報告首屏與背景基準')
        check('報告首屏：流程圖＋「商模策略的第一步」＋「有期限的外部要求」', all(k in txt for k in ['建議方向', '資源或證據缺口', '商模策略的第一步', '有期限的外部要求']))
        pg.close(); time.sleep(1.0); print('   （報告一出現就關閉頁面，沒有等「已保存」）')
        cs = cases(); saved_before_close = len(cs) == 1
        print('   關頁當下已保存：', '是' if saved_before_close else '否（下次開頁補存）')
        pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); login(pg, 'howard-test@example.com')
        for sel in ['button[data-go="dash"]', 'button:has-text("商模診斷報告")', 'button:has-text("看完整報告")']:
            if pg.query_selector('text=背景基準'): break
            try: pg.click(sel + ' >> nth=0', timeout=1500); pg.wait_for_timeout(1500)
            except Exception: pass
        pg.wait_for_selector('text=已保存第 1 版答案', timeout=15000); cs = cases()
        check('報告一出現就關頁：重新開頁後基準與個案編號都在，且只有一個個案、一版答案', len(cs) == 1 and len(os.listdir(f'{DATA}/cases/{cs[0]}/answers')) == 1, '關頁當下已保存' if saved_before_close else '重新開頁補存')
        cid = cs[0]; A1 = json.load(open(f'{DATA}/cases/{cid}/answers/r1.json'))
        check('保存的是送進引擎的同一份輸入（Q1=4、主要競爭方式 CRBM）與這份報告的摘要', A1['source'] == 'eko-page' and A1['intake']['answers']['Q1'] == 4 and A1['page']['at'])
        check('答案大小在 keepalive 上限內（關頁也送得完）', os.path.getsize(f'{DATA}/cases/{cid}/answers/r1.json') < 120000, os.path.getsize(f'{DATA}/cases/{cid}/answers/r1.json'))
        pgA = pg   # 舊畫面：停在第 1 版報告
        # ---- 情境二：另一個分頁改答產生第 2 版 → 從舊畫面送事件 ----
        pgB = cx.new_page(); pgB.on('pageerror', lambda e: errs.append(str(e))); login(pgB, 'howard-test@example.com')
        pgB.wait_for_timeout(1500)
        for sec in range(5):
            pgB.click('button[data-go="hub"] >> nth=0') if pgB.query_selector('button[data-go="hub"]') else None; pgB.wait_for_timeout(500)
            pgB.click(f'button[data-go="assess"][data-sec="{sec}"] >> nth=-1')
            pgB.wait_for_timeout(400)
            for _ in range(3): pgB.evaluate(FILL, {'Q1': 5}); pgB.wait_for_timeout(120)
            pgB.click('#next-sec'); pgB.wait_for_timeout(600)
        pgB.click('#generate'); pgB.wait_for_selector('text=已保存第 2 版答案', timeout=15000); check('另一個分頁改答（Q1=5）產生第 2 版', len(os.listdir(f'{DATA}/cases/{cid}/answers')) == 2)
        pgB.close()
        worker('第 1、2 版基準'); S1 = state(cid); B1 = S1['baselines']['1']; check('背景以第 1 版與第 2 版答案各產生一份基準', B1['status'] == 'ok' and S1['baselines']['2']['status'] == 'ok')
        pg = pgA; pg.wait_for_selector('#eko-bell', timeout=8000); check('舊畫面也有「市場事件與警報」入口', True)
        pg.click('#eko-bell'); pg.wait_for_timeout(2500)
        if not pg.query_selector('#eko-send'): print('   面板：', pg.inner_text('#eko-ov')[:500])
        pg.wait_for_selector('#eko-send'); shot(pg, '市場事件面板_舊畫面')
        ov = pg.inner_text('#eko-ov'); check('舊畫面面板：依第 1 版判斷，並提示已有較新的第 2 版、要用最新版請重新整理', '第 1 版答案' in ov and '較新的第 2 版' in ov and '重新整理' in ov)
        pg.select_option('#eko-ev', 'EVT-CASE-SUB'); pg.fill('#eko-ver', '1'); pg.click('#eko-send'); pg.wait_for_selector('text=已送出 EVT-CASE-SUB v1'); shot(pg, '事件已送出')
        check('送出後顯示處理狀態，並寫明依第 1 版、不是最新版', '已送出，等待背景程序' in pg.inner_text('#eko-ov') and '依第 1 版答案，不是最新版' in pg.inner_text('#eko-ov'))
        pg.close(); print('   （送出事件後關閉頁面）')
        worker('事件（頁面已關閉）')
        # ---- 4) 換一台裝置（全新瀏覽器）重新登入看警報：從 EKO 會員的雲端進度找回同一個案 ----
        cx.close(); cx = br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900}); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, 'howard-test@example.com')
        for sel in ['button[data-go="dash"]', 'button:has-text("商模診斷報告")']:
            if pg.query_selector('#eko-bell'): break
            try: pg.click(sel + ' >> nth=0', timeout=1500); pg.wait_for_timeout(1200)
            except Exception: pass
        pg.wait_for_selector('#eko-bell'); pg.wait_for_timeout(1200)
        check('通知鈴顯示警報數', '（1）' in pg.inner_text('#eko-bell'), pg.inner_text('#eko-bell'))
        pg.click('#eko-bell'); pg.wait_for_selector('text=發生了什麼'); t = pg.inner_text('#eko-ov'); shot(pg, '重新登入看警報')
        for k in ['發生了什麼', '來源', '為什麼跟這家企業有關', '受影響的商模元素', '策略前後差異', '下一個行動', '證據來源', '對照企業']: check('警報顯示「' + k + '」', k in t)
        S2 = state(cid); rv = [r for r in S2['reevals'] if r['event']['key'] == 'EVT-CASE-SUB_v1'][0]
        check('警報引用剛保存的第 1 版答案與基準', rv['baseline_ref']['rev'] == 1 and rv['baseline_ref']['response_sha256'] == B1['engine']['response_sha256'])
        check('康和：不適用理由、沒有通知', S2['control']['EVT-CASE-SUB_v1']['applicability'] == 'NOT_APPLICABLE' and '製藥與生技' in t)
        pg.click('[data-eko-after="EVT-CASE-SUB_v1"]'); pg.wait_for_timeout(1500); check('可打開重評後的完整報告', '決策摘要' in pg.inner_text('main')); shot(pg, '重評後報告')
        # ---- 5) 同版本重送 ----
        pg.click('#eko-bell'); pg.wait_for_selector('#eko-send'); pg.select_option('#eko-ev', 'EVT-CASE-SUB'); pg.fill('#eko-ver', '1'); pg.click('#eko-send'); pg.wait_for_selector('text=已送出 EVT-CASE-SUB v1')
        worker('重送同版本'); pg.click('#eko-ov-r'); pg.wait_for_timeout(1000)
        S3 = state(cid); check('重送同版本：通知數仍是 1', len(S3['notices']) == 1 and '重送同一版本' in pg.inner_text('#eko-ov')); shot(pg, '重送同版本')
        cx.close()
        # ---- 6) 第二個測試帳號讀不到 ----
        code = subprocess.run(['curl', '-s', '--noproxy', '127.0.0.1', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', json.dumps({'email': 'second-test@example.com', 'password': 'pw-12345678'}), 'http://127.0.0.1:9966/v1/account/enter'], capture_output=True, text=True).stdout
        tok2 = json.loads(code)['token']
        ses2 = json.loads(subprocess.run(['curl', '-s', '--noproxy', '127.0.0.1', '-X', 'POST', '-H', 'Content-Type: application/json', '-d', json.dumps({'token': tok2}), 'http://127.0.0.1:9955/auth/eko'], capture_output=True, text=True).stdout)['session']
        r = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '--noproxy', '127.0.0.1', '-H', 'Authorization: Bearer ' + ses2, 'http://127.0.0.1:9955/api/cases/' + cid], capture_output=True, text=True).stdout
        check('第二個測試帳號讀不到這個企業個案（403）', r == '403', r)
        r = subprocess.run(['curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '--noproxy', '127.0.0.1', 'http://127.0.0.1:9955/api/cases/' + cid], capture_output=True, text=True).stdout
        check('未登入讀不到（401）', r == '401', r)
        # ---- 7) 保存失敗 → 顯示狀態 → 重試（連按兩次也只建立一份）----
        api = [x for x in procs if 'dev-server.mjs' in ' '.join(x.args)][0]; api.terminate(); api.wait()
        cx = br.new_context(locale='zh-TW', viewport={'width': 1100, 'height': 900}); pg = cx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        login(pg, 'second-test@example.com'); pg.fill('#p-taxid', '99999999'); pg.dispatch_event('#p-taxid', 'change'); pg.wait_for_timeout(500)
        pg.select_option('#p-respondent', index=1); pg.select_option('#p-size', 'm'); pg.check('input[name="profile.focusSet"][value="CRBM"]'); pg.click('#next-profile'); pg.wait_for_timeout(700)
        for sec in range(5):
            pg.click(f'button[data-go="assess"][data-sec="{sec}"] >> nth=-1'); pg.wait_for_timeout(400)
            for _ in range(3): pg.evaluate(FILL, {}); pg.wait_for_timeout(120)
            pg.click('#next-sec'); pg.wait_for_timeout(600)
        before = set(cases()); pg.click('#generate'); pg.wait_for_selector('text=保存失敗', timeout=15000); shot(pg, '保存失敗可重試', False)
        check('後端連不上：報告照常顯示，背景基準顯示「保存失敗」與重試', pg.query_selector('[data-eko-retry]') is not None)
        up(['node', 'backend/case-api/dev-server.mjs'], {'PORT': '9955', 'ALLOWED_ORIGINS': 'http://127.0.0.1:8766', 'ALLOWED_LOGINS': 'x', 'DATA_REPO': 'gbyhoward-star/eko-ai-data', 'DATA_TOKEN': 'test-token', 'SESSION_SECRET': 'local-test-secret',
            'GH_API': 'http://127.0.0.1:9944', 'GH_WEB': 'http://127.0.0.1:9944', 'EKO_ACCOUNT_VERIFY_URL': 'http://127.0.0.1:9966/v1/me', 'EKO_ALLOWED_EMAILS': 'howard-test@example.com,second-test@example.com'}, 9955)
        pg.click('[data-eko-retry]'); pg.wait_for_selector('text=已保存第 1 版答案', timeout=15000)
        pg.evaluate("document.querySelector('[data-eko-retry]') && document.querySelector('[data-eko-retry]').click()"); pg.wait_for_timeout(1500)
        new = sorted(set(cases()) - before); check('重試後只建立一個個案、一份第 1 版答案', len(new) == 1 and len(os.listdir(f'{DATA}/cases/{new[0]}/answers')) == 1, new)
        cx.close()
        check('頁面沒有錯誤', not errs, '；'.join(errs[:3]))
        print('   個案', cid, '｜事件 EVT-CASE-SUB_v1')
        br.close()
    print('結果：' + ('全部通過' if ok else '有失敗'))
finally:
    for p_ in procs: p_.terminate()
