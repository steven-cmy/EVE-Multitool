import { describe, expect, it } from 'vitest';
import { analyzeKills } from '../analysis';
import { leftoverIsolated, mergeBattles } from '../battle';
import { clusterEngagements, isInternalKill } from '../engagement';
import { normalizeKills } from '../normalize';
import { computeSideStats } from '../stats';
import { buildTimeline } from '../timeline';
import type { BattleKill, BattleKillmail } from '../types';
import { corpusTopology, runCorpus } from './corpus';
import runs from './fixtures/internal-runs.json';
import { crew, kill, plainEnv } from './helpers';

const judge = (kills: BattleKill[]) => {
  const { engagements, isolated } = clusterEngagements(kills, { env: plainEnv });
  const battles = mergeBattles(engagements, corpusTopology(), { env: plainEnv }, isolated);
  return { battles, isolated: leftoverIsolated(isolated, battles) };
};

/** 一个联盟里的一名受害者 */
const member = (alliance: number, ch: number) => ({ a: alliance, ch });

describe('内部击杀判定', () => {
  it('全部玩家攻击者和受害者同联盟；没有联盟时看玩家军团', () => {
    expect(isInternalKill(kill(0, member(1, 1), crew(1, 10, 3)))).toBe(true);
    expect(isInternalKill(kill(0, { c: 98_000_001, ch: 1 }, [{ c: 98_000_001, ch: 2 }]))).toBe(
      true,
    );
  });

  it('混进别的组织、纯 NPC 军团、纯 NPC 击杀都不算', () => {
    const mixed = [...crew(1, 10, 2), { a: 2, ch: 30 }];
    expect(isInternalKill(kill(0, member(1, 1), mixed))).toBe(false);
    expect(isInternalKill(kill(0, { c: 1_000_009, ch: 1 }, [{ c: 1_000_009, ch: 2 }]))).toBe(false);
    expect(isInternalKill(kill(0, member(1, 1), [{ a: 1 }]))).toBe(false);
    // 受害者有联盟时，同军团但不在联盟里的攻击者不算同一组织
    expect(
      isInternalKill(kill(0, { a: 1, c: 98_000_001, ch: 1 }, [{ c: 98_000_001, ch: 2 }])),
    ).toBe(false);
  });
});

describe('内部击杀不成战斗', () => {
  it.each([
    ['Jita 同公司互杀 16 封', runs.jitaSameCorp, 16],
    ['N-5QPW 联盟内部每 23 分钟一艘', runs.n5qpwSameAlliance, 6],
  ])('%s：0 场战斗，全部进孤立且标内部', (_, raw, count) => {
    const kills = normalizeKills(raw as BattleKillmail[]);
    expect(kills).toHaveLength(count);
    const result = judge(kills);
    expect(result.battles).toEqual([]);
    expect(result.isolated).toHaveLength(count);
    expect(result.isolated.every(isInternalKill)).toBe(true);
  });

  const fight = () => [
    kill(0, member(2, 20), crew(1, 10, 3)),
    kill(2, member(1, 10), crew(2, 20, 3)),
  ];

  it('战斗里的内部击杀挂回那一场，不改起止时间', () => {
    const awox = kill(6, member(1, 11), crew(1, 10, 1));
    const { battles, isolated } = judge([...fight(), awox]);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills.map((k) => k.killmailID)).toContain(awox.killmailID);
    expect(battles[0]!.endedAt).toBe(fight()[1]!.time);
    expect(battles[0]!.children!.flatMap((child) => child.kills)).toHaveLength(3);
    expect(isolated).toEqual([]);
  });

  it('超过 5 分钟、别的星系、组织没参战的不挂', () => {
    const late = kill(8, member(1, 11), crew(1, 10, 1));
    const elsewhere = kill(1, member(1, 12), crew(1, 10, 1), { solarSystemID: 30_000_002 });
    const stranger = kill(1, member(3, 40), crew(3, 41, 1));
    const { battles, isolated } = judge([...fight(), late, elsewhere, stranger]);
    expect(battles[0]!.kills).toHaveLength(2);
    expect(isolated).toHaveLength(3);
  });

  it('语料里的内部击杀挂回所在的大战', () => {
    for (const [corpus, id, size] of [
      ['c13', 140327932, 501],
      ['c14', 139992134, 314],
    ] as const) {
      const battle = runCorpus(corpus).battles.find((b) =>
        b.kills.some((k) => k.killmailID === id),
      )!;
      expect(battle.kills).toHaveLength(size);
      expect(isInternalKill(battle.kills.find((k) => k.killmailID === id)!)).toBe(true);
    }
  });

  it('只记受害方的损失，不给任何一边击杀和点数', () => {
    const awox = kill(1, member(1, 11), crew(1, 10, 1), {
      zkb: { totalValue: 7, points: 5, npc: false, solo: false, awox: true, labels: [] },
    });
    const assignment = new Map([['a:1' as const, 'side-1']]);
    const stats = computeSideStats([awox], assignment).get('side-1')!;
    expect(stats).toMatchObject({
      losses: 1,
      shipsLost: 1,
      iskLost: 7,
      kills: 0,
      iskKilled: 0,
      pointsEarned: 0,
      pointsLost: 0,
      damageDone: 0,
      pilots: 1,
    });
    expect(analyzeKills([awox], assignment).pointsTotal).toBe(0);
    expect(buildTimeline([awox], assignment).buckets).toEqual([]);
  });
});

describe('单方面标记', () => {
  it('只有一边出手时标记，只有 1 封不标', () => {
    const gank = [kill(0, member(2, 20), crew(1, 10, 3)), kill(1, member(2, 21), crew(1, 10, 3))];
    expect(analyzeKills(gank).oneSided).toBe(true);
    expect(analyzeKills(gank.slice(0, 1)).oneSided).toBe(false);
  });

  it('双方都有击杀、或只多了内部击杀时的判断', () => {
    const traded = [kill(0, member(2, 20), crew(1, 10, 3)), kill(1, member(1, 10), crew(2, 20, 3))];
    expect(analyzeKills(traded).oneSided).toBe(false);
    const gank = [
      kill(0, member(2, 20), crew(1, 10, 3)),
      kill(1, member(2, 21), crew(1, 10, 3)),
      kill(2, member(2, 22), crew(2, 20, 1)),
    ];
    expect(analyzeKills(gank).oneSided).toBe(true);
  });

  it('语料 c08 最大一场双方都有击杀，不标', () => {
    const [biggest] = runCorpus('c08').battles.sort((a, b) => b.kills.length - a.kills.length);
    expect(analyzeKills(biggest!.kills).oneSided).toBe(false);
  });
});
