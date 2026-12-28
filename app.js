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
const blank = () => ({ view: 'home', profile: { name: '', industry: '', region: '', size: '', bigCust: '', focus: '' }, goals: { ipPrimary: '', horizon: '', sca: [] }, answers: {}, facts: {}, req: { on: '', pct: '', date: '', text: '' }, power: { kwh: '', self: '', ppa: '', rec: '', recFrom: '' }, runs: [], tab: 'sum' });
const load = () => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch (_) { return blank(); } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v)), f0 = (n) => Math.round(n).toLocaleString('zh-TW'), f1 = (n) => (n == null ? '—' : n.toFixed(1));
const QBY = () => Object.fromEntries(D.questions.map((q) => [q.id, q]));

// ---------- 計算（描述性；不是 EKO 規則） ----------
const bridge = (st) => EKO_CORE.bridge(st);   // 共用：case-core.js（網頁與背景程序同一份）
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
const intakeOf = (st) => EKO_CORE.intakeOf(st);   // 依現行網頁送出的欄位組成（待已核准的 API 規格確認）
const dirOf = (j) => { try { const res = j.assessment.main.result, dc = res.decision, r = res.ranked || [], c = (res.candidates || []).find((x) => x.id === r[0]); const T = { NPDBM: '新產品開發', CRBM: '成本重組', NMPBM: '新市場滲透' }; if (!dc) return null; if (dc.type === 'insufficient') return '排不出方向'; if (!c) return dc.type; return (c.kind === 'maintain' ? '維持現有商業模式' : c.kind === 'strengthen' ? `強化「${T[c.theme] || c.theme}」` : `條件式轉型：加入「${T[c.theme] || c.theme}」`) + (dc.type === 'conditional' ? '（還有條件沒確認）' : dc.type === 'test' ? '（可先試辦）' : ''); } catch (_) { return null; } };
const pick = (o, paths) => { for (const p of paths) { const v = p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); if (v != null && !(Array.isArray(v) && !v.length)) return { path: p, v }; } return null; };
async function engine(st, R) {
  if (!LIVE) return testDouble(st, R);
  const body = JSON.stringify({ intake: intakeOf(st), profile: st.profile, at: new Date().toISOString(), prev: null });
  const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', body }); const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.error) throw new Error((j && j.error) || 'HTTP ' + r.status);
  return Object.assign(EKO_CORE.adapt(j, r.headers.get('x-eko-version')), { api: API });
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
  <div class="box" style="margin:18px 0;border-width:3px;border-color:var(--em)"><h2 style="margin-top:0">完整測試流程：從答案到警報</h2>
    <div class="flow" style="margin:10px 0"><div class="box"><h3>1. 填答並建立基準</h3><p class="sm">帶入北辰後可自行改答；送出後由 EKO 測試引擎產生基準報告。</p></div><div class="box"><h3>2. 送入測試事件</h3><p class="sm">從受控範本選一則市場事件送出，可以關閉頁面。</p></div><div class="box"><h3>3. 背景處理</h3><p class="sm">用這份答案與基準判斷適用性，必要時重評；康和為對照。</p></div><div class="box"><h3>4. 回來看結果</h3><p class="sm">重新開頁進同一個案，看警報、重評前後對照與證據來源。</p></div></div>
    <p class="sm mut">需要私有資料 repo 的 token（個案資料不放在公開網站）。全部為虛構測試資料。</p>
    <div class="nav" style="margin:10px 0 0"><button class="p" data-act="case-new">開始新個案（帶入北辰）</button>${S.caseId ? `<button data-act="case-open" data-id="${esc(S.caseId)}">回到個案 ${esc(S.caseId)}</button>` : ''}<button data-act="case-list">開啟其他個案</button></div><div id="case-list"></div></div>
  <h2>只看報告（不建立個案）</h2><div class="nav" style="margin-top:8px"><button data-go="profile" data-act="plain">開始填寫</button>${S.runs.length ? `<button data-go="report">看上次報告</button>` : ''}<button data-act="sample">帶入虛構範例（北辰電子）</button><button data-act="reset">清空重來</button></div></section>`;
}
function vProfile() {
  const p = S.profile, g = S.goals;
  return stepBar() + `<h2>企業資料</h2><div class="g2"><label class="f">公司名稱<input id="p-name" value="${esc(p.name)}" placeholder="例：北辰電子（虛構）"></label><label class="f">產業${sel('p-industry', C.INDUSTRIES, p.industry)}</label><label class="f">地區${sel('p-region', C.REGIONS, p.region)}</label><label class="f">員工人數${sel('p-size', C.SIZES, p.size)}</label><label class="f">是否有營收占比高的大客戶${sel('p-big', [['yes', '有'], ['no', '沒有']], p.bigCust)}</label><label class="f">目前主要的競爭方式（EKO 引擎必填）${sel('p-focus', C.FOCUS.map((x) => [x[0], x[1]]), p.focus || '')}</label></div>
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
  ${LIVE ? `<p class="warn sm">${esc(dataNotice)}</p>` : ''}<div class="nav"><button data-go="s4">上一步</button>${S.caseMode ? `<button class="p" data-act="gen">送出答案，建立${S.caseId ? '新版' : ''}基準（個案 ${esc(S.caseId || '新個案')}）</button>` : `<button class="p" data-act="gen">送出並產生報告</button>`}</div><p id="gen-msg" role="status"></p>`;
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
  return `<h2 style="margin-top:24px">${esc(run.st.profile.name || '未命名企業')}｜商模策略報告</h2><p class="sm mut">${esc(run.at)}・${run.case ? '個案 ' + esc(run.case) + '・第 ' + esc(run.rev) + ' 版答案的基準報告（EKO 測試引擎，背景程序產生）' : '第 ' + S.runs.filter((x) => x.st.profile.name === run.st.profile.name).length + ' 版'}</p>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" aria-selected="${S.tab === k}" data-tab="${k}">${t}</button>`).join('')}</div>${body}
  <div class="nav">${run.case ? `<button class="p" data-act="case-open" data-id="${esc(run.case)}">回到個案 ${esc(run.case)}</button>` : `<button data-go="profile">修改答案</button>`}<button data-go="home">回首頁</button></div>`;
}
// ---------- 個案流程：答案 → 基準 → 事件 → 警報（資料在有存取控制的私有 repo；背景程序在該 repo 的 GitHub Actions） ----------
const LOCALHOST = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const GH_API = (() => { if (LOCALHOST && qs.has('gh')) { try { const u = new URL(qs.get('gh')); if (['localhost', '127.0.0.1'].includes(u.hostname)) return u.origin; } catch (_) {} } return 'https://api.github.com'; })();
const DEF_REPO = 'gbyhoward-star/eko-ai-data', TKEY = 'eko_gh_token', RKEY = 'eko_gh_repo';
const GH = { repo: sessionStorage.getItem(RKEY) || localStorage.getItem(RKEY) || DEF_REPO, token: sessionStorage.getItem(TKEY) || localStorage.getItem(TKEY) || '', ok: false, err: '' };
let CS = null, TPL = null, POLL = null;   // CS：目前個案從後端讀到的資料
const b64e = (t) => { const u = new TextEncoder().encode(t); let s = ''; u.forEach((c) => { s += String.fromCharCode(c); }); return btoa(s); };
async function gh(method, pth, body) {
  const r = await fetch(GH_API + '/repos/' + GH.repo + (pth ? '/contents/' + pth : ''), { method, cache: 'no-store', headers: Object.assign({ Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404) return null;
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error('GitHub HTTP ' + r.status + (j && j.message ? '：' + j.message : '')); return j;
}
const ghRead = (pth) => ghRaw(pth);
async function ghRaw(pth) { const r = await fetch(GH_API + '/repos/' + GH.repo + '/contents/' + pth, { cache: 'no-store', headers: { Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github.raw+json' } }); if (r.status === 404) return null; if (!r.ok) throw new Error('GitHub HTTP ' + r.status); return r.json(); }
const ghList = async (pth) => { const j = await gh('GET', pth); return Array.isArray(j) ? j : []; };
const ghPut = (pth, obj, msg) => gh('PUT', pth, { message: msg, content: b64e(JSON.stringify(obj, null, 1) + '\n') });
async function connect() {
  GH.ok = false; GH.err = '';
  if (!GH.token) { GH.err = '請貼上 token'; return false; }
  try { const j = await gh('GET', ''); if (!j) throw new Error('找不到 ' + GH.repo + '（或 token 沒有這個 repo 的權限）');
    if (!j.private) throw new Error(GH.repo + ' 不是私有 repo：個案資料不能放在公開 repo，已停止');
    if (j.permissions && !j.permissions.push) throw new Error('token 沒有寫入權限（需要 Contents: Read and write）');
    GH.ok = true; return true; } catch (e) { GH.err = e.message; return false; }
}
const newId = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return 'EKO-C-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '-' + Math.random().toString(16).slice(2, 6).toUpperCase(); };
const revsOf = (ls) => ls.map((f) => (f.name.match(/^r(\d+)\.json$/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
async function loadCase(id) {
  const [st, ans, rqs] = await Promise.all([ghRead('cases/' + id + '/state.json'), ghList('cases/' + id + '/answers'), ghList('cases/' + id + '/requests')]);
  const revs = revsOf(ans), last = revs.length ? await ghRead('cases/' + id + '/answers/r' + revs[revs.length - 1] + '.json') : null;
  CS = { id, st: st || {}, revs, last, reqFiles: rqs.map((f) => f.name).sort(), at: new Date().toISOString() }; return CS;
}
async function submitCase() {
  const id = S.caseId || newId(), ans = await ghList('cases/' + id + '/answers'), rev = (revsOf(ans).pop() || 0) + 1;
  const snap = JSON.parse(JSON.stringify({ profile: S.profile, goals: S.goals, answers: S.answers, facts: S.facts, req: S.req, power: S.power }));
  await ghPut('cases/' + id + '/answers/r' + rev + '.json', { case_id: id, rev, submitted_at: new Date().toISOString(), by: '網頁', page: location.pathname, st: snap, intake: intakeOf(S), note: '虛構測試資料（TEST-ONLY）' }, id + '：第 ' + rev + ' 版答案');
  S.caseId = id; S.caseRev = rev; save(); history.replaceState(null, '', '?case=' + encodeURIComponent(id)); return id;
}
async function submitEvent(eid, ver) {
  const rev = CS.revs[CS.revs.length - 1], f = Date.now() + '-' + eid + '-v' + ver + '.json';
  await ghPut('cases/' + CS.id + '/requests/' + f, { case_id: CS.id, event_id: eid, version: ver, answers_rev: rev, submitted_at: new Date().toISOString(), by: '網頁' }, CS.id + '：送入受控事件 ' + eid + ' v' + ver);
  return f;
}
const ST_LBL = { done: ['完成', 'ok'], duplicate: ['重送同版本：不重複處理', ''], waiting_baseline: ['等待基準報告', ''], retry: ['引擎暫時錯誤，下一輪重試', ''], rejected: ['無法處理', ''] };
const SRC2 = (v) => /^engine/.test(v || '') ? `<span class="tag live">引擎</span>` : v === 'pending' ? '<span class="tag">待查證：引擎未提供</span>' : '<span class="tag">前端補充</span>';
function baseBox(B, label) {
  if (!B) return `<p class="box sm">${label}：等待背景程序產生（送出後約 1–2 分鐘；可以關閉頁面）。</p>`;
  if (B.status !== 'ok') return `<p class="warn sm">${label}：${B.status === 'retry' ? '引擎暫時錯誤，下一輪重試' : '無法產生'}（${esc(B.error)}）</p>`;
  const m = B.summary || {};
  return `<div class="box sm"><p><b>${label}</b>・第 ${B.rev} 版答案・${esc(new Date(B.at).toLocaleString('zh-TW'))}</p>
    <p style="font-size:18px;margin:6px 0"><b>${esc(m.direction)}</b> ${SRC2(m.src && m.src.direction)}</p>
    <p><span class="k">依據</span> ${SRC2(m.src && m.src.basis)}</p>${(m.basis || []).length ? `<ul style="margin:0 0 6px;padding-left:20px">${m.basis.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="mut">引擎回應沒有依據欄位（待查證）</p>'}
    ${(m.needs || []).length ? `<p><span class="k">引擎列出還需要補的資料</span> <span class="tag live">引擎</span></p><ul style="margin:0 0 6px;padding-left:20px">${m.needs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <p><span class="k">建議行動</span> ${SRC2(m.src && m.src.action)}</p>${(m.actions || []).length ? `<ul style="margin:0 0 6px;padding-left:20px">${m.actions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="mut">—</p>'}
    <p class="mut">引擎：${esc(B.label)}・版本：${esc(m.version || '引擎未回傳版本（待查證）')}${B.engine && B.engine.schema ? '・紀錄格式 ' + esc(B.engine.schema) : ''}・回應雜湊 ${esc((B.engine.response_sha256 || '').slice(0, 12))}</p>
    <div class="nav" style="margin:8px 0 0"><button data-act="case-report" data-rev="${B.rev}">看完整基準報告</button></div></div>`;
}
function alertCard(rv, st) {
  const n = (st.notices || []).find((x) => x.id === rv.id), ctl = (st.control || {})[rv.event.key] || null, d = rv.engine_diff, bd = rv.before_detail || {}, ad = rv.after_detail || null;
  const LV = { TRIGGER_M1: '觸發重評', ALERT: '補證提醒', OBSERVE: '只觀察', IGNORE: '不適用' };
  return `<article class="act" style="margin:14px 0"><div class="hd"${rv.m2_level === 'IGNORE' || rv.m2_level === 'OBSERVE' ? ' style="background:var(--card);color:var(--ink)"' : ''}><p class="sm" style="margin:0">${esc(rv.event.key)}・${esc(LV[rv.m2_level] || rv.m2_level)}・${n ? '已發站內通知' : '沒有通知'}</p><h2 style="margin:4px 0 0">${esc(rv.event.title)}</h2></div><div class="bd">
    <div><p class="k">發生什麼</p><p>${esc(rv.event.summary)}</p><p class="sm mut">證據 ${esc(rv.event.evidence)}・來源：${esc((rv.event.source || {}).name)}・發布 ${esc(rv.event.published_at || '—')}・生效 ${esc(rv.event.effective_at || '—')}</p></div>
    <div><p class="k">為什麼影響這家企業 <span class="tag">EKO 適用性判斷（草案規則）</span></p><p>${esc(rv.reason)}</p><p class="sm mut">${esc(rv.m2_reason)}</p></div>
    <div><p class="k">涉及哪些商模元素 <span class="tag">EKO 固定對照表（附錄 B，L2-暫行）</span></p><p>${rv.elements_direct.length ? esc(rv.elements_direct.join('、')) : '—'}${rv.elements_partial.length ? '；可能受影響（待驗證）：' + esc(rv.elements_partial.join('、')) : ''}</p></div>
    <div><p class="k">原建議變不變</p><p>${esc(rv.before)} → <b>${esc(rv.after)}</b>${rv.m2_level === 'TRIGGER_M1' && ad ? (rv.changed ? '（有變）' : '（不變）') : ''} ${ad ? SRC2('engine') : ''}</p>
      ${d ? `<p class="sm">引擎重新比較：${esc(d.conclusion || '—')}${d.reasons.length ? '；原因：' + esc(d.reasons.join('、')) : ''}</p>${d.changes.length ? `<ul class="sm" style="margin:0;padding-left:20px">${d.changes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}` : ''}
      ${rv.engine_error ? `<p class="warn sm">引擎無法重評：${esc(rv.engine_error)}</p>` : ''}</div>
    <div class="scroll"><p class="k">重評前後對照</p><table><thead><tr><th></th><th>基準（重評前）</th><th>重評後</th></tr></thead><tbody>
      <tr><td>方向</td><td>${esc(bd.direction || '—')}</td><td>${esc(ad ? ad.direction : '未重算')}</td></tr>
      <tr><td>依據</td><td class="sm">${esc((bd.basis || []).join('；') || '—')}</td><td class="sm">${esc(ad ? (ad.basis || []).join('；') || '—' : '—')}</td></tr>
      <tr><td>引擎要求補的資料</td><td class="sm">${esc((bd.needs || []).join('；') || '—')}</td><td class="sm">${esc(ad ? (ad.needs || []).join('；') || '—' : '—')}</td></tr>
      <tr><td>引擎版本</td><td class="sm">${esc(bd.version || '未回傳（待查證）')}</td><td class="sm">${esc(ad ? ad.version || '未回傳（待查證）' : '—')}</td></tr></tbody></table></div>
    <div><p class="k">請誰查什麼</p>${n ? `<ul style="margin:0;padding-left:20px">${n.actions.map((a) => `<li>請「${esc(a.who)}」${esc(a.what)}；${esc(a.then)} <span class="tag">交辦職能：草案</span></li>`).join('')}</ul>` : '<p class="mut">不需交辦（沒有通知）。</p>'}
      ${n && (n.engine_needs || []).length ? `<p class="sm">引擎列出的補件：${esc(n.engine_needs.join('；'))} <span class="tag live">引擎</span></p>` : ''}${(rv.pending || []).length ? `<p class="sm mut">仍待查：${esc(rv.pending.join('；'))}</p>` : ''}</div>
    <div><p class="k">證據來源</p><ul class="sm" style="margin:0;padding-left:20px"><li>基準：第 ${esc(rv.baseline_ref.rev)} 版答案（送出 ${esc(new Date(rv.baseline_ref.submitted_at).toLocaleString('zh-TW'))}），${esc(rv.baseline_ref.label)}，回應雜湊 ${esc(rv.baseline_ref.response_sha256.slice(0, 12))}</li>
      ${rv.engine ? `<li>重評：${esc(rv.engine.mock ? '模擬引擎（本機驗收）' : 'EKO 測試引擎 ' + rv.engine.api)}，${esc(rv.engine.at)}，回應雜湊 ${esc(rv.engine.response_sha256.slice(0, 12))}，請求帶入上一版報告（prev）</li>` : ''}
      <li>事件：${esc((rv.event.source || {}).name)}（受控測試輸入，虛構）</li></ul></div>
    ${ctl ? `<p class="box sm"><b>對照個案：${esc(ctl.name)}</b>・${ctl.error ? esc(ctl.error) : esc(LV[ctl.level] || ctl.level) + '・' + esc(ctl.reason) + '（' + esc(ctl.m2_reason) + '）'}</p>` : ''}
  </div></article>`;
}
function vConn() {
  return `<h2>連線到個案資料（私有）</h2><p>個案的答案、基準報告和警報存放在私有 repo，只有持有 token 的人讀得到。token 只存在這個分頁${localStorage.getItem(TKEY) ? '（以及您勾選記住的這台瀏覽器）' : ''}，不會寫進任何檔案。</p>
  <div class="g2"><label class="f">資料 repo<input id="gh-repo" value="${esc(GH.repo)}"></label><label class="f">GitHub fine-grained token<input id="gh-token" type="password" autocomplete="off" value="${esc(GH.token)}" placeholder="github_pat_…"></label></div>
  <label class="opt"><input type="checkbox" id="gh-rem"${localStorage.getItem(TKEY) ? ' checked' : ''}><span>在這台瀏覽器記住（共用電腦請勿勾選）</span></label>
  <p class="sm mut">token 設定：只選這一個 repo，權限 Contents: Read and write。</p>${GH.err ? `<p class="warn sm">${esc(GH.err)}</p>` : ''}
  <div class="nav"><button data-go="home">回首頁</button><button class="p" data-act="gh-connect">連線</button></div>`;
}
function vCase() {
  if (!CS) return '<p style="padding:30px 0">讀取個案中…</p>';
  const st = CS.st, B = st.baselines || {}, last = CS.revs[CS.revs.length - 1], cur = B[last], prevB = CS.revs.length > 1 ? B[CS.revs[CS.revs.length - 2]] : null, pf = CS.last ? CS.last.st.profile : {};
  const rq = CS.reqFiles.map((f) => [f, (st.requests || {})[f]]), rvs = (st.reevals || []).slice().reverse(), canEv = cur && cur.status === 'ok';
  const steps = [['填答並建立基準', CS.revs.length > 0 && cur && cur.status === 'ok'], ['送入測試事件', rq.length > 0], ['背景處理', rq.length > 0 && rq.every(([, r]) => r && ['done', 'duplicate', 'rejected'].includes(r.status))], ['看警報與重評', rvs.length > 0]];
  return `<h2 style="margin-top:24px">${esc(pf.name || '未命名企業')}｜個案 ${esc(CS.id)}</h2><div class="steps">${steps.map(([t, d]) => `<span class="${d ? 'done' : ''}">${esc(t)}</span>`).join('')}</div>
  <p class="sm mut">資料：${esc(GH.repo)}（私有）・讀取時間 ${esc(new Date(CS.at).toLocaleTimeString('zh-TW'))}・背景程序最後更新 ${st.updated_at ? esc(new Date(st.updated_at).toLocaleString('zh-TW')) : '尚未處理'}・此頁每 15 秒自動重新讀取</p>
  <h2>1. 答案與基準報告</h2><p class="sm">已送出 ${CS.revs.length} 版答案${CS.revs.length ? '（' + CS.revs.map((r) => '第 ' + r + ' 版' + (B[r] && B[r].status === 'ok' ? '：基準完成' : '')).join('、') + '）' : ''}。</p>
  ${baseBox(cur, '目前基準')}${prevB && prevB.status === 'ok' ? `<p class="sm" style="margin-top:8px">與上一版（第 ${prevB.rev} 版）比較：${esc(prevB.summary.direction)} → ${esc(cur && cur.summary ? cur.summary.direction : '—')}</p>` : ''}
  <div class="nav" style="margin:10px 0"><button data-act="case-edit">修改答案並建立新版基準</button></div>
  <h2>2. 送入受控測試事件</h2><p class="sm mut">只能從受控範本選擇（虛構，不是真實市場事件）。送出後可以關閉頁面；背景程序約 1–2 分鐘內處理，最遲每小時排程一次。同一事件同一版本只通知一次。</p>
  ${canEv ? `<div class="g2"><label class="f">事件${sel('ev-id', TPL.map((t) => [t.id, t.id + '：' + t.title]), S.evId || TPL[0].id, '請選擇事件')}</label><label class="f">事件版本<input id="ev-ver" inputmode="numeric" value="${esc(S.evVer || '1')}"></label></div>
    ${(() => { const t = TPL.find((x) => x.id === (S.evId || TPL[0].id)); return t ? `<p class="sm box" style="margin-top:8px">${esc(t.summary)}<br><span class="mut">範圍：${esc((t.scope.industries || []).join('、'))}／${esc((t.scope.regions || []).join('、'))}・證據：${esc(t.evidence_status)}</span></p>` : ''; })()}
    <div class="nav" style="margin:10px 0"><button class="p" data-act="ev-send">送出事件（以第 ${last} 版答案與基準判斷）</button></div><p id="ev-msg" role="status"></p>` : '<p class="box sm">基準報告完成後才能送入事件。</p>'}
  ${rq.length ? `<div class="scroll"><table><thead><tr><th>送出</th><th>事件</th><th>處理狀態</th><th>說明</th></tr></thead><tbody>${rq.map(([f, r]) => `<tr><td class="sm">${esc(new Date(Number(f.split('-')[0])).toLocaleString('zh-TW'))}</td><td>${esc(f.replace(/^\d+-/, '').replace(/\.json$/, ''))}</td><td>${r ? `<span class="tag ${(ST_LBL[r.status] || [])[1] || ''}">${esc((ST_LBL[r.status] || [r.status])[0])}</span>` : '<span class="tag">已送出，等待背景程序</span>'}</td><td class="sm">${esc(r ? r.note || '' : '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <h2>3. 警報與重評結果</h2><p class="sm">站內通知 ${(st.notices || []).length} 則・已判斷事件 ${rvs.length} 則</p>
  ${rvs.length ? rvs.map((r) => alertCard(r, st)).join('') : '<p class="mut">尚無。送入事件、背景處理完成後會出現在這裡。</p>'}
  <details style="margin:14px 0"><summary>處理紀錄</summary><ul class="sm">${(st.logs || []).slice(0, 40).map((l) => `<li>${esc(new Date(l.at).toLocaleString('zh-TW'))}｜${esc(l.text)}</li>`).join('')}</ul></details>
  <div class="nav"><button data-go="home">回首頁</button><button data-act="case-reload">重新讀取</button></div>`;
}
async function openCase(id) {
  clearInterval(POLL); S.caseId = id; S.view = 'case'; save(); CS = null; render();
  try { if (!TPL) TPL = (await fetch('data/event-templates.json').then((r) => r.json())).templates; await loadCase(id); } catch (e) { $('#app').innerHTML = `<p class="warn">讀取個案失敗：${esc(e.message)}</p><div class="nav"><button data-go="conn">重新連線</button></div>`; return; }
  render(); POLL = setInterval(async () => { if (S.view !== 'case' || document.hidden) return; const a = document.activeElement; if (a && ['INPUT', 'SELECT'].includes(a.tagName)) return; try { await loadCase(S.caseId); render(); } catch (_) {} }, 15000);
}
async function caseReport(rev) {
  const A = await ghRead('cases/' + CS.id + '/answers/r' + rev + '.json'), BF = await ghRead('cases/' + CS.id + '/baseline-r' + rev + '.json'), st = A.st, R = compute(st);
  const E = Object.assign(EKO_CORE.adapt(BF.response), { api: BF.meta.api, mode: BF.meta.mock ? 'mock' : 'live' }), U = urgentOf(st, R), M = bmActionOf(st, R, E), L = linkOf(R, E, U);
  S.runs.push({ at: BF.at, st, R, E, U, M, L, case: CS.id, rev }); if (S.runs.length > 12) S.runs.shift(); S.tab = 'sum'; go('report');
}
async function loadSample() { const fx = await fetch('data/test-firms.json').then((r) => r.json()); const f = fx.firms[0].engine_request; S.profile = { name: f.profile.name, industry: f.profile.industry, region: f.profile.region, size: f.profile.size || 'm', bigCust: f.profile.bigCust || '', focus: f.profile.focus || '' }; S.answers = Object.assign({}, f.intake.answers); S.goals = { ipPrimary: f.intake.goals.ipPrimary, horizon: f.intake.goals.horizon, sca: f.intake.goals.sca || [] }; save(); S.facts = {}; S.req = { on: '', pct: '', date: '', text: '' }; S.power = { kwh: '', self: '', ppa: '', rec: '', recFrom: '' }; save(); return go('profile'); }
function render() {
  const v = S.view, cm = S.caseMode && GH.ok; $('#status').innerHTML = cm ? `EKO AI 內部測試版・個案流程・引擎：EKO 測試引擎（由背景程序呼叫）・資料：${esc(GH.repo)}（私有）${S.caseId ? '・個案 ' + esc(S.caseId) : ''}` : `EKO AI 內部測試版・引擎：${LIVE ? 'EKO 測試規則服務（' + esc(API.replace('https://', '')) + '）' : '測試替身（不是 EKO 建議）'}・${esc(dataNotice)}・<a href="alerts.html" style="color:#fff">市場事件與警報</a>`;
  $('#app').innerHTML = v === 'home' ? vHome() : v === 'conn' ? vConn() : v === 'case' ? vCase() : v === 'profile' ? vProfile() : /^s[0-4]$/.test(v) ? vSec(Number(v[1])) : v === 'bridge' ? vBridge() : vReport();
}
function go(v) { S.view = v; save(); render(); scrollTo(0, 0); }
document.addEventListener('change', (e) => {
  const t0 = e.target;
  if (t0.id === 'gh-repo') { GH.repo = t0.value.trim(); return; }
  if (t0.id === 'gh-token') { GH.token = t0.value.trim(); return; }
  if (t0.id === 'ev-id') { S.evId = t0.value; save(); return render(); }
  if (t0.id === 'ev-ver') { S.evVer = t0.value.trim(); save(); return; }
  const t = e.target, id = t.id, P = { 'p-name': ['profile', 'name'], 'p-industry': ['profile', 'industry'], 'p-region': ['profile', 'region'], 'p-size': ['profile', 'size'], 'p-big': ['profile', 'bigCust'], 'p-focus': ['profile', 'focus'], 'g-ip': ['goals', 'ipPrimary'], 'g-hz': ['goals', 'horizon'], 'r-on': ['req', 'on'], 'r-pct': ['req', 'pct'], 'r-date': ['req', 'date'], 'w-kwh': ['power', 'kwh'], 'w-self': ['power', 'self'], 'w-ppa': ['power', 'ppa'], 'w-rec': ['power', 'rec'], 'w-from': ['power', 'recFrom'] };
  if (P[id]) { S[P[id][0]][P[id][1]] = t.value.trim(); save(); if (/^(r-|w-)/.test(id)) render(); return; }
  if (t.name && t.name.startsWith('a-')) { S.answers[t.name.slice(2)] = Number(t.value); save(); return; }
  if (t.dataset.sca) { const s = new Set(S.goals.sca); t.checked ? s.add(t.dataset.sca) : s.delete(t.dataset.sca); S.goals.sca = [...s]; save(); return; }
  if (t.dataset.fact) { const q = t.dataset.fact, k = Number(t.value); if (t.type === 'radio') S.facts[q] = [k]; else { const s = new Set(S.facts[q] || []); t.checked ? s.add(k) : s.delete(k); S.facts[q] = [...s]; } save(); }
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.act === 'plain') { S.caseMode = false; save(); }
  if (b.dataset.go) { if (b.dataset.go !== 'case') clearInterval(POLL); return go(b.dataset.go); }
  if (b.dataset.tab) { S.tab = b.dataset.tab; save(); return render(); }
  if (b.dataset.act === 'case-new') { S.caseMode = true; S.caseId = ''; S.caseRev = 0; save(); if (!GH.ok && !(await connect())) { S.after = 'new'; return go('conn'); } return loadSample(); }
  if (b.dataset.act === 'case-open') { S.caseMode = true; save(); if (!GH.ok && !(await connect())) { S.after = 'open:' + b.dataset.id; return go('conn'); } return openCase(b.dataset.id); }
  if (b.dataset.act === 'case-list') { if (!GH.ok && !(await connect())) { S.after = 'list'; return go('conn'); } const ls = (await ghList('cases')).filter((x) => x.type === 'dir').map((x) => x.name).sort().reverse(); $('#case-list').innerHTML = ls.length ? `<div class="nav" style="margin:10px 0 0">${ls.slice(0, 12).map((x) => `<button data-act="case-open" data-id="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '<p class="sm mut">尚無個案。</p>'; return; }
  if (b.dataset.act === 'gh-connect') { GH.repo = ($('#gh-repo') || {}).value?.trim() || GH.repo; GH.token = ($('#gh-token') || {}).value?.trim() || ''; b.disabled = true; b.textContent = '連線中…';
    if (!(await connect())) return render();
    sessionStorage.setItem(TKEY, GH.token); sessionStorage.setItem(RKEY, GH.repo); if (($('#gh-rem') || {}).checked) { localStorage.setItem(TKEY, GH.token); localStorage.setItem(RKEY, GH.repo); } else localStorage.removeItem(TKEY);
    const a = S.after || ''; S.after = ''; S.caseMode = true; save(); if (a === 'new') return loadSample(); if (a.startsWith('open:')) return openCase(a.slice(5)); if (S.caseId) return openCase(S.caseId); return go('home'); }
  if (b.dataset.act === 'case-edit') { clearInterval(POLL); const L0 = CS && CS.last; if (L0) { Object.assign(S, JSON.parse(JSON.stringify({ profile: L0.st.profile, goals: L0.st.goals, answers: L0.st.answers, facts: L0.st.facts || {}, req: L0.st.req, power: L0.st.power }))); } S.caseMode = true; save(); return go('profile'); }
  if (b.dataset.act === 'case-reload') { await loadCase(S.caseId); return render(); }
  if (b.dataset.act === 'case-report') { b.disabled = true; try { await caseReport(Number(b.dataset.rev)); } catch (err) { b.disabled = false; alert('讀取基準報告失敗：' + err.message); } return; }
  if (b.dataset.act === 'ev-send') { const m = $('#ev-msg'), eid = ($('#ev-id') || {}).value, ver = Number(($('#ev-ver') || {}).value);
    if (!eid || !(ver >= 1 && Number.isInteger(ver))) { m.innerHTML = '<span class="warn">請選擇事件，版本須為正整數</span>'; return; }
    b.disabled = true; b.textContent = '送出中…'; try { const f = await submitEvent(eid, ver); await loadCase(CS.id); render(); $('#ev-msg').innerHTML = `<span class="box sm" style="display:block">已送出 ${esc(eid)} v${ver}（${esc(f)}）。背景程序處理中，可以關閉頁面；稍後回到這個網址查看結果。</span>`; } catch (err) { b.disabled = false; b.textContent = '再試一次'; m.innerHTML = `<span class="warn">送出失敗：${esc(err.message)}</span>`; } return; }
  if (b.dataset.act === 'reset') { const runs = S.runs; S = blank(); S.runs = runs; save(); return render(); }
  if (b.dataset.act === 'sample') { S.caseMode = false; return loadSample(); }
  if (b.dataset.act === 'gen') {
    const m = $('#gen-msg'), miss = []; if (!S.profile.name) miss.push('公司名稱'); if (!S.profile.industry) miss.push('產業'); if (!S.goals.ipPrimary) miss.push('最優先的創新成果');
    if (miss.length) { m.innerHTML = `<span class="warn">還需要：${esc(miss.join('、'))}</span>`; return; }
    if (S.caseMode) { if (!S.profile.focus) { m.innerHTML = '<span class="warn">還需要：目前主要的競爭方式（EKO 引擎必填）</span>'; return; }
      if (!GH.ok && !(await connect())) { S.after = ''; return go('conn'); }
      b.disabled = true; b.textContent = '送出中…'; try { const id = await submitCase(); return openCase(id); } catch (err) { b.disabled = false; b.textContent = '再試一次'; m.innerHTML = `<span class="warn">送出失敗：${esc(err.message)}。您的答案都已保存在這台瀏覽器。</span>`; return; } }
    b.disabled = true; b.textContent = '分析中…'; const R = compute(S);
    try { const E = await engine(S, R), U = urgentOf(S, R), M = bmActionOf(S, R, E), L = linkOf(R, E, U); S.runs.push({ at: new Date().toISOString(), st: JSON.parse(JSON.stringify({ profile: S.profile, goals: S.goals, answers: S.answers, req: S.req, power: S.power })), R, E, U, M, L }); if (S.runs.length > 12) S.runs.shift(); S.tab = 'sum'; go('report'); }
    catch (err) { b.disabled = false; b.textContent = '再試一次'; m.innerHTML = `<span class="warn">無法產生報告：連不上或被 EKO 測試規則服務拒絕（${esc(err.message)}）。您的答案都已保存。</span>`; }
  }
});
Promise.all([fetch('data/q37.json').then((r) => r.json()), fetch('data/codes.json').then((r) => r.json())]).then(([q, c]) => { D = q; C = c; S = load(); if (location.hash === '#report' && S.runs.length) S.view = 'report'; const cid = qs.get('case'); if (cid && /^EKO-C-[0-9A-Za-z-]+$/.test(cid)) { S.caseMode = true; S.caseId = cid; connect().then((okc) => { if (okc) openCase(cid); else { S.after = 'open:' + cid; go('conn'); } }); return; } if (S.view === 'case' || S.view === 'conn') S.view = 'home'; render(); }).catch((e) => { $('#app').innerHTML = '<p class="warn">題目資料讀取失敗：' + esc(e) + '</p>'; });
}
