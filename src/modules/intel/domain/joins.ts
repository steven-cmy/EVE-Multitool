import type { BattleKillmail } from '@/core/capabilities/kills/types';
import type { CorpAllianceEntry, CorpHistoryEntry } from './api';
import type { Field } from './stats';

/** “最近加入”用到的纯函数。 */

export const RECENT_DAYS = 30;
/** 军团页最多查这么多人的雇佣记录 */
export const HISTORY_LIMIT = 200;
export const JOIN_LIMIT = 50;

export interface Sighting {
  first: number;
  last: number;
}

/** 击杀样本里以该实体身份出现过的角色 */
export function memberSightings(
  kills: BattleKillmail[],
  id: number,
  field: Field,
): Map<number, Sighting> {
  const seen = new Map<number, Sighting>();
  for (const kill of kills) {
    const at = Date.parse(kill.time);
    for (const pilot of [kill.victim, ...kill.attackers]) {
      if (pilot[field] !== id || !pilot.characterID) continue;
      const entry = seen.get(pilot.characterID);
      if (!entry) seen.set(pilot.characterID, { first: at, last: at });
      else {
        entry.first = Math.min(entry.first, at);
        entry.last = Math.max(entry.last, at);
      }
    }
  }
  return seen;
}

/**
 * 近 30 天出现过的角色，按“以本军团身份首次出现”从晚到早排：
 * 新加入的人首次出现一定晚于加入日期，所以排在前面。
 */
export const joinCandidates = (seen: Map<number, Sighting>, nowMs: number): number[] =>
  [...seen]
    .filter(([, s]) => s.last >= nowMs - RECENT_DAYS * 86_400_000)
    .sort((a, b) => b[1].first - a[1].first || a[0] - b[0])
    .map(([id]) => id);

export interface Join {
  id: number;
  date: string;
  /** 从哪里来（军团页是军团，联盟页是联盟） */
  from?: number;
  /** 离开后去了哪个联盟 */
  to?: number;
}

const newest = (list: Join[]) =>
  list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, JOIN_LIMIT);

/** 现在仍在本军团的人：加入日期和来源军团 */
export function corpJoins(histories: Map<number, CorpHistoryEntry[]>, corporation: number): Join[] {
  const list: Join[] = [];
  for (const [id, history] of histories) {
    const sorted = [...history].sort((a, b) => a.record_id - b.record_id);
    const current = sorted[sorted.length - 1];
    if (current?.corporation_id !== corporation) continue;
    list.push({ id, date: current.start_date, from: sorted[sorted.length - 2]?.corporation_id });
  }
  return newest(list);
}

/** 各军团的联盟记录 → 最近加入和最近离开本联盟的军团 */
export function allianceMoves(
  histories: Map<number, CorpAllianceEntry[]>,
  alliance: number,
): { joined: Join[]; left: Join[] } {
  const joined: Join[] = [];
  const left: Join[] = [];
  for (const [id, history] of histories) {
    const sorted = [...history].sort((a, b) => a.record_id - b.record_id);
    const last = sorted.map((e) => e.alliance_id).lastIndexOf(alliance);
    if (last < 0) continue;
    if (last === sorted.length - 1) {
      let first = last;
      while (first > 0 && sorted[first - 1]!.alliance_id === alliance) first--;
      joined.push({ id, date: sorted[first]!.start_date, from: sorted[first - 1]?.alliance_id });
    } else {
      const next = sorted[last + 1]!;
      left.push({ id, date: next.start_date, to: next.alliance_id });
    }
  }
  return { joined: newest(joined), left: newest(left) };
}
