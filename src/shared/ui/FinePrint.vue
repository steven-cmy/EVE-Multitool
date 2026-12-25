<template>
  <p class="fine-print"><slot /></p>
</template>

<style scoped>
/* 页面最下面的免责说明：字小，但仍看得清 */
.fine-print {
  margin: var(--s2) 0 0;
  color: var(--muted);
  font-size: var(--t-sm);
  line-height: 1.5;
}
</style>
