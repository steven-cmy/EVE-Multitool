import { buildGateGraph, type GateGraph } from '@/tools/market/gateRoute';

/**
 * 星门连接图（public/sde/gates.json，由 `npm run sde:index` 用 SDE 的 mapStargates 生成，
 * 只有星系 ID 对，约 20 KB）。第一次用到时下载一次，之后常驻内存；失败不缓存，下次再试。
 */

interface GatesFile {
  release: string;
  generatedAt: string;
  /** 无向边：[星系 A, 星系 B] */
  edges: [number, number][];
}

let graph: Promise<GateGraph> | null = null;

export const loadGateGraph = (): Promise<GateGraph> => {
  if (!graph) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/gates.json`;
    graph = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE gate index missing, run npm run sde:index');
        }
        return response.json() as Promise<GatesFile>;
      })
      .then((file) => buildGateGraph(file.edges))
      .catch((error) => {
        graph = null;
        throw error;
      });
  }
  return graph;
};
