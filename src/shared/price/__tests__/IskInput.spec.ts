// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { NInput, NPopover } from 'naive-ui';
import { createI18n } from 'vue-i18n';
import IskInput from '../IskInput.vue';

const mountInput = (props: Record<string, unknown>, locale = 'en-US') =>
  mount(IskInput, {
    props: props as { value: number | null },
    global: {
      components: { NInput, NPopover },
      plugins: [createI18n({ legacy: false, locale, messages: { [locale]: { iskInput: { invalid: 'invalid', min: 'min {n}', max: 'max {n}' } } } })],
    },
  });
const enter = async (wrapper: ReturnType<typeof mountInput>, text: string) => {
  const box = wrapper.find('input');
  await box.trigger('focus');
  await box.setValue(text);
  await box.trigger('blur');
  await flushPromises();
  return box.element.value;
};

describe('IskInput', () => {
  it('按语言加千分位，前面显示 ISK', () => {
    const wrapper = mountInput({ value: 1234567.5 }, 'de-DE');
    expect(wrapper.find('input').element.value).toBe('1.234.567,5');
    expect(wrapper.text()).toContain('ISK');
  });
  it('离开后简写换成完整数字，并交出数值', async () => {
    const wrapper = mountInput({ value: null });
    expect(await enter(wrapper, '1.5b')).toBe('1,500,000,000');
    expect(wrapper.emitted('update:value')).toEqual([[1.5e9]]);
  });
  it('看不懂或小于下限时保留原文，不交出数值', async () => {
    const wrapper = mountInput({ value: 100 });
    expect(await enter(wrapper, '5x')).toBe('5x');
    expect(wrapper.emitted('update:value')).toBeUndefined();
    expect(wrapper.emitted('invalid')).toEqual([[true]]);
    expect(await enter(wrapper, '-5')).toBe('-5');
    expect(wrapper.emitted('update:value')).toBeUndefined();
  });
  it('live：逐键交出，看不懂时交 null', async () => {
    const wrapper = mountInput({ value: 100, live: true });
    await wrapper.find('input').trigger('focus');
    await wrapper.find('input').setValue('2m');
    await wrapper.find('input').setValue('2mx');
    expect(wrapper.emitted('update:value')).toEqual([[2e6], [null]]);
  });
  it('清空后上层不收空值时，写回原值', async () => {
    const wrapper = mountInput({ value: 100 });
    expect(await enter(wrapper, '')).toBe('100');
  });
});
