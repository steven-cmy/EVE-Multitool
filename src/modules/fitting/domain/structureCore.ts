import type { Fit } from '@eveshipfit/dogma-engine';
import { addCargo, setCargoQuantity } from './model';

/**
 * 建筑的量子核心。
 *
 * 核心没有任何属性和效果，引擎、EFT、ESI 装配也都没有核心槽，所以存成货柜里的一件物品：
 * 建筑没有普通货柜，货柜里有本建筑要求的那种核心就算装上了。这样导入导出、分享和估价都不用另外处理。
 */

/** 建筑要求的核心类型（structureRequiresDeedType）；势力建筑也有这个属性 */
export const REQUIRED_CORE_ATTRIBUTE = 3101;
export const CORE_GROUP = 4086;

export const hasCore = (fit: Fit, coreTypeID: number): boolean =>
  fit.items.some((item) => item.slot.type === 'cargo' && item.type_id === coreTypeID);

export const removeCore = (fit: Fit, coreTypeID: number): Fit =>
  hasCore(fit, coreTypeID) ? setCargoQuantity(fit, coreTypeID, 0) : fit;

/** 一座建筑只装一个 */
export const installCore = (fit: Fit, coreTypeID: number): Fit =>
  addCargo(removeCore(fit, coreTypeID), coreTypeID, 1);
