import { describe, expect, it } from 'vitest';
import { appraisalLine } from '../appraisalQueue';

describe('appraisal queue', () => {
  it('普通物品写成名称 x 数量', () => {
    expect(appraisalLine({ typeID: 34, name: 'Tritanium', quantity: 1000 })).toBe('Tritanium x1000');
  });

  it('蓝图写成合同物品的格式，详情列带流程数和材料效率', () => {
    expect(
      appraisalLine({ name: 'Rifter Blueprint', quantity: 2, copy: { runs: 9, me: 10, te: 20 } }),
    ).toBe(
      'Rifter Blueprint\t2\t\t\tBLUEPRINT COPY - Runs: 9 - Material Level: 10 - Productivity Level: 20',
    );
    expect(appraisalLine({ name: 'Rifter Blueprint', quantity: 1, original: true })).toBe(
      'Rifter Blueprint\t1\t\t\tORIGINAL BLUEPRINT',
    );
  });
});
