<template>
  <n-virtual-list
    ref="list"
    class="browser-list"
    data-own-scroll
    :items="rows"
    :item-size="ROW_MIN_HEIGHT"
    item-resizable
    key-field="id"
    @scroll="onScroll"
  >
    <template #default="{ item }">
      <div :key="item.id" class="browser-list-row" :data-row="item.id"><slot :id="item.id" /></div>
    </template>
  </n-virtual-list>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue';
import type { VirtualListInst } from 'naive-ui';
import { prefetchImages } from '@/core/images';
import { keepOnBack } from '@/shared/back/pageMemory';

/**
 * 浏览器右侧的长列表（子分组、分组里的物品）：虚拟滚动，只渲染看得见的行，
 * 所以价格等数据也只为看得见的行请求。图标提前取到当前位置往后的一屏多，滚动时不逐个冒出来。
 */
const props = defineProps<{ ids: number[]; iconUrl: (id: number) => string | undefined }>();

/** 行高不固定（描述有长有短），这是最矮的一行；实际高度由虚拟列表测量 */
const ROW_MIN_HEIGHT = 72;
const PREFETCH_AHEAD = 24;

const rows = computed(() => props.ids.map((id) => ({ id })));

/** 行高不固定，后退回来时按行恢复，不按像素：最上面是哪一行，它被卷上去多少 */
const list = useTemplateRef<VirtualListInst & { $el: HTMLElement }>('list');
const topRow = (): { id: number; offset: number } | undefined => {
  const box = list.value?.$el;
  if (!box?.clientHeight) return undefined;
  const { top } = box.getBoundingClientRect();
  for (const row of box.querySelectorAll<HTMLElement>('[data-row]')) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > top) return { id: Number(row.dataset.row), offset: top - rect.top };
  }
  return undefined;
};
const keptRow = keepOnBack(
  `browse.row.${props.ids[0]}`,
  computed({ get: topRow, set: () => undefined }),
);
onMounted(async () => {
  const kept = keptRow();
  if (!kept || !props.ids.includes(kept.id)) return;
  await nextTick();
  list.value?.scrollTo({ key: kept.id, debounce: false });
  // 跳过去的行画出来、量好高度后，再补上卷进去的那一点
  requestAnimationFrame(() => {
    const box = list.value?.$el;
    const row = box?.querySelector(`[data-row="${kept.id}"]`);
    if (!box || !row) return;
    box.scrollTop +=
      row.getBoundingClientRect().top - box.getBoundingClientRect().top + kept.offset;
  });
});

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

/*
 * 关掉浏览器自带的滚动锚定：上面的行量出高度后虚拟列表自己会补偿滚动位置，
 * 两边一起补会把位置拉回去，往上滚时卡住。
 */
.browser-list :deep(.v-vl) {
  overflow-anchor: none;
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
