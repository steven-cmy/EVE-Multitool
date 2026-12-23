/**
 * 生产地点（纯函数和存储格式）：选一个空间站或建筑，由它决定星系、建筑加成、税、改装件和材料从哪里算。
 *
 * 反应单独选：NPC 空间站和工程复合体都做不了反应，反应用的精炼厂也没有制造加成，一个地点管不了两类活动。
 * 设施税和改装件官方接口不提供，用户填过一次就按地点记住；所有内容按角色分开存，没登录时是单独一份。
 */
import { FACILITY_TAX_NPC_DEFAULT, STRUCTURE_TYPE_IDS, type StructureKind } from './constants';
import { REACTION_STRUCTURE_TYPE_IDS, type ReactionStructure } from './jobs/reaction/reaction';
import type { Stock } from './plan/library';

export type SiteFamily = 'engineering' | 'reaction';
export const SITE_FAMILIES: readonly SiteFamily[] = ['engineering', 'reaction'];

export interface ProductionSite {
  /** 空间站或建筑的 ID；自己指定“星系 + 建筑类型”时没有 */
  id?: number;
  name?: string;
  systemId: number;
  /** 建筑类型；NPC 空间站可以没有 */
  typeId?: number;
}

/** 用户在某个地点手填过的值；没填过的缺席 */
export interface SiteManual {
  taxPercent?: number;
  /** 改装件 typeID，制造、图纸类、反应的都在这里 */
  rigs?: number[];
}

export type StockScope = 'site' | 'all';

/** 一个角色（或未登录）的全部设置 */
export interface SiteOwner {
  sites: Record<SiteFamily, ProductionSite>;
  manual: Record<string, SiteManual>;
  stockScope: StockScope;
}

/** 一座建筑最多装几个改装件（SDE 属性 1137） */
export const MAX_SITE_RIGS = 3;
export const DEFAULT_TAX_PERCENT = FACILITY_TAX_NPC_DEFAULT * 100;

/** 玩家建筑的 ID 从这里开始，更小的是 NPC 空间站 */
const STRUCTURE_ID_MIN = 1_000_000_000_000;
/** 玩家建筑才能装改装件、由主人定税；自己指定时有建筑类型的就是玩家建筑 */
export const isPlayerSite = (site: ProductionSite) =>
  site.id === undefined ? site.typeId !== undefined : site.id >= STRUCTURE_ID_MIN;
export const siteKey = (site: ProductionSite) => (site.id === undefined ? `${site.systemId}:${site.typeId ?? 'npc'}` : String(site.id));

/** 自己指定地点时能选的建筑：工程复合体、精炼厂、堡垒（后两类没有制造加成，但能装工程改装件） */
export const CUSTOM_STRUCTURES: Record<SiteFamily, readonly number[]> = {
  engineering: [35825, 35826, 35827, 35835, 35836, 35832, 35833, 35834],
  reaction: [35835, 35836],
};

const keyOf = <K extends string>(table: Record<K, number | null>, typeId: number | undefined): K | undefined =>
  (Object.keys(table) as K[]).find((key) => table[key] !== null && table[key] === typeId);

/** 工程复合体有加成；NPC 空间站和其他建筑都没有，按 npc 计算 */
export const engineeringKind = (typeId: number | undefined): StructureKind => keyOf(STRUCTURE_TYPE_IDS, typeId) ?? 'npc';
/** 不是精炼厂就做不了反应 */
export const reactionKind = (typeId: number | undefined): ReactionStructure | undefined =>
  keyOf(REACTION_STRUCTURE_TYPE_IDS, typeId);

export const siteSupports = (family: SiteFamily, site: ProductionSite) =>
  family === 'engineering' || (isPlayerSite(site) && reactionKind(site.typeId) !== undefined);

const int = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : undefined);

const parseSite = (raw: unknown): ProductionSite | undefined => {
  const p = (raw ?? {}) as Record<string, unknown>;
  const systemId = int(p.systemId);
  if (!systemId) return undefined;
  return { id: int(p.id), name: typeof p.name === 'string' ? p.name : undefined, systemId, typeId: int(p.typeId) };
};

const parseManual = (raw: unknown): SiteManual => {
  const m = (raw ?? {}) as Record<string, unknown>;
  const out: SiteManual = {};
  if (typeof m.taxPercent === 'number' && m.taxPercent >= 0 && m.taxPercent <= 100) out.taxPercent = m.taxPercent;
  if (Array.isArray(m.rigs)) out.rigs = [...new Set(m.rigs.flatMap((id) => int(id) ?? []))].slice(0, MAX_SITE_RIGS);
  return out;
};

export const parseOwner = (raw: unknown, fallback: SiteOwner): SiteOwner => {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawSites = (p.sites && typeof p.sites === 'object' ? p.sites : {}) as Record<string, unknown>;
  const siteOf = (family: SiteFamily) => {
    const site = parseSite(rawSites[family]);
    return site && siteSupports(family, site) ? site : { ...fallback.sites[family] };
  };
  return {
    sites: { engineering: siteOf('engineering'), reaction: siteOf('reaction') },
    manual: Object.fromEntries(
      Object.entries(p.manual && typeof p.manual === 'object' ? p.manual : fallback.manual).map(([key, value]) => [key, parseManual(value)]),
    ),
    stockScope: p.stockScope === 'all' ? 'all' : 'site',
  };
};

interface LegacySetup {
  structure: string;
  systemId: number;
  taxPercent: number;
  rigs: readonly number[];
}

/** 还没有生产地点时，从原来各自的设施设置带过来，用户不用重填 */
export function ownerFromSetups(industry: LegacySetup, reaction: LegacySetup): SiteOwner {
  const manual: SiteOwner['manual'] = {};
  const siteFrom = (setup: LegacySetup, typeId: number | undefined, defaultTax: number): ProductionSite => {
    const site = { systemId: setup.systemId, typeId };
    const values: SiteManual = {};
    if (setup.taxPercent !== defaultTax) values.taxPercent = setup.taxPercent;
    if (setup.rigs.length > 0) values.rigs = [...setup.rigs];
    if (Object.keys(values).length > 0) manual[siteKey(site)] = values;
    return site;
  };
  return {
    sites: {
      engineering: siteFrom(industry, STRUCTURE_TYPE_IDS[industry.structure as StructureKind] ?? undefined, DEFAULT_TAX_PERCENT),
      reaction: siteFrom(reaction, REACTION_STRUCTURE_TYPE_IDS[reaction.structure as ReactionStructure], 2.5),
    },
    manual,
    stockScope: 'site',
  };
}

export interface StockRow {
  item_id: number;
  type_id: number;
  quantity: number;
  location_id: number;
  location_flag: string;
  is_singleton: boolean;
}

/** 个人机库里的东西，以及机库里货柜中的东西（锁定或未锁定）；舰船货舱、交付区等用的是别的标志 */
const IN_HANGAR = 'Hangar';
const IN_CONTAINER = new Set(['Unlocked', 'Locked']);

/** 有个人机库物品的地点 → 直接放在机库里的物品条数 */
export function hangarLocations(rows: readonly StockRow[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (row.location_flag === IN_HANGAR) counts.set(row.location_id, (counts.get(row.location_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * 能拿来开工的材料：机库和机库里的货柜，不含舰船货舱。
 * 组装过的物品（is_singleton，例如组装好的船）要重新打包才能当材料，不算。
 * siteId 为 undefined 时算所有地点。
 */
export function materialStock(rows: readonly StockRow[], siteId?: number): Stock {
  const inside = new Map<number, StockRow[]>();
  const queue: StockRow[] = [];
  for (const row of rows) {
    if (row.location_flag === IN_HANGAR) {
      if (siteId === undefined || row.location_id === siteId) queue.push(row);
    } else if (IN_CONTAINER.has(row.location_flag)) {
      const list = inside.get(row.location_id);
      if (list) list.push(row);
      else inside.set(row.location_id, [row]);
    }
  }
  const stock: Stock = {};
  for (let row = queue.pop(); row; row = queue.pop()) {
    if (!row.is_singleton && row.quantity > 0) stock[row.type_id] = (stock[row.type_id] ?? 0) + row.quantity;
    queue.push(...(inside.get(row.item_id) ?? []));
  }
  return stock;
}
