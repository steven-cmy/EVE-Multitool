<template>
  <fieldset data-test="quality">
    <legend>
      {{ $t('map.local.quality.title') }}
      <span v-if="!preset" data-test="quality-custom">· {{ $t('map.local.quality.custom') }}</span>
    </legend>
    <div class="row">
      <button
        v-for="name in PRESET_NAMES"
        :key="name"
        type="button"
        :aria-pressed="name === preset"
        :class="{ on: name === preset }"
        :data-test="`quality-${name}`"
        @click="quality = chooseQuality(PRESETS[name])"
      >
        {{ $t(`map.local.quality.${name}`) }}
      </button>
    </div>
    <p v-if="quality.slow" class="muted" role="status" data-test="quality-slow">
      {{ $t('map.local.quality.slow') }}
    </p>
    <details>
      <summary data-test="quality-items">{{ $t('map.local.quality.items') }}</summary>
      <div v-for="{ item, options } in groups" :key="item" class="choice">
        <span :id="`quality-${item}`">{{ $t(`map.local.quality.${item}`) }}</span>
        <n-radio-group
          :value="quality.items[item]"
          size="small"
          :aria-labelledby="`quality-${item}`"
          :data-test="`quality-${item}`"
          @update:value="(value: string) => change(item, value)"
        >
          <n-radio-button v-for="[value, label] in options" :key="value" :value="value">{{
            $t(`map.local.quality.${label}`)
          }}</n-radio-button>
        </n-radio-group>
      </div>
      <div class="checks">
        <n-checkbox
          v-for="item in SWITCHES"
          :key="item"
          :checked="quality.items[item] && !(item === 'motion' && still)"
          :disabled="item === 'motion' && still"
          :data-test="`quality-${item}`"
          @update:checked="(on: boolean) => change(item, on)"
          >{{ $t(`map.local.quality.${item}`) }}</n-checkbox
        >
      </div>
    </details>
  </fieldset>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ModelQuality } from '@/modules/items';
import {
  chooseQuality,
  PRESET_NAMES,
  presetOf,
  PRESETS,
  type SavedQuality,
  SWITCHES,
} from '../domain/quality';

/** 模型的画质：三档，或者一项一项调 */
defineProps<{
  /** 系统设了减少动态效果 */
  still?: boolean;
}>();
const quality = defineModel<SavedQuality>({ required: true });
const preset = computed(() => presetOf(quality.value.items));

/** 能选的值和它的文字 */
const groups = [
  {
    item: 'detail',
    options: [
      ['mid', 'detailMid'],
      ['high', 'detailHigh'],
    ],
  },
  {
    item: 'textures',
    options: [
      ['small', 'small'],
      ['medium', 'middle'],
      ['large', 'large'],
    ],
  },
] as const;
const change = (item: keyof ModelQuality, value: string | boolean) => {
  quality.value = chooseQuality({ ...quality.value.items, [item]: value } as ModelQuality);
};
</script>

<style scoped>
.row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
}
button {
  padding: var(--s1) 2px;
  font: inherit;
  font-size: var(--t-sm);
  color: #aeb7c6;
  background: none;
  border: 0;
  border-bottom: 2px solid var(--line);
  cursor: pointer;
}
button:hover,
button.on {
  color: #fff;
}
button.on {
  border-bottom-color: var(--accent);
}
summary {
  margin-top: var(--s2);
  font-size: var(--t-sm);
  cursor: pointer;
}
.choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  align-items: center;
  justify-content: space-between;
  margin-top: var(--s2);
}
.muted {
  margin: var(--s1) 0 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
