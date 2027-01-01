import type { DamageShares } from './damageProfiles';
import type { CombatWeapon } from './engine/combat';

const DRONES: ReadonlySet<CombatWeapon['kind']> = new Set(['drone', 'fighter']);

/**
 * 一套装配打出去的伤害里四种各占几成：按武器算，没有武器时按无人机、舰载机。
 * 都没有，或者只有按血量比例扣血的武器时没有
 */
export function damageMix(weapons: readonly CombatWeapon[]): DamageShares | undefined {
  const sumOf = (list: readonly CombatWeapon[]) => {
    const sum = [0, 0, 0, 0];
    for (const { volley, cycle, delay } of list)
      if (cycle + delay > 0) volley.forEach((value, i) => (sum[i]! += value / (cycle + delay)));
    const all = sum.reduce((a, b) => a + b, 0);
    return all > 0 ? (sum.map((value) => value / all) as unknown as DamageShares) : undefined;
  };
  return (
    sumOf(weapons.filter(({ kind }) => !DRONES.has(kind))) ??
    sumOf(weapons.filter(({ kind }) => DRONES.has(kind)))
  );
}
