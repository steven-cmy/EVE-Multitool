import { buildPositionMap, type Position } from '@/tools/market/distance';

/**
 * 星系坐标（public/sde/system-positions.json，由 `npm run sde:index` 用 SDE 的 mapSolarSystems 生成，
 * 单位 0.001 光年的整数，约 250 KB）。只在订单位置标记开启并读取位置时下载一次，之后常驻内存；
 * 失败不缓存，下次再试。
 */

interface PositionsFile {
  release: string;
  generatedAt: string;
  positions: [number, number, number, number][];
}

let positions: Promise<ReadonlyMap<number, Position>> | null = null;

export const loadSystemPositions = (): Promise<ReadonlyMap<number, Position>> => {
  if (!positions) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/system-positions.json`;
    positions = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE system positions missing, run npm run sde:index');
        }
        return response.json() as Promise<PositionsFile>;
      })
      .then((file) => buildPositionMap(file.positions))
      .catch((error) => {
        positions = null;
        throw error;
      });
  }
  return positions;
};
