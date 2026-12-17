import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BATTLE_OPTIONS,
  leftoverIsolated,
  linkBetween,
  makeNode,
  mergeBattles,
  partiesOf,
  partySimilarity,
  type Topology,
} from '../battle';
import { clusterEngagements } from '../engagement';
import { crew, engagementOf, fakeNode, kill, plainEnv, range, wormholeEnv } from './helpers';

const options = { ...DEFAULT_BATTLE_OPTIONS, env: plainEnv };

const topology = (overrides: Partial<Topology> = {}): Topology => ({
  gateJumps: () => undefined,
  lightYears: () => undefined,
  isWormhole: () => false,
  canCyno: () => false,
  isSovNullsec: () => false,
  ...overrides,
});

/** 与参照节点的阵营相似度大约是 0.447：参照 {1:1}，这里 {1:1, 2:2} */
const SIM_MID = { 1: 1, 2: 2 };

describe('partySimilarity', () => {
  it('相同 → 1，不相交 → 0，任一为空 → 0', () => {
    expect(partySimilarity(new Map([[1, 3]]), new Map([[1, 3]]))).toBeCloseTo(1);
    expect(partySimilarity(new Map([[1, 3]]), new Map([[2, 3]]))).toBe(0);
    expect(partySimilarity(new Map(), new Map([[2, 3]]))).toBe(0);
    expect(partySimilarity(new Map([[1, 3]]), new Map())).toBe(0);
  });

  it('partiesOf：攻击者按有 characterID 记，受害者没有 characterID 也算', () => {
    const parties = partiesOf([
      kill(0, { a: 1 }, [{ a: 2, ch: 5 }, { a: 3 }]),
      kill(1, { c: 7, ch: 8 }, [{ a: 2, ch: 5 }]),
    ]);
    expect(Object.fromEntries(parties)).toEqual({ 1: 1, 2: 2, 7: 1 });
  });
});

describe('同星系连接（B2）', () => {
  const a = (who: number[], extra = {}) =>
    fakeNode({ start: 0, end: 0, who, parties: { 1: 1 }, ...extra });
  const b = (who: number[], parties: Record<number, number>, start = 10, extra = {}) =>
    fakeNode({ start, end: start, who, parties, ...extra });
  const kind = (x: ReturnType<typeof fakeNode>, y: ReturnType<typeof fakeNode>) =>
    linkBetween(x, y, topology(), options)?.kind;

  it('共同 2 人、重合 0.5、相似度 0.4 → 连；重合不到 0.5 → 不连', () => {
    expect(kind(a([1, 2, 3, 4]), b([3, 4, 5, 6], SIM_MID))).toBe('same-system');
    expect(kind(a([1, 2, 3, 4, 5]), b([4, 5, 6, 7, 8], SIM_MID))).toBeUndefined();
  });

  it('共同 5 人、重合 0.2 → 连；共同 4 人 → 不连', () => {
    const wide = range(1, 30);
    expect(kind(a(wide), b(range(26, 25), SIM_MID))).toBe('same-system');
    expect(kind(a(wide), b(range(27, 25), SIM_MID))).toBeUndefined();
  });

  it('共同 1 人、重合 0.2、相似度 0.7 → 连；相似度只有 0.447 → 不连', () => {
    expect(kind(a([1, 2, 3, 4, 5]), b([5, 6, 7, 8, 9], { 1: 1 }))).toBe('same-system');
    expect(kind(a([1, 2, 3, 4, 5]), b([5, 6, 7, 8, 9], SIM_MID))).toBeUndefined();
  });

  it('共同 3 人、重合 0.35、相似度 0.3 → 连；相似度 0.29 → 不连', () => {
    const source = range(1, 10);
    expect(kind(a(source), b([8, 9, 10, 20, 21, 22, 23, 24], { 1: 1, 2: 3 }))).toBe('same-system');
    expect(kind(a(source), b([8, 9, 10, 20, 21, 22, 23, 24], { 1: 1, 2: 3.3 }))).toBeUndefined();
  });

  it('近距的间隔上限刚好 15 分钟算命中，多一点就不算', () => {
    const left = a([1, 2, 3, 4]);
    expect(kind(left, b([3, 4, 5, 6], SIM_MID, 15))).toBe('same-system');
    expect(kind(left, b([3, 4, 5, 6], SIM_MID, 15.01))).toBeUndefined();
  });

  it('整队再打：40 分钟内、共同 8 人、重合 0.5、相似度 0.6', () => {
    const left = a(range(1, 16), { parties: { 1: 1 } });
    expect(kind(left, b(range(9, 16), { 1: 1 }, 40))).toBe('regroup');
    expect(kind(left, b(range(9, 16), { 1: 1 }, 41))).toBeUndefined();
    expect(kind(left, b(range(10, 16), { 1: 1 }, 40))).toBeUndefined();
  });

  it('补刀：小的 <= 3 封、大的 >= 10 封，30 分钟内、共同 2 人、重合 0.67、相似度 0.4', () => {
    const big = fakeNode({ start: 0, who: range(1, 30), kills: 20, parties: { 1: 1 } });
    const small = (start: number, kills: number) =>
      fakeNode({ start, who: [1, 2, 3], kills, parties: { 1: 1 } });
    expect(kind(big, small(30, 3))).toBe('straggler');
    expect(kind(big, small(31, 3))).toBeUndefined();
    expect(kind(big, small(30, 4))).toBeUndefined();
    const mid = fakeNode({ start: 0, who: range(1, 30), kills: 9, parties: { 1: 1 } });
    expect(kind(mid, small(30, 3))).toBeUndefined();
  });

  it('原地接着打：中心点相距 5000 公里、间隔 25 分钟、共同 6 人、重合 0.3 → 连；5 万公里、35 分钟 → 不连', () => {
    const left = fakeNode({ start: 0, who: range(1, 20), parties: { 1: 1 }, center: [0, 0, 0] });
    const right = (start: number, distanceKm: number) =>
      fakeNode({
        start,
        who: range(15, 20),
        parties: { 1: 1, 2: 4 },
        center: [distanceKm * 1000, 0, 0],
      });
    expect(kind(left, right(25, 5_000))).toBe('same-spot');
    expect(kind(left, right(25, 50_000))).toBeUndefined();
    expect(kind(left, right(35, 5_000))).toBeUndefined();
  });

  it('混战连续性：两个单方遭遇、受害者阵营互不相干 → 不连；后一个的受害者阵营在前一个出现过 → 连', () => {
    const left = fakeNode({
      start: 0,
      who: range(1, 6),
      brawl: false,
      attackerSides: ['a:9'],
      victimSides: ['a:1'],
    });
    const stranger = fakeNode({
      start: 5,
      who: range(1, 6),
      brawl: false,
      attackerSides: ['a:9'],
      victimSides: ['a:2'],
    });
    const again = fakeNode({
      start: 5,
      who: range(1, 6),
      brawl: false,
      attackerSides: ['a:9'],
      victimSides: ['a:1'],
    });
    expect(kind(left, stranger)).toBeUndefined();
    expect(kind(left, again)).toBe('same-system');
    const revenge = fakeNode({
      start: 5,
      who: range(1, 6),
      brawl: false,
      attackerSides: ['a:1'],
      victimSides: ['a:3'],
    });
    expect(kind(left, revenge)).toBe('same-system');
  });
});

describe('虫洞建筑被打（residency）', () => {
  const WH = 31_000_001;
  const structure = (minutes: number, attackers = crew(9, 901, 2)) =>
    kill(minutes, { a: 5, ch: 501, ship: 35_832 }, attackers, { solarSystemID: WH });
  const drop = (minutes: number, attackers = crew(9, 901, 1), victim = { a: 6, ch: 601 }) =>
    kill(minutes, victim, attackers, { solarSystemID: WH });
  const link = (kills: ReturnType<typeof kill>[], env = wormholeEnv) => {
    const [first, second] = [kills[0]!, kills[1]!];
    return linkBetween(
      makeNode(engagementOf([first]), env),
      makeNode(engagementOf([second]), env),
      topology(),
      { ...DEFAULT_BATTLE_OPTIONS, env },
    )?.kind;
  };

  it('建筑被打前后 60 分钟内、有共同攻击者角色 → 连', () => {
    expect(link([structure(0), drop(60)])).toBe('residency');
    expect(link([drop(0), structure(60)])).toBe('residency');
  });

  it('61 分钟 → 不连；没有共同角色 → 不连', () => {
    expect(link([structure(0), drop(61)])).toBeUndefined();
    expect(link([structure(0), drop(10, crew(8, 801, 1))])).toBeUndefined();
  });

  it('席拉（环境说不可驻地）、00 星系 → 不连', () => {
    const sira = { ...wormholeEnv, isResidentialWormhole: () => false };
    expect(link([structure(0), drop(10)], sira)).toBeUndefined();
    const nullsec = [structure(0), drop(10)].map((k) => ({ ...k, solarSystemID: 30_000_144 }));
    expect(link(nullsec)).toBeUndefined();
  });

  it('另一方的受害者阵营是建筑击杀的攻击者 → 不连', () => {
    expect(link([structure(0), drop(10, crew(9, 901, 1), { a: 9, ch: 901 })])).not.toBe(
      'residency',
    );
  });
});

describe('跨星系连接（B2b）', () => {
  const gate = (jumps: number) => topology({ gateJumps: () => jumps });
  const big = (extra = {}) =>
    fakeNode({
      system: 1,
      start: 0,
      end: 10,
      who: range(1, 70),
      kills: 119,
      attackers: [],
      ...extra,
    });

  it('跨星系补刀：1 跳、0 分钟、2 封对 119 封、共同 3 人、重合 1.0、相似度 0.27 → 连；3 跳 → 不连', () => {
    const small = fakeNode({
      system: 2,
      start: 10,
      who: [1, 2, 3],
      kills: 2,
      attackers: [],
      parties: { 1: 1, 2: 3 },
    });
    const main = big({ parties: { 1: 3, 3: 4 } });
    expect(partySimilarity(main.parties, small.parties)).toBeLessThan(0.4);
    expect(linkBetween(main, small, gate(1), options)?.kind).toBe('straggler');
    expect(linkBetween(main, small, gate(3), options)).toBeUndefined();
  });

  it('受害者重合但攻击者全换、联盟相似度低（c08 Jita 那种）→ 不连', () => {
    const left = big({ parties: { 1: 1 } });
    const right = fakeNode({
      system: 2,
      start: 20,
      who: range(1, 6),
      kills: 6,
      attackers: range(900, 4),
      parties: { 2: 1 },
    });
    expect(linkBetween(left, right, gate(1), options)).toBeUndefined();
  });

  it('大舰队真追击（相似度 0.33、攻击者大量来自前一处）→ 连', () => {
    const left = big({ parties: { 1: 1 } });
    const right = fakeNode({
      system: 2,
      start: 20,
      who: range(1, 70),
      kills: 12,
      attackers: range(1, 68),
      parties: { 1: 1, 2: 2.8 },
    });
    expect(partySimilarity(left.parties, right.parties)).toBeCloseTo(0.34, 1);
    expect(linkBetween(left, right, gate(1), options)?.kind).toBe('gate');
  });

  it('非星门路线：35 分钟 → 不连；共同 4 人、相似度 1.0、11 分钟 → 连', () => {
    const left = fakeNode({ system: 31_000_001, start: 0, who: [1, 2, 3, 4, 5], attackers: [] });
    const wormhole = topology({ isWormhole: () => true });
    const later = (start: number) =>
      fakeNode({ system: 31_000_002, start, who: [1, 2, 3, 4, 9], attackers: [] });
    expect(linkBetween(left, later(11), wormhole, options)?.kind).toBe('wormhole');
    expect(linkBetween(left, later(35), wormhole, options)).toBeUndefined();
  });
});

describe('跨星系参战方连续性（mergeBattles）', () => {
  const gang = crew(9, 901, 3);
  const gate = topology({ gateJumps: (a, b) => (a === b ? 0 : 1) });
  const engagementsIn = (kills: ReturnType<typeof kill>[]) =>
    clusterEngagements(kills, { minKills: 1 }).engagements;

  it('游荡小队：同一批攻击者在两个相邻星系打受害者阵营各不相同的人、都没还手 → 不连', () => {
    const kills = [
      kill(0, { a: 11, ch: 111 }, gang, { solarSystemID: 1 }),
      kill(1, { a: 11, ch: 112 }, gang, { solarSystemID: 1 }),
      kill(6, { a: 12, ch: 121 }, gang, { solarSystemID: 2 }),
      kill(7, { a: 12, ch: 122 }, gang, { solarSystemID: 2 }),
    ];
    expect(mergeBattles(engagementsIn(kills), gate, { env: plainEnv })).toHaveLength(2);
  });

  it('后一处的受害者阵营只在更早的遭遇里出现过（已合并的整场战斗里有）→ 连', () => {
    const early = [
      kill(0, { a: 11, ch: 111 }, gang, { solarSystemID: 1 }),
      kill(1, { a: 13, ch: 131 }, crew(11, 111, 3), { solarSystemID: 1 }),
      kill(2, { a: 11, ch: 112 }, gang, { solarSystemID: 1 }),
    ];
    const second = [
      kill(4, { a: 12, ch: 121 }, gang, { solarSystemID: 1 }),
      kill(5, { a: 12, ch: 122 }, gang, { solarSystemID: 1 }),
    ];
    const chase = (victim: number) => [
      kill(9, { a: victim, ch: 111 }, gang, { solarSystemID: 2 }),
      kill(10, { a: victim, ch: 112 }, gang, { solarSystemID: 2 }),
    ];
    const run = (victim: number) =>
      mergeBattles(engagementsIn([...early, ...second, ...chase(victim)]), gate, {
        env: plainEnv,
      });
    expect(run(11)).toHaveLength(1);
    expect(run(77)).toHaveLength(2);
  });
});

describe('孤立单封击杀进入战斗层（B0a）', () => {
  const gang = crew(9, 901, 4);
  const main = [
    kill(0, { a: 1, ch: 101 }, gang),
    kill(1, { a: 1, ch: 102 }, gang),
    kill(2, { a: 1, ch: 103 }, gang),
  ];

  it('孤立单封和大战共同角色 3 人、重合 1.0 → 并入战斗', () => {
    const lone = kill(14, { a: 1, ch: 104 }, crew(9, 901, 3));
    const { engagements, isolated } = clusterEngagements([...main, lone]);
    expect(isolated.map((k) => k.killmailID)).toContain(lone.killmailID);
    const battles = mergeBattles(engagements, topology(), { env: plainEnv }, isolated);
    expect(battles).toHaveLength(1);
    expect(battles[0]!.kills.map((k) => k.killmailID)).toContain(lone.killmailID);
    expect(leftoverIsolated(isolated, battles)).toHaveLength(0);
  });

  it('只有一封、不和任何节点相连 → 留在 isolated', () => {
    const lone = kill(100, { a: 5, ch: 501 }, crew(8, 801, 2));
    const { engagements, isolated } = clusterEngagements([...main, lone]);
    const battles = mergeBattles(engagements, topology(), { env: plainEnv }, isolated);
    expect(battles).toHaveLength(1);
    expect(leftoverIsolated(isolated, battles).map((k) => k.killmailID)).toEqual([lone.killmailID]);
  });
});

describe('打到一半被 3 小时上限切断（B2c）', () => {
  /** 一个遭遇：首尾两封击杀相隔很久，攻击者是 base 起的 shared + extra 个人 */
  const engagement = (first: number, last: number, attackers: ReturnType<typeof crew>) =>
    engagementOf([
      kill(first, { a: 2, ch: 100 + first }, attackers),
      kill(last, { a: 2, ch: 100 + last }, attackers),
    ]);
  const merged = (a: ReturnType<typeof engagementOf>, b: ReturnType<typeof engagementOf>) =>
    mergeBattles([a, b], topology(), { env: plainEnv, maxSpanMs: 3 * 3_600_000 }).length;
  const crewA = crew(1, 1, 10);

  it('合并后跨度 4 小时、间隔 5 分钟、重合 0.6、相似度 0.9 → 合并', () => {
    expect(merged(engagement(0, 235, crewA), engagement(240, 241, crewA.slice(0, 6)))).toBe(1);
  });

  it('间隔 15 分钟 → 不合并', () => {
    expect(merged(engagement(0, 225, crewA), engagement(240, 241, crewA.slice(0, 6)))).toBe(2);
  });

  it('相似度 0.7 → 不合并', () => {
    const mixed = [...crewA.slice(0, 6), ...crew(3, 201, 10)];
    expect(merged(engagement(0, 235, crewA), engagement(240, 241, mixed))).toBe(2);
  });

  it('跨度 6.5 小时 → 不合并', () => {
    expect(merged(engagement(0, 385, crewA), engagement(390, 391, crewA.slice(0, 6)))).toBe(2);
  });
});

describe('同两方回场连接（A）', () => {
  const STRUCTURE = 35_832;
  const env = {
    ...plainEnv,
    structureTypeIDs: new Set([STRUCTURE]),
    nonPilotTypeIDs: new Set([STRUCTURE]),
  };
  /** 一个回合：`x`、`y` 是两边的角色，互相各打掉一艘 */
  const round = (minute: number, system: number, x: number[], y: number[]) => {
    const who = (a: number, ids: number[]) => ids.map((ch) => ({ a, ch }));
    return [
      kill(minute, { a: 2, ch: y[0]! }, who(1, x), { solarSystemID: system }),
      kill(minute + 1, { a: 1, ch: x[0]! }, who(2, y), { solarSystemID: system }),
    ];
  };
  const X = range(100, 10);
  const Y = range(200, 10);
  const battles = (kills: ReturnType<typeof round>) =>
    mergeBattles(clusterEngagements(kills, { minKills: 1 }).engagements, topology(), { env });
  const returns = (kills: ReturnType<typeof round>) =>
    battles(kills)
      .flatMap((battle) => battle.links ?? [])
      .filter((link) => link.kind === 'same-sides-return').length;
  const back = (ids: number[], count: number, fresh: number) => [
    ...ids.slice(0, count),
    ...range(fresh, ids.length - count),
  ];

  it('45 分钟后在很远的星系再打，两边各回来 4 人 → 一场', () => {
    const kills = [...round(0, 1, X, Y), ...round(46, 2, back(X, 4, 300), back(Y, 4, 400))];
    expect(battles(kills)).toHaveLength(1);
    expect(returns(kills)).toBe(1);
  });

  it('隔 61 分钟 → 两场', () => {
    const kills = [...round(0, 1, X, Y), ...round(62, 2, back(X, 4, 300), back(Y, 4, 400))];
    expect(battles(kills)).toHaveLength(2);
  });

  it('一边全换了新人 → 两场', () => {
    const kills = [...round(0, 1, X, Y), ...round(46, 2, back(X, 4, 300), range(400, 10))];
    expect(battles(kills)).toHaveLength(2);
  });

  it('一边 10 人只回来 1 人 → 两场', () => {
    const kills = [...round(0, 1, X, Y), ...round(46, 2, back(X, 4, 300), back(Y, 1, 400))];
    expect(battles(kills)).toHaveLength(2);
  });

  it('回来 3 人但只占新一段 40 人的不到 1/4 → 两场', () => {
    const many = range(100, 40);
    const kills = [...round(0, 1, many, Y), ...round(46, 2, back(many, 3, 500), back(Y, 4, 400))];
    expect(battles(kills)).toHaveLength(2);
  });

  it('第二回合对面只有建筑被打 → 不连', () => {
    const kills = [
      ...round(0, 1, X, Y),
      kill(
        46,
        { a: 2, ship: STRUCTURE },
        X.map((ch) => ({ a: 1, ch })),
        { solarSystemID: 2 },
      ),
      kill(
        47,
        { a: 2, ship: STRUCTURE },
        X.map((ch) => ({ a: 1, ch })),
        { solarSystemID: 2 },
      ),
    ];
    expect(returns(kills)).toBe(0);
  });

  it('合并后超过 3 小时 → 不连', () => {
    const long = range(0, 12).flatMap((n) => round(n * 14, 1, X, Y));
    const kills = [...long, ...round(200, 2, X, Y)];
    expect(returns(kills)).toBe(0);
  });

  it('纯 NPC 的击杀不参与', () => {
    const rats = [46, 47].map((minute) =>
      kill(minute, { a: 1, ch: 100 }, [{}], {
        solarSystemID: 2,
        zkb: { totalValue: 1, points: 1, npc: true, solo: false, awox: false, labels: [] },
      }),
    );
    expect(returns([...round(0, 1, X, Y), ...rats])).toBe(0);
  });

  it('三个回合先后回场 → 一场三段', () => {
    const kills = [...round(0, 1, X, Y), ...round(53, 2, X, Y), ...round(78, 3, X, Y)];
    expect(battles(kills)).toHaveLength(1);
    expect(returns(kills)).toBe(2);
  });
});
