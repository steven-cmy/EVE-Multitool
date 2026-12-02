import { buildSystemPlanetIndex, type SystemPlanetIndex, type SystemPlanetRow } from '@/tools/pi/systems';

/**
 * 星系行星数量索引（public/sde/system-planets.json，由 `npm run sde:index` 用 SDE 的 mapPlanets 生成，约 300 KB；
 * mapPlanets 整表 46MB，前端不能直接下载）。第一次用到时下载一次，之后常驻内存；失败不缓存，下次再试。
 */
interface SystemPlanetsFile {
  release: string;
  generatedAt: string;
  systems: SystemPlanetRow[];
}

let index: Promise<SystemPlanetIndex> | null = null;

export const loadSystemPlanets = (): Promise<SystemPlanetIndex> => {
  if (!index) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/system-planets.json`;
    index = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE system planets index missing, run npm run sde:index');
        }
        return response.json() as Promise<SystemPlanetsFile>;
      })
      .then((file) => buildSystemPlanetIndex(file.systems))
      .catch((error) => {
        index = null;
        throw error;
      });
  }
  return index;
};
