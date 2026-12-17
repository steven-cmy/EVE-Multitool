import type { BattleUnit } from './analysis';
import { isNpcKill, isNpcOnly, isSidelessInternal } from './engagement';
import { battleEnv, type BattleEnv } from './env';
import {
  clusterSides,
  EXCLUDED_SIDE,
  NPC_PARTY,
  OTHER_SIDE,
  partyKeyOf,
  type PartyKey,
} from './sides';
import type { BattleKill } from './types';

/**
 * 「可能是同一趟行动」：战报任一边的人在前后不远处又打的战斗，任何对手、任何距离，单封击杀也算。
 * 回来的人数始终和战报原来那一边比。
 */

export interface OperationListOptions {
  maxGapMs: number;
  maxSpanMs: number;
  /** 回来的人占战报这一边的比例 */
  share: number;
  minShared: number;
  /** 回来人数不到 `share` 时，这些人至少要占那场那一边的比例 */
  theirShare: number;
}

export const DEFAULT_OPERATION_LIST_OPTIONS: OperationListOptions = {
  maxGapMs: 60 * 60_000,
  maxSpanMs: 6 * 3_600_000,
  share: 1 / 3,
  minShared: 3,
  theirShare: 1 / 4,
};

export interface OperationCandidate {
  battle: BattleUnit;
  /** 当前战报里回来的是哪一边 */
  reportSideId: string;
  /** 回来的人数 */
  returned: number;
  reportSideSize: number;
  theirSideSize: number;
  /** 这场里和回来那一边对打的联盟/军团，按人数从多到少 */
  opponents: PartyKey[];
}

/** 每一边开船的人；打建筑、部署物、海关的击杀整封不计 */
function pilotsBySide(
  kills: readonly BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  env: BattleEnv,
): Map<string, Set<number>> {
  const sides = new Map<string, Set<number>>();
  for (const kill of kills) {
    if (isNpcKill(kill) || isSidelessInternal(kill)) continue;
    if (env.nonPilotTypeIDs?.has(kill.victim.shipTypeID)) continue;
    for (const who of [kill.victim, ...kill.attackers]) {
      const party = partyKeyOf(who);
      const side = party && assignment.get(party);
      if (!side || side === OTHER_SIDE || side === EXCLUDED_SIDE || party === NPC_PARTY) continue;
      if (!who.characterID) continue;
      sides.set(side, (sides.get(side) ?? new Set()).add(who.characterID));
    }
  }
  return sides;
}

/** `side` 在这场里对打得最多的那一拨的联盟/军团，按人数从多到少 */
function opponentsOf(
  kills: readonly BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  side: string,
): PartyKey[] {
  const sideOf = (who: Parameters<typeof partyKeyOf>[0]) => {
    const party = partyKeyOf(who);
    return party ? assignment.get(party) : undefined;
  };
  const fights = new Map<string, number>();
  const bump = (other: string) => fights.set(other, (fights.get(other) ?? 0) + 1);
  for (const kill of kills) {
    if (isNpcKill(kill) || isSidelessInternal(kill)) continue;
    const victim = sideOf(kill.victim);
    const attackers = new Set(kill.attackers.map(sideOf).filter((s): s is string => !!s));
    if (victim === side) for (const other of attackers) if (other !== side) bump(other);
    if (victim && victim !== side && attackers.has(side)) bump(victim);
  }
  const [main] = [...fights].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (!main) return [];
  const members = new Map<PartyKey, Set<number>>();
  for (const kill of kills) {
    for (const who of [kill.victim, ...kill.attackers]) {
      const party = partyKeyOf(who);
      if (!party || assignment.get(party) !== main[0]) continue;
      const set = members.get(party) ?? new Set<number>();
      if (who.characterID) set.add(who.characterID);
      members.set(party, set);
    }
  }
  return [...members]
    .sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1))
    .map(([party]) => party);
}

export function findOperationList(
  report: BattleUnit,
  assignment: ReadonlyMap<PartyKey, string>,
  pool: BattleUnit[],
  options: Partial<OperationListOptions> = {},
  env: BattleEnv = battleEnv,
): OperationCandidate[] {
  const opts = { ...DEFAULT_OPERATION_LIST_OPTIONS, ...options };
  const own = new Set(report.kills.map((kill) => kill.killmailID));
  const candidates = pool
    .filter((battle) => !isNpcOnly(battle.kills))
    .filter((battle) => !battle.kills.some((kill) => own.has(kill.killmailID)))
    .map((battle) => {
      const clustering = clusterSides(battle.kills, { minShare: 0, env });
      return {
        battle,
        start: Date.parse(battle.startedAt),
        end: Date.parse(battle.endedAt),
        assignment: clustering.assignment,
        sides: pilotsBySide(battle.kills, clustering.assignment, env),
      };
    });

  const found = new Map<number, OperationCandidate>();
  for (const [reportSideId, mine] of pilotsBySide(report.kills, assignment, env)) {
    const a = mine.size;
    if (!a) continue;
    /** 这场里和这一边重合最多、且够条件的那一拨 */
    const match = (candidate: (typeof candidates)[number]) => {
      let best: { side: string; o: number; b: number } | undefined;
      for (const [side, theirs] of candidate.sides) {
        let o = 0;
        for (const id of theirs) if (mine.has(id)) o += 1;
        const b = theirs.size;
        const listed =
          o >= 1 &&
          (o >= a * opts.share ||
            (o >= Math.min(opts.minShared, a * opts.share) && o >= b * opts.theirShare));
        if (listed && (!best || o > best.o)) best = { side, o, b };
      }
      return best;
    };

    const chain = [{ start: Date.parse(report.startedAt), end: Date.parse(report.endedAt) }];
    let from = chain[0]!.start;
    let to = chain[0]!.end;
    let rest = [...candidates].sort((x, y) => x.start - y.start || x.battle.id - y.battle.id);
    for (let grew = true; grew;) {
      grew = false;
      rest = rest.filter((candidate) => {
        const near = chain.some(
          (m) => Math.max(candidate.start - m.end, m.start - candidate.end) <= opts.maxGapMs,
        );
        if (!near) return true;
        if (Math.max(to, candidate.end) - Math.min(from, candidate.start) > opts.maxSpanMs) {
          return true;
        }
        const best = match(candidate);
        if (!best) return true;
        chain.push(candidate);
        from = Math.min(from, candidate.start);
        to = Math.max(to, candidate.end);
        grew = true;
        const previous = found.get(candidate.battle.id);
        if (!previous || best.o > previous.returned) {
          found.set(candidate.battle.id, {
            battle: candidate.battle,
            reportSideId,
            returned: best.o,
            reportSideSize: a,
            theirSideSize: best.b,
            opponents: opponentsOf(candidate.battle.kills, candidate.assignment, best.side),
          });
        }
        return false;
      });
    }
  }
  return [...found.values()].sort(
    (x, y) =>
      Date.parse(x.battle.startedAt) - Date.parse(y.battle.startedAt) || x.battle.id - y.battle.id,
  );
}
