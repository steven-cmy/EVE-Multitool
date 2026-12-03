import { describe, expect, it } from 'vitest';
import { activityLocation, blueprintHasActivity, parseActivity } from '../activities';
import { copyingLocation } from '@/tools/copying/entry';
import { inventionLocation } from '@/tools/invention/entry';
import { reactionLocation } from '@/tools/reaction/entry';
import { researchLocation } from '@/tools/research/entry';
import { reverseLocation } from '@/tools/reverse/entry';
import { industryImportLocation } from '../importLink';

describe('工业页活动', () => {
  it('活动取自 activity 参数，没有或不认识就是制造', () => {
    expect(parseActivity({})).toBe('manufacturing');
    expect(parseActivity({ activity: 'research' })).toBe('research');
    expect(parseActivity({ activity: ['copying'] })).toBe('copying');
    expect(parseActivity({ activity: 'bogus' })).toBe('manufacturing');
  });

  it('旧的导入链接（带 type）仍按制造页处理', () => {
    expect(parseActivity({ type: '587', activity: 'invention' })).toBe('manufacturing');
    expect(parseActivity({ type: '587', activity: 'manufacturing' })).toBe('manufacturing');
  });

  it('各工具的入口地址都落在 /industry 并带对应活动', () => {
    expect(researchLocation(997, 'time')).toEqual({ name: 'industry', query: { activity: 'research', blueprint: '997', kind: 'time' } });
    expect(copyingLocation(997)).toEqual({ name: 'industry', query: { activity: 'copying', blueprint: '997' } });
    expect(inventionLocation(49714, 52255)).toEqual({ name: 'industry', query: { activity: 'invention', blueprint: '49714', outcome: '52255' } });
    expect(reverseLocation(30187)).toEqual({ name: 'industry', query: { activity: 'reverse', relic: '30187' } });
    expect(reactionLocation(45, 3)).toEqual({ name: 'industry', query: { activity: 'reaction', blueprint: '45', runs: '3' } });
    for (const location of [researchLocation(1), copyingLocation(1), inventionLocation(1), reverseLocation(1), reactionLocation(1)]) {
      expect(parseActivity((location as { query: Record<string, string> }).query)).not.toBe('manufacturing');
    }
    expect(industryImportLocation({ typeID: 587, activity: 'manufacturing' })).toMatchObject({ name: 'industry' });
  });

  it('切换活动：蓝图有这个活动才带 blueprint，制造回到不带参数', () => {
    const carry = { blueprintTypeID: 997, activities: { manufacturing: {}, copying: {}, research_time: {} } };
    expect(activityLocation('copying', carry)).toEqual({ name: 'industry', query: { activity: 'copying', blueprint: '997' } });
    expect(activityLocation('research', carry, 'time')).toEqual({ name: 'industry', query: { activity: 'research', blueprint: '997', kind: 'time' } });
    expect(activityLocation('invention', carry)).toEqual({ name: 'industry', query: { activity: 'invention' } });
    expect(activityLocation('manufacturing', carry)).toEqual({ name: 'industry', query: {} });
    expect(blueprintHasActivity({ research_material: {} }, 'research')).toBe(true);
    expect(blueprintHasActivity({ manufacturing: {} }, 'reverse')).toBe(false);
  });
});
