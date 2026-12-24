/** 路线要用的舰船数据，来自 SDE；星图和生产计划的物流共用 */
import { getType, getTypeDogma } from '@/core/sde/queries';
import type { GateLimits } from './gateLimits';

const ATTRIBUTE = {
  speed: 37,
  agility: 70,
  warp: 600,
  fuelType: 866,
  range: 867,
  fuelPerLy: 868,
  capitalSize: 1785,
  noHighsec: 1970,
  fatigue: 1971,
};

export interface RouteShip {
  typeID: number;
  groupID: number;
  mass: number;
  capacity: number;
  /** 惯性系数 */
  agility: number;
  warp: number;
  speed: number;
  /** 跳跃疲劳的距离倍率 */
  fatigue: number;
  limits: GateLimits;
  jump?: { rangeLy: number; fuelTypeID: number; fuelPerLy: number };
}

export async function loadRouteShip(typeID: number): Promise<RouteShip | undefined> {
  const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);
  const value = (id: number) =>
    dogma?.dogmaAttributes.find((entry) => entry.attributeID === id)?.value;
  const [agility, warp, speed] = [
    value(ATTRIBUTE.agility),
    value(ATTRIBUTE.warp),
    value(ATTRIBUTE.speed),
  ];
  const [rangeLy, fuelTypeID, fuelPerLy] = [
    value(ATTRIBUTE.range),
    value(ATTRIBUTE.fuelType),
    value(ATTRIBUTE.fuelPerLy),
  ];
  if (!type?.mass || !agility || !warp || !speed) return undefined;
  return {
    typeID,
    groupID: type.groupID,
    mass: type.mass,
    capacity: type.capacity ?? 0,
    agility,
    warp,
    speed,
    fatigue: value(ATTRIBUTE.fatigue) ?? 1,
    limits: {
      noHighsec: value(ATTRIBUTE.noHighsec) === 1,
      capitalSize: value(ATTRIBUTE.capitalSize) === 1,
    },
    jump: rangeLy && fuelTypeID && fuelPerLy ? { rangeLy, fuelTypeID, fuelPerLy } : undefined,
  };
}
