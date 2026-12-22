<template>
  <span class="crumb-icon" aria-hidden="true" :style="{ width: `${size}px`, height: `${size}px` }">
    <img v-if="url" :src="url" alt="" :width="size" :height="size" loading="lazy" @error="onError" />
    <n-icon v-else :size="Math.round(size * 0.875)"><Package /></n-icon>
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Package } from '@vicons/tabler';
import { getImageUrl } from '@/core/images';
import { pickUiIcon } from '@/core/sde/uiIcon';

/** 面包屑里的小图标：本地界面图标 → 代表物品图标 → 通用图标，逐级回退 */
const props = withDefaults(defineProps<{ iconId?: number; iconTypeId?: number; size?: number }>(), {
  size: 16,
});

const localFailed = ref(false);
const failed = ref(false);
watch(
  () => [props.iconId, props.iconTypeId],
  () => {
    localFailed.value = false;
    failed.value = false;
  },
);

const url = computed(() => {
  if (failed.value) return undefined;
  const source = pickUiIcon(props.iconId, props.iconTypeId);
  if (source.kind === 'local' && !localFailed.value) return source.url;
  const typeId = source.kind === 'type' ? source.typeId : props.iconTypeId;
  return typeId
    ? getImageUrl({ id: typeId, category: 'types', variation: 'icon', size: props.size > 32 ? 64 : 32 })
    : undefined;
});

const onError = () => {
  if (!localFailed.value && pickUiIcon(props.iconId, props.iconTypeId).kind === 'local') {
    localFailed.value = true;
  } else {
    failed.value = true;
  }
};
</script>

<style scoped>
.crumb-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  color: var(--accent);
}

.crumb-icon img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
