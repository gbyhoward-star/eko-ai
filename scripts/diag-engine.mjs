// 診斷：北辰 EVT-TEST-0002_v1 重評為何回 HTTP 500。只用 repo 內虛構測試資料；只印狀態碼、錯誤訊息前 300 字與回應的頂層欄位名
import fs from 'node:fs';
const API = process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev';
const FX = JSON.parse(fs.readFileSync('data/test-firms.json', 'utf8'));
const EV = JSON.parse(fs.readFileSync('eko-events.json', 'utf8')).events;
const f = FX.firms.find((x) => x.id === 'BEICHEN'), ev = EV.find((e) => e.id === 'EVT-TEST-0002');
const clone = (o) => JSON.parse(JSON.stringify(o));
async function post(label, intake, prev) {
  const body = JSON.stringify({ intake, profile: intake.profile, at: new Date().toISOString(), prev });
  const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  console.log(`[${label}] HTTP ${r.status} body=${body.length}B` + (r.ok ? ` keys=${j ? Object.keys(j).join(',') : '(非 JSON)'}` : ` err=${t.slice(0, 300).replace(/\s+/g, ' ')}`));
  return j;
}
const it0 = f.engine_request.intake;
const withSig = (v) => { const it = clone(it0); it.signals = it.signals || {}; it.signals[ev.eko_signal.key] = clone(v); return it; };
const base = await post('1 基準 prev=null', clone(it0), null);
const sub = base ? { report: base.report, ledger: base.ledger, assessment: base.assessment } : null;
console.log('基準回應 prev 子欄位存在：', sub && Object.fromEntries(Object.entries(sub).map(([k, v]) => [k, v !== undefined])));
const v0 = ev.eko_signal.value, V = (p) => withSig(Object.assign(clone(v0), p));
await post('A 原訊號', V({}), null);
await post('B criteria=[]', V({ criteria: [] }), null);
await post('C criteria=[0,1]', V({ criteria: [0, 1] }), null);
await post('D criteria=["structural"]', V({ criteria: ['structural'] }), null);
await post('E criteria=["target"]', V({ criteria: ['target'] }), null);
await post('F source=firsthand', V({ source: 'firsthand' }), null);
await post('G criteria=[] + EVT-0003 文字格式', V({ criteria: [], what: [0], other: '' }), null);
await post('H 同 B，prev=子集（修正後重評請求）', V({ criteria: [] }), sub);
await post('I 北辰原有 cost 訊號的 criteria 值', V({ criteria: clone((it0.signals.cost || {}).criteria || []) }), null);
console.log('北辰既有訊號 criteria：', JSON.stringify(Object.fromEntries(Object.entries(it0.signals).map(([k, v]) => [k, v.criteria]))));
