<script setup lang="ts">
/**
 * 正在重算的一大块（表格、图、清单）：里面还是上一次的内容，变淡，上面盖一个大转圈。
 * 转圈叠在上面，不占位置；很快算完的不显示。单个数字用 theme.css 里的 busy-values 和 busy-num。
 */
defineProps<{ busy: boolean }>();
</script>

<template>
  <div class="busy-area" :class="{ 'is-busy': busy }" :aria-busy="busy">
    <div class="busy-area-body"><slot /></div>
    <div v-if="busy" class="busy-area-cover" aria-hidden="true"><i class="busy-ring" /></div>
  </div>
</template>

<style scoped>
.busy-area {
  position: relative;
  min-width: 0;
}
.busy-area-body {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.is-busy > .busy-area-body {
  opacity: 0.4;
  transition: opacity 0.15s linear 0.2s;
}
.busy-area-cover {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
/* 区域比屏幕高时，转圈留在看得见的地方 */
.busy-ring {
  position: sticky;
  top: 35vh;
  bottom: 35vh;
  max-height: 100%;
  margin-block: auto;
}
</style>
