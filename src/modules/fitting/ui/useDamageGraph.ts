import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import type { CombatProfile } from '@/modules/fitting/domain/engine/combat';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import { defaultGraph, type FitTarget } from '@/modules/fitting/domain/graphSettings';
import type { Scenario } from '@/modules/fitting/domain/scenario';
import { keepOnBack } from '@/shared/back/pageMemory';

export type DamageGraphDeps = {
  fit: Ref<EsfFit>;
  stats: Ref<FitStats | undefined>;
  scenario: Ref<Scenario>;
  /** 当前用的技能等级（含临时改动） */
  skills: Ref<Record<number, number>>;
} & Pick<ReturnType<typeof useFitEngine>, 'calculateFit' | 'combatOfTarget'>;

/** DPS 模拟窗口：打开时才计算当前装配和目标装配的战斗数据，装配每次重算后跟着更新 */
export function useDamageGraph(deps: DamageGraphDeps) {
  const { fit, stats, scenario, skills, calculateFit, combatOfTarget } = deps;

  const showGraph = ref(false);
  keepOnBack('fit.graph', showGraph);
  const graph = computed(() => scenario.value.graph ?? defaultGraph());
  const attacker = shallowRef<CombatProfile>();
  /** 和 graph.targets 一一对应；预设目标和算不出来的是 undefined */
  const targetProfiles = shallowRef<(CombatProfile | undefined)[]>([]);
  const graphError = ref<string>();

  let attackerToken = 0;
  watch(
    [showGraph, stats],
    async () => {
      const token = ++attackerToken;
      if (!showGraph.value || !stats.value) {
        attacker.value = undefined;
        return;
      }
      try {
        const { combat } = await calculateFit(fit.value, { combat: true });
        if (token === attackerToken) {
          attacker.value = combat;
          graphError.value = undefined;
        }
      } catch (error) {
        if (token === attackerToken) {
          graphError.value = error instanceof Error ? error.message : String(error);
        }
      }
    },
    { immediate: true },
  );

  /** 只有目标的装配、技能或环境变了才重算，改抗性层之类的不用 */
  const targetKey = computed(() =>
    showGraph.value
      ? JSON.stringify([
          graph.value.targets.map((target) =>
            target.kind === 'fit'
              ? [target.fit, target.skills === 'current' ? skills.value : target.skills]
              : null,
          ),
          scenario.value.environment ?? [],
        ])
      : '',
  );
  let targetToken = 0;
  watch(
    targetKey,
    async (key) => {
      const token = ++targetToken;
      if (!key) {
        targetProfiles.value = [];
        return;
      }
      const environment = scenario.value.environment ?? [];
      const load = (target: FitTarget) =>
        combatOfTarget(target.fit, target.skills, environment).catch(() => undefined);
      const profiles = await Promise.all(
        graph.value.targets.map((target) => (target.kind === 'fit' ? load(target) : undefined)),
      );
      if (token === targetToken) {
        targetProfiles.value = profiles;
      }
    },
    { immediate: true },
  );

  return { showGraph, graph, attacker, targetProfiles, graphError };
}
