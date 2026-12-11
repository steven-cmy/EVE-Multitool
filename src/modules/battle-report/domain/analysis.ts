import type { UnitLink } from './battle';
import type { Engagement } from './engagement';
import { clusterSides, OTHER_SIDE, type PartyKey, type SideGroup } from './sides';
import { computeSideStats, type SideStats } from './stats';
import type { BattleKill } from './types';

export type BattleLevel = 'engagement' | 'battle' | 'operation';

/** 三种细度共用的"一段战斗"：一批击杀加上它的时间和星系范围 */
export interface BattleUnit {
  /** 第一封击杀的 ID */
  id: number;
  level: BattleLevel;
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
  assignment: Map<PartyKey, string>;
  stats: Map<string, SideStats>;
  iskTotal: number;
  pointsTotal: number;
}

/** 对一批击杀做阵营聚类并统计；`assignment` 给定时用它（手动调整后），不再重新聚类 */
export function analyzeKills(
  kills: BattleKill[],
  assignment?: Map<PartyKey, string>,
): UnitAnalysis {
  const used = assignment ?? clusterSides(kills).assignment;
  const stats = computeSideStats(kills, used);

  const bySide = new Map<string, PartyKey[]>();
  const other: PartyKey[] = [];
  for (const [party, sideId] of used) {
    if (sideId === OTHER_SIDE) {
      other.push(party);
    } else {
      bySide.set(sideId, [...(bySide.get(sideId) ?? []), party]);
    }
  }
  const sides: SideGroup[] = [...bySide.entries()]
    .map(([id, parties]) => ({
      id,
      parties: parties.sort(),
      participants: stats.get(id)?.pilots ?? 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));

  return {
    sides,
    other: other.sort(),
    assignment: used,
    stats,
    iskTotal: kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
    pointsTotal: kills.reduce((sum, kill) => sum + (kill.zkb?.points ?? 0), 0),
  };
}

/** 一批击杀里出现的联盟/军团 ID（用来批量取名） */
export function entityIdsOf(kills: BattleKill[]): number[] {
  const ids = new Set<number>();
  for (const kill of kills) {
    for (const who of [kill.victim, ...kill.attackers]) {
      if (who.allianceID) ids.add(who.allianceID);
      if (who.corporationID) ids.add(who.corporationID);
    }
  }
  return [...ids];
}

/** 区间汇总：区间里的全部击杀合成一个"战斗"单元，下一级是各处遭遇 */
export const unitOfRange = (engagements: Engagement[], kills: BattleKill[]): BattleUnit => {
  const sorted = [...kills].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );
  const children = engagements.map(unitOfEngagement);
  const systems: number[] = [];
  for (const kill of sorted) if (!systems.includes(kill.solarSystemID)) systems.push(kill.solarSystemID);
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
