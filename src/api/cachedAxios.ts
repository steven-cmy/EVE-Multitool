import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { type EntityTable } from 'dexie';
import { db, type CachedHttpEntry } from './db';
import { log } from './log';

export type CacheTable = 'ESI' | 'Fuzzwork' | 'EVETycoon';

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
 * 把三份几乎相同的 axios 缓存拦截器合成一个工厂。
 *
 * 行为与旧的 `esi.ts` / `fuzzwork/base.ts` / `evetycoon/base.ts` 一致，只是参数化：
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

  const responseLang = (headers: Record<string, unknown>) => {
    if (!opts.langAware) {
      return DEFAULT_LANG;
    }
    return headerString(headers, 'content-language') ?? 'en';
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

    return config;
  });

  instance.interceptors.response.use(
    async (response) => {
      const query = getQuery(response.config);
      const headers = { ...response.headers } as Record<string, unknown>;
      await writeEntry(query, responseLang(headers), { data: response.data, headers });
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

      if (error?.response?.status === 304) {
        const response = error.response;
        const query = getQuery(response.config);
        const headers = { ...response.headers } as Record<string, unknown>;
        const lang = responseLang(headers);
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

      return Promise.reject(error);
    },
  );

  return instance;
}
