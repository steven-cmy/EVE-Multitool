/**
 * 汇总 ESI 读到的真实殖民地。
 */
import { cycleYield, cycleCount } from './extractor';
import { outputPerHour, type PiGraph } from '@/shared/planetary/graph';
import type { EsiPlanetDetail } from '@/core/esi/planets';

export type { EsiPin, EsiPlanetDetail, EsiPlanetSummary, PlanetsData } from '@/core/esi/planets';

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
