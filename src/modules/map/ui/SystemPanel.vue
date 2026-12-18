<template>
  <p v-if="!system" class="muted">{{ $t('map.detail.empty') }}</p>
  <div v-else class="detail">
    <h2>{{ system.name }} <SecurityTag :security="system.security" /></h2>
    <dl>
      <dt>{{ $t('map.detail.constellation') }}</dt>
      <dd>{{ universe.constellations.get(system.constellationID)?.name ?? '—' }}</dd>
      <dt>{{ $t('map.detail.region') }}</dt>
      <dd>{{ universe.regions.get(system.regionID) ?? '—' }}</dd>
      <dt>{{ $t('map.detail.sovereignty') }}</dt>
      <dd>{{ owner }}</dd>
      <dt>{{ $t('map.detail.kills1h') }}</dt>
      <dd class="num">
        {{
          kills
            ? $t('map.detail.killsValue', {
                ships: kills.get(system.id)?.ships ?? 0,
                pods: kills.get(system.id)?.pods ?? 0,
                npc: kills.get(system.id)?.npc ?? 0,
              })
            : '—'
        }}
      </dd>
      <template v-if="period !== 1">
        <dt>{{ $t('map.detail.heat', { period: $t(`map.heat.period${period}`) }) }}</dt>
        <dd class="num">{{ heatText }}</dd>
      </template>
      <dt>{{ $t('map.detail.jumps1h') }}</dt>
      <dd class="num">{{ jumps ? (jumps.get(system.id) ?? 0) : '—' }}</dd>
    </dl>
    <n-space size="small">
      <n-button size="tiny" @click="emit('from', system.id)">{{ $t('map.actions.from') }}</n-button>
      <n-button size="tiny" @click="emit('via', system.id)">{{ $t('map.actions.via') }}</n-button>
      <n-button size="tiny" @click="emit('to', system.id)">{{ $t('map.actions.to') }}</n-button>
      <n-button size="tiny" @click="emit('avoid', system.id)">{{
        $t('map.actions.avoid')
      }}</n-button>
    </n-space>
    <SendWaypoints :targets="[system.id]" single />
    <div class="mark">
      <n-input
        :value="mark?.note ?? ''"
        size="small"
        :placeholder="$t('map.marks.note')"
        :aria-label="$t('map.marks.note')"
        @update:value="(note: string) => emit('mark', system!.id, { note })"
      />
      <n-button size="small" @click="emit('mark', system.id, mark ? undefined : { note: '' })">{{
        mark ? $t('map.marks.remove') : $t('map.marks.add')
      }}</n-button>
    </div>
    <h3>{{ $t('map.detail.neighbours') }}</h3>
    <p v-if="!neighbours.length" class="muted">{{ $t('map.detail.noGates') }}</p>
    <ul v-else class="neighbours">
      <li v-for="next in neighbours" :key="next.id">
        <button type="button" @click="emit('select', next.id)">
          {{ next.name }} <SecurityTag :security="next.security" />
        </button>
      </li>
    </ul>
    <RecentKills :system-id="system.id" :lang="lang" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import type { GateGraph } from '@/core/sde/gateRoute';
import { formatCompactPrice } from '@/shared/price/format';
import type { Sovereignty, SystemKills } from '../domain/activity';
import type { Heat, KillPeriod } from '../domain/heat';
import type { SystemMark } from '../domain/marks';
import type { Universe } from '../domain/universe';
import RecentKills from './RecentKills.vue';
import SecurityTag from './SecurityTag.vue';
import SendWaypoints from './SendWaypoints.vue';

const props = defineProps<{
  universe: Universe;
  graph: GateGraph;
  systemId?: number;
  lang: string;
  sovereignty?: ReadonlyMap<number, Sovereignty>;
  kills?: ReadonlyMap<number, SystemKills>;
  jumps?: ReadonlyMap<number, number>;
  mark?: SystemMark;
  period: KillPeriod;
  heat?: Heat;
}>();
const emit = defineEmits<{
  select: [id: number];
  from: [id: number];
  via: [id: number];
  to: [id: number];
  avoid: [id: number];
  mark: [id: number, mark: SystemMark | undefined];
}>();
const i18n = useI18n();

const system = computed(() =>
  props.systemId ? props.universe.systems.get(props.systemId) : undefined,
);
const neighbours = computed(() =>
  (props.graph.get(props.systemId ?? 0) ?? []).flatMap(
    (id) => props.universe.systems.get(id) ?? [],
  ),
);

const heatText = computed(() => {
  if (!props.heat) return '—';
  const row = props.heat.systems.get(props.systemId ?? 0);
  return i18n.t('map.detail.heatValue', {
    kills: row?.kills ?? 0,
    players: row ? row.kills - row.npcKills : 0,
    // 库里有击杀但价值还没从 zKill 补到时不显示 0
    value: row?.value ? formatCompactPrice(row.value) : '—',
  });
});

const ownerID = computed(() => {
  const sov = props.sovereignty?.get(props.systemId ?? 0);
  return sov?.allianceID ?? sov?.factionID ?? system.value?.factionID ?? 0;
});
const resolved = ref(0);
watch(
  ownerID,
  async (id) => {
    if (!id) return;
    await resolveEntityNames([id]);
    resolved.value++;
  },
  { immediate: true },
);
const owner = computed(() => {
  void resolved.value;
  const id = ownerID.value;
  if (!id) return i18n.t('map.sov.none');
  const kind = props.sovereignty?.get(props.systemId ?? 0)?.allianceID
    ? i18n.t('map.sov.player')
    : i18n.t('map.sov.npc');
  return `${getCachedEntityName(id) ?? id} · ${kind}`;
});
</script>

<style scoped>
.detail {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s4);
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
.mark {
  display: flex;
  gap: var(--s2);
}
.neighbours {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  list-style: none;
  padding: 0;
  margin: 0;
}
.neighbours button {
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: inherit;
  cursor: pointer;
  padding: 2px 8px;
}
.muted {
  color: var(--muted);
}
</style>
