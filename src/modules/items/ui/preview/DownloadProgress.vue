<template>
  <div class="downloads">
    <div v-if="now" class="downloads-box" data-test="downloads">
      <div
        v-for="[key, value] in bars"
        :key="key"
        class="downloads-bar"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(value * 100)"
        :aria-label="$t(`types.preview.${key}`)"
        :title="$t(`types.preview.${key}`)"
      >
        <i :style="{ transform: `scaleX(${value})` }" />
      </div>
      <p class="downloads-text" :title="now.file">
        {{
          now.file
            ? $t('types.preview.downloading', { file: now.file })
            : $t('types.preview.preparing')
        }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import type { Batch, Progress } from './downloads';

/** 上面是当前文件的进度，下面是全部文件的 */
const props = defineProps<{
  batch: Batch;
  /** 一直开着，有文件在下载时才显示 */
  auto?: boolean;
}>();

const TICK_MS = 100;
/** 很快就好的不显示 */
const SHOW_AFTER = 2;
/** 两个文件之间的空当不算下载完 */
const IDLE_AFTER = 5;

const now = shallowRef<Progress>();
const bars = computed(
  () =>
    [
      ['currentFile', now.value?.part ?? 0],
      ['allFiles', now.value?.whole ?? 0],
    ] as const,
);

let ticks = 0;
let idle = 0;
const tick = () => {
  const next = props.batch.progress;
  idle = next.file ? 0 : idle + 1;
  if (props.auto && idle >= IDLE_AFTER) {
    // 这一批下载完了，下一批重新算
    if (ticks) props.batch.begin();
    ticks = 0;
    now.value = undefined;
    return;
  }
  if (props.auto && !ticks && !next.file) return;
  if (++ticks <= SHOW_AFTER) return;
  // 空当里留着上一个文件名
  now.value =
    next.file || idle >= IDLE_AFTER ? next : { ...next, file: now.value?.file ?? next.file };
};
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => (timer = setInterval(tick, TICK_MS)));
onBeforeUnmount(() => clearInterval(timer));
</script>

<style scoped>
.downloads {
  pointer-events: none;
}

.downloads-box {
  box-sizing: border-box;
  width: 240px;
  max-width: 100%;
  padding: var(--s2) var(--s3);
  background: rgb(11 15 22 / 0.85);
}

.downloads-bar {
  height: 4px;
  overflow: hidden;
  background: rgb(255 255 255 / 0.16);
}

.downloads-bar + .downloads-bar {
  margin-top: 3px;
}

.downloads-bar i {
  display: block;
  height: 100%;
  background: var(--accent);
  transform-origin: left;
  transition: transform 0.1s linear;
}

.downloads-box .downloads-text {
  margin: var(--s1) 0 0;
  padding: 0;
  overflow: hidden;
  font-size: var(--t-sm);
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c9d3e3;
  background: none;
}
</style>
