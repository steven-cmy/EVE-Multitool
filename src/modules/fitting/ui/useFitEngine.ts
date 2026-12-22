import { getTypeDogma } from '@/core/sde';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import { stripTemplateAbyssal } from '@/modules/fitting/domain/model';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { FITTING_SECURITY } from '@/modules/fitting/ui/useConditions';
import { useFitBase } from '@/modules/fitting/ui/useFitBase';

export type FitEngineDeps = Pick<
  ReturnType<typeof useFitBase>,
  | 'hasShip'
  | 'stats'
  | 'launchLimits'
  | 'violations'
  | 'calcError'
  | 'engineStatus'
  | 'drones'
  | 'conditions'
  | 'fighters'
  | 'fit'
  | 'boosterSideEffects'
  | 'abyssalTypes'
  | 'skillStore'
  | 'engineError'
  | 'engineProgress'
  | 'engineStage'
>;

export function useFitEngine(deps: FitEngineDeps) {
  const {
    hasShip,
    stats,
    launchLimits,
    violations,
    calcError,
    engineStatus,
    drones,
    conditions,
    fighters,
    fit,
    boosterSideEffects,
    abyssalTypes,
    skillStore,
    engineError,
    engineProgress,
    engineStage,
  } = deps;
  /* ---------- 计算 ---------- */
  let calcToken = 0;

  /** 装在炮台硬点上的模块（有 turretFitted 效果），电容模拟里同类炮台同时激活 */
  const turretTypes = async (target: EsfFit): Promise<number[]> => {
    const highs = [
      ...new Set(
        target.items.filter((item) => item.slot.type === 'high').map((item) => item.type_id),
      ),
    ];
    const dogma = await Promise.all(highs.map((id) => getTypeDogma(id)));
    return highs.filter((_, index) =>
      (dogma[index]?.dogmaEffects ?? []).some((effect) => effect.effectID === 42),
    );
  };

  /** 按当前的技能、条件和放出的无人机计算任意一个装配 */
  const calculateFit = async (target: EsfFit) => {
    // 发送请求数量，超限部分由 Worker 按当前这艘船的限制裁掉
    const requested = (
      stacks: { typeID: number }[],
      counts: Record<number, number>,
    ): { typeID: number; count: number }[] =>
      stacks
        .map(({ typeID }) => ({ typeID, count: counts[typeID] ?? 0 }))
        .filter((entry) => entry.count > 0);
    const boosterEffects = target.items
      .filter((item) => item.slot.type === 'booster' && item.state !== 'offline')
      .map((item) => ({
        typeID: item.type_id,
        effects: [...boosterSideEffects(item.type_id)],
      }));

    const turrets = await turretTypes(target).catch(() => undefined);
    return getEngineClient().calculate({
      // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
      fit: JSON.parse(JSON.stringify(stripTemplateAbyssal(target, abyssalTypes.value))) as EsfFit,
      skills: { ...skillStore.skills },
      environment: {
        damage_profile: conditions.damageProfile.value,
        reactive_armor: conditions.reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
        security: FITTING_SECURITY,
      },
      drones: requested(drones.value, conditions.activeDrones.value),
      fighters: requested(fighters.value, conditions.activeFighters.value),
      boosterEffects,
      turrets,
      validate: true,
    });
  };

  const recalculate = async () => {
    // 先换 token：切到空标签页后，上一艘船还没返回的结果要丢掉
    const token = ++calcToken;
    if (!hasShip.value) {
      stats.value = undefined;
      launchLimits.value = undefined;
      violations.value = [];
      calcError.value = undefined;
      return;
    }
    if (engineStatus.value !== 'ready') {
      return;
    }
    try {
      const result = await calculateFit(fit.value);
      if (token !== calcToken) {
        return;
      }
      stats.value = result.stats;
      violations.value = result.violations;
      launchLimits.value = result.limits;
      calcError.value = undefined;
    } catch (err) {
      if (token === calcToken) {
        calcError.value = err instanceof Error ? err.message : String(err);
      }
    }
  };

  const loadEngine = async () => {
    engineStatus.value = 'loading';
    engineError.value = undefined;
    engineProgress.value = 0;
    try {
      await getEngineClient().init((stage) => {
        engineStage.value = stage;
        engineProgress.value = stage === 'engine' ? 33 : stage === 'data' ? 66 : 100;
      });
      engineProgress.value = 100;
      engineStatus.value = 'ready';
      void recalculate();
    } catch (err) {
      engineStatus.value = 'error';
      engineError.value = err instanceof Error ? err.message : String(err);
    }
  };
  return { recalculate, loadEngine, calculateFit };
}
