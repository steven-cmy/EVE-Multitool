import { isPvpKill } from './engagement';
import { clusterSides, OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/**
 * 哪些击杀是"源击杀那两拨人之间的交火"。
 *
 * 追击不能只看有没有共同飞行员：我方顺路打了几个路人、同星系同时间别人的混战，都会带着共同飞行员或同一个联盟。
 * 做法：对取回的全部击杀做阵营聚类，找出源击杀的两拨（受害者那拨、攻击者那拨）；
 * 一方只有"出现过攻击"才算这一拨的成员（只作为受害者出现的路人没有同盟证据，不算），源击杀里的各方除外。
 * 一封击杀只有在"受害者属于一拨、某个攻击者属于另一拨"且这两拨正是源击杀的那两拨时，才算相关。
 */
export function relatedKillIds(all: BattleKill[], source: BattleKill[]): Set<number> {
  const pvp = all.filter(isPvpKill);
  const { assignment } = clusterSides(pvp);

  const attacking = new Set<PartyKey>();
  for (const kill of pvp) {
    for (const attacker of kill.attackers) {
      const party = partyKeyOf(attacker);
      if (party) attacking.add(party);
    }
  }
  const inSource = new Set<PartyKey>();
  for (const kill of source) {
    for (const who of [kill.victim, ...kill.attackers]) {
      const party = partyKeyOf(who);
      if (party) inSource.add(party);
    }
  }
  const sideOf = (who: { allianceID?: number; corporationID?: number }): string | undefined => {
    const party = partyKeyOf(who);
    if (!party || !(attacking.has(party) || inSource.has(party))) return undefined;
    const side = assignment.get(party);
    return side && side !== OTHER_SIDE ? side : undefined;
  };

  // 源击杀的两拨：受害者那拨，和攻击它的最多的另一拨
  const votes = new Map<string, number>();
  let victimSide: string | undefined;
  for (const kill of source) {
    victimSide ??= sideOf(kill.victim);
    for (const attacker of kill.attackers) {
      const side = sideOf(attacker);
      if (side) votes.set(side, (votes.get(side) ?? 0) + 1);
    }
  }
  let attackerSide: string | undefined;
  for (const [side, count] of votes) {
    if (side !== victimSide && (attackerSide === undefined || count > votes.get(attackerSide)!)) {
      attackerSide = side;
    }
  }

  const related = new Set<number>();
  for (const kill of pvp) {
    const victim = sideOf(kill.victim);
    if (!victim) continue;
    for (const attacker of kill.attackers) {
      const side = sideOf(attacker);
      if (!side || side === victim) continue;
      const pair = new Set([victim, side]);
      if (victimSide && attackerSide ? pair.has(victimSide) && pair.has(attackerSide) : true) {
        related.add(kill.killmailID);
        break;
      }
    }
  }
  for (const kill of source) related.add(kill.killmailID);
  return related;
}
