// 本機驗收用的模擬 GitHub contents API（只實作個案流程用到的部分）；資料存放在 DATA_DIR
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const DATA = path.resolve(process.env.DATA_DIR || '/tmp/eko-data'), TOKEN = process.env.MOCK_TOKEN || 'test-token', REPO = process.env.MOCK_REPO || 'gbyhoward-star/eko-ai-data';
const PRIVATE = process.env.MOCK_PUBLIC !== '1', LOG = process.env.MOCK_GH_LOG || '/tmp/eko-mock-gh.jsonl';
fs.mkdirSync(DATA, { recursive: true });
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version', 'access-control-allow-methods': 'GET, PUT, OPTIONS' };
const sha = (b) => crypto.createHash('sha1').update(b).digest('hex');
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x');
  const J = (o, st = 200) => { s.writeHead(st, Object.assign({ 'content-type': 'application/json' }, H)); s.end(JSON.stringify(o)); };
  if (q.method === 'OPTIONS') { s.writeHead(204, H); return s.end(); }
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), m: q.method, p: u.pathname }) + '\n');
  if (q.headers.authorization !== 'Bearer ' + TOKEN) return J({ message: 'Bad credentials' }, 401);
  const pre = '/repos/' + REPO; if (!u.pathname.startsWith(pre)) return J({ message: 'Not Found' }, 404);
  const rest = decodeURIComponent(u.pathname.slice(pre.length));
  if (rest === '' || rest === '/') return J({ full_name: REPO, private: PRIVATE, permissions: { push: true, pull: true } });
  if (!rest.startsWith('/contents')) return J({ message: 'Not Found' }, 404);
  const rel = rest.replace(/^\/contents\/?/, ''); if (rel.includes('..')) return J({ message: 'bad path' }, 400);
  const f = path.join(DATA, rel);
  if (q.method === 'GET') {
    if (!fs.existsSync(f)) return J({ message: 'Not Found' }, 404);
    if (fs.statSync(f).isDirectory()) return J(fs.readdirSync(f).map((n) => ({ name: n, path: rel + '/' + n, type: fs.statSync(path.join(f, n)).isDirectory() ? 'dir' : 'file' })));
    const buf = fs.readFileSync(f);
    if ((q.headers.accept || '').includes('raw')) { s.writeHead(200, Object.assign({ 'content-type': 'application/octet-stream' }, H)); return s.end(buf); }
    return J({ type: 'file', name: path.basename(f), path: rel, sha: sha(buf), size: buf.length, encoding: 'base64', content: buf.toString('base64') });
  }
  if (q.method === 'PUT') {
    const j = JSON.parse(b || '{}'); if (fs.existsSync(f) && !j.sha) return J({ message: 'sha wasn\'t supplied' }, 422);
    fs.mkdirSync(path.dirname(f), { recursive: true }); const buf = Buffer.from(j.content || '', 'base64'); fs.writeFileSync(f, buf);
    return J({ content: { path: rel, sha: sha(buf) }, commit: { message: j.message } }, 201);
  }
  J({ message: 'method not allowed' }, 405);
}).listen(Number(process.env.PORT || 9944), () => console.log('mock github ready', DATA));
