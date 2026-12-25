import { describe, expect, it } from 'vitest';
import { assignJobs, type CrewMember } from '../assign';
import { compareSteps, costBreakdown, moveStep, partsTotal, PRICE_STEP_KEYS, priceStepOrder, priceSteps } from '../breakdown';
import { buildGantt, relatedJobs, timeTicks } from '../gantt';
import { inventionResolvers } from '../optimize';
import { summarizePlan } from '../profit';
import { resolvePlan } from '../resolve';
import { buildFlatRows, buildTreeRows } from '../tree';
import { T, fakeBook, fakeEnv, fakePrices } from './world';

const prices = fakePrices();
const rates = { salesTax: 0.04, brokerFee: 0.02 };
const planOf = (typeID: number, quantity: number, extra: object = {}) =>
  resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID, quantity }], ...extra });

describe('成本构成', () => {
  it('三类之和等于成品成本；直接材料加自己的任务也等于它', () => {
    const plan = planOf(T.ship, 10);
    const summary = summarizePlan(plan, prices, prices, rates);
    const all = costBreakdown(plan, prices).of();
    expect(all.total).toBeCloseTo(summary.goodsCost, 4);
    expect(all.lines.reduce((sum, line) => sum + line.cost, 0)).toBeCloseTo(all.total, 4);
    expect(all.components.reduce((sum, entry) => sum + entry.total, 0)).toBeCloseTo(all.total, 4);
    // 下层组件的任务费往上汇总后仍算任务费
    const widget = all.components.find((entry) => entry.typeID === T.widget)!;
    expect(widget.parts.job).toBeGreaterThan(0);
    expect(widget.parts.material).toBeGreaterThan(0);
  });

  it('从售价依次扣掉各项，剩下的就是利润', () => {
    const plan = planOf(T.ship, 10);
    const summary = summarizePlan(plan, prices, prices, rates);
    const result = priceSteps(summary, costBreakdown(plan, prices).of().parts);
    const left = result.steps.reduce((sum, step) => sum - step.cost, result.gross);
    expect(left).toBeCloseTo(summary.profit, 4);
  });

  it('库存抵扣的材料不花钱', () => {
    const none = costBreakdown(planOf(T.ship, 10), prices).of();
    const some = costBreakdown(planOf(T.ship, 10, { stock: { [T.trit]: 500 } }), prices).of();
    expect(none.parts.material - some.parts.material).toBeGreaterThan(0);
    expect(some.parts.job).toBeCloseTo(none.parts.job, 4);
  });

  it('缺价格的材料让那一类算不出，其余照常', () => {
    const partial = new Map(prices);
    partial.delete(T.pye);
    const { parts } = costBreakdown(planOf(T.ship, 10), partial).of();
    expect(parts.material).toBeNaN();
    expect(parts.job).toBeGreaterThan(0);
    expect(partsTotal(parts)).toBeNaN();
  });
});

describe('表格的行', () => {
  const plan = planOf(T.ship, 10);
  it('排序只在同一层里进行，算不出的排最后', () => {
    const score = (typeID: number) => (typeID === T.trit ? 5 : typeID === T.widget ? 3 : undefined);
    const top = buildTreeRows(plan, new Set([T.widget, T.component]), score).filter((row) => row.depth === 1);
    expect(top.map((row) => row.typeID)).toEqual([T.trit, T.widget, T.component]);
  });
  it('下一层的金额加上自己的任务费，等于上一级这一行', () => {
    const { unit, of } = costBreakdown(plan, prices);
    const rows = buildTreeRows(plan, new Set());
    const widget = rows.find((row) => row.typeID === T.widget)!;
    const start = rows.indexOf(widget);
    const inside = rows.slice(start + 1);
    const end = inside.findIndex((row) => row.depth <= widget.depth);
    const children = (end < 0 ? inside : inside.slice(0, end)).filter((row) => row.depth === widget.depth + 1);
    const own = of(T.widget).components.find((entry) => entry.own)!.total * (widget.quantity / widget.node.demand);
    const sum = children.reduce((total, row) => total + unit(row.typeID) * row.quantity, own);
    expect(sum).toBeCloseTo(unit(T.widget) * widget.quantity, 4);
  });
  it('不分层时每个物品一行，数量是总需求', () => {
    const rows = buildFlatRows(plan);
    expect(new Set(rows.map((row) => row.typeID)).size).toBe(rows.length);
    expect(rows.find((row) => row.typeID === T.component)!.quantity).toBe(45);
    expect(rows.filter((row) => row.root).map((row) => row.typeID)).toEqual([T.ship]);
  });
});

describe('甘特图', () => {
  const member = (manufacturing: number, running: CrewMember['running'] = []): CrewMember => ({
    id: 'A',
    name: 'A',
    level: () => 5,
    env: fakeEnv(),
    slots: { manufacturing, science: 1, reaction: 1 },
    running,
  });
  const ganttOf = (plan: ReturnType<typeof planOf>, crew: CrewMember) =>
    buildGantt(plan, assignJobs({ plan, book: fakeBook(), members: [crew] }), [crew]);

  it('一条链：全部关键，连线首尾相接', () => {
    const gantt = ganttOf(planOf(T.ship, 10), member(3));
    expect(gantt.bars.size).toBe(3);
    expect([...gantt.bars.values()].every((bar) => bar.critical && bar.wait === 0)).toBe(true);
    expect(gantt.links).toHaveLength(3);
    // 组件 → 成品不是首尾相接（中间隔着部件），不算关键连线
    expect(gantt.links.filter((link) => link.critical)).toHaveLength(2);
    expect(relatedJobs(gantt.links, [`manufacturing:${T.widget}:0`]).size).toBe(3);
  });

  it('槽位不够时后面的任务标出等了多久；有余量的不算关键', () => {
    const book = fakeBook();
    book.set(T.component, { ...book.get(T.component)!, maxProductionLimit: 2 });
    const plan = planOf(T.component, 125, { book }); // 5 流程 → 2 + 2 + 1
    const crew = member(2);
    const gantt = buildGantt(plan, assignJobs({ plan, book, members: [crew] }), [crew]);
    const bars = [...gantt.bars.values()];
    expect(bars).toHaveLength(3);
    expect(bars.filter((bar) => bar.wait > 0)).toHaveLength(1);
    const idle = bars.filter((bar) => !bar.critical);
    expect(idle).toHaveLength(1);
    expect(idle[0]!.end + idle[0]!.slack).toBeCloseTo(gantt.makespan, 0);
  });

  it('在跑任务占着的槽位单独标出', () => {
    const running = [
      { jobId: 1, characterId: 1, pool: 'manufacturing' as const, activityId: 1, blueprintTypeID: 1100, runs: 1, status: 'active', endDate: '', remainingSeconds: 5000 },
    ];
    const gantt = ganttOf(planOf(T.widget, 1, { overrides: { [T.component]: 'buy' } }), member(1, running));
    expect(gantt.lanes).toHaveLength(1);
    expect(gantt.lanes[0]!.busy).toBe(5000);
    expect(gantt.lanes[0]!.bars[0]).toMatchObject({ start: 5000, wait: 5000 });
  });

  it('发明的先后也连上：拷贝 → 发明 → 制造', () => {
    const book = fakeBook();
    const env = fakeEnv();
    const resolvers = inventionResolvers({ book, env, prices });
    const plan = resolvePlan({ book, env, overrides: {}, targets: [{ typeID: T.frigate, quantity: 10 }], inventionOption: resolvers.inventionOption });
    expect(new Set(plan.jobs.map((job) => job.kind))).toEqual(new Set(['manufacturing', 'invention', 'copying']));
    const gantt = ganttOf(plan, member(3));
    const invention = [...gantt.bars.values()].find((bar) => bar.job.kind === 'invention')!;
    expect(gantt.links.some((link) => link.from === invention.job.key)).toBe(true);
    expect(gantt.links.some((link) => link.to === invention.job.key)).toBe(true);
  });

  it('刻度不超过给定的格数', () => {
    expect(timeTicks(19 * 86400, 10)).toHaveLength(10);
    expect(timeTicks(5400, 6)).toEqual([0, 3600]);
    expect(timeTicks(4000 * 86400, 8).length).toBeLessThanOrEqual(9);
  });
});

describe('成本各项的顺序', () => {
  it('挪到某一项的位置', () => {
    const order = priceStepOrder(['material', 'job', 'science']);
    expect(moveStep(order, 'material', 'science').slice(0, 3)).toEqual(['job', 'science', 'material']);
    expect(moveStep(order, 'science', 'material').slice(0, 3)).toEqual(['science', 'material', 'job']);
  });
  it('存下来的缺项补在后面，不认识的和坏掉的不用', () => {
    expect(priceStepOrder(['salesTax', 'nope', 'material']).slice(0, 3)).toEqual(['salesTax', 'material', 'job']);
    expect(priceStepOrder(['salesTax', 'nope', 'material'])).toHaveLength(PRICE_STEP_KEYS.length);
    expect(priceStepOrder({})).toEqual(PRICE_STEP_KEYS);
  });
  it('选中的几项和保本线比：先放其余的，看超出或还剩多少', () => {
    const steps = [
      { key: 'material' as const, cost: 90 },
      { key: 'job' as const, cost: 20 },
      { key: 'salesTax' as const, cost: 10 },
    ];
    expect(compareSteps(100, steps, new Set(['job', 'salesTax']))).toEqual({ total: 30, room: 10, over: 20, restOver: 0 });
    expect(compareSteps(150, steps, new Set(['job']))).toEqual({ total: 20, room: 50, over: -30, restOver: 0 });
    expect(compareSteps(80, steps, new Set(['job']))).toEqual({ total: 20, room: 0, over: 20, restOver: 20 });
  });
});
