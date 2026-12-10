/** 小行星分组 → 矿石 / 冰 / 月矿 的归类（SDE 索引读到后登记；纯数据，无网络）。 */

/** 后备：冰组与月矿组 id（SDE 索引读不到时用） */
export const ICE_GROUP_ID = 465;
/** Ubiquitous / Common / Uncommon / Rare / Exceptional Moon Asteroids */
export const MOON_GROUP_IDS: readonly number[] = [1884, 1920, 1921, 1922, 1923];

/**
 * 小行星分类下各分组属于哪一类：以 SDE 为准（public/sde/lists.json 的 asteroidKinds，
 * 按分组里物品的市场分组 Ice Ores / Moon Ores 判断，新增月矿组自动归对），读到后登记在这里。
 * 索引没读到时用上面写死的分组 id 作后备。
 */
const asteroidKinds = new Map<number, 'ore' | 'ice' | 'moon'>();

export function registerAsteroidKinds(kinds: Record<string, 'ore' | 'ice' | 'moon'>): void {
  asteroidKinds.clear();
  for (const [groupID, kind] of Object.entries(kinds)) asteroidKinds.set(Number(groupID), kind);
}

/** 小行星分类下的分组属于哪一类（冰、月矿、其余按普通矿） */
export function kindOfAsteroidGroup(groupID: number): 'ore' | 'ice' | 'moon' {
  const known = asteroidKinds.get(groupID);
  if (known) return known;
  if (groupID === ICE_GROUP_ID) return 'ice';
  return MOON_GROUP_IDS.includes(groupID) ? 'moon' : 'ore';
}
