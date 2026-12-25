/** 把几份 SDE 索引拼成星图数据；页面第一次打开时下载，之后常驻内存 */
import { loadSystemsIndex, systemRowName } from '@/core/sde/industry';
import { pickLocale } from '@/core/sde/locale';
import { loadSystemPositions } from '@/core/sde/positions';
import { UNITS_PER_LIGHT_YEAR } from '@/core/sde/distance';
import type { MapSystem } from './types';

interface FlatFile {
  positions: [number, number, number][];
}

interface MapFile {
  /** [星系, 星座, NPC 势力, 恒星光谱型]；旧索引里没有光谱型 */
  systems: [number, number, number, string?][];
  constellations: [number, number, Record<string, string>][];
  regions: [number, Record<string, string>, number][];
  factions?: [number, Record<string, string>][];
  jumpShips: [number, number][];
  jumpRangeBonus: number;
  effectSuns?: [number, number][];
  starStations?: [number, number][];
  /** [星系, ...NPC 空间站]；旧索引里没有 */
  stations?: number[][];
  /** [星系, 各种服务的空间站数…]，列的顺序见 STATION_SERVICES；旧索引里没有 */
  services?: number[][];
}

/** 空间站服务，顺序和 scripts/systemServices.mjs 一致 */
export const STATION_SERVICES = [
  'cloneBay',
  'manufacturing',
  'insurance',
  'science',
  'repair',
  'militiaOffice',
  'reprocessing',
  'securityOffice',
] as const;
export type StationService = (typeof STATION_SERVICES)[number];

/** 深渊等特殊空间从这个 ID 开始，星图不画 */
const FIRST_HIDDEN_ID = 32000000;

export interface Universe {
  systems: ReadonlyMap<number, MapSystem>;
  constellations: ReadonlyMap<number, { regionID: number; name: string }>;
  regions: ReadonlyMap<number, string>;
  /** NPC 势力的名字；索引太旧时没有 */
  factions?: ReadonlyMap<number, string>;
  jumpShips: [typeID: number, baseLy: number][];
  jumpRangeBonus: number;
  /** 星系 → NPC 空间站；索引太旧时没有 */
  stations?: ReadonlyMap<number, number[]>;
  /** 星系 → 有各种服务的 NPC 空间站数，顺序同 STATION_SERVICES；索引太旧时没有 */
  services?: ReadonlyMap<number, number[]>;
}

let mapFile: Promise<MapFile> | undefined;
let files: Promise<[FlatFile, MapFile]> | undefined;

const loadJson = async <T>(name: string): Promise<T> => {
  const response = await fetch(`${import.meta.env.BASE_URL}sde/${name}`);
  if (!response.ok) throw new Error(`SDE ${name} missing, run npm run sde:index`);
  return (await response.json()) as T;
};

const loadMapFile = (): Promise<MapFile> => {
  mapFile ??= loadJson<MapFile>('map-universe.json').catch((error) => {
    mapFile = undefined;
    throw error;
  });
  return mapFile;
};

/** 星系记录里没有列出的实体：虫洞的效应恒星、直接绕恒星的空间站 */
export async function loadUnlistedBodies(
  systemID: number,
): Promise<{ sunIDs: number[]; stationIDs: number[] }> {
  const { effectSuns = [], starStations = [] } = await loadMapFile();
  const pick = (rows: [number, number][]) =>
    rows.filter(([id]) => id === systemID).map((r) => r[1]);
  return { sunIDs: pick(effectSuns), stationIDs: pick(starStations) };
}

export async function loadUniverse(lang: string): Promise<Universe> {
  files ??= Promise.all([loadJson<FlatFile>('system-positions-2d.json'), loadMapFile()]).catch(
    (error) => {
      files = undefined;
      throw error;
    },
  );
  const [[flatFile, world], index, positions] = await Promise.all([
    files,
    loadSystemsIndex(),
    loadSystemPositions(),
  ]);
  const flat = new Map(flatFile.positions.map(([id, x, y]) => [id, [x, y] as const]));
  const detail = new Map(world.systems.map(([id, ...row]) => [id, row]));
  const unit = 1 / UNITS_PER_LIGHT_YEAR;
  const systems = new Map<number, MapSystem>();
  for (const row of index.systems) {
    const id = row[0];
    const position = positions.get(id);
    if (!position || id >= FIRST_HIDDEN_ID) continue;
    const point = flat.get(id);
    systems.set(id, {
      id,
      name: systemRowName(row, lang),
      regionID: row[3],
      security: row[4],
      constellationID: detail.get(id)?.[0] ?? 0,
      factionID: detail.get(id)?.[1] ?? 0,
      star: detail.get(id)?.[2] || undefined,
      position: [position[0] * unit, position[1] * unit, position[2] * unit],
      flat: point ? [point[0] * unit, point[1] * unit] : undefined,
    });
  }
  const name = (names: Record<string, string>) => pickLocale(names, lang);
  return {
    systems,
    constellations: new Map(
      world.constellations.map(([id, regionID, n]) => [id, { regionID, name: name(n) }]),
    ),
    regions: new Map(world.regions.map(([id, n]) => [id, name(n)])),
    factions: world.factions && new Map(world.factions.map(([id, n]) => [id, name(n)])),
    jumpShips: world.jumpShips,
    jumpRangeBonus: world.jumpRangeBonus,
    services: world.services && new Map(world.services.map(([id, ...counts]) => [id!, counts])),
    stations: world.stations && new Map(world.stations.map(([id, ...ids]) => [id!, ids])),
  };
}
