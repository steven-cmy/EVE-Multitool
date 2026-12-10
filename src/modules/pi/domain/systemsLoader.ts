import { loadSystemPlanetRows } from '@/core/sde/systemPlanets';
import { buildSystemPlanetIndex, type SystemPlanetIndex } from './systems';

/** 星系行星数量索引：行从 SDE 索引取一次，建好后常驻内存；失败不缓存，下次再试。 */
let index: Promise<SystemPlanetIndex> | null = null;

export const loadSystemPlanets = (): Promise<SystemPlanetIndex> => {
  if (!index) {
    index = loadSystemPlanetRows()
      .then((rows) => buildSystemPlanetIndex(rows))
      .catch((error) => {
        index = null;
        throw error;
      });
  }
  return index;
};
