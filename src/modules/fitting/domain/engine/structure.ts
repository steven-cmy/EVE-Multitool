import type { Calculation, Environment, Fit as EsfFit } from '@eveshipfit/dogma-engine';

/** Upwell 建筑特有的计算：服务模块、燃料、全功率状态、安全等级限制 */

const ATTRIBUTE = {
  serviceSlots: 2056,
  /** 服务模块每小时消耗的燃料块 */
  fuelPerHour: 2109,
  /** 服务模块上线时消耗的燃料块 */
  fuelToOnline: 2110,
  /** 能上线的最高安全等级：0 是 0.0，1 是低安，2 是高安 */
  onlineMaxSecurityClass: 2581,
  /** 全功率时护盾和装甲的倍率；有服务模块在线时引擎会把它改成大于 1 */
  fullPowerMultiplier: 2743,
} as const;

export interface StructureStats {
  fullPower: boolean;
  /** 在线的服务模块每小时消耗的燃料块（没有取整） */
  fuelPerHour: number;
  /** 在线的服务模块上线时一共消耗的燃料块 */
  fuelToOnline: number;
  /** 所选安全等级下不能上线、因此没有参与计算的装备数 */
  securityBlocked: number;
}

const SECURITY_CLASS: Record<NonNullable<Environment['security']>, number> = {
  high_sec: 2,
  low_sec: 1,
  null_sec: 0,
  wormhole: 0,
};

const isStructure = (calculation: Calculation): boolean =>
  (calculation.ship.attributes.get(ATTRIBUTE.serviceSlots)?.value ?? 0) > 0;

/** 所选安全等级下不能上线的装备（`fit.items` 里的位置）；引擎自己不检查这一条 */
export function securityBlocked(
  fit: EsfFit,
  calculation: Calculation,
  security: Environment['security'],
): Set<number> {
  const blocked = new Set<number>();
  if (!security || !isStructure(calculation)) {
    return blocked;
  }
  fit.items.forEach((item, index) => {
    const limit = calculation.items[index]?.attributes.get(ATTRIBUTE.onlineMaxSecurityClass)?.value;
    if (item.state !== 'offline' && limit !== undefined && limit < SECURITY_CLASS[security]) {
      blocked.add(index);
    }
  });
  return blocked;
}

/** 不是建筑时返回 undefined */
export function structureStats(
  fit: EsfFit,
  calculation: Calculation,
  blocked: ReadonlySet<number> = new Set(),
): StructureStats | undefined {
  if (!isStructure(calculation)) {
    return undefined;
  }
  const sum = (attribute: number): number =>
    fit.items.reduce(
      (total, item, index) =>
        item.slot.type === 'service' && item.state !== 'offline'
          ? total + (calculation.items[index]?.attributes.get(attribute)?.value ?? 0)
          : total,
      0,
    );
  return {
    fullPower: (calculation.ship.attributes.get(ATTRIBUTE.fullPowerMultiplier)?.value ?? 1) > 1,
    fuelPerHour: sum(ATTRIBUTE.fuelPerHour),
    fuelToOnline: sum(ATTRIBUTE.fuelToOnline),
    securityBlocked: blocked.size,
  };
}
