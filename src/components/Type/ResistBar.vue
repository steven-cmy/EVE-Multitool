<template>
  <span class="resist-bar" role="img" :aria-label="summary" :title="summary">
    <span
      v-for="key in DAMAGE_KEYS"
      :key="key"
      class="resist-cell num"
      :class="`is-${key}`"
      :style="{ '--fill': `${Math.round(values[key] * 100)}%` }"
    >
      {{ Math.round(values[key] * 100) }}%
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { DAMAGE_KEYS, type ResistValues } from './attributeModel';

/** 一层（护盾/装甲/结构）的四色抗性条：电磁、热能、动能、爆炸；配色和装配页的抗性条一致 */
const props = defineProps<{ values: ResistValues }>();
const i18n = useI18n();

const summary = computed(() =>
  DAMAGE_KEYS.map(
    (key) => `${i18n.t(`fitting.conditions.${key}`)} ${Math.round(props.values[key] * 100)}%`,
  ).join(' · '),
);
</script>

<style scoped>
.resist-bar {
  display: inline-grid;
  grid-template-columns: repeat(4, minmax(34px, 1fr));
  gap: 2px;
  width: 100%;
  max-width: 200px;
}

.resist-cell {
  --c: #888;
  --fill: 0%;
  padding: 2px 0;
  background: linear-gradient(to right, var(--c) var(--fill), #1c2329 var(--fill));
  color: #fff;
  font-size: var(--t-sm);
  text-align: center;
  text-shadow: 0 0 2px #000;
}

.is-em {
  --c: #1f76b8;
}

.is-thermal {
  --c: #b53a34;
}

.is-kinetic {
  --c: #6e757b;
}

.is-explosive {
  --c: #b7791f;
}
</style>
