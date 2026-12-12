---
name: mysql-db-manager
description: 使用內建 Node.js 腳本連線到 MySQL 或 MariaDB，執行資料庫查詢、資料表檢查、Schema/欄位檢視、資料讀取、資料驗證、SQL 撰寫與受控寫入。當使用者說「查資料庫」、「看資料表」、「確認欄位」、「查後台資料」、「幫我跑 SQL」、「確認這筆資料」、「檢查會員/訂單/文章/分類資料」、「比對資料」、「修正資料庫資料」或需要依 `.env` 的單環境（DB_HOST 等）或多環境（DB_MAIN_*、DB_TEST_*、DB_DEV_*）設定讀取/修改 MySQL 資料時使用。優先用 `skills/mysql-db-manager/scripts/execute-query.cjs`，先做 SHOW/DESCRIBE/SELECT/EXPLAIN 等唯讀檢查，只有使用者明確要求才執行 UPDATE/DELETE/INSERT。
---

# MySQL 資料庫管理

優先使用內建腳本，不要重寫資料庫連線程式。所有指令請在**目標專案根目錄**執行，腳本只會讀取專案根目錄下的 `.env`，不可使用 skill 目錄內的範例檔作為正式設定來源。

## 設定完成後的連線驗證

當使用者表示已完成 `.env` 設定，先從專案根目錄執行：

```powershell
node skills/mysql-db-manager/scripts/test-connection.cjs
```

或指定特定環境驗證：

```powershell
node skills/mysql-db-manager/scripts/test-connection.cjs --env dev
```

此指令只執行唯讀 `SELECT 1`，不修改資料：
- 若未指定 `--env` 且 `.env` 存在多環境設定（`DB_DEV_*`、`DB_TEST_*`、`DB_MAIN_*`），會逐一驗證所有已完整設定且非佔位符的環境，輸出各環境狀態與 `DB 連線成功`。
- 若為單環境或指定 `--env`，成功時輸出 `DB 連線成功`。
- 失敗時先檢查 `.env` 路徑、欄位名稱、引號與 `#` 符號處理、連接埠與資料庫名稱，再視情況協助修正非敏感設定（絕不印出密碼）。

## 環境選擇與多環境安全機制

腳本同時支援**標準單環境**（`DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASS`、`DB_NAME`）與**多環境**（`DB_MAIN_*`、`DB_TEST_*`、`DB_DEV_*`）設定，解析順序如下：

1. 命令列明確指定 `--env main|test|dev`。
2. `.env` 中設定 `DB_ACTIVE_ENV`（可設 `main`、`test` 或 `dev`）。
3. 標準單環境 `DB_HOST`（已填寫且非範例佔位符）。
4. 當未帶 `--env`、未設 `DB_ACTIVE_ENV` 且未設有效 `DB_HOST` 時，自動依 `dev -> test -> main` 順序挑選第一個已完整設定且非佔位符的環境。

### 寫入安全阻擋機制

可執行註解與 EXPLAIN ANALYZE 也會進入寫入檢查。SQL 類型判斷僅供環境防誤選，唯讀工作請優先使用僅具查詢權限的帳號。

若偵測到 `.env` 中存在多個環境設定，且即將執行的 SQL 屬於寫入或異動操作（非單一 `SELECT` / `SHOW` / `DESCRIBE` / `EXPLAIN`），若**未在命令列明確帶上 `--env`** 且目標可能會打到 `main` 正式環境，腳本會立即予以安全阻擋並提示加上 `--env main`（或 `--env test` / `--env dev`）後再執行，以防止誤改正式站資料。

## 使用流程

1. 確認目前工作目錄是目標專案根目錄且存在 `.env`。
2. 支援行首空白縮排與引號內 `#`、引號外 `#` 行內註解（若密碼含有 `#` 或空白，建議以單引號或雙引號包裹）。
3. 預設先做唯讀檢查，除非使用者明確要求寫入。
4. 如果不確定資料表或欄位名稱，先查 Schema（`SHOW TABLES` / `DESCRIBE`），不要猜測。
5. 執行寫入或破壞性操作前，先向使用者說明風險與影響範圍，並確認目標環境（建議明確加上 `--env`）。

## 執行指令

從專案根目錄執行（預設回傳最多 50 筆，可透過 `--limit <n>` 調整）：

```powershell
node skills/mysql-db-manager/scripts/execute-query.cjs "SHOW TABLES"
node skills/mysql-db-manager/scripts/execute-query.cjs "DESCRIBE users"
node skills/mysql-db-manager/scripts/execute-query.cjs "SELECT * FROM users LIMIT 20" --env dev --limit 20
```

只有在使用者明確要求時才執行寫入（多環境下若要操作 `main`，務必明確加上 `--env main`）：

```powershell
node skills/mysql-db-manager/scripts/execute-query.cjs "UPDATE users SET status = 'active' WHERE id = 1" --env test
node skills/mysql-db-manager/scripts/execute-query.cjs "DELETE FROM sessions WHERE expires_at < NOW() LIMIT 100" --env dev
```

## 安全規則

- 先用 `SELECT`、`SHOW`、`DESCRIBE`、`EXPLAIN`。
- `UPDATE` 或 `DELETE` 預設必須有明確的 `WHERE` 條件，除非使用者清楚要求批次修改。
- 不要執行 `DROP DATABASE`、`DROP TABLE`、`TRUNCATE` 或其他破壞性 DDL，除非使用者明確確認。
- 探索資料時優先加上 `LIMIT` 或 `--limit`，避免一次輸出過多資料。
- 如果 Schema 不明，先查結構再寫 SQL。

## 檔案說明

- `skills/mysql-db-manager/scripts/test-connection.cjs`：唯讀驗證單環境或多環境資料庫連線。
- `skills/mysql-db-manager/scripts/execute-query.cjs`：執行單一 SQL 並以 UTF-8 JSON 格式輸出結果（支援 `--env` 與 `--limit`）。
- `skills/mysql-db-manager/scripts/db-client.cjs`：解析單環境與多環境設定、建立連線池與執行寫入安全防護。
- `skills/mysql-db-manager/scripts/env-utils.cjs`：健壯 `.env` 解析器、UTF-8 輸出設定與密碼遮罩工具。
- `assets/.env.example`：`.env` 設定範例檔（含單環境與多環境範例）。
