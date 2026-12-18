import { fetchWindow, type KillSource } from './discover';
import { isInternalKill, isPvpKill } from './engagement';
import { normalizeKills } from './normalize';
import { OTHER_SIDE, partyKeyOf, type PartyKey, type SideClustering } from './sides';
import { entityOfParty } from './track';
import type { BattleKill } from './types';

/**
 * 落单方：没有同盟证据、人数很少的一方（比如只在一封击杀里和某拨同场开过一次火，其余时间是被打的）。
 * 本级别的击杀看不出它站哪边时，去查它自己近期的击杀，看它平时和哪一方的成员同场。
 */

export interface LoneOptions {
  /** 参战角色不超过这个数才算落单 */
  maxPilots: number;
  /** 或者不超过参战总数的这个比例 */
  maxShare: number;
  /** 一次最多查几个落单方，控制 zKill 请求量 */
  maxLookups: number;
  /** 近期窗口：战斗时间前后各多少毫秒 */
  windowMs: number;
  /** 长窗口：只当过受害者、无联盟无民兵的落单军团，近期判不出时往前看多少毫秒 */
  longWindowMs: number;
  /** 一次最多做几个长窗口查询（不占 maxLookups） */
  maxLongLookups: number;
  /** 归队需要至少这么多封近期击杀里与该拨同场 */
  minEvidence: number;
  /** 且同场次数至少是第二名的这么多倍 */
  dominance: number;
}

export const DEFAULT_LONE_OPTIONS: LoneOptions = {
  maxPilots: 3,
  maxShare: 0.1,
  maxLookups: 3,
  windowMs: 3 * 24 * 3_600_000,
  longWindowMs: 30 * 24 * 3_600_000,
  maxLongLookups: 2,
  minEvidence: 3,
  dominance: 2,
};

/** 找出本级别里的落单方；少于两拨可比的大拨时不算（那就是对手本身） */
export function findLoneParties(
  kills: BattleKill[],
  clustering: SideClustering,
  overrides: Partial<LoneOptions> = {},
): PartyKey[] {
  const options = { ...DEFAULT_LONE_OPTIONS, ...overrides };
  const members = new Map<PartyKey, Set<number>>();
  const all = new Set<number>();
  for (const kill of kills.filter((k) => isPvpKill(k) && !isInternalKill(k))) {
    for (const who of [kill.victim, ...kill.attackers]) {
      const party = partyKeyOf(who);
      if (!party || !who.characterID) continue;
      all.add(who.characterID);
      const set = members.get(party) ?? new Set<number>();
      set.add(who.characterID);
      members.set(party, set);
    }
  }
  const total = all.size || 1;
  const small = (party: PartyKey) => {
    const count = members.get(party)?.size ?? 0;
    return count <= options.maxPilots || count / total <= options.maxShare;
  };
  const lone: PartyKey[] = [];
  for (const side of clustering.sides) {
    if (side.parties.length === 1 && small(side.parties[0]!)) lone.push(side.parties[0]!);
  }
  for (const party of clustering.other) {
    if (small(party)) lone.push(party);
  }
  const bigSides = clustering.sides.filter(
    (side) => !(side.parties.length === 1 && lone.includes(side.parties[0]!)),
  );
  return bigSides.length >= 2 ? lone.sort() : [];
}

export interface LoneEvidence {
  party: PartyKey;
  /** 归到的拨 */
  sideId: string;
  /** 近期击杀里与该拨同场开火的次数 */
  together: number;
  /** 近期击杀里与该拨互相打的次数 */
  against: number;
  /** 一共看了多少封近期击杀 */
  looked: number;
  /** 依据的是前后几天的窗口，还是长窗口 */
  window: 'recent' | 'long';
}

/** 依据近期击杀判断落单方站哪一拨；证据不够时返回 undefined */
export function judgeFromRecent(
  party: PartyKey,
  recent: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  ignoreKillIDs: ReadonlySet<number>,
  overrides: Partial<LoneOptions> = {},
): Omit<LoneEvidence, 'window'> | undefined {
  const options = { ...DEFAULT_LONE_OPTIONS, ...overrides };
  const together = new Map<string, number>();
  const against = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  const sideOf = (p: PartyKey | undefined) => {
    const side = p ? assignment.get(p) : undefined;
    return side && side !== OTHER_SIDE ? side : undefined;
  };

  let looked = 0;
  for (const kill of recent) {
    if (ignoreKillIDs.has(kill.killmailID) || !isPvpKill(kill)) continue;
    if (kill.zkb?.awox || isInternalKill(kill)) continue;
    const victim = partyKeyOf(kill.victim);
    const attackers = new Set(kill.attackers.map(partyKeyOf).filter((p): p is PartyKey => !!p));
    const mine = victim === party ? 'victim' : attackers.has(party) ? 'attacker' : undefined;
    if (!mine) continue;
    looked += 1;
    const friends = new Set<string>();
    const enemies = new Set<string>();
    if (mine === 'attacker') {
      for (const other of attackers) {
        const side = sideOf(other === party ? undefined : other);
        if (side) friends.add(side);
      }
      const victimSide = sideOf(victim);
      if (victimSide) enemies.add(victimSide);
    } else {
      for (const other of attackers) {
        const side = sideOf(other);
        if (side) enemies.add(side);
      }
    }
    for (const side of friends) bump(together, side);
    for (const side of enemies) bump(against, side);
  }

  const ranked = [...together.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const best = ranked[0];
  if (!best) return undefined;
  const [sideId, count] = best;
  const second = ranked[1]?.[1] ?? 0;
  const hostile = against.get(sideId) ?? 0;
  if (count < options.minEvidence) return undefined;
  if (count < second * options.dominance) return undefined;
  if (hostile * 2 > count) return undefined;
  return { party, sideId, together: count, against: hostile, looked };
}

/** 能不能用长窗口：军团、无联盟无民兵，并且本级别里只当过受害者 */
function isLoneVictimCorporation(party: PartyKey, kills: BattleKill[]): boolean {
  if (!party.startsWith('c:')) return false;
  const fought = (kill: BattleKill) =>
    !isInternalKill(kill) && kill.attackers.some((a) => partyKeyOf(a) === party);
  if (kills.some(fought)) return false;
  const losses = kills.filter((kill) => partyKeyOf(kill.victim) === party);
  return losses.length > 0 && losses.every(({ victim }) => !victim.allianceID && !victim.factionID);
}

export interface LoneInput {
  /** 本级别的击杀 */
  kills: BattleKill[];
  clustering: SideClustering;
  /** 战斗时间（毫秒），近期窗口以它为中心 */
  atMs: number;
  now?: () => number;
}

/**
 * 对每个落单方查它自己的近期击杀并判断归队。
 * 只查 `findLoneParties` 找到的，最多 `maxLookups` 个，请求走 zKill 客户端的限速和缓存；
 * 单个查询失败只跳过那一个。
 */
export async function inferLoneParties(
  source: KillSource,
  input: LoneInput,
  overrides: Partial<LoneOptions> = {},
): Promise<Map<PartyKey, LoneEvidence>> {
  const options = { ...DEFAULT_LONE_OPTIONS, ...overrides };
  const found = new Map<PartyKey, LoneEvidence>();
  const lone = findLoneParties(input.kills, input.clustering, options).slice(0, options.maxLookups);
  const ignore = new Set(input.kills.map((kill) => kill.killmailID));
  const now = (input.now ?? Date.now)();
  const to = Math.min(now, input.atMs + options.windowMs);
  const judge = async (party: PartyKey, window: LoneEvidence['window']) => {
    const from = input.atMs - (window === 'long' ? options.longWindowMs : options.windowMs);
    const recent = normalizeKills(await fetchWindow(source, entityOfParty(party), from, to));
    const inWindow = recent.filter((kill) => {
      const ms = Date.parse(kill.time);
      return ms >= from && ms <= to;
    });
    const evidence = judgeFromRecent(party, inWindow, input.clustering.assignment, ignore, options);
    return evidence && { ...evidence, window };
  };
  let longLookups = 0;
  for (const party of lone) {
    try {
      let evidence = await judge(party, 'recent');
      if (
        !evidence &&
        longLookups < options.maxLongLookups &&
        isLoneVictimCorporation(party, input.kills)
      ) {
        longLookups += 1;
        evidence = await judge(party, 'long');
      }
      if (evidence) found.set(party, evidence);
    } catch (error) {
      console.warn('Recent killmail lookup failed:', (error as Error)?.message);
    }
  }
  return found;
}
