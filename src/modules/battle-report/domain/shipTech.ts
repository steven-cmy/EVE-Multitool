import type { FittingIndexRow } from '@/core/sde/fittingIndex';

/** 角标：T2、T3、势力版；T1 和其它（故事线、官员、死亡空间……）不加 */
export type TechBadge = 't2' | 't3' | 'faction';

/** SDE 的 metaGroupID：2 = Tech II，4 = Faction，14 = Tech III */
export const techOfMetaGroup = (metaGroupID: number | undefined): TechBadge | undefined =>
  metaGroupID === 2 ? 't2' : metaGroupID === 14 ? 't3' : metaGroupID === 4 ? 'faction' : undefined;

const SHIP_CATEGORY = 6;

export interface ShipTech {
  /** 船型 → 角标（没有角标的不在表里） */
  byType: Map<number, TechBadge>;
  /** 整个舰种都是 T2 的舰种（重突、指挥舰、截击……）：组里所有船型的 metaGroupID 都是 2 */
  t2Groups: Set<number>;
}

/** 从可装配物品索引里读出舰船的科技等级；索引里的舰船行：[typeID, categoryID, groupID, metaGroupID, …] */
export function buildShipTech(rows: readonly FittingIndexRow[]): ShipTech {
  const byType = new Map<number, TechBadge>();
  const groups = new Map<number, { all: number; t2: number }>();
  for (const row of rows) {
    if (row[1] !== SHIP_CATEGORY) continue;
    const badge = techOfMetaGroup(row[3]);
    if (badge) byType.set(row[0], badge);
    const entry = groups.get(row[2]) ?? { all: 0, t2: 0 };
    entry.all += 1;
    if (row[3] === 2) entry.t2 += 1;
    groups.set(row[2], entry);
  }
  const t2Groups = new Set<number>();
  for (const [groupID, entry] of groups)
    if (entry.all > 0 && entry.all === entry.t2) t2Groups.add(groupID);
  return { byType, t2Groups };
}
