/** 高度占满下方：从元素现在的位置一直到滚动区域（没有就是窗口）的底边 */
import { onBeforeUnmount, ref, type Ref, watch } from 'vue';

const scrollerOf = (element: HTMLElement): HTMLElement | undefined => {
  for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return undefined;
};

/** `least`：下方剩得太少时至少这么高（像素），这时页面可以滚动 */
export function useFillBelow(target: Ref<HTMLElement | null>, least: number): Ref<number> {
  const height = ref(least);
  let watcher: ResizeObserver | undefined;
  const stop = () => {
    watcher?.disconnect();
    window.removeEventListener('resize', measure);
  };
  let scroller: HTMLElement | undefined;
  const measure = () => {
    const element = target.value;
    if (!element) return;
    // 按没有滚动时的位置算
    const top = element.getBoundingClientRect().top;
    const below = scroller
      ? scroller.getBoundingClientRect().bottom - (top + scroller.scrollTop)
      : window.innerHeight - (top + window.scrollY);
    height.value = Math.max(least, Math.floor(below));
  };
  watch(
    target,
    (element) => {
      stop();
      if (!element) return;
      scroller = scrollerOf(element);
      // 上面的内容（名称、标签）换行时位置会变
      watcher = new ResizeObserver(measure);
      watcher.observe(scroller ?? document.body);
      for (const part of scroller?.children ?? []) watcher.observe(part);
      window.addEventListener('resize', measure);
      measure();
    },
    { immediate: true, flush: 'post' },
  );
  onBeforeUnmount(stop);
  return height;
}
