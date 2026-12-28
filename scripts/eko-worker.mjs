#!/usr/bin/env node
// EKO 背景排程（GitHub Actions，每小時一次；TEST-ONLY）
// 對虛構測試企業（北辰、康和）處理 eko-events.json 中尚未處理的事件：
//   適用性三態 → M2 分級 → 只有 TRIGGER_M1 才以同一份答案＋基準報告（prev）呼叫 /v1/generate 重評 → 寫入 data/eko-notices.json
// 引擎暫時性錯誤（網路、HTTP 5xx、429）：保留「待重評」，下一輪重試；不發通知、不標記完成。
// 測試企業的引擎輸入固定在本 repo 的 data/test-firms.json（虛構資料），執行時不下載、不執行任何外部程式碼。
// 只寫入摘要（方向、判斷、雜湊、時間），不寫完整引擎輸出或任何真實企業資料。
import fs from 'node:fs'; import crypto from 'node:crypto'; import { createRequire } from 'node:module';
const req = createRequire(import.meta.url), P = req('./eko-proc.cjs');
const ROOT = new URL('..', import.meta.url).pathname;
const API = (process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev').replace(/\/$/, '');
const MAX_TRIES = Number(process.env.EKO_MAX_TRIES || 24);   // 每小時一次＝約一天
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'), now = () => new Date().toISOString();
const by = process.env.GITHUB_ACTIONS ? 'GitHub Actions 排程' : '本機執行';
// 讀取失敗一律停止、不寫任何檔案（避免清空或重發既有通知）
const readJSON = (f, what) => { let t; try { t = fs.readFileSync(f, 'utf8'); } catch (e) { console.error(what + '讀取失敗，停止：' + e.message); process.exit(2); } try { return JSON.parse(t); } catch (e) { console.error(what + '格式錯誤，停止：' + e.message); process.exit(2); } };
const FX = readJSON(ROOT + 'data/test-firms.json', '測試企業資料');
const FIRMS = (FX.firms || []).map((f) => ({ id: f.id, it: f.engine_request.intake, profile: f.engine_request.profile, name: f.name, industry: f.industry, industry_label: f.industry_label, region: f.region, big_customer: f.big_customer }));
if (FIRMS.length !== 2) { console.error('測試企業資料應為 2 家，停止'); process.exit(2); }

// 引擎接受的結構性判準代碼（取自 Maggie 前端 75341fd 的 CRITERIA；其他值會讓 /v1/generate 回 HTTP 500）
const CRITERIA_OK = ['multi', 'persist', 'competitor', 'standard'];
const badCriteria = (v) => ((v && v.criteria) || []).filter((c) => !CRITERIA_OK.includes(c));
class EngineError extends Error { constructor(msg, transient, status) { super(msg); this.transient = transient; this.status = status; } }
async function gen(intake, prev) {
  const body = JSON.stringify({ intake, profile: intake.profile, at: now(), prev: prev ? { report: prev.report, ledger: prev.ledger, assessment: prev.assessment } : null });
  let r, t; try { r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); t = await r.text(); } catch (e) { throw new EngineError('連不上引擎：' + e.message, true, 0); }
  let j = null; try { j = JSON.parse(t); } catch (_) {}
  const detail = j && j.error ? '：' + String(j.error).slice(0, 160) : '';
  if (r.status >= 500 || r.status === 429) throw new EngineError('引擎暫時錯誤 HTTP ' + r.status + detail, true, r.status);
  if (!r.ok || !j || j.error) throw new EngineError((j && j.error) || 'HTTP ' + r.status, false, r.status);
  return { j, meta: { api: API, at: now(), status: r.status, request_sha256: sha(body), response_sha256: sha(t), engine_version: j.version || j.engine_version || j.rules_version || r.headers.get('x-eko-version') || null, mock: !!j.MOCK } };
}
const lab = (m) => (m.mock ? '模擬引擎（本機驗收，不是 EKO 規則）' : '實際引擎（' + API.replace('https://', '') + '）') + '，' + m.at;

const SF = ROOT + 'data/eko-notices.json';
const st0 = readJSON(SF, '上一輪狀態');
if (process.env.EKO_REQUIRE_STATE === '1' && !(st0 && st0.updated_at)) { console.error('上一輪狀態缺少 updated_at（不是首次執行卻讀到空狀態），停止'); process.exit(2); }
const st = Object.assign({ processed: {}, pending: {}, notices: [], reevals: [], logs: [], baselines: {} }, st0);
const EV = readJSON(ROOT + 'eko-events.json', '事件檔'); if (!Array.isArray(EV.events)) { console.error('事件檔缺少 events 陣列，停止'); process.exit(2); }
const evs = EV.events;
const log = (event, step, text, firm) => st.logs.unshift({ at: now(), event, step, text, firm: firm || null, by });
const seenEv = new Set(), uniq = evs.filter((e) => { const k = P.key(e); if (seenEv.has(k)) { log(k, 'resend', '事件檔中同一事件版本重複出現，只處理一次'); return false; } seenEv.add(k); return true; });
const todo = uniq.filter((e) => FIRMS.some((f) => !st.processed[f.id + '__' + P.key(e)]));
if (!todo.length) { st.updated_at = now(); fs.writeFileSync(SF, JSON.stringify(st, null, 1)); console.log('沒有待處理事件'); process.exit(0); }

const base = {};
for (const f of FIRMS) {
  try { base[f.id] = await gen(f.it, null); st.baselines[f.id] = { at: base[f.id].meta.at, direction: P.dirOf(base[f.id].j), label: lab(base[f.id].meta), ...base[f.id].meta }; }
  catch (e) { log('-', 'baseline', f.name + '：基準報告' + (e.transient ? '暫時無法取得（下輪重試）' : '被引擎拒絕') + '：' + e.message, f.id); }
}
for (const ev of todo) {
  const k = P.key(ev);
  const firms = FIRMS.filter((f) => base[f.id] && !st.processed[f.id + '__' + k]).map((f) => ({ id: f.id, name: f.name, industry: f.industry, industry_label: f.industry_label, region: f.region, big_customer: f.big_customer, baseline: { source: st.baselines[f.id].label, direction: st.baselines[f.id].direction } }));
  if (!firms.length) continue;
  const pre = P.process(ev, firms, {}, [], now()), runs = {}, retry = new Set(), rejected = {};
  for (const rv of pre.reevals.filter((r) => r.m2_level === 'TRIGGER_M1')) {
    const f = FIRMS.find((x) => x.id === rv.firm), it = JSON.parse(JSON.stringify(f.it)); it.signals = it.signals || {}; it.signals[ev.eko_signal.key] = Object.assign({}, ev.eko_signal.value);
    const bad = badCriteria(ev.eko_signal.value);
    if (bad.length) {   // 事件資料錯誤：重試也不會成功，停止重試；保留待重評紀錄，不發通知
      const msg = '事件訊號的結構性判準含引擎未定義的值（' + bad.join('、') + '；允許 ' + CRITERIA_OK.join('、') + '），需改發新版本事件';
      if (st.pending[rv.id]) Object.assign(st.pending[rv.id], { status: 'stopped', stopped_at: now(), stop_reason: msg });
      rejected[rv.id] = msg; log(k, 'reeval', f.name + '：' + msg + '，不送引擎、不發通知', f.id); continue;
    }
    try { const a = await gen(it, base[f.id].j); runs[rv.id] = { before_dir: P.dirOf(base[f.id].j), after_dir: P.dirOf(a.j), reasons: [], meta: { label: lab(a.meta), ...a.meta } }; delete st.pending[rv.id]; }
    catch (e) {
      if (e.transient) { const p = st.pending[rv.id] = st.pending[rv.id] || { tries: 0, first_at: now() }; p.tries += 1; p.last_at = now(); p.last_error = e.message;
        if (p.tries < MAX_TRIES) { retry.add(rv.id); log(k, 'retry', f.name + '：' + e.message + '，保留待重評（第 ' + p.tries + ' 次，下輪重試）', f.id); continue; }
        log(k, 'reeval', f.name + '：重試 ' + p.tries + ' 次仍失敗，停止重試（' + e.message + '）', f.id); }
      rejected[rv.id] = e.message; log(k, 'reeval', f.name + '：引擎無法重評（' + e.message + '），不發通知', f.id);
    }
  }
  const o = P.process(ev, firms, runs, st.notices.map((n) => n.id), now());
  for (const r of o.reevals) {
    if (retry.has(r.id)) continue;   // 待重評：不寫結果、不標記完成
    st.processed[r.id] = { at: now(), level: r.m2_level, engine: runs[r.id] ? runs[r.id].meta : null, engine_error: rejected[r.id] || null };
    st.reevals = st.reevals.filter((x) => x.id !== r.id).concat([Object.assign(r, rejected[r.id] ? { engine_error: rejected[r.id] } : {})]);
  }
  for (const n of o.notices) { if (retry.has(n.id) || rejected[n.id] || st.notices.some((x) => x.id === n.id)) continue; st.notices.push(Object.assign(n, { by: 'schedule' })); }
  for (const l of o.logs) { const id = l.firm ? l.firm + '__' + k : null; if (id && retry.has(id)) continue; log(l.event, l.step, l.text, l.firm); }
}
for (const r of st.reevals.filter((x) => todo.some((e) => x.id.endsWith('__' + P.key(e))))) console.log('  ', r.id, r.m2_level, '｜', (r.reason || '').slice(0, 80), r.engine_error ? '｜引擎錯誤：' + r.engine_error.slice(0, 80) : '', st.notices.some((n) => n.id === r.id) ? '｜已有通知' : '｜無通知');
st.updated_at = now(); st.engine = { api: API, firms_source: 'data/test-firms.json' }; st.logs = st.logs.slice(0, 300);
fs.writeFileSync(SF, JSON.stringify(st, null, 1)); console.log('處理事件', todo.length, '；通知', st.notices.length, '；待重評', Object.values(st.pending).filter((p) => p.status !== 'stopped').length, '；已停止重試', Object.values(st.pending).filter((p) => p.status === 'stopped').length);
