import type { CharacterProfile } from './types';
import { ACCOUNTING_SKILL_TYPE_ID, BROKER_RELATIONS_SKILL_TYPE_ID } from './profit';

const clamp5 = (value: number) => Math.min(5, Math.max(0, Math.floor(value)));

/**
 * 角色档案里某技能的等级。
 * 预设全 V / 全 0 优先；否则先看手改覆盖层（overrides），再看技能表（ESI 读到的或自定义填的）。
 * 都没有的：会计 / 经纪关系取档案里的值，其余有 base 的按 base，ESI 档案按没学（0），手填档案按全 V。
 */
export const profileSkillLevel = (profile: CharacterProfile, skillID: number): number => {
  if (profile.preset === 'all5') return 5;
  if (profile.preset === 'all0') return 0;
  const override = profile.overrides?.[skillID];
  if (typeof override === 'number') return clamp5(override);
  const value = profile.skills[skillID];
  if (typeof value === 'number') return clamp5(value);
  if (skillID === ACCOUNTING_SKILL_TYPE_ID) return clamp5(profile.accounting);
  if (skillID === BROKER_RELATIONS_SKILL_TYPE_ID) return clamp5(profile.brokerRelations);
  return profile.base ?? (profile.source === 'esi' ? 0 : 5);
};

/** 手改一个技能：ESI 档案写进覆盖层（保留来源与 ESI 技能），其它档案直接写技能表。返回新档案 */
export function withSkillLevel(profile: CharacterProfile, skillID: number, value: number): CharacterProfile {
  const level = clamp5(value);
  const next: CharacterProfile = { ...profile };
  if (profile.source === 'esi') next.overrides = { ...profile.overrides, [skillID]: level };
  else next.skills = { ...profile.skills, [skillID]: level };
  if (skillID === ACCOUNTING_SKILL_TYPE_ID) next.accounting = level;
  if (skillID === BROKER_RELATIONS_SKILL_TYPE_ID) next.brokerRelations = level;
  return next;
}

/** 去掉一个手改 / 自填的技能：ESI 档案只去掉覆盖（回到 ESI 的值），其它档案去掉技能表里的项 */
export function withoutSkill(profile: CharacterProfile, skillID: number): CharacterProfile {
  const next: CharacterProfile = { ...profile };
  if (profile.source === 'esi') {
    const overrides = { ...profile.overrides };
    delete overrides[skillID];
    next.overrides = overrides;
  } else {
    const skills = { ...profile.skills };
    delete skills[skillID];
    next.skills = skills;
  }
  return next;
}
