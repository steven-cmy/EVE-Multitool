<template>
  <LoadingNote :now="now" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import LoadingNote from '@/shared/hud/LoadingNote.vue';
import type { ModelProgress } from './systemMap';

/** 系内地图左上角：正在加载什么 */
const props = defineProps<{
  /** 实体的数据还没到齐 */
  bodies: boolean;
  /** 还只能画图标的模型 */
  models?: ModelProgress;
}>();
const { t } = useI18n();

const now = computed(() => {
  if (props.bodies) return { text: t('map.local.loading'), count: '' };
  const { models } = props;
  if (!models) return undefined;
  return { text: t('map.local.loadingModels'), count: `${models.done} / ${models.total}` };
});
</script>
