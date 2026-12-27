'use strict';

const mysql = require('mysql2/promise');
const {
  ensureUtf8Output,
  loadProjectEnv,
  maskSecrets,
} = require('./env-utils.cjs');
const {
  ENV_PRIORITY,
  readEnvProfile,
  resolveDbSelection,
} = require('./db-client.cjs');

/**
 * 解析命令列參數（支援 --env main|test|dev）
 * @param {string[]} argv
 */
function parseArgs(argv) {
  let env = '';
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--env') {
      const next = argv[i + 1];
      if (!next?.trim() || next.startsWith('--')) {
        throw new Error('參數 `--env` 缺少環境名稱（請指定 main、test 或 dev）。');
      }
      env = next.trim();
      i += 1;
      continue;
    }
    if (arg.startsWith('--env=')) {
      env = arg.slice('--env='.length).trim();
      if (!env) {
        throw new Error('參數 `--env=` 不可為空（請指定 main、test 或 dev）。');
      }
      continue;
    }
    throw new Error(`不支援的參數：${arg}`);
  }

  return { env, help };
}

function printUsage() {
  console.log('用法：node skills/mysql-db-manager/scripts/test-connection.cjs [--env main|test|dev]');
  console.log('選項：');
  console.log('  --env <name>   僅驗證指定環境（main、test、dev）；未指定時若有設定多環境則逐一驗證');
  console.log('  --help, -h     顯示說明');
}

/**
 * 測試單一環境連線（唯讀執行 SELECT 1）
 * @param {ReturnType<typeof readEnvProfile>} profile
 */
async function testSingleProfile(profile) {
  let pool;
  try {
    pool = mysql.createPool(profile.config);
    await pool.query('SELECT 1');
    return {
      ok: true,
      envName: profile.envName,
      summary: `${profile.config.host}:${profile.config.port}/${profile.config.database}`,
    };
  } catch (error) {
    const safeMsg = maskSecrets(error && error.message ? error.message : String(error), [
      profile.config.password,
    ]);
    return {
      ok: false,
      envName: profile.envName,
      summary: `${profile.config.host}:${profile.config.port}/${profile.config.database}`,
      error: safeMsg,
    };
  } finally {
    if (pool) {
      try {
        await pool.end();
      } catch (_endErr) {
        // 忽略關閉連線池錯誤
      }
    }
  }
}

async function main() {
  ensureUtf8Output();

  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    printUsage();
    process.exitCode = 1;
    return;
  }

  if (args.help) {
    printUsage();
    return;
  }

  const projectRoot = process.cwd();
  const envData = loadProjectEnv(projectRoot);
  if (!envData.exists) {
    console.error(`找不到專案設定檔：${envData.envPath}`);
    console.error('請在目前專案根目錄建立 .env；skills/mysql-db-manager/assets/.env.example 僅為範例。');
    process.exitCode = 1;
    return;
  }

  // 先採用與實際查詢相同的解析規則，避免測試成功但預設查詢連不到。
  let selection;
  try {
    selection = resolveDbSelection(envData.values, { env: args.env });
  } catch (err) {
    console.error(`DB 連線失敗：${err.message}`);
    process.exitCode = 1;
    return;
  }

  const profiles = args.env ? [selection.profile] : [...selection.configuredMultiEnvs];
  if (selection.profile.envName === 'default') {
    profiles.unshift(selection.profile);
  }

  const results = [];
  for (const profile of profiles) {
    results.push(await testSingleProfile(profile));
  }
  if (results.every((result) => result.ok)) {
    console.log('DB 連線成功');
  } else {
    console.error('DB 連線失敗，請檢查下列環境。');
    process.exitCode = 1;
  }
  for (const result of results) {
    if (result.ok) {
      console.log(`[${result.envName}] 連線成功 (${result.summary})`);
    } else {
      console.error(`[${result.envName}] 連線失敗 (${result.summary})：${result.error}`);
    }
  }

  if (!args.env && selection.configuredMultiEnvs.length) {
    for (const envName of ENV_PRIORITY) {
      const profile = readEnvProfile(envData.values, `DB_${envName.toUpperCase()}`, envName);
      if (profile.hasAnyField && !profile.isComplete) {
        console.log(`[略過] ${envName}（缺少或仍為佔位符：${profile.missingOrPlaceholder.join('、')}）`);
      }
    }
  }
}

main().catch((error) => {
  console.error(`DB 連線失敗：${error && error.message ? error.message : String(error)}`);
  process.exitCode = 1;
});
