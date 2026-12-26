import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import type { FwSystem } from '../activity';
import { COLORINGS, groupColor, NO_VALUE_COLOR } from '../coloring';
import { frontsOf } from '../frontlines';

const held = (occupier: number) => ({ owner: occupier, occupier }) as FwSystem;
/** 1–5 是加达里，6 是盖伦特，7 是米玛塔尔，9 不参战 */
const war = new Map([
  ...[1, 2, 3, 4, 5].map((id) => [id, held(500001)] as const),
  [6, held(500004)] as const,
  [7, held(500002)] as const,
]);
const links: [number, number][] = [
  [6, 1],
  [1, 2],
  [2, 3],
  [4, 9],
  [9, 6],
  [5, 7],
];
const graph = new Map<number, number[]>();
for (const [a, b] of links) {
  graph.set(a, [...(graph.get(a) ?? []), b]);
  graph.set(b, [...(graph.get(b) ?? []), a]);
}

it('挨着敌方的是前线，挨着己方前线的是指挥运作，其余是后方', () => {
  expect(Object.fromEntries(frontsOf(war, graph))).toEqual({
    1: 'frontline',
    2: 'command',
    3: 'rearguard',
    // 隔着不参战的星系不算相邻
    4: 'rearguard',
    // 米玛塔尔不是加达里的交战方
    5: 'rearguard',
    6: 'frontline',
    7: 'rearguard',
  });
});

it('三种颜色分得开，合并后取最靠前的；不参战的没有颜色', () => {
  const coloring = COLORINGS.find(({ id }) => id === 'fronts')!;
  const data = { sources: {}, fronts: frontsOf(war, graph) };
  const systems = [3, 2, 1, 9].map((id) => ({ id }) as MapSystem);
  const colors = systems.map((system) => coloring.color(system, data));
  expect(new Set(colors).size).toBe(4);
  expect(colors[3]).toBe(NO_VALUE_COLOR);
  expect(groupColor(coloring, systems[0]!, systems, data)).toBe(colors[2]);
  expect(coloring.color(systems[0]!, { sources: {} })).toBe(NO_VALUE_COLOR);
});
