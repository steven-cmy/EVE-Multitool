import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { dockIdOf, getCharacterLocation, type CharacterLocation } from '@/core/esi/location';
import { isEsiRequestError } from '@/core/esi/authed';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import type { MarketOrder } from '@/core/capabilities/prices/stats';
import { loadGateGraph } from '@/core/sde/gates';
import { loadSystemPositions } from '@/core/sde/positions';
import { getSystemRow } from '@/core/sde/industry';
import { useTokenStore } from '@/core/sso/TokenStore';
import { distanceLy, type Position } from '@/core/sde/distance';
import { jumpsFrom } from '@/core/sde/gateRoute';
import { markOrder, type MarkContext, type OrderMark } from '@/modules/market/domain/orderMarks';

/**
 * 订单标记的数据来源：角色位置（ESI，只读）+ 本地星门图和星系坐标（SDE）。
 * 开关关闭时什么都不请求。登录并授权齐全后，只在「读取」时算一次：
 * 开启开关/授权完成时，以及调用 `refresh()`（订单加载完、点刷新）时，读一次位置，
 * 再用本地 BFS 算出到各星系的跳数（判断买单的 N 跳收购范围），之后不自动更新。
 * 位置请求走 authed 层（遵守 Expires 缓存与限流）；路线不再请求 ESI。
 */

export type MarkStatus = 'off' | 'login' | 'scope' | 'loading' | 'ready' | 'error';

export interface OrderMarksInput {
  enabled: Ref<boolean>;
  regionOf: (systemId: number) => number | undefined;
}

export function useOrderMarks(input: OrderMarksInput) {
  const tokens = useTokenStore();

  const location = shallowRef<CharacterLocation>();
  const jumps = shallowRef<ReadonlyMap<number, number>>(new Map());
  const positions = shallowRef<ReadonlyMap<number, Position>>(new Map());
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

      const [row, gates, coordinates] = await Promise.all([
        getSystemRow(current.solar_system_id).catch(() => undefined),
        loadGateGraph(),
        // 坐标缺失只影响距离列，不影响标记
        loadSystemPositions().catch(() => undefined),
      ]);
      if (mine !== request) return;
      currentRegionId.value = row?.[3];
      jumps.value = jumpsFrom(gates, current.solar_system_id);
      positions.value = coordinates ?? new Map();
    } catch (error) {
      if (mine !== request) return;
      // 缺 scope / 需重新登录由 status 反映；限流、网络错误和星门数据缺失保留上一次的数据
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
      regionOf: input.regionOf,
      jumpsTo: (systemId) => jumps.value.get(systemId),
    };
  });

  const markFor = (order: MarketOrder): OrderMark | undefined => {
    const ctx = context.value;
    return ctx ? markOrder(order, ctx) : undefined;
  };

  // 开关、角色或授权变化时读取一次（订单加载完和刷新按钮由调用方调用 refresh）
  watch(
    () =>
      [
        input.enabled.value,
        character.value?.id,
        character.value?.needsLogin,
        character.value?.scopes.join(','),
      ] as const,
    ([enabled]) => {
      if (!enabled) {
        request++;
        location.value = undefined;
        jumps.value = new Map();
        positions.value = new Map();
        failed.value = false;
        loading.value = false;
        return;
      }
      void refresh();
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    request++;
  });

  /** 订单所在星系到角色当前星系的直线距离（光年）；没有位置或坐标时 undefined */
  const distanceOf = (order: MarketOrder): number | undefined => {
    const current = location.value;
    if (!current || order.system_id === undefined) return undefined;
    return distanceLy(positions.value, current.solar_system_id, order.system_id);
  };

  return { status, markFor, distanceOf, location, refresh };
}
