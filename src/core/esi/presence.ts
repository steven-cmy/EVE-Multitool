/**
 * 角色是否在线，和跳跃疲劳（只读），星图导航用。请求走 `esiAuthedGet`，遵守 Expires/ETag 和限流；
 * 都在限流组 char-location（15 分钟 1200 个令牌）。
 * - `GET /characters/{id}/online`：需要 `esi-location.read_online.v1`，ESI 缓存 60 秒；
 * - `GET /characters/{id}/fatigue`：需要 `esi-characters.read_fatigue.v1`，ESI 缓存 300 秒。
 */
import { esiAuthedGet } from './authed';
import { SCOPE_FATIGUE, SCOPE_ONLINE } from './scopes';
import type { EsiGet } from './types';

export type CharacterFatigue = EsiGet<'/characters/{character_id}/fatigue'>;

export const isCharacterOnline = async (characterId: number): Promise<boolean> =>
  (
    await esiAuthedGet<EsiGet<'/characters/{character_id}/online'>>(
      `/characters/${characterId}/online/`,
      { characterId, scope: SCOPE_ONLINE },
    )
  ).data.online;

export const getCharacterFatigue = async (characterId: number): Promise<CharacterFatigue> =>
  (
    await esiAuthedGet<CharacterFatigue>(`/characters/${characterId}/fatigue/`, {
      characterId,
      scope: SCOPE_FATIGUE,
    })
  ).data;
