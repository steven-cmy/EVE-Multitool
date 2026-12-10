// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeBackend } from '@/core/backend';
import { createBackendKillSource } from '../backend';

const meta = { name: 'eve-multitool', api: 'v1', version: '1', build: 'x', tenant: 'tranquility', modules: [], uptime_seconds: 1 };

const kill = (id: number, time: string) => ({
  killmailID: id,
  hash: 'h',
  time,
  solarSystemID: 30000142,
  position: null,
  victim: { shipTypeID: 587, damageTaken: 10, characterID: null },
  attackers: [{ damageDone: 10, finalBlow: true, shipTypeID: null, allianceID: 99 }],
  zkb: { totalValue: 1, points: 1, npc: false, solo: false, awox: false, locationID: null, labels: [] },
  items: [{ typeID: 34, quantity: 5 }],
});

const NOW = Date.parse('2026-12-10T06:00:00Z');
const status = { coverageFrom: NOW / 1000 - 7200, caughtUpAt: NOW / 1000 - 5, killCount: 1, lastSequence: 1, newest: 0, oldest: 0, retentionDays: 90 };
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
        : reply({ truncated: false, kills: [kill(1, '2026-12-10T05:10:00Z'), kill(2, '2026-12-10T05:20:00Z')] });
    });
    const kills = await source.getWindow(system, from, to);
    expect(kills?.map((k) => k.killmailID)).toEqual([2, 1]);
    expect(kills?.[0]?.victim.characterID).toBeUndefined();
    expect(kills?.[0]?.items).toEqual([{ typeID: 34, quantity: 5 }]);
    expect(kills?.[0]?.attackers[0]?.allianceID).toBe(99);
    expect(urls[1]).toContain('/v1/kills/window?system=30000142&from=2026-12-10T05:00:00Z&to=2026-12-10T05:30:00Z');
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
    const truncated = sourceWith((url) => (url.includes('/status') ? reply(status) : reply({ truncated: true, kills: [] })));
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
