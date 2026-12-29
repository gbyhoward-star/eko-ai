// EKO 個案回饋共用規則（後端、背景程序與網頁同一份；TEST-ONLY）
// 回饋一律追加到同一個案；每筆綁定事件版本與當時的建議。重評時只把「已確認可用」的欄位送入引擎：
//   goals.lastRound ← 已完成觀察、同一指標同一口徑、事先設定目標的創新成果（met／not_met），其餘保留待確認
//   goals.target    ← 企業設定的目標文字（完整結果只留在個案紀錄）
//   signals[事件].criteria ← 通過核對的結構性判準證據（multi、persist…）
// 資金缺口、碳費節省等限制與財務影響另外記錄，不送入引擎。
// 同一企業有多則事件時：每則事件只採用綁定該事件的證據、成果與限制；只有 scope=enterprise 的目標（企業共用目標）可跨事件使用，並一律標示。
var EKO_FB = (function () {
  // 規則層門檻：試辦假設，尚未驗證；驗證後才改為通用門檻（status 改 validated）
  var PILOT = { id: 'progress_threshold', value: 0.5, status: 'pilot_assumption', label: '試辦假設', text: '「達目標 50%」這個分界是試辦假設，尚未驗證；驗證後才會定為通用門檻' };
  var KINDS = ['target', 'action', 'constraint', 'evidence', 'outcome'];
  var CRITERIA_OK = ['multi', 'persist', 'competitor', 'standard'];
  var DATE = /^\d{4}-\d{2}-\d{2}$/, ID = /^[A-Z]{2,4}-[A-Za-z0-9-]{2,40}$/, MID = /^[a-z0-9_]{2,40}$/;
  var s = function (v, n) { return String(v == null ? '' : v).slice(0, n || 200); };
  var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
  var period = function (p) { return p && DATE.test(p.from) && DATE.test(p.to) && p.from <= p.to ? { from: p.from, to: p.to } : null; };

  // 只收規定欄位；回傳 { doc } 或 { error }
  function clean(b) {
    b = b || {}; var e = [], k = b.kind, d = { id: s(b.id, 48), kind: k, event_key: s(b.event_key, 80), source: s(b.source, 200) };
    if (!ID.test(d.id)) e.push('id（如 FB-BC-1）'); if (KINDS.indexOf(k) < 0) e.push('kind（' + KINDS.join('／') + '）');
    if (!d.event_key) e.push('event_key'); if (!d.source) e.push('source（來源）');
    if (k === 'target') {
      d.metric_id = s(b.metric_id, 40); d.metric = s(b.metric, 120); d.unit = s(b.unit, 20); d.basis = s(b.basis, 160); d.baseline = num(b.baseline); d.target = num(b.target);
      d.better = b.better; d.due = b.due; d.set_at = b.set_at; d.text = s(b.text, 200); d.scope = b.scope == null ? 'event' : b.scope;   // event＝只用於這則事件；enterprise＝企業共用
      if (['event', 'enterprise'].indexOf(d.scope) < 0) e.push('scope（event／enterprise）');
      if (!MID.test(d.metric_id)) e.push('metric_id'); if (!d.metric) e.push('metric'); if (!d.basis) e.push('basis（口徑）');
      if (d.baseline == null || d.target == null) e.push('baseline／target（數字）'); if (['higher', 'lower'].indexOf(d.better) < 0) e.push('better（higher／lower）');
      if (!DATE.test(d.due || '')) e.push('due'); if (!DATE.test(d.set_at || '')) e.push('set_at'); if (!d.text) e.push('text（企業設定的目標文字）');
    } else {
      d.period = period(b.period); if (!d.period) e.push('period（from ≤ to，YYYY-MM-DD）');
      if (k === 'action') { d.action = s(b.action, 300); if (!d.action) e.push('action（實際行動）'); }
      if (k === 'constraint') { d.category = b.category; d.metric = s(b.metric, 120); d.value = s(b.value, 120); d.amount = num(b.amount);
        if (['funding', 'carbon_fee', 'other'].indexOf(d.category) < 0) e.push('category（funding／carbon_fee／other）'); if (!d.metric || !d.value) e.push('metric／value'); }
      if (k === 'evidence') { d.criteria_code = b.criteria_code; d.notices = [].concat(b.notices || []).slice(0, 10).map(function (n) { return { customer: s(n.customer, 60), change: s(n.change, 60), form: s(n.form, 10), grade: s(n.grade, 2), applies: n.applies === true, period: s(n.period, 20) }; });
        if (CRITERIA_OK.indexOf(d.criteria_code) < 0) e.push('criteria_code（' + CRITERIA_OK.join('／') + '）'); if (!d.notices.length) e.push('notices（證據清單）'); }
      if (k === 'outcome') { d.target_id = s(b.target_id, 48); d.metric_id = s(b.metric_id, 40); d.basis = s(b.basis, 160); d.actual = num(b.actual); d.status = b.status; d.data_complete = b.data_complete === true;
        if (!d.target_id) e.push('target_id'); if (!MID.test(d.metric_id)) e.push('metric_id'); if (!d.basis) e.push('basis（口徑）');
        if (['complete', 'ongoing'].indexOf(d.status) < 0) e.push('status（complete／ongoing）'); if (d.status === 'complete' && d.actual == null) e.push('actual（數字）'); }
    }
    return e.length ? { error: '回饋缺欄位或格式不符：' + e.join('、') } : { doc: d };
  }

  // 結構性判準核對：證據等級與判準分開；只有核對通過的判準才會送入引擎
  function gate(ev) {
    var n = ev.notices || [], uniq = function (f) { var o = {}; n.forEach(function (x) { o[f(x)] = 1; }); return Object.keys(o).length; };
    var c = ev.criteria_code, checks;
    if (c === 'multi') checks = [['兩份以上、來自不同客戶', uniq(function (x) { return x.customer; }) >= 2], ['指向同一類採購變化', uniq(function (x) { return x.change; }) === 1], ['都是書面（A 級）', n.every(function (x) { return x.form === '書面' && x.grade === 'A'; })], ['都適用本企業', n.every(function (x) { return x.applies; })]];
    else if (c === 'persist') checks = [['至少連續兩期的觀察', uniq(function (x) { return x.period; }) >= 2 && n.every(function (x) { return !!x.period; })], ['都是書面（A 級）', n.every(function (x) { return x.form === '書面' && x.grade === 'A'; })], ['都適用本企業', n.every(function (x) { return x.applies; })]];
    else checks = [['這項判準的核對規則尚未定義', false]];
    checks = checks.map(function (x) { return { text: x[0], ok: !!x[1] }; });
    return { code: c, confirmed: checks.every(function (x) { return x.ok; }), checks: checks };
  }

  // lastRound：只反映已完成觀察、同一指標同一口徑、事先設定目標的創新成果
  function lastRound(out, tgt) {
    if (!tgt) return { value: null, why: '找不到事先設定的目標（' + out.target_id + '）' };
    if (out.status !== 'complete') return { value: null, why: '試辦還在進行，保留待確認' };
    if (!out.data_complete) return { value: null, why: '資料不足，保留待確認' };
    if (out.metric_id !== tgt.metric_id) return { value: null, why: '指標不同（成果 ' + out.metric_id + '／目標 ' + tgt.metric_id + '），保留待確認' };
    if (out.basis !== tgt.basis) return { value: null, why: '口徑不同（成果「' + out.basis + '」／目標「' + tgt.basis + '」），保留待確認' };
    if (!(tgt.set_at <= out.period.to)) return { value: null, why: '目標設定在觀察期結束之後，不算事先設定' };
    var hit = tgt.better === 'higher' ? out.actual >= tgt.target : out.actual <= tgt.target;
    return { value: hit ? 'met' : 'not_met', why: (tgt.better === 'higher' ? '越高越好' : '越低越好') + '：實際 ' + out.actual + tgt.unit + '，目標 ' + tgt.target + tgt.unit + ' → ' + (hit ? '達成' : '未達成') };
  }
  function verdict(out, tgt) {
    var lr = lastRound(out, tgt); if (!lr.value) return { v: '待確認', why: lr.why };
    var span = tgt.target - tgt.baseline, p = span ? (out.actual - tgt.baseline) / span : 0, pct = Math.round(p * 100), th = Math.round(PILOT.value * 100);
    if (lr.value === 'met') return { v: '擴大投入', why: '達成目標（進度 ' + pct + '%）', progress: p };
    if (p >= PILOT.value) return { v: '改試辦條件', why: '未達目標但進度 ' + pct + '%（≥' + th + '%，試辦假設）', progress: p, assumption: PILOT };
    return { v: '換方案', why: '進度 ' + pct + '%（<' + th + '%，試辦假設）', progress: p, assumption: PILOT };
  }

  // 這則事件可用的紀錄：綁定這則事件的紀錄＋企業共用目標
  var shared = function (x) { return x.kind === 'target' && x.scope === 'enterprise'; };
  function forEvent(ledger, ev) { return ledger.filter(function (x) { return x.event_key === ev || shared(x); }); }
  // 依紀錄順序算出某則事件重評可用的引擎欄位（ev：事件版本，必填；upTo：只算到這一筆為止）
  // goals.target：有這則事件自己的目標就用自己的，沒有才用企業共用目標
  function engineFields(ledger, ev, upTo) {
    if (!ev) throw new Error('engineFields 需要事件版本');
    var L = [], i; for (i = 0; i < ledger.length; i++) { L.push(ledger[i]); if (upTo && ledger[i].id === upTo) break; }
    L = forEvent(L, ev);
    var T = {}, tg = null, out = { event_key: ev, 'goals.lastRound': null, 'goals.target': null, 'goals.target_id': null, 'goals.target_scope': null, criteria: [], used: [], excluded: [] };
    L.forEach(function (x) { if (x.kind === 'target' && (!tg || !shared(x) || shared(tg))) tg = x; });
    if (tg) { out['goals.target'] = tg.text; out['goals.target_id'] = tg.id; out['goals.target_scope'] = shared(tg) ? 'enterprise' : 'event'; }
    L.forEach(function (x) {
      if (x.kind === 'target') { T[x.id] = x; if (x === tg) out.used.push({ id: x.id, field: 'goals.target', scope: shared(x) ? 'enterprise' : 'event', shared: shared(x) }); else out.excluded.push({ id: x.id, shared: shared(x), why: (shared(x) ? '企業共用目標；' : '') + '只用來對照成果，目標文字以 ' + tg.id + ' 送出' }); }
      else if (x.kind === 'outcome') { var lr = lastRound(x, T[x.target_id]); if (lr.value) { out['goals.lastRound'] = lr.value; out.used.push({ id: x.id, field: 'goals.lastRound', value: lr.value, why: lr.why }); } else out.excluded.push({ id: x.id, why: 'lastRound ' + lr.why }); }
      else if (x.kind === 'evidence') { var g = gate(x); if (g.confirmed) { if (out.criteria.indexOf(g.code) < 0) out.criteria.push(g.code); out.used.push({ id: x.id, field: 'criteria', value: g.code }); } else out.excluded.push({ id: x.id, why: '判準 ' + g.code + ' 未通過核對：' + g.checks.filter(function (c) { return !c.ok; }).map(function (c) { return c.text; }).join('、') }); }
      else if (x.kind === 'constraint') out.excluded.push({ id: x.id, why: (x.category === 'funding' ? '資金限制' : x.category === 'carbon_fee' ? '碳費財務影響' : '限制條件') + '另外記錄，不送入引擎' });
      else out.excluded.push({ id: x.id, why: '實際行動只留在個案紀錄，由規則層引用（引擎不讀這類欄位）' });
    });
    return out;
  }

  // 回訪報告：引擎結論與規則層行動調整分開寫
  function followup(all, eng, sigCriteria, ev) {
    var ledger = forEvent(all, ev);
    var T = {}, last = null, cons = [], acts = [];
    ledger.forEach(function (x) { if (x.kind === 'target') T[x.id] = x; if (x.kind === 'outcome') last = x; if (x.kind === 'constraint') cons.push(x); if (x.kind === 'action') acts.push(x); });
    var F = engineFields(ledger, ev), crit = (sigCriteria || []).concat(F.criteria).filter(function (c, i, a) { return a.indexOf(c) === i; });
    var vd = last ? verdict(last, T[last.target_id]) : { v: '待回填', why: '尚未回填創新成果' }, tg = last ? T[last.target_id] : null, fund = cons.filter(function (c) { return c.category === 'funding'; })[0];
    var adj = vd.v === '改試辦條件' ? (fund ? '調整報價或分期條件，再試一期' : '調整試辦條件，再試一期') : vd.v === '擴大投入' ? '擴大試辦範圍' : vd.v === '換方案' ? '停止這個試辦，改試排序下一個方案' : '繼續觀察，等成果回填';
    var why = last ? '依 ' + last.id + '：' + (tg ? tg.metric + ' 實際 ' + last.actual + tg.unit + '（目標 ' + tg.target + tg.unit + '）' : '') + '，' + vd.why + (fund && vd.v === '改試辦條件' ? '；並依 ' + fund.id + '：' + fund.metric + ' ' + fund.value + '，先降低前期資金壓力' : '') : vd.why;
    var watch = [];
    if (tg) watch.push('下一期 ' + tg.metric + ' 是否達到 ' + tg.target + tg.unit + '（同一口徑：' + tg.basis + '）');
    if (crit.length < 2) watch.push('結構性判準目前 ' + crit.length + ' 項' + (crit.length ? '（' + crit.join('、') + '）' : '') + '，引擎需 ≥2 項才把訊號列為正式情境；有證據支持 ' + (crit.indexOf('persist') < 0 ? 'persist（持續超過一期）' : '另一項適用判準') + ' 時再送引擎重評');
    var when = [];   // 再評估條件：哪些情況會再送引擎重評
    if (tg) when.push('下一期「' + tg.metric + '」完成觀察並回填（同一口徑、資料完整）'); else when.push('先設定目標，再回填已完成觀察的成果');
    if (crit.length < 2) when.push('結構性判準的證據通過核對（目前 ' + crit.length + ' 項）');
    when.push('這則事件出現新版本，或有新的適用市場事件');
    var dirKept = eng && eng.changed === false;
    return {
      engine: eng ? { by: 'engine', direction: eng.direction, conclusion: eng.conclusion, changed: eng.changed, reasons: eng.reasons || [], notes: eng.notes || [] } : null,
      rule: { by: 'rule', decision: vd.v, adjustment: adj, why: why, next_watch: watch, reeval_when: when, assumptions: vd.assumption ? [vd.assumption] : [], cited: acts.concat(cons).concat(last ? [last] : []).map(function (x) { return x.id; }) },
      explain: (dirKept ? '引擎重評後方向維持（' + (eng.conclusion || eng.direction) + '）。' : eng ? '引擎重評結論：' + (eng.conclusion || eng.direction) + '。' : '引擎尚未重評。') + '規則層建議「' + adj + '」，理由：' + why + '。下一輪要看：' + watch.join('；') + '。',
      by_layer: { engine: F.used.map(function (u) { return u.field + (u.value ? '=' + u.value : '') + '（' + u.id + (u.shared ? '，企業共用目標' : '') + '）'; }), rule_only: F.excluded.map(function (x) { return x.id + '：' + x.why; }) }
    };
  }
  return { PILOT: PILOT, forEvent: forEvent, KINDS: KINDS, CRITERIA_OK: CRITERIA_OK, clean: clean, gate: gate, lastRound: lastRound, verdict: verdict, engineFields: engineFields, followup: followup };
})();
if (typeof module !== 'undefined') module.exports = EKO_FB;
