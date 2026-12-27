---
name: ftp-deploy
description: 使用內建 Node.js 腳本把目前專案透過 FTP/FTPS 部署、上傳、發布或同步到 Plesk、httpdocs、public_html 或遠端網站目錄。當使用者說「部署網站」、「網站上線」、「發佈到正式站」、「上傳到主機」、「同步到 Plesk」、「傳到 httpdocs」、「FTP 上傳」、「更新遠端網站檔案」、「設定 .env 後部署」或需要檢查 FTP 部署設定、遠端目錄、忽略清單與部署失敗原因時使用。此 skill 依 `.env` 的 FTP 設定執行 `skills/ftp-deploy/scripts/deploy.cjs`，將專案根目錄遞迴上傳到遠端目錄；不適用於 SSH、Git、rsync、Docker 或雲端平台部署。
---

# FTP 部署到 Plesk

這個 skill 用於把目前專案透過 FTP/FTPS 安全地上傳到 Plesk 或一般遠端網站空間。

## 設定完成後的連線驗證

當使用者表示已完成 `.env` 設定，先從專案根目錄執行：

```powershell
node skills/ftp-deploy/scripts/test-connection.cjs
```

此指令只會驗證 FTP 登入；若 `.env` 設有 `FTP_REMOTE_DIR`，也會執行**唯讀**目錄檢查（不會建立或修改遠端任何檔案與目錄）。成功時會明確輸出 `FTP 連線成功`；失敗時先檢查 `.env` 路徑、欄位名稱、引號與 `#` 符號處理、連接埠與 `FTP_SECURE` 格式，再視情況協助修正非敏感設定。

## 使用時機

優先在這些情況使用：
- 使用者說要「上線」、「發布」、「發佈」、「部署」、「同步」、「上傳」目前網站到遠端主機
- 使用者明確提到 `Plesk`、`httpdocs` 或 `public_html`
- 使用者要部署到正式站、測試站或遠端網站目錄
- 專案內已有 `.env` 或需要透過 FTP/FTPS 上傳網站

不要在這些情況使用：
- 使用者要的是 SSH、Git、rsync、CI/CD、Docker 或雲端平台部署
- 使用者只是在詢問網站程式碼問題，沒有要部署

## 執行方式

1. 確認目前工作目錄是欲部署的專案根目錄，且根目錄有 `.env`。
2. 如果沒有 `.env`，先參考 [assets/.env.example](assets/.env.example) 建立。
3. 確認 `.env` 內至少包含下列欄位（若密碼含有 `#` 或空白，建議以單引號或雙引號包住，腳本也支援行首縮排與引號外 `#` 行內註解）：

```env
FTP_HOST=ftp.your-domain.com
FTP_USER=your-ftp-username
FTP_PASSWORD='your-ftp-password'
FTP_PORT=21
FTP_SECURE=true
FTP_REMOTE_DIR=/httpdocs
```

4. 上傳至測試機或正式機前，先執行 `--dry-run` 預檢模式（僅在本機掃描並列出預計上傳與略過清單與統計摘要，不連線也不上傳）：

```powershell
node skills/ftp-deploy/scripts/deploy.cjs --dry-run
```

5. 確認變更已納入 Git 版控，依[上版前判斷](../security-assistant/SKILL.md#上版前判斷)核對實際變更與預計上傳清單。範圍不明先釐清。確認無相關風險時略過審查，有風險時自動呼叫 `$security-assistant`。必要審查無法完成或發現高風險時暫停上傳。
6. 確認預檢清單無誤且符合上版條件後，在專案根目錄執行正式部署：

```powershell
node skills/ftp-deploy/scripts/deploy.cjs
```

7. 如果使用者只要你協助檢查設定或清單，請只執行 `test-connection.cjs` 或 `deploy.cjs --dry-run`，不要直接上傳。

## 保護與忽略規則

### 強制保護清單（絕對不上傳，不可透過 `FTP_IGNORE` 解除）

`skills/ftp-deploy/scripts/deploy.cjs` 會強制阻擋以下敏感或開發專用檔案與目錄上傳：
- 本機技術文件 doc/、技能目錄 skills/、Python 快取 __pycache__/。部署前先確認變更已納入 Git 版控。
- `.env` 以及所有 `.env.*`（不含 `.env.example`）
- `.git`、`.claude`、`.agents`、`.agent`、`.gemini`
- `*.skill`
- `desktop.ini`、`Thumbs.db`、`.DS_Store`

### 預設忽略清單（可透過 `.env` 的 `FTP_IGNORE` 調整）

- `node_modules`、`skills`、`ftp-deploy`、`plesk-ftp-deploy.skill`、`ftp-deploy.skill`
- `package-lock.json`、`README.md`、`migrate.php`、`tests`
- 其他以 `.` 開頭的隱藏檔案與目錄（僅保留 `.htaccess` 與未被列入忽略的 `.env.example`）

## 使用時的工作原則

- 先確認目前工作目錄是否為使用者要部署的專案根目錄。
- 先確認 `.env` 是否存在，再決定執行連線驗證、`--dry-run` 或正式部署。
- 絕不讀取、印出或假設任何真實密碼；若設定為範例佔位符，腳本會直接中止並回傳非零結束碼。
- 正式部署或連線失敗時，腳本會設定 `process.exitCode = 1`，請依錯誤訊息與 [references/deploy-checklist.md](references/deploy-checklist.md) 進行排查。

## 相關資源

- 連線測試腳本：`skills/ftp-deploy/scripts/test-connection.cjs`
- 部署腳本：`skills/ftp-deploy/scripts/deploy.cjs`
- 環境變數工具：`skills/ftp-deploy/scripts/env-utils.cjs`
- 環境變數範例：`assets/.env.example`
- 檢查與排錯清單：`references/deploy-checklist.md`
