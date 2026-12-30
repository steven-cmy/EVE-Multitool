import type { CapacitorDrain } from './capacitorSimulation';
import type { FitStats } from './esf';

/** 每种电子战对应的装配抗性（1 是没有抗性）；效果记录的 resistanceAttributeID 指向它们 */
const RESISTANCES = {
  neut: 2045,
  damp: 2112,
  disrupt: 2113,
  paint: 2114,
  web: 2115,
  ecm: 2253,
} as const;
const NEUT_RESISTANCE: number = RESISTANCES.neut;
/** 跃迁干扰状态：大于 0 就跳不走，跃迁稳定器让它变成负数 */
const WARP_SCRAMBLE_STATUS = 104;

export interface Neut {
  /** 每次毁掉的电量，还没算装配的抗性 */
  amount: number;
  /** 毫秒 */
  cycle: number;
  /** 几个一样的 */
  count: number;
}
export interface Threat {
  neuts: readonly Neut[];
}
export interface Threatened {
  /** 没有被扰断时的跃迁干扰状态 */
  warpStatus: number;
  /** 抗性属性编号 → 倍数 */
  resistances: Record<number, number>;
  /** 电容会耗尽时：没电以后的维修和抗性 */
  powerless?: Pick<FitStats, 'repairs' | 'resonance'>;
}

type ShipAttribute = (id: number) => number | undefined;

/** 毁电当成一样耗电的模块来模拟 */
export function neutDrains({ neuts }: Threat, attribute: ShipAttribute): CapacitorDrain[] {
  const resistance = attribute(NEUT_RESISTANCE) ?? 1;
  return neuts.flatMap(({ amount, cycle, count }) => {
    const drain: CapacitorDrain = {
      cycle: Math.trunc(cycle),
      need: amount * resistance,
      clip: 0,
      reload: 0,
      turret: false,
      injector: false,
    };
    return drain.need > 0 && drain.cycle > 0 ? Array.from({ length: count }, () => drain) : [];
  });
}

export const readThreatened = (attribute: ShipAttribute, empty?: FitStats): Threatened => ({
  warpStatus: attribute(WARP_SCRAMBLE_STATUS) ?? 0,
  resistances: Object.fromEntries(Object.values(RESISTANCES).map((id) => [id, attribute(id) ?? 1])),
  ...(empty && { powerless: { repairs: empty.repairs, resonance: empty.resonance } }),
});
