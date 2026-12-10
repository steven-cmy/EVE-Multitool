import { FITS_TO_COLUMN, type FittingIndexRow } from '@/core/sde';
import type { RackKind } from './model';

/** 当前舰船信息，用于过滤浏览器里“这艘船装不了”的装备 */
export interface ShipInfo {
  typeID: number;
  groupID: number;
  rigSize?: number;
}

const asList = (value: number[] | number | null | undefined): number[] =>
  Array.isArray(value) ? value.filter((entry) => entry > 0) : [];

/**
 * 判断索引里的物品能否装到当前船上。
 *
 * 规则来自 SDE 的 canFitShipType1..4 / canFitShipGroup01..04：
 * - 两类限制都有时，任一匹配即可（游戏里是“白名单并集”）；
 * - 只有一类时必须匹配；
 * - 子系统另有 fitsToShipType（属性 1380）：必须正好是这一艘船型，与上面两类限制同时成立；
 * - 改装件还需要尺寸一致。
 */
export function shipAllowed(
  row: FittingIndexRow,
  ship: ShipInfo | undefined,
  slotKind?: RackKind,
): boolean {
  if (!ship) {
    return true;
  }

  const types = asList(row[9]);
  const groups = asList(row[10]);
  const typeOk = types.length > 0 && types.includes(ship.typeID);
  const groupOk = groups.length > 0 && groups.includes(ship.groupID);

  if (types.length > 0 && groups.length > 0) {
    if (!typeOk && !groupOk) {
      return false;
    }
  } else if (types.length > 0) {
    if (!typeOk) {
      return false;
    }
  } else if (groups.length > 0) {
    if (!groupOk) {
      return false;
    }
  }

  const fitsTo = row[FITS_TO_COLUMN] ?? 0;
  if (fitsTo > 0 && fitsTo !== ship.typeID) {
    return false;
  }

  const rigSize = row[11] ?? 0;
  if (slotKind === 'rig' && rigSize > 0 && (ship.rigSize ?? 0) > 0 && rigSize !== ship.rigSize) {
    return false;
  }

  return true;
}
