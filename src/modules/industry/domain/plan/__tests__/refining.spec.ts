import { describe, expect, it } from 'vitest';
import type { CompressedOre } from '@/shared/refining/ores';
import { costBreakdown } from '../breakdown';
import { defaultLeg, legKey, planCargo, planFreight, planTransport, type FreightSites, type LegSettings } from '../freight';
import { summarizePlan } from '../profit';
import { chooseRefined, defaultRefining, isRefined, parseRefining, refinedPrices, refinedShare, refiningMix, refiningNeeds, type RefiningInput } from '../refining';
import { resolvePlan } from '../resolve';
import { capitalAt, capitalOf } from '../capital';
import type { PlanRun, RunStep } from '../run';
import { shoppingLines } from '../shopping';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const [JITA, HOME] = [1, 2];
const sites: FreightSites = { materials: JITA, engineering: HOME, reaction: HOME, products: JITA };
const [VELD, SCORD, MIXED] = [9001, 9002, 9003];
const ore = (typeID: number, materials: [number, number][], portion = 100): CompressedOre => ({
  typeID,
  portion,
  skillID: 1,
  materials: materials.map(([materialTypeID, quantity]) => ({ materialTypeID, quantity })),
});
const ores = [ore(VELD, [[34, 400]]), ore(SCORD, [[34, 150], [35, 90]]), ore(MIXED, [[34, 100], [35, 50], [36, 50]])];
const prices = new Map([[34, 5], [35, 10], [36, 50], [VELD, 8], [SCORD, 6], [MIXED, 40]]);
const input = (patch: Partial<RefiningInput> = {}): RefiningInput => ({
  place: JITA,
  needs: new Map([[34, 10_000], [35, 2_000]]),
  ores,
  yieldOf: () => 0.8,
  tax: 0,
  prices,
  inbound: () => 0,
  ...patch,
});

describe('买压缩矿自己精炼', () => {
  it('不比任何单一的买法贵，数量对得上', () => {
    const mix = refiningMix(input())!;
    expect(mix.direct).toBe(70_000);
    expect(mix.total).toBeLessThan(mix.direct);
    for (const only of ores) expect(mix.total).toBeLessThanOrEqual(refiningMix(input({ ores: [only] }))!.total + 1e-6);
    let sum = mix.oreCost + mix.tax;
    for (const mineral of mix.minerals.values()) {
      expect(mineral.used + mineral.left).toBe(mineral.refined);
      expect(mineral.used).toBeLessThanOrEqual(mineral.need);
      sum += (mineral.need - mineral.used) * prices.get(mineral.typeID)!;
    }
    expect(sum).toBeCloseTo(mix.total, 6);
    for (const entry of mix.ores) expect(entry.quantity % 100).toBe(0);
  });
  it('和逐份穷举的结果一样好', () => {
    const needs = new Map([[34, 3_000], [35, 500]]);
    const mix = refiningMix(input({ needs }))!;
    let best = Infinity;
    for (let a = 0; a <= 12; a++)
      for (let b = 0; b <= 12; b++) {
        const trit = Math.floor(a * 320 + 1e-9) + Math.floor(b * 120 + 1e-9);
        const pye = Math.floor(b * 72 + 1e-9);
        best = Math.min(best, a * 800 + b * 600 + Math.max(0, 3_000 - trit) * 5 + Math.max(0, 500 - pye) * 10);
      }
    expect(mix.total).toBeCloseTo(best, 6);
  });
  it('矿太贵、被排除、缺价格时不买', () => {
    const dear = new Map([...prices, [VELD, 1e6], [SCORD, 1e6], [MIXED, 1e6]]);
    expect(refiningMix(input({ prices: dear }))).toMatchObject({ ores: [], total: 70_000, direct: 70_000 });
    expect(refiningMix(input({ exclude: new Set([VELD]) }))!.ores.map((entry) => entry.typeID)).not.toContain(VELD);
    const without = new Map([...prices].filter(([typeID]) => typeID !== SCORD));
    expect(refiningMix(input({ prices: without }))!.ores.map((entry) => entry.typeID)).not.toContain(SCORD);
    expect(refiningMix(input({ needs: new Map([[999, 5]]) }))).toBeUndefined();
  });
  it('手上有的矿先用，不再花钱；税照算', () => {
    const mix = refiningMix(input({ ores: [ores[0]!], have: new Map([[VELD, 550]]), tax: 0.05 }))!;
    expect(mix.ores[0]!.owned).toBe(500);
    expect(mix.ores[0]!.cost).toBe((mix.ores[0]!.quantity - 500) * 8);
    expect(mix.tax).toBeCloseTo(mix.ores[0]!.portions * 320 * 5 * 0.05, 6);
  });
  it('设置读坏的内容回到默认', () => {
    expect(parseRefining(null)).toEqual(defaultRefining());
    expect(parseRefining({ enabled: 1, place: 'x', exclude: [5, 5, 'a', -1] })).toEqual({ enabled: false, place: 'materials', exclude: [5], mine: {} });
    expect(parseRefining({ mine: { 5: 100, 6: -1, 0: 3, x: 4, 7: 'a' } }).mine).toEqual({ 5: 100 });
  });
});

describe('指定哪些材料要精炼', () => {
  const dear = new Map([...prices, [VELD, 30], [SCORD, 30], [MIXED, 60]]);
  it('选了就精炼，直接买更便宜也一样；没选的照常买', () => {
    expect(refiningMix(input({ prices: dear }))!.ores).toEqual([]);
    const mix = refiningMix(input({ prices: dear, only: new Set([34]) }))!;
    expect(refinedShare(mix, 34)).toBeGreaterThan(0.99);
    expect(mix.total).toBeGreaterThan(mix.direct);
    let sum = mix.oreCost + mix.tax;
    for (const mineral of mix.minerals.values()) sum += (mineral.need - mineral.used) * prices.get(mineral.typeID)!;
    expect(sum).toBeCloseTo(mix.total, 6);
  });
  it('矿只按选中的材料买，顺带炼出来的先抵扣', () => {
    const needs = new Map([[34, 10_000], [35, 1_000_000]]);
    const mix = refiningMix(input({ needs, only: new Set([34]) }))!;
    const trit = mix.minerals.get(34)!;
    expect(trit.used).toBeGreaterThan(9_990);
    expect(trit.left).toBeLessThan(1_000);
    const pye = mix.minerals.get(35)!;
    expect(pye.used).toBeGreaterThan(0);
    expect(pye.used).toBe(pye.refined);
    expect(mix.total).toBeLessThan(mix.direct);
  });
  it('只用能炼出选中材料的矿；选中的都用不上时没有搭配', () => {
    const mix = refiningMix(input({ only: new Set([35]) }))!;
    expect(mix.ores.map((entry) => entry.typeID)).not.toContain(VELD);
    expect(refiningMix(input({ only: new Set([36]) }))).toBeUndefined();
  });
  it('逐个改成精炼或买，一个都不剩时关掉', () => {
    const off = { ...defaultRefining(), items: [35] };
    expect(isRefined(off, undefined, 35)).toBe(false);
    expect(chooseRefined(off, undefined, 34, true)).toEqual({ enabled: true, items: [34] });
    const one = { ...defaultRefining(), enabled: true, items: [34] };
    expect(isRefined(one, undefined, 34)).toBe(true);
    expect(chooseRefined(one, undefined, 34, false)).toEqual({ enabled: false, items: undefined });
    // 原来是哪种省就用哪种：从现在靠精炼得到的那些改起
    const mix = refiningMix(input())!;
    const all = { ...defaultRefining(), enabled: true };
    expect(isRefined(all, mix, 34)).toBe(true);
    expect(chooseRefined(all, mix, 34, false).items ?? []).not.toContain(34);
    expect(parseRefining({ enabled: true, items: [34, 34, 'x'] }).items).toEqual([34]);
    expect(parseRefining({ enabled: true, items: [] })).not.toHaveProperty('items');
  });
});

describe('自己采的矿', () => {
  const mined = new Map([[VELD, { price: 6, perHour: 1000 }]]);
  it('按卖掉的钱算，不加运费，算出要采多久', () => {
    const mix = refiningMix(input({ ores: [ores[0]!], inbound: () => 100, mined }))!;
    const [entry] = mix.ores;
    expect(entry).toMatchObject({ typeID: VELD, mined: true, unitPrice: 6, cost: entry!.quantity * 6, seconds: Math.round(entry!.quantity * 3.6) });
    expect(mix.mineSeconds).toBe(entry!.seconds);
    expect(mix.minerals.get(34)!.unitFreight).toBe(0);
  });
  it('没有卖价时不用它，不当成不要钱', () => {
    expect(refiningMix(input({ ores: [ores[0]!], mined: new Map([[VELD, { price: Number.NaN, perHour: 10 }]]) }))).toBeUndefined();
  });
  it('手上已有的不用再采', () => {
    const mix = refiningMix(input({ ores: [ores[0]!], have: new Map([[VELD, 500]]), mined }))!;
    expect(mix.ores[0]!.seconds).toBe(Math.round((mix.ores[0]!.quantity - 500) * 3.6));
  });
});

describe('精炼接进计划', () => {
  const all = new Map([...fakePrices(), [VELD, 2], [SCORD, 3]]);
  const plan = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: { [T.component]: 'build', [T.widget]: 'build' }, targets: [{ typeID: T.ship, quantity: 40 }] });
  const courier: LegSettings = { ...defaultLeg(), mode: 'courier', courier: { perM3: 1, collateralPercent: 0, days: 2 } };
  const volumes = new Map([...all.keys(), T.ship, T.component, T.widget].map((id) => [id, id === VELD || id === SCORD ? 0.5 : 0.01]));
  const freightInput = { sites, state: { legs: { [legKey('in', JITA, HOME)]: courier } }, volumes, materialPrices: all, productPrices: all, contexts: new Map() };
  const mixAt = (place: 'materials' | 'engineering') =>
    refiningMix(input({ place: place === 'materials' ? JITA : HOME, needs: refiningNeeds(plan, sites, place), prices: all, tax: 0.01 }))!;

  const trit = plan.leaves.get(T.trit)!;
  const inboundItems = (mix: ReturnType<typeof mixAt>) => planCargo(plan, sites, undefined, mix).find((entry) => entry.kind === 'in')!.items;
  it('在买的地方精炼：运的还是矿物', () => {
    const mix = mixAt('materials');
    expect(mix.ores.length).toBeGreaterThan(0);
    expect(inboundItems(mix).get(T.trit)).toBeCloseTo(trit, 6);
    expect(mix.ores.some((entry) => inboundItems(mix).has(entry.typeID))).toBe(false);
  });
  it('在制造的地方精炼：运的是矿', () => {
    const mix = mixAt('engineering');
    expect(mix.ores.length).toBeGreaterThan(0);
    expect(inboundItems(mix).get(T.trit) ?? 0).toBeCloseTo(trit * (1 - refinedShare(mix, T.trit)), 6);
    for (const entry of mix.ores) expect(inboundItems(mix).get(entry.typeID)).toBe(entry.quantity);
  });
  it('自己采的矿不买也不运，采完才能开工或运走', () => {
    const mined = new Map([[VELD, { price: 1, perHour: 1000 }]]);
    for (const place of ['materials', 'engineering'] as const) {
      const here = place === 'materials' ? JITA : HOME;
      const mix = refiningMix(input({ ores: [ores[0]!], place: here, needs: refiningNeeds(plan, sites, place), prices: all, mined }))!;
      expect(mix.mineSeconds).toBeGreaterThan(0);
      expect(shoppingLines(plan, all, undefined, mix).map((line) => line.typeID)).not.toContain(VELD);
      const freight = planFreight(plan, { ...freightInput, refining: mix });
      expect(freight.legs.some((leg) => leg.items.has(VELD))).toBe(false);
      const job = plan.jobs.find((entry) => plan.nodes.get(entry.typeID)!.materials.some((material) => material.typeID === T.trit))!;
      const latest = Math.max(...planTransport(plan, freight, sites, mix).inbound(job).map((step) => step.seconds));
      const haul = freight.legs.find((leg) => leg.kind === 'in')?.estimate.seconds ?? 0;
      expect(latest).toBe(place === 'materials' ? mix.mineSeconds + haul : Math.max(mix.mineSeconds, haul));
    }
  });
  it('成本构成的各项加起来等于总成本，运费一分不少', () => {
    for (const place of ['materials', 'engineering'] as const) {
      const mix = mixAt(place);
      const freight = planFreight(plan, { ...freightInput, refining: mix });
      const paid = refinedPrices(plan, all, mix);
      const summary = summarizePlan(plan, paid, all, { salesTax: 0, brokerFee: 0 }, { brokerApplies: false, freight, refining: mix });
      const parts = costBreakdown(plan, paid, freight);
      const legs = freight.legs.reduce((sum, leg) => sum + leg.estimate.cost, 0);
      const allocated = [...plan.leaves.keys()].reduce((sum, typeID) => sum + (freight.unit.get(typeID) ?? 0) * (plan.nodes.get(typeID)?.demand ?? 0), 0);
      const left = [...(freight.refined?.values() ?? [])].reduce((sum, cost) => sum + cost, 0);
      expect(legs).toBeGreaterThan(0);
      expect(allocated + left).toBeCloseTo(legs, 4);
      const minerals = [...mix.minerals.values()].reduce((sum, mineral) => sum + (mineral.need - mineral.used) * all.get(mineral.typeID)!, 0);
      const others = [...plan.leaves].filter(([typeID]) => !mix.minerals.has(typeID)).reduce((sum, [typeID, quantity]) => sum + quantity * all.get(typeID)!, 0);
      expect(summary.materialCost).toBeCloseTo(mix.oreCost + mix.tax + minerals + others, 4);
      expect(parts.of().total).toBeCloseTo(summary.goodsCost, 4);
    }
  });
  it('购物清单：矿替掉精炼得到的矿物', () => {
    const mix = mixAt('materials');
    const lines = shoppingLines(plan, all, undefined, mix);
    const trit = mix.minerals.get(T.trit)!;
    expect(lines.find((line) => line.typeID === T.trit)?.quantity ?? 0).toBe(Math.ceil(trit.need - trit.used));
    for (const entry of mix.ores) expect(lines.find((line) => line.typeID === entry.typeID)).toMatchObject({ quantity: entry.quantity, ore: true });
    expect(shoppingLines(plan, all)).toEqual(shoppingLines(plan, all, undefined, undefined));
  });
  it('执行时矿钱按价值分到矿物上，资金前后对得上', () => {
    const step = (id: string, kind: RunStep['kind'], rest: Partial<RunStep>): RunStep => ({ id, kind, status: 'todo', takes: [], gives: [], start: 0, end: 0, ...rest });
    const run: PlanRun = {
      startedAt: 0,
      sites: { materials: JITA, engineering: JITA, reaction: JITA, products: JITA },
      links: [],
      steps: [
        step('buy', 'buy', { gives: [{ typeID: VELD, quantity: 100, place: JITA }], cost: 900 }),
        step('refine', 'refine', { takes: [{ typeID: VELD, quantity: 100, place: JITA }], gives: [{ typeID: 34, quantity: 100, place: JITA, cost: 500 }, { typeID: 35, quantity: 10, place: JITA, cost: 1500 }], cost: 100 }),
        step('job', 'job', { takes: [{ typeID: 35, quantity: 10, place: JITA }], gives: [{ typeID: 100, quantity: 1, place: JITA }], cost: 0, end: 86_400_000, job: { kind: 'manufacturing', typeID: 100, blueprintTypeID: 1100, runs: 1 } }),
      ],
      opening: [],
      baseline: { finish: 0, steps: [] },
      revision: 0,
    };
    const result = capitalOf({ run, now: 0, sellDays: 1 })!;
    for (const point of result.points) expect(point.total).toBeCloseTo(point.outstanding, 6);
    // 100 个三钛没有地方用：占四分之一价值，算余料；另外四分之三里，75 是精炼的费用
    expect(capitalAt(result.points, 1000)!.parts).toMatchObject({ surplus: 250, making: 675 });
  });
});
