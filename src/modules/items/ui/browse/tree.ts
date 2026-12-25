import type { RouteLocationRaw } from 'vue-router';
import {
  pickLocale,
  type RepresentativeTypes,
  type SdeCategory,
  type SdeGroup,
  type SdeMarketGroup,
} from '@/core/sde';

export interface TreeNode {
  /** 全树唯一：mg:<id> / cat:<id> / grp:<id> */
  key: string;
  name: string;
  to: RouteLocationRaw;
  iconId?: number;
  iconTypeId?: number;
  children: TreeNode[];
}

/** 面包屑一级：名称 + 跳转目标 */
export interface PathCrumb {
  name: string;
  to: RouteLocationRaw;
}

export interface FlatRow {
  node: TreeNode;
  depth: number;
  expanded: boolean;
}

const byName = (a: TreeNode, b: TreeNode, lang: string) => a.name.localeCompare(b.name, lang);

/**
 * 市场分组树：parentGroupID 成环或缺父时挂到根，保证每个节点只出现一次。
 * `icons` 只收有已发布物品的分组（含祖先），所以不在里面的就是空分组，连同下级一起隐藏；
 * 还没加载时先全部显示。
 */
export function buildMarketTree(
  groups: Iterable<SdeMarketGroup>,
  lang: string,
  icons?: RepresentativeTypes,
): TreeNode[] {
  const list = [...groups].filter(
    (group) => !icons || icons.byMarketGroup.has(group.marketGroupID),
  );
  const ids = new Set(list.map((group) => group.marketGroupID));
  const nodes = new Map<number, TreeNode>();
  for (const group of list) {
    nodes.set(group.marketGroupID, {
      key: `mg:${group.marketGroupID}`,
      name: pickLocale(group.name, lang) || String(group.marketGroupID),
      to: { name: 'market-group', params: { marketgroupid: group.marketGroupID } },
      iconId: group.iconID,
      iconTypeId: icons?.byMarketGroup.get(group.marketGroupID),
      children: [],
    });
  }
  const roots: TreeNode[] = [];
  for (const group of list) {
    const node = nodes.get(group.marketGroupID)!;
    const parent =
      group.parentGroupID !== undefined && group.parentGroupID !== group.marketGroupID
        ? nodes.get(group.parentGroupID)
        : undefined;
    if (parent && ids.has(group.parentGroupID!)) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortDeep = (items: TreeNode[]) => {
    items.sort((a, b) => byName(a, b, lang));
    items.forEach((item) => sortDeep(item.children));
  };
  sortDeep(roots);
  return roots;
}

/**
 * 分类模式：分类 → 物品组（叶子）；不显示未发布时，没有已发布物品的物品组、没有可显示物品组的分类也隐藏；
 * 当前打开的物品组（selectedKey）总是显示，直接用链接打开未发布的组时能在树里定位
 */
export function buildCategoryTree(
  categories: SdeCategory[],
  groups: SdeGroup[],
  lang: string,
  showUnpublished: boolean,
  icons?: RepresentativeTypes,
  selectedKey?: string,
): TreeNode[] {
  const byCategory = new Map<number, TreeNode[]>();
  for (const group of groups) {
    const key = `grp:${group.groupID}`;
    const filled = group.published && (!icons || icons.byGroup.has(group.groupID));
    if (!showUnpublished && !filled && key !== selectedKey) continue;
    const list = byCategory.get(group.categoryID) ?? [];
    list.push({
      key,
      name: pickLocale(group.name, lang) || String(group.groupID),
      to: { name: 'group', params: { groupid: group.groupID } },
      iconId: group.iconID,
      iconTypeId: icons?.byGroup.get(group.groupID),
      children: [],
    });
    byCategory.set(group.categoryID, list);
  }
  const roots = categories
    .filter(
      (category) =>
        showUnpublished ||
        (category.published && byCategory.has(category.categoryID)) ||
        byCategory.get(category.categoryID)?.some((node) => node.key === selectedKey),
    )
    .map<TreeNode>((category) => ({
      key: `cat:${category.categoryID}`,
      name: pickLocale(category.name, lang) || String(category.categoryID),
      to: { name: 'category', params: { categoryid: category.categoryID } },
      iconId: category.iconID,
      iconTypeId: icons?.byCategory.get(category.categoryID),
      children: (byCategory.get(category.categoryID) ?? []).sort((a, b) => byName(a, b, lang)),
    }));
  return roots.sort((a, b) => byName(a, b, lang));
}

/** 只展开已展开的节点，得到可渲染的一维行 */
export function flattenTree(roots: TreeNode[], expanded: Set<string>): FlatRow[] {
  const rows: FlatRow[] = [];
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      const open = node.children.length > 0 && expanded.has(node.key);
      rows.push({ node, depth, expanded: open });
      if (open) walk(node.children, depth + 1);
    }
  };
  walk(roots, 0);
  return rows;
}

/** 市场分组 id 沿父链到根的节点 key（含自身） */
export function marketAncestorKeys(
  id: number,
  groups: Map<number, SdeMarketGroup>,
): string[] {
  const keys: string[] = [];
  const seen = new Set<number>();
  let current = groups.get(id);
  while (current && !seen.has(current.marketGroupID) && seen.size < 30) {
    seen.add(current.marketGroupID);
    keys.push(`mg:${current.marketGroupID}`);
    current =
      current.parentGroupID === undefined ? undefined : groups.get(current.parentGroupID);
  }
  return keys;
}
