// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { NCheckbox, NRadioButton, NRadioGroup } from 'naive-ui';
import { beforeEach, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { chooseQuality, PRESETS, readQuality } from '../quality';
import QualityOptions from '../QualityOptions.vue';
import { savedQuality } from '../savedQuality';

beforeEach(() => localStorage.clear());

it('用不上的几项不给调，换了说法的写新的说法', () => {
  const wrapper = mount(QualityOptions, {
    props: {
      modelValue: readQuality(null, 'high'),
      without: ['motion', 'boards'],
      names: { detail: 'sharpness' },
    },
    global: {
      mocks: { $t: (key: string) => key },
      components: { NCheckbox, NRadioButton, NRadioGroup },
    },
  });
  const has = (item: string) => wrapper.find(`div [data-test="quality-${item}"]`).exists();
  expect(['detail', 'textures', 'lights', 'particles', 'extras'].filter(has)).toHaveLength(5);
  expect(has('motion') || has('boards')).toBe(false);
  expect(wrapper.text()).toContain('quality.sharpness');
  expect(wrapper.text()).not.toMatch(/quality\.detail(?![A-Z])/);
  // 藏起来的两项照样一起换，点一档仍然认得出是那一档
  expect(wrapper.get('[data-test="quality-high"]').attributes('aria-pressed')).toBe('true');
});

it('两边各记各的', async () => {
  const [map, preview] = [savedQuality('a', 'medium'), savedQuality('b', 'high')];
  map.value = chooseQuality(PRESETS.low);
  await nextTick();
  expect(preview.value.items).toEqual(PRESETS.high);
  expect(savedQuality('a', 'medium').value).toEqual(map.value);
  expect(savedQuality('b', 'high').value.chosen).toBe(false);
});
