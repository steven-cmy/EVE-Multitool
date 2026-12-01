/**
 * 全宇宙市场的物品。PLEX 不分星域：订单和历史只在专用星域 19000001（SDE 名称 GPMR-01）里，
 * 普通星域（包括 The Forge）查 PLEX 返回空列表。仍然用普通的 `/markets/{region}/orders`
 * 与 `/history` 接口。（2026-11-30 用 ESI 实际数据核对，`/markets/19000001/types` 只有 PLEX。）
 */
import type { MarketLocation } from './source';

export const PLEX_TYPE_ID = 44992;
export const GLOBAL_PLEX_REGION_ID = 19000001;

export const isGlobalMarketType = (typeId: number): boolean => typeId === PLEX_TYPE_ID;

/** 这个物品实际要查的星域 */
export const marketRegionFor = (regionId: number, typeId: number): number =>
  isGlobalMarketType(typeId) ? GLOBAL_PLEX_REGION_ID : regionId;

/** 这个物品实际要查的地点：全宇宙市场不按空间站过滤 */
export const marketLocationFor = (location: MarketLocation, typeId: number): MarketLocation =>
  isGlobalMarketType(typeId) ? { regionId: GLOBAL_PLEX_REGION_ID } : location;
