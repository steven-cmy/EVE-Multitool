<script setup lang="ts">
import { computed } from 'vue';
import { NProgress } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import type { ProgressInfo } from '@/modules/battle-report/domain/progress';

const props = defineProps<{
  info: ProgressInfo;
  /** 补全停在上限时，改说还剩多少 */
  stopped?: boolean;
  /** 补全时 zKill 响应慢、改为逐封取的那部分 */
  slow?: { done: number; total: number };
}>();
const { t, locale } = useI18n();

const percentage = computed(() => {
  const { done, total } = props.info;
  return total ? Math.min(100, (done / total) * 100) : undefined;
});

const text = computed(() => {
  const { stage, done, total, kills } = props.info;
  const num = (value: number) => value.toLocaleString(locale.value);
  const values = { done: num(done), total: num(total ?? 0), kills: num(kills ?? 0) };
  if (props.stopped) {
    return t('br.refill.stopped', { count: num(Math.max(0, (total ?? 0) - done)) });
  }
  if (stage === 'zkb' && props.slow) {
    return t('br.progress.zkbSlow', {
      done: num(props.slow.done),
      total: num(props.slow.total),
    });
  }
  const key = stage === 'window' ? (total ? 'windowOf' : kills ? 'windowMore' : 'window') : stage;
  return t(`br.progress.${key}`, values);
});
</script>

<template>
  <div class="br-progress" role="status">
    <span>{{ text }}</span>
    <n-progress
      type="line"
      :class="{ 'is-indeterminate': percentage === undefined }"
      :percentage="percentage ?? 30"
      :show-indicator="false"
      :height="4"
    />
  </div>
</template>

<style scoped>
.br-progress {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  max-width: 520px;
  color: var(--muted);
  font-size: var(--t-sm);
}
.br-progress .is-indeterminate :deep(.n-progress-graph-line-fill) {
  animation: br-slide 1.2s ease-in-out infinite;
}
@keyframes br-slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .br-progress .is-indeterminate :deep(.n-progress-graph-line-fill) {
    animation: none;
  }
}
</style>
