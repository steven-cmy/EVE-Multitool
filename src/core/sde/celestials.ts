import { resolveStationNames } from '@/core/esi/names';
import { getSdeRecord } from './queries';
import type { SdeSolarSystem } from './types';

/**
 * 星系内天体（恒星、行星、卫星、小行星带、星门）与 NPC 空间站的英文名，用来把 zKill 给出的"最近天体"显示成人话。
 *
 * SDE 里多数天体没有名称，按 CCP 的规则由星系名和序号拼出来；少数有专名的带 `uniqueName`：
 * https://developers.eveonline.com/docs/guides/staticdata/#celestial-names
 * 恒星、行星、星门从星系记录里认；剩下的天体 ID 是卫星或小行星带，先查卫星表再查小行星带表。
 * 空间站名里有军团和业务名，仍走 `POST /universe/names`（批量，见 `resolveStationNames`）。
 * 结果只放内存：同一页面里每个天体最多查一次。
 */

const ROMAN: [number, string][] = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** 行星序号的罗马数字（目前最大 18） */
export const toRoman = (value: number): string => {
  let rest = value;
  let out = '';
  for (const [step, letters] of ROMAN) {
    for (; rest >= step; rest -= step) out += letters;
  }
  return out;
};

/** ID 范围见 https://developers.eveonline.com/docs/guides/id-ranges/ */
const isCelestial = (id: number): boolean => id >= 40_000_000 && id < 50_000_000;
const isStationID = (id: number): boolean => id >= 60_000_000 && id < 64_000_000;

const names = new Map<number, string>();
/** SDE 里确实没有的 ID，不再查 */
const unknown = new Set<number>();

const planetName = async (system: SdeSolarSystem, id: number): Promise<string | undefined> => {
  const planet = await getSdeRecord('mapPlanets', id);
  return planet && (planet.uniqueName?.en ?? `${system.name.en} ${toRoman(planet.celestialIndex)}`);
};

const celestialName = async (system: SdeSolarSystem, id: number): Promise<string | undefined> => {
  if (id === system.starID) return `${system.name.en} - Star`;
  if (system.planetIDs?.includes(id)) return planetName(system, id);
  if (system.stargateIDs?.includes(id)) {
    const gate = await getSdeRecord('mapStargates', id);
    const target = gate && (await getSdeRecord('mapSolarSystems', gate.destination.solarSystemID));
    return target && `Stargate (${target.name.en})`;
  }
  if (!isCelestial(id)) return undefined;
  const moon = await getSdeRecord('mapMoons', id);
  const body = moon ?? (await getSdeRecord('mapAsteroidBelts', id));
  if (!body || body.solarSystemID !== system.solarSystemID) return undefined;
  if (body.uniqueName?.en) return body.uniqueName.en;
  const orbit = await planetName(system, body.orbitID);
  return orbit && `${orbit} - ${moon ? 'Moon' : 'Asteroid Belt'} ${body.orbitIndex}`;
};

/**
 * 解析某星系里一批天体/空间站的名称。认不出的 ID（玩家建筑、别的星系的天体）没有条目；
 * 网络出错时这次不记失败，下次再试。
 */
export async function resolveCelestialNames(
  systemID: number,
  ids: Iterable<number>,
): Promise<Map<number, string>> {
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const missing = wanted.filter((id) => !names.has(id) && !unknown.has(id));
  const bodies = missing.filter((id) => !isStationID(id));
  try {
    const system = bodies.length ? await getSdeRecord('mapSolarSystems', systemID) : undefined;
    await Promise.all([
      ...bodies.map(async (id) => {
        const name = system && (await celestialName(system, id));
        if (name) names.set(id, name);
        else unknown.add(id);
      }),
      resolveStationNames(missing.filter(isStationID)).then((found) => {
        for (const [id, name] of found) names.set(id, name);
      }),
    ]);
  } catch (error) {
    console.warn('Celestial name lookup failed:', (error as Error)?.message);
  }
  return new Map(wanted.flatMap((id) => (names.has(id) ? [[id, names.get(id)!] as const] : [])));
}

/** 测试用 */
export const resetCelestialCaches = (): void => {
  names.clear();
  unknown.clear();
};
