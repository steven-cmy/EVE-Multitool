import { describe, expect, it } from 'vitest';
import { relatedKillIds } from '../related';
import type { BattleKill } from '../types';

let nextId = 1;
/** 联盟 victim 的受害者被联盟 attackers 的攻击者击杀 */
const kill = (victim: number, attackers: number[], system = 1): BattleKill => ({
  killmailID: nextId++,
  hash: 'h',
  time: new Date(Date.UTC(2026, 11, 1, 18, nextId)).toISOString(),
  solarSystemID: system,
  victim: { allianceID: victim, characterID: 1000 + nextId, shipTypeID: 587, damageTaken: 1 },
  attackers: attackers.map((alliance, i) => ({
    allianceID: alliance,
    characterID: 5000 + nextId * 10 + i,
    shipTypeID: 588,
    damageDone: 1,
    finalBlow: i === 0,
  })),
  iskValue: 1,
});

describe('relatedKillIds', () => {
  it('只收源击杀那两拨对上的交火：我方打路人、别人的混战都不算', () => {
    const source = kill(1, [2, 3]);
    const sameFight = kill(2, [1]); // 两拨反过来也算
    const later = kill(1, [2]);
    const farming = kill(9, [2, 3]); // 路人只作为受害者出现
    const others = [kill(5, [6]), kill(6, [5])]; // 无关的两拨
    const all = [source, sameFight, later, farming, ...others];
    const related = relatedKillIds(all, [source]);
    expect([...related].sort()).toEqual([source, sameFight, later].map((k) => k.killmailID).sort());
  });

  it('源击杀自己总在里面，哪怕阵营判断不出来', () => {
    const source = kill(1, [2]);
    expect(relatedKillIds([source], [source]).has(source.killmailID)).toBe(true);
  });
});
