<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration } from '@/components/Industry/format';
import PriceText from '@/components/Price/PriceText.vue';
import TypeLabel from '@/components/Type/TypeLabel.vue';
import type { ResolvedPlan } from '@/tools/industry/plan/resolve';

const props = defineProps<{ plan: ResolvedPlan; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const kindOrder = { reaction: 0, copying: 1, invention: 2, manufacturing: 3 } as const;
/** 先做的在前：反应 → 拷贝 → 发明 → 制造；同类里下层（拓扑序靠后）的在前 */
const rows = computed(() => {
  const depth = new Map(props.plan.order.map((typeID, index) => [typeID, index]));
  return [...props.plan.jobs].sort(
    (a, b) =>
      kindOrder[a.kind] - kindOrder[b.kind] || (depth.get(b.typeID) ?? 0) - (depth.get(a.typeID) ?? 0) || a.key.localeCompare(b.key),
  );
});
</script>

<template>
  <div class="bp-table-wrap">
    <table class="bp-table">
      <thead>
        <tr>
          <th>{{ i18n.t('plan.jobs.activity') }}</th>
          <th>{{ i18n.t('plan.jobs.product') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.runs') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.time') }}</th>
          <th class="num">{{ i18n.t('plan.jobs.fee') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="job in rows" :key="job.key">
          <td>{{ i18n.t(`plan.activity.${job.kind}`) }}</td>
          <td><TypeLabel :type-id="job.typeID" :name="nameOf(job.typeID)" :icon="false" /></td>
          <td class="num">{{ job.runs.toLocaleString() }}</td>
          <td class="num">{{ formatJobDuration(job.seconds) }}</td>
          <td class="num"><PriceText :value="Math.round(job.cost)" /></td>
        </tr>
        <tr v-if="rows.length === 0">
          <td colspan="5" class="bp-note">{{ i18n.t('plan.jobs.empty') }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-if="rows.length" class="bp-note">{{ i18n.t('plan.jobs.note') }}</p>
</template>
