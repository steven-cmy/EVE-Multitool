// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import TypePicker from '../TypePicker.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  preloadSearchIndex: async () => undefined,
  searchTypes: async () => [[34, 'Tritanium', '三钛合金', 18, 1857, undefined]],
}));

describe('TypePicker 候选项', () => {
  it.each([
    ['en-US', 'Tritanium'],
    ['zh-CN', '三钛合金'],
  ])('只显示一行当前语言名称（%s）', async (locale, expected) => {
    i18n.global.locale.value = locale as 'en-US';
    const wrapper = mount(TypePicker, { global: { plugins: [createPinia(), i18n] } });
    const select = wrapper.findComponent({ name: 'Select' });
    await flushPromises();
    const render = select.props('renderLabel') as (option: unknown) => { children: unknown[] };
    const vnode = render({ row: [34, 'Tritanium', '三钛合金', 18, 1857, undefined] }) as { children: { children: { children: unknown }[] }[] };
    const names = vnode.children[1].children as { children: unknown }[];
    expect(names).toHaveLength(1);
    expect(names[0].children).toBe(expected);
  });

  it('未发布的物品注明未发布和物品 ID', async () => {
    i18n.global.locale.value = 'zh-CN' as 'en-US';
    const wrapper = mount(TypePicker, { global: { plugins: [createPinia(), i18n] } });
    await flushPromises();
    const render = wrapper.findComponent({ name: 'Select' }).props('renderLabel') as (option: unknown) => unknown;
    const row = [2189, 'Drone Infested Dominix', '', 952, 0, {}, 0, 0, true];
    const vnode = render({ row }) as { children: { children: { children: unknown }[] }[] };
    expect(vnode.children[1].children[1].children).toBe('未发布 · 2189');
  });
});
