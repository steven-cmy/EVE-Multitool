<template>
  <ul class="camps">
    <li v-for="{ camp, earlier } in rows" :key="`${camp.gateId}-${camp.firstAt}`" data-test="camp">
      <div class="line">
        <span
          v-for="kind in campKinds(camp)"
          :key="kind"
          class="kind"
          :style="{ borderColor: CAMP_COLOR[kind] }"
          >{{ $t(`map.camp.kinds.${kind}`) }}</span
        >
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
        {{
          $t('map.camp.basis', {
            span: duration(camp.lastAt - camp.firstAt),
            kills: camp.kills,
            victims: camp.victims,
            attackers: camp.attackers,
          })
        }}
        <template v-if="camp.smartbombKills">{{
          $t('map.camp.smartbombs', { count: camp.smartbombKills })
        }}</template>
        <template v-if="bubbles(camp)">{{ $t('map.camp.interdictors') }}</template>
        <template v-if="earlier">{{ $t('map.camp.earlier', { count: earlier }) }}</template>
      </p>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Universe } from '@/shared/route/universe';
import { CAMP_COLOR, campKinds, latestPerGate, type GateCamp } from '../domain/camps';
import SystemLine from './SystemLine.vue';

/** 一批堵门：在哪道门、哪一种、最近一次击杀和依据 */
const props = defineProps<{
  camps: readonly GateCamp[];
  universe: Universe;
  /** 现在的时间，秒 */
  now: number;
  /** 每道门只列最近的一次 */
  latest?: boolean;
}>();
const emit = defineEmits<{ select: [id: number] }>();

const rows = computed(() =>
  props.latest ? latestPerGate(props.camps) : props.camps.map((camp) => ({ camp, earlier: 0 })),
);
const i18n = useI18n();
const duration = (seconds: number) => {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return minutes < 60
    ? i18n.t('map.route.minutes', { minutes })
    : i18n.t('map.jump.duration', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
};
/** 拦截泡只能在 0.0 及以下的星系用 */
const bubbles = (camp: GateCamp) =>
  !!camp.interdictorKills && (props.universe.systems.get(camp.systemId)?.security ?? 1) <= 0;
</script>

<style scoped>
.camps {
  list-style: none;
  margin: 0;
  padding: 0;
}
.camps li {
  padding: var(--s2) 0;
  border-bottom: 1px solid var(--border);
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
