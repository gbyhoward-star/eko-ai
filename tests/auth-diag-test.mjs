// 診斷版測試（TEST-ONLY，本機模擬）：/auth/eko 只在 Worker 日誌記錄上游狀態碼、Email 欄位是否存在、是否出現 1042、錯誤類型；
// 回給瀏覽器的內容與原版相同（沒有 diag）；紀錄與回應都不含 token、Email 值或上游回應內容。
import { handle } from '../backend/case-api/src/handler.mjs';
const TOK = 'tok-SECRET-abc123', MAIL = 'howard-test@example.com';
const env = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://eko-ai-test.pages.dev', EKO_ACCOUNT_VERIFY_URL: 'https://billing.test/v1/me', EKO_ALLOWED_EMAILS: MAIL, DATA_REPO: 'o/r', DATA_TOKEN: 'd' };
const logs = []; const L0 = console.log; console.log = (...a) => logs.push(a.join(' '));
const real = globalThis.fetch; let n = 0, fail = 0; const chk = (t, c, x) => { n++; if (!c) fail++; L0((c ? '  通過 ' : '  失敗 ') + t + (x ? '｜日誌：' + x : '')); };
async function run(upstream) {
  globalThis.fetch = async (u, o) => { if (String(u).startsWith(env.EKO_ACCOUNT_VERIFY_URL)) return upstream(o); return real(u, o); };
  logs.length = 0; const r = await handle(new Request('https://eko-case-api.test/auth/eko', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://eko-ai-test.pages.dev' }, body: JSON.stringify({ token: TOK }) }), env);
  const body = await r.text(), line = logs.find((l) => l.includes('auth_eko_upstream')) || ''; return { st: r.status, body, j: JSON.parse(body), log: line, L: line ? JSON.parse(line) : {} };
}
const clean = (x) => ![TOK, MAIL, 'Bearer', '<html>', 'stranger@'].some((w) => x.log.includes(w)) && !('diag' in x.j) && !x.body.includes('upstream');
let x = await run(() => new Response('error code: 1042', { status: 404, headers: { 'content-type': 'text/plain' } }));
chk('Cloudflare 1042 → 瀏覽器只看到原本的 401；日誌 cf_1042=true、upstream_status=404、result=401', x.st === 401 && x.L.cf_1042 === true && x.L.upstream_status === 404 && x.L.email_present === false && x.L.result === 401 && clean(x), x.log);
x = await run(() => new Response(JSON.stringify({ error: { code: 'unauthorized', message: '請先登入' } }), { status: 401 }));
chk('上游 401（token 失效）→ 401；日誌 upstream_status=401、cf_1042=false、result=401', x.st === 401 && x.L.upstream_status === 401 && x.L.cf_1042 === false && x.L.result === 401 && clean(x), x.log);
x = await run(() => new Response(JSON.stringify({ member: { email: 'stranger@example.com' }, entitlement: { tier: 'free' } }), { status: 200 }));
chk('上游 200 有 member.email、不在名單 → 403；日誌 email_present=true、email_field=member.email、result=403，不含 Email 值', x.st === 403 && x.L.upstream_status === 200 && x.L.email_field === 'member.email' && x.L.result === 403 && clean(x), x.log);
x = await run(() => new Response(JSON.stringify({ email: MAIL }), { status: 200 }));
chk('上游 200 只有頂層 email、在名單 → 200 發工作階段；日誌 email_field=email、result=200', x.st === 200 && x.L.email_field === 'email' && x.L.result === 200 && !x.log.includes(MAIL) && !x.log.includes(TOK), x.log);
x = await run(() => { throw new TypeError('network down'); });
chk('連不上上游 → 401；日誌 fetch_error=TypeError、upstream_status=null', x.st === 401 && x.L.fetch_error === 'TypeError' && x.L.upstream_status === null && clean(x), x.log);
x = await run(() => new Response('<html>' + 'x'.repeat(500) + '</html>', { status: 522 }));
chk('上游其他錯誤（522）→ 401；日誌與回應都不含上游回應內容', x.st === 401 && x.L.upstream_status === 522 && clean(x), x.log);
// Service binding：有綁定時走綁定、不走公開網址；沒通過核對仍是 401，不在名單仍是 403
const bind = (f) => { env.EKO_ACCOUNT = { fetch: async (u, o) => f(String(u), o) }; }, pub = () => { throw new Error('不應該走公開網址'); };
let seen = null; bind((u, o) => { seen = [u, o.headers.Authorization]; return new Response(JSON.stringify({ member: { email: MAIL } }), { status: 200 }); });
x = await run(pub); chk('有 Service binding → 走綁定、帶同一個 token、200；日誌 via=binding', x.st === 200 && x.L.via === 'binding' && x.L.result === 200 && seen[0] === env.EKO_ACCOUNT_VERIFY_URL && seen[1] === 'Bearer ' + TOK && !x.log.includes(TOK) && !x.log.includes(MAIL), x.log);
bind(() => new Response('{}', { status: 401 })); x = await run(pub); chk('Service binding 上游 401 → 仍是 401', x.st === 401 && x.L.upstream_status === 401 && clean(x), x.log);
bind(() => new Response(JSON.stringify({ member: { email: 'stranger@example.com' } }), { status: 200 })); x = await run(pub); chk('Service binding 但不在名單 → 仍是 403', x.st === 403 && clean(x), x.log);
delete env.EKO_ACCOUNT;
console.log = L0; L0(`\n${n} 項，失敗 ${fail}｜結果：${fail ? '有失敗' : '全部通過'}`); process.exit(fail ? 1 : 0);
