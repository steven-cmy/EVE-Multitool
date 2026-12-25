import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { costBreakdown, priceSteps } from '../breakdown';
import { planCosts } from '../costs';
import {
  defaultFreight,
  defaultLeg,
  estimateLeg,
  freightRates,
  legKey,
  legLoss,
  parseFreight,
  planFreight,
  planTransport,
  type FreightSites,
  type LegContext,
  type LegSettings,
} from '../freight';
import { buildGantt } from '../gantt';
import { optimize } from '../optimize';
import { compareNode, summarizePlan } from '../profit';
import { resolvePlan } from '../resolve';
import { alignSeconds, AVERAGE_WARP_AU, gateSeconds, routeTime, warpSeconds } from '@/shared/route/gateTime';
import { flightOf, jumpFuel, skilledShip, type ShipSpec } from '../travel';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const prices = fakePrices();
const rates = { salesTax: 0.04, brokerFee: 0.02 };
const volumes = new Map<number, number>([...prices.keys(), T.ship, T.booster, T.polymer, T.gas].map((id) => [id, 2]));
const [JITA, HOME, MOON] = [1, 2, 3];
const sites: FreightSites = { materials: JITA, engineering: HOME, reaction: MOON, products: JITA };
const leg = (patch: Partial<LegSettings>): LegSettings => ({ ...defaultLeg(), ...patch });
const courier = (perM3: number, collateralPercent = 0, days = 2) => leg({ mode: 'courier', courier: { perM3, collateralPercent, days } });
const freighter: ShipSpec = { typeID: 20185, mass: 960e6, agility: 0.0625, warp: 1.5, speed: 60, capacity: 435_000 };
const jumper: ShipSpec = { typeID: 28844, mass: 960e6, agility: 0.055, warp: 1.5, speed: 72, capacity: 144_000, jump: { rangeLy: 5, fuelTypeID: 17888, fuelPerLy: 10_000 } };

const planOf = (typeID: number, quantity: number, extra: object = {}) =>
  resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID, quantity }], ...extra });
const freightOf = (plan: ReturnType<typeof planOf>, legs: Record<string, LegSettings>, contexts = new Map<string, LegContext>(), where = sites) =>
  planFreight(plan, { sites: where, state: { legs }, volumes, materialPrices: prices, productPrices: prices, contexts });

describe('路上的时间和燃料', () => {
  it('对齐和跃迁时间随质量、距离增加，短途更快', () => {
    expect(alignSeconds(freighter)).toBeCloseTo(-Math.log(0.25) * 60, 6);
    expect(warpSeconds(24, 1.5, 60)).toBeGreaterThan(warpSeconds(1, 1.5, 60));
    expect(warpSeconds(24, 3, 60)).toBeLessThan(warpSeconds(24, 1.5, 60));
    expect(gateSeconds(flightOf(freighter), 0, [])).toBe(0);
  });
  it('燃料 = 光年 × 每光年用量，技能各减一成，每跳向上取整', () => {
    expect(jumpFuel(jumper, [5, 2.5])).toBe(75_000);
    const skilled = skilledShip(jumper, () => 5);
    expect(skilled.jump!.rangeLy).toBeCloseTo(10, 6);
    expect(jumpFuel(skilled, [10])).toBe(25_000);
    expect(skilled.capacity).toBeCloseTo(180_000, 6);
  });
  it('最后一跳之后不用等冷却；疲劳让后面的等待变长，封顶 30 分钟', () => {
    const wait = (lightYears: number[]) => routeTime([{ kind: 'jump', lightYears }], undefined, { multiplier: 0.1 }).wait;
    expect(wait([10])).toBe(0);
    expect(wait([10, 10])).toBeCloseTo(120, 6);
    const many = wait(Array.from({ length: 41 }, () => 10));
    expect(many).toBeGreaterThan(40 * 120);
    expect(many).toBeLessThanOrEqual(40 * 1800);
  });
});

describe('一段路', () => {
  const load = { volume: 1_000_000, value: 5e9 };
  it('自己运不花钱，趟数按货舱算，几趟之间要空船回来', () => {
    const one = estimateLeg(leg({ mode: 'self' }), 'self', { volume: 1, value: 1 }, { ship: freighter, gateWarps: Array(10).fill(AVERAGE_WARP_AU) });
    const three = estimateLeg(leg({ mode: 'self' }), 'self', load, { ship: freighter, gateWarps: Array(10).fill(AVERAGE_WARP_AU) });
    expect(three).toMatchObject({ cost: 0, trips: 3, issues: [] });
    expect(three.seconds).toBeCloseTo(one.seconds! * 5, 6);
  });
  it('手填单程时间时不需要路线', () => {
    expect(estimateLeg(leg({ mode: 'self', hours: 2 }), 'self', { volume: 1, value: 1 }, { ship: freighter }).seconds).toBe(7200);
    expect(estimateLeg(leg({ mode: 'self' }), 'self', { volume: 1, value: 1 }, { ship: freighter }).issues).toEqual(['route']);
  });
  it('跳货的费用是同位素；没有同位素价格时算不出，不按 0 算', () => {
    const context = { jumpShip: jumper, jumpPath: { lightYears: [4, 4], gates: 0 } };
    expect(estimateLeg(leg({}), 'jump', { volume: 1, value: 1 }, { ...context, fuelPrice: 500 })).toMatchObject({ fuel: 80_000, cost: 40e6 });
    const unknown = estimateLeg(leg({}), 'jump', { volume: 1, value: 1 }, context);
    expect(unknown.cost).toBeNaN();
    expect(unknown.issues).toEqual(['fuelPrice']);
  });
  it('跳货的时间和星图同一条路线一样：跳跃、冷却、落地后过门都算', () => {
    const approach = [AVERAGE_WARP_AU, 10, AVERAGE_WARP_AU];
    const context = { jumpShip: { ...jumper, fatigue: 0.1 }, jumpPath: { lightYears: [4, 4], gates: 2, approach }, fuelPrice: 1, pass: 7 };
    const map = routeTime([{ kind: 'jump', lightYears: [4, 4] }, { kind: 'gate', gates: 2, warps: approach }], flightOf(jumper), { multiplier: 0.1, pass: 7 });
    expect(estimateLeg(leg({}), 'jump', { volume: 1, value: 1 }, context).seconds).toBeCloseTo(map.total, 6);
  });
  it('运输公司：体积单价加押金百分比，或直接用报价；押金本身不算费用', () => {
    expect(estimateLeg(courier(800, 1), 'courier', load, {})).toMatchObject({ cost: 800e6 + 50e6, collateral: 5e9, seconds: 172_800 });
    const quoted = leg({ mode: 'courier', courier: { quote: 3e8, perM3: 800, collateralPercent: 1, days: 1 } });
    expect(estimateLeg(quoted, 'courier', load, {}).cost).toBe(3e8);
  });
});

describe('运费计入计划', () => {
  const plan = planOf(T.ship, 10);
  const [inbound, outbound] = [legKey('in', JITA, HOME), legKey('out', HOME, JITA)];

  it('没选运法时，每个数都和没有物流时一样', () => {
    const freight = freightOf(plan, {});
    expect(freight.legs.map((entry) => entry.key)).toEqual([inbound, outbound]);
    expect(summarizePlan(plan, prices, prices, rates, { brokerApplies: true, freight })).toEqual(summarizePlan(plan, prices, prices, rates));
    expect(planCosts(plan, prices, freight)).toEqual(planCosts(plan, prices));
  });

  it('成本构成各类之和等于成品成本；依次扣完等于利润', () => {
    const freight = freightOf(plan, { [inbound]: courier(3, 1), [outbound]: courier(5) });
    const summary = summarizePlan(plan, prices, prices, rates, { brokerApplies: true, freight });
    const all = costBreakdown(plan, prices, freight).of();
    expect(all.parts.freight).toBeGreaterThan(0);
    expect(all.total).toBeCloseTo(summary.goodsCost, 4);
    expect(all.components.reduce((sum, entry) => sum + entry.total, 0)).toBeCloseTo(all.total, 4);
    const steps = priceSteps(summary, all.parts);
    expect(steps.steps.reduce((left, step) => left - step.cost, steps.gross)).toBeCloseTo(summary.profit, 4);
    expect(summary.freightOut).toBeCloseTo(10 * 2 * 5, 6);
  });

  it('反应和制造不在一处：气云直接运到反应地点，聚合物再搬过来', () => {
    const booster = planOf(T.booster, 100);
    const freight = freightOf(booster, { [legKey('move', MOON, HOME)]: courier(7) });
    expect(freight.legs.map((entry) => entry.key)).toEqual(
      expect.arrayContaining([legKey('in', JITA, HOME), legKey('in', JITA, MOON), legKey('move', MOON, HOME), legKey('out', HOME, JITA)]),
    );
    expect(freight.unit.get(T.polymer)).toBeCloseTo(14, 6);
    const summary = summarizePlan(booster, prices, prices, rates, { brokerApplies: true, freight });
    expect(costBreakdown(booster, prices, freight).of().total).toBeCloseTo(summary.goodsCost, 4);
  });

  it('T2 的数据核心也要运，费用算进运费', () => {
    const frigate = planOf(T.frigate, 10);
    const freight = freightOf(frigate, { [inbound]: courier(100) });
    expect(freight.science.get(T.frigate)).toBeGreaterThan(0);
    const summary = summarizePlan(frigate, prices, prices, rates, { brokerApplies: true, freight });
    expect(costBreakdown(frigate, prices, freight).of().total).toBeCloseTo(summary.goodsCost, 4);
  });

  it('缺体积时运费算不出，利润也算不出', () => {
    const partial = new Map(volumes);
    partial.delete(T.pye);
    const freight = planFreight(plan, { sites, state: { legs: { [inbound]: courier(3) } }, volumes: partial, materialPrices: prices, productPrices: prices, contexts: new Map() });
    expect(freight.legs[0]!.estimate.issues).toEqual(['volume']);
    expect(summarizePlan(plan, prices, prices, rates, { brokerApplies: true, freight }).profit).toBeNaN();
  });

  it('都在同一个星系就没有路段', () => {
    expect(freightOf(plan, {}, new Map(), { materials: HOME, engineering: HOME, reaction: HOME, products: HOME }).legs).toEqual([]);
  });
});

describe('买还是造把运费算进去', () => {
  const ratesFor = (state: Record<string, LegSettings>, size = volumes) =>
    freightRates({
      sites,
      state: { legs: state },
      volumes: size,
      materialPrices: prices,
      productPrices: prices,
      contexts: new Map(),
      reactionOnly: (typeID) => typeID === T.gas,
      recipeKind: (typeID) => fakeBook().get(typeID)?.kind,
    });

  it('组件体积大时，运进来比自己造贵', () => {
    const bulky = new Map([...volumes, [T.component, 1e6]]);
    const { inbound, transfer } = ratesFor({ [legKey('in', JITA, HOME)]: courier(1) }, bulky);
    const landed = new Map([...prices].map(([id, price]) => [id, price + inbound(id)]));
    const result = optimize({ targets: [{ typeID: T.ship, quantity: 10 }], overrides: {}, book: fakeBook(), env: fakeEnv(), prices: landed, transfer, objective: 'minCost' });
    expect(result.methods.get(T.component)).toBe('build');
    expect(result.evaluations.get(T.component)!.buyCost).toBeGreaterThan(1e6);
  });

  it('自己造的组件加上搬运费再和买比', () => {
    const recipe = fakeBook().get(T.polymer)!;
    const { transfer } = ratesFor({ [legKey('move', MOON, HOME)]: courier(7) });
    expect(transfer(T.polymer)).toBe(14);
    const plain = compareNode(fakeEnv(), recipe, 100, prices).build!;
    expect(compareNode(fakeEnv(), recipe, 100, prices, { transfer: 14 }).build).toBeCloseTo(plain + 1400, 6);
  });
});

describe('材料没到不能开工', () => {
  const member: CrewMember = { id: 'A', name: 'A', level: () => 5, env: fakeEnv(), slots: { manufacturing: 3, science: 1, reaction: 1 }, running: [] };
  const ganttOf = (plan: ReturnType<typeof planOf>, legs: Record<string, LegSettings>) => {
    const transport = planTransport(plan, freightOf(plan, legs), sites);
    return buildGantt(plan, assignJobs({ plan, book: fakeBook(), members: [member], transport }), [member], transport);
  };
  const DAY = 86_400;

  it('材料两天后到，第一个任务两天后开始；成品再运两天', () => {
    const plan = planOf(T.ship, 10);
    const none = ganttOf(plan, {});
    const some = ganttOf(plan, { [legKey('in', JITA, HOME)]: courier(1), [legKey('out', HOME, JITA)]: courier(1) });
    expect(none.legs).toEqual([]);
    expect(some.makespan).toBeCloseTo(none.makespan + 2 * DAY, 3);
    expect(some.delivered).toBeCloseTo(some.makespan + 2 * DAY, 3);
    expect(some.legs.find((entry) => entry.key.startsWith('in'))).toMatchObject({ start: 0, end: 2 * DAY, critical: true });
    expect([...some.bars.values()].every((bar) => bar.wait === 0 && bar.critical)).toBe(true);
  });

  it('中间品要搬过来才能做下一步', () => {
    const gantt = ganttOf(planOf(T.booster, 100), { [legKey('move', MOON, HOME)]: courier(1) });
    const bars = [...gantt.bars.values()];
    const polymer = bars.find((bar) => bar.job.typeID === T.polymer)!;
    const booster = bars.find((bar) => bar.job.typeID === T.booster)!;
    expect(booster.start).toBeCloseTo(polymer.end + 2 * DAY, 3);
    expect(gantt.legs).toHaveLength(1);
    expect(gantt.legs[0]!.waiting).toEqual([booster.job.key]);
    expect(gantt.links[0]!.critical).toBe(true);
  });
});

describe('万一没送到', () => {
  const plan = planOf(T.ship, 10);
  it('运输公司赔押金，自己运全亏；造好的货另列已投入的成本', () => {
    const terms = { ...courier(1), courier: { perM3: 1, collateralPercent: 0, days: 1, collateral: 1000 } };
    const freight = freightOf(plan, { [legKey('in', JITA, HOME)]: terms, [legKey('out', HOME, JITA)]: leg({ mode: 'self', hours: 1 }) });
    const { landed } = planCosts(plan, prices, freight);
    const [first, last] = freight.legs.map((entry) => legLoss(entry, plan, landed));
    expect(first).toMatchObject({ collateral: 1000, invested: undefined, redoSeconds: 86_400 });
    expect(first!.net).toBeCloseTo(first!.value - 1000, 6);
    expect(last).toMatchObject({ collateral: 0, value: 1_000_000, net: 1_000_000 });
    expect(last!.invested).toBeCloseTo(landed.get(T.ship)! * 10, 4);
    expect(last!.redoSeconds).toBeGreaterThanOrEqual(plan.criticalSeconds);
  });
});

describe('存档', () => {
  it('坏的字段退回默认，认不出的路段丢掉', () => {
    expect(parseFreight(undefined)).toEqual(defaultFreight());
    const parsed = parseFreight({ originSystemId: -1, legs: { 'in:1:2': { mode: 'courier', courier: { perM3: -5, collateralPercent: 500, days: 3 } }, junk: {} } });
    expect(parsed.originSystemId).toBeUndefined();
    expect(Object.keys(parsed.legs)).toEqual(['in:1:2']);
    expect(parsed.legs['in:1:2']!.courier).toMatchObject({ perM3: 0, collateralPercent: 100, days: 3 });
  });
});
