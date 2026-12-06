import { describe, expect, it } from 'vitest';
import { groupShipsByRace, isSpecialEdition } from '../shipRaces';

const RACE: Record<number, number> = {
  587: 2, // Rifter 米玛塔尔
  593: 1,
  594: 8,
  597: 4,
  34496: 0, // 没有种族
};
const NAMES: Record<number, string> = { 1: 'Caldari', 2: 'Minmatar', 4: 'Amarr', 8: 'Gallente', 0: 'Other' };

describe('groupShipsByRace', () => {
  it('按势力名称排序，没有种族的放最后', () => {
    const buckets = groupShipsByRace(
      [34496, 587, 594, 597, 593],
      (id) => RACE[id] ?? 0,
      (race) => NAMES[race],
      'en',
    );
    expect(buckets.map((b) => b.label)).toEqual(['Amarr', 'Caldari', 'Gallente', 'Minmatar', 'Other']);
    expect(buckets[buckets.length - 1].ids).toEqual([34496]);
  });

  it('同一势力的舰船保持传入顺序，且不会丢舰船', () => {
    const buckets = groupShipsByRace([3, 1, 2], () => 4, () => 'Amarr', 'en');
    expect(buckets).toHaveLength(1);
    expect(buckets[0].ids).toEqual([3, 1, 2]);
  });

  it('空列表没有分桶', () => {
    expect(groupShipsByRace([], () => 0, () => '', 'en')).toEqual([]);
  });
});

describe('isSpecialEdition', () => {
  it('势力版 / 故事线 / 官员 / 死亡空间算特别版', () => {
    for (const meta of [3, 4, 5, 6]) {
      expect(isSpecialEdition(meta)).toBe(true);
    }
  });

  it('普通、T2、T3 和缺失不算', () => {
    for (const meta of [0, 1, 2, 14, undefined]) {
      expect(isSpecialEdition(meta)).toBe(false);
    }
  });
});
