import {
  DAMAGE_TYPES,
  type CharterRow,
  type ControlTower,
  type StarbaseData,
  type StarbaseStructure,
} from './data';
import type { PlanRow, Space, StarbasePlan } from './plan';

/**
 * 叠加惩罚：第 n 强的加成只剩 exp(-((n-1)/2.67)²)。
 * SDE 把控制塔的四个护盾抗性标成不可叠加（stackable = false），强化阵列又不在免除惩罚的分类里，
 * 所以和舰船抗性一样算。
 */
const penalty = (index: number): number => Math.exp(-((index / 2.67) ** 2));

/** 多个承伤倍率叠加后的总倍率 */
export const stackResonance = (multipliers: readonly number[]): number =>
  multipliers
    .filter((value) => value !== 1)
    .sort((a, b) => a - b)
    .reduce((total, value, index) => total * (1 - (1 - value) * penalty(index)), 1);

export interface LoadStats {
  cpu: number;
  power: number;
}

const onlineRows = (rows: readonly PlanRow[], data: StarbaseData) =>
  rows.flatMap((row) => {
    const structure = data.structureByID.get(row.typeID);
    return row.online && structure ? [{ structure, quantity: row.quantity }] : [];
  });

/** 在线建筑占用的 CPU 和能量栅格 */
export const loadOf = (rows: readonly PlanRow[], data: StarbaseData): LoadStats =>
  onlineRows(rows, data).reduce(
    (sum, { structure, quantity }) => ({
      cpu: sum.cpu + structure.cpu * quantity,
      power: sum.power + structure.power * quantity,
    }),
    { cpu: 0, power: 0 },
  );

/** 护盾抗性（0–1），按 DAMAGE_TYPES 的顺序 */
export const shieldResists = (
  tower: ControlTower,
  rows: readonly PlanRow[],
  data: StarbaseData,
): number[] =>
  DAMAGE_TYPES.map((_, index) => {
    const multipliers = onlineRows(rows, data).flatMap(({ structure, quantity }) =>
      structure.resonance ? Array<number>(quantity).fill(structure.resonance[index]!) : [],
    );
    return 1 - tower.resonance[index]! * stackResonance(multipliers);
  });

/** 四种伤害各占四分之一时的有效护盾 */
export const uniformEhp = (shield: number, resists: readonly number[]): number =>
  shield / (resists.reduce((sum, value) => sum + (1 - value), 0) / resists.length);

/** 各类星系里的安全等级范围；没有真实星系，所以只按类别判断能不能锚定 */
const SPACE_RANGE: Record<Space, [min: number, max: number]> = {
  high: [0.5, 1],
  low: [0.1, 0.4],
  null: [-1, 0],
};

/** 这类星系里有没有能锚定这座建筑的安全等级 */
export const canAnchor = (structure: StarbaseStructure, space: Space): boolean => {
  const [min, max] = SPACE_RANGE[space];
  return (structure.securityMax ?? 1) >= min && (structure.securityMin ?? -1) <= max;
};

/** 需要消耗的宪章：只有高安，且选了星系主权势力 */
export const charterOf = (tower: ControlTower, plan: StarbasePlan): CharterRow | undefined =>
  plan.space === 'high' ? tower.charters.find((row) => row.typeID === plan.charter) : undefined;

export interface FuelStats {
  perHour: number;
  /** 舱里最多能放的数量；燃料舱按燃料块和宪章能同时撑满的小时数算 */
  capacity: number;
  amount: number;
  /** 能撑的完整小时数；控制塔每小时扣一次，不足一小时的部分用不上 */
  hours: number;
  /** 不够再撑一小时的零头 */
  leftover: number;
  volume: number;
  overCapacity: boolean;
}

/** 浮点误差会让正好装满的情况少算一小时 */
const floor = (value: number): number => Math.floor(value + 1e-9);

const consumption = (
  perHour: number,
  capacity: number,
  unitVolume: number,
  wanted: number | undefined,
): FuelStats => {
  const amount = wanted ?? capacity;
  return {
    perHour,
    capacity,
    amount,
    hours: Math.floor(amount / perHour),
    leftover: amount % perHour,
    volume: amount * unitVolume,
    overCapacity: amount > capacity,
  };
};

export interface FuelBayStats extends FuelStats {
  /** 和这些燃料块一起放的宪章数量；不需要宪章时是 0 */
  charters: number;
}

export const fuelStats = (
  tower: ControlTower,
  charter: CharterRow | undefined,
  data: StarbaseData,
  wanted?: number,
): FuelBayStats => {
  const unit = data.volumes[tower.fuel.typeID] ?? 0;
  const charterUnit = charter ? (data.volumes[charter.typeID] ?? 0) : 0;
  const hourly = tower.fuel.perHour * unit + (charter?.perHour ?? 0) * charterUnit;
  const capacity = floor(tower.fuelBay / hourly) * tower.fuel.perHour;
  const stats = consumption(tower.fuel.perHour, capacity, unit, wanted);
  const charters = stats.hours * (charter?.perHour ?? 0);
  const volume = stats.volume + charters * charterUnit;
  return { ...stats, charters, volume, overCapacity: volume > tower.fuelBay + 1e-6 };
};

export const strontiumStats = (
  tower: ControlTower,
  data: StarbaseData,
  wanted?: number,
): FuelStats => {
  const unit = data.volumes[tower.strontium.typeID] ?? 0;
  return consumption(tower.strontium.perHour, floor(tower.strontiumBay / unit), unit, wanted);
};

/** 要撑这么多小时需要的数量；不足一小时的按一小时算 */
export const amountForHours = (hours: number, perHour: number): number =>
  Math.ceil(hours - 1e-9) * perHour;
