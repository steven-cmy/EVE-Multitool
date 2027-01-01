<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { NPopover } from 'naive-ui';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import EntityLink from '@/shared/entity/EntityLink.vue';
import TypeImage from '@/shared/type/TypeImage.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { HISTORY_LIMIT, RECENT_DAYS } from '../domain/joins';
import IntelBio from './IntelBio.vue';
import IntelCorpRoster from './IntelCorpRoster.vue';
import IntelDoctrineFits from './IntelDoctrineFits.vue';
import IntelImage from './IntelImage.vue';
import IntelMemberCorps from './IntelMemberCorps.vue';
import IntelPanels from './IntelPanels.vue';
import IntelProfileActions from './IntelProfileActions.vue';
import IntelSearch from './IntelSearch.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute } from './route';
import { useCorpRoster } from './useCorpRoster';
import { useFormat } from './useFormat';
import { useIntelGroup, type GroupKind } from './useIntelGroup';
import { useMemberCorps } from './useMemberCorps';
import './intel.css';
import { keepOnBack } from '@/shared/back/pageMemory';

const { t } = useI18n();
const route = useRoute();
const kind = computed<GroupKind>(() =>
  route.name === 'intel-alliance' ? 'alliance' : 'corporation',
);
const id = computed(() => Number(route.params.id) || undefined);
const target = computed(() => (id.value ? { kind: kind.value, id: id.value } : undefined));
const lang = computed(() => useLanguageStore().getNameLang());

const {
  info,
  stats,
  kills,
  recent,
  doctrine,
  notFound,
  tops,
  resolveNames,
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
type MemberTab = 'joined' | 'left' | 'members';
const picked = ref<MemberTab>('joined');
keepOnBack('intel.members', picked);
watch([kind, id], () => (picked.value = 'joined'));
const memberTabs = computed(() => {
  const tabs: { key: MemberTab; label: string }[] = [
    { key: 'joined', label: t('intel.recentJoins') },
  ];
  const data = recent.value.data;
  // 军团页按击杀推断时没有离开名单
  if (kind.value === 'alliance' || !data || data.source === 'evewho') {
    tabs.push({ key: 'left', label: t('intel.recentDeparted') });
  }
  tabs.push({ key: 'members', label: t('intel.currentMembers') });
  return tabs;
});
const tab = computed({
  get: () =>
    memberTabs.value.some((entry) => entry.key === picked.value) ? picked.value : 'joined',
  set: (key) => (picked.value = key),
});
const onMembers = computed(() => tab.value === 'members');
const moves = computed(() => recent.value.data?.[tab.value === 'left' ? 'left' : 'joined'] ?? []);

const corporations = computed(() =>
  info.value.data?.kind === 'alliance' ? info.value.data.corporations : undefined,
);
const {
  sizes,
  named,
  read,
  complete,
  failed: sizeFailed,
  people,
} = useMemberCorps(corporations, onMembers, resolveNames);
/** ESI 不公开军团里有哪些角色，名单来自 EveWho */
const {
  members: roster,
  last: rosterPage,
  loading: rosterLoading,
  failed: rosterFailed,
  missing: rosterMissing,
  loadNext: loadMoreRoster,
} = useCorpRoster(
  computed(() => (kind.value === 'corporation' ? id.value : undefined)),
  onMembers,
);
const eveWhoSource = (stale?: boolean) =>
  stale ? `${t('intel.evewho')} · ${t('intel.cached')}` : t('intel.evewho');
const recentSource = computed(() => {
  const data = recent.value.data;
  if (data?.source !== 'evewho') return `${t('intel.killsDb')} + ESI`;
  return eveWhoSource(data.stale);
});
/** 成员这一块现在显示的内容：来源、时间和读取状态 */
const section = computed(() => {
  if (!onMembers.value) {
    const { data, at, loading, failed } = recent.value;
    return {
      source: recentSource.value,
      asOf: data?.fetchedAt ?? at,
      loading,
      failed,
      insufficient: !data?.checked,
    };
  }
  if (kind.value === 'alliance') {
    const { at, loading, failed } = info.value;
    return {
      source: 'ESI',
      asOf: at,
      loading: loading || (!!corporations.value && !named.value),
      failed,
    };
  }
  const page = rosterPage.value;
  return {
    source: eveWhoSource(page?.stale),
    asOf: page && page.fetchedAt * 1000,
    loading: !page && rosterLoading.value,
  };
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
              <p v-if="info.data.allianceSince" class="intel-muted">
                {{ $t('intel.allianceSince') }}: {{ date(info.data.allianceSince) }}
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
        <IntelBio
          v-if="info.data?.kind === 'corporation'"
          :text="info.data.description"
          :name="info.data.name"
          use="corporation"
        />
      </IntelSection>

      <IntelSection :title="$t('intel.memberSection')" v-bind="section">
        <template #head>
          <n-radio-group v-model:value="tab" size="small" name="intel-members">
            <n-radio-button v-for="entry in memberTabs" :key="entry.key" :value="entry.key">
              {{ entry.label }}
            </n-radio-button>
          </n-radio-group>
        </template>
        <template v-if="onMembers && kind === 'corporation'">
          <p v-if="rosterMissing" class="intel-muted">{{ $t('intel.rosterMissing') }}</p>
          <IntelCorpRoster
            v-else
            :key="id"
            :members="roster"
            :total="rosterPage?.total ?? 0"
            :loading="rosterLoading"
            :failed="rosterFailed"
            @more="loadMoreRoster"
          />
        </template>
        <IntelMemberCorps
          v-else-if="onMembers && corporations"
          :corporations="corporations"
          :sizes="sizes"
          :read="read"
          :complete="complete"
          :failed="sizeFailed"
          :people="people"
          :name-of="nameOf"
        />
        <template v-else-if="!onMembers && recent.data">
          <p class="intel-muted">
            {{ $t('help.sources') }}
            <HelpHint :label="$t('help.sources')">{{
              recent.data.source === 'evewho'
                ? $t('intel.evewhoNote')
                : kind === 'corporation'
                  ? $t('intel.joinsNote', { days: RECENT_DAYS })
                  : $t('intel.movesNote')
            }}</HelpHint>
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
          <p v-if="!moves.length" class="intel-muted">{{ $t('intel.none') }}</p>
          <ol v-else class="intel-timeline">
            <li v-for="row in moves" :key="row.id">
              <IntelImage :id="row.id" :category="`${member}s`" />
              <span class="intel-grow">
                <router-link :to="intelRoute(member, row.id)">{{ nameOf(row.id) }}</router-link>
                <small v-if="row.from" class="intel-muted intel-block">
                  <i18n-t keypath="intel.from" scope="global">
                    <template #name>
                      <EntityLink :kind="kind" :id="row.from" :name="nameOf(row.from)" />
                    </template>
                  </i18n-t>
                </small>
                <small v-if="row.to" class="intel-muted intel-block">
                  <i18n-t keypath="intel.movedTo" scope="global">
                    <template #name>
                      <EntityLink :kind="kind" :id="row.to" :name="nameOf(row.to)" />
                    </template>
                  </i18n-t>
                </small>
              </span>
              <n-tag v-if="row.guess" type="warning" size="small">{{ $t('intel.guess') }}</n-tag>
              <span>{{ date(row.date) }}</span>
            </li>
          </ol>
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
          <HelpHint v-if="doctrine.data" :label="$t('help.calc')">{{
            $t('intel.doctrineNote', { count: number(doctrine.data.sorties) })
          }}</HelpHint>
        </template>
        <template v-if="doctrine.data">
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
