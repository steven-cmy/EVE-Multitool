import { backendUrl, isBackendOnline } from '.';
import type { components } from './schema';

/**
 * 公开合同数据（后端从 EVE Ref 的公开合同快照里整理，每 30 分钟更新）：
 * 单品合同的挂价统计和挂单列表。只是补充数据，后端不在线或请求失败时一律当作没有，不抛错。
 */
export type ContractOrder = components['schemas']['ContractOrder'];
export type ContractPriceBasis = components['schemas']['Basis'];

/** 与后端 `MAX_PRICE_ITEMS` 一致 */
export const CONTRACT_CHUNK = 1000;
const REQUEST_TIMEOUT_MS = 15_000;

export interface ContractPriceRequest {
  typeId: number;
  /** 蓝图：true 副本、false 原版；不给是普通物品 */
  copy?: boolean;
  /** 副本流程数：返回的价格已乘上它 */
  runs?: number;
  me?: number;
  te?: number;
}

export interface ContractPrice {
  /** 样本数 */
  n: number;
  /** 最低价 */
  min: number;
  /** 第 25 百分位 */
  low: number;
  median: number;
  basis: ContractPriceBasis;
  /** 快照结束时间（毫秒） */
  snapshotAt: number;
}

/** 同一物品、版本、流程数、ME / TE 的请求共用一个键 */
export const contractKey = (request: ContractPriceRequest): string =>
  [request.typeId, request.copy ?? '', request.runs ?? '', request.me ?? '', request.te ?? ''].join(':');

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const call = async <T>(
  path: string,
  fetchImpl: FetchLike,
  body?: unknown,
): Promise<T | undefined> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(backendUrl(path), {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    return response.ok ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 批量取挂价：先按键去重，每 1000 个键一次请求；没有数据（样本不足）的键不在结果里。
 * 结果按 `contractKey` 索引。
 */
export async function getContractPrices(
  requests: ContractPriceRequest[],
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<Map<string, ContractPrice>> {
  const result = new Map<string, ContractPrice>();
  if (!isBackendOnline()) {
    return result;
  }
  const unique = new Map<string, ContractPriceRequest>();
  for (const request of requests) {
    unique.set(contractKey(request), request);
  }
  const list = [...unique];
  for (let start = 0; start < list.length; start += CONTRACT_CHUNK) {
    const chunk = list.slice(start, start + CONTRACT_CHUNK);
    const body = await call<components['schemas']['PricesResponse']>(
      '/v1/contracts/prices',
      fetchImpl,
      { items: chunk.map(([, request]) => request) },
    );
    for (const row of body?.rows ?? []) {
      const entry = chunk[row.index];
      if (entry) {
        result.set(entry[0], {
          n: row.n,
          min: row.min,
          low: row.low,
          median: row.median,
          basis: row.basis,
          snapshotAt: row.snapshotAt,
        });
      }
    }
  }
  return result;
}

export interface ContractOrders {
  /** 快照结束时间（毫秒） */
  snapshotAt: number;
  orders: ContractOrder[];
}

/** 一个物品当前的单品合同挂单；后端不在线、没有快照或请求失败时是空 */
export async function getContractOrders(
  typeId: number,
  regionId?: number,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<ContractOrders> {
  if (!isBackendOnline()) {
    return { snapshotAt: 0, orders: [] };
  }
  const query = `type_id=${typeId}${regionId === undefined ? '' : `&region_id=${regionId}`}`;
  const body = await call<components['schemas']['ContractOrdersResponse']>(
    `/v1/contracts/orders?${query}`,
    fetchImpl,
  );
  return { snapshotAt: body?.snapshotAt ?? 0, orders: body?.orders ?? [] };
}
