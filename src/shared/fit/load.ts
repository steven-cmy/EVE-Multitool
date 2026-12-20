import { getGroup, getType, type SdeType } from '@/core/sde';
import type { FitItem } from '@/core/capabilities/kills/types';
import { normalizeFit, type NormalizedFit } from './fit';

const CHARGE_CATEGORY = 8;

export interface LoadedFit {
  fit: NormalizedFit;
  /** 装配里用到的类型（含舰船）的静态数据 */
  types: Map<number, SdeType>;
}

/** 弹药要靠静态数据里的类别认出来，所以整理装配前先把类型查齐 */
export async function loadFit(shipTypeID: number, items: FitItem[]): Promise<LoadedFit> {
  const ids = [...new Set([shipTypeID, ...items.map((item) => item.typeID)])];
  const types = new Map<number, SdeType>();
  const charges = new Set<number>();
  await Promise.all(
    ids.map(async (id) => {
      const type = await getType(id);
      if (!type) return;
      types.set(id, type);
      if ((await getGroup(type.groupID))?.categoryID === CHARGE_CATEGORY) charges.add(id);
    }),
  );
  return { fit: normalizeFit(shipTypeID, items, (id) => charges.has(id)), types };
}
