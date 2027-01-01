// EKO 個案 API（後端，TEST-ONLY）：公開頁面以短期登入工作階段呼叫；後端驗證個案權限後讀寫私有資料 repo。
// 部署：Cloudflare Workers（src/worker.mjs）；本機：dev-server.mjs。同一份 handle()，只用 Web 標準 API。
// 登入：GitHub OAuth（只允許 ALLOWED_LOGINS）→ 後端簽發 2 小時的工作階段（HMAC），頁面只放在記憶體。
// 資料：私有 repo（DATA_REPO）經 GitHub contents API，憑證 DATA_TOKEN 只在後端。個案擁有者＝建立者，其他人一律 403。
import CORE from '../../../case-core.js';
import FB from '../../../feedback-core.js';
import TPLF from '../../../data/event-templates.json' with { type: 'json' };
import { signalsApi } from './signals.mjs';
const TPL = TPLF.templates, SESSION_TTL = 2 * 3600, ID_RE = /^EKO-C-[0-9A-Za-z-]{6,40}$/;
const te = new TextEncoder(), td = new TextDecoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ub64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const b64 = (t) => { const u = te.encode(t); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
async function hmac(env, data) { const k = await crypto.subtle.importKey('raw', te.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return b64u(await crypto.subtle.sign('HMAC', k, te.encode(data))); }
async function seal(env, obj) { const p = b64u(te.encode(JSON.stringify(obj))); return p + '.' + (await hmac(env, p)); }
async function open(env, tok) {
  if (!tok || tok.split('.').length !== 2) return null; const [p, sig] = tok.split('.');
  if ((await hmac(env, p)) !== sig) return null; let o; try { o = JSON.parse(td.decode(ub64u(p))); } catch (_) { return null; }
  return o.exp > Date.now() / 1000 ? o : null;
}
const rnd = () => b64u(crypto.getRandomValues(new Uint8Array(24)));
const sha256u = async (t) => b64u(await crypto.subtle.digest('SHA-256', te.encode(t)));
const CK = 'eko_login';
const cookie = (u, val, age) => CK + '=' + val + '; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=' + age + (u.protocol === 'https:' ? '; Secure' : '');
const readCookie = (req) => { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + CK + '=([^;]*)')); return m ? m[1] : ''; };
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
function cors(env, req) {
  const o = req.headers.get('origin') || '', ok = list(env.ALLOWED_ORIGINS).includes(o);
  return ok ? { 'access-control-allow-origin': o, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-max-age': '600', vary: 'origin' } : { vary: 'origin' };
}
const J = (h, o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, h) });
const allowedReturn = (env, r) => { try { const u = new URL(r); return list(env.ALLOWED_ORIGINS).includes(u.origin) && !u.username && !u.password; } catch (_) { return false; } };

// ---------- 私有資料 repo（GitHub contents API，憑證只在後端） ----------
function repo(env) {
  const base = (env.GH_API || 'https://api.github.com') + '/repos/' + env.DATA_REPO + '/contents/';
  const H = (raw) => ({ Authorization: 'Bearer ' + env.DATA_TOKEN, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'eko-case-api' });
  return {
    async read(p) { const r = await fetch(base + p, { headers: H(true) }); if (r.status === 404) return null; if (!r.ok) throw new Error('資料讀取失敗 HTTP ' + r.status); return JSON.parse(await r.text()); },
    async list(p) { const r = await fetch(base + p, { headers: H(false) }); if (r.status === 404) return []; if (!r.ok) throw new Error('資料讀取失敗 HTTP ' + r.status); const j = await r.json(); return Array.isArray(j) ? j : []; },
    async create(p, obj, msg) { const r = await fetch(base + p, { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, H(false)), body: JSON.stringify({ message: msg, content: b64(JSON.stringify(obj, null, 1) + '\n') }) });
      if (r.status === 422) throw Object.assign(new Error('檔案已存在'), { code: 409 }); if (!r.ok) throw new Error('資料寫入失敗 HTTP ' + r.status); }
  };
}
const revsOf = (ls) => ls.map((f) => (f.name.match(/^r(\d+)\.json$/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const newId = () => { const d = new Date(Date.now() + 8 * 3600e3), p = (n) => String(n).padStart(2, '0'); return 'EKO-C-' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + '-' + p(d.getUTCHours()) + p(d.getUTCMinutes()) + '-' + Math.random().toString(16).slice(2, 6).toUpperCase(); };
function cleanSt(st) {   // 只收問卷欄位；引擎輸入由後端用 case-core.js 重組，不採用頁面送來的 intake
  const s = st || {}, o = { profile: {}, goals: {}, answers: {}, facts: {}, req: {}, power: {} };
  for (const k of ['name', 'industry', 'region', 'size', 'bigCust', 'focus']) o.profile[k] = String((s.profile || {})[k] || '').slice(0, 80);
  o.goals = { ipPrimary: String((s.goals || {}).ipPrimary || '').slice(0, 20), horizon: String((s.goals || {}).horizon || '').slice(0, 10), sca: [].concat((s.goals || {}).sca || []).map(String).slice(0, 10) };
  for (const [k, v] of Object.entries(s.answers || {})) if (/^Q([1-9]|[12]\d|3[0-7])$/.test(k) && Number.isInteger(v) && v >= 1 && v <= 7) o.answers[k] = v;
  for (const [k, v] of Object.entries(s.facts || {})) if (/^Q\d{1,2}$/.test(k) && Array.isArray(v)) o.facts[k] = v.filter(Number.isInteger).slice(0, 10);
  for (const k of ['on', 'pct', 'date', 'text']) o.req[k] = String((s.req || {})[k] || '').slice(0, 200);
  for (const k of ['kwh', 'self', 'ppa', 'rec', 'recFrom']) o.power[k] = String((s.power || {})[k] || '').slice(0, 40);
  return o;
}
function cleanIntake(it) {   // 現行 EKO 頁面送出的引擎輸入（pwEngine 後）：只做大小、型別與欄位檢查，不改內容（與頁面報告同一份輸入）
  if (!it || typeof it !== 'object' || Array.isArray(it)) return null; const t = JSON.stringify(it); if (t.length > 300000) return null;
  const o = JSON.parse(t); delete o.eko_alerts; delete o.eko_case; delete o.contact; delete o.consent;
  if (!o.profile || typeof o.profile !== 'object' || !o.answers || typeof o.answers !== 'object') return null; return o;
}
const pageMeta = (p) => p && typeof p === 'object' ? { at: String(p.at || '').slice(0, 40), inputs_hash: String(p.inputs_hash || '').slice(0, 128), direction: String(p.direction || '').slice(0, 120), version: String(p.version || '').slice(0, 40) } : null;
async function answerDoc(body, id, rev, me) {
  const at = new Date().toISOString();
  if (body && body.intake) { const it = cleanIntake(body.intake); if (!it) return { err: '引擎輸入格式不符' }; const miss = []; if (!it.profile.name) miss.push('公司名稱'); if (!it.profile.industry) miss.push('產業'); if (miss.length) return { err: '還需要：' + miss.join('、') };
    return { name: it.profile.name, doc: { case_id: id, rev, submitted_at: at, by: me, source: 'eko-page', st: null, intake: it, page: pageMeta(body.page), note: '虛構測試資料（TEST-ONLY）' } }; }
  const st = cleanSt(body && body.st), miss = validSt(st); if (miss.length) return { err: '還需要：' + miss.join('、') };
  return { name: st.profile.name, doc: { case_id: id, rev, submitted_at: at, by: me, source: 'eko-ai-test', st, intake: CORE.intakeOf(st), note: '虛構測試資料（TEST-ONLY）' } };
}
function validSt(o) { const miss = []; if (!o.profile.name) miss.push('公司名稱'); if (!o.profile.industry) miss.push('產業'); if (!o.profile.focus) miss.push('主要競爭方式'); if (!o.goals.ipPrimary) miss.push('最優先的創新成果'); return miss; }

async function ledgerOf(R, id) {   // 同一個案的回饋紀錄，依入帳順序
  const fs = (await R.list('cases/' + id + '/feedback')).filter((f) => f.name.endsWith('.json'));
  const L = (await Promise.all(fs.map((f) => R.read('cases/' + id + '/feedback/' + f.name)))).filter(Boolean);
  return L.sort((a, b) => (a.seq - b.seq) || String(a.recorded_at).localeCompare(String(b.recorded_at)));
}

const fieldsByEvent = (ledger, state) => Object.fromEntries([...new Set((state.reevals || []).map((x) => (x.event && x.event.key ? x.event.key : x.event)).concat(ledger.map((x) => x.event_key)))].map((k) => [k, FB.engineFields(ledger, k)]));
// 回饋入帳後的重評排程：可判定 lastRound 的成果、或核對通過的判準證據才排。檔名由入帳時間與回饋編號決定，同一筆只會有一個請求；
// 已有請求（不論處理狀態）就不再排，所以重送可以補排遺漏的一次，但不會重複重評。
async function enqueueFeedback(R, id, rec, ledger) {
  const ef = FB.engineFields(ledger, rec.event_key, rec.id), use = ef.used.find((u) => u.id === rec.id) || null, excluded = ef.excluded.find((x) => x.id === rec.id) || null;
  if (!use || !['outcome', 'evidence'].includes(rec.kind)) return { use, excluded, needed: false, created: false };
  const same = (n) => n.replace(/^\d+-FB-/, '') === rec.id + '.json' && /^\d+-FB-/.test(n);
  if ((await R.list('cases/' + id + '/requests')).some((f) => same(f.name))) return { use, excluded, needed: true, created: false };
  try { await R.create('cases/' + id + '/requests/' + Date.parse(rec.recorded_at) + '-FB-' + rec.id + '.json', { case_id: id, type: 'feedback', feedback_id: rec.id, event_key: rec.event_key, submitted_at: rec.recorded_at, queued_at: new Date().toISOString(), by: rec.by }, id + '：回饋 ' + rec.id + ' 排入重評'); }
  catch (e) { if (e.code === 409) return { use, excluded, needed: true, created: false }; throw Object.assign(new Error('回饋 ' + rec.id + ' 已入帳，但排入重評失敗；請重送同一筆（不會重複入帳）'), { queue: true }); }
  return { use, excluded, needed: true, created: true };
}

export async function handle(req, env) {
  const u = new URL(req.url), h = cors(env, req), R = repo(env);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (!env.SESSION_SECRET) return J(h, { error: '後端尚未設定完成（缺 SESSION_SECRET）' }, 503);
  try {
    // ---- 登入（GitHub OAuth）----
    if (u.pathname === '/auth/login') {
      const ret = u.searchParams.get('return') || ''; if (!allowedReturn(env, ret)) return J(h, { error: '不允許的返回網址' }, 400);
      if (!env.GH_OAUTH_ID || !env.GH_OAUTH_SECRET) return J(h, { error: 'GitHub 登入未開通；請用 EKO 會員登入' }, 501);
      // state 綁定發起登入的瀏覽器：隨機 nonce 與 PKCE verifier 只放在後端網域的 HttpOnly cookie；state 只帶 nonce 的雜湊
      const nonce = rnd(), verifier = rnd() + rnd(), exp = Math.floor(Date.now() / 1000) + 600;
      const state = await seal(env, { r: ret, exp, k: 'state', nh: await sha256u(nonce) });
      const a = new URL((env.GH_WEB || 'https://github.com') + '/login/oauth/authorize');
      for (const [k, v] of [['client_id', env.GH_OAUTH_ID], ['state', state], ['allow_signup', 'false'], ['scope', ''], ['redirect_uri', u.origin + '/auth/callback'], ['code_challenge', await sha256u(verifier)], ['code_challenge_method', 'S256']]) a.searchParams.set(k, v);
      return new Response(null, { status: 302, headers: { location: a.toString(), 'cache-control': 'no-store', 'set-cookie': cookie(u, await seal(env, { n: nonce, v: verifier, exp, k: 'login' }), 600) } });
    }
    if (u.pathname === '/auth/callback') {
      const clear = cookie(u, '', 0);   // 回呼一律清除 cookie：同一個 state 不能再用第二次
      const fail = (msg, st = 400) => new Response(JSON.stringify({ error: msg }), { status: st, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'set-cookie': clear } });
      const st = await open(env, u.searchParams.get('state')), ck = await open(env, readCookie(req));
      if (!st || st.k !== 'state' || !allowedReturn(env, st.r)) return fail('登入狀態無效或已逾時，請回首頁重新登入');
      if (!ck || ck.k !== 'login' || (await sha256u(ck.n)) !== st.nh) return fail('登入狀態與這個瀏覽器不符（或已使用過），請回首頁重新登入');
      const code = u.searchParams.get('code'); if (!code) return fail('GitHub 沒有回傳授權碼');
      const tr = await fetch((env.GH_WEB || 'https://github.com') + '/login/oauth/access_token', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: env.GH_OAUTH_ID, client_secret: env.GH_OAUTH_SECRET, code, redirect_uri: u.origin + '/auth/callback', code_verifier: ck.v }) });
      const tj = await tr.json().catch(() => ({})); if (!tj.access_token) return fail('GitHub 登入失敗', 401);
      const ur = await fetch((env.GH_API || 'https://api.github.com') + '/user', { headers: { Authorization: 'Bearer ' + tj.access_token, Accept: 'application/vnd.github+json', 'User-Agent': 'eko-case-api' } });
      const uj = await ur.json().catch(() => ({})), login = String(uj.login || '').toLowerCase();   // GitHub 使用者 token 只用來確認身分，不保存
      const back = new URL(st.r);
      if (!login || !list(env.ALLOWED_LOGINS).map((x) => x.toLowerCase()).includes(login)) back.hash = 'login_error=' + encodeURIComponent('此帳號沒有測試權限');
      else back.hash = 's=' + (await seal(env, { l: login, exp: Math.floor(Date.now() / 1000) + SESSION_TTL, k: 'session' }));
      return new Response(null, { status: 302, headers: { location: back.toString(), 'cache-control': 'no-store', 'set-cookie': clear } });
    }
    if (u.pathname === '/auth/eko' && req.method === 'POST') {
      // 沿用現行 EKO 會員登入：頁面送來 EKO 會員 token，後端向 EKO 金流服務 /v1/me 確認身分（EKO_ACCOUNT_VERIFY_URL），通過才發本後端的短期工作階段
      if (!env.EKO_ACCOUNT_VERIFY_URL) return J(h, { error: 'EKO 會員登入尚未開通（缺 EKO_ACCOUNT_VERIFY_URL）' }, 501);
      const b = await req.json().catch(() => null), tok = String((b && b.token) || ''); if (!tok || tok.length > 4096) return J(h, { error: '缺少 EKO 會員登入' }, 400);
      // 現有介面：EKO 金流服務 GET /v1/me（Authorization: Bearer <EKO 會員 token>）回 { member: { email }, entitlement }，與現行頁面查付費狀態同一個端點
      // 診斷（TEST-ONLY，待審查）：只在 Worker 日誌記錄上游狀態碼、Email 欄位是否存在、是否出現 Cloudflare 1042、錯誤類型；不回傳給瀏覽器，不記錄 token、Email 值或回應內容
      const cfFlags = (globalThis.Cloudflare && globalThis.Cloudflare.compatibilityFlags) || null;   // 執行環境實際生效的相容性旗標（不靠後台畫面判斷）
      const svc = env.EKO_ACCOUNT && typeof env.EKO_ACCOUNT.fetch === 'function' ? env.EKO_ACCOUNT : null;   // 有設 Service binding（EKO_ACCOUNT → eko-billing-test）就直接呼叫，不經公開網址，不需要 global_fetch_strictly_public；沒設則照原本方式
      const D = { diag: 'diag-3', via: svc ? 'binding' : 'fetch', flag_strictly_public: cfFlags ? cfFlags.global_fetch_strictly_public === true : null, upstream_status: null, email_present: false, email_field: null, cf_1042: false, fetch_error: null };
      let vj = null; try { const vq = { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } }, vr = svc ? await svc.fetch(env.EKO_ACCOUNT_VERIFY_URL, vq) : await fetch(env.EKO_ACCOUNT_VERIFY_URL, vq); D.upstream_status = vr.status;
        const t = await vr.text(); D.cf_1042 = /error code:\s*1042/i.test(t.slice(0, 300)); if (vr.ok) { try { vj = JSON.parse(t); } catch (_) { vj = null; } } } catch (e) { vj = null; D.fetch_error = (e && e.name) || 'Error'; }
      const email = String((vj && ((vj.member && vj.member.email) || vj.email)) || '').toLowerCase();
      D.email_present = !!email; D.email_field = !email ? null : vj.member && vj.member.email ? 'member.email' : 'email';
      const allowed = !!email && list(env.EKO_ALLOWED_EMAILS).map((x) => x.toLowerCase()).includes(email);
      console.log(JSON.stringify(Object.assign({ event: 'auth_eko_upstream', at: new Date().toISOString() }, D, { result: !email ? 401 : allowed ? 200 : 403 })));   // 只寫進 Worker 日誌（帳號成員才看得到），不回傳給瀏覽器
      if (!email) return J(h, { error: 'EKO 會員登入無效或已逾時，請重新登入' }, 401);
      if (!list(env.EKO_ALLOWED_EMAILS).map((x) => x.toLowerCase()).includes(email)) return J(h, { error: '此 EKO 帳號沒有測試權限' }, 403);
      const exp = Math.floor(Date.now() / 1000) + SESSION_TTL; return J(h, { session: await seal(env, { l: 'eko:' + email, exp, k: 'session' }), login: email, exp });
    }
    if (!u.pathname.startsWith('/api/')) return J(h, { error: 'not found' }, 404);
    const ses = await open(env, (req.headers.get('authorization') || '').replace(/^Bearer /, ''));
    if (!ses || ses.k !== 'session') return J(h, { error: '尚未登入或工作階段已逾時' }, 401);
    const me = ses.l, body = req.method === 'POST' ? await req.json().catch(() => null) : null;
    if (u.pathname === '/api/me') return J(h, { login: me, exp: ses.exp });
    if (/^\/api\/admin(\/|$)/.test(u.pathname)) {   // 管理員 API：全部路徑先過 signalsApi 內的同一道管理員檢查（未知路徑也先回 403）
      const [st, o] = await signalsApi(u.pathname.startsWith('/api/admin/signals') ? u.pathname : '/api/admin/signals/?', req.method, body, me, env); return J(h, o, st); }
    if (u.pathname === '/api/templates') return J(h, { templates: TPL.map((t) => ({ id: t.id, title: t.title, summary: t.summary, scope: t.scope, evidence_status: t.evidence_status, source: t.source })) });
    if (u.pathname === '/api/cases' && req.method === 'GET') {
      const ds = (await R.list('cases')).filter((x) => x.type === 'dir' && ID_RE.test(x.name)).map((x) => x.name).sort().reverse().slice(0, 40), mine = [];
      for (const id of ds) { const o = await R.read('cases/' + id + '/owner.json'); if (o && o.owner === me) mine.push({ id, created_at: o.created_at, name: o.name }); if (mine.length >= 12) break; }
      return J(h, { cases: mine });
    }
    if (u.pathname === '/api/cases' && req.method === 'POST') {
      const idem = String((body && body.idem) || '').slice(0, 80);
      if (idem) {   // 同一版重試：已建立過就回傳同一個個案（不重複建立基準）
        const ds = (await R.list('cases')).filter((x) => x.type === 'dir' && ID_RE.test(x.name)).map((x) => x.name).sort().reverse().slice(0, 40);
        for (const d of ds) { const o = await R.read('cases/' + d + '/owner.json'); if (o && o.owner === me && o.idem === idem) return J(h, { id: d, rev: 1, existing: true }, 200); } }
      const id = newId(), A = await answerDoc(body, id, 1, me); if (A.err) return J(h, { error: A.err }, 400); A.doc.idem = idem || null;
      await R.create('cases/' + id + '/owner.json', { case_id: id, owner: me, created_at: A.doc.submitted_at, name: A.name, idem: idem || null }, id + '：建立個案');
      await R.create('cases/' + id + '/answers/r1.json', A.doc, id + '：第 1 版答案');
      return J(h, { id, rev: 1 }, 201);
    }
    const m = u.pathname.match(/^\/api\/cases\/([^/]+)(\/answers|\/events|\/feedback|\/baseline\/(\d+)|\/reeval\/([A-Za-z0-9_#:-]{3,100}))?$/); if (!m || !ID_RE.test(m[1])) return J(h, { error: 'not found' }, 404);
    const id = m[1], own = await R.read('cases/' + id + '/owner.json');
    if (!own) return J(h, { error: '找不到個案' }, 404); if (own.owner !== me) return J(h, { error: '沒有這個個案的權限' }, 403);
    if (!m[2] && req.method === 'GET') {
      const [state, ans, rqs] = await Promise.all([R.read('cases/' + id + '/state.json'), R.list('cases/' + id + '/answers'), R.list('cases/' + id + '/requests')]);
      const revs = revsOf(ans), last = revs.length ? await R.read('cases/' + id + '/answers/r' + revs[revs.length - 1] + '.json') : null;
      const ledger = await ledgerOf(R, id);
      return J(h, { id, owner: own.owner, state: state || {}, revs, last, reqFiles: rqs.map((f) => f.name).filter((n) => n.endsWith('.json')).sort(), feedback: ledger, engine_fields_by_event: fieldsByEvent(ledger, state || {}), at: new Date().toISOString() });
    }
    if (m[2] === '/feedback' && req.method === 'GET') {
      const [state, ledger] = await Promise.all([R.read('cases/' + id + '/state.json'), ledgerOf(R, id)]), fu = ((state || {}).followups || []);
      return J(h, { id, feedback: ledger, engine_fields_by_event: fieldsByEvent(ledger, state || {}), followups: fu, latest: fu.length ? fu[fu.length - 1] : null });
    }
    if (m[2] === '/feedback' && req.method === 'POST') {
      // 回饋追加到同一個案：綁定事件版本與當時的建議版本；同一編號重送不重複入帳；只有成果（可判定 lastRound）或核對通過的判準證據才排入重評
      const c = FB.clean(body); if (c.error) return J(h, { error: c.error }, 400); const d = c.doc;
      const state = (await R.read('cases/' + id + '/state.json')) || {}, rv = (state.reevals || []).find((x) => (x.event && x.event.key ? x.event.key : x.event) === d.event_key);
      if (!rv || !(state.processed || {})[d.event_key]) return J(h, { error: '這個個案還沒有事件 ' + d.event_key + ' 的重評建議，回饋無法綁定建議版本' }, 409);
      const ledger = await ledgerOf(R, id), fu = (state.followups || []).filter((x) => x.event_key === d.event_key), lastFu = fu.length ? fu[fu.length - 1] : null;
      if (d.kind === 'outcome' && !FB.forEvent(ledger, d.event_key).some((x) => x.kind === 'target' && x.id === d.target_id)) return J(h, { error: '成果要對照這則事件的目標或企業共用目標：找不到目標 ' + d.target_id + '，請先登記目標' }, 409);
      const sha = await sha256u(JSON.stringify(d)), f = 'cases/' + id + '/feedback/' + d.id + '.json';
      const prior = await R.read(f);
      if (prior && prior.content_sha !== sha) return J(h, { error: '回饋編號 ' + d.id + ' 已有不同內容；更正請用新的編號' }, 409);
      if (prior) { const q = await enqueueFeedback(R, id, prior, ledger); return J(h, { id: d.id, existing: true, requeued: q.created, queued_reeval: q.needed, note: q.created ? '同一筆回饋已入帳；上次沒有排入重評，已補排一次' : '同一筆回饋已入帳，不重複' }); }
      const rec = Object.assign(d, { seq: ledger.length + 1, content_sha: sha, recorded_at: new Date().toISOString(), by: me,
        recommendation_ref: { event_key: d.event_key, baseline_rev: rv.baseline_ref && rv.baseline_ref.rev, baseline_response_sha256: rv.baseline_ref && rv.baseline_ref.response_sha256, reeval_file: 'reeval-' + d.event_key + '.json', direction: rv.after_detail ? rv.after_detail.direction : rv.before_detail && rv.before_detail.direction,
          version: lastFu ? lastFu.key : d.event_key, version_label: lastFu ? '回饋重評 ' + lastFu.feedback_id : '事件重評' } });
      if (d.kind === 'evidence') rec.gate = FB.gate(d);
      try { await R.create(f, rec, id + '：回饋 ' + d.id + '（' + d.kind + '）'); } catch (e) { if (e.code === 409) return J(h, { id: d.id, existing: true, note: '同一筆回饋已入帳，不重複' }); throw e; }
      const q = await enqueueFeedback(R, id, rec, ledger.concat([rec]));
      return J(h, { id: d.id, seq: rec.seq, recommendation_ref: rec.recommendation_ref, gate: rec.gate || null, engine_use: q.use, excluded: q.excluded, queued_reeval: q.needed }, 201);
    }
    if (m[4] && req.method === 'GET') { const b = await R.read('cases/' + id + '/reeval-' + m[4] + '.json'); return b ? J(h, b) : J(h, { error: '重評結果尚未產生' }, 404); }
    if (m[3] && req.method === 'GET') { const b = await R.read('cases/' + id + '/baseline-r' + Number(m[3]) + '.json'); return b ? J(h, b) : J(h, { error: '基準尚未產生' }, 404); }
    if (m[2] === '/answers' && req.method === 'POST') {
      const idem = String((body && body.idem) || '').slice(0, 80);
      if (idem) { const revs = revsOf(await R.list('cases/' + id + '/answers')); for (const r of revs.slice(-12)) { const d = await R.read('cases/' + id + '/answers/r' + r + '.json'); if (d && d.idem === idem) return J(h, { id, rev: r, existing: true }, 200); } }
      for (let i = 0; i < 3; i++) { const rev = (revsOf(await R.list('cases/' + id + '/answers')).pop() || 0) + 1, A = await answerDoc(body, id, rev, me); if (A.err) return J(h, { error: A.err }, 400); A.doc.idem = idem || null;
        try { await R.create('cases/' + id + '/answers/r' + rev + '.json', A.doc, id + '：第 ' + rev + ' 版答案'); return J(h, { id, rev }, 201); } catch (e) { if (e.code !== 409) throw e; } }
      return J(h, { error: '同時有其他送出，請再試一次' }, 409);
    }
    if (m[2] === '/events' && req.method === 'POST') {
      const eid = String((body || {}).event_id || ''), ver = Number((body || {}).version);
      if (!TPL.some((t) => t.id === eid) || !(Number.isInteger(ver) && ver >= 1 && ver <= 999)) return J(h, { error: '只接受受控事件範本，版本須為 1–999 的整數' }, 400);
      const revs = revsOf(await R.list('cases/' + id + '/answers')); if (!revs.length) return J(h, { error: '個案還沒有答案' }, 400);
      // 依畫面上選定的答案版本判斷（不默默改用最新版）；沒指定才用最新版。指定的版本不存在一律拒絕
      const want = body && body.answers_rev != null ? Number(body.answers_rev) : null, latest = revs[revs.length - 1];
      if (want != null && !revs.includes(want)) return J(h, { error: '指定的答案版本（第 ' + body.answers_rev + ' 版）不存在，請重新整理', latest }, 409);
      const rev = want != null ? want : latest, f = Date.now() + '-' + eid + '-v' + ver + '.json';
      await R.create('cases/' + id + '/requests/' + f, { case_id: id, event_id: eid, version: ver, answers_rev: rev, latest_rev_at_submit: latest, rev_source: want != null ? 'screen' : 'latest', submitted_at: new Date().toISOString(), by: me }, id + '：送入受控事件 ' + eid + ' v' + ver + '（第 ' + rev + ' 版答案）');
      return J(h, { file: f, answers_rev: rev, latest, stale: rev !== latest }, 201);
    }
    return J(h, { error: 'not found' }, 404);
  } catch (e) { if (e.queue) return J(h, { error: e.message, stored: true, queued_reeval: false }, 502);
    return J(h, { error: '後端錯誤：' + e.message }, 502); }
}
