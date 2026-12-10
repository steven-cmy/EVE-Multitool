<template>
  <nav class="crumbs" :aria-label="label">
    <ol ref="list" class="crumbs-list">
      <li class="crumb-item">
        <RouterLink class="crumb crumb-root" :to="rootTo" :title="rootLabel">
          <n-icon size="14"><component :is="rootIcon" /></n-icon>
          <span class="crumb-text">{{ rootLabel }}</span>
        </RouterLink>
      </li>
      <li v-for="item in items" :key="item.key" class="crumb-item">
        <n-icon class="crumb-sep" size="12" aria-hidden="true"><ChevronRight /></n-icon>
        <RouterLink
          class="crumb"
          :class="{ 'is-warn': item.warn }"
          :to="item.to"
          :title="item.title || item.name"
        >
          <CrumbIcon :icon-id="item.iconId" :icon-type-id="item.iconTypeId" />
          <span class="crumb-text">{{ item.name }}</span>
        </RouterLink>
      </li>
    </ol>
  </nav>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch, type Component } from 'vue';
import { ChevronRight } from '@vicons/tabler';
import type { RouteLocationRaw } from 'vue-router';
import CrumbIcon from '@/shared/type/CrumbIcon.vue';

export interface CrumbItem {
  key: string | number;
  name: string;
  to: RouteLocationRaw;
  iconId?: number;
  iconTypeId?: number;
  /** 未发布条目用警告色标出 */
  warn?: boolean;
  /** 悬停提示，默认是名称（长名称被截断时能看全） */
  title?: string;
}

/**
 * 紧凑的层级路径：每一级都是链接并带游戏图标，过长时在容器内横向滚动
 * （手机上自动滚到最深一级），不换行占多行。
 */
const props = defineProps<{
  label: string;
  rootLabel: string;
  rootTo: RouteLocationRaw;
  rootIcon: Component;
  items: CrumbItem[];
}>();

const list = ref<HTMLElement>();

const scrollToEnd = async () => {
  await nextTick();
  if (list.value) list.value.scrollLeft = list.value.scrollWidth;
};

onMounted(scrollToEnd);
watch(() => props.items.map((item) => item.key).join('|'), scrollToEnd);
</script>

<style scoped>
.crumbs {
  min-width: 0;
}

.crumbs-list {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
}

.crumbs-list::-webkit-scrollbar {
  display: none;
}

.crumb-item {
  display: inline-flex;
  align-items: center;
  flex: none;
  min-width: 0;
}

.crumb {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  max-width: 18em;
  padding: 3px var(--s3);
  color: var(--muted);
  text-decoration: none;
}

.crumb:hover,
.crumb:focus-visible {
  color: var(--accent);
  background: var(--row-hover);
}

.crumb-root {
  color: var(--text-soft);
}

.crumb.is-warn {
  color: var(--warn);
}

.crumb-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb-sep {
  color: var(--line-strong);
  flex: none;
}

@media (max-width: 640px) {
  .crumb {
    max-width: 11em;
  }
}
</style>
