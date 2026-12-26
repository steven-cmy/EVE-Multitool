// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import ItemTooltip from '../ItemTooltip.vue';

const names: Record<number, object> = {
  1: { en: '425mm AutoCannon II', zh: '425mm自动加农炮 II' },
  2: { en: 'Barrage M', zh: '雷暴 M' },
};
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: names[id] }),
  getTypeDogma: async (id: number) =>
    id === 1 ? { dogmaAttributes: [{ attributeID: 50, value: 25 }], dogmaEffects: [] } : undefined,
  getDogmaAttributes: async () =>
    new Map([
      [
        50,
        {
          attributeID: 50,
          attributeCategoryID: 1,
          published: true,
          name: 'cpu',
          displayName: { en: 'CPU usage', zh: 'CPU 使用量' },
        },
      ],
    ]),
  getDogmaUnits: async () => new Map(),
}));

afterEach(() => {
  localStorage.clear();
  i18n.global.locale.value = 'en-US' as never;
});

it('名称显示英文时在下面写原文，属性名仍是界面语言，装载量和不合规说明都在', async () => {
  i18n.global.locale.value = 'zh-CN' as never;
  const pinia = createPinia();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<i />' } }],
  });
  const wrapper = mount(ItemTooltip, {
    props: { typeID: 1, chargeTypeID: 2, chargeLoad: ' ×120（100%）', warning: '装不下' },
    global: { plugins: [pinia, i18n, router] },
  });
  await flushPromises();
  expect(wrapper.find('.item-tip-original').exists()).toBe(false);

  useLanguageStore().setEnglishNames(true);
  await flushPromises();
  expect(wrapper.find('.item-tip-name').text()).toBe('425mm AutoCannon II425mm自动加农炮 II');
  expect(wrapper.find('.item-tip-charge').text()).toBe('Barrage M ×120（100%）雷暴 M');
  expect(wrapper.find('.item-tip-attr.is-resources .item-tip-label.is-hidden').text()).toBe(
    'CPU 使用量',
  );
  expect(wrapper.text()).toContain('装不下');
  useLanguageStore().setEnglishNames(false);
});
