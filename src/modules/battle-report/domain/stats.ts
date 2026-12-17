import { isSidelessInternal, isSidelessKill } from './engagement';
import { isEstimated } from './killValue';
import { OTHER_SIDE, attackerPartyKey, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/** 胶囊：损失单独计，不算进"损失舰船" */
export const CAPSULE_TYPE_IDS: ReadonlySet<number> = new Set([670, 33328]);

export interface ShipUsage {
  /** 出场的角色数（按角色去重） */
  flown: number;
  lost: number;
}

export interface SideStats {
  sideId: string;
  /** 该拨参与击毁的击杀数 */
  kills: number;
  /** 该拨受害者的击杀数 */
  losses: number;
  /** 击毁价值：zKill 价值按各拨伤害占比分摊 */
  iskKilled: number;
  iskLost: number;
  /** 上面两个合计里有按舰体均价估的 */
  killedEstimated?: boolean;
  lostEstimated?: boolean;
  /** 击毁/(击毁+损失)；两者都是 0 时为 null */
  efficiency: number | null;
  /** 攻击者所得的 zKill 点数（按伤害占比分摊） */
  pointsEarned: number;
  /** 己方损失给对方带去的点数 */
  pointsLost: number;
  /** 参战角色（攻击者与受害者，去重） */
  pilots: number;
  damageDone: number;
  shipsLost: number;
  capsulesLost: number;
  /** 舰船类型 → 出场与损失；没有角色 ID 的攻击者（建筑、NPC）不计 */
  ships: Map<number, ShipUsage>;
}

const emptyStats = (sideId: string): SideStats => ({
  sideId,
  kills: 0,
  losses: 0,
  iskKilled: 0,
  iskLost: 0,
  efficiency: null,
  pointsEarned: 0,
  pointsLost: 0,
  pilots: 0,
  damageDone: 0,
  shipsLost: 0,
  capsulesLost: 0,
  ships: new Map(),
});

/**
 * 按归属表（联盟/军团 → 拨）统计每拨的 ISK、点数、船只、效率。
 * ISK 与点数以 zKill 的 `zkb` 为准；没有 zkb 时用击杀的 `iskValue`，点数记 0。
 * 一封击杀由多拨共同击毁时，价值与点数按各拨伤害占比分摊；
 * 受害者自己一拨的攻击者（蓝加蓝）不分到。
 */
export function computeSideStats(
  allKills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): Map<string, SideStats> {
  const stats = new Map<string, SideStats>();
  const get = (sideId: string) => {
    let entry = stats.get(sideId);
    if (!entry) {
      entry = emptyStats(sideId);
      stats.set(sideId, entry);
    }
    return entry;
  };
  const sideOf = (ids: { allianceID?: number; corporationID?: number }) => {
    const party = partyKeyOf(ids);
    return party ? (assignment.get(party) ?? OTHER_SIDE) : undefined;
  };

  const pilots = new Map<string, Set<number>>();
  const fielded = new Map<string, Map<number, Set<number>>>(); // 拨 → 舰船 → 角色
  const addPilot = (
    sideId: string,
    characterID: number | undefined,
    shipTypeID: number | undefined,
  ) => {
    if (!characterID) {
      return;
    }
    const set = pilots.get(sideId) ?? new Set<number>();
    set.add(characterID);
    pilots.set(sideId, set);
    if (shipTypeID) {
      const byShip = fielded.get(sideId) ?? new Map<number, Set<number>>();
      const chars = byShip.get(shipTypeID) ?? new Set<number>();
      chars.add(characterID);
      byShip.set(shipTypeID, chars);
      fielded.set(sideId, byShip);
    }
  };

  for (const kill of allKills) {
    // 内部击杀只记受害方的损失；其他带 awox 标记的整封不计
    const internal = isSidelessInternal(kill);
    if (!internal && isSidelessKill(kill)) {
      continue;
    }
    const value = kill.zkb?.totalValue ?? kill.iskValue;
    const points = kill.zkb?.points ?? 0;
    const victimSide = sideOf(kill.victim);

    if (victimSide) {
      const victim = get(victimSide);
      victim.losses += 1;
      victim.iskLost += value;
      if (isEstimated(kill)) victim.lostEstimated = true;
      if (!internal) victim.pointsLost += points;
      if (CAPSULE_TYPE_IDS.has(kill.victim.shipTypeID)) {
        victim.capsulesLost += 1;
      } else {
        victim.shipsLost += 1;
      }
      const usage = victim.ships.get(kill.victim.shipTypeID) ?? { flown: 0, lost: 0 };
      usage.lost += 1;
      victim.ships.set(kill.victim.shipTypeID, usage);
      addPilot(victimSide, kill.victim.characterID, kill.victim.shipTypeID);
    }

    if (internal) continue;

    const damageBySide = new Map<string, number>();
    const headBySide = new Map<string, number>();
    for (const attacker of kill.attackers) {
      const party = attackerPartyKey(kill, attacker);
      const side = party ? (assignment.get(party) ?? OTHER_SIDE) : undefined;
      if (!side) {
        continue;
      }
      get(side).damageDone += attacker.damageDone;
      addPilot(side, attacker.characterID, attacker.shipTypeID);
      if (side === victimSide) {
        continue;
      }
      damageBySide.set(side, (damageBySide.get(side) ?? 0) + attacker.damageDone);
      headBySide.set(side, (headBySide.get(side) ?? 0) + 1);
    }

    const totalDamage = [...damageBySide.values()].reduce((sum, v) => sum + v, 0);
    const totalHeads = [...headBySide.values()].reduce((sum, v) => sum + v, 0);
    for (const [side, damage] of damageBySide) {
      const share =
        totalDamage > 0 ? damage / totalDamage : (headBySide.get(side) ?? 0) / (totalHeads || 1);
      const entry = get(side);
      entry.kills += 1;
      entry.iskKilled += value * share;
      if (isEstimated(kill)) entry.killedEstimated = true;
      entry.pointsEarned += points * share;
    }
  }

  for (const [sideId, entry] of stats) {
    entry.pilots = pilots.get(sideId)?.size ?? 0;
    for (const [shipTypeID, chars] of fielded.get(sideId) ?? []) {
      const usage = entry.ships.get(shipTypeID) ?? { flown: 0, lost: 0 };
      usage.flown = chars.size;
      entry.ships.set(shipTypeID, usage);
    }
    const total = entry.iskKilled + entry.iskLost;
    entry.efficiency = total > 0 ? entry.iskKilled / total : null;
  }
  return stats;
}
