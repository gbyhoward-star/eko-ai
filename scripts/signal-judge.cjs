// 市場訊號 → 個案影響判斷（背景程序與 Worker 共用；TEST-ONLY）
// 沿用 eko-proc.cjs 的商模元素、情境需求對照、適用三態與 M2 判斷；這裡只加「與企業追蹤的商模方向、創新目標是否有交集」以及三問的整理。
// 依據狀態：BM_TYPES、DEMANDS、IP_SUPPORT 取自試用頁 data.js（論文或 v1.2 附錄 B）；SCA_OF、MECH、REL 與 first() 是草案，未經 Howard 決定，輸出會標「草案規則」。
var P = require('./eko-proc.cjs');
var SIGNAL_JUDGE = (function () {
  var RULES = 'signal-judge/0.2（草案）';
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
  var STATUS = { final: '已正式公布', provisional: '暫定政治協議', proposal: '提案或預告', report: '媒體報導', unknown: '沒有說明' }, TENT = ['provisional', 'proposal', 'report'];   // 公告狀態：由管理員依原文標示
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
    if (ev.status && STATUS[ev.status]) steps.push(['公告狀態', STATUS[ev.status] + (TENT.indexOf(ev.status) >= 0 ? '，內容還可能改變' : '')]);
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

  // 企業現在先做的一件事（草案）：寫成可以交付的工作。who／what／then 供舊版面板與通知使用，其餘欄位給警報卡
  function first(ev, j, intake) {
    var c = ev.carbon || {}, rq = c.related === 'yes' ? c.reqs || [] : [], pw = rq.indexOf('renewable') >= 0, em = rq.some(function (r) { return r !== 'renewable'; });
    if (!rq.length) { var a = (P.ACT[j.signal] || [{ who: '負責策略的主管', what: '確認這項變化對主力產品的影響', then: '確認後再決定' }])[0]; return { who: a.who, what: a.what, then: a.then }; }
    return { who: '永續或採購負責人', what: '交出一份「受影響清單與缺口估算表」：先列出受影響的客戶、產品、交付期限與客戶接受的證明，再用最近 12 個月的' + (pw ? '用電' : '') + (pw && em ? '與' : '') + (em ? '排放' : '') + '資料估算缺口', then: pw ? '缺口算得出來後，才比較自發電、購電合約或憑證是否適合' : '缺口算得出來後，才決定要補資料還是投入減排',
      deliverable: '受影響清單與缺口估算表', columns: ['客戶', '產品', '既有訂單或新產品案', '交付期限', '客戶接受的證明'],
      steps: [{ title: '列清單', text: '每個客戶、每項產品各一列，填上表的五個欄位。還沒問到的寫「待客戶回覆」，不要先填推測值。' }].concat(
        pw ? [{ title: '算用電缺口', text: '缺口度數＝受影響產品最近 12 個月用電量 × 客戶要求的比例，減去已能證明的再生電力。公告沒有寫比例，客戶也還沒回覆時，先填用電量，缺口標「待比例」。' }] : [],
        em ? [{ title: '列排放資料缺口', text: '對照現有盤查，逐項產品標出：有沒有最近 12 個月的排放資料、有沒有產品碳足跡、是否經過查證。' }] : []),
      done: '每一列都有客戶書面回覆' + (pw ? '，而且用電缺口有度數' : '') + (em ? (pw ? '、' : '，而且') + '缺少的排放資料有負責人和完成日' : '') };
  }

  // 既有訂單與新產品案分開判斷（草案）。每條依據都標出處；沒有資料就寫資料不足，不推定有或沒有影響
  var REL = {
    orders: { gate: '已接單的產品也可能要附證明，才能交付', pend: ['哪些既有訂單在這個日期以後交付，屬於哪個客戶和產品', '訂單或合約有沒有寫入這項要求', '交不出證明時，客戶會退貨、延後還是允許補件'] },
    newp: { gate: '客戶可能在選供應商時就要看證明，時間會早於交付日', pend: ['進行中和規劃中的新產品案，以及各案的客戶、送審日和交付日', '客戶在哪個階段審核供應資格，接受哪些文件', '新產品還沒量產時，客戶接受估算值還是只收查證後的資料'] }
  };
  function paths(ev, j, intake, resp, at) {
    var g = intake.goals || {}, t = BM[(intake.profile || {}).focus], d = P.DEMANDS[j.signal], rel = j.signal === 'relationship', I = (intake.sustain || {}).items || {}, rq = (ev.carbon || {}).related === 'yes' ? ev.carbon.reqs || [] : [], B = (resp.report || {}).bridge || {}, when = ev.effective_at;
    var eng = (B.challenges || []).filter(function (c) { return String(c.quote || '').indexOf(ev.id) >= 0; }).map(function (c) { return c.reqLabel + '：' + c.status; }), engB = { src: 'EKO 引擎', text: (eng.length ? eng.join('；') + '。' : '') + '引擎只判斷到企業層級，沒有逐筆訂單或逐案的結果' };
    var own = rq.indexOf('data') >= 0 ? [{ src: '個案資料', text: I.F8 && I.F8.on && I.F8.status === 'existing' ? '企業自填已有排放盤查或查證，但沒有說明涵蓋哪些產品' : '企業沒有填現有的排放盤查' }] : []; if (rq.indexOf('renewable') >= 0) own.push({ src: '個案資料', text: (I.F1 && I.F1.on ? '自有或簽約發電' + (I.F1.status === 'existing' ? '已在運作' : '還在規劃') : '沒有填自有或簽約發電') + '；' + (I.F6 && I.F6.on ? '已填再生能源憑證' : '沒有填再生能源憑證') });
    var ann = { src: '公告', text: when ? '生效日或期限是 ' + when : '公告沒有寫生效日或期限' }, mon = Number(g.horizon) || 0, cross = false; if (mon && when) { var e = new Date(at); e.setMonth(e.getMonth() + mon); cross = e >= new Date(when); }
    var goal = { src: '個案資料', text: '最優先的創新目標是「' + IP[g.ipPrimary] + '」' + (g.target ? '，目標是「' + g.target + '」' : '') + (mon ? '，期限 ' + mon + ' 個月' + (cross ? '，會跨過公告的日期' : '') : '') };
    var rule = function (k) { return { src: '草案規則', text: rel ? REL[k].gate : MECH[j.signal] }; }, map = { src: '對照表', text: '「' + d.name + '」直接對應 ' + d.direct.map(el).join('、') + '，可能對應 ' + d.partial.map(el).join('、') + '（v1.2 附錄 B，暫行）' };
    return [
      { id: 'orders', title: '既有訂單是否受影響', status: '資料不足', answer: '還不能確認。' + (when ? when + ' 以後交付的訂單要先查。' : '要先查交付中的訂單。'), elements: d.direct.map(function (x) { return { name: el(x), level: '直接對應' }; }).concat(d.partial.map(function (x) { return { name: el(x), level: '可能，依據不足' }; })), basis: [ann].concat(own, [engB, map, rule('orders')]),
        pending: (rel ? REL.orders.pend : ['哪些既有訂單會碰到這項變化，屬於哪個客戶和產品']).concat(rq.indexOf('data') >= 0 ? ['現有盤查有沒有涵蓋這些產品，是否經過查證'] : []) },
      { id: 'new_product', title: rel ? '新產品案是否仍有供應資格' : '新產品案是否受影響', status: '資料不足', answer: rel ? '還不能確認。個案裡沒有新產品案清單，也沒有客戶的審核條件。' : '還不能確認。個案裡沒有新產品案清單。', elements: d.direct.map(function (x) { return { name: el(x), level: '直接對應' }; }).concat(rel ? [{ name: el('OFF11'), level: '草案推論，對照表沒有這一條' }] : []), basis: [goal, engB, rule('newp')].concat(t ? [{ src: '論文', text: research(intake) }] : []),
        pending: rel ? REL.newp.pend : ['進行中和規劃中的新產品案，以及各案的客戶和交付日'] }
    ];
  }
  function research(intake) { var pf = intake.profile || {}, ip = (intake.goals || {}).ipPrimary, t = BM[pf.focus], sm = pf.region === 'TW' ? ['TW', '台灣樣本'] : ['ALL', '全樣本'], ok = (SUP[pf.focus][ip] || []).indexOf(sm[0]) >= 0;
    return sm[1] + (ok ? '支持' : '沒有支持') + '「' + t.name + '」與「' + IP[ip] + '」有關' + (ok ? '。這是群體關係，不代表這家企業一定會發生' : '，這個影響只是推論'); }

  // 組出警報內容。引擎結論（engine）與草案規則（paths、next）分開放，不互相改寫
  function alertOf(ev, j, intake, built, before, after, diff, resp, at) {
    var g = intake.goals || {}, d = P.DEMANDS[j.signal], ch = !!(diff && diff.changed) || !!(before.direction && after.direction && before.direction !== after.direction), need = [], B = (resp.report || {}).bridge || {};
    if ((B.candidates || []).some(function (c) { return /無法判斷/.test(c.capital || ''); })) need.push('可用資金與各方案的資本支出');
    return { rules: RULES, what: ev.summary, why: j.why, status: ev.status && ev.status !== 'unknown' ? STATUS[ev.status] : '', next: first(ev, j, intake), paths: paths(ev, j, intake, resp, at || new Date().toISOString()), metric: IP[g.ipPrimary], elements: d.direct.map(el), maybe: d.partial.map(el),
      engine: { before: before.direction, after: after.direction, changed: ch, conclusion: (diff && diff.conclusion) || '', basis: after.basis || [], reasons: (diff && diff.reasons) || [], changes: ((diff && diff.changes) || []).map(function (s) { return s.replace(/（(外部要求|BMI 方向).*$/, ''); }), needs: uniq([].concat(after.needs || [], need)) },
      carbon: carbon(ev, intake, resp), merged: built.note,
      limits: uniq([TENT.indexOf(ev.status) >= 0 ? '公告狀態是「' + STATUS[ev.status] + '」，內容還可能改變' : '', '標「草案規則」的內容還沒有由 Howard 審核', '個案資料由企業自填，文件未經 EKO 查證', ev.note || '', (B.exploratory ? 'EKO 引擎把永續與能源部分標為探索性，不能當作投資建議' : '')]) };
  }
  return { RULES: RULES, V: V, SC: SC, REQ: REQ, OFF: OFF, STATUS: STATUS, judge: judge, buildIntake: buildIntake, alertOf: alertOf, carbon: carbon };
})();
if (typeof module !== 'undefined') module.exports = SIGNAL_JUDGE;
