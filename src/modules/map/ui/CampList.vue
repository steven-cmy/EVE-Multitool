<template>
  <ul class="camps">
    <li v-for="camp in camps" :key="`${camp.gateId}-${camp.kinds[0]}`" data-test="camp">
      <div class="line">
        <span
          v-for="kind in camp.kinds"
          :key="kind"
          class="kind"
          :style="{ borderColor: CAMP_COLOR[kind] }"
          >{{ $t(`map.camp.kinds.${kind}`) }}</span
        >
        <strong class="small">{{
          $t('map.camp.heatOf', { heat: $t(`map.camp.heats.${camp.heat}`) })
        }}</strong>
        <a
          :href="`https://zkillboard.com/kill/${camp.killIds[0]}/`"
          target="_blank"
          rel="noopener noreferrer"
          class="small"
          >{{ $t('map.camp.last', { ago: duration(now - camp.lastAt) }) }}</a
        >
      </div>
      <div class="line">
        <SystemLine
          :system="universe.systems.get(camp.systemId)"
          :universe="universe"
          strong
          @select="(id) => emit('select', id)"
        />
        <span class="muted">{{ $t('map.camp.gateTo') }}</span>
        <button type="button" @click="emit('select', camp.destinationId)">
          {{ universe.systems.get(camp.destinationId)?.name ?? camp.destinationId }}
        </button>
      </div>
      <p class="muted small">
        <template v-if="shipsOf(camp)">{{
          $t('map.camp.crew', { count: camp.attackers, ships: shipsOf(camp) })
        }}</template>
        <template v-else>{{ $t('map.camp.people', { count: camp.attackers }) }}</template>
        {{ $t('map.camp.kills', { count: camp.kills }) }}
      </p>
      <p v-if="signsOf(camp).length" class="small" data-test="camp-signs">
        {{ signsOf(camp).join(' ') }}
      </p>
      <p v-if="bubbles?.has(camp.systemId)" class="muted small" data-test="camp-bubbles">
        {{ $t('map.insurgency.bubbles') }}
      </p>
      <p v-if="camp.often" class="muted small" data-test="camp-often">
        {{ $t('map.camp.often') }}
      </p>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import type { Universe } from '@/shared/route/universe';
import { CAMP_COLOR, type GateCamp } from '../domain/camps';
import SystemLine from './SystemLine.vue';
import { useGroupNames } from '@/shared/type/useGroupNames';

/** 一批堵门：在哪道门、哪一种、热度、最近一次击杀，和大概是谁 */
const props = defineProps<{
  camps: readonly GateCamp[];
  universe: Universe;
  /** 现在的时间，秒 */
  now: number;
  /** 因海盗入侵可以放拦截泡泡的低安 */
  bubbles?: ReadonlySet<number>;
}>();
const emit = defineEmits<{ select: [id: number] }>();

const i18n = useI18n();
const duration = (seconds: number) => {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return minutes < 60
    ? i18n.t('map.route.minutes', { minutes })
    : i18n.t('map.jump.duration', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
};
const names = useGroupNames(() => props.camps.flatMap((camp) => camp.ships.map((s) => s.groupId)));
/** 说明现在有人在蹲的迹象 */
const signsOf = (camp: GateCamp) => [
  ...(camp.anchoredBubble ? [i18n.t('map.camp.anchored')] : []),
  ...(camp.bubbleShips ? [i18n.t('map.camp.bubbleShips')] : []),
  ...(camp.regulars ? [i18n.t('map.camp.regulars')] : []),
];
const shipsOf = (camp: GateCamp) =>
  camp.ships
    .flatMap(({ groupId }) => names.value.get(groupId) ?? [])
    .join(/^(zh|ja)/.test(i18n.locale.value) ? '、' : ', ');
</script>

<style scoped>
.camps {
  list-style: none;
  margin: 0;
  padding: 0;
}
.camps li {
  padding: var(--s2) 0;
  border-bottom: 1px solid var(--line);
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  align-items: baseline;
}
.kind {
  padding: 0 6px;
  border: 1px solid;
  border-radius: 4px;
  font-size: var(--t-sm);
}
button {
  background: none;
  border: 0;
  padding: 0;
  color: inherit;
  cursor: pointer;
}
p {
  margin: 2px 0 0;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
