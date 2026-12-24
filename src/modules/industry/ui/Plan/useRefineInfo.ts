import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { refinedShare, refiningLeft, type RefiningMix } from '@/modules/industry/domain/plan/refining';
import { usePlanStore } from '@/modules/industry/store/PlanStore';

/** 树状图、表格和精炼标签页共用：材料选买还是精炼，矿选买还是自己采 */
export function useRefineInfo() {
  const i18n = useI18n();
  const store = usePlanStore();
  const amount = (value: number) => Math.max(0, Math.ceil(value - 1e-6)).toLocaleString(i18n.locale.value);
  const refineSources = computed(() => [
    { value: 'buy' as const, label: i18n.t('plan.tree.methodBuy') },
    { value: 'refine' as const, label: i18n.t('plan.refine.source') },
  ]);
  const oreSources = computed(() => [
    { value: 'buy' as const, label: i18n.t('plan.tree.methodBuy') },
    { value: 'mine' as const, label: i18n.t('plan.supply.mining') },
  ]);
  const setOreSource = (typeID: number, source: 'buy' | 'mine') => store.setMinedOre(typeID, source === 'mine' ? 0 : undefined);
  /** 炼出来用不上的 */
  const leftOf = (mix: RefiningMix) => refiningLeft(mix).filter((entry) => entry.quantity >= 1);
  const short = (value: number) => value.toLocaleString(i18n.locale.value, { notation: 'compact', maximumFractionDigits: 1 });
  /**
   * 选了精炼的材料：比直接买省多少或贵多少；炼不到时说明照常买。
   * market 是直接买的价格；要算运费时两边的运费不一样，不在这里比。
   */
  const refineHint = (mix: RefiningMix | undefined, typeID: number, market: number | undefined): { text: string; good: boolean } | undefined => {
    if (refinedShare(mix, typeID) === 0) return { text: i18n.t('plan.refine.none'), good: false };
    const { used, unitCost } = mix!.minerals.get(typeID)!;
    const saved = market === undefined ? Number.NaN : (market - unitCost) * used;
    if (!(Math.abs(saved) >= 1)) return undefined;
    return saved > 0 ? { text: i18n.t('plan.refine.sourceSaves', { saved: short(saved) }), good: true } : { text: i18n.t('plan.opt.basis.buySaves', { saved: short(-saved) }), good: false };
  };
  return { refineHint, amount, refineSources, oreSources, setOreSource, leftOf };
}
