/**
 * 计划里每张蓝图是原版还是拷贝（决定图标）：
 * 发明的投入和产出都是拷贝，研究和拷贝要用原版，制造两种都行，看这份计划实际用的是哪种。
 */
import type { PlanNode, ResolvedPlan } from './resolve';
import type { PlanRun } from './run';
import type { RecipeBook } from './types';

/** 造这个组件用的是不是拷贝；没有记录的按手上有原版算 */
export const usesCopy = (node: Pick<PlanNode, 'origin' | 'blueprint'>): boolean =>
  node.origin === 'invented' || node.origin === 'bought' || node.origin === 'copied' || (node.origin === 'library' && !node.blueprint?.original);

/** 蓝图编号 → 图标；不在里面的按普通图标（就是原版） */
export function blueprintIcons(plan: ResolvedPlan | undefined, book: RecipeBook, run?: PlanRun): Map<number, 'bp' | 'bpc'> {
  const icons = new Map<number, 'bp' | 'bpc'>();
  // 当成品的拷贝，以及只能靠发明或逆向得到的
  for (const recipe of book.values()) if (recipe.kind === 'blueprint' && recipe.invention) icons.set(recipe.productTypeID, 'bpc');
  const originals = new Set<number>();
  for (const node of plan?.nodes.values() ?? []) {
    const { recipe } = node;
    if (!recipe || node.method !== 'build') continue;
    if (recipe.kind === 'blueprint') icons.set(node.typeID, 'bpc');
    else if (recipe.blueprintTypeID && usesCopy(node)) icons.set(recipe.blueprintTypeID, 'bpc');
    else if (node.original || node.blueprint?.original) originals.add(recipe.blueprintTypeID);
    const source = node.invention?.source;
    if (source && !source.relic) icons.set(source.t1BlueprintTypeID, 'bpc');
  }
  for (const step of run?.steps ?? []) {
    const { job } = step;
    if (step.asset) for (const flow of step.gives) originals.add(flow.typeID);
    if (!job) continue;
    if (job.kind === 'copying' || job.kind === 'invention') for (const flow of step.gives) icons.set(flow.typeID, 'bpc');
    else if (!job.original && step.takes.some((flow) => flow.typeID === job.blueprintTypeID)) icons.set(job.blueprintTypeID, 'bpc');
  }
  for (const typeID of originals) icons.set(typeID, 'bp');
  return icons;
}
