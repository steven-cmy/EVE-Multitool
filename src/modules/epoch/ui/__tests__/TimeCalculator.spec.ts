// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import TimeCalculator from '../TimeCalculator.vue';

const render = () => mount(TimeCalculator, { global: { plugins: [i18n] } });

describe('TimeCalculator', () => {
  it.each([
    ['add', 1],
    ['subtract', -1],
  ])('%s 发出对应的时间量后把输入框归零', async (action, sign) => {
    i18n.global.locale.value = 'en-US';
    const wrapper = render();
    const field = (unit: string) =>
      wrapper.find(`input[aria-label="${i18n.global.t(`epoch.calc.${unit}`)}"]`);
    const input = (unit: string) => field(unit).element as HTMLInputElement;

    for (const [unit, amount] of [
      ['day', '2'],
      ['hour', '3'],
    ] as const) {
      await field(unit).setValue(amount);
      await field(unit).trigger('blur');
    }
    await wrapper
      .find(`button[aria-label="${i18n.global.t(`epoch.calc.${action}`)}"]`)
      .trigger('click');

    expect(wrapper.emitted('apply')).toEqual([[{ day: 2 * sign, hour: 3 * sign }]]);
    expect(input('day').value).toBe('0');
    expect(input('hour').value).toBe('0');
  });
});
