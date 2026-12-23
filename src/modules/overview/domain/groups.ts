import type { SdeGroup } from '@/core/sde';
import known from './knownGroups.json';

/**
 * 总览预设里能选的物品组：按 SDE 分类取，再去掉不会出现在总览里的组。
 * 排除名单是拿“全选所有类型”的真实导出和 SDE 对比得来；SDE 以后新增的组会自动出现。
 */
const SPACE_CATEGORIES = new Set([2, 3, 6, 11, 18, 22, 23, 25, 40, 46, 65, 87]);

/** 这些分类里大多是货物，只有个别组会出现在太空：探针、炸弹、据点物品、佣兵基地 */
const EXTRA_GROUPS = new Set([90, 479, 492, 548, 863, 864, 1548, 4088, 4575, 1081, 1082]);

const HIDDEN_GROUPS = new Set([
  3, 4, 5, 11, 13, 16, 97, 227, 299, 305, 312, 364, 368, 382, 414, 418, 445, 470, 480, 502, 519,
  545, 549, 710, 840, 877, 885, 903, 995, 1023, 1071, 1073, 1165, 1198, 1297, 1405, 1407, 1409,
  1410, 1940, 1975, 1980, 1983, 4430, 4579, 4714,
]);

export const CATEGORY_SHIP = 6;

/** SDE 里已经没有的组归到这个虚拟分类，保留在预设里 */
export const CATEGORY_UNKNOWN = -1;

export const isOverviewGroup = (group: Pick<SdeGroup, 'groupID' | 'categoryID'>): boolean =>
  EXTRA_GROUPS.has(group.groupID) ||
  (SPACE_CATEGORIES.has(group.categoryID) && !HIDDEN_GROUPS.has(group.groupID));

export interface GroupBucket {
  categoryID: number;
  groupIDs: number[];
}

/** 按分类归好的可选组；`used` 是预设里已有的组，就算平时不列出也要能看到 */
export function bucketGroups(all: readonly SdeGroup[], used: Iterable<number>): GroupBucket[] {
  const keep = new Set(used);
  const buckets = new Map<number, number[]>();
  const add = (categoryID: number, groupID: number) => {
    const bucket = buckets.get(categoryID);
    if (bucket) bucket.push(groupID);
    else buckets.set(categoryID, [groupID]);
  };
  for (const group of all) {
    if (isOverviewGroup(group) || keep.has(group.groupID)) add(group.categoryID, group.groupID);
    keep.delete(group.groupID);
  }
  for (const groupID of keep) add(CATEGORY_UNKNOWN, groupID);
  // 舰船最常用，放最前；查不到的放最后
  const rank = (id: number) =>
    id === CATEGORY_SHIP ? -1 : id === CATEGORY_UNKNOWN ? Number.MAX_SAFE_INTEGER : id;
  return [...buckets]
    .map(([categoryID, groupIDs]) => ({ categoryID, groupIDs }))
    .sort((a, b) => rank(a.categoryID) - rank(b.categoryID));
}

/** 能选、但没有任何预设收录的组：游戏更新后新增的组会出现在这里 */
export function unlistedGroups(all: readonly SdeGroup[], used: Iterable<number>): number[] {
  const known = new Set(used);
  return all
    .filter((group) => isOverviewGroup(group) && !known.has(group.groupID))
    .map((group) => group.groupID);
}

/** 当前大版本：从它开始新加的组标 NEW。换大版本时用 scripts/update-overview-known-groups.mjs 更新 */
export const CURRENT_EXPANSION = { name: known.expansion, date: known.date };

/** 这个大版本之前就有的组；文件里是 [起, 止, 起, 止…] */
const KNOWN_GROUPS = new Set<number>();
for (let i = 0; i < known.ranges.length; i += 2)
  for (let id = known.ranges[i]!; id <= known.ranges[i + 1]!; id++) KNOWN_GROUPS.add(id);

/** SDE 里有、但这个大版本之前没有的组；之后的小更新再加的也算 */
export const newGroups = (all: readonly Pick<SdeGroup, 'groupID'>[]): Set<number> =>
  new Set(all.map((group) => group.groupID).filter((id) => !KNOWN_GROUPS.has(id)));
