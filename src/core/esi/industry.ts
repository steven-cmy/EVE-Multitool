import { esiGet } from './get';
import type { EsiGet } from './types';
import { backendIndustrySystems } from '@/core/backend/esiProvider';

/**
 * `GET /industry/systems`（无需登录，但限流很严：industry 组 150/15 分钟）。
 *
 * 整个表一次请求，按响应 `expires` 在模块内存里缓存；**绝不能按星系逐个请求**。
 */

export type SystemCostIndices = Record<string, number>;

type EsiIndustrySystem = EsiGet<'/industry/systems'>[number];

interface CacheEntry {
  expires: number;
  data: Map<number, SystemCostIndices>;
}

let cache: CacheEntry | undefined;
let inflight: Promise<Map<number, SystemCostIndices>> | undefined;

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
      const response = await esiGet('/industry/systems', {});
      rows = response.data;
      expires = response.expires ?? Date.now() + 60 * 60_000;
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
