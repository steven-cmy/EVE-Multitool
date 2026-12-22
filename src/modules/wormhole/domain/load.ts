import { loadSystemPlanetRows } from '@/core/sde/systemPlanets';
import { buildWormholeData, type CommunityFile, type WormholeData, type WormholesFile } from './data';

let data: Promise<WormholeData> | undefined;

const loadFile = async (): Promise<WormholesFile> => {
  // 注意用 BASE_URL：GitHub Pages 部署在子路径下
  const response = await fetch(`${import.meta.env.BASE_URL}sde/wormholes.json`);
  if (!response.ok) throw new Error('SDE wormholes index missing, run npm run sde:index');
  return (await response.json()) as WormholesFile;
};

/** 第一次用到时下载并建好，之后常驻内存；失败不缓存，下次再试 */
export const loadWormholeData = (): Promise<WormholeData> => {
  data ??= Promise.all([
    loadFile(),
    import('../data/community.json').then((module) => module.default as CommunityFile),
    loadSystemPlanetRows(),
  ])
    .then(([file, community, planets]) => buildWormholeData(file, community, planets))
    .catch((error) => {
      data = undefined;
      throw error;
    });
  return data;
};
