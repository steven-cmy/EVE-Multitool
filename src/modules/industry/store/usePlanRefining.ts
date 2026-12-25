import { computed, ref, shallowRef, type Ref } from 'vue';
import { loadCompressedOres, type CompressedOre } from '@/shared/refining/ores';
import { refiningTax, useRefiningSettings } from '@/shared/refining/settings';
import { computeYield, REPROCESSING_EFFICIENCY_SKILL_ID, REPROCESSING_SKILL_ID } from '@/shared/refining/yield';
import type { FreightSites } from '@/modules/industry/domain/plan/freight';
import { refiningMix, refiningNeeds, refiningSite, type RefiningMix, type RefiningState } from '@/modules/industry/domain/plan/refining';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';

/** 买压缩矿自己精炼要用的数据：有哪些矿、产率、税。设施和精炼页共用，技能用计划里的角色 */
export function usePlanRefining(input: { state: Ref<RefiningState>; sites: Ref<FreightSites>; level: (skillID: number) => number; sellPrice: (typeID: number) => number | undefined }) {
  const settings = useRefiningSettings();
  /** 精炼标签页打开着：没启用也要能看到比较结果 */
  const open = ref(false);
  /** 比较自己采矿划不划算时，也要先取矿的价格 */
  const comparing = ref(false);
  /** 成本页要比较买矿精炼划不划算 */
  const saving = ref(false);
  const active = computed(() => open.value || comparing.value || saving.value || input.state.value.enabled);
  const ores = shallowRef<CompressedOre[]>([]);
  const ready = ref(false);
  void loadCompressedOres().then((list) => {
    ores.value = list;
    ready.value = true;
  });
  /** 能靠精炼得到的材料：矿物、卫星矿物、冰产物 */
  const refinable = computed(() => new Set(ores.value.flatMap((ore) => ore.materials.map((material) => material.materialTypeID))));
  /** 要取价的：矿，和精炼得到的全部东西 */
  const typeIDs = computed(() =>
    active.value ? [...new Set(ores.value.flatMap((ore) => [ore.typeID, ...ore.materials.map((material) => material.materialTypeID)]))] : [],
  );
  const tax = computed(() => refiningTax(settings.params));
  const yieldOf = (ore: CompressedOre) =>
    computeYield({
      ...settings.params,
      reprocessing: input.level(REPROCESSING_SKILL_ID),
      efficiency: input.level(REPROCESSING_EFFICIENCY_SKILL_ID),
      oreProcessing: input.level(ore.skillID),
    });
  const mined = computed(() => new Map(Object.entries(input.state.value.mine).map(([typeID, perHour]) => [Number(typeID), { price: input.sellPrice(Number(typeID)) ?? Number.NaN, perHour }])));
  const exclude = computed(() => new Set(input.state.value.exclude));
  const only = computed(() => (input.state.value.items ? new Set(input.state.value.items) : undefined));
  const mixOf = (
    plan: ResolvedPlan,
    prices: ReadonlyMap<number, number>,
    inbound: (typeID: number, to?: number) => number,
    have?: ReadonlyMap<number, number>,
  ): RefiningMix | undefined => {
    if (!ores.value.length) return undefined;
    const place = refiningSite(input.sites.value, input.state.value.place);
    return refiningMix({
      place,
      needs: refiningNeeds(plan, input.sites.value, input.state.value.place),
      ores: ores.value,
      yieldOf,
      tax: tax.value,
      prices,
      inbound: (typeID) => inbound(typeID, place),
      exclude: exclude.value,
      only: only.value,
      have,
      mined: mined.value,
    });
  };
  return { open, comparing, saving, ready, ores, refinable, typeIDs, tax, yieldOf, mixOf };
}
