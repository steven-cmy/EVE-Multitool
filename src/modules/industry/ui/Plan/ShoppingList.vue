<script setup lang="ts">
import { copyText } from '@/modules/industry/store/copyText';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PriceText from '@/shared/price/PriceText.vue';
import PriceCell from '@/modules/industry/ui/price/PriceCell.vue';
import type { PricedItem } from '@/modules/industry/domain/prices';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import type { ResolvedPlan } from '@/modules/industry/domain/plan/resolve';
import { shoppingText, type ShoppingLine } from '@/modules/industry/domain/plan/shopping';
import { newSelfSource } from '@/modules/industry/domain/plan/supply';
import type { SelfSource } from '@/modules/industry/domain/plan/types';

const props = defineProps<{
  lines: ShoppingLine[];
  plan: ResolvedPlan;
  nameOf: (typeID: number) => string;
  /** 材料单价和来源 */
  priced: ReadonlyMap<number, PricedItem>;
  pricesLoading: boolean;
}>();
const emit = defineEmits<{ self: [typeID: number, source: SelfSource | undefined] }>();
const i18n = useI18n();

const copied = ref(false);
const copy = async () => {
  copied.value = await copyText(shoppingText(props.lines, props.nameOf));
  setTimeout(() => (copied.value = false), 2000);
};

/** 自产的不在采购表里，详情在“自产”标签页 */
const selfLeaves = () => [...props.plan.leaves.keys()].filter((typeID) => props.plan.nodes.get(typeID)?.self);
const leafCandidates = () => [...props.plan.leaves.keys()].filter((typeID) => !props.plan.nodes.get(typeID)?.self);
</script>

<template>
  <div class="plan-shopping">
    <div class="bp-row">
      <n-button size="small" type="primary" :disabled="lines.length === 0" @click="copy">{{ i18n.t('plan.shopping.copy') }}</n-button>
      <span v-if="copied" class="bp-note">{{ i18n.t('plan.shopping.copied') }}</span>
      <span class="bp-note">{{ i18n.t('plan.shopping.format') }}</span>
    </div>
    <div class="bp-table-wrap">
      <table class="bp-table">
        <thead>
          <tr>
            <th>{{ i18n.t('plan.shopping.item') }}</th>
            <th class="num">{{ i18n.t('plan.shopping.quantity') }}</th>
            <th class="num">{{ i18n.t('plan.shopping.unit') }}</th>
            <th class="num">{{ i18n.t('plan.shopping.cost') }}</th>
            <th>{{ i18n.t('plan.shopping.self') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="line in lines" :key="line.typeID" :class="{ 'plan-missing': line.unitPrice === undefined && !pricesLoading }">
            <td>
              <TypeLabel :type-id="line.typeID" :name="nameOf(line.typeID)" :icon="false" />
              <small v-if="line.expected" class="bp-note"> · {{ i18n.t('plan.shopping.expected') }}</small>
              <small v-if="line.ore" class="bp-note"> · {{ i18n.t('plan.refine.forRefining') }}</small>
              <small v-if="line.bpc" class="bp-note"> · {{ i18n.t('plan.shopping.bpc') }}</small>
            </td>
            <td class="num">{{ line.quantity.toLocaleString() }}</td>
            <td class="num">
              <div class="plan-price-cell">
                <PriceText v-if="line.bpc" :value="line.unitPrice" />
                <PriceCell v-else :type-id="line.typeID" :name="nameOf(line.typeID)" :item="priced.get(line.typeID)" :loading="pricesLoading" />
              </div>
            </td>
            <td class="num"><PriceText v-if="line.cost !== undefined" :value="Math.round(line.cost)" /></td>
            <td>
              <n-button v-if="!line.expected && !line.bpc && leafCandidates().includes(line.typeID)" size="tiny" quaternary @click="emit('self', line.typeID, newSelfSource())">
                {{ i18n.t('plan.shopping.markSelf') }}
              </n-button>
            </td>
          </tr>
          <tr v-if="lines.length === 0">
            <td colspan="5" class="bp-note">{{ i18n.t('plan.shopping.empty') }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="selfLeaves().length" class="bp-note">{{ i18n.t('plan.supply.moved', { n: selfLeaves().length }) }}</p>
  </div>
</template>

<style scoped>
.plan-shopping {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.plan-price-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s2);
}
.plan-missing td {
  background: var(--danger-soft);
}
</style>
