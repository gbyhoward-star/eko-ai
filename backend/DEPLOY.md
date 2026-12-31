# EKO 個案流程：部署交接（給帳號管理者，TEST-ONLY）

目標：在同一個首頁 https://gbyhoward-star.github.io/eko-ai/ 完成「登入 → 問卷 → 真實引擎基準 → 送事件 → 關頁 → 重新登入看同一個案的重評與警報」。
全部只用虛構測試資料。以下依順序做；每一步做完即可交下一步，不需要把任何密鑰貼在對話或 repo 裡。

## 架構

| 元件 | 位置 | 誰部署 |
|---|---|---|
| 首頁（公開，靜態） | GitHub Pages：`gbyhoward-star/eko-ai` | 已部署；PR #4 合併後自動更新 |
| 個案後端 `eko-case-api` | 公司核准的 Cloudflare 帳號（Workers） | **帳號管理者** |
| 私有資料與背景處理 | 私有 repo `gbyhoward-star/eko-ai-data`（GitHub Actions） | **帳號管理者** |
| EKO 測試引擎 | `eko-rules-test.maggie-28f.workers.dev`（Maggie） | 已存在，背景處理由後端呼叫 |

頁面不持有任何憑證。登入用 GitHub OAuth（state 綁定發起登入的瀏覽器、回呼後失效、PKCE S256）；後端簽發約 2 小時的工作階段，只放在頁面記憶體；每次讀寫前核對個案擁有者。

## 本輪（EKO 會員登入、綠色入口）只需要這些設定

| 放哪裡 | 名稱 | 內容 |
|---|---|---|
| `eko-ai-data` → Variables | `EKO_CODE_REF` | 與 Worker 部署包同一個 commit 的完整 40 碼（見部署包 `VERSION.json`）。PR #4 的 `2dccf11…` 不認得回饋重評，會把請求永久標為 rejected，所以要在第一次回填**之前**換好 |
| `eko-ai-data` → Actions 權限 | Workflow permissions | 不必改：workflow 已自行宣告 `contents: write`，維持預設唯讀即可 |
| Worker secret | `DATA_TOKEN` | fine-grained token，只限 `eko-ai-data`，Contents 讀寫 |
| Worker secret | `SESSION_SECRET` | 隨機 32 字元以上 |
| Worker secret | `EKO_ALLOWED_EMAILS` | 兩個 EKO 測試會員 Email，逗號分隔 |

GitHub OAuth（第 2 步）本輪可省略：`/auth/login` 會回 501，EKO 會員登入 `/auth/eko` 不受影響。`eko-case.yml` 已支援回饋重評，PR #4 到 PR #5 沒有改過，不必重放。

## 1. 私有資料 repo

1. 建立 **私有** repo `gbyhoward-star/eko-ai-data`（含 README 初始化）。
2. 放入 `backend/eko-ai-data/.github/workflows/eko-case.yml`（路徑相同：`.github/workflows/eko-case.yml`）。
3. Settings → Secrets and variables → Actions → **Variables**：`EKO_CODE_REF` = 已審查程式的完整 40 碼 commit SHA。
   - 用 PR #4 合併到 `main` 後的 merge commit（GitHub PR 頁面「merged commit」）。workflow 只接受 40 碼 SHA，填分支名會停止。
4. Settings → Actions → General → Workflow permissions：Read and write（背景處理要寫回結果）。

## 2. GitHub OAuth App（選填；只有 GitHub 登入才需要）

GitHub → Settings → Developer settings → OAuth Apps → New：

- Homepage URL：`https://gbyhoward-star.github.io/eko-ai/`
- Authorization callback URL：`https://eko-case-api.<Cloudflare 帳號子網域>.workers.dev/auth/callback`
  （子網域在 Cloudflare → Workers & Pages → 右側「Subdomain」；若改用自訂網域，callback 跟著改）
- 不需要任何 scope；記下 Client ID，產生 Client secret。

## 3. 私有資料的後端憑證

GitHub → Settings → Developer settings → Fine-grained tokens → Generate：

- Repository access：**Only select repositories** → `gbyhoward-star/eko-ai-data`
- Permissions：Contents **Read and write**（Metadata read 自動附帶），其他一律不給
- 期限：測試期間（例如 30 天）

## 4. 部署 `eko-case-api`（Cloudflare Workers）

在 `gbyhoward-star/eko-ai` → Settings → Environments → 新增 `eko-case-api`（建議加 Required reviewers），放入 secrets：

| Secret | 內容 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token，權限 Account → Workers Scripts: Edit，只限該帳號 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| `EKO_DATA_TOKEN` | 第 3 步的 fine-grained token |
| `EKO_ALLOWED_EMAILS` | EKO 測試會員 Email，逗號分隔 |
| `EKO_GH_OAUTH_ID`／`EKO_GH_OAUTH_SECRET` | 選填：第 2 步的 Client ID／secret |
| `EKO_SESSION_SECRET` | 隨機 32 字元以上（例如 `openssl rand -base64 48`） |

然後 Actions →「部署 EKO 個案後端（TEST-ONLY）」→ Run workflow（從 PR #4 合併後的 `main`）。
密鑰只經環境變數傳給 wrangler，不出現在指令或紀錄；缺任何一項會在部署前停止。

> 若公司 Cloudflare 帳號不開 API token 給 GitHub，也可由管理者在本機 `backend/case-api` 執行 `npx wrangler deploy`，再用 `npx wrangler secret put DATA_TOKEN`（以及 `SESSION_SECRET`、`EKO_ALLOWED_EMAILS`）。

`wrangler.toml` 已設定：`ALLOWED_ORIGINS = https://gbyhoward-star.github.io, https://huhu911-hub.github.io, https://eko-ai-test.pages.dev`（完整比對，不接受預覽子網域）、`ALLOWED_LOGINS = gbyhoward-star`、`DATA_REPO = gbyhoward-star/eko-ai-data`。EKO 測試會員用 secret `EKO_ALLOWED_EMAILS` 設定；`ALLOWED_LOGINS` 只管 GitHub 登入。

## 5. 接上首頁（Worker 部署完成後才做）

1. 確認 `https://eko-case-api.<子網域>.workers.dev/api/me` 回 `401 尚未登入`（代表 Worker 已上線）。
2. 開一個小 PR，把網址填入 `data/backend.json` 的 `case_api`，合併後 Pages 自動更新。
3. 通知 Claude 做線上驗收：虛構個案改答 → 基準 → 送事件 → 關頁 → 重新登入 → 核對答案版本與基準、康和不適用理由、重送不增加通知、未登入與非擁有者讀不到個案。

## 回收

測試結束：刪除 Worker、撤銷 fine-grained token 與 OAuth App、封存 `eko-ai-data`。
