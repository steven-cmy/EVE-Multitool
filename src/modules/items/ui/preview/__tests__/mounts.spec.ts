import { describe, expect, it } from 'vitest';
import type { TurretMount } from '../modelApi';
import { placeTurrets } from '../mounts';

const mount = (name: string): TurretMount => {
  const [, prefix, number] = /^(locator_[a-z]+_)(\d)/.exec(name)!;
  return { name, prefix: prefix!, number: Number(number), transform: [] };
};
const mounts = [
  'locator_turret_1a',
  'locator_turret_1b',
  'locator_turret_2a',
  'locator_turret_3a',
  'locator_launcher_1a',
  'locator_launcher_2a',
].map(mount);
const names = (fitted: [number, string][]) =>
  placeTurrets(
    mounts,
    fitted.map(([slot, kind]) => ({ slot, locator: `locator_${kind}_` })),
  ).map((list) => list.map(({ name }) => name.replace('locator_', '')));

describe('炮台装在船身的哪里', () => {
  it('普通炮台按高槽编号，一个位置可能有两门', () => {
    expect(
      names([
        [1, 'turret'],
        [3, 'turret'],
      ]),
    ).toEqual([['turret_1a', 'turret_1b'], ['turret_3a']]);
  });

  it('发射器依次用专门的位置，用完了改用普通炮台的', () => {
    expect(
      names([
        [1, 'launcher'],
        [2, 'launcher'],
        [3, 'launcher'],
      ]),
    ).toEqual([['launcher_1a'], ['launcher_2a'], ['turret_3a']]);
  });

  it('船上没有这种专门的位置时用普通炮台的', () => {
    expect(names([[2, 'xl']])).toEqual([['turret_2a']]);
  });

  it('没有这个编号的位置就不画', () => {
    expect(names([[8, 'turret']])).toEqual([[]]);
  });
});
