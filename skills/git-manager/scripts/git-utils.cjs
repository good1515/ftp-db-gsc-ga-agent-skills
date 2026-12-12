const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadProjectEnv, isPlaceholder, maskSecrets } = require('./env-utils.cjs');

/**
 * 設定 Windows 終端編碼為 UTF-8，避免中文檔名或提交訊息亂碼
 */
function ensureUtf8Output() {
  if (process.platform === 'win32') {
    try {
      spawnSync('chcp', ['65001'], { stdio: 'ignore', shell: true });
    } catch {
      // 忽略錯誤
    }
  }
}

/**
 * 檢查系統是否已安裝 Git
 * @returns {boolean}
 */
function checkGitInstalled() {
  const res = spawnSync('git', ['--version'], { encoding: 'utf8' });
  return res.status === 0;
}

/**
 * 檢查目前目錄是否在 Git Repository 內
 * @param {string} cwd
 * @returns {boolean}
 */
function isGitRepo(cwd = process.cwd()) {
  const res = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd,
    encoding: 'utf8',
  });
  return res.status === 0 && (res.stdout || '').trim() === 'true';
}

/**
 * 取得目前遠端名稱與 URL
 * @param {string} cwd
 * @param {string} remoteName
 * @returns {string}
 */
function getCurrentRemoteUrl(cwd, remoteName = 'origin') {
  const res = spawnSync('git', ['remote', 'get-url', remoteName], {
    cwd,
    encoding: 'utf8',
  });
  if (res.status !== 0) return '';
  return (res.stdout || '').trim();
}

/**
 * 從 URL 解析主機名稱（安全處理非標準 URL）
 * @param {string} urlStr
 * @returns {string}
 */
function extractHostFromUrl(urlStr) {
  if (!urlStr) return '';
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 檢查 URL 是否內嵌了明文帳密（https://user:pass@...）
 * @param {string} urlStr
 * @returns {boolean}
 */
function hasEmbeddedCredentials(urlStr) {
  if (!urlStr) return false;
  if (!/^https?:/i.test(urlStr)) return false;
  try {
    const url = new URL(urlStr);
    return !!(url.username || url.password || url.search || url.hash);
  } catch {
    return true;
  }
}

/**
 * 取得專案的 Git 設定（整合 .env 與預設值）
 * @param {string} [projectRoot]
 */
function resolveGitConfig(projectRoot = process.cwd()) {
  const envResult = loadProjectEnv(projectRoot);
  const v = envResult.values;

  const remoteName = (v.GIT_REMOTE_NAME || 'origin').trim() || 'origin';
  const remoteUrl = (v.GIT_REMOTE_URL || '').trim();
  const branch = (v.GIT_BRANCH || '').trim();
  const username = (v.GIT_USERNAME || '').trim();
  const password = v.GIT_PASSWORD || '';
  const authorName = (v.GIT_AUTHOR_NAME || '').trim();
  const authorEmail = (v.GIT_AUTHOR_EMAIL || '').trim();

  const hasCredentials = !isPlaceholder(username) && !isPlaceholder(password);

  return {
    envExists: envResult.exists,
    envPath: envResult.envPath,
    remoteName,
    remoteUrl: isPlaceholder(remoteUrl) || remoteUrl === 'https://github.com/your-org/your-repo.git' ? '' : remoteUrl,
    branch: isPlaceholder(branch) ? '' : branch,
    username: isPlaceholder(username) ? '' : username,
    password: isPlaceholder(password) ? '' : password,
    authorName: isPlaceholder(authorName) || authorName === 'Your Name' ? '' : authorName,
    authorEmail: isPlaceholder(authorEmail) || authorEmail === 'you@example.com' ? '' : authorEmail,
    hasCredentials,
  };
}

/**
 * 執行 Git 指令，於需要時安全注入 .env 帳密與作者資訊
 * @param {string[]} gitArgs
 * @param {{ cwd?: string, config?: ReturnType<typeof resolveGitConfig>, targetUrl?: string, inheritStdio?: boolean }} [options]
 */
function runGit(gitArgs, options = {}) {
  const cwd = options.cwd || process.cwd();
  const config = options.config || resolveGitConfig(cwd);
  const targetUrl = options.targetUrl || config.remoteUrl || '';

  const env = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
  };

  if (config.authorName) {
    env.GIT_AUTHOR_NAME = config.authorName;
    env.GIT_COMMITTER_NAME = config.authorName;
  }
  if (config.authorEmail) {
    env.GIT_AUTHOR_EMAIL = config.authorEmail;
    env.GIT_COMMITTER_EMAIL = config.authorEmail;
  }

  const finalArgs = ['-c', 'core.quotepath=false'];

  if (options.targetUrl) {
    const fail = stderr => ({status: 1, stdout: '', stderr});
    if (hasEmbeddedCredentials(targetUrl)) return fail('請移除遠端網址內的帳密或查詢參數。');
    if (config.hasCredentials) {
      if (!config.remoteUrl || !/^https:\/\//i.test(config.remoteUrl) ||
          targetUrl.replace(/\/$/, '') !== config.remoteUrl.replace(/\/$/, '')) {
        return fail('請確認 .env 的 GIT_REMOTE_URL 為與目標一致的 HTTPS 網址。');
      }
      env.AGY_ENV_ROOT = cwd;
      env.AGY_HELPER = path.resolve(__dirname, 'credential-helper.cjs').replace(/\\/g, '/');
      finalArgs.push('-c', 'credential.helper=', '-c', 'credential.useHttpPath=true',
        '-c', 'http.followRedirects=false', '-c', 'credential.helper=!node "$AGY_HELPER"');
    }
  }
  finalArgs.push(...gitArgs);

  const result = spawnSync('git', finalArgs, {
    cwd,
    env,
    encoding: 'utf8',
  });

  const secrets = [config.password];
  const stdout = maskSecrets(result.stdout || '', secrets);
  const stderr = maskSecrets(result.stderr || '', secrets);

  return {
    status: result.status === null ? 1 : result.status,
    stdout,
    stderr,
    error: result.error,
  };
}

/**
 * 檢查 .gitignore 是否已排除 .env，並檢查 .env 是否被 Git 追蹤或加入暫存區
 * @param {string} [projectRoot]
 */
function checkEnvSafety(projectRoot = process.cwd()) {
  const gitignorePath = path.resolve(projectRoot, '.gitignore');
  const envPath = path.resolve(projectRoot, '.env');

  let gitignoreExcludesEnv = false;
  if (fs.existsSync(gitignorePath)) {
    const lines = fs
      .readFileSync(gitignorePath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    gitignoreExcludesEnv = lines.some((l) =>
      ['.env', '/.env', '.env*', '/.env*', '*.env'].includes(l)
    );
  }

  let envTrackedOrStaged = false;
  if (isGitRepo(projectRoot)) {
    const check = (...args) => spawnSync('git', args, {cwd: projectRoot, stdio: 'ignore'}).status;
    gitignoreExcludesEnv = check('check-ignore', '--no-index', '-q', '--', '.env') === 0;
    envTrackedOrStaged = check('ls-files', '--error-unmatch', '--', '.env') !== 1;
  }
  return {
    gitignoreExists: fs.existsSync(gitignorePath),
    gitignoreExcludesEnv,
    envExists: fs.existsSync(envPath),
    envTrackedOrStaged,
  };
}

module.exports = {
  ensureUtf8Output,
  checkGitInstalled,
  isGitRepo,
  getCurrentRemoteUrl,
  extractHostFromUrl,
  hasEmbeddedCredentials,
  resolveGitConfig,
  runGit,
  checkEnvSafety,
};
