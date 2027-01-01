// 本機執行同一份 handle()（驗收用）。環境變數同 wrangler.toml／secrets。
import http from 'node:http'; import { handle } from './src/handler.mjs';
const env = Object.fromEntries(['ALLOWED_ORIGINS', 'ALLOWED_LOGINS', 'DATA_REPO', 'DATA_TOKEN', 'SESSION_SECRET', 'GH_OAUTH_ID', 'GH_OAUTH_SECRET', 'GH_API', 'GH_WEB', 'EKO_ACCOUNT_VERIFY_URL', 'EKO_ALLOWED_EMAILS', 'EKO_ADMIN_EMAILS', 'SIGNAL_APPROVED_HOSTS'].map((k) => [k, process.env[k]]));
const port = Number(process.env.PORT || 9955);
http.createServer(async (q, s) => {
  let b = []; for await (const c of q) b.push(c); const body = Buffer.concat(b);
  const req = new Request('http://127.0.0.1:' + port + q.url, { method: q.method, headers: q.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(q.method) ? undefined : body });
  const r = await handle(req, env); s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log('case api ready', port));
