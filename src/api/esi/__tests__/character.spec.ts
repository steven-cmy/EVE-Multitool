import { describe, expect, it } from 'vitest';
import { esiSkillsToLevels, type EsiSkill } from '../character';

describe('esiSkillsToLevels（I5）', () => {
  it('把 ESI 技能转成 { typeID: 等级 }', () => {
    const skills: EsiSkill[] = [
      { type_id: 3449, active_skill_level: 5 },
      { type_id: 3413, active_skill_level: 4 },
    ];
    expect(esiSkillsToLevels(skills)).toEqual({ 3449: 5, 3413: 4 });
  });

  it('等级 0 的技能不写入', () => {
    expect(
      esiSkillsToLevels([
        { type_id: 1, active_skill_level: 0 },
        { type_id: 2, active_skill_level: 3 },
      ]),
    ).toEqual({ 2: 3 });
  });

  it('空列表返回空对象', () => {
    expect(esiSkillsToLevels([])).toEqual({});
  });
});
