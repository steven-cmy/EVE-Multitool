/**
 * 采矿工具里添加的全 V / 全 0 角色。它们就是共用档案里的普通角色，
 * 可以加任意多个，各改各的技能、各自删除。
 */
import { withSkillLevel } from '@/modules/industry/domain/plan/skills';
import type { CharacterProfile } from '@/modules/industry/domain/plan/types';
import { esiProfileId } from '@/shared/skillLevels';

export type PresetKind = 'all5' | 'all0';

/** 没被占用的名字：label、label 2、label 3… */
export const nextCharacterName = (label: string, taken: readonly string[]): string => {
  if (!taken.includes(label)) return label;
  let index = 2;
  while (taken.includes(`${label} ${index}`)) index++;
  return `${label} ${index}`;
};

const newId = () => `character-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const presetCharacter = (
  preset: PresetKind,
  label: string,
  existing: readonly CharacterProfile[],
): CharacterProfile => {
  const level = preset === 'all5' ? 5 : 0;
  return {
    id: newId(),
    name: nextCharacterName(
      label,
      existing.map((entry) => entry.name),
    ),
    skills: {},
    preset,
    alpha: false,
    accounting: level,
    brokerRelations: level,
    source: 'preset',
  };
};

/** 内置默认角色和 ESI 角色不在这里改、不在这里删 */
export const isOwnCharacter = (profile: CharacterProfile): boolean =>
  profile.id !== 'default-character' &&
  profile.source !== 'esi' &&
  (profile.characterID === undefined || profile.id !== esiProfileId(profile.characterID));

/**
 * 改一个技能。预设角色改完变成自定义，没改过的技能仍按原预设的等级（base）。
 */
export const withEditedSkill = (
  profile: CharacterProfile,
  skillID: number,
  value: number,
): CharacterProfile => {
  if (profile.preset === 'custom') return withSkillLevel(profile, skillID, value);
  const base = profile.preset === 'all5' ? 5 : 0;
  return withSkillLevel(
    { ...profile, preset: 'custom', base, skills: {}, accounting: base, brokerRelations: base, source: 'manual' },
    skillID,
    value,
  );
};
