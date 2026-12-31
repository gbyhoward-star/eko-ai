// 本機驗收用的模擬引擎（不是 EKO 規則）：/v1/generate 回固定結構；/__fail?n=N 讓接下來 N 次回 503
import http from 'node:http'; import fs from 'node:fs';
const RT = (rating) => ({ rating, note: '模擬評等（不是 EKO 規則）', constructs: [], items: [], reasons: [] }), EV = { ip: RT('中'), compat: RT('高'), innov: RT('中'), feas: RT('中') };   // 報告「可行性評估」頁會讀這幾欄
let fail = 0, after = 0, calls = 0; const LOG = process.env.MOCK_LOG || '/tmp/eko-mock-calls.jsonl';
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x');
  const J = (o, st = 200) => { s.writeHead(st, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); s.end(JSON.stringify(o)); };
  if (q.method === 'OPTIONS') { s.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }); return s.end(); }
  if (u.pathname === '/__fail') { fail = Number(u.searchParams.get('n') || 1); after = Number(u.searchParams.get('after') || 0); return J({ fail, after }); }
  if (u.pathname === '/__calls') return J({ calls });
  if (u.pathname !== '/v1/generate') return J({ error: 'not found' }, 404);
  calls++; const j = JSON.parse(b || '{}'), rev = Object.keys((j.intake || {}).signals || {});
  const G = (j.intake || {}).goals || {}, crit = Object.values((j.intake || {}).signals || {}).map((x) => x.criteria || []);
  fs.appendFileSync(LOG, JSON.stringify({ n: calls, firm: (j.profile || {}).name, signals: rev, prev: !!(j.prev && j.prev.assessment), lastRound: G.lastRound || '', target: G.target || '', criteria: crit, keys: Object.keys(j.intake || {}), status: after === 0 && fail > 0 ? 503 : 200 }) + '\n');
  if (after > 0) after--; else if (fail > 0) { fail--; return J({ error: 'temporarily unavailable' }, 503); }
  const cond = rev.includes('revenue') && !!j.prev, nCrit = Math.max(0, ...crit.map((c) => c.length)), structural = nCrit >= 2;
  const q1 = ((j.intake || {}).answers || {}).Q1 || 0, theme = q1 >= 5 ? 'NPDBM' : 'CRBM';
  J({ MOCK: '模擬引擎，不是 EKO 規則', assessment: { main: { result: { decision: { type: cond ? 'conditional' : 'recommend', title: '模擬決策', text: '模擬依據：Q1=' + q1 + '（不是 EKO 規則）', needs: cond ? ['模擬：取得客戶書面訂閱條款'] : [] }, ranked: ['c1'], candidates: [{ id: 'c1', kind: 'strengthen', theme, eval: EV }] } } },
    report: { actions: { steps: [{ title: '模擬行動', text: '模擬：先確認主要客戶的採購條件' }] }, sw: { notes: G.lastRound === 'not_met' ? ['模擬：上一輪創新沒有達到預期成果，啟動商業模式檢視'] : [] } }, ledger: { schema: 'mock-ledger/0' },
    diff: j.prev ? { changes: [], dyn: { strategyChanged: cond && structural, conclusion: cond && structural ? '模擬：結構性判準 ' + nCrit + ' 項，策略需加上條件' : '模擬：維持原策略', reasons: rev.map((k) => ({ type: 'market', text: '模擬：新增市場訊號 ' + k + '（判準 ' + nCrit + ' 項）' })).concat(G.lastRound ? [{ type: 'enterprise', text: '模擬：創新目標或競爭優勢來源改變（lastRound=' + G.lastRound + '）' }] : []), rule: 'MOCK' } } : null });
}).listen(Number(process.env.PORT || 9933), () => console.log('mock engine ready'));
