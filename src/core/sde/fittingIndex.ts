/**
 * 可装配物品索引（public/sde/fitting-index.json，构建时生成）。
 *
 * 每行 `[typeID, categoryID, groupID, metaGroupID, marketGroupID, slotCode, cpu, power, calibration,
 * shipTypes, shipGroups, rigSize]`；
 * 只含已发布的舰船、装备、弹药、无人机、增效剂、子系统、改装件和技能。
 * slotCode：0 unknown / 1 high / 2 mid / 3 low / 4 rig / 5 subsystem / 6 service（建筑的服务槽）。
 * shipTypes/shipGroups 为限制该物品的船型/船组（0 表示无限制），rigSize 为改装件尺寸。
 * familyID 为变种家族根，boosterSlot 为 SDE 增效剂槽位（属性 1087）。
 * 之后依次是无人机带宽、fitsToShipType（子系统限定的船型，属性 1380，0 表示无限制）、舰船的 factionID（非舰船为 0）、meta 等级（属性 633，没有为 0）。
 * 最后是旗舰标记：舰船为能否装旗舰装备，装备为是否旗舰尺寸（体积超过 3500，改装件除外）。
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
  number?,
];

/** 行里“子系统限定船型（fitsToShipType）”所在的列（旧索引没有这一列） */
export const FITS_TO_COLUMN = 15;
/** 行里“舰船势力 factionID”所在的列（旧索引没有这一列） */
export const FACTION_COLUMN = 16;
/** 行里“meta 等级”所在的列（旧索引没有这一列） */
export const META_LEVEL_COLUMN = 17;
/** 行里“旗舰标记”所在的列（旧索引没有这一列） */
export const CAPITAL_COLUMN = 18;

interface FittingIndexFile {
  types: FittingIndexRow[];
  /** 四大帝国的势力 id 与名称（旧索引没有这一项） */
  empires?: { factionID: number; name: Localized }[];
  /** 深渊装备 typeID → 可变异成它的原版装备 typeID（旧索引没有这一项） */
  abyssalBases?: Record<string, number[]>;
  /** 深渊装备 typeID → 能产出它的突变质体（旧索引没有这一项） */
  mutaplasmids?: Record<string, Mutaplasmid[]>;
}

/** 突变质体：适用的原版装备，和每项属性的倍率范围（属性 id → [最小, 最大]） */
export interface Mutaplasmid {
  id: number;
  bases: number[];
  ranges: Record<string, [number, number]>;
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

/** 帝国势力：factionID → 各语言名称；索引较旧时是空表 */
export const loadEmpires = (): Promise<Map<number, Localized>> =>
  loadFittingIndexFile().then(
    (data) => new Map((data.empires ?? []).map((empire) => [empire.factionID, empire.name])),
  );

/** 深渊装备 → 原版装备（所有 meta 级别）的 typeID；不是深渊装备或索引较旧时没有这一项 */
export const loadAbyssalBases = (): Promise<Map<number, number[]>> =>
  loadFittingIndexFile().then(
    (data) =>
      new Map(Object.entries(data.abyssalBases ?? {}).map(([id, bases]) => [Number(id), bases])),
  );

/** 深渊装备 → 能产出它的突变质体；索引较旧时是空表 */
export const loadMutaplasmids = (): Promise<Map<number, Mutaplasmid[]>> =>
  loadFittingIndexFile().then(
    (data) => new Map(Object.entries(data.mutaplasmids ?? {}).map(([id, list]) => [Number(id), list])),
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
