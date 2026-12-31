// 回饋共用規則測試（TEST-ONLY，虛構資料）
'use strict';
const FB = require('../feedback-core.js');
let n = 0, fail = 0; const chk = (t, c) => { n++; if (!c) fail++; console.log((c ? '  通過 ' : '  失敗 ') + t); };
const ev = 'EVT-CASE-SUB_v1', src = '企業回填（虛構）';
const tBC = FB.clean({ id: 'TG-BC-1', kind: 'target', event_key: ev, source: src, metric_id: 'trial_conversion', metric: '訂閱試辦轉換率', unit: '%', basis: '報價品項中改簽月費的品項比例（CRM 簽約紀錄）', baseline: 0, target: 30, better: 'higher', due: '2028-01-15', set_at: '2027-02-15', text: '兩年內新產品營收占比達到 20%；訂閱試辦轉換率 30%' }).doc;
const tHR = FB.clean({ id: 'TG-HR-1', kind: 'target', event_key: 'cca:1159110565_v1', source: src, metric_id: 'pilot_energy_index', metric: '試辦產線單位產品能耗指數', unit: '', basis: '2026=100，能源管理系統月報', baseline: 100, target: 95, better: 'lower', due: '2028-01-31', set_at: '2027-05-20', text: '試辦產線單位能耗 100 → 95' }).doc;
const out = (o) => FB.clean(Object.assign({ id: 'OC-X-1', kind: 'outcome', event_key: ev, source: src, period: { from: '2027-07-01', to: '2027-12-31' }, target_id: 'TG-BC-1', metric_id: 'trial_conversion', basis: tBC.basis, actual: 18, status: 'complete', data_complete: true }, o)).doc;

console.log('== 欄位');
chk('目標缺口徑 → 拒收', !!FB.clean({ id: 'TG-A-1', kind: 'target', event_key: ev, source: src, metric_id: 'x_y', metric: 'm', baseline: 0, target: 1, better: 'higher', due: '2028-01-01', set_at: '2027-01-01', text: 't' }).error);
chk('行動缺觀察期間 → 拒收', !!FB.clean({ id: 'FB-A-1', kind: 'action', event_key: ev, source: src, action: 'a' }).error);
chk('觀察期間倒置 → 拒收', !!FB.clean({ id: 'FB-A-1', kind: 'action', event_key: ev, source: src, action: 'a', period: { from: '2027-02-01', to: '2027-01-01' } }).error);
chk('不在規定內的欄位不會留下（只收規定欄位）', !('secret' in FB.clean({ id: 'FB-A-1', kind: 'action', event_key: ev, source: src, action: 'a', period: { from: '2027-01-01', to: '2027-02-01' }, secret: 'x' }).doc));

console.log('== lastRound 只反映已完成觀察、同一指標同一口徑、事先設定的目標');
chk('北辰：轉換率 18% 低於 30%（越高越好）→ not_met', FB.lastRound(out({}), tBC).value === 'not_met');
const oHR = FB.clean({ id: 'OC-HR-1', kind: 'outcome', event_key: 'cca:1159110565_v1', source: src, period: { from: '2027-01-01', to: '2027-12-31' }, target_id: 'TG-HR-1', metric_id: 'pilot_energy_index', basis: tHR.basis, actual: 94, status: 'complete', data_complete: true }).doc;
chk('恆熔：能耗指數 94 優於 95（越低越好）→ met', FB.lastRound(oHR, tHR).value === 'met');
chk('試辦還在進行 → 保留待確認', FB.lastRound(out({ status: 'ongoing', actual: 12 }), tBC).value === null && FB.lastRound(out({ status: 'ongoing', actual: 12 }), tBC).why.includes('還在進行'));
chk('資料不足 → 保留待確認', FB.lastRound(out({ data_complete: false }), tBC).value === null);
chk('口徑不同 → 保留待確認', FB.lastRound(out({ basis: '簽約金額比例' }), tBC).why.includes('口徑不同'));
chk('指標不同 → 保留待確認', FB.lastRound(out({ metric_id: 'new_revenue' }), tBC).why.includes('指標不同'));
chk('目標在觀察期結束後才設定 → 不算事先設定', FB.lastRound(out({}), Object.assign({}, tBC, { set_at: '2028-01-10' })).value === null);
chk('找不到目標 → 保留待確認', FB.lastRound(out({}), null).value === null);

console.log('== 送入引擎的欄位');
const fund = FB.clean({ id: 'CS-BC-1', kind: 'constraint', event_key: ev, source: src, period: { from: '2027-01-01', to: '2027-02-15' }, category: 'funding', metric: '改訂閱後 12 個月營運資金需求', value: '增加約 800 萬元', amount: 8000000 }).doc;
const fee = FB.clean({ id: 'CS-HR-1', kind: 'constraint', event_key: 'cca:1159110565_v1', source: src, period: { from: '2027-01-01', to: '2027-05-31' }, category: 'carbon_fee', metric: '2026 排放年度實繳碳費', value: '3,600,000 元（未扣抵）' }).doc;
const act = FB.clean({ id: 'FB-BC-1', kind: 'action', event_key: ev, source: src, period: { from: '2027-01-01', to: '2027-02-15' }, action: '取得第一家客戶書面通知；財務完成 12 個月試算' }).doc;
const N = (c, p) => ({ customer: c, change: 'subscription_procurement', form: '書面', grade: 'A', applies: true, period: p });
const evM = FB.clean({ id: 'EV-BC-1', kind: 'evidence', event_key: ev, source: src, period: { from: '2027-01-01', to: '2027-03-01' }, criteria_code: 'multi', notices: [N('CUST-A'), N('CUST-B')] }).doc;
const evP = FB.clean({ id: 'EV-BC-2', kind: 'evidence', event_key: ev, source: src, period: { from: '2027-07-01', to: '2027-09-30' }, criteria_code: 'persist', notices: [N('CUST-A', '2027Q3')] }).doc;
chk('multi：不同客戶、同類變化、書面 A 級、都適用 → 通過', FB.gate(evM).confirmed);
chk('multi：同一客戶兩份 → 不通過', !FB.gate(Object.assign({}, evM, { notices: [N('CUST-A'), N('CUST-A')] })).confirmed);
chk('persist：只有一期觀察 → 不通過', !FB.gate(evP).confirmed);
const L = [tBC, act, fund, evM, evP, out({ id: 'OC-BC-1' })].map((x, i) => Object.assign(x, { seq: i + 1 }));
const F = FB.engineFields(L, ev);
chk('送入引擎：goals.lastRound=not_met、goals.target=企業目標文字、criteria=[multi]', F['goals.lastRound'] === 'not_met' && F['goals.target'] === tBC.text && JSON.stringify(F.criteria) === '["multi"]');
chk('資金缺口另外記錄、不送引擎；行動只由規則層引用；persist 未通過不送', F.excluded.some((x) => x.id === 'CS-BC-1' && x.why.includes('資金限制')) && F.excluded.some((x) => x.id === 'FB-BC-1' && x.why.includes('規則層')) && F.excluded.some((x) => x.id === 'EV-BC-2'));
const evHR = 'cca:1159110565_v1', FH = FB.engineFields([tHR, fee, oHR].map((x, i) => Object.assign(x, { seq: i + 1 })), evHR);
chk('恆熔：lastRound=met；碳費節省／繳納另外記錄、不送引擎', FH['goals.lastRound'] === 'met' && FH.excluded.some((x) => x.id === 'CS-HR-1' && x.why.includes('碳費')));
chk('進行中的成果不產生 lastRound', FB.engineFields([tBC, out({ id: 'OC-BC-0', status: 'ongoing', actual: 10 })].map((x, i) => Object.assign(x, { seq: i + 1 })), ev)['goals.lastRound'] === null);

console.log('== 回訪報告：引擎結論與規則層行動分開');
const R = FB.followup(L, { direction: '情境測試／補充資料', conclusion: '重新比較後，維持原策略', changed: false, reasons: [] }, [], ev);
chk('方向維持時，說明為什麼規則層建議調整報價或分期', R.rule.decision === '改試辦條件' && R.rule.adjustment.includes('報價或分期') && R.explain.includes('方向維持') && R.rule.why.includes('CS-BC-1') && R.rule.why.includes('OC-BC-1'));
chk('下一輪要看：同口徑轉換率，以及 persist 或另一項判準', R.rule.next_watch.some((x) => x.includes('30%')) && R.rule.next_watch.some((x) => x.includes('persist')));
chk('標出哪些由引擎採用、哪些只由規則層引用', R.by_layer.engine.some((x) => x.startsWith('goals.lastRound=not_met')) && R.by_layer.rule_only.some((x) => x.startsWith('CS-BC-1')));
const RH = FB.followup([tHR, fee, oHR], null, [], evHR);
chk('恆熔達標 → 擴大投入', RH.rule.decision === '擴大投入');

chk('「達目標 50%」標為試辦假設（未驗證），寫進理由', R.rule.assumptions.length === 1 && R.rule.assumptions[0].status === 'pilot_assumption' && R.rule.assumptions[0].value === 0.5 && R.rule.why.includes('試辦假設'));
chk('達標時沒有用到 50% 分界，不附試辦假設', RH.rule.assumptions.length === 0);
chk('回訪報告列出再評估條件', R.rule.reeval_when.length === 3 && R.rule.reeval_when[0].includes('訂閱試辦轉換率'));

console.log('== 多則事件');
const mix = L.concat([Object.assign({}, tHR, { scope: 'enterprise', seq: 7 })]), F2 = FB.engineFields(mix, 'EVT-OTHER_v1');
chk('另一則事件只看得到企業共用目標，並標示 shared／enterprise', F2['goals.lastRound'] === null && !F2.criteria.length && F2.used.length === 1 && F2.used[0].shared === true && F2['goals.target_scope'] === 'enterprise' && !F2.excluded.length);
chk('事件自己有目標時，目標文字用自己的，共用目標只用來對照', FB.engineFields(mix, ev)['goals.target'] === tBC.text && FB.engineFields(mix, ev)['goals.target_scope'] === 'event');

console.log(`\n${n} 項，失敗 ${fail}｜結果：${fail ? '有失敗' : '全部通過'}`); process.exit(fail ? 1 : 0);
