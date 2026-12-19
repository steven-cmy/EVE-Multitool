import { describe, expect, it, vi } from 'vitest';
import { adaptZkillKillmail, buildZkillPath, createZkillClient } from '../zkill';

const raw = {
  killmail_id: 7,
  killmail_time: '2026-12-09T05:59:12Z',
  solar_system_id: 30000142,
  victim: {
    alliance_id: 1,
    corporation_id: 10,
    character_id: 100,
    ship_type_id: 587,
    damage_taken: 50,
    position: { x: 1, y: 2, z: 3 },
  },
  attackers: [
    { corporation_id: 20, damage_done: 50, final_blow: true, ship_type_id: 588, character_id: 200 },
  ],
  zkb: {
    hash: 'abc',
    totalValue: 1234.5,
    points: 3,
    npc: false,
    solo: true,
    awox: false,
    locationID: 60003760,
    labels: ['pvp'],
  },
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'cache-control': 'public, max-age=3600' },
    ...init,
  });

const fixture = () => {
  let time = 1_000_000;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      time += ms;
    },
    advance: (ms: number) => {
      time += ms;
    },
    sleeps,
  };
};

describe('buildZkillPath', () => {
  it('舰船过滤紧跟实体', () => {
    expect(buildZkillPath({ entity: { type: 'characterID', id: 5 }, shipTypeID: 587 })).toBe(
      '/characterID/5/shipTypeID/587/',
    );
    expect(() => buildZkillPath({ entity: { type: 'characterID', id: 5 }, shipTypeID: 0 })).toThrow();
  });

  it('实体过滤在前，时间与分页在后，保留结尾斜杠', () => {
    expect(buildZkillPath({ entity: { type: 'systemID', id: 30000142 } })).toBe(
      '/systemID/30000142/',
    );
    expect(
      buildZkillPath({
        entity: { type: 'allianceID', id: 5 },
        side: 'kills',
        pastSeconds: 7200,
        page: 3,
      }),
    ).toBe('/allianceID/5/kills/pastSeconds/7200/page/3/');
    expect(
      buildZkillPath({ entity: { type: 'systemID', id: 1 }, year: 2026, month: 11, page: 1 }),
    ).toBe('/systemID/1/year/2026/month/11/');
  });

  it('拒绝文档不允许的参数', () => {
    const entity = { type: 'systemID', id: 1 } as const;
    expect(() => buildZkillPath({ entity, pastSeconds: 1800 })).toThrow();
    expect(() => buildZkillPath({ entity, pastSeconds: 604_800 + 3600 })).toThrow();
    expect(() => buildZkillPath({ entity, page: 101 })).toThrow();
    expect(() => buildZkillPath({ entity, month: 5 })).toThrow();
    expect(() => buildZkillPath({ entity, year: 2026, month: 13 })).toThrow();
    expect(() => buildZkillPath({ entity: { type: 'systemID', id: 0 } })).toThrow();
  });
});

describe('adaptZkillKillmail', () => {
  it('带出位置、价值与点数', () => {
    const kill = adaptZkillKillmail(raw);
    expect(kill.killmailID).toBe(7);
    expect(kill.hash).toBe('abc');
    expect(kill.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(kill.zkb).toMatchObject({
      totalValue: 1234.5,
      points: 3,
      npc: false,
      locationID: 60003760,
    });
    expect(kill.attackers[0]).toMatchObject({
      corporationID: 20,
      characterID: 200,
      finalBlow: true,
    });
  });

  it('缺 zkb 时不报错', () => {
    const rest: Partial<typeof raw> = { ...raw };
    delete rest.zkb;
    const kill = adaptZkillKillmail(rest as typeof raw);
    expect(kill.zkb).toBeUndefined();
    expect(kill.hash).toBe('');
  });
});

describe('createZkillClient', () => {
  const query = { entity: { type: 'systemID', id: 30000142 } } as const;

  it('命中缓存时不再请求，过期后重新请求', async () => {
    const fx = fixture();
    const doFetch = vi.fn(async () => json([raw]));
    const client = createZkillClient({ fetch: doFetch, now: fx.now, sleep: fx.sleep });
    expect(await client.getKillmails(query)).toHaveLength(1);
    await client.getKillmails(query);
    expect(doFetch).toHaveBeenCalledTimes(1);
    fx.advance(3_600_001);
    await client.getKillmails(query);
    expect(doFetch).toHaveBeenCalledTimes(2);
  });

  it('同一路径的并发请求合并，不同路径串行并保持间隔', async () => {
    const fx = fixture();
    const starts: number[] = [];
    const doFetch = vi.fn(async () => {
      starts.push(fx.now());
      return json([raw]);
    });
    const client = createZkillClient({
      fetch: doFetch,
      now: fx.now,
      sleep: fx.sleep,
      minIntervalMs: 1000,
    });
    await Promise.all([
      client.getKillmails(query),
      client.getKillmails(query),
      client.getKillmails({ entity: { type: 'systemID', id: 2 } }),
    ]);
    expect(doFetch).toHaveBeenCalledTimes(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(1000);
  });

  it('429 按 Retry-After 等待后重试', async () => {
    const fx = fixture();
    const doFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '7' } }))
      .mockResolvedValueOnce(json([raw]));
    const client = createZkillClient({ fetch: doFetch, now: fx.now, sleep: fx.sleep });
    expect(await client.getKillmails(query)).toHaveLength(1);
    expect(fx.sleeps).toContain(7000);
  });

  it('503 退避重试，用完次数后抛错', async () => {
    const fx = fixture();
    const doFetch = vi.fn(async () => new Response('', { status: 503 }));
    const client = createZkillClient({
      fetch: doFetch,
      now: fx.now,
      sleep: fx.sleep,
      maxRetries: 2,
    });
    await expect(client.getKillmails(query)).rejects.toMatchObject({ status: 503 });
    expect(doFetch).toHaveBeenCalledTimes(3);
  });

  it('4xx 不重试，错误体当作失败', async () => {
    const fx = fixture();
    const doFetch = vi.fn(async () => json({ error: 'Please provide an entity filter first.' }));
    const client = createZkillClient({ fetch: doFetch, now: fx.now, sleep: fx.sleep });
    await expect(client.getKillmails(query)).rejects.toThrow('entity filter');
    expect(doFetch).toHaveBeenCalledTimes(1);

    const notFound = vi.fn(async () => new Response('', { status: 404 }));
    const other = createZkillClient({ fetch: notFound, now: fx.now, sleep: fx.sleep });
    await expect(other.getKillmails(query)).rejects.toMatchObject({ status: 404 });
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('一次失败不影响队列里的下一个请求', async () => {
    const fx = fixture();
    const doFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(json([raw]));
    const client = createZkillClient({ fetch: doFetch, now: fx.now, sleep: fx.sleep });
    const first = client.getKillmails(query).catch((error: unknown) => error);
    const second = client.getKillmails({ entity: { type: 'systemID', id: 2 } });
    expect(await first).toBeInstanceOf(Error);
    expect(await second).toHaveLength(1);
  });
});

describe('zKill 统计接口', () => {
  it('带排序段（否则 302），与击杀列表共用限速队列并缓存', async () => {
    const urls: string[] = [];
    const sleeps: number[] = [];
    const client = createZkillClient({
      fetch: (async (url: string) => {
        urls.push(url);
        const body = url.includes('/stats/') ? { shipsDestroyed: 3 } : [];
        return new Response(JSON.stringify(body));
      }) as unknown as typeof fetch,
      now: () => 0,
      sleep: async (ms) => void sleeps.push(ms),
    });
    const [stats] = await Promise.all([
      client.getStats('characterID', 5),
      client.getKillmails({ entity: { type: 'characterID', id: 5 } }),
    ]);
    await client.getStats('characterID', 5);
    expect(stats.shipsDestroyed).toBe(3);
    expect(urls).toEqual([
      'https://zkillboard.com/api/stats/characterID/5/kills/',
      'https://zkillboard.com/api/characterID/5/',
    ]);
    // now() 恒为 0，两次请求各排队一次
    expect(sleeps).toEqual([750, 750]);
  });
});
