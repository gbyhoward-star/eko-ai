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
await post('2 加 revenue 訊號、prev=null', withSig(ev.eko_signal.value), null);
await post('3 不加訊號、prev=子集（現行 worker 格式）', clone(it0), sub);
await post('4 加訊號、prev=子集（現行重評請求）', withSig(ev.eko_signal.value), sub);
await post('5 加訊號、prev=完整基準回應', withSig(ev.eko_signal.value), base);
await post('6 加訊號（補 what:[0], other:""）、prev=子集', withSig(Object.assign({ what: [0], other: '' }, ev.eko_signal.value)), sub);
await post('7 加訊號（補 what/other）、prev=null', withSig(Object.assign({ what: [0], other: '' }, ev.eko_signal.value)), null);
