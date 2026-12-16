// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import BattleCurves from '../BattleCurves.vue';

describe('BattleCurves 悬停', () => {
  it('悬停时显示该时刻各方的数值，离开后消失', async () => {
    const wrapper = mount(BattleCurves, {
      props: {
        series: new Map([
          [
            'side-1',
            [
              { at: 0, value: 0 },
              { at: 50_000, value: 300 },
              { at: 100_000, value: 500 },
            ],
          ],
        ]),
        sideIds: ['side-1'],
        labels: { 'side-1': 'A' },
        startMs: 0,
        endMs: 100_000,
        format: (value: number) => `${Math.round(value)} pts`,
        title: 't',
      },
    });
    const wrap = wrapper.find('.hover-wrap');
    (wrap.element as HTMLElement).getBoundingClientRect = () =>
      ({
        left: 0,
        width: 200,
        top: 0,
        height: 100,
        right: 200,
        bottom: 100,
        x: 0,
        y: 0,
      }) as DOMRect;
    expect(wrapper.find('.hover-tip').exists()).toBe(false);
    await wrap.trigger('mousemove', { clientX: 120 });
    expect(wrapper.find('.hover-tip').text()).toContain('300 pts');
    expect(wrapper.find('.hover-time').text()).toBe('00:01:00');
    await wrap.trigger('mouseleave');
    expect(wrapper.find('.hover-tip').exists()).toBe(false);
  });
});
