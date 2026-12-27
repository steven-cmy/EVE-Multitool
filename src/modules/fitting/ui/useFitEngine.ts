import { getTypeDogma } from '@/core/sde';
import { getEngineClient, type CalcRequest } from '@/modules/fitting/domain/engine/client';
import { stripTemplateAbyssal } from '@/modules/fitting/domain/model';
import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { FITTING_SECURITY } from '@/modules/fitting/ui/useConditions';
import { scenarioOf, withoutScenario } from '@/modules/fitting/domain/scenario';
import type { CombatProfile } from '@/modules/fitting/domain/engine/combat';
import type { IncomingRequest } from '@/modules/fitting/domain/engine/incoming';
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

  /**
   * 高槽模块里按效果区分的两类：装在炮台硬点上的（turretFitted，电容模拟里同类炮台同时激活），
   * 和收割者类末日（doomsdaySlash，每个目标只受一次伤害）
   */
  const highSlotKinds = async (
    target: EsfFit,
  ): Promise<{ turrets: number[]; singleHit: number[] }> => {
    const highs = [
      ...new Set(
        target.items.filter((item) => item.slot.type === 'high').map((item) => item.type_id),
      ),
    ];
    const dogma = await Promise.all(highs.map((id) => getTypeDogma(id)));
    const having = (effectID: number) =>
      highs.filter((_, index) =>
        (dogma[index]?.dogmaEffects ?? []).some((effect) => effect.effectID === effectID),
      );
    return { turrets: having(42), singleHit: having(6201) };
  };

  /** 装配上设置的外部影响；建筑不适用 */
  const incomingOf = async (target: EsfFit): Promise<IncomingRequest | undefined> => {
    const scenario = scenarioOf(target);
    const boosts = (scenario.boosts ?? []).filter((boost) => !boost.off);
    const environment = scenario.environment ?? [];
    if ((boosts.length === 0 && environment.length === 0) || isStructureType(target.ship.type_id)) {
      return undefined;
    }
    const fits = boosts.filter((boost) => boost.kind === 'fit');
    if (fits.some((boost) => boost.skills === 'all5')) {
      await skillStore.ensureSkillIDs().catch(() => undefined);
    }
    const all5 = Object.fromEntries(skillStore.skillIDs.map((id) => [id, 5]));
    return {
      environment: [...environment],
      links: boosts.filter((boost) => boost.kind === 'links'),
      fits: fits.map((boost) => ({
        fit: stripTemplateAbyssal(boost.fit, abyssalTypes.value),
        skills: boost.skills === 'all5' ? all5 : { ...skills.value },
      })),
    };
  };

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
    const boosterEffects = target.items
      .filter((item) => item.slot.type === 'booster' && item.state !== 'offline')
      .map((item) => ({
        typeID: item.type_id,
        effects: [...boosterSideEffects(item.type_id)],
      }));

    const [kinds, incoming] = await Promise.all([
      highSlotKinds(target).catch(() => undefined),
      incomingOf(target),
    ]);
    return getEngineClient().calculate({
      // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
      fit: JSON.parse(
        JSON.stringify(stripTemplateAbyssal(withoutScenario(target), abyssalTypes.value)),
      ) as EsfFit,
      skills: { ...skills.value },
      environment: {
        damage_profile: conditions.damageProfile.value,
        reactive_armor: conditions.reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
        security: isStructureType(target.ship.type_id)
          ? conditions.structureSecurity.value
          : FITTING_SECURITY,
      },
      drones: requested(drones.value, conditions.activeDrones.value),
      fighters: requested(fighters.value, conditions.activeFighters.value),
      boosterEffects,
      turrets: kinds?.turrets,
      singleHit: kinds?.singleHit,
      incoming,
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
        reactive_armor: 'damage_profile',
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
