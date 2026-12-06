/** 舰船列表的势力分组；没有归属的舰船（key 为 0）放最后 */
export interface RaceBucket {
  /** 分组键：普通舰船是 SDE 的 raceID，特别版是 factionID */
  race: number;
  label: string;
  ids: number[];
}

/**
 * 把一组舰船按势力分桶。桶按名称排序，“没有种族”的桶永远在最后；
 * 桶内保持传入顺序（排序由调用方决定）。
 */
export function groupShipsByRace(
  ids: readonly number[],
  raceOf: (typeID: number) => number,
  nameOf: (raceID: number) => string,
  locale: string,
): RaceBucket[] {
  const byRace = new Map<number, number[]>();
  for (const id of ids) {
    const race = raceOf(id);
    const list = byRace.get(race);
    if (list) {
      list.push(id);
    } else {
      byRace.set(race, [id]);
    }
  }
  return [...byRace.entries()]
    .map(([race, list]) => ({ race, label: nameOf(race), ids: list }))
    .sort((a, b) =>
      a.race === 0 ? 1 : b.race === 0 ? -1 : a.label.localeCompare(b.label, locale),
    );
}

/** 特别版舰船的 SDE metaGroupID：3 故事线 / 4 势力（海军型、海盗型）/ 5 官员 / 6 死亡空间；1 普通、2 T2、14 T3 不算 */
const SPECIAL_META_GROUPS = new Set([3, 4, 5, 6]);

export const isSpecialEdition = (metaGroupID: number | undefined): boolean =>
  metaGroupID !== undefined && SPECIAL_META_GROUPS.has(metaGroupID);
