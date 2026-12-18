import { describe, expect, it } from 'vitest';
import { analyzeKills } from '../analysis';
import {
  linkBetween,
  makeNode,
  mergeBattles,
  overlapRatio,
  DEFAULT_BATTLE_OPTIONS,
} from '../battle';
import { clusterEngagements } from '../engagement';
import { normalizeKills } from '../normalize';
import { buildTimeline, cumulativeBySide } from '../timeline';
import { buildTopology } from '../topology';
import { entityOfParty, expandBattles, topParties } from '../track';
import type { KillSource } from '../discover';
import type { BattleKillmail } from '../types';

const T0 = Date.UTC(2026, 11, 1, 18, 0, 0);
let nextId = 1;

/** 一封击杀：受害者联盟 1（角色 v），攻击者联盟 2（角色 a） */
const kill = (minutes: number, system: number, v: number, a: number): BattleKillmail => ({
  killmailID: nextId++,
  hash: 'h',
  time: new Date(T0 + minutes * 60_000).toISOString(),
  solarSystemID: system,
  position: { x: 0, y: 0, z: 0 },
  zkb: { totalValue: 100, points: 1, npc: false, solo: false, awox: false, labels: [] },
  victim: { allianceID: 1, characterID: v, shipTypeID: 587, damageTaken: 1 },
  attackers: [{ allianceID: 2, characterID: a, shipTypeID: 588, damageDone: 1, finalBlow: true }],
});

/** 联盟 va 的受害者被联盟 aa 的攻击者击杀 */
const killBetween = (
  minutes: number,
  system: number,
  va: number,
  aa: number,
  v: number,
  a: number,
): BattleKillmail => ({
  ...kill(minutes, system, v, a),
  victim: { allianceID: va, characterID: v, shipTypeID: 587, damageTaken: 1 },
  attackers: [{ allianceID: aa, characterID: a, shipTypeID: 588, damageDone: 1, finalBlow: true }],
});

/** 一个系统里的 3 封击杀，参战角色是 base+0..2 与 base+100..102 */
const fight = (minutes: number, system: number, base: number) =>
  [0, 1, 2].map((i) => kill(minutes + i, system, base + i, base + 100 + i));

const topology = (opts: {
  gates?: [number, number][];
  ly?: Record<string, number>;
  security?: Record<number, number>;
  npcNull?: number[];
}) => {
  const edges = opts.gates ?? [];
  const graph = new Map<number, number[]>();
  for (const [a, b] of edges) {
    graph.set(a, [...(graph.get(a) ?? []), b]);
    graph.set(b, [...(graph.get(b) ?? []), a]);
  }
  const base = buildTopology({
    graph,
    positions: new Map(),
    security: new Map(Object.entries(opts.security ?? {}).map(([k, v]) => [Number(k), v])),
    npcNullSystems: new Set(opts.npcNull ?? []),
  });
  return {
    ...base,
    lightYears: (a: number, b: number) => opts.ly?.[`${a}-${b}`] ?? opts.ly?.[`${b}-${a}`],
  };
};

const engagementsOf = (kills: BattleKillmail[]) =>
  clusterEngagements(normalizeKills(kills)).engagements;

describe('overlapRatio', () => {
  it('共同角色数除以较小一方', () => {
    expect(overlapRatio(new Set([1, 2, 3, 4]), new Set([3, 4]))).toBe(1);
    expect(overlapRatio(new Set([1, 2, 3, 4]), new Set([4, 5, 6, 7]))).toBe(0.25);
    expect(overlapRatio(new Set(), new Set([1]))).toBe(0);
  });
});

describe('mergeBattles', () => {
  it('同星系内相距较远的两处、间隔不长、人是同一批 → 合并成一场战斗', () => {
    const near = fight(0, 1, 1000);
    const far = fight(12, 1, 1000).map((k) => ({ ...k, position: { x: 9e12, y: 0, z: 0 } }));
    const engagements = engagementsOf([...near, ...far]);
    expect(engagements).toHaveLength(2);
    const battles = mergeBattles(engagements, topology({}));
    expect(battles).toHaveLength(1);
    expect(battles[0]!.children).toHaveLength(2);
    expect(battles[0]!.links![0]).toMatchObject({ kind: 'same-system', confidence: 'high' });
  });

  it('同星系但参战者不同 → 不合并', () => {
    const engagements = engagementsOf([
      ...fight(0, 1, 1000),
      ...[0, 1, 2].map((i) => killBetween(12 + i, 1, 3, 4, 5000 + i, 5100 + i)),
    ]);
    expect(engagements).toHaveLength(2);
    expect(mergeBattles(engagements, topology({}))).toHaveLength(2);
  });

  it('星门相邻、人是同一批 → 追击合并，记下跳数', () => {
    const engagements = engagementsOf([...fight(0, 1, 1000), ...fight(10, 2, 1000)]);
    const battles = mergeBattles(engagements, topology({ gates: [[1, 2]] }));
    expect(battles).toHaveLength(1);
    expect(battles[0]!.systems).toEqual([1, 2]);
    expect(battles[0]!.links![0]).toMatchObject({ kind: 'gate', jumps: 1, confidence: 'high' });
  });

  it('星门够不着但光年很近、低安/零安 → 投送，置信度中；高安不行', () => {
    const engagements = engagementsOf([...fight(0, 1, 1000), ...fight(10, 2, 1000)]);
    const jump = mergeBattles(engagements, topology({ ly: { '1-2': 6 }, security: { 2: -0.4 } }));
    expect(jump).toHaveLength(1);
    expect(jump[0]!.links![0]).toMatchObject({ kind: 'jump', confidence: 'medium' });

    const highsec = mergeBattles(engagements, topology({ ly: { '1-2': 6 }, security: { 2: 0.9 } }));
    expect(highsec[0]!.links?.[0]?.kind).not.toBe('jump');
  });

  it('不可达时只有很高的重合才当作可能经由虫洞，置信度低；涉及虫洞空间门槛更低', () => {
    const exact = [...fight(0, 1, 1000), ...fight(10, 2, 1000)];
    expect(mergeBattles(engagementsOf(exact), topology({}))[0]!.links![0]).toMatchObject({
      kind: 'wormhole',
      confidence: 'low',
    });

    // 重合 4/6≈0.67 对 K-K 够；换成 2/6≈0.33 就不够
    const partial = [...fight(0, 1, 1000), ...fight(10, 2, 1002)];
    const ovl = engagementsOf(partial);
    expect(mergeBattles(ovl, topology({}))).toHaveLength(2);

    // 涉及虫洞空间时重合 4/6 超过 0.4
    const jFight = (base: number) => fight(10, 31000005, base);
    const wormhole = [...fight(0, 1, 1000), ...jFight(1001)];
    expect(mergeBattles(engagementsOf(wormhole), topology({}))[0]!.links?.[0]?.kind).toBe(
      'wormhole',
    );
  });

  it('间隔太长不合并', () => {
    const engagements = engagementsOf([...fight(0, 1, 1000), ...fight(90, 2, 1000)]);
    expect(mergeBattles(engagements, topology({ gates: [[1, 2]] }))).toHaveLength(2);
  });

  it('总跨度与星系数有上限', () => {
    const chain = Array.from({ length: 8 }, (_, i) => fight(i * 25, i + 1, 1000)).flat();
    const gates: [number, number][] = Array.from({ length: 7 }, (_, i) => [i + 1, i + 2]);
    const battles = mergeBattles(engagementsOf(chain), topology({ gates }), {
      maxSystems: 3,
    });
    expect(battles.length).toBeGreaterThan(1);
    expect(Math.max(...battles.map((b) => b.systems.length))).toBeLessThanOrEqual(3);
    for (const battle of battles) {
      expect(Date.parse(battle.endedAt) - Date.parse(battle.startedAt)).toBeLessThanOrEqual(
        DEFAULT_BATTLE_OPTIONS.maxSpanMs,
      );
    }
  });

  it('间隔很短的星门追击也能连上（击杀记录会把伤害算给已离开的人）', () => {
    const engagements = engagementsOf([...fight(0, 1, 1000), ...fight(2, 2, 1000)]);
    const far = topology({ gates: [[1, 2]] });
    const [battle] = mergeBattles(engagements, { ...far, gateJumps: () => 5 });
    expect(battle!.links![0]).toMatchObject({ kind: 'gate', jumps: 5 });
  });
});

describe('跳桥', () => {
  // 两处各 5 人，共 2 人相同（含攻击者）：重合 40%
  const kills = () => [
    ...[0, 1, 2, 3].map((i) => kill(i, 1, 1000 + i, 1100)),
    ...[0, 1, 2, 3].map((i) => kill(10 + i, 2, i < 1 ? 1000 : 2000 + i, 1100)),
  ];
  const linkWith = (ly: number, security: Record<number, number>, npcNull: number[] = []) => {
    const [a, b] = engagementsOf(kills()).map((engagement) => makeNode(engagement));
    const map = topology({ ly: { '1-2': ly }, security, npcNull });
    return linkBetween(a!, b!, map, DEFAULT_BATTLE_OPTIONS);
  };

  it('两端玩家 0.0、4 光年、无星门路线、重合 40% → 跳桥', () => {
    expect(linkWith(4, { 1: -0.2, 2: -0.6 })).toMatchObject({
      kind: 'bridge',
      confidence: 'medium',
      lightYears: 4,
      overlap: 0.4,
    });
  });

  it('一端低安 → 不是跳桥', () => {
    expect(linkWith(4, { 1: 0.3, 2: -0.6 })?.kind).toBe('jump');
  });

  it('两端 NPC 0.0 → 不是跳桥', () => {
    expect(linkWith(4, { 1: -0.2, 2: -0.6 }, [1, 2])?.kind).toBe('jump');
  });

  it('一端是 Pochven（安等 -1.0、有势力归属）→ 不是跳桥', () => {
    expect(linkWith(4, { 1: -1, 2: -0.6 }, [1])?.kind).toBe('jump');
  });

  it('超过 5 光年 → 不是跳桥', () => {
    expect(linkWith(6, { 1: -0.2, 2: -0.6 })?.kind).toBe('jump');
  });
});

describe('跨星系连接的时间上限', () => {
  const battles = (start: number, base: number) =>
    mergeBattles(
      engagementsOf([...fight(0, 1, 100), ...fight(start, 2, base)]),
      topology({ gates: [[1, 2]] }),
    );
  const merged = (start: number, base: number) => battles(start, base).length;

  // 第一处最后一封在第 2 分钟
  it('同一批人相邻星系隔 14 分钟算一场', () => expect(merged(16, 100)).toBe(1));

  it('隔 16 分钟不算追击；两边原班人马 → 按回场连接', () =>
    expect(battles(18, 100).map((b) => b.links?.map((link) => link.kind))).toEqual([
      ['same-sides-return'],
    ]));

  it('隔 10 分钟但没有共同角色，分开', () => expect(merged(12, 500)).toBe(2));
});

describe('analyzeKills 手动调整', () => {
  it('给定归属表时按它统计，并从归属表还原各拨', () => {
    const kills = normalizeKills(fight(0, 1, 1000));
    const auto = analyzeKills(kills);
    expect(auto.sides).toHaveLength(2);
    const moved = new Map(auto.assignment);
    moved.set('a:2', 'other');
    const manual = analyzeKills(kills, moved);
    expect(manual.sides).toHaveLength(1);
    expect(manual.other).toContain('a:2');
    expect(manual.stats.get('other')!.kills).toBeGreaterThan(0);
  });
});

describe('analyzeKills 排除', () => {
  it('被排除的一方不进任何统计，击杀里也去掉', () => {
    const kills = normalizeKills(fight(0, 1, 1000));
    const auto = analyzeKills(kills);
    const moved = new Map(auto.assignment);
    moved.set('a:2', 'excluded');
    const result = analyzeKills(kills, moved);
    expect(result.excluded).toEqual(['a:2']);
    expect(result.other).not.toContain('a:2');
    expect(result.sides.flatMap((side) => side.parties)).not.toContain('a:2');
    expect(result.stats.has('excluded')).toBe(false);
    expect(result.kills).toHaveLength(kills.length);
    expect(result.kills.every((k) => k.victim.allianceID !== 2)).toBe(true);
    expect(result.kills.every((k) => k.attackers.every((a) => a.allianceID !== 2))).toBe(true);
  });
});

describe('analyzeKills 排除受害者', () => {
  it('受害者被排除的击杀整封丢掉', () => {
    const kills = normalizeKills(fight(0, 1, 1000));
    const moved = new Map(analyzeKills(kills).assignment);
    moved.set('a:1', 'excluded');
    const result = analyzeKills(kills, moved);
    expect(result.kills.every((k) => k.victim.allianceID !== 1)).toBe(true);
    expect(result.kills.length).toBeLessThan(kills.length);
  });
});

describe('buildTimeline', () => {
  it('按分钟分桶，空桶保留，损失记在受害者那一拨', () => {
    const kills = normalizeKills([kill(0, 1, 1, 101), kill(3, 1, 2, 102)]);
    const { assignment } = analyzeKills(kills);
    const timeline = buildTimeline(kills, assignment);
    expect(timeline.buckets).toHaveLength(6);
    expect(timeline.buckets[2]!.bySide.size).toBe(0);
    const victimSide = assignment.get('a:1')!;
    expect(timeline.buckets[1]!.bySide.get(victimSide)).toMatchObject({
      losses: 1,
      iskLost: 100,
      pointsLost: 1,
    });
    expect(buildTimeline([], assignment).buckets).toEqual([]);
  });
});

describe('cumulativeBySide', () => {
  it('按时间段累加，空桶保持上一段的总量', () => {
    const timeline = {
      bucketMs: 60_000,
      startMs: 0,
      buckets: [
        { at: 0, bySide: new Map([['s', { losses: 1, iskLost: 100, pointsLost: 2 }]]) },
        { at: 60_000, bySide: new Map() },
        { at: 120_000, bySide: new Map([['s', { losses: 1, iskLost: 50, pointsLost: 3 }]]) },
      ],
    };
    expect(cumulativeBySide(timeline, ['s'], 'isk').get('s')).toEqual([100, 100, 150]);
    expect(cumulativeBySide(timeline, ['s'], 'points').get('s')).toEqual([2, 2, 5]);
    expect(cumulativeBySide(timeline, ['x'], 'isk').get('x')).toEqual([0, 0, 0]);
  });
});

describe('track', () => {
  it('联盟/军团转 zKill 实体，挑出最大的各方', () => {
    expect(entityOfParty('a:5')).toEqual({ type: 'allianceID', id: 5 });
    expect(entityOfParty('c:7')).toEqual({ type: 'corporationID', id: 7 });
    const kills = normalizeKills(fight(0, 1, 1000));
    const { assignment } = analyzeKills(kills);
    expect(topParties(kills, assignment).sort()).toEqual(['a:1', 'a:2']);
  });

  it('跟踪各方跨星系的击杀并合并成战斗', async () => {
    const seedKills = fight(0, 1, 1000);
    const chased = fight(10, 2, 1000);
    const requests: string[] = [];
    const source: KillSource = {
      async getKillmails(query) {
        requests.push(`${query.entity.type}:${query.entity.id}:${query.page ?? 1}`);
        return query.page && query.page > 1 ? [] : [...seedKills, ...chased].reverse();
      },
    };
    const [engagement] = engagementsOf(seedKills);
    const seed = {
      id: engagement!.id,
      level: 'engagement' as const,
      systems: [1],
      startedAt: engagement!.startedAt,
      endedAt: engagement!.endedAt,
      kills: engagement!.kills,
    };
    const result = await expandBattles(
      source,
      { seed, kills: seed.kills, marginMs: 30 * 60_000, now: T0 + 6 * 3600_000 },
      async () => topology({ gates: [[1, 2]] }),
    );
    expect(requests.some((r) => r.startsWith('allianceID:1'))).toBe(true);
    expect(result.battles).toHaveLength(1);
    expect(result.battles[0]!.systems).toEqual([1, 2]);
    expect(result.selectedID).toBe(result.battles[0]!.id);
  });

  it('追击链上夹着单封击杀、跨进虫洞星系、窗口随战斗向外延伸 → 合并成一场战斗', async () => {
    const J1 = 31000001;
    const J2 = 31000002;
    // 起点遭遇 → 单封（同星系）→ 单封（另一虫洞）→ 单封 → 第二处遭遇 → 15 分钟内同一批人在另一虫洞再死一艘
    const seedKills = fight(0, J1, 1000);
    const chain = [
      kill(14, J1, 1000, 1100),
      kill(27, J2, 1000, 1100),
      kill(40, J1, 1000, 1100),
      ...fight(53, J1, 1000),
      kill(68, J2, 1000, 1100),
    ];
    const everything = [...seedKills, ...chain];
    const source: KillSource = {
      async getKillmails(query) {
        return query.page && query.page > 1 ? [] : [...everything].reverse();
      },
    };
    const [engagement] = engagementsOf(seedKills);
    const seed = {
      id: engagement!.id,
      level: 'engagement' as const,
      systems: [J1],
      startedAt: engagement!.startedAt,
      endedAt: engagement!.endedAt,
      kills: engagement!.kills,
    };
    const result = await expandBattles(
      source,
      { seed, kills: seed.kills, marginMs: 30 * 60_000, now: T0 + 12 * 3600_000 },
      async () => topology({}),
    );
    expect(result.battles).toHaveLength(1);
    const battle = result.battles[0]!;
    expect(battle.kills).toHaveLength(everything.length);
    expect(battle.systems).toEqual([J1, J2]);
    expect(result.selectedID).toBe(battle.id);
  });

  it('只有一次的单封击杀本身不成遭遇，但在 mergeBattles 里可以和遭遇连起来', () => {
    const near = fight(0, 1, 1000);
    const single = kill(12, 1, 1000, 1100);
    const { engagements } = clusterEngagements(normalizeKills([...near, single]), { minKills: 1 });
    expect(engagements).toHaveLength(2);
    expect(mergeBattles(engagements, topology({}))).toHaveLength(1);
  });

  it('跨星系追击最多隔 15 分钟，参战者完全相同也一样', () => {
    const a = fight(0, 1, 1000);
    const b = fight(16, 2, 1000);
    const c = fight(18, 2, 1000);
    expect(mergeBattles(engagementsOf([...a, ...b]), topology({ gates: [[1, 2]] }))).toHaveLength(
      1,
    );
    const late = mergeBattles(engagementsOf([...a, ...c]), topology({ gates: [[1, 2]] }));
    expect(late.map((b) => b.links?.map((link) => link.kind))).toEqual([['same-sides-return']]);
  });

  it('追击只收源击杀那两拨对上的交火：同星系同时间的无关混战、我方打路人都不算', async () => {
    const seedKills = fight(0, 1, 1000);
    // 联盟 3 打联盟 4：同星系、同时间，但和源击杀的两拨（联盟 1、2）无关
    const bystanders = [0, 1, 2].map((i) => killBetween(8 + i, 1, 3, 4, 7000 + i, 7100 + i));
    // 我方（联盟 2）打一个路人（联盟 5）：只有一拨人出现
    const farmed = killBetween(12, 1, 5, 2, 8000, 1100);
    const everything = [...seedKills, ...bystanders, farmed];
    const source: KillSource = {
      async getKillmails(query) {
        return query.page && query.page > 1 ? [] : [...everything].reverse();
      },
    };
    const [engagement] = engagementsOf(seedKills);
    const seed = {
      id: engagement!.id,
      level: 'engagement' as const,
      systems: [1],
      startedAt: engagement!.startedAt,
      endedAt: engagement!.endedAt,
      kills: engagement!.kills,
    };
    const result = await expandBattles(
      source,
      { seed, kills: seed.kills, marginMs: 30 * 60_000, now: T0 + 6 * 3600_000 },
      async () => topology({}),
    );
    expect(result.battles.flatMap((b) => b.kills)).toHaveLength(seedKills.length);
  });

  it('从同一场战斗里的任何一封进入，结果都一样；不相干的对手不进来', async () => {
    // 联盟 3 与 4 互有损失（同一场）；联盟 1 被联盟 2 打掉的那封是不相干的另一拨人
    const unrelated = killBetween(0, 1, 1, 2, 1000, 1100);
    const seedKills = [killBetween(1, 1, 3, 4, 2000, 2100), killBetween(8, 1, 4, 3, 2100, 2000)];
    const everything = [unrelated, ...seedKills];
    const source: KillSource = {
      async getKillmails(query) {
        return query.page && query.page > 1 ? [] : [...everything].reverse();
      },
    };
    const seed = {
      id: seedKills[0]!.killmailID,
      level: 'engagement' as const,
      systems: [1],
      startedAt: seedKills[0]!.time,
      endedAt: seedKills[1]!.time,
      kills: normalizeKills(seedKills),
    };
    const run = (focusKillID?: number) =>
      expandBattles(
        source,
        { seed, kills: seed.kills, marginMs: 30 * 60_000, focusKillID, now: T0 + 6 * 3600_000 },
        async () => topology({}),
      );
    const idsOf = async (focusKillID: number) =>
      (await run(focusKillID)).kills.map((k) => k.killmailID).sort((a, b) => a - b);
    const expected = seedKills.map((k) => k.killmailID).sort((a, b) => a - b);
    for (const entry of expected) expect(await idsOf(entry)).toEqual(expected);
  });
});
