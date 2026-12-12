// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import DatePicker from '../DatePicker.vue';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('DatePicker', () => {
  it('时区开关在选择器面板里，切换只改显示不改时间', async () => {
    const wrapper = mount(DatePicker, {
      props: { modelValue: Date.UTC(2027, 0, 15, 8) },
      global: { plugins: [i18n] },
      attachTo: document.body,
    });
    const input = wrapper.find('input').element as HTMLInputElement;
    expect(input.value).toBe('2027-01-15 08:00:00 UTC');
    expect(wrapper.find('.n-switch').exists()).toBe(false);

    await wrapper.find('input').trigger('click');
    await flushPromises();
    const toggle = document.querySelector<HTMLElement>('.n-date-panel-footer .n-switch');
    expect(toggle).not.toBeNull();

    toggle!.click();
    await flushPromises();
    expect(input.value).not.toContain('UTC');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    wrapper.unmount();
  });
});
