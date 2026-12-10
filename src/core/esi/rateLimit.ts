import i18n from '@/core/i18n';
import { log } from '../http/log';
import { COMPAT_DATE } from './constants';

/**
 * ESI 限流状态：axios 实例和裸 `fetch` 调用共用，只统计**真正打到网络**的响应
 * （缓存命中里带的旧限流头不能拿来更新状态）。
 *
 * - 429：按 `Retry-After` 停发（没有时 60 秒）。
 * - 420（旧错误限流）：按 `Retry-After` / `X-ESI-Error-Limit-Reset` 停发。
 * - `X-ESI-Error-Limit-Remain` 降到保留值时提前停发，给已经在途的请求留余量。
 * - `X-Ratelimit-Remaining` 低于配额 10% 时，同一路由按令牌回填速度放慢。
 *
 * 见 https://developers.eveonline.com/docs/services/esi/rate-limiting/
 */

/** 大于市场订单的并发数（6），避免在途请求把错误额度打穿 */
export const ERROR_LIMIT_RESERVE = 10;
const DEFAULT_BLOCK_SECONDS = 60;
const LOW_TOKEN_RATIO = 0.1;
/** 一个成功请求消耗的令牌数 */
const TOKENS_PER_REQUEST = 2;

export const ESI_USER_AGENT = `EVE-Multitool/${__APP_VERSION__} (+https://github.com/steven-cmy/EVE-Multitool)`;

export type HeaderReader = (name: string) => string | undefined;

export interface EsiLimitError {
  __rateLimited?: true;
  __errorLimitExceeded?: true;
  message: string;
  retryAfterSeconds: number;
  originalError?: unknown;
}

let errorLimitRemaining = NaN;
let errorLimitResetTime = 0;
let rateLimitedUntil = 0;

/** 路由 → 放慢时的最小间隔与下一个可发送时刻 */
const pacing = new Map<string, { intervalMs: number; next: number }>();

/** 把 URL 里的数字段抹掉，同一路由共用一个节奏 */
const routeKey = (url: string): string =>
  (url.split('?')[0] ?? url)
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/^\/latest/, '')
    .replace(/\/[0-9a-f]{32,}|\/\d+/gi, '/*');

const secondsUntil = (time: number) => Math.max(1, Math.ceil((time - Date.now()) / 1000));

const toInt = (value: string | undefined): number => Number.parseInt(value ?? '', 10);

const rateLimitedError = (originalError?: unknown): EsiLimitError => {
  const seconds = secondsUntil(rateLimitedUntil);
  return {
    __rateLimited: true,
    retryAfterSeconds: seconds,
    message: i18n.global.t('errors.esiRateLimited', { seconds }),
    originalError,
  };
};

/** 现在是否禁止发请求；禁止时返回要抛出的错误 */
export const esiBlockedError = (): EsiLimitError | undefined => {
  if (Date.now() < rateLimitedUntil) {
    return rateLimitedError();
  }
  if (Date.now() >= errorLimitResetTime) {
    errorLimitRemaining = NaN;
  }
  if (errorLimitRemaining <= ERROR_LIMIT_RESERVE) {
    const seconds = secondsUntil(errorLimitResetTime);
    return {
      __errorLimitExceeded: true,
      retryAfterSeconds: seconds,
      message: i18n.global.t('errors.esiErrorLimit', {
        remaining: errorLimitRemaining,
        seconds,
      }),
    };
  }
  return undefined;
};

/** 发请求前调用：被限流时抛错，令牌不足时排队等待 */
export async function waitForEsiSlot(url: string): Promise<void> {
  const blocked = esiBlockedError();
  if (blocked) {
    throw blocked;
  }

  const pace = pacing.get(routeKey(url));
  if (!pace) {
    return;
  }
  const now = Date.now();
  const at = Math.max(now, pace.next);
  pace.next = at + pace.intervalMs;
  if (at > now) {
    await new Promise((resolve) => setTimeout(resolve, at - now));
    // 排队期间可能又收到了 429 / 420
    const blockedLater = esiBlockedError();
    if (blockedLater) {
      throw blockedLater;
    }
  }
}

const updatePacing = (url: string, header: HeaderReader) => {
  const remaining = toInt(header('x-ratelimit-remaining'));
  // 形如 `12000/15m`
  const match = /^(\d+)\/(\d+)([smh])$/.exec(header('x-ratelimit-limit') ?? '');
  if (Number.isNaN(remaining) || !match) {
    return;
  }
  const limit = Number(match[1]);
  const unit = match[3] === 'h' ? 3600 : match[3] === 'm' ? 60 : 1;
  const windowMs = Number(match[2]) * unit * 1000;
  const key = routeKey(url);

  log(`ESI rate limit ${header('x-ratelimit-group') ?? '?'}: ${remaining}/${limit}`);

  if (remaining >= limit * LOW_TOKEN_RATIO) {
    pacing.delete(key);
    return;
  }
  const intervalMs = Math.ceil((windowMs / limit) * TOKENS_PER_REQUEST);
  pacing.set(key, { intervalMs, next: pacing.get(key)?.next ?? Date.now() + intervalMs });
};

/** 记录一个网络响应；429 / 420 时返回要抛给调用方的错误 */
export function recordEsiResponse(
  url: string,
  status: number,
  header: HeaderReader,
  originalError?: unknown,
): EsiLimitError | undefined {
  const remaining = toInt(header('x-esi-error-limit-remain'));
  const reset = toInt(header('x-esi-error-limit-reset'));
  if (!Number.isNaN(remaining)) {
    errorLimitRemaining = remaining;
    errorLimitResetTime =
      Date.now() + (Number.isNaN(reset) ? DEFAULT_BLOCK_SECONDS : reset) * 1000;
  }
  updatePacing(url, header);

  if (status !== 429 && status !== 420) {
    return undefined;
  }
  const retryAfter = toInt(header('retry-after'));
  const seconds =
    retryAfter > 0 ? retryAfter : status === 420 && reset > 0 ? reset : DEFAULT_BLOCK_SECONDS;
  rateLimitedUntil = Math.max(rateLimitedUntil, Date.now() + seconds * 1000);
  return rateLimitedError(originalError);
}

/** 裸 `fetch` 访问 ESI 时用它，和 axios 实例共用限流状态 */
export async function esiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  await waitForEsiSlot(url);
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string>),
      'X-User-Agent': ESI_USER_AGENT,
      'X-Compatibility-Date': COMPAT_DATE,
    },
  });
  const limited = recordEsiResponse(
    url,
    response.status,
    (name) => response.headers?.get(name) ?? undefined,
  );
  if (limited) {
    throw Object.assign(new Error(limited.message), limited);
  }
  return response;
}

export const resetEsiLimits = () => {
  errorLimitRemaining = NaN;
  errorLimitResetTime = 0;
  rateLimitedUntil = 0;
  pacing.clear();
};
