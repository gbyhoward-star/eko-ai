// 本機驗收用：模擬現行 EKO 會員服務（登入、存讀進度、付費狀態）與「身分確認」端點。不是 Maggie 的實際服務。
// /v1/account/verify 是提議給 Maggie 的介面：{ token } → { status: 'ok', email }（後端用來確認 EKO 會員身分）
import http from 'node:http'; import crypto from 'node:crypto';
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
  if (u.pathname === '/v1/me') return TOK.get(tok) ? J({ entitlement: { tier: 'pro', subscription: { plan_name: '測試方案（模擬）' } } }) : J({ error: 'no session' }, 401);
  if (u.pathname === '/v1/log' || u.pathname === '/v1/where') return J({ ok: true });
  J({ error: 'not found' }, 404);
}).listen(Number(process.env.PORT || 9966), () => console.log('mock eko account ready'));
