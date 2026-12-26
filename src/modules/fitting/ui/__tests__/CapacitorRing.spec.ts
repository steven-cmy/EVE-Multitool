// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import CapacitorRing from '../CapacitorRing.vue';

const ring = (capacity: number, level: number) =>
  mount(CapacitorRing, { props: { capacity, level } });

/** 每列自内向外的亮灭，亮为 1 */
const cells = (capacity: number, level: number) =>
  ring(capacity, level)
    .findAll('g')
    .map((column) =>
      column
        .findAll('rect')
        .map((cell) => (cell.classes('cap-on') ? 1 : 0))
        .join(''),
    );

describe('CapacitorRing', () => {
  it('列数随容量：每 50 GJ 一列，最多 10 列', () => {
    expect([30, 218, 281, 312, 443, 689, 4518].map((gj) => cells(gj, 1).length)).toEqual([
      1, 4, 5, 6, 8, 10, 10,
    ]);
  });

  it('从正上方起顺时针熄灭，列内从外圈往里', () => {
    expect(cells(218, 5 / 12)).toEqual(['000', '000', '110', '111']);
  });

  it('不稳定时全暗', () => {
    expect(cells(281, 0).join('')).toBe('0'.repeat(15));
  });

  it('电量越低点亮色越暗', () => {
    expect(ring(281, 1).find('svg').attributes('style')).toContain('rgb(243, 99, 61)');
    expect(ring(281, 0.4).find('svg').attributes('style')).toContain('rgb(148, 60, 37)');
  });
});
