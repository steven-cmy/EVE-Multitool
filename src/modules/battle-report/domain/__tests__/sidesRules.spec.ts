import { describe, expect, it } from 'vitest';
import { clusterSides, mainFactions, partyKeyOf } from '../sides';
import { crew, kill, range, wormholeEnv, plainEnv } from './helpers';

/** B2d：分阵营 */

describe('partyKeyOf', () => {
  it('NPC 军团按角色算，民兵军团和玩家军团按军团算', () => {
    expect(partyKeyOf({ allianceID: 5, corporationID: 1_000_002, characterID: 9 })).toBe('a:5');
    expect(partyKeyOf({ corporationID: 1_000_002, characterID: 9 })).toBe('p:9');
    expect(partyKeyOf({ corporationID: 1_000_002 })).toBeUndefined();
    expect(partyKeyOf({ corporationID: 1_000_180, characterID: 9 })).toBe('c:1000180');
    expect(partyKeyOf({ corporationID: 98_000_001, characterID: 9 })).toBe('c:98000001');
  });
});

describe('只当过受害者的一方', () => {
  it('没有同框证据的两方各自单独一方', () => {
    const kills = [
      kill(0, { a: 1, ch: 101 }, crew(9, 901, 3)),
      kill(1, { a: 2, ch: 201 }, crew(9, 901, 3)),
      kill(2, { a: 3, ch: 301 }, crew(9, 901, 3)),
    ];
    const { assignment } = clusterSides(kills, { minShare: 0 });
    const sides = new Set(['a:1', 'a:2', 'a:3', 'a:9'].map((party) => assignment.get(party)));
    expect(sides.size).toBe(4);
  });
});

describe('虫洞驻地', () => {
  const WH = 31_000_001;
  const gang = crew(9, 901, 2);
  const kills = (system: number, withPod = false) =>
    [
      kill(0, { a: 5, ch: 501, ship: 35_832 }, gang),
      kill(10, { c: 98_000_007, ch: 701 }, [gang[0]!]),
      ...(withPod ? [kill(11, { c: 98_000_007, ch: 702, ship: 670 }, [gang[0]!])] : []),
    ].map((k) => ({ ...k, solarSystemID: system }));

  it('建筑被打，60 分钟内被同一批人打掉的受害方并进驻地方', () => {
    const { assignment } = clusterSides(kills(WH), { minShare: 0, env: wormholeEnv });
    expect(assignment.get('c:98000007')).toBe(assignment.get('a:5'));
    expect(assignment.get('a:9')).not.toBe(assignment.get('a:5'));
  });

  it('有人丢了逃生舱 → 不并', () => {
    const { assignment } = clusterSides(kills(WH, true), { minShare: 0, env: wormholeEnv });
    expect(assignment.get('c:98000007')).not.toBe(assignment.get('a:5'));
  });

  it('虫洞外同样的数据 → 不并', () => {
    const { assignment } = clusterSides(kills(30_000_144), {
      minShare: 0,
      env: { ...wormholeEnv, isResidentialWormhole: () => false },
    });
    expect(assignment.get('c:98000007')).not.toBe(assignment.get('a:5'));
  });

  it('隔了 61 分钟的损失 → 不并', () => {
    const late = kills(WH).map((k, index) =>
      index === 1 ? { ...k, time: new Date(Date.parse(k.time) + 51 * 60_000).toISOString() } : k,
    );
    const { assignment } = clusterSides(late, { minShare: 0, env: wormholeEnv });
    expect(assignment.get('c:98000007')).not.toBe(assignment.get('a:5'));
  });
});

describe('NPC 军团和「其他」的门槛', () => {
  it('NPC 军团里的两个角色，一个当攻击者、一个当受害者 → 分在两方', () => {
    const kills = [
      kill(0, { a: 3, ch: 31 }, [
        { c: 1_000_167, ch: 11 },
        { a: 9, ch: 91 },
      ]),
      kill(1, { c: 1_000_167, ch: 12 }, [{ a: 3, ch: 32 }]),
    ];
    const { assignment } = clusterSides(kills, { minShare: 0 });
    expect(assignment.get('p:11')).toBeDefined();
    expect(assignment.get('p:12')).toBeDefined();
    expect(assignment.get('p:11')).not.toBe(assignment.get('p:12'));
  });

  it('攻击方只有 3 个角色但打了全部击杀，另一边 60 个角色 → 攻击方仍单独显示，不进「其他」', () => {
    const victims = range(0, 60).map((i) => kill(i, { a: 2, ch: 1000 + i }, crew(1, 1, 3)));
    const { sides, other, assignment } = clusterSides(victims, { env: plainEnv });
    expect(other).not.toContain('a:1');
    expect(assignment.get('a:1')).toMatch(/^side-/);
    expect(sides.length).toBeGreaterThanOrEqual(2);
  });

  it('人数很少的参与方也要出现在某一边，不进「其他」', () => {
    const main = range(0, 60).map((i) => kill(i, { a: 2, ch: 1000 + i }, crew(1, 1, 3)));
    const stray = kill(70, { a: 7, ch: 7001 }, [{ a: 8, ch: 8001 }]);
    const { other, assignment } = clusterSides(
      [
        ...main,
        ...range(0, 40).map((i) => kill(100 + i, { a: 2, ch: 2000 + i }, crew(1, 1, 3))),
        stray,
      ],
      {
        env: plainEnv,
      },
    );
    expect(other).toEqual([]);
    expect(assignment.get('a:7')).toBeDefined();
    expect(assignment.get('a:8')).toBeDefined();
  });
});

describe('主民兵身份', () => {
  const as = (alliance: number, factionID?: number) => ({
    allianceID: alliance,
    characterID: alliance * 10,
    shipTypeID: 588,
    damageDone: 1,
    finalBlow: false,
    factionID,
  });
  const factionsOf = (...ids: (number | undefined)[]) =>
    mainFactions(
      ids.map((id, index) => ({ ...kill(index, { a: 9, ch: 901 }, []), attackers: [as(1, id)] })),
    ).get('a:1');

  it('取出场最多的民兵势力', () => {
    expect(factionsOf(500_002, 500_002, 500_011)).toBe(500_002);
  });

  it('两个势力并列，或不带民兵身份的出场更多时没有势力', () => {
    expect(factionsOf(500_002, 500_011)).toBeUndefined();
    expect(factionsOf(500_002, undefined, undefined)).toBeUndefined();
    expect(factionsOf(500_002, undefined)).toBe(500_002);
  });
});

describe('只挨打的同势力组织', () => {
  const victim = (alliance: number, minute: number, by: number) => {
    const base = kill(minute, { a: alliance, ch: alliance * 10 }, crew(by, by * 100, 3));
    return { ...base, victim: { ...base.victim, factionID: 500_001 } };
  };

  it('被同一拨打掉的合成一方，被不同拨打掉的各自成方', () => {
    const same = clusterSides([victim(1, 0, 9), victim(2, 1, 9)]).assignment;
    expect(same.get('a:1')).toBe(same.get('a:2'));
    const apart = clusterSides([victim(1, 0, 9), victim(2, 1, 8)]).assignment;
    expect(apart.get('a:1')).not.toBe(apart.get('a:2'));
  });
});
