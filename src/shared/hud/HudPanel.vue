<template>
  <div class="hud-panel"><slot /></div>
</template>

<style scoped>
/* 图左下角按钮上方的选项面板；星图、星系内地图和 3D 预览共用 */
.hud-panel {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  width: 290px;
  max-width: calc(100vw - 32px);
  /* 图矮时留出下面几排按钮，多的在里面滚动 */
  max-height: min(55dvh, 100cqh - 130px);
  overflow-y: auto;
  margin-bottom: var(--s1);
  padding: var(--s3);
  background: var(--panel);
  border: 1px solid var(--line);
}
.hud-panel :deep(fieldset) {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.hud-panel :deep(legend) {
  padding: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.hud-panel :deep(.checks) {
  display: flex;
  flex-direction: column;
  margin: var(--s1) 0;
}
</style>
