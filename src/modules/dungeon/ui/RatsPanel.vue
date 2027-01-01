<template>
  <p v-if="failed" role="alert">
    {{ $t('dungeon.rats.failed') }}
    <n-button size="tiny" @click="emit('retry')">{{ $t('dungeon.retry') }}</n-button>
  </p>
  <p v-else-if="!data" role="status">{{ $t('dungeon.rats.loading') }}</p>
  <template v-else>
    <p v-if="data.plan.state !== 'known'" class="state" data-test="rats-unknown">
      {{ $t('dungeon.unknown') }}
      <HelpHint :label="$t('dungeon.help')">{{
        $t(`dungeon.rats.state.${data.plan.state}`)
      }}</HelpHint>
      <WikiCredit v-if="data.plan.page" :page="data.plan.page" />
    </p>
    <p v-else-if="data.plan.shared" class="state">
      {{ $t('dungeon.rats.sharedFrom') }}
      <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.rats.shared') }}</HelpHint>
    </p>
    <p v-if="mission">
      <a :href="EVE_SURVIVAL" target="_blank" rel="noopener">{{ $t('dungeon.rats.survival') }}</a>
    </p>
    <template v-if="data.plan.groups.length">
      <div class="controls">
        <label v-for="control in controls" :key="control.label">
          <span class="muted">{{ control.label }}</span>
          <n-select
            size="small"
            :value="control.value"
            :options="control.options"
            :data-test="control.test"
            @update:value="control.set"
          />
        </label>
      </div>
      <TotalLine :totals="all" :title="$t('dungeon.rats.total')" data-test="site-total" />
      <template v-for="(section, i) in list" :key="section.key">
        <h3 v-if="by !== 'size' && opens(i)">{{ roomOf(section) }}</h3>
        <section class="section" data-test="section">
          <strong v-if="by === 'size'">{{ sizeName(section.size) }}</strong>
          <GroupHead v-else-if="by !== 'room'" :groups="section.groups" />
          <ul>
            <RatRow
              v-for="line in section.lines"
              :key="line.key"
              :rat="line.rat"
              :groups="by === 'size' || by === 'room' ? line.groups : undefined"
              :on="line.groups.some((group) => lit.includes(group))"
              @pick="emit('pick', line.groups)"
            />
          </ul>
          <TotalLine :totals="section.totals" :title="$t('dungeon.rats.subtotal')" />
        </section>
        <TotalLine
          v-if="by === 'wave' && closes(i)"
          class="room-total"
          :totals="roomTotals.get(place(section))!"
          :title="$t('dungeon.rats.roomTotal', { room: roomOf(section) })"
          data-test="room-total"
        />
      </template>
    </template>
    <template v-if="data.plan.boxes.length">
      <h3>{{ $t('dungeon.rats.boxes') }}</h3>
      <div v-for="(box, i) in data.plan.boxes" :key="i" class="section">
        <p>
          <strong>{{ box.name }}</strong> <span class="muted">{{ roomOf(box) }}</span>
        </p>
        <DropList :drops="box.drops" />
      </div>
    </template>
    <p v-if="data.plan.state === 'known'" class="muted"><WikiCredit :page="data.plan.page" /></p>
  </template>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  type Group,
  GROUPINGS,
  type Grouping,
  type Section,
  sections,
  type Sort,
  SORTS,
  totals,
} from '../domain/spawns';
import DropList from './DropList.vue';
import GroupHead from './GroupHead.vue';
import RatRow from './RatRow.vue';
import TotalLine from './TotalLine.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import WikiCredit from './WikiCredit.vue';
import { RATS, useRatText } from './useRatText';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 总表：这个副本会刷的所有怪，按波次、房间或船级分组 */
defineProps<{
  /** 正在看的几群 */
  lit: readonly Group[];
  failed: boolean;
  mission: boolean;
}>();
const emit = defineEmits<{ pick: [groups: readonly Group[]]; retry: [] }>();
const EVE_SURVIVAL = 'https://eve-survival.org/wikka.php?wakka=MissionReports';
const { t } = useI18n();
const data = inject(RATS)!;
const { roomOf, sizeName } = useRatText(() => data.value);

const by = ref<Grouping>('wave');
const sort = ref<Sort>('page');
keepOnBack('dungeon.rats.by', by);
keepOnBack('dungeon.rats.sort', sort);
const controls = computed(() => [
  {
    label: t('dungeon.rats.group.by'),
    test: 'group-by',
    value: by.value as string,
    options: GROUPINGS.map((value) => ({ value, label: t(`dungeon.rats.group.${value}`) })),
    set: (next: string) => (by.value = next as Grouping),
  },
  {
    label: t('dungeon.rats.sort.by'),
    test: 'sort-by',
    value: sort.value as string,
    options: SORTS.map((value) => ({ value, label: t(`dungeon.rats.sort.${value}`) })),
    set: (next: string) => (sort.value = next as Sort),
  },
]);
const groups = computed(() => data.value?.plan.groups ?? []);
const list = computed(() => sections(groups.value, by.value, sort.value));
const all = computed(() => totals(groups.value));
const place = ({ room, place: name }: Pick<Section, 'room' | 'place'>) => `${room ?? name ?? '?'}`;
const roomTotals = computed(() => {
  const rooms = new Map<string, Group[]>();
  for (const group of groups.value)
    rooms.set(place(group), [...(rooms.get(place(group)) ?? []), group]);
  return new Map([...rooms].map(([key, mine]) => [key, totals(mine)]));
});
const at = (i: number) => (list.value[i] ? place(list.value[i]) : undefined);
/** 这一段是不是这间的第一段、最后一段；整间只有一段时不用再写一遍合计 */
const opens = (i: number) => at(i) !== at(i - 1);
const closes = (i: number) => at(i) !== at(i + 1) && at(i) === at(i - 1);
</script>

<style scoped>
h3 {
  margin: var(--s5) 0 var(--s2);
  font-size: var(--t-md);
}
p {
  margin: 0 0 var(--s2);
}
ul {
  margin: var(--s1) 0 0;
  padding: 0;
  list-style: none;
}
.state {
  padding: var(--s2) var(--s3);
  background: var(--panel-inset);
  border: 1px solid var(--line);
}
.controls {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s2);
  margin-bottom: var(--s2);
}
.section {
  margin-bottom: var(--s4);
  padding-left: var(--s2);
  border-left: 2px solid var(--line);
}
.room-total {
  border-top: 1px solid var(--line);
}
</style>
