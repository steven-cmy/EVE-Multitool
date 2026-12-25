<template>
  <div class="legend" data-test="map-legend">
    <HudButton
      v-if="tunable"
      :icon="AdjustmentsHorizontal"
      :label="$t('map.color.tune')"
      :expanded="open"
      data-test="map-tune"
      @click="open = !open"
    />
    <ul v-if="camps.length">
      <li v-for="kind in camps" :key="kind">
        <span class="swatch camp" :class="kind" :style="{ background: CAMP_COLOR[kind] }" />
        {{ $t(`map.camp.kinds.${kind}`) }}
      </li>
    </ul>
    <ul v-if="rows.length" :class="{ scale }">
      <li v-for="[color, text] in rows" :key="text">
        <span class="swatch" :style="{ background: color }" />
        {{ text.startsWith('map.') ? $t(text) : text }}
      </li>
    </ul>
    <p v-for="note in notes" :key="note" class="note" data-test="merge-note">{{ $t(note) }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { AdjustmentsHorizontal } from '@vicons/tabler';
import { CAMP_COLOR, type CAMP_KINDS } from '../domain/camps';
import HudButton from './HudButton.vue';

/** 图左下角的图例；数值型的画成一条色条，高的在上 */
const props = defineProps<{
  entries: readonly (readonly [color: string, text: string])[];
  scale: boolean;
  camps: readonly (typeof CAMP_KINDS)[number][];
  notes: readonly string[];
  /** 这种着色还有别的选项 */
  tunable: boolean;
}>();
const open = defineModel<boolean>('open', { required: true });
const rows = computed(() => (props.scale ? [...props.entries].reverse() : props.entries));
</script>

<style scoped>
.legend {
  width: fit-content;
  max-width: 200px;
  font-size: var(--t-sm);
  color: #c9d3e3;
  text-shadow:
    0 0 3px #000,
    0 0 3px #000;
}
ul {
  margin: 0 0 var(--s1);
  padding: 0 var(--s2);
  list-style: none;
}
li {
  line-height: 18px;
}
.note {
  margin: 0;
  padding: 0 var(--s2);
  color: #8d97a8;
}
.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: var(--s1);
  border-radius: 50%;
}
.scale .swatch {
  height: 18px;
  vertical-align: top;
  border-radius: 0;
}
.scale li:first-child .swatch {
  border-radius: 5px 5px 0 0;
}
.scale li:last-child .swatch {
  border-radius: 0 0 5px 5px;
}
.swatch.camp {
  border-radius: 0;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
.swatch.camp.fleet {
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
</style>
