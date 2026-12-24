/**
 * 星图用到的玩家建筑，两个来源：
 * - 公开建筑：EVE Ref 定时从 ESI 收集的列表（https://docs.everef.net/datasets/structures），不用登录。
 *   ESI 自己的公开列表只有 ID，查星系和类型要登录，所以用它整理好的。
 * - 角色有权限的建筑：ESI 没有“列出我能停靠的建筑”的接口，只能按星系搜索建筑名（游戏里建筑名总以星系名开头），
 *   再逐个读详情；读不到的（403）就是没有停靠权限。
 */
import { esiAuthedGet } from '@/core/esi/authed';
import { getStructureInfo } from '@/core/esi/industryFacilities';
import { SCOPE_SEARCH_STRUCTURES } from '@/core/esi/scopes';
import type { EsiGet } from '@/core/esi/types';
import { getSystemRow, systemRowName } from '@/core/sde/industry';
import type { MapStructure } from './docking';

export const EVEREF_STRUCTURES = 'https://data.everef.net/structures/structures-latest.v2.json';
const TTL_MS = 60 * 60_000;

interface EveRefStructure {
  structure_id: number;
  name?: string;
  solar_system_id?: number;
  type_id?: number;
  is_public_structure?: boolean;
}

export const parsePublicStructures = (data: Record<string, EveRefStructure>): MapStructure[] =>
  Object.values(data).flatMap((row) =>
    row.is_public_structure && row.solar_system_id && row.type_id
      ? [
          {
            id: row.structure_id,
            name: row.name ?? String(row.structure_id),
            systemID: row.solar_system_id,
            typeID: row.type_id,
          },
        ]
      : [],
  );

let cached: { at: number; rows: Promise<MapStructure[]> } | undefined;

/** 公开建筑，一小时内只下载一次；失败不留缓存 */
export function loadPublicStructures(): Promise<MapStructure[]> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.rows;
  const rows = fetch(EVEREF_STRUCTURES)
    .then(async (response) => {
      if (!response.ok) throw new Error(`EVE Ref structures: HTTP ${response.status}`);
      return parsePublicStructures((await response.json()) as Record<string, EveRefStructure>);
    })
    .catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
  cached = { at: Date.now(), rows };
  return rows;
}

/** 一个星系里这个角色能停靠的建筑；限流、断网、要重新登录时抛错 */
export async function findOwnStructures(
  characterId: number,
  systemID: number,
): Promise<MapStructure[]> {
  const row = await getSystemRow(systemID);
  if (!row) return [];
  const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/search'>>(
    `/characters/${characterId}/search/`,
    {
      characterId,
      scope: SCOPE_SEARCH_STRUCTURES,
      params: { categories: 'structure', search: `${systemRowName(row, 'en')} - ` },
    },
  );
  const found = await Promise.all(
    (data.structure ?? []).map((id) => getStructureInfo(characterId, id)),
  );
  return found.flatMap((info) =>
    info?.typeId && info.systemId === systemID
      ? [{ id: info.id, name: info.name, systemID, typeID: info.typeId }]
      : [],
  );
}
