# Git 工作流程與排查指南

僅在需要排查 Git 認證錯誤、處理遠端設定或規劃複雜分支操作時閱讀。

## 常見問題排除

### 1. `Authentication failed` / `403` / `401`
- GitHub、GitLab、Bitbucket 等託管平台已停用傳統帳號密碼驗證 HTTPS Git，請於 `GIT_PASSWORD` 填入 **Personal Access Token（PAT）**（需勾選 `repo` 或讀寫權限）。
- 確認 `GIT_USERNAME` 與 Token 所屬帳號一致（GitHub 通常可填 GitHub 帳號名稱）。
- 若密碼或 Token 含有 `#`、`$`、`!`、`&` 等特殊字元，務必在 `.env` 中使用單引號 `'...'` 包覆。

### 2. 原本的遠端 URL 已經包含帳密怎麼辦？
執行以下指令即可依 `.env` 的純淨 `GIT_REMOTE_URL` 覆寫遠端 URL，移除 `.git/config` 內的明文密碼：

```powershell
node skills/git-manager/scripts/git-run.cjs setup-remote
```

### 3. 提交失敗：`Author identity unknown`
於 `.env` 補上：
- `GIT_AUTHOR_NAME`
- `GIT_AUTHOR_EMAIL`

腳本會在執行時自動注入這些環境變數，不會更動系統全域 `~/.gitconfig`。

### 4. `.env` 已經不小心被 `git add` 或提交過怎麼辦？
執行以下指令只取消 Git 追蹤（保留本機 `.env` 檔案不刪除）：

```powershell
git rm --cached .env
```

並確認 `.gitignore` 已包含 `/.env`，再建立新的提交。若該密碼曾推送至遠端歷史紀錄，請立即前往平台更換密碼或撤銷 Token。
