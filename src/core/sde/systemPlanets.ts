/**
 * 星系行星数量索引（public/sde/system-planets.json，由 `npm run sde:index` 用 SDE 的 mapPlanets 生成，约 300 KB；
 * mapPlanets 整表 46MB，前端不能直接下载）。第一次用到时下载一次，之后常驻内存；失败不缓存，下次再试。
 * 这里只负责取原始行；按行星类型建索引是 PI 工具的事（tools/pi/systemsLoader.ts）。
 */

/** 文件里一行：[星系 id, 行星 typeID, 数量, 行星 typeID, 数量, ...] */
export type SystemPlanetRow = readonly number[];

interface SystemPlanetsFile {
  release: string;
  generatedAt: string;
  systems: SystemPlanetRow[];
}

let rows: Promise<SystemPlanetRow[]> | null = null;

export const loadSystemPlanetRows = (): Promise<SystemPlanetRow[]> => {
  if (!rows) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/system-planets.json`;
    rows = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE system planets index missing, run npm run sde:index');
        }
        return response.json() as Promise<SystemPlanetsFile>;
      })
      .then((file) => file.systems)
      .catch((error) => {
        rows = null;
        throw error;
      });
  }
  return rows;
};
