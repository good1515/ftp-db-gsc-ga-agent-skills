'use strict';
// 由標準輸入接收 JSON，避免帳密進入指令參數。
const fs = require('node:fs');
const {checkEnvSafety, isGitRepo} = require('./git-utils.cjs');
const {parseEnvValue, loadProjectEnv, isPlaceholder} = require('./env-utils.cjs');
const keys = new Set(['GIT_REMOTE_URL', 'GIT_REMOTE_NAME', 'GIT_BRANCH', 'GIT_USERNAME',
  'GIT_PASSWORD', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL']);

function save(fields) {
  if (!fields || !Object.keys(fields).length) throw Error();
  for (const file of ['.env', '.gitignore']) {
    const stat = fs.lstatSync(file, {throwIfNoEntry: false});
    if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error();
  }
  if (fs.existsSync('.git') && !isGitRepo()) throw Error();
  const before = checkEnvSafety();
  if (before.envTrackedOrStaged) throw Error();
  const old = loadProjectEnv().values;
  const next = {...old, ...fields};
  if (fields.GIT_REMOTE_URL || fields.GIT_USERNAME || fields.GIT_PASSWORD) {
    const u = new URL(next.GIT_REMOTE_URL);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash ||
        u.pathname === '/' || u.pathname.startsWith('/your-org/')) throw Error();
    if (old.GIT_REMOTE_URL !== next.GIT_REMOTE_URL && !isPlaceholder(old.GIT_PASSWORD) &&
        !(fields.GIT_USERNAME && fields.GIT_PASSWORD)) throw Error();
  }
  let body = before.envExists ? fs.readFileSync('.env', 'utf8') :
    fs.existsSync('.env.example') ? fs.readFileSync('.env.example', 'utf8') : '';
  const bom = body.startsWith('\uFEFF') ? '\uFEFF' : '';
  const newline = body.includes('\r\n') ? '\r\n' : '\n';
  body = body.slice(bom.length);
  for (const [key, value] of Object.entries(fields)) {
    if (!keys.has(key) || typeof value !== 'string' || !value.trim() || /[\r\n\0]/.test(value)) throw Error();
    const encoded = value.includes("'") ? JSON.stringify(value) : "'" + value + "'";
    if (parseEnvValue(encoded) !== value) throw Error();
    const pattern = new RegExp('^[ \\t]*(?:export[ \\t]+)?' + key + '[ \\t]*=.*$', 'gm');
    const count = (body.match(pattern) || []).length;
    if (count > 1) throw Error();
    const line = key + '=' + encoded;
    if (count) body = body.replace(pattern, () => line);
    else body += (body && !body.endsWith('\n') ? newline : '') + line + newline;
  }
  if (!before.gitignoreExcludesEnv) fs.appendFileSync('.gitignore', newline + '/.env' + newline);
  if (!checkEnvSafety().gitignoreExcludesEnv) throw Error();
  const tmp = '.env.' + require('node:crypto').randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, bom + body, {flag: 'wx', mode: 0o600});
    fs.renameSync(tmp, '.env');
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
try {
  save(JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')));
  console.log('已更新 .env 的 Git 設定。');
} catch {
  console.error('未更新設定。請確認 Git 欄位、HTTPS 網址、重複鍵、檔案權限及 .env 追蹤狀態。');
  process.exitCode = 1;
}
