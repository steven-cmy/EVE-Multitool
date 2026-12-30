<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { NpcSells } from '@/core/capabilities/prices';
import { listRegions, pickLocale, type SdeRegion, type SdeType } from '@/core/sde';
import { loadStationNames, stationName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { npcRegions } from '@/modules/items/domain/npcSells';
import { loadNpcSells } from '@/modules/items/domain/sources';
import LocationLink from '@/shared/location/LocationLink.vue';
import { useSystems } from '@/shared/location/useSystems';
import PriceText from '@/shared/price/PriceText.vue';
import { displaySecurity, securityColor } from '@/shared/route/security';
import TabError from '../TabError.vue';
import BlueprintTag from '../BlueprintTag.vue';

/** NPC 出售：按星域分组，展开看是哪些空间站。NPC 卖的蓝图都是原版 */
const props = defineProps<{ type: SdeType; blueprint: boolean }>();
const emit = defineEmits<{ loaded: [] }>();
/** 空间站不超过这么多时直接展开 */
const FEW = 10;

const { locale } = useI18n();
const language = useLanguageStore();
const lang = computed(() => language.getNameLang());
const { regionOf, securityOf, systemName } = useSystems();

const sells = shallowRef<NpcSells>();
const error = ref<string>();
const names = shallowRef(new Map<number, SdeRegion['name']>());
/** 亲手展开或收起过的星域 */
const toggled = reactive(new Map<number, boolean>());

const load = async () => {
  const typeID = props.type.typeID;
  sells.value = undefined;
  error.value = undefined;
  toggled.clear();
  try {
    const result = await loadNpcSells(typeID);
    if (props.type.typeID !== typeID) return;
    sells.value = result ?? { orders: [], oldestAt: 0 };
    emit('loaded');
    void loadStationNames(sells.value.orders.map((order) => order.location_id));
  } catch (reason) {
    if (props.type.typeID === typeID) error.value = (reason as Error).message;
  }
};
watch(() => props.type.typeID, load, { immediate: true });
listRegions()
  .then((rows) => (names.value = new Map(rows.map((row) => [row.regionID, row.name]))))
  .catch(() => undefined);

const regions = computed(() =>
  npcRegions(sells.value?.orders ?? [], regionOf).map((region) => ({
    ...region,
    stations: region.stations.map((station) => ({
      ...station,
      security: securityOf(station.systemID),
    })),
  })),
);
const few = computed(
  () => regions.value.reduce((sum, { stations }) => sum + stations.length, 0) <= FEW,
);
const isOpen = (id: number) => toggled.get(id) ?? few.value;
const regionName = (id: number) => pickLocale(names.value.get(id), lang.value) || String(id || '—');
const time = computed(() =>
  new Date(sells.value?.oldestAt ?? 0).toLocaleString(locale.value, {
    dateStyle: 'short',
    timeStyle: 'short',
  }),
);
</script>

<template>
  <TabError v-if="error" :message="error" @retry="load" />
  <n-spin v-else-if="!sells" size="small" />
  <template v-else>
    <p class="muted note">{{ $t('types.lp.updated', { date: time }) }}</p>
    <ul class="regions">
      <li v-for="region in regions" :key="region.regionID">
        <button
          type="button"
          class="region"
          :aria-expanded="isOpen(region.regionID)"
          data-test="npc-region"
          @click="toggled.set(region.regionID, !isOpen(region.regionID))"
        >
          <span class="mark" aria-hidden="true">{{ isOpen(region.regionID) ? '▾' : '▸' }}</span>
          <span class="name">{{ regionName(region.regionID) }}</span>
          <BlueprintTag v-if="blueprint" />
          <span class="muted count">{{
            $t('types.sources.stations', { count: region.stations.length })
          }}</span>
          <span class="price">
            <PriceText :value="region.low" inline />
            <template v-if="region.high > region.low">
              – <PriceText :value="region.high" inline
            /></template>
          </span>
        </button>
        <ul v-if="isOpen(region.regionID)" class="stations">
          <li v-for="station in region.stations" :key="station.stationID">
            <span
              v-if="station.security !== undefined"
              class="num security"
              :style="{ color: securityColor(station.security) }"
              >{{ displaySecurity(station.security).toFixed(1) }}</span
            >
            <LocationLink
              :name="stationName(station.stationID, lang) ?? systemName(station.systemID)"
              :system-id="station.systemID"
              :location-id="station.stationID"
            />
            <PriceText
              v-if="region.high > region.low"
              class="price"
              :value="station.price"
              inline
            />
          </li>
        </ul>
      </li>
    </ul>
  </template>
</template>

<style scoped>
.muted {
  color: var(--muted);
}
.note {
  margin: 0 0 var(--s3);
  font-size: var(--t-xs);
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.regions > li {
  border-top: 1px solid var(--line);
}
.region {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s3);
  width: 100%;
  padding: var(--s3) 0;
  color: inherit;
  font: inherit;
  text-align: start;
  background: none;
  border: 0;
  cursor: pointer;
}
.region:hover .name {
  text-decoration: underline;
}
.mark {
  flex: none;
  width: 1em;
  color: var(--muted);
}
.count {
  font-size: var(--t-xs);
}
.price {
  margin-inline-start: auto;
}
.stations {
  padding: 0 0 var(--s3) calc(1em + var(--s3));
}
.stations li {
  display: flex;
  gap: var(--s3);
  padding: var(--s1) 0;
}
.security {
  flex: none;
}
</style>
