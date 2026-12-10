import { sdeLimiter } from '../http/limit';
import type { SdeTable, SdeTableMap } from './types';

export const SDE_BASE = 'https://sde.evetech.net';

/** 允许整表下载的小表白名单（types 有 25MB，绝不能整表下载） */
export const SMALL_TABLES = [
  'categories',
  'groups',
  'marketGroups',
  'dogmaAttributes',
  'dogmaAttributeCategories',
  'dogmaUnits',
  'mapRegions',
  'typeMaterials',
  'compressibleTypes',
  'blueprints',
  'planetSchematics',
] as const;

export type SmallTable = (typeof SMALL_TABLES)[number];

export interface SdeClientOptions {
  tenant?: 'tranquility';
  /** 默认 'latest'；结构上支持指定具体 release */
  release?: string;
}

export interface SdeReleaseInfo {
  release: string;
  buildNumber: number;
  releaseDate: string;
}

export interface SdeClient {
  tenant: string;
  release: string;
  getRecord<T extends SdeTable>(table: T, id: number): Promise<SdeTableMap[T] | undefined>;
  getTable<T extends SmallTable>(table: T): Promise<SdeTableMap[T][]>;
  getReleaseInfo(): Promise<SdeReleaseInfo>;
}

/**
 * SDE over HTTP 客户端。
 *
 * 硬性要求（见方案 T4）：
 * - 不进 Dexie，完全依赖浏览器 HTTP 缓存。
 * - `fetch(url)` 只传 URL：不加任何自定义头。SDE 的 OPTIONS 预检返回 403，
 *   一旦加了自定义头（包括 If-None-Match）浏览器就会 Failed to fetch。
 * - 整表下载只允许 SMALL_TABLES 里的表。
 */
/** 429 / 503 时的退避间隔（Retry-After 没有对浏览器暴露，拿不到时按这里等） */
const SDE_RETRY_DELAYS_MS = [2_000, 8_000];

/** 限并发 + 退避重试；仍然只传 URL（见下面的硬性要求） */
const sdeFetch = (url: string): Promise<Response> =>
  sdeLimiter.run(async () => {
    let response = await fetch(url);
    for (const delay of SDE_RETRY_DELAYS_MS) {
      if (response.status !== 429 && response.status !== 503) {
        break;
      }
      const retryAfter = Number(response.headers?.get('retry-after'));
      await new Promise((resolve) =>
        setTimeout(resolve, retryAfter > 0 ? retryAfter * 1000 : delay),
      );
      response = await fetch(url);
    }
    return response;
  });

export function createSdeClient(opts: SdeClientOptions = {}): SdeClient {
  const tenant = opts.tenant ?? 'tranquility';
  const release = opts.release ?? 'latest';
  const base = `${SDE_BASE}/${tenant}/${release}`;

  // 内存去重：同一页面里同一个记录/表只请求一次
  const recordCache = new Map<string, Promise<unknown>>();
  const tableCache = new Map<string, Promise<unknown[]>>();

  const fetchJson = async (url: string) => {
    const response = await sdeFetch(url);
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`SDE request failed: ${url} -> HTTP ${response.status}`);
    }
    return (await response.json()) as unknown;
  };

  async function getRecord<T extends SdeTable>(table: T, id: number): Promise<SdeTableMap[T] | undefined> {
    const key = `${table}/${id}`;
    const existing = recordCache.get(key);
    if (existing) {
      return existing as Promise<SdeTableMap[T] | undefined>;
    }

    const promise = fetchJson(`${base}/${table}/${id}.json`) as Promise<SdeTableMap[T] | undefined>;
    recordCache.set(key, promise);
    try {
      return await promise;
    } catch (error) {
      // 失败的 Promise 必须从缓存里删掉，否则以后永远拿到失败结果
      recordCache.delete(key);
      throw error;
    }
  }

  async function getTable<T extends SmallTable>(table: T): Promise<SdeTableMap[T][]> {
    const existing = tableCache.get(table);
    if (existing) {
      return existing as Promise<SdeTableMap[T][]>;
    }

    const url = `${base}/${table}.jsonl`;
    const promise = (async () => {
      const response = await sdeFetch(url);
      if (!response.ok) {
        throw new Error(`SDE request failed: ${url} -> HTTP ${response.status}`);
      }
      const text = await response.text();
      return text
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as SdeTableMap[T]);
    })();

    tableCache.set(table, promise as Promise<unknown[]>);
    try {
      return await promise;
    } catch (error) {
      tableCache.delete(table);
      throw error;
    }
  }

  async function getReleaseInfo(): Promise<SdeReleaseInfo> {
    const data = (await fetchJson(`${base}/`)) as SdeReleaseInfo | undefined;
    if (!data) {
      throw new Error(`SDE release info missing: ${base}/`);
    }
    return {
      release: data.release,
      buildNumber: data.buildNumber,
      releaseDate: data.releaseDate,
    };
  }

  return { tenant, release, getRecord, getTable, getReleaseInfo };
}
