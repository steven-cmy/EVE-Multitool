import { analyzeKills, type BattleUnit } from './analysis';
import { DEFAULT_BATTLE_OPTIONS, mergeBattles, type BattleOptions, type Topology } from './battle';
import { fetchWindow, type KillSource } from './discover';
import { clusterEngagements } from './engagement';
import { normalizeKills } from './normalize';
import { mergeOperations, type OperationOptions } from './operation';
import { relatedKillIds } from './related';
import { OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill, BattleKillmail } from './types';

/** 联盟 `a:ID` / 军团 `c:ID` → zKill 的实体过滤 */
export function entityOfParty(party: PartyKey): {
  type: 'allianceID' | 'corporationID';
  id: number;
} {
  const id = Number(party.slice(2));
  return { type: party.startsWith('a:') ? 'allianceID' : 'corporationID', id };
}

/** 各方里参战角色最多的几个联盟/军团：先挑最大的几拨，再在每拨里挑最大的几个 */
export function topParties(
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  sidesLimit = 2,
  perSide = 2,
): PartyKey[] {
  const members = new Map<PartyKey, Set<number>>();
  const add = (who: { allianceID?: number; corporationID?: number; characterID?: number }) => {
    const party = partyKeyOf(who);
    if (!party || !who.characterID) return;
    const set = members.get(party) ?? new Set<number>();
    set.add(who.characterID);
    members.set(party, set);
  };
  for (const kill of kills) {
    add(kill.victim);
    kill.attackers.forEach(add);
  }
  const bySide = new Map<string, PartyKey[]>();
  for (const party of members.keys()) {
    const side = assignment.get(party) ?? OTHER_SIDE;
    if (side === OTHER_SIDE) continue;
    bySide.set(side, [...(bySide.get(side) ?? []), party]);
  }
  const size = (parties: PartyKey[]) => parties.reduce((sum, p) => sum + members.get(p)!.size, 0);
  return [...bySide.values()]
    .sort((a, b) => size(b) - size(a))
    .slice(0, sidesLimit)
    .flatMap((parties) =>
      parties.sort((a, b) => members.get(b)!.size - members.get(a)!.size).slice(0, perSide),
    );
}

/** 对一组联盟/军团各取一遍时间窗内的击杀（跨星系），按击杀 ID 去重 */
export async function trackParties(
  source: KillSource,
  parties: PartyKey[],
  fromMs: number,
  toMs: number,
): Promise<BattleKillmail[]> {
  const byId = new Map<number, BattleKillmail>();
  for (const party of parties) {
    for (const kill of await fetchWindow(source, entityOfParty(party), fromMs, toMs)) {
      byId.set(kill.killmailID, kill);
    }
  }
  return [...byId.values()];
}

/** 战斗贴着窗口边缘不到这么久（追击能连上的最长间隔），就继续向外取 */
const EDGE_MS = DEFAULT_BATTLE_OPTIONS.chaseLongGapMs;

export interface ExpandInput {
  /** 起点：选中的遭遇 */
  seed: BattleUnit;
  /** 起点所在遭遇的击杀（含原有的）：用来挑要跟踪的各方 */
  kills: BattleKill[];
  /** 起点前后各向外多取多久 */
  marginMs: number;
  /** 用户给的源击杀：追击只算和它的两拨对上的交火；没有时用起点遭遇里的两拨 */
  focusKillID?: number;
  /** 追加的源击杀（可以在别的遭遇、别的星系）：它们所在遭遇的击杀并进来一起跟踪 */
  extraKills?: BattleKill[];
  /** 全部源击杀的 ID（含 focusKillID）；追击对每一封分别判断相关性后取并集 */
  focusKillIDs?: number[];
  now?: number;
}

export interface BattleExpansion {
  kills: BattleKill[];
  battles: BattleUnit[];
  /** 包含起点击杀的战斗 */
  selectedID?: number;
  fromMs: number;
  toMs: number;
  tracked: PartyKey[];
}

/**
 * 战斗层：对起点遭遇里最大的两拨、每拨最大的两个联盟/军团，取起点前后一段时间内它们在所有星系里的击杀，
 * 重新按星系聚类成遭遇，再按星门/投送/虫洞合并成战斗。
 */
export async function expandBattles(
  source: KillSource,
  input: ExpandInput,
  loadTopology: (systems: number[]) => Promise<Topology>,
  options: Partial<BattleOptions> & { maxExtensions?: number } = {},
): Promise<BattleExpansion> {
  const { seed, marginMs } = input;
  const now = input.now ?? Date.now();
  const base = new Map<number, BattleKill>();
  for (const kill of [...seed.kills, ...(input.extraKills ?? [])]) base.set(kill.killmailID, kill);
  const baseKills = [...base.values()];
  const baseTimes = baseKills.map((kill) => Date.parse(kill.time));
  const fromMs = Math.min(Date.parse(seed.startedAt), ...baseTimes) - marginMs;
  const toMs = Math.min(Math.max(Date.parse(seed.endedAt), ...baseTimes) + marginMs, now);

  const seedAnalysis = analyzeKills(baseKills);
  const tracked = topParties(baseKills, seedAnalysis.assignment);
  const byId = new Map<number, BattleKill>(base);
  const take = async (from: number, to: number) => {
    for (const kill of normalizeKills(await trackParties(source, tracked, from, to))) {
      byId.set(kill.killmailID, kill);
    }
  };

  let from = fromMs;
  let to = toMs;
  await take(from, to);
  const seedIDs = new Set(baseKills.map((kill) => kill.killmailID));
  // 追击只收"源击杀那两拨人对上"的交火（见 related.ts）；有多个源击杀时各自判断后取并集
  const wanted = new Set([...(input.focusKillIDs ?? []), ...(input.focusKillID ? [input.focusKillID] : [])]);
  const focus = baseKills.filter((kill) => wanted.has(kill.killmailID));
  const sourceGroups = focus.length ? focus.map((kill) => [kill]) : [seed.kills];
  const { maxExtensions = 6, ...battleOptions } = options;

  for (let round = 0; ; round += 1) {
    const everything = [...byId.values()].sort(
      (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
    );
    // 单封击杀也参与合并：追击链常常夹着只死了一艘的地点。
    // 按遭遇判断相关性：同一处交火里只要有一封击杀是这两拨对上的，整处都算
    const related = new Set<number>();
    for (const group of sourceGroups) {
      for (const id of relatedKillIds(everything, group)) related.add(id);
    }
    const engagements = clusterEngagements(everything, { minKills: 1 }).engagements.filter(
      (engagement) =>
        engagement.kills.some((kill) => related.has(kill.killmailID) || seedIDs.has(kill.killmailID)),
    );
    const keep = new Set(engagements.flatMap((e) => e.kills.map((kill) => kill.killmailID)));
    const kills = everything.filter((kill) => keep.has(kill.killmailID));
    const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
    const battles = mergeBattles(engagements, topology, battleOptions);
    const selected = battles.find((battle) =>
      battle.kills.some((kill) => seedIDs.has(kill.killmailID)),
    );
    // 选中的战斗贴着窗口边缘，说明还在继续：把那一侧再向外取一段
    const touchesStart = !!selected && Date.parse(selected.startedAt) - from < EDGE_MS;
    const touchesEnd = !!selected && to - Date.parse(selected.endedAt) < EDGE_MS && to < now;
    if (round < maxExtensions && (touchesStart || touchesEnd)) {
      if (touchesStart) {
        await take(from - marginMs, from);
        from -= marginMs;
      }
      if (touchesEnd) {
        const next = Math.min(to + marginMs, now);
        await take(to, next);
        to = next;
      }
      continue;
    }
    return { kills, battles, selectedID: selected?.id, fromMs: from, toMs: to, tracked };
  }
}

export interface OperationInput {
  /** 起点：选中的遭遇 */
  seed: BattleUnit;
  /** "我方"的联盟/军团（起点那一拨的全部成员） */
  ours: PartyKey[];
  /** 起点前后各向外取多久 */
  marginMs: number;
  now?: number;
}

export interface OperationExpansion {
  kills: BattleKill[];
  operations: BattleUnit[];
  battles: BattleUnit[];
  selectedID?: number;
  fromMs: number;
  toMs: number;
  tracked: PartyKey[];
}

/**
 * 行动层：只跟踪"我方"最大的几个联盟/军团在起点前后一段时间内的全部击杀，
 * 聚类成遭遇、合并成战斗，再按我方核心合并成行动。
 */
export async function expandOperations(
  source: KillSource,
  input: OperationInput,
  loadTopology: (systems: number[]) => Promise<Topology>,
  options: { battle?: Partial<BattleOptions>; operation?: Partial<OperationOptions> } = {},
): Promise<OperationExpansion> {
  const { seed, ours, marginMs } = input;
  const now = input.now ?? Date.now();
  const fromMs = Date.parse(seed.startedAt) - marginMs;
  const toMs = Math.min(Date.parse(seed.endedAt) + marginMs, now);

  const oursSet = new Set(ours);
  const assignment = new Map<PartyKey, string>(ours.map((party) => [party, 'ours']));
  const tracked = topParties(seed.kills, assignment, 1, 2).filter((party) => oursSet.has(party));
  const fetched = normalizeKills(await trackParties(source, tracked, fromMs, toMs));

  const byId = new Map<number, BattleKill>(seed.kills.map((kill) => [kill.killmailID, kill]));
  for (const kill of fetched) byId.set(kill.killmailID, kill);
  const kills = [...byId.values()].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );

  const { engagements } = clusterEngagements(kills, { minKills: 1 });
  const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
  const battles = mergeBattles(engagements, topology, options.battle);
  const operations = mergeOperations(battles, oursSet, options.operation);
  const seedIDs = new Set(seed.kills.map((kill) => kill.killmailID));
  const selected = operations.find((op) => op.kills.some((kill) => seedIDs.has(kill.killmailID)));
  return { kills, operations, battles, selectedID: selected?.id, fromMs, toMs, tracked };
}
