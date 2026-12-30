<template>
  <div class="modes" role="toolbar" :aria-label="$t('dungeon.room.switch')">
    <button type="button" :aria-pressed="index === undefined" @click="index = undefined">
      {{ $t('dungeon.room.all') }}
    </button>
    <button
      v-for="number in count"
      :key="number"
      type="button"
      :title="$t('dungeon.room.name', { number })"
      :aria-label="$t('dungeon.room.name', { number })"
      :aria-pressed="index === number - 1"
      :data-test="`bar-${number - 1}`"
      @click="index = number - 1"
    >
      {{ number }}
    </button>
  </div>
</template>

<script setup lang="ts">
/** 图下面正中：总览和各间 */
defineProps<{ count: number }>();
const index = defineModel<number | undefined>('index');
</script>

<style scoped>
.modes {
  display: flex;
  max-width: min(100cqw - 16px, 520px);
  overflow-x: auto;
  background: rgb(11 15 22 / 0.9);
}
button {
  flex: none;
  min-width: 32px;
  height: 32px;
  padding: 0 var(--s2);
  font: inherit;
  font-size: var(--t-sm);
  color: #aeb7c6;
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
button:hover {
  color: #fff;
}
button[aria-pressed='true'] {
  color: #fff;
  border-bottom-color: var(--accent);
}
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
</style>
