import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';
import { industryImportLocation } from '@/modules/industry/domain/importLink';
import { reactionLocation } from '@/modules/industry/domain/jobs/reaction/entry';
import { copyingLocation } from '@/modules/industry/domain/jobs/copying/entry';
import { inventionLocation } from '@/modules/industry/domain/jobs/invention/entry';
import { reverseLocation } from '@/modules/industry/domain/jobs/reverse/entry';
import { usesCopy } from '@/modules/industry/domain/plan/blueprintIcons';
import { choiceRequestQuery } from '@/modules/industry/domain/plan/choice';
import type { NodeEvaluation } from '@/modules/industry/domain/plan/optimize';
import type { NodeCompare } from '@/modules/industry/domain/plan/profit';
import { usePlanStore } from '@/modules/industry/store/PlanStore';
import { DEFAULT_INVENTION_PREFS, type InventionPrefs, type SupplyTool } from '@/modules/industry/domain/plan/types';
import type { PlanNode } from '@/modules/industry/domain/plan/resolve';

/** 树状图和列表共用的节点说明：来源选项、换哪种更省、在工业页打开的链接 */
export function useNodeInfo() {
  const i18n = useI18n();
  const store = usePlanStore();
  const sources = computed(() => [
    { value: 'buy' as const, label: i18n.t('plan.tree.methodBuy') },
    { value: 'build' as const, label: i18n.t('plan.tree.methodBuild') },
  ]);
  const planetSources = computed(() => [sources.value[0]!, { value: 'build' as const, label: i18n.t('plan.tree.methodPlanet') }]);
  /** 行星产物没有工业任务，叫“自己产” */
  const sourcesOf = (node: PlanNode) => (node.recipe?.kind === 'planetary' ? planetSources.value : sources.value);
  /** 没有配方、但行星开发或采气能得到的 */
  const supplySources = (tool: SupplyTool) => [
    { value: 'buy' as const, label: i18n.t('plan.tree.methodBuy') },
    { value: 'own' as const, label: i18n.t(`plan.supply.${tool}`) },
  ];
  const short = (value: number) =>
    Math.abs(value).toLocaleString(i18n.locale.value, { notation: 'compact', maximumFractionDigits: 1 });
  /**
   * 换一种来源更省时说明能省多少；已经是更省的就不说。
   * 先按计划现在的选择比（只换这一个）；只换它不省、连它的材料也自己造才省的，单独说明。
   */
  const cheaper = (node: PlanNode, compare: NodeCompare | undefined, evaluation: NodeEvaluation | undefined): string => {
    if (!node.recipe || !compare || node.fromStock >= node.demand || evaluation?.reasons.includes('targetBuilt')) return '';
    const { buy, build } = compare;
    if (buy === undefined) return node.method === 'buy' && build !== undefined ? i18n.t('plan.opt.reason.noBuyPrice') : '';
    if (build === undefined) return '';
    if (node.method === 'buy' && build < buy) return i18n.t(node.recipe.kind === 'planetary' ? 'plan.opt.basis.produceSaves' : 'plan.opt.basis.buildSaves', { saved: short(buy - build) });
    const deeper = evaluation?.chosen === 'build' && (evaluation.delta ?? 0) < 0;
    if (deeper) return build > buy ? i18n.t('plan.opt.basis.deepSaves', { saved: short(evaluation.delta!) }) : '';
    return node.method === 'build' && buy < build ? i18n.t('plan.opt.basis.buySaves', { saved: short(build - buy) }) : '';
  };
  /** 一张卡片上写几个流程；成品是图纸拷贝时写几张、每张几个流程 */
  const amountText = (node: PlanNode, format: (value: number) => string) =>
    node.recipe?.kind === 'blueprint'
      ? i18n.t('plan.bp.copies', { n: format(node.runs), runs: format(node.invention?.bpcRuns ?? node.copying?.runs ?? 1) })
      : i18n.t('plan.tree.runs', { runs: format(node.runs) });
  /** 发明出来的或买来的蓝图拷贝：带第一个任务过去，流程数受拷贝限制 */
  const taskLocation = (node: PlanNode): RouteLocationRaw | undefined => {
    if (!node.recipe || node.runs <= 0 || node.recipe.kind === 'planetary') return undefined;
    if (node.recipe.kind === 'reaction') return reactionLocation(node.recipe.blueprintTypeID, node.runs, choiceRequestQuery({ typeID: node.typeID, plan: store.activeId }));
    if (node.recipe.kind === 'blueprint') {
      if (node.recipe.invention) return scienceLocations(node, store.state.inventions[node.typeID] ?? DEFAULT_INVENTION_PREFS)?.invention;
      return copyingLocation(node.typeID, { runs: String(node.copying?.runs ?? 1), copies: String(node.runs), me: String(node.me), te: String(node.te), ...choiceRequestQuery({ typeID: node.typeID, plan: store.activeId }) });
    }
    const copy = usesCopy(node);
    return industryImportLocation({
      typeID: node.typeID,
      activity: 'manufacturing',
      me: node.me,
      te: node.te,
      runs: copy ? (node.jobPlan?.jobs[0]?.runs ?? node.runs) : node.runs,
      bpc: copy || undefined,
    });
  };
  /** 带着这个组件现在的设置去发明页、复制页；拷贝份数 = 期望的尝试次数 */
  const scienceLocations = (node: PlanNode, prefs: InventionPrefs): { invention: RouteLocationRaw; copying?: RouteLocationRaw } | undefined => {
    const source = node.invention?.source ?? node.recipe?.invention;
    if (!source) return undefined;
    if (source.relic) return { invention: reverseLocation(source.t1BlueprintTypeID, source.t2BlueprintTypeID, choiceRequestQuery({ typeID: node.typeID, plan: store.activeId, invention: prefs })) };
    const attempts = node.invention?.attempts;
    return {
      invention: inventionLocation(source.t1BlueprintTypeID, source.t2BlueprintTypeID, choiceRequestQuery({ typeID: node.typeID, plan: store.activeId, invention: prefs })),
      copying: copyingLocation(source.t1BlueprintTypeID, {
        runs: '1',
        ...(attempts && Number.isFinite(attempts) ? { copies: String(Math.ceil(Math.round(attempts * 100) / 100)) } : {}),
        ...choiceRequestQuery({ typeID: node.typeID, plan: store.activeId }),
      }),
    };
  };
  return { amountText, sourcesOf, supplySources, cheaper, taskLocation, scienceLocations };
}
