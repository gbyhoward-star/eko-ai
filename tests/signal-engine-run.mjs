// 市場訊號端到端：真實 EKO 測試引擎（TEST-ONLY）。個案是虛構的；資料區為模擬 GitHub；後端直接呼叫同一份 handler。
// 在 GitHub Actions 執行，留下背景執行紀錄、訊號與個案編號、完整警報。用法：node tests/signal-engine-run.mjs <輸出資料夾>
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { handle } from '../backend/case-api/src/handler.mjs';
const OUT = path.resolve(process.argv[2] || '/tmp/signal-run'), DATA = OUT + '/data', ADM = 'eko:admin-test@example.com', API = process.env.EKO_API || 'https://eko-rules-test.maggie-28f.workers.dev'; fs.mkdirSync(DATA, { recursive: true }); let bad = 0;
const ck = (t, c, x) => { if (!c) bad++; console.log((c ? '通過 ' : '失敗 ') + t + (x ? '：' + x : '')); };
const gh = spawn('node', ['tests/mock-github.mjs'], { env: { ...process.env, PORT: '9944', DATA_DIR: DATA, MOCK_TOKEN: 't', MOCK_GH_LOG: OUT + '/gh.jsonl' }, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1200));
const env = { SESSION_SECRET: 'local-test-secret-0123456789abcdef', DATA_TOKEN: 't', DATA_REPO: 'gbyhoward-star/eko-ai-data', GH_API: 'http://127.0.0.1:9944', EKO_ADMIN_EMAILS: 'admin-test@example.com', ALLOWED_ORIGINS: '' };
const sess = (l) => { const p = Buffer.from(JSON.stringify({ l, exp: Math.floor(Date.now() / 1000) + 3600, k: 'session' })).toString('base64url'); return p + '.' + crypto.createHmac('sha256', env.SESSION_SECRET).update(p).digest('base64url'); };
const call = async (l, m, p, b) => { const r = await handle(new Request('https://x.test' + p, { method: m, headers: { authorization: 'Bearer ' + sess(l), 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }), env); return [r.status, await r.json()]; }, A = '/api/admin/signals';
const worker = (t) => { console.log('\n--- 背景程序：' + t + ' ' + new Date().toISOString()); console.log(execFileSync('node', ['scripts/case-worker.mjs'], { env: { ...process.env, DATA_DIR: DATA, EKO_API: API }, encoding: 'utf8' }).trim()); };
const st = (c) => JSON.parse(fs.readFileSync(`${DATA}/cases/${c}/state.json`));
const add = async (a, c) => { const r = (await call(ADM, 'POST', A + '/articles', a))[1].item; await call(ADM, 'POST', `${A}/items/${r.id}/review`, { status: 'included', note: '' }); return [r.id, (t) => call(ADM, 'POST', `${A}/items/${r.id}/submit`, { confirm: true, reason: a.reason, targets: t, ...c })]; };
try {
  const [, { targets }] = await call(ADM, 'POST', A + '/test-cases', {}), [B, K] = targets.map((t) => t.case_id); console.log('個案：北辰 ' + B + '｜康和 ' + K + '｜引擎 ' + API); worker('產生基準'); ck('兩份基準完成（真實引擎）', [B, K].every((c) => st(c).baselines[1].status === 'ok' && !st(c).baselines[1].engine.mock));
  const sum = '台灣電子組裝業者自 2028 年 1 月 1 日起，交付主要客戶前須提交經查證的產品碳足跡，並證明一定比例的用電來自再生能源。公告沒有說明比例的計算方式，也沒有說明能否使用碳權抵換。';
  const [S1, go1] = await add({ url: 'https://eko-ai-test.pages.dev/signal-test/article?id=21', title: '主管機關公告：電子組裝業 2028 年起須提交產品碳足跡與再生電力證明（虛構）', date: '2027-01-01', summary: sum, reason: '2028 年的要求會影響電子組裝業的供貨資格' }, { source_name: 'EKO 測試來源 C（虛構）', event_type: 'policy', status: 'final', industries: ['subassembly'], regions: ['TW'], evidence_status: 'verified_document', effective_at: '2028-01-01', note: '這是虛構公告，只供測試', carbon: { related: 'yes', challenge: 'SC2', reqs: ['data', 'renewable'], offset: 'unspecified', hard: 'yes' } });
  await go1([B, K]);
  // 真實公告：只放自行撰寫的摘要與官方連結，不轉載原文
  const [S2, go2] = await add({ url: 'https://ec.europa.eu/commission/presscorner/detail/en/ip_26_2634', title: '歐盟就擴大 CBAM 達成暫定政治協議，預定 2028 年起納入 417 項鋼鋁密集的下游產品', date: '2026-12-01', summary: '歐洲議會與理事會就修訂碳邊境調整機制（CBAM）達成暫定政治協議。自 2028 年 1 月 1 日起，範圍預定增加 417 項碳洩漏風險高的鋼鋁密集下游產品。這還需要雙方正式通過，並在歐盟公報公布後才生效。', reason: '確認電子組裝業的產品會不會落在新增清單內' }, { source_name: '歐盟執委會新聞稿 IP/26/2634', license: '© European Union，CC BY 4.0；摘要由 EKO 改寫', event_type: 'policy', status: 'provisional', industries: [], regions: [], evidence_status: 'verified_document', effective_at: '2028-01-01', conditions: ['產品是否輸入歐盟', '產品的 CN 編號是否在新增的 417 項清單內'], note: '依 2026-12-01 新聞稿，還需要正式通過並公布；完整產品清單以公報為準', carbon: { related: 'yes', challenge: 'SC3', reqs: ['data'], offset: 'unspecified', hard: 'unknown' } });
  await go2([B]); worker('判斷與重評');
  const s = st(B), k = st(K), a = s.reevals[0]; for (const x of s.signals.concat(k.signals)) console.log(`訊號 ${x.key}｜${x.event.title}｜${x.verdict_label}｜${x.why}｜缺少：${x.missing.join('、') || '無'}｜警報：${x.alert_id || '沒有'}`);
  ck('北辰適用：一筆重評、一則警報，由真實引擎產生', s.reevals.length === 1 && s.notices.length === 1 && a.event.key === S1 + '_v1' && a.engine.status === 200 && !a.engine.mock); ck('康和不適用：沒有重評與警報', k.reevals.length === 0 && k.notices.length === 0 && k.signals[0].verdict === 'NOT_APPLICABLE');
  ck('真實公告：證據不足，列出缺少的企業資料，沒有警報', s.signals.find((x) => x.signal_id === S2).verdict === 'INSUFFICIENT' && s.signals.find((x) => x.signal_id === S2).missing.length === 2);
  const al = a.signal_alert, e0 = JSON.parse(fs.readFileSync(`${DATA}/cases/${B}/reeval-${S1}_v1.json`)).response; ck('警報的引擎結論與引擎原始回應一致', al.engine.conclusion === e0.diff.dyn.conclusion && al.engine.after === a.after_detail.direction && al.engine.basis.join() === [].concat(e0.assessment.main.result.decision.text).join()); ck('訂單與新產品案分開，引擎依據來自這次回應', al.paths.length === 2 && al.paths.every((p) => p.basis.some((x) => x.src === 'EKO 引擎' && /必要性缺口/.test(x.text))));
  ck('真實公告標示暫定政治協議', s.signals.find((x) => x.signal_id === S2).event.status_label === '暫定政治協議');
  const r = (await go1([B, K]))[1]; ck('重送：沒有新增請求', r.results.every((x) => !x.created)); const before = JSON.stringify(st(B)); worker('重送後'); ck('重送後資料完全相同', JSON.stringify(st(B)) === before);
  ck('一般會員送交與讀取都是 403', (await call('eko:member@example.com', 'POST', `${A}/items/${S1}/submit`, {}))[0] === 403 && (await call('eko:member@example.com', 'GET', '/api/cases/' + B))[0] === 403);
  const g = await call(ADM, 'GET', '/api/cases/' + B); fs.writeFileSync(OUT + '/alert.json', JSON.stringify({ case_id: B, control_case_id: K, alert: g[1].state.reevals[0], signals: g[1].state.signals, control: k.signals }, null, 1));
  console.log('ALERT_JSON ' + fs.readFileSync(OUT + '/alert.json').toString('base64'));   // 完整警報也留在執行紀錄
  console.log('\n=== 警報 ' + a.id + ' ===\n' + JSON.stringify(a.signal_alert, null, 1)); console.log('基準方向 ' + a.before + '｜重評後 ' + a.after + '｜請求雜湊 ' + a.engine.request_sha256 + '｜回應雜湊 ' + a.engine.response_sha256);
} finally { gh.kill(); }
console.log('\n失敗 ' + bad); process.exit(bad ? 1 : 0);
