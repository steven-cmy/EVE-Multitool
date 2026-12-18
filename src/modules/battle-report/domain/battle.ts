import type { BattleUnit } from './analysis';
import { unitOfEngagement } from './analysis';
import { battleEnv, type BattleEnv } from './env';
import {
  clusterEngagements,
  isInternalKill,
  isNpcKill,
  isNpcOnly,
  NPC_CORPORATION_MAX_ID,
  killSides as sidesOfKill,
  type Engagement,
} from './engagement';
import { FightJudge } from './fought';
import type { BattleKill } from './types';

/**
 * 战斗（Battle）：把遭遇合并成"一场战斗"。
 * 同星系内多个地点按时间接近合并（只有一封击杀的孤立击杀也算一个地点，它常是追击链上的一环）；追击到别的星系/虫洞则看"星系之间走得通不通"加参战者重合。
 *
 * 两个遭遇之间有五种连法：
 * - 同星系：混战连续性（至少一个是混战，或被打的一方在对方出现过）加参战者重合与阵营相似度，
 *   另有原地接着打、整队再打、补刀、虫洞建筑被打几种；
 * - 星门：跳数 n 以内，且时间来得及；
 * - 跳桥：两端都是玩家主权 0.0、直线距离在跳桥射程内；
 * - 投送（跳跃/诱导传送）：光年距离近、低安/零安；killmail 看不到诱导信标，只能凭距离和重合推断；
 * - 虫洞：killmail 与 SDE 都没有虫洞连接，只能要求更高的参战者重合。
 *
 * 跨星系还要过两关：追击的是"打人的那批人"（阵营相似或攻击者跟过去），以及按整场战斗判断的参战方连续性。
 */

export interface Topology {
  /** 星门最短跳数；不可达或超过上限时 undefined */
  gateJumps(from: number, to: number): number | undefined;
  lightYears(from: number, to: number): number | undefined;
  /** 虫洞空间（J 开头的星系） */
  isWormhole(id: number): boolean;
  /** 能点诱导信标的星系（低安/零安） */
  canCyno(id: number): boolean;
  /** 玩家主权 0.0（安等为负、无势力归属、不含虫洞空间）：只有这里能架跳桥 */
  isSovNullsec(id: number): boolean;
}

export type LinkKind =
  | 'same-system'
  | 'gate'
  | 'bridge'
  | 'jump'
  | 'wormhole'
  | 'same-fleet'
  | 'regroup'
  | 'straggler'
  | 'same-spot'
  | 'residency'
  | 'same-sides'
  | 'same-sides-return'
  | 'manual';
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
  sameSystemTightOverlap: number;
  sameSystemMinShared: number;
  sameSystemLooseShared: number;
  minPartySimilarity: number;
  sameSystemHighSimilarity: number;
  sameSystemMidShared: number;
  sameSystemMidOverlap: number;
  sameSystemMidSimilarity: number;
  /** 同星系：至少一个是混战，或被打的一方在对方出现过，才连 */
  requireBrawlContinuity: boolean;
  /** 原地接着打 */
  sameSpotGapMs: number;
  sameSpotMinShared: number;
  sameSpotOverlap: number;
  sameSpotMaxDistanceMeters: number;
  /** 整队再打 */
  regroupGapMs: number;
  regroupMinShared: number;
  regroupOverlap: number;
  regroupPartySimilarity: number;
  /** 同样的两方接着打：间隔上限（游戏里 PvP 战斗计时器是 15 分钟） */
  sameSidesGapMs: number;
  /** 回场：同样的两方隔这么久之内回来再打，两边都有人回来就连（不限星系和路线） */
  returnGapMs: number;
  /** 补刀 */
  stragglerGapMs: number;
  stragglerMaxKills: number;
  stragglerMinMainKills: number;
  stragglerOverlap: number;
  stragglerMinShared: number;
  stragglerPartySimilarity: number;
  /** 虫洞建筑被打后，前后多久内的击杀算它掉出来的 */
  residencyWindowMs: number;
  chaseGapMs: number;
  chaseOverlap: number;
  /** 参战者重合达到 chaseLongOverlap 时，追击的间隔上限放宽到它（同一批人隔一会儿又出现） */
  chaseLongGapMs: number;
  chaseLongOverlap: number;
  /** 两个星系都不在虫洞空间、也没有星门/投送可达时，当作"可能经由虫洞"的重合门槛 */
  wormholeOverlap: number;
  /** 至少一端在虫洞空间时的重合门槛 */
  wormholeSpaceOverlap: number;
  /** 跨星系补刀：星门跳数和间隔上限 */
  crossStragglerMaxJumps: number;
  crossStragglerGapMs: number;
  /** 跨星系前置：阵营相似度，或后一处攻击者里有这么多人来自前一处 */
  crossPartySimilarity: number;
  crossMinAttackersShared: number;
  /** 跨星系：已合并的整场战斗里要有参战方连续性 */
  requireCrossContinuity: boolean;
  /** 没有星门可走的跳转 */
  noGateMaxGapMs: number;
  /** 跨星系连接：新遭遇离已经合并起来的整场最后一封最多隔多久（战斗计时器），并且要有共同角色 */
  crossMaxGapMs: number;
  noGateMinShared: number;
  noGatePartySimilarity: number;
  maxGateJumps: number;
  maxJumpLightYears: number;
  maxBridgeLightYears: number;
  maxSpanMs: number;
  maxSystems: number;
  /** 打到一半被 maxSpanMs 切断时的续上条件 */
  longFightMaxSpanMs: number;
  longFightGapMs: number;
  longFightOverlap: number;
  longFightPartySimilarity: number;
  /** 内部击杀单独处理；只有聚内部战斗时关掉 */
  separateInternal: boolean;
  /** 落单击杀挂回一场战斗时（见 `attachLoose`），离它在该星系的开始、结束最多隔多久 */
  internalPadMs: number;
  /** 虫洞驻地和建筑船型 */
  env: BattleEnv;
  /** 只用来聚拨、不参与合并的击杀：「两拨打过」要看整个星系，手里这批只是其中一部分时补上 */
  context?: BattleKill[];
}

export const DEFAULT_BATTLE_OPTIONS: BattleOptions = {
  sameSystemGapMs: 15 * 60_000,
  sameSystemOverlap: 0.2,
  sameSystemTightOverlap: 0.5,
  sameSystemMinShared: 2,
  sameSystemLooseShared: 5,
  minPartySimilarity: 0.4,
  sameSystemHighSimilarity: 0.7,
  sameSystemMidShared: 3,
  sameSystemMidOverlap: 0.35,
  sameSystemMidSimilarity: 0.3,
  requireBrawlContinuity: true,
  sameSidesGapMs: 15 * 60_000,
  returnGapMs: 60 * 60_000,
  sameSpotGapMs: 30 * 60_000,
  sameSpotMinShared: 5,
  sameSpotOverlap: 0.2,
  sameSpotMaxDistanceMeters: 10_000_000,
  regroupGapMs: 40 * 60_000,
  regroupMinShared: 8,
  regroupOverlap: 0.5,
  regroupPartySimilarity: 0.6,
  stragglerGapMs: 30 * 60_000,
  stragglerMaxKills: 3,
  stragglerMinMainKills: 10,
  stragglerOverlap: 0.67,
  stragglerMinShared: 2,
  stragglerPartySimilarity: 0.4,
  residencyWindowMs: 60 * 60_000,
  chaseGapMs: 30 * 60_000,
  chaseOverlap: 0.3,
  chaseLongGapMs: 60 * 60_000,
  chaseLongOverlap: 0.5,
  wormholeOverlap: 0.5,
  wormholeSpaceOverlap: 0.4,
  crossStragglerMaxJumps: 2,
  crossStragglerGapMs: 15 * 60_000,
  crossPartySimilarity: 0.4,
  crossMinAttackersShared: 2,
  requireCrossContinuity: true,
  noGateMaxGapMs: 30 * 60_000,
  crossMaxGapMs: 15 * 60_000,
  noGateMinShared: 5,
  noGatePartySimilarity: 0.6,
  maxGateJumps: 5,
  maxJumpLightYears: 10,
  maxBridgeLightYears: 5,
  maxSpanMs: 3 * 3_600_000,
  maxSystems: 5,
  longFightMaxSpanMs: 6 * 3_600_000,
  longFightGapMs: 10 * 60_000,
  longFightOverlap: 0.5,
  longFightPartySimilarity: 0.8,
  internalPadMs: 5 * 60_000,
  separateInternal: true,
  env: battleEnv,
};

interface StructureKill {
  at: number;
  attackers: Set<number>;
  attackerSides: Set<string>;
}

export interface Node {
  /** 纯 NPC 击杀的遭遇 */
  npc?: boolean;
  engagement: Engagement;
  start: number;
  end: number;
  who: Set<number>;
  /** 联盟（没联盟用军团）→ 出现次数，给阵营相似度用 */
  parties: Map<number, number>;
  /** 同星系连接用的阵营出现次数：不含蹲点吸收带进来的只挨打组织的损失 */
  localParties: Map<number, number>;
  kills: number;
  /** 有 characterID 的攻击者 */
  attackers: Set<number>;
  attackerSides: Set<string>;
  victimSides: Set<string>;
  /** 有阵营既打人又被打 */
  brawl: boolean;
  /** 有坐标的击杀的平均位置 */
  center?: [number, number, number];
  /** 被击毁的建筑 */
  structures: StructureKill[];
  /** 孤立的单封击杀 */
  single: boolean;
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

/** 一批击杀里各方的出现次数：有 characterID 的攻击者和受害者各记一次（受害者没有 characterID 也算），按联盟，没联盟用军团 */
export function partiesOf(kills: BattleKill[]): Map<number, number> {
  const parties = new Map<number, number>();
  const bump = (id: number | undefined) => {
    if (id) parties.set(id, (parties.get(id) ?? 0) + 1);
  };
  for (const kill of kills) {
    bump(kill.victim.allianceID ?? kill.victim.corporationID);
    for (const attacker of kill.attackers) {
      if (attacker.characterID) bump(attacker.allianceID ?? attacker.corporationID);
    }
  }
  return parties;
}

/** 两组"各方出现次数"的余弦相似度；任一为空返回 0 */
export function partySimilarity(
  a: ReadonlyMap<number, number>,
  b: ReadonlyMap<number, number>,
): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [key, value] of small) dot += value * (large.get(key) ?? 0);
  let normA = 0;
  for (const value of a.values()) normA += value * value;
  let normB = 0;
  for (const value of b.values()) normB += value * value;
  return dot / Math.sqrt(normA * normB);
}

/** 共同角色数 / 较小一方的角色数 */
export function overlapRatio(a: ReadonlySet<number>, b: ReadonlySet<number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  return sharedCount(a, b) / Math.min(a.size, b.size);
}

const sharedCount = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): number => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const id of small) {
    if (large.has(id)) shared += 1;
  }
  return shared;
};

const intersects = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean => {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const id of small) if (large.has(id)) return true;
  return false;
};

const orgOf = (who: { allianceID?: number; corporationID?: number }) =>
  who.allianceID ?? who.corporationID;

/** 蹲点吸收带进来的只挨打的组织：这处交火里只在被吸收的击杀里当受害者，从不出手 */
function campVictims(engagement: Engagement): Set<number> {
  const found = new Set<number>();
  const absorbed = new Set(engagement.campAbsorbedKillIds);
  if (!absorbed.size) return found;
  const others = new Set<number | undefined>();
  for (const kill of engagement.kills) {
    for (const attacker of kill.attackers) others.add(orgOf(attacker));
    if (!absorbed.has(kill.killmailID)) others.add(orgOf(kill.victim));
  }
  for (const kill of engagement.kills) {
    const org = orgOf(kill.victim);
    if (org && absorbed.has(kill.killmailID) && !others.has(org)) found.add(org);
  }
  return found;
}

/** 由遭遇算出连接判断要用的各项；`single` 表示它是孤立的单封击杀 */
export function makeNode(engagement: Engagement, env: BattleEnv = battleEnv, single = false): Node {
  const attackers = new Set<number>();
  const attackerSides = new Set<string>();
  const victimSides = new Set<string>();
  const structures: StructureKill[] = [];
  let sum: [number, number, number] = [0, 0, 0];
  let located = 0;
  for (const kill of engagement.kills) {
    const killAttackers = new Set<number>();
    const killSides = new Set<string>();
    const of = sidesOfKill(kill, env);
    for (const attacker of kill.attackers) {
      if (attacker.characterID) {
        attackers.add(attacker.characterID);
        killAttackers.add(attacker.characterID);
      }
      const side = of.attacker(attacker);
      if (side) {
        attackerSides.add(side);
        killSides.add(side);
      }
    }
    if (of.victim) victimSides.add(of.victim);
    if (kill.position) {
      sum = [sum[0] + kill.position.x, sum[1] + kill.position.y, sum[2] + kill.position.z];
      located += 1;
    }
    if (env.structureTypeIDs.has(kill.victim.shipTypeID)) {
      structures.push({
        at: Date.parse(kill.time),
        attackers: killAttackers,
        attackerSides: killSides,
      });
    }
  }
  let brawl = false;
  for (const side of attackerSides) {
    if (victimSides.has(side)) {
      brawl = true;
      break;
    }
  }
  const parties = partiesOf(engagement.kills);
  const ignored = campVictims(engagement);
  const localParties = ignored.size
    ? partiesOf(engagement.kills.filter((kill) => !ignored.has(orgOf(kill.victim) ?? 0)))
    : parties;
  return {
    engagement,
    start: Date.parse(engagement.startedAt),
    end: Date.parse(engagement.endedAt),
    who: charactersOf(engagement.kills),
    parties,
    localParties,
    kills: engagement.kills.length,
    attackers,
    attackerSides,
    victimSides,
    brawl,
    npc: engagement.kills.every(isNpcKill),
    center: located > 0 ? [sum[0] / located, sum[1] / located, sum[2] / located] : undefined,
    structures,
    single,
  };
}

/** 同星系：被击毁的建筑和它前后一小时内的损失是同一件事（虫洞里没有资产安全，建筑被打掉后里面的船会掉出来） */
function residencyBetween(a: Node, b: Node, options: BattleOptions): boolean {
  const systemID = a.engagement.solarSystemID;
  if (!options.env.isResidentialWormhole(systemID)) return false;
  for (const [owner, other] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const structure of owner.structures) {
      const distance =
        other.start > structure.at
          ? other.start - structure.at
          : structure.at > other.end
            ? structure.at - other.end
            : 0;
      if (distance > options.residencyWindowMs) continue;
      if (!intersects(other.attackers, structure.attackers)) continue;
      if (intersects(other.victimSides, structure.attackerSides)) continue;
      return true;
    }
  }
  return false;
}

/** 同星系的混战连续性：至少一个是混战，或后一个的受害者阵营在前一个出现过，或前一个的受害者阵营在后一个的攻击者里 */
function brawlContinuity(a: Node, b: Node): boolean {
  if (a.brawl || b.brawl) return true;
  for (const side of b.victimSides) {
    if (a.attackerSides.has(side) || a.victimSides.has(side)) return true;
  }
  return intersects(a.victimSides, b.attackerSides);
}

const distanceBetween = (a: [number, number, number], b: [number, number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * 续战：同一星系、间隔不超过 `sameSidesGapMs`，后一处里互相打的某两拨在前一处就打过。
 * 两个参数先后不限。区间查询的合并和单封入口的收集共用这一条。
 */
export function isRematch(
  a: Node,
  b: Node,
  options: Pick<BattleOptions, 'sameSidesGapMs'> = DEFAULT_BATTLE_OPTIONS,
  judge?: FightJudge,
): boolean {
  if (a.engagement.solarSystemID !== b.engagement.solarSystemID || a.npc || b.npc) return false;
  const gapMs = Math.max(0, Math.max(a.start, b.start) - Math.min(a.end, b.end));
  if (gapMs > options.sameSidesGapMs) return false;
  const [before, now] = a.start <= b.start ? [a, b] : [b, a];
  const used =
    judge ?? new FightJudge([...before.engagement.kills, ...now.engagement.kills], battleEnv);
  return !!used.fought(before.engagement.kills, now.engagement.kills, { requireReturn: false });
}

/** 两个遭遇（a 不晚于 b 开始）之间能不能连，能的话给出怎么连 */
export function linkBetween(
  a: Node,
  b: Node,
  topology: Topology,
  options: BattleOptions,
  judge?: FightJudge,
): UnitLink | undefined {
  const gapMs = Math.max(0, b.start - a.end);
  const systemA = a.engagement.solarSystemID;
  const systemB = b.engagement.solarSystemID;
  const from = a.engagement.id;
  const to = b.engagement.id;

  const widest = Math.max(
    options.regroupGapMs,
    options.chaseLongGapMs,
    options.sameSpotGapMs,
    options.residencyWindowMs,
  );
  if (gapMs > widest) return undefined;

  // NPC 击杀只和 NPC 击杀连
  if (!!a.npc !== !!b.npc) return undefined;

  const shared = sharedCount(a.who, b.who);
  const smaller = Math.min(a.who.size, b.who.size);
  const overlap = smaller === 0 ? 0 : shared / smaller;
  const base = { from, to, overlap, gapMs };
  let similarity: number | undefined;
  const sim = () =>
    (similarity ??=
      systemA === systemB
        ? partySimilarity(a.localParties, b.localParties)
        : partySimilarity(a.parties, b.parties));
  const small = Math.min(a.kills, b.kills);
  const big = Math.max(a.kills, b.kills);

  if (systemA === systemB) {
    if (residencyBetween(a, b, options)) {
      return { ...base, kind: 'residency', confidence: 'high' };
    }
    // 同样的两方接着打：不要求共同角色和混战，所以混战连续性没过也算
    const sameSidesLink = isRematch(a, b, options, judge)
      ? ({ ...base, kind: 'same-sides', confidence: 'medium' } as const)
      : undefined;
    if (options.requireBrawlContinuity && !brawlContinuity(a, b)) return sameSidesLink;

    if (gapMs <= options.sameSystemGapMs) {
      const near =
        (shared >= options.sameSystemMinShared &&
          overlap >= options.sameSystemTightOverlap &&
          sim() >= options.minPartySimilarity) ||
        (shared >= options.sameSystemLooseShared && overlap >= options.sameSystemOverlap) ||
        (shared >= 1 &&
          overlap >= options.sameSystemOverlap &&
          sim() >= options.sameSystemHighSimilarity) ||
        (shared >= options.sameSystemMidShared &&
          overlap >= options.sameSystemMidOverlap &&
          sim() >= options.sameSystemMidSimilarity);
      if (near) return { ...base, kind: 'same-system', confidence: 'high' };
    }
    if (
      a.center &&
      b.center &&
      gapMs <= options.sameSpotGapMs &&
      shared >= options.sameSpotMinShared &&
      overlap >= options.sameSpotOverlap &&
      distanceBetween(a.center, b.center) <= options.sameSpotMaxDistanceMeters
    ) {
      return { ...base, kind: 'same-spot', confidence: 'medium' };
    }
    if (
      gapMs <= options.regroupGapMs &&
      shared >= options.regroupMinShared &&
      overlap >= options.regroupOverlap &&
      sim() >= options.regroupPartySimilarity
    ) {
      return { ...base, kind: 'regroup', confidence: 'medium' };
    }
    if (
      small <= options.stragglerMaxKills &&
      big >= options.stragglerMinMainKills &&
      gapMs <= options.stragglerGapMs &&
      shared >= options.stragglerMinShared &&
      overlap >= options.stragglerOverlap &&
      sim() >= options.stragglerPartySimilarity
    ) {
      return { ...base, kind: 'straggler', confidence: 'medium' };
    }
    return sameSidesLink;
  }

  const jumps = topology.gateJumps(systemA, systemB);
  if (
    jumps !== undefined &&
    jumps <= options.crossStragglerMaxJumps &&
    gapMs <= options.crossStragglerGapMs &&
    small <= options.stragglerMaxKills &&
    big >= options.stragglerMinMainKills &&
    shared >= options.stragglerMinShared &&
    overlap >= options.stragglerOverlap
  ) {
    return { ...base, kind: 'straggler', confidence: 'medium', jumps };
  }

  // 追击是"打人的那批人"跟过去了
  if (sim() < options.crossPartySimilarity) {
    let attackersShared = 0;
    for (const id of b.attackers) if (a.who.has(id)) attackersShared += 1;
    if (attackersShared < options.crossMinAttackersShared) return undefined;
  }

  const gapLimit =
    overlap >= options.chaseLongOverlap
      ? Math.max(options.chaseGapMs, options.chaseLongGapMs)
      : options.chaseGapMs;
  if (gapMs > gapLimit) return undefined;

  if (
    jumps !== undefined &&
    jumps <= options.maxGateJumps &&
    overlap >= options.chaseOverlap
  ) {
    return { ...base, kind: 'gate', confidence: 'high', jumps };
  }

  const lightYears = topology.lightYears(systemA, systemB);
  if (
    lightYears !== undefined &&
    lightYears <= options.maxBridgeLightYears &&
    topology.isSovNullsec(systemA) &&
    topology.isSovNullsec(systemB) &&
    overlap >= options.chaseOverlap
  ) {
    return { ...base, kind: 'bridge', confidence: 'medium', lightYears };
  }

  if (
    lightYears !== undefined &&
    lightYears <= options.maxJumpLightYears &&
    topology.canCyno(systemB) &&
    overlap >= options.chaseOverlap
  ) {
    return { ...base, kind: 'jump', confidence: 'medium', lightYears };
  }

  const wormholeSpace = topology.isWormhole(systemA) || topology.isWormhole(systemB);
  const needed = wormholeSpace ? options.wormholeSpaceOverlap : options.wormholeOverlap;
  if (
    gapMs <= options.noGateMaxGapMs &&
    overlap >= needed &&
    (shared >= options.noGateMinShared || sim() >= options.noGatePartySimilarity)
  ) {
    return { ...base, kind: 'wormhole', confidence: 'low' };
  }
  return undefined;
}

interface Group {
  start: number;
  end: number;
  systems: Set<number>;
  members: number[];
  attackerSides: Set<string>;
  victimSides: Set<string>;
}

const singleEngagement = (kill: BattleKill): Engagement => ({
  id: kill.killmailID,
  solarSystemID: kill.solarSystemID,
  startedAt: kill.time,
  endedAt: kill.time,
  kills: [kill],
});

/**
 * 把遭遇合并成战斗；一个遭遇没有任何连接时也单独成一场战斗。
 * `isolated` 里的单封击杀各作为一个只有 1 封的节点参与连接；最后只由单封节点构成的战斗不输出，
 * 调用方用 `leftoverIsolated` 把它们留在孤立击杀里。
 * 其中的内部击杀不建节点：战斗全部合并完后，才按 `attachInternal` 挂到某一场里；
 * 内部击杀另外整体聚成内部战斗（`internalBattles`），再从里面摘掉挂走的。
 */
export function mergeBattles(
  engagements: Engagement[],
  topology: Topology,
  overrides: Partial<BattleOptions> = {},
  isolated: BattleKill[] = [],
): BattleUnit[] {
  const options = { ...DEFAULT_BATTLE_OPTIONS, ...overrides };
  const nodes: Node[] = [
    ...engagements.map((engagement) => makeNode(engagement, options.env)),
    ...isolated
      .filter((kill) => !options.separateInternal || !isInternalKill(kill))
      .map((kill) => makeNode(singleEngagement(kill), options.env, true)),
  ].sort((a, b) => a.start - b.start || a.engagement.id - b.engagement.id);

  const parent = nodes.map((_, index) => index);
  const find = (index: number): number => {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]!]!;
      index = parent[index]!;
    }
    return index;
  };
  const group: Group[] = nodes.map((node, index) => ({
    start: node.start,
    end: node.end,
    systems: new Set([node.engagement.solarSystemID]),
    members: [index],
    attackerSides: new Set(node.attackerSides),
    victimSides: new Set(node.victimSides),
  }));
  const links: UnitLink[] = [];
  const judge = new FightJudge(
    [...(options.context ?? []), ...nodes.flatMap((node) => node.engagement.kills)],
    options.env,
  );
  const killsOf = (g: Group) => g.members.flatMap((index) => nodes[index]!.engagement.kills);

  const whoOf = (g: Group) => {
    const ids = new Set<number>();
    for (const index of g.members) for (const id of nodes[index]!.who) ids.add(id);
    return ids;
  };
  const partiesOfGroup = (g: Group) => {
    const parties = new Map<number, number>();
    for (const index of g.members) {
      for (const [key, value] of nodes[index]!.parties) {
        parties.set(key, (parties.get(key) ?? 0) + value);
      }
    }
    return parties;
  };

  /** 打到一半被时间上限切断：跨度在 6 小时内，间隔短、人几乎一样、阵营几乎一样才放行 */
  const longFightAllowed = (x: Group, y: Group, span: number): boolean => {
    if (span > options.longFightMaxSpanMs) return false;
    const [earlier, later] = x.start <= y.start ? [x, y] : [y, x];
    if (later.start - earlier.end > options.longFightGapMs) return false;
    if (overlapRatio(whoOf(earlier), whoOf(later)) < options.longFightOverlap) return false;
    return (
      partySimilarity(partiesOfGroup(earlier), partiesOfGroup(later)) >=
      options.longFightPartySimilarity
    );
  };

  /** 跨星系连接还要赶在整场的战斗计时器内，并且至少有一个角色在整场里出现过 */
  const crossInTime = (g: Group, node: Node): boolean =>
    node.start - g.end <= options.crossMaxGapMs && intersects(node.who, whoOf(g));

  /** 跨星系连接要求新遭遇里互相打的两拨在已合并的整场里打过，两边都有人回来 */
  const crossContinuity = (g: Group, node: Node): boolean => {
    // 纯 NPC 击杀之间没有「两拨」：按阵营有没有出现过判断
    if (node.npc) {
      return (
        intersects(node.victimSides, g.attackerSides) ||
        intersects(node.victimSides, g.victimSides) ||
        intersects(node.attackerSides, g.victimSides)
      );
    }
    return !!judge.fought(killsOf(g), node.engagement.kills, { requireReturn: true });
  };

  for (let j = 0; j < nodes.length; j += 1) {
    for (let i = j - 1; i >= 0; i -= 1) {
      // 3 小时以上的跨度只有「打到一半被切断」能续上，这时前一个遭遇本身就很长
      if (nodes[j]!.start - nodes[i]!.start > options.longFightMaxSpanMs) break;
      const link = linkBetween(nodes[i]!, nodes[j]!, topology, options, judge);
      if (!link) continue;
      const ra = find(i);
      const rb = find(j);
      const cross = nodes[i]!.engagement.solarSystemID !== nodes[j]!.engagement.solarSystemID;
      if (cross && ra !== rb && !crossInTime(group[ra]!, nodes[j]!)) continue;
      if (cross && options.requireCrossContinuity && !crossContinuity(group[ra]!, nodes[j]!)) {
        continue;
      }
      if (ra !== rb) {
        const merged = {
          start: Math.min(group[ra]!.start, group[rb]!.start),
          end: Math.max(group[ra]!.end, group[rb]!.end),
          systems: new Set([...group[ra]!.systems, ...group[rb]!.systems]),
        };
        const span = merged.end - merged.start;
        if (merged.systems.size > options.maxSystems) continue;
        if (span > options.maxSpanMs && !longFightAllowed(group[ra]!, group[rb]!, span)) continue;
        parent[rb] = ra;
        group[ra] = {
          ...merged,
          members: [...group[ra]!.members, ...group[rb]!.members],
          attackerSides: new Set([...group[ra]!.attackerSides, ...group[rb]!.attackerSides]),
          victimSides: new Set([...group[ra]!.victimSides, ...group[rb]!.victimSides]),
        };
      }
      links.push(link);
    }
  }

  const members = new Map<number, Node[]>();
  nodes.forEach((node, index) => {
    const root = find(index);
    members.set(root, [...(members.get(root) ?? []), node]);
  });
  const joined = joinReturningSides([...members.values()], links, judge, options);

  const battles: BattleUnit[] = [];
  for (const list of joined) {
    if (list.length === 1 && list[0]!.single) continue;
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
  if (!options.separateInternal) return battles;
  const internal = isolated.filter(isInternalKill);
  const merged = attachLoose(battles, isolated, topology, options);
  const attached = new Set(merged.flatMap((battle) => battle.kills.map((k) => k.killmailID)));
  if (internal.length) merged.push(...internalBattles(internal, attached, topology, overrides));
  return merged.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id - b.id);
}

/**
 * 全部内部击杀按和普通击杀同一套规则彼此聚成战斗，再摘掉已挂回真实战斗的（`attached`）；
 * 摘完不重新合并，剩下不到 2 封的不算。
 */
function internalBattles(
  kills: BattleKill[],
  attached: ReadonlySet<number>,
  topology: Topology,
  overrides: Partial<BattleOptions>,
): BattleUnit[] {
  const env = overrides.env ?? DEFAULT_BATTLE_OPTIONS.env;
  const { engagements, isolated } = clusterEngagements(
    kills.map((kill) => ({ ...kill, internalBattle: true })),
    { env, isResidentialWormhole: env.isResidentialWormhole, separateInternal: false },
  );
  const options = { ...overrides, context: undefined, separateInternal: false };
  return mergeBattles(engagements, topology, options, isolated)
    .flatMap((battle) => without(battle, attached))
    .filter((battle) => battle.kills.length > 1)
    .map((battle) => {
      const split = new Map(splitInternalSides(battle.kills).map((k) => [k.killmailID, k]));
      const apply = (unit: BattleUnit): BattleUnit => ({
        ...unit,
        internal: true,
        kills: unit.kills.map((kill) => split.get(kill.killmailID)!),
      });
      return { ...apply(battle), children: battle.children?.map(apply) };
    });
}

/** 摘掉一些击杀后的单元：编号、起止时间、星系和下级跟着剩下的击杀走；摘空了返回空 */
function without(unit: BattleUnit, removed: ReadonlySet<number>): BattleUnit[] {
  const kills = unit.kills.filter((kill) => !removed.has(kill.killmailID));
  if (!kills.length) return [];
  if (kills.length === unit.kills.length) return [unit];
  const children = unit.children?.flatMap((child) => without(child, removed));
  const ids = new Set(children?.map((child) => child.id));
  return [
    {
      ...unit,
      id: kills[0]!.killmailID,
      systems: [...new Set(kills.map((kill) => kill.solarSystemID))],
      startedAt: kills[0]!.time,
      endedAt: kills[kills.length - 1]!.time,
      kills,
      children,
      links: unit.links?.filter((link) => ids.has(link.from) && ids.has(link.to)),
    },
  ];
}

/**
 * 内部战斗的归属键：参战的有几个军团时按军团分；只有一个军团时按人分两方，
 * 有损失的玩家一方（`c:ID`），只开火没损失的玩家一方（`c:ID~2`）。
 * 出手的人个个都有损失时分不出这两方，每个飞行员各算一方（`p:角色ID`）。
 */
function splitInternalSides(kills: BattleKill[]): BattleKill[] {
  const corporations = new Set<number>();
  const losers = new Set<number>();
  for (const kill of kills) {
    for (const who of [kill.victim, ...kill.attackers]) {
      if (who.characterID && who.corporationID) corporations.add(who.corporationID);
    }
    if (kill.victim.characterID) losers.add(kill.victim.characterID);
  }
  const perPilot =
    corporations.size === 1 &&
    kills.every((kill) =>
      kill.attackers.every((who) => !who.characterID || losers.has(who.characterID)),
    );
  const keyOf = (who: { corporationID?: number; characterID?: number }, lost: boolean) => {
    if (perPilot && who.characterID) return `p:${who.characterID}`;
    if (!who.corporationID) return undefined;
    const shooterOnly =
      corporations.size === 1 && !lost && !(who.characterID && losers.has(who.characterID));
    return `c:${who.corporationID}${shooterOnly ? '~2' : ''}`;
  };
  return kills.map((kill) => ({
    ...kill,
    ...(perPilot ? { perPilot } : {}),
    victim: { ...kill.victim, party: keyOf(kill.victim, true) },
    attackers: kill.attackers.map((who) => ({ ...who, party: keyOf(who, false) })),
  }));
}

const byTime = (a: BattleKill, b: BattleKill) =>
  Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID;

/** 时间点离一段时间多远；落在里面为 0 */
const awayFrom = (at: number, [start, end]: [number, number]) => Math.max(start - at, at - end, 0);

/** 攻击方只有玩家组织的建筑时，建筑所属的军团/联盟；其他击杀返回空 */
function structureOwners(kill: BattleKill, env: BattleEnv): number[] {
  const owned = kill.attackers.every(
    (who) =>
      !who.characterID &&
      !!env.nonPilotTypeIDs?.has(who.shipTypeID ?? 0) &&
      (!!who.allianceID || (who.corporationID ?? 0) >= NPC_CORPORATION_MAX_ID),
  );
  if (!owned || isInternalKill(kill) || kill.zkb?.awox) return [];
  return kill.attackers.map((who) => orgOf(who)!);
}

const aloneCache = new WeakMap<BattleKill[], { size: number; ids: Set<number> }>();

/**
 * 周围的全部击杀按默认规则合并后仍不在任何战斗里的击杀；没有周围击杀时返回空。
 * 周围击杀里没有的单封也按落单算。
 */
function aloneIn(
  singles: BattleUnit[],
  topology: Topology,
  options: BattleOptions,
): Set<number> | undefined {
  const { context, env } = options;
  if (!context?.length) return undefined;
  let found = aloneCache.get(context);
  if (found?.size !== context.length) {
    const kills = context.filter((kill) => !isInternalKill(kill));
    const { engagements, isolated } = clusterEngagements(kills, {
      env,
      isResidentialWormhole: env.isResidentialWormhole,
    });
    const together = mergeBattles(
      engagements,
      topology,
      { ...options, context: undefined, separateInternal: false },
      isolated,
    ).filter((battle) => battle.kills.length > 1);
    const used = new Set(together.flatMap((battle) => battle.kills.map((k) => k.killmailID)));
    found = {
      size: context.length,
      ids: new Set(kills.map((k) => k.killmailID).filter((id) => !used.has(id))),
    };
    aloneCache.set(context, found);
  }
  const known = new Set(context.map((kill) => kill.killmailID));
  const ids = new Set(found.ids);
  for (const battle of singles) {
    const id = battle.kills[0]!.killmailID;
    if (!known.has(id)) ids.add(id);
  }
  return ids;
}

interface Target {
  battle: BattleUnit;
  /** 参战的军团/联盟和飞行员 */
  orgs: Set<number>;
  pilots: Set<number>;
  /** 星系 → 这场在那里的开始和结束 */
  spans: Map<number, [number, number]>;
  found: BattleKill[];
}

function targetOf(battle: BattleUnit): Target {
  const target: Target = {
    battle,
    orgs: new Set(),
    pilots: new Set(),
    spans: new Map(),
    found: [],
  };
  for (const kill of battle.kills) {
    const at = Date.parse(kill.time);
    const [start, end] = target.spans.get(kill.solarSystemID) ?? [at, at];
    target.spans.set(kill.solarSystemID, [Math.min(start, at), Math.max(end, at)]);
    for (const who of [kill.victim, ...kill.attackers.filter((a) => a.characterID)]) {
      const org = orgOf(who);
      if (org) target.orgs.add(org);
      if (who.characterID) target.pilots.add(who.characterID);
    }
  }
  return target;
}

/**
 * 战斗都合并完后，把落单的几类击杀挂回某一场：同星系、时间在这场该星系的开始和结束前后
 * `internalPadMs` 内，多场时取时间最近的。只加进击杀列表（和时间最近的那处交火），
 * 不改战斗的编号、起止时间和连接。
 * - 内部击杀：受害者的组织是这场的参战方；
 * - 没进任何战斗的单封：攻击者里有这场出现过的飞行员（同一伙人在星系另一处打别人）；
 * - 只有建筑动手的击杀（单封或只由这类击杀组成的战斗里的）：建筑所属组织是这场的参战方。
 *   这类击杀（含本来就在场内的）记作所属一方的击杀，不再算 NPC。
 * 返回新的战斗列表：被挪空的战斗去掉。
 */
function attachLoose(
  battles: BattleUnit[],
  isolated: BattleKill[],
  topology: Topology,
  options: BattleOptions,
): BattleUnit[] {
  const { env, internalPadMs: padMs } = options;
  const byStructure = (kill: BattleKill) => structureOwners(kill, env).length > 0;
  // 单封入口里落单击杀也各成一场；那里手上的击杀不全，要在整个星系的击杀里也落单才算
  const singles = battles.filter((battle) => battle.kills.length === 1);
  const alone = singles.length ? aloneIn(singles, topology, options) : undefined;
  // 可能整个挪走的：只有建筑击杀的战斗，以及落单的 1 封
  const sources = new Set(
    battles.filter(
      (battle) =>
        battle.kills.every(byStructure) ||
        (battle.kills.length === 1 && (!alone || alone.has(battle.kills[0]!.killmailID))),
    ),
  );
  const targets = battles
    .filter((battle) => !battle.kills.every(byStructure) && !isNpcOnly(battle.kills))
    .map(targetOf);
  const used = new Set(battles.flatMap((battle) => battle.kills.map((k) => k.killmailID)));
  const loose = [
    ...isolated.filter((kill) => !used.has(kill.killmailID)),
    ...[...sources].flatMap((battle) => battle.kills),
  ].sort(byTime);

  const moved = new Set<number>();
  /** 挂到时间最近的、接受它的那一场 */
  const attach = (kill: BattleKill, accepts: (target: Target) => boolean) => {
    const at = Date.parse(kill.time);
    let best: Target | undefined;
    let bestAway = Infinity;
    for (const target of targets) {
      // 自己和已经整个挪走的那场不算
      if (target.battle.kills.some((k) => k.killmailID === kill.killmailID)) continue;
      if (target.battle.kills.every((k) => moved.has(k.killmailID))) continue;
      const span = target.spans.get(kill.solarSystemID);
      if (!span || !accepts(target)) continue;
      const away = awayFrom(at, span);
      if (away <= padMs && away < bestAway) {
        best = target;
        bestAway = away;
      }
    }
    if (!best) return;
    best.found.push(kill);
    moved.add(kill.killmailID);
  };

  // 先挂同伙和建筑的（只挂进 2 封以上的战斗），再挂内部击杀
  for (const kill of loose) {
    if (isInternalKill(kill)) continue;
    const owners = structureOwners(kill, env);
    if (owners.length) {
      attach(kill, (t) => t.battle.kills.length > 1 && owners.some((org) => t.orgs.has(org)));
    } else if (!isNpcKill(kill) && !kill.zkb?.awox) {
      attach(
        kill,
        (t) =>
          t.battle.kills.length > 1 &&
          kill.attackers.some((who) => !!who.characterID && t.pilots.has(who.characterID)),
      );
    }
  }
  for (const kill of loose) {
    const org = orgOf(kill.victim);
    if (org && isInternalKill(kill)) attach(kill, (t) => t.orgs.has(org));
  }

  const left = battles.flatMap((battle) =>
    sources.has(battle) && battle.kills.some((k) => moved.has(k.killmailID))
      ? without(battle, moved)
      : [battle],
  );
  for (const { battle, orgs, found } of targets) {
    const owned = (kill: BattleKill) =>
      structureOwners(kill, env).some((org) => orgs.has(org))
        ? { ...kill, byStructure: true }
        : kill;
    battle.kills = [...battle.kills, ...found].sort(byTime);
    for (const kill of found) {
      const at = Date.parse(kill.time);
      const away = (unit: BattleUnit) =>
        awayFrom(at, [Date.parse(unit.startedAt), Date.parse(unit.endedAt)]);
      const [child] = (battle.children ?? [])
        .filter((unit) => unit.systems[0] === kill.solarSystemID)
        .sort((a, b) => away(a) - away(b));
      if (child) child.kills = [...child.kills, kill].sort(byTime);
    }
    battle.kills = battle.kills.map(owned);
    for (const child of battle.children ?? []) child.kills = child.kills.map(owned);
  }
  return left;
}

/** 两边回来的人都不少于这个数的场次，优先接 */
const SOLID_RETURN = 2;

/**
 * 回场：按开始时间看每一组，能接到前面某一组后面就并进去（两边各自整队后回来再打）。
 * 组内原有的连接不变，新连接记进 `links`。
 */
function joinReturningSides(
  groups: Node[][],
  links: UnitLink[],
  judge: FightJudge,
  options: BattleOptions,
): Node[][] {
  interface Round {
    nodes: Node[];
    kills: BattleKill[];
    start: number;
    end: number;
    systems: Set<number>;
  }
  const rounds: Round[] = groups
    .map((list) => ({
      nodes: list,
      kills: list.flatMap((node) => node.engagement.kills),
      start: Math.min(...list.map((node) => node.start)),
      end: Math.max(...list.map((node) => node.end)),
      systems: new Set(list.map((node) => node.engagement.solarSystemID)),
    }))
    .sort((a, b) => a.start - b.start || a.nodes[0]!.engagement.id - b.nodes[0]!.engagement.id);

  const done: Round[] = [];
  for (const next of rounds) {
    // 能接好几场时只接一场：优先两边都回来至少 2 人的，再取时间上最近的
    let best: { round: Round; gap: number; overlap: number; solid: boolean } | undefined;
    for (const round of next.nodes[0]!.npc ? [] : done) {
      const gap = next.start - round.end;
      if (round.nodes[0]!.npc || gap <= 0 || gap > options.returnGapMs) continue;
      if (Math.max(next.end, round.end) - round.start > options.maxSpanMs) continue;
      if (new Set([...round.systems, ...next.systems]).size > options.maxSystems) continue;
      // 任意一对之前打过、两边都有人回来就算，不只看新一段打得最多的那一对
      const found = judge.fought(round.kills, next.kills, { requireReturn: true, rejoin: true });
      if (!found?.returns) continue;
      const [x, y] = found.returns;
      const solid = Math.min(x.count, y.count) >= SOLID_RETURN;
      if (!best || (solid && !best.solid) || (solid === best.solid && gap < best.gap)) {
        const total = x.count + y.count;
        const overlap = total / (Math.min(x.before, x.now) + Math.min(y.before, y.now) || 1);
        best = { round, gap, overlap, solid };
      }
    }
    if (!best) {
      done.push(next);
      continue;
    }
    const into = best.round;
    const last = into.nodes.reduce((a, b) => (b.end >= a.end ? b : a));
    const first = next.nodes.reduce((a, b) => (b.start < a.start ? b : a));
    links.push({
      from: last.engagement.id,
      to: first.engagement.id,
      kind: 'same-sides-return',
      confidence: 'medium',
      overlap: Math.min(1, best.overlap),
      gapMs: next.start - into.end,
    });
    into.nodes = [...into.nodes, ...next.nodes];
    into.kills = [...into.kills, ...next.kills];
    into.end = Math.max(into.end, next.end);
    for (const system of next.systems) into.systems.add(system);
  }
  return done.map((round) =>
    round.nodes.sort((a, b) => a.start - b.start || a.engagement.id - b.engagement.id),
  );
}

/** 孤立击杀里没被并进任何战斗的那些 */
export function leftoverIsolated(isolated: BattleKill[], battles: BattleUnit[]): BattleKill[] {
  const used = new Set<number>();
  for (const battle of battles) for (const kill of battle.kills) used.add(kill.killmailID);
  return isolated.filter((kill) => !used.has(kill.killmailID));
}
