/**
 * 工业各工具共用的价格：手动价格优先，其次储存价格（这一侧选了储存价格时），最后是市场价。
 * 三处都没有的物品不进结果，由界面标出来，不当成 0。
 */
import type { MarketStats } from '@/core/capabilities/prices/stats';
import type { MarketLocation } from '@/core/capabilities/prices/source';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { priceOfStats } from './plan/pricing';
import type { PriceProfile, PriceSide } from './plan/types';

export type PriceTable = Readonly<Record<number, number>>;
/** contract：公开合同里的挂价，只用在图纸拷贝上 */
export type PriceOrigin = 'manual' | 'stored' | 'market' | 'contract';
export interface PricedItem {
  price: number;
  origin: PriceOrigin;
}

const usable = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

export function resolvePrices(
  ids: readonly number[],
  stats: ReadonlyMap<number, MarketStats>,
  side: Pick<PriceSide, 'side' | 'method' | 'source'>,
  manual: PriceTable = {},
  stored: PriceTable = {},
): Map<number, PricedItem> {
  const result = new Map<number, PricedItem>();
  for (const id of ids) {
    if (usable(manual[id])) {
      result.set(id, { price: manual[id], origin: 'manual' });
    } else if (side.source === 'stored' && usable(stored[id])) {
      result.set(id, { price: stored[id], origin: 'stored' });
    } else {
      const price = priceOfStats(stats.get(id), side);
      if (price !== undefined) result.set(id, { price, origin: 'market' });
    }
  }
  return result;
}

export const priceValues = (items: ReadonlyMap<number, PricedItem>): Map<number, number> =>
  new Map([...items].map(([id, item]) => [id, item.price]));

/** 没有价格的物品返回 NaN：用到它的合计跟着变成“—”，不会悄悄按 0 算 */
export const priceOrNaN = (prices: ReadonlyMap<number, number>, typeID: number): number => prices.get(typeID) ?? Number.NaN;

/** 校验存下来的价格表 */
export function parsePriceTable(raw: unknown): Record<number, number> {
  const table: Record<number, number> = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) {
      const id = Number(key);
      if (Number.isInteger(id) && id > 0 && usable(value)) table[id] = value;
    }
  }
  return table;
}

/** `1,234.56`、`1.234,56`、`5,20`、`5.2 ISK` 都能读；读不出或不大于 0 返回 undefined */
export function parsePriceNumber(text: string): number | undefined {
  let value = text.replace(/isk\.?$/i, '').replace(/[\s\u00a0\u202f'_]/g, '');
  if (!/^\d[\d.,]*$/.test(value)) return undefined;
  const comma = value.lastIndexOf(',');
  const dot = value.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    value = comma > dot ? value.replace(/\./g, '').replace(',', '.') : value.replace(/,/g, '');
  } else if (comma >= 0) {
    value = /^\d{1,3}(,\d{3})+$/.test(value) ? value.replace(/,/g, '') : value.replace(',', '.');
  } else if (value.indexOf('.') !== dot) {
    value = value.replace(/\./g, '');
  }
  const number = Number(value);
  return usable(number) ? number : undefined;
}

export interface PriceLine {
  ref: string | number;
  price: number;
  /** 原文，没认出名称时退还给用户改 */
  line: string;
}

/** 粘贴价格：每行一个“物品名称 价格”，名称也可以是物品 ID；从表格复制的行取最后一列当价格 */
export function parsePriceLines(text: string): { rows: PriceLine[]; skipped: string[] } {
  const rows: PriceLine[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = line.split('\t').map((cell) => cell.trim()).filter(Boolean);
    let name: string | undefined;
    let amount: string | undefined;
    if (cells.length > 1) {
      name = cells[0];
      amount = cells[cells.length - 1];
    } else {
      const match = /^(.*?\S)[\s:=]+(\d\S*)(?:\s*isk\.?)?$/i.exec(line);
      name = match?.[1];
      amount = match?.[2];
    }
    const price = amount === undefined ? undefined : parsePriceNumber(amount);
    if (!name || price === undefined) skipped.push(line);
    else rows.push({ ref: /^\d+$/.test(name) ? Number(name) : name, price, line });
  }
  return { rows, skipped };
}

// ---- 取价地点 ----

/** 下拉选项的值：交易中心、星系、星域 */
export const placeKey = (location: MarketLocation): string => {
  const hub = TRADE_HUBS.find((entry) => entry.regionId === location.regionId && entry.stationId === location.stationId);
  if (hub) return `h:${hub.key}`;
  if (location.systemId !== undefined) return `s:${location.systemId}:${location.regionId}`;
  return `r:${location.regionId}`;
};

export function placeLocation(key: string): MarketLocation | undefined {
  const [kind, a, b] = key.split(':');
  if (kind === 'h') {
    const hub = TRADE_HUBS.find((entry) => entry.key === a);
    return hub && { regionId: hub.regionId, stationId: hub.stationId };
  }
  const id = Number(a);
  if (kind === 's' && id > 0 && Number(b) > 0) return { regionId: Number(b), systemId: id };
  if (kind === 'r' && id > 0) return { regionId: id };
  return undefined;
}

const samePlace = (a: PriceSide, b: PriceSide) =>
  placeKey(a.location) === placeKey(b.location) && a.side === b.side && a.method === b.method;

/** 价格档案还是出厂的样子（没改过地点、口径，也没有手动价格） */
export const isUntouched = (profile: PriceProfile, initial: PriceProfile): boolean =>
  samePlace(profile.materials, initial.materials) &&
  samePlace(profile.products, initial.products) &&
  !profile.materials.source &&
  !profile.products.source &&
  Object.keys(profile.overrides).length === 0;
