<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { chanceOdds } from '../domain/stats';
import LocationLink from '@/shared/location/LocationLink.vue';
import IntelBio from './IntelBio.vue';
import IntelImage from './IntelImage.vue';
import IntelPanels from './IntelPanels.vue';
import IntelProfileActions from './IntelProfileActions.vue';
import IntelSearch from './IntelSearch.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute } from './route';
import { useFormat } from './useFormat';
import { useIntel } from './useIntel';
import './intel.css';

const { t } = useI18n();
const route = useRoute();

const id = computed(() => Number(route.params.id) || undefined);
const lang = computed(() => useLanguageStore().getNameLang());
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
  regionOf,
  securityOf,
} = useIntel(id, lang);

const { number, percent, date } = useFormat();
const averageResidents = (systems: { residents: number }[]) =>
  Math.round(systems.reduce((sum, s) => sum + s.residents, 0) / Math.max(1, systems.length));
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
        <template #head><IntelProfileActions kind="character" :id="id" /></template>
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
        <IntelBio
          v-if="character.data"
          :text="character.data.description"
          :name="character.data.name"
          use="bio"
        />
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
        :region-of="regionOf"
        :security-of="securityOf"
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
          <HelpHint v-if="similar.data" :label="$t('help.calc')"
            ><p>{{ $t('intel.similarEvidence') }}</p>
            <p>{{ $t('intel.similarHow') }}</p>
            <p>
              {{
                $t('intel.similarScope', {
                  days: number(similar.data.windowDays),
                  count: number(similar.data.candidatesTested),
                })
              }}
            </p></HelpHint
          >
        </template>
        <template v-if="similar.data">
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
                    $t('intel.sharedSystems', {
                      k: number(row.systems.length),
                      residents: number(averageResidents(row.systems)),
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
                      <th>{{ $t('intel.system') }}</th>
                      <th>{{ $t('intel.residents') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="place in row.systems" :key="place.systemId">
                      <td>
                        <LocationLink
                          star-map
                          :name="systemName(place.systemId)"
                          :system-id="place.systemId"
                        />
                      </td>
                      <td>{{ number(place.residents) }}</td>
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
