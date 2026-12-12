#!/usr/bin/env node
'use strict';

/**
 * Git 安全操作包裝腳本
 * 自動載入專案根目錄 .env 的 Git 帳密與作者設定，
 * 不會把密碼寫進 .git/config、commit 訊息或終端輸出。
 */

const fs = require('fs');
const path = require('path');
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

function printUsage() {
  console.log(`用法：
  node skills/git-manager/scripts/git-run.cjs <指令> [參數]

常用指令：
  status                          查看目前分支、變更與 .env 安全狀態
  setup-remote                    依 .env 的 GIT_REMOTE_URL 設定或更新遠端（不含密碼）
  fetch                           從遠端抓取更新
  pull [branch]                   拉取遠端分支（未指定時使用 目前分支或 GIT_BRANCH）
  push [branch] [--set-upstream]  安全推送（會檢查 .env 不得追蹤/暫存，預設禁止 --force）
  commit -m "提交訊息" [--all]    建立繁體中文 Git 提交（預設檢查 .env 與密碼安全）
  clone <target-dir>              使用 .env 的 GIT_REMOTE_URL 與帳密複製到指定目錄
  exec -- <git-args...>           查詢 log、status、diff、show、rev-parse`);
}

function getCurrentBranch(cwd, config) {
  const res = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, config });
  if (res.status !== 0) return '';
  const name = res.stdout.trim();
  return name === 'HEAD' ? '' : name;
}

function assertEnvSafeForCommitOrPush(cwd) {
  const safety = checkEnvSafety(cwd);
  if (safety.envExists && !safety.gitignoreExcludesEnv) {
    console.error('安全阻擋：專案根目錄存在 .env，但 .gitignore 尚未排除 .env。請先將 /.env 加入 .gitignore。');
    process.exit(1);
  }
  if (safety.envTrackedOrStaged) {
    console.error('安全阻擋：偵測到 .env 已被 Git 追蹤或加入暫存區！請先執行 `git rm --cached .env` 或 `git reset HEAD .env`。');
    process.exit(1);
  }
}

function printResultAndExit(res) {
  if (res.stdout.trim()) {
    console.log(res.stdout.trimEnd());
  }
  if (res.stderr.trim()) {
    if (res.status === 0) {
      console.log(res.stderr.trimEnd());
    } else {
      console.error(res.stderr.trimEnd());
    }
  }
  process.exit(res.status);
}

function handleStatus(cwd, config) {
  if (!isGitRepo(cwd)) {
    console.error('目前目錄尚非 Git Repository。可先執行 `git init` 或 `setup-remote`。');
    process.exit(1);
  }
  const safety = checkEnvSafety(cwd);
  const currentBranch = getCurrentBranch(cwd, config) || '(尚未建立初始提交)';
  const currentRemoteUrl = getCurrentRemoteUrl(cwd, config.remoteName);

  console.log(`目前分支：${currentBranch}`);
  console.log(`設定遠端 (${config.remoteName})：${hasEmbeddedCredentials(currentRemoteUrl) ? '(已隱藏敏感網址)' : currentRemoteUrl || '(尚未設定)'}`);
  console.log(`.env 檔案：${config.envExists ? '存在' : '不存在'}`);
  console.log(`Git 帳密 (.env)：${config.hasCredentials ? '已設定（驗證將由安全 helper 注入）' : '未設定或仍為佔位符'}`);
  console.log(`.gitignore 排除 .env：${safety.gitignoreExcludesEnv ? '是' : '否（請儘速補上）'}`);
  if (safety.envTrackedOrStaged) {
    console.warn('[警告] .env 目前正在被 Git 追蹤或已加入暫存區！');
  }
  if (hasEmbeddedCredentials(currentRemoteUrl)) {
    console.warn('[警告] 目前遠端 URL 含有明文帳密，建議改用 `setup-remote` 移除 URL 中的帳密。');
  }

  const res = runGit(['status', '--short', '--branch'], { cwd, config });
  printResultAndExit(res);
}

function handleSetupRemote(cwd, config) {
  if (!config.remoteUrl) {
    console.error('請先在 .env 設定 GIT_REMOTE_URL，再執行 setup-remote。');
    process.exit(1);
  }
  if (hasEmbeddedCredentials(config.remoteUrl)) {
    console.error('安全阻擋：GIT_REMOTE_URL 不可直接包含帳號密碼（https://user:pass@...），請改用純淨網址並將帳密寫在 GIT_USERNAME 與 GIT_PASSWORD。');
    process.exit(1);
  }
  if (!isGitRepo(cwd)) {
    const initRes = runGit(['init'], { cwd, config });
    if (initRes.status !== 0) printResultAndExit(initRes);
    console.log('已初始化本地 Git Repository。');
  }

  const existing = getCurrentRemoteUrl(cwd, config.remoteName);
  const res = existing
    ? runGit(['remote', 'set-url', config.remoteName, config.remoteUrl], { cwd, config })
    : runGit(['remote', 'add', config.remoteName, config.remoteUrl], { cwd, config });

  if (res.status === 0) {
    console.log(`已${existing ? '更新' : '新增'}遠端 ${config.remoteName} -> ${config.remoteUrl}`);
  }
  printResultAndExit(res);
}

function handleCommit(cwd, config, restArgs) {
  assertEnvSafeForCommitOrPush(cwd);

  let message = '';
  let stageAll = false;
  for (let i = 0; i < restArgs.length; i += 1) {
    const arg = restArgs[i];
    if ((arg === '-m' || arg === '--message') && i + 1 < restArgs.length) {
      message = restArgs[i + 1];
      i += 1;
    } else if (arg === '-a' || arg === '--all') {
      stageAll = true;
    }
  }

  if (!message.trim()) {
    console.error('請使用 -m "繁體中文提交訊息" 指定提交說明。');
    process.exit(1);
  }

  if (config.password && message.includes(config.password)) {
    console.error('安全阻擋：提交訊息中不可包含 Git 密碼或 Token。');
    process.exit(1);
  }

  if (stageAll) {
    const addRes = runGit(['add', '-A'], { cwd, config });
    if (addRes.status !== 0) printResultAndExit(addRes);
    // 再次確認 .env 沒有被意外加進來
    assertEnvSafeForCommitOrPush(cwd);
  }

  const staged = runGit(['diff', '--cached', '--name-only'], { cwd, config });
  if (staged.status !== 0) printResultAndExit(staged);
  if (!staged.stdout.trim()) {
    console.log('暫存區沒有變更，未建立空提交。');
    process.exit(0);
  }

  const res = runGit(['commit', '-m', message], { cwd, config });
  printResultAndExit(res);
}

function handleRemoteTransfer(mode, cwd, config, restArgs) {
  if (!isGitRepo(cwd)) {
    console.error('目前目錄尚非 Git Repository。');
    process.exit(1);
  }
  if (mode === 'push') {
    assertEnvSafeForCommitOrPush(cwd);
  }

  const allowed = {push: ['-u', '--set-upstream', '--dry-run', '--force-with-lease', '--allow-force'],
    pull: ['--ff-only', '--no-rebase', '--no-edit'], fetch: ['--prune', '--tags']}[mode];
  const branches = restArgs.filter(a => !a.startsWith('-'));
  if (restArgs.some(a => a.startsWith('-') && !allowed.includes(a)) ||
      branches.length > (mode === 'fetch' ? 0 : 1) || branches.some(a => /[:+*]/.test(a))) {
    console.error('請確認分支與參數，禁止強制覆寫或刪除遠端分支。');
    process.exit(1);
  }
  const hasForceFlag = restArgs.some((a) => a === '--force' || a === '-f' || a === '--force-with-lease');
  const allowForce = restArgs.includes('--allow-force');
  if (hasForceFlag && !allowForce) {
    console.error('安全阻擋：預設禁止強制推送 (--force)，若確認需要請明確詢問使用者並評估風險。');
    process.exit(1);
  }

  const cleanArgs = restArgs.filter((a) => a !== '--allow-force');
  const currentRemoteUrl = getCurrentRemoteUrl(cwd, config.remoteName);
  if (!currentRemoteUrl) {
    console.error(`找不到遠端 ${config.remoteName}，請先設定遠端（setup-remote）。`);
    process.exit(1);
  }

  if (mode === 'fetch') {
    const args = ['fetch', ...cleanArgs, config.remoteName];
    printResultAndExit(runGit(args, { cwd, config, targetUrl: currentRemoteUrl }));
  }

  const branchArg = cleanArgs.find((a) => !a.startsWith('-'));
  const flagArgs = cleanArgs.filter((a) => a.startsWith('-'));
  const targetBranch = branchArg || getCurrentBranch(cwd, config) || config.branch;

  if (mode === 'pull') {
    const args = ['pull', '--no-rebase', ...flagArgs, config.remoteName];
    if (targetBranch) args.push(targetBranch);
    printResultAndExit(runGit(args, { cwd, config, targetUrl: currentRemoteUrl }));
  }

  if (mode === 'push') {
    if (!targetBranch) {
      console.error('無法判斷要推送的分支，請明確指定分支名稱或於 .env 設定 GIT_BRANCH。');
      process.exit(1);
    }
    const urls = runGit(['remote', 'get-url', '--push', '--all', config.remoteName], {cwd, config});
    if (urls.status || urls.stdout.trim() !== currentRemoteUrl) {
      console.error('推送網址與抓取網址不同或有多個推送目標，請先確認遠端設定。');
      process.exit(1);
    }
    const upstreamCheck = runGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {
      cwd,
      config,
    });
    const hasUpstream = upstreamCheck.status === 0;
    const args = ['push', ...flagArgs];
    if (!hasUpstream && !args.includes('-u') && !args.includes('--set-upstream')) {
      args.push('-u');
    }
    args.push(config.remoteName, targetBranch);
    printResultAndExit(runGit(args, { cwd, config, targetUrl: currentRemoteUrl }));
  }
}

function handleClone(cwd, config, restArgs) {
  if (!config.remoteUrl) {
    console.error('請先在 .env 設定 GIT_REMOTE_URL，再執行 clone。');
    process.exit(1);
  }
  const targetDir = restArgs[0];
  const args = ['clone'];
  if (config.branch) {
    args.push('-b', config.branch);
  }
  args.push(config.remoteUrl);
  if (targetDir) {
    args.push(path.resolve(cwd, targetDir));
  }
  printResultAndExit(runGit(args, { cwd, config, targetUrl: config.remoteUrl }));
}

function handleExec(cwd, config, restArgs) {
  const dashIdx = restArgs.indexOf('--');
  const gitArgs = dashIdx >= 0 ? restArgs.slice(dashIdx + 1) : restArgs;
  if (gitArgs.length === 0) {
    console.error('請提供要執行的 git 參數，例如：exec -- log -n 5 --oneline');
    process.exit(1);
  }
  const sub = (gitArgs[0] || '').toLowerCase();
  if (!['log', 'status', 'diff', 'show', 'rev-parse'].includes(sub)) {
    console.error('exec 限查詢。請使用專用指令處理提交與遠端操作。');
    process.exit(1);
  }
  const res = runGit(gitArgs, {cwd, config});
  printResultAndExit(res);
}

function main() {
  ensureUtf8Output();
  if (!checkGitInstalled()) {
    console.error('系統未安裝 git 或找不到 git 指令。');
    process.exit(1);
  }

  const args = process.argv.slice(2);
  const command = args[0];
  const restArgs = args.slice(1);

  if (!command || command === '-h' || command === '--help') {
    printUsage();
    process.exit(0);
  }

  const cwd = process.cwd();
  const config = resolveGitConfig(cwd);

  switch (command) {
    case 'status':
      handleStatus(cwd, config);
      break;
    case 'setup-remote':
      handleSetupRemote(cwd, config);
      break;
    case 'commit':
      handleCommit(cwd, config, restArgs);
      break;
    case 'fetch':
    case 'pull':
    case 'push':
      handleRemoteTransfer(command, cwd, config, restArgs);
      break;
    case 'clone':
      handleClone(cwd, config, restArgs);
      break;
    case 'exec':
      handleExec(cwd, config, restArgs);
      break;
    default:
      console.error(`不支援的子指令：${command}`);
      printUsage();
      process.exit(1);
  }
}

main();
