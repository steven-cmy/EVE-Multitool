/**
 * 元组（metaGroupID）的统一顺序：T1、T2、T3、势力、故事线、死亡空间、官员；同一档的建筑版本紧跟在后面。
 * 其余按 id 排在后面。
 */
const GROUP_ORDER = [1, 54, 2, 53, 14, 4, 52, 3, 6, 5];

export const metaGroupRank = (metaGroup: number): number => {
  const index = GROUP_ORDER.indexOf(metaGroup);
  return index < 0 ? GROUP_ORDER.length + metaGroup : index;
};

export interface MetaSection<T> {
  /** 0 是 SDE 没写元组的 */
  metaGroupID: number;
  entries: T[];
}

/** 按元组分组并排好顺序；没写元组的放最后，组内保持原来的顺序 */
export function groupByMeta<T>(entries: readonly T[], metaOf: (entry: T) => number): MetaSection<T>[] {
  const groups = new Map<number, T[]>();
  for (const entry of entries) {
    const meta = metaOf(entry);
    const list = groups.get(meta);
    if (list) list.push(entry);
    else groups.set(meta, [entry]);
  }
  const rank = (meta: number) => (meta === 0 ? Number.POSITIVE_INFINITY : metaGroupRank(meta));
  return [...groups]
    .map(([metaGroupID, list]) => ({ metaGroupID, entries: list }))
    .sort((a, b) => (a.metaGroupID === b.metaGroupID ? 0 : rank(a.metaGroupID) - rank(b.metaGroupID)));
}
