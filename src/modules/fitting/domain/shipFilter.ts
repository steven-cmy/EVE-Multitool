import { CAPITAL_COLUMN, FITS_TO_COLUMN, type FittingIndexRow } from '@/core/sde';
import type { RackKind } from './model';

/** 当前舰船信息，用于过滤浏览器里“这艘船装不了”的装备 */
export interface ShipInfo {
  typeID: number;
  groupID: number;
  rigSize?: number;
  /** 能否装旗舰装备；索引较旧时是 undefined，不做这项过滤 */
  capital?: boolean;
  categoryID?: number;
}

const STRUCTURE_CATEGORY = 65;
const STRUCTURE_MODULE_CATEGORY = 66;
const MODULE_CATEGORY = 7;

const asList = (value: number[] | number | null | undefined): number[] =>
  Array.isArray(value) ? value.filter((entry) => entry > 0) : [];

/**
 * 判断索引里的物品能否装到当前船上。
 *
 * 只做能静态判断的规则（数量、CPU、电网、技能在装上时检查），和计算引擎的校验一致：
 * canFitShipType* / canFitShipGroup*：
 * - 两类限制都有时，任一匹配即可（游戏里是“白名单并集”）；
 * - 只有一类时必须匹配；
 * - 子系统另有 fitsToShipType（属性 1380）：必须正好是这一艘船型，与上面两类限制同时成立；
 * - 改装件还需要尺寸一致；
 * - 旗舰尺寸的装备只能装在旗舰（或建筑）上；
 * - 建筑装备只能装在建筑上，舰船装备不能装在建筑上。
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

  if (
    ship.capital === false &&
    (row[1] === MODULE_CATEGORY || row[1] === STRUCTURE_MODULE_CATEGORY) &&
    row[CAPITAL_COLUMN]
  ) {
    return false;
  }

  if (
    ship.categoryID !== undefined &&
    (row[1] === MODULE_CATEGORY || row[1] === STRUCTURE_MODULE_CATEGORY) &&
    (ship.categoryID === STRUCTURE_CATEGORY) !== (row[1] === STRUCTURE_MODULE_CATEGORY)
  ) {
    return false;
  }

  const rigSize = row[11] ?? 0;
  if (slotKind === 'rig' && rigSize > 0 && (ship.rigSize ?? 0) > 0 && rigSize !== ship.rigSize) {
    return false;
  }

  return true;
}
