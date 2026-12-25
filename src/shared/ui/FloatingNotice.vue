<template>
  <div class="floating-notice" role="status" data-popup>
    <div class="floating-notice-body"><slot /></div>
    <n-button size="tiny" quaternary :aria-label="$t('outbound.cancel')" @click="emit('close')"
      >×</n-button
    >
  </div>
</template>

<script setup lang="ts">
/** 浮在页面底部的操作结果，不占位置，不会挤动页面。授权说明不放这里，见 `useAuth` */
const emit = defineEmits<{ close: [] }>();
</script>

<style scoped>
.floating-notice {
  position: fixed;
  bottom: var(--s6);
  left: 50%;
  z-index: 5000;
  display: flex;
  align-items: flex-start;
  gap: var(--s4);
  max-width: min(520px, 92vw);
  padding: var(--s4) var(--s5);
  border: 1px solid var(--line);
  background: var(--panel);
  box-shadow: 0 6px 24px rgb(0 0 0 / 50%);
  font-size: var(--t-sm);
  transform: translateX(-50%);
}
.floating-notice :slotted(p) {
  margin: 0;
}
.floating-notice-body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
</style>
