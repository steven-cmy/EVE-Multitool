import { expect, it } from 'vitest';
import { layoutLabels, type LabelBox } from '../labelLayout';

const box = (x: number, y: number, extra: Partial<LabelBox> = {}): LabelBox => ({
  x,
  y,
  width: 40,
  height: 10,
  places: ['below', 'above'],
  ...extra,
});

it('重叠时换位置，都放不下就不显示；一定要显示的照样放', () => {
  const at = [box(0, 0), box(5, 0), box(10, 0)];
  expect(layoutLabels(at, 10).map((p) => p.index)).toEqual([0, 1]);
  const [first, second] = layoutLabels(at, 10);
  expect(first!.top).toBeGreaterThan(0);
  expect(second!.top).toBeLessThan(0);
  expect(layoutLabels([...at.slice(0, 2), box(10, 0, { forced: true })], 10)).toHaveLength(3);
});
it('最多放这么多个', () => {
  expect(layoutLabels([box(0, 0), box(100, 0), box(200, 0)], 2)).toHaveLength(2);
});
