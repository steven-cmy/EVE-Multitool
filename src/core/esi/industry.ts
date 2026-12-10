import { COMPAT_DATE, industryApi } from './client';
import { backendIndustrySystems } from '@/core/backend/esiProvider';

/**
 * `GET /industry/systems`（无需登录，但限流很严：industry 组 150/15 分钟）。
 *
 * 整个表一次请求，按响应 `expires` 在模块内存里缓存；**绝不能按星系逐个请求**。
 */

export type SystemCostIndices = Record<string, number>;

interface EsiIndustrySystem {
  solar_system_id: number;
  cost_indices: { activity: string; cost_index: number }[];
}

interface CacheEntry {
  expires: number;
  data: Map<number, SystemCostIndices>;
}

let cache: CacheEntry | undefined;
let inflight: Promise<Map<number, SystemCostIndices>> | undefined;

const parseExpires = (headers: Record<string, string | undefined>): number => {
  const parsed = new Date(headers['expires'] ?? headers['Expires'] ?? '').getTime();
  return Number.isFinite(parsed) ? parsed : Date.now() + 60 * 60_000;
};

export async function fetchIndustrySystems(): Promise<Map<number, SystemCostIndices>> {
  if (cache && cache.expires > Date.now()) {
    return cache.data;
  }
  if (inflight) {
    return inflight;
  }

  inflight = (async () => {
    const viaBackend = await backendIndustrySystems();
    let rows: EsiIndustrySystem[];
    let expires: number;
    if (viaBackend) {
      rows = viaBackend.rows as EsiIndustrySystem[];
      expires = viaBackend.expires ?? Date.now() + 60 * 60_000;
    } else {
      const response = await industryApi.getIndustrySystems(COMPAT_DATE);
      rows = response.data as unknown as EsiIndustrySystem[];
      expires = parseExpires(response.headers as Record<string, string | undefined>);
    }
    const data = new Map<number, SystemCostIndices>();

    for (const row of rows) {
      const costs: SystemCostIndices = {};
      for (const entry of row.cost_indices ?? []) {
        costs[entry.activity] = entry.cost_index;
      }
      data.set(row.solar_system_id, costs);
    }

    cache = { expires, data };
    return data;
  })().finally(() => {
    inflight = undefined;
  });

  return inflight;
}
