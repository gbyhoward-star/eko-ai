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
| `tests/` | 模擬引擎；`a-flow.py`（A：三次報告）；以下三支要先啟動 `PORT=9933 node tests/mock-engine.mjs` 再執行，否則會失敗：`retry-test.py`（503 → 恢復 → 成功 → 重送）、`failure-test.py`（狀態或來源讀取失敗不清空、不重發）、`criteria-test.py`（判準代碼錯誤停止重試） |

- Pages 只發布 `index.html`、`eko-events.json`、`data/eko-notices.json`。
- 只支援兩家虛構測試企業；事件只能人工提交。問卷與報告前端待公開授權與引擎介面確認後再加入。
- `data/test-firms.json` 的欄位取自 Maggie 試用頁 75341fd 實際送出的請求；尚無已核准的 `/v1/generate` 規格文件，核准後依規格重建。
- 只含虛構資料；不含真實企業資料、憑證或私有引擎程式。
- 設定：Settings → Pages → Source 選 **GitHub Actions**。

## 個案流程（從答案到警報，TEST-ONLY）

首頁「完整測試流程」：填答 → 背景程序以 EKO 測試引擎產生基準 → 送入受控事件（可關頁）→ 背景程序用該版答案與基準判斷適用性、必要時帶上一版報告重評 → 回到同一個案看警報、重評前後對照與證據來源；康和為對照個案。

| 檔案 | 用途 |
|---|---|
| `case-core.js` | 網頁與背景程序共用：引擎輸入組成（intakeOf）、Bridge、引擎回應 → 報告欄位（adapt，每項標示來源路徑）、重評前後比較（diffOf） |
| `scripts/case-worker.mjs` | 個案背景程序（在私有資料 repo 的 Actions 執行） |
| `data/event-templates.json` | 受控測試事件範本（虛構）；網頁與背景程序只接受這些範本 |
| `backend/eko-ai-data/` | 私有資料 repo 要放的 workflow 與說明（複製過去用） |
| `tests/case-flow.py` | 本機完整流程驗收（模擬 GitHub＋模擬引擎） |
| `tests/case-engine-diag.result.txt` | 背景程序以真實引擎試跑的結果 |

個案資料（答案、基準報告、警報）只存放在私有 repo `gbyhoward-star/eko-ai-data`。網頁不持有任何憑證：使用者以 GitHub 帳號登入個案後端（`backend/case-api`，Cloudflare Workers），後端簽發約 2 小時的工作階段（只放在頁面記憶體、不寫入瀏覽器儲存），並在每次讀寫前確認個案擁有者；私有資料的憑證只在後端。後端網址設定在 `data/backend.json`。

| 檔案 | 用途 |
|---|---|
| `backend/case-api/` | 個案後端：登入（GitHub OAuth，只允許名單內帳號）、個案權限、讀寫私有資料、只接受受控事件範本；引擎輸入由後端以 case-core.js 重組 |
| `.github/workflows/eko-case-api-deploy.yml` | 手動部署個案後端（Cloudflare Workers） |
| `tests/q26-q37-diag.result.txt` | Q26–Q37 是否被引擎採用的實測 |

## 個案回饋（Draft PR #5 擴充，TEST-ONLY）

- `POST /api/cases/:id/feedback`：回饋追加到同一個案（`cases/<id>/feedback/<回饋編號>.json`）。種類：`target`（事先設定的目標）、`action`（實際行動）、`constraint`（資金缺口、碳費等限制，另外記錄）、`evidence`（結構性判準證據）、`outcome`（創新成果）。
  - 每筆都綁定事件版本與當時的建議版本：事件重評，或上一次回饋重評。事件還沒重評前送回饋，回 409。
  - 同一編號重送不重複入帳；若上次已入帳但排入重評失敗（回 502、`stored: true`），重送會補排一次，之後再重送不再排；同一編號但內容不同，回 409，更正要用新編號。成果找不到事先設定的目標，也回 409。
- 同一企業有多則事件時，每則事件的重評只採用綁定該事件的證據、成果與限制。目標以 `scope` 區分：`event`（預設，只用於該事件）或 `enterprise`（企業共用目標，可跨事件對照）；共用目標在送入欄位、回訪報告都標示「企業共用目標」。事件自己有目標時，`goals.target` 送自己的目標。
- 規則層用到的「達目標 50%」是**試辦假設**（`feedback-core.js` 的 `PILOT`，`status: pilot_assumption`），尚未驗證，驗證後才定為通用門檻。
- `goals.lastRound` 只在以下條件全部成立時判定 `met`／`not_met`，否則保留待確認：
  - 觀察已完成、資料完整；
  - 和事先設定的目標是同一指標、同一口徑；
  - 目標在觀察期結束前設定。
- 判準證據要先通過核對才會送引擎：`multi` 要不同客戶、同類變化、書面 A 級、都適用；`persist` 要連續兩期以上。
- 只有「可判定 lastRound 的成果」或「核對通過的判準證據」會排入回饋重評。背景程序用同一份答案和事件訊號重評，prev 是上一版建議；只送 `goals.lastRound`、`goals.target`（企業設定的目標文字）和核對通過的判準。完整結果只留在個案紀錄。
- `GET /api/cases/:id/feedback`：回傳回饋紀錄、依事件分開的送入欄位（`engine_fields_by_event`）、每次回饋重評。每次重評附回訪報告，分開寫引擎結論和規則層的行動調整（繼續／改試辦條件／擴大投入／換方案），並列出由引擎採用、只由規則層引用的項目。
- 原報告都能回看：`/baseline/1`、`/reeval/<事件>`、`/reeval/<事件>--fb-<回饋編號>`。
- 完整驗收：`tests/accept-full.py`（以 Pages 發布包與 Worker 部署包，在 wrangler 本機執行環境跑「登入 → 五段 → 報告 → 事件 → 回填 → 關頁 → 重新登入」，以及 401／403 與重送；會員、引擎、資料區為模擬）。綠色入口打包：`scripts/build-green-pages.py`。
- 後端允許來源：`backend/case-api/wrangler.toml` 的 `ALLOWED_ORIGINS`，含綠色測試入口 `https://eko-ai-test.pages.dev`；測試 `tests/origin-test.mjs`（12 項）。
- 第二次回訪畫面在 Maggie repo 的 `howard` 分支；端到端測試 `tests/revisit-flow.py`（19 項，`EKO_PAGE` 指定頁面，模擬服務；`EKO_AS_PAGES=1` 以綠色入口網域開頁，20 項）。
- 共用規則在 `feedback-core.js`。測試：`tests/feedback-core-test.cjs`（28 項）、`tests/feedback-flow.py`（`ENGINE=real` 時改用 EKO 測試引擎）、`tests/feedback-accept.py`（25 項：兩則事件分開採用、排程失敗後補排一次）。
