# EKO AI 內部測試版（TEST-ONLY）

網址：https://gbyhoward-star.github.io/eko-ai/

| 檔案 | 用途 |
| --- | --- |
| `index.html` | 市場事件與策略警報頁（本 repo 自己的程式）：顯示虛構測試企業（北辰、康和）的通知、判斷紀錄、事件與處理紀錄 |
| `eko-events.json` | 受控測試市場事件；**人工提交**即送入（同一 id＋version 只處理、只通知一次） |
| `scripts/eko-worker.mjs`、`scripts/eko-proc.cjs` | 背景處理：適用性三態 → M2 分級 → 證據達標才呼叫 `/v1/generate` 重評；引擎暫時錯誤保留待重評，下一輪重試 |
| `.github/workflows/eko-alerts.yml` | 每小時與每次推送：處理事件並部署 Pages（權限：contents read、pages write、id-token write） |
| `tests/` | 模擬引擎與重試驗收（`503 → 恢復 → 重評成功 → 重送同版本`） |

- 問卷模組（題目、範例企業、用電換算）於執行時從 Maggie 公開的試用頁讀取，本 repo 不重新發布她的頁面。問卷與報告前端待公開授權確認後再加入。
- 只含虛構資料；不含真實企業資料、憑證或私有引擎程式。
- 設定：Settings → Pages → Source 選 **GitHub Actions**。
