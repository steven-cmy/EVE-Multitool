/**
 * 自己提供的材料（行星开发、采矿等）：
 *  - 不当作零成本。默认按现在卖掉能拿到多少算，也可以自己填；真正要付的钱（海关税等）另外记；
 *  - 计划带着物品和数量去对应工具，工具算好每小时产多少、每个花多少，再带回来。
 */
import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import type { RefiningMix } from './refining';
import type { ResolvedPlan } from './resolve';
import { SUPPLY_TOOLS, type SelfSource, type SupplyTool } from './types';

/** 新标成自产的：按卖掉能拿多少算，产量还没填 */
/** 行星上采集不用付钱，海关税另外算 */
export const newSelfSource = (via?: SupplyTool): SelfSource => ({ unitCost: 0, perHour: 0, market: true, via, ...(via === 'pi' ? { spend: 0 } : {}) });

const amount = (value: unknown): number | undefined => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value !== '' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};

export function parseSelfSource(raw: unknown): SelfSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  return {
    unitCost: amount(v.unitCost) ?? 0,
    perHour: amount(v.perHour) ?? 0,
    market: v.market === true || undefined,
    via: SUPPLY_TOOLS.find((tool) => tool === v.via),
    spend: amount(v.spend),
    planets: amount(v.planets),
  };
}

/** 按卖掉的钱算的，填上现在的单价；没有价格时是 NaN，不当作 0 */
export const pricedSources = (sources: Readonly<Record<number, SelfSource>>, sellPrice: (typeID: number) => number | undefined): Record<number, SelfSource> =>
  Object.fromEntries(
    Object.entries(sources).map(([typeID, source]) => [typeID, source.market ? { ...source, unitCost: sellPrice(Number(typeID)) ?? Number.NaN } : source]),
  );

/** 自产材料一共按多少钱算进成本，和真正要付多少；有一种没算过花费，就不给合计 */
export function supplyTotals(plan: ResolvedPlan, refining?: RefiningMix): { value: number; spend: number | undefined } | undefined {
  let value = 0;
  let spend: number | undefined = 0;
  let any = false;
  for (const [typeID, quantity] of plan.leaves) {
    const self = plan.nodes.get(typeID)?.self;
    if (!self) continue;
    any = true;
    value += quantity * self.unitCost;
    const each = self.spend ?? (self.market ? undefined : self.unitCost);
    spend = spend === undefined || each === undefined ? undefined : spend + quantity * each;
  }
  // 自己采的矿不用付钱，精炼税另外算在材料里
  for (const ore of refining?.ores ?? []) {
    if (!ore.mined) continue;
    any = true;
    value += ore.cost;
  }
  return any ? { value, spend } : undefined;
}

// ---- 去工具，再带回来 ----

export interface SupplyRequest {
  typeID: number;
  need: number;
  /** 哪一份计划要的 */
  plan: string;
  /** 行星开发：计划里已经选了自己产的各级，没列出的是买 */
  make?: number[];
}
export interface SupplyOffer extends Pick<SelfSource, 'perHour' | 'spend' | 'planets'> {
  typeID: number;
  via: SupplyTool;
  /** 拿来精炼的矿，不是计划直接要的材料 */
  ore?: boolean;
  /** 从某份计划来的，回到那一份 */
  plan?: string;
  /** 行星开发：往下各级里自己产的和自己采的 */
  make?: number[];
}

const first = (value: unknown): string | undefined => (Array.isArray(value) ? first(value[0]) : typeof value === 'string' ? value : undefined);
const positive = (value: unknown): number | undefined => amount(first(value)) || undefined;
const typeOf = (value: unknown): number | undefined => {
  const parsed = positive(value);
  return parsed && Number.isInteger(parsed) ? parsed : undefined;
};

/** 没有这一项和一个都没选不一样 */
const idList = (value: unknown): number[] | undefined => {
  const text = first(value);
  return text === undefined ? undefined : [...new Set(text.split(',').flatMap((id) => typeOf(id) ?? []))];
};

/** 工具页地址里带的参数 */
export const supplyRequestQuery = ({ typeID, need, plan, make }: SupplyRequest): LocationQueryRaw => ({ target: String(typeID), need: String(Math.ceil(need)), plan, ...(make ? { make: make.join() } : {}) });

export function parseSupplyRequest(query: Record<string, unknown>): SupplyRequest | undefined {
  const typeID = typeOf(query.target);
  const need = positive(query.need);
  const plan = first(query.plan);
  return typeID && need && plan ? { typeID, need, plan, make: idList(query.make) } : undefined;
}

export const supplyOfferLocation = (offer: SupplyOffer): RouteLocationRaw => ({
  name: 'industry-plan',
  query: {
    supply: String(offer.typeID),
    via: offer.via,
    rate: String(offer.perHour),
    ...(offer.spend !== undefined && Number.isFinite(offer.spend) ? { spend: String(offer.spend) } : {}),
    ...(offer.planets ? { planets: String(offer.planets) } : {}),
    ...(offer.ore ? { ore: '1' } : {}),
    ...(offer.plan ? { plan: offer.plan } : {}),
    ...(offer.make ? { make: offer.make.join() } : {}),
  },
});

export function parseSupplyOffer(query: Record<string, unknown>): SupplyOffer | undefined {
  const typeID = typeOf(query.supply);
  const perHour = positive(query.rate);
  const via = SUPPLY_TOOLS.find((tool) => tool === first(query.via));
  if (!typeID || !perHour || !via) return undefined;
  return { typeID, perHour, via, spend: amount(first(query.spend)), planets: positive(query.planets), ore: first(query.ore) === '1' || undefined, plan: first(query.plan), make: idList(query.make) };
}
