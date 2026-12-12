import { describe, expect, it, vi } from 'vitest';
import type { ZkillQuery } from '@/core/capabilities/kills/zkill';
import {
  discoverAll,
  discoverEngagements,
  discoverRange,
  discoverCampaign,
  fetchSystemWindow,
  fetchWindow,
  monthsBetween,
  parseKillInput,
  parseUtcTime,
  pickEngagement,
  type KillSource,
} from '../discover';
import { unitOfRange } from '../analysis';
import type { BattleKillmail } from '../types';

let nextId = 1;
const mk = (ms: number, system = 1, who = 1): BattleKillmail => ({
  killmailID: nextId++,
  hash: 'h',
  time: new Date(ms).toISOString(),
  solarSystemID: system,
  position: { x: 0, y: 0, z: 0 },
  zkb: { totalValue: 10, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: { allianceID: 1, characterID: 1000 + who, shipTypeID: 587, damageTaken: 1 },
  attackers: [
    {
      allianceID: 2,
      characterID: 2000 + (who % 7),
      shipTypeID: 588,
      damageDone: 1,
      finalBlow: true,
    },
  ],
});

/** 模拟 zKill：按月份过滤，最新在前，每页 200 */
const fakeSource = (all: BattleKillmail[]) => {
  const requests: string[] = [];
  const source: KillSource = {
    async getKillmails(query: ZkillQuery) {
      requests.push(`${query.year}-${query.month}-${query.page}`);
      const inMonth = all
        .filter((kill) => {
          const d = new Date(kill.time);
          return (
            kill.solarSystemID === query.entity.id &&
            d.getUTCFullYear() === query.year &&
            d.getUTCMonth() + 1 === query.month
          );
        })
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
      const page = query.page ?? 1;
      return inMonth.slice((page - 1) * 200, page * 200);
    },
  };
  return { source, requests };
};

const T = Date.UTC(2026, 10, 15, 12, 0, 0);

describe('monthsBetween', () => {
  it('跨月时从晚到早列出', () => {
    expect(monthsBetween(Date.UTC(2026, 10, 30, 23), Date.UTC(2027, 0, 1, 1))).toEqual([
      { year: 2027, month: 1 },
      { year: 2026, month: 12 },
      { year: 2026, month: 11 },
    ]);
  });
});

describe('fetchSystemWindow', () => {
  it('在很多页里定位到时间窗，请求数远少于总页数', async () => {
    // 11 月每 2 分钟一封，共 ~21600 封，约 108 页，实际只会到 100 页
    const all: BattleKillmail[] = [];
    for (let ms = Date.UTC(2026, 10, 1); ms < Date.UTC(2026, 11, 1); ms += 2 * 60_000) {
      all.push(mk(ms));
    }
    const { source, requests } = fakeSource(all);
    const got = await fetchSystemWindow(source, 1, T, T + 30 * 60_000);
    expect(got.length).toBe(16); // 30 分钟 / 2 分钟 + 1
    expect(requests.length).toBeLessThan(25);
    for (const kill of got) {
      expect(Date.parse(kill.time)).toBeGreaterThanOrEqual(T);
      expect(Date.parse(kill.time)).toBeLessThanOrEqual(T + 30 * 60_000);
    }
  });

  it('没有击杀的月份返回空，不报错', async () => {
    const { source } = fakeSource([]);
    expect(await fetchSystemWindow(source, 1, T, T + 1000)).toEqual([]);
  });

  it('时间窗在这个月最新的击杀之后、或最旧之前，都返回空', async () => {
    const { source } = fakeSource([mk(T), mk(T - 3600_000)]);
    expect(await fetchSystemWindow(source, 1, T + 3600_000, T + 7200_000)).toEqual([]);
    expect(await fetchSystemWindow(source, 1, T - 7200_000, T - 6000_000)).toEqual([]);
  });

  it('时间窗跨月时两个月都取', async () => {
    const edge = Date.UTC(2026, 11, 1);
    const { source } = fakeSource([mk(edge - 60_000), mk(edge + 60_000), mk(edge + 3 * 3600_000)]);
    const got = await fetchSystemWindow(source, 1, edge - 600_000, edge + 600_000);
    expect(got).toHaveLength(2);
  });
});

describe('discoverEngagements', () => {
  it('找到时间点最近的遭遇，贴着窗口边缘时向外扩', async () => {
    // 一场持续 2 小时的战斗，每分钟一封，同一批人
    const all: BattleKillmail[] = [];
    for (let i = 0; i <= 120; i += 1) {
      all.push(mk(T - 60 * 60_000 + i * 60_000, 1, i % 5));
    }
    const { source } = fakeSource(all);
    const result = await discoverEngagements(
      source,
      { systemID: 1, atMs: T },
      { windowMs: 20 * 60_000, now: () => T + 24 * 3600_000 },
    );
    expect(result.engagements).toHaveLength(1);
    expect(result.engagements[0]!.kills).toHaveLength(121);
    expect(result.selectedID).toBe(result.engagements[0]!.id);
  });

  it('窗口里没有遭遇时 selectedID 为空', async () => {
    const { source } = fakeSource([mk(T)]);
    const result = await discoverEngagements(
      source,
      { systemID: 1, atMs: T },
      { now: () => T + 3600_000 * 5 },
    );
    expect(result.selectedID).toBeUndefined();
    expect(result.isolated).toHaveLength(1);
  });
});

describe('pickEngagement', () => {
  it('优先选包含焦点击杀的，其次离时间点最近的', async () => {
    const all = [
      mk(T, 1, 1),
      mk(T + 60_000, 1, 1),
      mk(T + 40 * 60_000, 1, 2),
      mk(T + 41 * 60_000, 1, 2),
    ];
    const { source } = fakeSource(all);
    const result = await discoverEngagements(
      source,
      { systemID: 1, atMs: T },
      { now: () => T + 6 * 3600_000 },
    );
    expect(result.engagements).toHaveLength(2);
    expect(pickEngagement(result.engagements, T + 39 * 60_000)!.startedAt).toBe(all[2]!.time);
    expect(pickEngagement(result.engagements, T + 39 * 60_000, all[0]!.killmailID)!.startedAt).toBe(
      all[0]!.time,
    );
  });
});

describe('输入解析', () => {
  it('解析 KB ID 与链接', () => {
    expect(parseKillInput(' 138006538 ')).toBe(138006538);
    expect(parseKillInput('https://zkillboard.com/kill/138006538/')).toBe(138006538);
    expect(parseKillInput('https://esi.evetech.net/latest/killmails/138006538/abcdef/')).toBe(
      138006538,
    );
    expect(parseKillInput('abc')).toBeUndefined();
    expect(parseKillInput('0')).toBeUndefined();
  });

  it('解析 UTC 时间', () => {
    const want = Date.UTC(2026, 11, 1, 18, 30);
    expect(parseUtcTime('2026-12-01 18:30')).toBe(want);
    expect(parseUtcTime('2026-12-01T18:30:00Z')).toBe(want);
    expect(parseUtcTime('202612011830')).toBe(want);
    expect(parseUtcTime('2026-13-01 18:30')).toBeUndefined();
    expect(parseUtcTime('2026-02-30 10:00')).toBeUndefined();
    expect(parseUtcTime('nope')).toBeUndefined();
  });
});

describe('fetchWindow 的整窗来源', () => {
  it('来源给出整窗结果时不再翻页，给不出时走分页', async () => {
    const getKillmails = vi.fn(async () => []);
    const direct = [{ killmailID: 7 }] as never;
    const withWindow = { getKillmails, getWindow: vi.fn(async () => direct) };
    expect(await fetchWindow(withWindow, { type: 'systemID', id: 1 }, 0, 1000)).toBe(direct);
    expect(getKillmails).not.toHaveBeenCalled();

    const without = { getKillmails, getWindow: vi.fn(async () => undefined) };
    expect(await fetchWindow(without, { type: 'systemID', id: 1 }, 0, 1000)).toEqual([]);
    expect(getKillmails).toHaveBeenCalled();
  });
});

describe('discoverEngagements 起点是单封击杀', () => {
  it('起点击杀没有凑成遭遇时，也给它一个只含这一封的遭遇并选中', async () => {
    const lone = mk(T, 1, 5);
    const farBurst = [mk(T + 30 * 60_000, 1, 8), mk(T + 31 * 60_000, 1, 9)];
    const { source } = fakeSource([lone, ...farBurst]);
    const result = await discoverEngagements(
      source,
      { systemID: 1, atMs: T, focusKillID: lone.killmailID },
      { now: () => T + 6 * 3600_000 },
    );
    expect(result.selectedID).toBe(lone.killmailID);
    const seed = result.engagements.find((e) => e.id === lone.killmailID);
    expect(seed?.kills).toHaveLength(1);
    expect(result.isolated.some((kill) => kill.killmailID === lone.killmailID)).toBe(false);
  });
});

describe('discoverAll', () => {
  it('多个源击杀：各星系的击杀合并去重，单独的一封也有自己的遭遇，选中第一个所在的', async () => {
    const a = [mk(T, 1, 1), mk(T + 60_000, 1, 2), mk(T + 120_000, 1, 3)];
    const lone = mk(T + 3 * 3_600_000, 2, 4);
    const { source } = fakeSource([...a, lone]);
    const result = await discoverAll(
      source,
      [
        { systemID: 1, atMs: T, focusKillID: a[0]!.killmailID },
        { systemID: 2, atMs: lone.time ? Date.parse(lone.time) : T, focusKillID: lone.killmailID },
      ],
      { now: () => T + 10 * 3_600_000 },
    );
    expect(result.kills).toHaveLength(4);
    expect(result.engagements).toHaveLength(2);
    expect(result.engagements.some((e) => e.kills.some((k) => k.killmailID === lone.killmailID))).toBe(true);
    const picked = result.engagements.find((e) => e.id === result.selectedID)!;
    expect(picked.kills.some((k) => k.killmailID === a[0]!.killmailID)).toBe(true);
    expect(result.isolated).toHaveLength(0);
  });
});

describe('discoverRange', () => {
  it('多个星系同一段时间：全部击杀都算，区间外的不算，汇总单元按时间排并带上各处遭遇', async () => {
    const a = [mk(T, 1, 1), mk(T + 60_000, 1, 2), mk(T + 120_000, 1, 3)];
    const b = [mk(T + 90_000, 2, 4)];
    const outside = [mk(T + 5 * 3_600_000, 1, 5), mk(T - 5 * 3_600_000, 2, 6)];
    const { source } = fakeSource([...a, ...b, ...outside]);
    const found = await discoverRange(source, [1, 2, 1], T - 60_000, T + 3_600_000);
    expect(found.kills.map((k) => k.killmailID)).toEqual(
      [...a, ...b].sort((x, y) => Date.parse(x.time) - Date.parse(y.time)).map((k) => k.killmailID),
    );
    const unit = unitOfRange(found.engagements, found.kills);
    expect(unit.level).toBe('battle');
    expect(unit.systems).toEqual([1, 2, 1].filter((v, i, all) => all.indexOf(v) === i));
    expect(unit.kills).toHaveLength(4);
    expect(unit.children!.length).toBe(found.engagements.length);
    expect(found.isolated.length + found.engagements.reduce((n, e) => n + e.kills.length, 0)).toBe(4);
  });
});

describe('discoverCampaign', () => {
  const kill = (id: number, victimAlliance: number, attackerAlliances: number[], system = 1) => ({
    ...mk(T + id * 60_000, system, id),
    victim: { allianceID: victimAlliance, characterID: 1000 + id, shipTypeID: 587, damageTaken: 1 },
    attackers: attackerAlliances.map((a, i) => ({
      allianceID: a,
      characterID: 2000 + id * 10 + i,
      shipTypeID: 588,
      damageDone: 1,
      finalBlow: i === 0,
    })),
  });
  it('一方视角取全宇宙的击杀；指定对手时只留双方交手的', async () => {
    const all = [kill(1, 10, [20]), kill(2, 20, [10], 2), kill(3, 10, [30], 3), kill(4, 30, [10], 3)];
    const asked: unknown[] = [];
    const source: KillSource = {
      async getKillmails(query) {
        asked.push(query.entity);
        return query.page && query.page > 1
          ? []
          : [...all].reverse().filter((k) =>
              [k.victim, ...k.attackers].some((w) => w.allianceID === query.entity.id),
            );
      },
    };
    const range: [number, number] = [T - 60_000, T + 3_600_000];
    const everything = await discoverCampaign(source, { type: 'allianceID', id: 10 }, undefined, ...range);
    expect(everything.kills.map((k) => k.killmailID)).toEqual(all.map((k) => k.killmailID));
    const versus = await discoverCampaign(
      source,
      { type: 'allianceID', id: 10 },
      { type: 'allianceID', id: 20 },
      ...range,
    );
    expect(versus.kills.map((k) => k.killmailID)).toEqual([all[0]!.killmailID, all[1]!.killmailID]);
    expect(asked.every((entity) => (entity as { id: number }).id === 10)).toBe(true);
  });
});
