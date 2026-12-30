<template>
  <section class="thing" data-test="thing">
    <header>
      <KindIcon :kind="thing.kind" />
      <h3>
        <TypeLabel v-if="'typeID' in thing" :type-id="thing.typeID" :name="name" :icon="false" />
        <template v-else>{{ name }}</template>
      </h3>
      <HudButton :icon="X" :label="$t('dungeon.deselect')" @click="emit('close')" />
    </header>
    <p v-if="away" class="away">{{ $t('dungeon.away', { distance: away }) }}</p>
    <p v-if="note" class="muted">{{ note }}</p>
    <template v-if="gate">
      <p>
        <template v-if="gate.to === undefined">{{ $t('dungeon.gate.unknown') }}</template>
        <template v-else>
          <n-button size="tiny" data-test="through" @click="emit('room', gate.to)">{{
            $t('dungeon.gate.to', { room: $t('dungeon.room.name', { number: gate.to + 1 }) })
          }}</n-button>
          <span v-if="!gate.sure" class="muted">{{ $t('dungeon.gate.guess') }}</span>
        </template>
      </p>
      <GateShips :lists="gate.ships" />
    </template>
    <template v-else-if="thing.kind === 'spawn'">
      <SpawnRats :thing="thing" :room="room.index" @table="emit('table')" />
      <p class="muted">{{ $t('dungeon.spawn.circle') }}</p>
    </template>
    <SpawnRats v-else-if="thing.kind === 'sentry'" :thing="thing" :room="room.index" />
    <BoxContents
      v-else-if="(thing.kind === 'box' || thing.kind === 'boss') && 'typeID' in thing"
      :item="thing"
      :room="room"
    />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { X } from '@vicons/tabler';
import HudButton from '@/shared/hud/HudButton.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { Room, Thing } from '../domain/data';
import BoxContents from './BoxContents.vue';
import GateShips from './GateShips.vue';
import KindIcon from './KindIcon.vue';
import SpawnRats from './SpawnRats.vue';

/** 选中的一样东西 */
const props = defineProps<{
  thing: Thing;
  room: Room;
  name: string;
  away?: string;
  /** 例如：任务物品很可能在这里 */
  note?: string;
}>();
const emit = defineEmits<{ close: []; room: [index: number]; table: [] }>();
const gate = computed(() =>
  props.thing.kind === 'gate' && 'ships' in props.thing ? props.thing : undefined,
);
</script>

<style scoped>
.thing {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin-bottom: var(--s4);
  padding: var(--s3);
  background: var(--panel-inset);
  border: 1px solid var(--line);
}
header {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
h3 {
  flex: 1;
  margin: 0;
  font-size: var(--t-md);
}
p {
  margin: 0;
}
.away {
  font-weight: 600;
  color: var(--accent);
}
</style>
