import { CAPSULE_TYPE_IDS } from './stats';

/** 一种船在一队里的出场与损失 */
export interface CompositionShip {
  shipTypeID: number;
  /** 出场的飞行员数（一个人开过几种船，每种各算一艘） */
  pilots: number;
  losses: number;
}

export interface CompositionType {
  shipTypeID: number;
  count: number;
  lost: number;
}

export interface CompositionGroup {
  groupID: number;
  name: string;
  count: number;
  lost: number;
  types: CompositionType[];
}

/**
 * 一队的舰队组成：按舰种分类（战列舰、巡洋舰、后勤……）汇总艘数，再展开到具体船型。
 * 只用击毁报告里有的参与者船型；胶囊不算；查不到分类的归到 groupID 0（名字由调用方给）。
 */
export function buildComposition(
  ships: CompositionShip[],
  groupOf: ReadonlyMap<number, { groupID: number; name: string }>,
  unknownName: string,
): CompositionGroup[] {
  const groups = new Map<number, CompositionGroup>();
  for (const ship of ships) {
    if (CAPSULE_TYPE_IDS.has(ship.shipTypeID) || ship.pilots + ship.losses === 0) continue;
    const info = groupOf.get(ship.shipTypeID) ?? { groupID: 0, name: unknownName };
    const group = groups.get(info.groupID) ?? {
      groupID: info.groupID,
      name: info.name,
      count: 0,
      lost: 0,
      types: [],
    };
    group.count += ship.pilots;
    group.lost += ship.losses;
    group.types.push({ shipTypeID: ship.shipTypeID, count: ship.pilots, lost: ship.losses });
    groups.set(info.groupID, group);
  }
  for (const group of groups.values()) {
    group.types.sort((a, b) => b.count - a.count || a.shipTypeID - b.shipTypeID);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.groupID - b.groupID);
}
