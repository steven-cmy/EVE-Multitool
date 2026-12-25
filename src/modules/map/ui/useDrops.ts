import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { dropsPartialSince, loadDrops, type KillDrops, type SystemDrops } from '../domain/drops';

/** 后端每 10 分钟算一次 */
const REFRESH_MS = 10 * 60_000;

/** 疑似投送的次数：路线里有跳跃时才取，之后定时更新；页面在后台时不取 */
export function useDrops(wanted: () => boolean) {
  const data = shallowRef<KillDrops>();
  const failed = ref(false);
  const now = ref(Math.floor(Date.now() / 1000));
  let fetchedAt = 0;
  let busy = false;
  const refresh = async () => {
    now.value = Math.floor(Date.now() / 1000);
    if (busy || !wanted() || document.hidden || Date.now() - fetchedAt < REFRESH_MS) return;
    busy = true;
    try {
      data.value = await loadDrops();
      fetchedAt = Date.now();
      failed.value = false;
    } catch {
      failed.value = true;
    } finally {
      busy = false;
    }
  };
  watch(wanted, () => void refresh(), { immediate: true });
  const timer = setInterval(() => void refresh(), 60_000);
  onScopeDispose(() => clearInterval(timer));

  const bySystem = computed<ReadonlyMap<number, SystemDrops>>(
    () => new Map(data.value?.systems.map((row) => [row.systemId, row])),
  );
  const partialSince = computed(() => data.value && dropsPartialSince(data.value));
  return { bySystem, failed, now, partialSince };
}
export type DropsState = ReturnType<typeof useDrops>;
