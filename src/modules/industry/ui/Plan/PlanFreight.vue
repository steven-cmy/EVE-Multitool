<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import PlanFreightLeg from './PlanFreightLeg.vue';
import { formatJobDuration } from '@/modules/industry/ui/format';
import { parseTemplates, type FreightTemplate } from '@/modules/industry/domain/plan/freightRoute';
import type { usePlan } from '@/modules/industry/store/usePlan';
import PriceText from '@/shared/price/PriceText.vue';
import SystemSelect from '@/shared/market/SystemSelect.vue';

/** 运输：每段路一张卡，并排比较几种运法；上面是材料来源地、成品去向和运费合计 */
const props = defineProps<{
  data: ReturnType<typeof usePlan>;
  nameOf: (typeID: number) => string;
  /** 刚从星图带回路线的那一段 */
  active?: string;
}>();
const i18n = useI18n();
const { store } = props.data;
const sites = computed(() => props.data.freightSites.value);
const freight = computed(() => props.data.freight.value);
const gantt = computed(() => props.data.gantt.value);
const failed = computed(() => props.data.freightData.failed.value);
const ends = computed(() => [
  { key: 'originSystemId' as const, site: 'materials' as const, label: 'plan.freight.origin' },
  ...(sites.value.planet ? [{ key: 'planetSystemId' as const, site: 'planet' as const, label: 'plan.freight.planet' }] : []),
  { key: 'destinationSystemId' as const, site: 'products' as const, label: 'plan.freight.destination' },
]);

const TEMPLATE_KEY = 'plan-freight-templates-v1';
const readTemplates = (): FreightTemplate[] => {
  try {
    return parseTemplates(JSON.parse(localStorage.getItem(TEMPLATE_KEY) ?? '[]'));
  } catch {
    return [];
  }
};
const templates = ref(readTemplates());
watch(templates, (list) => {
  try {
    localStorage.setItem(TEMPLATE_KEY, JSON.stringify(list));
  } catch {
    // 忽略存储错误
  }
});
const saveTemplate = (template: FreightTemplate) => {
  templates.value = [...templates.value.filter((entry) => entry.name !== template.name), template];
};
const removeTemplate = (name: string) => {
  templates.value = templates.value.filter((entry) => entry.name !== name);
};
</script>

<template>
  <div class="plan-freight">
    <p class="bp-note">{{ $t('help.about') }}<HelpHint :label="$t('help.about')">{{ i18n.t('plan.freight.intro') }}</HelpHint></p>
    <div class="bp-row">
      <div v-for="end in ends" :key="end.key" class="bp-field">
        <span>{{ i18n.t(end.label) }}</span>
        <div class="plan-freight-end">
          <SystemSelect
            :model-value="sites[end.site] ?? 30000142"
            :aria-label="i18n.t(end.label)"
            @update:model-value="(id: number) => store.setFreightEnd(end.key, id)"
          />
          <n-button v-if="store.state.freight[end.key]" size="small" quaternary @click="store.setFreightEnd(end.key, undefined)">{{
            i18n.t(end.site === 'planet' ? 'plan.freight.followMaking' : 'plan.freight.follow')
          }}</n-button>
        </div>
      </div>
    </div>
    <n-alert v-if="failed" type="error" :bordered="false">{{ i18n.t('plan.freight.failed') }}</n-alert>
    <p v-if="freight && !freight.legs.length" class="bp-note">{{ i18n.t('plan.freight.same') }}</p>
    <template v-else-if="freight">
      <dl class="plan-freight-sum">
        <div>
          <dt>{{ i18n.t('plan.freight.inbound') }}</dt>
          <dd><PriceText v-if="Number.isFinite(freight.inbound)" inline :value="freight.inbound" /><template v-else>—</template></dd>
        </div>
        <div>
          <dt>{{ i18n.t('plan.freight.outbound') }}</dt>
          <dd><PriceText v-if="Number.isFinite(freight.outbound)" inline :value="freight.outbound" /><template v-else>—</template></dd>
        </div>
        <div v-if="gantt">
          <dt>{{ i18n.t('plan.freight.delivered') }}</dt>
          <dd class="num">{{ formatJobDuration(gantt.delivered) }}</dd>
        </div>
      </dl>
      <PlanFreightLeg
        v-for="leg in freight.legs"
        :key="leg.key"
        :leg="leg"
        :data="data"
        :name-of="nameOf"
        :templates="templates"
        :active="active === leg.key"
        @template="saveTemplate"
        @forget="removeTemplate"
      />
      <p class="bp-note">{{ i18n.t('plan.freight.estimateShort') }}<HelpHint :label="$t('help.calc')">{{ i18n.t('plan.freight.estimate') }}</HelpHint></p>
    </template>
  </div>
</template>

<style scoped>
.plan-freight {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  min-width: 0;
}
.plan-freight-end {
  display: flex;
  gap: var(--s2);
}
.plan-freight-sum {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s6);
  margin: 0;
}
dt {
  color: var(--muted);
  font-size: var(--t-xs);
}
dd {
  margin: 0;
}
</style>
