import { describe, expect, it } from 'vitest';
import { betterFor, iskPerHour, needsSalePrice, searchCapital, shortfall, type CapitalGoal, type CapitalScore } from '../capitalSearch';

const score = (peak: number, profit: number, perDay = 0, perHour = 0): CapitalScore => ({ peak, profit, perDay, perHour });
const find = (goal: CapitalGoal, scores: Record<string, CapitalScore>, seeds: number[][] = [[]]) => {
  const search = searchCapital({
    goal,
    items: [1, 2],
    seeds: seeds.map((seed) => new Set(seed)),
    evaluate: (build) => ({ score: scores[[...build].sort().join()], open: new Set([1, 2]), value: undefined }),
  });
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value && [...step.value.build].sort();
};

describe('按资金挑方案', () => {
  it('最少资金占用：换到占用最低的；设了最低利润就先满足利润', () => {
    const scores = { '': score(100, 50), '1': score(80, 40), '2': score(90, 45), '1,2': score(70, 10) };
    expect(find({ objective: 'minCapital' }, scores)).toEqual([1, 2]);
    expect(find({ objective: 'minCapital', minProfit: 30 }, scores)).toEqual([1]);
  });

  it('每小时 ISK：利润 ÷ 总时间最高的，不管占用；一样时利润高的好，亏本的不算符合', () => {
    const goal: CapitalGoal = { objective: 'maxIskPerHour', budget: 1 };
    const timed = (profit: number, hours: number) => score(100, profit, 0, iskPerHour(profit, hours * 3600));
    // 1 自己造多赚 20，但要多等 10 小时；2 自己造多赚 10，不耽误时间
    expect(find(goal, { '': timed(100, 10), '1': timed(120, 20), '2': timed(110, 10), '1,2': timed(130, 20) })).toEqual([2]);
    expect(betterFor(goal, timed(200, 20), timed(100, 10))).toBe(true);
    expect(shortfall(timed(100, 10), goal)).toBe(0);
    // 都亏本时留亏得最少的，不留拖得最久的
    expect(betterFor(goal, timed(-10, 1), timed(-50, 1000))).toBe(true);
    expect(iskPerHour(100, 0)).toBeUndefined();
    expect(iskPerHour(Number.NaN, 3600)).toBeUndefined();
  });

  it('资金回报率：亏本的不算符合，哪怕平均每天亏得更少', () => {
    const goal: CapitalGoal = { objective: 'maxReturn' };
    expect(shortfall(score(100, -50, -0.001), goal)).toBeGreaterThan(0);
    expect(shortfall(score(100, 0, 0), goal)).toBeGreaterThan(0);
    expect(shortfall(score(100, 5, 0.01), goal)).toBe(0);
    // 都亏本时留亏得最少的，不留拖得最久的
    expect(betterFor(goal, score(100, -10, -0.05), score(100, -50, -0.001))).toBe(true);
    expect(find(goal, { '': score(100, -50, -0.001), '1': score(100, 5, 0.01), '2': score(100, -10, -0.05), '1,2': score(100, 4, 0.02) })).toEqual([1, 2]);
  });

  it('资金回报率：设了占用上限，超出的不算符合', () => {
    const goal: CapitalGoal = { objective: 'maxReturn', budget: 90 };
    expect(shortfall(score(100, 5), goal)).toBe(10);
    expect(shortfall(score(80, 5), goal)).toBe(0);
    expect(shortfall(score(Number.NaN, 5), goal)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('没有售价', () => {
  it('只有最高每小时 ISK 和资金回报率要用售价', () => {
    expect((['minCost', 'maxIskPerHour', 'minTime', 'minCapital', 'maxReturn'] as const).filter(needsSalePrice)).toEqual(['maxIskPerHour', 'maxReturn']);
  });
  it('最少资金占用：利润算不出来也能比占用', () => {
    const goal: CapitalGoal = { objective: 'minCapital' };
    const [low, high] = [score(80, Number.NaN), score(100, Number.NaN)];
    expect(shortfall(low, goal)).toBe(0);
    expect(betterFor(goal, low, high)).toBe(true);
    expect(betterFor(goal, high, low)).toBe(false);
  });
});
