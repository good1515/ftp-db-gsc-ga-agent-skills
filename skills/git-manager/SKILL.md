---
name: git-manager
description: 使用專案根目錄 `.env` 內的 Git 帳號、密碼或 Personal Access Token（PAT）與作者設定，透過安全憑證腳本執行 Git 連線測試、初始化遠端、提交、拉取、推送與分支狀態檢查。當使用者說「設定 Git 帳密」、「測試 Git 連線」、「幫我 commit」、「推送到 GitHub／GitLab」、「拉取最新程式碼」、「設定 Git 遠端」，或需要在使用 `.env` 憑證且不將密碼寫入 `.git/config` 的情況下操作 Git 時使用。
---

# Git 版本控制與認證管理

使用專案根目錄 `.env` 內的 Git 設定進行版本控制與遠端驗證。所有認證皆透過暫時性 Git Credential Helper 在執行期間注入，**絕不將帳號密碼寫入 `.git/config`、遠端 URL 或提交訊息**。

## 設定完成後的連線驗證

當使用者表示已完成 `.env` 的 Git 設定（或由 AI 協助寫入使用者提供的 Git 帳密後），先從專案根目錄執行唯讀連線驗證：

```powershell
node skills/git-manager/scripts/test-connection.cjs
```

此指令只會執行 `git ls-remote --heads` 檢查遠端存取權限，不會修改任何遠端或本地檔案。

- 成功時回報：`Git 連線成功`（可附帶遠端 URL 與分支數量，絕不顯示帳號密碼或 Token）。
- 失敗時先檢查：`.env` 路徑與縮排、引號格式、`GIT_REMOTE_URL` 是否為正確的 HTTPS 網址、是否誤用登入密碼而非平台規定的 Personal Access Token（PAT）。

## 寫入使用者提供的 Git 帳密

當使用者提供 Git 帳號、密碼／PAT、遠端網址或作者資訊時：

1. 先確認專案根目錄的 `.gitignore` 已排除 `.env`（若尚未排除，先補上 `/.env`）。
2. 若 `.env` 不存在，先以 `.env.example` 建立；若 `.env` 已存在，**只新增或更新指定的 `GIT_*` 欄位**，不得覆蓋或刪除既有 FTP、DB 等設定。
3. 若密碼／Token 含有 `#`、`$`、`!` 或空白等特殊字元，使用單引號包覆（例如 `GIT_PASSWORD='...'`）。
4. 寫入後立即執行 `node skills/git-manager/scripts/test-connection.cjs` 驗證，過程中與回覆中**絕對不要回顯密碼或 Token**。

## `.env` 相關欄位

```env
GIT_REMOTE_URL=https://github.com/your-org/your-repo.git
GIT_REMOTE_NAME=origin
GIT_BRANCH=main
GIT_USERNAME=your-git-username
GIT_PASSWORD='your-git-password-or-pat'
GIT_AUTHOR_NAME=Your Name
GIT_AUTHOR_EMAIL=you@example.com
```

完整範例請見 [assets/.env.example](assets/.env.example)。

## 常用操作指令

一律從專案根目錄執行 `skills/git-manager/scripts/git-run.cjs`：

```powershell
# 查看狀態、遠端設定與 .env 安全檢查
node skills/git-manager/scripts/git-run.cjs status

# 依 .env 的 GIT_REMOTE_URL 設定或更新遠端（不含帳密）
node skills/git-manager/scripts/git-run.cjs setup-remote

# 建立繁體中文 Git 提交（自動帶入 GIT_AUTHOR_NAME / GIT_AUTHOR_EMAIL）
node skills/git-manager/scripts/git-run.cjs commit -m "新增：加入聯絡表單驗證" --all

# 安全拉取與推送（自動注入 .env 帳密，且強制檢查 .env 未被追蹤）
node skills/git-manager/scripts/git-run.cjs fetch
node skills/git-manager/scripts/git-run.cjs pull
node skills/git-manager/scripts/git-run.cjs push
```

exec 僅支援 log、status、show、diff、rev-parse，不注入帳密：

```powershell
node skills/git-manager/scripts/git-run.cjs exec -- log -n 10 --oneline
```

## 推送前資安檢查

每次推送前，依[上版前判斷](../security-assistant/SKILL.md#上版前判斷)核對待推送的所有提交及檔案清單，包含已提交但尚未推送的變更。範圍不明先釐清。確認無相關風險時略過，有風險時自動呼叫 `$security-assistant`。必要審查無法完成或發現高風險時，保留本地提交並暫停推送。

## 安全與規範

- **禁止將 `.env` 加入 Git**：腳本會在 `commit` 與 `push` 前自動阻擋；若 `.env` 已被追蹤，需先解除追蹤後再操作。
- **禁止明文帳密寫入遠端 URL**：`GIT_REMOTE_URL` 與 `.git/config` 均不可使用 `https://user:pass@...` 格式。
- **提交訊息使用繁體中文台灣用語**：清楚標示類型與內容（如 `新增：`、`修正：`、`優化：`、`文件：`），且不可包含密碼或 Token。
- **禁止擅自強制推送**：`push` 預設阻擋 `--force` 與 `-f`，失敗時應保留本地提交並回報原因。
- **不擅自修改全域設定**：`GIT_AUTHOR_NAME` 與 `GIT_AUTHOR_EMAIL` 僅在執行期間透過環境變數套用，不修改使用者的 `~/.gitconfig`。

## 相關資源

- 連線測試：`scripts/test-connection.cjs`
- 操作包裝腳本：`scripts/git-run.cjs`
- 憑證輔助器：`scripts/credential-helper.cjs`
- 設定範例：`assets/.env.example`
- 工作流程與疑難排解：`references/git-workflow.md`

部署前先完成版控。上版時確認工作區及分支，先合併開發分支到主線，再將主線合回開發分支。發生衝突先停止部署。依授權推送並確認兩端狀態。

### 安全更新 Git 設定

從專案根目錄執行 `node skills/git-manager/scripts/save-config.cjs`，以標準輸入提供 JSON 物件，鍵名使用上方的 `GIT_*` 欄位。首次設定一起提供 `GIT_REMOTE_URL`、`GIT_USERNAME`、`GIT_PASSWORD`。可直接編輯本機 `.env`，不要把密碼放入命令列或範例檔。變更已綁定的網址時需一併提供該儲存庫的帳密。

`test-connection.cjs` 成功只表示遠端可讀，公開庫可能允許匿名讀取。使用帳密時，HTTPS 網址需與遠端一致，含連接埠和儲存庫路徑。若不同，確認目標後再執行 `setup-remote`。
