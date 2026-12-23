<template>
  <n-virtual-list
    class="browser-list"
    :items="rows"
    :item-size="ROW_MIN_HEIGHT"
    item-resizable
    key-field="id"
    @scroll="onScroll"
  >
    <template #default="{ item }">
      <div :key="item.id" class="browser-list-row"><slot :id="item.id" /></div>
    </template>
  </n-virtual-list>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { prefetchImages } from '@/core/images';

/**
 * 浏览器右侧的长列表（子分组、分组里的物品）：虚拟滚动，只渲染看得见的行，
 * 所以价格等数据也只为看得见的行请求。图标提前取到当前位置往后的一屏多，滚动时不逐个冒出来。
 */
const props = defineProps<{ ids: number[]; iconUrl: (id: number) => string | undefined }>();

/** 行高不固定（描述有长有短），这是最矮的一行；实际高度由虚拟列表测量 */
const ROW_MIN_HEIGHT = 72;
const PREFETCH_AHEAD = 24;

const rows = computed(() => props.ids.map((id) => ({ id })));

const prefetchFrom = (index: number) =>
  prefetchImages(props.ids.slice(index, index + PREFETCH_AHEAD).map(props.iconUrl));

watch(rows, () => prefetchFrom(0), { immediate: true });

const onScroll = (event: Event) => {
  const { scrollTop, scrollHeight, clientHeight } = event.target as HTMLElement;
  if (scrollHeight > 0) {
    prefetchFrom(Math.floor(((scrollTop + clientHeight) / scrollHeight) * props.ids.length));
  }
};
</script>

<style scoped>
.browser-list {
  height: 100%;
  overscroll-behavior: contain;
}

/* 直接放在面板里（分类、物品组页）时占满标题以下的高度 */
.panel > .browser-list {
  flex: 1;
  height: auto;
  min-height: 0;
}

.browser-list-row {
  border-bottom: 1px solid var(--line-soft);
}
</style>
