// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CrossHint from '@/shared/hud/CrossHint.vue';
import type { SceneEvents, SceneOptions, SceneTexts } from '../dungeonScene';
import DungeonView from '../DungeonView.vue';
import { mountAt } from './mount';

const scene = vi.hoisted(() => ({
  events: undefined as unknown as SceneEvents,
  texts: undefined as unknown as SceneTexts,
  options: undefined as SceneOptions | undefined,
  calls: [] as unknown[][],
  broken: false,
}));
vi.mock('../dungeonScene', () => ({
  DungeonScene: class {
    constructor(_: HTMLElement, events: SceneEvents, texts: SceneTexts) {
      Object.assign(scene, { events, texts });
    }
    setTexts() {}
    setRooms = (rooms: unknown[], index?: number) =>
      scene.calls.push(['rooms', rooms.length, index]);
    show = (index?: number) => scene.calls.push(['show', index]);
    setOptions = (options: SceneOptions) => (scene.options = options);
    setPicked = (ids: number[]) => scene.calls.push(['picked', ...ids]);
    focus = (id: number) => scene.calls.push(['focus', id]);
    reset = () => scene.calls.push(['reset']);
    dispose = () => scene.calls.push(['dispose']);
  },
}));
vi.mock('../../domain/load', async () => {
  const { list, roomsFile } = await import('../../domain/__tests__/fixture');
  const { buildRooms } = await import('../../domain/data');
  return {
    loadDungeons: async () => list(),
    loadRooms: async (id: number) => {
      if (scene.broken) throw new Error('offline');
      return buildRooms(roomsFile(), id);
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
vi.mock('@/core/sde/queries', async (original) => ({
  ...(await original<object>()),
  getTypeList: async () => ({
    typeListID: 445,
    displayDescription: { en: '<b>Cruiser size</b> or smaller' },
    includedGroupIDs: [25, 26],
  }),
  getGroup: async (id: number) => ({ groupID: id, name: { en: `Group ${id}` } }),
}));

const calls = () => scene.calls.splice(0);
beforeEach(() => void calls());
afterEach(() => {
  vi.useRealTimers();
  scene.broken = false;
});
const query = (router: { currentRoute: { value: { query: object } } }) =>
  router.currentRoute.value.query;

it('多间的先看总览，点一间进去，网址跟着变；选中的门写着去哪、哪些船能进', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/101');
  expect(calls()).toEqual([['rooms', 3, undefined], ['picked']]);
  expect(wrapper.get('h1').text()).toBe('Den');
  const list = wrapper.get('.rooms').text();
  expect(list).toContain('Spawn point 2 · Sentry 1');
  expect(list).toContain('Room 3 (inferred)');

  scene.events.onRoom(1);
  await flushPromises();
  expect(query(router)).toEqual({ room: '2' });
  expect(calls()).toEqual([['show', 1], ['picked']]);
  // 普通建筑同样的合成一行，写最近的
  expect(wrapper.text()).toContain('Rock× 2');
  // 编号从第 1 间的门数起，每间先数门
  const gate = 2;
  scene.events.onPick(gate);
  await flushPromises();
  const card = wrapper.get('[data-test="thing"]');
  expect(card.text()).toContain('28 km from the landing point');
  expect(card.text()).toContain('Cruiser size or smaller');
  expect(card.text()).toContain('Group 25');
  await card.get('[data-test="through"]').trigger('click');
  await flushPromises();
  expect(query(router)).toEqual({ room: '3' });
});

it('刷新区写明波次未知；点列表里的一样东西，图移过去', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  calls();
  const spawn = wrapper
    .findAll('.things button')
    .find((row) => row.text().includes('Spawn point 1'))!;
  await spawn.trigger('click');
  expect(
    calls()
      .map(([name]) => name)
      .sort(),
  ).toEqual(['focus', 'picked']);
  expect(wrapper.get('[data-test="thing"]').text()).toContain('Wave and NPCs unknown.');
});

it('只有一间的直接进去，没有总览，写错的房间号不管', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/102?room=9');
  expect(calls()).toEqual([['rooms', 1, 0], ['picked']]);
  expect(wrapper.find('.modes').exists()).toBe(false);
});

it('缩小到头再继续缩小回总览；提示过一会儿自己收起', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/101?room=1');
  vi.useFakeTimers();
  scene.events.onEdge(0.5);
  await wrapper.vm.$nextTick();
  expect(wrapper.getComponent(CrossHint).props()).toMatchObject({ share: 0.5 });
  vi.advanceTimersByTime(3000);
  await wrapper.vm.$nextTick();
  expect(wrapper.getComponent(CrossHint).props('text')).toBeUndefined();
  vi.useRealTimers();
  scene.events.onEdge(1);
  await flushPromises();
  expect(query(router)).toEqual({});
});

it('任务：写出奖励和物品可能在哪，一点就去那一间把箱子都标出来', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/201?mission=7');
  await wrapper.get('[data-test="panel-info"]').trigger('click');
  const text = wrapper.get('[role="tabpanel"]').text();
  expect(text).toContain('Several containers are possible.');
  expect(text).toContain('100,000 ISK');
  expect(text).toContain('within 45 min');
  const other = wrapper.get('[data-test="versions"] a');
  expect(other.attributes('href')).toBe('/dungeons/202?mission=8');
  calls();
  await wrapper.get('[data-test="find-1"]').trigger('click');
  await flushPromises();
  expect(query(router)).toEqual({ mission: '7', room: '2' });
  expect(calls()).toContainEqual(['picked', 2, 3]);
});

it('开关种类、距离圈和俯视都交给画布', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  await wrapper.get('[data-test="top"]').trigger('click');
  await wrapper.get('[data-test="options"]').trigger('click');
  await wrapper.get('[data-test="kind-sentry"]').trigger('click');
  await wrapper.get('[data-test="rings"]').trigger('click');
  expect(scene.options).toEqual({ hidden: new Set(['sentry']), rings: false, top: true });
});

it('没有这个副本、读不到时说清楚；离开时拆掉画布', async () => {
  const none = await mountAt(DungeonView, '/dungeons/999');
  expect(none.wrapper.text()).toContain('no room data');
  scene.broken = true;
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101');
  expect(wrapper.get('[role="alert"]').text()).toContain('could not be loaded');
  scene.broken = false;
  calls();
  await wrapper.get('[role="alert"] button').trigger('click');
  await flushPromises();
  expect(calls()).toContainEqual(['rooms', 3, undefined]);
  wrapper.unmount();
  expect(calls()).toContainEqual(['dispose']);
});
