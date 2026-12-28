// EKO AI 商模策略健檢（內部測試版，TEST-ONLY）
// 題目：data/q37.json（Maggie 37｜1010 H 修改版，Howard 2026-10-24 確認）；構面組成：論文 Tables 8.25–8.26。
// 引擎：?engine=live 時呼叫 EKO 測試規則服務 /v1/generate；其餘情況使用「測試替身」，只驗證前端流程，畫面全程標示。
{
const $ = (s) => document.querySelector(s), esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'eko_ai_v1', qs = new URLSearchParams(location.search);
const LIVE = qs.get('engine') === 'live';
const DEFAULT_API = 'https://eko-rules-test.maggie-28f.workers.dev';
function engineEndpoint() {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || !qs.has('api')) return DEFAULT_API;
  try {
    const u = new URL(qs.get('api'));
    if (['http:', 'https:'].includes(u.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && !u.username && !u.password) return u.origin;
  } catch (_) { /* Keep the configured test endpoint. */ }
  return DEFAULT_API;
}
const API = engineEndpoint(), dataNotice = LIVE ? '草稿存在此瀏覽器。送出時會將企業資料與問卷答案傳給 EKO 測試規則服務，請只使用虛構測試資料。' : '資料只存在這台瀏覽器';
const SECS = [{ t: '新產品開發', comps: ['OFF', 'CAP'] }, { t: '成本重組', comps: ['COS', 'TEC', 'NCR'] }, { t: '新市場滲透（一）', comps: ['CHA', 'REV', 'PAR'] }, { t: '新市場滲透（二）', comps: ['PRO', 'MAR'] }, { t: '創新成果與類型', comps: ['IP', 'IT'] }];
const OWN = { OFF11: '研發／產品', CAP7: '研發／人資', COS16: '財務／生產', TEC8: '生產／IT', NCR14: '業務／客服', CHA13: '業務', REV15: '業務／財務', PAR9: '採購／事業發展', PRO10: '生產', MAR12: '業務／事業發展' };
let D = null, C = null, S = null;
const blank = () => ({ view: 'home', profile: { name: '', industry: '', region: '', size: '', bigCust: '' }, goals: { ipPrimary: '', horizon: '', sca: [] }, answers: {}, facts: {}, req: { on: '', pct: '', date: '', text: '' }, power: { kwh: '', self: '', ppa: '', rec: '', recFrom: '' }, runs: [], tab: 'sum' });
const load = () => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (_) { return blank(); } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v)), f0 = (n) => Math.round(n).toLocaleString('zh-TW'), f1 = (n) => (n == null ? '—' : n.toFixed(1));
const QBY = () => Object.fromEntries(D.questions.map((q) => [q.id, q]));

// ---------- 計算（描述性；不是 EKO 規則） ----------
function bridge(st) {   // 再生電力：綠電去重＋同一客戶期限
  const r = st.req, p = st.power; if (r.on !== 'yes') return { state: 'none' };
  const pct = num(r.pct), kwh = num(p.kwh), date = r.date || '', src = [['self', '自發自用'], ['ppa', '購電合約'], ['rec', '再生能源憑證']].filter(([k]) => num(p[k]) != null);
  const miss = []; if (pct == null) miss.push('客戶要求的再生電力比例'); if (!date) miss.push('客戶要求的期限'); if (kwh == null) miss.push('要求範圍一年用電量'); if (!src.length) miss.push('現有綠電（自發、購電合約或憑證）');
  if (num(p.rec) > 0 && !['same', 'separate'].includes(p.recFrom)) miss.push('憑證是否來自購電合約或自發電');
  if (pct != null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) miss.push('有效的再生電力比例（0% 至 100%）');
  if (kwh != null && (!Number.isFinite(kwh) || kwh <= 0)) miss.push('大於零的年用電量');
  if (src.some(([k]) => !Number.isFinite(num(p[k])) || num(p[k]) < 0)) miss.push('有效且非負的現有綠電度數');
  if (p.recFrom === 'same' && num(p.rec) > 0 && !(num(p.self) > 0 || num(p.ppa) > 0)) miss.push('憑證對應的自發自用或購電合約度數');
  const o = { pct, kwh, date, miss, dup: p.recFrom === 'same' && num(p.rec) > 0 };
  if (miss.length) return Object.assign(o, { state: 'missing' });
  const green = (num(p.self) || 0) + (num(p.ppa) || 0) + (o.dup ? 0 : (num(p.rec) || 0)), need = kwh * pct / 100;
  return Object.assign(o, { green, need, share: kwh ? green / kwh * 100 : 0, gap: Math.max(0, need - green), state: green >= need ? 'enough' : 'gap', recExcluded: o.dup ? num(p.rec) : 0 });
}
function compute(st) {
  const Q = QBY(), el = {}, dims = {};
  Object.entries(D.elements).forEach(([e, name]) => { const qs2 = D.questions.filter((q) => q.element === e), v = qs2.map((q) => st.answers[q.id]).filter((x) => x >= 1); el[e] = { name, n: qs2.length, got: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }; });
  Object.entries(D.dims).forEach(([k, d]) => { const m = d.elements.map((e) => el[e].mean).filter((x) => x != null); dims[k] = { name: d.name, mean: m.length === d.elements.length ? m.reduce((a, b) => a + b, 0) / m.length : null }; });
  const missQ = D.questions.filter((q) => !(st.answers[q.id] >= 1)).map((q) => q.id), b = bridge(st);
  const weakest = Object.entries(el).filter(([, x]) => x.mean != null).sort((a, c) => a[1].mean - c[1].mean)[0];
  return { el, dims, missQ, b, weakest: weakest ? { id: weakest[0], ...weakest[1] } : null, ip: ['Q34', 'Q35', 'Q36'].map((i) => st.answers[i] || null), it: st.answers.Q37 ? Q.Q37.options.find((o) => o.v === st.answers.Q37).t.split('：')[0] : null };
}
function testDouble(st, R) {   // 測試替身：只用來驗證前端，不代表 EKO 建議
  const ds = Object.entries(R.dims).filter(([, d]) => d.mean != null).sort((a, b) => a[1].mean - b[1].mean);
  if (!ds.length) return { mode: 'test', direction: '資料不足，無法判定方向', decision: 'insufficient' };
  const low = ds[0], high = ds[ds.length - 1], focus = (C.FOCUS.find((x) => x[0] === (st.profile.focus || '')) || [])[1];
  const tie = high[1].mean - low[1].mean < 0.3;
  return { mode: 'test', dim: tie ? null : low[0], src: { direction: 'test', basis: 'frontend', version: 'none' }, direction: tie ? `三構面接近，先維持現有商模並補證據` : `優先強化「${low[1].name}」`, decision: tie ? 'test' : 'recommend', basis: [`三構面自評平均：${ds.map(([, d]) => d.name + ' ' + f1(d.mean)).join('、')}`, `最低元素：${R.weakest ? R.weakest.name + ' ' + f1(R.weakest.mean) : '—'}`].concat(focus ? ['企業自選重點：' + focus] : []) };
}
const intakeOf = (st, b) => {   // 依現行網頁送出的欄位組成（待已核准的 API 規格確認）
  const it = { profile: Object.assign({}, st.profile), facts: {}, answers: Object.fromEntries(Object.entries(st.answers).filter(([, v]) => v >= 1)), goals: { ipPrimary: st.goals.ipPrimary, ipSecondary: '', horizon: st.goals.horizon, target: '', lastRound: '', sca: st.goals.sca }, signals: {}, cra: {}, feas: { E: '', T: '', pilot: '' }, sustain: { challenges: {}, items: {}, inventory: '', profile: {} }, m1: { needs: {}, ops: {}, scope: {} } };
  if (st.req.on === 'yes') { it.sustain.challenges.SC2 = { on: true, reqs: ['renewable'], offset: '', source: 'doc', hard: 'yes', applies: 'yes', date: st.req.date, text: st.req.text || `客戶要求 ${st.req.pct}% 再生電力` };
    it.power = Object.assign({ pct: st.req.pct, date: st.req.date }, st.power);
    if (b.state === 'enough') { it.sustain.inventory = 'yes'; if (num(st.power.self) > 0 || num(st.power.ppa) > 0) it.sustain.items.F1 = { on: true, status: 'existing' }; if (num(st.power.rec) > 0 && !b.dup) it.sustain.items.F6 = { on: true, status: 'existing' }; } }
  return it;
};
const dirOf = (j) => { try { const res = j.assessment.main.result, dc = res.decision, r = res.ranked || [], c = (res.candidates || []).find((x) => x.id === r[0]); const T = { NPDBM: '新產品開發', CRBM: '成本重組', NMPBM: '新市場滲透' }; if (!dc) return null; if (dc.type === 'insufficient') return '排不出方向'; if (!c) return dc.type; return (c.kind === 'maintain' ? '維持現有商業模式' : c.kind === 'strengthen' ? `強化「${T[c.theme] || c.theme}」` : `條件式轉型：加入「${T[c.theme] || c.theme}」`) + (dc.type === 'conditional' ? '（還有條件沒確認）' : dc.type === 'test' ? '（可先試辦）' : ''); } catch (_) { return null; } };
const pick = (o, paths) => { for (const p of paths) { const v = p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); if (v != null && !(Array.isArray(v) && !v.length)) return { path: p, v }; } return null; };
async function engine(st, R) {
  if (!LIVE) return testDouble(st, R);
  const body = JSON.stringify({ intake: intakeOf(st, R.b), profile: st.profile, at: new Date().toISOString(), prev: null });
  const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', body }); const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error((j && j.error) || 'HTTP ' + r.status);
  const res = ((j.assessment || {}).main || {}).result || null, top = res && (res.candidates || []).find((x) => x.id === (res.ranked || [])[0]);
  const TH = { NPDBM: 'NPD', CRBM: 'CR', NMPBM: 'NMP' }, ver = j.version || j.engine_version || j.rules_version || null;
  const ebasis = pick(j, ['assessment.main.result.basis', 'assessment.main.result.reasons', 'assessment.main.result.decision.reasons', 'report.basis']);
  const eact = pick(j, ['report.first_action', 'report.actions', 'assessment.main.result.next_steps']);
  const dir = dirOf(j);
  return { mode: j.MOCK ? 'mock' : 'live', dim: top ? TH[top.theme] || null : null, direction: dir || '（回應中找不到方向欄位）', decision: res && res.decision ? res.decision.type : null,
    basis: ebasis ? [].concat(ebasis.v).map((x) => typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 6) : [], engine_action: eact ? eact.v : null, version: ver,
    src: { direction: dir ? 'engine:assessment.main.result' : 'pending', basis: ebasis ? 'engine:' + ebasis.path : 'pending', action: eact ? 'engine:' + eact.path : 'frontend', version: ver ? 'engine' : 'pending' }, keys: Object.keys(j), api: API };
}
function urgentOf(st, R) {   // 急迫的外部要求（合規），與商模策略分開
  const b = R.b, dl = b.date || '（客戶未給期限）';
  if (b.state === 'none') return null;
  if (b.state === 'missing') return { state: b.state, who: '永續／廠務', what: '查齊：' + b.miss.join('、'), then: `決定現有綠電是否足以符合客戶在 ${dl} 前的要求`, why: '再生電力資料不足，無法判斷資源夠不夠', due: dl };
  if (b.state === 'gap') return { state: b.state, who: '採購＋永續', what: `比較補足約 ${f0(b.gap)} 度綠電的方案（自發自用、購電合約、憑證）的成本與時程`, then: `決定採用哪一種、何時簽約，才趕得上 ${dl}`, why: `現有綠電 ${f0(b.green)} 度，占 ${b.share.toFixed(1)}%，低於客戶要求 ${b.pct}%`, due: dl };
  return { state: b.state, who: '永續', what: '整理綠電來源與證明文件，準備交給客戶', then: `決定維持現有配置，並是否在 ${dl} 前提早提交`, why: `現有綠電 ${f0(b.green)} 度，占 ${b.share.toFixed(1)}%，已達客戶要求 ${b.pct}%`, due: dl };
}
function bmActionOf(st, R, E) {   // 商模策略：建議強化的構面 → 先動哪個元素 → 誰負責 → 做完如何決定
  const dimK = E.dim, d = dimK ? D.dims[dimK] : null;
  const pool = d ? d.elements : Object.keys(D.elements), first = pool.map((e) => ({ id: e, ...R.el[e] })).filter((x) => x.mean != null).sort((a, b) => a.mean - b.mean)[0];
  if (!first) return { who: '負責策略的主管', what: '補完問卷', then: '再產生報告', why: '答案不足', src: 'frontend' };
  return { el: first.id, who: OWN[first.id] || '負責策略的主管', what: `查清楚「${first.name}」（自評 ${f1(first.mean)}）低的原因，列出 1–2 個可在 ${st.goals.horizon || '?'} 個月內試辦的做法`,
    then: `試辦後比較「${first.name}」相關指標與創新目標（${(C.IP_GOALS.find((x) => x[0] === st.goals.ipPrimary) || [, '未填'])[1]}），決定是否把它列為「${E.direction}」的第一個投資項目`,
    why: d ? `「${first.name}」是「${d.name}」構面中自評最低的元素` : `「${first.name}」是十個元素中自評最低的一項`, src: E.engine_action ? 'engine' : 'frontend' };
}
function linkOf(R, E, U) {   // 外部要求與商模策略的關係（依 EKO 固定對照表 附錄 B，L2-暫行）
  if (!U) return null;
  const inDim = E.dim === 'CR';
  return inDim ? '客戶的綠電要求屬於「客戶關係、ESG 要求」，直接涉及 NCR14 新顧客關係，而新顧客關係屬於「成本重組」構面：補足綠電同時是強化成本重組的一部分。'
    : `客戶的綠電要求屬於「客戶關係、ESG 要求」，直接涉及 NCR14 新顧客關係（屬「成本重組」）；建議強化的是「${E.dim ? D.dims[E.dim].name : '—'}」，兩者沒有直接因果，應並行：先處理有期限的合規要求，商模調整另依下方行動推進。`;
}

// ---------- 畫面 ----------
const radio = (name, opts, cur) => opts.map(([v, t]) => `<label class="opt"><input type="radio" name="${name}" value="${esc(v)}"${String(cur) === String(v) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('');
const sel = (id, opts, cur, ph) => `<select id="${id}"><option value="">${esc(ph || '請選擇')}</option>${opts.map((o) => `<option value="${esc(o[0])}"${o[0] === cur ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
const stepBar = () => { const v = S.view, all = ['profile', 's0', 's1', 's2', 's3', 's4', 'bridge', 'report'], L = ['企業資料', ...SECS.map((s) => s.t), '外部要求與用電', '報告']; return `<div class="steps">${all.map((k, i) => `<span class="${k === v ? 'on' : all.indexOf(v) > i ? 'done' : ''}">${esc(L[i])}</span>`).join('')}</div>`; };
function vHome() {
  return `<section style="padding:36px 0 20px"><h1>EKO AI<br>商模策略健檢</h1><p style="font-size:20px">填 37 題與企業資料，取得三構面基準、可交辦的第一步，以及綠電資源夠不夠的判斷。</p>
  <div class="box sm" style="margin:16px 0"><b>測試狀態</b>：引擎 ${LIVE ? '<span class="tag live">EKO 測試規則服務</span>' : '<span class="tag">測試替身（只驗證畫面，不是 EKO 建議）</span>'}・${esc(dataNotice)}・題目為 Maggie 37（1010 H 修改版）。<br>市場事件與策略警報（背景排程）：<a href="alerts.html">查看兩家虛構測試企業</a></div>
  <div class="nav"><button class="p" data-go="profile">開始填寫</button>${S.runs.length ? `<button data-go="report">看上次報告</button>` : ''}<button data-act="sample">帶入虛構範例（北辰電子）</button><button data-act="reset">清空重來</button></div></section>`;
}
function vProfile() {
  const p = S.profile, g = S.goals;
  return stepBar() + `<h2>企業資料</h2><div class="g2"><label class="f">公司名稱<input id="p-name" value="${esc(p.name)}" placeholder="例：北辰電子（虛構）"></label><label class="f">產業${sel('p-industry', C.INDUSTRIES, p.industry)}</label><label class="f">地區${sel('p-region', C.REGIONS, p.region)}</label><label class="f">員工人數${sel('p-size', C.SIZES, p.size)}</label><label class="f">是否有營收占比高的大客戶${sel('p-big', [['yes', '有'], ['no', '沒有']], p.bigCust)}</label></div>
  <h2>創新目標</h2><div class="g2"><label class="f">最優先的創新成果${sel('g-ip', C.IP_GOALS.map((x) => [x[0], x[1]]), g.ipPrimary)}</label><label class="f">希望在多久內達成${sel('g-hz', C.HORIZONS, g.horizon)}</label></div>
  <p class="sm" style="margin-top:12px"><b>競爭優勢來源（可複選）</b></p><div class="g2">${C.SCA_SOURCES.map(([k, t]) => `<label class="opt"><input type="checkbox" data-sca="${k}"${g.sca.includes(k) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>
  <div class="nav"><button data-go="home">回首頁</button><button class="p" data-go="s0">下一步：第 1 段</button></div>`;
}
function vSec(i) {
  const s = SECS[i], qs2 = D.questions.filter((q) => s.comps.includes(q.comp)), done = qs2.filter((q) => S.answers[q.id] >= 1).length;
  return stepBar() + `<h2>第 ${i + 1} 段：${esc(s.t)}</h2><p class="mut sm">已答 ${done}／${qs2.length} 題。不確定可以先跳過，報告會列為證據缺口。</p>${qs2.map((q) => `<div class="q"><p class="sm mut">${esc(q.id)}・${esc(q.comp_name || '')}</p><h3>${esc(q.text)}</h3>${radio('a-' + q.id, q.options.map((o) => [o.v, o.v + '. ' + o.t]), S.answers[q.id])}
    ${q.fact ? `<p class="sm" style="margin-top:8px"><b>${esc(q.fact.label)}</b>（不計分）</p>${q.fact.items.map((t, k) => `<label class="opt"><input type="${q.fact.multi ? 'checkbox' : 'radio'}" name="fx-${q.id}" data-fact="${q.id}" value="${k}"${(S.facts[q.id] || []).includes(k) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}` : ''}${(q.note || []).map((n) => `<p class="sm mut">${esc(n)}</p>`).join('')}</div>`).join('')}
  <div class="nav"><button data-go="${i ? 's' + (i - 1) : 'profile'}">上一步</button><button class="p" data-go="${i < 4 ? 's' + (i + 1) : 'bridge'}">${i < 4 ? '下一段' : '下一步：外部要求與用電'}</button></div>`;
}
function vBridge() {
  const r = S.req, p = S.power, b = bridge(S);
  return stepBar() + `<h2>外部要求與用電（Bridge）</h2><p class="mut">主要客戶是否要求一定比例的再生電力？填了這些，EKO 才算得出現有綠電夠不夠。不知道的可以留空。</p>
  <label class="f" style="max-width:420px">客戶是否有再生電力要求${sel('r-on', [['yes', '有'], ['no', '沒有']], r.on)}</label>
  ${r.on === 'yes' ? `<div class="g2" style="margin-top:12px"><label class="f">客戶要求的比例（%）<input id="r-pct" inputmode="decimal" value="${esc(r.pct)}"></label><label class="f">客戶要求的期限（全報告只用這一個日期）<input id="r-date" type="date" value="${esc(r.date)}"></label><label class="f">要求範圍一年用電（度）<input id="w-kwh" inputmode="decimal" value="${esc(p.kwh)}"></label></div>
  <h3 style="margin-top:16px">現在一年有多少綠電（度）</h3><div class="g2"><label class="f">自發自用<input id="w-self" inputmode="decimal" value="${esc(p.self)}"></label><label class="f">購電合約（綠電轉供）<input id="w-ppa" inputmode="decimal" value="${esc(p.ppa)}"></label><label class="f">再生能源憑證（換算成度）<input id="w-rec" inputmode="decimal" value="${esc(p.rec)}"></label>
  <label class="f">這些憑證是否來自上面的購電合約或自發電？${sel('w-from', [['same', '是，同一批綠電附帶的憑證（不重複計算）'], ['separate', '否，另外單獨購買的憑證']], p.recFrom)}</label></div><p class="sm mut">同一度綠電只能算一次：購電合約或自發電附帶的憑證不再相加。</p>` : ''}
  <p class="box sm" style="margin-top:14px">目前判斷：<b>${{ none: '沒有外部再生電力要求', missing: '資料不足', gap: '確認有缺口', enough: '既有資源足夠' }[b.state]}</b>${b.state === 'missing' ? '（還缺：' + esc(b.miss.join('、')) + '）' : ''}</p>
  ${LIVE ? `<p class="warn sm">${esc(dataNotice)}</p>` : ''}<div class="nav"><button data-go="s4">上一步</button><button class="p" data-act="gen">送出並產生報告</button></div><p id="gen-msg" role="status"></p>`;
}
function chart(R, prev) {
  const ks = ['NPD', 'CR', 'NMP'], col = { NPD: 'var(--npd)', CR: 'var(--cr)', NMP: 'var(--nmp)' };
  return `<div class="box"><h3>三構面自評（1–5）${prev ? '　<span class="sm mut">▍上一版</span>' : ''}</h3>${ks.map((k) => { const d = R.dims[k], pv = prev && prev.dims[k] && prev.dims[k].mean; return `<div style="display:grid;grid-template-columns:7.5em minmax(0,1fr) 3em;gap:10px;align-items:center;margin:10px 0"><span>${esc(d.name)}</span><div class="gb" role="img" aria-label="${esc(d.name)} ${f1(d.mean)}"><i style="width:${d.mean ? (d.mean - 1) / 4 * 100 : 0}%;background:${col[k]}"></i>${pv ? `<b style="left:${(pv - 1) / 4 * 100}%"></b>` : ''}</div><b>${f1(d.mean)}</b></div>`; }).join('')}
  <p class="sm mut">描述性平均（構面內各元素自評平均的平均，未加權）；構面組成依論文 Tables 8.25–8.26。不是 EKO 引擎的配比或百分位。</p></div>`;
}
function diffText(run, prev) {
  if (!prev) return '這是這家企業的第一份基準報告。';
  const ch = Object.keys(Object.assign({}, run.st.answers, prev.st.answers)).filter((k) => run.st.answers[k] !== prev.st.answers[k]);
  const bs = { none: '沒有外部要求', missing: '資料不足', gap: '確認有缺口', enough: '既有資源足夠' }, out = [];
  if (ch.length) out.push(`改了 ${ch.length} 題（${ch.slice(0, 8).join('、')}${ch.length > 8 ? '…' : ''}）`);
  if (run.R.b.state !== prev.R.b.state) out.push(`綠電判斷從「${bs[prev.R.b.state]}」變成「${bs[run.R.b.state]}」`);
  if (run.st.req.date !== prev.st.req.date) out.push(`客戶期限從 ${prev.st.req.date || '未填'} 改為 ${run.st.req.date || '未填'}`);
  const same = run.E.direction === prev.E.direction;
  return (out.length ? '跟上一版比：' + out.join('；') + '。' : '跟上一版比：輸入沒有改變。') + (same ? `建議方向維持「${run.E.direction}」。` : `建議方向從「${prev.E.direction}」改為「${run.E.direction}」。`);
}
function vReport() {
  const run = S.runs[S.runs.length - 1]; if (!run) return `<p>還沒有報告。</p><div class="nav"><button data-go="profile">開始填寫</button></div>`;
  const prev = S.runs.filter((x) => x.st.profile.name === run.st.profile.name).slice(-2, -1)[0] || null, R = run.R, E = run.E, U = run.U, M = run.M || {}, L = run.L, b = R.b, dl = b.date || '（未填）';
  const bs = { none: ['沒有外部再生電力要求', ''], missing: ['資料不足', '先查證'], gap: ['確認有缺口', '比較方案'], enough: ['既有資源足夠', '維持配置'] }[b.state];
  const tabs = [['sum', '決策摘要'], ['dims', '三構面與元素'], ['bridge', 'Bridge 綠電'], ['ans', '填答紀錄'], ['eng', '引擎與資料']];
  let body = '';
  const SRC = (k) => { const v = (E.src || {})[k] || ''; return /^engine/.test(v) ? `<span class="tag live">引擎</span>` : v === 'test' ? '<span class="tag">測試替身</span>' : v === 'pending' ? '<span class="tag">待查證：引擎未提供</span>' : '<span class="tag">前端補充</span>'; };
  const MS = M.src === 'engine' ? '<span class="tag live">引擎</span>' : '<span class="tag">前端補充（草案規則）</span>';
  if (S.tab === 'sum') body = `<p style="font-size:20px;margin:6px 0 4px"><b>${esc(E.direction)}</b>　${E.mode === 'live' ? '<span class="tag live">EKO 測試規則服務</span>' : E.mode === 'mock' ? '<span class="tag">模擬引擎（本機驗收），不是 EKO 建議</span>' : '<span class="tag">測試替身，不是 EKO 建議</span>'}</p>
    <p class="sm mut" style="margin-bottom:12px">每一項旁邊標示來源：引擎／前端補充／待查證。</p>
    ${chart(R, prev && prev.R)}<p class="sm" style="margin:10px 0 18px">${esc(diffText(run, prev))}</p>
    ${U ? `<article class="act" style="border-color:#c0392b"><div class="hd" style="background:#ffd6e0;color:#3a0a12"><p class="sm" style="margin:0">最急：外部要求（合規）・期限 ${esc(U.due)}</p><h2 style="margin:4px 0 0">請「${esc(U.who)}」${esc(U.what)}</h2></div><div class="bd">
      <div><p class="k">為什麼急 <span class="tag">前端計算（Bridge）</span></p><p>${esc(U.why)}</p></div><div><p class="k">做完要決定什麼</p><p>${esc(U.then)}</p></div></div></article>` : ''}
    ${L ? `<p class="box sm" style="margin:14px 0"><b>兩者的關係</b> <span class="tag">EKO 固定對照表（附錄 B，L2-暫行）</span><br>${esc(L)}</p>` : ''}
    <article class="act" style="margin-top:14px"><div class="hd"><p class="sm" style="margin:0">商模策略・第一個行動</p><h2 style="margin:4px 0 0">請「${esc(M.who)}」${esc(M.what)}</h2></div><div class="bd">
    <div><p class="k">建議強化的商模 ${SRC('direction')}</p><p>${esc(E.direction)}</p></div>
    <div><p class="k">為什麼 ${SRC('basis')}</p>${(E.basis || []).length ? `<ul style="margin:0;padding-left:20px">${E.basis.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="mut">引擎回應中找不到依據欄位（待查證）。</p>'}</div>
    <div><p class="k">先動哪個元素、為什麼 ${MS}</p><p>${esc(M.why)}</p></div>
    <div><p class="k">做完如何決定下一步 ${MS}</p><p>${esc(M.then)}</p></div>
    <div><p class="k">證據缺口</p><p>問卷未答 ${R.missQ.length} 題${R.missQ.length ? '（' + esc(R.missQ.join('、')) + '）' : ''}；綠電：${esc(bs[0])}${b.state === 'missing' ? '（還缺：' + esc(b.miss.join('、')) + '）' : ''}</p></div>
    <p class="sm mut">交辦職能為草案（尚未經 Howard 核准）。引擎版本：${esc(E.version || (E.mode === 'test' ? '測試替身，無版本' : '待查證：回應沒有版本欄位'))}</p></div></article>`;
  if (S.tab === 'dims') body = chart(R, prev && prev.R) + `<div class="scroll" style="margin-top:12px"><table><thead><tr><th>構面</th><th>元素</th><th>自評平均</th><th>已答</th></tr></thead><tbody>${Object.entries(D.dims).map(([k, d]) => d.elements.map((e, i) => `<tr><td>${i ? '' : esc(d.name)}</td><td>${esc(e)} ${esc(D.elements[e])}</td><td>${f1(R.el[e].mean)}</td><td>${R.el[e].got}／${R.el[e].n}</td></tr>`).join('')).join('')}</tbody></table></div>
    <p class="sm" style="margin-top:10px">創新成果（Q34–Q36，不與構面混算）：${R.ip.map((v, i) => ['品質', '市場', '銷售'][i] + ' ' + (v || '未答')).join('、')}；創新類型（Q37）：${esc(R.it || '未答')}</p>`;
  if (S.tab === 'bridge') body = `<h2>${esc(bs[0])}</h2>${b.state === 'none' ? '<p>沒有填客戶的再生電力要求。</p>' : `<p>客戶要求：${b.pct ?? '—'}%・期限 <b>${esc(dl)}</b>・要求範圍一年用電 ${b.kwh != null ? f0(b.kwh) + ' 度' : '—'}</p>
    ${b.green != null ? `<div class="gb" style="height:22px;margin:14px 0" role="img" aria-label="目前 ${b.share.toFixed(1)}%，要求 ${b.pct}%"><i style="width:${Math.min(100, b.share)}%"></i><b style="left:${Math.min(100, b.pct)}%"></b></div><p>目前 ${b.share.toFixed(1)}%（${f0(b.green)} 度）${b.state === 'gap' ? `，還差約 <b>${f0(b.gap)}</b> 度` : '，已達要求'}；需要 ${f0(b.need)} 度</p>` : ''}
    ${b.dup ? `<p class="warn sm">綠電去重：憑證 ${f0(b.recExcluded)} 度來自同一批購電合約或自發電，已不重複計入。</p>` : ''}${b.miss.length ? `<p class="warn sm">還缺：${esc(b.miss.join('、'))}</p>` : ''}`}
    <p class="sm mut" style="margin-top:10px">期限只來自「外部要求與用電」的一個欄位；決策摘要、行動卡與此頁使用同一個值。</p>`;
  if (S.tab === 'ans') { const Q = QBY(); body = `<div class="scroll"><table><thead><tr><th>題號</th><th>題目</th><th>答案</th></tr></thead><tbody>${D.questions.map((q) => `<tr><td>${q.id}</td><td>${esc(q.text)}</td><td>${run.st.answers[q.id] ? esc(q.options.find((o) => o.v === run.st.answers[q.id]).t) : '<span class="mut">未答</span>'}</td></tr>`).join('')}</tbody></table></div>`; }
  if (S.tab === 'eng') { const rows = [['建議方向', (E.src || {}).direction], ['依據', (E.src || {}).basis], ['商模第一個行動', M.src === 'engine' ? 'engine' : 'frontend'], ['外部要求行動', 'frontend（Bridge 計算）'], ['引擎版本', (E.src || {}).version]];
    body = `<div class="box sm"><p>引擎：${E.mode === 'mock' ? '模擬引擎（本機驗收）' + esc(E.api) : E.mode === 'live' ? 'EKO 測試規則服務 ' + esc(E.api) : '測試替身（app.js testDouble；只驗證畫面，不是 EKO 規則）'}</p><p>產生時間：${esc(run.at)}</p>${E.keys ? `<p>回應欄位：${esc(E.keys.join('、'))}</p>` : ''}</div>
    <h3 style="margin-top:14px">欄位核對</h3><div class="scroll"><table><thead><tr><th>報告項目</th><th>來源</th></tr></thead><tbody>${rows.map(([a, v]) => `<tr><td>${esc(a)}</td><td>${esc(v === 'test' ? '測試替身' : /^engine/.test(v || '') ? '引擎：' + String(v).replace(/^engine:?/, '') : v === 'pending' ? '待查證：引擎未提供' : v === 'none' ? '無' : '前端補充')}</td></tr>`).join('')}</tbody></table></div><p class="sm mut" style="margin-top:8px">送引擎的欄位依現行網頁的請求組成；正式 API 規格與一筆獲准使用的實際回應到位後逐欄核對。</p>`; }
  return `<h2 style="margin-top:24px">${esc(run.st.profile.name || '未命名企業')}｜商模策略報告</h2><p class="sm mut">${esc(run.at)}・第 ${S.runs.filter((x) => x.st.profile.name === run.st.profile.name).length} 版</p>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${S.tab === k}" data-tab="${k}">${t}</button>`).join('')}</div>${body}
  <div class="nav"><button data-go="profile">修改答案</button><button data-go="home">回首頁</button></div>`;
}
function render() {
  const v = S.view; $('#status').innerHTML = `EKO AI 內部測試版・引擎：${LIVE ? 'EKO 測試規則服務（' + esc(API.replace('https://', '')) + '）' : '測試替身（不是 EKO 建議）'}・${esc(dataNotice)}・<a href="alerts.html" style="color:#fff">市場事件與警報</a>`;
  $('#app').innerHTML = v === 'home' ? vHome() : v === 'profile' ? vProfile() : /^s[0-4]$/.test(v) ? vSec(Number(v[1])) : v === 'bridge' ? vBridge() : vReport();
}
function go(v) { S.view = v; save(); render(); scrollTo(0, 0); }
document.addEventListener('change', (e) => {
  const t = e.target, id = t.id, P = { 'p-name': ['profile', 'name'], 'p-industry': ['profile', 'industry'], 'p-region': ['profile', 'region'], 'p-size': ['profile', 'size'], 'p-big': ['profile', 'bigCust'], 'g-ip': ['goals', 'ipPrimary'], 'g-hz': ['goals', 'horizon'], 'r-on': ['req', 'on'], 'r-pct': ['req', 'pct'], 'r-date': ['req', 'date'], 'w-kwh': ['power', 'kwh'], 'w-self': ['power', 'self'], 'w-ppa': ['power', 'ppa'], 'w-rec': ['power', 'rec'], 'w-from': ['power', 'recFrom'] };
  if (P[id]) { S[P[id][0]][P[id][1]] = t.value.trim(); save(); if (/^(r-|w-)/.test(id)) render(); return; }
  if (t.name && t.name.startsWith('a-')) { S.answers[t.name.slice(2)] = Number(t.value); save(); return; }
  if (t.dataset.sca) { const s = new Set(S.goals.sca); t.checked ? s.add(t.dataset.sca) : s.delete(t.dataset.sca); S.goals.sca = [...s]; save(); return; }
  if (t.dataset.fact) { const q = t.dataset.fact, k = Number(t.value); if (t.type === 'radio') S.facts[q] = [k]; else { const s = new Set(S.facts[q] || []); t.checked ? s.add(k) : s.delete(k); S.facts[q] = [...s]; } save(); }
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go) return go(b.dataset.go);
  if (b.dataset.tab) { S.tab = b.dataset.tab; save(); return render(); }
  if (b.dataset.act === 'reset') { const runs = S.runs; S = blank(); S.runs = runs; save(); return render(); }
  if (b.dataset.act === 'sample') { const fx = await fetch('data/test-firms.json').then((r) => r.json()); const f = fx.firms[0].engine_request; S.profile = { name: f.profile.name, industry: f.profile.industry, region: f.profile.region, size: f.profile.size || 'm', bigCust: f.profile.bigCust || '' }; S.answers = Object.assign({}, f.intake.answers); S.goals = { ipPrimary: f.intake.goals.ipPrimary, horizon: f.intake.goals.horizon, sca: f.intake.goals.sca || [] }; save(); return go('profile'); }
  if (b.dataset.act === 'gen') {
    const m = $('#gen-msg'), miss = []; if (!S.profile.name) miss.push('公司名稱'); if (!S.profile.industry) miss.push('產業'); if (!S.goals.ipPrimary) miss.push('最優先的創新成果');
    if (miss.length) { m.innerHTML = `<span class="warn">還需要：${esc(miss.join('、'))}</span>`; return; }
    b.disabled = true; b.textContent = '分析中…'; const R = compute(S);
    try { const E = await engine(S, R), U = urgentOf(S, R), M = bmActionOf(S, R, E), L = linkOf(R, E, U); S.runs.push({ at: new Date().toISOString(), st: JSON.parse(JSON.stringify({ profile: S.profile, goals: S.goals, answers: S.answers, req: S.req, power: S.power })), R, E, U, M, L }); if (S.runs.length > 12) S.runs.shift(); S.tab = 'sum'; go('report'); }
    catch (err) { b.disabled = false; b.textContent = '再試一次'; m.innerHTML = `<span class="warn">無法產生報告：連不上或被 EKO 測試規則服務拒絕（${esc(err.message)}）。您的答案都已保存。</span>`; }
  }
});
Promise.all([fetch('data/q37.json').then((r) => r.json()), fetch('data/codes.json').then((r) => r.json())]).then(([q, c]) => { D = q; C = c; S = load(); if (location.hash === '#report' && S.runs.length) S.view = 'report'; render(); }).catch((e) => { $('#app').innerHTML = '<p class="warn">題目資料讀取失敗：' + esc(e) + '</p>'; });
}
