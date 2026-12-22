/**
 * 读登录角色的位置、资产、挂单、工业任务、殖民地、克隆体、合同，并定位到星系。
 * 全部走 esiAuthedGet / esiAuthedPages（遵守缓存头、ETag 和限流）；
 * 空间站→星系用公开的 `/universe/stations/{id}`，建筑用 `/universe/structures/{id}`（要读建筑名的 scope）。
 * 站点所属星系永远不变，结果存在本机，每个站点只问一次。
 */
import { esiAuthedGet, esiAuthedPages } from '@/core/esi/authed';
import { ESI_BASE, TENANT } from '@/core/esi/constants';
import { getCharacterLocation } from '@/core/esi/location';
import { esiFetch } from '@/core/esi/rateLimit';
import { getStructureSystem } from '@/core/esi/structureMarket';
import {
  assetLocations,
  HOLDING_SCOPE,
  isStationID,
  isStructureLocation,
  isSystemID,
  placeLocations,
  type HoldingKind,
  type HoldingResult,
} from './holdings';

const STATION_KEY = 'map.stationSystems';
const stationSystems = new Map<number, number>();
let stationsRead = false;

const readStations = () => {
  if (stationsRead) return;
  stationsRead = true;
  try {
    const raw = JSON.parse(localStorage.getItem(STATION_KEY) ?? '{}') as Record<string, number>;
    for (const [id, system] of Object.entries(raw)) stationSystems.set(Number(id), system);
  } catch {
    // 存储不可用：这次会话里重新问
  }
};
const saveStations = () => {
  try {
    localStorage.setItem(STATION_KEY, JSON.stringify(Object.fromEntries(stationSystems)));
  } catch {
    // 存储已满或被禁用
  }
};

const stationSystem = async (id: number): Promise<number | undefined> => {
  readStations();
  const known = stationSystems.get(id);
  if (known) return known;
  try {
    const response = await esiFetch(`${ESI_BASE}/universe/stations/${id}/?datasource=${TENANT}`);
    if (!response.ok) return undefined;
    const body = (await response.json()) as { system_id?: number };
    if (body.system_id) stationSystems.set(id, body.system_id);
    return body.system_id;
  } catch {
    return undefined;
  }
};

/** 把一批位置 ID（星系、空间站、建筑）定位到星系；定位不到的缺席 */
export async function locateSystems(
  characterId: number,
  ids: Iterable<number>,
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const pending: number[] = [];
  for (const id of new Set(ids)) {
    if (isSystemID(id)) out.set(id, id);
    else if (isStationID(id) || isStructureLocation(id)) pending.push(id);
  }
  // 请求层自己限并发；这里一次只放几个，避免一口气排满队列
  const WIDTH = 4;
  for (let i = 0; i < pending.length; i += WIDTH) {
    await Promise.all(
      pending.slice(i, i + WIDTH).map(async (id) => {
        const system = isStationID(id)
          ? await stationSystem(id)
          : await getStructureSystem(characterId, id);
        if (system) out.set(id, system);
      }),
    );
  }
  saveStations();
  return out;
}

interface Place {
  location_id: number;
  location_type?: string;
}

const countBy = <T>(rows: readonly T[], locationOf: (row: T) => number | undefined) => {
  const locations = new Map<number, number>();
  let lost = 0;
  for (const row of rows) {
    const id = locationOf(row);
    if (id) locations.set(id, (locations.get(id) ?? 0) + 1);
    else lost++;
  }
  return { locations, lost };
};

const finish = async (
  characterId: number,
  { locations, lost }: { locations: Map<number, number>; lost: number },
): Promise<HoldingResult> => {
  const known = await locateSystems(characterId, locations.keys());
  return { ...placeLocations(locations, (id) => known.get(id), lost), updatedAt: Date.now() };
};

const request = (characterId: number, kind: HoldingKind) => ({
  characterId,
  scope: HOLDING_SCOPE[kind],
});

export async function loadHolding(characterId: number, kind: HoldingKind): Promise<HoldingResult> {
  const base = `/characters/${characterId}`;
  switch (kind) {
    case 'location': {
      const here = await getCharacterLocation(characterId);
      return {
        systems: new Map([[here.solar_system_id, 1]]),
        unplaced: 0,
        updatedAt: Date.now(),
      };
    }
    case 'assets': {
      const rows = await esiAuthedPages<{
        item_id: number;
        location_id: number;
        location_type: string;
        location_flag: string;
      }>(`${base}/assets/`, request(characterId, kind), (row) => row.item_id);
      return finish(characterId, assetLocations(rows));
    }
    case 'orders': {
      const { data } = await esiAuthedGet<{ location_id: number }[]>(
        `${base}/orders/`,
        request(characterId, kind),
      );
      return finish(
        characterId,
        countBy(data, (row) => row.location_id),
      );
    }
    case 'jobs': {
      const { data } = await esiAuthedGet<
        { status: string; facility_id: number; station_id?: number }[]
      >(`${base}/industry/jobs/`, request(characterId, kind));
      // 只算还在做的：完成、取消的不算“现在放在那里”
      const active = data.filter((job) => job.status === 'active' || job.status === 'paused');
      return finish(
        characterId,
        countBy(active, (job) => job.station_id ?? job.facility_id),
      );
    }
    case 'planets': {
      const { data } = await esiAuthedGet<{ solar_system_id: number }[]>(
        `${base}/planets/`,
        request(characterId, kind),
      );
      return finish(
        characterId,
        countBy(data, (row) => row.solar_system_id),
      );
    }
    case 'clones': {
      const { data } = await esiAuthedGet<{
        home_location?: Place;
        jump_clones: Place[];
      }>(`${base}/clones/`, request(characterId, kind));
      const places = [...(data.home_location ? [data.home_location] : []), ...data.jump_clones];
      return finish(
        characterId,
        countBy(places, (place) => place.location_id),
      );
    }
    case 'contracts': {
      const rows = await esiAuthedPages<{
        contract_id: number;
        status: string;
        start_location_id?: number;
      }>(`${base}/contracts/`, request(characterId, kind), (row) => row.contract_id);
      const open = rows.filter((c) => c.status === 'outstanding' || c.status === 'in_progress');
      return finish(
        characterId,
        countBy(open, (c) => c.start_location_id),
      );
    }
  }
}
