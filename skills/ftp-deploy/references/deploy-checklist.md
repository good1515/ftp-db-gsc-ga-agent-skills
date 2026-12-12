# FTP 部署檢查與排錯清單

只有在需要部署前檢查、排錯或說明腳本行為時，再查閱這份文件。

## 部署前檢查

- 目前工作目錄是否就是要上傳的專案根目錄
- `.env` 是否存在，且不是範例佔位符
- `FTP_HOST`、`FTP_USER`、`FTP_PASSWORD` 是否都有填寫正確
- 若密碼含有 `#` 或空白，建議使用單引號或雙引號包裹（例如 `FTP_PASSWORD='pass#123'`）
- `FTP_REMOTE_DIR` 是否為目標空間目錄（Plesk 常見為 `/httpdocs`）
- 是否已先執行連線測試與模擬預檢：
  - `node skills/ftp-deploy/scripts/test-connection.cjs`
  - `node skills/ftp-deploy/scripts/deploy.cjs --dry-run`

## 常見失敗原因

- `.env` 不存在、欄位缺漏或仍留有範例佔位符
- 帳號密碼錯誤，或密碼中含 `#` 與空白卻未妥善加引號導致被當成註解（本工具已支援引號內 `#` 與行外 `#` 行內註解，但仍建議密碼加引號）
- `FTP_REMOTE_DIR` 路徑不存在或該帳號無權限讀取
- FTPS 需使用可信任且符合主機名稱的憑證。確認主機要求 FTPS（`FTP_SECURE=true`）或標準 FTP（`FTP_SECURE=false`），設定與實際主機不一致
- 在錯誤資料夾執行指令，導致掃描或上傳非預期內容

## 腳本行為摘要

- 只讀取目前工作目錄（`process.cwd()`）底下的 `.env`
- `test-connection.cjs`：驗證登入，若設有 `FTP_REMOTE_DIR` 則進行唯讀列表檢查，不會建立或異動遠端目錄
- `deploy.cjs --dry-run`：僅於本機列出預計上傳、強制保護略過、一般忽略略過清單與統計摘要
- `deploy.cjs`：遞迴上傳並於結尾輸出統計摘要；任何連線或上傳失敗都會設定 `process.exitCode = 1` 且不印出密碼
- 強制保護項目（doc、skills、__pycache__、`.env`、`.env.*` [不含 `.env.example`]、`.git`、`.claude`、`.agents`、`.agent`、`.gemini`、`*.skill`、`desktop.ini`、`Thumbs.db`、`.DS_Store`）永遠不會上傳

## 建議互動方式

如果使用者尚未提供完整資訊或需要協助設定 `.env`，請向使用者確認以下欄位：
- FTP 主機（`FTP_HOST`）
- FTP 帳號（`FTP_USER`）
- FTP 密碼（`FTP_PASSWORD`）
- 連接埠（`FTP_PORT`，預設 21）
- 是否啟用 FTPS 安全連線（`FTP_SECURE`）
- 遠端目標目錄（`FTP_REMOTE_DIR`，例如 `/httpdocs`）
