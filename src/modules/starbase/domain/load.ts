import { buildStarbaseData, type StarbaseData, type StarbasesFile } from './data';

let data: Promise<StarbaseData> | undefined;

/** 第一次用到时下载，之后常驻内存；失败不缓存，下次再试 */
export const loadStarbaseData = (): Promise<StarbaseData> => {
  // 注意用 BASE_URL：GitHub Pages 部署在子路径下
  data ??= fetch(`${import.meta.env.BASE_URL}sde/starbases.json`)
    .then((response) => {
      if (!response.ok) throw new Error('SDE starbases index missing, run npm run sde:index');
      return response.json() as Promise<StarbasesFile>;
    })
    .then(buildStarbaseData)
    .catch((error) => {
      data = undefined;
      throw error;
    });
  return data;
};
