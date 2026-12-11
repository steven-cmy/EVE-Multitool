import type { BattleUnit } from './analysis';
import { unitOfEngagement } from './analysis';
import type { Engagement } from './engagement';
import type { BattleKill } from './types';

/**
 * 战斗（Battle）：把遭遇合并成"一场战斗"。
 * 同星系内多个地点按时间接近合并（只有一封击杀的孤立击杀也算一个地点，它常是追击链上的一环）；追击到别的星系/虫洞则看"星系之间走得通不通"加参战者重合。
 *
 * 两个遭遇之间有四种连法，置信度依次降低：
 * - 同星系：间隔近、参战者有重合；
 * - 星门：跳数 n 以内，且时间来得及；
 * - 投送（跳跃/诱导传送）：光年距离近、低安/零安；killmail 看不到诱导信标，只能凭距离和重合推断；
 * - 虫洞：killmail 与 SDE 都没有虫洞连接，只能要求更高的参战者重合。
 */

export interface Topology {
  /** 星门最短跳数；不可达或超过上限时 undefined */
  gateJumps(from: number, to: number): number | undefined;
  lightYears(from: number, to: number): number | undefined;
  /** 虫洞空间（J 开头的星系） */
  isWormhole(id: number): boolean;
  /** 能点诱导信标的星系（低安/零安） */
  canCyno(id: number): boolean;
}

export type LinkKind = 'same-system' | 'gate' | 'jump' | 'wormhole' | 'same-fleet';
export type Confidence = 'high' | 'medium' | 'low';

export interface UnitLink {
  /** 两端遭遇的 ID，from 较早 */
  from: number;
  to: number;
  kind: LinkKind;
  confidence: Confidence;
  /** 共同参战角色数 / 较小一方的参战角色数 */
  overlap: number;
  /** 前一个遭遇结束到后一个开始的间隔，重叠时为 0 */
  gapMs: number;
  jumps?: number;
  lightYears?: number;
}

export interface BattleOptions {
  sameSystemGapMs: number;
  sameSystemOverlap: number;
  chaseGapMs: number;
  chaseOverlap: number;
  /** 参战者重合达到 chaseLongOverlap 时，追击的间隔上限放宽到它（同一批人隔一会儿又出现） */
  chaseLongGapMs: number;
  chaseLongOverlap: number;
  /** 两个星系都不在虫洞空间、也没有星门/投送可达时，当作"可能经由虫洞"的重合门槛 */
  wormholeOverlap: number;
  /** 至少一端在虫洞空间时的重合门槛 */
  wormholeSpaceOverlap: number;
  maxGateJumps: number;
  maxJumpLightYears: number;
  gateSecondsPerJump: number;
  /** 投送（诱导 + 跳跃）至少需要的时间 */
  jumpMinMs: number;
  maxSpanMs: number;
  maxSystems: number;
}

export const DEFAULT_BATTLE_OPTIONS: BattleOptions = {
  sameSystemGapMs: 15 * 60_000,
  sameSystemOverlap: 0.2,
  chaseGapMs: 30 * 60_000,
  chaseOverlap: 0.3,
  chaseLongGapMs: 60 * 60_000,
  chaseLongOverlap: 0.5,
  wormholeOverlap: 0.5,
  wormholeSpaceOverlap: 0.4,
  maxGateJumps: 5,
  maxJumpLightYears: 10,
  gateSecondsPerJump: 20,
  jumpMinMs: 3 * 60_000,
  maxSpanMs: 3 * 3_600_000,
  maxSystems: 5,
};

interface Node {
  engagement: Engagement;
  start: number;
  end: number;
  who: Set<number>;
}

const charactersOf = (kills: BattleKill[]): Set<number> => {
  const ids = new Set<number>();
  for (const kill of kills) {
    if (kill.victim.characterID) ids.add(kill.victim.characterID);
    for (const attacker of kill.attackers) {
      if (attacker.characterID) ids.add(attacker.characterID);
    }
  }
  return ids;
};

/** 共同角色数 / 较小一方的角色数 */
export function overlapRatio(a: ReadonlySet<number>, b: ReadonlySet<number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const id of small) {
    if (large.has(id)) shared += 1;
  }
  return shared / small.size;
}

/** 两个遭遇（a 不晚于 b 开始）之间能不能连，能的话给出怎么连 */
export function linkBetween(
  a: Node,
  b: Node,
  topology: Topology,
  options: BattleOptions,
): UnitLink | undefined {
  const gapMs = Math.max(0, b.start - a.end);
  const overlap = overlapRatio(a.who, b.who);
  const from = a.engagement.id;
  const to = b.engagement.id;
  const base = { from, to, overlap, gapMs };
  const systemA = a.engagement.solarSystemID;
  const systemB = b.engagement.solarSystemID;

  if (systemA === systemB) {
    return gapMs <= options.sameSystemGapMs && overlap >= options.sameSystemOverlap
      ? { ...base, kind: 'same-system', confidence: 'high' }
      : undefined;
  }
  const gapLimit =
    overlap >= options.chaseLongOverlap
      ? Math.max(options.chaseGapMs, options.chaseLongGapMs)
      : options.chaseGapMs;
  if (gapMs > gapLimit) return undefined;

  const jumps = topology.gateJumps(systemA, systemB);
  if (
    jumps !== undefined &&
    jumps <= options.maxGateJumps &&
    overlap >= options.chaseOverlap &&
    b.end - a.start >= jumps * options.gateSecondsPerJump * 1000
  ) {
    return { ...base, kind: 'gate', confidence: 'high', jumps };
  }

  const lightYears = topology.lightYears(systemA, systemB);
  if (
    lightYears !== undefined &&
    lightYears <= options.maxJumpLightYears &&
    topology.canCyno(systemB) &&
    overlap >= options.chaseOverlap &&
    b.end - a.start >= options.jumpMinMs
  ) {
    return { ...base, kind: 'jump', confidence: 'medium', lightYears };
  }

  const wormholeSpace = topology.isWormhole(systemA) || topology.isWormhole(systemB);
  const needed = wormholeSpace ? options.wormholeSpaceOverlap : options.wormholeOverlap;
  if (overlap >= needed) {
    return { ...base, kind: 'wormhole', confidence: 'low' };
  }
  return undefined;
}

/** 把遭遇合并成战斗；一个遭遇没有任何连接时也单独成一场战斗 */
export function mergeBattles(
  engagements: Engagement[],
  topology: Topology,
  overrides: Partial<BattleOptions> = {},
): BattleUnit[] {
  const options = { ...DEFAULT_BATTLE_OPTIONS, ...overrides };
  const nodes: Node[] = engagements
    .map((engagement) => ({
      engagement,
      start: Date.parse(engagement.startedAt),
      end: Date.parse(engagement.endedAt),
      who: charactersOf(engagement.kills),
    }))
    .sort((a, b) => a.start - b.start || a.engagement.id - b.engagement.id);

  const parent = nodes.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]!]!;
      index = parent[index]!;
    }
    return index;
  };
  const group = nodes.map((node) => ({
    start: node.start,
    end: node.end,
    systems: new Set([node.engagement.solarSystemID]),
  }));
  const links: UnitLink[] = [];

  for (let j = 0; j < nodes.length; j += 1) {
    for (let i = j - 1; i >= 0; i -= 1) {
      if (nodes[j]!.start - nodes[i]!.start > options.maxSpanMs) break;
      const link = linkBetween(nodes[i]!, nodes[j]!, topology, options);
      if (!link) continue;
      const ra = find(i);
      const rb = find(j);
      if (ra !== rb) {
        const merged = {
          start: Math.min(group[ra]!.start, group[rb]!.start),
          end: Math.max(group[ra]!.end, group[rb]!.end),
          systems: new Set([...group[ra]!.systems, ...group[rb]!.systems]),
        };
        if (
          merged.end - merged.start > options.maxSpanMs ||
          merged.systems.size > options.maxSystems
        ) {
          continue;
        }
        parent[rb] = ra;
        group[ra] = merged;
      }
      links.push(link);
    }
  }

  const members = new Map<number, Node[]>();
  nodes.forEach((node, index) => {
    const root = find(index);
    members.set(root, [...(members.get(root) ?? []), node]);
  });

  const battles: BattleUnit[] = [];
  for (const list of members.values()) {
    const ids = new Set(list.map((node) => node.engagement.id));
    const seen = new Set<number>();
    const kills: BattleKill[] = [];
    for (const node of list) {
      for (const kill of node.engagement.kills) {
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
    battles.push({
      id: kills[0]!.killmailID,
      level: 'battle',
      systems,
      startedAt: kills[0]!.time,
      endedAt: kills[kills.length - 1]!.time,
      kills,
      children: list.map((node) => unitOfEngagement(node.engagement)),
      links: links.filter((link) => ids.has(link.from) && ids.has(link.to)),
    });
  }
  battles.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
  return battles;
}
