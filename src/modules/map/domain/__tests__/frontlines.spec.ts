import { expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import type { FwSystem } from '../activity';
import { COLORINGS, groupColor, NO_VALUE_COLOR } from '../coloring';
import { bulwarkOf, frontsOf } from '../frontlines';

const held = (occupier: number) => ({ owner: occupier, occupier }) as FwSystem;
/** 1–5、8 是加达里，6 是盖伦特，7 是米玛塔尔，9 不参战 */
const war = new Map([
  ...[1, 2, 3, 4, 5, 8].map((id) => [id, held(500001)] as const),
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
  [8, 10],
];
const graph = new Map<number, number[]>();
for (const [a, b] of links) {
  graph.set(a, [...(graph.get(a) ?? []), b]);
  graph.set(b, [...(graph.get(b) ?? []), a]);
}

/** 9 没有势力控制，10 在盖伦特的星域里 */
const outside = new Map([
  [9, { factionID: 0 }],
  [10, { factionID: 500004 }],
]);

it('挨着敌方的是前线，挨着己方前线的是指挥运作，其余是后方', () => {
  const fronts = [...frontsOf(war, graph, outside)].filter(([, front]) => front !== 'bulwark');
  expect(Object.fromEntries(fronts)).toEqual({
    1: 'frontline',
    2: 'command',
    3: 'rearguard',
    // 隔着没有势力控制的星系不算相邻
    4: 'rearguard',
    // 米玛塔尔不是加达里的交战方
    5: 'rearguard',
    6: 'frontline',
    7: 'rearguard',
    // 战区外的邻居归敌方势力，也算前线
    8: 'frontline',
  });
});

it('壁垒星系按固定名单标出，附所属势力', () => {
  // Otelen 是艾玛的，Onnamon 是加达里的，Osoggur 是米玛塔尔的
  expect([30003065, 30045324, 30002506].map(bulwarkOf)).toEqual([500003, 500001, 500002]);
  expect(frontsOf(war, graph, outside).get(30003065)).toBe('bulwark');
  expect(bulwarkOf(1)).toBeUndefined();
});

it('几种颜色分得开，合并后取最靠前的；不参战的没有颜色', () => {
  const coloring = COLORINGS.find(({ id }) => id === 'fronts')!;
  const data = { sources: {}, fronts: frontsOf(war, graph, outside) };
  const systems = [3, 2, 1, 9].map((id) => ({ id }) as MapSystem);
  const colors = systems.map((system) => coloring.color(system, data));
  expect(new Set(colors).size).toBe(4);
  expect(colors[3]).toBe(NO_VALUE_COLOR);
  expect(groupColor(coloring, systems[0]!, systems, data)).toBe(colors[2]);
  expect(coloring.color(systems[0]!, { sources: {} })).toBe(NO_VALUE_COLOR);
});
