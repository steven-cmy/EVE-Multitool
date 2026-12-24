/**
 * 计划里用到的自己的蓝图原版，研究到顶能省多少、要造多少流程才回本。
 * 算法和研究页同一套（computeResearch / researchPayback），只是一次列出整份计划的蓝图。
 * 拷贝不能研究；没有记录的蓝图计划按 ME10 / TE20 算，没什么可研究的，只数一数有几种。
 */
import type { SdeBlueprint } from '@/core/sde/types';
import { estimatedItemValue } from '../manufacturing';
import {
  computeResearch,
  levelOfEfficiency,
  researchPayback,
  teSavedSeconds,
  type ResearchCostParams,
  type ResearchKind,
} from '../jobs/research/research';
import type { ResolvedPlan } from './resolve';

export interface ResearchContext {
  blueprints: ReadonlyMap<number, SdeBlueprint>;
  prices: Map<number, number>;
  adjustedPrices: Map<number, number>;
  timeFactor: (kind: ResearchKind) => number;
  cost: (kind: ResearchKind) => ResearchCostParams;
}

export interface ResearchRow {
  typeID: number;
  blueprintTypeID: number;
  /** 这份计划要做的流程数 */
  runs: number;
  me: number;
  te: number;
  /** 材料效率研究到 10：没有可研究的就没有 */
  material?: {
    /** 这份计划能省的材料钱；缺价格时是 NaN */
    saved: number;
    fee: number;
    seconds: number;
    /** 造多少流程才回本；不省钱时是 Infinity */
    breakEvenRuns: number;
  };
  /** 时间效率研究到 20 */
  time?: { savedSeconds: number; fee: number; seconds: number };
}

export function planResearch(plan: ResolvedPlan, context: ResearchContext): { rows: ResearchRow[]; assumed: number } {
  const rows: ResearchRow[] = [];
  let assumed = 0;
  for (const node of plan.nodes.values()) {
    const { recipe } = node;
    if (node.method !== 'build' || node.runs <= 0 || recipe?.kind !== 'manufacturing') continue;
    if (node.origin === 'assumed') assumed += 1;
    if (node.origin !== 'library' || !node.blueprint?.original) continue;
    const activities = context.blueprints.get(recipe.blueprintTypeID)?.activities;
    const eiv = estimatedItemValue(recipe.materials, 1, context.adjustedPrices);
    const research = (kind: ResearchKind, from: number, sdeSeconds: number | undefined) =>
      sdeSeconds && levelOfEfficiency(kind, from) < 10
        ? computeResearch(kind, { sdeSeconds, from: levelOfEfficiency(kind, from), to: 10, timeFactor: context.timeFactor(kind), eiv, cost: context.cost(kind) })
        : undefined;
    const material = research('material', node.me, activities?.research_material?.time);
    const time = research('time', node.te, activities?.research_time?.time);
    if (!material && !time) continue;
    const payback =
      material &&
      researchPayback({ materials: recipe.materials, runs: node.runs, meFrom: node.me, meTo: 10, prices: context.prices, researchCost: material.totalFee, materialBonus: 1 });
    rows.push({
      typeID: node.typeID,
      blueprintTypeID: recipe.blueprintTypeID,
      runs: node.runs,
      me: node.me,
      te: node.te,
      material: material && payback && {
        saved: payback.savedPerBatch,
        fee: material.totalFee,
        seconds: material.totalSeconds,
        breakEvenRuns: Number.isNaN(payback.savedPerBatch) ? Number.NaN : payback.runsToBreakEven,
      },
      time: time && { savedSeconds: teSavedSeconds(recipe.baseTimeSeconds, node.runs, node.te, 20), fee: time.totalFee, seconds: time.totalSeconds },
    });
  }
  // 省得最多的在前，缺价格的在最后
  const saved = (row: ResearchRow) => (row.material && Number.isFinite(row.material.saved) ? row.material.saved : -1);
  return { rows: rows.sort((a, b) => saved(b) - saved(a) || a.typeID - b.typeID), assumed };
}
