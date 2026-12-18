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
  systems: [number, number, number][];
  constellations: [number, number, Record<string, string>][];
  regions: [number, Record<string, string>, number][];
  jumpShips: [number, number][];
  jumpRangeBonus: number;
}

/** 深渊等特殊空间从这个 ID 开始，星图不画 */
const FIRST_HIDDEN_ID = 32000000;

export interface Universe {
  systems: ReadonlyMap<number, MapSystem>;
  constellations: ReadonlyMap<number, { regionID: number; name: string }>;
  regions: ReadonlyMap<number, string>;
  jumpShips: [typeID: number, baseLy: number][];
  jumpRangeBonus: number;
}

let files: Promise<[FlatFile, MapFile]> | undefined;

const loadJson = async <T>(name: string): Promise<T> => {
  const response = await fetch(`${import.meta.env.BASE_URL}sde/${name}`);
  if (!response.ok) throw new Error(`SDE ${name} missing, run npm run sde:index`);
  return (await response.json()) as T;
};

export async function loadUniverse(lang: string): Promise<Universe> {
  files ??= Promise.all([
    loadJson<FlatFile>('system-positions-2d.json'),
    loadJson<MapFile>('map-universe.json'),
  ]).catch((error) => {
    files = undefined;
    throw error;
  });
  const [[flatFile, mapFile], index, positions] = await Promise.all([
    files,
    loadSystemsIndex(),
    loadSystemPositions(),
  ]);
  const flat = new Map(flatFile.positions.map(([id, x, y]) => [id, [x, y] as const]));
  const detail = new Map(mapFile.systems.map(([id, c, f]) => [id, [c, f] as const]));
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
      position: [position[0] * unit, position[1] * unit, position[2] * unit],
      flat: point ? [point[0] * unit, point[1] * unit] : undefined,
    });
  }
  const name = (names: Record<string, string>) => pickLocale(names, lang);
  return {
    systems,
    constellations: new Map(
      mapFile.constellations.map(([id, regionID, n]) => [id, { regionID, name: name(n) }]),
    ),
    regions: new Map(mapFile.regions.map(([id, n]) => [id, name(n)])),
    jumpShips: mapFile.jumpShips,
    jumpRangeBonus: mapFile.jumpRangeBonus,
  };
}
