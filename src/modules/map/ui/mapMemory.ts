import { ref } from 'vue';
import { onBeforeRouteLeave, type LocationQuery } from 'vue-router';
import type { MapMode } from '@/shared/route/types';
import type { BodyKind } from '../domain/systemBodies';
import type { MapArea } from './AreaLink.vue';
import type { StarView } from './starMap';
import type { SystemView } from './systemMap';

/** 离开星图时的样子 */
export interface StarMemory {
  query: LocationQuery;
  mode: MapMode;
  view: StarView;
  system?: number;
  landmark?: number;
  area?: MapArea;
}
/** 离开星系内地图时的样子 */
export interface LocalMemory<Tab extends string = string> {
  system: number;
  mode: MapMode;
  view: SystemView;
  tab: Tab;
  selected?: number;
  reference?: number;
  hidden: ReadonlySet<BodyKind>;
  labels: boolean;
}

/** 两张地图互相切换时要留着的东西；只在这次打开的页面里有效 */
export const mapMemory: {
  star?: StarMemory;
  local?: LocalMemory;
  /** 右侧面板是否展开 */
  side?: boolean;
  /** 刚从另一张地图过来 */
  crossed: boolean;
} = { crossed: false };

/** 全屏；两张地图共用一个，互相切换时不退出 */
export const fullView = ref(false);

const MAPS: unknown[] = ['map', 'system-map'];
/** 离开这张地图时存下它的样子。去的不是另一张地图时退出全屏，下次打开重新开始 */
export function useMapMemory(save: () => void) {
  onBeforeRouteLeave((to) => {
    save();
    mapMemory.crossed = MAPS.includes(to.name);
    if (!mapMemory.crossed) {
      fullView.value = false;
      mapMemory.side = undefined;
    }
  });
}
