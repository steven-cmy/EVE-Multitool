<template>
  <div class="group-head">
    <p class="line">
      <strong>{{ wave(first) }}</strong>
      <span v-if="groups.some(({ maybe }) => maybe)" class="tag">{{
        $t('dungeon.rats.maybe')
      }}</span>
      <span v-if="groups.some(({ auto }) => auto)" class="tag hot">{{
        $t('dungeon.rats.auto')
      }}</span>
      <span
        v-if="groups.some(({ checked }) => !checked)"
        v-tip="$t('dungeon.rats.uncheckedNote')"
        class="tag"
        tabindex="0"
        data-test="unchecked"
        >{{ $t('dungeon.rats.unchecked') }}</span
      >
    </p>
    <p v-for="line in lines" :key="line" class="muted">{{ line }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';
import { vTip } from '@/shared/ui/tip';
import type { Group } from '../domain/spawns';
import { RATS, useRatText } from './useRatText';

/** 一波（或一处）怪的标题：第几波、在哪、怎么触发、可不可信 */
const props = defineProps<{ groups: readonly Group[] }>();
const { t } = useI18n();
const data = inject(RATS);
const { cause, wave, where } = useRatText(() => data?.value);
const first = computed(() => props.groups[0]!);
const lines = computed(() => [
  ...new Set(
    props.groups.flatMap((group) =>
      [
        where(group) ?? [],
        cause(group),
        group.renumbered ? t('dungeon.rats.renumbered') : [],
        group.label ? t('dungeon.rats.wiki', { text: group.label }) : [],
      ].flat(),
    ),
  ),
]);
</script>

<style scoped>
p {
  margin: 0;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  align-items: baseline;
}
.muted {
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
}
.tag {
  padding: 0 var(--s1);
  font-size: var(--t-xs);
  color: var(--text-soft);
  border: 1px solid var(--line);
}
.hot {
  color: #ff9d96;
  border-color: currentcolor;
}
</style>
