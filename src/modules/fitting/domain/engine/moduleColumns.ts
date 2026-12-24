import type { Calculation, Fit as EsfFit } from '@eveshipfit/dogma-engine';
import type { ModuleHeat, ShipHeat } from '../heatOrder';

/**
 * 列表模式每个模块一行的数值列（参考 PyFa 装配列表的 CPU / 能量 / 电容 / 射程列）。
 * 键为 `${槽位}-${序号}`，和界面里的槽位键一致。
 */
export interface ModuleColumns {
  cpu: number;
  power: number;
  /** 每秒耗电（GJ/s，只算开着的模块；正数表示消耗） */
  capPerSecond: number;
  /** 最佳射程（米）；导弹为飞行距离 */
  range: number;
  /** 失准范围（米） */
  falloff: number;
  /** 超载热量用的属性；旧调用方可能没有 */
  heat?: ModuleHeat;
}

const ATTRIBUTE = {
  hp: 9,
  capacitorNeed: 6,
  power: 30,
  maxVelocity: 37,
  cpu: 50,
  speed: 51,
  maxRange: 54,
  duration: 73,
  falloff: 158,
  explosionDelay: 281,
  moduleReactivationDelay: 669,
  heatAttenuationHi: 1259,
  heatAttenuationMed: 1261,
  heatAttenuationLow: 1262,
  heatAbsorbtionRateModifier: 1180,
  heatDamage: 1211,
  heatGenerationMultiplier: 1224,
  falloffEffectiveness: 2044,
} as const;

const MODULE_RACKS = new Set(['high', 'medium', 'low', 'rig', 'subsystem', 'service']);

export function moduleColumns(
  fit: EsfFit,
  calculation: Calculation,
): Record<string, ModuleColumns> {
  const columns: Record<string, ModuleColumns> = {};
  fit.items.forEach((item, index) => {
    if (!MODULE_RACKS.has(item.slot.type) || !('index' in item.slot)) {
      return;
    }
    const result = calculation.items[index];
    if (!result) {
      return;
    }
    const value = (id: number) => result.attributes.get(id)?.value ?? 0;
    const running = result.state === 'active' || result.state === 'overload';
    const cycle =
      Math.max(value(ATTRIBUTE.duration), value(ATTRIBUTE.speed)) +
      value(ATTRIBUTE.moduleReactivationDelay);
    const need = value(ATTRIBUTE.capacitorNeed);
    // 导弹：射程 = 导弹速度 × 飞行时间（PyFa 另算了加速段，这里取简单值）
    const charge = result.charge?.attributes;
    const missileRange =
      charge && (charge.get(ATTRIBUTE.explosionDelay)?.value ?? 0) > 0
        ? ((charge.get(ATTRIBUTE.maxVelocity)?.value ?? 0) *
            (charge.get(ATTRIBUTE.explosionDelay)?.value ?? 0)) /
          1000
        : 0;
    columns[`${item.slot.type}-${item.slot.index}`] = {
      cpu: value(ATTRIBUTE.cpu),
      power: value(ATTRIBUTE.power),
      capPerSecond: running && need > 0 && cycle > 0 ? need / (cycle / 1000) : 0,
      range: value(ATTRIBUTE.maxRange) || missileRange,
      falloff: value(ATTRIBUTE.falloff) || value(ATTRIBUTE.falloffEffectiveness),
      heat: {
        damage: value(ATTRIBUTE.heatDamage),
        absorption: value(ATTRIBUTE.heatAbsorbtionRateModifier),
        cycle: cycle / 1000,
        // 少数装备没有写结构值，按绝大多数装备的 40 算
        hp: value(ATTRIBUTE.hp) || 40,
      },
    };
  });
  return columns;
}

export function shipHeat(calculation: Calculation): ShipHeat {
  const value = (id: number) => calculation.ship.attributes.get(id)?.value ?? 0;
  return {
    generation: value(ATTRIBUTE.heatGenerationMultiplier),
    attenuation: {
      high: value(ATTRIBUTE.heatAttenuationHi),
      medium: value(ATTRIBUTE.heatAttenuationMed),
      low: value(ATTRIBUTE.heatAttenuationLow),
    },
  };
}
