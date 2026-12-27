'use strict';

const {
  ensureUtf8Output,
  loadProjectEnv,
  maskSecrets,
} = require('./env-utils.cjs');
const {
  resolveDbSelection,
  validateWriteSafety,
  createConnection,
} = require('./db-client.cjs');

/**
 * 解析命令列參數（支援 --env、--limit 與 SQL 位置參數任意順序）
 * @param {string[]} argv
 */
function parseArgs(argv) {
  let env = '';
  let limit = 50;
  let help = false;
  const sqlParts = [];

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
    if (arg === '--limit') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('參數 `--limit` 缺少數值（需為正整數）。');
      }
      limit = Number(next);
      if (!Number.isInteger(limit) || limit <= 0) {
        throw new Error(`參數 \`--limit\` 無效（收到：${next}），請輸入大於 0 的整數。`);
      }
      i += 1;
      continue;
    }
    if (arg.startsWith('--limit=')) {
      const val = arg.slice('--limit='.length).trim();
      limit = Number(val);
      if (!Number.isInteger(limit) || limit <= 0) {
        throw new Error(`參數 \`--limit=\` 無效（收到：${val}），請輸入大於 0 的整數。`);
      }
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`不支援的選項：${arg}`);
    }
    sqlParts.push(arg);
  }

  return {
    env,
    limit,
    help,
    sql: sqlParts.join(' ').trim(),
  };
}

function printUsage() {
  console.log('用法：node skills/mysql-db-manager/scripts/execute-query.cjs "<SQL>" [--env main|test|dev] [--limit 50]');
  console.log('選項：');
  console.log('  --env <name>   指定環境（main、test、dev）；未指定時依 DB_ACTIVE_ENV / DB_HOST 或 dev -> test -> main 自動選擇');
  console.log('  --limit <n>    限制顯示結果筆數（預設：50）');
  console.log('  --help, -h     顯示說明');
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

  if (!args.sql) {
    console.error('請提供 SQL，例如：node skills/mysql-db-manager/scripts/execute-query.cjs "SELECT * FROM users LIMIT 5"');
    process.exitCode = 1;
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

  let selection;
  try {
    selection = resolveDbSelection(envData.values, { env: args.env });
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }

  const safety = validateWriteSafety(args.sql, selection);
  if (!safety.allowed) {
    console.error(safety.reason);
    process.exitCode = 1;
    return;
  }

  const pool = await createConnection({
    env: args.env,
    sql: args.sql,
    projectRoot,
  });

  const meta = pool._dbMeta;
  const secretToMask = selection.profile.config.password;
  console.log(`[環境: ${meta.envName}] ${meta.host}:${meta.port}/${meta.database}`);

  try {
    const [rows] = await pool.query(args.sql);

    if (Array.isArray(rows)) {
      if (rows.length === 0) {
        console.log('查詢成功，沒有回傳資料列。');
      } else {
        const totalRows = rows.length;
        const displayedRows = rows.slice(0, args.limit);

        console.log(`查詢成功，共 ${totalRows} 筆，顯示 ${displayedRows.length} 筆（上限 ${args.limit}）。`);
        console.log(JSON.stringify(displayedRows, null, 2));

        if (totalRows > args.limit) {
          console.log(`輸出已截斷，還有 ${totalRows - args.limit} 筆未顯示。`);
        }
      }
    } else {
      console.log('SQL 執行成功。');
      console.log(JSON.stringify(rows, null, 2));
    }
  } catch (error) {
    const safeMsg = maskSecrets(error && error.message ? error.message : String(error), [
      secretToMask,
    ]);
    console.error('SQL 執行失敗。');
    console.error(safeMsg);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`執行發生未預期錯誤：${error && error.message ? error.message : String(error)}`);
  process.exitCode = 1;
});
