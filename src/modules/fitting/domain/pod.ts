import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { moveItemToCargo } from './model';

/**
 * 克隆体上的脑插和增效剂。
 *
 * 一件脑插 / 增效剂只会在一个地方：激活了就在克隆体上（implant / booster 槽），不占货柜；
 * 没激活就在货柜里，占货柜体积。激活和停用都是移动，不是复制，所以显示、估价和导出都只算一次。
 */

export type PodKind = 'implant' | 'booster';

export interface PodSlot {
  kind: PodKind;
  /** 游戏里的槽位编号（脑插属性 331 / 增效剂属性 1087），从 1 开始 */
  index: number;
}

/** typeID → 该物品只能放的槽位 */
export type PodSlots = ReadonlyMap<number, PodSlot>;

const isPodItem = (item: FitItem): boolean =>
  item.slot.type === 'implant' || item.slot.type === 'booster';

const podItems = (fit: Fit): FitItem[] =>
  fit.items
    .filter(isPodItem)
    .sort(
      (a, b) => ('index' in a.slot ? a.slot.index : 0) - ('index' in b.slot ? b.slot.index : 0),
    );

/** 激活的脑插，按槽位排序 */
export const implantItems = (fit: Fit): FitItem[] =>
  podItems(fit).filter((item) => item.slot.type === 'implant');

/** 激活的增效剂，按槽位排序 */
export const boosterItems = (fit: Fit): FitItem[] =>
  podItems(fit).filter((item) => item.slot.type === 'booster');

const slotKey = (slot: PodSlot): string => `${slot.kind}-${slot.index}`;

const inSlot = (item: FitItem, slot: PodSlot): boolean =>
  item.slot.type === slot.kind && 'index' in item.slot && item.slot.index === slot.index;

const place = (fit: Fit, typeID: number, slot: PodSlot): Fit => ({
  ...fit,
  items: [
    ...fit.items,
    { type_id: typeID, slot: { type: slot.kind, index: slot.index }, state: 'active' },
  ],
});

/** 从货柜里拿走一件；货柜里没有时原样返回 */
function takeFromCargo(fit: Fit, typeID: number): Fit {
  const source = fit.items.find((item) => item.slot.type === 'cargo' && item.type_id === typeID);
  if (!source) {
    return fit;
  }
  const rest = (source.quantity ?? 1) - 1;
  return {
    ...fit,
    items: fit.items.flatMap((item) =>
      item !== source ? [item] : rest > 0 ? [{ ...item, quantity: rest }] : [],
    ),
  };
}

/**
 * 整理克隆体：每件放到游戏里真正的槽位，同一槽位只留第一件，其余退回货柜。
 * `activateCargo` 时再把货柜里的脑插 / 增效剂各移一件到空着的槽位（导入时用）。
 */
export function settlePod(fit: Fit, slots: PodSlots, activateCargo = false): Fit {
  const taken = new Set<string>();
  const extra: number[] = [];
  let changed = false;
  const items: FitItem[] = [];
  for (const item of fit.items) {
    if (!isPodItem(item) || !('index' in item.slot)) {
      items.push(item);
      continue;
    }
    const slot = slots.get(item.type_id) ?? {
      kind: item.slot.type as PodKind,
      index: item.slot.index,
    };
    if (taken.has(slotKey(slot))) {
      extra.push(item.type_id);
      changed = true;
      continue;
    }
    taken.add(slotKey(slot));
    if (inSlot(item, slot)) {
      items.push(item);
    } else {
      items.push({ ...item, slot: { type: slot.kind, index: slot.index } });
      changed = true;
    }
  }
  let next = changed ? { ...fit, items } : fit;
  if (activateCargo) {
    for (const item of fit.items) {
      const slot = item.slot.type === 'cargo' ? slots.get(item.type_id) : undefined;
      if (slot && !taken.has(slotKey(slot))) {
        taken.add(slotKey(slot));
        next = place(takeFromCargo(next, item.type_id), item.type_id, slot);
      }
    }
  }
  for (const typeID of extra) {
    next = moveItemToCargo(next, typeID);
  }
  return next;
}

/**
 * 激活一件：货柜里有就从货柜移过来，没有就新加一件；原来占着这个槽位的退回货柜。
 * 查不到它的槽位，或者同一种已经激活时不变。
 */
export function activatePodItem(fit: Fit, slots: PodSlots, typeID: number): Fit {
  const slot = slots.get(typeID);
  if (!slot) {
    return fit;
  }
  const settled = settlePod(fit, slots);
  const occupant = settled.items.find((item) => inSlot(item, slot));
  if (occupant?.type_id === typeID) {
    return settled;
  }
  const freed = occupant ? deactivatePodItem(settled, slot) : settled;
  return place(takeFromCargo(freed, typeID), typeID, slot);
}

/** 从克隆体上去掉一件，不放回货柜 */
export function removePodItem(fit: Fit, slot: PodSlot): Fit {
  return { ...fit, items: fit.items.filter((item) => !inSlot(item, slot)) };
}

/** 克隆体上的全部放回货柜（建筑没有驾驶员的克隆体） */
export function podToCargo(fit: Fit): Fit {
  const pod = podItems(fit);
  return pod.reduce((next, item) => moveItemToCargo(next, item.type_id), {
    ...fit,
    items: fit.items.filter((item) => !isPodItem(item)),
  });
}

/** 停用一件：放回货柜 */
export function deactivatePodItem(fit: Fit, slot: PodSlot): Fit {
  const item = fit.items.find((entry) => inSlot(entry, slot));
  return item ? moveItemToCargo(removePodItem(fit, slot), item.type_id) : fit;
}
