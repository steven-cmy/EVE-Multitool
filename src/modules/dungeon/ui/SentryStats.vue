<template>
  <ul>
    <RatRow v-for="(rat, i) in rats" :key="i" :rat="rat" />
  </ul>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import type { Thing } from '../domain/data';
import RatRow from './RatRow.vue';
import { RATS } from './useRatText';

/** 选中的炮台的数值 */
const props = defineProps<{ sentry: Thing }>();
const data = inject(RATS);
const rats = computed(() =>
  (data?.value?.plan.groups ?? [])
    .filter(({ things }) => things.includes(props.sentry.id))
    .flatMap((group) => group.rats.filter(({ kinds }) => kinds[0]?.id === props.sentry.typeID))
    .map((rat) => ({ ...rat, count: [1, 1] as const })),
);
</script>

<style scoped>
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
