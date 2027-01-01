# 市場訊號管理員專頁（TEST-ONLY）

頁面：`https://eko-ai-test.pages.dev/signals-admin`。後端：現有的 `eko-case-api` Worker，路徑 `/api/admin/signals`。

## 資料流

專頁 → 後端管理員檢查 → 設定存進私有 repo `eko-ai-data` 的 `signals/config.json` → 手動或定時收集都呼叫同一個 `collect()`，每次開始時重讀設定 → 結果寫進 `signals/inbox.json`（審閱清單、來源狀態、執行摘要）和 `signals/runs/<編號>.json`（逐篇結果）。

- 程式內沒有固定來源清單。停用的來源不會連線，只列在該次紀錄的「跳過」。
- 同一篇文章以正規化網址判斷（去掉追蹤參數與 `#`）。重抓只更新來源與命中依據，不動審閱狀態。
- 本輪不寫入 `cases/`，不觸發聊天室、企業警報或個案重評；`eko-case.yml` 也不會因 `signals/` 的變更啟動。

## 權限

- 沿用 r5 登入。每個 `/api/admin/` 請求都先確認工作階段，再比對 `EKO_ADMIN_EMAILS`；未登入 401，非管理員 403。
- 專頁的 HTML 外殼是靜態檔，任何人都能下載，但不含設定或文章；資料只在後端通過檢查後才回傳。
- 管理員 Email 必須同時在 `EKO_ALLOWED_EMAILS`，而且**必須是已經註冊的 EKO 會員**：現行註冊不驗證 Email，填了還沒註冊的 Email，別人可能搶先註冊。

## 來源核准

只接受 `data/signal-approved-hosts.json` 標示 `approved: true` 的 https 網域（完整比對）。轉址每一跳都重新檢查。核准新網域要改這個檔並重新部署，或在 Worker 變數 `SIGNAL_APPROVED_HOSTS` 追加。網域是否可用於收集（網站條款）由 Howard 決定。

### 使用條款查核（2027-01-02，非法律意見）

| 來源 | 條款重點 | 目前處理 |
|---|---|---|
| Carbon Brief | CC BY-NC-ND 4.0，非商業可用，商業用途要聯絡 | 候選，取得許可後才啟用 |
| Eco-Business | 可刊出開頭幾行並連回原文；不可系統性全面轉載；條款要求事先書面同意 | 候選，取得書面同意後才啟用 |
| ESG Today | 只限個人、非商業的暫時瀏覽 | 取得同意前不啟用 |
| ESG News | 不可封存 RSS 內容，不可爬取或資料探勘 | 取得授權前不啟用 |

系統層級擋下：候選網域不能新增，也不會被抓取。取得許可後，把 `approved` 改為 true 並重新部署，或在 `SIGNAL_APPROVED_HOSTS` 加入主機名稱。線上驗收只用自有的固定來源 `https://eko-ai-test.pages.dev/signal-test/feed-a.xml`（自編的虛構文章）。

## 上線順序

1. 手動驗收通過前不設 Cron Trigger。
2. 企業試用前補上可驗證的管理員身分。現況只比對會員 Email，而會員註冊不驗證 Email，所以測試期只使用已註冊、由我們控制的帳號。

## 部署

1. Worker：以新的 `worker.js` 取代 `eko-case-api` 的程式；現有密鑰、變數和 `EKO_ACCOUNT` 綁定都保留。
2. Worker secret：新增 `EKO_ADMIN_EMAILS`。
3. Pages：上傳發布包到 `eko-ai-test`（r5 問卷頁與檢查頁內容不變，只多專頁與 `signal-test/`）。
4. 定時收集：確認頻率後在 Worker 加 Cron Trigger。

部署後核對：`GET https://eko-case-api.maggie-28f.workers.dev/version` 的 `commit`，以及 `https://eko-ai-test.pages.dev/version.json` 的 `signals_commit` 與 `signals_page_sha256`。打包：`scripts/build-case-worker.sh <commit> <輸出資料夾>`、`scripts/build-green-pages.py --signals --signals-ref <commit>`。

退回：Worker 與 Pages 都在 Cloudflare 的 Deployments 選前一版 Rollback；`signals/` 資料不影響舊版。

## CPU 對照

每次收集會在 Worker 日誌寫一行 `signals_collect`，含執行編號 `RUN-…`。在 Cloudflare Workers Logs 搜尋執行編號，同一次請求的 invocation 記錄就有 CPU time。

## 已知限制

- 每個來源每次最多 50 筆、2 MB、15 秒；同時啟用最多 15 個來源；審閱清單最多 3,000 筆，滿了會明示，不會刪舊資料。
- 只比對標題與摘要，不抓全文。
- 單一 444 KB 的 RSS 解析約需 15 ms CPU（本機 Node 量測）；Workers 免費方案每次 10 ms，多個大型來源可能超時，要看帳號方案。

## 測試

`node tests/signals-unit.mjs`、`python3 tests/signals-accept.py`（發布包＋workerd＋瀏覽器，參數見檔頭）。
