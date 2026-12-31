// 驗收用：本機 HTTPS 分流（依 Host 轉到本機服務，保留 Origin／狀態碼／標頭），讓瀏覽器以真實網域名稱開頁並自行執行 CORS。
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs';
const M = JSON.parse(process.env.EDGE_MAP);
https.createServer({ key: fs.readFileSync(process.env.EDGE_KEY), cert: fs.readFileSync(process.env.EDGE_CERT) }, (q, s) => {
  const port = M[(q.headers.host || '').split(':')[0]]; if (!port) { s.writeHead(502); return s.end('no route'); }
  const r = http.request({ host: '127.0.0.1', port, method: q.method, path: q.url, headers: q.headers }, (x) => { s.writeHead(x.statusCode, x.headers); x.pipe(s); });
  r.on('error', () => { s.writeHead(502); s.end('upstream'); }); q.pipe(r);
}).listen(Number(process.env.PORT), () => console.log('edge ready'));
