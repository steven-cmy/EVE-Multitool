import { describe, expect, it } from 'vitest';
import type { MarketOrder } from '@/core/capabilities/prices';
import { type DungeonDropsFile, dungeonDropsOf } from '../dungeonDrops';
import { missionRewardsOf, type MissionRewardsFile } from '../missionRewards';
import { npcRegions } from '../npcSells';

const order = (location_id: number, system_id: number, price: number): MarketOrder => ({
  is_buy_order: false,
  type_id: 1,
  volume_remain: 1,
  location_id,
  system_id,
  price,
});

describe('NPC 卖单分组', () => {
  it('按星域分，价格低的在前，同一座空间站只留最低价', () => {
    const regions = npcRegions(
      [order(1, 10, 30), order(1, 10, 20), order(2, 10, 40), order(3, 11, 20), order(4, 12, 90)],
      (system) => (system === 11 ? 200 : 100),
    );
    expect(
      regions.map(({ regionID, low, high, stations }) => [regionID, low, high, stations.length]),
    ).toEqual([
      [100, 20, 90, 3],
      [200, 20, 20, 1],
    ]);
    expect(regions[0]!.stations.map(({ price }) => price)).toEqual([20, 40, 90]);
  });
});

describe('任务奖励', () => {
  const file: MissionRewardsFile = {
    names: [{ en: 'Same' }, { en: 'Other' }],
    arcs: [[40, { en: 'Arc' }]],
    missions: [
      [[0, 500001, 1, 50, 3, 500010, 0], [[34, 1, 0, 0]]],
      [[0, 500002, 1, 51, 4, 500011, 0], [[34, 1, 0, 0]]],
      // 看上去和第一条一样，不重复列
      [[0, 500001, 1, 50, 3, 500010, 0], [[34, 1, 0, 0]]],
      [
        [0, 500001, 2, 0, 0, 0, 0],
        [
          [34, 5, 0, 0],
          [35, 1, 0, 0],
        ],
      ],
      [[1, 0, 0, 0, 0, 500021, 40], [[34, 1, 1, 0]]],
      [[1, 0, 0, 0, 0, 0, 0], [[35, 1, 1, 90]]],
    ],
  };

  it('同名同奖励合成一条，势力和等级不同的分别列出', () => {
    const [same, more, other, ...rest] = missionRewardsOf(file, 34);
    expect(rest).toEqual([]);
    expect(same!.variants.map(({ factionID, dungeon }) => [factionID, dungeon])).toEqual([
      [500001, { id: 50, mission: 3 }],
      [500002, { id: 51, mission: 4 }],
    ]);
    expect(more).toMatchObject({ count: 5, minutes: undefined, variants: [{ level: 2 }] });
    expect(more!.variants[0]!.dungeon).toBeUndefined();
    // 限时奖励但没有写时限；“未知”势力不写
    expect(other).toMatchObject({ minutes: 0, variants: [{ siteFactionID: 0, arc: { id: 40 } }] });
    expect(missionRewardsOf(file, 35)[1]!.minutes).toBe(90);
  });
});

describe('副本掉落', () => {
  const file: DungeonDropsFile = {
    names: [{ en: 'Camp' }, { en: 'Depot' }],
    pages: [
      ['Camp', 'u0'],
      ['Depot', 'u1'],
    ],
    npcs: { 5: { en: 'Five' } },
    who: [[5], 'Crate'],
    dungeons: [
      [1, 0, 0, 500010, 0, 0],
      [2, 0, 0, 500010, 0, 0],
      [3, 1, 1, 500011, 4, 30],
    ],
    spots: [
      [0, 2, 0, 0, 0],
      [1, 2, 0, 0, 0],
      [1, -1, 1, 0, 1],
      [2, 0, 1, 1, 0],
    ],
    items: { 60: [0, 1, 2] },
    kinds: [
      [[60, 61], [3]],
      [[61], [0]],
    ],
  };

  it('同名、同一个 wiki 页的几个版本合成一条，同一处只列一次；有固定掉落的在前', () => {
    const [depot, camp, ...rest] = dungeonDropsOf(file, 60);
    expect(rest).toEqual([]);
    expect(depot).toMatchObject({
      versions: [{ id: 3, mission: 30 }],
      level: 4,
      page: { url: 'u1' },
    });
    expect(camp!.versions.map(({ id }) => id)).toEqual([1, 2]);
    expect(
      camp!.places.map(({ dungeonID, room, box, npcs, task }) => [
        dungeonID,
        room,
        box || npcs,
        task,
      ]),
    ).toEqual([
      [1, 2, [{ id: 5, name: { en: 'Five' } }], false],
      [2, undefined, 'Crate', true],
    ]);
    expect(dungeonDropsOf(file, 61).map(({ name }) => name.en)).toEqual(['Depot', 'Camp']);
    expect(dungeonDropsOf(file, 62)).toEqual([]);
  });
});
