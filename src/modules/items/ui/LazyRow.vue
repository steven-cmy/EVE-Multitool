<script lang="ts">
type Watcher = (visible: boolean) => void;

const watchers = new Map<Element, Watcher>();
let observer: IntersectionObserver | undefined;

/** 所有行共用一个观察器：长列表有几千行 */
const watchVisibility = (element: Element, watcher: Watcher): (() => void) => {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        watchers.get(entry.target)?.(entry.isIntersecting);
      }
    },
    { rootMargin: '600px 0px' },
  );
  watchers.set(element, watcher);
  observer.observe(element);
  return () => {
    watchers.delete(element);
    observer?.unobserve(element);
  };
};

/** 停留这么久才加载，快速滚过的行不发请求 */
export const LAZY_ROW_DELAY_MS = 150;
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * 长列表的一行：滚到附近才渲染内容（内容通常自己请求数据），渲染后一直保留。
 * 行本身始终在页面里，所以列表不用分页，滚动条长度也基本稳定。
 */
const root = ref<HTMLElement>();
const shown = ref(typeof IntersectionObserver === 'undefined');
let stop: (() => void) | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

const finish = () => {
  clearTimeout(timer);
  stop?.();
  stop = undefined;
};

onMounted(() => {
  if (shown.value || !root.value) {
    return;
  }
  stop = watchVisibility(root.value, (visible) => {
    clearTimeout(timer);
    if (visible) {
      timer = setTimeout(() => {
        shown.value = true;
        finish();
      }, LAZY_ROW_DELAY_MS);
    }
  });
});

onBeforeUnmount(finish);
</script>

<template>
  <div ref="root" class="lazy-row">
    <slot v-if="shown" />
    <div v-else class="lazy-row-placeholder" aria-hidden="true"></div>
  </div>
</template>

<style scoped>
.lazy-row {
  border-bottom: 1px solid var(--line-soft);
}

.lazy-row:last-child {
  border-bottom: none;
}

/* 分隔线画在外层：内层行总是各自容器里的最后一个 */
.lazy-row :deep(.data-row),
.lazy-row :deep(.data-row-skeleton) {
  border-bottom: none;
}

.lazy-row-placeholder {
  height: 60px;
}
</style>
