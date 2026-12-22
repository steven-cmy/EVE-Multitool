import { ESI_BASE } from './constants';
import { esiFetch } from './rateLimit';
import { resolveStationNames } from './names';

/**
 * 星系内天体（恒星、行星、卫星、小行星带、星门）与 NPC 空间站的名称，用来把 zKill 给出的"最近天体"显示成人话。
 *
 * ESI 没有按 ID 批量取天体名的接口，天体 ID 又都在同一段数字里，没法只看 ID 判断是行星还是卫星。
 * 所以先用 `GET /universe/systems/{id}/`（每个星系一次）得到这个星系里每个天体的种类，
 * 再对用到的天体各发一次对应类型的 `GET /universe/{planets,moons,...}/{id}/`，不会因为猜错类型而白白产生 404。
 * 结果只放内存：一个星系的天体名不会变，同一页面里每个天体最多请求一次。
 */

export type CelestialKind = 'star' | 'planet' | 'moon' | 'belt' | 'gate' | 'station';

/** 天体、星系、空间站接口在 2026-11-19 起的规范里已移除（只有 `/latest` 旧路径还能用），没有生成的类型可用 */
export interface EsiSystemBody {
  star_id?: number;
  planets?: { planet_id: number; moons?: number[]; asteroid_belts?: number[] }[];
  stargates?: number[];
  stations?: number[];
}

/** 把 ESI 的星系响应整理成 天体 ID → 种类 */
export function classifyCelestials(system: EsiSystemBody): Map<number, CelestialKind> {
  const kinds = new Map<number, CelestialKind>();
  if (system.star_id) kinds.set(system.star_id, 'star');
  for (const planet of system.planets ?? []) {
    kinds.set(planet.planet_id, 'planet');
    for (const id of planet.moons ?? []) kinds.set(id, 'moon');
    for (const id of planet.asteroid_belts ?? []) kinds.set(id, 'belt');
  }
  for (const id of system.stargates ?? []) kinds.set(id, 'gate');
  for (const id of system.stations ?? []) kinds.set(id, 'station');
  return kinds;
}

const PATH: Record<Exclude<CelestialKind, 'station'>, string> = {
  star: 'stars',
  planet: 'planets',
  moon: 'moons',
  belt: 'asteroid_belts',
  gate: 'stargates',
};

const systems = new Map<number, Promise<Map<number, CelestialKind>>>();
const names = new Map<number, string>();
const failed = new Set<number>();

const getJson = async <T>(path: string): Promise<T | undefined> => {
  const response = await esiFetch(`${ESI_BASE}${path}`);
  return response.ok ? ((await response.json()) as T) : undefined;
};

const kindsOf = (systemID: number): Promise<Map<number, CelestialKind>> => {
  let known = systems.get(systemID);
  if (!known) {
    known = getJson<EsiSystemBody>(`/universe/systems/${systemID}/`)
      .then((body) => classifyCelestials(body ?? {}))
      .catch((error) => {
        systems.delete(systemID);
        throw error;
      });
    systems.set(systemID, known);
  }
  return known;
};

/**
 * 解析某星系里一批天体/空间站的名称。认不出的 ID（玩家建筑、别的星系的天体）没有条目；
 * 网络或限流出错时这次不记失败，下次再试。
 */
export async function resolveCelestialNames(
  systemID: number,
  ids: Iterable<number>,
): Promise<Map<number, string>> {
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const missing = wanted.filter((id) => !names.has(id) && !failed.has(id));
  if (missing.length) {
    try {
      const kinds = await kindsOf(systemID);
      const stations: number[] = [];
      await Promise.all(
        missing.map(async (id) => {
          const kind = kinds.get(id);
          if (!kind) {
            failed.add(id);
          } else if (kind === 'station') {
            stations.push(id);
          } else {
            const body = await getJson<{ name?: string }>(`/universe/${PATH[kind]}/${id}/`);
            if (body?.name) names.set(id, body.name);
            else failed.add(id);
          }
        }),
      );
      for (const [id, name] of await resolveStationNames(stations)) names.set(id, name);
    } catch (error) {
      console.warn('Celestial name lookup failed:', (error as Error)?.message);
    }
  }
  return new Map(wanted.flatMap((id) => (names.has(id) ? [[id, names.get(id)!] as const] : [])));
}

/** 测试用 */
export const resetCelestialCaches = (): void => {
  systems.clear();
  names.clear();
  failed.clear();
};
