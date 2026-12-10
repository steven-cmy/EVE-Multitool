import { backendBase } from '../backend';
import { backendSdeRecord, backendSdeTable } from '../backend/sdeProvider';
import { SDE_FALLBACK_GAP_MS, sdeFallbackLimiter, sdeLimiter } from '../http/limit';
import { countSdeRequest } from './stats';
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

let nextFallbackAt = 0;

/**
 * 直连 CCP。配了后端（说明后端没应答才会走到这里）时先过回退限频，
 * 没配后端时和以前一样只受 sdeLimiter 限制。
 */
const directFetch = (url: string, table: string): Promise<Response> => {
  if (!backendBase()) {
    countSdeRequest(table, 'direct');
    return sdeFetch(url);
  }
  return sdeFallbackLimiter.run(async () => {
    const wait = nextFallbackAt - Date.now();
    nextFallbackAt = Math.max(nextFallbackAt, Date.now()) + SDE_FALLBACK_GAP_MS;
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    countSdeRequest(table, 'fallback');
    return sdeFetch(url);
  });
};

export function createSdeClient(opts: SdeClientOptions = {}): SdeClient {
  const tenant = opts.tenant ?? 'tranquility';
  const release = opts.release ?? 'latest';
  const base = `${SDE_BASE}/${tenant}/${release}`;

  // 内存去重：同一页面里同一个记录/表只请求一次
  const recordCache = new Map<string, Promise<unknown>>();
  const tableCache = new Map<string, Promise<unknown[]>>();

  const fetchJson = async (url: string, table = 'release') => {
    const response = await directFetch(url, table);
    if (response.status === 404) {
      return undefined;
    }
    if (!response.ok) {
      throw new Error(`SDE request failed: ${url} -> HTTP ${response.status}`);
    }
    return (await response.json()) as unknown;
  };

  /** 优先问后端；后端没应答才直连 CCP（限频）。只有 latest 走后端，指定 release 时直连 */
  const fetchRecord = async (table: SdeTable, id: number): Promise<unknown> => {
    if (release === 'latest') {
      const result = await backendSdeRecord(table, id);
      if (result) {
        countSdeRequest(table, 'backend');
        return result.status === 'ok' ? result.data : undefined;
      }
    }
    return fetchJson(`${base}/${table}/${id}.json`, table);
  };

  async function getRecord<T extends SdeTable>(table: T, id: number): Promise<SdeTableMap[T] | undefined> {
    const key = `${table}/${id}`;
    const existing = recordCache.get(key);
    if (existing) {
      return existing as Promise<SdeTableMap[T] | undefined>;
    }

    const promise = fetchRecord(table, id) as Promise<SdeTableMap[T] | undefined>;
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
      let text = release === 'latest' ? await backendSdeTable(table) : undefined;
      if (text !== undefined) {
        countSdeRequest(table, 'backend');
      } else {
        const response = await directFetch(url, table);
        if (!response.ok) {
          throw new Error(`SDE request failed: ${url} -> HTTP ${response.status}`);
        }
        text = await response.text();
      }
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
