import { describe, expect, it } from 'vitest';
import { planChain } from '../chain';
import { estimateColonies } from '@/shared/planetary/estimate';
import { colonyValue, summarizeColony, type EsiPlanetDetail } from '../colony';
import { cycleYield } from '../extractor';
import { buildSystemPlanetIndex, presentKeys, sumCounts, systemsWithinJumps, systemsWithinLy } from '../systems';
import { graph, idOf } from './helpers';

const noTax = { ratePercent: 0, viaCommandCenter: false };

describe('殖民地估算', () => {
  it('Superconductors 5/小时：ECU 数、负载、覆盖', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    // P0 共 12000/小时；每 ECU 6000 → 2 个；每 ECU 400+5×110 = 950 CPU / 2600+5×550 = 5350 电力
    const est = estimateColonies({ plan, ccLevel: 5, extractPerHourPerEcu: 6000, headsPerEcu: 5 });
    expect(est.ecus).toBe(2);
    // 工厂：基础 2 × 200 + 高级 1 × 500 = 900 CPU；电力 2×800 + 700 = 2300
    expect(est.cpu).toBe(2 * 950 + 900);
    expect(est.power).toBe(2 * 5350 + 2300);
    expect(est.cover).toBeDefined();
    expect(est.colonies).toBeGreaterThanOrEqual(est.cover!.length);
  });
  it('0 级指挥中心装不下', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    const est = estimateColonies({ plan, ccLevel: 0, extractPerHourPerEcu: 6000, headsPerEcu: 5 });
    expect(est.byLoad).toBeGreaterThan(1);
  });
});

describe('ESI 殖民地汇总', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const at = { latitude: 0, longitude: 0 };
  const detail: EsiPlanetDetail = {
    links: [],
    routes: [],
    pins: [
      {
        ...at,
        pin_id: 1,
        type_id: 1,
        install_time: '2026-12-02T00:00:00Z',
        expiry_time: '2026-12-03T00:00:00Z',
        extractor_details: { cycle_time: 1800, heads: [{ head_id: 0, ...at }, { head_id: 1, ...at }], product_type_id: 2268, qty_per_cycle: 6965 },
      },
      { ...at, pin_id: 2, type_id: 2, factory_details: { schematic_id: 65 } },
    ],
  };
  it('提取器当前速率用模型的第 24 个周期；工厂按配方满负荷', () => {
    const s = summarizeColony(1, detail, graph, now);
    expect(s.extractors[0]!.heads).toBe(2);
    expect(s.extractors[0]!.expired).toBe(false);
    expect(s.extractors[0]!.remainingHours).toBeCloseTo(12);
    expect(s.extractors[0]!.perHourNow).toBeCloseTo((cycleYield(6965, 1800, 24) * 3600) / 1800);
    expect(s.factories[0]!.perHour).toBe(5);
    const v = colonyValue(s, new Map([[2268, 10], [9838, 1000]]));
    expect(v.extraction).toBeCloseTo(s.extractors[0]!.perHourNow * 10);
    expect(v.factories).toBe(5000);
  });
  it('过期的提取器速率为 0', () => {
    const s = summarizeColony(1, detail, graph, Date.parse('2026-12-04T00:00:00Z'));
    expect(s.extractors[0]!.expired).toBe(true);
    expect(s.extractors[0]!.perHourNow).toBe(0);
  });
});

describe('星系行星索引', () => {
  const index = buildSystemPlanetIndex([
    [1, 11, 2, 2016, 1, 30889, 1],
    [2, 13, 3],
    [3, 2015, 1],
  ]);
  it('按类型汇总，破碎行星单独记', () => {
    expect(sumCounts(index, [1, 2]).temperate).toBe(2);
    expect(sumCounts(index, [1, 2]).gas).toBe(3);
    expect(index.uncolonizable.get(1)).toBe(1);
    expect(new Set(presentKeys(sumCounts(index, [1, 3])))).toEqual(new Set(['lava', 'temperate', 'barren']));
  });
  it('跳数 / 光年范围', () => {
    expect(systemsWithinJumps(new Map([[1, 0], [2, 1], [3, 2]]), 1).sort()).toEqual([1, 2]);
    const pos = new Map<number, readonly [number, number, number]>([[1, [0, 0, 0]], [2, [3000, 0, 0]], [3, [10000, 0, 0]]]);
    expect(systemsWithinLy(pos, 1, 5).sort()).toEqual([1, 2]);
  });
});
