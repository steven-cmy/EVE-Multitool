import type { SdeTypeDogma } from '@/core/sde';

/**
 * 装配槽位判断（纯函数）。
 *
 * 舰船槽位来自 `typeDogma` 的属性；装备属于哪个槽位看它带有的"标记类"效果 ID
 * （这些效果没有 modifierInfo，只标记槽位，见方案 P0）。
 */

export type SlotKind = 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'service' | 'unknown';

/** 标记类效果 ID → 槽位 */
export const SLOT_MARKER_EFFECTS: Record<number, SlotKind> = {
  11: 'low',
  12: 'high',
  13: 'mid',
  2663: 'rig',
  3772: 'subsystem',
  6306: 'service',
};

/** fitting-index.json 里的 slotCode → 槽位（0 表示未知） */
export const SLOT_CODE_TO_KIND: Record<number, SlotKind> = {
  1: 'high',
  2: 'mid',
  3: 'low',
  4: 'rig',
  5: 'subsystem',
  6: 'service',
};

export const slotKindFromCode = (code: number | undefined): SlotKind | undefined =>
  code === undefined || code === 0 ? undefined : SLOT_CODE_TO_KIND[code];

export interface ShipSlots {
  high: number;
  mid: number;
  low: number;
  rig: number;
  turret: number;
  launcher: number;
}

const attribute = (dogma: SdeTypeDogma | undefined, attributeID: number): number => {
  if (!dogma) {
    return 0;
  }
  const entry = dogma.dogmaAttributes.find((item) => item.attributeID === attributeID);
  return entry?.value ?? 0;
};

/** 舰船槽位与硬点：14 hi / 13 med / 12 low / 1137 rig / 102 turret / 101 launcher */
export function shipSlots(dogma: SdeTypeDogma | undefined): ShipSlots {
  return {
    high: attribute(dogma, 14),
    mid: attribute(dogma, 13),
    low: attribute(dogma, 12),
    rig: attribute(dogma, 1137),
    turret: attribute(dogma, 102),
    launcher: attribute(dogma, 101),
  };
}

/** 装备属于哪个槽位：优先看标记效果，再看硬点效果（40 发射器 / 42 炮台） */
export function moduleSlotKind(effectIDs: Iterable<number>): SlotKind {
  const ids = new Set(effectIDs);
  for (const [effectID, kind] of Object.entries(SLOT_MARKER_EFFECTS)) {
    if (ids.has(Number(effectID))) {
      return kind;
    }
  }
  return 'unknown';
}

/** 是否为炮台/发射器类装备（硬点效果 42 / 40） */
export function isWeaponModule(effectIDs: Iterable<number>): boolean {
  const ids = new Set(effectIDs);
  return ids.has(42) || ids.has(40);
}
