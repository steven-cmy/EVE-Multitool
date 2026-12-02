/**
 * 殖民地：① 为配方链估算要几颗行星、几个 ECU；② 汇总 ESI 读到的真实殖民地。
 * 估算部分全部是估算（只算 CPU / 电力，不算链路和布局）。
 */
import { cycleYield, cycleCount } from './extractor';
import { FACILITY_LOAD, outputPerHour, type FacilityKind, type PiGraph } from './graph';
import type { Plan } from './chain';
import { HIGH_TECH_PLANETS, minimalPlanetCovers, type PlanetKey } from './planets';
import { commandCenterAt, PIN_LOAD } from './skills';

export interface ColonyEstimateInput {
  plan: Plan;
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

// ---------- ESI 殖民地 ----------

export interface EsiPlanetSummary {
  last_update: string;
  num_pins: number;
  owner_id: number;
  planet_id: number;
  planet_type: string;
  solar_system_id: number;
  upgrade_level: number;
}

export interface EsiPin {
  pin_id: number;
  type_id: number;
  install_time?: string;
  expiry_time?: string;
  last_cycle_start?: string;
  schematic_id?: number;
  extractor_details?: {
    cycle_time?: number;
    head_radius?: number;
    heads: { head_id: number }[];
    product_type_id?: number;
    qty_per_cycle?: number;
  };
  factory_details?: { schematic_id: number };
}

export interface EsiPlanetDetail {
  pins: EsiPin[];
  links?: unknown[];
  routes?: unknown[];
}

export interface PlanetsData {
  planets: EsiPlanetSummary[];
  /** planet_id → 详情 */
  details: Record<number, EsiPlanetDetail>;
}

export interface ExtractorStatus {
  pinId: number;
  productTypeId: number | undefined;
  heads: number;
  cycleTimeSeconds: number | undefined;
  qtyPerCycle: number | undefined;
  expiresAt: number | undefined;
  /** 已过期或没有程序 */
  expired: boolean;
  /** 当前周期的小时速率（模型）；程序已结束为 0 */
  perHourNow: number;
  /** 程序剩余小时 */
  remainingHours: number;
}

export interface FactoryStatus {
  pinId: number;
  schematicId: number;
  outputTypeId: number | undefined;
  /** 满负荷每小时产出（输入充足的估算） */
  perHour: number;
}

export interface ColonySummary {
  planetId: number;
  extractors: ExtractorStatus[];
  factories: FactoryStatus[];
  /** 最早到期的提取程序（毫秒）；没有提取器为 undefined */
  nextExpiry: number | undefined;
}

const time = (value: string | undefined): number | undefined => {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? undefined : parsed;
};

export function summarizeColony(
  planetId: number,
  detail: EsiPlanetDetail,
  graph: PiGraph,
  now = Date.now(),
): ColonySummary {
  const extractors: ExtractorStatus[] = [];
  const factories: FactoryStatus[] = [];
  const bySchematic = new Map(graph.schematics.map((s) => [s.id, s]));
  for (const pin of detail.pins) {
    const ex = pin.extractor_details;
    if (ex) {
      const expiresAt = time(pin.expiry_time);
      const installAt = time(pin.install_time);
      const cycle = ex.cycle_time;
      const qty = ex.qty_per_cycle;
      const expired = expiresAt === undefined || expiresAt <= now;
      let perHourNow = 0;
      if (!expired && installAt !== undefined && cycle && cycle > 0 && qty && qty > 0) {
        const index = Math.min(
          Math.max(0, Math.floor((now - installAt) / (cycle * 1000))),
          Math.max(0, cycleCount((expiresAt! - installAt) / 1000, cycle) - 1),
        );
        perHourNow = (cycleYield(qty, cycle, index) * 3600) / cycle;
      }
      extractors.push({
        pinId: pin.pin_id,
        productTypeId: ex.product_type_id,
        heads: ex.heads?.length ?? 0,
        cycleTimeSeconds: cycle,
        qtyPerCycle: qty,
        expiresAt,
        expired,
        perHourNow,
        remainingHours: expiresAt === undefined ? 0 : Math.max(0, (expiresAt - now) / 3_600_000),
      });
      continue;
    }
    const schematicId = pin.factory_details?.schematic_id ?? pin.schematic_id;
    if (schematicId !== undefined) {
      const schematic = bySchematic.get(schematicId);
      factories.push({
        pinId: pin.pin_id,
        schematicId,
        outputTypeId: schematic?.output.typeID,
        perHour: schematic ? outputPerHour(schematic) : 0,
      });
    }
  }
  const expiries = extractors.map((e) => e.expiresAt).filter((v): v is number => v !== undefined);
  return { planetId, extractors, factories, nextExpiry: expiries.length ? Math.min(...expiries) : undefined };
}

/**
 * 殖民地当前每小时产出价值（ISK）：提取器 P0 按各自 P0 价格，工厂按产物价格（满负荷估算）。
 * 缺价格的物品不计入并记在 missing 里。两项有重叠（P0 会被工厂吃掉），界面分开显示，不相加。
 */
export function colonyValue(
  summary: ColonySummary,
  prices: ReadonlyMap<number, number>,
): { extraction: number; factories: number; missing: number[] } {
  const missing = new Set<number>();
  let extraction = 0;
  let factoriesValue = 0;
  for (const e of summary.extractors) {
    if (e.productTypeId === undefined) continue;
    const price = prices.get(e.productTypeId);
    if (price === undefined) missing.add(e.productTypeId);
    else extraction += e.perHourNow * price;
  }
  for (const f of summary.factories) {
    if (f.outputTypeId === undefined) continue;
    const price = prices.get(f.outputTypeId);
    if (price === undefined) missing.add(f.outputTypeId);
    else factoriesValue += f.perHour * price;
  }
  return { extraction, factories: factoriesValue, missing: [...missing] };
}
