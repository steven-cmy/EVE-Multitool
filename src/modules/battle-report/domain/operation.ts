import { isNpcOnly, isSidelessInternal } from './engagement';
import { analyzeKills, type BattleUnit, type UnitAnalysis } from './analysis';
import { overlapRatio, type UnitLink } from './battle';
import { clusterSides, OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/**
 * 行动（Operation）：几场战斗的合计，例如几小时内在多处迎击了不同阵营的敌人。
 * 判据只看"我方核心"：我方联盟/军团在两场战斗里的参战角色重合够多，就算同一次行动；
 * 对手可以完全不同。没有我方参战的战斗（窗口里别人的战斗）不进行动。
 */

export interface OperationOptions {
  /** 战斗之间的最大间隔 */
  maxGapMs: number;
  /** 我方参战角色的重合门槛 */
  coreOverlap: number;
  /** 一次行动的总跨度上限 */
  maxSpanMs: number;
}

export const DEFAULT_OPERATION_OPTIONS: OperationOptions = {
  maxGapMs: 2 * 3_600_000,
  coreOverlap: 0.25,
  maxSpanMs: 6 * 3_600_000,
};

/** 一批击杀里属于这些联盟/军团的角色 */
export function coreCharacters(kills: BattleKill[], ours: ReadonlySet<PartyKey>): Set<number> {
  const ids = new Set<number>();
  for (const kill of kills) {
    if (isSidelessInternal(kill)) continue;
    for (const who of [kill.victim, ...kill.attackers]) {
      const party = partyKeyOf(who);
      if (party && ours.has(party) && who.characterID) ids.add(who.characterID);
    }
  }
  return ids;
}

export function mergeOperations(
  battles: BattleUnit[],
  ours: ReadonlySet<PartyKey>,
  overrides: Partial<OperationOptions> = {},
): BattleUnit[] {
  const options = { ...DEFAULT_OPERATION_OPTIONS, ...overrides };
  const nodes = battles
    .map((battle) => ({
      battle,
      start: Date.parse(battle.startedAt),
      end: Date.parse(battle.endedAt),
      core: coreCharacters(battle.kills, ours),
    }))
    .filter((node) => node.core.size > 0 && !isNpcOnly(node.battle.kills))
    .sort((a, b) => a.start - b.start || a.battle.id - b.battle.id);

  const parent = nodes.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]!]!;
      index = parent[index]!;
    }
    return index;
  };
  const span = nodes.map((node) => ({ start: node.start, end: node.end }));
  const links: UnitLink[] = [];

  for (let j = 0; j < nodes.length; j += 1) {
    for (let i = j - 1; i >= 0; i -= 1) {
      if (nodes[j]!.start - nodes[i]!.start > options.maxSpanMs) break;
      const gapMs = Math.max(0, nodes[j]!.start - nodes[i]!.end);
      if (gapMs > options.maxGapMs) continue;
      const overlap = overlapRatio(nodes[i]!.core, nodes[j]!.core);
      if (overlap < options.coreOverlap) continue;
      const ra = find(i);
      const rb = find(j);
      if (ra !== rb) {
        const merged = {
          start: Math.min(span[ra]!.start, span[rb]!.start),
          end: Math.max(span[ra]!.end, span[rb]!.end),
        };
        if (merged.end - merged.start > options.maxSpanMs) continue;
        parent[rb] = ra;
        span[ra] = merged;
      }
      links.push({
        from: nodes[i]!.battle.id,
        to: nodes[j]!.battle.id,
        kind: 'same-fleet',
        confidence: overlap >= 0.5 ? 'high' : 'medium',
        overlap,
        gapMs,
      });
    }
  }

  const groups = new Map<number, typeof nodes>();
  nodes.forEach((node, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), node]);
  });

  const operations: BattleUnit[] = [];
  for (const list of groups.values()) {
    const ids = new Set(list.map((node) => node.battle.id));
    const seen = new Set<number>();
    const kills: BattleKill[] = [];
    for (const node of list) {
      for (const kill of node.battle.kills) {
        if (!seen.has(kill.killmailID)) {
          seen.add(kill.killmailID);
          kills.push(kill);
        }
      }
    }
    kills.sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID);
    const systems: number[] = [];
    for (const kill of kills) {
      if (!systems.includes(kill.solarSystemID)) systems.push(kill.solarSystemID);
    }
    operations.push({
      id: kills[0]!.killmailID,
      level: 'operation',
      systems,
      startedAt: kills[0]!.time,
      endedAt: kills[kills.length - 1]!.time,
      kills,
      children: list.map((node) => node.battle),
      links: links.filter((link) => ids.has(link.from) && ids.has(link.to)),
    });
  }
  operations.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  return operations;
}

/**
 * 行动的阵营归属：我方是一拨（跨战斗按联盟/军团身份合并），
 * 每场战斗的对手各自成拨，同一个联盟/军团在几场战斗里出现则合并成同一拨。
 */
export function analyzeOperation(operation: BattleUnit, ours: ReadonlySet<PartyKey>): UnitAnalysis {
  const assignment = new Map<PartyKey, string>();
  const ourParties = [...ours].filter((party) =>
    operation.kills.some((kill) =>
      [kill.victim, ...kill.attackers].some((who) => partyKeyOf(who) === party),
    ),
  );
  let next = 1;
  const ourSide = `side-${next++}`;
  for (const party of ourParties) assignment.set(party, ourSide);

  for (const battle of operation.children ?? [operation]) {
    const clustering = clusterSides(battle.kills);
    for (const side of clustering.sides) {
      if (side.parties.some((party) => ours.has(party))) continue;
      const known = side.parties.find((party) => assignment.has(party));
      const id = known ? assignment.get(known)! : `side-${next++}`;
      for (const party of side.parties) {
        if (!assignment.has(party)) assignment.set(party, id);
      }
    }
    for (const party of clustering.other) {
      if (!assignment.has(party)) assignment.set(party, OTHER_SIDE);
    }
  }
  return analyzeKills(operation.kills, assignment);
}
