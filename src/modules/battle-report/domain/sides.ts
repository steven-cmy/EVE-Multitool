import { battleEnv, type BattleEnv } from './env';
import { isNpcKill, isSidelessKill, killSides, NPC_CORPORATION_MAX_ID } from './engagement';
import type { BattleKill } from './types';

/**
 * 阵营聚类：判断一批击杀里有几拨人。
 *
 * 节点是联盟（没有联盟用军团）。
 * - 同盟边：同一封击杀里一起出现的攻击者；
 * - 敌对边：攻击者 → 受害者。
 * 先用同盟边连通分量成"拨"，再用敌对边把"同时是敌人"的连接剪掉（蓝加蓝、路人蹭伤害）；
 * 只在受害者位置出现、没有同盟证据的一方各自单独一方（玩家可以手动合并），
 * 唯一的例外是虫洞驻地：建筑的主人，和建筑被打前后一小时内被同一批人打掉的受害方，是同一个势力；
 * 每个参与方都出现在某一边（不按占比归「其他」，那一栏只留给手动调整）。
 */

export const OTHER_SIDE = 'other';
/** 手动排除：这一方不计入任何一边，也不进统计、曲线和击杀列表 */
export const EXCLUDED_SIDE = 'excluded';

export type PartyKey = string;

/** NPC 击杀的攻击方，显示成一方「NPC」 */
export const NPC_PARTY: PartyKey = 'npc';

/** 归属键里的联盟/军团/角色 ID；内部战斗按人分出的另一半（`c:ID~2`）指同一个军团 */
export const partyIdOf = (party: PartyKey): number => Number.parseInt(party.slice(2), 10);

/**
 * 联盟，没联盟用军团。NPC 军团（ID < 2000000，阵营战民兵除外）按角色算：玩家会用 NPC 军团的小号，
 * 同一个 NPC 军团不代表同一方；没有角色的返回 undefined。
 */
export const partyKeyOf = (ids: {
  party?: PartyKey;
  allianceID?: number;
  corporationID?: number;
  characterID?: number;
}): PartyKey | undefined => {
  if (ids.party) return ids.party;
  if (ids.allianceID) return `a:${ids.allianceID}`;
  const corporationID = ids.corporationID;
  if (!corporationID) return undefined;
  if (
    corporationID < NPC_CORPORATION_MAX_ID &&
    !battleEnv.militiaCorporationIDs.has(corporationID)
  ) {
    return ids.characterID ? `p:${ids.characterID}` : undefined;
  }
  return `c:${corporationID}`;
};

/** 一封击杀里某个攻击者算哪一方；NPC 击杀的攻击者都算 NPC */
export const attackerPartyKey = (
  kill: BattleKill,
  attacker: BattleKill['attackers'][number],
): PartyKey | undefined => (isNpcKill(kill) ? NPC_PARTY : partyKeyOf(attacker));

/** 各方在这批击杀里以哪些势力身份出现过 */
export function partyFactions(
  kills: BattleKill[],
  env: BattleEnv = battleEnv,
): Map<PartyKey, Set<number>> {
  const factions = new Map<PartyKey, Set<number>>();
  const add = (party: PartyKey | undefined, side: string | undefined) => {
    if (!party || !side?.startsWith('f:')) return;
    const set = factions.get(party) ?? new Set<number>();
    set.add(Number(side.slice(2)));
    factions.set(party, set);
  };
  for (const kill of kills) {
    const sides = killSides(kill, env);
    add(partyKeyOf(kill.victim), sides.victim);
    for (const attacker of kill.attackers) {
      add(partyKeyOf(attacker), sides.attacker(attacker));
    }
  }
  return factions;
}

/**
 * 组织在这批击杀里的主民兵身份：出场（攻击者和受害者都算）次数最多的那个民兵势力。
 * 不带民兵身份的出场更多，或两个势力次数并列时，算没有势力。
 */
export function mainFactions(kills: BattleKill[]): Map<PartyKey, number> {
  const counts = new Map<PartyKey, Map<number, number>>();
  const note = (party: PartyKey | undefined, factionID = 0) => {
    if (!party) return;
    const mine = counts.get(party) ?? new Map<number, number>();
    bump(mine, factionID);
    counts.set(party, mine);
  };
  for (const kill of kills) {
    note(partyKeyOf(kill.victim), kill.victim.factionID);
    for (const attacker of kill.attackers) {
      note(attackerPartyKey(kill, attacker), attacker.factionID);
    }
  }
  const result = new Map<PartyKey, number>();
  for (const [party, mine] of counts) {
    const militia = [...mine].filter(([id]) => id !== 0).sort((x, y) => y[1] - x[1]);
    const [first, second] = militia;
    const total = militia.reduce((sum, [, count]) => sum + count, 0);
    if (!first || (mine.get(0) ?? 0) > total || second?.[1] === first[1]) continue;
    result.set(party, first[0]);
  }
  return result;
}

/** 一边的全部参与方都以同一个势力出现过时返回它 */
export function commonFaction(
  parties: readonly PartyKey[],
  factions: ReadonlyMap<PartyKey, ReadonlySet<number>>,
): number | undefined {
  const [first, ...rest] = parties;
  if (!first) return undefined;
  return [...(factions.get(first) ?? [])].find((id) =>
    rest.every((party) => factions.get(party)?.has(id)),
  );
}

export interface SideGroup {
  /** 全部参与方都是同一个势力时 */
  factionID?: number;
  /** `side-1`…，按参战者从多到少 */
  id: string;
  parties: PartyKey[];
  /** 参战角色数（攻击者与受害者，去重） */
  participants: number;
}

export interface SideClustering {
  sides: SideGroup[];
  /** 没进任何一拨的（太小的）一方，归在 `other` */
  other: PartyKey[];
  /** 联盟/军团 → 所属拨 ID（含 `other`） */
  assignment: Map<PartyKey, string>;
}

export interface SideOptions {
  /** 人数占比和参与击杀数占比都低于这个比例的拨并入"其他" */
  minShare: number;
  /** 虫洞驻地和建筑船型 */
  env: BattleEnv;
  /** 虫洞里建筑被打后，前后多久内的损失算它掉出来的 */
  residencyWindowMs: number;
}

export const DEFAULT_SIDE_OPTIONS: SideOptions = {
  minShare: 0,
  env: battleEnv,
  residencyWindowMs: 60 * 60_000,
};

/** 逃生舱（胶囊和新手胶囊）：丢了逃生舱说明人当时在飞 */
const POD_TYPE_IDS: ReadonlySet<number> = new Set([670, 33328]);

const bump = <K>(map: Map<K, number>, key: K, by = 1) => map.set(key, (map.get(key) ?? 0) + by);

const pairKey = (a: PartyKey, b: PartyKey) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function clusterSides(
  allKills: BattleKill[],
  overrides: Partial<SideOptions> = {},
): SideClustering {
  const options = { ...DEFAULT_SIDE_OPTIONS, ...overrides };
  const kills = allKills.filter((kill) => !isSidelessKill(kill));

  const appearances = new Map<PartyKey, number>();
  const attackerAppearances = new Map<PartyKey, number>();
  const friendly = new Map<string, number>();
  const hostile = new Map<string, number>(); // `${attacker}>${victim}`
  const members = new Map<PartyKey, Set<number>>();
  const involved = new Map<PartyKey, Set<number>>();

  const addMember = (party: PartyKey, characterID?: number) => {
    const set = members.get(party) ?? new Set<number>();
    if (characterID) {
      set.add(characterID);
    }
    members.set(party, set);
  };

  const touch = (party: PartyKey, index: number) => {
    const set = involved.get(party) ?? new Set<number>();
    set.add(index);
    involved.set(party, set);
  };

  kills.forEach((kill, killIndex) => {
    const victim = partyKeyOf(kill.victim);
    const attackers = new Set<PartyKey>();
    for (const attacker of kill.attackers) {
      const party = attackerPartyKey(kill, attacker);
      if (party) {
        attackers.add(party);
        addMember(party, attacker.characterID);
        touch(party, killIndex);
      }
    }
    if (victim) {
      addMember(victim, kill.victim.characterID);
      bump(appearances, victim);
      touch(victim, killIndex);
    }
    const list = [...attackers];
    for (const party of list) {
      if (party !== victim) {
        bump(appearances, party);
      }
      bump(attackerAppearances, party);
    }
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        bump(friendly, pairKey(list[i]!, list[j]!));
      }
    }
    if (victim) {
      for (const party of list) {
        if (party === victim) {
          continue;
        }
        bump(hostile, `${party}>${victim}`);
      }
    }
  });

  const parties = [...involved.keys()];
  const parent = new Map<PartyKey, PartyKey>(parties.map((party) => [party, party]));
  const find = (party: PartyKey): PartyKey => {
    let root = party;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let current = party;
    while (parent.get(current) !== root) {
      const next = parent.get(current)!;
      parent.set(current, root);
      current = next;
    }
    return root;
  };

  // 按一起出手归边。势力只用来判断敌对：主民兵身份敌对的两家永远不合
  const mainFaction = mainFactions(kills);
  const rootFactions = new Map<PartyKey, Set<number>>();
  for (const [party, id] of mainFaction) {
    if (parent.has(party)) rootFactions.set(party, new Set([id]));
  }
  /** 拨 → 它出手过的击杀、它挨打的击杀 */
  const attacked = new Map<PartyKey, Set<number>>();
  const lost = new Map<PartyKey, Set<number>>();
  kills.forEach((kill, index) => {
    const note = (map: Map<PartyKey, Set<number>>, party: PartyKey | undefined) => {
      if (party) map.set(party, (map.get(party) ?? new Set()).add(index));
    };
    note(lost, partyKeyOf(kill.victim));
    for (const attacker of kill.attackers) note(attacked, attackerPartyKey(kill, attacker));
  });
  const common = (x?: ReadonlySet<number>, y?: ReadonlySet<number>) => {
    let count = 0;
    for (const value of x ?? []) if (y?.has(value)) count += 1;
    return count;
  };
  const join = (from: PartyKey, to: PartyKey) => {
    parent.set(from, to);
    rootFactions.set(
      to,
      new Set([...(rootFactions.get(from) ?? []), ...(rootFactions.get(to) ?? [])]),
    );
    for (const map of [attacked, lost]) {
      map.set(to, new Set([...(map.get(from) ?? []), ...(map.get(to) ?? [])]));
    }
  };
  const atWar = (a: PartyKey, b: PartyKey) =>
    [...(rootFactions.get(a) ?? [])].some((x) =>
      [...(rootFactions.get(b) ?? [])].some((y) => options.env.hostileFactions?.(x, y)),
    );
  // 按飞行员分方的内部战斗：一起出手也不合
  const apart = kills.length > 0 && kills.every((kill) => kill.perPilot);
  const together = apart ? [] : [...friendly].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  for (const [key] of together) {
    const [a, b] = key.split('|') as [PartyKey, PartyKey];
    const ra = find(a);
    const rb = find(b);
    if (ra === rb || atWar(ra, rb)) continue;
    const ka = attacked.get(ra);
    const kb = attacked.get(rb);
    const co = common(ka, kb);
    const enough = co >= 2 || co >= (ka?.size ?? 0) / 4 || co >= (kb?.size ?? 0) / 4;
    const enemy = common(ka, lost.get(rb)) + common(kb, lost.get(ra));
    if (enough && enemy < co) join(ra, rb);
  }

  // 虫洞驻地：建筑的主人和建筑被打前后一小时内被同一批人打掉的受害方是同一个势力。
  // 没有资产安全的虫洞里，建筑被打后里面的船会掉出来被打掉；丢了逃生舱的那方当时人在飞，可能是来救的或路过的，不并
  const structureKills = kills.filter(
    (kill) =>
      options.env.isResidentialWormhole(kill.solarSystemID) &&
      options.env.structureTypeIDs.has(kill.victim.shipTypeID),
  );
  if (structureKills.length > 0 && !apart) {
    const owners = structureKills
      .map((kill) => partyKeyOf(kill.victim))
      .filter((party): party is PartyKey => party !== undefined);
    const resident = owners[0];
    if (resident) {
      for (const owner of owners) parent.set(find(owner), find(resident));
      const withPod = new Set<PartyKey>();
      for (const kill of kills) {
        const party = partyKeyOf(kill.victim);
        if (party && POD_TYPE_IDS.has(kill.victim.shipTypeID)) withPod.add(party);
      }
      const structureInfo = structureKills.map((kill) => ({
        at: Date.parse(kill.time),
        attackers: new Set(
          kill.attackers.map((attacker) => attacker.characterID).filter((id): id is number => !!id),
        ),
      }));
      for (const kill of kills) {
        const party = partyKeyOf(kill.victim);
        if (!party || attackerAppearances.has(party) || withPod.has(party)) continue;
        if (find(party) === find(resident)) continue;
        if (!options.env.isResidentialWormhole(kill.solarSystemID)) continue;
        const at = Date.parse(kill.time);
        const hit = structureInfo.some(
          (structure) =>
            Math.abs(structure.at - at) <= options.residencyWindowMs &&
            kill.attackers.some(
              (attacker) => attacker.characterID && structure.attackers.has(attacker.characterID),
            ),
        );
        if (hit) parent.set(find(party), find(resident));
      }
    }
  }

  // 只挨打、没还手、又只被一拨打过的组织：和另一拨同属一个势力时并进那一拨
  const size = new Map<PartyKey, number>();
  for (const party of parties) bump(size, find(party), members.get(party)?.size ?? 0);
  const victimOnly: [PartyKey, PartyKey][] = [];
  /** 找不到同势力出手方可并时：同势力、被同一拨打掉的只挨打组织彼此合成一方 */
  const sameVictims = new Map<string, PartyKey>();
  for (const party of parties) {
    if (
      attackerAppearances.has(party) ||
      parties.some((p) => p !== party && find(p) === find(party))
    )
      continue;
    const hitters = new Set<PartyKey>();
    for (const kill of kills) {
      if (isNpcKill(kill) || partyKeyOf(kill.victim) !== party) continue;
      for (const attacker of kill.attackers) {
        const by = partyKeyOf(attacker);
        if (by && find(by) !== find(party)) hitters.add(find(by));
      }
    }
    if (hitters.size !== 1) continue;
    const mine = mainFaction.get(party);
    if (!mine) continue;
    const [best] = parties
      .filter(
        (other) =>
          attackerAppearances.has(other) &&
          !hitters.has(find(other)) &&
          mainFaction.get(other) === mine,
      )
      .map(find)
      .sort((x, y) => size.get(y)! - size.get(x)! || (x < y ? -1 : 1));
    const key = `${mine}|${[...hitters][0]}`;
    const peer = best ?? sameVictims.get(key);
    if (peer) victimOnly.push([party, peer]);
    else sameVictims.set(key, party);
  }
  for (const [party, root] of victimOnly) parent.set(find(party), find(root));

  const groups = new Map<PartyKey, PartyKey[]>();
  for (const party of parties) {
    const root = find(party);
    groups.set(root, [...(groups.get(root) ?? []), party]);
  }

  const headcount = (partiesInGroup: PartyKey[]) => {
    const ids = new Set<number>();
    for (const party of partiesInGroup) {
      for (const id of members.get(party) ?? []) {
        ids.add(id);
      }
    }
    return ids.size;
  };
  const participation = (partiesInGroup: PartyKey[]) => {
    const ids = new Set<number>();
    for (const party of partiesInGroup) {
      for (const index of involved.get(party) ?? []) ids.add(index);
    }
    return ids.size;
  };

  const total = headcount(parties) || 1;
  const sized = [...groups.values()]
    .map((list) => ({ list, count: headcount(list) }))
    .sort((a, b) => b.count - a.count || (a.list[0]! < b.list[0]! ? -1 : 1));

  const sides: SideGroup[] = [];
  const other: PartyKey[] = [];
  const assignment = new Map<PartyKey, string>();
  for (const { list, count } of sized) {
    if (
      count / total < options.minShare &&
      participation(list) / (kills.length || 1) < options.minShare
    ) {
      other.push(...list);
      continue;
    }
    const id = `side-${sides.length + 1}`;
    sides.push({ id, parties: [...list].sort(), participants: count });
    for (const party of list) {
      assignment.set(party, id);
    }
  }
  for (const party of other) {
    assignment.set(party, OTHER_SIDE);
  }
  return { sides, other: other.sort(), assignment };
}

/** 手动把一方挪到另一拨（或 `other`），返回新的归属表，不改原表 */
export function moveParty(
  assignment: ReadonlyMap<PartyKey, string>,
  party: PartyKey,
  sideId: string,
): Map<PartyKey, string> {
  const next = new Map(assignment);
  next.set(party, sideId);
  return next;
}
