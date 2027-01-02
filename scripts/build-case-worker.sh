#!/usr/bin/env bash
# 打包 eko-case-api（只打包，不部署）。程式一律取自指定 commit，不含工作目錄的修改；另外只包一層 GET /version，供部署後從外部核對。
# 用法：scripts/build-case-worker.sh <commit> <輸出資料夾>；WRANGLER 可指定 wrangler 路徑
set -euo pipefail
SHA=$(git rev-parse "$1^{commit}"); OUT=$(realpath -m "$2"); T=$(mktemp -d); mkdir -p "$OUT"
git archive "$SHA" backend/case-api data case-core.js feedback-core.js scripts/eko-proc.cjs scripts/signal-judge.cjs | tar -x -C "$T"
cat > "$T/backend/case-api/src/release.mjs" <<JS
import app from './worker.mjs';
const V = JSON.stringify({ service: 'eko-case-api', commit: '$SHA', status: 'TEST-ONLY' });
export default { ...app, fetch: (q, env, ctx) => (q.method === 'GET' && new URL(q.url).pathname === '/version' ? new Response(V, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } }) : app.fetch(q, env, ctx)) };
JS
sed -i 's#^main = .*#main = "src/release.mjs"#' "$T/backend/case-api/wrangler.toml"
(cd "$T/backend/case-api" && WRANGLER_SEND_METRICS=false ${WRANGLER:-npx -y wrangler@4} deploy --dry-run --outdir "$T/out" > "$T/log" 2>&1) || { cat "$T/log"; exit 1; }
{ echo "// eko-case-api｜commit $SHA｜TEST-ONLY｜部署後核對：GET /version"; grep -v '^//# sourceMappingURL' "$T/out/release.js"; } > "$OUT/worker.js"
sha256sum "$OUT/worker.js"; rm -rf "$T"
