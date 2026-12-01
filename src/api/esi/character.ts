/**
 * 角色相关的 ESI 接口（装配 / 技能 / 蓝图）。
 *
 * 目前是"粘贴 access token"模式：OAuth 登录需要 VITE_EVE_ESI_CLIENT_ID（当前是占位值 123abc），
 * 等 Steven 注册 CCP 应用后再接 `src/api/esi/auth.ts` 的正式流程。
 * token 只保存在内存里，不写 localStorage。
 */

import { esiFetch } from './rateLimit';

const ESI_BASE = 'https://esi.evetech.net/latest';

export interface EsiFittingSummary {
  fitting_id: number;
  name: string;
  description?: string;
  ship_type_id: number;
  items: { flag: string; quantity: number; type_id: number }[];
}

export interface EsiSkill {
  type_id: number;
  active_skill_level: number;
  trained_skill_level?: number;
  skillpoints_in_skill?: number;
}

export interface EsiBlueprint {
  item_id: number;
  type_id: number;
  location_id: number;
  material_efficiency: number;
  time_efficiency: number;
  runs: number;
  quantity: number;
  flag?: string;
}

const request = async <T>(path: string, token: string): Promise<T> => {
  // 缓存交给浏览器 HTTP 缓存（遵守 Expires / ETag，且不会混进公共缓存表）
  const response = await esiFetch(`${ESI_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token.trim()}` },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`ESI ${path} failed: HTTP ${response.status} ${body.slice(0, 160)}`);
  }
  return (await response.json()) as T;
};

export const fetchCharacterFittings = (
  characterID: number,
  token: string,
): Promise<EsiFittingSummary[]> =>
  request<EsiFittingSummary[]>(`/characters/${characterID}/fittings/?datasource=tranquility`, token);

export const fetchCharacterSkills = (characterID: number, token: string): Promise<EsiSkill[]> =>
  request<EsiSkill[]>(`/characters/${characterID}/skills/?datasource=tranquility`, token);

export const fetchCharacterBlueprints = (
  characterID: number,
  token: string,
): Promise<EsiBlueprint[]> =>
  request<EsiBlueprint[]>(
    `/characters/${characterID}/blueprints/?datasource=tranquility`,
    token,
  );

/** ESI 技能列表 → 引擎/SkillStore 需要的 { typeID: 等级 } */
export const esiSkillsToLevels = (skills: EsiSkill[]): Record<number, number> =>
  Object.fromEntries(
    skills
      .map((skill) => [skill.type_id, skill.active_skill_level] as const)
      .filter(([typeID, level]) => Number.isFinite(typeID) && level > 0),
  );
