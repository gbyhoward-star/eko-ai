// 診斷（TEST-ONLY，只用虛構資料）：北辰訂閱制事件，第 1 輪判準空白 vs 第 2 輪 criteria:["multi"]；再探測引擎接受哪些回饋欄位。
// 只印驗收摘要（方向、結論、理由、方案變動、行動），不印完整引擎回應。
import { createRequire } from 'node:module'; import fs from 'node:fs';
const C = createRequire(import.meta.url)('../case-core.js');
const API = process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev';
const f = JSON.parse(fs.readFileSync('data/test-firms.json', 'utf8')).firms.find((x) => x.id === 'BEICHEN').engine_request;
const st0 = { profile: { name: f.profile.name, industry: f.profile.industry, region: f.profile.region, size: 'm', bigCust: '', focus: f.profile.focus }, goals: { ipPrimary: f.intake.goals.ipPrimary, horizon: f.intake.goals.horizon, sca: f.intake.goals.sca || [] }, answers: Object.assign({}, f.intake.answers, { Q1: 4 }), req: { on: '' }, power: {} };
const base0 = C.intakeOf(st0);
const clone = (o) => JSON.parse(JSON.stringify(o));
async function gen(it, prev) {
  const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intake: it, profile: it.profile, at: '2026-12-29T00:00:00Z', prev: prev ? { report: prev.report, ledger: prev.ledger, assessment: prev.assessment } : null }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  return { status: r.status, j, err: j && j.error ? String(j.error).slice(0, 200) : (j ? null : t.slice(0, 120)) };
}
const sum = (x) => { if (!x.j || x.err) return { http: x.status, error: x.err }; const a = C.adapt(x.j), d = C.diffOf(x.j) || {};
  return { http: x.status, direction: a.direction, basis: a.basis, needs: a.needs, actions: a.engine_action, conclusion: d.conclusion || null, changed: d.changed, reasons: d.reasons || [], changes: d.changes || [] }; };
const show = (t, s) => console.log('\n== ' + t + '\n' + JSON.stringify(s, null, 1));
// 送 multi 前的閘門：兩份書面通知、不同客戶、同一類採購變化、都適用北辰
const notices = [
  { id: 'N1', customer: 'CUST-A（虛構）', grade: 'A', form: '書面', change: 'subscription_procurement', applies_to: 'BEICHEN', items: '電子模組三個品項' },
  { id: 'N2', customer: 'CUST-B（虛構）', grade: 'A', form: '書面', change: 'subscription_procurement', applies_to: 'BEICHEN', items: '部分品項月費制' } ];
const gate = { distinct_customers: new Set(notices.map((n) => n.customer)).size >= 2, same_change: new Set(notices.map((n) => n.change)).size === 1, all_written_A: notices.every((n) => n.grade === 'A' && n.form === '書面'), all_apply: notices.every((n) => n.applies_to === 'BEICHEN') };
gate.multi = Object.values(gate).every(Boolean);
console.log('閘門（送入 multi 前）：', JSON.stringify(gate));
const sig = (criteria, text) => ({ on: true, text, source: 'doc', criteria, key: true, ip: false, sca: false });
const B = await gen(base0, null); show('基準（prev=null）', sum(B));
const r1 = clone(base0); r1.signals.revenue = sig([], '[EVT-CASE-SUB] 主要客戶改採訂閱／服務化採購（A 級：客戶書面文件）（合成）');
const R1 = await gen(r1, B.j); show('第 1 輪：criteria []（重現 run 52362783354）', sum(R1));
const r2 = clone(base0); r2.signals.revenue = sig(gate.multi ? ['multi'] : [], '[EVT-CASE-SUB] 兩家主要客戶以書面通知改採訂閱／服務化採購（A 級：客戶書面文件；不同客戶、同一類採購變化）（合成）');
const R2 = await gen(r2, B.j); show('第 2 輪：criteria ' + JSON.stringify(r2.signals.revenue.criteria) + '（prev=基準）', sum(R2));
const R2b = await gen(r2, R1.j); show('第 2 輪：同上，但 prev=第 1 輪重評', sum(R2b));
// 回饋欄位探測：每次只改一個欄位，看輸出是否改變
const strip = (o) => JSON.stringify(o, (k, v) => (['at', 'time', 'generated_at', 'inputs_hash', 'created', 'ts', 'answers'].includes(k) ? undefined : v));
const flat = (o, p = '', out = {}) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) flat(v, p ? p + '.' + k : k, out); else out[p] = o; return out; };
const ref = flat(JSON.parse(strip(R2.j)));
{ const a = flat(JSON.parse(strip(R1.j))), d = Object.keys(Object.assign({}, a, ref)).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(ref[k]));
  console.log('\n[第 1 輪 vs 第 2 輪] 差異 ' + d.length + ' 處：' + d.slice(0, 14).map((k) => k + ': ' + String(JSON.stringify(a[k])).slice(0, 70) + ' → ' + String(JSON.stringify(ref[k])).slice(0, 70)).join(' ｜ ')); }
const probes = {
  'goals.lastRound=met': (it) => { it.goals.lastRound = 'met'; },
  'goals.lastRound=not_met': (it) => { it.goals.lastRound = 'not_met'; },
  'goals.target（填入目標文字）': (it) => { it.goals.target = '兩年內新產品營收占比達到 20%；訂閱試辦轉換率 30%'; },
  'intake.feedback（非問卷欄位）': (it) => { it.feedback = [{ id: 'FB-BC-1', action: '取得第一家客戶書面通知', outcome: '營運資金需求增加約 800 萬元', period: '2027-01~2027-06', metric: 'working_capital', source: '財務試算（虛構）' }]; },
  'intake.outcomes（非問卷欄位）': (it) => { it.outcomes = { trial_conversion: { baseline: 0, target: 0.3, actual: 0.4 } }; },
};
for (const [name, fn] of Object.entries(probes)) {
  const it = clone(r2); fn(it); const X = await gen(it, B.j);
  if (!X.j || X.err) { console.log(`[回饋探測] ${name}｜HTTP ${X.status}｜錯誤 ${X.err}`); continue; }
  const F = flat(JSON.parse(strip(X.j))), diff = Object.keys(Object.assign({}, ref, F)).filter((k) => JSON.stringify(ref[k]) !== JSON.stringify(F[k]));
  const echo = diff.filter((k) => /(goals|feedback|outcomes)/i.test(k)), real = diff.filter((k) => !/(goals|feedback|outcomes)/i.test(k));
  console.log(`[回饋探測] ${name}｜HTTP ${X.status}｜差異 ${diff.length} 處（回顯 ${echo.length}，其他 ${real.length}）：${real.slice(0, 10).join('，')}｜方向 ${sum(X).direction}`);
  if (real.length) console.log('   樣例：' + real.slice(0, 6).map((k) => k + ': ' + String(JSON.stringify(ref[k])).slice(0, 90) + ' → ' + String(JSON.stringify(F[k])).slice(0, 90)).join(' ｜ '));
}
