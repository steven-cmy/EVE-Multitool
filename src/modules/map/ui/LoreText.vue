<template>
  <EveHtml :text="text" class="lore" :class="{ whole }" />
</template>

<script setup lang="ts">
import EveHtml from '@/shared/ui/EveHtml.vue';

/** 官方简介，放在框里；长的在框里滚动 */
defineProps<{
  text: string;
  /** 下面没有别的内容：全部显示 */
  whole?: boolean;
}>();
</script>

<style scoped>
.lore {
  max-height: 11em;
  overflow-y: auto;
  padding: var(--s3);
  white-space: pre-line;
  background: var(--panel-2);
  border: 1px solid var(--line);
}
.lore.whole {
  max-height: none;
}
</style>
