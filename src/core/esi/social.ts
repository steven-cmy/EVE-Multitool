/** 角色的技能和 NPC 声望：算能找哪些代理人要用 */
import { esiAuthedGet } from './authed';
import { SCOPE_SKILLS, SCOPE_STANDINGS } from './scopes';
import type { EsiGet } from './types';

/** 返回查技能等级的函数，没学过的是 0 */
export const loadSkills = async (characterId: number) => {
  const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/skills'>>(
    `/characters/${characterId}/skills/`,
    { characterId, scope: SCOPE_SKILLS },
  );
  const levels = new Map(data.skills.map((row) => [row.skill_id, row.active_skill_level]));
  return (typeID: number) => levels.get(typeID) ?? 0;
};
export const loadStandings = async (characterId: number) =>
  (
    await esiAuthedGet<EsiGet<'/characters/{character_id}/standings'>>(
      `/characters/${characterId}/standings/`,
      { characterId, scope: SCOPE_STANDINGS },
    )
  ).data;
