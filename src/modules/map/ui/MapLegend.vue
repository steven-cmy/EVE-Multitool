<template>
  <div class="legend" data-test="map-legend">
    <ul v-if="camps.length">
      <li v-for="kind in camps" :key="kind">
        <span class="swatch camp" :class="kind" :style="{ background: CAMP_COLOR[kind] }" />
        {{ $t(`map.camp.kinds.${kind}`) }}
      </li>
    </ul>
    <ul v-if="rows.length" :class="{ scale, long: rows.length > 15 }">
      <li v-for="[color, text] in rows" :key="text">
        <span
          v-for="one in [color].flat()"
          :key="one"
          class="swatch"
          :class="{ joined: Array.isArray(color) }"
          :style="{ background: one }"
        />
        {{ text.startsWith('map.') ? $t(text) : text }}
      </li>
    </ul>
    <p v-for="note in notes" :key="note" class="note" data-test="merge-note">{{ $t(note) }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CAMP_COLOR, type CAMP_KINDS } from '../domain/camps';

/** 图左下角的图例；数值型的画成一条色条，高的在上 */
const props = defineProps<{
  entries: readonly (readonly [color: string | readonly string[], text: string])[];
  scale: boolean;
  camps: readonly (typeof CAMP_KINDS)[number][];
  notes: readonly string[];
}>();
const rows = computed(() => (props.scale ? [...props.entries].reverse() : props.entries));
</script>

<style scoped>
.legend {
  width: fit-content;
  max-width: 200px;
  font-size: var(--t-sm);
  color: #c9d3e3;
  /* 放大后圆和名字会到这下面 */
  background: rgb(11 15 22 / 0.9);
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
.swatch.joined {
  margin-right: 2px;
}
.scale .swatch {
  height: 18px;
  vertical-align: top;
  border-radius: 0;
}
.long li {
  line-height: 14px;
}
.long .swatch {
  height: 14px;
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
