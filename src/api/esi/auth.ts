import { createCachedAxios } from '../cachedAxios';
import { esiNetworkHooks } from './esi';
import { useTokenStore } from '@/stores/TokenStore';

/**
 * 需要授权的 ESI 请求专用实例。
 *
 * 刻意不把 Authorization 加到公共的 `axiosInstance` 上，否则公共数据的缓存会和角色数据
 * 混在一起。目前没有页面使用需要授权的接口，这里只把实例和拦截器准备好。
 *
 * 发现但未处理：缓存表仍然是 'ESI'，与匿名实例共用命名空间，将来接入授权接口前需要
 * 把需要授权的响应隔离到单独的表（或按 token 作用域分键），否则匿名请求可能命中私有缓存。
 */
export const authAxiosInstance = createCachedAxios({
  table: 'ESI',
  freshness: 'expires',
  langAware: true,
  etag: true,
  logErrors: false,
  ...esiNetworkHooks,
});

authAxiosInstance.interceptors.request.use(async (config) => {
  const token = await useTokenStore().getValidAccessToken();
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});
