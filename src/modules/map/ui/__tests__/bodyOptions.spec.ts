// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { NCheckbox, NRadioButton, NRadioGroup } from 'naive-ui';
import { expect, it } from 'vitest';
import { PRESETS, readQuality, type SavedQuality, slowQuality } from '@/shared/quality/quality';
import type { BodyKind } from '../../domain/systemBodies';
import BodyOptions from '../BodyOptions.vue';

const open = (quality?: SavedQuality, still = false) => {
  const kinds: [BodyKind, number][] = [['gate', 2]];
  const wrapper = mount(BodyOptions, {
    props: {
      kinds,
      hidden: new Set<BodyKind>(),
      labels: true,
      agentNotes: true,
      lineColors: false,
      otherSystems: true,
      quality,
      still,
      'onUpdate:quality': (next: SavedQuality | undefined) => wrapper.setProps({ quality: next }),
    },
    global: {
      mocks: { $t: (key: string) => key },
      components: { NCheckbox, NRadioButton, NRadioGroup },
    },
  });
  return wrapper;
};
const pressed = (wrapper: ReturnType<typeof open>) =>
  wrapper.findAll('.row button').map((button) => button.attributes('aria-pressed'));

it('没有打包好的模型时不给画质', () => {
  expect(open().find('[data-test="quality"]').exists()).toBe(false);
});

it('点一档七项一起换；改一项变成自定义', async () => {
  const wrapper = open(readQuality(null, 'medium'));
  expect(pressed(wrapper)).toEqual(['false', 'true', 'false']);
  await wrapper.get('[data-test="quality-high"]').trigger('click');
  expect(wrapper.props('quality')).toEqual({ items: PRESETS.high, chosen: true, slow: false });
  expect(wrapper.find('[data-test="quality-custom"]').exists()).toBe(false);
  await wrapper.get('[data-test="quality-boards"]').trigger('click');
  expect(wrapper.props('quality')!.items).toEqual({ ...PRESETS.high, boards: false });
  expect(pressed(wrapper)).toEqual(['false', 'false', 'false']);
  expect(wrapper.find('[data-test="quality-custom"]').exists()).toBe(true);
  await wrapper.get('[data-test="quality-textures"] input[value="small"]').setValue();
  expect(wrapper.props('quality')!.items.textures).toBe('small');
});

it('自动降档后有说明，选过就没了', async () => {
  const wrapper = open(slowQuality('medium'));
  expect(wrapper.find('[data-test="quality-slow"]').exists()).toBe(true);
  await wrapper.get('[data-test="quality-low"]').trigger('click');
  expect(wrapper.props('quality')).toEqual({ items: PRESETS.low, chosen: true, slow: false });
  expect(wrapper.find('[data-test="quality-slow"]').exists()).toBe(false);
});

it('减少动态效果时动画显示成关，不能点，也不改设置', async () => {
  const wrapper = open(readQuality(null, 'medium'), true);
  const motion = wrapper.get('[data-test="quality-motion"]');
  expect(motion.attributes('aria-checked')).toBe('false');
  await motion.trigger('click');
  expect(wrapper.props('quality')!.items.motion).toBe(true);
});
