import { getDogmaEffect, getTypeDogma, type SdeDogmaEffect } from '@/core/sde';

export interface BoosterSideEffect {
  effectID: number;
  name?: SdeDogmaEffect['displayName'];
}

/** 增效剂可能出现的副作用：带“出现几率”属性的那些效果 */
export async function loadSideEffects(typeID: number): Promise<BoosterSideEffect[]> {
  const dogma = await getTypeDogma(typeID);
  const effects = await Promise.all(
    (dogma?.dogmaEffects ?? []).map((entry) => getDogmaEffect(entry.effectID)),
  );
  return effects.flatMap((effect) =>
    effect?.fittingUsageChanceAttributeID === undefined
      ? []
      : [{ effectID: effect.effectID, name: effect.displayName }],
  );
}
