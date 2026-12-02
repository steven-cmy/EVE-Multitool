import { ESI_BASE, TENANT } from './constants';
import { esiFetch } from './rateLimit';

/**
 * 星系间最短路线（公开接口，不需要登录）。
 * 当前规范是 `POST /route/{origin}/{destination}`（旧的 GET 已移除），请求体可为空对象，
 * 返回 `{ route: number[] }`（含起点和终点；起点终点相同时只有一个元素；不可达时 404/空）。
 * 接口不缓存、限流组 routes；所以这里按「起点|终点」在内存里缓存，并限制同时在途的请求数。
 */

const MAX_CONCURRENT = 3;
const cache = new Map<string, Promise<number[] | undefined>>();
let running = 0;
const waiting: (() => void)[] = [];

const acquire = async () => {
  if (running >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
};
const release = () => {
  running--;
  waiting.shift()?.();
};

async function fetchRoute(origin: number, destination: number): Promise<number[] | undefined> {
  const url = `${ESI_BASE}/route/${origin}/${destination}?datasource=${TENANT}`;
  await acquire();
  try {
    const response = await esiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { route?: number[] };
    return Array.isArray(body.route) && body.route.length > 0 ? body.route : undefined;
  } finally {
    release();
  }
}

/** 取路线；失败（限流、网络、不可达）返回 undefined，且不缓存失败结果 */
export function getRoute(origin: number, destination: number): Promise<number[] | undefined> {
  if (origin === destination) return Promise.resolve([origin]);
  const key = `${origin}|${destination}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const promise = fetchRoute(origin, destination)
    .catch(() => undefined)
    .then((route) => {
      if (!route) cache.delete(key);
      return route;
    });
  cache.set(key, promise);
  return promise;
}

/** 测试用 */
export const resetRouteCache = (): void => cache.clear();
