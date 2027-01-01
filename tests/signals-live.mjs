// 市場訊號：真實 RSS 收集（會連到核准網域；資料區為本機模擬，不碰任何線上資料）。文章只印標題與連結。
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { setTimeout as zz } from 'node:timers/promises';
import H from '../data/signal-approved-hosts.json' with { type: 'json' }; import { collect, CATEGORIES } from '../backend/case-api/src/signals.mjs';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-live-')), gh = spawn('node', ['tests/mock-github.mjs'], { env: { ...process.env, PORT: '9945', DATA_DIR: DATA, MOCK_TOKEN: 't', MOCK_GH_LOG: DATA + '.log' } }); await zz(800);
const env = { GH_API: 'http://127.0.0.1:9945', DATA_REPO: 'gbyhoward-star/eko-ai-data', DATA_TOKEN: 't' }, kw = (t, c, i) => ({ id: 'KW-0000000' + i, term: t, category: c, enabled: true });
const cfg = { schema: 1, rev: 1, keywords: [kw('CBAM', 'regulation', 1), kw('carbon', 'carbon', 2)], sources: H.hosts.filter((h) => h.example).map((h, i) => ({ id: 'SRC-0000000' + i, name: h.name, type: 'rss', url: h.example, enabled: true })) };
const save = () => { fs.mkdirSync(DATA + '/signals', { recursive: true }); fs.writeFileSync(DATA + '/signals/config.json', JSON.stringify(cfg)); }, box = () => JSON.parse(fs.readFileSync(DATA + '/signals/inbox.json'));
const show = (t, r) => { console.log('\n== ' + t + '（' + r.started_at + '）關鍵字：' + r.keywords.map((k) => k.term).join('、')); for (const s of r.sources) console.log('  ' + (s.ok ? '成功' : '失敗') + ' ' + s.name + (s.ok ? '：抓到 ' + s.fetched + '，命中 ' + s.matched + '，新增 ' + s.added : '：' + s.error) + '（' + s.ms + ' ms）'); if (r.skipped.length) console.log('  跳過：' + r.skipped.map((s) => s.name).join('、')); console.log('  合計 ' + JSON.stringify(r.summary)); };
let bad = 0; const ck = (t, c) => { if (!c) bad++; console.log((c ? '通過 ' : '失敗 ') + t); };
try {
  save(); const a = await collect(env, { by: 'ci' }); show('第一次：CBAM、carbon', a); for (const x of a.results.filter((x) => x.hits.length).slice(0, 5)) console.log('    - ' + x.title + '｜' + x.hits.map((h) => h.term + '（' + h.in.join('+') + '）').join('、') + '｜' + x.url);
  const b = await collect(env, { by: 'ci' }); show('第二次：設定不變', b); ck('至少一個真實來源抓到文章', a.summary.fetched > 0); const ids = box().items.map((x) => x.id); ck('清單沒有重複文章', new Set(ids).size === ids.length);
  cfg.keywords.push(kw('renewable energy', 'esg', 3), kw('sustainability', 'esg', 4)); cfg.rev++; const okS = b.sources.find((s) => s.ok); const off = cfg.sources.find((s) => s.id === (okS || cfg.sources[0]).id); off.enabled = false; save();
  const c = await collect(env, { by: 'ci' }); show('第三次：加兩個關鍵字，停用 ' + off.name, c); ck('停用的來源沒有被抓', !c.sources.some((s) => s.id === off.id) && c.skipped.some((s) => s.id === off.id));
  const hitsOf = (r, id) => r.results.filter((x) => x.source !== id && x.hits.length).length; console.log('  其餘來源命中篇數：修改前 ' + hitsOf(b, off.id) + ' → 修改後 ' + hitsOf(c, off.id)); ck('命中篇數沒有因為多加關鍵字而減少', hitsOf(c, off.id) >= hitsOf(b, off.id));
} finally { gh.kill(); } process.exit(bad ? 1 : 0);
