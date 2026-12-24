import { describe, expect, it } from 'vitest';
import { planTransport, WAIT_KEY, type PlanFreight } from '../freight';
import { layoutPlanFlow, buildPlanFlow } from '../flow';
import { summarizePlan, tradeRates } from '../profit';
import { resolvePlan } from '../resolve';
import { parsePlanState } from '../state';
import { newSelfSource, parseSelfSource, parseSupplyOffer, parseSupplyRequest, pricedSources, supplyOfferLocation, supplyRequestQuery, supplyTotals } from '../supply';
import type { SelfSource } from '../types';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const planWith = (selfSources: Record<number, SelfSource>) =>
  resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.component, quantity: 25 }], selfSources });
const queryOf = (location: ReturnType<typeof supplyOfferLocation>) => (location as { query: Record<string, string> }).query;

describe('自产材料的成本', () => {
  it('新标的按卖掉能拿多少算；没有价格时不当作 0，并列为缺价格', () => {
    const sources = { [T.pye]: newSelfSource('pi') };
    expect(pricedSources(sources, () => 12)[T.pye]).toMatchObject({ unitCost: 12, market: true, via: 'pi' });
    const plan = planWith(pricedSources(sources, () => undefined));
    const summary = summarizePlan(plan, fakePrices(), fakePrices(), tradeRates(5, 5));
    expect(summary.missingMaterials).toContain(T.pye);
    expect(summary.materialCost).toBeNaN();
  });

  it('自己填的单价不受市价影响', () => {
    expect(pricedSources({ [T.pye]: { unitCost: 3, perHour: 0 } }, () => 12)[T.pye]!.unitCost).toBe(3);
  });

  it('合计分成算进成本的和实际要付的；有一种没算过花费就不给实际合计', () => {
    const known = planWith({ [T.pye]: { unitCost: 12, perHour: 100, market: true, spend: 2 } });
    const need = known.leaves.get(T.pye)!;
    expect(supplyTotals(known)).toEqual({ value: need * 12, spend: need * 2 });
    expect(supplyTotals(planWith({ [T.pye]: { unitCost: 12, perHour: 0, market: true } }))!.spend).toBeUndefined();
    expect(supplyTotals(planWith({ [T.pye]: { unitCost: 3, perHour: 0 } }))).toEqual({ value: need * 3, spend: need * 3 });
    expect(supplyTotals(planWith({}))).toBeUndefined();
  });

  it('旧存档照旧，新字段逐个校验', () => {
    expect(parseSelfSource({ unitCost: 5, perHour: 10 })).toEqual({ unitCost: 5, perHour: 10 });
    expect(parseSelfSource({ unitCost: 'x', perHour: -1, market: true, via: 'other', spend: -2 })).toEqual({ unitCost: 0, perHour: 0, market: true });
    expect(parsePlanState({ selfSources: { 34: { market: true, via: 'pi', perHour: 7, planets: 2 } } }).selfSources[34]).toEqual({ unitCost: 0, perHour: 7, market: true, via: 'pi', planets: 2 });
  });
});

describe('和工具互相带数据', () => {
  it('带去的物品、数量和计划能读回来，缺一样就不算', () => {
    const query = supplyRequestQuery({ typeID: 9832, need: 100.2, plan: 'p1' });
    expect(parseSupplyRequest(query)).toEqual({ typeID: 9832, need: 101, plan: 'p1' });
    expect(parseSupplyRequest({ target: '9832' })).toBeUndefined();
  });

  it('带回来的产量、花费、行星数能读回来；没有花费时不当作 0', () => {
    const offer = { typeID: 9832, via: 'pi' as const, perHour: 12.5, spend: 340.25, planets: 3, plan: 'p1' };
    expect(parseSupplyOffer(queryOf(supplyOfferLocation(offer)))).toEqual(offer);
    expect(parseSupplyOffer(queryOf(supplyOfferLocation({ ...offer, spend: undefined })))!.spend).toBeUndefined();
    expect(parseSupplyOffer(queryOf(supplyOfferLocation({ typeID: 62516, via: 'mining', perHour: 900, spend: 0, ore: true })))).toMatchObject({ via: 'mining', ore: true, spend: 0 });
    expect(parseSupplyOffer({ supply: '9832', via: 'pi', rate: '0' })).toBeUndefined();
    expect(parseSupplyOffer({ supply: '9832', via: 'x', rate: '5' })).toBeUndefined();
  });
});

describe('时间', () => {
  it('自己产的要等产够才能开工，没填产量就不等', () => {
    const waitOf = (perHour: number) => {
      const plan = planWith({ [T.pye]: { unitCost: 1, perHour } });
      return planTransport(plan, { legs: [] } as unknown as PlanFreight, { materials: 1, engineering: 1, reaction: 1, products: 1 }).inbound(plan.jobs[0]!);
    };
    const need = planWith({}).leaves.get(T.pye)!;
    expect(waitOf(10)).toEqual([{ key: WAIT_KEY, seconds: Math.round((need / 10) * 3600) }]);
    expect(waitOf(0)).toEqual([]);
  });
});

describe('树状图', () => {
  it('能选来源的叶子用高一点的卡片', () => {
    const plan = planWith({});
    const geometry = { cardWidth: 200, cardHeight: 100, choiceHeight: 70, compactHeight: 40, gapX: 50, gapY: 10, headerHeight: 24 };
    const heightOf = (choosable?: ReadonlySet<number>) =>
      layoutPlanFlow(buildPlanFlow(plan, new Set()), geometry, choosable).nodes.get(T.pye)!.h;
    expect(heightOf()).toBe(40);
    expect(heightOf(new Set([T.pye]))).toBe(70);
  });
});
