const fs = require('fs');
const path = require('path');

/**
 * 檢查數值是否仍為範例佔位符
 * @param {string} value
 * @returns {boolean}
 */
function isPlaceholder(value) {
  if (!value) return true;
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
 * 解析單一 .env 值（支援單引號、雙引號與引號外行內註解）
 * @param {string} rawValue
 * @returns {string}
 */
function parseEnvValue(rawValue) {
  const trimmedStart = rawValue.trimStart();
  if (!trimmedStart || trimmedStart.startsWith('#')) return '';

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
      return result;
    }
    // 未正常閉合引號時，退回移除前後引號並 trim
    return trimmedStart.slice(1).trim();
  }

  // 無引號：只把空白後的 # 視為行內註解（保留密碼中的非空白分隔 #）
  const inlineCommentMatch = trimmedStart.match(/^(.*?)\s+#.*$/);
  const effective = inlineCommentMatch ? inlineCommentMatch[1] : trimmedStart;
  return effective.trim();
}

/**
 * 讀取專案根目錄的 .env 檔案內容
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
    if (!line || /^\s*#/.test(line) || /^\s*$/.test(line)) {
      continue;
    }
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    const key = match[1];
    const parsedValue = parseEnvValue(match[2]);
    values[key] = parsedValue;
  }

  return { exists: true, envPath, values };
}

/**
 * 遮罩輸出文字中的機密字串（含 URL 編碼形式）
 * @param {string} text
 * @param {string[]} secrets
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
  // 額外遮罩任何可能出現在 URL 中的 user:password@
  output = output.replace(/(https?:\/\/)[^/\s]+@/gi, '$1***@');
  return output;
}

module.exports = {
  isPlaceholder,
  parseEnvValue,
  loadProjectEnv,
  maskSecrets,
};
