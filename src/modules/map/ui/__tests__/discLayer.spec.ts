import { expect, it } from 'vitest';
import { discStage, settledGrow } from '../discLayer';

it('放大时逐渐从小点变成圆，不跳变', () => {
  expect(discStage(16)).toBe(0);
  expect(discStage(100)).toBe(1);
  const steps = Array.from({ length: 60 }, (_, i) => discStage(20 + i));
  steps.slice(1).forEach((value, i) => {
    expect(value).toBeGreaterThanOrEqual(steps[i]!);
    expect(value - steps[i]!).toBeLessThan(0.06);
  });
});

it('合并后的点变成圆以后仍比星系大，但差得少一些', () => {
  expect(settledGrow(1, 1)).toBe(1);
  expect(settledGrow(2, 0)).toBe(2);
  expect(settledGrow(2, 1)).toBeCloseTo(1.35);
});
