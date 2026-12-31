import { describe, expect, it } from 'vitest';
import { arcSegments, type EpicArc } from '../arcs';

const arc = (steps: Record<number, number[]>): EpicArc => ({
  id: 1,
  name: { en: 'Arc' },
  steps: Object.entries(steps).map(([id, next]) => ({
    id: Number(id),
    name: { en: id },
    agentID: 1,
    kind: 'talk',
    next,
  })),
});
const shape = (steps: Record<number, number[]>) =>
  arcSegments(arc(steps)).map(({ number, row, steps: list, next }) => [
    number,
    row,
    list.map(({ id }) => id),
    next,
  ]);

describe('史诗任务分段', () => {
  it('没有分支的一条线只有一段', () => {
    expect(shape({ 1: [2], 2: [3], 3: [] })).toEqual([[1, 0, [1, 2, 3], []]]);
  });
  it('分叉的几段并排，合并后另起一段', () => {
    expect(shape({ 1: [2], 2: [3, 4], 3: [5], 4: [6], 5: [6], 6: [7], 7: [] })).toEqual([
      [1, 0, [1, 2], [2, 3]],
      [2, 1, [3, 5], [4]],
      [3, 1, [4], [4]],
      [4, 2, [6, 7], []],
    ]);
  });
  it('长短不一时，合并的那一段排在最长的后面，每一步恰好出现一次', () => {
    const steps = { 1: [2, 3], 2: [4, 5], 3: [6], 4: [6], 5: [], 6: [] };
    const segments = arcSegments(arc(steps));
    expect(segments.find((segment) => segment.steps[0]!.id === 6)!.row).toBe(3);
    expect(segments.flatMap((segment) => segment.steps.map(({ id }) => id)).sort()).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });
});
