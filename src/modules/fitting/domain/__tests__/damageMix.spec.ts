import { expect, it } from 'vitest';
import { damageMix } from '../damageMix';
import type { CombatWeapon } from '../engine/combat';

const weapon = (kind: CombatWeapon['kind'], volley: number[], cycle = 1000) =>
  ({ kind, volley, cycle, delay: 0 }) as unknown as CombatWeapon;

it('按每秒伤害算占比；有武器时不算无人机，没有武器才算', () => {
  const drone = weapon('drone', [0, 0, 0, 100]);
  // 周期长一倍的只算一半
  expect(
    damageMix([weapon('turret', [100, 0, 0, 0]), weapon('missile', [0, 0, 200, 0], 2000), drone]),
  ).toEqual([0.5, 0, 0.5, 0]);
  expect(damageMix([weapon('breacher', [0, 0, 0, 0]), drone])).toEqual([0, 0, 0, 1]);
  expect(damageMix([])).toBeUndefined();
});
