import { computed, shallowRef, type Ref } from 'vue';
import { getPlanetSchematics } from '@/core/sde';
import { buildPiGraph, type PiGraph } from '@/shared/planetary/graph';
import { piSetup } from '@/shared/planetary/setup';
import { maxColonies, PI_SKILL } from '@/shared/planetary/skills';
import { highsecPocoRatePercent } from '@/shared/planetary/tax';
import { planetaryColonies, planetaryRecipes, planetaryTaxes, type PlanetaryRules } from '@/modules/industry/domain/plan/planetary';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';

/** 计划里的行星开发：配方来自 SDE；税率、采集产量和要不要跨行星运输跟行星开发页共用，技能用计划的角色 */
export function usePlanPlanetary(input: { level: (skillID: number) => number; days: Ref<number> }) {
  const setup = piSetup();
  const graph = shallowRef<PiGraph>();
  const load = async () => {
    // 读不到时行星产物只能买，别的照常
    graph.value ??= await getPlanetSchematics().then(buildPiGraph, () => undefined);
  };
  const recipes = computed(() => (graph.value ? planetaryRecipes(graph.value) : []));
  const taxPercent = computed(() => (setup.taxMode === 'highsec' ? highsecPocoRatePercent(setup.taxPercent, input.level(PI_SKILL.customsCodeExpertise)) : setup.taxPercent));
  const rules = computed<PlanetaryRules | undefined>(
    () => graph.value && { graph: graph.value, tax: { ratePercent: taxPercent.value, viaCommandCenter: setup.viaCommandCenter }, shipped: setup.shipped },
  );
  const taxesOf = (plan: ResolvedPlan) => rules.value && planetaryTaxes(plan, rules.value);
  const coloniesOf = (plan: ResolvedPlan) =>
    rules.value &&
    planetaryColonies(plan, rules.value, {
      days: input.days.value,
      ccLevel: input.level(PI_SKILL.commandCenterUpgrades),
      extractPerHourPerEcu: setup.extractPerEcu,
      headsPerEcu: setup.headsPerEcu,
    });
  const colonyLimit = computed(() => maxColonies(input.level(PI_SKILL.interplanetaryConsolidation)));
  const setShipped = (typeID: number, shipped: boolean) => (setup.shipped = { ...setup.shipped, [typeID]: shipped });
  return { graph, load, recipes, rules, taxPercent, taxesOf, coloniesOf, colonyLimit, setShipped };
}
