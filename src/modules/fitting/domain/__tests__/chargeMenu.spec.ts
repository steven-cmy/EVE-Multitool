import { describe, expect, it } from 'vitest';
import {
  commonChargeGroups,
  groupCharges,
  usableCharges,
  type ChargeCandidate,
} from '../chargeMenu';

const charge = (name: string, extra: Partial<ChargeCandidate> = {}): ChargeCandidate => ({
  typeID: name.length,
  groupID: 83,
  size: 1,
  meta: 1,
  marketPath: [],
  name,
  ...extra,
});
const gun = { groups: [83], size: 1 };
const names = (list: ChargeCandidate[]) => list.map((entry) => entry.name);

describe('usableCharges', () => {
  it('炮台弹药按射程倍率降序，相同再按失准倍率', () => {
    const list = [
      charge('short', { rangeMultiplier: 0.5 }),
      charge('long', { rangeMultiplier: 1.6 }),
      charge('mid-a', { rangeMultiplier: 1, falloffMultiplier: 0.5 }),
      charge('mid-b', { rangeMultiplier: 1, falloffMultiplier: 1 }),
    ];
    expect(names(usableCharges([gun], list, 'en'))).toEqual(['long', 'mid-b', 'mid-a', 'short']);
  });

  it('导弹按速度×飞行时间降序，没有射程的排在后面按 meta、名字', () => {
    const list = [
      charge('zeta'),
      charge('alpha'),
      charge('navy', { meta: 4, metaLevel: 8 }),
      charge('near', { velocity: 3000, flightTime: 2000 }),
      charge('far', { velocity: 3000, flightTime: 5000 }),
    ];
    expect(names(usableCharges([gun], list, 'en'))).toEqual([
      'far',
      'near',
      'alpha',
      'zeta',
      'navy',
    ]);
  });

  it('只保留所有装备都能装的弹药', () => {
    const list = [charge('a'), charge('b', { groupID: 85 }), charge('large', { size: 2 })];
    const other = { groups: [83, 85], size: 1 };
    expect(commonChargeGroups([gun, other])).toEqual([83]);
    expect(names(usableCharges([gun, other], list, 'en'))).toEqual(['a']);
    expect(usableCharges([], list)).toEqual([]);
  });
});

describe('groupCharges', () => {
  const at = (meta: number, ...marketPath: number[]) => ({ meta, marketPath });

  it('按公共路径的下一层分组，组按 meta 类别排序', () => {
    // 弹药(1) > 混合(2) > 势力(9) / 标准(3) > 中型 / 高级(5) > 中型
    const list = [at(4, 1, 2, 9), at(2, 1, 2, 5, 6), at(1, 1, 2, 3, 4)];
    expect(groupCharges(list)?.map((entry) => entry.id)).toEqual([3, 5, 9]);
  });

  it('只有一个分组时不分组', () => {
    expect(groupCharges([at(1, 1, 7), at(1, 1, 7)])).toBeUndefined();
    expect(groupCharges([])).toBeUndefined();
  });
});
