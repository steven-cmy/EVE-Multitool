import { afterEach, describe, expect, it } from 'vitest';
import { mergeBattles } from '../battle';
import { clusterEngagements, killSides } from '../engagement';
import { battleEnv, MILITIA_CORPORATION_IDS } from '../env';
import { commonFaction, clusterSides, partyFactions } from '../sides';
import { buildTopology } from '../topology';
import type { BattleKill } from '../types';
import { bigBattles, corpusEnv, runCorpus } from './corpus';

const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
let nextId = 1;

interface Who {
  corp: number;
  alliance?: number;
  faction?: number;
  char?: number;
}

const kill = (minutes: number, victim: Who, attackers: Who[]): BattleKill => {
  const id = nextId++;
  const entity = (who: Who, fallback: number) => ({
    corporationID: who.corp,
    allianceID: who.alliance,
    factionID: who.faction,
    characterID: who.char ?? fallback,
  });
  return {
    killmailID: id,
    iskValue: 100,
    hash: 'h',
    time: new Date(T0 + minutes * 60_000).toISOString(),
    solarSystemID: 30_000_001,
    position: { x: 0, y: 0, z: 0 },
    zkb: { totalValue: 100, points: 1, npc: false, solo: false, awox: false, labels: [] },
    victim: { ...entity(victim, id * 100), shipTypeID: 587, damageTaken: 1 },
    attackers: attackers.map((who, index) => ({
      ...entity(who, id * 100 + index + 1),
      shipTypeID: 588,
      damageDone: 1,
      finalBlow: index === 0,
    })),
  };
};

const hostile = corpusEnv.hostileFactions!;
const topology = buildTopology({ graph: new Map(), positions: new Map(), security: new Map() });

const A: Who = { corp: 98_000_001, alliance: 99_000_001 };
const B: Who = { corp: 98_000_002, alliance: 99_000_002 };
const C: Who = { corp: 98_000_003, alliance: 99_000_003 };

const battlesOf = (kills: BattleKill[]) => {
  const { engagements, isolated } = clusterEngagements(kills);
  return mergeBattles(engagements, topology, {}, isolated);
};

describe('同样的两方 15 分钟内接着打（same-sides）', () => {
  // 两批人没有共同角色（角色 ID 按击杀编号生成）
  const rounds = (secondAt: number, victim: Who = B) => [
    ...[0, 1, 2].map((m) => kill(m, B, [A])),
    ...[0, 1].map((m) => kill(secondAt + m, victim, [A])),
  ];

  it('隔 12 分钟算一场', () => {
    const battles = battlesOf(rounds(14));
    expect(battles).toHaveLength(1);
    expect(battles[0]!.links![0]!.kind).toBe('same-sides');
  });

  it('隔 16 分钟是两场', () => {
    expect(battlesOf(rounds(18))).toHaveLength(2);
  });

  it('第二批受害者换了一方是两场', () => {
    expect(battlesOf(rounds(14, C))).toHaveLength(2);
  });
});

describe('按势力分阵营', () => {
  const victim: Who = { corp: 98_000_010, faction: 500_001 };
  const attackers: Who[] = [
    { corp: 98_000_020, alliance: 99_000_020, faction: 500_004 },
    { corp: 98_000_030, faction: 500_004 },
  ];

  it('敌对势力按势力算', () => {
    const k = kill(0, victim, attackers);
    const sides = killSides(k, corpusEnv);
    expect(sides.victim).toBe('f:500001');
    expect(k.attackers.map(sides.attacker)).toEqual(['f:500004', 'f:500004']);
  });

  it('不敌对或受害者没有势力时照旧按联盟 / 军团', () => {
    const friendly = kill(
      0,
      victim,
      attackers.map((who) => ({ ...who, faction: 500_003 })),
    );
    const sides = killSides(friendly, corpusEnv);
    expect(sides.victim).toBe('c:98000010');
    expect(friendly.attackers.map(sides.attacker)).toEqual(['a:99000020', 'c:98000030']);
    const neutral = kill(0, { corp: 98_000_010 }, attackers);
    expect(killSides(neutral, corpusEnv).victim).toBe('c:98000010');
  });

  it('多方：只有敌对势力的攻击者按势力算，其他人照旧', () => {
    const k = kill(0, { corp: 98_000_010, faction: 500_002 }, [
      { corp: 98_000_040, faction: 500_011 },
      { corp: 98_000_050, alliance: 99_000_050 },
    ]);
    const sides = killSides(k, corpusEnv);
    expect(sides.victim).toBe('f:500002');
    expect(k.attackers.map(sides.attacker)).toEqual(['f:500011', 'a:99000050']);
  });

  it('分阵营：同一势力归到一边，整边同一势力时能取到势力', () => {
    const kills = [kill(0, victim, attackers), kill(1, victim, [attackers[1]!])];
    const env = { ...corpusEnv, hostileFactions: hostile };
    const { sides, assignment } = clusterSides(kills, { env });
    expect(assignment.get('a:99000020')).toBe(assignment.get('c:98000030'));
    expect(assignment.get('a:99000020')).not.toBe(assignment.get('c:98000010'));
    const factions = partyFactions(kills, env);
    const attacking = sides.find((side) => side.parties.includes('c:98000030'))!;
    expect(commonFaction(attacking.parties, factions)).toBe(500_004);
  });
});

describe('遭遇只按自己的击杀分段', () => {
  const x: Who = { corp: 1_000_182 };
  const fight = (minutes: number) => [0, 1].map(() => kill(minutes, B, [x]));
  const noise = [5, 9, 13, 17, 20].map((m) => kill(m, C, [A]));

  it('不相干的击杀不能把两段串成一个遭遇', () => {
    const early = fight(0);
    const late = fight(25);
    const { engagements } = clusterEngagements([...early, ...noise, ...late]);
    const holding = engagements.filter((e) =>
      e.kills.some((k) => k.victim.allianceID === B.alliance),
    );
    expect(holding.map((e) => e.kills.length)).toEqual([2, 2]);
    const alone = clusterEngagements(early, { minKills: 1 }).engagements;
    const together = clusterEngagements([...early, ...noise, ...late], { minKills: 1 }).engagements;
    expect(together.map((e) => e.kills.map((k) => k.killmailID))).toContainEqual(
      alone[0]!.kills.map((k) => k.killmailID),
    );
  });
});

describe('势力战争数据', () => {
  afterEach(() => battleEnv.setFactionWarfare(undefined));

  it('取到后端数据后生效，取不到退回写死的民兵军团且不分势力', () => {
    battleEnv.setFactionWarfare({ wars: [[500_001, 500_004]], militia: { '500001': 1_000_180 } });
    expect(battleEnv.hostileFactions!(500_004, 500_001)).toBe(true);
    expect([...battleEnv.militiaCorporationIDs]).toEqual([1_000_180]);
    battleEnv.setFactionWarfare(undefined);
    expect(battleEnv.hostileFactions!(500_004, 500_001)).toBe(false);
    expect(battleEnv.militiaCorporationIDs).toBe(MILITIA_CORPORATION_IDS);
  });

  it('没有敌对关系时 c12 是原来的 6 场', () => {
    const env = { ...corpusEnv, hostileFactions: () => false };
    expect(bigBattles(runCorpus('c12', undefined, env).battles)).toHaveLength(6);
  });
});
