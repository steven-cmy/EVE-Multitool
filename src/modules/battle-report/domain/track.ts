import type { BattleUnit } from './analysis';
import { DEFAULT_BATTLE_OPTIONS, mergeBattles, type BattleOptions, type Topology } from './battle';
import { fetchWindow, type KillSource } from './discover';
import { clusterEngagements, isInternalKill, isPvpKill, isSidelessInternal } from './engagement';
import { ensureKillValues } from './killValue';
import { normalizeKills } from './normalize';
import { withoutValues, type OnProgress } from './progress';
import { mergeOperations, type OperationOptions } from './operation';
import { closeBattle } from './related';
import { OTHER_SIDE, partyIdOf, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill, BattleKillmail } from './types';

/** 联盟 `a:ID` / 军团 `c:ID` → zKill 的实体过滤 */
export function entityOfParty(party: PartyKey): {
  type: 'allianceID' | 'corporationID';
  id: number;
} {
  const id = partyIdOf(party);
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
    // `p:` 是 NPC 军团里的单个角色，没法按军团跟踪
    if (!party || party.startsWith('p:') || !who.characterID) return;
    const set = members.get(party) ?? new Set<number>();
    set.add(who.characterID);
    members.set(party, set);
  };
  for (const kill of kills) {
    if (isSidelessInternal(kill)) continue;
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
  options?: { values?: boolean; onProgress?: OnProgress },
): Promise<BattleKillmail[]> {
  const byId = new Map<number, BattleKillmail>();
  for (const [index, party] of parties.entries()) {
    // 只有一方时由调用方报第几个
    if (parties.length > 1)
      options?.onProgress?.({
        stage: 'track',
        done: index + 1,
        total: parties.length,
        kills: byId.size,
      });
    for (const kill of await fetchWindow(source, entityOfParty(party), fromMs, toMs, options)) {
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
  /** 起点星系在查询窗口里已经取到的全部击杀 */
  systemKills?: BattleKill[];
  /** 追加的源击杀（可以在别的遭遇、别的星系）：它们所在遭遇的击杀并进来一起跟踪 */
  extraKills?: BattleKill[];
  /** 全部源击杀的 ID（含 focusKillID）；追击对每一封分别判断相关性后取并集 */
  focusKillIDs?: number[];
  now?: number;
  onProgress?: OnProgress;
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

const byTime = (a: BattleKill, b: BattleKill) =>
  Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID;

/** 要跟踪的联盟/军团：战斗里至少有两名不同角色出现的；击杀还很少（不到 4 封）时全部都跟 */
function trackedOf(kills: BattleKill[]): PartyKey[] {
  const members = new Map<PartyKey, Set<number>>();
  const add = (who: { allianceID?: number; corporationID?: number; characterID?: number }) => {
    const party = partyKeyOf(who);
    if (!party || party.startsWith('p:')) return;
    const set = members.get(party) ?? new Set<number>();
    if (who.characterID) set.add(who.characterID);
    members.set(party, set);
  };
  for (const kill of kills) {
    if (isInternalKill(kill)) continue;
    add(kill.victim);
    kill.attackers.forEach(add);
  }
  const everyone = kills.length < 4;
  return [...members]
    .filter(([, chars]) => (everyone ? true : chars.size >= 2))
    .map(([party]) => party)
    .sort();
}

/**
 * 起点星系里含这封击杀的那场战斗（和区间查询同样的合并）。战斗离取数窗口边缘不到能连上的最长间隔时，
 * 向外扩窗口重取。
 */
async function localBattle(
  source: KillSource,
  origin: BattleKill,
  merge: (kills: BattleKill[]) => Promise<BattleUnit[]>,
  now: number,
  maxExtensions: number,
  onProgress?: OnProgress,
): Promise<{ kills: BattleKill[]; fromMs: number; toMs: number }> {
  const at = Date.parse(origin.time);
  const reach = 2 * EDGE_MS;
  let fromMs = at - reach;
  let toMs = Math.min(at + reach, now);
  for (let round = 0; ; round += 1) {
    onProgress?.({ stage: 'window', done: round + 1, label: String(origin.solarSystemID) });
    const fetched = normalizeKills(
      await fetchWindow(source, { type: 'systemID', id: origin.solarSystemID }, fromMs, toMs, {
        onProgress,
      }),
    );
    const pool = new Map(fetched.map((kill) => [kill.killmailID, kill]));
    pool.set(origin.killmailID, origin);
    const battle = (await merge([...pool.values()].sort(byTime))).find((unit) =>
      unit.kills.some((kill) => kill.killmailID === origin.killmailID),
    );
    const kills = battle?.kills ?? [origin];
    const start = Date.parse(kills[0]!.time);
    const end = Date.parse(kills[kills.length - 1]!.time);
    const touchesStart = start - fromMs < EDGE_MS;
    const touchesEnd = toMs - end < EDGE_MS && toMs < now;
    if (round >= maxExtensions || !(touchesStart || touchesEnd)) return { kills, fromMs, toMs };
    if (touchesStart) fromMs = start - reach;
    if (touchesEnd) toMs = Math.min(end + reach, now);
  }
}

/** 战斗开始前这么久以内的同星系击杀也要取来，免得开场前的小交火没有着落 */
const NEARBY_LEAD_MS = DEFAULT_BATTLE_OPTIONS.stragglerGapMs;

/**
 * 和这场同一批星系、同一时段（开始前半小时到结束）、有共同角色的击杀。
 * 取到了就不丢：合并规则连得上的并进这场，连不上的自己单独成场。
 */
async function nearbyKills(
  source: KillSource,
  battle: BattleUnit,
  known: ReadonlyMap<number, BattleKill>,
  now: number,
  onProgress?: OnProgress,
): Promise<BattleKill[]> {
  const from = Date.parse(battle.startedAt) - NEARBY_LEAD_MS;
  const to = Math.min(Date.parse(battle.endedAt), now);
  const systems = new Set(battle.kills.map((kill) => kill.solarSystemID));
  const found = new Map(known);
  for (const [index, id] of [...systems].entries()) {
    onProgress?.({
      stage: 'window',
      done: index + 1,
      total: systems.size,
      kills: found.size,
      label: String(id),
    });
    const fetched = await fetchWindow(source, { type: 'systemID', id }, from, to, {
      onProgress: withoutValues(onProgress),
    });
    for (const kill of normalizeKills(fetched)) found.set(kill.killmailID, kill);
  }
  const charactersOf = (kill: BattleKill) =>
    [kill.victim, ...kill.attackers].flatMap((who) => who.characterID ?? []);
  const mine = new Set(battle.kills.filter((k) => !isInternalKill(k)).flatMap(charactersOf));
  return [...found.values()].filter((kill) => {
    const at = Date.parse(kill.time);
    return (
      at >= from &&
      at <= to &&
      systems.has(kill.solarSystemID) &&
      charactersOf(kill).some((id) => mine.has(id))
    );
  });
}

/** 单封入口取源击杀星系前后这么久：「两拨打过」按整个星系的击杀聚拨，取短了结果会跟着窗口长短变 */
const CONTEXT_MS = 12 * 3_600_000;

/**
 * 战斗层：从源击杀出发，把对立关系相同的击杀收成一个闭包（见 related.ts），
 * 再按星门/投送/虫洞合并成战斗。跟踪的联盟/军团、取数窗口都随闭包增长，一路取到不再增加。
 * 结果只取决于闭包里的内容：闭包里的任何一封再当源击杀，闭包不变。
 */
export async function expandBattles(
  source: KillSource,
  input: ExpandInput,
  loadTopology: (systems: number[]) => Promise<Topology>,
  options: Partial<BattleOptions> & { maxExtensions?: number } = {},
): Promise<BattleExpansion> {
  const { seed, marginMs, onProgress } = input;
  const now = input.now ?? Date.now();
  const available = new Map<number, BattleKill>();
  for (const kill of [...seed.kills, ...(input.extraKills ?? [])])
    available.set(kill.killmailID, kill);

  const wanted = new Set([
    ...(input.focusKillIDs ?? []),
    ...(input.focusKillID ? [input.focusKillID] : []),
  ]);
  const given = [...available.values()].filter((kill) => wanted.has(kill.killmailID));
  const sources = given.length ? given : seed.kills;
  const { maxExtensions = 6, ...battleOptions } = options;

  const pool = new Map<number, BattleKill>(available);
  const fetched = new Map<PartyKey, { from: number; to: number }>();
  /** 进度里的"第几个"：已经查过的和这一轮发现要查的联盟/军团 */
  const looked = new Set<PartyKey>();
  const found = new Set<PartyKey>();
  const take = async (party: PartyKey, from: number, to: number) => {
    looked.add(party);
    onProgress?.({ stage: 'track', done: looked.size, total: found.size, kills: pool.size });
    const raw = await trackParties(source, [party], from, to, {
      onProgress: withoutValues(onProgress),
    });
    for (const kill of normalizeKills(raw)) {
      pool.set(kill.killmailID, kill);
    }
  };

  let members = new Map<number, BattleKill>(sources.map((kill) => [kill.killmailID, kill]));
  const span = (kills: Iterable<BattleKill>) => {
    const times = [...kills].map((kill) => Date.parse(kill.time));
    return { first: Math.min(...times), last: Math.max(...times) };
  };
  let { first, last } = span(members.values());
  let from = first - marginMs;
  let to = Math.min(last + marginMs, now);
  let extensions = 0;
  const MAX_PASSES = 12;

  /** 源击杀星系前后一段时间的全部击杀 */
  const context: BattleKill[] = [];
  const merge = async (kills: BattleKill[]) => {
    const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
    const { engagements, isolated } = clusterEngagements(kills, { minKills: 1 });
    return mergeBattles(engagements, topology, { ...battleOptions, context }, isolated);
  };

  // 纯 NPC 击杀没有对立的各方可追：按区间查询同一套时间、地点规则，取起点星系里含它的那一场
  if (sources.every((kill) => !isPvpKill(kill))) {
    const found = new Map<number, BattleKill>();
    for (const origin of sources) {
      if (found.has(origin.killmailID)) continue;
      const local = await localBattle(source, origin, merge, now, maxExtensions, onProgress);
      from = Math.min(from, local.fromMs);
      to = Math.max(to, local.toMs);
      for (const kill of local.kills) found.set(kill.killmailID, kill);
    }
    const kills = [...found.values()].sort(byTime);
    const battles = await merge(kills);
    const selected = battles.find((battle) =>
      battle.kills.some((kill) => kill.killmailID === sources[0]!.killmailID),
    );
    return {
      kills,
      battles,
      selectedID: selected?.id,
      fromMs: from,
      toMs: to,
      tracked: trackedOf(kills),
    };
  }

  // 单封入口要和区间查询一致：源击杀所在的那场窗口战斗整场作为起点。
  // 只靠跟踪参战方收不全：势力战里同一场的人常常没有共同的联盟/军团，「两拨打过」也要看整个星系的击杀
  for (const [index, origin] of sources.entries()) {
    if (!isPvpKill(origin)) continue;
    onProgress?.({
      stage: 'window',
      done: index + 1,
      total: sources.length,
      kills: pool.size,
      label: String(origin.solarSystemID),
    });
    const at = Date.parse(origin.time);
    // 这一大段只用来聚拨，不等估价；真正进战斗的那些再估
    const raw = await fetchWindow(
      source,
      { type: 'systemID', id: origin.solarSystemID },
      at - CONTEXT_MS,
      Math.min(at + CONTEXT_MS, now),
      { values: false, onProgress },
    );
    const around = normalizeKills(raw);
    context.push(...around);
    const known = new Map(around.map((kill) => [kill.killmailID, kill]));
    known.set(origin.killmailID, origin);
    const local = (await merge([...known.values()].sort(byTime))).find((battle) =>
      battle.kills.some((kill) => kill.killmailID === origin.killmailID),
    );
    const inside = new Set(local?.kills.map((kill) => kill.killmailID));
    const used = raw.filter((kill) => inside.has(kill.killmailID));
    await ensureKillValues(used, onProgress);
    for (const kill of normalizeKills(used)) {
      members.set(kill.killmailID, kill);
      pool.set(kill.killmailID, kill);
    }
  }

  // 源击杀全是内部击杀、也没挂上别的战斗：只有它们自己的内部战斗，没有可追的
  if ([...members.values()].every(isInternalKill)) {
    const battles = await merge([...members.values()].sort(byTime));
    const kills = [...members.values()].sort(byTime);
    const holds = battles.find((b) => b.kills.some((k) => k.killmailID === sources[0]!.killmailID));
    return { kills, battles, selectedID: holds?.id, fromMs: from, toMs: to, tracked: [] };
  }

  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const kills = [...members.values()];
    ({ first, last } = span(kills));
    from = Math.min(from, first - marginMs);
    to = Math.max(to, Math.min(last + marginMs, now));
    const parties = trackedOf(kills);
    for (const party of parties) found.add(party);
    for (const party of parties) {
      const done = fetched.get(party);
      if (!done) {
        await take(party, from, to);
      } else {
        if (from < done.from) await take(party, from, done.from);
        if (to > done.to) await take(party, done.to, to);
      }
      fetched.set(party, { from, to });
    }

    const closed = closeBattle([...pool.values()], kills, {
      ...DEFAULT_BATTLE_OPTIONS,
      ...battleOptions,
    });
    const sorted = [...closed.values()].sort(byTime);
    const battles = await merge(sorted);
    const selected = battles.filter((battle) =>
      battle.kills.some((kill) => members.has(kill.killmailID)),
    );
    const next = new Map(members);
    for (const battle of selected) for (const kill of battle.kills) next.set(kill.killmailID, kill);

    // 战斗贴着窗口边缘，说明还在继续：窗口再向外一段
    const touchesStart = selected.some((b) => Date.parse(b.startedAt) - from < EDGE_MS);
    const touchesEnd = selected.some((b) => to - Date.parse(b.endedAt) < EDGE_MS && to < now);
    const grew = next.size > members.size;
    members = next;
    if (!grew && !((touchesStart || touchesEnd) && extensions < maxExtensions)) break;
    if (!grew) {
      extensions += 1;
      if (touchesStart) from -= marginMs;
      if (touchesEnd) to = Math.min(to + marginMs, now);
    }
  }

  const holdsSource = (battle: BattleUnit) =>
    battle.kills.some((kill) => kill.killmailID === sources[0]!.killmailID);
  const main = (await merge([...members.values()].sort(byTime))).find(holdsSource);
  if (main) {
    const known = new Map(pool);
    for (const kill of input.systemKills ?? []) known.set(kill.killmailID, kill);
    for (const kill of await nearbyKills(source, main, known, now, onProgress)) {
      members.set(kill.killmailID, kill);
    }
  }
  // 内部击杀不在闭包里：把取到过的都交给合并，能挂上的跟着进击杀列表
  const inner = [...context, ...pool.values(), ...(input.systemKills ?? [])].filter(isInternalKill);
  const merged = new Map(inner.map((kill) => [kill.killmailID, kill]));
  for (const kill of members.values()) merged.set(kill.killmailID, kill);
  // 别处的内部击杀自己聚出的内部战斗和这次查询无关
  const battles = (await merge([...merged.values()].sort(byTime))).filter(
    (battle) => !battle.internal || battle.kills.some((kill) => members.has(kill.killmailID)),
  );
  for (const battle of battles) for (const kill of battle.kills) members.set(kill.killmailID, kill);
  const kills = [...members.values()].sort(byTime);
  const selected = battles.find(holdsSource);
  return {
    kills,
    battles,
    selectedID: selected?.id,
    fromMs: from,
    toMs: to,
    tracked: trackedOf(kills),
  };
}

export interface OperationInput {
  /** 起点：选中的遭遇 */
  seed: BattleUnit;
  /** "我方"的联盟/军团（起点那一拨的全部成员） */
  ours: PartyKey[];
  /** 起点前后各向外取多久 */
  marginMs: number;
  now?: number;
  onProgress?: OnProgress;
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
  const { onProgress } = input;
  if (tracked.length === 1) onProgress?.({ stage: 'track', done: 1, total: 1 });
  const fetched = normalizeKills(
    await trackParties(source, tracked, fromMs, toMs, { onProgress: withoutValues(onProgress) }),
  );

  const byId = new Map<number, BattleKill>(seed.kills.map((kill) => [kill.killmailID, kill]));
  for (const kill of fetched) byId.set(kill.killmailID, kill);
  const kills = [...byId.values()].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time) || a.killmailID - b.killmailID,
  );

  const topology = await loadTopology([...new Set(kills.map((kill) => kill.solarSystemID))]);
  const { engagements, isolated } = clusterEngagements(kills, { minKills: 1 });
  const battles = mergeBattles(engagements, topology, options.battle, isolated);
  const operations = mergeOperations(battles, oursSet, options.operation);
  const seedIDs = new Set(seed.kills.map((kill) => kill.killmailID));
  const selected = operations.find((op) => op.kills.some((kill) => seedIDs.has(kill.killmailID)));
  return { kills, operations, battles, selectedID: selected?.id, fromMs, toMs, tracked };
}
