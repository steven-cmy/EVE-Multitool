export const DEBUG = import.meta.env.VITE_DEBUG === 'true';

const SENSITIVE_KEY = /^(access_?token|refresh_?token|id_?token|token|authorization|code|code_?verifier|client_?secret|secret|password)$/i;
const JWT = /eyJ[\w-]+\.[\w-]+\.[\w-]*/g;
const BEARER = /Bearer\s+[\w.~+/=-]+/gi;
const MAX_DEPTH = 6;
const MASK = '[redacted]';

/**
 * 日志脱敏（防泄漏措施 5）：token 不进日志。
 * 按字段名（access_token / refresh_token / authorization / code ...）整体替换，
 * 字符串里出现的 JWT 和 `Bearer xxx` 也替换。返回新值，不修改原对象。
 */
export const redact = (value: unknown, depth = 0): unknown => {
  if (typeof value === 'string') {
    return value.replace(JWT, MASK).replace(BEARER, `Bearer ${MASK}`);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return '[truncated]';
  }
  if (value instanceof Error) {
    return `${value.name}: ${redact(value.message, depth + 1)}`;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => redact(entry, depth + 1));
  }
  if (value instanceof Headers) {
    return redact(Object.fromEntries(value.entries()), depth + 1);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      SENSITIVE_KEY.test(key) ? MASK : redact(entry, depth + 1),
    ]),
  );
};

export const log = (...args: unknown[]) => {
  if (DEBUG) {
    console.log(...args.map((arg) => redact(arg)));
  }
};
