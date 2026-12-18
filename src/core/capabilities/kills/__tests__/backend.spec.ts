// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '@/core/backend';
import { createBackendKillSource } from '../backend';

const meta = {
  name: 'eve-multitool',
  api: 'v1',
  version: '1',
  build: 'x',
  tenant: 'tranquility',
  modules: [],
  uptime_seconds: 1,
};

const kill = (id: number, time: string) => ({
  killmailID: id,
  hash: 'h',
  time,
  solarSystemID: 30000142,
  position: null,
  victim: { shipTypeID: 587, damageTaken: 10, characterID: null },
  attackers: [{ damageDone: 10, finalBlow: true, shipTypeID: null, allianceID: 99 }],
  zkb: {
    totalValue: 1,
    points: 1,
    npc: false,
    solo: false,
    awox: false,
    locationID: null,
    labels: [],
  },
  items: [{ typeID: 34, quantity: 5 }],
});

const NOW = Date.parse('2026-12-10T06:00:00Z');
const status = {
  coverageFrom: NOW / 1000 - 7200,
  caughtUpAt: NOW / 1000 - 5,
  killCount: 1,
  lastSequence: 1,
  newest: 0,
  oldest: 0,
  retentionDays: 90,
};
const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });
const fallback = { getKillmails: vi.fn(async () => []) };

const goOnline = async () => {
  vi.stubEnv('VITE_BACKEND_BASE', 'https://api.example');
  await probeBackend(async () => ({ ok: true, json: async () => meta }));
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await probeBackend();
});

const sourceWith = (handler: (url: string) => unknown) =>
  createBackendKillSource(fallback, vi.fn(async (url: string) => handler(url)) as never, () => NOW);

const system = { type: 'systemID', id: 30000142 } as const;
const from = NOW - 3_600_000;
const to = NOW - 1_800_000;

describe('击杀的后端来源', () => {
  it('窗口在覆盖范围内时一次取完，转成战报的击杀结构并按新到旧排序', async () => {
    await goOnline();
    const urls: string[] = [];
    const source = sourceWith((url) => {
      urls.push(url);
      return url.includes('/status')
        ? reply(status)
        : reply({
            truncated: false,
            kills: [kill(1, '2026-12-10T05:10:00Z'), kill(2, '2026-12-10T05:20:00Z')],
          });
    });
    const kills = await source.getWindow(system, from, to);
    expect(kills?.map((k) => k.killmailID)).toEqual([2, 1]);
    expect(kills?.[0]?.victim.characterID).toBeUndefined();
    expect(kills?.[0]?.items).toEqual([{ typeID: 34, quantity: 5 }]);
    expect(kills?.[0]?.attackers[0]?.allianceID).toBe(99);
    expect(urls[1]).toContain(
      '/v1/kills/window?system=30000142&from=2026-12-10T05:00:00Z&to=2026-12-10T05:30:00Z',
    );
  });

  it('军团、联盟、角色走实体接口', async () => {
    await goOnline();
    const urls: string[] = [];
    const source = sourceWith((url) => {
      urls.push(url);
      return url.includes('/status') ? reply(status) : reply({ truncated: false, kills: [] });
    });
    await source.getWindow({ type: 'allianceID', id: 99 }, from, to);
    expect(urls[1]).toContain('/v1/kills/entity/alliance/99?');
  });

  it.each([
    ['窗口早于覆盖起点', { ...status, coverageFrom: NOW / 1000 - 600 }],
    ['窗口晚于采集器追平时间', { ...status, caughtUpAt: from / 1000 }],
    ['采集器还没追平过', { ...status, caughtUpAt: 0 }],
  ])('%s时不用后端', async (_name, info) => {
    await goOnline();
    const source = sourceWith(() => reply(info));
    expect(await source.getWindow(system, from, to)).toBeUndefined();
  });

  it('结果被截断、请求失败、不支持的实体都不用后端', async () => {
    await goOnline();
    const truncated = sourceWith((url) =>
      url.includes('/status') ? reply(status) : reply({ truncated: true, kills: [] }),
    );
    expect(await truncated.getWindow(system, from, to)).toBeUndefined();
    const failing = sourceWith(() => {
      throw new Error('down');
    });
    expect(await failing.getWindow(system, from, to)).toBeUndefined();
    const other = sourceWith(() => reply(status));
    expect(await other.getWindow({ type: 'regionID', id: 10000002 }, from, to)).toBeUndefined();
  });

  it('后端不在线时不发任何请求', async () => {
    const fetchImpl = vi.fn();
    const source = createBackendKillSource(fallback, fetchImpl as never, () => NOW);
    expect(await source.getWindow(system, from, to)).toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('缺 zkb 的击杀交给后端懒加载', () => {
  const bare = (id: number, time: string) => ({ ...kill(id, time), zkb: null });

  it('取窗口后把缺 zkb 的击杀登记给后端，并记下还在排队的数量', async () => {
    await goOnline();
    const posts: unknown[] = [];
    const fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url.includes('/status')) return reply(status);
      if (url.endsWith('/v1/kills/zkb')) {
        posts.push({ method: init?.method, body: JSON.parse(init?.body ?? '{}') });
        return reply({ known: 2, pending: 2, queue: 7 });
      }
      return reply({
        truncated: false,
        kills: [
          bare(1, '2026-12-10T05:10:00Z'),
          kill(2, '2026-12-10T05:20:00Z'),
          bare(3, '2026-12-10T05:25:00Z'),
        ],
      });
    });
    const source = createBackendKillSource(fallback, fetchMock as never, () => NOW);
    expect(source.zkbPending()).toBe(0);
    await source.getWindow(system, from, to);
    expect(posts).toEqual([{ method: 'POST', body: { ids: [3, 1] } }]);
    expect(source.zkbPending()).toBe(2);
  });

  it('后面取到的窗口全都齐了，也不能让前面窗口还没补完的击杀被当成补完', async () => {
    await goOnline();
    let window = 0;
    const source = sourceWith((url) => {
      if (url.includes('/status')) return reply(status);
      if (url.endsWith('/v1/kills/zkb')) return reply({ known: 1, pending: 1, queue: 1 });
      window += 1;
      return reply({
        truncated: false,
        kills: window === 1 ? [bare(1, '2026-12-10T05:10:00Z')] : [kill(2, '2026-12-10T05:20:00Z')],
      });
    });
    await source.getWindow(system, from, to);
    expect(source.zkbPending()).toBe(1);
    await source.getWindow(system, from, to);
    expect(source.zkbPending()).toBe(1);
  });

  it('补完之后再取同一封，待补数量就减下来', async () => {
    await goOnline();
    let filled = false;
    const source = sourceWith((url) => {
      if (url.includes('/status')) return reply(status);
      if (url.endsWith('/v1/kills/zkb')) return reply({ known: 1, pending: 1, queue: 1 });
      return reply({
        truncated: false,
        kills: [filled ? kill(1, '2026-12-10T05:10:00Z') : bare(1, '2026-12-10T05:10:00Z')],
      });
    });
    await source.getWindow(system, from, to);
    expect(source.zkbPending()).toBe(1);
    filled = true;
    await source.getWindow(system, from, to);
    expect(source.zkbPending()).toBe(0);
  });

  it('后端说补完了、但手里读到的窗口还是旧的（带缓存）时，继续等到读到 zkb 为止', async () => {
    await goOnline();
    const source = sourceWith((url) => {
      if (url.includes('/status')) return reply(status);
      if (url.endsWith('/v1/kills/zkb')) return reply({ known: 1, pending: 0, queue: 0 });
      return reply({ truncated: false, kills: [bare(1, '2026-12-10T05:10:00Z')] });
    });
    await source.getWindow(system, from, to);
    expect(source.zkbPending()).toBe(1);
  });

  it('登记失败不影响窗口结果', async () => {
    await goOnline();
    const source = sourceWith((url) => {
      if (url.includes('/status')) return reply(status);
      if (url.endsWith('/v1/kills/zkb')) return reply({}, false);
      return reply({ truncated: false, kills: [bare(1, '2026-12-10T05:10:00Z')] });
    });
    const kills = await source.getWindow(system, from, to);
    expect(kills).toHaveLength(1);
    expect(source.zkbPending()).toBe(0);
  });

  it('单封击杀先问后端，不去访问 zKill', async () => {
    await goOnline();
    const direct = vi.fn(async () => []);
    const source = createBackendKillSource(
      { getKillmails: direct },
      vi.fn(async (url: string) =>
        url.endsWith('/v1/kills/zkb')
          ? reply({ known: 1, pending: 0, queue: 0 })
          : reply(kill(5, '2026-12-10T05:10:00Z')),
      ) as never,
      () => NOW,
    );
    const found = await source.getKillmails({ entity: { type: 'killID', id: 5 } });
    expect(found.map((k) => k.killmailID)).toEqual([5]);
    expect(direct).not.toHaveBeenCalled();
  });

  it('后端没有这封击杀时才退回直连 zKill', async () => {
    await goOnline();
    const direct = vi.fn(async () => []);
    const source = createBackendKillSource(
      { getKillmails: direct },
      vi.fn(async () => reply({}, false)) as never,
      () => NOW,
    );
    await source.getKillmails({ entity: { type: 'killID', id: 5 } });
    expect(direct).toHaveBeenCalledTimes(1);
  });
});

describe('登记去重与按 ID 重读', () => {
  const bare = (id: number) => ({ ...kill(id, '2026-12-10T05:10:00Z'), zkb: null });

  const setup = (
    ids: (body: { ids: number[] }) => unknown,
    windowKills = [bare(1), bare(2), bare(3)],
  ) => {
    const posts: { url: string; ids: number[] }[] = [];
    const source = createBackendKillSource(
      fallback,
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes('/status')) return reply(status);
        if (init?.body) {
          const body = JSON.parse(init.body) as { ids: number[] };
          posts.push({ url: url.replace('https://api.example', ''), ids: body.ids });
          return url.endsWith('/zkb')
            ? reply({ known: body.ids.length, pending: body.ids.length, queue: 1 })
            : reply(ids(body));
        }
        return reply({ truncated: false, kills: windowKills });
      }) as never,
      () => NOW,
    );
    return { source, posts };
  };

  it('同一封只登记一次', async () => {
    await goOnline();
    const { source, posts } = setup(() => ({}));
    await source.getWindow(system, from, to);
    await source.getWindow(system, from, to);
    await source.getWindow(system, from, to);
    expect(posts).toHaveLength(1);
    expect(source.zkbProgress()).toEqual({ done: 0, total: 3 });
  });

  it('按 ID 只重读还缺的，补到的记进进度；库里没有的不再等；之后读到的旧窗口也带上 zkb', async () => {
    await goOnline();
    const { source, posts } = setup(() => ({
      truncated: false,
      kills: [kill(1, '2026-12-10T05:10:00Z'), bare(2)],
    }));
    await source.getWindow(system, from, to);
    const found = await source.refillZkb();
    expect(found.map((k) => k.killmailID)).toEqual([1]);
    expect(posts[posts.length - 1]).toEqual({ url: '/v1/kills/ids', ids: [1, 2, 3] });
    expect(source.zkbPending()).toBe(1);
    expect(source.zkbProgress()).toEqual({ done: 1, total: 2 });
    const again = await source.getWindow(system, from, to);
    expect(again?.find((k) => k.killmailID === 1)?.zkb?.totalValue).toBe(1);
    expect(source.zkbPending()).toBe(1);
  });

  it('换一次查询进度清零，但不重复登记；刷新才重新登记', async () => {
    await goOnline();
    const { source, posts } = setup(() => ({}));
    await source.getWindow(system, from, to);
    source.resetZkb();
    expect(source.zkbProgress()).toEqual({ done: 0, total: 0 });
    await source.getWindow(system, from, to);
    expect(posts).toHaveLength(1);
    expect(source.zkbPending()).toBe(3);
    await source.retryZkb();
    expect(posts).toHaveLength(2);
  });

  it('慢查询按这次查询以来的后端累计数算，逐封补完就不再报', async () => {
    await goOnline();
    let counters = { zkbSlowKills: 5, zkbSlowFilled: 5 };
    const source = createBackendKillSource(
      fallback,
      vi.fn(async (url: string, init?: { body?: string }) => {
        if (url.includes('/status')) return reply({ ...status, ...counters });
        if (init?.body) return reply({ known: 1, pending: 1, queue: 1 });
        return reply({ truncated: false, kills: [bare(1)] });
      }) as never,
      () => NOW,
    );
    await source.getWindow(system, from, to);
    expect(await source.zkbSlow()).toBeUndefined();
    counters = { zkbSlowKills: 42, zkbSlowFilled: 17 };
    expect(await source.zkbSlow()).toEqual({ done: 12, total: 37 });
    counters = { zkbSlowKills: 42, zkbSlowFilled: 42 };
    expect(await source.zkbSlow()).toBeUndefined();
  });
});
