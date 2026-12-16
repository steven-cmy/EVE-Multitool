import { afterEach, describe, expect, it } from 'vitest';
import { battleEnv } from '../env';
import { closeBattle, closeOverPairs, significantAttackers } from '../related';
import type { BattleKill } from '../types';

let nextId = 1;
/** 联盟 victim 的受害者被联盟 attackers 的攻击者击杀；system/minute 决定属于哪一处交火 */
const kill = (
  victim: number,
  attackers: number[],
  minute: number,
  system = 1,
  who = 0,
): BattleKill => {
  const id = nextId++;
  return {
    killmailID: id,
    hash: 'h',
    time: new Date(Date.UTC(2026, 11, 1, 18, minute)).toISOString(),
    solarSystemID: system,
    victim: { allianceID: victim, characterID: 1000 + id + who, shipTypeID: 587, damageTaken: 1 },
    attackers: attackers.map((alliance, i) => ({
      allianceID: alliance,
      characterID: 5000 + id * 10 + i,
      shipTypeID: 588,
      damageDone: 100,
      finalBlow: i === 0,
    })),
    position: { x: 0, y: 0, z: 0 },
    iskValue: 1,
    zkb: { totalValue: 1, points: 1, npc: false, solo: false, awox: false, labels: [] },
  };
};

const ids = (members: Map<number, BattleKill>) => [...members.keys()].sort((a, b) => a - b);

describe('significantAttackers', () => {
  it('只由这封击杀自己决定：伤害占一成以上的联盟，加上最后一击', () => {
    const k = kill(1, [2, 2, 3], 0);
    k.attackers[2]!.damageDone = 5;
    k.attackers[2]!.finalBlow = false;
    expect([...significantAttackers(k)].sort()).toEqual(['a:2']);
    k.attackers[2]!.finalBlow = true;
    expect([...significantAttackers(k)].sort()).toEqual(['a:2', 'a:3']);
  });
});

describe('closeOverPairs / closeBattle', () => {
  // 1 与 2 在打；3 和 2 一起出手（盟友）；9 是路人，只被 2 打过
  const fight = [
    kill(1, [2], 0),
    kill(2, [1], 3),
    kill(1, [2, 3], 5),
    kill(3, [1], 7, 2), // 3 属于 2 那边：另一个星系里 1 打 3 也是同一场对抗
    kill(2, [1], 40, 2),
  ];
  const bystanders = [kill(9, [2], 20, 5), kill(9, [1], 22, 5), kill(5, [6], 8, 1)];
  const pool = [...fight, ...bystanders];

  it('收下两边的对抗，不收路人和无关的混战', () => {
    const members = closeOverPairs(pool, [fight[0]!]);
    expect(ids(members)).toEqual(ids(new Map(fight.map((k) => [k.killmailID, k]))));
  });

  it('不变性：结果里的任何一封再当源击杀（或追加为源击杀），结果都不变', () => {
    const base = ids(closeBattle(pool, [fight[0]!]));
    for (const id of base) {
      const k = pool.find((x) => x.killmailID === id)!;
      expect(ids(closeBattle(pool, [k]))).toEqual(base);
      expect(ids(closeBattle(pool, [fight[0]!, k]))).toEqual(base);
    }
  });

  it('同一处交火里顺手打掉的路人也属于这场战斗，并且它也满足不变性', () => {
    const scout = kill(7, [2], 0, 1); // 和第一封同一处、同一分钟，受害者是路人
    const withScout = [...pool, scout];
    const base = ids(closeBattle(withScout, [fight[0]!]));
    expect(base).toContain(scout.killmailID);
    for (const id of base) {
      const k = withScout.find((x) => x.killmailID === id)!;
      expect(ids(closeBattle(withScout, [fight[0]!, k]))).toEqual(base);
    }
  });

  it('池子里多一封无关的击杀，不会改变战斗', () => {
    const base = ids(closeBattle(pool, [fight[0]!]));
    const extra = kill(8, [6], 4, 3);
    expect(ids(closeBattle([...pool, extra], [fight[0]!]))).toEqual(base);
  });

  it('追加另一边的路人为源击杀时，是明确的追加，结果变大', () => {
    const base = ids(closeBattle(pool, [fight[0]!]));
    const withExtra = ids(closeBattle(pool, [fight[0]!, bystanders[0]!]));
    expect(withExtra.length).toBeGreaterThan(base.length);
    expect(withExtra).toEqual(expect.arrayContaining(base));
  });
});

describe('单封入口按势力扩展', () => {
  afterEach(() => battleEnv.setFactionWarfare(undefined));

  /** 给击杀两边补上势力 */
  const militia = (k: BattleKill, victim: number, attacker: number): BattleKill => ({
    ...k,
    victim: { ...k.victim, factionID: victim },
    attackers: k.attackers.map((a) => ({ ...a, factionID: attacker })),
  });
  // 两场交火双方的联盟完全不同，只有势力相同
  const first = militia(kill(1, [2], 0), 500_002, 500_003);
  const second = militia(kill(3, [4], 30, 2), 500_003, 500_002);
  const neutral = kill(5, [6], 31, 2);

  it('敌对势力之间算同一组对立双方', () => {
    battleEnv.setFactionWarfare({ wars: [[500_002, 500_003]], militia: {} });
    expect(ids(closeBattle([first, second, neutral], [first]))).toEqual(
      ids(new Map([first, second].map((k) => [k.killmailID, k]))),
    );
  });

  it('没有敌对关系数据时还是按联盟', () => {
    expect(ids(closeBattle([first, second, neutral], [first]))).toEqual([first.killmailID]);
  });
});
