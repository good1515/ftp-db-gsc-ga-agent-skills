'use strict';

const mysql = require('mysql2/promise');
const {
  isPlaceholder,
  loadProjectEnv,
  getConfigValue,
  maskSecrets,
} = require('./env-utils.cjs');

// 自動選取多環境時的優先順序（優先保護正式環境 main，先從 dev 開始）
const ENV_PRIORITY = ['dev', 'test', 'main'];
const VALID_ENVS = new Set(ENV_PRIORITY);

/**
 * 讀取指定前綴（例如 DB、DB_DEV、DB_TEST、DB_MAIN）的資料庫連線設定
 * @param {Record<string, string>} envValues
 * @param {string} prefix
 * @param {string} envName
 */
function readEnvProfile(envValues, prefix, envName) {
  const hostRaw = getConfigValue(envValues, `${prefix}_HOST`, '');
  const portRaw = getConfigValue(envValues, `${prefix}_PORT`, '');
  const user = getConfigValue(envValues, `${prefix}_USER`, '');
  const password = getConfigValue(envValues, `${prefix}_PASS`, '');
  const database = getConfigValue(envValues, `${prefix}_NAME`, '');

  const port = portRaw ? Number(portRaw) : 3306;
  const hasAnyField = Boolean(hostRaw || portRaw || user || password || database);

  const missingOrPlaceholder = [];
  if (hostRaw && isPlaceholder(hostRaw)) {
    missingOrPlaceholder.push(`${prefix}_HOST`);
  }
  if (!user || isPlaceholder(user)) {
    missingOrPlaceholder.push(`${prefix}_USER`);
  }
  if (!password || isPlaceholder(password)) {
    missingOrPlaceholder.push(`${prefix}_PASS`);
  }
  if (!database || isPlaceholder(database)) {
    missingOrPlaceholder.push(`${prefix}_NAME`);
  }
  if (portRaw && (isPlaceholder(portRaw) || !Number.isInteger(port) || port <= 0 || port > 65535)) {
    missingOrPlaceholder.push(`${prefix}_PORT`);
  }

  // 多環境（非單環境 default）時，至少需提供 USER/PASS/NAME 且無佔位符（HOST 未寫預設 localhost）
  const isComplete = missingOrPlaceholder.length === 0;

  return {
    envName,
    prefix,
    hasAnyField,
    isComplete,
    missingOrPlaceholder,
    config: {
      host: hostRaw && !isPlaceholder(hostRaw) ? hostRaw : 'localhost',
      port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3306,
      user,
      password,
      database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    },
  };
}

/**
 * 列出所有已完整設定且非佔位符的多環境（依 dev -> test -> main 順序）
 * @param {Record<string, string>} envValues
 */
function getConfiguredMultiEnvs(envValues) {
  const list = [];
  for (const envName of ENV_PRIORITY) {
    const profile = readEnvProfile(envValues, `DB_${envName.toUpperCase()}`, envName);
    if (profile.isComplete) {
      list.push(profile);
    }
  }
  return list;
}

/**
 * 解析目前應使用的資料庫環境
 * 順序：
 * 1. CLI 明確指定 `--env main|test|dev`
 * 2. `.env` 設定 `DB_ACTIVE_ENV`
 * 3. 標準單環境 `DB_HOST`（非空且非佔位符）
 * 4. 自動依 `dev -> test -> main` 挑選已完整設定且非佔位符的多環境
 * 5. 若皆無，退回檢查單環境欄位是否齊全以提供明確缺漏提示
 *
 * @param {Record<string, string>} envValues
 * @param {{ env?: string }} [options]
 */
function resolveDbSelection(envValues, options = {}) {
  const cliEnv = options.env ? String(options.env).trim().toLowerCase() : '';
  const activeEnvRaw = getConfigValue(envValues, 'DB_ACTIVE_ENV', '');
  const activeEnv = !isPlaceholder(activeEnvRaw) ? activeEnvRaw.toLowerCase() : '';

  const singleProfile = readEnvProfile(envValues, 'DB', 'default');
  const rawDbHost = getConfigValue(envValues, 'DB_HOST', '');
  const hasValidSingleHost = Boolean(rawDbHost && !isPlaceholder(rawDbHost));
  const configuredMultiEnvs = getConfiguredMultiEnvs(envValues);

  // 1. CLI 明確指定 --env
  if (cliEnv) {
    if (!VALID_ENVS.has(cliEnv)) {
      throw new Error(`無效的 --env 參數「${cliEnv}」，僅支援 main、test、dev。`);
    }
    const target = readEnvProfile(envValues, `DB_${cliEnv.toUpperCase()}`, cliEnv);
    if (!target.isComplete) {
      throw new Error(
        `指定環境 [${cliEnv}] 設定不完整或仍為佔位符，請檢查：${target.missingOrPlaceholder.join('、')}`
      );
    }
    return {
      profile: target,
      source: 'cli',
      cliEnvSpecified: true,
      configuredMultiEnvs,
      hasValidSingleHost,
    };
  }

  // 2. .env 設定 DB_ACTIVE_ENV
  if (activeEnv) {
    if (!VALID_ENVS.has(activeEnv)) {
      throw new Error(`無效的 DB_ACTIVE_ENV 設定「${activeEnv}」，僅支援 main、test、dev。`);
    }
    const target = readEnvProfile(envValues, `DB_${activeEnv.toUpperCase()}`, activeEnv);
    if (!target.isComplete) {
      throw new Error(
        `DB_ACTIVE_ENV=${activeEnv} 的設定不完整或仍為佔位符，請檢查：${target.missingOrPlaceholder.join('、')}`
      );
    }
    return {
      profile: target,
      source: 'active_env',
      cliEnvSpecified: false,
      configuredMultiEnvs,
      hasValidSingleHost,
    };
  }

  // 3. 標準單環境 DB_HOST（未帶 --env 且有設定有效 DB_HOST）
  if (hasValidSingleHost) {
    if (!singleProfile.isComplete) {
      throw new Error(
        `標準單環境 .env 設定不完整或仍為佔位符，請檢查：${singleProfile.missingOrPlaceholder.join('、')}`
      );
    }
    return {
      profile: singleProfile,
      source: 'single_host',
      cliEnvSpecified: false,
      configuredMultiEnvs,
      hasValidSingleHost,
    };
  }

  // 4. 未帶 --env 且未設 DB_HOST：依 dev -> test -> main 自動挑選已完整設定且非佔位符的環境
  if (configuredMultiEnvs.length > 0) {
    return {
      profile: configuredMultiEnvs[0],
      source: 'auto_multi',
      cliEnvSpecified: false,
      configuredMultiEnvs,
      hasValidSingleHost,
    };
  }

  // 5. 若完全沒有完整的多環境，檢查單環境是否有部分欄位（如本地未填 DB_HOST）
  if (singleProfile.isComplete) {
    return {
      profile: singleProfile,
      source: 'single_default',
      cliEnvSpecified: false,
      configuredMultiEnvs,
      hasValidSingleHost,
    };
  }

  throw new Error(
    '`.env` 找不到完整且有效的資料庫設定。請設定單環境（DB_HOST/DB_PORT/DB_USER/DB_PASS/DB_NAME）或多環境（DB_DEV_* / DB_TEST_* / DB_MAIN_*），且不可保留範例佔位符。'
  );
}

/**
 * 剝除 SQL 字串字面值與註解，檢查是否為純唯讀查詢（僅允許單一 SELECT/SHOW/DESCRIBE/EXPLAIN）
 * @param {string} sql
 * @returns {boolean}
 */
function isReadOnlySql(sql) {
  if (!sql || typeof sql !== 'string') return false;

  // 簡易 SQL 掃描：跳過註解，識別字串外的分號與首個關鍵字
  let cleaned = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inSingle) {
      if (ch === '\\' && i + 1 < sql.length) {
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingle = false;
      }
      i += 1;
      continue;
    }

    if (inDouble) {
      if (ch === '\\' && i + 1 < sql.length) {
        i += 2;
        continue;
      }
      if (ch === '"' && next === '"') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
      }
      i += 1;
      continue;
    }

    if (inBacktick) {
      if (ch === '`') {
        inBacktick = false;
      }
      cleaned += ch;
      i += 1;
      continue;
    }

    // 註解處理
    if (ch === '-' && next === '-' && /\s/.test(sql[i + 2] || '')) {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      cleaned += ' ';
      continue;
    }
    if (ch === '#') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      cleaned += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      // MySQL 與 MariaDB 的可執行註解不能視為一般註解。
      if (/^[/][*]M?!/i.test(sql.slice(i, i + 4))) return false;
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      cleaned += ' ';
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      cleaned += " '' ";
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cleaned += ' "" ';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      cleaned += ch;
      i += 1;
      continue;
    }

    cleaned += ch;
    i += 1;
  }

  const trimmed = cleaned.trim().replace(/;+\s*$/, '');
  if (!trimmed || inSingle || inDouble || inBacktick) return false;

  // 若仍含有分號，代表存在多條 SQL 語句，禁止歸類為安全唯讀
  if (trimmed.includes(';')) {
    return false;
  }

  // 禁止寫入檔案語法（SELECT ... INTO OUTFILE / DUMPFILE）
  if (/\bINTO\s+(?:OUTFILE|DUMPFILE)\b/i.test(trimmed)) {
    return false;
  }

  // 去除開頭可能出現的括號，取出第一個關鍵字
  const noLeadingParen = trimmed.replace(/^\(+\s*/, '');
  const firstWordMatch = noLeadingParen.match(/^([A-Za-z]+)/);
  if (!firstWordMatch) return false;

  if (/^EXPLAIN\s+ANALYZE\b/i.test(noLeadingParen)) return false;
  const firstKeyword = firstWordMatch[1].toUpperCase();
  return ['SELECT', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN'].includes(firstKeyword);
}

/**
 * 檢查多環境寫入安全防護：
 * 若偵測到多個環境且準備執行寫入 SQL（非 SELECT/SHOW/DESCRIBE/EXPLAIN），
 * 且未明確帶 `--env`、可能打到 `main` 時，予以阻擋提示。
 *
 * @param {string} sql
 * @param {ReturnType<typeof resolveDbSelection>} selection
 */
function validateWriteSafety(sql, selection) {
  if (!sql || isReadOnlySql(sql)) {
    return { allowed: true };
  }

  if (selection.cliEnvSpecified) {
    return { allowed: true };
  }

  const multiCount = selection.configuredMultiEnvs.length;
  const hasMain = selection.configuredMultiEnvs.some((env) => env.envName === 'main');
  const hasMultipleEnvs = multiCount >= 2 || (selection.hasValidSingleHost && multiCount >= 1);

  if (!hasMultipleEnvs) {
    return { allowed: true };
  }

  const mightHitMain =
    selection.profile.envName === 'main' ||
    (selection.profile.envName === 'default' && hasMain);

  if (mightHitMain) {
    return {
      allowed: false,
      reason:
        '安全阻擋：偵測到多個資料庫環境，且即將執行的 SQL 屬於寫入/異動操作（非 SELECT/SHOW/DESCRIBE/EXPLAIN），目前未指定 `--env` 且目標可能連線至 `main` 正式環境。請明確加上 `--env main`（或 `--env test` / `--env dev`）後再執行。',
    };
  }

  return { allowed: true };
}

/**
 * 建立 MySQL 連線池（支援傳入特定環境或自動解析）
 * @param {{ env?: string, sql?: string, projectRoot?: string }} [options]
 */
async function createConnection(options = {}) {
  const projectRoot = options.projectRoot || process.cwd();
  const envData = loadProjectEnv(projectRoot);

  if (!envData.exists) {
    console.error(`找不到專案設定檔：${envData.envPath}`);
    console.error('請在目前專案根目錄建立 .env；skills/mysql-db-manager/assets/.env.example 僅為範例。');
    process.exit(1);
  }

  let selection;
  try {
    selection = resolveDbSelection(envData.values, { env: options.env });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  if (options.sql) {
    const safety = validateWriteSafety(options.sql, selection);
    if (!safety.allowed) {
      console.error(safety.reason);
      process.exit(1);
    }
  }

  const { profile } = selection;
  try {
    const pool = mysql.createPool(profile.config);
    // 附帶解析後的環境元資料供呼叫端顯示（不含密碼）
    pool._dbMeta = {
      envName: profile.envName,
      host: profile.config.host,
      port: profile.config.port,
      database: profile.config.database,
      source: selection.source,
    };
    return pool;
  } catch (error) {
    const safeMsg = maskSecrets(error && error.message ? error.message : String(error), [
      profile.config.password,
    ]);
    console.error('建立 MySQL 連線池失敗。');
    console.error(safeMsg);
    process.exit(1);
  }
}

module.exports = {
  ENV_PRIORITY,
  VALID_ENVS,
  readEnvProfile,
  getConfiguredMultiEnvs,
  resolveDbSelection,
  isReadOnlySql,
  validateWriteSafety,
  createConnection,
};
