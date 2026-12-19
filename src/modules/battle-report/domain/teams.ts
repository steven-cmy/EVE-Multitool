import { NPC_PARTY, OTHER_SIDE, type PartyKey } from './sides';

const sideNumber = (id: string): number => Number(/^side-(\d+)$/.exec(id)?.[1] ?? Infinity);

/** 团队的排列顺序：参与人数从多到少，一样多时按 side 编号；「其他」固定在最后 */
export function compareTeams(
  a: { id: string; pilots: number },
  b: { id: string; pilots: number },
): number {
  const other = Number(a.id === OTHER_SIDE) - Number(b.id === OTHER_SIDE);
  return other || b.pilots - a.pilots || sideNumber(a.id) - sideNumber(b.id);
}

/**
 * 一个团队用谁命名：参与人数最多的联盟/军团；人数一样时伤害高的优先，再一样才取名字靠前的。
 * NPC 只有在整边没有别人时才算。
 */
export function leadingParty(
  parties: readonly PartyKey[],
  pilots: ReadonlyMap<PartyKey, number>,
  nameOf: (party: PartyKey) => string,
  damage: ReadonlyMap<PartyKey, number> = new Map(),
): PartyKey | undefined {
  const players = parties.filter((party) => party !== NPC_PARTY);
  return [...(players.length ? players : parties)].sort(
    (a, b) =>
      (pilots.get(b) ?? 0) - (pilots.get(a) ?? 0) ||
      (damage.get(b) ?? 0) - (damage.get(a) ?? 0) ||
      nameOf(a).localeCompare(nameOf(b)),
  )[0];
}
