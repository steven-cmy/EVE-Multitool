import { getMarketGroupMap } from './queries';
import { getSearchRowMap, getUnpublishedRows } from './search';
import { useSdeStore } from '@/core/sde/SdeStore';
import type { SdeGroup, SdeSearchRow } from './types';

/**
 * 分类 / 分组 / 市场分组的列表图标。
 *
 * SDE 里的 iconID 没有公开的图片服务可用，所以取分组下编号最小的已发布物品，
 * 用它的图标（images.evetech.net，浏览器自带缓存）代表这个分组。
 * 数据全部来自已经会加载的搜索索引和 SDE 小表，不产生新的请求
 * （显示未发布物品时除外）。
 */
export interface RepresentativeTypes {
  byGroup: Map<number, number>;
  byCategory: Map<number, number>;
  byMarketGroup: Map<number, number>;
}

/** 数据成环时向上找父分组的层数上限 */
const MAX_DEPTH = 20;

const lowest = (map: Map<number, number>, key: number, typeId: number): void => {
  const current = map.get(key);
  if (current === undefined || typeId < current) {
    map.set(key, typeId);
  }
};

/** 纯函数，方便测试 */
export function buildRepresentativeTypes(
  rows: Iterable<[typeId: number, groupId: number, marketGroupId: number]>,
  groups: Pick<SdeGroup, 'groupID' | 'categoryID'>[],
  marketParents: Map<number, number | undefined>,
): RepresentativeTypes {
  const categoryOfGroup = new Map(groups.map((group) => [group.groupID, group.categoryID]));
  const result: RepresentativeTypes = {
    byGroup: new Map(),
    byCategory: new Map(),
    byMarketGroup: new Map(),
  };

  for (const [typeId, groupId, marketGroupId] of rows) {
    lowest(result.byGroup, groupId, typeId);
    const categoryId = categoryOfGroup.get(groupId);
    if (categoryId !== undefined) {
      lowest(result.byCategory, categoryId, typeId);
    }

    // 市场分组：自己和所有祖先都以其下最小的物品作代表
    const visited = new Set<number>();
    let current: number | undefined = marketGroupId || undefined;
    let depth = 0;
    while (current !== undefined && depth < MAX_DEPTH && !visited.has(current)) {
      visited.add(current);
      lowest(result.byMarketGroup, current, typeId);
      current = marketParents.get(current);
      depth++;
    }
  }
  return result;
}

const memos = new WeakMap<object, Map<boolean, Promise<RepresentativeTypes>>>();

const buildFrom = async (rows: Iterable<SdeSearchRow>): Promise<RepresentativeTypes> => {
  const [groups, marketGroups] = await Promise.all([
    useSdeStore().client.getTable('groups'),
    getMarketGroupMap(),
  ]);
  return buildRepresentativeTypes(
    [...rows].map((row) => [row[0], row[3], row[4]]),
    groups,
    new Map([...marketGroups.values()].map((entry) => [entry.marketGroupID, entry.parentGroupID])),
  );
};

/** 未发布的物品只用来补没有已发布物品的分组，其他分组的图标不变 */
const buildWithUnpublished = async (): Promise<RepresentativeTypes> => {
  const [published, extra] = await Promise.all([
    getRepresentativeTypes(),
    getUnpublishedRows().then(buildFrom),
  ]);
  return {
    byGroup: new Map([...extra.byGroup, ...published.byGroup]),
    byCategory: new Map([...extra.byCategory, ...published.byCategory]),
    byMarketGroup: new Map([...extra.byMarketGroup, ...published.byMarketGroup]),
  };
};

/** `includeUnpublished`：没有已发布物品的分组用未发布的物品代表（第一次用时要多下载一个索引） */
export function getRepresentativeTypes(includeUnpublished = false): Promise<RepresentativeTypes> {
  const client = useSdeStore().client;
  const cache = memos.get(client) ?? new Map<boolean, Promise<RepresentativeTypes>>();
  memos.set(client, cache);
  let promise = cache.get(includeUnpublished);
  if (!promise) {
    promise = (
      includeUnpublished
        ? buildWithUnpublished()
        : getSearchRowMap().then((rows) => buildFrom(rows.values()))
    ).catch((error) => {
      cache.delete(includeUnpublished);
      throw error;
    });
    cache.set(includeUnpublished, promise);
  }
  return promise;
}
