// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import EpicView from '../EpicView.vue';
import { mountAt } from './mount';

vi.mock('../../domain/load', async () => {
  const { agentData } = await import('../../domain/__tests__/fixture');
  const step = (id: number, next: number[], agentID = 1) => ({
    id,
    name: { en: `Mission ${id}` },
    agentID,
    kind: 'talk',
    next,
  });
  return {
    loadAgentData: async () => agentData(),
    loadEpicArcs: async () => [
      {
        id: 7,
        name: { en: 'Stars' },
        factionID: 500001,
        restartDays: 90,
        steps: [step(1, [2, 3]), step(2, [4]), step(3, [4], 7), step(4, [])],
      },
      { id: 9, name: { en: 'Course' }, steps: [step(5, [6]), step(6, [])] },
    ],
  };
});
vi.mock('@/core/sde/npcNames', async (original) => ({
  ...(await original<object>()),
  npcEntityName: (id?: number) => id && `Entity ${id}`,
  stationName: (id: number) => `Station ${id}`,
}));
vi.mock('@/core/sde/industry', async (original) => ({
  ...(await original<object>()),
  loadSystemsIndex: async () => ({ systems: [[30000142, 'Jita', '吉他', 1, 0.9]] }),
}));

it('网址没写时是第一条，分段写明接下来去哪一段', async () => {
  const { wrapper } = await mountAt(EpicView, '/agents/epic');
  expect(wrapper.get('.epic-head').text()).toContain('Entity 500001 · 4 steps · Can be repeated');
  const parts = wrapper.findAll('[data-test="part"]');
  expect(parts.map((part) => part.get('h3').text())).toEqual([
    'Part 1',
    'Part 2',
    'Part 3',
    'Part 4',
  ]);
  expect(parts[0]!.get('.epic-next').text()).toBe('Choose one: Part 2Part 3');
  expect(parts[1]!.get('.epic-next').text()).toBe('Next: Part 4');
  expect(parts[3]!.get('.epic-next').text()).toBe('The arc ends here');
  // 信标链接到星系的实体列表
  expect(parts[2]!.get('a').attributes('href')).toBe('/map/30000145?tab=list');
});

it('新飞行员课程默认收起，打开的就是课程时展开；只有一段时不写标题', async () => {
  const { wrapper, router } = await mountAt(EpicView, '/agents/epic/999');
  expect(wrapper.get('.epic-head h2').text()).toBe('Stars');
  expect(wrapper.find('[data-test="course"]').exists()).toBe(false);
  await wrapper.get('[data-test="courses"]').trigger('click');
  expect(wrapper.findAll('[data-test="course"]')).toHaveLength(1);
  await router.push('/agents/epic/9');
  await flushPromises();
  expect(wrapper.get('.epic-head').text()).toBe('Course2 steps');
  expect(wrapper.find('[data-test="part"] h3').exists()).toBe(false);
});
