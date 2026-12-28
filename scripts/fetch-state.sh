#!/bin/bash
# 取回上一輪已發布的狀態。只有明確執行首次初始化（EKO_INIT=1）時才接受 404 並從空狀態開始；其他任何失敗都停止，不覆蓋、不重發。
# 用法：STATE_URL=... scripts/fetch-state.sh <輸出檔>   ；成功時在 $GITHUB_ENV（若有）寫入 EKO_REQUIRE_STATE
set -u; out="$1"; tmp="$(mktemp)"
code=$(curl -s --max-time 30 -o "$tmp" -w '%{http_code}' "${STATE_URL}?t=$(date +%s)") || code="000"
if [ "$code" = "200" ]; then
  node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(!d||!d.updated_at) process.exit(3)' "$tmp" || { echo "已發布的狀態內容不完整，停止"; rm -f "$tmp"; exit 1; }
  mv "$tmp" "$out"; echo "EKO_REQUIRE_STATE=1" >> "${GITHUB_ENV:-/dev/null}"; echo "取回上一輪狀態"
elif [ "$code" = "404" ] && [ "${EKO_INIT:-0}" = "1" ]; then
  echo '{}' > "$out"; rm -f "$tmp"; echo "EKO_REQUIRE_STATE=0" >> "${GITHUB_ENV:-/dev/null}"; echo "首次初始化：從空狀態開始"
else
  rm -f "$tmp"; if [ "$code" = "404" ]; then echo "找不到已發布的狀態（404），但沒有明確要求首次初始化，停止"; else echo "狀態讀取失敗（HTTP $code），停止，本輪不處理也不部署"; fi; exit 1
fi
