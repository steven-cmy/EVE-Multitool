import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { getTypeDogma } from '@/core/sde';
import type { CalcRequest } from '@/modules/fitting/domain/engine/client';
import type { IncomingRequest } from '@/modules/fitting/domain/engine/incoming';
import { stripTemplateAbyssal } from '@/modules/fitting/domain/model';
import { scenarioOf, withoutScenario } from '@/modules/fitting/domain/scenario';
import { type Conditions, FITTING_SECURITY } from '@/modules/fitting/ui/useConditions';

/** 送给引擎的计算请求怎么拼：装配窗口和副本地图的装配检查共用，两边算出来的才会一样 */

/** 装在炮台硬点上（turretFitted） */
export const TURRET_FITTED = 42;
/** 收割者类末日（doomsdaySlash） */
const DOOMSDAY_SLASH = 6201;

/** 这一排里有哪些装备带着某个效果 */
export async function typesWithEffects(
  target: EsfFit,
  rack: EsfFit['items'][number]['slot']['type'],
) {
  const types = [
    ...new Set(target.items.filter((item) => item.slot.type === rack).map((item) => item.type_id)),
  ];
  const dogma = await Promise.all(types.map((id) => getTypeDogma(id)));
  return (effectID: number) =>
    types.filter((_, index) =>
      (dogma[index]?.dogmaEffects ?? []).some((effect) => effect.effectID === effectID),
    );
}

/**
 * 高槽模块里按效果区分的两类：装在炮台硬点上的（电容模拟里同类炮台同时激活），
 * 和收割者类末日（每个目标只受一次伤害）
 */
export async function highSlotKinds(
  target: EsfFit,
): Promise<{ turrets: number[]; singleHit: number[] }> {
  const having = await typesWithEffects(target, 'high');
  return { turrets: having(TURRET_FITTED), singleHit: having(DOOMSDAY_SLASH) };
}

export interface CalcContext {
  skillStore: { ensureSkillIDs: () => Promise<void>; skillIDs: number[] };
  skills: Record<number, number>;
  conditions: Pick<Conditions, 'reactiveAdapt' | 'structureSecurity'>;
  /** 按什么伤害算 */
  damage: Record<string, number>;
  abyssalTypes: Set<number>;
  isStructureType: (typeID: number) => boolean;
  boosterSideEffects: (typeID: number) => number[];
}

/** 装配上设置的外部影响；建筑不适用 */
async function incomingOf(
  target: EsfFit,
  { skillStore, skills, abyssalTypes, isStructureType }: CalcContext,
): Promise<IncomingRequest | undefined> {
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
      fit: stripTemplateAbyssal(boost.fit, abyssalTypes),
      skills: boost.skills === 'all5' ? all5 : { ...skills },
    })),
  };
}

/** 不含放出的无人机和舰载机 */
export async function calcRequest(target: EsfFit, context: CalcContext): Promise<CalcRequest> {
  const { abyssalTypes, boosterSideEffects, conditions, damage, isStructureType, skills } = context;
  const [kinds, incoming] = await Promise.all([
    highSlotKinds(target).catch(() => undefined),
    incomingOf(target, context),
  ]);
  return {
    // Vue 的 reactive 代理不能 structured-clone，发送前转成纯数据
    fit: JSON.parse(
      JSON.stringify(stripTemplateAbyssal(withoutScenario(target), abyssalTypes)),
    ) as EsfFit,
    skills: { ...skills },
    environment: {
      damage_profile: damage,
      reactive_hardener: conditions.reactiveAdapt.value ? 'damage_profile' : 'do_not_adapt',
      security: isStructureType(target.ship.type_id)
        ? conditions.structureSecurity.value
        : FITTING_SECURITY,
    },
    boosterEffects: target.items
      .filter((item) => item.slot.type === 'booster' && item.state !== 'offline')
      .map((item) => ({ typeID: item.type_id, effects: [...boosterSideEffects(item.type_id)] })),
    turrets: kinds?.turrets,
    singleHit: kinds?.singleHit,
    incoming,
  };
}
