import { describe, expect, it } from 'vitest';
import { parsePlanQuery, planLocation } from '../entry';

const roundTrip = (...args: Parameters<typeof planLocation>) => parsePlanQuery((planLocation(...args) as { query: Record<string, unknown> }).query);

describe('生产计划入口', () => {
  it('详情页只带产物和数量，不改计划的设施', () => {
    expect(roundTrip(587, 3)).toEqual({ add: 587, quantity: 3, carry: undefined });
    expect(roundTrip(587)).toEqual({ add: 587, quantity: undefined, carry: undefined });
  });
  it('工业页带上蓝图效率，ME 0 也保留；反应没有效率', () => {
    expect(roundTrip(587, 3, { me: 0, te: 20 }).carry).toEqual({ me: 0, te: 20 });
    expect(roundTrip(16663, 200, {}).carry).toEqual({ me: undefined, te: undefined });
  });
  it('超出范围的效率忽略', () => {
    expect(parsePlanQuery({ add: '587', site: '1', me: '11', te: 'x' }).carry).toEqual({ me: undefined, te: undefined });
  });
});
