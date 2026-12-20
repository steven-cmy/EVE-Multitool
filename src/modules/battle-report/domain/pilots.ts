import { isNpcKill, isSidelessInternal, isSidelessKill } from './engagement';
import { isEstimated } from './killValue';
import { NPC_PARTY, OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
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
  /** `lostValue` 里有按舰体均价估的 */
  estimated?: boolean;
  /** 这艘船最早被击毁的那封击杀；没死过为空 */
  lossKillID?: number;
}

/** 跟在一次舰船损失后面丢掉的逃生舱 */
export interface PodLoss {
  shipTypeID: number;
  killmailID: number;
  value: number;
  estimated: boolean;
}

/** 展开明细里的一行：每次损失一行（同一种船死几次就几行，各链到自己的击杀），没死过的船一行 */
export interface PilotShipRow {
  shipTypeID: number;
  /** 这一行对应的击杀；没死过的船为空 */
  killmailID?: number;
  /** 伤害与击毁数记在这种船的第一行，后面重复的行为 0 */
  damage: number;
  kills: number;
  losses: number;
  /** 只算这艘船，不含跟着丢的逃生舱 */
  lostValue: number;
  estimated?: boolean;
  pod?: PodLoss;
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
  estimated?: boolean;
  /** 受到的伤害（受害者的 damageTaken 之和） */
  tanked: number;
  /** 损失的舰船（不含胶囊），按时间 */
  lostShips: number[];
  /** 每种舰船各自的表现（同一人在战斗中换了多个船体时用来展开），按伤害从多到少 */
  shipUse: PilotShipUse[];
  /** 展开明细的行：先死的在前，死几次几行；舰种数仍以 shipUse 的个数为准 */
  shipRows: PilotShipRow[];
}

export interface ShipDamage {
  shipTypeID: number;
  pilots: number;
  damage: number;
  /** 占该拨伤害的比例，0–1 */
  share: number;
  /** 开这种船参与击毁的人次（与飞行员的击毁数同口径） */
  kills: number;
  /** 这种船被击毁的次数与损失价值 */
  losses: number;
  lostValue: number;
  estimated?: boolean;
  /** 这种船被击毁的那些击杀的 zKill 点数合计 */
  points: number;
}

export interface PartyGroup {
  party: PartyKey;
  pilots: number;
  /** 这个联盟/军团的飞行员在本场造成的伤害合计 */
  damage: number;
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

/** 主图标（`ships[0]`）旁边要带的逃生舱：它第一次损失后面跟着的那个 */
export const mainPod = (pilot: PilotRow): PodLoss | undefined => {
  const first = pilot.shipRows[0];
  return first?.shipTypeID === pilot.ships[0] ? first?.pod : undefined;
};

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
  /** 击杀属于哪场战斗；行动里逃生舱不跨战斗并到船上。不给就都算同一场 */
  battleOf: (killmailID: number) => number | undefined = () => undefined,
): Map<string, SideDamage> {
  // 内部击杀只记受害者的损失，和阵营统计一致
  const kills = allKills.filter((kill) => !isSidelessKill(kill) || isSidelessInternal(kill));
  const sideOf = (ids: { allianceID?: number; corporationID?: number }) => {
    const party = partyKeyOf(ids);
    return party ? (assignment.get(party) ?? OTHER_SIDE) : undefined;
  };

  interface Work extends PilotRow {
    shipDamage: Map<number, number>;
    use: Map<number, PilotShipUse>;
    diedAt: Map<number, number>;
    lossList: {
      shipTypeID: number;
      killmailID: number;
      time: number;
      value: number;
      estimated: boolean;
    }[];
  }
  const pilots = new Map<string, Map<number, Work>>();
  const sideDamage = new Map<string, number>();
  const shipPoints = new Map<string, Map<number, number>>();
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
        lossList: [],
        shipRows: [],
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
        if (isEstimated(kill)) victim.estimated = true;
        victim.tanked += kill.victim.damageTaken;
        if (!CAPSULE_TYPE_IDS.has(kill.victim.shipTypeID)) {
          victim.lostShips.push(kill.victim.shipTypeID);
        }
        noteShip(victimSide, victim, kill.victim.shipTypeID, 0);
        const diedAt = Date.parse(kill.time);
        const prev = victim.diedAt.get(kill.victim.shipTypeID);
        if (prev === undefined || diedAt < prev) victim.diedAt.set(kill.victim.shipTypeID, diedAt);
        const pointsOf = shipPoints.get(victimSide) ?? new Map<number, number>();
        pointsOf.set(
          kill.victim.shipTypeID,
          (pointsOf.get(kill.victim.shipTypeID) ?? 0) +
            (isSidelessInternal(kill) ? 0 : (kill.zkb?.points ?? 0)),
        );
        shipPoints.set(victimSide, pointsOf);
        victim.lossList.push({
          shipTypeID: kill.victim.shipTypeID,
          killmailID: kill.killmailID,
          time: diedAt,
          value: kill.zkb?.totalValue ?? kill.iskValue,
          estimated: isEstimated(kill),
        });
        const lostUse = victim.use.get(kill.victim.shipTypeID);
        if (lostUse) {
          if (prev === undefined || diedAt < prev) lostUse.lossKillID = kill.killmailID;
          lostUse.losses += 1;
          lostUse.lostValue += kill.zkb?.totalValue ?? kill.iskValue;
          if (isEstimated(kill)) lostUse.estimated = true;
        }
      }
    }
    if (isSidelessInternal(kill)) continue;
    const npc = isNpcKill(kill) ? assignment.get(NPC_PARTY) : undefined;
    for (const attacker of kill.attackers) {
      const side = npc ?? sideOf(attacker);
      if (!side) continue;
      sideDamage.set(side, (sideDamage.get(side) ?? 0) + attacker.damageDone);
      const pilot = pilotOf(side, attacker);
      if (!pilot) continue;
      pilot.damage += attacker.damageDone;
      if (side !== victimSide) pilot.kills += 1;
      noteShip(side, pilot, attacker.shipTypeID, attacker.damageDone);
      if (side !== victimSide && attacker.shipTypeID)
        pilot.use.get(attacker.shipTypeID)!.kills += 1;
    }
  }

  const sides = new Map<string, SideDamage>();
  const sideIds = new Set([...pilots.keys(), ...sideDamage.keys()]);
  for (const sideId of sideIds) {
    const built = [...(pilots.get(sideId)?.values() ?? [])].map((work) => {
      const { shipDamage, use, diedAt, lossList, ...pilot } = work;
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
      const died = [...lossList].sort((a, b) => a.time - b.time || a.killmailID - b.killmailID);
      // 同一场里紧跟在舰船损失后面的逃生舱并到那艘船上
      const pods = new Map<number, PodLoss>();
      const attached = new Set<number>();
      const last = new Map<number | undefined, (typeof died)[number]>();
      for (const loss of died) {
        const battle = battleOf(loss.killmailID);
        const previous = last.get(battle);
        last.set(battle, loss);
        if (
          CAPSULE_TYPE_IDS.has(loss.shipTypeID) &&
          previous &&
          !CAPSULE_TYPE_IDS.has(previous.shipTypeID)
        ) {
          pods.set(previous.killmailID, {
            shipTypeID: loss.shipTypeID,
            killmailID: loss.killmailID,
            value: loss.value,
            estimated: loss.estimated,
          });
          attached.add(loss.killmailID);
        }
      }
      const rows = died.filter((loss) => !attached.has(loss.killmailID));
      // 逃生舱只剩并到船上的那些时，不再算作开过的一种船体
      const uses = new Map<number, PilotShipUse>();
      for (const [typeID, info] of use) {
        if (!CAPSULE_TYPE_IDS.has(typeID)) {
          uses.set(typeID, info);
          continue;
        }
        const own = rows.filter((loss) => loss.shipTypeID === typeID);
        const merged = info.losses - own.length;
        if (!merged) uses.set(typeID, info);
        else if (own.length || info.damage || info.kills) {
          uses.set(typeID, {
            ...info,
            losses: own.length,
            lostValue: own.reduce((sum, loss) => sum + loss.value, 0),
            estimated: own.some((loss) => loss.estimated) || undefined,
            lossKillID: own[0]?.killmailID,
          });
        }
      }
      // 真正开过的船排在逃生舱前面
      pilot.ships = pilot.ships
        .filter((typeID) => uses.has(typeID))
        .sort((a, b) => Number(CAPSULE_TYPE_IDS.has(a)) - Number(CAPSULE_TYPE_IDS.has(b)));
      pilot.shipUse = pilot.ships.map((typeID) => uses.get(typeID)!);
      const seen = new Set<number>();
      pilot.shipRows = [
        ...rows.map((loss) => {
          const first = !seen.has(loss.shipTypeID);
          seen.add(loss.shipTypeID);
          const info = uses.get(loss.shipTypeID);
          return {
            shipTypeID: loss.shipTypeID,
            killmailID: loss.killmailID,
            damage: first ? (info?.damage ?? 0) : 0,
            kills: first ? (info?.kills ?? 0) : 0,
            losses: 1,
            lostValue: loss.value,
            estimated: loss.estimated,
            pod: pods.get(loss.killmailID),
          };
        }),
        ...pilot.shipUse
          .filter((info) => !seen.has(info.shipTypeID))
          .map((info) => ({
            shipTypeID: info.shipTypeID,
            damage: info.damage,
            kills: info.kills,
            losses: 0,
            lostValue: 0,
          })),
      ];
      return { pilot: pilot as PilotRow, use };
    });
    const list = built.map((entry) => entry.pilot);
    list.sort((a, b) => b.damage - a.damage || a.characterID - b.characterID);
    const damage = sideDamage.get(sideId) ?? 0;
    const shipTotals = new Map<
      number,
      { kills: number; losses: number; lostValue: number; estimated?: boolean }
    >();
    // 船型合计照旧包括并到舰船行里的逃生舱
    for (const entry of built) {
      for (const use of entry.use.values()) {
        const total = shipTotals.get(use.shipTypeID) ?? { kills: 0, losses: 0, lostValue: 0 };
        total.kills += use.kills;
        total.losses += use.losses;
        total.lostValue += use.lostValue;
        if (use.estimated) total.estimated = true;
        shipTotals.set(use.shipTypeID, total);
      }
    }
    const ships = [...(shipByType.get(sideId) ?? [])]
      .map(([shipTypeID, entry]) => ({
        shipTypeID,
        pilots: entry.chars.size,
        damage: entry.damage,
        share: damage > 0 ? entry.damage / damage : 0,
        ...(shipTotals.get(shipTypeID) ?? { kills: 0, losses: 0, lostValue: 0 }),
        points: shipPoints.get(sideId)?.get(shipTypeID) ?? 0,
      }))
      .sort((a, b) => b.damage - a.damage || a.shipTypeID - b.shipTypeID);
    const counts = new Map<PartyKey, { pilots: number; damage: number }>();
    for (const pilot of list) {
      if (!pilot.party) continue;
      const entry = counts.get(pilot.party) ?? { pilots: 0, damage: 0 };
      entry.pilots += 1;
      entry.damage += pilot.damage;
      counts.set(pilot.party, entry);
    }
    const groups = [...counts]
      .map(([party, entry]) => ({ party, ...entry }))
      .sort((a, b) => b.pilots - a.pilots || (a.party < b.party ? -1 : 1));
    sides.set(sideId, { sideId, pilots: list, ships, groups, damage });
  }
  return sides;
}

/** 行动里每封击杀属于哪场战斗；单场或遭遇返回 `undefined` */
export function battleOfKills(unit: {
  level: string;
  children?: { id: number; kills: BattleKill[] }[];
}): ((killmailID: number) => number | undefined) | undefined {
  if (unit.level !== 'operation') return undefined;
  const battle = new Map(
    (unit.children ?? []).flatMap((child) =>
      child.kills.map((kill) => [kill.killmailID, child.id] as const),
    ),
  );
  return (killmailID) => battle.get(killmailID);
}
