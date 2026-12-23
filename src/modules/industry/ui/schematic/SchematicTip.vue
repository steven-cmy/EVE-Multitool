<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { ReadyKind } from '@/modules/industry/store/useJobReadiness';
import SchematicTipBody, { type TipContent } from './SchematicTipBody.vue';

defineProps<{
  tip: TipContent;
  tipStyle: Record<string, string>;
  pinned: boolean;
}>();
const emit = defineEmits<{
  enter: [];
  leave: [];
  close: [];
  appraise: [];
  refresh: [kind: ReadyKind];
}>();
const i18n = useI18n();
</script>

<template>
  <div
    class="isc-tip"
    :class="{ 'is-below': tipStyle['--caret-below'] === '1' }"
    :style="tipStyle"
    @mouseenter="emit('enter')"
    @mouseleave="emit('leave')"
  >
    <button v-if="pinned" type="button" class="isc-tip-close" :aria-label="i18n.t('industry.tip.close')" @click="emit('close')">✕</button>
    <SchematicTipBody :tip="tip" @appraise="emit('appraise')" @refresh="(kind: ReadyKind) => emit('refresh', kind)" />
  </div>
</template>

<style scoped>
.isc-tip {
  position: absolute;
  z-index: 20;
  min-width: 380px;
  max-width: 580px;
  padding: 8px 12px 10px;
  color: var(--text);
  background: var(--panel-sub);
  border: 1px solid var(--line);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6);
  pointer-events: auto;
}

.isc-tip::after {
  content: '';
  position: absolute;
  left: var(--caret-x);
  bottom: -7px;
  width: 12px;
  height: 12px;
  background: var(--panel-sub);
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  transform: rotate(45deg);
}

.isc-tip.is-below::after {
  bottom: auto;
  top: -7px;
  transform: rotate(225deg);
}

.isc-tip-close {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 1;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}

@media (max-width: 720px) {
  .isc-tip {
    display: none;
  }
}
</style>
