import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import {
  addDrone,
  addFighter,
  droneKey,
  fighterStacks,
  droneStacks,
  itemAt,
  moveItemToCargo,
  removeCargo,
  removeDrone,
  removeFighter,
  setDroneQuantity,
  stackKey,
  cargoStacks,
  type RackKind,
} from './model';
import { deactivatePodItem, removePodItem, type PodSlot } from './pod';

/** 从各舱拖出物品时对装配的修改（纯函数） */

/** 各舱里的一行：货柜和舰载机仓按 typeID，无人机按 droneKey，激活的脑插 / 增效剂按槽位 */
export type BayStack =
  | { bay: 'cargo' | 'fighters'; typeID: number }
  | { bay: 'drones'; typeID: number; key: string }
  | { bay: 'implants' | 'boosters'; typeID: number; slot: PodSlot };

export function stackQuantity(fit: Fit, stack: BayStack): number {
  switch (stack.bay) {
    case 'cargo':
      return cargoStacks(fit).find((entry) => entry.typeID === stack.typeID)?.quantity ?? 0;
    case 'fighters':
      return fighterStacks(fit).find((entry) => entry.typeID === stack.typeID)?.quantity ?? 0;
    case 'drones':
      return droneStacks(fit).find((entry) => stackKey(entry) === stack.key)?.quantity ?? 0;
    default:
      return 1;
  }
}

/** 整叠删掉 */
export function removeStack(fit: Fit, stack: BayStack): Fit {
  switch (stack.bay) {
    case 'cargo':
      return removeCargo(fit, stack.typeID);
    case 'fighters':
      return removeFighter(fit, stack.typeID);
    case 'drones':
      return removeDrone(fit, stack.key);
    default:
      return removePodItem(fit, stack.slot);
  }
}

/** 从货柜拿走若干件，拿完就去掉这一叠 */
export function takeCargo(fit: Fit, typeID: number, count: number): Fit {
  let left = count;
  return {
    ...fit,
    items: fit.items.flatMap((item): FitItem[] => {
      if (left <= 0 || item.slot.type !== 'cargo' || item.type_id !== typeID) {
        return [item];
      }
      const quantity = item.quantity ?? 1;
      const taken = Math.min(quantity, left);
      left -= taken;
      return quantity > taken ? [{ ...item, quantity: quantity - taken }] : [];
    }),
  };
}

/** 整叠移到货柜。突变无人机不能移：货柜按类型合并，存不下突变数值 */
export function stackToCargo(fit: Fit, stack: BayStack): Fit {
  if (stack.bay === 'cargo') {
    return fit;
  }
  if (stack.bay === 'implants' || stack.bay === 'boosters') {
    return deactivatePodItem(fit, stack.slot);
  }
  return moveItemToCargo(removeStack(fit, stack), stack.typeID, stackQuantity(fit, stack));
}

/** 货柜里的整叠无人机移到无人机舱 */
export function cargoToDrones(fit: Fit, typeID: number): Fit {
  const moved = stackQuantity(fit, { bay: 'cargo', typeID });
  const next = addDrone(removeCargo(fit, typeID), typeID);
  const total = next.items.find(
    (item) => item.slot.type === 'drone_bay' && droneKey(item) === String(typeID),
  )!.quantity!;
  return setDroneQuantity(next, typeID, total + moved - 1);
}

/** 货柜里的整叠舰载机移到舰载机仓 */
export const cargoToFighters = (fit: Fit, typeID: number): Fit =>
  addFighter(removeCargo(fit, typeID), typeID, stackQuantity(fit, { bay: 'cargo', typeID }));

/**
 * 把一个槽位腾出来给货柜里的装备：原来的装备和弹药放回货柜。
 * 突变装备不放回去，因为货柜存不下突变数值。
 */
export function swapOutToCargo(
  fit: Fit,
  kind: RackKind,
  index: number,
  chargeCount: number,
): Fit {
  const item = itemAt(fit, kind, index);
  if (!item) {
    return fit;
  }
  const next = item.mutation ? fit : moveItemToCargo(fit, item.type_id);
  return item.charge ? moveItemToCargo(next, item.charge.type_id, chargeCount) : next;
}

/** 一个能装这种弹药的槽位 */
export interface LoadTarget {
  kind: RackKind;
  index: number;
  /** 装满要多少发 */
  count: number;
  /** 换下来的弹药有多少发，放回货柜；0 表示不放回 */
  returned: number;
}

/** 从货柜上弹：按顺序装，货柜里用完为止；返回实际用掉的发数 */
export function loadFromCargo(
  fit: Fit,
  typeID: number,
  targets: LoadTarget[],
): { fit: Fit; used: number; loaded: number } {
  let left = stackQuantity(fit, { bay: 'cargo', typeID });
  let used = 0;
  let loaded = 0;
  let next = fit;
  for (const target of targets) {
    const item = itemAt(next, target.kind, target.index);
    if (left <= 0) {
      break;
    }
    if (!item) {
      continue;
    }
    const count = Math.min(left, target.count);
    left -= count;
    used += count;
    loaded += 1;
    if (item.charge && target.returned > 0) {
      next = moveItemToCargo(next, item.charge.type_id, target.returned);
    }
    next = {
      ...next,
      items: next.items.map((entry) =>
        entry === item ? { ...entry, charge: { type_id: typeID } } : entry,
      ),
    };
  }
  return { fit: takeCargo(next, typeID, used), used, loaded };
}
