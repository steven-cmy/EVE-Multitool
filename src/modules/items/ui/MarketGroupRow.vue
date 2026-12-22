<template>
  <RouterLink :to="to" class="market-group-row" :class="{ compact }">
    <span class="market-group-icon" aria-hidden="true">
      <img
        v-if="iconUrl && !failed"
        :src="iconUrl"
        alt=""
        width="32"
        height="32"
        loading="lazy"
        @error="onError"
      />
      <n-icon v-else size="20"><Package /></n-icon>
    </span>
    <span class="market-group-text">
      <span class="market-group-name">{{ name }}</span>
      <span v-if="!compact" class="market-group-desc">{{ description }}</span>
    </span>
    <span v-if="count !== undefined" class="market-group-count num">{{ count }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Package } from '@vicons/tabler';
import type { RouteLocationRaw } from 'vue-router';
import { getImageUrl } from '@/core/images';
import { pickUiIcon } from '@/core/sde/uiIcon';

const props = defineProps<{
  to: RouteLocationRaw;
  name: string;
  description?: string;
  count?: number;
  /** 紧凑行：单行、小图标、不显示描述，用于市场浏览器的多列列表 */
  compact?: boolean;
  /** SDE 的 iconID（市场分组、分类或分组）；有本地界面图标时优先用 */
  iconId?: number;
  /** 用这个物品的图标代表分组；没有本地图标、或本地图标加载失败时使用，再失败显示通用图标 */
  iconTypeId?: number;
}>();

const localFailed = ref(false);
const failed = ref(false);
watch(
  () => [props.iconId, props.iconTypeId],
  () => {
    localFailed.value = false;
    failed.value = false;
  },
);

const iconUrl = computed(() => {
  const source = pickUiIcon(props.iconId, props.iconTypeId);
  if (source.kind === 'local' && !localFailed.value) return source.url;
  const typeId = source.kind === 'type' ? source.typeId : props.iconTypeId;
  return typeId
    ? getImageUrl({ id: typeId, category: 'types', variation: 'icon', size: 32 })
    : undefined;
});

const onError = () => {
  // 本地图标坏了先退到代表物品；代表物品也坏了才显示通用图标
  if (!localFailed.value && pickUiIcon(props.iconId, props.iconTypeId).kind === 'local') {
    localFailed.value = true;
  } else {
    failed.value = true;
  }
};
</script>

<style scoped>
.market-group-row {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) var(--s4);
  border: 1px solid var(--line-soft);
  background: var(--panel-inset);
  color: var(--text);
  text-decoration: none;
}

.market-group-row:hover {
  border-color: var(--accent);
  background: var(--row-hover);
}

.market-group-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-soft);
  background: var(--panel-sub);
  color: var(--accent);
  overflow: hidden;
}

.market-group-row.compact {
  gap: var(--s3);
  padding: var(--s1) var(--s3);
}

.market-group-row.compact .market-group-icon {
  width: 24px;
  height: 24px;
}

.market-group-icon img {
  display: block;
  width: 100%;
  height: 100%;
}

.market-group-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.market-group-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.market-group-desc {
  color: var(--muted);
  font-size: var(--t-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.market-group-count {
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
