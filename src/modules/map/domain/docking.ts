/**
 * 一艘船在某个空间站或玩家建筑能不能停靠，还是只能驻留（纯函数）。
 *
 * - 建筑能停多大的船按 CCP 的说明：建筑本身的描述（SDE），以及官方文章
 *   Building Dreams: Introducing Engineering Complexes、The Goo Must Flow: Everything about Refineries and Moon mining。
 * - 驻留用的是同一份停靠权限：有权限但船太大时只能驻留，没有单独的“驻留权限”。
 * - NPC 空间站停不了超级航母和泰坦（玩家在官方论坛整理的表，引自官方帮助文章）。
 */
export type DockAccess = 'dock' | 'tether';

/** 从小到大：非旗舰和货舰、旗舰级工业舰、其他旗舰、超级旗舰 */
const SIZES = ['subcapital', 'capitalIndustrial', 'capital', 'supercapital'] as const;
export type ShipSize = (typeof SIZES)[number];

/** SDE 分组 → 尺寸；不在表里的（黑隐特勤舰、战略货舰等）都按非旗舰和货舰算 */
const GROUP_SIZE: Record<number, ShipSize> = {
  883: 'capitalIndustrial',
  485: 'capital', // 无畏舰
  547: 'capital', // 航空母舰
  1538: 'capital', // 战力辅助舰
  4594: 'capital', // 枪骑兵级无畏舰
  5120: 'capital', // 指挥航母
  30: 'supercapital', // 泰坦
  659: 'supercapital', // 超级航母
};
export const shipSize = (groupID: number): ShipSize => GROUP_SIZE[groupID] ?? 'subcapital';

/** 建筑 typeID → 能停靠的最大尺寸；不在表里的建筑（跳桥、钻机等）不能停靠也不能驻留 */
const STRUCTURE_LIMIT: Record<number, ShipSize> = {
  35825: 'subcapital', // 莱塔卢
  35826: 'subcapital', // 阿兹贝尔
  35832: 'subcapital', // 空堡
  35835: 'subcapital', // 阿塔诺
  35836: 'capitalIndustrial', // 塔塔拉
  35827: 'capital', // 索迪约
  35833: 'capital', // 铁壁和五种势力铁壁
  47512: 'capital',
  47513: 'capital',
  47514: 'capital',
  47515: 'capital',
  47516: 'capital',
  35834: 'supercapital', // 星城
  40340: 'supercapital',
};

const fits = (size: ShipSize, limit: ShipSize) => SIZES.indexOf(size) <= SIZES.indexOf(limit);

export const stationAccess = (size: ShipSize): DockAccess | undefined =>
  fits(size, 'capital') ? 'dock' : undefined;

/** 角色有这座建筑的停靠权限时，这艘船能做什么 */
export const structureAccess = (typeID: number, size: ShipSize): DockAccess | undefined => {
  const limit = STRUCTURE_LIMIT[typeID];
  return limit && (fits(size, limit) ? 'dock' : 'tether');
};

export interface MapStructure {
  id: number;
  name: string;
  systemID: number;
  typeID: number;
}

/** 一个星系里能落脚的地方 */
export interface SystemPlaces {
  /** NPC 空间站数 */
  stations: number;
  /** 船能停靠的、只能驻留的玩家建筑 */
  dock: MapStructure[];
  tether: MapStructure[];
}

export function placesOf(
  stations: number,
  structures: readonly MapStructure[],
  size: ShipSize,
): SystemPlaces {
  const out: SystemPlaces = { stations: stationAccess(size) ? stations : 0, dock: [], tether: [] };
  for (const structure of structures) {
    const access = structureAccess(structure.typeID, size);
    if (access) out[access].push(structure);
  }
  return out;
}

export const PLACE_FILTERS = ['any', 'station', 'dock', 'tether'] as const;
export type PlaceFilter = (typeof PLACE_FILTERS)[number];

/** any：不限；station：有能停的 NPC 空间站；dock：有能停的空间站或建筑；tether：只能驻留的也算 */
export const matchesPlaces = (places: SystemPlaces, filter: PlaceFilter): boolean =>
  filter === 'any' ||
  places.stations > 0 ||
  (filter !== 'station' && places.dock.length > 0) ||
  (filter === 'tether' && places.tether.length > 0);
