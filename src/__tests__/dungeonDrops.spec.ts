// @vitest-environment node
import { expect, it } from 'vitest';
import { buildDungeonDrops, droppedTypes } from '../../scripts/dungeonDrops.mjs';

const rat = (types: (number | number[])[], ...drops: object[]) => ({ types, drops });
const file = buildDungeonDrops(
  {
    pages: [
      { title: 'Camp', url: 'u0' },
      { title: 'Second (Level 4)', url: 'u1' },
    ],
    kinds: [{ types: [70, 71] }, { types: [80] }],
    dungeons: {
      1: {
        page: 0,
        groups: [
          { room: 2, rats: [rat([5, [6, 7]], { types: [60], sure: true }, { kinds: [0] })] },
        ],
        boxes: [{ name: 'Crate', drops: [{ types: [60], task: true }, { types: [] }] }],
      },
      // 几个任务共用的副本：取名字和页面一样的
      2: { page: 1, groups: [], boxes: [{ room: 0, name: 'Safe', drops: [{ types: [61] }] }] },
      // 没有页面的副本不收
      3: { page: 0, groups: [{ rats: [rat([5], { types: [62] })] }] },
    },
  },
  {
    names: [{ en: 'Camp' }, { en: 'First' }, { en: 'Second' }],
    sites: [[1, 0, 24, 500010, 5, 0]],
    missions: [
      [10, 1, 2],
      [11, 2, 2],
    ],
    missionDungeons: [[2, 500011, 4]],
  },
  { 5: { en: 'Five' }, 6: { en: 'Six' } },
);

it('物品 → 副本、第几间、谁掉的、是否固定；一类里的每一件都算', () => {
  const placesOf = (indexes: number[]) =>
    indexes.map((index) => {
      const [dungeon, room, who, ...rest] = file.spots[index]!;
      const [id, name] = file.dungeons[dungeon!]!;
      return [id, file.names[name!]!.en, room, file.who[who!], ...rest];
    });
  expect(placesOf(file.items[60]!)).toEqual([
    [1, 'Camp', 2, [5, 6], 1, 0],
    [1, 'Camp', -1, 'Crate', 0, 1],
  ]);
  expect(placesOf(file.items[61]!)).toEqual([[2, 'Second', 0, 'Safe', 0, 0]]);
  expect(file.dungeons[1]!.slice(3)).toEqual([500011, 4, 11]);
  expect(file.kinds.map(([types, spots]) => [types, placesOf(spots)])).toEqual([
    [[70, 71], [[1, 'Camp', 2, [5, 6], 0, 0]]],
  ]);
  expect(file.npcs).toEqual({ 5: { en: 'Five' }, 6: { en: 'Six' } });
  expect(droppedTypes(file)).toEqual([60, 61, 70, 71]);
});

it('没有客户端数据时副本清单是空的，不报错', () => {
  expect(
    droppedTypes(buildDungeonDrops({ dungeons: { 1: { page: 0, groups: [] } } }, {}, {})),
  ).toEqual([]);
});
