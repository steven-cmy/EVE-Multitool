<template>
  <section class="rats" data-test="room-rats">
    <h3><KindIcon kind="rat" />{{ $t('dungeon.panel.rats') }}</h3>
    <p v-if="failed" role="alert">
      {{ $t('dungeon.rats.failed') }}
      <n-button size="tiny" @click="emit('retry')">{{ $t('dungeon.retry') }}</n-button>
    </p>
    <p v-else-if="!data" role="status">{{ $t('dungeon.rats.loading') }}</p>
    <template v-else>
      <section v-for="wave in waves" :key="wave.key" class="wave" data-test="room-wave">
        <GroupHead :groups="wave.groups" />
        <ul>
          <RatRow
            v-for="line in wave.lines"
            :key="line.key"
            :rat="line.rat"
            :on="line.groups.some((group) => lit.includes(group))"
            @pick="emit('pick', line.groups)"
          />
        </ul>
      </section>
      <p v-if="!waves.length" class="muted">
        {{ $t('dungeon.unknown') }}
        <HelpHint :label="$t('dungeon.help')">{{
          $t(`dungeon.rats.state.${data.plan.state === 'known' ? 'elsewhere' : data.plan.state}`)
        }}</HelpHint>
      </p>
      <p v-if="lost" class="muted">
        {{ $t('dungeon.rats.unplaced') }}
        <n-button size="tiny" data-test="show-rats" @click="emit('table')">{{
          $t('dungeon.rats.showTable')
        }}</n-button>
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { type Group, sections } from '../domain/spawns';
import HelpHint from '@/shared/ui/HelpHint.vue';
import GroupHead from './GroupHead.vue';
import KindIcon from './KindIcon.vue';
import RatRow from './RatRow.vue';
import { RATS } from './useRatText';

/** 一间里 wiki 写的怪，按波次分；客户端摆着的炮台在下面的摆放物里 */
const props = defineProps<{ room: number; lit: readonly Group[]; failed: boolean }>();
const emit = defineEmits<{ pick: [groups: readonly Group[]]; table: []; retry: [] }>();
const data = inject(RATS)!;
const written = computed(() => data.value?.plan.groups.filter(({ sentries }) => !sentries) ?? []);
const waves = computed(() =>
  sections(
    written.value.filter(({ room }) => room === props.room),
    'wave',
    'page',
  ),
);
/** 有的怪不知道在哪一间，只在总表里 */
const lost = computed(() => written.value.some(({ room }) => room === undefined));
</script>

<style scoped>
.rats {
  margin-bottom: var(--s4);
}
h3 {
  margin: 0 0 var(--s2);
  font-size: var(--t-md);
}
h3 > .kind-icon {
  margin-right: var(--s2);
  vertical-align: -2px;
}
p {
  margin: 0 0 var(--s2);
}
ul {
  margin: var(--s1) 0 0;
  padding: 0;
  list-style: none;
}
.wave {
  margin-bottom: var(--s3);
  padding-left: var(--s2);
  border-left: 2px solid var(--line);
}
</style>
