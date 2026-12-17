<script setup lang="ts">
/** 按舰体均价估的 ISK 旁边的小标记；`total` 用在合计上（其中一部分是估的） */
defineProps<{ total?: boolean }>();
</script>

<template>
  <span class="br-estimate" :title="$t('br.value.estimateHint')">{{
    $t(total ? 'br.value.includesEstimate' : 'br.value.estimate')
  }}</span>
</template>

<style scoped>
.br-estimate {
  margin-left: 0.3em;
  padding: 0 0.3em;
  border: 1px solid currentColor;
  border-radius: 3px;
  color: var(--muted);
  font-size: 0.75em;
  font-weight: 400;
  white-space: nowrap;
  cursor: help;
}
</style>
