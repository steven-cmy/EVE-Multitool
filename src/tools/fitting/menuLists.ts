import type { FittingIndexRow } from '@/api/sde';
import { ABYSSAL_META_GROUP, type RackKind } from './model';
import { shipAllowed, type ShipInfo } from './shipFilter';

/** 装配索引行里用到的列：[typeID, category, group, metaGroup, marketGroup, slotCode, ..., familyRoot(12)] */
export type MenuRow = readonly (number | number[] | undefined)[];

export interface MenuListInput {
  /** 右键的装备（索引行） */
  row: MenuRow;
  /** 所有可装配物品行 */
  rows: Iterable<MenuRow>;
  /** 深渊装备 → 原版装备 typeID 列表（突变质体的输入输出映射） */
  abyssalBases?: ReadonlyMap<number, readonly number[]>;
  /** 市场分组 → 父市场分组 */
  marketParent?: ReadonlyMap<number, number | undefined>;
  /** 当前舰船：相似里排除这艘船装不了的（舰船/船组限制、改装件尺寸不符） */
  ship?: ShipInfo;
  /** 被右键的槽位类型，用于改装件尺寸判断 */
  slotKind?: RackKind;
  limit?: number;
}

const MODULE_CATEGORY = 7;
const FAMILY_COLUMN = 12;

/**
 * 右键菜单的“变种”和“相似”候选（装备类，同槽位，不含自己）：
 * - 变种：同一变种家族的其它 meta 级别；深渊装备没有家族，改为它的原版装备的所有 meta 级别
 *   （由突变质体映射得到）。
 * - 相似：同 meta 类别、按“父市场分组”放宽的同类装备，
 *   例如跃迁扰断器（市场组 1935）与跃迁扰频器（市场组 1936）同属一个父分组，所以互相出现在对方的相似里。
 *   没有父分组（顶层）时退回同市场分组。已经在变种里的不再出现在相似里；
 *   传入当前舰船时，装不上这艘船的（舰船/船组限制、改装件尺寸不符）也排除。
 */
export function menuLists(input: MenuListInput): { variants: number[]; similar: number[] } {
  const { row, abyssalBases, marketParent, ship, slotKind, limit = 100 } = input;
  const self = row[0] as number;
  const slotCode = row[5] as number | undefined;
  const meta = row[3] as number;
  const modules = [...input.rows].filter(
    (entry) =>
      entry[1] === MODULE_CATEGORY &&
      entry[0] !== self &&
      (slotCode === undefined || entry[5] === slotCode),
  );

  let variants: MenuRow[];
  const bases = meta === ABYSSAL_META_GROUP ? abyssalBases?.get(self) : undefined;
  if (bases && bases.length > 0) {
    const set = new Set(bases);
    variants = modules.filter((entry) => set.has(entry[0] as number));
  } else {
    const family = (row[FAMILY_COLUMN] ?? row[0]) as number;
    variants = modules.filter(
      (entry) => ((entry[FAMILY_COLUMN] ?? entry[0]) as number) === family && entry[3] !== meta,
    );
  }
  variants = variants.slice(0, limit);

  const market = row[4] as number;
  const scope = (marketGroup: number): number => {
    const parent = marketParent?.get(marketGroup);
    return parent && parent > 0 ? parent : marketGroup;
  };
  const rowScope = market > 0 ? scope(market) : 0;
  const taken = new Set(variants.map((entry) => entry[0] as number));
  const similar = modules.filter(
    (entry) =>
      !taken.has(entry[0] as number) &&
      shipAllowed(entry as unknown as FittingIndexRow, ship, slotKind) &&
      entry[3] === meta &&
      (rowScope <= 0 || ((entry[4] as number) > 0 && scope(entry[4] as number) === rowScope)),
  );
  return {
    variants: variants.map((entry) => entry[0] as number),
    similar: similar.slice(0, limit).map((entry) => entry[0] as number),
  };
}
