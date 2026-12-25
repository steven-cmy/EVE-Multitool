/**
 * 读登录角色的位置、资产、挂单、工业任务、殖民地、克隆体、合同，并定位到星系。
 * 全部走 esiAuthedGet / esiAuthedPages（遵守缓存头、ETag 和限流）；
 * 空间站→星系查 SDE 的 `npcStations`，建筑用 `/universe/structures/{id}`（要读建筑名的 scope）。
 * 站点所属星系永远不变，结果存在本机，每个站点只问一次。
 */
import { esiAuthedGet, esiAuthedPages, isEsiRequestError } from '@/core/esi/authed';
import { ESI_BASE, TENANT } from '@/core/esi/constants';
import { getCurrentShip } from '@/core/esi/currentShip';
import { getCharacterLocation } from '@/core/esi/location';
import { esiFetch } from '@/core/esi/rateLimit';
import {
  SCOPE_ALLIANCE_CONTACTS,
  SCOPE_CONTACTS,
  SCOPE_CORPORATION_CONTACTS,
  SCOPE_SKILLS,
  SCOPE_STANDINGS,
} from '@/core/esi/scopes';
import type { EsiGet } from '@/core/esi/types';
import { getStructureSystem } from '@/core/esi/structureMarket';
import { getSdeRecord } from '@/core/sde/queries';
import { loadUniverse } from '@/shared/route/universe';
import { loadMarketPrices, loadSovereignty } from './activity';
import {
  assetLocations,
  HOLDING_MIN_REFRESH_MS,
  type AssetLike,
  HOLDING_SCOPES,
  HoldingError,
  isStationID,
  isStructureLocation,
  isSystemID,
  placeLocations,
  type HoldingKind,
  type HoldingResult,
} from './holdings';
import {
  availableAgents,
  cargoTypes,
  corporationAsset,
  illegalCargo,
  REMOTE_SENSING,
  scanRange,
  standingTo,
  type CharacterIndex,
  type Contact,
  type SystemHolder,
} from './personal';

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
    const system = (await getSdeRecord('npcStations', id))?.solarSystemID;
    if (system) stationSystems.set(id, system);
    return system;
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
  scope: HOLDING_SCOPES[kind][0]!,
});

type AssetRow = EsiGet<'/characters/{character_id}/assets'>[number];

/** 资产和估值共用一次读取：同一角色 10 分钟内只下载一次（资产接口本身缓存 1 小时） */
const assetRows = new Map<number, { at: number; rows: Promise<AssetRow[]> }>();
const loadAssetRows = (characterId: number): Promise<AssetRow[]> => {
  const hit = assetRows.get(characterId);
  if (hit && Date.now() - hit.at < HOLDING_MIN_REFRESH_MS.assets) return hit.rows;
  const rows = esiAuthedPages<AssetRow>(
    `/characters/${characterId}/assets/`,
    request(characterId, 'assets'),
    (row) => row.item_id,
  ).catch((error) => {
    assetRows.delete(characterId);
    throw error;
  });
  assetRows.set(characterId, { at: Date.now(), rows });
  return rows;
};

const direct = (systems: ReadonlyMap<number, number>): HoldingResult => ({
  systems,
  unplaced: 0,
  updatedAt: Date.now(),
});

let characterIndex: Promise<CharacterIndex> | undefined;
const loadCharacterIndex = (): Promise<CharacterIndex> =>
  (characterIndex ??= fetch(`${import.meta.env.BASE_URL}sde/map-character.json`)
    .then((response) => {
      if (!response.ok) throw new Error('SDE map-character missing, run npm run sde:index');
      return response.json() as Promise<CharacterIndex>;
    })
    .catch((error) => {
      characterIndex = undefined;
      throw error;
    }));
/** 只用位置、安全等级和势力，名称用不到，语言随便给一种 */
const loadSystems = async () => (await loadUniverse('en-US')).systems;

const loadSkills = async (characterId: number) => {
  const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/skills'>>(
    `/characters/${characterId}/skills/`,
    { characterId, scope: SCOPE_SKILLS },
  );
  const levels = new Map(data.skills.map((row) => [row.skill_id, row.active_skill_level]));
  return (typeID: number) => levels.get(typeID) ?? 0;
};
const loadStandings = async (characterId: number) =>
  (
    await esiAuthedGet<EsiGet<'/characters/{character_id}/standings'>>(
      `/characters/${characterId}/standings/`,
      { characterId, scope: SCOPE_STANDINGS },
    )
  ).data;

/** 角色现在的军团和联盟（公开数据）；缓存交给浏览器，换军团后最多滞后一天 */
const loadAffiliation = async (characterId: number) => {
  const response = await esiFetch(`${ESI_BASE}/characters/${characterId}/?datasource=${TENANT}`);
  if (!response.ok) throw new Error(`ESI ${response.status}`);
  const body = (await response.json()) as EsiGet<'/characters/{character_id}'>;
  return { corporationID: body.corporation_id, allianceID: body.alliance_id };
};
/** NPC 军团的 ID 在这个数以下，没有联系人和成员名单可读 */
const FIRST_PLAYER_CORPORATION = 98_000_000;

async function loadStandingSystems(characterId: number): Promise<HoldingResult> {
  const self = await loadAffiliation(characterId);
  const contacts = (path: string, scope: string) =>
    esiAuthedPages<Contact>(`${path}/contacts/`, { characterId, scope }, (row) => row.contact_id);
  const [standings, sovereignty, systems, ...lists] = await Promise.all([
    loadStandings(characterId),
    loadSovereignty(),
    loadSystems(),
    contacts(`/characters/${characterId}`, SCOPE_CONTACTS),
    self.corporationID >= FIRST_PLAYER_CORPORATION
      ? contacts(`/corporations/${self.corporationID}`, SCOPE_CORPORATION_CONTACTS)
      : [],
    self.allianceID ? contacts(`/alliances/${self.allianceID}`, SCOPE_ALLIANCE_CONTACTS) : [],
  ]);
  const factions = standings.filter((row) => row.from_type === 'faction');
  const of = standingTo(self, lists, new Map(factions.map((row) => [row.from_id, row.standing])));
  const out = new Map<number, number>();
  for (const system of systems.values()) {
    const owner = sovereignty.get(system.id);
    const holder: SystemHolder = { ...owner, factionID: owner?.factionID || system.factionID };
    const standing = of(holder);
    if (standing !== undefined) out.set(system.id, standing);
  }
  return direct(out);
}

async function loadFleet(characterId: number): Promise<HoldingResult> {
  const { data: fleet } = await esiAuthedGet<EsiGet<'/characters/{character_id}/fleet'>>(
    `/characters/${characterId}/fleet/`,
    request(characterId, 'fleet'),
  ).catch((error) => {
    throw isEsiRequestError(error) && error.kind === 'notFound'
      ? new HoldingError('notInFleet')
      : error;
  });
  if (fleet.fleet_boss_id !== characterId) throw new HoldingError('notBoss');
  const { data } = await esiAuthedGet<EsiGet<'/fleets/{fleet_id}/members'>>(
    `/fleets/${fleet.fleet_id}/members/`,
    request(characterId, 'fleet'),
  );
  return finish(
    characterId,
    countBy(data, (row) => row.solar_system_id),
  );
}

type CorporationAssetRow = EsiGet<'/corporations/{corporation_id}/assets'>[number];
/** 军团资产的五项共用一次读取，和 ESI 一样缓存 1 小时 */
const corporationRows = new Map<number, { at: number; rows: Promise<CorporationAssetRow[]> }>();

async function loadCorporation(characterId: number, kind: HoldingKind): Promise<HoldingResult> {
  const { corporationID } = await loadAffiliation(characterId);
  if (corporationID < FIRST_PLAYER_CORPORATION) throw new HoldingError('npcCorporation');
  // 有授权却被拒绝：角色没有要求的职权
  const withRole = <T>(job: Promise<T>) =>
    job.catch((error) => {
      throw isEsiRequestError(error) && error.status === 403 ? new HoldingError('role') : error;
    });
  const owned = async (places: { locations: Map<number, number>; lost: number }) => ({
    ...(await finish(characterId, places)),
    corporationID,
  });
  if (kind === 'members') {
    const { data } = await withRole(
      esiAuthedGet<EsiGet<'/corporations/{corporation_id}/membertracking'>>(
        `/corporations/${corporationID}/membertracking/`,
        request(characterId, kind),
      ),
    );
    return owned(countBy(data, (row) => row.location_id));
  }
  let hit = corporationRows.get(corporationID);
  if (!hit || Date.now() - hit.at >= HOLDING_MIN_REFRESH_MS[kind]) {
    const rows = esiAuthedPages<CorporationAssetRow>(
      `/corporations/${corporationID}/assets/`,
      request(characterId, kind),
      (row) => row.item_id,
    );
    hit = { at: Date.now(), rows };
    corporationRows.set(corporationID, hit);
    rows.catch(() => corporationRows.delete(corporationID));
  }
  const wanted = corporationAsset[kind as keyof typeof corporationAsset];
  return owned(assetLocations(await withRole(hit.rows), undefined, wanted));
}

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
    case 'assets':
      return finish(characterId, assetLocations(await loadAssetRows(characterId)));
    case 'assetValue': {
      const [rows, prices] = await Promise.all([loadAssetRows(characterId), loadMarketPrices()]);
      // 价格表里没有的（蓝图拷贝等）按 0 算；估值只是量级参考
      const value = (row: AssetLike) => {
        const asset = row as AssetRow;
        return Math.round(asset.quantity * (prices.get(asset.type_id) ?? 0));
      };
      return finish(characterId, { ...assetLocations(rows, value), lost: 0 });
    }
    case 'orders': {
      const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/orders'>>(
        `${base}/orders/`,
        request(characterId, kind),
      );
      return finish(
        characterId,
        countBy(data, (row) => row.location_id),
      );
    }
    case 'jobs': {
      const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/industry/jobs'>>(
        `${base}/industry/jobs/`,
        request(characterId, kind),
      );
      // 只算还在做的：完成、取消的不算“现在放在那里”
      const active = data.filter((job) => job.status === 'active' || job.status === 'paused');
      return finish(
        characterId,
        countBy(active, (job) => job.station_id ?? job.facility_id),
      );
    }
    case 'planets': {
      const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/planets'>>(
        `${base}/planets/`,
        request(characterId, kind),
      );
      return finish(
        characterId,
        countBy(data, (row) => row.solar_system_id),
      );
    }
    case 'clones': {
      const { data } = await esiAuthedGet<EsiGet<'/characters/{character_id}/clones'>>(
        `${base}/clones/`,
        request(characterId, kind),
      );
      const places = [...(data.home_location ? [data.home_location] : []), ...data.jump_clones];
      return finish(
        characterId,
        countBy(places, (place) => place.location_id),
      );
    }
    case 'contracts': {
      const rows = await esiAuthedPages<EsiGet<'/characters/{character_id}/contracts'>[number]>(
        `${base}/contracts/`,
        request(characterId, kind),
        (row) => row.contract_id,
      );
      const open = rows.filter((c) => c.status === 'outstanding' || c.status === 'in_progress');
      return finish(
        characterId,
        countBy(open, (c) => c.start_location_id),
      );
    }
    case 'cargoIllegality': {
      const [ship, rows, systems, { contraband }] = await Promise.all([
        getCurrentShip(characterId),
        loadAssetRows(characterId),
        loadSystems(),
        loadCharacterIndex(),
      ]);
      return direct(illegalCargo(systems, cargoTypes(rows, ship.ship_item_id), contraband));
    }
    case 'scanRange': {
      const [here, skill, systems] = await Promise.all([
        getCharacterLocation(characterId),
        loadSkills(characterId),
        loadSystems(),
      ]);
      return direct(scanRange(systems, here.solar_system_id, skill(REMOTE_SENSING)));
    }
    case 'agents': {
      const [standings, skill, index] = await Promise.all([
        loadStandings(characterId),
        loadSkills(characterId),
        loadCharacterIndex(),
      ]);
      const known = new Map(standings.map((row) => [row.from_id, row.standing]));
      return direct(availableAgents(index, known, skill));
    }
    case 'fleet':
      return loadFleet(characterId);
    case 'standings':
      return loadStandingSystems(characterId);
    default:
      return loadCorporation(characterId, kind);
  }
}
