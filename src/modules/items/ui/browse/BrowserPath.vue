<script setup lang="ts">
import { computed } from 'vue';
import type { PathCrumb } from './tree';

/** 面包屑：紧贴在面板标题栏下方的一条，下边一道分隔线；每一级都能点 */
const props = defineProps<{ crumbs?: PathCrumb[] }>();
const text = computed(() => props.crumbs?.map((crumb) => crumb.name).join(' / ') ?? '');
</script>

<template>
  <nav v-if="crumbs?.length" class="browser-path" :title="text" :aria-label="text">
    <template v-for="(crumb, index) in crumbs" :key="index">
      <span v-if="index" class="path-sep" aria-hidden="true">/</span>
      <router-link :to="crumb.to" class="path-link">{{ crumb.name }}</router-link>
    </template>
  </nav>
</template>

<style scoped>
.browser-path {
  flex: none;
  padding: var(--s3) var(--s7);
  overflow: hidden;
  border-bottom: 1px solid var(--line-soft);
  color: var(--muted);
  font-size: var(--t-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.path-sep {
  margin: 0 0.4em;
  color: var(--line-strong);
}

.path-link {
  color: inherit;
  text-decoration: none;
}

.path-link:hover,
.path-link:focus-visible {
  color: var(--accent);
  text-decoration: underline;
}

/* 窄屏时路径显示在展开分组树的按钮上，这里不重复 */
@media (max-width: 900px) {
  .browser-path {
    display: none;
  }
}
</style>
