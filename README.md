# EKO AI 內部測試版（TEST-ONLY）

網址：https://gbyhoward-star.github.io/eko-ai/

| 檔案 | 用途 |
| --- | --- |
| `index.html`、`app.js` | 商模策略健檢（本 repo 自己的介面）：企業資料 → 37 題五段 → 外部要求與用電 → 報告（決策摘要、三構面、Bridge、填答紀錄）。預設為**測試替身**；`?engine=live` 呼叫 EKO 測試規則服務 |
| `alerts.html` | 市場事件與策略警報頁：兩家虛構測試企業的通知、判斷紀錄、事件與處理紀錄 |
| `data/q37.json`、`data/codes.json` | 37 題（Maggie 37｜1010 H 修改版，以接受修訂讀取）、三構面與十元素；欄位代碼表 |
| `eko-events.json` | 受控測試市場事件；**人工提交**即送入（同一 id＋version 只處理、只通知一次） |
| `scripts/eko-worker.mjs`、`scripts/eko-proc.cjs` | 背景處理：適用性三態 → M2 分級 → 證據達標才呼叫 `/v1/generate` 重評；引擎暫時錯誤保留待重評，下一輪重試 |
| `.github/workflows/eko-alerts.yml` | 每小時與每次推送：處理事件並部署 Pages（權限：contents read、pages write、id-token write） |
| `data/test-firms.json` | 兩家虛構測試企業（北辰、康和）送往 `/v1/generate` 的固定輸入；排程不下載、不執行任何外部程式碼 |
| `scripts/fetch-state.sh` | 取回上一輪已發布的狀態；只有 404（首次）才從空狀態開始，其他失敗一律停止、不部署 |
| `tests/` | 模擬引擎；`a-flow.py`（A：三次報告）；`retry-test.py`（503 → 恢復 → 成功 → 重送）、`failure-test.py`（狀態或來源讀取失敗不清空、不重發） |

- Pages 只發布 `index.html`、`eko-events.json`、`data/eko-notices.json`。
- 只支援兩家虛構測試企業；事件只能人工提交。問卷與報告前端待公開授權與引擎介面確認後再加入。
- `data/test-firms.json` 的欄位取自 Maggie 試用頁 75341fd 實際送出的請求；尚無已核准的 `/v1/generate` 規格文件，核准後依規格重建。
- 只含虛構資料；不含真實企業資料、憑證或私有引擎程式。
- 設定：Settings → Pages → Source 選 **GitHub Actions**。
