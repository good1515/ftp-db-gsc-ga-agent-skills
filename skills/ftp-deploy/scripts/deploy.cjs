'use strict';

const ftp = require('basic-ftp');
const path = require('path');
const fs = require('fs');
const {
  ensureUtf8Output,
  isPlaceholder,
  loadProjectEnv,
  getConfigValue,
  maskSecrets,
} = require('./env-utils.cjs');

// 預設忽略清單（可透過 .env 的 FTP_IGNORE 覆寫非強制保護項目）
const DEFAULT_IGNORES = [
  '.git',
  'node_modules',
  'skills',
  'ftp-deploy',
  'plesk-ftp-deploy.skill',
  'ftp-deploy.skill',
  'package-lock.json',
  'README.md',
  '.env',
  'migrate.php',
  'tests',
];

// 強制保護的目錄/檔名清單（不可被 FTP_IGNORE 取消）
const PROTECTED_EXACT_NAMES = new Set([
  '.env',
  '.git',
  '.claude',
  '.agents',
  'doc',
  'skills',
  '__pycache__',
  '.agent',
  '.gemini',
  'desktop.ini',
  'thumbs.db',
  '.ds_store',
]);

/**
 * 解析命令列參數
 * @param {string[]} argv
 * @returns {{ dryRun: boolean, help: boolean, unknownArgs: string[] }}
 */
function parseArgs(argv) {
  let dryRun = false;
  let help = false;
  const unknownArgs = [];

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else {
      unknownArgs.push(arg);
    }
  }

  return { dryRun, help, unknownArgs };
}

/**
 * 判斷是否屬於強制保護絕不上傳的檔案或目錄
 * （包含 .env、.env.* [不含 .env.example]、.git、.claude、.agents、.agent、.gemini、*.skill、desktop.ini、Thumbs.db、.DS_Store）
 * @param {string} name
 * @returns {boolean}
 */
function isProtectedItem(name) {
  const lower = name.toLowerCase();
  if (PROTECTED_EXACT_NAMES.has(lower)) {
    return true;
  }
  if (lower.startsWith('.env.') && lower !== '.env.example') {
    return true;
  }
  if (lower.endsWith('.skill')) {
    return true;
  }
  return false;
}

/**
 * 判斷項目是否應略過，並回傳原因分類
 * @param {string} name
 * @param {Set<string>} ignoreSet
 * @returns {{ ignored: boolean, reason: 'protected' | 'ignore' | null }}
 */
function checkSkipReason(name, ignoreSet) {
  if (isProtectedItem(name)) {
    return { ignored: true, reason: 'protected' };
  }
  if (ignoreSet.has(name)) {
    return { ignored: true, reason: 'ignore' };
  }
  // 其他以 . 開頭的隱藏檔或目錄預設略過，僅保留 .htaccess 與 .env.example（若未被使用者加入忽略清單）
  if (name.startsWith('.') && name !== '.htaccess' && name !== '.env.example') {
    return { ignored: true, reason: 'ignore' };
  }
  return { ignored: false, reason: null };
}

/**
 * 組合遠端 POSIX 路徑
 * @param {string} baseDir
 * @param {string} segment
 * @returns {string}
 */
function joinRemotePath(baseDir, segment) {
  if (!baseDir || baseDir === '/') {
    return `/${segment}`;
  }
  return `${baseDir.replace(/\/+$/, '')}/${segment}`;
}

/**
 * 遞迴處理專案目錄（支援實際 FTP 上傳與 --dry-run 模擬掃描）
 */
async function processDirRecursive(options) {
  const {
    client,
    localDirPath,
    remoteDirPath,
    projectRoot,
    ignoreSet,
    dryRun,
    stats,
  } = options;

  const items = fs.readdirSync(localDirPath);

  for (const item of items) {
    const localPath = path.join(localDirPath, item);
    const relativePath = path.relative(projectRoot, localPath).replace(/\\/g, '/');
    const skipCheck = checkSkipReason(item, ignoreSet);

    if (skipCheck.ignored) {
      if (skipCheck.reason === 'protected') {
        stats.protectedSkipped += 1;
        console.log(`${dryRun ? '[Dry-Run]' : ''}[Protected] 強制保護略過: ${relativePath}`);
      } else {
        stats.ignoredSkipped += 1;
        console.log(`${dryRun ? '[Dry-Run]' : ''}[Ignore] 略過: ${relativePath}`);
      }
      continue;
    }

    const fileStat = fs.lstatSync(localPath);
    if (fileStat.isSymbolicLink()) {
      stats.ignoredSkipped += 1;
      console.log(`${dryRun ? '[Dry-Run]' : ''}[Ignore] 略過符號連結: ${relativePath}`);
      continue;
    }

    const remotePath = joinRemotePath(remoteDirPath, item);

    if (fileStat.isDirectory()) {
      stats.dirs += 1;
      if (dryRun) {
        console.log(`[Dry-Run][Dir] 預計建立/進入目錄: ${relativePath} -> ${remotePath}`);
      } else {
        console.log(`[Dir] 進入目錄: ${relativePath}`);
        await client.ensureDir(item);
      }

      await processDirRecursive({
        client,
        localDirPath: localPath,
        remoteDirPath: remotePath,
        projectRoot,
        ignoreSet,
        dryRun,
        stats,
      });

      if (!dryRun) {
        await client.cdup();
      }
    } else if (fileStat.isFile()) {
      if (dryRun) {
        stats.uploaded += 1;
        console.log(`[Dry-Run][Upload] 預計上傳檔案: ${relativePath} (${fileStat.size} bytes)`);
      } else {
        console.log(`[Upload] 上傳檔案: ${relativePath}`);
        await client.uploadFrom(localPath, item);
        stats.uploaded += 1;
      }
    }
  }
}

/**
 * 印出執行統計摘要
 */
function printSummary(stats, dryRun, remoteDir) {
  console.log('');
  console.log(`=== ${dryRun ? 'FTP 部署預檢摘要 (--dry-run)' : 'FTP 部署統計摘要'} ===`);
  console.log(`目標遠端目錄：${remoteDir}`);
  console.log(`${dryRun ? '預計上傳檔案數' : '已上傳檔案數'}：${stats.uploaded}`);
  console.log(`${dryRun ? '預計處理目錄數' : '已處理目錄數'}：${stats.dirs}`);
  console.log(`強制保護略過數：${stats.protectedSkipped}`);
  console.log(`一般忽略略過數：${stats.ignoredSkipped}`);
}

function printUsage() {
  console.log('用法：node skills/ftp-deploy/scripts/deploy.cjs [--dry-run]');
  console.log('選項：');
  console.log('  --dry-run   僅列出預計上傳與略過的清單及統計摘要，不實際連線或上傳');
  console.log('  --help, -h  顯示說明');
}

async function deploy() {
  ensureUtf8Output();

  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }
  if (args.unknownArgs.length > 0) {
    console.error(`不支援的參數：${args.unknownArgs.join(' ')}`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  const projectRoot = process.cwd();
  const envData = loadProjectEnv(projectRoot);

  if (!envData.exists && !args.dryRun) {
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
  const remoteDir = getConfigValue(envData.values, 'FTP_REMOTE_DIR', '/httpdocs') || '/httpdocs';

  const rawIgnore = getConfigValue(envData.values, 'FTP_IGNORE', DEFAULT_IGNORES.join(','));
  const ignoreSet = new Set(
    rawIgnore
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  );

  if (!args.dryRun) {
    if (
      !host ||
      !user ||
      !password ||
      isPlaceholder(host) ||
      isPlaceholder(user) ||
      isPlaceholder(password)
    ) {
      console.error('錯誤：請在專案 .env 正確設定 FTP_HOST、FTP_USER、FTP_PASSWORD（不可留空或為範例佔位符）。');
      process.exitCode = 1;
      return;
    }
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      console.error(`錯誤：FTP_PORT 格式無效（收到：${portRaw}）。`);
      process.exitCode = 1;
      return;
    }
  }

  console.log(`專案根目錄：${projectRoot}`);
  if (host) {
    console.log(`FTP 主機：${host}:${Number.isInteger(port) ? port : 21}（FTPS: ${secure ? '開啟' : '關閉'}）`);
  }
  if (user) {
    console.log(`FTP 帳號：${user}`);
  }
  console.log(`遠端目錄：${remoteDir}`);

  const stats = {
    uploaded: 0,
    dirs: 0,
    protectedSkipped: 0,
    ignoredSkipped: 0,
  };

  if (args.dryRun) {
    console.log('執行模式：--dry-run（僅模擬掃描，不會連線或上傳任何檔案）');
    try {
      await processDirRecursive({
        client: null,
        localDirPath: projectRoot,
        remoteDirPath: remoteDir,
        projectRoot,
        ignoreSet,
        dryRun: true,
        stats,
      });
      printSummary(stats, true, remoteDir);
      console.log('Dry-run 預檢完成！');
    } catch (err) {
      const safeMsg = maskSecrets(err && err.message ? err.message : String(err), [password]);
      console.error(`Dry-run 掃描失敗：${safeMsg}`);
      process.exitCode = 1;
    }
    return;
  }

  const client = new ftp.Client();
  client.ftp.verbose = false;

  try {
    console.log(`正在連線至 ${host}:${port}...`);
    await client.access({
      host,
      user,
      password,
      port,
      secure,
      secureOptions: {
        rejectUnauthorized: true, servername: host,
      },
    });

    // 嘗試開啟 UTF8 支援以正確處理中文檔名
    try {
      await client.send('OPTS UTF8 ON');
      console.log('已啟用 FTP UTF8 支援');
    } catch (_utf8Err) {
      console.warn('[Warning] 伺服器可能不支援 OPTS UTF8 ON，若檔名亂碼請確認主機編碼設定。');
    }

    console.log(`連線成功！正在切換至遠端目錄 ${remoteDir}...`);
    await client.ensureDir(remoteDir);

    console.log('開始遞迴上傳（已套用強制保護與過濾邏輯）...');
    await processDirRecursive({
      client,
      localDirPath: projectRoot,
      remoteDirPath: remoteDir,
      projectRoot,
      ignoreSet,
      dryRun: false,
      stats,
    });

    printSummary(stats, false, remoteDir);
    console.log('部署完成！');
  } catch (err) {
    const safeMsg = maskSecrets(err && err.message ? err.message : String(err), [password]);
    console.error(`部署失敗：${safeMsg}`);
    process.exitCode = 1;
  } finally {
    client.close();
  }
}

deploy();
