import { describe, expect, it } from 'vitest';
import { defaultFacility, isProfile, migrateLegacyParams } from '../profiles';

describe('migrateLegacyParams', () => {
  it('旧参数转成设施、角色、价格档案', () => {
    const { facility, character, price } = migrateLegacyParams({
      structureKind: 'raitaru',
      systemId: 30002187,
      taxPercent: 1.5,
      alpha: true,
      industrySkill: 4,
      advancedIndustrySkill: 2,
      materialBasis: 'buyBest',
    });
    expect(facility).toMatchObject({ structure: 'raitaru', systemID: 30002187, rigs: [] });
    expect(facility.taxByActivity.manufacturing).toBeCloseTo(0.015);
    expect(character).toMatchObject({ alpha: true, preset: 'custom', source: 'manual' });
    expect(character.skills).toEqual({ 3380: 4, 3388: 2 });
    expect(price.materials.side).toBe('buy');
  });

  it('缺字段或损坏时回退默认值，等级夹在 0..5', () => {
    const { facility, character } = migrateLegacyParams({ structureKind: 'bogus', industrySkill: 9 });
    expect(facility.structure).toBe('npc');
    expect(facility.systemID).toBe(defaultFacility().systemID);
    expect(character.skills[3380]).toBe(5);
    expect(migrateLegacyParams(null).facility.structure).toBe('npc');
    expect(migrateLegacyParams('x').character.skills[3388]).toBe(5);
  });
});

describe('isProfile', () => {
  it('只接受形状正确的档案', () => {
    expect(isProfile('facility', defaultFacility())).toBe(true);
    expect(isProfile('facility', { ...defaultFacility(), rigs: [1, 2, 3, 4] })).toBe(false);
    expect(isProfile('facility', { id: '', name: 'x', systemID: 1, rigs: [] })).toBe(false);
    expect(isProfile('character', { id: 'a', name: 'b' })).toBe(false);
    expect(isProfile('price', null)).toBe(false);
  });
});
