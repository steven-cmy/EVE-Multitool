<script setup lang="ts">
/** 做完以后剩下的东西，放进囤货留给后面的计划用 */
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { usePlan } from '@/modules/industry/store/usePlan';
import type { PlanExecution } from '@/modules/industry/store/usePlanRun';
import SystemSelect from '@/shared/market/SystemSelect.vue';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useSystemNames } from './useSystemNames';

const props = defineProps<{ data: ReturnType<typeof usePlan>; execution: PlanExecution; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const { store, stockpile } = props.data;
const items = computed(() => props.execution.leftovers.value);
const stored = computed(() => props.data.run.value?.stored);
const place = ref(props.data.pilePlace.value);
const cost = computed(() => items.value.reduce((sum, item) => sum + (item.cost ?? Number.NaN), 0));
const systemName = useSystemNames(() => [place.value, ...items.value.map((item) => item.place), ...(stored.value ? [stored.value.place] : [])]);
/** 有些还在别的星系 */
const away = computed(() => [...new Set(items.value.map((item) => item.place).filter((id) => id !== place.value))]);
const busy = ref(false);
const save = async () => {
  busy.value = true;
  await store.storeLeftovers(place.value);
  busy.value = false;
};
</script>

<template>
  <section v-if="items.length" class="plan-left-over">
    <h3>{{ i18n.t('plan.pile.leftTitle', { n: items.length }) }}</h3>
    <p v-if="stored" class="bp-note">{{ i18n.t('plan.pile.stored', { place: systemName(stored.place) }) }}</p>
    <template v-else>
      <p class="bp-note">
        {{ i18n.t('plan.pile.leftNote') }} <template v-if="Number.isFinite(cost)">{{ i18n.t('plan.pile.leftCost') }} <PriceText inline compact :value="cost" /></template>
      </p>
      <ul class="plan-left-items">
        <li v-for="item in items" :key="`${item.place}:${item.typeID}`">
          <TypeLabel :type-id="item.typeID" :name="nameOf(item.typeID)" />
          <span class="num">× {{ item.quantity.toLocaleString() }}</span>
          <PriceText v-if="item.cost !== undefined" inline compact :value="item.cost" />
        </li>
      </ul>
      <div class="bp-row plan-left-act">
        <div class="bp-field">
          <span>{{ i18n.t('plan.pile.place') }}</span>
          <SystemSelect v-model="place" :aria-label="i18n.t('plan.pile.place')" />
        </div>
        <n-button size="small" type="primary" :loading="busy" @click="save">{{ i18n.t('plan.pile.store') }}</n-button>
      </div>
      <p v-if="away.length" class="bp-note">{{ i18n.t('plan.pile.away', { from: away.map(systemName).join(', '), to: systemName(place) }) }}</p>
      <n-alert v-if="stockpile.failed" type="error" :bordered="false">{{ i18n.t('plan.pile.failed') }}</n-alert>
    </template>
  </section>
</template>

<style scoped>
.plan-left-over {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.plan-left-items {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s4);
  max-height: 220px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}
.plan-left-items li {
  display: flex;
  align-items: center;
  gap: var(--s2);
}
.plan-left-act {
  align-items: flex-end;
}
</style>
