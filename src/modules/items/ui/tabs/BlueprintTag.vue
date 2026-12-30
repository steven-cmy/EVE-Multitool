<template>
  <span class="kind-tag" :title="$t(`types.blueprint.${copy ? 'copy' : 'original'}`)">{{
    copy ? 'BPC' : 'BPO'
  }}</span>
</template>

<script setup lang="ts">
/** 蓝图得到的是原版还是拷贝 */
defineProps<{ copy?: boolean }>();
</script>

<style scoped>
.kind-tag {
  padding: 0 0.35em;
  color: var(--text);
  font-size: var(--t-xs);
  border: 1px solid var(--line);
}
</style>
