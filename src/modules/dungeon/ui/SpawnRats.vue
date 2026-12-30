<template>
  <template v-if="data">
    <section v-for="group in here" :key="group.id" class="here" data-test="spawn-group">
      <GroupHead v-if="!group.sentries" :groups="[group]" />
      <ul>
        <RatRow v-for="(rat, i) in group.rats" :key="i" :rat="rat" />
      </ul>
    </section>
    <template v-if="!here.length">
      <p>{{ $t(unplaced ? 'dungeon.rats.unplaced' : `dungeon.rats.state.${state}`) }}</p>
      <n-button v-if="unplaced" size="tiny" data-test="show-rats" @click="emit('table')">{{
        $t('dungeon.rats.showTable')
      }}</n-button>
    </template>
  </template>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import type { Thing } from '../domain/data';
import GroupHead from './GroupHead.vue';
import RatRow from './RatRow.vue';
import { RATS } from './useRatText';

/** 选中的刷新区刷什么，或者选中的炮台的数值 */
const props = defineProps<{ thing: Thing; room: number }>();
const emit = defineEmits<{ table: [] }>();
const data = inject(RATS);
const groups = computed(() => data?.value?.plan.groups ?? []);
const here = computed(() =>
  groups.value.flatMap((group) => {
    if (!group.things.includes(props.thing.id)) return [];
    if (!group.sentries || !('typeID' in props.thing)) return [group];
    const { typeID } = props.thing;
    const rats = group.rats.filter(({ kinds }) => kinds[0]?.id === typeID);
    return [{ ...group, rats: rats.map((rat) => ({ ...rat, count: [1, 1] as const })) }];
  }),
);
/** wiki 写了这一间的怪，但对不上是哪个刷新区 */
const unplaced = computed(() =>
  groups.value.some(
    ({ room, sentries, things }) =>
      !sentries && !things.length && (room === undefined || room === props.room),
  ),
);
const state = computed(() => {
  const { state: found = 'none' } = data?.value?.plan ?? {};
  return found === 'known' ? 'elsewhere' : found;
});
</script>

<style scoped>
ul {
  margin: var(--s1) 0 0;
  padding: 0;
  list-style: none;
}
p {
  margin: 0;
}
.here + .here {
  padding-top: var(--s2);
  border-top: 1px solid var(--line);
}
</style>
