import { createCachedAxios } from '../http/cachedAxios';
import { ESI_USER_AGENT, recordEsiResponse, waitForEsiSlot } from './rateLimit';

/** 限流钩子只在真正走网络时触发，缓存命中不受限流影响 */
export const esiNetworkHooks = {
  beforeNetwork: waitForEsiSlot,
  onNetworkResponse: recordEsiResponse,
};

export const axiosInstance = createCachedAxios({
  table: 'ESI',
  freshness: 'expires',
  langAware: true,
  etag: true,
  logErrors: false,
  ...esiNetworkHooks,
});

// CCP 要求浏览器应用发送 X-User-Agent（Chrome 会丢弃 User-Agent 头）。
// 见 https://developers.eveonline.com/docs/services/esi/best-practices/
axiosInstance.defaults.headers.common['X-User-Agent'] = ESI_USER_AGENT;
