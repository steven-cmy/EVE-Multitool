import { describe, expect, it } from 'vitest';
import { levelResolver, resolveSkillSource } from '../skillLevels';

describe('levelResolver', () => {
  it('预设 all5 / all0', () => {
    expect(levelResolver({ preset: 'all5', skills: {} }, {})(60377)).toBe(5);
    expect(levelResolver({ preset: 'all0', skills: {} }, {})(60377)).toBe(0);
  });
  it('custom 档案：有记录取记录，没记录算 0，并夹到 0~5', () => {
    const level = levelResolver({ preset: 'custom', skills: { 3385: 4, 3389: 9 } }, {});
    expect(level(3385)).toBe(4);
    expect(level(3389)).toBe(5);
    expect(level(60377)).toBe(0);
  });
  it('手动输入：没填的按默认 5，填了的取填的值', () => {
    const level = levelResolver(undefined, { 3385: 3 });
    expect(level(3385)).toBe(3);
    expect(level(3389)).toBe(5);
  });
  it('没有对应技能返回 0', () => {
    expect(levelResolver(undefined, {})(undefined)).toBe(0);
  });
});

describe('resolveSkillSource', () => {
  const none = { activeCharacterId: undefined, chosenId: undefined, profileIds: ['default'], hasEsiSkills: false };
  it('未登录：全 V 口径（手动输入、没填按 5）', () => {
    expect(resolveSkillSource(none)).toEqual({ id: 'manual', kind: 'allV', needsEsiProfile: false, needsImport: false });
  });
  it('已登录且有 ESI 档案：取 ESI 档案', () => {
    expect(resolveSkillSource({ ...none, activeCharacterId: 7, profileIds: ['default', 'esi-7'] })).toMatchObject({
      id: 'esi-7',
      kind: 'esi',
      needsEsiProfile: false,
    });
  });
  it('已登录、没档案但读过技能：需要生成档案', () => {
    expect(resolveSkillSource({ ...none, activeCharacterId: 7, hasEsiSkills: true })).toMatchObject({
      id: 'esi-7',
      kind: 'esi',
      needsEsiProfile: true,
    });
  });
  it('已登录但没读过技能：先按全 V 并提示去角色页导入', () => {
    expect(resolveSkillSource({ ...none, activeCharacterId: 7 })).toMatchObject({
      kind: 'allV',
      needsImport: true,
    });
  });
  it('用户手选过的来源要尊重（手动、其它档案），失效的档案回到默认口径', () => {
    const logged = { ...none, activeCharacterId: 7, profileIds: ['default', 'esi-7'] };
    expect(resolveSkillSource({ ...logged, chosenId: 'manual' })).toMatchObject({ id: 'manual', kind: 'manual' });
    expect(resolveSkillSource({ ...logged, chosenId: 'default' })).toMatchObject({ id: 'default', kind: 'profile' });
    expect(resolveSkillSource({ ...logged, chosenId: 'gone' })).toMatchObject({ id: 'esi-7', kind: 'esi' });
    expect(resolveSkillSource({ ...none, chosenId: 'gone' })).toMatchObject({ kind: 'allV' });
  });
});
