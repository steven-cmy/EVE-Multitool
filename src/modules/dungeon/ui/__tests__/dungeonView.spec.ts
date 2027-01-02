// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CrossHint from '@/shared/hud/CrossHint.vue';
import type { SceneEvents, SceneOptions, SceneRats, SceneTexts } from '../dungeonScene';
import DungeonView from '../DungeonView.vue';
import type { SceneModels } from '../sceneModels';
import { helpOf } from './help';
import { mountAt } from './mount';

const scene = vi.hoisted(() => ({
  events: undefined as unknown as SceneEvents,
  texts: undefined as unknown as SceneTexts,
  options: undefined as SceneOptions | undefined,
  rats: undefined as SceneRats | undefined,
  calls: [] as unknown[][],
  broken: false,
  noRats: false,
  models: undefined as SceneModels | undefined,
  created: vi.fn(),
}));
vi.mock('@/modules/items', () => ({
  loadDungeonModels: async () => ({ tunable: true, create: scene.created }),
}));
vi.mock('../dungeonScene', () => ({
  DungeonScene: class {
    constructor(_: HTMLElement, events: SceneEvents, texts: SceneTexts) {
      Object.assign(scene, { events, texts });
    }
    setTexts() {}
    refresh() {}
    setModels = (models?: SceneModels) => (scene.models = models);
    setRooms = (rooms: unknown[], index?: number) =>
      scene.calls.push(['rooms', rooms.length, index]);
    show = (index?: number) => scene.calls.push(['show', index]);
    setOptions = (options: SceneOptions) => (scene.options = options);
    setRats = (rats: SceneRats) => (scene.rats = rats);
    setPicked = (ids: number[]) => scene.calls.push(['picked', ...ids]);
    focus = (id: number) => scene.calls.push(['focus', id]);
    reset = () => scene.calls.push(['reset']);
    faceNorth = () => scene.calls.push(['north']);
    lookDown = () => scene.calls.push(['down']);
    dispose = () => scene.calls.push(['dispose']);
  },
}));
vi.mock('../../domain/load', async () => {
  const { list, roomsFile } = await import('../../domain/__tests__/fixture');
  const { buildRooms } = await import('../../domain/data');
  const { npcsFile, spawnsFile } = await import('../../domain/__tests__/rats');
  return {
    loadSpawns: async () => {
      if (scene.noRats) throw new Error('offline');
      return { file: spawnsFile(), npcs: npcsFile() };
    },
    loadEscalations: async () => {
      if (scene.noRats) throw new Error('offline');
      return {
        pages: [{ title: 'Rally Point', url: 'https://w/r', revision: 1, timestamp: '2024-05-06' }],
        links: [{ from: 103, to: 102, checked: false, pages: [0] }],
      };
    },
    loadDungeons: async () => list(),
    loadRooms: async (id: number) => {
      if (scene.broken) throw new Error('offline');
      // 103 借用 102 的房间：没有房间数据的副本不显示右边的内容
      return buildRooms(roomsFile(), id === 103 ? 102 : id);
    },
  };
});
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<object>()),
  // 只有凡晶石有价格
  getMarketStatsBatch: async () =>
    new Map([[1230, { buy: { best: 20, fivePercent: 19 }, sell: { best: 30, fivePercent: 31 } }]]),
}));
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
beforeEach(() => {
  calls();
  localStorage.clear();
  scene.created.mockReset().mockImplementation(() => ({ dispose: vi.fn(), setQuality: vi.fn() }));
});
afterEach(() => {
  vi.useRealTimers();
  scene.broken = scene.noRats = false;
});
const query = (router: { currentRoute: { value: { query: object } } }) =>
  router.currentRoute.value.query;

it('多间的先看总览，点一间进去，网址跟着变；选中的门写着去哪、哪些船能进', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/101');
  expect(calls()).toEqual([['rooms', 3, undefined], ['picked']]);
  expect(wrapper.get('h1').text()).toBe('Den');
  const list = wrapper.get('.rooms').text();
  expect(list).toContain('Sentry 1');
  expect(list).not.toMatch(/spawn/i);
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

it('进了一间直接按波次列出这一间的怪；点一行画出距离', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  const rats = wrapper.get('[data-test="room-rats"]');
  const waves = rats.findAll('[data-test="room-wave"]');
  expect(waves.map((wave) => wave.findAll('[data-test="rat"]').length)).toEqual([2, 1]);
  expect(waves[0]!.text()).toContain('On arrival');
  expect(waves[0]!.text()).toContain('30 km from the landing point');
  expect(waves[0]!.text()).toContain('7 × Frigate (1 of 2 types)');
  expect(rats.text()).not.toMatch(/spawn point|direction|o'clock/i);
  expect(scene.rats!.bands).toEqual([]);
  const [frigate, boss] = waves[0]!.findAll('[data-test="rat"]');
  await frigate!.get('button').trigger('click');
  expect(frigate!.findAll('.detail')).toHaveLength(2);
  expect(frigate!.text()).toContain('14 km (10 km + 4.0 km)');
  expect(frigate!.text()).toContain('No missiles');
  await boss!.get('button').trigger('click');
  expect(scene.rats!.bands).toEqual([
    { room: 1, range: [30000, 30000], text: 'On arrival · 30 km' },
  ]);
  scene.events.onPick(undefined);
  await flushPromises();
  expect(scene.rats!.bands).toEqual([]);
});

it('掉落只写了一类的：写有几种，点开列出各件；多的按市场分组分段', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101');
  await wrapper.get('[data-test="panel-rats"]').trigger('click');
  const [family, faction] = wrapper.findAll('[data-test="drop-kind"]');
  expect(family!.get('summary').text()).toBe('Pithum A-Type (2 types)');
  expect(family!.findAll('a').map((link) => link.attributes('href'))).toEqual([
    '/type/101',
    '/type/102',
  ]);
  expect(faction!.get('summary').text()).toBe('Dread Guristas modules (16 types)');
  expect(faction!.findAll('div').map((part) => part.findAll('a').length)).toEqual([2, 14]);
  expect(faction!.get('small').text()).toBe('Shield');
});

it('进场提示写在最上面，势力没有页面只写文字；没有的不显示，总览里标出哪间有', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/101');
  expect(wrapper.findAll('.rooms li').map((row) => row.find('.tag').exists())).toEqual([
    false,
    true,
    false,
  ]);
  await router.push('/dungeons/101?room=2');
  await flushPromises();
  const message = wrapper.get('[data-test="room-message"]');
  expect(message.get('h3').text()).toContain('Incoming Transmission');
  expect(message.get('.body').text()).toBe('The Guristas wait.\n\nTurn back.');
  expect(message.find('a').exists()).toBe(false);
  expect(message.find('button').exists()).toBe(false);
  await router.push('/dungeons/101?room=1');
  await flushPromises();
  expect(wrapper.find('[data-test="room-message"]').exists()).toBe(false);
});

it('点列表里的一样东西，图移过去；炮台写数值', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  calls();
  const sentry = wrapper.findAll('.things button').find((row) => row.text().includes('Sentry'))!;
  await sentry.trigger('click');
  expect(
    calls()
      .map(([name]) => name)
      .sort(),
  ).toEqual(['focus', 'picked']);
  expect(wrapper.get('[data-test="thing"]').findAll('[data-test="rat"]')).toHaveLength(1);
});

it('刷怪点：图例写明只是可能的位置，可以关掉；选中只写距离，不写是哪群怪', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  await wrapper.get('[data-test="options"]').trigger('click');
  expect(wrapper.get('[data-test="kind-spawn"]').text()).toBe('Spawn point 2');
  const note = await helpOf(wrapper.get('[data-test="dungeon-options"]'));
  expect(note).toContain('which group is unknown');
  expect(note).toContain('dashed red rings the aggression range');
  const row = wrapper.findAll('.things button').find((one) => one.text().includes('Spawn point'))!;
  await row.trigger('click');
  const card = wrapper.get('[data-test="thing"]');
  expect(card.text()).toContain('10 km from the landing point');
  expect(card.text()).not.toContain('which group is unknown');
  expect(await helpOf(card)).toContain('which group is unknown');
  expect(card.findAll('[data-test="rat"]')).toHaveLength(0);
  expect(scene.rats!.bands).toEqual([]);
  expect(wrapper.findAll('.rat.on')).toHaveLength(0);
  await wrapper.get('[data-test="kind-spawn"]').trigger('click');
  expect([...scene.options!.hidden]).toEqual(['spawn', 'scenery', 'unseen']);
});

it('看不见的实体默认不画也不列，打开后记住；同一点的东西可以换着看', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/202');
  const names = () => wrapper.findAll('.things button').map((row) => row.text());
  expect(names().some((name) => name.includes('Marker'))).toBe(false);
  const spawn = wrapper.findAll('.things button').find((row) => row.text().includes('Spawn'))!;
  await spawn.trigger('click');
  const card = () => wrapper.get('[data-test="thing"]');
  expect(card().get('[data-test="spawn-wave"]').text()).toContain('Initial + Later waves');
  expect(card().text()).toContain('Spread 1.5 km');
  expect(card().text()).toContain('Aggression range 250 km');
  const mates = () => card().findAll('[data-test="mates"] button');
  expect(mates().map((one) => one.text())).toEqual(['Beacon']);

  await wrapper.get('[data-test="options"]').trigger('click');
  await wrapper.get('[data-test="unseen"]').trigger('click');
  expect([...scene.options!.hidden]).toEqual(['scenery']);
  expect(localStorage.getItem('dungeon.unseen')).toBe('1');
  expect(names().some((name) => name.includes('Marker'))).toBe(true);
  expect(mates().map((one) => one.text())).toEqual(['Beacon', 'Marker']);
  await mates()[0]!.trigger('click');
  expect(card().get('h3').text()).toBe('Beacon');
  await wrapper.get('[data-test="unseen"]').trigger('click');
  expect(localStorage.getItem('dungeon.unseen')).toBeNull();
});

it('模型默认不画；打开后记住，画质在同一个菜单里，关掉就释放', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  await wrapper.get('[data-test="options"]').trigger('click');
  expect(scene.models).toBeUndefined();
  expect(scene.created).not.toHaveBeenCalled();
  const quality = () => wrapper.findComponent({ name: 'QualityOptions' });
  expect(quality().exists()).toBe(false);
  await wrapper.get('[data-test="models"]').trigger('click');
  await flushPromises();
  expect(scene.models).toBeDefined();
  expect(localStorage.getItem('dungeon.models')).toBe('1');
  expect(quality().exists()).toBe(true);
  const made = scene.created.mock.results.map(({ value }) => value as { dispose: () => void });
  await wrapper.get('[data-test="models"]').trigger('click');
  await flushPromises();
  expect(scene.models).toBeUndefined();
  // 开关全站共用，前面测试里没有拆掉的页面也跟着变
  for (const { dispose } of made) expect(dispose).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('dungeon.models')).toBeNull();
});

it('这一间没有写怪的说清楚；数据读不到可以重试', async () => {
  const several = await mountAt(DungeonView, '/dungeons/102');
  expect(await helpOf(several.wrapper.get('[data-test="room-rats"]'))).toContain(
    'Several versions',
  );
  scene.noRats = true;
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  scene.noRats = false;
  await wrapper.get('[data-test="room-rats"] [role="alert"] button').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('[data-test="room-wave"]')).toHaveLength(2);
});

it('只有一间的直接进去，没有总览，写错的房间号不管', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/102?room=9');
  expect(calls()).toEqual([['rooms', 1, 0], ['picked']]);
  expect(wrapper.find('.modes').exists()).toBe(false);
  // 只有一间的哪里都不写第几间
  for (const tab of ['room', 'rats', 'check', 'info']) {
    await wrapper.get(`[data-test="panel-${tab}"]`).trigger('click');
    await flushPromises();
    expect(wrapper.text()).not.toMatch(/Room \d/);
  }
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

it('同名的其他版本写副本名和特征，自己的标题下面也写；难度带刻度', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101');
  await wrapper.get('[data-test="panel-info"]').trigger('click');
  expect(wrapper.get('[data-test="feature"]').text()).toBe('3 rooms · Sentry 1 · Container 1');
  const text = wrapper.get('[role="tabpanel"]').text();
  expect(text).toContain('3 / 5');
  expect(wrapper.get('[data-test="anomaly"]').text()).toBe('5 / 10');
  const versions = wrapper.get('[data-test="versions"]');
  expect(versions.get('a').text()).toBe('Den · Bunker');
  expect(versions.get('a').attributes('href')).toBe('/dungeons/102');
  // 势力和难度不同才写
  expect(versions.text()).toContain('difficulty DED 6/10');
  const invasion = await mountAt(DungeonView, '/dungeons/103');
  expect(invasion.wrapper.find('[data-test="feature"]').exists()).toBe(false);
  await invasion.wrapper.get('[data-test="panel-info"]').trigger('click');
  expect(invasion.wrapper.get('[role="tabpanel"]').text()).not.toMatch(/9 \/ 5|Anomaly level/);
});

it('开关种类、距离圈和 2D 都交给画布；2D、3D 和星图记的是同一个，罗盘只在 3D 有', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=2');
  // 没选过时和星图一样从 2D 开始
  expect(scene.options!.mode).toBe('2d');
  expect(wrapper.find('[data-test="map-compass"]').exists()).toBe(false);
  await wrapper.get('[data-test="mode"]').trigger('click');
  expect(localStorage.getItem('map.view')).toBe('3d');
  scene.events.onTurn(30);
  await flushPromises();
  calls();
  const compass = wrapper.get('[data-test="map-compass"]');
  expect(compass.html()).toContain('rotate(30 22 22)');
  await compass.trigger('click');
  await compass.trigger('click');
  expect(calls()).toEqual([['north'], ['down']]);
  await wrapper.get('[data-test="options"]').trigger('click');
  await wrapper.get('[data-test="kind-sentry"]').trigger('click');
  await wrapper.get('[data-test="rings"]').trigger('click');
  expect(scene.options).toEqual({
    hidden: new Set(['sentry', 'scenery', 'unseen']),
    rings: false,
    mode: '3d',
  });
  localStorage.removeItem('map.view');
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

it('总表：点一行去那一间，那一行亮；点图上的炮台，对应的行亮', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/101');
  await wrapper.get('[data-test="panel-rats"]').trigger('click');
  const panel = () => wrapper.get('[role="tabpanel"]');
  expect(panel().get('[data-test="site-total"]').text()).toContain('9–12 NPCs');
  expect(panel().text()).toContain('Spawns when the last Boss is destroyed');
  expect(panel().findAll('[data-test="unchecked"]')).toHaveLength(1);
  expect(panel().get('[data-test="site-total"] [data-test="worth"]').text()).toMatch(/\d/);
  expect(panel().html()).toContain('data-cur="ISK/HP"');
  expect(await helpOf(panel().get('[data-test="site-total"]'))).toContain('“Fit check”');
  // 一种也查不到数值的小计不写 0
  expect(panel().text()).toMatch(/0 NPCs · Stats unknown/i);
  expect(panel().get('[data-test="mark-scram"]').attributes('style')).toContain('background');
  expect(panel().get('[data-test="mark-wave"]').attributes('aria-label')).toBe(
    'When the last one is destroyed: Wave 1',
  );
  calls();
  const row = () =>
    panel()
      .findAll('[data-test="rat"]')
      .find((one) => one.text().includes('Twin'))!;
  await row().get('button').trigger('click');
  await flushPromises();
  expect(query(router)).toEqual({ room: '2' });
  expect(row().classes()).toContain('on');
  expect(row().text()).toContain('strength 1 · 30 km · lasts 5 s');

  scene.events.onPick(undefined);
  await flushPromises();
  expect(row().classes()).not.toContain('on');
  const [sentry] = [...scene.rats!.marks.keys()];
  scene.events.onPick(sentry);
  await flushPromises();
  expect(panel().findAll('.rat.on')).toHaveLength(1);
  expect(panel().get('.rat.on').text()).toContain('Sentry');
});

it('没有配上的写原因，不列怪；页脚写页面、修订时间和授权；读不到可以重试', async () => {
  const several = await mountAt(DungeonView, '/dungeons/102');
  await several.wrapper.get('[data-test="panel-rats"]').trigger('click');
  expect(await helpOf(several.wrapper.get('[data-test="rats-unknown"]'))).toContain(
    'Several versions',
  );
  const fine = several.wrapper.get('[data-test="map-fine"]');
  expect(fine.text()).toContain('Den (revised 2024-05-06)');
  expect(fine.text()).toContain('CC BY-SA 4.0');

  scene.noRats = true;
  const none = await mountAt(DungeonView, '/dungeons/201');
  await none.wrapper.get('[data-test="panel-rats"]').trigger('click');
  scene.noRats = false;
  await none.wrapper.get('[role="tabpanel"] [role="alert"] button').trigger('click');
  await flushPromises();
  expect(none.wrapper.get('[data-test="rats-unknown"]').text()).toContain('Unknown');
  expect(none.wrapper.html()).toContain('eve-survival.org');
});

it('选中箱子写里面有什么，任务物品写固定还是可能', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/101?room=3');
  await wrapper.get('.things button').trigger('click');
  const card = wrapper.get('[data-test="thing"]');
  expect(card.text()).toContain('Always');
  expect(card.get('a[href="/type/9"]').text()).toBe('Key');
});

it('概要里写可能触发的远征，远征反过来写由谁触发；wiki 没写的不显示，读不到可以重试', async () => {
  const info = async (path: string) => {
    const { wrapper } = await mountAt(DungeonView, path);
    await wrapper.get('[data-test="panel-info"]').trigger('click');
    await flushPromises();
    return wrapper;
  };
  const to = (await info('/dungeons/103')).get('[data-test="escalation-to"]');
  expect(to.get('a').attributes('href')).toBe('/dungeons/102');
  expect(to.get('li').text()).toContain('Unverified');
  const help = await helpOf(to);
  expect(help).toContain('only one of the two');
  expect(help).toContain('Rally Point (revised 2024-05-06)');
  const expedition = await info('/dungeons/102');
  expect(expedition.find('[data-test="escalation-to"]').exists()).toBe(false);
  expect(expedition.get('[data-test="escalation-from"] a').attributes('href')).toBe(
    '/dungeons/103',
  );
  expect((await info('/dungeons/101')).html()).not.toContain('escalation-');

  scene.noRats = true;
  const broken = await info('/dungeons/103');
  scene.noRats = false;
  await broken.get('[role="tabpanel"] [role="alert"] button').trigger('click');
  await flushPromises();
  expect(broken.find('[data-test="escalation-to"]').exists()).toBe(true);
});

it('采集：几间都有时先列合计，再按房间小计；点一下过去标出来；没有的副本不显示这一栏', async () => {
  const { wrapper, router } = await mountAt(DungeonView, '/dungeons/203');
  await wrapper.get('[data-test="panel-mining"]').trigger('click');
  await flushPromises();
  const blocks = wrapper.findAll('[data-test="ores"]');
  expect(blocks.map((block) => block.find('.wave-head').text())).toEqual([
    'Whole site',
    'Room 1',
    'Room 3',
  ]);
  expect(blocks[1]!.text()).toContain('500 units');
  expect(blocks[1]!.text()).toContain('50 m³');
  expect(blocks[1]!.text()).not.toContain('Incomplete');
  expect(blocks[2]!.text()).toContain('No market price');
  expect(blocks[2]!.text()).toContain('Incomplete');
  calls();
  await blocks[2]!.findAll('[data-test="show-ore"]')[1]!.trigger('click');
  await flushPromises();
  expect(query(router)).toEqual({ room: '3' });
  const [last] = calls().reverse();
  expect(last).toHaveLength(3);
  expect(wrapper.findAll('[data-test="ore"].on')).toHaveLength(2);

  await router.push('/dungeons/101');
  await flushPromises();
  expect(wrapper.find('[data-test="panel-mining"]').exists()).toBe(false);
  expect(wrapper.find('.rooms').exists()).toBe(true);
});

it('布景默认不列、不能选中，打开后记住；关掉时选着的布景也取消', async () => {
  const { wrapper } = await mountAt(DungeonView, '/dungeons/204');
  const row = () =>
    wrapper.findAll('.things button').find((one) => one.text().includes('Billboard'));
  expect(row()).toBeUndefined();
  expect(wrapper.text()).toContain('Rock');
  await wrapper.get('[data-test="options"]').trigger('click');
  expect(wrapper.find('[data-test="kind-scenery"]').exists()).toBe(false);
  await wrapper.get('[data-test="scenery"]').trigger('click');
  expect(localStorage.getItem('dungeon.scenery')).toBe('1');
  expect([...scene.options!.hidden]).toEqual(['unseen']);
  await row()!.trigger('click');
  expect(wrapper.get('[data-test="thing"] h3').text()).toBe('Billboard');
  await wrapper.get('[data-test="scenery"]').trigger('click');
  await flushPromises();
  expect(wrapper.find('[data-test="thing"]').exists()).toBe(false);
  expect([...scene.options!.hidden]).toEqual(['scenery', 'unseen']);
});
