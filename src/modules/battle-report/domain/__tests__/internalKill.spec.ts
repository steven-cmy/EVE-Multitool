import { describe, expect, it } from 'vitest';
import { analyzeKills } from '../analysis';
import { buildCurves } from '../curves';
import { leftoverIsolated, mergeBattles } from '../battle';
import { buildKillList } from '../killList';
import { clusterEngagements, isInternalKill } from '../engagement';
import { normalizeKills } from '../normalize';
import { computeSideStats } from '../stats';
import { clusterSides, partyKeyOf } from '../sides';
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

/** 一场战斗里每一拨的角色 ID */
const teams = (kills: BattleKill[]) => {
  const { assignment } = clusterSides(kills);
  const heads = new Map<string, Set<number>>();
  for (const item of kills) {
    for (const who of [item.victim, ...item.attackers]) {
      const side = who.characterID ? assignment.get(partyKeyOf(who)!) : undefined;
      if (side) heads.set(side, (heads.get(side) ?? new Set()).add(who.characterID!));
    }
  }
  return [...heads.values()]
    .map((set) => [...set].sort((a, b) => a - b))
    .sort((a, b) => a[0]! - b[0]!);
};

/** 同一联盟里指定军团的一名角色 */
const pilot = (corporation: number, ch: number) => ({ a: 1, c: corporation, ch });

describe('内部击杀自成内部战斗', () => {
  it('同一军团 3 封：一场，按人分成开火方和损失方', () => {
    const killer = [pilot(98_000_001, 1)];
    const { battles } = judge([0, 1, 2].map((m) => kill(m, pilot(98_000_001, 10 + m), killer)));
    expect(battles).toHaveLength(1);
    expect(battles[0]!.internal).toBe(true);
    expect(teams(battles[0]!.kills)).toEqual([[1], [10, 11, 12]]);
    expect(analyzeKills(battles[0]!.kills).oneSided).toBe(true);
  });

  it('出手的人个个都有损失：每个飞行员各算一方，一起出手也不合', () => {
    const [x, y, z] = [1, 2, 3].map((ch) => pilot(98_000_001, ch));
    const { battles } = judge([kill(0, x!, [y!, z!]), kill(1, y!, [z!]), kill(2, z!, [x!])]);
    expect(teams(battles[0]!.kills)).toEqual([[1], [2], [3]]);
    const { assignment, oneSided } = analyzeKills(battles[0]!.kills);
    expect(oneSided).toBe(false);
    const stats = [...computeSideStats(battles[0]!.kills, assignment).values()];
    expect(stats.map((side) => side.losses)).toEqual([1, 1, 1]);
    expect(stats.every((side) => side.kills > 0)).toBe(true);
  });

  it('同一联盟两个军团互打：按军团分两方', () => {
    const { battles } = judge([
      kill(0, pilot(98_000_002, 20), [pilot(98_000_001, 1), pilot(98_000_001, 2)]),
      kill(1, pilot(98_000_001, 3), [pilot(98_000_002, 21), pilot(98_000_002, 22)]),
    ]);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.internal).toBe(true);
    expect(teams(battles[0]!.kills)).toEqual([
      [1, 2, 3],
      [20, 21, 22],
    ]);
    expect(analyzeKills(battles[0]!.kills).oneSided).toBe(false);
  });

  it('只有 1 封不成战斗', () => {
    const { battles, isolated } = judge([kill(0, pilot(98_000_001, 10), [pilot(98_000_001, 1)])]);
    expect(battles).toEqual([]);
    expect(isolated).toHaveLength(1);
  });

  it('同时同地的普通击杀另成一场，不和内部击杀混', () => {
    const inside = [0, 1].map((m) =>
      kill(m, { a: 3, c: 98_000_003, ch: 30 + m }, [{ a: 3, c: 98_000_003, ch: 39 }]),
    );
    const outside = [
      kill(0, member(2, 20), crew(1, 10, 3)),
      kill(1, member(2, 21), crew(1, 10, 3)),
    ];
    const { battles } = judge([...inside, ...outside]);
    expect(battles.map((b) => [!!b.internal, b.kills.map((k) => k.killmailID).sort()])).toEqual(
      expect.arrayContaining([
        [false, outside.map((k) => k.killmailID)],
        [true, inside.map((k) => k.killmailID)],
      ]),
    );
    expect(battles).toHaveLength(2);
  });

  it('Jita 同公司互杀 16 封：一场 16 封的内部战斗', () => {
    const { battles, isolated } = judge(normalizeKills(runs.jitaSameCorp as BattleKillmail[]));
    expect(battles.map((b) => [b.internal, b.kills.length])).toEqual([[true, 16]]);
    expect(isolated).toEqual([]);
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
      const { assignment } = analyzeKills(battle.kills);
      const row = buildKillList(battle.kills, assignment).find((k) => k.killmailID === id)!;
      expect(row.internal).toBe(true);
      const losses = buildTimeline(battle.kills, assignment)
        .buckets.flatMap((b) => [...b.bySide.values()])
        .reduce((sum, entry) => sum + entry.losses, 0);
      expect(losses).toBe(battle.kills.filter((k) => !k.zkb?.awox || isInternalKill(k)).length);
      // 语料里没有价值，给每封一个不同的价值再比曲线终点和统计
      const priced = battle.kills.map((k) => ({
        ...k,
        zkb: { ...k.zkb!, totalValue: 1000 + (k.killmailID % 97) },
      }));
      const stats = computeSideStats(priced, assignment);
      const curves = buildCurves(priced, assignment, [...stats.keys()]);
      for (const [side, entry] of stats) {
        const points = curves.bySide.get(side)!.isk;
        expect(points[points.length - 1]!.value).toBe(entry.iskLost);
      }
      const total = [...stats.values()].reduce((sum, entry) => sum + entry.iskLost, 0);
      expect(total).toBeGreaterThan(0);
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
    const lost = buildTimeline([awox], assignment).buckets.flatMap((b) => [...b.bySide]);
    expect(lost).toEqual([['side-1', { losses: 1, iskLost: 7, pointsLost: 0 }]]);
    expect(buildKillList([awox], assignment)[0]!.internal).toBe(true);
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
