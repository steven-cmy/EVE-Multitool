import { isPvpKill } from './engagement';
import { OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import { CAPSULE_TYPE_IDS } from './stats';
import type { BattleKill } from './types';

/** 一个飞行员在某一种舰船上的表现 */
export interface PilotShipUse {
  shipTypeID: number;
  damage: number;
  /** 开这艘船参与的击毁数 */
  kills: number;
  losses: number;
  lostValue: number;
  /** 这艘船最早被击毁的那封击杀；没死过为空 */
  lossKillID?: number;
}

/** 一个飞行员（有角色 ID 的攻击者或受害者）在本级别里的表现 */
export interface PilotRow {
  characterID: number;
  corporationID?: number;
  allianceID?: number;
  party?: PartyKey;
  /** 开过的舰船：先死的在前，没死的按在该舰上造成的伤害从多到少 */
  ships: number[];
  damage: number;
  /** 参与击毁的击杀数 */
  kills: number;
  /** 损失的击杀数（含胶囊） */
  losses: number;
  /** 损失价值：zKill 的 totalValue 之和 */
  lostValue: number;
  /** 受到的伤害（受害者的 damageTaken 之和） */
  tanked: number;
  /** 损失的舰船（不含胶囊），按时间 */
  lostShips: number[];
  /** 每种舰船各自的表现（同一人在战斗中换了多个船体时用来展开），按伤害从多到少 */
  shipUse: PilotShipUse[];
}

export interface ShipDamage {
  shipTypeID: number;
  pilots: number;
  damage: number;
  /** 占该拨伤害的比例，0–1 */
  share: number;
}

export interface PartyGroup {
  party: PartyKey;
  pilots: number;
}

export interface SideDamage {
  sideId: string;
  /** 按伤害从多到少，伤害相同时按名字无关的稳定顺序（角色 ID） */
  pilots: PilotRow[];
  ships: ShipDamage[];
  groups: PartyGroup[];
  /** 该拨所有攻击者造成的伤害（含没有角色 ID 的） */
  damage: number;
}

export const characterIdsOf = (kills: BattleKill[]): number[] => {
  const ids = new Set<number>();
  for (const kill of kills) {
    for (const who of [kill.victim, ...kill.attackers]) {
      if (who.characterID) ids.add(who.characterID);
    }
  }
  return [...ids];
};

/**
 * 按归属表整理每一拨的飞行员、舰种伤害和联盟/军团分组。
 * 只有每个攻击者的伤害总量，没有逐次伤害，所以这里都是总量与占比。
 */
export function computePilots(
  allKills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): Map<string, SideDamage> {
  const kills = allKills.filter((kill) => isPvpKill(kill) && !kill.zkb?.awox);
  const sideOf = (ids: { allianceID?: number; corporationID?: number }) => {
    const party = partyKeyOf(ids);
    return party ? (assignment.get(party) ?? OTHER_SIDE) : undefined;
  };

  interface Work extends PilotRow {
    shipDamage: Map<number, number>;
    use: Map<number, PilotShipUse>;
    diedAt: Map<number, number>;
  }
  const pilots = new Map<string, Map<number, Work>>();
  const sideDamage = new Map<string, number>();
  const shipByType = new Map<string, Map<number, { chars: Set<number>; damage: number }>>();

  const pilotOf = (
    sideId: string,
    who: { characterID?: number; corporationID?: number; allianceID?: number },
  ): Work | undefined => {
    if (!who.characterID) return undefined;
    const bySide = pilots.get(sideId) ?? new Map<number, Work>();
    pilots.set(sideId, bySide);
    let pilot = bySide.get(who.characterID);
    if (!pilot) {
      pilot = {
        characterID: who.characterID,
        corporationID: who.corporationID,
        allianceID: who.allianceID,
        party: partyKeyOf(who),
        ships: [],
        damage: 0,
        kills: 0,
        losses: 0,
        lostValue: 0,
        tanked: 0,
        lostShips: [],
        shipUse: [],
        shipDamage: new Map(),
        use: new Map(),
        diedAt: new Map(),
      };
      bySide.set(who.characterID, pilot);
    }
    return pilot;
  };

  const noteShip = (
    sideId: string,
    pilot: Work,
    shipTypeID: number | undefined,
    damage: number,
  ) => {
    if (!shipTypeID) return;
    pilot.shipDamage.set(shipTypeID, (pilot.shipDamage.get(shipTypeID) ?? 0) + damage);
    if (!pilot.use.has(shipTypeID)) {
      pilot.use.set(shipTypeID, { shipTypeID, damage: 0, kills: 0, losses: 0, lostValue: 0 });
    }
    pilot.use.get(shipTypeID)!.damage += damage;
    const byType = shipByType.get(sideId) ?? new Map();
    shipByType.set(sideId, byType);
    const entry = byType.get(shipTypeID) ?? { chars: new Set<number>(), damage: 0 };
    entry.chars.add(pilot.characterID);
    entry.damage += damage;
    byType.set(shipTypeID, entry);
  };

  for (const kill of kills) {
    const victimSide = sideOf(kill.victim);
    if (victimSide) {
      const victim = pilotOf(victimSide, kill.victim);
      if (victim) {
        victim.losses += 1;
        victim.lostValue += kill.zkb?.totalValue ?? kill.iskValue;
        victim.tanked += kill.victim.damageTaken;
        if (!CAPSULE_TYPE_IDS.has(kill.victim.shipTypeID)) {
          victim.lostShips.push(kill.victim.shipTypeID);
        }
        noteShip(victimSide, victim, kill.victim.shipTypeID, 0);
        const diedAt = Date.parse(kill.time);
        const prev = victim.diedAt.get(kill.victim.shipTypeID);
        if (prev === undefined || diedAt < prev) victim.diedAt.set(kill.victim.shipTypeID, diedAt);
        const lostUse = victim.use.get(kill.victim.shipTypeID);
        if (lostUse) {
          if (prev === undefined || diedAt < prev) lostUse.lossKillID = kill.killmailID;
          lostUse.losses += 1;
          lostUse.lostValue += kill.zkb?.totalValue ?? kill.iskValue;
        }
      }
    }
    for (const attacker of kill.attackers) {
      const side = sideOf(attacker);
      if (!side) continue;
      sideDamage.set(side, (sideDamage.get(side) ?? 0) + attacker.damageDone);
      const pilot = pilotOf(side, attacker);
      if (!pilot) continue;
      pilot.damage += attacker.damageDone;
      if (side !== victimSide) pilot.kills += 1;
      noteShip(side, pilot, attacker.shipTypeID, attacker.damageDone);
      if (side !== victimSide && attacker.shipTypeID) pilot.use.get(attacker.shipTypeID)!.kills += 1;
    }
  }

  const sides = new Map<string, SideDamage>();
  const sideIds = new Set([...pilots.keys(), ...sideDamage.keys()]);
  for (const sideId of sideIds) {
    const list = [...(pilots.get(sideId)?.values() ?? [])].map((work) => {
      const { shipDamage, use, diedAt, ...pilot } = work;
      // 多个船体时，先死的船在前（大头像也取第一艘）；没死的按伤害从多到少排在后面
      pilot.ships = [...shipDamage.entries()]
        .sort((a, b) => {
          const da = diedAt.get(a[0]);
          const db = diedAt.get(b[0]);
          if (da !== undefined && db !== undefined) return da - db || a[0] - b[0];
          if (da !== undefined) return -1;
          if (db !== undefined) return 1;
          return b[1] - a[1] || a[0] - b[0];
        })
        .map(([typeID]) => typeID);
      pilot.shipUse = pilot.ships.map((typeID) => use.get(typeID)!);
      return pilot as PilotRow;
    });
    list.sort((a, b) => b.damage - a.damage || a.characterID - b.characterID);
    const damage = sideDamage.get(sideId) ?? 0;
    const ships = [...(shipByType.get(sideId) ?? [])]
      .map(([shipTypeID, entry]) => ({
        shipTypeID,
        pilots: entry.chars.size,
        damage: entry.damage,
        share: damage > 0 ? entry.damage / damage : 0,
      }))
      .sort((a, b) => b.damage - a.damage || a.shipTypeID - b.shipTypeID);
    const counts = new Map<PartyKey, number>();
    for (const pilot of list) {
      if (pilot.party) counts.set(pilot.party, (counts.get(pilot.party) ?? 0) + 1);
    }
    const groups = [...counts]
      .map(([party, pilotsCount]) => ({ party, pilots: pilotsCount }))
      .sort((a, b) => b.pilots - a.pilots || (a.party < b.party ? -1 : 1));
    sides.set(sideId, { sideId, pilots: list, ships, groups, damage });
  }
  return sides;
}
