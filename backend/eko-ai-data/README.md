# eko-ai-data（私有，TEST-ONLY）

EKO 個案流程的資料 repo：網頁（https://gbyhoward-star.github.io/eko-ai/）送出的答案與受控事件寫到這裡，`.github/workflows/eko-case.yml` 在背景產生基準、判斷事件、重評並寫回警報。

- `cases/<個案>/answers/r<版>.json`：網頁送出的答案與引擎輸入（每次送出一版，不覆寫）
- `cases/<個案>/requests/*.json`：網頁送入的受控事件（只接受公開 repo `data/event-templates.json` 的範本）
- `cases/<個案>/baseline-r<版>.json`：EKO 測試引擎的完整基準回應（重評時當作上一版報告 prev）
- `cases/<個案>/state.json`：基準摘要、事件處理狀態、重評前後對照、通知、對照個案（康和）判斷、處理紀錄
- `control/KANGHE-baseline.json`：對照企業康和（虛構）的基準

網頁不直接存取這個 repo：由個案後端（`backend/case-api`，Cloudflare Workers）驗證登入與個案擁有者後代為讀寫。背景程序的程式固定在 repo 變數 `EKO_CODE_REF`（已審查 commit 的 40 碼 SHA）。

只放虛構測試資料。repo 必須保持私有；網頁偵測到 repo 是公開的會拒絕寫入。
