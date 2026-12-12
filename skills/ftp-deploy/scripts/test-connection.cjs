'use strict';

const ftp = require('basic-ftp');
const {
  ensureUtf8Output,
  isPlaceholder,
  loadProjectEnv,
  getConfigValue,
  maskSecrets,
} = require('./env-utils.cjs');

/**
 * 唯讀檢查遠端目錄狀態（不建立、不修改任何遠端目錄或檔案）
 * @param {ftp.Client} client
 * @param {string} remoteDir
 */
async function checkRemoteDirReadOnly(client, remoteDir) {
  await client.cd(remoteDir);
  const items = await client.list();
  return Array.isArray(items) ? items.length : 0;
}

async function main() {
  ensureUtf8Output();

  const projectRoot = process.cwd();
  const envData = loadProjectEnv(projectRoot);
  if (!envData.exists) {
    console.error(`找不到專案設定檔：${envData.envPath}`);
    process.exitCode = 1;
    return;
  }

  const host = getConfigValue(envData.values, 'FTP_HOST', '');
  const user = getConfigValue(envData.values, 'FTP_USER', '');
  const password = getConfigValue(envData.values, 'FTP_PASSWORD', '');
  const portRaw = getConfigValue(envData.values, 'FTP_PORT', '21');
  const port = Number(portRaw);
  const mode = getConfigValue(envData.values, 'FTP_SECURE', 'false').toLowerCase();
  if (!['true', 'false'].includes(mode)) {
    console.error('FTP_SECURE 僅接受 true 或 false。');
    process.exitCode = 1;
    return;
  }
  const secure = mode === 'true';
  const remoteDir = getConfigValue(envData.values, 'FTP_REMOTE_DIR', '');

  if (
    !host ||
    !user ||
    !password ||
    isPlaceholder(host) ||
    isPlaceholder(user) ||
    isPlaceholder(password)
  ) {
    console.error('FTP 設定不完整或仍為佔位符，需要有效的 FTP_HOST、FTP_USER、FTP_PASSWORD。');
    process.exitCode = 1;
    return;
  }

  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    console.error(`FTP_PORT 格式無效（收到：${portRaw}）。`);
    process.exitCode = 1;
    return;
  }

  const client = new ftp.Client();
  client.ftp.verbose = false;

  try {
    await client.access({
      host,
      user,
      password,
      port,
      secure,
      secureOptions: { rejectUnauthorized: true, servername: host },
    });

    if (remoteDir && !isPlaceholder(remoteDir)) {
      try {
        const entryCount = await checkRemoteDirReadOnly(client, remoteDir);
        console.log('FTP 連線成功');
        console.log(`主機：${host}:${port}（FTPS: ${secure ? '開啟' : '關閉'}）`);
        console.log(`遠端目錄狀態：${remoteDir} 存在且可讀取（目前含 ${entryCount} 個項目）`);
      } catch (dirErr) {
        const safeDirErr = maskSecrets(dirErr && dirErr.message ? dirErr.message : String(dirErr), [password]);
        console.error(`FTP 登入成功，但遠端目錄 ${remoteDir} 唯讀檢查失敗：${safeDirErr}`);
        console.error('請確認 FTP_REMOTE_DIR 路徑是否正確，以及該 FTP 帳號是否具備讀取權限。');
        process.exitCode = 1;
      }
    } else {
      console.log('FTP 連線成功');
      console.log(`主機：${host}:${port}（FTPS: ${secure ? '開啟' : '關閉'}）`);
      console.log('遠端目錄狀態：未設定 FTP_REMOTE_DIR（僅驗證登入）');
    }
  } catch (error) {
    const safeMsg = maskSecrets(error && error.message ? error.message : String(error), [password]);
    console.error(`FTP 連線失敗：${safeMsg}`);
    process.exitCode = 1;
  } finally {
    client.close();
  }
}

main();
