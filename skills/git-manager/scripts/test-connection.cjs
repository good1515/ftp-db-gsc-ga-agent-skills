#!/usr/bin/env node
'use strict';

/**
 * 唯讀驗證 Git 遠端連線（僅執行 git ls-remote --heads，不修改任何遠端或本地內容）
 */

const {
  ensureUtf8Output,
  checkGitInstalled,
  isGitRepo,
  getCurrentRemoteUrl,
  hasEmbeddedCredentials,
  resolveGitConfig,
  runGit,
  checkEnvSafety,
} = require('./git-utils.cjs');

function main() {
  ensureUtf8Output();

  if (!checkGitInstalled()) {
    console.error('Git 連線失敗：系統未安裝 git 或找不到 git 指令。');
    process.exit(1);
  }

  const projectRoot = process.cwd();
  const config = resolveGitConfig(projectRoot);
  const safety = checkEnvSafety(projectRoot);

  if (!safety.gitignoreExcludesEnv) {
    console.warn('[安全提醒] 目前專案的 .gitignore 尚未排除 .env，請務必補上 /.env 避免機密外洩。');
  }
  if (safety.envTrackedOrStaged) {
    console.warn('[安全警告] 偵測到 .env 目前處於 Git 追蹤或暫存區中，請勿提交或推送 .env！');
  }

  let targetRemote = config.remoteUrl;
  const repoPresent = isGitRepo(projectRoot);
  if (!targetRemote && repoPresent) {
    targetRemote = getCurrentRemoteUrl(projectRoot, config.remoteName);
  }

  if (!targetRemote) {
    console.error(
      `Git 連線失敗：找不到遠端目標。請在 .env 設定 GIT_REMOTE_URL，或先設定 Git 遠端 (${config.remoteName})。`
    );
    process.exit(1);
  }

  if (hasEmbeddedCredentials(targetRemote)) {
    console.error('[安全提醒] 偵測到遠端 URL 內嵌明文帳號密碼，建議改為純 HTTPS URL 並將帳密移至 .env。');
    process.exit(1);
  }

  const isHttpRemote = /^https?:\/\//i.test(targetRemote);
  if (isHttpRemote && !config.hasCredentials) {
    if (!config.envExists) {
      console.warn('[提示] 專案根目錄尚無 .env，將嘗試使用系統既有 Git 憑證進行連線測試。');
    } else {
      console.warn('[提示] .env 尚未填入有效的 GIT_USERNAME / GIT_PASSWORD，將嘗試使用系統既有 Git 憑證測試。');
    }
  }

  const res = runGit(['ls-remote', '--heads', targetRemote], {
    cwd: projectRoot,
    config,
    targetUrl: targetRemote,
  });

  if (res.status === 0) {
    const heads = res.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    console.log('Git 連線成功');
    console.log('已確認可讀取遠端。公開儲存庫可能允許匿名存取，此測試不驗證推送權限。');
    console.log(`遠端分支數量：${heads.length}`);
    process.exit(0);
  }

  console.error('Git 連線失敗：無法存取遠端 Repository。');
  const errText = (res.stderr || res.stdout || '').trim();
  if (errText) {
    console.error(`錯誤訊息：${errText}`);
  }
  if (/Authentication failed|could not read Username|403|401|Logon failed/i.test(errText)) {
    console.error('排查建議：請檢查 .env 中的 GIT_USERNAME 與 GIT_PASSWORD（GitHub / GitLab 等平台請使用 Personal Access Token 取代登入密碼，並確認 Token 具備 repo 權限）。');
  } else if (/Repository not found|not found/i.test(errText)) {
    console.error('排查建議：請確認 GIT_REMOTE_URL 或遠端網址是否正確，以及該帳號是否有權限讀取此 Repository。');
  }
  process.exit(1);
}

main();
