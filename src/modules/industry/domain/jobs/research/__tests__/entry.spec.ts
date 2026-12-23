import { describe, expect, it } from 'vitest';
import { parseResearchQuery, researchActivityKind, researchLocation } from '../entry';
import { parseBlueprintSetup } from '@/modules/industry/domain/blueprints/setup';

describe('研究入口', () => {
  it('蓝图活动 → 研究类型，其它活动没有入口', () => {
    expect(researchActivityKind('research_material')).toBe('material');
    expect(researchActivityKind('research_time')).toBe('time');
    expect(researchActivityKind('copying')).toBeUndefined();
    expect(researchActivityKind('manufacturing')).toBeUndefined();
  });
  it('生成并读回链接', () => {
    expect(researchLocation(997, 'time')).toEqual({ name: 'industry', query: { activity: 'research', blueprint: '997', kind: 'time' } });
    expect(researchLocation(997)).toEqual({ name: 'industry', query: { activity: 'research', blueprint: '997' } });
    expect(parseResearchQuery({ blueprint: '997', kind: 'material' })).toEqual({ blueprintTypeID: 997, kind: 'material' });
    expect(parseResearchQuery({ blueprint: ['12', '13'] })).toEqual({ blueprintTypeID: 12, kind: undefined });
  });
  it('忽略无效参数', () => {
    expect(parseResearchQuery({ blueprint: 'abc', kind: 'x' })).toEqual({ blueprintTypeID: undefined, kind: undefined });
    expect(parseResearchQuery({ blueprint: '0' }).blueprintTypeID).toBeUndefined();
  });
});

describe('图纸类共用配置的解析', () => {
  it('缺省与夹取', () => {
    const d = parseBlueprintSetup(undefined);
    expect(d.structure).toBe('npc');
    expect(d.taxPercent).toBeCloseTo(0.25, 10);
    const p = parseBlueprintSetup({ structure: 'sotiyo', systemId: 30000171, taxPercent: 500, rigs: [43722, "x", -1], manualLevels: { 3409: 4, x: 1 } });
    expect(p.structure).toBe('sotiyo');
    expect(p.systemId).toBe(30000171);
    expect(p.taxPercent).toBe(100);
    expect(p.rigs).toEqual([43722]);
    expect(p.manualLevels).toEqual({ 3409: 4 });
    expect(parseBlueprintSetup({ structure: 'bogus' }).structure).toBe('npc');
  });
});
