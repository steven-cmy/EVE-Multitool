// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { BattleKillmail } from '@/modules/battle-report/domain/types';
import BattleReportView from '../BattleReportView.vue';
import BrProgress from '../BrProgress.vue';

const NOW = Date.now();
const mk = (id: number, minutesAgo: number, victim: number, attacker: number): BattleKillmail => ({
  killmailID: id,
  hash: 'h',
  time: new Date(NOW - minutesAgo * 60_000).toISOString(),
  solarSystemID: 30000142,
  position: { x: 0, y: 0, z: 0 },
  zkb: { totalValue: 1_000_000, points: 5, npc: false, solo: false, awox: false, labels: [] },
  victim: { allianceID: victim, characterID: id, shipTypeID: 587, damageTaken: 1 },
  attackers: [
    {
      allianceID: attacker,
      characterID: 5000 + id,
      shipTypeID: 588,
      damageDone: 1,
      finalBlow: true,
    },
  ],
});

const KILLS = [mk(1, 60, 11, 22), mk(2, 58, 11, 22), mk(3, 56, 11, 22)];
/** 同一批人 36 分钟后去打别人：行动列表里的另一场 */
const NEXT: BattleKillmail[] = [4, 5, 6].map((id) => {
  const kill = mk(id, 26 - id, 33, 22);
  return {
    ...kill,
    attackers: [1, 2, 3].map((n) => ({ ...kill.attackers[0]!, characterID: 5000 + n })),
  };
});
let extra: BattleKillmail[] = [];
const getKillmails = vi.fn(
  async (query: { entity: { type: string; id: number }; year?: number }) =>
    query.entity.type === 'killID' ? [KILLS[0]!] : query.year ? [...KILLS, ...extra].reverse() : [],
);
let zkbPendingCount = 0;
let zkbTotal = 0;
const refillZkb = vi.fn(async (): Promise<BattleKillmail[]> => []);
const retryZkb = vi.fn(async () => undefined);
const zkbSlow = vi.fn(async (): Promise<{ done: number; total: number } | undefined> => undefined);
vi.mock('@/core/capabilities/kills', () => ({
  killSource: {
    getKillmails: (q: never) => getKillmails(q),
    zkbPending: () => zkbPendingCount,
    zkbProgress: () => ({ done: zkbTotal - zkbPendingCount, total: zkbTotal }),
    refillZkb: () => refillZkb(),
    retryZkb: () => retryZkb(),
    zkbSlow: () => zkbSlow(),
    resetZkb: () => undefined,
  },
}));
const loadShareMock = vi.fn();
vi.mock('@/modules/battle-report/domain/shareApi', async (original) => ({
  ...(await original<typeof import('@/modules/battle-report/domain/shareApi')>()),
  loadShare: (code: string) => loadShareMock(code),
}));
vi.mock('@/core/esi/organizations', () => ({
  resolveOrganization: async () => ({ type: 'allianceID', id: 11, name: 'Alpha Alliance' }),
}));
vi.mock('@/core/esi/entityNames', () => ({
  resolveEntityNames: async () =>
    new Map([
      [11, 'Alpha Alliance'],
      [22, 'Beta Alliance'],
    ]),
}));
vi.mock('@/modules/battle-report/domain/topologyLoader', async () => {
  const { buildTopology } = await import('@/modules/battle-report/domain/topology');
  return {
    loadTopology: async () =>
      buildTopology({ graph: new Map(), positions: new Map(), security: new Map() }),
  };
});
vi.mock('@/core/sde/celestials', () => ({
  resolveCelestialNames: async () => new Map([[40408039, { en: 'J151405 III - Moon 1' }]]),
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getType: async (id: number) => ({ typeID: id, name: { en: id === 587 ? 'Rifter' : 'Slasher' } }),
}));
vi.mock('@/core/industry', async (original) => ({
  ...(await original<typeof import('@/core/industry')>()),
  getSystemRow: async (id: number) => [id, 'Jita', '吉他', 10000002, 0.9],
  searchSystems: async () => [],
}));

let lastRouter: ReturnType<typeof createRouter> | undefined;
const mountView = async (query: Record<string, string>) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/battle-report', name: 'battle-report', component: BattleReportView },
      { path: '/map/system/:id', name: 'system-map', component: { template: '<div />' } },
      { path: '/map', name: 'map', component: { template: '<div />' } },
      { path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } },
    ],
  });
  lastRouter = router;
  await router.push({ path: '/battle-report', query });
  await router.isReady();
  const wrapper = mount(BattleReportView, { global: { plugins: [i18n, createPinia(), router] } });
  await flushPromises();
  return wrapper;
};

describe('战报页面', () => {
  beforeEach(() => {
    getKillmails.mockClear();
    extra = [];
  });

  it('行动列表：全部加入后并进当前战报，链接里带 ba；拆开后加入过的战斗留在左侧', async () => {
    extra = NEXT;
    const wrapper = await mountView({ kill: '1' });
    await flushPromises();
    expect(wrapper.findAll('.br-oplist-row')).toHaveLength(1);
    await wrapper.find('.br-oplist-all').trigger('click');
    await flushPromises();
    expect(lastRouter?.currentRoute.value.query).toMatchObject({ ba: '4', bm: '1.4' });
    expect(wrapper.findAll('.br-item')).toHaveLength(1);
    expect(wrapper.findAll('.br-oplist-row')).toHaveLength(0);
    const split = wrapper
      .findAll('button')
      .find((b) => b.text() === i18n.global.t('br.similar.split'));
    await split!.trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.br-item')).toHaveLength(2);
    expect(lastRouter?.currentRoute.value.query.ba).toBe('4');
  });

  it('按击毁报告链接参数自动查找，并列出双方的统计', async () => {
    const wrapper = await mountView({ kill: '1' });
    const text = wrapper.text();
    expect(text).toContain('Alpha Alliance');
    expect(text).toContain('Beta Alliance');
    expect(text).toContain('Rifter');
    expect(text).not.toContain('NaN');
    // 按击杀查默认就是战斗层
    expect(wrapper.find('.br-list h2').text()).toBe('Battle');
    expect(wrapper.findAll('.br-item')).toHaveLength(1);
    // 战斗下面逐个列出遭遇
    expect(wrapper.findAll('.br-children tbody tr')).toHaveLength(1);
    expect(wrapper.findAll('[data-drag-teams] .br-team')).toHaveLength(2);
    const killsTab = wrapper
      .findAll('.n-tabs-tab')
      .find((tab) => tab.text().startsWith('Killmails'));
    await killsTab?.trigger('click');
    await flushPromises();
    expect(
      wrapper.findAll('.br-kills tbody tr a[href^="https://zkillboard.com/kill/"]').length,
    ).toBeGreaterThan(0);
  });

  it('团队按人数排序并用人数最多的联盟命名；移动后重排，颜色跟着编号走', async () => {
    const wrapper = await mountView({ kill: '1' });
    const teams = () =>
      wrapper.findAll('[data-drag-teams] .br-team').map((team) => ({
        name: team.find('.br-team-head').text(),
        color: (team.element as HTMLElement).style.getPropertyValue('--side'),
      }));
    const before = teams();
    // 受害者 3 人，攻击者 3 人：人数一样，按编号
    expect(before.map((team) => team.name)).toEqual([
      expect.stringMatching(/^Team (Alpha|Beta) Alliance \(3\)$/),
      expect.stringMatching(/^Team (Alpha|Beta) Alliance \(3\)$/),
    ]);
    expect(wrapper.findAll('.br-arrow')).toHaveLength(0);
    // 第一队并进第二队：剩下的一队排到最前，颜色还是它原来的
    await wrapper.find('[data-drag-teams] .br-move select').setValue('side-2');
    await flushPromises();
    expect(teams()).toEqual([expect.objectContaining({ color: before[1]!.color })]);
    expect(teams()[0]!.name).toContain('(6)');
  });

  it('链接里的手动合并参数在页面加载后保持不变；只有一场战斗时不出现合并按钮', async () => {
    const wrapper = await mountView({ kill: '1', bm: '1.2', bs: '9' });
    expect(wrapper.findAll('.br-item')).toHaveLength(1);
    expect(wrapper.find('.br-pick').exists()).toBe(false);
    expect(lastRouter?.currentRoute.value.query).toMatchObject({ kill: '1', bm: '1.2', bs: '9' });
  });

  describe('保存的战报', () => {
    const snapshot = () => ({
      code: 'Abc123XyZ0',
      createdAt: Math.floor(Date.UTC(2026, 11, 2, 3, 4) / 1000),
      kills: KILLS,
      state: {
        v: 1,
        query: { kill: '1' },
        level: 'battle',
        selectedId: undefined,
        edits: { merges: [], splits: [], adds: [] },
        manual: [],
        ourSideId: 'side-1',
      },
    });

    it('打开分享链接：用保存的击杀重算，不访问实时数据，顶部有提示；点重新查询才回到实时', async () => {
      loadShareMock.mockResolvedValue(snapshot());
      const wrapper = await mountView({ share: 'Abc123XyZ0' });
      expect(loadShareMock).toHaveBeenCalledWith('Abc123XyZ0');
      expect(wrapper.find('.br-snapshot').text()).toContain('2026-12-02 03:04');
      expect(wrapper.text()).toContain('Alpha Alliance');
      expect(getKillmails).not.toHaveBeenCalled();
      expect(lastRouter?.currentRoute.value.query.share).toBe('Abc123XyZ0');

      const requery = wrapper.find('.br-snapshot button');
      await requery.trigger('click');
      await flushPromises();
      expect(wrapper.find('.br-snapshot').exists()).toBe(false);
      expect(getKillmails).toHaveBeenCalled();
      expect(lastRouter?.currentRoute.value.query.share).toBeUndefined();
      expect(lastRouter?.currentRoute.value.query.kill).toBe('1');
    });

    it('找不到快照时显示提示', async () => {
      loadShareMock.mockResolvedValue(undefined);
      const wrapper = await mountView({ share: 'nope' });
      expect(wrapper.text()).toContain('This saved report was not found');
      expect(wrapper.find('.br-snapshot').exists()).toBe(false);
    });
  });

  it('三个并列模式：按击杀查、星系与时间区间、战役', async () => {
    const wrapper = await mountView({ kill: '1' });
    const level = wrapper.find('.br-levels');
    expect(level.text()).not.toContain('Operation');
    const extra = wrapper
      .findAll('.n-tabs-tab')
      .find((tab) => tab.text() === 'Systems and time range');
    await extra?.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Systems (pick several)');
    expect(wrapper.text()).toContain('Time range (UTC)');
    expect(wrapper.find('.n-date-picker').exists()).toBe(true);
    expect(wrapper.find('.br-levels').exists()).toBe(false);
    const campaign = wrapper.findAll('.n-tabs-tab').find((tab) => tab.text() === 'Campaign');
    await campaign?.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Side (alliance or corporation)');
    expect(wrapper.text()).toContain('Opponent (optional)');
    expect(wrapper.text()).not.toContain('Extra modes');
  });

  describe('后端补全点数之后自动刷新', () => {
    const original = KILLS.map((kill) => ({ ...kill }));
    afterEach(() => {
      vi.useRealTimers();
      zkbPendingCount = 0;
      zkbTotal = 0;
      refillZkb.mockReset();
      refillZkb.mockImplementation(async () => []);
      retryZkb.mockClear();
      zkbSlow.mockReset();
      zkbSlow.mockImplementation(async () => undefined);
      KILLS.splice(0, KILLS.length, ...original);
    });
    const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

    it.each([
      [
        '星系与时间区间',
        () => ({ systems: '30000142', from: utc(NOW - 3 * 3_600_000), to: utc(NOW) }),
      ],
      ['战役', () => ({ campaign: 'a:11', from: utc(NOW - 3 * 3_600_000), to: utc(NOW) })],
    ])('%s：补全后不用重新加载，数字就变成最新的', async (_name, query) => {
      zkbPendingCount = 1;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const wrapper = await mountView(query());
      expect(wrapper.text()).toContain('Points');
      // 不能拿 '39' 这类数字当判据：窗口的起止时间也会出现在页面文字里，碰上整点就误判
      const before = wrapper.text();
      KILLS.splice(
        0,
        KILLS.length,
        ...original.map((kill) => ({ ...kill, zkb: { ...kill.zkb!, points: 13 } })),
      );
      zkbPendingCount = 0;
      await vi.advanceTimersByTimeAsync(21_000);
      await flushPromises();
      expect(wrapper.text()).not.toBe(before);
      expect(wrapper.text()).toContain('39');
    });

    const range = () => ({ systems: '30000142', from: utc(NOW - 3 * 3_600_000), to: utc(NOW) });
    const advance = async () => {
      await vi.advanceTimersByTimeAsync(3_000);
      await flushPromises();
    };

    it('进度条随每轮按 ID 重读推进；轮询中不重新取数，补齐时整场只重算一次', async () => {
      zkbPendingCount = 2;
      zkbTotal = 2;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const wrapper = await mountView(range());
      const bar = () => wrapper.find('.br-refill');
      const info = () => wrapper.findComponent(BrProgress).props('info');
      expect(bar().text()).toContain('Filling in batches');
      expect(info()).toMatchObject({ done: 0, total: 2 });
      const fetches = getKillmails.mock.calls.length;
      refillZkb.mockImplementationOnce(async () => {
        zkbPendingCount = 1;
        return [];
      });
      await advance();
      expect(info()).toMatchObject({ done: 1, total: 2 });
      expect(getKillmails.mock.calls.length).toBe(fetches);
      refillZkb.mockImplementationOnce(async () => {
        zkbPendingCount = 0;
        return [];
      });
      await advance();
      expect(bar().exists()).toBe(false);
      const after = getKillmails.mock.calls.length;
      expect(after).toBe(fetches * 2);
      await advance();
      expect(getKillmails.mock.calls.length).toBe(after);
      expect(refillZkb).toHaveBeenCalledTimes(2);
    });

    it('zKill 响应慢改走逐封时，进度条的标签带逐封计数', async () => {
      zkbPendingCount = 30;
      zkbTotal = 40;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const wrapper = await mountView(range());
      const text = () => wrapper.find('.br-refill').text();
      await advance();
      expect(text()).toBe('Filling in batches');
      zkbSlow.mockImplementation(async () => ({ done: 12, total: 37 }));
      await advance();
      expect(text()).toContain('one by one 12/37');
      zkbSlow.mockImplementation(async () => undefined);
      await advance();
      expect(text()).toBe('Filling in batches');
    });

    it('300 轮还没补完：停下并给出刷新按钮，点了重新登记、重新轮询', async () => {
      zkbPendingCount = 1;
      zkbTotal = 3;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const wrapper = await mountView(range());
      for (let round = 0; round < 301; round += 1) await advance();
      expect(refillZkb).toHaveBeenCalledTimes(300);
      expect(wrapper.find('.br-refill').text()).toContain('1 kills still missing data');
      await wrapper.find('.br-refill button').trigger('click');
      await flushPromises();
      expect(retryZkb).toHaveBeenCalledTimes(1);
      await advance();
      expect(refillZkb).toHaveBeenCalledTimes(301);
    });
  });

  it('输入不是击毁报告时提示，不发请求', async () => {
    const wrapper = await mountView({});
    await wrapper.find('input').setValue('not a kill');
    await wrapper.find('button.n-button--primary-type').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    expect(getKillmails).not.toHaveBeenCalled();
  });
});
