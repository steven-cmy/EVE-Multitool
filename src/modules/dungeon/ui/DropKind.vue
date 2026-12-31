<template>
  <details class="kind" data-test="drop-kind">
    <summary>
      {{ $t(`dungeon.rats.gear.${size}`, { name, count: figure(kind.types.length) }) }}
    </summary>
    <div v-for="(section, i) in sections" :key="i">
      <small v-if="section.name" class="muted">{{ section.name }}</small>
      <span class="types">
        <TypeLabel v-for="id in section.types" :key="id" :type-id="id" :name="nameOf(id)" />
      </span>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { DropKind } from '../domain/spawns';
import { RATS, useRatText } from './useRatText';

/** wiki 只写了是哪一类的掉落，例如“Pithum A-Type”：写有几种，点开列出各件；多的按市场分组分段 */
const props = defineProps<{ kind: DropKind }>();
const { t } = useI18n();
const data = inject(RATS);
const { nameOf, figure, official } = useRatText(() => data?.value);
const name = computed(() => props.kind.name ?? t(`dungeon.rats.gear.${props.kind.faction}`));
const size = computed(() => (props.kind.faction ? (props.kind.size ?? 'all') : 'family'));

const MANY = 15;
const sections = computed(() => {
  const { types } = props.kind;
  if (types.length <= MANY) return [{ name: '', types }];
  const left = new Set(types);
  const found = (data?.value?.sections ?? []).flatMap(([title, ids]) => {
    const mine = ids.filter((id) => left.delete(id));
    return mine.length ? [{ name: official(title), types: mine }] : [];
  });
  return left.size ? [...found, { name: '', types: [...left] }] : found;
});
</script>

<style scoped>
.kind {
  min-width: 0;
}
.kind[open] {
  flex-basis: 100%;
}
summary {
  color: var(--accent);
  cursor: pointer;
}
.kind div {
  margin: var(--s1) 0 var(--s2);
}
.types {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s3);
}
</style>
