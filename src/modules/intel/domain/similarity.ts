import type { BattleKillmail } from '@/core/capabilities/kills/types';
import { involves, MIN_KILLS, topCounts } from './stats';

/**
 * 活跃地点相似度：找活跃星系高度重合、但从没和目标出现在同一封击杀里的角色。
 * 结果是推测（虫洞团的小号常是这种样子），页面要写明依据。
 *
 * 只看目标常去的几个星系里的击杀，候选人在别处的活动这里看不到。
 */

/** 最多查几个星系（每个星系一次后端请求） */
export const MAX_SYSTEMS = 5;
export const MAX_CANDIDATES = 20;
/** 候选人在这些星系里至少出现这么多次 */
export const MIN_APPEARANCES = 3;
/** 目标活动里至少这么大比例落在候选人也出现过的星系 */
export const MIN_OVERLAP = 0.5;

/** 贸易中心：路过的人太多，重合说明不了什么 */
const HUB_SYSTEMS = new Set([30000142, 30000144, 30002187, 30002659, 30002510, 30002053]);

/** 用来比对的星系：目标样本里出现最多的几个（去掉贸易中心）；样本不足返回空 */
export function comparisonSystems(kills: BattleKillmail[]): number[] {
  if (kills.length < MIN_KILLS) return [];
  const counts = new Map<number, number>();
  for (const kill of kills) {
    if (HUB_SYSTEMS.has(kill.solarSystemID)) continue;
    counts.set(kill.solarSystemID, (counts.get(kill.solarSystemID) ?? 0) + 1);
  }
  return topCounts(counts, MAX_SYSTEMS).map((entry) => entry.id);
}

const hourHistogram = (times: number[]): number[] => {
  const out = Array<number>(24).fill(0);
  for (const at of times) out[new Date(at).getUTCHours()]! += 1;
  return out;
};

export const cosine = (a: number[], b: number[]): number => {
  let dot = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    left += a[i]! ** 2;
    right += b[i]! ** 2;
  }
  return left && right ? dot / Math.sqrt(left * right) : 0;
};

export interface Candidate {
  characterID: number;
  appearances: number;
  /** 重合的星系和他在那里出现的次数，多到少 */
  systems: { id: number; count: number }[];
  /** 目标活动里落在重合星系的比例，0–1 */
  overlap: number;
  /** 按小时分布的相似度，0–1 */
  timeSimilarity: number;
  /** 他最常活动的 3 个小时（UTC） */
  peakHours: number[];
  first: string;
  last: string;
  score: number;
}

/**
 * @param target 目标自己的击杀样本
 * @param windows 比对星系里的全部击杀
 */
export function similarPilots(
  id: number,
  target: BattleKillmail[],
  windows: BattleKillmail[],
  systems: number[],
): Candidate[] {
  const compared = new Set(systems);
  const own = target.filter((kill) => compared.has(kill.solarSystemID));
  if (own.length === 0) return [];
  const weight = new Map<number, number>();
  for (const kill of own) {
    weight.set(kill.solarSystemID, (weight.get(kill.solarSystemID) ?? 0) + 1 / own.length);
  }

  // 和目标在同一封击杀里出现过（队友或对手）的一律排除
  const met = new Set<number>([id]);
  for (const kill of [...target, ...windows.filter((k) => involves(k, id))]) {
    if (kill.victim.characterID) met.add(kill.victim.characterID);
    for (const a of kill.attackers) if (a.characterID) met.add(a.characterID);
  }

  const seen = new Map<number, Map<number, { system: number; at: number }>>();
  for (const kill of windows) {
    if (!compared.has(kill.solarSystemID)) continue;
    const entry = { system: kill.solarSystemID, at: Date.parse(kill.time) };
    for (const pilot of [kill.victim, ...kill.attackers]) {
      const other = pilot.characterID;
      if (!other || met.has(other)) continue;
      let kills = seen.get(other);
      if (!kills) seen.set(other, (kills = new Map()));
      kills.set(kill.killmailID, entry);
    }
  }

  const targetHours = hourHistogram(own.map((kill) => Date.parse(kill.time)));
  // 目标只活跃在一个星系时只能要求 1 个重合，否则至少 2 个
  const needed = Math.min(2, weight.size);
  const out: Candidate[] = [];
  for (const [characterID, kills] of seen) {
    if (kills.size < MIN_APPEARANCES) continue;
    const perSystem = new Map<number, number>();
    for (const { system } of kills.values()) {
      perSystem.set(system, (perSystem.get(system) ?? 0) + 1);
    }
    const shared = [...perSystem.keys()].filter((system) => weight.has(system));
    const overlap = Math.min(
      1,
      shared.reduce((sum, system) => sum + weight.get(system)!, 0),
    );
    if (shared.length < needed || overlap < MIN_OVERLAP) continue;
    const times = [...kills.values()].map((k) => k.at).sort((a, b) => a - b);
    const hours = hourHistogram(times);
    const timeSimilarity = cosine(targetHours, hours);
    out.push({
      characterID,
      appearances: kills.size,
      systems: topCounts(perSystem, MAX_SYSTEMS),
      overlap,
      timeSimilarity,
      peakHours: hours
        .map((count, hour) => ({ count, hour }))
        .filter((h) => h.count > 0)
        .sort((a, b) => b.count - a.count || a.hour - b.hour)
        .slice(0, 3)
        .map((h) => h.hour),
      first: new Date(times[0]!).toISOString(),
      last: new Date(times[times.length - 1]!).toISOString(),
      score: overlap * (0.5 + 0.5 * timeSimilarity),
    });
  }
  return out
    .sort(
      (a, b) => b.score - a.score || b.appearances - a.appearances || a.characterID - b.characterID,
    )
    .slice(0, MAX_CANDIDATES);
}
