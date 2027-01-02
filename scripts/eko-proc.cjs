// EKO 工作版：事件分類、企業別重評、主動警報（同一份程式給網頁與背景程序使用）
// 規則來源：商模元素名稱與「情境需求 → 商模元素」固定對照表取自 Maggie 試用頁 data.js（v1.2 附錄 B，L2-暫行）。
// 事件類型 → EKO 市場變化的對照、適用判斷、交辦職能皆為草案（未經 Howard 決定）。
var EKO_PROC = (function () {
  var ELEM = { CAP7: '新能力', TEC8: '新技術', PAR9: '新夥伴', PRO10: '新流程', OFF11: '新產品提供', MAR12: '新市場', CHA13: '新通路', NCR14: '新顧客關係', REV15: '新收入模式', COS16: '新成本結構' };
  var DEMANDS = {
    new_product: { name: '新功能、新產品需求', direct: ['OFF11', 'CAP7'], partial: ['TEC8'] },
    cost: { name: '價格壓力、成本競爭', direct: ['COS16'], partial: ['TEC8', 'PRO10'] },
    new_market: { name: '新客群、新市場', direct: ['MAR12'], partial: ['CHA13', 'PAR9'] },
    channel: { name: '通路改變', direct: ['CHA13'], partial: ['PAR9'] },
    relationship: { name: '客戶關係、留存、ESG 要求', direct: ['NCR14'], partial: ['REV15'] },
    revenue: { name: '收入模式改變（訂閱、服務化）', direct: ['REV15'], partial: ['NCR14'] },
    tech_sub: { name: '技術替代', direct: ['TEC8'], partial: ['CAP7', 'OFF11'] },
    supply: { name: '供應鏈、夥伴變化', direct: ['PAR9'], partial: ['PRO10'] },
    efficiency: { name: '生產效率、製程要求', direct: ['PRO10'], partial: ['TEC8', 'COS16'] }
  };
  // 草案：事件類型 → EKO 市場變化
  var TYPES = {
    policy: { label: '政策或法規', signal: 'relationship' },
    carbon_price: { label: '碳價', signal: 'cost' },
    green_power_supply: { label: '綠電供應', signal: 'supply' },
    customer_procurement: { label: '客戶採購變化', signal: null, sub: { subscription_pricing: 'revenue', esg_requirement: 'relationship', price_down: 'cost', new_spec: 'new_product' } },
    other: { label: '其他', signal: null }
  };
  var EVID = { verified_document: ['A', '有文件可核對'], firsthand_unconfirmed: ['B', '一手消息，尚無文件'], multiple_secondary: ['B', '兩個以上獨立二手來源'], single_or_rumor: ['C', '單一來源或傳聞'] };
  // 草案：市場變化 → 第一個行動與接手職能
  var ACT = {
    revenue: [{ who: '業務／客戶經理', what: '向主要客戶取得訂閱制的書面通知：起始日、適用品項、計價方式', then: '拿到後決定是否把「新收入模式」列為策略重點' },
              { who: '財務', what: '用現有訂單試算改為訂閱或月費後 12 個月的現金流', then: '拿到後決定是否需要調整報價或營運資金' }],
    relationship: [{ who: '永續或品保', what: '取得客戶要求的文件與期限', then: '拿到後決定要不要列為硬性要求' }],
    cost: [{ who: '財務', what: '估算成本變動對毛利的影響', then: '拿到後決定是否調整成本結構' }],
    supply: [{ who: '採購', what: '確認供應或合約條件的變動', then: '拿到後決定是否換供應來源' }],
    new_product: [{ who: '研發或產品', what: '確認客戶規格與時程', then: '拿到後決定是否開發' }]
  };
  function key(ev) { return ev.id + '_v' + ev.version; }
  function classify(ev) {
    var t = TYPES[ev.event_type] || TYPES.other, sig = (t.sub && t.sub[ev.event_subtype]) || t.signal || null;
    var miss = ['source', 'published_at', 'event_type', 'scope', 'evidence_status'].filter(function (k) { return ev[k] == null || ev[k] === ''; });
    return { type_label: t.label, signal: sig, signal_label: sig ? DEMANDS[sig].name : '無法判定（事件類型沒有對應的市場變化）', evidence: EVID[ev.evidence_status] || ['?', '未標示'], missing_fields: miss };
  }
  // 適用性三態（Howard 2026-12-28 23:32）：NOT_APPLICABLE＝保留判斷紀錄；UNKNOWN＝列為待查證；CONFIRMED＝往下判斷證據
  function applies(ev, firm) {
    var sc = ev.scope || {}, ind = sc.industries || [], reg = sc.regions || [];
    if (ind.length && !firm.industry) return ['UNKNOWN', '企業沒有填產業，無法判斷是否在事件範圍內'];
    if (reg.length && !firm.region) return ['UNKNOWN', '企業沒有填地區，無法判斷是否在事件範圍內'];
    if (ind.length && ind.indexOf(firm.industry) < 0) return ['NOT_APPLICABLE', '產業「' + firm.industry_label + '」不在事件範圍內（' + ind.join('、') + '）'];
    if (reg.length && reg.indexOf(firm.region) < 0) return ['NOT_APPLICABLE', '地區 ' + firm.region + ' 不在事件範圍內'];
    var why = '產業「' + firm.industry_label + '」在事件範圍內';
    if (sc.customer_relation) why += firm.big_customer ? '，且企業依賴主要客戶（問卷：有大客戶）' : '；企業未表示依賴主要客戶，影響程度待查';
    return ['CONFIRMED', why];
  }
  // M2 v0.4（PR #29，TEST-ONLY／規格層級有條件通過）§3.1、§4.1、§6 的子集：來源是否足夠 → 適用性 → 是否觸及 M1 輸入
  // 依 Howard 2026-12-28 23:32：先判適用性，再判證據（與 PR #29 M2 v0.4 §6「先判來源、再判適用性」的順序不同，已記入對照）
  function m2Level(ev, cl, app) {
    if (app[0] === 'NOT_APPLICABLE') return ['IGNORE', '不適用：保留判斷紀錄，不通知'];
    if (app[0] === 'UNKNOWN') return ['OBSERVE', '適用性未知：列為待查證，不通知、不重評'];
    var g = cl.evidence[0], cust = ev.event_type === 'customer_procurement';
    if (g === 'C') return ['OBSERVE', '只有 C 級來源（M2 §6 序 1）：只觀察，不觸發重評'];
    var enough = cust ? ev.evidence_status === 'verified_document' : (ev.evidence_status === 'verified_document' || ev.evidence_status === 'multiple_secondary');
    if (!enough) return ['ALERT', cust ? '已確認適用，但客戶要求只有「客戶本身已核對的文件」才能成立；目前是 ' + g + ' 級（M2 §3.1）：發補證提醒，證據達標後再觸發重評' : '已確認適用，但來源不足：發補證提醒，證據達標後再觸發重評'];
    if (!cl.signal) return ['ALERT', '沒有觸及任何 M1 輸入（M2 §6 序 6）'];
    return ['TRIGGER_M1', '已確認適用、來源足夠、觸及 M1 輸入「' + cl.signal_label + '」（M2 §6 序 12）：觸發既有引擎重評'];
  }
  var TN = { NPDBM: '新產品開發', NMPBM: '新市場滲透', CRBM: '成本重組' };   // 商模型態名稱（data.js）
  function dirOf(run) {   // 從實際引擎回應取出主要方向（與試用頁 verDir 同一欄位）
    try { var res = run.assessment.main.result, dc = res.decision, r = res.ranked || [], c = (res.candidates || []).find(function (x) { return x.id === r[0]; });
      if (!dc) return null; if (dc.type === 'insufficient') return '排不出方向'; if (!c) return dc.type;
      return (c.kind === 'maintain' ? '維持現有商業模式' : c.kind === 'strengthen' ? '強化「' + (TN[c.theme] || c.theme) + '」' : '條件式轉型：加入「' + (TN[c.theme] || c.theme) + '」') + (dc.type === 'conditional' ? '（還有條件沒確認）' : dc.type === 'test' ? '（可先試辦）' : '');
    } catch (_) { return null; }
  }
  // 主流程：回傳要寫入的重評、通知與紀錄；existing 是已存在的通知 id
  function process(ev, firms, runs, existing, now) {
    var k = key(ev), cl = classify(ev), out = { reevals: [], notices: [], logs: [] };
    out.logs.push({ at: now, event: k, step: 'classify', text: '分類為「' + cl.type_label + '」→ 市場變化「' + cl.signal_label + '」；證據 ' + cl.evidence[0] + '（' + cl.evidence[1] + '）' + (cl.missing_fields.length ? '；缺欄位：' + cl.missing_fields.join('、') : '') });
    firms.forEach(function (f) {
      var a0 = applies(ev, f), a = [a0[0] === 'CONFIRMED', a0[1], a0[0]], d = cl.signal ? DEMANDS[cl.signal] : null, run = runs[f.id + '__' + k] || null, base = f.baseline || {};
      var lv = m2Level(ev, cl, a0), trig = lv[0] === 'TRIGGER_M1';
      var before = (run && run.before_dir) || base.direction, after = trig ? (run && run.after_dir) || null : null, scen = !trig && run ? run.after_dir : null;
      var pend = [];
      if (a[0] && cl.evidence[0] !== 'A') pend.push('事件尚無可核對的文件（證據 ' + cl.evidence[0] + '），需取得客戶書面通知');
      if (trig && !run) pend.push('等待實際引擎重算結果（Maggie 測試服務）');
      if (a[0] && d) pend.push('「' + d.partial.map(function (e) { return ELEM[e]; }).join('、') + '」只列為可能受影響，依據不足，待驗證');
      var rv = { id: f.id + '__' + k, event: k, firm: f.id, firm_name: f.name, applies: a[0], applicability: a0[0], reason: a[1], m2_level: lv[0], m2_reason: lv[1], signal: cl.signal,
        elements_direct: a[0] && d ? d.direct.map(function (e) { return e + ' ' + ELEM[e]; }) : [], elements_partial: a[0] && d ? d.partial.map(function (e) { return e + ' ' + ELEM[e]; }) : [],
        before: before || '（無基準）', before_source: run ? (run.meta && run.meta.label ? run.meta.label : run.meta && run.meta.mock ? '模擬引擎（本機驗收）' : '實際引擎（' + (run.meta && run.meta.page_commit || '') + '）') : (base.source || '無'),
        after: a0[0] === 'NOT_APPLICABLE' ? '不適用，不重算' : a0[0] === 'UNKNOWN' ? '待查證，不重算' : trig ? after : '依 M2 不重算（' + lv[0] + '）', after_source: trig ? (run ? (run.meta && run.meta.label ? run.meta.label : run.meta && run.meta.mock ? '模擬引擎（本機驗收）' : '實際引擎（' + (run.meta && run.meta.page_commit || '') + '）') : '待引擎重算') : '—',
        scenario_ref: scen ? scen + '（實際引擎情境參考，不採用為現況）' : null, engine_reasons: run && run.reasons || [],
        changed: !!(after && before && after !== before), pending: a0[0] === 'UNKNOWN' ? ['補齊企業的產業或地區後重新判斷適用性'] : a[0] ? pend : [], at: now };
      out.reevals.push(rv);
      out.logs.push({ at: now, event: k, step: 'reeval', firm: f.id, text: f.name + '：' + ({ CONFIRMED: '適用', NOT_APPLICABLE: '不適用', UNKNOWN: '適用性未知' })[a0[0]] + '。' + a[1] + '；M2 判斷 ' + lv[0] + '（' + lv[1] + '）' + (trig ? (run ? '；已引用實際引擎前後結果' : '；已排入引擎重算') : a0[0] === 'NOT_APPLICABLE' ? '；保留判斷紀錄，不發通知' : a0[0] === 'UNKNOWN' ? '；列為待查證，不通知' : '；發補證提醒，不重算') });
      if (lv[0] !== 'ALERT' && lv[0] !== 'TRIGGER_M1') return;
      var nid = f.id + '__' + k;
      if (existing.indexOf(nid) >= 0) { out.logs.push({ at: now, event: k, step: 'notify', firm: f.id, text: '同一事件版本已通知過，不重複通知' }); return; }
      var change = !trig ? '先補證據，原策略「' + (before || '—') + '」暫不改：取得客戶書面文件後才重評' : after ? (rv.changed ? '要調整：從「' + before + '」改為「' + after + '」' : '方向不變（仍為「' + before + '」），但要補上這項變化的因應') : '暫不改變原策略「' + (before || '—') + '」：重算結果回來前，先完成下面的查證';
      var acts = ACT[cl.signal] || [{ who: '負責策略的主管', what: '確認這項變化是否屬實', then: '確認後再決定' }];
      if (!trig) acts = [{ who: '業務／客戶經理', what: '向客戶取得這項要求的書面文件（內容、起始日、適用品項）', then: '文件核對後，系統依 M2 規則重新判斷是否觸發重評' }].concat(acts.slice(1));
      out.notices.push({ id: nid, firm: f.id, event: k, read: false, at: now, level: lv[0], level_reason: lv[1],
        title: ev.title, what: ev.summary, why: a[1], elements: rv.elements_direct.concat(rv.elements_partial.map(function (e) { return e + '（可能，待驗證）'; })),
        strategy: change, engine_reasons: rv.engine_reasons, actions: acts, evidence: cl.evidence.join('：'), source: ev.source && ev.source.name, published_at: ev.published_at, effective_at: ev.effective_at || '' });
      out.logs.push({ at: now, event: k, step: 'notify', firm: f.id, text: '已發站內通知（' + lv[0] + '）給' + f.name });
    });
    return out;
  }
  return { m2Level: m2Level, ACT: ACT, ELEM: ELEM, DEMANDS: DEMANDS, TYPES: TYPES, EVID: EVID, key: key, classify: classify, applies: applies, process: process, dirOf: dirOf };
})();
if (typeof module !== 'undefined') module.exports = EKO_PROC;
