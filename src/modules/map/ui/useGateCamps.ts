import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import type { RouteAvoid } from '@/shared/route/routeAvoid';
import {
  atLeast,
  campAvoid,
  campsAsOf,
  campsBehind,
  campsPartialSince,
  campsWithin,
  loadCampSettings,
  loadGateCamps,
  sameGates,
  saveCampSettings,
  type GateCamps,
} from '../domain/camps';

/** 后端每分钟算一次 */
const REFRESH_MS = 60_000;
const seconds = () => Math.floor(Date.now() / 1000);

/**
 * 堵门数据：每分钟取一次；页面在后台时不取。
 * 取失败时先用手上的，超出时间范围的照样会消失。`remember` 为 false 时，路线避开的选择从不避开开始，也不存。
 */
export function useGateCamps(remember = true) {
  const saved = loadCampSettings();
  const settings = reactive({ ...saved, avoid: remember ? saved.avoid : [] });
  watch(settings, (value) => saveCampSettings(remember ? value : { ...value, avoid: saved.avoid }));

  const data = shallowRef<GateCamps>();
  const failed = ref(false);
  const now = ref(seconds());
  let busy = false;
  const refresh = async () => {
    now.value = seconds();
    if (busy || document.hidden) return;
    busy = true;
    try {
      data.value = await loadGateCamps();
      failed.value = false;
    } catch {
      failed.value = true;
    } finally {
      busy = false;
      now.value = seconds();
    }
  };
  void refresh();
  const timer = setInterval(() => void refresh(), REFRESH_MS);
  const shown = () => !document.hidden && void refresh();
  document.addEventListener('visibilitychange', shown);
  onScopeDispose(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', shown);
  });

  const all = computed(() => data.value?.camps ?? []);
  const camps = computed(() => campsWithin(all.value, now.value, settings.range, settings.heat));
  const routeRange = computed(() => settings.avoidRange ?? settings.range);
  const routeCamps = computed(() => campsWithin(all.value, now.value, routeRange.value));
  /** 其中热度到了要避开的那一档的 */
  const hotCamps = computed(() =>
    routeCamps.value.filter((camp) => atLeast(camp.heat, settings.avoidHeat)),
  );
  // 每分钟都会取到新的列表；要避开的星门没变时不换，路线就不用重算
  const avoid = computed<RouteAvoid>((previous) => {
    const next = campAvoid(hotCamps.value, new Set(settings.avoid));
    return previous && sameGates(previous, next) ? previous : next;
  });
  return {
    settings,
    /** 图上和列表里的 */
    camps,
    /** 路线用的时间范围里的 */
    routeCamps,
    routeRange,
    avoid,
    now,
    /** 数据截止到几分钟前 */
    age: computed(() => {
      const at = data.value && campsAsOf(data.value);
      return at ? Math.max(0, Math.floor((now.value - at) / 60)) : undefined;
    }),
    partialSince: computed(
      () => data.value && campsPartialSince(data.value, now.value, settings.range),
    ),
    /** 没有取到过数据 */
    missing: computed(() => failed.value && !data.value),
    /** 手上的数据旧了 */
    behind: computed(() => !!data.value && campsBehind(data.value, now.value)),
    ready: computed(() => !!data.value),
    refresh,
  };
}
export type GateCampsState = ReturnType<typeof useGateCamps>;
