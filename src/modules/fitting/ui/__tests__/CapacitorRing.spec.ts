// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import CapacitorRing from '../CapacitorRing.vue';

/** 一圈里亮着的列号（从正上方顺时针） */
const lit = (level: number) =>
  mount(CapacitorRing, { props: { level } })
    .findAll('g')
    .slice(0, 10)
    .flatMap((column, i) => (column.classes('is-lit') ? [i] : []));

describe('CapacitorRing', () => {
  it('熄灭的格子从正上方起顺时针', () => {
    expect(lit(0.6)).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it('不稳定时全暗，满电全亮', () => {
    expect(lit(0)).toEqual([]);
    expect(lit(1)).toHaveLength(10);
  });

  it('三圈同一角度一起亮灭', () => {
    const wrapper = mount(CapacitorRing, { props: { level: 0.5 } });
    expect(wrapper.findAll('g.is-lit')).toHaveLength(15);
  });
});
