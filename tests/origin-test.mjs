// 驗收：個案後端的允許來源（讀 wrangler.toml 的實際設定，TEST-ONLY）。用法：node tests/origin-test.mjs [打包後的 worker.mjs]
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const root = new URL('..', import.meta.url).pathname, target = process.argv[2] ? path.resolve(process.argv[2]) : root + 'backend/case-api/src/worker.mjs';
const W = (await import(pathToFileURL(target))).default, toml = fs.readFileSync(root + 'backend/case-api/wrangler.toml', 'utf8');
const V = (k) => (toml.match(new RegExp('^' + k + ' = "(.*)"$', 'm')) || [])[1];
const env = { ALLOWED_ORIGINS: V('ALLOWED_ORIGINS'), DATA_REPO: V('DATA_REPO'), SESSION_SECRET: 'local-test-secret', DATA_TOKEN: 'x' };
let n = 0, bad = 0; const chk = (t, c) => { n++; if (!c) bad++; console.log((c ? '  通過 ' : '  失敗 ') + t); };
const hit = (o, method = 'OPTIONS', p = '/api/me') => W.fetch(new Request('https://api.test' + p, { method, headers: o ? { origin: o } : {} }), env);
for (const o of ['https://eko-ai-test.pages.dev', 'https://huhu911-hub.github.io', 'https://gbyhoward-star.github.io']) {
  const r = await hit(o); chk('允許 ' + o + '（預檢 204，只回這個來源）', r.status === 204 && r.headers.get('access-control-allow-origin') === o && /authorization/.test(r.headers.get('access-control-allow-headers')) && /POST/.test(r.headers.get('access-control-allow-methods')));
  const g = await hit(o, 'GET'); chk('允許來源未登入仍是 401，錯誤訊息讀得到', g.status === 401 && g.headers.get('access-control-allow-origin') === o);
}
for (const o of ['https://abc123.eko-ai-test.pages.dev', 'http://eko-ai-test.pages.dev', 'https://eko-ai-test.pages.dev.example.com', 'https://example.com', 'null'])
  chk('拒絕 ' + o, !(await hit(o)).headers.get('access-control-allow-origin'));
const lr = await hit('', 'GET', '/auth/login?return=' + encodeURIComponent('https://evil.example.com/')); chk('登入不會導回不允許的網址', lr.status === 400);
console.log(`${n} 項，失敗 ${bad}｜結果：${bad ? '有失敗' : '全部通過'}`); process.exit(bad ? 1 : 0);
