// 本機驗收用的模擬 GitHub contents API（只實作個案流程用到的部分）；資料存放在 DATA_DIR
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const DATA = path.resolve(process.env.DATA_DIR || '/tmp/eko-data'), TOKEN = process.env.MOCK_TOKEN || 'test-token', REPO = process.env.MOCK_REPO || 'gbyhoward-star/eko-ai-data';
const PRIVATE = process.env.MOCK_PUBLIC !== '1', LOG = process.env.MOCK_GH_LOG || '/tmp/eko-mock-gh.jsonl';
fs.mkdirSync(DATA, { recursive: true }); let CUR = process.env.MOCK_LOGIN || 'gbyhoward-star'; const CODES = new Map(); let FAIL = { match: '', n: 0 };
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version', 'access-control-allow-methods': 'GET, PUT, OPTIONS' };
const sha = (b) => crypto.createHash('sha1').update(b).digest('hex');
http.createServer(async (q, s) => {
  let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x');
  const J = (o, st = 200) => { s.writeHead(st, Object.assign({ 'content-type': 'application/json' }, H)); s.end(JSON.stringify(o)); };
  if (q.method === 'OPTIONS') { s.writeHead(204, H); return s.end(); }
  fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), m: q.method, p: u.pathname }) + '\n');
  // 模擬 GitHub OAuth：/__login?as=<帳號> 設定下一次登入的帳號
  if (u.pathname === '/__login') { CUR = u.searchParams.get('as') || CUR; return J({ as: CUR }); }
  // 模擬寫入失敗：/__failput?match=/requests/&n=1 讓路徑含 match 的下 n 次 PUT 回 500（不寫入）
  if (u.pathname === '/__failput') { FAIL = { match: u.searchParams.get('match') || '', n: Number(u.searchParams.get('n') || 1) }; return J(FAIL); }
  if (u.pathname === '/login/oauth/authorize') {   // 模擬：要求 PKCE（S256），授權碼只能用一次
    if (u.searchParams.get('code_challenge_method') !== 'S256' || !u.searchParams.get('code_challenge')) return J({ error: 'pkce_required' }, 400);
    const code = 'code-' + CUR + '-' + crypto.randomBytes(6).toString('hex'); CODES.set(code, { login: CUR, ch: u.searchParams.get('code_challenge') });
    const r = new URL(u.searchParams.get('redirect_uri')); r.searchParams.set('code', code); r.searchParams.set('state', u.searchParams.get('state')); s.writeHead(302, { location: r.toString() }); return s.end(); }
  if (u.pathname === '/login/oauth/access_token') { const j = JSON.parse(b || '{}'), c = CODES.get(j.code); CODES.delete(j.code);
    if (j.client_secret !== 'oauth-secret' || !c) return J({ error: 'bad_verification_code' });
    if (!j.code_verifier || crypto.createHash('sha256').update(j.code_verifier).digest('base64url') !== c.ch) return J({ error: 'invalid_grant', error_description: 'PKCE verification failed' });
    return J({ access_token: 'u-' + c.login, token_type: 'bearer' }); }
  if (u.pathname === '/user') { const t = (q.headers.authorization || '').replace('Bearer ', ''); return t.startsWith('u-') ? J({ login: t.slice(2) }) : J({ message: 'Bad credentials' }, 401); }
  if (q.headers.authorization !== 'Bearer ' + TOKEN) return J({ message: 'Bad credentials' }, 401);
  const pre = '/repos/' + REPO; if (!u.pathname.startsWith(pre)) return J({ message: 'Not Found' }, 404);
  const rest = decodeURIComponent(u.pathname.slice(pre.length));
  if (rest === '' || rest === '/') return J({ full_name: REPO, private: PRIVATE, permissions: { push: true, pull: true } });
  const bl = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest); if (bl) { const hit = fs.readdirSync(DATA, { recursive: true }).map((n) => path.join(DATA, n)).find((n) => fs.statSync(n).isFile() && sha(fs.readFileSync(n)) === bl[1]); if (!hit) return J({ message: 'Not Found' }, 404); s.writeHead(200, H); return s.end(fs.readFileSync(hit)); }
  if (!rest.startsWith('/contents')) return J({ message: 'Not Found' }, 404);
  const rel = rest.replace(/^\/contents\/?/, ''); if (rel.includes('..')) return J({ message: 'bad path' }, 400);
  const f = path.join(DATA, rel);
  if (q.method === 'GET') {
    if (!fs.existsSync(f)) return J({ message: 'Not Found' }, 404);
    if (fs.statSync(f).isDirectory()) return J(fs.readdirSync(f).map((n) => ({ name: n, path: rel + '/' + n, type: fs.statSync(path.join(f, n)).isDirectory() ? 'dir' : 'file' })));
    const buf = fs.readFileSync(f);
    if ((q.headers.accept || '').includes('raw')) { s.writeHead(200, Object.assign({ 'content-type': 'application/octet-stream' }, H)); return s.end(buf); }
    return J({ type: 'file', name: path.basename(f), path: rel, sha: sha(buf), size: buf.length, encoding: buf.length > 1048576 ? 'none' : 'base64', content: buf.length > 1048576 ? '' : buf.toString('base64') });   // 超過 1 MB 不附內容，與 GitHub 相同
  }
  if (q.method === 'PUT') {
    if (FAIL.n > 0 && ('/' + rel).includes(FAIL.match)) { FAIL.n--; return J({ message: 'simulated write failure' }, 500); }
    const j = JSON.parse(b || '{}'); if (fs.existsSync(f) && !j.sha) return J({ message: 'sha wasn\'t supplied' }, 422);
    if (j.sha && (!fs.existsSync(f) || sha(fs.readFileSync(f)) !== j.sha)) return J({ message: rel + ' does not match ' + j.sha }, 409);   // 與 GitHub 相同：版本不符就拒絕
    fs.mkdirSync(path.dirname(f), { recursive: true }); const buf = Buffer.from(j.content || '', 'base64'); fs.writeFileSync(f, buf);
    return J({ content: { path: rel, sha: sha(buf) }, commit: { message: j.message } }, 201);
  }
  J({ message: 'method not allowed' }, 405);
}).listen(Number(process.env.PORT || 9944), () => console.log('mock github ready', DATA));
