<template>
  <fieldset class="badge-picker">
    <legend>{{ $t(`icons.corner.${corner}`) }}</legend>
    <div v-for="set in BADGE_SETS" :key="set" class="badge-row">
      <span class="muted badge-set">{{ $t(`icons.set.${set}`) }}</span>
      <template v-for="name in badgeNames(set, corner)" :key="name">
        <button
          v-if="!missing.has(`${set}/${name}`)"
          type="button"
          class="badge-option"
          :title="`${corner}-${name}`"
          :aria-label="`${$t(`icons.set.${set}`)} ${corner}-${name}`"
          :aria-pressed="value?.set === set && value.name === name"
          @click="toggle(set, name)"
        >
          <img
            :src="`${base}/badges/${set}/${corner}-${name}.png`"
            alt=""
            width="16"
            height="16"
            @error="missing.add(`${set}/${name}`)"
          />
        </button>
      </template>
    </div>
    <p v-if="missing.size" class="muted badge-missing">
      {{ $t('icons.missingBadges', { count: missing.size }) }}
    </p>
  </fieldset>
</template>

<script setup lang="ts">
import { reactive } from 'vue';
import {
  BADGE_SETS,
  badgeNames,
  type BadgeSet,
  type Corner,
  type PlacedBadge,
} from '../domain/composition';

const props = defineProps<{ corner: Corner; base: string; value?: PlacedBadge }>();
const emit = defineEmits<{ change: [value: PlacedBadge | undefined] }>();

/** 这个版本的图标服务里没有的角标：不列出来，只说明有几个 */
const missing = reactive(new Set<string>());

/** 再点一次已选的就取消 */
const toggle = (set: BadgeSet, name: string) => {
  const selected = props.value?.set === set && props.value.name === name;
  emit('change', selected ? undefined : { set, name });
};
</script>

<style scoped>
.badge-picker {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.badge-picker legend {
  padding: 0 0 var(--s2);
}
.badge-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  margin-bottom: var(--s2);
}
.badge-missing {
  margin: 0;
  font-size: var(--t-sm);
}
.badge-set {
  min-width: 4em;
  font-size: var(--t-sm);
}
.badge-option {
  display: inline-flex;
  padding: 7px;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.badge-option:hover {
  background: var(--button-bg-hover);
}
.badge-option[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
</style>
