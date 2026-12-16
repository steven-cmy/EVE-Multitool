import type { BattleUnit } from './analysis';
import { isPvpKill } from './engagement';
import { overlapRatio, partiesOf, partySimilarity } from './battle';

/**
 * 相似战斗分组：同一批对手在几个小时里打了好几场（同星系或跨星系），不自动合并，
 * 只在列表里归成一组，由玩家决定要不要合并。
 */

export interface SimilarGroup {
  /** 组内最早一场战斗的 ID */
  id: number;
  /** 按开始时间 */
  battleIds: number[];
}

export interface SimilarOptions {
  /** 少于这个击杀数的战斗不参与 */
  minKills: number;
  /** 两场之间的最大间隔（后一场开始 - 前一场结束） */
  maxGapMs: number;
  minPartySimilarity: number;
  minShared: number;
  minOverlap: number;
  /** 一组从最早开始到最晚结束的跨度上限 */
  maxSpanMs: number;
}

export const DEFAULT_SIMILAR_OPTIONS: SimilarOptions = {
  minKills: 3,
  maxGapMs: 6 * 3_600_000,
  minPartySimilarity: 0.5,
  minShared: 3,
  minOverlap: 0.3,
  maxSpanMs: 6 * 3_600_000,
};

export function findSimilarGroups(
  battles: BattleUnit[],
  overrides: Partial<SimilarOptions> = {},
): SimilarGroup[] {
  const options = { ...DEFAULT_SIMILAR_OPTIONS, ...overrides };
  const nodes = battles
    .filter((battle) => battle.kills.length >= options.minKills && battle.kills.some(isPvpKill))
    .map((battle) => {
      const who = new Set<number>();
      for (const kill of battle.kills) {
        if (kill.victim.characterID) who.add(kill.victim.characterID);
        for (const attacker of kill.attackers) {
          if (attacker.characterID) who.add(attacker.characterID);
        }
      }
      return {
        id: battle.id,
        start: Date.parse(battle.startedAt),
        end: Date.parse(battle.endedAt),
        who,
        parties: partiesOf(battle.kills),
      };
    })
    .sort((a, b) => a.start - b.start || a.id - b.id);

  const pairs: [number, number][] = [];
  for (let j = 1; j < nodes.length; j += 1) {
    for (let i = 0; i < j; i += 1) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      if (b.start - a.end > options.maxGapMs) continue;
      let shared = 0;
      const [small, large] = a.who.size <= b.who.size ? [a.who, b.who] : [b.who, a.who];
      for (const id of small) if (large.has(id)) shared += 1;
      if (shared < options.minShared) continue;
      if (overlapRatio(a.who, b.who) < options.minOverlap) continue;
      if (partySimilarity(a.parties, b.parties) < options.minPartySimilarity) continue;
      pairs.push([i, j]);
    }
  }
  pairs.sort((p, q) => p[1] - q[1] || p[0] - q[0]);

  const parent = nodes.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]!]!;
      index = parent[index]!;
    }
    return index;
  };
  const range = nodes.map((node) => ({ start: node.start, end: node.end }));

  for (const [i, j] of pairs) {
    const ra = find(i);
    const rb = find(j);
    if (ra === rb) continue;
    const start = Math.min(range[ra]!.start, range[rb]!.start);
    const end = Math.max(range[ra]!.end, range[rb]!.end);
    if (end - start > options.maxSpanMs) continue;
    parent[rb] = ra;
    range[ra] = { start, end };
  }

  const groups = new Map<number, number[]>();
  nodes.forEach((_, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), index]);
  });
  return [...groups.values()]
    .filter((members) => members.length >= 2)
    .map((members) => {
      const sorted = members
        .map((index) => nodes[index]!)
        .sort((a, b) => a.start - b.start || a.id - b.id);
      return {
        id: sorted[0]!.id,
        battleIds: sorted.map((node) => node.id),
        start: sorted[0]!.start,
      };
    })
    .sort((a, b) => a.start - b.start || a.id - b.id)
    .map(({ id, battleIds }) => ({ id, battleIds }));
}
