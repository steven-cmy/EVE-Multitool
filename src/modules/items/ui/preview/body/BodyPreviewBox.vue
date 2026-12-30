<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { modelsAvailable } from '@/core/backend/models';
import { Batch } from '../downloads';
import { type BodyData, type BodyLook, loadBody } from './bodyApi';
import BodyPreview from './BodyPreview.vue';

/** 星系内地图里的天体预览：选中就开始下载，点了才打开 */
const props = defineProps<{ name: string; look: BodyLook }>();
const open = ref(false);

const batch = new Batch();
let request: AbortController | undefined;
let job: Promise<BodyData> | undefined;
/** 同一颗只下载一次；失败的不留，下次重新下载 */
const data = (): Promise<BodyData> => {
  if (job) return job;
  const current = new AbortController();
  request = current;
  batch.begin();
  const started = import('./BodyScene').then(({ draws }) =>
    loadBody(props.look, draws, current.signal),
  );
  job = started;
  started.catch(() => {
    if (job === started) job = undefined;
  });
  return started;
};
const drop = () => {
  request?.abort();
  job = undefined;
  batch.end();
};
watch(
  [() => JSON.stringify(props.look), modelsAvailable],
  ([, available]) => {
    open.value = false;
    drop();
    // 出错时打开预览会再下载一次，并写出原因
    if (available) data().catch(() => {});
  },
  { immediate: true },
);
onBeforeUnmount(drop);
</script>

<template>
  <div v-if="modelsAvailable()">
    <n-button size="tiny" :aria-expanded="open" data-test="body-open" @click="open = !open">{{
      $t('types.tabs.preview')
    }}</n-button>
    <div v-if="open" class="body-box">
      <BodyPreview :name="name" :look="look" :data="data" :batch="batch" />
    </div>
  </div>
</template>

<style scoped>
.body-box {
  height: 260px;
  margin-top: var(--s2);
}
</style>
