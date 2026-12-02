import { describe, expect, it } from 'vitest';
import { buildGateGraph, pathTo, searchFrom } from '../gateRoute';

// 1 - 2 - 3 - 4    5（孤立）   6 - 7（另一个连通块）
//      \_____/
const graph = buildGateGraph([
  [1, 2],
  [2, 3],
  [3, 4],
  [2, 4],
  [2, 4],
  [3, 3],
  [6, 7],
]);

describe('buildGateGraph', () => {
  it('建无向边，忽略自环和重复边', () => {
    expect(graph.get(2)?.slice().sort()).toEqual([1, 3, 4]);
    expect(graph.get(3)?.slice().sort()).toEqual([2, 4]);
    expect(graph.has(5)).toBe(false);
  });
});

describe('searchFrom', () => {
  it('同星系跳数为 0', () => {
    expect(searchFrom(graph, 1).jumps.get(1)).toBe(0);
  });

  it('按最少星门数计算跳数（走捷径）', () => {
    const { jumps } = searchFrom(graph, 1);
    expect([jumps.get(2), jumps.get(3), jumps.get(4)]).toEqual([1, 2, 2]);
  });

  it('不可达的星系没有跳数', () => {
    const { jumps } = searchFrom(graph, 1);
    expect(jumps.has(6)).toBe(false);
    expect(jumps.has(5)).toBe(false);
  });

  it('起点不在图里：只有它自己', () => {
    const { jumps } = searchFrom(graph, 999);
    expect([...jumps]).toEqual([[999, 0]]);
  });

  it('N 跳边界：恰好 N 跳算在范围内', () => {
    const { jumps } = searchFrom(graph, 1);
    expect(jumps.get(4)! <= 2).toBe(true);
    expect(jumps.get(4)! <= 1).toBe(false);
  });
});

describe('pathTo', () => {
  it('返回含两端的最短路线', () => {
    expect(pathTo(searchFrom(graph, 1), 1, 4)).toEqual([1, 2, 4]);
  });

  it('同星系：只有自己', () => {
    expect(pathTo(searchFrom(graph, 3), 3, 3)).toEqual([3]);
  });

  it('不可达返回 undefined', () => {
    expect(pathTo(searchFrom(graph, 1), 1, 7)).toBeUndefined();
    expect(pathTo(searchFrom(graph, 1), 1, 5)).toBeUndefined();
  });
});
