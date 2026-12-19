<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeImage from '@/shared/type/TypeImage.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { WINDOW_DAYS } from '../domain/api';
import { MIN_FIT_LOSSES } from '../domain/ships';
import type { EntityKind } from '../domain/stats';
import IntelImage from './IntelImage.vue';
import IntelRecent from './IntelRecent.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute } from './route';
import { useFormat } from './useFormat';
import { useIntelShip } from './useIntelShip';
import './intel.css';

const { t } = useI18n();
const route = useRoute();
const { number, isk, percent, date } = useFormat();
const { nameOf: typeName } = useTypeNames();

const kind = computed<EntityKind>(() => {
  const name = String(route.name);
  return name.startsWith('intel-corporation') ? 'corporation' : name.startsWith('intel-alliance') ? 'alliance' : 'character';
});
const id = computed(() => Number(route.params.id) || 0);
const type = computed(() => Number(route.params.type) || 0);
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const target = computed(() =>
  id.value && type.value ? { kind: kind.value, id: id.value, type: type.value } : undefined,
);
const { ship, killsBlock, nameOf, systemName, regionName, securityOf } = useIntelShip(target, lang);

const field = computed(() => `${kind.value}ID` as const);
const back = computed(() => intelRoute(kind.value, id.value));
const sampleSource = computed(() => {
  const parts = [];
  if (ship.value.data?.data.zkill !== false) parts.push('zKillboard');
  if (ship.value.data?.data.coverage) parts.push(t('intel.killsDb'));
  return parts.join(' + ');
});
const sampleNote = computed(() => {
  const list = ship.value.data?.data.kills ?? [];
  if (!list.length) return '';
  return t('intel.sample', {
    count: number(list.length),
    from: date(list[list.length - 1]!.time),
    to: date(list[0]!.time),
    days: WINDOW_DAYS,
  });
});
const asOf = computed(() => ship.value.at);
</script>

<template>
  <div class="intel">
    <IntelSection
      class="intel-wide"
      :title="$t('intel.shipPage')"
      :source="sampleSource || 'zKillboard'"
      :as-of="asOf"
      :loading="false"
    >
      <div class="intel-head">
        <TypeImage :typeid="type" class="intel-ship-large" />
        <div>
          <h2>{{ typeName(type) }}</h2>
          <p class="intel-line">
            <IntelImage :id="id" :category="`${kind}s`" />
            <router-link :to="back">{{ nameOf(id) }}</router-link>
          </p>
          <p class="intel-muted">{{ $t('intel.shipNote', { days: WINDOW_DAYS }) }}</p>
        </div>
      </div>
    </IntelSection>

    <IntelSection
      :title="$t('intel.shipNumbers')"
      :source="sampleSource"
      :as-of="asOf"
      :loading="ship.loading"
      :failed="ship.failed"
      :insufficient="!ship.data?.data.kills.length"
    >
      <dl v-if="ship.data" class="intel-stats">
        <div>
          <dt>{{ $t('intel.kills') }}</dt>
          <dd>{{ number(ship.data.summary.kills) }}</dd>
        </div>
        <div>
          <dt>{{ $t('intel.losses') }}</dt>
          <dd>{{ number(ship.data.summary.losses) }}</dd>
        </div>
        <div>
          <dt>{{ $t('intel.iskKilled') }}</dt>
          <dd>{{ isk(ship.data.summary.iskKilled) }}</dd>
        </div>
        <div>
          <dt>{{ $t('intel.iskLost') }}</dt>
          <dd>{{ isk(ship.data.summary.iskLost) }}</dd>
        </div>
        <div>
          <dt>{{ $t('intel.soloShare') }}</dt>
          <dd>{{ percent(ship.data.summary.soloShare) }}</dd>
        </div>
        <div>
          <dt>{{ $t('intel.avgPilots') }}</dt>
          <dd>{{ number(ship.data.summary.avgPilots, 1) }}</dd>
        </div>
      </dl>
    </IntelSection>

    <IntelSection
      :title="$t('intel.commonFit')"
      :source="$t('intel.killsDb')"
      :as-of="asOf"
      :loading="ship.loading"
      :failed="ship.failed"
      :insufficient="!ship.data?.fits"
    >
      <template v-if="ship.data?.fits">
        <p class="intel-muted">
          {{ $t('intel.fitNote', { count: number(ship.data.fits.losses), min: MIN_FIT_LOSSES }) }}
        </p>
        <template v-for="group in ship.data.fits.groups" :key="group.slot">
          <h3>{{ $t(`intel.slot.${group.slot}`) }}</h3>
          <ol class="intel-list">
            <li v-for="row in group.rows" :key="row.typeID" class="intel-line">
              <TypeImage :typeid="row.typeID" class="intel-ship" />
              <span class="intel-grow">{{ typeName(row.typeID) }}</span>
              <span>{{ percent(row.rate) }}</span>
              <small class="intel-muted">{{ number(row.kills) }}/{{ number(ship.data.fits.losses) }}</small>
            </li>
          </ol>
        </template>
      </template>
    </IntelSection>

    <IntelSection
      :title="$t('intel.shipPlaces')"
      :source="sampleSource"
      :as-of="asOf"
      :loading="ship.loading"
      :failed="ship.failed"
      :insufficient="!ship.data?.systems.length"
    >
      <div v-if="ship.data" class="intel-columns">
        <div>
          <h3>{{ $t('intel.places') }}</h3>
          <ol class="intel-list">
            <li v-for="row in ship.data.systems" :key="row.id" class="intel-line">
              <span class="intel-grow">{{ systemName(row.id) }}</span>
              <span>{{ number(row.count) }}</span>
            </li>
          </ol>
        </div>
        <div>
          <h3>{{ $t('intel.regionsRecent') }}</h3>
          <ol class="intel-list">
            <li v-for="row in ship.data.regions" :key="row.id" class="intel-line">
              <span class="intel-grow">{{ regionName(row.id) }}</span>
              <span>{{ number(row.count) }}</span>
            </li>
          </ol>
        </div>
      </div>
    </IntelSection>

    <IntelSection
      v-if="kind !== 'character'"
      :title="$t('intel.shipPilots')"
      :source="sampleSource"
      :as-of="asOf"
      :loading="ship.loading"
      :failed="ship.failed"
      :insufficient="!ship.data?.pilots.length"
    >
      <ol v-if="ship.data" class="intel-list">
        <li v-for="row in ship.data.pilots" :key="row.id" class="intel-line">
          <IntelImage :id="row.id" category="characters" />
          <router-link class="intel-grow" :to="intelRoute('character', row.id)">
            {{ nameOf(row.id) }}
          </router-link>
          <span>{{ number(row.count) }}</span>
        </li>
      </ol>
    </IntelSection>

    <IntelRecent
      :id="id"
      :ship="type"
      :field="field"
      :kills="killsBlock"
      :source="sampleSource"
      :sample-note="sampleNote"
      :name-of="nameOf"
      :system-name="systemName"
      :security-of="securityOf"
    />
  </div>
</template>

<style scoped>
.intel-ship-large {
  width: 64px;
  height: 64px;
}
</style>
