import { db, type CachedHttpEntry } from '../db/db';
import { log } from '../http/log';
import { ESI_ROOT } from './constants';
import { esiFetch } from './rateLimit';
import type { EsiGet, GetParams, GetPath } from './types';

/**
 * 公开 ESI 接口的 GET：响应存进 `ESI` 表，刷新页面后仍可用。
 *
 * - `Expires` 之前直接用缓存，不发请求，也不受限流影响；
 * - 过期后带 `If-None-Match`，304 时沿用缓存数据并更新 `Expires`；
 * - 网络请求走 `esiFetch`（429 / 420 停发、令牌不足时放慢）。
 *
 * 见 https://developers.eveonline.com/docs/services/esi/best-practices/
 */

export interface EsiResult<T> {
  data: T;
  /** `X-Pages`，没有时为 1 */
  pages: number;
  /** `Expires` 对应的时刻（毫秒）；响应没带时为 `undefined` */
  expires?: number;
}

type Cached = CachedHttpEntry['response'][string];

/** 请求都不指定语言，ESI 按英文返回 */
const LANG = 'en';

const buildUrl = (path: string, params: { path?: object; query?: object }): string => {
  const values = (params.path ?? {}) as Record<string, string | number>;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params.query ?? {})) {
    if (value !== undefined) query.set(key, String(value));
  }
  const filled = path.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(String(values[name])),
  );
  return `${ESI_ROOT}${filled}${query.size ? `?${query}` : ''}`;
};

const headerOf = (cached: Cached | undefined, name: string): string | undefined => {
  const value = cached?.headers[name];
  return typeof value === 'string' ? value : undefined;
};

const expiresOf = (cached: Cached | undefined): number | undefined => {
  const time = Date.parse(headerOf(cached, 'expires') ?? '');
  return Number.isNaN(time) ? undefined : time;
};

const read = async (url: string): Promise<Cached | undefined> => {
  try {
    return (await db.ESI.get(url))?.response[LANG];
  } catch (error) {
    console.warn('Cache read failed:', error);
    return undefined;
  }
};

const write = async (url: string, cached: Cached): Promise<void> => {
  try {
    await db.ESI.put({ query: url, cachedAt: Date.now(), response: { [LANG]: cached } });
  } catch (error) {
    console.warn('Cache write failed:', error);
  }
};

const toResult = <T>(cached: Cached): EsiResult<T> => ({
  data: cached.data as T,
  pages: Number(headerOf(cached, 'x-pages')) || 1,
  expires: expiresOf(cached),
});

export async function esiGet<P extends GetPath>(
  path: P,
  params: GetParams<P>,
): Promise<EsiResult<EsiGet<P>>> {
  const url = buildUrl(path, params);
  const cached = await read(url);
  if (cached && (expiresOf(cached) ?? 0) > Date.now()) {
    log(`Cache HIT for ${url}`);
    return toResult(cached);
  }

  const etag = headerOf(cached, 'etag');
  const response = await esiFetch(url, etag ? { headers: { 'If-None-Match': etag } } : {});
  const headers = Object.fromEntries(response.headers.entries());

  let fresh: Cached;
  if (response.status === 304 && cached) {
    fresh = { data: cached.data, headers: { ...cached.headers, ...headers } };
  } else if (response.ok) {
    fresh = { data: await response.json(), headers };
  } else {
    throw new Error(`ESI ${path} failed: HTTP ${response.status}`);
  }
  await write(url, fresh);
  return toResult(fresh);
}
