import type { SdeType } from '@/core/sde';

/** 有市场分组且已发布的物品才有市场数据 */
export const isMarketTradable = (type: SdeType | undefined): boolean =>
  Boolean(type?.marketGroupID) && type?.published === true;
