import { describe, expect, it } from 'vitest';
import { newGroups } from '../groups';
import known from '../knownGroups.json';

describe('当前大版本新加的物品组', () => {
  it('清单里没有的组算新加的，包括以后才出现的', () => {
    const groups = [25, 27, 5186, 5272, 999_999_999].map((groupID) => ({ groupID }));
    // 25 护卫舰、27 战列舰早就有；5186 是 Fractured Skies 加的，5272 是之后的小更新加的
    expect([...newGroups(groups)]).toEqual([5186, 5272, 999_999_999]);
  });

  it('清单里的区间成对、递增', () => {
    expect(known.ranges.length % 2).toBe(0);
    expect(known.ranges.every((id, i) => i === 0 || id >= known.ranges[i - 1]!)).toBe(true);
  });
});
