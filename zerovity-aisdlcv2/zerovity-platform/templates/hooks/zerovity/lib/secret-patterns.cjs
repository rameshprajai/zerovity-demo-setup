'use strict';

/**
 * Shared secret-detection rules.
 *
 * Used by:
 *   - secret-scanner.js  (blocks Write tool calls on platforms with hook support)
 *   - hook-runner.js     (scans changed files on platforms without stdin hooks,
 *                         and from git hooks)
 *
 * Zero dependencies. Keep this the single source of truth so every platform
 * enforces the same rules.
 */

const path = require('path');

// Secret patterns to detect
const SECRET_PATTERNS = [
  // API keys
  { pattern: /(['"`])(?:sk|pk|rk|api|key|token|secret|password|passwd|pwd)[-_](?:live|test|prod|dev)?[-_]?[a-z0-9]{20,}(['"`])/i, name: 'API key or secret' },
  // AWS
  { pattern: /AKIA[0-9A-Z]{16}/, name: 'AWS Access Key ID' },
  // Match a 40-char base64 secret only when a real AWS-related identifier
  // sits within 32 chars of it (previously both anchors were optional, so ANY
  // 40-char base64 hash/checksum wrapped in quotes triggered a block).
  { pattern: /(?:aws|secret[_\-]?access|access[_\-]?key|s3[_\-]?secret)[^"'\n]{0,32}['"`]([A-Za-z0-9/+=]{40})['"`]/i, name: 'AWS Secret Access Key (possible)' },
  // Generic password patterns
  { pattern: /(?:password|passwd|pwd)\s*[=:]\s*['"`](?!process\.env|os\.environ|\$\{)[^'"`\s]{8,}['"`]/i, name: 'Hardcoded password' },
  // JWT tokens
  { pattern: /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, name: 'JWT token' },
  // Private keys
  { pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/, name: 'Private key' },
  // GitHub tokens
  { pattern: /gh[pousr]_[A-Za-z0-9_]{36}/, name: 'GitHub token' },
  // Generic secrets in common config patterns
  { pattern: /(?:SECRET_KEY|API_KEY|AUTH_TOKEN|ACCESS_TOKEN)\s*=\s*['"`](?!process\.env|os\.environ|\$\{)[^'"`\s]{10,}['"`]/, name: 'Hardcoded secret in config' },
];

// Files to skip scanning (binary, generated, etc.)
const SKIP_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.ico', '.woff', '.ttf', '.eot', '.svg', '.pdf', '.lock'];
const SKIP_PATTERNS = [/node_modules/, /\.git\//, /dist\//, /build\//, /\.zerovity\/audit\.jsonl/];

/**
 * Whether a file path should be scanned at all.
 *
 * Only example / template variants of .env files are skipped. Real .env files
 * (.env, .env.production, .env.local, ...) contain real secrets and MUST be
 * scanned.
 *
 * @param {string} filePath
 * @returns {boolean}
 */
function isScannable(filePath) {
  const p = String(filePath || '');
  const ext = path.extname(p).toLowerCase();
  if (SKIP_EXTENSIONS.includes(ext)) return false;
  // Normalise separators so the same patterns work on Windows paths.
  const posix = p.replace(/\\/g, '/');
  if (SKIP_PATTERNS.some(re => re.test(posix))) return false;

  const basename = path.basename(p).toLowerCase();
  const isEnvExample = /^\.env(?:\..+)?\.(example|sample|template|dist)$/.test(basename)
    || basename === '.env.example'
    || basename === '.env.sample'
    || basename === '.env.template'
    || basename === '.env.dist';
  return !isEnvExample;
}

/**
 * @param {string} content
 * @returns {string[]} names of the rules that matched
 */
function scanContent(content) {
  const findings = [];
  const text = String(content || '');
  for (const { pattern, name } of SECRET_PATTERNS) {
    if (pattern.test(text)) findings.push(name);
  }
  return findings;
}

module.exports = { SECRET_PATTERNS, SKIP_EXTENSIONS, SKIP_PATTERNS, isScannable, scanContent };
