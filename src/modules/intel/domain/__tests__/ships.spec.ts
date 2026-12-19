import { describe, expect, it } from 'vitest';
import type { BattleKillmail } from '@/core/capabilities/kills/types';
import {
  commonFits,
  recentPlaces,
  recentShips,
  shipPilots,
  shipSummary,
  shipsIn,
  type FitSlot,
} from '../ships';
import { kill } from './fixtures';

const ME = 1;

/** 攻击者全部属于军团 500；`ships` 与 `attackers` 一一对应 */
const flown = (
  id: number,
  attackers: number[],
  ships: (number | undefined)[],
  extra: Partial<BattleKillmail> = {},
): BattleKillmail => {
  const base = kill(id, { attackers });
  return {
    ...base,
    attackers: base.attackers.map((a, i) => ({ ...a, shipTypeID: ships[i] })),
    ...extra,
  };
};

describe('shipsIn', () => {
  it('攻击方用 shipTypeID，受害者用受害船，同一角色一封只算一次', () => {
    const base = flown(1, [ME, 2], [11, 12]);
    expect(shipsIn(base, ME, 'characterID')).toEqual([{ characterID: ME, shipTypeID: 11 }]);
    const twice = {
      ...base,
      attackers: [...base.attackers, { ...base.attackers[0]!, shipTypeID: 99 }],
    };
    expect(shipsIn(twice, ME, 'characterID')).toEqual([{ characterID: ME, shipTypeID: 11 }]);
    const lost = kill(2, { victim: ME, attackers: [9] });
    expect(shipsIn(lost, ME, 'characterID')).toEqual([{ characterID: ME, shipTypeID: 587 }]);
  });

  it('排除太空舱、空 shipTypeID 和没有角色 ID 的 NPC', () => {
    const pod = { ...kill(3, { victim: ME, attackers: [9] }) };
    pod.victim = { ...pod.victim, shipTypeID: 670 };
    expect(shipsIn(pod, ME, 'characterID')).toEqual([]);
    expect(shipsIn(flown(4, [ME], [undefined]), ME, 'characterID')).toEqual([]);
    expect(shipsIn(flown(5, [0], [11]), 500, 'corporationID')).toEqual([]);
  });

  it('军团页按角色-击杀计：同军团两个角色各一条', () => {
    expect(shipsIn(flown(6, [ME, 2], [11, 12]), 500, 'corporationID')).toEqual([
      { characterID: ME, shipTypeID: 11 },
      { characterID: 2, shipTypeID: 12 },
    ]);
  });
});

describe('recentShips / recentPlaces', () => {
  const sample = [
    ...Array.from({ length: 6 }, (_, i) => flown(i + 1, [ME], [11], { solarSystemID: 100 })),
    ...Array.from({ length: 3 }, (_, i) => flown(i + 20, [ME], [12], { solarSystemID: 200 })),
    kill(40, { victim: ME, attackers: [9], system: 200 }),
  ];

  it('按出现次数排序，损失的受害船也算', () => {
    expect(recentShips(sample, ME, 'characterID')).toEqual([
      { id: 11, count: 6 },
      { id: 12, count: 3 },
      { id: 587, count: 1 },
    ]);
    expect(recentShips(sample, ME, 'characterID', 2)).toHaveLength(2);
  });

  it('样本少于 10 封返回 undefined', () => {
    expect(recentShips(sample.slice(0, 9), ME, 'characterID')).toBeUndefined();
    expect(recentPlaces(sample.slice(0, 9), () => 1)).toBeUndefined();
  });

  it('星系每封计一次，星域由全部星系汇总', () => {
    const places = recentPlaces(sample, (system) => (system === 100 ? 1 : 2));
    expect(places?.systems).toEqual([
      { id: 100, count: 6 },
      { id: 200, count: 4 },
    ]);
    expect(places?.regions).toEqual([
      { id: 1, count: 6 },
      { id: 2, count: 4 },
    ]);
  });
});

describe('shipSummary / shipPilots', () => {
  const list = [
    flown(1, [ME], [11], { zkb: { totalValue: 100, points: 1, npc: false, solo: true, awox: false, labels: [] } }),
    flown(2, [ME, 2, 3], [11, 12, 12], {
      zkb: { totalValue: 300, points: 1, npc: false, solo: false, awox: false, labels: [] },
    }),
    flown(3, [5], [11]),
    {
      ...kill(4, { victim: ME, attackers: [9] }),
      victim: { characterID: ME, corporationID: 500, shipTypeID: 11, damageTaken: 1 },
      zkb: { totalValue: 50, points: 1, npc: false, solo: false, awox: false, labels: [] },
    } as BattleKillmail,
  ];

  it('击杀、损失、价值、solo 占比和平均人数', () => {
    expect(shipSummary(list, ME, 'characterID', 11)).toEqual({
      kills: 2,
      losses: 1,
      iskKilled: 400,
      iskLost: 50,
      soloShare: 0.5,
      avgPilots: 2,
    });
  });

  it('军团页统计开这艘船的角色', () => {
    expect(shipPilots(list, 500, 'corporationID', 11)).toEqual([
      { id: 1, count: 3 },
      { id: 5, count: 1 },
    ]);
  });
});

describe('commonFits', () => {
  const slotOf = (typeID: number): FitSlot | undefined =>
    ({ 1: 'high', 2: 'high', 3: 'low', 4: 'drone' } as Record<number, FitSlot>)[typeID];
  const loss = (id: number, items: number[]): BattleKillmail => ({
    ...kill(id, { victim: ME, attackers: [9] }),
    victim: { characterID: ME, corporationID: 500, shipTypeID: 11, damageTaken: 1 },
    items: items.map((typeID) => ({ typeID, quantity: 1 })),
  });

  it('损失少于 3 封返回 undefined', () => {
    expect(commonFits([loss(1, [1]), loss(2, [1])], ME, 'characterID', 11, slotOf)).toBeUndefined();
    // 没有物品记录的损失不算
    const bare = { ...loss(3, []), items: undefined };
    expect(
      commonFits([loss(1, [1]), loss(2, [1]), bare], ME, 'characterID', 11, slotOf),
    ).toBeUndefined();
  });

  it('按槽位分组、按出现率排序，忽略不属于任何组的物品和别的船', () => {
    const fits = commonFits(
      [
        loss(1, [1, 3, 99, 1]),
        loss(2, [1, 2, 4]),
        loss(3, [2, 3]),
        { ...loss(4, [2]), victim: { ...loss(4, []).victim, shipTypeID: 12 } },
      ],
      ME,
      'characterID',
      11,
      slotOf,
    );
    expect(fits?.losses).toBe(3);
    expect(fits?.groups.map((g) => g.slot)).toEqual(['high', 'low', 'drone']);
    expect(fits?.groups[0]?.rows).toEqual([
      { typeID: 1, kills: 2, rate: 2 / 3 },
      { typeID: 2, kills: 2, rate: 2 / 3 },
    ]);
    expect(fits?.groups[1]?.rows).toEqual([{ typeID: 3, kills: 2, rate: 2 / 3 }]);
  });
});

describe('recentRows', () => {
  const list = [
    flown(1, [ME], [11]),
    { ...kill(2, { victim: ME, attackers: [9, 8] }) },
    flown(3, [ME, 2], [12, 13]),
    flown(4, [5], [11]),
  ];

  it('击杀和损失混排，只留和该实体有关的前 N 条', async () => {
    const { recentRows } = await import('../ships');
    const rows = recentRows(list.slice(0, 3), ME, 'characterID');
    expect(rows.map((r) => [r.kill.killmailID, r.loss])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ]);
    expect(recentRows(list, ME, 'characterID', 'all', 2)).toHaveLength(2);
  });

  it('可以只看击杀或只看损失，记录该实体的角色船和玩家人数', async () => {
    const { recentRows } = await import('../ships');
    const kills = recentRows(list.slice(0, 3), ME, 'characterID', 'kills');
    expect(kills.map((r) => r.kill.killmailID)).toEqual([1, 3]);
    expect(kills[1]).toMatchObject({ pilots: 2, mine: [{ characterID: ME, shipTypeID: 12 }] });
    const losses = recentRows(list.slice(0, 3), ME, 'characterID', 'losses');
    expect(losses).toHaveLength(1);
    expect(losses[0]).toMatchObject({ loss: true, pilots: 2, mine: [{ characterID: ME, shipTypeID: 587 }] });
  });
});
