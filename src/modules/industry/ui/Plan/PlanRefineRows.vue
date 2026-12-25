<script setup lang="ts">
/** 成本表下面的精炼部分：整份计划共用的精炼、它要的矿和多出来的材料。钱已经摊在上面各种材料里 */
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RefiningMix } from '@/modules/industry/domain/plan/refining';
import { formatJobDuration } from '@/modules/industry/ui/format';
import PriceText from '@/shared/price/PriceText.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import PlanSource from './PlanSource.vue';
import { useRefineInfo } from './useRefineInfo';

const props = defineProps<{ mix: RefiningMix; nameOf: (typeID: number) => string }>();
const emit = defineEmits<{ details: [] }>();
const i18n = useI18n();
const { amount, oreSources, setOreSource, leftOf } = useRefineInfo();
const left = computed(() => leftOf(props.mix));
</script>

<template>
  <section class="refine-rows" :aria-label="i18n.t('plan.refine.source')">
    <header>
      <strong>{{ i18n.t('plan.refine.source') }}</strong>
      <span class="refine-soft">{{ i18n.t('plan.refine.counted') }}</span>
      <button type="button" class="refine-link" @click="emit('details')">{{ i18n.t('plan.refine.details') }}</button>
    </header>
    <div v-for="ore in mix.ores" :key="ore.typeID" class="refine-row">
      <TypeLabel class="refine-name" :type-id="ore.typeID" :name="nameOf(ore.typeID)" />
      <span class="num">× {{ amount(ore.quantity) }}</span>
      <span class="num refine-cost"><PriceText inline compact :value="ore.cost" /></span>
      <span class="refine-pick">
        <PlanSource :value="ore.mined ? 'mine' : 'buy'" :options="oreSources" :label="i18n.t('plan.tree.method')" @change="(value) => setOreSource(ore.typeID, value)" />
        <small v-if="ore.seconds" class="refine-soft">{{ i18n.t('plan.refine.mineTime', { time: formatJobDuration(ore.seconds) }) }}</small>
        <small v-else-if="ore.owned" class="refine-soft">{{ i18n.t('plan.refine.owned', { n: amount(ore.owned) }) }}</small>
      </span>
    </div>
    <div class="refine-row">
      <span class="refine-name">{{ i18n.t('plan.refine.tax') }}</span>
      <span />
      <span class="num refine-cost"><PriceText inline compact :value="mix.tax" /></span>
    </div>
    <div v-for="entry in left" :key="entry.typeID" class="refine-row refine-soft">
      <TypeLabel class="refine-name" :type-id="entry.typeID" :name="nameOf(entry.typeID)" />
      <span class="num">× {{ amount(entry.quantity) }}</span>
      <span class="num refine-cost"><PriceText inline compact :value="entry.goods" /></span>
      <span class="refine-pick">{{ i18n.t('plan.refine.left') }}</span>
    </div>
  </section>
</template>

<style scoped>
.refine-rows {
  margin-top: var(--s3);
  padding: var(--s2);
  border: 1px solid var(--line);
  border-radius: 6px;
  font-size: var(--t-sm);
}
.refine-rows header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--s1) var(--s3);
  padding-bottom: var(--s1);
}
.refine-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 110px 110px 230px;
  gap: var(--s1) var(--s3);
  align-items: center;
  padding: var(--s1) 0;
  border-top: 1px solid var(--line);
}
.refine-row .num {
  text-align: right;
}
.refine-pick {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s1) var(--s2);
}
.refine-soft {
  color: var(--muted);
}
.refine-link {
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}
@media (max-width: 700px) {
  .refine-row {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }
  .refine-pick {
    grid-column: 1 / -1;
  }
}
</style>
