<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { isAuthError } from '@/core/esi/authed';
import { filterByName } from '@/shared/names/filterByName';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCOPE_JOBS } from '@/core/esi/scopes';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PlanSkillGaps from './PlanSkillGaps.vue';
import { missingSlotSkills, SLOT_POOLS } from '@/modules/industry/domain/plan/slots';
import type { RunningJob } from '@/modules/industry/domain/plan/running';

/**
 * 计划页顶部的角色面板：选哪些角色参与（多个制造号，各自技能不同）、每个角色的槽位与分到的任务、
 * ESI 在跑任务（只读，手动刷新）、每任务最长小时 / 计划窗口，以及「超出槽位」等警告。
 */
const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const emit = defineEmits<{ manage: [] }>();
const i18n = useI18n();
const REDIRECT = '/industry/plan';
const { store, crew, profiles } = props.data;

const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(timer));
const waitSeconds = () => {
  void now.value;
  return Math.ceil(crew.waitMs('jobs') / 1000);
};
const updated = () => {
  const at = crew.updatedAt('jobs');
  return at ? new Date(at).toLocaleString(i18n.locale.value) : undefined;
};

const options = computed(() => profiles.characters.map((entry) => ({ value: entry.id, label: entry.name })));
const placeholder = computed(() => i18n.t('plan.crew.placeholder', { name: props.data.character.value.name }));
const sourceOf = (id: string) => profiles.characters.find((entry) => entry.id === id)?.source ?? 'preset';
const members = computed(() => props.data.members.value);
const assignment = computed(() => props.data.assignment.value);
const loadOf = (id: string) => assignment.value?.loads.find((load) => load.memberId === id);
const missingIds = computed(() => missingSlotSkills(crew.slotIds.value));

// ---- 在跑任务 ----
const runningRows = computed(() =>
  crew.memberProfiles.value.flatMap((profile) =>
    crew.runningOf(profile).map((job) => ({ job, member: profile.name })),
  ),
);
const activityName = (job: RunningJob) =>
  i18n.t(`plan.crew.activity.${job.activityId === 1 ? 'manufacturing' : job.pool === 'reaction' ? 'reaction' : job.activityId === 5 ? 'copying' : job.activityId === 8 ? 'invention' : 'research'}`);
const jobsError = computed(() => {
  const error = crew.errorOf('jobs');
  // 登录失效和缺权限由授权提示说明
  if (!error || isAuthError(error.kind)) return undefined;
  return error.kind === 'rateLimited'
    ? i18n.t('character.errors.rateLimited', { seconds: error.seconds ?? 60 })
    : i18n.t(`character.errors.${error.kind}`);
});

// ---- 警告 ----
const skillsText = (missing: { typeID: number; level: number }[]) =>
  missing.map((skill) => `${props.nameOf(skill.typeID)} ${skill.level}`).join(', ') || '—';
const poolName = (pool: string) => i18n.t(`plan.crew.pool.${pool}`);
const memberName = (id: string) => profiles.characters.find((entry) => entry.id === id)?.name ?? id;
const warnings = computed(() => {
  const list: { text: string; level: 'warn' | 'info' }[] = [];
  /** 指定了角色、但技能不够的任务，按角色合并 */
  const reassigned = new Map<string, { jobs: number; skills: Map<number, number> }>();
  /** 技能都够、但算不出来的，比如发明成功率是 0 */
  const unknown = new Set<number>();
  for (const warning of assignment.value?.warnings ?? []) {
    if (warning.kind === 'overSlots') {
      const rounds = warning.slots > 0 ? Math.ceil(warning.jobs / warning.slots) : 0;
      list.push({
        level: 'warn',
        text: i18n.t('plan.crew.warn.overSlots', { pool: poolName(warning.pool), jobs: warning.jobs, slots: warning.slots, rounds: rounds || '—' }),
      });
    } else if (warning.kind === 'noEligible') {
      // 缺技能的在上面按技能列
      if (!warning.missing.length) unknown.add(warning.typeID);
    } else {
      const entry = reassigned.get(warning.memberId) ?? { jobs: 0, skills: new Map<number, number>() };
      entry.jobs += 1;
      for (const { typeID, level } of warning.missing) entry.skills.set(typeID, Math.max(level, entry.skills.get(typeID) ?? 0));
      reassigned.set(warning.memberId, entry);
    }
  }
  for (const [memberId, { jobs, skills }] of reassigned) {
    list.push({ level: 'warn', text: i18n.t('plan.crew.warn.manualIneligible', { member: memberName(memberId), n: jobs, skills: skillsText([...skills].map(([typeID, level]) => ({ typeID, level }))) }) });
  }
  if (unknown.size) list.push({ level: 'warn', text: i18n.t('plan.crew.warn.noEligible', { names: [...unknown].map(props.nameOf).join(', ') }) });
  return list;
});
/** 已经有任务在跑的产物，一种一行，多了就收起来 */
const duplicates = computed(() => {
  const list: string[] = [];
  for (const duplicate of props.data.duplicates.value) {
    list.push(
      i18n.t('plan.crew.warn.duplicate', {
        name: props.nameOf(duplicate.typeID),
        activity: i18n.t(`plan.activity.${duplicate.kind}`),
        running: duplicate.runningRuns.toLocaleString(),
        planned: duplicate.plannedRuns.toLocaleString(),
      }),
    );
  }
  return list;
});
</script>

<template>
  <section class="plan-crew bp-card" :aria-label="i18n.t('plan.crew.title')">
    <div class="plan-crew-head">
      <h2>{{ i18n.t('plan.crew.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.crew.note') }}</HelpHint></h2>
    </div>

    <div class="bp-row plan-crew-row">
      <label class="bp-field plan-crew-select">
        <span>{{ i18n.t('plan.crew.members') }}</span>
        <n-select
          multiple
          filterable
          :filter="filterByName"
          :value="store.state.crew.memberIds"
          :options="options"
          size="small"
          max-tag-count="responsive"
          :placeholder="placeholder"
          @update:value="(v: string[]) => store.setCrewMembers(v)"
        />
      </label>
      <n-button size="small" @click="emit('manage')">{{ i18n.t('plan.profiles.manage') }}</n-button>
      <n-button v-if="crew.skillTargets.value.length" size="small" :loading="crew.busy.skills" @click="crew.importEsiSkills()">
        {{ i18n.t('plan.crew.importSkills', { n: crew.skillTargets.value.length }) }}
      </n-button>
    </div>

    <div class="bp-row plan-crew-row">
      <label class="bp-field">
        <span>{{ i18n.t('plan.crew.maxJobHours') }}</span>
        <n-input-number :value="store.state.crew.maxJobHours" :min="0" :precision="0" size="small" style="width: 120px" @update:value="(v: number | null) => store.setMaxJobHours(v ?? 0)">
          <template #suffix>h</template>
        </n-input-number>
      </label>
      <label class="bp-field plan-crew-switch">
        <span>{{ i18n.t('plan.crew.countRunning') }}</span>
        <n-switch :value="store.state.crew.countRunning" size="small" @update:value="(v: boolean) => store.setCountRunning(v)" />
      </label>
    </div>
    <p class="bp-note">{{ $t('help.calc') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.crew.settingsNote') }}</HelpHint></p>

    <div class="bp-table-wrap">
      <table class="bp-table plan-crew-table">
        <thead>
          <tr>
            <th>{{ i18n.t('plan.crew.colMember') }}</th>
            <th v-for="pool in SLOT_POOLS" :key="pool" class="num">{{ poolName(pool) }}</th>
            <th class="num">{{ i18n.t('plan.crew.colTasks') }}</th>
            <th class="num">{{ i18n.t('plan.crew.colRounds') }}</th>
            <th class="num">{{ i18n.t('plan.crew.colFinish') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="member in members" :key="member.id">
            <td>
              {{ member.name }}
              <small class="plan-crew-tag">{{ i18n.t(`plan.crew.source.${sourceOf(member.id)}`) }}</small>
            </td>
            <td v-for="pool in SLOT_POOLS" :key="pool" class="num">
              <span>{{ loadOf(member.id)?.pools[pool].jobs ?? 0 }} / {{ member.slots[pool] }}</span>
              <small v-if="loadOf(member.id)?.pools[pool].occupied" class="bp-note" :title="i18n.t('plan.crew.occupied')"> · {{ loadOf(member.id)!.pools[pool].occupied }}▣</small>
            </td>
            <td class="num">{{ loadOf(member.id)?.jobs ?? 0 }}</td>
            <td class="num">{{ Math.max(0, ...SLOT_POOLS.map((pool) => loadOf(member.id)?.pools[pool].rounds ?? 0)) }}</td>
            <td class="num">{{ formatJobDuration(loadOf(member.id)?.endSeconds ?? 0) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="bp-note">
      {{ $t('help.about') }}
      <HelpHint :label="$t('help.about')">{{ i18n.t('plan.crew.slotNote') }}</HelpHint>
      <span v-if="crew.slotIdsReady.value && missingIds.length" class="bp-warn">{{ i18n.t('plan.crew.slotMissing', { n: missingIds.length }) }}</span>
    </p>

    <!-- ESI 在跑任务 -->
    <div class="bp-row plan-crew-row">
      <template v-if="crew.accounts.value.length === 0">
        <AuthHint :label="i18n.t('industry.auth.jobsLabel')" :scopes="[SCOPE_JOBS]" :reason="i18n.t('industry.auth.jobs')" :redirect="REDIRECT" />
      </template>
      <template v-else-if="crew.esiMembers.value.length === 0">
        <p class="bp-note">{{ i18n.t('plan.crew.noEsiMember') }}</p>
      </template>
      <template v-else>
        <n-button v-if="crew.scopedIds('jobs').length" size="small" type="primary" :loading="crew.busy.jobs" :disabled="waitSeconds() > 0" @click="crew.refreshJobs()">
          {{ waitSeconds() > 0 ? i18n.t('pi.colonies.wait', { seconds: waitSeconds() }) : i18n.t('plan.crew.refreshJobs') }}
        </n-button>
        <span v-if="crew.scopedIds('jobs').length" class="bp-note">{{ updated() ? i18n.t('character.updated', { time: updated() }) : i18n.t('character.never') }}</span>
        <AuthHint
          v-for="row in crew.authNeeds('jobs')"
          :key="row.characterId"
          v-bind="row"
          :reason="i18n.t('industry.auth.jobs')"
          :redirect="REDIRECT"
        />
      </template>
    </div>
    <p v-if="jobsError" class="bp-note bp-warn" role="alert">{{ jobsError }}</p>

    <details v-if="runningRows.length" class="plan-crew-running">
      <summary>{{ i18n.t('plan.crew.running', { n: runningRows.length }) }}</summary>
      <div class="bp-table-wrap">
        <table class="bp-table">
          <thead>
            <tr>
              <th>{{ i18n.t('plan.crew.colMember') }}</th>
              <th>{{ i18n.t('plan.jobs.activity') }}</th>
              <th>{{ i18n.t('plan.jobs.product') }}</th>
              <th class="num">{{ i18n.t('plan.jobs.runs') }}</th>
              <th class="num">{{ i18n.t('plan.crew.remaining') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in runningRows" :key="row.job.jobId">
              <td>{{ row.member }}</td>
              <td>{{ activityName(row.job) }}</td>
              <td><TypeLabel :type-id="row.job.productTypeID ?? row.job.blueprintTypeID" :name="nameOf(row.job.productTypeID ?? row.job.blueprintTypeID)" :icon="false" /></td>
              <td class="num">{{ row.job.runs.toLocaleString() }}</td>
              <td class="num">{{ row.job.status === 'ready' ? i18n.t('plan.crew.ready') : formatJobDuration(row.job.remainingSeconds) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

    <PlanSkillGaps v-if="data.skillGaps.value" :gaps="data.skillGaps.value" :name-of="nameOf" />
    <details v-if="duplicates.length" class="bp-note">
      <summary>{{ i18n.t('plan.crew.warn.duplicates', { n: duplicates.length }) }}</summary>
      <ul>
        <li v-for="text in duplicates" :key="text">{{ text }}</li>
      </ul>
    </details>
    <ul v-if="warnings.length" class="plan-crew-warnings" role="status">
      <li v-for="(warning, index) in warnings" :key="index" :class="warning.level === 'warn' ? 'bp-warn' : 'bp-note'">{{ warning.text }}</li>
    </ul>
  </section>
</template>

<style scoped>
.plan-crew {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan-crew-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--s2) var(--s3);
}
.plan-crew-head h2 {
  margin: 0;
  font-size: var(--t-md);
}
.plan-crew-row {
  align-items: flex-end;
}
.plan-crew-select {
  flex: 1 1 300px;
  max-width: 520px;
  min-width: 0;
}
.plan-crew-switch {
  align-self: flex-end;
}
.plan-crew-tag {
  margin-left: var(--s1);
  color: var(--muted);
}
.plan-crew-table td,
.plan-crew-table th {
  white-space: nowrap;
}
.plan-crew-warnings {
  margin: 0;
  padding-left: var(--s4);
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
.plan-crew-running summary {
  cursor: pointer;
}
</style>
