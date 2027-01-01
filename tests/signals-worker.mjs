// 驗收用：用 workerd（Miniflare 4）執行 Worker 部署包；對外連線依網域轉到本機服務並逐筆記錄，其他網域一律擋下。
// 控制：POST /__scheduled 觸發定時收集（等同 Cron Trigger）；POST /__env 以新的變數重啟（模擬改 secret）
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs';
const { Miniflare, Response } = createRequire(process.env.MINIFLARE_FROM || import.meta.url)('miniflare');
const MAP = JSON.parse(process.env.OUT_MAP), LOG = process.env.OUT_LOG, vars = JSON.parse(process.env.VARS);
const opt = () => ({ host: '127.0.0.1', port: Number(process.env.PORT), workers: [{ name: 'eko-case-api', modules: [{ type: 'ESModule', path: 'worker.js', contents: fs.readFileSync(process.env.WORKER_JS, 'utf8') }], compatibilityDate: process.env.COMPAT || '2026-08-01', compatibilityFlags: ['global_fetch_strictly_public'], bindings: vars,
  outboundService: async (q) => { const u = new URL(q.url), p = MAP[u.hostname]; fs.appendFileSync(LOG, JSON.stringify({ m: q.method, h: u.hostname, p: u.pathname, ok: !!p }) + '\n'); if (!p) return new Response('blocked', { status: 599 });
    const hd = new Headers(q.headers); hd.set('host', u.hostname); const r = await fetch('http://127.0.0.1:' + p + u.pathname + u.search, { method: q.method, headers: hd, body: ['GET', 'HEAD'].includes(q.method) ? undefined : await q.arrayBuffer(), redirect: 'manual' });
    const rh = new Headers(r.headers); rh.delete('content-encoding'); rh.delete('content-length'); rh.delete('transfer-encoding'); return new Response([204, 301, 302, 304].includes(r.status) ? null : Buffer.from(await r.arrayBuffer()), { status: r.status, headers: rh }); } }] });
let mf = new Miniflare(opt()); await mf.ready;
http.createServer(async (q, s) => { let b = ''; for await (const c of q) b += c;
  try { if (q.url === '/__scheduled') { const w = await mf.getWorker(); const r = await w.scheduled({ cron: '17 3 */2 * *' }); s.end(JSON.stringify(r)); } else if (q.url === '/__env') { Object.assign(vars, JSON.parse(b)); await mf.setOptions(opt()); await mf.ready; s.end('{}'); } else { s.writeHead(404); s.end(); } } catch (e) { s.writeHead(500); s.end(String(e)); }
}).listen(Number(process.env.CTRL), () => console.log('ready'));
