// 診斷 patch 測試（TEST-ONLY）：/auth/eko 只記錄上游狀態碼、是否取得 Email、是否出現 1042；紀錄與回應不含 token、Email 值或回應內容
import { handle } from '../backend/case-api/src/handler.mjs';
const TOK = 'tok-SECRET-abc123', MAIL = 'howard-test@example.com';
const env = { SESSION_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://eko-ai-test.pages.dev', EKO_ACCOUNT_VERIFY_URL: 'https://billing.test/v1/me', EKO_ALLOWED_EMAILS: MAIL, DATA_REPO: 'o/r', DATA_TOKEN: 'd' };
const logs = []; const L0 = console.log; console.log = (...a) => logs.push(a.join(' '));
const real = globalThis.fetch; let n = 0, fail = 0; const chk = (t, c) => { n++; if (!c) fail++; L0((c ? '  通過 ' : '  失敗 ') + t); };
async function run(upstream) {
  globalThis.fetch = async (u, o) => { if (String(u).startsWith(env.EKO_ACCOUNT_VERIFY_URL)) return upstream(o); return real(u, o); };
  logs.length = 0; const r = await handle(new Request('https://eko-case-api.test/auth/eko', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://eko-ai-test.pages.dev' }, body: JSON.stringify({ token: TOK }) }), env);
  const body = await r.text(); return { st: r.status, body, j: JSON.parse(body), log: logs.find((l) => l.includes('auth_eko_upstream')) || '' };
}
const clean = (x) => !x.log.includes(TOK) && !x.log.includes(MAIL) && !x.log.includes('Bearer') && !(x.j.diag && JSON.stringify(x.j.diag).includes(MAIL));
let x = await run(() => new Response('error code: 1042', { status: 404, headers: { 'content-type': 'text/plain' } }));
chk('上游回 1042 → 401；紀錄 upstream_status=404、cf_1042=true、email_present=false', x.st === 401 && /"upstream_status":404/.test(x.log) && /"cf_1042":true/.test(x.log) && /"email_present":false/.test(x.log) && x.j.diag.cf_1042 === true);
chk('1042：紀錄與回應都不含 token、Email', clean(x));
x = await run(() => new Response(JSON.stringify({ error: { code: 'unauthorized', message: '請先登入' } }), { status: 401 }));
chk('token 失效（上游 401）→ 401；cf_1042=false、upstream_status=401', x.st === 401 && x.j.diag.upstream_status === 401 && x.j.diag.cf_1042 === false && clean(x));
x = await run(() => new Response(JSON.stringify({ member: { email: MAIL }, entitlement: { tier: 'free' } }), { status: 200 }));
chk('上游 200 有 member.email → 200 發工作階段；紀錄 email_present=true、email_field=member.email，不含 Email 值', x.st === 200 && /"email_present":true/.test(x.log) && /"email_field":"member.email"/.test(x.log) && !x.log.includes(MAIL) && !x.log.includes(TOK));
x = await run(() => new Response(JSON.stringify({ email: 'stranger@example.com' }), { status: 200 }));
chk('上游 200 只有頂層 email、不在名單 → 403（名單判斷不變），紀錄 email_field=email', x.st === 403 && /"email_field":"email"/.test(x.log) && !x.log.includes('stranger@'));
x = await run(() => { throw new TypeError('network down'); });
chk('連不上上游 → 401；紀錄 fetch_error=TypeError、upstream_status=null', x.st === 401 && x.j.diag.fetch_error === 'TypeError' && x.j.diag.upstream_status === null && clean(x));
x = await run(() => new Response('<html>' + 'x'.repeat(500) + '</html>', { status: 522 }));
chk('紀錄不含上游回應內容', x.st === 401 && !x.log.includes('<html>') && !JSON.stringify(x.j).includes('<html>'));
console.log = L0; L0(`\n${n} 項，失敗 ${fail}｜結果：${fail ? '有失敗' : '全部通過'}`); process.exit(fail ? 1 : 0);
