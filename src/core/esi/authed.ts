import { db, type CharHttpEntry } from '../db/db';
import { log } from '../http/log';
import { useTokenStore } from '@/core/sso/TokenStore';
import { ESI_BASE, TENANT } from './constants';
import { esiFetch } from './rateLimit';

/**
 * 需要授权的 ESI 请求层（角色数据读取都走这里，不要在别处直接 fetch 带 token 的请求）。
 *
 * - Bearer 自动注入；token 快过期时先刷新（TokenStore），收到 401 再强刷一次重试。
 * - 请求前先检查角色已授权的 scope；缺 scope 不发请求，直接报 `missingScope`（界面提示“授权此功能”）。
 * - 限流：底层是 `esiFetch`（读 X-Ratelimit-* / 错误限额头，429/420 停发并按 Retry-After 退避）。
 * - 缓存：只缓存单次 GET（`esiAuthedGet`），遵守 `Expires`，过期后带 `If-None-Match`，304 复用；
 *   缓存放在按角色隔离的 `ESIChar` 表，退出即清。分页读取（`esiAuthedPages`）不缓存原始响应，
 *   由调用方整理后落库（避免资产这类大响应存两份）。
 * - GET 的 5xx 有限重试（指数退避），网络错误和各类失败都抛 `EsiRequestError`，不吞错。
 * - 写请求（`esiAuthedSend`）遇到 5xx 或断网不重试：服务器可能已经执行，重发会重复写入。
 * - 相同请求并发去重，同时在途的请求数有上限。
 */

export type EsiErrorKind =
  | 'unauthorized' // 需要（重新）登录
  | 'missingScope' // 角色没有授权这个功能
  | 'rateLimited' // 被限流，稍后再试（retryAfterSeconds）
  | 'notFound'
  | 'server' // 5xx，重试后仍失败
  | 'network' // 断网 / CORS / 连接失败
  | 'http'; // 其他状态码

/** 登录失效或缺权限：要重新授权，重试没有用 */
export const isAuthError = (kind: string | undefined) => kind === 'unauthorized' || kind === 'missingScope';

export class EsiRequestError extends Error {
  constructor(
    readonly kind: EsiErrorKind,
    message: string,
    readonly details: {
      status?: number;
      scope?: string;
      retryAfterSeconds?: number;
      /** 写请求被拒绝时 ESI 给的原因（英文原文） */
      reason?: string;
    } = {},
  ) {
    super(message);
    this.name = 'EsiRequestError';
  }
  get status() {
    return this.details.status;
  }
  get scope() {
    return this.details.scope;
  }
  get retryAfterSeconds() {
    return this.details.retryAfterSeconds;
  }
  get reason() {
    return this.details.reason;
  }
}

export const isEsiRequestError = (error: unknown): error is EsiRequestError =>
  error instanceof EsiRequestError;

export interface AuthedRequest {
  characterId: number;
  /** 这个接口需要的 scope */
  scope: string;
  params?: Record<string, string | number>;
}

export const MAX_CONCURRENT = 4;
export const MAX_SERVER_RETRIES = 2;
/** 5xx 重试的基础等待（毫秒，指数退避）；导出对象是为了让测试把它调小 */
export const retryConfig = { baseMs: 500 };
/** 超过这个页数说明响应异常（每页 1000 条），不要继续翻 */
export const MAX_PAGES = 100;
const RETRYABLE = new Set([500, 502, 503, 504]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------- 并发上限 ----------
let running = 0;
const waiting: (() => void)[] = [];
const acquire = async () => {
  if (running >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running++;
};
const release = () => {
  running--;
  waiting.shift()?.();
};

// ---------- 去重 ----------
const inflight = new Map<string, Promise<unknown>>();

const buildUrl = (path: string, params: Record<string, string | number> = {}) => {
  const query = new URLSearchParams({ datasource: TENANT });
  for (const [key, value] of Object.entries(params)) {
    query.set(key, String(value));
  }
  return `${ESI_BASE}${path}?${query.toString()}`;
};

/** 把 esiFetch 抛出的限流对象 / 网络异常统一成 EsiRequestError */
const normalizeThrown = (error: unknown): EsiRequestError => {
  if (isEsiRequestError(error)) {
    return error;
  }
  const limited = error as { __rateLimited?: true; __errorLimitExceeded?: true; retryAfterSeconds?: number; message?: string };
  if (limited?.__rateLimited || limited?.__errorLimitExceeded) {
    return new EsiRequestError('rateLimited', limited.message ?? 'ESI rate limited', {
      retryAfterSeconds: limited.retryAfterSeconds,
    });
  }
  return new EsiRequestError('network', (error as Error)?.message ?? 'network error');
};

interface RawResult {
  data: unknown;
  pages?: number;
  etag?: string;
  expiresAt: number;
  notModified: boolean;
}

const parseExpires = (value: string | null) => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? 0 : time;
};

interface WriteInit {
  method: 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
}

/** ESI 的错误说明（`{ error: '…' }`）；没有时为空 */
const errorTextOf = async (response: Response): Promise<string> => {
  const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
  return typeof body?.error === 'string' ? body.error.slice(0, 200) : '';
};

/** 发一次带授权的请求：处理 401 刷新重试、403、5xx 重试（只限 GET）、限流 */
async function requestOnce(
  url: string,
  request: AuthedRequest,
  etag: string | undefined,
  write?: WriteInit,
): Promise<RawResult> {
  const tokens = useTokenStore();
  if (!tokens.hasScope(request.characterId, request.scope)) {
    throw new EsiRequestError('missingScope', `Missing scope ${request.scope}`, {
      scope: request.scope,
    });
  }

  let refreshed = false;
  let serverFailures = 0;
  for (;;) {
    const token = await tokens.getValidAccessToken(request.characterId);
    if (!token) {
      throw new EsiRequestError('unauthorized', 'Login required', { status: 401 });
    }

    const started = Date.now();
    let response: Response;
    try {
      response = await esiFetch(url, {
        ...(write ? { method: write.method } : {}),
        ...(write?.body !== undefined ? { body: JSON.stringify(write.body) } : {}),
        headers: {
          Authorization: `Bearer ${token}`,
          ...(etag ? { 'If-None-Match': etag } : {}),
          ...(write?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch (error) {
      throw normalizeThrown(error);
    }
    log(`ESI ${response.status} ${url} ${Date.now() - started}ms`);

    if (response.status === 304) {
      return {
        data: undefined,
        etag,
        expiresAt: parseExpires(response.headers.get('expires')),
        notModified: true,
      };
    }
    if (response.ok) {
      return {
        data: response.status === 204 ? undefined : await response.json(),
        pages: Number(response.headers.get('x-pages')) || undefined,
        etag: response.headers.get('etag') ?? undefined,
        expiresAt: parseExpires(response.headers.get('expires')),
        notModified: false,
      };
    }

    if (response.status === 401) {
      if (!refreshed) {
        refreshed = true;
        if (await tokens.forceRefresh(request.characterId)) {
          continue;
        }
      }
      throw new EsiRequestError('unauthorized', 'Login required', { status: 401 });
    }
    const reason = (write && (await errorTextOf(response))) || undefined;
    if (response.status === 403) {
      throw new EsiRequestError('missingScope', `Forbidden (scope ${request.scope})`, {
        status: 403,
        scope: request.scope,
        reason,
      });
    }
    if (response.status === 404) {
      throw new EsiRequestError('notFound', 'Not found', { status: 404, reason });
    }
    if (RETRYABLE.has(response.status)) {
      if (!write && serverFailures < MAX_SERVER_RETRIES) {
        await sleep(retryConfig.baseMs * 3 ** serverFailures);
        serverFailures++;
        continue;
      }
      throw new EsiRequestError('server', `ESI server error ${response.status}`, {
        status: response.status,
        reason,
      });
    }
    throw new EsiRequestError(
      'http',
      `ESI request failed: HTTP ${response.status}${reason ? ` ${reason}` : ''}`,
      { status: response.status, reason },
    );
  }
}

const limited = async <T>(task: () => Promise<T>): Promise<T> => {
  await acquire();
  try {
    return await task();
  } finally {
    release();
  }
};

export interface AuthedResult<T> {
  data: T;
  pages?: number;
  /** 命中本机缓存（含 304）而没有下载新数据 */
  fromCache: boolean;
}

/** 单次 GET：遵守 Expires / ETag，按角色隔离缓存，相同请求并发去重 */
export function esiAuthedGet<T>(path: string, request: AuthedRequest): Promise<AuthedResult<T>> {
  const url = buildUrl(path, request.params);
  const key = `${request.characterId}|${url}`;
  const existing = inflight.get(key);
  if (existing) {
    return existing as Promise<AuthedResult<T>>;
  }
  const promise = (async (): Promise<AuthedResult<T>> => {
    let cached: CharHttpEntry | undefined;
    try {
      cached = await db.ESIChar.get(key);
    } catch (error) {
      console.warn('Character cache read failed:', (error as Error)?.message);
    }
    if (cached && cached.expiresAt > Date.now()) {
      return { data: cached.data as T, pages: cached.pages, fromCache: true };
    }

    const result = await limited(() => requestOnce(url, request, cached?.etag));
    const entry: CharHttpEntry = result.notModified
      ? { ...cached!, cachedAt: Date.now(), expiresAt: result.expiresAt }
      : {
          query: key,
          characterId: request.characterId,
          cachedAt: Date.now(),
          expiresAt: result.expiresAt,
          etag: result.etag,
          pages: result.pages,
          data: result.data,
        };
    if (result.notModified && !cached) {
      throw new EsiRequestError('http', 'Unexpected 304 without cache', { status: 304 });
    }
    try {
      await db.ESIChar.put(entry);
    } catch (error) {
      console.warn('Character cache write failed:', (error as Error)?.message);
    }
    return { data: entry.data as T, pages: entry.pages, fromCache: result.notModified };
  })().finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

/** 带授权的写请求；只有确定没有执行时（401）才会重发 */
export async function esiAuthedSend<T>(
  method: WriteInit['method'],
  path: string,
  request: AuthedRequest,
  body?: unknown,
): Promise<T> {
  const url = buildUrl(path, request.params);
  return (await limited(() => requestOnce(url, request, undefined, { method, body }))).data as T;
}

/**
 * 写入成功后同步改本机缓存的 GET 响应：ESI 在 `Expires` 之前仍返回旧数据，也不该提前重读。
 * 去掉 ETag，过期后完整重读一次，避免 304 沿用本机改过的数据。
 */
export async function patchAuthedCache<T>(
  path: string,
  characterId: number,
  update: (data: T) => T,
): Promise<void> {
  try {
    const cached = await db.ESIChar.get(`${characterId}|${buildUrl(path)}`);
    if (cached) {
      await db.ESIChar.put({ ...cached, etag: undefined, data: update(cached.data as T) });
    }
  } catch (error) {
    console.warn('Character cache write failed:', (error as Error)?.message);
  }
}

/**
 * 按 `X-Pages` 顺序读完所有页（不缓存原始响应）。
 * 翻页期间 ESI 刷新缓存时条目可能在页间移动，所以按 `keyOf` 去重。
 */
export async function esiAuthedPages<T>(
  path: string,
  request: AuthedRequest,
  keyOf: (row: T) => string | number,
): Promise<T[]> {
  const rows = new Map<string | number, T>();
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const url = buildUrl(path, { ...request.params, page });
    const result = await limited(() => requestOnce(url, request, undefined));
    if (page === 1) {
      pages = result.pages ?? 1;
      if (pages > MAX_PAGES) {
        throw new EsiRequestError('http', `ESI ${path} returned ${pages} pages; refusing to fetch all`);
      }
    }
    for (const row of result.data as T[]) {
      rows.set(keyOf(row), row);
    }
  }
  return [...rows.values()];
}
