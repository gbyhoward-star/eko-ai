// 本機驗收用：模擬現行 EKO 會員服務（登入、存讀進度、付費狀態）與「身分確認」端點。不是 Maggie 的實際服務。
// 後端確認身分用現有的 GET /v1/me（Bearer token → member.email），與現行頁面查付費狀態同一個端點
import http from 'node:http'; import crypto from 'node:crypto';
const FREE = String(process.env.FREE_EMAILS || '').split(',').filter(Boolean);   // 免費會員（其餘為付費）
const ACC = new Map(), TOK = new Map(), SAVE = new Map();
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x'), J = (o, st = 200) => { s.writeHead(st, Object.assign({ 'content-type': 'application/json' }, H)); s.end(JSON.stringify(o)); };
  if (q.method === 'OPTIONS') { s.writeHead(204, H); return s.end(); }
  const j = (() => { try { return JSON.parse(b || '{}'); } catch (_) { return {}; } })(), tok = j.token || (q.headers.authorization || '').replace('Bearer ', '');
  if (u.pathname === '/v1/account/enter') { const e = String(j.email || '').toLowerCase(), had = ACC.has(e); if (had && ACC.get(e) !== (j.password || '')) return J({ status: 'wrong_password' }, 401); ACC.set(e, j.password || ''); const t = 'eko-' + crypto.randomBytes(8).toString('hex'); TOK.set(t, e); return J({ status: had ? 'ok' : 'new', token: t, saved: SAVE.get(e) || null }); }
  if (u.pathname === '/v1/account/verify') { const e = TOK.get(tok); return e ? J({ status: 'ok', email: e }) : J({ status: 'no_session' }, 401); }
  if (u.pathname === '/v1/account/load') { const e = TOK.get(tok); return e ? J({ status: 'ok', saved: SAVE.get(e) || null }) : J({ status: 'no_session' }, 401); }
  if (u.pathname === '/v1/account/save') { const e = TOK.get(tok); if (!e) return J({ status: 'no_session' }, 401); SAVE.set(e, j.data); return J({ status: 'ok' }); }
  if (u.pathname.startsWith('/v1/account/')) return J({ status: 'ok' });
  if (u.pathname === '/v1/me') return TOK.get(tok) ? J({ member: { email: TOK.get(tok) }, entitlement: FREE.includes(TOK.get(tok)) ? { tier: 'free' } : { tier: 'pro', subscription: { plan_name: '測試方案（模擬）' } } }) : J({ error: 'no session' }, 401);   // 與現行金流服務同形：member.email＋entitlement
  if (u.pathname === '/v1/log' || u.pathname === '/v1/where') return J({ ok: true });
  if (u.pathname === '/v1/generate') { const r = await fetch((process.env.ENGINE || 'http://127.0.0.1:9933') + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: b }); s.writeHead(r.status, Object.assign({ 'content-type': 'application/json' }, H)); return s.end(await r.text()); }   // 本機：轉給模擬引擎
  J({ error: 'not found' }, 404);
}).listen(Number(process.env.PORT || 9966), () => console.log('mock eko account ready'));
