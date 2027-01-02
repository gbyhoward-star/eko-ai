// 市場訊號 → 個案評估的送交端（TEST-ONLY）。只由 signals.mjs 呼叫，呼叫前已確認管理員身分。
// 送交時做三件事：把當時的來源、摘要與審閱紀錄存成不可改寫的事件快照；在目標個案放一筆評估請求；在審閱清單記下送交紀錄。
// 判斷與重評由背景程序（scripts/case-worker.mjs）完成；這裡不判斷、不呼叫引擎、不寫個案結果。
import EP from '../../../scripts/eko-proc.cjs';
import SJ from '../../../scripts/signal-judge.cjs';
import CODES from '../../../data/codes.json' with { type: 'json' };
import FX from '../../../data/test-firms.json' with { type: 'json' };
import GUARD from '../../../data/signal-targets-guard.json' with { type: 'json' };
const CASE_RE = /^EKO-C-[0-9A-Za-z-]{6,40}$/, MAXT = 20, now = () => new Date().toISOString(), str = (v, n) => String(v == null ? '' : v).trim().slice(0, n), pairs = (L) => Object.fromEntries(L.map((x) => [x[0], x[1]]));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { http: status });
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
const IND = pairs(CODES.INDUSTRIES), REG = pairs(CODES.REGIONS), TYPES = Object.fromEntries(Object.entries(EP.TYPES).map(([k, v]) => [k, v.label])), SUB = { esg_requirement: '永續要求', subscription_pricing: '改採訂閱或服務化', price_down: '要求降價', new_spec: '新規格' };
const YNU = { yes: '是', no: '否', unknown: '公告沒有說明' };
export const OPTIONS = { types: TYPES, subtypes: SUB, industries: IND, regions: REG, evidence: Object.fromEntries(Object.entries(EP.EVID).map(([k, v]) => [k, v[0] + '：' + v[1]])), challenges: SJ.SC, reqs: SJ.REQ, offset: SJ.OFF, status: SJ.STATUS, ynu: YNU, verdicts: SJ.V };
const lastRev = (ls) => Math.max(0, ...ls.map((f) => Number((/^r(\d+)\.json$/.exec(f.name) || [])[1] || 0)));

// ---------- 目標測試個案：只有登記過的個案能收訊號 ----------
export async function addTarget(S, edit, me, b) {
  const id = str(b.case_id, 60); if (!CASE_RE.test(id)) throw bad('個案編號格式不正確'); if (GUARD.protected.includes(id)) throw bad('這個個案是既有驗收紀錄，不能送入市場訊號', 409);
  const own = (await S.read('cases/' + id + '/owner.json')).doc; if (!own) throw bad('找不到這個個案', 404); const rev = lastRev(await S.list('cases/' + id + '/answers')); if (!rev) throw bad('這個個案還沒有答案', 409);
  const pf = ((await S.read('cases/' + id + '/answers/r' + rev + '.json')).doc.intake || {}).profile || {}, name = str(pf.name || own.name, 80); if (!/虛構|測試/.test(name)) throw bad('這一輪只接受名稱標示「虛構」或「測試」的個案');
  return edit('登記目標個案 ' + id, (c) => pushTarget(c, { case_id: id, name, industry: pf.industry || '', region: pf.region || '', enabled: true, added_at: now(), by: me }));
}
function pushTarget(c, t) { c.targets = c.targets || []; if (c.targets.some((x) => x.case_id === t.case_id)) throw bad('這個個案已登記', 409); if (c.targets.length >= MAXT) throw bad('目標個案已達上限 ' + MAXT + ' 個'); c.targets.push(t); return t; }
export const toggleTarget = (edit, id, b) => edit('修改目標個案 ' + id, (c) => { const t = (c.targets || []).find((x) => x.case_id === id); if (!t) throw bad('找不到這個目標個案', 404); if (typeof b.enabled !== 'boolean') throw bad('enabled 必須是 true 或 false'); t.enabled = b.enabled; return t; });
// 一次建立兩個全新的虛構個案（北辰、康和），擁有者是管理員自己的帳號；不碰任何既有個案
export async function testCases(S, edit, me, login) {
  const c0 = (await S.read('signals/config.json')).doc; if (((c0 || {}).targets || []).length + 2 > MAXT) throw bad('目標個案已達上限 ' + MAXT + ' 個'); const d = new Date(Date.now() + 8 * 3600e3).toISOString().replace(/\D/g, ''), out = [];
  for (const [fid, short] of [['BEICHEN', '北辰電子'], ['KANGHE', '康和製藥']]) {
    const it = JSON.parse(JSON.stringify(FX.firms.find((f) => f.id === fid).engine_request.intake)), at = now(), id = 'EKO-C-' + d.slice(0, 8) + '-' + d.slice(8, 12) + '-' + crypto.randomUUID().slice(0, 4).toUpperCase(), name = short + '（虛構，訊號驗收）'; it.profile.name = name;
    if (fid === 'BEICHEN') { delete it.signals.relationship; delete it.sustain.challenges.SC2; }   // 這家企業還不知道新的永續要求，才能看出訊號帶來的差異
    if (!(await S.put('cases/' + id + '/owner.json', { case_id: id, owner: login, created_at: at, name, idem: null, fixture: 'signal-accept' }, null, id + '：建立虛構驗收個案'))) throw bad('個案編號重複，請再按一次', 409);
    await S.put('cases/' + id + '/answers/r1.json', { case_id: id, rev: 1, submitted_at: at, by: login, source: 'signal-accept', st: null, intake: it, page: null, note: '虛構測試資料（TEST-ONLY）' }, null, id + '：第 1 版答案（虛構）');
    out.push({ case_id: id, name, industry: it.profile.industry, region: it.profile.region, enabled: true, added_at: at, by: me });
  }
  return edit('建立虛構驗收個案', (c) => { out.forEach((t) => pushTarget(c, t)); return out; });
}

// ---------- 事件分類（管理員填） ----------
function pick(v, o, what) { const L = [...new Set([].concat(v || []).map((x) => str(x, 40)))]; if (L.some((x) => !o[x])) throw bad(what + '不正確'); return L; }
function classOf(b) {
  const one = (v, o, what) => { const k = str(v, 40); if (!o[k]) throw bad('請選擇' + what); return k; }, c = b.carbon || {}, type = one(b.event_type, TYPES, '事件類型'), related = one(c.related, YNU, '是否涉及碳資產');
  const eff = str(b.effective_at, 10); if (eff && (!/^\d{4}-\d{2}-\d{2}$/.test(eff) || isNaN(new Date(eff)))) throw bad('生效或期限日期格式不正確');
  const r = { event_type: type, event_subtype: type === 'customer_procurement' ? one(b.event_subtype, SUB, '客戶採購的變化') : null, scope: { industries: pick(b.industries, IND, '適用產業'), regions: pick(b.regions, REG, '適用地區') }, evidence_status: one(b.evidence_status, EP.EVID, '來源證據'), status: one(b.status, SJ.STATUS, '公告狀態'), effective_at: eff, conditions: [].concat(b.conditions || []).map((x) => str(x, 120)).filter(Boolean).slice(0, 8), note: str(b.note, 300) };
  r.carbon = related === 'yes' ? { related, challenge: one(c.challenge, SJ.SC, '永續要求的類型'), reqs: pick(c.reqs, SJ.REQ, '要求內容'), offset: one(c.offset || 'unspecified', SJ.OFF, '能否用碳權抵換'), hard: one(c.hard || 'unknown', YNU, '是否為必要條件') } : { related };
  return r;
}

// ---------- 送交 ----------
export async function submit(S, boxUpdate, me, id, b) {
  if (b.confirm !== true) throw bad('請先確認來源、摘要與目標個案'); const reason = str(b.reason, 1000); if (!reason) throw bad('請填納入理由');
  const [bx, cf, wk] = await Promise.all([S.read('signals/inbox.json'), S.read('signals/config.json'), S.read('control/worker.json')]), x = ((bx.doc || {}).items || []).find((i) => i.id === id); if (!x) throw bad('找不到這篇文章', 404);
  if (x.status !== 'included') throw bad('先把這篇標記為「納入分析」，再送交個案評估', 409); if (!wk.doc || wk.doc.signal !== 1) throw bad('背景程序還沒有更新到支援市場訊號的版本，先不送出（請更新 EKO_CODE_REF 後重試）', 409);
  const T = (cf.doc || {}).targets || [], ids = [...new Set([].concat(b.targets || []).map((v) => str(v, 60)))]; if (!ids.length) throw bad('請選擇目標個案');
  const to = ids.map((c) => { const t = T.find((y) => y.case_id === c && y.enabled); if (!t || GUARD.protected.includes(c)) throw bad('個案 ' + c + ' 不是啟用中的目標個案', 409); return t; });
  const m = x.manual, cls = classOf(b), title = m ? m.title : x.title, summary = m ? m.summary : x.summary, date = str((m && m.date) || x.date, 30); if (!summary) throw bad('這篇沒有摘要；請用「指定文章」補上摘要'); if (!date) throw bad('這篇沒有發布日期；請用「指定文章」補上日期');
  const core = Object.assign({ id, title, summary, source: { kind: 'market_signal', name: str(b.source_name, 80) || x.sources.map((s) => s.name).join('、') || new URL(x.url).hostname, url: x.url, license: str(b.license, 200) }, published_at: date, reason }, cls), csha = await sha(JSON.stringify(core));
  // 同一份內容沿用同一個版本；內容或分類有改才是新版本
  let v = (x.events || []).find((e) => e.sha === csha), ev; const at = now();
  if (v) ev = (await S.read('signals/events/' + id + '-v' + v.version + '.json')).doc;
  else {
    const n = Math.max(0, ...(x.events || []).map((e) => e.version)) + 1, f = 'signals/events/' + id + '-v' + n + '.json';
    ev = Object.assign({}, core, { version: n, content_sha256: csha, collected_at: x.created_at, origin: x.origin, hits: x.hits.map((k) => k.term), sources: x.sources, evidence_trail: x.evidence, manual: m, review: x.review, submitted_at: at, submitted_by: me });
    if (!(await S.put(f, ev, null, '市場訊號事件 ' + id + ' v' + n))) { ev = (await S.read(f)).doc; if (!ev || ev.content_sha256 !== csha) throw bad('同時有其他人送交這篇，請重新整理後再試', 409); }
    v = { version: n, sha: csha, at: ev.submitted_at, form: Object.assign({ reason, source_name: str(b.source_name, 80), license: core.source.license }, cls) };   // form：重送時帶回同一份分類

  }
  // 放進個案的那一份不帶管理員 Email；完整審閱紀錄留在 signals/events/
  const pub = Object.assign({}, core, { version: ev.version, content_sha256: csha, hits: ev.hits, review: { status: '納入分析', by: '市場訊號管理員', at: ev.review && ev.review.at, note: (ev.review && ev.review.note) || '', reason, submitted_at: ev.submitted_at } }), key = id + '_v' + ev.version, res = [];
  for (const t of to) {
    const rev = lastRev(await S.list('cases/' + t.case_id + '/answers')), f = 'cases/' + t.case_id + '/requests/' + Date.parse(ev.submitted_at) + '-' + id + '-v' + ev.version + '.json';
    const made = await S.put(f, { case_id: t.case_id, type: 'signal', event_key: key, answers_rev: rev, submitted_at: at, by: 'signal-admin', event: pub }, null, t.case_id + '：市場訊號 ' + key + ' 送交評估');   // 檔名固定，同一則重送不會多一筆
    res.push({ case_id: t.case_id, name: t.name, event_key: key, created: made });
  }
  const item = await boxUpdate('市場訊號送交 ' + key, (box) => { const y = box.items.find((i) => i.id === id); y.events = y.events || []; if (!y.events.some((e) => e.version === v.version)) y.events.push(v); y.submissions = y.submissions || []; for (const r of res) if (!y.submissions.some((s) => s.event_key === key && s.case_id === r.case_id)) y.submissions.push({ event_key: key, case_id: r.case_id, name: r.name, at, by: me }); return y; });
  return { event_key: key, version: ev.version, results: res, item };
}

// ---------- 判斷結果（給管理員）：只回狀態、判斷與理由，不回個案答案與重評內容 ----------
export async function outcomes(S) {
  const T = ((await S.read('signals/config.json')).doc || {}).targets || [], wk = (await S.read('control/worker.json')).doc;
  const cases = await Promise.all(T.map(async (t) => { const st = (await S.read('cases/' + t.case_id + '/state.json')).doc || {}, rq = {}; for (const r of Object.values(st.requests || {})) if (/^SG-/.test(r.event_key || '')) rq[r.event_key] = { status: r.status, note: r.note, at: r.at };
    const bl = Object.values(st.baselines || {}).pop(); return { case_id: t.case_id, baseline: bl ? bl.status : 'none', requests: rq, signals: (st.signals || []).map((s) => ({ key: s.key, verdict: s.verdict, label: s.verdict_label, why: s.why, missing: s.missing, at: s.at, alert_id: s.alert_id })) }; }));
  return { worker_ready: !!(wk && wk.signal === 1), cases, at: now() };
}
