import type { MapArea } from './AreaLink.vue';

/** 在星图里打开一个星系。虫洞没有二维位置（flat 为空），只在 3D 里有 */
export const starMapOf = (system: number, flat?: unknown) => ({
  name: 'map',
  query: { system, ...(flat ? {} : { view: '3d' }) },
});

/** 在星图里打开一个星域或星座；`deep`：只在 3D 里有 */
export const starMapOfArea = ({ kind, id }: MapArea, deep: boolean) => ({
  name: 'map',
  query: { [kind]: id, ...(deep ? { view: '3d' } : {}) },
});

/** 进到一个星系里面，可以选中其中一个实体 */
export const insideOf = (system: number, select?: number) => ({
  name: 'map',
  params: { inside: system },
  ...(select ? { query: { select } } : {}),
});
