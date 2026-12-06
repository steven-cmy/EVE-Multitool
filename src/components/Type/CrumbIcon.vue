<template>
  <span class="crumb-icon" aria-hidden="true">
    <img v-if="url" :src="url" alt="" width="16" height="16" loading="lazy" @error="onError" />
    <n-icon v-else size="14"><Package /></n-icon>
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Package } from '@vicons/tabler';
import { getImageUrl } from '@/api/eis';
import { pickUiIcon } from '@/api/sde/uiIcon';

/** 面包屑里的小图标：本地界面图标 → 代表物品图标 → 通用图标，逐级回退 */
const props = defineProps<{
  iconId?: number;
  iconTypeId?: number;
  /** 势力对应的公司：没有本地界面图标时用官方图片服务里它的徽标，再不行才用代表物品 */
  corporationId?: number;
}>();

const localFailed = ref(false);
const corpFailed = ref(false);
const failed = ref(false);
watch(
  () => [props.iconId, props.iconTypeId, props.corporationId],
  () => {
    localFailed.value = false;
    corpFailed.value = false;
    failed.value = false;
  },
);

const url = computed(() => {
  if (failed.value) return undefined;
  const source = pickUiIcon(props.iconId, props.iconTypeId);
  if (source.kind === 'local' && !localFailed.value) return source.url;
  if (props.corporationId && !corpFailed.value) {
    return getImageUrl({ id: props.corporationId, category: 'corporations', variation: 'logo', size: 32 });
  }
  const typeId = source.kind === 'type' ? source.typeId : props.iconTypeId;
  return typeId
    ? getImageUrl({ id: typeId, category: 'types', variation: 'icon', size: 32 })
    : undefined;
});

const onError = () => {
  if (!localFailed.value && pickUiIcon(props.iconId, props.iconTypeId).kind === 'local') {
    localFailed.value = true;
  } else if (props.corporationId && !corpFailed.value) {
    corpFailed.value = true;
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
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--accent);
}

.crumb-icon img {
  display: block;
  width: 16px;
  height: 16px;
}
</style>
