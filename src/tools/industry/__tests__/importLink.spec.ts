import { describe, expect, it } from 'vitest';
import { importableActivity, industryImportLocation, parseIndustryImport } from '../importLink';

describe('industry import link', () => {
  it('生成并读回同一个请求', () => {
    const location = industryImportLocation({
      typeID: 587,
      activity: 'invention',
      me: 8,
      runs: 20,
    }) as { name: string; query: Record<string, string> };
    expect(location.name).toBe('industry');
    expect(parseIndustryImport(location.query)).toEqual({
      typeID: 587,
      activity: 'invention',
      me: 8,
      runs: 20,
    });
  });

  it('只有 type 时默认制造，数值被夹到合法范围', () => {
    expect(parseIndustryImport({ type: '34' })).toEqual({
      typeID: 34,
      activity: 'manufacturing',
      me: undefined,
      runs: undefined,
    });
    expect(parseIndustryImport({ type: '34', me: '99', runs: '0' })).toMatchObject({
      me: 10,
      runs: 1,
    });
  });

  it('T2 发明产出的蓝图副本：te 与 bpc 一并带过去', () => {
    const location = industryImportLocation({ typeID: 2185, activity: 'manufacturing', me: 2, te: 4, runs: 10, bpc: true }) as {
      query: Record<string, string>;
    };
    expect(location.query).toMatchObject({ me: '2', te: '4', runs: '10', bpc: '1' });
    expect(parseIndustryImport(location.query)).toMatchObject({ typeID: 2185, me: 2, te: 4, runs: 10, bpc: true });
    expect(parseIndustryImport({ type: '1', te: '99', bpc: '0' })).toMatchObject({ te: 20, bpc: undefined });
  });

  it('无效 type 返回 undefined', () => {
    expect(parseIndustryImport({})).toBeUndefined();
    expect(parseIndustryImport({ type: 'abc' })).toBeUndefined();
    expect(parseIndustryImport({ type: '0' })).toBeUndefined();
  });

  it('只有制造和发明可导入', () => {
    expect(importableActivity('manufacturing')).toBe(true);
    expect(importableActivity('invention')).toBe(true);
    expect(importableActivity('reaction')).toBe(false);
    expect(importableActivity('copying')).toBe(false);
  });
});
