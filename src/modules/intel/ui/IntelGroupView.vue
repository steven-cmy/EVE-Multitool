<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { NPopover } from 'naive-ui';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import TypeImage from '@/shared/type/TypeImage.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { HISTORY_LIMIT, RECENT_DAYS } from '../domain/joins';
import IntelBio from './IntelBio.vue';
import IntelDoctrineFits from './IntelDoctrineFits.vue';
import IntelImage from './IntelImage.vue';
import IntelPanels from './IntelPanels.vue';
import IntelProfileActions from './IntelProfileActions.vue';
import IntelSearch from './IntelSearch.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute } from './route';
import { useFormat } from './useFormat';
import { useIntelGroup, type GroupKind } from './useIntelGroup';
import './intel.css';

const { t } = useI18n();
const route = useRoute();
const kind = computed<GroupKind>(() =>
  route.name === 'intel-alliance' ? 'alliance' : 'corporation',
);
const id = computed(() => Number(route.params.id) || undefined);
const target = computed(() => (id.value ? { kind: kind.value, id: id.value } : undefined));
const lang = computed(() => useLanguageStore().getShortLocale() ?? 'en');

const {
  info,
  stats,
  kills,
  recent,
  doctrine,
  notFound,
  tops,
  nameOf,
  systemName,
  regionName,
  regionOf,
  securityOf,
} = useIntelGroup(target, lang);
const { number, date } = useFormat();
const { nameOf: typeName } = useTypeNames();

/** 军团页列人，联盟页列军团 */
const member = computed(() => (kind.value === 'corporation' ? 'character' : 'corporation'));
const moves = computed(() => {
  const data = recent.value.data;
  if (!data) return [];
  const list = [{ key: 'joined', rows: data.joined }];
  if (kind.value === 'alliance' || data.source === 'evewho') list.push({ key: 'left', rows: data.left });
  return list;
});
const recentSource = computed(() => {
  const data = recent.value.data;
  if (data?.source !== 'evewho') return `${t('intel.killsDb')} + ESI`;
  return data.stale ? `${t('intel.evewho')} · ${t('intel.cached')}` : t('intel.evewho');
});
</script>

<template>
  <div class="intel">
    <IntelSearch :failed="notFound" />

    <template v-if="id && !notFound">
      <IntelSection
        :title="$t(kind === 'alliance' ? 'intel.allianceProfile' : 'intel.corpProfile')"
        source="ESI"
        :as-of="info.at"
        :loading="info.loading"
        :failed="info.failed"
      >
        <template #head><IntelProfileActions :kind="kind" :id="id" /></template>
        <div v-if="info.data" class="intel-head">
          <IntelImage :id="id" :category="`${kind}s`" :size="128" />
          <div>
            <h2>{{ info.data.name }} [{{ info.data.ticker }}]</h2>
            <p v-if="info.data.date_founded" class="intel-muted">
              {{ $t('intel.founded') }}: {{ date(info.data.date_founded) }}
            </p>
            <template v-if="info.data.kind === 'corporation'">
              <p class="intel-muted">
                {{ $t('intel.members') }}: {{ number(info.data.member_count) }}
              </p>
              <p v-if="info.data.ceo_id" class="intel-line">
                {{ $t('intel.ceo') }}
                <router-link :to="intelRoute('character', info.data.ceo_id)">
                  {{ nameOf(info.data.ceo_id) }}
                </router-link>
              </p>
              <p v-if="info.data.alliance_id" class="intel-line">
                <IntelImage :id="info.data.alliance_id" category="alliances" />
                <router-link :to="intelRoute('alliance', info.data.alliance_id)">
                  {{ nameOf(info.data.alliance_id) }}
                </router-link>
              </p>
            </template>
            <template v-else>
              <p class="intel-muted">
                {{ $t('intel.corporations') }}: {{ number(info.data.corporations.length) }}
              </p>
              <p v-if="info.data.executor_corporation_id" class="intel-line">
                {{ $t('intel.executor') }}
                <router-link :to="intelRoute('corporation', info.data.executor_corporation_id)">
                  {{ nameOf(info.data.executor_corporation_id) }}
                </router-link>
              </p>
            </template>
          </div>
        </div>
        <IntelBio v-if="info.data?.kind === 'corporation'" :text="info.data.description" />
      </IntelSection>

      <IntelSection
        :title="$t('intel.recentJoins')"
        :source="recentSource"
        :as-of="recent.data?.fetchedAt ?? recent.at"
        :loading="recent.loading"
        :failed="recent.failed"
        :insufficient="!recent.data?.checked"
      >
        <template v-if="recent.data">
          <p v-if="recent.data.source === 'evewho'" class="intel-muted">
            {{ $t('intel.evewhoNote') }}
          </p>
          <p v-else class="intel-muted">
            {{
              kind === 'corporation'
                ? $t('intel.joinsNote', { days: RECENT_DAYS })
                : $t('intel.movesNote')
            }}
          </p>
          <p v-if="recent.data.pending" class="intel-muted">
            {{
              $t('intel.filling', {
                done: number(recent.data.checked - recent.data.pending),
                total: number(recent.data.checked),
              })
            }}
          </p>
          <p v-if="recent.data.skipped" class="intel-muted">
            {{ $t('intel.joinsSkipped', { limit: HISTORY_LIMIT, count: recent.data.skipped }) }}
          </p>
          <p v-if="recent.data.failed" class="intel-muted">
            {{ $t('intel.failedCount', { count: recent.data.failed }) }}
          </p>
          <div v-for="list in moves" :key="list.key">
            <h3 v-if="kind === 'alliance'">
              {{ $t(list.key === 'left' ? 'intel.recentLeft' : 'intel.recentCorps') }}
            </h3>
            <h3 v-else-if="recent.data.source === 'evewho'">
              {{ $t(list.key === 'left' ? 'intel.recentDeparted' : 'intel.recentJoins') }}
            </h3>
            <p v-if="!list.rows.length" class="intel-muted">{{ $t('intel.none') }}</p>
            <ol v-else class="intel-timeline">
              <li v-for="row in list.rows" :key="row.id">
                <IntelImage :id="row.id" :category="`${member}s`" />
                <span class="intel-grow">
                  <router-link :to="intelRoute(member, row.id)">{{ nameOf(row.id) }}</router-link>
                  <small v-if="row.from" class="intel-muted intel-block">
                    {{ $t('intel.from', { name: nameOf(row.from) }) }}
                  </small>
                  <small v-if="row.to" class="intel-muted intel-block">
                    {{ $t('intel.movedTo', { name: nameOf(row.to) }) }}
                  </small>
                </span>
                <n-tag v-if="row.guess" type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
                <span>{{ date(row.date) }}</span>
              </li>
            </ol>
          </div>
        </template>
      </IntelSection>

      <IntelSection
        class="intel-wide"
        :title="$t('intel.doctrines')"
        :source="$t('intel.killsDb')"
        :as-of="doctrine.at"
        :loading="doctrine.loading"
        :failed="doctrine.failed"
        :insufficient="!doctrine.data?.list.length"
      >
        <template #head>
          <n-tag type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
        </template>
        <template v-if="doctrine.data">
          <p class="intel-muted">
            {{ $t('intel.doctrineNote', { count: number(doctrine.data.sorties) }) }}
          </p>
          <div class="intel-columns">
            <article v-for="(entry, index) in doctrine.data.list" :key="index">
              <h3>
                #{{ index + 1 }}
                <n-tag type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
              </h3>
              <p class="intel-muted">
                {{ $t('intel.avgSize', { count: number(entry.pilots, 1) }) }} ·
                {{ $t('intel.times', { count: number(entry.times) }) }} ·
                {{ $t('intel.attendance', { count: number(entry.attendance) }) }} ·
                {{ $t('intel.lastSeen', { date: date(entry.lastAt) }) }}
              </p>
              <template
                v-for="part in [
                  { key: 'mainShips', ships: entry.main },
                  { key: 'supportShips', ships: entry.support },
                ]"
                :key="part.key"
              >
                <h4 v-if="part.ships.length">{{ $t(`intel.${part.key}`) }}</h4>
                <ol class="intel-list">
                  <li v-for="ship in part.ships" :key="ship.typeID">
                    <TypeImage :typeid="ship.typeID" class="intel-ship" />
                    <span class="intel-grow">
                      <n-popover trigger="click" scrollable style="max-height: 50vh">
                        <template #trigger>
                          <button type="button" class="intel-doctrine-ship">
                            {{ typeName(ship.typeID) }}
                          </button>
                        </template>
                        <IntelDoctrineFits
                          :kills="kills.data?.kills ?? []"
                          :kind="kind"
                          :id="id"
                          :ship="ship.typeID"
                          :members="entry.members"
                        />
                      </n-popover>
                      <small v-if="ship.role !== 'line'" class="intel-muted">
                        {{ $t(`intel.role.${ship.role}`) }}
                      </small>
                    </span>
                    <strong>×{{ number(ship.average, 1) }}</strong>
                  </li>
                </ol>
              </template>
              <p>
                <router-link :to="{ name: 'battle-report', query: { kill: entry.killmailID } }">
                  {{ $t('intel.example') }}
                </router-link>
              </p>
            </article>
          </div>
        </template>
      </IntelSection>

      <IntelPanels
        :id="id"
        :field="`${kind}ID`"
        :stats="stats"
        :kills="kills"
        :tops="tops"
        :name-of="nameOf"
        :system-name="systemName"
        :region-name="regionName"
        :region-of="regionOf"
        :security-of="securityOf"
      />
    </template>
  </div>
</template>

<style scoped>
.intel-doctrine-ship {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-decoration: underline dotted;
  cursor: pointer;
}
</style>
