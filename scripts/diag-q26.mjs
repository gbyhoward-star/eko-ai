// 診斷：Q26–Q37 是否被引擎採用（改答後輸出有沒有變），或只是沒有回顯；引擎版本欄位（只用虛構測試資料）
import fs from 'node:fs'; import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../case-core.js');
const API = process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev';
const f = JSON.parse(fs.readFileSync('data/test-firms.json', 'utf8')).firms[0].engine_request;
const st0 = { profile: { name: f.profile.name, industry: f.profile.industry, region: f.profile.region, size: 'm', bigCust: '', focus: f.profile.focus }, goals: { ipPrimary: f.intake.goals.ipPrimary, horizon: f.intake.goals.horizon, sca: f.intake.goals.sca || [] }, answers: Object.assign({}, f.intake.answers), req: { on: '' }, power: {} };
console.log('北辰答案題號：', Object.keys(st0.answers).join(','));
const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (['at', 'time', 'generated_at', 'inputs_hash', 'created', 'ts'].includes(k) ? undefined : v)));
const flat = (o, p = '', out = {}) => { if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) flat(v, p ? p + '.' + k : k, out); } else out[p] = o; return out; };
async function gen(st) { const it = C.intakeOf(st); const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intake: it, profile: it.profile, at: '2026-12-29T00:00:00Z', prev: null }) }); return { status: r.status, hdr: Object.fromEntries(r.headers), j: await r.json() }; }
const base = await gen(st0), B = flat(strip(base.j));
console.log('HTTP', base.status, '｜回應 headers：', Object.keys(base.hdr).join(','));
console.log('assessment.answers 回顯題號：', Object.keys(base.j.assessment.answers || {}).join(','));
console.log('ledger.baseline.answers 回顯題號：', Object.keys(((base.j.ledger || {}).baseline || {}).answers || {}).join(','));
const vpaths = Object.keys(B).filter((k) => /(^|\.)(version|engine_version|rules_version|build|commit|release)$/i.test(k));
console.log('回應中名稱像版本的欄位：', vpaths.map((k) => k + '=' + B[k]).join('；') || '無', '｜ledger.schema=', base.j.ledger && base.j.ledger.schema);
const flip = (v) => (v >= 4 ? 1 : 5);
const groups = { 'Q1（對照：前 25 題之一）': ['Q1'], 'Q26–Q33': ['Q26', 'Q27', 'Q28', 'Q29', 'Q30', 'Q31', 'Q32', 'Q33'], 'Q34–Q36（創新成果）': ['Q34', 'Q35', 'Q36'], 'Q37（創新類型）': ['Q37'] };
for (const [g, qs] of Object.entries(groups)) {
  const st = JSON.parse(JSON.stringify(st0)); for (const q of qs) st.answers[q] = q === 'Q37' ? (st.answers[q] === 1 ? 2 : 1) : flip(st.answers[q] || 3);
  const r = await gen(st), X = flat(strip(r.j)), diff = Object.keys(Object.assign({}, B, X)).filter((k) => JSON.stringify(B[k]) !== JSON.stringify(X[k]));
  const notEcho = diff.filter((k) => !/answers\.Q\d+$/.test(k));
  console.log(`[${g}] 改 ${qs.map((q) => q + ':' + st0.answers[q] + '→' + st.answers[q]).join(' ')}｜HTTP ${r.status}｜輸出差異 ${diff.length} 處，扣除答案回顯 ${notEcho.length} 處：${notEcho.slice(0, 12).join('，')}`);
}
