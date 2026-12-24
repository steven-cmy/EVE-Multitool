<script setup lang="ts">
/** 生产计划要采的矿或气：按现在的配置要多久，再把每小时产量带回计划 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { formatJobDuration, supplyOfferLocation, type SupplyRequest } from '@/modules/industry';

const props = defineProps<{ request: SupplyRequest; name: string; perHour: number; ore: boolean }>();
const i18n = useI18n();
const number = (value: number) => value.toLocaleString(i18n.locale.value, { maximumFractionDigits: 0 });
const back = computed(() =>
  supplyOfferLocation({ typeID: props.request.typeID, via: 'mining', perHour: props.perHour, spend: 0, ore: props.ore || undefined, plan: props.request.plan }),
);
</script>

<template>
  <div class="mining-request">
    <strong>{{ i18n.t('mining.plan.need', { name, n: number(request.need) }) }}</strong>
    <template v-if="perHour > 0">
      <span>{{ i18n.t('mining.plan.time', { rate: number(perHour), time: formatJobDuration(Math.round((request.need / perHour) * 3600)) }) }}</span>
      <router-link :to="back">{{ i18n.t('mining.plan.back') }}</router-link>
    </template>
    <span v-else>{{ i18n.t('mining.plan.noRate') }}</span>
  </div>
</template>

<style scoped>
.mining-request {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  margin-bottom: var(--s3);
  font-size: var(--t-sm);
}
</style>
