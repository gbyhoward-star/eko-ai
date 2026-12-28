// EKO 個案流程共用邏輯（網頁與背景程序同一份；TEST-ONLY）
// intakeOf：依現行網頁送出的欄位組成引擎輸入（待已核准的 API 規格確認）；bridge：再生電力描述性計算（不是 EKO 規則）。
var EKO_CORE = (function () {
  var num = function (v) { return v === '' || v == null || isNaN(Number(v)) ? null : Number(v); };
  function bridge(st) {   // 再生電力：綠電去重＋同一客戶期限
    var r = st.req || {}, p = st.power || {}; if (r.on !== 'yes') return { state: 'none' };
    var pct = num(r.pct), kwh = num(p.kwh), date = r.date || '', src = [['self', '自發自用'], ['ppa', '購電合約'], ['rec', '再生能源憑證']].filter(function (x) { return num(p[x[0]]) != null; });
    var miss = []; if (pct == null) miss.push('客戶要求的再生電力比例'); if (!date) miss.push('客戶要求的期限'); if (kwh == null) miss.push('要求範圍一年用電量'); if (!src.length) miss.push('現有綠電（自發、購電合約或憑證）');
    if (num(p.rec) > 0 && ['same', 'separate'].indexOf(p.recFrom) < 0) miss.push('憑證是否來自購電合約或自發電');
    if (pct != null && (!isFinite(pct) || pct < 0 || pct > 100)) miss.push('有效的再生電力比例（0% 至 100%）');
    if (kwh != null && (!isFinite(kwh) || kwh <= 0)) miss.push('大於零的年用電量');
    if (src.some(function (x) { return !isFinite(num(p[x[0]])) || num(p[x[0]]) < 0; })) miss.push('有效且非負的現有綠電度數');
    if (p.recFrom === 'same' && num(p.rec) > 0 && !(num(p.self) > 0 || num(p.ppa) > 0)) miss.push('憑證對應的自發自用或購電合約度數');
    var o = { pct: pct, kwh: kwh, date: date, miss: miss, dup: p.recFrom === 'same' && num(p.rec) > 0 };
    if (miss.length) { o.state = 'missing'; return o; }
    var green = (num(p.self) || 0) + (num(p.ppa) || 0) + (o.dup ? 0 : (num(p.rec) || 0)), need = kwh * pct / 100;
    o.green = green; o.need = need; o.share = kwh ? green / kwh * 100 : 0; o.gap = Math.max(0, need - green); o.state = green >= need ? 'enough' : 'gap'; o.recExcluded = o.dup ? num(p.rec) : 0; return o;
  }
  function intakeOf(st) {
    var b = bridge(st), ans = {}; Object.keys(st.answers || {}).forEach(function (k) { if (st.answers[k] >= 1) ans[k] = st.answers[k]; });
    var it = { profile: Object.assign({}, st.profile), facts: {}, answers: ans, goals: { ipPrimary: st.goals.ipPrimary, ipSecondary: '', horizon: st.goals.horizon, target: '', lastRound: '', sca: st.goals.sca || [] }, signals: {}, cra: {}, feas: { E: '', T: '', pilot: '' }, sustain: { challenges: {}, items: {}, inventory: '', profile: {} }, m1: { needs: {}, ops: {}, scope: {} } };
    var r = st.req || {}, p = st.power || {};
    if (r.on === 'yes') { it.sustain.challenges.SC2 = { on: true, reqs: ['renewable'], offset: '', source: 'doc', hard: 'yes', applies: 'yes', date: r.date, text: r.text || ('客戶要求 ' + r.pct + '% 再生電力') };
      it.power = Object.assign({ pct: r.pct, date: r.date }, p);
      if (b.state === 'enough') { it.sustain.inventory = 'yes'; if (num(p.self) > 0 || num(p.ppa) > 0) it.sustain.items.F1 = { on: true, status: 'existing' }; if (num(p.rec) > 0 && !b.dup) it.sustain.items.F6 = { on: true, status: 'existing' }; } }
    return it;
  }
  var get = function (o, p) { return p.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); };
  function pick(o, paths) { for (var i = 0; i < paths.length; i++) { var v = get(o, paths[i]); if (v != null && !(Array.isArray(v) && !v.length) && v !== '') return { path: paths[i], v: v }; } return null; }
  var TN = { NPDBM: '新產品開發', NMPBM: '新市場滲透', CRBM: '成本重組' }, TH = { NPDBM: 'NPD', CRBM: 'CR', NMPBM: 'NMP' };
  function dirOf(j) {
    try { var res = j.assessment.main.result, dc = res.decision, r = res.ranked || [], c = (res.candidates || []).find(function (x) { return x.id === r[0]; });
      if (!dc) return null; if (dc.type === 'insufficient') return '排不出方向'; if (!c) return dc.title || dc.type;
      return (c.kind === 'maintain' ? '維持現有商業模式' : c.kind === 'strengthen' ? '強化「' + (TN[c.theme] || c.theme) + '」' : '條件式轉型：加入「' + (TN[c.theme] || c.theme) + '」') + (dc.type === 'conditional' ? '（還有條件沒確認）' : dc.type === 'test' ? '（可先試辦）' : '');
    } catch (_) { return null; }
  }
  var BASIS = ['assessment.main.result.decision.text', 'report.p1.priority.text', 'assessment.main.result.basis', 'assessment.main.result.reasons', 'assessment.main.result.decision.reasons', 'assessment.main.result.decision.why', 'report.basis', 'report.why'];
  var ACTION = ['report.actions.steps', 'report.p1.priority.first', 'report.first_action', 'report.actions', 'report.next', 'assessment.main.result.next_steps', 'assessment.main.result.decision.next'];
  var VERSION = ['version', 'engine_version', 'rules_version', 'meta.version', 'report.version'];
  // 引擎回應 → 報告欄位，每項標示來源路徑；找不到的標「待查證」，不由前端補值
  function adapt(j, headerVersion) {
    var res = get(j, 'assessment.main.result') || null, top = res && (res.candidates || []).find(function (x) { return x.id === (res.ranked || [])[0]; });
    var eb = pick(j, BASIS), ea = pick(j, ACTION), ev = pick(j, VERSION), dir = dirOf(j), ver = ev ? ev.v : headerVersion || null;
    var str = function (x) { return typeof x === 'string' ? x : (x && (x.text || x.label || x.title)) || JSON.stringify(x); };
    var needs = get(j, 'assessment.main.result.decision.needs') || [];
    return { mode: j && j.MOCK ? 'mock' : 'live', needs: [].concat(needs).map(str), schema: get(j, 'ledger.schema') || null, bridge_version: get(j, 'report.bridge.version') || get(j, 'bridgeNow.version') || null, bridge_commit: get(j, 'report.bridge.source.commit') || null, sample: get(j, 'report.evidence.main.basis') || null, dim: top ? TH[top.theme] || null : null, direction: dir || '（回應中找不到方向欄位）', decision: res && res.decision ? res.decision.type : null,
      basis: eb ? [].concat(eb.v).map(str).slice(0, 6) : [], engine_action: ea ? [].concat(ea.v).map(str).slice(0, 4) : null, version: ver,
      src: { direction: dir ? 'engine:assessment.main.result' : 'pending', basis: eb ? 'engine:' + eb.path : 'pending', action: ea ? 'engine:' + ea.path : 'frontend', version: ev ? 'engine:' + ev.path : headerVersion ? 'engine:header x-eko-version' : 'pending' }, keys: Object.keys(j || {}) };
  }
  // 重評回應的前後比較（引擎 diff.dyn；只有帶 prev 時才有）
  function diffOf(j) { var d = get(j, 'diff.dyn'); if (!d) return null;
    return { changed: !!d.strategyChanged, conclusion: d.conclusion || null, from: get(d, 'from.title') || null, to: get(d, 'to.title') || null, reasons: (d.reasons || []).map(function (x) { return x.text || String(x); }),
      changes: (get(j, 'diff.changes') || []).slice(0, 6).map(function (c) { return (c.area || '') + '：' + (c.from || '') + ' → ' + (c.to || '') + (c.why ? '（' + c.why + '）' : ''); }), rule: d.rule || null }; }
  return { diffOf: diffOf, num: num, bridge: bridge, intakeOf: intakeOf, adapt: adapt, dirOf: dirOf, pick: pick };
})();
if (typeof module !== 'undefined') module.exports = EKO_CORE;
