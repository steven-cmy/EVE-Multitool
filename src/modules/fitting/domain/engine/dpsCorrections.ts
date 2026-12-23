import type { Calculation, Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { esfAttribute } from './esfAttributes';

/**
 * 引擎 DPS 少算或多算的几种情况，在引擎结果上补正（以 PyFa 的结果为准对照过，见 pyfa.spec.ts）：
 *
 * - 长枪（Disruptive Lance）：伤害分多跳打出，引擎只算了一跳。
 * - 重新激活延迟（炸弹、防御导弹等）：引擎的 DPS 没算两次激活之间的强制等待。
 * - 三神裔武器：DPS 按满充能算，齐射却按未充能算；齐射也改成满充能，和 DPS 一致。
 * - 计入换弹的 DPS：弹夹发数按未加成的容量除以弹药体积取整，再除以每发耗弹数（引擎用了加成后的
 *   容量且没取整，例如 17.25 发）。
 * - 舰载机计入换弹的 DPS：引擎只算了主攻击，导弹能力被当成 0。导弹打完一轮，整个中队回舰补给，
 *   期间主攻击也停下；补给时间按 SDE 的加油时间加每发导弹的补给时间。取“只用主攻击一直打”和
 *   “导弹打完回舰”两种打法里较高的一种。
 */
export interface DpsCorrection {
  /** 加到不计换弹的 DPS 上 */
  dps: number;
  /** 加到计入换弹的 DPS 上（不含舰载机，舰载机单独给出） */
  dpsWithReload: number;
  /** 加到齐射上 */
  volley: number;
  /** 舰载机计入换弹的 DPS（整个装配合计） */
  fighterReload: number;
  /** 引擎算的舰载机计入换弹 DPS（已含在引擎的总数里，要先减掉） */
  fighterReloadFromEngine: number;
}

export const NO_CORRECTION: DpsCorrection = {
  dps: 0,
  dpsWithReload: 0,
  volley: 0,
  fighterReload: 0,
  fighterReloadFromEngine: 0,
};

const ATTRIBUTE = {
  speed: 51,
  duration: 73,
  reloadTime: 1795,
  capacity: 38,
  volume: 161,
  chargeRate: 56,
  moduleReactivationDelay: 669,
  doomsdayDamageDuration: 2264,
  doomsdayDamageCycleTime: 2265,
  fighterSquadronRole: 2270,
  fighterAbilityMissilesDuration: 2182,
  fighterAbilityAttackMissileDuration: 2233,
  fighterRefuelingTime: 2426,
} as const;

/**
 * 舰载机导弹能力一轮能打几发、每发回舰补给要多久。SDE 里没有这项数据，按中队角色取游戏里的数值
 * （和 PyFa 用的数值相同）。角色：1 制空、2 轻型攻击、4 重型攻击、5 重型远程。
 */
export const FIGHTER_MISSILES: Record<number, { shots: number; rearmPerShot: number }> = {
  2: { shots: 12, rearmPerShot: 4000 },
  4: { shots: 6, rearmPerShot: 6000 },
  5: { shots: 3, rearmPerShot: 20000 },
};

const MODULE_RACKS = new Set(['high', 'medium', 'low']);

type Attributes = Map<number, { base: number; value: number }>;

/** 一个弹夹能打几发：未加成的容量 ÷ 弹药体积取整，再按每发耗弹数取整；不用弹药的返回 undefined */
export function shotsPerClip(
  module: Attributes,
  charge: Attributes | undefined,
): number | undefined {
  const capacity = module.get(ATTRIBUTE.capacity)?.base ?? 0;
  const volume = charge?.get(ATTRIBUTE.volume)?.base ?? 0;
  const rate = module.get(ATTRIBUTE.chargeRate)?.value ?? 0;
  if (capacity <= 0 || volume <= 0 || rate <= 0) {
    return undefined;
  }
  // SDE 的体积是单精度浮点（0.05 存成 0.0500000007），先保留 7 位有效数字再取整
  const charges = Math.floor(Number((capacity / volume).toPrecision(7)));
  return Math.floor(charges / rate);
}

export function correctDps(
  fit: EsfFit,
  calculation: Calculation,
  /** 收割者类末日：伤害持续期间每个目标只受一次伤害（PyFa 同样只算一次） */
  singleHit: ReadonlySet<number> = new Set(),
): DpsCorrection {
  const correction: DpsCorrection = { ...NO_CORRECTION };
  const dpsId = esfAttribute('damagePerSecondWithoutReload');
  const reloadId = esfAttribute('damagePerSecondWithReload');

  fit.items.forEach((item, index) => {
    const attributes = calculation.items[index]?.attributes;
    if (!attributes) {
      return;
    }
    const value = (id: number): number => attributes.get(id)?.value ?? 0;

    if (item.slot.type === 'fighter_tube') {
      // 每架的数值；主攻击不需要弹药，导弹打完一轮要回舰
      const attack = value(esfAttribute('fighterAbilityAttackMissileDamagePerSecond'));
      const missiles = value(esfAttribute('fighterAbilityMissilesDamagePerSecond'));
      const rule = FIGHTER_MISSILES[value(ATTRIBUTE.fighterSquadronRole)];
      const missileCycle = value(ATTRIBUTE.fighterAbilityMissilesDuration);
      const attackCycle = value(ATTRIBUTE.fighterAbilityAttackMissileDuration);
      let perFighter = attack + missiles;
      if (missiles > 0 && rule && missileCycle > 0) {
        // 导弹打完一轮的时间里主攻击能打几发（最后不满一个周期也算一发）
        const firing = rule.shots * missileCycle;
        const attackShots = attackCycle > 0 ? Math.ceil(firing / attackCycle - 1e-9) : 0;
        const away = value(ATTRIBUTE.fighterRefuelingTime) + rule.rearmPerShot * rule.shots;
        const damage = attack * attackCycle * attackShots + missiles * firing;
        perFighter = Math.max(attack, damage / (firing + away));
      }
      correction.fighterReload += perFighter * (item.quantity ?? 1);
      correction.fighterReloadFromEngine += value(reloadId) * (item.quantity ?? 1);
      return;
    }

    if (!MODULE_RACKS.has(item.slot.type)) {
      return;
    }
    const dps = value(dpsId);
    if (dps <= 0) {
      return;
    }
    const cycle = Math.max(value(ATTRIBUTE.speed), value(ATTRIBUTE.duration));

    const lasting = value(ATTRIBUTE.doomsdayDamageDuration);
    const tick = value(ATTRIBUTE.doomsdayDamageCycleTime);
    if (lasting > 0 && tick > 0 && !singleHit.has(item.type_id)) {
      const extra = dps * (lasting / tick - 1);
      correction.dps += extra;
      correction.dpsWithReload += extra;
      return;
    }

    const delay = value(ATTRIBUTE.moduleReactivationDelay);
    if (delay > 0 && cycle > 0) {
      const volley = (dps * cycle) / 1000;
      const sustained = (volley * 1000) / (cycle + delay);
      correction.dps += sustained - dps;
      // 换弹时间不超过等待时间时，换弹不影响输出；否则每打完一个弹夹多等一段
      const reload = value(ATTRIBUTE.reloadTime);
      const shots = Math.floor(value(esfAttribute('chargeAmount')));
      let withReload = sustained;
      if (reload > delay && shots > 0) {
        withReload = (volley * shots * 1000) / (shots * cycle + (shots - 1) * delay + reload);
      }
      correction.dpsWithReload += withReload - value(reloadId);
      return;
    }

    // 弹夹发数（重新激活延迟的武器上面已经单独算过）
    const clip = value(esfAttribute('chargeAmount'));
    const shots = shotsPerClip(attributes, calculation.items[index]?.charge?.attributes);
    const reloadTime = value(ATTRIBUTE.reloadTime);
    const withReload = value(reloadId);
    if (
      shots !== undefined &&
      clip > 0 &&
      shots !== clip &&
      reloadTime > 0 &&
      cycle > 0 &&
      withReload > 0
    ) {
      const ratio = ((shots / (shots * cycle + reloadTime)) * (clip * cycle + reloadTime)) / clip;
      correction.dpsWithReload += withReload * (ratio - 1);
    }

    const spool = value(esfAttribute('spoolMultiplier'));
    if (spool > 1 && cycle > 0) {
      const spooledVolley = (dps * cycle) / 1000;
      correction.volley += spooledVolley - spooledVolley / spool;
    }
  });
  return correction;
}
