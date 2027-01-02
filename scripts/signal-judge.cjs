// 市場訊號 → 個案影響判斷（背景程序與 Worker 共用；TEST-ONLY）
// 沿用 eko-proc.cjs 的商模元素、情境需求對照、適用三態與 M2 判斷；這裡只加「與企業追蹤的商模方向、創新目標是否有交集」以及三問的整理。
// 依據狀態：BM_TYPES、DEMANDS、IP_SUPPORT 取自試用頁 data.js（論文或 v1.2 附錄 B）；SCA_OF、MECH、STEP 是草案，未經 Howard 決定，輸出會標「草案規則」。
var P = require('./eko-proc.cjs');
var SIGNAL_JUDGE = (function () {
  var RULES = 'signal-judge/0.1（草案）';
  var BM = { NMPBM: { name: '新市場滲透', el: ['CHA13', 'REV15', 'PAR9', 'PRO10', 'MAR12'] }, CRBM: { name: '成本重組', el: ['COS16', 'NCR14', 'TEC8'] }, NPDBM: { name: '新產品開發', el: ['OFF11', 'CAP7'] } };
  var IP = { feature: '新產品特性', market: '新產品市場', sales: '新產品銷售' };
  var SUP = { NMPBM: { feature: ['TW', 'ALL'], market: ['TW', 'ALL'], sales: [] }, CRBM: { feature: ['TW', 'ALL'], market: ['TW', 'ALL'], sales: ['TW', 'ALL'] }, NPDBM: { feature: ['TW', 'ALL'], market: ['TW', 'ALL'], sales: [] } };   // 論文 Table 8.54 H4
  var SCA = { cost: '成本效率', product_tech: '產品與技術差異化', relationship: '客戶關係', market_channel: '市場與通路覆蓋', partners: '合作夥伴網路', brand: '品牌與商譽' };
  var SCA_OF = { relationship: ['relationship', 'brand'], cost: ['cost'], efficiency: ['cost'], new_product: ['product_tech'], tech_sub: ['product_tech'], new_market: ['market_channel'], channel: ['market_channel'], supply: ['partners'], revenue: ['relationship'] };
  var MECH = {
    relationship: '客戶或主管機關把永續要求列為供貨條件；交不出證明時，既有訂單與新產品案的供應資格都可能受影響',
    cost: '稅費或投入成本上升，會壓縮毛利與新產品的報價空間',
    efficiency: '製程或效率標準提高，會影響單位成本與交期',
    new_product: '客戶需要的規格改變，現有產品可能無法滿足',
    tech_sub: '替代技術出現，現有產品或製程的差異化可能下降',
    new_market: '新客群出現，現有產品需要重新確認目標市場',
    channel: '銷售通路改變，新產品接觸客戶的方式可能跟著改變',
    supply: '供應或合作條件改變，交付能力與成本可能受影響',
    revenue: '客戶改變付費方式，收款時點與長期合約的條件可能跟著改變'
  };
  var SRC = { verified_document: 'doc', firsthand_unconfirmed: 'firsthand', multiple_secondary: 'multi', single_or_rumor: 'single' }, RANK = { doc: 3, firsthand: 2, multi: 2, single: 1 };
  var SC = { SC1: '能源或碳相關成本上升', SC2: '客戶或供應鏈提出永續要求', SC3: '法規或市場進入的要求' };
  var REQ = { data: '提供可查證的排放或產品碳足跡資料', renewable: '使用一定比例的再生電力', reduction: '實際減少排放', net: '達成淨零或碳中和' };
  var OFF = { reduction_only: '不接受用碳權抵換', allowed: '明文允許用碳權抵換', unspecified: '沒有說明能不能用碳權抵換' };
  var V = { APPLICABLE: '適用', NOT_APPLICABLE: '不適用', INSUFFICIENT: '證據不足' };
  var el = function (c) { return c + ' ' + P.ELEM[c]; }, uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); };

  var inq = function (s) { return String(s || '—').replace(/「/g, '『').replace(/」/g, '』'); };   // 外面已有「」時，內層改用『』
  // 判斷：適用／不適用／證據不足。每一步都留下依據；不適用與證據不足都不重評、不發警報。
  function judge(ev, intake, lab) {   // lab：{ ind: 產業代碼→名稱, reg: 地區代碼→名稱 }
    var pf = intake.profile || {}, g = intake.goals || {}, cl = P.classify(ev), d = cl.signal ? P.DEMANDS[cl.signal] : null, steps = [], miss = [];
    var I = function (c) { return (lab && lab.ind && lab.ind[c]) || c; }, G = function (c) { return (lab && lab.reg && lab.reg[c]) || c; }, sc = ev.scope || {}, inds = (sc.industries || []).map(I).join('、'), regs = (sc.regions || []).map(G).join('、');
    var firm = { industry: pf.industry, industry_label: I(pf.industry), region: pf.region, big_customer: pf.bigCust === 'yes' }, app = P.applies(ev, firm);
    var out = function (v, why) { return { verdict: v, verdict_label: V[v], why: why, steps: steps, missing: uniq(miss), signal: cl.signal, signal_label: cl.signal_label, evidence: cl.evidence.join('：'), rules: RULES }; };
    var scope = (inds ? '只適用「' + inds + '」產業' : '不限產業') + '，' + (regs ? '地區是「' + regs + '」' : '不限地區'), mine = '這家企業是「' + (pf.industry ? I(pf.industry) : '產業未填') + '」，位於「' + (pf.region ? G(pf.region) : '地區未填') + '」';
    steps.push(['適用範圍', '公告' + scope + '；' + mine]);
    if (app[0] === 'NOT_APPLICABLE') return out('NOT_APPLICABLE', '公告' + scope + '。' + mine + '，不在範圍內');
    if (app[0] === 'UNKNOWN') { miss.push(!pf.industry ? '企業的產業' : '企業的地區'); return out('INSUFFICIENT', app[1]); }
    if (!d) { miss.push('這則訊號屬於哪一類市場變化'); steps.push(['市場變化', cl.signal_label]); return out('INSUFFICIENT', '無法判定這則訊號會影響哪個商模元素'); }
    steps.push(['市場變化', cl.signal_label + ' → ' + d.direct.map(el).join('、') + '（直接）、' + d.partial.map(el).join('、') + '（可能）']);
    var t = BM[pf.focus], sca = [].concat(g.sca || []), hitD = t ? d.direct.filter(function (e) { return t.el.indexOf(e) >= 0; }) : [], hitP = t ? d.partial.filter(function (e) { return t.el.indexOf(e) >= 0; }) : [], hitS = sca.filter(function (s) { return (SCA_OF[cl.signal] || []).indexOf(s) >= 0; });
    if (!t && !sca.length) { miss.push('企業要追蹤的商模方向（主要競爭方式）或競爭優勢來源'); return out('INSUFFICIENT', '企業還沒有填要追蹤的商模方向與競爭優勢來源'); }
    steps.push(['追蹤方向', t ? '追蹤「' + t.name + '」' + (hitD.length ? '，直接對應 ' + hitD.map(el).join('、') : hitP.length ? '，只可能間接影響 ' + hitP.map(el).join('、') : '，這則訊號沒有碰到這個方向的元素') : '沒有選定單一方向']);
    steps.push(['競爭優勢', hitS.length ? '對應企業填的「' + hitS.map(function (s) { return SCA[s]; }).join('、') + '」（草案對照）' : '沒有對應到企業填的競爭優勢來源']);
    if (!hitD.length && !hitP.length && !hitS.length) { if (!t) { miss.push('企業要追蹤的商模方向（主要競爭方式）'); return out('INSUFFICIENT', '企業沒有選定單一商模方向，也沒有對應到競爭優勢來源'); } return out('NOT_APPLICABLE', '在適用範圍內，但沒有碰到企業追蹤的「' + t.name + '」，也沒有對應到競爭優勢來源'); }
    if (!hitD.length && !hitS.length) { miss.push('這則訊號對 ' + hitP.map(el).join('、') + ' 有直接影響的依據'); return out('INSUFFICIENT', '只可能間接影響企業追蹤的方向，依據不足'); }
    if (!IP[g.ipPrimary]) { miss.push('企業最優先的創新目標'); return out('INSUFFICIENT', '企業還沒有填創新目標，無法判斷影響哪項指標'); }
    steps.push(['創新目標', '最優先的是「' + IP[g.ipPrimary] + '」']);
    var cond = [].concat(ev.conditions || []); if (cond.length) { miss = miss.concat(cond); steps.push(['企業條件', '個案資料沒有：' + cond.join('、')]); return out('INSUFFICIENT', '要先確認企業是否符合公告的條件，目前個案裡沒有這些資料'); }
    var lv = P.m2Level(ev, cl, app); steps.push(['來源證據', cl.evidence.join('：')]);
    if (lv[0] !== 'TRIGGER_M1') { miss.push(ev.event_type === 'customer_procurement' ? '客戶本身的書面文件' : '主管機關文件，或第二個獨立來源'); return out('INSUFFICIENT', '來源證據還不夠，先不重評（' + cl.evidence[1] + '）'); }
    var o = out('APPLICABLE', (inds || regs ? '公告' + scope + '，這家企業符合' : '公告不限產業與地區') + '。它也碰到企業正在追蹤的' + (hitD.length ? '「' + t.name + '」方向，影響的是「' + hitD.map(function (e) { return P.ELEM[e]; }).join('、') + '」' : '競爭優勢來源「' + SCA[hitS[0]] + '」')); o.hit = { direct: hitD, partial: hitP, sca: hitS }; return o;
  }

  // 適用時送進引擎的輸入：同一類市場變化已存在就合併，不覆蓋企業原本填的內容；結構性判準維持空白（Howard 2026-12-29）
  function buildIntake(intake, ev, j) {
    var it = JSON.parse(JSON.stringify(intake)), note = [], src = SRC[ev.evidence_status], txt = '[' + ev.id + '] ' + ev.title; it.signals = it.signals || {};
    var o = it.signals[j.signal]; if (o && o.on) { o.text = (o.text ? o.text + '；' : '') + txt; if ((RANK[src] || 0) > (RANK[o.source] || 0)) o.source = src; if (j.hit.sca.length) o.sca = true; note.push('企業原本就有「' + P.DEMANDS[j.signal].name + '」，這則訊號併入同一項'); }
    else { it.signals[j.signal] = { on: true, text: txt, source: src, criteria: [], key: false, ip: false, sca: j.hit.sca.length > 0 }; note.push('新增市場變化「' + P.DEMANDS[j.signal].name + '」'); }
    var c = ev.carbon || {}; if (c.related === 'yes' && SC[c.challenge]) { it.sustain = it.sustain || {}; var C = it.sustain.challenges = it.sustain.challenges || {}, x = C[c.challenge];
      if (x && x.on) { x.reqs = uniq([].concat(x.reqs || [], c.reqs || [])); x.text = (x.text ? x.text + '；' : '') + txt; note.push('企業原本就有「' + SC[c.challenge] + '」，要求併入同一項'); }
      else { C[c.challenge] = { on: true, reqs: [].concat(c.reqs || []), offset: c.offset || 'unspecified', source: src, hard: c.hard || 'unknown', applies: 'yes', date: ev.effective_at || '', text: txt }; note.push('新增永續要求「' + SC[c.challenge] + '」'); } }
    return { intake: it, note: note };
  }

  // 涉及碳資產時要確認的條件；known 只用個案與公告已有的資料，沒有就列為未知，不補值
  function carbon(ev, intake, resp) {
    var c = ev.carbon || {}; if (c.related !== 'yes') return { related: c.related || 'unknown', text: c.related === 'no' ? '這則訊號沒有涉及碳資產，不判斷配置。' : '公告沒有說明是否涉及碳資產，先不判斷配置。', conditions: [] };
    var s = intake.sustain || {}, I = s.items || {}, ST = { existing: '已在運作', planned: '規劃中', idea: '構想中' }, pw = intake.power || {}, own = [['F1', '自有或簽約發電'], ['F6', '再生能源憑證'], ['F7a', '已實施的減排措施'], ['F7c', '碳信用'], ['F8', '排放盤查或查證']].filter(function (x) { return I[x[0]] && I[x[0]].on; }).map(function (x) { return x[1] + '（' + (ST[I[x[0]].status] || '狀態不明') + '）'; });
    var q = function (t, ok, v) { return { item: t, known: !!ok, value: ok ? v : '未知' }; }, rs = (c.reqs || []).map(function (r) { return REQ[r]; }).filter(Boolean), offKnown = c.offset === 'allowed' || c.offset === 'reduction_only';
    var L = [q('公告要求什麼', rs.length, rs.join('、')), q('接受哪種證明：自發電、購電合約、憑證或碳信用', offKnown, OFF[c.offset]), q('期限', ev.effective_at, ev.effective_at), q('需求量：年用電量或排放量，以及要求的比例', pw.kwh && pw.pct, '年用電 ' + pw.kwh + ' 度，要求 ' + pw.pct + '%'),
      q('現有資源', own.length, own.join('、')), q('現有憑證或合約有沒有重複計算，環境屬性屬於誰', false), q('價格、合約年限與可動用資金', false), q('能不能追溯序號並註銷', false)];
    var rows = (((((resp || {}).report || {}).dynamic || {}).portfolio || {}).rows || []).map(function (r) { return r.fnName + (r.ca && r.ca.length ? '：' + r.ca.map(function (x) { return x.name; }).join('、') : ''); });
    var n = L.filter(function (x) { return !x.known; }).length, out = { related: 'yes', conditions: L, candidates: rows };
    out.text = c.offset === 'reduction_only' ? '公告不接受碳信用抵換，所以碳信用對這項要求沒有配置價值；其他資源還缺 ' + n + ' 項資料。' : '目前還不能判斷有沒有配置價值，缺 ' + n + ' 項資料。'; return out;
  }

  // 企業現在先做的一件事（草案）
  function first(ev, j, intake) {
    var c = ev.carbon || {}, I = (intake.sustain || {}).items || {}, on = function (k) { return I[k] && I[k].on && I[k].status === 'existing'; }, rq = c.related === 'yes' ? c.reqs || [] : [];
    if (rq.indexOf('renewable') >= 0 && !on('F1') && !on('F6')) return { who: '永續或採購負責人', what: '向公告機關或主要客戶確認再生電力的比例、期限與接受的證明，再用最近 12 個月用電量算出缺口', then: '知道缺口後，才比較自發電、購電合約與憑證' };
    if (rq.indexOf('data') >= 0) return on('F8') ? { who: '永續或品保負責人', what: '核對現有盤查資料是否涵蓋公告要求的產品、年度與查證方式', then: '有缺口時，再決定補做產品碳足跡或查證' } : { who: '永續或品保負責人', what: '列出公告要求的產品與資料項目，指定一項主力產品先做盤查', then: '完成後再決定是否擴大到其他產品' };
    var a = (P.ACT[j.signal] || [{ who: '負責策略的主管', what: '確認這項變化對主力產品的影響', then: '確認後再決定' }])[0]; return { who: a.who, what: a.what, then: a.then };
  }

  // 組出警報內容：三問的答案全部標明哪些來自引擎、哪些是草案規則
  function alertOf(ev, j, intake, built, before, after, diff, resp) {
    var pf = intake.profile || {}, g = intake.goals || {}, d = P.DEMANDS[j.signal], t = BM[pf.focus], ipn = IP[g.ipPrimary], sm = pf.region === 'TW' ? ['TW', '台灣樣本'] : ['ALL', '全樣本'], ok = t && (SUP[pf.focus][g.ipPrimary] || []).indexOf(sm[0]) >= 0;
    var ch = !!(diff && diff.changed) || !!(before.direction && after.direction && before.direction !== after.direction), gaps = [].concat(after.needs || []), B = (resp.report || {}).bridge || {};
    (B.challenges || []).forEach(function (c) { if (/缺口/.test(c.status || '') && String(c.quote || '').indexOf(ev.id) >= 0) gaps.push(c.reqLabel + '：企業目前沒有已查證的資源可以滿足（' + c.status + '）'); });
    if ((B.candidates || []).some(function (c) { return /無法判斷/.test(c.capital || ''); })) gaps.push('可用資金與各方案的資本支出');
    if (!(intake.power || {}).kwh && (ev.carbon || {}).related === 'yes') gaps.push('最近 12 個月用電量');
    var weak = /測試|補充資料|排不出/.test(after.direction || '');
    return { rules: RULES, what: ev.summary, why: j.why,
      q1: { elements: d.direct.map(el), maybe: d.partial.map(el), mechanism: MECH[j.signal], metric: ipn, sca: j.hit.sca.map(function (s) { return SCA[s]; }), research: t ? (ok ? '論文（' + sm[1] + '）支持「' + t.name + '」與「' + ipn + '」有關，這是群體關係，不代表這家企業一定會發生' : '論文（' + sm[1] + '）沒有支持「' + t.name + '」與「' + ipn + '」的關係，這個影響只是推論') : '企業沒有選定單一方向，不引用研究關係' },
      q2: { change: ch, strategy: ch ? '調整：從「' + inq(before.direction) + '」改為「' + inq(after.direction) + '」' : weak ? '原策略先維持不變' : '維持「' + inq(before.direction) + '」', note: (diff && diff.conclusion ? 'EKO 引擎：' + diff.conclusion + '。' : '') + (weak ? '引擎還缺資料，排不出方案順序，目前結論是「' + inq(after.direction) + '」。' : ''), changes: ((diff && diff.changes) || []).map(function (s) { return s.replace(/（(外部要求|BMI 方向).*$/, ''); }), next: first(ev, j, intake) },
      q3: carbon(ev, intake, resp), engine_gaps: uniq(gaps), merged: built.note,
      limits: uniq(['影響機制與下一步是草案規則，還沒有由 Howard 審核', '個案資料來自企業自填，文件未經 EKO 查證', ev.note || '', (B.exploratory ? 'EKO 引擎把永續與能源部分標為探索性，不能當作投資建議' : '')]) };
  }
  return { RULES: RULES, V: V, SC: SC, REQ: REQ, OFF: OFF, judge: judge, buildIntake: buildIntake, alertOf: alertOf, carbon: carbon };
})();
if (typeof module !== 'undefined') module.exports = SIGNAL_JUDGE;
