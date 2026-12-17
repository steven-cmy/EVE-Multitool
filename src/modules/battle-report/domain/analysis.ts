import { isEstimated } from './killValue';
import type { UnitLink } from './battle';
import type { Engagement } from './engagement';
import { isNpcKill, isNpcOnly, isSidelessInternal } from './engagement';
import {
  clusterSides,
  commonFaction,
  partyFactions,
  EXCLUDED_SIDE,
  OTHER_SIDE,
  partyKeyOf,
  type PartyKey,
  type SideGroup,
} from './sides';
import { computeSideStats, type SideStats } from './stats';
import type { BattleKill } from './types';

export type BattleLevel = 'engagement' | 'battle' | 'operation';

/** 三种细度共用的"一段战斗"：一批击杀加上它的时间和星系范围 */
export interface BattleUnit {
  /** 第一封击杀的 ID */
  id: number;
  level: BattleLevel;
  /** 全由内部击杀聚成的战斗 */
  internal?: boolean;
  /** 涉及的星系，按首次出现的时间排序 */
  systems: number[];
  startedAt: string;
  endedAt: string;
  /** 按时间从早到晚 */
  kills: BattleKill[];
  /** 合并前的下一级（战斗由遭遇合并而来，行动由战斗合并而来） */
  children?: BattleUnit[];
  /** 子单元之间的连接及判据，给界面解释"为什么连在一起" */
  links?: UnitLink[];
  /** 手动合并而成时，被合并的原战斗 ID */
  merged?: number[];
  /** 手动拆开时，原来所在战斗的 ID */
  splitFrom?: number;
}

export const unitOfEngagement = (engagement: Engagement): BattleUnit => ({
  id: engagement.id,
  level: 'engagement',
  systems: [engagement.solarSystemID],
  startedAt: engagement.startedAt,
  endedAt: engagement.endedAt,
  kills: engagement.kills,
});

export interface UnitAnalysis {
  sides: SideGroup[];
  other: PartyKey[];
  /** 手动排除的参与方（不在任何统计里） */
  excluded: PartyKey[];
  /** 排除之后用于统计的击杀；没有排除时就是原击杀 */
  kills: BattleKill[];
  assignment: Map<PartyKey, string>;
  stats: Map<string, SideStats>;
  iskTotal: number;
  /** 总值里有按舰体均价估的 */
  iskEstimated: boolean;
  pointsTotal: number;
  /** 这场的玩家击杀只有一方打出来过 */
  oneSided: boolean;
}

/**
 * 单方面：至少两封击杀，玩家击杀（不含内部击杀、NPC 击杀）里出手的只有一拨。
 * 打自己一拨的攻击者不算，手动归到「其他」和排除的也不算一方。
 */
function isOneSided(
  kills: readonly BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): boolean {
  if (kills.length < 2) return false;
  const sideOf = (who: { allianceID?: number; corporationID?: number; characterID?: number }) => {
    const party = partyKeyOf(who);
    const side = party && assignment.get(party);
    return side === OTHER_SIDE || side === EXCLUDED_SIDE ? undefined : side;
  };
  const shooting = new Set<string>();
  for (const kill of kills) {
    if (isNpcKill(kill) || isSidelessInternal(kill)) continue;
    const victim = sideOf(kill.victim);
    for (const attacker of kill.attackers) {
      const side = attacker.characterID ? sideOf(attacker) : undefined;
      if (side && side !== victim) shooting.add(side);
    }
  }
  return shooting.size === 1;
}

/** 对一批击杀做阵营聚类并统计；`assignment` 给定时用它（手动调整后），不再重新聚类 */
/** 去掉被排除方：受害者被排除的击杀整封丢掉，攻击者被排除的从攻击者里去掉 */
export function dropExcluded(
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): BattleKill[] {
  const gone = new Set<PartyKey>();
  for (const [party, sideId] of assignment) if (sideId === EXCLUDED_SIDE) gone.add(party);
  if (gone.size === 0) return kills;
  const isGone = (ids: { allianceID?: number; corporationID?: number }) => {
    const key = partyKeyOf(ids);
    return key !== undefined && gone.has(key);
  };
  return kills
    .filter((kill) => !isGone(kill.victim))
    .map((kill) => ({
      ...kill,
      attackers: kill.attackers.filter((attacker) => !isGone(attacker)),
    }));
}

export function analyzeKills(
  allKills: BattleKill[],
  assignment?: Map<PartyKey, string>,
): UnitAnalysis {
  const used = assignment ?? clusterSides(allKills).assignment;
  const kills = dropExcluded(allKills, used);
  const stats = computeSideStats(kills, used);

  const bySide = new Map<string, PartyKey[]>();
  const other: PartyKey[] = [];
  const excluded: PartyKey[] = [];
  for (const [party, sideId] of used) {
    if (sideId === EXCLUDED_SIDE) {
      excluded.push(party);
    } else if (sideId === OTHER_SIDE) {
      other.push(party);
    } else {
      bySide.set(sideId, [...(bySide.get(sideId) ?? []), party]);
    }
  }
  const factions = partyFactions(kills);
  const sides: SideGroup[] = [...bySide.entries()]
    .map(([id, parties]) => ({
      id,
      parties: parties.sort(),
      participants: stats.get(id)?.pilots ?? 0,
      factionID: commonFaction(parties, factions),
    }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));

  return {
    sides,
    other: other.sort(),
    excluded: excluded.sort(),
    kills,
    assignment: used,
    stats,
    iskTotal: kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
    iskEstimated: kills.some(isEstimated),
    pointsTotal: kills
      .filter((kill) => !isSidelessInternal(kill))
      .reduce((sum, kill) => sum + (kill.zkb?.points ?? 0), 0),
    oneSided: isOneSided(kills, used),
  };
}

/** 一批击杀里出现的联盟/军团 ID（用来批量取名） */
export function entityIdsOf(kills: BattleKill[]): number[] {
  const ids = new Set<number>();
  for (const kill of kills) {
    for (const who of [kill.victim, ...kill.attackers]) {
      if (who.allianceID) ids.add(who.allianceID);
      if (who.corporationID) ids.add(who.corporationID);
      if (who.factionID) ids.add(who.factionID);
    }
  }
  return [...ids];
}

/** 区间里的汇总单元：玩家击杀一场，纯 NPC 击杀另算一场 */
export const rangeUnits = (engagements: Engagement[], kills: BattleKill[]): BattleUnit[] =>
  [false, true].flatMap((npc) => {
    const picked = kills.filter((kill) => isNpcKill(kill) === npc);
    if (!picked.length) return [];
    return [
      unitOfRange(
        engagements.filter((e) => isNpcOnly(e.kills) === npc),
        picked,
      ),
    ];
  });

/** 区间汇总：区间里的全部击杀合成一个"战斗"单元，下一级是各处遭遇 */
export const unitOfRange = (engagements: Engagement[], kills: BattleKill[]): BattleUnit => {
  const sorted = [...kills].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );
  const children = engagements.map(unitOfEngagement);
  const systems: number[] = [];
  for (const kill of sorted)
    if (!systems.includes(kill.solarSystemID)) systems.push(kill.solarSystemID);
  return {
    id: sorted[0]?.killmailID ?? 0,
    level: 'battle',
    systems,
    startedAt: sorted[0]?.time ?? '',
    endedAt: sorted[sorted.length - 1]?.time ?? '',
    kills: sorted,
    children,
  };
};
