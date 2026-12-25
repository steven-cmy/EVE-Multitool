import { describe, expect, it } from 'vitest';
import type { MapSystem } from '@/shared/route/types';
import { COLORINGS, groupColor } from '../coloring';
import { groupOf, groupPoints, groupSystem, openedBy, withGroups } from '../grouping';

// 两个星域：A 有星座 a1（1、2）和 a2（3），B 有星座 b1（4、5）
const system = (n: number, constellation: number, region: number, security = 0.5): MapSystem => ({
  id: 30000000 + n,
  name: `S${n}`,
  regionID: 10000000 + region,
  constellationID: 20000000 + constellation,
  security,
  factionID: 0,
  position: [0, 0, 0],
});
const list = [
  system(1, 1, 1, 1),
  system(2, 1, 1, 0.4),
  system(3, 2, 1, 0.1),
  system(4, 3, 2),
  system(5, 3, 2),
];
const all = new Map(list.map((s) => [s.id, s]));
const places = list.map(({ id }, i) => ({ id, x: i * 2, y: 0, z: 0 }));
const s = (n: number) => 30000000 + n;
const [A, B] = [10000001, 10000002];
const edges: [number, number][] = [
  [s(1), s(2)],
  [s(2), s(3)],
  [s(2), s(4)],
  [s(3), s(4)],
  [s(4), s(5)],
];
const keyOf = (id: number) => groupOf('region', all.get(id));
const group = (open: number[] = [], single: number[] = []) =>
  groupPoints(places, edges, keyOf, new Set(open), new Set(single));

describe('合并星图上的点', () => {
  it('每个星域一个点，画在中心；星域之间只留一条连线', () => {
    const { nodes, edges: links, nodeOf } = group();
    expect(nodes).toEqual([
      { id: A, x: 2, y: 0, z: 0 },
      { id: B, x: 7, y: 0, z: 0 },
    ]);
    expect(links).toEqual([[A, B]]);
    expect(nodeOf(s(3))).toBe(A);
  });

  it('展开的星域画成星系，和其他星域的点相连', () => {
    const { nodes, edges: links } = group([A]);
    expect(nodes.map((n) => n.id)).toEqual([s(1), s(2), s(3), B]);
    expect(links).toEqual([
      [s(1), s(2)],
      [s(2), s(3)],
      [B, s(2)],
      [B, s(3)],
    ]);
  });

  it('路线经过的星系单独画出，星域的点留给其余的星系，位置不变', () => {
    const { nodes, edges: links } = group([], [s(4)]);
    expect(nodes.map((n) => [n.id, n.x])).toEqual([
      [s(4), 6],
      [A, 2],
      [B, 7],
    ]);
    expect(links).toEqual([
      [A, s(4)],
      [B, s(4)],
    ]);
    expect(group([], [s(4), s(5)]).nodes.some((n) => n.id === B)).toBe(false);
  });

  it('选中的部分在每一级都展开：星系展开它所在的，星域展开里面每一个星座', () => {
    const at = (level: 'system' | 'constellation' | 'region') => (id: number) =>
      groupOf(level, all.get(id));
    expect([...openedBy([s(1)], at('constellation'))]).toEqual([20000001]);
    expect([...openedBy([s(1)], at('region'))]).toEqual([A]);
    expect([...openedBy([s(1), s(2), s(3)], at('constellation'))]).toEqual([20000001, 20000002]);
    expect([...openedBy([s(1)], at('system'))]).toEqual([]);
  });

  it('不合并时没有所属的点', () => {
    expect(groupOf('system', list[0])).toBeUndefined();
    expect(groupOf('constellation', list[0])).toBe(20000001);
  });
});

describe('合并后的数值和颜色', () => {
  it('数值求和或取平均，星系自己的数值保留', () => {
    const values = new Map([
      [s(1), 3],
      [s(2), 5],
      [s(4), 1],
    ]);
    expect([...withGroups(values, keyOf, 'sum')].slice(3)).toEqual([
      [A, 8],
      [B, 1],
    ]);
    expect(withGroups(values, keyOf, 'average').get(A)).toBe(4);
    expect(withGroups(values, keyOf, 'average').get(s(1))).toBe(3);
  });

  it('安全等级取平均', () => {
    expect(groupSystem(A, list.slice(0, 3)).security).toBeCloseTo(0.5);
  });

  it('入侵有集结星系时按集结上色；主权取占星系最多的一方，都没有时为灰色', () => {
    const members = list.slice(0, 3);
    const one = groupSystem(A, members);
    const pick = (id: string) => COLORINGS.find((c) => c.id === id)!;
    const incursions = new Map([
      [s(1), { role: 'infested' }],
      [s(2), { role: 'infested' }],
      [s(3), { role: 'staging' }],
    ]) as never;
    expect(groupColor(pick('incursions'), one, members, { sources: { incursions } })).toBe(
      '#ff3b3b',
    );
    const sovereignty = new Map([
      [s(1), { allianceID: 7 }],
      [s(2), { allianceID: 9 }],
      [s(3), { allianceID: 9 }],
    ]) as never;
    const color = (from: MapSystem[]) =>
      groupColor(pick('sovereignty'), one, from, { sources: { sovereignty } });
    expect(color(members)).toBe(color(members.slice(1)));
    expect(color(members)).not.toBe(color(members.slice(0, 1)));
    expect(groupColor(pick('incursions'), one, members, { sources: {} })).toBe('#4a5160');
  });

  it('每种着色都写明怎么合并，或者颜色本来就相同', () => {
    expect(COLORINGS.filter((c) => !c.merge).map((c) => c.id)).toEqual(['region', 'camps']);
  });
});
