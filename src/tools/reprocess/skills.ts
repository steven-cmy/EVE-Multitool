/** 技能等级来源：共用档案里的角色（预设或自定义/ESI），或页面上手填的值 */
export interface LevelSource {
  preset: 'all0' | 'all5' | 'custom';
  skills: Record<number, number>;
  /** custom 档案里没记录的技能按这个等级，缺省 0 */
  base?: 0 | 5;
}

const clamp = (value: number): number => Math.min(5, Math.max(0, Math.floor(value)));

/**
 * 返回“技能 typeID → 等级”的查询函数。
 * - 有档案：all5 全 5、all0 全 0、custom 查 skills（没有记录按 base，缺省 0）；
 * - 没档案（手动输入）：查 manual，没填的技能按 manualDefault（默认 5）。
 * skillID 为 undefined（物品没有对应技能）时返回 0。
 */
export function levelResolver(
  source: LevelSource | undefined,
  manual: Record<number, number>,
  manualDefault = 5,
): (skillID: number | undefined) => number {
  return (skillID) => {
    if (skillID === undefined) return 0;
    if (source) {
      if (source.preset === 'all5') return 5;
      if (source.preset === 'all0') return 0;
      const value = source.skills[skillID];
      return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : (source.base ?? 0);
    }
    const value = manual[skillID];
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : manualDefault;
  };
}

/** 技能来源的三种口径：ESI 角色 / 全 V 默认（未登录）/ 手动输入或其它共用档案 */
export type SkillSourceKind = 'esi' | 'allV' | 'manual' | 'profile';

export interface SkillSourceInput {
  /** 已登录的活动角色 id（没登录为 undefined） */
  activeCharacterId: number | undefined;
  /** 用户在下拉里手选过的来源（没选过为 undefined） */
  chosenId: string | undefined;
  /** 共用档案里现有的角色档案 id */
  profileIds: readonly string[];
  /** 本机是否已读过该角色的 ESI 技能 */
  hasEsiSkills: boolean;
}

export interface SkillSource {
  /** 'manual' 或档案 id；'esi-<id>' 可能还没生成（needsEsiProfile） */
  id: string;
  kind: SkillSourceKind;
  /** 已登录但还没有 ESI 档案，需要用已读到的技能生成 */
  needsEsiProfile: boolean;
  /** 已登录但没读过技能，暂按全 V */
  needsImport: boolean;
}

export const MANUAL_SOURCE_ID = 'manual';
export const esiProfileId = (characterId: number) => `esi-${characterId}`;

/**
 * 决定当前技能来源：
 * - 用户手选过且仍然有效（manual 或档案存在）→ 尊重；
 * - 已登录 → 该角色的 ESI 档案（没有就用已读到的技能生成；没读过则暂按全 V 并提示导入）；
 * - 未登录 → 手动输入口径，没填的按全 V，界面标“未登录，按全 V 计算”。
 */
export function resolveSkillSource(input: SkillSourceInput): SkillSource {
  const { activeCharacterId, chosenId, profileIds, hasEsiSkills } = input;
  const base = { needsEsiProfile: false, needsImport: false };
  const esiId = activeCharacterId === undefined ? undefined : esiProfileId(activeCharacterId);

  if (chosenId === MANUAL_SOURCE_ID) {
    return { ...base, id: MANUAL_SOURCE_ID, kind: 'manual' };
  }
  if (chosenId !== undefined && profileIds.includes(chosenId)) {
    return { ...base, id: chosenId, kind: chosenId === esiId ? 'esi' : 'profile' };
  }
  if (esiId !== undefined) {
    if (profileIds.includes(esiId)) return { ...base, id: esiId, kind: 'esi' };
    if (hasEsiSkills) return { ...base, id: esiId, kind: 'esi', needsEsiProfile: true };
    return { ...base, id: MANUAL_SOURCE_ID, kind: 'allV', needsImport: true };
  }
  return { ...base, id: MANUAL_SOURCE_ID, kind: 'allV' };
}
