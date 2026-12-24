import { describe, expect, it } from 'vitest';
import { contractFees, contractTerms } from '../contractFees';

describe('挂合同的费用', () => {
  it('和实际扣款一致：3,000 万挂 28 天，技能满级', () => {
    const fees = contractFees(30_000_000, 1, contractTerms(5, 5, { days: 28 }));
    expect(fees.brokerFee).toBeCloseTo(211_500, 4);
    expect(fees.salesTax).toBeCloseTo(150_000, 4);
  });
  it('小额合同按最低收费：中介费 23,500，销售税 10,000', () => {
    const fees = contractFees(34_585, 1, contractTerms(0, 0));
    expect(fees.brokerFee).toBeCloseTo(23_500, 4);
    expect(fees.salesTax).toBe(10_000);
  });
  it('分成几份挂，最低收费按份数算', () => {
    const terms = contractTerms(5, 5, { days: 1, perContract: 3 });
    expect(contractFees(100_000, 10, terms)).toEqual({ salesTax: 40_000, brokerFee: 40_000 });
  });
  it('手填的费率直接乘总价，不套最低收费', () => {
    expect(contractFees(100_000, 1, contractTerms(5, 5, { salesTax: 0, brokerFee: 0.02 }))).toEqual({ salesTax: 0, brokerFee: 2000 });
  });
  it('没有售价就不知道，不按 0 算', () => {
    expect(contractFees(Number.NaN, 1, contractTerms(5, 5)).brokerFee).toBeNaN();
  });
});
