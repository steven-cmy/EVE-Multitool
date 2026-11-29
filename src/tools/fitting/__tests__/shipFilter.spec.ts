import { describe, expect, it } from 'vitest';
import type { FittingIndexRow } from '@/api/sde';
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
});
