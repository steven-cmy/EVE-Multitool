import { describe, expect, it } from 'vitest';
import { skillGap } from '../assign';
import { profileSkillLevel, withSkillLevel, withoutSkill } from '../skills';
import type { CharacterProfile } from '../types';

const SKILL_A = 3380;
const SKILL_B = 3388;
const esi = (): CharacterProfile => ({
  id: 'esi-1',
  name: 'Pilot',
  skills: { [SKILL_A]: 4, [SKILL_B]: 2 },
  preset: 'custom',
  alpha: false,
  accounting: 0,
  brokerRelations: 0,
  source: 'esi',
  characterID: 1,
});

describe('手改 ESI 档案的覆盖层', () => {
  it('手改一个技能后来源仍是 ESI，没改的技能保持 ESI 等级，不会变成 V', () => {
    const edited = withSkillLevel(esi(), SKILL_A, 5);
    expect(edited.source).toBe('esi');
    expect(edited.characterID).toBe(1);
    expect(profileSkillLevel(edited, SKILL_A)).toBe(5);
    expect(profileSkillLevel(edited, SKILL_B)).toBe(2);
    // ESI 没读到的技能仍按 0，不是 V
    expect(profileSkillLevel(edited, 99999)).toBe(0);
    // 原始 ESI 技能表不被改写
    expect(edited.skills[SKILL_A]).toBe(4);
  });

  it('覆盖可以降低等级，去掉覆盖后回到 ESI 值', () => {
    const lowered = withSkillLevel(esi(), SKILL_A, 1);
    expect(profileSkillLevel(lowered, SKILL_A)).toBe(1);
    expect(profileSkillLevel(withoutSkill(lowered, SKILL_A), SKILL_A)).toBe(4);
  });

  it('手填档案仍直接写技能表，没填的按 V', () => {
    const manual: CharacterProfile = { ...esi(), id: 'm', source: 'manual', skills: {} };
    const edited = withSkillLevel(manual, SKILL_A, 2);
    expect(edited.skills[SKILL_A]).toBe(2);
    expect(profileSkillLevel(edited, SKILL_B)).toBe(5);
  });

  it('手改会计 / 经纪关系同步到档案字段', () => {
    const edited = withSkillLevel(esi(), 16622, 3);
    expect(edited.accounting).toBe(3);
    expect(profileSkillLevel(edited, 16622)).toBe(3);
  });

  it('资格检查不放宽：没改的缺技能的 ESI 角色仍不能接需要它的任务', () => {
    const edited = withSkillLevel(esi(), SKILL_A, 5);
    const member = { level: (id: number) => profileSkillLevel(edited, id) };
    const needsB = [{ typeID: SKILL_B, level: 3 }];
    expect(skillGap(member, needsB)).toEqual(needsB);
    // 改的那项满足时才放行
    expect(skillGap(member, [{ typeID: SKILL_A, level: 5 }])).toEqual([]);
    // 对比旧行为（来源变手填、没设的技能按 V）会放行；现在不会
    const legacy = { ...edited, source: 'manual' as const };
    expect(skillGap({ level: (id: number) => profileSkillLevel(legacy, id) }, [{ typeID: 99999, level: 5 }])).toEqual([]);
    expect(skillGap(member, [{ typeID: 99999, level: 5 }])).toHaveLength(1);
  });
});

