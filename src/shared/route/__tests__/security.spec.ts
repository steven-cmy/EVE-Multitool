import { expect, it } from 'vitest';
import { securityColor } from '../security';

it('平时 0.0 及以下同色；区分时每 0.1 一种颜色，0.0 和以上不变', () => {
  const steps = Array.from({ length: 21 }, (_, i) => (i - 10) / 10);
  expect(new Set(steps.map((s) => securityColor(s))).size).toBe(11);
  expect(new Set(steps.map((s) => securityColor(s, true))).size).toBe(21);
  for (const s of steps.filter((step) => step >= 0)) {
    expect(securityColor(s, true)).toBe(securityColor(s));
  }
});

it('区分时按显示的数值取整', () => {
  expect(securityColor(-0.04, true)).toBe(securityColor(0));
  expect(securityColor(-0.06, true)).toBe(securityColor(-0.1, true));
  expect(securityColor(-0.99, true)).toBe(securityColor(-1, true));
});
