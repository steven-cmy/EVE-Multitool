import i18n from '@/i18n';
import { type AxiosResponseHeaders, type RawAxiosResponseHeaders } from 'axios';
import { createCachedAxios } from '../cachedAxios';
import { log } from '../log';

export const axiosInstance = createCachedAxios({
  table: 'ESI',
  freshness: 'expires',
  langAware: true,
  etag: true,
  logErrors: false,
});

// CCP 要求浏览器应用发送 X-User-Agent（Chrome 会丢弃 User-Agent 头）。
// 见 https://developers.eveonline.com/docs/services/esi/best-practices/
axiosInstance.defaults.headers.common['X-User-Agent'] =
  `EVE-Multitool/${__APP_VERSION__} (+https://github.com/steven-cmy/EVE-Multitool)`;

// ESI Error Limit state（旧限流，超限返回 420）
let errorLimitRemaining: number = NaN;
let errorLimitResetTime: number = NaN;

// 新限流（429 + Retry-After）状态
let rateLimitedUntil: number = 0;
let rateLimitedRetryAfterSeconds: number = 0;

// Check if we should block requests due to error limit
const shouldBlockRequest = () => {
  if (Number.isNaN(errorLimitRemaining) || Number.isNaN(errorLimitResetTime)) {
    return false; // No error limit info yet, allow request
  }

  const now = Date.now();

  // Check if reset time has passed
  if (now >= errorLimitResetTime) {
    // Reset time has passed, clear the limits
    errorLimitRemaining = NaN;
    errorLimitResetTime = NaN;
    return false;
  }

  // Block if no errors remaining
  return errorLimitRemaining <= 0;
};

// Update error limit state from response headers
const updateErrorLimitState = (headers: RawAxiosResponseHeaders | AxiosResponseHeaders) => {
  const remaining = headers['x-esi-error-limit-remain'];
  const resetSeconds = headers['x-esi-error-limit-reset'];

  if (remaining !== undefined) {
    errorLimitRemaining = parseInt(remaining, 10);
  }

  if (resetSeconds !== undefined) {
    const resetSecondsInt = parseInt(resetSeconds, 10);
    errorLimitResetTime = Date.now() + resetSecondsInt * 1000;
  }
};

// 新限流头只打日志，不参与拦截逻辑
const logRateLimitHeaders = (headers: RawAxiosResponseHeaders | AxiosResponseHeaders) => {
  const remaining = headers['x-ratelimit-remaining'];
  if (remaining !== undefined) {
    log(`ESI rate limit remaining: ${remaining} (group ${headers['x-ratelimit-group'] ?? '?'})`);
  }
};

const isRateLimited = () => Date.now() < rateLimitedUntil;

const secondsUntilRateLimitReset = () =>
  Math.max(1, Math.ceil((rateLimitedUntil - Date.now()) / 1000));

axiosInstance.interceptors.request.use((config) => {
  // 429 之后在 Retry-After 到期前直接拒绝，不发请求
  if (isRateLimited()) {
    const retryAfterSeconds = secondsUntilRateLimitReset();
    return Promise.reject({
      __rateLimited: true,
      retryAfterSeconds,
      message: i18n.global.t('errors.esiRateLimited', { seconds: retryAfterSeconds }),
    });
  }

  // Check error limit before making any request
  if (shouldBlockRequest()) {
    const secondsUntilReset = Math.ceil((errorLimitResetTime - Date.now()) / 1000);
    return Promise.reject({
      __errorLimitExceeded: true,
      message: i18n.global.t('errors.esiErrorLimit', {
        remaining: errorLimitRemaining,
        seconds: secondsUntilReset,
      }),
      remainingErrors: errorLimitRemaining,
      retryAfterSeconds: secondsUntilReset,
    });
  }

  return config;
});

axiosInstance.interceptors.response.use(
  (response) => {
    // Update error limit state from all responses
    updateErrorLimitState(response.headers);
    logRateLimitHeaders(response.headers);
    return response;
  },
  (error) => {
    if (error?.__errorLimitExceeded || error?.__rateLimited) {
      return Promise.reject(error);
    }

    const response = error?.response;

    if (response?.status === 429) {
      const retryAfterHeader = response.headers?.['retry-after'];
      const retryAfter = parseInt(retryAfterHeader, 10);
      // 没有 Retry-After 时保守地等 60 秒
      rateLimitedRetryAfterSeconds = Number.isNaN(retryAfter) || retryAfter <= 0 ? 60 : retryAfter;
      rateLimitedUntil = Date.now() + rateLimitedRetryAfterSeconds * 1000;
      logRateLimitHeaders(response.headers);

      return Promise.reject({
        __rateLimited: true,
        retryAfterSeconds: rateLimitedRetryAfterSeconds,
        message: i18n.global.t('errors.esiRateLimited', {
          seconds: rateLimitedRetryAfterSeconds,
        }),
        originalError: error,
      });
    }

    // Update error limit state from error responses too
    if (response?.headers) {
      updateErrorLimitState(response.headers);
      logRateLimitHeaders(response.headers);
    }

    return Promise.reject(error);
  },
);

// Optional: Export functions to check current error limit state
export const getErrorLimitState = () => ({
  remaining: errorLimitRemaining,
  resetTime: errorLimitResetTime,
  resetInSeconds: errorLimitResetTime ? Math.ceil((errorLimitResetTime - Date.now()) / 1000) : null,
  isBlocked: shouldBlockRequest(),
});

// Optional: Export functions to check current rate limit state
export const getRateLimitState = () => ({
  isBlocked: isRateLimited(),
  retryAfterSeconds: isRateLimited() ? secondsUntilRateLimitReset() : 0,
  resetTime: rateLimitedUntil || null,
});

// Optional: Export function to manually reset error limit (for testing or manual intervention)
export const resetErrorLimit = () => {
  errorLimitRemaining = NaN;
  errorLimitResetTime = NaN;
  rateLimitedUntil = 0;
  rateLimitedRetryAfterSeconds = 0;
};
