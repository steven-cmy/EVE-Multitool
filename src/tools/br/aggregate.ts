import type { BattleKill, BattleReport, BattleSide } from './types';

const sideKey = (allianceID?: number, corporationID?: number): string =>
  allianceID ? `a:${allianceID}` : corporationID ? `c:${corporationID}` : 'unknown';

/** 前期准备：按 alliance 优先、否则 corporation 聚合成双方。 */
export function aggregateSides(kills: BattleKill[]): BattleSide[] {
  const sides = new Map<string, BattleSide>();

  const ensure = (key: string, allianceID?: number, corporationID?: number): BattleSide => {
    const existing = sides.get(key);
    if (existing) {
      return existing;
    }
    const side: BattleSide = {
      key,
      name: allianceID
        ? `Alliance ${allianceID}`
        : corporationID
          ? `Corp ${corporationID}`
          : 'Unknown',
      allianceID,
      corporationIDs: corporationID ? [corporationID] : [],
      kills: 0,
      losses: 0,
      iskLost: 0,
      damageDone: 0,
    };
    sides.set(key, side);
    return side;
  };

  for (const kill of kills) {
    const victim = ensure(
      sideKey(kill.victim.allianceID, kill.victim.corporationID),
      kill.victim.allianceID,
      kill.victim.corporationID,
    );
    victim.losses += 1;
    victim.iskLost += kill.iskValue;

    const attackerGroups = new Map<
      string,
      { allianceID?: number; corporationID?: number; damage: number }
    >();
    for (const attacker of kill.attackers) {
      const key = sideKey(attacker.allianceID, attacker.corporationID);
      const group = attackerGroups.get(key) ?? {
        allianceID: attacker.allianceID,
        corporationID: attacker.corporationID,
        damage: 0,
      };
      group.damage += attacker.damageDone;
      attackerGroups.set(key, group);
    }
    for (const [key, group] of attackerGroups) {
      const attacker = ensure(key, group.allianceID, group.corporationID);
      attacker.kills += 1;
      attacker.damageDone += group.damage;
    }
  }

  return [...sides.values()];
}

export function buildBattleReport(id: string, name: string, kills: BattleKill[]): BattleReport {
  return {
    id,
    name,
    kills,
    sides: aggregateSides(kills),
  };
}
