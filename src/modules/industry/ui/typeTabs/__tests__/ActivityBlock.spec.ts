// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import ActivityBlock from '../ActivityBlock.vue';

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: { en: `Item ${id}` } }),
}));

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const data = { time: 600, materials: [{ typeID: 34, quantity: 100 }, { typeID: 35, quantity: 5 }], products: [{ typeID: 1, quantity: 1 }] };

const render = (props: Record<string, unknown>) =>
  mount(ActivityBlock, { props: { activity: 'manufacturing', data, ...props }, global: { plugins: [createPinia(), i18n, router] } });

describe('ActivityBlock 材料表', () => {
  it('不传价格时保持原来的数量列', async () => {
    i18n.global.locale.value = 'zh-CN';
    const wrapper = render({ me: 0, runs: 1 });
    await flushPromises();
    const heads = wrapper.findAll('th').map((th) => th.text());
    expect(heads).toContain('每流程');
    expect(heads).not.toContain('总价');
  });

  it('传入价格后数量列保留原始数值，另加总价列', async () => {
    i18n.global.locale.value = 'zh-CN';
    const wrapper = render({ me: 10, runs: 1, prices: new Map([[34, 5]]) });
    await flushPromises();
    const heads = wrapper.findAll('thead th').map((th) => th.text());
    expect(heads).toEqual(['物品', '每流程', '总价']);
    const rows = wrapper.findAll('tbody tr');
    expect(rows[0].text()).toContain('100');
    expect(rows[0].find('.price-num').text().replace(/\D/g, '')).toMatch(/^500/);
    // 没有价格的材料显示占位符
    expect(rows[1].text()).toContain('5');
    expect(rows[1].find('.price-num').text()).toBe('—');
  });

  it('带价格时表尾有总计行：只累加有价格的材料，并提示未计入的数量', async () => {
    i18n.global.locale.value = 'zh-CN';
    const wrapper = render({ me: 0, runs: 1, prices: new Map([[34, 5]]) });
    await flushPromises();
    const foot = wrapper.find('tfoot tr');
    expect(foot.exists()).toBe(true);
    expect(foot.find('th').text()).toContain('总计');
    expect(foot.find('th').text()).toContain('1 项无价格');
    expect(foot.find('.price-num').text().replace(/D/g, '')).toMatch(/^500/);
  });

  it('不传价格时没有总计行', async () => {
    const wrapper = render({ me: 0, runs: 1 });
    await flushPromises();
    expect(wrapper.find('tfoot').exists()).toBe(false);
  });
});
