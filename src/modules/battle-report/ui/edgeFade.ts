import type { Directive } from 'vue';

interface FadeElement extends HTMLElement {
  stopFade?: () => void;
}

const update = (el: HTMLElement) => {
  el.dataset.fadeLeft = String(el.scrollLeft > 1);
  el.dataset.fadeRight = String(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
};

/** 横向滚动的容器：哪一端还有内容就在哪一端渐隐；绑定值变了（换了一场）滚回最左 */
export const vEdgeFade: Directive<FadeElement, string | number | undefined> = {
  mounted(el) {
    const refresh = () => update(el);
    el.addEventListener('scroll', refresh, { passive: true });
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(refresh);
    observer?.observe(el);
    el.stopFade = () => {
      el.removeEventListener('scroll', refresh);
      observer?.disconnect();
    };
    refresh();
  },
  updated(el, binding) {
    if (binding.value !== binding.oldValue) el.scrollLeft = 0;
    update(el);
  },
  unmounted(el) {
    el.stopFade?.();
  },
};
