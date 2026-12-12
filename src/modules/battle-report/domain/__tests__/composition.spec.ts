import { describe, expect, it } from 'vitest';
import { buildComposition } from '../composition';
import type { ShipTech } from '../shipTech';

const groups = new Map([
  [1, { groupID: 10, name: 'Battleship' }],
  [2, { groupID: 10, name: 'Battleship' }],
  [3, { groupID: 20, name: 'Logistics' }],
]);

describe('buildComposition', () => {
  it('按舰种汇总艘数，舰种按体积从大到小，组内按艘数，胶囊不计，查不到分类的归到未知', () => {
    const result = buildComposition(
      [
        { shipTypeID: 1, pilots: 3, losses: 1 },
        { shipTypeID: 2, pilots: 5, losses: 0 },
        { shipTypeID: 3, pilots: 4, losses: 2 },
        { shipTypeID: 670, pilots: 9, losses: 9 },
        { shipTypeID: 99, pilots: 1, losses: 0 },
      ],
      groups,
      'Unknown',
      new Map([
        [1, 486_000],
        [2, 500_000],
        [3, 92_000],
      ]),
    );
    expect(result.map((g) => [g.name, g.count, g.lost])).toEqual([
      ['Battleship', 8, 1],
      ['Logistics', 4, 2],
      ['Unknown', 1, 0],
    ]);
    expect(result[0]!.types.map((t) => t.shipTypeID)).toEqual([2, 1]); // 5 艘在前，3 艘在后
    // 没有体积数据的未知舰种排在最后，即使它的艘数比后勤少
    expect(result.map((g) => g.name)).toEqual(['Battleship', 'Logistics', 'Unknown']);
  });

  it('T2 舰种和各船型的角标取自科技等级表', () => {
    const tech: ShipTech = {
      byType: new Map([
        [3, 't2' as const],
        [1, 'faction' as const],
      ]),
      t2Groups: new Set([20]),
    };
    const result = buildComposition(
      [
        { shipTypeID: 1, pilots: 1, losses: 0 },
        { shipTypeID: 3, pilots: 2, losses: 0 },
      ],
      groups,
      'Unknown',
      new Map(),
      tech,
    );
    const logistics = result.find((g) => g.name === 'Logistics')!;
    expect(logistics.t2).toBe(true);
    expect(logistics.types[0]!.tech).toBe('t2');
    const battleship = result.find((g) => g.name === 'Battleship')!;
    expect(battleship.t2).toBe(false);
    expect(battleship.types[0]!.tech).toBe('faction');
  });
});
