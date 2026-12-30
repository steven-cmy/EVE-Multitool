import { expect, it } from 'vitest';
import type { Group, Rat } from '../spawns';
import { climb, isWhole, modesOf, placesOf, stacksOf } from '../stacks';

let id = 0;
const rat = (type: number): Rat => ({
  kinds: [{ id: type, forms: [] }],
  count: [1, 1],
  more: false,
  friend: false,
  drops: [],
});
const group = (more: Partial<Group>): Group => ({
  id: id++,
  room: 0,
  later: false,
  auto: false,
  maybe: false,
  checked: true,
  things: [],
  sentries: false,
  rats: [rat(1)],
  ...more,
});
const only = (groups: Group[]) => placesOf(groups)[0]!;

it('默认三种：逐波、相邻两波、整间；炮台跟着最早的一波，后来的增援单独一行', () => {
  const place = only([
    group({ wave: 2 }),
    group({ wave: 0 }),
    group({ later: true }),
    group({ wave: 1 }),
    group({ sentries: true, rats: [rat(20)] }),
  ]);
  expect(modesOf(place)).toEqual(['each', 'pairs', 'all', 'pick']);
  expect(stacksOf(place, 'each')).toEqual([['sentries', 0], [1], [2], ['later']]);
  expect(stacksOf(place, 'pairs')).toEqual([
    ['sentries', 0, 1],
    [1, 2],
  ]);
  const [all] = stacksOf(place, 'all');
  expect(all).toEqual(['sentries', 0, 1, 2, 'later']);
  expect(isWhole(place, all!)).toBe(true);
  expect(stacksOf(place, 'pick', [2, 0])).toEqual([[0, 2]]);
  expect(stacksOf(place, 'pick', [])).toEqual([]);
  expect(climb(place)).toEqual([
    ['sentries', 0],
    ['sentries', 0, 1],
    ['sentries', 0, 1, 2],
  ]);
});

it('只缺波次的只给整间全部叠加；只有一波的不用叠', () => {
  const unknown = only([group({}), group({})]);
  expect(modesOf(unknown)).toEqual(['all']);
  expect(climb(unknown)).toEqual([]);
  expect(modesOf(only([group({ wave: 1 })]))).toEqual(['each']);
  expect(modesOf(only([group({ wave: 1 }), group({})]))).toEqual(['each', 'all', 'pick']);
});

it('写“第几到第几波”的每一波都算；“以后都是”的到写了的最后一波', () => {
  const place = only([
    group({ wave: 1, until: 2 }),
    group({ wave: 2, until: Infinity }),
    group({ wave: 4 }),
  ]);
  expect(place.slots.map(({ key, groups }) => [key, groups.length])).toEqual([
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 2],
  ]);
});

it('客户端摆着的炮台，wiki 又写了的不重复算', () => {
  const place = only([
    group({ wave: 0, rats: [rat(1), rat(20)] }),
    group({ wave: 0, rats: [rat(20)] }),
    group({ sentries: true, rats: [rat(20)] }),
  ]);
  const [sentries, arrival] = place.slots;
  expect(sentries!.key).toBe('sentries');
  expect(arrival!.groups.flatMap(({ rats }) => rats.map(({ kinds }) => kinds[0]!.id))).toEqual([1]);
});
