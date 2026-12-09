import { isPvpKill } from './engagement';
import type { BattleKill } from './types';

/**
 * 阵营聚类：判断一批击杀里有几拨人。
 *
 * 节点是联盟（没有联盟用军团）。
 * - 同盟边：同一封击杀里一起出现的攻击者；
 * - 敌对边：攻击者 → 受害者。
 * 先用同盟边连通分量成"拨"，再用敌对边把"同时是敌人"的连接剪掉（蓝加蓝、路人蹭伤害）；
 * 出场很少、没能凑够同盟证据的单独一方（比如只在一封击杀里和某拨一起开过火，其余时间是被打的），
 * 再单独挂到和它同场最多、且不是敌人的那一拨上；
 * 只在受害者位置出现、没有同盟证据的一方，归到攻击它的那拨的对立面；
 * 占参战者不到 5% 的拨并入"其他"。
 */

export const OTHER_SIDE = 'other';

export type PartyKey = string;

export const partyKeyOf = (ids: {
  allianceID?: number;
  corporationID?: number;
}): PartyKey | undefined =>
  ids.allianceID ? `a:${ids.allianceID}` : ids.corporationID ? `c:${ids.corporationID}` : undefined;

export interface SideGroup {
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
  /** 低于参战者总数这个比例的拨并入"其他" */
  minShare: number;
}

export const DEFAULT_SIDE_OPTIONS: SideOptions = { minShare: 0.05 };

const bump = <K>(map: Map<K, number>, key: K, by = 1) => map.set(key, (map.get(key) ?? 0) + by);

const pairKey = (a: PartyKey, b: PartyKey) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function clusterSides(
  allKills: BattleKill[],
  overrides: Partial<SideOptions> = {},
): SideClustering {
  const options = { ...DEFAULT_SIDE_OPTIONS, ...overrides };
  const kills = allKills.filter((kill) => isPvpKill(kill) && !kill.zkb?.awox);

  const appearances = new Map<PartyKey, number>();
  const attackerAppearances = new Map<PartyKey, number>();
  const friendly = new Map<string, number>();
  const hostile = new Map<string, number>(); // `${attacker}>${victim}`
  const killedBy = new Map<PartyKey, Map<PartyKey, number>>();
  const members = new Map<PartyKey, Set<number>>();

  const addMember = (party: PartyKey, characterID?: number) => {
    const set = members.get(party) ?? new Set<number>();
    if (characterID) {
      set.add(characterID);
    }
    members.set(party, set);
  };

  for (const kill of kills) {
    const victim = partyKeyOf(kill.victim);
    const attackers = new Set<PartyKey>();
    for (const attacker of kill.attackers) {
      const party = partyKeyOf(attacker);
      if (party) {
        attackers.add(party);
        addMember(party, attacker.characterID);
      }
    }
    if (victim) {
      addMember(victim, kill.victim.characterID);
      bump(appearances, victim);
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
        const byVictim = killedBy.get(victim) ?? new Map<PartyKey, number>();
        bump(byVictim, party);
        killedBy.set(victim, byVictim);
      }
    }
  }

  const parties = [...appearances.keys()];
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

  for (const [key, weight] of friendly) {
    const [a, b] = key.split('|') as [PartyKey, PartyKey];
    // 一次同场不算同盟：出场少的一方可能同时和敌对双方同场，由后面的挂靠步骤单独处理
    if (weight < 2) {
      continue;
    }
    const enemy = (hostile.get(`${a}>${b}`) ?? 0) + (hostile.get(`${b}>${a}`) ?? 0);
    if (enemy >= weight) {
      continue;
    }
    parent.set(find(a), find(b));
  }

  // 单独的一方：挂到同场最多的那一拨（只挂单独的，所以不会把两拨粘在一起）
  const friendlyWeight = (a: PartyKey, b: PartyKey) => friendly.get(pairKey(a, b)) ?? 0;
  const enemyWeight = (a: PartyKey, b: PartyKey) =>
    (hostile.get(`${a}>${b}`) ?? 0) + (hostile.get(`${b}>${a}`) ?? 0);
  const sizeOf = new Map<PartyKey, number>();
  for (const party of parties) {
    sizeOf.set(find(party), (sizeOf.get(find(party)) ?? 0) + 1);
  }
  for (const party of [...parties].sort()) {
    if (sizeOf.get(find(party)) !== 1 || !attackerAppearances.has(party)) {
      continue;
    }
    const byGroup = new Map<PartyKey, { friend: number; enemy: number }>();
    for (const other of parties) {
      if (other === party) {
        continue;
      }
      const entry = byGroup.get(find(other)) ?? { friend: 0, enemy: 0 };
      entry.friend += friendlyWeight(party, other);
      entry.enemy += enemyWeight(party, other);
      byGroup.set(find(other), entry);
    }
    const best = [...byGroup.entries()]
      .filter(([, { friend, enemy }]) => friend > 0 && enemy < friend)
      .sort((a, b) => b[1].friend - a[1].friend || (a[0] < b[0] ? -1 : 1))[0];
    if (best) {
      sizeOf.set(find(party), 0);
      parent.set(find(party), best[0]);
      sizeOf.set(best[0], (sizeOf.get(best[0]) ?? 0) + 1);
    }
  }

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

  // 只当过受害者、没有同盟证据的一方：归到攻击它的那拨的对立面（最大的其他拨）
  const rootOf = (party: PartyKey) => find(party);
  const victimOnly = parties.filter(
    (party) => !attackerAppearances.has(party) && groups.get(rootOf(party))!.length === 1,
  );
  const anchors = new Map<PartyKey, PartyKey>();
  for (const party of victimOnly) {
    const killers = killedBy.get(party);
    if (!killers) {
      continue;
    }
    const weightByGroup = new Map<PartyKey, number>();
    for (const [killer, count] of killers) {
      bump(weightByGroup, rootOf(killer), count);
    }
    const mainKillerGroup = [...weightByGroup.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const candidates = [...groups.entries()]
      .filter(
        ([root, list]) =>
          !weightByGroup.has(root) &&
          root !== rootOf(party) &&
          list.some((p) => attackerAppearances.has(p)),
      )
      .sort((a, b) => headcount(b[1]) - headcount(a[1]));
    let target: PartyKey | undefined = candidates[0]?.[0];
    if (!target && mainKillerGroup) {
      // 没有别的拨可归时，被同一拨打的受害方合并成同一拨
      target = anchors.get(mainKillerGroup);
      if (!target) {
        anchors.set(mainKillerGroup, rootOf(party));
      }
    }
    if (target) {
      groups.delete(rootOf(party));
      parent.set(party, target);
      groups.set(target, [...groups.get(target)!, party]);
    }
  }

  const total = headcount(parties) || 1;
  const sized = [...groups.values()]
    .map((list) => ({ list, count: headcount(list) }))
    .sort((a, b) => b.count - a.count || (a.list[0]! < b.list[0]! ? -1 : 1));

  const sides: SideGroup[] = [];
  const other: PartyKey[] = [];
  const assignment = new Map<PartyKey, string>();
  for (const { list, count } of sized) {
    if (count / total < options.minShare) {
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
