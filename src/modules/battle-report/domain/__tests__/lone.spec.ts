import { describe, expect, it } from 'vitest';
import type { ZkillQuery } from '@/core/capabilities/kills/zkill';
import type { KillSource } from '../discover';
import { findLoneParties, inferLoneParties, judgeFromRecent } from '../lone';
import { normalizeKills } from '../normalize';
import { clusterSides } from '../sides';
import type { BattleKillmail } from '../types';

const T = Date.UTC(2026, 11, 6, 22, 0, 0);
let nextId = 1000;

const kill = (
  at: number,
  victim: { a: number; ch: number },
  attackers: { a: number; ch: number }[],
  id = nextId++,
): BattleKillmail => ({
  killmailID: id,
  hash: 'h',
  time: new Date(at).toISOString(),
  solarSystemID: 1,
  zkb: { totalValue: 10, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: { allianceID: victim.a, characterID: victim.ch, shipTypeID: 587, damageTaken: 1 },
  attackers: attackers.map((a) => ({
    allianceID: a.a,
    characterID: a.ch,
    shipTypeID: 588,
    damageDone: 10,
    finalBlow: false,
  })),
});

/** 联盟 1、2 是同一拨，联盟 3 是对手，联盟 9 是只被对手打过、没有和谁一起出过手的落单方 */
const battle = () =>
  normalizeKills([
    kill(T, { a: 3, ch: 31 }, [
      { a: 1, ch: 11 },
      { a: 2, ch: 21 },
      { a: 1, ch: 12 },
    ]),
    kill(T + 1000, { a: 3, ch: 32 }, [
      { a: 1, ch: 13 },
      { a: 2, ch: 22 },
    ]),
    kill(T + 2000, { a: 9, ch: 91 }, [{ a: 3, ch: 33 }]),
    kill(T + 3000, { a: 3, ch: 34 }, [
      { a: 1, ch: 14 },
      { a: 2, ch: 23 },
    ]),
    kill(T + 4000, { a: 1, ch: 15 }, [
      { a: 3, ch: 35 },
      { a: 3, ch: 36 },
      { a: 3, ch: 37 },
    ]),
  ]);

describe('findLoneParties', () => {
  it('找出人数很少、自己成一拨的一方', () => {
    const kills = battle();
    const clustering = clusterSides(kills);
    expect(clustering.assignment.get('a:9')).not.toBe(clustering.assignment.get('a:1'));
    expect(findLoneParties(kills, clustering)).toEqual(['a:9']);
  });

  it('只有一个大对手时，小的那一方就是对手本身，不算落单', () => {
    const kills = normalizeKills([
      kill(T, { a: 3, ch: 31 }, [{ a: 1, ch: 11 }]),
      kill(T + 1000, { a: 1, ch: 12 }, [{ a: 3, ch: 32 }]),
    ]);
    expect(findLoneParties(kills, clusterSides(kills))).toEqual([]);
  });
});

describe('judgeFromRecent', () => {
  const assignment = new Map([
    ['a:1', 'side-1'],
    ['a:2', 'side-1'],
    ['a:3', 'side-2'],
  ]);
  const recentWith = (n: number, co: number, others: { a: number; ch: number }[] = []) =>
    normalizeKills(
      Array.from({ length: n }, (_, i) =>
        kill(T - 3600_000 * (i + 1), { a: 3, ch: 300 + i }, [
          { a: 9, ch: 91 },
          { a: co, ch: 100 + i },
          ...others,
        ]),
      ),
    );

  it('平时总和某一拨同场开火，就归到那一拨', () => {
    const result = judgeFromRecent('a:9', recentWith(4, 1), assignment, new Set());
    expect(result).toMatchObject({ sideId: 'side-1', together: 4, against: 0, looked: 4 });
  });

  it('同场次数不够、或两拨差不多、或互相打得多时，不归队', () => {
    expect(judgeFromRecent('a:9', recentWith(2, 1), assignment, new Set())).toBeUndefined();
    const mixed = [
      ...recentWith(3, 1),
      ...recentWith(3, 3).map((k, i) => ({ ...k, killmailID: 5000 + i })),
    ];
    expect(judgeFromRecent('a:9', mixed, assignment, new Set())).toBeUndefined();
    const hostile = normalizeKills([
      ...Array.from({ length: 3 }, (_, i) =>
        kill(T - i * 1000, { a: 3, ch: 300 + i }, [
          { a: 9, ch: 91 },
          { a: 1, ch: 100 + i },
        ]),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        kill(T - 9000 - i * 1000, { a: 9, ch: 91 }, [{ a: 1, ch: 110 + i }]),
      ),
    ]);
    expect(judgeFromRecent('a:9', hostile, assignment, new Set())).toBeUndefined();
  });

  it('本级别自己的击杀不算证据', () => {
    const recent = recentWith(4, 1);
    const ignore = new Set(recent.map((k) => k.killmailID));
    expect(judgeFromRecent('a:9', recent, assignment, ignore)).toBeUndefined();
  });
});

describe('inferLoneParties', () => {
  const recent = Array.from({ length: 4 }, (_, i) =>
    kill(T - 3600_000 * (i + 1), { a: 3, ch: 300 + i }, [
      { a: 9, ch: 91 },
      { a: 1, ch: 100 + i },
    ]),
  );
  const makeSource = () => {
    const requests: ZkillQuery[] = [];
    const source: KillSource = {
      async getKillmails(query) {
        requests.push(query);
        if ((query.page ?? 1) > 1) return [];
        return recent.filter((k) => {
          const d = new Date(k.time);
          return d.getUTCFullYear() === query.year && d.getUTCMonth() + 1 === query.month;
        });
      },
    };
    return { source, requests };
  };

  it('只查落单方自己的近期击杀，并据此归队', async () => {
    const kills = battle();
    const { source, requests } = makeSource();
    const result = await inferLoneParties(source, {
      kills,
      clustering: clusterSides(kills),
      atMs: T,
      now: () => T + 86_400_000,
    });
    expect(result.get('a:9')?.sideId).toBe(clusterSides(kills).assignment.get('a:1'));
    expect(requests.every((q) => q.entity.id === 9)).toBe(true);
  });

  it('没有落单方时不发请求；查询失败时跳过', async () => {
    const two = normalizeKills([
      kill(T, { a: 3, ch: 31 }, [{ a: 1, ch: 11 }]),
      kill(T + 1000, { a: 1, ch: 12 }, [{ a: 3, ch: 32 }]),
    ]);
    const { source, requests } = makeSource();
    expect(
      (await inferLoneParties(source, { kills: two, clustering: clusterSides(two), atMs: T })).size,
    ).toBe(0);
    expect(requests).toHaveLength(0);

    const failing: KillSource = {
      async getKillmails() {
        throw new Error('503');
      },
    };
    const kills = battle();
    const result = await inferLoneParties(failing, {
      kills,
      clustering: clusterSides(kills),
      atMs: T,
    });
    expect(result.size).toBe(0);
  });
});

describe('inferLoneParties 长窗口', () => {
  const DAY = 86_400_000;
  /** 10 天前的击杀：军团 98000000+n 总和联盟 1 一起开火 */
  const old = (corporation: number) =>
    Array.from({ length: 4 }, (_, i) => {
      const k = kill(T - 10 * DAY - i * 3_600_000, { a: 3, ch: 300 + i }, [{ a: 1, ch: 100 + i }]);
      k.attackers.push({ corporationID: corporation, characterID: 1, damageDone: 1 } as never);
      return k;
    });
  const source = (): { source: KillSource; windows: [number, number][] } => {
    const windows: [number, number][] = [];
    return {
      windows,
      source: {
        async getKillmails() {
          return [];
        },
        async getWindow(entity, fromMs, toMs) {
          windows.push([entity.id, toMs - fromMs]);
          return old(entity.id).filter((k) => Date.parse(k.time) >= fromMs);
        },
      },
    };
  };
  type Victim = { corporationID: number; allianceID?: number; factionID?: number };
  /** 一拨大部队打对手，对手顺手打掉几个落单军团 */
  const scene = (lonely: Victim[], shooter?: number) => {
    const kills = battle().filter((k) => k.victim.allianceID !== 9);
    lonely.forEach((victim, i) => {
      const k = kill(T + 5000 + i, { a: 3, ch: 900 + i }, [{ a: 3, ch: 33 }]);
      k.victim = { ...k.victim, allianceID: undefined, ...victim };
      kills.push(...normalizeKills([k]));
    });
    if (shooter) {
      const k = kill(T + 9000, { a: 3, ch: 39 }, []);
      k.attackers = [{ corporationID: shooter, characterID: 1, damageDone: 1 } as never];
      kills.push(...normalizeKills([k]));
    }
    return kills;
  };
  const infer = async (kills: ReturnType<typeof scene>) => {
    const { source: from, windows } = source();
    const found = await inferLoneParties(from, {
      kills,
      clustering: clusterSides(kills),
      atMs: T,
      now: () => T + DAY,
    });
    return { found, long: windows.filter(([, span]) => span > 20 * DAY).map(([id]) => id) };
  };
  const A = 98_000_001;

  it('3 天窗口证据不足时用 30 天窗口', async () => {
    const { found, long } = await infer(scene([{ corporationID: A }]));
    expect(long).toEqual([A]);
    expect(found.get(`c:${A}`)).toMatchObject({ window: 'long', together: 4 });
  });

  it('有联盟、有民兵、当过攻击者的落单方不用长窗口', async () => {
    expect((await infer(scene([{ corporationID: A, allianceID: 9 }]))).long).toEqual([]);
    expect((await infer(scene([{ corporationID: A, factionID: 500_001 }]))).long).toEqual([]);
    expect((await infer(scene([{ corporationID: A }], A))).long).toEqual([]);
  });

  it('长窗口最多 2 个', async () => {
    const lonely = [A, A + 1, A + 2].map((corporationID) => ({ corporationID }));
    expect((await infer(scene(lonely))).long).toHaveLength(2);
  });
});
