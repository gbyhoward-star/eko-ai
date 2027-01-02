// 市場訊號警報卡（TEST-ONLY）：EKO 試用頁的警報面板與 /alerts 共用同一份。只顯示背景程序寫入個案的內容，不在瀏覽器判斷。
(function () {
  'use strict';
  var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }, T = function (t) { return t ? new Date(t).toLocaleString('zh-TW', { hour12: false, timeZone: 'Asia/Taipei' }) : '—'; };
  var A = function (s) { return /^https?:\/\//i.test(s.url || '') ? '<a href="' + E(s.url) + '" target="_blank" rel="noopener noreferrer">' + E(s.name || s.url) + '，看原文</a>' : E(s.name || '—'); }, L = function (a) { return '<ul>' + a.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>'; };
  var css = '.sgc{border:1px solid var(--line,#33504b);border-radius:12px;padding:18px;margin:14px 0;overflow-wrap:anywhere;line-height:1.7}.sgc h4{font-size:19px;line-height:1.45;margin:0 0 4px}.sgc h5{font-size:15px;margin:18px 0 4px}.sgc p{margin:4px 0}.sgc ul{margin:4px 0;padding-left:20px}.sgc .sgm{font-size:13.5px;opacity:.8}.sgc .sgn{border:2px solid #2bb58a;border-radius:10px;padding:12px 14px;margin:14px 0}.sgc .sgn b.h{display:block;font-size:14px;margin-bottom:2px}.sgc table{width:100%;border-collapse:collapse;font-size:14px}.sgc td{border-top:1px solid var(--line,#33504b);padding:6px 10px 6px 0;vertical-align:top}.sgc td:last-child{width:42%}.sgc summary{cursor:pointer;min-height:32px}';
  function style() { if (!document.getElementById('sgc-css')) { var s = document.createElement('style'); s.id = 'sgc-css'; s.textContent = css; document.head.appendChild(s); } }
  function src(ev) { var s = ev.source || {}, r = ev.review || {}; return '<h5>來源</h5><p>' + A(s) + '</p><p class="sgm">發布 ' + E(String(ev.published_at || '').slice(0, 10)) + (ev.effective_at ? '，生效或期限 ' + E(ev.effective_at) : '') + '，證據等級 ' + E(ev.evidence) + (s.license ? '，使用條件 ' + E(s.license) : '') + '</p><p class="sgm">' + E(r.by || '') + '於 ' + E(T(r.submitted_at || r.at)) + ' 審閱並送交。納入理由：' + E(r.reason || '—') + '</p>'; }
  // 一則警報：發生什麼事、為何有關、先做哪一件事、三問、來源、限制
  window.EKO_SIGNAL_CARD = function (rv) {
    style(); var a = rv.signal_alert, ev = rv.event, n = a.q2.next, c = a.q3;
    return '<article class="sgc" data-alert="' + E(rv.id) + '"><p class="sgm">策略警報，' + E(T(rv.at)) + '</p><h4>' + E(ev.title) + '</h4><h5>發生什麼事</h5><p>' + E(a.what) + '</p><h5>為什麼和你們有關</h5><p>' + E(a.why) + '。</p>'
      + '<div class="sgn"><b class="h">現在先做這一件事</b><p><b>' + E(n.who) + '</b>：' + E(n.what) + '。</p><p class="sgm">' + E(n.then) + '。</p></div>'
      + '<h5>影響哪裡</h5><p><b>' + E(a.q1.elements.join('、')) + '</b>' + (a.q1.maybe.length ? '，可能也影響 ' + E(a.q1.maybe.join('、')) : '') + '</p><p>' + E(a.q1.mechanism) + '。這可能影響你們最優先的指標「' + E(a.q1.metric) + '」' + (a.q1.sca.length ? '，以及競爭優勢來源「' + E(a.q1.sca.join('、')) + '」' : '') + '。</p><p class="sgm">' + E(a.q1.research) + '。</p>'
      + '<h5>策略要不要改</h5><p><b>' + E(a.q2.strategy) + '</b></p><p>' + E(a.q2.note) + '</p>' + (a.q2.changes.length ? '<details><summary>重評前後有哪些差異</summary>' + L(a.q2.changes.map(E)) + '</details>' : '')
      + '<h5>碳資產有沒有配置價值</h5><p>' + E(c.text) + '</p>' + (c.conditions.length ? '<table><tbody>' + c.conditions.map(function (x) { return '<tr><td>' + E(x.item) + '</td><td>' + (x.known ? E(x.value) : '<b>待確認</b>') + '</td></tr>'; }).join('') + '</tbody></table>' : '') + ((c.candidates || []).length ? '<p class="sgm">引擎列出的相關類別（不是購買建議）：' + E(c.candidates.join('；')) + '</p>' : '')
      + (a.engine_gaps.length ? '<h5>引擎還缺這些資料</h5>' + L(a.engine_gaps.map(E)) : '') + src(ev) + '<h5>判斷限制</h5>' + L(a.limits.map(E))
      + '<details><summary>追溯紀錄</summary>' + L(['訊號版本 ' + E(ev.key), '答案第 ' + E(rv.baseline_ref.rev) + ' 版，基準回應雜湊 ' + E(String(rv.baseline_ref.response_sha256).slice(0, 12)), rv.engine ? '重評 ' + E(rv.engine.mock ? '模擬引擎（本機驗收）' : String(rv.engine.api).replace(/^https:\/\//, '')) + '，' + E(T(rv.engine.at)) + '，回應雜湊 ' + E(String(rv.engine.response_sha256).slice(0, 12)) : '', '判斷規則 ' + E(a.rules), '訊號內容雜湊 ' + E(String(ev.content_sha256).slice(0, 12))].filter(Boolean)) + '</details></article>';
  };
  // 沒有發警報的判斷紀錄：收合顯示
  window.EKO_SIGNAL_LOG = function (st) {
    var S = (st.signals || []).filter(function (x) { return !x.alert_id; }).slice().reverse(); if (!S.length) return ''; style();
    return '<details class="sgc" data-log="1"><summary>沒有發警報的訊號（' + S.length + ' 則）</summary>' + S.map(function (x) { return '<article data-key="' + E(x.key) + '" data-verdict="' + E(x.verdict) + '"><h5>' + E(x.event.title) + '</h5><p><b>' + E(x.verdict_label) + '</b>：' + E(x.why) + '。</p>' + (x.missing.length ? '<p>缺少的資料：' + E(x.missing.join('、')) + '</p>' : '') + '<p class="sgm">' + E(T(x.at)) + '，' + A(x.event.source || {}) + '</p><details><summary>判斷依據</summary>' + L(x.steps.map(function (s) { return E(s[0]) + '：' + E(s[1]); })) + '</details></article>'; }).join('') + '</details>';
  };
})();
