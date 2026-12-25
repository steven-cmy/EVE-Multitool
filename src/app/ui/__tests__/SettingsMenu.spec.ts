// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { NSwitch } from 'naive-ui';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, expect, it } from 'vitest';
import i18n from '@/core/i18n';
import { loadSettings } from '@/core/settings/settings';
import { trustHost } from '@/shared/link/trustedHosts';
import SettingsMenu from '../SettingsMenu.vue';

beforeEach(() => localStorage.clear());
afterEach(() => {
  i18n.global.locale.value = 'en-US' as never;
});

const open = () =>
  mount(SettingsMenu, {
    global: {
      plugins: [createPinia(), i18n],
      stubs: { Popover: { template: '<div><slot name="trigger" /><slot /></div>' } },
    },
  });

it('“重要名称”是一个开关，拨动后记住；界面是英文时不显示', async () => {
  i18n.global.locale.value = 'zh-CN' as never;
  const wrapper = open();
  const toggle = wrapper.findComponent(NSwitch);
  expect(toggle.props('value')).toBe(false);
  await toggle.trigger('click');
  expect(toggle.props('value')).toBe(true);
  expect(loadSettings().englishNames).toBe(true);

  i18n.global.locale.value = 'en-US' as never;
  await wrapper.vm.$nextTick();
  expect(wrapper.findComponent(NSwitch).exists()).toBe(false);
});

it('列出信任的域名，可以逐个移除；一个都没有时不显示', async () => {
  const wrapper = open();
  expect(wrapper.find('.hosts').exists()).toBe(false);
  trustHost('zkillboard.com');
  trustHost('github.com');
  await wrapper.vm.$nextTick();
  expect(wrapper.findAll('.host').map((host) => host.text())).toEqual(['zkillboard.com', 'github.com']);
  await wrapper.find('.remove').trigger('click');
  expect(loadSettings().trustedHosts).toEqual(['github.com']);
  await wrapper.find('.remove').trigger('click');
  expect(wrapper.find('.hosts').exists()).toBe(false);
});
