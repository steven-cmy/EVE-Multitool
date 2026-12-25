/**
 * 把合并后的计划摊成树形行（表格用）：从目标往下展开；同一个物品只在第一次出现的位置展开，
 * 其余位置显示成「已合并」的一行。每一行的数量只算上一级这一行用掉的那一份，
 * 所以下一层的金额加起来（再加上任务费）等于上一级这一行；整份计划的总需求另外标出。
 */
import type { PlanNode, ResolvedPlan } from './resolve';

export interface TreeRow {
  /** 路径 key：父路径 + typeID，保证行唯一 */
  key: string;
  typeID: number;
  depth: number;
  /** 上一级这一行用掉的数量，可能不是整数（目标为目标数量） */
  quantity: number;
  node: PlanNode;
  /** 在别处已展开：这一行只显示用量 */
  merged: boolean;
  /** 是计划的目标 */
  root: boolean;
  /** 有子行可展开 */
  expandable: boolean;
  expanded: boolean;
}

/** 给一个物品的某个用量打分，分数高的排前面；算不出的排最后 */
export type RowScore = (typeID: number, quantity: number) => number | undefined;
const byScore =
  (score: RowScore) =>
  (a: { typeID: number; quantity: number }, b: { typeID: number; quantity: number }): number => {
    const of = (entry: typeof a) => {
      const value = score(entry.typeID, entry.quantity);
      return value === undefined || Number.isNaN(value) ? -Infinity : value;
    };
    const [x, y] = [of(a), of(b)];
    return x === y ? 0 : y > x ? 1 : -1;
  };

/** 给了 score 时，每一层各自排序，层级不变 */
export function buildTreeRows(plan: ResolvedPlan, collapsed: ReadonlySet<number>, score?: RowScore): TreeRow[] {
  const rows: TreeRow[] = [];
  const shown = new Set<number>();
  const walk = (typeID: number, quantity: number, depth: number, path: string) => {
    const node = plan.nodes.get(typeID);
    if (!node) return;
    const key = `${path}/${typeID}`;
    const merged = shown.has(typeID);
    const children = node.method === 'build' ? node.materials.filter((m) => m.quantity > 0) : [];
    const expandable = !merged && children.length > 0;
    const expanded = expandable && !collapsed.has(typeID);
    rows.push({ key, typeID, depth, quantity, node, merged, root: depth === 0, expandable, expanded });
    shown.add(typeID);
    if (!expanded) return;
    // 库存抵扣的部分不用造；多造的余料不分摊给这一行
    const part = node.produced > 0 ? (quantity * (node.demand - node.fromStock)) / node.demand / node.produced : 0;
    const used = children.map((child) => ({ typeID: child.typeID, quantity: child.quantity * part }));
    for (const child of score ? used.sort(byScore(score)) : used) walk(child.typeID, child.quantity, depth + 1, key);
  };
  for (const target of plan.targets) walk(target.typeID, target.quantity, 0, '');
  return rows;
}

/** 不分层：每个物品一行，数量是总需求 */
export function buildFlatRows(plan: ResolvedPlan, score?: RowScore): TreeRow[] {
  const targets = new Set(plan.targets.map((target) => target.typeID));
  const rows = [...plan.nodes.values()]
    .filter((node) => node.demand > 0)
    .map((node) => ({
      key: String(node.typeID),
      typeID: node.typeID,
      depth: 0,
      quantity: node.demand,
      node,
      merged: false,
      root: targets.has(node.typeID),
      expandable: false,
      expanded: false,
    }));
  return score ? rows.sort(byScore(score)) : rows;
}
