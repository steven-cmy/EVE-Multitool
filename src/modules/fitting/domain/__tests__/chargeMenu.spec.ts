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
  useGroup: 83,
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
  const of = (name: string, useGroup: number) => ({ name, useGroup });

  it('按用途分组，组按物品组 id 排序，组内保持传入顺序', () => {
    const list = [of('auto', 396), of('fury', 386), of('navy', 386)];
    expect(groupCharges(list)).toEqual([
      { id: 386, charges: [of('fury', 386), of('navy', 386)] },
      { id: 396, charges: [of('auto', 396)] },
    ]);
  });

  it('只有一个分组时不分组', () => {
    expect(groupCharges([of('a', 85), of('b', 85)])).toBeUndefined();
    expect(groupCharges([])).toBeUndefined();
  });
});
