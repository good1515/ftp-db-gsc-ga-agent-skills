#!/usr/bin/env node
'use strict';

/**
 * Git Credential Helper（供 git -c credential.helper 呼叫）
 * 僅在 Git 執行 `get` 動作時從環境變數或專案根目錄 .env 讀取憑證，
 * 不會把密碼寫入命令列、.git/config 或系統憑證管理員。
 */

const fs = require('fs');
const { loadProjectEnv, isPlaceholder } = require('./env-utils.cjs');

function parseCredentialInput(raw) {
  const info = {};
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0) {
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim();
      info[k] = v;
    }
  }
  return info;
}

function main() {
  const action = process.argv[2];
  if (action !== 'get') {
    // 忽略 store / erase，避免把暫時憑證持久化或誤刪系統原有憑證
    process.exit(0);
  }

  let input = '';
  try {
    input = fs.readFileSync(0, 'utf8');
  } catch {
    input = '';
  }

  const requestInfo = parseCredentialInput(input);
  const {host, protocol, path: repoPath} = requestInfo;
  if (protocol !== 'https' || !host || !repoPath || !process.env.AGY_ENV_ROOT) return;
  const {values} = loadProjectEnv(process.env.AGY_ENV_ROOT);
  const {GIT_USERNAME: username, GIT_PASSWORD: password} = values;
  if (isPlaceholder(username) || isPlaceholder(password) || /[\r\n\0]/.test(username + password)) return;
  let target;
  try {
    target = new URL(values.GIT_REMOTE_URL);
    if (target.protocol !== 'https:' || target.username || target.password ||
        target.search || target.hash || target.pathname.startsWith('/your-org/')) return;
    if (target.host !== host.toLowerCase().replace(/:443$/, '')) return;
    if (decodeURIComponent(target.pathname.slice(1)).replace(/\/$/, '') !== repoPath.replace(/\/$/, '')) return;
  } catch {
    return;
  }
  process.stdout.write('username=' + username + '\npassword=' + password + '\n\n');
}
main();
