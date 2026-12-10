import { describe, expect, it } from 'vitest';
import { activityLocation, availableActivities, blueprintHasActivity, parseActivity } from '../activities';
import { parseCopyingQuery } from '@/modules/industry/domain/jobs/copying/entry';
import { parseResearchQuery } from '@/modules/industry/domain/jobs/research/entry';
import { copyingLocation } from '@/modules/industry/domain/jobs/copying/entry';
import { inventionLocation } from '@/modules/industry/domain/jobs/invention/entry';
import { reactionLocation } from '@/modules/industry/domain/jobs/reaction/entry';
import { researchLocation } from '@/modules/industry/domain/jobs/research/entry';
import { reverseLocation } from '@/modules/industry/domain/jobs/reverse/entry';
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

  it('切回制造时带着产物和 ME / TE，不再丢参数', () => {
    const carry = { blueprintTypeID: 691, activities: { manufacturing: { products: [{ typeID: 587 }] } }, me: 7, te: 14 };
    expect(activityLocation('manufacturing', carry)).toEqual({ name: 'industry', query: { type: '587', activity: 'manufacturing', me: '7', te: '14' } });
    // 发明 / 逆向产出的是另一张蓝图的副本：回到制造去的是它的产物，带副本流程
    const invented = { ...carry, manufacture: { typeID: 11379, me: 2, te: 4, runs: 10, bpc: true } };
    expect(activityLocation('manufacturing', invented)).toEqual({
      name: 'industry',
      query: { type: '11379', activity: 'manufacturing', me: '2', te: '4', runs: '10', bpc: '1' },
    });
  });

  it('T2 蓝图自己不能发明，但能去发明它的 T1 蓝图', () => {
    const t2 = { blueprintTypeID: 11378, activities: { manufacturing: {} }, inventionSource: 940 };
    expect(availableActivities(t2.activities, 940).invention).toBe(true);
    expect(availableActivities(t2.activities).invention).toBe(false);
    expect(activityLocation('invention', t2)).toEqual({ name: 'industry', query: { activity: 'invention', blueprint: '940', outcome: '11378' } });
    // T1 蓝图自己有发明活动：带自己
    expect(activityLocation('invention', { blueprintTypeID: 940, activities: { invention: {} }, inventionSource: 1 })).toEqual({
      name: 'industry',
      query: { activity: 'invention', blueprint: '940' },
    });
  });

  it('研究 / 复制带当前 ME / TE，读回时 0 也有效', () => {
    const carry = { blueprintTypeID: 997, activities: { research_material: {}, copying: {} }, me: 0, te: 6 };
    expect(activityLocation('research', carry, 'material')).toEqual({
      name: 'industry',
      query: { activity: 'research', blueprint: '997', me: '0', te: '6', kind: 'material' },
    });
    expect(parseResearchQuery({ blueprint: '997', me: '0', te: '6' })).toMatchObject({ me: 0, te: 6 });
    expect(parseResearchQuery({ me: '99', te: 'x' })).toMatchObject({ me: 10, te: undefined });
    expect(parseCopyingQuery({ blueprint: '997', me: '3' })).toMatchObject({ me: 3, te: undefined });
  });

  it('没有蓝图时按钮都可点，有蓝图按活动表', () => {
    expect(Object.values(availableActivities(undefined)).every(Boolean)).toBe(true);
    expect(availableActivities({ research_time: {} })).toMatchObject({ manufacturing: false, te: true, me: false, reverse: true });
  });
});
