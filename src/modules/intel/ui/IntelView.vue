<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeImage from '@/shared/type/TypeImage.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { IntelError, resolveCharacterId, WINDOW_DAYS } from '../domain/api';
import { activityHeatmap, associations, chanceOdds, gangProfile, MIN_KILLS } from '../domain/stats';
import IntelHeatmap from './IntelHeatmap.vue';
import IntelImage from './IntelImage.vue';
import IntelSection from './IntelSection.vue';
import { useIntel } from './useIntel';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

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
} = useIntel(id, lang);
const { nameOf: typeName } = useTypeNames();

const input = ref('');
const searching = ref(false);
const searchError = ref<'notFound' | 'request'>();
watch(id, () => (searchError.value = undefined));

const search = async () => {
  if (!input.value.trim() || searching.value) return;
  searching.value = true;
  searchError.value = undefined;
  try {
    await router.push({ name: 'intel', params: { id: await resolveCharacterId(input.value) } });
  } catch (error) {
    searchError.value = error instanceof IntelError ? error.kind : 'request';
  } finally {
    searching.value = false;
  }
};

const number = (value: number, digits = 0) =>
  new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(value);
const isk = (value: number) =>
  new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 }).format(
    value,
  );
const percent = (share: number) =>
  new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 0 }).format(share);
const date = (value: string | number) => new Date(value).toISOString().slice(0, 10);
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

const combat = computed(() => {
  const data = stats.value.data;
  const destroyed = data?.shipsDestroyed ?? 0;
  const lost = data?.shipsLost ?? 0;
  return data && destroyed + lost >= MIN_KILLS ? { ...data, destroyed, lost } : undefined;
});

const sample = computed(() => kills.value.data);
const gang = computed(() => sample.value && gangProfile(sample.value.kills, id.value!));
const relations = computed(() => sample.value && associations(sample.value.kills, id.value!));
const heat = computed(() =>
  sample.value && sample.value.kills.length >= MIN_KILLS
    ? activityHeatmap(sample.value.kills)
    : undefined,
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

const relationColumns = computed(() =>
  relations.value
    ? (['allies', 'targets'] as const).map((side) => ({
        side,
        groups: (['characters', 'corporations', 'alliances'] as const).map((kind) => ({
          kind,
          rows: relations.value![side][kind],
        })),
      }))
    : [],
);
</script>

<template>
  <div class="intel">
    <section class="panel intel-wide">
      <header class="panel-head">
        <span class="panel-kicker">{{ $t('intel.kicker') }}</span>
        <h1>{{ $t('intel.title') }}</h1>
      </header>
      <div class="panel-body">
        <form class="intel-search" @submit.prevent="search">
          <n-input v-model:value="input" :placeholder="$t('intel.placeholder')" clearable />
          <n-button attr-type="submit" type="primary" :loading="searching">
            {{ $t('intel.search') }}
          </n-button>
        </form>
        <p v-if="searchError || notFound" class="intel-muted">
          {{ $t(searchError === 'request' ? 'intel.loadFailed' : 'intel.notFound') }}
        </p>
        <p v-else-if="!id" class="intel-muted">{{ $t('intel.hint') }}</p>
      </div>
    </section>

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
              {{ nameOf(character.data.corporation_id) }}
            </p>
            <p v-if="character.data.alliance_id" class="intel-line">
              <IntelImage :id="character.data.alliance_id" category="alliances" />
              {{ nameOf(character.data.alliance_id) }}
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
              {{ nameOf(entry.corporationID) }}
              <small class="intel-muted intel-block">
                {{ date(entry.start) }} → {{ entry.end ? date(entry.end) : $t('intel.now') }}
              </small>
            </span>
            <strong>{{ $t('intel.days', { days: number(entry.days) }) }}</strong>
          </li>
        </ol>
      </IntelSection>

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
            <dd>
              {{ percent(gang.soloShare) }} ({{ number(gang.solo) }}/{{ number(gang.kills) }})
            </dd>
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
        :source="$t('intel.allTime', { source: 'zKillboard' })"
        :as-of="stats.at"
        :loading="stats.loading"
        :failed="stats.failed"
        :insufficient="!tops.ships.length"
      >
        <ol class="intel-list">
          <li v-for="ship in tops.ships" :key="ship.id">
            <TypeImage :typeid="ship.id" class="intel-ship" />
            <span class="intel-grow">{{ typeName(ship.id) }}</span>
            <strong>{{ number(ship.count) }}</strong>
          </li>
        </ol>
      </IntelSection>

      <IntelSection
        :title="$t('intel.places')"
        :source="$t('intel.allTime', { source: 'zKillboard' })"
        :as-of="stats.at"
        :loading="stats.loading"
        :failed="stats.failed"
        :insufficient="!tops.systems.length"
      >
        <div class="intel-columns">
          <div>
            <h3>{{ $t('intel.systems') }}</h3>
            <ol class="intel-list">
              <li v-for="system in tops.systems" :key="system.id">
                <span class="intel-grow">{{ systemName(system.id) }}</span>
                <strong>{{ number(system.count) }}</strong>
              </li>
            </ol>
          </div>
          <div>
            <h3>{{ $t('intel.regions') }}</h3>
            <ol class="intel-list">
              <li v-for="region in tops.regions" :key="region.id">
                <span class="intel-grow">{{ regionName(region.id) }}</span>
                <strong>{{ number(region.count) }}</strong>
              </li>
            </ol>
          </div>
        </div>
      </IntelSection>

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
                  <router-link
                    v-if="group.kind === 'characters'"
                    class="intel-grow"
                    :to="{ name: 'intel', params: { id: row.id } }"
                  >
                    {{ nameOf(row.id) }}
                  </router-link>
                  <span v-else class="intel-grow">{{ nameOf(row.id) }}</span>
                  <strong>{{ number(row.count) }}</strong>
                </li>
              </ol>
            </div>
          </div>
        </div>
        <p class="intel-muted">{{ sampleNote }}</p>
      </IntelSection>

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
          <n-tag type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
        </template>
        <template v-if="similar.data">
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
                <span>{{ $t('intel.sharedDays', { k: number(row.sharedDays) }) }}</span>
                <span>{{ chanceText(row.chance) }}</span>
                <span>{{ $t('intel.timeOverlap') }} {{ percent(row.hourSimilarity) }}</span>
              </div>
              <details>
                <summary class="intel-muted">{{ $t('intel.details') }}</summary>
                <table class="intel-table">
                  <thead>
                    <tr>
                      <th>{{ $t('intel.date') }}</th>
                      <th>{{ $t('intel.system') }}</th>
                      <th>{{ $t('intel.pilotsThatDay') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="place in row.shared" :key="`${place.day}-${place.systemId}`">
                      <td>{{ place.day }}</td>
                      <td>{{ systemName(place.systemId) }}</td>
                      <td>{{ number(place.pilots) }}</td>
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

<style scoped>
.intel {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s7);
  align-items: stretch;
}
.intel-wide {
  grid-column: 1 / -1;
}
@media (max-width: 900px) {
  .intel {
    grid-template-columns: minmax(0, 1fr);
  }
}
.intel-search {
  display: flex;
  gap: var(--s5);
  max-width: 520px;
}
.intel-muted {
  color: var(--muted);
}
.intel-block {
  display: block;
}
.intel-head {
  display: flex;
  gap: var(--s7);
  flex-wrap: wrap;
}
.intel-line {
  display: flex;
  align-items: center;
  gap: var(--s3);
}
.intel-timeline,
.intel-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.intel-timeline {
  max-height: 360px;
  overflow-y: auto;
}
.intel-timeline li,
.intel-list li {
  display: flex;
  align-items: center;
  gap: var(--s5);
  padding: var(--s3) 0;
  border-bottom: 1px solid var(--line);
}
.intel-grow {
  flex: 1;
  min-width: 0;
}
.intel-list li.intel-pilot {
  display: block;
}
.intel-wrap {
  flex-wrap: wrap;
}
.intel-ship {
  width: 32px;
  height: 32px;
}
.intel-stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: var(--s5);
  margin: 0;
}
.intel-stats dt {
  color: var(--muted);
  font-size: var(--t-xs);
}
.intel-stats dd {
  margin: 0;
  font-size: var(--t-lg);
  font-variant-numeric: tabular-nums;
}
.intel-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--s7);
}
.intel-table {
  width: 100%;
  border-collapse: collapse;
}
.intel-table th,
.intel-table td {
  text-align: left;
  padding: var(--s3) var(--s5);
  border-bottom: 1px solid var(--line);
}
</style>
