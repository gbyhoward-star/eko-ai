#!/usr/bin/env python3
"""A 驗收（前端）：同一家虛構企業跑三次——基準、改一項條件、缺關鍵證據。預設為測試替身；加 --live 走 EKO 測試規則服務。"""
import asyncio, json, sys
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'http://127.0.0.1:8799/'
LIVE = '--live' in sys.argv; URL = BASE + ('?engine=live' if LIVE else ''); OUT = '/home/claude/eko-a/runs/'
async def to_bridge(pg):
    await pg.click('[data-go="profile"]') if await pg.locator('[data-go="profile"]').count() else None
    for g in ['s0', 's1', 's2', 's3', 's4', 'bridge']: await pg.click(f'[data-go="{g}"] >> nth=-1'); await pg.wait_for_timeout(150)
async def setv(pg, sel, v):
    await pg.fill(sel, v) if await pg.evaluate(f"document.querySelector('{sel}').tagName") == 'INPUT' else await pg.select_option(sel, v); await pg.dispatch_event(sel, 'change'); await pg.wait_for_timeout(100)
async def gen(pg, tag):
    await pg.click('[data-act="gen"]'); await pg.wait_for_timeout(1500)
    R = {}
    for t in ['sum', 'bridge']:
        await pg.click(f'[data-tab="{t}"]'); await pg.wait_for_timeout(200); R[t] = await pg.inner_text('#app')
    await pg.click('[data-tab="sum"]'); await pg.wait_for_timeout(200); await pg.screenshot(path=OUT + tag + '.png', full_page=True)
    open(OUT + tag + '.txt', 'w').write(R['sum'] + '\n\n----- Bridge -----\n' + R['bridge']); return R
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/opt/pw-browsers/chromium-1243/chrome-linux64/chrome')
        pg = await b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(800); await pg.click('[data-act="sample"]'); await pg.wait_for_timeout(500)
        await setv(pg, '#p-big', 'yes')
        for g in ['s0', 's1', 's2', 's3', 's4', 'bridge']: await pg.click(f'[data-go="{g}"] >> nth=-1'); await pg.wait_for_timeout(150)
        await setv(pg, '#r-on', 'yes')
        for s, v in [('#r-pct', '50'), ('#r-date', '2028-12-31'), ('#w-kwh', '4200000'), ('#w-ppa', '1100000'), ('#w-rec', '1100000')]: await setv(pg, s, v)
        await setv(pg, '#w-from', 'same')
        r1 = await gen(pg, '1_基準')
        await pg.click('[data-go="profile"]'); await pg.click('[data-go="s0"] >> nth=-1'); await pg.wait_for_timeout(150); await pg.check('input[name="a-Q1"][value="5"]'); await pg.wait_for_timeout(100)
        for g in ['s1', 's2', 's3', 's4', 'bridge']: await pg.click(f'[data-go="{g}"] >> nth=-1'); await pg.wait_for_timeout(150)
        r2 = await gen(pg, '2_改一項_Q1新產品頻率')
        await pg.click('[data-go="profile"]'); await to_bridge(pg); await setv(pg, '#w-kwh', ''); await setv(pg, '#w-ppa', ''); await setv(pg, '#w-rec', ''); r3 = await gen(pg, '3_缺關鍵證據')
        for t, r in [('1', r1), ('2', r2), ('3', r3)]:
            s = r['sum']; i = s.find('第一個行動'); print('== 第', t, '次'); print('  ', s[s.find('｜商模策略報告') - 12: s.find('｜商模策略報告') + 8].strip()); print('  ', s[i: i + 160].replace('\n', ' ')); j = s.find('跟上一版比') if '跟上一版比' in s else s.find('這是這家企業'); print('  ', s[j: j + 150].replace('\n', ' '))
        print('errs', errs, 'scrollWidth', await pg.evaluate('document.documentElement.scrollWidth')); await b.close()
asyncio.run(main())
