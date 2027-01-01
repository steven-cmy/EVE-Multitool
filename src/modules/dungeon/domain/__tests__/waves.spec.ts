import { expect, it } from 'vitest';
import { buildRooms, type RoomRow } from '../data';
import { buildPlan, causes, type SpawnsFile } from '../spawns';
import { whenOf } from '../waves';
import { roomsFile } from './fixture';
import { npcsFile, spawnsFile } from './rats';

type GroupRow = SpawnsFile['dungeons'][string]['groups'][number];
const rat = { types: [1], count: 1 };
/** 一间房：每处刷怪点的 [一开始就在, 后来刷, 看不出来, 备注里的第几波…] 和 wiki 写的几群 */
const labels = (spots: number[][], groups: GroupRow[]) => {
  const row: RoomRow = {
    spot: [0, 0, 0],
    spawns: spots.map((_, i) => [i * 100, 0, 0, 1, 900]),
    spawnInfo: spots.map((spot) => [0, 0, ...spot]),
    items: [],
  };
  const rooms = buildRooms({ ...roomsFile(), dungeons: { 1: [row] } }, 1)!;
  const file = { ...spawnsFile(), dungeons: { 1: { page: 0, groups } } };
  const plan = buildPlan(file, npcsFile(), rooms, 1);
  return {
    plan,
    when: rooms[0]!.spawns.map((spawn) =>
      whenOf(spawn, rooms[0]!, plan.groups)
        .map((one) => (one.kind === 'numbered' ? `${one.from}-${one.to}` : one.kind))
        .join('+'),
    ),
  };
};
const wave = (nth: number, more: Partial<GroupRow> = {}): GroupRow => ({
  room: 0,
  wave: nth,
  rats: [rat],
  ...more,
});

it('进场时没有怪的一间：wiki 的初始波算第 1 波，后面的编号和触发都加 1', () => {
  const { plan, when } = labels(
    [[0, 6, 0]],
    [
      wave(0, { rats: [{ ...rat, trigger: 'wave:1:last' }] }),
      wave(1),
      wave(2, { until: 4 }),
      wave(5, { until: null }),
    ],
  );
  expect(plan.groups.map(({ wave: nth, until }) => [nth, until])).toEqual([
    [1, undefined],
    [2, undefined],
    [3, 5],
    [6, Infinity],
  ]);
  expect(plan.groups.map(({ renumbered }) => !!renumbered)).toEqual([true, false, false, false]);
  expect(causes(plan.groups[1]!, plan.groups)).toEqual([
    { rat: plan.groups[0]!.rats[0], how: 'last' },
  ]);
  // 写“以后都是”的不知道最后是第几波
  expect(when).toEqual(['later']);
  expect(labels([[0, 3, 0]], [wave(0), wave(1), wave(2)]).when).toEqual(['1-3']);
});

it('一开始就在的是初始；只有一处后来才刷时才写第几波', () => {
  const groups = [wave(0), wave(1), wave(2)];
  expect(
    labels(
      [
        [1, 0, 0],
        [0, 2, 0],
      ],
      groups,
    ).when,
  ).toEqual(['initial', '1-2']);
  expect(labels([[1, 2, 0]], groups).when).toEqual(['initial+1-2']);
  // 两处都是后来刷的、触发的没有那么多群、wiki 没有写初始波：都对不上，不编号
  expect(
    labels(
      [
        [1, 2, 0],
        [0, 2, 0],
      ],
      groups,
    ).when,
  ).toEqual(['initial+later', 'later']);
  expect(labels([[1, 1, 0]], groups).when).toEqual(['initial+later']);
  expect(labels([[1, 2, 0]], groups.slice(1)).when).toEqual(['initial+later']);
  expect(labels([[1, 2, 0]], []).when).toEqual(['initial+later']);
});

it('看不出来的写时机不明，编号不动；备注里写的直接用，连着的合在一起', () => {
  const { plan, when } = labels([[0, 0, 1]], [wave(0)]);
  expect([plan.groups[0]!.wave, when]).toEqual([0, ['unclear']]);
  expect(labels([[0, 4, 0, 1, 2, 3]], []).when).toEqual(['1-3+later']);
  expect(labels([[0, 2, 0, 1, 3]], []).when).toEqual(['1-1+3-3']);
});

it('旧文件没有这些数据时什么都不写', () => {
  const rooms = buildRooms(roomsFile(), 101)!;
  expect(whenOf(rooms[1]!.spawns[0]!, rooms[1]!, [])).toEqual([]);
});
