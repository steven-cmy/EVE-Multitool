<template>
  <div class="history-strip">
    <button type="button" class="history-title" @click="emit('open')">
      {{ t('fitting.window.history') }}
    </button>
    <button
      type="button"
      class="history-step"
      :disabled="!canUndo"
      v-tip="t('fitting.window.undo')"
      :aria-label="t('fitting.window.undo')"
      @click="emit('undo')"
    >
      ◀
    </button>
    <div ref="track" class="history-track">
      <button
        v-for="(entry, at) in entries"
        :key="at"
        type="button"
        class="history-bar"
        :class="{ 'is-current': at === index, 'is-snapshot': entry.snapshot }"
        :aria-current="at === index ? 'step' : undefined"
        v-tip="tipOf(entry)"
        @click="emit('jump', at)"
      ></button>
    </div>
    <button
      type="button"
      class="history-step"
      :disabled="!canRedo"
      v-tip="t('fitting.window.redo')"
      :aria-label="t('fitting.window.redo')"
      @click="emit('redo')"
    >
      ▶
    </button>
    <button
      v-if="entries[index]?.snapshot"
      type="button"
      class="history-snapshot"
      v-tip="t('fitting.window.snapshotRemoveHint')"
      @click="emit('unsnapshot', index)"
    >
      {{ t('fitting.window.snapshotRemove') }}
    </button>
    <button v-else type="button" class="history-snapshot" @click="emit('snapshot')">
      {{ t('fitting.window.snapshot') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { vTip } from '@/shared/ui/tip';
import type { FitHistoryEntry } from '@/modules/fitting/ui/useFitHistory';

/** 模拟历史条：一个状态一根竖条，左边早、右边新，和两侧箭头的方向一致 */
const props = defineProps<{
  entries: FitHistoryEntry[];
  index: number;
  canUndo: boolean;
  canRedo: boolean;
  tipOf: (entry: FitHistoryEntry) => string;
}>();
const emit = defineEmits<{
  open: [];
  undo: [];
  redo: [];
  jump: [index: number];
  snapshot: [];
  unsnapshot: [index: number];
}>();
const { t } = useI18n();

const track = ref<HTMLElement>();
/** 竖条放不下时，让现在这一根留在看得见的地方；只滚动历史条，不带动页面 */
const reveal = async () => {
  await nextTick();
  const bar = track.value?.children[props.index] as HTMLElement | undefined;
  if (track.value && bar) {
    track.value.scrollLeft = bar.offsetLeft - track.value.clientWidth / 2;
  }
};
watch(() => [props.index, props.entries.length], reveal);
onMounted(reveal);
</script>

<style scoped>
.history-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: auto;
}

.history-title,
.history-step {
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-md);
  white-space: nowrap;
  cursor: pointer;
}

.history-step {
  color: var(--muted);
}

.history-step:disabled {
  opacity: 0.4;
  cursor: default;
}

.history-track {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  height: 26px;
  overflow-x: auto;
  border: 1px solid var(--line-strong);
  background: var(--panel-inset);
  scrollbar-width: none;
}

/* 可点的范围比画出来的竖条宽一点 */
.history-bar {
  flex: 0 0 8px;
  padding: 3px 2px;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.history-bar::before {
  display: block;
  height: 100%;
  background: var(--line-strong);
  content: '';
}

.history-bar:hover::before,
.history-bar:focus-visible::before {
  background: var(--text-soft);
}

.history-bar.is-snapshot::before {
  background: var(--ok);
}

.history-bar.is-current {
  padding: 0 2px;
}

.history-bar.is-current::before {
  background: var(--fw-amber);
}

/* 正停在快照上：两种颜色都看得到 */
.history-bar.is-current.is-snapshot::before {
  border-top: 8px solid var(--ok);
}

.history-snapshot {
  padding: 3px 8px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: var(--t-sm);
  white-space: nowrap;
  cursor: pointer;
}

.history-snapshot:hover {
  border-color: var(--ok);
  color: var(--ok);
}
</style>
