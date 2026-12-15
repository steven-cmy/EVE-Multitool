import type { SdeRigEntry, SdeRigsIndex } from './types';

let rigsIndex: Promise<Map<number, SdeRigEntry>> | null = null;

/** 全部制造改装件的目录（public/sde/rigs.json，构建时生成）；整表只加载一次 */
export const loadManufacturingRigIndex = (): Promise<Map<number, SdeRigEntry>> => {
  if (!rigsIndex) {
    // 注意用 BASE_URL：GitHub Pages 部署在子路径下
    const url = `${import.meta.env.BASE_URL}sde/rigs.json`;
    rigsIndex = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE rigs index missing, run npm run sde:index');
        }
        return response.json() as Promise<SdeRigsIndex>;
      })
      .then((index) => new Map(index.rigs.map((rig) => [rig.typeID, rig])))
      .catch((error) => {
        rigsIndex = null;
        throw error;
      });
  }
  return rigsIndex;
};
