import { esiGet } from './get';
import { esiAuthedGet, isEsiRequestError } from './authed';
import { SCOPE_STRUCTURES } from './scopes';
import type { EsiGet } from './types';

/**
 * 能做工业的地点：
 * - NPC 空间站走匿名的 `GET /industry/facilities`（整表一次，按 Expires 缓存；和 /industry/systems 同一个限流组）。
 *   2026-12 核对：返回 2321 条，全是 NPC 空间站，不含玩家建筑，也没有给出 tax。
 * - 玩家建筑走 `GET /universe/structures/{id}`（要读建筑信息的 scope，角色还要能停靠），
 *   给出名称、星系和类型；设施税和改装件官方接口都不提供。
 */
export interface IndustryStation {
  id: number;
  systemId: number;
  typeId: number;
}

let stations: { expires: number; byId: Map<number, IndustryStation> } | undefined;
let inflight: Promise<Map<number, IndustryStation>> | undefined;

export async function getIndustryStations(): Promise<Map<number, IndustryStation>> {
  if (stations && stations.expires > Date.now()) return stations.byId;
  inflight ??= esiGet('/industry/facilities', {})
    .then(({ data, expires }) => {
      const byId = new Map(
        data.map((row) => [row.facility_id, { id: row.facility_id, systemId: row.solar_system_id, typeId: row.type_id }]),
      );
      stations = { expires: expires ?? Date.now() + 60 * 60_000, byId };
      return byId;
    })
    .finally(() => (inflight = undefined));
  return inflight;
}

export interface StructureInfo {
  id: number;
  name: string;
  systemId: number;
  typeId?: number;
}

/** 能不能看到建筑取决于角色的停靠权限，按角色分开记；undefined = 看不到 */
const structures = new Map<string, StructureInfo | undefined>();

/** 没有权限或建筑不存在时返回 undefined；限流、网络、需要重新登录照常抛出 */
export async function getStructureInfo(characterId: number, structureId: number): Promise<StructureInfo | undefined> {
  const key = `${characterId}|${structureId}`;
  if (structures.has(key)) return structures.get(key);
  try {
    const { data } = await esiAuthedGet<EsiGet<'/universe/structures/{structure_id}'>>(`/universe/structures/${structureId}/`, {
      characterId,
      scope: SCOPE_STRUCTURES,
    });
    const info = { id: structureId, name: data.name, systemId: data.solar_system_id, typeId: data.type_id };
    structures.set(key, info);
    return info;
  } catch (error) {
    if (isEsiRequestError(error) && (error.kind === 'notFound' || error.status === 403)) {
      structures.set(key, undefined);
      return undefined;
    }
    throw error;
  }
}
