import { expect, it } from 'vitest';
import { distanceFade, landmarkFade, layoutLabels, type LabelBox } from '../labelLayout';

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

it('3D 里越远越暗，焦点附近不变暗；地标缩小时淡出', () => {
  expect(distanceFade(20, 25)).toBe(1);
  expect(distanceFade(27, 25)).toBe(1);
  expect(distanceFade(50, 25)).toBeGreaterThan(distanceFade(75, 25));
  expect(distanceFade(9999, 25)).toBe(0.18);
  expect([1, 5, 40].map(landmarkFade)).toEqual([0, 0.5, 1]);
});

it('标了 clear 的文字不压在圆上，其他的不管', () => {
  const disc = [[-5, 5, 5, 15]] as [number, number, number, number][];
  expect(layoutLabels([box(0, 0)], 10, disc)[0]!.top).toBeGreaterThan(0);
  expect(layoutLabels([box(0, 0, { clear: true })], 10, disc)[0]!.top).toBeLessThan(0);
  expect(layoutLabels([box(0, 0, { clear: true, places: ['below'] })], 10, disc)).toEqual([]);
});
