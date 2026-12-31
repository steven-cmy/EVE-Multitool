import { getEngineClient, type CalcRequest } from '@/modules/fitting/domain/engine/client';
import { stripTemplateAbyssal } from '@/modules/fitting/domain/model';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { FITTING_SECURITY } from '@/modules/fitting/ui/useConditions';
import { withoutScenario } from '@/modules/fitting/domain/scenario';
import type { CombatProfile } from '@/modules/fitting/domain/engine/combat';
import { calcRequest, highSlotKinds } from '@/modules/fitting/ui/calcRequest';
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
  | 'isStructureType'
  | 'skillStore'
  | 'skills'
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
    isStructureType,
    skillStore,
    skills,
    engineError,
    engineProgress,
    engineStage,
  } = deps;
  /* ---------- 计算 ---------- */
  let calcToken = 0;

  /** 按当前的技能、条件和放出的无人机计算任意一个装配；`combat` 另外给出伤害图用的数据 */
  const calculateFit = async (
    target: EsfFit,
    options: Pick<CalcRequest, 'combat' | 'impact'> = {},
  ) => {
    // 发送请求数量，超限部分由 Worker 按当前这艘船的限制裁掉
    const requested = (
      stacks: { typeID: number; key?: string }[],
      counts: Record<string, number>,
    ): { typeID: number; key?: string; count: number }[] =>
      stacks
        .map(({ typeID, key }) => ({ typeID, key, count: counts[key ?? typeID] ?? 0 }))
        .filter((entry) => entry.count > 0);
    return getEngineClient().calculate({
      ...(await calcRequest(target, {
        skillStore,
        skills: skills.value,
        conditions,
        damage: conditions.damageProfile.value,
        abyssalTypes: abyssalTypes.value,
        isStructureType,
        boosterSideEffects,
      })),
      drones: requested(drones.value, conditions.activeDrones.value),
      fighters: requested(fighters.value, conditions.activeFighters.value),
      validate: true,
      combat: options.combat,
      impact: options.impact,
    });
  };

  /**
   * 伤害图里当目标的装配：指定技能、和当前装配处在同样的环境里，不放无人机。
   * 反应装甲按均匀伤害适应（对手打什么伤害由曲线决定，这里不来回迭代）。
   */
  const combatOfTarget = async (
    target: EsfFit,
    targetSkills: 'all5' | 'current',
    environment: number[],
  ): Promise<CombatProfile | undefined> => {
    const isStructure = isStructureType(target.ship.type_id);
    const [kinds] = await Promise.all([
      highSlotKinds(target).catch(() => undefined),
      targetSkills === 'all5' ? skillStore.ensureSkillIDs().catch(() => undefined) : undefined,
    ]);
    const result = await getEngineClient().calculate({
      fit: stripTemplateAbyssal(withoutScenario(target), abyssalTypes.value),
      skills:
        targetSkills === 'all5'
          ? Object.fromEntries(skillStore.skillIDs.map((id) => [id, 5]))
          : { ...skills.value },
      environment: {
        damage_profile: { em: 0.25, thermal: 0.25, kinetic: 0.25, explosive: 0.25 },
        reactive_hardener: 'damage_profile',
        security: isStructure ? conditions.structureSecurity.value : FITTING_SECURITY,
      },
      turrets: kinds?.turrets,
      singleHit: kinds?.singleHit,
      incoming:
        environment.length > 0 && !isStructure
          ? { environment: [...environment], links: [], fits: [] }
          : undefined,
      validate: false,
      combat: true,
    });
    return result.combat;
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
  return { recalculate, loadEngine, calculateFit, combatOfTarget };
}
