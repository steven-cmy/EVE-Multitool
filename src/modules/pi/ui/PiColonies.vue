<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { SdeSystemSearchRow } from '@/core/sde';
import { getSystemRow, systemRowName } from '@/core/sde/industry';
import { SCOPE_PLANETS } from '@/core/esi/scopes';
import { usePiPrices } from '@/modules/pi/store/usePi';
import { useCharacterStore } from '@/modules/character';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { PriceBasis } from '@/shared/market/priceBasis';
import { colonyValue, summarizeColony, type PlanetsData } from '@/modules/pi/domain/colony';
import type { PiGraph } from '@/shared/planetary/graph';
import { planetKeyOfTypeID } from '@/shared/planetary/planets';
import LocationLink from '@/shared/location/LocationLink.vue';

const props = defineProps<{ graph: PiGraph; nameOf: (typeID: number) => string; basis: PriceBasis }>();
const i18n = useI18n();
const tokens = useTokenStore();
const store = useCharacterStore();
const lang = computed(() => useLanguageStore().getNameLang());

const character = computed(() => tokens.activeCharacter);
const granted = computed(() => character.value?.scopes.includes(SCOPE_PLANETS) ?? false);
const data = computed<PlanetsData | undefined>(() => (character.value ? store.data[character.value.id]?.planets : undefined));
const status = computed(() => (character.value ? store.statusOf(character.value.id, 'planets') : undefined));
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(timer));

watch(
  () => character.value?.id,
  (id) => {
    if (id) void store.load(id);
  },
  { immediate: true },
);

const waitSeconds = computed(() =>
  character.value ? Math.ceil(store.waitMs(character.value.id, 'planets', now.value) / 1000) : 0,
);
const refresh = () => character.value && store.refresh(character.value.id, 'planets');

const grantQuery = computed(() => ({
  character: character.value?.id,
  scope: [...(character.value?.scopes ?? []), SCOPE_PLANETS].join(' '),
  redirect: '/pi?tab=colonies',
}));

const summaries = computed(() =>
  data.value
    ? data.value.planets.map((planet) => ({
        planet,
        summary: summarizeColony(planet.planet_id, data.value!.details[planet.planet_id] ?? { pins: [] }, props.graph, now.value),
      }))
    : [],
);
const productIds = computed(() => {
  const ids = new Set<number>();
  for (const { summary } of summaries.value) {
    for (const e of summary.extractors) if (e.productTypeId) ids.add(e.productTypeId);
    for (const f of summary.factories) if (f.outputTypeId) ids.add(f.outputTypeId);
  }
  return [...ids];
});
const { prices } = usePiPrices(productIds, toRef(props, 'basis'));

const systemNames = ref<Record<number, SdeSystemSearchRow>>({});
const systemName = (id: number) => {
  const row = systemNames.value[id];
  return row ? systemRowName(row, lang.value) : String(id);
};
watch(
  () => data.value?.planets,
  async (planets) => {
    for (const p of planets ?? []) {
      if (systemNames.value[p.solar_system_id]) continue;
      const row = await getSystemRow(p.solar_system_id).catch(() => undefined);
      if (row) systemNames.value = { ...systemNames.value, [p.solar_system_id]: row };
    }
  },
  { immediate: true },
);

const totals = computed(() => {
  let extraction = 0;
  let factories = 0;
  for (const { summary } of summaries.value) {
    const v = colonyValue(summary, prices.value);
    extraction += v.extraction;
    factories += v.factories;
  }
  return { extraction, factories };
});
const rows = computed(() =>
  summaries.value.map(({ planet, summary }) => ({ planet, summary, value: colonyValue(summary, prices.value) })),
);
const planetTypeLabel = (type: string) => {
  const key = type.replace(/^planet_/, '').toLowerCase();
  return i18n.te(`pi.planet.${key}`) ? i18n.t(`pi.planet.${key}`) : type;
};
const typeIdOfPlanet = (type: string) => {
  void planetKeyOfTypeID;
  return type;
};
void typeIdOfPlanet;
const expiryText = (at: number | undefined, expired: boolean) =>
  at === undefined ? '—' : expired ? i18n.t('pi.colonies.expired') : new Date(at).toLocaleString(i18n.locale.value);
const hours = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} ${i18n.t('pi.colonies.days')}` : `${h.toFixed(1)} ${i18n.t('pi.colonies.hours')}`);
const num = (v: number, d = 0) => v.toLocaleString(i18n.locale.value, { maximumFractionDigits: d });
</script>

<template>
  <section class="pi-col">
    <div v-if="!character" class="pi-login">
      <p class="pi-note">{{ $t('pi.colonies.login') }}</p>
      <SSOLogin size="large" redirect="/pi?tab=colonies" />
    </div>
    <template v-else>
      <p v-if="!granted" class="pi-note">
        {{ $t('pi.colonies.needScope') }}
        <router-link :to="{ name: 'sso-login', query: grantQuery }">{{ $t('character.grant') }}</router-link>
      </p>
      <template v-else>
        <div class="pi-bar">
          <n-button size="small" type="primary" :loading="status?.loading" :disabled="waitSeconds > 0" @click="refresh">
            {{ waitSeconds > 0 ? $t('pi.colonies.wait', { seconds: waitSeconds }) : $t('pi.colonies.refresh') }}
          </n-button>
          <span v-if="status?.updatedAt" class="pi-note">
            {{ $t('character.updated', { time: new Date(status.updatedAt).toLocaleString(i18n.locale.value) }) }}
          </span>
          <span v-else class="pi-note">{{ $t('character.never') }}</span>
        </div>
        <p v-if="status?.error" class="pi-note pi-warn" role="alert">
          <template v-if="status.error === 'rateLimited'">
            {{ $t('character.errors.rateLimited', { seconds: status.retryAfterSeconds ?? 60 }) }}
          </template>
          <template v-else>{{ $t(`character.errors.${status.error}`) }}</template>
        </p>
        <p v-if="data && data.planets.length === 0" class="pi-note">{{ $t('pi.colonies.none') }}</p>
        <template v-if="rows.length">
          <div class="pi-stats">
            <div class="pi-stat">
              <span>{{ $t('pi.colonies.extractionValue') }}</span>
              <strong><PriceText :value="totals.extraction" /></strong>
            </div>
            <div class="pi-stat">
              <span>{{ $t('pi.colonies.factoryValue') }}</span>
              <strong><PriceText :value="totals.factories" /></strong>
            </div>
          </div>
          <p class="pi-note">{{ $t('pi.colonies.overlap') }}</p>
          <div v-for="row in rows" :key="row.planet.planet_id" class="pi-planet-card">
            <h3>
              {{ planetTypeLabel(row.planet.planet_type) }} · <LocationLink star-map :name="systemName(row.planet.solar_system_id)" :system-id="row.planet.solar_system_id" />
              <small>{{ $t('pi.colonies.upgrade', { level: row.planet.upgrade_level }) }} · {{ $t('pi.colonies.pins', { count: row.planet.num_pins }) }}</small>
            </h3>
            <div class="pi-table-wrap">
              <table class="pi-table">
                <thead>
                  <tr>
                    <th>{{ $t('pi.colonies.extractor') }}</th>
                    <th class="num">{{ $t('pi.colonies.heads') }}</th>
                    <th class="num">{{ $t('pi.colonies.qty') }}</th>
                    <th>{{ $t('pi.colonies.expiry') }}</th>
                    <th class="num">{{ $t('pi.colonies.remaining') }}</th>
                    <th class="num">{{ $t('pi.colonies.rateNow') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="e in row.summary.extractors" :key="e.pinId">
                    <td><TypeLabel v-if="e.productTypeId" :type-id="e.productTypeId" :name="nameOf(e.productTypeId)" /><span v-else>—</span></td>
                    <td class="num">{{ e.heads }}</td>
                    <td class="num">{{ e.qtyPerCycle ?? '—' }} / {{ e.cycleTimeSeconds ? e.cycleTimeSeconds / 60 : '—' }} min</td>
                    <td>{{ expiryText(e.expiresAt, e.expired) }}</td>
                    <td class="num">{{ e.expired ? '—' : hours(e.remainingHours) }}</td>
                    <td class="num">{{ num(e.perHourNow) }}</td>
                  </tr>
                  <tr v-if="!row.summary.extractors.length"><td colspan="6" class="pi-muted">—</td></tr>
                </tbody>
              </table>
            </div>
            <ul v-if="row.summary.factories.length" class="pi-fac">
              <li v-for="f in row.summary.factories" :key="f.pinId">
                <TypeLabel v-if="f.outputTypeId" :type-id="f.outputTypeId" :name="nameOf(f.outputTypeId)" />
                × {{ num(f.perHour, 2) }} / {{ $t('pi.colonies.hourUnit') }}
              </li>
            </ul>
            <p class="pi-note">
              {{ $t('pi.colonies.planetValue', { extraction: num(row.value.extraction), factories: num(row.value.factories) }) }}
            </p>
          </div>
          <p class="pi-note">
            <n-tag size="tiny" type="warning" :bordered="false">{{ $t('pi.estimate') }}</n-tag>
            {{ $t('pi.colonies.note') }}
          </p>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
.pi-col {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}
.pi-bar {
  display: flex;
  gap: var(--s3);
  align-items: center;
  flex-wrap: wrap;
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-warn {
  color: var(--warn, var(--muted));
}
.pi-muted {
  color: var(--muted);
}
.pi-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: var(--s3);
}
.pi-stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
}
.pi-stat strong {
  color: var(--text);
}
.pi-planet-card {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: 6px;
  min-width: 0;
}
.pi-planet-card h3 {
  margin: 0;
  font-size: var(--t-md, 1rem);
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: baseline;
}
.pi-planet-card small {
  color: var(--muted);
  font-weight: normal;
}
.pi-table-wrap {
  overflow-x: auto;
  max-width: 100%;
}
.pi-table {
  border-collapse: collapse;
  width: 100%;
  min-width: 560px;
  font-size: var(--t-sm);
}
.pi-table th,
.pi-table td {
  padding: var(--s2) var(--s3);
  text-align: left;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.pi-table .num {
  text-align: right;
}
.pi-fac {
  margin: 0;
  padding-left: 1.2em;
  font-size: var(--t-sm);
}
</style>
