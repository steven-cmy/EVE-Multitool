<template>
  <fieldset>
    <legend>{{ label }}</legend>
    <div class="options">
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        :aria-pressed="option.value === value"
        :class="{ on: option.value === value }"
        :data-test="`${name}-${option.value}`"
        @click="value = option.value"
      >
        <GameIcon :name="option.icon" />
        {{ option.label }}
      </button>
    </div>
  </fieldset>
</template>

<script setup lang="ts" generic="T extends string">
import GameIcon from './GameIcon.vue';
import type { GameIconName } from './gameIcons';

/** 一组带图标的单选，和游戏里的布局面板一样 */
defineProps<{
  label: string;
  name: string;
  options: readonly { value: T; label: string; icon: GameIconName }[];
}>();
const value = defineModel<T>('value', { required: true });
</script>

<style scoped>
fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  padding: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.options {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
}
button {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--s1) 2px;
  font: inherit;
  font-size: var(--t-sm);
  color: #aeb7c6;
  background: none;
  border: 0;
  border-bottom: 2px solid var(--border);
  cursor: pointer;
}
button:hover {
  color: #fff;
}
button.on {
  color: #fff;
  border-bottom-color: var(--accent);
}
</style>
