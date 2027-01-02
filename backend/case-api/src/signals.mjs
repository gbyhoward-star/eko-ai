// 市場訊號管理員 API（TEST-ONLY）：關鍵字、核准來源、指定文章、手動與定時收集、審閱清單。
// 設定與結果放在私有資料 repo 的 signals/：config.json（設定）、inbox.json（審閱清單、來源狀態、執行摘要）、runs/<編號>.json（每次執行的逐篇結果）。
// 手動與定時都走同一個 collect()，每次開始時重新讀 config.json，只用當時啟用的來源與關鍵字；程式內沒有固定來源清單。
// 收集與審閱不寫入 cases/；只有管理員對「納入分析」的文章按下送交，才由 signal-submit.mjs 在登記過的目標個案放一筆評估請求。定時收集不會送交。
import HOSTS from '../../../data/signal-approved-hosts.json' with { type: 'json' };
import { OPTIONS, addTarget, toggleTarget, testCases, submit, outcomes } from './signal-submit.mjs';
import { fetchSource, checkSourceUrl, canonUrl, matchKeywords, norm, LIMIT } from './signal-feed.mjs';
export const CATEGORIES = { carbon: '碳排放與氣候', esg: 'ESG 與永續', regulation: '法規與政策', business_model: '商業模式', custom: '自訂' };   // 沿用舊版分類
export const STATUS = { pending: '待審閱', included: '納入分析', rejected: '不納入' };
const MAX = { keywords: 200, sources: 30, enabledSources: 15, items: 3000, runs: 50 };
const CFG = 'signals/config.json', BOX = 'signals/inbox.json', PRE = '/api/admin/signals';
const list = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const now = () => new Date().toISOString(), str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
const idOf = async (canon) => 'SG-' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon)))].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
const bad = (msg, status = 400, more) => Object.assign(new Error(msg), { http: status, more });
export const approvedHosts = (env) => [...new Set(HOSTS.hosts.filter((h) => h.approved === true).map((h) => h.host).concat(list(env.SIGNAL_APPROVED_HOSTS)))];

// 管理員：只認 EKO 會員登入發的工作階段，而且 Email 在 EKO_ADMIN_EMAILS（Worker secret）。每次請求都重新比對；沒設定就沒有人是管理員
export const isAdmin = (env, login) => { const m = /^eko:(.+)$/.exec(login || ''); return !!m && list(env.EKO_ADMIN_EMAILS).includes(m[1].toLowerCase()); };

// ---------- 儲存（GitHub contents API；用檔案 sha 做版本檢查，衝突時重讀再套用一次，不覆蓋別人的修改） ----------
const b64 = (t) => { const u = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
function store(env) {
  const root = (env.GH_API || 'https://api.github.com') + '/repos/' + env.DATA_REPO, H = (raw) => ({ Authorization: 'Bearer ' + env.DATA_TOKEN, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'eko-case-api', 'Cache-Control': 'no-cache' });
  const S = {
    async read(p) {
      const r = await fetch(root + '/contents/' + p, { headers: H(false) }); if (r.status === 404) return { doc: null, sha: null }; if (!r.ok) throw new Error('資料讀取失敗 HTTP ' + r.status);
      const j = await r.json(); if (j.content) return { doc: JSON.parse(unb64(j.content)), sha: j.sha };
      const b = await fetch(root + '/git/blobs/' + j.sha, { headers: H(true) }); if (!b.ok) throw new Error('資料讀取失敗 HTTP ' + b.status); return { doc: JSON.parse(await b.text()), sha: j.sha };   // 超過 1 MB 時 contents 不附內容，改用同一個 sha 讀 blob
    },
    async list(p) { const r = await fetch(root + '/contents/' + p, { headers: H(false) }); if (r.status === 404) return []; if (!r.ok) throw new Error('資料讀取失敗 HTTP ' + r.status); const j = await r.json(); return Array.isArray(j) ? j : []; },
    async put(p, doc, sha, msg) {
      const r = await fetch(root + '/contents/' + p, { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, H(false)), body: JSON.stringify(Object.assign({ message: msg, content: b64(JSON.stringify(doc, null, 1) + '\n') }, sha ? { sha } : {})) });
      if (r.status === 409 || r.status === 422) return false; if (!r.ok) throw new Error('資料寫入失敗 HTTP ' + r.status); return true;
    },
    async update(p, init, fn, msg) {   // fn 直接修改 doc 並回傳結果
      for (let i = 0; i < 6; i++) { const { doc, sha } = await S.read(p), d = doc || init(), out = await fn(d); if (await S.put(p, d, sha, msg)) return { doc: d, out }; await new Promise((ok) => setTimeout(ok, 150 * (i + 1) + Math.random() * 150)); }
      throw bad('同時有其他修改，請再試一次', 409);
    }
  };
  return S;
}
const newCfg = () => ({ schema: 1, rev: 0, updated_at: null, updated_by: null, keywords: [], sources: [], targets: [] });
const newBox = () => ({ schema: 1, items: [], sources: {}, runs: [] });
const editCfg = (S, me, msg, fn) => S.update(CFG, newCfg, async (c) => { const o = await fn(c); c.rev++; c.updated_at = now(); c.updated_by = me; return o; }, '市場訊號設定：' + msg);

// ---------- 設定 ----------
const catOf = (v) => { const c = str(v, 30); if (!CATEGORIES[c]) throw bad('分類不正確'); return c; };
const boolOf = (v) => { if (typeof v !== 'boolean') throw bad('enabled 必須是 true 或 false'); return v; };
function termOf(c, v, self) { const t = str(v, 80).replace(/\s+/g, ' '); if (norm(t).length < 2 && !/[^\x00-\x7f]/.test(t)) throw bad('關鍵字至少兩個字元'); if (!t) throw bad('請填關鍵字'); if (c.keywords.some((k) => k.id !== self && norm(k.term) === norm(t))) throw bad('關鍵字「' + t + '」已存在', 409); return t; }
const saveKeyword = (S, me, id, b) => editCfg(S, me, id ? '修改關鍵字 ' + id : '新增關鍵字', (c) => {
  const at = now();
  if (!id) { if (c.keywords.length >= MAX.keywords) throw bad('關鍵字已達上限 ' + MAX.keywords + ' 個'); const k = { id: 'KW-' + hex(4).toUpperCase(), term: termOf(c, b.term), category: catOf(b.category), enabled: b.enabled === undefined ? true : boolOf(b.enabled), created_at: at, created_by: me, updated_at: at, updated_by: me }; c.keywords.push(k); return k; }
  const k = c.keywords.find((x) => x.id === id); if (!k) throw bad('找不到這個關鍵字', 404);
  if (b.term !== undefined) k.term = termOf(c, b.term, id); if (b.category !== undefined) k.category = catOf(b.category); if (b.enabled !== undefined) k.enabled = boolOf(b.enabled); k.updated_at = at; k.updated_by = me; return k;
});
function mapOf(m) { if (!m || typeof m !== 'object') return null; const o = {}; for (const k of ['items', 'title', 'url', 'date', 'summary']) { const v = str(m[k], 80); if (!v) continue; if (!/^(\.|[\w-]+(\.[\w-]+)*)$/.test(v)) throw bad('API 欄位路徑格式不正確：' + k); o[k] = v; } return Object.keys(o).length ? o : null; }
const roomFor = (c, self) => { if (c.sources.filter((s) => s.enabled && s.id !== self).length >= MAX.enabledSources) throw bad('同時啟用的來源上限是 ' + MAX.enabledSources + ' 個'); };
const saveSource = (S, env, me, id, b) => editCfg(S, me, id ? '修改來源 ' + id : '新增來源', (c) => {
  const at = now();
  if (!id) {
    if (c.sources.length >= MAX.sources) throw bad('來源已達上限 ' + MAX.sources + ' 個'); const name = str(b.name, 80); if (!name) throw bad('請填來源名稱'); if (!['rss', 'api'].includes(b.type)) throw bad('來源類型只接受 RSS 或 API');
    const u = checkSourceUrl(b.url, approvedHosts(env)); if (u.error) throw bad(u.error); if (c.sources.some((s) => canonUrl(s.url) === canonUrl(u.url))) throw bad('這個來源網址已存在', 409);
    const s = { id: 'SRC-' + hex(4).toUpperCase(), name, type: b.type, url: u.url, map: b.type === 'api' ? mapOf(b.map) : null, enabled: b.enabled === undefined ? true : boolOf(b.enabled), created_at: at, created_by: me, updated_at: at, updated_by: me }; if (s.enabled) roomFor(c); c.sources.push(s); return s;
  }
  const s = c.sources.find((x) => x.id === id); if (!s) throw bad('找不到這個來源', 404);
  if (b.url !== undefined || b.type !== undefined) throw bad('網址與類型不能修改；請停用後另建來源，舊紀錄才對得上'); if (b.name !== undefined) { const n = str(b.name, 80); if (!n) throw bad('請填來源名稱'); s.name = n; }
  if (b.enabled !== undefined) { if (boolOf(b.enabled)) roomFor(c, id); s.enabled = b.enabled; } s.updated_at = at; s.updated_by = me; return s;
});

// ---------- 收集 ----------
const sig = (hits) => hits.map((h) => h.id + ':' + h.term + ':' + h.in.join('+')).sort().join('|');
export async function collect(env, { by, trigger = 'manual', only = null }) {
  const S = store(env), started = now(), cfg = (await S.read(CFG)).doc || newCfg(), hosts = approvedHosts(env);   // 每次執行都重新讀設定
  let use = cfg.sources.filter((s) => s.enabled);
  if (only) { const s = cfg.sources.find((x) => x.id === only); if (!s) throw bad('找不到這個來源', 404); if (!s.enabled) throw bad('來源「' + s.name + '」已停用，不會抓取', 409); use = [s]; }
  const kws = cfg.keywords.filter((k) => k.enabled), runId = 'RUN-' + started.replace(/\D/g, '').slice(0, 14) + '-' + hex(2).toUpperCase();
  const got = await Promise.all(use.map(async (s) => { const t0 = Date.now(); try { return { s, ok: true, r: await fetchSource(s, hosts), ms: Date.now() - t0 }; } catch (e) { return { s, ok: false, error: str(e.message, 200), ms: Date.now() - t0 }; } }));
  const finished = now(), rows = [], per = [];
  for (const g of got) {
    const p = { id: g.s.id, name: g.s.name, type: g.s.type, url: g.s.url, ok: g.ok, error: g.error || null, ms: g.ms, fetched: 0, matched: 0, added: 0, existing: 0, invalid: 0, truncated: false };
    if (g.ok) { p.fetched = g.r.items.length; p.invalid = g.r.bad; p.truncated = g.r.truncated; for (const a of g.r.items) { const hits = matchKeywords(a, kws); if (hits.length) p.matched++; rows.push({ item: await idOf(a.canon), src: g.s, a, hits, p }); } }
    per.push(p);
  }
  const run = { id: runId, trigger, by, started_at: started, fetched_at: finished, config_rev: cfg.rev, only, keywords: kws.map((k) => ({ id: k.id, term: k.term, category: k.category })), sources: per, skipped: cfg.sources.filter((s) => !s.enabled).map((s) => ({ id: s.id, name: s.name, reason: '已停用' })) };
  const { out } = await S.update(BOX, newBox, (box) => {   // 遇到同時寫入會重讀清單再套用，所以同一篇不會重複建立
    const M = new Map(box.items.map((x) => [x.id, x])); let added = 0, existing = 0, full = 0, changed = 0; const res = [];
    for (const p of per) p.added = p.existing = 0;
    for (const { item, src, a, hits, p } of rows) {
      let x = M.get(item); const ev = { run: runId, at: finished, config_rev: cfg.rev, hits };
      if (!x && hits.length) {
        if (box.items.length >= MAX.items) { full++; res.push({ item: null, source: src.id, title: a.title, url: a.url, hits, result: 'full' }); continue; }
        x = { id: item, url: a.url, canon: a.canon, title: a.title, date: a.date, summary: a.summary, origin: 'collected', sources: [{ id: src.id, name: src.name, type: src.type, first_run: runId, at: finished }], hits, evidence: [ev], manual: null, status: 'pending', review: null, created_at: finished };
        box.items.push(x); M.set(item, x); added++; p.added++; res.push({ item, source: src.id, title: a.title, url: a.url, hits, result: 'added' }); continue;
      }
      if (!x) { res.push({ item: null, source: src.id, title: a.title, url: a.url, hits, result: 'unmatched' }); continue; }
      existing++; p.existing++;   // 已在清單：只更新來源與命中依據，不動審閱狀態與管理員填的內容
      if (!x.sources.some((s) => s.id === src.id)) x.sources.push({ id: src.id, name: src.name, type: src.type, first_run: runId, at: finished });
      if (sig(x.hits) !== sig(hits)) { x.hits = hits; x.evidence.push(ev); if (x.evidence.length > 20) x.evidence.splice(1, 1); changed++; }
      res.push({ item, source: src.id, title: a.title, url: a.url, hits, result: 'existing' });
    }
    for (const p of per) { const o = box.sources[p.id] || {}; box.sources[p.id] = { last_at: finished, last_ok_at: p.ok ? finished : o.last_ok_at || null, ok: p.ok, error: p.error, fetched: p.fetched, matched: p.matched, added: p.added, run: runId }; }
    const sum = { id: runId, trigger, by, at: finished, config_rev: cfg.rev, only, keywords: kws.length, sources_ok: per.filter((p) => p.ok).length, sources_failed: per.filter((p) => !p.ok).length, skipped: run.skipped.length, fetched: per.reduce((n, p) => n + p.fetched, 0), matched: per.reduce((n, p) => n + p.matched, 0), added, existing, changed, full };
    box.runs.unshift(sum); box.runs.length = Math.min(box.runs.length, MAX.runs); return { sum, res };
  }, '市場訊號收集 ' + runId);
  Object.assign(run, { summary: out.sum, results: out.res }); let detail = true; try { detail = await S.put('signals/runs/' + runId + '.json', run, null, '市場訊號執行紀錄 ' + runId); } catch (_) { detail = false; }
  console.log(JSON.stringify({ event: 'signals_collect', run: runId, trigger, started_at: started, done_at: now(), sources: per.length, fetched: out.sum.fetched, matched: out.sum.matched, added: out.sum.added }));   // 用執行編號在 Cloudflare 日誌找到同一次請求，對照 CPU time；不含帳號與文章內容
  return Object.assign(run, { detail_saved: detail });
}

// ---------- 指定文章與審閱 ----------
async function addArticle(S, me, b) {
  const url = str(b.url, 2000), canon = canonUrl(url), title = str(b.title, 300), date = str(b.date, 10), summary = str(b.summary, 2000), reason = str(b.reason, 1000), miss = [];
  if (!canon) throw bad('請貼上 http 或 https 開頭的文章網址'); if (!title) miss.push('標題'); if (!date) miss.push('日期'); if (!summary) miss.push('摘要'); if (!reason) miss.push('納入理由'); if (miss.length) throw bad('還需要：' + miss.join('、'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00Z')) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) throw bad('日期格式不正確');
  const id = await idOf(canon), cfg = (await S.read(CFG)).doc || newCfg(), at = now(), man = { title, date, summary, reason, by: me, at };
  const { out } = await S.update(BOX, newBox, (box) => {
    const x = box.items.find((i) => i.id === id);
    if (x) { if (x.manual) throw bad('這篇文章已在指定文章清單', 409, { id }); x.manual = man; return { item: x, merged: true }; }   // 收集時已抓到同一篇：補上管理員資料，不另建一筆
    if (box.items.length >= MAX.items) throw bad('審閱清單已達上限 ' + MAX.items + ' 筆', 409); const hits = matchKeywords({ title, summary }, cfg.keywords.filter((k) => k.enabled));   // 只供參考，不影響納入
    const it = { id, url, canon, title, date, summary, origin: 'manual', sources: [], hits, evidence: [{ run: null, at, config_rev: cfg.rev, hits }], manual: man, status: 'pending', review: null, created_at: at }; box.items.push(it); return { item: it, merged: false };
  }, '市場訊號：指定文章 ' + id);
  return out;
}
const review = (S, me, id, b) => S.update(BOX, newBox, (box) => { const x = box.items.find((i) => i.id === id); if (!x) throw bad('找不到這篇文章', 404); if (!STATUS[b.status]) throw bad('審閱狀態不正確'); x.status = b.status; x.review = { by: me, at: now(), note: str(b.note, 500) }; return x; }, '市場訊號審閱 ' + id);

// ---------- 路由（呼叫前已確認工作階段；這裡先過同一道管理員檢查，才處理任何讀寫） ----------
export async function signalsApi(path, method, body, me, env) {
  if (!isAdmin(env, me)) return [403, { error: '沒有管理員權限' }];
  const S = store(env), who = me.replace(/^eko:/, ''), b = body && typeof body === 'object' && !Array.isArray(body) ? body : {}, p = path.slice(PRE.length); let m;
  try {
    if (method === 'GET' && (p === '' || p === '/')) { const [c, x] = await Promise.all([S.read(CFG), S.read(BOX)]), box = x.doc || newBox(); return [200, { me: who, config: c.doc || newCfg(), items: box.items.slice().reverse(), source_status: box.sources, runs: box.runs, categories: CATEGORIES, statuses: STATUS, submit_options: OPTIONS, approved: approvedHosts(env).map((h) => HOSTS.hosts.find((y) => y.host === h) || { host: h, name: h, origin: 'Worker 變數' }), candidates: HOSTS.hosts.filter((h) => !approvedHosts(env).includes(h.host)), limits: Object.assign({ per_source: LIMIT.perSource }, MAX), at: now() }]; }
    if (method === 'GET' && (m = /^\/runs\/(RUN-\d{14}-[0-9A-F]{4})$/.exec(p))) { const r = (await S.read('signals/runs/' + m[1] + '.json')).doc; return r ? [200, r] : [404, { error: '找不到這次執行的逐篇紀錄' }]; }
    if (method === 'GET' && p === '/outcomes') return [200, await outcomes(S)];
    if (method !== 'POST') return [404, { error: 'not found' }];
    const edit = (msg, fn) => editCfg(S, who, msg, fn);
    if ((m = /^\/keywords(?:\/(KW-[0-9A-F]{8}))?$/.exec(p))) { const r = await saveKeyword(S, who, m[1], b); return [m[1] ? 200 : 201, { keyword: r.out, config: r.doc }]; }
    if ((m = /^\/sources(?:\/(SRC-[0-9A-F]{8}))?$/.exec(p))) { const r = await saveSource(S, env, who, m[1], b); return [m[1] ? 200 : 201, { source: r.out, config: r.doc }]; }
    if (p === '/collect') return [200, await collect(env, { by: who, only: b.source_id ? str(b.source_id, 20) : null })];
    if (p === '/articles') { const r = await addArticle(S, who, b); return [r.merged ? 200 : 201, r]; }
    if ((m = /^\/items\/(SG-[0-9A-F]{16})\/review$/.exec(p))) return [200, { item: (await review(S, who, m[1], b)).out }];
    if (p === '/targets') return [201, { target: (await addTarget(S, edit, who, b)).out }];
    if ((m = /^\/targets\/(EKO-C-[0-9A-Za-z-]{6,40})$/.exec(p))) return [200, { target: (await toggleTarget(edit, m[1], b)).out }];
    if (p === '/test-cases') return [201, { targets: (await testCases(S, edit, who, me)).out }];
    if ((m = /^\/items\/(SG-[0-9A-F]{16})\/submit$/.exec(p))) return [200, await submit(S, async (msg, fn) => (await S.update(BOX, newBox, fn, msg)).out, who, m[1], b)];
    return [404, { error: 'not found' }];
  } catch (e) { if (e.http) return [e.http, Object.assign({ error: e.message }, e.more || {})]; throw e; }
}
