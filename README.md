# FTP DB GSC GA Git Agent Skills

提供小毛網站開發、FTP/FTPS 部署、MySQL/MariaDB 資料庫管理（支援單環境與多環境）、Git 安全版本控制與認證、Google Search Console（GSC）與 Google Analytics 4（GA4）管理，以及支援 **Codex**、**Claude Code** 與 **Antigravity** 等多平台 AI 工具的 Agent Skills 套件。

## 內含 Skills 一覽

| Skill 名稱 | 目錄 | 主要用途 |
| --- | --- | --- |
| `xiaomao-website` | `skills/xiaomao-website` | 小毛網站 PHP/HTML/JS/CSS 開發規範、CI3 架構與主機建議，並整合 `git-manager` 建立繁體中文提交 |
| `ftp-deploy` | `skills/ftp-deploy` | 透過 FTP/FTPS 將專案安全部署到 Plesk 或遠端主機，內建 `--dry-run` 預檢與敏感檔案強制保護 |
| `mysql-db-manager` | `skills/mysql-db-manager` | 連線 MySQL/MariaDB 執行查詢與受控寫入，支援單環境與 `dev`／`test`／`main` 多環境安全防護 |
| `git-manager` | `skills/git-manager` | 使用 `.env` 內的 Git 帳密／PAT 透過暫時性憑證執行連線驗證、提交、拉取與推送，不污染 `.git/config` |
| `security-assistant` | `skills/security-assistant` | 由獨立子助手唯讀檢查後台與 API 權限、機密外洩及上版清單 |
| `gsc-ga-manager` | `skills/gsc-ga-manager` | 透過瀏覽器工具管理 GSC 與 GA4 資源、站台驗證、客戶查看權限與分析資料查詢 |
| `project-skill-installer` | `skills/skill-installer` | 將 GitHub Repository 內的 skills 安裝到目前專案的多平台目錄，並自動處理 `.env`、`.gitignore` 與 Node 依賴 |

## 使用需求

- **Node.js 18 以上**（用於執行 `ftp-deploy`、`mysql-db-manager`、`git-manager` 內建腳本）
- **Git**
- **Python 3**（供專案安裝器與資安助手使用，資安助手的暫存腳本需 Python 3.8 以上）
- **可啟動不繼承原對話的獨立子助手**（執行 `security-assistant` 時需要）
- **PHP 網站主機、FTP/FTPS 與 MySQL/MariaDB**（依實際使用的 skill 決定）
- **瀏覽器工具與 Google 帳號**（使用 `gsc-ga-manager` 時需要，支援 Codex 的 ChatGPT Chrome 外掛、Antigravity 內建瀏覽器或已連線的 Chrome 自動化工具）
- **支援的 AI 開發工具**：Codex、Claude Code、Antigravity、Gemini CLI 等

## 安裝到目前專案

請對 AI 說：

```text
請安裝 https://github.com/good1515/ftp-db-gsc-ga-agent-skills 到目前專案。請先閱讀該 Repository 的 README、SKILL.md 與安裝腳本，優先使用 Repository 自己提供的安裝流程，不要使用 Codex 內建的 .system/skill-installer。請先檢查 Node.js 18 以上及 Git，若缺少或版本過舊，請協助我安裝或升級並重新驗證。安裝後確認技能路徑、.env、.env.example 與 .gitignore，不要顯示任何密碼。
```

安裝器會在下載 skills、寫入專案前檢查 Node.js 與 Git 的實際版本。若缺少工具或 Node.js 低於 18，會列出要執行的指令，經你同意後使用 Windows 的 WinGet、macOS 的 Homebrew 或 Linux 的 apt-get／dnf 協助安裝。已符合需求的工具會保留。安裝後會重新檢查，兩項都通過才繼續。

若無可用的套件管理器或安裝失敗，可使用 [Node.js 官方下載頁](https://nodejs.org/en/download)（建議 LTS）或 [Git 官方下載頁](https://git-scm.com/downloads)。若已安裝仍找不到指令，請重新開啟終端機或 AI 工具，確認 PATH 後再試。

安裝器腳本（`skills/skill-installer/scripts/install-project-skills.py`）支援：

- `--check-env`：單獨檢查環境，不必提供 `--url`，不會安裝或下載。
- `--install-tools`：同意安裝缺少的工具或升級過舊的 Node.js。Linux 安裝 Node.js 時會一併安裝 npm。非互動環境未帶此參數時，若檢查失敗會提供安裝方式並停止。
- `--platform`：`codex`（`skills/`）、`claude`（`.claude/skills/`）、`antigravity`（`.agents/skills/`）、`both`（預設，同時安裝 Codex 與 Claude Code）、`all`（同時安裝 Codex、Claude Code 與 Antigravity）。
- `--install-deps`：檢查 `scripts/package.json` 的 `dependencies`。缺少套件時執行 `npm install --no-audit --no-fund --omit=dev`，未帶此參數時只提示。零依賴的技能如 `git-manager` 會直接略過。
- `--url`：支援標準 `https://github.com/<owner>/<repo>` 以及結尾帶有 `.git` 或 `/` 的網址。
- 自動安全檢查專案根目錄 `.gitignore`，若尚未排除 `.env` 則自動在尾端補上 `/.env`。

## `.env` 設定（可直接複製修改後貼至專案根目錄 `.env`）

所有執行腳本皆支援行首空白縮排、單引號／雙引號內含 `#`，以及引號外 `#` 行內註解。**若密碼或 Token 含有 `#`、`$`、`!` 或空白等特殊字元，請務必使用單引號包覆**。

```env
# ==========================================
# Plesk FTP 部署設定
# ==========================================
FTP_HOST=ftp.your-domain.com
FTP_USER=your-ftp-username
FTP_PASSWORD='your-ftp-password' # 避免特殊符號錯誤，請保留單引號
FTP_PORT=21
FTP_SECURE=false
FTP_REMOTE_DIR=/httpdocs
FTP_IGNORE=.env,.git,node_modules,skills,ftp-deploy,ftp-deploy.skill,plesk-ftp-deploy.skill,package-lock.json,README.md,migrate.php,tests

# ==========================================
# Git 版本控制與遠端認證設定（不寫入 .git/config）
# ==========================================
GIT_REMOTE_URL=https://github.com/your-org/your-repo.git
GIT_REMOTE_NAME=origin
GIT_BRANCH=main
GIT_USERNAME=your-git-username
GIT_PASSWORD='your-git-password-or-pat' # GitHub/GitLab 請填入 Personal Access Token；保留單引號
GIT_AUTHOR_NAME=Your Name
GIT_AUTHOR_EMAIL=you@example.com

# ==========================================
# MySQL/MariaDB 連線設定（支援多環境與標準單環境）
# ==========================================
# 方式一：多環境設定（未帶 --env 且未設 DB_HOST 時，依 dev -> test -> main 自動挑選）
# DB_ACTIVE_ENV=dev

# 正式環境 (main)
DB_MAIN_HOST=localhost
DB_MAIN_PORT=3306
DB_MAIN_USER=您的帳號
DB_MAIN_PASS='您的密碼'
DB_MAIN_NAME=您的資料庫名稱

# 測試環境 (test)
DB_TEST_HOST=localhost
DB_TEST_PORT=3306
DB_TEST_USER=您的帳號
DB_TEST_PASS='您的密碼'
DB_TEST_NAME=您的資料庫名稱

# 單機開發環境 (dev)
DB_DEV_HOST=localhost
DB_DEV_PORT=3306
DB_DEV_USER=您的帳號
DB_DEV_PASS='您的密碼'
DB_DEV_NAME=您的資料庫名稱

# 方式二：標準單環境設定（若只使用單一資料庫，可改用以下欄位）
# DB_HOST=localhost
# DB_PORT=3306
# DB_USER=your_username
# DB_PASS='your_password'
# DB_NAME=your_database_name
```

如果使用者直接提供 FTP、Git 或 DB 帳號密碼／PAT，AI 可以協助寫入目前專案根目錄的 `.env`，只新增或更新指定欄位，絕不覆蓋其他既有設定、不回顯密碼，也不會刪除或覆蓋 `.env.example`。

## 安裝檢查與多平台路徑

AI 會在內部先閱讀 Repository 文件，再使用 Repository 自己提供的安裝流程，不得只安裝到全域目錄。安裝完成後對應的專案目錄結構如下：

```text
Codex：       <專案根目錄>\skills\<skill-name>
Claude Code： <專案根目錄>\.claude\skills\<skill-name>
Antigravity： <專案根目錄>\.agents\skills\<skill-name>
```

各平台共用同一份 `SKILL.md`；Codex 專用的 `agents/openai.yaml` 可安心保留。已存在的同名 skill 會跳過，不會覆蓋或刪除既有內容。

安裝後請確認：

- 技能實際安裝路徑（依選擇的平台檢查）
- 專案根目錄的 `.env` 完整絕對路徑（例如 `D:\your-project\.env`）
- 專案根目錄的 `.env.example`（僅作設定範例，必須保留）
- `.gitignore` 已排除 `.env`（包含 `/.env`）
- 各技能的 `dependencies` 所列套件是否已安裝

## 設定完成後的連線驗證

使用者回覆「已設定好」後，AI 會優先執行唯讀驗證（絕不修改遠端檔案、資料庫資料或遠端 Git 分支）：

- **FTP**：驗證登入與 `FTP_REMOTE_DIR` 目錄狀態（不上傳任何檔案）
  - 指令：`node skills/ftp-deploy/scripts/test-connection.cjs`
- **DB**：執行唯讀 `SELECT 1`（多環境未指定 `--env` 時會逐一測試所有已完整設定的環境）
  - 指令：`node skills/mysql-db-manager/scripts/test-connection.cjs`（或加上 `--env dev|test|main`）
- **Git**：透過暫時性憑證執行唯讀 `git ls-remote --heads` 檢查遠端存取權限
  - 指令：`node skills/git-manager/scripts/test-connection.cjs`

驗證成功時會明確回報：

```text
FTP 連線成功
DB 連線成功
Git 連線成功
```

失敗時 AI 會先自行檢查並修正安全且非敏感的問題（例如 `.env` 路徑、欄位名稱、前後空白、引號包裹、`#` 特殊符號、連接埠、布林值或 HTTPS 遠端 URL 格式）。若涉及帳號密碼／PAT 錯誤、主機拒絕連線或外部權限不足，才會請使用者確認。

## 常用功能與操作指南

### 上版前資安檢查（`security-assistant`）

**通常不用自己呼叫資安助手。** 請 AI 幫忙上版時，它會先看這次改了什麼，需要檢查時就會自動啟動資安助手。

想提前檢查或指定檢查範圍時，才需要手動呼叫。把下面這句話貼給 AI 就可以了。

```text
請幫我做上版前的資安檢查，先不要上版。
```

資安助手會檢查這次修改和準備上傳的檔案，確認哪些人能看到哪些資料、密碼或金鑰是否可能外洩。它會用繁體中文說明風險和修正建議，**不會修改檔案或上版**。

只想檢查某個功能，也可以說「請資安助手幫我檢查訂單頁，看看會員能不能看到別人的訂單。」

**什麼時候會自動檢查？**

`git-manager`、`ftp-deploy` 和 `xiaomao-website` 會在推送、上傳或部署前，依[實際變更與上版清單](skills/security-assistant/SKILL.md#上版前判斷)判斷是否需要審查。涉及登入、權限、API、憑證、環境設定或敏感資料公開風險時自動啟動。確認只有文案、樣式或一般圖片變更且無相關風險時略過。

每次審查只把技能執行檔與指引複製到獨立 TEMP 目錄。子助手唯讀檢查指定範圍，只回傳繁體中文摘要，結束後清理副本。必要審查無法完成或發現高風險時暫停上版。

這項判斷由 AI 依技能指引執行。直接在終端機執行 Git 或 FTP 腳本不會啟動子助手。既有專案重新安裝時會跳過同名技能，請將上述三個技能的新版指引合併到現有版本，才能使用自動審查流程。

### FTP 部署（`ftp-deploy`）

準備上線時，對 AI 說「幫我部署到 Plesk」或「將網站上傳到 FTP」。

- 上傳前先預檢上傳與略過清單（不連線、不上傳）：
  ```powershell
  node skills/ftp-deploy/scripts/deploy.cjs --dry-run
  ```
- 確認清單無誤並完成必要的資安審查後執行正式部署：
  ```powershell
  node skills/ftp-deploy/scripts/deploy.cjs
  ```
- **強制保護機制**：`.env`、`.env.*`（不含 `.env.example`）、`.git`、`.claude`、`.agents`、`.agent`、`.gemini`、`*.skill`、`desktop.ini`、`Thumbs.db`、`.DS_Store` 絕不會被上傳（即使 `FTP_IGNORE` 未列出亦受強制保護）。

### 資料庫操作（`mysql-db-manager`）

需要查詢或修改資料庫時，對 AI 說明需求（例如「查詢資料庫的 users 資料表」）。

- 預設先進行 `SHOW`、`DESCRIBE`、`SELECT` 或 `EXPLAIN` 等唯讀檢查；只有使用者明確要求才執行資料寫入。
- 查詢指令支援 `--env <dev|test|main>` 與 `--limit <n>`（預設 50）：
  ```powershell
  node skills/mysql-db-manager/scripts/execute-query.cjs "SHOW TABLES" --env dev
  ```
- **多環境寫入安全防護**：偵測到多環境設定且準備執行寫入／異動 SQL 時，若未在命令列明確帶 `--env` 且目標可能打向 `main` 正式環境，腳本會自動安全阻擋，避免誤改正式機資料。

### Git 版本控制與安全提交（`git-manager` & `xiaomao-website`）

需要透過 `.env` 帳密／PAT 進行版本控制時，對 AI 說「測試 Git 連線」、「幫我 commit」或「推送到 GitHub」。所有操作均透過 `skills/git-manager/scripts/git-run.cjs` 注入暫時性認證，**絕不將帳密寫入 `.git/config` 或遠端 URL**：

```powershell
node skills/git-manager/scripts/git-run.cjs status
node skills/git-manager/scripts/git-run.cjs setup-remote
node skills/git-manager/scripts/git-run.cjs commit -m "新增：加入聯絡表單驗證" --all
node skills/git-manager/scripts/git-run.cjs pull
node skills/git-manager/scripts/git-run.cjs push
```

- `xiaomao-website` 在「Git 提交與推送」階段亦已整合 `git-manager`：只要專案 `.env` 設有 Git 帳密，即優先使用 `git-run.cjs` 執行繁體中文提交與遠端推送。
- 腳本在 `commit` 與 `push` 前會自動阻擋追蹤 `.env`，並預設禁止 `--force`／`-f` 強制推送。

### GSC／GA4 管理（`gsc-ga-manager`）

需要新增或管理 Google Search Console 與 Google Analytics 4 時，對 AI 說明網域、中文名稱與客戶 Google 帳號 Email，例如：

```text
幫 example.com 新增 GSC 和 GA4，中文名稱是台北美食網站，並加入 client@example.com 查看權限
```

這個 skill 不使用 `.env` 儲存 Google 帳密，而是透過目前環境可用的瀏覽器工具操作 Google 後台（相容 Codex 的 ChatGPT Chrome 外掛、Antigravity 內建瀏覽器或支援的 Chrome 工具）。使用前請先自行在瀏覽器登入 Google 帳號並完成密碼、二次驗證（2FA）與安全確認。

- 新增資源固定使用 `網域｜中文名稱` 命名（例如 `example.com｜台北美食網站`）。
- 客戶權限預設只加入僅查看權限（GSC：`Restricted`；GA4：`Viewer`），除非使用者明確要求更高權限。
- 需要 DNS 驗證時，AI 只會提供 TXT 記錄內容與主機欄位，不會擅自修改 DNS。

## 安全注意事項

- `.env` 只放在目前專案根目錄，不使用 skill 目錄內的 `.env`。
- `.env.example` 只放欄位範例，不放真實密碼或 Token。
- 絕不將 `.env` 加入 Git、提交或推送，也不透過 FTP 上傳 `.env`。
- 絕不將 Git 密碼或 Personal Access Token 寫入 `.git/config` 或遠端 URL。
- 絕不在對話或提交訊息中貼出帳號密碼、Token、Cookie 或其他機密資訊。
- GSC／GA4 操作必須以 Google 後台實際畫面或可核對資料為準，未驗證成功前絕不宣稱完成。
- 所有回覆、程式碼註解、Git 提交訊息與版本說明一律使用繁體中文台灣用語。

### 安全更新 Git 設定

從專案根目錄執行 `node skills/git-manager/scripts/save-config.cjs`，以標準輸入提供 JSON 物件，鍵名使用上方的 `GIT_*` 欄位。首次設定一起提供 `GIT_REMOTE_URL`、`GIT_USERNAME`、`GIT_PASSWORD`。可直接編輯本機 `.env`，不要把密碼放入命令列或範例檔。變更已綁定的網址時需一併提供該儲存庫的帳密。

`test-connection.cjs` 成功只表示遠端可讀，公開庫可能允許匿名讀取。使用帳密時，HTTPS 網址需與遠端一致，含連接埠和儲存庫路徑。若不同，確認目標後再執行 `setup-remote`。
