<template>
  <div class="map-header" data-test="map-header">
    <img v-if="emblem" :src="emblem" alt="" width="40" height="40" />
    <dl>
      <div v-for="row in rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>
          <button v-if="row.area" type="button" @click="emit('area', row.area)">
            {{ row.name }}
          </button>
          <template v-else>{{ row.name }}</template>
          <SecurityTag v-if="row.security !== undefined" :security="row.security" class="sec" />
        </dd>
      </div>
    </dl>
    <template v-if="system && system.id < FIRST_UNKNOWN_SPACE_ID">
      <HudButton
        :icon="Flag"
        :label="$t('map.waypoint.setDestination')"
        @click="emit('waypoint', system.id, false)"
      />
      <HudButton
        :icon="Route"
        :label="$t('map.waypoint.appendOne')"
        @click="emit('waypoint', system.id, true)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Flag, Route } from '@vicons/tabler';
import { getImageUrl } from '@/core/images/eis';
import { FIRST_UNKNOWN_SPACE_ID } from '@/shared/route/jump';
import type { MapSystem } from '@/shared/route/types';
import type { Universe } from '@/shared/route/universe';
import type { Sovereignty } from '../domain/activity';
import type { MapArea } from './AreaLink.vue';
import HudButton from './HudButton.vue';
import SecurityTag from './SecurityTag.vue';

/** 图上方正中：选中的星域、星座、星系，和游戏里的星图一样 */
const props = defineProps<{
  universe: Universe;
  system?: MapSystem;
  /** [星域, 星座] */
  chosen: readonly number[];
  sovereignty?: ReadonlyMap<number, Sovereignty>;
}>();
const emit = defineEmits<{ area: [area: MapArea]; waypoint: [id: number, append: boolean] }>();
const { t } = useI18n();

const rows = computed<{ label: string; name: string; area?: MapArea; security?: number }[]>(() => {
  const [region = 0, constellation = 0] = props.chosen;
  const { regions, constellations } = props.universe;
  return [
    {
      label: t('map.group.region'),
      name: regions.get(region) ?? '—',
      area: region ? { kind: 'region', id: region } : undefined,
    },
    {
      label: t('map.group.constellation'),
      name: constellations.get(constellation)?.name ?? '—',
      area: constellation ? { kind: 'constellation', id: constellation } : undefined,
    },
    {
      label: t('map.group.system'),
      name: props.system?.name ?? '—',
      security: props.system?.security,
    },
  ];
});

/** 控制它的联盟或 NPC 势力；只选中星域或星座时，里面都属同一个势力才有 */
const emblem = computed(() => {
  const { system, chosen, universe } = props;
  const sov = system && props.sovereignty?.get(system.id);
  if (sov?.allianceID) return getImageUrl({ category: 'alliances', id: sov.allianceID, size: 64 });
  let faction = sov?.factionID ?? system?.factionID;
  if (!system) {
    const [region, constellation] = chosen;
    const factions = new Set(
      [...universe.systems.values()]
        .filter((s) =>
          constellation ? s.constellationID === constellation : s.regionID === region,
        )
        .map((s) => s.factionID),
    );
    faction = factions.size === 1 ? [...factions][0] : 0;
  }
  return faction ? getImageUrl({ category: 'corporations', id: faction, size: 64 }) : undefined;
});
</script>

<style scoped>
.map-header {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding: var(--s1) var(--s2);
  background: rgb(11 15 22 / 0.9);
}
dl {
  display: flex;
  gap: var(--s4);
  margin: 0 var(--s2) 0 0;
}
dt {
  font-size: var(--t-sm);
  color: #8d97a8;
}
dd {
  margin: 0;
  font-weight: 600;
  color: #e6ebf3;
  white-space: nowrap;
}
dd button {
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
dd button:hover {
  color: var(--accent);
}
.sec {
  margin-left: var(--s1);
}
@media (max-width: 900px) {
  dl {
    gap: var(--s3);
  }
  .map-header img {
    display: none;
  }
}
</style>
