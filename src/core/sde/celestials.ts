import { getSdeRecord } from './queries';
import {
  CELESTIAL_WORDS,
  isNpcStation,
  loadStationNames,
  SDE_LANGS,
  stationNames,
  toRoman,
} from './npcNames';
import type { Localized, SdeSolarSystem } from './types';

/**
 * 星系内天体（恒星、行星、卫星、小行星带、星门）与 NPC 空间站的名称，用来把 zKill 给出的"最近天体"显示成人话。
 *
 * SDE 里多数天体没有名称，按 CCP 的规则由星系名和序号拼出来；少数有专名的带 `uniqueName`：
 * https://developers.eveonline.com/docs/guides/staticdata/#celestial-names
 * 恒星、行星、星门从星系记录里认；剩下的天体 ID 是卫星或小行星带，先查卫星表再查小行星带表。
 * 空间站名里有军团和业务名，从 npc-names.json 取（见 npcNames.ts）。
 * 结果只放内存：同一页面里每个天体最多查一次。
 */

/** ID 范围见 https://developers.eveonline.com/docs/guides/id-ranges/ */
const isCelestial = (id: number): boolean => id >= 40_000_000 && id < 50_000_000;

/** 名称按语言存，界面用 `pickLocale` 取 */
const names = new Map<number, Localized>();
/** SDE 里确实没有的 ID，不再查 */
const unknown = new Set<number>();

/** 逐个语言拼名称 */
const inEach = (build: (text: (names: Localized) => string) => string): Localized =>
  Object.fromEntries(
    SDE_LANGS.map((lang) => [lang, build((text) => text[lang] ?? text.en ?? '')]),
  );

const planetName = async (system: SdeSolarSystem, id: number): Promise<Localized | undefined> => {
  const planet = await getSdeRecord('mapPlanets', id);
  return (
    planet &&
    (planet.uniqueName ??
      inEach((text) => `${text(system.name)} ${toRoman(planet.celestialIndex)}`))
  );
};

const celestialName = async (
  system: SdeSolarSystem,
  id: number,
): Promise<Localized | undefined> => {
  if (id === system.starID) {
    return inEach((text) => `${text(system.name)} - ${text(CELESTIAL_WORDS.star)}`);
  }
  if (system.planetIDs?.includes(id)) return planetName(system, id);
  if (system.stargateIDs?.includes(id)) {
    const gate = await getSdeRecord('mapStargates', id);
    const target = gate && (await getSdeRecord('mapSolarSystems', gate.destination.solarSystemID));
    return target && inEach((text) => `${text(CELESTIAL_WORDS.gate)} (${text(target.name)})`);
  }
  if (!isCelestial(id)) return undefined;
  const moon = await getSdeRecord('mapMoons', id);
  const body = moon ?? (await getSdeRecord('mapAsteroidBelts', id));
  if (!body || body.solarSystemID !== system.solarSystemID) return undefined;
  if (body.uniqueName) return body.uniqueName;
  const orbit = await planetName(system, body.orbitID);
  const word = moon ? CELESTIAL_WORDS.moon : CELESTIAL_WORDS.belt;
  return orbit && inEach((text) => `${text(orbit)} - ${text(word)} ${body.orbitIndex}`);
};

/**
 * 解析某星系里一批天体/空间站的名称。认不出的 ID（玩家建筑、别的星系的天体）没有条目；
 * 网络出错时这次不记失败，下次再试。
 */
export async function resolveCelestialNames(
  systemID: number,
  ids: Iterable<number>,
): Promise<Map<number, Localized>> {
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const missing = wanted.filter((id) => !names.has(id) && !unknown.has(id));
  const bodies = missing.filter((id) => !isNpcStation(id));
  try {
    const system = bodies.length ? await getSdeRecord('mapSolarSystems', systemID) : undefined;
    await Promise.all([
      ...bodies.map(async (id) => {
        const name = system && (await celestialName(system, id));
        if (name) names.set(id, name);
        else unknown.add(id);
      }),
      loadStationNames(missing.filter(isNpcStation)).then(() => {
        for (const id of missing.filter(isNpcStation)) {
          const name = stationNames(id);
          if (name) names.set(id, name);
        }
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
