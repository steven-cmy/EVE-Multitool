<template>
  <div role="status">
    <p v-if="text" data-test="map-loading">
      {{ text }} <span v-if="count" class="num" aria-hidden="true">{{ count }}</span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ModelProgress } from './systemMap';

/**
 * 系内地图左上角：正在加载什么。很快就好的不显示，好了就消失。
 * 容器一直留着，读屏软件才会念后来出现的字；几个里的几个不念，免得一直重复
 */
const props = defineProps<{
  /** 实体的数据还没到齐 */
  bodies: boolean;
  /** 还只能画图标的模型 */
  models?: ModelProgress;
}>();
const { t } = useI18n();

const SHOW_AFTER_MS = 300;
/** 显示了就至少留这么久，两样接着加载时也不闪 */
const STAY_MS = 400;

const now = computed(() => {
  if (props.bodies) return { text: t('map.local.loading'), count: '' };
  const { models } = props;
  if (!models) return undefined;
  return { text: t('map.local.loadingModels'), count: `${models.done} / ${models.total}` };
});
const shown = shallowRef<{ text: string; count: string }>();
const text = computed(() => shown.value?.text);
const count = computed(() => shown.value?.count);

let timer: ReturnType<typeof setTimeout> | undefined;
let goal = false;
watch(
  now,
  (next) => {
    // 已经显示着：跟着变
    if (next && shown.value) shown.value = next;
    if (!!next === goal) return;
    goal = !!next;
    clearTimeout(timer);
    if (goal && shown.value) return;
    timer = setTimeout(() => (shown.value = now.value), goal ? SHOW_AFTER_MS : STAY_MS);
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));
</script>
