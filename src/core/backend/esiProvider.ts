import { backendUrl, isBackendOnline } from '.';

/**
 * 公共 ESI 缓存（后端 `/v1/esi`）的客户端：成本指数和批量名称。
 * 后端不在线、请求失败、返回异常时一律返回 `undefined`，由调用方走直连 ESI。
 */
const TIMEOUT_MS = 15_000;

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; headers?: { get(name: string): string | null }; json: () => Promise<unknown> }>;

const call = async (
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ data: unknown; expires?: number } | undefined> => {
  if (!isBackendOnline()) {
    return undefined;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl(path), {
      method: init.method ?? 'GET',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    if (!response.ok) {
      return undefined;
    }
    const expires = Date.parse(response.headers?.get('expires') ?? '');
    return { data: await response.json(), expires: Number.isFinite(expires) ? expires : undefined };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

/** 各星系成本指数的原始 ESI 数组和过期时间；后端取不到时为 `undefined` */
export async function backendIndustrySystems(
  fetchImpl?: FetchLike,
): Promise<{ rows: unknown[]; expires?: number } | undefined> {
  const result = await call('/v1/esi/industry/systems', {}, fetchImpl);
  return result && Array.isArray(result.data) ? { rows: result.data, expires: result.expires } : undefined;
}

export interface BackendNameRow {
  id: number;
  name: string;
  category: string;
}

/** 批量解析名称（后端会跳过不存在的 id）；后端取不到时为 `undefined` */
export async function backendNames(ids: number[], fetchImpl?: FetchLike): Promise<BackendNameRow[] | undefined> {
  const result = await call('/v1/esi/universe/names', { method: 'POST', body: ids }, fetchImpl);
  return result && Array.isArray(result.data) ? (result.data as BackendNameRow[]) : undefined;
}

/**
 * 后端在击杀入库时登记并补全的名称（`/v1/kills/names`）：角色、军团、联盟。
 * `known` 是库里有的，`unknown` 是没有的 id（调用方再走 ESI）；后端取不到时为 `undefined`。
 */
export async function backendKillNames(
  ids: number[],
  fetchImpl?: FetchLike,
): Promise<{ known: BackendNameRow[]; unknown: number[] } | undefined> {
  const result = await call('/v1/kills/names', { method: 'POST', body: { ids } }, fetchImpl);
  const data = result?.data as { names?: { id: number; name: string; kind: string }[]; unknown?: number[] } | undefined;
  if (!data || !Array.isArray(data.names) || !Array.isArray(data.unknown)) {
    return undefined;
  }
  return {
    known: data.names.map((row) => ({ id: row.id, name: row.name, category: row.kind })),
    unknown: data.unknown,
  };
}

/** 后端已见实体的名称前缀搜索（至少 2 个字符）；后端取不到或没有结果时为空数组 */
export async function backendNameSearch(
  query: string,
  kinds: ('character' | 'corporation' | 'alliance')[],
  limit = 8,
  fetchImpl?: FetchLike,
): Promise<string[]> {
  const text = query.trim();
  if ([...text].length < 2) {
    return [];
  }
  const lists = await Promise.all(
    kinds.map((kind) =>
      call(`/v1/kills/names/search?q=${encodeURIComponent(text)}&kind=${kind}&limit=${limit}`, {}, fetchImpl),
    ),
  );
  const names: string[] = [];
  for (const list of lists) {
    if (!Array.isArray(list?.data)) continue;
    for (const row of list.data as { name?: unknown }[]) {
      if (typeof row.name === 'string') names.push(row.name);
    }
  }
  return [...new Set(names)];
}
