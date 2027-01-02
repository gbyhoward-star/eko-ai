#!/usr/bin/env node
// EKO 個案背景程序（在私有資料 repo 的 GitHub Actions 執行；TEST-ONLY）
// 讀：DATA_DIR/cases/<個案>/answers/r<版>.json（網頁送出的答案與引擎輸入）、cases/<個案>/requests/*.json（網頁送入的受控事件）
// 做：每一版答案 → /v1/generate 產生基準（prev=null）；每則事件 → 依這個個案該版答案判斷適用性與證據 → 需要時以同一份答案＋該版基準報告（prev）重評
//     同一事件版本只通知一次；康和（虛構對照企業）每則事件一起判斷，留下判斷理由。
// 寫：cases/<個案>/state.json（摘要）、cases/<個案>/baseline-r<版>.json（完整基準回應，重評用）、control/KANGHE-baseline.json
// 程式碼與事件範本來自公開 repo（CODE_DIR）；個案資料只在私有資料 repo（DATA_DIR）。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { createRequire } from 'node:module';
const req = createRequire(import.meta.url), P = req('./eko-proc.cjs'), K = req('../case-core.js'), FB = req('../feedback-core.js'), SJ = req('./signal-judge.cjs');
const CODE = new URL('..', import.meta.url).pathname, DATA = path.resolve(process.env.DATA_DIR || '.');
const API = (process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev').replace(/\/$/, '');
const MAX_TRIES = Number(process.env.EKO_MAX_TRIES || 24);
const now = () => new Date().toISOString(), sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const by = process.env.GITHUB_ACTIONS ? 'GitHub Actions（私有資料 repo）' : '本機執行';
const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), wr = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const ok = (f) => fs.existsSync(f);
let TPL, CODES, FX;
try { TPL = rd(CODE + 'data/event-templates.json').templates; CODES = rd(CODE + 'data/codes.json'); FX = rd(CODE + 'data/test-firms.json'); }
catch (e) { console.error('程式端資料讀取失敗，停止：' + e.message); process.exit(2); }
const CRITERIA_OK = ['multi', 'persist', 'competitor', 'standard'];
const LBL = Object.fromEntries((CODES.INDUSTRIES || []).map(([k, t]) => [k, t]));
class EngineError extends Error { constructor(m, transient, status) { super(m); this.transient = transient; this.status = status; } }

async function gen(intake, prev) {
  const body = JSON.stringify({ intake, profile: intake.profile, at: now(), prev: prev ? { report: prev.report, ledger: prev.ledger, assessment: prev.assessment } : null });
  let r, t; try { r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); t = await r.text(); } catch (e) { throw new EngineError('連不上引擎：' + e.message, true, 0); }
  let j = null; try { j = JSON.parse(t); } catch (_) {}
  const detail = j && j.error ? '：' + String(j.error).slice(0, 160) : '';
  if (r.status >= 500 || r.status === 429) throw new EngineError('引擎暫時錯誤 HTTP ' + r.status + detail, true, r.status);
  if (!r.ok || !j || j.error) throw new EngineError('引擎拒絕 HTTP ' + r.status + detail, false, r.status);
  const hv = r.headers.get('x-eko-version');
  return { j, meta: { api: API, at: now(), status: r.status, request_sha256: sha(body), response_sha256: sha(t), engine_version: K.adapt(j, hv).version, version_source: K.adapt(j, hv).src.version, schema: (j.ledger || {}).schema || null, mock: !!j.MOCK } };
}
const label = (m) => (m.mock ? '模擬引擎（本機驗收，不是 EKO 規則）' : 'EKO 測試引擎 ' + m.api.replace('https://', '')) + '，' + m.at;
const summ = (j) => { const a = K.adapt(j); return { direction: a.direction, decision: a.decision, basis: a.basis, needs: a.needs, actions: a.engine_action, version: a.version, src: a.src, sample: a.sample, bridge_version: a.bridge_version, bridge_commit: a.bridge_commit, inputs_hash: (j.ledger || {}).inputs_hash || null }; };

// 對照企業（康和，虛構）：基準快取一次
const KF = FX.firms.find((f) => f.id === 'KANGHE');
async function controlBase() {
  const f = path.join(DATA, 'control/KANGHE-baseline.json'); if (ok(f)) return rd(f);
  const b = await gen(KF.engine_request.intake, null); const o = { at: now(), meta: b.meta, summary: summ(b.j), response: b.j }; wr(f, o); return o;
}

// 回饋重評：同一個案、同一事件版本的重評輸入（答案＋事件訊號），加上已確認可用的回饋欄位；prev＝上一版建議（事件重評或上一次回饋重評）
const readLedger = (dir) => { const d = path.join(dir, 'feedback'); return ok(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => rd(path.join(d, f))).sort((a, b) => a.seq - b.seq) : []; };
async function feedbackReeval(id, dir, st, rf, Q, log) {
  const k = Q.event_key + '--fb-' + Q.feedback_id;
  if (st.processed[k]) { st.requests[rf] = { status: 'duplicate', at: now(), event_key: k, note: '同一筆回饋已重評過，不重複' }; return; }
  const base = path.join(dir, 'reeval-' + Q.event_key + '.json'); if (!ok(base)) { st.requests[rf] = { status: 'rejected', at: now(), event_key: k, note: '找不到事件重評的輸入（' + Q.event_key + '）' }; return; }
  const E = rd(base), ledger = readLedger(dir), seqOf = (x) => (ledger.find((y) => y.id === x) || {}).seq || 0, fus = st.followups.filter((x) => x.event_key === Q.event_key);
  // 補排較晚時：較新的回饋重評已包含這一筆，不再用較舊的資料重評一次（避免蓋掉最新建議）
  const newer = fus.find((x) => seqOf(x.feedback_id) > seqOf(Q.feedback_id));
  if (newer) { st.processed[k] = { at: now(), request: rf, covered_by: newer.feedback_id }; delete st.pending[k]; st.requests[rf] = { status: 'duplicate', at: now(), event_key: k, note: '回饋重評 ' + newer.feedback_id + ' 已包含這一筆，不重複重評' }; log('feedback', k + '：' + st.requests[rf].note, Q.event_key); return; }
  const F = FB.engineFields(ledger, Q.event_key, Q.feedback_id);   // 只採用這則事件的證據與成果，加上企業共用目標
  const prevFile = fus.length ? path.join(dir, fus[fus.length - 1].file) : base, prev = rd(prevFile).response;
  const it = JSON.parse(JSON.stringify(E.intake)); it.goals = it.goals || {};
  if (F['goals.lastRound']) it.goals.lastRound = F['goals.lastRound'];
  if (F['goals.target']) it.goals.target = F['goals.target'];
  const T0 = TPL.find((t) => t.id === Q.event_key.replace(/_v\d+$/, '')), sk = T0 && it.signals && it.signals[T0.eko_signal.key] ? T0.eko_signal.key : null;
  const sig0 = sk ? [].concat(it.signals[sk].criteria || []) : [];
  if (sk && F.criteria.length) it.signals[sk].criteria = sig0.concat(F.criteria.filter((c) => !sig0.includes(c)));
  const sent = { 'goals.lastRound': it.goals.lastRound || null, 'goals.target': F['goals.target'] || null, 'goals.target_id': F['goals.target_id'], 'goals.target_scope': F['goals.target_scope'], criteria: sk ? it.signals[sk].criteria : [] };
  try {
    const a = await gen(it, prev), file = 'reeval-' + k + '.json', d = K.diffOf(a.j) || {}, sm = summ(a.j);
    wr(path.join(dir, file), { case_id: id, event_key: Q.event_key, feedback_id: Q.feedback_id, prev_file: path.basename(prevFile), at: a.meta.at, meta: a.meta, engine_fields_sent: sent, intake: it, response: a.j });
    const notes = ((a.j.report || {}).sw || {}).notes || [], reasons = (d.reasons || []).map((r) => (typeof r === 'string' ? r : r.text));
    const eng = { direction: sm.direction, conclusion: d.conclusion || null, changed: typeof d.changed === 'boolean' ? d.changed : !!d.strategyChanged, reasons, notes, label: label(a.meta) };
    const fu = { key: k, event_key: Q.event_key, feedback_id: Q.feedback_id, at: now(), file, prev_file: path.basename(prevFile), engine_fields_sent: sent, excluded: F.excluded, engine: eng, report: FB.followup(ledger.filter((x) => x.seq <= (ledger.find((y) => y.id === Q.feedback_id) || {}).seq), eng, sig0, Q.event_key) };
    st.followups.push(fu); st.processed[k] = { at: now(), request: rf }; delete st.pending[k];
    st.requests[rf] = { status: 'done', at: now(), event_key: k, note: '回饋重評完成：' + (eng.conclusion || eng.direction) };
    log('feedback', k + '：以回饋重評（送入 ' + JSON.stringify(sent) + '）→ ' + (eng.conclusion || eng.direction), Q.event_key);
  } catch (e) {
    if (e.transient) { const p = st.pending[k] = st.pending[k] || { tries: 0, first_at: now() }; p.tries++; p.last_error = e.message; st.requests[rf] = { status: p.tries < MAX_TRIES ? 'retry' : 'rejected', at: now(), event_key: k, note: e.message }; }
    else st.requests[rf] = { status: 'rejected', at: now(), event_key: k, note: '引擎拒絕：' + e.message };
    log('feedback', k + '：回饋重評失敗（' + e.message + '）', Q.event_key);
  }
}

// 市場訊號（管理員審閱後送交）：先判斷適用、不適用或證據不足；只有適用才重評並發警報。
// 同一個案、同一訊號最多一次重評與一則警報：已重評過就不再處理，即使後來的版本改了分類。
async function signalEval(id, dir, st, rf, Q, log) {
  const ev = Q.event || {}, sid = String(ev.id || ''), k = P.key(ev), R0 = st.requests[rf], end = (status, note, more) => { st.requests[rf] = Object.assign({ status, at: now(), event_key: k, submitted_at: Q.submitted_at, note }, more || {}); };
  if (!/^SG-[0-9A-F]{16}$/.test(sid) || !(Number(ev.version) >= 1) || !ev.review) return end('rejected', '訊號格式不符，或沒有審閱紀錄');
  st.signals = st.signals || []; const done = st.signals.find((x) => x.signal_id === sid && x.verdict === 'APPLICABLE');
  if (done || st.processed[k]) { const d = done || st.signals.find((x) => x.key === k) || {}; end('duplicate', done ? '同一訊號已重評過（' + done.at + '），不重複重評、不重複警報' : '同一訊號版本已判斷過，不重複處理'); log('signal', k + '：' + st.requests[rf].note, d.key || k); return; }
  const rev = Number(Q.answers_rev), B = st.baselines[rev];
  if (!B || B.status !== 'ok') { const no = !B ? false : B.status === 'rejected'; if (!R0 || R0.status !== (no ? 'rejected' : 'waiting_baseline')) end(no ? 'rejected' : 'waiting_baseline', no ? '第 ' + rev + ' 版基準無法產生，訊號無法判斷' : '等待第 ' + rev + ' 版基準報告'); return; }
  const A = rd(path.join(dir, 'answers', 'r' + rev + '.json')), pf = A.intake.profile || {}, j = SJ.judge(ev, A.intake, { ind: LBL, reg: Object.fromEntries((CODES.REGIONS || []).map(([a, b]) => [a, b])) });
  const bref = { rev, at: B.at, submitted_at: B.submitted_at, response_sha256: B.engine.response_sha256, answers_sha256: B.answers_sha256, label: B.label };
  const evd = { key: k, title: ev.title, summary: ev.summary, source: ev.source, evidence_status: ev.evidence_status, evidence: j.evidence, published_at: ev.published_at, effective_at: ev.effective_at, status: ev.status || 'unknown', status_label: SJ.STATUS[ev.status] || '', scope: ev.scope, conditions: ev.conditions || [], carbon: ev.carbon || null, review: ev.review, hits: ev.hits || [], content_sha256: ev.content_sha256, note: ev.note || '' };
  const rec = Object.assign({ key: k, signal_id: sid, version: Number(ev.version), at: now(), baseline_ref: bref, event: evd, request: rf, alert_id: null }, j);
  const close = () => { st.signals = st.signals.filter((x) => x.key !== k).concat([rec]); st.processed[k] = { at: now(), level: j.verdict, baseline_rev: rev, request: rf }; delete st.pending[k]; };
  if (j.verdict !== 'APPLICABLE') { close(); end('done', j.verdict_label + '：' + j.why, { level: j.verdict }); return log('signal', k + '：' + j.verdict_label + '（' + j.why + '）；不重評、不發警報', k); }
  const base = rd(path.join(dir, B.file)), b = SJ.buildIntake(A.intake, ev, j); let a;
  try { a = await gen(b.intake, base.response); }
  catch (e) {
    const p = st.pending[k] = st.pending[k] || { tries: 0, first_at: now() }; p.tries++; p.last_at = now(); p.last_error = e.message;
    if (e.transient && p.tries < MAX_TRIES) { end('retry', '引擎暫時錯誤，下一輪重試（' + e.message + '）'); return log('retry', k + '：' + e.message + '，保留待重評', k); }
    rec.verdict = 'ENGINE_FAILED'; rec.verdict_label = '適用，但引擎無法重評'; rec.why += '；引擎無法重評：' + e.message; rec.missing = ['EKO 引擎的重評結果']; close(); end('rejected', rec.verdict_label + '：' + e.message); return log('signal', k + '：' + st.requests[rf].note + '，不發警報', k);
  }
  const after = summ(a.j), diff = K.diffOf(a.j), nid = id + '__' + k, name = pf.name || id, al = SJ.alertOf(ev, j, A.intake, b, B.summary, after, diff, a.j, a.meta.at), eng = '引擎結論：' + (al.engine.conclusion || '沒有回傳結論') + '（重評後方向「' + after.direction + '」）';
  wr(path.join(dir, 'reeval-' + k + '.json'), { case_id: id, event_key: k, baseline_rev: rev, at: a.meta.at, meta: a.meta, intake: b.intake, response: a.j });
  // 重評與警報沿用既有的同一份處理（process），再附上三問
  const firm = { id, name, industry: pf.industry, industry_label: LBL[pf.industry] || pf.industry, region: pf.region, big_customer: pf.bigCust === 'yes', baseline: { source: B.label, direction: B.summary.direction } };
  const o = P.process(ev, [firm], { [nid]: { before_dir: B.summary.direction, after_dir: after.direction, reasons: (diff && diff.reasons) || [], meta: { label: label(a.meta), ...a.meta } } }, st.notices.map((n) => n.id), now()), rv = o.reevals[0];
  Object.assign(rv, { kind: 'signal', reason: j.why, changed: al.engine.changed, baseline_ref: bref, before_detail: B.summary, after_detail: after, engine_diff: diff, engine: a.meta, engine_error: null, event: Object.assign({ signal: { key: j.signal } }, evd), signal_alert: al });
  st.reevals = st.reevals.filter((x) => x.id !== nid).concat([rv]);
  for (const n of o.notices) if (!st.notices.some((x) => x.id === n.id)) st.notices.push(Object.assign(n, { kind: 'signal', signal_id: sid, why: j.why, strategy: eng, actions: [al.next], baseline_ref: bref, engine_diff: diff, engine_needs: after.needs, engine_actions: after.actions, by }));
  rec.alert_id = nid; rec.reeval_file = 'reeval-' + k + '.json'; close(); end('done', '適用：重評完成，已發一則站內警報', { level: 'APPLICABLE' });
  log('signal', k + '：適用（' + j.why + '）；' + b.note.join('、') + '；重評完成，' + eng + '；已發站內警報', k);
}

const cases = ok(path.join(DATA, 'cases')) ? fs.readdirSync(path.join(DATA, 'cases')).filter((d) => /^EKO-C-[0-9A-Za-z-]+$/.test(d)) : [];
let touched = 0;
for (const id of cases) {
  const dir = path.join(DATA, 'cases', id), SF = path.join(dir, 'state.json');
  let st; try { st = ok(SF) ? rd(SF) : {}; } catch (e) { console.error(id + '：state.json 損壞，略過此個案（不覆寫）'); continue; }
  st = Object.assign({ case_id: id, baselines: {}, requests: {}, processed: {}, reevals: [], notices: [], control: {}, pending: {}, followups: [], logs: [] }, st);
  const log = (step, text, ev) => st.logs.unshift({ at: now(), step, event: ev || null, text, by });
  const before = JSON.stringify(st);
  const revs = ok(path.join(dir, 'answers')) ? fs.readdirSync(path.join(dir, 'answers')).map((f) => (f.match(/^r(\d+)\.json$/) || [])[1]).filter(Boolean).map(Number).sort((a, b) => a - b) : [];
  // 1) 每一版答案產生基準
  for (const rev of revs) {
    const B = st.baselines[rev]; if (B && (B.status === 'ok' || B.status === 'rejected')) continue;
    let A; try { A = rd(path.join(dir, 'answers', 'r' + rev + '.json')); } catch (e) { st.baselines[rev] = { rev, status: 'rejected', error: '答案檔格式錯誤：' + e.message, at: now() }; continue; }
    try {
      const b = await gen(A.intake, null), file = 'baseline-r' + rev + '.json';
      wr(path.join(dir, file), { case_id: id, rev, at: b.meta.at, meta: b.meta, response: b.j });
      st.baselines[rev] = { rev, status: 'ok', at: b.meta.at, submitted_at: A.submitted_at, source: A.source || null, page: A.page || null, answers_sha256: sha(JSON.stringify(A.intake)), file, engine: b.meta, label: label(b.meta), summary: summ(b.j) };
      log('baseline', '第 ' + rev + ' 版答案 → 基準報告完成（' + label(b.meta) + '）');
    } catch (e) {
      const p = (B && B.tries) || 0;
      st.baselines[rev] = { rev, status: e.transient && p + 1 < MAX_TRIES ? 'retry' : 'rejected', tries: p + 1, error: e.message, at: now() };
      log('baseline', '第 ' + rev + ' 版答案 → 基準' + (st.baselines[rev].status === 'retry' ? '暫時無法產生，下一輪重試' : '無法產生') + '（' + e.message + '）');
    }
  }
  // 2) 事件請求
  const rq = ok(path.join(dir, 'requests')) ? fs.readdirSync(path.join(dir, 'requests')).filter((f) => f.endsWith('.json')).sort() : [];
  for (const rf of rq) {
    const R0 = st.requests[rf]; if (R0 && ['done', 'duplicate', 'rejected'].includes(R0.status)) continue;
    let Q; try { Q = rd(path.join(dir, 'requests', rf)); } catch (e) { st.requests[rf] = { status: 'rejected', at: now(), note: '請求檔格式錯誤' }; continue; }
    if (Q.type === 'feedback') { await feedbackReeval(id, dir, st, rf, Q, log); continue; }
    if (Q.type === 'signal') { await signalEval(id, dir, st, rf, Q, log); continue; }
    const T = TPL.find((t) => t.id === Q.event_id), ver = Number(Q.version);
    if (!T || !(ver >= 1)) { st.requests[rf] = { status: 'rejected', at: now(), note: '不是受控事件範本或版本無效：' + Q.event_id + ' v' + Q.version }; log('request', st.requests[rf].note); continue; }
    const ev = Object.assign(JSON.parse(JSON.stringify(T)), { version: ver }), k = P.key(ev);
    if (st.processed[k]) { st.requests[rf] = { status: 'duplicate', at: now(), event_key: k, submitted_at: Q.submitted_at, note: '同一事件版本已處理過（' + st.processed[k].at + '），不重複通知' }; log('resend', k + '：重送同一版本，不重複處理、不重複通知', k); continue; }
    const rev = Number(Q.answers_rev), B = st.baselines[rev];
    if (!B || B.status !== 'ok') { st.requests[rf] = Object.assign({}, R0, { status: B && B.status === 'rejected' ? 'rejected' : 'waiting_baseline', at: now(), event_key: k, note: B && B.status === 'rejected' ? '第 ' + rev + ' 版基準無法產生，事件無法判斷' : '等待第 ' + rev + ' 版基準報告' }); continue; }
    const A = rd(path.join(dir, 'answers', 'r' + rev + '.json')), base = rd(path.join(dir, B.file)), pf = A.intake.profile || {};
    const firm = { id, name: pf.name || id, industry: pf.industry, industry_label: LBL[pf.industry] || pf.industry, region: pf.region, big_customer: pf.bigCust === 'yes', baseline: { source: B.label, direction: B.summary.direction } };
    const pre = P.process(ev, [firm], {}, [], now()), rv0 = pre.reevals[0], runs = {}; let eng = null, engErr = null, retry = false;
    if (rv0.m2_level === 'TRIGGER_M1') {
      const bad = ((ev.eko_signal.value || {}).criteria || []).filter((c) => !CRITERIA_OK.includes(c));
      if (bad.length) engErr = '事件訊號的結構性判準含引擎未定義的值（' + bad.join('、') + '）';
      else {
        const it = JSON.parse(JSON.stringify(A.intake)); it.signals = it.signals || {}; it.signals[ev.eko_signal.key] = Object.assign({}, ev.eko_signal.value);
        try { const a = await gen(it, base.response); eng = { meta: a.meta, summary: summ(a.j), diff: K.diffOf(a.j) }; wr(path.join(dir, 'reeval-' + k + '.json'), { case_id: id, event_key: k, baseline_rev: rev, at: a.meta.at, meta: a.meta, intake: it, response: a.j }); runs[rv0.id] = { before_dir: B.summary.direction, after_dir: eng.summary.direction, reasons: (eng.diff && eng.diff.reasons) || [], meta: { label: label(a.meta), ...a.meta } }; delete st.pending[k]; }
        catch (e) { if (e.transient) { const p = st.pending[k] = st.pending[k] || { tries: 0, first_at: now() }; p.tries++; p.last_at = now(); p.last_error = e.message; if (p.tries < MAX_TRIES) retry = true; else { p.status = 'stopped'; p.stop_reason = '重試 ' + p.tries + ' 次仍失敗'; engErr = e.message; } } else engErr = e.message; }
      }
    }
    if (retry) { st.requests[rf] = { status: 'retry', at: now(), event_key: k, submitted_at: Q.submitted_at, note: '引擎暫時錯誤，下一輪重試（' + st.pending[k].last_error + '）' }; log('retry', k + '：' + st.pending[k].last_error + '，保留待重評', k); continue; }
    const o = P.process(ev, [firm], runs, st.notices.map((n) => n.id), now()), rv = o.reevals[0];
    const bref = { rev, at: B.at, submitted_at: B.submitted_at, response_sha256: B.engine.response_sha256, answers_sha256: B.answers_sha256, label: B.label };
    Object.assign(rv, { baseline_ref: bref, before_detail: B.summary, after_detail: eng ? eng.summary : null, engine_diff: eng ? eng.diff : null, engine: eng ? eng.meta : null, engine_error: engErr,
      event: { key: k, title: ev.title, summary: ev.summary, source: ev.source, evidence_status: ev.evidence_status, evidence: P.classify(ev).evidence.join('：'), published_at: ev.published_at, effective_at: ev.effective_at, scope: ev.scope, signal: ev.eko_signal } });
    st.reevals = st.reevals.filter((x) => x.event !== k).concat([rv]);
    for (const n of o.notices) if (!engErr && !st.notices.some((x) => x.id === n.id)) st.notices.push(Object.assign(n, { baseline_ref: bref, engine_diff: rv.engine_diff, engine_needs: eng ? eng.summary.needs : [], engine_actions: eng ? eng.summary.actions : null, by }));
    for (const l of o.logs) log(l.step, l.text, l.event);
    if (engErr) log('reeval', k + '：引擎無法重評（' + engErr + '），不發通知', k);
    // 對照企業：同一事件一起判斷
    try {
      const cb = await controlBase(), cf = { id: 'KANGHE', name: KF.name, industry: KF.industry, industry_label: KF.industry_label, region: KF.region, big_customer: KF.big_customer, baseline: { source: label(cb.meta), direction: cb.summary.direction } };
      const c0 = P.process(ev, [cf], {}, [], now()).reevals[0], cruns = {};
      if (c0.m2_level === 'TRIGGER_M1') { const it = JSON.parse(JSON.stringify(KF.engine_request.intake)); it.signals = it.signals || {}; it.signals[ev.eko_signal.key] = Object.assign({}, ev.eko_signal.value); const a = await gen(it, cb.response); cruns[c0.id] = { before_dir: cb.summary.direction, after_dir: K.adapt(a.j).direction, reasons: (K.diffOf(a.j) || {}).reasons || [], meta: { label: label(a.meta), ...a.meta } }; }
      const c = P.process(ev, [cf], cruns, [], now()).reevals[0];
      st.control[k] = { firm: 'KANGHE', name: KF.name, applicability: c.applicability, level: c.m2_level, reason: c.reason, m2_reason: c.m2_reason, before: c.before, after: c.after, at: now() };
    } catch (e) { st.control[k] = { firm: 'KANGHE', name: KF.name, error: '對照企業判斷暫時失敗：' + e.message, at: now() }; }
    st.processed[k] = { at: now(), level: rv.m2_level, baseline_rev: rev, request: rf };
    st.requests[rf] = { status: 'done', at: now(), event_key: k, submitted_at: Q.submitted_at, level: rv.m2_level, note: rv.m2_reason };
  }
  if (JSON.stringify(st) !== before) { st.updated_at = now(); st.engine = { api: API }; st.logs = st.logs.slice(0, 200); wr(SF, st); touched++; }
  console.log(id, '｜答案版本', revs.join(',') || '—', '｜基準', Object.values(st.baselines).map((b) => 'r' + b.rev + ':' + b.status).join(',') || '—', '｜事件', Object.values(st.requests).map((r) => (r.event_key || '?') + ':' + r.status).join(',') || '—', '｜通知', st.notices.length);
}
// 標示這一版背景程序支援市場訊號；後端看到才開放送交，避免舊版把請求當成無效事件
const WF = path.join(DATA, 'control/worker.json'); if (!ok(WF) || rd(WF).signal !== 1) wr(WF, { signal: 1, rules: SJ.RULES, at: now(), by });
console.log('個案', cases.length, '；有更新', touched);
