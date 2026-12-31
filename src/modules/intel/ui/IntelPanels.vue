<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ZkillStats } from '@/core/capabilities/kills/zkill';
import LocationLink from '@/shared/location/LocationLink.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { WINDOW_DAYS } from '../domain/api';
import { recentPlaces, recentShips } from '../domain/ships';
import { activityHeatmap, associations, gangProfile, MIN_KILLS, type Field } from '../domain/stats';
import { intelRoute, intelShipRoute } from './route';
import IntelHeatmap from './IntelHeatmap.vue';
import IntelImage from './IntelImage.vue';
import IntelRecent from './IntelRecent.vue';
import IntelSection from './IntelSection.vue';
import IntelTabs from './IntelTabs.vue';
import { useFormat } from './useFormat';
import type { Block, KillData, Tops } from './useLookups';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 角色、军团、联盟页共用的板块：战斗画像、参与方式、爱用船、常去地点、热力图、关联 */
const props = defineProps<{
  id: number;
  field: Field;
  stats: Block<ZkillStats>;
  kills: Block<KillData>;
  tops: Tops;
  nameOf: (entity: number) => string;
  systemName: (system: number) => string;
  regionName: (region: number) => string;
  regionOf: (system: number) => number | undefined;
  securityOf: (system: number) => number | undefined;
}>();

const { t } = useI18n();
const { number, isk, percent, date } = useFormat();
const { nameOf: typeName } = useTypeNames();

const combat = computed(() => {
  const data = props.stats.data;
  const destroyed = data?.shipsDestroyed ?? 0;
  const lost = data?.shipsLost ?? 0;
  return data && destroyed + lost >= MIN_KILLS ? { ...data, destroyed, lost } : undefined;
});

const sample = computed(() => props.kills.data);
const gang = computed(() => sample.value && gangProfile(sample.value.kills, props.id, props.field));
const relations = computed(
  () => sample.value && associations(sample.value.kills, props.id, 10, props.field),
);
const heat = computed(() =>
  sample.value && sample.value.kills.length >= MIN_KILLS
    ? activityHeatmap(sample.value.kills)
    : undefined,
);

type Tab = 'recent' | 'all';
/** 爱用船、常去地点各自的分页，默认近期 */
const shipTab = ref<Tab>('recent');
const placeTab = ref<Tab>('recent');
keepOnBack('intel.shipTab', shipTab);
keepOnBack('intel.placeTab', placeTab);
const entity = computed(() => props.field.slice(0, -2) as 'character' | 'corporation' | 'alliance');

const recentShipList = computed(() =>
  sample.value ? recentShips(sample.value.kills, props.id, props.field) : undefined,
);
const recentPlaceList = computed(() =>
  sample.value ? recentPlaces(sample.value.kills, props.regionOf) : undefined,
);

/** 样本的实际范围：读到了多少封、从哪天到哪天 */
const sampleNote = computed(() => {
  const list = sample.value?.kills ?? [];
  if (!list.length) return '';
  return t('intel.sample', {
    count: number(list.length),
    from: date(list[list.length - 1]!.time),
    to: date(list[0]!.time),
    days: WINDOW_DAYS,
  });
});
const sampleSource = computed(() => {
  const parts = [];
  if (sample.value?.zkill !== false) parts.push('zKillboard');
  if (sample.value?.coverage) parts.push(t('intel.killsDb'));
  return parts.join(' + ');
});

/** 角色页看人、军团、联盟；军团和联盟页只看势力 */
const groups = computed(() =>
  (
    [
      ['characters', 'character'],
      ['corporations', 'corporation'],
      ['alliances', 'alliance'],
    ] as const
  ).filter(([, entity]) => props.field === 'characterID' || entity !== 'character'),
);
const relationColumns = computed(() =>
  relations.value
    ? (['allies', 'targets'] as const).map((side) => ({
        side,
        groups: groups.value.map(([kind, entity]) => ({
          kind,
          entity,
          rows: relations.value![side][kind],
        })),
      }))
    : [],
);
</script>

<template>
  <IntelSection
    :title="$t('intel.combat')"
    source="zKillboard"
    :as-of="stats.at"
    :loading="stats.loading"
    :failed="stats.failed"
    :insufficient="!combat"
  >
    <dl v-if="combat" class="intel-stats">
      <div>
        <dt>{{ $t('intel.kills') }}</dt>
        <dd>{{ number(combat.destroyed) }} · {{ isk(combat.iskDestroyed ?? 0) }} ISK</dd>
      </div>
      <div>
        <dt>{{ $t('intel.losses') }}</dt>
        <dd>{{ number(combat.lost) }} · {{ isk(combat.iskLost ?? 0) }} ISK</dd>
      </div>
      <div>
        <dt>{{ $t('intel.killLoss') }}</dt>
        <dd>{{ combat.lost ? number(combat.destroyed / combat.lost, 2) : '∞' }}</dd>
      </div>
      <div>
        <dt>{{ $t('intel.danger') }}</dt>
        <dd>{{ percent((combat.dangerRatio ?? 0) / 100) }}</dd>
      </div>
      <div>
        <dt>{{ $t('intel.gangRatio') }}</dt>
        <dd>{{ percent((combat.gangRatio ?? 0) / 100) }}</dd>
      </div>
      <div>
        <dt>{{ $t('intel.avgGang') }}</dt>
        <dd>{{ combat.avgGangSize != null ? number(combat.avgGangSize, 1) : '—' }}</dd>
      </div>
    </dl>
  </IntelSection>

  <IntelSection
    :title="$t('intel.recentStyle')"
    :source="sampleSource"
    :as-of="kills.at"
    :loading="kills.loading"
    :failed="kills.failed"
    :insufficient="!gang"
  >
    <dl v-if="gang" class="intel-stats">
      <div>
        <dt>{{ $t('intel.soloShare') }}</dt>
        <dd>{{ percent(gang.soloShare) }} ({{ number(gang.solo) }}/{{ number(gang.kills) }})</dd>
      </div>
      <div>
        <dt>{{ $t('intel.gangShare') }}</dt>
        <dd>{{ percent(1 - gang.soloShare) }}</dd>
      </div>
      <div>
        <dt>{{ $t('intel.avgPilots') }}</dt>
        <dd>{{ number(gang.avgPilots, 1) }}</dd>
      </div>
    </dl>
    <p class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>

  <IntelSection
    :title="$t('intel.ships')"
    :source="shipTab === 'recent' ? sampleSource : $t('intel.allTime', { source: 'zKillboard' })"
    :as-of="shipTab === 'recent' ? kills.at : stats.at"
    :loading="shipTab === 'recent' ? kills.loading : stats.loading"
    :failed="shipTab === 'recent' ? kills.failed : stats.failed"
    :insufficient="shipTab === 'recent' ? !recentShipList : !tops.ships.length"
  >
    <template #head><IntelTabs v-model="shipTab" /></template>
    <ol class="intel-list">
      <li v-for="ship in shipTab === 'recent' ? recentShipList : tops.ships" :key="ship.id">
        <TypeImage :typeid="ship.id" class="intel-ship" />
        <router-link class="intel-grow" :to="intelShipRoute(entity, id, ship.id)">
          {{ typeName(ship.id) }}
        </router-link>
        <strong>{{ number(ship.count) }}</strong>
      </li>
    </ol>
    <p v-if="shipTab === 'recent'" class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>

  <IntelSection
    :title="$t('intel.places')"
    :source="placeTab === 'recent' ? sampleSource : $t('intel.allTime', { source: 'zKillboard' })"
    :as-of="placeTab === 'recent' ? kills.at : stats.at"
    :loading="placeTab === 'recent' ? kills.loading : stats.loading"
    :failed="placeTab === 'recent' ? kills.failed : stats.failed"
    :insufficient="placeTab === 'recent' ? !recentPlaceList : !tops.systems.length"
  >
    <template #head><IntelTabs v-model="placeTab" /></template>
    <div class="intel-columns">
      <div>
        <h3>{{ $t('intel.systems') }}</h3>
        <ol class="intel-list">
          <li
            v-for="system in placeTab === 'recent' ? recentPlaceList?.systems : tops.systems"
            :key="system.id"
          >
            <span class="intel-grow">
              <LocationLink star-map :name="systemName(system.id)" :system-id="system.id" />
            </span>
            <strong>{{ number(system.count) }}</strong>
          </li>
        </ol>
      </div>
      <div>
        <h3>{{ placeTab === 'recent' ? $t('intel.regionsRecent') : $t('intel.regions') }}</h3>
        <ol class="intel-list">
          <li
            v-for="region in placeTab === 'recent' ? recentPlaceList?.regions : tops.regions"
            :key="region.id"
          >
            <span class="intel-grow">{{ regionName(region.id) }}</span>
            <strong>{{ number(region.count) }}</strong>
          </li>
        </ol>
      </div>
    </div>
    <p v-if="placeTab === 'recent'" class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>

  <IntelRecent
    :id="id"
    :field="field"
    :kills="kills"
    :source="sampleSource"
    :sample-note="sampleNote"
    :name-of="nameOf"
    :system-name="systemName"
    :security-of="securityOf"
  />

  <IntelSection
    class="intel-wide"
    :title="$t('intel.heatmap')"
    :source="sampleSource"
    :as-of="kills.at"
    :loading="kills.loading"
    :failed="kills.failed"
    :insufficient="!heat"
  >
    <IntelHeatmap v-if="heat" :grid="heat" />
    <p class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>

  <IntelSection
    class="intel-wide"
    :title="$t('intel.relations')"
    :source="sampleSource"
    :as-of="kills.at"
    :loading="kills.loading"
    :failed="kills.failed"
    :insufficient="!relations"
  >
    <div v-for="column in relationColumns" :key="column.side">
      <h3>{{ $t(`intel.${column.side}`) }}</h3>
      <div class="intel-columns">
        <div v-for="group in column.groups" :key="group.kind">
          <h4>{{ $t(`intel.${group.kind}`) }}</h4>
          <ol class="intel-list">
            <li v-for="row in group.rows" :key="row.id">
              <IntelImage :id="row.id" :category="group.kind" />
              <router-link class="intel-grow" :to="intelRoute(group.entity, row.id)">
                {{ nameOf(row.id) }}
              </router-link>
              <strong>{{ number(row.count) }}</strong>
            </li>
          </ol>
        </div>
      </div>
    </div>
    <p class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>
</template>
