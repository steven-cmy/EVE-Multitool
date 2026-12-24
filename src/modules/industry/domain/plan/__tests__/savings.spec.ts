import { describe, expect, it } from 'vitest';
import type { CostParts } from '../breakdown';
import { findSavings, targetLine, withSavings, type SavingChange, type SavingsInput } from '../savings';
import { defaultPlanState } from '../state';

const parts = (material: number, job = 0, science = 0): CostParts => ({ material, job, science, customs: 0, freight: 0 });
const method = (typeID: number, to: 'buy' | 'build' = 'build', also: number[] = []): SavingChange => ({ kind: 'method', typeID, method: to, also });
const run = (input: SavingsInput) => {
  const search = findSavings(input);
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
};

describe('怎么省', () => {
  it('只列真的更便宜的，归到省得最多的那一项', () => {
    const costs: Record<string, CostParts | undefined> = { '1': parts(60, 20), '2': parts(110), '3': undefined, '4': parts(Number.NaN) };
    const { rows, together } = run({ now: parts(100), changes: [1, 2, 3, 4].map((typeID) => method(typeID)), evaluate: ([change]) => costs[(change as { typeID: number }).typeID] });
    expect(rows).toEqual([{ change: method(1), saved: 20, less: { material: 40, job: -20, science: 0, customs: 0, freight: 0 }, kind: 'material' }]);
    expect(together).toEqual({ changes: [method(1)], saved: 20 });
  });
  it('同一处只留最省的一种', () => {
    const changes: SavingChange[] = [
      { kind: 'decryptor', typeID: 1, decryptor: 10 },
      { kind: 'decryptor', typeID: 1, decryptor: 11 },
      { kind: 't2', typeID: 1, t2: 'buy' },
    ];
    const { rows } = run({ now: parts(0, 0, 100), changes, evaluate: ([change]) => parts(0, 0, 90 - 10 * changes.indexOf(change!)) });
    expect(rows.map((row) => [row.change, row.kind])).toEqual([[changes[2], 'science']]);
  });
  it('一起换时重算，不把单独省的相加；换了反而更贵的不算进去', () => {
    // 1 单独省 30，2 单独省 20，一起只省 35；3 单独省 10，和 1 一起反而更贵
    const costs: Record<string, number> = { '1': 70, '2': 80, '3': 90, '1,2': 65, '1,2,3': 75 };
    const { rows, together } = run({ now: parts(100), changes: [3, 2, 1].map((typeID) => method(typeID)), evaluate: (list) => parts(costs[list.map((change) => (change as { typeID: number }).typeID).join()]!) });
    expect(rows.map((row) => row.saved)).toEqual([30, 20, 10]);
    expect(together).toEqual({ changes: [method(1), method(2)], saved: 35 });
  });
  it('没有更省的办法', () => {
    expect(run({ now: parts(100), changes: [method(1)], evaluate: () => parts(100) })).toEqual({ rows: [], together: { changes: [], saved: 0 } });
  });
  it('采用后写进来源，不改原来的', () => {
    const { overrides, selfSources, inventions, blueprints, refining, cheapest } = defaultPlanState();
    const before = { overrides: { ...overrides, 5: 'build' as const }, selfSources, inventions, blueprints, refining, cheapest };
    const next = withSavings(before, [method(5, 'buy'), method(1, 'build', [2]), { kind: 'decryptor', typeID: 1, decryptor: 10 }, { kind: 't1', typeID: 1, t1: 'buy' }, { kind: 'copy', typeID: 2, way: 'buyCopy' }, { kind: 'refining' }]);
    expect(next.overrides).toEqual({ 1: 'build', 2: 'build' });
    expect(next.inventions[1]).toMatchObject({ decryptor: 10, t1: 'buy' });
    expect(next.blueprints[2]).toEqual({ way: 'buyCopy' });
    expect(next.refining.enabled).toBe(true);
    expect(before.overrides).toEqual({ 5: 'build' });
    expect(before.inventions).toEqual({});
  });
});

describe('目标成本线', () => {
  it('条正好到线时，利润 ÷ 成本就是想赚的百分比', () => {
    const fees = [
      { key: 'salesTax' as const, cost: 30 },
      { key: 'freightOut' as const, cost: 10 },
    ];
    const line = targetLine({ gross: 1000, steps: [{ key: 'material', cost: 500 }, ...fees] }, 20);
    const cost = line - 40;
    expect((1000 - 40 - cost) / cost).toBeCloseTo(0.2);
    expect(targetLine({ gross: 1000, steps: fees }, 0)).toBe(1000);
    // 税费已经比售价高，怎么省也赚不到
    expect(targetLine({ gross: 30, steps: fees }, 20)).toBe(30);
  });
});
