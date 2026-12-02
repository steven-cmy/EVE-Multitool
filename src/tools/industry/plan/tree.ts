/**
 * 把合并后的计划摊成树形行（界面用）：从目标往下展开；同一个物品只在第一次出现的位置展开，
 * 其余位置显示成「已合并」的一行（数量是这条边上的用量，总需求在第一处）。
 */
import type { PlanNode, ResolvedPlan } from './resolve';

export interface TreeRow {
  /** 路径 key：父路径 + typeID，保证行唯一 */
  key: string;
  typeID: number;
  depth: number;
  /** 这条边上父节点用到的数量（目标为目标数量） */
  quantity: number;
  node: PlanNode;
  /** 在别处已展开：这一行只显示用量 */
  merged: boolean;
  /** 有子行可展开 */
  expandable: boolean;
  expanded: boolean;
}

export function buildTreeRows(plan: ResolvedPlan, collapsed: ReadonlySet<number>): TreeRow[] {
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
    rows.push({ key, typeID, depth, quantity, node, merged, expandable, expanded });
    shown.add(typeID);
    if (!expanded) return;
    for (const child of children) walk(child.typeID, child.quantity, depth + 1, key);
  };
  for (const target of plan.targets) walk(target.typeID, target.quantity, 0, '');
  return rows;
}
