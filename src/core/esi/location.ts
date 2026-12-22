import { esiAuthedGet } from './authed';
import { SCOPE_LOCATION } from './scopes';
import type { EsiGet } from './types';

/**
 * 角色当前位置（只读，需要 `esi-location.read_location.v1`）。
 * `GET /characters/{id}/location`：ESI 缓存 5 秒、限流组 char-location；
 * 请求走 `esiAuthedGet`，遵守 Expires/ETag 和限流；调用方只在读取/刷新时调用一次，不轮询。
 * 不申请 `read_online`：离线时 ESI 返回的是最后位置，对标记订单足够。
 */

export type CharacterLocation = EsiGet<'/characters/{character_id}/location'>;

export async function getCharacterLocation(characterId: number): Promise<CharacterLocation> {
  const { data } = await esiAuthedGet<CharacterLocation>(`/characters/${characterId}/location/`, {
    characterId,
    scope: SCOPE_LOCATION,
  });
  return data;
}

/** 停靠的空间站或建筑 ID；在太空中为 undefined */
export const dockIdOf = (location: CharacterLocation): number | undefined =>
  location.station_id ?? location.structure_id;
