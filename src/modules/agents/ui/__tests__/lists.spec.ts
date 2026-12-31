// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import SpaceAgents from '../SpaceAgents.vue';
import StationAgents from '../StationAgents.vue';
import { mountAt } from './mount';

vi.mock('../../domain/load', async () => {
  const { agentData } = await import('../../domain/__tests__/fixture');
  return { loadAgentData: async () => agentData() };
});
vi.mock('@/core/sde/npcNames', async (original) => ({
  ...(await original<object>()),
  npcEntityName: (id: number) => `Entity ${id}`,
}));

it('没有代理人的空间站、星系什么都不显示', async () => {
  const station = await mountAt(StationAgents, '/map', { stationId: 60000003 });
  expect(station.wrapper.text()).toBe('');
  const space = await mountAt(SpaceAgents, '/map', { systemId: 30000142 });
  expect(space.wrapper.text()).toBe('');
});

it('空间站按军团分组，人多的在前；活动和教程类点开才列，不算在数量里', async () => {
  const { wrapper } = await mountAt(StationAgents, '/map', { stationId: 60000001 });
  expect(wrapper.get('h3').text()).toBe('Agents 4');
  expect(wrapper.findAll('.group').map((group) => group.text())).toEqual([
    'Entity 100Entity 500001',
    'Entity 101Entity 500002',
  ]);
  const names = () => wrapper.findAll('[data-test="agent"]').map((row) => row.text());
  expect(names().map((text) => /Agent \d+/.exec(text)![0])).toEqual([
    'Agent 2',
    'Agent 3',
    'Agent 1',
    'Agent 4',
  ]);
  expect(names()[1]).toContain('Electromagnetic Physics');
  expect(wrapper.get('a[href="/type/20415"]').text()).toBe('Electromagnetic Physics');
  await wrapper.get('[data-test="more"]').trigger('click');
  expect(names()).toHaveLength(5);
});

it('换了空间站后，展开的最后一行重新收起', async () => {
  const { wrapper } = await mountAt(StationAgents, '/map', { stationId: 60000002 });
  await wrapper.setProps({ stationId: 60000001 });
  await wrapper.get('[data-test="more"]').trigger('click');
  await wrapper.setProps({ stationId: 60000002 });
  expect(wrapper.get('h3').text()).toBe('Agents 1');
  expect(wrapper.get('[data-test="more"]').attributes('aria-expanded')).toBe('false');
});

it('太空代理人按信标分组，活动和教程类照常列出，没有名称的写未知信标', async () => {
  const { wrapper } = await mountAt(SpaceAgents, '/map', { systemId: 30000145 });
  const groups = wrapper.findAll('.group').map((group) => group.text());
  expect(groups).toEqual(['Rusty Ridge Mine: 2', 'Unknown beacon: 1']);
  expect(wrapper.findAll('[data-test="agent"]')).toHaveLength(3);
  expect(wrapper.text()).toContain('Tutorial');
  expect(wrapper.text()).toContain('probes');
});
