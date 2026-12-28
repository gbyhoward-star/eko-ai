// 本機驗收用的模擬引擎（不是 EKO 規則）：/v1/generate 回固定結構；/__fail?n=N 讓接下來 N 次回 503
import http from 'node:http'; import fs from 'node:fs';
let fail = 0, after = 0, calls = 0; const LOG = process.env.MOCK_LOG || '/tmp/eko-mock-calls.jsonl';
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x');
  const J = (o, st = 200) => { s.writeHead(st, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); s.end(JSON.stringify(o)); };
  if (q.method === 'OPTIONS') { s.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }); return s.end(); }
  if (u.pathname === '/__fail') { fail = Number(u.searchParams.get('n') || 1); after = Number(u.searchParams.get('after') || 0); return J({ fail, after }); }
  if (u.pathname === '/__calls') return J({ calls });
  if (u.pathname !== '/v1/generate') return J({ error: 'not found' }, 404);
  calls++; const j = JSON.parse(b || '{}'), rev = Object.keys((j.intake || {}).signals || {});
  fs.appendFileSync(LOG, JSON.stringify({ n: calls, firm: (j.profile || {}).name, signals: rev, prev: !!(j.prev && j.prev.assessment), status: after === 0 && fail > 0 ? 503 : 200 }) + '\n');
  if (after > 0) after--; else if (fail > 0) { fail--; return J({ error: 'temporarily unavailable' }, 503); }
  const cond = rev.includes('revenue') && !!j.prev;
  J({ MOCK: '模擬引擎，不是 EKO 規則', assessment: { main: { result: { decision: { type: cond ? 'conditional' : 'recommend' }, ranked: ['c1'], candidates: [{ id: 'c1', kind: 'strengthen', theme: 'CRBM' }] } } }, report: {}, ledger: {}, diff: j.prev ? { reasons: [] } : null });
}).listen(Number(process.env.PORT || 9933), () => console.log('mock engine ready'));
