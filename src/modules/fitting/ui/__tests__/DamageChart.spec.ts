// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DamageChart from '../DamageChart.vue';

const props = (y: number, scaleKey = 'distance:dps') => ({
  lines: [
    {
      key: '0',
      name: '目标',
      color: '#fff',
      points: [
        { x: 0, y },
        { x: 100, y },
      ],
    },
  ],
  range: 100,
  scaleKey,
  stepped: false,
  xTitle: '',
  xUnit: '',
  formatX: String,
  formatY: String,
  peakLabel: '',
  label: '',
});

describe('伤害曲线', () => {
  it('整体升降时线会动：纵轴先不变，放不下或太矮才重新定', async () => {
    const wrapper = mount(DamageChart, { props: props(400) });
    const height = () => Number(wrapper.find('.chart-line').attributes('d')!.split(' ')[2]);
    const full = height();
    await wrapper.setProps(props(200));
    const half = height();
    expect(half).toBeGreaterThan(full + 50);
    await wrapper.setProps(props(100));
    expect(height()).toBeCloseTo(full, 0);
    await wrapper.setProps(props(500));
    expect(height()).toBeCloseTo(full, 0);
    await wrapper.setProps(props(300, 'distance:volley'));
    expect(height()).toBeCloseTo(full, 0);
  });
});
