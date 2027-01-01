// 市場訊號：抓取與解析 RSS／Atom／JSON，關鍵字比對，網址正規化。不碰儲存，方便單獨測試。
const td = (ct) => { const m = /charset=["']?([\w-]+)/i.exec(ct || ''); try { return new TextDecoder(m ? m[1] : 'utf-8'); } catch (_) { return new TextDecoder(); } };
export const LIMIT = { bytes: 2 * 1024 * 1024, ms: 15000, hops: 3, perSource: 50 };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const decode = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => { if (e[0] !== '#') return NAMED[e.toLowerCase()] || m; const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''; });
const stripTags = (s) => s.replace(/<(script|style)\b[^<]*(?:<(?!\/\1)[^<]*)*<\/\1\s*>/gi, ' ').replace(/<[^<>]*>/g, ' ');
// RSS 的 description 常是「跳脫過的 HTML」：先解一次得到 HTML，去標籤，再解一次得到純文字
export const plain = (s, n) => { const t = decode(stripTags(decode(String(s == null ? '' : s)))).replace(/\s+/g, ' ').trim(); return n && t.length > n ? t.slice(0, n - 1) + '…' : t; };

// WordPress 類 RSS 會在每篇摘要附「The post <標題> appeared first on <網站名>.」：站名不是文章內容，留著會讓整個來源都命中（例如 Carbon Brief 每篇都命中 carbon）
const TAIL = / ?The post (?:(?!The post ).){1,400}? (?:appeared first on|first appeared on) [^.]{1,80}\.?$/;
const sumText = (s) => plain(plain(s).replace(TAIL, ''), 600);

// 在 xml 的 from 之後找 <name ...>…</name>；用 indexOf 掃描，不用會回溯的正規式
function tag(xml, names, from = 0) {
  for (const name of names) {
    let i = from;
    while ((i = xml.indexOf('<' + name, i)) >= 0) {
      const c = xml[i + 1 + name.length]; if (c !== '>' && c !== '/' && !/\s/.test(c || '')) { i++; continue; }
      const gt = xml.indexOf('>', i); if (gt < 0) break;
      const attrs = xml.slice(i + 1 + name.length, gt); if (attrs.endsWith('/')) return { attrs, body: '', end: gt + 1 };
      const close = xml.indexOf('</' + name + '>', gt); if (close < 0) break;
      return { attrs, body: xml.slice(gt + 1, close), end: close + name.length + 3 };
    }
  }
  return null;
}
const text = (b) => { const t = String(b || '').trim(); return t.startsWith('<![CDATA[') ? t.replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '') : t; };
const attr = (a, k) => { const m = new RegExp('(?:^|\\s)' + k + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')').exec(a || ''); return m ? decode(m[2] != null ? m[2] : m[3]) : ''; };
const isoDate = (s) => { const t = String(s || '').trim(); if (!t) return ''; const d = new Date(t); return isNaN(d) ? '' : d.toISOString(); };
function atomLink(x) { let i = 0, first = '', t; while ((t = tag(x, ['link'], i))) { const h = attr(t.attrs, 'href'), r = attr(t.attrs, 'rel'); if (h && (!r || r === 'alternate')) return h; if (h && !first) first = h; i = t.end; } return first; }
export function parseFeed(xml) {
  const s = String(xml || '').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '');
  const atom = /<feed[\s>]/.test(s.slice(0, 4000)); if (!atom && !/<(rss|rdf:RDF|channel)[\s>]/i.test(s.slice(0, 4000))) throw new Error('內容不是 RSS 或 Atom');
  const out = []; let i = 0, t;
  while ((t = tag(s, [atom ? 'entry' : 'item'], i))) {
    i = t.end; const b = t.body, g = (...n) => { const x = tag(b, n); return x ? text(x.body) : ''; };
    const guid = tag(b, ['guid']); let link = atom ? atomLink(b) : decode(g('link')); if (!link && guid && attr(guid.attrs, 'isPermaLink') !== 'false') link = decode(text(guid.body));
    out.push({ title: plain(g('title'), 300), url: link.trim(), date: isoDate(atom ? g('published') || g('updated') : g('pubDate', 'dc:date')), summary: sumText(atom ? g('summary') || g('content') : g('description') || g('content:encoded')) });
  }
  return out;
}
const dig = (o, p) => String(p || '').split('.').filter(Boolean).reduce((x, k) => (x && typeof x === 'object' && Object.prototype.hasOwnProperty.call(x, k) ? x[k] : undefined), o);
// API 來源：預設讀 JSON Feed（items[].title／url／date_published／summary）；其他格式由管理員填欄位路徑
export const JSON_FEED = { items: 'items', title: 'title', url: 'url', date: 'date_published', summary: 'summary' };
export function parseJson(txt, map) {
  let j; try { j = JSON.parse(txt); } catch (_) { throw new Error('內容不是 JSON'); }
  const m = Object.assign({}, JSON_FEED, map || {}), L = m.items === '.' ? j : dig(j, m.items); if (!Array.isArray(L)) throw new Error('找不到文章清單欄位「' + m.items + '」');
  return L.map((x) => ({ title: plain(dig(x, m.title), 300), url: String(dig(x, m.url) || '').trim(), date: isoDate(dig(x, m.date)), summary: sumText(dig(x, m.summary)) }));
}

// ---------- 網址 ----------
const DROP = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid)$/i;
export function canonUrl(s, base) {   // 同一篇文章的不同寫法（追蹤參數、#、結尾斜線）視為同一篇
  let u; try { u = new URL(String(s || '').trim(), base); } catch (_) { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  u.hash = ''; for (const k of [...u.searchParams.keys()]) if (DROP.test(k)) u.searchParams.delete(k); u.searchParams.sort();
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '') || '/'; return u.toString();
}
export function checkSourceUrl(s, hosts) {
  let u; try { u = new URL(String(s || '').trim()); } catch (_) { return { error: '網址格式不正確' }; }
  if (u.protocol !== 'https:') return { error: '來源只接受 https 網址' }; if (u.username || u.password) return { error: '網址不可包含帳號密碼' }; if (u.port) return { error: '網址不可指定連接埠' };
  if (!hosts.includes(u.hostname)) return { error: '「' + u.hostname + '」不在核准網域清單，請先完成核准' }; u.hash = ''; return { url: u.toString() };
}

// ---------- 抓取：只連核准網域，轉址每一跳都重新檢查；限制大小與時間 ----------
export async function fetchSource(src, hosts, f = fetch) {
  let url = src.url; const ac = new AbortController(), timer = setTimeout(() => ac.abort(), LIMIT.ms);
  try {
    for (let hop = 0; ; hop++) {
      const c = checkSourceUrl(url, hosts); if (c.error) throw new Error((hop ? '轉址後：' : '') + c.error);
      const r = await f(c.url, { redirect: 'manual', signal: ac.signal, headers: { 'User-Agent': 'EKO-Signal-Collector/1.0 (TEST-ONLY)', Accept: src.type === 'api' ? 'application/feed+json, application/json' : 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { if (r.body) await r.body.cancel().catch(() => {}); if (hop >= LIMIT.hops) throw new Error('轉址超過 ' + LIMIT.hops + ' 次'); url = new URL(r.headers.get('location'), c.url).toString(); continue; }
      if (!r.ok) { if (r.body) await r.body.cancel().catch(() => {}); throw new Error('來源回應 HTTP ' + r.status); }
      const chunks = []; let n = 0; if (r.body) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > LIMIT.bytes) { await rd.cancel(); throw new Error('來源內容超過 2 MB'); } chunks.push(value); } }
      const buf = new Uint8Array(n); let o = 0; for (const x of chunks) { buf.set(x, o); o += x.length; }
      const txt = td(r.headers.get('content-type')).decode(buf), all = src.type === 'api' ? parseJson(txt, src.map) : parseFeed(txt), seen = new Set(), items = []; let bad = 0;
      for (const a of all) { const cu = canonUrl(a.url, c.url); if (!cu || !a.title) { bad++; continue; } if (seen.has(cu)) continue; seen.add(cu); items.push(Object.assign(a, { url: new URL(a.url, c.url).toString(), canon: cu })); }
      return { items: items.slice(0, LIMIT.perSource), total: all.length, bad, truncated: items.length > LIMIT.perSource };
    }
  } catch (e) { throw ac.signal.aborted ? new Error('來源逾時（' + LIMIT.ms / 1000 + ' 秒）') : e; } finally { clearTimeout(timer); }
}

// ---------- 關鍵字 ----------
export const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const W = /[a-z0-9]/;
function has(hay, term) {   // 英數開頭或結尾時要求整字（可帶複數 s／es），避免 GRI 命中 agriculture；中文用包含比對
  const L = W.test(term[0]), R = W.test(term[term.length - 1]); let i = -1;
  while ((i = hay.indexOf(term, i + 1)) >= 0) { if (L && i > 0 && W.test(hay[i - 1])) continue; if (!R) return true; const t = hay.slice(i + term.length); if (/^(es|s)?(?![a-z0-9])/.test(t)) return true; }
  return false;
}
export function matchKeywords(a, kws) { const T = norm(a.title), S = norm(a.summary), out = []; for (const k of kws) { const t = norm(k.term); if (!t) continue; const where = []; if (has(T, t)) where.push('title'); if (has(S, t)) where.push('summary'); if (where.length) out.push({ id: k.id, term: k.term, category: k.category, in: where }); } return out; }
