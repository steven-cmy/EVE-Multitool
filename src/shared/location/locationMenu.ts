import { shallowRef } from 'vue';
import { isNpcStation } from '@/core/sde/npcNames';
import { isStructureId } from '@/core/esi/names';

/** 一个地点：NPC 空间站、玩家建筑，或者只知道星系 */
export interface PlaceRef {
  systemId?: number;
  /** NPC 空间站、玩家建筑或天体 */
  locationId?: number;
  name: string;
}

export interface LocationMenuRequest extends PlaceRef {
  x: number;
  y: number;
}

/** 当前打开的右键菜单；全站只有一个，由 App 里的 LocationMenu 显示 */
export const locationMenu = shallowRef<LocationMenuRequest>();

export const openLocationMenu = (request: LocationMenuRequest): void => {
  locationMenu.value = request;
};

/** 星系里面的对应实体（空间站，也可以是行星等天体）；玩家建筑不在地图里，只打开星系 */
export const placeRoute = ({ systemId, locationId }: Omit<PlaceRef, 'name'>) =>
  systemId
    ? {
        name: 'map',
        params: { inside: systemId },
        ...(locationId && !isStructureId(locationId)
          ? { query: { select: String(locationId) } }
          : {}),
      }
    : undefined;

/** 虫洞从这个 ID 开始，星图里只有 3D 才画 */
const FIRST_WORMHOLE_ID = 31_000_000;
/** 深渊等特殊空间从这个 ID 开始，星图不画 */
const FIRST_HIDDEN_ID = 32_000_000;

/** 在星图里选中这个星系；星图没有的星系返回 undefined */
export const starMapRoute = (systemId: number | undefined) =>
  systemId && systemId < FIRST_HIDDEN_ID
    ? {
        name: 'map',
        query: {
          system: String(systemId),
          ...(systemId >= FIRST_WORMHOLE_ID ? { view: '3d' } : {}),
        },
      }
    : undefined;

/** 发给游戏的目的地：优先空间站或建筑本身，建筑发不成时用 `fallback` 的星系；天体只能发星系 */
export const placeDestination = ({
  systemId,
  locationId,
}: Omit<PlaceRef, 'name'>): { target: number; fallback?: number } | undefined => {
  if (locationId && isNpcStation(locationId)) return { target: locationId };
  if (locationId && isStructureId(locationId)) return { target: locationId, fallback: systemId };
  return systemId ? { target: systemId } : undefined;
};
