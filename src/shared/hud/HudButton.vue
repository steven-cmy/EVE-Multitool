<template>
  <button
    type="button"
    class="hud-button"
    :class="{ on }"
    :title="label"
    :aria-label="label"
    :aria-pressed="toggle ? on : undefined"
    :aria-expanded="toggle ? undefined : expanded"
  >
    <slot>
      <n-icon :size="16"><component :is="icon" /></n-icon>
    </slot>
  </button>
</template>

<script setup lang="ts">
import type { Component } from 'vue';

/** 画面上只有图标的按钮；名称在提示和读屏里。星图和 3D 预览共用 */
defineProps<{
  icon?: Component;
  label: string;
  on?: boolean;
  /** 开关或单选，不是打开菜单 */
  toggle?: boolean;
  expanded?: boolean;
}>();
</script>

<style scoped>
.hud-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  font-size: var(--t-sm);
  color: #aeb7c6;
  background: rgb(11 15 22 / 0.9);
  border: 0;
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
.hud-button:hover {
  color: #fff;
  background: rgb(60 70 88 / 0.75);
}
.hud-button.on {
  color: #fff;
  border-bottom-color: var(--accent);
}
.hud-button:focus-visible {
  outline: 2px solid var(--accent);
}
</style>
