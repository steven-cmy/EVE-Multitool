import { type AxiosResponseHeaders, type RawAxiosResponseHeaders } from 'axios';
import { createCachedAxios } from '../cachedAxios';

export const axiosInstance = createCachedAxios({
  table: 'ESI',
  freshness: 'expires',
  langAware: true,
  etag: true,
  logErrors: false,
});

// ESI Error Limit state
let errorLimitRemaining: number = NaN;
let errorLimitResetTime: number = NaN;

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

axiosInstance.interceptors.request.use((config) => {
  // Check error limit before making any request
  if (shouldBlockRequest()) {
    const secondsUntilReset = Math.ceil((errorLimitResetTime - Date.now()) / 1000);
    return Promise.reject({
      __errorLimitExceeded: true,
      message: `ESI error limit exceeded. ${errorLimitRemaining} errors remaining. Retry in ${secondsUntilReset} seconds.`,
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
    return response;
  },
  (error) => {
    if (error?.__errorLimitExceeded) {
      return Promise.reject(error);
    }

    // Update error limit state from error responses too
    if (error?.response?.headers) {
      updateErrorLimitState(error.response.headers);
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

// Optional: Export function to manually reset error limit (for testing or manual intervention)
export const resetErrorLimit = () => {
  errorLimitRemaining = NaN;
  errorLimitResetTime = NaN;
};
