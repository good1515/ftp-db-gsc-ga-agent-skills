---
name: project-skill-installer
description: 將 GitHub Repository 內的 Agent Skills 安裝到目前專案，支援 Codex（skills/）、Claude Code（.claude/skills/）與 Antigravity（.agents/skills/），並處理專案根目錄的 .env、.env.example、.gitignore、Node 依賴檢查與 FTP/DB/Git 設定驗證。當使用者要求把 GitHub skills 安裝到目前專案、指定 Codex/Claude Code/Antigravity 平台，或需要安裝後檢查與 FTP/DB/Git 設定驗證時使用。
---

# 專案 Skill 安裝器

## 適用指令

處理例如：

```text
請安裝 https://github.com/good1515/ftp-db-gsc-ga-agent-skills 到目前專案
```

將目前工作目錄視為專案根目錄。預設（`--platform both`）安裝到：

- Codex：`<專案根目錄>/skills/<skill-name>`
- Claude Code：`<專案根目錄>/.claude/skills/<skill-name>`

若指定 Antigravity 或全平台（`--platform antigravity` 或 `--platform all`），亦支援：

- Antigravity：`<專案根目錄>/.agents/skills/<skill-name>`

支援的 `--platform` 參數值包含：`codex`、`claude`、`antigravity`、`both`（預設）、`all`（同時安裝到 Codex、Claude Code 與 Antigravity）。使用者明確指定平台時，只安裝到指定平台。不要安裝到全域 `~/.codex/skills`、`~/.claude/skills` 或 `~/.gemini/antigravity/skills`，除非使用者明確要求。

## 安裝前環境檢查

1. 先閱讀來源 Repository 的 `README`、相關 `SKILL.md` 與安裝腳本。若沒有 Git，透過 GitHub 網頁或 HTTPS 取得文件與腳本，不要讓 `git clone` 擋住環境檢查。
2. 使用來源安裝器的 `--check-env` 檢查 Node.js 18 以上和 Git。正式安裝也會自動檢查。若缺少工具、Node.js 低於 18 或指令無法執行，先確認 PATH 和既有版本管理器能否切換至合適版本。
3. 仍需安裝時，向使用者說明缺少的項目及安裝方式。取得同意後，替使用者在原安裝指令加上 `--install-tools`，由腳本使用 WinGet、Homebrew、apt-get 或 dnf 安裝或升級。已有明確授權時直接執行。此參數與安裝專案依賴的 `--install-deps` 分開。
4. 無可用套件管理器或安裝失敗時，依作業系統協助使用 [Node.js 官方安裝程式](https://nodejs.org/en/download)（建議 LTS）或 [Git 官方安裝程式](https://git-scm.com/downloads)。若需要系統授權，讓使用者在本機完成，不索取密碼。安裝後重新驗證兩項工具，必要時重開終端機或 AI 工具。未通過前不要繼續寫入專案。

## 安裝流程

1. 優先使用來源 Repository 提供的安裝流程，不要使用 Codex 內建的 `.system/skill-installer`。
2. 使用來源 Repository 的安裝腳本下載指定的 GitHub Repository。未指定版本時使用 `main`；接受 `https://github.com/<owner>/<repo>` 格式網址（結尾允許帶有 `.git` 或 `/`）。
3. 讓腳本在暫存目錄中處理下載內容，完成或失敗後清理暫存檔，不把暫存內容留在目前專案內。
4. 自動尋找包含 `SKILL.md` 的 skill：Repository 根目錄有 `SKILL.md` 時視為單一 skill，否則搜尋子目錄；排除 `.git`、`node_modules`、`__pycache__`、`.venv`、`dist` 與 `build`。
5. 只複製 skill 目錄，不把整個 Repository 當成 skill。依 `SKILL.md` frontmatter 的 `name` 決定目標目錄；拒絕不符合小寫英數字與連字號規則的名稱。
6. 目標已有同名 skill 時跳過該平台的該項目，不覆蓋、刪除或合併既有內容。
7. 若專案根目錄沒有 `.env.example`，且來源 Repository 根目錄有 `.env.example`，複製一份補上；若已有則保留，不覆蓋。
8. 若專案根目錄沒有 `.env`，以專案根目錄的 `.env.example` 建立待填寫檔案；若已有則保留，不覆蓋。含 git-manager 時，兩份設定檔只補缺少的 Git 欄位，保留既有值。不要複製來源 Repository 的真實 `.env`。
9. 安裝完成後自動檢查專案根目錄 `.gitignore`，若尚未排除 `.env`，在不影響既有規則的前提下於尾端安全補上 `/.env`。
10. 檢查已安裝 skill 是否包含 `scripts/package.json` 且缺少 `scripts/node_modules`：若執行安裝腳本時帶有 `--install-deps`，自動在該目錄執行 `npm install --no-audit --no-fund --omit=dev`；未帶 `--install-deps` 時清楚提示該 skill 需安裝 Node 依賴。
11. 安裝失敗、找不到 `SKILL.md` 或驗證失敗時停止，使用繁體中文說明原因，不要假裝安裝成功。

如果來源 Repository 沒有根目錄 `.env.example`，且目前專案也沒有 `.env.example`，不要自行產生含真實設定的檔案；說明未建立 `.env` 的原因。

## 安裝後檢查與回報

完成安裝後，先用繁體中文列出：

- 目前專案根目錄的完整絕對路徑
- `.env` 的完整絕對路徑
- 每個已安裝 skill 的實際絕對路徑
- 已跳過的同名 skill 與原因
- Node.js、Git 的實測版本及本次安裝或升級的項目
- Node 依賴檢查結果（已安裝依賴或缺少依賴的提示）
- `.env`、`.env.example` 是否存在
- `.gitignore` 是否已排除 `.env`

安裝後可使用環境提供的 `quick_validate.py` 檢查各 skill 的 frontmatter 與名稱；沒有該工具時，至少人工確認 `SKILL.md` 與 Codex 專用的 `agents/openai.yaml`（若存在）。不要將 `.env` 加入 Git、提交或推送。

立即提醒使用者編輯專案根目錄的 `.env`，只列出欄位名稱，不顯示或要求貼出設定值：

- FTP：`FTP_HOST`、`FTP_USER`、`FTP_PASSWORD`、`FTP_PORT`、`FTP_SECURE`、`FTP_REMOTE_DIR`、`FTP_IGNORE`
- Git：`GIT_REMOTE_URL`、`GIT_REMOTE_NAME`、`GIT_BRANCH`、`GIT_USERNAME`、`GIT_PASSWORD`、`GIT_AUTHOR_NAME`、`GIT_AUTHOR_EMAIL`
- MySQL/MariaDB（多環境）：`DB_MAIN_HOST`、`DB_MAIN_PORT`、`DB_MAIN_USER`、`DB_MAIN_PASS`、`DB_MAIN_NAME`、`DB_TEST_*`、`DB_DEV_*`、`DB_ACTIVE_ENV`
- MySQL/MariaDB（單環境）：`DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASS`、`DB_NAME`

不要求使用者執行 Python 安裝指令；安裝器內部可使用 Python 腳本，但對使用者只提供自然語言操作方式。

## 設定完成後的連線驗證

使用者回覆「已設定好」或相近意思後，依專案實際設定的項目執行唯讀驗證：

- FTP：只驗證登入與目標目錄狀態，不上傳或修改遠端檔案；成功時回報 `FTP 連線成功`。
- DB：只執行 `SELECT 1`，不修改資料；成功時回報 `DB 連線成功`。
- Git：透過 `node skills/git-manager/scripts/test-connection.cjs` 執行唯讀遠端檢查（`git ls-remote --heads`），不修改任何遠端或本地檔案；成功時回報 `Git 連線成功`。

失敗時先自行檢查並修正安全且非敏感的問題，例如 `.env` 完整路徑、欄位名稱、前後空白、引號、連接埠、數字格式、布林值、HTTPS 遠端格式與非敏感預設值。帳號密碼／PAT 錯誤、主機拒絕連線或需要外部權限時，再請使用者確認。回報只顯示成功／失敗與脫敏錯誤，不顯示密碼、Token、完整連線字串或其他機密環境變數。

如果使用者直接提供 FTP、DB 或 Git 設定值：

1. 寫入前後先確認專案根目錄 `.gitignore` 已排除 `.env`。
2. 若 `.env` 不存在，依 `.env.example` 建立（保留 `.env.example`）；若 `.env` 已存在，只新增或更新使用者明確提供的欄位，不得覆蓋或刪除既有其他設定。
3. 密碼或 Personal Access Token（PAT）含 `#`、`$`、`!` 或空白等特殊字元時，使用單引號包覆（例如 `GIT_PASSWORD='...'`）。
4. 寫入後立即執行對應的唯讀連線驗證（`FTP 連線成功`、`DB 連線成功`、`Git 連線成功`）；全程與回覆中絕不回顯密碼或 Token。

## 安全規則

- 只處理使用者指定的 GitHub Repository 與目前專案。安裝或升級系統工具時，僅處理已獲授權且環境檢查未通過的項目。
- 防止壓縮檔路徑穿越；只使用 Repository 內的相對路徑。
- 不讀取、不提交、不顯示 `.env`、金鑰、權杖或其他機密檔案內容。
- 不覆蓋、刪除或清空既有 skill、`.env` 或 `.env.example`。
- 所有回覆、錯誤說明與版本資訊一律使用繁體中文台灣用語。
