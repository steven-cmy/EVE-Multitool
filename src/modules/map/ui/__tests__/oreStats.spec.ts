// @vitest-environment jsdom
import { flushPromises, shallowMount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import OreStats from '../OreStats.vue';

const waiting = vi.hoisted(() => new Map<number, () => void>());
vi.mock('@/core/sde/queries', () => ({
  getType: (id: number) =>
    new Promise((resolve) => waiting.set(id, () => resolve({ name: { en: `Ore ${id}` } }))),
}));
const ores = vi.hoisted(() => ({ belts: vi.fn() }));
vi.mock('../../domain/ores', async (original) => ({
  ...(await original<typeof import('../../domain/ores')>()),
  loadBeltOres: ores.belts,
}));

const mount = (id: number) =>
  shallowMount(OreStats, {
    props: { kind: 'belt', id, lang: 'en' },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', missingWarn: false, messages: {} })],
      stubs: {
        BusyArea: { template: '<div><slot /></div>' },
        TypeLabel: { props: ['name'], template: '<b>{{ name }}</b>' },
      },
    },
  });

beforeEach(() => {
  waiting.clear();
  ores.belts.mockResolvedValue(
    new Map([
      [1, new Map([[1230, 5]])],
      [2, new Map([[18, 7]])],
    ]),
  );
});

it('换到另一条带后，先选的那条晚到的结果不会盖掉新的', async () => {
  const wrapper = mount(1);
  await flushPromises();
  await wrapper.setProps({ id: 2 });
  await flushPromises();
  waiting.get(18)!();
  await flushPromises();
  waiting.get(1230)!();
  await flushPromises();
  expect(wrapper.findAll('b').map((b) => b.text())).toEqual(['Ore 18']);
});

it('没有矿石和加载失败分开写', async () => {
  const empty = mount(3);
  await flushPromises();
  expect(empty.text()).toContain('map.ore.none');
  ores.belts.mockRejectedValue(new Error('offline'));
  const failed = mount(1);
  await flushPromises();
  expect(failed.text()).toContain('map.ore.failed');
  expect(failed.text()).not.toContain('map.ore.none');
});
