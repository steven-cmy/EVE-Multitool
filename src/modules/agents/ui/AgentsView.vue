<template>
  <AgentsShell
    section="search"
    :loading="!data || (!jumps && !graphError)"
    :error="data ? graphError : error"
    @retry="retry"
  >
    <div class="agents-filters">
      <div class="agents-first">
        <n-input
          :value="filter.q"
          size="small"
          clearable
          class="agents-search"
          :placeholder="$t('agents.filter.search')"
          :input-props="{ 'aria-label': $t('agents.filter.search') }"
          @update:value="(q: string) => update({ q })"
        />
        <button
          type="button"
          class="switch switch-main"
          data-test="only-locator"
          :aria-pressed="filter.locator"
          @click="update({ locator: !filter.locator })"
        >
          <AgentMark mark="locator" />{{ $t('agents.filter.locator') }}
        </button>
        <button
          type="button"
          class="switch"
          data-test="only-open"
          :aria-pressed="filter.open"
          @click="toggleOpen"
        >
          {{ $t('agents.filter.open') }}
        </button>
        <button
          type="button"
          class="switch"
          data-test="only-space"
          :aria-pressed="filter.space"
          @click="update({ space: !filter.space })"
        >
          {{ $t('agents.filter.space') }}
        </button>
      </div>
      <ToggleChips
        :label="$t('agents.filter.kind')"
        :options="kindOptions"
        :selected="filter.kinds"
        @toggle="(kind) => update({ kinds: flip(filter.kinds, kind) })"
      >
        <template #icon="{ value }"><AgentMark v-if="isMark(value)" :mark="value" /></template>
      </ToggleChips>
      <ToggleChips
        :label="$t('agents.filter.level')"
        :options="levelOptions"
        :selected="filter.levels"
        @toggle="(level) => update({ levels: flip(filter.levels, level) })"
      />
      <ToggleChips
        :label="$t('agents.filter.security')"
        :options="securityOptions"
        :selected="filter.securities"
        @toggle="(security) => update({ securities: flip(filter.securities, security) })"
      />
      <ToggleChips
        :label="$t('agents.filter.division')"
        :options="divisionOptions"
        :selected="filter.divisions"
        @toggle="(id) => update({ divisions: flip(filter.divisions, id) })"
      />
      <div class="agents-selects">
        <label>
          <span class="muted">{{ $t('agents.filter.faction') }}</span>
          <n-select
            :value="filter.faction ?? null"
            :options="factionOptions"
            :filter="filterByName"
            size="small"
            filterable
            clearable
            placeholder=""
            data-test="faction"
            @update:value="chooseFaction"
          />
        </label>
        <label>
          <span class="muted">{{ $t('agents.filter.corporation') }}</span>
          <n-select
            :value="filter.corp ?? null"
            :options="corporationOptions"
            :filter="filterByName"
            size="small"
            filterable
            clearable
            placeholder=""
            data-test="corporation"
            @update:value="(id: number | null) => update({ corp: id ?? undefined })"
          />
        </label>
        <label>
          <span class="muted">{{ $t('agents.filter.from') }}</span>
          <SystemSelect :model-value="origin" @update:model-value="(from) => update({ from })" />
        </label>
      </div>
    </div>

    <div class="agents-count">
      <span role="status" data-test="total">{{
        $t('agents.total', { count: number(found.rows.length) })
      }}</span>
      <span v-if="found.hidden" class="muted" data-test="hidden">{{
        $t('agents.hidden', { count: number(found.hidden) })
      }}</span>
      <n-button v-if="filter.all" size="tiny" @click="update({ all: false })">{{
        $t('agents.hideHidden')
      }}</n-button>
      <n-button
        v-else-if="found.hidden"
        size="tiny"
        data-test="show-hidden"
        @click="update({ all: true })"
        >{{ $t('agents.showHidden') }}</n-button
      >
      <n-tag v-if="filter.station" size="small" closable @close="update({ station: undefined })">{{
        stationName(filter.station, lang) ?? filter.station
      }}</n-tag>
      <n-tag v-if="filter.system" size="small" closable @close="update({ system: undefined })">{{
        systemName(filter.system)
      }}</n-tag>
      <n-tag
        v-if="filter.site"
        size="small"
        closable
        data-test="site"
        @close="update({ site: undefined })"
        >{{ chosenSite ? siteName(chosenSite) : filter.site }}</n-tag
      >
      <n-button v-if="Object.keys(filterQuery(filter)).length" size="tiny" @click="reset">{{
        $t('agents.filter.reset')
      }}</n-button>
      <AccessHint :access="access" />
      <n-radio-group
        :value="filter.view"
        size="small"
        class="agents-view"
        :aria-label="$t('agents.view.label')"
        @update:value="(view: AgentView) => update({ view })"
      >
        <n-radio-button
          v-for="view in VIEWS"
          :key="view"
          :value="view"
          :data-test="`view-${view}`"
          >{{ $t(`agents.view.${view}`) }}</n-radio-button
        >
      </n-radio-group>
    </div>

    <BusyArea :busy="originBusy || access.busy.value">
      <AgentTable
        v-if="filter.view === 'agents'"
        :rows="found.rows"
        :divisions="data!.divisions"
        :jumps="jumps"
        :access-of="access.authorized.value ? access.accessOf : undefined"
        :sending="sending"
        @send="sendTo"
      />
      <AgentGroupTable
        v-else
        :key="filter.view"
        :rows="groups"
        :jumps="jumps"
        :sending="sending"
        @open="(group) => update(openGroup(group))"
        @send="sendTo"
      />
    </BusyArea>
    <FloatingNotice v-if="message" @close="message = ''"
      ><p>{{ message }}</p></FloatingNotice
    >
  </AgentsShell>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { pickLocale } from '@/core/sde/locale';
import { npcEntityName, stationName } from '@/core/sde/npcNames';
import { useAuth, useAuthResume } from '@/core/sso/authPrompt';
import SystemSelect from '@/shared/market/SystemSelect.vue';
import { filterByName } from '@/shared/names/filterByName';
import { securityClass } from '@/shared/route/security';
import BusyArea from '@/shared/settled/BusyArea.vue';
import FloatingNotice from '@/shared/ui/FloatingNotice.vue';
import ToggleChips from '@/shared/ui/ToggleChips.vue';
import { useSendWaypoints } from '@/shared/waypoint/useSendWaypoints';
import { AGENT_KINDS, AGENT_MARKS, type AgentMark as Mark } from '../domain/data';
import {
  filterAgents,
  filterQuery,
  groupAgents,
  LEVELS,
  openGroup,
  parseFilter,
  SECURITIES,
  VIEWS,
  type AgentFilter,
  type AgentView,
} from '../domain/filter';
import AccessHint from './AccessHint.vue';
import AgentGroupTable from './AgentGroupTable.vue';
import AgentMark from './AgentMark.vue';
import AgentsShell from './AgentsShell.vue';
import AgentTable from './AgentTable.vue';
import { ACCESS_SCOPES, useAgentAccess } from './useAgentAccess';
import { useAgents } from './useAgents';
import { useAgentText } from './useAgentText';
import { useOrigin } from './useOrigin';
import { useSearchText } from './useSearchText';
import { useSystems } from '@/shared/location/useSystems';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { data, error, load, lang } = useAgents();
const access = useAgentAccess();
const { kindName, siteName } = useAgentText();
const { systemName, securityOf } = useSystems();
const { ensure } = useAuth();
const { sending, message, send } = useSendWaypoints();

/** 筛选条件只存在网址里，方便分享和后退 */
const filter = computed(() =>
  parseFilter(route.query, data.value && [...data.value.divisions.keys()]),
);
const update = (patch: Partial<AgentFilter>) =>
  void router.replace({ query: filterQuery({ ...filter.value, ...patch }) });
const reset = () => void router.replace({ query: {} });
const flip = <T,>(list: readonly T[], item: T): T[] =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

const OPEN_RESUME = 'agents.open';
const toggleOpen = () => {
  const { open } = filter.value;
  const ready =
    open ||
    ensure({
      scopes: ACCESS_SCOPES,
      reason: t('agents.access.reason'),
      resume: { action: OPEN_RESUME },
    });
  if (ready) update({ open: !open });
};
useAuthResume(OPEN_RESUME, () => update({ open: true }));

const {
  origin,
  jumps,
  busy: originBusy,
  graphError,
  loadGraph,
} = useOrigin(() => filter.value.from);
const retry = () => {
  if (error.value) void load();
  if (graphError.value) void loadGraph();
};

const text = useSearchText(
  () => data.value,
  () => lang.value,
  () => !!filter.value.q.trim(),
);
/** 只看一处信标时，标签上写它的名字 */
const chosenSite = computed(() => {
  const { site } = filter.value;
  return site ? data.value?.agents.find((agent) => agent.site?.id === site)?.site : undefined;
});
const found = computed(() =>
  filterAgents(data.value?.agents ?? [], filter.value, {
    // 没有搜索的字时不用拼
    text: filter.value.q.trim() ? text.value : new Map(),
    securityOf: (id) => {
      const security = securityOf(id);
      return security === undefined ? undefined : securityClass(security);
    },
    isOpen: (agent) => access.accessOf(agent)?.open,
  }),
);
const groups = computed(() =>
  filter.value.view === 'agents' ? [] : groupAgents(found.value.rows, filter.value.view),
);

const isMark = (kind: string): kind is Mark => (AGENT_MARKS as readonly string[]).includes(kind);
const kindOptions = computed(() =>
  AGENT_KINDS.map((kind) => ({ value: kind, label: kindName(kind) })),
);
const levelOptions = LEVELS.map((level) => ({ value: level as number, label: String(level) }));
const securityOptions = computed(() =>
  SECURITIES.map((security) => ({ value: security, label: t(`agents.filter.${security}`) })),
);
const divisionOptions = computed(() =>
  [...(data.value?.divisions ?? [])].map(([id, name]) => ({
    value: id,
    label: pickLocale(name, lang.value),
  })),
);

/** 军团 → 势力，只有有代理人的 */
const factionOf = computed(
  () =>
    new Map(
      (data.value?.agents ?? []).map((agent) => [agent.corporationID, agent.factionID] as const),
    ),
);
const byName = (ids: Iterable<number>) =>
  [...ids]
    .map((id) => ({ value: id, label: npcEntityName(id, lang.value) ?? String(id) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang.value));
const factionOptions = computed(() =>
  byName(new Set([...factionOf.value.values()].filter((id) => id > 0))),
);
const corporationOptions = computed(() => {
  const { faction } = filter.value;
  return byName(
    [...factionOf.value].flatMap(([id, owner]) => (!faction || owner === faction ? [id] : [])),
  );
});
/** 选了的军团不属于新的势力时去掉 */
const chooseFaction = (id: number | null) => {
  const { corp } = filter.value;
  const keep = !id || !corp || factionOf.value.get(corp) === id;
  update({ faction: id ?? undefined, corp: keep ? corp : undefined });
};

const number = (value: number) => value.toLocaleString(locale.value);
const sendTo = (target: number) => void send({ targets: [target], append: false });
</script>

<style scoped>
.agents-filters {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.agents-first,
.agents-selects,
.agents-count {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3) var(--s4);
}
.agents-search {
  flex: 1 1 260px;
  max-width: 420px;
}
.switch {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  padding: 3px var(--s4);
  color: var(--text);
  font: inherit;
  font-size: var(--t-sm);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.switch:hover {
  background: var(--button-bg-hover);
}
.switch-main {
  color: var(--accent);
  border-color: var(--accent-dim);
}
.switch[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.agents-selects label {
  display: flex;
  flex: 0 1 240px;
  flex-direction: column;
  gap: var(--s1);
  min-width: 180px;
  font-size: var(--t-sm);
}
.agents-view {
  margin-left: auto;
}
</style>
