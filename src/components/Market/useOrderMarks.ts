import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { dockIdOf, getCharacterLocation, type CharacterLocation } from '@/api/esi/location';
import { getRoute } from '@/api/esi/route';
import { isEsiRequestError } from '@/api/esi/authed';
import { SCOPE_LOCATION } from '@/api/esi/scopes';
import type { MarketOrder } from '@/api/market/stats';
import { getSystemRow } from '@/api/sde/industry';
import { useTokenStore } from '@/stores/TokenStore';
import {
  markOrder,
  routeJumps,
  systemsNeedingRoute,
  type MarkContext,
  type OrderMark,
} from '@/tools/market/orderMarks';

/**
 * 订单标记的数据来源：角色位置（ESI，只读）+ 路线（ESI 公开接口）。
 * 开关关闭时什么都不请求。登录并授权齐全后：
 * - 位置每 `POLL_MS` 轮询一次（页面隐藏时暂停；ESI 本身缓存 5 秒，请求层还会遵守 Expires/限流）；
 * - 路线只在位置、目的地或订单变化时重新查，同样的起点终点在内存里缓存；
 * - N 跳范围的买单最多为 `MAX_ROUTE_SYSTEMS` 个不同星系查路线，其余不标记。
 */

export type MarkStatus = 'off' | 'login' | 'scope' | 'loading' | 'ready' | 'error';

export const POLL_MS = 20_000;
export const MAX_ROUTE_SYSTEMS = 30;

export interface OrderMarksInput {
  enabled: Ref<boolean>;
  /** 当前列表里的订单（已按空间站过滤） */
  orders: Ref<readonly MarketOrder[]>;
  /** 导航路径的目的地星系（所选市场所在星系）；星域模式没有就是 undefined */
  destinationSystemId: Ref<number | undefined>;
  regionOf: (systemId: number) => number | undefined;
}

export function useOrderMarks(input: OrderMarksInput) {
  const tokens = useTokenStore();

  const location = shallowRef<CharacterLocation>();
  const path = shallowRef<ReadonlySet<number>>(new Set());
  const jumps = shallowRef<ReadonlyMap<number, number>>(new Map());
  const currentRegionId = ref<number>();
  const failed = ref(false);
  const loading = ref(false);

  const character = computed(() => tokens.activeCharacter);

  const status = computed<MarkStatus>(() => {
    if (!input.enabled.value) return 'off';
    const who = character.value;
    if (!who || who.needsLogin) return 'login';
    if (!who.scopes.includes(SCOPE_LOCATION)) return 'scope';
    if (failed.value) return location.value ? 'ready' : 'error';
    return location.value ? 'ready' : 'loading';
  });

  const polling = computed(() => status.value === 'loading' || status.value === 'ready' || status.value === 'error');

  let request = 0;
  const refresh = async () => {
    const who = character.value;
    if (!input.enabled.value || !who || who.needsLogin || !who.scopes.includes(SCOPE_LOCATION)) return;
    const mine = ++request;
    loading.value = true;
    try {
      const current = await getCharacterLocation(who.id);
      if (mine !== request) return;
      location.value = current;
      failed.value = false;

      const destination = input.destinationSystemId.value;
      const wanted = systemsNeedingRoute(input.orders.value, current.solar_system_id, MAX_ROUTE_SYSTEMS);
      const [row, destinationRoute, ...others] = await Promise.all([
        getSystemRow(current.solar_system_id).catch(() => undefined),
        destination === undefined ? Promise.resolve(undefined) : getRoute(current.solar_system_id, destination),
        ...wanted.map((id) => getRoute(current.solar_system_id, id)),
      ]);
      if (mine !== request) return;
      currentRegionId.value = row?.[3];
      path.value = new Set([current.solar_system_id, ...(destinationRoute ?? [])]);
      jumps.value = new Map(
        wanted.flatMap((id, index) => {
          const route = others[index];
          return route ? [[id, routeJumps(route)] as const] : [];
        }),
      );
    } catch (error) {
      if (mine !== request) return;
      // 缺 scope / 需重新登录由 status 反映；限流和网络错误保留上一次的数据
      failed.value = !isEsiRequestError(error) || (error.kind !== 'missingScope' && error.kind !== 'unauthorized');
    } finally {
      if (mine === request) loading.value = false;
    }
  };

  const context = computed<MarkContext | undefined>(() => {
    const current = location.value;
    if (!current || status.value === 'off') return undefined;
    return {
      currentSystemId: current.solar_system_id,
      currentDockId: dockIdOf(current),
      currentRegionId: currentRegionId.value ?? input.regionOf(current.solar_system_id),
      path: path.value,
      regionOf: input.regionOf,
      jumpsTo: (systemId) => jumps.value.get(systemId),
    };
  });

  const markFor = (order: MarketOrder): OrderMark | undefined => {
    const ctx = context.value;
    return ctx ? markOrder(order, ctx) : undefined;
  };

  // 开关、角色、授权、目的地或订单变化时刷新一次
  watch(
    () =>
      [
        input.enabled.value,
        character.value?.id,
        character.value?.needsLogin,
        character.value?.scopes.join(','),
        input.destinationSystemId.value,
        input.orders.value,
      ] as const,
    ([enabled]) => {
      if (!enabled) {
        request++;
        location.value = undefined;
        path.value = new Set();
        jumps.value = new Map();
        failed.value = false;
        loading.value = false;
        return;
      }
      void refresh();
    },
    { immediate: true },
  );

  const timer = setInterval(() => {
    if (polling.value && !(typeof document !== 'undefined' && document.hidden)) void refresh();
  }, POLL_MS);
  onBeforeUnmount(() => {
    clearInterval(timer);
    request++;
  });

  return { status, markFor, location, refresh };
}
