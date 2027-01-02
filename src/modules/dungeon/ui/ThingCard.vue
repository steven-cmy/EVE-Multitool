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
      <p data-test="spawn-wave">
        {{ wave }}
        <HelpHint :label="$t('dungeon.help')">
          <p v-if="thing.entries?.unclear">{{ $t('dungeon.spawn.unclearNote') }}</p>
          <p>{{ $t('dungeon.spawnNote') }}</p>
          <p v-if="thing.jitter || thing.aggression">{{ $t('dungeon.spawn.basis') }}</p>
        </HelpHint>
      </p>
      <p v-if="thing.jitter">{{ $t('dungeon.spawn.jitter', { distance: far(thing.jitter) }) }}</p>
      <p v-if="thing.aggression">
        {{ $t('dungeon.spawn.aggression', { distance: far(thing.aggression) }) }}
      </p>
    </template>
    <p v-else-if="'reserve' in thing && thing.reserve" data-test="reserve">
      <template v-if="thing.reserve.units">
        {{ $t('dungeon.mining.units', { count: whole(thing.reserve.units) }) }} ·
        {{ cubic(thing.reserve.units * thing.reserve.volume) }}
      </template>
      <template v-else>{{ $t('dungeon.mining.unknown') }}</template>
    </p>
    <SentryStats v-else-if="thing.kind === 'sentry'" :sentry="thing" />
    <BoxContents
      v-else-if="thing.kind === 'box' || thing.kind === 'boss'"
      :item="thing"
      :room="room"
    />
    <p v-if="mates.length" class="mates" data-test="mates">
      {{ $t('dungeon.samePlace') }}
      <n-button
        v-for="mate in mates"
        :key="mate.id"
        size="tiny"
        :data-test="`mate-${mate.id}`"
        @click="emit('pick', mate.id)"
        ><KindIcon :kind="mate.kind" />{{ thingName(mate) }}</n-button
      >
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { X } from '@vicons/tabler';
import HudButton from '@/shared/hud/HudButton.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { Gate, Room, Thing } from '../domain/data';
import BoxContents from './BoxContents.vue';
import GateShips from './GateShips.vue';
import KindIcon from './KindIcon.vue';
import SentryStats from './SentryStats.vue';
import { useDungeonText } from './useDungeons';

/** 选中的一样东西 */
const props = defineProps<{
  thing: Thing;
  room: Room;
  name: string;
  away?: string;
  /** 例如：任务物品很可能在这里 */
  note?: string;
  /** 刷怪点第几波刷 */
  wave?: string;
  /** 在同一点的其他东西 */
  mates: readonly Thing[];
}>();
const emit = defineEmits<{ close: []; room: [index: number]; pick: [id: number] }>();
const { away: far, cubic, thingName, whole } = useDungeonText(() => undefined);
const gate = computed(() => (props.thing.kind === 'gate' ? (props.thing as Gate) : undefined));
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
.mates {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1);
  align-items: center;
}
.mates .kind-icon {
  margin-right: var(--s1);
}
.away {
  font-weight: 600;
  color: var(--accent);
}
</style>
