// 一次性診斷（TEST-ONLY）：虛構北辰 → 基準 → 加入永續採購訊號重評，只列出回應結構與文字欄位
import fs from 'node:fs';
const FX = JSON.parse(fs.readFileSync('data/test-firms.json', 'utf8')), B = FX.firms.find((f) => f.id === 'BEICHEN').engine_request.intake;
const API = 'https://eko-rules-test.maggie-28f.workers.dev';
const gen = async (it, prev) => { const r = await fetch(API + '/v1/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intake: it, profile: it.profile, at: new Date().toISOString(), prev }) }); const t = await r.text(); console.log('HTTP', r.status, t.length); return JSON.parse(t); };
const it = JSON.parse(JSON.stringify(B)); it.signals = {}; it.sustain.challenges = {}; it.sustain.items = { F8: { on: true, status: 'existing' } };
const b = await gen(it, null);
const j2 = JSON.parse(JSON.stringify(it)); j2.signals.relationship = { on: true, text: '客戶書面要求 2028 年起一半用電來自再生能源並逐批附憑證（虛構）', source: 'doc', criteria: [], key: true, ip: false, sca: true };
j2.sustain.challenges.SC2 = { on: true, reqs: ['renewable'], offset: 'unspecified', source: 'doc', hard: 'yes', applies: 'yes', date: '2028-01-01', text: '一半用電來自再生能源（虛構）' };
const a = await gen(j2, { report: b.report, ledger: b.ledger, assessment: b.assessment });
fs.writeFileSync('/tmp/a.json', JSON.stringify(a));
const show = (o, p = '', d = 0) => { if (o == null) return; if (typeof o !== 'object') { console.log(p + ' = ' + String(o).slice(0, 170)); return; } if (Array.isArray(o)) { console.log(p + ' [' + o.length + ']'); o.slice(0, 2).forEach((x, i) => show(x, p + '[' + i + ']', d + 1)); return; } const k = Object.keys(o); if (d > 7) { console.log(p + ' {' + k.slice(0, 12) + '}'); return; } k.forEach((x) => show(o[x], p + (p ? '.' : '') + x, d + 1)); };
console.log('== top', Object.keys(a)); console.log('== diff'); show(a.diff, 'diff');
console.log('== report keys', Object.keys(a.report || {})); for (const k of ['p1', 'actions', 'bridge', 'sw', 'gate', 'dynamic']) { console.log('== report.' + k); show((a.report || {})[k], 'report.' + k); }
for (const k of Object.keys(a)) if (!['report', 'assessment', 'ledger', 'diff'].includes(k)) { console.log('== ' + k); show(a[k], k); }
console.log('== decision'); show(a.assessment.main.result.decision, 'decision'); show((a.assessment.main.result.candidates || []).slice(0, 1), 'cand');
