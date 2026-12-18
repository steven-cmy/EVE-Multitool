import { isSidelessInternal, isSidelessKill } from './engagement';
import { OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

export interface TimelineBucket {
  /** 桶的起点（毫秒） */
  at: number;
  /** 拨 → 这一桶里该拨的损失数与损失 ISK */
  bySide: Map<string, { losses: number; iskLost: number; pointsLost: number }>;
}

export interface Timeline {
  bucketMs: number;
  startMs: number;
  buckets: TimelineBucket[];
}

/** 按固定宽度分桶，统计每拨每个时间段的损失；空桶也保留，图上才不会把时间压扁 */
export function buildTimeline(
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  bucketMs = 60_000,
): Timeline {
  // 挂进战斗的内部击杀和统计里一样算受害方的损失、不算点数；其他带 awox 标记的不画
  const pvp = kills.filter((kill) => !isSidelessKill(kill) || isSidelessInternal(kill));
  if (pvp.length === 0) {
    return { bucketMs, startMs: 0, buckets: [] };
  }
  const times = pvp.map((kill) => Date.parse(kill.time));
  // 前后各多一个空桶当边界，累计线首尾是平线
  const firstMs = Math.floor(Math.min(...times) / bucketMs) * bucketMs;
  const startMs = firstMs - bucketMs;
  const count = Math.floor((Math.max(...times) - startMs) / bucketMs) + 2;
  const buckets: TimelineBucket[] = Array.from({ length: count }, (_, index) => ({
    at: startMs + index * bucketMs,
    bySide: new Map(),
  }));
  for (const kill of pvp) {
    const party = partyKeyOf(kill.victim);
    const side = party ? (assignment.get(party) ?? OTHER_SIDE) : OTHER_SIDE;
    const bucket = buckets[Math.floor((Date.parse(kill.time) - startMs) / bucketMs)]!;
    const entry = bucket.bySide.get(side) ?? { losses: 0, iskLost: 0, pointsLost: 0 };
    entry.losses += 1;
    entry.iskLost += kill.zkb?.totalValue ?? kill.iskValue;
    if (!isSidelessInternal(kill)) entry.pointsLost += kill.zkb?.points ?? 0;
    bucket.bySide.set(side, entry);
  }
  return { bucketMs, startMs, buckets };
}

/** 时间线上的一封击杀：受害者舰船图标，点开跳到 zKill */
export interface TimelineKill {
  id: number;
  time: string;
  shipTypeID: number;
  url: string;
  color: string;
  title: string;
  /** 挂进这场战斗的内部击杀 */
  internal?: boolean;
}

/** 每拨按时间段累加的总量：第 i 个值是到第 i 段结束为止的累计损失（ISK 或点数） */
export function cumulativeBySide(
  timeline: Timeline,
  sideIds: string[],
  metric: 'isk' | 'points',
): Map<string, number[]> {
  return new Map(
    sideIds.map((id) => {
      let total = 0;
      const values = timeline.buckets.map((bucket) => {
        const entry = bucket.bySide.get(id);
        total += (metric === 'points' ? entry?.pointsLost : entry?.iskLost) ?? 0;
        return total;
      });
      return [id, values];
    }),
  );
}
