<template>
  <div
    ref="root"
    class="browser"
    :class="{ 'tree-open': open }"
    :style="{ '--browser-top': `${top}px` }"
  >
    <button type="button" class="tree-toggle" :aria-expanded="open" @click="open = !open">
      <n-icon size="16"><Sitemap /></n-icon>
      <span>{{ i18n.t('browse.title') }}</span>
      <span class="tree-toggle-path">{{ pathText }}</span>
    </button>
    <aside class="browser-side panel">
      <BrowserTree :selected-key="selectedKey" @path="crumbs = $event" />
    </aside>
    <div class="browser-main">
      <nav v-if="crumbs.length" class="browser-path" :title="pathText" :aria-label="pathText">
        <template v-for="(crumb, index) in crumbs" :key="index">
          <span v-if="index" class="path-sep" aria-hidden="true">/</span>
          <router-link :to="crumb.to" class="path-link">{{ crumb.name }}</router-link>
        </template>
      </nav>
      <slot />
    </div>
    <MarketTicker class="browser-ticker" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Sitemap } from '@vicons/tabler';
import { useBrowseStore, type BrowseMode } from '@/modules/items/store/BrowseStore';
import MarketTicker from '@/modules/items/ui/market/MarketTicker.vue';
import BrowserTree from './BrowserTree.vue';
import type { PathCrumb } from './tree';

/**
 * 物品浏览器外壳：左树右内容，最后一行是滚动价格条。整体占满顶栏以下的视口高度，
 * 左树和右侧内容各自滚动；右侧的页面负责让自己的列表在剩余高度里滚动。
 * 列表页用 `mode` 指定模式（路由为准）；物品页给出物品的市场分组 / 物品组，
 * 首次进入时优先市场模式，没有市场分组再用分类模式，之后尊重用户手动切换。
 */
const props = defineProps<{
  mode?: BrowseMode;
  marketGroupId?: number;
  groupId?: number;
  categoryId?: number;
}>();

const i18n = useI18n();
const route = useRoute();
const store = useBrowseStore();
const open = ref(false);

/** 外壳顶边到页面顶部的距离（顶栏高度随窗口宽度和字号变），高度 = 视口 - 这个距离 */
const root = ref<HTMLElement>();
const top = ref(0);
let resize: ResizeObserver | undefined;
const measure = () => {
  if (root.value) top.value = Math.round(root.value.getBoundingClientRect().top + window.scrollY);
};
onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  resize = new ResizeObserver(measure);
  resize.observe(document.body);
});
onBeforeUnmount(() => resize?.disconnect());

const crumbs = ref<PathCrumb[]>([]);
const pathText = computed(() => crumbs.value.map((crumb) => crumb.name).join(' / '));

watch(
  () => props.mode,
  (mode) => {
    // 市场页尊重设置里选的模式（面包屑和列表一致）；分类页临时用分类模式
    if (mode === 'category') store.mode = 'category';
    else if (mode === 'market') store.restoreMode();
  },
  { immediate: true },
);

watch(
  () => [props.mode, props.marketGroupId, props.groupId] as const,
  ([mode, marketGroupId, groupId]) => {
    if (mode) return;
    if (marketGroupId && store.mode !== 'market') return;
    if (!marketGroupId && groupId) store.mode = 'category';
  },
  { immediate: true },
);

const selectedKey = computed(() => {
  if (store.mode === 'market') {
    return props.marketGroupId ? `mg:${props.marketGroupId}` : undefined;
  }
  if (props.groupId) return `grp:${props.groupId}`;
  return props.categoryId ? `cat:${props.categoryId}` : undefined;
});

// 手机上选中后自动收起树
watch(() => route.fullPath, () => (open.value = false));
</script>

<style scoped>
.browser {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: var(--s4) var(--s5);
  height: calc(100vh - var(--browser-top) - var(--s4));
  height: calc(100dvh - var(--browser-top) - var(--s4));
  min-height: 420px;
}

.browser-side {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.browser-ticker {
  grid-column: 1 / -1;
}

.browser-main {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
  min-height: 0;
}

/* 右侧面板占满剩余高度，内部的列表 / 详情自己滚动 */
.browser-main > :deep(.panel) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.tree-toggle {
  display: none;
}

.path-sep {
  margin: 0 0.4em;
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

.browser-path {
  margin: 0;
  overflow: hidden;
  color: var(--muted);
  font-size: 0.85em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .browser {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: var(--s3);
  }

  .tree-toggle {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-width: 0;
    padding: var(--s3) var(--s4);
    border: 1px solid var(--line-soft);
    background: var(--panel, transparent);
    color: var(--text);
    font: inherit;
    cursor: pointer;
    white-space: nowrap;
  }

  .tree-toggle-path {
    min-width: 0;
    margin-left: var(--s2);
    overflow: hidden;
    color: var(--muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .browser-path {
    display: none;
  }

  .browser-side {
    display: none;
  }

  /* 手机上展开树时它占满内容区，选中后自动收起 */
  .browser.tree-open .browser-side {
    display: flex;
  }

  .browser.tree-open .browser-main {
    display: none;
  }
}
</style>
