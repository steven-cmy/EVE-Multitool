import type { RouteLocationRaw } from 'vue-router';

/** 行星资源（P0）与行星商品（P1–P4）的物品分类 */
export const PI_CATEGORY_IDS: readonly number[] = [42, 43];

export const isPiCategory = (categoryID: number | undefined): boolean =>
  categoryID !== undefined && PI_CATEGORY_IDS.includes(categoryID);

/** 详情页“行星开发”入口：P1–P4 跳到 /pi 并预选该产物；P0 没有可选的产物，只打开工具 */
export const piEntryLocation = (typeID: number, tier: number): RouteLocationRaw =>
  tier >= 1 ? { name: 'pi', query: { target: String(typeID) } } : { name: 'pi' };
