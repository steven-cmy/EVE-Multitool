import { watch } from 'vue';
import { backendMeta, backendState, backendUrl } from '.';
import type { components } from './schema';

/**
 * LP 兑换数据（后端每天从 ESI 的 NPC 军团忠诚点商店拉一次）。只有后端提供，前端不直连 ESI。
 */
export type LpOffer = components['schemas']['LpOffer'];
export type LpOffers = components['schemas']['LpOffersResponse'];

const REQUEST_TIMEOUT_MS = 15_000;

/** 启动时的后端探测还没结束就先等它（直接打开物品页时） */
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    if (backendState.value !== 'checking') return resolve();
    const stop = watch(backendState, (state) => {
      if (state !== 'checking') {
        stop();
        resolve();
      }
    });
  });

const hasMarket = (): boolean =>
  backendState.value === 'online' &&
  (backendMeta.value?.modules.some((module) => module.id === 'market' && module.enabled) ?? false);

const get = async <T>(path: string): Promise<T> => {
  const response = await fetch(backendUrl(path), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
};

let typeIds: Promise<Set<number>> | undefined;

/**
 * 这个物品能不能用 LP 换到。物品清单整个会话只取一次；失败的请求不缓存。
 * 没有后端（或没开市场模块）时是 false；请求失败时抛错。
 */
export async function hasLpOffers(typeId: number): Promise<boolean> {
  await settled();
  if (!hasMarket()) return false;
  typeIds ??= get<components['schemas']['LpTypesResponse']>('/v1/market/lp/types')
    .then((body) => new Set(body.typeIds))
    .catch((error: unknown) => {
      typeIds = undefined;
      throw error;
    });
  return (await typeIds).has(typeId);
}

export const getLpOffers = (typeId: number): Promise<LpOffers> =>
  get<LpOffers>(`/v1/market/lp/offers?type_id=${typeId}`);

/** 测试用 */
export const resetLpCache = (): void => {
  typeIds = undefined;
};
