import type { Engagement } from './engagement';
import { clusterSides, type PartyKey, type SideGroup } from './sides';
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
  const clustering = clusterSides(kills);
  const used = assignment ?? clustering.assignment;
  return {
    sides: clustering.sides,
    other: clustering.other,
    assignment: used,
    stats: computeSideStats(kills, used),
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
