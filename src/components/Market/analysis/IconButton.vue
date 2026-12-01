<template>
  <n-tooltip>
    <template #trigger>
      <n-button size="small" class="icon-button" :aria-label="label" v-bind="$attrs">
        <template #icon>
          <n-icon :component="icon" />
        </template>
      </n-button>
    </template>
    {{ label }}
  </n-tooltip>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

/** 只有图标的按钮；文字放在提示框和 aria-label 里。其余属性与事件传给按钮本身 */
defineOptions({ inheritAttrs: false });
defineProps<{ icon: Component; label: string }>();
</script>

<style scoped>
.icon-button {
  width: var(--n-height);
  padding: 0;
}
</style>
