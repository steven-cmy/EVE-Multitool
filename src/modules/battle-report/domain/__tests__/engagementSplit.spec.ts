import { describe, expect, it } from 'vitest';
import { rangeUnits } from '../analysis';
import { mergeBattles } from '../battle';
import { applyBattleEdits } from '../battleEdits';
import { normalizeKills } from '../normalize';
import { discoverEngagements } from '../discover';
import { clusterEngagements, isNpcKill, sideKey } from '../engagement';
import { clusterSides } from '../sides';
import { buildTopology } from '../topology';
import { crew, kill, MINUTE, plainEnv, range } from './helpers';

const topology = buildTopology({ graph: new Map(), positions: new Map(), security: new Map() });

/** B0：遭遇按对手拆分；B0a：按坐标收紧 */

const siege = (system: number) => (id: number) => id === system;

/** 关掉蹲点吸收，单看按对手拆分、联合舰队、虫洞合并这几条规则本身 */
const noCamp = { campAbsorbMaxSpanMs: -1 };

describe('sideKey', () => {
  it('联盟优先，没联盟用军团；NPC 军团没有阵营，民兵军团照常有', () => {
    expect(sideKey({ allianceID: 5, corporationID: 98_000_001 })).toBe('a:5');
    expect(sideKey({ corporationID: 98_000_001 })).toBe('c:98000001');
    expect(sideKey({ corporationID: 1_000_002 })).toBeUndefined();
    expect(sideKey({ corporationID: 1_000_179 })).toBe('c:1000179');
    expect(sideKey({})).toBeUndefined();
  });
});

describe('遭遇按坐标收紧（B0a）', () => {
  const at = (x: number) => ({ position: { x, y: 0, z: 0 } });
  const pair = (distanceKm: number) => [
    kill(0, { a: 1, ch: 101 }, crew(9, 901, 2), at(0)),
    kill(1, { a: 1, ch: 102 }, crew(9, 901, 2), at(distanceKm * 1000)),
  ];

  it('同星系 1 分钟内、相距 9000 公里 → 同一遭遇', () => {
    expect(clusterEngagements(pair(9_000)).engagements).toHaveLength(1);
  });

  it('相距 20000 公里 → 两个地方，各自孤立', () => {
    const { engagements, isolated } = clusterEngagements(pair(20_000));
    expect(engagements).toHaveLength(0);
    expect(isolated).toHaveLength(2);
  });

  it('没有坐标 → 看共同角色', () => {
    const noPosition = { position: undefined };
    const shared = clusterEngagements([
      kill(0, { a: 1, ch: 101 }, crew(9, 901, 2), noPosition),
      kill(1, { a: 1, ch: 102 }, crew(9, 901, 2), noPosition),
    ]);
    expect(shared.engagements).toHaveLength(1);
    const unrelated = clusterEngagements([
      kill(0, { a: 1, ch: 101 }, crew(9, 901, 2), noPosition),
      kill(1, { a: 2, ch: 102 }, crew(8, 801, 2), noPosition),
    ]);
    expect(unrelated.engagements).toHaveLength(0);
  });
});

describe('遭遇按对手拆分（B0）', () => {
  const gang = crew(9, 901, 5);

  it('堵门：同一批攻击者在同一处打不同阵营 → 合成一场，受害阵营各自成方', () => {
    const kills = [1, 2, 3].flatMap((alliance, wave) => [
      kill(wave * 3, { a: alliance, ch: 100 + alliance }, gang),
      kill(wave * 3 + 1, { a: alliance, ch: 110 + alliance }, gang),
    ]);
    const { engagements } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(6);
    const { assignment } = clusterSides(engagements[0]!.kills);
    expect(new Set(['a:1', 'a:2', 'a:3', 'a:9'].map((key) => assignment.get(key))).size).toBe(4);
    const split = clusterEngagements(kills, noCamp).engagements;
    expect(split.map((e) => e.kills.length)).toEqual([2, 2, 2]);
  });

  it('同一受害者阵营被陆续打掉 → 一个遭遇', () => {
    const kills = range(0, 4).map((i) => kill(i, { a: 1, ch: 100 + i }, gang));
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });

  it('互有损失 → 一个遭遇', () => {
    const kills = [
      kill(0, { a: 2, ch: 201 }, crew(1, 101, 2)),
      kill(1, { a: 1, ch: 102 }, crew(2, 202, 2)),
      kill(2, { a: 2, ch: 203 }, crew(1, 101, 2)),
    ];
    const { engagements } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(3);
  });

  it('混战进行中第三方被其中一支打掉 → 并入混战', () => {
    const kills = [
      kill(0, { a: 2, ch: 201 }, crew(1, 101, 2)),
      kill(1, { a: 1, ch: 102 }, crew(2, 202, 2)),
      kill(2, { a: 2, ch: 203 }, crew(1, 101, 2)),
      kill(3, { a: 1, ch: 104 }, crew(2, 202, 2)),
      kill(2.5, { a: 3, ch: 301 }, crew(1, 101, 2)),
      kill(2.7, { a: 3, ch: 302 }, crew(1, 101, 2)),
    ];
    const { engagements, isolated } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(6);
    expect(isolated).toHaveLength(0);
  });

  it.each([
    [4.9, 1],
    [5.8, 2],
  ])('单方组在混战最后一封 %s 分钟后 → %i 个遭遇', (gap, expected) => {
    const kills = [
      kill(0, { a: 2, ch: 201 }, [...crew(1, 101, 2), ...crew(4, 401, 2)]),
      kill(1, { a: 1, ch: 102 }, crew(2, 202, 2)),
      kill(1 + gap, { a: 3, ch: 301 }, crew(4, 401, 2)),
      kill(1.2 + gap, { a: 3, ch: 302 }, crew(4, 401, 2)),
    ];
    expect(clusterEngagements(kills).engagements).toHaveLength(expected);
  });

  it('NPC 军团受害者不靠军团相连，民兵军团照常相连', () => {
    const npc = [
      kill(0, { c: 1_000_002, ch: 11 }, crew(9, 901, 2)),
      kill(1, { c: 1_000_002, ch: 12 }, crew(8, 801, 2)),
    ];
    expect(clusterEngagements(npc).engagements).toHaveLength(0);
    const militia = [
      kill(0, { c: 1_000_179, ch: 11 }, crew(9, 901, 2)),
      kill(1, { c: 1_000_179, ch: 12 }, crew(8, 801, 2)),
    ];
    expect(clusterEngagements(militia).engagements).toHaveLength(1);
  });

  it('同一角色的船和逃生舱 → 一个遭遇', () => {
    const kills = [
      kill(0, { c: 1_000_002, ch: 11, ship: 587 }, crew(9, 901, 2)),
      kill(0.5, { c: 1_000_002, ch: 11, ship: 670 }, crew(8, 801, 2)),
    ];
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });

  it('splitByOpponent 关掉时回到只看时间和距离', () => {
    const kills = [1, 2].flatMap((alliance) => [
      kill(alliance, { a: alliance, ch: 100 + alliance }, gang),
      kill(alliance + 0.5, { a: alliance, ch: 110 + alliance }, gang),
    ]);
    expect(clusterEngagements(kills, { splitByOpponent: false }).engagements).toHaveLength(1);
    expect(clusterEngagements(kills, noCamp).engagements).toHaveLength(2);
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });
});

describe('一起被打掉的联合舰队（B0 第 3b 步）', () => {
  const gang = crew(9, 901, 8);
  const mainKills = (count: number, spacing = 1) =>
    range(0, count).map((i) => kill(i * spacing, { a: 1, ch: 100 + i }, gang));

  it('主力组 5 封、跨度 6 分钟，其它组全落在它的时间里 → 并入成一场', () => {
    const kills = [
      ...mainKills(6),
      kill(1, { a: 2, ch: 201 }, gang),
      kill(2, { a: 2, ch: 202 }, gang),
      kill(3, { c: 98_000_003, ch: 301 }, gang),
      kill(4, { c: 98_000_003, ch: 302 }, gang),
    ];
    const { engagements } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(10);
  });

  it('其它组落在主力组最后一封 3 分钟之后 → 联合舰队规则不并，蹲点吸收合成一场', () => {
    const kills = [
      ...mainKills(6),
      kill(8, { a: 2, ch: 201 }, gang),
      kill(8.5, { a: 2, ch: 202 }, gang),
      kill(9, { c: 98_000_003, ch: 301 }, gang),
      kill(9.5, { c: 98_000_003, ch: 302 }, gang),
    ];
    const { engagements } = clusterEngagements(kills, noCamp);
    expect(engagements.map((e) => e.kills.length).sort()).toEqual([2, 2, 6]);
    expect(clusterEngagements(kills).engagements.map((e) => e.kills.length)).toEqual([10]);
  });

  it('主力组跨度 12 分钟 → 联合舰队规则不并，蹲点吸收合成一场', () => {
    const kills = [
      ...range(0, 5).map((i) => kill(i * 3, { a: 1, ch: 100 + i }, gang)),
      kill(4, { a: 2, ch: 201 }, gang),
      kill(5, { a: 2, ch: 202 }, gang),
    ];
    expect(clusterEngagements(kills, noCamp).engagements).toHaveLength(2);
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });

  it('主力组只有 4 封 → 联合舰队规则不并，蹲点吸收合成一场', () => {
    const kills = [
      ...mainKills(4),
      kill(1, { a: 2, ch: 201 }, gang),
      kill(2, { a: 2, ch: 202 }, gang),
    ];
    expect(clusterEngagements(kills, noCamp).engagements).toHaveLength(2);
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });

  it('其它组有 1 封在主力组最后一封 2 分钟后 → 联合舰队规则不并，蹲点吸收合成一场', () => {
    const kills = [
      ...mainKills(6),
      kill(1, { a: 2, ch: 201 }, gang),
      kill(7, { a: 2, ch: 202 }, gang),
    ];
    expect(clusterEngagements(kills, noCamp).engagements).toHaveLength(2);
    expect(clusterEngagements(kills).engagements).toHaveLength(1);
  });

  it('攻击者阵营和角色都不重合 → 不并', () => {
    const kills = [
      ...mainKills(6),
      kill(1, { a: 2, ch: 201 }, crew(7, 701, 3)),
      kill(2, { a: 2, ch: 202 }, crew(7, 701, 3)),
    ];
    expect(clusterEngagements(kills).engagements).toHaveLength(2);
  });
});

describe('虫洞里同时被清的几方（B0 第 3c 步）', () => {
  const gang = crew(9, 901, 3);
  /** 一组：5 封，时间从 start 到 start + 12 分钟（间隔 3 分钟） */
  const wave = (corp: number, start: number, count = 5, spacing = 3) =>
    range(0, count).map((i) => kill(start + i * spacing, { c: corp, ch: corp * 10 + i }, gang));
  const WH = 31_000_001;
  const inWormhole = (kills: ReturnType<typeof kill>[]) =>
    kills.map((k) => ({ ...k, solarSystemID: WH }));

  it('虫洞星系两组各 5 封、重叠 50% 以上 → 合并', () => {
    const kills = inWormhole([...wave(98_000_001, 0), ...wave(98_000_002, 6)]);
    const { engagements } = clusterEngagements(kills, { isResidentialWormhole: siege(WH) });
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(10);
  });

  it('同样两组放在高安星系 → 虫洞规则不合并，蹲点吸收合成一场', () => {
    const kills = [...wave(98_000_001, 0), ...wave(98_000_002, 6)];
    const { engagements } = clusterEngagements(kills, {
      ...{ isResidentialWormhole: () => false },
      ...noCamp,
    });
    expect(engagements).toHaveLength(2);
    expect(
      clusterEngagements(kills, { isResidentialWormhole: () => false }).engagements,
    ).toHaveLength(1);
  });

  it('席拉、破碎洞、漂流者洞（环境说不可驻地）→ 虫洞规则不合并，蹲点吸收合成一场', () => {
    for (const system of [31_000_005, 31_002_000, 31_002_500]) {
      const kills = [...wave(98_000_001, 0), ...wave(98_000_002, 6)].map((k) => ({
        ...k,
        solarSystemID: system,
      }));
      const options = { isResidentialWormhole: () => false };
      expect(clusterEngagements(kills, { ...options, ...noCamp }).engagements).toHaveLength(2);
      expect(clusterEngagements(kills, options).engagements).toHaveLength(1);
    }
  });

  it('重叠 40% → 虫洞规则不合并，蹲点吸收合成一场', () => {
    const kills = inWormhole([...wave(98_000_001, 0), ...wave(98_000_002, 7.2)]);
    const { engagements } = clusterEngagements(kills, {
      ...{ isResidentialWormhole: siege(WH) },
      ...noCamp,
    });
    expect(engagements).toHaveLength(2);
    expect(
      clusterEngagements(kills, { isResidentialWormhole: siege(WH) }).engagements,
    ).toHaveLength(1);
  });

  it('一组只有 4 封 → 虫洞规则不合并，蹲点吸收合成一场', () => {
    const kills = inWormhole([...wave(98_000_001, 0), ...wave(98_000_002, 6, 4)]);
    const { engagements } = clusterEngagements(kills, {
      ...{ isResidentialWormhole: siege(WH) },
      ...noCamp,
    });
    expect(engagements).toHaveLength(2);
    expect(
      clusterEngagements(kills, { isResidentialWormhole: siege(WH) }).engagements,
    ).toHaveLength(1);
  });

  it('攻击者阵营不相交 → 不合并', () => {
    const other = range(0, 5).map((i) =>
      kill(6 + i * 3, { c: 98_000_002, ch: 200 + i }, crew(8, 801, 3)),
    );
    const kills = inWormhole([...wave(98_000_001, 0), ...other]);
    const { engagements } = clusterEngagements(kills, { isResidentialWormhole: siege(WH) });
    expect(engagements).toHaveLength(2);
  });

  it('三组两两相连 → 合成一组', () => {
    const kills = inWormhole([
      ...wave(98_000_001, 0),
      ...wave(98_000_002, 6),
      ...wave(98_000_003, 12),
    ]);
    const { engagements } = clusterEngagements(kills, { isResidentialWormhole: siege(WH) });
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(15);
  });

  it('同一批人 60 分钟里打掉 A 军团 20 封、B 军团 12 封，两组时间交错 → 一场；B 挪到 A 结束 20 分钟后 → 两场', () => {
    const a = range(0, 20).map((i) => kill(i * 3, { c: 98_000_001, ch: 1000 + i }, gang));
    const b = range(0, 12).map((i) => kill(2 + i * 4.5, { c: 98_000_002, ch: 2000 + i }, gang));
    const together = clusterEngagements(inWormhole([...a, ...b]), {
      isResidentialWormhole: siege(WH),
    });
    expect(together.engagements).toHaveLength(1);
    expect(together.engagements[0]!.kills).toHaveLength(32);
    const later = b.map((k) => ({
      ...k,
      time: new Date(Date.parse(k.time) + (57 + 20) * MINUTE).toISOString(),
    }));
    const apart = clusterEngagements(inWormhole([...a, ...later]), {
      isResidentialWormhole: siege(WH),
    });
    expect(apart.engagements).toHaveLength(2);
  });
});

describe('NPC 击杀（B0b）', () => {
  const rats = [{ c: 1_000_125, ship: 33_500 }];
  const npcKill = (minutes: number, ch: number, alliance = 5) =>
    kill(minutes, { a: alliance, ch }, rats, { zkb: undefined });

  it('NPC 军团里有角色的攻击者是玩家', () => {
    expect(isNpcKill(kill(0, { a: 1, ch: 1 }, [{ c: 1_000_002, ch: 9 }]))).toBe(false);
    expect(isNpcKill(npcKill(0, 1))).toBe(true);
  });

  it('只有 NPC 攻击者、没有 zkb 的一封击杀 → 自己成一场 1 封的战斗', async () => {
    const lone = npcKill(0, 11);
    const source = {
      getKillmails: async () => [],
      getWindow: async () => [lone],
    };
    const found = await discoverEngagements(source as never, {
      systemID: lone.solarSystemID,
      atMs: Date.parse(lone.time),
      focusKillID: lone.killmailID,
    });
    const battles = mergeBattles(found.engagements, topology, { env: plainEnv }, found.isolated);
    expect(battles.map((b) => b.kills.map((k) => k.killmailID))).toEqual([[lone.killmailID]]);
  });

  it('同时同地的玩家击杀和 NPC 击杀 → 两场', () => {
    const players = [0, 1].map((i) => kill(i, { a: 5, ch: 20 + i }, crew(9, 901, 3)));
    const npcs = [0.5, 1.5].map((i) => npcKill(i, 30 + i * 2));
    const { engagements, isolated } = clusterEngagements([...players, ...npcs]);
    expect(isolated).toHaveLength(0);
    const battles = mergeBattles(engagements, topology, { env: plainEnv });
    expect(battles.map((b) => b.kills.map((k) => k.killmailID).sort())).toEqual([
      players.map((k) => k.killmailID),
      npcs.map((k) => k.killmailID),
    ]);
    const sides = clusterSides(npcs, { env: plainEnv });
    expect(sides.sides.flatMap((s) => s.parties).sort()).toEqual(['a:5', 'npc']);
  });
});

describe('玩家战斗里没有 NPC', () => {
  const rat = { c: 1_000_125, ship: 33_500 };
  const militiaRat = { c: 1_000_179, ship: 17_634 };
  const players = () =>
    normalizeKills(
      [0, 1].map((i) => kill(i, { a: 5, ch: 40 + i }, [...crew(9, 901, 2), rat, militiaRat])),
    );

  it('玩家和 NPC 共同击杀算玩家击杀，阵营、参战者里没有 NPC', () => {
    const kills = players();
    for (const k of kills) expect(k.attackers.map((a) => a.characterID)).toEqual([901, 902]);
    expect(kills[0]!.npcAttackers).toHaveLength(2);
    const { engagements } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    const sides = clusterSides(kills, { env: plainEnv });
    expect(sides.sides.flatMap((s) => s.parties).sort()).toEqual(['a:5', 'a:9']);
    expect(sides.other).toEqual([]);
  });

  it('区间汇总和手动合并都不把纯 NPC 击杀混进玩家战斗', () => {
    const npc = [0.5, 1.5].map((i) => kill(i, { a: 5, ch: 60 }, [rat]));
    const all = [...players(), ...npc];
    const { engagements } = clusterEngagements(all);
    const units = rangeUnits(engagements, all);
    expect(units.map((u) => u.kills.length)).toEqual([2, 2]);
    const merged = applyBattleEdits(units, {
      merges: [units.map((u) => u.id)],
      splits: [],
      adds: [],
    });
    expect(merged).toHaveLength(2);
  });
});
