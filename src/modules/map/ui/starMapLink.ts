import type { LocationQuery } from 'vue-router';
import type { MapArea } from './AreaLink.vue';
import { mapMemory } from './mapMemory';

/** 每次只选中一样，换了选中的就从星系的标签看起 */
const SELECTION = ['system', 'landmark', 'constellation', 'region', 'tab'];
const lastQuery = () => mapMemory.star?.query ?? {};
const without = (query: LocationQuery) =>
  Object.fromEntries(Object.entries(query).filter(([key]) => !SELECTION.includes(key)));

/**
 * 在星图里打开一个星系；路线、2D / 3D 等和离开星图时一样，还是同一个星系时连标签也一样。
 * 虫洞没有二维位置（flat 为空），只在 3D 里有
 */
export const starMapOf = (system: number, flat?: unknown) => {
  const last = lastQuery();
  return {
    name: 'map',
    query:
      last.system === String(system)
        ? last
        : { ...without(last), system, ...(flat ? {} : { view: '3d' }) },
  };
};

/** 在星图里打开一个星域或星座；`deep`：只在 3D 里有 */
export const starMapOfArea = ({ kind, id }: MapArea, deep: boolean) => ({
  name: 'map',
  query: { ...without(lastQuery()), [kind]: id, ...(deep ? { view: '3d' } : {}) },
});
