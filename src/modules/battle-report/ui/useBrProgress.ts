import { onBeforeUnmount, ref, shallowRef } from 'vue';
import type { ProgressInfo } from '@/modules/battle-report/domain/progress';

/** 超过这么久还没做完才显示进度 */
const SHOW_AFTER_MS = 600;
/** 界面最快多久换一次 */
const THROTTLE_MS = 100;

/**
 * 页面上的长任务进度。取数和展开战斗可能套着进行，用计数记住还有几个没做完；
 * 没有任务在做时（后台静默刷新、行动列表取名字）报上来的进度不显示。
 */
export function useBrProgress() {
  const progress = shallowRef<ProgressInfo | null>(null);
  /** 有任务超过 600ms 还没做完 */
  const slow = ref(false);
  let depth = 0;
  let latest: ProgressInfo | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let throttle: ReturnType<typeof setTimeout> | undefined;

  const clear = () => {
    clearTimeout(showTimer);
    clearTimeout(throttle);
    showTimer = throttle = undefined;
    latest = undefined;
    progress.value = null;
    slow.value = false;
  };
  const flush = () => {
    if (!slow.value || throttle || !latest) return;
    progress.value = latest;
    latest = undefined;
    throttle = setTimeout(() => {
      throttle = undefined;
      flush();
    }, THROTTLE_MS);
  };

  const begin = () => {
    if (depth++ > 0) return;
    clear();
    showTimer = setTimeout(() => {
      slow.value = true;
      flush();
    }, SHOW_AFTER_MS);
  };
  const report = (info: ProgressInfo) => {
    if (!depth) return;
    latest = info;
    flush();
  };
  const end = () => {
    if (depth > 0 && --depth === 0) clear();
  };
  onBeforeUnmount(clear);
  return { progress, begin, report, end };
}
