import type { Fit, FitItem, State } from '@eveshipfit/dogma-engine';
import { RACKS, type RackKind } from './model';
import { scenarioOf } from './scenario';

/** 放在各舱里的东西按舱合计，不分格子 */
export type ChangeBay = 'cargo' | 'drones' | 'fighters' | 'implants' | 'boosters';

/** 一次修改里的一项变化；相同的合并，`count` 是件数 */
export type FitChange =
  | { kind: 'ship'; typeID: number }
  | { kind: 'add' | 'remove'; typeID: number; count: number; bay?: ChangeBay }
  | { kind: 'move' | 'mutation'; typeID: number; count: number }
  | { kind: 'charge'; typeID: number; count: number; from?: number; to?: number }
  | { kind: 'state'; typeID: number; count: number; from: State; to: State }
  | { kind: 'groups' }
  | { kind: 'conditions' };

const BAY_OF: Partial<Record<FitItem['slot']['type'], ChangeBay>> = {
  cargo: 'cargo',
  drone_bay: 'drones',
  fighter_bay: 'fighters',
  fighter_tube: 'fighters',
  implant: 'implants',
  booster: 'boosters',
};

const isModule = (item: FitItem) => RACKS.includes(item.slot.type as RackKind);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** 两套装配之间具体改了什么 */
export function fitChanges(before: Fit, after: Fit): FitChange[] {
  const changes = new Map<string, FitChange>();
  const push = (change: FitChange) => {
    const { count = 0, ...rest } = change as FitChange & { count?: number };
    const key = JSON.stringify(rest);
    const known = changes.get(key) as { count: number } | undefined;
    if (known) {
      known.count += count;
    } else {
      changes.set(key, { ...change });
    }
  };

  if (before.ship.type_id !== after.ship.type_id) {
    push({ kind: 'ship', typeID: after.ship.type_id });
  }

  const slots = (fit: Fit) =>
    new Map(
      fit.items
        .filter(isModule)
        .map((item) => [`${item.slot.type}-${(item.slot as { index: number }).index}`, item]),
    );
  const [was, now] = [slots(before), slots(after)];
  const removed = new Map<number, number>();
  const added = new Map<number, number>();
  const count = (map: Map<number, number>, item: FitItem | undefined) => {
    if (item) {
      map.set(item.type_id, (map.get(item.type_id) ?? 0) + 1);
    }
  };
  let grouped = false;
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const [a, b] = [was.get(key), now.get(key)];
    if (!a || !b || a.type_id !== b.type_id) {
      count(removed, a);
      count(added, b);
      continue;
    }
    const typeID = b.type_id;
    if (a.charge?.type_id !== b.charge?.type_id) {
      push({ kind: 'charge', typeID, count: 1, from: a.charge?.type_id, to: b.charge?.type_id });
    }
    if (a.state !== b.state) {
      push({ kind: 'state', typeID, count: 1, from: a.state, to: b.state });
    }
    if (!same(a.mutation, b.mutation)) {
      push({ kind: 'mutation', typeID, count: 1 });
    }
    const groupOf = (item: FitItem) => (item as { weaponGroup?: number }).weaponGroup;
    grouped ||= groupOf(a) !== groupOf(b);
  }
  // 从一个槽位消失、又在另一个槽位出现的同一种装备是移动
  for (const [typeID, gone] of removed) {
    const moved = Math.min(gone, added.get(typeID) ?? 0);
    if (moved > 0) {
      push({ kind: 'move', typeID, count: moved });
      added.set(typeID, added.get(typeID)! - moved);
    }
    if (gone > moved) {
      push({ kind: 'remove', typeID, count: gone - moved });
    }
  }
  for (const [typeID, more] of added) {
    if (more > 0) {
      push({ kind: 'add', typeID, count: more });
    }
  }

  const stock = new Map<string, { typeID: number; bay: ChangeBay; count: number }>();
  for (const [fit, sign] of [
    [before, -1],
    [after, 1],
  ] as const) {
    for (const item of fit.items) {
      const bay = BAY_OF[item.slot.type];
      if (bay) {
        const key = `${bay}-${item.type_id}`;
        const entry = stock.get(key) ?? { typeID: item.type_id, bay, count: 0 };
        entry.count += sign * (item.quantity ?? 1);
        stock.set(key, entry);
      }
    }
  }
  for (const { typeID, bay, count: delta } of stock.values()) {
    if (delta !== 0) {
      push({ kind: delta > 0 ? 'add' : 'remove', typeID, count: Math.abs(delta), bay });
    }
  }

  const conditions = (fit: Fit) => {
    const { boosts, environment } = scenarioOf(fit);
    return { boosts, environment };
  };
  // 只在没有别的变化时提分组：拆装武器会顺带改组号
  if (grouped && changes.size === 0) {
    push({ kind: 'groups' });
  }
  if (!same(conditions(before), conditions(after))) {
    push({ kind: 'conditions' });
  }
  return [...changes.values()];
}
