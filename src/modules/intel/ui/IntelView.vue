<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { chanceOdds } from '../domain/stats';
import IntelImage from './IntelImage.vue';
import IntelPanels from './IntelPanels.vue';
import IntelSearch from './IntelSearch.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute } from './route';
import { useFormat } from './useFormat';
import { useIntel } from './useIntel';
import './intel.css';

const { t } = useI18n();
const route = useRoute();

const id = computed(() => Number(route.params.id) || undefined);
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');
const {
  character,
  history,
  stats,
  kills,
  similar,
  notFound,
  employment,
  tops,
  nameOf,
  systemName,
  regionName,
  areaName,
} = useIntel(id, lang);

const { number, percent, date } = useFormat();
/** 这处地方有多大比例的其他候选人也去过 */
const shareText = (baseline: { unitId: number; share: number }[], unit: number) => {
  const share = baseline.find((entry) => entry.unitId === unit)?.share;
  return share === undefined ? '' : `${number(share * 100, 1)}%`;
};
const chanceText = (chance: number) => {
  const { rare, x } = chanceOdds(chance);
  return rare ? t('intel.chanceRare', { limit: number(x) }) : t('intel.chance', { x: number(x) });
};

const age = computed(() => {
  const birthday = character.value.data?.birthday;
  if (!birthday) return '';
  const years = (Date.now() - Date.parse(birthday)) / (365.25 * 86_400_000);
  return t('intel.ageValue', { years: number(years, 1), date: date(birthday) });
});
</script>

<template>
  <div class="intel">
    <IntelSearch :failed="notFound" :hint="!id" />

    <template v-if="id && !notFound">
      <IntelSection
        :title="$t('intel.profile')"
        source="ESI"
        :as-of="character.at"
        :loading="character.loading"
        :failed="character.failed"
      >
        <div v-if="character.data" class="intel-head">
          <IntelImage :id="id" category="characters" :size="128" />
          <div>
            <h2>{{ character.data.name }}</h2>
            <p class="intel-line">
              <IntelImage :id="character.data.corporation_id" category="corporations" />
              <router-link :to="intelRoute('corporation', character.data.corporation_id)">
                {{ nameOf(character.data.corporation_id) }}
              </router-link>
            </p>
            <p v-if="character.data.alliance_id" class="intel-line">
              <IntelImage :id="character.data.alliance_id" category="alliances" />
              <router-link :to="intelRoute('alliance', character.data.alliance_id)">
                {{ nameOf(character.data.alliance_id) }}
              </router-link>
            </p>
            <p class="intel-muted">{{ $t('intel.age') }}: {{ age }}</p>
            <p class="intel-muted">
              {{ $t('intel.security') }}: {{ number(character.data.security_status ?? 0, 1) }}
            </p>
          </div>
        </div>
      </IntelSection>

      <IntelSection
        :title="$t('intel.history')"
        source="ESI"
        :as-of="history.at"
        :loading="history.loading"
        :failed="history.failed"
        :insufficient="!employment.length"
      >
        <ol class="intel-timeline">
          <li v-for="entry in employment" :key="entry.start">
            <IntelImage :id="entry.corporationID" category="corporations" />
            <span class="intel-grow">
              <router-link :to="intelRoute('corporation', entry.corporationID)">
                {{ nameOf(entry.corporationID) }}
              </router-link>
              <small class="intel-muted intel-block">
                {{ date(entry.start) }} → {{ entry.end ? date(entry.end) : $t('intel.now') }}
              </small>
            </span>
            <strong>{{ $t('intel.days', { days: number(entry.days) }) }}</strong>
          </li>
        </ol>
      </IntelSection>

      <IntelPanels
        :id="id"
        field="characterID"
        :stats="stats"
        :kills="kills"
        :tops="tops"
        :name-of="nameOf"
        :system-name="systemName"
        :region-name="regionName"
      />

      <IntelSection
        class="intel-wide"
        :title="$t('intel.similar')"
        :source="$t('intel.killsDb')"
        :as-of="similar.at"
        :loading="similar.loading"
        :failed="similar.failed"
        :insufficient="!similar.data?.candidatesTested"
      >
        <template #head>
          <n-tag size="small">{{ $t('intel.secondEvidence') }}</n-tag>
          <n-tag type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
        </template>
        <template v-if="similar.data">
          <p>{{ $t('intel.similarEvidence') }}</p>
          <p class="intel-muted">{{ $t('intel.similarHow') }}</p>
          <p class="intel-muted">
            {{
              $t('intel.similarScope', {
                days: number(similar.data.windowDays),
                count: number(similar.data.candidatesTested),
              })
            }}
          </p>
          <p v-if="!similar.data.results.length" class="intel-muted">
            {{ $t('intel.noCandidates') }}
          </p>
          <ol v-else class="intel-list">
            <li v-for="row in similar.data.results" :key="row.characterId" class="intel-pilot">
              <div class="intel-line intel-wrap">
                <IntelImage :id="row.characterId" category="characters" />
                <router-link
                  class="intel-grow"
                  :to="{ name: 'intel', params: { id: row.characterId } }"
                >
                  {{ nameOf(row.characterId) }}
                </router-link>
                <n-tag type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
                <span>
                  {{
                    $t('intel.sharedAreas', {
                      k: number(row.sharedAreas.length),
                      systems: number(row.systems.length),
                    })
                  }}
                </span>
                <span>{{ $t('intel.sameDays', { days: number(row.sameDays) }) }}</span>
                <span>{{ chanceText(row.chance) }}</span>
                <span>{{ $t('intel.timeOverlap') }} {{ percent(row.hourSimilarity) }}</span>
              </div>
              <details>
                <summary class="intel-muted">{{ $t('intel.details') }}</summary>
                <table class="intel-table">
                  <thead>
                    <tr>
                      <th>{{ $t('intel.area') }}</th>
                      <th>{{ $t('intel.residents') }}</th>
                      <th>{{ $t('intel.share') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="place in row.sharedAreas" :key="`${place.kind}-${place.id}`">
                      <td>
                        {{ areaName(place) }}
                        <small
                          v-if="place.kind === 'constellation'"
                          class="intel-muted intel-block"
                        >
                          {{ place.systems.map(systemName).join(', ') }}
                        </small>
                      </td>
                      <td>{{ number(place.pilots) }}</td>
                      <td>{{ shareText(row.baseline, place.id) }}</td>
                    </tr>
                  </tbody>
                </table>
              </details>
            </li>
          </ol>
        </template>
      </IntelSection>
    </template>
  </div>
</template>
