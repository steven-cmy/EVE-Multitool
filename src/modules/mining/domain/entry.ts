import type { RouteLocationRaw } from 'vue-router';
import { ASTEROID_CATEGORY_ID, kindOfAsteroidGroup } from '@/modules/reprocess/domain/catalog';

export const GAS_CLOUD_GROUP_ID = 711;

export type MiningEntryKind = 'ore' | 'ice' | 'moon' | 'gas';

/**
 * 物品详情页“采矿”入口：哪些物品属于采矿工具（小行星分类的矿 / 冰 / 月矿，以及气云组），
 * 以及落在哪个页签。不属于的返回 undefined，详情页就不显示入口。
 */
export function miningEntryKind(categoryID: number | undefined, groupID: number): MiningEntryKind | undefined {
  if (groupID === GAS_CLOUD_GROUP_ID) return 'gas';
  if (categoryID === ASTEROID_CATEGORY_ID) return kindOfAsteroidGroup(groupID);
  return undefined;
}

export const miningEntryLocation = (kind: MiningEntryKind, typeID: number): RouteLocationRaw => ({
  name: 'mining',
  query: { mode: kind, type: String(typeID) },
});
