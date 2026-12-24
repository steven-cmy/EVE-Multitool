/**
 * 为要产的东西估算要几颗行星、几个 ECU。只算 CPU / 电力，不算链路和布局，所以都是估算。
 */
import { FACILITY_LOAD, type FacilityKind } from './graph';
import { HIGH_TECH_PLANETS, minimalPlanetCovers, type PlanetKey } from './planets';
import { commandCenterAt, PIN_LOAD } from './skills';

/** 每小时要采多少 P0，和各种工厂要几座 */
export interface ColonyLoad {
  rawPerHour: ReadonlyMap<number, number>;
  facilities: Record<FacilityKind, number>;
}

export interface ColonyEstimateInput {
  plan: ColonyLoad;
  /** 指挥中心等级 0..5 */
  ccLevel: number;
  /** 每个 ECU 每小时能提取多少 P0（手填估计，没有可靠的通用值） */
  extractPerHourPerEcu: number;
  /** 每个 ECU 装几个头（1..10） */
  headsPerEcu: number;
  /** 可用的行星类型；不传 = 8 种全可用 */
  available?: readonly PlanetKey[];
}

export interface ColonyEstimate {
  ecus: number;
  cpu: number;
  power: number;
  /** 满足原料覆盖的最小行星类型组合（第一个）；没有可行组合为 undefined */
  cover: PlanetKey[] | undefined;
  /** 按 CPU / 电力装得下所需的最少殖民地数（向上取整，含每颗一个发射台） */
  byLoad: number;
  /** 估算需要的殖民地数 = max(原料覆盖数, 负载数)；装不下（指挥中心太低）为 undefined */
  colonies: number | undefined;
}

export function estimateColonies(input: ColonyEstimateInput): ColonyEstimate {
  const { plan } = input;
  const raw = [...plan.rawPerHour.values()].reduce((sum, v) => sum + v, 0);
  const ecus = input.extractPerHourPerEcu > 0 ? Math.ceil(raw / input.extractPerHourPerEcu - 1e-9) : 0;
  const heads = Math.min(10, Math.max(1, Math.floor(input.headsPerEcu)));
  let cpu = ecus * (PIN_LOAD.extractorControlUnit.cpu + heads * PIN_LOAD.extractorHead.cpu);
  let power = ecus * (PIN_LOAD.extractorControlUnit.power + heads * PIN_LOAD.extractorHead.power);
  for (const kind of Object.keys(plan.facilities) as FacilityKind[]) {
    cpu += plan.facilities[kind] * FACILITY_LOAD[kind].cpu;
    power += plan.facilities[kind] * FACILITY_LOAD[kind].power;
  }
  const needed = new Set(plan.rawPerHour.keys());
  const covers = minimalPlanetCovers(needed, {
    available: input.available,
    requireOneOf: plan.facilities.highTech > 0 ? HIGH_TECH_PLANETS : undefined,
  });
  const cover = covers[0];
  const cc = commandCenterAt(input.ccLevel);
  // 每颗行星先留一个发射台；指挥中心太小放不下发射台时按不放算（走指挥中心发射）
  const launch = cc.cpu > PIN_LOAD.launchpad.cpu && cc.power > PIN_LOAD.launchpad.power;
  const capCpu = cc.cpu - (launch ? PIN_LOAD.launchpad.cpu : 0);
  const capPower = cc.power - (launch ? PIN_LOAD.launchpad.power : 0);
  const byLoad = Math.max(1, Math.ceil(cpu / capCpu - 1e-9), Math.ceil(power / capPower - 1e-9));
  const feasible = capCpu > 0 && capPower > 0;
  return {
    ecus,
    cpu,
    power,
    cover,
    byLoad,
    colonies: feasible && cover ? Math.max(cover.length, byLoad) : undefined,
  };
}
