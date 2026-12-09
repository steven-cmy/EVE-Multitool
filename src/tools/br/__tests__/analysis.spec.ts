import { describe, expect, it } from 'vitest';
import { clusterEngagements, findEngagement } from '../engagement';
import { normalizeKills } from '../normalize';
import { clusterSides, moveParty, OTHER_SIDE } from '../sides';
import { computeSideStats } from '../stats';
import type { BattleKillmail } from '../types';

const T0 = Date.parse('2026-12-01T18:00:00Z');
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

let nextId = 1;

interface Who {
  a?: number;
  c?: number;
  ch?: number;
  ship?: number;
}

const kill = (
  minutes: number,
  victim: Who,
  attackers: (Who & { dmg?: number })[],
  extra: Partial<BattleKillmail> = {},
  value = 100,
  points = 2,
): BattleKillmail => ({
  killmailID: nextId++,
  hash: 'h',
  time: at(minutes),
  solarSystemID: 1,
  position: { x: 0, y: 0, z: 0 },
  zkb: { totalValue: value, points, npc: false, solo: false, awox: false, labels: [] },
  victim: {
    allianceID: victim.a,
    corporationID: victim.c,
    characterID: victim.ch,
    shipTypeID: victim.ship ?? 587,
    damageTaken: 100,
  },
  attackers: attackers.map((attacker, index) => ({
    allianceID: attacker.a,
    corporationID: attacker.c,
    characterID: attacker.ch,
    shipTypeID: attacker.ship ?? 588,
    damageDone: attacker.dmg ?? 50,
    finalBlow: index === 0,
  })),
  ...extra,
});

describe('clusterEngagements', () => {
  const near = (x: number) => ({ position: { x, y: 0, z: 0 } });

  it('同星系、时间接近、位置接近的击杀成一次遭遇', () => {
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }], near(0)),
      kill(2, { a: 1, ch: 12 }, [{ a: 2, ch: 22 }], near(30_000_000)),
      kill(4, { a: 1, ch: 13 }, [{ a: 2, ch: 21 }], near(60_000_000)),
    ]);
    const { engagements, isolated } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(3);
    expect(isolated).toHaveLength(0);
    expect(findEngagement(engagements, kills[1]!.killmailID)).toBe(engagements[0]);
  });

  it('位置相距很远（星系内另一处）不并入', () => {
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }], near(0)),
      kill(1, { a: 1, ch: 12 }, [{ a: 2, ch: 22 }], near(10_000_000)),
      kill(2, { a: 3, ch: 31 }, [{ a: 4, ch: 41 }], near(5_000_000_000)),
      kill(3, { a: 3, ch: 32 }, [{ a: 4, ch: 42 }], near(5_010_000_000)),
    ]);
    const { engagements } = clusterEngagements(kills);
    expect(engagements).toHaveLength(2);
  });

  it('间隔超过上限就拆开；5~10 分钟要有共同参战者才连', () => {
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }]),
      kill(7, { a: 1, ch: 12 }, [{ a: 2, ch: 21 }]), // 共同参战者 21，接上
      kill(30, { a: 5, ch: 51 }, [{ a: 6, ch: 61 }]),
      kill(37, { a: 7, ch: 71 }, [{ a: 8, ch: 81 }]), // 没有共同参战者，不接
    ]);
    const { engagements, isolated } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(engagements[0]!.kills).toHaveLength(2);
    expect(isolated).toHaveLength(2);
  });

  it('不同星系不并入，NPC 击杀被排除', () => {
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }]),
      kill(1, { a: 1, ch: 12 }, [{ a: 2, ch: 22 }], { solarSystemID: 2 }),
      kill(2, { a: 1, ch: 13 }, [{ a: 2, ch: 23 }], {
        zkb: { totalValue: 1, points: 1, npc: true, solo: false, awox: false, labels: [] },
      }),
    ]);
    const { engagements, isolated } = clusterEngagements(kills);
    expect(engagements).toHaveLength(0);
    expect(isolated).toHaveLength(2);
  });

  it('缺坐标时靠共同参战者判断', () => {
    const noPosition = { position: undefined };
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }], noPosition),
      kill(2, { a: 1, ch: 12 }, [{ a: 2, ch: 21 }], noPosition),
      kill(3, { a: 9, ch: 91 }, [{ a: 8, ch: 81 }], noPosition),
    ]);
    const { engagements, isolated } = clusterEngagements(kills);
    expect(engagements).toHaveLength(1);
    expect(isolated).toHaveLength(1);
  });
});

/** 联盟 1、2 对打联盟 3，联盟 9 是被 3 打死的路人 */
const twoSided = () =>
  normalizeKills([
    kill(0, { a: 3, ch: 31, ship: 100 }, [
      { a: 1, ch: 11, dmg: 70 },
      { a: 2, ch: 21, dmg: 30 },
    ]),
    kill(1, { a: 3, ch: 32, ship: 100 }, [
      { a: 1, ch: 12, dmg: 60 },
      { a: 2, ch: 22, dmg: 40 },
    ]),
    kill(
      2,
      { a: 3, ch: 33, ship: 670 },
      [
        { a: 1, ch: 11 },
        { a: 2, ch: 21 },
      ],
      {},
      10,
    ),
    kill(3, { a: 1, ch: 13, ship: 200 }, [{ a: 3, ch: 34 }], {}, 500, 5),
    kill(
      4,
      { a: 2, ch: 23, ship: 200 },
      [
        { a: 3, ch: 35 },
        { a: 3, ch: 36 },
      ],
      {},
      300,
      4,
    ),
    kill(5, { a: 3, ch: 37, ship: 100 }, [
      { a: 1, ch: 14 },
      { a: 2, ch: 24 },
    ]),
  ]);

describe('clusterSides', () => {
  it('同打一个敌人的联盟归同一拨，敌人是另一拨', () => {
    const { sides, assignment } = clusterSides(twoSided());
    expect(sides).toHaveLength(2);
    expect(assignment.get('a:1')).toBe(assignment.get('a:2'));
    expect(assignment.get('a:3')).not.toBe(assignment.get('a:1'));
  });

  it('只出现在受害者位置的一方归到攻击者的对立面', () => {
    const kills = [
      ...twoSided(),
      ...normalizeKills([kill(6, { a: 9, ch: 91 }, [{ a: 3, ch: 34 }])]),
    ];
    const { assignment } = clusterSides(kills);
    expect(assignment.get('a:9')).toBe(assignment.get('a:1'));
  });

  it('同时是敌人的联盟不会被一次共同出现粘成一拨', () => {
    const kills = normalizeKills([
      kill(0, { a: 3, ch: 31 }, [
        { a: 1, ch: 11 },
        { a: 2, ch: 21 },
      ]),
      kill(1, { a: 3, ch: 32 }, [
        { a: 1, ch: 12 },
        { a: 2, ch: 22 },
      ]),
      kill(2, { a: 1, ch: 13 }, [{ a: 2, ch: 23 }]),
      kill(3, { a: 1, ch: 14 }, [{ a: 2, ch: 24 }]),
      kill(4, { a: 2, ch: 25 }, [{ a: 1, ch: 15 }]),
    ]);
    const { assignment } = clusterSides(kills);
    expect(assignment.get('a:1')).not.toBe(assignment.get('a:2'));
  });

  it('只和某拨一起开过一次火、其余时间是被打的一方，归到那一拨', () => {
    // 复现 zKill 击杀 140393000：军团 9 的舰船被敌人打掉，它的太空舱后来又和联盟 1、2 一起出现在一封击杀的攻击者里
    const kills = normalizeKills([
      kill(0, { a: 3, ch: 31 }, [
        { a: 1, ch: 11 },
        { a: 2, ch: 21 },
        { a: 1, ch: 12 },
      ]),
      kill(1, { a: 3, ch: 32 }, [
        { a: 1, ch: 13 },
        { a: 2, ch: 22 },
      ]),
      kill(2, { c: 9, ch: 91 }, [{ a: 3, ch: 33 }]),
      kill(3, { a: 3, ch: 34 }, [
        { a: 1, ch: 14 },
        { a: 2, ch: 23 },
        { c: 9, ch: 91, ship: 670 },
      ]),
      kill(3, { c: 9, ch: 91, ship: 670 }, [{ a: 3, ch: 35 }]),
    ]);
    const { assignment } = clusterSides(kills);
    expect(assignment.get('c:9')).toBe(assignment.get('a:1'));
    expect(assignment.get('a:3')).not.toBe(assignment.get('a:1'));
  });

  it('同场出现的单独一方不会把两个敌对的拨粘起来', () => {
    const kills = normalizeKills([
      kill(0, { a: 1, ch: 11 }, [{ a: 2, ch: 21 }]),
      kill(1, { a: 2, ch: 22 }, [{ a: 1, ch: 12 }]),
      kill(2, { a: 1, ch: 13 }, [{ a: 2, ch: 23 }]),
      kill(3, { a: 2, ch: 24 }, [{ a: 1, ch: 14 }]),
      kill(4, { a: 5, ch: 51 }, [
        { a: 1, ch: 15 },
        { a: 2, ch: 25 },
        { a: 7, ch: 71 },
      ]),
    ]);
    const { assignment } = clusterSides(kills);
    expect(assignment.get('a:1')).not.toBe(assignment.get('a:2'));
  });

  it('参战者太少的拨并入其他', () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      kill(index % 5, { a: 3, ch: 1000 + index }, [{ a: 1, ch: 2000 + index }]),
    );
    const tiny = kill(1, { a: 3, ch: 5000 }, [{ a: 7, ch: 7000 }]);
    const { assignment, other } = clusterSides(normalizeKills([...many, tiny]), { minShare: 0.1 });
    expect(assignment.get('a:7')).toBe(OTHER_SIDE);
    expect(other).toContain('a:7');
  });

  it('可手动把一方挪到另一拨', () => {
    const { assignment } = clusterSides(twoSided());
    const moved = moveParty(assignment, 'a:2', OTHER_SIDE);
    expect(moved.get('a:2')).toBe(OTHER_SIDE);
    expect(assignment.get('a:2')).not.toBe(OTHER_SIDE);
  });
});

describe('computeSideStats', () => {
  const kills = twoSided();
  const { assignment } = clusterSides(kills);
  const stats = computeSideStats(kills, assignment);
  const ours = stats.get(assignment.get('a:1')!)!;
  const theirs = stats.get(assignment.get('a:3')!)!;

  it('ISK 与点数按伤害占比分摊，效率 = 击毁/(击毁+损失)', () => {
    // 我方击毁：击杀 0、1、2、5（价值 100/100/10/100）全部由我方打出
    expect(ours.iskKilled).toBeCloseTo(310);
    expect(ours.iskLost).toBeCloseTo(800);
    expect(ours.efficiency).toBeCloseTo(310 / 1110);
    expect(theirs.iskKilled).toBeCloseTo(800);
    expect(theirs.efficiency).toBeCloseTo(800 / 1110);
    expect(ours.pointsEarned).toBeCloseTo(2 + 2 + 2 + 2);
    expect(ours.pointsLost).toBeCloseTo(9);
  });

  it('击杀、损失、胶囊与船只统计', () => {
    expect(ours.kills).toBe(4);
    expect(ours.losses).toBe(2);
    expect(theirs.losses).toBe(4);
    expect(theirs.capsulesLost).toBe(1);
    expect(theirs.shipsLost).toBe(3);
    expect(theirs.ships.get(100)).toEqual({ flown: 3, lost: 3 });
    expect(ours.ships.get(200)?.lost).toBe(2);
    expect(ours.pilots).toBe(8);
    expect(ours.damageDone).toBeGreaterThan(0);
  });

  it('多拨共同击毁时价值按各拨伤害占比分摊', () => {
    const solo = normalizeKills([
      kill(0, { a: 3, ch: 31 }, [
        { a: 1, ch: 11, dmg: 75 },
        { a: 2, ch: 21, dmg: 25 },
      ]),
    ]);
    const split = computeSideStats(
      solo,
      new Map([
        ['a:1', 'x'],
        ['a:2', 'y'],
        ['a:3', 'z'],
      ]),
    );
    expect(split.get('x')!.iskKilled).toBeCloseTo(75);
    expect(split.get('y')!.iskKilled).toBeCloseTo(25);
    expect(split.get('z')!.iskLost).toBeCloseTo(100);
  });

  it('蓝加蓝：受害者自己一拨的攻击者不分到价值', () => {
    const friendly = normalizeKills([
      kill(0, { a: 3, ch: 31 }, [
        { a: 3, ch: 32, dmg: 50 },
        { a: 1, ch: 11, dmg: 50 },
      ]),
    ]);
    const result = computeSideStats(
      friendly,
      new Map([
        ['a:1', 'x'],
        ['a:3', 'z'],
      ]),
    );
    expect(result.get('x')!.iskKilled).toBeCloseTo(100);
    expect(result.get('z')!.iskKilled).toBe(0);
  });

  it('没有 zkb 时用击杀的 iskValue', () => {
    const esiOnly = normalizeKills(
      [kill(0, { a: 3, ch: 31 }, [{ a: 1, ch: 11 }], { zkb: undefined })],
      () => 42,
    );
    const result = computeSideStats(
      esiOnly,
      new Map([
        ['a:1', 'x'],
        ['a:3', 'z'],
      ]),
    );
    expect(result.get('x')!.iskKilled).toBeCloseTo(42);
    expect(result.get('x')!.pointsEarned).toBe(0);
  });
});
