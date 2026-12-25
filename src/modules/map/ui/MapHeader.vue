<template>
  <div class="map-header" data-test="map-header">
    <img v-if="emblem" :src="emblem" alt="" width="40" height="40" />
    <dl>
      <div v-for="row in rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd>
          <AreaLink
            v-if="row.area"
            :area="row.area"
            :deep="!!system && !system.flat"
            :leave="!!inSystemMap"
            @open="(area) => emit('area', area)"
            >{{ row.name }}</AreaLink
          >
          <router-link
            v-else-if="inSystemMap && system && row.system"
            :to="starMapOf(system.id, system.flat)"
            :title="$t('map.local.showOnMap')"
            >{{ row.name }}</router-link
          >
          <template v-else>{{ row.name }}</template>
          <SecurityTag v-if="row.security !== undefined" :security="row.security" class="sec" />
        </dd>
      </div>
    </dl>
    <template v-if="system">
      <HudButton
        game="destination"
        :label="$t(inSystemMap ? 'map.actions.to' : 'map.header.destination')"
        data-test="set-destination"
        @click="emit('destination', system.id)"
      />
      <HudButton
        v-if="!inSystemMap"
        game="waypoint"
        :label="$t('map.header.waypoint')"
        data-test="add-waypoint"
        @click="emit('waypoint', system.id)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { getImageUrl } from '@/core/images/eis';
import type { MapSystem } from '@/shared/route/types';
import type { Universe } from '@/shared/route/universe';
import type { Sovereignty } from '../domain/activity';
import { starMapOf } from '../domain/starMapLink';
import AreaLink, { type MapArea } from './AreaLink.vue';
import HudButton from './HudButton.vue';
import SecurityTag from './SecurityTag.vue';

/** 图上方正中：选中的星域、星座、星系，和游戏里的星图一样 */
const props = defineProps<{
  universe: Universe;
  system?: MapSystem;
  /** [星域, 星座] */
  chosen: readonly number[];
  sovereignty?: ReadonlyMap<number, Sovereignty>;
  /** 在星系内地图里：名称链接到星图；那里没有路线，不能添加路点 */
  inSystemMap?: boolean;
}>();
const emit = defineEmits<{
  area: [area: MapArea];
  /** 都改我们自己的路线，不写入游戏 */
  destination: [id: number];
  waypoint: [id: number];
}>();
const { t } = useI18n();

const rows = computed<
  { label: string; name: string; area?: MapArea; system?: boolean; security?: number }[]
>(() => {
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
      system: true,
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
dd a {
  color: inherit;
  text-decoration: none;
}
dd a:hover {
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
