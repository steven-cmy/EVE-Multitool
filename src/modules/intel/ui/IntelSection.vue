<script setup lang="ts">
import { computed } from 'vue';

/** 页面的一块：标题、内容状态、数据来源和截止时间 */
const props = defineProps<{
  title: string;
  source: string;
  /** 数据截止时间（毫秒）；还没读到时不传 */
  asOf?: number;
  loading?: boolean;
  failed?: boolean;
  insufficient?: boolean;
}>();

const time = computed(() =>
  props.asOf ? new Date(props.asOf).toISOString().slice(0, 16).replace('T', ' ') : '—',
);
</script>

<template>
  <section class="panel intel-section">
    <header class="panel-head">
      <h2>{{ title }}</h2>
      <slot name="head" />
    </header>
    <div class="panel-body">
      <n-spin v-if="loading" class="intel-state" />
      <p v-else-if="failed" class="intel-state">{{ $t('intel.loadFailed') }}</p>
      <p v-else-if="insufficient" class="intel-state">{{ $t('intel.insufficient') }}</p>
      <slot v-else />
    </div>
    <footer class="intel-source">
      {{ $t('intel.source', { source }) }} · {{ $t('intel.asOf', { time }) }}
    </footer>
  </section>
</template>

<style scoped>
.intel-section {
  display: flex;
  flex-direction: column;
}
.intel-section .panel-body {
  flex: 1;
  overflow-x: auto;
}
.intel-state {
  color: var(--muted);
}
.intel-source {
  padding: var(--s3) var(--s7);
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
