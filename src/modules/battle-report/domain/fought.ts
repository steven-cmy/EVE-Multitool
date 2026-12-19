import { isNpcKill, isSidelessKill } from './engagement';
import type { BattleEnv } from './env';
import { isWormholeSystemID } from './env';
import { clusterSides, EXCLUDED_SIDE, OTHER_SIDE, partyKeyOf, type PartyKey } from './sides';
import type { BattleKill } from './types';

/**
 * 「两拨打过没有、人回来没有」：同星系续战、跨星系追击和回场连接共用。
 * 「拨」按共同出手聚（sides.ts），不按势力；一次顺手的击杀不算打过。
 */

/** 席拉：虽然编号在虫洞段里，但按已知空间对待 */
const THERA = 31_000_005;
const isClosedWormhole = (systemID: number) => isWormholeSystemID(systemID) && systemID !== THERA;

type Assignment = ReadonlyMap<PartyKey, string>;

const sideOfParty = (
  assignment: Assignment,
  who: { allianceID?: number; corporationID?: number; characterID?: number },
): string | undefined => {
  const party = partyKeyOf(who);
  const side = party && assignment.get(party);
  return side === OTHER_SIDE || side === EXCLUDED_SIDE ? undefined : side;
};

/** 玩家互相打的击杀（NPC 击杀、只有建筑动手的和打自己人的不算） */
const fights = (kills: readonly BattleKill[]) =>
  kills.filter((kill) => !isNpcKill(kill) && !kill.byStructure && !isSidelessKill(kill));

interface FightStats {
  /** `x|y`（两边不分先后）→ 互相打的击杀数 */
  pairs: Map<string, number>;
  /** `x>y`：x 打 y */
  directed: Map<string, number>;
  /** 拨 → 出现过的击杀数 */
  involved: Map<string, number>;
}

const pairOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

function fightStats(kills: readonly BattleKill[], assignment: Assignment): FightStats {
  const stats: FightStats = { pairs: new Map(), directed: new Map(), involved: new Map() };
  for (const kill of fights(kills)) {
    const victim = sideOfParty(assignment, kill.victim);
    const attackers = new Set<string>();
    for (const attacker of kill.attackers) {
      const side = sideOfParty(assignment, attacker);
      if (side) attackers.add(side);
    }
    for (const side of new Set([...attackers, ...(victim ? [victim] : [])])) {
      bump(stats.involved, side);
    }
    if (!victim) continue;
    for (const side of attackers) {
      if (side === victim) continue;
      bump(stats.pairs, pairOf(side, victim));
      bump(stats.directed, `${side}>${victim}`);
    }
  }
  return stats;
}

/**
 * 这一回合里 `side` 这一边的人：这一拨开船的人，加上和对面 `other` 交过手的所有人。
 * 打建筑、部署物、海关的击杀整封不计。
 */
function peopleOf(
  kills: readonly BattleKill[],
  assignment: Assignment,
  env: BattleEnv,
  side: string,
  other: string,
): Set<number> {
  const people = new Set<number>();
  const add = (id: number | undefined) => {
    if (id) people.add(id);
  };
  for (const kill of fights(kills)) {
    if (env.nonPilotTypeIDs?.has(kill.victim.shipTypeID)) continue;
    const victim = sideOfParty(assignment, kill.victim);
    let hitByOther = false;
    for (const attacker of kill.attackers) {
      const by = sideOfParty(assignment, attacker);
      if (by === side || (victim === other && by !== other)) add(attacker.characterID);
      if (by === other) hitByOther = true;
    }
    if (victim === side || (hitByOther && victim !== other)) add(kill.victim.characterID);
  }
  return people;
}

export interface Returned {
  /** 回来的人数、前一回合人数、这一回合人数 */
  count: number;
  before: number;
  now: number;
}

/** 虫洞追杀：挨打的一方没还过手时，追的一方之前至少已经打掉它这么多封 */
const HUNT_MIN_KILLS = 2;
const RETURN_MIN = 3;
const RETURN_SHARE = 1 / 3;

const returned = (before: Set<number>, now: Set<number>): Returned => {
  let count = 0;
  for (const id of now) if (before.has(id)) count += 1;
  return { count, before: before.size, now: now.size };
};

/** 回场连接里，只凭「≥3 人」达标时，这些人还要占这一方新一段人数的这个比例 */
const RETURN_NOW_SHARE = 1 / 4;

const enough = (r: Returned, minNowShare = 0) =>
  r.count >= 1 &&
  (r.count >= Math.min(r.before, r.now) * RETURN_SHARE ||
    (r.count >= RETURN_MIN && r.count >= r.now * minNowShare));

export interface FoughtOptions {
  /** 两边（虫洞追击时只要追的一方）都要有足够的人回来 */
  requireReturn: boolean;
  /** 只看这一对 */
  only?: readonly [string, string];
  /** 回场连接：见 `RETURN_NOW_SHARE` */
  rejoin?: boolean;
}

export interface Fought {
  /** 两边各自回来的情况；不要求回来人数时为空 */
  returns?: [Returned, Returned];
}

export class FightJudge {
  private bySystem = new Map<number, BattleKill[]>();
  private cache = new Map<string, Assignment>();

  constructor(
    all: Iterable<BattleKill>,
    private readonly env: BattleEnv,
  ) {
    for (const kill of all) {
      const list = this.bySystem.get(kill.solarSystemID);
      if (list) list.push(kill);
      else this.bySystem.set(kill.solarSystemID, [kill]);
    }
  }

  /**
   * 给两段击杀分拨。全在一个星系时用这个星系的全部击杀，全在虫洞里时用这几个星系的全部击杀
   * （只看这两段会把势力乱战切碎）。
   */
  assignmentFor(before: readonly BattleKill[], now: readonly BattleKill[]): Assignment {
    const kills = [...before, ...now];
    const systems = [...new Set(kills.map((kill) => kill.solarSystemID))].sort((a, b) => a - b);
    const wide = systems.length === 1 || systems.every(isClosedWormhole);
    if (!wide) return clusterSides(kills, { minShare: 0, env: this.env }).assignment;
    const key = systems.join(',');
    let found = this.cache.get(key);
    if (!found) {
      const all = new Map<number, BattleKill>();
      for (const system of systems) {
        for (const kill of this.bySystem.get(system) ?? []) all.set(kill.killmailID, kill);
      }
      for (const kill of kills) all.set(kill.killmailID, kill);
      found = clusterSides([...all.values()], { minShare: 0, env: this.env }).assignment;
      this.cache.set(key, found);
    }
    return found;
  }

  /** 出手最多的一对（攻击方的拨, 受害者的拨）；没有时 undefined */
  mainPair(
    kills: readonly BattleKill[],
    assignment: Assignment,
  ): readonly [string, string] | undefined {
    const [best] = [...fightStats(kills, assignment).directed].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    );
    return best ? (best[0].split('>') as [string, string]) : undefined;
  }

  /**
   * `now` 里互相打的某一对，在 `before` 里是不是已经打过（≥2 封，或占较小一方的 1/4）；
   * 要求回来人数时两边都要够。多对满足时取回来人数最多的。
   */
  fought(
    before: readonly BattleKill[],
    now: readonly BattleKill[],
    options: FoughtOptions,
  ): Fought | undefined {
    const assignment = this.assignmentFor(before, now);
    const earlier = fightStats(before, assignment);
    const later = fightStats(now, assignment);
    const wormholes = [...before, ...now].every((kill) => isClosedWormhole(kill.solarSystemID));
    // 追到了别的星系：这一回合的星系和上一回合的没有交集
    const beforeSystems = new Set(before.map((kill) => kill.solarSystemID));
    const moved = now.every((kill) => !beforeSystems.has(kill.solarSystemID));
    let best: (Fought & { total: number }) | undefined;
    const pairs = options.only ? [pairOf(...options.only)] : [...later.pairs.keys()];
    for (const pair of pairs) {
      if (!later.pairs.has(pair)) continue;
      const [x, y] = pair.split('|') as [string, string];
      const count = earlier.pairs.get(pair) ?? 0;
      const smaller = Math.min(earlier.involved.get(x) ?? 0, earlier.involved.get(y) ?? 0);
      if (count < 1 || (count < 2 && count < smaller / 4)) continue;
      if (!options.requireReturn) return {};
      const of = (side: string, other: string) =>
        returned(
          peopleOf(before, assignment, this.env, side, other),
          peopleOf(now, assignment, this.env, side, other),
        );
      const returns: [Returned, Returned] = [of(x, y), of(y, x)];
      const [rx, ry] = returns;
      const nowShare = options.rejoin ? RETURN_NOW_SHARE : 0;
      let ok = enough(rx, nowShare) && enough(ry, nowShare);
      // 两边都只回来 1 个人：只有新一回合就是这几个人在单挑时才算
      if (ok && rx.count === 1 && ry.count === 1) ok = rx.now <= 2 && ry.now <= 2;
      // 虫洞里追杀：追的一方回来人数够；挨打的一方之前要么还过手，要么（追到了别的星系时）已经被追的一方
      // 连着打掉至少 2 封（挨打的一方换了新人开船再被打掉，回来的人数为 0，但追的还是同一批人、打的还是同一拨）
      if (!ok && wormholes) {
        ok = (
          [
            [x, y, rx],
            [y, x, ry],
          ] as const
        ).some(
          ([hunter, prey, r]) =>
            later.directed.has(`${hunter}>${prey}`) &&
            (earlier.directed.has(`${prey}>${hunter}`) ||
              (moved && (earlier.directed.get(`${hunter}>${prey}`) ?? 0) >= HUNT_MIN_KILLS)) &&
            enough(r, nowShare),
        );
      }
      if (!ok) continue;
      const total = rx.count + ry.count;
      if (!best || total > best.total) best = { returns, total };
    }
    return best;
  }
}
