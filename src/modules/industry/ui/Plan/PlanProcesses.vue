<script setup lang="ts">
/** 每个生产流程一行：整个流程买、自己造，还是按省钱的来 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { PROCESS_CHOICES, type Process } from '@/modules/industry/domain/plan/process';
import { refinedShare } from '@/modules/industry/domain/plan/refining';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PlanSource from '@/modules/industry/ui/Plan/PlanSource.vue';

const props = defineProps<{ data: ReturnType<typeof usePlan>; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { processes, sourceScope, choosing } = props.data;

/** 计划里现在真正用到几种；上一级是买的，下面的就用不到 */
const usedOf = (process: Process): number => {
  const plan = props.data.plan.value;
  if (!plan) return 0;
  const { items, raw } = sourceScope.value;
  const needed = (typeID: number) => (plan.nodes.get(typeID)?.demand ?? 0) > 0;
  if (process === 'blueprint') return items.blueprint.filter((typeID) => (plan.nodes.get(typeID)?.runs ?? 0) > 0).length;
  if (process === 'mining') return items.mining.filter(needed).length + (props.data.refining.value?.ores.length ?? 0);
  return [...items[process], ...(process === 'planetary' ? raw : [])].filter(needed).length;
};
/** 没有要发明的东西时，图纸就是用自己的原版 */
const ownLabel = (process: Process) => i18n.t(process === 'blueprint' && !sourceScope.value.invented.size ? 'plan.process.ownOriginal' : `plan.process.own.${process}`);
const rows = computed(() =>
  processes.value.map(({ process, status }) => ({
    process,
    status,
    used: usedOf(process),
    options: PROCESS_CHOICES.map((value) => ({ value, label: value === 'build' ? ownLabel(process) : i18n.t(`plan.process.${value}`) })),
  })),
);
/** 全部自己造以后还是要买的：没有配方，也采不到 */
const leftovers = computed(() => {
  const plan = props.data.plan.value;
  if (!plan || !rows.value.length || rows.value.some((row) => row.status !== 'build')) return [];
  return [...plan.leaves].filter(([typeID, quantity]) => quantity > 0 && !plan.nodes.get(typeID)?.self && refinedShare(props.data.refining.value, typeID) < 0.999).map(([typeID]) => typeID);
});
/** 买图纸时没有价格的保持原样 */
const unpriced = computed(() => (processes.value.find((row) => row.process === 'blueprint')?.status === 'buy' ? sourceScope.value.items.blueprint.filter((typeID) => !sourceScope.value.priced.has(typeID)).length : 0));
</script>

<template>
  <div v-if="rows.length" class="plan-processes" role="group" :aria-label="i18n.t('plan.process.title')">
    <ul>
      <li v-for="row in rows" :key="row.process" :class="{ 'is-unused': !row.used }">
        <span class="plan-process-name" :title="i18n.t(`plan.process.about.${row.process}`)">{{ i18n.t(`plan.process.name.${row.process}`) }}</span>
        <PlanSource
          :value="row.status === 'mixed' ? '' : row.status"
          :options="row.options"
          :label="i18n.t(`plan.process.name.${row.process}`)"
          :disabled="choosing"
          @change="(choice) => choice && data.chooseSources([row.process], choice)"
        />
        <small v-if="!row.used" class="bp-note">{{ i18n.t('plan.process.unused') }}</small>
        <small v-else-if="row.status === 'mixed'" class="bp-note">{{ i18n.t('plan.process.mixed') }}</small>
      </li>
    </ul>
    <p v-if="leftovers.length" class="bp-note">{{ i18n.t('plan.process.leftovers', { n: leftovers.length, names: leftovers.slice(0, 6).map(nameOf).join(i18n.t('plan.process.comma')) }) }}</p>
    <p v-if="unpriced" class="bp-note">{{ i18n.t('plan.process.unpriced', { n: unpriced }) }}</p>
  </div>
</template>

<style scoped>
.plan-processes {
  display: grid;
  gap: var(--s2);
}
.plan-processes ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 390px), 1fr));
  gap: var(--s2) var(--s4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-processes li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
.plan-process-name {
  min-width: 5em;
  font-size: var(--t-sm);
}
.is-unused .plan-process-name {
  color: var(--muted);
}
.plan-processes p {
  margin: 0;
}
</style>
