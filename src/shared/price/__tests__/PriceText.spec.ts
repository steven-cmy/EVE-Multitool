// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import PriceText from '../PriceText.vue';

const mountPrice = (props: Record<string, unknown>, locale = 'en-US') =>
  mount(PriceText, {
    props: props as { value: number | null | undefined },
    global: { plugins: [createI18n({ legacy: false, locale, messages: { [locale]: {} } })] },
  });

describe('PriceText', () => {
  it('keeps currency and thousands separators out of the selectable text', () => {
    const wrapper = mountPrice({ value: 1234567.891 });
    expect(wrapper.text()).toBe('1234567.89');
    expect(wrapper.find('.price-cur').attributes('data-cur')).toBe('ISK');
    expect(wrapper.findAll('.price-sep')).toHaveLength(2);
    expect(wrapper.attributes('aria-label')).toBe('ISK 1,234,567.89');
  });

  it('uses the locale decimal separator', () => {
    expect(mountPrice({ value: 1234.5 }, 'de-DE').text()).toBe('1234,50');
  });

  it('shows a dash for empty values', () => {
    expect(mountPrice({ value: undefined }).text()).toBe('—');
  });

  it('renders compact text and can hide the currency', () => {
    const wrapper = mountPrice({ value: 3_080_000, compact: true, currency: '' });
    expect(wrapper.text()).toBe('3.08M');
    expect(wrapper.find('.price-cur').exists()).toBe(false);
  });
});
