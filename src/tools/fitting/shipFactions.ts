/** 舰船列表里船组下的子分类：四大帝国各一个，其余势力合成“非帝国”（key 为 0，排最后），和游戏界面一致 */
export interface FactionBucket {
  /** 帝国的 factionID；0 表示非帝国 */
  faction: number;
  label: string;
  ids: number[];
}

export function groupShipsByEmpire(
  ids: readonly number[],
  factionOf: (typeID: number) => number,
  empires: ReadonlyMap<number, string>,
  otherLabel: string,
  locale: string,
): FactionBucket[] {
  const buckets = new Map<number, number[]>();
  for (const id of ids) {
    const faction = factionOf(id);
    const key = empires.has(faction) ? faction : 0;
    const list = buckets.get(key);
    if (list) {
      list.push(id);
    } else {
      buckets.set(key, [id]);
    }
  }
  return [...buckets.entries()]
    .map(([faction, list]) => ({ faction, label: empires.get(faction) ?? otherLabel, ids: list }))
    .sort((a, b) =>
      a.faction === 0 ? 1 : b.faction === 0 ? -1 : a.label.localeCompare(b.label, locale),
    );
}

/**
 * 每个帝国的势力图标：取该帝国 T1 舰船所在市场分组里最常见的 iconID
 * （市场里“标准舰船 / 加达里”等分组用的就是势力图标），不硬编码 iconID。
 */
export function empireIconIds(
  ships: Iterable<{ faction: number; metaGroupID: number; marketIconID: number | undefined }>,
  empires: ReadonlyMap<number, unknown>,
): Map<number, number> {
  const tallies = new Map<number, Map<number, number>>();
  for (const { faction, metaGroupID, marketIconID } of ships) {
    if (metaGroupID !== 1 || !marketIconID || !empires.has(faction)) {
      continue;
    }
    const tally = tallies.get(faction) ?? new Map<number, number>();
    tally.set(marketIconID, (tally.get(marketIconID) ?? 0) + 1);
    tallies.set(faction, tally);
  }
  return new Map(
    [...tallies].map(([faction, tally]) => [
      faction,
      [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0],
    ]),
  );
}
