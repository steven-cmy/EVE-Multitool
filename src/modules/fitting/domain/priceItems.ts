import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { fullLoadCount } from '@/shared/market/chargeLoad';

export interface TypeVolume {
  capacity?: number;
  volume?: number;
}

/**
 * 配装估价的物品清单：船体 + 每件装备 + 弹药。
 * 弹药按装满算（装备容量 ÷ 弹药体积向下取整，和粘贴估价一致）；缺容量/体积数据时按 1 发。
 */
export function buildPriceItems(
  fit: EsfFit,
  hasShip: boolean,
  volumes: ReadonlyMap<number, TypeVolume>,
): { typeID: number; quantity: number }[] {
  const map = new Map<number, number>();
  const add = (typeID: number, quantity = 1) => {
    map.set(typeID, (map.get(typeID) ?? 0) + quantity);
  };
  if (hasShip) {
    add(fit.ship.type_id);
  }
  for (const item of fit.items) {
    const quantity = item.quantity ?? 1;
    add(item.type_id, quantity);
    if (item.charge?.type_id) {
      const load = fullLoadCount(
        volumes.get(item.type_id)?.capacity,
        volumes.get(item.charge.type_id)?.volume,
      );
      add(item.charge.type_id, (load ?? 1) * quantity);
    }
  }
  return [...map].map(([typeID, quantity]) => ({ typeID, quantity }));
}
