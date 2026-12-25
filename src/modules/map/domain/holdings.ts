/**
 * 登录角色的“财产”在星图上的分布：每种数据（位置、资产、挂单……）都归结成
 * 星系 ID → 条数。这里是类型和不碰网络的纯函数；读 ESI 的部分在 holdingsLoad.ts。
 */
import {
  SCOPE_ALLIANCE_CONTACTS,
  SCOPE_ASSETS,
  SCOPE_CHARACTER_ORDERS,
  SCOPE_CLONES,
  SCOPE_CONTACTS,
  SCOPE_CONTRACTS,
  SCOPE_CORPORATION_ASSETS,
  SCOPE_CORPORATION_CONTACTS,
  SCOPE_CORPORATION_MEMBERS,
  SCOPE_FLEET,
  SCOPE_JOBS,
  SCOPE_LOCATION,
  SCOPE_PLANETS,
  SCOPE_SHIP,
  SCOPE_SKILLS,
  SCOPE_STANDINGS,
  SCOPE_STRUCTURES,
} from '@/core/esi/scopes';

export const HOLDING_KINDS = [
  'location',
  'assets',
  'assetValue',
  'orders',
  'jobs',
  'planets',
  'clones',
  'contracts',
  'cargoIllegality',
  'scanRange',
  'fleet',
  'agents',
  'standings',
  'members',
  'offices',
  'impounded',
  'property',
  'deliveries',
  'wraps',
] as const;
export type HoldingKind = (typeof HOLDING_KINDS)[number];

/** 数值不是条数的：不列在星系详情里，也没有“最多的星系” */
export const isCount = (kind: HoldingKind): boolean => kind !== 'standings' && kind !== 'scanRange';

/** 军团的数据：同一军团有几个角色时只算一次，读取要有游戏内职权 Director */
export const CORPORATION_KINDS: ReadonlySet<HoldingKind> = new Set<HoldingKind>([
  'members',
  'offices',
  'impounded',
  'property',
  'deliveries',
  'wraps',
]);
export const CORPORATION_ROLE = 'Director';

/** 每种数据必需的 scope */
export const HOLDING_SCOPES: Record<HoldingKind, readonly string[]> = {
  location: [SCOPE_LOCATION],
  assets: [SCOPE_ASSETS],
  assetValue: [SCOPE_ASSETS],
  orders: [SCOPE_CHARACTER_ORDERS],
  jobs: [SCOPE_JOBS],
  planets: [SCOPE_PLANETS],
  clones: [SCOPE_CLONES],
  contracts: [SCOPE_CONTRACTS],
  cargoIllegality: [SCOPE_SHIP, SCOPE_ASSETS],
  scanRange: [SCOPE_LOCATION, SCOPE_SKILLS],
  fleet: [SCOPE_FLEET],
  agents: [SCOPE_STANDINGS, SCOPE_SKILLS],
  standings: [SCOPE_STANDINGS, SCOPE_CONTACTS, SCOPE_CORPORATION_CONTACTS, SCOPE_ALLIANCE_CONTACTS],
  members: [SCOPE_CORPORATION_MEMBERS],
  offices: [SCOPE_CORPORATION_ASSETS],
  impounded: [SCOPE_CORPORATION_ASSETS],
  property: [SCOPE_CORPORATION_ASSETS],
  deliveries: [SCOPE_CORPORATION_ASSETS],
  wraps: [SCOPE_CORPORATION_ASSETS],
};

/** 可能放在玩家建筑里的：还要 SCOPE_STRUCTURES 才能定位到星系，缺了只是定位不到 */
const IN_STRUCTURES: ReadonlySet<HoldingKind> = new Set<HoldingKind>([
  'assets',
  'assetValue',
  'orders',
  'jobs',
  'clones',
  'contracts',
  ...CORPORATION_KINDS,
]);
/** 登录授权时为这种数据申请的 scope */
export const scopesToAsk = (kind: HoldingKind): readonly string[] =>
  IN_STRUCTURES.has(kind) ? [...HOLDING_SCOPES[kind], SCOPE_STRUCTURES] : HOLDING_SCOPES[kind];

const MINUTE = 60_000;
/** 同一角色同一种数据两次读取的最小间隔，不短于 ESI 对应接口的缓存时间 */
export const HOLDING_MIN_REFRESH_MS: Record<HoldingKind, number> = {
  location: MINUTE,
  assets: 10 * MINUTE,
  assetValue: 10 * MINUTE,
  orders: 5 * MINUTE,
  jobs: 5 * MINUTE,
  planets: 10 * MINUTE,
  clones: 5 * MINUTE,
  contracts: 5 * MINUTE,
  cargoIllegality: 5 * MINUTE,
  scanRange: MINUTE,
  fleet: MINUTE,
  agents: 60 * MINUTE,
  standings: 5 * MINUTE,
  members: 60 * MINUTE,
  offices: 60 * MINUTE,
  impounded: 60 * MINUTE,
  property: 60 * MINUTE,
  deliveries: 60 * MINUTE,
  wraps: 60 * MINUTE,
};

/** 不是 ESI 出错，而是现在读不到的原因 */
export type HoldingProblem = 'notInFleet' | 'notBoss' | 'npcCorporation' | 'role';
export class HoldingError extends Error {
  constructor(readonly problem: HoldingProblem) {
    super(problem);
  }
}

/** 一个角色一种数据的结果 */
export interface HoldingResult {
  /** 星系 ID → 条数 */
  systems: ReadonlyMap<number, number>;
  /** 找不到所在星系的条数（比如没有权限读的私人建筑） */
  unplaced: number;
  updatedAt: number;
  /** 军团的数据属于哪个军团 */
  corporationID?: number;
}

/** 星系 ID 的范围（K 空间、虫洞、深渊） */
export const isSystemID = (id: number): boolean => id >= 30_000_000 && id < 33_000_000;
export const isStationID = (id: number): boolean => id >= 60_000_000 && id < 64_000_000;
export const isStructureLocation = (id: number): boolean => id >= 1_000_000_000_000;

/** 装备槽、植入体、技能等不算“放在某处”的资产；舰船机库（ShipHangar）里的舰船要算 */
const NOT_PLACED_FLAG =
  /^(HiSlot|MedSlot|LoSlot|RigSlot|SubSystemSlot|ServiceSlot|DroneBay|FighterBay|FighterTube|Implant|Skill|Booster|Wardrobe|AutoFit|Reward|Affiliations|Module|Pilot)/;

/** 直接放在建筑里的；ESI 把建筑写成 `item`，要靠它和“父资产不在列表里”区分 */
const IN_STRUCTURE_FLAG = /^(Hangar|Deliveries|CorpDeliveries|Impounded|OfficeFolder|AssetSafety)$/;

export interface AssetLike {
  item_id: number;
  location_id: number;
  location_type: string;
  location_flag: string;
}

/**
 * 资产归到最外层的位置（空间站、建筑或星系）：放在舰船或容器里的东西随它所在的位置走。
 * 返回 位置 ID → 条数；链条断了（父资产不在列表里）的算 `lost`。
 */
export function assetLocations(
  rows: readonly AssetLike[],
  /** 每条资产算多少（默认 1 条；估值时传 数量×单价） */
  weight: (row: AssetLike) => number = () => 1,
  counts: (row: AssetLike) => boolean = (row) => !NOT_PLACED_FLAG.test(row.location_flag),
): {
  locations: Map<number, number>;
  lost: number;
} {
  const byItem = new Map(rows.map((row) => [row.item_id, row]));
  const locations = new Map<number, number>();
  let lost = 0;
  for (const row of rows) {
    if (!counts(row)) continue;
    let top = row;
    let hops = 0;
    // 嵌套深度不会很大；设上限防止数据里出现环
    while (top.location_type === 'item' && hops++ < 20) {
      const parent = byItem.get(top.location_id);
      if (!parent) break;
      top = parent;
    }
    const inStructure =
      isStructureLocation(top.location_id) &&
      IN_STRUCTURE_FLAG.test(top.location_flag) &&
      !byItem.has(top.location_id);
    if (top.location_type === 'item' && !inStructure) {
      lost++;
      continue;
    }
    locations.set(top.location_id, (locations.get(top.location_id) ?? 0) + weight(row));
  }
  return { locations, lost };
}

/** 把 位置 ID → 条数 按 位置→星系 的映射合成 星系 ID → 条数；映射不到的计入 unplaced */
export function placeLocations(
  locations: ReadonlyMap<number, number>,
  systemOf: (locationID: number) => number | undefined,
  extraUnplaced = 0,
): Pick<HoldingResult, 'systems' | 'unplaced'> {
  const systems = new Map<number, number>();
  let unplaced = extraUnplaced;
  for (const [location, count] of locations) {
    const system = systemOf(location);
    if (system) systems.set(system, (systems.get(system) ?? 0) + count);
    else unplaced += count;
  }
  return { systems, unplaced };
}

export interface HoldingSystemTotal {
  total: number;
  /** 角色 ID → 条数 */
  byCharacter: ReadonlyMap<number, number>;
}

/** 几个角色怎么合到一起：条数相加；扫描范围取并集；声望取最低的 */
export const COMBINE: Partial<Record<HoldingKind, (a: number, b: number) => number>> = {
  scanRange: Math.max,
  standings: Math.min,
  cargoIllegality: Math.max,
};

/** 多个角色合计：星系 ID → 总数和各角色的数 */
export function mergeHoldings(
  results: ReadonlyMap<number, HoldingResult | undefined>,
  /** 默认相加 */
  combine: (a: number, b: number) => number = (a, b) => a + b,
): ReadonlyMap<number, HoldingSystemTotal> {
  const corporations = new Set<number>();
  const out = new Map<number, { total: number; byCharacter: Map<number, number> }>();
  for (const [characterID, result] of results) {
    if (!result) continue;
    if (result.corporationID) {
      if (corporations.has(result.corporationID)) continue;
      corporations.add(result.corporationID);
    }
    for (const [system, count] of result.systems) {
      const seen = out.get(system);
      const row = seen ?? { total: count, byCharacter: new Map<number, number>() };
      if (seen) row.total = combine(row.total, count);
      row.byCharacter.set(characterID, count);
      out.set(system, row);
    }
  }
  return out;
}
