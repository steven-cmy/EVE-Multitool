import { expect, it } from 'vitest';
import { STAR_TYPES, starColor } from '../stars';

it('恒星按类型取颜色，不认识的类型按温度', () => {
  const all = Object.values(STAR_TYPES).flat();
  expect(all).toHaveLength(38);
  expect(new Set(all).size).toBe(38);
  // 粉色恒星的温度和黄色的差不多，只看温度会认错
  expect(starColor(3797, 5700)).not.toBe(starColor(6, 5700));
  expect(starColor(-1, 12000)).toBe(starColor(9));
});
