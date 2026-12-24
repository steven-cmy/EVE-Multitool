import { describe, expect, it } from 'vitest';
import { planChain, recommendModes, modesFromRecommendation } from '../chain';
import { exportFeePerUnit, importFeePerUnit, highsecPocoRatePercent } from '@/shared/planetary/tax';
import { productsOfTier } from '@/shared/planetary/graph';
import { graph, idOf } from './helpers';

const noTax = { ratePercent: 0, viaCommandCenter: false };
const SUPERCONDUCTORS = idOf('Superconductors'); // P2: Plasmoids 40 + Water 40 → 5 / 3600s
const WATER = idOf('Water');
const PLASMOIDS = idOf('Plasmoids');

describe('配方数量链（手算黄金样例）', () => {
  it('P2 Superconductors 5/小时 = 1 座高级工厂；2 座基础工厂各 40 P1/小时；P0 各 6000/小时', () => {
    // 5/h → 1 周期/h；输入 P1 各 40/h；P1：40/20 = 2 周期/h × 1800s = 1 座；P0：2 × 3000 = 6000/h
    const plan = planChain({ graph, target: SUPERCONDUCTORS, ratePerHour: 5, prices: new Map(), tax: noTax });
    const by = new Map(plan.nodes.map((n) => [n.typeID, n]));
    expect(by.get(SUPERCONDUCTORS)!.factories).toBeCloseTo(1);
    expect(by.get(WATER)!.perHour).toBeCloseTo(40);
    expect(by.get(WATER)!.factories).toBeCloseTo(1);
    expect(by.get(PLASMOIDS)!.factories).toBeCloseTo(1);
    expect(plan.facilities).toEqual({ basic: 2, advanced: 1, highTech: 0 });
    const raw = [...plan.rawPerHour.values()].sort();
    expect(raw).toEqual([6000, 6000]);
  });

  it('P3（10,10→3）每小时 3 个 = 1 座 P3 工厂 + 2 座 P2 工厂 + 2 座 P1 工厂/每种输入', () => {
    const p3 = productsOfTier(graph, 3).find((id) => graph.byOutput.get(id)!.inputs.length === 2)!;
    const plan = planChain({ graph, target: p3, ratePerHour: 3, prices: new Map(), tax: noTax });
    const s = graph.byOutput.get(p3)!;
    // 每个 P2 输入 10/h → 10/5 = 2 周期 = 2 座高级工厂
    for (const part of s.inputs) {
      const node = plan.nodes.find((n) => n.typeID === part.typeID)!;
      expect(node.perHour).toBeCloseTo(10);
      expect(node.factories).toBeCloseTo(2);
    }
    expect(plan.facilities.advanced).toBe(1 + 4);
  });

  it('P4 全链反算：Broadcast Node 1/小时各层需求', () => {
    const p4 = idOf('Broadcast Node');
    const s = graph.byOutput.get(p4)!;
    const plan = planChain({ graph, target: p4, ratePerHour: 1, prices: new Map(), tax: noTax });
    expect(plan.facilities.highTech).toBe(1);
    // P4 6,6,6：每种 P3 6/h → 2 周期（3 个/周期）= 2 座高级工厂
    for (const part of s.inputs) {
      const node = plan.nodes.find((n) => n.typeID === part.typeID)!;
      expect(node.tier).toBe(3);
      expect(node.perHour).toBeCloseTo(6);
      expect(node.factories).toBeCloseTo(2);
    }
    // 各层 P0 总量守恒：每个 P0 的小时需求为正且总和 > 0
    expect(plan.rawPerHour.size).toBeGreaterThan(0);
    for (const v of plan.rawPerHour.values()) expect(v).toBeGreaterThan(0);
    // 总 P0/小时 = 3 种 P3 × 2 周期 × 每周期 P2 输入…… 与逐层展开的单位换算相符
    const unitsP0 = [...plan.rawPerHour.values()].reduce((a, b) => a + b, 0);
    // 展开：1 P4 → 18 P3 → 每 P3 需 (10×2 或 10×3) P2 /3 …… 不在此手算，改用守恒检验：
    const p1Total = plan.nodes.filter((n) => n.tier === 1).reduce((a, n) => a + n.perHour, 0);
    expect(unitsP0).toBeCloseTo((p1Total / 20) * 3000);
  });

  it('P4 含 P1 的配方（6,40,6）：P1 直接 40/小时', () => {
    const p4 = productsOfTier(graph, 4).find((id) => graph.byOutput.get(id)!.inputs.some((i) => i.quantity === 40))!;
    const plan = planChain({ graph, target: p4, ratePerHour: 1, prices: new Map(), tax: noTax });
    const p1 = graph.byOutput.get(p4)!.inputs.find((i) => i.quantity === 40)!.typeID;
    expect(plan.nodes.find((n) => n.typeID === p1)!.perHour).toBeGreaterThanOrEqual(40);
  });

  it('利润 / 小时 = 收入 − 买入 − 税；价格用固定 Map', () => {
    const prices = new Map([
      [SUPERCONDUCTORS, 10000],
      [WATER, 100],
      [PLASMOIDS, 50],
    ]);
    const tax = { ratePercent: 10, viaCommandCenter: false };
    const modes = new Map([[WATER, 'buy' as const]]);
    const plan = planChain({ graph, target: SUPERCONDUCTORS, ratePerHour: 5, prices, tax, modes });
    // 收入 5×10000；买 Water 40/h × 100 = 4000；
    // 税：Water 买入 → 进口 40 × 400×10%×0.5 = 800；成品出口 5 × 7200×10%×1 = 3600
    expect(plan.revenue).toBe(50000);
    expect(plan.purchaseCost).toBe(4000);
    expect(plan.taxCost).toBeCloseTo(800 + 3600);
    expect(plan.profit).toBeCloseTo(50000 - 4000 - 4400);
    // Water 自产时少一座基础工厂的需求被替代：只剩 Plasmoids 一座
    expect(plan.facilities.basic).toBe(1);
  });

  it('买入没有价格：标记缺价格，不计成本', () => {
    const plan = planChain({
      graph,
      target: SUPERCONDUCTORS,
      ratePerHour: 5,
      prices: new Map([[SUPERCONDUCTORS, 1]]),
      tax: noTax,
      modes: new Map([[WATER, 'buy' as const]]),
    });
    expect(plan.missingPrices).toEqual([WATER]);
    expect(plan.purchaseCost).toBe(0);
  });
});

describe('买 vs 自产推荐', () => {
  it('P1 很便宜时买、很贵时自产（P0 估值 0 → 自产成本只有税）', () => {
    const cheap = new Map([[WATER, 1], [PLASMOIDS, 1]]);
    const dear = new Map([[WATER, 2000], [PLASMOIDS, 2000]]);
    const tax = { ratePercent: 10, viaCommandCenter: false };
    const rc = recommendModes({ graph, target: SUPERCONDUCTORS, prices: cheap, tax });
    expect(rc.get(WATER)!.mode).toBe('make'); // P0 估值 0：自产成本 0 比 1 + 进口税 2 更低
    const raw = (id: number) => (graph.tier.get(id) === 0 ? 10 : 0);
    const rd = recommendModes({ graph, target: SUPERCONDUCTORS, prices: dear, tax, rawValue: raw });
    expect(rd.get(WATER)!.mode).toBe('make');
    const rc2 = recommendModes({ graph, target: SUPERCONDUCTORS, prices: cheap, tax, rawValue: raw });
    // 自产：3000×10/20 = 1500 ISK/个 > 买 1 + 进口税 400×10%×0.5 = 21
    expect(rc2.get(WATER)!.mode).toBe('buy');
    expect(rc2.get(WATER)!.buyCost).toBeCloseTo(21);
    expect(rc2.get(WATER)!.makeCost).toBeCloseTo(1500);
    expect(modesFromRecommendation(rc2, SUPERCONDUCTORS).get(WATER)).toBe('buy');
  });
});

describe('税', () => {
  it('出口 / 进口基础价与系数', () => {
    const tax = { ratePercent: 10, viaCommandCenter: false };
    expect(exportFeePerUnit(1, tax)).toBeCloseTo(40); // Wiki 例：P1 400 × 10% × 1
    expect(importFeePerUnit(1, tax)).toBeCloseTo(20); // Wiki 例：400 × 10% × 0.5
    expect(exportFeePerUnit(1, { ...tax, viaCommandCenter: true })).toBeCloseTo(60);
  });
  it('高安 POCO 税率 = 10 + 玩家税 − 技能等级', () => {
    expect(highsecPocoRatePercent(5, 3)).toBe(12);
    expect(highsecPocoRatePercent(0, 5)).toBe(5);
    expect(highsecPocoRatePercent(0, 9)).toBe(5);
  });
});
