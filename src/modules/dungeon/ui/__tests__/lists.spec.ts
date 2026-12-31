// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mission, Site } from '../../domain/data';
import DungeonFilters from '../DungeonFilters.vue';
import MissionsView from '../MissionsView.vue';
import SitesView from '../SitesView.vue';
import { mountAt } from './mount';

const state = vi.hoisted(() => ({ broken: false }));
vi.mock('../../domain/load', async () => {
  const { list } = await import('../../domain/__tests__/fixture');
  return {
    loadDungeons: async () => {
      if (state.broken) throw new Error('offline');
      return list();
    },
  };
});
vi.mock('@/core/sde/npcNames', async (original) => ({
  ...(await original<object>()),
  npcEntityName: (id: number) => `Faction ${id}`,
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<object>()),
  getSearchRowMap: async () => new Map(),
}));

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
  state.broken = false;
});

type Table = { props: (name: string) => unknown };
const rows = (table: Table) => (table.props('data') as (Site | Mission)[]).map(({ id }) => id);

it('站点：按网址筛选，同名的挨着；种类没有官方名称的写“没有写明”', async () => {
  const { wrapper, router } = await mountAt(SitesView, '/dungeons');
  const table = wrapper.getComponent({ name: 'DataTable' }) as unknown as Table;
  expect(rows(table)).toEqual([101, 102, 103]);
  const filters = wrapper.getComponent(DungeonFilters);
  expect(filters.props('kinds')).toEqual([
    { value: 24, label: 'Combat Sites' },
    { value: 31, label: 'Escalation' },
    { value: 43, label: 'Not stated' },
  ]);
  // 势力不明的不列进选项
  expect(filters.props('factions')).toEqual([
    { value: 500010, label: 'Faction 500010' },
    { value: 500011, label: 'Faction 500011' },
  ]);
  await filters.findAll('.chip')[2]!.trigger('click');
  await flushPromises();
  expect(router.currentRoute.value.query).toEqual({ level: '3' });
  expect(rows(table)).toEqual([101]);
  expect(wrapper.get('[data-test="total"]').text()).toBe('1 sites');
  // 同样的条件在任务里找到几个，点过去条件还在
  const other = wrapper.get('[data-test="tab-missions"]');
  expect(other.text()).toBe('Missions1');
  expect(other.attributes('href')).toBe('/dungeons/missions?level=3');
});

it('任务：没有种类可选，列出要交的物品和限时奖励', async () => {
  const { wrapper } = await mountAt(MissionsView, '/dungeons/missions?q=spy');
  expect(wrapper.find('[data-test="kind"]').exists()).toBe(false);
  const table = wrapper.getComponent({ name: 'DataTable' }) as unknown as Table;
  expect(rows(table)).toEqual([7, 8]);
  const columns = table.props('columns') as { key: string; render: (row: Mission) => unknown }[];
  const cell = (key: string, row: number) =>
    columns.find((column) => column.key === key)!.render((table.props('data') as Mission[])[row]!);
  expect(cell('item', 0)).toMatchObject({ props: { goods: { typeID: 30, count: 5 } } });
  expect(cell('bonus', 0)).toMatchObject({ props: { goods: { count: 90000 }, minutes: 45 } });
  expect(cell('item', 1)).toBe('—');
  // 8 号没有房间数据
  expect([cell('rooms', 0), cell('rooms', 1)]).toEqual([2, '—']);
});

it('读不到时写明原因，重试后列出来', async () => {
  state.broken = true;
  const { wrapper } = await mountAt(SitesView, '/dungeons');
  expect(wrapper.text()).toContain('offline');
  state.broken = false;
  await wrapper.get('.n-alert button').trigger('click');
  await flushPromises();
  expect(wrapper.findComponent({ name: 'DataTable' }).exists()).toBe(true);
});
