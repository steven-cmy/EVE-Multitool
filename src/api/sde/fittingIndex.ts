/**
 * 可装配物品索引（public/sde/fitting-index.json，构建时生成）。
 *
 * 每行 `[typeID, categoryID, groupID, metaGroupID, marketGroupID, slotCode, cpu, power, calibration,
 * shipTypes, shipGroups, rigSize]`；
 * 只含已发布的舰船、装备、弹药、无人机、增效剂、子系统、改装件和技能。
 * slotCode：0 unknown / 1 high / 2 mid / 3 low / 4 rig / 5 subsystem。
 * shipTypes/shipGroups 为限制该物品的船型/船组（0 表示无限制），rigSize 为改装件尺寸。
 * familyID 为变种家族根，boosterSlot 为 SDE 增效剂槽位（属性 1087）。
 * 之后依次是无人机带宽、fitsToShipType（子系统限定的船型，属性 1380，0 表示无限制）、舰船的 raceID（非舰船为 0）。
 * 旧索引可能只有前几列，读取方需要容忍字段缺失。
 */

import type { Localized } from './types';

export type FittingIndexRow = [
  number,
  number,
  number,
  number,
  number,
  number?,
  number?,
  number?,
  number?,
  (number[] | number)?,
  (number[] | number)?,
  number?,
  number?,
  number?,
  number?,
  number?,
  number?,
  number?,
];

/** 行里“子系统限定船型（fitsToShipType）”所在的列（旧索引没有这一列） */
export const FITS_TO_COLUMN = 15;
/** 行里“舰船种族 raceID”所在的列（旧索引没有这一列） */
export const RACE_COLUMN = 16;
/** 行里“舰船势力 factionID”所在的列（旧索引没有这一列） */
export const FACTION_COLUMN = 17;

interface FittingIndexFile {
  types: FittingIndexRow[];
  /** raceID → 各语言种族名（旧索引没有这一项） */
  races?: Record<string, Localized>;
  /** factionID → 势力名称与图标（旧索引没有这一项） */
  factions?: Record<string, { name: Localized; iconID: number; corporationID: number }>;
  /** raceID → 该种族舰船最常见的 factionID */
  raceFactions?: Record<string, number>;
  /** 深渊装备 typeID → 可变异成它的原版装备 typeID（旧索引没有这一项） */
  abyssalBases?: Record<string, number[]>;
}

let fittingIndex: Promise<FittingIndexFile> | null = null;

const loadFittingIndexFile = (): Promise<FittingIndexFile> => {
  if (!fittingIndex) {
    fittingIndex = fetch(`${import.meta.env.BASE_URL}sde/fitting-index.json`)
      .then((response) => {
        if (!response.ok) {
          throw new Error('fitting index missing, run npm run sde:index');
        }
        return response.json() as Promise<FittingIndexFile>;
      })
      .catch((error) => {
        fittingIndex = null;
        throw error;
      });
  }
  return fittingIndex;
};

export const loadFittingIndexRows = (): Promise<FittingIndexRow[]> =>
  loadFittingIndexFile().then((data) => data.types);

/** 种族名表：raceID → 各语言名称；索引较旧时是空表 */
export const loadRaceNames = (): Promise<Map<number, Localized>> =>
  loadFittingIndexFile().then(
    (data) => new Map(Object.entries(data.races ?? {}).map(([id, name]) => [Number(id), name])),
  );

export interface FactionInfo {
  name: Localized;
  /** SDE iconID，0 表示没有 */
  iconID: number;
  /** 势力对应的公司（官方图片服务有它的徽标），0 表示没有 */
  corporationID: number;
}

/** 势力表：factionID → 名称与图标；索引较旧时是空表 */
export const loadFactions = (): Promise<Map<number, FactionInfo>> =>
  loadFittingIndexFile().then(
    (data) => new Map(Object.entries(data.factions ?? {}).map(([id, info]) => [Number(id), info])),
  );

/** raceID → 该种族舰船最常见的 factionID；索引较旧时是空表 */
export const loadRaceFactions = (): Promise<Map<number, number>> =>
  loadFittingIndexFile().then(
    (data) => new Map(Object.entries(data.raceFactions ?? {}).map(([id, f]) => [Number(id), f])),
  );

/** 深渊装备 → 原版装备（所有 meta 级别）的 typeID；不是深渊装备或索引较旧时没有这一项 */
export const loadAbyssalBases = (): Promise<Map<number, number[]>> =>
  loadFittingIndexFile().then(
    (data) => new Map(Object.entries(data.abyssalBases ?? {}).map(([id, bases]) => [Number(id), bases])),
  );

/** 行里“变种家族根”所在的列（旧索引没有这一列） */
export const FAMILY_COLUMN = 12;

export interface VariantFamilies {
  rootOf: Map<number, number>;
  members: Map<number, number[]>;
}

/**
 * 按 SDE 的变种关系（types.variationParentTypeID，即 metaTypes 的 parentTypeID）分家族。
 * 同一家族 = 沿 variationParentTypeID 追到同一个根；只有自己一个的不算有变体。
 */
export function buildVariantFamilies(rows: readonly FittingIndexRow[]): VariantFamilies {
  const rootOf = new Map<number, number>();
  const members = new Map<number, number[]>();
  for (const row of rows) {
    const root = row[FAMILY_COLUMN];
    if (typeof root !== 'number' || root <= 0) {
      continue;
    }
    rootOf.set(row[0], root);
    const list = members.get(root);
    if (list) list.push(row[0]);
    else members.set(root, [row[0]]);
  }
  return { rootOf, members };
}

/** 某物品的全部变体 typeID（含自己，升序）；没有变体关系时返回空数组 */
export function variantsOf(families: VariantFamilies, typeID: number): number[] {
  const root = families.rootOf.get(typeID);
  const list = root === undefined ? undefined : families.members.get(root);
  return list && list.length > 1 ? [...list].sort((a, b) => a - b) : [];
}

let families: Promise<VariantFamilies> | null = null;

/** 变体列表：读一次静态索引（浏览器有缓存），之后都是内存查询 */
export const getVariantIds = async (typeID: number): Promise<number[]> => {
  if (!families) {
    families = loadFittingIndexRows().then(buildVariantFamilies);
    families.catch(() => {
      families = null;
    });
  }
  return variantsOf(await families, typeID);
};
