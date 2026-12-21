import { describe, expect, it } from 'vitest';
import type { FittingIndexRow } from '@/core/sde';
import { shipAllowed } from '../shipFilter';

describe('shipFilter', () => {
  it('无船体限制时允许', () => {
    const plain: FittingIndexRow = [1, 7, 100, 1, 100, 1, 10, 10, 0, 0, 0, 0];
    expect(shipAllowed(plain, { typeID: 587, groupID: 25 })).toBe(true);
  });

  it('canFitShipType 白名单', () => {
    const capital: FittingIndexRow = [62628, 7, 4174, 0, 2815, 1, 20, 50, 0, [28606], 0, 0];
    expect(shipAllowed(capital, { typeID: 587, groupID: 25 })).toBe(false);
    expect(shipAllowed(capital, { typeID: 28606, groupID: 30 })).toBe(true);
  });

  it('canFitShipGroup 白名单', () => {
    const grouped: FittingIndexRow = [1, 7, 1, 0, 1, 1, 1, 1, 0, 0, [25], 0];
    expect(shipAllowed(grouped, { typeID: 587, groupID: 25 })).toBe(true);
    expect(shipAllowed(grouped, { typeID: 600, groupID: 26 })).toBe(false);
  });

  it('类型和船组同时存在时任一匹配即可', () => {
    const both: FittingIndexRow = [1, 7, 1, 0, 1, 1, 1, 1, 0, [28606], [25], 0];
    expect(shipAllowed(both, { typeID: 587, groupID: 25 })).toBe(true);
    expect(shipAllowed(both, { typeID: 28606, groupID: 30 })).toBe(true);
    expect(shipAllowed(both, { typeID: 600, groupID: 26 })).toBe(false);
  });

  it('改装件尺寸不一致时不允许', () => {
    const rig: FittingIndexRow = [1, 7, 1, 0, 1, 4, 1, 1, 1, 0, 0, 2];
    expect(shipAllowed(rig, { typeID: 587, groupID: 25, rigSize: 1 }, 'rig')).toBe(false);
    expect(shipAllowed(rig, { typeID: 587, groupID: 25, rigSize: 2 }, 'rig')).toBe(true);
  });

  const module_ = (category: number, capital: number): FittingIndexRow => [
    1,
    category,
    1,
    1,
    1,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    capital,
  ];
  const frigate = { typeID: 587, groupID: 25, categoryID: 6, capital: false };
  const carrier = { typeID: 23757, groupID: 547, categoryID: 6, capital: true };
  const citadel = { typeID: 35832, groupID: 1657, categoryID: 65, capital: true };

  it('旗舰尺寸装备只能装在旗舰上', () => {
    expect(shipAllowed(module_(7, 1), frigate)).toBe(false);
    expect(shipAllowed(module_(7, 1), carrier)).toBe(true);
    expect(shipAllowed(module_(7, 0), frigate)).toBe(true);
  });

  it('建筑装备和舰船装备不能互换', () => {
    expect(shipAllowed(module_(66, 0), frigate)).toBe(false);
    expect(shipAllowed(module_(66, 0), citadel)).toBe(true);
    expect(shipAllowed(module_(7, 0), citadel)).toBe(false);
  });

  // 子系统限定船型（fitsToShipType）：Tengu 29984 / Legion 29986 / Proteus 29988 / Loki 29990
  const subsystem = (fitsTo: number): FittingIndexRow => [
    45586,
    32,
    954,
    14,
    1126,
    5,
    0,
    0,
    0,
    0,
    0,
    0,
    45586,
    0,
    0,
    fitsTo,
  ];
  const T3 = [
    { name: 'Tengu', typeID: 29984 },
    { name: 'Legion', typeID: 29986 },
    { name: 'Proteus', typeID: 29988 },
    { name: 'Loki', typeID: 29990 },
  ];

  for (const hull of T3) {
    it(`${hull.name} 的子系统只对自己的船型开放`, () => {
      for (const other of T3) {
        const allowed = shipAllowed(
          subsystem(hull.typeID),
          { typeID: other.typeID, groupID: 963 },
          'subsystem',
        );
        expect(allowed).toBe(other.typeID === hull.typeID);
      }
    });
  }

  it('子系统限制与船型/船组限制同时成立', () => {
    const both: FittingIndexRow = [
      1,
      32,
      954,
      14,
      1126,
      5,
      0,
      0,
      0,
      [29984, 29986],
      0,
      0,
      1,
      0,
      0,
      29984,
    ];
    expect(shipAllowed(both, { typeID: 29984, groupID: 963 }, 'subsystem')).toBe(true);
    expect(shipAllowed(both, { typeID: 29986, groupID: 963 }, 'subsystem')).toBe(false);
  });

  it('旧索引没有子系统限制列时不拦截', () => {
    const legacy: FittingIndexRow = [45586, 32, 954, 14, 1126, 5, 0, 0, 0, 0, 0, 0];
    expect(shipAllowed(legacy, { typeID: 29984, groupID: 963 }, 'subsystem')).toBe(true);
  });
});
