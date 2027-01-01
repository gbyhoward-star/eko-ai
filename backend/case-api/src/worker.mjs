// Cloudflare Workers 進入點
import { handle } from './handler.mjs';
import { collect } from './signals.mjs';
export default {
  fetch: (req, env) => handle(req, env),
  // 定時收集：只有在 Worker 設定 Cron Trigger 後才會執行；和手動抓取共用 collect()，每次都讀當時啟用的來源與關鍵字
  scheduled: (ev, env, ctx) => ctx.waitUntil(collect(env, { by: 'schedule', trigger: 'schedule' }).then((r) => console.log(JSON.stringify({ event: 'signals_collect', run: r.id, summary: r.summary }))))
};
