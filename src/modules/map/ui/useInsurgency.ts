import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import {
  insurgencyBySystem,
  loadInsurgencies,
  tooOld,
  type Insurgencies,
} from '../domain/insurgency';

/** 后端约 10 分钟取一次新的 */
const REFRESH_MS = 5 * 60_000;
const seconds = () => Math.floor(Date.now() / 1000);

/** 海盗入侵数据：定时取；页面在后台时不取。取失败时先用手上的，太旧了就当作没有 */
export function useInsurgency() {
  const data = shallowRef<Insurgencies>();
  const failed = ref(false);
  const now = ref(seconds());
  const refresh = async () => {
    now.value = seconds();
    if (document.hidden) return;
    try {
      data.value = await loadInsurgencies();
      failed.value = false;
    } catch {
      failed.value = true;
    }
    now.value = seconds();
  };
  void refresh();
  const timer = setInterval(() => void refresh(), REFRESH_MS);
  onScopeDispose(() => clearInterval(timer));

  const usable = computed(() =>
    data.value && !tooOld(data.value, now.value) ? data.value : undefined,
  );
  return {
    /** 星系 → 腐败和镇压；没有可用的数据时为空 */
    systems: computed(() => usable.value && insurgencyBySystem(usable.value)),
    /** 数据是几分钟前的 */
    age: computed(
      () => usable.value && Math.max(0, Math.floor((now.value - usable.value.fetchedAt) / 60)),
    ),
    missing: computed(() => !usable.value && (failed.value || !!data.value)),
    refresh,
  };
}
