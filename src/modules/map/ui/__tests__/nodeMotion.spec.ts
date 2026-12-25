import { expect, it } from 'vitest';
import { startsAndGhosts, type NodeLayout } from '../nodeMotion';

// 星系 1、2 属于 91，3、4 属于 92
const systems = [1, 2, 3, 4];
const group = (id: number) => (id < 3 ? 91 : 92);
const layout = (nodes: number[], nodeOf: NodeLayout['nodeOf']): NodeLayout => ({
  nodeOf,
  index: new Map(nodes.map((id, i) => [id, i])),
});
const merged = layout([91, 92], group);
const opened = layout([1, 2, 92], (id) => (id < 3 ? id : 92));

it('展开时星系从合并的点散开，没变的点留在原处', () => {
  const { starts, ghosts } = startsAndGhosts(systems, merged, opened);
  expect([...starts]).toEqual([
    [0, 0],
    [1, 0],
    [2, 1],
  ]);
  expect(ghosts.size).toBe(0);
});

it('合并时旧的星系移进合并的点，合并的点直接出现', () => {
  const { starts, ghosts } = startsAndGhosts(systems, opened, merged);
  expect([...starts]).toEqual([[1, 2]]);
  expect([...ghosts]).toEqual([
    [0, 0],
    [1, 0],
  ]);
});
