<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { filterByName } from '@/shared/names/filterByName';
/** 和别的计划抢槽位：哪几份、什么时候、差几个；没开始执行的可以并成一份一起排 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { PlanConflictsData } from '@/modules/industry/store/usePlanConflicts';
import type { usePlan } from '@/modules/industry/store/usePlan';
import { usePlanTitle } from '@/modules/industry/ui/Plan/usePlanTitle';
import { useStepText } from '@/modules/industry/ui/Plan/useStepText';

const props = defineProps<{ data: ReturnType<typeof usePlan>; found: PlanConflictsData; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store } = props.data;
const { running, drafts, picked, chosen, conflicts } = props.found;
const titleOf = usePlanTitle(props.nameOf);
const { clock } = useStepText(props.data, props.nameOf);

const SHOWN = 8;
const all = ref(false);
const rows = computed(() => (all.value ? conflicts.value : conflicts.value.slice(0, SHOWN)));
const options = computed(() => drafts.value.map((entry) => ({ value: entry.id, label: titleOf(entry) })));
const unread = computed(() => chosen.value.filter((entry) => !entry.uses));
const planNames = (ids: readonly string[]) => store.plans.filter((entry) => ids.includes(entry.id)).map(titleOf).join(', ');
const memberName = (id: string) => props.data.members.value.find((member) => member.id === id)?.name ?? '—';

const merging = ref(false);
const merge = async () => {
  merging.value = true;
  const name = [...(store.active ? [store.active] : []), ...chosen.value].map(titleOf).join(' + ');
  await store.mergeWith([...picked.value], name, props.data.character.value.id).finally(() => (merging.value = false));
};
</script>

<template>
  <section v-if="running.length || drafts.length" class="plan-conflicts bp-card" :aria-label="i18n.t('plan.conflict.title')">
    <h2>{{ i18n.t('plan.conflict.title') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.conflict.note', { n: running.length }) }}</HelpHint></h2>
    <div v-if="drafts.length" class="bp-row plan-conflicts-pick">
      <label class="bp-field">
        <span>{{ i18n.t('plan.conflict.drafts') }}</span>
        <n-select v-model:value="picked" multiple filterable :filter="filterByName" size="small" max-tag-count="responsive" :options="options" :placeholder="i18n.t('plan.conflict.draftsHint', { n: drafts.length })" />
      </label>
      <n-button size="small" :disabled="!chosen.length || !!store.state.run" :loading="merging" @click="merge">{{ i18n.t('plan.conflict.merge') }}</n-button>
    </div>
    <p v-if="drafts.length" class="bp-note">{{ i18n.t(store.state.run ? 'plan.conflict.mergeRunning' : 'plan.conflict.mergeNote') }}</p>
    <p v-if="unread.length" class="bp-note bp-warn">{{ i18n.t('plan.conflict.unread', { names: unread.map(titleOf).join(', ') }) }}</p>

    <div v-if="conflicts.length" class="bp-table-wrap">
      <table class="bp-table">
        <thead>
          <tr>
            <th>{{ i18n.t('plan.crew.colMember') }}</th>
            <th>{{ i18n.t('plan.conflict.pool') }}</th>
            <th>{{ i18n.t('plan.conflict.when') }}</th>
            <th class="num">{{ i18n.t('plan.conflict.short') }}</th>
            <th>{{ i18n.t('plan.conflict.plans') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="`${row.memberId}:${row.pool}:${row.start}`">
            <td>{{ memberName(row.memberId) }}</td>
            <td>{{ i18n.t(`plan.crew.pool.${row.pool}`) }}</td>
            <td class="plan-conflicts-when">{{ clock(row.start) }} – {{ clock(row.end) }}</td>
            <td class="num bp-warn">{{ row.short }}</td>
            <td>{{ planNames(row.planIds) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="running.length || chosen.length > unread.length" class="bp-note">{{ i18n.t('plan.conflict.none') }}</p>
    <n-button v-if="conflicts.length > SHOWN" size="tiny" quaternary @click="all = !all">{{
      all ? i18n.t('plan.conflict.less') : i18n.t('plan.conflict.more', { n: conflicts.length - SHOWN })
    }}</n-button>
  </section>
</template>

<style scoped>
.plan-conflicts {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s2);
  margin-top: var(--s3);
}
.plan-conflicts h2 {
  margin: 0;
  font-size: var(--t-md);
}
.plan-conflicts > .bp-table-wrap,
.plan-conflicts-pick {
  width: 100%;
}
.plan-conflicts-pick {
  align-items: flex-end;
}
.plan-conflicts-pick .bp-field {
  flex: 1 1 260px;
  max-width: 520px;
  min-width: 0;
}
.plan-conflicts-when {
  white-space: nowrap;
}
</style>
