/** 舰船列表的势力（SDE raceID）分组；没有种族的舰船（raceID 为 0）放最后 */
export interface RaceBucket {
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
