import axios, {
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { type EntityTable } from 'dexie';
import { db, type CachedHttpEntry } from '../db/db';
import { log } from './log';

export type CacheTable = 'ESI';

export interface CachedAxiosOptions {
  /** 缓存写到哪张表 */
  table: CacheTable;
  /** `expires`：看响应头 `Expires`；`max-age`：看响应头 `Cache-Control` 的 max-age */
  freshness: 'expires' | 'max-age';
  /** 是否按 `Accept-Language` / `content-language` 分语言缓存（只有 ESI 为 true） */
  langAware: boolean;
  /** 是否发送 `If-None-Match` 并处理 304（只有 ESI 为 true） */
  etag: boolean;
  /** 失败时是否 `console.error`，默认 true；ESI 保持旧行为（不打日志） */
  logErrors?: boolean;
  /** 缓存没命中、马上要走网络时调用（限流检查/排队）；抛错则不发请求 */
  beforeNetwork?: (url: string) => Promise<void>;
  /** 只在收到网络响应时调用（含 304 和错误）；返回值非空时用它替换原错误 */
  onNetworkResponse?: (
    url: string,
    status: number,
    header: (name: string) => string | undefined,
    error?: unknown,
  ) => unknown;
}

const DEFAULT_LANG = 'default';

type CachedPayload = { data: unknown; headers: Record<string, unknown> };

/** GET 用 url + 查询参数，POST 用 url + JSON body（与旧实现一致） */
const getQuery = (config: InternalAxiosRequestConfig) => {
  if (config.method === 'get') {
    const params = new URLSearchParams(config.params ? config.params : {}).toString();
    return params ? `${config.url}?${params}` : `${config.url}`;
  } else if (config.method === 'post') {
    return `${config.url}?${JSON.stringify(config.data)}`;
  }
  return `${config.url}`;
};

const headerString = (headers: Record<string, unknown>, name: string) => {
  const value = headers[name];
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  return undefined;
};

const parseMaxAge = (headers: Record<string, unknown>) => {
  const cacheControl = headerString(headers, 'cache-control');
  const match = cacheControl ? /max-age=(\d+)/.exec(cacheControl) : null;
  return match?.[1] ? Number.parseInt(match[1], 10) : 0;
};

/**
 * 把原先重复的 axios 缓存拦截器合成一个工厂。
 *
 * 行为与旧的拦截器一致，只是参数化：
 * - 命中新鲜缓存 → request 拦截器 reject `{ __cached: true, ... }`，response 错误拦截器转成 200。
 * - `etag` 模式：有缓存但过期时发送 `If-None-Match`；没有缓存时**不发送**该头。
 * - 304 → 用缓存数据，并更新缓存里的 `expires`。
 */
export function createCachedAxios(opts: CachedAxiosOptions): AxiosInstance {
  const instance = axios.create();
  const table = db[opts.table] as EntityTable<CachedHttpEntry, 'query'>;
  const logErrors = opts.logErrors ?? true;

  const readEntry = async (query: string): Promise<CachedHttpEntry | null> => {
    try {
      return (await table.get(query)) ?? null;
    } catch (error) {
      console.warn('Cache read failed:', error);
      return null;
    }
  };

  const requestLang = (config: InternalAxiosRequestConfig) => {
    if (!opts.langAware) {
      return DEFAULT_LANG;
    }
    const value = config.headers?.get?.('Accept-Language');
    return typeof value === 'string' && value.length > 0 ? value : 'en';
  };

  const isFresh = (entry: CachedHttpEntry, payload: CachedPayload) => {
    if (opts.freshness === 'max-age') {
      const maxAge = parseMaxAge(payload.headers);
      return maxAge > 0 && entry.cachedAt + maxAge * 1000 > Date.now();
    }
    const expires = headerString(payload.headers, 'expires');
    if (!expires) {
      return false;
    }
    const expirationDate = new Date(expires);
    return !Number.isNaN(expirationDate.getTime()) && expirationDate > new Date();
  };

  const writeEntry = async (query: string, lang: string, payload: CachedPayload) => {
    const cachedAt = Date.now();
    try {
      const existing = await table.get(query);
      if (existing?.response) {
        log(`Updating cache for ${query} with language ${lang}`, payload);
        await table.update(query, {
          cachedAt,
          response: {
            ...existing.response,
            [lang]: payload,
          },
        });
        return;
      }

      log(`Creating new cache entry for ${query} with language ${lang}`, payload);
      await table.put({
        query,
        cachedAt,
        response: {
          [lang]: payload,
        },
      });
    } catch (error) {
      console.warn('Cache write failed:', error);
    }
  };

  instance.interceptors.request.use(async (config) => {
    const query = getQuery(config);
    const lang = requestLang(config);
    const entry = await readEntry(query);
    const payload = entry?.response?.[lang];

    if (entry && payload) {
      if (isFresh(entry, payload)) {
        log(`Cache HIT for ${query} in ${lang}!`, payload);
        return Promise.reject({
          __cached: true,
          data: payload.data,
          headers: payload.headers,
          config,
        });
      }

      const etag = opts.etag ? headerString(payload.headers, 'etag') : undefined;
      if (etag) {
        config.headers.set('If-None-Match', etag);
      }
      log(`Cache STALE for ${query} in ${lang}!`);
    } else {
      log(`Cache MISS for ${query} in ${lang}!`);
    }

    await opts.beforeNetwork?.(config.url ?? '');
    return config;
  });

  const notify = (response: AxiosResponse, error?: unknown) =>
    opts.onNetworkResponse?.(
      response.config.url ?? '',
      response.status,
      (name) => headerString(response.headers as Record<string, unknown>, name),
      error,
    );

  instance.interceptors.response.use(
    async (response) => {
      const query = getQuery(response.config);
      const headers = { ...response.headers } as Record<string, unknown>;
      notify(response);
      // 按**请求**语言分桶：浏览器自带的 Accept-Language 会让 content-language 与读缓存时的键不一致
      await writeEntry(query, requestLang(response.config), { data: response.data, headers });
      return response;
    },
    async (error) => {
      if (error?.__cached) {
        return Promise.resolve({
          status: 200,
          statusText: 'OK',
          data: error.data,
          headers: error.headers || {},
          config: error.config,
        });
      }

      const replacement = error?.response ? notify(error.response, error) : undefined;

      if (error?.response?.status === 304) {
        const response = error.response;
        const query = getQuery(response.config);
        const headers = { ...response.headers } as Record<string, unknown>;
        const lang = requestLang(response.config);
        const entry = await readEntry(query);
        const payload = entry?.response?.[lang];

        if (entry && payload) {
          const expires = headerString(headers, 'expires');
          if (expires) {
            try {
              await table.update(query, {
                cachedAt: Date.now(),
                response: {
                  ...entry.response,
                  [lang]: {
                    ...payload,
                    headers: {
                      ...payload.headers,
                      expires,
                    },
                  },
                },
              });
            } catch (updateError) {
              console.warn('Cache update failed:', updateError);
            }
          }

          log(`Cache HIT (304) for ${query} in ${lang}!`, payload);
          return Promise.resolve({
            data: payload.data,
            status: 200,
            statusText: 'OK',
            headers: {
              ...payload.headers,
              ...headers,
            },
            config: response.config,
          });
        }
      }

      if (logErrors) {
        console.error('Failed:', error?.response?.data || error?.message || error);
      }

      return Promise.reject(replacement ?? error);
    },
  );

  return instance;
}
