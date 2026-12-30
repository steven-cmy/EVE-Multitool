import { esiAuthedGet, esiAuthedSend, isEsiRequestError } from './authed';
import type { operations } from './schema';
import { SCOPE_FLEET, SCOPE_FLEET_WRITE } from './scopes';
import type { EsiGet } from './types';

/**
 * 舰队 MOTD。只有舰队老板读得到、改得了舰队设置；限流组 `fleet`，15 分钟 1800 个令牌。
 *
 * - `GET /characters/{id}/fleet`：缓存 60 秒；`GET /fleets/{id}`：缓存 5 秒。
 * - `PUT /fleets/{id}`：只带要改的字段，成功返回 204。规范没有写 MOTD 的上限。
 */
type FleetSettings = operations['PutFleetsFleetId']['requestBody']['content']['application/json'];

export type FleetMotd =
  { state: 'notInFleet' | 'notBoss' } | { state: 'ready'; fleetId: number; motd: string };

export async function loadFleetMotd(characterId: number): Promise<FleetMotd> {
  const request = { characterId, scope: SCOPE_FLEET };
  try {
    const { data: fleet } = await esiAuthedGet<EsiGet<'/characters/{character_id}/fleet'>>(
      `/characters/${characterId}/fleet/`,
      request,
    );
    if (fleet.fleet_boss_id !== characterId) return { state: 'notBoss' };
    const { data } = await esiAuthedGet<EsiGet<'/fleets/{fleet_id}'>>(
      `/fleets/${fleet.fleet_id}/`,
      request,
    );
    return { state: 'ready', fleetId: fleet.fleet_id, motd: data.motd };
  } catch (error) {
    if (isEsiRequestError(error) && error.kind === 'notFound') return { state: 'notInFleet' };
    throw error;
  }
}

/** 只改 MOTD，不动自由移动等其他设置 */
export const writeFleetMotd = (characterId: number, fleetId: number, motd: string) =>
  esiAuthedSend<void>('PUT', `/fleets/${fleetId}/`, { characterId, scope: SCOPE_FLEET_WRITE }, {
    motd,
  } satisfies FleetSettings);
