import { expect, it } from 'vitest';
import { buildRooms } from '../data';
import {
  buildPlan,
  causes,
  clock,
  contentsOf,
  figures,
  isPartial,
  marksOf,
  sections,
  totals,
} from '../spawns';
import { roomsFile } from './fixture';
import { npcsFile, spawnsFile } from './rats';

const rooms = buildRooms(roomsFile(), 101)!;
const planOf = (id: number) =>
  buildPlan(spawnsFile(), npcsFile(), buildRooms(roomsFile(), id)!, id);
const plan = planOf(101);
const [first, second, third, fourth, sentries] = plan.groups;

it('对上的群落在那处刷新区；炮台来自客户端；没有配上的写明是哪一种', () => {
  expect(first!.things).toEqual([rooms[1]!.spawns[0]!.id]);
  expect(second!.things).toEqual([]);
  expect(third!.things).toEqual([rooms[1]!.spawns[1]!.id]);
  expect(sentries).toMatchObject({
    sentries: true,
    room: 1,
    things: [rooms[1]!.items.find(({ kind }) => kind === 'sentry')!.id],
  });
  expect(plan.page?.title).toBe('Den');
  expect(planOf(102)).toMatchObject({ state: 'several', page: { title: 'Den' } });
  // 有几个版本的也还有炮台
  expect(planOf(102).groups.map((group) => group.sentries)).toEqual([true]);
  expect(planOf(201)).toMatchObject({ state: 'none', groups: [], boxes: [] });
});

it('几种之一：数量不重复算，小计是最低到最高；不一定刷的从 0 起；没写数量的不算进去', () => {
  expect(totals([first!])).toEqual({
    count: [6, 6],
    hp: [1800, 3600],
    dps: [60, 60],
    bounty: [6000, 18000],
    partial: false,
  });
  expect(totals([third!])).toMatchObject({ count: [0, 2], bounty: [0, 10000] });
  expect(totals([fourth!])).toMatchObject({ count: [0, 0], partial: true });
  expect(isPartial(fourth!.rats[0]!)).toBe(true);
  expect(figures(fourth!.rats[0]!)).toBeUndefined();
  // 没有上限
  const open = { ...first!, rats: [{ ...first!.rats[0]!, count: [3, Infinity] as const }] };
  expect(totals([open])).toMatchObject({ count: [3, Infinity], bounty: [3000, Infinity] });
});

it('同名、数值不同的几种都留着', () => {
  const [kind] = third!.rats[0]!.kinds;
  expect(kind!.forms.map(({ id }) => id)).toEqual([4, 5]);
  expect(figures(third!.rats[0]!)!.bounty).toEqual([1000, 5000]);
});

it('特殊标记：扰频排最前；几种里只有一部分有的写明', () => {
  const rats = [...third!.rats, ...second!.rats];
  expect(marksOf(rats).map(({ code, some }) => [code, some])).toEqual([
    ['scram', true],
    ['disrupt', true],
  ]);
  expect(marksOf(third!.rats)[0]).toMatchObject({ code: 'disrupt', some: false });
  expect(marksOf(first!.rats)).toEqual([]);
});

it('四种分组：同一波同样的怪合成一行，数量相加', () => {
  const keys = (by: Parameters<typeof sections>[1]) =>
    sections(plan.groups, by, 'page').map(({ room, size, groups, lines }) => [
      size ?? room,
      groups.length,
      lines.map(({ rat }) => rat.count?.[1]),
    ]);
  expect(keys('wave')).toEqual([
    [1, 1, [1]],
    [1, 2, [7, 2]],
    [1, 1, [2]],
    [2, 1, [undefined]],
  ]);
  expect(keys('room')).toEqual([
    [1, 4, [1, 7, 2, 2]],
    [2, 1, [undefined]],
  ]);
  expect(keys('spawn')).toHaveLength(5);
  expect(keys('size').map(([size]) => size)).toEqual(['sentry', 'frigate', 'cruiser']);
  const all = totals(plan.groups);
  const parts = sections(plan.groups, 'size', 'page').map((section) => section.totals);
  expect(parts.reduce((sum, { bounty }) => sum + bounty[1], 0)).toBe(all.bounty[1]);
});

it('三种排序都从高到低，不知道的在最后', () => {
  const order = (sort: 'dps' | 'hp' | 'bounty') =>
    sections(plan.groups, 'room', sort)[0]!.lines.map(({ rat }) => rat.kinds[0]!.id);
  expect(order('bounty')).toEqual([3, 4, 1, 20]);
  expect(order('hp')[0]).toBe(3);
  expect(order('dps')).toHaveLength(4);
});

it('这一波是打谁触发的', () => {
  expect(causes(third!, plan.groups).map(({ rat, how }) => [rat.kinds[0]!.id, how])).toEqual([
    [3, 'last'],
  ]);
  expect(causes(first!, plan.groups)).toEqual([]);
});

it('俯视图上的几点钟方向和画面一致：+z 在上，+x 在左', () => {
  expect([
    clock([0, 0, 9], [0, 0, 0]),
    clock([-9, 0, 0], [0, 0, 0]),
    clock([0, 0, -9], [0, 0, 0]),
    clock([9, 5, 0], [0, 0, 0]),
  ]).toEqual([12, 3, 6, 9]);
});

it('箱子里的东西按名字配，这一间就一个时直接配，对不上的列出来不猜', () => {
  const room = rooms[2]!;
  expect(contentsOf({ name: 'Cargo', room }, plan.boxes).mine).toHaveLength(1);
  expect(contentsOf({ name: 'Other', room }, plan.boxes).mine).toHaveLength(1);
  const two = { ...room, items: [...room.items, ...room.items] };
  expect(contentsOf({ name: 'Other', room: two }, plan.boxes)).toMatchObject({
    mine: [],
    others: [{ name: 'Cargo' }],
  });
});
