// @vitest-environment node
import { expect, it } from 'vitest';
import {
  ABILITIES as MADE,
  createNpcsCollector,
  npcStats,
} from '../../../../../scripts/dungeonNpcs.mjs';
import { ABILITIES, dps, type NpcStats, reach, totalHp, weakest } from '../spawns';

type Dogma = { attributes: Map<number, number>; effects: Set<number> };
const dogma = (attributes: Record<number, number>, ...effects: number[]): Dogma => ({
  attributes: new Map(Object.entries(attributes).map(([id, value]) => [Number(id), value])),
  effects: new Set(effects),
});
const effects = new Map(
  [
    {
      effectID: 563,
      rangeAttributeID: 103,
      durationAttributeID: 505,
      npcUsageChanceAttributeID: 504,
    },
    {
      effectID: 575,
      rangeAttributeID: 514,
      durationAttributeID: 513,
      npcUsageChanceAttributeID: 512,
    },
    {
      effectID: 5928,
      rangeAttributeID: 103,
      durationAttributeID: 505,
      npcUsageChanceAttributeID: 504,
    },
    { effectID: 6745, rangeAttributeID: 2507, durationAttributeID: 2506 },
    { effectID: 6744, rangeAttributeID: 2504, durationAttributeID: 2503 },
  ].map((effect) => [effect.effectID, effect]),
);
const ROCKET = dogma({ 114: 10, 118: 0, 37: 1000, 281: 5000 });
const read = (one: Dogma) =>
  npcStats(one, {
    effects,
    defaults: new Map(),
    dogmaOf: (id: number) => (id === 210 ? ROCKET : undefined),
  }) as unknown as NpcStats;

it('页面里抄的能力清单和生成脚本一样', () => {
  expect([...ABILITIES]).toEqual(Object.keys(MADE));
});

it('Centii Butcher：炮的射程是最佳加失准；写着导弹周期却没有导弹效果，不算有导弹', () => {
  const stats = read(
    dogma(
      {
        263: 250,
        265: 300,
        9: 250,
        267: 0.91,
        114: 6,
        118: 5,
        64: 3.75,
        51: 3000,
        54: 10000,
        158: 4000,
        506: 1,
        507: 210,
        481: 9000,
        37: 440,
      },
      10,
    ),
  );
  expect([totalHp(stats), reach(stats), stats.bounty, stats.speed]).toEqual([
    800, 14000, 9000, 440,
  ]);
  expect(dps(stats)[0]).toBeCloseTo(13.75);
  expect(stats.missile).toBeUndefined();
  // 没有写的抗性是 0%
  expect(stats.resists[1]).toEqual([9, 0, 0, 0]);
  expect(weakest(stats)).toEqual(['thermal', 'kinetic', 'explosive']);
});

it('导弹伤害从那枚导弹取，乘怪的倍数', () => {
  const { missile } = read(dogma({ 506: 2000, 507: 210, 212: 1.5, 645: 2 }, 569));
  expect(missile).toEqual({
    type: 210,
    range: 10000,
    shot: [15, 0, 0, 0],
    cycle: 2000,
    speed: 2000,
  });
});

it('几率是 0 的不算有这个能力，大于 1 的按 100%；新旧两套效果都认', () => {
  const web = (chance: number) =>
    read(dogma({ 20: -50, 514: 10000, 513: 5000, 512: chance }, 575)).abilities;
  expect(web(0)).toBeUndefined();
  expect(web(50)).toEqual({ web: { strength: [-50], range: 10000, cycle: 5000, chance: 1 } });
  expect(read(dogma({ 105: 1, 103: 7500, 504: 0 }, 563)).abilities).toBeUndefined();
  const all = (...ids: number[]) =>
    Object.keys(read(dogma({ 105: 1, 504: 0.5, 2509: 2, 2510: 1 }, ...ids)).abilities ?? {});
  expect([all(563), all(6744), all(5928), all(6745)]).toEqual([
    ['disrupt'],
    ['disrupt'],
    ['scram'],
    ['scram'],
  ]);
});

it('炮的周期大得没有意义、伤害全是 0 时没有炮；分解炮台写最高几倍', () => {
  expect(read(dogma({ 114: 5, 51: 2e7 }, 10)).gun).toBeUndefined();
  expect(read(dogma({ 51: 3000 }, 10)).gun).toBeUndefined();
  const ramped = read(dogma({ 118: 10, 51: 1000, 54: 5000, 2734: 1.5 }, 6995));
  expect(dps(ramped)).toEqual([10, 25]);
});

it('只收 spawns.json 里的怪、掉落的名字和全部炮台；掉落的一类按市场分组的第二级分段', () => {
  const collector = createNpcsCollector({
    kinds: [{ types: [30, 31] }, { types: [31, 32] }],
    dungeons: {
      1: { groups: [{ rats: [{ types: [5, [6, 7]], drops: [{ types: [9] }] }] }] },
    },
  });
  for (const [marketGroupID, parentGroupID, en] of [
    [1, undefined, 'Equipment'],
    [2, 1, 'Shield'],
    [3, 2, 'Boosters'],
    [4, 3, 'Medium'],
    [5, 1, 'Drones'],
  ] as const)
    collector.addMarketGroup({ marketGroupID, parentGroupID, name: { en } });
  for (const [typeID, marketGroupID] of [
    [30, 4],
    [31, 3],
    [32, 5],
  ] as const)
    collector.addType({ typeID, groupID: 2, marketGroupID, name: { en: `T${typeID}` } }, 7);
  for (const [typeID, groupID, category] of [
    [5, 1, 11],
    [6, 1, 11],
    [8, 1, 11],
    [9, 2, 17],
    [20, 383, 11],
  ] as const)
    collector.addType({ typeID, groupID, name: { en: `T${typeID}`, zh: `T${typeID}` } }, category);
  for (const typeID of [5, 8, 20]) collector.addDogma({ typeID, dogmaAttributes: [] });
  const { npcs, names, sections } = collector.finish();
  expect(sections).toEqual([
    [{ en: 'Drones' }, [32]],
    [{ en: 'Shield' }, [30, 31]],
  ]);
  expect(Object.keys(npcs)).toEqual(['5', '20']);
  expect(names).toEqual({
    5: { en: 'T5' },
    6: { en: 'T6' },
    9: { en: 'T9' },
    20: { en: 'T20' },
    30: { en: 'T30' },
    31: { en: 'T31' },
    32: { en: 'T32' },
  });
});
