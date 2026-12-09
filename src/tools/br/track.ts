import { analyzeKills, type BattleUnit } from './analysis';
import { mergeBattles, type BattleOptions, type Topology } from './battle';
import { fetchWindow, type KillSource } from './discover';
import { clusterEngagements } from './engagement';
import { normalizeKills } from './normalize';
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

export interface ExpandInput {
  /** 起点：选中的遭遇 */
  seed: BattleUnit;
  /** 起点所在遭遇的击杀（含原有的）：用来挑要跟踪的各方 */
  kills: BattleKill[];
  /** 起点前后各向外多取多久 */
  marginMs: number;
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
  options: Partial<BattleOptions> = {},
): Promise<BattleExpansion> {
  const { seed, marginMs } = input;
  const now = input.now ?? Date.now();
  const fromMs = Date.parse(seed.startedAt) - marginMs;
  const toMs = Math.min(Date.parse(seed.endedAt) + marginMs, now);

  const seedAnalysis = analyzeKills(seed.kills);
  const tracked = topParties(seed.kills, seedAnalysis.assignment);
  const fetched = normalizeKills(await trackParties(source, tracked, fromMs, toMs));

  const byId = new Map<number, BattleKill>(seed.kills.map((kill) => [kill.killmailID, kill]));
  for (const kill of fetched) byId.set(kill.killmailID, kill);
  const kills = [...byId.values()].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );

  const { engagements } = clusterEngagements(kills);
  const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
  const battles = mergeBattles(engagements, topology, options);
  const seedIDs = new Set(seed.kills.map((kill) => kill.killmailID));
  const selected = battles.find((battle) =>
    battle.kills.some((kill) => seedIDs.has(kill.killmailID)),
  );
  return { kills, battles, selectedID: selected?.id, fromMs, toMs, tracked };
}
