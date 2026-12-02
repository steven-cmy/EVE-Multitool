<script setup lang="ts">
/** 标签加载失败：给出明确的错误和重试按钮（失败的请求不会被缓存，重试会重新请求） */
defineProps<{ message: string }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <n-alert type="error" :show-icon="false" class="tab-error">
    <p>{{ message }}</p>
    <n-button size="small" @click="$emit('retry')">{{ $t('types.retry') }}</n-button>
  </n-alert>
</template>

<style scoped>
.tab-error p {
  margin: 0 0 var(--s3);
  word-break: break-word;
}
</style>
