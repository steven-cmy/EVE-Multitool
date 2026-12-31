// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authPrompt, closeAuth } from '@/core/sso/authPrompt';
import type { Agent } from '../../domain/data';
import type { AgentGroup } from '../../domain/filter';
import AgentGroupTable from '../AgentGroupTable.vue';
import AgentsView from '../AgentsView.vue';
import AgentTable from '../AgentTable.vue';
import { mountAt } from './mount';

vi.mock('../../domain/load', async () => {
  const { agentData } = await import('../../domain/__tests__/fixture');
  return { loadAgentData: async () => agentData(), loadEnglishNames: async () => new Map() };
});
vi.mock('@/core/sde/npcNames', async (original) => ({
  ...(await original<object>()),
  npcEntityName: (id: number) => `Entity ${id}`,
  stationNames: (id: number) => ({ en: `Station ${id}` }),
  stationName: (id: number) => `Station ${id}`,
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<object>()),
  loadSystemsIndex: async () => ({
    systems: [
      [30000142, 'Jita', '吉他', 1, 0.9],
      [30000144, 'Perimeter', '皮尔米特', 1, 0.3],
      [30000145, 'New Caldari', '新加达里', 1, 1],
    ],
  }),
}));
vi.mock('@/core/sde/gates', () => ({
  loadGateGraph: async () =>
    new Map([
      [30000142, [30000144]],
      [30000144, [30000142]],
    ]),
}));
vi.mock('@/shared/market/defaultLocation', () => ({ characterSystemId: async () => undefined }));

const ids = (rows: unknown) => (rows as Agent[]).map(({ id }) => id).sort((a, b) => a - b);
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  closeAuth();
});

it('按网址筛选，没有列出的活动和教程类写有几个，点了也列出来', async () => {
  const { wrapper, router } = await mountAt(AgentsView, '/agents?corp=100&q=jita');
  const table = wrapper.getComponent(AgentTable);
  expect(ids(table.props('rows'))).toEqual([1, 2, 3]);
  expect(wrapper.get('[data-test="total"]').text()).toBe('3 agents');
  expect(wrapper.find('[data-test="hidden"]').exists()).toBe(false);

  await router.replace('/agents');
  await flushPromises();
  expect(wrapper.get('[data-test="hidden"]').text()).toContain('3');
  await wrapper.get('[data-test="show-hidden"]').trigger('click');
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ all: '1' });
  expect(ids(wrapper.getComponent(AgentTable).props('rows'))).toHaveLength(10);
});

it('没有授权时点“只看现在能接的”只弹说明，不加条件，也没有“能不能接”一列', async () => {
  const { wrapper, router } = await mountAt(AgentsView, '/agents');
  expect(wrapper.getComponent(AgentTable).props('accessOf')).toBeUndefined();
  await wrapper.get('[data-test="only-open"]').trigger('click');
  await flushPromises();
  expect(authPrompt.value?.scopes).toHaveLength(2);
  expect(router.currentRoute.value.query).toEqual({});
  await wrapper.get('[data-test="only-locator"]').trigger('click');
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ locator: '1' });
});

it('点合并后的数量改成逐个列出这一处，其他条件不变', async () => {
  const { wrapper, router } = await mountAt(AgentsView, '/agents?view=stations&corp=100');
  const table = wrapper.getComponent(AgentGroupTable);
  const groups = table.props('rows') as AgentGroup[];
  expect(groups.map(({ key }) => key)).toEqual(['60000001', 'site-500', 'site-501']);
  table.vm.$emit('open', groups[1]);
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ corp: '100', site: '500' });
  expect(ids(wrapper.getComponent(AgentTable).props('rows'))).toEqual([7]);
  expect(wrapper.get('[data-test="site"]').text()).toContain('Rusty Ridge Mine');
});

it('选了势力后，不属于它的军团去掉', async () => {
  const { wrapper, router } = await mountAt(AgentsView, '/agents?corp=100');
  const select = wrapper.getComponent('[data-test="faction"]') as unknown as {
    vm: { $emit: (name: string, value: number) => void };
  };
  select.vm.$emit('update:value', 500002);
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ faction: '500002' });
});
