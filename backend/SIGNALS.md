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

只接受 `data/signal-approved-hosts.json` 列出的 https 網域（完整比對）。轉址每一跳都重新檢查。核准新網域要改這個檔並重新部署，或在 Worker 變數 `SIGNAL_APPROVED_HOSTS` 追加。網域是否可用於收集（網站條款）由 Howard 決定。

## 部署

1. Worker：以新的 `worker.js` 取代 `eko-case-api` 的程式；現有密鑰、變數和 `EKO_ACCOUNT` 綁定都保留。
2. Worker secret：新增 `EKO_ADMIN_EMAILS`。
3. Pages：上傳發布包到 `eko-ai-test`（r5 問卷頁與檢查頁內容不變，只多專頁與 `signal-test/`）。
4. 定時收集：確認頻率後在 Worker 加 Cron Trigger。

退回：Worker 與 Pages 都在 Cloudflare 的 Deployments 選前一版 Rollback；`signals/` 資料不影響舊版。

## 已知限制

- 每個來源每次最多 50 筆、2 MB、15 秒；同時啟用最多 15 個來源；審閱清單最多 3,000 筆，滿了會明示，不會刪舊資料。
- 只比對標題與摘要，不抓全文。
- 單一 444 KB 的 RSS 解析約需 15 ms CPU（本機 Node 量測）；Workers 免費方案每次 10 ms，多個大型來源可能超時，要看帳號方案。

## 測試

`node tests/signals-unit.mjs`、`node tests/signals-live.mjs`（連真實 RSS）、`python3 tests/signals-accept.py`（發布包＋workerd＋瀏覽器，參數見檔頭）。
