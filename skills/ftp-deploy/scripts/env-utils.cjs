'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * 設定終端機與 Windows 主控台為 UTF-8 輸出編碼，避免繁體中文顯示亂碼
 */
function ensureUtf8Output() {
  if (process.stdout && typeof process.stdout.setEncoding === 'function') {
    process.stdout.setEncoding('utf8');
  }
  if (process.stderr && typeof process.stderr.setEncoding === 'function') {
    process.stderr.setEncoding('utf8');
  }
  if (process.platform === 'win32') {
    try {
      execSync('chcp 65001', { stdio: 'ignore' });
    } catch (_err) {
      // 忽略非互動式主控台切換失敗
    }
  }
}

/**
 * 檢查設定值是否為尚未填寫的範例佔位符
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholder(value) {
  if (value === undefined || value === null) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  const patterns = [
    /^your[-_]/i,
    /^您的/,
    /^example\./i,
    /^ftp\.your-domain\.com$/i,
    /^<.+>$/,
    /^change[-_]?me$/i,
    /^placeholder$/i,
    /^ghp_xxx+$/i,
  ];
  return patterns.some((re) => re.test(trimmed));
}

/**
 * 解析單一 .env 值（支援單引號內 #、雙引號內 # 與跳脫字元、以及引號外行內註解 #）
 * @param {string} rawValue
 * @returns {string}
 */
function parseEnvValue(rawValue) {
  if (rawValue === undefined || rawValue === null) return '';
  const trimmedStart = String(rawValue).trimStart();
  if (!trimmedStart) return '';

  const quote = trimmedStart[0];
  if (quote === "'" || quote === '"') {
    let result = '';
    let i = 1;
    let closed = false;
    while (i < trimmedStart.length) {
      const ch = trimmedStart[i];
      if (quote === '"' && ch === '\\' && i + 1 < trimmedStart.length) {
        const next = trimmedStart[i + 1];
        if (next === 'n') result += '\n';
        else if (next === 'r') result += '\r';
        else if (next === 't') result += '\t';
        else result += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        closed = true;
        break;
      }
      result += ch;
      i += 1;
    }
    if (closed) {
      // 閉合引號後的 # 行內註解會自動略過
      return result;
    }
    return trimmedStart.slice(1).trim();
  }

  // 無引號且直接以 # 開頭，視為空值加行內註解
  if (trimmedStart.startsWith('#')) {
    return '';
  }

  // 無引號：只把空白分隔後的 # 視為行內註解，保留密碼內部非空白相連的 #
  const inlineCommentMatch = trimmedStart.match(/^(.*?)\s+#.*$/);
  const effective = inlineCommentMatch ? inlineCommentMatch[1] : trimmedStart;
  return effective.trim();
}

/**
 * 讀取並解析專案根目錄的 .env 檔案（支援行首縮排、export 前綴與 BOM）
 * @param {string} [projectRoot]
 * @returns {{ exists: boolean, envPath: string, values: Record<string, string> }}
 */
function loadProjectEnv(projectRoot = process.cwd()) {
  const envPath = path.resolve(projectRoot, '.env');
  if (!fs.existsSync(envPath)) {
    return { exists: false, envPath, values: {} };
  }

  let content = fs.readFileSync(envPath, 'utf8');
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1);
  }

  const values = {};
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    if (!line || /^\s*$/.test(line) || /^\s*#/.test(line)) {
      continue;
    }
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    const key = match[1];
    values[key] = parseEnvValue(match[2]);
  }

  return { exists: true, envPath, values };
}

/**
 * 取得環境變數值（優先採用 .env 解析結果，其次退回 process.env 與預設值）
 * @param {Record<string, string>} envValues
 * @param {string} key
 * @param {string} [fallback]
 * @returns {string}
 */
function getConfigValue(envValues, key, fallback = '') {
  if (Object.prototype.hasOwnProperty.call(envValues, key)) {
    return envValues[key];
  }
  if (process.env[key] !== undefined) {
    return String(process.env[key]).trim();
  }
  return fallback;
}

/**
 * 遮罩輸出訊息中的機密字串，確保密碼絕不會外洩到終端輸出
 * @param {string} text
 * @param {string[]} [secrets]
 * @returns {string}
 */
function maskSecrets(text, secrets = []) {
  if (!text) return '';
  let output = String(text);
  for (const secret of secrets) {
    if (!secret || secret.length < 2) continue;
    const candidates = new Set([secret, encodeURIComponent(secret)]);
    for (const candidate of candidates) {
      if (candidate && output.includes(candidate)) {
        output = output.split(candidate).join('***');
      }
    }
  }
  output = output.replace(/(ftp:\/\/|ftps:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1$2:***@');
  return output;
}

module.exports = {
  ensureUtf8Output,
  isPlaceholder,
  parseEnvValue,
  loadProjectEnv,
  getConfigValue,
  maskSecrets,
};
