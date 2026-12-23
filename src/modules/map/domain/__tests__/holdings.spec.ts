import { describe, expect, it } from 'vitest';
import { assetLocations, mergeHoldings, placeLocations, type AssetLike } from '../holdings';

const asset = (
  item_id: number,
  location_id: number,
  location_type: string,
  location_flag = 'Hangar',
): AssetLike => ({ item_id, location_id, location_type, location_flag });

describe('assetLocations', () => {
  it('容器和舰船里的东西跟着外层位置走，装备槽不算', () => {
    const { locations, lost } = assetLocations([
      asset(1, 60000004, 'station'),
      asset(2, 1, 'item', 'Cargo'),
      asset(3, 2, 'item'),
      asset(4, 1, 'item', 'HiSlot0'),
      asset(5, 1_000_000_000_001, 'other'),
      asset(6, 999, 'item'),
    ]);
    expect(locations.get(60000004)).toBe(3);
    expect(locations.get(1_000_000_000_001)).toBe(1);
    expect(lost).toBe(1);
  });

  it('父子互相指向时不会死循环', () => {
    const { locations, lost } = assetLocations([asset(1, 2, 'item'), asset(2, 1, 'item')]);
    expect(locations.size).toBe(0);
    expect(lost).toBe(2);
  });
});

describe('placeLocations', () => {
  it('同一星系的位置合并，定位不到的计入 unplaced', () => {
    const result = placeLocations(
      new Map([
        [10, 2],
        [11, 3],
        [12, 4],
      ]),
      (id) => (id === 12 ? undefined : 30000142),
      1,
    );
    expect(result.systems.get(30000142)).toBe(5);
    expect(result.unplaced).toBe(5);
  });
});

describe('mergeHoldings', () => {
  it('多个角色合计并记下各自的数量', () => {
    const merged = mergeHoldings(
      new Map([
        [1, { systems: new Map([[30000142, 2]]), unplaced: 0, updatedAt: 0 }],
        [
          2,
          {
            systems: new Map([
              [30000142, 3],
              [30002187, 1],
            ]),
            unplaced: 0,
            updatedAt: 0,
          },
        ],
        [3, undefined],
      ]),
    );
    expect(merged.get(30000142)?.total).toBe(5);
    expect([...merged.get(30000142)!.byCharacter]).toEqual([
      [1, 2],
      [2, 3],
    ]);
    expect(merged.get(30002187)?.total).toBe(1);
  });
});

describe('assetLocations 带权重', () => {
  it('估值时按权重累加', () => {
    const { locations } = assetLocations(
      [asset(1, 60000004, 'station'), asset(2, 1, 'item', 'Cargo'), asset(3, 60000004, 'station')],
      (row) => row.item_id * 100,
    );
    expect(locations.get(60000004)).toBe(600);
  });
});
