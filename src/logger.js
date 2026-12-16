import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.VERCEL
  ? path.join('/tmp', 'repairiq-data')
  : path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const LOG_FILE_PATH = path.join(dataDir, 'app.log');
const MAX_BUFFER = 300;
const recentLogs = [];

const REDACTED_KEYS = new Set(['password', 'password_hash', 'token', 'cookie', 'authorization']);

function sanitize(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sanitize);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else if (v instanceof Error) {
      out[k] = { message: v.message, stack: v.stack };
    } else if (typeof v === 'object' && v !== null) {
      out[k] = sanitize(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function log(level, scope, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level: level.toUpperCase(),
    scope: scope.toUpperCase(),
    message,
    meta: sanitize(meta),
  };

  recentLogs.push(entry);
  if (recentLogs.length > MAX_BUFFER) {
    recentLogs.shift();
  }

  const metaStr =
    entry.meta && Object.keys(entry.meta).length > 0 ? ` ${JSON.stringify(entry.meta)}` : '';
  const line = `[${entry.ts}] [${entry.level}] [${entry.scope}] ${entry.message}${metaStr}`;

  if (entry.level === 'ERROR') {
    console.error(line);
  } else if (entry.level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }

  try {
    fs.appendFileSync(LOG_FILE_PATH, line + '\n', 'utf8');
  } catch {
    // avoid crashing app if log file write fails
  }

  return entry;
}

export const logger = {
  info: (scope, message, meta) => log('INFO', scope, message, meta),
  warn: (scope, message, meta) => log('WARN', scope, message, meta),
  error: (scope, message, meta) => log('ERROR', scope, message, meta),
  debug: (scope, message, meta) => log('DEBUG', scope, message, meta),
  getRecent: (limit = 100) => recentLogs.slice(-Math.min(limit, MAX_BUFFER)),
};
