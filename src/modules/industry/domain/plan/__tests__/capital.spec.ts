import { describe, expect, it } from 'vitest';
import { capitalAt, capitalOf, type CapitalResult } from '../capital';
import type { Flow, PlanRun, RunStep } from '../run';
import { runTotals } from '../runStock';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 1);
const [JITA, HOME] = [1, 2];
const [ORE, PART, SHIP, PART_BP, SHIP_BP] = [34, 100, 102, 1100, 1102];
const flow = (typeID: number, quantity: number, place: number, cost?: number): Flow => ({ typeID, quantity, place, cost });
const step = (id: string, kind: RunStep['kind'], from: number, to: number, rest: Partial<RunStep>): RunStep => ({
  id,
  kind,
  status: 'todo',
  takes: [],
  gives: [],
  start: NOW + from * DAY,
  end: NOW + to * DAY,
  ...rest,
});
const job = (typeID: number, blueprintTypeID: number): RunStep['job'] => ({ kind: 'manufacturing', typeID, blueprintTypeID, runs: 1 });

/** 吉他买 100 个矿，运 1 天，造 2 天组件（多出 5 个），再造 3 天船，运走不花时间 */
const steps = (): RunStep[] => [
  step('sell', 'sell', 6, 6, { takes: [flow(SHIP, 1, HOME)], income: 2000 }),
  step('ship', 'job', 3, 6, { takes: [flow(PART, 20, HOME)], gives: [flow(SHIP, 1, HOME)], cost: 60, job: job(SHIP, SHIP_BP) }),
  step('part', 'job', 1, 3, { takes: [flow(ORE, 100, HOME)], gives: [flow(PART, 25, HOME)], cost: 50, job: job(PART, PART_BP) }),
  step('haul', 'haul', 0, 1, { takes: [flow(ORE, 100, JITA)], gives: [flow(ORE, 100, HOME, 100)], cost: 100, leg: { key: 'in', from: JITA, to: HOME, mode: 'courier' } }),
  step('buy', 'buy', 0, 0, { gives: [flow(ORE, 100, JITA)], cost: 1000 }),
];
const runOf = (patch: Partial<PlanRun> = {}): PlanRun => ({
  startedAt: NOW,
  sites: { materials: JITA, engineering: HOME, reaction: HOME, products: HOME },
  links: [],
  steps: steps(),
  opening: [],
  baseline: { finish: NOW, steps: [] },
  revision: 0,
  ...patch,
});
const at = (result: CapitalResult, days: number) => capitalAt(result.points, NOW + days * DAY)!;
const final = (result: CapitalResult) => result.points[result.points.length - 1]!;
/** 各类相加 = 已付出 − 已收回 */
const balanced = (result: CapitalResult) => {
  for (const point of result.points) expect(point.total).toBeCloseTo(point.outstanding, 6);
};

describe('资金占用', () => {
  it('钱跟着东西换分类，不重复加', () => {
    const result = capitalOf({ run: runOf(), now: NOW, sellDays: 4 })!;
    balanced(result);
    expect(at(result, 0.5).parts).toMatchObject({ transit: 1000, fees: 100, materials: 0 });
    expect(at(result, 2).parts).toMatchObject({ making: 1000, fees: 150, transit: 0 });
    // 25 个组件只用 20 个，剩下的 5 个连同分摊的费用算余料
    expect(at(result, 4).parts.surplus).toBeCloseTo(230, 6);
    expect(at(result, 4).parts.making).toBeCloseTo(800, 6);
    expect(at(result, 7).parts.products).toBeCloseTo(800, 6);
    expect(result.peak.total).toBeCloseTo(1210, 6);
    expect(result.peak.at).toBe(NOW + 3 * DAY);
  });
  it('全部卖掉后只剩余料，收回天数从开始算到卖掉', () => {
    const result = capitalOf({ run: runOf(), now: NOW, sellDays: 4 })!;
    expect(final(result).total).toBeCloseTo(230, 6);
    expect(result.payback).toBe(10 * 86_400);
    expect(result.profit).toBe(runTotals(runOf(), NOW).profit);
    expect(result.average).toBeCloseTo((1100 + 2 * 1150 + 7 * 1210) / 10, 6);
    expect(result.yieldPerDay).toBeCloseTo(result.yield! / 10, 9);
  });
  it('没有售价：占用照常算，利润、回报率和收回时间不给', () => {
    const unsold = steps().map((entry) => (entry.kind === 'sell' ? { ...entry, income: undefined } : entry));
    const result = capitalOf({ run: runOf({ steps: unsold }), now: NOW, sellDays: 4, listingShare: () => 0.02 })!;
    expect(result.peak.total).toBeCloseTo(1210, 6);
    expect(result.profit).toBeNaN();
    expect(result.yieldPerDay).toBeUndefined();
    expect(result.payback).toBeUndefined();
  });
  it('没填多久卖掉：只算到成品备齐，成品一直压着', () => {
    const result = capitalOf({ run: runOf(), now: NOW })!;
    balanced(result);
    expect(result.payback).toBeUndefined();
    expect(result.end).toBe(NOW + 6 * DAY);
    expect(final(result).parts.products).toBeCloseTo(800, 6);
  });
  it('挂单的中介费付了就占用，卖掉时一起收回', () => {
    const result = capitalOf({ run: runOf(), now: NOW, sellDays: 4, listingShare: () => 0.01 })!;
    balanced(result);
    expect(at(result, 7).total - at(result, 5).total).toBeCloseTo(20, 6);
    expect(final(result).total).toBeCloseTo(230, 6);
  });
  it('先用囤货的算入库成本，本来就有的库存不算', () => {
    const opening: Flow[] = [{ ...flow(PART, 10, HOME, 300), pile: true }, flow(ORE, 1, 0)];
    const result = capitalOf({ run: runOf({ opening }), now: NOW, sellDays: 0 })!;
    balanced(result);
    expect(result.paid).toBeCloseTo(1000 + 100 + 50 + 60 + 300, 6);
  });
  it('路上丢了一半：花的钱还压着，算在剩下的一半里', () => {
    const run = runOf();
    run.steps = run.steps.map((entry) => {
      if (entry.id === 'buy') return { ...entry, status: 'done', startedAt: NOW, doneAt: NOW };
      if (entry.id === 'haul') return { ...entry, status: 'done', startedAt: NOW, doneAt: NOW + DAY, got: { [ORE]: 50 } };
      return entry;
    });
    const result = capitalOf({ run, now: NOW + DAY })!;
    balanced(result);
    expect(at(result, 1).total).toBeGreaterThanOrEqual(1100);
  });
  it('同一时刻连着标成完成，也按先后走完', () => {
    const run = runOf({ finishedAt: NOW });
    run.steps = run.steps.map((entry) => ({ ...entry, status: 'done', startedAt: NOW, doneAt: NOW }));
    const result = capitalOf({ run, now: NOW })!;
    balanced(result);
    expect(final(result).total).toBeCloseTo(230, 6);
    expect(result.yield).toBeUndefined();
  });
  it('分两次买和卖：付多少算多少，卖多少收多少', () => {
    const run = runOf();
    run.steps = run.steps.map((entry) => (entry.id === 'buy' ? { ...entry, status: 'doing', startedAt: NOW, got: { [ORE]: 40 }, paid: 500 } : entry));
    const result = capitalOf({ run, now: NOW + DAY / 2, sellDays: 0 })!;
    balanced(result);
    expect(at(result, 0.2).total).toBe(500);
    expect(result.paid).toBeCloseTo(500 + 600 + 100 + 50 + 60, 6);
  });
  it('缺价格时没有结果，不当成 0', () => {
    const run = runOf();
    run.steps = run.steps.map((entry) => (entry.id === 'buy' ? { ...entry, cost: undefined } : entry));
    expect(capitalOf({ run, now: NOW })).toBeUndefined();
  });
});
