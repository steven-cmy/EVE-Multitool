/**
 * 物品详情页「Used by / Used with」标签的纯计算：只用 SDE 已有数据，不依赖 Vue。
 *
 * 语义约定：
 * - Used by（被谁使用）：消耗 / 要求本物品的物品。材料 → 产物，技能 → 需要它的物品，
 *   弹药 → 能发射它的武器，限定船型的装备 → 能装它的船。
 * - Used with（配合谁使用）：与本物品配合使用的物品。武器 → 可用弹药，船 → 限定它的装备 / 改装件 / 子系统。
 */
import type { BlueprintActivity, SdeBlueprint, TypeRelations } from '@/core/sde';
import type { FittingIndexRow } from '@/core/sde/fittingIndex';

export interface UsageEntry {
  typeID: number;
  /** 技能等级（技能需求） */
  level?: number;
  /** 材料数量（蓝图每流程；精炼来源是每份得到的数量） */
  quantity?: number;
  /** 数量随机时的上限，quantity 是下限 */
  quantityMax?: number;
  /** 精炼来源：每份多少个 */
  portion?: number;
}

export interface UsageSection {
  /** 区块标识，也是 i18n 键的后缀 */
  key: string;
  entries: UsageEntry[];
}

const uniqueEntries = (entries: UsageEntry[]): UsageEntry[] => {
  const seen = new Set<number>();
  return entries.filter((entry) => {
    if (seen.has(entry.typeID)) {
      return false;
    }
    seen.add(entry.typeID);
    return true;
  });
};

/** 需要某个技能的物品（含等级） */
export function skillDependents(relations: TypeRelations, skillID: number): UsageEntry[] {
  const flat = relations.skillUsers[String(skillID)] ?? [];
  const entries: UsageEntry[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    entries.push({ typeID: flat[i]!, level: flat[i + 1]! });
  }
  return uniqueEntries(entries);
}

/** 武器与弹药是否匹配：弹药组在武器的可用组里，且武器有尺寸限制时尺寸一致 */
const chargeMatches = (weaponSize: number, weaponGroups: number[], charge: number[]): boolean =>
  weaponGroups.includes(charge[1]!) && (weaponSize === 0 || weaponSize === charge[2]);

/** 武器可用的弹药 */
export function chargesForWeapon(relations: TypeRelations, weaponID: number): UsageEntry[] {
  const weapon = relations.chargeUse.find((row) => row[0] === weaponID);
  if (!weapon) {
    return [];
  }
  const groups = weapon.slice(2);
  return relations.charges
    .filter((charge) => chargeMatches(weapon[1]!, groups, charge))
    .map((charge) => ({ typeID: charge[0]! }));
}

/** 能发射某种弹药的武器 */
export function weaponsForCharge(relations: TypeRelations, chargeID: number): UsageEntry[] {
  const charge = relations.charges.find((row) => row[0] === chargeID);
  if (!charge) {
    return [];
  }
  return relations.chargeUse
    .filter((weapon) => chargeMatches(weapon[1]!, weapon.slice(2), charge))
    .map((weapon) => ({ typeID: weapon[0]! }));
}

const asList = (value: number[] | number | undefined): number[] =>
  Array.isArray(value) ? value : value ? [value] : [];

const SHIP_CATEGORY_ID = 6;

/** 限定了船型 / 船组的装备、改装件、子系统里，能装在这艘船上的 */
export function fittingsForShip(
  rows: FittingIndexRow[],
  ship: { typeID: number; groupID: number },
): UsageEntry[] {
  return rows
    .filter((row) => {
      if (row[1] === SHIP_CATEGORY_ID) {
        return false;
      }
      const types = asList(row[9]);
      const groups = asList(row[10]);
      return types.includes(ship.typeID) || groups.includes(ship.groupID);
    })
    .map((row) => ({ typeID: row[0] }));
}

/** 限定船型 / 船组的装备，能装它的船；没有限制返回空 */
export function shipsForFitting(rows: FittingIndexRow[], typeID: number): UsageEntry[] {
  const self = rows.find((row) => row[0] === typeID);
  if (!self) {
    return [];
  }
  const types = asList(self[9]);
  const groups = asList(self[10]);
  if (types.length === 0 && groups.length === 0) {
    return [];
  }
  return rows
    .filter((row) => row[1] === SHIP_CATEGORY_ID && (types.includes(row[0]) || groups.includes(row[2])))
    .map((row) => ({ typeID: row[0] }));
}

const CONSUMER_ACTIVITIES: BlueprintActivity[] = ['manufacturing', 'reaction', 'invention'];

/**
 * 把某物品当作材料的蓝图活动 → 产物。
 * 区块：manufacturing（制造）/ reaction（反应）/ invention（发明，产物是蓝图）。
 */
export function blueprintConsumers(blueprints: SdeBlueprint[], typeID: number): UsageSection[] {
  const byActivity = new Map<BlueprintActivity, UsageEntry[]>();
  for (const blueprint of blueprints) {
    for (const activity of CONSUMER_ACTIVITIES) {
      const data = blueprint.activities?.[activity];
      const material = data?.materials?.find((entry) => entry.typeID === typeID);
      if (!material) {
        continue;
      }
      const list = byActivity.get(activity) ?? [];
      for (const product of data?.products ?? []) {
        list.push({ typeID: product.typeID, quantity: material.quantity });
      }
      byActivity.set(activity, list);
    }
  }
  return CONSUMER_ACTIVITIES.filter((activity) => byActivity.has(activity)).map((activity) => ({
    key: activity,
    entries: uniqueEntries(byActivity.get(activity)!),
  }));
}
