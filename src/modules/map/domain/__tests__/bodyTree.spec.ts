import { describe, expect, it } from 'vitest';
import { bodyTree } from '../bodyTree';
import type { BodyKind, SystemBody } from '../systemBodies';

const body = (id: number, kind: BodyKind, name: string, x: number, parentID?: number) =>
  ({ id, kind, name, typeName: kind, typeID: 1, position: [x, 0, 0], parentID }) as SystemBody;
const BODIES = [
  body(1, 'star', 'Jita', 0),
  body(2, 'planet', 'Jita II', 20, 1),
  body(3, 'planet', 'Jita I', 10, 1),
  body(4, 'moon', 'Jita II - Luna B', 23, 2),
  body(5, 'moon', 'Jita II - Luna A', 21, 2),
  body(6, 'gate', 'Perimeter', 15),
];
const shape = (rows: ReturnType<typeof bodyTree>) =>
  rows.map(({ body, moons }) => [body.id, ...moons.map((moon) => moon.body.id)]);

describe('实体列表的树', () => {
  it('卫星在行星下面，两层都按距离排', () => {
    expect(shape(bodyTree(BODIES, [0, 0, 0]))).toEqual([[1], [3], [6], [2, 5, 4]]);
    expect(shape(bodyTree(BODIES, [30, 0, 0]))).toEqual([[2, 4, 5], [6], [3], [1]]);
  });

  it('筛选到卫星时带出行星并展开，只列符合的', () => {
    const [planet, ...rest] = bodyTree(BODIES, [0, 0, 0], 'luna a');
    expect(rest).toEqual([]);
    expect([planet!.body.id, planet!.open]).toEqual([2, true]);
    expect(planet!.moons.map((moon) => moon.body.id)).toEqual([5]);
  });

  it('只有行星自己符合时照旧收着', () => {
    const rows = bodyTree(BODIES, [0, 0, 0], 'planet');
    expect(shape(rows)).toEqual([[3], [2, 5, 4]]);
    expect(rows.some((row) => row.open)).toBe(false);
  });

  it('行星隐藏了，卫星在第一层', () => {
    const shown = BODIES.filter(({ kind }) => kind !== 'planet');
    expect(shape(bodyTree(shown, [0, 0, 0]))).toEqual([[1], [6], [5], [4]]);
  });
});
